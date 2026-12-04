/**
 * A round of the hall (requirements 23.19 to 23.24, 23.30, 25.13 to 25.19): the number call, three pose calls and the awards, on the
 * server's clock. Pure: `now` comes in as an argument, nothing is stored here, and the page and the server make the same numbers from
 * the same arguments. `start` is the start of the FIRST POSE: the number call comes before it, the awards after the third call.
 */
import { TAG_POSES } from "./angles.ts";
import { fnv1a, stream } from "./seed.ts";

export const CALLS = 3;
export const CALL_MS = 15_000;
export const ROUND_MS = CALLS * CALL_MS;
/** The number call lasts this long before the first pose (25.14): half for numbers 1 and 2, half for numbers 3, 4 and 5. */
export const INTRO_MS = 7000;
/** One place is announced every this long once the round is over, from the last place up (25.17). */
export const AWARD_STEP_MS = 2200;
/** The three scored calls of every round, in order (25.15). */
export const CALL_NAMES = ["Front double biceps", "Back double biceps", "Posedown"] as const;
/** The ids of the three calls. The first two are poses of `shared/poses.ts`; the posedown is free posing and has no id there. */
export const CALL_IDS = ["front-double-biceps", "back-double-biceps", "posedown"] as const;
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

/** The three calls of a round: always the same, in the order of a real contest (25.15). The arguments are kept so that callers do not change. */
export function roundPoses(_contest: string, _n: number): string[] {
  return [...CALL_IDS];
}

/**
 * While the number call is on, which half it is in: 0 (numbers 1 and 2) or 1 (numbers 3, 4 and 5), and the time left. `null` outside the
 * number call, which is exactly the time from `start - INTRO_MS` up to `start` (25.14). From `start` on it is the first pose's.
 */
export function introAt(start: number, now: number): { step: 0 | 1; leftMs: number } | null {
  const until = finite(start) - finite(now);
  if (until <= 0 || until > INTRO_MS) return null;
  return { step: INTRO_MS - until < INTRO_MS / 2 ? 0 : 1, leftMs: until };
}

/**
 * How many places have been announced at `now` (25.17): none while the round runs, the first when it ends, then one more every
 * `AWARD_STEP_MS`, at most `n`. The k-th announcement is the place `awardRank(k, n)`.
 */
export function awardsShown(start: number, now: number, n = 5): number {
  const places = Math.max(0, Math.floor(finite(n)));
  const since = finite(now) - finite(start) - ROUND_MS;
  if (since < 0) return 0;
  return Math.min(places, Math.floor(since / AWARD_STEP_MS) + 1);
}

/** The rank announced by the k-th announcement (1 to n): n first, 1 last. */
export const awardRank = (k: number, n = 5): number => Math.max(1, Math.floor(finite(n)) - Math.max(1, Math.floor(finite(k))) + 1);

/**
 * The pose an entrant strikes in the posedown (25.15, 25.16): one of the poses the camera can score, a function of the contest, the
 * round, the place and a step that goes up every few seconds. House entrants and athletes without a camera use it.
 */
export function freePose(contest: string, n: number, place: number, step: number): string {
  const r = stream(fnv1a(`${contest}|${Math.max(0, Math.floor(finite(n)))}|free|${Math.max(0, Math.floor(finite(place)))}|${Math.max(0, Math.floor(finite(step)))}`));
  return TAG_POSES[Math.floor(r() * TAG_POSES.length)]!;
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
