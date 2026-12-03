import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { INK_STEP, inkFor } from "../src/client/ink.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const score = fc.double({ min: -50, max: 150, noNaN: true });
const limit = fc.constantFrom(60, 70, 25);

describe("the weight of the ink grows with the score", () => {
  it("the stroke never gets thinner, and the grey never gets lighter, as the score rises", () => {
    fc.assert(
      fc.property(score, score, limit, (a, b, lim) => {
        const [low, high] = a <= b ? [a, b] : [b, a];
        expect(inkFor(low, lim).width).toBeLessThanOrEqual(inkFor(high, lim).width);
        expect(inkFor(low, lim).tone).toBeGreaterThanOrEqual(inkFor(high, lim).tone);
      }),
      { numRuns: runs },
    );
  });

  it("steps up at the limit: the score at the limit is clearly thicker than the score just under it", () => {
    fc.assert(
      fc.property(fc.double({ min: 0.001, max: 5, noNaN: true }), limit, (under, lim) => {
        const jump = inkFor(lim, lim).width - inkFor(lim - under, lim).width;
        expect(jump).toBeGreaterThanOrEqual(INK_STEP - 1e-9);
      }),
      { numRuns: runs },
    );
  });

  it("is a thin light line at 0 and a thick dark one at 100, and clamps what is out of range", () => {
    const zero = inkFor(0, 60);
    const full = inkFor(100, 60);
    expect(full.width).toBeGreaterThan(zero.width * 4);
    expect(full.tone).toBeLessThan(zero.tone);
    expect(inkFor(-20, 60)).toEqual(zero);
    expect(inkFor(Number.NaN, 60)).toEqual(zero);
    expect(inkFor(250, 60)).toEqual(full);
  });
});
