import { afterEach, describe, expect, it } from "vitest";
import { startServer, type LogEntry } from "../server.ts";

const T0 = 1_700_000_000_000;
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

async function boot() {
  const clock = { now: T0 };
  const logs: LogEntry[] = [];
  const s = await startServer({ port: 0, now: () => clock.now, log: (e) => logs.push(e) });
  closers.push(s.close);
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(s.url + path, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    return { status: res.status, json: (await res.json()) as Record<string, unknown> };
  };
  return { ...s, clock, logs, call };
}

describe("server", () => {
  it("listens on 127.0.0.1 only", async () => {
    const s = await boot();
    expect(s.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it("answers with the status codes of Requirement 7.5", async () => {
    const s = await boot();
    expect(await s.call("GET", "/api/status?token=deploy:web")).toEqual({ status: 404, json: { error: "no-such-token" } });
    expect(await s.call("POST", "/api/take", { token: "deploy:web", as: "alice", key: "k1" })).toEqual({ status: 200, json: { result: "received", fence: 0 } });
    expect(await s.call("POST", "/api/take", { token: "deploy:web", as: "alice", key: "k2" })).toEqual({ status: 200, json: { result: "already-holding", fence: 0 } });
    expect(await s.call("POST", "/api/take", { token: "deploy:web", as: "@Bob", key: "k3" })).toEqual({ status: 200, json: { result: "queued", position: 1 } });

    const status = await s.call("GET", "/api/status?token=deploy:web");
    expect(status.status).toBe(200);
    expect(status.json).toMatchObject({ result: "status", holder: "alice", state: "held", version: 0, fence: 0, queue: ["bob"], heldForMs: 0, leftMs: 10 * 60_000, expired: false });

    expect(await s.call("POST", "/api/pass", { token: "deploy:web", as: "bob", to: "carol", key: "p1" })).toEqual({ status: 409, json: { error: "not-holder" } });
    expect(await s.call("POST", "/api/pass", { token: "deploy:web", as: "alice", to: "alice", key: "p2" })).toEqual({ status: 409, json: { error: "self-pass" } });
    expect(await s.call("POST", "/api/pass", { token: "deploy:none", as: "alice", to: "bob", key: "p3" })).toEqual({ status: 404, json: { error: "no-such-token" } });
    expect(await s.call("POST", "/api/pass", { token: "deploy:web", as: "alice", to: "bad name", key: "p4" })).toEqual({ status: 400, json: { error: "bad-input" } });
    expect(await s.call("POST", "/api/pass", { token: "deploy:web", as: "alice", to: "bob", key: "p5" })).toEqual({ status: 200, json: { result: "handed", to: "bob", version: 1 } });
    expect(await s.call("POST", "/api/take", { token: "deploy:web", as: "carol", key: "p5" })).toEqual({ status: 409, json: { error: "key-reused" } });
  });

  it("a pass without `to` is a release: to the head of the queue, or let go", async () => {
    const s = await boot();
    const t = "deploy:web";
    await s.call("POST", "/api/take", { token: t, as: "alice", key: "k1" });
    await s.call("POST", "/api/take", { token: t, as: "bob", key: "k2" });
    expect(await s.call("POST", "/api/pass", { token: t, as: "bob", key: "r0" })).toEqual({ status: 409, json: { error: "not-holder" } });
    expect(await s.call("POST", "/api/pass", { token: t, as: "alice", key: "r1" })).toEqual({ status: 200, json: { result: "handed", to: "bob", version: 1 } });
    expect(await s.call("POST", "/api/take", { token: t, as: "bob", key: "k3" })).toEqual({ status: 200, json: { result: "received", fence: 1 } });
    expect(await s.call("POST", "/api/pass", { token: t, as: "bob", key: "r2" })).toEqual({ status: 200, json: { result: "released" } });
    const status = await s.call("GET", `/api/status?token=${t}`);
    expect(status).toMatchObject({ status: 200, json: { result: "status", holder: "bob", state: "released", leftMs: 0, queue: [] } });
    expect(await s.call("POST", "/api/take", { token: t, as: "carol", key: "k4" })).toEqual({ status: 200, json: { result: "received", fence: 2 } });
    // A resend of the release gives the first answer.
    expect(await s.call("POST", "/api/pass", { token: t, as: "bob", key: "r2" })).toEqual({ status: 200, json: { result: "released" } });
  });

  it("a take that is no longer true is 409 lost, with no fence", async () => {
    const s = await boot();
    const t = "deploy:web";
    await s.call("POST", "/api/take", { token: t, as: "alice", key: "k1" });
    await s.call("POST", "/api/pass", { token: t, as: "alice", to: "bob", key: "p1" });
    // alice sends her first take again: the token is bob's now (delivered, not confirmed yet).
    expect(await s.call("POST", "/api/take", { token: t, as: "alice", key: "k1" })).toEqual({
      status: 409,
      json: { result: "lost", holder: "bob", state: "delivered" },
    });
    expect(await s.call("POST", "/api/take", { token: t, as: "bob", key: "k2" })).toEqual({ status: 200, json: { result: "received", fence: 1 } });
    expect(await s.call("POST", "/api/take", { token: t, as: "alice", key: "k1" })).toEqual({
      status: 409,
      json: { result: "lost", holder: "bob", state: "held" },
    });
  });

  it("GET /api/check: 200 current, 409 stale, 404 no-such-token, 400 bad-input", async () => {
    const s = await boot();
    const q = (token: string, as: string, fence: string) =>
      s.call("GET", `/api/check?token=${encodeURIComponent(token)}&as=${encodeURIComponent(as)}&fence=${encodeURIComponent(fence)}`);
    expect(await q("deploy:web", "alice", "0")).toEqual({ status: 404, json: { error: "no-such-token" } });
    await s.call("POST", "/api/take", { token: "deploy:web", as: "alice", key: "k1" });
    expect(await q("deploy:web", "alice", "0")).toEqual({ status: 200, json: { result: "current", fence: 0 } });
    expect(await q("deploy:web", "alice", "1")).toEqual({ status: 409, json: { result: "stale", holder: "alice", state: "held", fence: 0 } });
    expect(await q("deploy:web", "bob", "0")).toEqual({ status: 409, json: { result: "stale", holder: "alice", state: "held", fence: 0 } });
    for (const bad of ["", "x", "-1", "1.5", "99999999999999999999"]) expect(await q("deploy:web", "alice", bad)).toEqual({ status: 400, json: { error: "bad-input" } });
    expect(await q("deploy:web", "a b", "0")).toEqual({ status: 400, json: { error: "bad-input" } });
    expect(await q("a b", "alice", "0")).toEqual({ status: 400, json: { error: "bad-input" } });
    expect((await s.call("GET", "/api/check?token=deploy:web")).status).toBe(400);

    // After the right changes hands, the old holder's number is stale, even though it is the number she was given.
    await s.call("POST", "/api/pass", { token: "deploy:web", as: "alice", to: "bob", key: "p1" });
    await s.call("POST", "/api/take", { token: "deploy:web", as: "bob", key: "k2" });
    expect((await q("deploy:web", "alice", "0")).status).toBe(409);
    expect(await q("deploy:web", "bob", "1")).toEqual({ status: 200, json: { result: "current", fence: 1 } });
  });

  it("rejects a bad body with 400 bad-request and changes nothing", async () => {
    const s = await boot();
    const good = { token: "deploy:web", as: "alice", key: "k1" };
    const bad: unknown[] = [
      "not json",
      "[]",
      "null",
      "42",
      { ...good, extra: "x" },
      { token: "deploy:web", as: "alice" },
      { ...good, key: 5 },
      { ...good, as: null },
      { ...good, key: "x".repeat(5000) },
    ];
    for (const body of bad) {
      const r = await s.call("POST", "/api/take", body);
      expect(r).toEqual({ status: 400, json: { error: "bad-request" } });
    }
    // A take body must not have `to`. A pass body has `to` (a named pass) or not (a release, Requirement 13), and nothing else.
    expect(await s.call("POST", "/api/take", { ...good, to: "bob" })).toEqual({ status: 400, json: { error: "bad-request" } });
    expect(await s.call("POST", "/api/pass", { ...good, to: "bob", extra: "x" })).toEqual({ status: 400, json: { error: "bad-request" } });
    expect(await s.call("POST", "/api/pass", { ...good, to: 5 })).toEqual({ status: 400, json: { error: "bad-request" } });
    expect(await s.call("POST", "/api/pass", { token: "deploy:web", as: "alice" })).toEqual({ status: 400, json: { error: "bad-request" } });
    // A release on a token that does not exist is a refusal, not a creation.
    expect(await s.call("POST", "/api/pass", good)).toEqual({ status: 404, json: { error: "no-such-token" } });
    // Nothing was created by any of them.
    expect(await s.call("GET", "/api/status?token=deploy:web")).toEqual({ status: 404, json: { error: "no-such-token" } });
  });

  it("keeps one store for its whole life, and reads the time only from the clock it was given", async () => {
    const s = await boot();
    await s.call("POST", "/api/take", { token: "deploy:web", as: "alice", key: "k1" });
    s.clock.now += 5 * 60_000;
    const status = await s.call("GET", "/api/status?token=deploy:web");
    expect(status.json).toMatchObject({ heldForMs: 5 * 60_000, leftMs: 5 * 60_000 });
  });

  it("logs only the command, the token, the name and the answer", async () => {
    const s = await boot();
    await s.call("POST", "/api/take", { token: "deploy:web", as: "alice", key: "secret-key-1" });
    await s.call("POST", "/api/take", { token: "deploy:web", as: "bob", key: "k2" });
    await s.call("POST", "/api/pass", { token: "deploy:web", as: "alice", to: "bob", key: "k3" });
    await s.call("GET", "/api/status?token=deploy:web");
    await s.call("POST", "/api/take", "not json");
    await s.call("GET", "/api/check?token=deploy:web&as=alice&fence=0");
    expect(s.logs.length).toBeGreaterThanOrEqual(6);
    expect(s.logs.at(-1)).toEqual({ command: "check", token: "deploy:web", as: "alice", answer: "stale" });
    const allowed = new Set(["command", "token", "as", "answer"]);
    for (const entry of s.logs) {
      for (const k of Object.keys(entry)) expect(allowed.has(k)).toBe(true);
      const text = JSON.stringify(entry);
      expect(text).not.toContain("127.0.0.1");
      expect(text).not.toContain("secret-key-1");
    }
    expect(s.logs[0]).toEqual({ command: "take", token: "deploy:web", as: "alice", answer: "received" });
  });

  it("answers an unknown path with 404", async () => {
    const s = await boot();
    expect((await s.call("GET", "/nothing")).status).toBe(404);
  });
});
