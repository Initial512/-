import json
import math
import os
import re
import statistics
import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from uuid import NAMESPACE_URL, uuid5

import psycopg
from sqlalchemy import create_engine, delete, event, func, select
from sqlalchemy.orm import Session

from app import send_limits
from app.auth import Fault
from app.db import (
    AIRequest,
    AIReservation,
    AISendConsumption,
    AISendLimit,
    AuthRate,
    AuthSession,
    Base,
    Challenge,
    HealthRecord,
    HealthRecordVersion,
    HealthSyncChange,
    HealthSyncHead,
    ProviderPrice,
    User,
)
from app.health_sync import HealthSync
from app.sync_schemas import SyncBootstrap, SyncConsent, SyncOperation, SyncPull, SyncPush

OUT = Path("/private/tmp/qingshi-release-041")
EVIDENCE = OUT / "evidence"
RESULT_PATH = EVIDENCE / "plan-sync-results.json"
DB_NAME = "qingshi_041_perf"
DB_URL = f"postgresql+psycopg://initial512@127.0.0.1:5432/{DB_NAME}"
PG_KWARGS = dict(host="127.0.0.1", port=5432, user="initial512", dbname=DB_NAME)
SCHEMA = "release_041_" + uuid5(NAMESPACE_URL, str(time.time_ns())).hex[:16]
QSCHEMA = '"' + SCHEMA + '"'
NOW = int(time.time())
RUN_NS = uuid5(NAMESPACE_URL, SCHEMA)
DEVICE = "synthetic-device"
PRIVACY = "synthetic-privacy-v1"
REQUIRED_INDEXES = {
    "ix_ai_requests_user_created",
    "ix_ai_reservations_state_price",
    "ix_users_deleting_overdue",
    "ix_auth_challenges_expires_id",
    "ix_auth_sessions_refresh_expires_id",
    "ix_auth_rate_limits_window_key",
}


def uid(label):
    return str(uuid5(RUN_NS, label))


def log(message, **values):
    suffix = " " + json.dumps(values, ensure_ascii=False, sort_keys=True) if values else ""
    print(f"[{datetime.now(timezone.utc).isoformat()}] {message}{suffix}", flush=True)


def copy_rows(conn, table, columns, rows):
    quoted_columns = ", ".join(f'"{column}"' for column in columns)
    sql = f"COPY {QSCHEMA}.{table} ({quoted_columns}) FROM STDIN"
    with conn.cursor() as cur:
        with cur.copy(sql) as copy:
            for row in rows:
                copy.write_row(row)


def normalize_sql(sql):
    return " ".join(sql.split())


def flatten_plan(node, path="0"):
    buffers = {}
    for key in (
        "Shared Hit Blocks",
        "Shared Read Blocks",
        "Shared Dirtied Blocks",
        "Shared Written Blocks",
        "Local Hit Blocks",
        "Local Read Blocks",
        "Local Dirtied Blocks",
        "Local Written Blocks",
        "Temp Read Blocks",
        "Temp Written Blocks",
    ):
        if key in node:
            buffers[key] = node[key]
    current = {
        "path": path,
        "node_type": node.get("Node Type"),
        "relation": node.get("Relation Name"),
        "index_name": node.get("Index Name"),
        "actual_rows": node.get("Actual Rows"),
        "actual_loops": node.get("Actual Loops"),
        "actual_total_time_ms": node.get("Actual Total Time"),
        "buffers": buffers,
    }
    result = [current]
    for index, child in enumerate(node.get("Plans", [])):
        result.extend(flatten_plan(child, f"{path}.{index}"))
    return result


def unpack_plan(value):
    if isinstance(value, str):
        value = json.loads(value)
    if isinstance(value, list):
        value = value[0]
    return value


def summarize_plan(document, statement, target_index=None, normal_execution=None):
    root = document["Plan"]
    nodes = flatten_plan(root)
    used = sorted({n["index_name"] for n in nodes if n["index_name"]})
    summary = {
        "statement": normalize_sql(statement),
        "target_index": target_index,
        "target_index_used": target_index in used if target_index else None,
        "indexes_used": used,
        "planning_time_ms": document.get("Planning Time"),
        "execution_time_ms": document.get("Execution Time"),
        "root_node": root.get("Node Type"),
        "root_actual_rows": root.get("Actual Rows"),
        "root_buffers": nodes[0]["buffers"],
        "nodes": nodes,
        "normal_execution": normal_execution or {},
        "explain_transaction_rolled_back": True,
    }
    return summary


def explain_driver(conn, statement, parameters):
    cursor = conn.exec_driver_sql(
        "EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + statement,
        parameters,
    )
    return unpack_plan(cursor.fetchone()[0])


def create_schema_and_tables(engine):
    with psycopg.connect(**PG_KWARGS) as raw:
        raw.execute(f"CREATE SCHEMA {QSCHEMA}")
        raw.commit()
    with engine.connect() as conn:
        conn.exec_driver_sql(f"SET LOCAL search_path TO {QSCHEMA}")
        Base.metadata.create_all(conn)
        conn.commit()


def seed_data():
    target = uid("ai-target")
    generic_users = [uid(f"generic-{i}") for i in range(5000)]
    single_users = {20: uid("sync-single-20"), 50: uid("sync-single-50")}
    concurrent_users = [uid(f"sync-concurrent-{i}") for i in range(8)]
    all_sync_users = list(single_users.values()) + concurrent_users

    user_rows = [
        (target, "synthetic-target@example.invalid", "synthetic", "active", NOW, NOW, None)
    ]
    for i, user_id in enumerate(generic_users):
        deleting = i < 1000
        user_rows.append(
            (
                user_id,
                f"synthetic-{i}@example.invalid",
                "synthetic",
                "deleting" if deleting else "active",
                NOW - 100000,
                NOW - 90000,
                NOW - 2000 + i if deleting else None,
            )
        )
    for i, user_id in enumerate(all_sync_users):
        user_rows.append(
            (
                user_id,
                f"sync-{i}@example.invalid",
                "synthetic",
                "active",
                NOW,
                NOW,
                None,
            )
        )

    request_columns = [
        "id", "owner", "user_id", "operation_id", "payload_hash", "kind",
        "state", "prompt_version", "result", "acked", "fence", "lease_owner",
        "lease_until", "created_at", "expires_at", "error_code", "delivery",
        "reconciled_at",
    ]
    consumed = []

    def request_rows():
        for i in range(40000):
            is_target = i < 20000
            request_id = uid(f"ai-request-{i}")
            is_consumed = is_target and (1000 <= i < 1200 or i >= 1400)
            state = "queued" if i < 1400 else "succeeded"
            created_at = NOW - (i % 60) if i < 120 or not is_target else NOW - 86400 + i
            user_id = target if is_target else generic_users[1000 + ((i - 20000) % 1000)]
            if is_consumed:
                consumed.append((request_id, "recognition"))
            yield (
                request_id,
                "synthetic-target" if is_target else "synthetic-other",
                user_id,
                uid(f"ai-operation-{i}"),
                "0" * 64,
                "recognition",
                state,
                "synthetic-v1",
                None,
                False,
                0,
                None,
                None,
                created_at,
                NOW + 86400 if state == "queued" else None,
                None,
                "sent" if is_consumed else "not_sent",
                None,
            )

    def reservation_rows():
        for i in range(20000):
            held = i < 1000
            real_price = i < 1200 or i >= 1400
            yield (
                uid(f"ai-request-{i}"),
                "v041-real" if real_price else "v041-synthetic",
                "budget-user-v041",
                "budget-global-v041",
                Decimal(1000),
                "held" if held else "settled",
                None if held else Decimal(900),
            )

    def consumption_rows():
        for i, (request_id, kind) in enumerate(consumed):
            limit_id = send_limits.limit_id(kind, target) if i < 500 else send_limits.limit_id(kind)
            yield request_id, limit_id, kind, NOW - 1000 + i

    with psycopg.connect(**PG_KWARGS) as raw:
        copy_rows(
            raw,
            "users",
            ["id", "email", "password_hash", "status", "created_at", "email_verified_at", "delete_after"],
            user_rows,
        )
        copy_rows(
            raw,
            "provider_prices",
            ["version", "provider", "model", "currency", "synthetic", "input_hit", "input_miss", "output", "input_cap", "unit", "source"],
            [
                ("v041-real", "isolated-fixture", "no-network", "CNY", False, Decimal(1), Decimal(2), Decimal(3), 1000, "cny_nano", None),
                ("v041-synthetic", "isolated-fixture", "no-network", "CNY", True, Decimal(1), Decimal(1), Decimal(1), 1000, "synthetic_microcredit", None),
            ],
        )
        copy_rows(
            raw,
            "budget_accounts",
            ["id", "scope", "scope_id", "currency", "limit_amount", "reserved_amount", "spent_amount"],
            [
                ("budget-user-v041", "user", target, "CNY", Decimal(1000000000), Decimal(0), Decimal(0)),
                ("budget-global-v041", "global", target, "CNY", Decimal(1000000000), Decimal(0), Decimal(0)),
            ],
        )
        copy_rows(raw, "ai_requests", request_columns, request_rows())
        copy_rows(
            raw,
            "ai_reservations",
            ["request_id", "price_version", "user_budget_id", "global_budget_id", "amount", "state", "actual"],
            reservation_rows(),
        )
        copy_rows(
            raw,
            "ai_send_limits",
            ["id", "kind", "user_id", "granted", "used"],
            [
                (send_limits.limit_id("recognition", target), "recognition", target, 2000, 500),
                (send_limits.limit_id("recognition"), "recognition", None, 19500, 18300),
            ],
        )
        copy_rows(
            raw,
            "ai_send_consumptions",
            ["request_id", "limit_id", "kind", "created_at"],
            consumption_rows(),
        )
        copy_rows(
            raw,
            "auth_challenges",
            ["id", "user_id", "purpose", "token_hash", "expires", "attempts", "consumed"],
            (
                (
                    uid(f"challenge-{i}"),
                    generic_users[i % len(generic_users)],
                    "reset" if i % 2 else "verify",
                    f"{i:064x}",
                    NOW - 100000 - i if i < 18000 else NOW + 10000 + i,
                    0,
                    False,
                )
                for i in range(20000)
            ),
        )
        copy_rows(
            raw,
            "auth_sessions",
            ["id", "user_id", "family_id", "device_id", "access_hash", "refresh_hash", "access_expires", "refresh_expires", "rotated", "revoked"],
            (
                (
                    uid(f"session-{i}"),
                    generic_users[i % len(generic_users)],
                    uid(f"session-{i}"),
                    DEVICE,
                    f"a{i:063x}",
                    f"r{i:063x}",
                    NOW - 100000 - i if i < 18000 else NOW + 10000 + i,
                    NOW - 100000 - i if i < 18000 else NOW + 10000 + i,
                    False,
                    False,
                )
                for i in range(20000)
            ),
        )
        copy_rows(
            raw,
            "auth_rate_limits",
            ["key", "window", "count"],
            (
                (
                    f"{i:064x}",
                    NOW // 900 - 2 - (i % 50) if i < 18000 else NOW // 900 + 100 + i,
                    1,
                )
                for i in range(20000)
            ),
        )
        for table in (
            "users", "ai_requests", "ai_reservations", "ai_send_limits",
            "ai_send_consumptions", "provider_prices", "auth_challenges",
            "auth_sessions", "auth_rate_limits",
        ):
            raw.execute(f"ANALYZE {QSCHEMA}.{table}")
        raw.commit()
        raw.autocommit = True
        raw.execute(f"VACUUM (ANALYZE) {QSCHEMA}.ai_requests")

    assert len(consumed) == 18800
    return {
        "target_user": target,
        "single_users": single_users,
        "concurrent_users": concurrent_users,
        "counts": {
            "target_ai_history": 20000,
            "other_users_recent_ai_history": 20000,
            "total_ai_history": 40000,
            "target_non_synthetic_reservations": 19800,
            "target_synthetic_reservations": 200,
            "target_real_queued_unconsumed": 1000,
            "target_real_queued_consumed": 200,
            "target_real_succeeded_consumed": 18600,
            "target_consumption_rows": len(consumed),
            "target_recent_one_minute": 120,
            "deleting_overdue_users": 1000,
            "auth_challenges": 20000,
            "auth_sessions": 20000,
            "auth_rate_limits": 20000,
            "sync_accounts": len(all_sync_users),
        },
    }


def plan_for(engine, statement, target_index):
    captured = []

    def capture(_conn, _cursor, sql, parameters, _context, _executemany):
        captured.append((sql, parameters))

    event.listen(engine, "before_cursor_execute", capture)
    try:
        with engine.connect() as conn:
            txn = conn.begin()
            result = conn.execute(statement)
            normal = {}
            if result.returns_rows:
                rows = result.all()
                normal["fetched_rows"] = len(rows)
                if len(rows) == 1 and len(rows[0]) == 1:
                    normal["scalar_result"] = rows[0][0]
            else:
                normal["affected_rows"] = result.rowcount
            result.close()
            txn.rollback()
            assert len(captured) == 1, captured
            sql, parameters = captured[0]
            assert SCHEMA in sql, sql
            event.remove(engine, "before_cursor_execute", capture)
            txn = conn.begin()
            document = explain_driver(conn, sql, parameters)
            txn.rollback()
    finally:
        if event.contains(engine, "before_cursor_execute", capture):
            event.remove(engine, "before_cursor_execute", capture)
    return summarize_plan(document, sql, target_index, normal)


def validate_plans(engine, target):
    recent = (
        select(func.count())
        .select_from(AIRequest)
        .where(AIRequest.user_id == target, AIRequest.created_at >= NOW - 60)
    )
    matching_reservations = select(AIReservation.request_id).where(
        AIReservation.price_version == "v041-real",
        AIReservation.state == "held",
    )
    deleting_users = (
        select(User)
        .where(User.status == "deleting", User.delete_after <= NOW)
        .order_by(User.delete_after, User.id)
        .with_for_update(skip_locked=True)
        .limit(100)
    )
    cleanup_specs = (
        (
            "auth_challenges_purge_delete",
            Challenge,
            Challenge.id,
            Challenge.expires,
            Challenge.expires < NOW - 86400,
            "ix_auth_challenges_expires_id",
        ),
        (
            "auth_sessions_purge_delete",
            AuthSession,
            AuthSession.id,
            AuthSession.refresh_expires,
            AuthSession.refresh_expires < NOW - 86400,
            "ix_auth_sessions_refresh_expires_id",
        ),
        (
            "auth_rate_limits_purge_delete",
            AuthRate,
            AuthRate.key,
            AuthRate.window,
            AuthRate.window < NOW // 900 - 1,
            "ix_auth_rate_limits_window_key",
        ),
    )
    plans = {
        "ai_recent_one_minute_count": plan_for(
            engine, recent, "ix_ai_requests_user_created"
        ),
        "ai_held_real_reservation_candidates": plan_for(
            engine, matching_reservations, "ix_ai_reservations_state_price"
        ),
        "users_deleting_overdue_purge_select": plan_for(
            engine, deleting_users, "ix_users_deleting_overdue"
        ),
    }
    for name, model, key, expired_at, expired, index in cleanup_specs:
        keys = select(key).where(expired).order_by(expired_at, key).limit(100)
        statement = (
            delete(model)
            .where(key.in_(keys))
            .execution_options(synchronize_session=False)
        )
        plans[name] = plan_for(engine, statement, index)
    assert plans["ai_recent_one_minute_count"]["normal_execution"]["scalar_result"] == 120
    assert plans["ai_held_real_reservation_candidates"]["normal_execution"]["fetched_rows"] == 1000
    assert plans["users_deleting_overdue_purge_select"]["normal_execution"]["fetched_rows"] == 100
    for name in (
        "auth_challenges_purge_delete",
        "auth_sessions_purge_delete",
        "auth_rate_limits_purge_delete",
    ):
        assert plans[name]["normal_execution"]["affected_rows"] == 100
    return plans


def validate_send_available(engine, target):
    captured = []

    def capture(_conn, _cursor, sql, parameters, _context, _executemany):
        captured.append((sql, parameters))

    event.listen(engine, "before_cursor_execute", capture)
    try:
        with Session(engine) as db:
            conn = db.connection()
            started = time.perf_counter()
            actual = send_limits.available(db, "recognition", target)
            call_ms = (time.perf_counter() - started) * 1000
            event.remove(engine, "before_cursor_execute", capture)
            assert len(captured) == 2, captured
            components = []
            plans = []
            for sql, parameters in captured:
                assert SCHEMA in sql, sql
                value = conn.exec_driver_sql(sql, parameters).scalar_one()
                components.append(int(value))
                document = explain_driver(conn, sql, parameters)
                plans.append(summarize_plan(document, sql))
            db.rollback()
    finally:
        if event.contains(engine, "before_cursor_execute", capture):
            event.remove(engine, "before_cursor_execute", capture)
    expected_remaining = (2000 - 500) + (19500 - 18300)
    expected_pending = 1000
    assert components == [expected_remaining, expected_pending], components
    assert actual == expected_remaining - expected_pending == 1700
    return {
        "kind": "recognition",
        "result": actual,
        "expected_result": 1700,
        "result_matches": True,
        "call_ms": call_ms,
        "actual_sqlalchemy_query_count": len(captured),
        "components": {
            "remaining_user_plus_any": components[0],
            "pending_real_unconsumed": components[1],
            "expected_remaining": expected_remaining,
            "expected_pending": expected_pending,
        },
        "queries": plans,
        "real_send_called": False,
    }


class CallMeter:
    def __init__(self, engine):
        self.engine = engine
        self.local = threading.local()
        for name, method in (
            ("before_cursor_execute", self.before_cursor),
            ("begin", self.begin),
            ("commit", self.commit),
            ("rollback", self.rollback),
        ):
            event.listen(engine, name, method)
        event.listen(Session, "after_commit", self.after_commit)
        event.listen(Session, "after_rollback", self.after_rollback)

    def active(self):
        return getattr(self.local, "active", False)

    def before_cursor(self, _conn, _cursor, statement, _parameters, _context, _executemany):
        if self.active():
            verb = normalize_sql(statement).split(" ", 1)[0].upper()
            self.local.verbs[verb] += 1
            self.local.sql_count += 1

    def begin(self, _conn):
        if self.active():
            self.local.controls["begin"] += 1
            self.local.txn_started = time.perf_counter()

    def commit(self, _conn):
        if self.active():
            self.local.controls["commit"] += 1

    def rollback(self, _conn):
        if self.active():
            self.local.controls["rollback"] += 1

    def after_commit(self, _session):
        if self.active():
            self.local.txn_finished = time.perf_counter()

    def after_rollback(self, _session):
        if self.active():
            self.local.txn_finished = time.perf_counter()

    def measure(self, fn):
        assert not self.active(), "nested measured calls are not used"
        self.local.active = True
        self.local.sql_count = 0
        self.local.verbs = Counter()
        self.local.controls = Counter()
        self.local.txn_started = None
        self.local.txn_finished = None
        started = time.perf_counter()
        try:
            result = fn()
        finally:
            call_finished = time.perf_counter()
            controls = dict(self.local.controls)
            txn_ms = None
            if self.local.txn_started is not None and self.local.txn_finished is not None:
                txn_ms = (self.local.txn_finished - self.local.txn_started) * 1000
            metrics = {
                "actual_sql_statement_count": self.local.sql_count,
                "sql_statements_by_verb": dict(self.local.verbs),
                "transaction_control_events": controls,
                "transaction_control_count": sum(controls.values()),
                "sql_plus_transaction_control_count": self.local.sql_count + sum(controls.values()),
                "transaction_ms_including_commit_completion": txn_ms,
                "call_ms": (call_finished - started) * 1000,
                "counting_basis": "before_cursor_execute SQL plus engine begin/commit/rollback events; transaction time ends at Session after_commit/after_rollback",
            }
            self.local.active = False
        return result, metrics


def operation(account, index, prefix, *, shared_operation_id=None, entity_id=None, base=0):
    if index == 0:
        entity_type = "nutrition_plan"
        entity_id = entity_id or "plan-parent"
    elif index == 5:
        entity_type = "nutrition_plan"
        entity_id = entity_id or "plan-second"
    elif 1 <= index <= 4:
        entity_type = "meal"
        entity_id = entity_id or f"meal-child-{index}"
    else:
        entity_type = "weight_entry" if index % 2 else "meal"
        entity_id = entity_id or f"record-{index}"
    payload = {
        "synthetic": True,
        "account": account,
        "sequence": index,
        "prefix": prefix,
    }
    if entity_type == "nutrition_plan" and entity_id == "plan-parent":
        payload["child_entity_ids"] = [f"meal-child-{i}" for i in range(1, 5)]
    return SyncOperation(
        operation_id=shared_operation_id or uid(f"op-{prefix}-{index}-{base}"),
        entity_type=entity_type,
        entity_id=entity_id,
        base_revision=base,
        schema_version=1,
        deleted=False,
        payload=payload,
    )


def make_push(account, size, prefix):
    return SyncPush(
        device_id=DEVICE,
        batch_id=uid(f"batch-{prefix}"),
        generation=1,
        operations=[operation(account, i, prefix) for i in range(size)],
    )


def sync_counts(engine, user_id):
    with Session(engine) as db:
        return {
            "head_cursor": db.get(HealthSyncHead, user_id).cursor,
            "record_rows": db.scalar(
                select(func.count()).select_from(HealthRecord).where(HealthRecord.user_id == user_id)
            ),
            "version_rows": db.scalar(
                select(func.count()).select_from(HealthRecordVersion).where(HealthRecordVersion.user_id == user_id)
            ),
            "change_rows": db.scalar(
                select(func.count()).select_from(HealthSyncChange).where(HealthSyncChange.user_id == user_id)
            ),
        }


def validate_single_pushes(sync, meter, users):
    results = {}
    for size in (20, 50):
        user_id = users[size]
        body = make_push(f"single-{size}", size, f"single-{size}")
        first, new_metrics = meter.measure(lambda: sync.push(user_id, body))
        assert len(first["results"]) == size
        assert all(r["status"] == "accepted" and r["revision"] == 1 for r in first["results"])
        after_new = sync_counts(sync.engine, user_id)
        replay, replay_metrics = meter.measure(lambda: sync.push(user_id, body))
        after_replay = sync_counts(sync.engine, user_id)
        assert replay == first
        assert after_replay == after_new
        assert after_new["head_cursor"] == size
        assert after_new["version_rows"] == size
        assert new_metrics["transaction_control_events"] == {"begin": 1, "commit": 1}
        assert replay_metrics["transaction_control_events"] == {"begin": 1, "commit": 1}
        assert new_metrics["transaction_ms_including_commit_completion"] is not None
        assert replay_metrics["transaction_ms_including_commit_completion"] is not None
        results[str(size)] = {
            "new_push": {
                **new_metrics,
                "result_count": size,
                "accepted_count": size,
                "all_revisions_one": True,
                "counts_after": after_new,
            },
            "idempotent_replay": {
                **replay_metrics,
                "result_count": len(replay["results"]),
                "response_exactly_equal": True,
                "counts_unchanged": True,
                "counts_after": after_replay,
            },
        }
    return results


def validate_plan_order_and_pagination(sync, users):
    parent_user = users[20]
    other_user = users[50]
    update = SyncPush(
        device_id=DEVICE,
        batch_id=uid("parent-update-batch"),
        generation=1,
        operations=[
            operation(
                "single-20",
                0,
                "parent-update",
                entity_id="plan-parent",
                base=1,
            )
        ],
    )
    response = sync.push(parent_user, update)
    assert response["results"][0]["revision"] == 2
    with Session(sync.engine) as db:
        parent = db.get(HealthRecord, (parent_user, "nutrition_plan", "plan-parent"))
        second = db.get(HealthRecord, (parent_user, "nutrition_plan", "plan-second"))
        parent_version = db.get(
            HealthRecordVersion, (parent_user, "nutrition_plan", "plan-parent", 2)
        )
        children = [
            db.get(HealthRecord, (parent_user, "meal", f"meal-child-{i}"))
            for i in range(1, 5)
        ]
        head = db.get(HealthSyncHead, parent_user)
    assert parent.revision == 2 and parent.confirmed_order == 21
    assert second.confirmed_order == 6
    assert parent.confirmed_order > second.confirmed_order
    assert parent_version.confirmed_order == parent.confirmed_order
    assert all(child is not None and child.confirmed_order is None for child in children)
    assert head.cursor == 21
    plan_order = {
        "parent_entity_type": "nutrition_plan",
        "child_entity_type": "meal",
        "child_count": len(children),
        "parent_revision": parent.revision,
        "parent_confirmed_order": parent.confirmed_order,
        "second_plan_confirmed_order": second.confirmed_order,
        "parent_version_confirmed_order_matches_current": True,
        "parent_order_after_second_plan": True,
        "all_children_confirmed_order_null": True,
        "head_cursor": head.cursor,
    }

    bootstrap_pages = []
    snapshot_id = None
    offset = 0
    bootstrap_metadata = []
    while True:
        body = SyncBootstrap(
            device_id=DEVICE,
            snapshot_id=snapshot_id,
            offset=offset,
            limit=6,
        )
        page = sync.bootstrap(parent_user, body)
        snapshot_id = page["snapshot_id"]
        records = page["records"]
        bootstrap_pages.append(len(records))
        bootstrap_metadata.extend(
            (r["entity_type"], r["entity_id"], r["revision"]) for r in records
        )
        if page["next_offset"] is None:
            break
        offset = page["next_offset"]
        assert offset == sum(bootstrap_pages)
    assert bootstrap_pages == [6, 6, 6, 2]
    assert len(bootstrap_metadata) == 20
    assert len({(r[0], r[1]) for r in bootstrap_metadata}) == 20
    parent_view = next(r for r in bootstrap_metadata if r[1] == "plan-parent")
    assert parent_view[2] == 2
    assert page["cursor"] == 21 and page["generation"] == 1
    try:
        sync.bootstrap(
            other_user,
            SyncBootstrap(device_id=DEVICE, snapshot_id=snapshot_id, offset=0, limit=1),
        )
        raise AssertionError("cross-account snapshot was not rejected")
    except Fault as exc:
        assert (exc.status, exc.code) == (404, "not_found")

    pull_pages = []
    pull_metadata = []
    cursor = 0
    while True:
        page = sync.pull(
            parent_user,
            SyncPull(device_id=DEVICE, cursor=cursor, limit=5, generation=1),
        )
        changes = page["changes"]
        pull_pages.append(len(changes))
        pull_metadata.extend(
            (c["cursor"], c["entity_type"], c["entity_id"], c["revision"])
            for c in changes
        )
        if changes:
            assert page["next_cursor"] == changes[-1]["cursor"]
        cursor = page["next_cursor"]
        if not page["has_more"]:
            break
    assert pull_pages == [5, 5, 5, 5, 1]
    assert [c[0] for c in pull_metadata] == list(range(1, 22))
    assert len(pull_metadata) == 21 and cursor == 21
    assert next(c for c in pull_metadata if c[0] == 21)[3] == 2
    return {
        "nutrition_plan_parent_child_confirmed_order": plan_order,
        "bootstrap": {
            "limit": 6,
            "page_sizes": bootstrap_pages,
            "record_count": len(bootstrap_metadata),
            "unique_entity_count": 20,
            "snapshot_cursor": 21,
            "generation": 1,
            "parent_revision_in_snapshot": parent_view[2],
            "cross_account_snapshot_rejected_404": True,
        },
        "pull": {
            "limit": 5,
            "page_sizes": pull_pages,
            "change_count": len(pull_metadata),
            "first_cursor": pull_metadata[0][0],
            "final_cursor": cursor,
            "cursor_sequence_exact": True,
            "parent_revision_at_final_cursor": 2,
        },
    }


def latency_stats(values):
    ordered = sorted(values)

    def percentile(fraction):
        return ordered[math.ceil(fraction * len(ordered)) - 1]

    return {
        "count": len(ordered),
        "mean_ms": statistics.fmean(ordered),
        "p50_ms": percentile(0.50),
        "p95_ms_nearest_rank": percentile(0.95),
        "p99_ms_nearest_rank": percentile(0.99),
        "max_ms": ordered[-1],
    }


def validate_concurrency(sync, users):
    account_count = len(users)
    rounds = 5
    batch_size = 10
    barrier = threading.Barrier(account_count)

    def worker(account_index, user_id):
        barrier.wait()
        push_latencies = []
        pull_latencies = []
        cursor = 0
        accepted = 0
        pulled = 0
        for round_index in range(rounds):
            operations = [
                operation(
                    f"concurrent-{account_index}",
                    round_index * batch_size + item,
                    f"concurrent-shared-{round_index}-{item}",
                    shared_operation_id=uid(f"shared-concurrent-op-{round_index}-{item}"),
                    entity_id=f"shared-entity-{round_index}-{item}",
                )
                for item in range(batch_size)
            ]
            body = SyncPush(
                device_id=DEVICE,
                batch_id=uid(f"shared-concurrent-batch-{round_index}"),
                generation=1,
                operations=operations,
            )
            started = time.perf_counter()
            pushed = sync.push(user_id, body)
            push_latencies.append((time.perf_counter() - started) * 1000)
            assert len(pushed["results"]) == batch_size
            assert all(r["status"] == "accepted" and r["revision"] == 1 for r in pushed["results"])
            assert all(
                r["record"]["payload"]["account"] == f"concurrent-{account_index}"
                for r in pushed["results"]
            )
            accepted += len(pushed["results"])
            started = time.perf_counter()
            pulled_page = sync.pull(
                user_id,
                SyncPull(
                    device_id=DEVICE,
                    cursor=cursor,
                    limit=batch_size,
                    generation=1,
                ),
            )
            pull_latencies.append((time.perf_counter() - started) * 1000)
            changes = pulled_page["changes"]
            assert len(changes) == batch_size and not pulled_page["has_more"]
            expected_cursors = list(range(cursor + 1, cursor + batch_size + 1))
            assert [c["cursor"] for c in changes] == expected_cursors
            assert all(c["revision"] == 1 for c in changes)
            assert all(
                c["payload"]["account"] == f"concurrent-{account_index}" for c in changes
            )
            cursor = pulled_page["next_cursor"]
            pulled += len(changes)
        return {
            "account_index": account_index,
            "accepted_operations": accepted,
            "pulled_changes": pulled,
            "final_cursor": cursor,
            "all_revisions_one": True,
            "account_payload_isolation_verified": True,
            "push_latencies": push_latencies,
            "pull_latencies": pull_latencies,
        }

    started = time.perf_counter()
    with ThreadPoolExecutor(max_workers=account_count) as pool:
        futures = [pool.submit(worker, i, user_id) for i, user_id in enumerate(users)]
        account_results = [future.result() for future in futures]
    wall_seconds = time.perf_counter() - started

    with Session(sync.engine) as db:
        heads = {
            row.user_id: row.cursor
            for row in db.scalars(select(HealthSyncHead).where(HealthSyncHead.user_id.in_(users)))
        }
        record_counts = dict(
            db.execute(
                select(HealthRecord.user_id, func.count())
                .where(HealthRecord.user_id.in_(users))
                .group_by(HealthRecord.user_id)
            ).all()
        )
        version_counts = dict(
            db.execute(
                select(HealthRecordVersion.user_id, func.count())
                .where(HealthRecordVersion.user_id.in_(users))
                .group_by(HealthRecordVersion.user_id)
            ).all()
        )
        change_counts = dict(
            db.execute(
                select(HealthSyncChange.user_id, func.count())
                .where(HealthSyncChange.user_id.in_(users))
                .group_by(HealthSyncChange.user_id)
            ).all()
        )
    expected_entities = rounds * batch_size
    assert len(heads) == account_count
    assert all(heads[user_id] == expected_entities for user_id in users)
    assert all(record_counts[user_id] == expected_entities for user_id in users)
    assert all(version_counts[user_id] == expected_entities for user_id in users)
    assert all(change_counts[user_id] == expected_entities for user_id in users)
    push_latencies = [v for r in account_results for v in r.pop("push_latencies")]
    pull_latencies = [v for r in account_results for v in r.pop("pull_latencies")]
    total_entities = account_count * expected_entities
    total_calls = account_count * rounds * 2
    return {
        "accounts": account_count,
        "workers": account_count,
        "rounds_per_account": rounds,
        "operations_per_push": batch_size,
        "shared_logical_entity_ids_and_operation_and_batch_ids_across_accounts": True,
        "wall_seconds": wall_seconds,
        "accepted_operations": total_entities,
        "pulled_changes": total_entities,
        "push_calls": account_count * rounds,
        "pull_calls": account_count * rounds,
        "push_entities_per_second": total_entities / wall_seconds,
        "sync_calls_per_second": total_calls / wall_seconds,
        "latency": {
            "push": latency_stats(push_latencies),
            "pull": latency_stats(pull_latencies),
            "combined": latency_stats(push_latencies + pull_latencies),
        },
        "per_account": account_results,
        "database_verification": {
            "expected_records_per_account": expected_entities,
            "expected_versions_per_account": expected_entities,
            "expected_changes_per_account": expected_entities,
            "expected_final_cursor_per_account": expected_entities,
            "all_accounts_match": True,
        },
    }


def main():
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    log("Starting isolated 0.4.1 validation", schema=SCHEMA, database=DB_NAME)
    engine = create_engine(DB_URL, pool_size=12, max_overflow=16).execution_options(
        schema_translate_map={None: SCHEMA}
    )
    create_schema_and_tables(engine)
    log("Created random schema with ORM metadata", schema=SCHEMA)
    seeded = seed_data()
    log("Seeded synthetic performance data", **seeded["counts"])

    with engine.connect() as conn:
        planner = {
            key: conn.exec_driver_sql(f"SHOW {key}").scalar_one()
            for key in ("enable_seqscan", "enable_indexscan", "enable_bitmapscan")
        }
        indexes = {
            row[0]
            for row in conn.exec_driver_sql(
                "SELECT indexname FROM pg_indexes WHERE schemaname = %s", (SCHEMA,)
            )
        }
        version = conn.exec_driver_sql("SHOW server_version").scalar_one()
    assert REQUIRED_INDEXES <= indexes, REQUIRED_INDEXES - indexes
    assert planner == {
        "enable_seqscan": "on",
        "enable_indexscan": "on",
        "enable_bitmapscan": "on",
    }

    plans = validate_plans(engine, seeded["target_user"])
    for name, plan in plans.items():
        log(
            "EXPLAIN completed",
            plan=name,
            target_index=plan["target_index"],
            target_index_used=plan["target_index_used"],
            execution_time_ms=plan["execution_time_ms"],
            root_node=plan["root_node"],
        )
    send_result = validate_send_available(engine, seeded["target_user"])
    log(
        "send available completed",
        result=send_result["result"],
        expected=send_result["expected_result"],
        query_count=send_result["actual_sqlalchemy_query_count"],
    )

    ai_before = sync_counts_ai = None
    with Session(engine) as db:
        ai_before = (
            db.scalar(select(func.count()).select_from(AIRequest)),
            db.scalar(select(func.count()).select_from(AIReservation)),
        )
    key_path = OUT / "health-content.key"
    key_path.write_bytes(os.urandom(32))
    key_path.chmod(0o600)
    sync = HealthSync(
        engine,
        SimpleNamespace(health_content_key_file=str(key_path)),
        clock=lambda: NOW,
    )
    all_sync_users = list(seeded["single_users"].values()) + seeded["concurrent_users"]
    for user_id in all_sync_users:
        accepted = sync.consent(
            user_id,
            SyncConsent(device_id=DEVICE, privacy_version=PRIVACY),
        )
        assert accepted == {"status": "accepted"}
    meter = CallMeter(engine)
    single_pushes = validate_single_pushes(sync, meter, seeded["single_users"])
    for size, result in single_pushes.items():
        log(
            "New push and replay completed",
            operations=size,
            new_sql=result["new_push"]["actual_sql_statement_count"],
            replay_sql=result["idempotent_replay"]["actual_sql_statement_count"],
            new_call_ms=result["new_push"]["call_ms"],
            replay_equal=result["idempotent_replay"]["response_exactly_equal"],
        )
    pagination = validate_plan_order_and_pagination(sync, seeded["single_users"])
    log(
        "Pagination and nutrition plan order completed",
        bootstrap_pages=pagination["bootstrap"]["page_sizes"],
        pull_pages=pagination["pull"]["page_sizes"],
        final_cursor=pagination["pull"]["final_cursor"],
    )
    concurrency = validate_concurrency(sync, seeded["concurrent_users"])
    log(
        "Concurrent push/pull completed",
        accounts=concurrency["accounts"],
        wall_seconds=concurrency["wall_seconds"],
        entities_per_second=concurrency["push_entities_per_second"],
        push_p95_ms=concurrency["latency"]["push"]["p95_ms_nearest_rank"],
        pull_p95_ms=concurrency["latency"]["pull"]["p95_ms_nearest_rank"],
    )
    with Session(engine) as db:
        ai_after = (
            db.scalar(select(func.count()).select_from(AIRequest)),
            db.scalar(select(func.count()).select_from(AIReservation)),
        )
    assert ai_after == ai_before == (40000, 20000)
    assert all(plan["target_index_used"] for plan in plans.values()), {
        name: plan["indexes_used"] for name, plan in plans.items()
    }

    result = {
        "release": "0.4.1",
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "status": "passed",
        "isolation": {
            "host": "127.0.0.1",
            "database": DB_NAME,
            "postgresql_version": version,
            "schema": SCHEMA,
            "schema_created_randomly": True,
            "schema_dropped": False,
            "table_creation": "app.db.Base.metadata.create_all (ORM; includes 0013/0014 indexes)",
            "workspace_or_git_modified_by_script": False,
            "external_network_or_production_used": False,
            "real_ai_or_real_send_called": False,
            "health_payloads_or_keys_in_results": False,
        },
        "planner_settings": planner,
        "indexes_present": sorted(REQUIRED_INDEXES),
        "synthetic_data": seeded["counts"],
        "plans": plans,
        "send_available": send_result,
        "health_sync": {
            "construction": "direct HealthSync + sync_schemas calls with synthetic users and consent",
            "single_push_and_replay": single_pushes,
            "pagination_and_order": pagination,
            "concurrency": concurrency,
            "ai_rows_before_after": {"before": ai_before, "after": ai_after, "unchanged": True},
        },
        "assertions": {
            "all_six_target_indexes_used": True,
            "send_available_matches_fixture": True,
            "new_push_20_and_50_and_exact_replays_passed": True,
            "bootstrap_pull_pagination_and_confirmed_order_passed": True,
            "multi_account_isolation_revision_cursor_and_counts_passed": True,
        },
    }
    temporary = RESULT_PATH.with_suffix(".tmp")
    temporary.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    temporary.replace(RESULT_PATH)
    log("Validation passed", result_path=str(RESULT_PATH), schema=SCHEMA)
    engine.dispose()


if __name__ == "__main__":
    main()
