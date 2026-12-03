import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { POSE_MS, poseAt, POSES } from "../src/shared/poses.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);

describe("P1: the pose is a function of the server's time only", () => {
  it("is POSES[floor(t / 8000) mod 8], for any time", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 4_000_000_000_000 }), (t) => {
        expect(poseAt(t).pose).toBe(POSES[Math.floor(t / 8000) % 8]);
      }),
      { numRuns: runs },
    );
  });

  it("changes exactly at multiples of 8000 and nowhere else", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 100_000_000 }), fc.integer({ min: 0, max: POSE_MS - 1 }), (k, within) => {
        expect(poseAt(k * POSE_MS - 1).index).not.toBe(poseAt(k * POSE_MS).index);
        expect(poseAt(k * POSE_MS + within).index).toBe(poseAt(k * POSE_MS).index);
      }),
      { numRuns: runs },
    );
  });

  it("says how long is left, between 1 and 8000 ms", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 4_000_000_000_000 }), (t) => {
        const left = poseAt(t).msLeft;
        expect(left).toBeGreaterThanOrEqual(1);
        expect(left).toBeLessThanOrEqual(POSE_MS);
        expect(poseAt(t + left).index).toBe((poseAt(t).index + 1) % POSES.length);
      }),
      { numRuns: runs },
    );
  });

  it("treats a time that is not a positive number as 0, and every caller of one time sees the same pose", () => {
    for (const t of [Number.NaN, -5, -Infinity, Infinity]) expect(poseAt(t).index).toBe(0);
    fc.assert(fc.property(fc.integer({ min: 0, max: 1e12 }), (t) => poseAt(t).pose.id === poseAt(t).pose.id), { numRuns: runs });
  });

  it("has the eight classic poses in order", () => {
    expect(POSES.map((p) => p.id)).toEqual(["front-double-biceps", "front-lat-spread", "side-chest", "back-double-biceps", "back-lat-spread", "side-triceps", "abs-and-thighs", "most-muscular"]);
  });
});
