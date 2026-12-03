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
2. THE Host SHALL serve the Baton for the path `/baton` and for every path that begins with `/baton/`, with the Prefix removed and the query string kept. `/baton/api/take` reaches the Baton's `/api/take`.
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
