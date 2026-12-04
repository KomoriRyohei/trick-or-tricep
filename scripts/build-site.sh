#!/usr/bin/env bash
# Fetch what the Faceless Ghost needs in the browser into dist/site.
# The MediaPipe runtime (wasm) and the face model are fetched once here and then
# served from our own origin, so the page never asks a third party for them.
set -euo pipefail
cd "$(dirname "$0")/.."
MP_VERSION="0.10.14"
MODEL_URL="https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"
# The tag team's pose model (apps/bone-classic, requirements 22.20): joints of the athlete, found on the device. Fetched here once and
# served from our own origin, so the page never asks a third party for it.
POSE_URL="https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task"
OUT="dist/site"
CACHE="dist/.cache"
mkdir -p "$OUT/mediapipe/wasm" "$OUT/models" "$CACHE/unpack"

if [ ! -f "$CACHE/tasks-vision-$MP_VERSION.tgz" ]; then
  (cd "$CACHE" && npm pack --silent "@mediapipe/tasks-vision@$MP_VERSION" >/dev/null && mv mediapipe-tasks-vision-*.tgz "tasks-vision-$MP_VERSION.tgz")
fi
tar -xzf "$CACHE/tasks-vision-$MP_VERSION.tgz" -C "$CACHE/unpack"
cp "$CACHE/unpack/package/vision_bundle.mjs" "$OUT/mediapipe/vision_bundle.mjs"
cp "$CACHE"/unpack/package/wasm/* "$OUT/mediapipe/wasm/"

if [ ! -f "$CACHE/face_landmarker.task" ]; then
  curl -fsSL -o "$CACHE/face_landmarker.task" "$MODEL_URL"
fi
cp "$CACHE/face_landmarker.task" "$OUT/models/face_landmarker.task"

if [ ! -f "$CACHE/pose_landmarker_lite.task" ]; then
  curl -fsSL -o "$CACHE/pose_landmarker_lite.task" "$POSE_URL"
fi
cp "$CACHE/pose_landmarker_lite.task" "$OUT/models/pose_landmarker_lite.task"

echo "built $OUT"
find "$OUT" -type f -exec wc -c {} + | sort -n | tail -12
