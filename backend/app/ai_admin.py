"""Explicit local administrator operations; not exposed as HTTP routes."""

from decimal import Decimal
from uuid import NAMESPACE_URL, uuid5
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.auth import Fault
from app.db import (
    AIControl,
    AIRequest,
    AIReservation,
    ProviderPrice,
    BudgetAccount,
    User,
)
from app.price_policy import CNY_POLICY, add_candidate
from app.real_vision_gate import RESERVE_NANOYUAN


def synthetic_user_budget(user_id, limit=100_000_000):
    return BudgetAccount(
        id="user:" + user_id,
        scope="user",
        scope_id=user_id,
        currency="XTS",
        limit_amount=Decimal(limit),
        reserved_amount=0,
        spent_amount=0,
    )


def configure_synthetic(
    engine, user_id=None, global_limit=1_000_000_000, user_limit=100_000_000
):
    """One-time synthetic allowances; never reset/overwrite existing balances."""
    with Session(engine) as db, db.begin():
        control = db.scalar(
            select(AIControl).where(AIControl.id == "global").with_for_update()
        )
        if not control:
            control = AIControl(
                id="global",
                dispatch_enabled=False,
                reason="synthetic_test",
                price_version="synthetic-v1",
            )
            db.add(control)
        if not db.get(ProviderPrice, "synthetic-v1"):
            db.add(
                ProviderPrice(
                    version="synthetic-v1",
                    provider="mock",
                    model="mock-offline-v1",
                    currency="XTS",
                    synthetic=True,
                    input_hit=Decimal(1),
                    input_miss=Decimal(1),
                    output=Decimal(2),
                    input_cap=8_000_000,
                )
            )
        if not db.get(BudgetAccount, "global"):
            db.add(
                BudgetAccount(
                    id="global",
                    scope="global",
                    scope_id="global",
                    currency="XTS",
                    limit_amount=Decimal(global_limit),
                    reserved_amount=0,
                    spent_amount=0,
                )
            )
        if user_id and not db.get(BudgetAccount, "user:" + user_id):
            if not db.get(User, user_id):
                raise ValueError("Unknown synthetic user")
            db.add(synthetic_user_budget(user_id, user_limit))


def stop_dispatch(engine):
    with Session(engine) as db, db.begin():
        control = db.scalar(
            select(AIControl).where(AIControl.id == "global").with_for_update()
        )
        if control:
            control.dispatch_enabled, control.reason = False, "administrator_stop"


def select_mock(queue):
    """Switch tariff under the dispatch lock, preserving all existing ledgers."""
    with Session(queue.engine) as db, db.begin():
        control = queue.control(db, authorized=True)
        if control.dispatch_enabled:
            raise Fault(409, "stop_dispatch_first")
        price_version = queue.price_version()
        if not db.get(ProviderPrice, price_version):
            raise Fault(503, "price_unconfigured")
        pending_paid = db.scalar(
            select(AIRequest.id)
            .join(AIReservation, AIReservation.request_id == AIRequest.id)
            .where(
                AIRequest.state.in_(("accepted", "queued", "dispatching")),
                AIReservation.price_version == CNY_POLICY["price_version_candidate"],
            )
            .limit(1)
        )
        if pending_paid:
            raise Fault(409, "paid_dispatch_pending")
        control.price_version = price_version
        control.reason = "mock_review_required"


def configure_cny_vision(
    engine, user_id, *, funded_global_nanos=None, funded_user_nanos=None
):
    """Seed CNY accounts or raise a reviewed funding ceiling without resetting balances."""
    for amount in (funded_global_nanos, funded_user_nanos):
        if amount is not None and not (
            type(amount) is int and RESERVE_NANOYUAN <= amount <= 10**18
        ):
            raise ValueError("explicit cumulative CNY funding in nanoyuan required")
    with Session(engine) as db, db.begin():
        user = db.get(User, user_id)
        if not user or user.status != "active":
            raise ValueError("active test account is required")
        control = db.scalar(
            select(AIControl).where(AIControl.id == "global").with_for_update()
        )
        if not control:
            control = AIControl(id="global")
            db.add(control)
        add_candidate(db, currency="CNY")
        control.price_version = CNY_POLICY["price_version_candidate"]
        control.dispatch_enabled, control.reason = False, "cny_review_required"
        for scope, scope_id, funded_total_nanos in (
            ("global", "cny", funded_global_nanos),
            (
                "user",
                str(uuid5(NAMESPACE_URL, "qingshi:cny:" + user_id)),
                funded_user_nanos,
            ),
        ):
            budget_id = "cny:global" if scope == "global" else "cny:user:" + user_id
            budget = db.get(BudgetAccount, budget_id, with_for_update=True)
            if not budget:
                db.add(
                    BudgetAccount(
                        id=budget_id,
                        scope=scope,
                        scope_id=scope_id,
                        currency="CNY",
                        limit_amount=funded_total_nanos or RESERVE_NANOYUAN,
                        reserved_amount=0,
                        spent_amount=0,
                    )
                )
            elif funded_total_nanos is not None:
                if funded_total_nanos < budget.limit_amount:
                    raise ValueError("funding ceiling cannot decrease")
                budget.limit_amount = funded_total_nanos


def configure_cny_continuous(engine):
    """Select the CNY tariff for continuous real AI; dispatch stays stopped.

    Budgets come only from reviewed grants (app.budget_policy). Existing CNY
    accounts and their unknown reservations are left untouched.
    """
    with Session(engine) as db, db.begin():
        control = db.scalar(
            select(AIControl).where(AIControl.id == "global").with_for_update()
        )
        if not control:
            control = AIControl(id="global")
            db.add(control)
        add_candidate(db, currency="CNY")
        control.price_version = CNY_POLICY["price_version_candidate"]
        control.dispatch_enabled, control.reason = False, "cny_review_required"
