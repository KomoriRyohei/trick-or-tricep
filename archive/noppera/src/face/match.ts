import { CHANNELS, POSE_BYTES } from "./pose.ts";

/**
 * How well does `attempt` copy `target`? 0..100.
 *
 * The idea: for every channel, the part both faces share counts for the copy, and the larger of the two
 * is what there was to match. The score is shared / total, weighted. So
 *   - a channel that is still on both faces says nothing either way,
 *   - a strong feature of the target that the attempt lacks costs a lot,
 *   - a strong feature the attempt adds on its own costs just as much.
 * This is why a blank face scores near 0 against a big face, instead of "most channels agree".
 */

/** A difference this small on a channel (0..1) counts as a match. Tracking jitters by about this much. */
export const TOLERANCE = 0.1;
/** Below this a channel counts as not moved at all. */
export const DEAD_ZONE = 0.06;
/** Keeps the score steady when both faces are nearly still. Also the floor a blank attempt gets. */
const STILLNESS = 0.25;

/** The parts people look at first weigh more: the jaw, a closed eye, the direction of the head. */
const WEIGHTS: Readonly<Record<string, number>> = {
  jawOpen: 2, eyeBlinkLeft: 1.5, eyeBlinkRight: 1.5, mouthPucker: 1.5, mouthFunnel: 1.5, browInnerUp: 1.5, cheekPuff: 1.5,
  headTurnLeft: 2, headTurnRight: 2, headUp: 2, headDown: 2, headLeanLeft: 2, headLeanRight: 2,
  // Where the eyes point jitters a lot and is hard to read on a mask.
  eyeLookDownLeft: 0.5, eyeLookDownRight: 0.5, eyeLookInLeft: 0.5, eyeLookInRight: 0.5,
  eyeLookOutLeft: 0.5, eyeLookOutRight: 0.5, eyeLookUpLeft: 0.5, eyeLookUpRight: 0.5,
};
const WEIGHT: readonly number[] = CHANNELS.map((name) => WEIGHTS[name] ?? 1);

const level = (pose: ArrayLike<number>, i: number): number => {
  const raw = Number(pose[i]);
  const v = Number.isFinite(raw) ? Math.max(0, Math.min(255, raw)) / 255 : 0;
  return v < DEAD_ZONE ? 0 : v;
};

/** Per channel: the weighted part both faces share, and the weighted larger of the two. */
function compare(target: ArrayLike<number>, attempt: ArrayLike<number>, each: (i: number, shared: number, total: number) => void): void {
  for (let i = 0; i < POSE_BYTES; i++) {
    const t = level(target, i);
    const raw = level(attempt, i);
    // Pull the attempt toward the target by the tolerance first, so that "close enough" is exactly right.
    // A part that did not move at all gets no such credit: a blank face must not earn points for standing still.
    const gap = Math.max(0, Math.abs(raw - t) - TOLERANCE);
    const a = raw === 0 ? 0 : raw >= t ? t + gap : t - gap;
    each(i, WEIGHT[i]! * Math.min(t, a), WEIGHT[i]! * Math.max(t, a));
  }
}

/** 0..100, whole number. 100 when the attempt is the target; near 0 when one is a big face and the other is blank. */
export function matchScore(target: ArrayLike<number>, attempt: ArrayLike<number>): number {
  let shared = 0;
  let total = 0;
  compare(target, attempt, (_i, s, t) => {
    shared += s;
    total += t;
  });
  return Math.round((100 * (shared + STILLNESS)) / (total + STILLNESS));
}

/** The parts of a face a person can be told about. Every channel belongs to exactly one. */
export const PARTS = ["brow", "eye", "gaze", "mouth", "cheek", "head"] as const;
export type Part = (typeof PARTS)[number];

export const partOf = (channel: string): Part =>
  channel.startsWith("brow") ? "brow"
  : channel.startsWith("eyeLook") ? "gaze"
  : channel.startsWith("eye") ? "eye"
  : channel.startsWith("mouth") || channel.startsWith("jaw") ? "mouth"
  : channel.startsWith("head") ? "head"
  : "cheek";

const PART: readonly Part[] = CHANNELS.map(partOf);

/**
 * Where the copy is furthest off, and where it is closest, by part of the face.
 * `worst` is the part that lost the most; `best` is the part of the target that was copied most fully.
 * Both are null when there is nothing to say (an exact copy, or a target with nothing in that role).
 */
export function partReport(target: ArrayLike<number>, attempt: ArrayLike<number>): { worst: Part | null; best: Part | null } {
  const lost = new Map<Part, number>();
  const got = new Map<Part, [shared: number, wanted: number]>();
  compare(target, attempt, (i, s, t) => {
    const part = PART[i]!;
    lost.set(part, (lost.get(part) ?? 0) + (t - s));
    const wanted = WEIGHT[i]! * level(target, i);
    const [a, b] = got.get(part) ?? [0, 0];
    got.set(part, [a + s, b + wanted]);
  });
  let worst: Part | null = null;
  let best: Part | null = null;
  for (const part of PARTS) {
    if ((lost.get(part) ?? 0) > 0.05 && (worst === null || lost.get(part)! > lost.get(worst)!)) worst = part;
  }
  const kept = (part: Part) => got.get(part)![0] / got.get(part)![1];
  for (const part of PARTS) {
    if (part === worst || (got.get(part)?.[1] ?? 0) < 0.3) continue;
    if (kept(part) >= 0.7 && (best === null || kept(part) > kept(best))) best = part;
  }
  return { worst, best };
}

/** How much face there is in a pose. A face lent to the ghost must have at least `MIN_STRENGTH`, or there is nothing to copy. */
export function strength(pose: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < POSE_BYTES; i++) sum += WEIGHT[i]! * level(pose, i);
  return sum;
}

export const MIN_STRENGTH = 1.5;
