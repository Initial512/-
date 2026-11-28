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
        db.execute(text("UPDATE alembic_version SET version_num='0017'"))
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
