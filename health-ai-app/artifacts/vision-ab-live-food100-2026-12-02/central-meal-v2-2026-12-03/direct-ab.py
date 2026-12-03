"""Run a frozen central-meal v1/v2 comparison through the isolated DeepSeek transport."""
import argparse
import base64
from decimal import Decimal
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import re
import stat
import time
from uuid import uuid4

from PIL import Image

from app.deepseek_provider import (
    ENDPOINT, MODEL, FakeHTTPTransport, HTTPResponse, decode_completion_response, encode_body, prepare_body,
)
from app.deepseek_transport import LiveHTTPSTransport, load_api_key
from app.gateway_provider import ProviderFailure, build_request
from app.price_policy import CNY_POLICY, cny_usage_amount
from app.private_files import read_regular_file
from app.provider import BUNDLE

ROOT = Path(__file__).resolve().parent
BASELINE = "88635bc331afbf50758fc653a68844dea89d89c9"
CONTROL_SHA = "8e0c6b6d58438c733d9b7d44ae6da6ed6ab535bfb9f1303d457cb558dcec0b70"
ARMS = ("v1", "v2")
MAX_TOKENS = 2048
RESERVE = 2_200_000_000
PUBLISHED_CONTEXT = 1_048_576


def digest(data):
    return sha256(data).hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def wire_digests(wire):
    system, photo = wire["messages"]
    return {
        "promptSha256": digest(system["content"].encode("utf-8")),
        "wireWithoutSystemSha256": digest(encode_body({**wire, "messages": [{"role": system["role"]}, photo]})),
        "wireSha256": digest(encode_body(wire)),
    }


def requests():
    manifest_bytes = (ROOT / "holdout/manifest.json").read_bytes()
    cases = json.loads(manifest_bytes)["cases"]
    bundles = {arm: (ROOT / f"prompts/{arm}.json").read_bytes() for arm in ARMS}
    baseline, candidate = (json.loads(bundles[arm]) for arm in ARMS)
    prompt = {arm: json.loads(raw)["food_system"] for arm, raw in bundles.items()}
    require({**baseline, "food_system": BUNDLE["food_system"]} == BUNDLE, "run in the pinned backend runtime")
    require(digest(prompt["v1"].encode("utf-8")) == CONTROL_SHA, "central-meal v1 prompt mismatch")
    require(candidate != baseline and {**candidate, "food_system": prompt["v1"]} == baseline,
            "the candidate may only change food_system")
    require(len({case["id"] for case in cases}) == len(cases), "duplicate case ID")
    require(len({case["jpeg"]["sha256"] for case in cases}) == len(cases), "duplicate JPEG")
    entries = []
    for pair, case in enumerate(cases, 1):
        case_id = case["id"]
        require(re.fullmatch(r"[A-Z]{2}-[0-9]{3}", case_id), "unexpected case ID")
        order = ARMS if pair % 2 else ARMS[::-1]
        require(case["pair"] == pair and tuple(case["order"]) == order, "order changed")
        photo = case["jpeg"]
        jpeg = (ROOT / f"holdout/upload/{case_id}.jpg").read_bytes()
        require(photo["file"] == f"upload/{case_id}.jpg" and digest(jpeg) == photo["sha256"], "JPEG mismatch")
        with Image.open(BytesIO(jpeg)) as image:
            require(image.format == "JPEG" and image.size == (photo["width"], photo["height"]), "JPEG size mismatch")
        encoded = base64.b64encode(jpeg).decode("ascii")
        body = prepare_body("recognition", build_request("recognition", {"image": {"base64": encoded}}))
        body["response_format"] = {"type": "json_object"}
        for arm in order:
            wire = {**body, "messages": [{"role": "system", "content": prompt[arm]}, body["messages"][1]]}
            entries.append(({
                "caseId": case_id, "pair": pair, "arm": arm, "jpegSha256": photo["sha256"],
                "width": photo["width"], "height": photo["height"],
                **wire_digests(wire),
            }, wire))
    plan = {
        "runtimeSha": BASELINE, "runnerSha256": digest(Path(__file__).read_bytes()),
        "manifestSha256": digest(manifest_bytes), "bundles": {arm: digest(raw) for arm, raw in bundles.items()},
        "endpoint": ENDPOINT, "model": MODEL, "maxTokens": MAX_TOKENS, "thinking": "disabled",
        "stream": False, "responseFormat": "json_object", "deadlineSeconds": 60,
        "holdoutPairs": len(cases), "maxCalls": len(entries), "currency": "CNY",
        "priceVersion": CNY_POLICY["price_version_candidate"], "peakRates": CNY_POLICY["candidate_peak_rates"],
        "reservePerCallNanoCny": RESERVE, "totalReserveNanoCny": RESERVE * len(entries),
        "requests": [meta for meta, _ in entries],
    }
    return plan, entries


def funds(balance_transport):
    response = balance_transport.get_balance()
    require(response.status == 200, "provider balance unavailable")
    balance = json.loads(response.body)
    accounts = [row for row in balance["balance_infos"] if row["currency"] == "CNY"]
    require(balance["is_available"] is True and len(accounts) == 1, "CNY provider balance unavailable")
    currency = accounts[0]
    amounts = [currency[key] for key in ("total_balance", "granted_balance", "topped_up_balance")]
    require(all(isinstance(x, str) and re.fullmatch(r"[0-9]{1,9}(?:\.[0-9]{1,9})?", x) for x in amounts),
            "provider balance format changed")
    total, granted, topped_up = [int(Decimal(value) * 1_000_000_000) for value in amounts]
    require(total == granted + topped_up, "provider balance does not reconcile")
    return total


def execute(entries, transport, record, approve, funds_now, budget, secret):
    spent = 0
    unresolved = 0
    attempts = 0
    for meta, wire in entries:
        approve()
        if funds_now() < RESERVE:
            record("stopped", reason="insufficient_provider_balance")
            break
        if spent + unresolved + RESERVE > budget:
            record("stopped", reason="approved_budget_remaining_below_reserve")
            break
        actual = wire_digests(wire)
        require(all(meta[key] == actual[key] for key in actual), "wire changed before POST")
        operation = str(uuid4())
        record("attempt", operation=operation, reserveNanoCny=RESERVE, **meta)
        attempts += 1
        start = time.perf_counter_ns()
        try:
            response = transport.post(ENDPOINT, wire, {}, 60)
        except (TimeoutError, OSError, ProviderFailure) as error:
            kind = error.code if isinstance(error, ProviderFailure) else "timeout" if isinstance(error, TimeoutError) else "disconnect"
            record("result", operation=operation, error=kind, elapsedMs=(time.perf_counter_ns()-start)/1e6,
                   unresolvedReserveNanoCny=RESERVE)
            unresolved += RESERVE
            continue
        elapsed = (time.perf_counter_ns() - start) / 1e6
        if (secret and secret in response.body) or re.search(rb"\bsk-[A-Za-z0-9_-]{16,}", response.body):
            record("result", operation=operation, error="credential_shaped_response", elapsedMs=elapsed,
                   unresolvedReserveNanoCny=RESERVE)
            unresolved += RESERVE
            break
        fields = {"operation": operation, "status": response.status, "elapsedMs": elapsed,
                  "digest": digest(response.body), "rawBodyBase64": base64.b64encode(response.body).decode("ascii")}
        try:
            result = decode_completion_response(response)
        except ProviderFailure as error:
            record("result", **fields, error=error.code, unresolvedReserveNanoCny=RESERVE)
            unresolved += RESERVE
            if error.code in ("invalid", "auth", "balance"):
                break
            continue
        usage = result.get("usage")
        if not result.usage_verified or result.get("model") != MODEL or not (
            usage["prompt_tokens"] <= PUBLISHED_CONTEXT and usage["completion_tokens"] <= MAX_TOKENS
        ):
            record("result", **fields, error="unverified_model_or_usage", unresolvedReserveNanoCny=RESERVE)
            unresolved += RESERVE
            break
        price = cny_usage_amount(usage, "peak")
        spent += price
        record("result", **fields, estimatedPeakNanoCny=price)
        if price > RESERVE:
            record("stopped", reason="per_call_reserve_exceeded")
            break
    return attempts, spent, unresolved


def journal(path):
    folder = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        fd = os.open(path.name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=folder)
        os.fsync(folder)
    finally:
        os.close(folder)
    return os.fdopen(fd, "wb")


def recorder(out):
    def record(event, **fields):
        out.write(encode_body({"event": event, "unixMs": time.time_ns() // 1_000_000, **fields}) + b"\n")
        out.flush()
        os.fsync(out.fileno())
    return record


def offline_replay(entries, path, contents):
    usage = dict(prompt_tokens=100, completion_tokens=20, total_tokens=120,
                 prompt_cache_hit_tokens=75, prompt_cache_miss_tokens=25)
    with journal(path) as out:
        record = recorder(out)
        for fixture_type in ("valid", "missing", "invalid", "length", "timeout"):
            record("opened", mode="offline", fixture=fixture_type, planSha256=digest((ROOT / "plan.json").read_bytes()))
            spent, unresolved = 0, 0
            for meta, wire in entries[:2]:
                arm = meta["arm"]
                payload = contents[arm]
                if arm == "v2" and fixture_type == "missing":
                    payload = json.dumps({key: value for key, value in json.loads(payload).items() if key != "analysis"})
                if arm == "v2" and fixture_type == "invalid":
                    payload = '{"broken":'
                finish = "length" if arm == "v2" and fixture_type == "length" else "stop"
                outcome = HTTPResponse(200, encode_body({
                    "model": MODEL, "choices": [{"message": {"content": payload}, "finish_reason": finish}], "usage": usage,
                }))
                if arm == "v2" and fixture_type == "timeout":
                    outcome = TimeoutError()
                fixture = FakeHTTPTransport(outcome)
                attempts, amount, pending = execute([(meta, wire)], fixture, record, lambda: None,
                                                     lambda: RESERVE, RESERVE, b"")
                spent += amount
                unresolved += pending
                require(attempts == len(fixture.calls) == 1, "wire replay call count mismatch")
                require(wire_digests(fixture.calls[0][1]) == wire_digests(wire), "fixture wire mismatch")
            record("closed", attempts=2, estimatedPeakNanoCny=spent, unresolvedReserveNanoCny=unresolved, realProviderPosts=0)


def live(entries, plan, raw_plan, args):
    require(args.approval and args.secret_file and args.state_dir, "live needs the approved isolated run configuration")
    _, approval_bytes = read_regular_file(args.approval, 4096)
    approval = json.loads(approval_bytes)
    label = approval["runId"]
    budget = approval["maxNanoCny"]
    require(re.fullmatch(r"[a-z0-9-]{1,60}", label), "invalid run ID")
    require(approval["planSha256"] == digest(raw_plan), "approval is for a different plan")
    require(approval["currency"] == "CNY" and approval["maxCalls"] == len(entries), "call cap approval mismatch")
    require(type(budget) is int and budget == plan["totalReserveNanoCny"] == 52_800_000_000
            and len(entries) == 24, "approval requires this round's 24 slots and reserve")
    require(approval["perCallReserveNanoCny"] == RESERVE
            and re.fullmatch(r"[a-zA-Z0-9:_-]{1,120}", approval["reviewRef"]), "missing budget approval")
    state = args.state_dir.stat()
    require(not args.state_dir.is_symlink() and state.st_uid == os.geteuid()
            and stat.S_IMODE(state.st_mode) == 0o700, "run state must be owner-only")

    def approve():
        require(approval["startsUnix"] <= time.time() < approval["expiresUnix"], "outside approved window")

    approve()
    path = args.state_dir / f"{label}.jsonl"
    with journal(path) as out:
        record = recorder(out)
        record("opened", mode="live", runId=label, planSha256=digest(raw_plan), approvalSha256=digest(approval_bytes),
               maxCalls=len(entries), maxNanoCny=budget, priceVersion=plan["priceVersion"])
        balance = LiveHTTPSTransport(args.secret_file, balance_only=True)
        transport = LiveHTTPSTransport(args.secret_file, live_approval=approve)
        secret = load_api_key(args.secret_file).get_secret_value().encode("ascii")

        def read_funds():
            # Retrying a read-only balance check never repeats a completion POST.
            for retry in range(1, 4):
                approve()
                try:
                    return funds(balance)
                except (TimeoutError, OSError):
                    record("balance_get_timeout", ordinal=retry)
                    if retry == 3:
                        raise
                    time.sleep(2)

        try:
            before = read_funds()
            require(before >= RESERVE, "provider balance does not cover one reserved send")
            record("preflight", providerAvailable=True, openingBalanceNanoCny=before)
            attempts, spent, unresolved = execute(entries, transport, record, approve, read_funds, budget, secret)
            after = read_funds()
            record("closed", attempts=attempts, estimatedPeakNanoCny=spent, closingBalanceNanoCny=after,
                   balanceDeltaNanoCny=before-after, unresolvedReserveNanoCny=unresolved)
        finally:
            transport.close()
            balance.close()
    print(f"Archived {attempts} paid submission attempts. Raw evidence stays in the isolated journal.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["plan", "offline", "live"])
    parser.add_argument("--output", type=Path)
    parser.add_argument("--approval", type=Path)
    parser.add_argument("--secret-file", type=Path)
    parser.add_argument("--state-dir", type=Path)
    args = parser.parse_args()
    plan, entries = requests()
    if args.command == "plan":
        print(json.dumps(plan, ensure_ascii=False, indent=2))
        return
    raw_plan = (ROOT / "plan.json").read_bytes()
    require(json.loads(raw_plan) == plan, "frozen plan or inputs have changed")
    if args.command == "offline":
        require(args.output is not None, "offline needs an output file")
        fixtures = {arm: (ROOT / "samples" / f"{arm}.json").read_text() for arm in ARMS}
        offline_replay(entries, args.output, fixtures)
    else:
        live(entries, plan, raw_plan, args)


if __name__ == "__main__":
    main()
