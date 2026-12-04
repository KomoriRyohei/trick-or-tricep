#!/usr/bin/env bash
# The holder's lease: an agent takes the deploy baton and "crashes". After the hold time the right moves to the
# one who was waiting, and the agent's old fence is stale. No Kiro window needed.
#   ./scripts/demo-lease-expiry.sh        hold time 8 seconds
#   ./scripts/demo-lease-expiry.sh 5      hold time 5 seconds (a whole number of seconds, at least 1)
# It starts its own server on a free port and stops it when it ends.
set -euo pipefail

SECS="${1:-8}"
case "$SECS" in
  '' | *[!0-9]* | 0) echo "usage: $0 [hold time in whole seconds, at least 1]" >&2; exit 2 ;;
esac

cd "$(dirname "$0")/../archive/deploy-baton"

PORT="$(node -e 'const s = require("net").createServer().listen(0, "127.0.0.1", () => { console.log(s.address().port); s.close(); })')"
export BATON_URL="http://127.0.0.1:$PORT"
TOKEN="deploy:web"

PORT="$PORT" BATON_HOLD_MS="$((SECS * 1000))" node server.ts >/dev/null 2>&1 &
SERVER=$!
trap 'kill "$SERVER" 2>/dev/null || true; wait "$SERVER" 2>/dev/null || true' EXIT

# Wait until the server answers (status exits 1 for an unknown token, 2 when it cannot connect).
for _ in $(seq 1 50); do
  rc=0
  node bin/baton.ts status "$TOKEN" >/dev/null 2>&1 || rc=$?
  [ "$rc" -ne 2 ] && break
  sleep 0.1
done

baton() {
  local rc=0
  node bin/baton.ts "$@" || rc=$?
  [ "$rc" -eq 0 ] || echo "(exit $rc)"
}

echo "hold time: ${SECS}s"
echo
echo "agent takes:"
baton take "$TOKEN" --as agent
SECONDS=0
echo
echo "ci:web asks:"
baton take "$TOKEN" --as ci:web
echo
echo "agent crashes. It does not release or pass."

FIRST=$((SECS / 4)); [ "$FIRST" -ge 1 ] || FIRST=1
SECOND=$((SECS * 3 / 4))
for AT in "$FIRST" "$SECOND"; do
  [ "$AT" -ge "$FIRST" ] && [ "$AT" -lt "$SECS" ] || continue
  [ "$AT" -ne "${PREV:-0}" ] || continue
  while [ "$SECONDS" -lt "$AT" ]; do sleep 0.2; done
  echo
  echo "status, ${SECONDS}s in:"
  baton status "$TOKEN"
  PREV="$AT"
done

while [ "$SECONDS" -le "$SECS" ]; do sleep 0.2; done
echo
echo "status, after the hold time:"
baton status "$TOKEN"
echo
echo "ci:web asks again:"
baton take "$TOKEN" --as ci:web
echo
echo "status:"
baton status "$TOKEN"
echo
echo "agent checks its old fence 0:"
baton check "$TOKEN" --as agent --fence 0
echo
echo "agent tries to release:"
baton pass "$TOKEN" --as agent
