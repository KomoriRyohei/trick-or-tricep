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
2a. `GET /baton` and `GET /baton/` (with any query): the read-only board of Deploy Baton (`boardPage` in `apps/deploy-baton/src/board-page.ts`, `text/html`, `no-store`), with this request's address in its commands; `GET /board/board.js` and `/board/board-client.js`: the board's script with the types stripped and `.ts` specifiers rewritten to `.js`. The Baton handler is not called for these. The edge Worker answers the same page and Static Assets hold the script (Part B).
2. Any other `/baton` or path that begins with `/baton/`: set `req.url` to the rest, with `"/"` put in front when the rest is empty or is only a query, and call the Baton handler. (`/baton/api/take?x=1` becomes `/api/take?x=1`; `/baton` becomes `/`; `/batonx` does not match.)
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
| separation | `POST /api/take` is 404 in the Ghost's wording and creates nothing in the Baton; `/baton/` is the board page and not a JSON answer; `/baton/api/state` and `/api/status` are 404 |

These are example tests, because no new rule of the kit is added. The routing rule is small and the cases above are its edges. Since the tests share one server (as in production), each uses its own token id.

The two apps' own tests are not touched, and cover Requirements 1.3 to 1.6. The Baton's client tests (`cli.test.ts`, `mcp-tools.test.ts`) pass as they are because the client does not change.

## Risks

- **Two instances.** Not detectable from inside. The mitigation is documentation and the health check alone; a platform setting of "1 task, no overlap" is the owner's.
- **Restart empties the state.** The ghost's seed face is made again, batons are gone. This is how both samples already work.
- **The Ghost's `/api/demo/*` and score log are public on the host.** They are the same as on localhost: the demo uses its own `demo-*` token, and the score log holds no face numbers or ids.

---

# Part B: Cloudflare Workers and Durable Objects

Part A above (the container) is the fallback. Part B is `apps/edge`. `packages/kit` does not change.

## Overview (Part B)

```
 browser / baton CLI / MCP / CI ── HTTPS ──▶ Cloudflare
   page, /src/*.js, /models, /mediapipe ──▶ Workers Static Assets (dist/edge)         no Worker request
   /api/*, /baton, /baton/*, /healthz   ──▶ Worker (router.ts, run_worker_first)
                                              │  answers /healthz and every refusal itself
                                              ├─ ghost token ──▶ GhostObject  = idFromName("noppera" | "demo-<me>-<n>")
                                              └─ baton token ──▶ BatonObject  = idFromName("deploy:web" …)
                                                    doStore over ctx.storage (SQLite, transactionSync) · alarm()
```

Docs checked (December 2026): Workers Static Assets (`assets.directory`, `binding`, `run_worker_first` as a list of patterns, 25 MiB per file, 20,000 files on Free), SQLite-backed Durable Objects (`new_sqlite_classes`, the synchronous `ctx.storage.kv`, `transactionSync`, `setAlarm`/`getAlarm`/`deleteAlarm`, `alarm()` with retries), `nodejs_compat`, `wrangler dev --var`. The docs now also describe an `exports` field that replaces `migrations`; both are supported and a Worker uses one. We use `migrations`, as asked.

## Decisions

- **State machine in the Object, not in the Worker.** The Worker is stateless. It reads the request far enough to name the Object (`planBaton` / `planGhost`, the same functions the Object runs), forwards, and returns the Object's response.
- **Plain classes, `fetch` and `alarm`.** The Objects do not extend `DurableObject` and do not use RPC, so `worker.ts` imports nothing from `cloudflare:workers`, and everything else runs in plain Node in the tests. A `fetch` to a stub and an RPC call both bill one Object request.
- **Storage.** The synchronous key-value API with `transactionSync`. `commit` reads every condition and then writes, inside one `transactionSync`. Keys: `s:` state, `h:` hops, `w:` queue (by `seq`), `n:` notices, `i:` idempotency, `a:` app records with tombstones; every outside part is percent-encoded.
- **Ghost, cross-object demo.** `/api/demo/start` goes to the real ghost's Object, which checks the player holds an open face, takes a number from `meta:demoCount`, and sends `/_internal/demo-init` to the demo ghost's Object (an Object-to-Object `fetch`; the Worker never routes `/_internal`). The demo Object makes the ghost, keeps the player's face in `demo:face`, and rings its alarm.
- **Demo by alarm.** `DEMO_STEPS` (shared with Node) has 11 steps. Each ring does one step with the key `demo:<token>:<i>`, stores `meta:demoDone`, and sets the next alarm. The demo clock is `now + skippedMs(done)`; during a step it already counts that step's skip, as the Node server does. No timer, no sleep.
- **Hold alarm by `baton.expire`.** A new method of `createBaton` (additive; the Node server never calls it). After each POST the Object sets the alarm to `alarmAt(state)`: `since + holdMs` while `held`, none otherwise. On a ring, `planAlarm` says `expire` only if the hold has run out, and `expire` does one kit `pass` by the holder on record with the key `~alarm:<version>`: the head of the queue becomes the holder in state `delivered` (new fence), or the right is released. The queued caller's next `take` is then a claim by the delivered holder: `received`, no hop, same fence. This uses only the kit's public `pass`; the invariants are the kit's. The one thing the kit cannot do here is check "expired" in the same commit as the pass; inside an Object nothing runs between the check and the `pass` (one event at a time), and a wrongly early hand-over could only change who waits, never break one holder, fences or the record. If a lost alarm leaves a hold expired, expiry is decided at the next claim, as before.
- **Delivery lease stays lazy.** A `delivered` right that nobody confirms is taken at the next claim after 10 minutes, as on Node. No alarm for it.
- **Config.** `NOPPERA_THRESHOLD` and `BATON_HOLD_MS` come from `vars`; `wrangler dev --var BATON_HOLD_MS:3000` shortens the hold for a try-out.
- **Dropped on the edge.** The attempts log file and `/api/attempts` (404). The score is still computed on the server, against the stored face.
- **Polling.** `apps/noppera/src/client/poll.ts` is pure: a poll is due when the tab is visible, the last touch was under 10 minutes ago, and 15 seconds have passed since the last refresh. A refresh after the visitor's own action restarts the 15 seconds. Same client on Node and on the edge.

## Budget (Free plan, until 2027-01-29)

Each polled `/api/state` is 1 Worker request plus 1 Object request. A page load is 0 of either (Assets).

| | Worker requests | Object requests |
|---|---|---|
| Visitor-hour, tab open and in use, polling every 15 s | 240 | 240 |
| Plus own actions (about 20 actions, each a POST and a refresh) | about 40 | about 40 |
| **Visitor-hour in total** | **about 280** | **about 280** |
| An abandoned tab (10 minutes, then nothing) | 40 | 40 |
| A fast-forward demo (start, init, 11 alarm rings) | 1 to 2 | about 14 |
| Board of `deploy:web`, tab open and in use, polling every 10 s | 360 | 360 |
| Board of `demo:loop`, same | 360 | 360, plus the loop's alarms (below) |
| An abandoned board tab (10 minutes, then nothing) | 60 | 60 |

**The demo loop.** The Object of `demo:loop` is shared by everyone who watches, so its alarms are counted once, not per visitor. It rings for a step at most once per 6 seconds, only while the last status request is under 60 seconds old. Worst case, someone keeps a board tab open and in use all day: 14,400 alarms, so 14,400 Object requests a day, on top of the polls. A step writes about 5 rows by the store code (state, hop, notice, idempotency, queue change; estimated by reading `store.ts`, not measured): about 72,000 of the 100,000 rows a day on Free. The real ghost and the real baton share that limit. This is the main cost risk of the demo. Unwatched, the loop costs nothing: no alarm, no request. The steps also add hop, notice and idempotency rows that are never deleted (about 3 per step); this is storage growth, 43,000 rows a day in the same worst case, and a reason to keep the loop watched-only. A day over the limit fails the requests until 00:00 UTC; it does not bill.

Not verified: that an alarm ring counts as one Durable Object request and a deleted row as a row written on the Free plan. Both are as read from the pricing page; the dashboard has not been checked after a day of the loop running.

Counting the board in the visitor-hour table: a visitor on `demo:loop` is about 360 Worker requests and 360 Object requests an hour (polls) and shares the loop's alarms. With one visitor on the board, an hour is about 360 + 600 = 960 Object requests (the loop at its average of one step per 6 s is the larger part); visitor-hours a day that fit are about 100 at that rate. Two visitors at once cost 720 plus the same 600. The ghost's 350 visitor-hours a day above assumed no board, so the two share the 100,000: the board adds its own polls and the loop, and the numbers are to be read as shares of one limit.

100,000 ÷ 280 ≈ **350 visitor-hours a day**, for Workers and for Objects alike, because both count one per call. Real use will be well below it: most visits are minutes, and idle tabs stop. A day over the limit fails the further requests until 00:00 UTC; it does not bill.

Duration: a request takes tens of milliseconds, about 0.006 GB-s at 128 MB, so 100,000 requests is about 600 GB-s against 13,000. No Object holds a timer or a WebSocket, so an idle Object can hibernate (10 s after its last event) and is not billed while idle. The worst case, one Object busy all day, is 86,400 s × 0.125 GB ≈ 10,800 GB-s, still under the limit.

SQLite rows (Free: 5 million read and 100,000 written a day). A handover writes about 5 to 8 rows (state, hop, notice, idempotency, app records, the notice's delete), so about 15,000 handovers a day. A ghost state read costs about one row per past reign plus 8. This grows with the life of the real ghost: at 100 reigns, a poll reads about 110 rows, and 5 million rows allows about 45,000 polls a day, which is below the request limit. Known lever, not done: `game.holders` reads every hop; it could use `version + 1`. A per-object hard limit is not needed.

## Correctness Properties (Part B)

- **E1 (Requirement 10.2).** For any sequence of claims, passes and resends, any crash or lost response, and any interleaving, `doStore` keeps INV-1 to INV-8. Test: `packages/kit/test/props/durable-object-store.pbt.test.ts` (`runStoreContract` on the fake storage; moved into the kit, see `.kiro/specs/kit-callers`).
- **E2 (10.3, 10.4).** A commit that fails at any one write leaves the storage as it was; tokens whose ids start alike never see each other's rows. Test: the same file, "all or nothing" and "start alike".
- **E3a (Deploy Baton Requirement 19).** With `BATON_AUTH_SECRETS` set, the forwarded request of a verified team caller goes to the object `team/<token id>` and has, besides its content type, the one internal header `x-baton-caller`; with no token the forwarded request is as E3 says. Test: `apps/edge/test/team-router.test.ts`.
- **E3 (8.1 to 8.6).** Each valid token reaches the Object of exactly that name, once; refusals wake no Object; the forwarded request has only a content type; `/_internal` is never routed; `/batonx` is not Deploy Baton; `/baton` and `/baton/` (with or without `?token=`) are the board page and wake no Object. Test: `apps/edge/test/router.test.ts` (one property over tokens, the rest examples with fake Object stubs).
- **E4 (11.1, 11.2).** The shared logic answers as the Node servers did. Tests: the existing `apps/deploy-baton/test/server.test.ts` and `apps/host/test/host.test.ts` run unchanged through the shared functions; `apps/edge/test/objects.test.ts` runs them in an Object.
- **E5 (15.2 to 15.4).** After any sequence of takes, releases, passes, clock moves and alarms: one holder; hop versions without a gap; a fence belongs to one holder for good; an old fence is stale; no hold is left expired when every alarm rang on time; a delivered holder's take is `received` with the fence `status` showed. Test: `apps/edge/test/lease.pbt.test.ts` (fake clock, `createBaton` on `memoryStore`).
- **E6 (15.1, 15.5).** The alarm time is `since + holdMs` for `held` and none otherwise; an early or repeated ring changes nothing. Tests: `lease.pbt.test.ts` (pure functions) and `objects.test.ts` (the Object).
- **E7 (12.2, 12.3).** Every relative import of the browser build ends in `.js` afterwards and resolves to a file in the build; bare specifiers and other strings are untouched; a file over 25 MiB is reported. Test: `apps/edge/test/assets.pbt.test.ts`.
- **E8 (13.1).** A poll is never due within 15 s of the last refresh, while hidden, or after 10 minutes without a touch, and is due otherwise. Test: `apps/noppera/test/poll.pbt.test.ts`.
- **E9 (14.1 to 14.3).** The demo takes one ring per step, ends with the ghost taken and four notices, erases the copy of the face, and a repeated init changes nothing. Test: `objects.test.ts`.

Not covered by a test, and said so: that `wrangler dev` and the deployed Worker run all of this (the owner's checks with `smoke.mjs`), that the real storage's `list` and `transactionSync` behave as the fake does, and that the alarm rings on time.

## Risks (Part B)

- **Fake versus real storage.** The fake follows the documented interface. A difference would show only on workerd; `smoke.mjs` is the check.
- **Free-plan limits.** Past the daily limit requests fail until 00:00 UTC.
- **A lost alarm** delays a hand-over; the next claim still decides it.
- **Idempotency rows are never deleted** (DynamoDB expires them by TTL). One row per request; small for a demo.
- **Compatibility date and package versions** were set without running `wrangler`; the owner's first `wrangler dev` will say if one is off.
