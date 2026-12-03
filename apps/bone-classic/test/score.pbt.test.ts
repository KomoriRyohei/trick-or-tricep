import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { clampInt, MAX, totalOf, volumePoints } from "../src/shared/score.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);

describe("P2: the volume part never exceeds 30", () => {
  it("is a whole number from 0 to 30 for any input at all", () => {
    fc.assert(
      fc.property(fc.anything(), (loud) => {
        const v = volumePoints(loud);
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(30);
      }),
      { numRuns: runs },
    );
    for (const x of [Number.NaN, Infinity, -Infinity, 1e308, -1e308, "100", null, undefined, {}, []]) expect(volumePoints(x)).toBeLessThanOrEqual(30);
  });

  it("does not go down when the number goes up, and is 30 only from 100 up", () => {
    fc.assert(
      fc.property(fc.double({ noNaN: true, min: -1e6, max: 1e6 }), fc.double({ noNaN: true, min: -1e6, max: 1e6 }), (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        expect(volumePoints(lo)).toBeLessThanOrEqual(volumePoints(hi));
        expect(volumePoints(a) === 30).toBe(a >= 100);
      }),
      { numRuns: runs },
    );
  });
});

describe("P14: the score arithmetic", () => {
  it("is bite + form + fit + volume and at most 100, whatever the parts are", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: MAX.bite }), fc.integer({ min: 0, max: MAX.form }), fc.integer({ min: 0, max: MAX.fit }), fc.double({ noNaN: true }), (bite, form, fit, loud) => {
        const volume = volumePoints(loud);
        const total = totalOf({ bite, form, fit, volume });
        expect(total).toBe(bite + form + fit + volume);
        expect(total).toBeLessThanOrEqual(100);
      }),
      { numRuns: runs },
    );
    expect(MAX.bite + MAX.form + MAX.fit + MAX.volume).toBe(100);
  });

  it("clampInt gives a whole number inside the cap, or nothing for what is not a number", () => {
    fc.assert(
      fc.property(fc.anything(), fc.integer({ min: 1, max: 45 }), (value, max) => {
        const n = clampInt(value, max);
        if (n !== null) expect(Number.isInteger(n) && n >= 0 && n <= max).toBe(true);
        if (typeof value !== "number" || !Number.isFinite(value)) expect(n).toBeNull();
      }),
      { numRuns: runs },
    );
  });
});
