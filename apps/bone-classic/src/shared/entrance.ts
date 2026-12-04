/**
 * The contestant's entrance, the pose call and the small motions of the fool's act (requirements 19.9 to 19.15).
 * Pure: no DOM, no clock; time comes in as an argument. Every effect takes `reduced` and gives its still form when it is true.
 */
import { POSES, poseAt, setStartAt } from "./poses.ts";

export const ENTRANCE_MS = 3000;
export const CALL_MS = 1000;
const DARK_END = 400;
const SILHOUETTE_END = 1400;
const LIGHT_END = 2300;
export const SILHOUETTE_LEVEL = 0.2;
export const PIN_DROP = 6;

const num = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) ? n : 0);
const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/**
 * Milliseconds since the entrance that is running at server time `t`, or `null` when none is.
 * An entrance starts at the start of each set and when the page first shows the stage (`shownAt`); it lasts 3,000 ms; a skip
 * (`skippedAt`, at or after its start) ends it. The latest start under 3,000 ms ago wins.
 */
export function entranceSince(t: number, shownAt: number | null, skippedAt: number | null): number | null {
  const time = Math.max(0, num(t));
  let start: number | null = null;
  for (const s of [setStartAt(time), shownAt]) {
    if (typeof s !== "number" || !Number.isFinite(s) || s > time || time - s >= ENTRANCE_MS) continue;
    if (start === null || s > start) start = s;
  }
  if (start === null) return null;
  if (typeof skippedAt === "number" && Number.isFinite(skippedAt) && skippedAt >= start) return null;
  return time - start;
}

export type EntrancePhase = "dark" | "silhouette" | "light" | "pinned" | "rest";
export interface Entrance {
  active: boolean;
  phase: EntrancePhase;
  /** Opacity of the skeleton, 0 to 1. */
  skeleton: number;
  /** Opacity of the words "Entry number N...", 0 to 1. */
  text: number;
  /** Opacity of the card, 0 to 1. */
  card: number;
  /** Vertical offset of the card in pixels (it drops into place). */
  cardDy: number;
}

const REST: Entrance = { active: false, phase: "rest", skeleton: 1, text: 0, card: 1, cardDy: 0 };

export function entranceAt(since: number | null, reduced: boolean): Entrance {
  if (since === null || !Number.isFinite(since) || since < 0 || since >= ENTRANCE_MS) return REST;
  // still form: nothing dims, nothing fades; the words and the card are steady for the 3 seconds
  if (reduced) return { active: true, phase: "pinned", skeleton: 1, text: 1, card: 1, cardDy: 0 };
  if (since < DARK_END) return { active: true, phase: "dark", skeleton: 0, text: 0, card: 0, cardDy: -PIN_DROP };
  if (since < SILHOUETTE_END) return { active: true, phase: "silhouette", skeleton: SILHOUETTE_LEVEL, text: clamp01((since - DARK_END) / 400), card: 0, cardDy: -PIN_DROP };
  if (since < LIGHT_END) {
    const k = clamp01((since - SILHOUETTE_END) / (LIGHT_END - SILHOUETTE_END));
    return { active: true, phase: "light", skeleton: SILHOUETTE_LEVEL + (1 - SILHOUETTE_LEVEL) * (1 - (1 - k) ** 2), text: 1, card: 0, cardDy: -PIN_DROP };
  }
  const k = clamp01((since - LIGHT_END) / (ENTRANCE_MS - LIGHT_END));
  return { active: true, phase: "pinned", skeleton: 1, text: 0, card: k, cardDy: -PIN_DROP * (1 - k) };
}

// ---- the pose call -------------------------------------------------------------------------------------------------
export interface Call {
  active: boolean;
  /** "Front Double Biceps!" */
  text: string;
  scale: number;
  opacity: number;
}

/** A pose name as the head judge calls it: each word capitalised, then "!". */
export const callText = (poseName: string): string =>
  poseName
    .split(" ")
    .filter((w) => w !== "")
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(" ") + "!";

/** In the last second before the pose changes, the next pose is called. Steady text when reduced. */
export function callAt(t: number, reduced: boolean): Call {
  const { index, msLeft } = poseAt(t);
  if (msLeft > CALL_MS) return { active: false, text: "", scale: 1, opacity: 0 };
  const next = POSES[(index + 1) % POSES.length]!;
  const ramp = clamp01((CALL_MS - msLeft) / CALL_MS / 0.25);
  return { active: true, text: callText(next.name), scale: reduced ? 1 : 1.25 - 0.25 * ramp, opacity: reduced ? 1 : ramp };
}

// ---- the small motions of props and acts ---------------------------------------------------------------------------
export const DROP_MS = 1400;

/** How far down its fall drop `i` of `count` is (0 to 1), and its opacity. Reduced: a still trail. */
export function dropAt(t: number, i: number, count: number, reduced: boolean): { progress: number; opacity: number } {
  const n = Math.max(1, Math.floor(num(count)));
  const k = Math.min(n - 1, Math.max(0, Math.floor(num(i))));
  if (reduced) return { progress: (k + 1) / (n + 1), opacity: 0.7 };
  const p = (((Math.max(0, num(t)) / DROP_MS + k / n) % 1) + 1) % 1;
  return { progress: p, opacity: p < 0.1 ? p / 0.1 : p > 0.85 ? (1 - p) / 0.15 : 1 };
}

/** The towel's sway in degrees. */
export const swayAt = (t: number, reduced: boolean): number => (reduced ? 0 : 6 * Math.sin(num(t) / 700));

export const POP_AT = 1200;
export const POP_OUT = 1500;
export const TUCK_AT = 3200;
export const TUCK_END = 3600;

/** The rib that pops out in "Most muscular" and is tucked back. `sinceMs` is the time since the pose began. */
export function ribPopAt(sinceMs: number, reduced: boolean): { dx: number; dy: number; rot: number } {
  const s = num(sinceMs);
  if (reduced || s < POP_AT || s >= TUCK_END) return { dx: 0, dy: 0, rot: 0 };
  const k = s < POP_OUT ? (s - POP_AT) / (POP_OUT - POP_AT) : s < TUCK_AT ? 1 : 1 - (s - TUCK_AT) / (TUCK_END - TUCK_AT);
  return { dx: 7 * k, dy: 4 * k, rot: 12 * k };
}

export const GLINT_MS = 3400;
const GLINT_ON = 0.18;

/**
 * The glint of metal (the gold tooth, the medal, the pacemaker), as an opacity from 0.15 to 1: a short flash of about 0.6 s once
 * every 3.4 s, and the floor between. Steady (1) when reduced.
 */
export function glintAt(t: number, reduced: boolean): number {
  if (reduced) return 1;
  const phase = ((Math.max(0, num(t)) % GLINT_MS) + GLINT_MS) % GLINT_MS / GLINT_MS;
  return phase < GLINT_ON ? 0.15 + 0.85 * Math.sin((Math.PI * phase) / GLINT_ON) ** 2 : 0.15;
}

// ---- the glance at its own quirks (requirements 19.31) ----------------------------------------------------------------
export const GLANCE_AFTER_MS = 9000;
export const GLANCE_EVERY_MS = 8000;
export const GLANCE_MS = 2200;

/**
 * When the visitor has been idle for a while the skeleton glances at one of its own quirks for 2.2 s of every 8 s, each
 * window at the next quirk. Never with reduced motion. `index` is the quirk to look at (0 to count - 1).
 */
export function glanceAt(idleMs: number, count: number, reduced: boolean): { active: boolean; index: number } {
  const n = Math.floor(num(count));
  const idle = num(idleMs);
  if (reduced || n < 1 || idle < GLANCE_AFTER_MS) return { active: false, index: 0 };
  const since = idle - GLANCE_AFTER_MS;
  const window = Math.floor(since / GLANCE_EVERY_MS);
  return { active: since % GLANCE_EVERY_MS < GLANCE_MS, index: window % n };
}

// ---- the monsters' small motions (requirements 21.9, 21.10) ------------------------------------------------------------
export const TUFT_MS = 1100;
const TUFT_STAGGER_MS = 40;

/**
 * A tuft of the werewolf's fur: at every pose snap it leaves the outline (p = 0) and falls to the floor of the plate (p = 1), where
 * it stays until the next snap. `sinceMs` is the time since the pose began; tuft `i` leaves 40 ms after tuft `i - 1`. Before it leaves
 * it is hidden. With reduced motion every tuft lies settled on the floor (p = 1, fully seen).
 */
export function tuftAt(sinceMs: number, i: number, reduced: boolean): { p: number; opacity: number } {
  if (reduced) return { p: 1, opacity: 1 };
  const k = Math.max(0, Math.floor(num(i)));
  const s = num(sinceMs) - TUFT_STAGGER_MS * k;
  if (s <= 0) return { p: 0, opacity: 0 };
  const p = Math.min(1, s / TUFT_MS);
  return { p, opacity: p < 0.08 ? p / 0.08 : 1 };
}

/** How far the mummy's loose bandage ends have unwound at pose `index` of the set (0 to 7): a little more with every pose, 0.3 to 1. */
export function unwindOf(index: number): number {
  const k = Math.min(7, Math.max(0, Math.floor(num(index))));
  return 0.3 + 0.1 * k;
}
