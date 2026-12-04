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
