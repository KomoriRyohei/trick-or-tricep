# Requirements Document

## Introduction

Hosting puts both samples of One Baton Kit, the Faceless Ghost and Deploy Baton, behind one public HTTPS address from one container. It adds a small host process that mounts the two existing request handlers, a Dockerfile, and tests. It adds no feature to either sample and does not change `packages/kit`.

The app itself speaks plain HTTP. HTTPS, which the browser needs before it lets the ghost use the camera, is the job of a TLS-terminating proxy in front of the container. This spec contains no TLS code.

The state of both samples is memory inside the process (`memoryStore`). Two processes would be two separate worlds, each with its own ghost and its own holders, so the host must run as **exactly one instance**. That is a requirement of deployment (Requirement 6), not a detail.

The host is a `@one-baton/host` workspace package in `apps/host`. It is TypeScript only, run directly by Node 24 with no build step.

## Glossary

- **Host**: `apps/host/server.ts`, the one HTTP server that serves both samples
- **Ghost**: the Faceless Ghost, `apps/noppera`
- **Baton**: Deploy Baton, `apps/deploy-baton`
- **Handler**: a function `(req, res)` that answers one HTTP request and does not listen on a port
- **Prefix**: `/baton`. The Baton is served under it, so its `/api/take` is `/baton/api/take` on the host
- **Proxy**: the TLS-terminating reverse proxy or load balancer in front of the container

## Requirements

### Requirement 1: Each sample can be mounted and still runs alone

**User Story:** As the owner, I want each sample to expose a request handler, so that a host can mount it without either sample changing how it behaves on its own.

#### Acceptance Criteria

1. THE Ghost's `server.ts` SHALL export `handleRequest(req, res)`, which answers one request and does not listen.
2. THE Baton's `server.ts` SHALL export `createRequestHandler(options)`, which returns a handler with its own baton and store and does not listen. `startServer` SHALL listen with it.
3. WHEN `node server.ts` is run in `apps/noppera` or `apps/deploy-baton`, THE server SHALL listen as before: the same command, the same default port (5173 and 5180), `127.0.0.1`, the same `PORT` variable and the same output.
4. WHEN a file imports either `server.ts`, THE module SHALL NOT start listening.
5. THE existing tests of both apps SHALL pass unchanged.
6. NO behavior of either handler SHALL change: same paths, same status codes, same bodies.

### Requirement 2: One server, two apps

**User Story:** As a visitor, I want the ghost at the root of the address, and as a developer, I want Deploy Baton under a prefix on the same address.

#### Acceptance Criteria

1. THE Host SHALL serve the Ghost for every path that is not `/healthz` and not under the Prefix: its pages, `/api/*`, `/src/*`, `/mediapipe/*` and `/models/*`.
2. THE Host SHALL answer `GET /baton` and `GET /baton/` with the read-only board page of the Baton (deploy-baton Requirement 11) and serve its script under `/board/`. THE Host SHALL serve the Baton for every other path that begins with `/baton/`, with the Prefix removed and the query string kept. `/baton/api/take` reaches the Baton's `/api/take`.
3. THE Host SHALL NOT treat a path that only begins with the same letters, such as `/batonx`, as under the Prefix.
4. THE two apps SHALL NOT see each other's paths: `/api/take` on the host is the Ghost's (an unknown path, so 404), and `/baton/` is the Baton's (404 in its own JSON), never the Ghost's page.
5. A path that no app knows SHALL be answered 404 by the app that was routed to.
6. THE Host SHALL create exactly one Baton handler, so there is one baton and one store for the life of the process. The Ghost is a single module-level game.

### Requirement 3: Health check

**User Story:** As the platform that runs the container, I want a cheap health check, so that I can tell the process is up.

#### Acceptance Criteria

1. WHEN a `GET /healthz` arrives, THE Host SHALL answer 200 with the body `ok`, without calling either app.
2. THE answer SHALL NOT depend on the state of either app.

### Requirement 4: Listening

**User Story:** As the owner, I want the host to listen where a container needs it, and nowhere wider by default.

#### Acceptance Criteria

1. THE Host SHALL listen on `HOST` (default `127.0.0.1`) and `PORT` (default `8080`). A container sets `HOST=0.0.0.0`.
2. IF `PORT` is not a whole number from 0 to 65535, THEN THE Host SHALL print the reason and exit with code 2 without listening.
3. THE Host SHALL speak plain HTTP and SHALL contain no TLS code.
4. Importing the Host's module (the tests do) SHALL NOT start listening.
5. THE Host SHALL NOT log an address, a User-Agent or a header. (The apps' own logging rules are not changed.)

### Requirement 5: The CLI and the MCP server work through the prefix

**User Story:** As a person at a terminal, a CI job, or an agent, I want `BATON_URL=http://host:port/baton` to work.

#### Acceptance Criteria

1. THE client (`apps/deploy-baton/src/client.ts`) SHALL build each request URL as the `BATON_URL` value, without a trailing slash, followed by the path (`/api/take`). A `BATON_URL` that has a path therefore reaches `/baton/api/take`.
2. A prefix in `BATON_URL` SHALL be changed in the client only if it breaks a request. (Checked by reading: it does not, so the client does not change.)
3. THE Host's tests SHALL send `take` and `status` to `/baton/api/...`, the same requests the client sends.

### Requirement 6: One container, one instance

**User Story:** As the owner, I want the deployment to put both samples on one public HTTPS address from one container tonight.

#### Acceptance Criteria

1. THE repository SHALL have a `Dockerfile` at its root, based on Node 24 slim, that installs with `corepack pnpm install --frozen-lockfile`.
2. THE Dockerfile SHALL run `scripts/build-site.sh` while building, so that the face model and the MediaPipe wasm are inside the image and served from our own origin. The image has `curl` and `npm` for it.
3. THE image SHALL run `node apps/host/server.ts` with `HOST=0.0.0.0` and `PORT=8080`, as a non-root user. The sources run as TypeScript directly: there is no build step for them.
4. A `.dockerignore` SHALL keep `node_modules`, `dist`, `.git`, `docs` and Markdown files out of the build context.
5. THE deployment SHALL run exactly one instance of the container, with no autoscaling and no rolling overlap that serves traffic from two at once. The state is memory: a restart empties it, and a second instance would hold a second, separate ghost and set of batons. The README of the host and the Dockerfile SHALL say so.
6. THE proxy SHALL send plain HTTP to port 8080 and SHALL use `/healthz` for the health check.
7. NO AWS resource is created by this spec.

### Requirement 7: Nothing else changes

**User Story:** As the owner, I want the promises of the kit and the privacy rules to stay as they are.

#### Acceptance Criteria

1. NOTHING under `packages/kit` SHALL change.
2. THE Host SHALL NOT read, store or log a request body, an address or a User-Agent. It forwards the request as it is.
3. THE Host SHALL NOT add a rule of its own to either sample, and SHALL NOT add a route other than `/healthz`.
4. ALL new code SHALL be erasable TypeScript, with relative imports that end in `.ts`.

---

# Part B: Cloudflare Workers and Durable Objects (first choice; Part A above is the fallback)

## Introduction (Part B)

Part B hosts both samples on Cloudflare's free plan: a Worker routes requests, Workers Static Assets serves the pages, and one SQLite-backed Durable Object per baton holds the state. It adds `apps/edge` (`@one-baton/edge`). It does not change `packages/kit`, and Part A (the container, `apps/host`) stays as the fallback. The budget to hold until 2027-01-29 is Workers 100,000 requests a day, Durable Objects 100,000 requests a day and 13,000 GB-s a day.

## Glossary (Part B)

- **Worker**: `apps/edge/src/worker.ts`, the entry. It runs only for `/api/*`, `/baton`, `/baton/*` and `/healthz`.
- **Object**: a Durable Object. `GhostObject` holds a ghost token; `BatonObject` holds a Deploy Baton token. One object per token, `idFromName(token id)`.
- **Assets**: Workers Static Assets, built into `dist/edge` by `scripts/build-edge.sh`.
- **Request logic**: the function from (method, path, query, body) to (status, json) that the Node servers and the Worker share.
- **Hold alarm**: the Object's alarm, set for the end of a Deploy Baton hold.

## Requirements (Part B)

### Requirement 8: Same routing as the host

**User Story:** As a visitor, I want the same addresses on the edge as on the container.

#### Acceptance Criteria

1. `GET /healthz` SHALL answer 200 `ok` from the Worker without waking an Object.
2. `/baton` and every path that begins with `/baton/` SHALL reach Deploy Baton with the prefix removed and the query kept. `/batonx` SHALL NOT.
3. `/api/*` SHALL reach the ghost. Every other path SHALL be answered from Assets, so an unknown path is 404.
4. A request that is refused without any state (a body of the wrong shape or too large, an unknown path, a token that is not a token id, a demo token that is not the player's own) SHALL be answered by the Worker and SHALL NOT cost an Object request.
5. The Worker SHALL pass on only the path, the query, and the body with its content type. It SHALL NOT pass, store or log an address or a User-Agent.
6. NO path under `/_internal` SHALL be routed to an Object.

### Requirement 9: One Object per baton

**User Story:** As the owner, I want the platform's "one object per id" to be the place where a baton is decided.

#### Acceptance Criteria

1. A Deploy Baton token SHALL be handled by the Object `BATON.idFromName(token id)`. Each token (`deploy:web`) is its own Object.
2. The real ghost `noppera` SHALL be one Object, and each demo ghost (`demo-<me>-<n>`) SHALL be its own Object.
3. The Objects SHALL be SQLite-backed (`new_sqlite_classes`), as the free plan requires.
4. The kit's `rev` condition and idempotency keys SHALL stay in force inside the Object. The Object's single-threadedness is not relied on for the invariants.

### Requirement 10: A store over the Object's storage

**User Story:** As a developer, I want a `BatonStore` over Durable Object storage that passes the kit's contract.

#### Acceptance Criteria

1. THE `doStore` SHALL implement `BatonStore` over a small storage interface (`get`, `put`, `delete`, `list`, `transactionSync`) that the Object's `ctx.storage` satisfies as it is.
2. THE `doStore` SHALL pass `runStoreContract` (INV-1 to INV-8), run in Node against an in-memory fake of that interface.
3. One `commit` SHALL be one `transactionSync`: every condition is read and everything is written, or nothing is. A failure at any write SHALL leave no change.
4. Ids from outside SHALL be percent-encoded in keys, so that one token's rows are never read as another's.

### Requirement 11: The request logic is shared

**User Story:** As the owner, I want one answer for one request, whichever host runs it.

#### Acceptance Criteria

1. THE Node servers and the Worker SHALL call the same function for each sample (`apps/deploy-baton/src/api.ts`, `apps/noppera/src/http/api.ts`). Routing and `node:http` / `node:fs` stay in the Node servers.
2. NO behaviour of the Node servers SHALL change: same paths, status codes and bodies. Their tests SHALL pass unchanged.
3. What cannot exist on Workers SHALL be replaced: `process.env` by the Worker's `vars`; the attempts log file by nothing (it is dropped on the edge, and `/api/attempts` is 404); the in-memory fast-forward offsets, demo counter and names by the Object's storage; timers by the Object's alarm.

### Requirement 12: Static files without Worker requests

**User Story:** As the owner, I want a page load to cost no Worker request.

#### Acceptance Criteria

1. THE pages, modules, model and wasm SHALL be served by Assets. `run_worker_first` SHALL list only the API paths and `/healthz`.
2. THE build SHALL write browser TypeScript as `.js` (types stripped, relative specifiers and the script tag rewritten), so that every module has a JavaScript content type.
3. THE build SHALL fail if a file is over the Static Assets limit (25 MiB), if an import points at a file that is not in the build, or if the model or the wasm is missing.
4. NO video or image SHALL leave the browser (unchanged). The model and wasm are served from our own origin.

### Requirement 13: A polling budget

**User Story:** As the owner, I want the free plan to last until 2027-01-29.

#### Acceptance Criteria

1. THE page SHALL ask for the state at most every 15 seconds, only while the tab is visible, and SHALL stop after 10 minutes without a touch and start again on the next touch. This applies on every host.
2. THE page SHALL refresh right after the visitor's own actions.
3. NO WebSocket SHALL be accepted by an Object, and NO Object SHALL use `setTimeout` or `setInterval`.
4. THE design SHALL show the budget in requests per visitor-hour and visitor-hours per day.
5. THE board at `/baton` SHALL ask for the status at most every 10 seconds, under the same visible and idle rules as the ghost's page.
6. THE demo loop of `demo:loop` (deploy-baton Requirement 18) SHALL run only while someone is watching: the Object sets an alarm only if the last status request was less than 60 seconds ago, at most one alarm per 6 seconds. An unwatched Object SHALL have no alarm. The design SHALL count the loop's Object requests and written rows in the budget, with its worst case (a tab kept open all day).

### Requirement 14: The ghost's demo by alarm

**User Story:** As a visitor, I want the fast-forward demo to work on the edge.

#### Acceptance Criteria

1. THE demo SHALL be the same steps as on Node (`DEMO_STEPS`), run one step per alarm ring in the demo ghost's own Object.
2. A step SHALL have a fixed idempotency key, so an alarm the platform retries answers what it answered.
3. WHEN the demo ends, THE copy of the player's face kept for it SHALL be erased.
4. THE real ghost SHALL never receive a fake try (unchanged).

### Requirement 15: The hold alarm (Deploy Baton)

**User Story:** As a team, I want an expired hold to move on by itself.

#### Acceptance Criteria

1. WHILE someone holds a token, THE Object SHALL have an alarm at the end of the hold (`since + holdMs`), and no alarm otherwise.
2. WHEN it rings and the hold has run out, THE Object SHALL do what the next `take` would do, through the kit's `pass` only: the head of the queue becomes the holder (state `delivered`, a new fence), or with an empty queue the right is released.
3. THE old holder's fence SHALL be stale. Fences SHALL never repeat for another holder. There SHALL never be two holders.
4. THE queued caller's later `take` SHALL be `received` with the same fence as `status` showed, never a second one.
5. A lost or late alarm SHALL change nothing but the wait: expiry is still decided at the next claim.
6. THE Node server SHALL NOT change: its expiry stays lazy.

### Requirement 16: Configuration

**User Story:** As the owner, I want the settings in `wrangler.jsonc`.

#### Acceptance Criteria

1. `wrangler.jsonc` SHALL set `name` `one-baton-kit`, a recent `compatibility_date`, `nodejs_compat`, `workers_dev: true`, the assets directory and binding, the two Object bindings and the `new_sqlite_classes` migration, and `vars` for the threshold (60) and the hold time (10 minutes). Keys SHALL follow the Cloudflare docs.
2. THE threshold and hold time SHALL be read from the Worker's `vars`. A bad value SHALL be refused, not turned into NaN.
3. `package.json` SHALL have `dev` (`wrangler dev --port 8787`), `deploy` (build, then `wrangler deploy`) and `test` (vitest, Node).

### Requirement 17: Nothing else changes

#### Acceptance Criteria

1. NOTHING under `packages/kit` SHALL change.
2. NO AWS or Cloudflare resource is created by this spec. The owner runs `wrangler`.
3. ALL new code SHALL be erasable TypeScript, with relative imports that end in `.ts`.
4. `infra/aws` and the container SHALL stay as the fallback.
