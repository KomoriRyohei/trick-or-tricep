/**
 * The tag team's round (requirements 22.3, 22.7, 22.8, 22.25). Pure: the start of the round and `now` come in as arguments.
 *
 * A round is three pose calls of 13 seconds each (39 s). In each call the head judge calls a pose (a stamp for 1.5 s), the athlete
 * has a window of 6 s to hold it, and the caller shouts through the one microphone as usual. A shout that lands inside a call's
 * 13 seconds is that call's shout. After the third call comes the placing.
 */
import { TAG_POSES, isTagPose, type TagPose } from "./angles.ts";
import { fnv1a, stream } from "./seed.ts";

export const CALL_COUNT = 3;
export const CALL_MS = 13_000;
export const ROUND_MS = CALL_COUNT * CALL_MS;
/** The pose name is stamped on the plate for this long at the start of a call. */
export const STAMP_MS = 1500;
/** The athlete's window: the pose is compared from the end of the stamp for this long. */
export const WINDOW_MS = 6000;
/** Before the first call: the athlete gets into the picture, the caller gets ready. */
export const LEAD_MS = 3000;

export interface Call {
  index: number;
  pose: TagPose;
  /** Absolute times, milliseconds. */
  startMs: number;
  windowFrom: number;
  windowTo: number;
  endMs: number;
}

export interface Plan {
  arena: string;
  /** The moment the first call is made. */
  startMs: number;
  calls: Call[];
  endMs: number;
}

/** The three calls of a round: three different front-facing poses in an order of the round's own. */
export function roundPlan(arena: string, startMs: number): Plan {
  const t0 = Number.isFinite(startMs) ? Math.floor(startMs) : 0;
  const r = stream(fnv1a(`${arena}|round|${t0}`));
  const order = [...TAG_POSES];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const calls = order.slice(0, CALL_COUNT).map((pose, index): Call => {
    const startMs = t0 + index * CALL_MS;
    return { index, pose, startMs, windowFrom: startMs + STAMP_MS, windowTo: startMs + STAMP_MS + WINDOW_MS, endMs: startMs + CALL_MS };
  });
  return { arena, startMs: t0, calls, endMs: t0 + ROUND_MS };
}

export type Phase = "stamp" | "pose" | "after";
export type Step = { kind: "before" } | { kind: "call"; index: number; phase: Phase; sinceMs: number } | { kind: "placing" };

/** Which step the round is in at `now`. */
export function stepAt(plan: Plan, now: number): Step {
  const t = Number.isFinite(now) ? now : 0;
  if (t < plan.startMs) return { kind: "before" };
  if (t >= plan.endMs) return { kind: "placing" };
  const index = Math.min(CALL_COUNT - 1, Math.floor((t - plan.startMs) / CALL_MS));
  const c = plan.calls[index]!;
  const since = t - c.startMs;
  return { kind: "call", index, phase: t < c.windowFrom ? "stamp" : t < c.windowTo ? "pose" : "after", sinceMs: since };
}

/** The call a shout belongs to when it lands at `now`, or null when no call is on. */
export function callAt(plan: Plan, now: number): number | null {
  const s = stepAt(plan, now);
  return s.kind === "call" ? s.index : null;
}

/** Which line of the guidance goes with a step. Each key has a line for the athlete and one for the caller (copy/en.ts). */
export type GuideKey = "before" | "stamp" | "pose" | "after" | "placing";
export const GUIDE_KEYS: readonly GuideKey[] = ["before", "stamp", "pose", "after", "placing"];
export const guideKey = (s: Step): GuideKey => (s.kind === "call" ? s.phase : s.kind);

// ---- the athlete steps into the picture (requirements 22.23, 22.32) ----------------------------------------------------------------
/** The joints that are counted: shoulders, elbows, wrists, hips, knees, ankles. The head is not one of them. */
export const JOINTS = 12;
/** The upper body: shoulders, elbows, wrists and hips, both sides. The legs are the knees and ankles (4). */
export const UPPER = 8;
export const LEGS = 4;
/** The whole body (12 joints) held for a second is enough to start the round, legs scored. */
export const FOUND_ENOUGH = 12;
export const FIND_HOLD_MS = 1000;
/**
 * The upper body (8 joints) held for 3 seconds is enough too, with the legs not scored: people prop the phone on a table and rarely get
 * their feet in the picture, so the show does not wait for 12 of 12.
 */
export const UPPER_HOLD_MS = 3000;
/** With anybody at all in the picture the round starts after this long, found or not. */
export const FIND_TIMEOUT_MS = 20_000;
/** Nobody found for this long: the monster says so and the way out is offered. */
export const NONE_MS = 10_000;

export interface Lead {
  /** When the camera began to look for the athlete. */
  leadAt: number;
  /** Since when no joint at all has been found, or null. */
  noneSince: number | null;
  /** Since when the whole body (12 joints) has been found, or null. */
  enoughSince: number | null;
  /** Since when the upper body (8 joints) has been found, or null. */
  upperSince: number | null;
}

export interface LeadOut {
  state: Lead;
  /** What the plate's camera line says: the count of joints found, or that nobody has been found for 10 seconds (with the way out). */
  say: "count" | "none";
  /** The upper body is in the picture and the legs are not: the line adds that the legs are not in view and their angles are not scored. */
  legsNote: boolean;
  /** Plan the round now. */
  start: boolean;
  /** When the round starts: are the legs scored? Only when the whole body was found. */
  scoreLegs: boolean;
}

/**
 * One look at how many joints this frame found (`found` of 12) and how many of them are the upper body (`upper` of 8; the rest are the
 * legs). Pure: `now` is an argument. Never starts with nobody in the picture. The round starts when the whole body is held for a second
 * (legs scored), when the upper body is held for 3 seconds (legs not scored), or after 20 seconds when anybody is in the picture at all.
 */
export function leadStep(s: Lead, found: number, now: number, upper?: number): LeadOut {
  const n = typeof found === "number" && Number.isFinite(found) ? Math.min(JOINTS, Math.max(0, Math.floor(found))) : 0;
  const u = typeof upper === "number" && Number.isFinite(upper) ? Math.min(UPPER, n, Math.max(0, Math.floor(upper))) : Math.min(UPPER, n);
  const noneSince = n > 0 ? null : (s.noneSince ?? now);
  const whole = n >= FOUND_ENOUGH;
  const enoughSince = whole ? (s.enoughSince ?? now) : null;
  const top = u >= UPPER;
  const upperSince = top ? (s.upperSince ?? now) : null;
  const say = n === 0 && noneSince !== null && now - noneSince >= NONE_MS ? "none" : "count";
  const fullStart = enoughSince !== null && now - enoughSince >= FIND_HOLD_MS;
  const upperStart = upperSince !== null && now - upperSince >= UPPER_HOLD_MS;
  const start = fullStart || upperStart || (n > 0 && now - s.leadAt >= FIND_TIMEOUT_MS);
  return { state: { leadAt: s.leadAt, noneSince, enoughSince, upperSince }, say, legsNote: top && !whole, start, scoreLegs: fullStart };
}

/** The athlete's pose is compared only inside the window of the call. */
export const inWindow = (call: Call, now: number): boolean => Number.isFinite(now) && now >= call.windowFrom && now < call.windowTo;

/** The pose of a call as a number the server accepts (`tag.pose`): only the called poses. */
export const readTagPose = (v: unknown): TagPose | null => (isTagPose(v) ? v : null);

/** `TAG_CAMERA` ("on" by default). Only the word "off" (any case, with spaces round it) switches the camera option off. */
export const cameraAllowed = (v: unknown): boolean => !(typeof v === "string" && v.trim().toLowerCase() === "off");

/** Whether the page offers the camera: the server allows it, and this is not a simulated pose (`?pose=auto`). */
export const cameraOffered = (allowed: boolean | undefined, simulated: boolean): boolean => allowed !== false && !simulated;
