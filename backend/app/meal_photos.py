"""Private photo storage. Health sync carries descriptors, never photo bytes."""

import base64
import hashlib
import re
from typing import Annotated
from uuid import UUID

from fastapi import Depends
from pydantic import Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.auth import Fault
from app.auth_schemas import CURRENT_AGREEMENTS
from app.db import (
    AccountAgreement,
    HealthRecord,
    HealthSyncConsent,
    MealPhotoBackup,
    MealPhotoChunk,
)
from app.sync_schemas import ID_PATTERN, Strict

PHOTO_CONSENT_VERSION = "meal-photos-2026-11-26.1"
CHUNK_BYTES = 192 * 1024
MAX_PHOTO_BYTES = 8 * 1024 * 1024
PHOTO_REQUEST_BYTES = CHUNK_BYTES * 4 // 3 + 8 * 1024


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
    def authorize(db, who, context):
        user = locked_active_user(db, who)
        head = sync.authorized_head(db, user.id, context.device_id)
        if head.generation != context.generation:
            raise Fault(409, "generation_changed")
        return head

    def find(db, user_id, body):
        meal = db.get(HealthRecord, (user_id, "meal", body.meal_id))
        descriptor = (
            None
            if meal is None or meal.deleted
            else photo_manifest(
                sync.open(meal.payload, user_id, "meal", body.meal_id, meal.revision)
            ).get(str(body.photo_id))
        )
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

    def verified(db, key, row):
        if row is None or row.received != row.byte_size:
            return False
        checksum, received = hashlib.sha256(), 0
        for chunk in db.scalars(
            select(MealPhotoChunk)
            .where(*chunk_query(key))
            .order_by(MealPhotoChunk.offset)
        ):
            if chunk.offset != received:
                return False
            data = sync.vault.open_bytes(chunk.content, context(key, received))
            checksum.update(data)
            received += len(data)
        return received == row.byte_size and checksum.hexdigest() == row.sha256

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
        with Session(sync.engine) as db, db.begin():
            authorize(db, who, body)
            if (
                db.get(
                    HealthSyncConsent, (user_id, body.device_id, PHOTO_CONSENT_VERSION)
                )
                is None
            ):
                raise Fault(403, "photo_consent_required")
            key, row = find(db, user_id, body)
            if row is None:
                row = MealPhotoBackup(
                    user_id=user_id,
                    meal_id=body.meal_id,
                    photo_id=str(body.photo_id),
                    sha256=body.sha256,
                    byte_size=body.byte_size,
                    received=0,
                    deleted=False,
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
                if row.received == row.byte_size and not verified(db, key, row):
                    db.execute(delete(MealPhotoChunk).where(*chunk_query(key)))
                    row.received = 0
            return {
                "offset": row.received,
                "complete": row.received == row.byte_size,
                "sha256": row.sha256,
                "byte_size": row.byte_size,
            }

    @router.post("/photos/download")
    def download(body: PhotoTransfer, who=Depends(principal)):
        user_id = who[0].id
        with Session(sync.engine) as db, db.begin():
            authorize(db, who, body)
            key, row = find(db, user_id, body)
            if row is None or row.received != row.byte_size:
                raise Fault(404, "photo_not_found")
            chunk = db.get(MealPhotoChunk, (*key, body.offset))
            if chunk is None:
                raise Fault(404, "photo_not_found")
            data = sync.vault.open_bytes(chunk.content, context(key, chunk.offset))
            return {
                "data": base64.b64encode(data).decode(),
                "offset": chunk.offset + len(data),
                "sha256": row.sha256,
                "byte_size": row.byte_size,
            }

    @router.post("/photos/verify")
    def verify(
        body: Annotated[list[PhotoRef], Field(min_length=1, max_length=25)],
        who=Depends(principal),
    ):
        user_id = who[0].id
        with Session(sync.engine) as db, db.begin():
            authorize(db, who, body[0])
            confirmed = []
            for photo in body:
                if (photo.device_id, photo.generation) != (
                    body[0].device_id,
                    body[0].generation,
                ):
                    raise Fault(422, "photo_context_invalid")
                try:
                    key, row = find(db, user_id, photo)
                    if verified(db, key, row):
                        confirmed.append(str(photo.photo_id))
                except Fault as error:
                    if error.status != 404:
                        raise
            return {"confirmed": confirmed}
