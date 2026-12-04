"""Exercise the operation endpoint with a real one-connection pool."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
from contextlib import nullcontext
import json
import os
import sqlite3
from threading import Event, get_ident
from time import monotonic, sleep
from uuid import uuid4

from fastapi.testclient import TestClient
import httpx
import psycopg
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
from test_api import payload
from test_auth import authenv, headers, login, register_ai  # noqa: F401
from test_queue import env, pg_only, reservation  # noqa: F401
from test_s1_s6_queue import post_recognition


@pytest.fixture
def operation_env(tmp_path, request, monkeypatch):
    if os.getenv("QINGSHI_AUTH_TEST_DATABASE", "").startswith("postgresql"):
        monkeypatch.setenv("DB_POOL_SIZE", "1")
        monkeypatch.setenv("DB_MAX_OVERFLOW", "0")
        monkeypatch.setenv("REQUEST_BODY_TIMEOUT_SECONDS", "0.25")
        postgres = request.getfixturevalue("env")
        assert postgres.engine.pool.size() == 1
        with postgres.client as client:
            submitted, body = post_recognition(client, postgres.tokens)
            assert submitted.status_code == 202
            yield (
                postgres.app,
                client,
                headers(postgres.tokens),
                body["operation_id"],
                submitted.json()["request_id"],
            )
        return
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
        if "ai_requests.operation_id = " in statement:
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
                f"{app.state.engine.dialect.name} Worker start to response {(monotonic() - started) * 1000:.1f} ms"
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


def test_operation_wait_leaves_same_egress_body_slot_available(monkeypatch, request):
    monkeypatch.setenv("PEER_BODY_CONCURRENCY", "1")
    queue_env = request.getfixturevalue("env")
    client = queue_env.client
    auth = headers(queue_env.tokens)
    pending_read = Event()

    def observe(_conn, _cursor, statement, *_rest):
        if "ai_requests.operation_id = " in statement:
            pending_read.set()

    event.listen(queue_env.engine, "after_cursor_execute", observe)
    try:
        with client, ThreadPoolExecutor(max_workers=1) as thread:
            accepted, body = post_recognition(client, queue_env.tokens)
            assert accepted.status_code == 202
            path = "/v1/ai/operations/" + body["operation_id"]
            waiting = thread.submit(client.get, path + "?wait_ms=5000", headers=auth)
            assert pending_read.wait(2)
            assert client.get("/health/live").status_code == 200
            assert client.get("/health/ready").status_code == 200
            assert client.get("/v1/me", headers=auth).status_code == 200
            another, _ = post_recognition(client, queue_env.tokens)
            assert another.status_code == 202
            assert not waiting.done()
            worker = Worker(queue_env.queue, FakeProvider())
            assert worker.run_one() and worker.run_one()
            result = waiting.result(timeout=1)
            assert result.status_code == 200
            assert result.json()["state"] == "succeeded"
            assert result.json()["request_id"] == accepted.json()["request_id"]
    finally:
        event.remove(queue_env.engine, "after_cursor_execute", observe)


@pytest.mark.parametrize(
    "get_headers", [{}, {"Content-Length": "0"}], ids=["implicit", "zero-length"]
)
@pytest.mark.parametrize(
    "initial_empty", [False, True], ids=["first-event", "after-empty"]
)
def test_bodyless_gets_stay_available_during_same_egress_upload(
    monkeypatch, request, get_headers, initial_empty
):
    monkeypatch.setenv("PEER_BODY_CONCURRENCY", "1")
    queue_env = request.getfixturevalue("env")
    accepted, original = post_recognition(queue_env.client, queue_env.tokens)
    assert accepted.status_code == 202
    operation = "/v1/ai/operations/" + original["operation_id"]
    request_id = accepted.json()["request_id"]
    body = payload()
    raw = json.dumps(body).encode()

    async def run():
        reading = asyncio.Event()
        checking_end = asyncio.Event()
        release = asyncio.Event()

        async def stream():
            if initial_empty:
                yield b""
            reading.set()
            await release.wait()
            yield raw[:1]
            yield raw[1:]

        async def pending_end():
            if initial_empty:
                yield b""
            checking_end.set()
            await release.wait()

        transport = httpx.ASGITransport(app=queue_env.app, client=("192.0.2.8", 50000))
        async with httpx.AsyncClient(
            transport=transport,
            base_url="http://testserver",
            headers=headers(queue_env.tokens),
        ) as client:
            upload_request = client.build_request(
                "POST",
                "/v1/ai/recognitions",
                content=stream(),
                headers={
                    "Content-Type": "application/json",
                    "Idempotency-Key": body["operation_id"],
                },
            )
            # Withhold input for a stream whose length is absent from the ASGI scope.
            del upload_request.headers["Transfer-Encoding"]
            upload = asyncio.create_task(client.send(upload_request))
            try:
                await asyncio.wait_for(reading.wait(), 2)
                limited = await client.post(
                    "/v1/sync/pull",
                    json={"device_id": "body-limit-test", "cursor": 0, "limit": 1},
                )
                pending = client.build_request(
                    "GET", operation, content=pending_end(), headers=get_headers
                )
                pending.headers.pop("Transfer-Encoding", None)
                blocked = await asyncio.wait_for(client.send(pending), 1)
                assert checking_end.is_set()
                for rejected in (limited, blocked):
                    assert rejected.status_code == 429
                    assert rejected.headers["Retry-After"] == "5"
                    assert rejected.json()["error"]["code"] == "rate_limited"

                for path in (operation, "/health/live", "/health/ready", "/v1/me"):
                    response = await client.get(path, headers=get_headers)
                    assert response.status_code == 200, path
                waited = await client.get(
                    operation, params={"wait_ms": 350}, headers=get_headers
                )
                assert waited.status_code == 200
                assert waited.json()["request_id"] == request_id
                assert waited.json()["state"] == "queued"
                assert not upload.done()
            finally:
                release.set()
                uploaded = await upload
            assert uploaded.status_code == 202

    asyncio.run(asyncio.wait_for(run(), 10))


def test_wait_expires_then_plain_get_reads_same_operation(operation_env):
    app, client, auth, op, rid = operation_env
    path = "/v1/ai/operations/" + op
    start = monotonic()
    waited = client.get(path + "?wait_ms=200", headers=auth)
    elapsed_ms = (monotonic() - start) * 1000
    assert elapsed_ms >= 140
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
    print(
        f"{app.state.engine.dialect.name} 200 ms budget returned queued in {elapsed_ms:.1f} ms"
    )


def test_overlapping_clients_recheck_one_wait_and_plain_get_stays_available(
    operation_env,
):
    app, client, auth, op, rid = operation_env
    path = "/v1/ai/operations/" + op
    first_read = Event()
    reads = []

    def observe(_conn, _cursor, statement, *_rest):
        if "ai_requests.operation_id = " in statement:
            reads.append(monotonic())
            first_read.set()

    event.listen(app.state.engine, "after_cursor_execute", observe)
    try:
        with TestClient(app) as other, ThreadPoolExecutor(max_workers=1) as thread:
            waiting = thread.submit(client.get, path + "?wait_ms=3500", headers=auth)
            assert first_read.wait(1)
            started = monotonic()
            duplicate = other.get(path + "?wait_ms=700", headers=auth)
            elapsed = monotonic() - started
            assert duplicate.status_code == 409
            assert duplicate.json()["error"]["code"] == "operation_wait_in_progress"
            assert elapsed < 0.4 and not waiting.done() and len(reads) == 1
            queued = other.get(path, headers=auth)
            assert queued.json()["state"] == "queued"
            assert queued.json()["request_id"] == rid
            assert len(reads) == 2
            assert Worker(app.state.queue, FakeProvider()).run_one()
            assert waiting.result(timeout=1).json()["state"] == "succeeded"
            print(
                f"second client got 409 in {elapsed * 1000:.1f} ms, then ordinary GET read original operation"
            )
    finally:
        event.remove(app.state.engine, "after_cursor_execute", observe)


def test_wait_slot_is_scoped_to_the_authenticated_account(env):  # noqa: F811
    second = login(env.auth, register_ai(env.auth))
    accepted, body = post_recognition(env.client, env.tokens)
    other, _ = post_recognition(env.client, second, body)
    assert accepted.status_code == other.status_code == 202
    first_id = accepted.json()["request_id"]
    second_id = other.json()["request_id"]
    assert first_id != second_id
    path = "/v1/ai/operations/" + body["operation_id"]
    first_read = Event()

    def observe(_conn, _cursor, statement, *_rest):
        if "ai_requests.operation_id = " in statement:
            first_read.set()

    event.listen(env.engine, "after_cursor_execute", observe)
    try:
        with env.client, ThreadPoolExecutor(max_workers=1) as thread:
            waiting = thread.submit(
                env.client.get, path + "?wait_ms=2500", headers=headers(env.tokens)
            )
            assert first_read.wait(1)
            distinct = env.client.get(path + "?wait_ms=150", headers=headers(second))
            assert (
                distinct.status_code == 200
                and distinct.json()["request_id"] == second_id
            )
            assert not waiting.done()
            assert Worker(env.queue, FakeProvider()).run_one()
            assert Worker(env.queue, FakeProvider()).run_one()
            assert waiting.result(timeout=1).json()["request_id"] == first_id
    finally:
        event.remove(env.engine, "after_cursor_execute", observe)


@pytest.mark.parametrize("settled", [False, True])
def test_wait_revalidates_session_before_reply(operation_env, settled):
    app, client, auth, op, _ = operation_env
    path = "/v1/ai/operations/" + op
    pending_read = Event()

    def observe(_conn, _cursor, statement, *_rest):
        if "ai_requests.operation_id = " in statement:
            pending_read.set()

    event.listen(app.state.engine, "after_cursor_execute", observe)
    try:
        with ThreadPoolExecutor(max_workers=1) as thread:
            waiting = thread.submit(client.get, path + "?wait_ms=350", headers=auth)
            assert pending_read.wait(1)
            assert client.post("/v1/auth/logout", headers=auth).status_code == 204
            if settled:
                assert Worker(app.state.queue, FakeProvider()).run_one()
            rejected = waiting.result(timeout=1)
            assert rejected.status_code == 401 and "result" not in rejected.json()
    finally:
        event.remove(app.state.engine, "after_cursor_execute", observe)


def start_asgi_get(app, path, auth, wait_ms):
    incoming = asyncio.Queue()
    incoming.put_nowait({"type": "http.request", "body": b"", "more_body": False})
    sent = []

    async def send(message):
        sent.append(message)

    request = asyncio.create_task(
        app(
            {
                "type": "http",
                "asgi": {"version": "3.0"},
                "http_version": "1.1",
                "method": "GET",
                "scheme": "http",
                "path": path,
                "query_string": f"wait_ms={wait_ms}".encode(),
                "headers": [(b"authorization", auth["Authorization"].encode())],
                "client": ("127.0.0.1", 1),
                "server": ("local", 80),
            },
            incoming.get,
            send,
        )
    )
    return request, incoming, sent


def test_http_disconnect_releases_wait_and_original_job_settles(operation_env):
    app, client, auth, op, rid = operation_env
    path = "/v1/ai/operations/" + op

    async def disconnect_during_get():
        loop = asyncio.get_running_loop()
        checked = asyncio.Event()

        def observe(_conn, _cursor, statement, *_rest):
            if "ai_requests.operation_id = " in statement:
                loop.call_soon_threadsafe(checked.set)

        event.listen(app.state.engine, "after_cursor_execute", observe)
        try:
            request, messages, sent = start_asgi_get(app, path, auth, 5000)
            await asyncio.wait_for(checked.wait(), 1)
            reconnect = await asyncio.to_thread(
                client.get, path + "?wait_ms=140", headers=auth
            )
            assert reconnect.status_code == 409
            assert not request.done()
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
    result = client.get(path + "?wait_ms=600", headers=auth).json()
    assert result["state"] == "succeeded" and result["request_id"] == rid
    assert fake.calls == 1


@pytest.mark.parametrize("cause", ["timeout", "disconnect"])
@pytest.mark.parametrize("phase", ["auth_checkout", "poll_checkout"])
def test_wait_exits_before_contended_connection_returns(
    operation_env, monkeypatch, phase, cause
):
    app, client, auth, op, rid = operation_env
    path = "/v1/ai/operations/" + op
    engine = app.state.engine
    pool = engine.pool
    stopped = Event()
    old_threads, late_checkouts = set(), []

    def checked_out(*_args):
        if stopped.is_set() and get_ident() in old_threads:
            late_checkouts.append(monotonic())

    async def exercise():
        loop = asyncio.get_running_loop()
        pending_read, blocked = asyncio.Event(), asyncio.Event()
        observe_contender = Event()
        original = pool._do_get

        def observe_checkout():
            if observe_contender.is_set() and pool.checkedout() == 1:
                old_threads.add(get_ident())
                loop.call_soon_threadsafe(blocked.set)
            return original()

        def observe_read(_conn, _cursor, statement, *_rest):
            if "ai_requests.operation_id = " in statement:
                loop.call_soon_threadsafe(pending_read.set)

        monkeypatch.setattr(pool, "_do_get", observe_checkout)
        event.listen(engine, "before_cursor_execute", observe_read)
        held = None
        request = None
        try:
            if phase == "auth_checkout":
                held = engine.connect()
                observe_contender.set()
            wait_ms = 850 if phase == "poll_checkout" else 160
            if cause == "disconnect":
                wait_ms = 2500
            started = monotonic()
            request, incoming, sent = start_asgi_get(app, path, auth, wait_ms)
            if phase == "poll_checkout":
                await asyncio.wait_for(pending_read.wait(), 1)
                held = await asyncio.to_thread(engine.connect)
                observe_contender.set()
            await asyncio.wait_for(blocked.wait(), 1)
            stopped_waiting = monotonic()
            if cause == "disconnect":
                incoming.put_nowait({"type": "http.disconnect"})
            done, _ = await asyncio.wait({request}, timeout=0.65)
            assert request in done, (
                f"{phase}: request still waiting for the held connection"
            )
            await request
            assert pool.checkedout() == 1
            assert sent[0]["status"] == (499 if cause == "disconnect" else 504)
            if cause == "timeout":
                assert (
                    json.loads(sent[1]["body"])["error"]["code"]
                    == "operation_wait_timeout"
                )
                assert (monotonic() - started) * 1000 >= wait_ms - 20
            print(
                f"{phase} {cause}: HTTP {sent[0]['status']} before check-in, {1000 * (monotonic() - stopped_waiting):.1f} ms after block"
            )
        finally:
            stopped.set()
            observe_contender.clear()
            if held is not None:
                held.close()
            if request is not None:
                await asyncio.wait_for(request, 3)
            event.remove(engine, "before_cursor_execute", observe_read)
        await asyncio.to_thread(assert_plain_reads, client, path, auth, rid)

    event.listen(pool, "checkout", checked_out)
    try:
        asyncio.run(exercise())
    finally:
        # The pool shutdown waits for the abandoned checkout thread as well.
        event.remove(pool, "checkout", checked_out)
    assert pool.checkedout() == 0
    assert not late_checkouts, f"{phase}: cancelled waiter took the returned connection"
    print(
        f"{engine.dialect.name} {phase} {cause}: pool 1 -> 0, cancelled checkouts = 0"
    )
    fake = FakeProvider()
    assert Worker(app.state.queue, fake).run_one() and fake.calls == 1
    # A new client can acquire the original operation's wait slot after exit.
    result = client.get(path + "?wait_ms=600", headers=auth).json()
    assert result["state"] == "succeeded" and result["request_id"] == rid


def assert_plain_reads(client, path, auth, rid):
    started = monotonic()
    assert client.get("/v1/me", headers=auth).status_code == 200
    plain = client.get(path, headers=auth).json()
    assert plain["request_id"] == rid and plain["state"] == "queued"
    assert monotonic() - started < 0.35


@pytest.fixture
def cold_operation_env(operation_env):
    seeded, _, auth, op, rid = operation_env
    settings = seeded.state.accounts.cfg
    app = create_app(settings, clock=seeded.state.queue.clock)
    engine = app.state.engine
    if engine.dialect.name == "postgresql":
        with seeded.state.engine.connect() as connection:
            schema = connection.scalar(text("SELECT current_schema()"))

        @event.listens_for(engine, "connect")
        def select_test_schema(raw, _record):
            from psycopg import sql

            raw.execute(sql.SQL("SET search_path TO {}").format(sql.Identifier(schema)))
            raw.commit()

    try:
        with TestClient(app) as client:
            assert engine.dialect.server_version_info is None
            assert engine.pool.size() == 1 and engine.pool.checkedin() == 0
            yield app, client, auth, op, rid
    finally:
        engine.dispose()


def test_cold_wait_initializes_dialect_for_later_connections(
    cold_operation_env, monkeypatch
):
    app, client, auth, op, rid = cold_operation_env
    engine = app.state.engine
    dialect_type = type(engine.dialect)
    initialize = dialect_type.initialize
    calls = []

    def record_initialization(dialect, connection):
        calls.append(connection.connection.driver_connection)
        initialize(dialect, connection)

    monkeypatch.setattr(dialect_type, "initialize", record_initialization)
    path = "/v1/ai/operations/" + op
    response = client.get(path + "?wait_ms=350", headers=auth)
    assert response.status_code == 200
    assert response.json()["request_id"] == rid and response.json()["state"] == "queued"
    assert engine.dialect.server_version_info is not None
    assert engine.dialect.default_schema_name

    engine.dispose()
    assert_plain_reads(client, path, auth, rid)
    with engine.connect() as connection:
        assert connection.connection.driver_connection is not calls[0]
        if engine.dialect.name == "sqlite":
            assert (
                connection.exec_driver_sql("SELECT 'a' REGEXP '^a'").scalar_one() == 1
            )
    assert len(calls) == 1


@pytest.mark.parametrize("cause", ["timeout", "disconnect"])
def test_cold_wait_releases_dialect_initialization(
    cold_operation_env, monkeypatch, cause
):
    app, client, auth, op, rid = cold_operation_env
    path = "/v1/ai/operations/" + op
    engine = app.state.engine
    pool, dialect = engine.pool, engine.dialect
    first, release, replacement, closed = Event(), Event(), Event(), Event()
    physical, initializing, checkouts = [], [], []
    connect, close = dialect.connect, dialect.do_close
    initialize = type(dialect).initialize

    def observe_connect(*args, **kwargs):
        raw = connect(*args, **kwargs)
        physical.append(raw)
        if len(physical) == 2:
            replacement.set()
        return raw

    def gate_initialize(initializing_dialect, connection):
        raw = connection.connection.driver_connection
        initializing.append(raw)
        if raw is physical[0]:
            first.set()
            assert release.wait(4)
            try:
                initialize(initializing_dialect, connection)
            finally:
                initializing_dialect.default_schema_name = "abandoned_initializer"
        else:
            initialize(initializing_dialect, connection)

    def observe_close(raw):
        close(raw)
        if raw is physical[0]:
            closed.set()

    def observe_checkout(raw, *_args):
        checkouts.append(raw)

    monkeypatch.setattr(dialect, "connect", observe_connect)
    monkeypatch.setattr(type(dialect), "initialize", gate_initialize)
    monkeypatch.setattr(dialect, "do_close", observe_close)
    event.listen(pool, "checkout", observe_checkout)

    async def exercise():
        wait_ms = 350 if cause == "timeout" else 4000
        request, incoming, sent = start_asgi_get(app, path, auth, wait_ms)
        ordinary = None
        try:
            assert await asyncio.to_thread(first.wait, 1)
            assert initializing == physical and len(physical) == 1
            assert pool.checkedout() == 1 and not checkouts
            if cause == "disconnect":
                incoming.put_nowait({"type": "http.disconnect"})
            await asyncio.wait_for(asyncio.shield(request), 0.8)
            status_code = sent[0]["status"]
            assert status_code == (504 if cause == "timeout" else 499)
            if cause == "timeout":
                assert (
                    json.loads(sent[1]["body"])["error"]["code"]
                    == "operation_wait_timeout"
                )
            exited = monotonic()
            while pool.checkedout() and monotonic() - exited < 0.25:
                await asyncio.sleep(0.005)
            assert pool.checkedout() == 0 and not closed.is_set()
            released_ms = (monotonic() - exited) * 1000

            started = monotonic()
            ordinary = asyncio.create_task(
                asyncio.to_thread(assert_plain_reads, client, path, auth, rid)
            )
            assert await asyncio.to_thread(replacement.wait, 0.45)
            done, _ = await asyncio.wait({ordinary}, timeout=0.45)
            print(
                f"{dialect.name} initialize {cause}: HTTP {status_code}, pool 1 -> 0 in {released_ms:.1f} ms, "
                f"replacement connected, ordinary GETs {'completed' if done else 'still waiting'} "
                f"after {(monotonic() - started) * 1000:.1f} ms with old initialization held"
            )
            assert done, (
                "replacement connected but ordinary GETs are blocked by old initialization"
            )
            await ordinary
            assert not release.is_set() and not closed.is_set()
            assert initializing == physical and len(physical) == 2
            healthy = physical[1]
            assert checkouts and all(raw is healthy for raw in checkouts)
            assert dialect.server_version_info is not None
            schema = dialect.default_schema_name
            with engine.connect() as connection:
                assert connection.connection.driver_connection is healthy
                release.set()
                assert await asyncio.to_thread(closed.wait, 1), (
                    "old connection still open"
                )
                assert connection.exec_driver_sql("SELECT 1").scalar_one() == 1
            assert schema and dialect.default_schema_name == schema
            assert schema != "abandoned_initializer"
            await asyncio.to_thread(assert_plain_reads, client, path, auth, rid)
            assert all(raw is healthy for raw in checkouts)
            assert (pool.checkedout(), pool.checkedin(), pool.overflow()) == (0, 1, 0)
            print(
                f"{dialect.name} initialize {cause}: old handle closed, pool out/in/overflow 0/1/0"
            )
        finally:
            release.set()
            if ordinary is not None:
                await asyncio.gather(ordinary, return_exceptions=True)
            await asyncio.wait_for(request, 3)

    try:
        asyncio.run(exercise())
    finally:
        event.remove(pool, "checkout", observe_checkout)

    fake = FakeProvider()
    assert Worker(app.state.queue, fake).run_one() and fake.calls == 1
    result = client.get(path + "?wait_ms=700", headers=auth).json()
    assert result["state"] == "succeeded" and result["request_id"] == rid
    with Session(engine) as db:
        assert db.scalar(select(func.count()).select_from(AIAttempt)) == 1
        settled = db.get(AIReservation, rid)
        assert (settled.state, settled.actual) == ("settled", 140)
        assert db.scalar(select(func.count()).select_from(CostLedger)) == 6


@pytest.mark.parametrize("cause", ["timeout", "disconnect"])
@pytest.mark.parametrize("phase", ["pre_ping", "connect", "reconnect"])
def test_wait_releases_pool_slot_before_driver_checkout_returns(
    operation_env, monkeypatch, phase, cause
):
    app, client, auth, op, rid = operation_env
    path = "/v1/ai/operations/" + op
    engine, dialect = app.state.engine, app.state.engine.dialect
    stale = None
    if phase == "connect":
        engine.dispose()
        assert engine.pool.checkedin() == 0
    elif phase == "reconnect":
        with engine.connect() as connection:
            stale = connection.connection.driver_connection
        stale.close()

    pool = engine.pool
    release, closing = Event(), Event()
    entered = Event()
    late, checkouts, probes, invalidated = [], [], [], []
    ping, connect, close = dialect.do_ping, dialect.connect, dialect.do_close

    def gate_ping(raw):
        probes.append(raw)
        if phase == "pre_ping" and not entered.is_set():
            late.append(raw)
            entered.set()
            assert release.wait(4)
            healthy = ping(raw)
            # A late failed probe must not invalidate the replacement connection.
            return healthy if cause == "disconnect" else False
        return ping(raw)

    def gate_connect(*args, **kwargs):
        if phase != "pre_ping" and not entered.is_set():
            entered.set()
            assert release.wait(4)
            raw = connect(*args, **kwargs)
            late.append(raw)
            return raw
        return connect(*args, **kwargs)

    def close_late(raw):
        close(raw)
        if any(raw is abandoned for abandoned in late):
            closing.set()

    def observe_checkout(raw, *_args):
        checkouts.append(raw)

    def observe_invalidate(raw, *_args):
        invalidated.append(raw)

    monkeypatch.setattr(dialect, "do_ping", gate_ping)
    monkeypatch.setattr(dialect, "connect", gate_connect)
    monkeypatch.setattr(dialect, "do_close", close_late)
    event.listen(pool, "checkout", observe_checkout)
    event.listen(pool, "invalidate", observe_invalidate)

    async def exercise():
        request, incoming, sent = start_asgi_get(
            app, path, auth, 340 if cause == "timeout" else 4000
        )
        try:
            assert await asyncio.to_thread(entered.wait, 1), "driver gate did not start"
            assert pool.checkedout() == 1
            if phase == "reconnect":
                assert invalidated == [stale]
            if cause == "disconnect":
                incoming.put_nowait({"type": "http.disconnect"})
            await asyncio.wait_for(asyncio.shield(request), 0.8)
            assert sent[0]["status"] == (504 if cause == "timeout" else 499)
            if cause == "timeout":
                assert (
                    json.loads(sent[1]["body"])["error"]["code"]
                    == "operation_wait_timeout"
                )
            exited = monotonic()
            while pool.checkedout() and monotonic() - exited < 0.25:
                await asyncio.sleep(0.005)
            assert pool.checkedout() == 0, (
                "HTTP exited but driver still owns the pool slot"
            )
            released_ms = (monotonic() - exited) * 1000
            ordinary_started = monotonic()
            await asyncio.wait_for(
                asyncio.to_thread(assert_plain_reads, client, path, auth, rid), 0.5
            )
            ordinary_ms = (monotonic() - ordinary_started) * 1000
            assert not release.is_set() and not closing.is_set()
            healthy = checkouts[-1]
            assert all(raw is healthy for raw in checkouts)
            assert all(raw is not healthy for raw in late)
            assert any(raw is healthy for raw in probes)
            print(
                f"{dialect.name} {phase} {cause}: HTTP {sent[0]['status']}, pool 1 -> 0 "
                f"within {released_ms:.1f} ms of HTTP exit, plain GETs in {ordinary_ms:.1f} ms with gate held"
            )
            with engine.connect() as connection:
                assert connection.connection.driver_connection is healthy
                release.set()
                assert await asyncio.to_thread(closing.wait, 1), (
                    "late connection was not closed"
                )
                assert connection.exec_driver_sql("SELECT 1").scalar_one() == 1
            await asyncio.to_thread(assert_plain_reads, client, path, auth, rid)
            assert all(raw is healthy for raw in checkouts)
            assert (pool.checkedout(), pool.checkedin(), pool.overflow()) == (0, 1, 0)
            print(
                f"{dialect.name} {phase} {cause}: late handle closed, pool out/in/overflow 0/1/0"
            )
        finally:
            release.set()
            await asyncio.wait_for(request, 3)

    try:
        asyncio.run(exercise())
    finally:
        event.remove(pool, "checkout", observe_checkout)
        event.remove(pool, "invalidate", observe_invalidate)
    fake = FakeProvider()
    assert Worker(app.state.queue, fake).run_one() and fake.calls == 1
    final = client.get(path + "?wait_ms=700", headers=auth).json()
    assert final["state"] == "succeeded" and final["request_id"] == rid
    with Session(engine) as db:
        assert db.scalar(select(func.count()).select_from(AIAttempt)) == 1
        settled = db.get(AIReservation, rid)
        assert (settled.state, settled.actual) == ("settled", 140)
        assert db.scalar(select(func.count()).select_from(CostLedger)) == 6


@pytest.mark.parametrize("cause", ["timeout", "disconnect"])
def test_wait_cancels_running_database_statement(operation_env, cause):
    app, client, auth, op, rid = operation_env
    path = "/v1/ai/operations/" + op
    engine = app.state.engine
    pg = engine.dialect.name == "postgresql"
    args, options = engine.dialect.create_connect_args(engine.url)
    blocker = (
        psycopg.connect(*args, **options, autocommit=True) if pg else nullcontext()
    )
    release = Event()
    cancelled, backend_pid = [], []

    async def exercise(observer):
        loop = asyncio.get_running_loop()
        running = asyncio.Event()
        injected = Event()

        def delay_status(_conn, cursor, statement, params, *_rest):
            if "ai_requests.operation_id = " not in statement or injected.is_set():
                return statement, params
            injected.set()
            if pg:
                backend_pid.append(cursor.connection.info.backend_pid)
                loop.call_soon_threadsafe(running.set)
                return statement + " AND EXISTS (SELECT 1 FROM pg_sleep(3))", params
            entered = False

            def step():
                nonlocal entered
                if not entered:
                    entered = True
                    loop.call_soon_threadsafe(running.set)
                return not release.is_set()

            cursor.connection.create_function("recognition_test_step", 0, step)
            return (
                statement + " AND (WITH RECURSIVE held(v) AS (VALUES(1) UNION ALL "
                "SELECT v+1 FROM held WHERE recognition_test_step()) "
                "SELECT max(v) FROM held) > 0",
                params,
            )

        def capture_cancel(context):
            statement = context.statement or ""
            if "pg_sleep(3)" in statement:
                assert isinstance(
                    context.original_exception, psycopg.errors.QueryCanceled
                )
                cancelled.append("57014")
            if "recognition_test_step()" in statement:
                cancelled.append(context.original_exception.sqlite_errorcode)

        event.listen(engine, "before_cursor_execute", delay_status, retval=True)
        event.listen(engine, "handle_error", capture_cancel)
        request, incoming, sent = start_asgi_get(
            app, path, auth, 500 if cause == "timeout" else 4000
        )
        try:
            await asyncio.wait_for(running.wait(), 1)
            if pg:

                async def query_active():
                    while not observer.execute(
                        "SELECT 1 FROM pg_stat_activity WHERE pid = %s "
                        "AND wait_event = 'PgSleep'",
                        (backend_pid[0],),
                    ).fetchone():
                        await asyncio.sleep(0.005)

                await asyncio.wait_for(query_active(), 0.3)
            assert engine.pool.checkedout() == 1
            if cause == "disconnect":
                incoming.put_nowait({"type": "http.disconnect"})
            await asyncio.wait_for(asyncio.shield(request), 0.8)
            assert sent[0]["status"] == (504 if cause == "timeout" else 499)
            response_at = monotonic()
            while engine.pool.checkedout() and monotonic() - response_at < 0.25:
                await asyncio.sleep(0.005)
            assert engine.pool.checkedout() == 0, (
                "HTTP exited but database connection is still held"
            )
            assert cancelled == (["57014"] if pg else [sqlite3.SQLITE_INTERRUPT])
            print(
                f"{engine.dialect.name} status {cause}: driver cancelled {cancelled[0]}, pool 1 -> 0 within {(monotonic() - response_at) * 1000:.1f} ms of HTTP exit"
            )
            await asyncio.to_thread(assert_plain_reads, client, path, auth, rid)
        finally:
            release.set()
            if pg and backend_pid and engine.pool.checkedout():
                observer.execute("SELECT pg_cancel_backend(%s)", (backend_pid[0],))
            await asyncio.wait_for(request, 3)
            event.remove(engine, "before_cursor_execute", delay_status)
            event.remove(engine, "handle_error", capture_cancel)

    with blocker as observer:
        asyncio.run(exercise(observer))
    fake = FakeProvider()
    assert Worker(app.state.queue, fake).run_one() and fake.calls == 1
    final = client.get(path, headers=auth).json()
    assert final["state"] == "succeeded" and final["request_id"] == rid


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
