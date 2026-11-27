"""Account-scoped, encrypted health synchronization without AI side effects."""

import hashlib
import json
import time
from uuid import UUID, uuid4
from fastapi import APIRouter, Depends, Response
from sqlalchemy import and_, delete, func, insert, literal, or_, select, tuple_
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
    install_photo_routes,
    photo_manifest,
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
HEALTH_SYNC_CONSENT_VERSION = "health-privacy-2026-11-27.1"
ACCOUNT_SYNC_CONSENT = or_(
    HealthSyncConsent.privacy_version == HEALTH_SYNC_CONSENT_VERSION,
    and_(
        HealthSyncConsent.privacy_version == HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION,
        HealthSyncConsent.photo_receipt.is_not(None),
    ),
)
MEAL_ITEM_FIELDS = {"food_items", "items", "foods", "photos"}
SNAPSHOT_TTL_SECONDS = 86400
SNAPSHOTS_PER_USER = 4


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


def same(left, right):
    if left is MISSING or right is MISSING:
        return left is right
    return canonical(left) == canonical(right)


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

    def active_head(self, db, who):
        return self.ensure_head(db, self.locked_active_user(db, who).id)

    def ensure_head(self, db, user_id):
        head = db.get(HealthSyncHead, user_id)
        if head is None:
            head = HealthSyncHead(user_id=user_id, generation=1, cursor=0)
            db.add(head)
            db.flush()
        return head

    def authorized_head(self, db, who, device_id, *, read_only=False):
        self.require_vault()
        user_id = self.locked_active_user(db, who, read_only=read_only).id
        head = db.get(HealthSyncHead, user_id)
        if head is None:
            raise Fault(403, "sync_consent_required")
        consent = db.scalar(
            select(HealthSyncConsent)
            .where(
                HealthSyncConsent.user_id == user_id,
                HealthSyncConsent.privacy_version != PHOTO_CONSENT_VERSION,
                or_(
                    HealthSyncConsent.device_id == device_id,
                    ACCOUNT_SYNC_CONSENT,
                ),
            )
            .limit(1)
        )
        if consent is None:
            raise Fault(403, "sync_consent_required")
        return head

    def account_photo_receipt(self, db, user_id):
        return db.scalar(
            select(HealthSyncConsent.photo_receipt).where(
                HealthSyncConsent.user_id == user_id,
                HealthSyncConsent.privacy_version == HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION,
                HealthSyncConsent.photo_receipt.is_not(None),
            ).limit(1)
        )

    def ensure_account_consent(self, db, user_id, device_id, requested):
        self.require_vault()
        if requested not in ("check", HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION):
            raise Fault(409, "agreement_version_changed")
        if self.account_photo_receipt(db, user_id):
            return
        if requested == "check":
            raise Fault(403, "sync_consent_required")
        agreement = (user_id, CURRENT_AGREEMENTS.terms_version, CURRENT_AGREEMENTS.privacy_version)
        if db.get(AccountAgreement, agreement) is None:
            raise Fault(403, "photo_policy_required")
        self.ensure_head(db, user_id)
        # Older revocations could leave device photo receipts behind.
        if not db.scalar(select(HealthSyncConsent.user_id).where(
            HealthSyncConsent.user_id == user_id,
            HealthSyncConsent.privacy_version != PHOTO_CONSENT_VERSION,
        ).limit(1)):
            db.execute(delete(HealthSyncConsent).where(HealthSyncConsent.user_id == user_id))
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
        user_id = who[0].id
        self.require_vault()
        if body.privacy_version == PHOTO_CONSENT_VERSION:
            raise Fault(403, "photo_consent_required")
        with Session(self.engine) as db, db.begin():
            if body.privacy_version == HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION:
                self.locked_active_user(db, who)
                self.ensure_account_consent(db, user_id, body.device_id, body.privacy_version)
                return {"status": "accepted"}
            self.active_head(db, who)
            key = (user_id, body.device_id, body.privacy_version)
            if db.get(HealthSyncConsent, key) is None:
                db.add(
                    HealthSyncConsent(
                        user_id=user_id,
                        device_id=body.device_id,
                        privacy_version=body.privacy_version,
                        accepted_at=self.now(),
                    )
                )
            return {"status": "accepted"}

    def consent_status(self, who):
        with Session(self.engine) as db, db.begin():
            user_id = self.locked_active_user(db, who, read_only=True).id
            receipt = db.execute(
                select(ACCOUNT_SYNC_CONSENT, HealthSyncConsent.photo_receipt)
                .where(
                    HealthSyncConsent.user_id == user_id,
                    HealthSyncConsent.privacy_version != PHOTO_CONSENT_VERSION,
                )
                .order_by(ACCOUNT_SYNC_CONSENT.desc(), HealthSyncConsent.photo_receipt.is_not(None).desc())
                .limit(1)
            ).first()
            return {
                "enabled": bool(receipt and receipt[0]),
                "can_revoke": receipt is not None,
                "photo_receipt": receipt[1] if receipt and receipt[0] else None,
            }

    def revoke_consent(self, who):
        with Session(self.engine) as db, db.begin():
            user_id = self.locked_active_user(db, who).id
            db.execute(delete(HealthSyncConsent).where(HealthSyncConsent.user_id == user_id))
            return {"enabled": False}

    def version(self, db, user_id, entity_type, entity_id, revision):
        return db.get(HealthRecordVersion, (user_id, entity_type, entity_id, revision))

    def record_view(self, version):
        return {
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

    def result_view(
        self,
        db,
        user_id,
        operation_id,
        status,
        entity_type,
        entity_id,
        revision,
        version=MISSING,
    ):
        result = {
            "operation_id": operation_id,
            "status": status,
            "entity_type": entity_type,
            "entity_id": entity_id,
            "revision": revision,
        }
        if revision:
            if version is MISSING:
                version = self.version(db, user_id, entity_type, entity_id, revision)
            if version is not None:
                result["record"] = self.record_view(version)
        return result

    def batch_results(self, db, user_id, batch_id):
        rows = db.scalars(
            select(HealthSyncBatchResult)
            .where(
                HealthSyncBatchResult.user_id == user_id,
                HealthSyncBatchResult.batch_id == batch_id,
            )
            .order_by(HealthSyncBatchResult.position)
        ).all()
        keys = sorted(
            {
                (row.entity_type, row.entity_id, row.revision)
                for row in rows
                if row.revision
            }
        )
        versions = {}
        if keys:
            versions = {
                (row.entity_type, row.entity_id, row.revision): row
                for row in db.scalars(
                    select(HealthRecordVersion).where(
                        HealthRecordVersion.user_id == user_id,
                        tuple_(
                            HealthRecordVersion.entity_type,
                            HealthRecordVersion.entity_id,
                            HealthRecordVersion.revision,
                        ).in_(keys),
                    )
                )
            }
        return [
            self.result_view(
                db,
                user_id,
                row.operation_id,
                row.status,
                row.entity_type,
                row.entity_id,
                row.revision,
                versions.get((row.entity_type, row.entity_id, row.revision)),
            )
            for row in rows
        ]

    def bootstrap(self, who, body: SyncBootstrap):
        user_id = who[0].id
        with Session(self.engine) as db, db.begin():
            head = self.authorized_head(db, who, body.device_id)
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
                        HealthSyncSnapshot.id == str(body.snapshot_id),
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
                    HealthSyncSnapshotItem.position >= body.offset,
                )
                .order_by(HealthSyncSnapshotItem.position)
                .limit(body.limit + 1)
            ).all()
            records = [self.record_view(version) for _, version in items[: body.limit]]
            return {
                "snapshot_id": snapshot.id,
                "generation": snapshot.generation,
                "cursor": snapshot.cursor,
                "records": records,
                "next_offset": body.offset + len(records)
                if len(items) > body.limit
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
    ):
        revision = (record.revision if record else 0) + 1
        head.cursor += 1
        confirmed_order = head.cursor if entity_type == "nutrition_plan" else None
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
                clear = apply_photo_deletions(db, user_id, entity_id, before, clear)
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
            elif photos and b is not MISSING and (c is MISSING or i is MISSING):
                merged[key] = {**b, "status": "deleted"}
            elif same(i, b):
                merged[key] = c
            elif same(c, b) or same(i, c):
                merged[key] = i
            else:
                return False, None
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
            if same(i, b):
                value = c
            elif same(c, b) or same(i, c):
                value = i
            elif entity_type == "meal" and key in MEAL_ITEM_FIELDS:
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

    def apply(self, db, head, user_id, operation, base_versions=None):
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
                if any(
                    photo_id in deleted_ids and item.get("status") != "deleted"
                    for photo_id, item in photo_manifest(current).items()
                ):
                    reduced = {
                        **current,
                        "photos": [
                            {**item, "status": "deleted"}
                            if isinstance(item, dict)
                            and isinstance(item.get("id"), str)
                            and item["id"] in deleted_ids
                            else item
                            for item in current["photos"]
                        ],
                    }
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
        base = (
            base_versions.get(base_key)
            if base_versions is not None
            else self.version(db, user_id, *base_key)
        )
        if base is None:
            return conflict("base_unavailable")
        if record.deleted and not operation.deleted:
            return conflict("delete_wins")

        payload = operation.payload
        deleted = operation.deleted
        if operation.base_revision != current_revision:
            if operation.deleted:
                payload = {}
            elif operation.entity_type == "nutrition_plan":
                pass
            else:
                if operation.entity_type not in {"profile", "meal"}:
                    return conflict("stale_base")
                base_payload = self.open(
                    base.payload,
                    user_id,
                    operation.entity_type,
                    operation.entity_id,
                    base.revision,
                    "version",
                )
                current_version = self.version(
                    db,
                    user_id,
                    operation.entity_type,
                    operation.entity_id,
                    current_revision,
                )
                current_payload = self.open(
                    current_version.payload,
                    user_id,
                    operation.entity_type,
                    operation.entity_id,
                    current_revision,
                    "version",
                )
                ok, payload = self.merge(
                    operation.entity_type,
                    base_payload,
                    current_payload,
                    operation.payload,
                )
                if not ok or len(canonical(payload).encode()) > MAX_PAYLOAD_BYTES:
                    return conflict("incompatible_changes", base_payload)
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
        )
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
            head = self.authorized_head(db, who, body.device_id)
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
            base_keys = sorted(
                {
                    (
                        operation.entity_type,
                        operation.entity_id,
                        operation.base_revision,
                    )
                    for operation in body.operations
                    if operation.base_revision
                }
            )
            base_versions = {}
            if base_keys:
                base_versions = {
                    (row.entity_type, row.entity_id, row.revision): row
                    for row in db.scalars(
                        select(HealthRecordVersion).where(
                            HealthRecordVersion.user_id == user_id,
                            tuple_(
                                HealthRecordVersion.entity_type,
                                HealthRecordVersion.entity_id,
                                HealthRecordVersion.revision,
                            ).in_(base_keys),
                        )
                    )
                }
            db.add(
                HealthSyncBatch(
                    user_id=user_id,
                    batch_id=str(body.batch_id),
                    generation=body.generation,
                    request_hash=batch_hash,
                    created_at=self.now(),
                )
            )
            results = []
            for position, operation in enumerate(body.operations):
                operation_id = str(operation.operation_id)
                _, operation_hash, existing = operations[operation_id]
                version = None
                if existing is not None:
                    status, revision = "duplicate", existing.result_revision
                else:
                    status, revision, version = self.apply(
                        db, head, user_id, operation, base_versions
                    )
                    if version is not None:
                        base_versions[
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
                db.add(
                    HealthSyncBatchResult(
                        user_id=user_id,
                        batch_id=str(body.batch_id),
                        operation_id=operation_id,
                        position=position,
                        status=status,
                        entity_type=operation.entity_type,
                        entity_id=operation.entity_id,
                        revision=revision,
                    )
                )
                results.append(
                    self.result_view(
                        db,
                        user_id,
                        operation_id,
                        status,
                        operation.entity_type,
                        operation.entity_id,
                        revision,
                    )
                    if version is None
                    else {
                        "operation_id": operation_id,
                        "status": status,
                        "entity_type": operation.entity_type,
                        "entity_id": operation.entity_id,
                        "revision": revision,
                        "record": self.record_view(version),
                    }
                )
            return {"generation": head.generation, "results": results}

    def pull(self, who, body: SyncPull):
        user_id = who[0].id
        with Session(self.engine) as db, db.begin():
            head = self.authorized_head(db, who, body.device_id, read_only=True)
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
            head = self.authorized_head(db, who, body.device_id)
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
