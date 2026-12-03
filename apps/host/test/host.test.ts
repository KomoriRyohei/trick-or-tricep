import { afterAll, beforeAll, describe, expect, it } from "vitest";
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

describe("one server, two apps", () => {
  it("serves Bone Classic's page and /api/state at the root (house judge only)", async () => {
    const page = await fetch(base + "/");
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toMatch(/^text\/html/);
    expect(await page.text()).toContain("Bone Classic");

    const state = await fetch(base + "/api/state?me=host-test");
    expect(state.status).toBe(200);
    const body = (await state.json()) as { mic: { state: string }; belt: { score: number }; judge: string };
    expect(body).toMatchObject({ mic: { state: "free" }, belt: { score: 0 }, judge: "house" });
  });

  it("serves Bone Classic's browser sources with the types stripped, and none of its server code", async () => {
    const res = await fetch(base + "/src/shared/poses.ts");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/javascript/);
    expect((await fetch(base + "/src/game/arena.ts")).status).toBe(404);
    expect((await fetch(base + "/src/judge/judge.ts")).status).toBe(404);
  });

  it("P20: gives exactly one of two simultaneous presses the microphone, in an arena of its own, and keeps arenas apart", async () => {
    const [a, b] = await Promise.all([
      post("/api/take?arena=host-race", { me: "ann", seat: "sa", key: "ka" }).then((r) => r.json() as Promise<{ result: string }>),
      post("/api/take?arena=host-race", { me: "ben", seat: "sb", key: "kb" }).then((r) => r.json() as Promise<{ result: string }>),
    ]);
    expect([a.result, b.result].sort()).toEqual(["queued", "received"]);
    const other = (await (await fetch(base + "/api/state?arena=host-other&me=x")).json()) as { mic: { state: string; waiting: number } };
    expect(other.mic).toMatchObject({ state: "free", waiting: 0 });
  });

  it("refuses a typed shout and the judge preview in the world arena, and takes a typed shout elsewhere", async () => {
    expect((await post("/api/shout", { me: "ann", seat: "s", key: "k", fence: 1, text: "hi", loud: 1, typed: true })).status).toBe(403);
    expect((await post("/api/judge-preview", { text: "hi" })).status).toBe(404);
    await post("/api/take?arena=host-typed", { me: "ann", seat: "s", key: "k0" });
    const out = await post("/api/shout?arena=host-typed", { me: "ann", seat: "s", key: "k1", fence: 1, text: "Abs? That's a xylophone!", loud: 40, typed: true });
    expect(out.status).toBe(200);
    expect(await out.json()).toMatchObject({ ok: true, judge: "house", took: true });
  });

  it("serves Deploy Baton under /baton: status, take, and a second take is queued", async () => {
    const token = "deploy:status-check";
    const missing = await fetch(`${base}/baton/api/status?token=${encodeURIComponent(token)}`);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "no-such-token" });

    const first = await post("/baton/api/take", { token, as: "alice", key: "k1" });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ result: "received", fence: 0 });

    const status = await fetch(`${base}/baton/api/status?token=${encodeURIComponent(token)}`);
    expect(status.status).toBe(200);
    expect(JSON.stringify(await status.json())).toContain("alice");

    const second = await post("/baton/api/take", { token, as: "bob", key: "k2" });
    expect(await second.json()).toEqual({ result: "queued", position: 1 });
  });

  it("gives exactly one of two simultaneous takes the baton", async () => {
    const token = "deploy:race";
    const [a, b] = await Promise.all([
      post("/baton/api/take", { token, as: "ann", key: "ka" }).then((r) => r.json() as Promise<{ result: string }>),
      post("/baton/api/take", { token, as: "ben", key: "kb" }).then((r) => r.json() as Promise<{ result: string }>),
    ]);
    expect([a.result, b.result].sort()).toEqual(["queued", "received"]);
  });

  it("serves the read-only board at /baton and /baton/?token=..., with this address in its commands, and its script", async () => {
    for (const path of ["/baton", "/baton/", "/baton?token=deploy:api", "/baton/?token=deploy:api"]) {
      const page = await fetch(base + path);
      expect([page.status, page.headers.get("content-type")]).toEqual([200, "text/html; charset=utf-8"]);
      const body = await page.text();
      expect(body).toContain(`export BATON_URL=${base}/baton\n`);
      expect(body).toContain('src="/board/board-client.js"');
      expect(body).not.toMatch(/<(button|form|input)\b/); // the board never writes
    }
    // The script and the module it imports arrive with the types stripped and the specifier rewritten to .js.
    const client = await fetch(base + "/board/board-client.js");
    expect([client.status, client.headers.get("content-type")]).toEqual([200, "text/javascript; charset=utf-8"]);
    const code = await client.text();
    expect(code).toContain('from "./board.js"');
    expect(code).not.toContain("PollState,"); // no type import is left
    const view = await fetch(base + "/board/board.js");
    expect(view.status).toBe(200);
    expect(await view.text()).toContain("export function boardView");
    expect((await fetch(base + "/board/other.js")).status).toBe(404);
    // An unknown token stays what it was for the API; the board is what shows it as free.
    const status = await fetch(`${base}/baton/api/status?token=deploy:never-made`);
    expect([status.status, await status.json()]).toEqual([404, { error: "no-such-token" }]);
  });

  it("answers /healthz with 200 ok", async () => {
    const res = await fetch(base + "/healthz");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("ok");
  });

  it("answers an unknown path with 404", async () => {
    expect((await fetch(base + "/nothing-here")).status).toBe(404);
    expect((await fetch(base + "/baton/nothing-here")).status).toBe(404);
    expect((await fetch(base + "/batonx/api/status?token=t")).status).toBe(404);
  });

  it("keeps the two apps' paths apart", async () => {
    // Bone Classic's /api/take is not the baton's: the baton's take body has keys the game does not know, so it is refused, not answered as a take.
    const boneTake = await post("/api/take", { token: "deploy:apart", as: "carol", key: "k1" });
    expect(boneTake.status).toBe(400);
    expect(await boneTake.json()).toEqual({ error: "bad request" }); // the game's wording; the baton's would be "bad-request"
    const after = await fetch(`${base}/baton/api/status?token=${encodeURIComponent("deploy:apart")}`);
    expect(after.status).toBe(404); // nothing was created in the baton

    // /baton/ is the baton's board, not the ghost's page and not a JSON answer.
    const root = await fetch(base + "/baton/");
    expect(root.status).toBe(200);
    expect(root.headers.get("content-type")).toMatch(/^text\/html/);
    expect(await root.text()).toContain("Deploy Baton");

    // The game's state is not under /baton, and the baton's status is not at the root.
    expect((await fetch(`${base}/baton/api/state?me=x`)).status).toBe(404);
    expect((await fetch(`${base}/api/status?token=t`)).status).toBe(404);
  });

  it("passes holdMs on to Deploy Baton: the status shows the hold time that was set", async () => {
    const s = await startHost({ port: 0, holdMs: 123_000 });
    try {
      const token = "deploy:hold";
      await fetch(`${s.url}/baton/api/take`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, as: "alice", key: "k1" }) });
      const status = (await (await fetch(`${s.url}/baton/api/status?token=${encodeURIComponent(token)}`)).json()) as { leftMs: number };
      // Real time passes between the two requests, so the time left is a little under the setting.
      expect(status.leftMs).toBeGreaterThan(120_000);
      expect(status.leftMs).toBeLessThanOrEqual(123_000);
    } finally {
      await s.close();
    }
  });
});
