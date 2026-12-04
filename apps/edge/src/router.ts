import { createCallerAuth } from "@one-baton/kit";
import { HALL_PREFIX, planHall } from "../../bone-classic/src/http/hall-api.ts";
import { planBaton, type LogEntry } from "../../../archive/deploy-baton/src/api.ts";
import { gate, readAuthSecrets } from "../../../archive/deploy-baton/src/gate.ts";
import { createBaton } from "../../../archive/deploy-baton/src/baton.ts";
import { boardPage } from "../../../archive/deploy-baton/src/board-page.ts";
import { validToken } from "../../../archive/deploy-baton/src/names.ts";
import { API_JSON, BATON_JSON, forwardTo, jsonResponse, MAX_BODY_BYTES, readLimited } from "./http.ts";

export const BATON_PREFIX = "/baton";

export interface ObjectStub {
  fetch(request: Request): Promise<Response>;
}
export interface ObjectNamespace {
  idFromName(name: string): unknown;
  get(id: never): ObjectStub;
}
export interface RouterEnv {
  /** One object per contest of the hall: `contest:<id>` (the binding keeps its old name, ARENA, so that no migration is needed). */
  ARENA: ObjectNamespace;
  /** One object per Deploy Baton token. */
  BATON: ObjectNamespace;
  /** The archived Faceless Ghost's objects. Bound so that its stored data and its migration stay valid; no route reaches it. */
  GHOST?: ObjectNamespace;
  /** Static Assets. Only reached for a path that is not an API path (the page, /src, /board). */
  ASSETS?: { fetch(request: Request): Promise<Response> };
  /** The Worker secret `BATON_AUTH_SECRETS` (`wrangler secret put`): comma-separated, the first signs, all verify. Not set: no team tokens. */
  BATON_AUTH_SECRETS?: string;
}

const stubOf = (ns: ObjectNamespace, name: string): ObjectStub => ns.get(ns.idFromName(name) as never);
const logLine = (e: LogEntry) => console.log(JSON.stringify(e));
/** A store that must not be touched: a request whose token is not a token id is answered before any store is read. */
const untouchable = new Proxy({}, { get: () => () => { throw new Error("this store must not be touched"); } }) as never;

const text = (status: number, body: string) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

const html = (status: number, body: string) => new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });

/**
 * The Worker's routing, the same as apps/host: `/healthz`, `/baton` and `/baton/...` (Deploy Baton, prefix removed), Bone
 * Classic's `/api/...`, and everything else from Static Assets. A request that needs state goes to the one Durable Object of
 * its arena or token. A request that is refused without state (a bad arena, a bad body, an unknown path, a typed shout in the
 * world arena, a token that is not an id) is answered here, and costs no Durable Object request. Only the body and its type are
 * passed on: no address, no User-Agent.
 */
export async function route(request: Request, env: RouterEnv): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  try {
    if (request.method === "GET" && path === "/healthz") return text(200, "ok");

    // Team tokens (Deploy Baton Requirements 19 and 20): on only when the secret BATON_AUTH_SECRETS is set. Verifying needs no state.
    const secrets = readAuthSecrets(env);
    const auth = secrets.length > 0 ? createCallerAuth({ secrets, now: Date.now }) : undefined;

    // /baton opened in a browser is the read-only board (its script reads /baton/api/status). The page itself needs no state.
    if (request.method === "GET" && (path === BATON_PREFIX || path === BATON_PREFIX + "/")) return html(200, boardPage(url.origin + BATON_PREFIX, auth ? { teams: true } : {}));

    if (path === BATON_PREFIX || path.startsWith(BATON_PREFIX + "/")) {
      const rest = path.slice(BATON_PREFIX.length) || "/";
      const body = request.method === "POST" ? await readLimited(request, MAX_BODY_BYTES) : "";
      // The gate first: a request with a token becomes the same request in its team's namespace (`team/<token id>`), so it reaches
      // the Durable Object of that name. A request with no token goes on as it is (the playground).
      const gated = await gate(
        { method: request.method, path: rest, query: url.searchParams, body: async () => body, authorization: request.headers.get("authorization") },
        auth,
      );
      if ("reply" in gated) return jsonResponse(gated.reply, BATON_JSON);
      const plan = await planBaton(gated.req, logLine);
      if ("reply" in plan) return jsonResponse(plan.reply, BATON_JSON);
      if (!validToken(plan.token)) return jsonResponse(await plan.run(createBaton({ now: Date.now, store: untouchable })), BATON_JSON);
      const caller = gated.req.caller;
      const scopedQuery = caller ? gated.req.query.toString() : "";
      const search = caller ? (scopedQuery === "" ? "" : `?${scopedQuery}`) : url.search;
      const forwarded = caller ? ((await gated.req.body()) ?? "") : (body ?? "");
      return await stubOf(env.BATON, plan.token).fetch(forwardTo(rest + search, request.method, forwarded, caller));
    }

    // The hall (requirements 23): one object per contest, `contest:<id>`. A bad contest id or body is answered here, with no object woken.
    if (path.startsWith(HALL_PREFIX)) {
      const body = request.method === "POST" ? await readLimited(request, MAX_BODY_BYTES) : "";
      const plan = await planHall({ method: request.method, path, query: url.searchParams, body: async () => body });
      if ("reply" in plan) return jsonResponse(plan.reply, API_JSON);
      return await stubOf(env.ARENA, `contest:${plan.contest}`).fetch(forwardTo(path + url.search, request.method, body ?? ""));
    }

    // any other /api/ path (the arena's old routes included) is not found, and costs no Durable Object request
    if (path.startsWith("/api/")) return jsonResponse({ status: 404, body: { error: "not found" } }, API_JSON);

    return env.ASSETS ? await env.ASSETS.fetch(request) : text(404, "not found");
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return jsonResponse({ status: 500, body: { error: "internal" } }, path.startsWith(BATON_PREFIX) ? BATON_JSON : API_JSON);
  }
}
