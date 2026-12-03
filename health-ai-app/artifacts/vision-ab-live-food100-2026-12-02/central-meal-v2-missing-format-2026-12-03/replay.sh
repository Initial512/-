#!/usr/bin/env bash
set -euo pipefail

backend_python=${QINGSHI_BACKEND_TEST_PYTHON:-/Users/initial512/Desktop/AI健康APP/backend/.venv/bin/python}
unset QINGSHI_AUTH_TEST_DATABASE QINGSHI_DISABLE_NODE_ASYNC_CONTEXT PYTEST_ADDOPTS
case "${1:-node}" in
  node) ;;
  fallback) export QINGSHI_DISABLE_NODE_ASYNC_CONTEXT=1 ;;
  *) printf 'Usage: %s [node|fallback]\n' "$0" >&2; exit 2 ;;
esac
export PYTHONPATH="$PWD/backend:$PWD/backend/tests" PYTHONDONTWRITEBYTECODE=1

"$backend_python" -m pytest -p no:cacheprovider -q -s --tb=short \
  backend/tests/test_recognition_prompt_ab.py \
  backend/tests/test_recognition_response_contract.py \
  backend/tests/test_recognition_worker_rollback.py \
  backend/tests/test_sync_central_meal.py

node --import ./health-ai-app/__tests__/helpers/externalNetworkGuard.cjs --test \
  --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
  health-ai-app/__tests__/central-meal-recognition.test.ts \
  health-ai-app/__tests__/recognition-contract.test.ts
