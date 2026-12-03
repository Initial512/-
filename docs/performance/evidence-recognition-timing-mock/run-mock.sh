#!/usr/bin/env bash
set -euo pipefail

root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
destination=$(mkdir -p "${1:-./recognition-timing-output}" && cd "${1:-./recognition-timing-output}" && pwd -P)
python_bin=${TIMING_PYTHON:-python3}
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
export RECOGNITION_TIMING_EVIDENCE="$scratch"
unset QINGSHI_AUTH_TEST_DATABASE

git -C "$root" rev-parse HEAD > "$scratch/baseline-sha.txt"
(
  cd "$root/backend"
  "$python_bin" -m pytest -q tests/test_recognition_timing.py
)
(
  cd "$root/health-ai-app"
  npm run test:ui -- --runTestsByPath __tests__/ui/recognition-ui-to-queue.test.tsx -t '识别耗时隔离 Mock' --silent
)
"$python_bin" "$root/docs/performance/evidence-recognition-timing-mock/summarize.py" "$scratch"
cp "$scratch"/*.json "$scratch"/*.jsonl "$scratch"/baseline-sha.txt "$destination/"
printf '%s\n' "$destination"
