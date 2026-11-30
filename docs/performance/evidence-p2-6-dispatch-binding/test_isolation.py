"""PostgreSQL-only dispatch regression. Run through run.sh with fresh clusters."""

from contextlib import contextmanager

import psycopg
import pytest
from sqlalchemy import create_engine, event, func, select
from sqlalchemy.orm import Session

from app import dispatch_gate
from app.auth import Fault
from app.db import AIControl, AIAttempt, AIRequest, AIReservation, AIResult
from app.gateway_provider import FakeProvider
from app.worker import Worker
from ops.dispatch_epoch import isolate, stage
from lab import Synthetic, database_url, dump, restore


@contextmanager
def statements(engine):
    captured = []

    def after(conn, _cursor, sql, _params, _context, _many):
        captured.append(" ".join(sql.split()))

    event.listen(engine, "after_cursor_execute", after)
    try:
        yield captured
    finally:
        event.remove(engine, "after_cursor_execute", after)


def identity_queries(sql):
    return sum("pg_catalog.pg_control_system()" in query for query in sql)


def connect(url):
    return psycopg.connect(
        host=url.query["host"],
        port=url.query["port"],
        dbname=url.database,
        user=url.username,
    )


def identity(url):
    with connect(url) as conn:
        return conn.execute(
            "SELECT c.system_identifier, d.oid FROM pg_catalog.pg_control_system() c "
            "JOIN pg_catalog.pg_database d ON d.datname = current_database()"
        ).fetchone()


def state(engine, request_id):
    with Session(engine) as db:
        row = db.get(AIRequest, request_id)
        return (
            row.state,
            row.delivery,
            row.fence,
            row.lease_owner,
            row.lease_until,
            db.get(AIReservation, request_id).state,
            db.scalar(
                select(func.count())
                .select_from(AIAttempt)
                .where(AIAttempt.request_id == request_id)
            ),
            db.get(AIResult, request_id) is not None,
        )


@pytest.fixture(scope="module")
def switched(tmp_path_factory):
    source = database_url("p26_source")
    same_cluster = database_url("p26_same")
    other_cluster = database_url("p26_source", "b")
    path = tmp_path_factory.mktemp("switch")
    app = Synthetic(source, path)
    try:
        rid = app.submit()
        archive = path / "switch.dump"
        dump(source, archive)
        for target in (same_cluster, other_cluster):
            restore(target, archive)
        source_id, same_id, other_id = map(
            identity, (source, same_cluster, other_cluster)
        )
        assert same_id[0] == source_id[0] and same_id[1] != source_id[1]
        assert other_id[0] != source_id[0] and other_id[1] == source_id[1]
        yield (
            app,
            rid,
            {
                "original": source,
                "same_cluster": same_cluster,
                "other_cluster": other_cluster,
            },
        )
    finally:
        app.close()


@pytest.mark.parametrize("destination", ["same_cluster", "other_cluster", "original"])
def test_first_validation_after_real_disconnect(switched, destination, monkeypatch):
    app, rid, urls = switched
    source, target = urls["original"], urls[destination]
    connected = []
    route = [source]

    def creator():
        conn = connect(route[0])
        connected.append((conn.info.backend_pid, route[0]))
        return conn

    queue = app.worker_queue(creator=creator, pool_size=1, max_overflow=0)
    engine = queue.engine
    target_engine = create_engine(target)
    old_clock = 10.0
    # Eliminate expiry as an explanation for the result. The identity SQL is real.
    monkeypatch.setattr(dispatch_gate, "monotonic", lambda: old_clock)
    try:
        before = state(target_engine, rid)
        with Session(engine) as db, statements(engine) as sql:
            with db.begin():
                queue.control(db, enabled=True, share=True)
                queue.control(db, enabled=True, share=True)
            assert identity_queries(sql) == 1

            sql.clear()
            with db.begin():
                queue.control(db, enabled=True, share=True)
            assert identity_queries(sql) == 1
            assert len(connected) == 1  # warm transactions reused the exact backend

            route[0] = target
            with connect(source) as admin:
                assert admin.execute(
                    "SELECT pg_terminate_backend(%s, 5000)", (connected[0][0],)
                ).fetchone() == (True,)

            sql.clear()
            if destination == "original":
                with db.begin():
                    queue.control(db, enabled=True, share=True)
            else:
                with pytest.raises(Fault, match="dispatch_isolated"), db.begin():
                    queue.control(db, enabled=True, share=True)
            assert len(connected) == 2 and connected[1][1] == target
            assert identity_queries(sql) == 1

        provider = FakeProvider()
        worker = Worker(queue, provider)
        with statements(engine) as sql:
            if destination == "original":
                assert queue.check_dispatch()
            else:
                with pytest.raises(Fault, match="dispatch_isolated"):
                    worker.run_one()
        assert identity_queries(sql) == 1
        assert all(query.startswith("SELECT") for query in sql)
        assert provider.calls == 0
        assert (
            state(target_engine, rid)
            == before
            == ("queued", "not_sent", 0, None, None, "held", 0, False)
        )
    finally:
        engine.dispose()
        target_engine.dispose()


def test_epoch_rotation_before_provider_send_requires_fresh_binding(tmp_path):
    app = Synthetic(database_url("p26_epoch"), tmp_path)
    queue = app.worker_queue()
    provider = FakeProvider()
    try:
        rid = app.submit()
        with statements(queue.engine) as sql:

            def rotate(stage_name):
                if stage_name == "dispatch_marked":
                    isolate(app.directory)
                    stage(app.directory)
                    sql.clear()

            with pytest.raises(Fault, match="dispatch_isolated"):
                Worker(queue, provider).run_one(rotate)
        assert identity_queries(sql) == 0  # epoch mismatch short-circuits both guards
        assert all(query.startswith("SELECT") for query in sql)
        assert provider.calls == 0
        blocked = state(queue.engine, rid)
        assert blocked[:2] == ("dispatching", "uncertain")
        assert blocked[5:] == ("held", 1, False)

        _, _, fence, owner, _, _, _, _ = blocked
        app.now[0] += 1
        for operation in (queue.heartbeat, queue.finish):
            with statements(queue.engine) as sql:
                with pytest.raises(Fault, match="dispatch_isolated"):
                    operation(rid, fence, owner)
            assert identity_queries(sql) == 0
            assert all(query.startswith("SELECT") for query in sql)
            assert state(queue.engine, rid) == blocked
    finally:
        queue.engine.dispose()
        app.close()


def test_in_place_restore_requires_epoch_rotation_quarantine_and_explicit_review(
    tmp_path,
):
    url = database_url("p26_restore")
    app = Synthetic(url, tmp_path)
    queue = app.worker_queue()
    fake = FakeProvider()
    worker = Worker(queue, fake)
    archive = tmp_path / "in-place.dump"

    class Interrupted(Exception):
        pass

    def interrupt(stage_name):
        if stage_name == "dispatch_marked":
            raise Interrupted

    try:
        attempted = app.submit()
        with pytest.raises(Interrupted):
            worker.run_one(interrupt)
        pending = app.submit()
        originals = {rid: state(queue.engine, rid) for rid in (pending, attempted)}
        assert originals[pending][0] == "queued"
        assert originals[attempted][0] == "dispatching"
        assert fake.calls == 0

        before_restore = identity(url)
        dump(url, archive)
        app.app.state.engine.dispose()
        queue.engine.dispose()
        restore(url, archive, clean=True)
        assert identity(url) == before_restore
        # An in-place restore with the original marker leaves both keys equal.
        assert queue.check_dispatch()
        old_quarantine = app.admin("quarantine-restored")
        assert old_quarantine.code != 0
        assert "dispatch_epoch_rotation_required" in old_quarantine.output

        isolate(app.directory)
        with pytest.raises(Fault, match="dispatch_isolated"):
            worker.run_one()
        stage(app.directory)
        with pytest.raises(Fault, match="dispatch_isolated"):
            worker.run_one()
        resume = app.admin("resume-reviewed", "--confirm-reviewed")
        assert resume.code != 0 and "dispatch_isolated" in resume.output
        assert fake.calls == 0
        assert {rid: state(queue.engine, rid) for rid in originals} == originals

        quarantine = app.admin("quarantine-restored")
        assert quarantine.code == 0 and "quarantined requests: 2" in quarantine.output
        for rid in originals:
            after = state(queue.engine, rid)
            assert after[:2] == ("delivery_uncertain", "uncertain")
            assert after[5] == "unknown" and not after[7]

        with statements(queue.engine) as sql:
            with pytest.raises(Fault, match="dispatch_isolated"):
                worker.run_one()
        assert identity_queries(sql) == 0
        assert all(query.startswith("SELECT") for query in sql)
        response = app.enqueue()
        assert (
            response.status_code == 503
            and response.json()["error"]["code"] == "dispatch_isolated"
        )
        with Session(queue.engine) as db:
            control = db.get(AIControl, "global")
            assert not control.dispatch_reviewed and not control.dispatch_enabled
            assert db.scalar(select(func.count()).select_from(AIRequest)) == 2

        unconfirmed = app.admin("resume-reviewed")
        assert (
            unconfirmed.code != 0
            and "explicit review confirmation required" in unconfirmed.output
        )
        with pytest.raises(Fault, match="dispatch_isolated"):
            worker.run_one()
        assert fake.calls == 0

        reviewed = app.admin("resume-reviewed", "--confirm-reviewed")
        assert reviewed.code == 0, reviewed.output
        assert not worker.run_one() and fake.calls == 0
        new = app.submit()
        assert worker.run_one() and fake.calls == 1
        assert app.status(new)["state"] == "succeeded"
        assert all(
            state(queue.engine, rid)[0] == "delivery_uncertain" for rid in originals
        )
    finally:
        queue.engine.dispose()
        app.close()
