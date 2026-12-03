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
apps/noppera/                 # @one-baton/noppera (sample 1)
  server.ts                   # local server: static files and the API. The store is memory
  index.html
  src/face/                   # pose.ts (57 numbers), match.ts (match score, strength, off parts), sliders.ts
  src/game/                   # rule.ts (the rule for one try), game.ts (the flow on top of the kit)
  src/client/                 # camera.ts, mask.ts, main.ts (the screen)
  src/copy/                   # ja.ts, en.ts (all wording lives here; voice.md applies), who.ts (nickname codes), index.ts (language choice)
  src/http/api.ts             # the request logic with no HTTP server in it: (method, path, query, body) -> (status, json). Shared with apps/edge
  src/game/demo.ts            # the fast-forward demo as data (steps), run by timers on Node and by alarms on the edge
  test/                       # *.pbt.test.ts (properties), copy.test.ts (wording)
  e2e/                        # end-to-end checks in headless Chrome
apps/deploy-baton/            # @one-baton/deploy-baton (sample 2)
  src/                        # api.ts (the request logic, shared with apps/edge), gate.ts (team tokens: 401/403, namespacing), kinds.ts, body.ts, token-claims.ts, baton.ts (status, take, pass, expire on the kit), cli.ts (the CLI and the key derivation), names.ts, board.ts + board-client.ts + board-page.ts (the read-only board at /baton, served by apps/edge and apps/host)
  bin/baton.ts  server.ts     # the CLI entry, and the local server (state in memory)
  action/action.yml           # GitHub Actions composite action: fail the job unless it holds the token
  demo/race.ts                # two terminals take at the same instant
  test/                       # *.pbt.test.ts (properties), *.test.ts (examples)
apps/host/                    # one process serving both samples (ghost at /, Deploy Baton at /baton)
apps/edge/                    # @one-baton/edge: both samples on Cloudflare Workers + Durable Objects (one object per baton)
  wrangler.jsonc  smoke.mjs   # config (assets, DO bindings, migration, vars), and checks against a running instance
  src/                        # router.ts (Worker; verifies team tokens), baton-object.ts, ghost-object.ts, lease.ts (alarm), storage.ts (the alarm part; the store is the kit's doStore), worker.ts (entry)
  build/                      # assets.ts, build.ts: dist/edge (browser TS stripped to .js)
  test/                       # store contract, routing, alarm hand-over, objects, assets (vitest in Node, no workerd)
Dockerfile                    # one container for apps/host (the fallback to apps/edge)
infra/aws/                    # a fallback container deploy script (ECS Express Mode), never run. The public demo is apps/edge on Cloudflare
scripts/                      # build-site.sh, build-edge.sh, hook-test.sh, guard-privacy.sh, demo scripts
.kiro/
  specs/one-baton-kit/        # requirements.md, design.md, tasks.md
  specs/noppera/              # requirements.md, design.md, tasks.md
  specs/deploy-baton/         # requirements.md, design.md, tasks.md
  specs/hosting/              # requirements.md, design.md, tasks.md (the container and apps/edge)
  settings/mcp.json           # the Deploy Baton MCP server for Kiro (name deploy-baton, caller kiro-agent)
  steering/   hooks/
```

- Test file names: properties are `*.pbt.test.ts`, examples are `*.test.ts`
- `apps/*` may import `packages/kit`, but never the reverse
- Do not commit `dist/` (the fetched model, the score log) or `node_modules/`
