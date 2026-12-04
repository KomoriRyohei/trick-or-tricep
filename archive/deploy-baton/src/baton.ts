import { createBatonKit, memoryStore, type BatonStore, type Outcome } from "@one-baton/kit";
import { normalizeName, validKey, validToken } from "./names.ts";

/** After this long in "held" the hold is expired: its holder no longer holds the right (Requirement 17). A setting: `holdMs`. */
export const DEFAULT_HOLD_MS = 10 * 60_000;
/** The smallest hold time that can be set. */
export const MIN_HOLD_MS = 1000;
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
      /** True only for a held token whose hold time has passed: its holder no longer holds the right. */
      expired: boolean;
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
  | { result: "lost"; holder: string; state: TokenState; expired?: true }
  | { error: "bad-input" | "key-reused" | "busy" };

export type CheckAnswer =
  | { result: "current"; fence: number }
  | { result: "stale"; holder: string; state: TokenState; fence: number; expired?: true }
  | { error: "no-such-token" | "bad-input" };

export type PassAnswer =
  | { result: "handed"; to: string; version: number }
  | { result: "released" }
  | { error: "not-holder" | "self-pass" | "no-such-token" | "bad-input" | "key-reused" | "busy" };

/** What `expire` did. `none`: nothing to do (the hold has not run out, or the token is not held). */
export type ExpireAnswer =
  | { result: "none" }
  | { result: "handed"; to: string; version: number }
  | { result: "released" }
  | { error: "bad-input" | "no-such-token" | "busy" };

/** Written once, when the token is created, and never changed. It lets a resend of the creating take get its first answer. */
interface DeployPayload {
  createdBy: string;
  createdKey: string;
}

export { normalizeName };

/**
 * The hold time from an environment (`BATON_HOLD_MS`): `undefined` when it is not set (the default), else a whole number of
 * milliseconds, at least 1000. Anything else throws a RangeError whose message is for the person who starts the server.
 */
export function readHoldMs(env: Record<string, string | undefined>): number | undefined {
  const raw = env.BATON_HOLD_MS;
  if (raw === undefined) return undefined;
  const n = /^\d{1,15}$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isSafeInteger(n) || n < MIN_HOLD_MS) {
    throw new RangeError(`BATON_HOLD_MS must be a whole number of milliseconds, at least ${MIN_HOLD_MS}, got "${raw}"`);
  }
  return n;
}

/** The kit's own test for an expired hold (`decide`, claim): "held" and the hold time or more since the holder became the holder. */
export const isExpired = (state: { status: string; since: number }, now: number, holdMs: number): boolean =>
  stateOf(state.status) === "held" && now - state.since >= holdMs;

/** The status of an existing token. Pure: the time comes in as an argument. */
export function describe(
  state: { holder: string; status: string; version: number; since: number; deliveryDeadline: number | null },
  queue: readonly { participant: string }[],
  now: number,
  holdMs: number = DEFAULT_HOLD_MS,
): Extract<StatusAnswer, { result: "status" }> {
  const kind = stateOf(state.status);
  // A released token has nothing to expire: any other caller may take it now.
  const limit = kind === "delivered" ? (state.deliveryDeadline ?? now) : kind === "held" ? state.since + holdMs : now;
  return {
    expired: isExpired(state, now, holdMs),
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

export function createBaton(options: { now: () => number; store?: BatonStore; holdMs?: number; deliveryLeaseMs?: number }) {
  const holdMs = options.holdMs ?? DEFAULT_HOLD_MS;
  if (!Number.isSafeInteger(holdMs) || holdMs < MIN_HOLD_MS) {
    throw new RangeError(`holdMs must be a whole number of milliseconds, at least ${MIN_HOLD_MS}, got ${String(holdMs)}`);
  }
  // The delivery lease is 10 minutes unless a host sets it (the demo target uses its short hold time, so that its board does not show 10 minutes).
  const deliveryLease = options.deliveryLeaseMs ?? DELIVERY_LEASE_MS;
  if (!Number.isSafeInteger(deliveryLease) || deliveryLease < MIN_HOLD_MS) {
    throw new RangeError(`deliveryLeaseMs must be a whole number of milliseconds, at least ${MIN_HOLD_MS}, got ${String(deliveryLease)}`);
  }
  const store = options.store ?? memoryStore();
  const kit = createBatonKit<DeployPayload>({
    store,
    now: options.now,
    config: { policy: "directed", maxHold: holdMs, deliveryLease, maxRetries: MAX_RETRIES },
  });

  /** `{ expired: true }` when the hold of this state has expired, else nothing, so that other answers keep their shape. */
  const expiredMark = (state: { status: string; since: number }): { expired?: true } => (isExpired(state, options.now(), holdMs) ? { expired: true } : {});

  /**
   * Nobody is queued and the hold has expired: the kit would queue a newcomer first (it takes an expired hold only for the
   * head of the queue). So the kit is asked to release the expired hold, which it does as one commit with the holder on record
   * unchanged (a pass without `to` and an empty queue), and the claim that follows receives it. Not done for a resend (a key
   * the kit has recorded), so that a resend changes nothing. The answer of the release is not needed: the claim decides.
   */
  async function releaseExpired(token: string, name: string, key: string): Promise<void> {
    const loaded = await store.load(token);
    if (!loaded) return;
    const { state, queue } = loaded;
    if (queue.length > 0 || state.holder === name || !isExpired(state, options.now(), holdMs)) return;
    if (await store.getIdempotency(token, key)) return;
    // `~` is not allowed in a key a caller can send, so this key cannot clash with theirs.
    await kit.pass(token, { from: state.holder, idempotencyKey: `~expire:${state.version}` });
  }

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
    const expired = isExpired(state, options.now(), holdMs);
    if (state.holder === name && state.status === "held" && !expired) return { result, fence: state.version };
    return { result: "lost", holder: state.holder, state: stateOf(state.status), ...expiredMark(state) };
  }

  return {
    async status(token: string): Promise<StatusAnswer> {
      if (!validToken(token)) return { error: "bad-input" };
      const loaded = await store.load(token);
      if (!loaded) return { error: "no-such-token" };
      return describe(loaded.state, loaded.queue, options.now(), holdMs);
    },

    async take(token: string, who: string, key: string): Promise<TakeAnswer> {
      const name = normalizeName(who);
      if (!name || !validToken(token) || !validKey(key)) return { error: "bad-input" };

      // Creates the token with the taker as holder, or returns the one that is there. The kit records no key for this,
      // so a take that created the token is recognized by the payload and is `received` on every resend.
      const created = await kit.createToken({ tokenId: token, firstHolder: name, payload: { createdBy: name, createdKey: key } });
      if (created.payload.createdBy === name && created.payload.createdKey === key) return holding(token, name, "received");

      await releaseExpired(token, name, key);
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
      const expired = isExpired(state, options.now(), holdMs);
      if (state.holder === name && state.status === "held" && !expired && state.version === fence) return { result: "current", fence };
      return { result: "stale", holder: state.holder, state: stateOf(state.status), fence: state.version, ...expiredMark(state) };
    },

    /**
     * Name the next holder, or leave `to` undefined to release: the token goes to the head of the queue if someone
     * waits, and otherwise is let go, so that the next take receives it. Only the holder may do either.
     */
    async pass(token: string, from: string, to: string | undefined, key: string): Promise<PassAnswer> {
      const a = normalizeName(from);
      const b = to === undefined ? undefined : normalizeName(to);
      if (!a || b === null || !validToken(token) || !validKey(key)) return { error: "bad-input" };

      // An expired hold is no hold: its holder may not pass or release it (Requirement 17.2). Not for a key the kit has
      // recorded: a resend of a pass that was accepted gets its first answer. Nothing is written.
      const loaded = await store.load(token);
      if (loaded && loaded.state.holder === a && isExpired(loaded.state, options.now(), holdMs) && !(await store.getIdempotency(token, key))) {
        return { error: "not-holder" };
      }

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

    /**
     * For a host that has a timer for the end of a hold (a Durable Object alarm). If the hold has run out, it does at once what
     * the next `take` would otherwise do: the right goes to the head of the queue (state `delivered`, so the queued caller's
     * next `take` is `received` with this same fence), or, with nobody queued, it is released. Both are one `pass` of the kit
     * by the holder on record, so the invariants are the kit's own: one holder, one hop per change, a new fence only for a new
     * holder. The key is `~alarm:<version>` (`~` cannot be in a caller's key), so a second call for the same hold changes nothing.
     * Nothing here runs unless a host calls it: the Node server does not, and expiry stays lazy there.
     */
    async expire(token: string): Promise<ExpireAnswer> {
      if (!validToken(token)) return { error: "bad-input" };
      const loaded = await store.load(token);
      if (!loaded) return { error: "no-such-token" };
      const { state } = loaded;
      if (!isExpired(state, options.now(), holdMs)) return { result: "none" };
      const outcome = await kit.pass(token, { from: state.holder, idempotencyKey: `~alarm:${state.version}` });
      if ("error" in outcome) {
        // The holder on record is no longer the holder: someone else's write got there first, and there is nothing left to do.
        if (outcome.error === "NOT_HOLDER") return { result: "none" };
        if (outcome.error === "CONTENDED") return { error: "busy" };
        throw unexpected(outcome);
      }
      if (outcome.result === "handed") return { result: "handed", to: outcome.hop.to, version: outcome.hop.version };
      if (outcome.result === "waiting") return { result: "released" };
      throw unexpected(outcome);
    },
  };
}

export type Baton = ReturnType<typeof createBaton>;
