/**
 * When the page may ask the server for the state again. Pure: the time comes in as an argument.
 * The edge host has a daily request budget (apps/edge), so the page polls slowly, only while it is seen and used.
 * A refresh right after the visitor's own action is not polling; the caller makes it and records it with `lastRefreshAt`.
 */
export const POLL_MS = 15_000;
export const IDLE_MS = 10 * 60_000;

export interface PollState {
  /** When the page last got the state, by polling or after an action of the visitor. */
  lastRefreshAt: number;
  /** When the visitor last touched the page. */
  lastInteractionAt: number;
  visible: boolean;
}

/** True when a poll may go out now. */
export function pollDue(s: PollState, now: number): boolean {
  if (!s.visible) return false;
  if (now - s.lastInteractionAt >= IDLE_MS) return false;
  return now - s.lastRefreshAt >= POLL_MS;
}
