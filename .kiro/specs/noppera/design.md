# Design Document: The Faceless Ghost (Noppera)

## Overview

- One ghost = one token of the kit (`tokenId: "noppera"`, `policy: "pick"`). That there is always one holder, and that only one person can take it even when a scramble happens at the same time, is guaranteed by the kit core as it is
- A face is 57 numbers. Scoring, strength, and the sliders are pure functions, and the server and the browser use the same code
- The rule for one try (up to 3 tries, turned away, take, the 10-minute stand-in face) is the pure function `attemptRule`, called inside the kit's decision. The counts, points, notices, and the record of past holders are committed in the same single write as the try
- It runs locally (`server.ts`, store in memory, gone when the server stops) and on the public Worker (`apps/edge`: one Durable Object per ghost token, see `.kiro/specs/hosting`). The request logic is `src/http/api.ts` on both
- The page for a public address: the footnote says the ghost is one for everyone who opens the page and that only numbers leave the device (no statement about a local demo); one line under the main instruction tells a first-timer what "Copy it" does (the camera opens, the picture stays on the device, a tone rises with the score, 60 held for one second takes it); the tuning panel ("Show the numbers" and the "not copying" mark) is hidden unless the address has `?debug`; a footer says "Built on One Baton Kit" and links to `/baton` (the other sample)

## Architecture

```
 Browser (apps/noppera/src/client)                         Server (apps/noppera/server.ts)
 ┌──────────────────────────────┐                        ┌──────────────────────────────────────────┐
 │ camera.ts  MediaPipe → RawFace │                        │ POST /api/attempt  check the shape (57 bytes) │
 │ pose.ts    diff from rest → 57 │ ── 57 bytes only ──▶   │   game.attempt → kit.pick(rule = attemptRule) │
 │ match.ts   match score, live   │                        │      matchScore inside rule (vs the stored face) │
 │ sliders.ts 7 sliders, no camera│ ◀── score, tries left ─│      appWrites: counts, turned away, reign, notices │
 │ mask.ts    the mask (SVG)      │                        │ POST /api/wear     game.wear → kit.arrange    │
 └──────────────────────────────┘                        │ GET  /api/state    game.view                  │
                                                           │ BatonStore = memoryStore                      │
                                                           └──────────────────────────────────────────┘
```

There is no build step. `node server.ts` serves the screen and the API, and the browser gets `src/*.ts` with only the types stripped.

The kit's `pick` takes only integers as input, so the challenger's pose is carried by a rule built for each request, `attemptRule(token, { pose, src, name }, threshold)`; the kit is built with that rule and `pick` is called. The rule stays a pure function, and on every retry it scores again against the target face stored at that moment.

## Components and Interfaces

### Pose (`src/face/pose.ts`)

- 57 channels = 51 MediaPipe blendshapes (excluding `_neutral`) + 6 head-turn values (turn left or right, up or down, tilt left or right; positive and negative go in separate channels)
- `toPose(face, rest)`: for expressions, `(value − resting) ÷ max(0.25, 1 − resting)` clipped to 0 to 1 and scaled to 0 to 255. For the head, the difference from the resting face is capped at 0.6 radians
- `encodePose` / `decodePose`: 57 bytes <=> 76 base64 characters. `decodePose` returns `null` for anything other than exactly that shape
- `medianPose`: the median over several frames (throws away the noise of a single frame)

### Match score (`src/face/match.ts`)

`matchScore(target, attempt)`: for each channel, it adds up, with weights, "movement present in both" and "movement present in either", and

```
match score = round(100 × (Σ w·min(t, a') + 0.25) ÷ (Σ w·max(t, a') + 0.25))
```

- A value below 0.06 counts as "not moving". `a'` is the imitated value pulled toward the target by 0.1 (tracking jitter is not penalized). It is not pulled for a part that is not moving at all (so the resting face gets no free points)
- Weights: `jawOpen` and the 6 head-turn channels are 2; `eyeBlinkLeft`, `eyeBlinkRight`, `mouthPucker`, `mouthFunnel`, `browInnerUp`, and `cheekPuff` are 1.5; gaze (the 8 `eyeLook*` channels) is 0.5; everything else is 1
- A channel where neither side is moving does not affect the score. So trying a big funny face with a resting face gives a few points, and the same face gives 100
- `strength(pose) = Σ w·value`. A face that can be put on the ghost has 1.5 or more
- `partReport(target, attempt)`: the part (brows, eyes, gaze, mouth, cheeks, head turn) that lost the most, and the part that matched well

### Sliders (`src/face/sliders.ts`)

| Slider | + side | − side |
|---|---|---|
| Brows | browInnerUp | browDown left and right |
| Eyes | eyeWide left and right | eyeBlink left and right |
| Gaze | look to the right of the screen (eyeLookOutRight, eyeLookInLeft) | look to the left |
| Mouth corners | mouthSmile left and right | mouthFrown left and right |
| Pucker / purse | mouthPress left and right | mouthPucker |
| Mouth open (0 to 1) | jawOpen | — |
| Head turn | headTurnRight | headTurnLeft |

`sliderPose(sliders)` makes the 57 numbers, and `slidersFrom(pose)` goes back. `sliderView(pose) = sliderPose(slidersFrom(pose))` is "the part of that face that the sliders can express". A slider try is compared against this.

### The rule for one try (`src/game/rule.ts`)

What is inside the `PickRule` that `attemptRule(token, input, threshold)` returns:

1. Decide the current target face: if `open`, `target`. If `arranging`, turn the try away with "no face" before the deadline, and use `provisional` after the deadline
2. For a slider try, turn the target face into its `sliderView`. If its strength is below 0.5, turn the try away (the try count does not go down)
3. If this person's count for this reign is 3, turn the try away
4. Score with `matchScore`. The threshold is `threshold` (+10 for sliders)
5. It reached: `handover: true`. Set `payload` to `{ reign + 1, owner: challenger, phase: "arranging", arrangeBy: now + 10 minutes, target: null, provisional: the imitated face }`. With `appWrites`, close the previous reign, create the new reign, and write a "taken" notice for the previous holder
6. It fell short: `handover: false`, and `payload` stays as it is. With `appWrites`, +1 on the count. On the 3rd try, +1 on the reign's number of people turned away, and write a "turned away" notice for the holder

To turn a try away, it throws an exception. The kit writes nothing (`RULE_REJECTED`).

### The flow (`src/game/game.ts`)

`createGame({ store, now, threshold })` is the entry point used by both the server and the tests.

- `attempt(token, participant, input, key)`: if there is a recorded result, return it (a resend). If not, read and `pick`. If it collides with someone else's write (`CONTENDED`), re-read and try again with the current target face. If turned away, return the reason (`holder`, `no-face`, `no-tries`, `cannot`, `taken`)
- `wear(token, participant, face, key)`: check the strength, and if the sender is the holder, set the target face with `arrange`
- `view(token, participant)`: return everything the screen needs (the target face, tries left, the number of people turned away, notices, past holders)

### API (`server.ts`)

| Method | Path | Content |
|---|---|---|
| GET | `/api/state?me=&token=` | the result of `view`, plus `token`, `demo` (whether it is a demo token), `holders` (the total number of holders), and `myName` (the code of one's own nickname) |
| POST | `/api/attempt` | `{ me, key, pose, src, token?, mimic? }`. Rejects any other key |
| POST | `/api/wear` | `{ me, key, pose, src, token? }`. Rejects any other key |
| POST | `/api/demo/start` | `{ me }`. Only when the real holder has already set their face, it creates `demo-<me>-<n>` and starts the fast-forward |
| GET | `/api/attempts` | the score log (no face numbers, no ID) |

The participant ID (`me`) is a random string made by the browser (alphanumerics, `_`, and `-`, up to 64 characters), and it is not authentication. The numbers from a device can be forged. That is a trade-off made for the demo.

URL parameters for checking: `?me=` (set the participant ID; try two people on one machine), `?lang=`, `?nocam`, `?dg=cpu` (face tracking on the CPU), `?rest=zero` (measure from zero without capturing a resting face; for checks that use a still image as a fake camera). The resting face is reused while the page stays open, and can be captured again with "Re-measure my resting face". "Show the numbers" at the bottom of the screen is for tuning.

### Screen (`src/client/main.ts`)

It shows these states in turn: look -> copy (camera or sliders) -> judgment -> arrange your own face -> holder. The camera opens only on a tap, and stops when the try ends or the page is hidden. The wording lives only in `src/copy/ja.ts` and `en.ts`.

### Playing with closed eyes (`src/client/hold.ts`, `sound.ts`, `ink.ts`; Requirement 13)

Three pure functions carry the decisions, and the screen only calls them. None reads a clock: the time is an argument.

- `holdStep(state, at, score, limit)` returns `{ state, fire }`. The state is `{ since, fired }`. A score below the limit (or NaN) clears `since`. A score at or above it sets `since` to `at` if it was empty. When `at - since >= 1000`, it fires once and the state becomes `fired`, which never fires again. `main.ts` feeds it one sample per camera frame (about 25 a second), and for the sliders one per 100 ms from a timer, because a slider changes only when it is moved. A frame with no face is fed as score 0.
- One gate per try, `claim()`: the first of the hold and the button to call it gets `true`, and the other gets `false`. The button claims after its countdown. So there is one request per try, whatever the order. `stopInput()` also stops a countdown that is still running, so the button's countdown cannot write over the result.
- The pose sent by the hold is the median of the five best-scoring frames inside the run that fired. The server scores it as it scores any try (Requirement 2.4); the client's score only decides when to send.
- Lending by the camera: after the camera is ready, `autoLend` plays the beeps 3, 2, 1 (900 ms apart, shown in `#msg`), collects the poses for 1500 ms, and takes their median. If `strength` is below the minimum it says "That's a blank face" and starts again. Any press of a button, or leaving the page, cancels it (a token that `stopInput` and the buttons bump).
- `toneFor(score, limit)` returns `{ freq, timbre }`. `freq = 220 · 2^(2·clamp(score, 0, 100)/100)` (an exponential, so equal steps sound equal: 220 Hz at 0, 880 Hz at 100). `timbre` is `"bright"` when `score >= limit`, else `"soft"`. `createSound()` wraps Web Audio: one sine oscillator for the tone, and a second oscillator one octave up whose gain is raised when the timbre is bright; short envelope beeps for the countdown, "taken" (three rising notes) and "not enough" (two falling notes). It creates the `AudioContext` on the first tap and resumes it there. With no `AudioContext`, or with the sound switched off, every call does nothing. The switch is kept in `localStorage` under `noppera.sound`.
- `inkFor(score, limit)` returns `{ width, tone }`: width from 1 to 5.5 over the score, plus a step of 1.5 at the limit (7 at 100); tone from a light grey (170) to near black (24). The mask uses it for its strokes (CSS variables `--w` and `--tone` on the SVG), and the score figure for its text stroke.

### The look (`index.html`, `src/client/mask.ts`; Requirement 14)

- One stylesheet in `index.html`. Variables: `--paper: #f3eee2`, `--ink: #1b1915`, `--mute: #57514a` (6.9:1 on the paper), `--red: #9c1f1d` (6:1; only for refusals). The grain is a data-URI SVG `feTurbulence` as `background-image` at about 6% opacity. No other file is loaded for the look.
- Fonts: the Mincho stack first for `lang=ja`, and the old-style Latin faces first for `lang=en` (Japanese characters still fall to the Mincho faces), all system fonts.
- Layout: a header (title, one line about the world, the sound switch), then the stage with the mask(s), then the message, the gauge and the buttons. At 900 px and more the stage is the left column and the text the right. Below that they stack, and the mask is limited to about 56% of the viewport height so that the message and the first button are on the first screen of a phone.
- The mask is drawn in ink: an outline for the head, strokes for brows, nose and mouth, filled eyes. The head's lean is a rotation inside the SVG (not of the element), so the page never gets wider.
- Buttons: the main one is a 2 px ink rectangle in bold; the others are underlined words with a 44 px tall touch area.
- `/baton` (`apps/edge/src/router.ts` `batonHelp`) gets the same variables and fonts, inline, with its content unchanged.

### The check script (`apps/noppera/e2e/guard.ts`; Requirement 15)

`isLocalBase(base)` parses the URL and is true only for the host `localhost` or `127.0.0.1`. `solo.mjs` calls it before starting a browser, and exits with a message unless `--allow-remote` is given.

## Data Models

```ts
interface Face { t: string; src: "cam" | "slider" }       // t is 57 bytes in base64

interface GhostPayload {                                   // the token's payload
  reign: number;                                           // which reign
  owner: string; ownerName: string | null;                 // ownerName is the nickname code (such as "handle:3")
  phase: "open" | "arranging";
  arrangeBy: number | null;                                // the deadline to set the face
  target: Face | null;                                     // the target face
  provisional: Face | null;                                // the stand-in face (the face imitated when taking it)
}
```

App records (written with the kit's `appWrites`. Keys start with `<token>:`):

| Key | Value |
|---|---|
| `<token>:reign:<n>` | `{ who, turnedAway, from, to, stealScore }`. No face numbers |
| `<token>:try:<n>:<participant>` | `{ count, best }` |
| `<token>:inbox:<participant>` | an array of notices (at most 20). `{ kind: "turned" \| "stolen", who, score, at, turnedAway }` |

The score log (`dist/noppera/attempts.jsonl`, not committed): `{ at, demo, src, score, limit, passed, triesLeft, mimic }`.

## Correctness Properties

The properties are in `apps/noppera/test/*.pbt.test.ts` (only Property 12 is in `test/copy.test.ts`). fast-check, and the number of runs can be changed with `PBT_RUNS`.

### Property 1: Score range and full marks

*For any* two faces, the match score is an integer from 0 to 100. The same face against itself is 100. If every channel is within the tolerance, it is 100.

**Validates: Requirements 2.2, 2.4**

### Property 2: A resting face does not pass

*For any* face strong enough to be put on the ghost, the score of a try with a resting face is below 20. A face whose moving parts are all different is below 30.

**Validates: Requirements 2.5, 5.3**

### Property 3: Moving closer never lowers it

*For any* target face and imitated face, moving one channel closer to the target does not lower the score. Adding a strong movement the target does not have lowers it, and dropping a strong movement the target has lowers it.

**Validates: Requirements 2.2, 2.6**

### Property 4: Only numbers go into the face numbers

*For any* input (a broken reading, a string, NaN), the face numbers are exactly 57 integers from 0 to 255. `decodePose` rejects anything that is not the fixed shape of 57 bytes. A resting face itself becomes a blank face, whatever the person's features are.

**Validates: Requirements 11.4, 11.10**

### Property 5: Sliders and the 57 numbers correspond

*For any* slider values, turning them into the 57 numbers and back returns the original values. Each slider moves only its own channels, by the same value left and right. For any face, the part the sliders can express can be built exactly with the sliders (100 points).

**Validates: Requirements 6.3, 6.4**

### Property 6: The off part

*For any* face made with the sliders, moving just one slider to break it returns that part as the "most off part". The same face returns nothing.

**Validates: Requirements 2.6**

### Property 7: Matches a simple model

*For any* sequence of tries (hits and misses, camera and sliders), arranging a face, and time passing, the holder, which reign it is, the target face, the tries left, and the number turned away per reign match a simple model. A try that is turned away (by the holder themselves, no face, a 4th try) writes nothing. A try that fell short changes neither the holder nor the target face. There is always exactly one open reign.

**Validates: Requirements 2.7, 2.9, 3.1, 3.3, 3.4, 4.1, 4.4, 4.5, 5.4, 5.5, 5.6, 9.1**

### Property 8: Up to 3 tries

*For any* tries thrown at the same time, one person can commit at most 3 tries against the same holder, and the 4th and later are turned away. The number turned away equals the number of people who used up all 3 tries.

**Validates: Requirements 2.7, 3.1, 3.3**

### Property 9: A crash or a resend does not double count

*For any* sequence of tries mixing crashes before and after commit and spurious conflicts, resending with the same key counts neither the tries nor the number turned away twice.

**Validates: Requirements 3.2**

### Property 10: Even if they arrive together, only one takes it

*For any* 2 to 5 people who reach the threshold at the same time, the holder changes exactly once, and the others are turned away.

**Validates: Requirements 4.6**

### Property 11: The 10-minute rule

*For any* elapsed time, before 10 minutes after the take there is no target face, and tries are turned away without using up a try. After 10 minutes, the face imitated when taking it becomes the target face. The previous holder's face, from the moment of the take, remains nowhere in the stored `payload`, the past holders, or the notices.

**Validates: Requirements 1.4, 4.4, 5.5, 5.6**

### Property 13: A hand-made try

A slider try can fall short, by the 10 extra points of threshold, even at a closeness that would pass with the camera. A try against a face that has almost no part the sliders can express is turned away, and the tries do not go down.

**Validates: Requirements 6.4, 6.5**

### Property 14: Notices

For a challenger who fell short all 3 times, and for a challenger who took the ghost, one notice each is written for the holder (the nickname code, the score, the number turned away). A notice has no face numbers.

**Validates: Requirements 8.1, 8.2, 8.4**

### Property 12: Wording

The Japanese and English strings have the same keys, and the English has no Japanese characters. Every nickname code turns into text in both languages. The new strings (`auto`, `sound`) exist in both languages, and the over/under line texts name the limit.

**Validates: Requirements 10.1, 10.2, 10.3, 13.11, 14.9**

### Property 15: Held for one second (`test/hold.pbt.test.ts`)

*For any* sequence of timestamped scores (time never going back) and any limit, folding `holdStep` over it fires at most once. It fires exactly when some run of consecutive samples, all at or above the limit, spans 1000 ms or more, and it fires at the first sample where that is true. A sequence with no such run never fires. A dip below the limit restarts the second: two runs of under 1000 ms each, split by a dip, never fire. Once fired, no later sample fires again.

**Validates: Requirements 13.1, 13.2, 13.3**

### Property 16: Score as sound (`test/sound.pbt.test.ts`)

*For any* score (also outside 0 to 100, and NaN) and any limit, `toneFor` returns a frequency inside 220 Hz to 880 Hz. The frequency never falls as the score rises. The timbre is "bright" exactly when the score is at or above the limit, and "soft" otherwise, so the timbre changes exactly at the limit.

**Validates: Requirements 13.6**

### Property 17: Weight of the ink (`test/ink.pbt.test.ts`)

*For any* two scores and any limit, the stroke width never falls as the score rises, and the grey tone never gets lighter. At the limit the width steps up by at least a visible amount over the score just below it. The width at 100 is greater than at 0, and values outside 0 to 100 or NaN are clamped.

**Validates: Requirements 14.7**

### Property 18: The check script refuses a remote base (`test/e2e-guard.pbt.test.ts`)

*For any* base URL whose host is not exactly `localhost` or `127.0.0.1` (a look-alike such as `localhost.example.com`, a user-info trick such as `http://localhost@example.com`, or a query that only mentions localhost), `isLocalBase` is false. For any port and path on those two hosts it is true. A string that is not a URL is false.

**Validates: Requirements 15.1**

## Error Handling

| Situation | The server's reply | The screen |
|---|---|---|
| Face numbers in the wrong shape, an extra key, a claimed score | 400 `bad request` | (cannot happen from the screen) |
| A try by the holder themselves | 409 `holder` | "You hold it now" |
| Arranging in progress / taken by someone just before | 409 `no-face` / `taken` | "One step too late. <nickname> took it first." (the nickname is `state.ownerName` after the refresh, through `whoText`) |
| A 4th try | 409 `no-tries` | "You can't try this holder again" |
| A face the sliders cannot express | 409 `cannot` | "Sliders can't make this face" |
| Sending off a weak face (checked before whether the sender is the holder) | 422 `too-plain` | "That's a blank face" |
| A non-holder sends off a face | 409 `not-holder` | "Couldn't send it off" |
| Too busy and the re-read limit was reached | 409 `busy` | "Busy right now" |
| Camera denied, broken, or no face found | — | show the reason and go to the sliders |

## Testing Strategy

- **PBT**: the properties above. `corepack pnpm --filter @one-baton/noppera test`. It runs from the hook on every save
- **Break it and check**: the rule and the sliders were broken 10 ways, and we checked that the tests detect all of them (removing the limit of 3 tries, adding points on every failure, keeping the previous face, ignoring the deadline, and so on)
- **End-to-end check**: `apps/noppera/e2e/solo.mjs`. In headless Chrome, with the camera denied, it runs through the switch to the sliders -> take -> a weak face is turned away -> send it off -> fast-forward -> turn someone away -> be taken from -> take it back, in Japanese and in English. In English, it checks that no screen contains Japanese characters
- **Acceptance criteria not turned into properties**: the display and the operations on the screen (Requirements 1, 2.1 to 2.3, 4.2, 5.1, 5.2, 6.1, 6.2, 7, 12) are checked by the end-to-end check (e2e) and by eye. The camera path (2.1, 2.8, 11.3, 11.6) is checked only by hand with a fake camera
- **Eyes closed and the look** (Requirements 13, 14): the decisions are Properties 15 to 17. The sound itself, the beeps, the layout at 390 px and 1440 px, the contrast and the real phone are checked by the owner in a browser (the list is in tasks.md, task 16). `e2e/solo.mjs` also checks that the page does not scroll sideways at 390 px and 1440 px
- **Not verified**: real faces (the threshold values, left and right of the mask, the sign of the head turn). Safari on iPhone. The fake camera is only a still face photo
