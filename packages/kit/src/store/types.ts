import type { AppItem, Hop, Outcome, TokenState, Waiter, WritePlan } from "../core/types.ts";

export interface Loaded<P = unknown> {
  state: TokenState<P>;
  /** In queue order (by `seq`). */
  queue: Waiter[];
}

/**
 * Where tokens live. The kit touches storage only through this.
 * `commit` is the whole contract: every condition in the plan holds and everything is written, or nothing is.
 */
export interface BatonStore {
  load(tokenId: string): Promise<Loaded | null>;
  /** Create the token and its first hop. `exists` if the token is already there (nothing changes). */
  create(state: TokenState, genesis: Hop): Promise<"ok" | "exists">;
  /**
   * One atomic conditional write: the new state, the hop, the queue change, the app writes,
   * the idempotency record, and a pending notice for the hop. `conflict` means a condition failed and nothing was written.
   */
  commit(tokenId: string, plan: WritePlan): Promise<"ok" | "conflict">;
  getIdempotency(tokenId: string, key: string): Promise<{ requestHash: string; outcome: Outcome } | null>;
  hops(tokenId: string, opts?: { after?: number; limit?: number }): Promise<Hop[]>;
  getApp(keys: string[]): Promise<Record<string, AppItem | null>>;
  /** Hops whose arrival has not been announced yet, oldest first. */
  pendingNotices(tokenId: string): Promise<Hop[]>;
  ackNotice(tokenId: string, version: number): Promise<void>;
}
