# Costume Contest

**A Halloween bodybuilding contest for costumes, played on separate phones. One link is one contest. On stage, your pose drives a costume character. In the seats, your friends shout for you, and their shout becomes part of your score.**

**Try it:** <https://one-baton-kit.one-baton-edge.workers.dev> (open it on one phone, share the link, open it on another)

Kiroween category: **Costume Contest** (a haunting user interface that is polished and unforgettable, with spooky design that serves the app's function).

Built with Kiro. The inspiration is the crowd calls at Japanese bodybuilding contests, where the audience shouts short, witty praise at the athletes.

## How to play

1. **Open the site.** It creates a contest (`/?c=<id>`) and shows the link to share.
2. **Everyone who opens the link picks a part.**
   - **Step on stage.** Choose a costume (skeleton suit, mummy wrap, werewolf suit or stitched suit) and take one of five places. Turn the camera on and the costume character copies your pose.
   - **Take a seat.** Tap your favourite among the five, then press the button and shout a cheer for them. One cheer every six seconds per seat.
3. **Anyone starts the round.** It follows the order of a real contest, on the server's clock:
   1. **The number call.** "No.1, No.2, step forward."
   2. **Front double biceps.**
   3. **Back double biceps.**
   4. **The posedown.** Everyone poses freely. This is the moment to shout.
   5. **The awards.** Announced from fifth place up; the winner comes last.

After every score the line-up moves: the leader takes the centre. Places that nobody holds are filled by **house entrants**, the game's own costumes, labelled "house" on every screen.

## What you see

Both views are drawn in first person, as layers in one CSS perspective scene.

- **From the stage:** the overhead lights shine into your eyes, the three judges sit right in front of you, and behind them the rows of seats rise into the dark with paper fans and phone lights. The people who picked you as their favourite are lit by a spotlight and hold up a fan with your number. When one of them shouts, the words pop out of their seat.
- **From the seats:** the heads of the row in front of you, a raised fan and a phone, then the judges' backs, and the bright stage far away with the five in a line.

The three judges have characters: one scores only the pose, one is swayed by the crowd and admits it, and one has seen everything since 1911.

## What leaves a phone

| From | What |
|---|---|
| A seat | a random id, a name, the recognised words of a cheer (400 characters at most), one loudness number, the favourite's place number |
| A stage phone | a random id, a name, a costume, a heartbeat, 12 joint points and a head tilt as whole numbers, one pose score |

**Never audio, never a picture.** Pose detection (MediaPipe Pose Landmarker) runs in the browser. The cheer is turned into words by the browser's speech recognition, on the device where the browser offers that; where it does not, the page says before the first use that the browser itself may send audio to its maker. This site never receives audio.

## What is staged

- The scores of house entrants are staged numbers made for the show. They are labelled on screen and are never presented as a person's result.
- An athlete without a camera strikes the called pose automatically, and that pose score is staged and labelled. The cheers they receive are real.
- A person's real total is exactly the sum of their real pose scores and the scores of the cheers they received.

## How it is built

- **The page** ([`apps/bone-classic`](apps/bone-classic)): TypeScript with no framework, CSS and inline SVG, one self-hosted web font. Everything the picture says is also said in text (`aria-live`), and with `prefers-reduced-motion` nothing moves.
- **Five places, one holder each** ([`packages/kit`](packages/kit)): a small library for passing around something that exists only once. Each place on stage is a leased "baton": if two people tap the same place at the same instant, exactly one gets it, and a place returns to the house when its phone closes.
- **The judge:** Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`, temperature 0, JSON output that the server validates and clamps) scores the wit of a cheer (bite, form, fit); loudness adds the rest. A closed moderation list keeps slurs and attacks on real people off the screen. A deterministic house judge answers when the AI is unavailable or a contest's daily cap is used up, and the page says so.
- **Where it runs** ([`apps/edge`](apps/edge)): Cloudflare Workers with one SQLite Durable Object per contest, on the free plan. See [`docs/why-durable-objects.md`](docs/why-durable-objects.md). [`apps/host`](apps/host) is a plain Node host of the same game.
- **Fair use of the free plan:** a phone polls every 1.5 seconds during a round and every 5 seconds otherwise, and stops while the tab is hidden.

## How Kiro was used

Everything Kiro reads is in [`.kiro/`](.kiro): specs, steering and hooks. The app was built spec first in the Kiro IDE: a requirement is written, the design names the properties that must hold, and Kiro's agent implements the task list, code and tests together.

### Specs: from a requirement to a test

[`.kiro/specs/bone-classic`](.kiro/specs/bone-classic) holds [`requirements.md`](.kiro/specs/bone-classic/requirements.md) (EARS), [`design.md`](.kiro/specs/bone-classic/design.md) (with numbered Correctness Properties) and [`tasks.md`](.kiro/specs/bone-classic/tasks.md). Two threads you can follow from end to end:

| Requirement | Property in `design.md` | Test |
|---|---|---|
| **23.6** When two people claim the same place at the same instant, exactly one receives it and the other is offered the next free place. | **H1** Of any number of simultaneous claims of one place, exactly one is received, and no loser is handed the place later. | [`places.pbt.test.ts`](apps/bone-classic/test/places.pbt.test.ts) |
| **25.10** After the scores of a call are held up, the five are re-arranged: the highest running total stands in the centre. | **R4** `lineupOrder` is a permutation of 0..4 for any totals; the highest total is in the centre slot. | [`lineup.pbt.test.ts`](apps/bone-classic/test/lineup.pbt.test.ts) |

The properties are checked with fast-check. Older requirement groups that were replaced stay in the file, marked superseded, so the history of each decision can be read.

### Steering

[`.kiro/steering`](.kiro/steering) (the inclusion mode is in the front matter of each file):

| File | Inclusion | What it changed in the result |
|---|---|---|
| [`privacy.md`](.kiro/steering/privacy.md) | always | Every path stays number-only: words and one loudness number from the seats, joint numbers and one pose score from the stage |
| [`voice.md`](.kiro/steering/voice.md) | when copy or judge files are read | The lines of the costumes and judges: deadpan, the joke is on the costume and never on a body |
| [`product.md`](.kiro/steering/product.md) | always | What the hall is, what is staged, and what each spooky element tells the player |
| [`tech.md`](.kiro/steering/tech.md) | always | Decisions live in pure functions that take `now`; the polling budget; what the browser may do |
| [`structure.md`](.kiro/steering/structure.md) | always | Where browser code and pure code go; apps may import the kit, never the reverse |
| [`invariants.md`](.kiro/steering/invariants.md) | always | The kit's eight invariants |
| [`run-checks.md`](.kiro/steering/run-checks.md) | manual (`/run-checks`) | The checklist of tests, the privacy guard and the type checks |

### Hooks

[`.kiro/hooks/dev.json`](.kiro/hooks/dev.json):

| Hook | Runs when the agent saves | What it does |
|---|---|---|
| `bone-classic-tests-on-save` | a file under `apps/bone-classic` | runs the app's tests |
| `kit-invariants-on-save` | kit code or its tests | runs the kit's invariant property tests |
| `edge-tests-on-save`, `host-tests-on-save` | a file under `apps/edge` or `apps/host` | runs their tests |
| `privacy-guard-on-save` | a source or HTML file | runs [`scripts/guard-privacy.sh`](scripts/guard-privacy.sh) |
| `voice-check-on-copy-save` | a file in `src/copy` | an agent prompt: compare the wording with `voice.md` |
| `spec-coverage-on-requirements-save` | a spec's `requirements.md` or `design.md` | an agent prompt: list each correctness property that has no test |
| `deep-tests-after-task` | (after a spec task finishes) | runs every test with 2,000 runs per property |

Test failures are fed back to the agent through stderr ([`scripts/hook-test.sh`](scripts/hook-test.sh)), so the agent sees the failing assertion and fixes it in the same session.

### Who wrote what

- **Kiro's agent, from the specs:** the hall (places, contests, rounds, cheers, the judges, the placing), the page and its drawings, the pop party look, the first-person views and the order of a real contest, the Worker and the Durable Object store, and the tests for all of them.
- **A terminal coding assistant, from Kiro-format specs:** the kit's core (`decide`, the memory store, the store contract).
- **Requirements** were written by the owner, some drafted with a coding assistant, and then implemented by Kiro's agent. Small fixes made by hand are named in the commit messages.

## Verified and not verified

- **Verified:** 460 automated tests, the type checks, the privacy guard, and a 20-step browser run with two phone-sized pages against production ([`apps/bone-classic/e2e/hall.mjs`](apps/bone-classic/e2e/hall.mjs)).
- **Checked by eye:** both views at 390x844.
- **Not verified yet:** real phones (camera permission, the pace of the pose model on a slow device, speech recognition on iPhone Safari) and the 1280x720 layout. The kit's DynamoDB store has never been run against DynamoDB; the game does not use it.

## Run it locally

```sh
corepack pnpm install
./scripts/build-site.sh          # fetches the pose model into the site
node apps/bone-classic/server.ts # http://127.0.0.1:5174
corepack pnpm -r test
```

Node 24 or newer. Test without a camera or a microphone: `/?c=<id>&role=stage&pose=auto&acc=80` makes a simulated athlete, and `/?c=<id>&role=seat&say=<text>&loud=70&for=0` sends a typed cheer. Both are marked as simulated in the contest's record.

## Repository

```
apps/bone-classic/   the game: places, rounds, cheers, the judge, the page and its drawings, e2e
apps/edge/           the public site on Cloudflare Workers and Durable Objects
apps/host/           a Node host of the same game
packages/kit/        one holder per unique thing: decide (pure), stores, the store contract
.kiro/               specs, steering, hooks
docs/                why-durable-objects.md
scripts/             build, hook and guard scripts
```

## License

MIT. See [`LICENSE`](LICENSE).
