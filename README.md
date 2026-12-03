# One Baton Kit

A starter kit for handing **one unique thing** from person to person on the web, without ever duplicating it or losing it.

The kit keeps two promises, under concurrent requests, resent requests and crashes:

- **There is always exactly one holder.**
- **Each handover happens exactly once.**

It comes with one sample built on it: **The Faceless Ghost**, a face-copying game where one ghost in the world is passed between strangers.

> 日本語の要約：世界に1つしかないものを、増やさず・なくさずに人から人へ渡すためのキットです。同時アクセス・再送・クラッシュがあっても「持ち主は常に1人」「受け渡しはちょうど1回」を守り、それをプロパティベースのテストで確かめています。見本として、世界に1体の「のっぺらぼう」を変顔の真似で奪い合うゲームが入っています。顔は57個の数字だけで扱い、映像は表示も保存も送信もしません。いま動くのは localhost のデモです。

## The sample: The Faceless Ghost

There is one ghost in the world, and it has no face of its own (a *noppera-bo*, from Japanese folklore). It wears the funny face of the last person who caught it.

- Copy the face it wears. Score 60 or more out of 100 and the ghost is yours.
- Lend it your own funny face and send it on.
- Everyone who tries three times and never makes it is **turned away**. That is a point for you.
- When someone copies you, the ghost leaves, and your row stays in the table of past holders.

No camera? Seven sliders make a face by hand (and need 70 points).

### Run it

Requirements: Node.js 24 or later (it runs the TypeScript sources directly), and Google Chrome for the end-to-end check.

```sh
./scripts/build-site.sh                           # once: fetches the face model and the MediaPipe wasm into dist/site
corepack pnpm install
corepack pnpm --filter @one-baton/noppera dev     # http://localhost:5173/
```

- English or Japanese follows your browser. Force one with `?lang=en` or `?lang=ja`.
- Two players on one machine: open `http://localhost:5173/?me=a` and `http://localhost:5173/?me=b` in two windows.
- Start without a camera: `?nocam`.

### One person, three minutes

1. Copy the first face (it can be made exactly with the sliders) and take the ghost.
2. Lend it your own face.
3. Press **Fast-forward (demo)**. A separate demo ghost wears your face on a fast clock: three sample visitors fail three times each and are turned away, a fourth takes it, and your row appears under *Past holders*.
4. Press **Go take it back**.

The demo runs in its own token (`demo-…`). The real ghost never receives a fake try or a fake holder.

## The kit

`packages/kit` (`@one-baton/kit`) has no runtime dependencies. A decision is a pure function; a write is one conditional transaction.

```ts
import { createBatonKit, memoryStore } from "@one-baton/kit";

const kit = createBatonKit({ store: memoryStore(), config: { policy: "queue" } });

await kit.createToken({ tokenId: "on-call", firstHolder: "ana", payload: null });
await kit.claim("on-call", { participant: "ben", idempotencyKey: crypto.randomUUID() }); // { result: "queued", position: 1 }
await kit.pass("on-call", { from: "ana", idempotencyKey: crypto.randomUUID() });         // { result: "handed", hop }
await kit.claim("on-call", { participant: "ben", idempotencyKey: crypto.randomUUID() }); // ben confirms: { result: "received" }
```

Three ways to hand over (`policy`):

| Policy | Who gets it |
|---|---|
| `queue` | The head of the queue. |
| `directed` | The participant the holder names. |
| `pick` | Whoever tries, if your rule says so. The rule is a pure function, and what it writes commits with the handover or not at all. |

Resend any request with the same `idempotencyKey` and you get the first answer back. Nothing is counted twice.

### How the sample uses it

The ghost is one token with `policy: "pick"`. The face it wears is the token's payload. The rule for one try is a pure function (`apps/noppera/src/game/rule.ts`) that the kit calls inside its decision:

```ts
// Scored on the server against the stored face. Returns what to write; the kit commits all of it in one transaction.
pick(payload, _index, ctx) {
  const score = matchScore(target, input.pose);
  if (score >= limit) {
    return {
      handover: true,                       // the ghost changes hands: exactly one new hop
      payload: { ...next, target: null },   // the old face is gone in the same write
      drawn: { score, passed: true },
      appWrites: [closeReign, openReign, noticeToOldHolder],
    };
  }
  return {
    handover: false,                        // nothing about the ghost changes
    payload,
    drawn: { score, passed: false },
    appWrites: [tries + 1, ...(thirdMiss ? [turnedAway + 1, notice] : [])],
  };
}
```

Because the try count, the holder's score and the handover are one write, a crash or a resend cannot count a try twice, and two people who both make it at the same moment cannot both take the ghost. Both are checked by property tests.

### What is guaranteed, and how it is checked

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

These are property-based tests (fast-check) in `packages/kit/src/contract/index.ts`. Races are explored with fast-check's scheduler, which chooses the interleaving; crashes and lost responses are injected with `faultyStore`.

The same contract runs against any store:

```ts
import { runStoreContract } from "@one-baton/kit/contract";
runStoreContract("my store", () => myStore());
```

```sh
corepack pnpm -r test                    # everything, 200 runs per property
PBT_RUNS=2000 corepack pnpm -r test      # deeper
```

The tests were also checked the other way round: the implementation was broken on purpose in 28 ways (drop the version condition, ignore a deadline, count a point on every miss, keep the old face after a handover …) and every one of them made a property test fail.

## Face data

- A face is **57 numbers** (51 blendshapes and 6 head directions, each 0–255), measured from the person's own resting face.
- Face tracking (MediaPipe FaceLandmarker) runs in the browser. The model and the wasm are served from the same origin.
- The camera opens only on a tap, and stops when the try ends or the page is hidden. The video element is never shown, and nothing is drawn to a canvas.
- Only those 57 bytes leave the device. The server refuses anything of another shape, and any request that carries its own score.
- A try's numbers are dropped once it is scored. When the ghost changes hands, the previous holder's face is erased in the same write.
- Past holders, notices and the score log contain no face numbers and no ids.
- `scripts/guard-privacy.sh` fails if app code could keep or send an image (`MediaRecorder`, `toDataURL`, `drawImage`, …) or ask for an exact location. A Kiro hook runs it after every save.

Participant ids are random strings made in the browser, not accounts, and a client can send any 57 numbers it likes. For a demo that is an accepted limit.

## Kiro

The project is spec-driven, and everything Kiro needs is in `.kiro/` at the repository root.

| | |
|---|---|
| `.kiro/specs/one-baton-kit/` | `requirements.md` (14 requirements in EARS form, INV-1…8), `design.md` (14 correctness properties, each with the requirements it validates), `tasks.md` |
| `.kiro/specs/noppera/` | The same three files for the sample (12 requirements, 12 correctness properties) |
| `.kiro/steering/` | `product`, `tech`, `structure`, `privacy`, `invariants` (always included); `voice` (included for files under `apps/noppera/src/copy/`); `run-checks` (manual: type `/run-checks`) |
| `.kiro/hooks/dev.json` | Six hooks in Kiro's v1 hook format |

**Spec to implementation.** Each acceptance criterion is numbered. Each correctness property in `design.md` lists the criteria it validates, and each task in `tasks.md` names the properties and requirements it covers. A property is one fast-check test with the same wording in its name. So a line of the spec can be followed to the test that checks it:

`requirements.md` 4.2 → `design.md` Property 5 → `packages/kit/src/contract/index.ts`, "INV-1 INV-6: operations racing each other end as if they had run one at a time in some order".

**Steering** carries the rules that must hold in every file: one holder, one conditional write per handover, announce only after commit, faces as numbers only, and the tone of the wording.

**Hooks**

| Hook | When | What it does |
|---|---|---|
| `kit-invariants-on-save` | The agent saves kit code or tests | Runs the kit's property tests |
| `noppera-tests-on-save` | The agent saves the sample or its tests | Runs the sample's tests |
| `privacy-guard-on-save` | The agent saves app code | Fails if an image could be kept or sent |
| `voice-check-on-copy-save` | The agent saves the wording | Asks the agent to check it against the voice rules, and that English and Japanese have the same keys |
| `spec-coverage-on-requirements-save` | The agent saves a spec file | Asks the agent to find properties without a test |
| `deep-tests-after-task` | A spec task finishes | Runs every test with 2,000 runs per property |

### Open it in Kiro and check

1. Open this folder in Kiro. The **Specs** panel shows `one-baton-kit` and `noppera`; the **Agent Hooks** panel shows the six hooks; the steering files load with every chat.
2. Type `/run-checks` in the chat. The agent runs the tests, the deeper run, the privacy guard and the type checks, then walks through the correctness properties and reports any without a test.
3. Ask the agent to break a promise, for example: *"In `packages/kit/src/store/memory.ts`, remove the condition on `rev` in `commit`."* When it saves, `kit-invariants-on-save` runs and the race property fails with a shrunk counterexample: two people holding the same token. Undo the change.
4. Open `.kiro/specs/noppera/tasks.md`. Finished tasks are checked; the open ones (HTTPS, DynamoDB, thresholds from real faces) can be run from there.

Kiro's file hooks fire when the agent saves a file, not when you save by hand in the editor.

Checked in the Kiro IDE (1.4.121) on December 3, 2026: Kiro lists both specs with their requirements, design and task list, the six hooks and the steering files. The five always-on steering files were included in the chat. An agent edit of `apps/noppera/src/game/rule.ts` ran `noppera-tests-on-save` and `privacy-guard-on-save` and nothing else; an agent edit that removed the `rev` condition from the memory store ran `kit-invariants-on-save`, which failed.

## Repository

```
packages/kit/        the kit: decide (pure), stores (memory, DynamoDB, fault injection), the store contract
apps/noppera/        the sample: face numbers, score, sliders, the rule, a local server, the screens, e2e
infra/site/          Terraform for static hosting (S3 + CloudFront). Not applied yet
scripts/             build-site.sh, deploy-site.sh, guard-privacy.sh
.kiro/               specs, steering, hooks
prototype/           single-file prototypes. Not the product code
archive/             earlier plans
```

More about the sample: [`apps/noppera/README.md`](apps/noppera/README.md).

## Status

Works today, on localhost: the kit with its property tests, and the sample end to end (camera or sliders, English or Japanese).

Not done yet:

- Hosting. The sample keeps state in memory, and the DynamoDB store is written but has not run against DynamoDB.
- Real faces. The thresholds (60, 70 with sliders, a minimum strength of 1.5) were set with a still picture as the camera. They will be set again from real tries.
- A second sample (a deploy baton, `policy: "directed"`): [`second-sample.md`](second-sample.md).

## License

MIT. See [`LICENSE`](LICENSE).
