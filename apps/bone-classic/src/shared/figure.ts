/**
 * From the landmarks of a pose estimator to the joints of the figure on the plate (requirements 22.22). Pure: numbers in, numbers out.
 * Only joint numbers exist here. A landmark is `{ x, y, visibility }` with x and y as fractions of the camera picture (the way a pose
 * estimator gives them); the picture itself never comes in.
 *
 * The figure is a mirror: the athlete's right hand is the plate's right hand, so x is flipped. Figure space is in units of the
 * picture's height: x from 0 to `aspect` (the picture's width over its height), y from 0 (top) to 1 (bottom), so angles are true angles.
 * Index 0 of every pair is the plate's right (the athlete's right, as in a mirror), index 1 the plate's left.
 */
import type { Ang, AngleSet } from "./angles.ts";

export interface Landmark {
  x: number;
  y: number;
  visibility?: number;
}

export interface P {
  x: number;
  y: number;
}

export type Two<T> = [T, T];

export interface Joints {
  sh: Two<P>;
  el: Two<P>;
  wr: Two<P>;
  hip: Two<P>;
  kn: Two<P>;
  an: Two<P>;
  /** Head tilt in degrees, 0 level. */
  tilt: number;
}

/** The camera picture of a laptop or a phone held upright is about this wide for its height. */
export const ASPECT = 4 / 3;
/** A landmark that the estimator is less sure of than this is treated as not found. */
export const MIN_VISIBILITY = 0.5;
/** The head and the twelve joints: how many things a body outline has to find. */
export const PARTS = 13;
const MAX_TILT = 40;

/** Pose landmark numbers of the usual 33-point model: [the athlete's right, the athlete's left]. */
const IDX = { sh: [12, 11], el: [14, 13], wr: [16, 15], hip: [24, 23], kn: [26, 25], an: [28, 27], ear: [8, 7] } as const;
const NOSE = 0;
type Name = "sh" | "el" | "wr" | "hip" | "kn" | "an";
const NAMES: readonly Name[] = ["sh", "el", "wr", "hip", "kn", "an"];

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const cleanAspect = (a: unknown): number => (typeof a === "number" && Number.isFinite(a) && a >= 0.5 && a <= 3 ? a : ASPECT);

/** The standing figure with the arms down: what the plate shows before anything is found, and for a joint that was never found. */
export function neutralJoints(aspect: number = ASPECT): Joints {
  const a = cleanAspect(aspect);
  const cx = a / 2;
  const at = (dx: number, y: number, s: 1 | -1): P => ({ x: cx + s * dx, y });
  const pair = (dx: number, y: number): Two<P> => [at(dx, y, 1), at(dx, y, -1)];
  return { sh: pair(0.13, 0.27), el: pair(0.16, 0.42), wr: pair(0.17, 0.56), hip: pair(0.07, 0.55), kn: pair(0.08, 0.75), an: pair(0.09, 0.94), tilt: 0 };
}

const seenAt = (lm: unknown, i: number): P | null => {
  if (!Array.isArray(lm)) return null;
  const v: unknown = lm[i];
  if (typeof v !== "object" || v === null) return null;
  const { x, y, visibility } = v as Record<string, unknown>;
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (visibility !== undefined && (typeof visibility !== "number" || !(visibility >= MIN_VISIBILITY))) return null;
  // far outside the picture means the estimator is guessing
  if (x < -0.05 || x > 1.05 || y < -0.05 || y > 1.05) return null;
  return { x, y };
};

/** Mirror and scale: the picture's point to the plate's. */
const toPlate = (p: P, aspect: number): P => ({ x: clamp((1 - p.x) * aspect, 0, aspect), y: clamp(p.y, 0, 1) });

/** The joints that this frame found, in the plate's frame; `null` for the ones it did not. */
function found(lm: unknown, aspect: number): Record<Name, Two<P | null>> {
  const out = {} as Record<Name, Two<P | null>>;
  for (const n of NAMES) {
    const [r, l] = IDX[n];
    const pr = seenAt(lm, r);
    const pl = seenAt(lm, l);
    out[n] = [pr === null ? null : toPlate(pr, aspect), pl === null ? null : toPlate(pl, aspect)];
  }
  return out;
}

const finiteOr = (n: unknown, fallback: number): number => (typeof n === "number" && Number.isFinite(n) ? n : fallback);

/** A joints value that is safe to use: every number finite and inside the plate. Anything else comes back as the neutral stance's value. */
export function cleanJoints(j: unknown, aspect: number = ASPECT): Joints {
  const a = cleanAspect(aspect);
  const base = neutralJoints(a);
  const o = typeof j === "object" && j !== null ? (j as Record<string, unknown>) : {};
  const pt = (v: unknown, d: P): P => {
    const p = typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
    return { x: clamp(finiteOr(p.x, d.x), 0, a), y: clamp(finiteOr(p.y, d.y), 0, 1) };
  };
  const two = (v: unknown, d: Two<P>): Two<P> => (Array.isArray(v) ? [pt(v[0], d[0]), pt(v[1], d[1])] : [d[0], d[1]]);
  return {
    sh: two(o.sh, base.sh),
    el: two(o.el, base.el),
    wr: two(o.wr, base.wr),
    hip: two(o.hip, base.hip),
    kn: two(o.kn, base.kn),
    an: two(o.an, base.an),
    tilt: clamp(finiteOr(o.tilt, 0), -MAX_TILT, MAX_TILT),
  };
}

export interface Figure {
  joints: Joints;
  /** How many of the 13 parts (the head, then twelve joints) this frame found. */
  found: number;
  /** Which ones: the head, then shoulders, elbows, wrists, hips, knees, ankles, each right then left. */
  seen: boolean[];
}

/**
 * The figure for one frame of landmarks. A joint that is missing, unsure or outside the picture keeps the last good value (`last`),
 * and with no last value takes the neutral stance. Every number is finite and inside the plate, for any input at all.
 */
export function figureFromLandmarks(landmarks: unknown, last: unknown, aspect: number = ASPECT): Figure {
  const a = cleanAspect(aspect);
  const prev = cleanJoints(last, a);
  const now = found(landmarks, a);
  const seen: boolean[] = [];
  const nose = seenAt(landmarks, NOSE);
  seen.push(nose !== null);
  const pick = (n: Name): Two<P> => {
    const got = now[n];
    seen.push(got[0] !== null, got[1] !== null);
    return [got[0] ?? prev[n][0], got[1] ?? prev[n][1]];
  };
  const sh = pick("sh");
  const el = pick("el");
  const wr = pick("wr");
  const hip = pick("hip");
  const kn = pick("kn");
  const an = pick("an");
  // head tilt from the line between the ears (mirrored); without both ears the last tilt stays
  const earR = seenAt(landmarks, IDX.ear[0]);
  const earL = seenAt(landmarks, IDX.ear[1]);
  let tilt = prev.tilt;
  if (earR !== null && earL !== null) {
    const pr = toPlate(earR, a);
    const pl = toPlate(earL, a);
    // positive: the head leans toward the plate's right (its right ear is lower)
    const t = (Math.atan2(pr.y - pl.y, Math.abs(pr.x - pl.x)) * 180) / Math.PI;
    if (Number.isFinite(t)) tilt = clamp(t, -MAX_TILT, MAX_TILT);
  }
  const count = seen.filter(Boolean).length;
  return { joints: { sh, el, wr, hip, kn, an, tilt }, found: count, seen };
}

/** Move from the old joints toward the new ones: k 0 keeps the old, k 1 takes the new, in between is in between (k is clamped to 0..1). */
export function smoothJoints(prev: unknown, next: unknown, k: number, aspect: number = ASPECT): Joints {
  const a = cleanJoints(prev, aspect);
  const b = cleanJoints(next, aspect);
  const t = Number.isFinite(k) ? clamp(k, 0, 1) : 1;
  // exact at both ends (a + (b - a) * 1 is not always b in floating point)
  const lerp = (p: number, q: number): number => (t >= 1 ? q : t <= 0 ? p : p + (q - p) * t);
  const mix = (p: P, q: P): P => ({ x: lerp(p.x, q.x), y: lerp(p.y, q.y) });
  const two = (p: Two<P>, q: Two<P>): Two<P> => [mix(p[0], q[0]), mix(p[1], q[1])];
  return { sh: two(a.sh, b.sh), el: two(a.el, b.el), wr: two(a.wr, b.wr), hip: two(a.hip, b.hip), kn: two(a.kn, b.kn), an: two(a.an, b.an), tilt: lerp(a.tilt, b.tilt) };
}

/** The mirror image of a figure: the right and the left swap and every x is turned about the middle of the plate. */
export function mirrorJoints(j: Joints, aspect: number = ASPECT): Joints {
  const a = cleanAspect(aspect);
  const flip = (p: Two<P>): Two<P> => [
    { x: a - p[1].x, y: p[1].y },
    { x: a - p[0].x, y: p[0].y },
  ];
  return { sh: flip(j.sh), el: flip(j.el), wr: flip(j.wr), hip: flip(j.hip), kn: flip(j.kn), an: flip(j.an), tilt: -j.tilt };
}

const DEG = 180 / Math.PI;
/** Direction from `a` to `b` in degrees from straight down, outward being positive on both sides (`s` is 1 for the right, -1 for the left). Null for a point-sized segment. */
function direction(a: P | null, b: P | null, s: 1 | -1): Ang {
  if (a === null || b === null) return null;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.hypot(dx, dy) < 1e-6) return null;
  return Math.atan2(s * dx, dy) * DEG;
}

const sign = (i: 0 | 1): 1 | -1 => (i === 0 ? 1 : -1);

/**
 * The athlete's angles from one frame's landmarks, for the pose score. Only what the frame really found counts: an angle that needs
 * a joint that is missing is `null` (far off), not a guess from an older frame.
 */
export function anglesFromLandmarks(landmarks: unknown, aspect: number = ASPECT): AngleSet {
  const a = cleanAspect(aspect);
  const f = found(landmarks, a);
  const per = (fn: (i: 0 | 1) => Ang): [Ang, Ang] => [fn(0), fn(1)];
  const upper = per((i) => direction(f.sh[i], f.el[i], sign(i)));
  const fore = per((i) => direction(f.el[i], f.wr[i], sign(i)));
  const thigh = per((i) => direction(f.hip[i], f.kn[i], sign(i)));
  const knee = per((i) => {
    const thighDir = direction(f.hip[i], f.kn[i], sign(i));
    const shin = direction(f.kn[i], f.an[i], sign(i));
    if (thighDir === null || shin === null) return null;
    return Math.abs((((shin - thighDir + 180) % 360) + 360) % 360 - 180);
  });
  return { upper, fore, thigh, knee };
}

/** What the figure's drawing needs: the directions of the arms and thighs, as the skeleton's `STANCES` give them. */
export interface FigureStance {
  upper: [number, number];
  fore: [number, number];
  legs: [number, number];
}

/** The directions of the figure's limbs. Finite for any joints (a point-sized limb stands straight down). */
export function stanceOf(joints: unknown, aspect: number = ASPECT): FigureStance {
  const j = cleanJoints(joints, aspect);
  const dir = (a: P, b: P, s: 1 | -1): number => direction(a, b, s) ?? 0;
  return {
    upper: [dir(j.sh[0], j.el[0], 1), dir(j.sh[1], j.el[1], -1)],
    fore: [dir(j.el[0], j.wr[0], 1), dir(j.el[1], j.wr[1], -1)],
    legs: [dir(j.hip[0], j.kn[0], 1), dir(j.hip[1], j.kn[1], -1)],
  };
}
