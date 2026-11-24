import hashlib
import json
import os
from pathlib import Path
from uuid import uuid4

import psycopg
from alembic import command
from alembic.config import Config
from psycopg import sql
from psycopg.rows import dict_row


root = Path("/Users/initial512/Desktop/AI健康APP/backend")
schema = "migration_" + uuid4().hex
database = "postgresql://initial512@127.0.0.1:5432/qingshi_040"
results = {"schema": schema}


def alembic(revision):
    os.chdir(root)
    os.environ.update(
        DATABASE_URL=database.replace("postgresql://", "postgresql+psycopg://"),
        PGOPTIONS=f"-csearch_path={schema}",
        AUTH_MODE="legacy_mock",
        ENVIRONMENT="test",
        MOCK_ACCESS_TOKEN="synthetic-migration-token-only",
        PROVIDER="mock",
        ALLOW_REAL_AI="false",
    )
    command.upgrade(Config("alembic.ini"), revision) if revision != "base" else None


with psycopg.connect(database, autocommit=True) as connection:
    connection.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))

alembic("0012")

with psycopg.connect(
    database, autocommit=True, options=f"-csearch_path={schema}"
) as connection:
    connection.execute(
        "INSERT INTO users (id,email,password_hash,status,created_at,delete_after)"
        " VALUES ('migration-user','migration@example.invalid','fixture','deleting',1,100)"
    )
    connection.execute(
        "INSERT INTO provider_prices"
        " (version,provider,model,currency,synthetic,input_hit,input_miss,output)"
        " VALUES ('synthetic-price','mock','mock','XTS',true,1,1,1)"
    )
    connection.execute(
        "INSERT INTO budget_accounts"
        " (id,scope,scope_id,currency,limit_amount,reserved_amount,spent_amount)"
        " VALUES ('user:migration-user','user','migration-user','XTS',100,1,0),"
        " ('global','global','global','XTS',100,1,0)"
    )
    connection.execute(
        "INSERT INTO ai_requests"
        " (id,owner,user_id,operation_id,payload_hash,kind,state,prompt_version,acked)"
        " VALUES ('migration-request','migration-user','migration-user',"
        " 'migration-operation','fixture','recipe','queued','fixture',false)"
    )
    connection.execute(
        "INSERT INTO ai_reservations"
        " (request_id,price_version,user_budget_id,global_budget_id,amount,state)"
        " VALUES ('migration-request','synthetic-price','user:migration-user',"
        " 'global',1,'held')"
    )
    connection.execute(
        "INSERT INTO health_sync_consents"
        " (user_id,device_id,privacy_version,accepted_at)"
        " VALUES ('migration-user','migration-device','privacy-v1',1)"
    )
    connection.execute(
        "INSERT INTO health_sync_heads (user_id,generation,cursor)"
        " VALUES ('migration-user',1,0)"
    )
    connection.execute(
        "INSERT INTO health_records"
        " (user_id,entity_type,entity_id,revision,deleted,schema_version,generation,"
        " payload,confirmed_order,updated_at)"
        " VALUES ('migration-user','profile','local',1,false,1,1,"
        " '{\"_sealed\":\"aes256gcm-v1\",\"ciphertext\":\"synthetic\"}',NULL,1)"
    )


def digest(connection):
    tables = (
        "users",
        "provider_prices",
        "budget_accounts",
        "ai_requests",
        "ai_reservations",
        "health_sync_consents",
        "health_sync_heads",
        "health_records",
    )
    rows = {}
    for table in tables:
        rows[table] = connection.execute(
            sql.SQL("SELECT row_to_json(row)::text FROM {} AS row ORDER BY row::text").format(
                sql.Identifier(table)
            )
        ).fetchall()
    return hashlib.sha256(json.dumps(rows, sort_keys=True).encode()).hexdigest()


with psycopg.connect(
    database, autocommit=True, row_factory=dict_row, options=f"-csearch_path={schema}"
) as connection:
    before = digest(connection)
    alembic("head")
    indexes = connection.execute(
        "SELECT c.relname AS name, pg_get_indexdef(i.indexrelid) AS definition,"
        " i.indisvalid, i.indisready, pg_get_expr(i.indpred, i.indrelid) AS predicate"
        " FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid"
        " JOIN pg_namespace n ON n.oid=c.relnamespace"
        " WHERE n.nspname=%s AND c.relname IN"
        " ('ix_ai_reservations_state_price','ix_users_deleting_overdue')"
        " ORDER BY c.relname",
        (schema,),
    ).fetchall()
    assert len(indexes) == 2, indexes
    assert all(row["indisvalid"] and row["indisready"] for row in indexes)
    reservation = next(row for row in indexes if row["name"] == "ix_ai_reservations_state_price")
    users = next(row for row in indexes if row["name"] == "ix_users_deleting_overdue")
    assert "(state, price_version)" in reservation["definition"]
    assert "(delete_after)" in users["definition"]
    assert "status" in users["predicate"] and "'deleting'" in users["predicate"]
    connection.execute("SET enable_seqscan=off")
    plans = {
        "users": connection.execute(
            "EXPLAIN (COSTS OFF) SELECT delete_after FROM users"
            " WHERE status='deleting' AND delete_after<=100"
        ).fetchall(),
        "reservations": connection.execute(
            "EXPLAIN (COSTS OFF) SELECT request_id FROM ai_reservations"
            " WHERE state='held' AND price_version='synthetic-price'"
        ).fetchall(),
    }
    assert "ix_users_deleting_overdue" in str(plans["users"])
    assert "ix_ai_reservations_state_price" in str(plans["reservations"])
    assert digest(connection) == before
    os.chdir(root)
    command.downgrade(Config("alembic.ini"), "0012")
    remaining = connection.execute(
        "SELECT count(*) AS count FROM pg_indexes WHERE schemaname=%s"
        " AND indexname IN ('ix_ai_reservations_state_price','ix_users_deleting_overdue')",
        (schema,),
    ).fetchone()["count"]
    assert remaining == 0
    assert digest(connection) == before
    alembic("head")
    assert digest(connection) == before
    alembic("head")
    version = connection.execute("SELECT version_num FROM alembic_version").fetchone()
    assert version["version_num"] == "0013"
    results.update(
        status="PASS",
        sequence=["0012", "0013", "0012", "0013", "0013"],
        rows_sha256=before,
        indexes=indexes,
        plans={key: [list(row.values())[0] for row in value] for key, value in plans.items()},
    )

Path("/private/tmp/qingshi-pg040/migration-results.json").write_text(
    json.dumps(results, ensure_ascii=False, indent=2, default=str) + "\n"
)
print(json.dumps(results, ensure_ascii=False, indent=2, default=str))
