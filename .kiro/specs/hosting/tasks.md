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

- [x] 5. Checkpoint (owner)
  - [x] 5.1 Run `corepack pnpm --filter @one-baton/host test`, and `corepack pnpm -r test` to confirm the apps are unchanged
  - [x] 5.2 Build and run the image once, then check `/healthz`, the ghost page and `BATON_URL=…/baton baton status` (done on December 3: built, run on port 18080, the ghost's e2e and a two-callers race passed against it)
  - The container has never been deployed anywhere (`infra/aws` is a fallback script that was never run)

---

# Part B tasks: Cloudflare Workers and Durable Objects

A task is marked done only when its code and its test are in the repository. The owner runs `pnpm install`, the tests, `wrangler dev` and the smoke test; nothing below has been run.

- [x] 6. Shared request logic
  - [x] 6.1 `apps/deploy-baton/src/api.ts` (`planBaton`, `handleBaton`); `server.ts` calls it. Existing tests unchanged
    - _Requirements: 11.1, 11.2_
  - [x] 6.2 `apps/noppera/src/http/api.ts` (`planGhost`, `handleGhost`, `GhostPorts`), `src/game/demo.ts` (`DEMO_STEPS`); `server.ts` calls them
    - _Requirements: 11.1, 11.2, 11.3, 14.1_
  - [x] 6.3 `baton.expire` (additive)
    - _Requirements: 15.2, 15.6_ · test: `apps/edge/test/lease.pbt.test.ts`

- [x] 7. Store
  - [x] 7.1 `apps/edge/src/storage.ts`, `store.ts` (`doStore`)
    - _Requirements: 10.1, 10.3, 10.4_ · tests: `store.pbt.test.ts` (contract, all or nothing, ids that start alike)
  - [x] 7.2 The kit's `runStoreContract` passes on the fake storage
    - _Requirements: 10.2_ · test: `store.pbt.test.ts`

- [x] 8. Objects and Worker
  - [x] 8.1 `router.ts`
    - _Requirements: 8.1 to 8.6, 9.1, 9.2_ · test: `router.test.ts`
  - [x] 8.2 `baton-object.ts`, `lease.ts` (the hold alarm)
    - _Requirements: 9.4, 15.1 to 15.5_ · tests: `lease.pbt.test.ts`, `objects.test.ts`
  - [x] 8.3 `ghost-object.ts` (demo by alarm, cross-object init), `worker.ts`, `config.ts`
    - _Requirements: 9.2, 14.1 to 14.4, 16.2_ · test: `objects.test.ts`

- [x] 9. Static files
  - [x] 9.1 `build/assets.ts`, `build/build.ts`, `scripts/build-edge.sh`
    - _Requirements: 12.1 to 12.4_ · test: `assets.pbt.test.ts`

- [x] 10. Polling budget
  - [x] 10.1 `apps/noppera/src/client/poll.ts`, used by `main.ts`
    - _Requirements: 13.1, 13.2_ · test: `apps/noppera/test/poll.pbt.test.ts`
  - [x] 10.2 The budget in the design
    - _Requirements: 13.4_

- [x] 11. Config and docs
  - [x] 11.1 `wrangler.jsonc`, `package.json`, `tsconfig*.json`, `vitest.config.ts`
    - _Requirements: 16.1, 16.3_
  - [x] 11.2 `smoke.mjs`, `apps/edge/README.md`, `docs/why-durable-objects.md`, root README, steering
    - _Requirements: 17.4_

- [ ] 12. Checkpoint (owner)
  - [x] 12.1 `corepack pnpm install`, then `corepack pnpm -r test`
  - [x] 12.2 `./scripts/build-site.sh`, then `bash scripts/build-edge.sh` (the public Worker serves the built files)
  - [x] 12.3 In `apps/edge`: `corepack pnpm dev -- --var BATON_HOLD_MS:3000`, then `node smoke.mjs http://127.0.0.1:8787` (the root README: the alarm hand-over was checked on `wrangler dev` with a short hold)
  - [x] 12.4 `corepack pnpm typecheck` in `apps/edge`, and the ghost's e2e (`apps/noppera/e2e/solo.mjs`) against `wrangler dev`. Both typechecks pass, and the e2e passes in English and Japanese against `wrangler dev`
  - [x] 12.5 `corepack pnpm deploy` (when the owner says OK), then `SMOKE_SKIP_ALARM=1 node smoke.mjs <workers.dev URL>` (https://one-baton-kit.one-baton-edge.workers.dev; the alarm part has NOT run on the deployed Worker with its 10-minute hold)
  - [ ] 12.6 Break each of E1, E3, E5, E7, E8 once on purpose and see its test fail (not done: the tests pass, but none of the five has been broken on purpose and seen to fail)
  - [x] 12.7 After the board change: `bash scripts/build-edge.sh` and deploy again, then open `/baton` on the public address (owner). The owner looked at the board in a browser at 390 px and 1440 px on the deployed Worker (https://one-baton-kit.one-baton-edge.workers.dev/baton). That was the board before the second review round; after it, `/`, `/baton` and `/baton?token=demo:loop` were looked at again at 390x844 (device emulation) and 1440x900: no console error, no 404, the demo target moves (fence rises, queue, an expiry). Not looked at: a real phone

- [x] 13. Board polling and the demo loop in the budget (Requirements 13.5, 13.6). Tested, deployed, and looked at in device emulation
  - [x] 13.1 `apps/deploy-baton/src/board.ts` `POLL_MS` 10 s
    - _Requirements: 13.5_ · test: `apps/deploy-baton/test/board.pbt.test.ts`
  - [x] 13.2 `apps/edge/src/baton-object.ts` drives `demo:loop` (alarm only while watched, at most one per 6 s); the refusal of writes to `demo:*` is in the shared `apps/deploy-baton/src/api.ts`, so the router answers it before any object without a change of its own
    - _Requirements: 13.6_ · tests: `apps/edge/test/objects.test.ts`, `router.test.ts`
  - [x] 13.3 The budget in `design.md` and `apps/edge/README.md` (the row counts are estimates from the store code, not measured)
    - _Requirements: 13.4_

- [ ] 14. Break it on purpose, the new ones (not done)
  - [ ] 14.1 Let the alarm re-arm after 60 s of silence, and see `objects.test.ts` fail. Let a `demo:loop` write reach the object, and see `router.test.ts` fail
    - _Requirements: 13.6_

- [ ] 15. Owner: check in the Cloudflare dashboard, after a day with the loop watched, that the Object request count and rows written are as the design estimates (the demo target itself was looked at in device emulation; the dashboard was not)
    - _Requirements: 13.6_
