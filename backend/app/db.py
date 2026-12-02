from sqlalchemy import (
    JSON,
    BigInteger,
    String,
    UniqueConstraint,
    CheckConstraint,
    Integer,
    ForeignKey,
    ForeignKeyConstraint,
    LargeBinary,
    Numeric,
    Boolean,
    Index,
    text,
)
from decimal import Decimal
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class AIRequest(Base):
    __tablename__ = "ai_requests"
    __table_args__ = (
        Index("ix_ai_requests_queue", "state", "created_at", "lease_until"),
        Index("ix_ai_requests_user_created", "user_id", "created_at"),
        UniqueConstraint("owner", "operation_id"),
        UniqueConstraint(
            "user_id", "operation_id", name="uq_ai_requests_user_operation"
        ),
        CheckConstraint(
            "state IN ('accepted','queued','dispatching','succeeded','failed','cancelled','delivery_uncertain')",
            name="ck_ai_request_state",
        ),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    owner: Mapped[str] = mapped_column(String(64))
    user_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id"), nullable=True, index=True
    )
    operation_id: Mapped[str] = mapped_column(String(36))
    payload_hash: Mapped[str] = mapped_column(String(64))
    kind: Mapped[str] = mapped_column(String(30))
    state: Mapped[str] = mapped_column(String(24))
    prompt_version: Mapped[str] = mapped_column(String(40))
    result: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    acked: Mapped[bool] = mapped_column(default=False)
    fence: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    lease_owner: Mapped[str | None] = mapped_column(String(64), nullable=True)
    lease_until: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[int] = mapped_column(
        Integer, default=0, server_default="0", index=True
    )
    created_at_ms: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    expires_at: Mapped[int | None] = mapped_column(Integer, nullable=True)
    error_code: Mapped[str | None] = mapped_column(String(40), nullable=True)
    delivery: Mapped[str] = mapped_column(
        String(12), default="not_sent", server_default="not_sent"
    )
    reconciled_at: Mapped[int | None] = mapped_column(Integer, nullable=True)


# Authentication uses UTC epoch seconds, avoiding cross-dialect timezone coercion.


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        Index(
            "ix_users_deleting_overdue",
            "delete_after",
            sqlite_where=text("status = 'deleting'"),
            postgresql_where=text("status = 'deleting'"),
        ),
        CheckConstraint(
            "status IN ('pending_verification','active','disabled','deleting','deleted')"
        ),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    email: Mapped[str | None] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str] = mapped_column(String(512))
    status: Mapped[str] = mapped_column(String(32))
    created_at: Mapped[int] = mapped_column(Integer)
    email_verified_at: Mapped[int | None] = mapped_column(Integer, nullable=True)
    delete_after: Mapped[int | None] = mapped_column(Integer, nullable=True)


class AccountAgreement(Base):
    __tablename__ = "account_agreements"
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), primary_key=True)
    terms_version: Mapped[str] = mapped_column(String(40), primary_key=True)
    privacy_version: Mapped[str] = mapped_column(String(40), primary_key=True)
    accepted_at: Mapped[int] = mapped_column(Integer)


class AuthSession(Base):
    __tablename__ = "auth_sessions"
    __table_args__ = (
        Index("ix_auth_sessions_refresh_expires_id", "refresh_expires", "id"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    family_id: Mapped[str] = mapped_column(String(36), index=True)
    device_id: Mapped[str] = mapped_column(String(100))
    access_hash: Mapped[str] = mapped_column(String(64), unique=True)
    refresh_hash: Mapped[str] = mapped_column(String(64), unique=True)
    access_expires: Mapped[int] = mapped_column(Integer)
    refresh_expires: Mapped[int] = mapped_column(Integer)
    rotated: Mapped[bool] = mapped_column(default=False)
    revoked: Mapped[bool] = mapped_column(default=False)


class Challenge(Base):
    __tablename__ = "auth_challenges"
    __table_args__ = (Index("ix_auth_challenges_expires_id", "expires", "id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    purpose: Mapped[str] = mapped_column(String(20))
    token_hash: Mapped[str] = mapped_column(String(64))
    expires: Mapped[int] = mapped_column(Integer)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    consumed: Mapped[bool] = mapped_column(default=False)


class SecurityAudit(Base):
    __tablename__ = "security_audit"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    event: Mapped[str] = mapped_column(String(40))
    created_at: Mapped[int] = mapped_column(Integer, index=True)


class AuthRate(Base):
    __tablename__ = "auth_rate_limits"
    __table_args__ = (Index("ix_auth_rate_limits_window_key", "window", "key"),)
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    window: Mapped[int] = mapped_column(Integer)
    count: Mapped[int] = mapped_column(Integer)


class AIControl(Base):
    __tablename__ = "ai_control"
    id: Mapped[str] = mapped_column(String(20), primary_key=True)
    dispatch_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    reason: Mapped[str] = mapped_column(String(40), default="unconfigured")
    price_version: Mapped[str | None] = mapped_column(String(40), nullable=True)
    dispatch_epoch: Mapped[str | None] = mapped_column(String(36), nullable=True)
    dispatch_db_identity: Mapped[str | None] = mapped_column(String(80), nullable=True)
    dispatch_reviewed: Mapped[bool] = mapped_column(Boolean, default=False)


class ProviderPrice(Base):
    __tablename__ = "provider_prices"
    __table_args__ = (
        CheckConstraint(
            "input_hit >= 0 AND input_miss > 0 AND output > 0 AND (input_cap IS NULL OR input_cap > 0)"
        ),
    )
    version: Mapped[str] = mapped_column(String(40), primary_key=True)
    provider: Mapped[str] = mapped_column(String(20))
    model: Mapped[str] = mapped_column(String(50))
    currency: Mapped[str] = mapped_column(String(8))
    synthetic: Mapped[bool] = mapped_column(Boolean)
    input_hit: Mapped[Decimal] = mapped_column(Numeric(24, 0))
    input_miss: Mapped[Decimal] = mapped_column(Numeric(24, 0))
    output: Mapped[Decimal] = mapped_column(Numeric(24, 0))
    input_cap: Mapped[int | None] = mapped_column(Integer, nullable=True)
    unit: Mapped[str] = mapped_column(
        String(32),
        default="synthetic_microcredit",
        server_default="synthetic_microcredit",
    )
    source: Mapped[dict | None] = mapped_column(JSON, nullable=True)


class BudgetAccount(Base):
    __tablename__ = "budget_accounts"
    __table_args__ = (
        UniqueConstraint("scope", "scope_id"),
        CheckConstraint("scope IN ('user','global')"),
        CheckConstraint(
            "limit_amount >= 0 AND reserved_amount >= 0 AND spent_amount >= 0"
        ),
    )
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    scope: Mapped[str] = mapped_column(String(10))
    scope_id: Mapped[str] = mapped_column(String(36))
    currency: Mapped[str] = mapped_column(String(8))
    limit_amount: Mapped[Decimal] = mapped_column(Numeric(24, 0))
    reserved_amount: Mapped[Decimal] = mapped_column(Numeric(24, 0), default=0)
    spent_amount: Mapped[Decimal] = mapped_column(Numeric(24, 0), default=0)


class AIReservation(Base):
    __tablename__ = "ai_reservations"
    __table_args__ = (
        Index("ix_ai_reservations_state_price", "state", "price_version"),
        CheckConstraint("state IN ('held','unknown','settled','released')"),
        CheckConstraint("amount > 0"),
    )
    request_id: Mapped[str] = mapped_column(
        ForeignKey("ai_requests.id"), primary_key=True
    )
    price_version: Mapped[str] = mapped_column(ForeignKey("provider_prices.version"))
    user_budget_id: Mapped[str] = mapped_column(ForeignKey("budget_accounts.id"))
    global_budget_id: Mapped[str] = mapped_column(ForeignKey("budget_accounts.id"))
    amount: Mapped[Decimal] = mapped_column(Numeric(24, 0))
    state: Mapped[str] = mapped_column(String(12))
    actual: Mapped[Decimal | None] = mapped_column(Numeric(24, 0), nullable=True)


class AIAttempt(Base):
    __tablename__ = "ai_attempts"
    __table_args__ = (
        UniqueConstraint("request_id", "attempt_no"),
        CheckConstraint("attempt_no = 1"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    request_id: Mapped[str] = mapped_column(ForeignKey("ai_requests.id"), unique=True)
    attempt_no: Mapped[int] = mapped_column(Integer)
    fence: Mapped[int] = mapped_column(Integer)
    state: Mapped[str] = mapped_column(String(24))
    started_at: Mapped[int] = mapped_column(Integer, index=True)
    finished_at: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    error_code: Mapped[str | None] = mapped_column(String(40), nullable=True)


class AIPayload(Base):
    __tablename__ = "ai_payloads"
    request_id: Mapped[str] = mapped_column(
        ForeignKey("ai_requests.id"), primary_key=True
    )
    body: Mapped[dict] = mapped_column(JSON)
    expires_at: Mapped[int] = mapped_column(Integer, index=True)
    # Sealed JPEG of a jpeg-v1 recognition payload (0021); NULL for JSON payloads.
    image: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)


class AIResult(Base):
    __tablename__ = "ai_results"
    request_id: Mapped[str] = mapped_column(
        ForeignKey("ai_requests.id"), primary_key=True
    )
    raw_response: Mapped[dict] = mapped_column(JSON)
    result: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    validation_status: Mapped[str] = mapped_column(String(48))
    expires_at: Mapped[int] = mapped_column(Integer, index=True)


class CostLedger(Base):
    __tablename__ = "cost_ledger"
    __table_args__ = (
        UniqueConstraint("request_id", "budget_id", "event"),
        CheckConstraint("amount >= 0"),
        CheckConstraint("event IN ('reserve','settle','release','unknown')"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    request_id: Mapped[str] = mapped_column(ForeignKey("ai_requests.id"))
    attempt_id: Mapped[str | None] = mapped_column(
        ForeignKey("ai_attempts.id"), nullable=True
    )
    budget_id: Mapped[str] = mapped_column(ForeignKey("budget_accounts.id"))
    event: Mapped[str] = mapped_column(String(12))
    amount: Mapped[Decimal] = mapped_column(Numeric(24, 0))
    price_version: Mapped[str] = mapped_column(ForeignKey("provider_prices.version"))
    usage: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[int] = mapped_column(Integer)


class AIReconciliation(Base):
    __tablename__ = "ai_reconciliations"
    __table_args__ = (CheckConstraint("actual >= 0"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    request_id: Mapped[str] = mapped_column(ForeignKey("ai_requests.id"), index=True)
    actual: Mapped[Decimal] = mapped_column(Numeric(24, 0))
    operator: Mapped[str] = mapped_column(String(64))
    reason: Mapped[str] = mapped_column(String(50))
    evidence_kind: Mapped[str] = mapped_column(String(32))
    evidence_ref: Mapped[str] = mapped_column(String(80))
    evidence_digest: Mapped[str] = mapped_column(String(64))
    payload_hash: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[int] = mapped_column(Integer)


class CostAdjustment(Base):
    __tablename__ = "cost_adjustments"
    __table_args__ = (UniqueConstraint("reconciliation_id", "budget_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    reconciliation_id: Mapped[str] = mapped_column(ForeignKey("ai_reconciliations.id"))
    request_id: Mapped[str] = mapped_column(ForeignKey("ai_requests.id"))
    budget_id: Mapped[str] = mapped_column(ForeignKey("budget_accounts.id"))
    reserved_delta: Mapped[Decimal] = mapped_column(Numeric(24, 0))
    spent_delta: Mapped[Decimal] = mapped_column(Numeric(24, 0))
    price_version: Mapped[str] = mapped_column(ForeignKey("provider_prices.version"))
    created_at: Mapped[int] = mapped_column(Integer)


class AIBudgetGrant(Base):
    """Append-only reviewed CNY quota grant. Never resets or releases old ledgers."""

    __tablename__ = "ai_budget_grants"
    __table_args__ = (
        CheckConstraint("amount > 0"),
        CheckConstraint("scope IN ('global','user_daily_default','user')"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    scope: Mapped[str] = mapped_column(String(20))
    period: Mapped[str] = mapped_column(String(10), index=True)
    user_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    currency: Mapped[str] = mapped_column(String(8))
    amount: Mapped[Decimal] = mapped_column(Numeric(24, 0))
    reviewer: Mapped[str] = mapped_column(String(64))
    reason: Mapped[str] = mapped_column(String(40))
    review_ref: Mapped[str] = mapped_column(String(80))
    payload_hash: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[int] = mapped_column(Integer)


class AISendGrant(Base):
    """Append-only reviewed grant of real upstream sends (count, not money)."""

    __tablename__ = "ai_send_grants"
    __table_args__ = (
        CheckConstraint("sends > 0 AND sends <= 100", name="ck_ai_send_grant_sends"),
        CheckConstraint(
            "kind IN ('recognition','recipe')", name="ck_ai_send_grant_kind"
        ),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    limit_id: Mapped[str] = mapped_column(String(64), index=True)
    kind: Mapped[str] = mapped_column(String(30))
    user_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    sends: Mapped[int] = mapped_column(Integer)
    reviewer: Mapped[str] = mapped_column(String(64))
    reason: Mapped[str] = mapped_column(String(40))
    review_ref: Mapped[str] = mapped_column(String(80))
    payload_hash: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[int] = mapped_column(Integer)


class AISendLimit(Base):
    """Monotonic send counter: granted only grows, used only grows, used <= granted.

    A database trigger rejects any decrease, re-keying or deletion, so a consumed
    send can never be refunded, whatever the outcome of the upstream call.
    """

    __tablename__ = "ai_send_limits"
    __table_args__ = (
        CheckConstraint(
            "used >= 0 AND granted >= 0 AND used <= granted",
            name="ck_ai_send_limit_bounds",
        ),
        CheckConstraint(
            "kind IN ('recognition','recipe')", name="ck_ai_send_limit_kind"
        ),
    )
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    kind: Mapped[str] = mapped_column(String(30))
    user_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    granted: Mapped[int] = mapped_column(Integer)
    used: Mapped[int] = mapped_column(Integer)


class AISendConsumption(Base):
    """One row per real upstream send, written in the send-boundary transaction."""

    __tablename__ = "ai_send_consumptions"
    request_id: Mapped[str] = mapped_column(
        ForeignKey("ai_requests.id"), primary_key=True
    )
    limit_id: Mapped[str] = mapped_column(ForeignKey("ai_send_limits.id"), index=True)
    kind: Mapped[str] = mapped_column(String(30))
    created_at: Mapped[int] = mapped_column(Integer)


class HealthSyncConsent(Base):
    __tablename__ = "health_sync_consents"
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), primary_key=True)
    device_id: Mapped[str] = mapped_column(String(100), primary_key=True)
    privacy_version: Mapped[str] = mapped_column(String(40), primary_key=True)
    accepted_at: Mapped[int] = mapped_column(Integer)
    photo_receipt: Mapped[str | None] = mapped_column(String(36), nullable=True)


class HealthSyncHead(Base):
    __tablename__ = "health_sync_heads"
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), primary_key=True)
    generation: Mapped[int] = mapped_column(Integer, default=1)
    cursor: Mapped[int] = mapped_column(BigInteger, default=0)


class HealthRecord(Base):
    __tablename__ = "health_records"
    __table_args__ = (
        CheckConstraint(
            "entity_type IN ('profile','nutrition_plan','meal','weight_entry')"
        ),
        CheckConstraint("revision >= 1"),
    )
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), primary_key=True)
    entity_type: Mapped[str] = mapped_column(String(20), primary_key=True)
    entity_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    revision: Mapped[int] = mapped_column(Integer)
    deleted: Mapped[bool] = mapped_column(Boolean)
    schema_version: Mapped[int] = mapped_column(Integer)
    generation: Mapped[int] = mapped_column(Integer)
    payload: Mapped[dict] = mapped_column(JSON)
    confirmed_order: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    updated_at: Mapped[int] = mapped_column(Integer)


class HealthRecordVersion(Base):
    __tablename__ = "health_record_versions"
    __table_args__ = (
        CheckConstraint(
            "entity_type IN ('profile','nutrition_plan','meal','weight_entry')"
        ),
        CheckConstraint("revision >= 1"),
    )
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), primary_key=True)
    entity_type: Mapped[str] = mapped_column(String(20), primary_key=True)
    entity_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    revision: Mapped[int] = mapped_column(Integer, primary_key=True)
    deleted: Mapped[bool] = mapped_column(Boolean)
    schema_version: Mapped[int] = mapped_column(Integer)
    generation: Mapped[int] = mapped_column(Integer)
    payload: Mapped[dict] = mapped_column(JSON)
    operation_id: Mapped[str] = mapped_column(String(36))
    confirmed_order: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    created_at: Mapped[int] = mapped_column(Integer)


class HealthSyncChange(Base):
    __tablename__ = "health_sync_changes"
    __table_args__ = (CheckConstraint("cursor > 0"),)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), primary_key=True)
    cursor: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    generation: Mapped[int] = mapped_column(Integer)
    entity_type: Mapped[str] = mapped_column(String(20))
    entity_id: Mapped[str] = mapped_column(String(128))
    revision: Mapped[int] = mapped_column(Integer)


class HealthSyncBatch(Base):
    __tablename__ = "health_sync_batches"
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), primary_key=True)
    batch_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    generation: Mapped[int] = mapped_column(Integer)
    request_hash: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[int] = mapped_column(Integer)


class HealthSyncOperation(Base):
    __tablename__ = "health_sync_operations"
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), primary_key=True)
    operation_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    request_hash: Mapped[str] = mapped_column(String(64))
    entity_type: Mapped[str] = mapped_column(String(20))
    entity_id: Mapped[str] = mapped_column(String(128))
    result_status: Mapped[str] = mapped_column(String(12))
    result_revision: Mapped[int] = mapped_column(Integer)
    generation: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[int] = mapped_column(Integer)


class HealthSyncBatchResult(Base):
    __tablename__ = "health_sync_batch_results"
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), primary_key=True)
    batch_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    operation_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    position: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(12))
    entity_type: Mapped[str] = mapped_column(String(20))
    entity_id: Mapped[str] = mapped_column(String(128))
    revision: Mapped[int] = mapped_column(Integer)


class HealthSyncConflict(Base):
    __tablename__ = "health_sync_conflicts"
    __table_args__ = (UniqueConstraint("user_id", "operation_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    operation_id: Mapped[str] = mapped_column(String(36))
    entity_type: Mapped[str] = mapped_column(String(20))
    entity_id: Mapped[str] = mapped_column(String(128))
    base_revision: Mapped[int] = mapped_column(Integer)
    current_revision: Mapped[int] = mapped_column(Integer)
    incoming_revision: Mapped[int] = mapped_column(Integer)
    incoming_deleted: Mapped[bool] = mapped_column(Boolean)
    incoming_payload: Mapped[dict] = mapped_column(JSON)
    schema_version: Mapped[int] = mapped_column(Integer)
    generation: Mapped[int] = mapped_column(Integer)
    reason: Mapped[str] = mapped_column(String(40))
    created_at: Mapped[int] = mapped_column(Integer)


class HealthSyncSnapshot(Base):
    __tablename__ = "health_sync_snapshots"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    generation: Mapped[int] = mapped_column(Integer)
    cursor: Mapped[int] = mapped_column(BigInteger)
    created_at: Mapped[int] = mapped_column(Integer, index=True)


class HealthSyncSnapshotItem(Base):
    __tablename__ = "health_sync_snapshot_items"
    snapshot_id: Mapped[str] = mapped_column(
        ForeignKey("health_sync_snapshots.id"), primary_key=True
    )
    position: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    entity_type: Mapped[str] = mapped_column(String(20))
    entity_id: Mapped[str] = mapped_column(String(128))
    revision: Mapped[int] = mapped_column(Integer)


class HealthSyncReset(Base):
    __tablename__ = "health_sync_resets"
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), primary_key=True)
    operation_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    generation: Mapped[int] = mapped_column(Integer)
    request_hash: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[int] = mapped_column(Integer)


# Base.create_all is used by isolated tests; protect their audit rows too.
from app.immutability import protect_table  # noqa: E402

for _name in (
    "provider_prices",
    "cost_ledger",
    "ai_reconciliations",
    "cost_adjustments",
    "ai_budget_grants",
    "ai_send_grants",
    "ai_send_consumptions",
):
    protect_table(Base.metadata.tables[_name])

from app.immutability import protect_counter  # noqa: E402

protect_counter(Base.metadata.tables["ai_send_limits"])


class PhotoQuota(Base):
    __tablename__ = "photo_quotas"
    __table_args__ = (
        CheckConstraint(
            "object_count >= 0 AND byte_size >= 0 AND pending_bytes >= 0"
        ),
    )
    scope: Mapped[str] = mapped_column(String(8), primary_key=True)
    scope_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    object_count: Mapped[int] = mapped_column(BigInteger)
    byte_size: Mapped[int] = mapped_column(BigInteger)
    pending_bytes: Mapped[int] = mapped_column(BigInteger)


class MealPhotoBackup(Base):
    __tablename__ = "meal_photo_backups"
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), primary_key=True)
    meal_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    photo_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    sha256: Mapped[str] = mapped_column(String(64))
    byte_size: Mapped[int] = mapped_column(Integer)
    received: Mapped[int] = mapped_column(Integer)
    deleted: Mapped[bool] = mapped_column(Boolean)
    verified_at: Mapped[int | None] = mapped_column(Integer)
    updated_at: Mapped[int] = mapped_column(Integer, default=0, index=True)
    upload_id: Mapped[str | None] = mapped_column(String(36))
    content_kid: Mapped[str | None] = mapped_column(String(16))
    generation: Mapped[int | None] = mapped_column(Integer)
    meal_revision: Mapped[int | None] = mapped_column(Integer)


class MealPhotoChunk(Base):
    __tablename__ = "meal_photo_chunks"
    __table_args__ = (
        ForeignKeyConstraint(
            ["user_id", "meal_id", "photo_id"],
            [
                "meal_photo_backups.user_id",
                "meal_photo_backups.meal_id",
                "meal_photo_backups.photo_id",
            ],
            ondelete="CASCADE",
        ),
    )
    user_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    meal_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    photo_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    offset: Mapped[int] = mapped_column(Integer, primary_key=True)
    content: Mapped[bytes] = mapped_column(LargeBinary)
