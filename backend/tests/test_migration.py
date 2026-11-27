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
    tables = set(inspector.get_table_names())
    assert any(
        column["name"] == "photo_receipt" and column["nullable"]
        for column in inspector.get_columns("health_sync_consents")
    )
    assert "ai_requests" in tables
    assert {
        "health_records",
        "health_record_versions",
        "health_sync_heads",
        "health_sync_changes",
        "health_sync_batches",
        "health_sync_batch_results",
        "health_sync_operations",
        "health_sync_conflicts",
        "health_sync_consents",
        "health_sync_snapshots",
        "health_sync_snapshot_items",
        "health_sync_resets",
        "meal_photo_backups",
        "meal_photo_chunks",
    } <= tables
    assert any(
        c["column_names"] == ["owner", "operation_id"]
        for c in inspector.get_unique_constraints("ai_requests")
    )
    assert {
        "ix_ai_reservations_state_price": ["state", "price_version"],
        "ix_users_deleting_overdue": ["delete_after"],
        "ix_ai_requests_user_created": ["user_id", "created_at"],
        "ix_auth_challenges_expires_id": ["expires", "id"],
        "ix_auth_sessions_refresh_expires_id": ["refresh_expires", "id"],
        "ix_auth_rate_limits_window_key": ["window", "key"],
    }.items() <= {
        index["name"]: index["column_names"]
        for table in (
            "ai_reservations",
            "users",
            "ai_requests",
            "auth_challenges",
            "auth_sessions",
            "auth_rate_limits",
        )
        for index in inspect(engine).get_indexes(table)
    }.items()
    engine.dispose()


def test_queue_and_auth_cleanup_indexes_downgrade(tmp_path, monkeypatch):
    monkeypatch.setenv("AUTH_MODE", "legacy_mock")
    monkeypatch.setenv("ENVIRONMENT", "test")
    url = f"sqlite:///{tmp_path}/queue-auth-indexes.sqlite"
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("MOCK_ACCESS_TOKEN", "synthetic-migration-token-only")
    cfg = Config("alembic.ini")
    command.upgrade(cfg, "head")
    engine = create_engine(url)
    with engine.connect() as db:
        queries = {
            "ix_ai_requests_user_created": (
                "SELECT id FROM ai_requests WHERE user_id='owner' AND created_at>=100"
            ),
            "ix_auth_challenges_expires_id": (
                "SELECT id FROM auth_challenges WHERE expires<100 "
                "ORDER BY expires,id LIMIT 100"
            ),
            "ix_auth_sessions_refresh_expires_id": (
                "SELECT id FROM auth_sessions WHERE refresh_expires<100 "
                "ORDER BY refresh_expires,id LIMIT 100"
            ),
            "ix_auth_rate_limits_window_key": (
                "SELECT key FROM auth_rate_limits WHERE window<100 "
                "ORDER BY window,key LIMIT 100"
            ),
        }
        for index, statement in queries.items():
            plan = db.exec_driver_sql("EXPLAIN QUERY PLAN " + statement).all()
            assert any(index in row[-1] for row in plan), (index, plan)
    command.downgrade(cfg, "0013")
    removed = {
        "ix_ai_requests_user_created",
        "ix_auth_challenges_expires_id",
        "ix_auth_sessions_refresh_expires_id",
        "ix_auth_rate_limits_window_key",
    }
    remaining = {
        index["name"]
        for table in (
            "ai_requests",
            "auth_challenges",
            "auth_sessions",
            "auth_rate_limits",
        )
        for index in inspect(engine).get_indexes(table)
    }
    assert removed.isdisjoint(remaining)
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
            "attempt",
            "request",
            1,
            7,
            "dispatching",
            100,
            None,
            None,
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
            "attempt",
            "request",
            1,
            7,
            "dispatching",
            100,
            None,
            None,
        )
    engine.dispose()


def test_agreement_upgrade_preserves_existing_account_and_ai_rows(
    tmp_path, monkeypatch
):
    monkeypatch.setenv("AUTH_MODE", "legacy_mock")
    monkeypatch.setenv("ENVIRONMENT", "test")
    url = f"sqlite:///{tmp_path}/agreements.sqlite"
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("MOCK_ACCESS_TOKEN", "synthetic-migration-token-only")
    cfg = Config("alembic.ini")
    command.upgrade(cfg, "0010")
    engine = create_engine(url)
    with engine.begin() as db:
        db.exec_driver_sql(
            "INSERT INTO users (id,email,password_hash,status,created_at)"
            " VALUES ('owner','migration@example.com','fixture','active',100)"
        )
        db.exec_driver_sql(
            "INSERT INTO ai_requests (id,owner,user_id,operation_id,payload_hash,kind,state,prompt_version,acked)"
            " VALUES ('request','owner','owner','operation','fixture','recipe','succeeded','fixture',false)"
        )
        saved_user = db.exec_driver_sql("SELECT * FROM users").one()
        saved_request = db.exec_driver_sql("SELECT * FROM ai_requests").one()

    command.upgrade(cfg, "head")
    command.upgrade(cfg, "head")
    with engine.connect() as db:
        assert db.exec_driver_sql("SELECT * FROM users").one() == saved_user
        assert db.exec_driver_sql("SELECT * FROM ai_requests").one() == saved_request
        assert db.exec_driver_sql("SELECT * FROM account_agreements").all() == []
    engine.dispose()
