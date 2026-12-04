import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MAX } from "../src/shared/score.ts";
import { BARS, GROUP, ORDER, STEP_MS, freqOf, lift, litCount, litSteps, stepsFor } from "../src/shared/xylophone.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const parts = fc.record({ bite: fc.integer({ min: 0, max: 45 }), form: fc.integer({ min: 0, max: 15 }), fit: fc.integer({ min: 0, max: 10 }), volume: fc.integer({ min: 0, max: 30 }) });
const total = (p: { bite: number; form: number; fit: number; volume: number }) => p.bite + p.form + p.fit + p.volume;

describe("P27: the rib xylophone", () => {
  it("never lights more ribs than exist, each bar once, inside its own group", () => {
    fc.assert(
      fc.property(parts, (p) => {
        const steps = stepsFor(p, total(p));
        expect(steps.length).toBeLessThanOrEqual(BARS);
        expect(new Set(steps.map((s) => s.bar)).size).toBe(steps.length);
        for (const s of steps) {
          const g = GROUP[s.part];
          expect(s.bar).toBeGreaterThanOrEqual(g.from);
          expect(s.bar).toBeLessThan(g.from + g.size);
          expect(s.bar).toBeLessThan(BARS);
        }
        for (const name of ORDER) expect(litCount(name, p[name])).toBeLessThanOrEqual(GROUP[name].size);
      }),
      { numRuns: runs },
    );
  });
  it("climbs: the notes strictly rise along the steps", () => {
    fc.assert(
      fc.property(parts, (p) => {
        const steps = stepsFor(p, total(p));
        for (let i = 1; i < steps.length; i++) expect(steps[i]!.freq).toBeGreaterThan(steps[i - 1]!.freq);
      }),
      { numRuns: runs },
    );
  });
  it("lights more for a bigger part, none for zero, all for the maximum", () => {
    for (const name of ORDER) {
      expect(litCount(name, 0)).toBe(0);
      expect(litCount(name, MAX[name])).toBe(GROUP[name].size);
      fc.assert(
        fc.property(fc.integer({ min: 0, max: MAX[name] }), fc.integer({ min: 0, max: MAX[name] }), (a, b) => {
          const [lo, hi] = a <= b ? [a, b] : [b, a];
          expect(litCount(name, hi)).toBeGreaterThanOrEqual(litCount(name, lo));
        }),
        { numRuns: runs },
      );
    }
  });
  it("is silent for anything that is not a number", () => {
    for (const bad of [Number.NaN, Infinity, "9", null, undefined, {}]) expect(litCount("bite", bad)).toBe(bad === Infinity ? 0 : 0);
  });
  it("lights bite on the low ribs and volume on the top rib and the collarbone", () => {
    expect(stepsFor({ bite: 45, form: 0, fit: 0, volume: 0 }, 45).map((s) => s.bar)).toEqual([0, 1, 2, 3, 4]);
    expect(stepsFor({ bite: 0, form: 0, fit: 0, volume: 30 }, 30).map((s) => s.bar)).toEqual([9, 10]);
    expect(stepsFor({ bite: 0, form: 0, fit: 0, volume: 0 }, 0)).toEqual([]);
  });
  it("lifts every note higher for a higher total", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100 }), fc.integer({ min: 0, max: 100 }), fc.integer({ min: 0, max: BARS - 1 }), (a, b, bar) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        expect(lift(hi)).toBeGreaterThanOrEqual(lift(lo));
        expect(freqOf(bar, lift(hi))).toBeGreaterThanOrEqual(freqOf(bar, lift(lo)));
      }),
      { numRuns: runs },
    );
    expect(lift(100)).toBe(12);
    expect(lift(0)).toBe(0);
  });
});

describe("P28: the xylophone with reduced motion", () => {
  it("lights all bars at once; otherwise one more every step, never past the count", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 11 }), fc.double({ min: 0, max: 5000, noNaN: true }), (n, s) => {
        expect(litSteps(n, s, true)).toBe(n);
        const lit = litSteps(n, s, false);
        expect(lit).toBeGreaterThanOrEqual(1);
        expect(lit).toBeLessThanOrEqual(n);
        expect(litSteps(n, s + STEP_MS, false)).toBeGreaterThanOrEqual(lit);
      }),
      { numRuns: runs },
    );
    expect(litSteps(5, -1, false)).toBe(0);
    expect(litSteps(0, 100, true)).toBe(0);
  });
});
