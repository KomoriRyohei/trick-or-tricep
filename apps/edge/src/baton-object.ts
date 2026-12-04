import { doStore, firstToken } from "@one-baton/kit";
import { handleBaton, type ApiReply, type ApiRequest, type Log } from "../../../archive/deploy-baton/src/api.ts";
import { createBaton } from "../../../archive/deploy-baton/src/baton.ts";
import { DEMO_TOKEN } from "../../../archive/deploy-baton/src/board.ts";
import type { Kind, KindBook } from "../../../archive/deploy-baton/src/kinds.ts";
import { DEMO_HOLD_MS, performLoopStep } from "../../../archive/deploy-baton/src/demo-loop.ts";
import { alarmAt, planAlarm } from "./lease.ts";
import type { ObjectStorage } from "./storage.ts";

/** The demo loop keeps ringing while the last status request is younger than this. After it, no alarm is set. */
export const WATCH_MS = 60_000;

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

  // The demo target (`demo:loop`, deploy-baton requirement 18) runs on the same store with its own short hold. Only its object
  // ever sees it: the router sends a request to the object of its token, and the shared request logic refuses writes to `demo:*`.
  // The delivery lease is as short as the hold, so a delivered baton on this target never shows 10 minutes next to a 20-second hold.
  const demoBaton = createBaton({ now, store, holdMs: DEMO_HOLD_MS, deliveryLeaseMs: DEMO_HOLD_MS });
  const { kv } = storage;

  /** Do the next step of the loop if it is due, and write down when the one after it is due. One step at most per call. */
  async function drive(): Promise<void> {
    if ((kv.get<number>("loop:next") ?? 0) > now()) return;
    const n = kv.get<number>("loop:n") ?? 0;
    // The step has the fixed key `loop:<n>`, so a step the platform retries after a crash answers what it answered.
    const plan = await performLoopStep(demoBaton, n);
    kv.put("loop:n", n + 1);
    kv.put("loop:next", now() + plan.delayMs);
  }

  /** Ring for the next step, but only while someone watched in the last WATCH_MS. Otherwise no alarm at all: an unwatched object costs nothing. */
  async function arm(): Promise<void> {
    const have = await storage.getAlarm();
    if (now() - (kv.get<number>("loop:seen") ?? 0) >= WATCH_MS) {
      if (have !== null) await storage.deleteAlarm();
      return;
    }
    const at = Math.max(kv.get<number>("loop:next") ?? 0, now() + 1000);
    if (have !== at) await storage.setAlarm(at);
  }

  // What kind of caller each name is, for the board (Deploy Baton Requirement 19.11). One object is one token, so the book is keyed by
  // name alone. A row is written only when the kind changes, so a request that changes nothing costs no write. Never read by a decision.
  const kindKey = (name: string) => `kind:${encodeURIComponent(name)}`;
  const kinds: KindBook = {
    note(_token, name, kind) {
      if (kv.get<string>(kindKey(name)) !== kind) kv.put(kindKey(name), kind);
    },
    kindsOf(_token, names) {
      const out: Record<string, Kind> = {};
      for (const name of names) {
        const kind = kv.get<string>(kindKey(name));
        if (kind === "person" || kind === "ci" || kind === "agent") out[name] = kind;
      }
      return out;
    },
  };

  const isDemoRead = (req: ApiRequest): boolean =>
    req.method === "GET" && (req.path === "/api/status" || req.path === "/api/check") && req.query.get("token") === DEMO_TOKEN;

  return {
    async fetch(req: ApiRequest): Promise<ApiReply> {
      if (isDemoRead(req)) {
        kv.put("loop:seen", now());
        // A failed step must not hide the answer: the status is read right after, and the alarm tries again.
        try {
          await drive();
        } catch (error) {
          console.error("demo loop:", error instanceof Error ? error.message : error);
        }
        const answer = await handleBaton(demoBaton, log, req);
        try {
          await arm();
        } catch (error) {
          console.error("demo alarm:", error instanceof Error ? error.message : error);
        }
        return answer;
      }
      const reply = await handleBaton(baton, log, req, { kinds });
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
      if (token === DEMO_TOKEN) {
        // Step only while watched; a ring after the watch has ended clears the alarm and does nothing else.
        if (now() - (kv.get<number>("loop:seen") ?? 0) < WATCH_MS) await drive();
        await arm();
        return;
      }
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
