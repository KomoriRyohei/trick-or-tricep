# Implementation Plan: Deploy Baton

## Overview

Sample 2, built on the kit (`.kiro/specs/one-baton-kit`) as it is. No file under `packages/kit` changes; if one seems to need it, stop and report why (Requirement 12.1). A task is marked done only when its code and tests are in the repository and `corepack pnpm -r test` passes.

The hook `deploy-baton-tests-on-save` runs the package's tests on every save under `apps/deploy-baton`, so a half-written module fails its tests. Write a module and its test in the same step, and save the test first when a task has both.

## Tasks

- [x] 1. Package skeleton
  - [x] 1.1 `apps/deploy-baton/package.json` (`@one-baton/deploy-baton`, `type: module`, scripts `dev`, `test`, `typecheck`, `demo`; dependency `@one-baton/kit: workspace:*`; the same dev dependencies as `apps/noppera`), `tsconfig.json` (same settings as noppera, with erasable-syntax-only checking), `vitest.config.ts` (include `test/**/*.test.ts`). `pnpm-workspace.yaml` already covers `apps/*`
    - _Requirements: 12.2, 12.3_
  - [x] 1.2 Check by reading that no file under `packages/kit` is in the change
    - _Requirements: 12.1_

- [x] 2. Core (`src/baton.ts`)
  - [x] 2.1 `normalizeName`, the token id and key checks, `describe` (the pure status mapping, with `leftMs`)
    - _Requirements: 1.6, 2.7, 6.1_
  - [x] 2.2 `createBaton({ now, store })`: the kit with `policy: "directed"`, `maxHold` 30 min, `deliveryLease` 10 min, `maxRetries: 64`, `memoryStore`
    - _Requirements: 3.5, 4.3, 4.5, 12.1_
  - [x] 2.3 `take`: create the token with `payload: { createdBy, createdKey }`, answer `received` to the creating take, otherwise `kit.claim`; map every outcome and error
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.7, 4.2, 4.4, 5.4_
  - [x] 2.4 `pass`: `kit.pass` with the named `to`; map every outcome and error (the kit decides `no-such-token`, `not-holder`, `self-pass`, in that order)
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9_
  - [x] 2.5 `status`: one `store.load`, no change, `no-such-token` for an unknown token
    - _Requirements: 6.1, 6.2, 6.3, 6.4_

- [x] 3. Property tests of the core (`test/baton.pbt.test.ts`)
  - [x] 3.1 The test helpers: a clock the test sets, and a small model of one token (holder, state, since, deadline, queue, recorded answers) written in the test and not taken from the kit
    - _Requirements: 3.5_
  - [x] 3.2 **Property 1: One winner when callers arrive together** (2 to 20 callers, `Promise.all`, any order)
    - **Validates: Requirements 1.1, 1.2, 4.1, 4.2, 4.4, 4.5**
  - [x] 3.3 **Property 2: A resend gives the same answer and changes nothing**, and **Property 3: Always one holder, and the holder is never queued**
    - **Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 1.3, 4.1, 2.1, 2.2, 6.1, 6.2, 6.4**
  - [x] 3.4 **Property 4: The hold limit and the delivery lease** (exact at 30 min and 10 min, minus 1 ms), and **Property 5: Only the holder passes, and a refusal changes nothing**
    - **Validates: Requirements 1.5, 1.7, 3.1, 3.2, 3.3, 3.4, 3.5, 2.1 to 2.9, 1.6**
  - [x] 3.5 Break the code on purpose, one way at a time, and check that the matching test fails: no creating-key check (Property 2), the kit's default `maxRetries` (Property 1), `>` instead of `>=` at a limit (Property 4), anyone takes an expired hold (Property 4), no self-pass check (Property 5), the holder left in the queue after a pass (Property 3). Put the result in a comment at the top of the test file, then restore the code

- [x] 4. Server (`server.ts`)
  - [x] 4.1 `startServer({ port, now, store })` on `127.0.0.1`, default 5180, one store and one core, the three routes, JSON answers, the status codes of Requirement 7.5, body checks (JSON, 4 KB, exactly the expected string keys), a request log with no address and no User-Agent
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 12.4, 12.6_
  - [x] 4.2 Example tests (`test/server.test.ts`, port 0, a set clock): the status codes, a bad body changes nothing, the log has only token, command, name and answer
    - _Requirements: 7.4, 7.5, 7.7_

- [x] 5. CLI (`bin/baton.ts`, `src/cli.ts`)
  - [x] 5.1 `deriveKey` (pure): `--key`, `BATON_KEY`, `gha:<run id>:<command>:<token>:<who>`, else a random key made once per run
    - _Requirements: 8.8, 8.9_
  - [x] 5.2 **Property 6: The key derivation** (`test/key.pbt.test.ts`)
    - **Validates: Requirements 8.8, 9.4, 5.3**
  - [x] 5.3 `run(argv, env, fetch)`: `status`, `take`, `pass`; `--as` over `BATON_AS`; `BATON_URL`; exit codes 0, 1, 2; three tries with the same key when the connection fails; the name is never taken from the machine
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.6, 8.7, 8.9, 8.10, 8.11_
  - [x] 5.4 After `received` or `already-holding`, read the status and exit 0 only if the caller is the holder in the state "held"; otherwise print `lost` and exit 1
    - _Requirements: 8.5_
  - [x] 5.5 Example tests (`test/cli.test.ts`, against a server on port 0): every exit code, `--as` over `BATON_AS`, the key reused on a connection retry, the `lost` case with a resent old take, a CI re-run with the same `GITHUB_RUN_ID` that neither takes nor queues twice
    - _Requirements: 8.2 to 8.9, 5.2_

- [x] 6. GitHub Actions action and README
  - [x] 6.1 `action/action.yml`: a composite action with inputs `token`, `as`, `url`, passed through `env` and not into the script text; it runs `baton take` and fails the job on a non-zero exit; no key input
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.6_
  - [x] 6.2 `test/action.test.ts`: reads `action.yml` and checks the three inputs, the `env` mapping, and that no `${{ inputs.* }}` appears inside the `run` text
    - _Requirements: 9.1, 9.2, 9.6_
  - [x] 6.3 `README.md` of the app: what it is, how to start the server, the CLI, the exit codes, an example workflow (take, deploy, pass with `if: always()`), the note that a name is a label and not authentication, and that the state is memory
    - _Requirements: 9.5, 12.5, 12.6_

- [x] 7. Demo for a split-terminal video
  - [x] 7.1 `demo/race.ts`: `--as`, `--at`, `--token`; wait until `--at`, run the CLI's `take`, print `<name>: received` or `<name>: queued (1)`; exit with the CLI's code
    - _Requirements: 10.1, 10.3_
  - [x] 7.2 A test that starts two `run` takes with `Promise.all` against a server on port 0 and checks exactly one `received` and one `queued (1)`
    - _Requirements: 10.2_
  - [x] 7.3 The two commands for the two terminals in the README (`AT=$(( ($(date +%s) + 5) * 1000 ))`)
    - _Requirements: 10.4_

- [ ] 8. (Optional) Status page
  - [ ] 8.1 `index.html` and `src/page.ts` served at `GET /`: holder, state, time left, queue, re-read every 3 seconds, read only. Erasable syntax only, relative imports with `.ts`
    - _Requirements: 11.1, 11.2, 11.3_
  - [ ] 8.2 An example test that `GET /` returns the page and that the page's script contains no call to `take` or `pass`
    - _Requirements: 11.2_

- [x] 9. Checkpoint
  - `corepack pnpm -r test` passes, and `PBT_RUNS=2000 corepack pnpm -r test` passes (the kit's tests are untouched)
  - `corepack pnpm --filter @one-baton/deploy-baton exec tsc --noEmit` passes
  - `./scripts/guard-privacy.sh` passes
  - The demo prints one `received` and one `queued (1)` in two terminals
  - `git status` shows no change under `packages/kit`
    - _Requirements: 10.2, 12.1, 12.3_

- [ ] 10. Open decision for the owner (not started)
  - A CI re-run reuses `GITHUB_RUN_ID`, so a job that was `queued` gets `queued (1)` again after a re-run even if it has since been passed the token. Decide whether to add `GITHUB_RUN_ATTEMPT` to the derived key (see design.md, Testing Strategy). Do not change the key until the owner decides
    - _Requirements: 8.8_

- [ ] 11. Release: `baton pass <token>` with no name (Requirement 13)
  - [ ] 11.1 Property tests first (`test/baton.pbt.test.ts`): a `release` step in the shared sequence runner and its model (so Properties 2, 3 and 5 also run with releases), and **Property 7: Releasing** (head of the queue, released state, one winner among 2 to 20 simultaneous takers, the releaser's own take, no limits on a released token, `key-reused`)
    - **Validates: Requirements 13.1 to 13.10, 4.1**
  - [ ] 11.2 Core (`src/baton.ts`): `pass(token, from, undefined, key)`; answer `released`; status state `"released"` with `leftMs` 0; no change under `packages/kit`
    - _Requirements: 13.1 to 13.11, 6.1_
  - [ ] 11.3 Server (`server.ts`): `POST /api/pass` accepts `{ token, as, key }` as well as `{ token, as, to, key }` (nothing else). Update `test/server.test.ts`: a body without `to` is now a release and no longer a bad request; add release answers and status codes
    - _Requirements: 7.3, 7.4, 7.5, 13.5_
  - [ ] 11.4 CLI (`src/cli.ts`): `baton pass <token>`; output `released` or `passed to <name>`; `deriveKey` takes the named next holder, and key tests change only the next holder (`test/key.pbt.test.ts`, Property 6); `lost: you released it` for the releaser's take (8.12). Update `test/cli.test.ts`: a pass without a name is no longer wrong use (exit 2); add the release examples
    - _Requirements: 8.1, 8.6, 8.8, 8.12, 8.13, 13.1 to 13.6_
  - [ ] 11.5 README: the CI example ends with `baton pass deploy:web` (no name) under `if: always()`, and uses a name per run (`ci:web-<run id>`); the release rows in the tables; the limit of a name that released
    - _Requirements: 9.5, 13.4_
  - [ ] 11.6 Checkpoint: tests, `tsc --noEmit`, `PBT_RUNS=2000`, and `git status` shows no change under `packages/kit`
    - _Requirements: 12.1_
