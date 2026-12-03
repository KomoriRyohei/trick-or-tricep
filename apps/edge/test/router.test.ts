import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { route, type ObjectNamespace, type RouterEnv } from "../src/router.ts";

interface Call {
  name: string;
  method: string;
  path: string;
  headers: Record<string, string>;
  body: string;
}

/** Fake Durable Object namespaces that only write down what they were asked, and answer 200 `{"from":"object"}`. */
function fakeEnv() {
  const calls: { arena: Call[]; baton: Call[]; assets: string[] } = { arena: [], baton: [], assets: [] };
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
    BATON: ns(calls.baton),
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
    expect(calls).toEqual({ arena: [], baton: [], assets: [] });
  });

  it("sends a Deploy Baton request to the object of its token, with the prefix removed and nothing but the body and its type", async () => {
    const { env, calls } = fakeEnv();
    const res = await post(env, "/baton/api/take", { token: "deploy:web", as: "ann", key: "k1" });
    expect(await res.json()).toEqual({ from: "object" });
    expect(calls.baton).toHaveLength(1);
    const call = calls.baton[0]!;
    expect([call.name, call.method, call.path]).toEqual(["deploy:web", "POST", "/api/take"]);
    expect(JSON.parse(call.body)).toEqual({ token: "deploy:web", as: "ann", key: "k1" });
    expect(Object.keys(call.headers)).toEqual(["content-type"]); // no User-Agent, no address
    expect(calls.arena).toEqual([]);
  });

  it("sends status and check by the token in the query, keeping the query", async () => {
    const { env, calls } = fakeEnv();
    await send(env, "/baton/api/status?token=deploy%3Aweb");
    await send(env, "/baton/api/check?token=deploy:api&as=ann&fence=3");
    expect(calls.baton.map((c) => [c.name, c.path])).toEqual([
      ["deploy:web", "/api/status?token=deploy%3Aweb"],
      ["deploy:api", "/api/check?token=deploy:api&as=ann&fence=3"],
    ]);
  });

  it("every valid token reaches the object of exactly that name, once", async () => {
    await fc.assert(
      // `demo:*` tokens are the server's own and are refused for a write (a separate test below).
      fc.asyncProperty(fc.stringMatching(/^[A-Za-z0-9._:/-]{1,60}$/).filter((t) => !t.startsWith("demo:")), async (token) => {
        const { env, calls } = fakeEnv();
        await post(env, "/baton/api/take", { token, as: "ann", key: "k1" });
        expect(calls.baton.map((c) => c.name)).toEqual([token]);
      }),
      { numRuns: 100 },
    );
  });

  it("refuses without waking an object: a bad body, a token that is not an id, an unknown path, a body that is too large", async () => {
    const { env, calls } = fakeEnv();
    const a = await post(env, "/baton/api/take", { token: "t", as: "ann" });
    expect([a.status, await a.json()]).toEqual([400, { error: "bad-request" }]);
    const b = await send(env, "/baton/api/status?token=" + encodeURIComponent("no spaces allowed"));
    expect([b.status, await b.json()]).toEqual([400, { error: "bad-input" }]);
    const c = await send(env, "/baton/nothing-here");
    expect([c.status, await c.json()]).toEqual([404, { error: "not-found" }]);
    // /baton itself, opened in a browser, is the read-only board with this address in its commands. It needs no state either,
    // with or without a token in the query (the page's script asks /baton/api/status for it).
    for (const path of ["/baton", "/baton/", "/baton?token=deploy:api", "/baton/?token=deploy:api"]) {
      const page = await send(env, path);
      expect([page.status, page.headers.get("content-type")]).toEqual([200, "text/html; charset=utf-8"]);
      const body = await page.text();
      expect(body).toContain("export BATON_URL=https://example.test/baton\n");
      expect(body).toContain('src="/board/board-client.js"');
      expect(body).not.toMatch(/<(button|form|input)\b/); // the board never writes
    }
    const d = await post(env, "/baton/api/take", "x".repeat(5000));
    expect([d.status, await d.json()]).toEqual([400, { error: "bad-request" }]);
    // Deploy Baton's take body is not Bone Classic's: it has keys the game does not know, so it is refused here, and no arena is made.
    const e = await post(env, "/api/take", { token: "deploy:apart", as: "carol", key: "k1" });
    expect([e.status, await e.json()]).toEqual([400, { error: "bad request" }]);
    expect(calls).toEqual({ arena: [], baton: [], assets: [] });
  });

  it("refuses a write to any demo:* token before any object, answers another demo token without one, and sends demo:loop's status to its object", async () => {
    const { env, calls } = fakeEnv();
    const take = await post(env, "/baton/api/take", { token: "demo:loop", as: "ann", key: "k1" });
    expect([take.status, (await take.json() as { error: string }).error]).toEqual([403, "demo-token"]);
    const pass = await post(env, "/baton/api/pass", { token: "demo:other", as: "ann", to: "bob", key: "k2" });
    expect(pass.status).toBe(403);
    const other = await send(env, "/baton/api/status?token=demo:other&board=1");
    expect([other.status, await other.json()]).toEqual([200, { result: "free" }]);
    expect(calls.baton).toEqual([]);

    await send(env, "/baton/api/status?token=demo:loop&board=1");
    expect(calls.baton.map((c) => [c.name, c.path])).toEqual([["demo:loop", "/api/status?token=demo:loop&board=1"]]);
  });

  it("P20: sends Bone Classic's /api to the object of its arena only: the world by default, an arena of its own by ?arena=", async () => {
    const { env, calls } = fakeEnv();
    await send(env, "/api/state?me=ann");
    await send(env, "/api/state?me=ann&arena=world");
    await send(env, "/api/state?me=ann&arena=e2e-abc123");
    await post(env, "/api/take?arena=e2e-abc123", { me: "ann", seat: "s1", key: "k1", name: "Ann" });
    await post(env, "/api/shout?arena=e2e-abc123", { me: "ann", seat: "s1", key: "k2", fence: 1, text: "Abs?", loud: 50, typed: true });
    await post(env, "/api/cheer", { me: "ann" });
    expect(calls.arena.map((c) => c.name)).toEqual(["arena:world", "arena:world", "arena:e2e-abc123", "arena:e2e-abc123", "arena:e2e-abc123", "arena:world"]);
    expect(calls.arena[3]!.path).toBe("/api/take?arena=e2e-abc123");
    expect(JSON.parse(calls.arena[3]!.body)).toEqual({ me: "ann", seat: "s1", key: "k1", name: "Ann" });
    expect(calls.baton).toEqual([]);
  });

  it("refuses without waking an arena: a bad arena id, a bad body, a typed shout or a judge preview in the world, an unknown path", async () => {
    const { env, calls } = fakeEnv();
    const bad = await send(env, "/api/state?me=ann&arena=has%20space");
    expect([bad.status, await bad.json()]).toEqual([400, { error: "bad arena" }]);
    expect((await send(env, `/api/state?me=ann&arena=${"x".repeat(33)}`)).status).toBe(400);
    expect((await send(env, "/api/state")).status).toBe(400);
    const extra = await post(env, "/api/shout?arena=t", { me: "ann", seat: "s", key: "k", fence: 1, text: "x", loud: 1, score: 100 });
    expect(extra.status).toBe(400);
    const typed = await post(env, "/api/shout", { me: "ann", seat: "s", key: "k", fence: 1, text: "hello", loud: 50, typed: true });
    expect([typed.status, await typed.json()]).toEqual([403, { error: "typed-not-allowed" }]);
    expect((await post(env, "/api/judge-preview", { text: "hello" })).status).toBe(404);
    expect((await send(env, "/api/nothing")).status).toBe(404);
    expect(calls.arena).toEqual([]);
  });

  it("lets a typed shout and the judge preview through outside the world arena", async () => {
    const { env, calls } = fakeEnv();
    await post(env, "/api/shout?arena=e2e-x", { me: "ann", seat: "s", key: "k", fence: 1, text: "hello", loud: 50, typed: true });
    await post(env, "/api/judge-preview?arena=e2e-x", { text: "hello" });
    expect(calls.arena.map((c) => c.name)).toEqual(["arena:e2e-x", "arena:e2e-x"]);
  });

  it("never routes an internal path to an object", async () => {
    const { env, calls } = fakeEnv();
    await post(env, "/_internal/demo-init", { token: "demo-ann-1" });
    await send(env, "/api/../_internal/demo-init");
    expect(calls.arena).toEqual([]);
    expect(calls.baton).toEqual([]);
  });

  it("serves everything else from Static Assets, and a path that only starts like /baton is not Deploy Baton", async () => {
    const { env, calls } = fakeEnv();
    for (const path of ["/", "/src/client/main.js", "/src/shared/poses.js", "/batonx/api/status?token=t", "/nothing-here"]) {
      expect(await (await send(env, path)).text()).toBe("asset");
    }
    expect(calls.assets).toEqual(["/", "/src/client/main.js", "/src/shared/poses.js", "/batonx/api/status", "/nothing-here"]);
    expect(calls.baton).toEqual([]);
  });

  it("is a 500 and not a crash when an object fails", async () => {
    const { env } = fakeEnv();
    env.BATON = { idFromName: (n) => n, get: (() => ({ fetch: async () => { throw new Error("down"); } })) as never };
    const res = await post(env, "/baton/api/take", { token: "t", as: "ann", key: "k1" });
    expect([res.status, await res.json()]).toEqual([500, { error: "internal" }]);
  });
});
