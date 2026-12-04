import base64
from concurrent.futures import ThreadPoolExecutor
import hashlib
from io import BytesIO
from pathlib import Path
from random import Random
from threading import Event
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import event, func, select
from sqlalchemy.orm import Session

from app.auth_schemas import CURRENT_AGREEMENTS
from app.db import (
    AIRequest,
    HealthRecord,
    HealthSyncConsent,
    MealPhotoBackup,
    MealPhotoChunk,
    PhotoQuota,
)
from app.meal_photos import CHUNK_BYTES, PARTIAL_TTL_SECONDS, PHOTO_CONSENT_VERSION, upload_manifest_cache
from test_auth import PASSWORD, authenv, headers, login, register  # noqa: F401
from test_sync import consent, operation, pull, push, sync  # noqa: F401


def call(env, action, body, tokens=None):
    return env.client.post(
        "/v1/sync/photos/" + action, json=body, headers=headers(tokens or env.tokens)
    )


def fixture_photo(env, data):
    assert consent(env).status_code == 200
    env.photo_receipt = env.client.get(
        "/v1/sync/consent", headers=headers(env.tokens)
    ).json()["photo_receipt"]
    assert env.photo_receipt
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
        {
            "consent_receipt": env.photo_receipt,
            **body,
            "offset": offset,
            "data": base64.b64encode(data).decode(),
        },
        tokens=tokens,
    )


@pytest.mark.parametrize("route", ["pull", "photo-download"])
def test_sqlite_account_deletion_during_sync_authorization(sync, route):  # noqa: F811
    if sync.engine.dialect.name != "sqlite":
        pytest.skip("requires file SQLite with concurrent readers and writers")
    assert Path(sync.engine.url.database).is_file()

    data = jpeg()
    photo, _, _ = fixture_photo(sync, data)
    assert upload(sync, photo, data).json()["complete"]
    auth = headers(sync.tokens)
    if route == "pull":
        path = "/v1/sync/pull"
        body = {"device_id": "device-a", "generation": 1, "cursor": 0, "limit": 1}
    else:
        path = "/v1/sync/photos/download"
        body = {**photo, "offset": 0}

    control = sync.client.post(path, headers=auth, json=body)
    assert control.status_code == 200
    if route == "pull":
        assert control.json()["changes"][0]["entity_id"] == photo["meal_id"]
    else:
        assert base64.b64decode(control.json()["data"]) == data

    reading_head, deletion_committed = Event(), Event()
    reader_connection = None

    def pause_head_read(conn, _cursor, statement, _parameters, _context, _many):
        nonlocal reader_connection
        if (
            statement.startswith("SELECT ")
            and "health_sync_heads.generation" in statement
        ):
            # Pause at the statement that would load the head, after session validation.
            reader_connection = conn.connection.driver_connection
            reading_head.set()
            assert deletion_committed.wait(timeout=10)
        elif statement.startswith("DELETE FROM health_sync_heads"):
            assert conn.connection.driver_connection is not reader_connection

    event.listen(sync.engine, "before_cursor_execute", pause_head_read)
    try:
        with (
            TestClient(sync.app, raise_server_exceptions=False) as reader,
            ThreadPoolExecutor(max_workers=1) as pool,
        ):
            pending = pool.submit(reader.post, path, headers=auth, json=body)
            try:
                assert reading_head.wait(timeout=5)
                deleted = sync.client.request(
                    "DELETE", "/v1/me", headers=auth, json={"password": PASSWORD}
                )
                assert deleted.status_code == 202
            finally:
                deletion_committed.set()
            raced = pending.result(timeout=5)
    finally:
        event.remove(sync.engine, "before_cursor_execute", pause_head_read)

    assert raced.status_code == 403, raced.text
    assert raced.json()["error"]["code"] == "sync_consent_required"
    expired = sync.client.post(path, headers=auth, json=body)
    assert expired.status_code == 401
    assert expired.json()["error"]["code"] == "auth"


def test_account_photo_receipt_scopes_upload_offline_retry_restore_and_deletion(sync):  # noqa: F811
    data = jpeg(large=True)
    photo, _, _ = fixture_photo(sync, data)
    path = "/v1/sync/consent"
    auth = headers(sync.tokens)
    receipt = sync.photo_receipt
    other = login(sync.auth, sync.email)
    other_auth = headers(other)
    assert sync.client.get(path, headers=other_auth).json()["photo_receipt"] == receipt
    assert consent(sync, tokens=other, device="device-b").status_code == 200
    assert sync.client.get(path, headers=auth).json()["photo_receipt"] == receipt
    other_photo = {**photo, "device_id": "device-b"}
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
    assert consent(sync).status_code == 200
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


def quota(env, scope="site", scope_id=""):
    with Session(env.engine) as db:
        row = db.get(PhotoQuota, (scope, scope_id))
        return (
            None
            if row is None
            else (row.object_count, row.byte_size, row.pending_bytes)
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
        assert upload(sync, body, data).status_code == 422
        assert call(sync, "download", {**body, "offset": 0}).status_code == 404
        assert call(sync, "verify", [body]).json() == {"confirmed": []}
    assert counts(sync) == (0, 0)
    assert quota(sync) == (0, 0, 0)


def test_photo_quota_includes_unfinished_reservations(sync):  # noqa: F811
    data = jpeg(large=True)
    assert len(data) > CHUNK_BYTES
    sync.app.state.health_sync.cfg.photo_user_bytes = len(data) + len(jpeg()) - 1
    pending, _, _ = fixture_photo(sync, data)
    other, _, _ = fixture_photo(sync, jpeg())
    assert upload(sync, pending, data[:CHUNK_BYTES]).json()["offset"] == CHUNK_BYTES
    assert upload(sync, other, jpeg()).status_code == 429


def test_photo_allocation_uses_atomic_counters_without_photo_aggregates(sync):  # noqa: F811
    from sqlalchemy import event

    data = jpeg(large=True)
    body, _, _ = fixture_photo(sync, data)
    statements = []

    def capture(_conn, _cursor, statement, _parameters, _context, _many):
        statements.append(" ".join(statement.split()).lower())

    event.listen(sync.engine, "before_cursor_execute", capture)
    try:
        response = upload(sync, body, data[:CHUNK_BYTES])
    finally:
        event.remove(sync.engine, "before_cursor_execute", capture)
    assert response.status_code == 200
    assert any(statement.startswith("update photo_quotas") for statement in statements)
    assert not any("pg_advisory_xact_lock" in statement for statement in statements)
    assert not any(
        "from meal_photo_backups" in statement
        and ("count(" in statement or "sum(" in statement)
        for statement in statements
    )


def test_stale_upload_purge_releases_reservation(sync):  # noqa: F811
    from app.meal_photos import purge_stale_uploads

    data = jpeg(large=True)
    body, _, _ = fixture_photo(sync, data)
    assert upload(sync, body, data[:CHUNK_BYTES]).status_code == 200
    assert quota(sync) == (1, len(data), len(data) - CHUNK_BYTES)
    sync.now[0] += PARTIAL_TTL_SECONDS
    with Session(sync.engine) as db, db.begin():
        assert purge_stale_uploads(db, sync.now[0], 10) is False
    assert counts(sync) == (0, 0)
    assert quota(sync) == (0, 0, 0)


def test_stale_complete_unverified_purge_is_atomic_and_retry_safe(sync, monkeypatch):  # noqa: F811
    from threading import Event
    import app.meal_photos as photos

    data = jpeg()
    body, _, _ = fixture_photo(sync, data)
    validating = Event()
    finish_validation = Event()
    original = photos.validate_jpeg
    calls = 0

    def pause_first(*args):
        nonlocal calls
        calls += 1
        if calls == 1:
            validating.set()
            assert finish_validation.wait(timeout=5)
        return original(*args)

    monkeypatch.setattr(photos, "validate_jpeg", pause_first)
    with ThreadPoolExecutor(max_workers=1) as pool:
        old_upload = pool.submit(upload, sync, body, data)
        assert validating.wait(timeout=5)
        key = (sync.user, body["meal_id"], body["photo_id"])
        with Session(sync.engine) as db, db.begin():
            row = db.get(MealPhotoBackup, key)
            assert row.received == row.byte_size and row.verified_at is None
            row.updated_at = sync.now[0] - PARTIAL_TTL_SECONDS
        with Session(sync.engine) as db, db.begin():
            assert photos.purge_stale_uploads(db, sync.now[0], 10) is False
        assert counts(sync) == (0, 0)
        assert quota(sync) == (0, 0, 0)
        assert quota(sync, "user", sync.user) == (0, 0, 0)
        with Session(sync.engine) as db, db.begin():
            assert photos.purge_stale_uploads(db, sync.now[0], 10) is False
        assert quota(sync) == (0, 0, 0)

        finish_validation.set()
        old_response = old_upload.result(timeout=10)
    assert old_response.status_code == 200
    assert old_response.json()["complete"] is False
    assert old_response.json()["offset"] == 0
    assert counts(sync) == (0, 0)
    assert quota(sync) == (0, 0, 0)

    retry = upload(sync, body, data)
    assert retry.status_code == 200, retry.text
    assert retry.json()["complete"]
    assert counts(sync) == (1, 1)
    assert quota(sync) == (1, len(data), 0)
    assert quota(sync, "user", sync.user) == (1, len(data), 0)
    with Session(sync.engine) as db, db.begin():
        assert photos.purge_stale_uploads(db, sync.now[0], 10) is False
    assert counts(sync) == (1, 1)
    assert quota(sync) == (1, len(data), 0)
    assert call(sync, "verify", [body]).json() == {"confirmed": [body["photo_id"]]}
    assert call(sync, "download", {**body, "offset": 0}).status_code == 200


def test_stale_purge_serializes_with_concurrent_first_chunk_retry(sync, monkeypatch):  # noqa: F811
    from threading import Event
    import app.meal_photos as photos

    data = jpeg()
    body, _, _ = fixture_photo(sync, data)
    with Session(sync.engine) as db, db.begin():
        meal = db.get(HealthRecord, (sync.user, "meal", body["meal_id"]))
        photos.ensure_photo_quota(db, "user", sync.user)
        photos.ensure_photo_quota(db, *photos.PHOTO_SITE)
        db.add(MealPhotoBackup(
            user_id=sync.user,
            meal_id=body["meal_id"],
            photo_id=body["photo_id"],
            sha256=body["sha256"],
            byte_size=len(data),
            received=len(data),
            deleted=False,
            verified_at=None,
            updated_at=sync.now[0] - PARTIAL_TTL_SECONDS,
            upload_id=str(uuid4()),
            generation=meal.generation,
            meal_revision=meal.revision,
        ))
        db.add(MealPhotoChunk(
            user_id=sync.user,
            meal_id=body["meal_id"],
            photo_id=body["photo_id"],
            offset=0,
            content=b"stale-encrypted-chunk",
        ))
        photos.adjust_photo_quota(db, sync.user, objects=1, byte_size=len(data))

    cleanup_locked = Event()
    finish_cleanup = Event()
    retry_started = Event()
    original_release = photos.release_photo

    def pause_release(db, row):
        cleanup_locked.set()
        assert finish_cleanup.wait(timeout=5)
        original_release(db, row)

    def cleanup():
        with Session(sync.engine) as db, db.begin():
            return photos.purge_stale_uploads(db, sync.now[0], 10)

    def retry():
        retry_started.set()
        return upload(sync, body, data)

    monkeypatch.setattr(photos, "release_photo", pause_release)
    with ThreadPoolExecutor(max_workers=2) as pool:
        purging = pool.submit(cleanup)
        assert cleanup_locked.wait(timeout=5)
        retrying = pool.submit(retry)
        assert retry_started.wait(timeout=5)
        finish_cleanup.set()
        assert purging.result(timeout=10) is False
        response = retrying.result(timeout=10)

    assert response.status_code == 200, response.text
    assert response.json()["complete"]
    assert counts(sync) == (1, 1)
    assert quota(sync) == (1, len(data), 0)
    assert quota(sync, "user", sync.user) == (1, len(data), 0)
    with Session(sync.engine) as db, db.begin():
        assert photos.purge_stale_uploads(db, sync.now[0], 10) is False
    assert counts(sync) == (1, 1)
    assert call(sync, "verify", [body]).json() == {"confirmed": [body["photo_id"]]}
    assert call(sync, "download", {**body, "offset": 0}).status_code == 200


def test_duplicate_photo_confirmation_is_deduplicated(sync):  # noqa: F811
    data = jpeg()
    body, _, _ = fixture_photo(sync, data)
    assert upload(sync, body, data).json()["complete"]
    assert call(sync, "verify", [body] * 25).json() == {"confirmed": [body["photo_id"]]}


def test_photo_backup_requires_matching_account_receipt_and_resumes(sync):  # noqa: F811
    data = jpeg(large=True)
    body, _, _ = fixture_photo(sync, data)
    for denied in (
        call(sync, "consent", {"device_id": "device-a", "generation": 1}),
        consent(sync, version=PHOTO_CONSENT_VERSION),
    ):
        assert (denied.status_code, denied.json()["error"]["code"]) == (409, "agreement_version_changed")
    with Session(sync.engine) as db, db.begin():
        assert db.get(HealthSyncConsent, (sync.user, "device-a", PHOTO_CONSENT_VERSION)) is None
        db.add(
            HealthSyncConsent(
                user_id=sync.user, device_id="device-a", privacy_version=PHOTO_CONSENT_VERSION,
                accepted_at=sync.now[0],
            )
        )

    account_b = login(sync.auth, register(sync.auth, agreements=CURRENT_AGREEMENTS))
    assert consent(sync, tokens=account_b).status_code == 200
    other_receipt = sync.client.get("/v1/sync/consent", headers=headers(account_b)).json()["photo_receipt"]
    assert other_receipt and other_receipt != sync.photo_receipt
    for denied in (
        call(sync, "upload", {**body, "offset": 0, "data": base64.b64encode(data[:CHUNK_BYTES]).decode()}),
        upload(sync, {**body, "consent_receipt": other_receipt}, data[:CHUNK_BYTES]),
    ):
        assert (denied.status_code, denied.json()["error"]["code"]) == (403, "photo_consent_required")
    assert counts(sync) == (0, 0)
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
    failed = upload(sync, body, b"X" * len(data)).json()
    assert failed["offset"] == 0 and not failed["complete"] and counts(sync) == (0, 0)
    assert call(sync, "download", {**body, "offset": 0}).status_code == 404
    assert quota(sync) == (0, 0, 0)
    assert upload(sync, body, data).json()["complete"]
    with Session(sync.engine) as db, db.begin():
        chunk = db.get(
            MealPhotoChunk, (sync.user, body["meal_id"], body["photo_id"], 0)
        )
        chunk.content = b"bad encrypted data"
    assert call(sync, "verify", [body]).json() == {"confirmed": []}
    assert call(sync, "download", {**body, "offset": 0}).status_code == 503


def test_final_chunk_corruption_releases_both_quotas_and_allows_photo_retry(sync):  # noqa: F811
    data = jpeg(large=True)
    assert len(data) > CHUNK_BYTES
    body, _, _ = fixture_photo(sync, data)
    key = (sync.user, body["meal_id"], body["photo_id"])
    cache = upload_manifest_cache(sync.engine)
    assert upload(sync, body, data[:CHUNK_BYTES]).status_code == 200
    assert cache.get(key) is not None
    with Session(sync.engine) as db, db.begin():
        chunk = db.get(MealPhotoChunk, (*key, 0))
        corrupted = bytearray(chunk.content)
        corrupted[-1] ^= 1
        assert len(corrupted) == len(chunk.content)
        chunk.content = bytes(corrupted)

    response = None
    for offset in range(CHUNK_BYTES, len(data), CHUNK_BYTES):
        response = upload(sync, body, data[offset : offset + CHUNK_BYTES], offset)
        assert response.status_code == 200, response.text
    assert response is not None
    assert response.json()["offset"] == 0 and not response.json()["complete"]
    assert counts(sync) == (0, 0)
    assert quota(sync) == (0, 0, 0)
    assert quota(sync, "user", sync.user) == (0, 0, 0)
    assert cache.get(key) is None
    assert call(sync, "download", {**body, "offset": 0}).status_code == 404
    assert call(sync, "verify", [body]).json() == {"confirmed": []}

    for offset in range(0, len(data), CHUNK_BYTES):
        retry = upload(sync, body, data[offset : offset + CHUNK_BYTES], offset)
        assert retry.status_code == 200, retry.text
    assert retry.json()["complete"]
    assert counts(sync) == (1, (len(data) + CHUNK_BYTES - 1) // CHUNK_BYTES)
    assert quota(sync) == (1, len(data), 0)
    assert quota(sync, "user", sync.user) == (1, len(data), 0)
    assert call(sync, "verify", [body]).json() == {"confirmed": [body["photo_id"]]}
    assert call(sync, "download", {**body, "offset": 0}).status_code == 200


def test_single_chunk_ciphertext_corruption_releases_quota_and_allows_retry(sync):  # noqa: F811
    output = BytesIO()
    Image.new("RGB", (16, 16), (12, 34, 56)).save(output, format="JPEG", quality=50)
    data = output.getvalue()
    assert len(data) == 631
    body, _, _ = fixture_photo(sync, data)
    key = (sync.user, body["meal_id"], body["photo_id"])
    cache = upload_manifest_cache(sync.engine)
    validating = Event()
    corrupt = Event()
    paused = False
    from sqlalchemy import event

    def pause_before_validation(_conn, _cursor, statement, _parameters, _context, _many):
        nonlocal paused
        normalized = " ".join(statement.lower().split())
        if not paused and normalized.startswith("select") and "from meal_photo_chunks" in normalized:
            paused = True
            validating.set()
            assert corrupt.wait(timeout=5)

    event.listen(sync.engine, "before_cursor_execute", pause_before_validation)
    try:
        with ThreadPoolExecutor(max_workers=1) as pool:
            uploading = pool.submit(upload, sync, body, data)
            assert validating.wait(timeout=5)
            assert cache.get(key) is not None
            with Session(sync.engine) as db, db.begin():
                chunk = db.get(MealPhotoChunk, (*key, 0))
                corrupted = bytearray(chunk.content)
                corrupted[-1] ^= 1
                assert len(corrupted) == len(chunk.content)
                chunk.content = bytes(corrupted)
            corrupt.set()
            response = uploading.result(timeout=10)
    finally:
        event.remove(sync.engine, "before_cursor_execute", pause_before_validation)

    assert response.status_code == 200, response.text
    assert response.json()["offset"] == 0 and not response.json()["complete"]
    assert counts(sync) == (0, 0)
    assert quota(sync) == (0, 0, 0)
    assert quota(sync, "user", sync.user) == (0, 0, 0)
    assert cache.get(key) is None
    for _ in range(2):
        probe = upload(sync, body, b"", len(data))
        assert probe.status_code == 200 and probe.json()["offset"] == 0
        assert quota(sync) == (0, 0, 0)
        assert quota(sync, "user", sync.user) == (0, 0, 0)
    assert call(sync, "download", {**body, "offset": 0}).status_code == 404
    assert call(sync, "verify", [body]).json() == {"confirmed": []}

    retry = upload(sync, body, data, 0)
    assert retry.status_code == 200 and retry.json()["complete"]
    assert counts(sync) == (1, 1)
    assert quota(sync) == (1, len(data), 0)
    assert quota(sync, "user", sync.user) == (1, len(data), 0)
    assert call(sync, "verify", [body]).json() == {"confirmed": [body["photo_id"]]}
    assert call(sync, "download", {**body, "offset": 0}).status_code == 200


@pytest.mark.parametrize("large", [False, True])
def test_temporary_final_chunk_decryption_failure_preserves_retryable_upload(sync, monkeypatch, large):  # noqa: F811
    from app.auth import Fault

    data = jpeg(large=large)
    body, _, _ = fixture_photo(sync, data)
    key = (sync.user, body["meal_id"], body["photo_id"])
    cache = upload_manifest_cache(sync.engine)
    offsets = list(range(0, len(data), CHUNK_BYTES))
    for offset in offsets[:-1]:
        assert upload(sync, body, data[offset : offset + CHUNK_BYTES], offset).status_code == 200
    service = sync.app.state.health_sync
    original = service.vault.open_bytes
    failed = False

    def fail_once(value, context):
        nonlocal failed
        if not failed:
            failed = True
            raise Fault(503, "content_unavailable")
        return original(value, context)

    monkeypatch.setattr(service.vault, "open_bytes", fail_once)
    failed_response = upload(sync, body, data[offsets[-1] :], offsets[-1])
    assert failed_response.status_code == 503
    assert counts(sync) == (1, len(offsets))
    assert quota(sync) == (1, len(data), 0)
    assert quota(sync, "user", sync.user) == (1, len(data), 0)
    assert cache.get(key) is not None
    with Session(sync.engine) as db:
        row = db.get(MealPhotoBackup, key)
        chunks = db.scalars(select(MealPhotoChunk).order_by(MealPhotoChunk.offset)).all()
        assert row.received == len(data) and row.verified_at is None
        retry_identity = (row.upload_id, [chunk.content for chunk in chunks])
    assert call(sync, "download", {**body, "offset": 0}).status_code == 404
    assert call(sync, "verify", [body]).json() == {"confirmed": []}

    monkeypatch.setattr(service.vault, "open_bytes", original)
    retry = upload(sync, body, b"", len(data))
    assert retry.status_code == 200 and retry.json()["complete"]
    with Session(sync.engine) as db:
        row = db.get(MealPhotoBackup, key)
        chunks = db.scalars(select(MealPhotoChunk).order_by(MealPhotoChunk.offset)).all()
        assert (row.upload_id, [chunk.content for chunk in chunks]) == retry_identity
        assert row.verified_at is not None
    assert call(sync, "verify", [body]).json() == {"confirmed": [body["photo_id"]]}
    assert call(sync, "download", {**body, "offset": 0}).status_code == 200


@pytest.mark.parametrize("mode", ["unavailable", "mismatch"])
def test_single_chunk_key_failure_preserves_upload_identity_and_quota(sync, monkeypatch, mode):  # noqa: F811
    data = jpeg()
    body, _, _ = fixture_photo(sync, data)
    key = (sync.user, body["meal_id"], body["photo_id"])
    service = sync.app.state.health_sync
    original = service.vault.open_bytes
    original_key, original_kid = service.vault.key, service.vault.kid

    def fail_with_key_state(value, context):
        if mode == "unavailable":
            service.vault.key = None
        else:
            service.vault.key = hashlib.sha256(b"different-photo-key").digest()
            service.vault.kid = hashlib.sha256(service.vault.key).hexdigest()[:16]
        return original(value, context)

    monkeypatch.setattr(service.vault, "open_bytes", fail_with_key_state)
    failed = upload(sync, body, data)
    assert failed.status_code == 503
    assert counts(sync) == (1, 1)
    assert quota(sync) == (1, len(data), 0)
    assert quota(sync, "user", sync.user) == (1, len(data), 0)
    with Session(sync.engine) as db:
        row = db.get(MealPhotoBackup, key)
        chunks = db.scalars(select(MealPhotoChunk)).all()
        assert row.content_kid == original_kid and row.verified_at is None
        identity = (row.upload_id, [chunk.content for chunk in chunks])

    service.vault.key, service.vault.kid = original_key, original_kid
    monkeypatch.setattr(service.vault, "open_bytes", original)
    retry = upload(sync, body, b"", len(data))
    assert retry.status_code == 200 and retry.json()["complete"]
    with Session(sync.engine) as db:
        row = db.get(MealPhotoBackup, key)
        chunks = db.scalars(select(MealPhotoChunk)).all()
        assert (row.upload_id, [chunk.content for chunk in chunks]) == identity
        assert row.verified_at is not None


def test_stale_corruption_validation_does_not_clean_concurrent_reopened_upload(sync, monkeypatch):  # noqa: F811
    from threading import Event
    import app.meal_photos as photos

    data = jpeg(large=True)
    body, _, _ = fixture_photo(sync, data)
    key = (sync.user, body["meal_id"], body["photo_id"])
    cache = upload_manifest_cache(sync.engine)
    offsets = list(range(0, len(data), CHUNK_BYTES))
    assert upload(sync, body, data[:CHUNK_BYTES]).status_code == 200
    with Session(sync.engine) as db, db.begin():
        chunk = db.get(MealPhotoChunk, (*key, 0))
        corrupted = bytearray(chunk.content)
        corrupted[-1] ^= 1
        chunk.content = bytes(corrupted)
    corrupted = bytes(corrupted)
    for offset in offsets[1:-1]:
        assert upload(sync, body, data[offset : offset + CHUNK_BYTES], offset).status_code == 200

    validating = Event()
    finish_validation = Event()
    service = sync.app.state.health_sync
    original = service.vault.open_bytes
    paused = False

    def pause_corrupted(value, context):
        nonlocal paused
        if value == corrupted and not paused:
            paused = True
            validating.set()
            assert finish_validation.wait(timeout=5)
        return original(value, context)

    monkeypatch.setattr(service.vault, "open_bytes", pause_corrupted)
    with ThreadPoolExecutor(max_workers=1) as pool:
        old_upload = pool.submit(upload, sync, body, data[offsets[-1] :], offsets[-1])
        assert validating.wait(timeout=5)
        try:
            with Session(sync.engine) as db, db.begin():
                row = db.get(MealPhotoBackup, key)
                old_upload_id = row.upload_id
                assert row.received == len(data) and row.verified_at is None
                row.updated_at = sync.now[0] - PARTIAL_TTL_SECONDS
            with Session(sync.engine) as db, db.begin():
                assert photos.purge_stale_uploads(db, sync.now[0], 10) is False
            assert counts(sync) == (0, 0)
            assert quota(sync) == (0, 0, 0)
            assert quota(sync, "user", sync.user) == (0, 0, 0)

            # Simulate a second application process reopening the same photo while this request validates.
            with Session(sync.engine) as db, db.begin():
                meal = db.get(HealthRecord, (sync.user, "meal", body["meal_id"]))
                photos.reserve_photo(db, service.cfg, sync.user, len(data))
                reopened = MealPhotoBackup(
                    user_id=sync.user, meal_id=body["meal_id"], photo_id=body["photo_id"],
                    sha256=body["sha256"], byte_size=len(data), received=CHUNK_BYTES,
                    deleted=False, verified_at=None, updated_at=sync.now[0], upload_id=str(uuid4()),
                    generation=meal.generation, meal_revision=meal.revision,
                )
                db.add(reopened)
                db.add(MealPhotoChunk(
                    user_id=sync.user, meal_id=body["meal_id"], photo_id=body["photo_id"], offset=0,
                    content=service.vault.seal_bytes(
                        data[:CHUNK_BYTES], service.aad(sync.user, "meal_photo", body["meal_id"], 0, body["photo_id"])
                    ),
                ))
                photos.adjust_photo_quota(db, sync.user, pending=-CHUNK_BYTES)
                new_upload_id = reopened.upload_id
                assert new_upload_id != old_upload_id
                new_manifest = (new_upload_id, body["sha256"], len(data), meal.generation, meal.revision)
            cache[key] = new_manifest
        finally:
            finish_validation.set()
        old_response = old_upload.result(timeout=10)

    assert old_response.status_code == 200
    assert old_response.json()["offset"] == 0 and not old_response.json()["complete"]
    assert counts(sync) == (1, 1)
    assert quota(sync) == (1, len(data), len(data) - CHUNK_BYTES)
    assert quota(sync, "user", sync.user) == (1, len(data), len(data) - CHUNK_BYTES)
    assert cache.get(key) == new_manifest
    with Session(sync.engine) as db:
        reopened = db.get(MealPhotoBackup, key)
        assert reopened.upload_id == new_upload_id and reopened.received == CHUNK_BYTES

    monkeypatch.setattr(service.vault, "open_bytes", original)
    for offset in offsets[1:]:
        retry = upload(sync, body, data[offset : offset + CHUNK_BYTES], offset)
        assert retry.status_code == 200, retry.text
    assert retry.json()["complete"]
    assert call(sync, "verify", [body]).json() == {"confirmed": [body["photo_id"]]}
    assert call(sync, "download", {**body, "offset": 0}).status_code == 200


@pytest.mark.parametrize("whole_meal", [False, True])
def test_cross_device_deletion_purges_bytes_and_fences_stale_upload(sync, whole_meal):  # noqa: F811
    data = jpeg()
    body, descriptor, payload = fixture_photo(sync, data)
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
    assert quota(sync) == (0, 0, 0)


@pytest.mark.parametrize("reset", [False, True])
def test_account_deletion_and_old_generation_remove_partial_photo_bytes(sync, reset):  # noqa: F811
    data = b"X" * (CHUNK_BYTES + 1)
    body, _, _ = fixture_photo(sync, data)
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
    assert upload(sync, body, data[:CHUNK_BYTES]).json()["offset"] == CHUNK_BYTES
    usage = namedtuple("DiskUsage", "total used free")
    monkeypatch.setattr("app.meal_photos.disk_usage", lambda _: usage(100, 99, 1))
    assert (
        upload(sync, body, data[CHUNK_BYTES : 2 * CHUNK_BYTES], CHUNK_BYTES).status_code
        == 507
    )
    assert upload(sync, body, b"").json()["offset"] == CHUNK_BYTES


def test_concurrent_reservations_do_not_overbook_site(sync):  # noqa: F811
    from threading import Barrier
    from sqlalchemy import event

    data = jpeg(large=True)
    first, _, _ = fixture_photo(sync, data)
    second_account = login(sync.auth, register(sync.auth, agreements=CURRENT_AGREEMENTS))
    from types import SimpleNamespace

    other = SimpleNamespace(client=sync.client, tokens=second_account)
    second, _, _ = fixture_photo(other, data)
    sync.app.state.health_sync.cfg.photo_site_bytes = len(data)
    is_pg = sync.engine.dialect.name == "postgresql"
    # Alembic seeds this singleton; commit it before forcing both requests onto
    # the conditional update instead of serializing on first-use upsert.
    with Session(sync.engine) as db, db.begin():
        db.add(
            PhotoQuota(
                scope="site",
                scope_id="",
                object_count=0,
                byte_size=0,
                pending_bytes=0,
            )
        )
    both_allocating = Barrier(2, timeout=5) if is_pg else None
    site_updates = []

    def synchronize(_conn, _cursor, statement, parameters, _context, _many):
        values = parameters.values() if isinstance(parameters, dict) else parameters
        if (
            "UPDATE photo_quotas" in statement
            and "photo_quotas.object_count <" in statement
            and "site" in values
        ):
            site_updates.append(statement)
            both_allocating.wait()

    if is_pg:
        event.listen(sync.engine, "before_cursor_execute", synchronize)
    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            a = pool.submit(upload, sync, first, data[:CHUNK_BYTES])
            b = pool.submit(upload, other, second, data[:CHUNK_BYTES])
            responses = [future.result(timeout=10) for future in (a, b)]
    finally:
        if is_pg:
            event.remove(sync.engine, "before_cursor_execute", synchronize)
    if is_pg:
        assert len(site_updates) == 2
    assert sorted(response.status_code for response in responses) == [200, 507]
    assert counts(sync) == (1, 1)
    assert quota(sync) == (1, len(data), len(data) - CHUNK_BYTES)


def test_user_reservation_quota_boundary_is_exact(sync):  # noqa: F811
    data = jpeg(large=True)
    first, _, _ = fixture_photo(sync, data)
    second, _, _ = fixture_photo(sync, data)
    sync.app.state.health_sync.cfg.photo_user_bytes = len(data)
    assert upload(sync, first, data[:CHUNK_BYTES]).status_code == 200
    rejected = upload(sync, second, data[:CHUNK_BYTES])
    assert rejected.status_code == 429
    assert rejected.json()["error"]["code"] == "photo_quota_exceeded"
    assert counts(sync) == (1, 1)
    assert quota(sync) == (1, len(data), len(data) - CHUNK_BYTES)
    assert quota(sync, "user", sync.user) == quota(sync)


def test_photo_deletion_survives_unrelated_meal_conflict(sync):  # noqa: F811
    data = jpeg()
    body, descriptor, payload = fixture_photo(sync, data)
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


def test_photo_nutrition_deletion_survives_conflict_and_stale_write(sync):  # noqa: F811
    assert consent(sync).status_code == 200
    meal_id, removed_id, other_id = (str(uuid4()) for _ in range(3))
    first, second, historical = (str(uuid4()) for _ in range(3))
    photos = [
        {"id": photo_id, "meal_id": meal_id, "status": "local_saved"}
        for photo_id in (removed_id, other_id)
    ]
    foods = [
        {
            "id": food_id,
            "meal_id": meal_id,
            "meal_revision": revision,
            "source_photo_id": photo_id,
            "status": status,
            "kcal_est": kcal,
        }
        for food_id, revision, photo_id, status, kcal in (
            (first, 2, removed_id, "active", 195),
            (second, 2, other_id, "active", 80),
            (historical, 1, removed_id, "deleted", 195),
        )
    ]
    corrections = [
        {
            "id": str(uuid4()),
            "meal_id": meal_id,
            "food_id": food_id,
            "linked_revision": 2,
        }
        for food_id in (historical, second, None)
    ]
    initial = {
        "photo_removal_blocked": False,
        "meal": {"id": meal_id, "revision": 2, "meal_type": "早餐"},
        "photos": photos,
        "foods": foods,
        "corrections": corrections,
    }

    def write(revision, payload):
        return push(sync, operation("meal", meal_id, revision, payload)).json()[
            "results"
        ][0]

    assert write(0, initial)["status"] == "accepted"
    newer = {**initial, "meal": {**initial["meal"], "meal_type": "午餐"}}
    assert write(1, newer)["status"] == "accepted"
    deletion = {
        **initial,
        "meal": {**initial["meal"], "meal_type": "晚餐"},
        "photos": [
            {**photos[0], "status": "deleted", "nutrition_deleted": True},
            photos[1],
        ],
        "foods": [{**foods[0], "status": "deleted"}, *foods[1:]],
        "corrections": corrections[1:],
    }
    conflict = write(1, deletion)
    assert conflict["status"] == "conflict"
    assert conflict["record"]["payload"]["meal"]["meal_type"] == "午餐"

    def assert_removed(payload):
        assert payload["photos"] == deletion["photos"]
        assert (
            sum(
                food["kcal_est"]
                for food in payload["foods"]
                if food["status"] == "active"
            )
            == 80
        )
        assert payload["corrections"] == corrections[1:]

    assert_removed(conflict["record"]["payload"])
    # An older client can write the stale foods and omit the new photo flag.
    assert write(conflict["record"]["revision"], newer)["status"] == "accepted"
    assert_removed(pull(sync).json()["changes"][-1]["payload"])


def two_photo_meal():
    meal_id = str(uuid4())
    photos = [
        {"id": str(uuid4()), "meal_id": meal_id, "status": "local_saved"}
        for _ in range(2)
    ]
    return {
        "photo_removal_blocked": False,
        "meal": {"id": meal_id, "revision": 1, "meal_type": "早餐"},
        "photos": photos,
        "foods": [
            {
                "id": str(uuid4()),
                "meal_id": meal_id,
                "meal_revision": 1,
                "source_photo_id": photo["id"],
                "status": "active",
                "kcal_est": kcal,
            }
            for photo, kcal in zip(photos, (195, 80), strict=True)
        ],
    }


def remove_photo_from_payload(payload, index, *, nutrition=True, meal_type=None):
    removed = payload["photos"][index]
    return {
        **payload,
        "meal": {
            **payload["meal"],
            "meal_type": meal_type or payload["meal"]["meal_type"],
        },
        "photos": [
            {
                **item,
                "status": "deleted",
                **({"nutrition_deleted": True} if nutrition else {}),
            }
            if item["id"] == removed["id"]
            else item
            for item in payload["photos"]
        ],
        "foods": [
            {**food, "status": "deleted"}
            if nutrition and food["source_photo_id"] == removed["id"]
            else food
            for food in payload["foods"]
        ],
    }


def active_meal_kcal(payload):
    return sum(
        food["kcal_est"] for food in payload["foods"] if food["status"] == "active"
    )


@pytest.mark.parametrize("stale_base", [False, True])
def test_add_then_remove_in_one_sync_keeps_the_new_photo(sync, stale_base):  # noqa: F811
    assert consent(sync).status_code == 200
    initial = two_photo_meal()
    meal_id = initial["meal"]["id"]
    added_photo, added_food = initial["photos"][1], initial["foods"][1]
    initial = {**initial, "photos": initial["photos"][:1], "foods": initial["foods"][:1]}
    assert push(sync, operation("meal", meal_id, payload=initial)).json()["results"][0]["status"] == "accepted"
    if stale_base:
        current = {**initial, "meal": {**initial["meal"], "meal_type": "午餐"}}
        assert push(sync, operation("meal", meal_id, 1, current)).json()["results"][0]["status"] == "accepted"
    replacement = {
        **initial,
        "photos": [
            {**initial["photos"][0], "status": "deleted", "nutrition_deleted": True},
            added_photo,
        ],
        "foods": [{**initial["foods"][0], "status": "deleted"}, added_food],
    }
    result = push(sync, operation("meal", meal_id, 1, replacement)).json()["results"][0]
    assert result["status"] == "accepted"
    assert result["record"]["payload"]["photos"] == replacement["photos"]
    assert active_meal_kcal(result["record"]["payload"]) == 80


@pytest.mark.parametrize("merged", [False, True])
def test_photo_nutrition_delete_success_merge_and_replay(sync, merged):  # noqa: F811
    assert consent(sync).status_code == 200
    initial = two_photo_meal()
    meal_id = initial["meal"]["id"]
    removed_id = initial["photos"][0]["id"]
    remaining_id = initial["photos"][1]["id"]
    created = push(sync, operation("meal", meal_id, payload=initial)).json()["results"][0]
    assert created["status"] == "accepted"
    if merged:
        competing = {**initial, "meal": {**initial["meal"], "meal_type": "午餐"}}
        assert push(sync, operation("meal", meal_id, 1, competing)).json()["results"][0]["status"] == "accepted"

    deletion = remove_photo_from_payload(initial, 0)
    sent = operation("meal", meal_id, 1, deletion)
    confirmed = push(sync, sent).json()["results"][0]
    replayed = push(sync, sent).json()["results"][0]
    assert confirmed["status"] == "accepted"
    assert replayed["status"] == "duplicate"
    assert replayed["record"] == confirmed["record"]
    for result in (confirmed, replayed):
        assert result["operation_id"] == sent["operation_id"]
        assert result["entity_id"] == meal_id
        payload = result["record"]["payload"]
        target = next(photo for photo in payload["photos"] if photo["id"] == removed_id)
        assert target["meal_id"] == meal_id
        assert target["status"] == "deleted"
        assert target["nutrition_deleted"] is True
        assert next(photo for photo in payload["photos"] if photo["id"] == remaining_id)["status"] == "local_saved"
        assert active_meal_kcal(payload) == 80
        assert next(food for food in payload["foods"] if food["source_photo_id"] == removed_id)["status"] == "deleted"
        if merged:
            assert payload["meal"]["meal_type"] == "午餐"
        else:
            assert payload == deletion


@pytest.mark.parametrize("conflict_fallback", [False, True])
def test_last_official_photo_rejection_preserves_backup_and_bytes(sync, conflict_fallback):  # noqa: F811
    assert consent(sync).status_code == 200
    assert consent(sync, device="device-b").status_code == 200
    initial = two_photo_meal()
    meal_id = initial["meal"]["id"]
    official, candidate = initial["photos"]
    candidate["official"] = False
    data = jpeg()
    official.update(
        sha256=hashlib.sha256(data).hexdigest(),
        byte_size=len(data),
        capture_source="camera",
    )
    initial["foods"] = [{**initial["foods"][0], "kcal_est": 80}]
    created = push(sync, operation("meal", meal_id, payload=initial)).json()["results"][0]
    assert created["status"] == "accepted"
    edited = {**initial, "meal": {**initial["meal"], "meal_type": "午餐"}}
    saved = push(sync, operation("meal", meal_id, 1, edited)).json()["results"][0]
    assert saved["status"] == "accepted"

    env_photo = {
        "device_id": "device-a",
        "generation": 1,
        "meal_id": meal_id,
        "photo_id": official["id"],
        "sha256": official["sha256"],
        "byte_size": len(data),
    }
    sync.photo_receipt = sync.client.get(
        "/v1/sync/consent", headers=headers(sync.tokens)
    ).json()["photo_receipt"]
    assert upload(sync, env_photo, data).json()["complete"]

    rejected = push(
        sync,
        operation(
            "meal",
            meal_id,
            1,
            remove_photo_from_payload(
                initial, 0, meal_type="晚餐" if conflict_fallback else None
            ),
        ),
        device="device-b",
    ).json()["results"][0]
    assert rejected["status"] == "conflict"
    assert rejected["record"] == saved["record"]
    assert active_meal_kcal(rejected["record"]["payload"]) == 80
    restored = call(sync, "download", {**env_photo, "offset": 0})
    assert restored.status_code == 200
    restored_bytes = base64.b64decode(restored.json()["data"])
    assert restored_bytes == data
    assert hashlib.sha256(restored_bytes).hexdigest() == official["sha256"]
    assert counts(sync) == (1, 1)


@pytest.mark.parametrize("conflicting_edits", [False, True])
def test_retired_replacement_candidate_does_not_count_as_the_last_photo(sync, conflicting_edits):  # noqa: F811
    assert consent(sync).status_code == 200
    assert consent(sync, device="device-b").status_code == 200
    initial = two_photo_meal()
    meal_id = initial["meal"]["id"]
    initial["photos"].append({
        "id": str(uuid4()), "meal_id": meal_id, "status": "local_saved", "official": False,
    })
    first = remove_photo_from_payload(initial, 0, meal_type="午餐" if conflicting_edits else None)
    last = remove_photo_from_payload(initial, 1, meal_type="晚餐" if conflicting_edits else None)
    assert push(sync, operation("meal", meal_id, payload=initial)).json()["results"][0]["status"] == "accepted"
    saved = push(sync, operation("meal", meal_id, 1, first)).json()["results"][0]
    assert saved["status"] == "accepted"
    rejected = push(sync, operation("meal", meal_id, 1, last), device="device-b").json()["results"][0]
    assert rejected["status"] == "conflict"
    assert rejected["record"] == saved["record"]
    assert rejected["record"]["payload"]["photos"][1]["status"] == "local_saved"
    assert active_meal_kcal(rejected["record"]["payload"]) == 80


@pytest.mark.parametrize("conflicting_edits", [False, True])
def test_concurrent_devices_cannot_remove_the_last_meal_photo(sync, conflicting_edits):  # noqa: F811
    assert consent(sync).status_code == 200
    assert consent(sync, device="device-b").status_code == 200
    initial = two_photo_meal()
    meal_id = initial["meal"]["id"]
    first = remove_photo_from_payload(
        initial, 0, meal_type="午餐" if conflicting_edits else None
    )
    last = remove_photo_from_payload(
        initial, 1, meal_type="晚餐" if conflicting_edits else None
    )
    assert (
        push(sync, operation("meal", meal_id, payload=initial)).json()["results"][0][
            "status"
        ]
        == "accepted"
    )
    saved = push(sync, operation("meal", meal_id, 1, first)).json()["results"][0]
    assert saved["revision"] == 2
    assert active_meal_kcal(saved["record"]["payload"]) == 80
    rejected_op = operation("meal", meal_id, 1, last)
    rejected = push(sync, rejected_op, device="device-b").json()["results"][0]
    payload = rejected["record"]["payload"]
    assert [photo["status"] for photo in payload["photos"]] == [
        "deleted",
        "local_saved",
    ]
    assert active_meal_kcal(payload) == 80
    assert rejected["status"] == "conflict"
    assert rejected["record"] == saved["record"]
    assert counts(sync) == (1, 0)
    assert pull(sync).json()["changes"][-1]["revision"] == 2
    duplicate = push(sync, rejected_op, device="device-b").json()["results"][0]
    assert duplicate["status"] == "duplicate"
    assert duplicate["record"] == saved["record"]


@pytest.mark.parametrize("old_write_base", [2, 3])
def test_legacy_photo_only_write_cannot_erase_merged_nutrition_removal(
    sync, old_write_base  # noqa: F811
):
    assert consent(sync).status_code == 200
    assert consent(sync, device="device-b").status_code == 200
    initial = two_photo_meal()
    meal_id = initial["meal"]["id"]

    def send(revision, payload, device="device-a"):
        result = push(
            sync, operation("meal", meal_id, revision, payload), device=device
        ).json()["results"][0]
        assert result["status"] == "accepted"
        return result["record"]["payload"]

    send(0, initial)
    legacy = remove_photo_from_payload(initial, 0, nutrition=False)
    photos_only = send(1, legacy)
    assert photos_only["photos"][0]["status"] == "deleted"
    assert "nutrition_deleted" not in photos_only["photos"][0]
    assert active_meal_kcal(photos_only) == 275
    merged = send(1, remove_photo_from_payload(initial, 0), device="device-b")
    old_write = {**legacy, "meal": {**legacy["meal"], "meal_type": "午餐"}}
    final = send(old_write_base, old_write)
    assert [
        (snapshot["photos"][0].get("nutrition_deleted"), active_meal_kcal(snapshot))
        for snapshot in (merged, final)
    ] == [(True, 80), (True, 80)]
    assert final["photos"] == merged["photos"]
    assert final["meal"]["meal_type"] == "午餐"


@pytest.mark.parametrize("cloud_marker", [None, False, True])
@pytest.mark.parametrize("stale_false", [False, True])
@pytest.mark.parametrize("conflicting_edits", [False, True])
def test_stale_photo_removal_stops_on_unknown_cloud_attribution(
    sync, cloud_marker, stale_false, conflicting_edits  # noqa: F811
):
    assert consent(sync).status_code == 200
    initial = two_photo_meal()
    initial.pop("photo_removal_blocked")
    initial["meal"]["user_description"] = "旧版整餐说明"
    if cloud_marker is not None:
        initial["photo_removal_blocked"] = cloud_marker
    meal_id = initial["meal"]["id"]
    assert push(sync, operation("meal", meal_id, payload=initial)).json()["results"][0]["status"] == "accepted"
    edited = {**initial, "meal": {**initial["meal"], "meal_type": "午餐"}}
    current = push(sync, operation("meal", meal_id, 1, edited)).json()["results"][0]
    assert current["status"] == "accepted"
    if cloud_marker is True:
        assert current["record"]["payload"]["photo_removal_blocked"] is True

    stale = remove_photo_from_payload(
        initial, 0, meal_type="晚餐" if conflicting_edits else None
    )
    if stale_false:
        stale["photo_removal_blocked"] = False
    else:
        stale.pop("photo_removal_blocked", None)
    rejected = push(sync, operation("meal", meal_id, 1, stale)).json()["results"][0]
    assert rejected["status"] == "conflict"
    assert rejected["record"] == current["record"]
    payload = rejected["record"]["payload"]
    assert [photo["status"] for photo in payload["photos"]] == ["local_saved", "local_saved"]
    assert payload["foods"] == current["record"]["payload"]["foods"]
    assert active_meal_kcal(payload) == 275

    retry = {
        **stale,
        "meal": {**stale["meal"], "meal_type": "午餐"},
    }
    rejected_again = push(sync, operation("meal", meal_id, 2, retry)).json()["results"][0]
    assert rejected_again["status"] == "conflict"
    assert rejected_again["record"] == current["record"]


def test_meal_photo_attribution_guard_survives_legacy_writeback(sync):  # noqa: F811
    assert consent(sync).status_code == 200
    initial = two_photo_meal()
    meal_id = initial["meal"]["id"]

    def send(revision, payload):
        return push(sync, operation("meal", meal_id, revision, payload)).json()[
            "results"
        ][0]

    assert send(0, {**initial, "photo_removal_blocked": True})["status"] == "accepted"
    legacy = {**initial, "meal": {**initial["meal"], "meal_type": "午餐"}}
    written = send(1, legacy)
    assert written["status"] == "accepted"
    assert written["record"]["payload"].get("photo_removal_blocked") is True

    rejected = send(2, remove_photo_from_payload(legacy, 0))
    assert rejected["status"] == "conflict"
    assert rejected["record"] == written["record"]
    assert active_meal_kcal(rejected["record"]["payload"]) == 275


def test_first_meal_upload_preserves_prior_removal_and_attribution_guard(sync):  # noqa: F811
    assert consent(sync).status_code == 200
    payload = remove_photo_from_payload(two_photo_meal(), 0)
    payload["photo_removal_blocked"] = True
    result = push(sync, operation("meal", payload["meal"]["id"], payload=payload))
    assert result.status_code == 200
    saved = result.json()["results"][0]
    assert saved["status"] == "accepted"
    assert saved["record"]["payload"] == payload
    assert active_meal_kcal(saved["record"]["payload"]) == 80


@pytest.mark.parametrize("conflict_fallback", [False, True])
def test_legacy_writeback_preserves_unofficial_candidate_and_blocks_last_photo_delete(
    sync, conflict_fallback  # noqa: F811
):
    assert consent(sync).status_code == 200
    assert consent(sync, device="device-b").status_code == 200
    initial = two_photo_meal()
    meal_id = initial["meal"]["id"]
    official, candidate = initial["photos"]
    candidate["official"] = False
    data = jpeg()
    official.update(
        sha256=hashlib.sha256(data).hexdigest(),
        byte_size=len(data),
        capture_source="camera",
    )
    initial["foods"] = [{**initial["foods"][0], "kcal_est": 80}]
    assert push(sync, operation("meal", meal_id, payload=initial)).json()["results"][0]["status"] == "accepted"

    env_photo = {
        "device_id": "device-a",
        "generation": 1,
        "meal_id": meal_id,
        "photo_id": official["id"],
        "sha256": official["sha256"],
        "byte_size": len(data),
    }
    sync.photo_receipt = sync.client.get(
        "/v1/sync/consent", headers=headers(sync.tokens)
    ).json()["photo_receipt"]
    assert upload(sync, env_photo, data).json()["complete"]

    # An older client edits only meal_type and omits the unknown `official` field.
    legacy_candidate = {k: v for k, v in candidate.items() if k != "official"}
    legacy_edit = {
        **initial,
        "meal": {**initial["meal"], "meal_type": "午餐"},
        "photos": [official, legacy_candidate],
    }
    saved = push(sync, operation("meal", meal_id, 1, legacy_edit)).json()["results"][0]
    assert saved["status"] == "accepted"
    assert saved["record"]["payload"]["photos"][1].get("official") is False

    # Deleting the last official photo must still be rejected in both auto-merge and conflict fallback.
    attempt_base = 1 if conflict_fallback else 1
    attempt_payload = remove_photo_from_payload(
        initial, 0, meal_type="晚餐" if conflict_fallback else None
    )
    rejected = push(
        sync,
        operation("meal", meal_id, attempt_base, attempt_payload),
        device="device-b",
    ).json()["results"][0]
    assert rejected["status"] == "conflict"
    assert rejected["record"] == saved["record"]
    assert active_meal_kcal(rejected["record"]["payload"]) == 80
    restored = call(sync, "download", {**env_photo, "offset": 0})
    assert restored.status_code == 200
    restored_bytes = base64.b64decode(restored.json()["data"])
    assert restored_bytes == data
    assert hashlib.sha256(restored_bytes).hexdigest() == official["sha256"]
    assert counts(sync) == (1, 1)


@pytest.mark.parametrize("mode", ["direct_resurrect", "merge", "conflict_fallback"])
def test_historical_deleted_photo_is_not_counted_as_remaining_official_photo(
    sync, mode  # noqa: F811
):
    assert consent(sync).status_code == 200
    assert consent(sync, device="device-b").status_code == 200
    initial = two_photo_meal()
    meal_id = initial["meal"]["id"]
    first_photo, last_photo = initial["photos"]
    candidate = {"id": str(uuid4()), "meal_id": meal_id, "status": "local_saved", "official": False}
    initial["photos"].append(candidate)
    data = jpeg()
    last_photo.update(
        sha256=hashlib.sha256(data).hexdigest(),
        byte_size=len(data),
        capture_source="camera",
    )
    assert push(sync, operation("meal", meal_id, payload=initial)).json()["results"][0]["status"] == "accepted"
    env_photo = {
        "device_id": "device-a",
        "generation": 1,
        "meal_id": meal_id,
        "photo_id": last_photo["id"],
        "sha256": last_photo["sha256"],
        "byte_size": len(data),
    }
    sync.photo_receipt = sync.client.get(
        "/v1/sync/consent", headers=headers(sync.tokens)
    ).json()["photo_receipt"]
    assert upload(sync, env_photo, data).json()["complete"]

    # Revision 2 deletes first_photo so last_photo (80 kcal) is the only remaining official photo.
    after_first = remove_photo_from_payload(initial, 0, meal_type="午餐")
    saved = push(sync, operation("meal", meal_id, 1, after_first)).json()["results"][0]
    assert saved["status"] == "accepted"
    assert active_meal_kcal(saved["record"]["payload"]) == 80

    # A stale or direct payload that still marks historically deleted first_photo as local_saved
    # (and omits candidate.official) must NOT trick the server into deleting last_photo.
    legacy_candidate = {k: v for k, v in candidate.items() if k != "official"}
    stale_attempt = remove_photo_from_payload(
        {**initial, "photos": [first_photo, last_photo, legacy_candidate]},
        1,
        meal_type="晚餐" if mode == "conflict_fallback" else None,
    )
    base_rev = 2 if mode == "direct_resurrect" else 1
    rejected = push(
        sync,
        operation("meal", meal_id, base_rev, stale_attempt),
        device="device-b",
    ).json()["results"][0]
    assert rejected["status"] == "conflict"
    assert rejected["record"] == saved["record"]
    assert active_meal_kcal(rejected["record"]["payload"]) == 80
    restored = call(sync, "download", {**env_photo, "offset": 0})
    assert restored.status_code == 200
    assert hashlib.sha256(base64.b64decode(restored.json()["data"])).hexdigest() == last_photo["sha256"]

    # Adding a brand new official photo B while deleting last_photo in the same operation still succeeds.
    added_photo = {"id": str(uuid4()), "meal_id": meal_id, "status": "local_saved"}
    added_food = {
        "id": str(uuid4()),
        "meal_id": meal_id,
        "meal_revision": 1,
        "source_photo_id": added_photo["id"],
        "status": "active",
        "kcal_est": 120,
    }
    swap = {
        **saved["record"]["payload"],
        "photos": [
            saved["record"]["payload"]["photos"][0],
            {**last_photo, "status": "deleted", "nutrition_deleted": True},
            candidate,
            added_photo,
        ],
        "foods": [
            {**food, "status": "deleted"} if food["source_photo_id"] == last_photo["id"] else food
            for food in saved["record"]["payload"]["foods"]
        ] + [added_food],
    }
    accepted = push(sync, operation("meal", meal_id, 2, swap)).json()["results"][0]
    assert accepted["status"] == "accepted"
    assert active_meal_kcal(accepted["record"]["payload"]) == 120


@pytest.mark.parametrize("with_removal", [False, True])
def test_meal_conflict_preserves_photo_removal_blocked_guard(sync, with_removal):  # noqa: F811
    assert consent(sync).status_code == 200
    assert consent(sync, device="device-b").status_code == 200
    initial = two_photo_meal()
    meal_id = initial["meal"]["id"]
    assert push(sync, operation("meal", meal_id, payload=initial)).json()["results"][0]["status"] == "accepted"
    edited = {**initial, "meal": {**initial["meal"], "meal_type": "午餐"}}
    rev2 = push(sync, operation("meal", meal_id, 1, edited)).json()["results"][0]
    assert rev2["status"] == "accepted"

    incoming = (
        remove_photo_from_payload(initial, 0, meal_type="晚餐")
        if with_removal
        else {**initial, "meal": {**initial["meal"], "meal_type": "晚餐"}}
    )
    incoming["photo_removal_blocked"] = True
    first = push(sync, operation("meal", meal_id, 1, incoming), device="device-b").json()["results"][0]
    assert first["status"] == "conflict"
    payload = first["record"]["payload"]
    assert payload["meal"]["meal_type"] == "午餐"
    assert payload.get("photo_removal_blocked") is True
    assert [photo["status"] for photo in payload["photos"]] == ["local_saved", "local_saved"]
    assert payload["foods"] == rev2["record"]["payload"]["foods"]
    assert active_meal_kcal(payload) == 275

    # A subsequent photo removal (even sending photo_removal_blocked=False) must also be blocked.
    followup = remove_photo_from_payload(edited, 0)
    followup["photo_removal_blocked"] = False
    second = push(
        sync,
        operation("meal", meal_id, first["record"]["revision"], followup),
    ).json()["results"][0]
    assert second["status"] == "conflict"
    assert second["record"] == first["record"]
    assert [photo["status"] for photo in second["record"]["payload"]["photos"]] == ["local_saved", "local_saved"]
    assert second["record"]["payload"]["foods"] == rev2["record"]["payload"]["foods"]
    assert active_meal_kcal(second["record"]["payload"]) == 275


@pytest.mark.parametrize(
    "scenario",
    [
        "same_batch_conflict_server_blocked",
        "same_batch_conflict_incoming_blocked",
        "saved_blocked_then_legacy_direct",
        "saved_blocked_then_legacy_stale",
    ],
)
def test_legacy_photo_only_delete_stops_before_writing_or_purging_backup_when_attribution_blocked(
    sync, scenario  # noqa: F811
):
    assert consent(sync).status_code == 200
    assert consent(sync, device="device-b").status_code == 200
    initial = two_photo_meal()
    meal_id = initial["meal"]["id"]
    first_photo = initial["photos"][0]
    data = jpeg()
    first_sha = hashlib.sha256(data).hexdigest()
    first_photo.update(
        sha256=first_sha,
        byte_size=len(data),
        capture_source="camera",
    )
    assert (
        push(sync, operation("meal", meal_id, payload=initial)).json()["results"][0][
            "status"
        ]
        == "accepted"
    )
    env_photo = {
        "device_id": "device-a",
        "generation": 1,
        "meal_id": meal_id,
        "photo_id": first_photo["id"],
        "sha256": first_sha,
        "byte_size": len(data),
    }
    sync.photo_receipt = sync.client.get(
        "/v1/sync/consent", headers=headers(sync.tokens)
    ).json()["photo_receipt"]
    assert upload(sync, env_photo, data).json()["complete"]

    legacy_delete = remove_photo_from_payload(initial, 0, nutrition=False)
    legacy_delete.pop("photo_removal_blocked", None)

    if scenario == "same_batch_conflict_server_blocked":
        # Same batch: op 1 edits meal_type + sets photo_removal_blocked=True;
        # op 2 is an upgraded legacy photo-only delete (no nutrition_deleted, omitting photo_removal_blocked)
        # with a conflicting meal_type.
        edit_op = operation(
            "meal",
            meal_id,
            1,
            {
                **initial,
                "photo_removal_blocked": True,
                "meal": {**initial["meal"], "meal_type": "午餐"},
            },
        )
        delete_op = operation(
            "meal",
            meal_id,
            1,
            {
                **legacy_delete,
                "meal": {**legacy_delete["meal"], "meal_type": "晚餐"},
            },
        )
        results = push(sync, [edit_op, delete_op]).json()["results"]
        assert results[0]["status"] == "accepted"
        rejected = results[1]
        expected_meal_type = "午餐"
    elif scenario == "same_batch_conflict_incoming_blocked":
        # Same batch: op 1 edits meal_type; op 2 comes from an upgraded legacy client whose
        # local unattributed result sets photo_removal_blocked=True alongside a legacy photo-only delete.
        edit_op = operation(
            "meal",
            meal_id,
            1,
            {**initial, "meal": {**initial["meal"], "meal_type": "午餐"}},
        )
        delete_op = operation(
            "meal",
            meal_id,
            1,
            {
                **legacy_delete,
                "photo_removal_blocked": True,
                "meal": {**legacy_delete["meal"], "meal_type": "晚餐"},
            },
        )
        results = push(sync, [edit_op, delete_op]).json()["results"]
        assert results[0]["status"] == "accepted"
        rejected = results[1]
        expected_meal_type = "午餐"
    else:
        # First persist photo_removal_blocked=True, then receive a legacy op omitting both
        # photo_removal_blocked and nutrition_deleted.
        guarded = push(
            sync,
            operation(
                "meal",
                meal_id,
                1,
                {
                    **initial,
                    "photo_removal_blocked": True,
                    "meal": {**initial["meal"], "meal_type": "午餐"},
                },
            ),
        ).json()["results"][0]
        assert guarded["status"] == "accepted"
        base_rev = 2 if scenario == "saved_blocked_then_legacy_direct" else 1
        rejected = push(
            sync,
            operation("meal", meal_id, base_rev, legacy_delete),
            device="device-b",
        ).json()["results"][0]
        expected_meal_type = "午餐"

    assert rejected["status"] == "conflict"
    payload = rejected["record"]["payload"]
    assert payload["meal"]["meal_type"] == expected_meal_type
    assert payload.get("photo_removal_blocked") is True
    assert [photo["status"] for photo in payload["photos"]] == [
        "local_saved",
        "local_saved",
    ]
    assert payload["foods"] == initial["foods"]
    assert active_meal_kcal(payload) == 275
    restored = call(sync, "download", {**env_photo, "offset": 0})
    assert restored.status_code == 200
    restored_bytes = base64.b64decode(restored.json()["data"])
    assert restored_bytes == data
    assert hashlib.sha256(restored_bytes).hexdigest() == first_sha
    assert counts(sync) == (1, 1)


def test_final_chunk_retry_publishes_once(sync):  # noqa: F811
    data = jpeg(large=True)
    body, _, _ = fixture_photo(sync, data)
    final_offset = (len(data) - 1) // CHUNK_BYTES * CHUNK_BYTES
    responses = []
    for offset in range(0, len(data), CHUNK_BYTES):
        responses.append(
            upload(sync, body, data[offset : offset + CHUNK_BYTES], offset)
        )
    responses.append(upload(sync, body, data[final_offset:], final_offset))
    assert all(response.status_code == 200 for response in responses)
    assert responses[-1].json()["complete"]
    assert counts(sync) == (1, (len(data) + CHUNK_BYTES - 1) // CHUNK_BYTES)
    assert quota(sync) == (1, len(data), 0)
    restored = b"".join(
        base64.b64decode(call(sync, "download", {**body, "offset": offset}).json()["data"])
        for offset in range(0, len(data), CHUNK_BYTES)
    )
    assert restored == data


@pytest.mark.parametrize("reset", [False, True])
def test_deletion_or_reset_during_validation_cannot_publish(sync, reset, monkeypatch):  # noqa: F811
    from threading import Event
    import app.meal_photos as photos

    data = jpeg()
    body, _, _ = fixture_photo(sync, data)
    validating = Event()
    finish_validation = Event()
    original = photos.validate_jpeg

    def pause(*args):
        validating.set()
        assert finish_validation.wait(timeout=5)
        return original(*args)

    monkeypatch.setattr(photos, "validate_jpeg", pause)
    with ThreadPoolExecutor(max_workers=1) as pool:
        uploading = pool.submit(upload, sync, body, data)
        assert validating.wait(timeout=5)
        with Session(sync.engine) as db:
            row = db.get(MealPhotoBackup, (sync.user, body["meal_id"], body["photo_id"]))
            assert row.received == row.byte_size and row.verified_at is None
        try:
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
            else:
                response = push(
                    sync, operation("meal", body["meal_id"], 1, deleted=True)
                )
                assert response.json()["results"][0]["status"] == "accepted"
            assert counts(sync) == (0, 0)
            assert quota(sync) == (0, 0, 0)
        finally:
            finish_validation.set()
        response = uploading.result(timeout=10)
    assert response.status_code == (409 if reset else 404)
    assert counts(sync) == (0, 0)
    assert quota(sync) == (0, 0, 0)
    current = {**body, "generation": 2} if reset else body
    assert call(sync, "download", {**current, "offset": 0}).status_code == 404


def test_photo_revocation_during_final_validation_blocks_publication(sync, monkeypatch):  # noqa: F811
    from threading import Event
    import app.meal_photos as photos

    data = jpeg()
    body, _, _ = fixture_photo(sync, data)
    validating = Event()
    finish_validation = Event()
    original = photos.validate_jpeg

    def pause(*args):
        validating.set()
        assert finish_validation.wait(timeout=5)
        return original(*args)

    monkeypatch.setattr(photos, "validate_jpeg", pause)
    with ThreadPoolExecutor(max_workers=1) as pool:
        uploading = pool.submit(upload, sync, body, data)
        assert validating.wait(timeout=5)
        assert sync.client.delete("/v1/sync/consent", headers=headers(sync.tokens)).status_code == 200
        assert consent(sync).status_code == 200
        finish_validation.set()
        response = uploading.result(timeout=10)
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "photo_consent_required"
    assert call(sync, "verify", [body]).json() == {"confirmed": []}
    assert call(sync, "download", {**body, "offset": 0}).status_code == 404

    sync.photo_receipt = sync.client.get(
        "/v1/sync/consent", headers=headers(sync.tokens)
    ).json()["photo_receipt"]
    retry = upload(sync, body, b"", offset=len(data))
    assert retry.status_code == 200 and retry.json()["complete"]
    assert call(sync, "verify", [body]).json() == {"confirmed": [body["photo_id"]]}
    restored_photo = call(sync, "download", {**body, "offset": 0})
    assert restored_photo.status_code == 200
    assert base64.b64decode(restored_photo.json()["data"]) == data


def test_unverified_upload_manifest_cache_binds_upload_identity(sync, monkeypatch):  # noqa: F811
    output = BytesIO()
    Image.frombytes("RGB", (1280, 1280), Random(42).randbytes(1280 * 1280 * 3)).save(
        output, format="JPEG", quality=100
    )
    data = output.getvalue()
    assert len(data) > 4 * CHUNK_BYTES
    body, _, payload = fixture_photo(sync, data)
    service = sync.app.state.health_sync
    original = service.open
    opened = []
    monkeypatch.setattr(service, "open", lambda *args: opened.append(args) or original(*args))
    offsets = list(range(0, len(data), CHUNK_BYTES))

    assert upload(sync, body, data[:CHUNK_BYTES]).status_code == 200
    assert len(opened) == 1
    assert upload(sync, body, data[offsets[1] : offsets[1] + CHUNK_BYTES], offsets[1]).status_code == 200
    assert len(opened) == 1

    key = (sync.user, body["meal_id"], body["photo_id"])
    with Session(sync.engine) as db, db.begin():
        db.get(MealPhotoBackup, key).upload_id = str(uuid4())
    assert upload(sync, body, data[offsets[2] : offsets[2] + CHUNK_BYTES], offsets[2]).status_code == 200
    assert len(opened) == 2

    changed = {**payload, "meal": {"meal_type": "lunch"}}
    assert push(sync, operation("meal", body["meal_id"], 1, changed)).status_code == 200
    opened.clear()
    assert upload(sync, body, data[offsets[3] : offsets[3] + CHUNK_BYTES], offsets[3]).status_code == 200
    assert len(opened) == 1
    response = None
    for offset in offsets[4:]:
        response = upload(sync, body, data[offset : offset + CHUNK_BYTES], offset)
        assert len(opened) == 1, (offset, len(opened), response.text)
    assert response is not None and response.json()["complete"]
    assert len(opened) == 1

    legacy, _, _ = fixture_photo(sync, data)
    opened.clear()
    assert upload(sync, legacy, data[:CHUNK_BYTES]).status_code == 200
    assert len(opened) == 1
    legacy_key = (sync.user, legacy["meal_id"], legacy["photo_id"])
    with Session(sync.engine) as db, db.begin():
        row = db.get(MealPhotoBackup, legacy_key)
        row.upload_id = None
        row.generation = None
        row.meal_revision = None
    assert upload(sync, legacy, data[offsets[1] : offsets[1] + CHUNK_BYTES], offsets[1]).status_code == 200
    assert len(opened) == 2
    assert upload(sync, legacy, data[offsets[2] : offsets[2] + CHUNK_BYTES], offsets[2]).status_code == 200
    assert len(opened) == 2
    for offset in offsets[3:]:
        response = upload(sync, legacy, data[offset : offset + CHUNK_BYTES], offset)
    assert response.json()["complete"]
    assert len(opened) == 2


def test_upload_manifest_cache_is_bounded_and_eviction_revalidates(sync, monkeypatch):  # noqa: F811
    cache = upload_manifest_cache(sync.engine)
    monkeypatch.setattr(cache, "capacity", 4)
    service = sync.app.state.health_sync
    original = service.open
    opened = []
    monkeypatch.setattr(service, "open", lambda *args: opened.append(args) or original(*args))
    data = jpeg(large=True)
    bodies = []
    for _ in range(5):
        body, _, _ = fixture_photo(sync, data)
        assert upload(sync, body, data[:CHUNK_BYTES]).status_code == 200
        bodies.append(body)
        assert len(cache) <= 4
    assert len(cache) == 4

    first = bodies[0]
    first_key = (sync.user, first["meal_id"], first["photo_id"])
    assert cache.get(first_key) is None
    opened.clear()
    assert upload(sync, first, data[CHUNK_BYTES : 2 * CHUNK_BYTES], CHUNK_BYTES).status_code == 200
    assert len(opened) == 1, "淘汰后必须重新解密并校验清单"
    assert upload(sync, first, data[2 * CHUNK_BYTES : 3 * CHUNK_BYTES], 2 * CHUNK_BYTES).status_code == 200
    assert len(opened) == 1, "重新命中的后续分块不应重复解密"
    assert len(cache) <= 4


def test_upload_manifest_cache_reclaims_terminal_deleted_expired_and_reset_entries(sync):  # noqa: F811
    import app.meal_photos as photos

    cache = upload_manifest_cache(sync.engine)
    data = jpeg(large=True)
    complete, _, _ = fixture_photo(sync, data)
    assert upload(sync, complete, data[:CHUNK_BYTES]).status_code == 200
    assert len(cache) == 1
    for offset in range(CHUNK_BYTES, len(data), CHUNK_BYTES):
        response = upload(sync, complete, data[offset : offset + CHUNK_BYTES], offset)
    assert response.json()["complete"]
    assert len(cache) == 0

    deleted, descriptor, payload = fixture_photo(sync, data)
    assert upload(sync, deleted, data[:CHUNK_BYTES]).status_code == 200
    assert len(cache) == 1
    change = {**payload, "photos": [{**descriptor, "status": "deleted"}]}
    assert push(sync, operation("meal", deleted["meal_id"], 1, change)).status_code == 200
    assert len(cache) == 0
    assert upload(sync, deleted, data[:CHUNK_BYTES]).status_code == 404

    expired, _, _ = fixture_photo(sync, data)
    assert upload(sync, expired, data[:CHUNK_BYTES]).status_code == 200
    assert len(cache) == 1
    with Session(sync.engine) as db, db.begin():
        row = db.get(MealPhotoBackup, (sync.user, expired["meal_id"], expired["photo_id"]))
        row.updated_at = sync.now[0] - PARTIAL_TTL_SECONDS
    with Session(sync.engine) as db, db.begin():
        assert photos.purge_stale_uploads(db, sync.now[0], 10) is False
    assert len(cache) == 0

    reset, _, _ = fixture_photo(sync, data)
    assert upload(sync, reset, data[:CHUNK_BYTES]).status_code == 200
    assert len(cache) == 1
    response = sync.client.post(
        "/v1/sync/reset",
        json={"device_id": "device-a", "generation": 1, "operation_id": str(uuid4())},
        headers=headers(sync.tokens),
    )
    assert response.status_code == 200
    assert len(cache) == 0
    assert upload(sync, reset, data[CHUNK_BYTES : 2 * CHUNK_BYTES], CHUNK_BYTES).status_code == 409


def test_verified_identity_cache_rechecks_revision_and_upgrades_legacy_rows(
    sync, monkeypatch  # noqa: F811
):
    data = jpeg()
    body, _, payload = fixture_photo(sync, data)
    assert upload(sync, body, data).json()["complete"]
    with Session(sync.engine) as db, db.begin():
        row = db.get(MealPhotoBackup, (sync.user, body["meal_id"], body["photo_id"]))
        row.upload_id = None
        row.generation = None
        row.meal_revision = None
    service = sync.app.state.health_sync
    original = service.open
    opened = []
    monkeypatch.setattr(service, "open", lambda *args: opened.append(args) or original(*args))

    assert call(sync, "download", {**body, "offset": 0}).status_code == 200
    assert len(opened) == 1
    assert call(sync, "download", {**body, "offset": 0}).status_code == 200
    assert len(opened) == 1
    with Session(sync.engine) as db:
        row = db.get(MealPhotoBackup, (sync.user, body["meal_id"], body["photo_id"]))
        assert (row.generation, row.meal_revision) == (1, 1)

    changed = {**payload, "meal": {"meal_type": "lunch"}}
    assert push(sync, operation("meal", body["meal_id"], 1, changed)).status_code == 200
    opened.clear()
    assert call(sync, "download", {**body, "offset": 0}).status_code == 200
    assert len(opened) == 1
    assert upload(sync, body, b"").json()["complete"]
    assert len(opened) == 1
    with Session(sync.engine) as db:
        row = db.get(MealPhotoBackup, (sync.user, body["meal_id"], body["photo_id"]))
        assert (row.generation, row.meal_revision) == (1, 2)


def test_pg_verify_two_legacy_photos_uses_stable_lock_order_across_api_instances(sync, tmp_path):  # noqa: F811
    import os
    from threading import Barrier, local
    from sqlalchemy import event, text
    from fastapi.testclient import TestClient
    from app.config import Settings
    from app.content_vault import ContentVault
    from app.main import create_app

    if sync.engine.dialect.name != "postgresql":
        pytest.skip("requires PostgreSQL row locks")
    data = jpeg()
    bodies = []
    for _ in range(2):
        body, _, _ = fixture_photo(sync, data)
        assert upload(sync, body, data).json()["complete"]
        bodies.append(body)
    with Session(sync.engine) as db, db.begin():
        for body in bodies:
            row = db.get(MealPhotoBackup, (sync.user, body["meal_id"], body["photo_id"]))
            row.upload_id = None
            row.generation = None
            row.meal_revision = None
            row.content_kid = None
        schema = db.scalar(text("SELECT current_schema()"))

    base_url = os.environ["QINGSHI_AUTH_TEST_DATABASE"]
    second_url = base_url + ("&" if "?" in base_url else "?") + "options=-csearch_path%3D" + schema
    second_app = create_app(Settings(
        environment="test",
        database_url=second_url,
        auth_pepper="synthetic-test-rate-pepper-at-least-32",
        health_content_key_file=str(tmp_path / "health-content-key"),
    ), clock=lambda: sync.now[0])
    second_app.state.health_sync.vault = ContentVault(str(tmp_path / "health-content-key"))
    ordered = sorted(bodies, key=lambda body: (body["meal_id"], body["photo_id"]))
    orders = [ordered, list(reversed(ordered))]
    first_ids = [None, None]
    before_first = Barrier(2)
    after_first = Barrier(2)
    states = [local(), local()]
    listeners = []

    def align_first_update(index, engine):
        def before(_conn, _cursor, statement, parameters, _context, _many):
            if not statement.lstrip().startswith("UPDATE meal_photo_backups") or getattr(states[index], "seen", False):
                return
            states[index].seen = True
            states[index].first = True
            first_ids[index] = parameters["meal_photo_backups_photo_id"]
            before_first.wait(timeout=10)

        def after(_conn, _cursor, statement, _parameters, _context, _many):
            if not statement.lstrip().startswith("UPDATE meal_photo_backups") or not getattr(states[index], "first", False):
                return
            states[index].first = False
            if first_ids[0] != first_ids[1]:
                after_first.wait(timeout=10)

        event.listen(engine, "before_cursor_execute", before)
        event.listen(engine, "after_cursor_execute", after)
        listeners.append((engine, before, after))

    align_first_update(0, sync.engine)
    align_first_update(1, second_app.state.engine)
    try:
        with TestClient(sync.app, raise_server_exceptions=False) as first_client, TestClient(second_app, raise_server_exceptions=False) as second_client:
            clients = [first_client, second_client]
            with ThreadPoolExecutor(max_workers=2) as pool:
                requests = [
                    pool.submit(
                        clients[index].post,
                        "/v1/sync/photos/verify",
                        json=orders[index],
                        headers=headers(sync.tokens),
                    )
                    for index in range(2)
                ]
                responses = [request.result(timeout=30) for request in requests]
        expected = sorted(body["photo_id"] for body in bodies)
        assert [response.status_code for response in responses] == [200, 200]
        assert [response.json() for response in responses] == [{"confirmed": expected}] * 2
        with Session(sync.engine) as db:
            for body in bodies:
                row = db.get(MealPhotoBackup, (sync.user, body["meal_id"], body["photo_id"]))
                assert (row.generation, row.meal_revision) == (1, 1)
    finally:
        for engine, before, after in listeners:
            event.remove(engine, "before_cursor_execute", before)
            event.remove(engine, "after_cursor_execute", after)
        second_app.state.engine.dispose()


def test_pg_photo_upload_and_delete_wait_on_the_same_owner_lock(sync):  # noqa: F811
    from queue import Queue
    from sqlalchemy import event
    from app.db import User

    if sync.engine.dialect.name != "postgresql":
        pytest.skip("requires PostgreSQL row locks")
    data = jpeg()
    body, descriptor, payload = fixture_photo(sync, data)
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
