# Design Document: Deploy Baton

## Overview

- One target = one token of the kit (`tokenId` such as `"deploy:web"`). The kit is built with `policy: "directed"`, `maxHold` the hold time (a setting, `holdMs`, 10 minutes by default; Requirement 17), `deliveryLease` 10 minutes, and `memoryStore` (on the public Worker, a store over one Durable Object per baton). That there is always exactly one holder, that a handover is one conditional write, and that a resend returns the first answer, are guaranteed by the kit as it is. This app adds names, a thin core, a server, a CLI, and an action
- Nothing under `packages/kit` changes. The kit does everything this sample needs. Three places where the kit's behavior shapes the design are written down below ("How the kit's behavior shapes the core")
- The core is a small module of four operations, `status`, `take`, `pass` and `check`. The clock is a parameter. The server, the CLI, the MCP server, and the tests all use the same core (the MCP server and the CLI through the HTTP server)
- The theme is one unique thing that humans and AI agents contend for. A human at a CLI, a CI job and a Kiro agent (through an MCP server) take the same token under the same rules, and a fencing number (the kit's hop version) lets a deploy target refuse a holder who lost the baton and acts late
- It runs in two places with the same request logic (`src/api.ts`): locally (`server.ts`, `127.0.0.1`, state in memory that vanishes when the server stops; `apps/host` serves both samples in one process), and on the public Worker (`apps/edge`, one Durable Object per baton; see `.kiro/specs/hosting`)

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

Three kinds of caller, one server:

```
 Human (terminal)        CI job (GitHub Actions)        Kiro agent
 baton take …            action/action.yml              MCP tools: baton_take, baton_pass,
 bin/baton.ts            → baton take …                  baton_release, baton_status
   │                          │                           bin/mcp.ts  (stdio, BATON_AS=kiro-agent)
   │ src/cli.ts               │ src/cli.ts                  │ src/mcp-tools.ts
   └──────────────┬───────────┴───────────────┬────────────┘
                  ▼  src/client.ts: the one place that talks HTTP (3 tries, same key)
        POST /api/take · /api/pass · GET /api/status · GET /api/check          127.0.0.1:5180
                  ▼
        server.ts → core (src/baton.ts) → kit (directed, 30 min, 10 min, memoryStore)
                  ▲
 deploy target: src/fence.ts guard (acceptFence) + `baton check`; demo/deploy.ts is an example
```

The server and the core never see what kind of caller a name is (Requirement 16.1).

## How the kit's behavior shapes the core

These are facts of the kit as read in `packages/kit/src/kit.ts` and `core/decide.ts`. None needs a kit change.

1. **The kit creates a token separately from a claim.** `createToken` is "create if absent" and returns the existing token if there is one, and it records no idempotency key. So the take that creates a token would, if resent, reach `claim` as the holder and get `already-holding` instead of its first answer `received` (breaking Requirement 5.4). The core therefore creates the token with `payload: { createdBy, createdKey }`. After `createToken` returns, if the returned state's payload has this caller's name and this key, the take is the creating take, and the answer is `received`. The payload is never changed afterwards, so the answer is the same on every resend, forever. In a race, the loser's `createToken` returns the winner's state, its payload names someone else, and it goes on to `claim` and is queued
2. **`maxRetries` defaults to 5.** Callers racing for one token conflict on the token's `rev`, and the last of N callers may need N−1 re-reads. The core builds the kit with `maxRetries: 64`, so up to 20 callers at the same moment are never answered `busy` (Requirement 4.5). If the kit still returns `CONTENDED` (more than 64 conflicts), the core answers `busy`, which changes nothing and is safe to resend with the same key
3. **A hold that has expired with an empty queue is not taken by a newcomer on the first try.** In `decide`, an expired `held` token goes to a claimer only if they are the first eligible waiter. A newcomer is queued first and takes it on their next take. Since Requirement 17 the core works around this without a kit change (see "The holder's lease")
4. **`peek` does not return the holder or the queue.** `status` reads `store.load(tokenId)` instead (the store is the core's own `memoryStore`, so it is available), which gives the holder, the state, and the queue in one consistent read
5. **A resend returns the recorded answer, not the current truth.** This is the kit's idempotency, and Requirement 5 asks for it. For a deploy gate it has a consequence: a re-run that sends an old take gets `received` even if the token has since moved. The core therefore answers `lost` for a recorded `received` or `already-holding` that is no longer true (Requirement 15.4). It is the core and not the CLI that does this, so every client (the CLI, the MCP server, a script) is told the truth, and a stale resend never carries a number that now belongs to another holder (fact 8)
6. **A release is the kit's pass without `to`** (Requirement 13). In `decide`, it goes to the head of the queue as a "delivered" handover when someone is waiting, and otherwise sets the state to `released` with no hop: the releaser stays the holder on record, so INV-1 holds. In `released`, the kit lets any other claimer take the token at once, and a claim by the releaser answers `already-holding` and changes nothing. So the releaser cannot take the token back: a name that released it can take it again only after another name has held it. The core therefore answers the releaser's take `lost` with the state `released`, and the CLI prints `lost: you released it` instead of letting the releaser deploy (Requirement 8.12), because another caller can receive the token at any moment. A workflow that releases at the end should give each run its own name (the README example uses `ci:web-<run id>`)

7. **The hop version is enough as a fencing number, so the kit does not change.** Checked against `decide.ts`: `handover()` is the only place the holder changes, and it is the only place `version` changes (`version: state.version + 1`, with one appended hop and a unique-version condition at commit). A confirm (`delivered` to `held` for the named holder), a release with an empty queue (`released`), a queued take, an `arrange`, and every refusal write `rev` but not `version`. So the version goes up by exactly one per handover and on nothing else, and each version has exactly one holder on record. Three details the design has to respect:
   - **A released token still has the releaser's version.** Nobody has received the next one yet. So `check` requires the state "held" (a released token is never `current`, even for the releaser), and the fence is only given to a caller who is the holder now in the state "held"
   - **Some takes carry no hop.** A confirm and an `already-holding` have `hop: null` in the kit's outcome, and the creating take has no kit outcome at all. The fence of those answers is the version read from the token right after the claim (the creating take is always 0)
   - **The first holder has fence 0.** The kit's first hop has version 0. The core does not shift it, so a fence is the version everywhere (status, take, check). A script must not test a fence for "truthy"
8. **A recorded answer must not carry a number that moved on.** If the fence were recorded with the first `received`, or read at resend time without checking who holds the token, a late resend by the old holder A would be given the number of the new holder B, and A and B would both hold fence N. The core therefore attaches a fence to `received` and `already-holding` only after reading the token and finding the caller to be the holder in the state "held", and otherwise answers `lost`. Property 2 states this exception, and Property 8 checks that no two callers get the same fence
9. **An expired hold is no hold, even before anyone takes it** (Requirement 17.2). The kit leaves the holder on record until the next claim (INV-7), so the core derives "expired" from `now - since >= holdMs` (the kit's own test in `decide`) wherever it answers: `take` (`lost`), `check` (`stale`), `pass` (`not-holder`), `status` (`expired`). The late holder is therefore refused at once, and the fence stops it at the target once the new holder has the next number

## Components and Interfaces

### HTTP client (`src/client.ts`)

The one place that talks HTTP, used by the CLI and by the MCP tools, so that they cannot drift apart. It is `createClient({ url, fetch, sleep })` returning `status(token)`, `take(token, as, key)`, `pass(token, as, to | undefined, key)` and `check(token, as, fence)`. Each sends the request up to 3 times if the connection fails (with the same body, so the same key) and returns the server's JSON answer, or `{ unreachable: reason }`. It has no knowledge of exit codes or of text. The CLI (`src/cli.ts`) is the formatter that turns an answer into a line and an exit code, and `src/mcp-tools.ts` is the formatter that turns it into a tool result. Both print the same lines (`formatTake`, `formatPass`, `formatStatus`, `formatCheck` in `src/lines.ts`).

### The holder's lease (Requirement 17)

The hold time is `holdMs`: `createBaton({ now, store?, holdMs? })`, default `DEFAULT_HOLD_MS` (10 minutes), checked as a whole number of at least `MIN_HOLD_MS` (1000), else `RangeError`. It goes to the kit as `maxHold`. `readHoldMs(env)` (pure) reads `BATON_HOLD_MS`: unset gives `undefined` (the default), digits only and at least 1000 gives the number, anything else throws a `RangeError` with the message of Requirement 17.6. `server.ts` and `apps/host/server.ts` call it at start, print the message on stderr and exit 2. `startServer`, `createRequestHandler`, `createHostHandler` and `startHost` take `holdMs` and pass it on.

`isExpired(state, now, holdMs)` is `state.status === "held" && now - state.since >= holdMs`, the kit's test in `decide`. It is not a second implementation of the expiry: the kit still decides who receives an expired hold. The core only needs it to *answer* correctly before anyone takes:

| Request | Expired hold |
|---|---|
| `take` by the holder | `lost` with `expired: true` (the kit's `already-holding` is judged by `holding()`, which now needs "not expired") |
| `take` by the head of the queue | the kit hands over: `received`, fence + 1 |
| `take` by another queued caller | `queued`, as before |
| `take` by a newcomer, queue empty | the core first asks the kit to release the expired hold (below), then the claim receives it: `received`, fence + 1 |
| `check` by anyone | `stale` with `expired: true` |
| `pass` or release by the holder | `not-holder`, nothing written (not for a key the kit has already recorded) |
| `status` | `expired: true`, `leftMs` 0 |

The release for an empty queue: before the claim, if the token is expired, the claimer is not the holder, the queue is empty, and the kit has no record of the claim's key (`store.getIdempotency`, so a resend writes nothing), the core calls `kit.pass(token, { from: holder, idempotencyKey: "~expire:<version>" })`. With an empty queue the kit makes it a `released` state with no handover, one conditional commit, the holder on record unchanged (INV-1). The `~` cannot occur in a key from a caller (`validKey`), so the key cannot clash, and two newcomers at the same moment send the same key, so it is applied once. Any answer of this call other than success is ignored: the claim that follows decides everything. If someone queued in the meantime the kit hands to them as "delivered", which is also correct. A rare race (the holder changed and came back to expired between the read and the write) is not guarded: the kit's `pass` has no expected version.

Not a timer: nothing happens until a request arrives (INV-7). A queued head that does not ask again does not get the token by itself, and `status` shows `held, expired` with the queue until it does. The demo has `ci:web` ask again, as a polling CI job does.

### Core (`src/baton.ts`)

```ts
export const DEFAULT_HOLD_MS = 10 * 60_000;
export const DELIVERY_LEASE_MS = 10 * 60_000;

export function createBaton(options: { now: () => number; store?: BatonStore; holdMs?: number }): {
  status(token: string): Promise<StatusAnswer>;
  take(token: string, who: string, key: string): Promise<TakeAnswer>;
  /** Read-only. `current` only if `who` is the holder now, in the state "held", and `fence` is the current fence. */
  check(token: string, who: string, fence: number): Promise<CheckAnswer>;
  /** `to` undefined is a release (Requirement 13): to the head of the queue, or let go. */
  pass(token: string, from: string, to: string | undefined, key: string): Promise<PassAnswer>;
};
```

`take`:

1. Check the inputs (`normalizeName`, token and key shape). If bad, `{ error: "bad-input" }`
2. `kit.createToken({ tokenId, firstHolder: who, payload: { createdBy: who, createdKey: key } })` (it returns the token that is there if there is one). This is the creating-take check of fact 1. If the payload matches this caller and this key, the outcome is `received`
3. Otherwise `kit.claim(token, { participant: who, idempotencyKey: key })` and map the outcome: `received` → `received`, `already-holding` → `already-holding`, `queued` → `queued` with `position`, `IDEMPOTENCY_MISMATCH` → `key-reused`, `CONTENDED` → `busy`, `INVALID_INPUT` → `bad-input`
4. For an outcome of `received` or `already-holding` (steps 2 and 3), read the token once more (`store.load`). If the holder is `who` and the state is "held", the answer is the outcome with `fence: state.version`. Otherwise the answer is `{ result: "lost", holder, state }` and nothing is written (facts 5 and 8). The kit has recorded the first outcome under the key either way, so a resend goes through the same step 4 and is judged against the token as it is then

`pass`: `kit.pass(token, { from, to, idempotencyKey })`, with `to` left out for a release. `handed` → `{ result: "handed", to: hop.to, version: hop.version }` (for a release with a queue, `to` is the head of the queue), the kit's `waiting` (a release with an empty queue) → `{ result: "released" }`, `NOT_HOLDER` → `not-holder`, `SELF_PASS` → `self-pass`, `NO_TOKEN` → `no-such-token`, `IDEMPOTENCY_MISMATCH` → `key-reused`, `CONTENDED` → `busy`, `INVALID_INPUT` → `bad-input`. The names are checked first (`bad-input`). The kit then decides, in this order: `no-such-token`, `not-holder`, `self-pass`. So a non-holder who passes to themselves gets `not-holder`. A refused request writes nothing and records no key, so the same key can be used again for a valid request

`status`: one `store.load(token)`, then the pure function `describe(state, queue, now)` gives the answer

```ts
type StatusAnswer =
  | { result: "status"; holder: string; state: "held" | "delivered" | "released"; version: number;
      fence: number; // the same number as `version`, under its job name
      heldForMs: number; leftMs: number; queue: string[] }
  | { error: "no-such-token" | "bad-input" };
// leftMs: time until the hold limit (held) or the delivery lease (delivered); 0 once it has passed

type TakeAnswer =
  | { result: "received"; fence: number } | { result: "already-holding"; fence: number }
  | { result: "queued"; position: number }
  | { result: "lost"; holder: string; state: "held" | "delivered" | "released" }
  | { error: "bad-input" | "key-reused" | "busy" };

type CheckAnswer =
  | { result: "current"; fence: number }
  | { result: "stale"; holder: string; state: "held" | "delivered" | "released"; fence: number }
  | { error: "no-such-token" | "bad-input" };

type PassAnswer =
  | { result: "handed"; to: string; version: number }
  | { result: "released" }
  | { error: "not-holder" | "self-pass" | "no-such-token" | "bad-input" | "key-reused" | "busy" };
```

`check`: one `store.load`. `current` if `holder === who && status === "held" && version === fence`, else `stale` with what the token is now. It writes nothing and needs no key. `fence` must be a whole number from 0 up, else `bad-input`. The server answers `stale` with 409, so that a script that only tests for a 2xx status is never told a stale number is current.

`normalizeName(s)`: removes one leading `@`, lowercases, and returns `null` unless it matches `^[a-z0-9][a-z0-9._:-]{0,63}$`. The same function is used by the server and the CLI. A token id is 1 to 200 characters of `[A-Za-z0-9._:/-]`. A key is 1 to 200 characters of `[A-Za-z0-9._:/=-]`.

The core reads the time only through `options.now`, and each operation reads it through the kit's `now` option, so a test that sets the clock decides everything. The core adds no clock reads of its own.

### Server (`server.ts`)

`startServer({ port, now?, store? })` returns `{ url, close }`; running the file starts it on `PORT` or 5180 on `127.0.0.1`. Node's `http` only, no framework.

| Method | Path | Body | Answers |
|---|---|---|---|
| GET | `/api/status?token=` | — | 200 status, 404 `no-such-token`. With `&board=1` (only the board sends it): 200 `{ result: "free" }` instead of the 404 |
| POST | `/api/take` | `{ token, as, key }` | 200 `received` (with `fence`) / `already-holding` (with `fence`) / `queued`, 409 `lost` / `key-reused` / `busy` |
| POST | `/api/pass` | `{ token, as, to, key }`, or `{ token, as, key }` for a release | 200 `handed` / `released`, 404 `no-such-token`, 409 `not-holder` / `self-pass` / `key-reused` / `busy` |
| GET | `/api/check?token=&as=&fence=` | — | 200 `current`, 409 `stale`, 404 `no-such-token`, 400 `bad-input` |

A `take` or `pass` whose token starts with `demo:` is answered 403 `{ error: "demo-token", reason }` and changes nothing (Requirement 18.6); the CLI prints it as `refused: demo-token`. Every answer is JSON. A body that is not an object of exactly those string keys, or is larger than 4 KB, is 400 `bad-request`. The server logs one line per request with the command, the token, the name, and the answer, and nothing else (no address, no User-Agent). It binds `127.0.0.1` only. This server has no page; the board (Requirement 11) is served by the two hosts, at `/baton`.

### CLI (`bin/baton.ts`, `src/cli.ts`)

`bin/baton.ts` is three lines that call `run(argv, env, fetch)` from `src/cli.ts` and set the exit code. `run` returns `{ code, out, err }` and takes `env` and `fetch` as arguments, so tests call it without a process or a real network.

| Command | Prints | Exit |
|---|---|---|
| `baton take <token>` received | `received (fence N)` (and `fence=N` appended to `$GITHUB_OUTPUT` when it is set) | 0 |
| `baton take <token>` already holding | `already holding (fence N)` | 0 |
| `baton check <token> --fence <n>` current | `current (fence N)` | 0 |
| `baton check <token> --fence <n>` stale | `stale: held by <name>, fence <current>` (stderr) | 1 |
| `baton take <token>` queued | `queued (N)` | 1 |
| `baton take <token>` answered `lost` (an old `received` that is no longer true) | `lost: held by <name>` (stderr) | 1 |
| `baton pass <token> @name` handed | `passed to <name>` | 0 |
| `baton pass <token>` (release) with someone in the queue | `passed to <name>` (the head of the queue) | 0 |
| `baton pass <token>` (release) with an empty queue | `released` | 0 |
| `baton take <token>` by the caller who released it, token still released | `lost: you released it` (stderr) | 1 |
| `baton pass <token> @name` refused | the reason | 1 |
| `baton status <token>` | holder, state, time held, time left, queue | 0, or 1 for no such token |
| wrong arguments, no name, server unreachable after 3 tries | reason on stderr | 2 |

The caller: `--as` over `BATON_AS`. The server: `BATON_URL` (default `http://127.0.0.1:5180`). The name is never taken from the machine.

**Key** (`deriveKey(command, token, who, env, random)`, a pure function): `--key`, else `BATON_KEY`, else `gha:<GITHUB_RUN_ID>:<command>:<hash>` when `GITHUB_RUN_ID` is set, where `<hash>` is the first 16 hex characters of a SHA-256 of the JSON object `{ token, who, target?, attempt? }`: the token, the caller, the named next holder when there is one (a release has none), and `GITHUB_RUN_ATTEMPT` when it is set. Only the fields that exist are in the object, so the hash input is unambiguous. A re-run keeps `GITHUB_RUN_ID` and gets a new attempt, so it gets a new key and decides afresh (Requirement 8.14): a job that was queued and has since been passed the token can get through. One attempt keeps one key, so it never takes or queues twice. Across attempts the kit itself queues a name once and answers `already-holding` to a holder, so a re-run does not take or queue twice either (Requirement 8.15). The hash keeps a `:` inside a token or a name from making two requests look alike. If the run id has odd characters or the key would be over 200 characters, the key is `gha-h:` and a SHA-256 of all the parts, else `cli:<random>` made once per run of the command. The three tries of a failed connection reuse the key. The command, the token and the name are in the derived key, so a take and a pass in one run, or two jobs of one run, do not collide (Requirement 5.3).

**Confirming a take** (Requirement 8.5): the core does it (fact 5), so the CLI makes no second request. It exits 0 only for an answer that carries a fence, and 1 for `queued` and `lost`. A time-of-check gap remains between the take and the deploy. The fence closes it on the deploy side (Requirement 15): the deploy runs `baton check <token> --fence <n>` right before it acts, and the target keeps a guard.

**Check** (`baton check <token> --fence <n>`): `n` is the number printed by `baton take` (or the action's `fence` output). It needs a name, from `--as` or `BATON_AS`. `n` must be a whole number from 0 up, else exit 2.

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

Inputs go through `env`, never into the script text, so a value cannot inject a command. The step fails when the CLI exits non-zero. There is no `key` input: the CLI derives it from `GITHUB_RUN_ID` and `GITHUB_RUN_ATTEMPT`, which the runner sets. The step has an `id`, and the action declares `outputs: fence` with the value of that step's `fence` output. The CLI writes it: when `GITHUB_OUTPUT` is set and the take holds the token, it appends `fence=<n>` to that file (the file append is passed in as a function, so the test does not touch the disk). A later step reads `${{ steps.<id>.outputs.fence }}`, deploys with it, and runs `baton check`. The app README holds a short workflow: take, deploy, and `baton pass` as a last step with `if: always()`.

### Demo (`demo/race.ts`)

`node demo/race.ts --as alice --at <epoch ms> --token deploy:demo`: sleeps until `--at`, then calls `run(["take", token], …)` of the CLI with the key derived as for any run. It prints `alice: received (fence 0)` or `bob: queued (1)` and exits with the CLI's code. The README gives the two commands, with `AT=$(( ($(date +%s) + 5) * 1000 ))` shared between the two terminals. Both requests leave in the same millisecond, and the kit decides who wins.

### Board (`/baton`, read only; Requirement 11)

Four files in `apps/deploy-baton/src`, and no change to the JSON API:

- `board.ts`: pure, no import, no DOM, so the tests and the browser run the same file. `boardView(answer, ageMs)` turns one answer of `/api/status` (any status code; any value at all) into the board's view: `held`, `delivered`, `free` (a token that does not exist yet, or one that was let go, is free and not an error), `invalid` or `unreadable`, with the holder, the fence, the time held and left (counted on between two reads by `ageMs`), `fraction` (the length of the ink line), `expired`, and the queue in order. `pollDue(state, now)` is the ghost's polling rule (`apps/noppera/src/client/poll.ts`) with an interval of 10 seconds: never while the tab is hidden, never after 10 minutes without a touch. `spanText` writes a time for people. It also knows `{ "result": "free" }` (the answer to `board=1` for a token that does not exist, below) and `demoLabel(name)`, which writes `ana (a person)`, `ci:web (a CI job)`, `kiro-agent (an agent, via MCP)` for the three demo names and returns any other name unchanged. `DEMO_TOKEN` (`demo:loop`) and the three names live here, because this file has no import and the browser, `api.ts` and `demo-loop.ts` all need them.
- **The delivered clock (Requirements 11.10, 18.2).** A delivered baton counts down its delivery lease, which is not the hold. The board labels it "To be taken within" (`leftLabel`, set by `board-client.ts` from `view.kind`). `createBaton` takes `deliveryLeaseMs` (default 10 minutes, validated like `holdMs`), and the demo target passes its 20-second hold, so its delivered state never shows more than 20 seconds. The Property 13 test runs with that option and asserts that `leftMs` never exceeds the hold.
- `board-client.ts`: the script. It reads `<page address>/api/status?token=<id>&board=1` (default `deploy:web`, `?token=` changes it), paints with `textContent` only, and checks `pollDue` once a second. It has no `POST` and no control. On `demo:loop` it shows the labels from `demoLabel` and the "simulated" line (the line is in the page, hidden until then).
- **Where the 404 is fixed (Requirement 11.2).** Two ways were weighed: the board route embeds the first state in the page, or the board asks in a way that is answered 200. Embedding needs the HTML route to wake a Durable Object (today the page costs no object request) and does not help the next poll. So the board asks with `board=1`. In `planBaton`, `GET /api/status` with `board=1` turns exactly one answer, `{ "error": "no-such-token" }`, into `200 { "result": "free" }`. Every other answer (`status`, `bad-input` 400) is untouched, and so is every request without `board=1`. The CLI and the MCP tools never send it, so their answers and tests are unchanged. A token id that is not valid stays 400 (the board shows "Not a token").
- `board-page.ts`: `boardPage(batonUrl)`, the HTML as a string with no import (so the Worker can use it): the ghost page's paper, ink and serif; no cards; red only for a hold that ran out, a refusal and the queue's numbers. Under the board: the CLI commands with this address filled in, and one line saying that an agent can hold the baton through the MCP server. The address is escaped.
- Serving: `GET /baton` and `GET /baton/` (any query) return the page, on the edge Worker (`apps/edge/src/router.ts`, no Durable Object is woken) and on `apps/host`. The script is `/board/board-client.js` and `/board/board.js`: the edge build writes them into `dist/edge` with the types stripped (`build/assets.ts`), and `apps/host` strips them on request. The standalone server (`server.ts`) has no page.
- The board never writes. Names are labels, not accounts, so a public take or pass button would let anyone block a deploy.

### MCP server (`bin/mcp.ts`, `src/mcp-tools.ts`)

An agent is a caller like any other. The MCP server is a client of the local HTTP server (through `src/client.ts`), so the agent, the CLI and CI contend for the same token under the same rules (Requirement 14.2).

**Tools.** The name comes from `BATON_AS` of the MCP process, never from an argument.

| Tool | Arguments | Request | Text line (the CLI's line) |
|---|---|---|---|
| `baton_status` | `{ token }` | `GET /api/status` | the lines of `baton status` (holder, state, fence, time, queue) |
| `baton_take` | `{ token, key?, at? }` | `POST /api/take` | `received (fence 4)`, `already holding (fence 4)`, `queued (1), held by bob`, `lost: held by bob` |
| `baton_pass` | `{ token, to, key? }` | `POST /api/pass` with `to` | `passed to bob`, `refused: <reason>` |
| `baton_release` | `{ token, key? }` | `POST /api/pass` without `to` | `passed to <head of the queue>`, `released`, `refused: <reason>` |

The structured answer (`structuredContent`) is the server's JSON answer. For `baton_take` it also has `holding` (true only for `received` and `already-holding`), and for `queued` and `lost` it has `holder` and `state` (one extra status read, so that the agent can tell the user who holds the token). `isError` is true whenever the call did not give what was asked (Requirement 14.10).

**The handlers** are made by `createTools(deps)`, with `deps = { url, as, fetch, random, now, sleep }` (`as` is checked with `normalizeName`, and `createTools` throws if it is invalid). It returns one function per tool, each taking its arguments as `unknown` and returning `{ text, structured, isError }`. A handler reads only the arguments of its own tool (so an `as` in the arguments is ignored and the name sent is always `deps.as`), checks them (`bad-input` without sending), makes the key (`key` or `mcp:<random>`), and for `baton_take` with `at` waits with `sleep` until `at` (checked against `now`; more than 5 minutes ahead is `bad-input`). Nothing here starts a process, so the tests call the handlers directly with a `fetch` pointed at a server on port 0.

**`bin/mcp.ts`** is the only file that imports the SDK. It reads `BATON_AS` (exit 2 on stderr if it is missing or invalid) and `BATON_URL`, builds the handlers, creates `McpServer`, registers the four tools with `registerTool` and a `zod` shape for the arguments, turns each `{ text, structured, isError }` into `{ content: [{ type: "text", text }], structuredContent, isError }`, and connects `StdioServerTransport`. It prints nothing on stdout of its own. The exact SDK calls are confirmed against the installed version when it is written.

**SDK version.** The request names `@modelcontextprotocol/sdk`. As of now that is the v1 line, which is in maintenance (bug and security fixes). The current stable release is v2, which ships as `@modelcontextprotocol/server` and `@modelcontextprotocol/client`, and v1 will not get the newest protocol revision. The design follows the request (v1). Because only `bin/mcp.ts` touches the SDK and the handlers are plain functions, moving to v2 later changes that one file.

### Kiro registration and steering

`.kiro/settings/mcp.json` (Requirement 14.14). The path is relative to the workspace root, which is where Kiro starts the process:

```json
{
  "mcpServers": {
    "deploy-baton": {
      "command": "node",
      "args": ["apps/deploy-baton/bin/mcp.ts"],
      "env": { "BATON_URL": "http://127.0.0.1:5180", "BATON_AS": "kiro-agent" },
      "disabled": false,
      "autoApprove": ["baton_status"]
    }
  }
}
```

Only `baton_status` is auto-approved. A take, a pass or a release asks the user first. The file does not exist yet in the repository, so it is created, not edited.

`.kiro/steering/deploy-baton.md`, `inclusion: always` (Requirement 14.15):

```markdown
---
inclusion: always
---
# Deploy Baton: one right to deploy

Only one party may deploy to a target at a time. The baton for a target (a token id such as `deploy:web`) says who. You are `kiro-agent`.

- Before anything that deploys or releases (a deploy script, a release, a change to production), call `baton_take` for the target.
- Continue only if the answer is `received` or `already-holding`. Keep the fence number it gives you, and give it to the deploy if the deploy takes one.
- If the answer is `queued` or `lost`, stop. Tell the user who holds the baton (the answer names the holder) and wait for the user.
- When you are finished, or if the work fails, call `baton_release`. If the user names the next person, call `baton_pass` to that person instead.
- Never deploy without holding the baton. Never use the shell, the `baton` command, or the server's address directly to take, pass, or get around it.
- If a tool says the server cannot be reached, stop and tell the user. Do not deploy.
```

### Fencing: the guard and the example deploy (`src/fence.ts`, `demo/deploy.ts`)

```ts
type GuardResult =
  | { ok: true; highest: number }
  | { ok: false; highest: number | null; reason: "stale" | "invalid" };

/** Pure. `highest` is the highest fence accepted so far, or null. A fence equal to `highest` is accepted (the same holder acting again). */
export function acceptFence(highest: number | null, fence: unknown): GuardResult;
```

`demo/deploy.ts` is an example of a deploy target: `node demo/deploy.ts --target web --fence 4 [--state <file>]`. Its logic is `deploy(args, io)` with `io = { read(): string | null; write(text: string): void }`, so a test uses an object and the script uses a file (default `dist/deploy-baton/<target>.fence`, not committed). It reads `highest`, calls `acceptFence`, and on `ok` writes the new `highest` and prints `deployed web with fence 4`. On a rejection it prints `refused: stale fence 3 (highest accepted 4)` (or `refused: invalid fence`) and exits 1 without writing.

**What fencing gives, and what it does not** (Requirement 15.11):

- The fence is the kit's hop version, so it only goes up, and each number belongs to exactly one holder. A holder who lost the baton (someone took it after the hold limit, or the token was passed on) holds an older number
- The guard rejects the old number only after the target has seen a newer one. If the old holder acts before the new holder's first action reaches the target, the guard has nothing higher to compare with and accepts it. So the deploy also runs `baton check <token> --fence <n>` right before it acts: `check` is true only if the caller is the holder now and `n` is current. A small window between the check and the act remains, and the guard narrows it from the other side
- The guard's state belongs to the target and must change atomically (read the highest, compare, write it). The example is single-process
- With the memory store the numbers start again at 0 when the server restarts, and a guard that has seen higher numbers then rejects every new one until its `highest` is reset. It fails safe. A durable store (the DynamoDB store of the kit) keeps the numbers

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
| `state.version` | `version` and `fence` (the same number) |
| `now − state.since` | `heldForMs` |
| `max(0, since + holdMs − now)` if held; `max(0, deliveryDeadline − now)` if delivered; 0 if released | `leftMs` |
| `queue.map(w => w.participant)` | `queue` |

## Correctness Properties

The properties are in `apps/deploy-baton/test/*.pbt.test.ts`. fast-check, and the number of runs can be changed with `PBT_RUNS` (default 200). Every property runs the core on a fresh `memoryStore` with a clock the test sets. Time passes only by moving that clock.

### Property 1: One winner when callers arrive together

*For any* number of callers from 2 to 20, all taking an unknown token at the same moment (started together with `Promise.all`, in any order of names), exactly one answer is `received`, all others are `queued`, the positions of the others are exactly 1 to N−1 with no repeat, and `status` then shows the winner as holder, state "held", and the queue in the order of the positions.

**Validates: Requirements 1.1, 1.2, 4.1, 4.2, 4.4, 4.5**

### Property 2: A resend gives the same answer and changes nothing

*For any* sequence of takes and passes by any callers on one token, with the clock moving between them, if a request that was accepted (answered `received`, `already-holding`, `queued` or `handed`) is sent again with the same key at any later point (once or several times, with other requests and time passing in between), the answer is exactly the first answer, and `status` and the kit's history are the same before and after the resend. A take that created the token answers `received` (with fence 0) on every resend while its caller still holds the token. The one exception to "the first answer" is a recorded `received` or `already-holding`, which is judged against the token as it is now: while the caller is the holder in the state "held" it is the same word with the current fence (the number the caller holds now, which is the first one unless the caller has lost the token and got it back), and when the caller is not, it is answered `lost`, with no fence. Nothing changes either way. A key reused for a different request is `key-reused` and changes nothing.

**Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 1.3, 15.4**

### Property 3: Always one holder, and the holder is never queued

*For any* sequence of takes and passes by any callers, with the clock moving, and including refused requests, after every step the token has exactly one holder (a valid name), the holder is not in the queue, nobody is in the queue twice, the version equals the number of handovers recorded so far with no gap, and the model's expected holder matches `status`.

**Validates: Requirements 4.1, 2.1, 2.2, 6.1, 6.2, 6.4**

### Property 4: The hold limit and the delivery lease

*For any* token in the state "held" with any queue, and any time since the holder became the holder: a take by a caller other than the holder receives the token only if the time is at least the hold time (the tests use 30 minutes as an explicit `holdMs`) and either the caller is at the head of the queue or the queue is empty (Requirement 1.7), and is `queued` otherwise. The holder's own take after the limit is `lost`, not `already-holding` (Requirement 17.2). *For any* token in the state "delivered", and any time since it was passed: a take by a caller other than the named holder receives the token if and only if the time is at least 10 minutes; before that the caller is queued. The named holder's take is always `received` with no handover, and the hold limit then counts from that take. The limits are exact: the answer changes between 30 minutes minus 1 ms and 30 minutes, and between 10 minutes minus 1 ms and 10 minutes. Time alone never changes `status`'s holder.

**Validates: Requirements 1.5, 1.7, 3.1, 3.2, 3.3, 3.4, 3.5**

### Property 5: Only the holder passes, and a refusal changes nothing

*For any* sequence of takes and passes with the clock moving, a pass by a caller who is not the holder answers `not-holder`, a pass by the holder to themselves answers `self-pass`, a pass on an unknown token answers `no-such-token`, and a pass with an invalid name or key answers `bad-input`. A pass by the holder to someone else answers `handed`, makes that caller the holder in the state "delivered", and removes them from the queue if they were in it. A holder who is "delivered" may pass. In every refused case `status`, the queue, and the history are the same as before the request, including the idempotency record that would make a later valid request with the same key fail.

**Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 1.6**

### Property 6: The key derivation

*For any* values of `GITHUB_RUN_ID`, command, token, and caller, `deriveKey` gives the same key for the same inputs, a different key when any of the run id, the attempt (not set counts as none), the command, the token, the caller or the named next holder (a release counts as none) differs, and changing only one of them is enough (so the same run and the same attempt always give the same key, and a re-run, a new attempt, gives a new one), `--key` over `BATON_KEY` over the derived key, a key that is always valid for the core (1 to 200 characters of the allowed set), and, without `GITHUB_RUN_ID` and without a given key, a key that differs between two runs.

**Validates: Requirements 8.8, 8.13, 8.14, 8.15, 9.4, 5.3**

### Property 7: Releasing

*For any* sequence of takes, named passes, releases, resends and time passing, after every step the token has exactly one holder on record, the holder is not in the queue, and the core agrees with a model. A release by the holder with a non-empty queue gives the token to the head of the queue in the state "delivered" (one handover). A release with an empty queue changes the state to "released" and adds no handover, and a release of a released token changes nothing. A release by a non-holder answers `not-holder`, on an unknown token `no-such-token`, and changes nothing. A resend of a release gives its first answer and changes nothing. *For any* 2 to 20 callers (other than the releaser) who take a released token at the same moment, exactly one receives it, the others are queued with positions 1 to N−1 and no repeat, and the winner is the holder in the state "held". The releaser's own take on a released token answers `already-holding` and changes nothing. The hold limit and the delivery lease never apply to a released token (it can be taken after any time has passed, by the first caller).

**Validates: Requirements 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9, 13.10, 4.1**

### Property 8: The fencing number

*For any* sequence of takes, named passes, releases, resends, checks and time passing:

- `status.fence` equals `status.version`, never decreases, and goes up by exactly one at a step if and only if the holder changed at that step (a take that received with a handover, a named pass, a release to the head of the queue). A confirm, a release with an empty queue, a queued take, a refused request and a resend leave it as it was. The first holder has fence 0
- Every answer that carries a fence (`received`, `already-holding`) is given to the caller who is the holder in the state "held" at that moment, and carries the current fence. Over the whole sequence, no fence is given to two different callers
- A resent `received` or `already-holding` whose caller is no longer the holder in the state "held" is answered `lost`, with no fence
- `check(token, who, n)` is `current` if and only if `who` is the holder, the state is "held", and `n` is the current fence. So a number given to a holder before the right changed hands is `stale` afterwards, and a released token is `stale` for every number and every caller

**Validates: Requirements 15.1, 15.2, 15.3, 15.4, 15.5**

### Property 9: The guard never accepts an older number

*For any* sequence of values given one after the other to `acceptFence` (whole numbers, and also negative numbers, fractions, `NaN`, strings and nothing), passing on the `highest` it returns: every accepted value is a whole number from 0 up and not lower than the `highest` before it, so the accepted numbers never decrease and `highest` is the largest accepted so far. Every value lower than `highest` is rejected, and so is anything that is not a whole number from 0 up. A rejection gives back the same `highest`. An equal number is accepted. *For any* sequence of takes, passes, releases and time on the core, a guard that is given the fence of each holder's deploy rejects every earlier holder's number once a later holder's number has been accepted. The example deploy script, given a stale number, refuses it and leaves what it stored as it was.

**Validates: Requirements 15.9, 15.10**

### Property 10: Every kind of caller, one right

*For any* 2 to 12 callers of the three kinds (MCP tool handlers, `run` of the CLI, and the core called directly on the same store) taking a token that does not exist at the same moment, exactly one answer is `received` with fence 0 (and `holding` is true for the MCP caller), all the others are `queued` with positions 1 to N−1 and no repeat, and `status` shows the winner as holder and the others in the queue in the order of their positions. *For any* sequence of takes, passes and releases made by callers of the three kinds in any order, some of them at the same moment, after every step the token has exactly one holder and the holder is not in the queue, every answer and every status is the same as in a run of the same sequence on the core alone (which Properties 2 to 5 and 7 check against their model), so the way in makes no difference, and an accepted call sent again with the same key by any kind gives the first answer (or `lost`) and never takes or queues twice. (A request that was refused recorded nothing, Requirement 5.2, so sending it again is a new request, decided against the token as it is then, and the same by every way in.) A name given in the arguments of an MCP tool, including `as`, never changes the name that is sent.

**Validates: Requirements 14.2, 14.3, 14.6, 16.1, 16.2, 16.3, 16.4, 4.1**

### Property 11: The lease

*For any* sequence of takes, passes, releases and checks by several names, with the clock moving forward by arbitrary amounts (including past the hold time), on a core with a `holdMs` set by the test, on a fresh store:

- (a) after every step there is exactly one holder, who is not in the queue, and the versions of the hops have no gap
- (b) once a hold has expired and someone else has received, every fence given before is `stale` to `check` and is rejected by `acceptFence` after the new holder's fence was accepted
- (c) the fences handed out (in `received` and `already-holding` answers) never decrease over the sequence and are never given to two different callers
- (d) a caller who is queued when a hold expires is not lost: the next take by the head of the queue receives the token, and the queue behind it keeps its order

*Examples* (`test/lease.test.ts`): the default is 10 minutes; `holdMs` changes the limit exactly (limit minus 1 ms, limit); `holdMs` below 1000 or not a whole number throws; `readHoldMs` for unset, valid, below 1000, a fraction, text, empty and negative; the server uses `holdMs`; the old holder's `check`, `take`, `pass` and release after an expiry; the empty-queue newcomer receives at once; a resend after an expiry changes nothing.

**Validates: Requirements 17.1 to 17.5, 4.1, 15.2, 15.9, 3.1, 1.7**

### Property 12: The board shows what the baton says

*For any* status answer of the real baton (a token held for any time with any queue, a hold that ran out, a token let go with nobody waiting, a token that does not exist), `boardView` shows the same holder, the same queue in the same order, and the time left and held that the answer has, counted on by the time since it was read; a token that does not exist is `free` and not an error; the time left never goes below 0 or up with time, the ink fraction stays from 0 to 1, and `expired` is true exactly when no time is left. *For any* value at all, `boardView` does not throw. `pollDue` is false while the tab is hidden and after 10 minutes without a touch, and otherwise true exactly when 10 seconds have passed. `{ "result": "free" }` is `free`. With `board=1`, `planBaton` answers a token that does not exist 200 `free` and answers every other request exactly as it does without `board=1`. The page has no control that writes, and the address it is given never becomes markup.

**Validates: Requirements 11.1, 11.2, 11.3, 11.4, 11.5, 11.6**

### Property 13: The demo loop keeps the promises of the kit

*For any* number of steps and *any* waits between them (the planned wait plus any extra, up to 20 minutes), when `performLoopStep` runs on the real `createBaton` with `holdMs` 20 seconds: after every step the status is a status (never an error once the first step has run); the holder is one of the three demo names and is never in the queue; no name is in the queue twice; the fence never decreases; a `released` token has an empty queue (so the loop never stops with a non-empty queue and no holder); and every planned wait is from 6 to 25 seconds. *For any* view, `planStep` names only the three demo callers, and never has the holder take its own token. With no extra wait, the fence has gone up by at least 8 after 60 steps, so the loop does move. A `demo:*` take or pass through `planBaton` is answered 403 `demo-token`, changes nothing, and wakes no store; a `demo:<other>` status is answered as a token that does not exist.

**Validates: Requirements 18.1 to 18.4, 18.6**

### The demo loop (`demo:loop`; Requirement 18)

- `src/demo-loop.ts` (types only imported; no clock, no I/O): `planStep(view, n)` returns `{ action, delayMs }`, with `action` one of `take(as)`, `pass(as, to?)` (no `to` is a release) or `wait`. The rules, in this order: no token yet: `ana`, `ci:web` or `kiro-agent` (by `n`) takes it. A delivered token: its named holder takes it (the confirmation). A released token: a caller other than the holder takes it. An expired hold: the head of the queue takes it (the expiry hand-over; with an empty queue, any other caller). A live hold with fewer than 2 waiting and someone not yet in line: that caller takes it and is queued. Otherwise the holder acts, by `n mod 5`: 4 is `wait` (let the hold run out; the wait is the time left plus 1.5 s), 0 and 2 pass by name to the head of the queue, 1 and 3 release. So a hold ends by a pass most of the time and by running out one step in five.
- `performLoopStep(baton, n)` reads `baton.status`, plans, performs the step with `baton.take` or `baton.pass` and the key `loop:<n>`, and returns the plan. An answer that is an error (a key reused after a retry, a busy) is ignored: the next step looks at the status again.
- **Drive (edge only, `apps/edge/src/baton-object.ts`).** The object keeps `loop:n` (steps done), `loop:next` (when the next is due) and `loop:seen` (the last request). A status request for `demo:loop` sets `loop:seen`, runs the step that is due (one at most: after a step `loop:next` is a wait ahead, so a second one is never due at once), and sets the alarm to `loop:next`. The alarm does the same, and sets the alarm again only if `now - loop:seen < 60 s`. The object uses a `createBaton` with `holdMs` 20 s for this token. The Worker routes `demo:loop` status and check to its object, and refuses writes to any `demo:*` token before any object (`api.ts`).
- **Cost** (the numbers are in `.kiro/specs/hosting/design.md`): at most one alarm per 6 seconds while watched, and none unwatched.
- **Node hosts:** absent (Requirement 18.8).

## Error Handling

| Situation | Core answer | Server | CLI output and exit |
|---|---|---|---|
| The holder's hold expired (take, check, pass) | `lost` / `stale` with `expired: true` / `not-holder` | 409 | `lost: hold of <name> expired` / `stale: hold of <name> expired, fence <n>` / `refused: not-holder`, 1 |
| `BATON_HOLD_MS` invalid | — | the server does not start | message on stderr, 2 |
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
| An old `received` or `already-holding` that is no longer true, or the releaser's take of a released token | `lost` | 409 | `lost: held by <name>` or `lost: you released it`, 1 |
| `check` with a number that is not current, or by a caller who is not the holder in the state "held" | `stale` | 409 | `stale: held by <name>, fence <n>`, 1 |
| MCP: an `at` more than 5 minutes ahead, an invalid `key`, `token` or `to` | `bad-input` (nothing sent) | — | tool result with `isError`, and the text `refused: bad-input` |
| MCP: `BATON_AS` missing or invalid | — | — | the process exits 2 with the reason on stderr, before it serves |
| MCP: the server cannot be reached | — | — | tool result with `isError` and the reason (after 3 tries with the same key) |
| The deploy target's guard gets a number lower than the highest it accepted | — | — | `refused: stale fence <n> (highest accepted <m>)`, 1 |
| Server not reachable | — | — | reason on stderr, 2 (after 3 tries with the same key) |
| A resend of the take that created the token with a different key on a later `pass` | not detected: the creating key is not in the kit's key records | — | The derived key contains the command, so the CLI never does this. A hand-written client can |

## Testing Strategy

- **PBT**: Properties 1 to 10 in `test/*.pbt.test.ts` (`baton.pbt.test.ts` for 1 to 5 and 7, `key.pbt.test.ts` for 6, `fencing.pbt.test.ts` for 8 and 9, `mixed.pbt.test.ts` for 10). `corepack pnpm --filter @one-baton/deploy-baton test`. The hook `deploy-baton-tests-on-save` runs it on every save under `apps/deploy-baton`. Properties 2 to 5 compare the core with a small model (holder, state, since, deadline, queue, recorded answers) that is rewritten in the test, not taken from the kit
- **Releases in every sequence**: the shared sequence runner of `test/baton.pbt.test.ts` has a `release` step, so Properties 2, 3 and 5 also run with releases mixed in. Property 7 adds the checks that are specific to a release (the head of the queue, the released state, one winner among simultaneous takers)
- **Break it and check**: for each new property, break the code once on purpose and check that the test fails (task 3.5). Candidates: create the token without the creating-key check (Property 2), build the kit with the default `maxRetries` (Property 1), use `>` instead of `>=` at a limit (Property 4), let anyone take an expired hold (Property 4), drop the self-pass check (Property 5), leave the key out of the derived key's command part (Property 6)
- **Examples**: `test/cli.test.ts` runs the CLI's `run` against a server started on port 0 with a set clock: exit codes for received, queued, lost, handed, refused, and unreachable (2); `--as` over `BATON_AS`; the same key on the three tries of a failed connection; no name taken from the machine. `test/server.test.ts`: the status codes of Requirement 7.5 and the rejection of a bad body. `test/action.test.ts` reads `action.yml` and checks the three inputs, that `BATON_AS` and `BATON_URL` come from `env`, and that no input is put in the script text
- **Demo check**: run `demo/race.ts` in two processes against a server; exactly one prints `received` and the other `queued (1)`. Checked by hand, and once from a test that starts two `run` calls with `Promise.all`
- **Existing tests that change** (the spec changed, the checks are not weakened): `baton.pbt.test.ts` expects `received` and `already-holding` answers to carry a `fence`, and a resend of one whose caller no longer holds the token to be `lost`; the model gains the fence. `cli.test.ts` expects `received (fence N)` and `already holding (fence N)`, and `lost` to come from the core with no second request. `race.test.ts` expects the winner's line to start with `received`. `server.test.ts` has the new answers and the `check` route
- **MCP examples** (`test/mcp-tools.test.ts`, no process, handlers called directly against a server on port 0): each tool's text line and structured answer; `holding`; `isError`; an `as` in the arguments never changes the name that is sent; the key is the given `key` or a made one, and a repeated call with it gives the first answer; `at` waits (with an injected clock and sleep), a past `at` sends at once, an `at` more than 5 minutes ahead is `bad-input` and sends nothing; `queued` and `lost` add the holder; an unreachable server gives `isError` after 3 tries with one key. `createTools` throws for an invalid name
- **Config examples** (`test/config.test.ts`): `.kiro/settings/mcp.json` has the entry of Requirement 14.14 and only `baton_status` in `autoApprove`; `.kiro/steering/deploy-baton.md` has `inclusion: always` and names the four tools and the rules of Requirement 14.15; `action.yml` has the output `fence`
- **Check and fence examples**: `baton check` exit codes, and `GITHUB_OUTPUT` getting `fence=<n>` (with an injected append function); `demo/deploy.ts` with an in-memory `io`
- **Not verified**: the MCP server running inside Kiro with a real model (the handlers are tested; the SDK wiring in `bin/mcp.ts` is checked by hand, once, with Kiro's MCP panel and a three-way race). The action running on a real GitHub runner (`.github/workflows/ci.yml` starts the server on the runner's localhost and uses the action against it once; until that workflow has run on GitHub, the action has been checked only by reading it and by `test/action.test.ts`).
- **Board examples and property** (`test/board.pbt.test.ts`, `apps/edge/test/router.test.ts`, `apps/host/test/host.test.ts`): `boardView` of the real baton's status (holder, queue order, time left, expired, released, a token that does not exist is free, a bad token is invalid, any value never throws, counting on between reads never goes out of range), `pollDue`, `spanText`, the page has no control that writes and escapes its address; both hosts return the page for `/baton`, `/baton/` and either with a token, and the script files; `/baton/api/status` of an unknown token keeps answering 404 `no-such-token`. Not checked: the page in a real browser (the owner looks at it) Behavior across more than one server process (the store is memory). Authentication: a name is a label, and anyone who can reach the server can claim any name
- **Decision made (was task 10)**: a CI re-run keeps `GITHUB_RUN_ID` and gets a new `GITHUB_RUN_ATTEMPT`. The owner decided to put the attempt in the derived key when it is set (Requirement 8.8). A job that was queued and is re-run after it has been passed the token now decides afresh and can get through. One attempt keeps one key, so it never takes or queues twice. Across attempts the kit queues a name only once and answers `already-holding` to a holder, so a re-run does not take or queue twice either. The key tests of Property 6 change only the attempt

## Team tokens (Requirements 19 to 23)

### Where it sits

```
 request ──▶ gate (src/gate.ts) ──▶ planBaton (src/api.ts) ──▶ baton core (unchanged)
              │ no auth configured: the request goes through as it is
              │ no Authorization header: playground (token ids without "/"), through as it is
              │ header: verify with the kit ──▶ 401 | 403 | the same request with token id "team/x" and a caller attached
```

`gate(req, auth)` is the one place that knows about tokens. `auth` is anything with `verify(token)` (the kit's `createCallerAuth(...)` fits as it is), so `api.ts` and `gate.ts` do not need the secrets, and the tests can use a fake clock. The gate runs before `planBaton`, in the Node handler (`handleBaton(baton, log, req, { auth, kinds })`) and in the Worker's router. The core never sees a token.

**Telling the playground from a team.** The `Authorization` header. A header always means a team (or 401). No header always means the playground. Alternatives considered: a `team` query parameter or a `?token=` in the address (a token would end up in logs and history), a cookie (not sent by the CLI, the action or the MCP server), a default team (a missing secret would silently use it). The header is the only one that every client already sends the same way.

**Namespacing.** `scopedTokenId(team, x) = team/x`. The playground has no prefix, so everything that exists today (`deploy:web`, `demo:loop`, the edge's `demo:` routing, the board's links) is untouched. The one price: with auth configured, a playground token id may not contain `/` (400), because `acme/deploy:web` must belong only to team `acme`. Without auth configured nothing changes, `/` included.

**The gate, step by step** (only for `GET /api/status`, `GET /api/check`, `POST /api/take`, `POST /api/pass`):

1. No auth configured: pass the request through unchanged.
2. No `Authorization` header: for a request whose token id contains `/`, `400 bad-input`; otherwise pass through unchanged.
3. Header: `^Bearer +(\S+)$` (case-insensitive scheme) else `401 unauthorized (malformed-header)`. `verify` fails: `401 unauthorized (<kit reason>)`. Team `playground`: `401 (reserved-team)`. A name the core would not take: `401 (bad-name)`.
4. A request whose token id or body is not valid is passed through (with the caller attached) so that the core and `planBaton` give their usual `bad-input` / `bad-request` before any store is touched. The gate rewrites only what `planBaton` would accept (it uses the same body parser).
5. Scope: `mayTouch(caller, rawTokenId)` else `403 forbidden (out-of-scope)`.
6. `as` (query for `check`, body for `take` and `pass`): `normalizeName(as) === name` else `403 as-mismatch`.
7. Rewrite: the token id (query or body) becomes `team/x` (checked to be a valid id), and the request carries `caller = { team, name, kind }`. The body is read once and given to `planBaton` as the rewritten text.

**Kinds.** `planBaton` takes an optional `KindBook` (`src/kinds.ts`): `note(token, name, kind)` and `kindsOf(token, names)`. For a request with a caller it calls `note` for `take`, `pass` and `check`, and adds `team` and `kinds` to a `status` answer (and to the board's `free` answer). `memoryKindBook()` is a `Map`; on the Worker the object keeps it in its own key-value storage under `kind:<name>`, writing only when the value changes. The kind is never read by a decision.

**Edge.** The router verifies (it has the secret) and sends the Durable Object the rewritten request (the scoped token id in the query or body), so the object is `idFromName("team/x")`. It adds one internal header, `x-baton-caller` (`{"team","name","kind"}`; every character in it is already restricted by the kit's patterns), to a request that has a caller. The object does not verify: it can only be reached from the Worker, and it trusts that header only to record the kind and to put `team` in a status answer. A request without a caller is forwarded exactly as before (a `content-type` header only). The Worker's `BATON_AUTH_SECRETS` is a Worker secret (`wrangler secret put`), never in `wrangler.jsonc`.

**CLI, action, MCP.** `createClient({ url, token })` adds the header to every request. `src/token-claims.ts` reads a token's claims without the kit (for the name); `baton token issue` and `baton token inspect` are in `src/cli.ts` (`issue` imports the kit dynamically). MCP: `createTools({ url, as?, token? })`.

**Board.** `board.ts` gains `team`, `kinds`, `denied` on `BoardView` and `kindLabel`; `board-client.ts` keeps `teamToken` in a variable and puts it on the status request; `boardPage(url, { teams: true })` adds the field and the playground note. With no option the page is today's page.

### What it does not do

- It does not revoke one token: rotate a secret or let it expire.
- It does not make names unique across kinds: two tokens with the same name in one team are one participant.
- It does not stop strangers from using the playground of a public server (their requests cost Durable Object requests). The playground stays open on purpose (Requirement 20); a private server that wants it off needs a switch this spec does not add.
- A job whose token secret is empty sends no header and reaches the playground, not an error (Requirement 23.2).

## Correctness Properties (team tokens)

Tests: `apps/deploy-baton/test/team.pbt.test.ts`, with examples in `test/team.test.ts`. They drive `handleBaton` with the kit's `createCallerAuth` and a clock the test sets, in one process, on one store.

### Property 14: Teams never meet

*For any* two different teams A and B, and any sequence of requests (take, pass, release, check, status, with any token ids including ids that contain `/` and ids that look like another team's namespace, any keys, and `as` equal to the token's name) made by callers of team A while team B has batons in any state: every status of every token of team B is the same after the sequence as before it, every answer to a team A request contains only names that team A used, and a request by team A for a token id never reaches the token with that id in team B.

**Validates: Requirements 19.7, 19.8, 19.10**

### Property 15: The stored name is the token's name

*For any* sequence of requests by callers with tokens, where each request's `as` is the token's name or any other name: a request whose `as` is not the token's name (normalised) is answered 403 `as-mismatch` and changes nothing, and after any sequence every holder and queue entry in the team's tokens is the name of a token that made an accepted request, or the next holder that such a caller named in a pass (a named pass is the passer's choice). A token whose scope does not cover the token id is answered 403 `out-of-scope` and changes nothing. A bad or expired token is answered 401 and changes nothing, and is never read as no token.

**Validates: Requirements 19.3, 19.5, 19.6, 21.2**

### Property 16: The playground is today

*For any* sequence of requests without a token, with token ids that have no `/`, the answers (status code and body) of a server with auth configured are equal, step by step, to the answers of a server without auth to the same requests at the same clock. With auth configured, a request without a token for an id with `/` is 400 `bad-input` and changes nothing.

**Validates: Requirements 19.2, 20.1, 20.3, 20.4**

### Examples (`test/team.test.ts`, `test/token-cli.test.ts`, the others named in tasks)

- 401 for a missing prefix, a garbled token, a wrong signature, an expired token; 403 for a scope and for `as-mismatch`; the token string is not in the log
- a `status` answer of a team has `team` and `kinds`; the playground's does not
- `baton token issue` prints only the token on stdout and refuses the team `playground`; `baton token inspect` prints the claims and `signature not checked`
- the action has the `auth-token` input and passes it as `BATON_TOKEN` through `env`; `BATON_TARGET` is the target
- `createTools` with a token: the name from the token, kind `agent` only, a mismatching `BATON_AS` refused
- the router with auth: the Durable Object name is `team/x`, the forwarded request carries `x-baton-caller`, a request without a token is forwarded as before
- `boardPage` with `teams: true` has the field and no button or form; without the option it is unchanged; `boardView` of `team`, `kinds` and a 401
