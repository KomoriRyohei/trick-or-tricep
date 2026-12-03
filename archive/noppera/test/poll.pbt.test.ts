import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { IDLE_MS, POLL_MS, pollDue, type PollState } from "../src/client/poll.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const T = 1_700_000_000_000;
const span = fc.integer({ min: 0, max: 3 * IDLE_MS });
const state = fc.record({ ago: span, touched: span, visible: fc.boolean() }).map(({ ago, touched, visible }): PollState => ({ lastRefreshAt: T - ago, lastInteractionAt: T - touched, visible }));

describe("page polling stays inside the edge budget", () => {
  it("never polls sooner than 15 seconds after the last refresh", () => {
    fc.assert(fc.property(state, (s) => !(T - s.lastRefreshAt < POLL_MS) || !pollDue(s, T)), { numRuns: runs });
  });

  it("never polls while the tab is hidden", () => {
    fc.assert(fc.property(state, (s) => !pollDue({ ...s, visible: false }, T)), { numRuns: runs });
  });

  it("never polls after 10 minutes without a touch", () => {
    fc.assert(fc.property(state, (s) => !(T - s.lastInteractionAt >= IDLE_MS) || !pollDue(s, T)), { numRuns: runs });
  });

  it("polls when the tab is visible, the visitor is not idle, and 15 seconds have passed", () => {
    fc.assert(
      fc.property(state, (s) => {
        const due = s.visible && T - s.lastInteractionAt < IDLE_MS && T - s.lastRefreshAt >= POLL_MS;
        return pollDue(s, T) === due;
      }),
      { numRuns: runs },
    );
  });

  it("a touch after idling starts polling again, and a refresh holds it back for 15 seconds", () => {
    const idle: PollState = { lastRefreshAt: T - 2 * IDLE_MS, lastInteractionAt: T - 2 * IDLE_MS, visible: true };
    expect(pollDue(idle, T)).toBe(false);
    expect(pollDue({ ...idle, lastInteractionAt: T }, T)).toBe(true);
    expect(pollDue({ ...idle, lastInteractionAt: T, lastRefreshAt: T }, T)).toBe(false);
  });
});
