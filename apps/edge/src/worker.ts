/**
 * The Cloudflare entry: the Worker (`fetch`) and the Durable Object class `ArenaObject` (one object per contest).
 * Everything with a decision in it is in the modules this imports, which run in plain Node in the tests; this file only
 * wires the platform's objects (`ctx.storage`, the bindings) to them. Erasable TypeScript, so no `cloudflare:workers` import:
 * the class does not use RPC, it answers `fetch` and `alarm`.
 */
import { createArenaObject, type AiBinding } from "./arena-object.ts";
import { cameraAllowed } from "../../bone-classic/src/shared/contest.ts";
import { API_JSON, jsonResponse, toApiRequest } from "./http.ts";
import { route, type RouterEnv } from "./router.ts";

export interface Env extends RouterEnv {
  /** Workers AI (`"ai": { "binding": "AI" }`). The judge of Trick or Tricep. */
  AI?: AiBinding;
  /** The judge's model. Default `@cf/meta/llama-3.3-70b-instruct-fp8-fast`. */
  JUDGE_MODEL?: string;
  /** "on" by default; "off" switches the athlete's camera option off for everyone (requirements 22.25). */
  TAG_CAMERA?: string;
}

export class ArenaObject {
  #core;
  constructor(ctx: DurableObjectState, env: Env) {
    this.#core = createArenaObject({ storage: ctx.storage, now: () => Date.now(), ...(env.AI ? { ai: env.AI } : {}), ...(env.JUDGE_MODEL ? { model: env.JUDGE_MODEL } : {}), tagCamera: cameraAllowed(env.TAG_CAMERA) });
  }

  async fetch(request: Request): Promise<Response> {
    return jsonResponse(await this.#core.fetch(toApiRequest(request)), API_JSON);
  }

  async alarm(): Promise<void> {
    await this.#core.alarm();
  }
}

export default {
  fetch: (request: Request, env: Env): Promise<Response> => route(request, env),
};
