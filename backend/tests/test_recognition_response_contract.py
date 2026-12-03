"""Public recognition API, persistent queue and DeepSeek adapter with offline HTTPS."""

from contextlib import nullcontext
from hashlib import sha256
import json
from pathlib import Path
import shutil
import subprocess

import pytest
from sqlalchemy.orm import Session

from app import provider
from app.db import AIReservation, AIResult
from app.real_vision_provider import RealVisionProvider
from app.worker import Worker
from test_api import payload
from test_auth import headers
from test_m3b01 import FakeConnection, FakeResponse, key_file
from test_provider_safety import completion, enable_vault
from test_queue import authenv, env  # noqa: F401
from test_sync_central_meal import APP, ROOT, checkout_legacy_client


CAPABILITY = "X-Qingshi-Recognition-Format"
V2 = "central-meal-v2"
V2_MEAL = {
    "format": V2,
    "meal_name": "鸡肉便当",
    "dishes": ["米饭", "鸡肉", "西兰花"],
    "grams": 440,
    "kcal": 560,
    "carbs_g": 72,
    "fat_g": 16,
    "protein_g": 32,
}
DUMPLINGS_RAW = (
    Path(__file__).with_name("fixtures") / "central-meal-v2-dumplings-round3.json"
).read_text(encoding="utf-8")
DUMPLINGS = json.loads(DUMPLINGS_RAW)


def post(server, body, capability):
    request_headers = headers(server.tokens) | {"Idempotency-Key": body["operation_id"]}
    if capability is not None:
        request_headers[CAPABILITY] = capability
    return server.client.post("/v1/ai/recognitions", json=body, headers=request_headers)


def poll(server, body):
    response = server.client.get(
        "/v1/ai/operations/" + body["operation_id"], headers=headers(server.tokens)
    )
    assert response.status_code == 200
    return response.json()


def fake_upstream(server, tmp_path, content, *, finish_reason="stop"):
    raw = completion("recognition")
    raw["choices"][0]["finish_reason"] = finish_reason
    raw["choices"][0]["message"]["content"] = (
        content
        if isinstance(content, str)
        else json.dumps(content, ensure_ascii=False, separators=(",", ":"))
    )
    connection = FakeConnection(FakeResponse(200, [json.dumps(raw).encode()]))
    adapter = RealVisionProvider(
        server.queue.cfg.model_copy(
            update={"deepseek_key_file": str(key_file(tmp_path))}
        ),
        connection_factory=connection,
    )
    return adapter, connection


@pytest.mark.parametrize("capability", [None, "food_items", V2])
def test_new_recognition_always_uses_v2_through_lease_recovery(
    env,  # noqa: F811
    tmp_path,
    monkeypatch,
    capability,
):
    enable_vault(env, tmp_path)
    body = payload() | {"user_description": "  同一份便当  "}
    ack = post(env, body, capability)
    assert ack.status_code == 202
    assert ack.json()["prompt_version"] == V2
    assert ack.json()["state"] == "queued"
    rid = ack.json()["request_id"]
    expected_system = provider.CENTRAL_MEAL_V2_SYSTEM
    expected_user = provider.BUNDLE["food_user"] + "\n用户补充线索：同一份便当"
    assert env.queue.claim("worker-that-exited")[0] == rid
    env.now[0] += env.queue.cfg.lease_seconds + 1
    assert env.queue.recover_leases(limit=10)[0]
    monkeypatch.setitem(provider.BUNDLE, "food_user", "later shared user prompt")
    monkeypatch.setattr(provider, "CENTRAL_MEAL_V2_SYSTEM", "later v2 system")
    assert post(env, body, capability).json()["request_id"] == rid
    replay = post(env, body, None if capability == V2 else V2)
    assert replay.status_code == 202
    assert replay.json()["request_id"] == rid
    assert (
        post(env, body | {"user_description": "different"}, capability).status_code
        == 409
    )

    adapter, connection = fake_upstream(env, tmp_path, V2_MEAL)
    worker = Worker(env.queue, adapter)
    assert worker.run_one()
    assert not worker.run_one()
    [(method, path, raw, _)] = connection.sent
    assert (method, path) == ("POST", "/chat/completions")
    [system, photo] = json.loads(raw)["messages"]
    assert system["content"] == expected_system
    assert photo["content"][0]["text"] == expected_user
    terminal = poll(env, body)
    assert terminal["request_id"] == rid and terminal["state"] == "succeeded"
    assert terminal["prompt_version"] == V2
    assert json.loads(terminal["result"]["content"]) == V2_MEAL
    assert post(env, body, capability).json() == terminal


def test_v2_removes_legacy_analysis_from_polling_and_keeps_raw_provider_response(
    env,  # noqa: F811
    tmp_path,
):
    enable_vault(env, tmp_path)
    body = payload()
    ack = post(env, body, V2)
    assert ack.status_code == 202
    rid = ack.json()["request_id"]
    upstream = V2_MEAL | {"analysis": "米饭和菜分区摆放。"}
    adapter, connection = fake_upstream(env, tmp_path, upstream)
    worker = Worker(env.queue, adapter)
    assert worker.run_one()
    assert not worker.run_one()
    assert len(connection.sent) == 1
    terminal = poll(env, body)
    assert terminal["request_id"] == rid and terminal["state"] == "succeeded"
    assert json.loads(terminal["result"]["content"]) == V2_MEAL
    with Session(env.engine) as db:
        diagnostic = db.get(AIResult, rid)
        raw = env.queue.vault.open(diagnostic.raw_response, rid + ":raw")
        assert json.loads(raw["choices"][0]["message"]["content"]) == upstream


def test_v2_recovers_format_on_the_valid_no_meal_response(env, tmp_path):  # noqa: F811
    no_meal = {"meal_name": None, "unreliable_image": True}
    body = payload()
    assert post(env, body, V2).status_code == 202
    adapter, connection = fake_upstream(env, tmp_path, no_meal)
    worker = Worker(env.queue, adapter)
    assert worker.run_one() and not worker.run_one()
    result = poll(env, body)
    assert result["state"] == "succeeded"
    assert json.loads(result["result"]["content"]) == {"format": V2} | no_meal
    assert len(connection.sent) == 1


@pytest.mark.parametrize(
    "capability, provider_content", [(None, V2_MEAL), (V2, {"food_items": []})]
)
@pytest.mark.parametrize("finish_reason", ["stop", "length"])
def test_recognition_does_not_deliver_a_different_response_contract(
    env,  # noqa: F811
    tmp_path,
    capability,
    provider_content,
    finish_reason,
    historical_recognition_admission,
):
    body = payload()
    with historical_recognition_admission() if capability is None else nullcontext():
        assert post(env, body, capability).status_code == 202
    adapter, connection = fake_upstream(
        env, tmp_path, provider_content, finish_reason=finish_reason
    )
    worker = Worker(env.queue, adapter)
    assert worker.run_one()
    assert not worker.run_one()
    assert len(connection.sent) == 1
    result = poll(env, body)
    assert (result["state"], result["error_code"], result["result"]) == (
        "failed",
        "response_parse",
        None,
    )


@pytest.mark.parametrize(
    "capability", [None, V2], ids=["legacy-receives-v2", "v2-receives-food-items"]
)
def test_truncated_cross_contract_has_no_public_result(
    env,  # noqa: F811
    tmp_path,
    capability,
    historical_recognition_admission,
):
    enable_vault(env, tmp_path)
    wrong_shape = (
        V2_MEAL if capability is None else {"food_items": [{"display_name": "米饭"}]}
    )
    text = json.dumps(wrong_shape, ensure_ascii=False, separators=(",", ":"))
    fragment = text[:-2]
    with pytest.raises(json.JSONDecodeError):
        json.loads(fragment)
    body = payload()
    with historical_recognition_admission() if capability is None else nullcontext():
        ack = post(env, body, capability)
    assert ack.status_code == 202
    rid = ack.json()["request_id"]
    adapter, connection = fake_upstream(env, tmp_path, fragment, finish_reason="length")
    worker = Worker(env.queue, adapter)
    assert worker.run_one()
    assert not worker.run_one()
    assert len(connection.sent) == 1
    result = poll(env, body)
    with Session(env.engine) as db:
        diagnostic = db.get(AIResult, rid)
        raw = env.queue.vault.open(diagnostic.raw_response, rid + ":raw")
        choice = raw["choices"][0]
        assert choice["finish_reason"] == "length"
        assert choice["message"]["content"] == fragment
        assert diagnostic.validation_status == "response_parse"
        budget = db.get(AIReservation, rid)
        assert budget.state == "settled" and budget.actual == 140
        print(
            json.dumps(
                {
                    "capability": capability,
                    "operation_id": body["operation_id"],
                    "request_id": rid,
                    "provider_posts": len(connection.sent),
                    "public_result": result,
                    "diagnostic_choice": choice,
                    "reservation": budget.state,
                    "actual_xts": int(budget.actual),
                },
                ensure_ascii=False,
            )
        )
    assert (result["state"], result["error_code"], result["result"]) == (
        "failed",
        "response_parse",
        None,
    )


@pytest.mark.parametrize(
    "uses_v2, upstream, finish_reason, expected_kcal",
    [
        pytest.param(False, None, "stop", 195, id="legacy-installed-client"),
        pytest.param(True, V2_MEAL, "stop", 560, id="v2-client"),
        pytest.param(True, DUMPLINGS_RAW, "stop", 420, id="v2-recovered-dumplings"),
        pytest.param(
            True,
            DUMPLINGS | {"format": "central-meal-v1"},
            "stop",
            None,
            id="v2-explicit-wrong-format",
        ),
        pytest.param(
            True,
            DUMPLINGS | {"format": None},
            "stop",
            None,
            id="v2-null-format",
        ),
        pytest.param(True, DUMPLINGS_RAW[:-1], "length", None, id="v2-truncated"),
        pytest.param(True, DUMPLINGS_RAW, "length", None, id="v2-length-complete"),
        pytest.param(
            True,
            {k: v for k, v in DUMPLINGS.items() if k != "fat_g"},
            "stop",
            None,
            id="v2-missing-nutrition",
        ),
        pytest.param(
            True,
            DUMPLINGS | {"dishes": "饺子"},
            "stop",
            None,
            id="v2-invalid-dishes",
        ),
        pytest.param(
            True,
            DUMPLINGS | {"kcal": 1200},
            "stop",
            None,
            id="v2-inconsistent-macros",
        ),
        pytest.param(False, DUMPLINGS_RAW, "stop", None, id="legacy-unmarked-v2"),
    ],
)
def test_managed_recognition_clients_submit_poll_and_write_nutrition(
    env,  # noqa: F811
    tmp_path,
    request,
    uses_v2,
    upstream,
    finish_reason,
    expected_kcal,
    historical_recognition_admission,
):
    scenario = APP / "__tests__/helpers/managedRecognitionScenario.mjs"
    if not scenario.is_file() or not shutil.which("node"):
        pytest.skip("requires the app checkout and Node")
    checkout = APP if uses_v2 else checkout_legacy_client(tmp_path)
    jpeg = ROOT / "backend/tests/fixtures/tomato-with-egg.jpg"
    enable_vault(env, tmp_path)
    terminal = queued = local = conn = selected = body = None
    posts = []
    with (tmp_path / "client-stderr.txt").open("w+", encoding="utf-8") as errors:
        client = subprocess.Popen(
            [
                "node",
                "--disable-warning=ExperimentalWarning",
                "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
                "--import",
                str(APP / "__tests__/helpers/externalNetworkGuard.cjs"),
                str(scenario),
                str(checkout),
                str(jpeg),
            ],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=errors,
            text=True,
            cwd=ROOT,
        )
        try:
            for line in client.stdout:
                message = json.loads(line)
                if message["event"] == "ready":
                    selected = (
                        message["legacyContent"] if upstream is None else upstream
                    )
                    if not isinstance(selected, str):
                        selected = json.dumps(
                            selected, ensure_ascii=False, separators=(",", ":")
                        )
                    continue
                if message["event"] == "complete":
                    local = message
                    break
                assert message["event"] == "http"
                if message["method"] == "POST":
                    body = json.loads(message["body"])
                    posts.append(body["operation_id"])
                    assert message["path"] == "/v1/ai/recognitions"
                    assert message["operation"] == body["operation_id"]
                    assert message["capability"] == (V2 if uses_v2 else None)
                    assert (
                        body["image"]["sha256"] == sha256(jpeg.read_bytes()).hexdigest()
                    )
                    with (
                        historical_recognition_admission()
                        if not uses_v2
                        else nullcontext()
                    ):
                        response = post(env, body, message["capability"])
                    assert response.status_code == 202
                    queued = response.json()
                    adapter, conn = fake_upstream(
                        env, tmp_path, selected, finish_reason=finish_reason
                    )
                    worker = Worker(env.queue, adapter)
                    assert worker.run_one()
                    assert not worker.run_one()
                else:
                    assert message["method"] == "GET"
                    assert message["path"] == "/v1/ai/operations/" + posts[0]
                    assert message["capability"] is None
                    response = env.client.get(
                        message["path"], headers=headers(env.tokens)
                    )
                    assert response.status_code == 200
                    terminal = response.json()
                client.stdin.write(
                    json.dumps(
                        {"status": response.status_code, "payload": response.json()}
                    )
                    + "\n"
                )
                client.stdin.flush()
            client.stdin.close()
            assert client.wait(timeout=10) == 0
        finally:
            if client.poll() is None:
                client.kill()
                client.wait(timeout=5)
        if local is None:
            errors.seek(0)
            pytest.fail(errors.read() or "client returned no SQLite result")

    assert len(posts) == 1
    assert post(env, body, V2 if uses_v2 else None).json() == terminal
    assert poll(env, body) == terminal
    assert not worker.run_one()
    assert len(conn.sent) == 1
    [(_, _, sent, _)] = conn.sent
    wire = json.loads(sent)
    assert {
        "model": wire["model"],
        "thinking": wire["thinking"],
        "max_tokens": wire["max_tokens"],
    } == {
        "model": "deepseek-flash",
        "thinking": {"type": "disabled"},
        "max_tokens": 2048,
    }
    assert terminal["request_id"] == queued["request_id"]
    assert (
        terminal["prompt_version"]
        == queued["prompt_version"]
        == (V2 if uses_v2 else "food-portion-v8")
    )
    rid = terminal["request_id"]
    with Session(env.engine) as db:
        diagnostic = db.get(AIResult, rid)
        raw = env.queue.vault.open(diagnostic.raw_response, rid + ":raw")
    expected_raw = completion("recognition")
    expected_raw["choices"][0]["message"]["content"] = selected
    expected_raw["choices"][0]["finish_reason"] = finish_reason
    assert raw == expected_raw

    delivered = terminal["result"]
    print(
        json.dumps(
            {
                "case": request.node.callspec.id,
                "client": "v2" if uses_v2 else "legacy",
                "capability": V2 if uses_v2 else None,
                "operation_id": posts[0],
                "request_id": terminal["request_id"],
                "prompt_version": terminal["prompt_version"],
                "prompt_sha256": sha256(
                    wire["messages"][0]["content"].encode()
                ).hexdigest(),
                "submit_count": len(posts),
                "provider_post_count": len(conn.sent),
                "operation_replay_same": True,
                "terminal_state": terminal["state"],
                "terminal_error_code": terminal["error_code"],
                "terminal_content": delivered["content"] if delivered else None,
                "raw_provider_choice": raw["choices"][0],
                "raw_response_preserved": True,
                "sqlite": local,
            },
            ensure_ascii=False,
        )
    )
    if expected_kcal is None:
        assert (terminal["state"], terminal["error_code"], delivered) == (
            "failed",
            "response_parse",
            None,
        )
        assert local["completed"] == local["items"] == 0
        assert local.get("kcal") is None and local.get("dayKcal") in (None, 0)
        assert local["centralMeal"] is None
    else:
        assert terminal["state"] == "succeeded"
        expected = json.loads(selected)
        if uses_v2:
            expected = {"format": V2} | expected
            assert local["centralMeal"] == {"dishes": expected["dishes"]}
            assert local["meal"] == [expected["meal_name"]]
        else:
            assert local["centralMeal"] is None
        assert json.loads(delivered["content"]) == expected
        assert local["completed"] == local["items"] == 1
        assert local["kcal"] == local["dayKcal"] == expected_kcal
