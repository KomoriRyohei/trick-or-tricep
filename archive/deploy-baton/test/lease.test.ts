import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createBaton, DEFAULT_HOLD_MS, MIN_HOLD_MS, readHoldMs } from "../src/baton.ts";
import { run } from "../src/cli.ts";
import { startServer } from "../server.ts";

const T0 = 1_700_000_000_000;
const T = "deploy:web";
const app = fileURLToPath(new URL("..", import.meta.url));
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

describe("the hold time setting (Requirement 17.1)", () => {
  it("is 10 minutes by default", async () => {
    expect(DEFAULT_HOLD_MS).toBe(600_000);
    const clock = { now: T0 };
    const baton = createBaton({ now: () => clock.now });
    await baton.take(T, "alice", "k1");
    expect(await baton.status(T)).toMatchObject({ leftMs: 600_000, expired: false });
    clock.now += 600_000 - 1;
    expect(await baton.status(T)).toMatchObject({ leftMs: 1, expired: false });
    clock.now += 1;
    expect(await baton.status(T)).toMatchObject({ leftMs: 0, expired: true });
  });

  it("holdMs changes the limit, exactly", async () => {
    const clock = { now: T0 };
    const baton = createBaton({ now: () => clock.now, holdMs: 2_500 });
    await baton.take(T, "alice", "k1");
    expect(await baton.take(T, "bob", "k2")).toEqual({ result: "queued", position: 1 });
    clock.now += 2_499;
    expect(await baton.check(T, "alice", 0)).toEqual({ result: "current", fence: 0 });
    expect(await baton.take(T, "bob", "k3")).toEqual({ result: "queued", position: 1 });
    clock.now += 1;
    expect(await baton.check(T, "alice", 0)).toMatchObject({ result: "stale", expired: true });
    expect(await baton.take(T, "bob", "k4")).toEqual({ result: "received", fence: 1 });
  });

  it("refuses a holdMs that is not a whole number of at least 1000", () => {
    for (const holdMs of [999, 0, -1, 1500.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 60]) {
      expect(() => createBaton({ now: () => T0, holdMs }), String(holdMs)).toThrow(RangeError);
    }
    expect(() => createBaton({ now: () => T0, holdMs: MIN_HOLD_MS })).not.toThrow();
  });

  it("startServer takes holdMs, and the status through the server shows it", async () => {
    const clock = { now: T0 };
    const s = await startServer({ port: 0, now: () => clock.now, holdMs: 5_000, log: () => {} });
    closers.push(s.close);
    const cli = (args: string[]) => run(args, { BATON_URL: s.url, BATON_AS: "alice" }, fetch, { sleep: async () => {} });
    expect(await cli(["take", T])).toMatchObject({ code: 0, out: "received (fence 0)\n" });
    clock.now += 2_000;
    expect((await cli(["status", T])).out).toBe("holder: alice (held)\nfence: 0\nheld for: 0m 2s\nleft: 0m 3s\nqueue: empty\n");
    clock.now += 3_000;
    // After the hold time: the status says so, and the old holder's own commands say it no longer holds the right.
    expect((await cli(["status", T])).out).toBe("holder: alice (held, expired)\nfence: 0\nheld for: 0m 5s\nleft: 0m 0s\nqueue: empty\n");
    expect(await cli(["check", T, "--fence", "0"])).toEqual({ code: 1, out: "", err: "stale: hold of alice expired, fence 0\n" });
    expect(await cli(["take", T, "--key", "again"])).toEqual({ code: 1, out: "", err: "lost: hold of alice expired\n" });
    expect(await cli(["pass", T])).toMatchObject({ code: 1, err: "refused: not-holder\n" });
    expect(await cli(["pass", T, "@bob"])).toMatchObject({ code: 1, err: "refused: not-holder\n" });
  });
});

describe("BATON_HOLD_MS (Requirement 17.6)", () => {
  it("is the default when it is not set, and a number when it is valid", () => {
    expect(readHoldMs({})).toBeUndefined();
    expect(readHoldMs({ BATON_HOLD_MS: "1000" })).toBe(1000);
    expect(readHoldMs({ BATON_HOLD_MS: "8000" })).toBe(8000);
    expect(readHoldMs({ BATON_HOLD_MS: "600000" })).toBe(600_000);
  });

  it("refuses anything else, with a message that says what is wanted and what was given", () => {
    for (const bad of ["999", "0", "", "abc", "-5", "1500.5", "1e4", " 5000", "5000 ", "0x1000", "10s", "99999999999999999999"]) {
      expect(() => readHoldMs({ BATON_HOLD_MS: bad }), JSON.stringify(bad)).toThrow(
        `BATON_HOLD_MS must be a whole number of milliseconds, at least 1000, got "${bad}"`,
      );
    }
  });

  it("the server process stops at start with that message and exit code 2", () => {
    const r = spawnSync(process.execPath, ["server.ts"], { cwd: app, env: { ...process.env, PORT: "0", BATON_HOLD_MS: "abc" }, encoding: "utf8", timeout: 20_000 });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('BATON_HOLD_MS must be a whole number of milliseconds, at least 1000, got "abc"');
    expect(r.stdout).not.toContain("listening");
  });
});

describe("an expired hold (Requirements 17.2 to 17.4)", () => {
  it("with an empty queue the first newcomer receives at once, and a resend of that take changes nothing", async () => {
    const clock = { now: T0 };
    const baton = createBaton({ now: () => clock.now, holdMs: 1_000 });
    await baton.take(T, "alice", "k1");
    clock.now += 1_000;
    expect(await baton.take(T, "bob", "kb")).toEqual({ result: "received", fence: 1 });
    expect(await baton.status(T)).toMatchObject({ holder: "bob", state: "held", version: 1, fence: 1, queue: [], expired: false });
    expect(await baton.take(T, "bob", "kb")).toEqual({ result: "received", fence: 1 });
    expect(await baton.take(T, "alice", "k1")).toEqual({ result: "lost", holder: "bob", state: "held" });
  });

  it("a resend of a pass that was accepted keeps its first answer even when the same holder's hold has expired since", async () => {
    const clock = { now: T0 };
    const baton = createBaton({ now: () => clock.now, holdMs: 1_000 });
    await baton.take(T, "alice", "k1");
    expect(await baton.pass(T, "alice", "bob", "p1")).toEqual({ result: "handed", to: "bob", version: 1 });
    await baton.take(T, "bob", "kb");
    expect(await baton.pass(T, "bob", "alice", "p2")).toEqual({ result: "handed", to: "alice", version: 2 });
    await baton.take(T, "alice", "k2");
    clock.now += 1_000;
    // alice holds again (version 2) and it has expired. Her first pass, sent again, still gets its first answer.
    expect(await baton.pass(T, "alice", "bob", "p1")).toEqual({ result: "handed", to: "bob", version: 1 });
    // A new pass is refused.
    expect(await baton.pass(T, "alice", "bob", "p3")).toEqual({ error: "not-holder" });
  });

  it("a held token with an expired hold and a head that has not asked again keeps its queue until the head asks", async () => {
    const clock = { now: T0 };
    const baton = createBaton({ now: () => clock.now, holdMs: 1_000 });
    await baton.take(T, "agent", "a");
    await baton.take(T, "ci:web", "c");
    clock.now += 10_000;
    // Nothing moved by itself (Requirement 17.8): the holder on record is still the agent, with no right.
    expect(await baton.status(T)).toMatchObject({ holder: "agent", expired: true, queue: ["ci:web"], version: 0 });
    expect(await baton.take(T, "ci:web", "c2")).toEqual({ result: "received", fence: 1 });
  });
});
