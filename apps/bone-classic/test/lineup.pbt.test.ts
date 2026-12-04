import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CENTRE, centreOf, lineupOf, lineupOrder, runningTotals, SLOT_FILL, slotsOf, slotX } from "../src/shared/lineup.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const total = fc.integer({ min: 0, max: 400 });
const totals = fc.array(total, { minLength: 5, maxLength: 5 });

describe("R4: the line-up of the five (requirements 25.10 to 25.12)", () => {
  it("is a permutation of 0 to 4 for any totals, whatever they are", () => {
    fc.assert(
      fc.property(fc.array(fc.oneof(fc.integer(), fc.double(), fc.constant(NaN), fc.constant(Infinity)), { maxLength: 8 }), (t) => {
        const order = lineupOrder(t);
        expect([...order].sort()).toEqual([0, 1, 2, 3, 4]);
      }),
      { numRuns: runs },
    );
  });

  it("puts the highest total in the centre, the next two beside it and the last two at the ends", () => {
    fc.assert(
      fc.property(totals, (t) => {
        const order = lineupOrder(t);
        const centre = order[CENTRE]!;
        for (const p of [0, 1, 2, 3, 4]) expect(t[centre]!).toBeGreaterThanOrEqual(t[p]!);
        // the total never goes up from the centre outwards: the slots are filled in the order 2, 1, 3, 0, 4
        const filled = SLOT_FILL.map((slot) => t[order[slot]!]!);
        for (let i = 1; i < filled.length; i++) expect(filled[i - 1]!).toBeGreaterThanOrEqual(filled[i]!);
      }),
      { numRuns: runs },
    );
  });

  it("keeps the lower place nearer the centre when two totals are equal", () => {
    fc.assert(
      fc.property(totals, (t) => {
        const order = lineupOrder(t);
        for (let i = 1; i < SLOT_FILL.length; i++) {
          const nearer = order[SLOT_FILL[i - 1]!]!;
          const further = order[SLOT_FILL[i]!]!;
          if (t[nearer] === t[further]) expect(nearer).toBeLessThan(further);
        }
      }),
      { numRuns: runs },
    );
    // all equal: places 0, 1, 2, 3, 4 fill the slots 2, 1, 3, 0, 4 in that order
    expect(lineupOrder([7, 7, 7, 7, 7])).toEqual([3, 1, 0, 2, 4]);
  });

  it("stands the five in the order of their numbers before any score, and a place never changes its number, only its slot", () => {
    expect(lineupOf([])).toEqual([0, 1, 2, 3, 4]);
    fc.assert(
      fc.property(totals, (t) => {
        const order = lineupOrder(t);
        const slots = slotsOf(order);
        for (let place = 0; place < 5; place++) expect(order[slots[place]!]).toBe(place);
        expect(centreOf(order)).toBe(order[2]);
      }),
      { numRuns: runs },
    );
  });

  it("adds up the pose scores and the cheering of the calls held up, and ignores anything that is not a place or a number", () => {
    const call = fc.record({ places: fc.array(fc.record({ place: fc.integer({ min: 0, max: 4 }), pose: total, cheer: total }), { minLength: 5, maxLength: 5 }) });
    fc.assert(
      fc.property(fc.array(call, { maxLength: 3 }), (calls) => {
        const sums = runningTotals(calls);
        expect(sums).toHaveLength(5);
        for (let p = 0; p < 5; p++) {
          let want = 0;
          for (const c of calls) for (const x of c.places) if (x.place === p) want += x.pose + x.cheer;
          expect(sums[p]).toBe(want);
        }
        expect(lineupOf(calls)).toEqual(calls.length === 0 ? [0, 1, 2, 3, 4] : lineupOrder(sums));
      }),
      { numRuns: runs },
    );
    expect(runningTotals([{ places: [{ place: 9, pose: 50, cheer: 5 }, { place: 1, pose: Number.NaN, cheer: 3 }, { place: 2.5, pose: 4, cheer: 4 }] }])).toEqual([0, 3, 0, 0, 0]);
  });

  it("puts the five slots evenly across the stage, the centre at the middle", () => {
    expect([0, 1, 2, 3, 4].map(slotX)).toEqual([10, 30, 50, 70, 90]);
    expect(slotX(-3)).toBe(10);
    expect(slotX(99)).toBe(90);
  });
});
