import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildSkeleton, renderSkeleton, VIEW_H, VIEW_W } from "../src/client/skeleton.ts";
import { ASPECT, anglesFromLandmarks, cleanJoints, figureFromLandmarks, mirrorJoints, neutralJoints, smoothJoints, stanceOf, type Joints, type Landmark } from "../src/shared/figure.ts";
import { REST, simulatedLandmarks } from "../src/shared/simpose.ts";
import { TAG_POSES } from "../src/shared/angles.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const EPS = 1e-9;

const coord = fc.oneof(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: -3, max: 4, noNaN: true }), fc.constant(Number.NaN), fc.constant(Number.POSITIVE_INFINITY));
const mark = fc.record({ x: coord, y: coord, visibility: fc.oneof(fc.double({ min: 0, max: 1, noNaN: true }), fc.constant(undefined), fc.constant(Number.NaN)) });
const landmarks = fc.array(fc.oneof(mark, fc.constant(null), fc.constant(7)), { maxLength: 40 });
/** Landmarks that are all in the picture, some of them not found: the case where mirroring must be exact. */
const inside = fc.array(fc.record({ x: fc.double({ min: 0.02, max: 0.98, noNaN: true }), y: fc.double({ min: 0.02, max: 0.98, noNaN: true }), visibility: fc.constantFrom(1, 0) }), { minLength: 33, maxLength: 33 });

const everyPoint = (j: Joints): { x: number; y: number }[] => [...j.sh, ...j.el, ...j.wr, ...j.hip, ...j.kn, ...j.an];
const MIRRORED: [number, number][] = [[7, 8], [11, 12], [13, 14], [15, 16], [23, 24], [25, 26], [27, 28]];
const mirrored = (lm: Landmark[]): Landmark[] => {
  const out = lm.map((p) => ({ ...p, x: 1 - p.x }));
  for (const [a, b] of MIRRORED) [out[a], out[b]] = [out[b]!, out[a]!];
  return out;
};

describe("P77: from landmarks to the figure (requirements 22.22)", () => {
  it("gives finite joints inside the plate for any landmarks at all, with or without a last good value", () => {
    fc.assert(
      fc.property(fc.oneof(landmarks, fc.anything()), fc.oneof(fc.constant(null), fc.anything()), (lm, last) => {
        const f = figureFromLandmarks(lm, last);
        for (const p of everyPoint(f.joints)) {
          expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
          expect(p.x).toBeGreaterThanOrEqual(0);
          expect(p.x).toBeLessThanOrEqual(ASPECT);
          expect(p.y).toBeGreaterThanOrEqual(0);
          expect(p.y).toBeLessThanOrEqual(1);
        }
        expect(Number.isFinite(f.joints.tilt)).toBe(true);
        expect(Math.abs(f.joints.tilt)).toBeLessThanOrEqual(40);
        expect(f.found).toBeGreaterThanOrEqual(0);
        expect(f.found).toBeLessThanOrEqual(13);
        expect(f.seen).toHaveLength(13);
      }),
      { numRuns: runs },
    );
  });

  it("falls back to the last good value for a joint that is missing, and then to the neutral stance", () => {
    const neutral = neutralJoints();
    expect(figureFromLandmarks([], null).joints).toEqual(neutral);
    expect(figureFromLandmarks(null, undefined).found).toBe(0);
    fc.assert(
      fc.property(inside, (lm) => {
        const first = figureFromLandmarks(lm, null).joints;
        // nothing found this time: every joint is what it was
        expect(figureFromLandmarks([], first).joints).toEqual(cleanJoints(first));
      }),
      { numRuns: runs },
    );
  });

  it("is a mirror: the athlete's right hand is the plate's right hand, and the mirror image of the athlete is the mirror image of the figure", () => {
    fc.assert(
      fc.property(inside, (lm) => {
        const a = figureFromLandmarks(lm, null).joints;
        const b = figureFromLandmarks(mirrored(lm), null).joints;
        const m = mirrorJoints(a);
        for (const n of ["sh", "el", "wr", "hip", "kn", "an"] as const) {
          for (const i of [0, 1] as const) {
            expect(Math.abs(b[n][i].x - m[n][i].x)).toBeLessThan(EPS);
            expect(Math.abs(b[n][i].y - m[n][i].y)).toBeLessThan(EPS);
          }
        }
        expect(Math.abs(b.tilt + a.tilt)).toBeLessThan(1e-5);
      }),
      { numRuns: runs },
    );
    // the athlete's right wrist, held out to the athlete's right, is on the right of the plate (the camera sees it on the image's left)
    const lm = simulatedLandmarks("front-double-biceps", 100);
    const f = figureFromLandmarks(lm, null).joints;
    expect(f.wr[0].x).toBeGreaterThan(f.sh[0].x - 1e-9);
    expect(f.wr[1].x).toBeLessThan(f.sh[1].x + 1e-9);
    expect(f.sh[0].x).toBeGreaterThan(f.sh[1].x);
  });

  it("smooths between the old and the new: k 0 keeps the old, k 1 takes the new, and every value is between them", () => {
    const joints = fc.array(fc.record({ x: fc.double({ min: 0, max: ASPECT, noNaN: true }), y: fc.double({ min: 0, max: 1, noNaN: true }) }), { minLength: 12, maxLength: 12 });
    const make = (p: { x: number; y: number }[], tilt: number): Joints => ({ sh: [p[0]!, p[1]!], el: [p[2]!, p[3]!], wr: [p[4]!, p[5]!], hip: [p[6]!, p[7]!], kn: [p[8]!, p[9]!], an: [p[10]!, p[11]!], tilt });
    fc.assert(
      fc.property(joints, joints, fc.double({ min: -2, max: 3, noNaN: true }), (p, q, k) => {
        const a = make(p, 5);
        const b = make(q, -9);
        expect(smoothJoints(a, b, 0)).toEqual(a);
        expect(smoothJoints(a, b, 1)).toEqual(b);
        const s = smoothJoints(a, b, k);
        const flat = (j: Joints): number[] => [...everyPoint(j).flatMap((pt) => [pt.x, pt.y]), j.tilt];
        const [fa, fb, fs] = [flat(a), flat(b), flat(s)];
        fs.forEach((v, i) => {
          expect(v).toBeGreaterThanOrEqual(Math.min(fa[i]!, fb[i]!) - EPS);
          expect(v).toBeLessThanOrEqual(Math.max(fa[i]!, fb[i]!) + EPS);
        });
      }),
      { numRuns: runs },
    );
  });

  it("draws every figure with the skeleton's own code: finite stance numbers, and shapes inside the plate", () => {
    fc.assert(
      fc.property(fc.oneof(landmarks, fc.constant(simulatedLandmarks("most-muscular", 30))), fc.constantFrom(...TAG_POSES), (lm, pose) => {
        const { joints } = figureFromLandmarks(lm, null);
        const s = stanceOf(joints);
        for (const n of [...s.upper, ...s.fore, ...s.legs]) expect(Number.isFinite(n)).toBe(true);
        const model = buildSkeleton(pose, 0.5, { stance: { view: "front", upper: s.upper, fore: s.fore, legs: s.legs } });
        for (const l of model.lines) for (const n of [l.x1, l.y1, l.x2, l.y2]) expect(Number.isFinite(n)).toBe(true);
        for (const c of model.circles) {
          expect(c.cx).toBeGreaterThanOrEqual(0);
          expect(c.cx).toBeLessThanOrEqual(VIEW_W);
          expect(c.cy).toBeGreaterThanOrEqual(0);
          expect(c.cy).toBeLessThanOrEqual(VIEW_H);
        }
        expect(renderSkeleton(model, "x")).not.toMatch(/NaN|undefined|Infinity/);
      }),
      { numRuns: runs },
    );
  });

  it("moves the drawn arm with the athlete's: the same stance as the pose gives the same drawing, another stance another drawing", () => {
    const at = (pose: string) => {
      const s = stanceOf(figureFromLandmarks(simulatedLandmarks(pose, 100), null).joints);
      return JSON.stringify(buildSkeleton("front-double-biceps", 0.5, { stance: { view: "front", upper: s.upper, fore: s.fore, legs: s.legs } }).lines);
    };
    expect(at("front-lat-spread")).not.toBe(at("front-double-biceps"));
    expect(at("front-lat-spread")).toBe(at("front-lat-spread"));
    expect(at(REST)).not.toBe(at("most-muscular"));
  });

  it("finds an angle only where the frame found the joints it needs", () => {
    const lm = simulatedLandmarks("front-double-biceps", 100).map((p, i) => (i === 14 ? { ...p, visibility: 0 } : p));
    const a = anglesFromLandmarks(lm);
    expect(a.upper[0]).toBeNull();
    expect(a.fore[0]).toBeNull();
    expect(a.upper[1]).not.toBeNull();
    expect(anglesFromLandmarks(null).knee).toEqual([null, null]);
  });
});
