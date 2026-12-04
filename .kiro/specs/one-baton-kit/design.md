# Design Document: One Baton Kit

## Overview

Decisions are pure functions, and writes are one conditional transaction. Because the two are separate, the decisions can be tried thousands of ways with PBT, and the store can be swapped once it passes the contract tests.

```
 caller ──> createBatonKit ──> decide()             … pure function. Only decides the next state and the one write
                     │
                     └──> BatonStore.commit(plan)       … if every condition holds, write everything. If any one fails, write nothing
                             ├─ memoryStore             (tests, the local server)
                             ├─ doStore                 (Durable Object storage: the public site. See .kiro/specs/kit-callers)
                             └─ dynamoStore             (TransactWriteItems. Not verified on a real table)
 commit is ok ──> pass the not-yet-notified hops to onArrive, and clear the mark once delivered (at-least-once)
```

A handover has no "in the middle". The state goes from A to B in one commit.

## Architecture

### One operation (`run` in `packages/kit/src/kit.ts`)

1. Look up the `idempotencyKey` record. If there is one: for the same request, return the recorded result (after sending any not-yet-sent notices); for a different request, `IDEMPOTENCY_MISMATCH`
2. Read the token and the queue. If there is none, `NO_TOKEN`. For `pick` with `appReads`, also read the app records
3. Call `decide()`
4. If there is no write (it was turned down with an error), look up the record again (if a duplicate send of the same request had already committed, return that result). If there is none, return the error
5. `store.commit(plan)`. On `ok`, send the notices and return the result. On `conflict`, start again from step 1 (up to 5 times; beyond that, `CONTENDED`)

The record is looked up again each time because the cause of a conflict can be that "this very request had already committed".

### Write conditions

- Every write is conditioned on "the token's `rev` is still what was read" and moves `rev` forward by 1. A write that only joins the queue is the same. This makes every interleaving equal to some one-at-a-time run (INV-6)
- A success that changes nothing (such as `already-holding`) does not touch the token and writes only the `idempotencyKey` record (no `rev` condition. It was a correct answer at the moment it was read, so it does not compete with other writes)
- `version` is the number of hops and goes up only when the holder changes. What `expectVersion` in `pick` compares against is `rev`

## Components and Interfaces

### Decision (`src/core/decide.ts`)

```ts
// No side effects. It takes now and the config as arguments, so PBT can control time too
function decide<P>(state: TokenState<P>, queue: readonly Waiter[], cmd: Command, now: number,
                   cfg: KitConfig<P>, app?: Record<string, AppItem | null>): Decision<P>;

type Decision<P> = { outcome: Outcome; write: Omit<WritePlan<P>, "idempotency"> | null };
```

The holder changes in exactly one place, `handover()` inside `decide`. It always creates one hop there, and removes the receiver from the queue if they were in it.

| Command | How it is decided |
|---|---|
| `claim` | The holder themselves: if `delivered`, a confirmation (no hop, update `since`); otherwise `already-holding`. Anyone else: they receive it if the status is `released`, the receipt lease has expired, or the hold limit has expired and they are at the head of the queue (not before their own `notBefore`). Otherwise they join the queue |
| `pass` | A non-holder gets `NOT_HOLDER`. With `to`: to themselves is `SELF_PASS`, a non-`directed` policy is `WRONG_POLICY`, a receiver still waiting on `notBefore` is `NOT_BEFORE`, otherwise to the receiver (`delivered`). Without `to`: to the first receivable participant in the queue (`delivered`). If there is none, `released` |
| `pick` | If `expectVersion` differs from `rev`, `CONTENDED`. The holder themselves gets `SELF_PASS`. If `rule.pick` throws, `RULE_REJECTED`. If `handover` is true, the holder changes (`held`). If false, only `payload` changes. In both cases the `appWrites` go into the same write, and the records that were only read go into the conditions |
| `arrange` | A non-holder gets `NOT_HOLDER`. It replaces `payload` and puts the `appWrites` into the same write |

### Kit (`src/kit.ts`)

```ts
const kit = createBatonKit<P>({ store, config, now?, onArrive? });
kit.createToken({ tokenId, firstHolder, place?, payload })
kit.claim(tokenId, { participant, place?, idempotencyKey, notBefore? })
kit.pass(tokenId, { from, to?, idempotencyKey })
kit.pick(tokenId, { participant, place?, index, expectVersion, idempotencyKey, appReads? })
kit.arrange(tokenId, { from, payload, idempotencyKey, appWrites? })
kit.peek(tokenId, participant?)      // changes nothing
kit.history(tokenId, { after?, limit? })
kit.flushNotices(tokenId)            // sends the notices that failed once more
```

### Rule (`policy: "pick"`)

```ts
interface PickRule<P> {
  // A pure function. It is called inside the decision, on every retry. If it throws, that means "this try is not allowed", and nothing is written
  pick(payload: P, index: number, ctx: { participant: string; now: number; app: Record<string, AppItem | null> }):
    { handover: boolean; payload: P; drawn: unknown; appWrites?: AppWrite[] };
}
type AppWrite = { key: string; expectRev: number | null; value: unknown }   // expectRev: null means "must not exist yet"
              | { key: string; expectRev: number; delete: true };
```

### Store (`src/store/types.ts`)

```ts
interface BatonStore {
  load(tokenId): Promise<{ state: TokenState; queue: Waiter[] } | null>;
  create(state, genesis): Promise<"ok" | "exists">;
  commit(tokenId, plan: WritePlan): Promise<"ok" | "conflict">;   // commit everything, or write nothing
  getIdempotency(tokenId, key): Promise<{ requestHash: string; outcome: Outcome } | null>;
  hops(tokenId, opts?): Promise<Hop[]>;
  getApp(keys: string[]): Promise<Record<string, AppItem | null>>;
  pendingNotices(tokenId): Promise<Hop[]>;                        // hops not yet notified, oldest first
  ackNotice(tokenId, version): Promise<void>;
}
```

- `memoryStore`: `commit` checks every condition, and then writes everything in one go
- `faultyStore(inner, nextFault)`: for tests. `crashBeforeCommit` (throws without writing anything), `crashAfterCommit` (writes, then throws = the response is lost), `spuriousConflict` (returns `conflict` without writing)
- `dynamoStore`: a single table. `commit` is one `TransactWriteItems`

| PK | SK | Content |
|---|---|---|
| `TOKEN#<id>` | `STATE` | `rev`, `state` (JSON) |
| `TOKEN#<id>` | `HOP#<version, 10 digits>` | a hop (JSON). Append-only |
| `TOKEN#<id>` | `WAIT#<seq, 12 digits>` | one person in the queue (JSON). `seq` is the `rev` when they joined, and gives the order |
| `TOKEN#<id>` | `MEMBER#<participant>` | the mark that they are in the queue (so nobody joins twice) |
| `TOKEN#<id>` | `NOTICE#<version>` | a hop not yet notified |
| `IDEM#<id>#<key>` | `IDEM` | `requestHash`, `outcome`, `ttl` |
| `APP#<key>` | `APP` | `rev`, `value`. When deleted, it becomes a tombstone and `rev` moves forward |

What goes in the transaction: a Put of STATE (condition `rev = :expected`), Puts of HOP and NOTICE, the queue entries and exits, Update / ConditionCheck for the app records, and a Put of IDEM (condition: does not exist yet). A failed condition and a transaction conflict are `conflict`; any other failure (throttling and so on) is raised as an exception.

## Data Models

```ts
type Status = "held" | "released" | "delivered";
interface Place { country: string; city?: string; lat?: number; lon?: number }   // lat/lon at one decimal place

interface TokenState<P = unknown> {
  tokenId: string;
  version: number;                  // the number of hops
  rev: number;                      // +1 on every write. The write condition
  holder: ParticipantId;            // always one person (INV-1)
  holderPlace: Place | null;
  status: Status;
  since: number;                    // when they became the current holder (or confirmed receipt)
  deliveryDeadline: number | null;  // only when delivered and a deliveryLease is set
  payload: P;                       // the app's own. The kit does not look inside
  createdAt: number;
}
interface Waiter { participant: ParticipantId; place: Place | null; enqueuedAt: number; notBefore: number | null; seq: number }
interface Hop { version: number; from: ParticipantId | null; to: ParticipantId; fromPlace: Place | null; toPlace: Place | null; at: number; km: number }

type Outcome =
  | { result: "received"; hop: Hop | null }
  | { result: "queued"; position: number }
  | { result: "already-holding" }
  | { result: "handed"; hop: Hop }
  | { result: "waiting" }
  | { result: "picked"; handover: boolean; drawn: unknown; hop: Hop | null }
  | { result: "arranged" }
  | { error: "NOT_HOLDER" | "SELF_PASS" | "CONTENDED" | "IDEMPOTENCY_MISMATCH" | "WRONG_POLICY" | "RULE_REJECTED" | "NOT_BEFORE" | "INVALID_INPUT" | "NO_TOKEN" };

interface WritePlan<P = unknown> {
  expectRev: number | null;        // null only when next is null
  next: TokenState<P> | null;      // null: do not change the token, write only the idempotency record
  appendHop: Hop | null;
  dequeue: Waiter | null;
  enqueue: Waiter | null;
  appWrites: AppWrite[];
  appChecks: { key: string; expectRev: number | null }[];   // conditions for records that were only read
  idempotency: { key: string; requestHash: string; outcome: Outcome };
}
```

## Correctness Properties

The properties live in `packages/kit/src/contract/index.ts` and take the store as an argument (`runStoreContract`). `packages/kit/test/props/memory-store.pbt.test.ts` runs them against the memory store. fast-check, 200 runs by default, changeable with `PBT_RUNS`.

### Property 1: Matches a simple model

*For any* sequence of claims, passes, named passes, and resends, the kit's results and the stored state match a simple model that has only the holder, the status, and the queue. A resend returns the same result and changes nothing.

**Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.7, 3.1, 3.2, 3.3, 3.4, 3.6, 5.1, 7.2 (INV-1, INV-2, INV-3, INV-5)**

### Property 2: Expiry and notBefore do not break the invariants

*For any* sequence of claims and passes with time passing in between, there is always one holder, the holder changes only together with a hop, and nobody receives before their own `notBefore`.

**Validates: Requirements 3.5, 12.3 (INV-1, INV-3, INV-5)**

### Property 3: Receipt lease

*For any* receipt lease and elapsed time, a `delivered` token can be received by someone else only after the lease has expired.

**Validates: Requirements 2.5, 12.2**

### Property 4: Hold limit

*For any* hold limit and elapsed time, only the head of the queue can receive an expired token, and nobody can receive it before the limit.

**Validates: Requirements 2.6, 12.1**

### Property 5: Under contention, equal to some serial order

*For any* 2 to 4 operations thrown at the same time, and any interleaving (chosen by the fast-check scheduler), everyone's results and the stored state are the same as running them one at a time in some order.

**Validates: Requirements 4.2, 4.3 (INV-1, INV-6)**

### Property 6: Concurrent claims and concurrent creation

*For any* concurrent claims on a `released` token, exactly one participant receives it and the rest join the queue. Concurrent creation with the same `tokenId` creates exactly one token.

**Validates: Requirements 1.3, 4.1 (INV-1)**

### Property 7: Crash and resend

*For any* sequence of operations mixing a crash before commit, a crash after commit, and spurious conflicts, resending with the same key means no handover is lost or duplicated. An operation that died before the commit leaves nothing behind.

**Validates: Requirements 5.1, 6.1, 6.2, 6.3 (INV-2, INV-4)**

### Property 8: Duplicates of the same request, and the same key on a different request

*For any* copies of the same request that arrive at the same time, everyone receives the same result and at most one hop is added. A different request with the same key as an accepted request is turned away and changes nothing. A resend that differs only in the place is treated as the same request.

**Validates: Requirements 5.2, 5.5, 5.6 (INV-2)**

### Property 9: A commit with any failed condition writes nothing

*For any* write in which one of the conditions fails (`rev`, the idempotency key, the hop number, the queue entries and exits, the writes or checks on app records), the store changes nothing.

**Validates: Requirements 6.3 (INV-4)**

### Property 10: Invalid IDs

*For any* participant ID (claim, pass, pick, arrange) or `idempotencyKey` that is not a string or is empty, the request is turned away with `INVALID_INPUT` and the state does not change. `createToken` throws an exception.

**Validates: Requirements 1.4, 14.1 (INV-1)**

### Property 11: Place

*For any* input (including extra keys, NaN, and out-of-range numbers), a stored `place` has only the four fields, and latitude and longitude are at one decimal place. A place with a country is rounded and kept, a place with only a country keeps only the country, and a place with no country is not stored. Distance is the great-circle distance between the two places, and is 0 if either has no latitude and longitude.

**Validates: Requirements 7.4, 11.1, 11.2, 11.4 (INV-7)**

### Property 12: pick

*For any* sequence of picks and arranges (including stale `expectVersion`, out-of-range values, crashes, and resends), the holder changes only when the rule returns `handover`, and then exactly one hop is added. A turned-away pick changes nothing. The app records advance by the number of committed picks. Of concurrent picks, only one goes through.

**Validates: Requirements 13.2, 13.3, 13.4, 13.5, 13.6, 13.7 (INV-8, INV-4)**

### Property 13: App records

*For any* order of contention, if an app record the rule read changed before the commit, that pick does not commit. A record that was deleted and recreated does not accept a writer with an old `rev`.

**Validates: Requirements 4.4, 13.5, 13.8**

### Property 14: Arrival notices

*For any* sequence of operations and any sequence of handler failures, a notice goes out only after the hop is stored, and in the end it reaches every hop once, in order. A handover whose response was lost is also notified when it is resent.

**Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5**

## Error Handling

| Result | Meaning | What the caller does |
|---|---|---|
| `NOT_HOLDER`, `SELF_PASS`, `WRONG_POLICY`, `NOT_BEFORE`, `INVALID_INPUT`, `NO_TOKEN` | The request cannot hold | Do not resend |
| `RULE_REJECTED` | The app's rule turned it down (or the rule's write was a duplicate) | Do not resend |
| `IDEMPOTENCY_MISMATCH` | A different request with the same key | Make a new key |
| `CONTENDED` | Too busy and the retry limit was reached / the version `pick` was looking at is stale | Re-read, and send with a new key |
| Exception (store failure, injected crash) | It is not known whether it committed | Resend with the same key |

A request turned away with an error is not recorded (INV-4). A failure of `onArrive` after the commit does not affect the token state.

## Testing Strategy

- **PBT** (the 14 properties above): `corepack pnpm --filter @one-baton/kit test:pbt`. 200 runs by the hook on every save, 2,000 runs after a task
- **Examples** (`test/decide.test.ts`): one for each state, checking the result of `decide`. `WRONG_POLICY` for a mismatched policy (2.8, 3.7) is also here
- **Acceptance criteria not turned into properties**: the totals of `history` (7.3) and the content of `peek` (9.1, 9.2) are used only for reading inside the properties, and have no dedicated test. The retention period of the idempotency record (5.3) is a DynamoDB TTL setting, and is not verified
- **Fine input rules** (not written in the requirements): IDs and `idempotencyKey` are at most 200 characters. A `pick` `index` or `expectVersion` that is not an integer, a `notBefore` that is not a finite number, `appReads` that is not an array of strings, and an `arrange` `appWrites` with the same key twice are all `INVALID_INPUT`. A `pick` that arrives when `policy` is not `pick` is `WRONG_POLICY`. `peek` and `history` return null if there is no token. `city` is cut at 80 characters
- **Break it and check**: the implementation was broken 12 ways (removing the `rev` condition, ignoring expiry, not sending notices, and so on), and we checked that the PBT detects all of them (12/3). When a property is added, the same check is done
- **Publishing the contract tests**: `import { runStoreContract } from "@one-baton/kit/contract"`. Point it at your own store and the same 14 properties run
- **Not verified**: a run of the contract tests against `dynamoStore` (waiting on AWS)
