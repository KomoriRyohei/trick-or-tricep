/**
 * A round of the hall (requirements 23.19 to 23.24, 23.30): three pose calls on the server's clock. Pure: `now` comes in as an argument,
 * nothing is stored here, and the page and the server make the same numbers from the same arguments.
 */
import { TAG_POSES } from "./angles.ts";
import { POSES } from "./poses.ts";
import { fnv1a, stream } from "./seed.ts";

export const CALLS = 3;
export const CALL_MS = 15_000;
export const ROUND_MS = CALLS * CALL_MS;
/** A cheer is still accepted this long after the round (23.27). */
export const GRACE_MS = 2000;
/** Inside one call: the call is made, the athletes hold and the seats cheer, the judges react, the scores are held up. */
export const CALL_END = 1500;
export const HOLD_END = 10_000;
export const REACT_END = 11_200;

export type Phase = "call" | "hold" | "react" | "score";

export interface RoundClock {
  running: boolean;
  /** 0 to 2. After the round it is 2. */
  call: number;
  msInCall: number;
  phase: Phase;
  /** Time to the end of the round, 0 when it is over. */
  leftMs: number;
}

const finite = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) ? n : 0);

export function phaseOf(msInCall: number): Phase {
  const t = finite(msInCall);
  return t < CALL_END ? "call" : t < HOLD_END ? "hold" : t < REACT_END ? "react" : "score";
}

/** The round that began at `start`, seen at `now`. Before the start it is the first call's start. */
export function roundAt(start: number, now: number): RoundClock {
  const since = Math.max(0, finite(now) - finite(start));
  const running = since < ROUND_MS;
  const call = Math.min(CALLS - 1, Math.floor(since / CALL_MS));
  const msInCall = running ? since - call * CALL_MS : CALL_MS;
  return { running, call, msInCall, phase: phaseOf(msInCall), leftMs: Math.max(0, ROUND_MS - since) };
}

/** True while a cheer may be taken: from the start to the end of the round and the short window after it (23.27). */
export const cheerWindowOpen = (start: number, now: number): boolean => finite(now) >= finite(start) && finite(now) - finite(start) < ROUND_MS + GRACE_MS;

/** True when the scores of a call are held up (after the judges have reacted). */
export const revealed = (call: number, start: number, now: number): boolean => finite(now) - finite(start) >= call * CALL_MS + REACT_END;

/** The call a time falls in, or `null` outside the round. */
export function callAt(start: number, now: number): number | null {
  const since = finite(now) - finite(start);
  return since < 0 || since >= ROUND_MS ? null : Math.floor(since / CALL_MS);
}

/** Three different poses, a function of the contest and the round number only. */
export function roundPoses(contest: string, n: number): string[] {
  const r = stream(fnv1a(`${contest}|round|${Math.max(0, Math.floor(finite(n)))}|poses`));
  // only the four front-facing poses that the camera can score against (shared/angles.ts), three of them each round
  const ids: string[] = TAG_POSES.filter((id) => POSES.some((p) => p.id === id));
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
  }
  return ids.slice(0, CALLS);
}

/** A STAGED number from 40 to 85 for the show (23.23, 23.30): never stored, always labelled on screen. */
export function staged(seed: string): number {
  return 40 + Math.floor(stream(fnv1a(seed))() * 46);
}
/** The staged pose score of a place at a fence in one call of a round: for house entrants and for athletes without a camera. */
export const stagedPose = (contest: string, round: number, place: number, fence: number, call: number): number => staged(`${contest}|${round}|pose|${place}|${fence}|${call}`);
/** The staged total of a house entrant for the whole round (three calls' worth, plus a staged share of cheering). */
export const stagedTotal = (contest: string, round: number, place: number, fence: number): number => [0, 1, 2].reduce((sum, c) => sum + stagedPose(contest, round, place, fence, c), 0);

export interface PlacingEntry {
  place: number;
  name: string;
  house: boolean;
  /** The sum of the real pose scores of the round and of the cheers received. A house entrant has none. */
  real: number;
  /** What was staged for the show (house entrants, and athletes without a camera). Shown labelled. */
  staged: number;
  total: number;
}

/** The placing of the five by total, highest first; a tie keeps the lower place first. Every place appears once. */
export function placing(entries: readonly { place: number; name: string; house: boolean; real: number; staged: number }[]): PlacingEntry[] {
  return entries
    // Each part is capped, so that two huge inputs cannot add up to Infinity.
    .map((e) => ({ ...e, real: Math.min(1_000_000, Math.max(0, Math.floor(finite(e.real)))), staged: Math.min(1_000_000, Math.max(0, Math.floor(finite(e.staged)))) }))
    .map((e) => ({ ...e, total: e.real + e.staged }))
    .sort((a, b) => b.total - a.total || a.place - b.place);
}

export interface Marks {
  mirror: number;
  echo: number;
  old: number;
}

/**
 * What the three judges hold up for one call (23.22): the first scores only the pose (symmetry), the second is swayed by the crowd (the
 * cheering counts twice as much as the pose), the third has seen everything and takes the middle of the two. Each is 0 to 100.
 */
export function judgeMarks(pose: number, cheer: number): Marks {
  const p = Math.min(100, Math.max(0, Math.round(finite(pose))));
  const c = Math.min(100, Math.max(0, Math.round(finite(cheer))));
  return { mirror: p, echo: Math.round((p + 2 * c) / 3), old: Math.round((p + c) / 2) };
}
