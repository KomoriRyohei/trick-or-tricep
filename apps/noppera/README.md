# Lend your face to the faceless ghost (local demo)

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

One Mac can play two people: open `http://localhost:5173/?me=a` and `http://localhost:5173/?me=b` in two windows.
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

Copy the first face, take the ghost, lend your face, then press "早送りで見る（デモ）".
A separate demo ghost (`demo-…`, on a fast clock) wears your face: three sample visitors fail and are turned away,
a fourth takes it, your row appears in the table of past holders, and "もう一度奪いに行く" lets you take it back.
The real ghost is not touched by any of this.

## Scores for choosing the threshold

Every settled try appends one line to `dist/noppera/attempts.jsonl` (git-ignored) and shows in `GET /api/attempts`:
the score, the limit, passed or not, camera or sliders, and whether the person was really copying
(the checkbox under "数値を見る" marks "not copying"). No face numbers and no ids are kept.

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
| `src/client/` | Camera (MediaPipe in the browser), the mask, sliders, the screens |
| `server.ts` | Local server: static files, and the API on top of the kit with an in-memory store |
| `test/` | Property tests for the score and the pose, and the rule on the kit |

## Checking with a URL

`?debug` is not needed: open "数値を見る" at the bottom for the live numbers. `?dg=cpu` forces the CPU tracker.
`?rest=zero` measures from an empty face instead of your own resting face (for checking with a still picture as the camera).
