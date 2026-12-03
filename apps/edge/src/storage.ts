/**
 * The little of a Durable Object's storage that this package uses. `ctx.storage` of a SQLite-backed Durable Object has this
 * shape as it is (the synchronous key-value API, `transactionSync`, and the alarm calls), so the real storage is passed in
 * directly. Tests pass an in-memory fake of the same interface (test/support/fake-storage.ts).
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

export interface AlarmStorage {
  getAlarm(): Promise<number | null>;
  setAlarm(at: number): Promise<void>;
  deleteAlarm(): Promise<void>;
}

export type ObjectStorage = TxStorage & AlarmStorage;
