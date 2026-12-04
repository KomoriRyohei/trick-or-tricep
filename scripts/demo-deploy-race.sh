#!/usr/bin/env bash
# Two callers take the same free deploy token at the same instant. Exactly one gets it.
# For a split-terminal video: run `./scripts/demo-deploy-race.sh server` in one pane, then in two other
# panes run the two commands it prints (they start at the same clock second). With no argument it runs
# the whole race by itself and prints both answers.
set -euo pipefail
cd "$(dirname "$0")/../archive/deploy-baton"
export BATON_URL="${BATON_URL:-http://127.0.0.1:5180}"
TOKEN="deploy:web-$(date +%H%M%S)"

if [ "${1:-}" = "server" ]; then
  AT=$(( ($(date +%s) + 20) * 1000 ))
  echo "In two other terminals, within the next 20 seconds, run:"
  echo "  cd archive/deploy-baton && node demo/race.ts --as ana --token $TOKEN --at $AT"
  echo "  cd archive/deploy-baton && node demo/race.ts --as ben --token $TOKEN --at $AT"
  echo "Then:  node bin/baton.ts status $TOKEN"
  exec node server.ts
fi

node server.ts >/dev/null 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null || true' EXIT
sleep 1
AT=$(( ($(date +%s) + 2) * 1000 ))
node demo/race.ts --as ana --token "$TOKEN" --at "$AT" &
node demo/race.ts --as ben --token "$TOKEN" --at "$AT" &
wait %2 %3 2>/dev/null || true
node bin/baton.ts status "$TOKEN"
