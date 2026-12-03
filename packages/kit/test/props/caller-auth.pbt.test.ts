import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { mayTouch, participantOf, scopedTokenId, splitScopedTokenId } from "../../src/auth/caller.ts";
import { createCallerAuth, inspectToken, type IssueInput } from "../../src/auth/token.ts";

/** Properties C1 to C8 of .kiro/specs/kit-callers/design.md. */
const numRuns = Number(process.env.PBT_RUNS ?? 200);

const team = fc.stringMatching(/^[a-z0-9][a-z0-9_-]{0,31}$/);
const name = fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/);
const kind = fc.constantFrom("person" as const, "ci" as const, "agent" as const);
const secret = fc.stringMatching(/^[A-Za-z0-9]{16,40}$/);
const scope = fc.option(fc.array(fc.stringMatching(/^[A-Za-z0-9._:/-]{1,30}$/), { minLength: 1, maxLength: 4 }), { nil: undefined });
const expiry = fc.option(fc.integer({ min: 1000, max: 4_000_000_000_000 }), { nil: undefined });
const tokenId = fc.stringMatching(/^[A-Za-z0-9._:/-]{1,60}$/);

const claims = fc.record({ team, name, kind, scope, expiresAt: expiry });

/** The input of `issue` without the keys that are undefined. */
function inputOf(c: { team: string; name: string; kind: "person" | "ci" | "agent"; scope: string[] | undefined; expiresAt: number | undefined }): IssueInput {
  return {
    team: c.team,
    name: c.name,
    kind: c.kind,
    ...(c.scope === undefined ? {} : { scope: c.scope }),
    ...(c.expiresAt === undefined ? {} : { expiresAt: c.expiresAt }),
  };
}

const secretList = fc.array(secret, { minLength: 1, maxLength: 3 });

describe("C1: round trip", () => {
  it("any issued token verifies to exactly the claims it was issued with", () => {
    fc.assert(
      fc.property(claims, secretList, (c, secrets) => {
        const input = inputOf(c);
        const auth = createCallerAuth({ secrets, now: () => (c.expiresAt ?? 5_000) - 1 });
        const result = auth.verify(auth.issue(input));
        expect(result).toEqual({ ok: true, caller: input });
        // The unauthenticated reading agrees.
        expect(inspectToken(auth.issue(input))).toEqual({ ok: true, claims: input });
      }),
      { numRuns },
    );
  });
});

describe("C2: one changed character never verifies", () => {
  const pool = "abcxyzABCXYZ0189_-.=+/ ~\n\u00e9";
  const edit = fc.record({ at: fc.nat(), ch: fc.constantFrom(...pool), how: fc.constantFrom("replace" as const, "delete" as const, "insert" as const) });

  it("replacing, deleting or inserting one character of a valid token is refused", () => {
    fc.assert(
      fc.property(claims, secret, edit, (c, s, e) => {
        const auth = createCallerAuth({ secrets: [s], now: () => 0 });
        const token = auth.issue(inputOf(c));
        const i = e.at % token.length;
        let changed: string;
        if (e.how === "replace") {
          if (token[i] === e.ch) return; // not a change
          changed = token.slice(0, i) + e.ch + token.slice(i + 1);
        } else if (e.how === "delete") {
          changed = token.slice(0, i) + token.slice(i + 1);
        } else {
          changed = token.slice(0, i) + e.ch + token.slice(i);
        }
        expect(changed).not.toBe(token);
        expect(auth.verify(changed).ok).toBe(false);
      }),
      { numRuns },
    );
  });
});

describe("C3: a secret that is not in the list fails", () => {
  it("is bad-signature under any list that lacks the signing secret", () => {
    fc.assert(
      fc.property(claims, secret, secretList, (c, s, others) => {
        fc.pre(!others.includes(s));
        const token = createCallerAuth({ secrets: [s], now: () => 0 }).issue(inputOf(c));
        expect(createCallerAuth({ secrets: others, now: () => 0 }).verify(token)).toEqual({ ok: false, reason: "bad-signature" });
      }),
      { numRuns },
    );
  });
});

describe("C4: expiry is exact", () => {
  it("passes before the time, fails at it and after it", () => {
    fc.assert(
      fc.property(claims, secret, fc.integer({ min: 1, max: 4_000_000_000_000 }), fc.nat(1_000_000), (c, s, t, later) => {
        let clock = 0;
        const auth = createCallerAuth({ secrets: [s], now: () => clock });
        const token = auth.issue({ ...inputOf(c), expiresAt: t });
        clock = t - 1;
        expect(auth.verify(token).ok).toBe(true);
        clock = t;
        expect(auth.verify(token)).toEqual({ ok: false, reason: "expired" });
        clock = t + later;
        expect(auth.verify(token)).toEqual({ ok: false, reason: "expired" });
      }),
      { numRuns },
    );
  });

  it("a token without an expiry verifies at any time", () => {
    fc.assert(
      fc.property(claims, secret, fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }), (c, s, t) => {
        const input = inputOf({ ...c, expiresAt: undefined });
        const auth = createCallerAuth({ secrets: [s], now: () => t });
        expect(auth.verify(auth.issue(input)).ok).toBe(true);
      }),
      { numRuns },
    );
  });
});

describe("C5: rotation", () => {
  it("the old secret still verifies, the new one signs", () => {
    fc.assert(
      fc.property(claims, secret, secret, (c, oldSecret, newSecret) => {
        fc.pre(oldSecret !== newSecret);
        const input = inputOf(c);
        const at = () => (c.expiresAt ?? 5_000) - 1;
        const oldAuth = createCallerAuth({ secrets: [oldSecret], now: at });
        const rotated = createCallerAuth({ secrets: [newSecret, oldSecret], now: at });
        const newOnly = createCallerAuth({ secrets: [newSecret], now: at });

        expect(rotated.verify(oldAuth.issue(input)).ok).toBe(true); // old tokens still work
        expect(newOnly.verify(oldAuth.issue(input))).toEqual({ ok: false, reason: "bad-signature" }); // until the old secret is removed

        const fresh = rotated.issue(input); // the first secret signs
        expect(newOnly.verify(fresh).ok).toBe(true);
        expect(oldAuth.verify(fresh)).toEqual({ ok: false, reason: "bad-signature" });
      }),
      { numRuns },
    );
  });
});

describe("C6: team isolation", () => {
  it("a token for team A never yields a participant or a scoped token id of team B", () => {
    fc.assert(
      fc.property(claims, claims, secret, tokenId, tokenId, (a, b, s, x, y) => {
        fc.pre(a.team !== b.team);
        const auth = createCallerAuth({ secrets: [s], now: () => 0 });
        const va = auth.verify(auth.issue(inputOf({ ...a, expiresAt: undefined })));
        const vb = auth.verify(auth.issue(inputOf({ ...b, expiresAt: undefined })));
        if (!va.ok || !vb.ok) throw new Error("tokens of valid claims must verify");

        expect(va.caller.team).toBe(a.team);
        expect(vb.caller.team).toBe(b.team);
        expect(participantOf(va.caller)).not.toBe(participantOf(vb.caller));
        expect(participantOf(va.caller).startsWith(`${b.team}/`)).toBe(false);

        const idA = scopedTokenId(va.caller.team, x);
        const idB = scopedTokenId(vb.caller.team, y);
        expect(idA).not.toBe(idB);
        expect(idA.startsWith(`${b.team}/`)).toBe(false);
        expect(splitScopedTokenId(idA)).toEqual({ team: a.team, tokenId: x });
        expect(splitScopedTokenId(idB)).toEqual({ team: b.team, tokenId: y });
      }),
      { numRuns },
    );
  });

  it("an id that looks like another team's namespace stays inside its own", () => {
    fc.assert(
      fc.property(team, team, tokenId, (a, b, rest) => {
        fc.pre(a !== b);
        const sneaky = `${b}/${rest}`;
        const scoped = scopedTokenId(a, sneaky);
        expect(splitScopedTokenId(scoped)?.team).toBe(a);
        expect(scoped).not.toBe(scopedTokenId(b, rest));
      }),
      { numRuns },
    );
  });

  it("a team that contains a slash, or is empty, is refused", () => {
    expect(() => scopedTokenId("a/b", "x")).toThrow(TypeError);
    expect(() => scopedTokenId("", "x")).toThrow(TypeError);
    expect(() => participantOf({ team: "a/b", name: "ana" })).toThrow(TypeError);
  });
});

describe("C7: malformed input never throws", () => {
  const auth = createCallerAuth({ secrets: ["0123456789abcdef"], now: () => 0 });
  const valid = auth.issue({ team: "acme", name: "ana", kind: "person" });

  it("verify and inspectToken return a result for any value", () => {
    fc.assert(
      fc.property(fc.anything(), (v) => {
        expect(auth.verify(v).ok).toBe(false);
        expect(inspectToken(v).ok === true || inspectToken(v).ok === false).toBe(true);
      }),
      { numRuns },
    );
  });

  it("and for strings that start like a token, or are a token cut, doubled or padded", () => {
    fc.assert(
      fc.property(fc.string(), fc.nat(valid.length), (junk, cut) => {
        const variants = [`obk_v1.${junk}`, `obk_v1.${junk}.${junk}`, `obk_${junk}`, valid.slice(0, cut), valid + junk, valid + valid, ` ${valid}`, `${valid}\n`, junk];
        for (const v of variants) {
          const result = auth.verify(v);
          // Only the exact token this kit signed is accepted.
          expect(result.ok).toBe(v === valid);
          inspectToken(v);
        }
      }),
      { numRuns },
    );
  });
});

describe("C8: scope", () => {
  it("mayTouch is true exactly when the id starts with one of the prefixes", () => {
    fc.assert(
      fc.property(fc.array(fc.stringMatching(/^[A-Za-z0-9._:/-]{1,6}$/), { minLength: 1, maxLength: 4 }), tokenId, (prefixes, id) => {
        expect(mayTouch({ scope: prefixes }, id)).toBe(prefixes.some((p) => id.startsWith(p)));
        expect(mayTouch({}, id)).toBe(true);
        for (const p of prefixes) expect(mayTouch({ scope: prefixes }, p + id)).toBe(true);
      }),
      { numRuns },
    );
  });
});
