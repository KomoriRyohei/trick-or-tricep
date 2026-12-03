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
  - [x] 2.2 `createBaton({ now, store })`: the kit with `policy: "directed"`, `maxHold` the configurable hold time (`holdMs`, default 10 min, Requirement 17), `deliveryLease` 10 min, `maxRetries: 64`, `memoryStore`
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
  - [x] 3.4 **Property 4: The hold limit and the delivery lease** (exact at the hold time and at 10 min, minus 1 ms; the tests set the hold time explicitly, and the default is 10 min), and **Property 5: Only the holder passes, and a refusal changes nothing**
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

- [x] 8. Board at `/baton` (was the optional status page; read only, on both hosts). Written and tests added; the tests have not been seen to run yet, and the page has not been looked at in a browser (owner)
  - [x] 8.1 `src/board.ts` (`boardView`, `pollDue`, `spanText`), `src/board-client.ts`, `src/board-page.ts` (`boardPage`): holder or free, fence, time held, time left as draining ink, queue in order, re-read every 10 seconds while visible (5 until the second review round), stop when hidden and after 10 minutes without a touch. Erasable syntax only, relative imports with `.ts`
    - _Requirements: 11.1 to 11.6_
  - [x] 8.2 Serving: `apps/edge/src/router.ts` and `apps/host/server.ts` return the page for `/baton` and `/baton/` (with or without `?token=`); the script as `/board/*.js` (`apps/edge/build/assets.ts` for the edge, stripped on request on the host). The JSON API is unchanged
    - _Requirements: 11.1, 11.2_
  - [x] 8.3 **Property 12: The board shows what the baton says** (`test/board.pbt.test.ts`), the routing examples in `apps/edge/test/router.test.ts` and `apps/host/test/host.test.ts`: the page has no control that writes
    - **Validates: Requirements 11.1 to 11.6**
  - [ ] 8.4 Break it and check (the owner): show the holder of a released token, drop the age from `leftMs`, add a button to the page. Each must make `board.pbt.test.ts` fail

- [x] 9. Checkpoint
  - `corepack pnpm -r test` passes, and `PBT_RUNS=2000 corepack pnpm -r test` passes (the kit's tests are untouched)
  - `corepack pnpm --filter @one-baton/deploy-baton exec tsc --noEmit` passes
  - `./scripts/guard-privacy.sh` passes
  - The demo prints one `received` and one `queued (1)` in two terminals
  - `git status` shows no change under `packages/kit`
    - _Requirements: 10.2, 12.1, 12.3_

- [x] 10. Decision for the owner: closed
  - A CI re-run reuses `GITHUB_RUN_ID`, so a job that was `queued` got `queued (1)` again after a re-run even if it had since been passed the token. The owner decided: add `GITHUB_RUN_ATTEMPT` to the derived key when it is set. The change is written in Requirement 8.8, 8.14 and 8.15, and in Property 6, and is built in task 16
    - _Requirements: 8.8, 8.14, 8.15_

- [x] 11. Release: `baton pass <token>` with no name (Requirement 13)
  - [x] 11.1 Property tests first (`test/baton.pbt.test.ts`): a `release` step in the shared sequence runner and its model (so Properties 2, 3 and 5 also run with releases), and **Property 7: Releasing** (head of the queue, released state, one winner among 2 to 20 simultaneous takers, the releaser's own take, no limits on a released token, `key-reused`)
    - **Validates: Requirements 13.1 to 13.10, 4.1**
  - [x] 11.2 Core (`src/baton.ts`): `pass(token, from, undefined, key)`; answer `released`; status state `"released"` with `leftMs` 0; no change under `packages/kit`
    - _Requirements: 13.1 to 13.11, 6.1_
  - [x] 11.3 Server (`server.ts`): `POST /api/pass` accepts `{ token, as, key }` as well as `{ token, as, to, key }` (nothing else). Update `test/server.test.ts`: a body without `to` is now a release and no longer a bad request; add release answers and status codes
    - _Requirements: 7.3, 7.4, 7.5, 13.5_
  - [x] 11.4 CLI (`src/cli.ts`): `baton pass <token>`; output `released` or `passed to <name>`; `deriveKey` takes the named next holder, and key tests change only the next holder (`test/key.pbt.test.ts`, Property 6); `lost: you released it` for the releaser's take (8.12). Update `test/cli.test.ts`: a pass without a name is no longer wrong use (exit 2); add the release examples
    - _Requirements: 8.1, 8.6, 8.8, 8.12, 8.13, 13.1 to 13.6_
  - [x] 11.5 README: the CI example ends with `baton pass deploy:web` (no name) under `if: always()`, and uses a name per run (`ci:web-<run id>`); the release rows in the tables; the limit of a name that released
    - _Requirements: 9.5, 13.4_
  - [x] 11.6 Checkpoint: tests, `tsc --noEmit`, `PBT_RUNS=2000`, and `git status` shows no change under `packages/kit`
    - _Requirements: 12.1_

## Humans and AI agents: the fence, the MCP server, and the re-run (Requirements 14 to 16, 8.8)

The rule for every task below: write the tests first, never weaken one, keep `packages/kit` untouched, and run nothing on AWS. The order matters: the fence (12) changes the answers that the client (14), the MCP tools (15) and the demo depend on.

- [x] 12. The fencing number and `lost` in the core (Requirements 15.1 to 15.6)
  - [x] 12.1 Tests first. Update the existing expectations that change: in `test/baton.pbt.test.ts` the model gains the fence, `received` and `already-holding` answers carry `fence`, and a resend of one whose caller no longer holds the token is `lost`; in `test/server.test.ts` the new answers and `GET /api/check`. Add `test/fencing.pbt.test.ts` with **Property 8: The fencing number** (never decreases, up by one exactly when the holder changes, never the same fence for two callers, `lost` for a stale resend, `check` current if and only if holder, "held" and current)
    - **Validates: Requirements 15.1, 15.2, 15.3, 15.4, 15.5**
  - [x] 12.2 Core (`src/baton.ts`): `fence` in the status and take answers; step 4 of `take` (read the token again, `fence` or `lost`); `check`; the type `CheckAnswer`. No change under `packages/kit`
    - _Requirements: 5.2, 5.4, 6.1, 15.1 to 15.5_
  - [x] 12.3 Server (`server.ts`): `GET /api/check?token=&as=&fence=`; `lost` and `stale` are 409; the log line for `check` keeps only the command, token, name and answer
    - _Requirements: 7.3, 7.5, 7.7, 15.6_

- [x] 13. The guard and the example deploy (Requirements 15.9 to 15.11)
  - [x] 13.1 `test/fencing.pbt.test.ts`: **Property 9: The guard never accepts an older number**, including the part that runs on real sequences from the core and the part that runs the example deploy with an in-memory `io`
    - **Validates: Requirements 15.9, 15.10**
  - [x] 13.2 `src/fence.ts`: `acceptFence(highest, fence)`, pure
    - _Requirements: 15.9_
  - [x] 13.3 `demo/deploy.ts`: `deploy(args, io)` and the script on a file (default `dist/deploy-baton/<target>.fence`); `refused: stale fence <n> (highest accepted <m>)` with exit 1
    - _Requirements: 15.10_
  - [x] 13.4 README: the stale-holder demo (alice takes, passes to bob, bob takes and deploys with his fence, alice's late deploy with her older fence is refused), and the limits of fencing (the guard sees the newer number only when it arrives; run `baton check` before acting; the memory store restarts at 0; the guard's update must be atomic)
    - _Requirements: 15.11_

- [x] 14. One HTTP client, and the CLI on top of it (Requirements 8.3, 8.5, 15.7, 15.8)
  - [x] 14.1 Tests first (`test/cli.test.ts`): `received (fence N)`, `already holding (fence N)`, `lost` with no second request, `baton status` with a `fence:` line, `baton check` exit codes 0, 1 and 2, `GITHUB_OUTPUT` gets `fence=<n>` (with an injected append function), and the exact lines are the ones the MCP tools return (a shared `src/lines.ts`)
    - _Requirements: 8.3, 8.5, 15.7, 15.8_
  - [x] 14.2 `src/client.ts` (`createClient`: status, take, pass, check; 3 tries with the same body) and `src/lines.ts` (`formatTake`, `formatPass`, `formatStatus`, `formatCheck`). Move the HTTP code out of `src/cli.ts` without changing what the CLI does
    - _Requirements: 8.7, 8.9, 14.2_
  - [x] 14.3 `src/cli.ts`: use the client and the lines; add `baton check <token> --fence <n>`; remove the second status request; write `fence=<n>` to `GITHUB_OUTPUT`
    - _Requirements: 8.1, 8.3, 8.5, 15.7, 15.8_
  - [x] 14.4 Action: `id` on the step and `outputs: fence` in `action/action.yml`, and update `test/action.test.ts` (the three inputs are unchanged and still no input in the script text; the output exists)
    - _Requirements: 9.7_
  - [x] 14.5 Update `demo/race.ts` and `test/race.test.ts` for the new line (`alice: received (fence 0)`)
    - _Requirements: 10.2_

- [x] 15. The MCP server (Requirement 14)
  - [x] 15.1 Tests first: `test/mcp-tools.test.ts` (the examples listed in design.md, Testing Strategy), including that an `as` in the arguments never changes the name sent, `at` with an injected clock and sleep, and `createTools` throwing for an invalid name; `test/config.test.ts` (the `mcp.json` entry and `autoApprove`, the steering file)
    - _Requirements: 14.3, 14.5 to 14.11, 14.14, 14.15_
  - [x] 15.2 `package.json`: add `@modelcontextprotocol/sdk` and `zod` to `dependencies` (the owner runs `pnpm install`)
    - _Requirements: 14.13_
  - [x] 15.3 `src/mcp-tools.ts`: `createTools(deps)` with the four handlers (arguments checked as `unknown`, the name always `deps.as`, the key, `at`, the extra status read for `queued` and `lost`, `holding`, `isError`)
    - _Requirements: 14.2, 14.3, 14.5 to 14.11_
  - [x] 15.4 `bin/mcp.ts`: the only file that imports the SDK; `BATON_AS` and `BATON_URL`; exit 2 on stderr if `BATON_AS` is invalid; register the four tools with `zod` shapes; stdio transport; nothing else on stdout. Confirm the SDK calls against the installed version
    - _Requirements: 14.1, 14.4, 14.11, 14.12_
  - [x] 15.5 Create `.kiro/settings/mcp.json` (the entry of Requirement 14.14) and `.kiro/steering/deploy-baton.md` (the text in design.md). The agent is not allowed to write under `.kiro/settings/`, so the owner created `mcp.json` from design.md ("Kiro registration"); the steering file was written by the agent
    - _Requirements: 14.14, 14.15_

- [ ] 16. Every kind of caller, and the re-run (Requirements 16 and 8.8). Open: 16.4 is not finished
  - [x] 16.1 Tests first: `test/mixed.pbt.test.ts` with **Property 10: Every kind of caller, one right** (MCP handlers, `run` of the CLI, and the core directly, on one store, at the same moment and in mixed sequences), and in `test/key.pbt.test.ts` the attempt for **Property 6** (changing only `GITHUB_RUN_ATTEMPT` changes the key; the same run and attempt keep it; no attempt works as before)
    - **Validates: Requirements 14.2, 14.3, 14.6, 16.1, 16.2, 16.3, 16.4, 4.1, 8.14, 8.15**
  - [x] 16.2 `src/cli.ts` `deriveKey`: put `GITHUB_RUN_ATTEMPT` (when set) in the hashed JSON object; update the existing key tests only where the hash input changed
    - _Requirements: 8.8, 8.14, 8.15_
  - [x] 16.3 README: the three-way race (a human CLI, a CI-like name, and the Kiro agent calling `baton_take` with `at`), with the prompt to say to the agent; how to register the MCP server in Kiro; the re-run now gets through
    - _Requirements: 16.5, 8.14_
  - [ ] 16.4 *Not finished: `docs/break-it.md` records the breaks of the stale resent `received`, `check` (who, number), the guard (older number, forgotten number) and the attempt in the key, and they were caught. Not recorded: the fence counted by hand instead of the version, and an `as` argument changing the name (Property 10). No comment about this is at the top of the test files.* Break it and check, one way at a time, and put the result in a comment at the top of the test file as in task 3.5: give the fence from a recorded answer without reading the token (Property 8), count the fence by hand instead of the version (Property 8), accept a lower number in the guard (Property 9), let an `as` argument change the name (Property 10), leave the attempt out of the key (Property 6)
    - _Requirements: 15.4, 15.9, 14.3, 8.14_
  - [x] 16.5 Checkpoint (ticked on the owner's word; the three-way race with Kiro is `docs/kiro/06-three-way-race-kiro-agent-wins.png`): `corepack pnpm -r test`, `PBT_RUNS=2000`, `tsc --noEmit`, `./scripts/guard-privacy.sh`, `git status` shows nothing changed under `packages/kit`, and one three-way race run by hand with Kiro
    - _Requirements: 12.1, 16.5_

## The holder's lease (Requirement 17)

The rule for every task below: no change under `packages/kit`. The expiry is the kit's `maxHold`; the core only answers correctly about it and, for an empty queue, asks the kit to release the expired hold.

- [x] 17. The holder's lease
  - [x] 17.1 Spec: Requirement 17 and the changed 1.7, 3.1 and 15.4 in `requirements.md`; "The holder's lease" and Property 11 in `design.md`
    - _Requirements: 17.1 to 17.8_
  - [x] 17.2 Tests first. `test/lease.pbt.test.ts`: **Property 11: the lease** (one holder; every earlier fence stale to `check` and `acceptFence`; fences never down and never repeated; the head of the queue is next). `test/lease.test.ts`: the default of 10 minutes, `holdMs`, `BATON_HOLD_MS` valid and invalid (including the server process exiting 2), the old holder's answers, the empty-queue newcomer, a resend after an expiry. `apps/host/test/host.test.ts`: `holdMs` passed through. Existing tests changed because the spec changed: `baton.pbt.test.ts` and `fencing.pbt.test.ts` run with an explicit `holdMs` of 30 minutes and their models learn that an expired holder is `lost`, `stale` and `not-holder`, and that an empty queue gives the token to the first newcomer; `cli.test.ts`, `server.test.ts`, `mcp-tools.test.ts` expect the 10-minute default
    - **Validates: Requirements 17.1 to 17.6, 1.7, 3.1, 15.2, 15.9**
  - [x] 17.3 Core (`src/baton.ts`): `holdMs`, `DEFAULT_HOLD_MS`, `readHoldMs`, `isExpired`, `expired` in the status, `lost` and `stale` with `expired`, `not-holder` for the expired holder's pass, the release of an expired hold for an empty queue. Server, host: `holdMs` and `BATON_HOLD_MS`. Lines: the expired texts
    - _Requirements: 17.1 to 17.6_
  - [x] 17.4 MCP tool descriptions and `.kiro/steering/deploy-baton.md`: the hold can expire, re-check the fence before the irreversible step
    - _Requirements: 17.7_
  - [x] 17.5 `scripts/demo-lease-expiry.sh` and the README of the app (the setting, the table of answers after an expiry, the demo)
    - _Requirements: 17.5, 17.6_
  - [ ] 17.6 *Not finished: no result comment is at the top of `test/lease.pbt.test.ts`, and `docs/break-it.md` has no row for these four breaks.* Break it and check, one way at a time, and put the result in a comment at the top of `test/lease.pbt.test.ts`: judge `expired` with `>` instead of `>=` (Property 11 and `lease.test.ts`), leave the expired test out of `check` (Property 11), let the expired holder's `take` answer `already-holding` (Property 11), skip the release of an expired hold for an empty queue (`lease.test.ts`)
    - _Requirements: 17.2, 17.3_
  - [x] 17.7 Checkpoint (ticked on the owner's word; the lease demo is `docs/demo-lease-expiry.gif`): `corepack pnpm -r test`, `PBT_RUNS=2000`, `tsc --noEmit`, `./scripts/guard-privacy.sh`, `git status` shows nothing under `packages/kit`, and `./scripts/demo-lease-expiry.sh` by hand
    - _Requirements: 12.1, 17.1 to 17.8_

## The board that never looks empty (Requirements 11.2, 11.3, 11.7 to 11.9, 18)

The rule for every task below: no change under `packages/kit`; the CLI's and the MCP tools' answers for an unknown token stay exactly as they are (their tests pass unchanged). Shipped and tested: `corepack pnpm -r test` is green, typecheck and the privacy guard are clean, CI passed, the Worker is deployed and its smoke check passes. The board and `/baton?token=demo:loop` were looked at in device emulation at 390x844 and 1440x900 (no console error, no 404, the demo moves). Not looked at: a real phone.

- [x] 18. The board asks in a way that is answered 200 (Requirements 11.2, 11.3)
  - [x] 18.1 Tests first: `test/board.pbt.test.ts` (`{ result: "free" }` is `free`; `POLL_MS` is 10000; the page says 10 seconds), `test/board-api.test.ts` (`board=1` turns only `no-such-token` into 200 `free`; without it, 404 as before)
    - _Requirements: 11.2, 11.3_
  - [x] 18.2 `src/board.ts` (`POLL_MS` 10 s, `free`), `src/api.ts` (`board=1`), `src/board-client.ts` (`&board=1`), `src/board-page.ts` (the sentence)
    - _Requirements: 11.2, 11.3_

- [x] 19. The demo target (Requirement 18)
  - [x] 19.1 Tests first: `test/demo-loop.pbt.test.ts` (**Property 13**), refusals in `test/board-api.test.ts`, `apps/edge/test/objects.test.ts` and `router.test.ts` (the drive, the alarm stops a minute after the last request, a `demo:*` write never reaches an object)
    - **Validates: Requirements 18.1 to 18.6**
  - [x] 19.2 `src/demo-loop.ts` (`planStep`, `performLoopStep`), `src/api.ts` (403 `demo-token`, other `demo:*` tokens do not exist), `apps/edge/src/baton-object.ts` (the drive and the alarm), `apps/edge/src/router.ts`
    - _Requirements: 18.1 to 18.7_
  - [x] 19.3 Board page: the "watch a demo target" link, the one-line "simulated" note, `demoLabel`; favicon on both pages
    - _Requirements: 11.7 to 11.9_
  - [ ] 19.4 Break it and check, one way at a time (not done): let `planStep` pick the holder as the taker, drop the `released` rule, let the drive set an alarm after 60 s of silence, let `board=1` turn a 400 into a 200
    - _Requirements: 18.3, 18.4, 18.5, 11.2_
  - [x] 19.5 Owner: `bash scripts/build-edge.sh`, deploy, open `/baton?token=demo:loop` and look at it for a minute at 390 px and 1440 px (done in device emulation; not on a real phone)
    - _Requirements: 18.1, 18.5_

- [ ] 20. The delivered clock (Requirements 18.2, 11.10), found by looking at the deployed board
  - [x] 20.1 Spec: the demo target's delivery lease is its 20-second hold; the board labels a delivered baton's time "To be taken within"; the no-script link asks with `board=1`
    - _Requirements: 18.2, 11.10_
  - [x] 20.2 Tests: `test/demo-loop.pbt.test.ts` (the loop runs with `deliveryLeaseMs`, `leftMs` never exceeds the hold, the option's default and its `RangeError`), `test/board-api.test.ts` (the label's place, the no-script link). Code: `createBaton({ deliveryLeaseMs })`, `apps/edge/src/baton-object.ts`, `board-client.ts`, `board-page.ts`. Written after the last full run: not run yet
    - _Requirements: 18.2, 11.10_
  - [ ] 20.3 Owner: run the tests, deploy, and look at `/baton?token=demo:loop` while a baton is delivered: it must show "To be taken within" and at most 20 s
    - _Requirements: 18.2_

## Team tokens (Requirements 19 to 23)

The rule for every task below: the kit gets only new files (see `.kiro/specs/kit-callers`); the core `src/baton.ts` does not change; with auth not configured every existing test passes unchanged. Written without being able to run anything: the owner runs the tests, the typechecks, wrangler and the browser.

- [x] 21. Spec: Requirements 19 to 23, "Team tokens" and Properties 14 to 16 in `design.md`
  - _Requirements: 19 to 23_

- [x] 22. The gate and the request logic
  - [x] 22.1 `src/body.ts` (the body shapes and parser, moved out of `api.ts`), `src/kinds.ts` (`KindBook`, `memoryKindBook`), `src/gate.ts`, `src/api.ts` (`authorization` and `caller` on `ApiRequest`, `handleBaton` with `{ auth, kinds }`, `planBaton` with the kind book, `team` and `kinds` on status)
    - _Requirements: 19.1 to 19.12, 20.1 to 20.4_
  - [x] 22.2 `server.ts` and `apps/host/server.ts`: `BATON_AUTH_SECRETS`, exit 2 for a short secret
    - _Requirements: 19.1_
  - [x] 22.3 `test/team.pbt.test.ts` (Properties 14, 15, 16) and `test/team.test.ts` (examples)
    - **Validates: Requirements 19, 20**
  - [ ] 22.4 Break it and check (owner), one way at a time: namespace by nothing (Property 14), trust `as` over the token (Property 15), read a bad token as no token (Property 15), let the playground take ids with `/` (Property 16)
    - _Requirements: 19.3, 19.6, 19.7, 20.3_

- [x] 23. Edge
  - [x] 23.1 `apps/edge/src/router.ts` (gate, scoped Durable Object name, `x-baton-caller`), `http.ts` (`forwardTo` extra header, `toApiRequest` reads it and `authorization`), `baton-object.ts` (kind book over the object's storage), `worker.ts` and `config.ts` (`BATON_AUTH_SECRETS`)
    - _Requirements: 19.7, 19.11_
  - [x] 23.2 `apps/edge/test/team-router.test.ts`
    - _Requirements: 19.7_

- [x] 24. CLI, action, MCP
  - [x] 24.1 `src/token-claims.ts`, `src/client.ts` (token), `src/lines.ts` (the new refusals), `src/cli.ts` (`--token-file`, `BATON_TOKEN`, `token issue`, `token inspect`)
    - _Requirements: 21.1 to 21.6_
  - [x] 24.2 `action/action.yml` (`auth-token`, `BATON_TARGET`), `test/action.test.ts` updated for the renamed variable and the fourth input
    - _Requirements: 21.7_
  - [x] 24.3 `src/mcp-tools.ts`, `bin/mcp.ts` (`BATON_TOKEN`, kind `agent`), `.kiro/steering/deploy-baton.md`
    - _Requirements: 21.8, 21.9_
  - [x] 24.4 `test/token-cli.test.ts`, MCP examples in `test/team.test.ts`
    - _Requirements: 21_

- [x] 25. Board
  - [x] 25.1 `src/board.ts`, `src/board-client.ts`, `src/board-page.ts`; both hosts pass `{ teams }`
    - _Requirements: 22.1 to 22.6_
  - [x] 25.2 `test/board-team.test.ts`
    - _Requirements: 22_

- [x] 26. Docs and CI
  - [x] 26.1 `apps/deploy-baton/README.md` ("Use it with your team in 10 minutes"), root `README.md`, `apps/edge/README.md`, `.github/workflows/ci.yml`
    - _Requirements: 23.1 to 23.3_
  - [ ] 26.2 Checkpoint (owner): `corepack pnpm -r test`, `corepack pnpm -r typecheck`, `./scripts/guard-privacy.sh`, `wrangler dev` with `.dev.vars` holding `BATON_AUTH_SECRETS`, then the smoke checks of the README
    - _Requirements: 23_
