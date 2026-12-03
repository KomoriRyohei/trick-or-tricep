# Requirements Document

## Introduction

Deploy Baton is sample 2 of One Baton Kit. A team has exactly one "right to deploy to production" per target, for example the token `deploy:web`. Only the holder, a person or a CI job, may deploy. When the holder is done, they pass it to a named teammate. Anyone else who asks is put in a queue and told their position.

It uses the same kit as the Faceless Ghost, in a very different way: the handover is by name instead of by trying, the users are a team instead of the public, and the interface is a CLI and a CI job instead of a phone. The kit is used as it is: `createBatonKit` with `policy: "directed"`, `maxHold` 30 minutes, `deliveryLease` 10 minutes, and `memoryStore`. Nothing under `packages/kit` changes. The app writes no records of its own; the one thing it needs beyond the kit (remembering who created a token) goes in the token's `payload` (see design.md).

Everything runs on localhost: a small HTTP server (`127.0.0.1`, port 5180), a CLI, a GitHub Actions composite action that calls the CLI, and a demo script. There is no AWS resource and no network service. The store is memory, so the state vanishes when the server stops.

The app is a `@one-baton/deploy-baton` workspace package in `apps/deploy-baton`. It is TypeScript only, run directly by Node 24 with no build step.

## Glossary

- **Deploy Baton**: this app (the core module, the server, the CLI, the action, and the demo)
- **Target**: one thing that may be deployed by only one party at a time, such as the web app. It is one token of the kit, with an id like `deploy:web`
- **Token**: the right to deploy to one target. There is exactly one per target
- **Caller**: the person or CI job that runs a command. It is named by a short name such as `alice` or `ci:web`
- **Name**: a caller's name. 1 to 64 characters of letters, digits, `.`, `_`, `:` and `-`, starting with a letter or a digit. It is lowercased, and a leading `@` is removed (`@Bob` is `bob`)
- **Holder**: the one caller who holds the token right now. Only the holder may deploy
- **Queue**: the callers who asked while someone else held the token, in the order they asked
- **Take**: ask for the token. It is the only way to receive it, and also the way a named holder confirms it
- **Pass**: the holder names the next holder
- **Delivered**: the token was passed to a named holder who has not confirmed it with a take yet
- **Release**: the holder passes without naming anyone (`baton pass <token>`). The token goes to the head of the queue if there is one, and otherwise becomes **released**
- **Released**: nobody is waiting, and the holder has let go. The releaser is still the holder on record (there is never a moment with no holder), but any other caller who takes it receives it
- **Held**: the holder has confirmed it, or took it themselves
- **Hold limit** (`maxHold`): 30 minutes. After it, the head of the queue may take a held token
- **Delivery lease** (`deliveryLease`): 10 minutes. After it, whoever takes next may take a delivered token that was not confirmed
- **Idempotency key**: a string that makes a resend of a request give the first answer and change nothing
- **Core**: `apps/deploy-baton/src/baton.ts`, the module with `status`, `take` and `pass`
- **Clock**: a function that returns the time in milliseconds. It is a parameter of the core. Nothing in a decision reads the real time

## Requirements

### Requirement 1: Take

**User Story:** As a caller who wants to deploy, I want to ask for the token and be told at once whether I hold it, so that I never deploy without it.

#### Acceptance Criteria

1. WHEN a caller takes a token that does not exist yet, THE Core SHALL create it with that caller as the holder in the state "held", and answer `received`.
2. WHEN a caller takes a token that is held, delivered, or released by someone else and the caller is not entitled to it (Requirements 3.1 and 3.2), THE Core SHALL put the caller at the end of the queue and answer `queued` with their position, counted from 1.
3. WHEN a caller who is already in the queue takes again, THE Core SHALL answer `queued` with their current position and not add them a second time.
4. WHEN the holder takes a token that is held, THE Core SHALL answer `already-holding` and change nothing.
5. WHEN a caller who was handed the token by name takes it while it is delivered, THE Core SHALL change the state to "held", answer `received`, and not add a handover (the holder does not change). The hold limit counts from this moment.
6. THE Core SHALL accept a take only with a valid name, a token id of 1 to 200 characters, and an idempotency key (Requirement 5). Anything else is refused with `bad-input` and changes nothing.
7. IF the hold limit has passed and the queue is empty, THEN a caller who is not the holder SHALL be queued at position 1, and SHALL receive the token on their next take, because only a caller already in the queue may take an expired hold (Requirement 3.1).

### Requirement 2: Pass

**User Story:** As a holder, I want to hand the token to a named teammate and know that it reached the right person, so that the next deploy has a clear owner.

#### Acceptance Criteria

1. WHEN the holder passes the token to another caller by name, THE Core SHALL, in one commit, make that caller the holder in the state "delivered", append one handover, remove that caller from the queue if they were in it, and answer `handed`.
2. THE Core SHALL NOT need the next holder to be in the queue or to have asked for the token.
3. WHILE the token is delivered, THE Core SHALL treat the named caller as the holder, and a take by that caller confirms it (Requirement 1.5).
4. IF a caller who is not the holder passes, THEN THE Core SHALL refuse with `not-holder` and change nothing.
5. IF the holder passes to themselves, THEN THE Core SHALL refuse with `self-pass` and change nothing. (A non-holder who passes to themselves is refused with `not-holder`, which is checked first.)
6. IF the token does not exist, THEN `pass` SHALL refuse with `no-such-token` and create nothing.
7. THE Core SHALL accept a pass only with valid names for both callers, a token id, and an idempotency key. Anything else is refused with `bad-input` and changes nothing.
8. WHEN a refused request is sent, THE Core SHALL leave the holder, the state, the queue and the history exactly as they were.
9. THE Core SHALL let a holder in the state "delivered" (not yet confirmed) pass the token on.

### Requirement 3: Time limits

**User Story:** As a team, I want a token that is forgotten or never confirmed to move on by itself, without a timer and without a moment when nobody holds it.

#### Acceptance Criteria

1. WHEN a caller takes a token in the state "held", and 30 minutes (the hold limit) or more have passed since the holder became the holder, and the caller is at the head of the queue, THE Core SHALL make the caller the holder in the state "held", append one handover, remove them from the queue, and answer `received`. Nobody else, and nobody at a later place in the queue, may take an expired hold.
2. WHEN a caller takes a token in the state "delivered", and 10 minutes (the delivery lease) or more have passed since it was passed, THE Core SHALL make the caller the holder, whoever they are, in the state "held", with one handover, and answer `received`. If the caller is the named holder, it is a confirmation (Requirement 1.5) and there is no handover.
3. WHILE neither limit has passed, THE Core SHALL NOT let any caller other than the holder receive the token.
4. THE Core SHALL judge both limits only when a take arrives. It SHALL NOT use a timer, and there SHALL NOT be a moment when the token has no holder.
5. THE Core SHALL take the time only from the clock given to it.

### Requirement 4: One holder, even at the same moment

**User Story:** As a team, I want two jobs that ask in the same instant to never both get the token.

#### Acceptance Criteria

1. THE Core SHALL keep exactly one holder per token at every moment, and the holder SHALL never be in the queue.
2. WHEN any number of callers take a token that does not exist at the same moment, THE Core SHALL answer `received` to exactly one of them and `queued` to all the others, each with a different position, from 1 up with no gaps.
3. THE Core SHALL use the kit's single conditional commit for every change, and SHALL NOT hold a lock or do a read followed by a separate write.
4. IF the kit gives up after repeated write conflicts, THEN THE Core SHALL answer `busy`, change nothing, and let the caller send the same request again with the same key.
5. THE Core SHALL set the kit's `maxRetries` high enough that the number of callers in the demo and in the tests (up to 20 at the same moment) is not answered with `busy`.

### Requirement 5: Resends

**User Story:** As a CI engineer, I want a re-run of a job to never take or queue twice.

#### Acceptance Criteria

1. THE Core SHALL require an idempotency key on every take and every pass.
2. WHEN a request that was accepted (`received`, `already-holding`, `queued` or `handed`) is sent again with the same key, THE Core SHALL return the answer the first send got and change nothing, whatever has happened to the token since. A refused request records nothing (Requirement 2.8), so the same key may be used again for a valid request.
3. WHEN a key that was used for one request is used for a different request (a different token, caller, or target of a pass), THE Core SHALL refuse with `key-reused` and change nothing.
4. THE Core SHALL give the same first answer to a resend of the take that created the token, including after the token has moved to someone else.
5. THE Core SHALL scope a key to one token. The same key on another token is a different request.

### Requirement 6: Status

**User Story:** As a team member, I want to see who holds the token, since when, and who is waiting.

#### Acceptance Criteria

1. WHEN status is asked for a token that exists, THE Core SHALL return the holder, the state ("held", "delivered" or "released"), the version (number of handovers), how long the current holder has had it, the time left before the hold limit or the delivery lease runs out (0 if it has), and the queue as a list of names in order.
2. THE Core SHALL read the holder and the queue in one read, so that they are consistent with each other.
3. WHEN status is asked for a token that does not exist, THE Core SHALL answer `no-such-token`, and SHALL NOT create it.
4. THE Core SHALL NOT change anything when status is asked.

### Requirement 7: Local server

**User Story:** As a team, I want one small server that holds the state and that the CLI and the action talk to.

#### Acceptance Criteria

1. THE Server SHALL listen only on `127.0.0.1`, on port 5180 by default (the environment variable `PORT` sets another; port 0 picks a free one for tests).
2. THE Server SHALL keep one in-memory store for its whole life, and one core on top of it.
3. THE Server SHALL expose `GET /api/status?token=`, `POST /api/take` with `{ token, as, key }`, and `POST /api/pass` with `{ token, as, to, key }` (a named pass) or `{ token, as, key }` (a release, Requirement 13), all with JSON answers.
4. THE Server SHALL reject a body that is not JSON, is larger than 4 KB, or has a missing, mistyped, or extra key, with 400 `bad-request`, and change nothing.
5. THE Server SHALL answer 200 for `received`, `already-holding`, `queued`, `handed` and `released`, 404 for `no-such-token`, 409 for `not-holder`, `self-pass`, `key-reused` and `busy`, and 400 for `bad-input` and `bad-request`. The body of every answer has `result` or `error` (the same words as the core).
6. THE Server SHALL read the real time only in one place, the clock it hands to the core.
7. THE Server SHALL NOT store or log IP addresses, User-Agent strings, or anything other than the token id, the command, the name, and the answer.
8. THE Server SHALL NOT call any other service.

### Requirement 8: CLI

**User Story:** As a developer or a deploy script, I want a command whose exit code says whether I hold the token.

#### Acceptance Criteria

1. THE Cli SHALL provide `baton status <token>`, `baton take <token>`, `baton pass <token> @name` and `baton pass <token>` (release), in `apps/deploy-baton/bin/baton.ts`.
2. THE Cli SHALL read the caller's name from `--as` or else from the environment variable `BATON_AS`, and the server from `BATON_URL` (default `http://127.0.0.1:5180`). `--as` wins over `BATON_AS`.
3. WHEN `baton take` ends with `received` or `already-holding`, THE Cli SHALL print `received` or `already holding` and exit with code 0.
4. WHEN `baton take` ends with `queued`, THE Cli SHALL print `queued (N)` with the position and exit with code 1, so that a deploy script stops.
5. WHEN `baton take` gets `received` or `already-holding`, THE Cli SHALL read the status once more before exiting 0. IF the status does not show the caller as the holder in the state "held", THEN it SHALL print `lost` with the current holder and exit with code 1. This is because a resend of an old take gives its old answer (Requirement 5.2), and a re-run must not deploy on an answer that is no longer true.
6. WHEN `baton pass` ends with `handed`, THE Cli SHALL print `passed to <name>` and exit with code 0. WHEN a release ends with `released`, it SHALL print `released` and exit with code 0. WHEN it is refused (`not-holder`, `self-pass`, `no-such-token`, `key-reused`, `busy`), it SHALL print the reason and exit with code 1.
7. IF the arguments are wrong, the name is missing, or the server cannot be reached after 3 tries with the same key, THEN THE Cli SHALL print the reason on stderr and exit with code 2.
8. THE Cli SHALL send an idempotency key with every take and pass. The key comes from `--key`, else from `BATON_KEY`, else, when `GITHUB_RUN_ID` is set, from a string derived from `GITHUB_RUN_ID`, the command, the token, and the caller's name, else from a random string made for that one run of the command.
9. WHEN the Cli sends the same request again because the connection failed, THE Cli SHALL use the same key.
10. THE Cli SHALL print `status` as the holder, the state, how long they have had it, the time left, and the queue, and exit with code 0, or with code 1 and `no such token` when the token does not exist.
11. THE Cli SHALL NOT read the caller's name from the machine's user name, host name, or IP address.
12. WHEN `baton take` gets `already-holding` from a caller who released the token and the status shows the token as "released", THE Cli SHALL print `lost: you released it` and exit with code 1. A released token is not held by anyone, and another caller may receive it at any moment, so the releaser must not deploy (Requirement 13.4).
13. THE derived key of Requirement 8.8 SHALL also differ between a release and a named pass, and between named passes to different callers, in one GitHub run.

### Requirement 9: GitHub Actions action

**User Story:** As a CI engineer, I want one step that fails the job unless the job holds the token, so that nothing deploys without it.

#### Acceptance Criteria

1. THE Action SHALL be a composite action in `apps/deploy-baton/action/action.yml` with the inputs `token`, `as` and `url`.
2. THE Action SHALL run `baton take` with those inputs, passing `url` as `BATON_URL` and `as` as `BATON_AS`.
3. IF the caller does not hold the token (the CLI exited with a non-zero code), THEN THE Action SHALL fail the job.
4. THE Action SHALL NOT set a key itself. The CLI derives it from `GITHUB_RUN_ID` (Requirement 8.8).
5. THE App SHALL show in its README a short example workflow: take, deploy, and pass the token on in a final step that runs even when the deploy fails.
6. THE Action SHALL NOT call any service other than the `url` given to it.

### Requirement 10: Demo for a split-terminal video

**User Story:** As a judge, I want to see two callers take the same free token at the same instant and see exactly one of them win.

#### Acceptance Criteria

1. THE Demo SHALL be a script, `apps/deploy-baton/demo/race.ts`, that takes `--as <name>`, `--at <epoch ms>` and `--token <id>`, waits until the given instant, and then runs the same `baton take` as the CLI.
2. WHEN two terminals run it with the same `--at` and `--token` and different names against a running server, THE Demo SHALL print `received` in one and `queued (1)` in the other.
3. THE Demo SHALL print only the answer line and the name, so that it reads well in a split-screen video.
4. THE App SHALL show in its README the two commands to run in the two terminals.

### Requirement 11: Status page (optional)

**User Story:** As a team member, I want to see the holder and the queue in a browser without the CLI.

#### Acceptance Criteria

1. WHERE the status page is built, THE Server SHALL serve one HTML page at `GET /` that shows a token's holder, state, time left, and queue, and re-reads every few seconds.
2. WHERE the status page is built, THE page SHALL only read the status. It SHALL NOT take or pass.
3. WHERE the status page is built, THE page SHALL use only syntax that runs once the types are erased, and relative imports with `.ts`.

### Requirement 12: Limits of this sample

**User Story:** As the owner of the repository, I want this sample to show the kit without changing it and without cost.

#### Acceptance Criteria

1. THE App SHALL NOT change any file under `packages/kit`. IF the kit seems to need a change, THEN the work SHALL stop and the reason SHALL be reported to the owner.
2. THE App SHALL import the kit only through `@one-baton/kit`, and the kit SHALL NOT import the app.
3. THE App SHALL use only erasable TypeScript syntax (no enums, no namespaces, no parameter properties) and relative imports that end in `.ts`.
4. THE App SHALL NOT create or use any AWS resource, and SHALL NOT open any network connection except to the local server.
5. THE App SHALL treat a name as a label and not as authentication. Anyone who can reach the server can claim any name. This is a trade-off for a localhost demo, and the README SHALL say so.
6. THE App SHALL keep the state in memory only. It does not survive a restart of the server.

### Requirement 13: Release (pass without a name)

**User Story:** As a holder, and above all as a CI job, I want to let go of the token without naming anyone, so that a workflow does not have to hard-code the next holder.

#### Acceptance Criteria

1. WHEN the holder passes without naming anyone and the queue is not empty, THE Core SHALL do what a named pass to the head of the queue does: in one commit, make the head the holder in the state "delivered", append one handover, remove them from the queue, and answer `handed` with their name and the new version.
2. WHEN the holder passes without naming anyone and the queue is empty, THE Core SHALL keep the same holder on record, change the state to "released", append no handover, and answer `released`.
3. WHILE the token is released, THE first caller other than the holder who takes it SHALL receive it (`received`, state "held", one handover, the hold limit counting from then). Every later caller is queued, as for any held token. Of the callers who take a released token, exactly one receives it, even if they take at the same moment.
4. WHILE the token is released, a take by the holder who released it SHALL answer `already-holding` and change nothing, and `status` SHALL show the state "released". The releaser has let go, and SHALL NOT be treated as holding it (Requirement 8.12).
5. IF a caller who is not the holder passes without naming anyone, THEN THE Core SHALL refuse with `not-holder` and change nothing. IF the token does not exist, it SHALL refuse with `no-such-token`. IF a name or the token id or the key is invalid, it SHALL refuse with `bad-input`.
6. THE Core SHALL treat a release like every other request: it carries an idempotency key, a resend with the same key returns the first answer and changes nothing, and a key used for a release and then for a different request (for example a named pass) is refused with `key-reused`.
7. WHEN the holder releases a token that is already released (with a new key), THE Core SHALL answer `released` and change nothing.
8. WHILE the token is released, THE Core SHALL NOT apply the hold limit or the delivery lease. There is nothing to expire: any other caller may take it.
9. THE Core SHALL keep exactly one holder on record at every moment, including while the token is released, and the holder SHALL never be in the queue.
10. WHEN status is asked for a released token, THE Core SHALL return the state "released" and `leftMs` of 0.
11. THE Core SHALL NOT need a change to the kit: a pass without `to` is already part of the kit's `directed` policy.
