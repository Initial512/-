import base64
from concurrent.futures import ThreadPoolExecutor
import hashlib
from io import BytesIO
from random import Random
from uuid import uuid4

import pytest
from PIL import Image
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth_schemas import CURRENT_AGREEMENTS
from app.db import AIRequest, HealthRecord, MealPhotoBackup, MealPhotoChunk
from app.meal_photos import CHUNK_BYTES, PHOTO_CONSENT_VERSION
from test_auth import PASSWORD, authenv, headers, login, register  # noqa: F401
from test_sync import consent, operation, pull, push, sync  # noqa: F401


def call(env, action, body, tokens=None):
    return env.client.post(
        "/v1/sync/photos/" + action, json=body, headers=headers(tokens or env.tokens)
    )


def authorize(env, body):
    assert (
        env.client.put(
            "/v1/me/agreements",
            json=CURRENT_AGREEMENTS.model_dump(),
            headers=headers(env.tokens),
        ).status_code
        == 200
    )
    assert (
        call(
            env,
            "consent",
            {"device_id": body["device_id"], "generation": body["generation"]},
        ).status_code
        == 200
    )


def fixture_photo(env, data):
    assert consent(env).status_code == 200
    body = {
        "device_id": "device-a",
        "generation": 1,
        "meal_id": str(uuid4()),
        "photo_id": str(uuid4()),
        "sha256": hashlib.sha256(data).hexdigest(),
        "byte_size": len(data),
    }
    descriptor = {
        "id": body["photo_id"],
        "meal_id": body["meal_id"],
        "sha256": body["sha256"],
        "byte_size": body["byte_size"],
        "status": "local_saved",
    }
    payload = {"photos": [descriptor], "foods": [{"name": "preserved"}]}
    assert (
        push(env, operation("meal", body["meal_id"], payload=payload)).json()[
            "results"
        ][0]["status"]
        == "accepted"
    )
    return body, descriptor, payload


def upload(env, body, data, offset=0, tokens=None):
    return call(
        env,
        "upload",
        {**body, "offset": offset, "data": base64.b64encode(data).decode()},
        tokens=tokens,
    )


def test_account_photo_receipt_scopes_upload_offline_retry_restore_and_deletion(sync):  # noqa: F811
    data = jpeg(large=True)
    photo, _, _ = fixture_photo(sync, data)
    legacy, _, _ = fixture_photo(sync, jpeg())
    path = "/v1/sync/consent"
    auth = headers(sync.tokens)
    grant = {"device_id": "device-a", "privacy_version": "health-privacy-2026-11-27.2"}
    assert sync.client.post(path, headers=auth, json=grant).status_code == 403
    authorize(sync, legacy)
    assert sync.client.get(path, headers=auth).json()["photo_receipt"] is None
    assert sync.client.post(path, headers=auth, json=grant).status_code == 200
    receipt = sync.client.get(path, headers=auth).json()["photo_receipt"]
    assert receipt
    other = login(sync.auth, sync.email)
    other_auth = headers(other)
    assert sync.client.get(path, headers=other_auth).json()["photo_receipt"] == receipt
    assert sync.client.post(path, headers=other_auth, json={**grant, "device_id": "device-b"}).status_code == 200
    assert sync.client.get(path, headers=auth).json()["photo_receipt"] == receipt
    other_photo = {**photo, "device_id": "device-b"}
    assert upload(sync, other_photo, data[:CHUNK_BYTES], tokens=other).status_code == 403
    scoped_photo = {**other_photo, "consent_receipt": receipt}
    assert upload(sync, scoped_photo, data[:CHUNK_BYTES], tokens=other).json()["offset"] == CHUNK_BYTES
    assert upload(sync, scoped_photo, b"", tokens=other).json()["offset"] == CHUNK_BYTES
    for offset in range(CHUNK_BYTES, len(data), CHUNK_BYTES):
        response = upload(sync, scoped_photo, data[offset : offset + CHUNK_BYTES], offset, other)
        assert response.status_code == 200
    assert response.json()["complete"]
    restored = b"".join(
        base64.b64decode(call(sync, "download", {**photo, "offset": offset}).json()["data"])
        for offset in range(0, len(data), CHUNK_BYTES)
    )
    assert restored == data
    preserved = counts(sync)
    assert sync.client.delete(path, headers=other_auth).status_code == 200
    assert sync.client.get(path, headers=auth).json() == {
        "enabled": False,
        "can_revoke": False,
        "photo_receipt": None,
    }
    signed_in_again = login(sync.auth, sync.email)
    assert sync.client.get(path, headers=headers(signed_in_again)).json()["enabled"] is False
    assert pull(sync, tokens=signed_in_again, device="device-b").status_code == 403
    assert call(sync, "download", {**photo, "offset": 0}).status_code == 403
    assert counts(sync) == preserved
    assert sync.client.post(path, headers=auth, json=grant).status_code == 200
    consent_status = sync.client.get(path, headers=headers(signed_in_again)).json()
    assert consent_status["enabled"] is True
    assert consent_status["photo_receipt"] and consent_status["photo_receipt"] != receipt
    changes = pull(sync, tokens=signed_in_again, device="device-b").json()["changes"]
    assert any(change["entity_id"] == photo["meal_id"] and not change["deleted"] for change in changes)
    restored_after_regrant = b"".join(
        base64.b64decode(
            call(sync, "download", {**other_photo, "offset": offset}, tokens=signed_in_again).json()["data"]
        )
        for offset in range(0, len(data), CHUNK_BYTES)
    )
    assert restored_after_regrant == data
    assert counts(sync) == preserved
    assert upload(sync, scoped_photo, b"", tokens=other).status_code == 403
    assert upload(sync, legacy, jpeg()).status_code == 403
    deletion = operation("meal", photo["meal_id"], base=1, deleted=True)
    assert push(sync, deletion).json()["results"][0]["status"] == "accepted"
    assert call(sync, "download", {**other_photo, "offset": 0}, tokens=other).status_code == 404
    assert counts(sync) == (0, 0)


def counts(env):
    with Session(env.engine) as db:
        return tuple(
            db.scalar(select(func.count()).select_from(model))
            for model in (MealPhotoBackup, MealPhotoChunk)
        )


def jpeg(large=False):
    size = 512 if large else 16
    output = BytesIO()
    Image.frombytes("RGB", (size, size), Random(42).randbytes(size * size * 3)).save(
        output, format="JPEG", quality=100
    )
    return output.getvalue()


def test_upload_rejects_non_image_and_truncated_jpeg(sync):  # noqa: F811
    for data in (b"not an image", jpeg()[:-12]):
        body, _, _ = fixture_photo(sync, data)
        authorize(sync, body)
        assert upload(sync, body, data).status_code == 422
    assert counts(sync) == (0, 0)


def test_photo_quota_includes_unfinished_reservations(sync):  # noqa: F811
    data = jpeg(large=True)
    assert len(data) > CHUNK_BYTES
    sync.app.state.health_sync.cfg.photo_user_bytes = len(data) + len(jpeg()) - 1
    pending, _, _ = fixture_photo(sync, data)
    other, _, _ = fixture_photo(sync, jpeg())
    authorize(sync, pending)
    assert upload(sync, pending, data[:CHUNK_BYTES]).json()["offset"] == CHUNK_BYTES
    assert upload(sync, other, jpeg()).status_code == 429


def test_duplicate_photo_confirmation_is_deduplicated(sync):  # noqa: F811
    data = jpeg()
    body, _, _ = fixture_photo(sync, data)
    authorize(sync, body)
    assert upload(sync, body, data).json()["complete"]
    assert call(sync, "verify", [body] * 25).json() == {"confirmed": [body["photo_id"]]}


def test_photo_backup_requires_distinct_consent_and_resumes_after_lost_receipt(sync):  # noqa: F811
    data = jpeg(large=True)
    body, _, _ = fixture_photo(sync, data)
    assert (
        call(sync, "consent", {"device_id": "device-a", "generation": 1}).status_code
        == 403
    )
    assert (
        sync.client.post(
            "/v1/sync/consent",
            json={"device_id": "device-a", "privacy_version": PHOTO_CONSENT_VERSION},
            headers=headers(sync.tokens),
        ).status_code
        == 403
    )
    assert upload(sync, body, data[:CHUNK_BYTES]).status_code == 403
    authorize(sync, body)
    first = upload(sync, body, data[:CHUNK_BYTES])
    assert first.json()["offset"] == CHUNK_BYTES
    assert first.headers["Cache-Control"] == "no-store"
    assert upload(sync, body, b"").json() == first.json()
    assert upload(sync, body, data[:CHUNK_BYTES]).json() == first.json()
    assert call(sync, "download", {**body, "offset": 0}).status_code == 404
    assert call(sync, "verify", [body]).json() == {"confirmed": []}
    for offset in range(CHUNK_BYTES, len(data), CHUNK_BYTES):
        last = upload(sync, body, data[offset : offset + CHUNK_BYTES], offset)
    assert last.json()["complete"]
    assert call(sync, "verify", [body]).json() == {"confirmed": [body["photo_id"]]}
    assert consent(sync, device="device-b").status_code == 200
    chunks = [
        call(sync, "download", {**body, "device_id": "device-b", "offset": offset})
        for offset in range(0, len(data), CHUNK_BYTES)
    ]
    assert b"".join(base64.b64decode(chunk.json()["data"]) for chunk in chunks) == data
    account_b = login(sync.auth, register(sync.auth))
    assert consent(sync, tokens=account_b).status_code == 200
    assert call(sync, "download", {**body, "offset": 0}, account_b).status_code == 404
    assert call(sync, "verify", [body], account_b).json() == {"confirmed": []}
    with Session(sync.engine) as db:
        assert all(
            chunk.content != data[chunk.offset :]
            for chunk in db.scalars(select(MealPhotoChunk))
        )
        assert db.scalar(select(func.count()).select_from(AIRequest)) == 0


def test_integrity_failure_restarts_partial_object_and_corruption_blocks_cache_confirmation(
    sync,  # noqa: F811
):
    data = jpeg()
    body, _, _ = fixture_photo(sync, data)
    authorize(sync, body)
    failed = upload(sync, body, b"X" * len(data)).json()
    assert failed["offset"] == 0 and not failed["complete"] and counts(sync) == (0, 0)
    assert upload(sync, body, data).json()["complete"]
    with Session(sync.engine) as db, db.begin():
        chunk = db.get(
            MealPhotoChunk, (sync.user, body["meal_id"], body["photo_id"], 0)
        )
        chunk.content = b"bad encrypted data"
    assert call(sync, "verify", [body]).json() == {"confirmed": []}
    assert call(sync, "download", {**body, "offset": 0}).status_code == 503


@pytest.mark.parametrize("whole_meal", [False, True])
def test_cross_device_deletion_purges_bytes_and_fences_stale_upload(sync, whole_meal):  # noqa: F811
    data = jpeg()
    body, descriptor, payload = fixture_photo(sync, data)
    authorize(sync, body)
    assert consent(sync, device="device-b").status_code == 200

    def remove():
        changed = {**payload, "photos": [{**descriptor, "status": "deleted"}]}
        return push(
            sync,
            operation("meal", body["meal_id"], 1, changed, deleted=whole_meal),
            device="device-b",
        )

    assert upload(sync, body, data).json()["complete"]
    removed = remove()
    assert removed.json()["results"][0]["status"] == "accepted"
    version = pull(sync).json()["changes"][-1]
    if whole_meal:
        assert version["deleted"] and counts(sync) == (0, 0)
    else:
        assert version["payload"]["photos"][0]["status"] == "deleted"
        assert version["payload"]["foods"] == payload["foods"]
        stale = push(sync, operation("meal", body["meal_id"], 2, payload)).json()[
            "results"
        ][0]
        assert stale["record"]["payload"]["photos"][0]["status"] == "deleted"
        assert counts(sync) == (1, 0)
    assert upload(sync, body, data).status_code == 404
    assert call(sync, "download", {**body, "offset": 0}).status_code == 404


@pytest.mark.parametrize("reset", [False, True])
def test_account_deletion_and_old_generation_remove_partial_photo_bytes(sync, reset):  # noqa: F811
    data = b"X" * (CHUNK_BYTES + 1)
    body, _, _ = fixture_photo(sync, data)
    authorize(sync, body)
    assert upload(sync, body, data[:CHUNK_BYTES]).json()["offset"] == CHUNK_BYTES
    if reset:
        response = sync.client.post(
            "/v1/sync/reset",
            json={
                "device_id": "device-a",
                "generation": 1,
                "operation_id": str(uuid4()),
            },
            headers=headers(sync.tokens),
        )
        assert response.json()["generation"] == 2
        assert upload(sync, body, data[CHUNK_BYTES:], CHUNK_BYTES).status_code == 409
    else:
        response = sync.client.request(
            "DELETE",
            "/v1/me",
            json={"password": PASSWORD},
            headers=headers(sync.tokens),
        )
        assert response.status_code == 202
        assert upload(sync, body, data[CHUNK_BYTES:], CHUNK_BYTES).status_code == 401
    assert counts(sync) == (0, 0)
    with Session(sync.engine) as db:
        assert db.scalar(select(func.count()).select_from(HealthRecord)) == 0


def test_disk_floor_preserves_existing_reservation(sync, monkeypatch):  # noqa: F811
    from collections import namedtuple

    data = jpeg(large=True)
    body, _, _ = fixture_photo(sync, data)
    authorize(sync, body)
    assert upload(sync, body, data[:CHUNK_BYTES]).json()["offset"] == CHUNK_BYTES
    usage = namedtuple("DiskUsage", "total used free")
    monkeypatch.setattr("app.meal_photos.disk_usage", lambda _: usage(100, 99, 1))
    assert (
        upload(sync, body, data[CHUNK_BYTES : 2 * CHUNK_BYTES], CHUNK_BYTES).status_code
        == 507
    )
    assert upload(sync, body, b"").json()["offset"] == CHUNK_BYTES


def test_pg_concurrent_reservations_do_not_overbook_site(sync):  # noqa: F811
    from threading import Barrier
    from sqlalchemy import event

    if sync.engine.dialect.name != "postgresql":
        pytest.skip("requires PostgreSQL transaction advisory locks")
    data = jpeg(large=True)
    first, _, _ = fixture_photo(sync, data)
    authorize(sync, first)
    second_account = login(sync.auth, register(sync.auth))
    from types import SimpleNamespace

    other = SimpleNamespace(client=sync.client, tokens=second_account)
    second, _, _ = fixture_photo(other, data)
    authorize(other, second)
    sync.app.state.health_sync.cfg.photo_site_bytes = len(data)
    both_allocating = Barrier(2, timeout=5)

    def synchronize(_conn, _cursor, statement, _parameters, _context, _many):
        if "pg_advisory_xact_lock" in statement:
            both_allocating.wait()

    event.listen(sync.engine, "before_cursor_execute", synchronize)
    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            a = pool.submit(upload, sync, first, data[:CHUNK_BYTES])
            b = pool.submit(upload, other, second, data[:CHUNK_BYTES])
            responses = [future.result(timeout=10) for future in (a, b)]
    finally:
        event.remove(sync.engine, "before_cursor_execute", synchronize)
    assert sorted(response.status_code for response in responses) == [200, 507]
    assert counts(sync) == (1, 1)


def test_photo_deletion_survives_unrelated_meal_conflict(sync):  # noqa: F811
    data = jpeg()
    body, descriptor, payload = fixture_photo(sync, data)
    authorize(sync, body)
    assert upload(sync, body, data).json()["complete"]
    competing = {**payload, "meal": {"meal_type": "lunch"}}
    assert (
        push(sync, operation("meal", body["meal_id"], 1, competing)).status_code == 200
    )
    deletion = {
        **payload,
        "meal": {"meal_type": "dinner"},
        "photos": [{**descriptor, "status": "deleted"}],
    }
    result = push(sync, operation("meal", body["meal_id"], 1, deletion)).json()[
        "results"
    ][0]
    assert result["status"] == "conflict"
    assert result["record"]["payload"]["meal"]["meal_type"] == "lunch"
    assert result["record"]["payload"]["photos"][0]["status"] == "deleted"
    assert counts(sync) == (1, 0)
    assert call(sync, "download", {**body, "offset": 0}).status_code == 404


def test_pg_photo_upload_and_delete_wait_on_the_same_owner_lock(sync):  # noqa: F811
    from queue import Queue
    from sqlalchemy import event
    from app.db import User

    if sync.engine.dialect.name != "postgresql":
        pytest.skip("requires PostgreSQL row locks")
    data = jpeg()
    body, descriptor, payload = fixture_photo(sync, data)
    authorize(sync, body)
    assert consent(sync, device="device-b").status_code == 200
    lock_requests = Queue()

    def record_lock_request(_conn, _cursor, statement, _parameters, _context, _many):
        if "FROM users" in statement and "FOR UPDATE" in statement:
            lock_requests.put(statement)

    def remove():
        change = {**payload, "photos": [{**descriptor, "status": "deleted"}]}
        return push(
            sync, operation("meal", body["meal_id"], 1, change), device="device-b"
        )

    with ThreadPoolExecutor(max_workers=2) as pool:
        with Session(sync.engine) as db, db.begin():
            db.scalar(select(User.id).where(User.id == sync.user).with_for_update())
            event.listen(sync.engine, "before_cursor_execute", record_lock_request)
            uploading = pool.submit(upload, sync, body, data)
            deleting = pool.submit(remove)
            try:
                lock_requests.get(timeout=5)
                lock_requests.get(timeout=5)
                assert not uploading.done() and not deleting.done()
            finally:
                event.remove(sync.engine, "before_cursor_execute", record_lock_request)
        assert uploading.result(timeout=10).status_code in (200, 404)
        assert deleting.result(timeout=10).json()["results"][0]["status"] == "accepted"
    assert counts(sync) == (1, 0)
    assert call(sync, "download", {**body, "offset": 0}).status_code == 404
