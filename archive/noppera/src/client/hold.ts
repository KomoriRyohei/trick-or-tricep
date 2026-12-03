/**
 * "Held for one second": when a try may be sent by itself. Pure: the time comes in as an argument.
 * The score has to stay at or above the limit for one continuous second. A dip restarts the second.
 * It fires once. After that the state stays `fired`, so a button press and this timer can never both send.
 */
export const HOLD_MS = 1000;

export interface HoldState {
  /** When the current run at or above the limit began, or null while the score is below the limit. */
  since: number | null;
  fired: boolean;
}

export const HOLD_START: HoldState = { since: null, fired: false };

/** One new sample (`at` in milliseconds, never going back). A score that is not a number counts as below the limit. */
export function holdStep(state: HoldState, at: number, score: number, limit: number, holdMs: number = HOLD_MS): { state: HoldState; fire: boolean } {
  if (state.fired) return { state, fire: false };
  if (!(score >= limit)) return { state: HOLD_START, fire: false };
  const since = state.since ?? at;
  if (at - since >= holdMs) return { state: { since, fired: true }, fire: true };
  return { state: { since, fired: false }, fire: false };
}
