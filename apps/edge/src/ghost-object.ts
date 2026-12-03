import { doStore } from "@one-baton/kit";
// The ghost is archived (archive/noppera). Its object class stays bound so that its stored data and the v1 migration stay valid; no route reaches it.
import { SEED_WHO } from "../../../archive/noppera/src/copy/who.ts";
import { decodePose } from "../../../archive/noppera/src/face/pose.ts";
import { DEMO_STEPS, performStep, skippedMs } from "../../../archive/noppera/src/game/demo.ts";
import { createGame } from "../../../archive/noppera/src/game/game.ts";
import type { Face } from "../../../archive/noppera/src/game/rule.ts";
import { planGhost, REAL, seedFace, type ApiReply, type ApiRequest, type GhostPorts } from "../../../archive/noppera/src/http/api.ts";
import type { ObjectStorage } from "./storage.ts";

/** What the real ghost's object sends to a new demo ghost's object. The face is the 57 numbers of the player's own lent face. */
export interface DemoInit {
  token: string;
  me: string;
  name: string;
  face: Face;
}

export interface GhostObjectOptions {
  storage: ObjectStorage;
  now: () => number;
  threshold: number;
  /** Send a `DemoInit` to the object of `init.token` (another Durable Object). */
  sendDemo: (init: DemoInit) => Promise<void>;
}

const bad = (): ApiReply => ({ status: 400, body: { error: "bad request" } });

/**
 * The logic of one ghost Durable Object. The real ghost ("noppera") is one object; each demo ghost is its own object.
 * Everything the Node server keeps in process memory is in this object's storage instead:
 *   meta:demoCount   the counter of demo tokens (the real ghost's object)
 *   demo:token       the demo this object runs, and demo:face the player's face it copies (erased when the demo ends)
 *   meta:demoDone    how many demo steps are done; the demo clock is ahead by the time they skipped
 * The demo is driven by the alarm, one step per ring. There is no timer: a timer would keep the object in memory.
 */
export function createGhostObject(options: GhostObjectOptions) {
  const { storage, now } = options;
  const { kv } = storage;
  const done = () => kv.get<number>("meta:demoDone") ?? 0;
  /** While a step runs, the clock already counts the time that step skips (the Node server skips before it acts, too). */
  let applied: number | null = null;

  const game = createGame({
    store: doStore(storage),
    now: (token) => now() + (token === REAL ? 0 : skippedMs(applied ?? done())),
    threshold: options.threshold,
  });

  const ports: GhostPorts = {
    game,
    now,
    newDemoToken: async (me) => {
      const n = (kv.get<number>("meta:demoCount") ?? 0) + 1;
      kv.put("meta:demoCount", n);
      return `demo-${me}-${n}`;
    },
    startDemo: ({ token, me, name, face }) => options.sendDemo({ token, me, name, face }),
    // No score log and no list of scores on the edge: there is no file to keep them in.
  };

  let seeded = false;
  async function seed(): Promise<void> {
    if (seeded) return;
    await game.start(REAL, "seed", SEED_WHO, seedFace()); // a second call finds the token and changes nothing
    seeded = true;
  }

  return {
    async fetch(req: ApiRequest): Promise<ApiReply> {
      const plan = await planGhost(req);
      if ("reply" in plan) return plan.reply;
      try {
        if (plan.target === REAL) await seed();
        return await plan.run(ports);
      } catch (error) {
        console.error(error instanceof Error ? error.message : error);
        return bad();
      }
    },

    /** A demo ghost's object learns that it is one: make the ghost and ring the alarm for the first step. A repeat changes nothing. */
    async initDemo(init: DemoInit): Promise<void> {
      if (kv.get("demo:token") !== undefined) return;
      await game.start(init.token, init.me, init.name, init.face);
      kv.put("demo:face", init.face.t);
      kv.put("meta:demoDone", 0);
      kv.put("demo:token", init.token);
      await storage.setAlarm(now() + DEMO_STEPS[0]!.delayMs);
    },

    /** The alarm rang: do the next demo step. A step has a fixed key, so a step the platform retries answers what it answered. */
    async alarm(): Promise<void> {
      const token = kv.get<string>("demo:token");
      const t = kv.get<string>("demo:face");
      if (token === undefined || t === undefined) return;
      const i = done();
      const pose = decodePose(t);
      if (i < DEMO_STEPS.length && pose) {
        applied = i + 1;
        try {
          await performStep(game, token, pose, DEMO_STEPS[i]!, `demo:${token}:${i}`);
        } finally {
          applied = null;
        }
        kv.put("meta:demoDone", i + 1);
        if (i + 1 < DEMO_STEPS.length) {
          await storage.setAlarm(now() + DEMO_STEPS[i + 1]!.delayMs);
          return;
        }
      }
      kv.delete("demo:face"); // the copy of the player's face is not kept once the demo is over
    },
  };
}

export type GhostObject = ReturnType<typeof createGhostObject>;
