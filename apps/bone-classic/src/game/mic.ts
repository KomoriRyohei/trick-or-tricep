import { createBatonKit, type BatonStore, type Outcome } from "@one-baton/kit";

/**
 * The one microphone of an arena: a kit baton with `policy: "queue"`, a hold limit of 5 seconds (the lease) and a delivery
 * lease of 8 seconds. The fence is the kit's hop version: it goes up by one when the holder changes, and on nothing else.
 *
 * A "seat" is the participant. The page makes a new seat for every press cycle, so a person who has just spoken (and is still
 * the holder on record after a release, as the kit promises) takes the microphone again like anyone else.
 */
export const MIC = "mic";
export const HOLD_MS = 5000;
export const DELIVERY_MS = 8000;
const HOUSE = "house";
const MAX_RETRIES = 64;

export type MicState = "free" | "held" | "delivered";

export interface MicView {
  state: MicState;
  /** The participant on record. */
  holder: string;
  fence: number;
  /** Time left in the hold (held) or in the delivery lease (delivered). 0 when free or over. */
  leftMs: number;
  /** True for a held microphone whose hold time has passed. */
  expired: boolean;
  /** Seats in the queue, in order. */
  queue: string[];
}

export type TakeAnswer =
  | { result: "received"; fence: number; leftMs: number }
  | { result: "already-holding"; fence: number; leftMs: number }
  | { result: "queued"; position: number }
  /** What the kit recorded is no longer true: this seat does not hold the microphone. */
  | { result: "lost"; holder: string; fence: number }
  | { error: "bad-input" | "key-reused" | "busy" };

export type CheckAnswer = { current: true; fence: number; leftMs: number } | { current: false; fence: number };

export type PassAnswer = { result: "handed"; to: string; fence: number } | { result: "released" } | { result: "none" } | { error: "not-holder" | "busy" | "bad-input" };

const unexpected = (o: Outcome): Error => new Error(`unexpected outcome from the kit: ${JSON.stringify(o)}`);

/** The kit's state fields that matter here. */
interface Raw {
  holder: string;
  status: string;
  version: number;
  since: number;
  deliveryDeadline: number | null;
}

/** Pure: the microphone as seen at `now`. */
export function describeMic(state: Raw, queue: readonly { participant: string }[], now: number): MicView {
  const held = state.status === "held";
  const delivered = state.status === "delivered";
  const limit = delivered ? (state.deliveryDeadline ?? now) : held ? state.since + HOLD_MS : now;
  return {
    state: held || delivered ? (held ? "held" : "delivered") : "free",
    holder: state.holder,
    fence: state.version,
    leftMs: Math.max(0, limit - now),
    expired: held && now - state.since >= HOLD_MS,
    queue: queue.map((w) => w.participant),
  };
}

/** Pure: when the alarm should ring for this state, or `null`. Held: the end of the hold. Delivered: the end of the lease. */
export function micAlarmAt(state: Raw | null): number | null {
  if (!state) return null;
  if (state.status === "held") return state.since + HOLD_MS;
  if (state.status === "delivered") return state.deliveryDeadline;
  return null;
}

export function createMic(options: { store: BatonStore; now: () => number }) {
  const { store, now } = options;
  const kit = createBatonKit<Record<string, never>>({ store, now, config: { policy: "queue", maxHold: HOLD_MS, deliveryLease: DELIVERY_MS, maxRetries: MAX_RETRIES } });

  async function ensure(): Promise<void> {
    const state = await kit.createToken({ tokenId: MIC, firstHolder: HOUSE, payload: {} });
    // The token is born held by the house. Let go at once, so the first press receives it. A repeat changes nothing.
    if (state.version === 0 && state.holder === HOUSE && state.status === "held") await kit.pass(MIC, { from: HOUSE, idempotencyKey: "~init" });
  }

  async function raw(): Promise<{ state: Raw; queue: { participant: string }[] }> {
    const loaded = await store.load(MIC);
    if (!loaded) throw new Error("the microphone does not exist yet");
    return { state: loaded.state, queue: loaded.queue };
  }

  const isHolding = (state: Raw, seat: string): boolean => state.holder === seat && state.status === "held" && now() - state.since < HOLD_MS;

  /** What the kit recorded as `received` or `already-holding` is judged against the microphone as it is now. */
  async function holding(seat: string, result: "received" | "already-holding"): Promise<TakeAnswer> {
    const { state } = await raw();
    if (isHolding(state, seat)) return { result, fence: state.version, leftMs: Math.max(0, state.since + HOLD_MS - now()) };
    return { result: "lost", holder: state.holder, fence: state.version };
  }

  async function pass(from: string, key: string): Promise<PassAnswer> {
    const out = await kit.pass(MIC, { from, idempotencyKey: key });
    if ("error" in out) {
      if (out.error === "NOT_HOLDER") return { error: "not-holder" };
      if (out.error === "CONTENDED") return { error: "busy" };
      if (out.error === "INVALID_INPUT") return { error: "bad-input" };
      throw unexpected(out);
    }
    if (out.result === "handed") return { result: "handed", to: out.hop.to, fence: out.hop.version };
    if (out.result === "waiting") return { result: "released" };
    throw unexpected(out);
  }

  return {
    ensure,

    async view(): Promise<MicView> {
      const { state, queue } = await raw();
      return describeMic(state, queue, now());
    },

    async alarmAt(): Promise<number | null> {
      return micAlarmAt((await raw()).state);
    },

    /**
     * The hold (or the delivery lease) has run out: the right goes to the head of the queue as `delivered`, or is released.
     * One `pass` by the holder on record, so the kit's own rules hold: one holder, one hop per change. The key names the
     * version and the state, so a second call for the same hold changes nothing. Called by the alarm and, lazily, by every request.
     */
    async expire(): Promise<PassAnswer> {
      const { state } = await raw();
      const due = (state.status === "held" && now() - state.since >= HOLD_MS) || (state.status === "delivered" && state.deliveryDeadline !== null && now() >= state.deliveryDeadline);
      if (!due) return { result: "none" };
      const key = `~alarm:${state.version}:${state.status}`;
      if (await store.getIdempotency(MIC, key)) return { result: "none" };
      const done = await pass(state.holder, key);
      if ("error" in done && done.error === "not-holder") return { result: "none" };
      return done;
    },

    /** Take the microphone if it is free, otherwise join the queue. */
    async take(seat: string, key: string): Promise<TakeAnswer> {
      const out = await kit.claim(MIC, { participant: seat, idempotencyKey: key });
      if ("error" in out) {
        if (out.error === "IDEMPOTENCY_MISMATCH") return { error: "key-reused" };
        if (out.error === "CONTENDED") return { error: "busy" };
        if (out.error === "INVALID_INPUT") return { error: "bad-input" };
        throw unexpected(out);
      }
      if (out.result === "received") return holding(seat, "received");
      if (out.result === "already-holding") return holding(seat, "already-holding");
      if (out.result === "queued") return { result: "queued", position: out.position };
      throw unexpected(out);
    },

    /** Read-only. Current only for the holder of a `held` microphone, inside its 5 seconds, with the current fence. */
    async check(seat: string, fence: number): Promise<CheckAnswer> {
      const { state } = await raw();
      if (isHolding(state, seat) && state.version === fence) return { current: true, fence, leftMs: Math.max(0, state.since + HOLD_MS - now()) };
      return { current: false, fence: state.version };
    },

    /** The holder lets go: the microphone goes to the head of the queue, or is released with the holder still on record. */
    release(seat: string, key: string): Promise<PassAnswer> {
      return pass(seat, key);
    },

    /** Where a seat stands: its place in the queue (1-based) or null. */
    async position(seat: string): Promise<number | null> {
      const { queue } = await raw();
      const i = queue.findIndex((w) => w.participant === seat);
      return i < 0 ? null : i + 1;
    },

    async seen(key: string): Promise<boolean> {
      return (await store.getIdempotency(MIC, key)) !== null;
    },
  };
}

export type Mic = ReturnType<typeof createMic>;
