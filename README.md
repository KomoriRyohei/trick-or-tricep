# One Baton Kit

**Two CI jobs deploy at once. A lock is left behind and nobody can release it. A "limited to one" item is handed out twice.** All three are the same bug: one unique thing, passed along without a guarantee.

**Try it:** <https://one-baton-kit.one-baton-edge.workers.dev> · the ghost at `/`, the Deploy Baton board at [`/baton`](https://one-baton-kit.one-baton-edge.workers.dev/baton).

[![ci](https://github.com/KomoriRyohei/one-baton-kit/actions/workflows/ci.yml/badge.svg)](https://github.com/KomoriRyohei/one-baton-kit/actions/workflows/ci.yml)

One Baton Kit is a zero-dependency TypeScript starter for exactly that: **always exactly one holder, each handover exactly once**, under races, resends and crashes, **whether the callers are people or AI agents**. The guarantee is eight invariants checked by property-based tests, which you can run against your own storage.

```sh
corepack pnpm install
./scripts/demo-deploy-race.sh      # two callers, the same instant: one "received (fence 0)", one "queued (1)"
corepack pnpm -r test              # the kit's invariants, both samples, the on-call example and the hosts
```

### Why not ...

| Instead of the kit | What it gives you | What it leaves to you |
|---|---|---|
| GitHub Actions `concurrency:` | Runs of one workflow (or one group) do not overlap | It covers workflow runs only: no people, no agents, no hand-over to a named person, and no fence for a job to check right before the irreversible step |
| Environment protection rules | A deployment waits for an approval or a timer | It is approval, not exclusivity: two approved deployments can still overlap |
| A Redis or Terraform-style lock | Mutual exclusion, and it works | You write the expiry, the fencing number, the idempotency of a resend and the tests yourself |
| This kit | Those four are the kit (one holder, expiry, fence, resend-safe hand-over), with the property tests to run against your own store, and signed team tokens so a name can be a caller you have verified | Names are labels in the open playground, and signed team tokens elsewhere. There are no user accounts and no single sign-on, and tokens are bearer secrets with no revocation (rotate a secret or let a token expire). It is not on npm. The DynamoDB store has never run against DynamoDB |

The theme is **one unique thing that humans and AI agents contend for**. Two samples are built on the same, unchanged kit, as different from each other as we could make them. The first is the way in: people against people. The second is the real case: a person at a CLI, a CI job and a Kiro agent all want the same right to deploy, and exactly one gets it.

| | [The Faceless Ghost](apps/noppera) | [Deploy Baton](apps/deploy-baton) |
|---|---|---|
| The one thing | One ghost in the world, wearing a stranger's face | One right to deploy to production per target |
| Handover | `pick`: copy the face well enough and it is yours | `directed`: the holder names the next one |
| Who | Strangers, on a phone | A person at a CLI, a CI job, and an AI agent through MCP |

Since sample 2, **no existing kit file has changed**: the second sample, the two hosts and the lease needed nothing from the kit. The kit has grown since, by new files only, written by Kiro from a spec ([`.kiro/specs/kit-callers`](.kiro/specs/kit-callers)): the caller auth (`src/auth/`) and the Durable Object store (`src/store/durable-object.ts`, moved from `apps/edge`). You can check it, once the change is committed: `git diff --name-status f5b1502^ HEAD -- packages/kit/src packages/kit/test` lists only added files (`A`), and one modified line, `M packages/kit/src/index.ts`, where the new modules are exported. No existing kit test changed.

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

English or Japanese follows your browser (`?lang=en`, `?lang=ja`). Two players on one machine: `?me=a` and `?me=b` in two browser windows. Start without a camera: `?nocam`. The panel with the raw numbers, for tuning the threshold, shows only with `?debug`.

**One person, three minutes:** copy the first face and take the ghost, lend it your own face, then press **Fast-forward (demo)**. A separate demo ghost wears your face on a fast clock: three sample visitors fail three times each and are turned away, a fourth takes it, and your row appears under *Past holders*. Press **Go take it back**. The real ghost never receives a fake try.

**Faces are numbers.** A face is 57 numbers, measured from your own resting face. Tracking runs in the browser; the camera image is never shown, stored or sent, and the server refuses anything that is not exactly those 57 bytes. When the ghost changes hands, the previous face is erased in the same write. More in [`apps/noppera/README.md`](apps/noppera/README.md).

## Sample 2: Deploy Baton

A team has exactly one right to deploy to production per target. Only the holder may deploy: a person, a CI job, or an AI agent.

**Look, then try it against the public address.** Open [`/baton`](https://one-baton-kit.one-baton-edge.workers.dev/baton): a read-only board with the holder, the fence number, the time left on the hold (a line of ink that drains) and the queue, re-read every 10 seconds while the tab is in use. `deploy:web` is the real target and is free until someone takes it. [`/baton?token=demo:loop`](https://one-baton-kit.one-baton-edge.workers.dev/baton?token=demo:loop) ("watch a demo target") always moves while you watch: three simulated callers, `ana`, `ci:web` and `kiro-agent`, take, queue, pass and sometimes let a 20-second hold run out, using the real baton operations. Nobody can take or pass a `demo:*` target. The board has no take or pass button, because a name is a label and not an account. Then, from a clone:

```sh
export BATON_URL=https://one-baton-kit.one-baton-edge.workers.dev/baton
node apps/deploy-baton/bin/baton.ts take deploy:web --as you      # received (fence N), and the board shows you
```

The public `deploy:web` is shared by everyone who tries this, so the fence is whatever number it has reached, and you may be `queued (N)` instead. Release it when you are done (`pass deploy:web --as you`).

Or run your own server:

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

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs this action on a GitHub runner on every push (it passes), against a server started on the runner's own localhost: the first take must be received (fence 0), a second one must fail.

- **An AI agent is a caller like any other.** An MCP server (`bin/mcp.ts`: `baton_status`, `baton_take`, `baton_pass`, `baton_release`) is registered for Kiro in `.kiro/settings/mcp.json`, and a steering file tells the agent: take the baton before anything that deploys, stop if you are only queued, release it when done. The agent's name comes from the MCP process (with team tokens on, from the agent's signed token), not from a tool argument, so it cannot act as someone else.
- **A team can use it for real.** The server can require signed team tokens (`BATON_AUTH_SECRETS`): a person, a CI job and an agent each get a token made offline with `baton token issue`, and the name and the team come from the token, never from the request. Each team's batons are separate (`acme/deploy:web` and `zeta/deploy:web` are different Durable Objects), the board shows the team and each name's kind in words (a person, a CI job, an agent), and a token can be limited to targets by prefix. A request with no token still goes to the open playground, so the public demo needs no token. How to set it up on your own free Cloudflare account in ten minutes, and its limits: [`apps/deploy-baton/README.md`](apps/deploy-baton/README.md).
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

### A third use: who is on call

Exactly one person is on call, the hand-over goes to a named person, and when the named person never confirms, whoever claims next after 15 minutes takes over. This is [`apps/on-call-example/on-call.ts`](apps/on-call-example/on-call.ts), about twenty lines on the kit's public API, with its own test. It is an example of the kit, not a third sample app: no screen, no server, no host.

```ts
import { createOnCall } from "./on-call.ts";

const rota = createOnCall();                       // policy "directed", deliveryLease 15 minutes
await rota.start("ana");                           // ana is on call
await rota.handOver("ana", "ben", "handover-1");   // ben is on call now, not yet confirmed (a resend with the same key changes nothing)
await rota.takeOver("ben", "ack-1");               // { result: "received" }: ben confirmed
await rota.handOver("ben", "cho", "handover-2");   // cho never confirms ...
await rota.takeOver("dan", "claim-1");             // ... 15 minutes later this is "received" for dan; before that, "queued"
await rota.whoIsOnCall();                          // always exactly one name
```

Run it: `corepack pnpm --filter @one-baton/on-call-example test` (4 tests).

INV-7 is optional in use: `place` is an optional field, and the reason for the rule is that the kit never stores where a holder is more precisely than about 11 km, so it cannot become a tracker. Neither sample stores a place.

These are property-based tests (fast-check). Races are explored with fast-check's scheduler, which chooses the interleaving; crashes and lost responses are injected. The same contract runs against any store: `runStoreContract("my store", () => myStore())`.

A property test that never fails proves nothing, so the code was also **broken on purpose in 47 ways**, one at a time (drop the version condition, ignore a deadline, count a point on every miss, keep the old face after a handover …). Every break made a test fail; four did not at first, and each of those led to a new test. The list: [`docs/break-it.md`](docs/break-it.md).

## Kiro

Everything Kiro needs is in `.kiro/` at the repository root.

| | |
|---|---|
| `.kiro/specs/one-baton-kit/` | `requirements.md` (14 requirements in EARS form, INV-1…8), `design.md` (14 correctness properties, each with the requirements it validates), `tasks.md` |
| `.kiro/specs/noppera/` | The same three files for sample 1 |
| `.kiro/specs/deploy-baton/` | The same three files for sample 2 (requirements 1 to 23, correctness properties 1 to 16), written by Kiro's agent |
| `.kiro/specs/kit-callers/` | The same three files for the kit's caller auth and the Durable Object store: new kit files only, written by Kiro's agent from this spec (correctness properties C1 to C9) |
| `.kiro/specs/hosting/` | The same three files for the two hosts: the container (`apps/host`) and Cloudflare Workers + Durable Objects (`apps/edge`) |
| `.kiro/steering/` | Eight files. Always included: `product`, `tech`, `structure`, `privacy`, `invariants`, `deploy-baton`. Included when a file that matches is read: `voice` (`apps/noppera/src/copy/**`). Manual: `run-checks` (type `/run-checks`) |
| `.kiro/hooks/dev.json` | Nine hooks (below) |
| `.kiro/settings/mcp.json` | The Deploy Baton MCP server, so that Kiro's agent takes and releases the baton itself |

### How Kiro was used

**1. Which Kiro surfaces.** Only the Kiro IDE (1.4.121): agent chat in Autopilot mode, the Specs panel, hooks, steering and MCP. Not used: Kiro CLI, Kiro Web, custom agents, powers.

**2. Spec or chat.** Anything with an invariant went through a spec; wording, screens and small fixes went through chat.

- *A spec, end to end: the holder's lease.* Requirement 17 ("a dead holder must not block a target forever") in `deploy-baton/requirements.md`, then Correctness Property 11 in `design.md`, then `apps/deploy-baton/test/lease.pbt.test.ts`: fast-check tests that Kiro's agent wrote from the spec, then the code (`holdMs`, `isExpired`, the release of an expired hold). Saving each file ran its hooks, and the agent fixed the code from what the hooks reported.
- *A chat, no spec: a type error in the Worker.* `tsc -p tsconfig.worker.json` in `apps/edge` failed with `TS2591: Cannot find name 'node:crypto'` (the kit imports it; Workers provide it at run time through `nodejs_compat`). One chat message with the error text was enough: Kiro added a four-line type declaration under `apps/edge/types-worker` and changed nothing else.
- *What the spec bought.* Twice the tests showed that Kiro's first spec disagreed with how the kit really behaves (a refused request leaves no idempotency record; the kit checks "not the holder" before "pass to yourself"), and the spec was corrected, not the test. Property 10 (every kind of caller, one right) was flaky at first, and the requirement it validates (5.2: a refused request records nothing) showed that the test was wrong, not the code. The rule "only `bin/mcp.ts` imports the SDK" (Requirement 14.11, checked by `test/config.test.ts`) later stopped a stray file: a demo script written by hand for the video imported the SDK from `demo/`, the test failed on the next run, and the script was moved out of the repository.
- *The agent became a caller.* The owner set the theme, humans and AI agents contending for one thing, and Kiro extended its own spec: an MCP server, a fencing number, and the re-run key. It judged that the kit's hop version already is a fencing number (so the kit did not change), and found a hole on its own: a resent old `received` would have handed a stale caller the new holder's number, so the core answers `lost` instead.
- *A spec that reached into the kit, by adding files.* "A real team needs to know who is calling" became `.kiro/specs/kit-callers` (a separate spec, so that INV-1 to INV-8 were not edited) and then Deploy Baton's Requirements 19 to 23. Kiro's agent wrote the signed-token module and moved the Durable Object store into the kit as new files, and wrote Properties C1 to C9 and 14 to 16 (teams never meet; the stored name is the token's name; the open playground behaves as before). The agent could not run anything in that session, so the tests of this change were written but not run by it: the owner runs them. Writing Property 15 turned up a mistake in the first draft of the requirement: a named pass can name anyone, so "every stored name is a token's name" was wrong, and the requirement was corrected before the test was.
- *Checked from outside.* The type check and the break-it run were done from a terminal. Six of seven breaks were caught; the seventh (a derived key that ignored the caller's name) was sent back to Kiro, which added the missing property.

**3. Hooks.** Nine hooks in `.kiro/hooks/dev.json`, of two kinds (table below).

- *Command hooks* run a package's tests when the agent saves a file in it (`scripts/hook-test.sh`), run the privacy guard on app code, and, after a spec task finishes, run every test with 2,000 runs per property.
- *Agent hooks* give the agent a prompt: check the wording against `voice.md` when the copy is saved, and, when a spec file is saved, list each correctness property that has no test.
- Honest limit: Kiro hands a hook's stdout to the agent only when the hook exits 0. A failing hook's text reaches the agent only through stderr, so `hook-test.sh` prints the failing property, its shrunk counterexample and the last lines of the run to stderr, so the agent sees a short excerpt, not the whole log. Kiro's file hooks fire when the agent saves a file, not when you save by hand.
- What it did, for example: an agent edit of `apps/noppera/src/game/rule.ts` ran `noppera-tests-on-save` and `privacy-guard-on-save`, and nothing else. An agent edit that removed the `rev` condition from the memory store ran `kit-invariants-on-save`, which failed.

**4. Steering and MCP.** Six steering files are always included (`product`, `tech`, `structure`, `privacy`, `invariants`, `deploy-baton`), `voice` is included when the app's wording is read, and `run-checks` is manual. `.kiro/settings/mcp.json` registers the Deploy Baton MCP server under the name `kiro-agent`; only `baton_status` is auto-approved. Under `deploy-baton.md` Kiro's own agent takes the deploy baton through that server, before anything that deploys: in the three-way race above it called `baton_take` at the same instant as a CLI and a CI job, won, and released the baton to the next in line when told the deploy was done. One file was written by hand: Kiro's own permission rules stop its agent from writing under `.kiro/settings`, so `mcp.json` was created from the text in the spec.

**5. Property-based tests.** The specs name the properties and fast-check runs them, so they were Kiro's main way of finding out that something was wrong.

- *What they caught.* The four breaks in [`docs/break-it.md`](docs/break-it.md) that no test caught at first (the store's idempotency condition, a duplicate request racing itself in the kit, the ghost keeping only the old target after a take, and a derived key that ignored the caller's name) each ended in a new test; for the duplicate request, that property found a real bug in the kit, which was fixed. The flaky Property 10 was a wrong test, not wrong code, and Requirement 5.2 showed it.
- *Spec work against chat.* In a spec the agent had to write down what "right" meant first, so a wrong test showed up as a requirement that disagreed with it, while a fix made in chat left no such record (we did not time the two).

**What was not written in Kiro.** The kit core (`decide`, the memory and DynamoDB stores, the contract) and the first sample (the ghost) were written on December 3 with a terminal coding agent, from Kiro-format specs kept in `.kiro/specs`. Kiro then checked them (see the screenshots below), and its hooks now guard every change to them. Everything from sample 2 on was specified and written by Kiro's agent: Deploy Baton, the MCP server, the fencing number, the lease, both hosts (`apps/host`, `apps/edge`), the ghost's sound and ink redesign, and, in the kit, the caller auth and the Durable Object store (new files, from the `kit-callers` spec). So the kit is now partly Kiro's: the core was not written in Kiro, and these two parts were. By hand since then: a few one-line fixes (a comment, a test's arrow body, a wait in the e2e script) and the scripts under `infra/aws` and `docs/tapes`.

| | |
|---|---|
| ![Kiro lists the specs, the hooks and the steering files](docs/kiro/01-specs-hooks-steering.png) | ![An agent save runs two hooks; five steering files were included](docs/kiro/02-agent-save-runs-two-hooks.png) |
| Specs, hooks and steering, as Kiro lists them | One agent save: two hooks run. The screenshot is from before `deploy-baton.md` was added, so it shows five steering files; six are always included now |
| ![Kiro wrote the deploy-baton spec](docs/kiro/04-kiro-wrote-deploy-baton-spec.png) | ![The deploy-baton task list in Kiro](docs/kiro/05-deploy-baton-tasks-in-kiro.png) |
| Kiro's notes after writing the Deploy Baton spec | The Deploy Baton task list |
| ![A broken invariant runs the kit hook](docs/kiro/03-broken-invariant-runs-kit-hook.png) | |
| An experiment: the agent is asked to delete the `rev` condition in the memory store's `commit`, and the save triggers one hook (the screenshot shows "1 hook triggered", not its result) | |

### Hooks

| Hook | When | What it does |
|---|---|---|
| `kit-invariants-on-save` | The agent saves kit code or tests | Runs the kit's property tests |
| `noppera-tests-on-save` | The agent saves sample 1 or its tests | Runs its tests |
| `deploy-baton-tests-on-save` | The agent saves sample 2 or its tests | Runs its tests |
| `host-tests-on-save` | The agent saves a file under `apps/host` | Runs the host tests (both samples through one server) |
| `edge-tests-on-save` | The agent saves a file under `apps/edge` | Runs the edge tests (store contract, routing, alarm hand-over) |
| `privacy-guard-on-save` | The agent saves app code | Fails if an image could be kept or sent |
| `voice-check-on-copy-save` | The agent saves the wording | Asks the agent to check it against the voice rules, and that English and Japanese have the same keys |
| `spec-coverage-on-requirements-save` | The agent saves a spec file | Asks the agent to find properties without a test |
| `deep-tests-after-task` | A spec task finishes | Runs every test with 2,000 runs per property |

When tests fail, the hook hands the agent the failing property and its shrunk counterexample (`scripts/hook-test.sh`).

**Spec to test.** Each acceptance criterion is numbered; each correctness property lists the criteria it validates; each property is one fast-check test with the same wording in its name. For example: `requirements.md` 4.2 → `design.md` Property 5 → `packages/kit/src/contract/index.ts`, "INV-1 INV-6: operations racing each other end as if they had run one at a time in some order".

### Open it in Kiro and check

1. Open this folder in Kiro. The **Specs** panel shows the five specs; the **Agent Hooks** panel shows the nine hooks.
2. Type `/run-checks` in the chat. The agent runs the tests, the deeper run, the privacy guard and the type checks, then walks through the correctness properties and reports any without a test.
3. Ask the agent to break a promise: *"In `packages/kit/src/store/memory.ts`, remove the condition on `rev` in `commit`."* When it saves, `kit-invariants-on-save` fails with a counterexample. Undo the change.

Kiro's file hooks fire when the agent saves a file, not when you save by hand.

## Repository

```
packages/kit/        the kit: decide (pure), stores (memory, DynamoDB, fault injection), the store contract
apps/noppera/        sample 1: face numbers, score, sliders, the rule, a local server, the screens, e2e (the e2e takes the real ghost, so it runs only against localhost unless `--allow-remote` is given)
apps/deploy-baton/   sample 2: the core on the kit, a local server, the CLI, an MCP server, a GitHub Actions action, the read-only board, the demo loop, demos
apps/on-call-example/ an example of the kit (who is on call), not a third sample app
apps/edge/           the public demo: both samples on Cloudflare Workers + Durable Objects (one object per baton, alarms for the end of a hold)
apps/host/           one Node process that serves both samples (ghost at /, Deploy Baton at /baton)
.kiro/               specs, steering, hooks
.github/workflows/   ci.yml: tests, type checks, and the action run once on a runner
docs/                break-it.md (the 47 breaks), kiro/ (screenshots), tapes/ (vhs scripts that record the terminal demos)
Dockerfile           one container for apps/host (a fallback to apps/edge, never deployed)
scripts/             build-site.sh, build-edge.sh, demo-deploy-race.sh, demo-three-way.sh, demo-lease-expiry.sh, hook-test.sh, guard-privacy.sh
infra/aws/           a fallback container deploy script (Amazon ECS Express Mode), never run
```

## Status

**Has run:** the kit with its property tests, and both samples end to end on localhost. 317 tests pass (host 9, kit 31, on-call-example 4, noppera 70, deploy-baton 150, edge 53), the type checks and the privacy guard are clean, and CI passes on a GitHub runner. The demo loop (`/baton?token=demo:loop`), the board's `board=1` answer, the 10-second board, the favicons, the ghost's phone layout and `apps/on-call-example` are all part of that run, and the deployed Worker answers the smoke check; the demo target was watched moving (fence rising, a queue, an expiry) with no console error and no 404. On the public Worker (Cloudflare Workers and Durable Objects, `apps/edge`, [why Durable Objects](docs/why-durable-objects.md)): both samples, the baton's two-callers race, the smoke test with the alarm part skipped (`SMOKE_SKIP_ALARM=1`), and the ghost's end-to-end run. The alarm hand-over was checked on `wrangler dev` with a short hold. Note that the ghost's run (`apps/noppera/e2e/solo.mjs`) takes the real ghost on the server it is pointed at, so it refuses any base that is not localhost / 127.0.0.1 unless you add `--allow-remote`. The container (`apps/host`) was built and run locally:

```sh
docker build -t one-baton . && docker run --rm -p 8080:8080 one-baton
BATON_URL=http://127.0.0.1:8080/baton node apps/deploy-baton/bin/baton.ts take deploy:web --as you
```

**Not yet:**

- A real phone. The ghost's first screen and the board were checked in Chrome's device emulation at 390x844 and 1440x900, not on a phone.
- The alarm hand-over on the deployed Worker with its real 10-minute hold, and how the free plan's daily limits hold up under real visitors.
- The DynamoDB store: it is written, and it has not run against DynamoDB.
- Real faces. The thresholds (60, 70 with sliders, a minimum strength of 1.5) were set with a still picture as the camera, and will be set again from real tries.
- The container has never been deployed, and `infra/aws` has never been run. The public demo does not use them.
- **Team tokens have been written and tested only in Node, and the tests of that change have not been run yet.** They have not run on a real Worker (`createHmac` and `timingSafeEqual` through `nodejs_compat`), in a browser (the board's token field), through Kiro's MCP panel with a token, or in CI on GitHub (the new steps in `ci.yml`). Counts above are from before this change.
- Names are labels in the open playground: anyone who can reach a server can use any name there. With team tokens on, a request that carries a token takes its name from the token; there are still no user accounts and no single sign-on, tokens are bearer secrets, and one token cannot be revoked (let it expire, or rotate the secret). A request with no token goes to the playground even if the secret that should have been sent is missing. With the memory store, fencing numbers restart at 0 when the server restarts.

## License

MIT. See [`LICENSE`](LICENSE).

---

日本語の要約：世界に1つしかないものを、増やさず・なくさずに人や AI エージェントのあいだで渡すためのキットです。同時アクセス・再送・クラッシュがあっても「持ち主は常に1人」「受け渡しはちょうど1回」を守り、それをプロパティベースのテストで確かめています。見本は2つ：世界に1体の「のっぺらぼう」を変顔の真似で奪い合うゲームと、チームに1本の「本番デプロイ権」を、人（CLI）・CI・Kiro のエージェント（MCP）が取り合う Deploy Baton です。顔は57個の数字だけで扱い、映像は表示も保存も送信もしません。Cloudflare Workers と Durable Objects で公開しており（https://one-baton-kit.one-baton-edge.workers.dev 、のっぺらぼうは `/`、Deploy Baton の閲覧専用ボードは `/baton`）、手元でも動かせます。
