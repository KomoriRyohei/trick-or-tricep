# @one-baton/edge

Both samples on Cloudflare Workers and Durable Objects (free plan): the ghost at `/`, Deploy Baton at `/baton`, `GET /healthz`.
The container in `apps/host` stays as the fallback. Spec: `.kiro/specs/hosting` (Part B).

- **One Durable Object per baton**: `idFromName(token id)`. `deploy:web` is its own object; the real ghost `noppera` is one; each demo ghost `demo-<me>-<n>` is one.
- **State** in the object's SQLite storage through `doStore`, a `BatonStore` that lives in the kit (`@one-baton/kit`, `packages/kit/src/store/durable-object.ts`) and passes the kit's `runStoreContract` (`packages/kit/test/props/durable-object-store.pbt.test.ts`).
- **Team tokens** (optional): when the Worker secret `BATON_AUTH_SECRETS` is set, a Deploy Baton request with an `Authorization: Bearer` token is verified in the Worker (no state), and goes to the object `idFromName("<team>/<token id>")`, so team A's `deploy:web` and team B's are two objects. A request with no token goes to the object of the plain token id (the open playground), as before. The Worker adds one internal header, `x-baton-caller`, to a verified request, and the object uses it only to label names on the board. See `apps/deploy-baton/README.md`, "Use it with your team in 10 minutes".
- **Deploy Baton hold alarm**: while someone holds, the object's alarm is set for the end of the hold. When it rings, the right goes to the head of the queue (or is released), so `baton status` shows it without anyone asking. The queued caller's `take` is then `received` with the same fence.
- **Ghost demo** runs from the demo object's alarm, one step per ring.
- **Baton demo target** `demo:loop` (`/baton?token=demo:loop`): three simulated callers (`ana`, `ci:web`, `kiro-agent`) take, queue, pass and sometimes let a 20-second hold run out, using the real baton operations. A status request runs the step that is due and the object's alarm runs the next ones, for a minute after the last request; then it stops. Writes to any `demo:*` token are refused (403 `demo-token`). Absent on the Node servers.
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

Team tokens are a **secret**, not a `var`: do not put it in `wrangler.jsonc`.

```sh
openssl rand -hex 32                                   # a secret: 64 hex characters
corepack pnpm exec wrangler secret put BATON_AUTH_SECRETS   # paste it when asked; comma-separated for rotation: "new,old"
```

For `wrangler dev`, put `BATON_AUTH_SECRETS=...` in `apps/edge/.dev.vars` (ignored by git). `smoke.mjs` does not use tokens.

## The ghost's end-to-end script

`node ../noppera/e2e/solo.mjs --lang=en --base=http://127.0.0.1:8787` against `wrangler dev` is fine. **Do not run it against the deployed site:** it takes the real ghost there (it copies the face, sends its own face off, starts the demo). It refuses any `--base` that is not `localhost` or `127.0.0.1`, and says so; `--allow-remote` overrides that, and should be used only against a deployment you are willing to change. For the deployed one, use `smoke.mjs` as above.

## Budget (Free plan)

Workers 100,000 requests a day, Durable Objects 100,000 requests a day and 13,000 GB-s a day. A polled state read is one of each. The page polls at most every 15 seconds, only while visible, and stops after 10 minutes without a touch: about 280 requests of each kind per active visitor-hour, so about 350 visitor-hours a day for the ghost alone.

The board at `/baton` polls every 10 seconds under the same rules: 360 requests of each kind per visitor-hour, 60 for an abandoned tab. The labelled demo target `demo:loop` adds the loop's alarms: at most one per 6 seconds, and only while someone watched in the last minute, so an unwatched object costs nothing. Worst case, a board tab kept open and in use all day is about 14,400 alarms (Object requests) and, at about 5 rows written per step (estimated from `src/store.ts`, not measured), about 72,000 of the 100,000 rows a day. One visitor on the demo board is about 960 Object requests an hour (360 polls and 600 alarms), about 100 such visitor-hours a day. The ghost, the real baton, the board and the loop share the same daily limits; the calculation is in `.kiro/specs/hosting/design.md`.

## Not on the edge

The scores log (`dist/noppera/attempts.jsonl`) and `/api/attempts`; there is nowhere to keep them.
