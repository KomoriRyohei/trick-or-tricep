# Bone Classic

A haunted contestant on an X-ray plate clipped to an old paper programme, with things to heckle. Built on One Baton Kit. Entry in the Costume Contest category.

**What is this project's own:** a different contestant each round (an entry number, an invented name, one deadpan line about how it died, two or three visible quirks, sometimes a sad prop), made from the arena and the clock so everyone sees the same one and nothing is stored; a skeleton that is a straight-faced fool (smug, deadpan, wrong about itself); **one microphone in the world**; an **AI judge that hears what you picked on**; and the belt.

**The contestant.** A set is the whole pose list once: 8 poses x 8 seconds = 64 seconds. `contestantAt(arena, t)` (`src/shared/contestant.ts`) is a function of the arena id and `floor(t / 64000)` and nothing else; the page and the server both call it. It changes exactly at multiples of 64,000 ms. Its quirks come from a list of 16, at most one per zone (head, chest, arms, legs), and every one is drawn in every pose (`src/client/quirkdraw.ts`). Side-on, the body is nearly one thin line; the skull, the number card and the quirks keep their size. At the start of each set there is a three-second entrance (dark, a silhouette, "Entry number 13...", the exposure light, the card pinned; tap to skip; the microphone can be taken during it; the number may be spoken if the browser has speech synthesis and sound is on). In the last second before a pose changes the plate calls the next pose in large letters.

**The monsters.** The skeleton is the star, but not alone: `kindFor(arena, set)` (`src/shared/kinds.ts`) makes about half of the sets the skeleton and the rest a mummy, a werewolf or a made monster, never the same monster twice in a row. A visitor's first entry is not treated in a special way: whatever the clock says is on stage. Each kind has the flaw a bodybuilding contest marks down (wrapped, furry, borrowed muscles) and its look through the X-ray (`src/client/monsterdraw.ts`): the mummy's layered wrapping and trailing ends, the werewolf's wolf skull, tail bones, claws and fur haze with tufts, the monster's mismatched arms, seams and bolts. Names, death lines, eight quirks each and smug lines are in `src/copy/monsters.ts`. The judge is told the kind (a fifth field in the same data block), the roast is at the monster's own features, and a put-down of a person's body ("you fat hairy slob") gets a bite of 8 at most. `node eval/judge-eval.mjs --groups=mummy,werewolf,monster` runs only the three new eval groups.

**How to play.** Look at the card. Take the mic. Shout one call in five seconds, at the number ("Number 13, your ribs are a harp!"), at a quirk ("Nice tape job on the skull!") or back at its smug line. Beat the belt.

**The shout.** There is **one microphone** in the world: you hold it for at most 5 seconds, others queue, and while you hold it you **shout a bodybuilding call turned inside out**. In Japan the crowd shouts praise at bodybuilders ("Nice bulk!"). Here you praise-roast the skeleton for having no body: "Zero percent body fat... zero percent body!", "I can see through your back!", "Abs? That's a xylophone!". The skeleton gets prouder the harder it is roasted. Crowd calls at Japanese bodybuilding contests are the inspiration; praising thinness in a bodybuilding call is an existing comedy routine, and is not claimed here.

A judge scores the shout out of 100: **bite 45** (did it roast the boniness in an unexpected way; food and diet jokes score low; picking on this contestant can add up to 6) + **form 15** (does it sound like a bodybuilding call) + **fit 10** (does it fit the pose shown when you took the microphone and this contestant) + **volume 30** (how loud, measured on your device). If your score is **higher** than the belt's, the belt is yours. The belt keeps your name, your score and your shout; the hall of fame lists the past champions.

Spec: [`.kiro/specs/bone-classic`](../../.kiro/specs/bone-classic) (requirements in EARS form, a design with the free-plan arithmetic and correctness properties, tasks).

## The haunting stage: element, what it tells the player

The look has to do work. Each eerie element carries a fact of the game (requirements 18; the same table is in the root README).

| Element | What it tells the player |
|---|---|
| Bones rattle and the plate's exposure brightens while you shout | How loud you are |
| A strip of light along the plate's top edge burns down like a fuse; at the end the plate goes dark for a beat | The 5 seconds. Late means dark |
| A hard snap into the pose (about 120 ms, a small overshoot), the pose name stamped like a radiographer's label, a dry bone click; a tremble in the last second | The pose changed, and a new one is coming |
| The skull turns to face you and the jaw drops; while another holds the mic it faces away and the plate says "<name> is shouting" | It listens to you / someone else has the mic |
| The ribs light from the bottom up like a xylophone, one note per step, four groups, higher pitch for a higher score | Bite, form, fit and volume |
| A white flash, the old champion's name burning for a second, a belt of vertebrae clamping on with the new name and score; or a shrug and a point | The belt moved / it did not, and the number to beat |
| The skeleton turns its back and a red line is written across the plate | A late or moderated shout |
| Chest puffed and chin lifted, 0 to 100 | The belt's score |
| Small skulls along the bottom edge, jaws clacking | Who is here, and cheers |

Also: after about 6 seconds of idleness on the first screen the skeleton looks down at the button and points at it with one finger bone, then snaps back (at most three times, never after you pressed, only words with reduced motion). When the mic is yours and you stay silent for 2 seconds it cups a hand to its ear. It counts the queue on its finger bones. Tapping the skull three times makes the jaw clack out the first notes of the xylophone (a secret: not scored, not announced). Every error is a bone joke followed by the plain instruction (`copy/en.ts`, `trouble`; tested by `test/trouble.test.ts`).

Where the code is: the decisions are pure and tested (`src/shared/haunt.ts`, `src/shared/xylophone.ts`, properties P24 to P30); the drawing is `src/client/skeleton.ts`; the one animation loop is `src/client/plate.ts`; the generated sound is `src/client/sound.ts`. Animations write transforms and opacity only. With `prefers-reduced-motion` nothing shakes, flickers or flashes, and the same facts come as steady steps and text. Sound is off until the first tap, has a visible switch (remembered in `localStorage`), is silent while the microphone is open, and the game is fully playable without it.

## How the kit's operations map to it

| In the game | In the kit |
|---|---|
| Press "Take the mic" | `claim` on the baton `mic` (`policy: "queue"`, `maxHold` 5000 ms, `deliveryLease` 8000 ms). `received` with a fence, or `queued` with a place |
| The 5 seconds run out | `pass` by the holder on record, by the Durable Object's alarm or lazily at the next request: the head of the queue gets it as `delivered`, or it is released |
| The fence | The microphone's hop version. A shout carries it; arriving late or with another number, it is refused and never judged |
| A shout is scored | `pick` on the baton `belt`. The rule (`src/game/belt.ts`, `beltRule`) hands the belt over only when the score is strictly higher, and writes the hall entry in the same commit |
| The same shout sent twice | The same `idempotencyKey`: one judgement, one belt change, the first answer back |

The kit is not edited: the app is `payload`, a rule and a clock.

## A belt worth showing: eligibility, and starting the world again

**What may reach the belt.** A shout is scored as always (bite, form, fit, volume; the sum). But it may take the belt, and so be written to the hall of fame, only if it is *eligible* (requirements 20, `src/shared/eligible.ts`): at least 2 words and at least 8 letters after normalising; the judge says it makes sense as a call at the skeleton (the boolean `call` in its answer; the house judge uses a call form or a bone, pose, body-part, number or quirk word); and `bite + form + fit` is at least 12, so loudness alone never wins. A shout that is not eligible still shows its score, its four parts and the judge's line, plus a bone joke and one plain sentence ("it did not make sense as a call, so the belt stays"). It is not written to the hall or to the public record. Only the shouter's own page lists it, as `not entered: not a call` (kept in the arena object's memory, never the words, lost when the object is evicted).

**Nothing is fabricated.** There is no endpoint, option or script that writes a belt, a hall entry or a record line into the world arena. The world belt is written only by the eligibility rule from a voiced shout (a typed shout and the judge preview are refused in `world`). The arena takes its rule as a parameter only so that the belt's tests can use short fake shouts; `server.ts` and `apps/edge` never pass one (`test/world-closed.test.ts` reads their source to check it).

**Starting the world again (the reset procedure).** The world arena's Durable Object name includes a season, the Worker variable `WORLD_SEASON` (default `"1"`, which is the object the world has always had, `arena:world`). To give the world a clean belt, hall and record:

1. Edit `apps/edge/wrangler.jsonc`: raise `"WORLD_SEASON"` under `vars` (for example `"1"` to `"2"`; letters, digits and dashes, up to 16 characters; anything else counts as `"1"`).
2. Deploy (`wrangler deploy` in `apps/edge`, run by the owner).
3. Check: `curl "https://one-baton-kit.one-baton-edge.workers.dev/api/state?me=check"` shows `belt` as the house skeleton with score 0 and version 0, an empty `hall` and an empty `record`.

The old season's object keeps its data and is simply not read any more (nothing is deleted, no migration is needed). Named arenas (`?arena=<id>`) have no season and are not affected. The page shows nothing about seasons. The Node host reads the same from the environment variable `WORLD_SEASON` (for example `WORLD_SEASON=2 node server.ts`), and a restart of the Node host also starts the world again, since its state is memory.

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

The prompt also carries the contestant as data (`<contestant>number | name | quirks | smug line</contestant>`, every field cleaned and cut). "Fit" is fit to the pose and to this contestant; a shout that picks on the number, a quirk or the smug line can earn up to 6 more bite. The house judge matches the number and the quirks' keywords. The judge cache key includes the contestant.

`eval/judge-eval.mjs` sends 26 fixed shouts twice each to `POST /api/judge-preview` (not in the world arena; it changes no game state), against one fixed contestant for the whole run, and prints how steady the judge is. Four of the shouts pick on that contestant's number or a quirk (band: fit at least 6 and bite at least 25).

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
index.html            the page (a paper programme with the X-ray plate; the name field is the only text input)
server.ts             local server (Node, house judge only)
src/shared/           pure modules shared by the browser and the tests: poses (and the 64 s set), score, moderation, names, loudness, poll, params, challenge, haunt, xylophone, contestant, quirks, entrance
src/client/           the page: main, plate (the animation loop), skeleton (SVG), quirkdraw (quirks, props, acts, the card), sound (generated, and speech), api, voice (recognition and loudness)
src/copy/en.ts        all the wording of the page; src/copy/cast.ts the skeleton's words (names, death lines, smug lines, quirks); src/copy/monsters.ts the mummy's, the werewolf's and the monster's
src/judge/            prompt, parse (untrusted output), house judge, judge (AI, cache, budget, fallback)
src/game/             mic (queue baton), belt (pick baton), arena (state, take, shout, record, audience), storage
src/http/api.ts       the request logic: (method, path, query, body) -> (status, json), shared with apps/edge
test/                 vitest + fast-check: the invariants B1 to B6 and properties P1 to P30
e2e/play.mjs          headless Chrome with typed shouts, only in an arena it names itself (e2e-<random>, never world)
eval/judge-eval.mjs   the judge's steadiness
```

## End to end

```sh
node server.ts &                                            # or: wrangler dev in apps/edge
node e2e/play.mjs --base=http://127.0.0.1:5174              # needs Google Chrome
```

It opens `/?arena=e2e-<random>`, skips the preface, checks that the plate shows the three how-to steps and an example and that the skull and the 22 rib keys are drawn, the red line of refusal on the plate for a late shout, presses "Take the mic" with `?say=`, checks the score, the four parts and the judge's line, the belt moving to the name, the challenge link and its target, a second visitor with a lower score (the belt stays) and a third with a higher one (it moves), a late shout refused, no console errors, and no sideways scroll at 390 and 1280 wide. It may be pointed at the public site: it never plays in `world`.

## Tag team: one device, two people

**In three lines.** (1) Tap "Start the show" and choose your monster; the athlete stands where the camera sees the upper body (the feet may be out of the picture), the caller stands by the phone. (2) Three calls: the head judge calls a pose, the athlete holds it, the caller takes the mic and shouts a roast at the monster. (3) The crowd reacts before the number, then a head judge easily swayed by the crowd announces five places.

**Status.** Tests, the end-to-end script and the smoke test pass on the Node host, `wrangler dev` and production (a fake camera, a still photo, was used). **Not verified on a real phone**: the camera in a phone's browser, the speed of the pose model on a slow device, the large type from two or three metres, and a plate the height of a phone with its browser bars.

Tap "Start the show" in the header, choose a monster (skeleton, mummy, werewolf, monster). Five stand on the plate: yours and four rivals. The ATHLETE stands in front of the camera and poses; the CALLER holds the same device's microphone and shouts. Three pose calls (about 40 seconds): the head judge calls a pose, the athlete holds it (the best match held for about a second is the pose score, 0 to 100), and the caller shouts at the player's monster (the call score is today's score, the belt rule is unchanged). The crowd reacts before the number appears. Then a head judge who is easily swayed by the crowd announces the five places.

- **The camera** is used only to find the athlete's joints, on the device (MediaPipe pose estimation in the browser). The picture is never shown, drawn to a canvas, recorded or sent; only joint numbers exist, and they stay in the page. The server receives one pose score (a number). The pose estimator's files are served from this site (`/vendor/`), never from a third party. If the camera is refused or missing, or the model does not load, the page says so and the game goes on without it.
- **Switching the camera off**: `TAG_CAMERA=off` (the variable in `apps/edge/wrangler.jsonc`, or the environment variable on the Node host) and the camera option is not offered at all.
- **What is staged**: the four rivals' totals. They are made up for the show (inside a plausible range), labelled "rivals' scores are part of the show", and never written to the hall, the belt or the record. Only your real numbers can enter the belt, by the same rule as before.
- **Fetching the pose estimator** (once, needs a network): `bash scripts/build-site.sh` (it also feeds `scripts/build-edge.sh`).
- **Without a camera**, in an arena other than `world`: `/?arena=test&pose=auto&acc=80&say=Nice%20fur!%20The%20razor%20gave%20up!&loud=60`, press "Start the show", choose a kind, and press "Take the mic" during a call. `pose=auto` feeds synthetic landmarks that perform each called pose with accuracy `acc` (0 to 100); the record marks it `simulated pose (test)`. It is refused in `world`.

More on the tag team:

- **The camera does**: find the athlete's joints on the device and move the player's monster with them. The round starts after one second of the whole body or three seconds of the upper body; with the legs out of the picture the pose is scored from the arms alone, and the plate and the placing say so. **The camera does not**: show, record, keep or send a picture (only a pose score, a number, goes to the server with a shout).
- **A camera that is refused or missing**, or a pose model that does not load: the plate says so with a monster joke and plain words, and the show goes on by itself: the monster strikes each pose, only the calls count.
- **Staged**: the four rivals' totals (labelled "rivals' scores are part of the show"; never stored). **Real**: your pose scores and call scores, and only your call scores can reach the belt, by the same rule as before.
- **`TAG_CAMERA=off`** (the variable in `apps/edge/wrangler.jsonc`, an environment variable on the Node host) removes the camera option; the show still works without it. **The "best call" ribbon for a shout aimed at a rival was not built.**
