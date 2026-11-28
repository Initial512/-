"""Offline coverage for periodic maintenance and the production Worker loop."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from sqlalchemy import event, func, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app import worker as worker_module
from app.db import AIAttempt, AIPayload, AIRequest, AIResult
from app.gateway_provider import FakeProvider
from app.worker import Worker, run_worker
from test_auth import login, register_ai
from test_queue import authenv, env, pg_only, reservation, status, submit  # noqa: F401
from test_real_ai_continuous import YUAN, control, grant, real, recipe, sends  # noqa: F401


class Ticks:
    def __init__(self, count, after_wait=None):
        self.count = count
        self.elapsed = 0
        self.after_wait = after_wait

    def is_set(self):
        return self.count == 0

    def clock(self):
        return self.elapsed

    def wait(self, seconds):
        self.count -= 1
        self.elapsed += seconds
        if self.after_wait:
            self.after_wait(self.elapsed)


def drive(worker, count, after_wait=None):
    ticks = Ticks(count, after_wait)
    run_worker(worker, ticks, monotonic=ticks.clock)


def test_idle_ticks_use_one_select_and_do_not_take_dispatch_lock(env):  # noqa: F811
    statements = []
    transactions = []

    def capture(conn, cursor, statement, params, context, executemany):
        statements.append(statement.upper())

    def begin(conn):
        transactions.append(None)

    def after_wait(elapsed):
        if elapsed == 0.5:
            statements.clear()  # Exclude startup maintenance.
            transactions.clear()

    event.listen(env.engine, "before_cursor_execute", capture)
    event.listen(env.engine, "begin", begin)
    fake = FakeProvider()
    try:
        drive(Worker(env.queue, fake), 5, after_wait)
    finally:
        event.remove(env.engine, "before_cursor_execute", capture)
        event.remove(env.engine, "begin", begin)
    assert len(statements) == len(transactions) == 4
    assert all(
        sql.startswith("SELECT") and "AI_CONTROL" not in sql for sql in statements
    )
    assert fake.calls == 0


def test_queued_lease_expiring_between_maintenance_cycles_is_recovered(env):  # noqa: F811
    rid = submit(env)
    held = env.queue.claim("crashed")
    assert held[0] == rid
    fake = FakeProvider()

    def expire_lease(elapsed):
        if elapsed == 0.5:
            env.now[0] += env.queue.cfg.lease_seconds

    drive(Worker(env.queue, fake, "restart"), 2, expire_lease)
    assert fake.calls == 1
    assert status(env, rid).json()["state"] == "succeeded"
    assert reservation(env, rid)[0] == "settled"
    with Session(env.engine) as db:
        assert db.get(AIRequest, rid).fence > held[1]


def test_bounded_recovery_keeps_pending_and_historical_rows_until_next_batch(env):  # noqa: F811
    expired = [submit(env) for _ in range(2)]
    fresh = submit(env)
    with Session(env.engine) as db, db.begin():
        for rid in expired:
            db.get(AIPayload, rid).expires_at = env.now[0]
    assert env.queue.recover_and_clean(limit=1)
    with Session(env.engine) as db:
        assert sorted(db.get(AIRequest, rid).state for rid in expired) == [
            "cancelled",
            "queued",
        ]
    drive(Worker(env.queue, FakeProvider()), 2)
    for rid in expired:
        assert status(env, rid).json()["state"] == "cancelled"
        assert reservation(env, rid)[0] == "released"
    assert status(env, fresh).json()["state"] == "succeeded"


def test_expired_payload_backlog_does_not_delay_fresh_claim(env, monkeypatch):  # noqa: F811
    monkeypatch.setattr(worker_module, "MAINTENANCE_BATCH_SIZE", 1)
    expired = [submit(env) for _ in range(2)]
    env.now[0] += 1
    fresh = submit(env)
    with Session(env.engine) as db, db.begin():
        for rid in expired:
            db.get(AIPayload, rid).expires_at = env.now[0]
    drive(Worker(env.queue, FakeProvider()), 1)
    assert status(env, fresh).json()["state"] == "succeeded"


def test_cleanup_statement_failure_does_not_skip_ready_claim(env):  # noqa: F811
    rid = submit(env)

    def fail_cleanup(conn, cursor, statement, params, context, executemany):
        if statement.startswith("DELETE FROM ai_results"):
            raise OperationalError("fixture", {}, RuntimeError("fixture"))

    event.listen(env.engine, "before_cursor_execute", fail_cleanup)
    try:
        drive(Worker(env.queue, FakeProvider()), 1)
    finally:
        event.remove(env.engine, "before_cursor_execute", fail_cleanup)
    assert status(env, rid).json()["state"] == "succeeded"


def test_expired_dispatch_trips_unknown_breaker_before_older_queued_leases(
    real,  # noqa: F811
    monkeypatch,
):
    monkeypatch.setattr(worker_module, "MAINTENANCE_BATCH_SIZE", 2)
    real.queue.cfg.real_ai_unknown_stop_threshold = 1
    grant(real, "global", 250 * YUAN)
    sends(real, "recipe", 100)
    grant(real, "user", 230 * YUAN, user_id=real.user)
    for _ in range(2):
        recipe(real)
        assert real.queue.claim("crashed-before-dispatch")
    real.now[0] += 1
    dead = recipe(real, login(real.auth, register_ai(real.auth)))
    rid, fence = real.queue.claim("crashed-after-dispatch")
    assert rid == dead
    assert real.queue.dispatch(rid, fence, "crashed-after-dispatch")
    fresh_token = login(real.auth, register_ai(real.auth))

    def expire_leases(elapsed):
        if elapsed == 0.5:
            recipe(real, fresh_token)
            real.now[0] += real.queue.cfg.lease_seconds

    fake = FakeProvider()
    drive(Worker(real.queue, fake), 2, expire_leases)
    assert fake.calls == 0
    assert reservation(real, dead)[0] == "unknown"
    assert control(real) == (False, "unknown_threshold")


def test_result_expires_for_reads_before_background_cleanup(env):  # noqa: F811
    rid = submit(env)
    assert Worker(env.queue, FakeProvider()).run_one()
    with Session(env.engine) as db, db.begin():
        db.get(AIRequest, rid).expires_at = env.now[0] + 1
        db.get(AIResult, rid).expires_at = env.now[0] + 1

    def check_expiry(elapsed):
        if elapsed == 0.5:
            env.now[0] += 1
            assert status(env, rid).status_code == 410
            with Session(env.engine) as db:
                assert db.get(AIResult, rid) is not None

    drive(Worker(env.queue, FakeProvider()), 61, check_expiry)
    with Session(env.engine) as db:
        assert db.get(AIResult, rid) is None
        assert db.get(AIRequest, rid).state == "succeeded"
    assert reservation(env, rid)[0] == "settled"


@pytest.mark.parametrize("fault", ["database", "binding"])
def test_probe_errors_and_stale_candidates_do_not_bypass_dispatch_checks(
    env,  # noqa: F811
    fault,
    monkeypatch,
):
    rid = submit(env)
    fake = FakeProvider()
    probe = env.queue.work_flags
    if fault == "database":

        def fail_once():
            monkeypatch.setattr(env.queue, "work_flags", probe)
            raise OperationalError("fixture", {}, RuntimeError("fixture"))

        monkeypatch.setattr(env.queue, "work_flags", fail_once)
    else:

        def invalidate_binding():
            flags = probe()
            Path(env.queue.cfg.dispatch_marker_file).unlink(missing_ok=True)
            return flags

        monkeypatch.setattr(env.queue, "work_flags", invalidate_binding)
    drive(Worker(env.queue, fake), 2)
    assert fake.calls == int(fault == "database")
    expected = "succeeded" if fault == "database" else "queued"
    assert status(env, rid).json()["state"] == expected


def test_pg_concurrent_polling_workers_send_one_mock_request(env):  # noqa: F811
    pg_only(env)
    rid = submit(env)
    workers = [Worker(env.queue, FakeProvider(), name) for name in ("one", "two")]
    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(lambda worker: drive(worker, 1), workers))
    assert sum(worker.provider.calls for worker in workers) == 1
    assert status(env, rid).json()["state"] == "succeeded"
    with Session(env.engine) as db:
        assert db.scalar(select(func.count()).select_from(AIAttempt)) == 1


def test_pg_lease_recovery_skips_locked_request_and_keeps_its_fence(env):  # noqa: F811
    pg_only(env)
    pending = {submit(env), submit(env)}
    locked, fence = env.queue.claim("old")
    unlocked, _ = env.queue.claim("old")
    assert {locked, unlocked} == pending
    assert env.queue.dispatch(locked, fence, "old")
    env.now[0] += env.queue.cfg.lease_seconds
    with Session(env.engine) as db, db.begin():
        row = db.scalar(
            select(AIRequest).where(AIRequest.id == locked).with_for_update()
        )
        with ThreadPoolExecutor(max_workers=1) as pool:
            assert pool.submit(env.queue.recover_leases, limit=100).result(
                timeout=5
            ) == (
                True,
                True,
            )
        assert row.fence == fence and row.lease_owner == "old"
        assert db.get(AIRequest, unlocked).lease_owner is None
    assert env.queue.recover_leases(limit=100) == (False, False)
    with Session(env.engine) as db:
        assert db.get(AIRequest, locked).fence == fence + 1
