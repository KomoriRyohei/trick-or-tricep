import { describe, expect, it } from "vitest";
import type { ApiRequest } from "../../../archive/deploy-baton/src/api.ts";
import { DEMO_STEPS } from "../../../archive/noppera/src/game/demo.ts";
import { seedFace } from "../../../archive/noppera/src/http/api.ts";
import { createBatonObject } from "../src/baton-object.ts";
import { createGhostObject } from "../src/ghost-object.ts";
import { fakeStorage } from "./support/fake-storage.ts";

const req = (method: string, path: string, body?: unknown): ApiRequest => {
  const [p, q = ""] = path.split("?");
  return { method, path: p!, query: new URLSearchParams(q), body: async () => (body === undefined ? "" : JSON.stringify(body)) };
};

describe("Deploy Baton object", () => {
  const HOLD = 5000;
  function make() {
    let clock = 1_000_000;
    const storage = fakeStorage();
    const object = createBatonObject({ storage, now: () => clock, holdMs: HOLD, log: () => {} });
    const take = (as: string, key: string) => object.fetch(req("POST", "/api/take", { token: "deploy:web", as, key }));
    const status = () => object.fetch(req("GET", "/api/status?token=deploy:web"));
    return { storage, object, take, status, tick: (ms: number) => (clock += ms), now: () => clock };
  }

  it("sets the alarm for the end of the hold when someone takes the right", async () => {
    const w = make();
    const t0 = w.now();
    expect((await w.take("ann", "k1")).body).toEqual({ result: "received", fence: 0 });
    expect(w.storage.alarm).toBe(t0 + HOLD);
    expect((await w.take("bob", "k2")).body).toEqual({ result: "queued", position: 1 });
    expect(w.storage.alarm).toBe(t0 + HOLD); // a queued caller does not move it
  });

  it("when the alarm rings after the hold, the head of the queue is the holder and the alarm is cleared", async () => {
    const w = make();
    await w.take("ann", "k1");
    await w.take("bob", "k2");
    w.tick(HOLD);
    await w.object.alarm();
    expect((await w.status()).body).toMatchObject({ holder: "bob", state: "delivered", fence: 1, expired: false });
    expect(w.storage.alarm).toBeNull();
    expect((await w.take("bob", "k3")).body).toEqual({ result: "received", fence: 1 });
    expect(w.storage.alarm).toBe(w.now() + HOLD); // bob's own hold begins now
  });

  it("an alarm that rings early or twice changes nothing", async () => {
    const w = make();
    await w.take("ann", "k1");
    await w.take("bob", "k2");
    w.tick(HOLD - 1);
    await w.object.alarm();
    expect((await w.status()).body).toMatchObject({ holder: "ann" });
    w.tick(1);
    await w.object.alarm();
    const after = JSON.stringify((await w.status()).body);
    await w.object.alarm();
    expect(JSON.stringify((await w.status()).body)).toBe(after);
  });

  it("with nobody queued the alarm releases the right", async () => {
    const w = make();
    await w.take("ann", "k1");
    w.tick(HOLD);
    await w.object.alarm();
    expect((await w.status()).body).toMatchObject({ holder: "ann", state: "released" });
    expect(w.storage.alarm).toBeNull();
  });
});

describe("demo loop object", () => {
  function make() {
    let clock = 1_000_000;
    const storage = fakeStorage();
    const object = createBatonObject({ storage, now: () => clock, holdMs: 600_000, log: () => {} });
    const status = () => object.fetch(req("GET", "/api/status?token=demo:loop&board=1"));
    const ring = async () => {
      clock = storage.alarm!;
      storage.alarm = null; // the platform clears an alarm when it rings
      await object.alarm();
    };
    return { storage, object, status, ring, tick: (ms: number) => (clock += ms), now: () => clock };
  }

  it("a status request makes the first step and sets an alarm for the next; the board has a holder to show", async () => {
    const w = make();
    const t0 = w.now();
    const answer = await w.status();
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({ result: "status", holder: "ana", state: "held", fence: 0, leftMs: 20_000 });
    expect(w.storage.alarm).toBeGreaterThanOrEqual(t0 + 6000);
    // Asked again at once: no second step, same alarm.
    const alarm = w.storage.alarm;
    await w.status();
    expect(w.storage.kv.get("loop:n")).toBe(1);
    expect(w.storage.alarm).toBe(alarm);
  });

  it("keeps ringing, one step per ring, while a request was seen in the last minute, and stops setting alarms after it", async () => {
    const w = make();
    await w.status();
    let rings = 0;
    while (w.storage.alarm !== null) {
      await w.ring();
      if (++rings > 100) throw new Error("the loop never stops");
    }
    expect(rings).toBeGreaterThan(3); // it moved while watched
    expect(rings).toBeLessThan(15); // and ended about a minute after the one request, at 6 seconds a step at the least
    const after = (await w.status()).body as { fence: number };
    expect(typeof after.fence).toBe("number");
    expect(w.storage.alarm).not.toBeNull(); // watched again: it rings again
  });

  it("a ring long after the last request does nothing and sets no alarm", async () => {
    const w = make();
    await w.status();
    const n = w.storage.kv.get<number>("loop:n");
    w.tick(10 * 60_000);
    await w.object.alarm();
    expect(w.storage.kv.get("loop:n")).toBe(n);
    expect(w.storage.alarm).toBeNull();
  });
});

describe("ghost object", () => {
  const NOW = 1_700_000_000_000;
  const body = (o: unknown) => async () => JSON.stringify(o);

  it("runs the fast-forward demo from alarms, one step per ring, and erases the copy of the face at the end", async () => {
    let clock = NOW;
    const storage = fakeStorage();
    const demo = createGhostObject({ storage, now: () => clock, threshold: 60, sendDemo: async () => {} });
    await demo.initDemo({ token: "demo-ann-1", me: "ann", name: "handle:1", face: seedFace() });
    await demo.initDemo({ token: "demo-ann-1", me: "ann", name: "handle:1", face: seedFace() }); // a repeat changes nothing

    let rings = 0;
    while (storage.alarm !== null) {
      expect(storage.alarm).toBeGreaterThanOrEqual(clock);
      clock = storage.alarm;
      storage.alarm = null; // the platform clears an alarm when it rings
      await demo.alarm();
      if (++rings > 50) throw new Error("the demo does not end");
    }
    expect(rings).toBe(DEMO_STEPS.length);
    expect(storage.kv.get("demo:face")).toBeUndefined();

    const state = await demo.fetch({ method: "GET", path: "/api/state", query: new URLSearchParams("me=ann&token=demo-ann-1"), body: async () => "" });
    expect(state.status).toBe(200);
    expect(state.body).toMatchObject({ token: "demo-ann-1", demo: true, isHolder: false, reign: 2 });
    expect((state.body as { notices: unknown[] }).notices).toHaveLength(4); // three turned away, then the one who took it
  });

  it("starts a demo only for the holder who has lent a face, and counts demo tokens in its own storage", async () => {
    const sent: string[] = [];
    const storage = fakeStorage();
    const real = createGhostObject({ storage, now: () => NOW, threshold: 60, sendDemo: async (i) => void sent.push(i.token) });
    const refused = await real.fetch({ method: "POST", path: "/api/demo/start", query: new URLSearchParams(), body: body({ me: "ann" }) });
    expect([refused.status, refused.body]).toEqual([409, { error: "lend a face first" }]);
    expect(sent).toEqual([]);
    expect(storage.kv.get("meta:demoCount")).toBeUndefined();
  });

  it("the real ghost starts with its seed face, and a bad request is 400", async () => {
    const real = createGhostObject({ storage: fakeStorage(), now: () => NOW, threshold: 60, sendDemo: async () => {} });
    const state = await real.fetch({ method: "GET", path: "/api/state", query: new URLSearchParams("me=ann"), body: async () => "" });
    expect(state.body).toMatchObject({ token: "noppera", demo: false, reign: 1, isHolder: false });
    const bad = await real.fetch({ method: "POST", path: "/api/attempt", query: new URLSearchParams(), body: body({ me: "ann", key: "k", pose: "short", src: "cam" }) });
    expect([bad.status, bad.body]).toEqual([400, { error: "bad request" }]);
  });
});
