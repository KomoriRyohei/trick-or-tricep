import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ACTIVE_MS, IDLE_POLL_MS, isLive, LIVE_POLL_MS, MAX_REQUESTS_PER_HOUR, nextPollIn, STOP_AFTER_MS, type PollState } from "../src/shared/poll.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);

describe("P16: the polling budget", () => {
  it("is 2000 ms while live, 10000 ms when idle, and nothing when hidden or after 10 minutes", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1e12 }), fc.integer({ min: 0, max: STOP_AFTER_MS - 1 }), (now, since) => {
        const base: PollState = { lastRefreshAt: now, lastInteractionAt: now - since, visible: true, live: true };
        expect(nextPollIn(base, now)).toBe(LIVE_POLL_MS);
        expect(nextPollIn({ ...base, live: false }, now)).toBe(IDLE_POLL_MS);
        expect(nextPollIn({ ...base, visible: false }, now)).toBeNull();
        expect(nextPollIn({ ...base, lastInteractionAt: now - STOP_AFTER_MS }, now)).toBeNull();
        expect(nextPollIn({ ...base, lastRefreshAt: now - LIVE_POLL_MS }, now)).toBe(0);
      }),
      { numRuns: runs },
    );
  });

  it("one visitor never makes more than 1800 requests in an hour, even if they touch the page every minute", () => {
    let polls = 0;
    let lastRefreshAt = -1e9;
    for (let t = 0; t < 3_600_000; t += 500) {
      const lastInteractionAt = Math.floor(t / 60_000) * 60_000;
      if (nextPollIn({ lastRefreshAt, lastInteractionAt, visible: true, live: true }, t) === 0) {
        polls += 1;
        lastRefreshAt = t;
      }
    }
    expect(polls).toBeLessThanOrEqual(MAX_REQUESTS_PER_HOUR);
    expect(MAX_REQUESTS_PER_HOUR).toBe(1800);
  });

  it("stops by itself 10 minutes after the last touch", () => {
    let polls = 0;
    let lastRefreshAt = 0;
    for (let t = 0; t < 3_600_000; t += 500) {
      if (nextPollIn({ lastRefreshAt, lastInteractionAt: 0, visible: true, live: true }, t) === 0) {
        polls += 1;
        lastRefreshAt = t;
      }
    }
    expect(polls).toBeLessThanOrEqual(STOP_AFTER_MS / LIVE_POLL_MS + 1);
  });

  it("a round is live while the microphone is used, I am queued, or I acted a moment ago", () => {
    expect(isLive({ micState: "held", position: null }, 0, 1e9)).toBe(true);
    expect(isLive({ micState: "free", position: 2 }, 0, 1e9)).toBe(true);
    expect(isLive({ micState: "free", position: null }, 1e9 - ACTIVE_MS + 1, 1e9)).toBe(true);
    expect(isLive({ micState: "free", position: null }, 0, 1e9)).toBe(false);
  });
});
