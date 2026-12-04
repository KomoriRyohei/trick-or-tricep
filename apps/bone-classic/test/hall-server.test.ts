import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBoneHandler } from "../server.ts";
import { INTRO_MS } from "../src/shared/round.ts";

let base = "";
let close: () => Promise<void> = async () => {};
beforeAll(async () => {
  const server = createServer(createBoneHandler());
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
});
afterAll(() => close());

const post = (path: string, body: unknown) => fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const CALL = "Nice wings! I can see the sky through your back! Hollow bones, zero percent body!";

describe("the Node server (house judge only)", () => {
  it("serves the hall at / and /hall, and the browser's sources with the types stripped, and nothing from the server's folders", async () => {
    for (const path of ["/", "/hall"]) {
      const page = await fetch(base + path);
      expect([page.status, page.headers.get("content-type")]).toEqual([200, "text/html; charset=utf-8"]);
      expect(await page.text()).toContain('src="/src/client/hall.ts"');
    }
    const mod = await fetch(base + "/src/shared/contest.ts");
    expect(mod.status).toBe(200);
    expect(mod.headers.get("content-type")).toMatch(/javascript/);
    expect(await mod.text()).not.toContain(": number");
    for (const p of ["/src/game/contest.ts", "/src/judge/judge.ts", "/src/http/hall-api.ts", "/src/shared/../game/contest.ts", "/nothing"]) expect((await fetch(base + p)).status, p).toBe(404);
  });

  it("plays a round in a contest of its own: a place, a round, a typed cheer, the record marks it", async () => {
    const q = "c=nodetest1";
    expect(await (await post(`/api/hall/step?${q}`, { me: "ann", key: "k1", kind: "werewolf", name: "Ann", place: 1 })).json()).toMatchObject({ result: "placed", place: 1 });
    await post(`/api/hall/join?${q}`, { me: "bob", role: "seat", name: "Bob" });
    expect(await (await post(`/api/hall/start?${q}`, { me: "bob" })).json()).toMatchObject({ started: true });
    const s = await (await fetch(`${base}/api/hall/state?${q}&me=bob`)).json();
    // the number call comes first: the round runs, no pose is on yet and a cheer is refused (25.14)
    expect(s.round).toMatchObject({ running: true, intro: true });
    expect(s.round.poses.map((p: { name: string }) => p.name)).toEqual(["Front double biceps", "Back double biceps", "Posedown"]);
    const early = await (await post(`/api/hall/cheer?${q}`, { me: "bob", key: "k1", place: 1, fence: s.places[1].fence, text: CALL, loud: 80, name: "Bob", typed: true })).json();
    expect(early).toMatchObject({ refused: true, reason: "no-round" });
    // the real clock: wait for the number call to end, then the same cheer is taken
    await new Promise((resolve) => setTimeout(resolve, INTRO_MS + 150));
    const out = await (await post(`/api/hall/cheer?${q}`, { me: "bob", key: "k2", place: 1, fence: s.places[1].fence, text: CALL, loud: 80, name: "Bob", typed: true })).json();
    expect(out).toMatchObject({ ok: true, shown: true, judge: "house" });
    expect(out.parts.volume).toBe(24);
    const after = await (await fetch(`${base}/api/hall/state?${q}&me=ann`)).json();
    expect(after.record.some((r: { text: string }) => /typed \(test\)/.test(r.text))).toBe(true);
    expect(after.round.cheers[0]).toMatchObject({ name: "Bob", place: 1 });
  }, 20_000);

  it("gives exactly one of two simultaneous requests for one place the place", async () => {
    const [a, b] = await Promise.all([post("/api/hall/step?c=nodetest2", { me: "ann", key: "ka", kind: "mummy", place: 0 }), post("/api/hall/step?c=nodetest2", { me: "ben", key: "kb", kind: "monster", place: 0 })]);
    expect([(await a.json()).result, (await b.json()).result].sort()).toEqual(["placed", "taken"]);
  });

  it("answers the arena's old routes with 404 and a bad contest with 400", async () => {
    for (const path of ["/api/state?me=x", "/api/belt", "/api/judge-preview"]) expect((await fetch(base + path)).status, path).toBe(404);
    expect((await fetch(`${base}/api/hall/state?c=BAD&me=x`)).status).toBe(400);
  });
});
