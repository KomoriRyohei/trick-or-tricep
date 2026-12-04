# Implementation Plan: One Baton Kit

## Overview

Order of work: the kit and its property tests first, then the app built on it.
A task is marked done only when its code and tests are in the repository and `corepack pnpm -r test` passes. The app built on this kit is Trick or Tricep (`.kiro/specs/bone-classic`).

## Tasks

- [x] 1. Set up the workspace
  - pnpm workspace, TypeScript, vitest, fast-check. `packages/kit` and `apps/noppera` (an earlier sample, since removed)
  - _Requirements: 10.1_

- [x] 2. Types and the pure decision function
  - [x] 2.1 `core/types.ts`, `core/decide.ts`: claim, pass, confirmation of receipt, expiry, named handover
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 12.1, 12.2, 12.3_
  - [x] 2.2 `core/place.ts`: place rounding and great-circle distance
    - _Requirements: 7.4, 11.1, 11.2, 11.4_
  - [x] 2.3 Example tests per state (`test/decide.test.ts`)
    - _Requirements: 2.1, 2.2, 2.3, 2.5, 2.6, 3.2, 3.3, 3.4, 3.5, 3.6_

- [x] 3. The store and the kit itself
  - [x] 3.1 `BatonStore`, `memoryStore`, and `faultyStore` for injecting faults
    - _Requirements: 6.3, 10.1_
  - [x] 3.2 `createBatonKit`: look up the record -> read -> decide -> one commit -> retry (limit 5)
    - _Requirements: 1.1, 1.2, 1.3, 4.3, 4.4, 5.1, 5.2, 5.4, 5.5, 9.1, 9.2, 7.3_
  - [x] 3.3 Arrival notices: write the not-yet-notified mark in the same commit as the hop, and clear it after the notice is sent
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5_
  - [x] 3.4 Input validation (turn away empty and null IDs)
    - _Requirements: 1.4, 14.1, 14.2_

- [x] 4. pick and arrange, and app writes
  - [x] 4.1 `pick` (calls `rule.pick` inside the decision), `arrange`, and putting `appWrites` into the same commit
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7_
  - [x] 4.2 Make app records that were only read a commit condition too. Do not roll back the `rev` of a deleted record
    - _Requirements: 13.5, 13.8_

- [x] 5. Verify the invariants with PBT (`src/contract/index.ts`, `runStoreContract`)
  - [x] 5.1 Properties 1 to 4: match with the model, expiry, notBefore
    - **Property 1, 2, 3, 4**
    - **Validates: Requirements 2.1–2.7, 3.1–3.6, 12.1–12.3**
  - [x] 5.2 Properties 5, 6, 8: contention (the fast-check scheduler decides the interleaving), duplicates of the same request
    - **Property 5, 6, 8**
    - **Validates: Requirements 1.3, 4.1, 4.2, 4.3, 5.2, 5.5, 5.6**
  - [x] 5.3 Properties 7, 9: crash and resend, a commit with a failed condition
    - **Property 7, 9**
    - **Validates: Requirements 5.1, 6.1, 6.2, 6.3**
  - [x] 5.4 Properties 10 to 14: invalid IDs, place, pick, app records, arrival notices
    - **Property 10, 11, 12, 13, 14**
    - **Validates: Requirements 1.4, 4.4, 7.4, 8.1–8.5, 11.1, 11.2, 11.4, 13.2–13.8, 14.1**
  - [x] 5.5 Break the implementation 12 ways and check that the PBT detects all of them
    - _Requirements: 4.2, 6.3_

- [x] 6. Checkpoint: the core of the kit
  - `corepack pnpm --filter @one-baton/kit test:pbt` exits 0. It also passes with `PBT_RUNS=3000`
  - Another agent reviewed the spec and the code for mismatches, and the 10 findings were fixed

- [ ] 7. The DynamoDB store
  - [x] 7.1 `dynamoStore`: a single table, one `TransactWriteItems`
    - _Requirements: 6.3, 10.2_
  - [ ] 7.2 Pass the contract tests (`runStoreContract`) on a throwaway table
    - Not done, and no longer planned for the public demo: the DynamoDB store is written and has never run against a real table. The public demo keeps its state in Durable Object storage (`doStore`, in the kit and used by `apps/edge`), which passes the same contract on a fake storage (`packages/kit/test/props/durable-object-store.pbt.test.ts`)
    - _Requirements: 5.3, 10.2, 10.3_

- [x] 8. Hosting: the public site runs on Cloudflare Workers with one Durable Object per contest (`apps/edge`, `packages/kit/src/store/durable-object.ts`; see `.kiro/specs/kit-callers` and `docs/why-durable-objects.md`). A Lambda and DynamoDB route was planned first and dropped.
