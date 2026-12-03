import { createHash } from "node:crypto";
import { decide } from "./core/decide.ts";
import { sanitizePlace } from "./core/place.ts";
import type { AppWrite, Command, Hop, KitConfig, Outcome, ParticipantId, Place, Status, TokenState } from "./core/types.ts";
import type { BatonStore } from "./store/types.ts";

export interface ArriveEvent {
  tokenId: string;
  /** With `tokenId`, the key a receiver uses to drop duplicates. */
  version: number;
  to: ParticipantId;
  toPlace: Place | null;
  hop: Hop;
}

export interface KitOptions<P = unknown> {
  store: BatonStore;
  config: KitConfig<P>;
  /** The clock. Injected so tests can drive time. */
  now?: () => number;
  /** Called after a handover is committed. At-least-once: a failing handler is retried on a later operation. */
  onArrive?: (event: ArriveEvent) => void | Promise<void>;
}

export interface Peek<P = unknown> {
  status: Status;
  version: number;
  /** Pass this as `expectVersion` when picking. */
  rev: number;
  holderPlace: Place | null;
  heldForMs: number;
  /** The caller's 1-based place in the queue, or null. */
  position: number | null;
  queueLength: number;
  isHolder: boolean;
  payload: P;
}

export interface History {
  hops: Hop[];
  totalKm: number;
  /** Handovers so far, counting the first holder. */
  holders: number;
  uniqueHolders: number;
  ageMs: number;
}

/** Stable JSON: object keys sorted, so the same request always hashes the same. */
const stable = (v: unknown): string =>
  v === null || typeof v !== "object"
    ? JSON.stringify(v) ?? "null"
    : Array.isArray(v)
      ? `[${v.map(stable).join(",")}]`
      : `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}`;

/**
 * What makes two sends "the same request". The place is left out: it is derived from the network by the API,
 * so a resend after the connection changed must still count as the same request.
 */
const requestHash = (tokenId: string, cmd: Command): string => {
  const { idempotencyKey: _key, ...rest } = cmd as Command & { place?: unknown };
  delete rest.place;
  return createHash("sha256").update(stable({ tokenId, ...rest })).digest("hex");
};

const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200;
const invalid: Outcome = { error: "INVALID_INPUT" };

/**
 * One unique token, handed from person to person.
 * Every operation is: look up the idempotency key, read, decide (pure), commit once (conditional), retry on conflict.
 */
export function createBatonKit<P = unknown>(options: KitOptions<P>) {
  const { store, config } = options;
  const now = options.now ?? Date.now;
  const maxRetries = config.maxRetries ?? 5;

  /** Announce committed hops that have not been announced yet. Stops at the first failure and leaves the rest for later. */
  async function flushNotices(tokenId: string): Promise<void> {
    for (const hop of await store.pendingNotices(tokenId)) {
      try {
        await options.onArrive?.({ tokenId, version: hop.version, to: hop.to, toPlace: hop.toPlace, hop });
      } catch {
        return;
      }
      await store.ackNotice(tokenId, hop.version);
    }
  }

  async function run(tokenId: string, cmd: Command): Promise<Outcome> {
    const hash = requestHash(tokenId, cmd);
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      // Looked up on every attempt: a conflict may mean this very request already committed.
      const seen = await store.getIdempotency(tokenId, cmd.idempotencyKey);
      if (seen) {
        if (seen.requestHash !== hash) return { error: "IDEMPOTENCY_MISMATCH" };
        // The first send may have crashed after its commit and before announcing the arrival.
        await flushNotices(tokenId);
        return seen.outcome;
      }
      const loaded = await store.load(tokenId);
      if (!loaded) return { error: "NO_TOKEN" };
      const app = cmd.kind === "pick" && cmd.appReads?.length ? await store.getApp(cmd.appReads) : {};
      const decision = decide(loaded.state as TokenState<P>, loaded.queue, cmd, now(), config, app);
      if (!decision.write) {
        // A refusal writes nothing. But if this same request committed between our lookup and our read
        // (a duplicate send racing us), the state we judged was the one it produced: answer what it recorded.
        const raced = await store.getIdempotency(tokenId, cmd.idempotencyKey);
        if (raced) return raced.requestHash === hash ? raced.outcome : { error: "IDEMPOTENCY_MISMATCH" };
        return decision.outcome;
      }
      const result = await store.commit(tokenId, {
        ...decision.write,
        idempotency: { key: cmd.idempotencyKey, requestHash: hash, outcome: decision.outcome },
      });
      if (result === "ok") {
        // Only after the commit: nothing is announced for a write that did not happen.
        await flushNotices(tokenId);
        return decision.outcome;
      }
    }
    return { error: "CONTENDED" };
  }

  return {
    /** Create the token with its first holder. If it already exists, nothing changes and the existing token is returned. */
    async createToken(input: { tokenId: string; firstHolder: ParticipantId; place?: unknown; payload: P }): Promise<TokenState<P>> {
      if (!isId(input.tokenId) || !isId(input.firstHolder)) throw new TypeError("tokenId and firstHolder must be non-empty strings");
      const at = now();
      const place = sanitizePlace(input.place);
      const state: TokenState<P> = {
        tokenId: input.tokenId,
        version: 0,
        rev: 0,
        holder: input.firstHolder,
        holderPlace: place,
        status: "held",
        since: at,
        deliveryDeadline: null,
        payload: input.payload,
        createdAt: at,
      };
      const genesis: Hop = { version: 0, from: null, to: input.firstHolder, fromPlace: null, toPlace: place, at, km: 0 };
      await store.create(state, genesis);
      return (await store.load(input.tokenId))!.state as TokenState<P>;
    },

    /** Take the token if it is free, otherwise join the queue. */
    async claim(tokenId: string, input: { participant: ParticipantId; place?: unknown; idempotencyKey: string; notBefore?: number | null }): Promise<Outcome> {
      if (!isId(input.participant) || !isId(input.idempotencyKey)) return invalid;
      if (input.notBefore != null && !Number.isFinite(input.notBefore)) return invalid;
      return run(tokenId, { kind: "claim", participant: input.participant, place: sanitizePlace(input.place), idempotencyKey: input.idempotencyKey, notBefore: input.notBefore ?? null });
    },

    /** Hand the token on: to the head of the queue, or to `to` under `policy: "directed"`. With nobody to take it, the holder keeps it (`waiting`). */
    async pass(tokenId: string, input: { from: ParticipantId; to?: ParticipantId; idempotencyKey: string }): Promise<Outcome> {
      if (!isId(input.from) || !isId(input.idempotencyKey) || (input.to !== undefined && !isId(input.to))) return invalid;
      const cmd: Command = { kind: "pass", from: input.from, idempotencyKey: input.idempotencyKey };
      if (input.to !== undefined) cmd.to = input.to;
      return run(tokenId, cmd);
    },

    /** Draw from the holder's payload. The app's rule says what was drawn and whether the token changes hands. */
    async pick(tokenId: string, input: { participant: ParticipantId; place?: unknown; index: number; expectVersion: number; idempotencyKey: string; appReads?: string[] }): Promise<Outcome> {
      if (!isId(input.participant) || !isId(input.idempotencyKey) || !Number.isInteger(input.index) || !Number.isInteger(input.expectVersion)) return invalid;
      if (input.appReads !== undefined && !(Array.isArray(input.appReads) && input.appReads.every(isId))) return invalid;
      const cmd: Command = { kind: "pick", participant: input.participant, place: sanitizePlace(input.place), index: input.index, expectVersion: input.expectVersion, idempotencyKey: input.idempotencyKey };
      if (input.appReads?.length) cmd.appReads = [...input.appReads].sort();
      return run(tokenId, cmd);
    },

    /** Replace the payload, optionally with app writes in the same transaction. Only the holder may. */
    async arrange(tokenId: string, input: { from: ParticipantId; payload: P; idempotencyKey: string; appWrites?: AppWrite[] }): Promise<Outcome> {
      if (!isId(input.from) || !isId(input.idempotencyKey)) return invalid;
      const cmd: Command = { kind: "arrange", from: input.from, payload: input.payload, idempotencyKey: input.idempotencyKey };
      if (input.appWrites?.length) cmd.appWrites = input.appWrites;
      return run(tokenId, cmd);
    },

    /** Look without changing anything. */
    async peek(tokenId: string, participant?: ParticipantId): Promise<Peek<P> | null> {
      const loaded = await store.load(tokenId);
      if (!loaded) return null;
      const { state, queue } = loaded;
      const index = participant === undefined ? -1 : queue.findIndex((w) => w.participant === participant);
      return {
        status: state.status,
        version: state.version,
        rev: state.rev,
        holderPlace: state.holderPlace,
        heldForMs: now() - state.since,
        position: index >= 0 ? index + 1 : null,
        queueLength: queue.length,
        isHolder: participant === state.holder,
        payload: state.payload as P,
      };
    },

    /** Every hop in order, with totals. */
    async history(tokenId: string, opts: { after?: number; limit?: number } = {}): Promise<History | null> {
      const loaded = await store.load(tokenId);
      if (!loaded) return null;
      const all = await store.hops(tokenId);
      const after = opts.after ?? -1;
      return {
        hops: all.filter((h) => h.version > after).slice(0, opts.limit ?? all.length),
        totalKm: all.reduce((sum, h) => sum + h.km, 0),
        holders: all.length,
        uniqueHolders: new Set(all.map((h) => h.to)).size,
        ageMs: now() - loaded.state.createdAt,
      };
    },

    /** Retry arrival notices whose handler failed earlier. Also happens after every committed operation. */
    flushNotices,
  };
}

export type BatonKit<P = unknown> = ReturnType<typeof createBatonKit<P>>;
