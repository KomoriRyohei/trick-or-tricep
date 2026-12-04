# Costume Contest

**A Halloween bodybuilding contest for costumes, played on separate phones. One link is one contest: people on stage wear a costume and pose for the camera, people in the seats cheer for their favourite by voice, and three judges react and announce the placing.**

Category: **Costume Contest** ("show us a haunting user interface that's polished and unforgettable; spooky design elements that enhance your app's function").

Built with Kiro on One Baton Kit. The five places on stage are five batons of the kit: exactly one holder each, leased, and given back to the house when a phone closes.

The crowd calls at Japanese bodybuilding contests are the inspiration. Praising thinness in a bodybuilding call is an existing comedy routine; this is not a claim to it.

## How two phones play

1. Open the site. It makes a contest (`/?c=<id>`) and shows the link to share (a copy button, and the share sheet where the browser has one).
2. Anyone who opens the link chooses a part and a name (the one text field; empty gives a generated name).
   - **Step on stage.** Choose a costume (the skeleton suit, the mummy wrap, the werewolf suit, the stitched suit) and take a place. There are five. Two people tapping the same place at the same instant: one gets it, the other is told it is taken and is offered the next free one. The phone sends a heartbeat while it is open and visible; a phone that is closed loses its place to the house after 10 seconds. The camera, if you tap it, turns you into your costume. You see the view from the stage: the judges' table in front, rows of seats behind it, footlights at the bottom edge, your own costume in a stage monitor.
   - **Take a seat.** You see the stage with the five in a row (number cards, names, house entrants labelled) and the judges' backs. Tap your favourite, press and shout a cheer for it. One cheer every 6 seconds per seat.
3. Anyone may press "Start the round". A round is three pose calls on the server's clock (about 45 seconds). For each call the athletes hold the pose and the seats cheer; the three judges (one scores only symmetry, one is swayed by the crowd and admits it, one has seen everything since 1911) lean toward the entrant being cheered, react, and then hold up their marks. At the end they announce the placing.

Places that nobody holds are filled by **house entrants**: the game's own generated costumes, labelled "house" on every screen.

## What leaves a phone

| From | What |
|---|---|
| A seat | a random id, a name, the recognised words (400 characters at most, 140 to the judge), one loudness number, the place and fence the cheer was aimed at |
| A stage phone | a random id, a name, a costume, a heartbeat, 12 joint points and a head tilt as whole numbers, one pose score |

**Never audio, never a picture.** The browser turns your voice into words on your device where it offers on-device recognition (the page requires it); where it does not, the page says before the first use that the browser itself may send audio to its maker, and that this site never receives audio. The camera finds joints on your device and nothing else: the picture is never shown, drawn, kept or sent. The page says so before the camera starts: "your joints leave this phone as numbers so the hall can see your costume move; no picture ever does". `scripts/guard-privacy.sh` fails the build on anything that records or sends sound or images. More: [`.kiro/steering/privacy.md`](.kiro/steering/privacy.md).

## What is staged

- House entrants' scores are **staged** numbers made for the show, labelled on screen, never stored as a result and never presented as a person's result.
- An athlete without a camera (refused, missing, or `TAG_CAMERA=off`) strikes the called pose by itself and its pose score is staged and labelled. The cheers it receives are real.
- A person's real total is exactly the sum of their real pose scores and the scores of the cheers they received.

## Honest limits

- The server cannot prove a voice or a camera. `/?c=<id>&role=stage&pose=auto&acc=NN` makes a simulated athlete and `/?c=<id>&role=seat&say=<text>&loud=NN&for=<place>` sends one typed cheer; both are marked "simulated" or "typed (test)" in the contest's record, and both are allowed in any contest (there is no world any more).
- Contests are memory plus a Durable Object each. Nothing is kept about a person beyond the contest's last 30 lines of record and the shown cheers of the last two rounds.

## How it is built

- **The kit's part.** [`packages/kit`](packages/kit) is a small starter kit for passing around something that exists only once. Each place is a `queue` baton (`apps/bone-classic/src/game/places.ts`): a place is born held by the house and let go, so it starts free; a person holds it as the participant `<me>.<claim key>`, so that a person who stepped off can take a place again. The place's **fence** goes up whenever its entrant changes, and a cheer aimed at an older fence is refused. The kit is not edited for the game.
- **The judge.** Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`, temperature 0, JSON output that the server validates and clamps), told the chosen entrant's costume, quirks and pose as delimited data. A deterministic house judge answers when the AI is unavailable or a contest's daily cap (60) is used up. Nothing can start costing money.
- **The look.** The page is a loud, friendly Halloween party poster (purple night sky, pumpkin, lime and hot pink, thick outlines, sticker cards), drawn with CSS and inline SVG and one web font served from the same origin. Everything the look says is also said in text (`aria-live`); with `prefers-reduced-motion` nothing flies or leans.
- **Where it runs.** `apps/edge`: Cloudflare Workers + one SQLite Durable Object per contest (`contest:<id>`), Static Assets for the page. `apps/host` and the `Dockerfile` are a fallback that has never been run. Locally: `node apps/bone-classic/server.ts`.
- **The free plan.** An athlete or a seat asks once every 1.5 s in a round and once every 5 s otherwise; polling stops while the tab is hidden and 10 minutes after the last round. Two athletes and three seats make about 200 requests a contest-minute in a round and 60 between rounds; with cheers at the limit about 230. 100,000 requests a day is then about 434 contest-minutes at the worst, about 800 with rounds at a natural pace. The arithmetic is in [`.kiro/specs/bone-classic/design.md`](.kiro/specs/bone-classic/design.md), "The hall".

## How Kiro was used

Kiro IDE: agent chat in Autopilot mode, specs, steering, hooks, MCP. Everything Kiro reads is in [`.kiro/`](.kiro).

### Specs: requirement, property, test

The spec is three files: [`requirements.md`](.kiro/specs/bone-classic/requirements.md) (EARS; group 23, "The hall", replaces groups 2, 8, 9, 11 and 22, which stay as history, marked superseded), [`design.md`](.kiro/specs/bone-classic/design.md) (the design, the free-plan arithmetic, the Correctness Properties H1 to H15 of the hall) and [`tasks.md`](.kiro/specs/bone-classic/tasks.md) (task 31). The hall was written into these files first, and the code after. One chain:

1. **Requirement 23.6** (EARS): *"WHEN two people claim the same place at the same instant, exactly one SHALL receive it, and the other SHALL be told it is taken and be offered the next free place; the loser SHALL NOT be left queued for it."*
2. **Correctness Property H1** in `design.md`: of any number of simultaneous claims of one place through the kit, exactly one is received, and no loser is ever handed the place later.
3. **The fast-check test**: [`apps/bone-classic/test/places.pbt.test.ts`](apps/bone-classic/test/places.pbt.test.ts), `describe("H1: one holder per place, exactly one winner of a race (requirements 23.5, 23.6)")`, and at the level of the contest [`contest.pbt.test.ts`](apps/bone-classic/test/contest.pbt.test.ts) (H2, H3, H4, H6).

The cheer follows the same road: requirement 23.27, H9 and H10, [`cheer.pbt.test.ts`](apps/bone-classic/test/cheer.pbt.test.ts). The rounds and the placing are [`round.pbt.test.ts`](apps/bone-classic/test/round.pbt.test.ts) (H8, H15), the pose relay is [`posedata.pbt.test.ts`](apps/bone-classic/test/posedata.pbt.test.ts) (H13), and the request shapes are [`hall-api.test.ts`](apps/bone-classic/test/hall-api.test.ts) (H7). The one property about a real browser (H14, the first screen) is checked only by [`e2e/hall.mjs`](apps/bone-classic/e2e/hall.mjs).

### Steering

[`.kiro/steering`](.kiro/steering) (inclusion mode is the front matter of each file):

| File | Inclusion | What it changed in the result |
|---|---|---|
| [`privacy.md`](.kiro/steering/privacy.md) | always | Kept every path number-only: words and one loudness number from the seats, joint numbers and one pose score from the stage |
| [`voice.md`](.kiro/steering/voice.md) | when `apps/bone-classic/src/(copy\|judge)/**` is read | The costumes' and judges' lines: deadpan, the joke on the costume and never on a body, the instruction always behind it |
| [`product.md`](.kiro/steering/product.md) | always | What the hall is, what is staged, what every eerie element tells the player |
| [`tech.md`](.kiro/steering/tech.md) | always | Decisions in pure functions that take `now`; the polling budget; the rules for what the browser may do |
| [`structure.md`](.kiro/steering/structure.md) | always | Where browser code and pure code go; `apps/*` may import the kit, never the reverse |
| [`invariants.md`](.kiro/steering/invariants.md) | always | The kit's eight invariants; the kit needed no change |
| [`deploy-baton.md`](.kiro/steering/deploy-baton.md) | always | Told Kiro's agent to take a baton before deploying (from the archived Deploy Baton) |
| [`run-checks.md`](.kiro/steering/run-checks.md) | manual (`/run-checks`) | The checklist of tests, guard and type checks |

### Hooks

[`.kiro/hooks/dev.json`](.kiro/hooks/dev.json) has ten hooks. These guard this app:

| Hook | Trigger | What it runs |
|---|---|---|
| `bone-classic-tests-on-save` | agent saves a `.ts` or `.mjs` file under `apps/bone-classic` | the app's tests |
| `privacy-guard-on-save` | agent saves `.ts`, `.tsx`, `.html` or `.mjs` under `apps` or `archive` | `scripts/guard-privacy.sh` |
| `voice-check-on-copy-save` | agent saves a file in `src/copy` | an agent prompt: compare the wording with `voice.md` |
| `spec-coverage-on-requirements-save` | agent saves a spec's `requirements.md` or `design.md` | an agent prompt: list each correctness property without a test |
| `edge-tests-on-save`, `host-tests-on-save` | agent saves under `apps/edge`, `apps/host` | their tests |

Stories the repository can back:

- **The spec-coverage hook ran on every spec save while the hall was written.** Its list at the start was every property of group 23 (no test yet), then the file names that did not match the design; both were fixed in the spec (design.md, H10 and H12).
- **The voice hook ran on every save of `copy/hall.ts`.** It flagged two jokes in the camera-trouble lines that could be read as about a person's muscles; they are listed in the session's answer and have not been changed yet. OWNER TO CONFIRM: whether to change them.
- **The tests feed failures back through stderr** ([`scripts/hook-test.sh`](scripts/hook-test.sh)). OWNER TO CONFIRM: a concrete run in which this showed the agent a failure of this app.
- **A real run found the tests' own mistake.** The owner's first run of the hall's tests had five properties "failing by returning false": a fast-check arrow with an expression body returns the value of `expect(...)`. All the new tests use block bodies now.

### What was and was not written by Kiro's agent

- **By Kiro's agent, spec first:** the hall (the spec group 23, `game/places.ts`, `game/contest.ts`, `game/rounds.ts`, `http/hall-api.ts`, the page and its drawings, the tests, this write-up). It was written in sessions with no shell, so the agent ran nothing. The owner ran the first part and sent back the failures.
- **Earlier, also by Kiro's agent:** the judge and its prompt, the voice path, the costumes' drawings and quirks, the Worker's routing, Deploy Baton and the hosts.
- **Not written in Kiro:** the kit core (`decide`, the memory and DynamoDB stores, the contract) and the first sample (the ghost) were written on December 3 with a terminal coding agent, from Kiro-format specs.
- **By hand (the owner), as far as the repository shows:** hook entries in `.kiro/hooks/dev.json`; moving the other apps to `archive/` and fixing the paths; the scripts under `infra/aws`.

## Status

**Has run (owner):** the kit's property tests and all other packages; the hall's first tests, 7 of which failed (fixed: five test-writing mistakes, one wrong expectation).

**Written but not run since:** rounds, cheers, the judges' reactions, the placing, the camera pipeline and the pose relay, the removal of the belt, the world microphone, the arenas and the one-device mode, the page at `/`, and the tests and `e2e/hall.mjs` for them.

**Not verified on real phones:** the camera in a phone's browser, the pace of the pose model on a slow device, the type from two or three metres, the plate at the height of a phone with its browser bars, speech recognition and the microphone on iPhone Safari. The judge's quality on cheers has not been measured again (`eval/judge-eval.mjs` was removed with the arena's preview route).

**Never run:** the DynamoDB store against DynamoDB, the container and `infra/aws`.

## Archived work

`archive/noppera` (the Faceless Ghost), `archive/deploy-baton` and `archive/on-call-example` were earlier work on the same kit. They are kept and still tested, and are not part of this entry. `/baton` still answers on the Worker but is not presented.

## Repository

```
packages/kit/         the kit: decide (pure), stores (memory, DynamoDB, Durable Object), the store contract
apps/bone-classic/    the hall: places on the kit, rounds, cheers, the judge, the page and its drawings, local server, e2e
apps/edge/            the public demo on Cloudflare Workers + Durable Objects (one object per contest)
apps/host/            one Node process serving the game (a fallback host)
archive/              noppera, deploy-baton, on-call-example
.kiro/                specs, steering, hooks, MCP settings
docs/                 break-it.md (breaks of the kit), kiro/ (screenshots)
scripts/              build-edge.sh, hook-test.sh, guard-privacy.sh
```

## License

MIT. See [`LICENSE`](LICENSE).
