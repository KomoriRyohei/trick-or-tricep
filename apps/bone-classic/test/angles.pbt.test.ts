import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { STANCES } from "../src/client/skeleton.ts";
import { KEYS, TAG_POSES, TARGETS, UPPER_KEYS, bestSustained, calledScore, cleanAngles, gap, mirror, norm, poseScore, targetsFor, type AngleSet, type Sample } from "../src/shared/angles.ts";
import { anglesFromLandmarks } from "../src/shared/figure.ts";
import { simulatedLandmarks } from "../src/shared/simpose.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);

const finite = fc.double({ min: -720, max: 720, noNaN: true, noDefaultInfinity: true });
const maybe = fc.oneof(finite, finite, fc.constant(null), fc.constant(Number.NaN), fc.constant(Number.POSITIVE_INFINITY), fc.constant(undefined));
const set = fc.record({ upper: fc.tuple(maybe, maybe), fore: fc.tuple(maybe, maybe), thigh: fc.tuple(maybe, maybe), knee: fc.tuple(maybe, maybe) });
const full = fc.record({ upper: fc.tuple(finite, finite), fore: fc.tuple(finite, finite), thigh: fc.tuple(finite, finite), knee: fc.tuple(finite, finite) });
const tagPose = fc.constantFrom(...TAG_POSES);

describe("P76: the pose score (requirements 22.13)", () => {
  it("gives 100 for identical angles", () => {
    fc.assert(fc.property(full, (a) => poseScore(a, a) === 100), { numRuns: runs });
    for (const p of TAG_POSES) expect(poseScore(TARGETS[p], TARGETS[p])).toBe(100);
  });

  it("never rises as any one angle moves further from the target's, up to a half turn", () => {
    fc.assert(
      fc.property(tagPose, fc.constantFrom(...KEYS), fc.constantFrom(0, 1), fc.double({ min: 0, max: 180, noNaN: true }), fc.double({ min: 0, max: 180, noNaN: true }), fc.constantFrom(1, -1), (pose, key, side, d1, d2, sign) => {
        const [near, far] = d1 <= d2 ? [d1, d2] : [d2, d1];
        const t = TARGETS[pose];
        const move = (d: number): AngleSet => {
          const pair: [number | null, number | null] = [t[key][0], t[key][1]];
          pair[side] = (t[key][side] ?? 0) + sign * d;
          return { ...t, [key]: pair } as AngleSet;
        };
        return poseScore(move(near), t) >= poseScore(move(far), t);
      }),
      { numRuns: runs },
    );
  });

  it("is the same for the mirror image of both the athlete and the target", () => {
    fc.assert(
      fc.property(set, set, (a, t) => {
        const ca = cleanAngles(a);
        const ct = cleanAngles(t);
        return poseScore(mirror(ca), mirror(ct)) === poseScore(ca, ct);
      }),
      { numRuns: runs },
    );
  });

  it("is a whole number from 0 to 100 and never NaN, for any input at all", () => {
    fc.assert(
      fc.property(fc.anything(), fc.anything(), (a, t) => {
        const s = poseScore(a, t);
        return Number.isInteger(s) && s >= 0 && s <= 100;
      }),
      { numRuns: runs },
    );
    fc.assert(
      fc.property(set, set, (a, t) => {
        const s = poseScore(a, t);
        return Number.isInteger(s) && s >= 0 && s <= 100;
      }),
      { numRuns: runs },
    );
  });

  it("counts a missing joint as far off, not as an error: worse than any angle that is there", () => {
    fc.assert(
      fc.property(tagPose, fc.constantFrom(...KEYS), fc.constantFrom(0, 1), finite, (pose, key, side, v) => {
        const t = TARGETS[pose];
        const put = (value: number | null): AngleSet => {
          const pair: [number | null, number | null] = [t[key][0], t[key][1]];
          pair[side] = value;
          return { ...t, [key]: pair } as AngleSet;
        };
        return poseScore(put(null), t) < 100 && poseScore(put(null), t) <= poseScore(put(v), t);
      }),
      { numRuns: runs },
    );
    expect(poseScore({}, TARGETS["front-lat-spread"])).toBe(0);
  });

  it("keeps the tag poses and the skeleton's own stances together, and the four poses clearly apart", () => {
    for (const p of TAG_POSES) {
      const st = STANCES[p]!;
      expect(st.view).toBe("front");
      expect([...TARGETS[p].upper]).toEqual(st.upper);
      expect([...TARGETS[p].fore]).toEqual(st.fore);
      expect([...TARGETS[p].thigh]).toEqual(st.legs);
    }
    for (const a of TAG_POSES) for (const b of TAG_POSES) if (a !== b) expect(poseScore(TARGETS[a], TARGETS[b]), `${a} against ${b}`).toBeLessThan(75);
  });

  it("is measured the same way from landmarks: a simulated athlete at accuracy `acc` scores exactly `acc`", () => {
    fc.assert(
      fc.property(tagPose, fc.integer({ min: 0, max: 100 }), (pose, acc) => poseScore(anglesFromLandmarks(simulatedLandmarks(pose, acc)), TARGETS[pose]) === acc),
      { numRuns: runs },
    );
  });

  it("measures directions the same as a half turn around: norm and gap", () => {
    fc.assert(
      fc.property(finite, finite, (a, b) => {
        const g = gap(a, b);
        return g >= 0 && g <= 180 && Math.abs(g - gap(b, a)) < 1e-9 && norm(a) > -180 && norm(a) <= 180;
      }),
      { numRuns: runs },
    );
  });
});

describe("P76: the best sustained match", () => {
  const samples = fc.array(fc.record({ t: fc.integer({ min: 0, max: 8000 }), score: fc.integer({ min: 0, max: 100 }) }), { maxLength: 60 });

  it("is a whole number from 0 to 100, never above the best sample, and 0 for too few samples", () => {
    fc.assert(
      fc.property(samples, (list) => {
        const s = bestSustained(list);
        const top = list.length === 0 ? 0 : Math.max(...list.map((x) => x.score));
        return Number.isInteger(s) && s >= 0 && s <= top;
      }),
      { numRuns: runs },
    );
    expect(bestSustained([])).toBe(0);
    expect(bestSustained([{ t: 0, score: 100 }])).toBe(0);
    // a single lucky frame is not a match held for a second
    expect(bestSustained([{ t: 0, score: 100 }, { t: 100, score: 100 }])).toBe(0);
  });

  it("finds a match that is held for a second, and does not depend on the order of the samples", () => {
    const held: Sample[] = Array.from({ length: 11 }, (_, i) => ({ t: 500 + i * 100, score: 80 }));
    expect(bestSustained(held)).toBe(80);
    fc.assert(
      fc.property(fc.shuffledSubarray(held, { minLength: held.length }), (shuffled) => bestSustained(shuffled) === 80),
      { numRuns: runs },
    );
    // a short high spike beside a long modest hold: the hold counts
    expect(bestSustained([...held, { t: 3000, score: 100 }, { t: 3100, score: 100 }])).toBe(80);
    fc.assert(fc.property(samples, fc.integer({ min: 1, max: 5 }), (list, k) => bestSustained(list) === bestSustained([...list].reverse()) && k > 0), { numRuns: runs });
  });

  it("ignores samples that are not numbers", () => {
    const junk = [{ t: Number.NaN, score: 50 }, { t: 0, score: Number.POSITIVE_INFINITY }] as Sample[];
    expect(bestSustained(junk)).toBe(0);
  });
});

describe("P76: the pose score from the upper body alone (requirements 22.34)", () => {
  const noLegs = (a: AngleSet): AngleSet => ({ ...a, thigh: [null, null], knee: [null, null] });

  it("scores only the upper body's angles when asked: the legs out of the picture neither raise nor lower it", () => {
    fc.assert(
      fc.property(fc.constantFrom(...TAG_POSES), (pose) => {
        const t = TARGETS[pose];
        // the whole upper body on target, the legs not found: 100 on the upper body, but not 100 on all four kinds
        expect(poseScore(noLegs(t), t, UPPER_KEYS)).toBe(100);
        expect(poseScore(noLegs(t), t)).toBeLessThan(100);
      }),
      { numRuns: 20 },
    );
    fc.assert(
      fc.property(full, full, (a, t) => poseScore(a, t, UPPER_KEYS) === poseScore({ ...a, thigh: [null, null], knee: [0, 0] }, { ...t, thigh: [1, 2], knee: [3, 4] }, UPPER_KEYS)),
      { numRuns: runs },
    );
  });

  it("is still bounded, mirror-symmetric and counts a missing upper angle as far off", () => {
    fc.assert(
      fc.property(set, set, (a, t) => {
        const ca = cleanAngles(a);
        const ct = cleanAngles(t);
        const s = poseScore(ca, ct, UPPER_KEYS);
        return Number.isInteger(s) && s >= 0 && s <= 100 && poseScore(mirror(ca), mirror(ct), UPPER_KEYS) === s;
      }),
      { numRuns: runs },
    );
    const t = TARGETS["front-double-biceps"];
    expect(poseScore({ ...t, upper: [null, t.upper[1]] }, t, UPPER_KEYS)).toBeLessThan(100);
    expect(poseScore(t, t, [])).toBe(0);
  });

  it("uses all four kinds by default, as before", () => {
    fc.assert(fc.property(full, set, (a, t) => poseScore(a, t) === poseScore(a, t, KEYS)), { numRuns: runs });
  });
});

describe("the three calls of a round are scored by the camera (requirements 25.15)", () => {
  it("the back double biceps asks for the front double biceps' arm angles, and the posedown for the best of the poses", () => {
    expect(targetsFor("front-double-biceps")).toEqual([TARGETS["front-double-biceps"]]);
    expect(targetsFor("back-double-biceps")).toEqual([TARGETS["front-double-biceps"]]);
    expect(targetsFor("posedown")).toEqual(TAG_POSES.map((p) => TARGETS[p]));
    expect(targetsFor("nothing-like-it")).toEqual([]);
    expect(targetsFor(42)).toEqual([]);
  });

  it("the first two calls score exactly as the front double biceps does, and the posedown is never below any single pose", () => {
    fc.assert(
      fc.property(full, (a) => {
        const front = poseScore(a, TARGETS["front-double-biceps"]);
        expect(calledScore(a, "front-double-biceps")).toBe(front);
        expect(calledScore(a, "back-double-biceps")).toBe(front);
        const free = calledScore(a, "posedown");
        for (const p of TAG_POSES) expect(free).toBeGreaterThanOrEqual(poseScore(a, TARGETS[p]));
        expect(free).toBeLessThanOrEqual(100);
        expect(Number.isInteger(free)).toBe(true);
      }),
      { numRuns: runs },
    );
  });

  it("a body in any one of the poses scores 100 in the posedown, and a call that asks for nothing scores 0", () => {
    for (const p of TAG_POSES) expect(calledScore(TARGETS[p], "posedown")).toBe(100);
    expect(calledScore(TARGETS["front-double-biceps"], "something-else")).toBe(0);
  });

  it("a simulated athlete at accuracy `acc` scores `acc` in the back double biceps too, and at least `acc` in the posedown", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100 }), (acc) => {
        const lm = simulatedLandmarks("back-double-biceps", acc);
        expect(calledScore(anglesFromLandmarks(lm), "back-double-biceps")).toBe(acc);
        expect(calledScore(anglesFromLandmarks(simulatedLandmarks("posedown", acc)), "posedown")).toBeGreaterThanOrEqual(acc);
      }),
      { numRuns: runs },
    );
  });
});
