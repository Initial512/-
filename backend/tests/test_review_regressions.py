from sqlalchemy import event, select
from sqlalchemy.orm import Session
from app import send_limits
from app.db import BudgetAccount, AuthSession
from app.gateway_provider import FakeProvider
from app.worker import Worker
from test_auth import PASSWORD, ai, authenv, headers, login, register_ai  # noqa: F401
from test_queue import env, pg_only, status, submit  # noqa: F401
from test_real_send_limits import paid, post, sends  # noqa: F401


def test_pending_send_slots_protect_shared_and_personal_quotas(paid):  # noqa: F811
    real = paid
    sends(real, "recognition", 2)
    response, _ = post(real, "recognition")
    assert response.status_code == 202
    other_tokens = login(real.auth, register_ai(real.auth))
    other_id = real.client.get("/v1/me", headers=headers(other_tokens)).json()["id"]
    with Session(real.engine) as db:
        assert send_limits.available(db, "recognition", real.user) == 1
        assert send_limits.available(db, "recognition", other_id) == 1
    sends(real, "recognition", 1, user_id=other_id)
    with Session(real.engine) as db:
        assert send_limits.available(db, "recognition", other_id) == 2


def test_no_store_health_and_retry_after_by_error(env):  # noqa: F811
    for path in ("/health/live", "/health/ready"):
        response = env.client.get(path)
        assert response.json() == {"status": "ok"}
        assert "provider" not in response.json()
        assert response.headers["Cache-Control"] == "no-store"
    response = env.client.get("/v1/me", headers=headers(env.tokens))
    assert response.headers["Cache-Control"] == "no-store"
    for _ in range(6):
        submit(env)
    limited = ai(env.client, env.tokens)
    assert limited.status_code == 429
    assert limited.json()["error"]["code"] == "rate_limited"
    assert limited.headers["Retry-After"] == "60"


def test_budget_and_auth_retry_after(env):  # noqa: F811
    with Session(env.engine) as db, db.begin():
        db.get(BudgetAccount, "global").limit_amount = 0
    response = ai(env.client, env.tokens)
    assert response.status_code == 429
    assert response.json()["error"]["code"] == "budget_exhausted"
    assert response.headers["Retry-After"] == "3600"
    for _ in range(8):
        env.client.post(
            "/v1/auth/login",
            json={"email": "unknown@example.com", "password": PASSWORD},
        )
    limited = env.client.post(
        "/v1/auth/login", json={"email": "unknown@example.com", "password": PASSWORD}
    )
    assert limited.status_code == 429 and limited.headers["Retry-After"] == "900"


def test_pg_get_and_ack_do_not_take_control_or_read_locks(env):  # noqa: F811
    pg_only(env)
    request_id = submit(env)
    assert Worker(env.queue, FakeProvider()).run_one()
    statements = []

    def capture(conn, cursor, statement, params, context, executemany):
        statements.append(" ".join(statement.split()).upper())

    event.listen(env.engine, "before_cursor_execute", capture)
    try:
        statements.clear()
        assert status(env, request_id).status_code == 200
        assert not any("FOR UPDATE" in sql for sql in statements)
        statements.clear()
        assert status(env, request_id, "/ack").status_code == 200
        assert not any("FROM AI_CONTROL" in sql for sql in statements)
        assert any(
            "FROM AI_REQUESTS" in sql and "FOR UPDATE" in sql for sql in statements
        )
    finally:
        event.remove(env.engine, "before_cursor_execute", capture)


def test_auth_uses_one_join_query_and_revocation_is_immediate(env):  # noqa: F811
    statements = []

    def capture(conn, cursor, statement, params, context, executemany):
        normalized = " ".join(statement.split()).upper()
        if normalized.startswith("SELECT"):
            statements.append(normalized)

    event.listen(env.engine, "before_cursor_execute", capture)
    try:
        assert env.client.get("/v1/me", headers=headers(env.tokens)).status_code == 200
        auth_queries = [
            sql for sql in statements if "AUTH_SESSIONS" in sql and "USERS" in sql
        ]
        assert len(auth_queries) == 1
        assert "JOIN USERS" in auth_queries[0]
    finally:
        event.remove(env.engine, "before_cursor_execute", capture)
    with Session(env.engine) as db, db.begin():
        session = db.scalar(
            select(AuthSession).where(
                AuthSession.access_hash
                == env.app.state.accounts.digest(env.tokens["access_token"])
            )
        )
        session.revoked = True
    assert env.client.get("/v1/me", headers=headers(env.tokens)).status_code == 401


def test_hk_runs_account_maintenance_and_trusts_only_host_proxy():
    from pathlib import Path

    root = Path(__file__).parents[1] / "ops/hk"
    compose = (root / "compose.yaml").read_text()
    caddy = (root / "Caddyfile").read_text()
    assert "account-maintenance:" in compose
    assert 'command: ["python", "-m", "app.account_maintenance"]' in compose
    assert "gateway: 172.30.47.1" in compose
    assert "--forwarded-allow-ips=172.30.47.1" in compose
    assert "header_up X-Forwarded-For {http.request.remote.host}" in caddy
    assert "read_body 20s" in caddy
    assert "--no-proxy-headers" not in compose
    assert "/v1/sync/*" in caddy


def test_hk_deepseek_release_compose_and_validator_enforce_least_privilege():
    import importlib.util
    from pathlib import Path
    import pytest

    root = Path(__file__).parents[1] / "ops/hk"
    override = (root / "compose.release.deepseek.yaml").read_text()
    assert "PROVIDER: deepseek" in override
    assert 'ALLOW_REAL_AI: "true"' in override
    assert 'DEEPSEEK_KEY_FILE: ""' in override
    assert "DEEPSEEK_KEY_FILE: /run/deepseek-key/api.key" in override
    assert "target: /run/deepseek-key" in override
    assert "target: /run/deepseek-state" in override

    spec = importlib.util.spec_from_file_location(
        "check_release_config", root / "check_release_config.py"
    )
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    common = {
        "read_only": True,
        "cap_drop": ["ALL"],
        "security_opt": ["no-new-privileges:true"],
    }
    api = {
        **common,
        "environment": {
            "ENVIRONMENT": "production",
            "SERVICE_ROLE": "api",
            "AUTH_MODE": "account",
            "PROVIDER": "deepseek",
            "ALLOW_REAL_AI": "true",
            "MOCK_AUTO_ALLOWANCE": "false",
            "MOCK_MAIL_CAPTURE": "false",
            "MOCK_RECOGNITION_FIXTURE_FILE": "",
            "DEEPSEEK_KEY_FILE": "",
            "REAL_AI_POLICY_FILE": "/run/deepseek-state/policy.json",
            "CONTENT_KEY_FILE": "/run/secrets/ai-content.key",
            "HEALTH_CONTENT_KEY_FILE": "/run/secrets/health-content.key",
        },
        "volumes": [
            {"type": "bind", "target": t, "read_only": True}
            for t in (
                "/run/recipes",
                "/run/ai-dispatch",
                "/run/secrets/ai-content.key",
                "/run/secrets/health-content.key",
                "/run/deepseek-state",
            )
        ],
    }
    worker = {
        **common,
        "environment": {
            "ENVIRONMENT": "production",
            "SERVICE_ROLE": "worker",
            "AUTH_MODE": "account",
            "PROVIDER": "deepseek",
            "ALLOW_REAL_AI": "true",
            "MOCK_AUTO_ALLOWANCE": "false",
            "MOCK_MAIL_CAPTURE": "false",
            "MOCK_RECOGNITION_FIXTURE_FILE": "",
            "DEEPSEEK_KEY_FILE": "/run/deepseek-key/api.key",
            "REAL_AI_POLICY_FILE": "/run/deepseek-state/policy.json",
            "CONTENT_KEY_FILE": "/run/secrets/ai-content.key",
            "HEALTH_CONTENT_KEY_FILE": "",
        },
        "volumes": [
            {"type": "bind", "target": t, "read_only": True}
            for t in (
                "/run/ai-dispatch",
                "/run/secrets/ai-content.key",
                "/run/deepseek-state",
                "/run/deepseek-key",
            )
        ],
    }
    maint = {
        **common,
        "environment": {
            "ENVIRONMENT": "production",
            "SERVICE_ROLE": "maintenance",
            "AUTH_MODE": "account",
            "PROVIDER": "mock",
            "ALLOW_REAL_AI": "false",
            "MOCK_MAIL_CAPTURE": "false",
            "CONTENT_KEY_FILE": "",
            "HEALTH_CONTENT_KEY_FILE": "",
        },
        "volumes": [],
    }
    mod.check_service(api, "api", "release-deepseek")
    mod.check_service(worker, "worker", "release-deepseek")
    mod.check_service(maint, "account-maintenance", "release-deepseek")

    bad_api = {
        **api,
        "volumes": api["volumes"]
        + [{"type": "bind", "target": "/run/deepseek-key", "read_only": True}],
    }
    with pytest.raises(SystemExit):
        mod.check_service(bad_api, "api", "release-deepseek")
    bad_worker = {
        **worker,
        "environment": {**worker["environment"], "MOCK_AUTO_ALLOWANCE": "true"},
    }
    with pytest.raises(SystemExit):
        mod.check_service(bad_worker, "worker", "release-deepseek")


def test_production_readiness_requires_current_schema_and_health_key(authenv):  # noqa: F811
    from sqlalchemy import text

    client, _, _, app = authenv
    sync = app.state.health_sync
    sync.cfg.environment = "production"
    assert client.get("/health/live").status_code == 200
    assert client.get("/health/ready").status_code == 503
    sync.vault = object()
    with app.state.engine.begin() as db:
        db.execute(
            text("CREATE TABLE alembic_version (version_num VARCHAR(32) PRIMARY KEY)")
        )
        db.execute(text("INSERT INTO alembic_version VALUES ('0015')"))
    assert client.get("/health/ready").json()["error"]["code"] == "schema_not_ready"
    with app.state.engine.begin() as db:
        db.execute(text("UPDATE alembic_version SET version_num='0021'"))
    assert client.get("/health/ready").status_code == 200


def test_shared_private_file_reader_rejects_links_and_open_permissions(tmp_path):
    import pytest
    from app.private_files import read_regular_file

    path = tmp_path / "private"
    path.write_bytes(b"synthetic")
    path.chmod(0o600)
    assert read_regular_file(path, 16)[1] == b"synthetic"
    link = tmp_path / "link"
    link.symlink_to(path)
    with pytest.raises(OSError):
        read_regular_file(link, 16)
    with pytest.raises(ValueError):
        read_regular_file(path, 2)
    path.chmod(0o644)
    with pytest.raises(ValueError):
        read_regular_file(path, 16)


def test_http_and_worker_logs_record_timing_without_leaking_unmatched_paths(env, caplog):  # noqa: F811
    import json
    from sqlalchemy import event as sa_event

    caplog.set_level("INFO", logger="qingshi.audit")
    caplog.set_level("INFO", logger="qingshi.queue")
    caplog.set_level("INFO", logger="qingshi.worker")

    assert env.client.get("/health/live").status_code == 200
    assert env.client.get("/does-not-exist/secret-token-xyz").status_code == 404
    assert "secret-token-xyz" not in caplog.text

    rid = submit(env)
    env.now[0] += 0.375
    order = []

    def on_commit(session):
        order.append("commit")

    def on_log():
        order.append("log")

    sa_event.listen(Session, "after_commit", on_commit)
    try:
        assert Worker(env.queue, FakeProvider()).run_one()
    finally:
        sa_event.remove(Session, "after_commit", on_commit)
    assert "commit" in order

    # Legacy row without created_at_ms falls back cleanly to created_at * 1000.
    legacy_rid = submit(env)
    with Session(env.engine) as db, db.begin():
        from app.db import AIRequest

        db.get(AIRequest, legacy_rid).created_at_ms = None
    env.now[0] += 2.25
    assert Worker(env.queue, FakeProvider()).run_one()

    events = []
    for record in caplog.records:
        try:
            events.append(json.loads(record.getMessage()))
        except ValueError:
            pass

    live_log = next(
        e for e in events if e.get("event") == "http" and e.get("route") == "/health/live"
    )
    assert live_log["method"] == "GET"
    assert live_log["status"] == 200
    assert isinstance(live_log["duration_ms"], (int, float)) and live_log["duration_ms"] >= 0

    not_found_log = next(
        e for e in events if e.get("event") == "http" and e.get("status") == 404
    )
    assert not_found_log["route"] is None

    dispatch_log = next(
        e for e in events if e.get("event") == "ai_dispatch" and e.get("request_id") == rid
    )
    assert dispatch_log["queue_wait_ms"] == 375

    legacy_dispatch_log = next(
        e
        for e in events
        if e.get("event") == "ai_dispatch" and e.get("request_id") == legacy_rid
    )
    assert legacy_dispatch_log["queue_wait_ms"] >= 2000

    worker_log = next(
        e for e in events if e.get("event") == "worker_finished" and e.get("request_id") == rid
    )
    assert isinstance(worker_log["provider_latency_ms"], int) and worker_log["provider_latency_ms"] >= 0
    assert worker_log["provider_failed"] is False
    assert worker_log["settled"] is True
    assert worker_log["final_state"] == "succeeded"
    assert worker_log["succeeded"] is True


def test_ai_dispatch_not_logged_when_commit_rolls_back(env, caplog):  # noqa: F811
    import json
    import pytest
    from sqlalchemy import event as sa_event
    from sqlalchemy.exc import OperationalError

    caplog.set_level("INFO", logger="qingshi.queue")
    rid = submit(env)
    claimed = env.queue.claim("w-rollback")
    assert claimed and claimed[0] == rid

    def fail_commit(session):
        raise OperationalError("COMMIT", {}, Exception("injected commit failure"))

    sa_event.listen(Session, "before_commit", fail_commit)
    try:
        with pytest.raises(OperationalError):
            env.queue.dispatch(rid, claimed[1], "w-rollback")
    finally:
        sa_event.remove(Session, "before_commit", fail_commit)

    events = [
        json.loads(r.getMessage())
        for r in caplog.records
        if r.name == "qingshi.queue"
    ]
    assert not any(e.get("event") == "ai_dispatch" for e in events)


def test_worker_finished_distinguishes_parse_failure_and_lost_lease(env, caplog):  # noqa: F811
    import json

    caplog.set_level("INFO", logger="qingshi.worker")

    class BadParseProvider(FakeProvider):
        def execute(self, kind, body):
            return {"choices": [{"message": {"content": None}}], "usage": {"prompt_tokens": 1, "completion_tokens": 1}}

    rid_parse = submit(env)
    assert Worker(env.queue, BadParseProvider()).run_one()

    rid_lease = submit(env)

    def steal_lease(stage):
        if stage == "provider_returned":
            from app.db import AIRequest

            with Session(env.engine) as db, db.begin():
                row = db.get(AIRequest, rid_lease)
                row.fence += 1
                row.lease_owner = "other-worker"

    assert Worker(env.queue, FakeProvider()).run_one(hook=steal_lease) is False

    events = [
        json.loads(r.getMessage())
        for r in caplog.records
        if r.name == "qingshi.worker"
    ]
    parse_log = next(
        e for e in events if e.get("event") == "worker_finished" and e.get("request_id") == rid_parse
    )
    assert parse_log["provider_failed"] is False
    assert parse_log["settled"] is True
    assert parse_log["final_state"] == "failed"
    assert parse_log["error_code"] == "response_parse"
    assert parse_log["succeeded"] is False

    lease_log = next(
        e for e in events if e.get("event") == "worker_finished" and e.get("request_id") == rid_lease
    )
    assert lease_log["provider_failed"] is False
    assert lease_log["settled"] is False
    assert lease_log["final_state"] is None
    assert lease_log["error_code"] == "lease_lost"
    assert lease_log["succeeded"] is False


def test_0020_runbook_and_quota_module_entrypoint_enforce_restore_gate(tmp_path):
    import os
    from pathlib import Path
    import sqlite3
    import subprocess
    import sys

    backend_dir = Path(__file__).resolve().parents[1]
    runbook = (backend_dir / "ops/README.md").read_text()
    assert 'r --entrypoint alembic api upgrade 0020' in runbook
    assert 'r --entrypoint alembic api upgrade 0019\n' not in runbook
    assert 'r --entrypoint python api -m ops.photo_quota_check' in runbook
    assert 'r --entrypoint python api ops/photo_quota_check.py' not in runbook
    assert 'r --entrypoint alembic api downgrade "$TARGET_REVISION"' in runbook
    assert 'docker compose run --rm --no-deps api alembic' not in runbook
    assert 'docker compose run --rm --no-deps api python' not in runbook
    assert runbook.index('r --entrypoint alembic api downgrade "$TARGET_REVISION"') < runbook.index(
        'export QINGSHI_IMAGE_REF="$OLD_IMAGE_REF"'
    )
    assert '0019_photo_quota_and_upload_identity.py' in runbook
    assert '0020_photo_content_key_identity.py' in runbook
    assert 'COPY ops/photo_quota_check.py /app/ops/photo_quota_check.py' in (
        backend_dir / 'Dockerfile'
    ).read_text()

    database = tmp_path / "quota-entry.sqlite"
    with sqlite3.connect(database) as db:
        db.executescript("""
            CREATE TABLE meal_photo_backups (
                user_id TEXT, byte_size INTEGER, received INTEGER, deleted BOOLEAN
            );
            CREATE TABLE photo_quotas (
                scope TEXT, scope_id TEXT, object_count INTEGER, byte_size INTEGER, pending_bytes INTEGER
            );
        """)
        db.executemany(
            "INSERT INTO meal_photo_backups VALUES (?,?,?,?)",
            [("owner", 100, 100, False), ("owner", 50, 20, False), ("other", 25, 25, False), ("owner", 0, 0, True)],
        )
        db.executemany(
            "INSERT INTO photo_quotas VALUES (?,?,?,?,?)",
            [("user", "owner", 2, 150, 30), ("user", "other", 1, 25, 0), ("site", "", 3, 175, 30)],
        )
    process_env = os.environ.copy()
    process_env.pop("PYTHONPATH", None)
    process_env.update(
        DATABASE_URL=f"sqlite:///{database}", ENVIRONMENT="test", AUTH_MODE="account",
        AUTH_PEPPER="synthetic-test-rate-pepper-at-least-32",
    )
    command = [sys.executable, "-m", "ops.photo_quota_check"]
    consistent = subprocess.run(command, cwd=backend_dir, env=process_env, capture_output=True, text=True, timeout=15)
    assert consistent.returncode == 0, consistent.stderr
    assert consistent.stdout == "photo quota consistent: 3 scope rows\n"

    with sqlite3.connect(database) as db:
        db.execute("UPDATE photo_quotas SET object_count=object_count+1 WHERE scope='user' AND scope_id='owner'")
    restore_marker = tmp_path / "restore-started"
    gated = subprocess.run(
        ["sh", "-c", 'set -e; "$1" -m ops.photo_quota_check; touch "$2"', "sh", sys.executable, str(restore_marker)],
        cwd=backend_dir, env=process_env, capture_output=True, text=True, timeout=15,
    )
    assert gated.returncode != 0
    assert gated.stderr == "photo quota mismatch: missing=1 extra=1\n"
    assert "owner" not in gated.stderr and "other" not in gated.stderr
    assert not restore_marker.exists()
    for unsafe in (
        "SELECT user_id,meal_id,photo_id",
        "SELECT scope,scope_id",
        "SELECT * FROM ai_reservations",
        "SELECT * FROM cost_ledger",
    ):
        assert unsafe not in runbook


def test_release_entrypoints_emit_observability_events_under_default_logging(tmp_path):
    import json
    import os
    import subprocess
    import sys
    from pathlib import Path

    backend_dir = Path(__file__).resolve().parents[1]
    compose_text = (backend_dir / "ops/hk/compose.release.yaml").read_text()
    assert 'entrypoint: ["uvicorn"]' in compose_text
    assert "- app.main:create_app" in compose_text
    assert 'entrypoint: ["python"]' in compose_text
    assert 'command: ["-m", "app.worker"]' in compose_text

    # Verify API default entrypoint (app.main:create_app without any logging setup)
    # AND Worker default entrypoint (python -m app.worker's configure_logging)
    # emit http, ai_dispatch, and worker_finished JSON lines to stderr by default.
    marker = tmp_path / "dispatch-epoch"
    marker.write_text("00000000-0000-4000-8000-000000000001")
    db_url = f"sqlite:///{tmp_path}/default-logging.sqlite"
    api_script = f"""
import logging.config
from uuid import uuid4
import uvicorn.config
from fastapi.testclient import TestClient
from sqlalchemy import update
from sqlalchemy.orm import Session
from app.main import create_app
from app.config import Settings
from app.db import Base, User
from app.ai_admin import configure_synthetic
from app.queue import Queue
from app.provider import BUNDLE
from app.auth_schemas import CURRENT_AGREEMENTS

# Mirror uvicorn --factory --no-access-log logging initialization before factory call.
logging.config.dictConfig(uvicorn.config.LOGGING_CONFIG)
cfg = Settings(
    environment="test",
    auth_mode="account",
    provider="mock",
    database_url={db_url!r},
    mock_access_token="synthetic-legacy-token-unused",
    mock_auto_allowance=True,
    auth_pepper="synthetic-test-rate-pepper-at-least-32",
    dispatch_marker_file={str(marker)!r},
)
app = create_app(cfg)
Base.metadata.create_all(app.state.engine)
with TestClient(app) as client:
    assert client.get("/health/live").status_code == 200
    reg = client.post("/v1/auth/register", json={{
        "email": "obs@example.com",
        "password": "Password123!",
        "agreements": {{
            "terms_version": CURRENT_AGREEMENTS.terms_version,
            "privacy_version": CURRENT_AGREEMENTS.privacy_version,
        }},
    }})
    assert reg.status_code == 201, reg.text
    with Session(app.state.engine) as db, db.begin():
        db.execute(update(User).values(status="active", email_verified_at=1))
    logged = client.post("/v1/auth/login", json={{
        "email": "obs@example.com",
        "password": "Password123!",
    }})
    assert logged.status_code == 200, logged.text
    token = logged.json()["access_token"]
    me = client.get("/v1/me", headers={{"Authorization": f"Bearer {{token}}"}})
    assert me.status_code == 200, me.text
    uid = me.json()["id"]
    configure_synthetic(app.state.engine, uid)
    Queue(app.state.engine, cfg).authorize_empty()
    op = str(uuid4())
    r = client.post(
        "/v1/ai/recipe-recommendations",
        json={{
            "operation_id": op,
            "consent_version": "recipe-send-v2",
            "catalog_version": BUNDLE["catalog_version"],
            "question": "晚上吃什么",
        }},
        headers={{"Authorization": f"Bearer {{token}}", "Idempotency-Key": op}},
    )
    assert r.status_code == 202, r.text
"""
    worker_script = f"""
from sqlalchemy import create_engine
from app.config import Settings
from app.queue import Queue
from app.worker import Worker, configure_logging
from app.gateway_provider import FakeProvider

configure_logging()
cfg = Settings(
    environment="test",
    auth_mode="account",
    provider="mock",
    database_url={db_url!r},
    mock_access_token="synthetic-legacy-token-unused",
    mock_auto_allowance=True,
    auth_pepper="synthetic-test-rate-pepper-at-least-32",
    dispatch_marker_file={str(marker)!r},
)
engine = create_engine(cfg.database_url)
try:
    assert Worker(Queue(engine, cfg), FakeProvider()).run_one() is True
finally:
    engine.dispose()
"""
    api_proc = subprocess.run(
        [sys.executable, "-c", api_script],
        cwd=backend_dir,
        env={**os.environ, "PYTHONPATH": str(backend_dir)},
        capture_output=True,
        text=True,
    )
    assert api_proc.returncode == 0, api_proc.stderr
    worker_proc = subprocess.run(
        [sys.executable, "-c", worker_script],
        cwd=backend_dir,
        env={**os.environ, "PYTHONPATH": str(backend_dir)},
        capture_output=True,
        text=True,
    )
    assert worker_proc.returncode == 0, worker_proc.stderr

    def parse_events(stderr_text):
        parsed = []
        for line in stderr_text.splitlines():
            try:
                parsed.append(json.loads(line))
            except ValueError:
                pass
        return parsed

    api_events = parse_events(api_proc.stderr)
    worker_events = parse_events(worker_proc.stderr)
    http_live = next(
        e
        for e in api_events
        if e.get("event") == "http" and e.get("route") == "/health/live"
    )
    assert "duration_ms" in http_live and http_live["method"] == "GET"
    ai_disp = next(e for e in worker_events if e.get("event") == "ai_dispatch")
    assert isinstance(ai_disp["queue_wait_ms"], int) and ai_disp["queue_wait_ms"] >= 0
    wf = next(e for e in worker_events if e.get("event") == "worker_finished")
    assert wf["succeeded"] is True and wf["final_state"] == "succeeded"


def test_dispatch_aborts_cleanly_if_reservation_or_price_missing(env, caplog, monkeypatch):  # noqa: F811
    import json
    from sqlalchemy import delete
    from app.db import AIControl, AIRequest, AIReservation, BudgetAccount, CostLedger

    caplog.set_level("ERROR", logger="qingshi.queue")

    # 1. Missing reservation before dispatch
    rid = submit(env)
    with Session(env.engine) as db:
        reserved_before = db.get(BudgetAccount, "global").reserved_amount
    claimed = env.queue.claim("w1")
    assert claimed and claimed[0] == rid
    with Session(env.engine) as db, db.begin():
        db.execute(delete(AIReservation).where(AIReservation.request_id == rid))
    assert env.queue.dispatch(rid, claimed[1], "w1") is None
    with Session(env.engine) as db:
        row = db.get(AIRequest, rid)
        assert row.state == "cancelled"
        assert row.delivery == "not_sent"
        assert row.error_code == "aborted_before_send"
        assert db.get(AIControl, "global").dispatch_enabled is False
        assert db.get(AIControl, "global").reason == "billing_integrity_error"
        # Reserved budget is not blindly zeroed without a reservation record.
        assert db.get(BudgetAccount, "global").reserved_amount == reserved_before

    # 2. Missing price simulated at lookup boundary (preserves PostgreSQL FK constraints).
    with Session(env.engine) as db, db.begin():
        db.get(AIControl, "global").dispatch_enabled = True
        db.get(AIControl, "global").reason = "ok"
    rid_price = submit(env)
    with Session(env.engine) as db:
        global_before_p = db.get(BudgetAccount, "global").reserved_amount
        user_before_p = db.get(BudgetAccount, "user:" + env.user).reserved_amount
    claimed2 = env.queue.claim("w2")
    assert claimed2 and claimed2[0] == rid_price
    with monkeypatch.context() as mp:
        mp.setattr(env.queue, "_load_price", lambda db, version: None)
        assert env.queue.dispatch(rid_price, claimed2[1], "w2") is None
    # Scoped context must keep conftest.py's network isolation patch intact.
    import pytest
    import socket
    with pytest.raises(AssertionError, match="prohibit all outgoing socket connections"):
        socket.create_connection(("127.0.0.1", 1))
    with Session(env.engine) as db:
        row = db.get(AIRequest, rid_price)
        res = db.get(AIReservation, rid_price)
        assert row.state == "cancelled"
        assert row.delivery == "not_sent"
        assert row.error_code == "aborted_before_send"
        assert res.state == "unknown"
        assert db.get(AIControl, "global").dispatch_enabled is False
        assert db.get(AIControl, "global").reason == "billing_integrity_error"
        assert db.get(BudgetAccount, "global").reserved_amount == global_before_p
        assert db.get(BudgetAccount, "user:" + env.user).reserved_amount == user_before_p
        ledgers = db.scalars(select(CostLedger).where(CostLedger.request_id == rid_price)).all()
        assert [entry.event for entry in ledgers] == ["reserve", "reserve"]

    anomaly_logs = [
        json.loads(r.getMessage())
        for r in caplog.records
        if r.name == "qingshi.queue"
    ]
    assert {e["missing"] for e in anomaly_logs if e.get("event") == "billing_integrity_anomaly"} == {
        "reservation",
        "price",
    }


def test_finish_with_missing_reservation_or_price_holds_budget_and_flags_anomaly(env, caplog, monkeypatch):  # noqa: F811
    import json
    from sqlalchemy import delete
    from app.db import (
        AIAttempt,
        AIControl,
        AIRequest,
        AIReservation,
        AIResult,
        BudgetAccount,
        CostLedger,
    )

    caplog.set_level("INFO", logger="qingshi")

    # Case A: upstream returns valid response, but reservation vanished before finish.
    rid_no_res = submit(env)
    with Session(env.engine) as db:
        global_before = db.get(BudgetAccount, "global").reserved_amount
        user_before = db.get(BudgetAccount, "user:" + env.user).reserved_amount

    def drop_reservation(stage):
        if stage == "provider_returned":
            with Session(env.engine) as db, db.begin():
                db.execute(delete(AIReservation).where(AIReservation.request_id == rid_no_res))

    assert Worker(env.queue, FakeProvider()).run_one(hook=drop_reservation) is True
    with Session(env.engine) as db:
        row = db.get(AIRequest, rid_no_res)
        attempt = db.scalar(select(AIAttempt).where(AIAttempt.request_id == rid_no_res))
        control = db.get(AIControl, "global")
        ledgers = db.scalars(select(CostLedger).where(CostLedger.request_id == rid_no_res)).all()
        assert row.state == "delivery_uncertain"
        assert row.delivery == "uncertain"
        assert row.error_code == "billing_reservation_missing"
        assert row.reconciled_at is None
        assert attempt.state == "delivery_uncertain"
        assert attempt.error_code == "billing_reservation_missing"
        assert db.get(AIResult, rid_no_res) is not None
        assert control.dispatch_enabled is False
        assert control.reason == "billing_integrity_error"
        assert [entry.event for entry in ledgers] == ["reserve", "reserve"]
        assert db.get(BudgetAccount, "global").reserved_amount == global_before
        assert db.get(BudgetAccount, "user:" + env.user).reserved_amount == user_before

    # Case B: upstream returns, and price lookup returns None at settlement boundary
    # (preserves PostgreSQL foreign key constraints end-to-end).
    with Session(env.engine) as db, db.begin():
        db.get(AIControl, "global").dispatch_enabled = True
        db.get(AIControl, "global").reason = "ok"
        db.get(AIRequest, rid_no_res).reconciled_at = env.now[0]

    rid_no_price = submit(env)
    with Session(env.engine) as db:
        global_before_b = db.get(BudgetAccount, "global").reserved_amount
        user_before_b = db.get(BudgetAccount, "user:" + env.user).reserved_amount

    with monkeypatch.context() as mp:
        def hide_price(stage):
            if stage == "provider_returned":
                mp.setattr(env.queue, "_load_price", lambda db, version: None)

        assert Worker(env.queue, FakeProvider()).run_one(hook=hide_price) is True
    # Scoped context must keep conftest.py's network isolation patch intact.
    import pytest
    import socket
    with pytest.raises(AssertionError, match="prohibit all outgoing socket connections"):
        socket.create_connection(("127.0.0.1", 1))
    with Session(env.engine) as db:
        row = db.get(AIRequest, rid_no_price)
        res = db.get(AIReservation, rid_no_price)
        attempt = db.scalar(select(AIAttempt).where(AIAttempt.request_id == rid_no_price))
        control = db.get(AIControl, "global")
        ledgers = db.scalars(select(CostLedger).where(CostLedger.request_id == rid_no_price)).all()
        assert row.state == "delivery_uncertain"
        assert row.delivery == "uncertain"
        assert row.error_code == "billing_price_missing"
        assert row.reconciled_at is None
        assert attempt.state == "delivery_uncertain"
        assert res.state == "unknown"
        assert db.get(AIResult, rid_no_price) is not None
        assert control.dispatch_enabled is False
        assert control.reason == "billing_integrity_error"
        # No FK-violating ledger row written; reserved amounts held for reconciliation.
        assert [entry.event for entry in ledgers] == ["reserve", "reserve"]
        assert db.get(BudgetAccount, "global").reserved_amount == global_before_b
        assert db.get(BudgetAccount, "user:" + env.user).reserved_amount == user_before_b

    worker_events = [
        json.loads(r.getMessage())
        for r in caplog.records
        if r.name == "qingshi.worker"
    ]
    for rid in (rid_no_res, rid_no_price):
        wf = next(e for e in worker_events if e.get("request_id") == rid)
        assert wf["succeeded"] is False
        assert wf["final_state"] == "delivery_uncertain"


def test_pre_claim_missing_reservation_quarantined_without_provider_call(env, caplog):  # noqa: F811
    import json
    from sqlalchemy import delete
    from app.db import AIAttempt, AIControl, AIPayload, AIRequest, AIReservation, BudgetAccount, CostLedger

    caplog.set_level("ERROR", logger="qingshi.queue")

    # Path 1: Worker.run_one() attempts claim after reservation disappeared pre-claim.
    rid_claim = submit(env)
    with Session(env.engine) as db:
        global_before = db.get(BudgetAccount, "global").reserved_amount
        user_before = db.get(BudgetAccount, "user:" + env.user).reserved_amount
    with Session(env.engine) as db, db.begin():
        db.execute(delete(AIReservation).where(AIReservation.request_id == rid_claim))

    provider = FakeProvider()
    assert Worker(env.queue, provider).run_one() is False
    assert provider.calls == 0
    with Session(env.engine) as db:
        row = db.get(AIRequest, rid_claim)
        assert row.state == "cancelled"
        assert row.delivery == "not_sent"
        assert row.error_code == "billing_reservation_missing"
        assert db.scalar(select(AIAttempt).where(AIAttempt.request_id == rid_claim)) is None
        assert db.get(AIPayload, rid_claim) is None
        assert db.get(AIControl, "global").dispatch_enabled is False
        assert db.get(AIControl, "global").reason == "billing_integrity_error"
        assert db.get(BudgetAccount, "global").reserved_amount == global_before
        assert db.get(BudgetAccount, "user:" + env.user).reserved_amount == user_before
        ledgers = db.scalars(select(CostLedger).where(CostLedger.request_id == rid_claim)).all()
        assert [entry.event for entry in ledgers] == ["reserve", "reserve"]

    # Path 2: recover_and_clean() sweeps an expired queued row whose reservation vanished pre-claim.
    with Session(env.engine) as db, db.begin():
        db.get(AIControl, "global").dispatch_enabled = True
        db.get(AIControl, "global").reason = "ok"
    rid_expired = submit(env)
    with Session(env.engine) as db:
        global_before_2 = db.get(BudgetAccount, "global").reserved_amount
        user_before_2 = db.get(BudgetAccount, "user:" + env.user).reserved_amount
    with Session(env.engine) as db, db.begin():
        db.execute(delete(AIReservation).where(AIReservation.request_id == rid_expired))
        db.get(AIPayload, rid_expired).expires_at = env.now[0] - 1

    env.queue.recover_and_clean(limit=10)
    with Session(env.engine) as db:
        row = db.get(AIRequest, rid_expired)
        assert row.state == "cancelled"
        assert row.delivery == "not_sent"
        assert row.error_code == "billing_reservation_missing"
        assert db.scalar(select(AIAttempt).where(AIAttempt.request_id == rid_expired)) is None
        assert db.get(AIControl, "global").dispatch_enabled is False
        assert db.get(AIControl, "global").reason == "billing_integrity_error"
        assert db.get(BudgetAccount, "global").reserved_amount == global_before_2
        assert db.get(BudgetAccount, "user:" + env.user).reserved_amount == user_before_2
        ledgers = db.scalars(select(CostLedger).where(CostLedger.request_id == rid_expired)).all()
        assert [entry.event for entry in ledgers] == ["reserve", "reserve"]

    anomaly_ids = {
        json.loads(r.getMessage()).get("request_id")
        for r in caplog.records
        if r.name == "qingshi.queue"
        and json.loads(r.getMessage()).get("event") == "billing_integrity_anomaly"
    }
    assert {rid_claim, rid_expired} <= anomaly_ids


def test_dispatch_early_return_expired_payload_missing_reservation_emits_anomaly_once_after_commit(env, caplog):  # noqa: F811
    import json
    import pytest
    from sqlalchemy import delete, event as sa_event
    from sqlalchemy.exc import OperationalError
    from app.db import AIAttempt, AIControl, AIPayload, AIRequest, AIReservation, BudgetAccount, CostLedger

    caplog.set_level("ERROR", logger="qingshi.queue")

    # Case 1: claimed task whose payload just expired AND reservation is missing -> commits and logs anomaly once.
    rid = submit(env)
    with Session(env.engine) as db:
        global_before = db.get(BudgetAccount, "global").reserved_amount
        user_before = db.get(BudgetAccount, "user:" + env.user).reserved_amount

    provider = FakeProvider()

    def expire_and_drop_after_claim(stage):
        if stage == "claimed":
            with Session(env.engine) as db, db.begin():
                db.execute(delete(AIReservation).where(AIReservation.request_id == rid))
                db.get(AIPayload, rid).expires_at = env.now[0]

    assert Worker(env.queue, provider).run_one(hook=expire_and_drop_after_claim) is False
    assert provider.calls == 0
    with Session(env.engine) as db:
        row = db.get(AIRequest, rid)
        assert row.state == "cancelled"
        assert row.delivery == "not_sent"
        assert row.error_code == "billing_reservation_missing"
        assert db.scalar(select(AIAttempt).where(AIAttempt.request_id == rid)) is None
        assert db.get(AIControl, "global").dispatch_enabled is False
        assert db.get(AIControl, "global").reason == "billing_integrity_error"
        assert db.get(BudgetAccount, "global").reserved_amount == global_before
        assert db.get(BudgetAccount, "user:" + env.user).reserved_amount == user_before
        ledgers = db.scalars(select(CostLedger).where(CostLedger.request_id == rid)).all()
        assert [entry.event for entry in ledgers] == ["reserve", "reserve"]

    anomalies = [
        json.loads(r.getMessage())
        for r in caplog.records
        if r.name == "qingshi.queue"
        and json.loads(r.getMessage()).get("event") == "billing_integrity_anomaly"
        and json.loads(r.getMessage()).get("request_id") == rid
    ]
    assert len(anomalies) == 1
    assert anomalies[0]["missing"] == "reservation"
    assert anomalies[0]["reserve_ledger_count"] == 2

    # Case 2: same early-return path rolls back on commit -> ZERO billing_integrity_anomaly logs emitted.
    with Session(env.engine) as db, db.begin():
        db.get(AIControl, "global").dispatch_enabled = True
        db.get(AIControl, "global").reason = "ok"
    rid_rb = submit(env)
    claimed_rb = env.queue.claim("w-rb-anomaly")
    assert claimed_rb and claimed_rb[0] == rid_rb
    with Session(env.engine) as db, db.begin():
        db.execute(delete(AIReservation).where(AIReservation.request_id == rid_rb))
        db.get(AIPayload, rid_rb).expires_at = env.now[0]

    def fail_commit(session):
        raise OperationalError("COMMIT", {}, Exception("injected rollback"))

    caplog.clear()
    sa_event.listen(Session, "before_commit", fail_commit)
    try:
        with pytest.raises(OperationalError):
            env.queue.dispatch(rid_rb, claimed_rb[1], "w-rb-anomaly")
    finally:
        sa_event.remove(Session, "before_commit", fail_commit)

    rb_anomalies = [
        json.loads(r.getMessage())
        for r in caplog.records
        if r.name == "qingshi.queue"
        and json.loads(r.getMessage()).get("event") == "billing_integrity_anomaly"
    ]
    assert rb_anomalies == []


def test_accounting_three_paths_settle_release_uncertain(env):  # noqa: F811
    from app.db import AIRequest, AIReservation, BudgetAccount, CostLedger
    from app.gateway_provider import ProviderFailure

    # 1. Normal settlement
    rid_ok = submit(env)
    assert Worker(env.queue, FakeProvider()).run_one() is True
    with Session(env.engine) as db:
        assert db.get(AIRequest, rid_ok).state == "succeeded"
        assert db.get(AIReservation, rid_ok).state == "settled"
        assert db.get(BudgetAccount, "global").reserved_amount == 0
        assert db.get(BudgetAccount, "global").spent_amount > 0
        events_ok = {e.event for e in db.scalars(select(CostLedger).where(CostLedger.request_id == rid_ok))}
        assert "settle" in events_ok

    # 2. Explicit unsent release via abort_unsent
    rid_unsent = submit(env)
    claimed = env.queue.claim("w-abort")
    assert claimed and env.queue.dispatch(rid_unsent, claimed[1], "w-abort") is not None
    assert env.queue.abort_unsent(rid_unsent, claimed[1], "w-abort") is True
    with Session(env.engine) as db:
        assert db.get(AIRequest, rid_unsent).state == "cancelled"
        assert db.get(AIRequest, rid_unsent).delivery == "not_sent"
        assert db.get(AIReservation, rid_unsent).state == "released"
        assert db.get(BudgetAccount, "global").reserved_amount == 0
        events_unsent = {e.event for e in db.scalars(select(CostLedger).where(CostLedger.request_id == rid_unsent))}
        assert {"reserve", "release"} <= events_unsent

    # 3. Sent but uncertain outcome holds reservation for reconciliation
    class TimeoutProvider(FakeProvider):
        def execute(self, kind, body):
            raise ProviderFailure("timeout")

    rid_uncertain = submit(env)
    assert Worker(env.queue, TimeoutProvider()).run_one() is True
    with Session(env.engine) as db:
        res = db.get(AIReservation, rid_uncertain)
        assert db.get(AIRequest, rid_uncertain).state == "delivery_uncertain"
        assert db.get(AIRequest, rid_uncertain).delivery == "uncertain"
        assert res.state == "unknown"
        assert db.get(BudgetAccount, "global").reserved_amount == res.amount
        events_unc = {e.event for e in db.scalars(select(CostLedger).where(CostLedger.request_id == rid_uncertain))}
        assert {"reserve", "unknown"} <= events_unc
