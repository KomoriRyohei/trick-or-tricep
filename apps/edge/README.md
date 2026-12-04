# @one-baton/edge

Costume Contest on Cloudflare Workers and Durable Objects (free plan): the page at `/`, the hall's API at `/api/hall/*`, and `GET /healthz`.
The container in `apps/host` stays as the fallback (it has no AI: the house judge scores there). Spec: `.kiro/specs/bone-classic`.

- **One Durable Object per contest**: `idFromName("contest:<id>")` (binding `ARENA`, class `ArenaObject`: the old names stay, because renaming a Durable Object class needs a migration that erases its data). Each holds the five places (kit batons), the round, the shown cheers, the record, the judge cache and the AI budget. The lease, the heartbeats, the latest poses and the audience are memory. There is no alarm and no timer: a lease ends at the next request that looks.
- **State** is in the object's SQLite storage through `doStore`, a `BatonStore` that lives in the kit (`@one-baton/kit`, `packages/kit/src/store/durable-object.ts`) and passes the kit's `runStoreContract` (`packages/kit/test/props/durable-object-store.pbt.test.ts`).
- **Workers AI** is the judge: the binding `AI` (`"ai": { "binding": "AI" }`), model in the var `JUDGE_MODEL` (default `@cf/meta/llama-3.3-70b-instruct-fp8-fast`). In `wrangler dev` the binding calls the real service on your account. With no binding, or with the free allocation used up, the house judge answers and the result says so.
- **Static files** come from Workers Static Assets (`dist/edge`), so a page load is not a Worker request. The Worker runs only for `/api/*` and `/healthz`.
- **Migrations**: `v1` and `v2` are what was deployed before (`v1` made the classes `GhostObject` and `BatonObject` of two earlier samples, since removed; `v2` made `ArenaObject`). `v3` deletes `GhostObject` and `BatonObject`. Deleting a class erases its stored data and cannot be undone, so the owner decides when to deploy `v3`.

## Run

```sh
corepack pnpm install
cd apps/edge
corepack pnpm build                           # dist/edge (types stripped, .js files)
corepack pnpm dev                             # wrangler dev, http://127.0.0.1:8787 (the AI binding uses your account)
corepack pnpm test                            # vitest in Node, no workerd
corepack pnpm typecheck
```

Smoke test against a running instance (every check runs in a contest of its own, a random id):

```sh
node smoke.mjs http://127.0.0.1:8787
node smoke.mjs https://one-baton-kit.<you>.workers.dev
```

The script takes about 25 seconds: it waits for the number call (about 7 seconds) and for a place's lease to run out (10 seconds). It sends the athlete's heartbeat while it waits, as a real phone does.

## Deploy

```sh
corepack pnpm deploy        # builds dist/edge, then wrangler deploy (log in with `wrangler login` first)
```

The deploy applies migration `v3` if it has not been applied yet (it deletes `GhostObject` and `BatonObject`, which have no code any more). Settings are the `vars` in `wrangler.jsonc`: `JUDGE_MODEL` and `TAG_CAMERA` (`"on"`; only `"off"` switches the athlete's camera option off). The place lease is the constant `LEASE_MS` (10 seconds) in `apps/bone-classic/src/shared/contest.ts`, not a setting.

## Costume Contest's scripts

- `node ../bone-classic/e2e/hall.mjs --base=http://127.0.0.1:8787` plays a contest in headless Chrome with several pages (a simulated athlete, two seats with typed cheers). It makes a contest of its own (a random id), so it may be pointed at the deployed site too.

## Budget (Free plan)

Workers: 100,000 requests a day. Durable Objects: 100,000 requests a day and 13,000 GB-s a day. A poll or a heartbeat is one of each. The page asks every 1.5 seconds in a round and every 5 seconds otherwise, asks nothing while the tab is hidden, and stops 10 minutes after the last round or touch. Two athletes and three seats make about 200 requests a contest-minute in a round (about 230 with cheers at their limit) and 60 between rounds. That is about 434 contest-minutes a day at the very worst and about 800 at a natural pace. A poll writes nothing (the lease, the poses and the audience are memory). A claim writes about 5 rows, a lease end about 3, a round start 1 and a shown cheer about 2, out of the 100,000 rows written a day.

Workers AI: 10,000 neurons a day on the Free plan. One judgement is about 40 neurons (900 input tokens at 26,668 neurons per million, 80 output tokens at 204,805 per million), so about 250 a day. A contest caps its own AI calls (60 a day each; the allocation is shared by all contests) and caches repeated cheers. Above the allocation the request is refused, not billed, and the house judge answers. The calculation is in `.kiro/specs/bone-classic/design.md`.

## Not on the edge

The AI judge exists only here: the Node host and the container use the house judge.
