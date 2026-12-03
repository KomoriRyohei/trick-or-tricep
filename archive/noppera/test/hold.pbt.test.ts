import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { HOLD_MS, HOLD_START, holdStep, type HoldState } from "../src/client/hold.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);

interface Sample { at: number; score: number }

/** Timestamps that never go back (gaps of 0 to 700 ms, so a one-second run takes a few samples), and scores 0 to 100. */
const samples = fc
  .array(fc.record({ gap: fc.integer({ min: 0, max: 700 }), score: fc.integer({ min: 0, max: 100 }) }), { maxLength: 60 })
  .map((list): Sample[] => {
    let at = 1_000_000;
    return list.map(({ gap, score }) => ({ at: (at += gap), score }));
  });
const limit = fc.constantFrom(60, 70);

/** Fold the samples through the step; the index of every sample that fired. */
function firings(list: Sample[], lim: number): number[] {
  let state: HoldState = HOLD_START;
  const out: number[] = [];
  list.forEach((s, i) => {
    const step = holdStep(state, s.at, s.score, lim);
    state = step.state;
    if (step.fire) out.push(i);
  });
  return out;
}

/** The plain definition: the first sample j such that some i <= j has every sample from i to j at or above the limit, and at_j - at_i >= 1000. */
function oracle(list: Sample[], lim: number): number | null {
  for (let j = 0; j < list.length; j++) {
    for (let i = 0; i <= j; i++) {
      const window = list.slice(i, j + 1);
      if (window.every((s) => s.score >= lim) && list[j]!.at - list[i]!.at >= HOLD_MS) return j;
    }
  }
  return null;
}

describe("the one-second hold sends a try by itself, once", () => {
  it("fires at most once", () => {
    fc.assert(
      fc.property(samples, limit, (list, lim) => {
        expect(firings(list, lim).length).toBeLessThanOrEqual(1);
      }),
      { numRuns: runs },
    );
  });

  it("fires exactly when some stretch of 1000 ms or more has every sample at or above the limit, and at the first sample where that is true", () => {
    fc.assert(
      fc.property(samples, limit, (list, lim) => {
        const expected = oracle(list, lim);
        expect(firings(list, lim)).toEqual(expected === null ? [] : [expected]);
      }),
      { numRuns: runs },
    );
  });

  it("never fires when every score is below the limit", () => {
    fc.assert(
      fc.property(samples, limit, (list, lim) => {
        const low = list.map((s) => ({ at: s.at, score: Math.min(s.score, lim - 1) }));
        expect(firings(low, lim)).toEqual([]);
      }),
      { numRuns: runs },
    );
  });

  it("a dip below the limit restarts the second: two runs of under a second, split by a dip, never fire", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: HOLD_MS - 1 }), fc.integer({ min: 0, max: HOLD_MS - 1 }), fc.integer({ min: 0, max: 59 }), limit, (first, second, dip, lim) => {
        const t0 = 5_000;
        const list: Sample[] = [
          { at: t0, score: 100 },
          { at: t0 + first, score: lim },
          { at: t0 + first + 1, score: dip },
          { at: t0 + first + 2, score: 100 },
          { at: t0 + first + 2 + second, score: lim },
        ];
        expect(firings(list, lim)).toEqual([]);
      }),
      { numRuns: runs },
    );
  });

  it("a score that is not a number counts as below the limit, and once fired it stays quiet", () => {
    const fired = holdStep({ since: 0, fired: false }, HOLD_MS, 90, 60);
    expect(fired.fire).toBe(true);
    expect(holdStep(fired.state, 5 * HOLD_MS, 100, 60).fire).toBe(false);
    expect(holdStep({ since: 0, fired: false }, HOLD_MS, Number.NaN, 60)).toEqual({ state: HOLD_START, fire: false });
  });
});
