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
    assert any(
        column["name"] == "created_at_ms" and column["nullable"]
        for column in inspector.get_columns("ai_requests")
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
        assert db.exec_driver_sql("SELECT * FROM ai_requests").one() == (
            *saved_request,
            None,
        )
        assert db.exec_driver_sql("SELECT * FROM account_agreements").all() == []
    command.downgrade(cfg, "0017")
    with engine.connect() as db:
        assert db.exec_driver_sql("SELECT * FROM ai_requests").one() == saved_request
    engine.dispose()


def test_photo_quota_upgrade_backfills_counters_and_preserves_legacy_rows(
    tmp_path, monkeypatch
):
    monkeypatch.setenv("AUTH_MODE", "legacy_mock")
    monkeypatch.setenv("ENVIRONMENT", "test")
    url = f"sqlite:///{tmp_path}/photo-quota.sqlite"
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("MOCK_ACCESS_TOKEN", "synthetic-migration-token-only")
    cfg = Config("alembic.ini")
    command.upgrade(cfg, "0017")
    engine = create_engine(url)
    with engine.begin() as db:
        db.exec_driver_sql(
            "INSERT INTO users (id,email,password_hash,status,created_at) VALUES "
            "('owner','owner@example.com','fixture','active',100),"
            "('other','other@example.com','fixture','active',100)"
        )
        db.exec_driver_sql(
            "INSERT INTO meal_photo_backups "
            "(user_id,meal_id,photo_id,sha256,byte_size,received,deleted,verified_at,updated_at) VALUES "
            "('owner','meal-a','a','hash',100,60,false,10,100),"
            "('owner','meal-b','b','hash',50,50,false,10,100),"
            "('owner','meal-c','c','',0,0,true,NULL,100),"
            "('other','meal-d','d','hash',25,10,false,NULL,100)"
        )

    command.upgrade(cfg, "head")
    command.upgrade(cfg, "head")
    with engine.connect() as db:
        counters = set(
            db.exec_driver_sql(
                "SELECT scope,scope_id,object_count,byte_size,pending_bytes "
                "FROM photo_quotas"
            ).all()
        )
        assert counters == {
            ("site", "", 3, 175, 55),
            ("user", "owner", 2, 150, 40),
            ("user", "other", 1, 25, 15),
        }
        assert db.exec_driver_sql(
            "SELECT upload_id,content_kid,generation,meal_revision FROM meal_photo_backups "
            "WHERE photo_id='a'"
        ).one() == (None, None, None, None)
        assert db.exec_driver_sql(
            "SELECT COUNT(*) FROM meal_photo_backups"
        ).scalar_one() == 4

    command.downgrade(cfg, "0017")
    assert "photo_quotas" not in inspect(engine).get_table_names()
    assert {
        "upload_id",
        "content_kid",
        "generation",
        "meal_revision",
    }.isdisjoint(
        column["name"]
        for column in inspect(engine).get_columns("meal_photo_backups")
    )
    with engine.connect() as db:
        assert db.exec_driver_sql(
            "SELECT COUNT(*) FROM meal_photo_backups"
        ).scalar_one() == 4
    engine.dispose()


def test_0018_upgrade_and_rollback_readiness_preserves_history_and_ledger(
    tmp_path, monkeypatch
):
    import os
    from fastapi.testclient import TestClient
    from sqlalchemy import text
    from app.config import Settings
    from app.main import create_app

    url = f"sqlite:///{tmp_path}/release-0018.sqlite"
    monkeypatch.setenv("AUTH_MODE", "account")
    monkeypatch.setenv("ENVIRONMENT", "test")
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("AUTH_PEPPER", "synthetic-test-rate-pepper-at-least-32")
    monkeypatch.setenv("MOCK_ACCESS_TOKEN", "synthetic-migration-token-only")
    cfg = Config("alembic.ini")
    command.upgrade(cfg, "0017")

    # Seed pre-upgrade 0017 user, request, reservation, budget, and ledger rows.
    engine = create_engine(url)
    with engine.begin() as db:
        db.exec_driver_sql(
            "INSERT INTO users (id,email,password_hash,status,created_at)"
            " VALUES ('u1','hist@example.com','hash','active',100)"
        )
        db.exec_driver_sql(
            "INSERT INTO provider_prices"
            " (version,provider,model,currency,synthetic,input_hit,input_miss,output,input_cap,unit)"
            " VALUES ('synthetic-v1','mock','mock-offline-v1','XTS',1,1,1,1,100000,'synthetic_microcredit')"
        )
        db.exec_driver_sql(
            "INSERT INTO budget_accounts (id,scope,scope_id,currency,limit_amount,reserved_amount,spent_amount)"
            " VALUES ('global','global','global','XTS',1000000,500,100),"
            "        ('user:u1','user','u1','XTS',100000,500,100)"
        )
        db.exec_driver_sql(
            "INSERT INTO ai_requests"
            " (id,owner,user_id,operation_id,payload_hash,kind,state,prompt_version,acked,created_at,delivery,fence)"
            " VALUES ('req-0017','user:u1','u1','op-0017','hash-17','recipe','succeeded','p1',0,1000,'sent',1)"
        )
        db.exec_driver_sql(
            "INSERT INTO ai_reservations"
            " (request_id,price_version,user_budget_id,global_budget_id,amount,state,actual)"
            " VALUES ('req-0017','synthetic-v1','user:u1','global',500,'settled',100)"
        )
        db.exec_driver_sql(
            "INSERT INTO cost_ledger"
            " (id,request_id,budget_id,event,amount,price_version,created_at)"
            " VALUES ('l1','req-0017','global','reserve',500,'synthetic-v1',1000),"
            "        ('l2','req-0017','user:u1','reserve',500,'synthetic-v1',1000)"
        )
        saved_0017_req = db.exec_driver_sql(
            "SELECT * FROM ai_requests WHERE id='req-0017'"
        ).one()
        saved_res = db.exec_driver_sql("SELECT * FROM ai_reservations").all()
        saved_ledger = db.exec_driver_sql(
            "SELECT * FROM cost_ledger ORDER BY id"
        ).all()
        saved_budgets = db.exec_driver_sql(
            "SELECT * FROM budget_accounts ORDER BY id"
        ).all()
    engine.dispose()

    health_key = tmp_path / "health.key"
    health_key.write_bytes(os.urandom(32))
    health_key.chmod(0o600)
    content_key = tmp_path / "content.key"
    content_key.write_bytes(os.urandom(32))
    content_key.chmod(0o600)
    marker = tmp_path / "epoch"
    marker.write_text("00000000-0000-4000-8000-000000000018")

    def legacy_0017_ready(conn):
        revisions = (
            conn.execute(text("SELECT version_num FROM alembic_version"))
            .scalars()
            .all()
        )
        if revisions != ["0017"]:
            return False
        conn.execute(text("SELECT photo_receipt FROM health_sync_consents LIMIT 0"))
        for table in (
            "auth_sessions",
            "health_sync_heads",
            "health_records",
            "health_record_versions",
            "health_sync_snapshot_items",
            "meal_photo_backups",
            "meal_photo_chunks",
            "ai_control",
            "ai_reservations",
            "budget_accounts",
            "ai_requests",
            "users",
            "ai_attempts",
        ):
            conn.execute(text(f"SELECT 1 FROM {table} LIMIT 0"))
        return True

    def make_new_prod_app():
        settings = Settings(
            environment="test",
            service_role="api",
            auth_mode="account",
            provider="mock",
            database_url=url,
            auth_pepper="synthetic-test-rate-pepper-at-least-32",
            content_key_file=str(content_key),
            health_content_key_file=str(health_key),
            dispatch_marker_file=str(marker),
        )
        app = create_app(settings)
        # Mirror production readiness branch on isolated SQLite (Settings enforces PG URL on init).
        settings.environment = "production"
        return app

    # Step 1 (pre-upgrade at 0017): old API ready=True, new API ready=503 schema_not_ready.
    app = make_new_prod_app()
    try:
        with app.state.engine.connect() as conn:
            assert legacy_0017_ready(conn) is True
        with TestClient(app) as client:
            r = client.get("/health/ready")
            assert r.status_code == 503 and r.json()["error"]["code"] == "schema_not_ready"
    finally:
        app.state.engine.dispose()

    # Step 2 (upgrade 0017 -> 0018): new API becomes 200 ready; old API rejects 0018.
    command.upgrade(cfg, "head")
    app = make_new_prod_app()
    try:
        with TestClient(app) as client:
            r = client.get("/health/ready")
            assert r.status_code == 200 and r.json() == {"status": "ok"}
        with app.state.engine.connect() as conn:
            assert legacy_0017_ready(conn) is False
        # Record a 0018-era request with created_at_ms populated to verify rollback preserves it too.
        with app.state.engine.begin() as db:
            db.exec_driver_sql(
                "INSERT INTO ai_requests"
                " (id,owner,user_id,operation_id,payload_hash,kind,state,prompt_version,acked,created_at,created_at_ms,delivery,fence)"
                " VALUES ('req-0018','user:u1','u1','op-0018','hash-18','recipe','succeeded','p1',0,2000,2000375,'sent',1)"
            )
            assert db.exec_driver_sql(
                "SELECT * FROM ai_requests WHERE id='req-0017'"
            ).one() == (*saved_0017_req, None)
    finally:
        app.state.engine.dispose()

    # Step 3 (rollback: stop new API, downgrade 0018 -> 0017): old API becomes ready again,
    # new API refuses 0017, and all historical + post-upgrade tasks & ledger rows are preserved.
    command.downgrade(cfg, "0017")
    app = make_new_prod_app()
    try:
        with app.state.engine.connect() as conn:
            assert legacy_0017_ready(conn) is True
            assert conn.exec_driver_sql(
                "SELECT * FROM ai_requests WHERE id='req-0017'"
            ).one() == saved_0017_req
            assert conn.exec_driver_sql(
                "SELECT id,state,created_at FROM ai_requests ORDER BY id"
            ).all() == [("req-0017", "succeeded", 1000), ("req-0018", "succeeded", 2000)]
            assert conn.exec_driver_sql("SELECT * FROM ai_reservations").all() == saved_res
            assert conn.exec_driver_sql("SELECT * FROM cost_ledger ORDER BY id").all() == saved_ledger
            assert conn.exec_driver_sql("SELECT * FROM budget_accounts ORDER BY id").all() == saved_budgets
        with TestClient(app) as client:
            r = client.get("/health/ready")
            assert r.status_code == 503 and r.json()["error"]["code"] == "schema_not_ready"
    finally:
        app.state.engine.dispose()


def postgres_migration_url(monkeypatch):
    import os
    from uuid import uuid4
    import pytest

    base = os.getenv("QINGSHI_AUTH_TEST_DATABASE", "")
    if not base.startswith("postgresql"):
        pytest.skip("requires isolated PostgreSQL")
    schema = "migration_test_" + uuid4().hex
    admin = create_engine(base)
    with admin.begin() as db:
        db.exec_driver_sql(f'CREATE SCHEMA "{schema}"')
    admin.dispose()
    url = base + ("&" if "?" in base else "?") + "options=-csearch_path%3D" + schema
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("AUTH_MODE", "account")
    monkeypatch.setenv("ENVIRONMENT", "test")
    monkeypatch.setenv("AUTH_PEPPER", "synthetic-test-rate-pepper-at-least-32")
    monkeypatch.setenv("MOCK_ACCESS_TOKEN", "synthetic-migration-token-only")
    return url


def legacy_photo_ready(engine, revision):
    from sqlalchemy import text

    with engine.connect() as conn:
        if conn.execute(text("SELECT version_num FROM alembic_version")).scalars().all() != [revision]:
            return False
        conn.execute(text("SELECT photo_receipt FROM health_sync_consents LIMIT 0"))
        if revision >= "0018":
            conn.execute(text("SELECT created_at_ms FROM ai_requests LIMIT 0"))
        if revision >= "0019":
            conn.execute(text("SELECT object_count,byte_size,pending_bytes FROM photo_quotas LIMIT 0"))
        if revision >= "0020":
            conn.execute(text("SELECT content_kid FROM meal_photo_backups LIMIT 0"))
        for table in ("users", "health_records", "meal_photo_backups", "meal_photo_chunks", "ai_reservations", "cost_ledger"):
            conn.execute(text(f"SELECT 1 FROM {table} LIMIT 0"))
    return True


def test_0020_postgresql_write_fence_upgrade_rollback_and_readiness(tmp_path, monkeypatch):
    import os
    from pathlib import Path
    import subprocess
    import sys
    import pytest
    from fastapi.testclient import TestClient
    from sqlalchemy import inspect
    from sqlalchemy.exc import OperationalError
    from app.config import Settings
    from app.main import create_app

    url = postgres_migration_url(monkeypatch)
    cfg = Config("alembic.ini")
    command.upgrade(cfg, "0018")
    engine = create_engine(url)
    with engine.begin() as db:
        db.exec_driver_sql(
            "INSERT INTO users (id,email,password_hash,status,created_at) VALUES "
            "('owner','owner@example.com','fixture','active',100),"
            "('other','other@example.com','fixture','active',100)"
        )
        db.exec_driver_sql(
            "INSERT INTO meal_photo_backups "
            "(user_id,meal_id,photo_id,sha256,byte_size,received,deleted,verified_at,updated_at) VALUES "
            "('owner','meal-a','a','hash',100,100,false,10,100),"
            "('owner','meal-b','b','hash',50,20,false,NULL,100),"
            "('owner','meal-c','c','',0,0,true,NULL,100),"
            "('other','meal-d','d','hash',25,25,false,10,100)"
        )
        db.exec_driver_sql(
            "INSERT INTO meal_photo_chunks (user_id,meal_id,photo_id,\"offset\",content) VALUES "
            "('owner','meal-a','a',0,%s),('owner','meal-b','b',0,%s),('other','meal-d','d',0,%s)",
            (b"a" * 100, b"b" * 20, b"d" * 25),
        )
        db.exec_driver_sql(
            "INSERT INTO provider_prices "
            "(version,provider,model,currency,synthetic,input_hit,input_miss,output,input_cap,unit) "
            "VALUES ('synthetic-v1','mock','mock-offline-v1','XTS',true,1,1,1,100000,'synthetic_microcredit')"
        )
        db.exec_driver_sql(
            "INSERT INTO budget_accounts (id,scope,scope_id,currency,limit_amount,reserved_amount,spent_amount) "
            "VALUES ('global','global','global','XTS',1000000,500,100),"
            "('user:owner','user','owner','XTS',100000,500,100)"
        )
        db.exec_driver_sql(
            "INSERT INTO ai_requests "
            "(id,owner,user_id,operation_id,payload_hash,kind,state,prompt_version,acked,created_at,created_at_ms,delivery,fence) "
            "VALUES ('req-history','user:owner','owner','op-history','hash','recipe','succeeded','p1',false,1000,1000375,'sent',1)"
        )
        db.exec_driver_sql(
            "INSERT INTO ai_reservations "
            "(request_id,price_version,user_budget_id,global_budget_id,amount,state,actual) "
            "VALUES ('req-history','synthetic-v1','user:owner','global',500,'settled',100)"
        )
        db.exec_driver_sql(
            "INSERT INTO cost_ledger (id,request_id,budget_id,event,amount,price_version,created_at) "
            "VALUES ('l1','req-history','global','reserve',500,'synthetic-v1',1000)"
        )
        saved_reservations = db.exec_driver_sql("SELECT * FROM ai_reservations").all()
        saved_ledger = db.exec_driver_sql("SELECT * FROM cost_ledger").all()

    def quotas():
        with engine.connect() as db:
            return set(db.exec_driver_sql(
                "SELECT scope,scope_id,object_count,byte_size,pending_bytes FROM photo_quotas"
            ).all())

    def photo_state():
        with engine.connect() as db:
            return db.exec_driver_sql(
                "SELECT user_id,meal_id,photo_id,byte_size,received,deleted,verified_at FROM meal_photo_backups ORDER BY 1,2,3"
            ).all(), db.exec_driver_sql(
                "SELECT user_id,meal_id,photo_id,\"offset\",octet_length(content) FROM meal_photo_chunks ORDER BY 1,2,3,4"
            ).all()

    def check_photo_quotas(restore_marker=None):
        env = os.environ.copy()
        env.pop("PYTHONPATH", None)
        command = [sys.executable, "-m", "ops.photo_quota_check"]
        if restore_marker is not None:
            command = [
                "sh", "-c", 'set -e; "$1" -m ops.photo_quota_check; touch "$2"',
                "sh", sys.executable, str(restore_marker),
            ]
        return subprocess.run(
            command, cwd=Path(__file__).resolve().parents[1], env=env,
            capture_output=True, text=True, timeout=15,
        )

    def new_ready():
        health_key = tmp_path / "health.key"
        content_key = tmp_path / "content.key"
        marker = tmp_path / "epoch"
        if not health_key.exists():
            health_key.write_bytes(os.urandom(32))
            health_key.chmod(0o600)
            content_key.write_bytes(os.urandom(32))
            content_key.chmod(0o600)
            marker.write_text("00000000-0000-4000-8000-000000000019")
        settings = Settings(
            environment="test", service_role="api", auth_mode="account", provider="mock",
            database_url=url, auth_pepper="synthetic-test-rate-pepper-at-least-32",
            content_key_file=str(content_key), health_content_key_file=str(health_key),
            dispatch_marker_file=str(marker),
        )
        app = create_app(settings)
        settings.environment = "production"
        try:
            with TestClient(app) as client:
                return client.get("/health/ready")
        finally:
            app.state.engine.dispose()

    # An old writer that already touched photos makes the migration exit safely.
    old = engine.connect()
    old.begin()
    old.exec_driver_sql("UPDATE meal_photo_backups SET received=received WHERE photo_id='b'")
    with pytest.raises(OperationalError, match="lock"):
        command.upgrade(cfg, "0019")
    with engine.connect() as db:
        assert db.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one() == "0018"
        assert "photo_quotas" not in inspect(db).get_table_names()
    old.rollback()

    # The migration's lock also blocks a late old writer, while reads remain usable.
    holder = engine.connect()
    holder.begin()
    holder.exec_driver_sql(
        "LOCK TABLE users, health_records, meal_photo_backups, meal_photo_chunks "
        "IN SHARE ROW EXCLUSIVE MODE NOWAIT"
    )
    writer = engine.connect()
    writer.begin()
    writer.exec_driver_sql("SET LOCAL statement_timeout=250")
    with pytest.raises(OperationalError, match="timeout"):
        writer.exec_driver_sql("UPDATE meal_photo_backups SET received=0 WHERE photo_id='b'")
    with engine.connect() as db:
        assert db.exec_driver_sql("SELECT received FROM meal_photo_backups WHERE photo_id='b'").scalar_one() == 20
    writer.rollback()
    holder.rollback()

    # Stop old API/maintenance writers, then follow the runbook from 0018 to 0020.
    command.upgrade(cfg, "0019")
    assert quotas() == {
        ("site", "", 3, 175, 30),
        ("user", "owner", 2, 150, 30),
        ("user", "other", 1, 25, 0),
    }
    with engine.connect() as db:
        assert db.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one() == "0019"
    assert legacy_photo_ready(engine, "0019") is True
    intermediate = new_ready()
    assert intermediate.status_code == 503
    assert intermediate.json()["error"]["code"] == "schema_not_ready"
    consistent = check_photo_quotas()
    assert consistent.returncode == 0, consistent.stderr
    with engine.begin() as db:
        db.exec_driver_sql("UPDATE photo_quotas SET pending_bytes=pending_bytes+1 WHERE scope='site'")
    restore_marker = tmp_path / "restore-started"
    mismatch = check_photo_quotas(restore_marker)
    assert mismatch.returncode != 0
    assert "photo quota mismatch" in mismatch.stderr
    assert not restore_marker.exists()
    with engine.begin() as db:
        db.exec_driver_sql("UPDATE photo_quotas SET pending_bytes=pending_bytes-1 WHERE scope='site'")
    command.upgrade(cfg, "0020")
    with engine.connect() as db:
        assert db.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one() == "0020"
    assert "content_kid" in {c["name"] for c in inspect(engine).get_columns("meal_photo_backups")}
    assert legacy_photo_ready(engine, "0020") is True
    assert new_ready().status_code == 503
    assert legacy_photo_ready(engine, "0018") is False

    # A new-version upload completion updates both chunks and the two quota scopes.
    with engine.begin() as db:
        db.exec_driver_sql(
            "INSERT INTO meal_photo_chunks (user_id,meal_id,photo_id,\"offset\",content) "
            "VALUES ('owner','meal-b','b',20,%s)", (b"b" * 30,)
        )
        db.exec_driver_sql(
            "UPDATE meal_photo_backups SET received=50,verified_at=20 WHERE photo_id='b'"
        )
        db.exec_driver_sql(
            "UPDATE photo_quotas SET pending_bytes=pending_bytes-30 "
            "WHERE scope='site' OR (scope='user' AND scope_id='owner')"
        )
    saved_photos, saved_chunks = photo_state()
    saved_quotas = quotas()
    assert ("owner", "meal-b", "b", 20, 30) in saved_chunks

    command.downgrade(cfg, "0019")
    with engine.connect() as db:
        assert db.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one() == "0019"
        assert db.exec_driver_sql("SELECT * FROM ai_reservations").all() == saved_reservations
        assert db.exec_driver_sql("SELECT * FROM cost_ledger").all() == saved_ledger
    assert photo_state() == (saved_photos, saved_chunks)
    assert quotas() == saved_quotas
    assert "content_kid" not in {c["name"] for c in inspect(engine).get_columns("meal_photo_backups")}
    assert legacy_photo_ready(engine, "0019") is True
    assert new_ready().status_code == 503

    command.downgrade(cfg, "0018")
    assert photo_state() == (saved_photos, saved_chunks)
    assert "photo_quotas" not in inspect(engine).get_table_names()
    assert legacy_photo_ready(engine, "0018") is True
    assert new_ready().status_code == 503

    command.downgrade(cfg, "0017")
    assert photo_state() == (saved_photos, saved_chunks)
    assert "created_at_ms" not in {c["name"] for c in inspect(engine).get_columns("ai_requests")}
    assert legacy_photo_ready(engine, "0017") is True

    command.upgrade(cfg, "0019")
    assert photo_state() == (saved_photos, saved_chunks)
    assert quotas() == {
        ("site", "", 3, 175, 0),
        ("user", "owner", 2, 150, 0),
        ("user", "other", 1, 25, 0),
    }
    command.upgrade(cfg, "0020")
    with engine.connect() as db:
        assert db.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one() == "0020"
        assert db.exec_driver_sql("SELECT * FROM ai_reservations").all() == saved_reservations
        assert db.exec_driver_sql("SELECT * FROM cost_ledger").all() == saved_ledger
        assert db.exec_driver_sql("SELECT deleted FROM meal_photo_backups WHERE photo_id='c'").scalar_one() is True
    assert legacy_photo_ready(engine, "0020") is True
    assert new_ready().status_code == 503
    with engine.begin() as db:
        db.exec_driver_sql(
            "INSERT INTO users (id,email,password_hash,status,created_at) VALUES "
            "('empty','empty@example.com','fixture','active',100)"
        )
        db.exec_driver_sql(
            "INSERT INTO photo_quotas (scope,scope_id,object_count,byte_size,pending_bytes) "
            "VALUES ('user','empty',0,0,0)"
        )
    consistent = check_photo_quotas()
    assert consistent.returncode == 0, consistent.stderr
    with engine.begin() as db:
        db.exec_driver_sql("UPDATE photo_quotas SET pending_bytes=pending_bytes+1 WHERE scope='site'")
    mismatch = check_photo_quotas()
    assert mismatch.returncode != 0
    assert "photo quota mismatch" in mismatch.stderr
    engine.dispose()


def _jpeg_payload_switch_and_rollback(url, tmp_path):
    """0021 round trip with queued JSON and jpeg-v1 recognition payloads."""
    import base64
    import os
    import pytest
    from fastapi.testclient import TestClient
    from sqlalchemy import text
    from sqlalchemy.orm import Session
    from app.ai_admin import configure_synthetic
    from app.auth_schemas import CURRENT_AGREEMENTS
    from app.config import Settings
    from app.db import AccountAgreement, AIPayload, User
    from app.gateway_provider import FakeProvider, build_request
    from app.main import create_app
    from app.queue import JPEG_PAYLOAD, Queue
    from app.schemas import Recognition
    from app.worker import Worker
    from test_recognition_jpeg_payload import photo

    files = {}
    for name in ("content.key", "health.key"):
        files[name] = tmp_path / name
        files[name].write_bytes(os.urandom(32))
        files[name].chmod(0o600)
    marker = tmp_path / "epoch"
    marker.write_text("00000000-0000-4000-8000-000000000021")
    settings = Settings(
        environment="test",
        service_role="api",
        auth_mode="account",
        provider="mock",
        database_url=url,
        auth_pepper="synthetic-test-rate-pepper-at-least-32",
        content_key_file=str(files["content.key"]),
        health_content_key_file=str(files["health.key"]),
        dispatch_marker_file=str(marker),
    )
    cfg = Config("alembic.ini")
    engine = create_engine(url)
    now = [1_800_000_000]

    def revision():
        with engine.connect() as db:
            return db.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one()

    def columns():
        return {c["name"] for c in inspect(engine).get_columns("ai_payloads")}

    def new_ready():
        app = create_app(settings.model_copy())
        app.state.readiness.cfg.environment = "production"
        try:
            with TestClient(app) as client:
                return client.get("/health/ready").status_code
        finally:
            app.state.engine.dispose()

    def old_ready():
        # 0020 readiness: exact revision, then its table and column checks.
        with engine.connect() as db:
            if db.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one() != "0020":
                return False
            db.exec_driver_sql("SELECT content_kid FROM meal_photo_backups LIMIT 0")
            db.exec_driver_sql("SELECT request_id, body, expires_at FROM ai_payloads LIMIT 0")
        return True

    def history():
        with engine.connect() as db:
            return [
                db.exec_driver_sql(f"SELECT * FROM {table} ORDER BY 1").all()
                for table in ("ai_requests", "ai_reservations", "budget_accounts")
            ] + [
                db.exec_driver_sql(
                    "SELECT request_id, budget_id, event, amount FROM cost_ledger ORDER BY 1, 2, 3"
                ).all(),
                db.exec_driver_sql(
                    "SELECT request_id, body, expires_at FROM ai_payloads ORDER BY 1"
                ).all(),
            ]

    command.upgrade(cfg, "head")
    queue = Queue(engine, settings, lambda: now[0])
    with Session(engine) as db, db.begin():
        db.add(User(id="u1", email="u1@example.com", password_hash="fixture", status="active", created_at=now[0]))
        db.flush()
        db.add(
            AccountAgreement(
                user_id="u1",
                terms_version=CURRENT_AGREEMENTS.terms_version,
                privacy_version=CURRENT_AGREEMENTS.privacy_version,
                accepted_at=now[0],
            )
        )
    configure_synthetic(engine, "u1")
    queue.authorize_empty()

    def enqueue(document, legacy=False):
        if legacy:  # The payload write of 39eff7d: one JSON envelope, no image.
            queue._seal_payload = lambda rid, kind, payload, image: {
                "body": queue.vault.seal(payload, rid + ":payload")
            }
        try:
            raw = base64.b64decode(document["image"]["base64"])
            body = Recognition.model_validate(document)
            now[0] += 1
            return queue.enqueue(body, "recognition", "u1", document["operation_id"], raw)[
                "request_id"
            ]
        finally:
            queue.__dict__.pop("_seal_payload", None)

    # A JSON ciphertext task, queued by the old API, survives 0021 -> 0020 -> 0021.
    old_doc = photo()
    old_rid = enqueue(old_doc, legacy=True)
    with Session(engine) as db:
        assert db.get(AIPayload, old_rid).body["_sealed"] == "aes256gcm-v1"
    saved = history()
    command.downgrade(cfg, "0020")
    assert revision() == "0020" and "image" not in columns()
    assert history() == saved and old_ready() and new_ready() == 503
    command.upgrade(cfg, "head")
    assert revision() == "0021" and "image" in columns()
    assert history() == saved and not old_ready() and new_ready() == 200
    with Session(engine) as db:
        assert db.get(AIPayload, old_rid).image is None

    # The new API writes jpeg-v1; rollback refuses while it is queued.
    new_doc = photo()
    new_rid = enqueue(new_doc)
    with Session(engine) as db:
        row = db.get(AIPayload, new_rid)
        assert row.body["_sealed"] == JPEG_PAYLOAD and row.image
    queued = history()
    with pytest.raises(RuntimeError, match="drain"):
        command.downgrade(cfg, "0020")
    assert revision() == "0021" and "image" in columns() and history() == queued
    with Session(engine) as db:
        assert db.get(AIPayload, new_rid).image == row.image

    # New workers drain both formats with the original upstream body.
    sent = []

    class Recorder(FakeProvider):
        def execute(self, kind, request):
            sent.append(request)
            return super().execute(kind, request)

    worker = Worker(queue, Recorder(), "w")
    assert worker.run_one() and worker.run_one() and not worker.run_one()
    assert sent == [
        build_request("recognition", Recognition.model_validate(d).model_dump(mode="json"))
        for d in (old_doc, new_doc)
    ]
    with engine.connect() as db:
        assert db.execute(text("SELECT id, state FROM ai_requests ORDER BY created_at")).all() == [
            (old_rid, "succeeded"),
            (new_rid, "succeeded"),
        ]
        assert db.execute(text("SELECT state FROM ai_reservations")).scalars().all() == [
            "settled",
            "settled",
        ]

    # Drained: rollback keeps history; the old readiness accepts 0020 again.
    drained = history()
    command.downgrade(cfg, "0020")
    assert revision() == "0020" and "image" not in columns()
    assert history() == drained and old_ready() and new_ready() == 503
    command.upgrade(cfg, "head")
    assert new_ready() == 200 and history() == drained
    again = enqueue(photo())
    assert worker.run_one()
    with engine.connect() as db:
        assert db.execute(
            text("SELECT state FROM ai_requests WHERE id = :id"), {"id": again}
        ).scalar_one() == "succeeded"
    engine.dispose()


def test_0021_jpeg_payload_switch_and_rollback_sqlite(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path}/jpeg-0021.sqlite"
    monkeypatch.setenv("AUTH_MODE", "account")
    monkeypatch.setenv("ENVIRONMENT", "test")
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("AUTH_PEPPER", "synthetic-test-rate-pepper-at-least-32")
    monkeypatch.setenv("MOCK_ACCESS_TOKEN", "synthetic-migration-token-only")
    _jpeg_payload_switch_and_rollback(url, tmp_path)


def test_0021_jpeg_payload_switch_and_rollback_postgresql(tmp_path, monkeypatch):
    _jpeg_payload_switch_and_rollback(postgres_migration_url(monkeypatch), tmp_path)


def _downgrade_guard(url, tmp_path):
    """0021 -> 0020 refuses any jpeg-v1 trace and fences concurrent payload writes."""
    import base64
    import importlib.util
    import json
    import os
    import re
    import threading
    import time
    from pathlib import Path
    import pytest
    from sqlalchemy import event, text
    from sqlalchemy.engine import Engine
    from sqlalchemy.exc import OperationalError, ProgrammingError
    from sqlalchemy.orm import Session
    from app.ai_admin import configure_synthetic
    from app.auth_schemas import CURRENT_AGREEMENTS
    from app.config import Settings
    from app.db import AccountAgreement, AIPayload, User
    from app.gateway_provider import FakeProvider, build_request
    from app.queue import JPEG_PAYLOAD, Queue
    from app.schemas import Recognition
    from app.worker import Worker
    from test_recognition_jpeg_payload import photo

    backend = Path(__file__).resolve().parents[1]
    spec = importlib.util.spec_from_file_location(
        "migration_0021", backend / "migrations/versions/0021_recognition_jpeg_payload.py"
    )
    m0021 = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m0021)
    # The runbook drain query uses exactly the migration's PostgreSQL predicate.
    drain = re.search(
        r'-c "(SELECT COUNT\(\*\) AS jpeg_payloads FROM ai_payloads WHERE (.+?))"',
        (backend / "ops/README.md").read_text(),
    )
    assert drain and drain.group(2) == m0021.JPEG_ROWS["postgresql"]

    key = tmp_path / "content.key"
    key.write_bytes(os.urandom(32))
    key.chmod(0o600)
    marker = tmp_path / "epoch"
    marker.write_text("00000000-0000-4000-8000-000000000121")
    settings = Settings(
        environment="test",
        auth_mode="account",
        provider="mock",
        database_url=url,
        auth_pepper="synthetic-test-rate-pepper-at-least-32",
        content_key_file=str(key),
        dispatch_marker_file=str(marker),
        ai_creates_per_minute=100,
    )
    engine = create_engine(url)
    pg = engine.dialect.name == "postgresql"
    now = [1_800_000_000]
    evidence = os.getenv("QINGSHI_JPEG_GUARD_EVIDENCE")

    def record(case, **seen):
        if evidence:
            with open(evidence, "a") as out:
                out.write(json.dumps({"db": engine.dialect.name, "case": case} | seen) + "\n")

    def downgrade():
        command.downgrade(Config("alembic.ini"), "0020")

    def columns():
        return {c["name"] for c in inspect(engine).get_columns("ai_payloads")}

    def jpeg_rows():
        sql = drain.group(1) if pg else (
            "SELECT COUNT(*) FROM ai_payloads WHERE " + m0021.JPEG_ROWS["sqlite"]
        )
        with engine.connect() as db:
            return db.exec_driver_sql(sql).scalar_one()

    def state():
        with engine.connect() as db:
            sql = db.exec_driver_sql
            return {
                "revision": sql("SELECT version_num FROM alembic_version").scalar_one(),
                "images": sql("SELECT request_id, image FROM ai_payloads ORDER BY 1").all()
                if "image" in columns()
                else None,
                "payloads": sql(
                    "SELECT request_id, body, expires_at FROM ai_payloads ORDER BY 1"
                ).all(),
                "requests": sql(
                    "SELECT id, state, fence, lease_owner FROM ai_requests ORDER BY 1"
                ).all(),
                "reservations": sql("SELECT * FROM ai_reservations ORDER BY 1").all(),
                "budgets": sql("SELECT * FROM budget_accounts ORDER BY 1").all(),
                "ledger": sql("SELECT COUNT(*) FROM cost_ledger").scalar_one(),
            }

    def refused(case):
        before = state()
        with pytest.raises(RuntimeError, match="drain"):
            downgrade()
        assert before["revision"] == "0021" and state() == before
        record(case, refused="drain", jpeg_rows=jpeg_rows())

    def set_image(rid, value):
        with Session(engine) as db, db.begin():
            db.get(AIPayload, rid).image = value

    def cancel(rid):
        assert queue.access(rid, "u1", "cancel")["state"] == "cancelled"

    command.upgrade(Config("alembic.ini"), "head")
    queue = Queue(engine, settings, lambda: now[0])
    with Session(engine) as db, db.begin():
        db.add(User(id="u1", email="u1@example.com", password_hash="fixture", status="active", created_at=now[0]))
        db.flush()
        db.add(
            AccountAgreement(
                user_id="u1",
                terms_version=CURRENT_AGREEMENTS.terms_version,
                privacy_version=CURRENT_AGREEMENTS.privacy_version,
                accepted_at=now[0],
            )
        )
    configure_synthetic(engine, "u1")
    queue.authorize_empty()

    def enqueue(document, legacy=False, target=None):
        target = target or queue
        if legacy:  # The payload write of 39eff7d: one JSON envelope, no image.
            target._seal_payload = lambda rid, kind, payload, image: {
                "body": target.vault.seal(payload, rid + ":payload")
            }
        try:
            raw = base64.b64decode(document["image"]["base64"])
            body = Recognition.model_validate(document)
            now[0] += 1
            return target.enqueue(body, "recognition", "u1", document["operation_id"], raw)[
                "request_id"
            ]
        finally:
            target.__dict__.pop("_seal_payload", None)

    legacy_doc = photo()
    legacy = enqueue(legacy_doc, legacy=True)
    tagged = enqueue(photo())
    assert jpeg_rows() == 1

    # 1. The tag alone refuses, even with image NULL.
    set_image(tagged, None)
    assert jpeg_rows() == 1
    refused("tag_without_image")
    cancel(tagged)
    assert jpeg_rows() == 0

    # 2. Image bytes alone refuse, even on an untagged JSON row.
    set_image(legacy, b"stray-image-bytes")
    assert jpeg_rows() == 1
    refused("image_without_tag")
    set_image(legacy, None)
    assert jpeg_rows() == 0

    # 3. Writer first: an uncommitted jpeg-v1 insert makes the fence fail.
    inserted, release, out = threading.Event(), threading.Event(), {}
    admit = queue._admit

    def paused_admit(db, kind, user_id, recent, *, locked):
        if locked:  # runs after the payload INSERT, inside enqueue's transaction
            inserted.set()
            assert release.wait(30)
        return admit(db, kind, user_id, recent, locked=locked)

    def write():
        try:
            out["writer"] = enqueue(photo())
        except Exception as error:  # reported to the main thread
            out["writer"] = error

    queue._admit = paused_admit
    writer = threading.Thread(target=write)
    writer.start()
    try:
        assert inserted.wait(10)
        before = state()
        started = time.monotonic()
        with pytest.raises(OperationalError, match="lock") as caught:
            downgrade()
        assert state() == before
        record(
            "writer_first",
            downgrade_error=str(caught.value.orig).splitlines()[0],
            waited_s=round(time.monotonic() - started, 2),
        )
    finally:
        release.set()
        writer.join(30)
        del queue._admit
    written = out["writer"]
    assert isinstance(written, str), written
    assert jpeg_rows() == 1
    refused("writer_first_committed")
    cancel(written)
    assert jpeg_rows() == 0

    # 4. Migration first: it holds the fence across check and drop; a payload
    # write that starts meanwhile is blocked and never lands.
    checked, resume, out = threading.Event(), threading.Event(), {}

    def pause(conn, cursor, statement, parameters, context, executemany):
        if threading.current_thread().name == "downgrade-0021" and statement.startswith(
            "SELECT 1 FROM ai_payloads WHERE"
        ):
            checked.set()
            assert resume.wait(30)

    def migrate():
        try:
            downgrade()
            out["migration"] = "ok"
        except Exception as error:
            out["migration"] = error

    def locks(granted):
        with engine.connect() as db:
            return db.execute(
                text(
                    "SELECT mode FROM pg_locks WHERE relation = to_regclass('ai_payloads')"
                    " AND granted = :granted"
                ),
                {"granted": granted},
            ).scalars().all()

    before = state()
    blocked_writer = (
        queue
        if pg
        else Queue(create_engine(url, connect_args={"timeout": 0.5}), settings, lambda: now[0])
    )
    seen = {}
    event.listen(Engine, "after_cursor_execute", pause)
    migration = threading.Thread(target=migrate, name="downgrade-0021")
    migration.start()
    try:
        assert checked.wait(20)
        writer = threading.Thread(
            target=lambda: out.__setitem__("writer", _try(enqueue, photo(), target=blocked_writer))
        )
        writer.start()
        if pg:
            seen["held"] = locks(True)
            assert "AccessExclusiveLock" in seen["held"]
            deadline = time.monotonic() + 10
            while "RowExclusiveLock" not in locks(False):
                assert time.monotonic() < deadline
                time.sleep(0.02)
            seen["waiting"] = locks(False)
            assert writer.is_alive()
        else:
            writer.join(10)
            assert isinstance(out["writer"], OperationalError)
            assert "locked" in str(out["writer"])
            seen["writer_error"] = str(out["writer"].orig)
    finally:
        resume.set()
        migration.join(30)
        event.remove(Engine, "after_cursor_execute", pause)
        writer.join(30)
    assert out["migration"] == "ok", out["migration"]
    if pg:
        assert isinstance(out["writer"], ProgrammingError), out["writer"]
        assert 'column "image"' in str(out["writer"].orig)
        seen["writer_error"] = str(out["writer"].orig).splitlines()[0]
    after = state()
    assert after["revision"] == "0020" and "image" not in columns()
    assert {k: after[k] for k in ("payloads", "requests", "reservations", "budgets", "ledger")} == {
        k: before[k] for k in ("payloads", "requests", "reservations", "budgets", "ledger")
    }
    record("migration_first", **seen)

    # 5. Drained and downgraded: the JSON task opens exactly as 39eff7d opens it.
    with engine.connect() as db:
        body = db.execute(
            text("SELECT body FROM ai_payloads WHERE request_id = :id"), {"id": legacy}
        ).scalar_one()
    body = json.loads(body) if isinstance(body, str) else body
    clear = Recognition.model_validate(legacy_doc).model_dump(mode="json")
    assert body["_sealed"] == "aes256gcm-v1" and body["_sealed"] != JPEG_PAYLOAD
    assert queue.vault.open(body, legacy + ":payload") == clear
    command.upgrade(Config("alembic.ini"), "head")
    sent = []

    class Recorder(FakeProvider):
        def execute(self, kind, request):
            sent.append(request)
            return super().execute(kind, request)

    assert Worker(queue, Recorder(), "w").run_one()
    assert sent == [build_request("recognition", clear)]
    with engine.connect() as db:
        assert db.execute(
            text("SELECT state FROM ai_requests WHERE id = :id"), {"id": legacy}
        ).scalar_one() == "succeeded"
    record("drained", legacy_dispatched=True)
    blocked_writer.engine.dispose()
    engine.dispose()


def _try(call, *args, **kwargs):
    try:
        return call(*args, **kwargs)
    except Exception as error:
        return error


def test_0021_downgrade_guard_sqlite(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path}/jpeg-guard.sqlite"
    monkeypatch.setenv("AUTH_MODE", "account")
    monkeypatch.setenv("ENVIRONMENT", "test")
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("AUTH_PEPPER", "synthetic-test-rate-pepper-at-least-32")
    monkeypatch.setenv("MOCK_ACCESS_TOKEN", "synthetic-migration-token-only")
    _downgrade_guard(url, tmp_path)


def test_0021_downgrade_guard_postgresql(tmp_path, monkeypatch):
    _downgrade_guard(postgres_migration_url(monkeypatch), tmp_path)
