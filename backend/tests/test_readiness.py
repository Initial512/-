"""Production readiness: per-probe checks, cached schema checks and recovery (P1-6)."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
import threading
import time

from alembic.config import Config
from alembic.script import ScriptDirectory
import pytest
from sqlalchemy import event, text
from sqlalchemy.exc import OperationalError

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

    assert len(cold) == FULL == 18 and cold[0] == VERSION_SQL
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
    "revisions", [["0019"], [], [REVISION, "0019"], ["0021"]], ids=str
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
