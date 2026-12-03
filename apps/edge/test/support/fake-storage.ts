import type { ObjectStorage } from "../../src/storage.ts";

/**
 * An in-memory stand-in for a Durable Object's storage: values are copied in and out (as the real one clones them),
 * `transactionSync` rolls back every write if its function throws, and the alarm is one number.
 */
export function fakeStorage(): ObjectStorage & { alarm: number | null } {
  let rows = new Map<string, unknown>();
  let inTx = false;
  const fake = {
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
      return fake.alarm;
    },
    async setAlarm(at: number) {
      fake.alarm = at;
    },
    async deleteAlarm() {
      fake.alarm = null;
    },
  };
  return fake;
}
