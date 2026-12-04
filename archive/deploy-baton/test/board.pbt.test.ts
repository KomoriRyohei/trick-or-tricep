import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createBaton } from "../src/baton.ts";
import { boardView, IDLE_MS, pollDue, POLL_MS, spanText, type PollState } from "../src/board.ts";
import { BOARD_SCRIPT, boardPage } from "../src/board-page.ts";

/**
 * The read-only board (requirements of the board, in the deploy-baton spec). What the board shows is worked out by `boardView`
 * from the answer of `/api/status`, and the numbers here are the ones of the real baton at a clock the test moves.
 */

const numRuns = Number(process.env.PBT_RUNS ?? 200);
const T0 = 1_700_000_000_000;
const HOLD = 60_000;
const TOKEN = "deploy:web";
const PEOPLE = ["alice", "bob", "carol", "dave"];

const person = fc.constantFrom(...PEOPLE);
const waiting = fc.uniqueArray(person, { minLength: 0, maxLength: 3 });
const wait = fc.oneof(fc.constantFrom(0, 1, HOLD - 1, HOLD, HOLD + 1), fc.integer({ min: 0, max: 3 * HOLD }));

/** alice holds; the others queue in order; the clock then moves on by `ms`; the status is what the board gets. */
async function statusAfter(queued: string[], ms: number, release: boolean) {
  const clock = { now: T0 };
  const baton = createBaton({ now: () => clock.now, holdMs: HOLD });
  await baton.take(TOKEN, "alice", "k-alice");
  for (const who of queued.filter((w) => w !== "alice")) await baton.take(TOKEN, who, `k-${who}`);
  if (release && queued.filter((w) => w !== "alice").length === 0) await baton.pass(TOKEN, "alice", undefined, "k-release");
  clock.now += ms;
  return { answer: await baton.status(TOKEN), queue: queued.filter((w) => w !== "alice") };
}

describe("the board's view of a status answer", () => {
  it("a token that does not exist is free, not an error", async () => {
    const baton = createBaton({ now: () => T0 });
    const answer = await baton.status("deploy:never-made");
    expect(answer).toEqual({ error: "no-such-token" });
    fc.assert(
      fc.property(fc.nat(10_000_000), (age) => {
        const view = boardView(answer, age);
        expect(view.kind).toBe("free");
        expect([view.holder, view.fence, view.queue, view.leftMs, view.fraction]).toEqual([null, null, [], 0, 0]);
      }),
      { numRuns },
    );
  });

  it("the 200 answer of board=1 for a token that does not exist is free too", () => {
    const view = boardView({ result: "free" }, 12_345);
    expect([view.kind, view.holder, view.fence, view.queue, view.leftMs]).toEqual(["free", null, null, [], 0]);
  });

  it("a held token shows its holder and its queue in order, and the time left is the baton's own", async () => {
    await fc.assert(
      fc.asyncProperty(waiting, fc.integer({ min: 0, max: HOLD - 1 }), async (queued, ms) => {
        const { answer, queue } = await statusAfter(queued, ms, false);
        const view = boardView(answer, 0);
        expect(view.kind).toBe("held");
        expect(view.holder).toBe("alice");
        expect(view.queue).toEqual(queue);
        expect(view.expired).toBe(false);
        expect(view.leftMs).toBe(HOLD - ms);
        expect(view.heldMs).toBe(ms);
        expect(view.fraction).toBeCloseTo((HOLD - ms) / HOLD, 10);
      }),
      { numRuns },
    );
  });

  it("when the hold has run out the view says so, with no time left", async () => {
    await fc.assert(
      fc.asyncProperty(waiting, fc.integer({ min: HOLD, max: 3 * HOLD }), async (queued, ms) => {
        const { answer } = await statusAfter(queued, ms, false);
        const view = boardView(answer, 0);
        expect([view.kind, view.expired, view.leftMs, view.fraction]).toEqual(["held", true, 0, 0]);
      }),
      { numRuns },
    );
  });

  it("a token that was let go with nobody waiting is free, and keeps its fence", async () => {
    await fc.assert(
      fc.asyncProperty(wait, async (ms) => {
        const { answer } = await statusAfter([], ms, true);
        const view = boardView(answer, 0);
        expect([view.kind, view.fence, view.queue, view.leftMs]).toEqual(["free", 0, [], 0]);
      }),
      { numRuns },
    );
  });

  it("the board keeps counting between two reads: the longer ago, the less time left and the longer held, never out of range", async () => {
    await fc.assert(
      fc.asyncProperty(waiting, wait, fc.nat(4 * HOLD), fc.nat(4 * HOLD), async (queued, ms, a, b) => {
        const { answer } = await statusAfter(queued, ms, false);
        const [young, old] = a <= b ? [a, b] : [b, a];
        const v1 = boardView(answer, young);
        const v2 = boardView(answer, old);
        expect(v2.leftMs).toBeLessThanOrEqual(v1.leftMs);
        expect(v2.heldMs).toBeGreaterThanOrEqual(v1.heldMs);
        for (const v of [v1, v2]) {
          expect(v.leftMs).toBeGreaterThanOrEqual(0);
          expect(v.fraction).toBeGreaterThanOrEqual(0);
          expect(v.fraction).toBeLessThanOrEqual(1);
          expect(v.expired).toBe(v.leftMs === 0);
        }
      }),
      { numRuns },
    );
  });

  it("never throws, whatever the answer is", () => {
    fc.assert(
      fc.property(fc.anything(), fc.anything(), (answer, age) => {
        const view = boardView(answer, age as number);
        expect(["held", "delivered", "free", "invalid", "unreadable"]).toContain(view.kind);
        expect(Array.isArray(view.queue)).toBe(true);
      }),
      { numRuns },
    );
  });

  it("a bad token id is said to be invalid, and a status with a missing or wrong field is unreadable", () => {
    expect(boardView({ error: "bad-input" }, 0).kind).toBe("invalid");
    const good = { result: "status", holder: "alice", state: "held", version: 0, fence: 0, heldForMs: 5, leftMs: 5, expired: false, queue: [] };
    expect(boardView(good, 0).kind).toBe("held");
    for (const key of ["holder", "state", "fence", "heldForMs", "leftMs"]) {
      expect(boardView({ ...good, [key]: undefined }, 0).kind).toBe("unreadable");
    }
  });
});

describe("when the board asks again", () => {
  const state = fc.record({ lastRefreshAt: fc.integer({ min: 0, max: 10_000_000 }), lastInteractionAt: fc.integer({ min: 0, max: 10_000_000 }), visible: fc.boolean() });

  it("never while the tab is hidden, never after ten minutes without a touch, and else every 10 seconds", () => {
    fc.assert(
      fc.property(state, fc.integer({ min: 0, max: 20_000_000 }), (s: PollState, now) => {
        const due = pollDue(s, now);
        if (!s.visible || now - s.lastInteractionAt >= IDLE_MS) expect(due).toBe(false);
        else expect(due).toBe(now - s.lastRefreshAt >= POLL_MS);
      }),
      { numRuns },
    );
    expect(POLL_MS).toBe(10_000);
    expect(IDLE_MS).toBe(600_000);
  });
});

describe("spanText", () => {
  it("writes a whole time as hours, minutes or seconds, and a bad one as 0 s", () => {
    fc.assert(
      fc.property(fc.nat(10 * 3600_000), (ms) => {
        expect(spanText(ms)).toMatch(/^(\d+ h \d+ min|\d+ min \d+ s|\d+ s)$/);
      }),
      { numRuns },
    );
    expect(spanText(-5)).toBe("0 s");
    expect(spanText(Number.NaN)).toBe("0 s");
    expect(spanText(252_000)).toBe("4 min 12 s");
  });
});

describe("the page", () => {
  it("has no control that writes, loads its script from this origin, and fills in the address it was given", () => {
    const page = boardPage("https://example.test/baton");
    expect(page).toContain("export BATON_URL=https://example.test/baton\n");
    expect(page).toContain(`src="${BOARD_SCRIPT}"`);
    expect(page).not.toMatch(/<(button|form|input|textarea)\b/);
    expect(page).toContain("MCP");
  });

  it("never lets the address it is given become markup", () => {
    fc.assert(
      fc.property(fc.string(), (tail) => {
        const page = boardPage(`https://h/"><img src=x onerror=1>${tail}`);
        expect(page).not.toContain("<img src=x");
        expect(page).not.toContain('"><img');
      }),
      { numRuns },
    );
  });
});
