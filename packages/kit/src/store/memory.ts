import type { AppItem, Hop, Outcome, TokenState, Waiter, WritePlan } from "../core/types.ts";
import type { BatonStore, Loaded } from "./types.ts";

interface Row {
  state: TokenState;
  queue: Waiter[];
  hops: Hop[];
  notices: Map<number, Hop>;
  idem: Map<string, { requestHash: string; outcome: Outcome }>;
}

const copy = <T>(v: T): T => structuredClone(v);

/** In-memory store for tests and local runs. `commit` checks every condition first, then applies everything. */
export function memoryStore(): BatonStore {
  const tokens = new Map<string, Row>();
  // A deleted app record stays as a tombstone so that its rev never goes back to 1.
  const app = new Map<string, AppItem & { deleted?: true }>();
  const live = (key: string) => {
    const item = app.get(key);
    return item && !item.deleted ? item : undefined;
  };
  const holds = (key: string, expectRev: number | null) => (expectRev === null ? live(key) === undefined : live(key)?.rev === expectRev);

  return {
    async load(tokenId): Promise<Loaded | null> {
      const row = tokens.get(tokenId);
      return row ? { state: copy(row.state), queue: copy(row.queue) } : null;
    },

    async create(state, genesis) {
      if (tokens.has(state.tokenId)) return "exists";
      tokens.set(state.tokenId, { state: copy(state), queue: [], hops: [copy(genesis)], notices: new Map(), idem: new Map() });
      return "ok";
    },

    async commit(tokenId, plan: WritePlan) {
      const row = tokens.get(tokenId);
      if (!row) return "conflict";
      if (plan.expectRev !== null && row.state.rev !== plan.expectRev) return "conflict";
      if (row.idem.has(plan.idempotency.key)) return "conflict";
      if (plan.appendHop && row.hops.some((h) => h.version === plan.appendHop!.version)) return "conflict";
      if (plan.dequeue && !row.queue.some((w) => w.participant === plan.dequeue!.participant)) return "conflict";
      if (plan.enqueue && row.queue.some((w) => w.participant === plan.enqueue!.participant)) return "conflict";
      for (const w of [...plan.appWrites, ...plan.appChecks]) if (!holds(w.key, w.expectRev)) return "conflict";
      // Every condition holds. From here on nothing can fail, so the write is all or nothing.
      if (plan.next) row.state = copy(plan.next);
      if (plan.appendHop) {
        row.hops.push(copy(plan.appendHop));
        row.notices.set(plan.appendHop.version, copy(plan.appendHop));
      }
      if (plan.dequeue) row.queue = row.queue.filter((w) => w.participant !== plan.dequeue!.participant);
      if (plan.enqueue) row.queue.push(copy(plan.enqueue));
      for (const w of plan.appWrites) {
        const rev = (app.get(w.key)?.rev ?? 0) + 1;
        if ("delete" in w) app.set(w.key, { rev, value: null, deleted: true });
        else app.set(w.key, { rev, value: copy(w.value) });
      }
      row.idem.set(plan.idempotency.key, copy({ requestHash: plan.idempotency.requestHash, outcome: plan.idempotency.outcome }));
      return "ok";
    },

    async getIdempotency(tokenId, key) {
      const hit = tokens.get(tokenId)?.idem.get(key);
      return hit ? copy(hit) : null;
    },

    async hops(tokenId, opts = {}) {
      const all = tokens.get(tokenId)?.hops ?? [];
      const after = opts.after ?? -1;
      return copy(all.filter((h) => h.version > after).slice(0, opts.limit ?? all.length));
    },

    async getApp(keys) {
      return Object.fromEntries(keys.map((k) => [k, live(k) ? { rev: live(k)!.rev, value: copy(live(k)!.value) } : null]));
    },

    async pendingNotices(tokenId) {
      return copy([...(tokens.get(tokenId)?.notices.values() ?? [])].sort((a, b) => a.version - b.version));
    },

    async ackNotice(tokenId, version) {
      tokens.get(tokenId)?.notices.delete(version);
    },
  };
}
