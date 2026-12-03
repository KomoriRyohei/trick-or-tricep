import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBoneHandler } from "../server.ts";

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

describe("the Node server (house judge only)", () => {
  it("serves the page, and the browser's sources with the types stripped, and nothing from the server's folders", async () => {
    const page = await fetch(base + "/");
    expect([page.status, page.headers.get("content-type")]).toEqual([200, "text/html; charset=utf-8"]);
    expect(await page.text()).toContain('src="/src/client/main.ts"');
    const mod = await fetch(base + "/src/shared/poses.ts");
    expect(mod.status).toBe(200);
    expect(mod.headers.get("content-type")).toMatch(/javascript/);
    expect(await mod.text()).not.toContain(": number");
    for (const p of ["/src/game/arena.ts", "/src/judge/judge.ts", "/src/http/api.ts", "/src/shared/../game/arena.ts", "/nothing"]) expect((await fetch(base + p)).status, p).toBe(404);
  });

  it("plays a round in an arena of its own: take, a typed shout, the belt moves, the record shows it", async () => {
    const arena = "node-test";
    const got = await (await post(`/api/take?arena=${arena}`, { me: "ann", seat: "s1", key: "k1", name: "Ann" })).json();
    expect(got).toMatchObject({ result: "received", fence: 1 });
    const out = await (await post(`/api/shout?arena=${arena}`, { me: "ann", seat: "s1", key: "k2", fence: 1, text: "Abs? That's a xylophone!", loud: 80, name: "Ann", typed: true })).json();
    expect(out).toMatchObject({ ok: true, judge: "house", took: true });
    expect(out.parts.volume).toBe(24);
    const state = await (await fetch(`${base}/api/state?arena=${arena}&me=bob`)).json();
    expect(state.belt).toMatchObject({ name: "Ann", mine: false });
    expect(state.judge).toBe("house");
    expect(state.record.some((r: { text: string }) => /typed \(test\)/.test(r.text))).toBe(true);
  });

  it("refuses a typed shout in the world arena", async () => {
    const res = await post("/api/shout", { me: "ann", seat: "s1", key: "k1", fence: 1, text: "hello", loud: 5, typed: true });
    expect(res.status).toBe(403);
    expect((await fetch(`${base}/api/state?me=viewer`)).status).toBe(200);
    expect((await post("/api/judge-preview", { text: "hello" })).status).toBe(404);
  });

  it("gives exactly one of two simultaneous presses the microphone", async () => {
    const [a, b] = await Promise.all([post("/api/take?arena=race1", { me: "ann", seat: "a", key: "ka" }), post("/api/take?arena=race1", { me: "ben", seat: "b", key: "kb" })]);
    const results = [(await a.json()).result, (await b.json()).result].sort();
    expect(results).toEqual(["queued", "received"]);
  });
});
