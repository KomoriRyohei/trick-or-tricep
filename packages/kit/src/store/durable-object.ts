import type { AppItem, Hop, Outcome, TokenState, Waiter, WritePlan } from "../core/types.ts";
import type { BatonStore, Loaded } from "./types.ts";

/**
 * The little of a Durable Object's storage that this store uses. `ctx.storage` of a SQLite-backed Durable Object has this
 * shape as it is (the synchronous key-value API and `transactionSync`), so the real storage is passed in directly. Tests pass
 * an in-memory fake of the same interface (test/support/fake-storage.ts).
 */
export interface SyncKv {
  get<T = unknown>(key: string): T | undefined;
  put(key: string, value: unknown): void;
  delete(key: string): boolean;
  /** Keys in ascending order. */
  list<T = unknown>(options?: { prefix?: string; limit?: number }): Iterable<[string, T]>;
}

export interface TxStorage {
  kv: SyncKv;
  /**
   * Run `fn` as one transaction: everything it writes lands together, or (if it throws) nothing does.
   * `fn` must be synchronous.
   */
  transactionSync<T>(fn: () => T): T;
}

/*
 * Keys in one object's key-value storage. Every part that comes from outside is percent-encoded, so ':' only ever separates
 * parts and a prefix listing for one token never reaches the keys of another token whose id begins the same way.
 *
 *   s:<token>                 TokenState
 *   h:<token>:<version, 10>   Hop                     append-only
 *   w:<token>:<seq, 12>       Waiter                  the queue, in order
 *   n:<token>:<version, 10>   Hop                     arrival not announced yet
 *   i:<token>:<key>           { requestHash, outcome }
 *   a:<app key>               { rev, value, deleted? } a deleted record stays as a tombstone so its rev never goes back
 */
const pad = (n: number, width: number) => String(n).padStart(width, "0");
const enc = encodeURIComponent;
const sKey = (t: string) => `s:${enc(t)}`;
const hKey = (t: string, v: number) => `h:${enc(t)}:${pad(v, 10)}`;
const hPrefix = (t: string) => `h:${enc(t)}:`;
const wKey = (t: string, seq: number) => `w:${enc(t)}:${pad(seq, 12)}`;
const wPrefix = (t: string) => `w:${enc(t)}:`;
const nKey = (t: string, v: number) => `n:${enc(t)}:${pad(v, 10)}`;
const nPrefix = (t: string) => `n:${enc(t)}:`;
const iKey = (t: string, key: string) => `i:${enc(t)}:${enc(key)}`;
const aKey = (key: string) => `a:${enc(key)}`;

type AppRow = AppItem & { deleted?: true };
type IdemRow = { requestHash: string; outcome: Outcome };

/** The token this object holds, found from its state key (an object holds one token; this reads it back after a restart). */
export function firstToken(storage: TxStorage): string | null {
  for (const [key] of storage.kv.list({ prefix: "s:", limit: 1 })) return decodeURIComponent(key.slice(2));
  return null;
}

/**
 * `BatonStore` over one Durable Object's storage. `commit` is one `transactionSync`: every condition is read first and then
 * everything is written, inside one transaction, so it is all or nothing. A Durable Object also runs one event at a time,
 * so two commits cannot interleave; the `rev` condition stays as the kit's own second line of defence.
 */
export function doStore(storage: TxStorage): BatonStore {
  const { kv } = storage;
  const list = <T>(prefix: string): [string, T][] => [...kv.list<T>({ prefix })];
  const live = (key: string): AppRow | undefined => {
    const row = kv.get<AppRow>(aKey(key));
    return row && !row.deleted ? row : undefined;
  };
  const holds = (key: string, expectRev: number | null) => (expectRev === null ? live(key) === undefined : live(key)?.rev === expectRev);
  const queue = (t: string): Waiter[] => list<Waiter>(wPrefix(t)).map(([, w]) => w);

  return {
    async load(tokenId): Promise<Loaded | null> {
      const state = kv.get<TokenState>(sKey(tokenId));
      return state ? { state, queue: queue(tokenId) } : null;
    },

    async create(state, genesis) {
      return storage.transactionSync(() => {
        if (kv.get(sKey(state.tokenId)) !== undefined) return "exists" as const;
        kv.put(sKey(state.tokenId), state);
        kv.put(hKey(state.tokenId, genesis.version), genesis);
        return "ok" as const;
      });
    },

    async commit(tokenId, plan: WritePlan) {
      return storage.transactionSync(() => {
        const state = kv.get<TokenState>(sKey(tokenId));
        if (!state) return "conflict" as const;
        if (plan.expectRev !== null && state.rev !== plan.expectRev) return "conflict" as const;
        if (kv.get(iKey(tokenId, plan.idempotency.key)) !== undefined) return "conflict" as const;
        if (plan.appendHop && kv.get(hKey(tokenId, plan.appendHop.version)) !== undefined) return "conflict" as const;
        const waiting = plan.dequeue || plan.enqueue ? queue(tokenId) : [];
        if (plan.dequeue && !waiting.some((w) => w.participant === plan.dequeue!.participant)) return "conflict" as const;
        if (plan.enqueue && waiting.some((w) => w.participant === plan.enqueue!.participant)) return "conflict" as const;
        for (const w of [...plan.appWrites, ...plan.appChecks]) if (!holds(w.key, w.expectRev)) return "conflict" as const;

        // Every condition holds. Everything below is one transaction.
        if (plan.next) kv.put(sKey(tokenId), plan.next);
        if (plan.appendHop) {
          kv.put(hKey(tokenId, plan.appendHop.version), plan.appendHop);
          kv.put(nKey(tokenId, plan.appendHop.version), plan.appendHop);
        }
        if (plan.dequeue) {
          const at = waiting.find((w) => w.participant === plan.dequeue!.participant)!;
          kv.delete(wKey(tokenId, at.seq));
        }
        if (plan.enqueue) kv.put(wKey(tokenId, plan.enqueue.seq), plan.enqueue);
        for (const w of plan.appWrites) {
          const rev = (kv.get<AppRow>(aKey(w.key))?.rev ?? 0) + 1;
          kv.put(aKey(w.key), "delete" in w ? { rev, value: null, deleted: true } : { rev, value: w.value });
        }
        kv.put(iKey(tokenId, plan.idempotency.key), { requestHash: plan.idempotency.requestHash, outcome: plan.idempotency.outcome } satisfies IdemRow);
        return "ok" as const;
      });
    },

    async getIdempotency(tokenId, key) {
      return kv.get<IdemRow>(iKey(tokenId, key)) ?? null;
    },

    async hops(tokenId, opts = {}) {
      const after = opts.after ?? -1;
      const all = list<Hop>(hPrefix(tokenId)).map(([, h]) => h).filter((h) => h.version > after);
      return opts.limit === undefined ? all : all.slice(0, opts.limit);
    },

    async getApp(keys) {
      return Object.fromEntries(keys.map((k) => [k, live(k) ? { rev: live(k)!.rev, value: live(k)!.value } : null]));
    },

    async pendingNotices(tokenId) {
      return list<Hop>(nPrefix(tokenId)).map(([, h]) => h);
    },

    async ackNotice(tokenId, version) {
      kv.delete(nKey(tokenId, version));
    },
  };
}
