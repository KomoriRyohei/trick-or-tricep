import { createContest, type Contest } from "../../bone-classic/src/game/contest.ts";
import type { ApiReply, ApiRequest } from "../../bone-classic/src/http/api.ts";
import { handleHall, HALL_PREFIX } from "../../bone-classic/src/http/hall-api.ts";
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
  /** `TAG_CAMERA` read as a yes or no (`cameraAllowed`): false only for "off". Default true (requirements 23.32). */
  tagCamera?: boolean;
}

/**
 * The logic of one Durable Object of the hall: one object, one CONTEST (`idFromName("contest:<id>")`, requirements 23). It holds the
 * contest's five places (kit batons), its round, its cheers, its record and its judge cache. The Worker sends it the requests for its
 * contest; it answers them with the same code as the Node server, over `doStore`. The class keeps its old name (`ArenaObject`) because
 * a Durable Object class cannot be renamed without a migration that erases its data; the arena itself is gone (task 31.5).
 * There is no timer, no alarm and no WebSocket: a lease ends at the next look.
 */
export function createArenaObject(options: ArenaObjectOptions) {
  const { storage, now } = options;
  const model = options.model && options.model !== "" ? options.model : DEFAULT_MODEL;
  let contest: Contest | undefined;

  const contestFor = (id: string): Contest => {
    if (!contest) {
      const ai = options.ai;
      contest = createContest({ storage, now, id, camera: options.tagCamera !== false, ...(ai ? { ai: (request) => ai.run(model, request) } : {}) });
    }
    return contest;
  };

  return {
    async fetch(req: ApiRequest): Promise<ApiReply> {
      if (!req.path.startsWith(HALL_PREFIX)) return { status: 404, body: { error: "not found" } };
      return handleHall(contestFor, req);
    },

    /** Nothing in a contest rings an alarm. An alarm left over from an arena of the old version finds nothing to do. */
    async alarm(): Promise<void> {
      await storage.deleteAlarm();
    },
  };
}

export type ArenaObject = ReturnType<typeof createArenaObject>;
