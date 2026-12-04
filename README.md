# Bone Classic

**A haunted contestant steps onto an X-ray plate every minute, with a number on its pelvis and things to heckle. Shout one call into the one microphone in the world, and an AI judge that hears what you picked on scores it. Beat the belt.**

What is this project's own:

- **A different contestant each round.** Every 64 seconds (the whole list of eight poses once) a new skeleton walks on: an entry number, an invented name, one deadpan line about how it died, two or three visible quirks (a rib too many, a femur that is a dog bone, a skull mended with tape, a gold tooth that glints, a spoon in the ribcage, a peg leg and more), and sometimes a sad prop. It is made from the arena and the clock, so everyone sees the same one and nothing is stored.
- **The skeleton is a straight-faced fool.** It is smug and wrong about itself: it presents its spine as abs, it strains until a rib pops out and tucks it back, it points proudly at a biceps that is not there. Side-on it is nearly one thin line, and it knows ("Check the side view.").
- **A skeleton and other Halloween monsters.** About half the rounds are the skeleton, the star. The rest bring a mummy (wrapped so thoroughly that no muscle shows, with loose bandage ends that unwind a little more with every pose), a werewolf (covered in fur that flies off in tufts at every pose snap) or a made monster (one long thick arm, one short thin one, seams and bolts). Each has its own names, quirks and smug lines, and each is seen through the X-ray plate. Tonight's athletes are all dead: the roast is at the monster's own features, never at a person's body. Which kind is on stage is a function of the arena and the clock, like the contestant (`apps/bone-classic/src/shared/kinds.ts`).
- **One microphone in the world.** You hold it for five seconds, others queue, a late shout is refused. This is the kit's job (below).
- **An AI judge that hears what you picked on.** The judge is told the contestant's number, name, quirks and smug line. "Number 13, your ribs are a harp!" and "Nice tape job on the skull!" score better than a call that could be shouted at anyone.
- **The belt.** It moves to you only on a strictly higher score. It never goes down.

Inspiration, honestly: crowds at Japanese bodybuilding contests shout praise at the athletes ("Nice bulk!"), and calls fly at a number and at one athlete's features. Praising thinness in a bodybuilding call is an existing comedy routine; it is not claimed here. What this project adds is the list above.

**Play:** <https://one-baton-kit.one-baton-edge.workers.dev>

[![ci](https://github.com/KomoriRyohei/one-baton-kit/actions/workflows/ci.yml/badge.svg)](https://github.com/KomoriRyohei/one-baton-kit/actions/workflows/ci.yml)

Entry in the **Costume Contest** category: a haunting interface where the spooky design does work for the app. Requires Node.js 24 or later (it runs the TypeScript sources directly) and pnpm through corepack.

```sh
corepack pnpm install
corepack pnpm --filter @one-baton/bone-classic dev      # http://localhost:5174/  (house judge only: there is no AI off Cloudflare)
corepack pnpm -r test
```

## Why the haunting look does work

The page is an old paper programme. The stage is an X-ray film clipped to it, drawn only with CSS and inline SVG: a blue-black plate, bone-light skeleton, a light-box flicker, film grain, scratches, bevelled corners. Nothing is decoration. Each eerie element tells you something about the game.

| Element | What it tells you |
|---|---|
| The bones rattle and the plate's exposure brightens while you shout | How loud you are, without reading a number |
| A strip of light along the plate's edge burns down like a fuse; then the plate goes dark for a beat | The 5 seconds. Late means dark |
| A hard snap into the pose, the pose name stamped like a radiographer's label, a dry bone click; a tremble in the last second | The pose changed, and a new one is coming |
| The skull turns to face you and the jaw drops. While someone else holds the mic it faces away, and the plate says "<name> is shouting" | It is listening to you, or someone else has the mic |
| The ribs light from the bottom up like a xylophone, one note per step, higher for a higher score | Your four parts: bite, form, fit, volume |
| A white flash, the old champion's name burning for a second, a belt of vertebrae clamping round the pelvis with the new name and score; or a shrug and a point at the number to beat | The belt moved, or it did not |
| The skeleton turns its back and a red line is written across the plate | Your shout was late or not shown |
| Chest puffed and chin lifted, more as the belt's score rises | How high the belt's score is |
| Small skulls along the bottom edge, jaws clacking | Who is here, and cheers |
| The skeleton looks down at the button and points at it with one finger bone (when you do nothing for about 6 seconds); cups a hand to its ear (when you are silent for 2 seconds on the mic); counts the queue on its finger bones | What to do next, that it cannot hear you, how many wait |
| A number card on the pelvis or in a hand, a card with the name and how it died, quirks drawn on the bones | Who is on stage, and what to pick on |
| The plate goes dark, a silhouette, "Entry number 13...", the exposure light, the card pinned | A new contestant has walked on |
| The next pose's name called in large letters in the last second | The pose is about to change |

The look is eerie, and a first-time visitor still knows what to do within five seconds: on the first screen exactly one control is bright ("Take the mic"), three numbered steps and one example shout are on the plate, and nothing else asks for attention. After the first shout the steps fade to one small line.

Errors are bone jokes with the instruction right behind them. The joke is on the skeleton, never on you, and plain small text says what happened and what to do: "The plate went dark. So did your moment." then "Refused: the microphone had moved on (fence 12 is stale). Press the button again. The microphone is yours for 5 seconds." Tap the skull three times for a small secret.

Everything the look says is also said in text (`aria-live`). With `prefers-reduced-motion` nothing shakes, flickers or flashes; the same facts come as steady steps and text. Sound is generated with Web Audio (clicks, the rib xylophone, a low hum), starts only after your first tap, has a visible switch, is silent while the microphone is open, and the game is fully playable without it. The skeleton is the content of the game, drawn from strokes and shapes; it is not a character and not any product's mascot.

## How to play

Look at the contestant first: the card says its number, name and how it died, and a tiny line names the regions to look at. The quirks are drawn on the bones; the smug line under the skeleton is its boast.

1. **Take the mic.** If someone has it, you queue.
2. **Shout a roast (5 s).** Call it like a crowd at a contest: at the number ("Number 13, your ribs are a harp!"), at a quirk ("Nice tape job on the skull!"), or back at its smug line. Praise the skeleton for what it lacks. Louder scores higher.
3. **Beat the belt.** Bite 45 (an unexpected bone joke; picking on this contestant can add up to 6) + form 15 (it sounds like a bodybuilding call) + fit 10 (it fits the pose and this contestant) + volume 30 (from your device's loudness). Only a strictly higher score takes the belt.

In the last second before a pose changes, the plate calls the next pose like a head judge ("Front Double Biceps!"). At the start of each contestant's set there is a three-second entrance (tap the plate to skip it; you can take the microphone during it).

Without a microphone, in a test arena: `/?arena=test&say=Abs%3F%20That%27s%20a%20xylophone!&loud=80`, then press the button. Typed shouts are refused in the `world` arena. The server cannot prove a voice; that is an honest limit, written in the spec.

## How it is built

The one microphone and the one belt are batons of a small kit in [`packages/kit`](packages/kit). The kit is not edited for the game.

| In the game | In the kit |
|---|---|
| The microphone: 5 seconds, a queue | A `queue` baton with a hold limit (a lease). Pressing is `claim`; the end of the 5 seconds is a `pass` by the holder on record (the Durable Object's alarm, or the next press) |
| The fence | The microphone's hop version. A shout carries it; a shout that arrives after its hold, or with an old number, is refused and never judged |
| The belt | A `pick` baton with the rule "strictly higher score"; the hall-of-fame entry is written in the same commit as the handover |
| The same shout sent twice | The same `idempotencyKey`: judged once, counted once |

The kit's promise is eight invariants (always exactly one holder, each handover exactly once, under races, resends and crashes), checked by property-based tests that can be run against any store. The pure decisions of the look are property-tested too (`apps/bone-classic/test`). It runs locally with a memory store and publicly on Cloudflare Workers + Durable Objects (`apps/edge`, one object per arena).

## Privacy

The browser turns your voice into words **on your device** where it offers on-device recognition (the page requires it). Where it does not, the page uses the browser's own recognition and says, before the first use, that the browser itself may send audio to its maker; this site never receives audio. Loudness is measured on the device with Web Audio, and only one number is sent. Our code never records, uploads or keeps audio (`scripts/guard-privacy.sh` fails the build on `MediaRecorder`, audio blobs, raw channel data, sockets and beacons). A shout that fails moderation scores 0, is shown to nobody and is not stored. No IP address or User-Agent is stored. More: [`.kiro/steering/privacy.md`](.kiro/steering/privacy.md).

## The AI judge and the free plan

Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`, temperature 0, a fixed prompt with scored examples, JSON output that the server validates and clamps). A judgement costs about 40 neurons, so the free 10,000 a day is about 250 judgements; the arena caps itself (200 in `world`, 20 elsewhere) and caches repeats. If the AI is unavailable or the allocation is used up, a deterministic house judge scores the shout and the result says so. On the Workers Free plan, use above the allocation is refused, not billed. The arithmetic is in [`.kiro/specs/bone-classic/design.md`](.kiro/specs/bone-classic/design.md).

## How Kiro was used

Kiro IDE: agent chat in Autopilot mode, specs, steering, hooks, MCP. Everything Kiro reads is in [`.kiro/`](.kiro) at the repository root.

### Specs: requirement, property, test

The spec of this app is three files: [`requirements.md`](.kiro/specs/bone-classic/requirements.md) (EARS requirements, invariants B1 to B6, and group 18, "The haunting stage"), [`design.md`](.kiro/specs/bone-classic/design.md) (the design, the free-plan arithmetic, and Correctness Properties P1 to P36) and [`tasks.md`](.kiro/specs/bone-classic/tasks.md). The new work of this entry (the haunting stage, the nudges, the bone jokes) was written into these files first, and the code after. One chain, from the belt:

1. **Requirement 8.2** (EARS): *"WHEN a judged score is strictly higher than the belt's, THE belt SHALL move to the shouter, in one commit that also writes the new holder's record in the hall."*
2. **Correctness Property P10 (B1)**, in `design.md`: for any sequence of valid shouts, the belt's score never decreases, and the belt's holder changes at exactly the shouts whose total is strictly higher than the belt's. It validates 8.2 and 8.3.
3. **The fast-check test** that checks it: [`apps/bone-classic/test/arena.pbt.test.ts`](apps/bone-classic/test/arena.pbt.test.ts), `describe("P10 (B1): the belt never goes down and changes hands only on a strictly higher score")`, test `"over any sequence of shouts"`.

The late shout follows the same road: requirement 3.6 and 10.2, property P9 (B3), the same file, `describe("P9 (B3): a late or stale shout is never scored and never moves the belt")`. The pure decisions of the haunting stage have theirs: [`haunt.pbt.test.ts`](apps/bone-classic/test/haunt.pbt.test.ts), [`xylophone.pbt.test.ts`](apps/bone-classic/test/xylophone.pbt.test.ts), [`mischief.pbt.test.ts`](apps/bone-classic/test/mischief.pbt.test.ts), [`trouble.test.ts`](apps/bone-classic/test/trouble.test.ts) and [`skeleton.pbt.test.ts`](apps/bone-classic/test/skeleton.pbt.test.ts). Properties about a real browser (P23, P31, P36) are checked only by [`e2e/play.mjs`](apps/bone-classic/e2e/play.mjs).

### Steering

[`.kiro/steering`](.kiro/steering) (inclusion mode is the front matter of each file):

| File | Inclusion | What it changed in the result |
|---|---|---|
| [`privacy.md`](.kiro/steering/privacy.md) | always | Kept every microphone path number-only: words and one loudness number leave the device, and the guard's ban list shaped the code (see the hooks) |
| [`voice.md`](.kiro/steering/voice.md) | when `apps/bone-classic/src/(copy\|judge)/**` is read | Shaped the skeleton's lines: proud and deadpan, the joke on itself and never on the player, the instruction always behind it |
| [`product.md`](.kiro/steering/product.md) | always | Says what the game is and, now, what each eerie element tells the player. It was changed when voice input stopped being out of scope |
| [`tech.md`](.kiro/steering/tech.md) | always | Decisions in pure functions that take `now`, so the look's logic has property tests; the polling budget; one animation loop, transforms and opacity only |
| [`structure.md`](.kiro/steering/structure.md) | always | Where browser code and pure code go; `apps/*` may import the kit, never the reverse |
| [`invariants.md`](.kiro/steering/invariants.md) | always | The kit's eight invariants; no change to the kit was needed for this app |
| [`deploy-baton.md`](.kiro/steering/deploy-baton.md) | always | Told Kiro's agent to take a baton before deploying (from the archived Deploy Baton; it does not touch this app) |
| [`run-checks.md`](.kiro/steering/run-checks.md) | manual (`/run-checks`) | The checklist of tests, guard and type checks |

### Hooks

[`.kiro/hooks/dev.json`](.kiro/hooks/dev.json) has ten hooks. These guard this app:

| Hook | Trigger | What it runs |
|---|---|---|
| `bone-classic-tests-on-save` | agent saves a `.ts` or `.mjs` file under `apps/bone-classic` | `./scripts/hook-test.sh @one-baton/bone-classic` (the app's tests) |
| `privacy-guard-on-save` | agent saves `.ts`, `.tsx`, `.html` or `.mjs` under `apps` or `archive` | `./scripts/guard-privacy.sh` (fails on anything that records or sends sound or images) |
| `voice-check-on-copy-save` | agent saves a file in `src/copy` | an agent prompt: compare the wording with `voice.md` |
| `spec-coverage-on-requirements-save` | agent saves a spec's `requirements.md` or `design.md` | an agent prompt: list each correctness property without a test |
| `edge-tests-on-save`, `host-tests-on-save` | agent saves under `apps/edge`, `apps/host` | the Worker's and the host's tests |
| `deep-tests-after-task` | a spec task finishes | every test with 2,000 runs per property |

Stories the repository can back:

- **The tests feed failures back through stderr.** Kiro gives an agent a hook's stdout only when it exits 0, so [`scripts/hook-test.sh`](scripts/hook-test.sh) prints the failing property, its shrunk counterexample and the last lines of the run to stderr. Its header comment says why. OWNER TO CONFIRM: a concrete run in which this showed the agent a failure of Bone Classic.
- **The privacy guard shaped this entry before it ever fired.** The guard's ban list names `AudioBuffer`, script processors and worklets, and `getContext(`. So the haunting stage has no canvas (the plate is CSS and inline SVG), and every sound is an oscillator with an envelope (`src/client/sound.ts`); the design records it (`design.md`, "Notes"). OWNER TO CONFIRM: any run in which the guard failed on a save.
- **A hook caught the kit.** In an experiment, the agent was asked to remove the `rev` condition in the memory store's `commit`; the save triggered `kit-invariants-on-save` ([`docs/kiro/03-broken-invariant-runs-kit-hook.png`](docs/kiro/03-broken-invariant-runs-kit-hook.png), which shows the hook triggered, not its result). OWNER TO CONFIRM: that the run failed with a counterexample.
- **The spec-coverage hook ran on every spec save in this entry's sessions.** Its answer each time was the same gap, and it is written in the spec: P23, P31 and P36 have no vitest test, only the end-to-end script.

### What was and was not written by Kiro's agent

- **By Kiro's agent, spec first:** Bone Classic's spec and code (the pose clock, the microphone and the belt on the kit, the judge and its prompt, the page, the Worker's object and routing, the tests), and this entry's haunting stage, the skeleton's gestures, the bone jokes and the write-up. The haunting stage and what followed were written in sessions with no shell, so the agent ran nothing: the owner runs it (see Status).
- **Not written in Kiro:** the kit core (`decide`, the memory and DynamoDB stores, the contract) and the first sample (the ghost) were written on December 3 with a terminal coding agent, from Kiro-format specs. The caller auth and the Durable Object store in the kit (new files), Deploy Baton and the hosts were written by Kiro's agent, as was Bone Classic.
- **By hand (the owner), as far as the repository shows:**
  - the digit limit in `readParams`: `?wait=99999999` fell back to 0 instead of clamping, and the regex was widened to `^\d{1,12}$` ([`tasks.md`](.kiro/specs/bone-classic/tasks.md), task 12);
  - the default name stepping past a listed number (`apps/bone-classic/src/shared/names.ts`: the word list reads digits as look-alike letters, so a rare "Skeleton #<number>" matched a listed stem and a property test caught it);
  - the console filter in `e2e/play.mjs` (the late shout is refused with 409 on purpose, and the browser logs it);
  - hook entries in `.kiro/hooks/dev.json`;
  - moving `apps/deploy-baton`, `apps/on-call-example` and `apps/noppera` to `archive/` and fixing the paths;
  - the scripts under `infra/aws`.

## Status

**Has run:** the kit's property tests; Bone Classic live on Cloudflare Workers with the real model (production end-to-end 9 of 9 steps, judge eval 44 of 44 runs in their band, first screen at 390x844 and 1280x720 without scrolling). After archiving the other apps, 493 tests passed.

**Written but not run:** the haunting stage and what followed it: `shared/haunt.ts`, `shared/xylophone.ts`, `shared/mischief.ts` (the nudge, the hand to the ear, the finger count, the secret), `client/plate.ts`, `client/sound.ts`, the new skeleton, the bone jokes (`copy/en.ts`, `trouble`), the page's CSS, their tests and the new e2e checks (the calm first screen, the refusal line). The type check, the tests, the privacy guard and `e2e/play.mjs` have not been run on it, and nobody has looked at it in a browser.

**Not yet verified:**

- Whether the skeleton's gestures (pointing, the hand at the ear, the finger count) read as intended on a real screen, and whether the bone jokes land.
- A real voice on a real phone. iPhone Safari in particular (speech recognition, the microphone, Web Audio after a tap, `svh` and the first screen).
- The look on real screens: the layout, the glow and grain, the frame rate on a phone, reduced motion, the sound levels.
- The "break it on purpose" step for the new properties.
- The error the Workers AI binding gives when the day's allocation is used up.
- The DynamoDB store has never run against DynamoDB. The container and `infra/aws` have never been run.

## Archived work

`archive/noppera` (the Faceless Ghost), `archive/deploy-baton` and `archive/on-call-example` were earlier work on the same kit. They are kept and still tested, and are not part of this entry. `/baton` still answers on the Worker but is not presented.

## Repository

```
packages/kit/         the kit: decide (pure), stores (memory, DynamoDB, Durable Object), the store contract
apps/bone-classic/    the game: pose clock, microphone and belt on the kit, the judge, the page and the plate, local server, e2e, judge eval
apps/edge/            the public demo on Cloudflare Workers + Durable Objects
apps/host/            one Node process serving the game (a fallback host)
archive/              noppera, deploy-baton, on-call-example
.kiro/                specs, steering, hooks, MCP settings
docs/                 break-it.md (breaks of the kit), kiro/ (screenshots)
scripts/              build-edge.sh, hook-test.sh, guard-privacy.sh
```

## License

MIT. See [`LICENSE`](LICENSE).

## Tag team (one device, two people)

"Start the show": the athlete poses in front of the camera, the caller shouts into the microphone, five monsters stand on the plate, three pose calls, the crowd reacts before the number, and a head judge easily swayed by the crowd announces the places. The camera only finds joints on the device: no picture is shown, kept or sent, and the server receives one pose score (a number). The rivals' totals are staged for the show, labelled as such, and never stored. `TAG_CAMERA=off` removes the camera option. Details: [`apps/bone-classic/README.md`](apps/bone-classic/README.md), spec group 22 in `.kiro/specs/bone-classic`.
