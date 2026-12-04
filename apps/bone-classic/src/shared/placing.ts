/**
 * The placing of a tag round (requirements 22.16 to 22.19). Pure.
 *
 * The player's total is the exact sum of its REAL scores: the pose scores and the call scores of the round. The rivals' totals are
 * STAGED numbers for the show, made from the arena, the start of the round and the rival's number inside a plausible range. They are
 * never sent to the server and never stored; the page labels them ("rivals' scores are part of the show").
 */
import type { Kind } from "./kinds.ts";
import { fnv1a, stream } from "./seed.ts";

export const CALLS = 3;
/** Pose score 100 + call score 100, three times. */
export const MAX_TOTAL = CALLS * 200;
/** Rivals land between these shares of the highest total that can be reached. */
export const STAGED_FROM = 0.4;
export const STAGED_TO = 0.85;

const score = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : 0);

/** The player's total: the sum of the scores it really got. A missing or bad score is 0. At most `MAX_TOTAL`. */
export function playerTotal(poseScores: readonly unknown[], callScores: readonly unknown[]): number {
  let sum = 0;
  for (const v of poseScores.slice(0, CALLS)) sum += score(v);
  for (const v of callScores.slice(0, CALLS)) sum += score(v);
  return sum;
}

/**
 * A rival's staged total: the same for the same arguments, a whole number from 40 % to 85 % of `max`. `max` is lower (the calls
 * only) when the athlete has no pose to be scored, so the show stays fair.
 */
export function stagedTotal(arena: string, startMs: number, rivalNumber: number, max: number = MAX_TOTAL): number {
  const top = typeof max === "number" && Number.isFinite(max) && max > 0 ? max : MAX_TOTAL;
  const r = stream(fnv1a(`${arena}|staged|${Math.floor(Number.isFinite(startMs) ? startMs : 0)}|${Math.floor(Number.isFinite(rivalNumber) ? rivalNumber : 0)}`))();
  const lo = STAGED_FROM * top;
  const hi = STAGED_TO * top;
  return Math.round(lo + r * (hi - lo));
}

export interface Entry {
  name: string;
  number: number;
  kind: Kind;
  total: number;
  /** True only for the player: its numbers are real. Every rival's is staged. */
  real: boolean;
}

export type Placed = Entry & { place: number };

/**
 * The five places, highest total first. Equal totals keep a fixed order: the player first, then the rivals by entry number.
 * Places are 1 to 5, each once.
 */
export function placeFive(player: Entry, rivals: readonly Entry[]): Placed[] {
  const all: Entry[] = [{ ...player, real: true }, ...rivals.map((r) => ({ ...r, real: false }))];
  all.sort((a, b) => b.total - a.total || Number(b.real) - Number(a.real) || a.number - b.number);
  return all.map((e, i) => ({ ...e, place: i + 1 }));
}

// ---- the placing panel fits its plate, for any names and any lines (requirements 22.36) -----------------------------------------------------
/**
 * The panel of the placing has four sizes of type, from the largest (0) to the smallest (3). Every name is one line cut with an ellipsis
 * and every sentence is at most two lines (the CSS does both), so the height of the panel has an upper bound that does not depend on the
 * words. This is the page's estimate of that height, to choose the first size to try; the page then measures the real panel and goes
 * down a size while it would still overflow. Pure: no DOM.
 */
export const FIT_LAST = 3;
/** The panel at its smallest size never needs more than this, whatever the words and the width (at least 300 px wide). */
export const FIT_FLOOR_PX = 320;

/** The big line (the place and the total) is read from two or three metres: it is never smaller than this, at any size of the panel. */
export const BIG_MIN_PX = 40;

interface Size {
  title: number;
  /** The height of the big line: its type is at least `BIG_MIN_PX` at every size, and the space is taken from everything else. */
  big: number;
  row: number;
  font: number;
  line: number;
  button: number;
  gap: number;
  /** How many lines the verdict (the second sentence) may have. */
  verdict: number;
}
const SIZES: readonly Size[] = [
  { title: 22, big: 56, row: 30, font: 15, line: 19, button: 44, gap: 4, verdict: 2 },
  { title: 20, big: 48, row: 26, font: 14, line: 18, button: 44, gap: 4, verdict: 2 },
  { title: 0, big: 44, row: 22, font: 13, line: 16, button: 40, gap: 3, verdict: 2 },
  // the last resort: names and rows as small as they go, the gaps tight, the verdict down to one line
  { title: 0, big: 44, row: 19, font: 12, line: 15, button: 36, gap: 2, verdict: 1 },
];

/** The height in pixels of the big line at a size (never under `BIG_MIN_PX`). */
export const placingBigPx = (step: number): number => SIZES[Math.min(FIT_LAST, Math.max(0, Math.floor(Number.isFinite(step) ? step : 0)))]!.big;

const lines = (text: string, font: number, width: number, most: number): number => {
  if (typeof text !== "string" || text === "") return 0;
  const perLine = Math.max(8, Math.floor((width - 32) / (font * 0.55)));
  return Math.min(most, Math.max(1, Math.ceil(text.length / perLine)));
};

/**
 * The estimated height in pixels of the panel at a size, for the plate's `width` and the sentences it shows (the sum, the verdict, the
 * label about the rivals, the note about the legs: an empty one is not shown). The five rows are one line each.
 */
export function placingHeight(step: number, width: number, texts: readonly string[]): number {
  const s = SIZES[Math.min(FIT_LAST, Math.max(0, Math.floor(Number.isFinite(step) ? step : 0)))]!;
  const w = Number.isFinite(width) && width > 0 ? width : 360;
  // the panel has four sentences at most
  const shown = texts.slice(0, 4).filter((t) => typeof t === "string" && t !== "");
  let h = 16 + s.title + s.big + 5 * s.row + s.button;
  // the sentences are [the sum, the verdict, the label about the rivals, the note about the legs]; an empty one is not shown
  const all = texts.slice(0, 4);
  all.forEach((t, i) => {
    h += lines(t, s.font, w, i === 1 ? s.verdict : 2) * s.line;
  });
  const blocks = (s.title > 0 ? 1 : 0) + 3 + shown.length; // the title, the big line, the list, the buttons, and the sentences
  return h + s.gap * (blocks - 1);
}

/** The first size, from the largest, whose estimated height fits `available` pixels; the smallest when none does. */
export function fitStep(available: number, width: number, texts: readonly string[]): number {
  for (let s = 0; s < FIT_LAST; s++) if (placingHeight(s, width, texts) <= available) return s;
  return FIT_LAST;
}
