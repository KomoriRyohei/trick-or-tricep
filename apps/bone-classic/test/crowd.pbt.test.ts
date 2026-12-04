import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { en } from "../src/copy/en.ts";
import { APPLAUD_FROM, BANDS, CROWD_MS, LAUGH_FROM, crowdAt, crowdBand, strength, type Band } from "../src/shared/crowd.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const parts = fc.record({ bite: fc.integer({ min: 0, max: 45 }), form: fc.integer({ min: 0, max: 15 }), fit: fc.integer({ min: 0, max: 10 }) });
const rank = (b: Band): number => BANDS.indexOf(b);

describe("P75: the crowd reacts before the number (requirements 22.11, 22.12)", () => {
  it("has three bands from the three AI parts, and a higher part never gives a lower band", () => {
    fc.assert(
      fc.property(parts, fc.constantFrom("bite", "form", "fit"), fc.integer({ min: 0, max: 20 }), (p, key, more) => {
        const higher = { ...p, [key]: p[key as "bite" | "form" | "fit"] + more };
        expect(strength(higher)).toBeGreaterThanOrEqual(strength(p) - 1e-12);
        expect(rank(crowdBand(higher))).toBeGreaterThanOrEqual(rank(crowdBand(p)));
        expect(BANDS).toContain(crowdBand(p));
      }),
      { numRuns: runs },
    );
    expect(crowdBand({ bite: 0, form: 0, fit: 0 })).toBe("cough");
    expect(crowdBand({ bite: 45, form: 15, fit: 10 })).toBe("applaud");
    expect(strength({ bite: 45, form: 15, fit: 10 })).toBeCloseTo(1, 9);
    // the thresholds are where the bands change
    expect(crowdBand({ bite: Math.ceil((LAUGH_FROM * 45) / 0.6), form: 0, fit: 0 })).toBe("laugh");
    expect(crowdBand({ bite: Math.ceil((APPLAUD_FROM * 45) / 0.6), form: 0, fit: 0 })).toBe("applaud");
  });

  it("is dead silence, and one skull turning away, for a shout that was moderated or was not a call, whatever its parts", () => {
    fc.assert(
      fc.property(parts, (p) => {
        expect(crowdBand(p, true)).toBe("silence");
        // the turn comes, then it stays for the whole reaction
        expect(crowdAt("silence", 0).turned).toBe(false);
        expect(crowdAt("silence", 400).turned).toBe(true);
        expect(crowdAt("silence", CROWD_MS - 1).turned).toBe(true);
        expect(crowdAt("silence", 600).jaws).toBe(0);
        expect(crowdAt("silence", 600).rattle).toBe(0);
      }),
      { numRuns: 20 },
    );
  });

  it("treats anything that is not a number as 0, and never gives NaN", () => {
    fc.assert(fc.property(fc.anything(), (v) => crowdBand(v) === "cough" || Number.isFinite(strength(v))), { numRuns: runs });
    expect(strength({ bite: Number.NaN, form: "x", fit: null })).toBe(0);
    expect(crowdBand(undefined)).toBe("cough");
  });

  it("lasts about 1.2 seconds, then rests; every look is in range; only the applause rattles hard", () => {
    expect(CROWD_MS).toBe(1200);
    fc.assert(
      fc.property(fc.constantFrom<Band>("applaud", "laugh", "cough", "silence"), fc.double({ min: -500, max: 3000, noNaN: true }), fc.boolean(), (band, t, reduced) => {
        const look = crowdAt(band, t, reduced);
        expect(look.jaws).toBeGreaterThanOrEqual(0);
        expect(look.jaws).toBeLessThanOrEqual(1);
        expect(look.rattle).toBeGreaterThanOrEqual(0);
        expect(look.rattle).toBeLessThanOrEqual(1);
        if (t >= CROWD_MS) expect(look).toEqual({ jaws: 0, rattle: 0, turned: false, done: true });
        else expect(look.done).toBe(false);
        if (band !== "silence") expect(look.turned).toBe(false);
      }),
      { numRuns: runs },
    );
    // the applause rises; the cough is one jaw after a silence
    expect(crowdAt("applaud", 1100).rattle).toBeGreaterThan(crowdAt("applaud", 100).rattle);
    expect(crowdAt("cough", 100).jaws).toBe(0);
    expect(crowdAt("cough", 700).jaws).toBe(1);
    expect(crowdAt("laugh", 0).jaws).toBe(0);
  });

  it("has a still form with reduced motion: the same look for the whole reaction, no rattle", () => {
    fc.assert(
      fc.property(fc.constantFrom<Band>("applaud", "laugh", "cough", "silence"), fc.double({ min: 0, max: CROWD_MS - 1, noNaN: true }), fc.double({ min: 0, max: CROWD_MS - 1, noNaN: true }), (band, a, b) => {
        expect(crowdAt(band, a, true)).toEqual(crowdAt(band, b, true));
        expect(crowdAt(band, a, true).rattle).toBe(0);
      }),
      { numRuns: runs },
    );
  });

  it("is said in words for every band, for a screen reader", () => {
    for (const band of ["applaud", "laugh", "cough", "silence"]) expect(en.tag.crowd[band]!.length).toBeGreaterThan(8);
  });
});
