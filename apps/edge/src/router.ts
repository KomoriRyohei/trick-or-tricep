import { planBaton, type LogEntry } from "../../deploy-baton/src/api.ts";
import { createBaton } from "../../deploy-baton/src/baton.ts";
import { validToken } from "../../deploy-baton/src/names.ts";
import { planGhost } from "../../noppera/src/http/api.ts";
import { BATON_JSON, forwardTo, GHOST_JSON, jsonResponse, MAX_BODY_BYTES, readLimited } from "./http.ts";

export const BATON_PREFIX = "/baton";

export interface ObjectStub {
  fetch(request: Request): Promise<Response>;
}
export interface ObjectNamespace {
  idFromName(name: string): unknown;
  get(id: never): ObjectStub;
}
export interface RouterEnv {
  /** One object per ghost token: the real ghost "noppera", and each demo ghost. */
  GHOST: ObjectNamespace;
  /** One object per Deploy Baton token. */
  BATON: ObjectNamespace;
  /** Static Assets. Only reached for a path that is not an API path (the pages, /src, /mediapipe, /models). */
  ASSETS?: { fetch(request: Request): Promise<Response> };
}

const stubOf = (ns: ObjectNamespace, name: string): ObjectStub => ns.get(ns.idFromName(name) as never);
const logLine = (e: LogEntry) => console.log(JSON.stringify(e));
/** A store that must not be touched: a request whose token is not a token id is answered before any store is read. */
const untouchable = new Proxy({}, { get: () => () => { throw new Error("this store must not be touched"); } }) as never;

const text = (status: number, body: string) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

const html = (status: number, body: string) => new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });

/** The page at /baton. Plain text in a page: the commands are the real CLI, pointed at this address. */
export function batonHelp(batonUrl: string): string {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Deploy Baton</title>
<style>
/* The same washi paper, sumi ink and system serif type as the ghost's page. Nothing here is fetched. */
:root{--paper:#f3eee2;--ink:#1b1915;--mute:#57514a;--serif:"Iowan Old Style","Palatino","Georgia","Hiragino Mincho ProN","Yu Mincho","YuMincho","Noto Serif JP","Songti SC",serif}
*{box-sizing:border-box;min-width:0}
html{background:var(--paper)}
body{margin:0;color:var(--ink);background-color:var(--paper);background-image:url("data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n' x='0' y='0'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .35 0 0 0 0 .3 0 0 0 0 .22 .14 0 0 0 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");font:17px/1.75 var(--serif);overflow-wrap:anywhere;-webkit-text-size-adjust:100%}
main{max-width:44rem;margin:0 auto;padding:1.5rem 1rem 4rem}
h1{font:600 clamp(1.3rem,4.4vw,1.75rem)/1.35 var(--serif);letter-spacing:.08em;margin:0 0 1rem;padding-bottom:.6rem;border-bottom:1px solid var(--ink)}
p{margin:0 0 1rem}
pre{white-space:pre-wrap;word-break:break-word;overflow-x:auto;margin:0 0 1rem;padding:.8rem 0;border-top:1px solid var(--ink);border-bottom:1px solid var(--ink);font:14px/1.6 ui-monospace,Menlo,monospace}
a{color:var(--ink);text-underline-offset:.2em}
:focus-visible{outline:2px solid var(--ink);outline-offset:3px}
</style>
<main><h1>Deploy Baton</h1>
<p>One right to deploy per target. Exactly one caller holds it: a person at a CLI, a CI job, or an AI agent through MCP. This address is its API; there is no page to click. Try it from a clone of the repository:</p>
<pre>cd apps/deploy-baton
export BATON_URL=${batonUrl}
node bin/baton.ts take deploy:web --as you      # received (fence 0)
node bin/baton.ts take deploy:web --as friend   # queued (1)
node bin/baton.ts status deploy:web
node bin/baton.ts pass deploy:web --as you      # to the head of the queue</pre>
<p>Or look without a clone: <a href="${batonUrl}/api/status?token=deploy:web">${batonUrl}/api/status?token=deploy:web</a></p>
<p>A hold ends by itself after 10 minutes, and the right moves to the next in line. Names are labels, not accounts. The other sample, the Faceless Ghost, is at <a href="/">/</a>.</p></main></html>`;
}

/**
 * The Worker's routing, the same as apps/host: `/healthz`, `/baton` and `/baton/...` (Deploy Baton, prefix removed), the
 * ghost's `/api/...`, and everything else from Static Assets. A request that needs state goes to the one Durable Object of
 * its token. A request that is refused without state (a bad body, an unknown path, a token that is not an id) is answered
 * here, and costs no Durable Object request. Only the body and its type are passed on: no address, no User-Agent.
 */
export async function route(request: Request, env: RouterEnv): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  try {
    if (request.method === "GET" && path === "/healthz") return text(200, "ok");

    // Someone opened /baton in a browser: Deploy Baton has no page, so say what it is and how to try it.
    if (request.method === "GET" && (path === BATON_PREFIX || path === BATON_PREFIX + "/")) return html(200, batonHelp(url.origin + BATON_PREFIX));

    if (path === BATON_PREFIX || path.startsWith(BATON_PREFIX + "/")) {
      const rest = path.slice(BATON_PREFIX.length) || "/";
      const body = request.method === "POST" ? await readLimited(request, MAX_BODY_BYTES) : "";
      const plan = await planBaton({ method: request.method, path: rest, query: url.searchParams, body: async () => body }, logLine);
      if ("reply" in plan) return jsonResponse(plan.reply, BATON_JSON);
      if (!validToken(plan.token)) return jsonResponse(await plan.run(createBaton({ now: Date.now, store: untouchable })), BATON_JSON);
      return await stubOf(env.BATON, plan.token).fetch(forwardTo(rest + url.search, request.method, body ?? ""));
    }

    if (path.startsWith("/api/")) {
      const body = request.method === "POST" ? await readLimited(request, MAX_BODY_BYTES) : "";
      const plan = await planGhost({ method: request.method, path, query: url.searchParams, body: async () => body });
      if ("reply" in plan) return jsonResponse(plan.reply, GHOST_JSON);
      return await stubOf(env.GHOST, plan.target).fetch(forwardTo(path + url.search, request.method, body ?? ""));
    }

    return env.ASSETS ? await env.ASSETS.fetch(request) : text(404, "not found");
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return jsonResponse({ status: 500, body: { error: "internal" } }, path.startsWith(BATON_PREFIX) ? BATON_JSON : GHOST_JSON);
  }
}
