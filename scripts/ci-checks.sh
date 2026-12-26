#!/usr/bin/env bash
# Run every CI check at once. Each lane keeps its own log, and any failure fails the run.
# The builds use the production settings so CI can deploy the same output.
set -uo pipefail
cd "$(dirname "$0")/.."
logs=$(mktemp -d)
names=() pids=()

lane() {
  local name=$1; shift
  (
    TIMEFORMAT='%0Rs (%0U s user CPU, %0S s system)'
    { time "$@" >"$logs/$name" 2>&1; } 2>"$logs/$name.time"
  ) &
  names+=("$name") pids+=($!)
}

# These share pipeline/dist/demo, so they run in order.
builds() {
  MODELS_HOST_ORIGIN=https://votermodels.com pnpm --filter web usercontent:build &&
    pnpm --filter web playground:build &&
    CLOUDFLARE_ENV=production pnpm --filter web build &&
    pnpm --filter web exec playwright test test/built-viewer.spec.ts
}

# Counts renders, text measurements and changed nodes per map gesture. Timings vary too much here.
stories() {
  pnpm --filter @models/components build &&
    pnpm --filter @models/components perf --no-build --counts
}

# Typecheck and build both write the route types. Generate them first.
pnpm --filter web exec react-router typegen || exit 1

lane typecheck pnpm -r --no-sort typecheck
lane test-web pnpm --filter web test
lane test-packages pnpm -r --no-sort --filter '!web' test
lane smoke-cli pnpm --filter @models/cli smoke
lane build-stories stories
lane build-apps builds

failed=0
for i in "${!pids[@]}"; do
  name=${names[$i]}
  if wait "${pids[$i]}"; then
    echo "::group::$name passed in $(cat "$logs/$name.time")"; cat "$logs/$name"; echo "::endgroup::"
  else
    failed=1
    cat "$logs/$name"; echo "::error::$name failed"
  fi
done
rm -rf "$logs"
exit $failed
