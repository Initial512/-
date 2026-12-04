"""Account-scoped, encrypted health synchronization without AI side effects."""

import hashlib
import json
import time
from uuid import UUID, uuid4
from fastapi import APIRouter, Depends, Response
from sqlalchemy import delete, func, select, text, tuple_
from sqlalchemy.orm import Session
from app.auth import Fault
from app.auth_schemas import CURRENT_AGREEMENTS
from app.content_vault import ContentVault
from app.db import (
    AccountAgreement,
    HealthRecord,
    HealthRecordVersion,
    HealthSyncBatch,
    HealthSyncBatchResult,
    HealthSyncChange,
    HealthSyncConflict,
    HealthSyncConsent,
    HealthSyncHead,
    HealthSyncOperation,
    HealthSyncReset,
    HealthSyncSnapshot,
    HealthSyncSnapshotItem,
)
from app.meal_photos import (
    PHOTO_CONSENT_VERSION,
    apply_photo_deletions,
    historical_deleted_photo_ids,
    install_photo_routes,
    photo_manifest,
    photo_nutrition_deletions,
    purge_photos,
)
from app.sync_schemas import (
    HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION,
    MAX_PAYLOAD_BYTES,
    SyncBootstrap,
    SyncConsent,
    SyncConsentRevoked,
    SyncConsentStatus,
    SyncPull,
    SyncPush,
    SyncReset,
)

MISSING = object()
CONFLICT = object()
MEAL_ITEM_FIELDS = {"food_items", "items", "foods", "photos"}
SNAPSHOT_TTL_SECONDS = 86400
SNAPSHOTS_PER_USER = 4
CURSOR_SNAPSHOT_PREFIX = "v2:"


class MealPhotoRemovalRejected(Exception):
    pass


def preserve_unofficial_photos(before, after):
    previous = photo_manifest(before)
    unofficial = {
        photo_id
        for photo_id, photo in previous.items()
        if photo.get("official") is False
    }
    if not unofficial or not isinstance(after.get("photos"), list):
        return after
    changed = False
    photos = []
    for item in after["photos"]:
        if (
            isinstance(item, dict)
            and isinstance(photo_id := item.get("id"), str)
            and photo_id in unofficial
            and item.get("official") is not False
        ):
            photos.append({**item, "official": False})
            changed = True
        else:
            photos.append(item)
    return {**after, "photos": photos} if changed else after


def has_meal_description(payload):
    meal = payload.get("meal")
    description = meal.get("user_description") if isinstance(meal, dict) else None
    return (
        bool(description.strip())
        if isinstance(description, str)
        else description is not None
    )


def removes_last_meal_photo(
    meal_id, before, after, base, historical_deleted=frozenset()
):
    current = photo_manifest(before)
    unofficial = {
        photo_id
        for photo_id, photo in current.items()
        if photo.get("official") is False
    }

    def official(photo_id, photo, *, respect_history=True):
        return (
            (not respect_history or photo_id not in historical_deleted)
            and photo.get("status") != "deleted"
            and photo.get("official") is not False
            and photo_id not in unofficial
        )

    if not any(official(photo_id, photo) for photo_id, photo in current.items()):
        return False
    incoming = photo_manifest(after)
    # Judge the final merged snapshot after applying historical deletion tombstones,
    # including a new official photo added by this operation.
    if any(official(photo_id, photo) for photo_id, photo in incoming.items()):
        return False
    # Legacy standalone photo-only deletes still preserve their existing semantics.
    return bool(
        photo_nutrition_deletions(incoming, meal_id)
        or photo_nutrition_deletions(current, meal_id)
    ) or (
        base is not None
        and sum(
            official(photo_id, photo, respect_history=False)
            for photo_id, photo in photo_manifest(base).items()
        )
        > 1
    )


def cursor_snapshot_id(snapshot_id: UUID) -> str:
    return CURSOR_SNAPSHOT_PREFIX + snapshot_id.hex


def public_snapshot_id(stored_id: str) -> str:
    if stored_id.startswith(CURSOR_SNAPSHOT_PREFIX):
        return str(UUID(stored_id[len(CURSOR_SNAPSHOT_PREFIX) :]))
    return stored_id


def snapshot_generation(snapshot: HealthSyncSnapshot) -> int:
    if snapshot.id.startswith(CURSOR_SNAPSHOT_PREFIX):
        return -snapshot.generation
    return snapshot.generation


def delete_snapshots(db, ids):
    if ids:
        db.execute(
            delete(HealthSyncSnapshotItem).where(
                HealthSyncSnapshotItem.snapshot_id.in_(ids)
            )
        )
        db.execute(delete(HealthSyncSnapshot).where(HealthSyncSnapshot.id.in_(ids)))


def purge_expired_snapshots(db, now, limit):
    ids = db.scalars(
        select(HealthSyncSnapshot.id)
        .where(HealthSyncSnapshot.created_at <= now - SNAPSHOT_TTL_SECONDS)
        .order_by(HealthSyncSnapshot.created_at, HealthSyncSnapshot.id)
        .limit(limit)
        .with_for_update(skip_locked=True)
    ).all()
    delete_snapshots(db, ids)
    return len(ids) == limit


def canonical(value):
    return json.dumps(
        value,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
        allow_nan=False,
    )


def digest(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


def merge_value(base, current, incoming):
    if incoming is MISSING or base is MISSING:
        if incoming is base:
            return current
        if current is MISSING:
            return incoming
        other = base if incoming is MISSING else incoming
        return incoming if canonical(current) == canonical(other) else CONFLICT
    incoming_key = canonical(incoming)
    base_key = canonical(base)
    if incoming_key == base_key:
        return current
    if current is MISSING:
        return CONFLICT
    current_key = canonical(current)
    if current_key == base_key or incoming_key == current_key:
        return incoming
    return CONFLICT


def meal_details_edit(base, incoming):
    """Recognize edits to the meal type, record date, or intake ratio."""
    previous_meal, proposed_meal = base.get("meal"), incoming.get("meal")
    if not isinstance(previous_meal, dict) or not isinstance(proposed_meal, dict):
        return False

    def without(row, fields):
        return {key: value for key, value in row.items() if key not in fields}

    meal_fields = {"meal_type", "statistics_date", "captured_at_utc"}
    ignored_fields = meal_fields | {"updated_at"}
    if without(previous_meal, ignored_fields) != without(proposed_meal, ignored_fields):
        return False

    changed = any(
        previous_meal.get(field) != proposed_meal.get(field) for field in meal_fields
    )
    for field in ("foods", "corrections"):
        previous, proposed = base.get(field, []), incoming.get(field, [])
        if not all(
            isinstance(items, list)
            and all(
                isinstance(row, dict) and isinstance(row.get("id"), str)
                for row in items
            )
            for items in (previous, proposed)
        ):
            return False
        old_rows = {row["id"]: row for row in previous}
        new_rows = {row["id"]: row for row in proposed}
        if (
            len(old_rows) != len(previous)
            or len(new_rows) != len(proposed)
            or old_rows.keys() != new_rows.keys()
        ):
            return False
        for row_id, old in old_rows.items():
            new = new_rows[row_id]
            if without(old, {"intake_ratio", "updated_at"}) != without(
                new, {"intake_ratio", "updated_at"}
            ):
                return False
            changed |= old.get("intake_ratio", 1) != new.get("intake_ratio", 1)
    return changed


def central_meal_food_links(payload, meal_id):
    meal = payload.get("meal")
    foods = payload.get("foods")
    if (
        not isinstance(meal, dict)
        or meal.get("id") != meal_id
        or meal.get("deleted_at") is not None
        or meal.get("status") == "cancelled"
        or type(meal.get("revision")) is not int
        or not isinstance(foods, list)
    ):
        return {}
    photos = photo_manifest(payload)
    linked = {}
    for food in foods:
        if (
            not isinstance(food, dict)
            or food.get("meal_id") != meal_id
            or food.get("meal_revision") != meal["revision"]
            or food.get("status") != "active"
        ):
            continue
        job_id, photo_id = food.get("source_job_id"), food.get("source_photo_id")
        if not isinstance(job_id, str) or not job_id or not isinstance(photo_id, str):
            continue
        photo = photos.get(photo_id)
        if (
            not photo
            or photo.get("meal_id") != meal_id
            or photo.get("status") not in ("local_saved", "missing")
        ):
            continue
        link = job_id, photo_id
        # A central meal has exactly one current food row, at candidate index zero.
        index = food.get("candidate_index")
        linked[link] = link not in linked and type(index) is int and index == 0
    return {
        link: photos[link[1]].get("sha256") for link, single in linked.items() if single
    }


def meal_source_link(row, meal_id):
    if not isinstance(row, dict) or row.get("meal_id") != meal_id:
        return None
    job_id, photo_id = row.get("id"), row.get("photo_id")
    if isinstance(job_id, str) and isinstance(photo_id, str):
        return job_id, photo_id
    return None


def preserve_central_meal_sources(meal_id, before, after):
    previous = before.get("sources")
    incoming = after.get("sources")
    previous = previous if isinstance(previous, list) else []
    incoming = incoming if isinstance(incoming, list) else []
    if not any(
        isinstance(row, dict) and "central_meal" in row for row in previous + incoming
    ):
        return after

    current_links = central_meal_food_links(after, meal_id)
    previous_links = central_meal_food_links(before, meal_id)
    saved = {}
    for row in previous:
        link = meal_source_link(row, meal_id)
        if (
            link not in current_links
            or link not in previous_links
            or current_links[link] != previous_links[link]
        ):
            continue
        data = row.get("central_meal")
        if not isinstance(data, dict) or type(data.get("grams")) not in (int, float):
            continue
        if "ingredients" in data and "analysis" in data:
            continue
        name_fields = ("dishes", "ingredients") if "ingredients" in data else ("dishes",)
        if not all(
            isinstance(items, list) and all(isinstance(name, str) for name in items)
            for items in (data.get(field) for field in name_fields)
        ):
            continue
        if not all(
            type(row.get(key)) in (int, float) for key in ("created_at", "updated_at")
        ):
            continue
        saved[link] = {
            "id": row["id"],
            "meal_id": meal_id,
            "photo_id": row["photo_id"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
            "central_meal": {key: data[key] for key in (*name_fields, "grams")},
        }

    merged = []
    present_jobs = set()
    for row in incoming:
        if not isinstance(row, dict):
            merged.append(row)
            continue
        if isinstance(row.get("id"), str):
            present_jobs.add(row["id"])
        link = meal_source_link(row, meal_id)
        if "central_meal" in row and (
            link not in current_links
            or (link in previous_links and previous_links[link] != current_links[link])
        ):
            row = {key: value for key, value in row.items() if key != "central_meal"}
        elif "central_meal" not in row and link in saved:
            row = {**row, "central_meal": saved[link]["central_meal"]}
        merged.append(row)

    # Devices that restored without recognition JSON can omit the whole source row.
    merged.extend(row for link, row in saved.items() if link[0] not in present_jobs)
    return {**after, "sources": merged} if merged != incoming else after


class HealthSync:
    def __init__(self, engine, cfg, clock=None, *, locked_active_user):
        self.engine, self.cfg, self.clock = engine, cfg, clock or time.time
        self.locked_active_user = locked_active_user
        self.vault = None
        if cfg.health_content_key_file:
            try:
                self.vault = ContentVault(cfg.health_content_key_file)
            except ValueError:
                pass

    def now(self):
        return int(self.clock())

    def require_vault(self):
        if self.vault is None:
            raise Fault(503, "sync_unavailable")

    def aad(self, user_id, entity_type, entity_id, revision, kind):
        return canonical(
            ["qingshi-health-v1", user_id, entity_type, entity_id, revision, kind]
        )

    def seal(self, value, user_id, entity_type, entity_id, revision, kind="record"):
        return self.vault.seal(
            value, self.aad(user_id, entity_type, entity_id, revision, kind)
        )

    def open(self, value, user_id, entity_type, entity_id, revision, kind="record"):
        return self.vault.open(
            value, self.aad(user_id, entity_type, entity_id, revision, kind)
        )

    def ensure_head(self, db, user_id):
        head = db.get(HealthSyncHead, user_id)
        if head is None:
            head = HealthSyncHead(user_id=user_id, generation=1, cursor=0)
            db.add(head)
            db.flush()
        return head

    def authorized_head(self, db, who, *, read_only=False):
        self.require_vault()
        user_id = self.locked_active_user(db, who, read_only=read_only).id
        head = db.scalar(self._account_consent_query(user_id, HealthSyncHead))
        if head is None:
            raise Fault(403, "sync_consent_required")
        return head

    def account_photo_receipt(self, db, user_id):
        return db.scalar(
            self._account_consent_query(user_id, HealthSyncConsent.photo_receipt)
        )

    def _account_consent_query(self, user_id, column):
        return (
            select(column)
            .select_from(HealthSyncConsent)
            .join(HealthSyncHead, HealthSyncHead.user_id == HealthSyncConsent.user_id)
            .where(
                HealthSyncConsent.user_id == user_id,
                HealthSyncConsent.privacy_version == HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION,
                HealthSyncConsent.photo_receipt.is_not(None),
            )
            .limit(1)
        )

    def ensure_account_consent(self, db, user_id, device_id, requested):
        if requested not in ("check", HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION):
            raise Fault(409, "agreement_version_changed")
        self.require_vault()
        if self.account_photo_receipt(db, user_id) is not None:
            return
        if requested == "check":
            raise Fault(403, "sync_consent_required")
        agreement = (user_id, CURRENT_AGREEMENTS.terms_version, CURRENT_AGREEMENTS.privacy_version)
        if db.get(AccountAgreement, agreement) is None:
            raise Fault(403, "photo_policy_required")
        self.ensure_head(db, user_id)
        key = (user_id, device_id, HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION)
        saved = db.get(HealthSyncConsent, key)
        if saved is None:
            db.add(HealthSyncConsent(
                user_id=user_id, device_id=device_id, privacy_version=key[2],
                accepted_at=self.now(), photo_receipt=str(uuid4()),
            ))
        else:
            saved.photo_receipt = str(uuid4())
            saved.accepted_at = self.now()

    def consent(self, who, body: SyncConsent):
        if body.privacy_version != HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION:
            raise Fault(409, "agreement_version_changed")
        with Session(self.engine) as db, db.begin():
            if self.engine.dialect.name == "sqlite":
                # SQLite ignores the user row lock used to serialize receipt issuance.
                db.execute(text("BEGIN IMMEDIATE"))
            user_id = self.locked_active_user(db, who).id
            self.ensure_account_consent(
                db, user_id, body.device_id, body.privacy_version
            )
            return {"status": "accepted"}

    def consent_status(self, who):
        with Session(self.engine) as db, db.begin():
            user_id = self.locked_active_user(db, who, read_only=True).id
            receipt = self.account_photo_receipt(db, user_id) if self.vault else None
            can_revoke = receipt is not None or db.scalar(
                select(HealthSyncConsent.user_id)
                .where(
                    HealthSyncConsent.user_id == user_id,
                    HealthSyncConsent.privacy_version != PHOTO_CONSENT_VERSION,
                )
                .limit(1)
            ) is not None
            return {
                "enabled": receipt is not None,
                "can_revoke": can_revoke,
                "photo_receipt": receipt,
            }

    def revoke_consent(self, who):
        with Session(self.engine) as db, db.begin():
            user_id = self.locked_active_user(db, who).id
            db.execute(delete(HealthSyncConsent).where(HealthSyncConsent.user_id == user_id))
            return {"enabled": False}

    def version(self, db, user_id, entity_type, entity_id, revision):
        return db.get(HealthRecordVersion, (user_id, entity_type, entity_id, revision))

    def record_view(self, version, cache=None):
        key = (version.entity_type, version.entity_id, version.revision)
        if cache is not None and key in cache:
            return cache[key]
        view = {
            "entity_type": version.entity_type,
            "entity_id": version.entity_id,
            "revision": version.revision,
            "deleted": version.deleted,
            "payload": self.open(
                version.payload,
                version.user_id,
                version.entity_type,
                version.entity_id,
                version.revision,
                "version",
            ),
        }
        if cache is not None:
            cache[key] = view
        return view

    def load_versions(self, db, user_id, keys):
        if not keys:
            return {}
        return {
            (row.entity_type, row.entity_id, row.revision): row
            for row in db.scalars(
                select(HealthRecordVersion).where(
                    HealthRecordVersion.user_id == user_id,
                    tuple_(
                        HealthRecordVersion.entity_type,
                        HealthRecordVersion.entity_id,
                        HealthRecordVersion.revision,
                    ).in_(sorted(keys)),
                )
            )
        }

    def result_views(self, db, user_id, rows, versions, records):
        keys = {
            (row.entity_type, row.entity_id, row.revision)
            for row in rows
            if row.revision
        }
        versions.update(self.load_versions(db, user_id, keys - versions.keys()))
        results = []
        for row in rows:
            result = {
                "operation_id": row.operation_id,
                "status": row.status,
                "entity_type": row.entity_type,
                "entity_id": row.entity_id,
                "revision": row.revision,
            }
            version = versions.get((row.entity_type, row.entity_id, row.revision))
            if version is not None:
                result["record"] = self.record_view(version, records)
            results.append(result)
        return results

    def batch_results(self, db, user_id, batch_id):
        rows = db.scalars(
            select(HealthSyncBatchResult)
            .where(
                HealthSyncBatchResult.user_id == user_id,
                HealthSyncBatchResult.batch_id == batch_id,
            )
            .order_by(HealthSyncBatchResult.position)
        ).all()
        return self.result_views(db, user_id, rows, {}, {})

    def bootstrap(self, who, body: SyncBootstrap):
        user_id = who[0].id
        with Session(self.engine) as db, db.begin():
            head = self.authorized_head(db, who)
            if body.generation is not None and body.generation != head.generation:
                raise Fault(409, "generation_changed")
            now = self.now()
            snapshot = None
            if body.snapshot_id is None:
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
                        if (snapshot_generation(row), row.cursor)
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
                        HealthSyncSnapshot.id.in_(
                            (
                                cursor_snapshot_id(body.snapshot_id),
                                str(body.snapshot_id),
                            )
                        ),
                        HealthSyncSnapshot.user_id == user_id,
                    )
                    .with_for_update(read=True, key_share=True)
                )
                if (
                    snapshot is None
                    or snapshot.created_at <= now - SNAPSHOT_TTL_SECONDS
                ):
                    raise Fault(404, "snapshot_expired")
                if snapshot_generation(snapshot) != head.generation:
                    raise Fault(409, "generation_changed")
            if snapshot is None:
                # Cursor-pinned rows use a distinct id prefix and negated generation so
                # older materialized-only servers never reuse them or serve empty pages
                # during rolling upgrades or rollbacks (they return snapshot_expired or
                # materialize their own snapshot instead).
                snapshot = HealthSyncSnapshot(
                    id=cursor_snapshot_id(uuid4()),
                    user_id=user_id,
                    generation=-head.generation,
                    cursor=head.cursor,
                    created_at=now,
                )
                db.add(snapshot)
                db.flush()
            snap_generation = snapshot_generation(snapshot)
            if snapshot.cursor == head.cursor:
                page = (
                    select(
                        HealthRecord.user_id,
                        HealthRecord.entity_type,
                        HealthRecord.entity_id,
                        HealthRecord.revision,
                    )
                    .where(HealthRecord.user_id == user_id)
                    .order_by(HealthRecord.entity_type, HealthRecord.entity_id)
                    .offset(body.offset)
                    .limit(body.limit + 1)
                    .subquery()
                )
            else:
                later = (
                    select(
                        HealthSyncChange.entity_type,
                        HealthSyncChange.entity_id,
                        (func.min(HealthSyncChange.revision) - 1).label("revision"),
                    )
                    .where(
                        HealthSyncChange.user_id == user_id,
                        HealthSyncChange.generation == snap_generation,
                        HealthSyncChange.cursor > snapshot.cursor,
                    )
                    .group_by(HealthSyncChange.entity_type, HealthSyncChange.entity_id)
                    .subquery()
                )
                revision = func.coalesce(later.c.revision, HealthRecord.revision)
                page = (
                    select(
                        HealthRecord.user_id,
                        HealthRecord.entity_type,
                        HealthRecord.entity_id,
                        revision.label("revision"),
                    )
                    .outerjoin(
                        later,
                        (later.c.entity_type == HealthRecord.entity_type)
                        & (later.c.entity_id == HealthRecord.entity_id),
                    )
                    .where(
                        HealthRecord.user_id == user_id,
                        revision > 0,
                    )
                    .order_by(HealthRecord.entity_type, HealthRecord.entity_id)
                    .offset(body.offset)
                    .limit(body.limit + 1)
                    .subquery()
                )
            versions = db.scalars(
                select(HealthRecordVersion)
                .select_from(page)
                .join(
                    HealthRecordVersion,
                    (HealthRecordVersion.user_id == page.c.user_id)
                    & (HealthRecordVersion.entity_type == page.c.entity_type)
                    & (HealthRecordVersion.entity_id == page.c.entity_id)
                    & (HealthRecordVersion.revision == page.c.revision),
                )
                .order_by(page.c.entity_type, page.c.entity_id)
            ).all()
            records = [self.record_view(version) for version in versions[: body.limit]]
            return {
                "snapshot_id": public_snapshot_id(snapshot.id),
                "generation": snap_generation,
                "cursor": snapshot.cursor,
                "records": records,
                "next_offset": body.offset + len(records)
                if len(versions) > body.limit
                else None,
            }

    def archive(self, db, user_id, operation, current_revision, generation, reason):
        incoming_revision = current_revision + 1
        db.add(
            HealthSyncConflict(
                id=str(uuid4()),
                user_id=user_id,
                operation_id=str(operation.operation_id),
                entity_type=operation.entity_type,
                entity_id=operation.entity_id,
                base_revision=operation.base_revision,
                current_revision=current_revision,
                incoming_revision=incoming_revision,
                incoming_deleted=operation.deleted,
                incoming_payload=self.seal(
                    operation.payload,
                    user_id,
                    operation.entity_type,
                    operation.entity_id,
                    incoming_revision,
                    "conflict:" + str(operation.operation_id),
                ),
                schema_version=operation.schema_version,
                generation=generation,
                reason=reason,
                created_at=self.now(),
            )
        )

    def append(
        self,
        db,
        head,
        user_id,
        entity_type,
        entity_id,
        record,
        deleted,
        payload,
        schema_version,
        operation_id,
        *,
        reconcile_photo_cache=False,
        base_payload=None,
    ):
        revision = (record.revision if record else 0) + 1
        clear = {} if deleted else payload
        if entity_type == "meal":
            if deleted:
                purge_photos(db, user_id, entity_id)
            else:
                before = (
                    self.open(
                        record.payload, user_id, entity_type, entity_id, record.revision
                    )
                    if record
                    else {}
                )
                if reconcile_photo_cache:
                    normalized = self.reconcile_photo_cache(db, record, before, clear)
                    if (
                        normalized is not clear
                        and len(canonical(normalized).encode()) > MAX_PAYLOAD_BYTES
                    ):
                        raise Fault(422, "invalid_params")
                    clear = normalized
                preserved = preserve_unofficial_photos(before, clear)
                if (
                    preserved is not clear
                    and len(canonical(preserved).encode()) > MAX_PAYLOAD_BYTES
                ):
                    raise Fault(422, "invalid_params")
                clear = preserved
                historical_deleted = historical_deleted_photo_ids(
                    db, user_id, entity_id, before
                )
                if removes_last_meal_photo(
                    entity_id, before, clear, base_payload, historical_deleted
                ):
                    raise MealPhotoRemovalRejected("last_meal_photo")
                blocked = before.get("photo_removal_blocked")
                incoming_block = clear.get("photo_removal_blocked")
                unknown_attribution = (
                    blocked is True
                    or incoming_block is True
                    or has_meal_description(before)
                    or has_meal_description(clear)
                )
                if record is not None and (unknown_attribution or blocked is None):
                    before_photos = photo_manifest(before)
                    after_photos = photo_manifest(clear)
                    requested_nutrition = photo_nutrition_deletions(
                        after_photos, entity_id
                    ) - photo_nutrition_deletions(before_photos, entity_id)
                    if requested_nutrition:
                        raise MealPhotoRemovalRejected("photo_attribution_unknown")
                    if unknown_attribution:
                        before_deleted = {
                            photo_id
                            for photo_id, item in before_photos.items()
                            if item.get("status") == "deleted"
                        }
                        after_deleted = {
                            photo_id
                            for photo_id, item in after_photos.items()
                            if item.get("status") == "deleted"
                        } | (before_photos.keys() - after_photos.keys())
                        if (after_deleted - before_deleted) - historical_deleted:
                            raise MealPhotoRemovalRejected("photo_attribution_unknown")
                    if blocked is True and clear.get("photo_removal_blocked") is not True:
                        guarded = {**clear, "photo_removal_blocked": True}
                        if len(canonical(guarded).encode()) > MAX_PAYLOAD_BYTES:
                            raise Fault(422, "invalid_params")
                        clear = guarded
                clear = apply_photo_deletions(db, user_id, entity_id, before, clear)
                enriched = preserve_central_meal_sources(entity_id, before, clear)
                if (
                    enriched is not clear
                    and len(canonical(enriched).encode()) > MAX_PAYLOAD_BYTES
                ):
                    raise Fault(422, "invalid_params")
                clear = enriched
        head.cursor += 1
        confirmed_order = head.cursor if entity_type == "nutrition_plan" else None
        version = HealthRecordVersion(
            user_id=user_id,
            entity_type=entity_type,
            entity_id=entity_id,
            revision=revision,
            deleted=deleted,
            schema_version=schema_version,
            generation=head.generation,
            payload=self.seal(
                clear, user_id, entity_type, entity_id, revision, "version"
            ),
            operation_id=operation_id,
            confirmed_order=confirmed_order,
            created_at=self.now(),
        )
        db.add(version)
        values = dict(
            revision=revision,
            deleted=deleted,
            schema_version=schema_version,
            generation=head.generation,
            payload=self.seal(clear, user_id, entity_type, entity_id, revision),
            confirmed_order=confirmed_order,
            updated_at=self.now(),
        )
        if record is None:
            record = HealthRecord(
                user_id=user_id,
                entity_type=entity_type,
                entity_id=entity_id,
                **values,
            )
            db.add(record)
        else:
            for key, value in values.items():
                setattr(record, key, value)
        db.add(
            HealthSyncChange(
                user_id=user_id,
                cursor=head.cursor,
                generation=head.generation,
                entity_type=entity_type,
                entity_id=entity_id,
                revision=revision,
            )
        )
        return version

    def reconcile_photo_cache(self, db, version, before, incoming):
        """A legacy client can re-export an older local JPEG in a details-only edit."""
        incoming_photos = photo_manifest(incoming)
        if (
            version.revision <= 1
            or not incoming_photos
            or len(incoming_photos) != len(incoming["photos"])
        ):
            return incoming
        base_photos = photo_manifest(before)
        echoed = {}
        for photo_id, photo in incoming_photos.items():
            base = base_photos.get(photo_id)
            if (
                base
                and base.get("status") in ("local_saved", "missing")
                and photo.get("status") == "local_saved"
                and photo.get("meal_id") == base.get("meal_id") == version.entity_id
                and isinstance(photo.get("sha256"), str)
                and photo["sha256"] != base.get("sha256")
            ):
                echoed[photo_id] = {
                    key: value for key, value in photo.items() if key != "status"
                }
        if not echoed or not meal_details_edit(before, incoming):
            return incoming

        # The earlier descriptor must be in this user's history of the same
        # meal and generation. A new JPEG must still take the normal write path.
        older = db.scalars(
            select(HealthRecordVersion)
            .where(
                HealthRecordVersion.user_id == version.user_id,
                HealthRecordVersion.entity_type == "meal",
                HealthRecordVersion.entity_id == version.entity_id,
                HealthRecordVersion.generation == version.generation,
                HealthRecordVersion.revision < version.revision,
                HealthRecordVersion.deleted.is_(False),
            )
            .order_by(HealthRecordVersion.revision.desc())
        ).yield_per(16)
        stale = set()
        try:
            for earlier in older:
                past = photo_manifest(self.record_view(earlier)["payload"])
                for photo_id in echoed.keys() & past.keys():
                    photo = past[photo_id]
                    if photo.get("status") in ("local_saved", "missing") and echoed[
                        photo_id
                    ] == {
                        key: value for key, value in photo.items() if key != "status"
                    }:
                        stale.add(photo_id)
                if stale == echoed.keys():
                    break
        finally:
            older.close()
        if not stale:
            return incoming

        result = {
            **incoming,
            "photos": [
                base_photos[item["id"]]
                if isinstance(item, dict)
                and isinstance(item.get("id"), str)
                and item["id"] in stale
                else item
                for item in incoming["photos"]
            ],
        }
        if isinstance(sources := incoming.get("sources"), list):
            # Those incoming labels describe the older cached JPEG. The usual
            # source preservation step can still carry forward verified labels for the current JPEG.
            result["sources"] = [
                {key: value for key, value in row.items() if key != "central_meal"}
                if (link := meal_source_link(row, version.entity_id)) is not None
                and link[1] in stale
                else row
                for row in sources
            ]
        return result

    def merge_items(self, base, current, incoming, photos=False):
        if not all(isinstance(value, list) for value in (base, current, incoming)):
            return False, None

        def indexed(value):
            result = {}
            order = []
            for item in value:
                if not isinstance(item, dict) or not isinstance(item.get("id"), str):
                    return None
                try:
                    key = str(UUID(item["id"]))
                except ValueError:
                    return None
                if key != item["id"] or key in result:
                    return None
                result[key] = item
                order.append(key)
            return result, order

        parsed = [indexed(value) for value in (base, current, incoming)]
        if any(value is None for value in parsed):
            return False, None
        (
            (base_items, _),
            (current_items, current_order),
            (incoming_items, incoming_order),
        ) = parsed
        merged = {}
        for key in set(base_items) | set(current_items) | set(incoming_items):
            b = base_items.get(key, MISSING)
            c = current_items.get(key, MISSING)
            i = incoming_items.get(key, MISSING)
            if photos and any(
                isinstance(photo, dict) and photo.get("official") is False
                for photo in (b, c, i)
            ):
                if isinstance(b, dict) and "official" not in b:
                    b = {**b, "official": False}
                if isinstance(c, dict) and "official" not in c:
                    c = {**c, "official": False}
                if isinstance(i, dict) and "official" not in i:
                    i = {**i, "official": False}
            deleted = (
                next(
                    (
                        item
                        for item in (c, i)
                        if isinstance(item, dict) and item.get("status") == "deleted"
                    ),
                    None,
                )
                if photos
                else None
            )
            if deleted is not None:
                merged[key] = deleted
                if any(
                    isinstance(photo, dict)
                    and photo.get("status") == "deleted"
                    and photo.get("meal_id") == deleted.get("meal_id")
                    and photo.get("nutrition_deleted") is True
                    for photo in (c, i)
                ):
                    merged[key] = {**deleted, "nutrition_deleted": True}
            elif photos and b is not MISSING and (c is MISSING or i is MISSING):
                merged[key] = {**b, "status": "deleted"}
            else:
                value = merge_value(b, c, i)
                if value is CONFLICT:
                    return False, None
                merged[key] = value
        order = current_order + [
            key for key in incoming_order if key not in current_items
        ]
        return True, [merged[key] for key in order if merged[key] is not MISSING]

    def merge(self, entity_type, base, current, incoming):
        if not all(isinstance(value, dict) for value in (base, current, incoming)):
            return False, None
        merged = dict(current)
        for key in set(base) | set(current) | set(incoming):
            b, c, i = (
                base.get(key, MISSING),
                current.get(key, MISSING),
                incoming.get(key, MISSING),
            )
            if (
                entity_type == "meal"
                and key == "photo_removal_blocked"
                and (c is True or i is True)
            ):
                merged[key] = True
                continue
            value = merge_value(b, c, i)
            if value is CONFLICT:
                if entity_type == "meal" and key in MEAL_ITEM_FIELDS:
                    ok, value = self.merge_items(b, c, i, photos=key == "photos")
                    if not ok:
                        return False, None
                else:
                    return False, None
            if value is MISSING:
                merged.pop(key, None)
            else:
                merged[key] = value
        return True, merged

    def apply(self, db, head, user_id, operation, versions, records):
        record = db.get(
            HealthRecord,
            (user_id, operation.entity_type, operation.entity_id),
            with_for_update=True,
        )
        current_revision = record.revision if record else 0

        def conflict(reason, base_payload=None):
            self.archive(
                db, user_id, operation, current_revision, head.generation, reason
            )
            if (
                operation.entity_type == "meal"
                and record
                and not record.deleted
                and not operation.deleted
            ):
                current = self.open(
                    record.payload,
                    user_id,
                    "meal",
                    operation.entity_id,
                    current_revision,
                )
                incoming_blocked = operation.payload.get("photo_removal_blocked") is True
                needs_block = (
                    incoming_blocked
                    and current.get("photo_removal_blocked") is not True
                )
                reduced = None
                if reason not in {"last_meal_photo", "photo_attribution_unknown"}:
                    incoming = photo_manifest(operation.payload)
                    deleted_ids = {
                        photo_id
                        for photo_id, photo in incoming.items()
                        if photo.get("status") == "deleted"
                    }
                    if base_payload is not None and isinstance(
                        operation.payload.get("photos"), list
                    ):
                        deleted_ids.update(
                            photo_manifest(base_payload).keys() - incoming.keys()
                        )
                    current_photos = photo_manifest(current)
                    nutrition_deleted = photo_nutrition_deletions(
                        incoming, operation.entity_id
                    )
                    new_nutrition_deletions = nutrition_deleted - photo_nutrition_deletions(
                        current_photos, operation.entity_id
                    )
                    if new_nutrition_deletions or any(
                        photo_id in deleted_ids and item.get("status") != "deleted"
                        for photo_id, item in current_photos.items()
                    ):
                        def reduce_photo(item):
                            if not isinstance(item, dict) or not isinstance(
                                photo_id := item.get("id"), str
                            ):
                                return item
                            if photo_id in nutrition_deleted:
                                return {
                                    **item,
                                    "status": "deleted",
                                    "nutrition_deleted": True,
                                }
                            if photo_id in deleted_ids:
                                return {**item, "status": "deleted"}
                            return item

                        items = current.get("photos")
                        reduced = {
                            **current,
                            **(
                                {"photo_removal_blocked": True}
                                if incoming_blocked
                                else {}
                            ),
                            "photos": (
                                [reduce_photo(item) for item in items]
                                if isinstance(items, list)
                                else []
                            )
                            + [
                                incoming[photo_id]
                                for photo_id in incoming
                                if photo_id in new_nutrition_deletions
                                and photo_id not in current_photos
                            ],
                        }
                if reduced is not None:
                    try:
                        version = self.append(
                            db,
                            head,
                            user_id,
                            "meal",
                            operation.entity_id,
                            record,
                            False,
                            reduced,
                            record.schema_version,
                            str(operation.operation_id),
                            base_payload=base_payload,
                        )
                        return "conflict", version.revision, version
                    except MealPhotoRemovalRejected:
                        pass
                if needs_block:
                    guarded = {**current, "photo_removal_blocked": True}
                    if len(canonical(guarded).encode()) <= MAX_PAYLOAD_BYTES:
                        version = self.append(
                            db,
                            head,
                            user_id,
                            "meal",
                            operation.entity_id,
                            record,
                            False,
                            guarded,
                            record.schema_version,
                            str(operation.operation_id),
                            base_payload=base_payload,
                        )
                        return "conflict", version.revision, version
            return "conflict", current_revision, None

        if operation.base_revision == 0:
            # A device can delete a record after the server received its create
            # but the device missed the acknowledgement and has no revision.
            if record is not None and not operation.deleted:
                return conflict("already_exists")
            version = self.append(
                db,
                head,
                user_id,
                operation.entity_type,
                operation.entity_id,
                record,
                operation.deleted,
                operation.payload,
                operation.schema_version,
                str(operation.operation_id),
            )
            return "accepted", version.revision, version
        if record is None or operation.base_revision > current_revision:
            return conflict("base_unavailable")
        base_key = (
            operation.entity_type,
            operation.entity_id,
            operation.base_revision,
        )
        base = versions.get(base_key)
        if base is None:
            return conflict("base_unavailable")
        if record.deleted and not operation.deleted:
            return conflict("delete_wins")

        payload = operation.payload
        deleted = operation.deleted
        base_payload = None
        if operation.base_revision != current_revision:
            if operation.deleted:
                payload = {}
            elif operation.entity_type == "nutrition_plan":
                pass
            else:
                if operation.entity_type not in {"profile", "meal"}:
                    return conflict("stale_base")
                base_payload = self.record_view(base, records)["payload"]
                current_key = (
                    operation.entity_type, operation.entity_id, current_revision
                )
                if current_key not in versions:
                    versions[current_key] = self.version(db, user_id, *current_key)
                current_payload = self.record_view(versions[current_key], records)[
                    "payload"
                ]
                if operation.entity_type == "meal":
                    payload = self.reconcile_photo_cache(
                        db, base, base_payload, payload
                    )
                ok, payload = self.merge(
                    operation.entity_type,
                    base_payload,
                    current_payload,
                    payload,
                )
                if not ok or len(canonical(payload).encode()) > MAX_PAYLOAD_BYTES:
                    return conflict("incompatible_changes", base_payload)
        try:
            version = self.append(
                db,
                head,
                user_id,
                operation.entity_type,
                operation.entity_id,
                record,
                deleted,
                payload,
                operation.schema_version,
                str(operation.operation_id),
                reconcile_photo_cache=operation.base_revision == current_revision,
                base_payload=base_payload,
            )
        except MealPhotoRemovalRejected as rejected:
            return conflict(str(rejected))
        return "accepted", version.revision, version

    def push(self, who, body: SyncPush):
        user_id = who[0].id
        batch_hash = digest(
            {
                "generation": body.generation,
                "operations": [op.model_dump(mode="json") for op in body.operations],
            }
        )
        with Session(self.engine) as db, db.begin():
            head = self.authorized_head(db, who)
            batch = db.get(HealthSyncBatch, (user_id, str(body.batch_id)))
            if body.generation != head.generation:
                raise Fault(409, "generation_changed")
            if batch is not None:
                if (
                    batch.generation != body.generation
                    or batch.request_hash != batch_hash
                ):
                    raise Fault(409, "idempotency_conflict")
                return {
                    "generation": batch.generation,
                    "results": self.batch_results(db, user_id, str(body.batch_id)),
                }
            operation_ids = [
                str(operation.operation_id) for operation in body.operations
            ]
            existing_by_id = {}
            reset_ids = set()
            if operation_ids:
                existing_by_id = {
                    row.operation_id: row
                    for row in db.scalars(
                        select(HealthSyncOperation).where(
                            HealthSyncOperation.user_id == user_id,
                            HealthSyncOperation.operation_id.in_(operation_ids),
                        )
                    )
                }
                reset_ids = set(
                    db.scalars(
                        select(HealthSyncReset.operation_id).where(
                            HealthSyncReset.user_id == user_id,
                            HealthSyncReset.operation_id.in_(operation_ids),
                        )
                    )
                )
            operations = {}
            for operation in body.operations:
                operation_id = str(operation.operation_id)
                operation_hash = digest(operation.model_dump(mode="json"))
                existing = existing_by_id.get(operation_id)
                if operation_id in reset_ids or (
                    existing is not None
                    and (
                        existing.generation != head.generation
                        or existing.request_hash != operation_hash
                    )
                ):
                    raise Fault(409, "idempotency_conflict")
                operations[operation_id] = (operation, operation_hash, existing)
            base_keys = {
                (operation.entity_type, operation.entity_id, operation.base_revision)
                for operation, _, existing in operations.values()
                if existing is None and operation.base_revision
            }
            versions = self.load_versions(db, user_id, base_keys)
            records = {}
            db.add(
                HealthSyncBatch(
                    user_id=user_id,
                    batch_id=str(body.batch_id),
                    generation=body.generation,
                    request_hash=batch_hash,
                    created_at=self.now(),
                )
            )
            result_rows = []
            for position, operation in enumerate(body.operations):
                operation_id = str(operation.operation_id)
                _, operation_hash, existing = operations[operation_id]
                if existing is not None:
                    status, revision = "duplicate", existing.result_revision
                else:
                    status, revision, version = self.apply(
                        db, head, user_id, operation, versions, records
                    )
                    if version is not None:
                        versions[
                            (operation.entity_type, operation.entity_id, revision)
                        ] = version
                    db.add(
                        HealthSyncOperation(
                            user_id=user_id,
                            operation_id=operation_id,
                            request_hash=operation_hash,
                            entity_type=operation.entity_type,
                            entity_id=operation.entity_id,
                            result_status=status,
                            result_revision=revision,
                            generation=head.generation,
                            created_at=self.now(),
                        )
                    )
                row = HealthSyncBatchResult(
                    user_id=user_id,
                    batch_id=str(body.batch_id),
                    operation_id=operation_id,
                    position=position,
                    status=status,
                    entity_type=operation.entity_type,
                    entity_id=operation.entity_id,
                    revision=revision,
                )
                db.add(row)
                result_rows.append(row)
            return {
                "generation": head.generation,
                "results": self.result_views(db, user_id, result_rows, versions, records),
            }

    def pull(self, who, body: SyncPull):
        user_id = who[0].id
        with Session(self.engine) as db, db.begin():
            head = self.authorized_head(db, who, read_only=True)
            if body.generation != head.generation:
                raise Fault(409, "generation_changed")
            if body.cursor > head.cursor:
                raise Fault(409, "cursor_invalid")
            rows = db.execute(
                select(HealthSyncChange, HealthRecordVersion)
                .join(
                    HealthRecordVersion,
                    (HealthRecordVersion.user_id == HealthSyncChange.user_id)
                    & (HealthRecordVersion.entity_type == HealthSyncChange.entity_type)
                    & (HealthRecordVersion.entity_id == HealthSyncChange.entity_id)
                    & (HealthRecordVersion.revision == HealthSyncChange.revision),
                )
                .where(
                    HealthSyncChange.user_id == user_id,
                    HealthSyncChange.cursor > body.cursor,
                    HealthSyncChange.cursor <= head.cursor,
                )
                .order_by(HealthSyncChange.cursor)
                .limit(body.limit + 1)
            ).all()
            changes = []
            for change, version in rows[: body.limit]:
                record = self.record_view(version)
                changes.append({"cursor": change.cursor, **record})
            return {
                "generation": head.generation,
                "changes": changes,
                "next_cursor": changes[-1]["cursor"] if changes else body.cursor,
                "has_more": len(rows) > body.limit,
            }

    def reset(self, who, body: SyncReset):
        user_id = who[0].id
        request_hash = digest(
            {"device_id": body.device_id, "generation": body.generation}
        )
        with Session(self.engine) as db, db.begin():
            head = self.authorized_head(db, who)
            operation_id = str(body.operation_id)
            prior = db.get(HealthSyncReset, (user_id, operation_id))
            if prior is not None:
                if prior.request_hash != request_hash:
                    raise Fault(409, "idempotency_conflict")
                if prior.generation != head.generation:
                    raise Fault(409, "generation_changed")
                return {"generation": prior.generation}
            if db.get(HealthSyncOperation, (user_id, operation_id)) is not None:
                raise Fault(409, "idempotency_conflict")
            if body.generation != head.generation:
                raise Fault(409, "generation_changed")
            # A reset is not an ordinary tombstone: old devices are fenced by generation,
            # so health payloads need not and must not remain readable in prior versions.
            # Keep only non-content snapshot metadata and idempotency receipts.
            for model in (
                HealthSyncSnapshotItem,
                HealthSyncConflict,
                HealthSyncChange,
                HealthRecordVersion,
                HealthRecord,
            ):
                db.execute(delete(model).where(model.user_id == user_id))
            purge_photos(db, user_id)
            head.generation += 1
            db.add(
                HealthSyncReset(
                    user_id=user_id,
                    operation_id=operation_id,
                    generation=head.generation,
                    request_hash=request_hash,
                    created_at=self.now(),
                )
            )
            return {"generation": head.generation}

    def install(self, app, principal):
        router = APIRouter(prefix="/v1/sync")

        @router.post("/consent")
        def consent(body: SyncConsent, who=Depends(principal)):
            return self.consent(who, body)

        @router.get("/consent", response_model=SyncConsentStatus)
        def consent_status(response: Response, who=Depends(principal)):
            response.headers["Cache-Control"] = "no-store"
            return self.consent_status(who)

        @router.delete("/consent", response_model=SyncConsentRevoked)
        def revoke_consent(who=Depends(principal)):
            return self.revoke_consent(who)

        @router.post("/bootstrap")
        def bootstrap(body: SyncBootstrap, who=Depends(principal)):
            return self.bootstrap(who, body)

        @router.post("/push")
        def push(body: SyncPush, who=Depends(principal)):
            return self.push(who, body)

        @router.post("/pull")
        def pull(body: SyncPull, who=Depends(principal)):
            return self.pull(who, body)

        @router.post("/reset")
        def reset(body: SyncReset, who=Depends(principal)):
            return self.reset(who, body)

        install_photo_routes(router, self, principal)
        app.include_router(router)


def delete_user_sync(db, user_id):
    purge_photos(db, user_id)
    for model in (
        HealthSyncSnapshotItem,
        HealthSyncSnapshot,
        HealthSyncBatchResult,
        HealthSyncBatch,
        HealthSyncConflict,
        HealthSyncOperation,
        HealthSyncReset,
        HealthSyncChange,
        HealthRecordVersion,
        HealthRecord,
        HealthSyncConsent,
        HealthSyncHead,
    ):
        db.execute(delete(model).where(model.user_id == user_id))
