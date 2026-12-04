"""Private photo storage. Health sync carries descriptors, never photo bytes."""

import base64
from collections import OrderedDict
import hashlib
from shutil import disk_usage
import re
from threading import Lock
from typing import Annotated
from uuid import UUID, uuid4
from weakref import WeakKeyDictionary

from fastapi import Depends
from pydantic import Field
from sqlalchemy import Integer, case, cast, delete, func, select, text, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.auth import Fault
from app.content_vault import ContentCorrupted
from app.db import (
    HealthRecord,
    MealPhotoBackup,
    MealPhotoChunk,
    PhotoQuota,
    User,
)
from app.schemas import validate_jpeg
from app.sync_schemas import ID_PATTERN, Strict

PHOTO_CONSENT_VERSION = "meal-photos-2026-11-26.1"
CHUNK_BYTES = 192 * 1024
MAX_PHOTO_BYTES = 8 * 1024 * 1024
PHOTO_REQUEST_BYTES = CHUNK_BYTES * 4 // 3 + 8 * 1024
PARTIAL_TTL_SECONDS = 7 * 86400
SEALED_OVERHEAD = 28
MAX_PHOTO_EDGE = 4096
MAX_PHOTO_PIXELS = 12_000_000
PHOTO_SITE = ("site", "")
UPLOAD_MANIFEST_CACHE_SIZE = 256


class UploadManifestCache:
    def __init__(self, capacity=UPLOAD_MANIFEST_CACHE_SIZE):
        self.capacity = capacity
        self.entries = OrderedDict()
        self.lock = Lock()

    def get(self, key):
        with self.lock:
            value = self.entries.get(key)
            if value is not None:
                self.entries.move_to_end(key)
            return value

    def __setitem__(self, key, value):
        with self.lock:
            self.entries[key] = value
            self.entries.move_to_end(key)
            while len(self.entries) > self.capacity:
                self.entries.popitem(last=False)

    def discard(self, key):
        with self.lock:
            self.entries.pop(key, None)

    def discard_user(self, user_id, meal_id=None):
        with self.lock:
            keys = [
                key for key in self.entries
                if key[0] == user_id and (meal_id is None or key[1] == meal_id)
            ]
            for key in keys:
                del self.entries[key]

    def __len__(self):
        with self.lock:
            return len(self.entries)


_manifest_caches = WeakKeyDictionary()
_manifest_caches_lock = Lock()


def upload_manifest_cache(engine):
    with _manifest_caches_lock:
        return _manifest_caches.setdefault(engine, UploadManifestCache())


def ensure_photo_quota(db, scope, scope_id):
    values = dict(
        scope=scope,
        scope_id=scope_id,
        object_count=0,
        byte_size=0,
        pending_bytes=0,
    )
    insert = pg_insert if db.bind.dialect.name == "postgresql" else sqlite_insert
    db.execute(insert(PhotoQuota).values(**values).on_conflict_do_nothing())


def adjust_photo_quota(db, user_id, objects=0, byte_size=0, pending=0):
    for scope, scope_id in (("user", user_id), PHOTO_SITE):
        result = db.execute(
            update(PhotoQuota)
            .where(PhotoQuota.scope == scope, PhotoQuota.scope_id == scope_id)
            .values(
                object_count=PhotoQuota.object_count + objects,
                byte_size=PhotoQuota.byte_size + byte_size,
                pending_bytes=PhotoQuota.pending_bytes + pending,
            )
        )
        if result.rowcount != 1:
            raise Fault(503, "photo_storage_unavailable")


def release_photo(db, row):
    adjust_photo_quota(
        db,
        row.user_id,
        objects=-1,
        byte_size=-row.byte_size,
        pending=-(row.byte_size - row.received),
    )


def reserve_photo(db, cfg, user_id, byte_size):
    ensure_photo_quota(db, "user", user_id)
    ensure_photo_quota(db, *PHOTO_SITE)
    user = db.execute(
        update(PhotoQuota)
        .where(
            PhotoQuota.scope == "user",
            PhotoQuota.scope_id == user_id,
            PhotoQuota.object_count < cfg.photo_user_objects,
            PhotoQuota.byte_size + byte_size <= cfg.photo_user_bytes,
        )
        .values(
            object_count=PhotoQuota.object_count + 1,
            byte_size=PhotoQuota.byte_size + byte_size,
            pending_bytes=PhotoQuota.pending_bytes + byte_size,
        )
    )
    if user.rowcount != 1:
        raise Fault(429, "photo_quota_exceeded")
    site = db.execute(
        update(PhotoQuota)
        .where(
            PhotoQuota.scope == PHOTO_SITE[0],
            PhotoQuota.scope_id == PHOTO_SITE[1],
            PhotoQuota.object_count < cfg.photo_site_objects,
            PhotoQuota.byte_size + byte_size <= cfg.photo_site_bytes,
        )
        .values(
            object_count=PhotoQuota.object_count + 1,
            byte_size=PhotoQuota.byte_size + byte_size,
            pending_bytes=PhotoQuota.pending_bytes + byte_size,
        )
    )
    if site.rowcount != 1:
        raise Fault(507, "photo_storage_full")
    pending = db.scalar(
        select(PhotoQuota.pending_bytes).where(
            PhotoQuota.scope == PHOTO_SITE[0],
            PhotoQuota.scope_id == PHOTO_SITE[1],
        )
    )
    require_disk(cfg, pending)


def require_disk(cfg, write_bytes):
    try:
        free = disk_usage(cfg.photo_disk_path).free
    except OSError:
        raise Fault(503, "photo_storage_unavailable") from None
    # Allow for row/TOAST overhead and WAL while retaining the fixed safety floor.
    if free < cfg.photo_disk_min_free_bytes + 2 * write_bytes:
        raise Fault(507, "photo_storage_full")


def purge_stale_uploads(db, now, limit):
    manifest_cache = upload_manifest_cache(db.bind)
    candidates = db.execute(
        select(
            MealPhotoBackup.user_id, MealPhotoBackup.meal_id, MealPhotoBackup.photo_id
        )
        .where(
            MealPhotoBackup.deleted.is_(False),
            MealPhotoBackup.verified_at.is_(None),
            MealPhotoBackup.received <= MealPhotoBackup.byte_size,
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
            and row.verified_at is None
            and row.received <= row.byte_size
            and row.updated_at <= now - PARTIAL_TTL_SECONDS
        ):
            db.execute(delete(MealPhotoChunk).where(*chunk_query(key)))
            release_photo(db, row)
            db.delete(row)
            manifest_cache.discard(tuple(key))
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
    consent_receipt: UUID | None = None


def chunk_query(key):
    return (
        MealPhotoChunk.user_id == key[0],
        MealPhotoChunk.meal_id == key[1],
        MealPhotoChunk.photo_id == key[2],
    )


def purge_photos(db, user_id, meal_id=None):
    upload_manifest_cache(db.bind).discard_user(user_id, meal_id)
    filters = [MealPhotoBackup.user_id == user_id, MealPhotoBackup.deleted.is_(False)]
    if meal_id is not None:
        filters.append(MealPhotoBackup.meal_id == meal_id)
    objects, byte_size, pending = db.execute(
        select(
            func.count(),
            func.coalesce(func.sum(MealPhotoBackup.byte_size), 0),
            func.coalesce(
                func.sum(MealPhotoBackup.byte_size - MealPhotoBackup.received), 0
            ),
        ).where(*filters)
    ).one()
    if objects:
        adjust_photo_quota(
            db,
            user_id,
            objects=-objects,
            byte_size=-byte_size,
            pending=-pending,
        )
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


def photo_nutrition_deletions(manifest, meal_id):
    return {
        photo_id
        for photo_id, photo in manifest.items()
        if photo.get("meal_id") == meal_id
        and photo.get("status") == "deleted"
        and photo.get("nutrition_deleted") is True
    }


def historical_deleted_photo_ids(db, user_id, meal_id, before):
    deleted_ids = {
        photo_id
        for photo_id, item in photo_manifest(before).items()
        if item.get("status") == "deleted"
    }
    deleted_ids.update(
        db.scalars(
            select(MealPhotoBackup.photo_id).where(
                MealPhotoBackup.user_id == user_id,
                MealPhotoBackup.meal_id == meal_id,
                MealPhotoBackup.deleted.is_(True),
            )
        )
    )
    return deleted_ids


def retire_deleted_photo_nutrition(payload, meal_id, photo_ids):
    meal = payload.get("meal")
    foods = payload.get("foods")
    if (
        not isinstance(meal, dict)
        or meal.get("id") != meal_id
        or not isinstance(foods, list)
    ):
        return payload
    revision = meal.get("revision")
    if type(revision) is not int:
        return payload
    owned_foods = {
        food["id"]: food.get("meal_revision")
        for food in foods
        if isinstance(food, dict)
        and isinstance(food.get("id"), str)
        and food.get("meal_id") == meal_id
        and isinstance(food.get("source_photo_id"), str)
        and food["source_photo_id"] in photo_ids
    }
    payload = {
        **payload,
        "foods": [
            {**food, "status": "deleted"}
            if isinstance(food, dict)
            and food.get("meal_id") == meal_id
            and isinstance(food.get("id"), str)
            and owned_foods.get(food["id"]) == revision
            else food
            for food in foods
        ],
    }
    if isinstance(corrections := payload.get("corrections"), list):
        payload["corrections"] = [
            correction
            for correction in corrections
            if not (
                isinstance(correction, dict)
                and correction.get("meal_id") == meal_id
                and isinstance(food_id := correction.get("food_id"), str)
                and food_id in owned_foods
                and (
                    correction.get("linked_revision") == revision
                    or owned_foods[food_id] == revision
                )
            )
        ]
    return payload


def apply_photo_deletions(db, user_id, meal_id, before, after):
    previous, current = photo_manifest(before), photo_manifest(after)
    if not previous and not current:
        return after
    nutrition_deleted = photo_nutrition_deletions(
        previous, meal_id
    ) | photo_nutrition_deletions(current, meal_id)
    tombstones = {
        row.photo_id: row
        for row in db.scalars(
            select(MealPhotoBackup).where(
                MealPhotoBackup.user_id == user_id, MealPhotoBackup.meal_id == meal_id
            )
        )
    }
    deleted_ids = (
        (previous.keys() - current.keys())
        | {
            photo_id
            for photo_id, item in previous.items()
            if item.get("status") == "deleted"
        }
        | {
            photo_id
            for photo_id, item in current.items()
            if item.get("status") == "deleted"
        }
    )
    deleted_ids.update(nutrition_deleted)
    if deleted_ids:
        upload_manifest_cache(db.bind).discard_user(user_id, meal_id)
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
            release_photo(db, row)
            row.sha256, row.byte_size, row.received, row.deleted = "", 0, 0, True
            row.verified_at = None
            row.upload_id = None
            row.generation = None
            row.meal_revision = None
    if deleted_ids or any(row.deleted for row in tombstones.values()):
        # Keep descriptors for food-source references and old clients, even on omission.
        deleted_ids.update(
            photo_id for photo_id, row in tombstones.items() if row.deleted
        )
        items = after.get("photos", [])
        items = items if isinstance(items, list) else []

        def deleted_descriptor(item):
            descriptor = {**item, "status": "deleted"}
            if item["id"] in nutrition_deleted:
                descriptor["nutrition_deleted"] = True
            return descriptor

        after = {
            **after,
            "photos": [
                deleted_descriptor(item)
                if isinstance(item, dict)
                and isinstance(item.get("id"), str)
                and item["id"] in deleted_ids
                else item
                for item in items
            ]
            + [
                deleted_descriptor(previous[photo_id])
                for photo_id in previous
                if photo_id in deleted_ids and photo_id not in current
            ],
        }
    return (
        retire_deleted_photo_nutrition(after, meal_id, nutrition_deleted)
        if nutrition_deleted
        else after
    )


def install_photo_routes(router, sync, principal):
    upload_manifests = upload_manifest_cache(sync.engine)

    def authorize(db, who, context, *, read_only=False):
        head = sync.authorized_head(db, who, read_only=read_only)
        if head.generation != context.generation:
            raise Fault(409, "generation_changed")
        return head

    def photo_authorized(db, user_id, body):
        return body.consent_receipt is not None and (
            sync.account_photo_receipt(db, user_id) == str(body.consent_receipt)
        )

    def find(db, user_id, body, manifests=None, upgrade=False):
        if manifests is None:
            manifests = {}
        key = (user_id, body.meal_id, str(body.photo_id))
        row = db.get(MealPhotoBackup, key)
        if row is None:
            upload_manifests.discard(key)
        if row and (
            row.deleted or (row.sha256, row.byte_size) != (body.sha256, body.byte_size)
        ):
            upload_manifests.discard(key)
            raise Fault(404, "photo_not_found")
        meal = db.get(HealthRecord, (user_id, "meal", body.meal_id))
        if (
            meal is not None
            and not meal.deleted
            and meal.generation == body.generation
            and row is not None
            and (row.generation, row.meal_revision)
            == (meal.generation, meal.revision)
            and (
                row.verified_at is not None
                or upload_manifests.get(key)
                == (
                    row.upload_id,
                    row.sha256,
                    row.byte_size,
                    meal.generation,
                    meal.revision,
                )
            )
        ):
            return key, row, meal
        if body.meal_id not in manifests:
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
        if row is not None and upgrade:
            row.generation = meal.generation
            row.meal_revision = meal.revision
            if row.verified_at is None:
                upload_manifests[key] = (
                    row.upload_id,
                    row.sha256,
                    row.byte_size,
                    meal.generation,
                    meal.revision,
                )
            else:
                upload_manifests.discard(key)
        return key, row, meal

    def context(key, offset):
        return sync.aad(key[0], "meal_photo", key[1], offset, key[2])

    def validate_complete(key, sha256, byte_size, chunks, content_kid):
        opened = []
        corrupted = None
        for offset, content in chunks:
            try:
                data = sync.vault.open_bytes(content, context(key, offset))
            except ContentCorrupted as error:
                corrupted = corrupted or error
            else:
                opened.append((offset, data))
        if corrupted is not None:
            # 另一块可解密，或上传时的密钥标识与当前一致，才能确认密文损坏。
            # 旧记录没有密钥标识；单块 InvalidTag 也可能只是密钥不匹配，必须保守保留。
            if opened or (content_kid is not None and content_kid == sync.vault.kid):
                return "digest"
            raise corrupted
        checksum, raw = hashlib.sha256(), bytearray()
        for offset, data in opened:
            if offset != len(raw):
                return "digest"
            checksum.update(data)
            raw.extend(data)
        if len(raw) != byte_size or checksum.hexdigest() != sha256:
            return "digest"
        try:
            validate_jpeg(raw, MAX_PHOTO_EDGE, MAX_PHOTO_PIXELS)
        except ValueError:
            return "format"
        return None

    def validate_upload(key, sha256, byte_size, content_kid):
        with Session(sync.engine) as db:
            chunks = db.execute(
                select(MealPhotoChunk.offset, MealPhotoChunk.content)
                .where(*chunk_query(key))
                .order_by(MealPhotoChunk.offset)
            ).all()
        return validate_complete(key, sha256, byte_size, chunks, content_kid)

    def confirmed(db, key, row):
        if row is None or row.verified_at is None or row.received != row.byte_size:
            return False
        # Verified receipts are published only after complete payload validation.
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
        raise Fault(409, "agreement_version_changed")

    @router.post("/photos/upload")
    def upload(body: PhotoUpload, who=Depends(principal)):
        user_id = who[0].id
        validation = None
        with Session(sync.engine) as db, db.begin():
            if db.bind.dialect.name == "sqlite":
                db.execute(text("BEGIN IMMEDIATE"))
            authorize(db, who, body)
            if not photo_authorized(db, user_id, body):
                raise Fault(403, "photo_consent_required")
            key, row, meal = find(db, user_id, body, upgrade=True)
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
                    upload_id=str(uuid4()),
                    content_kid=sync.vault.kid,
                    generation=meal.generation,
                    meal_revision=meal.revision,
                )
                db.add(row)
                db.flush()
                upload_manifests[key] = (
                    row.upload_id,
                    row.sha256,
                    row.byte_size,
                    meal.generation,
                    meal.revision,
                )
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
                adjust_photo_quota(db, user_id, pending=-len(data))
            if row.received == row.byte_size and row.verified_at is None:
                if row.upload_id is None:
                    row.upload_id = str(uuid4())
                    upload_manifests[key] = (
                        row.upload_id,
                        row.sha256,
                        row.byte_size,
                        meal.generation,
                        meal.revision,
                    )
                validation = (row.upload_id, row.sha256, row.byte_size, row.content_kid)
            result = {
                "offset": row.received,
                "complete": row.verified_at is not None,
                "sha256": row.sha256,
                "byte_size": row.byte_size,
            }
        if validation is None:
            return result
        upload_id, sha256, byte_size, content_kid = validation
        outcome = validate_upload(key, sha256, byte_size, content_kid)
        if outcome is None:
            with Session(sync.engine) as db, db.begin():
                if db.bind.dialect.name == "sqlite":
                    db.execute(text("BEGIN IMMEDIATE"))
                authorize(db, who, body)
                if not photo_authorized(db, user_id, body):
                    raise Fault(403, "photo_consent_required")
                _, row, _ = find(db, user_id, body, upgrade=True)
                if (
                    row is not None
                    and row.upload_id == upload_id
                    and row.received == row.byte_size
                ):
                    upload_manifests.discard(key)
                    if row.verified_at is None:
                        row.verified_at = sync.now()
                    result = {
                        "offset": row.received,
                        "complete": True,
                        "sha256": row.sha256,
                        "byte_size": row.byte_size,
                    }
                else:
                    result.update(offset=0, complete=False)
            return result
        with Session(sync.engine) as db, db.begin():
            if db.bind.dialect.name == "sqlite":
                db.execute(text("BEGIN IMMEDIATE"))
            db.scalar(
                select(User.id).where(User.id == user_id).with_for_update()
            )
            row = db.get(MealPhotoBackup, key, with_for_update=True)
            if (
                row is not None
                and not row.deleted
                and row.upload_id == upload_id
                and row.verified_at is None
            ):
                db.execute(delete(MealPhotoChunk).where(*chunk_query(key)))
                release_photo(db, row)
                db.delete(row)
                upload_manifests.discard(key)
        result.update(offset=0, complete=False)
        if outcome == "format":
            raise Fault(422, "photo_format_invalid")
        return result

    @router.post("/photos/download")
    def download(body: PhotoTransfer, who=Depends(principal)):
        user_id = who[0].id
        with Session(sync.engine) as db, db.begin():
            authorize(db, who, body, read_only=True)
            key, row, _ = find(db, user_id, body, upgrade=True)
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
            photos = sorted(
                {ref.model_dump_json(): ref for ref in body}.values(),
                key=lambda photo: (photo.meal_id, str(photo.photo_id)),
            )
            for photo in photos:
                if (photo.device_id, photo.generation) != (
                    body[0].device_id,
                    body[0].generation,
                ):
                    raise Fault(422, "photo_context_invalid")
                try:
                    key, row, _ = find(db, user_id, photo, manifests, upgrade=True)
                    if confirmed(db, key, row):
                        receipts.add(str(photo.photo_id))
                except Fault as error:
                    if error.status != 404:
                        raise
            return {"confirmed": sorted(receipts)}
