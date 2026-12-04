/**
 * The haunting stage, as numbers (requirements 18). Pure: no DOM, no clock; time comes in as an argument.
 * Every effect takes `reduced` and gives its still form when it is true (steady steps, no motion).
 */
import { POSE_MS, poseAt } from "./poses.ts";

export const HOLD_MS = 5000;
export const SNAP_MS = 120;
export const TREMBLE_MS = 1000;
export const DARK_MS = 450;
export const DIM_MS = 1200;
export const PROUD_MS = 2000;
export const SHRUG_MS = 1200;
export const KEPT_MS = 3200;
export const BACK_MS = 3500;
export const TURN_MS = 240;
export const FLASH_MS = 450;
export const BURN_MS = 1000;
export const CLAMP_MS = 300;
export const BELT_FX_MS = BURN_MS + CLAMP_MS;
export const RATTLE_MAX = 3.2;
export const TREMBLE_MAX = 1.3;
export const SNAP_ROT = 7;
export const SNAP_SCALE = 0.05;
export const SLIDE = 26;
/** The microphone's RMS level that counts as full loudness for the look. */
export const LEVEL_FULL = 0.3;
export const DARK_PEAK = 0.92;
export const DIM_LEVEL = 0.55;
export const FLASH_PEAK = 0.9;

const num = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) ? n : 0);
const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

// ---- the pose clock: snap, hold, tremble ------------------------------------------------------------------------------
export type PosePhase = "snap" | "hold" | "tremble";
export interface PoseClock {
  index: number;
  /** Milliseconds since this pose began (0 to 7999). */
  sinceMs: number;
  /** Milliseconds until the next pose (1 to 8000). */
  leftMs: number;
  phase: PosePhase;
  /** Progress of the snap, 0 up to (not including) 1 during the snap, 1 after. */
  snap: number;
  /** 0 outside the last second, then rising toward 1 at the change. */
  tremble: number;
}

export function poseClock(t: number): PoseClock {
  const { index, msLeft } = poseAt(t);
  const sinceMs = POSE_MS - msLeft;
  const phase: PosePhase = sinceMs < SNAP_MS ? "snap" : msLeft < TREMBLE_MS ? "tremble" : "hold";
  return {
    index,
    sinceMs,
    leftMs: msLeft,
    phase,
    snap: phase === "snap" ? sinceMs / SNAP_MS : 1,
    tremble: msLeft < TREMBLE_MS ? (TREMBLE_MS - msLeft) / TREMBLE_MS : 0,
  };
}

/** The figure's offset while it snaps into a pose: it starts tilted and swollen, passes the pose a little, and rests at (0, 1). */
export function snapOffset(progress: number, reduced: boolean): { rot: number; scale: number } {
  if (reduced) return { rot: 0, scale: 1 };
  const k = clamp01(progress === undefined || Number.isNaN(progress) ? 1 : progress);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const eased = 1 + c3 * (k - 1) ** 3 + c1 * (k - 1) ** 2;
  const d = 1 - eased;
  return { rot: SNAP_ROT * d, scale: 1 + SNAP_SCALE * d };
}

/** Sideways shake in the last second before the change, in drawing units. */
export function trembleX(tremble: number, ms: number, reduced: boolean): number {
  if (reduced) return 0;
  return TREMBLE_MAX * clamp01(num(tremble)) * Math.sin(num(ms) / 14);
}

// ---- loudness: rattle and exposure ------------------------------------------------------------------------------------
export interface Look {
  /** Rattle amplitude in drawing units. */
  rattle: number;
  /** Exposure, 0 to 1. */
  exposure: number;
}

export const loud01 = (level: unknown): number => clamp01(num(level) / LEVEL_FULL);

export function loudLook(level: unknown, reduced: boolean): Look {
  const k = loud01(level);
  if (reduced) return { rattle: 0, exposure: Math.ceil(k * 4) / 4 };
  return { rattle: RATTLE_MAX * Math.pow(k, 1.5), exposure: k };
}

export function rattleOffset(amp: number, ms: number): { x: number; y: number } {
  const a = Math.min(RATTLE_MAX, Math.max(0, num(amp)));
  const t = num(ms);
  return { x: a * (0.7 * Math.sin(t / 21) + 0.3 * Math.sin(t / 7.3)), y: a * 0.6 * Math.cos(t / 16) };
}

// ---- the 5 seconds: fuse and dark beat --------------------------------------------------------------------------------
/** The part of the fuse still burning, 0 to 1. Reduced: five steps. */
export function fuseLeft(leftMs: unknown, reduced: boolean): number {
  const k = clamp01(num(leftMs) / HOLD_MS);
  return reduced ? Math.ceil(k * 5) / 5 : k;
}

/** How dark the plate is `sinceEndMs` after the hold ended by the clock. Reduced: a steady dim instead of a beat. */
export function darkness(sinceEndMs: number, reduced: boolean): number {
  if (typeof sinceEndMs !== "number" || !(sinceEndMs >= 0) || !Number.isFinite(sinceEndMs)) return 0;
  if (reduced) return sinceEndMs < DIM_MS ? DIM_LEVEL : 0;
  return sinceEndMs < DARK_MS ? DARK_PEAK * (1 - sinceEndMs / DARK_MS) : 0;
}

// ---- the belt moving --------------------------------------------------------------------------------------------------
export interface BeltFx {
  flash: number;
  afterimage: number;
  afterScale: number;
  beltDy: number;
  beltOpacity: number;
  /** Reduced motion's stand-in for the flash: a steady full exposure while the after-image burns. */
  bloom: number;
  active: boolean;
}
const REST: BeltFx = { flash: 0, afterimage: 0, afterScale: 1, beltDy: 0, beltOpacity: 1, bloom: 0, active: false };

export function beltFx(sinceMs: number, reduced: boolean): BeltFx {
  const s = typeof sinceMs === "number" && Number.isFinite(sinceMs) ? sinceMs : -1;
  if (s < 0 || s >= BELT_FX_MS) return REST;
  const flash = reduced || s >= FLASH_MS ? 0 : FLASH_PEAK * (1 - s / FLASH_MS) ** 2;
  if (s < BURN_MS) {
    return {
      flash,
      afterimage: reduced ? 0.85 : 0.9 * (1 - s / BURN_MS),
      afterScale: reduced ? 1 : 1 + 0.06 * (s / BURN_MS),
      beltDy: 0,
      beltOpacity: 0,
      bloom: reduced ? 1 : 0,
      active: true,
    };
  }
  const k = clamp01((s - BURN_MS) / CLAMP_MS);
  return { flash: 0, afterimage: 0, afterScale: 1, beltDy: reduced ? 0 : -SLIDE * (1 - k) ** 2, beltOpacity: reduced ? 1 : k, bloom: 0, active: true };
}

// ---- moods: what the skeleton does after something happened ------------------------------------------------------------
export type Mood = "pose" | "proud" | "shrug" | "point" | "back";
export type Gaze = "pose" | "viewer" | "away";
export interface StageEvent {
  kind: "took" | "kept" | "refused";
  at: number;
}

export function moodAt(now: number, ev: StageEvent | null): Mood {
  if (!ev || !Number.isFinite(now) || !Number.isFinite(ev.at)) return "pose";
  const since = now - ev.at;
  if (since < 0) return "pose";
  if (ev.kind === "took") return since < PROUD_MS ? "proud" : "pose";
  if (ev.kind === "kept") return since < SHRUG_MS ? "shrug" : since < KEPT_MS ? "point" : "pose";
  return since < BACK_MS ? "back" : "pose";
}

export function gazeFor(listening: boolean, micState: "free" | "held" | "delivered", holderIsMe: boolean): Gaze {
  if (listening) return "viewer";
  if (micState === "held") return holderIsMe ? "viewer" : "away";
  return "pose";
}

// ---- pride: the belt's score shows in every pose ----------------------------------------------------------------------
export const prideOf = (score: unknown): number => clamp01(num(score) / 100);
/** Pride rounded to 20 steps, so the drawing is rebuilt at most 20 times as the score rises. */
export const prideStep = (p: number): number => Math.round(clamp01(num(p)) * 20) / 20;
export const puffOf = (p: number): number => 1 + 0.28 * clamp01(num(p));
/** Chin lift in degrees (negative is up). */
export const chinDeg = (p: number): number => 0 - 14 * clamp01(num(p));
export const chestLift = (p: number): number => 4 * clamp01(num(p));

// ---- small texts ------------------------------------------------------------------------------------------------------
/** What is engraved on the belt's plaque: at most 9 letters of the name, then the score. Tags and quotes are dropped. */
export function engraving(name: string, score: number): string {
  const s = Math.min(100, Math.max(0, Math.round(num(score))));
  const short = Array.from(String(name).replace(/[<>&"']/g, "")).slice(0, 9).join("").trim();
  return `${short} ${s}`.trim();
}

/** Which example sentence goes with the pose. */
export function exampleIndex(poseIndex: number, count: number): number {
  if (!Number.isFinite(count) || count < 1) return 0;
  const i = Math.floor(num(poseIndex));
  return ((i % count) + count) % count;
}
