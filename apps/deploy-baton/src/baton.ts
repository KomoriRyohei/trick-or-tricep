import { createBatonKit, memoryStore, type BatonStore, type Outcome } from "@one-baton/kit";
import { normalizeName, validKey, validToken } from "./names.ts";

/** After this long in "held", the head of the queue may take the token on their next take. */
export const MAX_HOLD_MS = 30 * 60_000;
/** After this long in "delivered", whoever takes next may take a delivery that was not confirmed. */
export const DELIVERY_LEASE_MS = 10 * 60_000;
/**
 * Callers racing for one token conflict on its `rev`, and the last of N may need N-1 re-reads.
 * The kit's default is 5. This covers the 20 callers of the demo and the tests with room to spare.
 */
const MAX_RETRIES = 64;

export type StatusAnswer =
  | {
      result: "status";
      holder: string;
      /** `released`: the holder let go with nobody waiting. Still the holder on record, but any other caller who takes it receives it. */
      state: "held" | "delivered" | "released";
      version: number;
      heldForMs: number;
      /** Time until the hold limit (held) or the delivery lease (delivered). 0 once it has passed, and always 0 when released. */
      leftMs: number;
      queue: string[];
      /**
       * The fencing number: the kit's hop version, the same number as `version` (Requirement 15.1). It goes up by one when the
       * holder changes, and on nothing else. The first holder has 0.
       */
      fence: number;
    }
  | { error: "no-such-token" | "bad-input" };

export type TokenState = "held" | "delivered" | "released";

export type TakeAnswer =
  /** `fence` is given only to the caller who is the holder now, in the state "held" (Requirement 15.4). */
  | { result: "received"; fence: number }
  | { result: "already-holding"; fence: number }
  | { result: "queued"; position: number }
  /** An answer recorded earlier (`received`, `already-holding`) that is no longer true. Never has a fence. */
  | { result: "lost"; holder: string; state: TokenState }
  | { error: "bad-input" | "key-reused" | "busy" };

export type CheckAnswer =
  | { result: "current"; fence: number }
  | { result: "stale"; holder: string; state: TokenState; fence: number }
  | { error: "no-such-token" | "bad-input" };

export type PassAnswer =
  | { result: "handed"; to: string; version: number }
  | { result: "released" }
  | { error: "not-holder" | "self-pass" | "no-such-token" | "bad-input" | "key-reused" | "busy" };

/** Written once, when the token is created, and never changed. It lets a resend of the creating take get its first answer. */
interface DeployPayload {
  createdBy: string;
  createdKey: string;
}

export { normalizeName };

/** The status of an existing token. Pure: the time comes in as an argument. */
export function describe(
  state: { holder: string; status: string; version: number; since: number; deliveryDeadline: number | null },
  queue: readonly { participant: string }[],
  now: number,
): Extract<StatusAnswer, { result: "status" }> {
  const kind = stateOf(state.status);
  // A released token has nothing to expire: any other caller may take it now.
  const limit = kind === "delivered" ? (state.deliveryDeadline ?? now) : kind === "held" ? state.since + MAX_HOLD_MS : now;
  return {
    result: "status",
    holder: state.holder,
    state: kind,
    version: state.version,
    fence: state.version,
    heldForMs: now - state.since,
    leftMs: Math.max(0, limit - now),
    queue: queue.map((w) => w.participant),
  };
}

/** The kit's `released` and `delivered` are ours too. Anything else is `held`. */
function stateOf(status: string): TokenState {
  return status === "delivered" ? "delivered" : status === "released" ? "released" : "held";
}

const unexpected = (o: Outcome): Error => new Error(`unexpected outcome from the kit: ${JSON.stringify(o)}`);

export function createBaton(options: { now: () => number; store?: BatonStore }) {
  const store = options.store ?? memoryStore();
  const kit = createBatonKit<DeployPayload>({
    store,
    now: options.now,
    config: { policy: "directed", maxHold: MAX_HOLD_MS, deliveryLease: DELIVERY_LEASE_MS, maxRetries: MAX_RETRIES },
  });

  /**
   * What the kit recorded as `received` or `already-holding` is judged against the token as it is now, on the first send and on
   * every resend (facts 5 and 8 of the design). The caller gets the current fence only if they are the holder in the state "held".
   * Otherwise the answer is `lost`: an old `received` must never be taken to mean "you hold it", and a number that now belongs
   * to another holder must never be given to this caller.
   */
  async function holding(token: string, name: string, result: "received" | "already-holding"): Promise<TakeAnswer> {
    const loaded = await store.load(token);
    if (!loaded) throw new Error("the token vanished");
    const { state } = loaded;
    if (state.holder === name && state.status === "held") return { result, fence: state.version };
    return { result: "lost", holder: state.holder, state: stateOf(state.status) };
  }

  return {
    async status(token: string): Promise<StatusAnswer> {
      if (!validToken(token)) return { error: "bad-input" };
      const loaded = await store.load(token);
      if (!loaded) return { error: "no-such-token" };
      return describe(loaded.state, loaded.queue, options.now());
    },

    async take(token: string, who: string, key: string): Promise<TakeAnswer> {
      const name = normalizeName(who);
      if (!name || !validToken(token) || !validKey(key)) return { error: "bad-input" };

      // Creates the token with the taker as holder, or returns the one that is there. The kit records no key for this,
      // so a take that created the token is recognized by the payload and is `received` on every resend.
      const created = await kit.createToken({ tokenId: token, firstHolder: name, payload: { createdBy: name, createdKey: key } });
      if (created.payload.createdBy === name && created.payload.createdKey === key) return holding(token, name, "received");

      const outcome = await kit.claim(token, { participant: name, idempotencyKey: key });
      if ("error" in outcome) {
        if (outcome.error === "IDEMPOTENCY_MISMATCH") return { error: "key-reused" };
        if (outcome.error === "CONTENDED") return { error: "busy" };
        if (outcome.error === "INVALID_INPUT") return { error: "bad-input" };
        throw unexpected(outcome);
      }
      if (outcome.result === "received") return holding(token, name, "received");
      if (outcome.result === "already-holding") return holding(token, name, "already-holding");
      if (outcome.result === "queued") return { result: "queued", position: outcome.position };
      throw unexpected(outcome);
    },

    /**
     * Read-only. `current` only if `who` is the holder now, in the state "held", and `fence` is the current fence.
     * A released token is never current, even for the one who released it. Needs no key.
     */
    async check(token: string, who: string, fence: number): Promise<CheckAnswer> {
      const name = normalizeName(who);
      if (!name || !validToken(token) || !Number.isSafeInteger(fence) || fence < 0) return { error: "bad-input" };
      const loaded = await store.load(token);
      if (!loaded) return { error: "no-such-token" };
      const { state } = loaded;
      if (state.holder === name && state.status === "held" && state.version === fence) return { result: "current", fence };
      return { result: "stale", holder: state.holder, state: stateOf(state.status), fence: state.version };
    },

    /**
     * Name the next holder, or leave `to` undefined to release: the token goes to the head of the queue if someone
     * waits, and otherwise is let go, so that the next take receives it. Only the holder may do either.
     */
    async pass(token: string, from: string, to: string | undefined, key: string): Promise<PassAnswer> {
      const a = normalizeName(from);
      const b = to === undefined ? undefined : normalizeName(to);
      if (!a || b === null || !validToken(token) || !validKey(key)) return { error: "bad-input" };

      const outcome = await kit.pass(token, { from: a, idempotencyKey: key, ...(b === undefined ? {} : { to: b }) });
      if ("error" in outcome) {
        switch (outcome.error) {
          case "NOT_HOLDER": return { error: "not-holder" };
          case "SELF_PASS": return { error: "self-pass" };
          case "NO_TOKEN": return { error: "no-such-token" };
          case "IDEMPOTENCY_MISMATCH": return { error: "key-reused" };
          case "CONTENDED": return { error: "busy" };
          case "INVALID_INPUT": return { error: "bad-input" };
          default: throw unexpected(outcome);
        }
      }
      if (outcome.result === "handed") return { result: "handed", to: outcome.hop.to, version: outcome.hop.version };
      // The kit's name for "nobody to hand to, so the holder keeps it": a release.
      if (outcome.result === "waiting") return { result: "released" };
      throw unexpected(outcome);
    },
  };
}

export type Baton = ReturnType<typeof createBaton>;
