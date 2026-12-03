#!/usr/bin/env bash
# Build dist/edge, the Static Assets directory of the Cloudflare Worker (apps/edge).
# Run scripts/build-site.sh first: it fetches the MediaPipe runtime and the face model into dist/site.
# The browser's TypeScript is stripped of its types and written as .js (Static Assets picks the Content-Type from the
# file extension), with the import specifiers and the page's script tag rewritten to match.
set -euo pipefail
cd "$(dirname "$0")/.."
node apps/edge/build/build.ts
find dist/edge -type f -exec wc -c {} + | sort -n | tail -6
