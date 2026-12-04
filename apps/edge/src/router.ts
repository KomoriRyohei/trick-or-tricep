import { HALL_PREFIX, planHall } from "../../bone-classic/src/http/hall-api.ts";
import { API_JSON, forwardTo, jsonResponse, MAX_BODY_BYTES, readLimited } from "./http.ts";

export interface ObjectStub {
  fetch(request: Request): Promise<Response>;
}
export interface ObjectNamespace {
  idFromName(name: string): unknown;
  get(id: never): ObjectStub;
}
export interface RouterEnv {
  /** One object per contest: `contest:<id>` (the binding keeps its old name, ARENA, so that no migration is needed). */
  ARENA: ObjectNamespace;
  /** Static Assets. Only reached for a path that is not an API path (the page, /src, /fonts, /vendor). */
  ASSETS?: { fetch(request: Request): Promise<Response> };
}

const stubOf = (ns: ObjectNamespace, name: string): ObjectStub => ns.get(ns.idFromName(name) as never);

const text = (status: number, body: string) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

/**
 * The Worker's routing, the same as apps/host: `/healthz`, the hall's `/api/hall/...`, and everything else from Static Assets.
 * A request that needs state goes to the one Durable Object of its contest. A request that is refused without state (a bad
 * contest id, a bad body, an unknown path) is answered here and costs no Durable Object request. Only the body and its type are
 * passed on: no address, no User-Agent.
 */
export async function route(request: Request, env: RouterEnv): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  try {
    if (request.method === "GET" && path === "/healthz") return text(200, "ok");

    // One object per contest, `contest:<id>`. A bad contest id or body is answered here, with no object woken.
    if (path.startsWith(HALL_PREFIX)) {
      const body = request.method === "POST" ? await readLimited(request, MAX_BODY_BYTES) : "";
      const plan = await planHall({ method: request.method, path, query: url.searchParams, body: async () => body });
      if ("reply" in plan) return jsonResponse(plan.reply, API_JSON);
      return await stubOf(env.ARENA, `contest:${plan.contest}`).fetch(forwardTo(path + url.search, request.method, body ?? ""));
    }

    // any other /api/ path is not found, and costs no Durable Object request
    if (path.startsWith("/api/")) return jsonResponse({ status: 404, body: { error: "not found" } }, API_JSON);

    return env.ASSETS ? await env.ASSETS.fetch(request) : text(404, "not found");
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return jsonResponse({ status: 500, body: { error: "internal" } }, API_JSON);
  }
}
