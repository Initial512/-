"""Persistent single-dispatch queue and integer synthetic microcredit ledger.

Every mutation locks the singleton control row, then request, then budgets
(by id), then send-limit counters. API creation/deletion may first lock their
user row. Workers and every control holder never take a user row lock
explicitly, but a transaction that UPDATEs an ``ai_requests`` row it already
wrote (cancel_row, finish/account, cancel) makes PostgreSQL's FK re-check take
``FOR KEY SHARE`` on that request's user while control is held. So both user
paths that later take control (creation, account deletion) lock the user row
``FOR NO KEY UPDATE``: it does not conflict with KEY SHARE, but still conflicts
with itself (same-user creations serialize; deletion excludes creation) and
with login/refresh ``FOR UPDATE``.
Provider execution happens outside these transactions. No unknown request retries.

Lock modes (S1): only the worker's short read-only gates (claim,
check_dispatch, heartbeat) take ``FOR SHARE``. They never write the control row
or reach ``cancel_row``/``account``, and SHARE still conflicts with every writer
of the row (admin stop/resume, provider auth/balance stop, usage-overrun and
unknown-threshold breakers), so a stop either commits first and is seen, or
waits until those readers commit, exactly as with ``FOR UPDATE``. PostgreSQL
lets new SHARE lockers bypass a waiting writer, so SHARE is limited to holders
bounded by the worker count (a few ms each); user-driven paths (enqueue,
cancel, ack) and everything that may write the row or change occupying state
keep ``FOR UPDATE`` (FIFO with writers). A SHARE holder must never upgrade in
the same transaction; ``control`` refuses that.

Large content (S6): enqueue runs a lock-free early-reject precheck of every
admission rule (original error order), then seals and writes the payload, all
after the idempotency check and before the global control/budget locks, which
re-check everything. Refusals caught by the precheck write nothing. Dispatch
reads and decrypts the payload before the global lock (skipped when the switch
is off or the lease is gone) and re-verifies presence/expiry under it.

Payload formats: with a content key, a recognition payload is stored as
``jpeg-v1``. ``ai_payloads.image`` holds the JPEG bytes the API decoded and
checked against ``image.sha256``, sealed with ``seal_bytes``; ``body`` is
``{"_sealed": JPEG_PAYLOAD, "fields": <JSON envelope of the rest>}``. Both AADs
extend the request's ``<id>:payload`` context. Dispatch rebuilds the original
JSON payload, re-checks it against the recognition schema and ``image.sha256``
against the decrypted bytes, so ``build_request`` and the upstream body are
unchanged and a mismatch is content_unavailable. Every
other row is a JSON payload (``image`` NULL) and still dispatches. A worker from
before ``jpeg-v1`` fails to open the tagged body with content_unavailable before
any state change: the task keeps only its claim lease, is requeued when that
lease expires, and is released when its payload expires.
"""

import base64
import hashlib
import json
import logging
from app.ai_admin import synthetic_user_budget
import time
from decimal import Decimal
from uuid import uuid4
from typing import NamedTuple
from pydantic import ValidationError
from sqlalchemy import and_, case, delete, func, or_, select, update
from sqlalchemy.orm import Session
from app.auth import Fault
from app.observability import log_recognition_timing
from app.pg_notifications import QUEUE_READY, RECOGNITION_DONE, notify
from app.auth_schemas import CURRENT_AGREEMENTS
from app.db import (
    AccountAgreement,
    AIRequest,
    User,
    AIControl,
    ProviderPrice,
    BudgetAccount,
    AIReservation,
    CostLedger,
    AIAttempt,
    AIPayload,
    AIResult,
)
from app.provider import (
    BUNDLE,
    CENTRAL_MEAL_V2,
    FROZEN_RECOGNITION_PROMPT,
    freeze_recognition_prompt,
    prompt_version,
)
from app.gateway_provider import response_result, build_request
from app.content_vault import ContentVault
from app.dispatch_gate import database_identity, deployment_epoch, require_binding
from app.price_policy import CNY_POLICY
from app.real_vision_gate import RESERVE_NANOYUAN, real_ai_policy
from app.schemas import Recognition, validate_jpeg
from app import budget_policy, send_limits


PENDING_STATES = ("accepted", "queued", "dispatching")
USER_CANCEL_PENDING = "user_cancel_pending"
JPEG_PAYLOAD = "aes256gcm-jpeg-v1"
_CONTROL_LOCK = "qingshi_ai_control_lock"
_UNSET = object()
logger = logging.getLogger("qingshi.queue")


def request_fingerprint(kind, version, payload):
    return hashlib.sha256(
        (kind + version + json.dumps(payload, sort_keys=True)).encode()
    ).hexdigest()


class PreparedPayload(NamedTuple):
    """Lock-free, read-only pre-work for one dispatch (never trusted for gates)."""

    kind: str
    clear: dict
    request_bytes: int | None


_BULK_CHUNK = 1000  # ids per IN list: far below PostgreSQL/SQLite bind limits


def _chunks(ids):
    for start in range(0, len(ids), _BULK_CHUNK):
        yield ids[start : start + _BULK_CHUNK]


class _CancelBatch:
    """Rows one bulk cancel read once, held strongly.

    The session identity map is weak, so a per-row ``db.get`` re-queries
    rows nobody references any more. Payload deletes and the unknown-cost
    threshold checks are collected here and run once after the loop:
    ``unknown_at`` is the row step at which a reservation became unknown and
    ``checks`` the (step, time) of each per-row threshold check.
    """

    def __init__(self):
        self.reservations, self.attempts, self.budgets = {}, {}, {}
        self.prices = {}
        self.payloads = []
        self.step = 0
        self.unknown_at = {}
        self.checks = []

    def mark_unknown(self, reservation):
        if reservation.state != "unknown":
            self.unknown_at[reservation.request_id] = self.step

    def price(self, queue, db, version):
        if version not in self.prices:
            self.prices[version] = queue._load_price(db, version)
        return self.prices[version]


class Queue:
    def __init__(self, engine, cfg, clock=None, *, recognition_committed=None):
        self.engine, self.cfg, self.clock = engine, cfg, clock or time.time
        self.vault = ContentVault(cfg.content_key_file)
        self.recognition_committed = recognition_committed

    def now(self):
        return int(self.clock())

    def now_ms(self):
        return int(self.clock() * 1000)

    def _seal_payload(self, request_id, kind, payload, image):
        """``ai_payloads`` columns; ``image`` is the API-verified JPEG."""
        context = request_id + ":payload"
        if kind != "recognition" or self.vault.key is None:
            return {"body": self.vault.seal(payload, context)}
        context += ":" + JPEG_PAYLOAD
        photo = {k: v for k, v in payload["image"].items() if k != "base64"}
        return {
            "body": {
                "_sealed": JPEG_PAYLOAD,
                "fields": self.vault.seal(payload | {"image": photo}, context),
            },
            "image": self.vault.seal_bytes(image, context + ":image"),
        }

    def _open_payload(self, request_id, body, image):
        """Clear JSON payload of either format.

        A jpeg-v1 row must match what ``_seal_payload`` writes, the rebuilt
        payload must pass the recognition request schema, and ``image.sha256``
        must be the digest of the decrypted bytes. Anything else (wrong
        envelope, field shape or type, column type) is content_unavailable
        before any state change.
        """
        context = request_id + ":payload"
        if not (isinstance(body, dict) and body.get("_sealed") == JPEG_PAYLOAD):
            if image is not None:
                raise Fault(503, "content_unavailable")
            return self.vault.open(body, context)
        sealed = body.get("fields")
        if (
            set(body) != {"_sealed", "fields"}
            or not isinstance(sealed, dict)
            or set(sealed) != {"_sealed", "kid", "nonce", "ciphertext"}
            or sealed["_sealed"] != "aes256gcm-v1"
            or not isinstance(image, bytes)
        ):
            raise Fault(503, "content_unavailable")
        context += ":" + JPEG_PAYLOAD
        fields = self.vault.open(sealed, context)
        photo = fields.get("image") if isinstance(fields, dict) else None
        if not isinstance(photo, dict) or set(photo) != {"mime", "sha256"}:
            raise Fault(503, "content_unavailable")
        data = self.vault.open_bytes(image, context + ":image")
        clear = fields | {"image": photo | {"base64": base64.b64encode(data).decode()}}
        try:
            # Same schema the API entry applied: description type and length,
            # MIME, digest format, every other recognition field.
            Recognition.model_validate(
                {
                    key: value
                    for key, value in clear.items()
                    if key != FROZEN_RECOGNITION_PROMPT
                }
            )
        except ValidationError:
            raise Fault(503, "content_unavailable") from None
        if hashlib.sha256(data).hexdigest() != photo["sha256"]:
            raise Fault(503, "content_unavailable")
        try:
            validate_jpeg(data, 1280, 1280**2)
        except ValueError:
            raise Fault(503, "content_unavailable") from None
        return clear

    def control(self, db, enabled=False, *, authorized=False, share=False):
        db.connection()  # autobegin first, so the guard keys on the real txn
        txn = db.get_transaction()
        held = db.info.get(_CONTROL_LOCK)
        held = held[1] if held and held[0] is txn else None
        if held == "share" and not share:
            # SHARE -> UPDATE upgrades between two readers deadlock; never mix.
            raise RuntimeError("ai_control SHARE lock cannot be upgraded")
        # populate_existing: a lock-free precheck may already have loaded this
        # row; the locked read must refresh it, never trust the earlier copy.
        query = (
            select(AIControl)
            .where(AIControl.id == "global")
            .execution_options(populate_existing=True)
        )
        row = db.scalar(
            query.with_for_update(read=True) if share else query.with_for_update()
        )
        if held != "update":
            db.info[_CONTROL_LOCK] = (txn, "share" if share else "update")
        if not row:
            raise Fault(503, "dispatch_disabled")
        if enabled or authorized:
            require_binding(db, row, self.cfg.dispatch_marker_file)
        if enabled and not row.dispatch_enabled:
            raise Fault(503, "dispatch_disabled")
        return row

    def check_dispatch(self, request_id=None, fence=None, worker_id=None):
        with Session(self.engine) as db, db.begin():
            self.control(db, enabled=True, share=True)
            row = (
                None
                if request_id is None
                else self.owned(db, request_id, fence, worker_id, "dispatching")
            )
            if request_id is not None and row is None:
                return False
            if row is not None:
                if row.error_code == USER_CANCEL_PENDING:
                    return False
                reservation = db.get(AIReservation, row.id)
                if not reservation or reservation.price_version != self.price_version():
                    return False
            if self.cfg.provider == "deepseek":
                policy = real_ai_policy(self.cfg, self.now())
                if row is not None and row.kind not in policy.kinds:
                    return False
            return True

    def price_version(self):
        return (
            CNY_POLICY["price_version_candidate"]
            if self.cfg.provider == "deepseek"
            else "synthetic-v1"
        )

    def view(self, db, row, result=_UNSET, *, cache_result=False):
        if row.expires_at and row.expires_at <= self.now():
            raise Fault(410, "result_expired")
        if result is _UNSET:
            result = db.get(AIResult, row.id)
        if (
            cache_result
            and result
            and result.result is not None
            and row.kind == "recognition"
            and row.state not in PENDING_STATES
        ):
            from app.terminal_result_cache import open_terminal_result

            plaintext = open_terminal_result(self.vault, row.id, result.result)
        else:
            plaintext = (
                self.vault.open(result.result, row.id + ":result")
                if result
                else self.vault.open(row.result, row.id + ":legacy")
            )
        return {
            "request_id": row.id,
            "state": "cancelled"
            if row.error_code == USER_CANCEL_PENDING
            else row.state,
            "prompt_version": row.prompt_version,
            "delivery": row.delivery,
            "result": plaintext,
            "acked": row.acked,
            "error_code": row.error_code,
        }

    def enqueue(self, body, kind, user_id, key, image=None, *, response_format=None):
        # ``image``: the recognition JPEG the API decoded and checked against
        # ``body.image.sha256``. The digest below still covers the JSON body.
        payload = body.model_dump(mode="json")
        if key != str(body.operation_id):
            raise Fault(409, "idempotency_conflict")
        if kind == "recipe" and body.catalog_version != BUNDLE["catalog_version"]:
            raise Fault(422, "invalid_params")
        version = prompt_version(kind, response_format)
        digest = request_fingerprint(kind, version, payload)
        with Session(self.engine) as db, db.begin():
            # FOR NO KEY UPDATE: still serializes this user's creations and still
            # conflicts with account deletion (also NO KEY UPDATE), but not with
            # the FK re-check (FOR KEY SHARE on users) that a control holder's
            # second UPDATE of an ai_requests row takes (T0 P1-2 deadlock).
            user = db.scalar(
                select(User).where(User.id == user_id).with_for_update(key_share=True)
            )
            if not user or user.status != "active":
                raise Fault(403, "account_inactive")
            row = db.scalar(
                select(AIRequest).where(
                    AIRequest.user_id == user_id,
                    AIRequest.operation_id == str(body.operation_id),
                )
            )
            if row:
                if (
                    kind == row.kind == "recognition"
                    and row.prompt_version != version
                    and CENTRAL_MEAL_V2 not in (row.prompt_version, version)
                ):
                    # A legacy prompt revision can change while the format stays the same.
                    digest = request_fingerprint(kind, row.prompt_version, payload)
                if row.payload_hash != digest:
                    raise Fault(409, "idempotency_conflict")
                return self.view(db, row)
            # Only new tasks require the current receipt; existing work remains replayable.
            agreement = (
                user_id,
                CURRENT_AGREEMENTS.terms_version,
                CURRENT_AGREEMENTS.privacy_version,
            )
            if db.get(AccountAgreement, agreement) is None:
                raise Fault(403, "agreements_required")
            # Creation rate is persisted; idempotent replays never consume a new
            # slot. Counted under the user lock (which serializes this user's
            # creations) before our own row exists; enforced below in the
            # original error order.
            recent = db.scalar(
                select(func.count())
                .select_from(AIRequest)
                .where(
                    AIRequest.user_id == user_id,
                    AIRequest.created_at >= self.now() - 60,
                )
            )
            # T0 P1-1: lock-free early reject, in the original error order, so
            # stopped dispatch / policy / send slots / price / rate / budget
            # refusals never write (and roll back) the large payload. It may
            # only refuse; everything is re-checked under the locks below.
            self._admit(db, kind, user_id, recent, locked=False)
            # S1/S6: seal (AES-GCM, pure CPU) and write the large payload with its
            # uncommitted "accepted" parent BEFORE taking the global control and
            # budget locks; idempotent replays above never pay for it. The rows
            # are invisible to workers until commit and roll back with every
            # refusal below (only a state change racing the precheck gets here
            # and is refused); with no reservation yet, the advisory send check
            # does not count this row.
            enqueued_at_ms = self.now_ms()
            created_at = enqueued_at_ms // 1000
            row = AIRequest(
                id=str(uuid4()),
                owner="user:" + user_id,
                user_id=user_id,
                operation_id=str(body.operation_id),
                payload_hash=digest,
                kind=kind,
                state="accepted",
                prompt_version=version,
                result=None,
                acked=False,
                created_at=created_at,
                created_at_ms=enqueued_at_ms,
                delivery="not_sent",
                fence=0,
            )
            db.add(row)
            db.flush()
            if kind == "recognition":
                payload[FROZEN_RECOGNITION_PROMPT] = freeze_recognition_prompt(version)
            db.add(
                AIPayload(
                    request_id=row.id,
                    expires_at=created_at + self.cfg.payload_ttl_seconds,
                    **self._seal_payload(row.id, kind, payload, image),
                )
            )
            db.flush()
            price, amount, global_id, user_budget_id, budgets = self._admit(
                db, kind, user_id, recent, locked=True
            )
            reservation = AIReservation(
                request_id=row.id,
                price_version=price.version,
                user_budget_id=user_budget_id,
                global_budget_id=global_id,
                amount=amount,
                state="held",
            )
            db.add(reservation)
            for budget in budgets:
                budget.reserved_amount += amount
                self.event(db, reservation, budget.id, "reserve", amount)
            row.state = "queued"
            db.flush()
            result = self.view(db, row)
            if kind == "recognition":
                enqueue_commit_started_ms = self.now_ms()
        if kind == "recognition":
            log_recognition_timing(
                logger,
                "enqueued",
                result["request_id"],
                operation_id=str(body.operation_id),
                created_at_ms=enqueued_at_ms,
                commit_started_ms=enqueue_commit_started_ms,
                at_ms=self.now_ms(),
            )
        notify(self.engine, QUEUE_READY)
        return result

    def _admit(self, db, kind, user_id, recent, *, locked):
        """Admission checks in the original error order.

        ``locked=True`` is the authoritative gate (control FOR UPDATE, budgets
        FOR UPDATE in id order). ``locked=False`` is an early-reject precheck
        with plain reads only: it takes no control/budget locks (so the lock
        order is unchanged), may refuse, and never admits on its own.
        """
        if locked:
            control = self.control(db, enabled=True)
        else:
            control = db.scalar(select(AIControl).where(AIControl.id == "global"))
            if not control:
                raise Fault(503, "dispatch_disabled")
            require_binding(db, control, self.cfg.dispatch_marker_file)
            if not control.dispatch_enabled:
                raise Fault(503, "dispatch_disabled")
        price = db.get(ProviderPrice, control.price_version)
        real = self.cfg.provider == "deepseek"
        if real:
            policy = real_ai_policy(self.cfg, self.now())
            if kind not in policy.kinds:
                raise Fault(503, "real_ai_kind_disabled")
            if policy.enforce_send_limits:
                send_limits.require_available(db, kind, user_id)
        if (
            not price
            or price.version != self.price_version()
            or (
                (price.provider, price.model, price.currency, price.synthetic)
                != (
                    ("deepseek", "deepseek-flash", "CNY", False)
                    if real
                    else ("mock", "mock-offline-v1", "XTS", True)
                )
            )
        ):
            raise Fault(503, "price_unconfigured")
        if recent >= self.cfg.ai_creates_per_minute:
            raise Fault(429, "rate_limited")
        amount = (
            Decimal(RESERVE_NANOYUAN)
            if real
            else (
                Decimal(price.input_cap) * max(price.input_hit, price.input_miss)
                + Decimal(2048 if kind == "recognition" else 700) * price.output
            )
        )
        preview = None
        if real:
            # Continuous mode: reviewed monthly site budget + daily user budget.
            month, day = budget_policy.periods(self.now())
            global_id = budget_policy.global_id(month)
            user_budget_id = budget_policy.user_id_for(user_id, day)
            if locked:
                user_budget_id = budget_policy.ensure_user_account(db, user_id, day)
            elif not db.get(BudgetAccount, user_budget_id):
                preview = budget_policy.preview_user_account(db, user_id, day)
        else:
            global_id, user_budget_id = "global", "user:" + user_id
        if (
            self.cfg.mock_auto_allowance
            and not real
            and not db.get(BudgetAccount, user_budget_id)
        ):
            # The user row is locked above. Existing limits and the global
            # budget remain authoritative.
            if locked:
                db.add(synthetic_user_budget(user_id))
            else:
                preview = synthetic_user_budget(user_id)
        query = (
            select(BudgetAccount)
            .where(BudgetAccount.id.in_([global_id, user_budget_id]))
            .order_by(BudgetAccount.id)
        )
        if locked:
            query = query.with_for_update().execution_options(populate_existing=True)
        budgets = list(db.scalars(query))
        if preview is not None:
            budgets.append(preview)
        if len(budgets) != 2 or any(b.currency != price.currency for b in budgets):
            raise Fault(503, "budget_unconfigured")
        if any(
            b.limit_amount - b.reserved_amount - b.spent_amount < amount
            for b in budgets
        ):
            raise Fault(429, "budget_exhausted")
        return price, amount, global_id, user_budget_id, budgets

    def event(
        self, db, reservation, budget_id, event, amount, usage=None, attempt=None
    ):
        db.add(
            CostLedger(
                id=str(uuid4()),
                request_id=reservation.request_id,
                attempt_id=attempt.id if attempt else None,
                budget_id=budget_id,
                event=event,
                amount=amount,
                price_version=reservation.price_version,
                usage=usage,
                created_at=self.now(),
            )
        )

    def _load_price(self, db, price_version):
        return db.get(ProviderPrice, price_version)

    def _record_billing_anomaly(
        self,
        db,
        row,
        *,
        missing,
        price_version=None,
        provider_failed=False,
        has_raw_response=False,
    ):
        control = self.control(db)
        control.dispatch_enabled, control.reason = False, "billing_integrity_error"
        reserve_count = db.scalar(
            select(func.count())
            .select_from(CostLedger)
            .where(CostLedger.request_id == row.id, CostLedger.event == "reserve")
        )
        return {
            "event": "billing_integrity_anomaly",
            "request_id": row.id,
            "kind": row.kind,
            "missing": missing,
            "price_version": price_version,
            "reserve_ledger_count": reserve_count,
            "provider_failed": provider_failed,
            "has_raw_response": has_raw_response,
        }

    def _abort_missing_reservation_row(self, db, row):
        row.state, row.delivery, row.error_code = (
            "cancelled",
            "not_sent",
            "billing_reservation_missing",
        )
        row.reconciled_at = None
        row.fence += 1
        row.lease_owner, row.lease_until = None, None
        row.expires_at = self.now() + self.cfg.result_ttl_seconds
        db.execute(delete(AIPayload).where(AIPayload.request_id == row.id))
        anomaly = self._record_billing_anomaly(db, row, missing="reservation")
        db.info.setdefault("_billing_anomalies", []).append(anomaly)
        return anomaly

    @staticmethod
    def _emit_billing_anomalies(anomalies):
        for event in anomalies:
            logger.error(json.dumps(event))

    def account(self, db, row, mode, raw_usage=None, attempt=None, batch=None):
        reservation = (
            batch.reservations.get(row.id) if batch else db.get(AIReservation, row.id)
        )
        if not reservation or reservation.state in {"settled", "released"}:
            return
        price = (
            batch.price(self, db, reservation.price_version)
            if batch
            else self._load_price(db, reservation.price_version)
        )
        if price is None:
            # Never bypass the cost_ledger FK or release funds without a price row;
            # hold the reservation as unknown and trip the circuit breaker.
            if batch:
                batch.mark_unknown(reservation)
            reservation.state = "unknown"
            anomaly = self._record_billing_anomaly(
                db, row, missing="price", price_version=reservation.price_version
            )
            db.info.setdefault("_billing_anomalies", []).append(anomaly)
            return
        actual = self.cost(price, raw_usage) if mode == "settle" else None
        if mode == "settle" and actual is None:
            mode = "unknown"
        # Keep verified metering with the ledger even while the billed amount
        # is awaiting evidence. Provider extensions stay in the encrypted result.
        safe_usage = (
            {
                k: v
                for k, v in raw_usage.items()
                if k
                in {
                    "prompt_tokens",
                    "completion_tokens",
                    "total_tokens",
                    "prompt_cache_hit_tokens",
                    "prompt_cache_miss_tokens",
                }
                and type(v) is int
            }
            if isinstance(raw_usage, dict)
            else None
        )
        if mode == "unknown":
            if reservation.state != "unknown":
                for bid in (reservation.global_budget_id, reservation.user_budget_id):
                    self.event(
                        db,
                        reservation,
                        bid,
                        "unknown",
                        reservation.amount,
                        safe_usage,
                        attempt=attempt,
                    )
            if batch:
                batch.mark_unknown(reservation)
            reservation.state = "unknown"
            if price is None or not price.synthetic:
                if batch:
                    # Replayed after the loop at this step and this time.
                    batch.checks.append((batch.step, self.now()))
                else:
                    self.real_anomaly_stop(db)
            return
        # A release is legal only when the caller has proven no upstream send/charge.
        for bid in sorted([reservation.global_budget_id, reservation.user_budget_id]):
            budget = batch.budgets.get(bid) if batch else None
            if budget is None:
                budget = db.scalar(
                    select(BudgetAccount)
                    .where(BudgetAccount.id == bid)
                    .with_for_update()
                )
            budget.reserved_amount -= reservation.amount
            if mode == "settle":
                budget.spent_amount += actual
                self.event(db, reservation, bid, "settle", actual, safe_usage, attempt)
                if actual < reservation.amount:
                    self.event(
                        db,
                        reservation,
                        bid,
                        "release",
                        reservation.amount - actual,
                        attempt=attempt,
                    )
            else:
                self.event(
                    db, reservation, bid, "release", reservation.amount, attempt=attempt
                )
        reservation.state = "settled" if mode == "settle" else "released"
        reservation.actual = actual
        if actual is not None and actual > reservation.amount:
            control = self.control(db)
            control.dispatch_enabled, control.reason = False, "usage_overrun"

    @staticmethod
    def _recent_unknown(*columns, since):
        """Paid outcomes of unknown cost whose attempt started at/after ``since``."""
        return (
            select(*columns)
            .select_from(AIReservation)
            .join(AIAttempt, AIAttempt.request_id == AIReservation.request_id)
            .join(ProviderPrice, ProviderPrice.version == AIReservation.price_version)
            .where(
                AIReservation.state == "unknown",
                ProviderPrice.synthetic.is_(False),
                AIAttempt.started_at >= since,
            )
        )

    def real_anomaly_stop(self, db):
        """Circuit breaker: too many recent paid outcomes of unknown cost."""
        since = self.now() - self.cfg.real_ai_unknown_window_seconds
        recent = db.scalar(self._recent_unknown(func.count(), since=since))
        if recent >= self.cfg.real_ai_unknown_stop_threshold:
            control = self.control(db)
            control.dispatch_enabled, control.reason = False, "unknown_threshold"

    @staticmethod
    def cost(price, usage):
        if not isinstance(usage, dict):
            return None

        def count(key):
            value = usage.get(key)
            return value if type(value) is int and 0 <= value <= 1_000_000_000 else None

        prompt, output = count("prompt_tokens"), count("completion_tokens")
        if prompt is None or output is None:
            return None
        total = count("total_tokens")
        if "total_tokens" in usage and total != prompt + output:
            return None
        hit, miss = count("prompt_cache_hit_tokens"), count("prompt_cache_miss_tokens")
        if "prompt_cache_hit_tokens" in usage or "prompt_cache_miss_tokens" in usage:
            if hit is None or miss is None or hit + miss != prompt:
                return None
        else:
            hit, miss = 0, prompt
        return (
            Decimal(hit) * price.input_hit
            + Decimal(miss) * price.input_miss
            + Decimal(output) * price.output
        )

    @staticmethod
    def _has_unexpired_payload(now):
        return (
            select(AIPayload.request_id)
            .where(AIPayload.request_id == AIRequest.id, AIPayload.expires_at > now)
            .exists()
        )

    def claim(self, worker_id, should_stop=None):
        # SHARE: claim only takes a lease (fence + owner) on a queued row with
        # SKIP LOCKED; it never enters occupying state. dispatch re-checks the
        # switch, policy, payload and concurrency caps under FOR UPDATE.
        with Session(self.engine) as db, db.begin():
            self.control(db, enabled=True, share=True)
            if should_stop and should_stop():
                return None
            real = self.cfg.provider == "deepseek"
            kinds = real_ai_policy(self.cfg, self.now()).kinds if real else None
            matching_reservations = select(AIReservation.request_id).where(
                AIReservation.price_version == self.price_version(),
                AIReservation.state == "held",
            )
            active = db.scalar(
                select(func.count())
                .select_from(AIRequest)
                .where(
                    self.occupying(),
                    AIRequest.reconciled_at.is_(None),
                )
            )
            if active >= self.cfg.global_concurrency:
                return None
            blocked_users = select(AIRequest.user_id).where(
                self.occupying(),
                AIRequest.user_id.is_not(None),
                AIRequest.reconciled_at.is_(None),
            )
            row = db.scalar(
                select(AIRequest)
                .where(
                    AIRequest.state == "queued",
                    AIRequest.lease_owner.is_(None),
                    AIRequest.user_id.is_not(None),
                    self._has_unexpired_payload(self.now()),
                    AIRequest.user_id.not_in(blocked_users),
                    AIRequest.id.in_(matching_reservations),
                    AIRequest.kind.in_(kinds) if real else True,
                )
                .order_by(AIRequest.created_at, AIRequest.id)
                .with_for_update(skip_locked=True)
                .limit(1)
            )
            if not row:
                missing_reservation = db.scalar(
                    select(
                        select(AIRequest.id)
                        .where(
                            AIRequest.state == "queued",
                            AIRequest.user_id.is_not(None),
                            ~select(AIReservation.request_id)
                            .where(AIReservation.request_id == AIRequest.id)
                            .exists(),
                        )
                        .exists()
                    )
                )
            else:
                missing_reservation = False
                if should_stop and should_stop():
                    return None
                row.fence += 1
                row.lease_owner, row.lease_until = (
                    worker_id,
                    self.now() + self.cfg.lease_seconds,
                )
                claim = (row.id, row.fence)
                recognition = row.kind == "recognition"
        if row is not None:
            if recognition:
                log_recognition_timing(
                    logger,
                    "claimed",
                    claim[0],
                    fence=claim[1],
                    at_ms=self.now_ms(),
                )
            return claim
        if missing_reservation:
            self._quarantine_missing_reservations(limit=10)
        return None

    def _quarantine_missing_reservations(self, *, limit):
        anomalies = []
        with Session(self.engine) as db, db.begin():
            self.control(db, authorized=True)
            rows = list(
                db.scalars(
                    select(AIRequest)
                    .where(
                        AIRequest.state == "queued",
                        AIRequest.user_id.is_not(None),
                        ~select(AIReservation.request_id)
                        .where(AIReservation.request_id == AIRequest.id)
                        .exists(),
                    )
                    .order_by(AIRequest.created_at, AIRequest.id)
                    .with_for_update(skip_locked=True)
                    .limit(limit)
                )
            )
            for row in rows:
                self._abort_missing_reservation_row(db, row)
            anomalies = db.info.pop("_billing_anomalies", [])
        self._emit_billing_anomalies(anomalies)
        return len(anomalies)

    def occupying(self):
        """Requests that may still have a send in flight.

        A finished uncertain request is terminal: its unknown cost stays held by
        the budget ledger and the circuit breaker, so it no longer blocks the
        user's or the site's next request. An uncertain request whose dead lease
        was just reclaimed keeps its slot for one lease period, because the old
        worker could still be sending.
        """
        recent = select(AIAttempt.request_id).where(
            AIAttempt.finished_at > self.now() - self.cfg.lease_seconds
        )
        return or_(
            AIRequest.state == "dispatching",
            and_(
                AIRequest.state == "delivery_uncertain",
                AIRequest.error_code.in_(
                    ("lease_expired_uncertain", "cancel_after_dispatch")
                ),
                AIRequest.id.in_(recent),
            ),
        )

    def owned(self, db, request_id, fence, worker_id, state):
        row = db.scalar(
            select(AIRequest).where(AIRequest.id == request_id).with_for_update()
        )
        if (
            not row
            or row.fence != fence
            or row.lease_owner != worker_id
            or row.state != state
            or not row.lease_until
            or row.lease_until <= self.now()
        ):
            return None
        return row

    def _bound_bytes(self, kind, clear_payload):
        # A loose synthetic byte bound, NOT a real vision tokenizer.
        return len(
            json.dumps(build_request(kind, clear_payload), ensure_ascii=False).encode()
        )

    def prepare_dispatch(self, request_id, fence=None, worker_id=None):
        """S6: read + decrypt the sealed payload before the global lock.

        ``ai_payloads`` rows are insert-once per random request id and only ever
        deleted, and the AES-GCM AAD binds the plaintext to ``request_id``. The
        locked dispatch still re-checks lease/fence, user, payload presence and
        expiry, switch, policy and caps; this pre-work grants nothing. Any
        decrypt failure returns None so dispatch falls back to the original
        in-lock decrypt (same error at the same point).

        T0 P2-1: the same single lock-free read also skips the decrypt when the
        switch is off or the lease is no longer ours (stopped production, lost
        lease), so those cheap refusals do not pay for a large decrypt.
        """
        query = (
            select(AIRequest.kind, AIPayload.body, AIPayload.image)
            .join(AIPayload, AIPayload.request_id == AIRequest.id)
            .where(
                AIRequest.id == request_id,
                AIRequest.state == "queued",
                select(AIControl.dispatch_enabled)
                .where(AIControl.id == "global")
                .scalar_subquery()
                .is_(True),
            )
        )
        if fence is not None:
            query = query.where(
                AIRequest.fence == fence, AIRequest.lease_owner == worker_id
            )
        with Session(self.engine) as db:
            found = db.execute(query).first()
        if not found:
            return None
        kind, sealed, image = found
        try:
            clear = self._open_payload(request_id, sealed, image)
        except Fault:
            return None
        size = self._bound_bytes(kind, clear) if self.cfg.provider == "mock" else None
        return PreparedPayload(kind, clear, size)

    def _dispatch_tx(self, db, request_id, fence, worker_id, prepared):
        self.control(db, enabled=True)
        row = self.owned(db, request_id, fence, worker_id, "queued")
        if not row:
            return None, None
        user = db.get(User, row.user_id)
        payload_expires = db.scalar(
            select(AIPayload.expires_at).where(AIPayload.request_id == row.id)
        )
        if (
            not user
            or user.status != "active"
            or payload_expires is None
            or payload_expires <= self.now()
        ):
            self.cancel_row(db, row)
            return None, None
        active, own_active = db.execute(
            select(
                func.count(),
                func.count().filter(AIRequest.user_id == row.user_id),
            )
            .select_from(AIRequest)
            .where(
                self.occupying(),
                AIRequest.reconciled_at.is_(None),
            )
        ).one()
        if prepared is not None and prepared.kind == row.kind:
            clear_payload = prepared.clear
            request_bytes = prepared.request_bytes
        else:
            payload = db.get(AIPayload, row.id)
            clear_payload = self._open_payload(row.id, payload.body, payload.image)
            request_bytes = None
        if row.kind == "recognition":
            frozen = clear_payload.get(FROZEN_RECOGNITION_PROMPT)
            if frozen is None:
                # Queued requests from before negotiation used the legacy bundle.
                if row.prompt_version == CENTRAL_MEAL_V2:
                    raise Fault(503, "content_unavailable")
            elif (
                not isinstance(frozen, dict)
                or frozen.get("version") != row.prompt_version
            ):
                raise Fault(503, "content_unavailable")
        if (
            active >= self.cfg.global_concurrency
            or own_active >= self.cfg.user_concurrency
        ):
            row.lease_owner, row.lease_until = None, None
            return None, None
        reservation = db.get(AIReservation, row.id)
        price = (
            self._load_price(db, reservation.price_version)
            if reservation is not None
            else None
        )
        if reservation is None or price is None:
            missing = "reservation" if reservation is None else "price"
            price_version = None if reservation is None else reservation.price_version
            if reservation is not None and reservation.state not in {
                "settled",
                "released",
            }:
                reservation.state = "unknown"
            row.state, row.delivery, row.error_code = (
                "cancelled",
                "not_sent",
                "aborted_before_send",
            )
            row.fence += 1
            row.lease_owner, row.lease_until = None, None
            row.expires_at = self.now() + self.cfg.result_ttl_seconds
            db.execute(delete(AIPayload).where(AIPayload.request_id == row.id))
            anomaly = self._record_billing_anomaly(
                db, row, missing=missing, price_version=price_version
            )
            db.info.setdefault("_billing_anomalies", []).append(anomaly)
            return None, None
        if price.version != self.price_version():
            self._abort_unsent_row(db, row)
            return None, None
        if self.cfg.provider == "deepseek":
            policy = real_ai_policy(self.cfg, self.now())
            if row.kind not in policy.kinds:
                row.lease_owner, row.lease_until = None, None
                return None, None
            if policy.enforce_send_limits and not send_limits.consume(
                db, row, self.now()
            ):
                self.cancel_row(db, row)
                row.error_code = send_limits.DISPATCH_EXHAUSTED
                return None, None
        if (
            price.synthetic
            and (
                request_bytes
                if request_bytes is not None
                else self._bound_bytes(row.kind, clear_payload)
            )
            > price.input_cap
        ):
            self.cancel_row(db, row)
            row.state, row.error_code = "failed", "input_bound_exceeded"
            return None, None
        row.state, row.delivery = "dispatching", "uncertain"
        dispatched_at_ms = self.now_ms()
        started_at = dispatched_at_ms // 1000
        attempt = AIAttempt(
            id=str(uuid4()),
            request_id=row.id,
            attempt_no=1,
            fence=fence,
            state="dispatching",
            started_at=started_at,
        )
        db.add(attempt)
        origin_ms = (
            row.created_at_ms
            if row.created_at_ms is not None
            else row.created_at * 1000
        )
        dispatch_event = {
            "event": "ai_dispatch",
            "request_id": row.id,
            "kind": row.kind,
            "queue_wait_ms": max(0, dispatched_at_ms - origin_ms),
        }
        return (row.kind, clear_payload), dispatch_event

    def dispatch(self, request_id, fence, worker_id):
        prepared = self.prepare_dispatch(request_id, fence, worker_id)
        anomalies = []
        with Session(self.engine) as db, db.begin():
            dispatch_result, dispatch_event = self._dispatch_tx(
                db, request_id, fence, worker_id, prepared
            )
            anomalies = db.info.pop("_billing_anomalies", [])
        # Emit structured logs only after the send-boundary transaction commits.
        self._emit_billing_anomalies(anomalies)
        if dispatch_event is not None:
            logger.info(json.dumps(dispatch_event))
        return dispatch_result

    def heartbeat(self, request_id, fence, worker_id):
        with Session(self.engine) as db, db.begin():
            self.control(db, authorized=True, share=True)
            row = self.owned(db, request_id, fence, worker_id, "dispatching")
            if not row:
                return False
            row.lease_until = self.now() + self.cfg.lease_seconds
            return True

    def finish(
        self,
        request_id,
        fence,
        worker_id,
        raw=None,
        failure=None,
        *,
        provider_latency_ms=None,
        outcome=None,
    ):
        anomaly_event = None
        finish_outcome = None
        with Session(self.engine) as db, db.begin():
            control = self.control(db, authorized=True)
            row = self.owned(db, request_id, fence, worker_id, "dispatching")
            if not row:
                return False
            attempt = db.scalar(select(AIAttempt).where(AIAttempt.request_id == row.id))
            cancelled = row.error_code == USER_CANCEL_PENDING
            reservation = db.get(AIReservation, row.id)
            price = (
                self._load_price(db, reservation.price_version)
                if reservation is not None
                else None
            )
            billing_missing = (
                "reservation"
                if reservation is None
                else ("price" if price is None else None)
            )
            real = True if price is None else (not price.synthetic)
            row.lease_owner, row.lease_until = None, None
            now = self.now()
            row.expires_at = now + self.cfg.result_ttl_seconds
            usage = None
            if failure:
                row.error_code = (
                    "provider_" + failure.code
                    if failure.code
                    in {
                        "429",
                        "5xx",
                        "auth",
                        "balance",
                        "timeout",
                        "disconnect",
                        "invalid",
                        "response_limit",
                    }
                    else "provider_unknown"
                )
                if failure.definitely_unbilled and not real:
                    row.state, row.delivery = "failed", "sent"
                    settlement = "release"
                else:
                    row.state, row.delivery = "delivery_uncertain", "uncertain"
                    settlement = "unknown"
                if failure.code in {"auth", "balance"}:
                    control.dispatch_enabled, control.reason = (
                        False,
                        "provider_disabled",
                    )
                if failure.raw_response is not None and not cancelled:
                    db.add(
                        AIResult(
                            request_id=row.id,
                            raw_response=self.vault.seal(
                                failure.raw_response, row.id + ":raw"
                            ),
                            result=None,
                            validation_status="provider_error",
                            expires_at=self.now() + self.cfg.result_ttl_seconds,
                        )
                    )
            else:
                recognition_format = None
                if row.kind == "recognition":
                    recognition_format = (
                        CENTRAL_MEAL_V2
                        if row.prompt_version == CENTRAL_MEAL_V2
                        else "food_items"
                    )
                result, validation = response_result(
                    raw, recognition_format=recognition_format
                )
                if (
                    row.kind == "recognition"
                    and result is not None
                    and provider_latency_ms is not None
                ):
                    # Keep metadata inside the extensible result map so older APIs can
                    # still serve results after a rollback. Billing uses raw usage below.
                    result["usage"] = (result["usage"] or {}) | {
                        "provider_latency_ms": provider_latency_ms
                    }
                row.state, row.delivery = (
                    ("failed" if validation == "response_parse" else "succeeded"),
                    "sent",
                )
                row.error_code = "response_parse" if row.state == "failed" else None
                if not cancelled:
                    db.add(
                        AIResult(
                            request_id=row.id,
                            raw_response=self.vault.seal(raw, row.id + ":raw"),
                            result=self.vault.seal(result, row.id + ":result"),
                            validation_status=validation,
                            expires_at=self.now() + self.cfg.result_ttl_seconds,
                        )
                    )
                # Only verified provider usage can settle a real request.
                settlement = "settle"
                usage = (
                    raw.get("usage") if getattr(raw, "usage_verified", True) else None
                )
            if billing_missing is not None:
                anomaly_code = (
                    "billing_reservation_missing"
                    if billing_missing == "reservation"
                    else "billing_price_missing"
                )
                row.state, row.delivery, row.error_code = (
                    "delivery_uncertain",
                    "uncertain",
                    anomaly_code,
                )
                attempt.state, attempt.error_code, attempt.finished_at = (
                    "delivery_uncertain",
                    anomaly_code,
                    now,
                )
                if cancelled:
                    row.state = "cancelled"
                if reservation is not None and reservation.state not in {
                    "settled",
                    "released",
                }:
                    reservation.state = "unknown"
                anomaly_event = self._record_billing_anomaly(
                    db,
                    row,
                    missing=billing_missing,
                    price_version=None
                    if reservation is None
                    else reservation.price_version,
                    provider_failed=failure is not None,
                    has_raw_response=(
                        (failure.raw_response is not None)
                        if failure
                        else (raw is not None)
                    ),
                )
            else:
                attempt.state, attempt.error_code, attempt.finished_at = (
                    row.state,
                    row.error_code,
                    now,
                )
                if cancelled:
                    row.state, row.error_code = "cancelled", "user_cancelled"
                self.account(db, row, settlement, usage, attempt)
            db.execute(delete(AIPayload).where(AIPayload.request_id == row.id))
            finish_outcome = {
                "state": row.state,
                "error_code": row.error_code,
                "delivery": row.delivery,
            }
            recognition = row.kind == "recognition"
            if recognition:
                operation_id = row.operation_id
                finish_commit_started_ms = self.now_ms()
        if recognition:
            log_recognition_timing(
                logger,
                "terminal_committed",
                request_id,
                fence=fence,
                state=finish_outcome["state"],
                commit_started_ms=finish_commit_started_ms,
                at_ms=self.now_ms(),
            )
            notify(self.engine, RECOGNITION_DONE, operation_id)
            if self.recognition_committed is not None:
                self.recognition_committed(operation_id)
        if anomaly_event is not None:
            logger.error(json.dumps(anomaly_event))
        if outcome is not None and finish_outcome is not None:
            outcome.update(finish_outcome)
        return True

    def access_operation(
        self, operation_id, user_id, *, recognition_only=False, connection=None
    ):
        with Session(self.engine if connection is None else connection) as db:
            row = db.scalar(
                select(AIRequest).where(
                    AIRequest.operation_id == operation_id, AIRequest.user_id == user_id
                )
            )
            if not row:
                raise Fault(404, "not_found")
            if recognition_only and row.kind != "recognition":
                raise Fault(422, "invalid_params")
            read_at_ms = self._recognition_terminal_read_at(row)
            view = self.view(db, row, cache_result=True)
            self._log_recognition_terminal_read(row, view, read_at_ms, "operation")
            return view

    def _recognition_terminal_read_at(self, row):
        if row.kind == "recognition" and (
            row.state not in PENDING_STATES or row.error_code == USER_CANCEL_PENDING
        ):
            return self.now_ms()
        return None

    @staticmethod
    def _log_recognition_terminal_read(row, view, read_at_ms, via):
        if read_at_ms is not None:
            log_recognition_timing(
                logger,
                "terminal_read",
                row.id,
                operation_id=row.operation_id,
                fence=row.fence,
                state=view["state"],
                at_ms=read_at_ms,
                via=via,
            )

    def _abort_unsent_row(self, db, row, attempt=None):
        row.state, row.delivery, row.error_code = (
            "cancelled",
            "not_sent",
            "aborted_before_send",
        )
        if attempt:
            attempt.state, attempt.finished_at, attempt.error_code = (
                "cancelled",
                self.now(),
                "aborted_before_send",
            )
        row.fence += 1
        row.lease_owner, row.lease_until = None, None
        row.expires_at = self.now() + self.cfg.result_ttl_seconds
        self.account(db, row, "release", attempt=attempt)
        db.execute(delete(AIPayload).where(AIPayload.request_id == row.id))

    def abort_unsent(self, request_id, fence, worker_id):
        """Close a committed send boundary only before this worker calls providers."""
        with Session(self.engine) as db, db.begin():
            self.control(db, authorized=True)
            row = self.owned(db, request_id, fence, worker_id, "dispatching")
            if not row:
                return False
            attempt = db.scalar(select(AIAttempt).where(AIAttempt.request_id == row.id))
            if (
                not attempt
                or attempt.fence != fence
                or attempt.state != "dispatching"
                or attempt.finished_at is not None
            ):
                return False
            self._abort_unsent_row(db, row, attempt)
            return True

    def _delete_payload(self, db, row, batch):
        if batch:
            batch.payloads.append(row.id)
        else:
            db.execute(delete(AIPayload).where(AIPayload.request_id == row.id))

    def cancel_row(self, db, row, reason=None, batch=None):
        if row.state not in PENDING_STATES:
            return
        if row.state == "dispatching" and reason is None:
            row.error_code = USER_CANCEL_PENDING
            self._delete_payload(db, row, batch)
            return
        row.fence += 1
        row.lease_owner, row.lease_until = None, None
        row.expires_at = self.now() + self.cfg.result_ttl_seconds
        if row.state == "dispatching":
            row.state, row.delivery, row.error_code = (
                "delivery_uncertain",
                "uncertain",
                reason,
            )
            attempt = (
                batch.attempts.get(row.id)
                if batch
                else db.scalar(select(AIAttempt).where(AIAttempt.request_id == row.id))
            )
            if attempt:
                attempt.state, attempt.finished_at, attempt.error_code = (
                    row.state,
                    self.now(),
                    row.error_code,
                )
            self.account(db, row, "unknown", attempt=attempt, batch=batch)
        elif (
            row.state == "queued"
            and row.user_id is not None
            and (
                batch.reservations.get(row.id)
                if batch
                else db.get(AIReservation, row.id)
            )
            is None
        ):
            self._abort_missing_reservation_row(db, row)
            return
        else:
            row.state = "cancelled"
            self.account(db, row, "release", batch=batch)
        self._delete_payload(db, row, batch)

    def cancel_rows(self, db, rows, reason=None, *, state=None):
        """``cancel_row`` for every locked row, with batched reads and writes.

        Same transaction, same per-row transitions and the same lock order:
        control, then the request rows (already locked by the caller), then
        the budgets a release touches, by id, in one statement. Reservations,
        attempts and prices are read once instead of once per row; payload
        deletes run once at the end, and the per-row unknown-cost threshold
        checks are replayed there from one read.
        ``state``, if given, is set on each row first, after the reads, so it
        is flushed once with the rest of that row's transition.
        """
        batch = _CancelBatch()

        def effective(row):
            return state or row.state

        uncertain = [
            row.id
            for row in rows
            if reason is not None and effective(row) == "dispatching"
        ]
        # A user cancel of a dispatching row only flags it; finish settles it.
        ids = [
            row.id
            for row in rows
            if effective(row) != "dispatching" or reason is not None
        ]
        for chunk in _chunks(ids):
            batch.reservations.update(
                (r.request_id, r)
                for r in db.scalars(
                    select(AIReservation).where(AIReservation.request_id.in_(chunk))
                )
            )
        for chunk in _chunks(uncertain):  # only this transition closes attempts
            batch.attempts.update(
                (a.request_id, a)
                for a in db.scalars(
                    select(AIAttempt).where(AIAttempt.request_id.in_(chunk))
                )
            )
        releasing = set()
        for row in rows:
            reservation = batch.reservations.get(row.id)
            if (
                effective(row) in ("accepted", "queued")
                and reservation is not None
                and reservation.state not in {"settled", "released"}
                and batch.price(self, db, reservation.price_version) is not None
            ):
                releasing.update(
                    (reservation.global_budget_id, reservation.user_budget_id)
                )
        if releasing:
            batch.budgets = {
                b.id: b
                for b in db.scalars(
                    select(BudgetAccount)
                    .where(BudgetAccount.id.in_(sorted(releasing)))
                    .order_by(BudgetAccount.id)
                    .with_for_update()
                    .execution_options(populate_existing=True)
                )
            }
        for step, row in enumerate(rows):
            batch.step = step
            if state is not None:
                row.state = state
            self.cancel_row(db, row, reason, batch=batch)
        for chunk in _chunks(batch.payloads):
            db.execute(delete(AIPayload).where(AIPayload.request_id.in_(chunk)))
        if batch.checks and self._unknown_threshold_crossed(db, batch):
            control = self.control(db)
            control.dispatch_enabled = False
            # A billing anomaly is the more specific stop; whichever row came
            # first, the threshold never replaces it.
            if control.reason != "billing_integrity_error":
                control.reason = "unknown_threshold"

    def _unknown_threshold_crossed(self, db, batch):
        """Replay every per-row ``real_anomaly_stop`` check from one read.

        The check at (step, t) counted reservations already unknown before the
        batch or turned unknown at a step <= ``step``, with an attempt started
        at/after ``t - window``. For one ``t`` the latest step counts the most.
        """
        window = self.cfg.real_ai_unknown_window_seconds
        latest = {at: step for step, at in batch.checks}  # steps only grow
        found = db.execute(
            self._recent_unknown(
                AIReservation.request_id,
                AIAttempt.started_at,
                since=min(latest) - window,
            )
        ).all()
        return any(
            sum(
                1
                for request_id, started_at in found
                if started_at >= at - window
                and batch.unknown_at.get(request_id, -1) <= step
            )
            >= self.cfg.real_ai_unknown_stop_threshold
            for at, step in latest.items()
        )

    def access(self, request_id, user_id, action=None):
        with Session(self.engine) as db:
            # GET joins the optional result; ACK locks only its own request.
            result = _UNSET
            cancellation = None
            if action is None:
                found = db.execute(
                    select(AIRequest, AIResult)
                    .outerjoin(AIResult, AIResult.request_id == AIRequest.id)
                    .where(AIRequest.id == request_id, AIRequest.user_id == user_id)
                ).one_or_none()
                row, result = found if found is not None else (None, None)
            else:
                query = (
                    select(AIRequest)
                    .where(AIRequest.id == request_id, AIRequest.user_id == user_id)
                    .with_for_update()
                )
                if action == "cancel":
                    row = db.scalar(
                        select(AIRequest).where(
                            AIRequest.id == request_id, AIRequest.user_id == user_id
                        )
                    )
                    if (
                        row is not None
                        and row.state in PENDING_STATES
                        and row.error_code != USER_CANCEL_PENDING
                    ):
                        if row.expires_at and row.expires_at <= self.now():
                            raise Fault(410, "result_expired")
                        self.control(db, authorized=True)
                        row = db.scalar(query.execution_options(populate_existing=True))
                        if row is not None and (
                            not row.expires_at or row.expires_at > self.now()
                        ):
                            was_pending = (
                                row.state in PENDING_STATES
                                and row.error_code != USER_CANCEL_PENDING
                            )
                            self.cancel_row(db, row)
                            if was_pending and row.kind == "recognition":
                                cancellation = (row.id, row.fence)
                else:
                    row = db.scalar(query)
            if not row:
                raise Fault(404, "not_found")
            if row.expires_at and row.expires_at <= self.now():
                raise Fault(410, "result_expired")
            if action == "ack":
                if row.state != "succeeded":
                    raise Fault(409, "invalid_state")
                row.acked = True
            if action is not None:
                db.flush()
            read_at_ms = (
                self._recognition_terminal_read_at(row) if action is None else None
            )
            result = self.view(db, row, result, cache_result=action is None)
            self._log_recognition_terminal_read(row, result, read_at_ms, "request")
            if action is not None:
                if cancellation:
                    cancel_commit_started_ms = self.now_ms()
                db.commit()
                if cancellation:
                    log_recognition_timing(
                        logger,
                        "terminal_committed",
                        cancellation[0],
                        fence=cancellation[1],
                        state=result["state"],
                        commit_started_ms=cancel_commit_started_ms,
                        at_ms=self.now_ms(),
                    )
                self._emit_billing_anomalies(db.info.pop("_billing_anomalies", []))
            return result

    def work_flags(self):
        """Read-only hints. Claim and recovery still enforce their own dispatch gates."""
        now = self.now()
        queued = select(AIRequest.id).where(
            AIRequest.state == "queued",
            AIRequest.lease_owner.is_(None),
            AIRequest.user_id.is_not(None),
            self._has_unexpired_payload(now),
        )
        expired_lease = select(AIRequest.id).where(
            AIRequest.state.in_(("queued", "dispatching")),
            self._expired_lease(now),
        )
        with self.engine.connect() as db:
            ready, recover = db.execute(
                select(queued.exists(), expired_lease.exists())
            ).one()
            return ready, recover

    @staticmethod
    def _expired_lease(now):
        return and_(AIRequest.lease_until != 0, AIRequest.lease_until <= now)

    def _recover_tasks(self, db, now, limit, *, leases_only):
        queued = AIRequest.state == "queued"
        eligible = self._expired_lease(now)
        if not leases_only:
            missing_reservation = and_(
                queued,
                AIRequest.user_id.is_not(None),
                ~select(AIReservation.request_id)
                .where(AIReservation.request_id == AIRequest.id)
                .exists(),
            )
            eligible = or_(
                eligible,
                and_(
                    queued,
                    or_(AIPayload.expires_at.is_(None), AIPayload.expires_at <= now),
                ),
                missing_reservation,
            )
        rows = db.execute(
            select(AIRequest, AIPayload.expires_at)
            .outerjoin(AIPayload, AIPayload.request_id == AIRequest.id)
            .where(AIRequest.state.in_(("queued", "dispatching")), eligible)
            .order_by(case((queued, 1), else_=0), AIRequest.created_at, AIRequest.id)
            .with_for_update(of=AIRequest, skip_locked=True)
            .limit(limit)
        ).all()
        requeued = False
        for row, payload_expiry in rows:
            if row.state == "dispatching":
                self.cancel_row(db, row, reason="lease_expired_uncertain")
            elif (
                row.state == "queued"
                and row.user_id is not None
                and db.get(AIReservation, row.id) is None
            ):
                self._abort_missing_reservation_row(db, row)
            elif payload_expiry is None or payload_expiry <= now:
                self.cancel_row(db, row)
            else:
                row.fence += 1
                row.lease_owner, row.lease_until = None, None
                requeued = True
        return len(rows), requeued

    def recover_leases(self, *, limit):
        anomalies = []
        with Session(self.engine) as db, db.begin():
            self.control(db, authorized=True)
            now = self.now()
            _, requeued = self._recover_tasks(db, now, limit, leases_only=True)
            # A skipped or over-limit dispatch may still need to record unknown cost.
            pending_dispatch = select(AIRequest.id).where(
                AIRequest.state == "dispatching", self._expired_lease(now)
            )
            blocked = db.scalar(select(pending_dispatch.exists()))
            anomalies = db.info.pop("_billing_anomalies", [])
        self._emit_billing_anomalies(anomalies)
        return requeued, blocked

    def recover_and_clean(self, *, limit=None):
        """Sweep expired work and content. The maintenance CLI may request a full pass."""
        anomalies = []
        with Session(self.engine) as db, db.begin():
            self.control(db, authorized=True)
            now = self.now()
            recovered, _ = self._recover_tasks(db, now, limit, leases_only=False)
            more = limit is not None and recovered == limit
            for model in (AIResult, AIPayload):
                expired = model.expires_at <= now
                if limit is not None:
                    ids = (
                        select(model.request_id)
                        .where(expired)
                        .order_by(model.expires_at, model.request_id)
                        .with_for_update(skip_locked=True)
                        .limit(limit)
                    )
                    expired = model.request_id.in_(ids)
                result = db.execute(
                    delete(model)
                    .where(expired)
                    .execution_options(synchronize_session=False)
                )
                more = more or (limit is not None and result.rowcount == limit)
            anomalies = db.info.pop("_billing_anomalies", [])
        self._emit_billing_anomalies(anomalies)
        return more

    def authorize_empty(self):
        """Bootstrap an unbound database with no potentially dispatchable work."""
        with Session(self.engine) as db, db.begin():
            control = self.control(db)
            if control.dispatch_epoch or db.scalar(
                select(AIRequest.id).where(AIRequest.state.in_(PENDING_STATES)).limit(1)
            ):
                raise Fault(409, "dispatch_review_required")
            control.dispatch_epoch = deployment_epoch(self.cfg.dispatch_marker_file)
            control.dispatch_db_identity = database_identity(db)
            control.dispatch_enabled, control.dispatch_reviewed = True, True
            control.reason = "bootstrap_reviewed"

    def quarantine_restored(self):
        """Bind a fresh epoch and quarantine all potentially sent snapshot work."""
        with Session(self.engine) as db, db.begin():
            control = self.control(db)
            epoch = deployment_epoch(self.cfg.dispatch_marker_file)
            identity = database_identity(db)
            if control.dispatch_epoch == epoch and (
                control.dispatch_reviewed or control.dispatch_db_identity != identity
            ):
                raise Fault(409, "dispatch_epoch_rotation_required")
            control.dispatch_enabled, control.dispatch_reviewed = False, False
            control.reason = "restored_quarantine"
            rows = list(
                db.scalars(
                    select(AIRequest)
                    .where(AIRequest.state.in_(PENDING_STATES))
                    .with_for_update()
                )
            )
            # Reuse the dead-dispatch transition for every row.
            self.cancel_rows(db, rows, "restored_uncertain", state="dispatching")
            control.dispatch_epoch, control.dispatch_db_identity = epoch, identity
            anomalies = db.info.pop("_billing_anomalies", [])
        self._emit_billing_anomalies(anomalies)
        return len(rows)

    def resume_reviewed(self):
        with Session(self.engine) as db, db.begin():
            control = self.control(db)
            require_binding(db, control, self.cfg.dispatch_marker_file, reviewed=False)
            review_pending = not control.dispatch_reviewed or (
                self.cfg.provider == "deepseek" and not control.dispatch_enabled
            )
            if review_pending and db.scalar(
                select(AIRequest.id).where(AIRequest.state.in_(PENDING_STATES)).limit(1)
            ):
                raise Fault(409, "dispatch_review_required")
            control.dispatch_enabled, control.dispatch_reviewed = True, True
            control.reason = "administrator_reviewed"

    def delete_user_content(self, db, user_id):
        # Called while Auth already holds the user lock, before committing deletion.
        pending = select(AIRequest.id).where(
            AIRequest.user_id == user_id, AIRequest.state.in_(PENDING_STATES)
        )
        if db.scalar(pending.limit(1)):
            self.control(db, authorized=True)
            rows = list(
                db.scalars(
                    select(AIRequest)
                    .where(
                        AIRequest.user_id == user_id,
                        AIRequest.state.in_(PENDING_STATES),
                    )
                    .with_for_update()
                )
            )
            self.cancel_rows(db, rows)
        request_ids = select(AIRequest.id).where(AIRequest.user_id == user_id)
        for model in (AIResult, AIPayload):
            db.execute(delete(model).where(model.request_id.in_(request_ids)))
        db.execute(
            update(AIRequest)
            .where(AIRequest.user_id == user_id, AIRequest.result.is_not(None))
            .values(result=None)
            .execution_options(synchronize_session=False)
        )
