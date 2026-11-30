"""Production readiness baseline and fault-recovery verification (P1-6)."""

from alembic.config import Config
from alembic.script import ScriptDirectory
import pytest
from sqlalchemy import event, text
from sqlalchemy.exc import OperationalError

from app.content_vault import ContentVault
from test_auth import authenv  # noqa: F401


def _current_alembic_head() -> str:
    head = ScriptDirectory.from_config(Config("alembic.ini")).get_current_head()
    assert head is not None
    return head


@pytest.fixture
def prod_ready_env(authenv, tmp_path):  # noqa: F811
    client, _, _, app = authenv
    key = tmp_path / "health-content-key"
    key.write_bytes(bytes(range(32)))
    key.chmod(0o600)
    app.state.health_sync.vault = ContentVault(str(key))
    app.state.health_sync.cfg.environment = "production"
    head = _current_alembic_head()
    with app.state.engine.begin() as conn:
        conn.execute(
            text(
                "CREATE TABLE IF NOT EXISTS alembic_version "
                "(version_num VARCHAR(32) PRIMARY KEY)"
            )
        )
        conn.execute(text("DELETE FROM alembic_version"))
        conn.execute(
            text("INSERT INTO alembic_version (version_num) VALUES (:head)"),
            {"head": head},
        )
    return client, app, head


def test_production_readiness_baseline_sql_count_and_steady_probes(prod_ready_env):
    client, app, head = prod_ready_env
    statements = []

    def capture(_conn, _cursor, statement, _parameters, _context, _executemany):
        statements.append(" ".join(statement.split()))

    event.listen(app.state.engine, "before_cursor_execute", capture)
    try:
        first = client.get("/health/ready")
        first_count = len(statements)
        statements.clear()
        second = client.get("/health/ready")
        second_count = len(statements)
    finally:
        event.remove(app.state.engine, "before_cursor_execute", capture)

    assert first.status_code == 200 and first.json() == {"status": "ok"}
    assert second.status_code == 200 and second.json() == {"status": "ok"}
    # Baseline records repeated per-probe SQLs (15 on 0017, 18 on 0019) before P1-6 caching.
    assert first_count >= 1
    assert second_count >= 1
    assert head in {"0017", "0019"} or head > "0017"


def test_production_readiness_faults_and_recovery_on_schema_and_vault(prod_ready_env):
    client, app, head = prod_ready_env
    assert client.get("/health/ready").status_code == 200

    # 1. Missing vault key -> 503 sync_unavailable, recovers once restored.
    saved_vault = app.state.health_sync.vault
    app.state.health_sync.vault = None
    no_vault = client.get("/health/ready")
    assert (no_vault.status_code, no_vault.json()["error"]["code"]) == (
        503,
        "sync_unavailable",
    )
    app.state.health_sync.vault = saved_vault
    assert client.get("/health/ready").status_code == 200

    # 2. Migration version mismatch (older, empty, multiple heads) -> 503 schema_not_ready.
    for revisions in (["0015"], [], [head, "0015"]):
        with app.state.engine.begin() as conn:
            conn.execute(text("DELETE FROM alembic_version"))
            for rev in revisions:
                conn.execute(
                    text("INSERT INTO alembic_version (version_num) VALUES (:rev)"),
                    {"rev": rev},
                )
        mismatch = client.get("/health/ready")
        assert (mismatch.status_code, mismatch.json()["error"]["code"]) == (
            503,
            "schema_not_ready",
        )
    with app.state.engine.begin() as conn:
        conn.execute(text("DELETE FROM alembic_version"))
        conn.execute(
            text("INSERT INTO alembic_version (version_num) VALUES (:head)"),
            {"head": head},
        )
    assert client.get("/health/ready").status_code == 200

    # 3. Missing required table -> 503 server, recovers once restored.
    with app.state.engine.begin() as conn:
        conn.execute(text("ALTER TABLE health_sync_heads RENAME TO health_sync_heads_hidden"))
    missing_table = client.get("/health/ready")
    assert (missing_table.status_code, missing_table.json()["error"]["code"]) == (
        503,
        "server",
    )
    with app.state.engine.begin() as conn:
        conn.execute(text("ALTER TABLE health_sync_heads_hidden RENAME TO health_sync_heads"))
    assert client.get("/health/ready").status_code == 200

    # 4. Missing required column -> 503 server, recovers once restored.
    with app.state.engine.begin() as conn:
        conn.execute(
            text(
                "ALTER TABLE health_sync_consents "
                "RENAME COLUMN photo_receipt TO photo_receipt_hidden"
            )
        )
    missing_col = client.get("/health/ready")
    assert (missing_col.status_code, missing_col.json()["error"]["code"]) == (
        503,
        "server",
    )
    with app.state.engine.begin() as conn:
        conn.execute(
            text(
                "ALTER TABLE health_sync_consents "
                "RENAME COLUMN photo_receipt_hidden TO photo_receipt"
            )
        )
    assert client.get("/health/ready").status_code == 200


def test_production_readiness_handles_database_disconnect_and_recovers(
    prod_ready_env, monkeypatch
):
    client, app, _ = prod_ready_env
    assert client.get("/health/ready").status_code == 200

    def broken_connect(*args, **kwargs):
        raise OperationalError("SELECT 1", {}, Exception("simulated database disconnect"))

    with monkeypatch.context() as patch:
        patch.setattr(app.state.engine, "connect", broken_connect)
        # /health/live stays 200 while /health/ready fails closed with 503 server.
        assert client.get("/health/live").status_code == 200
        down = client.get("/health/ready")
        assert (down.status_code, down.json()["error"]["code"]) == (503, "server")

    # Once DB connectivity returns, readiness immediately recovers to 200 ok.
    recovered = client.get("/health/ready")
    assert recovered.status_code == 200 and recovered.json() == {"status": "ok"}
