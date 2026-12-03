---
inclusion: always
---
# Structure

```
packages/kit/                 # @one-baton/kit
  src/core/                   # types.ts, decide.ts (pure functions), place.ts (place rounding and distance)
  src/store/                  # types.ts (BatonStore), memory.ts, dynamodb.ts, durable-object.ts (doStore), faulty.ts (fault injection for tests)
  src/auth/                   # signed caller tokens (createCallerAuth), participantOf, scopedTokenId, mayTouch. Spec: .kiro/specs/kit-callers
  src/kit.ts                  # createBatonKit (look up the record -> read -> decide -> one commit -> retry -> notify)
  src/contract/index.ts       # runStoreContract: the INV-1 to INV-8 properties. Takes the store as an argument (public)
  src/index.ts                # public API
  test/props/                 # *.pbt.test.ts (the contract tests pointed at memoryStore)
  test/decide.test.ts         # examples per state
apps/bone-classic/            # @one-baton/bone-classic (sample 1)
  server.ts                   # local server: static files and the API (house judge only). State is memory
  index.html                  # the page: paper, ink, the name field is the only text input
  src/shared/                 # pure, no DOM, run in tests and in the browser: poses.ts (pose clock), score.ts, moderation.ts, names.ts, loudness.ts, poll.ts, params.ts, challenge.ts
  src/client/                 # main.ts (the page), api.ts, skeleton.ts (the SVG skeleton), voice.ts (speech recognition and the loudness analyser; the only place that opens the microphone)
  src/copy/                   # en.ts (all wording lives here; voice.md applies)
  src/judge/                  # server only: prompt.ts (fixed prompt, schema), parse.ts (untrusted model output), house.ts (the house judge), judge.ts (AI, cache, budget, fallback)
  src/game/                   # server only: mic.ts (queue baton, 5 s lease, fence), belt.ts (pick baton, "strictly higher"), arena.ts (state, take, shout, record, audience), storage.ts
  src/http/api.ts             # the request logic with no HTTP server in it: (method, path, query, body) -> (status, json). Shared with apps/edge
  test/                       # *.pbt.test.ts (properties), *.test.ts (examples), support/ (fake clock, fake judge)
  e2e/play.mjs                # headless Chrome, typed shouts, only in an arena it names itself (e2e-<random>)
  eval/judge-eval.mjs         # 20 fixed shouts, twice each, to POST /api/judge-preview (not in the world arena)
apps/deploy-baton/            # @one-baton/deploy-baton (sample 2)
  src/                        # api.ts (the request logic, shared with apps/edge), gate.ts (team tokens: 401/403, namespacing), kinds.ts, body.ts, token-claims.ts, baton.ts (status, take, pass, expire on the kit), cli.ts (the CLI and the key derivation), names.ts, board.ts + board-client.ts + board-page.ts (the read-only board at /baton, served by apps/edge and apps/host)
  bin/baton.ts  server.ts     # the CLI entry, and the local server (state in memory)
  action/action.yml           # GitHub Actions composite action: fail the job unless it holds the token
  demo/race.ts                # two terminals take at the same instant
  test/                       # *.pbt.test.ts (properties), *.test.ts (examples)
apps/host/                    # one process serving both samples (Bone Classic at /, Deploy Baton at /baton)
apps/edge/                    # @one-baton/edge: both samples on Cloudflare Workers + Durable Objects (one object per arena, one per baton token)
  wrangler.jsonc  smoke.mjs   # config (assets, AI binding, DO bindings, migrations, vars), and checks against a running instance
  src/                        # router.ts (Worker; verifies team tokens), arena-object.ts (Bone Classic's object), baton-object.ts, ghost-object.ts (archived ghost, bound but not routed), lease.ts (alarm), storage.ts (the alarm part; the store is the kit's doStore), worker.ts (entry)
  build/                      # assets.ts, build.ts: dist/edge (browser TS stripped to .js)
  test/                       # store contract, routing, alarm hand-over, objects, assets (vitest in Node, no workerd)
archive/noppera/              # @one-baton/noppera: the Faceless Ghost, the first sample, off the routes. Its tests still run; see its README
Dockerfile                    # one container for apps/host (the fallback to apps/edge)
infra/aws/                    # a fallback container deploy script (ECS Express Mode), never run. The public demo is apps/edge on Cloudflare
scripts/                      # build-site.sh (the archived ghost's face model), build-edge.sh, hook-test.sh, guard-privacy.sh, demo scripts
.kiro/
  specs/one-baton-kit/        # requirements.md, design.md, tasks.md
  specs/bone-classic/         # requirements.md, design.md, tasks.md (sample 1)
  specs/noppera/              # requirements.md, design.md, tasks.md (the archived ghost)
  specs/deploy-baton/         # requirements.md, design.md, tasks.md
  specs/hosting/              # requirements.md, design.md, tasks.md (the container and apps/edge)
  settings/mcp.json           # the Deploy Baton MCP server for Kiro (name deploy-baton, caller kiro-agent)
  steering/   hooks/
```

- Test file names: properties are `*.pbt.test.ts`, examples are `*.test.ts`
- `apps/*` and `archive/*` may import `packages/kit`, but never the reverse
- `apps/edge` and `apps/host` may import the apps they serve
- Do not commit `dist/` (the built assets, the fetched face model, the score log) or `node_modules/`
