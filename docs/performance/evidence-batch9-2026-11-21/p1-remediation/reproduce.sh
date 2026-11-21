#!/usr/bin/env bash
set -euo pipefail

root=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../../.." && pwd)

run_s12() (
  cd "$root/backend"
  unset QINGSHI_AUTH_TEST_DATABASE
  export PYTHONDONTWRITEBYTECODE=1
  if [[ -n ${P1_PYTHON:-} ]]; then
    runner=("$P1_PYTHON" -m pytest)
  elif command -v uv >/dev/null; then
    runner=(uv run --offline pytest)
  else
    runner=(./.venv/bin/python -m pytest)
  fi
  "${runner[@]}" -p no:cacheprovider -q tests/test_deepseek_pool.py -k 'complete_fixed_and_chunked or incomplete_response'
)

run_session() (
  cd "$root/health-ai-app"
  npm run test:ui -- --runTestsByPath __tests__/ui/recipes.test.tsx --testNamePattern '第九批 P1'
  node --test --test-timeout=8000 --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
    --test-name-pattern='batch9 P1 recipe recovery keeps a distinct ID' __tests__/managed-ai-access.test.ts
)

run_503() (
  cd "$root/health-ai-app"
  node --test --test-timeout=8000 --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
    --test-name-pattern='batch9 P1 recipe (resumes|recovery stops)' __tests__/managed-ai-access.test.ts
)

case "${1:-all}" in
  s12) run_s12 ;;
  s13-session) run_session ;;
  s13-503) run_503 ;;
  all) run_s12; run_session; run_503 ;;
  *) printf 'usage: %s [all|s12|s13-session|s13-503]\n' "$0" >&2; exit 2 ;;
esac
