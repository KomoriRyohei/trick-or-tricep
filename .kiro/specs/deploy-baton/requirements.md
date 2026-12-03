# Requirements Document

## Introduction

Deploy Baton is sample 2 of One Baton Kit. A team has exactly one "right to deploy to production" per target, for example the token `deploy:web`. Only the holder, a person or a CI job, may deploy. When the holder is done, they pass it to a named teammate. Anyone else who asks is put in a queue and told their position.

It uses the same kit as the Faceless Ghost, in a very different way: the handover is by name instead of by trying, the users are a team instead of the public, and the interface is a CLI and a CI job instead of a phone. The kit is used as it is: `createBatonKit` with `policy: "directed"`, `maxHold` (the hold time, 10 minutes by default and a setting, Requirement 17), `deliveryLease` 10 minutes, and `memoryStore`. Nothing under `packages/kit` changes. The app writes no records of its own; the one thing it needs beyond the kit (remembering who created a token) goes in the token's `payload` (see design.md).

It runs locally and on the public Worker. Locally: a small HTTP server (`127.0.0.1`, port 5180, state in memory that vanishes when the server stops), a CLI, a GitHub Actions composite action that calls the CLI, an MCP server, and a demo script. Publicly: the same request logic on Cloudflare Workers with one Durable Object per baton (`apps/edge`, see `.kiro/specs/hosting`), with a read-only board at `/baton` (Requirement 11). This sample creates no AWS resource.

The app is a `@one-baton/deploy-baton` workspace package in `apps/deploy-baton`. It is TypeScript only, run directly by Node 24 with no build step.

The theme of the whole project is one unique thing that humans and AI agents contend for. The Faceless Ghost is the entry point (humans against humans). Deploy Baton is the real case: a human at a CLI, a CI job, and a Kiro agent all want the same right to deploy, and exactly one gets it. The agent reaches the baton through an MCP server (Requirement 14) that is a thin client of the same local server as the CLI, so no kind of caller has a different rule. A **fencing number** (Requirement 15) lets a deploy target refuse a holder who lost the baton and acts late.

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
- **Hold limit** (`maxHold`, also called the **hold time**): 10 minutes by default, a setting (`holdMs`, Requirement 17). After it, the hold is **expired**: the holder no longer holds the right, and the head of the queue (or, with an empty queue, any caller) may take it
- **Expired**: a token in the state "held" for which the hold time or more has passed since the holder became the holder. It is a fact derived from the clock when a request is answered. Nothing is written when time passes (Requirement 3.4)
- **Delivery lease** (`deliveryLease`): 10 minutes. After it, whoever takes next may take a delivered token that was not confirmed
- **Idempotency key**: a string that makes a resend of a request give the first answer and change nothing
- **Core**: `apps/deploy-baton/src/baton.ts`, the module with `status`, `take`, `pass` and `check`
- **Clock**: a function that returns the time in milliseconds. It is a parameter of the core. Nothing in a decision reads the real time
- **Agent**: an AI agent (for Kiro, the name `kiro-agent`) that calls the baton through the MCP server. To the core it is a caller like any other
- **MCP server**: `apps/deploy-baton/bin/mcp.ts`, a Model Context Protocol server over stdio with the tools `baton_status`, `baton_take`, `baton_pass` and `baton_release`. It is a client of the local HTTP server
- **Fence** (fencing number): the number that comes with the right to deploy. It is the kit's hop version, the number of handovers so far: it goes up by one every time the right changes hands and never otherwise. The first holder has fence 0
- **Deploy target**: the thing that actually deploys (a script, a service). It may keep a guard
- **Guard**: the pure function `acceptFence` (`apps/deploy-baton/src/fence.ts`) that a deploy target keeps. It accepts a fence only if it is not lower than the highest one it accepted before
- **Attempt**: the number of a re-run of a GitHub Actions run. `GITHUB_RUN_ID` stays the same across re-runs, and `GITHUB_RUN_ATTEMPT` counts them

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
7. IF the hold limit has passed and the queue is empty, THEN the first caller who is not the holder SHALL receive the token at once (`received`, one handover). This replaces the earlier rule that such a caller was queued first and received on the next take (the kit does that by itself; Requirement 17.4 says how the core avoids the extra step without changing the kit).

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

1. WHEN a caller takes a token in the state "held", and the hold limit (Requirement 17) or more has passed since the holder became the holder, and the caller is at the head of the queue, THE Core SHALL make the caller the holder in the state "held", append one handover, remove them from the queue, and answer `received`. Nobody else, and nobody at a later place in the queue, may take an expired hold while the queue is not empty (with an empty queue, Requirement 1.7).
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
2. WHEN a request that was accepted (`received`, `already-holding`, `queued` or `handed`) is sent again with the same key, THE Core SHALL return the answer the first send got and change nothing, whatever has happened to the token since, with one exception: a recorded `received` or `already-holding` that is no longer true (the caller is not the holder in the state "held" now) is answered `lost` (Requirement 15.4), never with a fence. A refused request records nothing (Requirement 2.8), so the same key may be used again for a valid request.
3. WHEN a key that was used for one request is used for a different request (a different token, caller, or target of a pass), THE Core SHALL refuse with `key-reused` and change nothing.
4. THE Core SHALL give the same first answer (`received`, with fence 0) to a resend of the take that created the token, as long as its caller still holds the token. After the token has moved to someone else, the resend is answered `lost` (Requirements 5.2 and 15.4), because the first answer is no longer true.
5. THE Core SHALL scope a key to one token. The same key on another token is a different request.

### Requirement 6: Status

**User Story:** As a team member, I want to see who holds the token, since when, and who is waiting.

#### Acceptance Criteria

1. WHEN status is asked for a token that exists, THE Core SHALL return the holder, the state ("held", "delivered" or "released"), the version (number of handovers) and the fence (the same number, Requirement 15), how long the current holder has had it, the time left before the hold limit or the delivery lease runs out (0 if it has), and the queue as a list of names in order.
2. THE Core SHALL read the holder and the queue in one read, so that they are consistent with each other.
3. WHEN status is asked for a token that does not exist, THE Core SHALL answer `no-such-token`, and SHALL NOT create it.
4. THE Core SHALL NOT change anything when status is asked.

### Requirement 7: Local server

**User Story:** As a team, I want one small server that holds the state and that the CLI and the action talk to.

#### Acceptance Criteria

1. THE Server SHALL listen only on `127.0.0.1`, on port 5180 by default (the environment variable `PORT` sets another; port 0 picks a free one for tests).
2. THE Server SHALL keep one in-memory store for its whole life, and one core on top of it.
3. THE Server SHALL expose `GET /api/status?token=`, `POST /api/take` with `{ token, as, key }`, and `POST /api/pass` with `{ token, as, to, key }` (a named pass) or `{ token, as, key }` (a release, Requirement 13), and `GET /api/check?token=&as=&fence=` (Requirement 15), all with JSON answers.
4. THE Server SHALL reject a body that is not JSON, is larger than 4 KB, or has a missing, mistyped, or extra key, with 400 `bad-request`, and change nothing.
5. THE Server SHALL answer 200 for `received`, `already-holding`, `queued`, `handed` and `released`, 404 for `no-such-token`, 409 for `not-holder`, `self-pass`, `key-reused`, `busy`, `lost` and `stale`, and 400 for `bad-input` and `bad-request`. (`lost` and `stale` are 409, so that a client that only tests for a 2xx status is never told it holds a token it does not hold.) The body of every answer has `result` or `error` (the same words as the core).
6. THE Server SHALL read the real time only in one place, the clock it hands to the core.
7. THE Server SHALL NOT store or log IP addresses, User-Agent strings, or anything other than the token id, the command, the name, and the answer.
8. THE Server SHALL NOT call any other service.

### Requirement 8: CLI

**User Story:** As a developer or a deploy script, I want a command whose exit code says whether I hold the token.

#### Acceptance Criteria

1. THE Cli SHALL provide `baton status <token>`, `baton take <token>`, `baton pass <token> @name` and `baton pass <token>` (release), in `apps/deploy-baton/bin/baton.ts`.
2. THE Cli SHALL read the caller's name from `--as` or else from the environment variable `BATON_AS`, and the server from `BATON_URL` (default `http://127.0.0.1:5180`). `--as` wins over `BATON_AS`.
3. WHEN `baton take` ends with `received` or `already-holding`, THE Cli SHALL print `received (fence N)` or `already holding (fence N)` with the fence, and exit with code 0.
4. WHEN `baton take` ends with `queued`, THE Cli SHALL print `queued (N)` with the position and exit with code 1, so that a deploy script stops.
5. WHEN `baton take` gets `lost`, THE Cli SHALL print `lost: held by <name>` (with `(not confirmed yet)` when the state is "delivered") and exit with code 1. The core, not the Cli, decides that an old `received` is no longer true (Requirement 15.4), so that a re-run never deploys on an answer that is no longer true, and every other client (the MCP server, a script) gets the same truth. The Cli SHALL NOT need a second request to find out.
6. WHEN `baton pass` ends with `handed`, THE Cli SHALL print `passed to <name>` and exit with code 0. WHEN a release ends with `released`, it SHALL print `released` and exit with code 0. WHEN it is refused (`not-holder`, `self-pass`, `no-such-token`, `key-reused`, `busy`), it SHALL print the reason and exit with code 1.
7. IF the arguments are wrong, the name is missing, or the server cannot be reached after 3 tries with the same key, THEN THE Cli SHALL print the reason on stderr and exit with code 2.
8. THE Cli SHALL send an idempotency key with every take and pass. The key comes from `--key`, else from `BATON_KEY`, else, when `GITHUB_RUN_ID` is set, from a string derived from `GITHUB_RUN_ID`, the attempt `GITHUB_RUN_ATTEMPT` (when it is also set), the command, the token, the caller's name, and the named next holder if there is one, else from a random string made for that one run of the command.
9. WHEN the Cli sends the same request again because the connection failed, THE Cli SHALL use the same key.
10. THE Cli SHALL print `status` as the holder, the state, how long they have had it, the time left, and the queue, and exit with code 0, or with code 1 and `no such token` when the token does not exist.
11. THE Cli SHALL NOT read the caller's name from the machine's user name, host name, or IP address.
12. WHEN `baton take` gets `already-holding` from a caller who released the token and the status shows the token as "released", THE Cli SHALL print `lost: you released it` and exit with code 1. A released token is not held by anyone, and another caller may receive it at any moment, so the releaser must not deploy (Requirement 13.4).
13. THE derived key of Requirement 8.8 SHALL also differ between a release and a named pass, and between named passes to different callers, in one GitHub run.
14. THE derived key SHALL be the same for the same run id and the same attempt, and different for a different attempt of the same run. So one attempt never takes or queues twice (the same key gives the first answer), and a re-run (a new attempt) decides afresh: a job that was queued can get through after it has been passed the token.
15. WHEN a new attempt takes with a new key, THE Core SHALL still never put a caller in the queue twice and never let a holder take twice (Requirements 1.3 and 1.4 hold for any key). A re-run therefore cannot take or queue twice either.
16. THE Cli SHALL provide `baton check <token> --fence <n>` (Requirement 15.7).

### Requirement 9: GitHub Actions action

**User Story:** As a CI engineer, I want one step that fails the job unless the job holds the token, so that nothing deploys without it.

#### Acceptance Criteria

1. THE Action SHALL be a composite action in `apps/deploy-baton/action/action.yml` with the inputs `token`, `as` and `url`.
2. THE Action SHALL run `baton take` with those inputs, passing `url` as `BATON_URL` and `as` as `BATON_AS`.
3. IF the caller does not hold the token (the CLI exited with a non-zero code), THEN THE Action SHALL fail the job.
4. THE Action SHALL NOT set a key itself. The CLI derives it from `GITHUB_RUN_ID` (Requirement 8.8).
5. THE App SHALL show in its README a short example workflow: take, deploy, and pass the token on in a final step that runs even when the deploy fails.
6. THE Action SHALL NOT call any service other than the `url` given to it.
7. THE Action SHALL expose the fence as its output `fence`, so that a later step can pass it to the deploy and to `baton check` (Requirement 15.8).

### Requirement 10: Demo for a split-terminal video

**User Story:** As a judge, I want to see two callers take the same free token at the same instant and see exactly one of them win.

#### Acceptance Criteria

1. THE Demo SHALL be a script, `apps/deploy-baton/demo/race.ts`, that takes `--as <name>`, `--at <epoch ms>` and `--token <id>`, waits until the given instant, and then runs the same `baton take` as the CLI.
2. WHEN two terminals run it with the same `--at` and `--token` and different names against a running server, THE Demo SHALL print a line that starts with `received` (followed by the fence) in one and `queued (1)` in the other.
3. THE Demo SHALL print only the answer line and the name, so that it reads well in a split-screen video.
4. THE App SHALL show in its README the two commands to run in the two terminals.

### Requirement 11: Board (read only)

**User Story:** As a team member, or a visitor who only has the address, I want to see in a browser who holds the baton, since when, for how long still, and who is waiting, without the CLI and without a clone.

#### Acceptance Criteria

1. THE edge Worker (`apps/edge`) and the Node host (`apps/host`) SHALL each answer `GET /baton` and `GET /baton/` (with or without `?token=<id>`, default `deploy:web`) with one HTML page in the same paper-and-ink look as the ghost's page: one ink, a serif face, thin rules, no cards, and no colour except the existing red for a hold that ran out, a refusal and the queue.
2. THE page SHALL show, for the token: the holder (or "Free: nobody holds it"), the fence number, the time held, the time left on the hold as a line of ink that drains, and the queue in order. A token that does not exist yet SHALL be shown as free, not as an error, and SHALL NOT cause a failed request (a 404) in the browser's console. To do that the board reads `/baton/api/status?token=<id>&board=1`: with `board=1`, a token that does not exist is answered `200 {"result":"free"}` instead of `404 {"error":"no-such-token"}`. Every other answer, and every answer without `board=1`, SHALL stay exactly as it was, so the CLI, the MCP tools and their tests see `no-such-token` as before (Requirements 6.3 and 7.5).
3. THE page SHALL read `/baton/api/status` again every 10 seconds while the tab is visible, SHALL stop while it is hidden, and SHALL stop after 10 minutes without a touch (the polling rule of the ghost's page, with a shorter interval), and SHALL say so when it has stopped or cannot reach the server. (It was 5 seconds; 10 halves the page's share of the free plan, see `.kiro/specs/hosting`.)
4. THE page SHALL only read. It SHALL NOT have a control that takes, passes or releases, because a name is a label and not an account, and a public button would let anyone block a deploy.
5. UNDER the board THE page SHALL show the CLI commands with the page's own address filled in, and one line saying that an AI agent can hold the baton too, through the MCP server.
6. THE page's script SHALL use only syntax that runs once the types are erased, relative imports with `.ts` (the hosts send `.js`), and SHALL put every value it shows into the page as text, never as markup. THE working-out of what to show (`boardView`) SHALL be a pure function with no DOM and no import.
7. THE page SHALL carry a favicon as an inline `data:` URI in its `<head>` (an ink circle on paper), so that no file is requested for it. The ghost's page SHALL carry the same one. It has no character and no text.
8. THE page SHALL link to the demo target (`?token=demo:loop`, Requirement 18) with the words "watch a demo target", and the default target SHALL stay `deploy:web`.
9. WHEN the page shows `demo:loop`, it SHALL say in one plain line that the three callers are simulated and that `deploy:web` is the real target. It MAY label the three names as `ana (a person)`, `ci:web (a CI job)` and `kiro-agent (an agent, via MCP)` on that target only. A name on the wire stays `ana`, `ci:web`, `kiro-agent`.
10. WHILE a token is `delivered`, THE page SHALL label its time as "To be taken within" (the time left for the named holder to take it), not "Time left", because the hold only starts when they take it. For a held token the label stays "Time left". The no-script link of the page SHALL ask the way the board does (`&board=1`), so that a free target is answered 200.

### Requirement 12: Limits of this sample

**User Story:** As the owner of the repository, I want this sample to show the kit without changing it and without cost.

#### Acceptance Criteria

1. THE App SHALL NOT change any file under `packages/kit`. IF the kit seems to need a change, THEN the work SHALL stop and the reason SHALL be reported to the owner.
2. THE App SHALL import the kit only through `@one-baton/kit`, and the kit SHALL NOT import the app.
3. THE App SHALL use only erasable TypeScript syntax (no enums, no namespaces, no parameter properties) and relative imports that end in `.ts`.
4. THE App SHALL NOT create or use any AWS resource, and SHALL NOT open any network connection except to the Deploy Baton server it is pointed at (`BATON_URL`: the local server by default, or the public one). The MCP server talks to its client over stdio and to that server over HTTP, and to nothing else.
5. THE App SHALL treat a name as a label and not as authentication. Anyone who can reach the server can claim any name. This is a trade-off for a demo, and the README SHALL say so.
6. THE local server SHALL keep the state in memory only. It does not survive a restart of the server. (On the public Worker the state is in Durable Object storage.)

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

### Requirement 14: MCP server (an agent is a caller)

**User Story:** As a user of Kiro (or any agent that speaks MCP), I want the agent to take, pass and release the same baton as my CLI and my CI job, under its own name, so that a human, a CI job and an agent contend for one right to deploy and exactly one gets it.

#### Acceptance Criteria

1. THE McpServer SHALL be `apps/deploy-baton/bin/mcp.ts`: a Model Context Protocol server over stdio, built with the official SDK package `@modelcontextprotocol/sdk`, with exactly four tools: `baton_status`, `baton_take`, `baton_pass` and `baton_release`.
2. THE McpServer SHALL be a thin client of the same local HTTP server as the CLI: every tool sends its request to `BATON_URL` (default `http://127.0.0.1:5180`) with the same routes and bodies as the CLI, keeps no state of its own, and never opens the store or the core directly. So an agent, a human at the CLI, and a CI job contend for the same token under the same rules.
3. THE McpServer SHALL take the caller's name only from the environment variable `BATON_AS` of the MCP process (for Kiro, `kiro-agent`). No tool has an argument that names the caller, and no argument, including one called `as`, can change the name that is sent. So an agent cannot act under someone else's name.
4. IF `BATON_AS` is missing or is not a valid name, THEN THE McpServer SHALL write the reason on stderr and exit with code 2 before it serves anything.
5. THE tools SHALL take these arguments and no others: `baton_status` `{ token }`; `baton_take` `{ token, key?, at? }`; `baton_pass` `{ token, to, key? }` (a named pass); `baton_release` `{ token, key? }` (a release, Requirement 13). `token`, `to` and `key` are strings; `at` is an integer (epoch ms).
6. WHEN a tool takes, passes or releases, THE McpServer SHALL send an idempotency key: the `key` argument if the agent gave one, else a key made for that one call (`mcp:` and a random string). An invalid `key`, `token` or `to` is refused as `bad-input` without sending anything. The same key in a repeated call gives the first answer and never takes or queues twice (Requirement 5), and a failed connection is retried 3 times with the same key.
7. WHEN `baton_take` is called with `at`, THE McpServer SHALL wait until that time before sending, so that an agent, a CLI and a CI job can start in the same instant in a demo. IF `at` is in the past it SHALL send at once. IF `at` is more than 5 minutes ahead, or is not a whole number, it SHALL refuse with `bad-input` without waiting or sending.
8. THE McpServer SHALL return for every call one short plain-text line, the same line the CLI prints (for take: `received (fence 4)`, `already holding (fence 4)`, `queued (1)`, `lost: held by bob`; for pass and release: `passed to bob`, `released`, or `refused: <reason>`; for status: the lines of `baton status`), and the structured answer of the server as `structuredContent`.
9. WHEN `baton_take` answers `queued` or `lost`, THE McpServer SHALL also read the status once and add `holder` and `state` to the structured answer and `, held by <name>` to the text line, so that the agent can tell the user who holds the token.
10. THE structured answer of `baton_take` SHALL include `holding`: `true` only for `received` and `already-holding` (which carry a fence, Requirement 15.3), and `false` for anything else. The result SHALL be marked as an error (`isError`) whenever the call did not give what was asked: a take that does not hold, a refused pass or release, a status of an unknown token, an unreachable server.
11. THE tool handlers SHALL be one function per tool in `apps/deploy-baton/src/mcp-tools.ts`, made by a function that takes its dependencies (the server address, the caller's name, `fetch`, the random source, the clock and the sleep), so that they are tested without spawning a process. `bin/mcp.ts` SHALL only register them with the SDK and start the stdio transport, and it SHALL be the only file that imports the SDK.
12. THE McpServer SHALL write nothing to stdout except the protocol messages (stdout is the protocol channel). Diagnostics go to stderr.
13. THE package SHALL list `@modelcontextprotocol/sdk` and `zod` in its dependencies. THE App SHALL NOT use the camera, a canvas, or any other word that `scripts/guard-privacy.sh` blocks.
14. THE repository SHALL register the server for Kiro in `.kiro/settings/mcp.json` with the name `deploy-baton`, `command` `node`, `args` `["apps/deploy-baton/bin/mcp.ts"]`, the environment `BATON_URL` `http://127.0.0.1:5180` and `BATON_AS` `kiro-agent`, `disabled` `false`, and `autoApprove` `["baton_status"]` only. Take, pass and release stay behind the user's approval.
15. THE repository SHALL contain a steering file `.kiro/steering/deploy-baton.md` with `inclusion: always` that tells an agent: before anything that deploys or releases, call `baton_take` for the target and continue only on `received` or `already-holding`; if `queued` or `lost`, stop and tell the user who holds it; when finished or on failure, call `baton_release` (or `baton_pass` to the person the user names); never deploy without holding the baton; never use the shell to bypass it. The text is in design.md.

### Requirement 15: Fencing number

**User Story:** As the owner of a deploy target, I want every grant of the right to carry a number that only goes up, so that a holder who lost the baton (the hold limit passed, someone else took it) cannot act late with an old number.

#### Acceptance Criteria

1. THE Fence SHALL be the kit's hop version of the token (the number of handovers so far; the first holder has 0). THE Core SHALL NOT keep a counter of its own and SHALL NOT change `packages/kit`: the kit raises the version by exactly one on every handover and on nothing else.
2. THE Fence SHALL NOT change when a delivered holder confirms, when a holder releases with an empty queue, when anyone is queued, or when a request is refused or sent again. It SHALL go up by exactly one when the holder changes (a take that receives, a named pass, a release to the head of the queue).
3. THE take answers `received` and `already-holding` SHALL carry `fence`: the current fence, given only to the caller who is the holder now in the state "held". THE status answer SHALL carry `fence` (the same number as `version`).
4. WHEN a take is answered `received` or `already-holding` (new, or recorded and sent again) and the caller is not the holder in the state "held" now, THE Core SHALL answer `lost` with the current `holder` and `state` and no fence, and change nothing. An expired hold is not a hold (Requirement 17.2): its holder is answered `lost` too. So the core never gives a caller a number that now belongs to another holder, and never answers `received` or `already-holding` with the same fence to two different callers.
5. THE Core SHALL provide `check(token, who, fence)`: it answers `current` (with the fence) only if `who` is the holder now, in the state "held", and `fence` is the current fence; `stale` (with the holder, the state and the current fence) in every other case where the token exists; `no-such-token`; or `bad-input`. It SHALL change nothing and need no idempotency key. A released token is never `current`, even for the releaser, because the releaser has let go.
6. THE Server SHALL expose `GET /api/check?token=&as=&fence=`: 200 `current`, 409 `stale`, 404 `no-such-token`, 400 `bad-input`. The log line has the command `check`, the token, the name, and the answer.
7. THE Cli SHALL provide `baton check <token> --fence <n>` (the name from `--as` or `BATON_AS`): exit 0 and `current (fence N)`; exit 1 and `stale: held by <name>, fence <current>` (or `stale: <state>`); exit 2 for a missing name or a `--fence` that is not a whole number from 0 up. `baton status` SHALL print a `fence: N` line.
8. WHEN `GITHUB_OUTPUT` is set and `baton take` holds the token, THE Cli SHALL append the line `fence=<n>` to that file. THE Action SHALL expose it as the output `fence`.
9. THE Guard SHALL be the pure function `acceptFence(highest, fence)` in `apps/deploy-baton/src/fence.ts`. It accepts `fence` only if it is a whole number from 0 up and is not lower than `highest` (the highest number accepted before, or none), and then gives the new `highest`. It rejects anything lower, and anything that is not a whole number, and gives back the same `highest`. It never accepts a number lower than one it accepted before.
10. THE App SHALL include an example deploy script, `apps/deploy-baton/demo/deploy.ts`, that keeps `highest` for a target in a local file, deploys only if the guard accepts the fence it was given (`--fence <n>`), and refuses a stale number with exit code 1 and the message `refused: stale fence <n> (highest accepted <m>)`. It is testable without the file system.
11. THE README and the design SHALL say what fencing does and does not give: the guard rejects a stale holder only after the newer holder's number has reached the target, so the target SHOULD also run `baton check` right before it acts. The fence lives as long as the store: with the memory store it starts again at 0 after a restart of the server, and a guard that has seen higher numbers then rejects the new ones (it fails safe, and its `highest` has to be reset by hand). A real target SHALL make "read the highest, compare, write the highest" atomic. The example script is single-process.

### Requirement 16: One right, every kind of caller

**User Story:** As the owner of the project, I want a human at a CLI, a CI job and an AI agent to contend for the same right under the same rules, so that the theme (one unique thing that humans and AI agents contend for) is true of the running code.

#### Acceptance Criteria

1. THE Server and THE Core SHALL NOT know what kind of caller a name is. A request from the CLI, from the action, from an MCP tool, or from any other HTTP client is decided by the name and the key alone.
2. WHEN callers of different kinds (MCP tool handlers, the CLI, the core directly) take a token that does not exist at the same moment, THE system SHALL answer `received` with fence 0 to exactly one of them and `queued` to all the others, with positions 1 to N−1 and no repeat.
3. WHATEVER mix of callers goes through the MCP tool handlers, the CLI and the core at the same moment, the token SHALL have exactly one holder at every moment and the holder SHALL never be in the queue.
4. WHEN a caller of any kind sends a request again with the same key, THE system SHALL NOT take or queue twice, and SHALL give the same answer, or `lost` when a `received` is no longer true (Requirement 5.2).
5. THE README SHALL show a three-way race: a human CLI in one terminal, a CI-like name in another (both with `demo/race.ts` and the same `--at`), and the Kiro agent calling `baton_take` with the same `at`. Exactly one is `received`, the others `queued`. It SHALL give the prompt to say to the agent.
6. THE names of the three kinds SHALL differ only by convention (`alice`, `ci:web-<run id>`, `kiro-agent`). Nothing checks the kind.

### Requirement 17: The holder's lease

**User Story:** As a team, I want the right to deploy to move on by itself when its holder dies (a crashed agent, a killed CI job) and neither releases nor passes, so that one dead holder cannot block a target forever, and a holder that is late cannot act on a right it has lost.

#### Acceptance Criteria

1. THE hold time SHALL be a setting and not a constant. The default is 10 minutes (600000 ms). `createBaton({ now, store?, holdMs? })` and `startServer({ holdMs? })` (and `createRequestHandler`) take it in whole milliseconds, at least 1000. `apps/host` passes it through the same way (`createHostHandler({ holdMs })`, `startHost({ holdMs })`). The core passes it to the kit as `maxHold`. A `holdMs` that is not a whole number of at least 1000 makes `createBaton` throw a `RangeError`.
2. WHEN the hold is expired (the state is "held" and `now - since >= holdMs`), THE Core SHALL treat its holder as no longer holding the right, even though no one has taken it yet: `take` by that holder answers `lost` (not `already-holding`); `check` answers `stale`; `pass` and release by that holder answer `not-holder` (the existing refusal of a caller who does not hold it; a resend of a pass that was accepted earlier still gets its first answer, Requirement 5.2). A `lost` or `stale` answer for an expired hold carries `expired: true`. Nothing is written for any of these answers.
3. WHEN the hold is expired and the queue is not empty, THE head of the queue SHALL be the next holder: the next take by the head answers `received` with a fence one higher (Requirement 3.1). A take by anyone else is queued as before. WHEN the hold is expired and the queue is empty, the next take by any caller other than the holder receives the token at once (Requirement 1.7).
4. THE Core SHALL build on the kit's `maxHold` expiry and SHALL NOT change `packages/kit`. The kit judges an expired hold only for the head of the queue, so for an empty queue the core first lets the kit release the expired hold (a `pass` without `to` made for the holder, under the key `~expire:<version>`, which no caller can send because `~` is not allowed in a key). The holder on record never becomes null (INV-1), and the release is one conditional commit. It is not made for a resend (a key the kit has already recorded), so a resend changes nothing. IF the kit answers with an error to this release, the core goes on to the normal take.
5. THE status answer SHALL carry `expired` (true only for an expired hold), and `leftMs` SHALL be 0 then. `baton status` SHALL show the time left counting down to 0m 0s, and `held, expired` as the state of an expired hold. A new holder after an expiry SHALL have a higher fence than the old one (Requirement 15.2), and every fence given to the old holder is `stale` to `check` and to `acceptFence` once the new holder's number has been accepted (Requirement 15.9).
6. THE server process SHALL read `BATON_HOLD_MS` (whole milliseconds, at least 1000, digits only). IF it is set to anything else, THE server SHALL exit with code 2 at start and print on stderr `BATON_HOLD_MS must be a whole number of milliseconds, at least 1000, got "<value>"`. An unset variable means the default. `apps/host` does the same.
7. THE MCP tool descriptions and `.kiro/steering/deploy-baton.md` SHALL tell the agent that its hold can expire, that it must check that it still holds the baton right before the irreversible step (`baton_take` again, or `baton_status`: continue only on `already-holding` with the same fence, or a status whose holder is itself and which is not expired), and that `lost` means stop.
8. THE expiry SHALL be decided only when a request arrives, from the clock given to the core. There SHALL be no timer and no moment with no holder (Requirement 3.4). So a queued caller that does not ask again does not receive the token by itself: the queue's head is next, and receives on its next take.

### Requirement 18: A demo target that always moves

**User Story:** As a visitor to the public board, I want to see the baton working even when nobody real is using it, so that the board never looks empty or broken, and I know which part is real.

#### Acceptance Criteria

1. THE target `demo:loop` SHALL be a labelled demo target. On the public Worker it is driven by its Durable Object: three simulated callers, `ana` (a person), `ci:web` (a CI job) and `kiro-agent` (an agent, via MCP), take, queue, pass, release, and sometimes let a hold run out, in a loop. They use the real `createBaton` operations (`take` and `pass`), the same answers, the same fences, the same expiry as any target. Nothing is faked in the answers.
2. THE hold time of `demo:loop` SHALL be 20 seconds, and its delivery lease SHALL be the same 20 seconds, so that a delivered baton on this target never shows a time left longer than its hold (it showed "9 min 5x s" with a full ink line when the lease was the 10 minutes of the other targets). `createBaton` takes the lease as an option, `deliveryLeaseMs` (whole milliseconds, at least 1000, default 10 minutes; anything else is a `RangeError`, as for `holdMs`). Every other target keeps the hold time of the host (10 minutes by default) and the 10-minute lease.
3. WHAT each step does SHALL be decided by one pure function, `planStep(view, n)` in `apps/deploy-baton/src/demo-loop.ts`, from the status the baton reports (holder, state, expired, time left, queue) and the step counter `n`. It SHALL NOT read the clock. `performLoopStep(baton, n)` reads the status, calls `planStep`, performs the step with the idempotency key `loop:<n>`, and returns the wait before the next step. A step SHALL wait at least 6 seconds, so that the loop's cost stays inside the free plan (see `.kiro/specs/hosting`).
4. WHATEVER the clock does between steps (including jumps of many minutes), THE loop SHALL keep the promises of the kit: exactly one holder, the holder never in the queue and no name twice in it, a fence that never decreases, and it SHALL NOT stop with a non-empty queue and no holder: a token that is `released` has an empty queue, and the next step always gives it to someone.
5. THE loop SHALL run only while someone is watching. A request for the status of `demo:loop` records the time of the request and runs the step that is due (one at most per request or ring, so a long pause does not replay hours of steps). The Durable Object's alarm rings for the next step and runs it, and SHALL NOT set another alarm when the last request was 60 seconds ago or more. An unwatched object has no alarm and costs nothing. There is no timer and no WebSocket in the object.
6. REAL callers SHALL NOT take, pass or release any `demo:*` token. `POST /api/take` and `POST /api/pass` with a token that starts with `demo:` SHALL be answered `403 {"error":"demo-token","reason":"..."}` with a reason that names `deploy:web` and says the demo callers are simulated, and SHALL change nothing. This is decided in the shared request logic (`api.ts`), so every host answers it. A token `demo:<other>` that is not `demo:loop` SHALL be answered as a token that does not exist, without waking an object.
7. THE status of `demo:loop` SHALL be read with `GET /baton/api/status?token=demo:loop` like any other. Nothing in the JSON API is added for it.
8. ON the Node hosts (`apps/deploy-baton/server.ts`, `apps/host`) THE demo loop SHALL be absent: `demo:loop` stays a token that does not exist, so its board shows "Free". Expiry on Node stays lazy (Requirement 3.4), and a timer there would add a second way to drive a baton for no gain. The page says on that target that it is the public site that runs the loop.
9. THE demo SHALL NOT store or log a name other than the three, an address or a User-Agent (Requirement 7.7).

### Requirement 19: Team tokens (a real team can use it)

**User Story:** As a team that deploys, I want only my team's people, CI jobs and agents to be able to take, pass or read my batons, and I want the name on a baton to be the one the token says, so that a name is no longer a label that anyone can type.

This requirement uses the kit's caller auth (`.kiro/specs/kit-callers`): `createCallerAuth`, `scopedTokenId`, `mayTouch`. The core (`src/baton.ts`) does not change. The new work is a gate in front of it (`src/gate.ts`) that the shared request logic (`src/api.ts`) runs, so the Node server, `apps/host` and the Worker answer the same way. Requirements 12.5 and 16.6 still hold for the open playground (Requirement 20) and are replaced by this one for a request that carries a token.

#### Acceptance Criteria

1. THE server SHALL have auth configured when the list of secrets is not empty: on Node, the environment variable `BATON_AUTH_SECRETS` (comma-separated, read with the kit's `parseSecretList`); on the Worker, the secret `BATON_AUTH_SECRETS`. The first secret signs and all verify (rotation). IF the variable is set but a secret is shorter than 16 characters, THEN the Node server SHALL exit with code 2 at start and print the reason on stderr; on the Worker such a request is answered 500 `internal` and logs the reason.
2. WHEN auth is NOT configured, THE server SHALL behave exactly as before this requirement: it ignores an `Authorization` header, and every existing test passes unchanged.
3. WHEN auth is configured and a request has an `Authorization` header, THE gate SHALL require the form `Bearer <token>` and a token that the kit verifies. A header of any other form, or a token that does not verify (`malformed`, `unsupported-version`, `bad-signature`, `expired`), SHALL be answered `401 {"error":"unauthorized","reason":"<reason>"}` and change nothing. A request that carries a token SHALL NEVER fall back to the playground.
4. THE token's team SHALL NOT be `playground` (Requirement 20), and its name SHALL be a name the core accepts (`normalizeName`, which lowercases it). Otherwise the answer is `401` with the reason `reserved-team` or `bad-name`.
5. WHEN the token has a scope and the token id of the request (as the caller wrote it, before it is namespaced) does not start with one of its prefixes, THE gate SHALL answer `403 {"error":"forbidden","reason":"out-of-scope"}` and change nothing.
6. THE caller's name and team SHALL come from the token and never from the request. FOR `take`, `pass` (named or release) and `check`, THE request still carries `as` (its shape does not change). IF `as`, normalised, differs from the token's name, THEN THE gate SHALL answer `403 {"error":"as-mismatch","reason":"..."}` and change nothing. The name of whoever takes, queues, passes, releases or checks is therefore always the token's name. (A named pass names the next holder: that name is the passer's choice, any name valid in the team's namespace. It need not belong to a token yet. It becomes a caller only when that person takes, with their own token.)
7. THE token id SHALL be namespaced by the token's team: the gate rewrites the request's token id `x` to `scopedTokenId(team, x)` (`team/x`) before the core sees it. So team A's `deploy:web` and team B's `deploy:web` are different tokens in the store and, on the Worker, different Durable Objects (`idFromName("team/x")`). The scoped id SHALL be a valid token id (at most 200 characters), else `400 bad-input`.
8. **Isolation (the invariant of this requirement).** NO sequence of requests by callers of team A SHALL change the state of any token of team B, or return a holder name, a queue entry, a fence or a time that belongs to a token of team B. This follows from the kit's team isolation (kit-callers Requirement 6) and from 7, and is checked as Property 14.
9. EVERY route that reads or changes a baton (`status`, `take`, `pass`, `check`) SHALL be gated. The page `/baton`, `/healthz` and the static assets are not state and are not gated.
10. THE answers to a request that carries a verified token SHALL be exactly the answers of the same request without auth in the same state, with one addition on a `status` answer (and on the board's `free` answer): `team` (the caller's team) and `kinds` (an object from name to `"person" | "ci" | "agent"` for the holder and each name in the queue whose kind is known). Nothing else in an answer changes, and no answer contains another team's data.
11. THE kind of a caller SHALL be recorded when a verified request names it (`take`, `pass`, `check`): a map from name to kind inside the same token's storage (the process memory for the Node server, the object's own key-value storage on the Worker, written only when it changes). It is a label for the board, not an authority: the kind of a name is that of its most recent verified request, and two tokens with the same name in one team are the same participant. IT SHALL NOT be used in any decision.
12. THE log line of a request SHALL contain what it contained before (the command, the token, the name and the answer). With a token, the token id is the namespaced one. It SHALL NOT contain the token string or any part of it.

### Requirement 20: The open playground

**User Story:** As a visitor to the public site, I want to try Deploy Baton without a token, as before.

#### Acceptance Criteria

1. WHEN auth is configured and a request has NO `Authorization` header, THE request SHALL act in the playground: the namespace of the fixed public team `playground`. Its token ids are the ones the request names, with no prefix (`deploy:web`, `demo:loop`), exactly as before, so every existing token, board link and test of the open site keeps working. The names are labels, as before (Requirement 12.5).
2. HOW the two are told apart: by the presence of the `Authorization` header and nothing else. No header: the playground. A header: a team, or `401` (Requirement 19.3). There is no default team, no cookie and no query parameter, and a bad token is never read as no token.
3. THE playground and the teams SHALL NOT meet. A team token id is always `team/<id>`; so that no playground token id can equal one, WHEN auth is configured, a request without a token whose token id contains `/` SHALL be answered `400 {"error":"bad-input"}` and change nothing. (Without auth configured the token ids are as before, `/` allowed.) The team `playground` cannot be issued (the CLI refuses it) and is refused at the gate (Requirement 19.4).
4. WITH auth configured, a request without a token SHALL be answered exactly as it is today for the same request in the same state (Property 16), including `demo:*` and `board=1`.
5. THE board page SHALL say, when auth is configured and no team token has been entered, that this is the open playground and that anyone can take any name here.

### Requirement 21: CLI, action and MCP with a token

**User Story:** As a developer, a CI job and an agent, I want to put one token in the environment and be that caller.

#### Acceptance Criteria

1. THE Cli SHALL read a token from `--token-file <path>` (the first line, trimmed) or else from `BATON_TOKEN`, and send it as `Authorization: Bearer <token>` on every request (`status`, `take`, `pass`, `check`). A token that is not shaped like a baton token (`obk_v1.<claims>.<mac>`) SHALL be refused with exit code 2 before anything is sent.
2. WHEN a token is given, THE Cli SHALL take the caller's name from the token's claims (read without verifying: the server verifies). `--as` and `BATON_AS` are then optional. IF one is given and, normalised, differs from the token's name, THEN THE Cli SHALL exit with code 2 and print the reason, and send nothing. This does not weaken Requirement 8.11: the name still never comes from the machine.
3. THE answers `401`, `403` (`forbidden`, `as-mismatch`) SHALL be printed as `refused: <error> (<reason>)` on stderr with exit code 1. (`demo-token` is printed as before.)
4. THE Cli SHALL provide, for a team's admin and with no server: `baton token issue --team <team> --name <name> --kind <person|ci|agent> [--days <n>] [--scope <prefix>]...`, reading `BATON_AUTH_SECRETS` (the first secret signs). It SHALL print the token alone on stdout and a short note (team, name, kind, expiry, scope, "shown once") on stderr, so that `$(baton token issue ...)` captures only the token. `--days` is a whole number from 1 to 3650 and defaults to 30. `--scope` may be repeated or comma-separated. IF `BATON_AUTH_SECRETS` is missing, a secret is too short, a claim is not valid or the team is `playground`, THEN it SHALL exit with code 2 and print the reason. The command SHALL NOT create or change any file and SHALL NOT call any server.
5. THE Cli SHALL provide `baton token inspect <token>`: it prints the team, name, kind, expiry and scope, and the line `signature not checked` (it has no secrets), and exits 0; for a string that is not a token it prints `not a baton token (<reason>)` and exits 1.
6. THE other commands SHALL NOT need the kit to be installed: only `baton token issue` loads `@one-baton/kit` (a dynamic import), so the action still runs on a runner that has only Node. A copy of the claims reader that does not import the kit (`src/token-claims.ts`) SHALL agree with the kit's `inspectToken` (tested).
7. THE Action SHALL have a fourth input `auth-token` (for a repository secret) and SHALL pass it as `BATON_TOKEN` through `env`, never into the script text. The input `as` SHALL no longer be required. The target token id SHALL be passed as `BATON_TARGET` (it was `BATON_TOKEN`).
8. THE McpServer SHALL read the credential from `BATON_TOKEN` of its process and take the agent's name from the token. IF `BATON_TOKEN` is set, its kind SHALL be `agent` (else the server refuses to start with exit code 2), and `BATON_AS`, if also set, SHALL match the token's name. WITHOUT `BATON_TOKEN` the rule of Requirement 14.3 applies (the name from `BATON_AS`). No tool has an argument that names the caller, as before. Requirement 14.3 becomes: the name comes only from the environment of the MCP process, and with a token, only from the token.
9. THE steering file `.kiro/steering/deploy-baton.md` SHALL say that the agent's name comes from the token it was given, and that it must not look for, read or use any other credential.

### Requirement 22: The board with a team token

**User Story:** As a team member, I want to read my team's baton in the browser without putting my token in a link.

#### Acceptance Criteria

1. WHEN auth is configured, THE page SHALL have one small field, "Team token" (a password-type input, no form, no button). The token SHALL be kept only in a variable of the page's script for that tab: not in the address, not in `localStorage`, `sessionStorage`, a cookie or the DOM after it is read. A new tab, or a reload, starts without it.
2. WHEN a token has been entered, THE script SHALL send it as the `Authorization: Bearer` header on the status request (and only on that one, to the page's own origin), and nothing else of it. WITHOUT a token the request is the one of today.
3. THE board SHALL show the team name (when the answer has `team`) and, next to each name in the holder and the queue, the caller's kind in words: `a person`, `a CI job`, `an agent`. No icons. On the demo target the existing labels stay.
4. WHEN the server answers `401` or `403`, THE board SHALL say so in one line with the reason, SHALL keep the token in memory only, and SHALL NOT show a stale board as current.
5. WHEN auth is not configured, THE page SHALL be the page of today (no field, no new text), so the page tests that exist still hold. The page SHALL carry no control that writes (Requirement 11.4): the field only reads.
6. `boardView` SHALL stay pure and SHALL NOT throw for any value; it reads `team` and `kinds` only if they have the expected shape, and gives `denied` for an `unauthorized` or `forbidden` answer.

### Requirement 23: Limits and documents

#### Acceptance Criteria

1. THE README of the app SHALL have "Use it with your team in 10 minutes": deploy `apps/edge` to the owner's own free Cloudflare account, set the secret `BATON_AUTH_SECRETS`, issue tokens for people, the CI job and the agent, where to put each, and the deploy step.
2. THE README and the root README SHALL state what is true: labels in the open playground; signed team tokens otherwise; no user accounts, no single sign-on, no revocation of one token (rotate a secret, or let it expire); tokens are bearer secrets. They SHALL say that a request without a token goes to the playground, so a job whose secret is missing or empty does not fail, it takes the playground baton: check that the secret exists.
3. THE CI workflow SHALL issue two tokens with a throwaway secret, start a server on the runner's localhost with auth on, run the action with the first token (it must hold) and with the second (it must not), and check that a bad token is refused. The public site is not touched.
4. THE deploy-baton package SHALL keep importing the kit only through `@one-baton/kit`, and `packages/kit` SHALL NOT import the app.
