"""0.4.1 migration and custom-format restore drill; local synthetic PostgreSQL only."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import time
from uuid import uuid4

import psycopg
from alembic import command
from alembic.config import Config
from psycopg import sql
from psycopg.rows import dict_row

ROOT = Path('/Users/initial512/Desktop/AI健康APP/backend')
OUT = Path('/private/tmp/qingshi-release-041/evidence')
BIN = Path('/private/tmp/qingshi-release-041/pg-install/bin')
BASE = 'postgresql://initial512@127.0.0.1:5432/'
SOURCE = 'qingshi_041_migration'
RESTORED = 'qingshi_041_restore'
PRE_RESTORED = 'qingshi_041_pre_restore'
SCHEMA = 'migration_' + uuid4().hex
EXPECTED = {
    'ix_ai_reservations_state_price': ('ai_reservations', '(state, price_version)'),
    'ix_users_deleting_overdue': ('users', '(delete_after)'),
    'ix_ai_requests_user_created': ('ai_requests', '(user_id, created_at)'),
    'ix_auth_challenges_expires_id': ('auth_challenges', '(expires, id)'),
    'ix_auth_sessions_refresh_expires_id': ('auth_sessions', '(refresh_expires, id)'),
    'ix_auth_rate_limits_window_key': ('auth_rate_limits', '(window, key)'),
}
os.environ.update(
    AUTH_MODE='legacy_mock', ENVIRONMENT='test',
    MOCK_ACCESS_TOKEN='synthetic-migration-token-only',
    PROVIDER='mock', ALLOW_REAL_AI='false',
)


def url(database):
    return BASE + database


def connect(database=SOURCE, autocommit=True):
    return psycopg.connect(
        url(database), autocommit=autocommit,
        options=f'-csearch_path={SCHEMA}', row_factory=dict_row,
    )


def migrate(revision, database=SOURCE):
    os.environ['DATABASE_URL'] = url(database).replace('postgresql://', 'postgresql+psycopg://')
    os.environ['PGOPTIONS'] = f'-csearch_path={SCHEMA}'
    os.environ.pop('PGOPTIONS', None) if revision == 'base' else None
    started = time.perf_counter()
    command.upgrade(Config(str(ROOT / 'alembic.ini')), revision)
    return round((time.perf_counter() - started) * 1000, 3)


def digest(conn):
    names = [row['tablename'] for row in conn.execute(
        "SELECT tablename FROM pg_tables WHERE schemaname=%s AND tablename<>'alembic_version' ORDER BY tablename",
        (SCHEMA,),
    )]
    rows = {}
    for table in names:
        rows[table] = [row['value'] for row in conn.execute(
            sql.SQL('SELECT row_to_json(row)::text AS value FROM {} AS row ORDER BY row::text').format(sql.Identifier(table))
        )]
    return {
        'tables': len(names),
        'sha256': hashlib.sha256(json.dumps(rows, sort_keys=True).encode()).hexdigest(),
    }


def indexes(conn):
    rows = conn.execute(
        "SELECT c.relname AS name, t.relname AS table_name, pg_get_indexdef(i.indexrelid) AS definition,"
        " i.indisvalid, i.indisready, i.indislive, pg_get_expr(i.indpred, i.indrelid) AS predicate"
        " FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid"
        " JOIN pg_class t ON t.oid=i.indrelid JOIN pg_namespace n ON n.oid=c.relnamespace"
        " WHERE n.nspname=%s AND c.relname = ANY(%s) ORDER BY c.relname",
        (SCHEMA, list(EXPECTED)),
    ).fetchall()
    by_name = {row['name']: row for row in rows}
    for name, (table, columns) in EXPECTED.items():
        row = by_name[name]
        assert row['table_name'] == table and columns in row['definition'].replace('"', ''), row
        assert row['indisvalid'] and row['indisready'] and row['indislive'], row
    predicate = by_name['ix_users_deleting_overdue']['predicate']
    assert 'status' in predicate and "'deleting'" in predicate
    return rows


def version(conn):
    return conn.execute('SELECT version_num FROM alembic_version').fetchone()['version_num']


def constraint_digest(conn):
    # Use stable constraint identity/keys. PostgreSQL may deparse restored CHECK
    # arrays differently while preserving the same binary constraint semantics.
    rows = conn.execute(
        "SELECT c.conname, c.contype, r.relname AS table_name, f.relname AS foreign_table_name,"
        " c.conkey, c.confkey, c.convalidated, c.confupdtype, c.confdeltype"
        " FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace"
        " JOIN pg_class r ON r.oid=c.conrelid LEFT JOIN pg_class f ON f.oid=c.confrelid"
        " WHERE n.nspname=%s ORDER BY c.conname, r.relname, c.contype",
        (SCHEMA,),
    ).fetchall()
    return {
        'count': len(rows),
        'sha256': hashlib.sha256(json.dumps(rows, sort_keys=True).encode()).hexdigest(),
    }


def dump(name):
    target = OUT / name
    env = dict(os.environ)
    env.pop('PGOPTIONS', None)
    subprocess.run([
        str(BIN / 'pg_dump'), '--format=custom', '--lock-wait-timeout=5s',
        '--no-owner', '--no-privileges', '--host=127.0.0.1', '--port=5432',
        '--username=initial512', f'--file={target}', SOURCE,
    ], check=True, env=env, capture_output=True)
    listing = subprocess.run([str(BIN / 'pg_restore'), '--list', str(target)], check=True, capture_output=True).stdout
    return {
        'file': target.name, 'bytes': target.stat().st_size,
        'sha256': hashlib.sha256(target.read_bytes()).hexdigest(),
        'list_sha256': hashlib.sha256(listing).hexdigest(),
        'list_entries': sum(bool(line.strip()) and not line.startswith(';') for line in listing.decode().splitlines()),
    }


def restore(database, backup):
    with psycopg.connect(url('postgres'), autocommit=True) as conn:
        conn.execute(sql.SQL('DROP DATABASE IF EXISTS {}').format(sql.Identifier(database)))
        conn.execute(sql.SQL('CREATE DATABASE {}').format(sql.Identifier(database)))
    env = dict(os.environ)
    env.pop('PGOPTIONS', None)
    subprocess.run([
        str(BIN / 'pg_restore'), '--single-transaction', '--exit-on-error',
        '--no-owner', '--no-privileges', '--host=127.0.0.1', '--port=5432',
        '--username=initial512', f'--dbname={database}', str(OUT / backup),
    ], check=True, env=env, capture_output=True)


result = {'schema': SCHEMA, 'server': 'PostgreSQL 17.4 isolated loopback', 'sequence': []}
with psycopg.connect(url(SOURCE), autocommit=True) as conn:
    conn.execute(sql.SQL('CREATE SCHEMA {}').format(sql.Identifier(SCHEMA)))
result['sequence'].append({'revision': '0013', 'ms': migrate('0013')})
with connect() as conn:
    conn.execute("INSERT INTO users(id,email,password_hash,status,created_at,delete_after) VALUES ('migration-user','migration@example.invalid','fixture','deleting',1,100)")
    conn.execute("INSERT INTO provider_prices(version,provider,model,currency,synthetic,input_hit,input_miss,output) VALUES ('synthetic-price','mock','mock','XTS',true,1,1,1)")
    conn.execute("INSERT INTO budget_accounts(id,scope,scope_id,currency,limit_amount,reserved_amount,spent_amount) VALUES ('user:migration-user','user','migration-user','XTS',100,1,0),('global','global','global','XTS',100,1,0)")
    conn.execute("INSERT INTO ai_requests(id,owner,user_id,operation_id,payload_hash,kind,state,prompt_version,acked,created_at) VALUES ('migration-request','migration-user','migration-user','migration-operation','fixture','recipe','queued','fixture',false,90)")
    conn.execute("INSERT INTO ai_reservations(request_id,price_version,user_budget_id,global_budget_id,amount,state) VALUES ('migration-request','synthetic-price','user:migration-user','global',1,'held')")
    conn.execute("INSERT INTO auth_challenges(id,user_id,purpose,token_hash,expires,attempts,consumed) VALUES ('challenge','migration-user','reset','fixture',80,0,false)")
    conn.execute("INSERT INTO auth_sessions(id,user_id,family_id,device_id,access_hash,refresh_hash,access_expires,refresh_expires,rotated,revoked) VALUES ('session','migration-user','family','device','access','refresh',90,100,false,false)")
    conn.execute('INSERT INTO auth_rate_limits(key,"window",count) VALUES (\'fixture-key\',1,2)')
    conn.execute("INSERT INTO health_sync_consents(user_id,device_id,privacy_version,accepted_at) VALUES ('migration-user','migration-device','privacy-v1',1)")
    conn.execute("INSERT INTO health_sync_heads(user_id,generation,cursor) VALUES ('migration-user',1,0)")
    conn.execute("INSERT INTO health_records(user_id,entity_type,entity_id,revision,deleted,schema_version,generation,payload,confirmed_order,updated_at) VALUES ('migration-user','profile','local',1,false,1,1,'{\"_sealed\":\"aes256gcm-v1\",\"ciphertext\":\"synthetic\"}',NULL,1)")
    baseline = digest(conn)
    constraints = constraint_digest(conn)
result['baseline'] = baseline
result['constraints'] = constraints
result['backup_0013'] = dump('qingshi-041-pre-0013.dump')
result['sequence'].append({'revision': '0014', 'ms': migrate('0014')})
with connect() as conn:
    assert version(conn) == '0014' and digest(conn) == baseline and constraint_digest(conn) == constraints
    result['indexes'] = indexes(conn)
result['sequence'].append({'revision': '0014-repeat', 'ms': migrate('0014')})
with connect() as conn:
    assert version(conn) == '0014' and digest(conn) == baseline
os.environ['DATABASE_URL'] = url(SOURCE).replace('postgresql://', 'postgresql+psycopg://')
os.environ['PGOPTIONS'] = f'-csearch_path={SCHEMA}'
started = time.perf_counter()
command.downgrade(Config(str(ROOT / 'alembic.ini')), '0013')
result['sequence'].append({'revision': '0013-downgrade', 'ms': round((time.perf_counter() - started) * 1000, 3)})
with connect() as conn:
    assert version(conn) == '0013' and digest(conn) == baseline and constraint_digest(conn) == constraints
    remaining = conn.execute("SELECT count(*) AS n FROM pg_indexes WHERE schemaname=%s AND indexname=ANY(%s)", (SCHEMA, list(EXPECTED)[2:])).fetchone()['n']
    assert remaining == 0
result['sequence'].append({'revision': '0014-reupgrade', 'ms': migrate('0014')})
with connect() as conn:
    assert version(conn) == '0014' and digest(conn) == baseline and constraint_digest(conn) == constraints
    indexes(conn)
result['backup_0014'] = dump('qingshi-041-final-0014.dump')
restore(RESTORED, result['backup_0014']['file'])
with connect(RESTORED) as conn:
    assert version(conn) == '0014' and digest(conn) == baseline and constraint_digest(conn) == constraints
    result['restored_0014'] = {'version': version(conn), 'data': digest(conn), 'constraints': constraint_digest(conn), 'indexes': indexes(conn)}
restore(PRE_RESTORED, result['backup_0013']['file'])
with connect(PRE_RESTORED) as conn:
    assert version(conn) == '0013' and digest(conn) == baseline and constraint_digest(conn) == constraints
result['sequence'].append({'revision': 'restored-0013-to-0014', 'ms': migrate('0014', PRE_RESTORED)})
with connect(PRE_RESTORED) as conn:
    assert version(conn) == '0014' and digest(conn) == baseline and constraint_digest(conn) == constraints
    result['restored_0013_upgraded'] = {'version': version(conn), 'data': digest(conn), 'constraints': constraint_digest(conn), 'indexes': indexes(conn)}
result['status'] = 'PASS'
path = OUT / 'migration-results.json'
path.write_text(json.dumps(result, ensure_ascii=False, indent=2, default=str) + '\n')
print(json.dumps(result, ensure_ascii=False, indent=2, default=str))
