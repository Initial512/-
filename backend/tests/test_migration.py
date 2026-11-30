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
