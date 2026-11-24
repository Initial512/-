from sqlalchemy import event
from sqlalchemy.orm import Session
from app import send_limits
from app.db import BudgetAccount
from app.gateway_provider import FakeProvider
from app.worker import Worker
from test_auth import PASSWORD, ai, authenv, headers, login, register  # noqa: F401
from test_queue import env, pg_only, status, submit  # noqa: F401
from test_real_send_limits import paid, post, sends  # noqa: F401


def test_pending_send_slots_are_scoped_to_user(paid, monkeypatch):  # noqa: F811
    real = paid
    monkeypatch.setattr(send_limits, "require_available", lambda *args: None)
    sends(real, "recognition", 2)
    response, _ = post(real, "recognition")
    assert response.status_code == 202
    other_tokens = login(real.auth, register(real.auth))
    other_id = real.client.get("/v1/me", headers=headers(other_tokens)).json()["id"]
    with Session(real.engine) as db:
        assert send_limits.available(db, "recognition", real.user) == 1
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
