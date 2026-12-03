/**
 * When the page may ask the server for the state again. Pure: the time comes in as an argument.
 * Every poll is a Worker request and a Durable Object request on the Free plan (100,000 a day each), so the page asks
 * every 2 seconds only while a round is live and the tab is seen, every 10 seconds when idle, and stops after 10 minutes
 * without a touch. A refresh right after the visitor's own action is not polling; the caller records it in `lastRefreshAt`.
 */
export const LIVE_POLL_MS = 2000;
export const IDLE_POLL_MS = 10_000;
export const STOP_AFTER_MS = 10 * 60_000;
/** After the visitor's own action the round counts as live for this long. */
export const ACTIVE_MS = 30_000;

export interface PollState {
  /** When the page last got the state. */
  lastRefreshAt: number;
  /** When the visitor last touched the page. */
  lastInteractionAt: number;
  visible: boolean;
  /** A round is live (see `isLive`). */
  live: boolean;
}

/** A round is live while the microphone is in use, or the visitor is in the queue, or they acted a moment ago. */
export const isLive = (view: { micState: string; position: number | null }, lastActionAt: number, now: number): boolean =>
  view.micState !== "free" || view.position !== null || now - lastActionAt < ACTIVE_MS;

/** Milliseconds until the next poll (0 = now), or `null` when the page should not poll at all. */
export function nextPollIn(s: PollState, now: number): number | null {
  if (!s.visible) return null;
  if (now - s.lastInteractionAt >= STOP_AFTER_MS) return null;
  const every = s.live ? LIVE_POLL_MS : IDLE_POLL_MS;
  return Math.max(0, s.lastRefreshAt + every - now);
}

/** The most requests one visitor makes in an hour at the live rate. */
export const MAX_REQUESTS_PER_HOUR = 3_600_000 / LIVE_POLL_MS;
