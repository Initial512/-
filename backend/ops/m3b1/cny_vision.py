"""One synthetic CNY vision probe using a private journal outside PostgreSQL."""

import json
import re
import time
from decimal import Decimal

from app import deepseek_transport
from app.deepseek_provider import (
    ENDPOINT,
    MODEL,
    FakeHTTPTransport,
    ProviderDisabled,
    decode_completion_response,
    encode_body,
)
from app.gateway_provider import ProviderFailure, response_result
from app.price_policy import CNY_POLICY, cny_usage_amount
from ops.m3b1.probe import (
    HERE,
    ProbeStopped,
    build_inputs,
    open_journal,
    record,
)

RESERVE_NANOYUAN = 2_200_000_000
MAX_BALANCE_NANOYUAN = 5_100_000_000


def parse_cny_balance(data):
    balances = data.get("balance_infos") if isinstance(data, dict) else None
    if not isinstance(balances, list) or len(balances) != 1:
        raise ProbeStopped("balance_currency")
    balance = balances[0]
    if not isinstance(balance, dict) or balance.get("currency") != "CNY":
        raise ProbeStopped("balance_currency")
    amounts = []
    for name in ("total_balance", "granted_balance", "topped_up_balance"):
        value = balance.get(name)
        if not isinstance(value, str) or not re.fullmatch(
            r"[0-9]{1,8}(?:\.[0-9]{1,9})?", value
        ):
            raise ProbeStopped("balance_invalid")
        amounts.append(int(Decimal(value) * 1_000_000_000))
    total, granted, topped_up = amounts
    if total != granted + topped_up:
        raise ProbeStopped("balance_invalid")
    return total, data.get("is_available") is True


def read_balance(transport):
    response = transport.get_balance()
    if response.status != 200 or len(response.body) > 65536:
        raise ProbeStopped("balance_unavailable")
    return json.loads(response.body)


def run_vision_once(state_dir, *, transport, get_balance, dispatch_allowed, expires_at):
    """Reserve once before POST, then keep the private journal for reconciliation."""
    if not (
        type(transport) is FakeHTTPTransport
        and transport.offline is True
        or type(transport) is deepseek_transport.LiveHTTPSTransport
        and deepseek_transport.LIVE_NETWORK_APPROVED
    ):
        raise ProviderDisabled("isolated vision transport is not approved")

    def check():
        if not time.time() < expires_at or dispatch_allowed() is not True:
            raise ProbeStopped("dispatch_closed")

    with open_journal(state_dir) as journal:
        try:
            check()
            bodies, metadata = build_inputs()
            manifest = json.loads((HERE / "manifest.json").read_bytes())
            if metadata != manifest:
                raise ProbeStopped("manifest_mismatch")
            before, available = parse_cny_balance(get_balance())
            if not available or not RESERVE_NANOYUAN <= before <= MAX_BALANCE_NANOYUAN:
                raise ProbeStopped("balance_outside_approved_range")
            record(
                journal,
                "reserved",
                kind="recognition",
                currency="CNY",
                amount_nanos=RESERVE_NANOYUAN,
                balance_before_nanos=before,
                price_version=CNY_POLICY["price_version_candidate"],
                wire_sha256=metadata["requests"]["recognition"]["wire_sha256"],
            )
            check()
            response = transport.post(
                ENDPOINT,
                bodies["recognition"],
                {"Content-Type": "application/json"},
                60,
            )
            raw = decode_completion_response(response)
            result, parse_state = response_result(raw)
            if not result or result["model"] != MODEL:
                raise ProbeStopped("response_unverified")
            usage = result["usage"]
            amounts = (
                {band: cny_usage_amount(usage, band) for band in ("peak", "off_peak")}
                if raw.usage_verified
                else None
            )
            completion_id = raw.get("id")
            private_result = {
                "completion_id": completion_id
                if isinstance(completion_id, str)
                else None,
                "status": response.status,
                "finish_reason": result["finish_reason"],
                "parse_state": parse_state,
                "usage": usage,
                "estimated_nanos": amounts,
                "content": result["content"],
            }
            if re.search(rb"sk-[A-Za-z0-9_-]{16,}", encode_body(private_result)):
                raise ProbeStopped("credential_shaped_response")
            record(journal, "response", **private_result)
            if time.time() < expires_at:
                after, _ = parse_cny_balance(get_balance())
                record(
                    journal,
                    "balance_after",
                    total_nanos=after,
                    delta_nanos=before - after,
                )
        except ProviderFailure as error:
            record(journal, "stopped", reason=error.code)
            raise ProbeStopped(error.code) from None
        except (TimeoutError, OSError):
            record(journal, "stopped", reason="transport_or_storage_error")
            raise ProbeStopped("transport_or_storage_error") from None
        except (ProbeStopped, ValueError):
            record(journal, "stopped", reason="precheck_or_response_unverified")
            raise
