"""Reviewed, continuous real-AI enablement policy (replaces the one-shot grant).

The operator publishes an owner-only JSON policy outside database backups. It is
bound to the deployment epoch, lists the enabled request kinds and expires after
at most 31 days, so real AI needs a periodic config review but never a
per-request approval. Spending is governed by the CNY budget ledger.
"""

import json
import re
from typing import NamedTuple

from app.auth import Fault
from app.dispatch_gate import CheckedFileCache, deployment_epoch

# Unproven per-request bound (see M3-B01): held until usage settles the request.
RESERVE_NANOYUAN = 2_200_000_000
POLICY_SCHEMA = "qingshi-real-ai-policy-v1"
MAX_POLICY_SECONDS = 31 * 86400
KINDS = ("recognition", "recipe")


class RealAIPolicy(NamedTuple):
    epoch: str
    kinds: tuple
    reviewed_by: str
    review_ref: str
    expires_at: int
    enforce_send_limits: bool = True


def _parse_policy(raw):
    if len(raw) > 4096:
        raise ValueError
    value = json.loads(raw)
    expected = {
        "schema",
        "epoch",
        "currency",
        "model",
        "kinds",
        "reserve_nanos",
        "accept_unproven_cost_bound",
        "reviewed_by",
        "review_ref",
        "reviewed_at",
        "expires_at",
    }
    if not isinstance(value, dict) or set(value) - {"enforce_send_limits"} != expected:
        raise ValueError
    kinds = value["kinds"]
    enforce_send_limits = value.get("enforce_send_limits", True)
    if (
        value["schema"] != POLICY_SCHEMA
        or value["currency"] != "CNY"
        or value["model"] != "deepseek-flash"
        or not isinstance(kinds, list)
        or not kinds
        or len(set(kinds)) != len(kinds)
        or any(k not in KINDS for k in kinds)
        or value["reserve_nanos"] != RESERVE_NANOYUAN
        or value["accept_unproven_cost_bound"] is not True
        or type(enforce_send_limits) is not bool
        or not isinstance(value["reviewed_by"], str)
        or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", value["reviewed_by"])
        or not isinstance(value["review_ref"], str)
        or not re.fullmatch(r"[A-Za-z0-9:_-]{1,80}", value["review_ref"])
        or type(value["reviewed_at"]) is not int
        or type(value["expires_at"]) is not int
        or value["expires_at"] - value["reviewed_at"] > MAX_POLICY_SECONDS
    ):
        raise ValueError
    return value["reviewed_at"], RealAIPolicy(
        value["epoch"],
        tuple(kinds),
        value["reviewed_by"],
        value["review_ref"],
        value["expires_at"],
        enforce_send_limits,
    )


_policy_cache = CheckedFileCache(_parse_policy, 4096)


def real_ai_policy(cfg, now):
    """Validate the reviewed policy file; any defect fails closed with 503."""
    try:
        if not cfg.real_ai_policy_file:
            raise ValueError
        reviewed_at, policy = _policy_cache.read(cfg.real_ai_policy_file)
        if policy.epoch != deployment_epoch(cfg.dispatch_marker_file) or not (
            reviewed_at <= now < policy.expires_at
        ):
            raise ValueError
        return policy
    except (OSError, ValueError, TypeError, KeyError, RecursionError, Fault):
        raise Fault(503, "real_ai_disabled") from None
