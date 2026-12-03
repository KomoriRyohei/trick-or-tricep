# Design Document: Deploy Baton

## Overview

- One target = one token of the kit (`tokenId` such as `"deploy:web"`). The kit is built with `policy: "directed"`, `maxHold` 30 minutes, `deliveryLease` 10 minutes, and `memoryStore`. That there is always exactly one holder, that a handover is one conditional write, and that a resend returns the first answer, are guaranteed by the kit as it is. This app adds names, a thin core, a server, a CLI, and an action
- Nothing under `packages/kit` changes. The kit does everything this sample needs. Three places where the kit's behavior shapes the design are written down below ("How the kit's behavior shapes the core")
- The core is a small module of three operations, `status`, `take` and `pass`. The clock is a parameter. The server, the CLI, and the tests all use the same core
- Everything runs on localhost. The state is memory and vanishes when the server stops

## Architecture

```
 CI job / terminal                              Local server (apps/deploy-baton/server.ts, 127.0.0.1:5180)
 ┌──────────────────────────────┐              ┌───────────────────────────────────────────────┐
 │ baton take deploy:web --as ci │  HTTP/JSON   │ GET  /api/status?token=   → core.status         │
 │ bin/baton.ts → src/cli.ts     │ ───────────▶ │ POST /api/take {token,as,key} → core.take       │
 │   key: --key | BATON_KEY |    │              │ POST /api/pass {token,as,to,key} → core.pass    │
 │        GITHUB_RUN_ID-derived  │ ◀─────────── │   one memoryStore, one createBatonKit           │
 │   exit 0 holds / 1 not / 2 err│              │   clock = Date.now (the only place)             │
 └──────────────────────────────┘              └───────────────────────────────────────────────┘
        ▲                                                      │ BatonStore = memoryStore (from @one-baton/kit)
 action/action.yml (composite): runs `baton take`
 demo/race.ts: waits for a shared instant, then runs the same take
```

`apps/deploy-baton` imports `@one-baton/kit` and nothing else from the repository. There is no build step: `node server.ts` and `node bin/baton.ts` run the TypeScript with the types stripped.

## How the kit's behavior shapes the core

These are facts of the kit as read in `packages/kit/src/kit.ts` and `core/decide.ts`. None needs a kit change.

1. **The kit creates a token separately from a claim.** `createToken` is "create if absent" and returns the existing token if there is one, and it records no idempotency key. So the take that creates a token would, if resent, reach `claim` as the holder and get `already-holding` instead of its first answer `received` (breaking Requirement 5.4). The core therefore creates the token with `payload: { createdBy, createdKey }`. After `createToken` returns, if the returned state's payload has this caller's name and this key, the take is the creating take, and the answer is `received`. The payload is never changed afterwards, so the answer is the same on every resend, forever. In a race, the loser's `createToken` returns the winner's state, its payload names someone else, and it goes on to `claim` and is queued
2. **`maxRetries` defaults to 5.** Callers racing for one token conflict on the token's `rev`, and the last of N callers may need N−1 re-reads. The core builds the kit with `maxRetries: 64`, so up to 20 callers at the same moment are never answered `busy` (Requirement 4.5). If the kit still returns `CONTENDED` (more than 64 conflicts), the core answers `busy`, which changes nothing and is safe to resend with the same key
3. **A hold that has expired with an empty queue is not taken by a newcomer on the first try.** In `decide`, an expired `held` token goes to a claimer only if they are the first eligible waiter. A newcomer is queued first and takes it on their next take (Requirement 1.7). The core does not work around this
4. **`peek` does not return the holder or the queue.** `status` reads `store.load(tokenId)` instead (the store is the core's own `memoryStore`, so it is available), which gives the holder, the state, and the queue in one consistent read
5. **A resend returns the recorded answer, not the current truth.** This is the kit's idempotency, and Requirement 5 asks for it. For a deploy gate it has a consequence: a re-run that sends an old take gets `received` even if the token has since moved. The CLI therefore confirms with `status` before it exits 0 (Requirement 8.5)
6. **A release is the kit's pass without `to`** (Requirement 13). In `decide`, it goes to the head of the queue as a "delivered" handover when someone is waiting, and otherwise sets the state to `released` with no hop: the releaser stays the holder on record, so INV-1 holds. In `released`, the kit lets any other claimer take the token at once, and a claim by the releaser answers `already-holding` and changes nothing. So the releaser cannot take the token back: a name that released it can take it again only after another name has held it. The CLI therefore reports `lost: you released it` instead of letting the releaser deploy (Requirement 8.12), because another caller can receive the token at any moment. A workflow that releases at the end should give each run its own name (the README example uses `ci:web-<run id>`)

## Components and Interfaces

### Core (`src/baton.ts`)

```ts
export const MAX_HOLD_MS = 30 * 60_000;
export const DELIVERY_LEASE_MS = 10 * 60_000;

export function createBaton(options: { now: () => number; store?: BatonStore }): {
  status(token: string): Promise<StatusAnswer>;
  take(token: string, who: string, key: string): Promise<TakeAnswer>;
  /** `to` undefined is a release (Requirement 13): to the head of the queue, or let go. */
  pass(token: string, from: string, to: string | undefined, key: string): Promise<PassAnswer>;
};
```

`take`:

1. Check the inputs (`normalizeName`, token and key shape). If bad, `{ error: "bad-input" }`
2. If the token does not exist, `kit.createToken({ tokenId, firstHolder: who, payload: { createdBy: who, createdKey: key } })`. This is the creating-take check of fact 1. If it matches, answer `{ result: "received" }`
3. Otherwise `kit.claim(token, { participant: who, idempotencyKey: key })` and map the outcome: `received` → `received`, `already-holding` → `already-holding`, `queued` → `queued` with `position`, `IDEMPOTENCY_MISMATCH` → `key-reused`, `CONTENDED` → `busy`, `INVALID_INPUT` → `bad-input`

`pass`: `kit.pass(token, { from, to, idempotencyKey })`, with `to` left out for a release. `handed` → `{ result: "handed", to: hop.to, version: hop.version }` (for a release with a queue, `to` is the head of the queue), the kit's `waiting` (a release with an empty queue) → `{ result: "released" }`, `NOT_HOLDER` → `not-holder`, `SELF_PASS` → `self-pass`, `NO_TOKEN` → `no-such-token`, `IDEMPOTENCY_MISMATCH` → `key-reused`, `CONTENDED` → `busy`, `INVALID_INPUT` → `bad-input`. The names are checked first (`bad-input`). The kit then decides, in this order: `no-such-token`, `not-holder`, `self-pass`. So a non-holder who passes to themselves gets `not-holder`. A refused request writes nothing and records no key, so the same key can be used again for a valid request

`status`: one `store.load(token)`, then the pure function `describe(state, queue, now)` gives the answer

```ts
type StatusAnswer =
  | { result: "status"; holder: string; state: "held" | "delivered" | "released"; version: number;
      heldForMs: number; leftMs: number; queue: string[] }
  | { error: "no-such-token" | "bad-input" };
// leftMs: time until the hold limit (held) or the delivery lease (delivered); 0 once it has passed

type TakeAnswer =
  | { result: "received" } | { result: "already-holding" } | { result: "queued"; position: number }
  | { error: "bad-input" | "key-reused" | "busy" };

type PassAnswer =
  | { result: "handed"; to: string; version: number }
  | { result: "released" }
  | { error: "not-holder" | "self-pass" | "no-such-token" | "bad-input" | "key-reused" | "busy" };
```

`normalizeName(s)`: removes one leading `@`, lowercases, and returns `null` unless it matches `^[a-z0-9][a-z0-9._:-]{0,63}$`. The same function is used by the server and the CLI. A token id is 1 to 200 characters of `[A-Za-z0-9._:/-]`. A key is 1 to 200 characters of `[A-Za-z0-9._:/=-]`.

The core reads the time only through `options.now`, and each operation reads it through the kit's `now` option, so a test that sets the clock decides everything. The core adds no clock reads of its own.

### Server (`server.ts`)

`startServer({ port, now?, store? })` returns `{ url, close }`; running the file starts it on `PORT` or 5180 on `127.0.0.1`. Node's `http` only, no framework.

| Method | Path | Body | Answers |
|---|---|---|---|
| GET | `/api/status?token=` | — | 200 status, 404 `no-such-token` |
| POST | `/api/take` | `{ token, as, key }` | 200 `received` / `already-holding` / `queued`, 409 `key-reused` / `busy` |
| POST | `/api/pass` | `{ token, as, to, key }`, or `{ token, as, key }` for a release | 200 `handed` / `released`, 404 `no-such-token`, 409 `not-holder` / `self-pass` / `key-reused` / `busy` |

Every answer is JSON. A body that is not an object of exactly those string keys, or is larger than 4 KB, is 400 `bad-request`. The server logs one line per request with the command, the token, the name, and the answer, and nothing else (no address, no User-Agent). It binds `127.0.0.1` only. `GET /` is the optional status page.

### CLI (`bin/baton.ts`, `src/cli.ts`)

`bin/baton.ts` is three lines that call `run(argv, env, fetch)` from `src/cli.ts` and set the exit code. `run` returns `{ code, out, err }` and takes `env` and `fetch` as arguments, so tests call it without a process or a real network.

| Command | Prints | Exit |
|---|---|---|
| `baton take <token>` received, and status confirms | `received` | 0 |
| `baton take <token>` already holding, and status confirms | `already holding` | 0 |
| `baton take <token>` queued | `queued (N)` | 1 |
| `baton take <token>` answered received but status shows another holder | `lost: held by <name>` | 1 |
| `baton pass <token> @name` handed | `passed to <name>` | 0 |
| `baton pass <token>` (release) with someone in the queue | `passed to <name>` (the head of the queue) | 0 |
| `baton pass <token>` (release) with an empty queue | `released` | 0 |
| `baton take <token>` by the caller who released it, token still released | `lost: you released it` (stderr) | 1 |
| `baton pass <token> @name` refused | the reason | 1 |
| `baton status <token>` | holder, state, time held, time left, queue | 0, or 1 for no such token |
| wrong arguments, no name, server unreachable after 3 tries | reason on stderr | 2 |

The caller: `--as` over `BATON_AS`. The server: `BATON_URL` (default `http://127.0.0.1:5180`). The name is never taken from the machine.

**Key** (`deriveKey(command, token, who, env, random)`, a pure function): `--key`, else `BATON_KEY`, else `gha:<GITHUB_RUN_ID>:<command>:<hash>` when `GITHUB_RUN_ID` is set, where `<hash>` is the first 16 hex characters of a SHA-256 of the token, the caller, and the named next holder when there is one (a release has none). The hash keeps a `:` inside a token or a name from making two requests look alike. If the run id has odd characters or the key would be over 200 characters, the key is `gha-h:` and a SHA-256 of all the parts, else `cli:<random>` made once per run of the command. The three tries of a failed connection reuse the key. The command, the token and the name are in the derived key, so a take and a pass in one run, or two jobs of one run, do not collide (Requirement 5.3).

**Confirming a take** (Requirement 8.5): after `received` or `already-holding`, the CLI calls `status` once. Exit 0 only if `holder === who` and `state === "held"`. A time-of-check gap remains between this read and the deploy; the hold limit (30 minutes) is what bounds it. It is the best a gate can do without making the deploy part of the commit.

### Action (`action/action.yml`)

```yaml
name: Take the deploy baton
description: Take the right to deploy. Fails the job unless this job holds it.
inputs:
  token: { description: Token id, required: true }
  as:    { description: Name of this caller, required: true }
  url:   { description: Baton server URL, required: true }
runs:
  using: composite
  steps:
    - shell: bash
      env: { BATON_AS: ${{ inputs.as }}, BATON_URL: ${{ inputs.url }}, TOKEN: ${{ inputs.token }} }
      run: node "${{ github.action_path }}/../bin/baton.ts" take "$TOKEN"
```

Inputs go through `env`, never into the script text, so a value cannot inject a command. The step fails when the CLI exits non-zero. There is no `key` input: the CLI derives it from `GITHUB_RUN_ID`, which the runner sets. The app README holds a short workflow: take, deploy, and `baton pass` as a last step with `if: always()`.

### Demo (`demo/race.ts`)

`node demo/race.ts --as alice --at <epoch ms> --token deploy:demo`: sleeps until `--at`, then calls `run(["take", token], …)` of the CLI with the key derived as for any run. It prints `alice: received` or `bob: queued (1)` and exits with the CLI's code. The README gives the two commands, with `AT=$(( ($(date +%s) + 5) * 1000 ))` shared between the two terminals. Both requests leave in the same millisecond, and the kit decides who wins.

### Status page (optional)

One `index.html` and `src/page.ts`, served at `/`. It polls `/api/status` every 3 seconds and shows the holder, the state, the time left, and the queue. It only reads.

## Data Models

The token's `payload`, written once at creation and never changed:

```ts
interface DeployPayload { createdBy: string; createdKey: string }
```

There are no app records. The kit's token state, queue, hops, and idempotency records are the whole state. `status` maps them like this:

| Kit state | Status answer |
|---|---|
| `state.holder` | `holder` |
| `state.status` (`held`, `delivered` or `released`) | `state` |
| `state.version` | `version` |
| `now − state.since` | `heldForMs` |
| `max(0, since + MAX_HOLD_MS − now)` if held; `max(0, deliveryDeadline − now)` if delivered; 0 if released | `leftMs` |
| `queue.map(w => w.participant)` | `queue` |

## Correctness Properties

The properties are in `apps/deploy-baton/test/*.pbt.test.ts`. fast-check, and the number of runs can be changed with `PBT_RUNS` (default 200). Every property runs the core on a fresh `memoryStore` with a clock the test sets. Time passes only by moving that clock.

### Property 1: One winner when callers arrive together

*For any* number of callers from 2 to 20, all taking an unknown token at the same moment (started together with `Promise.all`, in any order of names), exactly one answer is `received`, all others are `queued`, the positions of the others are exactly 1 to N−1 with no repeat, and `status` then shows the winner as holder, state "held", and the queue in the order of the positions.

**Validates: Requirements 1.1, 1.2, 4.1, 4.2, 4.4, 4.5**

### Property 2: A resend gives the same answer and changes nothing

*For any* sequence of takes and passes by any callers on one token, with the clock moving between them, if a request that was accepted (answered `received`, `already-holding`, `queued` or `handed`) is sent again with the same key at any later point (once or several times, with other requests and time passing in between), the answer is exactly the first answer, and `status` and the kit's history are the same before and after the resend. A take that created the token answers `received` on every resend, including after the token has moved on. A key reused for a different request is `key-reused` and changes nothing.

**Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 1.3**

### Property 3: Always one holder, and the holder is never queued

*For any* sequence of takes and passes by any callers, with the clock moving, and including refused requests, after every step the token has exactly one holder (a valid name), the holder is not in the queue, nobody is in the queue twice, the version equals the number of handovers recorded so far with no gap, and the model's expected holder matches `status`.

**Validates: Requirements 4.1, 2.1, 2.2, 6.1, 6.2, 6.4**

### Property 4: The hold limit and the delivery lease

*For any* token in the state "held" with any queue, and any time since the holder became the holder: a take by a caller other than the holder receives the token only if the time is at least 30 minutes and the caller is at the head of the queue, and is `queued` otherwise (a newcomer after the limit is queued at the end, so it is queued first and receives on the next take, Requirement 1.7). *For any* token in the state "delivered", and any time since it was passed: a take by a caller other than the named holder receives the token if and only if the time is at least 10 minutes; before that the caller is queued. The named holder's take is always `received` with no handover, and the hold limit then counts from that take. The limits are exact: the answer changes between 30 minutes minus 1 ms and 30 minutes, and between 10 minutes minus 1 ms and 10 minutes. Time alone never changes `status`'s holder.

**Validates: Requirements 1.5, 1.7, 3.1, 3.2, 3.3, 3.4, 3.5**

### Property 5: Only the holder passes, and a refusal changes nothing

*For any* sequence of takes and passes with the clock moving, a pass by a caller who is not the holder answers `not-holder`, a pass by the holder to themselves answers `self-pass`, a pass on an unknown token answers `no-such-token`, and a pass with an invalid name or key answers `bad-input`. A pass by the holder to someone else answers `handed`, makes that caller the holder in the state "delivered", and removes them from the queue if they were in it. A holder who is "delivered" may pass. In every refused case `status`, the queue, and the history are the same as before the request, including the idempotency record that would make a later valid request with the same key fail.

**Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 1.6**

### Property 6: The key derivation

*For any* values of `GITHUB_RUN_ID`, command, token, and caller, `deriveKey` gives the same key for the same inputs, a different key when any of the run id, the command, the token, the caller or the named next holder (a release counts as none) differs, and changing only one of them is enough, `--key` over `BATON_KEY` over the derived key, a key that is always valid for the core (1 to 200 characters of the allowed set), and, without `GITHUB_RUN_ID` and without a given key, a key that differs between two runs.

**Validates: Requirements 8.8, 8.13, 9.4, 5.3**

### Property 7: Releasing

*For any* sequence of takes, named passes, releases, resends and time passing, after every step the token has exactly one holder on record, the holder is not in the queue, and the core agrees with a model. A release by the holder with a non-empty queue gives the token to the head of the queue in the state "delivered" (one handover). A release with an empty queue changes the state to "released" and adds no handover, and a release of a released token changes nothing. A release by a non-holder answers `not-holder`, on an unknown token `no-such-token`, and changes nothing. A resend of a release gives its first answer and changes nothing. *For any* 2 to 20 callers (other than the releaser) who take a released token at the same moment, exactly one receives it, the others are queued with positions 1 to N−1 and no repeat, and the winner is the holder in the state "held". The releaser's own take on a released token answers `already-holding` and changes nothing. The hold limit and the delivery lease never apply to a released token (it can be taken after any time has passed, by the first caller).

**Validates: Requirements 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9, 13.10, 4.1**

## Error Handling

| Situation | Core answer | Server | CLI output and exit |
|---|---|---|---|
| Bad name, token id, or key | `bad-input` | 400 | reason, 1 (2 when the CLI itself can tell before sending) |
| Body not JSON, too big, or a missing, mistyped, or extra key | — | 400 `bad-request` | reason, 2 |
| `status` or `pass` on an unknown token | `no-such-token` | 404 | `no such token`, 1 |
| Pass by a non-holder | `not-holder` | 409 | reason, 1 |
| Pass to oneself | `self-pass` | 409 | reason, 1 |
| A key reused for another request | `key-reused` | 409 | reason, 1 |
| Kit gave up after 64 conflicts | `busy` | 409 | `busy, send it again`, 1 |
| Take while someone else holds | `queued` | 200 | `queued (N)`, 1 |
| Release by a non-holder | `not-holder` | 409 | `refused: not-holder`, 1 |
| The releaser takes a token that is still released | `already-holding` | 200 | `lost: you released it`, 1 |
| Resent take answers `received` but the token has moved | — | — | `lost: held by <name>`, 1 |
| Server not reachable | — | — | reason on stderr, 2 (after 3 tries with the same key) |
| A resend of the take that created the token with a different key on a later `pass` | not detected: the creating key is not in the kit's key records | — | The derived key contains the command, so the CLI never does this. A hand-written client can |

## Testing Strategy

- **PBT**: Properties 1 to 6 in `test/*.pbt.test.ts` (`baton.pbt.test.ts` for 1 to 5, `key.pbt.test.ts` for 6). `corepack pnpm --filter @one-baton/deploy-baton test`. The hook `deploy-baton-tests-on-save` runs it on every save under `apps/deploy-baton`. Properties 2 to 5 compare the core with a small model (holder, state, since, deadline, queue, recorded answers) that is rewritten in the test, not taken from the kit
- **Releases in every sequence**: the shared sequence runner of `test/baton.pbt.test.ts` has a `release` step, so Properties 2, 3 and 5 also run with releases mixed in. Property 7 adds the checks that are specific to a release (the head of the queue, the released state, one winner among simultaneous takers)
- **Break it and check**: for each new property, break the code once on purpose and check that the test fails (task 3.5). Candidates: create the token without the creating-key check (Property 2), build the kit with the default `maxRetries` (Property 1), use `>` instead of `>=` at a limit (Property 4), let anyone take an expired hold (Property 4), drop the self-pass check (Property 5), leave the key out of the derived key's command part (Property 6)
- **Examples**: `test/cli.test.ts` runs the CLI's `run` against a server started on port 0 with a set clock: exit codes for received, queued, lost, handed, refused, and unreachable (2); `--as` over `BATON_AS`; the same key on the three tries of a failed connection; no name taken from the machine. `test/server.test.ts`: the status codes of Requirement 7.5 and the rejection of a bad body. `test/action.test.ts` reads `action.yml` and checks the three inputs, that `BATON_AS` and `BATON_URL` come from `env`, and that no input is put in the script text
- **Demo check**: run `demo/race.ts` in two processes against a server; exactly one prints `received` and the other `queued (1)`. Checked by hand, and once from a test that starts two `run` calls with `Promise.all`
- **Not verified**: the action running on a real GitHub runner (the repository has no workflow that uses it; the file is checked only by reading it). Behavior across more than one server process (the store is memory). Authentication: a name is a label, and anyone who can reach the server can claim any name
- **Decision for the owner**: a CI re-run reuses `GITHUB_RUN_ID`, and so reuses the key (Requirement 8.8). A job that was `queued` and is re-run gets the old `queued (1)` back, even if it has since been passed the token, and exits 1 again. It is safe (it never deploys without the token) but a re-run cannot get through. Adding `GITHUB_RUN_ATTEMPT` to the derived key would let a re-run decide afresh while the kit still queues a name only once and still answers `already-holding` to a holder. The spec follows the owner's request (run id only) until told otherwise
