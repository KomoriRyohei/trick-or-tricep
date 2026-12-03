# One Baton Kit

**Try it:** <https://one-baton-kit.one-baton-edge.workers.dev> · the ghost at `/`, Deploy Baton at [`/baton`](https://one-baton-kit.one-baton-edge.workers.dev/baton) (`BATON_URL=https://one-baton-kit.one-baton-edge.workers.dev/baton node apps/deploy-baton/bin/baton.ts take deploy:web --as you`). Runs on Cloudflare Workers and Durable Objects, one object per baton.

**Two CI jobs deploy at once. A lock is left behind and nobody can release it. A "limited to one" item is handed out twice.** All three are the same bug: one unique thing, passed along without a guarantee.

One Baton Kit is a zero-dependency TypeScript starter for exactly that: **always exactly one holder, each handover exactly once**, under races, resends and crashes, **whether the callers are people or AI agents**. The guarantee is eight invariants checked by property-based tests, which you can run against your own storage.

```sh
corepack pnpm install
./scripts/demo-deploy-race.sh      # two callers, the same instant: one "received (fence 0)", one "queued (1)"
corepack pnpm -r test              # the invariants, and both samples
```

The theme is **one unique thing that humans and AI agents contend for**. Two samples are built on the same, unchanged kit, as different from each other as we could make them. The first is the way in: people against people. The second is the real case: a person at a CLI, a CI job and a Kiro agent all want the same right to deploy, and exactly one gets it.

| | [The Faceless Ghost](apps/noppera) | [Deploy Baton](apps/deploy-baton) |
|---|---|---|
| The one thing | One ghost in the world, wearing a stranger's face | One right to deploy to production per target |
| Handover | `pick`: copy the face well enough and it is yours | `directed`: the holder names the next one |
| Who | Strangers, on a phone | A person at a CLI, a CI job, and an AI agent through MCP |

`git log --oneline -- packages/kit` shows no commit for the second sample: not one line of the kit changed for it.

Kiroween 2026, category **Skeleton Crew**. Requires Node.js 24 or later (it runs the TypeScript sources directly) and pnpm through corepack.

## Sample 1: The Faceless Ghost

There is one ghost in the world, and it has no face of its own (a *noppera-bo*, from Japanese folklore). It wears the funny face of the last person who caught it.

- Copy the face it wears. Score 60 or more out of 100 and the ghost is yours.
- Lend it your own funny face and send it on.
- Everyone who tries three times and never makes it is **turned away**. That is a point for you.
- When someone copies you, the ghost leaves, and your row stays in the table of past holders.

No camera? Seven sliders make a face by hand (and need 70 points).

```sh
./scripts/build-site.sh                           # once: fetches the face model and the MediaPipe wasm into dist/site
corepack pnpm --filter @one-baton/noppera dev     # http://localhost:5173/
```

English or Japanese follows your browser (`?lang=en`, `?lang=ja`). Two players on one machine: `?me=a` and `?me=b` in two windows. Start without a camera: `?nocam`.

**One person, three minutes:** copy the first face and take the ghost, lend it your own face, then press **Fast-forward (demo)**. A separate demo ghost wears your face on a fast clock: three sample visitors fail three times each and are turned away, a fourth takes it, and your row appears under *Past holders*. Press **Go take it back**. The real ghost never receives a fake try.

**Faces are numbers.** A face is 57 numbers, measured from your own resting face. Tracking runs in the browser; the camera image is never shown, stored or sent, and the server refuses anything that is not exactly those 57 bytes. When the ghost changes hands, the previous face is erased in the same write. More in [`apps/noppera/README.md`](apps/noppera/README.md).

## Sample 2: Deploy Baton

A team has exactly one right to deploy to production per target. Only the holder may deploy: a person, a CI job, or an AI agent.

```sh
corepack pnpm --filter @one-baton/deploy-baton dev      # the server, http://127.0.0.1:5180

cd apps/deploy-baton
node bin/baton.ts take deploy:web --as ana              # received (fence 0)   exit 0
node bin/baton.ts take deploy:web --as ben              # queued (1)           exit 1: do not deploy
node bin/baton.ts pass deploy:web @ben --as ana         # passed to ben
node bin/baton.ts take deploy:web --as ben              # received (fence 1)
node bin/baton.ts check deploy:web --fence 0 --as ana   # stale: held by ben, fence 1   exit 1
node bin/baton.ts pass deploy:web --as ben              # no name: to the head of the queue, or released
```

In GitHub Actions, one step keeps a job from deploying unless it holds the baton:

```yaml
- uses: ./apps/deploy-baton/action
  with: { token: "deploy:web", as: "ci:web", url: "${{ vars.BATON_URL }}" }
```

- **An AI agent is a caller like any other.** An MCP server (`bin/mcp.ts`: `baton_status`, `baton_take`, `baton_pass`, `baton_release`) is registered for Kiro in `.kiro/settings/mcp.json`, and a steering file tells the agent: take the baton before anything that deploys, stop if you are only queued, release it when done. The agent's name comes from the MCP process, not from a tool argument, so it cannot act as someone else.
- **Fencing.** Every take returns a number that only goes up when the right changes hands. `baton check --fence N`, the action's `fence` output and a small guard for the deploy target (`src/fence.ts`) refuse an older number, so a holder who lost the baton cannot act late.
- A holder who disappears does not block the team: when the hold time runs out (10 minutes by default, `BATON_HOLD_MS`), the right moves to the head of the queue, and the old fence number is stale. Below, an agent takes it and crashes; six seconds later the CI job has it (`./scripts/demo-lease-expiry.sh 6`):

  ![An agent takes the right to deploy and crashes; after the hold time the CI job receives fence 1 and the agent's fence 0 is stale](docs/demo-lease-expiry.gif)
- A hand-over nobody confirms can be taken after 10 minutes.
- Re-running a CI job does not take or queue twice: the idempotency key is derived from the run and its attempt.
- Three callers at the same instant, a person, a CI job and a Kiro agent: exactly one gets it. `./scripts/demo-three-way.sh` sets it up.

![A Kiro agent, a person at the CLI and a CI job ask at the same instant; the agent received the baton](docs/kiro/06-three-way-race-kiro-agent-wins.png)

*The same instant, three callers. Here the Kiro agent got it (`received (fence 0)`); the CI job and the person were queued. When the agent was told the deploy was done, it released the baton, and the CI job received it with fence 1.*

More in [`apps/deploy-baton/README.md`](apps/deploy-baton/README.md).

## The kit

`packages/kit` (`@one-baton/kit`). A decision is a pure function; a write is one conditional transaction.

```ts
import { createBatonKit, memoryStore } from "@one-baton/kit";

const kit = createBatonKit({ store: memoryStore(), config: { policy: "queue" } });

await kit.createToken({ tokenId: "on-call", firstHolder: "ana", payload: null });
await kit.claim("on-call", { participant: "ben", idempotencyKey: crypto.randomUUID() }); // { result: "queued", position: 1 }
await kit.pass("on-call", { from: "ana", idempotencyKey: crypto.randomUUID() });         // { result: "handed", hop }
await kit.claim("on-call", { participant: "ben", idempotencyKey: crypto.randomUUID() }); // ben confirms: { result: "received" }
```

Resend any request with the same `idempotencyKey` and you get the first answer back. With `policy: "pick"`, a rule you write decides whether the token changes hands, and whatever else it writes (a counter, a score, a notice) commits with the handover or not at all. The API, the rule, and how to plug in your own storage: [`packages/kit/README.md`](packages/kit/README.md).

| | Invariant |
|---|---|
| INV-1 | At any moment there is exactly one holder. Never none, never two. |
| INV-2 | Hops recorded = operations that changed the holder. A resend adds none. |
| INV-3 | Hop versions run 0, 1, 2 … with no gap, and each hop starts where the last one ended. |
| INV-4 | An operation that did not commit leaves nothing behind. |
| INV-5 | Nobody is queued twice, and the holder is not in the queue. |
| INV-6 | Operations racing each other end as if they had run one at a time, in some order. |
| INV-7 | A stored place has only country, city, lat, lon, rounded to one decimal. |
| INV-8 | A `pick` changes hands only when the rule says so; a stale or refused pick writes nothing; app writes commit with it. |

These are property-based tests (fast-check). Races are explored with fast-check's scheduler, which chooses the interleaving; crashes and lost responses are injected. The same contract runs against any store: `runStoreContract("my store", () => myStore())`.

A property test that never fails proves nothing, so the code was also **broken on purpose in 47 ways**, one at a time (drop the version condition, ignore a deadline, count a point on every miss, keep the old face after a handover …). Every break made a test fail; four did not at first, and each of those led to a new test. The list: [`docs/break-it.md`](docs/break-it.md).

## Kiro

Everything Kiro needs is in `.kiro/` at the repository root.

| | |
|---|---|
| `.kiro/specs/one-baton-kit/` | `requirements.md` (14 requirements in EARS form, INV-1…8), `design.md` (14 correctness properties, each with the requirements it validates), `tasks.md` |
| `.kiro/specs/noppera/` | The same three files for sample 1 |
| `.kiro/specs/deploy-baton/` | The same three files for sample 2, written by Kiro's agent |
| `.kiro/steering/` | `product`, `tech`, `structure`, `privacy`, `invariants`, `deploy-baton` (always included); `voice` (included for the app's wording); `run-checks` (manual: type `/run-checks`) |
| `.kiro/hooks/dev.json` | Seven hooks |
| `.kiro/settings/mcp.json` | The Deploy Baton MCP server, so that Kiro's agent takes and releases the baton itself |

### How Kiro was used

**Deploy Baton was built in Kiro end to end** (Kiro IDE 1.4.121, December 3, 2026): the spec, every task, and every test run, which was triggered by a hook and never by a shell command.

1. **Spec.** Kiro's agent was given a one-page brief and wrote `requirements.md`, `design.md` and `tasks.md`, with the steering files included. While reading the kit it found four behaviours that shaped the design (for example: creating a token records no idempotency key, so a resent first take needs its own check) and left one decision open for the owner as a task.
2. **Hooks while writing the spec.** Saving the spec fired `spec-coverage-on-requirements-save`; the agent listed which correctness properties had no test yet and scheduled them as tasks.
3. **Implementation, task by task.** Core and property tests, then the server, the CLI, the GitHub Actions action and the demo. Every save fired `deploy-baton-tests-on-save`, and the agent fixed the code from what the hook reported.
4. **What went wrong.** Twice the tests showed that Kiro's spec disagreed with how the kit really behaves (a refused request leaves no idempotency record; the kit checks "not the holder" before "pass to yourself"). The spec was corrected, not the test.
5. **The agent became a caller.** The owner set the theme, humans and AI agents contending for one thing, and Kiro extended its own spec: an MCP server, a fencing number, and the re-run key. It judged that the kit's hop version already is a fencing number (so the kit did not change), and found a hole on its own: a resent old `received` would have handed a stale caller the new holder's number, so the core answers `lost` instead. Then, in a new chat, Kiro's agent followed the steering file: it called `baton_take` through MCP at the same instant as a CLI and a CI job, won, and released the baton to the next in line when told the deploy was done.
6. **Checked from outside.** The type check and the break-it run were done from a terminal. Six of seven breaks were caught; the seventh (a derived key that ignored the caller's name) was sent back to Kiro, which added the missing property. A reviewer then asked for a way to let go of the baton without naming anyone; that went back through the spec too. One file was written by hand: Kiro's own permission rules stop its agent from writing under `.kiro/settings`, so `mcp.json` was created from the text in the spec.

**The kit and the first sample** were implemented against the specs in `.kiro/specs` with a terminal coding agent. Kiro then verified them, and its hooks now guard every change to them:

- An agent edit of `apps/noppera/src/game/rule.ts` ran `noppera-tests-on-save` and `privacy-guard-on-save`, and nothing else.
- An agent edit that removed the `rev` condition from the memory store ran `kit-invariants-on-save`, which failed.
- The five always-on steering files were included in the chat.

**Spec or chat.** Anything with an invariant went through a spec: the kit, the rule for one try at the ghost, the deploy core. Wording and screens were iterated in chat, with `voice.md` as steering.

| | |
|---|---|
| ![Kiro lists the specs, the hooks and the steering files](docs/kiro/01-specs-hooks-steering.png) | ![An agent save runs two hooks; five steering files were included](docs/kiro/02-agent-save-runs-two-hooks.png) |
| Specs, hooks and steering, as Kiro lists them | One agent save: two hooks run, five steering files included |
| ![Kiro wrote the deploy-baton spec](docs/kiro/04-kiro-wrote-deploy-baton-spec.png) | ![The deploy-baton task list in Kiro](docs/kiro/05-deploy-baton-tasks-in-kiro.png) |
| Kiro's notes after writing the Deploy Baton spec | The Deploy Baton task list |

### Hooks

| Hook | When | What it does |
|---|---|---|
| `kit-invariants-on-save` | The agent saves kit code or tests | Runs the kit's property tests |
| `noppera-tests-on-save` | The agent saves sample 1 or its tests | Runs its tests |
| `deploy-baton-tests-on-save` | The agent saves sample 2 or its tests | Runs its tests |
| `privacy-guard-on-save` | The agent saves app code | Fails if an image could be kept or sent |
| `voice-check-on-copy-save` | The agent saves the wording | Asks the agent to check it against the voice rules, and that English and Japanese have the same keys |
| `spec-coverage-on-requirements-save` | The agent saves a spec file | Asks the agent to find properties without a test |
| `deep-tests-after-task` | A spec task finishes | Runs every test with 2,000 runs per property |

When tests fail, the hook hands the agent the failing property and its shrunk counterexample (`scripts/hook-test.sh`).

**Spec to test.** Each acceptance criterion is numbered; each correctness property lists the criteria it validates; each property is one fast-check test with the same wording in its name. For example: `requirements.md` 4.2 → `design.md` Property 5 → `packages/kit/src/contract/index.ts`, "INV-1 INV-6: operations racing each other end as if they had run one at a time in some order".

### Open it in Kiro and check

1. Open this folder in Kiro. The **Specs** panel shows the three specs; the **Agent Hooks** panel shows the seven hooks.
2. Type `/run-checks` in the chat. The agent runs the tests, the deeper run, the privacy guard and the type checks, then walks through the correctness properties and reports any without a test.
3. Ask the agent to break a promise: *"In `packages/kit/src/store/memory.ts`, remove the condition on `rev` in `commit`."* When it saves, `kit-invariants-on-save` fails with a counterexample. Undo the change.

Kiro's file hooks fire when the agent saves a file, not when you save by hand.

## Repository

```
packages/kit/        the kit: decide (pure), stores (memory, DynamoDB, fault injection), the store contract
apps/noppera/        sample 1: face numbers, score, sliders, the rule, a local server, the screens, e2e (the e2e takes the real ghost, so it runs only against localhost unless `--allow-remote` is given)
apps/deploy-baton/   sample 2: the core on the kit, a local server, the CLI, an MCP server, a GitHub Actions action, demos
.kiro/               specs, steering, hooks
docs/                break-it.md (the 47 breaks), kiro/ (screenshots), tapes/ (vhs scripts that record the terminal demos)
apps/edge/           both samples on Cloudflare Workers + Durable Objects (one object per baton, alarms for the end of a hold)
apps/host/           one process that serves both samples (ghost at /, Deploy Baton at /baton)
Dockerfile           one container for apps/host (the fallback to apps/edge)
scripts/             build-site.sh, demo-deploy-race.sh, demo-three-way.sh, hook-test.sh, guard-privacy.sh
infra/aws/           deploy script for the public demo (Amazon ECS Express Mode)
```

## Status

Works today: the kit with its property tests, and both samples end to end, on localhost and on the public address above (Cloudflare Workers and Durable Objects, `apps/edge`, [why Durable Objects](docs/why-durable-objects.md)). The ghost's end-to-end run and the baton's two-callers race passed against the public address. Note that the ghost's run (`apps/noppera/e2e/solo.mjs`) takes the real ghost on the server it is pointed at, so it now refuses any base that is not localhost / 127.0.0.1 unless you add `--allow-remote`.

Both samples also run as one container (the ghost at `/`, Deploy Baton at `/baton`), checked locally:

```sh
docker build -t one-baton . && docker run --rm -p 8080:8080 one-baton
BATON_URL=http://127.0.0.1:8080/baton node apps/deploy-baton/bin/baton.ts take prod/web --as you
```

Not done yet:

- The alarm hand-over on the deployed Worker (the hold there is 10 minutes; it was checked on `wrangler dev` with a short hold), and how the free plan's daily limits hold up under real visitors.
- Hosting in a container. The container has not been deployed yet; the script for it is in [`infra/aws`](infra/aws) (one instance, because both samples keep state in memory). The DynamoDB store is written but has not run against DynamoDB, and the GitHub Actions action has not run on a GitHub runner.
- Real faces. The thresholds (60, 70 with sliders, a minimum strength of 1.5) were set with a still picture as the camera, and will be set again from real tries.
- Names are labels, not accounts: anyone who can reach a server can use any name. With the memory store, fencing numbers restart at 0 when the server restarts.

## License

MIT. See [`LICENSE`](LICENSE).

---

日本語の要約：世界に1つしかないものを、増やさず・なくさずに人や AI エージェントのあいだで渡すためのキットです。同時アクセス・再送・クラッシュがあっても「持ち主は常に1人」「受け渡しはちょうど1回」を守り、それをプロパティベースのテストで確かめています。見本は2つ：世界に1体の「のっぺらぼう」を変顔の真似で奪い合うゲームと、チームに1本の「本番デプロイ権」を、人（CLI）・CI・Kiro のエージェント（MCP）が取り合う Deploy Baton です。顔は57個の数字だけで扱い、映像は表示も保存も送信もしません。いま動くのは localhost のデモです。
