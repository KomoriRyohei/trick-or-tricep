import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INTRO_MS } from "../../bone-classic/src/shared/round.ts";
import { startHost } from "../server.ts";

let base = "";
let close: () => Promise<void>;
beforeAll(async () => {
  const s = await startHost({ port: 0 }); // 127.0.0.1, a free port; one server for every test, as in production
  base = s.url;
  close = s.close;
});
afterAll(() => close());

const post = (path: string, body: unknown) =>
  fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("one server, one work", () => {
  it("serves the hall's page and /api/hall/state at the root (house judge only)", async () => {
    const page = await fetch(base + "/");
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toMatch(/^text\/html/);
    expect(await page.text()).toContain("Costume Contest");

    const state = await fetch(base + "/api/hall/state?c=hosttest1&me=host-test");
    expect(state.status).toBe(200);
    const body = (await state.json()) as { places: { house: boolean }[]; judge: string };
    expect(body.places).toHaveLength(5);
    expect(body.places.every((p) => p.house)).toBe(true);
    expect(body.judge).toBe("house");
  });

  it("serves the browser sources with the types stripped, and none of the server code", async () => {
    const res = await fetch(base + "/src/shared/poses.ts");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/javascript/);
    expect((await fetch(base + "/src/game/contest.ts")).status).toBe(404);
    expect((await fetch(base + "/src/judge/judge.ts")).status).toBe(404);
    expect((await fetch(base + "/src/client/hall.ts")).status).toBe(200);
  });

  it("P20: gives exactly one of two simultaneous requests for one place the place, in a contest of its own, and keeps contests apart", async () => {
    const [a, b] = await Promise.all([
      post("/api/hall/step?c=hostrace1", { me: "ann", key: "ka", kind: "mummy", place: 1 }).then((r) => r.json() as Promise<{ result: string }>),
      post("/api/hall/step?c=hostrace1", { me: "ben", key: "kb", kind: "werewolf", place: 1 }).then((r) => r.json() as Promise<{ result: string }>),
    ]);
    expect([a.result, b.result].sort()).toEqual(["placed", "taken"]);
    const other = (await (await fetch(base + "/api/hall/state?c=hostother1&me=x")).json()) as { places: { house: boolean }[] };
    expect(other.places.every((p) => p.house)).toBe(true);
  });

  it("answers a typed cheer in a round of its own with the house judge, and refuses the old routes", async () => {
    await post("/api/hall/join?c=hosttyped", { me: "bob", role: "seat", name: "Bob" });
    await post("/api/hall/start?c=hosttyped", { me: "bob" });
    const s = (await (await fetch(base + "/api/hall/state?c=hosttyped&me=bob")).json()) as { places: { fence: number }[]; round: { intro: boolean } };
    // the number call comes first (25.14): no cheer is taken until the first pose starts
    expect(s.round.intro).toBe(true);
    const text = "Nice wings! I can see the sky through your back! Hollow bones, zero percent body!";
    const early = await post("/api/hall/cheer?c=hosttyped", { me: "bob", key: "k0", place: 0, fence: s.places[0]!.fence, text, loud: 40, typed: true });
    expect(await early.json()).toMatchObject({ refused: true, reason: "no-round" });
    await new Promise((resolve) => setTimeout(resolve, INTRO_MS + 150));
    const out = await post("/api/hall/cheer?c=hosttyped", { me: "bob", key: "k1", place: 0, fence: s.places[0]!.fence, text, loud: 40, typed: true });
    expect(out.status).toBe(200);
    expect(await out.json()).toMatchObject({ ok: true, judge: "house" });
    for (const path of ["/api/state?me=x", "/api/take", "/api/shout", "/api/judge-preview"]) expect((await post(path, { me: "x" })).status).toBe(404);
  }, 20_000);

  it("answers /healthz with 200 ok", async () => {
    const res = await fetch(base + "/healthz");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("ok");
  });

  it("answers an unknown path with 404, and has no route under /baton", async () => {
    expect((await fetch(base + "/nothing-here")).status).toBe(404);
    expect((await fetch(base + "/baton")).status).toBe(404);
    expect((await fetch(base + "/baton/api/status?token=t")).status).toBe(404);
    expect((await post("/baton/api/take", { token: "t", as: "ann", key: "k1" })).status).toBe(404);
  });
});
