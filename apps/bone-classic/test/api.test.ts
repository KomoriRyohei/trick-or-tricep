import { describe, expect, it } from "vitest";
import { createArena, type Arena } from "../src/game/arena.ts";
import { memoryStorage } from "../src/game/storage.ts";
import { handleBone, planBone, type ApiReply, type ApiRequest } from "../src/http/api.ts";
import { fakeAi, fakeClock } from "./support/world.ts";

function req(method: string, path: string, query = "", body?: unknown): ApiRequest {
  const text = body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body);
  return { method, path, query: new URLSearchParams(query), body: async () => text };
}

function server() {
  const clock = fakeClock();
  const ai = fakeAi();
  const arenas = new Map<string, Arena>();
  const arenaFor = (id: string): Arena => {
    let a = arenas.get(id);
    if (!a) {
      // fake shouts ("s44") are not calls: this test is about the routes, so the belt rule of eligibility is let through (the arena's test seam)
      a = createArena({ storage: memoryStorage(), now: clock.now, world: id === "world", ai: ai.run, eligibility: () => true });
      arenas.set(id, a);
    }
    return a;
  };
  const call = (method: string, path: string, query = "", body?: unknown): Promise<ApiReply> => handleBone(arenaFor, req(method, path, query, body));
  return { call, arenas, clock, ai };
}

const take = (s: ReturnType<typeof server>, arena: string, me: string, seat: string) =>
  s.call("POST", "/api/take", `arena=${arena}`, { me, seat, key: `k-${seat}`, name: me });

describe("P13: typed shouts and the judge preview", () => {
  it("are refused in the world arena before any object is reached, and the refusal changes nothing", async () => {
    for (const query of ["", "arena=world"]) {
      const typed = await planBone(req("POST", "/api/shout", query, { me: "ann", seat: "s1", key: "k1", fence: 1, text: "hi", loud: 50, typed: true }));
      expect(typed).toEqual({ reply: { status: 403, body: { error: "typed-not-allowed" } } });
      const preview = await planBone(req("POST", "/api/judge-preview", query, { text: "hi" }));
      expect(preview).toEqual({ reply: { status: 404, body: { error: "not found" } } });
    }
    const s = server();
    const out = await s.call("POST", "/api/shout", "", { me: "ann", seat: "s1", key: "k1", fence: 1, text: "s50", loud: 50, typed: true });
    expect(out.status).toBe(403);
    expect(s.arenas.size).toBe(0);
  });

  it("the arena itself refuses a typed shout in the world too (a second line of defence)", async () => {
    const clock = fakeClock();
    const world = createArena({ storage: memoryStorage(), now: clock.now, world: true });
    const out = await world.shout({ me: "ann", seat: "s1", key: "k1", fence: 1, text: "hello", loud: 50, typed: true });
    expect(out).toEqual({ status: 403, body: { error: "typed-not-allowed" } });
  });

  it("work elsewhere: a typed shout is marked 'typed (test)' in the record, and counts like any other", async () => {
    const s = server();
    const got = await take(s, "e2e-x", "ann", "seat1");
    expect(got.body).toMatchObject({ result: "received", fence: 1 });
    const shout = await s.call("POST", "/api/shout", "arena=e2e-x", { me: "ann", seat: "seat1", key: "k1", fence: 1, text: "s44", loud: 50, name: "Ann", typed: true });
    expect(shout.status).toBe(200);
    expect(shout.body).toMatchObject({ total: 44 + 15, took: true, typed: true });
    const state = await s.call("GET", "/api/state", "arena=e2e-x&me=ann&seat=seat1");
    const record = (state.body as { record: { text: string }[] }).record.map((r) => r.text);
    expect(record.some((t) => /scored 59/.test(t) && /typed \(test\)/.test(t))).toBe(true);
    const preview = await s.call("POST", "/api/judge-preview", "arena=e2e-x", { text: "s20" });
    expect(preview).toMatchObject({ status: 200, body: { judge: "ai", parts: { bite: 20 } } });
  });
});

describe("P12: arenas are apart", () => {
  it("a shout, a queue and a cheer in one arena change nothing in another", async () => {
    const s = server();
    await take(s, "a1", "ann", "sa");
    await take(s, "a1", "bob", "sb");
    await s.call("POST", "/api/shout", "arena=a1", { me: "ann", seat: "sa", key: "k", fence: 1, text: "s40", loud: 0, name: "Ann", typed: true });
    await s.call("POST", "/api/cheer", "arena=a1", { me: "ann" });
    const a1 = (await s.call("GET", "/api/state", "arena=a1&me=zed")).body as any;
    const a2 = (await s.call("GET", "/api/state", "arena=a2&me=zed")).body as any;
    expect(a1.belt.score).toBe(40);
    expect(a1.audience.cheers).toBe(1);
    expect(a2.belt).toMatchObject({ score: 0, version: 0 });
    expect(a2.hall).toEqual([]);
    expect(a2.record).toEqual([]);
    expect(a2.mic).toMatchObject({ state: "free", waiting: 0 });
    expect(a2.audience.cheers).toBe(0);
    // the same fence in the other arena is nobody's
    const cross = await s.call("POST", "/api/shout", "arena=a2", { me: "ann", seat: "sa", key: "k2", fence: 1, text: "s70", loud: 0, typed: true });
    expect(cross.status).toBe(409);
    const world = (await s.call("GET", "/api/state", "me=zed")).body as any;
    expect(world.belt.score).toBe(0);
  });

  it("two presses at the same instant in an arena: one receives, one is queued", async () => {
    const s = server();
    const [a, b] = await Promise.all([take(s, "race", "ann", "sa"), take(s, "race", "ben", "sb")]);
    expect([a.body, b.body].map((x) => (x as { result: string }).result).sort()).toEqual(["queued", "received"]);
  });
});

describe("what the server accepts", () => {
  it("refuses a bad arena, a bad id, a body with an extra key (a claimed score among them), a body that is not JSON, and a text that is too long", async () => {
    const cases: [string, string, string, unknown, number][] = [
      ["GET", "/api/state", "me=ann&arena=has space", undefined, 400],
      ["GET", "/api/state", `me=ann&arena=${"x".repeat(33)}`, undefined, 400],
      ["GET", "/api/state", "", undefined, 400],
      ["GET", "/api/state", "me=bad id", undefined, 400],
      ["POST", "/api/take", "arena=t", { me: "ann", seat: "s", key: "k", score: 100 }, 400],
      ["POST", "/api/shout", "arena=t", { me: "ann", seat: "s", key: "k", fence: 1, text: "x", loud: 1, total: 100 }, 400],
      ["POST", "/api/shout", "arena=t", { me: "ann", seat: "s", key: "k", fence: -1, text: "x", loud: 1 }, 400],
      ["POST", "/api/shout", "arena=t", { me: "ann", seat: "s", key: "k", fence: 1.5, text: "x", loud: 1 }, 400],
      ["POST", "/api/shout", "arena=t", { me: "ann", seat: "s", key: "k", fence: 1, text: "x".repeat(401), loud: 1 }, 400],
      ["POST", "/api/shout", "arena=t", { me: "ann", seat: "s", key: "k", fence: 1, text: 7, loud: 1 }, 400],
      ["POST", "/api/shout", "arena=t", { me: "ann", seat: "s", key: "k", fence: 1, text: "x", loud: "100" }, 400],
      ["POST", "/api/take", "arena=t", "{not json", 400],
      ["POST", "/api/take", "arena=t", "[]", 400],
      ["POST", "/api/nothing", "arena=t", {}, 404],
      ["GET", "/api/take", "arena=t", undefined, 404],
      ["GET", "/elsewhere", "", undefined, 404],
    ];
    for (const [method, path, query, body, status] of cases) {
      const plan = await planBone(req(method, path, query, body));
      expect("reply" in plan, `${method} ${path}?${query} ${JSON.stringify(body)}`).toBe(true);
      expect((plan as { reply: ApiReply }).reply.status).toBe(status);
    }
  });

  it("names the arena of a good request, with the world as the default", async () => {
    const world = await planBone(req("GET", "/api/state", "me=ann"));
    expect(world).toMatchObject({ arena: "world", world: true });
    const other = await planBone(req("POST", "/api/cheer", "arena=my-room", { me: "ann" }));
    expect(other).toMatchObject({ arena: "my-room", world: false });
  });

  it("answers a body that is too large as bad, without waking an arena", async () => {
    const big: ApiRequest = { method: "POST", path: "/api/take", query: new URLSearchParams("arena=t"), body: async () => null };
    expect(await planBone(big)).toEqual({ reply: { status: 400, body: { error: "bad request" } } });
  });
});
