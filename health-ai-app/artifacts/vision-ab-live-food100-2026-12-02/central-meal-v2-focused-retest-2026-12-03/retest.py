"""Run at most one revised v2 POST per frozen acceptance case."""

import argparse
import base64
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import runpy
import stat
import time

from PIL import Image

from app.deepseek_provider import ENDPOINT, MODEL, prepare_body
from app.deepseek_transport import LiveHTTPSTransport, load_api_key
from app.gateway_provider import build_request
from app.price_policy import CNY_POLICY


ROOT = Path(__file__).resolve().parent
RUN = "direct-central-meal-20261203-v2-garnish"
CASE_IDS = ("CN-015", "CN-027", "HD-009")
OLD_RUNNER = "0eed5d610bb5a7ef2489cadfdb4bd667b5eeca5c17468199607570c355bfb5e6"
OLD_PLAN = "3e075668b37aaf652e443283a486e7e93ea0c394771f6038e73da6c4a2969ea5"
PROMPT = "0ecf6394c725361da3cec5464eae98f868b95617c114dca5cfdb4998a7dec862"
PLANNED_INPUT = 8192


def prepare(reference):
    runner = reference / "direct-ab.py"
    if sha256(runner.read_bytes()).hexdigest() != OLD_RUNNER:
        raise ValueError("reference transport runner changed")
    archived = runpy.run_path(str(runner))
    digest, require, wire_digests = (
        archived[key] for key in ("digest", "require", "wire_digests")
    )
    previous = (reference / "plan.json").read_bytes()
    require(digest(previous) == OLD_PLAN, "reference request plan changed")
    old_plan = json.loads(previous)
    old_requests = {
        row["caseId"]: row for row in old_plan["requests"] if row["arm"] == "v2"
    }
    manifest_bytes = (ROOT / "inputs/frozen-manifest.json").read_bytes()
    cases = json.loads(manifest_bytes)["cases"]
    require(
        tuple(case["id"] for case in cases) == CASE_IDS, "wrong case selection or order"
    )
    prompt_bytes = (ROOT / "inputs/food-system.txt").read_bytes()
    require(digest(prompt_bytes) == PROMPT, "revised system prompt changed")
    entries = []
    for case in cases:
        case_id = case["id"]
        prior = old_requests[case_id]
        photo = case["jpeg"]
        jpeg = (ROOT / "inputs" / case_id / "upload.jpg").read_bytes()
        expected_size = (photo["width"], photo["height"])
        require(
            photo["sha256"] == prior["jpegSha256"] == digest(jpeg),
            f"{case_id} JPEG bytes changed",
        )
        with Image.open(BytesIO(jpeg)) as im:
            require(
                im.format == "JPEG"
                and im.size == expected_size == (prior["width"], prior["height"]),
                f"{case_id} image dimensions changed",
            )
        data = {"image": {"base64": base64.b64encode(jpeg).decode("ascii")}}
        wire = prepare_body("recognition", build_request("recognition", data))
        wire["response_format"] = {"type": "json_object"}
        wire["messages"][0] = {
            "role": "system",
            "content": prompt_bytes.decode("utf-8"),
        }
        actual = wire_digests(wire)
        require(
            actual["wireWithoutSystemSha256"] == prior["wireWithoutSystemSha256"],
            f"{case_id} non-system request changed",
        )
        require(
            actual["promptSha256"] == PROMPT != prior["promptSha256"],
            f"{case_id} wrong system prompt",
        )
        user_text = wire["messages"][1]["content"][0]["text"].encode("utf-8")
        require(
            len(prompt_bytes) + len(user_text) + 1024 < PLANNED_INPUT,
            "fixed-input budget estimate needs review",
        )
        entries.append(
            (
                {
                    "caseId": case_id,
                    "arm": "v2-revised",
                    "jpegSha256": photo["sha256"],
                    "width": photo["width"],
                    "height": photo["height"],
                    "priorOperation": case["responses"]["v2"]["operation"],
                    "priorPromptSha256": prior["promptSha256"],
                    **actual,
                },
                wire,
            )
        )

    configuration = {
        key: old_plan[key]
        for key in (
            "endpoint",
            "model",
            "maxTokens",
            "thinking",
            "stream",
            "responseFormat",
            "deadlineSeconds",
            "currency",
            "priceVersion",
            "peakRates",
            "reservePerCallNanoCny",
        )
    }
    reserve = archived["RESERVE"]
    require(
        (ENDPOINT, MODEL, archived["MAX_TOKENS"], reserve)
        == (
            configuration["endpoint"],
            configuration["model"],
            configuration["maxTokens"],
            configuration["reservePerCallNanoCny"],
        ),
        "archive runtime configuration mismatch",
    )
    rates = CNY_POLICY["candidate_peak_rates"]
    require(rates == configuration["peakRates"], "peak rate mismatch")
    estimate = (
        PLANNED_INPUT * rates["input_miss"]
        + configuration["maxTokens"] * rates["output"]
    )
    return (
        {
            **configuration,
            "runnerSha256": digest(Path(__file__).read_bytes()),
            "referenceRunnerSha256": OLD_RUNNER,
            "referencePlanSha256": OLD_PLAN,
            "frozenManifestSha256": digest(manifest_bytes),
            "maxCalls": len(entries),
            "totalReserveNanoCny": reserve * len(entries),
            "planningInputTokensPerCall": PLANNED_INPUT,
            "planningCostNanoCny": estimate * len(entries),
            "requests": [meta for meta, _ in entries],
        },
        entries,
        archived,
    )


def live(plan, entries, archived, args):
    digest, require = archived["digest"], archived["require"]
    raw_plan = (ROOT / "plan.json").read_bytes()
    approval_bytes = (ROOT / "approval.json").read_bytes()
    approval = json.loads(approval_bytes)
    require(json.loads(raw_plan) == plan, "frozen plan changed")
    require(
        approval["runId"] == RUN and approval["planSha256"] == digest(raw_plan),
        "wrong run approval",
    )
    require(
        approval["maxCalls"] == plan["maxCalls"] == len(entries) == 3, "wrong call cap"
    )
    require(
        approval["maxNanoCny"] == plan["totalReserveNanoCny"] == 6_600_000_000,
        "wrong budget cap",
    )
    state = args.state_dir.stat()
    require(
        not args.state_dir.is_symlink()
        and state.st_uid == os.geteuid()
        and stat.S_IMODE(state.st_mode) == 0o700,
        "run state must be owner-only",
    )

    def approve():
        require(
            approval["startsUnix"] <= time.time() < approval["expiresUnix"],
            "outside approved window",
        )

    approve()
    balance = LiveHTTPSTransport(args.secret_file, balance_only=True)
    transport = LiveHTTPSTransport(args.secret_file, live_approval=approve)
    secret = load_api_key(args.secret_file).get_secret_value().encode("ascii")

    def current_funds():
        approve()
        return archived["funds"](balance)

    try:
        with archived["journal"](args.state_dir / f"{RUN}.jsonl") as out:
            record = archived["recorder"](out)
            reserve = plan["reservePerCallNanoCny"]
            budget = approval["maxNanoCny"]
            record(
                "opened",
                mode="live",
                runId=RUN,
                planSha256=digest(raw_plan),
                approvalSha256=digest(approval_bytes),
                maxCalls=3,
                maxNanoCny=budget,
            )
            before = current_funds()
            sufficient = before >= max(reserve, plan["planningCostNanoCny"])
            record(
                "preflight",
                providerAvailable=True,
                sufficient=sufficient,
                openingBalanceNanoCny=before,
                coversThreeFullReserves=before >= budget,
                planningCostNanoCny=plan["planningCostNanoCny"],
            )
            require(
                sufficient,
                "provider balance does not cover the planned run and first call reserve",
            )
            attempts, spent, unresolved = archived["execute"](
                entries,
                transport,
                record,
                approve,
                current_funds,
                budget,
                secret,
            )
            after = current_funds()
            record(
                "closed",
                attempts=attempts,
                estimatedPeakNanoCny=spent,
                unresolvedReserveNanoCny=unresolved,
                closingBalanceNanoCny=after,
                balanceDeltaNanoCny=before - after,
            )
    finally:
        transport.close()
        balance.close()
    print(f"Recorded {attempts} completion POST attempts")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("plan", "live"))
    parser.add_argument("--reference", type=Path, required=True)
    parser.add_argument("--secret-file", type=Path)
    parser.add_argument("--state-dir", type=Path)
    args = parser.parse_args()
    plan, entries, archived = prepare(args.reference)
    if args.action == "plan":
        print(json.dumps(plan, indent=2))
        return
    if not (args.secret_file and args.state_dir):
        parser.error("live requires the isolated key and state directory")
    live(plan, entries, archived, args)


if __name__ == "__main__":
    main()
