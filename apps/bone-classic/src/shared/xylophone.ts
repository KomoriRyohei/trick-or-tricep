/**
 * The rib xylophone (requirements 18.9). Pure: a score becomes a list of steps, each one a bar (a pair of ribs, or the
 * collarbone) and a note. Bite lights the low ribs, then form, fit, and volume reaches the collarbone.
 */
import { MAX, type Parts } from "./score.ts";

export const RIB_PAIRS = 10;
/** Ten rib pairs from the bottom (bar 0) up, then the collarbone (bar 10). */
export const BARS = RIB_PAIRS + 1;
export const COLLAR_BAR = RIB_PAIRS;
export const STEP_MS = 110;
/** The secret (tap the skull three times): the jaw clacks out the first notes of the xylophone. Not scored, not announced. */
export const SECRET_BARS = [0, 1, 2, 3] as const;
export type PartName = keyof Parts;
export const ORDER: readonly PartName[] = ["bite", "form", "fit", "volume"];
export const GROUP: Record<PartName, { from: number; size: number }> = {
  bite: { from: 0, size: 5 },
  form: { from: 5, size: 2 },
  fit: { from: 7, size: 2 },
  volume: { from: 9, size: 2 },
};

export interface Step {
  bar: number;
  part: PartName;
  /** Hertz. */
  freq: number;
}

const PENTATONIC = [0, 2, 4, 7, 9] as const;
const BASE_HZ = 220;

/** How many bars of the group a part value lights: none for 0, all for the maximum, never more than the group has. */
export function litCount(part: PartName, value: unknown): number {
  const v = typeof value === "number" && Number.isFinite(value) ? Math.min(MAX[part], Math.max(0, Math.round(value))) : 0;
  return Math.min(GROUP[part].size, Math.ceil((v * GROUP[part].size) / MAX[part]));
}

/** Semitones the whole climb is lifted by a total score: 0 at 0, an octave at 100. */
export function lift(total: unknown): number {
  const t = typeof total === "number" && Number.isFinite(total) ? Math.min(100, Math.max(0, total)) : 0;
  return Math.round((t / 100) * 12);
}

export function freqOf(bar: number, liftSemitones: number): number {
  const b = Math.min(BARS - 1, Math.max(0, Math.floor(bar)));
  const semis = 12 * Math.floor(b / 5) + PENTATONIC[b % 5]! + liftSemitones;
  return BASE_HZ * 2 ** (semis / 12);
}

export function stepsFor(parts: Parts, total: number): Step[] {
  const up = lift(total);
  const steps: Step[] = [];
  for (const part of ORDER) {
    const n = litCount(part, parts[part]);
    for (let i = 0; i < n; i++) {
      const bar = GROUP[part].from + i;
      steps.push({ bar, part, freq: freqOf(bar, up) });
    }
  }
  return steps;
}

/** How many steps are lit `sinceMs` after the score came. Reduced motion lights them all at once. */
export function litSteps(count: number, sinceMs: number, reduced: boolean): number {
  if (!Number.isFinite(sinceMs) || sinceMs < 0 || count <= 0) return 0;
  return reduced ? count : Math.min(count, Math.floor(sinceMs / STEP_MS) + 1);
}
