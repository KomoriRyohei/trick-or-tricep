import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { deriveKey } from "../src/cli.ts";
import { validKey } from "../src/names.ts";

const numRuns = Number(process.env.PBT_RUNS ?? 200);

const command = fc.constantFrom("take" as const, "pass" as const);
/** Any text at all, including `:`, spaces and very long strings: the derived key must still be valid and distinct. */
const text = fc.oneof(fc.string({ maxLength: 40 }), fc.string({ unit: fc.constantFrom(":", "-", "a", "1", " "), maxLength: 12 }), fc.string({ minLength: 150, maxLength: 400 }));
const runId = text.filter((s) => s !== "");

interface Input {
  command: "take" | "pass";
  token: string;
  who: string;
  runId: string;
}
const input: fc.Arbitrary<Input> = fc.record({ command, token: text, who: text, runId });

const derive = (i: Input) => deriveKey({ command: i.command, token: i.token, who: i.who, env: { GITHUB_RUN_ID: i.runId }, random: () => "r" });

describe("Property 6: the key derivation", () => {
  it("the same inputs give the same key, and the key is always valid for the core", () => {
    fc.assert(
      fc.property(input, (i) => {
        const k = derive(i);
        expect(derive({ ...i })).toBe(k);
        expect(validKey(k)).toBe(true);
      }),
      { numRuns },
    );
  });

  it("a different run id, command, token or caller gives a different key", () => {
    fc.assert(
      fc.property(input, input, (a, b) => {
        fc.pre(a.runId !== b.runId || a.command !== b.command || a.token !== b.token || a.who !== b.who);
        expect(derive(a)).not.toBe(derive(b));
      }),
      { numRuns: numRuns * 5 },
    );
  });

  // Two jobs of one GitHub run share the run id and the command. They must not share a key when only the caller
  // or only the token differs. (The test above draws every field at random, so it rarely changes just one.)
  it("for the same run id, command and token, two different callers get different keys", () => {
    fc.assert(
      fc.property(runId, command, text, text, text, (id, cmd, token, who1, who2) => {
        fc.pre(who1 !== who2);
        const key = (who: string) => derive({ runId: id, command: cmd, token, who });
        expect(key(who1)).not.toBe(key(who2));
      }),
      { numRuns: numRuns * 5 },
    );
  });

  it("for the same run id, command and caller, two different tokens get different keys", () => {
    fc.assert(
      fc.property(runId, command, text, text, text, (id, cmd, who, token1, token2) => {
        fc.pre(token1 !== token2);
        const key = (token: string) => derive({ runId: id, command: cmd, token, who });
        expect(key(token1)).not.toBe(key(token2));
      }),
      { numRuns: numRuns * 5 },
    );
  });

  // A re-run keeps GITHUB_RUN_ID and gets a new GITHUB_RUN_ATTEMPT (Requirement 8.14).
  describe("the attempt of a re-run", () => {
    const attempt = text.filter((s) => s !== "");
    const keyOf = (i: Input, a: string | undefined) =>
      deriveKey({
        command: i.command,
        token: i.token,
        who: i.who,
        env: { GITHUB_RUN_ID: i.runId, ...(a === undefined ? {} : { GITHUB_RUN_ATTEMPT: a }) },
        random: () => "r",
      });

    it("the same run and the same attempt give the same key, and it is valid for the core", () => {
      fc.assert(
        fc.property(input, attempt, (i, a) => {
          const k = keyOf(i, a);
          expect(keyOf({ ...i }, a)).toBe(k);
          expect(validKey(k)).toBe(true);
        }),
        { numRuns },
      );
    });

    it("a different attempt of the same run gives a different key (a re-run decides afresh)", () => {
      fc.assert(
        fc.property(input, fc.option(attempt, { nil: undefined }), fc.option(attempt, { nil: undefined }), (i, a1, a2) => {
          fc.pre(a1 !== a2);
          expect(keyOf(i, a1)).not.toBe(keyOf(i, a2));
        }),
        { numRuns: numRuns * 5 },
      );
    });

    it("an empty attempt counts as not set", () => {
      fc.assert(
        fc.property(input, (i) => {
          // A block body on purpose: a property that returns the value of `expect(...)` is read by fast-check as its result.
          expect(keyOf(i, "")).toBe(keyOf(i, undefined));
        }),
        { numRuns },
      );
    });

    it("the attempt moves across a separator without making two requests look alike", () => {
      fc.assert(
        fc.property(fc.string({ maxLength: 8 }), fc.string({ maxLength: 8 }), (a, b) => {
          const base = { command: "take" as const, runId: "7" };
          const x = keyOf({ ...base, token: `${a}:${b}`, who: "w" }, "1");
          const y = keyOf({ ...base, token: a, who: "w" }, `${b}:1`);
          expect(x).not.toBe(y);
        }),
        { numRuns },
      );
    });

    it("a given key (--key or BATON_KEY) is used whatever the attempt is", () => {
      fc.assert(
        fc.property(input, attempt, fc.stringMatching(/^[a-z0-9]{1,20}$/), (i, a, given) => {
          const env = { GITHUB_RUN_ID: i.runId, GITHUB_RUN_ATTEMPT: a, BATON_KEY: given };
          expect(deriveKey({ command: i.command, token: i.token, who: i.who, env, random: () => "r" })).toBe(given);
        }),
        { numRuns },
      );
    });
  });

  // A release (no named next holder) and a named pass, or two named passes to different callers, are different requests.
  it("for the same run id, token and caller, a different named next holder (or none) gives a different key", () => {
    const target = fc.option(text, { nil: undefined });
    fc.assert(
      fc.property(runId, text, text, target, target, (id, token, who, t1, t2) => {
        fc.pre(t1 !== t2);
        const key = (t: string | undefined) => deriveKey({ command: "pass", token, who, target: t, env: { GITHUB_RUN_ID: id }, random: () => "r" });
        expect(key(t1)).not.toBe(key(t2));
      }),
      { numRuns: numRuns * 5 },
    );
  });

  it("for the same run id, token and caller, a take and a pass get different keys", () => {
    fc.assert(
      fc.property(runId, text, text, (id, token, who) => {
        expect(derive({ runId: id, command: "take", token, who })).not.toBe(derive({ runId: id, command: "pass", token, who }));
      }),
      { numRuns },
    );
  });

  it("a field that moves across a separator still gives a different key", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 10 }), fc.string({ maxLength: 10 }), fc.string({ maxLength: 10 }), (a, b, c) => {
        const x = derive({ command: "take", runId: "7", token: `${a}:${b}`, who: c });
        const y = derive({ command: "take", runId: "7", token: a, who: `${b}:${c}` });
        fc.pre(`${a}:${b}` !== a || `${b}:${c}` !== c);
        expect(x).not.toBe(y);
      }),
      { numRuns },
    );
  });

  it("--key wins over BATON_KEY, and BATON_KEY wins over the derived key", () => {
    fc.assert(
      fc.property(input, fc.stringMatching(/^[a-z0-9]{1,20}$/), fc.stringMatching(/^[a-z0-9]{1,20}$/), (i, flag, fromEnv) => {
        const env = { GITHUB_RUN_ID: i.runId, BATON_KEY: fromEnv };
        const base = { command: i.command, token: i.token, who: i.who, random: () => "r" };
        expect(deriveKey({ ...base, flagKey: flag, env })).toBe(flag);
        expect(deriveKey({ ...base, env })).toBe(fromEnv);
        expect(deriveKey({ ...base, env: { GITHUB_RUN_ID: i.runId } })).toBe(derive(i));
      }),
      { numRuns },
    );
  });

  it("without a run id and without a given key, two runs get different keys", () => {
    fc.assert(
      fc.property(input, (i) => {
        const a = deriveKey({ command: i.command, token: i.token, who: i.who, env: {} });
        const b = deriveKey({ command: i.command, token: i.token, who: i.who, env: {} });
        expect(a).not.toBe(b);
        expect(validKey(a)).toBe(true);
      }),
      { numRuns },
    );
  });

  it("an empty run id or an empty given key counts as not set", () => {
    const base = { command: "take" as const, token: "deploy:web", who: "alice", random: () => "r" };
    expect(deriveKey({ ...base, flagKey: "", env: { BATON_KEY: "", GITHUB_RUN_ID: "" } })).toBe("cli:r");
  });
});
