/**
 * The pose score of the tag team (requirements 22.13, 22.14). Pure: numbers in, numbers out, no clock, no DOM.
 *
 * The athlete's body is described by a few angles in degrees, always in the plate's own mirror frame: index 0 is the screen's right
 * (the athlete's right hand, as in a mirror), index 1 the screen's left. A direction is measured from straight down: 0 is down,
 * 90 is level and outward, 180 is straight up, so it is the same number the skeleton's drawing uses (`STANCES` in client/skeleton.ts).
 * A joint that was not found is `null`: it counts as far off, never as an error.
 */
export type Ang = number | null;
export type Pair = readonly [Ang, Ang];

export interface AngleSet {
  /** Direction of the upper arm (the shoulder's angle, arm elevation). */
  upper: Pair;
  /** Direction of the forearm. */
  fore: Pair;
  /** Direction of the thigh. */
  thigh: Pair;
  /** How much the knee is bent: 0 is straight. */
  knee: Pair;
}

export const KEYS = ["upper", "fore", "thigh", "knee"] as const;
export type AngleKey = (typeof KEYS)[number];

/** An angle this far off is as bad as it gets (the penalty of one angle is its distance over this, at most 1). */
export const TOLERANCE = 60;
/** How long a match must be held (milliseconds). */
export const SUSTAIN_MS = 1000;

/** Degrees in (-180, 180]. Anything that is not a finite number gives 0. */
export function norm(a: number): number {
  if (!Number.isFinite(a)) return 0;
  const m = (((a + 180) % 360) + 360) % 360;
  return m === 0 ? 180 : m - 180;
}

/** The shortest distance between two directions, 0 to 180. */
export const gap = (a: number, b: number): number => Math.abs(norm(a - b));

const read = (v: unknown): Ang => (typeof v === "number" && Number.isFinite(v) ? v : null);
const readPair = (v: unknown): [Ang, Ang] => (Array.isArray(v) ? [read(v[0]), read(v[1])] : [null, null]);

/** Any value read as an angle set: a missing or bad entry is `null`. Never throws. */
export function cleanAngles(v: unknown): AngleSet {
  const o = typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
  return { upper: readPair(o.upper), fore: readPair(o.fore), thigh: readPair(o.thigh), knee: readPair(o.knee) };
}

/** The same body seen in a mirror: left and right swap. */
export function mirror(a: AngleSet): AngleSet {
  const flip = (p: Pair): Pair => [p[1], p[0]];
  return { upper: flip(a.upper), fore: flip(a.fore), thigh: flip(a.thigh), knee: flip(a.knee) };
}

/** The penalty of one angle, 0 (on target) to 1 (far off). A missing angle, on either side, is 1. */
function penalty(a: Ang, t: Ang): number {
  if (a === null || t === null) return 1;
  return Math.min(1, gap(a, t) / TOLERANCE);
}

/**
 * How well the athlete's angles match the target's, 0 to 100, a whole number, never NaN.
 * Identical angles give 100. The score never rises as any one angle moves further from the target's (up to 180 degrees away).
 * Mirroring both sets gives the same score (the left and the right of each pair are added before the pairs are, and an addition
 * of two numbers does not depend on their order).
 */
export function poseScore(athlete: unknown, target: unknown, keys: readonly AngleKey[] = KEYS): number {
  const a = cleanAngles(athlete);
  const t = cleanAngles(target);
  // only the named kinds of angle are scored (the upper body alone when the legs are out of the picture): the others are not in the sum and
  // not in the count. An angle that IS scored and is missing still counts as far off.
  const used = KEYS.filter((k) => keys.includes(k));
  if (used.length === 0) return 0;
  let sum = 0;
  for (const k of used) sum += penalty(a[k][0], t[k][0]) + penalty(a[k][1], t[k][1]);
  const score = Math.round(100 * (1 - sum / (used.length * 2)));
  return Math.min(100, Math.max(0, Number.isFinite(score) ? score : 0));
}

/** The angles of the upper body: the shoulders' and the elbows' (the athlete whose legs are out of the picture is scored on these only). */
export const UPPER_KEYS: readonly AngleKey[] = ["upper", "fore"];

/** The poses the head judge calls in a tag round: front-facing, and clearly different in their angles. */
export const TAG_POSES = ["front-double-biceps", "front-lat-spread", "abs-and-thighs", "most-muscular"] as const;
export type TagPose = (typeof TAG_POSES)[number];

/** What each called pose asks of the body. The numbers are the skeleton's own `STANCES` (a test keeps the two together). */
export const TARGETS: Record<TagPose, AngleSet> = {
  "front-double-biceps": { upper: [88, 88], fore: [165, 165], thigh: [10, 10], knee: [0, 0] },
  "front-lat-spread": { upper: [48, 48], fore: [30, 30], thigh: [9, 9], knee: [0, 0] },
  "abs-and-thighs": { upper: [125, 125], fore: [205, 205], thigh: [14, 26], knee: [0, 0] },
  "most-muscular": { upper: [60, 60], fore: [235, 235], thigh: [11, 11], knee: [0, 0] },
};

export const isTagPose = (v: unknown): v is TagPose => typeof v === "string" && (TAG_POSES as readonly string[]).includes(v);

/**
 * What a call of the round asks of the body (25.15). The front double biceps asks for its own angles; the back double biceps asks for
 * the SAME arm angles (the athlete has their back to the camera's picture of the pose, the arms are the same); the posedown is free
 * posing and asks for none in particular: the best match among the poses the camera can score. Any other id asks for nothing (empty).
 */
export function targetsFor(poseId: unknown): readonly AngleSet[] {
  if (poseId === "front-double-biceps" || poseId === "back-double-biceps") return [TARGETS["front-double-biceps"]];
  if (poseId === "posedown") return TAG_POSES.map((p) => TARGETS[p]);
  return isTagPose(poseId) ? [TARGETS[poseId]] : [];
}

/** The pose score of a call: the best match among its targets (0 to 100, a whole number); a call with no target scores 0. */
export function calledScore(athlete: unknown, poseId: unknown, keys: readonly AngleKey[] = KEYS): number {
  let best = 0;
  for (const t of targetsFor(poseId)) best = Math.max(best, poseScore(athlete, t, keys));
  return best;
}

export interface Sample {
  /** Milliseconds, any origin. */
  t: number;
  /** A pose score, 0 to 100. */
  score: number;
}

/**
 * The best sustained match: the best average of the samples inside any window of `windowMs`, counting only windows that the
 * samples cover for at least 80 % of their length (so one lucky frame is not enough). Fewer than two samples, or none that cover
 * a window, give 0. A whole number from 0 to 100; never above the best sample.
 */
export function bestSustained(samples: readonly Sample[], windowMs: number = SUSTAIN_MS): number {
  const span = Number.isFinite(windowMs) && windowMs > 0 ? windowMs : SUSTAIN_MS;
  const clean = samples
    .filter((s) => s && Number.isFinite(s.t) && Number.isFinite(s.score))
    .map((s) => ({ t: s.t, score: Math.min(100, Math.max(0, s.score)) }))
    .sort((x, y) => x.t - y.t);
  let best = 0;
  for (let i = 0; i < clean.length; i++) {
    // a window starts at each distinct time once, and takes every sample from there on (so the order of equal times does not matter)
    if (i > 0 && clean[i - 1]!.t === clean[i]!.t) continue;
    const from = clean[i]!.t;
    let n = 0;
    let sum = 0;
    let last = from;
    for (let j = i; j < clean.length && clean[j]!.t - from <= span; j++) {
      n += 1;
      sum += clean[j]!.score;
      last = clean[j]!.t;
    }
    if (n >= 2 && last - from >= 0.8 * span) best = Math.max(best, sum / n);
  }
  return Math.min(100, Math.max(0, Math.round(best)));
}
