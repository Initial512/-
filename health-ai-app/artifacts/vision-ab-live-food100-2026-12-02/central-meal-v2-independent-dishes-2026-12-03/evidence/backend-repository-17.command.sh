unset QINGSHI_AUTH_TEST_DATABASE
export PYTHONPATH="$PWD/backend:$PWD/backend/tests" PYTHONDONTWRITEBYTECODE=1
"/Users/initial512/Desktop/AI健康APP/backend/.venv/bin/python" -m pytest -p no:cacheprovider -q \
  backend/tests/test_recognition_prompt_ab.py \
  backend/tests/test_recognition_response_contract.py \
  backend/tests/test_recognition_worker_rollback.py
