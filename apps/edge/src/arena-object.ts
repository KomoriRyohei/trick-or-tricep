import { createArena, type Arena } from "../../bone-classic/src/game/arena.ts";
import { planBone, type ApiReply, type ApiRequest } from "../../bone-classic/src/http/api.ts";
import { DEFAULT_MODEL } from "../../bone-classic/src/judge/prompt.ts";
import type { ObjectStorage } from "./storage.ts";

/** The Workers AI binding (`"ai": { "binding": "AI" }` in wrangler.jsonc). Only `run` is used. */
export interface AiBinding {
  run(model: string, input: unknown): Promise<unknown>;
}

export interface ArenaObjectOptions {
  storage: ObjectStorage;
  now: () => number;
  /** Left out where there is no AI binding: the house judge answers. */
  ai?: AiBinding;
  /** `JUDGE_MODEL`. Default `@cf/meta/llama-3.3-70b-instruct-fp8-fast`. */
  model?: string;
  /** `TAG_CAMERA` read as a yes or no (`cameraAllowed`): false only for "off". Default true (requirements 22.25). */
  tagCamera?: boolean;
}

/**
 * The logic of one Bone Classic Durable Object: one object, one arena (`idFromName("arena:<id>")`). It holds the arena's two
 * batons (the microphone and the belt), its record, its judge cache, its AI budget and its audience. The Worker sends it the
 * requests for its arena; it answers them with the same code as the Node server, over `doStore`. The alarm rings at the end of a
 * hold and moves the microphone on, so nobody has to ask. There is no timer and no WebSocket in the object.
 */
export function createArenaObject(options: ArenaObjectOptions) {
  const { storage, now } = options;
  const model = options.model && options.model !== "" ? options.model : DEFAULT_MODEL;
  let arena: Arena | undefined;

  /** The arena is made on the first request, when the plan says whether it is the world arena. */
  const arenaFor = (world: boolean, id: string): Arena => {
    if (!arena) {
      const ai = options.ai;
      arena = createArena({ storage, now, world, arenaId: id, tagCamera: options.tagCamera !== false, ...(ai ? { ai: (request) => ai.run(model, request) } : {}) });
      storage.kv.put("meta:world", world);
      // the arena's own id: its contestants are made from it and the clock (requirements 19)
      storage.kv.put("meta:arena", id);
    }
    return arena;
  };

  return {
    async fetch(req: ApiRequest): Promise<ApiReply> {
      const plan = await planBone(req);
      if ("reply" in plan) return plan.reply;
      try {
        return await plan.run(arenaFor(plan.world, plan.arena));
      } catch (error) {
        console.error(error instanceof Error ? error.message : error);
        return { status: 400, body: { error: "bad request" } };
      }
    },

    /** The alarm rang. After a restart the arena is made again from what was stored. */
    async alarm(): Promise<void> {
      await arenaFor(storage.kv.get<boolean>("meta:world") ?? false, storage.kv.get<string>("meta:arena") ?? "world").alarm();
    },
  };
}

export type ArenaObject = ReturnType<typeof createArenaObject>;
