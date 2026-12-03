# Implementation Plan: Hosting

## Overview

Puts both samples behind one address from one container (`apps/host`). No file under `packages/kit` changes. A task is marked done only when its code and its test are in the repository. The tests of `apps/host` are run by the owner.

## Tasks

- [x] 1. Mountable handlers
  - [x] 1.1 `apps/noppera/server.ts`: export `handleRequest(req, res)`; listen only when run as the main file
    - _Requirements: 1.1, 1.3, 1.4, 1.6_
  - [x] 1.2 `apps/deploy-baton/server.ts`: export `createRequestHandler(options)`; `startServer` listens with it
    - _Requirements: 1.2, 1.3, 1.4, 1.6_
  - [x] 1.3 The apps' existing tests pass unchanged (`apps/deploy-baton/test/server.test.ts` already covers `startServer`)
    - _Requirements: 1.5_

- [x] 2. Host package (`apps/host`)
  - [x] 2.1 `package.json` (`@one-baton/host`), `tsconfig.json`, `vitest.config.ts`; add `apps/host` to `pnpm-lock.yaml` so `--frozen-lockfile` accepts it
    - _Requirements: 6.1, 7.4_
  - [x] 2.2 `server.ts`: `createHostHandler`, `startHost`, `/healthz`, the `/baton` prefix, `HOST` and `PORT` with the exit code 2 for a bad `PORT`
    - _Requirements: 2.1, 2.2, 2.3, 2.6, 3.1, 3.2, 4.1, 4.2, 4.3, 4.4, 4.5, 7.2, 7.3_
  - [x] 2.3 Tests (`apps/host/test/host.test.ts`): the ghost, the baton, the race, `/healthz`, unknown paths, separation
    - _Requirements: 2.4, 2.5, 3.1, 5.3_

- [x] 3. Client and MCP through the prefix
  - [x] 3.1 Read `src/client.ts`: the URL is `BATON_URL` without a trailing slash plus the path, so a prefix works. No change
    - _Requirements: 5.1, 5.2_

- [x] 4. Container
  - [x] 4.1 `Dockerfile` (Node 24 slim, frozen lockfile, `build-site.sh`, non-root, `CMD node apps/host/server.ts`) and `.dockerignore`
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6_
  - [x] 4.2 `apps/host/README.md`: how to run it, the environment variables, the proxy, and that exactly one instance must run
    - _Requirements: 6.5, 6.6_

- [ ] 5. Checkpoint (owner)
  - [ ] 5.1 Run `corepack pnpm --filter @one-baton/host test`, and `corepack pnpm -r test` to confirm the apps are unchanged
  - [ ] 5.2 Build and run the image once, then check `/healthz`, the ghost page and `BATON_URL=…/baton baton status`
