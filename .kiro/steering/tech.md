---
inclusion: always
---
# Tech

- Language: TypeScript only (kit, server, screen). Node 24 or later (it runs TypeScript directly by just stripping the types)
- Packages: pnpm workspace. Run it as `corepack pnpm …` (it works where pnpm is not installed globally). Tests use vitest + fast-check
- Kit: `packages/kit`. The core has zero dependencies. Only the DynamoDB store uses `@aws-sdk/lib-dynamodb` (peer, optional)
- The ghost: `apps/noppera`. No build step. `node server.ts` serves the screen and the API, and the browser gets the same `src/*.ts` with only the types stripped. So code that reaches the browser is limited to "syntax that runs once the types are erased" (no enum, no namespace, no parameter properties; imports are relative paths with `.ts`)
- Face analysis: MediaPipe FaceLandmarker runs in the browser. The model and the wasm are fetched once by `scripts/build-site.sh` and served from our own origin
- Stores: memory on the Node servers (`memoryStore`); Durable Object storage on the public Worker (`doStore`, in the kit: `packages/kit/src/store/durable-object.ts`); DynamoDB with `TransactWriteItems` (`dynamoStore`) is written and has never run against a real table
- Delivery, first choice: Cloudflare Workers + Durable Objects on the free plan (`apps/edge`, `wrangler.jsonc`). Static files from Workers Static Assets (`scripts/build-edge.sh` writes `dist/edge`, browser TypeScript stripped to `.js`), one SQLite-backed Durable Object per baton (`idFromName(token id)`), `doStore` as the `BatonStore`, the end of a Deploy Baton hold by the object's alarm. No timers and no WebSocket `accept()` in an object (they keep it in memory and bill duration). `wrangler` and `pnpm install` are run by the owner; the config keys follow the Cloudflare docs, not guesses
- Delivery, fallback: one container (`Dockerfile`, `apps/host`) behind a TLS-terminating proxy, exactly one instance because the state is memory. The deploy script is in `infra/aws`. No AWS resources are created until the owner says OK
- The request logic of both samples is one function each (`apps/deploy-baton/src/api.ts`, `apps/noppera/src/http/api.ts`), called by the Node servers and by the Worker. Keep Node-only and Workers-only things (files, `process.env`, timers) out of them

## How to write
- Put decisions in pure functions (the kit's `decide`, the ghost's `attemptRule` and `matchScore`), and take the time `now` as an argument. Never call `Date.now()` inside a decision
- Touch the store only through `BatonStore`
- Always attach an `idempotencyKey` to a handover operation. A resend uses the same key
- When you add a new rule, write it as a PBT, not as an example test. After writing it, deliberately break the code once and check that the test fails
- Do not change the scoring (`matchScore`) or the threshold values (60, +10, strength 1.5) until they are re-decided with real face data
