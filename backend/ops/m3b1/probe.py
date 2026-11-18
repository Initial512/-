"""Offline one-shot probe. It has no credential, HTTP client, or live entry point."""

import base64
from contextlib import contextmanager
from dataclasses import dataclass
from decimal import Decimal
import hashlib
import io
import json
import os
from pathlib import Path
import re
import stat
import time

from PIL import Image
from sqlalchemy.exc import SQLAlchemyError

from app.auth import Fault
from app.deepseek_provider import (
    DeepSeekProvider,
    ENDPOINT,
    FakeHTTPTransport,
    MODEL,
    encode_body,
    prepare_body,
)
from app.gateway_provider import ProviderFailure, build_request, response_result
from app.price_policy import POLICY
from app.provider import BUNDLE


HERE = Path(__file__).resolve().parent
BACKEND = HERE.parents[1]
VERSION = "m3b1-probe-v1"
QUESTION = "有豆腐和青菜，想做一份简单便当，有哪些轻食方案？"
ORDER = ("recognition", "recipe")
RESERVE = 320_000_000  # USD nanodollars; a planning threshold.
MAX_BALANCE = 700_000_000
INPUT_PLANNING_LIMIT = 1_048_576
JOURNAL = "m3b1-probe-v1.jsonl"


class ProbeStopped(Exception):
    pass


@dataclass(frozen=True)
class ChargeEvidence:
    completion_id: str
    price_band: str
    amount_nanos: int


def digest(data):
    return hashlib.sha256(data).hexdigest()


def build_inputs():
    photo = (HERE / "synthetic-meal.jpg").read_bytes()
    with Image.open(io.BytesIO(photo)) as image:
        if image.format != "JPEG" or image.size != (512, 512) or image.getexif():
            raise ProbeStopped("image_contract")
    payloads = {
        "recognition": {"image": {"base64": base64.b64encode(photo).decode("ascii")}},
        "recipe": {"question": QUESTION, "history": []},
    }
    bodies = {
        kind: prepare_body(kind, build_request(kind, payloads[kind])) for kind in ORDER
    }
    policy_file = BACKEND / "contracts" / "deepseek-20261118.json"
    metadata = {
        "version": VERSION,
        "endpoint": ENDPOINT,
        "model": MODEL,
        "documented_serving_version": POLICY["documented_serving_version"],
        "price_version": POLICY["price_version_candidate"],
        "price_policy_sha256": digest(policy_file.read_bytes()),
        "prompt_bundle_sha256": digest(
            (BACKEND / "prompts" / "bundle.json").read_bytes()
        ),
        "catalog_version": BUNDLE["catalog_version"],
        "image_sha256": digest(photo),
        "requests": {
            kind: {
                "prompt_version": BUNDLE[prompt_key],
                "max_tokens": bodies[kind]["max_tokens"],
                "bytes": len(encode_body(bodies[kind])),
                "wire_sha256": digest(encode_body(bodies[kind])),
            }
            for kind, prompt_key in zip(
                ORDER, ("food_prompt_version", "recipe_prompt_version"), strict=True
            )
        },
    }
    return bodies, metadata


@contextmanager
def open_journal(state_dir):
    # A pre-provisioned directory must survive process/container restarts and DB restore.
    directory = os.open(state_dir, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        info = os.fstat(directory)
        if info.st_uid != os.geteuid() or stat.S_IMODE(info.st_mode) != 0o700:
            raise ProbeStopped("state_directory_permissions")
        try:
            fd = os.open(
                JOURNAL,
                os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                mode=0o600,
                dir_fd=directory,
            )
        except FileExistsError:
            raise ProbeStopped("already_started") from None
        with os.fdopen(fd, "wb") as journal:
            os.fsync(directory)
            yield journal
    finally:
        os.close(directory)


def record(journal, event, **fields):
    journal.write(
        encode_body({"event": event, "unix_time": int(time.time()), **fields}) + b"\n"
    )
    journal.flush()
    os.fsync(journal.fileno())


def read_usd_balance(read_balance):
    def nanos(value):
        if not isinstance(value, str) or not re.fullmatch(
            r"[0-9]{1,6}(?:\.[0-9]{1,9})?", value
        ):
            raise ProbeStopped("balance_invalid")
        return int(Decimal(value) * 1_000_000_000)

    data = read_balance()
    if not isinstance(data, dict) or data.get("is_available") is not True:
        raise ProbeStopped("balance_unavailable")
    balances = data.get("balance_infos")
    if (
        not isinstance(balances, list)
        or len(balances) != 1
        or not isinstance(balances[0], dict)
        or balances[0].get("currency") != "USD"
    ):
        raise ProbeStopped("balance_currency")
    usd = balances[0]
    granted = nanos(usd.get("granted_balance"))
    topped_up = nanos(usd.get("topped_up_balance"))
    if (
        granted + topped_up != nanos(usd.get("total_balance"))
        or granted + topped_up > MAX_BALANCE
    ):
        raise ProbeStopped("balance_invalid")
    return granted, topped_up


def verify_charge(kind, raw, confirm_charge, journal, seen_completions):
    usage = raw.get("usage")
    if not raw.usage_verified or usage["prompt_tokens"] > INPUT_PLANNING_LIMIT:
        raise ProbeStopped("usage_unverified")
    completion_id = raw.get("id")
    if (
        not isinstance(completion_id, str)
        or not completion_id
        or len(completion_id) > 128
        or completion_id in seen_completions
    ):
        raise ProbeStopped("completion_id_unverified")
    seen_completions.add(completion_id)
    record(
        journal,
        "usage",
        kind=kind,
        completion_sha256=digest(completion_id.encode()),
        usage={
            field: usage[field]
            for field in (
                "prompt_tokens",
                "completion_tokens",
                "total_tokens",
                "prompt_cache_hit_tokens",
                "prompt_cache_miss_tokens",
            )
        },
    )
    evidence = confirm_charge(kind, completion_id)
    if (
        not isinstance(evidence, ChargeEvidence)
        or evidence.completion_id != completion_id
        or evidence.price_band not in ("peak", "off_peak")
        or type(evidence.amount_nanos) is not int
    ):
        raise ProbeStopped("charge_unverified")
    rates = POLICY[f"candidate_{evidence.price_band}_rates"]
    amount = (
        usage["prompt_cache_hit_tokens"] * rates["input_hit"]
        + usage["prompt_cache_miss_tokens"] * rates["input_miss"]
        + usage["completion_tokens"] * rates["output"]
    )
    if evidence.amount_nanos != amount:
        raise ProbeStopped("charge_mismatch")
    record(
        journal,
        "charge_evidence",
        kind=kind,
        amount_nanos=amount,
        price_band=evidence.price_band,
    )
    return amount


def run_once(
    state_dir, *, transports, check_dispatch, read_balance, confirm_charge, window
):
    """Execute at most one batch through the existing Fake HTTP adapter.

    Production account checks and charge evidence are simulated by caller fixtures.
    A reserved slot with no settled event remains held, including on abrupt exit.
    """
    transports = tuple(transports)
    if len(transports) != len(ORDER) or any(
        type(t) is not FakeHTTPTransport or t.offline is not True for t in transports
    ):
        raise ProbeStopped("fake_transport_required")

    def check_window():
        start, end = window
        if not start <= time.time() < end:
            raise ProbeStopped("outside_window")

    def check_gate():
        check_window()
        try:
            if check_dispatch() is not True:
                raise ProbeStopped("dispatch_closed")
        except (Fault, SQLAlchemyError):
            raise ProbeStopped("dispatch_closed") from None

    with open_journal(state_dir) as journal:
        kind = None
        try:
            check_gate()
            bodies, metadata = build_inputs()
            manifest = (HERE / "manifest.json").read_bytes()
            if metadata != json.loads(manifest):
                raise ProbeStopped("manifest_mismatch")
            record(journal, "opened", version=VERSION, manifest_sha256=digest(manifest))
            previous_balance = None
            seen_completions = set()
            for kind, transport in zip(ORDER, transports, strict=True):
                check_window()
                before = read_usd_balance(read_balance)
                minimum = 2 * RESERVE if previous_balance is None else RESERVE
                if sum(before) < minimum or (
                    previous_balance is not None and before != previous_balance
                ):
                    raise ProbeStopped("balance_changed_or_insufficient")
                check_gate()
                record(
                    journal,
                    "reserved",
                    kind=kind,
                    amount_nanos=RESERVE,
                    wire_sha256=metadata["requests"][kind]["wire_sha256"],
                )
                check_gate()
                raw = DeepSeekProvider(transport).execute(kind, bodies[kind])
                check_window()
                amount = verify_charge(
                    kind, raw, confirm_charge, journal, seen_completions
                )
                check_window()
                after = read_usd_balance(read_balance)
                granted_debit = min(before[0], amount)
                if after != (
                    before[0] - granted_debit,
                    before[1] - (amount - granted_debit),
                ):
                    raise ProbeStopped("balance_charge_mismatch")
                record(journal, "settled", kind=kind, amount_nanos=amount)
                if (
                    amount > RESERVE
                    or raw["usage"]["completion_tokens"] > bodies[kind]["max_tokens"]
                ):
                    raise ProbeStopped("budget_or_output_overrun")
                result, parse_state = response_result(raw)
                if (
                    not result
                    or result["model"] != MODEL
                    or result["finish_reason"] != "stop"
                    or parse_state == "response_parse"
                ):
                    raise ProbeStopped("response_unverified")
                previous_balance = after
            record(journal, "complete")
        except ProviderFailure as error:
            record(journal, "stopped", kind=kind, reason=error.code)
            raise ProbeStopped(error.code) from None
        except ProbeStopped as error:
            record(journal, "stopped", kind=kind, reason=str(error))
            raise
