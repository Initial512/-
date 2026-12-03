"""Exercise transactional queue notifications on an isolated PostgreSQL."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from threading import Barrier, Event, Lock, get_ident
from time import monotonic, sleep

import psycopg
import pytest
from sqlalchemy import event, func, select, text
from sqlalchemy.orm import Session

from app import queue as queue_module, worker as worker_module
from app.db import AIAttempt, CostLedger
from app.gateway_provider import FakeProvider
from app.worker import run_workers
from test_api import payload
from test_auth import headers
from test_queue import authenv, env, pg_only, reservation, status, submit  # noqa: F401
from test_s1_s6_queue import post_recognition

CHANNEL = "qingshi_queue_ready"


@pytest.mark.parametrize("rollback", [False, True])
def test_pg_enqueue_signal_obeys_commit_and_rollback(env, rollback):  # noqa: F811
    pg_only(env)
    args, options = env.engine.dialect.create_connect_args(env.engine.url)
    notified_inside_transaction = Event()
    release = Event()
    body = payload()
    path = "/v1/ai/operations/" + body["operation_id"]

    def hold(_conn, _cursor, statement, parameters, *_rest):
        if "pg_notify" in statement and parameters.get("channel") == CHANNEL:
            notified_inside_transaction.set()
            assert release.wait(3)
            if rollback:
                raise RuntimeError("synthetic enqueue rollback")

    with psycopg.connect(*args, **options, autocommit=True) as observer:
        observer.execute("LISTEN qingshi_queue_ready")
        event.listen(env.engine, "after_cursor_execute", hold)
        try:
            with ThreadPoolExecutor(max_workers=1) as threads:
                response = threads.submit(
                    post_recognition, env.client, env.tokens, body
                )
                try:
                    assert notified_inside_transaction.wait(1)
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
            event.remove(env.engine, "after_cursor_execute", hold)

        notices = list(observer.notifies(timeout=0.2, stop_after=1))
        if rollback:
            assert notices == []
            assert env.client.get(path, headers=headers(env.tokens)).status_code == 404
            assert env.queue.work_flags() == (False, False)
            print("rollback: no queue row or notification")
        else:
            assert [notice.channel for notice in notices] == [CHANNEL]
            queued = env.client.get(path, headers=headers(env.tokens)).json()
            assert queued["state"] == "queued"
            replay, _ = post_recognition(env.client, env.tokens, body)
            assert replay.json()["request_id"] == queued["request_id"]
            assert list(observer.notifies(timeout=0.06)) == []
            print("commit: one notice after commit, no notice on replay")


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
    assert worker_module.POLL_INTERVAL_SECONDS == 0.5
    send = queue_module.notify
    dropped = Event()

    def lose_enqueue_notice(db, channel, payload=""):
        if channel == CHANNEL:
            dropped.set()
        else:
            send(db, channel, payload)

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
