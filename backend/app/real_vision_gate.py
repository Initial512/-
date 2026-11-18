"""Reviewed, continuous real-AI enablement policy (replaces the one-shot grant).

The operator publishes an owner-only JSON policy outside database backups. It is
bound to the deployment epoch, lists the enabled request kinds and expires after
at most 31 days, so real AI needs a periodic config review but never a
per-request approval. Spending is governed by the CNY budget ledger.
"""

import json
import os
import re
import stat
from typing import NamedTuple

from app.auth import Fault
from app.dispatch_gate import deployment_epoch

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


def _read_private(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as file:
        info = os.fstat(file.fileno())
        if (
            not stat.S_ISREG(info.st_mode)
            or info.st_mode & 0o077
            or info.st_uid != os.geteuid()
            or info.st_size > 4096
        ):
            raise ValueError
        return json.loads(file.read(4097))


def real_ai_policy(cfg, now):
    """Validate the reviewed policy file; any defect fails closed with 503."""
    try:
        if not cfg.real_ai_policy_file:
            raise ValueError
        value = _read_private(cfg.real_ai_policy_file)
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
        if not isinstance(value, dict) or set(value) != expected:
            raise ValueError
        kinds = value["kinds"]
        if (
            value["schema"] != POLICY_SCHEMA
            or value["epoch"] != deployment_epoch(cfg.dispatch_marker_file)
            or value["currency"] != "CNY"
            or value["model"] != "deepseek-flash"
            or not isinstance(kinds, list)
            or not kinds
            or len(set(kinds)) != len(kinds)
            or any(k not in KINDS for k in kinds)
            or value["reserve_nanos"] != RESERVE_NANOYUAN
            or value["accept_unproven_cost_bound"] is not True
            or not isinstance(value["reviewed_by"], str)
            or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", value["reviewed_by"])
            or not isinstance(value["review_ref"], str)
            or not re.fullmatch(r"[A-Za-z0-9:_-]{1,80}", value["review_ref"])
            or type(value["reviewed_at"]) is not int
            or type(value["expires_at"]) is not int
            or not value["reviewed_at"] <= now < value["expires_at"]
            or value["expires_at"] - value["reviewed_at"] > MAX_POLICY_SECONDS
        ):
            raise ValueError
        return RealAIPolicy(
            value["epoch"],
            tuple(kinds),
            value["reviewed_by"],
            value["review_ref"],
            value["expires_at"],
        )
    except (OSError, ValueError, TypeError, KeyError, Fault):
        raise Fault(503, "real_ai_disabled") from None
