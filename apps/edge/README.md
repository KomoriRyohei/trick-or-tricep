# @one-baton/edge

Both samples on Cloudflare Workers and Durable Objects (free plan): the ghost at `/`, Deploy Baton at `/baton`, `GET /healthz`.
The container in `apps/host` stays as the fallback. Spec: `.kiro/specs/hosting` (Part B).

- **One Durable Object per baton**: `idFromName(token id)`. `deploy:web` is its own object; the real ghost `noppera` is one; each demo ghost `demo-<me>-<n>` is one.
- **State** in the object's SQLite storage through `doStore` (`src/store.ts`), a `BatonStore` that passes the kit's `runStoreContract`.
- **Deploy Baton hold alarm**: while someone holds, the object's alarm is set for the end of the hold. When it rings, the right goes to the head of the queue (or is released), so `baton status` shows it without anyone asking. The queued caller's `take` is then `received` with the same fence.
- **Ghost demo** runs from the demo object's alarm, one step per ring.
- **Static files** come from Workers Static Assets (`dist/edge`), so a page load is not a Worker request.

## Run

```sh
corepack pnpm install
./scripts/build-site.sh                       # once: the face model and the MediaPipe wasm into dist/site
cd apps/edge
corepack pnpm build                           # dist/edge (types stripped, .js files)
corepack pnpm dev                             # wrangler dev, http://127.0.0.1:8787
corepack pnpm test                            # vitest in Node, no workerd
corepack pnpm typecheck
```

Smoke test against a running instance (a short hold shows the alarm hand-over):

```sh
corepack pnpm dev -- --var BATON_HOLD_MS:3000
node smoke.mjs http://127.0.0.1:8787
SMOKE_SKIP_ALARM=1 node smoke.mjs https://one-baton-kit.<you>.workers.dev     # the deployed one has the 10-minute hold
```

`BATON_URL=http://127.0.0.1:8787/baton node ../deploy-baton/bin/baton.ts take deploy:web --as you` works the same as against the container.

## Deploy

```sh
corepack pnpm deploy        # builds dist/edge, then wrangler deploy (log in with `wrangler login` first)
```

The first deploy creates the two Durable Object classes from the `migrations` entry in `wrangler.jsonc`. Settings are the `vars` there: `NOPPERA_THRESHOLD` (60) and `BATON_HOLD_MS` (600000).

## The ghost's end-to-end script

`node ../noppera/e2e/solo.mjs --lang=en --base=http://127.0.0.1:8787` against `wrangler dev` is fine. **Do not run it against the deployed site:** it takes the real ghost there (it copies the face, sends its own face off, starts the demo). It refuses any `--base` that is not `localhost` or `127.0.0.1`, and says so; `--allow-remote` overrides that, and should be used only against a deployment you are willing to change. For the deployed one, use `smoke.mjs` as above.

## Budget (Free plan)

Workers 100,000 requests a day, Durable Objects 100,000 requests a day and 13,000 GB-s a day. A polled state read is one of each. The page polls at most every 15 seconds, only while visible, and stops after 10 minutes without a touch: about 280 requests of each kind per active visitor-hour, so about 350 visitor-hours a day. The calculation and its limits are in the design.

## Not on the edge

The scores log (`dist/noppera/attempts.jsonl`) and `/api/attempts`; there is nowhere to keep them.
