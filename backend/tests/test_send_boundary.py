from decimal import Decimal
import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from app.ai_admin import stop_dispatch
from app.auth import Fault
from app.db import AIAttempt, AIRequest, AIReservation, BudgetAccount, CostLedger
from app.gateway_provider import FakeProvider
from app.worker import Worker
from test_queue import env, reservation, status, submit  # noqa: F401
from test_auth import authenv  # noqa: F401


def assert_released_once(env, request_id, old_fence):  # noqa: F811
    assert reservation(env, request_id)[0] == "released"
    view = status(env, request_id).json()
    assert (view["state"], view["delivery"], view["error_code"]) == (
        "cancelled",
        "not_sent",
        "aborted_before_send",
    )
    with Session(env.engine) as db:
        assert db.get(AIRequest, request_id).fence == old_fence + 1
        assert all(
            budget.reserved_amount == 0 and budget.spent_amount == 0
            for budget in db.scalars(select(BudgetAccount))
        )
        releases = db.scalars(
            select(CostLedger).where(
                CostLedger.request_id == request_id, CostLedger.event == "release"
            )
        ).all()
        assert len(releases) == 2
        assert (
            db.scalar(
                select(func.count())
                .select_from(CostLedger)
                .where(
                    CostLedger.request_id == request_id, CostLedger.event == "unknown"
                )
            )
            == 0
        )
    assert not env.queue.abort_unsent(request_id, old_fence, "old")
    env.now[0] += env.queue.cfg.lease_seconds + 1
    env.queue.recover_and_clean()
    assert reservation(env, request_id)[0] == "released"


def test_stop_after_boundary_releases_without_unknown_or_provider(env):  # noqa: F811
    request_id = submit(env)
    provider = FakeProvider()

    def stop(point):
        if point == "dispatch_marked":
            stop_dispatch(env.engine)

    with pytest.raises(Fault, match="dispatch_disabled"):
        Worker(env.queue, provider, "old").run_one(stop)
    assert provider.calls == 0
    with Session(env.engine) as db:
        attempt = db.scalar(select(AIAttempt).where(AIAttempt.request_id == request_id))
        old_fence = attempt.fence
        assert (attempt.state, attempt.error_code) == (
            "cancelled",
            "aborted_before_send",
        )
        assert attempt.finished_at == env.now[0]
        assert all(
            row.attempt_id == attempt.id
            for row in db.scalars(
                select(CostLedger).where(
                    CostLedger.event == "release", CostLedger.request_id == request_id
                )
            )
        )
    assert_released_once(env, request_id, old_fence)


def test_price_change_after_boundary_releases_without_provider(env, monkeypatch):  # noqa: F811
    request_id = submit(env)
    provider = FakeProvider()

    def change_price(point):
        if point == "dispatch_marked":
            monkeypatch.setattr(env.queue, "price_version", lambda: "changed-price")

    assert Worker(env.queue, provider, "old").run_one(change_price)
    assert provider.calls == 0
    with Session(env.engine) as db:
        old_fence = db.get(AIRequest, request_id).fence - 1
    assert_released_once(env, request_id, old_fence)


def test_price_change_before_boundary_releases_without_attempt(env, monkeypatch):  # noqa: F811
    request_id = submit(env)
    request_id, fence = env.queue.claim("old")
    monkeypatch.setattr(env.queue, "price_version", lambda: "changed-price")
    assert env.queue.dispatch(request_id, fence, "old") is None
    assert_released_once(env, request_id, fence)
    with Session(env.engine) as db:
        assert db.scalar(select(func.count()).select_from(AIAttempt)) == 0


def test_provider_call_never_uses_unsent_release(env):  # noqa: F811
    request_id = submit(env)
    provider = FakeProvider("timeout")
    assert Worker(env.queue, provider, "old").run_one()
    assert provider.calls == 1
    with Session(env.engine) as db:
        row = db.get(AIRequest, request_id)
        assert row.state == "delivery_uncertain"
        assert db.get(AIReservation, request_id).state == "unknown"
        budget = db.get(BudgetAccount, "user:" + env.user)
        assert budget.reserved_amount > Decimal(0)
