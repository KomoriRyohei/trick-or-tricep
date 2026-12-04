# Requirements Document

## Introduction

One Baton Kit is a kit for handing a one-of-a-kind thing (the "token" below) from holder to holder (people, CI jobs or AI agents).
The kit keeps only two promises: **at any moment, there is exactly one holder**, and **one handover happens exactly once**.
Concurrent access, resends of the same request, and a crash in the middle of processing cannot break either of them.

To be precise: **a state transition is exactly-once, and an arrival notice (onArrive) is at-least-once**. A receiver can deduplicate notices by `tokenId + version`.

This document matches the implementation (`packages/kit`). Whatever is not built yet is left unchecked in tasks.md.

## Glossary

- **Kit**: this kit (what `createBatonKit` returns)
- **Token**: the thing that is handed over. It is identified by a single `tokenId`
- **Participant**: a random ID per browser or CLI. Not a real name or an email
- **Holder**: the participant who holds the token right now. Always one person
- **Status**: `held` (the holder has received it), `released` (the holder let go, but there is no next person yet; the holder stays the participant who let go), or `delivered` (assigned to the next person, who has not seen it yet)
- **Hop**: the record of one handover. Append-only
- **version**: the number of hops. It goes up by 1 each time the holder changes
- **rev**: a number that goes up by 1 on every write to the token. It is the condition for writes (it goes up even for a write that does not change the holder)
- **Queue**: the line of participants waiting for the token
- **Policy**: `queue` (to the head of the queue), `directed` (to a named participant), or `pick` (a participant tries, and the app's rule decides whether the token moves)
- **Rule**: the pure function `rule.pick(payload, index, ctx)` that the app supplies when `policy: "pick"`
- **App record**: a key and value owned by the app, kept in the same store as the kit. It has a `rev`
- **appWrites**: conditional writes to app records. They are committed in the same transaction as the token update

## Requirements

### Requirement 1: Create a token

**User Story:** As a developer, I want to create a token that exists once in the world, so that it starts with exactly one holder from the beginning.

#### Acceptance Criteria

1. WHEN `createToken` is called with a new `tokenId`, THE Kit SHALL create the token with `firstHolder` as the single holder, `version` 0, `rev` 0, and status `held`, and record a hop with `version` 0 (genesis).
2. IF a token with the same `tokenId` already exists, THEN THE Kit SHALL change nothing and return the existing token.
3. WHEN several `createToken` calls with the same `tokenId` happen concurrently, THE Kit SHALL create exactly one token.
4. IF `tokenId` or `firstHolder` is not a non-empty string, THEN THE Kit SHALL create nothing and throw an exception.

### Requirement 2: Receive and queue (claim)

**User Story:** As a participant, I want to receive the token if it is free, and to queue if it is not.

#### Acceptance Criteria

1. WHEN a participant calls `claim` on a token in status `released`, THE Kit SHALL make the caller the new holder, set the status to `held`, record one hop, and return the result `received`.
2. WHEN a participant who is not the holder calls `claim` on a token in status `held` whose hold limit (`maxHold`) has not expired, THE Kit SHALL add that participant to the end of the queue and return the result `queued` with the position in the queue.
3. WHEN the assigned participant calls `claim` on a token in status `delivered`, THE Kit SHALL set the status to `held`, add no hop, and return the result `received` (`hop: null`) (a confirmation of receipt). The hold limit is counted from this time.
4. WHEN the holder, in a status other than `delivered`, calls `claim`, THE Kit SHALL change nothing and return the result `already-holding`.
5. WHEN a different participant calls `claim` on a token in status `delivered` whose receipt lease (`deliveryLease`) has expired, THE Kit SHALL make that participant the new holder and record one hop.
6. WHEN the token is in status `held`, `maxHold` has expired, and the first receivable participant in the queue calls `claim`, THE Kit SHALL hand the token to that participant and remove them from the queue. It does not hand the token to a participant who is not at the head.
7. IF a participant who is already in the queue calls `claim` again, THEN THE Kit SHALL not add them to the queue twice, and SHALL return their current position.
8. WHERE `policy` is `pick`, THE Kit SHALL not accept `claim` or `pass`, and SHALL return the error `WRONG_POLICY`.

### Requirement 3: Hand over (pass)

**User Story:** As a holder, I want to hand the token to the next person. If nobody is there, I want to keep it until someone comes.

#### Acceptance Criteria

1. WHEN the holder calls `pass` without naming anyone, and there is a receivable participant in the queue, THE Kit SHALL, in one atomic operation, make the first receivable participant in the queue the new holder, set the status to `delivered`, remove that participant from the queue, and record the hop.
2. WHEN the holder calls `pass` and there is no receivable participant, THE Kit SHALL set the status to `released` without changing the holder, and return the result `waiting` (the token waits with the holder for the next person).
3. WHEN `policy` is `directed` and the holder calls `pass({ to })`, THE Kit SHALL make `to` the new holder and set the status to `delivered`. If `to` is in the queue, it is removed from the queue.
4. IF a participant who is not the holder calls `pass`, THEN THE Kit SHALL change nothing and return the error `NOT_HOLDER`.
5. WHEN a participant has `notBefore` (does not receive before this time), THE Kit SHALL not hand the token to that participant before that time. This holds on every path: a handover from the queue, a `claim` on `released`, a `claim` after expiry, and a named `pass` (error `NOT_BEFORE`).
6. IF the holder calls `pass({ to })` with themselves, THEN THE Kit SHALL change nothing and return the error `SELF_PASS`.
7. IF `pass({ to })` arrives while `policy` is not `directed`, THEN THE Kit SHALL change nothing and return the error `WRONG_POLICY`.

### Requirement 4: Concurrent access

**User Story:** As a developer, I want a guarantee that the token is never duplicated or lost, however many people arrive at once.

#### Acceptance Criteria

1. WHEN two or more participants call `claim` at the same time on the same `released` token, THE Kit SHALL make exactly one of them the holder and add the rest to the queue.
2. WHEN several operations happen at the same time, THE Kit SHALL produce the same state and the same results as running them one at a time in some order.
3. WHEN the store reports a conditional-write conflict, THE Kit SHALL re-read the latest state and redo the decision, up to a retry limit (default 5).
4. IF the retry limit is reached, THEN THE Kit SHALL return the error `CONTENDED` without changing the state.

### Requirement 5: Resend

**User Story:** As a developer, I want a request resent after a dropped connection to never hand the token over twice.

#### Acceptance Criteria

1. WHEN the same request with the same `idempotencyKey` as an accepted request arrives again, THE Kit SHALL return the first result as-is and add no hop. This also holds for successes that changed nothing (`already-holding`, an already-queued `queued`, a `waiting` on an already `released` token).
2. IF a request with a different body arrives with the same `idempotencyKey` as an accepted request, THEN THE Kit SHALL change nothing and return the error `IDEMPOTENCY_MISMATCH`.
3. THE Kit SHALL keep the `idempotencyKey` record for at least 24 hours (the DynamoDB store uses a 48-hour TTL; the memory store never deletes it).
4. THE Kit SHALL not record a request it turned down with an error (it leaves nothing behind). A request sent again later with the same key is decided afresh against the state at that time.
5. THE Kit SHALL compare whether two requests are the same by their content without the place (`place`) (a resend over a different connection is treated as the same request).
6. WHEN several copies of the same request arrive at the same time, THE Kit SHALL return the same result to all of them and add at most one hop.

### Requirement 6: Crash

**User Story:** As a developer, I want the token never to vanish or become two, even if the process dies partway.

#### Acceptance Criteria

1. IF the process dies before the commit, THEN THE Kit SHALL have changed no state at all (not the queue, the hops, the holder, the `idempotencyKey` record, or the app records).
2. IF the process dies after the commit and before the response, THEN THE Kit SHALL return the committed result to a resend with the same `idempotencyKey`.
3. THE Kit SHALL either commit all of these together or commit none: the change of holder, the added hop, the queue changes, the `idempotencyKey` record, the app writes, and the not-yet-notified mark.

### Requirement 7: The journey record (history)

**User Story:** As a participant, I want to keep seeing where the token has been.

#### Acceptance Criteria

1. THE Kit SHALL append a hop (`version`, `from`, `to`, `at`, `fromPlace`, `toPlace`, `km`) on every handover, and SHALL never rewrite or delete one.
2. THE Kit SHALL raise the hop `version` by 1 from 0 with no gaps, and make the `to` of hop n and the `from` of hop n+1 the same participant.
3. WHEN `history` is called, THE Kit SHALL return the hops in `version` order, along with the total distance (km), the total number of holders (counting repeats), the number of distinct holders, and the age of the token.
4. THE Kit SHALL compute distance as the great-circle distance between the two `place` values, and treat a hop where either side has no latitude and longitude as 0 km.

### Requirement 8: The arrival notice (onArrive)

**User Story:** As a developer, I want to send a notification (push, Slack, and so on) when the token reaches someone.

#### Acceptance Criteria

1. WHEN an operation that changes the holder commits, THE Kit SHALL call the registered `onArrive` handler with the `version` of that hop, before the operation returns.
2. THE Kit SHALL call `onArrive` only after the commit, and SHALL not call it for an operation that did not commit.
3. IF the `onArrive` handler fails, THEN THE Kit SHALL not roll back the token state, SHALL leave the not-yet-notified mark, and SHALL call it again at the next committed operation, resend, or `flushNotices` (at-least-once).
4. THE Kit SHALL pass the pair of `tokenId` and `version` so that a receiver can tell notices for the same hop apart.
5. WHEN a request that died after the commit is resent, THE Kit SHALL send any notice not yet sent before returning the recorded result.

### Requirement 9: Take a look (peek)

**User Story:** As a waiting participant, I want to know how many people are ahead of me.

#### Acceptance Criteria

1. WHEN `peek` is called, THE Kit SHALL return the status, `version`, `rev`, the holder's `place`, the time since the holder received it, the caller's position in the queue (null if not in it), the length of the queue, whether the caller is the holder, and `payload`.
2. THE Kit SHALL change nothing in `peek`.

### Requirement 10: Swappable store

**User Story:** As a developer, I want to run the same kit in memory for tests and on a durable store (Durable Object storage or DynamoDB) in production.

#### Acceptance Criteria

1. THE Kit SHALL keep the decision (working out the next state) separate from the store, and SHALL touch the store only through the `BatonStore` interface.
2. THE Kit SHALL make the memory `BatonStore`, the Durable Object `BatonStore` and the DynamoDB `BatonStore` pass the same contract tests (the INV-1 to INV-8 properties). The DynamoDB store is written but has never run against a real table.
3. WHERE a user builds their own store, THE Kit SHALL publish the contract tests so the same properties can be checked with `runStoreContract(name, makeStore)`.

### Requirement 11: Place and privacy

**User Story:** As a participant, I want to show where I came from, but not let anyone know where I am.

#### Acceptance Criteria

1. THE Kit SHALL accept `place` only as `{ country, city, lat, lon }`, and SHALL round `lat` and `lon` to one decimal place before storing them.
2. IF `place` contains anything other than those four fields, THEN THE Kit SHALL discard it before storing.
3. THE Kit SHALL not store IP addresses, email addresses, or detailed device information.
4. WHERE `place` has only `country`, THE Kit SHALL store only `country`. A `place` with no `country` is not stored (null).

### Requirement 12: Expiry

**User Story:** As an operator, I want the token never to stall forever, even if a holder disappears.

#### Acceptance Criteria

1. WHERE `maxHold` is set, THE Kit SHALL let the first participant in the queue receive a token that stayed `held` past `maxHold` and has people in the queue (Requirement 2.6).
2. WHERE `deliveryLease` is set, THE Kit SHALL let the next participant who calls `claim` receive a token that stayed `delivered` past the lease (Requirement 2.5).
3. THE Kit SHALL decide expiry at the next `claim`, not with a timer (lazy evaluation). Even when expired, there is always one holder.

### Requirement 13: A handover decided by a try (pick)

**User Story:** As a developer, I want a handover where "a participant tries something, and the result decides whether the token moves" to be committed in one go, together with the writes for both the move and the no-move.

#### Acceptance Criteria

1. WHERE `policy` is `pick`, THE Kit SHALL accept `pick(tokenId, { participant, index, expectVersion, idempotencyKey, appReads })`.
2. WHEN a `pick` is received, THE Kit SHALL call the pure function `rule.pick(payload, index, ctx)` supplied by the app inside the decision, and get `{ handover, payload, drawn, appWrites }`. `ctx` holds the participant, the time, and the app records read through `appReads`. If `handover` is true, it changes the holder to `participant`, adds one hop (status `held`); if false, it updates only `payload` and does not change the holder.
3. IF `expectVersion` differs from the current `rev`, THEN THE Kit SHALL write nothing and return `CONTENDED` (the `payload` that was seen is stale).
4. WHEN the holder sends `arrange(tokenId, { from, payload, idempotencyKey, appWrites })`, THE Kit SHALL update `payload` only if the sender is the holder. If not the holder, `NOT_HOLDER`.
5. THE Kit SHALL commit the `appWrites` of `pick` and `arrange` in the same transaction as the token update, whether `handover` is true or false. An app record that the rule only read, without writing, is also made a commit condition: it must still be as it was when read.
6. IF `rule.pick` throws an exception, THEN THE Kit SHALL write nothing and return the error `RULE_REJECTED`.
7. IF the holder calls `pick` on their own token, THEN THE Kit SHALL write nothing and return the error `SELF_PASS`.
8. THE Kit SHALL not roll back the `rev` of an app record even when the record is deleted (a writer holding an old `rev` cannot write to a record that was deleted and recreated).

Note: an app whose rule needs per-participant input (for example, the numbers of the imitated face) builds the kit with a `rule` that carries that input for each request (as The Faceless Ghost, an earlier sample since removed, did). Generalizing this to an `attempt` that takes the input as-is was never needed.

### Requirement 14: Input validation

**User Story:** As a developer, I want a broken request (such as `to: null`) never to leave the token without a holder.

#### Acceptance Criteria

1. IF a participant ID (`participant`, `from`, `to`) or the `idempotencyKey` of `claim`, `pass`, `pick`, or `arrange` is not a non-empty string, THEN THE Kit SHALL write nothing and return the error `INVALID_INPUT`.
2. IF an operation arrives for a `tokenId` that has no token, THEN THE Kit SHALL return the error `NO_TOKEN`.

## Invariants (verified by PBT)

| ID | Content | Basis |
|---|---|---|
| INV-1 | At any moment you read it, there is exactly one holder (never null, never two) | 1.1, 3.2, 4.1, 12.3, 14.1 |
| INV-2 | The number of committed hops = the number of operations that changed the holder. A resend does not increase it | 5.1, 5.6, 6.2 |
| INV-3 | Hop `version` runs from 0 with no gaps, and the `to` of hop n = the `from` of hop n+1. The current holder = the `to` of the last hop | 7.2 |
| INV-4 | An operation that did not commit leaves nothing behind (queue, hops, holder, idempotency record, app records) | 6.1, 6.3 |
| INV-5 | The same participant never enters the queue twice. The holder is not in the queue | 2.7, 3.1 |
| INV-6 | For any sequence of operations, the result is the same as running them one at a time in some serial order (linearizable) | 4.2 |
| INV-7 | A stored `place` has only the four fields, and latitude and longitude are at one decimal place | 11.1, 11.2 |
| INV-8 | When `handover` is false in `pick`, neither the holder nor the hops change; only when it is true does exactly one hop get added. A `pick` with a stale `expectVersion`, and a `pick` the rule turned down, change nothing. `appWrites` are committed together with the token update in either outcome | 13.2, 13.3, 13.5, 13.6 |

*Why INV-7 is in a general kit.* `place` is optional. A kit that passes a one-of-a-kind thing between people can be asked to show where it is, and a kit that stores a holder's position must not become a tracker. So the kit never stores where a holder is more precisely than about 11 km (one decimal place of latitude and longitude, `sanitizePlace`), whatever the app passes in. An app that does not use `place` is not affected, and Trick or Tricep, the one app of this repository, stores none.
