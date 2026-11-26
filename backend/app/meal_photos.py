"""Private photo storage. Health sync carries descriptors, never photo bytes."""

import base64
import hashlib
from io import BytesIO
from shutil import disk_usage
import re
from typing import Annotated
from uuid import UUID

from fastapi import Depends
from pydantic import Field
from sqlalchemy import Integer, case, cast, delete, func, select, text
from PIL import Image
from sqlalchemy.orm import Session

from app.auth import Fault
from app.auth_schemas import CURRENT_AGREEMENTS
from app.db import (
    AccountAgreement,
    HealthRecord,
    HealthSyncConsent,
    MealPhotoBackup,
    MealPhotoChunk,
    User,
)
from app.sync_schemas import ID_PATTERN, Strict

PHOTO_CONSENT_VERSION = "meal-photos-2026-11-26.1"
CHUNK_BYTES = 192 * 1024
MAX_PHOTO_BYTES = 8 * 1024 * 1024
PHOTO_REQUEST_BYTES = CHUNK_BYTES * 4 // 3 + 8 * 1024
PARTIAL_TTL_SECONDS = 7 * 86400
PHOTO_ALLOCATION_LOCK = 0x514850484F544F
SEALED_OVERHEAD = 28
MAX_PHOTO_EDGE = 4096
MAX_PHOTO_PIXELS = 12_000_000


def validate_photo(raw):
    # Expo stores JPEGs; restart the decoder after verify() and read every pixel.
    if not raw.startswith(b"\xff\xd8") or not raw.endswith(b"\xff\xd9"):
        return False
    try:
        with Image.open(BytesIO(raw), formats=("JPEG",)) as image:
            width, height = image.size
            if max(width, height) > MAX_PHOTO_EDGE or width * height > MAX_PHOTO_PIXELS:
                return False
            image.verify()
        with Image.open(BytesIO(raw), formats=("JPEG",)) as image:
            image.load()
    except (OSError, ValueError, Image.DecompressionBombError):
        return False
    return True


def reserve_photo(db, cfg, user_id, byte_size):
    # Every new reservation takes this transaction lock. Concurrent continuations
    # consume bytes already reserved, and concurrent deletions only free space.
    if db.bind.dialect.name == "postgresql":
        db.execute(
            text("SELECT pg_advisory_xact_lock(:scope)"),
            {"scope": PHOTO_ALLOCATION_LOCK},
        )
    photos = select(
        func.count(),
        func.coalesce(func.sum(MealPhotoBackup.byte_size), 0),
    ).where(MealPhotoBackup.deleted.is_(False))
    user_count, user_bytes = db.execute(
        photos.where(MealPhotoBackup.user_id == user_id)
    ).one()
    if (
        user_count >= cfg.photo_user_objects
        or user_bytes + byte_size > cfg.photo_user_bytes
    ):
        raise Fault(429, "photo_quota_exceeded")
    count, total, pending = db.execute(
        photos.add_columns(
            func.coalesce(
                func.sum(MealPhotoBackup.byte_size - MealPhotoBackup.received), 0
            )
        )
    ).one()
    if count >= cfg.photo_site_objects or total + byte_size > cfg.photo_site_bytes:
        raise Fault(507, "photo_storage_full")
    require_disk(cfg, pending + byte_size)


def require_disk(cfg, write_bytes):
    try:
        free = disk_usage(cfg.photo_disk_path).free
    except OSError:
        raise Fault(503, "photo_storage_unavailable") from None
    # Allow for row/TOAST overhead and WAL while retaining the fixed safety floor.
    if free < cfg.photo_disk_min_free_bytes + 2 * write_bytes:
        raise Fault(507, "photo_storage_full")


def purge_stale_uploads(db, now, limit):
    candidates = db.execute(
        select(
            MealPhotoBackup.user_id, MealPhotoBackup.meal_id, MealPhotoBackup.photo_id
        )
        .where(
            MealPhotoBackup.deleted.is_(False),
            MealPhotoBackup.received < MealPhotoBackup.byte_size,
            MealPhotoBackup.updated_at <= now - PARTIAL_TTL_SECONDS,
        )
        .order_by(
            MealPhotoBackup.updated_at,
            MealPhotoBackup.user_id,
            MealPhotoBackup.meal_id,
            MealPhotoBackup.photo_id,
        )
        .limit(limit)
    ).all()
    removed = 0
    for key in candidates:
        # Follow the upload/account-delete lock order. Recheck after waiting.
        if (
            db.scalar(
                select(User.id)
                .where(User.id == key[0])
                .with_for_update(skip_locked=True)
            )
            is None
        ):
            continue
        row = db.get(MealPhotoBackup, tuple(key))
        if (
            row
            and not row.deleted
            and row.received < row.byte_size
            and row.updated_at <= now - PARTIAL_TTL_SECONDS
        ):
            db.execute(delete(MealPhotoChunk).where(*chunk_query(key)))
            db.delete(row)
            removed += 1
    return removed == limit


class PhotoContext(Strict):
    device_id: str = Field(min_length=1, max_length=100, pattern=ID_PATTERN)
    generation: int = Field(strict=True, ge=1, le=2_147_483_647)


class PhotoRef(PhotoContext):
    meal_id: str = Field(min_length=1, max_length=128)
    photo_id: UUID
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    byte_size: int = Field(strict=True, gt=0, le=MAX_PHOTO_BYTES)


class PhotoTransfer(PhotoRef):
    offset: int = Field(strict=True, ge=0, le=MAX_PHOTO_BYTES)


class PhotoUpload(PhotoTransfer):
    data: str = Field(max_length=CHUNK_BYTES * 4 // 3, repr=False)


def chunk_query(key):
    return (
        MealPhotoChunk.user_id == key[0],
        MealPhotoChunk.meal_id == key[1],
        MealPhotoChunk.photo_id == key[2],
    )


def purge_photos(db, user_id, meal_id=None):
    # Explicit deletes also work on isolated SQLite with foreign keys disabled.
    for model in (MealPhotoChunk, MealPhotoBackup):
        query = delete(model).where(model.user_id == user_id)
        if meal_id is not None:
            query = query.where(model.meal_id == meal_id)
        db.execute(query)


def photo_manifest(payload):
    if not isinstance(payload.get("photos"), list):
        return {}
    return {
        item["id"]: item
        for item in payload["photos"]
        if isinstance(item, dict)
        and isinstance(item.get("id"), str)
        and re.fullmatch(r"[A-Za-z0-9_-]{1,64}", item["id"])
    }


def apply_photo_deletions(db, user_id, meal_id, before, after):
    previous, current = photo_manifest(before), photo_manifest(after)
    if not previous and not current:
        return after
    tombstones = {
        row.photo_id: row
        for row in db.scalars(
            select(MealPhotoBackup).where(
                MealPhotoBackup.user_id == user_id, MealPhotoBackup.meal_id == meal_id
            )
        )
    }
    deleted_ids = (previous.keys() - current.keys()) | {
        photo_id
        for photo_id, item in current.items()
        if item.get("status") == "deleted"
    }
    for photo_id in deleted_ids:
        key = (user_id, meal_id, photo_id)
        row = tombstones.get(photo_id)
        if row is None:
            db.add(
                MealPhotoBackup(
                    user_id=user_id,
                    meal_id=meal_id,
                    photo_id=photo_id,
                    sha256="",
                    byte_size=0,
                    received=0,
                    deleted=True,
                )
            )
        elif not row.deleted:
            db.execute(delete(MealPhotoChunk).where(*chunk_query(key)))
            row.sha256, row.byte_size, row.received, row.deleted = "", 0, 0, True
            row.verified_at = None
    if deleted_ids or any(row.deleted for row in tombstones.values()):
        # Keep descriptors for food-source references and old clients, even on omission.
        deleted_ids.update(
            photo_id for photo_id, row in tombstones.items() if row.deleted
        )
        items = after.get("photos", [])
        items = items if isinstance(items, list) else []
        after = {
            **after,
            "photos": [
                {**item, "status": "deleted"}
                if isinstance(item, dict)
                and isinstance(item.get("id"), str)
                and item["id"] in deleted_ids
                else item
                for item in items
            ]
            + [
                {**previous[photo_id], "status": "deleted"}
                for photo_id in previous
                if photo_id in deleted_ids and photo_id not in current
            ],
        }
    return after


def install_photo_routes(router, sync, principal, locked_active_user):
    def authorize(db, who, context, *, read_only=False):
        user = locked_active_user(db, who, read_only=read_only)
        head = sync.authorized_head(db, user.id, context.device_id, locked=True)
        if head.generation != context.generation:
            raise Fault(409, "generation_changed")
        return head

    def find(db, user_id, body, manifests=None):
        if manifests is None:
            manifests = {}
        if body.meal_id not in manifests:
            meal = db.get(HealthRecord, (user_id, "meal", body.meal_id))
            manifests[body.meal_id] = (
                {}
                if meal is None or meal.deleted
                else photo_manifest(
                    sync.open(
                        meal.payload, user_id, "meal", body.meal_id, meal.revision
                    )
                )
            )
        descriptor = manifests[body.meal_id].get(str(body.photo_id))
        if (
            not descriptor
            or descriptor.get("status") == "deleted"
            or descriptor.get("meal_id") != body.meal_id
            or (descriptor.get("sha256"), descriptor.get("byte_size"))
            != (body.sha256, body.byte_size)
        ):
            raise Fault(404, "photo_not_found")
        key = (user_id, body.meal_id, str(body.photo_id))
        row = db.get(MealPhotoBackup, key)
        if row and (
            row.deleted or (row.sha256, row.byte_size) != (body.sha256, body.byte_size)
        ):
            raise Fault(404, "photo_not_found")
        return key, row

    def context(key, offset):
        return sync.aad(key[0], "meal_photo", key[1], offset, key[2])

    def validate_complete(db, key, row):
        checksum, raw = hashlib.sha256(), bytearray()
        for chunk in db.scalars(
            select(MealPhotoChunk)
            .where(*chunk_query(key))
            .order_by(MealPhotoChunk.offset)
            .execution_options(yield_per=4)
        ):
            if chunk.offset != len(raw):
                return "digest"
            data = sync.vault.open_bytes(chunk.content, context(key, chunk.offset))
            checksum.update(data)
            raw.extend(data)
        if len(raw) != row.byte_size or checksum.hexdigest() != row.sha256:
            return "digest"
        return None if validate_photo(raw) else "format"

    def confirmed(db, key, row):
        if row is None or row.verified_at is None or row.received != row.byte_size:
            return False
        # Persisted receipt was created in the same transaction as the final chunk.
        # Check the layout without fetching any encrypted payload into the API.
        offset = MealPhotoChunk.offset
        remaining = row.byte_size - offset
        length = func.length(MealPhotoChunk.content)
        expected = case((remaining < CHUNK_BYTES, remaining), else_=CHUNK_BYTES)
        count = db.scalar(
            select(func.count()).where(
                *chunk_query(key),
                offset >= 0,
                offset < row.byte_size,
                offset % CHUNK_BYTES == 0,
                cast(length, Integer) == expected + SEALED_OVERHEAD,
            )
        )
        return count == (row.byte_size + CHUNK_BYTES - 1) // CHUNK_BYTES

    @router.post("/photos/consent")
    def consent(body: PhotoContext, who=Depends(principal)):
        user_id = who[0].id
        with Session(sync.engine) as db, db.begin():
            authorize(db, who, body)
            if (
                db.get(
                    AccountAgreement,
                    (
                        user_id,
                        CURRENT_AGREEMENTS.terms_version,
                        CURRENT_AGREEMENTS.privacy_version,
                    ),
                )
                is None
            ):
                raise Fault(403, "photo_policy_required")
            if (
                db.get(
                    HealthSyncConsent, (user_id, body.device_id, PHOTO_CONSENT_VERSION)
                )
                is None
            ):
                db.add(
                    HealthSyncConsent(
                        user_id=user_id,
                        device_id=body.device_id,
                        privacy_version=PHOTO_CONSENT_VERSION,
                        accepted_at=sync.now(),
                    )
                )
        return {"status": "accepted"}

    @router.post("/photos/upload")
    def upload(body: PhotoUpload, who=Depends(principal)):
        user_id = who[0].id
        invalid_image = False
        with Session(sync.engine) as db, db.begin():
            if db.bind.dialect.name == "sqlite":
                db.execute(text("BEGIN IMMEDIATE"))
            authorize(db, who, body)
            if (
                db.get(
                    HealthSyncConsent, (user_id, body.device_id, PHOTO_CONSENT_VERSION)
                )
                is None
            ):
                raise Fault(403, "photo_consent_required")
            key, row = find(db, user_id, body)
            if row is None and not body.data:
                return {
                    "offset": 0,
                    "complete": False,
                    "sha256": body.sha256,
                    "byte_size": body.byte_size,
                }
            if row is None:
                if body.offset:
                    raise Fault(409, "photo_offset_invalid")
                reserve_photo(db, sync.cfg, user_id, body.byte_size)
                row = MealPhotoBackup(
                    user_id=user_id,
                    meal_id=body.meal_id,
                    photo_id=str(body.photo_id),
                    sha256=body.sha256,
                    byte_size=body.byte_size,
                    received=0,
                    deleted=False,
                    updated_at=sync.now(),
                )
                db.add(row)
                db.flush()
            if body.data and body.offset == row.received < row.byte_size:
                try:
                    data = base64.b64decode(body.data, validate=True)
                except ValueError:
                    raise Fault(422, "photo_chunk_invalid") from None
                if len(data) != min(CHUNK_BYTES, row.byte_size - row.received):
                    raise Fault(422, "photo_chunk_invalid")
                require_disk(sync.cfg, len(data))
                db.add(
                    MealPhotoChunk(
                        user_id=key[0],
                        meal_id=key[1],
                        photo_id=key[2],
                        offset=row.received,
                        content=sync.vault.seal_bytes(data, context(key, row.received)),
                    )
                )
                row.received += len(data)
                row.updated_at = sync.now()
            if row.received == row.byte_size and row.verified_at is None:
                outcome = validate_complete(db, key, row)
                if outcome is None:
                    row.verified_at = sync.now()
                else:
                    db.execute(delete(MealPhotoChunk).where(*chunk_query(key)))
                    db.delete(row)
                    invalid_image = outcome == "format"
            result = {
                "offset": 0 if row in db.deleted else row.received,
                "complete": row.verified_at is not None,
                "sha256": row.sha256,
                "byte_size": row.byte_size,
            }
        if invalid_image:
            raise Fault(422, "photo_format_invalid")
        return result

    @router.post("/photos/download")
    def download(body: PhotoTransfer, who=Depends(principal)):
        user_id = who[0].id
        with Session(sync.engine) as db, db.begin():
            authorize(db, who, body, read_only=True)
            key, row = find(db, user_id, body)
            if row is None or row.verified_at is None or row.received != row.byte_size:
                raise Fault(404, "photo_not_found")
            chunk = db.get(MealPhotoChunk, (*key, body.offset))
            if chunk is None:
                raise Fault(404, "photo_not_found")
            sealed, sha256, byte_size = chunk.content, row.sha256, row.byte_size
        data = sync.vault.open_bytes(sealed, context(key, body.offset))
        return {
            "data": base64.b64encode(data).decode(),
            "offset": body.offset + len(data),
            "sha256": sha256,
            "byte_size": byte_size,
        }

    @router.post("/photos/verify")
    def verify(
        body: Annotated[list[PhotoRef], Field(min_length=1, max_length=25)],
        who=Depends(principal),
    ):
        user_id = who[0].id
        with Session(sync.engine) as db, db.begin():
            authorize(db, who, body[0], read_only=True)
            receipts = set()
            manifests = {}
            for photo in {ref.model_dump_json(): ref for ref in body}.values():
                if (photo.device_id, photo.generation) != (
                    body[0].device_id,
                    body[0].generation,
                ):
                    raise Fault(422, "photo_context_invalid")
                try:
                    key, row = find(db, user_id, photo, manifests)
                    if confirmed(db, key, row):
                        receipts.add(str(photo.photo_id))
                except Fault as error:
                    if error.status != 404:
                        raise
            return {"confirmed": sorted(receipts)}
