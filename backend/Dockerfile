FROM python:3.12.10-slim AS runtime
WORKDIR /app
COPY requirements.lock ./
ARG PIP_INDEX_URL=https://pypi.org/simple
RUN pip install --require-hashes --no-cache-dir -r requirements.lock
COPY app app
COPY prompts prompts
COPY contracts/deepseek-20261118.json /app/contracts/deepseek-20261118.json
COPY migrations migrations
COPY alembic.ini .
COPY ops/ai_maintenance.py /app/ops/ai_maintenance.py
COPY ops/auth_maintenance.py /app/ops/auth_maintenance.py
COPY ops/reconcile_ai.py /app/ops/reconcile_ai.py
COPY ops/photo_quota_check.py /app/ops/photo_quota_check.py
RUN chmod 0755 migrations/versions && useradd --uid 10001 --create-home app
USER app
CMD ["uvicorn", "app.main:create_app", "--factory", "--host", "0.0.0.0", "--no-access-log"]


FROM runtime AS validation
USER root
COPY requirements-test.lock ./
RUN pip install --require-hashes --no-cache-dir -r requirements-test.lock
COPY tests tests
# M3-B.0.1 wire-level golden (offline digests of the unchanged client builders).
COPY contracts/wire-golden.json /app/contracts/wire-golden.json
COPY ops ops
COPY pyproject.toml ./
USER app
CMD ["python", "-m", "pytest", "-q", "tests/test_auth.py"]
