import json
import time

import pytest
from sqlalchemy.orm import Session

from app.db import ProviderPrice
from app.deepseek_provider import FakeHTTPTransport, ProviderDisabled, encode_body
from app.deepseek_transport import LiveHTTPSTransport
from app.price_policy import CNY_POLICY, POLICY, add_candidate, cny_usage_amount
from ops.m3b1.cny_vision import RESERVE_NANOYUAN, run_vision_once
from ops.m3b1.probe import HERE, ProbeStopped, digest
from test_m3b1_probe import USAGE, authenv, env, events, response, state  # noqa: F401
from test_m3b01 import FakeConnection, FakeResponse, key_file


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
