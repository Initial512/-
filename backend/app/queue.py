"""Persistent single-dispatch queue and integer synthetic microcredit ledger.

Every mutation locks the singleton control row, then request, then budgets. API
creation/deletion may first lock their user; workers never lock users after control.
Provider execution happens outside these transactions. No unknown request retries.
"""

import hashlib
import json
from app.ai_admin import synthetic_user_budget
import time
from decimal import Decimal
from uuid import uuid4
from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.orm import Session
from app.auth import Fault
from app.db import (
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
from app.provider import BUNDLE
from app.gateway_provider import response_result, build_request
from app.content_vault import ContentVault
from app.dispatch_gate import database_identity, deployment_epoch, require_binding
from app.price_policy import CNY_POLICY
from app.real_vision_gate import RESERVE_NANOYUAN, real_ai_policy
from app import budget_policy, send_limits


PENDING_STATES = ("accepted", "queued", "dispatching")


class Queue:
    def __init__(self, engine, cfg, clock=None):
        self.engine, self.cfg, self.clock = engine, cfg, clock or time.time
        self.vault = ContentVault(cfg.content_key_file)

    def now(self):
        return int(self.clock())

    def control(self, db, enabled=False, *, authorized=False):
        row = db.scalar(
            select(AIControl).where(AIControl.id == "global").with_for_update()
        )
        if not row:
            raise Fault(503, "dispatch_disabled")
        if enabled or authorized:
            require_binding(db, row, self.cfg.dispatch_marker_file)
        if enabled and not row.dispatch_enabled:
            raise Fault(503, "dispatch_disabled")
        return row

    def check_dispatch(self, request_id=None, fence=None, worker_id=None):
        with Session(self.engine) as db, db.begin():
            self.control(db, enabled=True)
            row = (
                None
                if request_id is None
                else self.owned(db, request_id, fence, worker_id, "dispatching")
            )
            if request_id is not None and row is None:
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

    def view(self, db, row):
        if row.expires_at and row.expires_at <= self.now():
            raise Fault(410, "result_expired")
        result = db.get(AIResult, row.id)
        return {
            "request_id": row.id,
            "state": row.state,
            "prompt_version": row.prompt_version,
            "delivery": row.delivery,
            "result": self.vault.open(result.result, row.id + ":result")
            if result
            else self.vault.open(row.result, row.id + ":legacy"),
            "acked": row.acked,
            "error_code": row.error_code,
        }

    def enqueue(self, body, kind, user_id, key):
        payload = body.model_dump(mode="json")
        if key != str(body.operation_id):
            raise Fault(409, "idempotency_conflict")
        if kind == "recipe" and body.catalog_version != BUNDLE["catalog_version"]:
            raise Fault(422, "invalid_params")
        version = BUNDLE[
            "food_prompt_version" if kind == "recognition" else "recipe_prompt_version"
        ]
        digest = hashlib.sha256(
            (kind + version + json.dumps(payload, sort_keys=True)).encode()
        ).hexdigest()
        with Session(self.engine) as db, db.begin():
            user = db.scalar(select(User).where(User.id == user_id).with_for_update())
            if not user or user.status != "active":
                raise Fault(403, "account_inactive")
            row = db.scalar(
                select(AIRequest).where(
                    AIRequest.user_id == user_id,
                    AIRequest.operation_id == str(body.operation_id),
                )
            )
            if row:
                if row.payload_hash != digest:
                    raise Fault(409, "idempotency_conflict")
                return self.view(db, row)
            control = self.control(db, enabled=True)
            price = db.get(ProviderPrice, control.price_version)
            real = self.cfg.provider == "deepseek"
            if real and kind not in real_ai_policy(self.cfg, self.now()).kinds:
                raise Fault(503, "real_ai_kind_disabled")
            if real:
                # Independent send-count cap (advisory here; hard at dispatch).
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
            # Creation rate is persisted; idempotent replays never consume a new slot.
            recent = db.scalar(
                select(func.count())
                .select_from(AIRequest)
                .where(
                    AIRequest.user_id == user_id,
                    AIRequest.created_at >= self.now() - 60,
                )
            )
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
            if real:
                # Continuous mode: reviewed monthly site budget + daily user budget.
                month, day = budget_policy.periods(self.now())
                global_id = budget_policy.global_id(month)
                user_budget_id = budget_policy.ensure_user_account(db, user_id, day)
            else:
                global_id, user_budget_id = "global", "user:" + user_id
            if (
                self.cfg.mock_auto_allowance
                and not real
                and not db.get(BudgetAccount, user_budget_id)
            ):
                # The user row is locked above. Existing limits and the global
                # budget remain authoritative.
                db.add(synthetic_user_budget(user_id))
            budgets = list(
                db.scalars(
                    select(BudgetAccount)
                    .where(BudgetAccount.id.in_([global_id, user_budget_id]))
                    .order_by(BudgetAccount.id)
                    .with_for_update()
                )
            )
            if len(budgets) != 2 or any(b.currency != price.currency for b in budgets):
                raise Fault(503, "budget_unconfigured")
            if any(
                b.limit_amount - b.reserved_amount - b.spent_amount < amount
                for b in budgets
            ):
                raise Fault(429, "budget_exhausted")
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
                created_at=self.now(),
                delivery="not_sent",
                fence=0,
            )
            db.add(row)
            db.flush()
            reservation = AIReservation(
                request_id=row.id,
                price_version=price.version,
                user_budget_id=user_budget_id,
                global_budget_id=global_id,
                amount=amount,
                state="held",
            )
            db.add(reservation)
            db.add(
                AIPayload(
                    request_id=row.id,
                    body=self.vault.seal(payload, row.id + ":payload"),
                    expires_at=self.now() + self.cfg.payload_ttl_seconds,
                )
            )
            for budget in budgets:
                budget.reserved_amount += amount
                self.event(db, reservation, budget.id, "reserve", amount)
            row.state = "queued"
            db.flush()
            return self.view(db, row)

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

    def account(self, db, row, mode, raw_usage=None, attempt=None):
        reservation = db.get(AIReservation, row.id)
        if not reservation or reservation.state in {"settled", "released"}:
            return
        price = db.get(ProviderPrice, reservation.price_version)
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
            reservation.state = "unknown"
            if not price.synthetic:
                self.real_anomaly_stop(db)
            return
        # A release is legal only when the caller has proven no upstream send/charge.
        for bid in sorted([reservation.global_budget_id, reservation.user_budget_id]):
            budget = db.scalar(
                select(BudgetAccount).where(BudgetAccount.id == bid).with_for_update()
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

    def real_anomaly_stop(self, db):
        """Circuit breaker: too many recent paid outcomes of unknown cost."""
        since = self.now() - self.cfg.real_ai_unknown_window_seconds
        recent = db.scalar(
            select(func.count())
            .select_from(AIReservation)
            .join(AIAttempt, AIAttempt.request_id == AIReservation.request_id)
            .join(ProviderPrice, ProviderPrice.version == AIReservation.price_version)
            .where(
                AIReservation.state == "unknown",
                ProviderPrice.synthetic.is_(False),
                AIAttempt.started_at >= since,
            )
        )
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

    def claim(self, worker_id):
        with Session(self.engine) as db, db.begin():
            self.control(db, enabled=True)
            real = self.cfg.provider == "deepseek"
            kinds = real_ai_policy(self.cfg, self.now()).kinds if real else None
            matching_reservations = select(AIReservation.request_id).where(
                AIReservation.price_version == self.price_version()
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
                    AIRequest.user_id.not_in(blocked_users),
                    AIRequest.id.in_(matching_reservations),
                    AIRequest.kind.in_(kinds) if real else True,
                )
                .order_by(AIRequest.created_at, AIRequest.id)
                .with_for_update(skip_locked=True)
                .limit(1)
            )
            if not row:
                return None
            row.fence += 1
            row.lease_owner, row.lease_until = (
                worker_id,
                self.now() + self.cfg.lease_seconds,
            )
            return row.id, row.fence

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

    def dispatch(self, request_id, fence, worker_id):
        with Session(self.engine) as db, db.begin():
            self.control(db, enabled=True)
            row = self.owned(db, request_id, fence, worker_id, "queued")
            if not row:
                return None
            user, payload = db.get(User, row.user_id), db.get(AIPayload, row.id)
            if (
                not user
                or user.status != "active"
                or not payload
                or payload.expires_at <= self.now()
            ):
                self.cancel_row(db, row)
                return None
            active = db.scalar(
                select(func.count())
                .select_from(AIRequest)
                .where(
                    self.occupying(),
                    AIRequest.reconciled_at.is_(None),
                )
            )
            own_active = db.scalar(
                select(func.count())
                .select_from(AIRequest)
                .where(
                    self.occupying(),
                    AIRequest.user_id == row.user_id,
                    AIRequest.reconciled_at.is_(None),
                )
            )
            clear_payload = self.vault.open(payload.body, row.id + ":payload")
            if (
                active >= self.cfg.global_concurrency
                or own_active >= self.cfg.user_concurrency
            ):
                row.lease_owner, row.lease_until = None, None
                return None
            reservation = db.get(AIReservation, row.id)
            price = db.get(ProviderPrice, reservation.price_version)
            if price.version != self.price_version():
                return None
            if self.cfg.provider == "deepseek":
                if row.kind not in real_ai_policy(self.cfg, self.now()).kinds:
                    row.lease_owner, row.lease_until = None, None
                    return None
                # Consume one reviewed send in this send-boundary transaction,
                # before any network I/O. Never refunded.
                if not send_limits.consume(db, row, self.now()):
                    self.cancel_row(db, row)
                    row.error_code = send_limits.DISPATCH_EXHAUSTED
                    return None
            # A loose synthetic byte bound, NOT a real vision tokenizer.
            if price.synthetic and (
                len(
                    json.dumps(
                        build_request(row.kind, clear_payload), ensure_ascii=False
                    ).encode()
                )
                > price.input_cap
            ):
                self.cancel_row(db, row)
                row.state, row.error_code = "failed", "input_bound_exceeded"
                return None
            row.state, row.delivery = "dispatching", "uncertain"
            attempt = AIAttempt(
                id=str(uuid4()),
                request_id=row.id,
                attempt_no=1,
                fence=fence,
                state="dispatching",
                started_at=self.now(),
            )
            db.add(attempt)
            # Commit the send boundary before returning payload to the network layer.
            return row.kind, clear_payload

    def heartbeat(self, request_id, fence, worker_id):
        with Session(self.engine) as db, db.begin():
            self.control(db, authorized=True)
            row = self.owned(db, request_id, fence, worker_id, "dispatching")
            if not row:
                return False
            row.lease_until = self.now() + self.cfg.lease_seconds
            return True

    def finish(self, request_id, fence, worker_id, raw=None, failure=None):
        with Session(self.engine) as db, db.begin():
            control = self.control(db, authorized=True)
            row = self.owned(db, request_id, fence, worker_id, "dispatching")
            if not row:
                return False
            attempt = db.scalar(select(AIAttempt).where(AIAttempt.request_id == row.id))
            real = (
                db.get(AIReservation, row.id).price_version
                == CNY_POLICY["price_version_candidate"]
            )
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
                    self.account(db, row, "release", attempt=attempt)
                else:
                    row.state, row.delivery = "delivery_uncertain", "uncertain"
                    self.account(db, row, "unknown", attempt=attempt)
                if failure.code in {"auth", "balance"}:
                    control.dispatch_enabled, control.reason = (
                        False,
                        "provider_disabled",
                    )
                if failure.raw_response is not None:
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
                result, validation = response_result(raw)
                row.state, row.delivery = (
                    ("failed" if validation == "response_parse" else "succeeded"),
                    "sent",
                )
                row.error_code = "response_parse" if row.state == "failed" else None
                db.add(
                    AIResult(
                        request_id=row.id,
                        raw_response=self.vault.seal(raw, row.id + ":raw"),
                        result=self.vault.seal(result, row.id + ":result"),
                        validation_status=validation,
                        expires_at=self.now() + self.cfg.result_ttl_seconds,
                    )
                )
                self.account(
                    db,
                    row,
                    # Real requests settle from verified usage at the documented peak
                    # rate (>= off-peak); unverifiable usage stays unknown and held.
                    "settle",
                    raw.get("usage") if getattr(raw, "usage_verified", True) else None,
                    attempt,
                )
            attempt.state, attempt.error_code, attempt.finished_at = (
                row.state,
                row.error_code,
                self.now(),
            )
            row.lease_owner, row.lease_until = None, None
            row.expires_at = self.now() + self.cfg.result_ttl_seconds
            db.execute(delete(AIPayload).where(AIPayload.request_id == row.id))
            return True

    def access_operation(self, operation_id, user_id):
        with Session(self.engine) as db:
            row = db.scalar(
                select(AIRequest).where(
                    AIRequest.operation_id == operation_id, AIRequest.user_id == user_id
                )
            )
            if not row:
                raise Fault(404, "not_found")
            return self.view(db, row)

    def cancel_row(self, db, row, reason="cancel_after_dispatch"):
        if row.state not in {"accepted", "queued", "dispatching"}:
            return
        if row.state == "dispatching":
            row.state, row.delivery, row.error_code = (
                "delivery_uncertain",
                "uncertain",
                reason,
            )
            attempt = db.scalar(select(AIAttempt).where(AIAttempt.request_id == row.id))
            if attempt:
                attempt.state, attempt.finished_at, attempt.error_code = (
                    row.state,
                    self.now(),
                    row.error_code,
                )
            self.account(db, row, "unknown", attempt=attempt)
        else:
            row.state = "cancelled"
            self.account(db, row, "release")
        row.fence += 1
        row.lease_owner, row.lease_until = None, None
        row.expires_at = self.now() + self.cfg.result_ttl_seconds
        db.execute(delete(AIPayload).where(AIPayload.request_id == row.id))

    def access(self, request_id, user_id, action=None):
        with Session(self.engine) as db, db.begin():
            # GET uses no scheduling/claim/dispatch side effect and no provider.
            if action and db.get(AIControl, "global"):
                self.control(db)
            row = db.scalar(
                select(AIRequest)
                .where(AIRequest.id == request_id, AIRequest.user_id == user_id)
                .with_for_update()
            )
            if not row:
                raise Fault(404, "not_found")
            if row.expires_at and row.expires_at <= self.now():
                raise Fault(410, "result_expired")
            if action == "cancel":
                if row.state in PENDING_STATES:
                    self.control(db, authorized=True)
                self.cancel_row(db, row)
            if action == "ack":
                if row.state != "succeeded":
                    raise Fault(409, "invalid_state")
                row.acked = True
            db.flush()
            return self.view(db, row)

    def recover_and_clean(self):
        with Session(self.engine) as db, db.begin():
            self.control(db, authorized=True)
            rows = list(
                db.scalars(
                    select(AIRequest)
                    .where(AIRequest.state.in_(["queued", "dispatching"]))
                    .with_for_update(skip_locked=True)
                )
            )
            for row in rows:
                payload = db.get(AIPayload, row.id)
                if (
                    row.state == "dispatching"
                    and row.lease_until
                    and row.lease_until <= self.now()
                ):
                    self.cancel_row(db, row, reason="lease_expired_uncertain")
                elif row.state == "queued":
                    if not payload or payload.expires_at <= self.now():
                        self.cancel_row(db, row)
                    elif row.lease_until and row.lease_until <= self.now():
                        row.fence += 1
                        row.lease_owner, row.lease_until = None, None
            db.execute(delete(AIResult).where(AIResult.expires_at <= self.now()))
            db.execute(delete(AIPayload).where(AIPayload.expires_at <= self.now()))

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
            for row in rows:
                row.state = "dispatching"  # reuse the dead-dispatch transition
                self.cancel_row(db, row, reason="restored_uncertain")
            control.dispatch_epoch, control.dispatch_db_identity = epoch, identity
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
        if db.get(AIControl, "global"):
            self.control(db)
        rows = list(
            db.scalars(
                select(AIRequest).where(AIRequest.user_id == user_id).with_for_update()
            )
        )
        for row in rows:
            if row.state in PENDING_STATES:
                self.control(db, authorized=True)
            self.cancel_row(db, row)
            row.result = None
            db.execute(delete(AIResult).where(AIResult.request_id == row.id))
            db.execute(delete(AIPayload).where(AIPayload.request_id == row.id))
