"""Period-scoped CNY budgets for continuous real AI.

Real requests reserve against two period accounts:
- ``cny:global:<YYYY-MM>``: site-wide monthly ceiling, created only by a reviewed
  ``global`` grant (no grant => ``budget_unconfigured``).
- ``cny:user:<user>:<YYYY-MM-DD>``: per-user daily allowance, created lazily from
  the newest reviewed ``user_daily_default`` grant plus any per-user top-ups.

Grants are append-only audit rows and can only raise limits. Historical
accounts (e.g. ``cny:global`` holding an ``unknown`` reservation) are never read,
reset or released here; they stay in the ledger for reconciliation.
"""

import hashlib
import json
import re
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from uuid import NAMESPACE_URL, UUID, uuid5

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.auth import Fault
from app.db import AIBudgetGrant, AIControl, AIReservation, BudgetAccount, User
from app.real_vision_gate import RESERVE_NANOYUAN

# Budget periods follow the operator's calendar (China Standard Time, UTC+8).
BUDGET_TZ = timezone(timedelta(hours=8))
MAX_GRANT_NANOS = 10_000 * 10**9  # ¥10,000 per single reviewed grant
GRANT_REASONS = {
    "monthly_allocation",
    "daily_default",
    "user_topup",
    "new_allocation_after_unknown",
}


def periods(now):
    moment = datetime.fromtimestamp(now, BUDGET_TZ)
    return moment.strftime("%Y-%m"), moment.strftime("%Y-%m-%d")


def global_id(month):
    return "cny:global:" + month


def user_id_for(user_id, day):
    return "cny:user:" + user_id + ":" + day


def _default_allowance(db, day):
    row = db.scalar(
        select(AIBudgetGrant)
        .where(
            AIBudgetGrant.scope == "user_daily_default",
            AIBudgetGrant.period <= day,
        )
        .order_by(
            AIBudgetGrant.period.desc(),
            AIBudgetGrant.created_at.desc(),
            AIBudgetGrant.amount.desc(),
            AIBudgetGrant.id.desc(),
        )
        .limit(1)
    )
    return row.amount if row else None


def _user_topups(db, user_id, day):
    return db.scalar(
        select(func.coalesce(func.sum(AIBudgetGrant.amount), 0)).where(
            AIBudgetGrant.scope == "user",
            AIBudgetGrant.user_id == user_id,
            AIBudgetGrant.period == day,
        )
    )


def _user_target(db, user_id, day):
    default = _default_allowance(db, day)
    topups = Decimal(_user_topups(db, user_id, day))
    if default is None and not topups:
        return None
    return Decimal(default or 0) + topups


def preview_user_account(db, user_id, day):
    """Build the currently authorized account without adding it to the session."""
    target = _user_target(db, user_id, day)
    if target is None:
        raise Fault(503, "budget_unconfigured")
    return BudgetAccount(
        id=user_id_for(user_id, day),
        scope="user",
        scope_id=str(uuid5(NAMESPACE_URL, "qingshi:cny:" + user_id + ":" + day)),
        currency="CNY",
        limit_amount=target,
        reserved_amount=0,
        spent_amount=0,
    )


def ensure_user_account(db, user_id, day):
    """Caller holds the user row lock. Returns the account id or raises 503."""
    budget_id = user_id_for(user_id, day)
    if db.get(BudgetAccount, budget_id):
        return budget_id
    db.add(preview_user_account(db, user_id, day))
    db.flush()
    return budget_id


def _period_ok(scope, period):
    pattern = r"\d{4}-\d{2}" if scope == "global" else r"\d{4}-\d{2}-\d{2}"
    if not re.fullmatch(pattern, period):
        return False
    try:
        datetime.strptime(period, "%Y-%m" if scope == "global" else "%Y-%m-%d")
    except ValueError:
        return False
    return True


def grant_budget(
    engine,
    *,
    operation_id,
    scope,
    period,
    amount_nanos,
    reviewer,
    reason,
    review_ref,
    now,
    user_id=None,
):
    """Append one reviewed grant and raise the matching limits. Idempotent."""
    operation_id = str(UUID(operation_id))
    if scope not in {"global", "user_daily_default", "user"}:
        raise ValueError("unknown grant scope")
    if not _period_ok(scope, period):
        raise ValueError("period must be YYYY-MM (global) or YYYY-MM-DD")
    if type(amount_nanos) is not int or not 0 < amount_nanos <= MAX_GRANT_NANOS:
        raise ValueError("positive integer nanoyuan amount required")
    if scope != "user" and amount_nanos < RESERVE_NANOYUAN:
        raise ValueError("allocation must cover at least one request reserve")
    if (scope == "user") != (user_id is not None):
        raise ValueError("user_id is required only for user top-ups")
    if user_id is not None:
        user_id = str(UUID(user_id))
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", reviewer) or not re.fullmatch(
        r"[A-Za-z0-9:_-]{1,80}", review_ref
    ):
        raise ValueError("opaque reviewer and review reference required")
    if reason not in GRANT_REASONS:
        raise ValueError("explicit grant reason required")
    data = dict(
        scope=scope,
        period=period,
        user_id=user_id,
        amount=amount_nanos,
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
            db.execute(text("SELECT pg_advisory_xact_lock(229010601)"))
        # Enqueue uses this same lock before lazily creating a daily account.
        db.scalar(select(AIControl).where(AIControl.id == "global").with_for_update())
        existing = db.get(AIBudgetGrant, operation_id)
        if existing:
            if existing.payload_hash != digest:
                raise Fault(409, "grant_conflict")
            return operation_id
        db.add(
            AIBudgetGrant(
                id=operation_id,
                scope=scope,
                period=period,
                user_id=user_id,
                currency="CNY",
                amount=Decimal(amount_nanos),
                reviewer=reviewer,
                reason=reason,
                review_ref=review_ref,
                payload_hash=digest,
                created_at=now,
            )
        )
        db.flush()
        if scope == "global":
            budget = db.get(BudgetAccount, global_id(period), with_for_update=True)
            if budget:
                budget.limit_amount += amount_nanos
            else:
                db.add(
                    BudgetAccount(
                        id=global_id(period),
                        scope="global",
                        scope_id="cny:" + period,
                        currency="CNY",
                        limit_amount=Decimal(amount_nanos),
                        reserved_amount=0,
                        spent_amount=0,
                    )
                )
        elif scope == "user":
            budget = db.get(
                BudgetAccount, user_id_for(user_id, period), with_for_update=True
            )
            if budget:
                budget.limit_amount += amount_nanos
            # Otherwise the account is created lazily with this top-up included.
        else:
            # Never lower an existing day's limit; raise today's/future accounts.
            accounts = db.scalars(
                select(BudgetAccount)
                .where(
                    BudgetAccount.currency == "CNY",
                    BudgetAccount.scope == "user",
                    BudgetAccount.id.like("cny:user:%:____-__-__"),
                    func.substr(BudgetAccount.id, func.length(BudgetAccount.id) - 9)
                    >= period,
                )
                .order_by(BudgetAccount.id)
                .with_for_update()
            ).all()
            for budget in accounts:
                day = budget.id.rsplit(":", 1)[1]
                owner = budget.id[len("cny:user:") : -len(":" + day)]
                target = _user_target(db, owner, day)
                if target is not None and target > budget.limit_amount:
                    budget.limit_amount = target
        return operation_id


def status(engine, now):
    """Operator summary without user identifiers or secret values."""
    month, day = periods(now)
    with Session(engine) as db:
        g = db.get(BudgetAccount, global_id(month))
        users = db.scalars(
            select(BudgetAccount).where(BudgetAccount.id.like("cny:user:%:" + day))
        ).all()
        legacy = db.scalars(
            select(BudgetAccount).where(
                BudgetAccount.currency == "CNY",
                BudgetAccount.id.not_like("cny:global:%"),
                BudgetAccount.id.not_like("cny:user:%:____-__-__"),
            )
        ).all()
        control = db.get(AIControl, "global")
        return {
            "dispatch_enabled": bool(control and control.dispatch_enabled),
            "reason": control.reason if control else None,
            "price_version": control.price_version if control else None,
            "unknown_reservations": db.scalar(
                select(func.count())
                .select_from(AIReservation)
                .where(AIReservation.state == "unknown")
            ),
            "month": month,
            "day": day,
            "global": None
            if not g
            else {
                "limit": int(g.limit_amount),
                "reserved": int(g.reserved_amount),
                "spent": int(g.spent_amount),
            },
            "user_daily_default": None
            if (d := _default_allowance(db, day)) is None
            else int(d),
            "active_users_today": len(users),
            "legacy_cny_accounts": [
                {
                    "scope": b.scope,
                    "limit": int(b.limit_amount),
                    "reserved": int(b.reserved_amount),
                    "spent": int(b.spent_amount),
                }
                for b in legacy
            ],
        }
