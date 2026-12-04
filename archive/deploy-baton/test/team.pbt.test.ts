import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { bearer, enc, makeApi, namesIn, request, SECRET, T0, type Step } from "./support/team.ts";

/**
 * Properties 14, 15 and 16 of the deploy-baton spec (team tokens). Each runs the real request logic (`handleBaton`, with the gate)
 * on one in-memory store with a clock the test sets. The number of runs is PBT_RUNS (default 200).
 */
const numRuns = Number(process.env.PBT_RUNS ?? 200);

const teamName = fc.stringMatching(/^[a-z][a-z0-9]{0,11}$/).filter((t) => t !== "playground");
const key = fc.stringMatching(/^[A-Za-z0-9]{1,12}$/);
const op = fc.constantFrom("take" as const, "pass" as const, "release" as const, "check" as const, "status" as const);
const kinds = ["person", "ci", "agent"] as const;

/** A step with indexes into the callers and the token ids, filled in by each test. */
const sketch = fc.record({ op, caller: fc.nat(2), to: fc.nat(2), id: fc.nat(4), key, fence: fc.nat(4) });

describe("Property 14: teams never meet", () => {
  it("no request by team A changes or reveals anything of team B", () => {
    return fc.assert(
      fc.asyncProperty(teamName, teamName, fc.array(sketch, { minLength: 1, maxLength: 25 }), async (ta, tb, sketches) => {
        fc.pre(ta !== tb);
        const api = makeApi({ secrets: [SECRET] });
        const A = [0, 1, 2].map((i) => ({ name: `an${i}`, token: api.issue(ta, `an${i}`, kinds[i]!) }));
        const B = [0, 1, 2].map((i) => ({ name: `bn${i}`, token: api.issue(tb, `bn${i}`, kinds[i]!) }));
        // Ids that name each other's namespaces on purpose.
        const ids = ["deploy:web", "deploy:api", "release", `${tb}/deploy:web`, `${ta}/deploy:web`];

        // Team B has batons in several states: held, queued behind, handed on.
        for (const id of ids.slice(0, 3)) {
          await api.ask("POST", "/api/take", { token: id, as: "bn0", key: `s0-${id}` }, bearer(B[0]!.token));
          await api.ask("POST", "/api/take", { token: id, as: "bn1", key: `s1-${id}` }, bearer(B[1]!.token));
        }
        await api.ask("POST", "/api/pass", { token: "deploy:api", as: "bn0", to: "bn2", key: "p0" }, bearer(B[0]!.token));
        const snapshot = async () => JSON.stringify(await Promise.all(ids.map((id) => api.ask("GET", `/api/status?token=${enc(id)}`, undefined, bearer(B[0]!.token)))));
        const before = await snapshot();

        const mine = new Set(A.map((a) => a.name));
        for (const s of sketches) {
          const caller = A[s.caller]!;
          const step: Step = { op: s.op, id: ids[s.id]!, as: caller.name, to: A[s.to]!.name, key: s.key, fence: s.fence };
          const [method, path, body] = request(step);
          const reply = await api.ask(method, path, body, bearer(caller.token));
          // Nothing of B is in any answer, and the team named in an answer is A's.
          for (const name of namesIn(reply.body)) expect(mine.has(name)).toBe(true);
          const team = (reply.body as Record<string, unknown>).team;
          if (team !== undefined) expect(team).toBe(ta);
          // A request by an honest caller is never refused as a token or a name.
          expect([401, 403]).not.toContain(reply.status);
        }
        expect(await snapshot()).toBe(before);
      }),
      { numRuns },
    );
  });
});

describe("Property 15: the stored name is the token's name", () => {
  const liar = fc.constantFrom("mallory", "an0", "an1", "an2", "AN1", "@an2");

  it("an `as` that is not the token's name is a 403 that changes nothing, and what is stored is always a token's name", () => {
    return fc.assert(
      fc.asyncProperty(teamName, fc.array(fc.record({ s: sketch, lie: fc.option(liar, { nil: undefined }) }), { minLength: 1, maxLength: 25 }), async (ta, list) => {
        const api = makeApi({ secrets: [SECRET] });
        const A = [0, 1, 2].map((i) => ({ name: `an${i}`, token: api.issue(ta, `an${i}`, kinds[i]!) }));
        const ids = ["deploy:web", "deploy:api", "release", "a/b", "deploy:web:eu"];
        const admin = bearer(A[0]!.token);
        const snapshot = async () => JSON.stringify(await Promise.all(ids.map((id) => api.ask("GET", `/api/status?token=${enc(id)}`, undefined, admin))));

        const accepted = new Set<string>();
        for (const { s, lie } of list) {
          const caller = A[s.caller]!;
          const as = lie ?? caller.name;
          const honest = as.replace(/^@/, "").toLowerCase() === caller.name;
          const [method, path, body] = request({ op: s.op, id: ids[s.id]!, as, to: A[s.to]!.name, key: s.key, fence: s.fence });
          const before = await snapshot();
          const reply = await api.ask(method, path, body, bearer(caller.token));
          if (s.op === "status") continue; // a status has no `as`
          if (honest) {
            accepted.add(caller.name);
            // A named pass names the next holder: that name is the passer's choice, a name of the team, and not a caller of this request.
            if (s.op === "pass") accepted.add(A[s.to]!.name);
            expect([401, 403]).not.toContain(reply.status);
          } else {
            expect(reply.status).toBe(403);
            expect((reply.body as { error: string }).error).toBe("as-mismatch");
            expect(await snapshot()).toBe(before);
          }
        }
        // Every holder and every queued name is the name of a token that made an accepted request, or the next holder that such a caller named in a pass.
        for (const id of ids) {
          const status = await api.ask("GET", `/api/status?token=${enc(id)}`, undefined, admin);
          for (const name of namesIn(status.body)) expect(accepted.has(name)).toBe(true);
        }
        // Nothing reached the open playground.
        for (const id of ids) {
          expect((await api.ask("GET", `/api/status?token=${enc(id)}&board=1`)).body).toEqual(id.includes("/") ? { error: "bad-input" } : { result: "free" });
        }
      }),
      { numRuns },
    );
  });

  it("a token whose scope does not cover the token id is a 403 that changes nothing; one that does is served", () => {
    return fc.assert(
      fc.asyncProperty(teamName, fc.array(sketch, { minLength: 1, maxLength: 15 }), async (ta, sketches) => {
        const api = makeApi({ secrets: [SECRET] });
        const scoped = api.issue(ta, "ana", "ci", { scope: ["deploy:"] });
        const admin = api.issue(ta, "boss");
        const ids = ["deploy:web", "deploy:api", "release", "xdeploy:web", "deploy"];
        for (const s of sketches) {
          const id = ids[s.id]!;
          const [method, path, body] = request({ op: s.op, id, as: "ana", to: "boss", key: s.key, fence: s.fence });
          const before = JSON.stringify(await Promise.all(ids.map((i) => api.ask("GET", `/api/status?token=${enc(i)}`, undefined, bearer(admin)))));
          const reply = await api.ask(method, path, body, bearer(scoped));
          if (id.startsWith("deploy:")) {
            expect([401, 403]).not.toContain(reply.status);
          } else {
            expect(reply.status).toBe(403);
            expect(reply.body).toMatchObject({ error: "forbidden", reason: "out-of-scope" });
            expect(JSON.stringify(await Promise.all(ids.map((i) => api.ask("GET", `/api/status?token=${enc(i)}`, undefined, bearer(admin)))))).toBe(before);
          }
        }
      }),
      { numRuns },
    );
  });

  it("a bad, forged or expired token is a 401 that changes nothing, and is never read as no token", () => {
    const edit = fc.record({ at: fc.nat(), ch: fc.constantFrom(..."abcxyzABCXYZ0189_-.") });
    return fc.assert(
      fc.asyncProperty(teamName, edit, fc.constantFrom("edit" as const, "other-secret" as const, "expired" as const, "garbage" as const, "no-scheme" as const), async (ta, e, kind) => {
        const api = makeApi({ secrets: [SECRET] });
        const good = api.issue(ta, "an0");
        await api.ask("POST", "/api/take", { token: "deploy:web", as: "an0", key: "k0" }, bearer(good));
        const admin = bearer(good);
        const before = JSON.stringify((await api.ask("GET", "/api/status?token=deploy:web", undefined, admin)).body);

        let header: string;
        if (kind === "edit") {
          const i = e.at % good.length;
          header = bearer(good[i] === e.ch ? good.slice(0, i) + (e.ch === "a" ? "b" : "a") + good.slice(i + 1) : good.slice(0, i) + e.ch + good.slice(i + 1));
        } else if (kind === "other-secret") {
          header = bearer(makeApi({ secrets: ["another-secret-0123456789"] }).issue(ta, "an0"));
        } else if (kind === "expired") {
          header = bearer(api.issue(ta, "an0", "person", { expiresAt: T0 - 1 }));
        } else if (kind === "garbage") {
          header = "Bearer not-a-token";
        } else {
          header = good; // the token without the word Bearer
        }

        const reply = await api.ask("POST", "/api/take", { token: "deploy:web", as: "an0", key: "k1" }, header);
        expect(reply.status).toBe(401);
        expect((reply.body as { error: string }).error).toBe("unauthorized");
        expect(JSON.stringify((await api.ask("GET", "/api/status?token=deploy:web", undefined, admin)).body)).toBe(before);
        // The playground baton of the same name was not made by the refused request.
        expect((await api.ask("GET", "/api/status?token=deploy:web&board=1")).body).toEqual({ result: "free" });
        // The token string is in no log line.
        expect(JSON.stringify(api.logs)).not.toContain(good);
      }),
      { numRuns },
    );
  });
});

describe("Property 16: the playground is today", () => {
  const ids = ["deploy:web", "deploy:api", "demo:loop", "demo:other", "deploy:web:eu", "a b"];
  const names = ["ana", "ben", "@Cy", "a b"];
  const stepArb = fc.record({
    op,
    id: fc.constantFrom(...ids),
    as: fc.constantFrom(...names),
    to: fc.constantFrom(...names),
    key,
    fence: fc.nat(4),
    board: fc.boolean(),
    junk: fc.option(fc.constantFrom("not json", "{}", '{"token":"deploy:web"}', "[]", ""), { nil: undefined }),
    advance: fc.constantFrom(0, 0, 1000, 5 * 60_000, 11 * 60_000),
  });

  it("without a token, a server with team tokens on answers every request as a server without them", () => {
    return fc.assert(
      fc.asyncProperty(fc.array(stepArb, { minLength: 1, maxLength: 30 }), async (steps) => {
        const plain = makeApi();
        const authed = makeApi({ secrets: [SECRET] });
        for (const s of steps) {
          plain.clock.now += s.advance;
          authed.clock.now += s.advance;
          let [method, path, body] = request(s);
          if (s.op === "status" && s.board) path += "&board=1";
          if (s.junk !== undefined && method === "POST") body = s.junk;
          const a = await plain.ask(method, path, body);
          const b = await authed.ask(method, path, body);
          expect(b).toEqual(a);
        }
      }),
      { numRuns },
    );
  });

  it("with team tokens on, a request without a token for an id that contains '/' is a 400 that changes nothing", () => {
    return fc.assert(
      fc.asyncProperty(fc.stringMatching(/^[a-z]{1,6}\/[A-Za-z0-9:._-]{1,10}$/), key, async (id, k) => {
        const authed = makeApi({ secrets: [SECRET] });
        const reply = await authed.ask("POST", "/api/take", { token: id, as: "ana", key: k });
        expect(reply).toEqual({ status: 400, body: { error: "bad-input" } });
        expect((await authed.ask("GET", `/api/status?token=${enc(id)}`)).status).toBe(400);
        // Without team tokens the same id is an ordinary token id, as before.
        const plain = makeApi();
        expect((await plain.ask("POST", "/api/take", { token: id, as: "ana", key: k })).status).toBe(200);
      }),
      { numRuns },
    );
  });
});
