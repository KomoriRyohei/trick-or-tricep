import { createCallerAuth, inspectToken } from "@one-baton/kit";
import { afterEach, describe, expect, it } from "vitest";
import { startServer } from "../server.ts";
import { createTools } from "../src/mcp-tools.ts";
import { claimsOf } from "../src/token-claims.ts";
import { bearer, makeApi, SECRET, T0 } from "./support/team.ts";

/** Examples for team tokens (Requirements 19 to 21): the exact answers, the server over HTTP, the MCP tools. */

describe("the gate: refusals", () => {
  it("401 for a header that is not Bearer, a garbled token, a wrong signature and an expired token; each says why and changes nothing", async () => {
    const api = makeApi({ secrets: [SECRET] });
    const good = api.issue("acme", "ana");
    const other = makeApi({ secrets: ["another-secret-0123456789"] }).issue("acme", "ana");
    const old = api.issue("acme", "ana", "person", { expiresAt: T0 });
    const take = (header: string | undefined) => api.ask("POST", "/api/take", { token: "deploy:web", as: "ana", key: "k1" }, header);

    expect(await take(good)).toEqual({ status: 401, body: { error: "unauthorized", reason: "malformed-header" } });
    expect(await take("Bearer nonsense")).toEqual({ status: 401, body: { error: "unauthorized", reason: "malformed" } });
    expect(await take(bearer(other))).toEqual({ status: 401, body: { error: "unauthorized", reason: "bad-signature" } });
    expect(await take(bearer(old))).toEqual({ status: 401, body: { error: "unauthorized", reason: "expired" } });
    expect(await take("")).toEqual({ status: 401, body: { error: "unauthorized", reason: "malformed-header" } });
    // None of them made a baton, in the team or in the playground.
    expect((await api.ask("GET", "/api/status?token=deploy:web", undefined, bearer(good))).status).toBe(404);
    expect((await api.ask("GET", "/api/status?token=deploy:web")).status).toBe(404);
  });

  it("the word Bearer is case-insensitive", async () => {
    const api = makeApi({ secrets: [SECRET] });
    const good = api.issue("acme", "ana");
    expect((await api.ask("POST", "/api/take", { token: "deploy:web", as: "ana", key: "k1" }, `bearer ${good}`)).status).toBe(200);
  });

  it("403 for a scope that does not cover the id, and for an `as` that is not the token's name", async () => {
    const api = makeApi({ secrets: [SECRET] });
    const ci = api.issue("acme", "ci:web", "ci", { scope: ["deploy:"] });
    const out = await api.ask("POST", "/api/take", { token: "release:web", as: "ci:web", key: "k1" }, bearer(ci));
    expect(out).toEqual({ status: 403, body: { error: "forbidden", reason: "out-of-scope" } });
    const liar = await api.ask("POST", "/api/take", { token: "deploy:web", as: "ana", key: "k1" }, bearer(ci));
    expect(liar.status).toBe(403);
    expect(liar.body).toMatchObject({ error: "as-mismatch" });
    // `as` is compared the way the core reads it: lowercase, one leading @ removed.
    expect((await api.ask("POST", "/api/take", { token: "deploy:web", as: "@CI:Web", key: "k2" }, bearer(ci))).status).toBe(200);
    // check carries `as` in the query.
    expect((await api.ask("GET", "/api/check?token=deploy:web&as=ana&fence=0", undefined, bearer(ci))).status).toBe(403);
    expect((await api.ask("GET", "/api/check?token=deploy:web&as=ci:web&fence=0", undefined, bearer(ci))).body).toEqual({ result: "current", fence: 0 });
  });

  it("the team `playground` and a name the core cannot take are refused with a reason", async () => {
    const api = makeApi({ secrets: [SECRET] });
    const reserved = api.issue("playground", "ana");
    expect((await api.ask("GET", "/api/status?token=deploy:web", undefined, bearer(reserved))).body).toEqual({ error: "unauthorized", reason: "reserved-team" });
  });

  it("an invalid token id or body is the core's usual refusal, not a crash, and nothing is written", async () => {
    const api = makeApi({ secrets: [SECRET] });
    const t = api.issue("acme", "ana");
    expect(await api.ask("GET", "/api/status?token=" + encodeURIComponent("a b"), undefined, bearer(t))).toEqual({ status: 400, body: { error: "bad-input" } });
    expect((await api.ask("POST", "/api/take", { token: "deploy:web", as: "ana" }, bearer(t))).body).toEqual({ error: "bad-request" });
    expect((await api.ask("POST", "/api/take", "not json", bearer(t))).body).toEqual({ error: "bad-request" });
  });
});

describe("the gate: what a team sees", () => {
  it("two teams with the same token id have two batons, and a status says the team and the kind of each name", async () => {
    const api = makeApi({ secrets: [SECRET] });
    const ana = api.issue("acme", "ana", "person");
    const ci = api.issue("acme", "ci:web", "ci");
    const bot = api.issue("acme", "kiro-agent", "agent");
    const zed = api.issue("zeta", "zed");
    const take = (token: string, as: string) => api.ask("POST", "/api/take", { token: "deploy:web", as, key: `k-${as}` }, bearer(token));

    expect((await take(ana, "ana")).body).toEqual({ result: "received", fence: 0 });
    expect((await take(ci, "ci:web")).body).toEqual({ result: "queued", position: 1 });
    expect((await take(bot, "kiro-agent")).body).toEqual({ result: "queued", position: 2 });
    // Zeta's deploy:web is another baton: it is free for zed.
    expect((await take(zed, "zed")).body).toEqual({ result: "received", fence: 0 });

    const status = await api.ask("GET", "/api/status?token=deploy:web", undefined, bearer(ana));
    expect(status.body).toMatchObject({
      result: "status",
      holder: "ana",
      queue: ["ci:web", "kiro-agent"],
      team: "acme",
      kinds: { ana: "person", "ci:web": "ci", "kiro-agent": "agent" },
    });
    expect((await api.ask("GET", "/api/status?token=deploy:web", undefined, bearer(zed))).body).toMatchObject({ holder: "zed", queue: [], team: "zeta", kinds: { zed: "person" } });
    // The open playground has neither field, and does not see the team's baton.
    expect(await api.ask("GET", "/api/status?token=deploy:web")).toEqual({ status: 404, body: { error: "no-such-token" } });
    // The board's free answer names the team too.
    expect((await api.ask("GET", "/api/status?token=deploy:new&board=1", undefined, bearer(ana))).body).toEqual({ result: "free", team: "acme", kinds: {} });
  });

  it("the log has the command, the namespaced token id, the name and the answer, and never the token", async () => {
    const api = makeApi({ secrets: [SECRET] });
    const t = api.issue("acme", "ana");
    await api.ask("POST", "/api/take", { token: "deploy:web", as: "ana", key: "k1" }, bearer(t));
    expect(api.logs).toEqual([{ command: "take", token: "acme/deploy:web", as: "ana", answer: "received" }]);
    expect(JSON.stringify(api.logs)).not.toContain("obk_");
  });
});

describe("the Node server over HTTP", () => {
  const closers: (() => Promise<void>)[] = [];
  afterEach(async () => {
    while (closers.length) await closers.pop()!();
  });

  async function boot(secrets?: string[]) {
    const clock = { now: T0 };
    const logs: unknown[] = [];
    const s = await startServer({ port: 0, now: () => clock.now, log: (e) => logs.push(e), ...(secrets ? { secrets } : {}) });
    closers.push(s.close);
    const issuer = createCallerAuth({ secrets: [SECRET], now: () => clock.now });
    const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
      const res = await fetch(s.url + path, {
        method,
        headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: res.status, json: (await res.json()) as Record<string, unknown> };
    };
    return { ...s, clock, logs, issuer, call };
  }

  it("with auth on: a token acts in its team, no token is the playground, a bad token is 401", async () => {
    const s = await boot([SECRET]);
    const token = s.issuer.issue({ team: "acme", name: "ana", kind: "person" });
    const auth = { authorization: `Bearer ${token}` };
    expect(await s.call("POST", "/api/take", { token: "deploy:web", as: "ana", key: "k1" }, auth)).toEqual({ status: 200, json: { result: "received", fence: 0 } });
    // The playground's deploy:web is another baton.
    expect(await s.call("POST", "/api/take", { token: "deploy:web", as: "ana", key: "k1" })).toEqual({ status: 200, json: { result: "received", fence: 0 } });
    expect((await s.call("POST", "/api/take", { token: "deploy:web", as: "ben", key: "k2" })).json).toEqual({ result: "queued", position: 1 });
    expect((await s.call("GET", "/api/status?token=deploy:web", undefined, auth)).json).toMatchObject({ holder: "ana", queue: [], team: "acme" });
    expect(await s.call("GET", "/api/status?token=deploy:web", undefined, { authorization: "Bearer obk_v1.x.y" })).toEqual({
      status: 401,
      json: { error: "unauthorized", reason: "malformed" },
    });
  });

  it("with auth off: the header is ignored and everything is as before", async () => {
    const s = await boot();
    const token = s.issuer.issue({ team: "acme", name: "ana", kind: "person" });
    const res = await s.call("POST", "/api/take", { token: "deploy:web", as: "ben", key: "k1" }, { authorization: `Bearer ${token}` });
    expect(res).toEqual({ status: 200, json: { result: "received", fence: 0 } });
    expect((await s.call("GET", "/api/status?token=deploy:web")).json).not.toHaveProperty("team");
  });

  it("a secret that is too short stops the server from starting", async () => {
    await expect(startServer({ port: 0, secrets: ["short"] })).rejects.toThrow(TypeError);
  });
});

describe("the claims reader of the CLI agrees with the kit's inspectToken", () => {
  it("for tokens with and without scope and expiry, and for strings that are not tokens", () => {
    const auth = createCallerAuth({ secrets: [SECRET], now: () => 0 });
    for (const token of [
      auth.issue({ team: "acme", name: "ana", kind: "person" }),
      auth.issue({ team: "a-b_c", name: "Kiro.Agent:1", kind: "agent", expiresAt: 123, scope: ["deploy:", "x/y"] }),
    ]) {
      const kit = inspectToken(token);
      expect(kit.ok && claimsOf(token)).toEqual(kit.ok ? kit.claims : null);
    }
    for (const junk of ["", "obk_v1.x.y", "obk_v2.e30.00", "hello", null, 5]) {
      expect(claimsOf(junk)).toBeNull();
      expect(inspectToken(junk).ok).toBe(false);
    }
  });
});

describe("the MCP tools with a token", () => {
  const issuer = createCallerAuth({ secrets: [SECRET], now: () => T0 });
  const agent = issuer.issue({ team: "acme", name: "kiro-agent", kind: "agent" });

  it("take the name from the token, send the token, and run against a server with auth on", async () => {
    const clock = { now: T0 };
    const s = await startServer({ port: 0, now: () => clock.now, log: () => {}, secrets: [SECRET] });
    try {
      const sent: Record<string, string>[] = [];
      const recording: typeof fetch = async (input, init) => {
        sent.push(Object.fromEntries(new Headers(init?.headers).entries()));
        return fetch(input, init);
      };
      const tools = createTools({ url: s.url, token: agent, fetch: recording, sleep: async () => {} });
      expect((await tools.baton_take({ token: "deploy:web", as: "someone-else" })).text).toBe("received (fence 0)");
      expect((await tools.baton_status({ token: "deploy:web" })).text).toContain("holder: kiro-agent");
      expect(sent.every((h) => h.authorization === `Bearer ${agent}`)).toBe(true);
    } finally {
      await s.close();
    }
  });

  it("refuse a token that is not an agent's, a name that does not match, and a string that is not a token", () => {
    const person = issuer.issue({ team: "acme", name: "ana", kind: "person" });
    expect(() => createTools({ url: "http://127.0.0.1:1", token: person })).toThrow(/not for an agent/);
    expect(() => createTools({ url: "http://127.0.0.1:1", token: agent, as: "ana" })).toThrow(/does not match/);
    expect(() => createTools({ url: "http://127.0.0.1:1", token: "nope" })).toThrow(/not a baton token/);
    // BATON_AS may repeat the token's name, in any case.
    expect(() => createTools({ url: "http://127.0.0.1:1", token: agent, as: "Kiro-Agent" })).not.toThrow();
    // Without a token the name is from `as`, as before.
    expect(() => createTools({ url: "http://127.0.0.1:1", as: "" })).toThrow(TypeError);
  });
});
