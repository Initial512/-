"""Paired request/response replay. ASGI, queue and adapter are real; HTTPS is fake."""

import base64
import hashlib
import io
import json
import logging
from pathlib import Path
from time import monotonic_ns

from PIL import Image
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import AIRequest
from app.provider import BUNDLE
from app.real_vision_provider import RealVisionProvider
from app.worker import Worker
from test_api import payload
from test_auth import headers
from test_m3b01 import FakeConnection, FakeResponse, key_file
from test_m3b1_probe import ProbeStopped, calls, defaults, run_once
from test_provider_safety import completion
from test_queue import authenv, env  # noqa: F401

ROOT = Path(__file__).parents[1]


def digest(data):
    return hashlib.sha256(data).hexdigest()


def json_text(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def cases_for(prompts, blank):
    fixtures = {
        row["name"]: row["content"]
        for row in json.loads((ROOT / "tests/fixtures.json").read_bytes())
    }
    original = json.loads(fixtures["synthetic-0"])
    compact = json.loads(prompts["B"].splitlines()[-1])
    tomato = json.loads(fixtures["synthetic-3"])
    tomato.pop("excluded_items")
    tomato["shared_plate_or_portion_ambiguous"] = False
    tomato["food_items"][0].update(
        display_name="番茄炒鸡蛋",
        preparation="炒",
        visual_evidence="红番茄和炒蛋",
        portion={
            "group": "a",
            "region": "碗",
            "scope": "meal",
            "kind": "mixed",
            "size": "medium",
            "basis": "碗和盛装深度",
        },
    )
    missing = json.loads(fixtures["synthetic-0"])
    del missing["food_items"][0]["portion"]
    # The intended labels on fault injections describe fixtures, not recognition.
    real = (ROOT / "tests/fixtures/tomato-with-egg.jpg").read_bytes()
    multi = (ROOT / "ops/m3b1/synthetic-meal.jpg").read_bytes()
    return [
        (
            "tomato-with-egg",
            real,
            [["番茄炒鸡蛋", "西红柿炒鸡蛋"]],
            [json_text(tomato)] * 2,
            "stop",
            "succeeded",
        ),
        (
            "compact-example",
            multi,
            [["水饺"], ["蘸料"]],
            [json_text(original), json_text(compact)],
            "stop",
            "succeeded",
        ),
        ("unreliable", blank, [], [fixtures["unreliable"]] * 2, "stop", "succeeded"),
        ("clear-empty", blank, [], [fixtures["synthetic-4"]] * 2, "stop", "succeeded"),
        ("length", blank, [["水饺"]], [fixtures["truncated"]] * 2, "length", "failed"),
        (
            "invalid-json",
            blank,
            [["水饺"]],
            [fixtures["invalid"]] * 2,
            "stop",
            "failed",
        ),
        (
            "missing-portion",
            blank,
            [["水饺"]],
            [json_text(missing)] * 2,
            "stop",
            "succeeded",
        ),
        ("timeout", blank, [["水饺"]], [None, None], None, "delivery_uncertain"),
    ]


@pytest.mark.parametrize(
    "routing", ["AB", "AA", "BA"], ids=["paired", "same-prompt", "swapped-prompts"]
)
def test_recognition_prompt_ab_replay(
    env,  # noqa: F811
    tmp_path,
    caplog,
    baseline_food_system,
    monkeypatch,
    routing,
):
    frozen_b = (
        (ROOT / "tests/fixtures/recognition-prompt-ab-b-food-system.txt")
        .read_text(encoding="utf-8")
        .removesuffix("\n")
    )
    prompts = {"A": baseline_food_system, "B": frozen_b}
    expected_hashes = json.loads(
        (ROOT / "tests/fixtures/recognition-prompt-ab-sha256.json").read_bytes()
    )
    assert {arm: digest(prompt.encode("utf-8")) for arm, prompt in prompts.items()} == (
        expected_hashes
    )
    assert len(prompts["B"].encode()) < len(prompts["A"].encode())
    caplog.set_level(logging.INFO, logger="qingshi.worker")
    key = str(key_file(tmp_path))
    blank = base64.b64decode(payload()["image"]["base64"])
    report = {
        "mode": "offline",
        "cases": [],
        "submissions": [],
        "enqueued": [],
        "worker": [],
    }
    wire = {}
    cases = cases_for(prompts, blank)
    if routing != "AB":
        cases = cases[:1]
    for index, (case, jpeg, labels, contents, finish, expected) in enumerate(cases):
        sha = digest(jpeg)
        with Image.open(io.BytesIO(jpeg)) as picture:
            width, height = picture.size
        report["cases"].append(
            {
                "id": case,
                "sha256": sha,
                "width": width,
                "height": height,
                "labels": labels,
                "unreliableImage": case == "unreliable",
            }
        )
        bodies = {}
        for arm in "AB" if index % 2 == 0 else "BA":
            arm_index = "AB".index(arm)
            actual_arm = routing[arm_index]
            content = contents[arm_index]
            raw = completion("recognition")
            raw["choices"] = [
                {"finish_reason": finish, "message": {"content": content}}
            ]
            conn = FakeConnection(
                FakeResponse(200, [json_text(raw).encode()]),
                response_error=TimeoutError() if content is None else None,
            )
            provider = RealVisionProvider(
                env.queue.cfg.model_copy(update={"deepseek_key_file": key}),
                connection_factory=conn,
            )
            env.now[0] += 1
            body = payload()
            body["contract_version"] = "v1"
            body["intent"] = "initial"
            body["image"] = {
                "mime": "image/jpeg",
                "base64": base64.b64encode(jpeg).decode(),
                "sha256": sha,
            }
            operation = body["operation_id"]
            request_headers = headers(env.tokens) | {"Idempotency-Key": operation}
            post_start = monotonic_ns()
            with monkeypatch.context() as scoped:
                scoped.setitem(BUNDLE, "food_system", prompts[actual_arm])
                submitted = env.client.post(
                    "/v1/ai/recognitions", json=body, headers=request_headers
                )
            post_ack = monotonic_ns()
            assert submitted.status_code == 202
            request_id = submitted.json()["request_id"]
            # Read the committed enqueue independently of the response and Worker.
            with Session(env.engine) as db:
                enqueued = (
                    db.execute(
                        select(
                            AIRequest.operation_id, AIRequest.id.label("request_id")
                        ).where(
                            AIRequest.user_id == env.user,
                            AIRequest.kind == "recognition",
                            AIRequest.operation_id == operation,
                            AIRequest.state == "queued",
                        )
                    )
                    .mappings()
                    .one()
                )
            assert enqueued["request_id"] == request_id
            report["enqueued"].append(dict(enqueued))
            assert Worker(env.queue, provider).run_one()
            terminal = env.client.get(
                "/v1/ai/operations/" + operation, headers=headers(env.tokens)
            )
            terminal_read = monotonic_ns()
            assert terminal.status_code == 200
            result = terminal.json()
            assert result["request_id"] == request_id and result["state"] == expected
            report["submissions"].append(
                {
                    "caseId": case,
                    "arm": arm,
                    "operationId": operation,
                    "requestId": request_id,
                    "jpegSha256": sha,
                    "width": width,
                    "height": height,
                    "resultFrameMs": None,
                    "postStartedNs": post_start,
                    "postAcknowledgedNs": post_ack,
                    "terminalReadNs": terminal_read,
                }
            )
            worker_log = next(
                record
                for record in reversed(caplog.records)
                if record.name == "qingshi.worker"
            )
            event = json.loads(worker_log.getMessage())
            assert (
                event["event"] == "worker_finished"
                and event["request_id"] == request_id
            )
            assert event["settled"] and event["final_state"] == expected
            report["worker"].append(event | {"result": result["result"]})
            [(method, path, request_bytes, _)] = conn.sent
            assert (method, path) == ("POST", "/chat/completions")
            request_body = json.loads(request_bytes)
            prompt = request_body["messages"][0]["content"]
            assert prompt == prompts[actual_arm]
            prompt_hash = digest(prompt.encode("utf-8"))
            assert (
                event["food_system_sha256"]
                == prompt_hash
                == expected_hashes[actual_arm]
            )
            wire[arm] = {
                "systemChars": len(prompt),
                "systemBytes": len(prompt.encode()),
                "systemSha256": prompt_hash,
            }
            assert request_body["model"] == "deepseek-flash"
            assert (
                request_body["max_tokens"] == 2048 and request_body["stream"] is False
            )
            assert request_body["thinking"] == {"type": "disabled"}
            assert request_body["response_format"] == {"type": "json_object"}
            assert request_body["messages"][1]["content"][1]["image_url"]["url"] == (
                "data:image/jpeg;base64," + body["image"]["base64"]
            )
            request_body["messages"][0]["content"] = ""
            bodies[arm] = request_body
        assert bodies["A"] == bodies["B"]
        env.now[0] += (
            61  # Exercise both arms inside the same window without hitting admission limits.
        )
    report["wire"] = wire
    assert len({row["requestId"] for row in report["submissions"]}) == len(
        report["submissions"]
    )
    (tmp_path / f"recognition-prompt-{routing}.json").write_text(
        json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )


def test_runtime_prompt_change_keeps_frozen_probe_closed(tmp_path):
    state = tmp_path / "probe-state"
    state.mkdir(mode=0o700)
    options = defaults()
    with pytest.raises(ProbeStopped, match="manifest_mismatch"):
        run_once(state, **options)
    assert calls(options) == [0, 0]


def test_candidate_worker_sends_v2_prompt_once(
    env,  # noqa: F811
    tmp_path,
    caplog,
):
    caplog.set_level(logging.INFO, logger="qingshi.worker")
    content = json_text(
        {
            "format": "central-meal-v2",
            "meal_name": "鸡肉便当",
            "dishes": ["米饭", "鸡肉", "西兰花"],
            "grams": 440,
            "kcal": 560,
            "carbs_g": 72,
            "fat_g": 16,
            "protein_g": 32,
        }
    )
    raw = completion("recognition")
    raw["choices"] = [{"finish_reason": "stop", "message": {"content": content}}]
    conn = FakeConnection(FakeResponse(200, [json_text(raw).encode("utf-8")]))
    provider = RealVisionProvider(
        env.queue.cfg.model_copy(update={"deepseek_key_file": str(key_file(tmp_path))}),
        connection_factory=conn,
    )
    body = payload()
    operation = body["operation_id"]
    ack = env.client.post(
        "/v1/ai/recognitions",
        json=body,
        headers=headers(env.tokens)
        | {
            "Idempotency-Key": operation,
            "X-Qingshi-Recognition-Format": "central-meal-v2",
        },
    )
    assert ack.status_code == 202
    worker = Worker(env.queue, provider)
    assert worker.run_one()
    assert not worker.run_one()
    [(method, path, sent, _)] = conn.sent
    assert (method, path) == ("POST", "/chat/completions")
    request = json.loads(sent)
    expected = "b518191b649a7694034eadd4fee95270853945ccd28d06323256752d883d5a24"
    assert digest(request["messages"][0]["content"].encode("utf-8")) == expected
    assert "analysis" not in request["messages"][0]["content"]
    assert request["messages"][1]["content"][1]["image_url"]["url"] == (
        "data:image/jpeg;base64," + body["image"]["base64"]
    )
    assert (request["model"], request["max_tokens"], request["stream"]) == (
        "deepseek-flash",
        2048,
        False,
    )
    assert request["thinking"] == {"type": "disabled"}
    assert request["response_format"] == {"type": "json_object"}
    terminal = env.client.get(
        "/v1/ai/operations/" + operation, headers=headers(env.tokens)
    )
    assert terminal.status_code == 200
    result = terminal.json()
    assert result["request_id"] == ack.json()["request_id"]
    assert result["state"] == "succeeded" and result["result"]["content"] == content
    worker_events = (
        json.loads(row.getMessage())
        for row in caplog.records
        if row.name == "qingshi.worker"
    )
    [event] = [entry for entry in worker_events if entry.get("event") == "worker_finished"]
    assert event["request_id"] == result["request_id"]
    assert event["food_system_sha256"] == expected
