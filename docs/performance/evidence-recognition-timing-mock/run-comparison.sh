#!/usr/bin/env bash
set -euo pipefail

evidence_dir=$(cd "$(dirname "$0")" && pwd -P)
root=$(git -C "$evidence_dir" rev-parse --show-toplevel)
destination=$(mkdir -p "${1:-./recognition-timing-comparison}" && cd "${1:-./recognition-timing-comparison}" && pwd -P)
python_bin=${TIMING_PYTHON:-python3}
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
unset QINGSHI_AUTH_TEST_DATABASE

mkdir -p "$scratch"/{before,after,baseline/health-ai-app}
git -C "$root" rev-parse HEAD > "$scratch/baseline-sha.txt"
(
  cd "$root/backend"
  RECOGNITION_TIMING_EVIDENCE="$scratch" "$python_bin" -m pytest -q tests/test_recognition_timing.py
)

rsync -a --exclude node_modules --exclude .expo "$root/health-ai-app/" "$scratch/baseline/health-ai-app/"
(
  cd "$scratch/baseline"
  patch -s -R -p1 < "$evidence_dir/client-wait.patch"
)
node_modules=$(cd "$root/health-ai-app/node_modules" && pwd -P)
ln -s "$node_modules" "$scratch/baseline/health-ai-app/node_modules"

run_client() (
  cd "$1"
  export RECOGNITION_TIMING_EVIDENCE="$scratch/$2"
  export RECOGNITION_TIMING_COMPARE=1
  cp "$scratch"/{server.jsonl,mock-responses.json} "$RECOGNITION_TIMING_EVIDENCE/"
  touch "$RECOGNITION_TIMING_EVIDENCE/detail-count-reads.jsonl"
  npm run test:ui -- --runTestsByPath __tests__/ui/recognition-ui-to-queue.test.tsx -t '识别耗时隔离 Mock' --silent
  "$python_bin" "$evidence_dir/summarize.py" "$RECOGNITION_TIMING_EVIDENCE" "${3:-}"
)

run_client "$scratch/baseline/health-ai-app" before
run_client "$root/health-ai-app" after optimized
"$python_bin" "$evidence_dir/compare.py" "$scratch"

mkdir -p "$destination"/{before,after}
for variant in before after; do
  cp "$scratch/$variant"/{client.jsonl,detail-count-reads.jsonl,joined.json,metrics.json} "$destination/$variant/"
done
cp "$scratch"/{server.jsonl,mock-responses.json,baseline-sha.txt,comparison.json} "$destination/"
printf '%s\n' "$destination"
