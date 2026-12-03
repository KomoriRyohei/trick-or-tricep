#!/usr/bin/env bash
# Build dist/edge, the Static Assets directory of the Cloudflare Worker (apps/edge): Bone Classic's page and its browser
# modules, and the script of Deploy Baton's board. (The archived ghost's face model is no longer shipped, so
# scripts/build-site.sh is not needed for this.)
# The browser's TypeScript is stripped of its types and written as .js (Static Assets picks the Content-Type from the
# file extension), with the import specifiers and the page's script tag rewritten to match.
set -euo pipefail
cd "$(dirname "$0")/.."
node apps/edge/build/build.ts
find dist/edge -type f -exec wc -c {} + | sort -n | tail -6
