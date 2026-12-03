"""Production readiness: per-probe checks, cached schema checks and recovery (P1-6)."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
import os
import threading
import time

from alembic.config import Config
from alembic.script import ScriptDirectory
import pytest
from sqlalchemy import create_engine, event, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.pool import QueuePool

from app.content_vault import ContentVault
from app.readiness import (
    CORE_SCHEMA,
    PRODUCTION_SCHEMA,
    REVISION,
    SCHEMA_TTL_SECONDS,
)
from test_auth import authenv  # noqa: F401

FULL = 1 + len(PRODUCTION_SCHEMA) + len(CORE_SCHEMA)
VERSION_SQL = "SELECT version_num FROM alembic_version"


def _current_alembic_head() -> str:
    head = ScriptDirectory.from_config(Config("alembic.ini")).get_current_head()
    assert head is not None
    return head


def _set_revisions(app, revisions):
    with app.state.engine.begin() as conn:
        conn.execute(text("DELETE FROM alembic_version"))
        for rev in revisions:
            conn.execute(
                text("INSERT INTO alembic_version (version_num) VALUES (:rev)"),
                {"rev": rev},
            )


@pytest.fixture
def prod_ready_env(authenv, tmp_path):  # noqa: F811
    client, _, _, app = authenv
    key = tmp_path / "health-content-key"
    key.write_bytes(bytes(range(32)))
    key.chmod(0o600)
    app.state.health_sync.vault = ContentVault(str(key))
    app.state.health_sync.cfg.environment = "production"
    head = _current_alembic_head()
    assert head == REVISION
    with app.state.engine.begin() as conn:
        conn.execute(
            text(
                "CREATE TABLE IF NOT EXISTS alembic_version "
                "(version_num VARCHAR(32) PRIMARY KEY)"
            )
        )
    _set_revisions(app, [head])
    now = [1000.0]
    app.state.readiness.clock = lambda: now[0]
    return client, app, now


@contextmanager
def captured(app):
    statements = []

    def capture(_conn, _cursor, statement, _parameters, _context, _executemany):
        statements.append(" ".join(statement.split()))

    event.listen(app.state.engine, "before_cursor_execute", capture)
    try:
        yield statements
    finally:
        event.remove(app.state.engine, "before_cursor_execute", capture)


def probe(client):
    response = client.get("/health/ready")
    if response.status_code == 200:
        assert response.json() == {"status": "ok"}
        return 200, None
    return response.status_code, response.json()["error"]["code"]


def test_ttl_cold_steady_and_expiry_sql_counts(prod_ready_env):
    client, app, now = prod_ready_env
    with captured(app) as sql:
        assert probe(client) == (200, None)
        cold = list(sql)
        sql.clear()
        for _ in range(5):
            assert probe(client) == (200, None)
        steady = list(sql)
        sql.clear()
        now[0] += SCHEMA_TTL_SECONDS - 0.001
        assert probe(client) == (200, None)
        before_expiry = list(sql)
        sql.clear()
        now[0] += 0.001
        assert probe(client) == (200, None)
        at_expiry = list(sql)

    assert len(cold) == FULL == 19 and cold[0] == VERSION_SQL
    assert steady == [VERSION_SQL] * 5
    assert before_expiry == [VERSION_SQL]
    assert at_expiry == cold


def test_live_and_contract_unchanged(prod_ready_env):
    client, _, _ = prod_ready_env
    for path in ("/health/live", "/health/ready"):
        response = client.get(path)
        assert response.status_code == 200
        assert response.json() == {"status": "ok"}
        assert response.headers["Cache-Control"] == "no-store"
        assert response.headers["X-Request-ID"]


@pytest.fixture
def gated_refresh(prod_ready_env, monkeypatch):
    """Hold the refresh leader inside its first schema check until released."""
    client, app, now = prod_ready_env
    readiness = app.state.readiness
    gate, entered = threading.Event(), threading.Event()
    joined, lock = [0], threading.Lock()
    fail = [False]
    original = readiness._join

    def counting_join(production):
        result = original(production)
        with lock:
            joined[0] += 1
        return result

    monkeypatch.setattr(readiness, "_join", counting_join)

    def hold(_conn, _cursor, statement, *_):
        if statement == PRODUCTION_SCHEMA[0] and not entered.is_set():
            entered.set()
            assert gate.wait(10)
            if fail[0]:
                raise OperationalError(statement, {}, Exception("schema check failed"))

    def wait_joined(count):
        deadline = time.monotonic() + 10
        while joined[0] < count:
            assert time.monotonic() < deadline
            time.sleep(0.005)

    event.listen(app.state.engine, "before_cursor_execute", hold)
    try:
        yield client, app, gate, entered, wait_joined, fail
    finally:
        gate.set()
        event.remove(app.state.engine, "before_cursor_execute", hold)


@pytest.mark.parametrize("leader_fails", [False, True])
def test_concurrent_refresh_is_merged(gated_refresh, leader_fails):
    client, app, gate, entered, wait_joined, fail = gated_refresh
    fail[0] = leader_fails
    probes = 6
    with captured(app) as sql, ThreadPoolExecutor(probes) as pool:
        futures = [pool.submit(probe, client) for _ in range(probes)]
        assert entered.wait(10)
        wait_joined(probes)
        gate.set()
        results = [f.result(10) for f in futures]

    assert sql.count(VERSION_SQL) == probes
    schema = [s for s in sql if s != VERSION_SQL]
    if leader_fails:
        # The leader fails before its first schema check is sent; followers do not retry.
        assert schema == []
        assert results == [(503, "server")] * probes
        with captured(app) as sql:
            assert probe(client) == (200, None)
        assert len(sql) == FULL
    else:
        assert sorted(schema) == sorted((*PRODUCTION_SCHEMA, *CORE_SCHEMA))
        assert results == [(200, None)] * probes


def test_database_outage_detected_immediately_and_recovers(prod_ready_env, monkeypatch):
    client, app, _ = prod_ready_env
    assert probe(client) == (200, None)

    def broken_connect(*args, **kwargs):
        raise OperationalError("SELECT 1", {}, Exception("simulated database disconnect"))

    with monkeypatch.context() as patch:
        patch.setattr(app.state.engine, "connect", broken_connect)
        assert client.get("/health/live").status_code == 200
        assert probe(client) == (503, "server")
        assert probe(client) == (503, "server")

    # Recovery is immediate and re-runs the full schema check.
    with captured(app) as sql:
        assert probe(client) == (200, None)
    assert len(sql) == FULL


def test_vault_missing_detected_immediately_and_recovers(prod_ready_env):
    client, app, _ = prod_ready_env
    assert probe(client) == (200, None)
    saved = app.state.health_sync.vault
    app.state.health_sync.vault = None
    with captured(app) as sql:
        assert probe(client) == (503, "sync_unavailable")
    assert sql == []
    app.state.health_sync.vault = saved
    with captured(app) as sql:
        assert probe(client) == (200, None)
    assert len(sql) == FULL


@pytest.mark.parametrize(
    "revisions", [["0019"], [], [REVISION, "0019"], ["0022"]], ids=str
)
def test_revision_mismatch_detected_immediately_and_recovers(prod_ready_env, revisions):
    client, app, _ = prod_ready_env
    assert probe(client) == (200, None)
    _set_revisions(app, revisions)
    with captured(app) as sql:
        assert probe(client) == (503, "schema_not_ready")
        assert probe(client) == (503, "schema_not_ready")
    assert sql == [VERSION_SQL, VERSION_SQL]
    _set_revisions(app, [REVISION])
    with captured(app) as sql:
        assert probe(client) == (200, None)
    assert len(sql) == FULL


SCHEMA_FAULTS = {
    # 0019 table kept by 0020 readiness.
    "table:photo_quotas": (
        "ALTER TABLE photo_quotas RENAME TO photo_quotas_hidden",
        "ALTER TABLE photo_quotas_hidden RENAME TO photo_quotas",
    ),
    "table:health_sync_heads": (
        "ALTER TABLE health_sync_heads RENAME TO health_sync_heads_hidden",
        "ALTER TABLE health_sync_heads_hidden RENAME TO health_sync_heads",
    ),
    # Column added by 0020.
    "column:meal_photo_backups.content_kid": (
        "ALTER TABLE meal_photo_backups RENAME COLUMN content_kid TO content_kid_hidden",
        "ALTER TABLE meal_photo_backups RENAME COLUMN content_kid_hidden TO content_kid",
    ),
    # Column added by 0021.
    "column:ai_payloads.image": (
        "ALTER TABLE ai_payloads RENAME COLUMN image TO image_hidden",
        "ALTER TABLE ai_payloads RENAME COLUMN image_hidden TO image",
    ),
    "column:health_sync_consents.photo_receipt": (
        "ALTER TABLE health_sync_consents RENAME COLUMN photo_receipt TO photo_receipt_hidden",
        "ALTER TABLE health_sync_consents RENAME COLUMN photo_receipt_hidden TO photo_receipt",
    ),
}


@pytest.mark.parametrize("fault", sorted(SCHEMA_FAULTS))
def test_schema_fault_detected_by_ttl_expiry_and_recovers(prod_ready_env, fault):
    client, app, now = prod_ready_env
    break_sql, restore_sql = SCHEMA_FAULTS[fault]
    assert probe(client) == (200, None)
    with app.state.engine.begin() as conn:
        conn.execute(text(break_sql))
    try:
        # Within the TTL the cached schema result is still used.
        now[0] += SCHEMA_TTL_SECONDS - 0.001
        assert probe(client) == (200, None)
        # At expiry the full check runs, fails, and is not cached.
        now[0] += 0.001
        assert probe(client) == (503, "server")
        with captured(app) as sql:
            assert probe(client) == (503, "server")
        assert sql[0] == VERSION_SQL and len(sql) > 1
    finally:
        with app.state.engine.begin() as conn:
            conn.execute(text(restore_sql))
    # Recovery is detected on the next probe, without waiting for a TTL.
    assert probe(client) == (200, None)
    with captured(app) as sql:
        assert probe(client) == (200, None)
    assert sql == [VERSION_SQL]


def test_schema_fault_on_cold_start_detected_immediately(prod_ready_env):
    client, app, _ = prod_ready_env
    break_sql, restore_sql = SCHEMA_FAULTS["column:meal_photo_backups.content_kid"]
    with app.state.engine.begin() as conn:
        conn.execute(text(break_sql))
    try:
        assert probe(client) == (503, "server")
    finally:
        with app.state.engine.begin() as conn:
            conn.execute(text(restore_sql))
    assert probe(client) == (200, None)


def test_connection_outage_wins_over_missing_vault(prod_ready_env, monkeypatch):
    client, app, _ = prod_ready_env
    app.state.health_sync.vault = None

    def broken_connect(*args, **kwargs):
        raise OperationalError("SELECT 1", {}, Exception("simulated database disconnect"))

    with monkeypatch.context() as patch:
        patch.setattr(app.state.engine, "connect", broken_connect)
        assert probe(client) == (503, "server")
    assert probe(client) == (503, "sync_unavailable")


@pytest.fixture
def held_after_schema(prod_ready_env, monkeypatch):
    """Hold the refresh leader after its last schema SQL, before its connection exits."""
    client, app, now = prod_ready_env
    readiness = app.state.readiness
    gate, held = threading.Event(), threading.Event()
    joined, lock, pids = [0], threading.Lock(), []
    original = readiness._join

    def counting_join(production):
        result = original(production)
        with lock:
            joined[0] += 1
        return result

    monkeypatch.setattr(readiness, "_join", counting_join)

    def hold(_conn, cursor, statement, *_):
        if statement == CORE_SCHEMA[-1] and not held.is_set():
            pid = getattr(getattr(cursor.connection, "info", None), "backend_pid", None)
            pids.append(pid)
            held.set()
            assert gate.wait(20)

    def wait_joined(count):
        deadline = time.monotonic() + 10
        while joined[0] < count:
            assert time.monotonic() < deadline
            time.sleep(0.005)

    event.listen(app.state.engine, "after_cursor_execute", hold)
    try:
        yield client, app, gate, held, wait_joined, pids
    finally:
        gate.set()
        event.remove(app.state.engine, "after_cursor_execute", hold)


def test_refresh_connection_exit_failure_fails_leader_and_waiters(held_after_schema):
    client, app, gate, held, wait_joined, pids = held_after_schema
    if app.state.engine.dialect.name != "postgresql":
        pytest.skip("requires isolated PostgreSQL")
    admin = create_engine(os.environ["QINGSHI_AUTH_TEST_DATABASE"])
    probes = 6
    try:
        with captured(app) as sql, ThreadPoolExecutor(probes) as pool:
            leader = pool.submit(probe, client)
            assert held.wait(10)
            waiters = [pool.submit(probe, client) for _ in range(probes - 1)]
            wait_joined(probes)
            # The last schema SQL has finished; kill the leader's backend before exit.
            with admin.connect() as db:
                assert db.execute(
                    text("SELECT pg_terminate_backend(:pid)"), {"pid": pids[0]}
                ).scalar()
                deadline = time.monotonic() + 10
                while db.execute(
                    text("SELECT count(*) FROM pg_stat_activity WHERE pid = :pid"),
                    {"pid": pids[0]},
                ).scalar():
                    assert time.monotonic() < deadline
                    time.sleep(0.01)
            gate.set()
            results = [leader.result(20), *(f.result(20) for f in waiters)]
    finally:
        admin.dispose()

    assert results == [(503, "server")] * probes
    # Waiters did not retry: one version check each and only the leader's schema set.
    assert sql.count(VERSION_SQL) == probes
    assert sorted(s for s in sql if s != VERSION_SQL) == sorted(
        (*PRODUCTION_SCHEMA, *CORE_SCHEMA)
    )
    with captured(app) as sql:
        assert probe(client) == (200, None)
    assert len(sql) == FULL


@pytest.mark.parametrize("column_missing", [False, True])
def test_refresh_started_before_failure_does_not_publish(held_after_schema, column_missing):
    client, app, gate, held, wait_joined, _ = held_after_schema
    with ThreadPoolExecutor(1) as pool:
        stale = pool.submit(probe, client)
        assert held.wait(10)
        wait_joined(1)
        # A later probe fails and clears the cache while the refresh is in flight.
        _set_revisions(app, ["0019"])
        assert probe(client) == (503, "schema_not_ready")
        _set_revisions(app, [REVISION])
        gate.set()
        # The stale refresh still answers its own request, but must not be cached.
        assert stale.result(20) == (200, None)

    break_sql, restore_sql = SCHEMA_FAULTS["column:meal_photo_backups.content_kid"]
    if column_missing:
        with app.state.engine.begin() as conn:
            conn.execute(text(break_sql))
    try:
        with captured(app) as sql:
            result = probe(client)
    finally:
        if column_missing:
            with app.state.engine.begin() as conn:
                conn.execute(text(restore_sql))
    if column_missing:
        assert result == (503, "server")
    else:
        assert result == (200, None)
        assert len(sql) == FULL == 19


def test_recovery_refresh_waits_for_stale_refresh(prod_ready_env, monkeypatch):
    """Only one round of schema checks runs at a time, even across a failure."""
    client, app, _ = prod_ready_env
    readiness = app.state.readiness
    joined, lock = [0], threading.Lock()
    original = readiness._join

    def counting_join(production):
        result = original(production)
        with lock:
            joined[0] += 1
        return result

    monkeypatch.setattr(readiness, "_join", counting_join)

    def wait_joined(count):
        deadline = time.monotonic() + 10
        while joined[0] < count:
            assert time.monotonic() < deadline
            time.sleep(0.005)

    # Hit 1 is the stale refresh, hit 2 the recovery refresh; both pause after
    # their first schema SQL.
    gates = [threading.Event(), threading.Event()]
    entered = [threading.Event(), threading.Event()]
    hits = [0]

    def hold(_conn, _cursor, statement, *_):
        if statement != PRODUCTION_SCHEMA[0]:
            return
        with lock:
            hit = hits[0]
            hits[0] += 1
        if hit < len(gates):
            entered[hit].set()
            assert gates[hit].wait(20)

    schema_order = (*PRODUCTION_SCHEMA, *CORE_SCHEMA)
    recovery = 5
    event.listen(app.state.engine, "after_cursor_execute", hold)
    try:
        with captured(app) as sql, ThreadPoolExecutor(recovery + 2) as pool:
            stale = pool.submit(probe, client)
            assert entered[0].wait(10)
            wait_joined(1)
            _set_revisions(app, ["0019"])
            assert probe(client) == (503, "schema_not_ready")
            _set_revisions(app, [REVISION])
            probes = [pool.submit(probe, client) for _ in range(recovery)]
            wait_joined(1 + recovery)
            time.sleep(0.2)
            # The recovery refresh has not started a second round in parallel.
            assert [s for s in sql if s in schema_order] == [PRODUCTION_SCHEMA[0]]
            assert not entered[1].is_set()
            assert not any(f.done() for f in probes)

            gates[0].set()
            assert stale.result(20) == (200, None)
            assert entered[1].wait(10)
            # The stale refresh finished but left no cache: a new probe waits
            # for the recovery refresh instead of answering from cache.
            late = pool.submit(probe, client)
            wait_joined(2 + recovery)
            time.sleep(0.2)
            assert not late.done()
            gates[1].set()
            results = [f.result(20) for f in (*probes, late)]
    finally:
        for gate in gates:
            gate.set()
        event.remove(app.state.engine, "after_cursor_execute", hold)

    assert results == [(200, None)] * (recovery + 1)
    # Every probe checked the revision on its own: stale, failed, recovery, late.
    assert sql.count(VERSION_SQL) == 1 + 1 + recovery + 1
    schema = [s for s in sql if s in schema_order]
    # Two rounds, strictly one after the other: stale (17) then recovery (17).
    assert schema == [*schema_order, *schema_order]
    with captured(app) as sql:
        assert probe(client) == (200, None)
    assert sql == [VERSION_SQL]


def test_recovery_wait_leaves_pool_slot_for_requests(prod_ready_env, monkeypatch):
    """Default pool (10 + 10): all but two slots busy, the stale refresh holds
    the next one.

    While recovery probes wait for the stale refresh, the last slot must stay
    free, so an invalid login still gets 401 auth instead of a 30 s pool
    timeout and 503 server.
    """
    client, app, _ = prod_ready_env
    engine = app.state.engine
    if engine.dialect.name != "postgresql":
        pytest.skip("requires isolated PostgreSQL")
    pool = engine.pool
    assert isinstance(pool, QueuePool)
    assert (pool.size(), pool._max_overflow, pool.timeout()) == (10, 10, 30)
    capacity = pool.size() + pool._max_overflow
    readiness = app.state.readiness
    joined, lock = [0], threading.Lock()
    original = readiness._join

    def counting_join(production):
        result = original(production)
        with lock:
            joined[0] += 1
        return result

    monkeypatch.setattr(readiness, "_join", counting_join)

    def wait_joined(count):
        deadline = time.monotonic() + 10
        while joined[0] < count:
            assert time.monotonic() < deadline
            time.sleep(0.005)

    gate, entered, hits = threading.Event(), threading.Event(), [0]

    def hold(_conn, _cursor, statement, *_):
        if statement != PRODUCTION_SCHEMA[0]:
            return
        with lock:
            first = hits[0] == 0
            hits[0] += 1
        if first:
            entered.set()
            assert gate.wait(60)

    schema_order = (*PRODUCTION_SCHEMA, *CORE_SCHEMA)
    recovery = 3
    others = [engine.connect() for _ in range(capacity - 2)]
    event.listen(engine, "after_cursor_execute", hold)
    try:
        with captured(app) as sql, ThreadPoolExecutor(recovery + 1) as workers:
            stale = workers.submit(probe, client)
            assert entered.wait(10)
            wait_joined(1)
            assert pool.checkedout() == capacity - 1
            _set_revisions(app, ["0019"])
            assert probe(client) == (503, "schema_not_ready")
            _set_revisions(app, [REVISION])
            probes = [workers.submit(probe, client) for _ in range(recovery)]
            deadline = time.monotonic() + 10
            while joined[0] < 1 + recovery and time.monotonic() < deadline:
                time.sleep(0.005)
            time.sleep(0.2)
            recovery_joined, slots_in_use = joined[0] - 1, pool.checkedout()

            started = time.monotonic()
            login = client.post(
                "/v1/auth/login",
                json={
                    "email": "nobody@example.com",
                    "password": "synthetic-wrong-password",
                    "device_id": "readiness-pool-test",
                },
            )
            elapsed = time.monotonic() - started
            outcome = (login.status_code, login.json()["error"]["code"], round(elapsed, 1))
            observed = {
                "login": outcome,
                "slots_in_use": slots_in_use,
                "recovery_joined": recovery_joined,
            }
            print("default-pool observation:", observed)
            assert outcome[:2] == (401, "auth") and elapsed < 10, observed
            assert (slots_in_use, recovery_joined) == (capacity - 1, recovery), observed
            assert not stale.done() and not any(f.done() for f in probes)
            # Recovery has not started a parallel schema round.
            assert [s for s in sql if s in schema_order] == [PRODUCTION_SCHEMA[0]]

            gate.set()
            assert stale.result(30) == (200, None)
            results = [f.result(30) for f in probes]
    finally:
        gate.set()
        event.remove(engine, "after_cursor_execute", hold)
        for conn in others:
            conn.close()

    assert results == [(200, None)] * recovery
    assert sql.count(VERSION_SQL) == 1 + 1 + recovery
    assert [s for s in sql if s in schema_order] == [*schema_order, *schema_order]
    with captured(app) as sql:
        assert probe(client) == (200, None)
    assert sql == [VERSION_SQL]


def test_failed_recovery_return_keeps_waiting_for_stale_refresh(prod_ready_env, monkeypatch):
    """A recovery leader that fails while returning its connection must not
    drop the wait on the stale refresh for the probes that follow it."""
    client, app, _ = prod_ready_env
    engine = app.state.engine
    pool = engine.pool
    readiness = app.state.readiness
    joined, lock = [0], threading.Lock()
    local = threading.local()
    armed = [False]
    original = readiness._join

    def join(production):
        result = original(production)
        with lock:
            joined[0] += 1
            fail_return = armed[0] and result[1]
            if fail_return:
                armed[0] = False
        if fail_return:
            # Version check done; the connection now breaks before it is returned.
            local.dbapi.close()
        return result

    monkeypatch.setattr(readiness, "_join", join)

    def wait_joined(count):
        deadline = time.monotonic() + 10
        while joined[0] < count:
            assert time.monotonic() < deadline
            time.sleep(0.005)

    schema_order = (*PRODUCTION_SCHEMA, *CORE_SCHEMA)
    stale_gate, stale_held = threading.Event(), threading.Event()
    exit_gate, exit_held = threading.Event(), threading.Event()
    counts = {PRODUCTION_SCHEMA[0]: 0, CORE_SCHEMA[-1]: 0}

    def hold(_conn, cursor, statement, *_):
        local.dbapi = cursor.connection
        if statement not in counts:
            return
        with lock:
            counts[statement] += 1
            seen = counts[statement]
        if statement == PRODUCTION_SCHEMA[0] and seen == 1:
            stale_held.set()
            assert stale_gate.wait(20)
        if statement == CORE_SCHEMA[-1] and seen == 2:
            # Recovery round finished its SQL; its connection has not exited yet.
            exit_held.set()
            assert exit_gate.wait(20)

    followers = 3
    event.listen(engine, "after_cursor_execute", hold)
    try:
        with captured(app) as sql, ThreadPoolExecutor(followers + 2) as workers:
            stale = workers.submit(probe, client)
            assert stale_held.wait(10)
            wait_joined(1)
            _set_revisions(app, ["0019"])
            assert probe(client) == (503, "schema_not_ready")
            _set_revisions(app, [REVISION])

            armed[0] = True
            failed = workers.submit(probe, client)
            assert failed.result(10) == (503, "server")
            assert not stale.done()

            later = [workers.submit(probe, client) for _ in range(followers)]
            wait_joined(2 + followers)
            time.sleep(0.2)
            # Until the stale round ends: no new schema SQL, no extra connection.
            assert [s for s in sql if s in schema_order] == [PRODUCTION_SCHEMA[0]]
            assert pool.checkedout() == 1
            assert not any(f.done() for f in later)

            stale_gate.set()
            # The stale refresh answers its own probe but must not be cached.
            assert stale.result(20) == (200, None)
            assert exit_held.wait(10)
            late = workers.submit(probe, client)
            wait_joined(3 + followers)
            time.sleep(0.2)
            # Nothing is published before the recovery connection exits.
            assert not late.done() and not any(f.done() for f in later)
            exit_gate.set()
            results = [f.result(20) for f in (*later, late)]
    finally:
        stale_gate.set()
        exit_gate.set()
        event.remove(engine, "after_cursor_execute", hold)

    assert results == [(200, None)] * (followers + 1)
    # stale, failed version probe, failed return, followers, late: one each.
    assert sql.count(VERSION_SQL) == 1 + 1 + 1 + followers + 1
    assert [s for s in sql if s in schema_order] == [*schema_order, *schema_order]
    assert pool.checkedout() == 0
    with captured(app) as sql:
        assert probe(client) == (200, None)
    assert sql == [VERSION_SQL]


@pytest.mark.parametrize("reinvalidate", [False, True], ids=["plain", "reinvalidated"])
def test_probes_joining_during_failed_cleanup_wait_for_earliest_refresh(
    prod_ready_env, monkeypatch, reinvalidate
):
    """Later probes that register while a failed middle round is still being
    cleaned up must still wait for the earliest running schema round."""
    client, app, _ = prod_ready_env
    engine = app.state.engine
    pool = engine.pool
    readiness = app.state.readiness
    joined, lock = [0], threading.Lock()
    local = threading.local()
    armed = [False]
    original_join, original_finish = readiness._join, readiness._finish
    schema_order = (*PRODUCTION_SCHEMA, *CORE_SCHEMA)
    followers = 3
    workers = ThreadPoolExecutor(followers + 4)
    later, side = [], {}

    def wait_joined(count):
        deadline = time.monotonic() + 10
        while joined[0] < count:
            assert time.monotonic() < deadline
            time.sleep(0.005)

    def join(production):
        result = original_join(production)
        with lock:
            joined[0] += 1
            middle = armed[0] and result[1]
            if middle:
                armed[0] = False
        if middle:
            if reinvalidate:
                # Another probe invalidates again before the middle round exits.
                def invalidate():
                    _set_revisions(app, ["0019"])
                    side["reinvalidated"] = probe(client)
                    _set_revisions(app, [REVISION])

                workers.submit(invalidate).result(10)
            # The middle round's connection breaks before it is returned.
            local.dbapi.close()
        return result

    def finish(refresh, production, ok):
        if not ok and "cleanup" not in side:
            # Failed middle round: register later probes before its cleanup ends.
            side["cleanup"] = True
            before = joined[0]
            later.extend(workers.submit(probe, client) for _ in range(followers))
            wait_joined(before + followers)
            time.sleep(0.2)
        return original_finish(refresh, production, ok)

    monkeypatch.setattr(readiness, "_join", join)
    monkeypatch.setattr(readiness, "_finish", finish)

    stale_gate, stale_held = threading.Event(), threading.Event()
    exit_gate, exit_held = threading.Event(), threading.Event()
    counts = {PRODUCTION_SCHEMA[0]: 0, CORE_SCHEMA[-1]: 0}

    def hold(_conn, cursor, statement, *_):
        local.dbapi = cursor.connection
        if statement not in counts:
            return
        with lock:
            counts[statement] += 1
            seen = counts[statement]
        if statement == PRODUCTION_SCHEMA[0] and seen == 1:
            stale_held.set()
            assert stale_gate.wait(20)
        if statement == CORE_SCHEMA[-1] and seen == 2:
            exit_held.set()
            assert exit_gate.wait(20)

    event.listen(engine, "after_cursor_execute", hold)
    try:
        with captured(app) as sql:
            stale = workers.submit(probe, client)
            assert stale_held.wait(10)
            wait_joined(1)
            _set_revisions(app, ["0019"])
            assert probe(client) == (503, "schema_not_ready")
            _set_revisions(app, [REVISION])

            armed[0] = True
            middle = workers.submit(probe, client)
            assert middle.result(15) == (503, "server")
            assert len(later) == followers
            if reinvalidate:
                assert side["reinvalidated"] == (503, "schema_not_ready")
            assert not stale.done()

            time.sleep(0.2)
            # Until the earliest round ends: no schema SQL, no extra connection.
            assert [s for s in sql if s in schema_order] == [PRODUCTION_SCHEMA[0]]
            assert pool.checkedout() == 1
            assert not any(f.done() for f in later)

            stale_gate.set()
            assert stale.result(20) == (200, None)
            assert exit_held.wait(10)
            late_before = joined[0]
            late = workers.submit(probe, client)
            wait_joined(late_before + 1)
            time.sleep(0.2)
            # Stale result not cached; nothing published before the new round exits.
            assert not late.done() and not any(f.done() for f in later)
            exit_gate.set()
            results = [f.result(20) for f in (*later, late)]
    finally:
        stale_gate.set()
        exit_gate.set()
        event.remove(engine, "after_cursor_execute", hold)
        workers.shutdown(wait=True)

    assert results == [(200, None)] * (followers + 1)
    # stale, failed version, middle, [re-invalidation], followers, late: one each.
    assert sql.count(VERSION_SQL) == 1 + 1 + 1 + int(reinvalidate) + followers + 1
    assert [s for s in sql if s in schema_order] == [*schema_order, *schema_order]
    assert pool.checkedout() == 0
    with captured(app) as sql:
        assert probe(client) == (200, None)
    assert sql == [VERSION_SQL]


@pytest.mark.parametrize("return_delay", [0, 0.35], ids=["immediate", "delayed-checkin"])
def test_two_failed_middle_rounds_keep_waiting_for_stale_refresh(
    prod_ready_env, monkeypatch, return_delay
):
    """A second failed round whose direct predecessor already ended must still
    leave later probes waiting for the stale round further down the chain."""
    client, app, _ = prod_ready_env
    engine = app.state.engine
    pool = engine.pool
    readiness = app.state.readiness
    joined, lock = [0], threading.Lock()
    local = threading.local()
    failing = [0]  # number of upcoming leaders whose connection breaks
    first_done = threading.Event()
    late_joined, late_waiting = threading.Event(), threading.Event()
    late_pending = [False]
    original_join, original_finish = readiness._join, readiness._finish
    original_return = pool._return_conn
    returned = threading.Condition()
    return_count = [0]
    delay_checkins = [False]
    schema_order = (*PRODUCTION_SCHEMA, *CORE_SCHEMA)
    followers = 3
    workers = ThreadPoolExecutor(followers + 4)
    side = {}

    def return_connection(record):
        original_return(record)
        with returned:
            return_count[0] += 1
            returned.notify_all()

    monkeypatch.setattr(pool, "_return_conn", return_connection)

    def wait_joined(count):
        deadline = time.monotonic() + 10
        while joined[0] < count:
            assert time.monotonic() < deadline
            time.sleep(0.005)

    def wait_returned(count):
        with returned:
            assert returned.wait_for(lambda: return_count[0] >= count, timeout=10)

    def delay_checkin(*_):
        if delay_checkins[0]:
            time.sleep(return_delay)

    def join(production):
        result = original_join(production)
        if late_pending[0]:
            late_pending[0] = False
            local.late_probe = True
            side["late_join"] = result
            late_joined.set()
        with lock:
            joined[0] += 1
            nth = None
            if failing[0] and result[1]:
                nth = 3 - failing[0]  # 1 for the first, 2 for the second
                failing[0] -= 1
        if nth is not None:
            local.dbapi.close()  # breaks when the connection is returned
            if nth == 2:
                # Fail only after the first failed round has fully ended.
                assert first_done.wait(10)
        return result

    def finish(refresh, production, ok):
        if not ok and "second" not in side:
            # First failed round: the second recovery probe registers before
            # this round's cleanup ends.
            before = joined[0]
            side["second"] = workers.submit(probe, client)
            wait_joined(before + 1)
            time.sleep(0.1)
            try:
                return original_finish(refresh, production, ok)
            finally:
                first_done.set()
        return original_finish(refresh, production, ok)

    monkeypatch.setattr(readiness, "_join", join)
    monkeypatch.setattr(readiness, "_finish", finish)

    stale_gate, stale_held = threading.Event(), threading.Event()
    exit_gate, exit_held = threading.Event(), threading.Event()
    counts = {PRODUCTION_SCHEMA[0]: 0, CORE_SCHEMA[-1]: 0}

    def hold(_conn, cursor, statement, *_):
        local.dbapi = cursor.connection
        if statement not in counts:
            return
        with lock:
            counts[statement] += 1
            seen = counts[statement]
        if statement == PRODUCTION_SCHEMA[0] and seen == 1:
            stale_held.set()
            assert stale_gate.wait(20)
        if statement == CORE_SCHEMA[-1] and seen == 2:
            exit_held.set()
            assert exit_gate.wait(20)

    event.listen(engine, "after_cursor_execute", hold)
    event.listen(engine, "checkin", delay_checkin)
    try:
        with captured(app) as sql:
            stale = workers.submit(probe, client)
            assert stale_held.wait(10)
            wait_joined(1)
            _set_revisions(app, ["0019"])
            assert probe(client) == (503, "schema_not_ready")
            _set_revisions(app, [REVISION])

            failing[0] = 2
            first = workers.submit(probe, client)
            assert first.result(15) == (503, "server")
            assert side["second"].result(15) == (503, "server")
            # Both failed rounds answered while the stale round is still paused.
            assert not stale.done()

            with returned:
                before_return = return_count[0]
            before = joined[0]
            delay_checkins[0] = True
            later = [workers.submit(probe, client) for _ in range(followers)]
            wait_joined(before + followers)
            wait_returned(before_return + followers)
            delay_checkins[0] = False
            # Until the stale round ends: no schema SQL, no extra connection.
            assert [s for s in sql if s in schema_order] == [PRODUCTION_SCHEMA[0]]
            assert pool.checkedout() == 1
            assert not any(f.done() for f in later)

            stale_gate.set()
            assert stale.result(20) == (200, None)
            assert exit_held.wait(10)
            with readiness.lock:
                recovery_refresh = readiness.refreshing[True]
            original_recovery_wait = recovery_refresh.done.wait

            def wait_for_recovery(timeout=None):
                if getattr(local, "late_probe", False):
                    late_waiting.set()
                return original_recovery_wait(timeout)

            monkeypatch.setattr(recovery_refresh.done, "wait", wait_for_recovery)
            with returned:
                before_return = return_count[0]
            late_pending[0] = True
            late = workers.submit(probe, client)
            assert late_joined.wait(10)
            assert side["late_join"] == (recovery_refresh, False)
            wait_returned(before_return + 1)
            assert late_waiting.wait(10), "late probe did not enter recovery done.wait"
            # Stale result not cached; nothing published before the new round exits.
            assert not late.done() and not any(f.done() for f in later)
            exit_gate.set()
            results = [f.result(20) for f in (*later, late)]
    finally:
        stale_gate.set()
        exit_gate.set()
        first_done.set()
        event.remove(engine, "after_cursor_execute", hold)
        event.remove(engine, "checkin", delay_checkin)
        workers.shutdown(wait=True)

    assert results == [(200, None)] * (followers + 1)
    # stale, failed version, two failed rounds, followers, late: one each.
    assert sql.count(VERSION_SQL) == 1 + 1 + 2 + followers + 1
    assert [s for s in sql if s in schema_order] == [*schema_order, *schema_order]
    assert pool.checkedout() == 0
    with captured(app) as sql:
        assert probe(client) == (200, None)
    assert sql == [VERSION_SQL]
