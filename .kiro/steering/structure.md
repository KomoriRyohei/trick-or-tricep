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
apps/bone-classic/            # @one-baton/bone-classic: Trick or Tricep (the folder keeps its old name)
  hall.html                   # the page (served at / and /hall): the party look (palette in `:root`, one web font from `fonts/`); the name field is the only text input
  server.ts                   # local server: static files and /api/hall/* (house judge only). State is memory, one object per contest
  src/shared/                 # pure, no DOM, run in tests and in the browser:
                              #   contest.ts (ids, lease, fence, house entrants, cool-down, poll rhythm, cameraAllowed), round.ts (the round's clock: number call,
                              #   three named calls, awards; staged numbers, the placing, the judges' marks), lineup.ts (the line-up order), scene.ts (the seats
                              #   and the placing's text), party.ts (contrast, good cheers, confetti), posedata.ts (joint numbers), hallparams.ts (the address),
                              #   angles.ts figure.ts simpose.ts (the pose pipeline), contestant.ts kinds.ts seed.ts quirks.ts alt.ts (the costumes),
                              #   moderation.ts names.ts score.ts eligible.ts loudness.ts poses.ts, and haunt.ts entrance.ts xylophone.ts mischief.ts (older pure
                              #   decisions of the look; the skeleton's drawing still reads haunt, entrance and xylophone). `shared/contestant.ts` may import `copy/cast.ts` (data)
  src/client/                 # hall.ts (the page), halldraw.ts (the two first-person views drawn as layers of a perspective scene), hallround.ts (the number call,
                              #   the calls, judges, marks, awards), hallcamera.ts (the athlete's pose pipeline), cheer.ts + voice.ts (the voice path; voice.ts is
                              #   the only place that opens the microphone), camera.ts (the ONLY file that opens a camera; joints only),
                              #   costumebody.ts skeleton.ts monsterdraw.ts quirkdraw.ts (the costumes)
  src/copy/                   # hall.ts (the page's words; voice.md applies), cast.ts monsters.ts (the costumes' words: data only), en.ts (older words, kept for alt.ts)
  src/judge/                  # server only: prompt.ts (fixed prompt, schema), parse.ts (untrusted model output), house.ts (the house judge), judge.ts (AI, cache, budget, fallback)
  src/game/                   # server only: places.ts (five batons), contest.ts (state, step, join, leave, beat, start, cheer), rounds.ts (rounds, pose scores, cheers, judge), storage.ts
  src/http/                   # hall-api.ts (the request logic with no HTTP server in it, shared with apps/edge), api.ts (the shape of a request)
  test/                       # *.pbt.test.ts (properties), *.test.ts (examples), support/ (fake clock, fake judge)
  e2e/hall.mjs                # headless Chrome, several pages in one contest of its own (a random id)
apps/host/                    # one Node process serving Trick or Tricep at / and a health check at /healthz (the container's entry)
apps/edge/                    # @one-baton/edge: Trick or Tricep on Cloudflare Workers + Durable Objects (one object per contest, binding ARENA, class ArenaObject: the old names stay, a rename needs a migration that erases data)
  wrangler.jsonc  smoke.mjs   # config (assets, AI binding, DO binding, migrations, vars), and checks against a running instance
  src/                        # router.ts (/healthz, /api/hall/*, static assets), arena-object.ts (the contest's object), http.ts, storage.ts, worker.ts (entry)
  build/                      # assets.ts, build.ts: dist/edge (browser TS stripped to .js; hall.html is written as index.html and hall.html)
  test/                       # routing, the contest's object, assets, font (vitest in Node, no workerd)
Dockerfile                    # one container for apps/host (the fallback to apps/edge)
scripts/                      # build-site.sh (the pose model and its runtime), build-edge.sh, hook-test.sh, guard-privacy.sh
.kiro/
  specs/one-baton-kit/        # requirements.md, design.md, tasks.md
  specs/kit-callers/          # signed caller tokens of the kit
  specs/bone-classic/         # requirements.md (the hall is group 23, as amended by 24 and 25; groups 2, 8, 9, 11, 22 are superseded), design.md (H1 to H15), tasks.md (task 31)
  steering/   hooks/
```

- Test file names: properties are `*.pbt.test.ts`, examples are `*.test.ts`. In `fc.property` and `fc.asyncProperty` the arrow MUST have a block body (an `expect(...)` as an expression body returns a value that fast-check reads as false)
- `apps/*` may import `packages/kit`, but never the reverse
- `apps/edge` and `apps/host` may import the app they serve
- New browser code goes in `apps/bone-classic/src/{client,shared,copy}`. Pure decisions go in `shared/` (with a PBT); DOM and Web Audio go in `client/`
- Do not commit `dist/` (the built assets, the fetched pose model) or `node_modules/`
- Dead code kept on purpose, to be removed with its tests when someone has run the suite: the belt, pride and fuse functions of `shared/haunt.ts`, `shared/mischief.ts`, and `copy/en.ts` (the older page's words, apart from `en.alt`, which `alt.ts` reads)
