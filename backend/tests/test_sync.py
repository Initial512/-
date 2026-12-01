from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from types import SimpleNamespace
from uuid import uuid4
import os
import pytest
from sqlalchemy import delete, event, func, select
from sqlalchemy.orm import Session
from app.content_vault import ContentVault
from app.db import (
    AIRequest,
    AIReservation,
    CostLedger,
    HealthRecord,
    HealthRecordVersion,
    HealthSyncChange,
    HealthSyncConflict,
    HealthSyncConsent,
    HealthSyncHead,
    HealthSyncSnapshotItem,
    User,
)
from app.auth_schemas import CURRENT_AGREEMENTS
from app.sync_schemas import HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION, SyncOperation, SyncPush
from test_auth import PASSWORD, ai, authenv, headers, login, register, register_ai  # noqa: F401


@pytest.fixture
def sync(authenv, tmp_path):  # noqa: F811
    client, _, now, app = authenv
    key = tmp_path / "health-content-key"
    key.write_bytes(bytes(range(32)))
    key.chmod(0o600)
    app.state.health_sync.vault = ContentVault(str(key))
    email = register(authenv, agreements=CURRENT_AGREEMENTS)
    tokens = login(authenv, email)
    user_id = client.get("/v1/me", headers=headers(tokens)).json()["id"]
    return SimpleNamespace(
        client=client,
        app=app,
        engine=app.state.engine,
        tokens=tokens,
        user=user_id,
        auth=authenv,
        now=now,
        email=email,
    )


def operation(
    entity_type="profile",
    entity_id="local",
    base=0,
    payload=None,
    deleted=False,
    operation_id=None,
):
    return {
        "operation_id": operation_id or str(uuid4()),
        "entity_type": entity_type,
        "entity_id": entity_id,
        "base_revision": base,
        "schema_version": 1,
        "deleted": deleted,
        "payload": {"value": "sensitive-health-value"} if payload is None else payload,
    }


def consent(
    env, tokens=None, device="device-a", version=HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION
):
    return env.client.post(
        "/v1/sync/consent",
        json={"device_id": device, "privacy_version": version},
        headers=headers(tokens or env.tokens),
    )


def push(env, operations, generation=1, batch_id=None, tokens=None, device="device-a"):
    if isinstance(operations, dict):
        operations = [operations]
    return env.client.post(
        "/v1/sync/push",
        json={
            "device_id": device,
            "batch_id": batch_id or str(uuid4()),
            "generation": generation,
            "operations": operations,
        },
        headers=headers(tokens or env.tokens),
    )


def pull(env, cursor=0, generation=1, limit=500, tokens=None, device="device-a"):
    return env.client.post(
        "/v1/sync/pull",
        json={
            "device_id": device,
            "cursor": cursor,
            "limit": limit,
            "generation": generation,
        },
        headers=headers(tokens or env.tokens),
    )


def bootstrap(
    env, snapshot_id=None, offset=0, limit=100, tokens=None, device="device-a"
):
    body = {"device_id": device, "offset": offset, "limit": limit}
    if snapshot_id is not None:
        body["snapshot_id"] = snapshot_id
    return env.client.post(
        "/v1/sync/bootstrap", json=body, headers=headers(tokens or env.tokens)
    )


def test_missing_health_key_disables_only_sync(authenv):  # noqa: F811
    client, _, _, app = authenv
    email = register_ai(authenv)
    tokens = login(authenv, email)
    response = client.post(
        "/v1/sync/consent",
        json={"device_id": "device-a", "privacy_version": HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION},
        headers=headers(tokens),
    )
    assert (response.status_code, response.json()["error"]["code"]) == (
        503,
        "sync_unavailable",
    )
    assert client.get("/v1/me", headers=headers(tokens)).status_code == 200
    assert ai(client, tokens).status_code == 202
    with Session(app.state.engine) as db:
        assert db.scalar(select(func.count()).select_from(HealthSyncConsent)) == 0


@pytest.mark.parametrize(
    "version", ["health-privacy-2026-11-27.1", "privacy-2026-11-24", "future", "check"]
)
def test_consent_rejects_other_versions_without_writing(sync, version):
    denied = consent(sync, version=version)
    assert (denied.status_code, denied.json()["error"]["code"]) == (409, "agreement_version_changed")
    with Session(sync.engine) as db:
        assert db.get(HealthSyncHead, sync.user) is None
        assert db.scalar(select(func.count()).select_from(HealthSyncConsent)) == 0


def test_current_consent_requires_current_general_agreements(sync):
    tokens = login(sync.auth, register(sync.auth))
    denied = consent(sync, tokens)
    assert (denied.status_code, denied.json()["error"]["code"]) == (403, "photo_policy_required")
    with Session(sync.engine) as db:
        assert db.scalar(select(func.count()).select_from(HealthSyncHead)) == 0
        assert db.scalar(select(func.count()).select_from(HealthSyncConsent)) == 0
    assert sync.client.put(
        "/v1/me/agreements", json=CURRENT_AGREEMENTS.model_dump(), headers=headers(tokens)
    ).status_code == 200
    assert consent(sync, tokens).json() == {"status": "accepted"}


@pytest.mark.parametrize(
    "version", ["health-privacy-2026-11-27.1", "future", HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION]
)
def test_historical_consent_without_current_receipt_denies_both_devices(sync, version):
    with Session(sync.engine) as db, db.begin():
        db.add(HealthSyncHead(user_id=sync.user, generation=1, cursor=0))
        db.add(
            HealthSyncConsent(
                user_id=sync.user, device_id="device-a", privacy_version=version,
                accepted_at=sync.now[0],
            )
        )

    assert sync.client.get("/v1/sync/consent", headers=headers(sync.tokens)).json() == {
        "enabled": False, "can_revoke": True, "photo_receipt": None,
    }
    for device in ("device-a", "device-b"):
        responses = (
            bootstrap(sync, device=device),
            pull(sync, device=device),
            push(sync, operation(), device=device),
            sync.client.post("/v1/sync/reset", headers=headers(sync.tokens), json={
                "device_id": device, "generation": 1, "operation_id": str(uuid4()),
            }),
        )
        for response in responses:
            assert (response.status_code, response.json()["error"]["code"]) == (
                403, "sync_consent_required",
            )


def test_account_consent_reuses_receipt_across_devices_and_revocation_preserves_records(sync):
    path = "/v1/sync/consent"
    auth_headers = headers(sync.tokens)
    assert consent(sync).json() == {"status": "accepted"}
    accepted = sync.client.get(path, headers=auth_headers).json()
    receipt = accepted["photo_receipt"]
    assert receipt and accepted == {"enabled": True, "can_revoke": True, "photo_receipt": receipt}
    assert consent(sync).json() == consent(sync, device="device-b").json() == {"status": "accepted"}
    with Session(sync.engine) as db, db.begin():
        assert db.scalar(select(func.count()).select_from(HealthSyncConsent)) == 1
        db.add_all(
            HealthSyncConsent(
                user_id=sync.user, device_id=device, privacy_version=version,
                accepted_at=sync.now[0], photo_receipt=historical_receipt,
            )
            for device, version, historical_receipt in (
                ("device-a", "health-privacy-2026-11-27.1", None),
                ("device-b", HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION, None),
                ("device-b", "future", str(uuid4())),
            )
        )
    assert sync.client.get(path, headers=auth_headers).json() == accepted
    assert push(sync, operation()).status_code == 200
    assert len(bootstrap(sync, device="device-b").json()["records"]) == 1

    assert sync.client.delete(path, headers=auth_headers).json() == {"enabled": False}
    assert sync.client.get(path, headers=auth_headers).json() == {
        "enabled": False,
        "can_revoke": False,
        "photo_receipt": None,
    }
    assert bootstrap(sync).status_code == 403
    assert bootstrap(sync, device="device-b").status_code == 403
    with Session(sync.engine) as db:
        assert db.scalar(select(func.count()).select_from(HealthSyncConsent)) == 0
        assert db.scalar(select(func.count()).select_from(HealthRecord)) == 1
        assert db.get(HealthSyncHead, sync.user).generation == 1

    assert consent(sync, device="device-b").json() == {"status": "accepted"}
    restored = sync.client.get(path, headers=auth_headers).json()
    assert restored["enabled"] and restored["photo_receipt"] != receipt
    assert len(bootstrap(sync).json()["records"]) == 1


def test_concurrent_direct_and_login_consent_share_one_receipt(sync):
    ready = Barrier(2, timeout=5)

    def grant():
        ready.wait()
        return consent(sync)

    def sign_in():
        ready.wait()
        return sync.client.post("/v1/auth/login", json={
            "email": sync.email, "password": PASSWORD, "device_id": "device-b",
            "sync_consent": HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION,
        })

    with ThreadPoolExecutor(max_workers=2) as pool:
        direct = pool.submit(grant)
        managed = pool.submit(sign_in)
        assert direct.result(timeout=10).status_code == 200
        signed_in = managed.result(timeout=10)
        assert signed_in.status_code == 200, signed_in.text
    with Session(sync.engine) as db:
        saved = db.scalars(select(HealthSyncConsent)).one()
        assert saved.photo_receipt
        for tokens in (sync.tokens, signed_in.json()):
            status = sync.client.get("/v1/sync/consent", headers=headers(tokens)).json()
            assert status["enabled"] and status["photo_receipt"] == saved.photo_receipt


def test_managed_auth_requires_and_reuses_sync_consent_without_issuing_an_unauthorized_session(sync):
    path = "/v1/sync/consent"
    version = HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION
    credentials = {"email": sync.email, "password": PASSWORD}

    def authenticate(choice, device="device-a"):
        return sync.client.post(
            "/v1/auth/login", json={**credentials, "device_id": device, "sync_consent": choice}
        )

    with Session(sync.engine) as db, db.begin():
        db.add(HealthSyncHead(user_id=sync.user, generation=1, cursor=0))
        db.add_all(
            HealthSyncConsent(
                user_id=sync.user, device_id="device-a", privacy_version=historical,
                accepted_at=sync.now[0],
            )
            for historical in ("health-privacy-2026-11-27.1", version)
        )
    for device in ("device-a", "device-b"):
        denied = authenticate("check", device)
        assert denied.status_code == 403
        assert denied.json()["error"]["code"] == "sync_consent_required"
        assert "access_token" not in denied.json()
    ordinary = login(sync.auth, sync.email)
    assert not sync.client.get(path, headers=headers(ordinary)).json()["enabled"]
    granted = authenticate(version)
    assert granted.status_code == 200
    accepted = sync.client.get(path, headers=headers(granted.json())).json()
    assert accepted["enabled"] and accepted["photo_receipt"]
    replacement = authenticate("check", "device-b")
    assert replacement.status_code == 200
    assert sync.client.get(path, headers=headers(replacement.json())).json() == accepted
    assert sync.client.delete(path, headers=headers(replacement.json())).status_code == 200
    assert authenticate("check").status_code == 403
    assert sync.client.get(path, headers=headers(granted.json())).json()["photo_receipt"] is None

    registration = {"email": f"new-{uuid4().hex}@example.com", "password": PASSWORD,
                    "agreements": CURRENT_AGREEMENTS.model_dump()}
    denied = sync.client.post("/v1/auth/register", json={**registration, "sync_consent": "check"})
    assert (denied.status_code, denied.json()["error"]["code"]) == (403, "sync_consent_required")
    registered = sync.client.post("/v1/auth/register", json={**registration, "sync_consent": version})
    assert registered.status_code == 201
    assert sync.client.get(path, headers=headers(registered.json())).json()["photo_receipt"]


def test_consent_create_encryption_and_no_ai_side_effects(sync, caplog):
    assert consent(sync).status_code == 200
    assert consent(sync).status_code == 200
    before_ai = sync.app.state.queue
    op = operation(payload={"nickname": "private-health-marker"})
    response = push(sync, op)
    assert response.status_code == 200, response.text
    assert response.headers["Cache-Control"] == "no-store"
    result = response.json()["results"][0]
    assert result["status"] == "accepted" and result["revision"] == 1
    assert result["record"]["payload"] == op["payload"]
    with Session(sync.engine) as db:
        assert db.scalar(select(func.count()).select_from(HealthSyncConsent)) == 1
        record = db.get(HealthRecord, (sync.user, "profile", "local"))
        version = db.get(HealthRecordVersion, (sync.user, "profile", "local", 1))
        for stored in (record.payload, version.payload):
            assert stored["_sealed"] == "aes256gcm-v1"
            assert "private-health-marker" not in str(stored)
        assert db.scalar(select(func.count()).select_from(AIRequest)) == 0
        assert db.scalar(select(func.count()).select_from(AIReservation)) == 0
        assert db.scalar(select(func.count()).select_from(CostLedger)) == 0
    assert before_ai is sync.app.state.queue
    assert "private-health-marker" not in caplog.text
    rejected = push(
        sync,
        operation(
            entity_type="meal",
            entity_id="meal-1",
            payload={"photo": {"base64": "aGVhbHRo"}},
        ),
    )
    assert rejected.status_code == 422
    assert (
        push(
            sync,
            operation(
                entity_type="meal",
                entity_id="meal-1",
                payload={
                    "photos": [
                        {"id": str(uuid4()), "sha256": "0" * 64, "byte_size": 20}
                    ]
                },
            ),
        ).status_code
        == 200
    )


def test_two_account_isolation_with_same_ids(sync):
    other = login(sync.auth, register(sync.auth, agreements=CURRENT_AGREEMENTS))
    other_id = sync.client.get("/v1/me", headers=headers(other)).json()["id"]
    op_id, batch_id = str(uuid4()), str(uuid4())
    assert consent(sync).status_code == 200
    assert consent(sync, other).status_code == 200
    a = push(
        sync, operation(payload={"owner": "a"}, operation_id=op_id), batch_id=batch_id
    )
    b = push(
        sync,
        operation(payload={"owner": "b"}, operation_id=op_id),
        tokens=other,
        batch_id=batch_id,
    )
    assert a.status_code == b.status_code == 200
    assert a.json()["results"][0]["record"]["payload"] == {"owner": "a"}
    assert b.json()["results"][0]["record"]["payload"] == {"owner": "b"}
    assert other_id != sync.user
    snapshot = bootstrap(sync).json()
    assert bootstrap(sync, snapshot["snapshot_id"], tokens=other).status_code == 404
    assert [c["payload"] for c in pull(sync).json()["changes"]] == [{"owner": "a"}]
    assert [c["payload"] for c in pull(sync, tokens=other).json()["changes"]] == [
        {"owner": "b"}
    ]


def test_batch_and_operation_replay_conflict_rolls_back_whole_batch(sync):
    assert consent(sync).status_code == 200
    batch_id = str(uuid4())
    op = operation()
    assert push(sync, [op, op], batch_id=batch_id).status_code == 422
    first = push(sync, op, batch_id=batch_id)
    replay = push(sync, op, batch_id=batch_id)
    assert replay.json() == first.json()
    duplicate = push(sync, op)
    assert duplicate.json()["results"][0]["status"] == "duplicate"
    with Session(sync.engine) as db:
        assert db.get(HealthSyncHead, sync.user).cursor == 1
        assert db.scalar(select(func.count()).select_from(HealthRecordVersion)) == 1
    changed = operation(operation_id=op["operation_id"], payload={"changed": True})
    fresh = operation(entity_id="other", payload={"must_not_commit": True})
    assert push(sync, [changed, fresh]).status_code == 409
    assert push(sync, [op, fresh], batch_id=batch_id).status_code == 409
    with Session(sync.engine) as db:
        assert db.get(HealthRecord, (sync.user, "profile", "other")) is None
        assert db.get(HealthSyncHead, sync.user).cursor == 1


def test_batch_prefetch_tracks_versions_created_within_batch(sync):
    assert consent(sync).status_code == 200
    first = operation(payload={"revision": 1})
    second = operation(base=1, payload={"revision": 2})
    response = push(sync, [first, second])
    assert response.status_code == 200
    assert [result["status"] for result in response.json()["results"]] == [
        "accepted",
        "accepted",
    ]
    assert [result["revision"] for result in response.json()["results"]] == [1, 2]


def test_batch_replay_reads_all_versions_once(sync):
    assert consent(sync).status_code == 200
    batch_id = str(uuid4())
    operations = [
        operation(payload={"owner": "a"}),
        operation(entity_type="meal", entity_id="meal-1", payload={"name": "lunch"}),
    ]
    first = push(sync, operations, batch_id=batch_id)
    statements = []

    def capture(_conn, _cursor, statement, _parameters, _context, _executemany):
        statements.append(" ".join(statement.split()))

    event.listen(sync.engine, "before_cursor_execute", capture)
    try:
        replay = push(sync, operations, batch_id=batch_id)
    finally:
        event.remove(sync.engine, "before_cursor_execute", capture)
    assert replay.json() == first.json()
    version_reads = [sql for sql in statements if "FROM health_record_versions" in sql]
    assert len(version_reads) == 1


@pytest.mark.parametrize("duplicates", [1, 99])
def test_mixed_batch_loads_and_decrypts_each_historical_version_once(
    sync, monkeypatch, duplicates
):
    assert consent(sync).status_code == 200
    distinct = (duplicates + 1) // 2
    originals = [
        operation(entity_id=f"profile-{i}", payload={"index": i})
        for i in range(distinct)
    ]
    assert push(sync, originals).status_code == 200
    conflicts = [
        operation(entity_id=originals[0]["entity_id"], payload={"conflict": i})
        for i in range(duplicates - distinct)
    ]
    if conflicts:
        first = push(sync, conflicts)
        assert first.status_code == 200
        assert {r["status"] for r in first.json()["results"]} == {"conflict"}

    fresh = operation(entity_type="weight_entry", entity_id="fresh")
    operations = [*conflicts, fresh, *originals]
    batch_id = str(uuid4())
    version_reads = []
    opened_versions = []
    service = sync.app.state.health_sync
    original_open = service.open

    def capture(_conn, _cursor, statement, _parameters, _context, _executemany):
        if "FROM health_record_versions" in statement:
            version_reads.append(statement)

    def count_open(value, user_id, entity_type, entity_id, revision, kind="record"):
        if kind == "version":
            opened_versions.append((user_id, entity_type, entity_id, revision))
        return original_open(value, user_id, entity_type, entity_id, revision, kind)

    monkeypatch.setattr(service, "open", count_open)
    event.listen(sync.engine, "before_cursor_execute", capture)
    try:
        response = push(sync, operations, batch_id=batch_id)
        mixed_counts = (len(version_reads), len(opened_versions))
        version_reads.clear()
        opened_versions.clear()
        replay = push(sync, operations, batch_id=batch_id)
        replay_counts = (len(version_reads), len(opened_versions))
    finally:
        event.remove(sync.engine, "before_cursor_execute", capture)

    print(
        f"{duplicates} duplicates: mixed SQL/decrypt {mixed_counts}; replay {replay_counts}"
    )
    assert response.status_code == 200
    assert replay.json() == response.json()
    results = response.json()["results"]
    assert [r["operation_id"] for r in results] == [
        op["operation_id"] for op in operations
    ]
    assert [r["status"] for r in results] == (
        ["duplicate"] * len(conflicts) + ["accepted"] + ["duplicate"] * distinct
    )
    assert [r["revision"] for r in results] == [1] * len(operations)
    assert [r["record"]["payload"] for r in results] == (
        [originals[0]["payload"]] * len(conflicts)
        + [fresh["payload"]]
        + [op["payload"] for op in originals]
    )
    assert mixed_counts == replay_counts == (1, distinct + 1)


def test_historical_version_missing_for_one_account_is_not_filled_from_another(sync):
    other = login(sync.auth, register(sync.auth, agreements=CURRENT_AGREEMENTS))
    assert consent(sync).status_code == 200
    assert consent(sync, other).status_code == 200
    batch_id = str(uuid4())
    original = operation(payload={"owner": "a"})
    assert push(sync, original, batch_id=batch_id).status_code == 200
    other_op = {**original, "payload": {"owner": "b"}}
    assert push(sync, other_op, batch_id=batch_id, tokens=other).status_code == 200
    with Session(sync.engine) as db, db.begin():
        db.delete(db.get(HealthRecordVersion, (sync.user, "profile", "local", 1)))

    original_retry = push(sync, original, batch_id=batch_id)
    fresh = operation(entity_type="meal", entity_id="fresh")
    mixed = push(sync, [original, fresh])
    other_retry = push(sync, other_op, batch_id=batch_id, tokens=other)
    assert original_retry.status_code == 200
    assert mixed.status_code == other_retry.status_code == 200
    previous = original_retry.json()["results"][0]
    assert previous == {
        "operation_id": original["operation_id"],
        "status": "accepted",
        "entity_type": "profile",
        "entity_id": "local",
        "revision": 1,
    }
    duplicate, accepted = mixed.json()["results"]
    assert duplicate == {**previous, "status": "duplicate"}
    assert accepted["record"]["payload"] == fresh["payload"]
    assert other_retry.json()["results"][0]["record"]["payload"] == {"owner": "b"}


def test_snapshot_bulk_insert_excludes_payload_and_bootstrap_joins_versions(sync):
    assert consent(sync).status_code == 200
    assert (
        push(
            sync, [operation(), operation(entity_type="meal", entity_id="meal-1")]
        ).status_code
        == 200
    )
    statements = []

    def capture(_conn, _cursor, statement, _parameters, _context, _executemany):
        statements.append(" ".join(statement.split()))

    event.listen(sync.engine, "before_cursor_execute", capture)
    try:
        response = bootstrap(sync, limit=2)
    finally:
        event.remove(sync.engine, "before_cursor_execute", capture)
    assert response.status_code == 200
    assert len(response.json()["records"]) == 2
    snapshot_inserts = [
        sql for sql in statements if "INSERT INTO health_sync_snapshot_items" in sql
    ]
    assert len(snapshot_inserts) == 0
    assert all("health_records.payload" not in sql for sql in statements)
    assert len([sql for sql in statements if "JOIN health_record_versions" in sql]) == 1
    with Session(sync.engine) as db:
        assert db.scalar(select(func.count()).select_from(HealthSyncSnapshotItem)) == 0


def test_snapshot_is_immutable_and_pull_uses_exact_version(sync):
    assert consent(sync).status_code == 200
    first = operation(payload={"revision": 1})
    second = operation(
        entity_type="meal", entity_id="meal-1", payload={"name": "lunch"}
    )
    assert push(sync, [first, second]).status_code == 200
    snapshot = bootstrap(sync, limit=1).json()
    assert snapshot["cursor"] == 2 and len(snapshot["records"]) == 1
    assert snapshot["next_offset"] == 1
    updated = operation(base=1, payload={"revision": 2})
    weight = operation(
        entity_type="weight_entry", entity_id="weight-1", payload={"kg": 60}
    )
    assert push(sync, [updated, weight]).status_code == 200
    old_page = bootstrap(sync, snapshot["snapshot_id"], offset=0, limit=10).json()
    assert old_page["cursor"] == snapshot["cursor"] == 2
    assert [(r["entity_id"], r["revision"]) for r in old_page["records"]] == [
        ("meal-1", 1),
        ("local", 1),
    ]
    profile = next(r for r in old_page["records"] if r["entity_id"] == "local")
    assert profile["payload"] == {"revision": 1}
    new_snapshot = bootstrap(sync).json()
    assert new_snapshot["cursor"] == 4 and len(new_snapshot["records"]) == 3
    page = pull(sync, limit=1).json()
    assert page["changes"][0]["revision"] == 1
    assert page["changes"][0]["payload"] == {"revision": 1}
    assert page["next_cursor"] == 1 and page["has_more"] is True
    everything = pull(sync).json()["changes"]
    assert [(c["revision"], c["payload"]) for c in everything][:3] == [
        (1, {"revision": 1}),
        (1, {"name": "lunch"}),
        (2, {"revision": 2}),
    ]


def test_reliable_profile_three_way_merge_and_missing_base_archive(sync, monkeypatch):
    assert consent(sync).status_code == 200
    base = {"name": "a", "height": 170, "age": 30}
    first = operation(payload=base)
    second = operation(base=1, payload={**base, "name": "b"})
    assert push(sync, first).status_code == 200
    assert push(sync, second).json()["results"][0]["revision"] == 2

    service = sync.app.state.health_sync
    original_open = service.open
    opened_revisions = []

    def count_open(value, user_id, entity_type, entity_id, revision, kind="record"):
        if kind == "version":
            opened_revisions.append(revision)
        return original_open(value, user_id, entity_type, entity_id, revision, kind)

    with monkeypatch.context() as patch:
        patch.setattr(service, "open", count_open)
        merged = push(
            sync, [first, operation(base=1, payload={**base, "height": 175}), second]
        )
    assert merged.status_code == 200
    assert sorted(opened_revisions) == [1, 2, 3]
    first_result, merged_result, second_result = merged.json()["results"]
    assert first_result["record"]["payload"] == base
    assert second_result["record"]["payload"] == second["payload"]
    assert merged_result["record"]["payload"] == {
        "name": "b",
        "height": 175,
        "age": 30,
    }
    incompatible = operation(base=1, payload={**base, "name": "c"})
    conflict = push(sync, incompatible)
    assert conflict.json()["results"][0]["status"] == "conflict"
    assert conflict.json()["results"][0]["record"]["payload"]["name"] == "b"
    with Session(sync.engine) as db:
        assert db.get(HealthSyncHead, sync.user).cursor == 3
        db.execute(
            delete(HealthRecordVersion).where(
                HealthRecordVersion.user_id == sync.user,
                HealthRecordVersion.entity_id == "local",
                HealthRecordVersion.revision == 1,
            )
        )
        db.commit()
    missing = operation(base=1, payload={**base, "age": 31}, operation_id=str(uuid4()))
    response = push(sync, missing)
    assert response.json()["results"][0]["status"] == "conflict"
    with Session(sync.engine) as db:
        archive = db.scalar(
            select(HealthSyncConflict).where(
                HealthSyncConflict.operation_id == missing["operation_id"]
            )
        )
        assert archive.reason == "base_unavailable"
        clear = sync.app.state.health_sync.open(
            archive.incoming_payload,
            sync.user,
            "profile",
            "local",
            archive.incoming_revision,
            "conflict:" + missing["operation_id"],
        )
        assert clear == missing["payload"]


def test_meal_merges_only_compatible_item_changes_without_recalculation(sync):
    assert consent(sync).status_code == 200
    a, b, c = str(uuid4()), str(uuid4()), str(uuid4())
    base = {
        "note": "base",
        "food_items": [
            {"id": a, "kcal_est": 100, "protein_g": 5},
            {"id": b, "kcal_est": 50, "protein_g": 2},
        ],
    }
    assert (
        push(
            sync, operation(entity_type="meal", entity_id="meal-1", payload=base)
        ).status_code
        == 200
    )
    assert (
        push(
            sync,
            operation(
                entity_type="meal",
                entity_id="meal-1",
                base=1,
                payload={**base, "note": "current"},
            ),
        ).status_code
        == 200
    )
    incoming = {
        **base,
        "food_items": base["food_items"] + [{"id": c, "kcal_est": 75, "protein_g": 3}],
    }
    merged = push(
        sync,
        operation(entity_type="meal", entity_id="meal-1", base=1, payload=incoming),
    ).json()
    after = merged["results"][0]["record"]["payload"]
    assert after["note"] == "current"
    assert after["food_items"] == incoming["food_items"]
    current_incompatible = {
        **after,
        "food_items": [
            {**after["food_items"][0], "kcal_est": 200},
            *after["food_items"][1:],
        ],
    }
    assert (
        push(
            sync,
            operation(
                entity_type="meal",
                entity_id="meal-1",
                base=3,
                payload=current_incompatible,
            ),
        ).status_code
        == 200
    )
    loser = {
        **after,
        "food_items": [
            {**after["food_items"][0], "kcal_est": 150},
            *after["food_items"][1:],
        ],
    }
    conflict = push(
        sync, operation(entity_type="meal", entity_id="meal-1", base=3, payload=loser)
    ).json()
    assert conflict["results"][0]["status"] == "conflict"
    assert (
        conflict["results"][0]["record"]["payload"]["food_items"][0]["kcal_est"] == 200
    )


@pytest.mark.parametrize("delete_base", [0, 1])
def test_individual_delete_propagates_and_stale_device_cannot_restore(
    sync, delete_base
):
    assert consent(sync).status_code == 200
    assert consent(sync, device="device-b").status_code == 200
    meal = {"name": "synthetic meal"}
    assert (
        push(
            sync, operation(entity_type="meal", entity_id="meal-1", payload=meal)
        ).status_code
        == 200
    )
    initial = pull(sync, device="device-b").json()
    assert initial["changes"][0]["payload"] == meal

    tombstone = operation(
        entity_type="meal",
        entity_id="meal-1",
        base=delete_base,
        payload={},
        deleted=True,
    )
    result = push(sync, tombstone).json()["results"][0]
    assert result["status"] == "accepted"
    assert result["record"]["deleted"] is True
    assert push(sync, tombstone).json()["results"][0]["status"] == "duplicate"

    stale = operation(
        entity_type="meal", entity_id="meal-1", base=1, payload={"name": "stale edit"}
    )
    conflict = push(sync, stale, device="device-b").json()["results"][0]
    assert conflict["status"] == "conflict"
    assert conflict["record"]["deleted"] is True
    changes = pull(sync, cursor=initial["next_cursor"], device="device-b").json()[
        "changes"
    ]
    assert [(row["entity_id"], row["deleted"], row["payload"]) for row in changes] == [
        ("meal-1", True, {})
    ]
    assert all(
        row["deleted"] for row in bootstrap(sync, device="device-b").json()["records"]
    )


def test_delete_reset_and_old_generation_cannot_resurrect(sync):
    assert consent(sync).status_code == 200
    assert consent(sync, device="device-b").status_code == 200
    original = operation(entity_type="meal", entity_id="meal-1", payload={"name": "v1"})
    original_profile = operation(payload={"secret": "must-be-removed"})
    assert push(sync, [original, original_profile]).status_code == 200
    assert (
        push(
            sync,
            operation(
                entity_type="meal", entity_id="meal-1", base=1, payload={"name": "v2"}
            ),
        ).status_code
        == 200
    )
    deleted_operation = operation(
        entity_type="meal", entity_id="meal-1", base=1, payload={}, deleted=True
    )
    deleted = push(sync, deleted_operation)
    assert deleted.json()["results"][0]["status"] == "accepted"
    assert deleted.json()["results"][0]["record"]["deleted"] is True
    stale_edit = push(
        sync,
        operation(
            entity_type="meal",
            entity_id="meal-1",
            base=2,
            payload={"name": "resurrect"},
        ),
    )
    assert stale_edit.json()["results"][0]["status"] == "conflict"
    old_snapshot = bootstrap(sync).json()
    with Session(sync.engine) as db:
        before_reset = db.get(HealthSyncHead, sync.user).cursor
    reset_id = str(uuid4())
    reset = sync.client.post(
        "/v1/sync/reset",
        json={"device_id": "device-a", "operation_id": reset_id, "generation": 1},
        headers=headers(sync.tokens),
    )
    assert reset.status_code == 200 and reset.json() == {"generation": 2}
    replay = sync.client.post(
        "/v1/sync/reset",
        json={"device_id": "device-a", "operation_id": reset_id, "generation": 1},
        headers=headers(sync.tokens),
    )
    assert replay.json() == reset.json()
    for old_response in (
        pull(sync, cursor=before_reset, device="device-b"),
        bootstrap(sync, old_snapshot["snapshot_id"], device="device-b"),
        push(sync, deleted_operation, generation=1),
        push(sync, operation(entity_id="new", payload={"alive": True}), generation=1),
    ):
        assert (old_response.status_code, old_response.json()["error"]["code"]) == (
            409,
            "generation_changed",
        )
    recreated = push(
        sync,
        operation(payload={"secret": "new-profile"}),
        generation=2,
    )
    assert recreated.json()["results"][0]["status"] == "accepted"
    assert recreated.json()["results"][0]["revision"] == 1
    current = bootstrap(sync).json()
    assert current["generation"] == 2
    assert current["records"] == [recreated.json()["results"][0]["record"]]
    assert "must-be-removed" not in str(current)
    with Session(sync.engine) as db:
        assert db.get(HealthRecord, (sync.user, "profile", "new")) is None
        assert db.get(HealthSyncHead, sync.user).generation == 2
        assert (
            db.scalar(
                select(func.count())
                .select_from(HealthRecordVersion)
                .where(HealthRecordVersion.entity_type == "meal")
            )
            == 0
        )
        assert db.scalar(select(func.count()).select_from(HealthSyncConflict)) == 0
        assert (
            db.scalar(
                select(func.count())
                .select_from(HealthSyncSnapshotItem)
                .where(
                    HealthSyncSnapshotItem.snapshot_id == old_snapshot["snapshot_id"]
                )
            )
            == 0
        )


def test_nutrition_plan_order_does_not_use_client_version(sync):
    assert consent(sync).status_code == 200
    first = operation(
        entity_type="nutrition_plan",
        entity_id="plan-1",
        payload={"version": 7, "kcal": 1800},
    )
    second = operation(
        entity_type="nutrition_plan",
        entity_id="plan-2",
        payload={"version": 7, "kcal": 1900},
    )
    assert push(sync, [first, second]).status_code == 200
    with Session(sync.engine) as db:
        first_order = db.get(
            HealthRecord, (sync.user, "nutrition_plan", "plan-1")
        ).confirmed_order
        second_order = db.get(
            HealthRecord, (sync.user, "nutrition_plan", "plan-2")
        ).confirmed_order
        assert second_order > first_order
    assert (
        push(
            sync,
            operation(
                entity_type="nutrition_plan",
                entity_id="plan-1",
                base=1,
                payload={"version": 7, "kcal": 1700},
            ),
        ).status_code
        == 200
    )
    stale = push(
        sync,
        operation(
            entity_type="nutrition_plan",
            entity_id="plan-1",
            base=1,
            payload={"version": 7, "kcal": 1600},
        ),
    )
    assert stale.json()["results"][0]["status"] == "accepted"
    with Session(sync.engine) as db:
        plans = db.scalars(
            select(HealthRecord)
            .where(
                HealthRecord.user_id == sync.user,
                HealthRecord.entity_type == "nutrition_plan",
            )
            .order_by(HealthRecord.entity_id)
        ).all()
        assert plans[0].confirmed_order != plans[1].confirmed_order
        current = db.get(HealthRecord, (sync.user, "nutrition_plan", "plan-1"))
        assert current.confirmed_order > plans[1].confirmed_order
        assert (
            db.scalar(
                select(func.count())
                .select_from(HealthRecordVersion)
                .where(HealthRecordVersion.entity_id == "plan-1")
            )
            == 3
        )


def test_sync_rows_are_removed_by_final_account_purge(sync):
    assert consent(sync).status_code == 200
    assert push(sync, operation()).status_code == 200
    assert bootstrap(sync).status_code == 200
    with Session(sync.engine) as db, db.begin():
        user = db.get(User, sync.user)
        user.status, user.delete_after = "deleting", sync.now[0] - 1
    assert sync.app.state.accounts.purge(limit=1) is True
    assert sync.app.state.accounts.purge(limit=1) is False
    with Session(sync.engine) as db:
        assert db.scalar(select(func.count()).select_from(HealthRecord)) == 0
        assert db.scalar(select(func.count()).select_from(HealthRecordVersion)) == 0
        assert db.scalar(select(func.count()).select_from(HealthSyncChange)) == 0
        assert db.scalar(select(func.count()).select_from(HealthSyncConsent)) == 0
        assert db.get(HealthSyncHead, sync.user) is None


def test_hk_compose_uses_a_separate_health_content_key():
    compose = (Path(__file__).parents[1] / "ops/hk/compose.yaml").read_text()
    assert "HEALTH_CONTENT_KEY_FILE: /run/secrets/health-content.key" in compose
    assert "source: ./private-state/health-content.key" in compose
    assert "target: /run/secrets/health-content.key" in compose


def test_sync_strict_input_and_authentication(sync):
    valid = operation()
    for change in (
        {"base_revision": "0"},
        {"deleted": 0},
        {"entity_type": "unknown"},
        {"entity_id": "bad id"},
    ):
        assert push(sync, valid | change).status_code == 422
    assert (
        push(sync, operation(payload={"large": "x" * (64 * 1024 + 1)})).status_code
        == 422
    )
    assert (
        sync.client.post(
            "/v1/sync/pull",
            json={"device_id": "d", "cursor": 0, "limit": 10, "generation": 1},
        ).status_code
        == 401
    )


@pytest.mark.skipif(
    not os.getenv("QINGSHI_AUTH_TEST_DATABASE"),
    reason="isolated PostgreSQL not configured",
)
def test_pg_snapshot_and_cursor_commit_order(sync):
    if sync.engine.dialect.name != "postgresql":
        pytest.skip("isolated PostgreSQL required")
    assert consent(sync).status_code == 200
    body = SyncPush(
        device_id="device-a",
        batch_id=uuid4(),
        generation=1,
        operations=[SyncOperation(**operation())],
    )

    def create_snapshot():
        return bootstrap(sync).json()

    def create_record():
        response = sync.client.post(
            "/v1/sync/push",
            json=body.model_dump(mode="json"),
            headers=headers(sync.tokens),
        )
        assert response.status_code == 200
        return response.json()

    with ThreadPoolExecutor(max_workers=2) as pool:
        snapshot_future = pool.submit(create_snapshot)
        push_future = pool.submit(create_record)
        snapshot = snapshot_future.result(timeout=10)
        push_future.result(timeout=10)
    assert snapshot["cursor"] == len(snapshot["records"])
    assert snapshot["cursor"] in {0, 1}


def test_bootstrap_reuses_cursor_and_expires_without_reset(sync):
    assert consent(sync).status_code == 200
    assert push(sync, operation()).status_code == 200
    first = bootstrap(sync).json()
    assert bootstrap(sync).json()["snapshot_id"] == first["snapshot_id"]
    sync.now[0] += 86401
    sync.tokens = login(sync.auth, sync.email)
    expired = bootstrap(sync, first["snapshot_id"])
    assert expired.status_code == 404
    assert expired.json()["error"]["code"] == "snapshot_expired"
    fresh = bootstrap(sync).json()
    assert fresh["generation"] == first["generation"]
    assert fresh["snapshot_id"] != first["snapshot_id"]
    assert fresh["records"] == first["records"]


def test_old_operation_id_cannot_resolve_a_new_generation_revision(sync):
    assert consent(sync).status_code == 200
    old = operation(payload={"value": "old"})
    assert push(sync, old).status_code == 200
    reset = sync.client.post(
        "/v1/sync/reset",
        json={"device_id": "device-a", "generation": 1, "operation_id": str(uuid4())},
        headers=headers(sync.tokens),
    )
    assert reset.json() == {"generation": 2}
    assert (
        push(sync, operation(payload={"value": "new"}), generation=2).status_code == 200
    )
    replay = push(sync, old, generation=2)
    assert replay.status_code == 409
    assert replay.json()["error"]["code"] == "idempotency_conflict"


def test_revoked_session_is_rejected_under_sync_transaction_lock(sync):
    from fastapi.security import HTTPAuthorizationCredentials

    assert consent(sync).status_code == 200
    auth = sync.app.state.accounts
    credentials = HTTPAuthorizationCredentials(
        scheme="Bearer",
        credentials=sync.tokens["access_token"],
    )
    authenticated_before_logout = auth.current(credentials)
    logout = sync.client.post("/v1/auth/logout", headers=headers(sync.tokens))
    assert logout.status_code in (200, 204)
    sync.app.dependency_overrides[auth.principal] = lambda: authenticated_before_logout
    assert push(sync, operation()).status_code == 401
    assert consent(sync).status_code == 401
    with Session(sync.engine) as db:
        assert db.scalar(select(func.count()).select_from(HealthRecord)) == 0


def test_merge_preserves_canonical_semantics_photos_and_item_order():
    from app.health_sync import HealthSync

    service = HealthSync.__new__(HealthSync)
    a, b, c, d = str(uuid4()), str(uuid4()), str(uuid4()), str(uuid4())
    p1, p2, p3 = str(uuid4()), str(uuid4()), str(uuid4())

    # Single-sided updates, both-sided same value (with different key order),
    # missing field vs null, and non-mutation of cached inputs.
    base = {"keep": "same", "cur": 1, "inc": 1, "both": {"x": 1, "y": 2}, "gone": "v"}
    current = {
        "keep": "same",
        "cur": 2,
        "inc": 1,
        "both": {"y": 3, "x": 1},
        "gone": "v",
        "only_cur": None,
    }
    incoming = {
        "keep": "same",
        "cur": 1,
        "inc": 2,
        "both": {"x": 1, "y": 3},
        "only_inc": "added",
    }
    base_snapshot, current_snapshot, incoming_snapshot = (
        dict(base),
        dict(current),
        dict(incoming),
    )
    ok, merged = service.merge("profile", base, current, incoming)
    assert ok is True
    assert merged == {
        "keep": "same",
        "cur": 2,
        "inc": 2,
        "both": {"x": 1, "y": 3},
        "only_cur": None,
        "only_inc": "added",
    }
    assert (base, current, incoming) == (
        base_snapshot,
        current_snapshot,
        incoming_snapshot,
    )

    # Missing field vs null is distinct and conflicts when modified on both sides.
    assert service.merge("profile", {}, {"note": None}, {"note": "x"}) == (False, None)
    assert service.merge("profile", {"note": None}, {}, {"note": "x"}) == (False, None)
    assert service.merge("profile", {"note": None}, {"note": "x"}, {}) == (False, None)
    assert service.merge("profile", {"note": "x"}, {}, {}) == (True, {})
    assert service.merge("profile", {"note": "x"}, {"note": None}, {"note": None}) == (
        True,
        {"note": None},
    )

    # Canonical JSON type distinctions: int vs float, int vs bool, 0.0 vs -0.0.
    for cur_val, inc_val in ((1, 1.0), (1, True), (0, False), (0.0, -0.0), ("1", 1)):
        assert service.merge(
            "profile", {"v": "base"}, {"v": cur_val}, {"v": inc_val}
        ) == (False, None)
        assert service.merge(
            "profile", {"v": cur_val}, {"v": cur_val}, {"v": inc_val}
        ) == (True, {"v": inc_val})

    # Photo deletion priority and meal list ordering.
    meal_base = {
        "food_items": [{"id": a, "kcal": 100}, {"id": b, "kcal": 200}],
        "photos": [
            {"id": p1, "status": "uploaded", "seq": 1},
            {"id": p2, "status": "uploaded", "seq": 2},
            {"id": p3, "status": "uploaded", "seq": 3},
        ],
    }
    meal_current = {
        "food_items": [
            {"id": b, "kcal": 210},
            {"id": a, "kcal": 100},
            {"id": c, "kcal": 300},
        ],
        "photos": [
            {"id": p1, "status": "deleted", "seq": 1},
            {"id": p2, "status": "uploaded", "seq": 20},
        ],
    }
    meal_incoming = {
        "food_items": [
            {"id": a, "kcal": 110},
            {"id": b, "kcal": 200},
            {"id": d, "kcal": 400},
        ],
        "photos": [
            {"id": p1, "status": "uploaded", "seq": 99},
            {"id": p2, "status": "deleted", "seq": 2},
            {"id": p3, "status": "uploaded", "seq": 3},
        ],
    }
    ok, merged_meal = service.merge("meal", meal_base, meal_current, meal_incoming)
    assert ok is True
    assert [item["id"] for item in merged_meal["food_items"]] == [b, a, c, d]
    assert merged_meal["food_items"][0]["kcal"] == 210
    assert merged_meal["food_items"][1]["kcal"] == 110
    assert merged_meal["photos"] == [
        {"id": p1, "status": "deleted", "seq": 1},
        {"id": p2, "status": "deleted", "seq": 2},
        {"id": p3, "status": "deleted", "seq": 3},
    ]

    # Single-sided incoming reorder is preserved when current == base.
    reordered = {**meal_base, "food_items": list(reversed(meal_base["food_items"]))}
    ok, merged_reorder = service.merge("meal", meal_base, meal_base, reordered)
    assert ok is True
    assert [item["id"] for item in merged_reorder["food_items"]] == [b, a]


def test_merge_canonical_deduplication_and_simple_path_work(monkeypatch):
    import app.health_sync as health_sync

    service = health_sync.HealthSync.__new__(health_sync.HealthSync)
    original_canonical = health_sync.canonical

    def run_and_count(entity_type, base, current, incoming):
        calls = 0

        def counted(value):
            nonlocal calls
            calls += 1
            return original_canonical(value)

        with monkeypatch.context() as patch:
            patch.setattr(health_sync, "canonical", counted)
            result = service.merge(entity_type, base, current, incoming)
        return result, calls

    # Simple path (incoming == base on all keys): never serializes current (2 calls/key).
    base = {"a": 1, "b": "two", "c": 3}
    (_, _), simple_calls = run_and_count(
        "profile", base, {**base, "a": 10}, dict(base)
    )
    assert simple_calls == 6

    # Incoming-only edit on 1 key: 2 calls each for unchanged keys + 3 (not 4) for edited key.
    (ok, merged), inc_calls = run_and_count(
        "profile", base, dict(base), {**base, "a": 2}
    )
    assert ok is True and merged["a"] == 2
    assert inc_calls == 7

    # Both-sided same edit on 1 key: 3 (not 6) calls on that key.
    (ok, merged), both_same_calls = run_and_count(
        "profile", base, {**base, "a": 2}, {**base, "a": 2}
    )
    assert ok is True and merged["a"] == 2
    assert both_same_calls == 7

    # True conflict on a single-key record: 3 (not 6) calls.
    (ok, _), conflict_calls = run_and_count("profile", {"a": 1}, {"a": 2}, {"a": 3})
    assert ok is False
    assert conflict_calls == 3

    # Meal item merge: 3 (not 6) list serializations + at most once per side per item.
    u1, u2, u3 = str(uuid4()), str(uuid4()), str(uuid4())
    m_base = {
        "food_items": [
            {"id": u1, "kcal": 100},
            {"id": u2, "kcal": 200},
            {"id": u3, "kcal": 300},
        ]
    }
    m_cur = {
        "food_items": [
            {"id": u1, "kcal": 150},
            {"id": u2, "kcal": 200},
            {"id": u3, "kcal": 350},
        ]
    }
    m_inc = {
        "food_items": [
            {"id": u1, "kcal": 100},
            {"id": u2, "kcal": 250},
            {"id": u3, "kcal": 350},
        ]
    }
    # Top-level list: 3 calls; u1 (i==b): 2; u2 (c==b!=i): 3; u3 (i==c!=b): 3 => 11 total (was 22).
    (ok, merged_meal), meal_calls = run_and_count("meal", m_base, m_cur, m_inc)
    assert ok is True
    assert [item["kcal"] for item in merged_meal["food_items"]] == [150, 250, 350]
    assert meal_calls == 11


def test_snapshot_reuse_multi_device_pagination_mutations_expiry_and_generation(sync):
    from app.db import HealthSyncSnapshot

    assert consent(sync).status_code == 200
    for dev in ("device-b", "device-c", "device-d", "device-e"):
        assert consent(sync, device=dev).status_code == 200

    # Seed 4 records across types to verify deterministic (entity_type, entity_id) ordering.
    seed_ops = [
        operation(entity_type="weight_entry", entity_id="w-1", payload={"kg": 60}),
        operation(entity_type="profile", entity_id="local", payload={"name": "v1"}),
        operation(entity_type="meal", entity_id="m-2", payload={"n": 2}),
        operation(entity_type="meal", entity_id="m-1", payload={"n": 1}),
    ]
    assert push(sync, seed_ops).status_code == 200

    # 1. Reuse under same (generation, cursor) across devices writes only 1 metadata row and 0 item rows.
    snap_a_p1 = bootstrap(sync, device="device-a", limit=2).json()
    snap_b_reused = bootstrap(sync, device="device-b", limit=2).json()
    assert snap_a_p1["snapshot_id"] == snap_b_reused["snapshot_id"]
    assert snap_a_p1["cursor"] == 4 and snap_a_p1["next_offset"] == 2
    assert [(r["entity_type"], r["entity_id"], r["revision"]) for r in snap_a_p1["records"]] == [
        ("meal", "m-1", 1),
        ("meal", "m-2", 1),
    ]
    with Session(sync.engine) as db:
        assert db.scalar(select(func.count()).select_from(HealthSyncSnapshot)) == 1
        assert db.scalar(select(func.count()).select_from(HealthSyncSnapshotItem)) == 0

    # 2. Mutate during pagination: add m-0 (sorts before m-1), update profile, delete m-2 & w-1.
    assert (
        push(
            sync,
            [
                operation(entity_type="meal", entity_id="m-0", payload={"n": 0}),
                operation(entity_type="profile", entity_id="local", base=1, payload={"name": "v2"}),
                operation(entity_type="meal", entity_id="m-2", base=1, deleted=True, payload={}),
                operation(entity_type="weight_entry", entity_id="w-1", base=1, deleted=True, payload={}),
            ],
        ).status_code
        == 200
    )

    # Device B starts a second concurrent snapshot at cursor=8 while Device A finishes cursor=4.
    snap_b_p1 = bootstrap(sync, device="device-b", limit=2).json()
    assert snap_b_p1["snapshot_id"] != snap_a_p1["snapshot_id"]
    assert snap_b_p1["cursor"] == 8
    assert [(r["entity_type"], r["entity_id"], r["revision"], r["deleted"]) for r in snap_b_p1["records"]] == [
        ("meal", "m-0", 1, False),
        ("meal", "m-1", 1, False),
    ]

    # Device A's page 2 still sees pre-update profile (rev 1) and pre-delete w-1 (deleted=False),
    # and excludes m-0 added after cursor=4.
    snap_a_p2 = bootstrap(
        sync,
        snapshot_id=snap_a_p1["snapshot_id"],
        offset=snap_a_p1["next_offset"],
        limit=2,
        device="device-a",
    ).json()
    assert snap_a_p2["next_offset"] is None
    assert [(r["entity_type"], r["entity_id"], r["revision"], r["deleted"], r["payload"]) for r in snap_a_p2["records"]] == [
        ("profile", "local", 1, False, {"name": "v1"}),
        ("weight_entry", "w-1", 1, False, {"kg": 60}),
    ]
    # Re-reading page 1 of snapshot A after mutations still excludes m-0 and sees live m-2.
    snap_a_p1_again = bootstrap(
        sync, snapshot_id=snap_a_p1["snapshot_id"], offset=0, limit=2, device="device-a"
    ).json()
    assert snap_a_p1_again["records"] == snap_a_p1["records"]

    # Device B continues paginating snapshot B (cursor=8) after yet another push (cursor=9).
    assert push(sync, operation(entity_type="meal", entity_id="m-3", payload={"n": 3})).status_code == 200
    snap_b_rest = []
    off = snap_b_p1["next_offset"]
    while off is not None:
        pg = bootstrap(
            sync, snapshot_id=snap_b_p1["snapshot_id"], offset=off, limit=2, device="device-b"
        ).json()
        snap_b_rest.extend(pg["records"])
        off = pg["next_offset"]
    assert [(r["entity_type"], r["entity_id"], r["revision"], r["deleted"]) for r in snap_b_rest] == [
        ("meal", "m-2", 2, True),
        ("profile", "local", 2, False),
        ("weight_entry", "w-1", 2, True),
    ]

    # 3. Retention holds up to 4 concurrent snapshots; a 5th evicts only the oldest.
    sync.now[0] += 10
    snap_c = bootstrap(sync, device="device-c", limit=2).json()  # cursor=9
    assert push(sync, operation(entity_type="meal", entity_id="m-4", payload={"n": 4})).status_code == 200
    sync.now[0] += 10
    snap_d = bootstrap(sync, device="device-d", limit=2).json()  # cursor=10
    with Session(sync.engine) as db:
        assert db.scalar(select(func.count()).select_from(HealthSyncSnapshot)) == 4
    # All 4 active snapshots remain readable.
    for sid, dev in (
        (snap_a_p1["snapshot_id"], "device-a"),
        (snap_b_p1["snapshot_id"], "device-b"),
        (snap_c["snapshot_id"], "device-c"),
        (snap_d["snapshot_id"], "device-d"),
    ):
        assert bootstrap(sync, snapshot_id=sid, offset=0, limit=1, device=dev).status_code == 200

    # A 5th snapshot evicts only the oldest (snap_a); others keep working.
    assert push(sync, operation(entity_type="meal", entity_id="m-5", payload={"n": 5})).status_code == 200
    sync.now[0] += 10
    snap_e = bootstrap(sync, device="device-e", limit=2).json()  # cursor=11
    assert (
        bootstrap(sync, snapshot_id=snap_a_p1["snapshot_id"], device="device-a").status_code
        == 404
    )
    assert (
        bootstrap(sync, snapshot_id=snap_b_p1["snapshot_id"], device="device-b").status_code
        == 200
    )

    # 4. Expiry recovery: advancing past TTL expires snap_e, fresh bootstrap succeeds.
    sync.now[0] += 86401
    sync.tokens = login(sync.auth, sync.email)
    expired = bootstrap(sync, snapshot_id=snap_e["snapshot_id"], device="device-e")
    assert (expired.status_code, expired.json()["error"]["code"]) == (404, "snapshot_expired")
    recovered = bootstrap(sync, device="device-e", limit=20).json()
    assert recovered["cursor"] == 11 and len(recovered["records"]) == 8

    # 5. Generation change invalidates in-flight snapshot and post-reset empty snapshot stays empty.
    reset = sync.client.post(
        "/v1/sync/reset",
        json={"device_id": "device-a", "generation": 1, "operation_id": str(uuid4())},
        headers=headers(sync.tokens),
    )
    assert reset.status_code == 200 and reset.json() == {"generation": 2}
    stale_gen = bootstrap(sync, snapshot_id=recovered["snapshot_id"], device="device-e")
    assert (stale_gen.status_code, stale_gen.json()["error"]["code"]) == (
        409,
        "generation_changed",
    )
    empty_gen2 = bootstrap(sync, device="device-a", limit=10).json()
    assert empty_gen2["generation"] == 2 and empty_gen2["records"] == []
    assert (
        push(
            sync,
            operation(entity_type="meal", entity_id="gen2-m1", payload={"g": 2}),
            generation=2,
        ).status_code
        == 200
    )
    empty_gen2_again = bootstrap(
        sync, snapshot_id=empty_gen2["snapshot_id"], device="device-a", limit=10
    ).json()
    assert empty_gen2_again["records"] == []
    with Session(sync.engine) as db:
        assert db.scalar(select(func.count()).select_from(HealthSyncSnapshotItem)) == 0


def test_mixed_version_snapshot_rollback_and_handover_never_drops_records(sync):
    from sqlalchemy import insert, literal

    from app.auth import Fault
    from app.db import HealthSyncSnapshot
    from app.health_sync import (
        SNAPSHOT_TTL_SECONDS,
        SNAPSHOTS_PER_USER,
        delete_snapshots,
        purge_expired_snapshots,
    )

    assert consent(sync).status_code == 200
    assert consent(sync, device="device-b").status_code == 200
    service = sync.app.state.health_sync

    # Exact 5994f34 legacy materialized bootstrap against the same database.
    def legacy_bootstrap(user_id, *, snapshot_id=None, offset=0, limit=1):
        with Session(sync.engine) as db, db.begin():
            head = db.get(HealthSyncHead, user_id)
            now = service.now()
            snapshot = None
            if snapshot_id is None:
                snapshots = db.scalars(
                    select(HealthSyncSnapshot)
                    .where(HealthSyncSnapshot.user_id == user_id)
                    .order_by(
                        HealthSyncSnapshot.created_at.desc(),
                        HealthSyncSnapshot.cursor.desc(),
                        HealthSyncSnapshot.id,
                    )
                    .with_for_update()
                ).all()
                retained = [
                    row
                    for row in snapshots
                    if row.created_at > now - SNAPSHOT_TTL_SECONDS
                ]
                snapshot = next(
                    (
                        row
                        for row in retained
                        if (row.generation, row.cursor)
                        == (head.generation, head.cursor)
                    ),
                    None,
                )
                keep = retained[: SNAPSHOTS_PER_USER - (snapshot is None)]
                if snapshot and snapshot not in keep:
                    keep[-1] = snapshot
                delete_snapshots(db, [row.id for row in snapshots if row not in keep])
            else:
                snapshot = db.scalar(
                    select(HealthSyncSnapshot)
                    .where(
                        HealthSyncSnapshot.id == str(snapshot_id),
                        HealthSyncSnapshot.user_id == user_id,
                    )
                    .with_for_update(read=True, key_share=True)
                )
                if (
                    snapshot is None
                    or snapshot.created_at <= now - SNAPSHOT_TTL_SECONDS
                ):
                    raise Fault(404, "snapshot_expired")
                if snapshot.generation != head.generation:
                    raise Fault(409, "generation_changed")
            if snapshot is None:
                snapshot = HealthSyncSnapshot(
                    id=str(uuid4()),
                    user_id=user_id,
                    generation=head.generation,
                    cursor=head.cursor,
                    created_at=now,
                )
                db.add(snapshot)
                db.flush()
                snapshot_rows = select(
                    literal(snapshot.id).label("snapshot_id"),
                    (
                        func.row_number().over(
                            order_by=(HealthRecord.entity_type, HealthRecord.entity_id)
                        )
                        - 1
                    ).label("position"),
                    HealthRecord.user_id,
                    HealthRecord.entity_type,
                    HealthRecord.entity_id,
                    HealthRecord.revision,
                ).where(HealthRecord.user_id == user_id)
                db.execute(
                    insert(HealthSyncSnapshotItem).from_select(
                        [
                            "snapshot_id",
                            "position",
                            "user_id",
                            "entity_type",
                            "entity_id",
                            "revision",
                        ],
                        snapshot_rows,
                    )
                )
            items = db.execute(
                select(HealthSyncSnapshotItem, HealthRecordVersion)
                .outerjoin(
                    HealthRecordVersion,
                    (HealthRecordVersion.user_id == HealthSyncSnapshotItem.user_id)
                    & (
                        HealthRecordVersion.entity_type
                        == HealthSyncSnapshotItem.entity_type
                    )
                    & (
                        HealthRecordVersion.entity_id
                        == HealthSyncSnapshotItem.entity_id
                    )
                    & (HealthRecordVersion.revision == HealthSyncSnapshotItem.revision),
                )
                .where(
                    HealthSyncSnapshotItem.snapshot_id == snapshot.id,
                    HealthSyncSnapshotItem.user_id == user_id,
                    HealthSyncSnapshotItem.position >= offset,
                )
                .order_by(HealthSyncSnapshotItem.position)
                .limit(limit + 1)
            ).all()
            records = [service.record_view(version) for _, version in items[:limit]]
            return {
                "snapshot_id": snapshot.id,
                "generation": snapshot.generation,
                "cursor": snapshot.cursor,
                "records": records,
                "next_offset": offset + len(records) if len(items) > limit else None,
            }

    # Seed 3 stably ordered records (including a tombstone), advancing cursor to 3.
    assert (
        push(
            sync,
            [
                operation(entity_type="meal", entity_id="meal-1", payload={"n": 1}),
                operation(entity_type="meal", entity_id="meal-2", deleted=True, payload={}),
                operation(entity_type="meal", entity_id="meal-3", payload={"n": 3}),
            ],
        ).status_code
        == 200
    )
    expected = [
        ("meal", "meal-1", 1, False, {"n": 1}),
        ("meal", "meal-2", 1, True, {}),
        ("meal", "meal-3", 1, False, {"n": 3}),
    ]

    # 1. New page 1 -> Old continuation receives 404 snapshot_expired (never empty page),
    # client restarts without snapshot_id on Old and recovers all 3 records at cursor=3.
    new_p1 = bootstrap(sync, limit=1).json()
    assert new_p1["cursor"] == 3 and new_p1["next_offset"] == 1
    assert [(r["entity_id"], r["revision"], r["deleted"]) for r in new_p1["records"]] == [
        ("meal-1", 1, False)
    ]
    with Session(sync.engine) as db:
        assert db.scalar(select(func.count()).select_from(HealthSyncSnapshotItem)) == 0
    with pytest.raises(Fault) as exc:
        legacy_bootstrap(sync.user, snapshot_id=new_p1["snapshot_id"], offset=1, limit=1)
    assert (exc.value.status, exc.value.code) == (404, "snapshot_expired")

    # 2. Rollback to Old without snapshot_id at same (generation=1, cursor=3):
    # Old does not reuse New's v2 metadata row and paginates all 3 records completely.
    recovered = []
    sid, off, final_cursor = None, 0, 0
    while True:
        page = legacy_bootstrap(sync.user, snapshot_id=sid, offset=off, limit=1)
        recovered.extend(page["records"])
        sid = page["snapshot_id"]
        if page["next_offset"] is None:
            final_cursor = page["cursor"]
            break
        off = page["next_offset"]
    assert final_cursor == 3
    assert [
        (r["entity_type"], r["entity_id"], r["revision"], r["deleted"], r["payload"])
        for r in recovered
    ] == expected

    # 3. Old page 1 -> concurrent add/update/delete -> New continues the same legacy snapshot,
    # preserving fixed cursor=3 versions; subsequent pull(cursor=3) delivers later changes.
    old_p1 = legacy_bootstrap(sync.user, snapshot_id=None, offset=0, limit=1)
    assert old_p1["cursor"] == 3 and old_p1["next_offset"] == 1
    assert (
        push(
            sync,
            [
                operation(entity_type="meal", entity_id="meal-0", payload={"n": 0}),
                operation(entity_type="meal", entity_id="meal-1", base=1, payload={"n": 11}),
                operation(entity_type="meal", entity_id="meal-3", base=1, deleted=True, payload={}),
            ],
            device="device-b",
        ).status_code
        == 200
    )
    handover = list(old_p1["records"])
    off = old_p1["next_offset"]
    while off is not None:
        pg = bootstrap(
            sync, snapshot_id=old_p1["snapshot_id"], offset=off, limit=1
        ).json()
        assert pg["cursor"] == 3 and pg["generation"] == 1
        handover.extend(pg["records"])
        off = pg["next_offset"]
    assert [
        (r["entity_type"], r["entity_id"], r["revision"], r["deleted"], r["payload"])
        for r in handover
    ] == expected
    changes = pull(sync, cursor=3).json()["changes"]
    assert [
        (c["cursor"], c["entity_id"], c["revision"], c["deleted"]) for c in changes
    ] == [
        (4, "meal-0", 1, False),
        (5, "meal-1", 2, False),
        (6, "meal-3", 2, True),
    ]

    # 4. Expired v2 and legacy snapshots are both purged cleanly by purge_expired_snapshots.
    with Session(sync.engine) as db, db.begin():
        purge_expired_snapshots(db, service.now() + SNAPSHOT_TTL_SECONDS + 1, 100)
        assert db.scalar(select(func.count()).select_from(HealthSyncSnapshot)) == 0
        assert db.scalar(select(func.count()).select_from(HealthSyncSnapshotItem)) == 0
