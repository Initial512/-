"""P1-4 baseline evidence. Run through run.sh against a fresh local cluster."""

import base64
from collections import Counter
from copy import deepcopy
import csv
import hashlib
from importlib.metadata import version as package_version
import json
import math
import os
from pathlib import Path
import platform
import statistics
import subprocess
import sys
from time import perf_counter_ns
from types import SimpleNamespace
from uuid import NAMESPACE_URL, uuid4, uuid5

from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from app.auth import Auth, Fault
from app.db import AuthSession, HealthRecord, HealthRecordVersion, User
from app.health_sync import HEALTH_SYNC_CONSENT_VERSION, HealthSync
from app.sync_schemas import SyncConsent, SyncPull, SyncPush, SyncReset


DEVICE = "p14-lab"
ACCOUNTS = 10
TABLES = ("health_records", "health_record_versions")
CASES = {
    "small": (1_000, 1, 64),
    "meal": (1_000, 1, 64),
    "revisions": (250, 8, 8),
}


def uid(label):
    return str(uuid5(NAMESPACE_URL, f"qingshi/p1-4/{label}"))


def payload_for(entity_type, entity_id, revision):
    stamp = 1795996800000
    if entity_type == "weight_entry":
        return {
            "schema_version": 1,
            "weight": {
                "id": entity_id,
                "weight_kg": 60 + revision / 10,
                "measured_at": stamp,
                "source": "manual",
                "created_at": stamp,
                "updated_at": stamp + revision,
                "deleted_at": None,
            },
        }
    photos = [
        {
            "id": uid(f"{entity_id}/photo/{i}"),
            "meal_id": entity_id,
            "sha256": hashlib.sha256(f"{entity_id}/photo/{i}".encode()).hexdigest(),
            "byte_size": 245000 + i,
            "width": 1280,
            "height": 960,
            "capture_source": "camera",
            "status": "local_saved",
            "created_at": stamp + i,
        }
        for i in range(3)
    ]
    sources = [
        {
            "id": uid(f"{entity_id}/job/{i}"),
            "meal_id": entity_id,
            "photo_id": photo["id"],
            "created_at": stamp,
            "updated_at": stamp,
        }
        for i, photo in enumerate(photos)
    ]
    foods = [
        {
            "id": uid(f"{entity_id}/food/{i}"),
            "meal_id": entity_id,
            "meal_revision": revision,
            "display_name": name,
            "status": "active",
            "kcal_est": 180 + revision,
            "kcal_low": 150,
            "kcal_high": 210,
            "protein_g": 12,
            "fat_g": 3,
            "carbs_g": 20,
            "source_kind": "ai",
            "source_ref": f"synthetic:{sources[i]['id']}",
            "source_version": "synthetic-v1",
            "uncertainty_notes": None,
            "updated_at": stamp + revision,
            "source_photo_id": photo["id"],
            "source_job_id": sources[i]["id"],
            "candidate_index": i,
            "intake_ratio": 1,
        }
        for i, (name, photo) in enumerate(
            zip(("合成米饭", "合成鸡肉", "合成青菜"), photos)
        )
    ]
    return {
        "schema_version": 1,
        "meal": {
            "id": entity_id,
            "client_op_id": uid(f"{entity_id}/client"),
            "captured_at_utc": stamp,
            "local_tz_offset_min": 480,
            "statistics_date": "2026-11-30",
            "meal_type": "lunch",
            "status": "completed",
            "revision": revision,
            "created_at": stamp,
            "updated_at": stamp + revision,
            "deleted_at": None,
            "user_description": "合成餐食",
        },
        "photos": photos,
        "foods": foods,
        "corrections": [],
        "sources": sources,
    }


def seed(sync):
    principals = []
    with Session(sync.engine) as db, db.begin():
        for i in range(ACCOUNTS):
            user_id, session_id = uid(f"user/{i}"), uid(f"session/{i}")
            db.add(
                User(
                    id=user_id,
                    email=f"p14-{i}@example.invalid",
                    password_hash="!synthetic",
                    status="active",
                    created_at=sync.now(),
                )
            )
            db.flush()
            db.add(
                AuthSession(
                    id=session_id,
                    user_id=user_id,
                    family_id=session_id,
                    device_id=DEVICE,
                    access_hash=f"access-{i}",
                    refresh_hash=f"refresh-{i}",
                    access_expires=sync.now() + 3600,
                    refresh_expires=sync.now() + 3600,
                )
            )
            principals.append(
                (SimpleNamespace(id=user_id), SimpleNamespace(id=session_id))
            )
    consent = SyncConsent(device_id=DEVICE, privacy_version=HEALTH_SYNC_CONSENT_VERSION)
    for who in principals:
        assert sync.consent(who, consent) == {"status": "accepted"}
    return principals


def push_request(entity_type, entity_id, revision, generation=1, payload=None):
    operation = {
        "operation_id": uuid4(),
        "entity_type": entity_type,
        "entity_id": entity_id,
        "base_revision": revision - 1,
        "schema_version": 1,
        "deleted": False,
        "payload": payload_for(entity_type, entity_id, revision)
        if payload is None
        else payload,
    }
    return SyncPush(
        device_id=DEVICE,
        generation=generation,
        batch_id=uuid4(),
        operations=[operation],
    )


def workload(sync, principals, case, entities, revisions, phase, seals):
    for revision in range(1, revisions + 1):
        for i in range(entities):
            kind = (
                "meal"
                if case == "meal" or (case == "revisions" and i % 2)
                else "weight_entry"
            )
            entity_id = uid(f"{case}/{phase}/{i}")
            account = (i // 2 if case == "revisions" else i) % len(principals)
            request = push_request(kind, entity_id, revision)
            seals.clear()
            start = perf_counter_ns()
            response = sync.push(principals[account], request)
            push_ns = perf_counter_ns() - start
            (result,) = response["results"]
            assert (result["status"], result["revision"]) == ("accepted", revision)
            assert result["record"]["payload"] == request.operations[0].payload
            assert [purpose for purpose, _ in seals] == ["version", "record"], seals
            yield {
                "case": case,
                "account_index": account,
                "entity_type": kind,
                "entity_id": entity_id,
                "revision": revision,
                "push_ns": push_ns,
                "record_seals": 1,
                "record_seal_ns": seals[1][1],
                "version_seals": 1,
                "version_seal_ns": seals[0][1],
            }


def clear_workload(engine):
    with engine.begin() as db:
        db.execute(
            text("""
            TRUNCATE health_sync_batch_results, health_sync_batches, health_sync_operations,
                health_sync_changes, health_records, health_record_versions
        """)
        )
        db.execute(text("UPDATE health_sync_heads SET cursor = 0"))


def table_stats(db, table):
    physical = (
        db.execute(
            text("""
        SELECT pg_relation_size(oid) AS heap_main_b, pg_table_size(oid) AS table_b,
            pg_indexes_size(oid) AS index_b, pg_total_relation_size(oid) AS total_b,
            pg_total_relation_size(NULLIF(reltoastrelid, 0)) AS toast_total_b,
            pg_relation_size(NULLIF(reltoastrelid, 0)) AS toast_heap_main_b,
            pg_indexes_size(NULLIF(reltoastrelid, 0)) AS toast_index_b
        FROM pg_class WHERE oid = CAST(:name AS regclass)
    """),
            {"name": table},
        )
        .mappings()
        .one()
    )
    logical = (
        db.execute(
            text(f"""
        WITH sizes AS (
            SELECT entity_type, octet_length(decode(payload->>'ciphertext', 'base64')) AS cipher,
                octet_length(payload->>'ciphertext') AS b64,
                octet_length(CAST(payload AS text)) AS envelope
            FROM {table}
        )
        SELECT entity_type, count(*) AS rows,
            min(cipher) AS cipher_min_b, max(cipher) AS cipher_max_b, sum(cipher) AS cipher_sum_b,
            min(b64) AS b64_min_b, max(b64) AS b64_max_b, sum(b64) AS b64_sum_b,
            min(envelope) AS envelope_min_b, max(envelope) AS envelope_max_b,
            sum(envelope) AS envelope_sum_b
        FROM sizes GROUP BY entity_type ORDER BY entity_type
    """)
        )
        .mappings()
        .all()
    )
    return {"physical": dict(physical), "logical": [dict(row) for row in logical]}


def storage(engine):
    with engine.connect() as db:
        tables = {name: table_stats(db, name) for name in TABLES}
        latest_hist = (
            db.execute(
                text("""
            SELECT entity_type, revision, count(*) AS rows
            FROM health_records GROUP BY entity_type, revision ORDER BY entity_type, revision
        """)
            )
            .mappings()
            .all()
        )
        version_hist = (
            db.execute(
                text("""
            SELECT entity_type, revision, count(*) AS rows
            FROM health_record_versions GROUP BY entity_type, revision ORDER BY entity_type, revision
        """)
            )
            .mappings()
            .all()
        )
        pairs = (
            db.execute(
                text("""
            SELECT count(*) AS matched,
                count(*) FILTER (WHERE r.payload->>'ciphertext' <> v.payload->>'ciphertext')
                  AS distinct_ciphertexts
            FROM health_records r
            JOIN health_record_versions v USING (user_id, entity_type, entity_id, revision)
        """)
            )
            .mappings()
            .one()
        )
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as db:
        for name in TABLES:
            db.execute(text(f"VACUUM (ANALYZE) {name}"))
        for name in TABLES:
            tables[name]["after_vacuum_physical"] = table_stats(db, name)["physical"]
    return {
        "tables": tables,
        "current_histogram": [dict(row) for row in latest_hist],
        "version_histogram": [dict(row) for row in version_hist],
        "matched_pairs": dict(pairs),
    }


def quantiles(values):
    ordered = sorted(values)
    return {
        "n": len(values),
        "sum_ns": sum(values),
        "p50_ns": statistics.median(ordered),
        "p95_ns": ordered[math.ceil(len(values) * 0.95) - 1],
    }


def timings(rows):
    return {
        "operations": len(rows),
        "record_seals": sum(row["record_seals"] for row in rows),
        "version_seals": sum(row["version_seals"] for row in rows),
        **{
            key: quantiles([row[key] for row in rows])
            for key in ("push_ns", "record_seal_ns", "version_seal_ns")
        },
        "two_seals_ns": quantiles(
            [row["record_seal_ns"] + row["version_seal_ns"] for row in rows]
        ),
    }


def isolation(sync, principals, samples, temp_dir):
    checks = []

    def opens(subject, test, value, expected, context):
        assert sync.open(value, *context) == expected, (subject, test)
        checks.append(
            {
                "subject": subject,
                "test": test,
                "status": 200,
                "result": "same_plaintext",
            }
        )

    def fails(subject, test, call, status=503, code="content_unavailable"):
        try:
            call()
        except Fault as fault:
            assert (fault.status, fault.code) == (status, code), (subject, test, fault)
            checks.append(
                {"subject": subject, "test": test, "status": status, "result": code}
            )
        else:
            raise AssertionError((subject, test, "unexpected success"))

    for sample in samples:
        kind, entity_id, rev = (
            sample[key] for key in ("entity_type", "entity_id", "revision")
        )
        who = principals[sample["account_index"]]
        user_id = who[0].id
        key = (user_id, kind, entity_id)
        expected = payload_for(kind, entity_id, rev)
        with Session(sync.engine) as db:
            record = db.get(HealthRecord, key)
            version = db.get(HealthRecordVersion, (*key, rev))
            actual = {"record": record.payload, "version": version.payload}
            assert record.revision == rev
        for purpose, other in (("record", "version"), ("version", "record")):
            subject = f"{kind}/{purpose}"
            value = actual[purpose]
            context = [*key, rev, purpose]
            opens(subject, "exact stored envelope", value, expected, context)
            changed = (
                (
                    "account",
                    0,
                    principals[(sample["account_index"] + 1) % ACCOUNTS][0].id,
                ),
                ("entity_type", 1, "profile"),
                ("entity_id", 2, uid("different-entity")),
                ("revision", 3, rev - 1),
                ("purpose", 4, other),
            )
            for field, index, replacement in changed:
                altered = list(context)
                altered[index] = replacement
                fails(subject, field, lambda: sync.open(value, *altered))
            fails(
                subject,
                "swap with other stored envelope",
                lambda: sync.open(actual[other], *context),
            )

    key_path = temp_dir / "other.synthetic-key"
    key_path.touch(mode=0o600)
    key_path.write_bytes(os.urandom(32))
    other_vault = type(sync.vault)(str(key_path))
    fails(
        subject,
        "wrong key identifier",
        lambda: other_vault.open(value, sync.aad(*context)),
    )
    fails(
        subject,
        "wrong key with matching identifier",
        lambda: other_vault.open({**value, "kid": other_vault.kid}, sync.aad(*context)),
    )
    damaged = deepcopy(value)
    cipher = bytearray(base64.b64decode(damaged["ciphertext"]))
    cipher[-1] ^= 1
    damaged["ciphertext"] = base64.b64encode(cipher).decode()
    fails(subject, "changed GCM tag", lambda: sync.open(damaged, *context))
    fails(
        subject,
        "unsealed value",
        lambda: sync.open(expected, *context),
        code="unencrypted_content_blocked",
    )

    small = samples[0]
    who = principals[small["account_index"]]
    kind, entity_id = small["entity_type"], small["entity_id"]
    key = (who[0].id, kind, entity_id)
    with Session(sync.engine) as db:
        old = db.get(HealthRecordVersion, (*key, 1)).payload
    result = sync.reset(
        who, SyncReset(device_id=DEVICE, generation=1, operation_id=uuid4())
    )
    assert result == {"generation": 2}
    with Session(sync.engine) as db:
        assert db.get(HealthRecord, key) is None
        assert db.get(HealthRecordVersion, (*key, 1)) is None
    checks.append(
        {
            "subject": "generation",
            "test": "old rows removed by reset",
            "result": "both_absent",
        }
    )
    historic_pull = SyncPull(device_id=DEVICE, generation=1, cursor=0, limit=8)
    fails(
        "generation",
        "old client fenced",
        lambda: sync.pull(who, historic_pull),
        status=409,
        code="generation_changed",
    )
    new_payload = payload_for(kind, entity_id, 1)
    new_payload["weight"]["weight_kg"] = 61
    result = sync.push(
        who, push_request(kind, entity_id, 1, generation=2, payload=new_payload)
    )
    assert result["results"][0]["record"]["payload"] == new_payload
    fresh = sync.pull(who, SyncPull(device_id=DEVICE, generation=2, cursor=0, limit=8))
    assert [item["payload"] for item in fresh["changes"]] == [new_payload]
    checks.append(
        {
            "subject": "generation",
            "test": "new generation pull after reuse",
            "status": 200,
            "result": "only_new_payload",
        }
    )
    opens(
        "generation",
        "externally retained envelope at reused identity",
        old,
        payload_for(kind, entity_id, 1),
        (*key, 1, "version"),
    )
    return checks


def main(directory, temp_dir):
    engine = create_engine(
        os.environ["DATABASE_URL"],
        pool_pre_ping=True,
        hide_parameters=True,
        connect_args={"connect_timeout": 3},
    )
    with engine.connect() as db:
        config = dict(
            db.execute(
                text("""
            SELECT name, setting FROM pg_settings WHERE name IN (
                'server_version', 'server_encoding', 'block_size', 'fsync', 'synchronous_commit',
                'full_page_writes', 'autovacuum', 'default_toast_compression', 'shared_buffers',
                'TimeZone'
            ) ORDER BY name
        """)
            ).all()
        )
        database = db.execute(text("SELECT version(), current_database()")).one()
        assert database[0].startswith("PostgreSQL") and database[1] == "p14_bench"
        assert db.scalar(text("SELECT count(*) FROM users")) == 0
        migration_head = db.scalar(text("SELECT version_num FROM alembic_version"))
    key_file = temp_dir / "synthetic-key"
    key_file.touch(mode=0o600)
    key_file.write_bytes(os.urandom(32))
    cfg = SimpleNamespace(health_content_key_file=str(key_file))
    auth = Auth(engine, cfg, None)
    sync = HealthSync(engine, cfg, locked_active_user=auth.locked_active_user)
    assert sync.vault and sync.vault.key
    principals = seed(sync)

    seals = []
    seal = sync.seal

    def timed_seal(value, user_id, entity_type, entity_id, revision, kind="record"):
        start = perf_counter_ns()
        envelope = seal(value, user_id, entity_type, entity_id, revision, kind)
        elapsed = perf_counter_ns() - start
        assert envelope["_sealed"] == "aes256gcm-v1"
        seals.append((kind, elapsed))
        return envelope

    sync.seal = timed_seal
    results = {
        "baseline_sha": subprocess.check_output(
            ["git", "rev-parse", "HEAD"], text=True
        ).strip(),
        "postgres": database[0],
        "postgres_settings": config,
        "alembic_head": migration_head,
        "python": platform.python_version(),
        "platform": platform.platform(),
        "dependencies": {
            name: package_version(name)
            for name in ("SQLAlchemy", "psycopg", "cryptography")
        },
        "accounts": ACCOUNTS,
        "operations_per_transaction": 1,
        "cohorts": {},
    }
    with (directory / "writes.csv").open("w", newline="") as raw:
        writer = csv.DictWriter(
            raw,
            fieldnames=[
                "case",
                "account_index",
                "entity_type",
                "entity_id",
                "revision",
                "push_ns",
                "record_seals",
                "record_seal_ns",
                "version_seals",
                "version_seal_ns",
            ],
        )
        writer.writeheader()
        for case, (entities, revisions, warmup_entities) in CASES.items():
            warmup = sum(
                1
                for _ in workload(
                    sync, principals, case, warmup_entities, revisions, "warmup", seals
                )
            )
            clear_workload(engine)
            rows = list(
                workload(sync, principals, case, entities, revisions, "measured", seals)
            )
            writer.writerows(rows)
            footprint = storage(engine)
            assert footprint["matched_pairs"] == {
                "matched": entities,
                "distinct_ciphertexts": entities,
            }
            assert (
                sum(row["rows"] for row in footprint["current_histogram"]) == entities
            )
            assert sum(row["rows"] for row in footprint["version_histogram"]) == len(
                rows
            )
            assert Counter(row["revision"] for row in rows) == {
                r: entities for r in range(1, revisions + 1)
            }
            groups = {"all": timings(rows)}
            for kind in sorted({row["entity_type"] for row in rows}):
                selected = [row for row in rows if row["entity_type"] == kind]
                for label, group in (
                    ("create", [r for r in selected if r["revision"] == 1]),
                    ("update", [r for r in selected if r["revision"] > 1]),
                ):
                    if group:
                        groups[f"{kind}/{label}"] = timings(group)
            results["cohorts"][case] = {
                "entities": entities,
                "revisions_per_entity": revisions,
                "warmup_operations": warmup,
                "timings": groups,
                "storage": footprint,
            }
            if case != "revisions":
                clear_workload(engine)

    sync.seal = seal
    samples = [
        next(row for row in reversed(rows) if row["entity_type"] == kind)
        for kind in ("weight_entry", "meal")
    ]
    results["isolation"] = isolation(sync, principals, samples, temp_dir)
    (directory / "results.json").write_text(
        json.dumps(results, indent=2, ensure_ascii=False) + "\n"
    )
    engine.dispose()


if __name__ == "__main__":
    output, temp_dir = map(Path, sys.argv[1:])
    main(output, temp_dir)
