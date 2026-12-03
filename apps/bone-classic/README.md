# Bone Classic

A bodybuilding contest for a skeleton (working title). Sample 1 of One Baton Kit.

The skeleton strikes a new pose every 8 seconds, the same pose for everyone (it is a function of the server's clock). There is **one microphone** in the world: you hold it for at most 5 seconds, others queue, and while you hold it you **shout a bodybuilding call turned inside out**. In Japan the crowd shouts praise at bodybuilders ("Nice bulk!"). Here you praise-roast the skeleton for having no body: "Zero percent body fat... zero percent body!", "I can see through your back!", "Abs? That's a xylophone!". The skeleton gets prouder the harder it is roasted.

A judge scores the shout out of 100: **bite 45** (did it roast the boniness in an unexpected way; food and diet jokes score low) + **form 15** (does it sound like a bodybuilding call) + **fit 10** (does it match the pose shown when you took the microphone) + **volume 30** (how loud, measured on your device). If your score is **higher** than the belt's, the belt is yours. The belt keeps your name, your score and your shout; the hall of fame lists the past champions.

Spec: [`.kiro/specs/bone-classic`](../../.kiro/specs/bone-classic) (requirements in EARS form, a design with the free-plan arithmetic and correctness properties, tasks).

## How the kit's operations map to it

| In the game | In the kit |
|---|---|
| Press "Take the mic" | `claim` on the baton `mic` (`policy: "queue"`, `maxHold` 5000 ms, `deliveryLease` 8000 ms). `received` with a fence, or `queued` with a place |
| The 5 seconds run out | `pass` by the holder on record, by the Durable Object's alarm or lazily at the next request: the head of the queue gets it as `delivered`, or it is released |
| The fence | The microphone's hop version. A shout carries it; arriving late or with another number, it is refused and never judged |
| A shout is scored | `pick` on the baton `belt`. The rule (`src/game/belt.ts`, `beltRule`) hands the belt over only when the score is strictly higher, and writes the hall entry in the same commit |
| The same shout sent twice | The same `idempotencyKey`: one judgement, one belt change, the first answer back |

The kit is not edited: the app is `payload`, a rule and a clock.

## Run

```sh
corepack pnpm install
corepack pnpm --filter @one-baton/bone-classic dev          # http://localhost:5174/   (house judge only)
corepack pnpm --filter @one-baton/bone-classic test
corepack pnpm --filter @one-baton/bone-classic typecheck
```

On Cloudflare the same code runs inside `apps/edge` (one Durable Object per arena, Workers AI as the judge): see [`apps/edge/README.md`](../edge/README.md).

Try it without a microphone, in an arena of your own: `/?arena=test&say=Abs%3F%20That%27s%20a%20xylophone!&loud=80` and press "Take the mic". `&wait=6500` sends it after the 5 seconds, to see a late shout refused (the record says `refused: the microphone had moved on (fence N is stale)`). A typed shout is refused in the `world` arena, so the world belt is won by voice. The server cannot prove a voice: anyone who sends the right JSON to `/api/shout` claims any text and any loudness. The `typed` flag keeps honest tests out of the world; it does not stop a determined client.

Other addresses: `/?arena=<id>` (letters, digits, dash, up to 32) is a separate microphone, belt, hall, audience and record; `/?beat=87&by=Ann` shows a target above the stage; `/?me=<id>` makes one machine two participants.

## The judge

- **AI**: Workers AI, `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (var `JUDGE_MODEL`), `temperature: 0`, `max_tokens` 120, `response_format` of type `json_schema`. A fixed prompt with scored examples, under 1,000 tokens. The shout is passed as delimited data (`<shout>…</shout>`), with tag characters removed and cut to 140 characters. Moderation is in the same call.
- **The answer is untrusted**: `parseJudgement` takes `unknown` and gives back whole numbers inside 0..45, 0..15, 0..10, or nothing. Anything else, an error, or a used-up allocation goes to the house judge, and the result says "The house judge scored it."
- **House judge**: keyword and pattern rules (`src/judge/house.ts`), deterministic. It is plainer than the AI.
- **Moderation**: a fixed word list first (`src/shared/moderation.ts`), the model second. A moderated shout scores 0, is shown to nobody and is stored nowhere.
- **Free plan**: about 40 neurons a judgement, about 250 a day inside the 10,000 free neurons; the arena caps itself (200 in `world`, 20 elsewhere) and caches repeats. The arithmetic: `.kiro/specs/bone-classic/design.md`.

`eval/judge-eval.mjs` sends 20 fixed shouts twice each to `POST /api/judge-preview` (not in the world arena; it changes no game state) and prints how steady the judge is.

```sh
node eval/judge-eval.mjs --base=http://127.0.0.1:8787     # wrangler dev, real model
```

## Voice and privacy

- The browser's speech recognition turns the voice into words **on the device** where it offers on-device processing (the page requires it). Where it does not, the page says, before the first use, that the browser itself may send audio to its maker, and that this site never receives audio.
- Loudness is measured on the device with Web Audio (a room level for about a second, then the shout above it). Only a number from 0 to 100 is sent.
- Our code never records, uploads or keeps audio. `getUserMedia({ audio })` feeds the analyser only (`src/client/voice.ts`, with a comment), and the stream is stopped when the hold ends. `scripts/guard-privacy.sh` fails the build on anything that records or sends sound.
- The server receives an id, a name, words and a number, and refuses any other key. No IP address or User-Agent is stored or logged.

## Files

```
index.html            the page (paper and ink as /baton; the name field is the only text input)
server.ts             local server (Node, house judge only)
src/shared/           pure modules shared by the browser and the tests: poses, score, moderation, names, loudness, poll, params, challenge
src/client/           the page: main, api, skeleton (SVG), voice (recognition and loudness)
src/copy/en.ts        all the wording
src/judge/            prompt, parse (untrusted output), house judge, judge (AI, cache, budget, fallback)
src/game/             mic (queue baton), belt (pick baton), arena (state, take, shout, record, audience), storage
src/http/api.ts       the request logic: (method, path, query, body) -> (status, json), shared with apps/edge
test/                 vitest + fast-check: the invariants B1 to B6 and properties P1 to P20
e2e/play.mjs          headless Chrome with typed shouts, only in an arena it names itself (e2e-<random>, never world)
eval/judge-eval.mjs   the judge's steadiness
```

## End to end

```sh
node server.ts &                                            # or: wrangler dev in apps/edge
node e2e/play.mjs --base=http://127.0.0.1:5174              # needs Google Chrome
```

It opens `/?arena=e2e-<random>`, skips the preface, presses "Take the mic" with `?say=`, checks the score, the four parts and the judge's line, the belt moving to the name, the challenge link and its target, a second visitor with a lower score (the belt stays) and a third with a higher one (it moves), a late shout refused, no console errors, and no sideways scroll at 390 and 1280 wide. It may be pointed at the public site: it never plays in `world`.
