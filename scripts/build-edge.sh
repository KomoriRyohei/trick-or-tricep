#!/usr/bin/env bash
# Build dist/edge, the Static Assets directory of the Cloudflare Worker (apps/edge): Bone Classic's page and its browser
# modules, the script of Deploy Baton's board, and the tag team's pose estimator (MediaPipe's wasm runtime and
# pose_landmarker_lite, fetched once by scripts/build-site.sh and served from our own origin as /vendor/...; no third party at
# run time). The archived ghost's face model is not shipped.
# The browser's TypeScript is stripped of its types and written as .js (Static Assets picks the Content-Type from the
# file extension), with the import specifiers and the page's script tag rewritten to match.
set -euo pipefail
cd "$(dirname "$0")/.."
# the pose estimator's runtime and model into dist/site (cached in dist/.cache after the first run)
bash scripts/build-site.sh >/dev/null
node apps/edge/build/build.ts
find dist/edge -type f -exec wc -c {} + | sort -n | tail -6
