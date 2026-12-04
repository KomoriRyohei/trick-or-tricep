import { createCallerAuth } from "@one-baton/kit";
import { describe, expect, it } from "vitest";
import type { ApiRequest } from "../../../archive/deploy-baton/src/api.ts";
import { createBatonObject } from "../src/baton-object.ts";
import { CALLER_HEADER, forwardTo, readCaller, toApiRequest } from "../src/http.ts";
import { route, type ObjectNamespace, type RouterEnv } from "../src/router.ts";
import { fakeStorage } from "./support/fake-storage.ts";

/** Team tokens on the Worker (deploy-baton Requirements 19 to 22): the router verifies, scopes the object's name, and tells it who is calling. */

const SECRET = "worker-secret-0123456789abcdef";
const issuer = createCallerAuth({ secrets: [SECRET] });

interface Call {
  name: string;
  method: string;
  path: string;
  headers: Record<string, string>;
  body: string;
}

function fakeEnv(secrets?: string) {
  const calls: Call[] = [];
  const baton: ObjectNamespace = {
    idFromName: (name) => name,
    get: ((id: string) => ({
      fetch: async (request: Request) => {
        const url = new URL(request.url);
        calls.push({ name: id, method: request.method, path: url.pathname + url.search, headers: Object.fromEntries(request.headers), body: await request.text() });
        return Response.json({ from: "object" });
      },
    })) as never,
  };
  const never: ObjectNamespace = { idFromName: (n) => n, get: (() => { throw new Error("the arena is not used here"); }) as never };
  const env: RouterEnv = { ARENA: never, BATON: baton, ...(secrets === undefined ? {} : { BATON_AUTH_SECRETS: secrets }) };
  return { env, calls };
}

const send = (env: RouterEnv, path: string, init?: RequestInit) => route(new Request(`https://example.test${path}`, init), env);
const post = (env: RouterEnv, path: string, body: unknown, headers: Record<string, string> = {}) =>
  send(env, path, { method: "POST", headers: { "content-type": "application/json", "user-agent": "secret-agent", ...headers }, body: JSON.stringify(body) });
const auth = (token: string) => ({ authorization: `Bearer ${token}` });

describe("the router with team tokens", () => {
  it("sends a team's request to the object of `team/<token id>`, with the id scoped in the body and the caller in one internal header", async () => {
    const { env, calls } = fakeEnv(SECRET);
    const token = issuer.issue({ team: "acme", name: "ana", kind: "person" });
    const res = await post(env, "/baton/api/take", { token: "deploy:web", as: "ana", key: "k1" }, auth(token));
    expect(await res.json()).toEqual({ from: "object" });
    const call = calls[0]!;
    expect([call.name, call.method, call.path]).toEqual(["acme/deploy:web", "POST", "/api/take"]);
    expect(JSON.parse(call.body)).toEqual({ token: "acme/deploy:web", as: "ana", key: "k1" });
    expect(Object.keys(call.headers).sort()).toEqual(["content-type", CALLER_HEADER]);
    expect(JSON.parse(call.headers[CALLER_HEADER]!)).toEqual({ team: "acme", name: "ana", kind: "person" });
    // The token itself, and the User-Agent, never go to the object.
    expect(JSON.stringify(call)).not.toContain(token);
    expect(JSON.stringify(call)).not.toContain("secret-agent");
  });

  it("scopes a status read too, and two teams reach two objects", async () => {
    const { env, calls } = fakeEnv(SECRET);
    const acme = issuer.issue({ team: "acme", name: "ana", kind: "person" });
    const zeta = issuer.issue({ team: "zeta", name: "ana", kind: "person" });
    await send(env, "/baton/api/status?token=deploy:web&board=1", { headers: auth(acme) });
    await send(env, "/baton/api/status?token=deploy:web&board=1", { headers: auth(zeta) });
    expect(calls.map((c) => c.name)).toEqual(["acme/deploy:web", "zeta/deploy:web"]);
    expect(calls[0]!.path).toBe("/api/status?token=acme%2Fdeploy%3Aweb&board=1");
    expect(calls[0]!.headers[CALLER_HEADER]).toBeDefined();
    expect(Object.keys(calls[0]!.headers)).toEqual([CALLER_HEADER]);
  });

  it("with no token the request is forwarded exactly as before, to the object of the plain token id", async () => {
    const { env, calls } = fakeEnv(SECRET);
    await post(env, "/baton/api/take", { token: "deploy:web", as: "ann", key: "k1" });
    await send(env, "/baton/api/status?token=deploy%3Aweb");
    expect(calls.map((c) => [c.name, c.path])).toEqual([["deploy:web", "/api/take"], ["deploy:web", "/api/status?token=deploy%3Aweb"]]);
    expect(Object.keys(calls[0]!.headers)).toEqual(["content-type"]);
    expect(JSON.parse(calls[0]!.body)).toEqual({ token: "deploy:web", as: "ann", key: "k1" });
  });

  it("refuses without waking an object: a bad token (401), a scope (403), a name that is not the token's (403), a playground id with a slash (400)", async () => {
    const { env, calls } = fakeEnv(SECRET);
    const ana = issuer.issue({ team: "acme", name: "ana", kind: "person" });
    const ci = issuer.issue({ team: "acme", name: "ci", kind: "ci", scope: ["deploy:"] });
    const body = { token: "deploy:web", as: "ana", key: "k1" };
    const bad = await post(env, "/baton/api/take", body, auth("obk_v1.x.y"));
    expect([bad.status, await bad.json()]).toEqual([401, { error: "unauthorized", reason: "malformed" }]);
    const scope = await post(env, "/baton/api/take", { ...body, token: "release:web", as: "ci" }, auth(ci));
    expect([scope.status, (await scope.json() as { error: string }).error]).toEqual([403, "forbidden"]);
    const liar = await post(env, "/baton/api/take", { ...body, as: "ben" }, auth(ana));
    expect([liar.status, (await liar.json() as { error: string }).error]).toEqual([403, "as-mismatch"]);
    const slash = await post(env, "/baton/api/take", { ...body, token: "acme/deploy:web" });
    expect([slash.status, await slash.json()]).toEqual([400, { error: "bad-input" }]);
    expect(calls).toEqual([]);
  });

  it("is today's router when no secret is set: the header is ignored and the page has no token field", async () => {
    const { env, calls } = fakeEnv();
    const token = issuer.issue({ team: "acme", name: "ana", kind: "person" });
    await post(env, "/baton/api/take", { token: "deploy:web", as: "ana", key: "k1" }, auth(token));
    expect(calls[0]!.name).toBe("deploy:web");
    expect(Object.keys(calls[0]!.headers)).toEqual(["content-type"]);
    expect(await (await send(env, "/baton")).text()).not.toContain("teamToken");
    expect(await (await send(fakeEnv(SECRET).env, "/baton")).text()).toContain('id="teamToken"');
  });

  it("answers a secret that is too short as an internal error and wakes no object", async () => {
    const { env, calls } = fakeEnv("short");
    const res = await send(env, "/baton/api/status?token=deploy:web");
    expect(res.status).toBe(500);
    expect(calls).toEqual([]);
  });
});

describe("the caller header", () => {
  it("is read back only in the expected shape", () => {
    const sent = forwardTo("/api/take", "POST", "{}", { team: "acme", name: "ana", kind: "agent" });
    expect(readCaller(sent.headers.get(CALLER_HEADER))).toEqual({ team: "acme", name: "ana", kind: "agent" });
    for (const junk of [null, "", "not json", "[]", '{"team":"A b","name":"ana","kind":"ci"}', '{"team":"acme","name":"Ana","kind":"ci"}', '{"team":"acme","name":"ana","kind":"root"}']) {
      expect(readCaller(junk)).toBeNull();
    }
    expect(toApiRequest(new Request("https://object.internal/api/status?token=t", { headers: { [CALLER_HEADER]: "garbage" } }))).not.toHaveProperty("caller");
  });
});

describe("a Durable Object with a caller", () => {
  const req = (method: string, path: string, body?: unknown, caller?: ApiRequest["caller"]): ApiRequest => {
    const [p, q = ""] = path.split("?");
    return { method, path: p!, query: new URLSearchParams(q), body: async () => (body === undefined ? "" : JSON.stringify(body)), ...(caller ? { caller } : {}) };
  };

  it("records the kind of each name, and a status says the team and the kinds; without a caller nothing is added or written", async () => {
    const storage = fakeStorage();
    const object = createBatonObject({ storage, now: () => 1_000_000, holdMs: 600_000, log: () => {} });
    const id = "acme/deploy:web";
    await object.fetch(req("POST", "/api/take", { token: id, as: "ana", key: "k1" }, { team: "acme", name: "ana", kind: "person" }));
    await object.fetch(req("POST", "/api/take", { token: id, as: "kiro-agent", key: "k2" }, { team: "acme", name: "kiro-agent", kind: "agent" }));
    const status = await object.fetch(req("GET", `/api/status?token=${encodeURIComponent(id)}`, undefined, { team: "acme", name: "ana", kind: "person" }));
    expect(status.body).toMatchObject({ holder: "ana", queue: ["kiro-agent"], team: "acme", kinds: { ana: "person", "kiro-agent": "agent" } });

    const plain = await object.fetch(req("GET", `/api/status?token=${encodeURIComponent(id)}`));
    expect(plain.body).not.toHaveProperty("team");

    // A kind is written once, and only when it changes.
    const writes: string[] = [];
    const watched = { ...storage, kv: { ...storage.kv, put: (k: string, v: unknown) => { writes.push(k); storage.kv.put(k, v); } } };
    const again = createBatonObject({ storage: watched, now: () => 1_000_000, holdMs: 600_000, log: () => {} });
    await again.fetch(req("POST", "/api/take", { token: id, as: "ana", key: "k3" }, { team: "acme", name: "ana", kind: "person" }));
    expect(writes.filter((k) => k.startsWith("kind:"))).toEqual([]);
  });
});
