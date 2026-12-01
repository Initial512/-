import json
import time
from uuid import uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai_admin import (
    configure_cny_continuous,
    configure_cny_vision,
    select_mock,
    stop_dispatch,
)
from app.auth import Fault
from app.db import AIControl, BudgetAccount, CostAdjustment, CostLedger, ProviderPrice
from app.deepseek_provider import FakeHTTPTransport, ProviderDisabled, encode_body
from app.deepseek_transport import LiveHTTPSTransport
from app.price_policy import CNY_POLICY, POLICY, add_candidate, cny_usage_amount
from app.real_vision_provider import RealVisionProvider
from app.reconciliation import reconcile
from app.worker import Worker
from ops.m3b1.cny_vision import RESERVE_NANOYUAN, run_vision_once
from ops.m3b1.probe import HERE, ProbeStopped, digest
from test_m3b1_probe import USAGE, authenv, env, events, response, state  # noqa: F401
from test_auth import headers
from test_m3b01 import FakeConnection, FakeResponse, key_file, recognition
from test_provider_safety import completion, enable_vault
from test_queue import reservation, status


def cny_balance():
    return {
        "is_available": True,
        "balance_infos": [
            {
                "currency": "CNY",
                "total_balance": "4.69",
                "granted_balance": "0.00",
                "topped_up_balance": "4.69",
            }
        ],
    }


def test_candidate_price_cny_and_usd_are_separate(env):  # noqa: F811
    with Session(env.engine) as db, db.begin():
        add_candidate(db)
        add_candidate(db, currency="CNY")
    with Session(env.engine) as db:
        cny = db.get(ProviderPrice, CNY_POLICY["price_version_candidate"])
        usd = db.get(ProviderPrice, POLICY["price_version_candidate"])
        assert (cny.currency, cny.unit, cny.output) == ("CNY", "CNY_nanoyuan", 8000)
        assert (usd.currency, usd.unit, usd.output) == ("USD", "USD_nanodollar", 1200)
        assert cny.source["dispatch_approved"] is False and cny.input_cap is None
    assert cny_usage_amount(USAGE, "peak") == 280_000
    assert cny_usage_amount(USAGE, "off_peak") == 140_000


def test_cny_only_executes_approved_visual_slot(state):  # noqa: F811
    transport = FakeHTTPTransport(response("recognition"))
    parameters = dict(
        dispatch_allowed=lambda: True,
        get_balance=cny_balance,
        transport=transport,
        expires_at=time.time() + 120,
    )
    run_vision_once(state, **parameters)
    with pytest.raises(ProbeStopped, match="already_started"):
        run_vision_once(state, **parameters)
    [(_, body, _, _)] = transport.calls
    manifest = json.loads((HERE / "manifest.json").read_bytes())
    assert (
        digest(encode_body(body)) == manifest["requests"]["recognition"]["wire_sha256"]
    )
    reserved, result, balance = events(state)
    assert reserved["amount_nanos"] == RESERVE_NANOYUAN
    assert result["estimated_nanos"] == {"peak": 280_000, "off_peak": 140_000}
    assert balance["delta_nanos"] == 0  # Balance precision cannot resolve this charge.


def test_readonly_balance_route_cannot_infer(tmp_path):
    conn = FakeConnection(FakeResponse(200, [b"{}"]))
    transport = LiveHTTPSTransport(key_file(tmp_path), conn, balance_only=True)
    assert transport.get_balance().body == b"{}"
    with pytest.raises(ProviderDisabled):
        transport.post("", {}, {}, 60)


@pytest.mark.parametrize(
    ("lost_response", "kind"),
    [(False, "recognition"), (True, "recognition"), (False, "recipe")],
)
def test_paid_queue_one_attempt_and_mock_restore(
    env,  # noqa: F811
    tmp_path,
    lost_response,
    kind,
    monkeypatch,
):
    """Continuous mode: one POST per request, then a reviewed switch back to mock."""
    from test_real_ai_continuous import YUAN, grant, sends, write_policy

    enable_vault(env, tmp_path)
    cfg = env.queue.cfg
    cfg.provider, cfg.mock_auto_allowance = "deepseek", False
    cfg.deepseek_key_file = str(key_file(tmp_path))
    configure_cny_continuous(env.engine)
    grant(env, "global", 10 * YUAN)
    grant(env, "user_daily_default", 3 * YUAN)
    sends(env, kind, 1, user_id=env.user)  # exactly one reviewed real send
    env.queue.resume_reviewed()
    with pytest.raises(Fault, match="real_ai_disabled"):
        Worker(env.queue).run_one()
    write_policy(cfg, tmp_path, env.now[0])
    if kind == "recipe":
        from app.provider import BUNDLE

        endpoint = "/v1/ai/recipe-recommendations"
        body = {
            "operation_id": str(uuid4()),
            "question": "晚餐吃什么",
            "consent_version": "recipe-send-v2",
            "catalog_version": BUNDLE["catalog_version"],
        }
        submitted = env.client.post(
            endpoint,
            json=body,
            headers=headers(env.tokens) | {"Idempotency-Key": body["operation_id"]},
        )
        assert submitted.status_code == 202
        rid = submitted.json()["request_id"]
    else:
        endpoint = "/v1/ai/recognitions"
        rid, body = recognition(env, "一碗米饭")
    raw = completion(kind)
    raw["usage"]["untrusted_extra"] = {"text": "provider-internal"}
    connection = FakeConnection(
        FakeResponse(200, [json.dumps(raw).encode()]),
        response_error=ConnectionError() if lost_response else None,
    )
    provider_clock = iter((0, 1_234_000_000))
    monkeypatch.setattr("app.worker.monotonic_ns", lambda: next(provider_clock))
    provider = RealVisionProvider(cfg, connection_factory=connection)
    assert Worker(env.queue, provider).run_one()
    assert [(method, path) for method, path, _, _ in connection.sent] == [
        ("POST", "/chat/completions")
    ]
    sent_body = json.loads(connection.sent[0][2])
    assert sent_body["response_format"] == {"type": "json_object"}
    if kind == "recognition":
        text_part = sent_body["messages"][1]["content"][0]
        assert text_part["text"].endswith("用户补充线索：一碗米饭")
    terminal_state = "delivery_uncertain" if lost_response else "succeeded"
    result = status(env, rid).json()
    assert result["state"] == terminal_state
    if not lost_response:
        assert result["result"]["usage"].get("provider_latency_ms") == (
            1234 if kind == "recognition" else None
        )
    expected = (
        None
        if lost_response
        else cny_usage_amount(
            {k: v for k, v in raw["usage"].items() if k != "untrusted_extra"}, "peak"
        )
    )
    assert reservation(env, rid) == (
        "unknown" if lost_response else "settled",
        RESERVE_NANOYUAN,
        expected,
    )
    with Session(env.engine) as db:
        # Continuous mode keeps dispatch open after a paid request.
        assert db.get(AIControl, "global").dispatch_enabled
        ledger = db.scalars(
            select(CostLedger).where(
                CostLedger.request_id == rid,
                CostLedger.event == ("unknown" if lost_response else "settle"),
            )
        ).all()
        assert len(ledger) == 2
        for row in ledger:
            if lost_response:
                assert row.usage is None
            else:
                assert row.usage["total_tokens"] == raw["usage"]["total_tokens"]
                assert "untrusted_extra" not in row.usage
                assert "provider_latency_ms" not in row.usage
    replay = env.client.post(
        endpoint,
        json=body,
        headers=headers(env.tokens) | {"Idempotency-Key": body["operation_id"]},
    )
    assert replay.json()["request_id"] == rid
    restarted = FakeConnection()
    assert not Worker(
        env.queue, RealVisionProvider(cfg, connection_factory=restarted)
    ).run_one()
    assert restarted.sent == []
    stop_dispatch(env.engine)
    cfg.provider = "mock"
    select_mock(env.queue)
    env.queue.resume_reviewed()
    assert env.queue.price_version() == "synthetic-v1"
    assert status(env, rid).json()["state"] == terminal_state
    if not lost_response:
        return
    assert reservation(env, rid)[0] == "unknown"
    proposal = {
        "request_id": rid,
        "operation_id": str(uuid4()),
        "actual": 123456,
        "operator": "fixture_operator",
        "reason": "billing_confirmed",
        "evidence_kind": "provider_billing",
        "evidence_ref": "fixture:exact",
        "evidence_digest": "b" * 64,
    }
    statement = {
        "request_id": rid,
        "provider": "deepseek",
        "currency": "CNY",
        "actual_nanoyuan": 123456,
        "supplier_record_ref": "fixture:exact",
    }
    with pytest.raises(ValueError, match="exact supplier"):
        reconcile(
            env.queue, **proposal, billing_statement={"upper_bound_nanoyuan": 10000000}
        )
    with pytest.raises(ValueError, match="exact supplier"):
        reconcile(
            env.queue,
            **(proposal | {"evidence_kind": "provider_usage"}),
            billing_statement=statement,
        )
    assert reservation(env, rid) == ("unknown", RESERVE_NANOYUAN, None)
    assert (
        reconcile(env.queue, **proposal, billing_statement=statement)
        == proposal["operation_id"]
    )
    assert (
        reconcile(env.queue, **proposal, billing_statement=statement)
        == proposal["operation_id"]
    )
    assert reservation(env, rid) == ("settled", RESERVE_NANOYUAN, 123456)
    with Session(env.engine) as db:
        for budget in db.scalars(
            select(BudgetAccount).where(BudgetAccount.currency == "CNY")
        ):
            assert (budget.reserved_amount, budget.spent_amount) == (0, 123456)
        entries = db.scalars(
            select(CostAdjustment).where(CostAdjustment.request_id == rid)
        ).all()
        assert len(entries) == 2
        assert all(entry.reserved_delta == -RESERVE_NANOYUAN for entry in entries)
    assert status(env, rid).json()["state"] == terminal_state


def test_legacy_funding_raise_keeps_unknown(env):  # noqa: F811
    configure_cny_vision(env.engine, env.user)
    configure_cny_vision(
        env.engine,
        env.user,
        funded_global_nanos=RESERVE_NANOYUAN * 3,
        funded_user_nanos=RESERVE_NANOYUAN * 2,
    )
    with Session(env.engine) as db:
        budgets = db.scalars(
            select(BudgetAccount).where(BudgetAccount.currency == "CNY")
        )
        assert {b.scope: b.limit_amount for b in budgets} == {
            "global": RESERVE_NANOYUAN * 3,
            "user": RESERVE_NANOYUAN * 2,
        }
    with pytest.raises(ValueError, match="cannot decrease"):
        configure_cny_vision(env.engine, env.user, funded_global_nanos=RESERVE_NANOYUAN)
