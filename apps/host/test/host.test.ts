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

describe("one server, two apps", () => {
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

  it("serves Bone Classic's browser sources with the types stripped, and none of its server code", async () => {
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

  it("answers a typed cheer in a round of its own with the house judge, and refuses the arena's old routes", async () => {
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
    // The game's /api/take is gone; the baton's take is only under /baton.
    const boneTake = await post("/api/take", { token: "deploy:apart", as: "carol", key: "k1" });
    expect(boneTake.status).toBe(404);
    const after = await fetch(`${base}/baton/api/status?token=${encodeURIComponent("deploy:apart")}`);
    expect(after.status).toBe(404); // nothing was created in the baton

    // /baton/ is the baton's board, not the ghost's page and not a JSON answer.
    const root = await fetch(base + "/baton/");
    expect(root.status).toBe(200);
    expect(root.headers.get("content-type")).toMatch(/^text\/html/);
    expect(await root.text()).toContain("Deploy Baton");

    // The game's state is not under /baton, and the baton's status is not at the root.
    expect((await fetch(`${base}/baton/api/hall/state?c=abcd1234&me=x`)).status).toBe(404);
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
