---
inclusion: always
---
# Tech

- Language: TypeScript only (kit, server, screen). Node 24 or later (it runs TypeScript directly by just stripping the types)
- Packages: pnpm workspace. On this Mac, run it as `corepack pnpm …`. Tests use vitest + fast-check
- Kit: `packages/kit`. The core has zero dependencies. Only the DynamoDB store uses `@aws-sdk/lib-dynamodb` (peer, optional)
- The ghost: `apps/noppera`. No build step. `node server.ts` serves the screen and the API, and the browser gets the same `src/*.ts` with only the types stripped. So code that reaches the browser is limited to "syntax that runs once the types are erased" (no enum, no namespace, no parameter properties; imports are relative paths with `.ts`)
- Face analysis: MediaPipe FaceLandmarker runs in the browser. The model and the wasm are fetched once by `scripts/build-site.sh` and served from our own origin
- Store: memory for now (`memoryStore`). Production is a single DynamoDB table with `TransactWriteItems` (`dynamoStore`. Written, but not verified on a real table)
- Delivery: one container (`Dockerfile`, `apps/host`) behind a TLS-terminating proxy, exactly one instance because the state is memory. The deploy script is in `infra/aws`. No AWS resources are created until the owner says OK

## How to write
- Put decisions in pure functions (the kit's `decide`, the ghost's `attemptRule` and `matchScore`), and take the time `now` as an argument. Never call `Date.now()` inside a decision
- Touch the store only through `BatonStore`
- Always attach an `idempotencyKey` to a handover operation. A resend uses the same key
- When you add a new rule, write it as a PBT, not as an example test. After writing it, deliberately break the code once and check that the test fails
- Do not change the scoring (`matchScore`) or the threshold values (60, +10, strength 1.5) until they are re-decided with real face data
