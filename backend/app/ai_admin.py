"""Explicit local administrator operations; not exposed as HTTP routes."""

from decimal import Decimal
from uuid import NAMESPACE_URL, uuid5
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.db import AIControl, ProviderPrice, BudgetAccount, User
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


def configure_cny_vision(engine, user_id):
    """Seed isolated CNY accounts without modifying any existing balance."""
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
        for scope, scope_id in (
            ("global", "cny"),
            ("user", str(uuid5(NAMESPACE_URL, "qingshi:cny:" + user_id))),
        ):
            budget_id = "cny:global" if scope == "global" else "cny:user:" + user_id
            if not db.get(BudgetAccount, budget_id):
                db.add(
                    BudgetAccount(
                        id=budget_id,
                        scope=scope,
                        scope_id=scope_id,
                        currency="CNY",
                        limit_amount=RESERVE_NANOYUAN,
                        reserved_amount=0,
                        spent_amount=0,
                    )
                )
