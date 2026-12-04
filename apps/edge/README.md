# @one-baton/edge

Both samples on Cloudflare Workers and Durable Objects (free plan): Bone Classic at `/` (and `/api/*`), Deploy Baton at `/baton`, `GET /healthz`.
The container in `apps/host` stays as the fallback (it has no AI: the house judge scores there). Spec: `.kiro/specs/hosting` (Part B) and `.kiro/specs/bone-classic`.

- **One Durable Object per contest**: `idFromName("contest:<id>")` (binding `ARENA`, class `ArenaObject`: the old names stay, because renaming a Durable Object class needs a migration that erases its data). Each holds the five places (kit batons), the round, the shown cheers, the record, the judge cache and the AI budget; the lease, the heartbeats, the latest poses and the audience are memory. No alarm and no timer: a lease ends at the next request that looks.
- **One Durable Object per Deploy Baton token**: `idFromName(token id)`. `deploy:web` is its own object.
- **The archived ghost** (`archive/noppera`): its class `GhostObject` is still bound (binding `GHOST`) and still in migration `v1`, but no route reaches it. It is kept, not deleted, because deleting a Durable Object class (`deleted_classes`) erases its stored data and cannot be undone. Remove it only on purpose, with a new migration tag.
- **State** in the object's SQLite storage through `doStore`, a `BatonStore` that lives in the kit (`@one-baton/kit`, `packages/kit/src/store/durable-object.ts`) and passes the kit's `runStoreContract` (`packages/kit/test/props/durable-object-store.pbt.test.ts`).
- **Workers AI** is the judge: the binding `AI` (`"ai": { "binding": "AI" }`), model in the var `JUDGE_MODEL` (default `@cf/meta/llama-3.3-70b-instruct-fp8-fast`). In `wrangler dev` the binding calls the real service on your account. With no binding, or with the free allocation used up, the house judge answers and the result says so.
- **The hall has no alarm**: a place's lease (10 seconds without a heartbeat) is judged at the next request that looks, and every poll looks. A contest that nobody looks at costs nothing.
- **Team tokens** (optional): when the Worker secret `BATON_AUTH_SECRETS` is set, a Deploy Baton request with an `Authorization: Bearer` token is verified in the Worker (no state), and goes to the object `idFromName("<team>/<token id>")`, so team A's `deploy:web` and team B's are two objects. A request with no token goes to the object of the plain token id (the open playground), as before. The Worker adds one internal header, `x-baton-caller`, to a verified request, and the object uses it only to label names on the board. See `apps/deploy-baton/README.md`, "Use it with your team in 10 minutes".
- **Deploy Baton hold alarm**: while someone holds, the object's alarm is set for the end of the hold. When it rings, the right goes to the head of the queue (or is released), so `baton status` shows it without anyone asking. The queued caller's `take` is then `received` with the same fence.
- **Baton demo target** `demo:loop` (`/baton?token=demo:loop`): three simulated callers (`ana`, `ci:web`, `kiro-agent`) take, queue, pass and sometimes let a 20-second hold run out, using the real baton operations. A status request runs the step that is due and the object's alarm runs the next ones, for a minute after the last request; then it stops. Writes to any `demo:*` token are refused (403 `demo-token`). Absent on the Node servers.
- **Static files** come from Workers Static Assets (`dist/edge`), so a page load is not a Worker request.

## Run

```sh
corepack pnpm install
cd apps/edge
corepack pnpm build                           # dist/edge (types stripped, .js files)
corepack pnpm dev                             # wrangler dev, http://127.0.0.1:8787 (the AI binding uses your account)
corepack pnpm test                            # vitest in Node, no workerd
corepack pnpm typecheck
```

Smoke test against a running instance (every hall check runs in a contest of its own, a random id):

```sh
corepack pnpm dev -- --var BATON_HOLD_MS:3000
node smoke.mjs http://127.0.0.1:8787
SMOKE_SKIP_ALARM=1 node smoke.mjs https://one-baton-kit.<you>.workers.dev     # the deployed Deploy Baton has the 10-minute hold
```

`BATON_URL=http://127.0.0.1:8787/baton node ../deploy-baton/bin/baton.ts take deploy:web --as you` works the same as against the container.

## Deploy

```sh
corepack pnpm deploy        # builds dist/edge, then wrangler deploy (log in with `wrangler login` first)
```

The deploy applies migration `v2` (it creates `ArenaObject`; `GhostObject` and `BatonObject` are already there). Settings are the `vars` in `wrangler.jsonc`: `JUDGE_MODEL`, `BATON_HOLD_MS` (600000), and `NOPPERA_THRESHOLD` (the archived ghost's, unused).

Team tokens are a **secret**, not a `var`: do not put it in `wrangler.jsonc`.

```sh
openssl rand -hex 32                                   # a secret: 64 hex characters
corepack pnpm exec wrangler secret put BATON_AUTH_SECRETS   # paste it when asked; comma-separated for rotation: "new,old"
```

For `wrangler dev`, put `BATON_AUTH_SECRETS=...` in `apps/edge/.dev.vars` (ignored by git). `smoke.mjs` does not use tokens.

## Bone Classic's scripts

- `node ../bone-classic/e2e/hall.mjs --base=http://127.0.0.1:8787` plays a contest in headless Chrome with several pages (a simulated athlete, two seats with typed cheers). It makes a contest of its own (a random id), so it may be pointed at the deployed site too.
- The judge eval (`eval/judge-eval.mjs`) was removed with the arena's `/api/judge-preview` route. A new eval against a contest is a follow-up.

## Budget (Free plan)

Workers 100,000 requests a day, Durable Objects 100,000 requests a day and 13,000 GB-s a day. A poll or a heartbeat is one of each. The hall's page asks every 1.5 seconds in a round and every 5 seconds otherwise, nothing while the tab is hidden, and stops 10 minutes after the last round or touch: two athletes and three seats are about 200 requests a contest-minute in a round (about 230 with cheers at their limit) and 60 between rounds, so about 434 contest-minutes a day at the very worst and about 800 at a natural pace. A poll writes nothing (the lease, the poses and the audience are memory); a claim writes about 5 rows, a lease end about 3, a round start 1, a shown cheer about 2, of the 100,000 rows written a day.

Workers AI: 10,000 neurons a day on the Free plan. One judgement is about 40 neurons (900 input tokens at 26,668 neurons per million, 80 output tokens at 204,805 per million), so about 250 a day. A contest caps its own AI calls (60 a day each; the allocation is shared by all contests) and caches repeated cheers. Above the allocation the request is refused, not billed, and the house judge answers. The calculation is in `.kiro/specs/bone-classic/design.md`.

The board at `/baton` polls every 10 seconds under the same rules: 360 requests of each kind per visitor-hour, 60 for an abandoned tab. The labelled demo target `demo:loop` adds the loop's alarms: at most one per 6 seconds, and only while someone watched in the last minute, so an unwatched object costs nothing. Worst case, a board tab kept open and in use all day is about 14,400 alarms (Object requests) and, at about 5 rows written per step (estimated from `src/store.ts`, not measured), about 72,000 of the 100,000 rows a day. One visitor on the demo board is about 960 Object requests an hour (360 polls and 600 alarms), about 100 such visitor-hours a day. Bone Classic, the real baton, the board and the loop share the same daily limits; the calculation is in `.kiro/specs/hosting/design.md`.

## Not on the edge

The archived ghost's scores log (`dist/noppera/attempts.jsonl`) and `/api/attempts`; there is nowhere to keep them. Bone Classic's AI exists only here: the Node host and the container use the house judge.
