"""Independent real-send count limit, checked in addition to the CNY budget.

CNY reservations are released down to the settled cost, so a money budget alone
cannot cap how many paid upstream requests run. This module caps the number of
real sends per request kind:

- Reviewed grants (``ai_send_grants``) are append-only audit rows (reviewer,
  reason, review reference, idempotent operation id). They only add sends.
- ``ai_send_limits`` holds one monotonic counter per (kind, user or ``any``).
  ``used`` is incremented by an atomic conditional UPDATE
  (``used < granted``) inside the same transaction that commits the send
  boundary (attempt row + ``dispatching``), i.e. strictly BEFORE any network
  I/O. A DB CHECK keeps ``used <= granted`` and a trigger rejects any decrease
  or deletion, so a consumed send is never refunded, whatever the outcome.
- ``ai_send_consumptions`` records exactly one row per sent request
  (primary key ``request_id``): a request can never consume twice.

A user-scoped counter is used first, then the shared ``any`` counter. With no
counter left the request is not sent (503 at creation; cancelled with its CNY
reservation released if it is reached at dispatch time).
"""

import hashlib
import json
import re
from uuid import UUID

from sqlalchemy import case, func, select, text, true, update
from sqlalchemy.orm import Session

from app.auth import Fault
from app.db import (
    AIRequest,
    AIReservation,
    AISendConsumption,
    AISendGrant,
    AISendLimit,
    ProviderPrice,
    User,
)

KINDS = ("recognition", "recipe")
MAX_GRANT_SENDS = 100
GRANT_REASONS = {"probe", "acceptance_test", "continuous_allocation", "user_topup"}
# Creation-time rejection reuses a 503 code the Android client already maps to
# "service temporarily unavailable" (not submitted, not charged, no resend).
EXHAUSTED_CODE = "real_vision_slot_unavailable"
DISPATCH_EXHAUSTED = "real_send_limit_exhausted"


def limit_id(kind, user_id=None):
    return "sends:" + kind + ":" + (user_id or "any")


def grant_sends(
    engine,
    *,
    operation_id,
    kind,
    sends,
    reviewer,
    reason,
    review_ref,
    now,
    user_id=None,
):
    """Append one reviewed send grant and raise its counter. Idempotent."""
    operation_id = str(UUID(operation_id))
    if kind not in KINDS:
        raise ValueError("unknown request kind")
    if type(sends) is not int or not 0 < sends <= MAX_GRANT_SENDS:
        raise ValueError("sends must be an integer between 1 and 100")
    if user_id is not None:
        user_id = str(UUID(user_id))
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", reviewer or "") or not re.fullmatch(
        r"[A-Za-z0-9:_-]{1,80}", review_ref or ""
    ):
        raise ValueError("opaque reviewer and review reference required")
    if reason not in GRANT_REASONS:
        raise ValueError("explicit grant reason required")
    lid = limit_id(kind, user_id)
    data = dict(
        kind=kind,
        user_id=user_id,
        sends=sends,
        reviewer=reviewer,
        reason=reason,
        review_ref=review_ref,
    )
    digest = hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()
    with Session(engine) as db, db.begin():
        if user_id is not None:
            user = db.scalar(
                select(User).where(User.id == user_id).with_for_update(key_share=True)
            )
            if not user or user.status != "active":
                raise ValueError("active user required")
        if db.bind.dialect.name == "postgresql":
            db.execute(text("SELECT pg_advisory_xact_lock(229010602)"))
        existing = db.get(AISendGrant, operation_id)
        if existing:
            if existing.payload_hash != digest:
                raise Fault(409, "grant_conflict")
            return operation_id
        db.add(
            AISendGrant(
                id=operation_id,
                limit_id=lid,
                kind=kind,
                user_id=user_id,
                sends=sends,
                reviewer=reviewer,
                reason=reason,
                review_ref=review_ref,
                payload_hash=digest,
                created_at=now,
            )
        )
        db.flush()
        counter = db.get(AISendLimit, lid, with_for_update=True)
        if counter:
            counter.granted += sends
        else:
            db.add(
                AISendLimit(id=lid, kind=kind, user_id=user_id, granted=sends, used=0)
            )
        return operation_id


def _applicable(user_id, kind):
    return [limit_id(kind, user_id), limit_id(kind)]


def available(db, kind, user_id):
    """Advisory creation-time check (no lock). Dispatch is the hard gate.

    Pending real requests of the same kind are subtracted conservatively, so a
    request is not accepted only to be cancelled at dispatch for lack of a send.
    """
    pending = (
        select(AIRequest.user_id, func.count().label("request_count"))
        .where(
            AIRequest.kind == kind,
            AIRequest.user_id.is_not(None),
            AIRequest.state.in_(("accepted", "queued")),
            ~select(AISendConsumption.request_id)
            .where(AISendConsumption.request_id == AIRequest.id)
            .exists(),
            _real_requests().where(AIReservation.request_id == AIRequest.id).exists(),
        )
        .group_by(AIRequest.user_id)
        .subquery()
    )
    remaining = AISendLimit.granted - AISendLimit.used
    current_user = AISendLimit.user_id == user_id
    shared_pool = AISendLimit.user_id.is_(None)
    counters = (
        select(
            func.coalesce(func.max(case((current_user, remaining))), 0).label("own"),
            func.coalesce(func.max(case((shared_pool, remaining))), 0).label("shared"),
        )
        .where(AISendLimit.kind == kind, current_user | shared_pool)
        .subquery()
    )

    # Only a pending user's own counter can offset that user's demand.
    overflow = pending.c.request_count - func.coalesce(remaining, 0)
    demand = (
        select(
            func.coalesce(
                func.max(case((pending.c.user_id == user_id, pending.c.request_count))),
                0,
            ).label("own"),
            func.coalesce(func.sum(case((overflow > 0, overflow), else_=0)), 0).label(
                "shared"
            ),
        )
        .select_from(
            pending.outerjoin(
                AISendLimit,
                (AISendLimit.kind == kind) & (AISendLimit.user_id == pending.c.user_id),
            )
        )
        .subquery()
    )
    own = counters.c.own - demand.c.own
    shared = counters.c.shared - demand.c.shared
    return int(
        db.scalar(
            select(
                case((own > 0, own), else_=0) + case((shared > 0, shared), else_=0)
            ).select_from(counters.join(demand, true()))
        )
    )


def _real_requests():
    return (
        select(AIReservation.request_id)
        .join(ProviderPrice, ProviderPrice.version == AIReservation.price_version)
        .where(ProviderPrice.synthetic.is_(False))
    )


def require_available(db, kind, user_id):
    if available(db, kind, user_id) <= 0:
        raise Fault(503, EXHAUSTED_CODE)


def consume(db, row, now):
    """Atomically take one send for ``row`` in the caller's send-boundary txn.

    Returns the counter id, or None when no send is left. The conditional UPDATE
    is evaluated under the row lock, so N concurrent callers with one remaining
    send produce exactly one success. Never refunded.
    """
    if db.get(AISendConsumption, row.id):
        return None  # a request never consumes (or sends) twice
    for lid in _applicable(row.user_id, row.kind):
        taken = db.execute(
            update(AISendLimit)
            .where(AISendLimit.id == lid, AISendLimit.used < AISendLimit.granted)
            .values(used=AISendLimit.used + 1)
            .execution_options(synchronize_session=False)
        ).rowcount
        if taken == 1:
            db.add(
                AISendConsumption(
                    request_id=row.id, limit_id=lid, kind=row.kind, created_at=now
                )
            )
            db.flush()
            return lid
    return None


def status(engine):
    """Operator summary; user-scoped counters are reported without user ids."""
    with Session(engine) as db:
        rows = db.scalars(select(AISendLimit).order_by(AISendLimit.id)).all()
        return [
            {
                "kind": r.kind,
                "scope": "user" if r.user_id else "any",
                "granted": r.granted,
                "used": r.used,
            }
            for r in rows
        ]
