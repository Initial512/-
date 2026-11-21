from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect


def test_migration(tmp_path, monkeypatch):
    monkeypatch.setenv("AUTH_MODE", "legacy_mock")
    monkeypatch.setenv("ENVIRONMENT", "test")
    url = f"sqlite:///{tmp_path}/migration.sqlite"
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("MOCK_ACCESS_TOKEN", "synthetic-migration-token-only")
    cfg = Config("alembic.ini")
    command.upgrade(cfg, "head")
    command.upgrade(cfg, "head")
    engine = create_engine(url)
    inspector = inspect(engine)
    assert "ai_requests" in inspector.get_table_names()
    assert any(
        c["column_names"] == ["owner", "operation_id"]
        for c in inspector.get_unique_constraints("ai_requests")
    )
    engine.dispose()


def test_attempt_history_indexes_preserve_rows_during_upgrade_and_downgrade(
    tmp_path, monkeypatch
):
    monkeypatch.setenv("AUTH_MODE", "legacy_mock")
    monkeypatch.setenv("ENVIRONMENT", "test")
    url = f"sqlite:///{tmp_path}/attempt-history.sqlite"
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("MOCK_ACCESS_TOKEN", "synthetic-migration-token-only")
    cfg = Config("alembic.ini")
    command.upgrade(cfg, "0009")
    engine = create_engine(url)
    with engine.begin() as db:
        db.exec_driver_sql(
            "INSERT INTO ai_requests (id, owner, operation_id, payload_hash, kind,"
            " state, prompt_version, acked) VALUES"
            " ('request', 'fixture', 'operation', 'fixture', 'recognize_photo',"
            " 'dispatching', 'fixture', false)"
        )
        db.exec_driver_sql(
            "INSERT INTO ai_attempts (id, request_id, attempt_no, fence, state,"
            " started_at, finished_at) VALUES"
            " ('attempt', 'request', 1, 7, 'dispatching', 100, NULL)"
        )

    before_indexes = {
        index["name"]: index["column_names"]
        for index in inspect(engine).get_indexes("ai_attempts")
    }
    # SQLite DDL can persist before Alembic records the revision.
    with engine.begin() as db:
        db.exec_driver_sql(
            "CREATE INDEX ix_ai_attempts_finished_at ON ai_attempts (finished_at)"
        )
    command.upgrade(cfg, "head")
    command.upgrade(cfg, "head")
    assert {
        index["name"]: index["column_names"]
        for index in inspect(engine).get_indexes("ai_attempts")
    } == before_indexes | {
        "ix_ai_attempts_finished_at": ["finished_at"],
        "ix_ai_attempts_started_at": ["started_at"],
    }
    with engine.connect() as db:
        assert db.exec_driver_sql("SELECT * FROM ai_attempts").one() == (
            "attempt", "request", 1, 7, "dispatching", 100, None, None
        )

    with engine.begin() as db:
        db.exec_driver_sql("DROP INDEX ix_ai_attempts_started_at")
    command.downgrade(cfg, "0009")
    assert {
        index["name"]: index["column_names"]
        for index in inspect(engine).get_indexes("ai_attempts")
    } == before_indexes
    with engine.connect() as db:
        assert db.exec_driver_sql("SELECT * FROM ai_attempts").one() == (
            "attempt", "request", 1, 7, "dispatching", 100, None, None
        )
    engine.dispose()
