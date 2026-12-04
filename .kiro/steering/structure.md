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
apps/bone-classic/            # @one-baton/bone-classic (the one app of the Costume Contest entry)
  server.ts                   # local server: static files and the API (house judge only). State is memory
  index.html                  # the page: a paper programme with the X-ray plate (all CSS and inline SVG); the name field is the only text input
  src/shared/                 # pure, no DOM, run in tests and in the browser: poses.ts (pose clock), score.ts, moderation.ts, names.ts, loudness.ts, poll.ts, params.ts, challenge.ts, haunt.ts (the haunting stage as numbers: phases, rattle, fuse, belt fx, moods, reduced forms), xylophone.ts (the rib bars, steps and notes of a score), quirks.ts (the 16 quirks and their zones), contestant.ts (the contestant of a set: a function of the arena and the clock; pickups), entrance.ts (the entrance, the pose call, the motions of props and acts). `shared/contestant.ts` may import `copy/cast.ts` (data)
  src/shared/ (kinds)         # seed.ts (fnv1a, stream), kinds.ts (the kind of a set: the mix), alt.ts (the text alternative, names the kind); quirks.ts has one list per kind
  src/client/ (monsters)      # monsterdraw.ts (the looks of the mummy, werewolf and monster, their 24 quirks, the canopic jars, the monster's limbs)
  src/copy/ (monsters)        # monsters.ts (the other kinds' names, lines, quirks; data only)
  src/client/                 # main.ts (the game), plate.ts (the one animation loop of the plate), skeleton.ts (the X-ray skeleton as SVG), quirkdraw.ts (the drawings of quirks, props, acts and the number card), sound.ts (generated Web Audio, never recorded; also speaks the entry with speech synthesis when sound is on), api.ts, voice.ts (speech recognition and the loudness analyser; the only place that opens the microphone)
  src/copy/                   # en.ts (all wording lives here; voice.md applies), cast.ts (the contestants' words: data only)
  src/judge/                  # server only: prompt.ts (fixed prompt, schema), parse.ts (untrusted model output), house.ts (the house judge), judge.ts (AI, cache, budget, fallback)
  src/game/                   # server only: mic.ts (queue baton, 5 s lease, fence), belt.ts (pick baton, "strictly higher"), arena.ts (state, take, shout, record, audience), storage.ts
  src/http/api.ts             # the request logic with no HTTP server in it: (method, path, query, body) -> (status, json). Shared with apps/edge
  test/                       # *.pbt.test.ts (properties), *.test.ts (examples), support/ (fake clock, fake judge)
  e2e/play.mjs                # headless Chrome, typed shouts, only in an arena it names itself (e2e-<random>)
  eval/judge-eval.mjs         # 20 fixed shouts, twice each, to POST /api/judge-preview (not in the world arena)
archive/deploy-baton/         # @one-baton/deploy-baton: earlier work on the same kit (CLI, server, MCP server, Actions step, the read-only board at /baton). Kept and tested, not presented
archive/on-call-example/      # an example of the kit (who is on call). Kept and tested, not presented
apps/host/                    # one process serving Bone Classic at / (and the archived board at /baton, not presented)
apps/edge/                    # @one-baton/edge: Bone Classic on Cloudflare Workers + Durable Objects (one object per arena); the archived baton objects stay bound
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
  specs/bone-classic/         # requirements.md (group 18 is the haunting stage), design.md, tasks.md
  specs/noppera/              # requirements.md, design.md, tasks.md (the archived ghost)
  specs/deploy-baton/         # requirements.md, design.md, tasks.md
  specs/hosting/              # requirements.md, design.md, tasks.md (the container and apps/edge)
  settings/mcp.json           # the Deploy Baton MCP server for Kiro (name deploy-baton, caller kiro-agent)
  steering/   hooks/
```

- Test file names: properties are `*.pbt.test.ts`, examples are `*.test.ts`
- `apps/*` and `archive/*` may import `packages/kit`, but never the reverse
- `apps/edge` and `apps/host` may import the apps they serve
- New browser code goes in `apps/bone-classic/src/{client,shared,copy}`; pure decisions of the look go in `shared/` (with a PBT), DOM and Web Audio in `client/`
- Do not commit `dist/` (the built assets, the fetched face model, the score log) or `node_modules/`

## The tag team's files (spec group 22)

```
apps/bone-classic/src/shared/   angles.ts figure.ts simpose.ts crowd.ts hall.ts placing.ts tag.ts   (pure; `makeContestant` is in contestant.ts)
apps/bone-classic/src/client/   tag.ts (the show), camera.ts (the ONLY file that opens a camera; joints only)
apps/bone-classic/test/         angles / figure / crowd / tag / tag-arena (*.pbt.test.ts), guard.test.ts, howto-examples.pbt.test.ts
dist/site, dist/edge/vendor/    the pose estimator's runtime and model (not committed; scripts/build-site.sh writes them)
```
