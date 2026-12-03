# Lend your face to the faceless ghost

> **Archived.** This was sample 1 of One Baton Kit. It was replaced at `/` by [Bone Classic](../../apps/bone-classic), which needs no camera and no model download. The ghost stays here, in the workspace, so its tests still run and its rules are kept (`corepack pnpm --filter @one-baton/noppera test`). It is off the routes of `apps/edge` and `apps/host`; its Durable Object class stays bound in `apps/edge` so that nothing it stored is deleted. Run it alone with `node server.ts` from this folder (it needs `./scripts/build-site.sh` first). Paths below that say `apps/noppera` mean this folder, `archive/noppera`.

It runs locally (below). Until it was archived it also ran on the public Worker (`apps/edge`, one Durable Object for the ghost).

There is one ghost in the world, and it has no face of its own. It wears the funny face of the last person who caught it.
Copy that face well enough and the ghost is yours: lend it your own funny face and send it on.
Everyone who fails to copy your face is a point for you.

The ghost is handed over with `@one-baton/kit` (`policy: "pick"`): it never exists twice and never disappears.

## Run

```sh
./scripts/build-site.sh                      # once, from the repo root: fetches the face model and the MediaPipe wasm into dist/site
corepack pnpm install
corepack pnpm --filter @one-baton/noppera dev   # http://localhost:5173/
```

Two browser windows can play two people: open `http://localhost:5173/?me=a` and `http://localhost:5173/?me=b`.
The screen is in English or Japanese: `?lang=en` or `?lang=ja`, else Japanese for a Japanese browser and English for everything else.
All wording lives in `src/copy/ja.ts` and `src/copy/en.ts`; names and cities are stored as codes (`handle:3`, `sample:nairobi:2`) and become words on screen.
State is kept in memory and is gone when the server stops. `NOPPERA_THRESHOLD=50` changes the score needed (default 60).

## Rules

- One person gets three tries per holder. A fourth is refused by the server and writes nothing.
- The holder's score is the number of people turned away: those who used all three tries and never made it.
  The try count and the score are written in the same transaction as the try itself.
- A copy at or above the threshold takes the ghost. The old face is dropped at once.
  The new holder has ten minutes to lend a face; after that the ghost wears the face they took it with.
- No camera: seven sliders (brow, eyes, gaze, mouth corners, lips, mouth opening, head turn) make a face by hand.
  A hand-made try is scored against what the sliders can express of the target, and needs 10 more points.
  The switch is automatic when the camera is refused, missing, or sees no face. `?nocam` starts that way.
- Scores are computed on the server from the stored face. A request that carries its own score is refused.

## One person, three minutes

Copy the first face, take the ghost, lend your face, then press "Fast-forward (demo)" ("早送りで見る（デモ）" in Japanese).
A separate demo ghost (`demo-…`, on a fast clock) wears your face: three sample visitors fail and are turned away,
a fourth takes it, your row appears in the table of past holders, and "Go take it back" lets you take it back.
The real ghost is not touched by any of this.

## Scores for choosing the threshold

Every settled try appends one line to `dist/noppera/attempts.jsonl` (git-ignored) and shows in `GET /api/attempts`:
the score, the limit, passed or not, camera or sliders, and whether the person was really copying
(the checkbox in the "Show the numbers" panel, which only appears with `?debug` in the address, marks "not copying"). No face numbers and no ids are kept.

## What is stored and sent

A face is 57 numbers (51 blendshapes and 6 head directions, each 0..255), measured from the person's own resting face.
The camera image is never shown, stored or sent. The server refuses anything that is not exactly those 57 bytes.

## Files

| Path | What it holds |
|---|---|
| `src/face/pose.ts` | The 57 channels, reading to pose, encode and decode |
| `src/face/match.ts` | `matchScore(target, attempt)`: 0..100, pure |
| `src/face/sliders.ts` | Seven sliders to a pose and back |
| `src/game/rule.ts` | The rule for one try: three tries, turned away, taking the ghost, the ten-minute stand-in face |
| `src/game/game.ts` | The game on top of the kit: try, lend, view |
| `src/copy/` | `ja.ts` and `en.ts` (every word on screen, same shape), `who.ts` (name codes), language choice |
| `e2e/solo.mjs` | The one-person walk-through in headless Chrome, in either language |
| `src/client/` | Camera (MediaPipe in the browser), the mask, sliders, the screens; `hold.ts` (the one-second hold), `sound.ts` (the score as sound), `ink.ts` (the weight of the ink) |
| `server.ts` | Local server: static files, and the API on top of the kit with an in-memory store |
| `test/` | Property tests for the score and the pose, and the rule on the kit |

## Checking with a URL

Add `?debug` to the address: only then does the "Show the numbers" ("数値を見る") panel appear at the bottom, with the live numbers. Without `?debug` the panel is hidden. `?dg=cpu` forces the CPU tracker.
`?rest=zero` measures from an empty face instead of your own resting face (for checking with a still picture as the camera).

## Walk-through check (headless Chrome)

With the server running (`PORT=5199 node server.ts`), run `node e2e/solo.mjs --lang=en --base=http://127.0.0.1:5199` (or `--lang=ja`; `corepack pnpm --filter @one-baton/noppera e2e` uses port 5173).
It needs Google Chrome and no camera, and in English it fails if any Japanese character appears on the page or in the title.
It also checks that the page does not scroll sideways at 390 px and at 1440 px.

**It takes the real ghost** on the server it runs against: it copies the face, sends its own face off and starts the demo.
So it refuses any `--base` that is not `localhost` or `127.0.0.1`, with a message saying so. Do not point it at the public site.
Only if you mean it, add `--allow-remote` (for example against your own `wrangler dev` on another machine, or a deployment you can reset).

## Playing with your eyes closed

- **Held for one second, it sends itself.** While a try runs, if the live score stays at or above the limit (60 by camera, 70 by sliders) for one continuous second, the try goes out by itself with the best frames of that second. A dip restarts the second. The "Try it" button stays; the two cannot make two attempts. (`src/client/hold.ts`)
- **Lending by itself.** After "Pick your face", three beeps count 3, 2, 1, then the face is captured over 1.5 seconds. A face that is too weak says so and the count starts again. "Send it off" still works by hand.
- **The score as sound.** One tone rises from 220 Hz (score 0) to 880 Hz (score 100); at or above the limit an octave is added, so you can hear the line. A short rising sound for "taken" and a falling one for "not enough". All of it is Web Audio, made in the page (`src/client/sound.ts`): nothing is recorded, no sound file is loaded, no microphone is used. iOS needs one tap first, and the first tap on the page does it. The "Sound: on / off" word at the top is remembered in `localStorage`. Without Web Audio the game is silent and still works.

## The look

Washi paper (an off-white with a faint grain made by an inline SVG noise), one ink (sumi), system serif fonts only (Mincho for Japanese, old-style serifs for Latin), no web font and no request to a third party. Red is kept for refusals alone. The ghost's face is drawn in ink and fills the first screen, and the strokes of the face you make get thicker as the score rises (`src/client/ink.ts`), with a step at the limit.
