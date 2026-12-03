"""Exercise the operation endpoint with a real one-connection SQLite pool."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from time import monotonic, sleep
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import event, func, select, text
from sqlalchemy.orm import Session

from app.config import Settings
from app.db import AIAttempt, AIRequest, AIReservation, Base, BudgetAccount, CostLedger
from app.gateway_provider import FakeProvider
from app.mail import TestMailbox
from app.main import create_app
from app.pg_notifications import RECOGNITION_DONE
from app.queue import Queue
from app.worker import Worker
from test_auth import authenv, headers, login, register_ai  # noqa: F401
from test_queue import env, pg_only, reservation  # noqa: F401
from test_s1_s6_queue import post_recognition


@pytest.fixture
def operation_env(tmp_path):
    marker = tmp_path / "dispatch-epoch"
    marker.write_text(str(uuid4()))
    cfg = Settings(
        _env_file=None,
        environment="test",
        provider="mock",
        allow_real_ai=False,
        database_url=f"sqlite:///{tmp_path}/recognition.sqlite",
        db_pool_size=1,
        db_max_overflow=0,
        request_body_timeout_seconds=0.25,
        auth_pepper="synthetic-test-rate-pepper-at-least-32",
        dispatch_marker_file=str(marker),
    )
    now = [1800000000]
    mail = TestMailbox()
    app = create_app(cfg, mailer=mail, clock=lambda: now[0])
    Base.metadata.create_all(app.state.engine)
    try:
        with TestClient(app) as client:
            auth = (client, mail, now, app)
            tokens = login(auth, register_ai(auth))
            submitted, body = post_recognition(client, tokens)
            assert submitted.status_code == 202
            yield (
                app,
                client,
                headers(tokens),
                body["operation_id"],
                submitted.json()["request_id"],
            )
    finally:
        app.state.engine.dispose()


def test_wait_yields_connection_and_replies_when_worker_commits(operation_env):
    app, client, auth, op, rid = operation_env
    path = "/v1/ai/operations/" + op
    pool = app.state.engine.pool
    pending_read = Event()
    fake = FakeProvider()

    def observe(_conn, _cursor, statement, *_rest):
        if "ai_requests.operation_id = ?" in statement:
            pending_read.set()

    event.listen(app.state.engine, "after_cursor_execute", observe)
    try:
        with ThreadPoolExecutor(max_workers=1) as threads:
            waiting = threads.submit(client.get, path + "?wait_ms=4000", headers=auth)
            assert pending_read.wait(2), "long GET must check the persisted operation"
            assert client.get("/v1/me", headers=auth).status_code == 200
            assert pool.checkedout() == 0 and not waiting.done()
            started = monotonic()
            assert Worker(app.state.queue, fake).run_one()
            result = waiting.result(timeout=0.4)
            assert result.status_code == 200 and result.json()["state"] == "succeeded"
            print(
                f"SQLite worker commit to waiting response within {1000 * (monotonic() - started):.1f} ms including Mock execution"
            )
    finally:
        event.remove(app.state.engine, "after_cursor_execute", observe)
    assert result.json()["request_id"] == rid
    assert client.get(path, headers=auth).json() == result.json()
    assert fake.calls == 1
    with Session(app.state.engine) as db:
        assert db.scalar(select(func.count()).select_from(AIRequest)) == 1
        assert db.scalar(select(func.count()).select_from(AIAttempt)) == 1
        settled = db.get(AIReservation, rid)
        assert settled.state == "settled" and settled.actual == 140
        assert db.scalar(select(func.count()).select_from(CostLedger)) == 6
        assert set(db.scalars(select(BudgetAccount.spent_amount))) == {140}


def test_wait_expires_then_plain_get_reads_same_operation(operation_env):
    app, client, auth, op, rid = operation_env
    path = "/v1/ai/operations/" + op
    start = monotonic()
    waited = client.get(path + "?wait_ms=60", headers=auth)
    elapsed_ms = (monotonic() - start) * 1000
    assert elapsed_ms >= 55
    assert waited.json()["state"] == "queued"
    assert waited.json()["request_id"] == rid
    assert Worker(app.state.queue, FakeProvider()).run_one()
    terminal = client.get(path, headers=auth).json()
    assert terminal["request_id"] == rid and terminal["state"] == "succeeded"
    # An already settled operation bypasses the full wait.
    started = monotonic()
    assert client.get(path + "?wait_ms=5000", headers=auth).json() == terminal
    assert monotonic() - started < 0.4
    assert client.get(path + "?wait_ms=5001", headers=auth).status_code == 422
    print(f"SQLite 60 ms waiting window returned queued in {elapsed_ms:.1f} ms")


def test_http_disconnect_releases_wait_and_original_job_settles(operation_env):
    app, client, auth, op, rid = operation_env
    path = "/v1/ai/operations/" + op

    async def disconnect_during_get():
        loop = asyncio.get_running_loop()
        checked = asyncio.Event()
        messages = asyncio.Queue()
        sent = []
        messages.put_nowait({"type": "http.request", "body": b"", "more_body": False})

        def observe(_conn, _cursor, statement, *_rest):
            if "ai_requests.operation_id = ?" in statement:
                loop.call_soon_threadsafe(checked.set)

        async def send(message):
            sent.append(message)

        event.listen(app.state.engine, "after_cursor_execute", observe)
        try:
            request = asyncio.create_task(
                app(
                    {
                        "type": "http",
                        "asgi": {"version": "3.0"},
                        "http_version": "1.1",
                        "method": "GET",
                        "scheme": "http",
                        "path": path,
                        "query_string": b"wait_ms=5000",
                        "headers": [(b"authorization", auth["Authorization"].encode())],
                        "client": ("127.0.0.1", 1),
                        "server": ("local", 80),
                    },
                    messages.get,
                    send,
                )
            )
            await asyncio.wait_for(checked.wait(), 1)
            messages.put_nowait({"type": "http.disconnect"})
            await asyncio.wait_for(request, 0.4)
            assert sent[0]["status"] == 499
        finally:
            event.remove(app.state.engine, "after_cursor_execute", observe)

    asyncio.run(disconnect_during_get())
    assert app.state.engine.pool.checkedout() == 0
    assert client.get(path, headers=auth).json()["state"] == "queued"
    fake = FakeProvider()
    assert Worker(app.state.queue, fake).run_one()
    result = client.get(path, headers=auth).json()
    assert result["state"] == "succeeded" and result["request_id"] == rid
    assert fake.calls == 1


def test_operation_wait_can_outlast_inbound_body_timeout(operation_env):
    _, client, auth, op, _ = operation_env
    response = client.get("/v1/ai/operations/" + op + "?wait_ms=350", headers=auth)
    assert response.status_code == 200
    assert response.json()["state"] == "queued"


def test_pg_wait_sees_separate_worker_notify_on_commit(env):  # noqa: F811
    pg_only(env)
    auth = headers(env.tokens)
    response, body = post_recognition(env.client, env.tokens)
    op, rid = body["operation_id"], response.json()["request_id"]
    path = "/v1/ai/operations/" + op
    pending_read = Event()
    fake = FakeProvider()

    def observe(_conn, _cursor, statement, *_rest):
        if "ai_requests.operation_id = " in statement:
            pending_read.set()

    event.listen(env.engine, "after_cursor_execute", observe)
    try:
        with env.client, ThreadPoolExecutor(max_workers=1) as threads:
            deadline = monotonic() + 3
            while monotonic() < deadline:
                with env.engine.connect() as conn:
                    if conn.scalar(
                        text("""
                        SELECT 1 FROM pg_stat_activity
                        WHERE application_name = :channel AND state = 'idle'
                        AND query LIKE 'LISTEN %'
                    """),
                        {"channel": RECOGNITION_DONE},
                    ):
                        break
                sleep(0.01)
            else:
                pytest.fail("PostgreSQL result listener did not start")
            waiting = threads.submit(
                env.client.get, path + "?wait_ms=4000", headers=auth
            )
            assert pending_read.wait(2)
            worker_queue = Queue(env.engine, env.queue.cfg, env.queue.clock)
            start = monotonic()
            assert Worker(worker_queue, fake).run_one()
            result = waiting.result(timeout=0.4).json()
            print(
                f"PostgreSQL commit notification round completed in {(monotonic() - start) * 1000:.1f} ms"
            )
    finally:
        event.remove(env.engine, "after_cursor_execute", observe)
    assert result["state"] == "succeeded" and result["request_id"] == rid
    assert fake.calls == 1 and reservation(env, rid)[0] == "settled"
