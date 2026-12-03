# Design Document: Hosting

## Overview

- Both samples already run as a Node HTTP server. Hosting turns the request function inside each into an export, and adds `apps/host`, a small server that routes by path to one or the other.
- One process, one container. State is memory, so exactly one instance runs (Requirement 6.5).
- The app speaks plain HTTP. A proxy terminates TLS. There is no TLS code.
- `packages/kit` does not change.

## Architecture

```
 browser / baton CLI / MCP / CI                    one container, one Node process (apps/host/server.ts)
 ──────────────  HTTPS  ──▶  Proxy  ──  HTTP :8080  ──▶ ┌─────────────────────────────────────────────┐
                (TLS ends here)                          │ GET /healthz            → 200 "ok"            │
                                                         │ /baton, /baton/…        → strip "/baton"      │
                                                         │                           → Baton handler     │
                                                         │ everything else         → Ghost handler       │
                                                         └─────────────────────────────────────────────┘
                                                              │                          │
                                       createRequestHandler() (apps/deploy-baton)   handleRequest() (apps/noppera)
                                       one baton, one memoryStore                   one game, one memoryStore
```

## Components

### Ghost: `handleRequest(req, res)` (`apps/noppera/server.ts`)

The body of the old `createServer((req, res) => …)` callback moves into an exported function, unchanged. The module's other top-level work (the game, the seed face, the score log) stays where it was, so importing the module creates the one game. The `listen` call moves under the same guard the Baton already uses:

```ts
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { createServer(handleRequest).listen(port, "127.0.0.1", …) }
```

`node server.ts` in `apps/noppera` is the same command with the same output. Importing the module does not listen.

### Baton: `createRequestHandler(options)` (`apps/deploy-baton/server.ts`)

`startServer` built its baton, its log and its `handle` function inside itself. That part becomes `createRequestHandler(options)`, which returns `(req, res) => void` (the `.catch` that turns an error into a 500 is inside it). `startServer` creates the HTTP server with it and listens as before. The options are the existing ones without `port`.

The Baton's handler is a factory, and the Ghost's is a function on a module-level game. This is a difference in the apps, kept as it was: the Baton already accepted a store and a clock for its tests, and the Ghost never did.

### Host (`apps/host/server.ts`)

```ts
createHostHandler(): (req, res) => void
startHost({ host?, port? }): Promise<{ url, close }>
```

Routing by the pathname of `req.url` (the query is ignored for routing only):

1. `GET` and `/healthz`: `200 ok`, `text/plain`, `no-store`. Neither app is called.
2. `/baton` or begins with `/baton/`: set `req.url` to the rest, with `"/"` put in front when the rest is empty or is only a query, and call the Baton handler. (`/baton/api/take?x=1` becomes `/api/take?x=1`; `/baton` becomes `/`; `/batonx` does not match.)
3. Otherwise: the Ghost handler.

Rewriting `req.url` is the usual way to mount a handler under a prefix. The Baton handler reads only `req.url` and `req.method`, so nothing else needs to change.

`startHost` listens on `host` (default `127.0.0.1`) and `port` (default 8080; 0 picks a free port, for tests). The main block (guarded as above) reads `HOST` and `PORT`, rejects a bad `PORT` with exit code 2, and prints one line. It prints no address of any client.

### Client prefix check (`apps/deploy-baton/src/client.ts`)

`createClient` computes `base = new URL(url).href` without the trailing slash, and every request is `base + path`. For `http://host:8080/baton`, `href` is `http://host:8080/baton`, so a take goes to `http://host:8080/baton/api/take`, which the host routes to the Baton's `/api/take`. A trailing slash on `BATON_URL` is removed by the same line. A query string in `BATON_URL` would break it, but a base URL has none. **Result: no change to the client.** The MCP tools build the client from the same `BATON_URL`, so they follow.

### Dockerfile and `.dockerignore`

```
FROM node:24-slim
apt-get: curl, ca-certificates        (build-site.sh needs curl; the image has npm and tar)
corepack enable                       (as root, so that `pnpm` is on the PATH)
USER node  ·  WORKDIR /app  ·  COPY --chown=node:node . .
corepack pnpm install --frozen-lockfile --prod
bash scripts/build-site.sh && rm -rf dist/.cache     → dist/site holds the wasm and the model
ENV HOST=0.0.0.0 PORT=8080 · EXPOSE 8080 · CMD ["node", "apps/host/server.ts"]
```

- The user is `node`, which the Node image provides. It owns `/app`, so the Ghost's score log (`dist/noppera/attempts.jsonl`) can be written; if it could not, the Ghost already ignores the failure.
- `--prod` leaves out test tools. The kit's workspace link and the Baton's MCP dependencies are production dependencies, so they stay. `apps/host` is listed in `pnpm-lock.yaml`, so `--frozen-lockfile` accepts it.
- Node does not strip types of files under `node_modules`. The kit is a workspace link, whose real path is `packages/kit`, so it runs as it does in development.
- `.dockerignore` leaves out `node_modules`, `dist`, `.git`, `.kiro`, `docs`, `archive`, `infra` and every `*.md`. The build needs none of them.
- One instance: the Dockerfile's header comment and `apps/host/README.md` say it.

## Testing

`apps/host/test/host.test.ts` starts the real host once on port 0 (`startHost({ port: 0 })`) and talks to it with `fetch`:

| Test | Checks |
|---|---|
| ghost | `/` is HTML 200; `/api/state?me=…` is 200 with the real token; `/src/face/pose.ts` is JavaScript |
| baton | `/baton/api/status` of an unknown token is 404 `no-such-token`; a take is `received` with fence 0; status names the holder; a second take is `queued` at 1 |
| race | two takes by two names sent with `Promise.all`: results sorted are `["queued", "received"]` |
| health | `/healthz` is 200 `ok` |
| unknown | `/nothing-here`, `/baton/nothing-here`, `/batonx/…` are 404 |
| separation | `POST /api/take` is 404 in the Ghost's wording and creates nothing in the Baton; `/baton/` is 404 in the Baton's JSON; `/baton/api/state` and `/api/status` are 404 |

These are example tests, because no new rule of the kit is added. The routing rule is small and the cases above are its edges. Since the tests share one server (as in production), each uses its own token id.

The two apps' own tests are not touched, and cover Requirements 1.3 to 1.6. The Baton's client tests (`cli.test.ts`, `mcp-tools.test.ts`) pass as they are because the client does not change.

## Risks

- **Two instances.** Not detectable from inside. The mitigation is documentation and the health check alone; a platform setting of "1 task, no overlap" is the owner's.
- **Restart empties the state.** The ghost's seed face is made again, batons are gone. This is how both samples already work.
- **The Ghost's `/api/demo/*` and score log are public on the host.** They are the same as on localhost: the demo uses its own `demo-*` token, and the score log holds no face numbers or ids.
