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

## What is stored and sent

A face is 57 numbers (51 blendshapes and 6 head directions, each 0..255), measured from the person's own resting face.
The camera image is never shown, stored or sent. The server refuses anything that is not exactly those 57 bytes.

## Files

| Path | What it holds |
|---|---|
| `src/face/pose.ts` | The 57 channels, reading to pose, encode and decode |
| `src/face/match.ts` | `matchScore(target, attempt)`: 0..100, pure |
| `src/game/rule.ts` | The kit's pick rule: who gets the ghost, who gets a point |
| `src/client/` | Camera (MediaPipe in the browser), the mask, the four screens |
| `server.ts` | Local server: static files, and the API on top of the kit with an in-memory store |
| `test/` | Property tests for the score and the pose, and the rule on the kit |

## Checking with a URL

`?debug` is not needed: open "数値を見る" at the bottom for the live numbers. `?dg=cpu` forces the CPU tracker.
`?rest=zero` measures from an empty face instead of your own resting face (for checking with a still picture as the camera).
