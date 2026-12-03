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
      state: "held" | "delivered";
      version: number;
      heldForMs: number;
      /** Time until the hold limit (held) or the delivery lease (delivered). 0 once it has passed. */
      leftMs: number;
      queue: string[];
    }
  | { error: "no-such-token" | "bad-input" };

export type TakeAnswer =
  | { result: "received" }
  | { result: "already-holding" }
  | { result: "queued"; position: number }
  | { error: "bad-input" | "key-reused" | "busy" };

export type PassAnswer =
  | { result: "handed"; to: string; version: number }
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
  const delivered = state.status === "delivered";
  const limit = delivered ? (state.deliveryDeadline ?? now) : state.since + MAX_HOLD_MS;
  return {
    result: "status",
    holder: state.holder,
    state: delivered ? "delivered" : "held",
    version: state.version,
    heldForMs: now - state.since,
    leftMs: Math.max(0, limit - now),
    queue: queue.map((w) => w.participant),
  };
}

const unexpected = (o: Outcome): Error => new Error(`unexpected outcome from the kit: ${JSON.stringify(o)}`);

export function createBaton(options: { now: () => number; store?: BatonStore }) {
  const store = options.store ?? memoryStore();
  const kit = createBatonKit<DeployPayload>({
    store,
    now: options.now,
    config: { policy: "directed", maxHold: MAX_HOLD_MS, deliveryLease: DELIVERY_LEASE_MS, maxRetries: MAX_RETRIES },
  });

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
      // so a take that created the token is recognized by the payload and answers `received` on every resend.
      const created = await kit.createToken({ tokenId: token, firstHolder: name, payload: { createdBy: name, createdKey: key } });
      if (created.payload.createdBy === name && created.payload.createdKey === key) return { result: "received" };

      const outcome = await kit.claim(token, { participant: name, idempotencyKey: key });
      if ("error" in outcome) {
        if (outcome.error === "IDEMPOTENCY_MISMATCH") return { error: "key-reused" };
        if (outcome.error === "CONTENDED") return { error: "busy" };
        if (outcome.error === "INVALID_INPUT") return { error: "bad-input" };
        throw unexpected(outcome);
      }
      if (outcome.result === "received") return { result: "received" };
      if (outcome.result === "already-holding") return { result: "already-holding" };
      if (outcome.result === "queued") return { result: "queued", position: outcome.position };
      throw unexpected(outcome);
    },

    async pass(token: string, from: string, to: string, key: string): Promise<PassAnswer> {
      const a = normalizeName(from);
      const b = normalizeName(to);
      if (!a || !b || !validToken(token) || !validKey(key)) return { error: "bad-input" };

      const outcome = await kit.pass(token, { from: a, to: b, idempotencyKey: key });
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
      if (outcome.result === "handed") return { result: "handed", to: b, version: outcome.hop.version };
      throw unexpected(outcome);
    },
  };
}

export type Baton = ReturnType<typeof createBaton>;
