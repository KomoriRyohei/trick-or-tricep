import type { TxStorage } from "@one-baton/kit";

/**
 * The part of a Durable Object's storage that the kit's `doStore` does not use: the alarm. `TxStorage` (the synchronous
 * key-value API and `transactionSync`) is the kit's. `ctx.storage` of a SQLite-backed Durable Object has this whole shape as it
 * is, so the real storage is passed in directly. Tests pass an in-memory fake (test/support/fake-storage.ts).
 */
export interface AlarmStorage {
  getAlarm(): Promise<number | null>;
  setAlarm(at: number): Promise<void>;
  deleteAlarm(): Promise<void>;
}

export type ObjectStorage = TxStorage & AlarmStorage;
