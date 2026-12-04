/**
 * The Cloudflare entry: the Worker (`fetch`) and the Durable Object classes (`ArenaObject` for Bone Classic, `BatonObject` for
 * Deploy Baton, and `GhostObject`, the archived ghost's class, kept bound but never routed).
 * Everything with a decision in it is in the modules this imports, which run in plain Node in the tests; this file only
 * wires the platform's objects (`ctx.storage`, the bindings) to them. Erasable TypeScript, so no `cloudflare:workers` import:
 * the classes do not use RPC, they answer `fetch` and `alarm`.
 */
import { decodePose } from "../../../archive/noppera/src/face/pose.ts";
import { createArenaObject, type AiBinding } from "./arena-object.ts";
import { cameraAllowed } from "../../bone-classic/src/shared/contest.ts";
import { createBatonObject } from "./baton-object.ts";
import { readHold, readThreshold, type EdgeVars } from "./config.ts";
import { API_JSON, BATON_JSON, GHOST_JSON, jsonResponse, toApiRequest } from "./http.ts";
import { createGhostObject, type DemoInit } from "./ghost-object.ts";
import { route, type RouterEnv } from "./router.ts";

export interface Env extends RouterEnv, EdgeVars {
  /** Workers AI (`"ai": { "binding": "AI" }`). The judge of Bone Classic. */
  AI?: AiBinding;
  /** The judge's model. Default `@cf/meta/llama-3.3-70b-instruct-fp8-fast`. */
  JUDGE_MODEL?: string;
  /** "on" by default; "off" switches the tag team's camera option off for everyone (requirements 22.25). */
  TAG_CAMERA?: string;
}

/** Only the real ghost's object calls this, on the demo ghost's object. The Worker never routes a path under it. */
const DEMO_INIT_PATH = "/_internal/demo-init";

async function sendDemo(env: Env, init: DemoInit): Promise<void> {
  if (!env.GHOST) throw new Error("the ghost is not bound");
  const stub = env.GHOST.get(env.GHOST.idFromName(init.token) as never);
  const res = await stub.fetch(new Request(`https://object.internal${DEMO_INIT_PATH}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(init) }));
  if (!res.ok) throw new Error(`the demo ghost could not be made (${res.status})`);
}

export class GhostObject {
  #core;
  constructor(ctx: DurableObjectState, env: Env) {
    this.#core = createGhostObject({ storage: ctx.storage, now: () => Date.now(), threshold: readThreshold(env), sendDemo: (init) => sendDemo(env, init) });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === DEMO_INIT_PATH) {
      const init = (await request.json()) as DemoInit;
      if (request.method !== "POST" || !decodePose(init?.face?.t) || typeof init.token !== "string" || !init.token.startsWith("demo-")) return new Response("bad request", { status: 400 });
      await this.#core.initDemo(init);
      return new Response("ok");
    }
    return jsonResponse(await this.#core.fetch(toApiRequest(request)), GHOST_JSON);
  }

  async alarm(): Promise<void> {
    await this.#core.alarm();
  }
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

export class BatonObject {
  #core;
  constructor(ctx: DurableObjectState, env: Env) {
    this.#core = createBatonObject({ storage: ctx.storage, now: () => Date.now(), holdMs: readHold(env) });
  }

  async fetch(request: Request): Promise<Response> {
    return jsonResponse(await this.#core.fetch(toApiRequest(request)), BATON_JSON);
  }

  async alarm(): Promise<void> {
    await this.#core.alarm();
  }
}

export default {
  fetch: (request: Request, env: Env): Promise<Response> => route(request, env),
};
