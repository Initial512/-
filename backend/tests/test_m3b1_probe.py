"""Offline probe and crash-boundary tests. Only FakeHTTPTransport is injected."""

import base64
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
import json
import os
from pathlib import Path
import subprocess
import sys
import time

import pytest

from app.ai_admin import stop_dispatch
from app.deepseek_provider import FakeHTTPTransport, HTTPResponse
from app.deepseek_transport import LIVE_NETWORK_APPROVED
from app.price_policy import POLICY, reserve_candidate
from ops.m3b1 import probe
from ops.m3b1.probe import (
    HERE,
    JOURNAL,
    ORDER,
    RESERVE,
    ChargeEvidence,
    ProbeStopped,
    build_inputs,
    digest,
    encode_body,
    run_once,
)
from test_queue import authenv, env  # noqa: F401


INITIAL = 650_000_000
COST = 42_000  # All 100 input tokens miss, and ten output tokens at the peak rate.
USAGE = {
    "prompt_tokens": 100,
    "prompt_cache_hit_tokens": 0,
    "prompt_cache_miss_tokens": 100,
    "completion_tokens": 10,
    "total_tokens": 110,
}


def response(kind, **overrides):
    raw = {
        "id": "synthetic-" + kind,
        "model": "deepseek-flash",
        "usage": USAGE,
        "choices": [{"finish_reason": "stop", "message": {"content": "{}"}}],
    }
    return HTTPResponse(200, encode_body(raw | overrides))


def balance(amount, currency="USD"):
    value = format(Decimal(amount) / 1_000_000_000, "f")
    return {
        "is_available": True,
        "balance_infos": [
            {
                "currency": currency,
                "total_balance": value,
                "granted_balance": "0",
                "topped_up_balance": value,
            }
        ],
    }


def receipt(_kind, completion_id):
    return ChargeEvidence(completion_id, "peak", COST)


def defaults():
    first_after = INITIAL - COST
    balances = iter(
        map(balance, (INITIAL, first_after, first_after, first_after - COST))
    )
    return {
        "transports": [FakeHTTPTransport(response(kind)) for kind in ORDER],
        "check_dispatch": lambda: True,
        "window": (time.time() - 60, time.time() + 60),
        "read_balance": lambda: next(balances),
        "confirm_charge": receipt,
    }


@pytest.fixture
def state(tmp_path, historical_probe_bundle):
    directory = tmp_path / "persistent"
    directory.mkdir(mode=0o700)
    return directory


def events(state):
    return [json.loads(line) for line in (state / JOURNAL).read_text().splitlines()]


def calls(options):
    return [len(t.calls) for t in options["transports"]]


def test_successful_serial_batch_and_exact_transport_bytes(state):
    options = defaults()
    order = []

    def charge(kind, completion_id):
        assert calls(options) == ([1, 0] if kind == ORDER[0] else [1, 1])
        assert any(
            e["event"] == "reserved" and e["kind"] == kind for e in events(state)
        )
        order.append(kind)
        return receipt(kind, completion_id)

    run_once(state, **(options | {"confirm_charge": charge}))
    assert order == list(ORDER)
    metadata = json.loads((HERE / "manifest.json").read_bytes())
    assert metadata == build_inputs()[1]
    for kind, transport in zip(ORDER, options["transports"], strict=True):
        [(endpoint, body, _, timeout)] = transport.calls
        request = metadata["requests"][kind]
        assert endpoint == metadata["endpoint"] and timeout == 60
        assert body["model"] == metadata["model"] == "deepseek-flash"
        assert body["stream"] is False and body["thinking"] == {"type": "disabled"}
        assert body["max_tokens"] == request["max_tokens"]
        assert digest(encode_body(body)) == request["wire_sha256"]
        assert len(body["messages"]) == 2
        if kind == "recognition":
            assert "response_format" not in body
            url = body["messages"][1]["content"][1]["image_url"]["url"]
            assert (
                digest(base64.b64decode(url.split(",")[1])) == metadata["image_sha256"]
            )
        else:
            assert body["response_format"] == {"type": "json_object"}
    assert [e["event"] for e in events(state)] == [
        "opened",
        "reserved",
        "usage",
        "charge_evidence",
        "settled",
        "reserved",
        "usage",
        "charge_evidence",
        "settled",
        "complete",
    ]
    assert (state / JOURNAL).stat().st_mode & 0o777 == 0o600
    with pytest.raises(ProbeStopped, match="already_started"):
        run_once(state, **options)
    assert calls(options) == [1, 1]


@pytest.mark.parametrize(
    "outcome,reason",
    [
        (HTTPResponse(302, b"{}"), "unknown"),
        (HTTPResponse(402, b"{}"), "balance"),
        (HTTPResponse(500, b"{}"), "5xx"),
        (TimeoutError(), "timeout"),
        (ConnectionError(), "disconnect"),
        (response("recognition", usage=None), "usage_unverified"),
    ],
)
def test_first_failure_consumes_only_one_slot(state, outcome, reason):
    options = defaults()
    options["transports"][0].outcome = outcome
    with pytest.raises(ProbeStopped, match=reason):
        run_once(state, **options)
    with pytest.raises(ProbeStopped, match="already_started"):
        run_once(state, **options)
    assert calls(options) == [1, 0]
    journal = events(state)
    assert [e["amount_nanos"] for e in journal if e["event"] == "reserved"] == [RESERVE]
    assert not [e for e in journal if e["event"] == "settled"]


@pytest.mark.parametrize(
    "abnormal,reason",
    [
        (balance(639_999_999), "balance_changed_or_insufficient"),
        (balance(700_000_001), "balance_invalid"),
        (balance(INITIAL, "CNY"), "balance_currency"),
        ({"is_available": False}, "balance_unavailable"),
    ],
)
def test_initial_balance_prevents_post(state, abnormal, reason):
    options = defaults()
    with pytest.raises(ProbeStopped, match=reason):
        run_once(state, **(options | {"read_balance": lambda: abnormal}))
    assert calls(options) == [0, 0]


@pytest.mark.parametrize("stage", ["post_first", "pre_second", "charge"])
def test_balance_or_charge_mismatch_blocks_second(state, stage):
    options = defaults()
    after = INITIAL - COST
    amounts = [INITIAL, after, after]
    if stage == "charge":
        options["confirm_charge"] = lambda _, cid: ChargeEvidence(cid, "peak", COST + 1)
    else:
        amounts[1 if stage == "post_first" else 2] += 1
        values = iter(map(balance, amounts))
        options["read_balance"] = lambda: next(values)
    with pytest.raises(ProbeStopped, match="mismatch|changed"):
        run_once(state, **options)
    assert calls(options) == [1, 0]


def test_known_cost_is_recorded_even_if_first_response_is_truncated(state):
    options = defaults()
    options["transports"][0].outcome = response(
        "recognition",
        choices=[{"finish_reason": "length", "message": {"content": "{}"}}],
    )
    with pytest.raises(ProbeStopped, match="response_unverified"):
        run_once(state, **options)
    assert calls(options) == [1, 0]
    assert events(state)[-2]["event"] == "settled"
    assert events(state)[-2]["amount_nanos"] == COST


def test_duplicate_concurrent_launch(state):
    options = defaults()

    def attempt():
        try:
            run_once(state, **options)
            return "complete"
        except ProbeStopped as error:
            return str(error)

    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(lambda _: attempt(), range(2))) == [
            "already_started",
            "complete",
        ]
    assert calls(options) == [1, 1]


def test_corrupt_existing_journal_is_never_reopened(state):
    journal = state / JOURNAL
    journal.write_bytes(b"{partial record")
    options = defaults()
    with pytest.raises(ProbeStopped, match="already_started"):
        run_once(state, **options)
    assert journal.read_bytes() == b"{partial record"
    assert calls(options) == [0, 0]


@pytest.mark.parametrize("after_post", [False, True])
def test_real_process_exit_never_reuses_a_reserved_slot(
    state, after_post, historical_probe_bundle
):
    root = Path(__file__).resolve().parents[1]
    child_code = """
import json
import os
from pathlib import Path
import sys
from test_m3b1_probe import ProbeStopped, calls, defaults, probe, run_once

def deny_connect(event, _):
    if event in ('socket.connect', 'socket.getaddrinfo'):
        raise AssertionError('only Fake HTTP is allowed')
sys.addaudithook(deny_connect)

state = Path(sys.argv[1])
after_post = sys.argv[2] == 'True'
probe.BACKEND = Path(sys.argv[3])
frozen = json.loads((probe.BACKEND / 'prompts' / 'bundle.json').read_bytes())
probe.BUNDLE['food_system'] = frozen['food_system']
options = defaults()
gate_count = 0

def gate():
    global gate_count
    gate_count += 1
    if gate_count == 3 and not after_post:
        assert calls(options) == [0, 0]
        os._exit(87)
    return True

def confirmation(*_):
    assert calls(options) == [1, 0]
    os._exit(88)

try:
    run_once(state, **(options | {'check_dispatch': gate, 'confirm_charge': confirmation}))
except ProbeStopped as exc:
    assert str(exc) == 'already_started'
    assert calls(options) == [0, 0]
    os._exit(89)
"""
    command = [
        sys.executable,
        "-c",
        child_code,
        str(state),
        str(after_post),
        str(historical_probe_bundle),
    ]
    child_env = os.environ | {
        "PYTHONPATH": os.pathsep.join(map(str, (root, root / "tests")))
    }
    first = subprocess.run(command, cwd=root, env=child_env, timeout=15)
    assert first.returncode == (88 if after_post else 87)
    earlier = (state / JOURNAL).read_bytes()
    restarted = subprocess.run(command, cwd=root, env=child_env, timeout=15)
    assert restarted.returncode == 89
    assert earlier == (state / JOURNAL).read_bytes()
    assert [e["event"] for e in events(state)] == (
        ["opened", "reserved", "usage"] if after_post else ["opened", "reserved"]
    )


@pytest.mark.parametrize("gate_failure", ["stop", "epoch"])
def test_obeys_actual_queue_gate(state, env, gate_failure):  # noqa: F811
    count = 0

    def check():
        nonlocal count
        count += 1
        if count == 3:
            if gate_failure == "stop":
                stop_dispatch(env.engine)
            else:
                Path(env.queue.cfg.dispatch_marker_file).unlink()
        return env.queue.check_dispatch()

    options = defaults() | {"check_dispatch": check}
    with pytest.raises(ProbeStopped, match="dispatch_closed"):
        run_once(state, **options)
    assert calls(options) == [0, 0]
    assert events(state)[-2]["event"] == "reserved"


def test_expired_window_and_live_lock(state):
    assert LIVE_NETWORK_APPROVED is False
    assert POLICY["dispatch_approved"] is False
    assert reserve_candidate() is None
    options = defaults()
    with pytest.raises(ProbeStopped, match="outside_window"):
        run_once(state, **(options | {"window": (0, 1)}))
    assert calls(options) == [0, 0]


def test_window_expiring_mid_batch_blocks_even_balance_read(state, monkeypatch):
    options = defaults()
    clock, reads = [100], []
    monkeypatch.setattr(probe.time, "time", lambda: clock[0])

    def read_balance():
        reads.append(1)
        return balance(INITIAL)

    def confirm_charge(kind, completion_id):
        clock[0] = 101
        return receipt(kind, completion_id)

    with pytest.raises(ProbeStopped, match="outside_window"):
        run_once(
            state,
            **(
                options
                | {
                    "window": (99, 101),
                    "read_balance": read_balance,
                    "confirm_charge": confirm_charge,
                }
            ),
        )
    assert reads == [1] and calls(options) == [1, 0]


def test_only_the_existing_fake_transport_is_accepted(state):
    class PretendFake(FakeHTTPTransport):
        pass

    options = defaults()
    options["transports"][1] = PretendFake(response("recipe"))
    with pytest.raises(ProbeStopped, match="fake_transport_required"):
        run_once(state, **options)
    assert calls(options) == [0, 0]
    assert not (state / JOURNAL).exists()


def test_frozen_contract_drift_stops_before_post(state, monkeypatch):
    bodies, manifest = build_inputs()
    manifest["price_policy_sha256"] = "different"
    monkeypatch.setattr(probe, "build_inputs", lambda: (bodies, manifest))
    options = defaults()
    with pytest.raises(ProbeStopped, match="manifest_mismatch"):
        run_once(state, **options)
    assert calls(options) == [0, 0]


def test_known_charge_over_reserve_does_not_allow_second_post(state):
    options = defaults()
    usage = USAGE | {
        "prompt_tokens": 1_048_576,
        "prompt_cache_miss_tokens": 1_048_576,
        "completion_tokens": 10_000,
        "total_tokens": 1_058_576,
    }
    billed = 1_048_576 * 300 + 10_000 * 1_200
    assert billed > RESERVE
    options["transports"][0].outcome = response("recognition", usage=usage)
    funds = iter((balance(INITIAL), balance(INITIAL - billed)))
    with pytest.raises(ProbeStopped, match="budget_or_output_overrun"):
        run_once(
            state,
            **(
                options
                | {
                    "read_balance": lambda: next(funds),
                    "confirm_charge": lambda _, cid: ChargeEvidence(
                        cid, "peak", billed
                    ),
                }
            ),
        )
    assert calls(options) == [1, 0]
    assert events(state)[-2]["amount_nanos"] == billed
