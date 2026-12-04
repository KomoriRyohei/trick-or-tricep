/**
 * The skeleton's small mischief (requirements 18.28 to 18.32). Pure: decisions about when it points at the button, cups a
 * hand to its ear, counts the queue on its finger bones, and when the secret tap fires. Times come in as arguments.
 * With reduced motion the gestures are skipped and the same words are shown instead.
 */
export const IDLE_MS = 6000;
export const NUDGE_GAP_MS = 20000;
export const MAX_NUDGES = 3;
export const NUDGE_MS = 2200;
export const SILENT_MS = 2000;
/** The RMS level (0 to 1) under which a hold counts as silent. Speech on a phone is well above it. */
export const SPEECH_LEVEL = 0.03;
export const SECRET_WINDOW_MS = 1500;
export const SECRET_TAPS = 3;
/** One hand draws four finger bones (three fingers and a thumb). */
export const MAX_FINGERS = 4;

export interface NudgeState {
  /** Time since the visitor last tapped, pressed a key or moved the pointer. */
  idleMs: number;
  micFree: boolean;
  /** The visitor has pressed "Take the mic" at least once. */
  pressed: boolean;
  reduced: boolean;
  /** Time since the last nudge (a very large number if there was none). */
  sinceLastMs: number;
  nudges: number;
  /** The skeleton is snapping, trembling, turned, or in a mood. */
  busy: boolean;
}

/** What to do about an idle visitor: nothing, a gesture, or (with reduced motion) only the words. */
export function nudgeKind(s: NudgeState): "gesture" | "text" | null {
  const idle = Number.isFinite(s.idleMs) && s.idleMs >= IDLE_MS;
  const gapOk = !Number.isFinite(s.sinceLastMs) || s.sinceLastMs >= NUDGE_GAP_MS;
  if (!idle || !s.micFree || s.pressed || s.busy || !gapOk || s.nudges >= MAX_NUDGES) return null;
  return s.reduced ? "text" : "gesture";
}

export interface Gesture {
  /** How far the sockets have shifted down, 0 to 1. */
  look: number;
  /** 0 in the pose, 1 pointing at the button. */
  point: number;
  active: boolean;
}
const REST: Gesture = { look: 0, point: 0, active: false };
const ease = (k: number): number => k * k * (3 - 2 * k);

/** One nudge: look down (0 to 300 ms), point (to 1700 ms), snap back (to 2200 ms). */
export function gestureAt(sinceMs: number): Gesture {
  if (typeof sinceMs !== "number" || !Number.isFinite(sinceMs) || sinceMs < 0 || sinceMs >= NUDGE_MS) return REST;
  if (sinceMs < 300) return { look: ease(sinceMs / 300), point: 0, active: true };
  if (sinceMs < 1700) return { look: 1, point: ease(Math.min(1, (sinceMs - 300) / 300)), active: true };
  return { look: 1 - (sinceMs - 1700) / 500, point: 0, active: true };
}

/** The hand goes to the ear when my own hold has been silent for 2 seconds. */
export function cupDue(silentMs: number, holding: boolean, reduced: boolean): boolean {
  return holding && !reduced && typeof silentMs === "number" && Number.isFinite(silentMs) && silentMs >= SILENT_MS;
}

/** One finger bone up per person waiting, up to what one hand draws. None with reduced motion (the text says the count). */
export function fingersFor(waiting: number, reduced: boolean): number {
  if (reduced || typeof waiting !== "number" || !Number.isFinite(waiting)) return 0;
  return Math.min(MAX_FINGERS, Math.max(0, Math.floor(waiting)));
}

/** Three taps within 1.5 seconds fire the secret and start over. `taps` are the times of earlier taps. */
export function secretTap(taps: readonly number[], now: number): { fire: boolean; taps: number[] } {
  const recent = [...taps.filter((t) => Number.isFinite(t) && now - t >= 0 && now - t < SECRET_WINDOW_MS), now];
  return recent.length >= SECRET_TAPS ? { fire: true, taps: [] } : { fire: false, taps: recent };
}
