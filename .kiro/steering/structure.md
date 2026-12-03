---
inclusion: always
---
# Structure

```
packages/kit/                 # @one-baton/kit
  src/core/                   # types.ts, decide.ts (pure functions), place.ts (place rounding and distance)
  src/store/                  # types.ts (BatonStore), memory.ts, dynamodb.ts, faulty.ts (fault injection for tests)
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
  test/                       # *.pbt.test.ts (properties), copy.test.ts (wording)
  e2e/                        # end-to-end checks in headless Chrome
apps/deploy-baton/            # @one-baton/deploy-baton (sample 2)
  src/                        # baton.ts (status, take, pass on the kit), cli.ts (the CLI and the key derivation), names.ts
  bin/baton.ts  server.ts     # the CLI entry, and the local server (state in memory)
  action/action.yml           # GitHub Actions composite action: fail the job unless it holds the token
  demo/race.ts                # two terminals take at the same instant
  test/                       # *.pbt.test.ts (properties), *.test.ts (examples)
infra/site/                   # Terraform (S3 + CloudFront. Not applied)
scripts/                      # build-site.sh, deploy-site.sh, guard-privacy.sh
prototype/                    # prototype (a single HTML file). Not production code
archive/                      # abandoned ideas and old plans
.kiro/
  specs/one-baton-kit/        # requirements.md, design.md, tasks.md
  specs/noppera/              # requirements.md, design.md, tasks.md
  specs/deploy-baton/         # requirements.md, design.md, tasks.md
  steering/   hooks/
```

- Test file names: properties are `*.pbt.test.ts`, examples are `*.test.ts`
- `apps/*` may import `packages/kit`, but never the reverse
- Do not commit `dist/` (the fetched model, the score log) or `node_modules/`
