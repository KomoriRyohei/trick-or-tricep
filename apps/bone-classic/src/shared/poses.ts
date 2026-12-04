/**
 * The pose clock. The skeleton strikes a new pose every 8 seconds, and the pose is a function of the server's time only,
 * so everyone watching sees the same one. Pure: no clock is read here; the time comes in as an argument.
 */
export const POSE_MS = 8000;

export interface Pose {
  id: string;
  name: string;
  /** Words that show a shout is about this pose (for the house judge, and as a hint for the AI judge's reader). */
  keywords: readonly string[];
}

export const POSES: readonly Pose[] = [
  { id: "front-double-biceps", name: "Front double biceps", keywords: ["biceps", "arms", "guns", "flex", "fists", "peak", "front"] },
  { id: "front-lat-spread", name: "Front lat spread", keywords: ["lat", "lats", "wings", "wide", "spread", "cape", "flare", "back"] },
  { id: "side-chest", name: "Side chest", keywords: ["chest", "pecs", "ribs", "ribcage", "side", "rib"] },
  { id: "back-double-biceps", name: "Back double biceps", keywords: ["back", "spine", "behind", "biceps", "traps", "rear"] },
  { id: "back-lat-spread", name: "Back lat spread", keywords: ["back", "lat", "lats", "spine", "wings", "wide", "spread"] },
  { id: "side-triceps", name: "Side triceps", keywords: ["triceps", "tri", "arm", "arms", "side", "horseshoe"] },
  { id: "abs-and-thighs", name: "Abdominals and thighs", keywords: ["abs", "thighs", "quads", "legs", "core", "six pack", "sixpack", "stomach", "femur"] },
  { id: "most-muscular", name: "Most muscular", keywords: ["traps", "crab", "shoulders", "mass", "muscle", "muscular", "bulk", "mountain", "everything"] },
];

export interface PoseNow {
  index: number;
  pose: Pose;
  /** Milliseconds until the next pose. Between 1 and 8000. */
  msLeft: number;
}

/** The index of the pose at server time `t` (milliseconds). A time that is not a finite number or is negative counts as 0. */
export function poseIndexAt(t: number): number {
  const time = Number.isFinite(t) && t > 0 ? t : 0;
  return Math.floor(time / POSE_MS) % POSES.length;
}

export function poseAt(t: number): PoseNow {
  const time = Number.isFinite(t) && t > 0 ? t : 0;
  const index = poseIndexAt(time);
  return { index, pose: POSES[index]!, msLeft: POSE_MS - (time % POSE_MS) };
}

/** A set is the whole pose list once: 8 poses x 8,000 ms = 64,000 ms. One contestant stands for one set (requirements 19.2). */
export const SET_MS = POSES.length * POSE_MS;

/** The set index at server time `t`. A time that is not a finite number or is negative counts as 0. */
export function setIndexAt(t: number): number {
  const time = Number.isFinite(t) && t > 0 ? t : 0;
  return Math.floor(time / SET_MS);
}

/** The server time at which the set of `t` began. */
export const setStartAt = (t: number): number => setIndexAt(t) * SET_MS;

export function poseById(id: string): Pose | undefined {
  return POSES.find((p) => p.id === id);
}
