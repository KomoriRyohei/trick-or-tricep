#!/usr/bin/env bash
# Runs a package's tests for a Kiro hook.
# Kiro gives the agent a hook's stdout when it exits 0 and its stderr otherwise, and vitest reports
# failures on stdout. So on failure this prints what failed (and the counterexample) to stderr.
# usage: scripts/hook-test.sh <pnpm filter>   |   scripts/hook-test.sh --all
set -uo pipefail
cd "$(dirname "$0")/.."
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
if [ "${1:-}" = "--all" ]; then out=$(corepack pnpm -r test 2>&1); else out=$(corepack pnpm --filter "$1" test 2>&1); fi
code=$?
if [ $code -ne 0 ]; then
  {
    echo "Tests failed. A promise of the spec is broken; do not weaken or skip the test."
    echo "$out" | grep -E 'FAIL|Counterexample|AssertionError|Property failed|expected .* to ' | head -30
    echo "---"
    echo "$out" | grep -v '^\s*$' | tail -12
  } >&2
  exit 1
fi
echo "$out" | grep -E 'Test Files|Tests ' | sed 's/^ *//'
