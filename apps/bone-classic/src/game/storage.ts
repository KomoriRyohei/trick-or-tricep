import type { TxStorage } from "@one-baton/kit";

/**
 * What an arena needs from the place it lives: the kit's key-value storage with transactions (`TxStorage`), and one alarm.
 * `ctx.storage` of a SQLite-backed Durable Object has this whole shape as it is. Node and the tests use `memoryStorage`.
 */
export interface AlarmStorage {
  getAlarm(): Promise<number | null>;
  setAlarm(at: number): Promise<void>;
  deleteAlarm(): Promise<void>;
}

export type ArenaStorage = TxStorage & AlarmStorage;

/** In-memory storage of the same shape. Values are copied in and out; `transactionSync` rolls back if its function throws. */
export function memoryStorage(): ArenaStorage & { alarm: number | null } {
  let rows = new Map<string, unknown>();
  let inTx = false;
  const self = {
    alarm: null as number | null,
    kv: {
      get<T = unknown>(key: string): T | undefined {
        return rows.has(key) ? structuredClone(rows.get(key) as T) : undefined;
      },
      put(key: string, value: unknown): void {
        rows.set(key, structuredClone(value));
      },
      delete(key: string): boolean {
        return rows.delete(key);
      },
      list<T = unknown>(options: { prefix?: string; limit?: number } = {}): Iterable<[string, T]> {
        const keys = [...rows.keys()].filter((k) => options.prefix === undefined || k.startsWith(options.prefix)).sort();
        return keys.slice(0, options.limit ?? keys.length).map((k): [string, T] => [k, structuredClone(rows.get(k) as T)]);
      },
    },
    transactionSync<T>(fn: () => T): T {
      if (inTx) throw new Error("nested transaction");
      const before = new Map(rows);
      inTx = true;
      try {
        return fn();
      } catch (error) {
        rows = before;
        throw error;
      } finally {
        inTx = false;
      }
    },
    async getAlarm() {
      return self.alarm;
    },
    async setAlarm(at: number) {
      self.alarm = at;
    },
    async deleteAlarm() {
      self.alarm = null;
    },
  };
  return self;
}
