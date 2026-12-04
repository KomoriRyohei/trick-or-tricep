---
inclusion: always
---
# Tech

- Language: TypeScript only (kit, server, screen). Node 24 or later (it runs TypeScript directly by just stripping the types)
- Packages: pnpm workspace (`packages/*`, `apps/*`, `archive/*`). Run it as `corepack pnpm …` (it works where pnpm is not installed globally). Tests use vitest + fast-check
- Kit: `packages/kit`. The core has zero dependencies. Only the DynamoDB store uses `@aws-sdk/lib-dynamodb` (peer, optional)
- Bone Classic: `apps/bone-classic`. No build step. `node server.ts` serves the page and the API (house judge only), and the browser gets the same `src/{client,shared,copy}/*.ts` with only the types stripped. So code that reaches the browser is limited to "syntax that runs once the types are erased" (no enum, no namespace, no parameter properties; imports are relative paths with `.ts`). The server-side folders (`game`, `http`, `judge`) are never sent to the browser
- Voice: the Web Speech API (`SpeechRecognition`, `processLocally` where offered) turns the shout into words on the device; Web Audio (`AnalyserNode`) measures loudness on the device. Nothing records audio (see privacy.md and `scripts/guard-privacy.sh`)
- The look: an X-ray plate drawn only with CSS and inline SVG (no images, no web fonts, no canvas: the privacy guard bans `getContext(`). Animations write transforms and opacity only, from ONE `requestAnimationFrame` loop (`src/client/plate.ts`) that stops while the tab is hidden. `prefers-reduced-motion` is read live and every effect has a still form inside the pure functions of `src/shared/haunt.ts`. Sound is Web Audio oscillators (`src/client/sound.ts`): no `AudioBuffer`, no files, silent until the first tap, silent while the microphone is open
- The judge: Workers AI through the binding `AI` (`env.AI.run(JUDGE_MODEL, { messages, temperature: 0, max_tokens, response_format: { type: "json_schema", json_schema } })`). The model's answer is untrusted: validate, clamp, or use the house judge. Free allocation: 10,000 neurons a day; never use a model that needs a paid billing method; never let a change start costing money
- Archived, kept and tested: `archive/deploy-baton`, `archive/on-call-example` and `archive/noppera` (below). Not part of the entry and not presented
- The archived ghost: `archive/noppera` (`@one-baton/noppera`). Its tests run with the rest. Face analysis there was MediaPipe in the browser, served by `scripts/build-site.sh` (not needed for the edge build any more)
- Stores: memory on the Node servers (`memoryStorage` under `doStore`); Durable Object storage on the public Worker (`doStore`, in the kit: `packages/kit/src/store/durable-object.ts`); DynamoDB with `TransactWriteItems` (`dynamoStore`) is written and has never run against a real table
- Delivery, first choice: Cloudflare Workers + Durable Objects on the free plan (`apps/edge`, `wrangler.jsonc`). Static files from Workers Static Assets (`scripts/build-edge.sh` writes `dist/edge`, browser TypeScript stripped to `.js`), one SQLite-backed Durable Object per Bone Classic arena (`idFromName("arena:" + id)`) and per Deploy Baton token (`idFromName(token id)`), `doStore` as the `BatonStore`, the end of a hold by the object's alarm. No timers and no WebSocket `accept()` in an object (they keep it in memory and bill duration). Never delete a Durable Object class without a `deleted_classes` migration decided by the owner (it erases data). `wrangler` and `pnpm install` are run by the owner; the config keys follow the Cloudflare docs, not guesses
- Delivery, fallback: one container (`Dockerfile`, `apps/host`) behind a TLS-terminating proxy, exactly one instance because the state is memory. The deploy script is in `infra/aws`. No AWS resources are created until the owner says OK
- The request logic is one function (`apps/bone-classic/src/http/api.ts`; the archived `archive/deploy-baton/src/api.ts` the same), called by the Node servers and by the Worker. Keep Node-only and Workers-only things (files, `process.env`, timers) out of them
- Polling budget: Bone Classic's page asks for the state at most every 2 seconds while a round is live and the tab is seen, every 10 seconds when idle, and stops after 10 minutes without a touch. Every poll is a Worker request and a Durable Object request (100,000 a day each on the Free plan). Do not make it faster

## How to write
- Put decisions in pure functions (the kit's `decide`, Bone Classic's `beltRule`, `poseAt`, `poseClock`, `loudLook`, `stepsFor`, `beltFx`, `moodAt`, `volumePoints`, `parseJudgement`, `houseJudge`, `isBlocked`), and take the time `now` as an argument. Never call `Date.now()` inside a decision
- Touch the store only through `BatonStore`
- Always attach an `idempotencyKey` to a handover operation. A resend uses the same key
- Every new eerie element must carry game information (see product.md) and have a still form for reduced motion and a text form for screen readers
- Treat everything a model returns as untrusted data: parse it as `unknown`, check the type of each field, clamp, and have a fallback
- Pass visitor text to a model only as delimited data, cut to its limit, after the word list
- When you add a new rule, write it as a PBT, not as an example test. After writing it, deliberately break the code once and check that the test fails
- Do not change Bone Classic's score caps (45, 15, 10, 30) or the hold (5 seconds) and pose (8 seconds) times without changing `.kiro/specs/bone-classic/requirements.md` first
