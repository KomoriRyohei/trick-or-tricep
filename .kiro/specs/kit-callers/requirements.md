# Requirements Document

## Introduction

One Baton Kit hands one thing from holder to holder. Until now the kit has taken a participant id as a string and trusted it: in Deploy Baton (an earlier sample, since removed) a name was a label that anyone could type. A team that wants to use the kit for real needs to know who is calling. This spec adds two parts to the kit, both as new files:

1. **Caller auth** (`packages/kit/src/auth/`): signed caller tokens that a server can verify with no storage, and two helpers that keep one team's batons apart from another's.
2. **The Durable Object store** (`packages/kit/src/store/durable-object.ts`): the `BatonStore` that `apps/edge` has used since the hosting spec, moved into the kit as the third store (after `memoryStore` and `dynamoStore`), with no change in behaviour.

### Why a new spec and not new sections in `one-baton-kit`

`.kiro/specs/one-baton-kit` holds INV-1 to INV-8, the promises about one holder and one handover. Nothing here changes them, and steering says an invariant changes only by editing that file first. Caller auth does not touch the store, the kit or the invariants: it is a separate module with its own invariant (team isolation, Requirement 6). A separate spec keeps INV-1 to INV-8 unedited and gives the new module its own requirements, properties and tasks. The Durable Object store only has to pass the existing contract (`runStoreContract`), so it needs one requirement here and no new invariant.

### Scope and the rule for changes to the kit

- Existing files under `packages/kit/src` and `packages/kit/test` are not edited. Only new files are added, plus three edits that are allowed because they only list the new modules: `packages/kit/src/index.ts` (exports), `packages/kit/package.json` (a subpath export) and `packages/kit/README.md` (the new API).
- Every existing test passes unchanged.
- The auth module has no dependency except Node's built-in `node:crypto`, which the kit already uses (`kit.ts` hashes a request with it) and which Cloudflare Workers provide with the `nodejs_compat` flag.

## Glossary

- **Caller**: the party that makes a request: `{ team, name, kind }`. It is what a verified token says, nothing more.
- **Team**: a group of callers that share batons. 1 to 32 characters of `a-z`, `0-9`, `_` and `-`, starting with a letter or a digit. It never contains `/`.
- **Name**: a caller's name within its team. 1 to 64 characters of letters, digits, `.`, `_`, `:` and `-`, starting with a letter or a digit.
- **Kind**: `"person"`, `"ci"` or `"agent"`. It is what lets an app tell an AI agent from a person.
- **Scope**: an optional list of token-id prefixes. A caller with a scope may touch only token ids that start with one of them.
- **Caller token**: the string `obk_v1.<claims>.<mac>`. Whoever holds the string is the caller (a bearer token).
- **Claims**: the JSON `{ team, name, kind, expiresAt?, scope? }`, written as base64url.
- **Secret**: a string of at least 16 characters that signs and verifies tokens. A server has a list of them. The first signs, all verify.
- **Participant id**: the string the kit stores for a holder. For a caller it is `team/name`.
- **Scoped token id**: a token id inside a team's namespace: `team/<token id>`.

## Requirements

### Requirement 1: Issue

**User Story:** As a team's admin, I want to make a token for one caller offline, so that I can hand it to a person, a CI job or an agent.

#### Acceptance Criteria

1. THE kit SHALL provide `createCallerAuth({ secrets, now? })` returning `{ issue, verify }`. `secrets` is a list of strings; `now` is a clock in milliseconds (default `Date.now`).
2. WHEN `issue({ team, name, kind, expiresAt?, scope? })` is called with valid claims, THE kit SHALL return a string `obk_v1.<claims>.<mac>`, where `<claims>` is the base64url of the JSON claims and `<mac>` is the lowercase hexadecimal HMAC-SHA-256, under the first secret, of everything before the last `.`.
3. THE token SHALL start with `obk_`, so that a leaked token can be found by searching for that prefix, and SHALL use only the characters `A-Z a-z 0-9 _ - .`, so that it is safe in a header, an environment variable and a URL.
4. IF `team`, `name`, `kind`, `expiresAt` or `scope` is not valid (see the Glossary; `expiresAt` is a whole number of milliseconds from 0 up; `scope` is 1 to 16 prefixes of 1 to 200 characters of letters, digits and `. _ : / -`), THEN `issue` SHALL throw a `TypeError` and make no token.
5. `createCallerAuth` SHALL throw a `TypeError` when `secrets` is empty or when any secret is shorter than 16 characters, so that a weak or missing secret is a start-up error and not a silent hole.
6. THE kit SHALL provide `parseSecretList(text)` that turns a comma-separated string (an environment variable, a Worker secret) into a list: parts are trimmed and empty parts dropped. `undefined` and `null` give an empty list.

### Requirement 2: Verify

**User Story:** As a server, I want to check a token with no database, so that any instance, including each Cloudflare Worker, can authenticate a request.

#### Acceptance Criteria

1. WHEN `verify(token)` is called with a token made by `issue` under any of the secrets, and it has not expired, THE kit SHALL return `{ ok: true, caller }` with exactly the claims that were issued (`team`, `name`, `kind`, and `scope` and `expiresAt` when they were given).
2. IF the token is not a string, is longer than 2048 characters, or does not have the shape `obk_<version>.<claims>.<64 lowercase hexadecimal characters>`, THEN `verify` SHALL return `{ ok: false, reason: "malformed" }`.
3. IF the version is not `v1`, THEN `verify` SHALL return `{ ok: false, reason: "unsupported-version" }`.
4. IF the MAC does not match under any of the secrets, THEN `verify` SHALL return `{ ok: false, reason: "bad-signature" }`. The claims SHALL NOT be parsed before the MAC has matched.
5. THE comparison of the MAC SHALL be constant-time (`timingSafeEqual`), and `verify` SHALL compare against every secret without stopping at the first match.
6. WHEN any one character of a valid token is replaced by a different character, or a character is inserted or removed, THEN `verify` SHALL NOT return `ok: true`. The MAC covers the prefix, the version and the claims as written, so no re-encoding of the same claims is accepted.
7. THE kit SHALL provide `inspectToken(token)` that returns `{ ok: true, claims }` or `{ ok: false, reason }` (`malformed` or `unsupported-version`) without any secret and without checking the MAC. Its result is NOT authenticated and the name says so.
8. `verify` and `inspectToken` SHALL NOT throw for any input, including values that are not strings.
9. `verify` SHALL be stateless: it reads no store and writes nothing.

### Requirement 3: Rotation

**User Story:** As an admin, I want to change a secret without making every token stop working on the same day.

#### Acceptance Criteria

1. WHEN the list of secrets is `[new, old]`, THE kit SHALL sign with `new` and verify tokens signed by either.
2. WHEN a secret is removed from the list, tokens signed only with it SHALL fail with `bad-signature`.
3. THE README SHALL say how to rotate: put the new secret first, keep the old one until its tokens have expired or been replaced, then remove it.

### Requirement 4: Expiry

**User Story:** As an admin, I want a token to stop working by itself.

#### Acceptance Criteria

1. IF a token has `expiresAt` and the injected clock reads `expiresAt` or later, THEN `verify` SHALL return `{ ok: false, reason: "expired" }`. WHEN the clock reads earlier, the token SHALL verify.
2. A token without `expiresAt` SHALL NOT expire.
3. THE kit SHALL read the time only through the `now` it was given.

### Requirement 5: Kind and scope

**User Story:** As an app, I want to tell an AI agent from a person and to limit what a token may touch.

#### Acceptance Criteria

1. THE kind SHALL be one of `person`, `ci`, `agent`, and SHALL be returned by `verify` as issued. The kit SHALL NOT treat kinds differently: it is for the app to use (to label, to refuse, to audit).
2. THE kit SHALL provide `mayTouch(caller, tokenId)`: true when the caller has no scope, or the token id starts with one of the scope's prefixes; false otherwise.
3. THE kit SHALL NOT enforce a scope by itself. It has no request to enforce it on. The app that calls `verify` calls `mayTouch`.

### Requirement 6: Participants, namespaces, and team isolation

**User Story:** As a team, I want to be sure that no other team can touch my batons or see my queue.

#### Acceptance Criteria

1. THE kit SHALL provide `participantOf(caller)`, which returns `team/name`.
2. THE kit SHALL provide `scopedTokenId(team, tokenId)`, which returns `team/tokenId`, and `splitScopedTokenId(id)`, which returns `{ team, tokenId }` or `null`, and is the inverse of `scopedTokenId` for every valid team and every non-empty token id.
3. **Team isolation (the invariant of this spec).** FOR ANY two different teams A and B, any caller verified with a token of team A, and any token ids x and y: `participantOf` of that caller is not `participantOf` of any caller of team B; `scopedTokenId(A, x)` is not `scopedTokenId(B, y)`; and a token id that is scoped to A never starts with `B/`. A token of team A never yields a participant id or a scoped token id of team B.
4. THE team SHALL NOT contain `/` and SHALL be validated by `participantOf` and `scopedTokenId` (a `TypeError` for an invalid team), so that the first `/` of an id is always the end of its team. That is what makes (3) true even when a token id itself contains `/`.

### Requirement 7: Dependencies and runtime

#### Acceptance Criteria

1. THE auth module SHALL have no dependency except `node:crypto` (`createHmac`, `timingSafeEqual`) and the standard globals `TextEncoder`, `btoa` and `atob`. It SHALL NOT use `Buffer`.
2. THE module SHALL work on Node 24 and on Cloudflare Workers with `nodejs_compat`. Web Crypto was considered: it is available on both without a flag, and its `verify` is constant-time by definition, but every call is asynchronous, which would make `verify(token)` a promise for every caller, and the kit already depends on `node:crypto`. The choice is `node:crypto`, and the Worker type stub (`apps/edge/types-worker/node-crypto.d.ts`) lists the two functions that are added.
3. THE module SHALL use only syntax that runs when the types are erased (no enums, no namespaces, no parameter properties) and relative imports that end in `.ts`.

### Requirement 8: The Durable Object store in the kit

**User Story:** As a developer who wants the kit on Cloudflare Durable Objects, I want the store in the kit and not copied from an app.

#### Acceptance Criteria

1. THE kit SHALL contain `packages/kit/src/store/durable-object.ts` exporting `doStore(storage)`, `firstToken(storage)` and the types `TxStorage` and `SyncKv`, and the index SHALL export them next to `memoryStore`. (`dynamoStore` stays at `@one-baton/kit/dynamodb` because it needs the AWS packages; `doStore` has no dependency, so it is in the index.)
2. THE store SHALL behave exactly as `apps/edge/src/store.ts` did: the same keys, the same conditions, the same one transaction per commit. The code SHALL be moved, not rewritten.
3. THE contract test (`runStoreContract`) and the two tests that came with the store (a commit that fails at any write leaves nothing behind; tokens whose ids start alike do not see each other's rows) SHALL move to `packages/kit/test/props/durable-object-store.pbt.test.ts`, over an in-memory fake of the storage interface (`packages/kit/test/support/fake-storage.ts`).
4. `apps/edge` SHALL import `doStore` and `firstToken` from `@one-baton/kit`, and SHALL NOT keep a copy. `apps/edge/src/storage.ts` SHALL keep only what the kit does not have: the alarm part of an object's storage.
5. THE edge tests that are not about the store SHALL keep passing unchanged.

### Requirement 9: Limits on how the kit changes

#### Acceptance Criteria

1. THE change SHALL add files under `packages/kit/src` and `packages/kit/test`, and edit only `packages/kit/src/index.ts`, `packages/kit/package.json` and `packages/kit/README.md`.
2. NO existing kit test SHALL be changed, and every existing test SHALL pass.
3. THE README (`packages/kit/README.md`) SHALL show the new API, an example of eight lines, and the limits: a token is a bearer token (whoever has the string is the caller), secrets belong in a secret store and not in code or logs, rotation is adding a secret, and the module does not store, list or revoke tokens (a token is valid until it expires or its secrets are removed).
