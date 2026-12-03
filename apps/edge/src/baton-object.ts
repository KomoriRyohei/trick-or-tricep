import { handleBaton, type ApiReply, type ApiRequest, type Log } from "../../deploy-baton/src/api.ts";
import { createBaton } from "../../deploy-baton/src/baton.ts";
import { alarmAt, planAlarm } from "./lease.ts";
import type { ObjectStorage } from "./storage.ts";
import { doStore, firstToken } from "./store.ts";

export interface BatonObjectOptions {
  storage: ObjectStorage;
  now: () => number;
  holdMs: number;
  log?: Log;
}

/**
 * The logic of one Deploy Baton Durable Object: one object, one token. The Worker sends it the requests for its token; it
 * answers them with the same code as the Node server, over `doStore`. The alarm rings at the end of a hold and calls
 * `baton.expire`, so the right moves to the head of the queue (or is released) without anyone asking.
 */
export function createBatonObject(options: BatonObjectOptions) {
  const { storage, now, holdMs } = options;
  const log = options.log ?? ((e) => console.log(JSON.stringify(e)));
  const store = doStore(storage);
  const baton = createBaton({ now, store, holdMs });

  /** Make the alarm match the state: at the end of the hold while held, else none. A later call with the same state changes nothing. */
  async function syncAlarm(): Promise<void> {
    const token = firstToken(storage);
    const loaded = token === null ? null : await store.load(token);
    const want = alarmAt(loaded?.state ?? null, holdMs);
    const have = await storage.getAlarm();
    if (want === null) {
      if (have !== null) await storage.deleteAlarm();
    } else if (have !== want) {
      await storage.setAlarm(want);
    }
  }

  return {
    async fetch(req: ApiRequest): Promise<ApiReply> {
      const reply = await handleBaton(baton, log, req);
      if (req.method === "POST") {
        // The alarm only brings forward what the next take decides anyway, so a failure here must not hide the answer.
        try {
          await syncAlarm();
        } catch (error) {
          console.error("alarm:", error instanceof Error ? error.message : error);
        }
      }
      return reply;
    },

    /** The alarm rang. */
    async alarm(): Promise<void> {
      const token = firstToken(storage);
      if (token !== null) {
        const loaded = await store.load(token);
        if (planAlarm(loaded?.state ?? null, now(), holdMs).kind === "expire") {
          const done = await baton.expire(token);
          // Not done: throw, so that the platform rings again (with a back-off).
          if ("error" in done && done.error === "busy") throw new Error("the hold could not be expired yet");
        }
      }
      await syncAlarm();
    },
  };
}

export type BatonObject = ReturnType<typeof createBatonObject>;
