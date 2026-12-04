# Implementation Plan: Kit callers

## Overview

New files in `packages/kit`; edits only to `src/index.ts`, `package.json` and `README.md`. No existing kit test changes. The hook `kit-invariants-on-save` runs the kit's tests on every save, so write each test with its module. The agent that wrote this could not run tests; a maintainer runs them.

## Tasks

- [x] 1. Auth module
  - [x] 1.1 `src/auth/caller.ts`: types, validators, `participantOf`, `scopedTokenId`, `splitScopedTokenId`, `mayTouch`
    - _Requirements: 5.2, 6.1 to 6.4_
  - [x] 1.2 `src/auth/token.ts`: `createCallerAuth`, `inspectToken`, `parseSecretList`; `src/auth/index.ts`
    - _Requirements: 1.1 to 1.6, 2.1 to 2.9, 3.1, 4.1 to 4.3, 7.1, 7.3_
  - [x] 1.3 `test/props/caller-auth.pbt.test.ts` (C1 to C8) and `test/caller-auth.test.ts` (examples)
    - **Validates: Requirements 1 to 6**
  - [ ] 1.4 Break it and check, one way at a time (maintainer): MAC against the first secret only (C5), `>` for expiry (C4), scoped id without the team (C6), `mayTouch` ignoring scope (C8)
    - _Requirements: 3.1, 4.1, 6.3, 5.2_

- [x] 2. The Durable Object store in the kit
  - [x] 2.1 `src/store/durable-object.ts` (moved from `apps/edge/src/store.ts`), `test/support/fake-storage.ts`, `test/props/durable-object-store.pbt.test.ts` (moved from `apps/edge/test/store.pbt.test.ts`)
    - _Requirements: 8.1 to 8.3_
  - [x] 2.2 `apps/edge`: import from `@one-baton/kit`; `src/storage.ts` keeps the alarm part; delete `src/store.ts` and the old store test
    - _Requirements: 8.4, 8.5_

- [x] 3. Exports and docs
  - [x] 3.1 `src/index.ts` exports; `package.json` subpath `./auth`; `apps/edge/types-worker/node-crypto.d.ts` lists `createHmac` and `timingSafeEqual`
    - _Requirements: 7.2, 8.1, 9.1_
  - [x] 3.2 `packages/kit/README.md`: the API, an eight-line example, the limits
    - _Requirements: 3.3, 9.3_

- [ ] 4. Checkpoint (maintainer): `corepack pnpm -r test`, `corepack pnpm -r typecheck` (the Worker typecheck is part of `@one-baton/edge`), and `git diff --stat f5b1502^ HEAD -- packages/kit/src packages/kit/test` lists only added files
    - _Requirements: 9.1, 9.2_
