"""Container-admin append-only reconciliation. Never schedules a request."""

import hashlib
import json
import re
import stat
from pathlib import Path
from decimal import Decimal
from uuid import UUID, uuid4
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.auth import Fault
from app.db import (
    AIRequest,
    AIReservation,
    AIReconciliation,
    CostAdjustment,
    ProviderPrice,
    BudgetAccount,
)


def verify_evidence_artifact(path, expected_digest):
    """Check custody/integrity, not authenticity of a supplier's statement."""
    p = Path(path)
    try:
        if (
            p.is_symlink()
            or stat.S_IMODE(p.stat().st_mode) & 0o077
            or not 0 < p.stat().st_size <= 10 * 1024 * 1024
        ):
            raise ValueError()
        content = p.read_bytes()
        if hashlib.sha256(content).hexdigest() != expected_digest:
            raise ValueError()
        return content
    except (OSError, ValueError):
        raise ValueError("private matching evidence artifact is required") from None


def reconcile(
    queue,
    *,
    request_id,
    operation_id,
    actual,
    operator,
    reason,
    evidence_kind,
    evidence_ref,
    evidence_digest,
    billing_statement=None,
):
    request_id = str(UUID(request_id))
    operation_id = str(UUID(operation_id))
    if type(actual) is not int or not 0 <= actual <= 10**18:
        raise ValueError("integer amount in the original price unit required")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", operator) or not re.fullmatch(
        r"[A-Za-z0-9:_-]{1,80}", evidence_ref
    ):
        raise ValueError("opaque admin/evidence identifiers required")
    if (
        not re.fullmatch(r"[a-f0-9]{64}", evidence_digest)
        or evidence_digest == "0" * 64
    ):
        raise ValueError("evidence SHA256 required")
    if reason not in {
        "billing_confirmed",
        "usage_confirmed",
        "verified_no_charge",
        "correct_prior_amount",
    } or evidence_kind not in {
        "provider_billing",
        "provider_usage",
        "provider_no_charge",
        "synthetic_fixture",
        "synthetic_no_charge",
    }:
        raise ValueError("explicit reconciliation evidence required")
    if actual == 0 and (
        reason != "verified_no_charge"
        or evidence_kind not in {"provider_no_charge", "synthetic_no_charge"}
    ):
        raise ValueError("zero is forbidden without explicit no-charge evidence")
    data = dict(
        request_id=request_id,
        actual=actual,
        operator=operator,
        reason=reason,
        evidence_kind=evidence_kind,
        evidence_ref=evidence_ref,
        evidence_digest=evidence_digest,
    )
    digest = hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()
    with Session(queue.engine) as db, db.begin():
        control = queue.control(db)
        existing = db.get(AIReconciliation, operation_id)
        if existing:
            if existing.payload_hash != digest:
                raise Fault(409, "reconciliation_conflict")
            return existing.id
        row = db.scalar(
            select(AIRequest).where(AIRequest.id == request_id).with_for_update()
        )
        reservation = db.get(AIReservation, request_id)
        if (
            not row
            or not reservation
            or row.state in {"accepted", "queued", "dispatching"}
            or reservation.state not in {"unknown", "settled"}
        ):
            raise Fault(409, "reconciliation_not_ready")
        price = db.get(ProviderPrice, reservation.price_version)
        if evidence_kind.startswith("synthetic") and not price.synthetic:
            raise ValueError("synthetic evidence cannot resolve real costs")
        if price.currency == "CNY" and not price.synthetic:
            exact_kind = (
                evidence_kind == "provider_billing"
                and reason in {"billing_confirmed", "correct_prior_amount"}
                and actual > 0
            ) or (
                evidence_kind == "provider_no_charge"
                and reason == "verified_no_charge"
                and actual == 0
            )
            if (
                not exact_kind
                or billing_statement
                != {
                    "request_id": request_id,
                    "provider": price.provider,
                    "currency": "CNY",
                    "actual_nanoyuan": actual,
                    "supplier_record_ref": evidence_ref,
                }
                or type(billing_statement["actual_nanoyuan"]) is not int
            ):
                raise ValueError("matching exact supplier billing evidence required")
        previous = reservation.actual if reservation.actual is not None else Decimal(0)
        reserved_delta = (
            -reservation.amount if reservation.state == "unknown" else Decimal(0)
        )
        spent_delta = Decimal(actual) - previous
        record = AIReconciliation(
            id=operation_id,
            request_id=request_id,
            actual=Decimal(actual),
            operator=operator,
            reason=reason,
            evidence_kind=evidence_kind,
            evidence_ref=evidence_ref,
            evidence_digest=evidence_digest,
            payload_hash=digest,
            created_at=queue.now(),
        )
        db.add(record)
        db.flush()
        for bid in sorted([reservation.global_budget_id, reservation.user_budget_id]):
            budget = db.scalar(
                select(BudgetAccount).where(BudgetAccount.id == bid).with_for_update()
            )
            if (
                budget.reserved_amount + reserved_delta < 0
                or budget.spent_amount + spent_delta < 0
            ):
                raise Fault(409, "ledger_balance_drift")
            budget.reserved_amount += reserved_delta
            budget.spent_amount += spent_delta
            db.add(
                CostAdjustment(
                    id=str(uuid4()),
                    reconciliation_id=record.id,
                    request_id=request_id,
                    budget_id=bid,
                    reserved_delta=reserved_delta,
                    spent_delta=spent_delta,
                    price_version=reservation.price_version,
                    created_at=queue.now(),
                )
            )
            if (
                budget.spent_amount + budget.reserved_amount > budget.limit_amount
                or actual > reservation.amount
            ):
                control.dispatch_enabled, control.reason = False, "adjustment_overrun"
        reservation.actual, reservation.state = Decimal(actual), "settled"
        row.reconciled_at = queue.now()
        row.fence += 1
        row.lease_owner, row.lease_until = None, None
        # Preserve uncertain delivery/result history. Settlement is NOT a successful AI result.
        return record.id
