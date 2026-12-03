/**
 * The demo target `demo:loop` (requirement 18): three simulated callers take, queue, pass, release and sometimes let a hold
 * run out, using the real baton. `planStep` is the whole decision and is pure: no clock, no I/O. `performLoopStep` does one
 * step on a baton. What drives the steps (a Durable Object's alarm) is in `apps/edge`.
 */
import type { Baton } from "./baton.ts";
import { DEMO_CALLERS, DEMO_TOKEN } from "./board.ts";

/** The hold time of the demo target. Short, so that the board shows an expiry now and then. */
export const DEMO_HOLD_MS = 20_000;
/** No step comes sooner than this after the one before: it bounds the cost on the free plan. */
export const MIN_STEP_MS = 6_000;
/** After a pass or a release. */
const PASS_MS = 7_000;
/** After the hold has run out: a little later than its end, so the board shows it for a moment. */
const EXPIRY_GRACE_MS = 1_500;

/** What `planStep` needs of the status. The same fields as the status answer. */
export interface LoopView {
  holder: string;
  state: "held" | "delivered" | "released";
  expired: boolean;
  leftMs: number;
  queue: readonly string[];
}

export type LoopAction =
  | { kind: "take"; as: string }
  /** A pass without `to` is a release: the right goes to the head of the queue, or is let go. */
  | { kind: "pass"; as: string; to?: string }
  /** Do nothing, so that the hold runs out. */
  | { kind: "wait" };

export interface LoopPlan {
  action: LoopAction;
  /** How long to wait before the next step. */
  delayMs: number;
}

const caller = (i: number): string => DEMO_CALLERS[((i % DEMO_CALLERS.length) + DEMO_CALLERS.length) % DEMO_CALLERS.length]!;
const take = (as: string, delayMs: number = MIN_STEP_MS): LoopPlan => ({ action: { kind: "take", as }, delayMs });

/**
 * The next step, from what the status says and the step counter `n`. Always one of the three callers, never the holder taking
 * its own token. In order: no token yet; a delivered token (its named holder takes it); a released token; an expired hold (the
 * head of the queue takes it, or with nobody queued any other caller); a live hold with room in the queue (someone not in line
 * takes and is queued); otherwise the holder acts: `n mod 5` is 4 to let the hold run out, 0 and 2 to pass by name to the head
 * of the queue, 1 and 3 to release.
 */
export function planStep(view: LoopView | null, n: number): LoopPlan {
  if (view === null) return take(caller(n));
  const { holder } = view;
  const others = DEMO_CALLERS.filter((c) => c !== holder);
  const outside = others.filter((c) => !view.queue.includes(c));

  if (view.state === "delivered") return take(holder);
  if (view.state === "released") return take(outside[0] ?? others[0] ?? caller(n));
  if (view.expired) return take(view.queue[0] ?? outside[0] ?? others[0] ?? caller(n));
  if (view.queue.length < 2 && outside.length > 0) return take(outside[((n % outside.length) + outside.length) % outside.length]!);

  const m = ((n % 5) + 5) % 5;
  if (m === 4) return { action: { kind: "wait" }, delayMs: Math.max(MIN_STEP_MS, view.leftMs + EXPIRY_GRACE_MS) };
  const head = view.queue[0];
  if (head !== undefined && m % 2 === 0) return { action: { kind: "pass", as: holder, to: head }, delayMs: PASS_MS };
  return { action: { kind: "pass", as: holder }, delayMs: PASS_MS };
}

/**
 * One step on `baton`: read the status, plan, do it with the key `loop:<n>`. An answer that is an error (a key reused after a
 * retry, a busy) is not looked at: the next step reads the status again. Returns the plan, for the wait before the next step.
 */
export async function performLoopStep(baton: Baton, n: number): Promise<LoopPlan> {
  const status = await baton.status(DEMO_TOKEN);
  const view: LoopView | null =
    "result" in status ? { holder: status.holder, state: status.state, expired: status.expired, leftMs: status.leftMs, queue: status.queue } : null;
  const plan = planStep(view, n);
  const key = `loop:${n}`;
  const { action } = plan;
  if (action.kind === "take") await baton.take(DEMO_TOKEN, action.as, key);
  else if (action.kind === "pass") await baton.pass(DEMO_TOKEN, action.as, action.to, key);
  return plan;
}
