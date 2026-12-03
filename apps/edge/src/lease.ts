/**
 * When a Durable Object's alarm should ring for a Deploy Baton token, and what it does when it does. Pure: no clock, no storage.
 * The alarm only brings forward what the next `take` would decide anyway (the kit judges expiry at a claim, never by a timer),
 * so a lost or late alarm costs nothing but the wait.
 */

/** The state fields these functions read. */
export interface LeaseState {
  status: string;
  since: number;
}

/**
 * The time of the alarm for a token in this state: the end of the hold while someone holds it (`held`), else none.
 * A `delivered` right has its own lease, and a `released` right has nothing to expire; both stay lazy.
 */
export function alarmAt(state: LeaseState | null, holdMs: number): number | null {
  return state && state.status === "held" ? state.since + holdMs : null;
}

export type AlarmPlan =
  /** Nothing to expire. */
  | { kind: "none" }
  /** The alarm rang before the end of the hold (the state moved on since it was set): ring again then. */
  | { kind: "later"; at: number }
  /** The hold has run out: call `baton.expire`. */
  | { kind: "expire" };

export function planAlarm(state: LeaseState | null, now: number, holdMs: number): AlarmPlan {
  const at = alarmAt(state, holdMs);
  if (at === null) return { kind: "none" };
  return now >= at ? { kind: "expire" } : { kind: "later", at };
}
