/**
 * Synthetic landmarks for tests without a camera (requirements 22.26): `/?pose=auto&acc=0..100` in an arena other than the world.
 * The landmarks perform a called pose with a given accuracy. They go through exactly the same functions as a camera's landmarks
 * (`figureFromLandmarks`, `anglesFromLandmarks`, `poseScore`), so a test exercises the real path. Pure: nothing here reads a clock.
 *
 * Accuracy `acc` moves every angle of the pose off its target by (100 - acc) / 100 of the tolerance, so a simulated pose scores `acc`.
 */
import { TARGETS, TOLERANCE, isTagPose, type AngleSet } from "./angles.ts";
import { ASPECT, type Landmark } from "./figure.ts";

const RAD = Math.PI / 180;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const whole = (n: unknown, fallback: number): number => (typeof n === "number" && Number.isFinite(n) ? clamp(Math.round(n), 0, 100) : fallback);

/** `acc` from the address: a whole number 0 to 100, 100 when missing or bad. */
export const readAcc = (raw: string | null): number => (raw !== null && /^\d{1,3}$/.test(raw) ? clamp(Number(raw), 0, 100) : 100);

/** The id of the simulated athlete standing at rest, arms down: what it does between the calls. */
export const REST = "rest";
const REST_ANGLES: AngleSet = { upper: [12, 12], fore: [10, 10], thigh: [6, 6], knee: [0, 0] };

/** The angles a simulated athlete has for a pose at an accuracy. An unknown pose is the first called pose; `REST` ignores the accuracy. */
export function simulatedAngles(poseId: string, acc: number): AngleSet {
  if (poseId === REST) return REST_ANGLES;
  const t = TARGETS[isTagPose(poseId) ? poseId : "front-double-biceps"];
  const off = ((100 - whole(acc, 100)) / 100) * TOLERANCE;
  const add = (p: readonly [number | null, number | null]): [number, number] => [(p[0] ?? 0) + off, (p[1] ?? 0) + off];
  return { upper: add(t.upper), fore: add(t.fore), thigh: add(t.thigh), knee: [off, off] };
}

const LIMB = { upper: 0.15, fore: 0.14, thigh: 0.2, shin: 0.19 };

/** 33 landmarks, as a pose estimator gives them: only the ones the figure uses are visible. The picture is `aspect` wide for its height. */
export function simulatedLandmarks(poseId: string, acc: number, aspect: number = ASPECT): Landmark[] {
  const a = simulatedAngles(poseId, acc);
  const cx = aspect / 2;
  const out: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0 }));
  /** A point in the plate's mirror frame (x from 0 to aspect) becomes a landmark of the unmirrored picture. */
  const put = (i: number, x: number, y: number): void => {
    out[i] = { x: 1 - x / aspect, y, visibility: 1 };
  };
  put(0, cx, 0.12);
  put(8, cx + 0.04, 0.13);
  put(7, cx - 0.04, 0.13);
  const SIDES: { s: 1 | -1; i: 0 | 1; sh: number; el: number; wr: number; hip: number; kn: number; an: number }[] = [
    { s: 1, i: 0, sh: 12, el: 14, wr: 16, hip: 24, kn: 26, an: 28 },
    { s: -1, i: 1, sh: 11, el: 13, wr: 15, hip: 23, kn: 25, an: 27 },
  ];
  for (const { s, i, sh, el, wr, hip, kn, an } of SIDES) {
    const dir = (deg: number): [number, number] => [s * Math.sin(deg * RAD), Math.cos(deg * RAD)];
    const sx = cx + s * 0.13;
    // far enough down that an arm held straight up still ends inside the picture (the plate's top edge is y = 0)
    const sy = 0.3;
    const ua = a.upper[i] ?? 0;
    const fa = a.fore[i] ?? 0;
    const ta = a.thigh[i] ?? 0;
    const flex = a.knee[i] ?? 0;
    const [ux, uy] = dir(ua);
    const ex = sx + ux * LIMB.upper;
    const ey = sy + uy * LIMB.upper;
    const [fx, fy] = dir(fa);
    const hx = cx + s * 0.07;
    const hy = 0.55;
    const [tx, ty] = dir(ta);
    const kx = hx + tx * LIMB.thigh;
    const ky = hy + ty * LIMB.thigh;
    const [bx, by] = dir(ta + flex);
    put(sh, sx, sy);
    put(el, ex, ey);
    put(wr, ex + fx * LIMB.fore, ey + fy * LIMB.fore);
    put(hip, hx, hy);
    put(kn, kx, ky);
    put(an, kx + bx * LIMB.shin, ky + by * LIMB.shin);
  }
  return out;
}
