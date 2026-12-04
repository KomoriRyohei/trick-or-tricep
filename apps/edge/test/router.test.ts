import { describe, expect, it } from "vitest";
import { route, type ObjectNamespace, type RouterEnv } from "../src/router.ts";

interface Call {
  name: string;
  method: string;
  path: string;
  headers: Record<string, string>;
  body: string;
}

/** A fake Durable Object namespace that only writes down what it was asked, and answers 200 `{"from":"object"}`. */
function fakeEnv() {
  const calls: { arena: Call[]; assets: string[] } = { arena: [], assets: [] };
  const ns = (list: Call[]): ObjectNamespace => ({
    idFromName: (name) => name,
    get: ((id: string) => ({
      fetch: async (request: Request) => {
        const url = new URL(request.url);
        list.push({ name: id, method: request.method, path: url.pathname + url.search, headers: Object.fromEntries(request.headers), body: await request.text() });
        return Response.json({ from: "object" });
      },
    })) as never,
  });
  const env: RouterEnv = {
    ARENA: ns(calls.arena),
    ASSETS: { fetch: async (request) => { calls.assets.push(new URL(request.url).pathname); return new Response("asset"); } },
  };
  return { env, calls };
}

const send = (env: RouterEnv, path: string, init?: RequestInit) => route(new Request(`https://example.test${path}`, init), env);
const post = (env: RouterEnv, path: string, body: unknown) =>
  send(env, path, { method: "POST", headers: { "content-type": "application/json", "user-agent": "secret-agent", "cf-connecting-ip": "203.0.113.9" }, body: typeof body === "string" ? body : JSON.stringify(body) });

describe("routing", () => {
  it("answers GET /healthz itself", async () => {
    const { env, calls } = fakeEnv();
    const res = await send(env, "/healthz");
    expect([res.status, await res.text()]).toEqual([200, "ok"]);
    expect(calls).toEqual({ arena: [], assets: [] });
  });

  it("P20: sends the hall's /api/hall/* to the object of its contest only, `contest:<id>`, with the path, the query and the body", async () => {
    const { env, calls } = fakeEnv();
    await send(env, "/api/hall/state?c=abcd1234&me=ann");
    await send(env, "/api/hall/state?c=zzzz9999&me=ann");
    await post(env, "/api/hall/step?c=abcd1234", { me: "ann", key: "k1", kind: "mummy", name: "Ann" });
    await post(env, "/api/hall/cheer?c=zzzz9999", { me: "bob", key: "k2", place: 1, fence: 3, text: "Nice wraps!", loud: 50, typed: true });
    expect(calls.arena.map((c) => c.name)).toEqual(["contest:abcd1234", "contest:zzzz9999", "contest:abcd1234", "contest:zzzz9999"]);
    expect(calls.arena[2]!.path).toBe("/api/hall/step?c=abcd1234");
    expect(JSON.parse(calls.arena[2]!.body)).toEqual({ me: "ann", key: "k1", kind: "mummy", name: "Ann" });
  });

  it("passes on only the body and its type: no User-Agent, no address", async () => {
    const { env, calls } = fakeEnv();
    await post(env, "/api/hall/step?c=abcd1234", { me: "ann", key: "k1", kind: "mummy" });
    expect(Object.keys(calls.arena[0]!.headers)).toEqual(["content-type"]);
  });

  it("refuses without waking a contest: a bad contest id, a bad body, an extra key, an unknown path, a route that is not the hall's", async () => {
    const { env, calls } = fakeEnv();
    const bad = await send(env, "/api/hall/state?c=has%20space&me=ann");
    expect([bad.status, await bad.json()]).toEqual([400, { error: "bad contest" }]);
    expect((await send(env, "/api/hall/state?me=ann")).status).toBe(400);
    expect((await send(env, `/api/hall/state?c=${"x".repeat(13)}&me=ann`)).status).toBe(400);
    expect((await send(env, "/api/hall/state?c=abcd1234")).status).toBe(400);
    const extra = await post(env, "/api/hall/beat?c=abcd1234", { me: "ann", image: [1] });
    expect(extra.status).toBe(400);
    expect((await post(env, "/api/hall/step?c=abcd1234", "x".repeat(5000))).status).toBe(400);
    expect((await send(env, "/api/hall/nothing?c=abcd1234")).status).toBe(404);
    for (const path of ["/api/state?me=ann", "/api/take", "/api/shout", "/api/cheer", "/api/judge-preview", "/api/nothing"]) expect((await post(env, path, { me: "ann" })).status).toBe(404);
    expect(calls.arena).toEqual([]);
  });

  it("never routes an internal path to an object", async () => {
    const { env, calls } = fakeEnv();
    await post(env, "/_internal/anything", { token: "x" });
    await send(env, "/api/../_internal/anything");
    expect(calls.arena).toEqual([]);
  });

  it("serves everything else from Static Assets, and /baton is just another path with no route of its own", async () => {
    const { env, calls } = fakeEnv();
    for (const path of ["/", "/hall", "/src/client/hall.js", "/src/shared/poses.js", "/baton", "/baton/api/status?token=t", "/nothing-here"]) {
      expect(await (await send(env, path)).text()).toBe("asset");
    }
    expect(calls.assets).toEqual(["/", "/hall", "/src/client/hall.js", "/src/shared/poses.js", "/baton", "/baton/api/status", "/nothing-here"]);
    expect(calls.arena).toEqual([]);
  });

  it("is a 500 and not a crash when an object fails", async () => {
    const { env } = fakeEnv();
    env.ARENA = { idFromName: (n) => n, get: (() => ({ fetch: async () => { throw new Error("down"); } })) as never };
    const res = await post(env, "/api/hall/step?c=abcd1234", { me: "ann", key: "k1", kind: "mummy" });
    expect([res.status, await res.json()]).toEqual([500, { error: "internal" }]);
  });
});
