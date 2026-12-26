#!/usr/bin/env bash
# Compile votermodels for every released platform, from any one of them.
# Usage: release/build.sh <folder>. Writes <folder>/<platform>/votermodels.
set -euo pipefail
mkdir -p "$1"
out=$(cd "$1" && pwd)
cd "$(dirname "$0")/.."
pids=()
for platform in darwin-arm64 darwin-x64 linux-arm64 linux-x64; do
  pnpm exec bun build --compile --minify --target="bun-$platform" bun/cli.ts --outfile "$out/$platform/votermodels" &
  pids+=($!)
done
for pid in "${pids[@]}"; do wait "$pid"; done
