"""Exercise transactional queue notifications on an isolated PostgreSQL."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from threading import Barrier, Event, Lock, get_ident
from time import monotonic, sleep
from uuid import uuid4

import psycopg
import pytest
from psycopg import sql as pg_sql
from sqlalchemy import event, func, select, text
from sqlalchemy.orm import Session

from app import queue as queue_module, worker as worker_module
from app.db import AIAttempt, AIRequest, AIResult, CostLedger
from app.gateway_provider import FakeProvider
from app.pg_notifications import RECOGNITION_DONE, notify
from app.queue import Queue
from app.worker import Worker, run_workers
from test_api import payload
from test_auth import headers
from test_queue import authenv, env, pg_only, reservation, status, submit  # noqa: F401
from test_s1_s6_queue import post_recognition

CHANNEL = "qingshi_queue_ready"


def notification_args(sql, params):
    if params is None or "SELECT pg_notify" not in str(sql):
        return None
    return (
        (params["channel"], params.get("payload", ""))
        if isinstance(params, dict)
        else params
    )


def flush_notifications(test_env):
    # A notice on a private channel marks the end of earlier sends across schemas.
    args, options = test_env.engine.dialect.create_connect_args(test_env.engine.url)
    channel = "qingshi_test_" + uuid4().hex
    with psycopg.connect(*args, **options, autocommit=True) as observer:
        observer.execute(pg_sql.SQL("LISTEN {}").format(pg_sql.Identifier(channel)))
        notify(test_env.engine, channel)
        assert [n.channel for n in observer.notifies(timeout=2, stop_after=1)] == [
            channel
        ]


@pytest.fixture
def single_pool_env(request, monkeypatch):
    monkeypatch.setenv("DB_POOL_SIZE", "1")
    monkeypatch.setenv("DB_MAX_OVERFLOW", "0")
    test_env = request.getfixturevalue("env")
    pg_only(test_env)
    assert test_env.engine.pool.size() == 1
    return test_env


@contextmanager
def hold_postgresql_notification(test_env, monkeypatch, channel, payload=""):
    flush_notifications(test_env)
    args, options = test_env.engine.dialect.create_connect_args(test_env.engine.url)
    lock_key = uuid4().int & ((1 << 63) - 1)
    publisher = []
    original = psycopg.Cursor.execute

    def execute(cursor, sql, params=None, **kwargs):
        if notification_args(sql, params) == (channel, payload):
            publisher.append(cursor.connection.info.backend_pid)
            # Deliberately hold the notification transport beyond its normal limit.
            original(cursor, "SET statement_timeout = 0")
            original(cursor, "SELECT pg_advisory_xact_lock(%s)", (lock_key,))
        return original(cursor, sql, params, **kwargs)

    with psycopg.connect(*args, **options, autocommit=True) as owner:
        owner.execute("SELECT pg_advisory_lock(%s)", (lock_key,))

        def blocked():
            return (
                publisher
                and owner.execute(
                    "SELECT 1 FROM pg_stat_activity WHERE pid = %s AND wait_event = 'advisory'",
                    (publisher[0],),
                ).fetchone()
            )

        def unblock():
            owner.execute("SELECT pg_advisory_unlock(%s)", (lock_key,))

        with monkeypatch.context() as patch:
            patch.setattr(psycopg.Cursor, "execute", execute)
            try:
                yield blocked, unblock
            finally:
                unblock()


def test_pg_post_returns_202_while_enqueue_notification_is_blocked(
    single_pool_env, monkeypatch
):
    test_env = single_pool_env
    fake = FakeProvider()
    with (
        ThreadPoolExecutor(max_workers=2) as thread,
        hold_postgresql_notification(test_env, monkeypatch, CHANNEL) as (
            blocked,
            unblock,
        ),
        workers_running(test_env, fake),
    ):
        try:
            until(lambda: listener_pid(test_env))
            started = monotonic()
            response = thread.submit(post_recognition, test_env.client, test_env.tokens)
            until(blocked)
            accepted, body = response.result(timeout=0.4)
            assert accepted.status_code == 202 and blocked()
            request_id = accepted.json()["request_id"]
            print(
                f"enqueue notification still blocked, HTTP 202 in {(monotonic() - started) * 1000:.1f} ms"
            )
            thread.submit(settle, test_env, request_id).result(timeout=1.5)
            assert blocked()
        finally:
            unblock()
    path = "/v1/ai/operations/" + body["operation_id"]
    result = test_env.client.get(path, headers=headers(test_env.tokens)).json()
    assert result["state"] == "succeeded" and result["request_id"] == request_id
    assert_one_dispatch(test_env, request_id, fake)


def test_pg_worker_dispatches_next_while_settlement_notification_is_blocked(
    single_pool_env, monkeypatch
):
    test_env = single_pool_env
    first, first_body = post_recognition(test_env.client, test_env.tokens)
    first_id = first.json()["request_id"]
    test_env.now[0] += 1
    second, second_body = post_recognition(test_env.client, test_env.tokens)
    second_id = second.json()["request_id"]
    assert first.status_code == second.status_code == 202
    fake = FakeProvider()
    first_claimed, allow_next = Event(), Event()
    claim = test_env.queue.claim

    def hold_next_claim(*args, **kwargs):
        if first_claimed.is_set():
            assert allow_next.wait(3)
        claimed = claim(*args, **kwargs)
        if claimed and claimed[0] == first_id:
            first_claimed.set()
        return claimed

    monkeypatch.setattr(test_env.queue, "claim", hold_next_claim)
    with (
        ThreadPoolExecutor(max_workers=1) as thread,
        hold_postgresql_notification(
            test_env, monkeypatch, RECOGNITION_DONE, first_body["operation_id"]
        ) as (blocked, unblock),
        workers_running(test_env, fake),
    ):
        try:
            until(blocked)
            assert fake.calls == 1
            started = monotonic()
            allow_next.set()
            thread.submit(settle, test_env, second_id).result(timeout=1)
            assert blocked() and fake.calls == 2
            print(
                f"first settlement notification still blocked, next task settled within {(monotonic() - started) * 1000:.1f} ms of observing the block"
            )
        finally:
            allow_next.set()
            unblock()
    for body, request_id in [(first_body, first_id), (second_body, second_id)]:
        path = "/v1/ai/operations/" + body["operation_id"]
        result = test_env.client.get(path, headers=headers(test_env.tokens)).json()
        assert result["state"] == "succeeded" and result["request_id"] == request_id
        assert reservation(test_env, request_id)[::2] == ("settled", 140)
        with Session(test_env.engine) as db:
            assert (
                db.scalar(
                    select(func.count())
                    .select_from(AIAttempt)
                    .where(AIAttempt.request_id == request_id)
                )
                == 1
            )
            assert (
                db.scalar(
                    select(func.count())
                    .select_from(CostLedger)
                    .where(CostLedger.request_id == request_id)
                )
                == 6
            )


@pytest.mark.parametrize("failed_channel", [CHANNEL, RECOGNITION_DONE])
def test_pg_notify_failure_does_not_undo_business_commit(
    env,  # noqa: F811
    failed_channel,
    monkeypatch,
):
    pg_only(env)
    flush_notifications(env)
    release_provider, pending_read = Event(), Event()
    faults = []

    class HeldProvider(FakeProvider):
        def execute(self, kind, request):
            assert release_provider.wait(3)
            return super().execute(kind, request)

    fake = HeldProvider()
    # Use the Worker queue without the API process's local wake callback.
    env.queue = Queue(env.engine, env.queue.cfg, env.queue.clock)

    execute = psycopg.Cursor.execute

    def reject_notify(cursor, statement, parameters=None, **kwargs):
        args = notification_args(statement, parameters)
        if args and args[0] == failed_channel:
            # PostgreSQL rejects this payload and aborts the sending transaction.
            try:
                return execute(
                    cursor, statement, (failed_channel, "x" * 8_000), **kwargs
                )
            except psycopg.errors.InvalidParameterValue:
                faults.append(failed_channel)
                raise
        return execute(cursor, statement, parameters, **kwargs)

    def observe(_conn, _cursor, statement, *_rest):
        if "ai_requests.operation_id = " in statement:
            pending_read.set()

    monkeypatch.setattr(psycopg.Cursor, "execute", reject_notify)
    event.listen(env.engine, "after_cursor_execute", observe)
    try:
        with (
            env.client,
            workers_running(env, fake),
            ThreadPoolExecutor(max_workers=1) as thread,
        ):
            until(lambda: listener_pid(env))
            started = monotonic()
            try:
                accepted, body = post_recognition(env.client, env.tokens)
                assert accepted.status_code == 202, accepted.text
                request_id = accepted.json()["request_id"]
                path = "/v1/ai/operations/" + body["operation_id"]
                waiting = thread.submit(
                    env.client.get, path + "?wait_ms=2500", headers=headers(env.tokens)
                )
                assert pending_read.wait(1)
                pending_at = monotonic()
            finally:
                release_provider.set()
            result = waiting.result(timeout=2).json()
            assert result["state"] == "succeeded" and result["request_id"] == request_id
            if failed_channel == RECOGNITION_DONE:
                waited = monotonic() - pending_at
                assert 0.4 <= waited < 1.5
                print(
                    f"failed settlement notification: held GET used {waited * 1000:.1f} ms polling fallback"
                )
            replay, _ = post_recognition(env.client, env.tokens, body)
            assert (
                replay.status_code == 202 and replay.json()["request_id"] == request_id
            )
            assert env.client.get(path, headers=headers(env.tokens)).json() == result
            print(
                f"{failed_channel} failed: HTTP 202 and one result in {(monotonic() - started) * 1000:.1f} ms"
            )
    finally:
        event.remove(env.engine, "after_cursor_execute", observe)
    flush_notifications(env)
    assert faults == [failed_channel]
    assert_one_dispatch(env, request_id, fake)
    with Session(env.engine) as db:
        assert db.scalar(select(func.count()).select_from(AIRequest)) == 1
        assert db.scalar(select(func.count()).select_from(AIResult)) == 1


@pytest.mark.parametrize("rollback", [False, True])
def test_pg_enqueue_signal_obeys_commit_and_rollback(env, rollback):  # noqa: F811
    pg_only(env)
    flush_notifications(env)
    args, options = env.engine.dialect.create_connect_args(env.engine.url)
    committing = Event()
    release = Event()
    body = payload()
    path = "/v1/ai/operations/" + body["operation_id"]

    def hold(session):
        if any(
            isinstance(row, AIRequest)
            and row.operation_id == body["operation_id"]
            and row.state == "queued"
            for row in session.identity_map.values()
        ):
            committing.set()
            assert release.wait(3)
            if rollback:
                raise RuntimeError("synthetic enqueue rollback")

    with psycopg.connect(*args, **options, autocommit=True) as observer:
        observer.execute("LISTEN qingshi_queue_ready")
        event.listen(Session, "before_commit", hold)
        try:
            with ThreadPoolExecutor(max_workers=1) as threads:
                response = threads.submit(
                    post_recognition, env.client, env.tokens, body
                )
                try:
                    assert committing.wait(1)
                    assert list(observer.notifies(timeout=0.06)) == []
                    assert (
                        env.client.get(path, headers=headers(env.tokens)).status_code
                        == 404
                    )
                finally:
                    release.set()
                if rollback:
                    with pytest.raises(
                        RuntimeError, match="synthetic enqueue rollback"
                    ):
                        response.result(timeout=2)
                else:
                    accepted, _ = response.result(timeout=2)
                    assert accepted.status_code == 202
        finally:
            event.remove(Session, "before_commit", hold)

        flush_notifications(env)
        notices = list(observer.notifies(timeout=0.2, stop_after=1))
        if rollback:
            assert notices == []
            assert env.client.get(path, headers=headers(env.tokens)).status_code == 404
            assert env.queue.work_flags() == (False, False)
            with Session(env.engine) as db:
                assert db.scalar(select(func.count()).select_from(CostLedger)) == 0
            print("rollback: no queue row or notification")
        else:
            assert [notice.channel for notice in notices] == [CHANNEL]
            queued = env.client.get(path, headers=headers(env.tokens)).json()
            assert queued["state"] == "queued"
            replay, _ = post_recognition(env.client, env.tokens, body)
            assert replay.json()["request_id"] == queued["request_id"]
            assert list(observer.notifies(timeout=0.06)) == []
            print("commit: one notice after commit, no notice on replay")


@pytest.mark.parametrize("rollback", [False, True])
def test_pg_settlement_signal_obeys_commit_and_rollback(env, rollback):  # noqa: F811
    pg_only(env)
    flush_notifications(env)
    accepted, body = post_recognition(env.client, env.tokens)
    assert accepted.status_code == 202
    request_id = accepted.json()["request_id"]
    committing, release = Event(), Event()
    fake = FakeProvider()
    args, options = env.engine.dialect.create_connect_args(env.engine.url)

    def hold(session):
        if any(
            isinstance(row, AIRequest)
            and row.id == request_id
            and row.state == "succeeded"
            for row in session.identity_map.values()
        ):
            committing.set()
            assert release.wait(3)
            if rollback:
                raise RuntimeError("synthetic settlement rollback")

    with psycopg.connect(*args, **options, autocommit=True) as observer:
        observer.execute("LISTEN qingshi_recognition_done")
        event.listen(Session, "before_commit", hold)
        try:
            with ThreadPoolExecutor(max_workers=1) as threads:
                worker = threads.submit(Worker(env.queue, fake).run_one)
                try:
                    assert committing.wait(1)
                    assert status(env, request_id).json()["state"] == "dispatching"
                    assert list(observer.notifies(timeout=0.06)) == []
                finally:
                    release.set()
                if rollback:
                    with pytest.raises(
                        RuntimeError, match="synthetic settlement rollback"
                    ):
                        worker.result(timeout=2)
                else:
                    assert worker.result(timeout=2)
        finally:
            event.remove(Session, "before_commit", hold)
        flush_notifications(env)
        notices = list(observer.notifies(timeout=0.2, stop_after=1))
    if rollback:
        assert status(env, request_id).json()["state"] == "dispatching"
        assert reservation(env, request_id)[0] == "held"
        with Session(env.engine) as db:
            assert db.get(AIResult, request_id) is None
            assert set(db.scalars(select(CostLedger.event))) == {"reserve"}
        assert notices == []
        print(
            "settlement rollback: dispatch record retained, no result or notification"
        )
    else:
        assert [(notice.channel, notice.payload) for notice in notices] == [
            (RECOGNITION_DONE, body["operation_id"])
        ]
        assert_one_dispatch(env, request_id, fake)


def until(predicate, timeout=3):
    deadline = monotonic() + timeout
    while monotonic() < deadline:
        if value := predicate():
            return value
        sleep(0.01)
    assert False, "expected PostgreSQL/Worker state did not arrive"


def listener_pid(test_env, exclude=0):
    with test_env.engine.connect() as conn:
        return conn.scalar(
            text("""
                SELECT pid FROM pg_stat_activity
                WHERE datname = current_database() AND application_name = :name
                AND pid <> :exclude AND state = 'idle' AND query LIKE 'LISTEN %'
            """),
            {"name": CHANNEL, "exclude": exclude},
        )


@contextmanager
def workers_running(test_env, provider, concurrency=1):
    stopped = Event()
    with ThreadPoolExecutor(max_workers=1) as thread:
        run = thread.submit(
            run_workers, test_env.queue, provider, stopped, concurrency=concurrency
        )
        try:
            yield
        finally:
            stopped.set()
            run.result(timeout=5)


def assert_one_dispatch(test_env, request_id, provider):
    assert provider.calls == 1
    assert reservation(test_env, request_id)[::2] == ("settled", 140)
    with Session(test_env.engine) as db:
        assert db.scalar(select(func.count()).select_from(AIAttempt)) == 1
        assert db.scalar(select(func.count()).select_from(CostLedger)) == 6


def settle(test_env, request_id, timeout=2):
    until(lambda: status(test_env, request_id).json()["state"] == "succeeded", timeout)


def test_pg_commit_wakes_two_workers_but_duplicates_dispatch_once(env, monkeypatch):  # noqa: F811
    pg_only(env)
    # Distinguish notification from the periodic probe under real wall time.
    monkeypatch.setattr(worker_module, "POLL_INTERVAL_SECONDS", 3)
    probe = env.queue.work_flags
    lock, contenders = Lock(), Barrier(2)
    idle_threads, ready_threads = set(), set()

    def observe_probe():
        flags = probe()
        with lock:
            (ready_threads if flags[0] else idle_threads).add(get_ident())
        if flags[0]:
            contenders.wait(1)
        return flags

    monkeypatch.setattr(env.queue, "work_flags", observe_probe)
    fake = FakeProvider()
    with workers_running(env, fake, concurrency=2):
        until(lambda: listener_pid(env))
        until(lambda: len(idle_threads) == 2)
        started = monotonic()
        request_id = submit(env)
        with env.engine.begin() as conn:
            conn.execute(text("SELECT pg_notify(:channel, '')"), {"channel": CHANNEL})
        with env.engine.begin() as conn:
            conn.execute(text("SELECT pg_notify(:channel, '')"), {"channel": CHANNEL})
        settle(env, request_id, timeout=0.8)
        elapsed_ms = (monotonic() - started) * 1000
        assert len(ready_threads) == 2
        print(
            f"two workers observed ready, one dispatch, enqueue to settled {elapsed_ms:.1f} ms"
        )
    assert_one_dispatch(env, request_id, fake)


def test_pg_worker_start_drains_already_committed_work(env, monkeypatch):  # noqa: F811
    pg_only(env)
    monkeypatch.setattr(worker_module, "POLL_INTERVAL_SECONDS", 3)
    assert listener_pid(env) is None
    request_id = submit(env)
    fake = FakeProvider()
    with workers_running(env, fake):
        settle(env, request_id, timeout=0.8)
    assert_one_dispatch(env, request_id, fake)


def test_pg_worker_polls_in_500ms_when_enqueue_notice_is_lost(env, monkeypatch):  # noqa: F811
    pg_only(env)
    flush_notifications(env)
    assert worker_module.POLL_INTERVAL_SECONDS == 0.5
    listen = worker_module.listen

    @contextmanager
    def listen_before_starting_workers(engine, channel, wake):
        registered = Event()

        def observe_wake(payload):
            wake(payload)
            if payload is None:
                registered.set()

        with listen(engine, channel, observe_wake):
            # The first Worker probe clears the listener's startup wake.
            assert registered.wait(2)
            yield

    monkeypatch.setattr(worker_module, "listen", listen_before_starting_workers)
    send = queue_module.notify
    dropped = Event()

    def lose_enqueue_notice(engine, channel, payload=""):
        if channel == CHANNEL:
            dropped.set()
        else:
            send(engine, channel, payload)

    monkeypatch.setattr(queue_module, "notify", lose_enqueue_notice)
    probe = env.queue.work_flags
    arm, saw_empty, release = Event(), Event(), Event()

    def observe_probe():
        flags = probe()
        if arm.is_set() and not flags[0]:
            arm.clear()
            saw_empty.set()
            assert release.wait(2)
        return flags

    monkeypatch.setattr(env.queue, "work_flags", observe_probe)
    fake = FakeProvider()
    with workers_running(env, fake):
        until(lambda: listener_pid(env))
        arm.set()
        try:
            assert saw_empty.wait(1)
            request_id = submit(env)
            assert dropped.is_set()
            assert status(env, request_id).json()["state"] == "queued"
            started = monotonic()
        finally:
            release.set()
        settle(env, request_id, timeout=1)
        elapsed = monotonic() - started
        assert 0.45 <= elapsed < 1
        print(f"no enqueue notice, 500 ms probe settled in {elapsed * 1000:.1f} ms")
    assert_one_dispatch(env, request_id, fake)


def test_pg_worker_rechecks_queue_on_listener_reconnect(env, monkeypatch):  # noqa: F811
    pg_only(env)
    monkeypatch.setattr(worker_module, "POLL_INTERVAL_SECONDS", 3)
    probe = env.queue.work_flags
    saw_empty = Event()

    def observe_probe():
        flags = probe()
        if not flags[0]:
            saw_empty.set()
        return flags

    monkeypatch.setattr(env.queue, "work_flags", observe_probe)
    fake = FakeProvider()
    with workers_running(env, fake):
        old_pid = until(lambda: listener_pid(env))
        assert saw_empty.wait(1)
        with env.engine.begin() as conn:
            assert conn.scalar(
                text("SELECT pg_terminate_backend(:pid, 1000)"), {"pid": old_pid}
            )
        assert listener_pid(env) is None
        started = monotonic()
        request_id = submit(env)
        assert status(env, request_id).json()["state"] == "queued"
        new_pid = until(lambda: listener_pid(env, exclude=old_pid), timeout=2)
        settle(env, request_id, timeout=0.8)
        elapsed = monotonic() - started
        assert elapsed < 2
        print(
            f"listener backend changed from {old_pid} to {new_pid}, backlog settled in {elapsed * 1000:.1f} ms"
        )
    assert_one_dispatch(env, request_id, fake)
