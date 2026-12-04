#!/usr/bin/env bash
# One right to deploy; three kinds of caller ask for it at the same instant:
#   a human at the CLI, a CI job, and a Kiro agent through the MCP server. Exactly one gets it.
#
# 1. Start the baton server in another terminal:  corepack pnpm --filter @one-baton/deploy-baton dev
# 2. Run this script. It prints a prompt: paste it into Kiro's chat and approve the baton_take tool call.
# 3. At the printed time, all three ask at once. This terminal shows the human and the CI job;
#    Kiro's chat shows the agent's answer. Then `baton status` shows the one holder and the queue.
set -euo pipefail
cd "$(dirname "$0")/../archive/deploy-baton"
export BATON_URL="${BATON_URL:-http://127.0.0.1:5180}"
WAIT="${1:-60}"
TOKEN="deploy:web-$(date +%H%M%S)"
AT=$(( ($(date +%s) + WAIT) * 1000 ))

cat <<EOF
Paste this into Kiro's chat now (you have ${WAIT} seconds), and approve the tool call:

  We are about to deploy the web target. Follow the deploy-baton steering. Do only the baton step:
  call the MCP tool baton_take with token "$TOKEN" and at $AT, then tell me in one line what you got.

Waiting for the same instant here...
EOF

node demo/race.ts --as ana --token "$TOKEN" --at "$AT" &
GITHUB_RUN_ID="${GITHUB_RUN_ID:-9001}" GITHUB_RUN_ATTEMPT="${GITHUB_RUN_ATTEMPT:-1}" node demo/race.ts --as ci:web --token "$TOKEN" --at "$AT" &
wait || true
sleep 2
echo "---"
node bin/baton.ts status "$TOKEN"
echo "---"
echo "Next: ask Kiro to finish (\"The deploy is finished.\"). It releases the baton to the head of the queue."
