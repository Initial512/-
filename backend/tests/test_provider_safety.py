# ruff: noqa: F811
"""No upstream sockets. Complete wire, evidence, immutability and vault tests."""

import copy
import hashlib
import json
import os
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4
import pytest
from pydantic import SecretStr
from sqlalchemy import select, func, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from test_queue import env, submit, status, reservation  # noqa: F401
from test_auth import register_ai, login, ai, headers, authenv  # noqa: F401
from test_api import payload
from app.auth import Fault
from app.content_vault import ContentVault
from app.deepseek_provider import (
    DeepSeekProvider,
    FakeHTTPTransport,
    HTTPResponse,
    ProviderDisabled,
    ENDPOINT,
    MODEL,
)
from app.gateway_provider import FakeProvider, PinnedRecognitionBody, build_request
from app.provider import CENTRAL_MEAL_V2
from app.worker import Worker
from app.reconciliation import reconcile
from app.price_policy import add_candidate, reserve_candidate, POLICY
from app.db import (
    AIRequest,
    AIAttempt,
    AIPayload,
    AIResult,
    AIReservation,
    AIControl,
    CostLedger,
    CostAdjustment,
    ProviderPrice,
    BudgetAccount,
)


def completion(kind="recipe"):
    request = (
        PinnedRecognitionBody({}, {"version": CENTRAL_MEAL_V2})
        if kind == "recognition"
        else {}
    )
    raw = FakeProvider().execute(kind, request)
    raw["id"] = "synthetic-completion-id"
    raw["model"] = MODEL
    raw["usage"].update(
        {
            "prompt_cache_hit_tokens": 40,
            "prompt_cache_miss_tokens": 60,
            "prompt_tokens_details": {"cached_tokens": 40},
            "completion_tokens_details": {"reasoning_tokens": 0},
        }
    )
    return raw


def provider(raw=None, code=200):
    transport = FakeHTTPTransport(
        HTTPResponse(
            code, json.dumps(raw if raw is not None else completion()).encode()
        )
    )
    return DeepSeekProvider(transport), transport


def evidence(rid, actual=123, **kwargs):
    value = dict(
        request_id=rid,
        operation_id=str(uuid4()),
        actual=actual,
        operator="admin-synthetic",
        reason="billing_confirmed",
        evidence_kind="synthetic_fixture",
        evidence_ref="case:" + str(uuid4()),
        evidence_digest=hashlib.sha256(
            b"synthetic evidence, no upstream billing"
        ).hexdigest(),
    )
    return value | kwargs


def make_unknown(env):
    rid = submit(env)
    assert Worker(env.queue, FakeProvider("timeout")).run_one()
    assert reservation(env, rid)[0] == "unknown"
    return rid


@pytest.mark.parametrize("kind", ["recognition", "recipe"])
def test_locked_wire_contract_and_raw_nested_usage(env, kind):
    if kind == "recognition":
        data = payload()
        r = env.client.post(
            "/v1/ai/recognitions",
            json=data,
            headers=headers(env.tokens) | {"Idempotency-Key": data["operation_id"]},
        )
        assert r.status_code == 202
        rid = r.json()["request_id"]
    else:
        rid = submit(env)
    raw = completion(kind)
    p, t = provider(raw)
    assert Worker(env.queue, p).run_one()
    assert len(t.calls) == 1
    url, body, h, timeout = t.calls[0]
    assert url == ENDPOINT and body["model"] == MODEL and timeout == 60
    assert body["thinking"] == {"type": "disabled"} and body["stream"] is False
    assert body["max_tokens"] == (2048 if kind == "recognition" else 700)
    assert ("response_format" in body) == (kind == "recipe")
    result = status(env, rid)
    assert result.status_code == 200 and result.json()["state"] == "succeeded"
    assert "prompt_tokens_details" not in result.json()["result"]["usage"]
    with Session(env.engine) as db:
        assert db.get(AIResult, rid).raw_response == raw
    assert reservation(env, rid)[0] == "settled"


@pytest.mark.parametrize(
    "code,expected",
    [
        (400, "invalid"),
        (401, "auth"),
        (402, "balance"),
        (422, "invalid"),
        (429, "429"),
        (500, "5xx"),
        (503, "5xx"),
    ],
)
def test_http_errors_never_assume_free_or_retry(env, code, expected):
    rid = submit(env)
    p, t = provider({"error": {"message": "synthetic provider detail"}}, code)
    assert Worker(env.queue, p).run_one()
    state = status(env, rid).json()
    assert (
        state["state"] == "delivery_uncertain"
        and state["error_code"] == "provider_" + expected
    )
    assert reservation(env, rid)[0] == "unknown" and len(t.calls) == 1
    with Session(env.engine) as db:
        assert db.get(AIResult, rid).raw_response["http_status"] == code
        if code in (401, 402):
            assert not db.get(AIControl, "global").dispatch_enabled


@pytest.mark.parametrize(
    "error",
    [TimeoutError("not logged"), ConnectionError("not logged"), OSError("not logged")],
)
def test_transport_failure_is_uncertain(env, error):
    rid = submit(env)
    t = FakeHTTPTransport(error)
    p = DeepSeekProvider(t)
    assert Worker(env.queue, p).run_one()
    assert (
        status(env, rid).json()["state"] == "delivery_uncertain" and len(t.calls) == 1
    )
    assert not Worker(env.queue, p).run_one()
    assert len(t.calls) == 1 and reservation(env, rid)[0] == "unknown"


@pytest.mark.parametrize(
    "case",
    ["outer-json", "missing-choices", "missing-content", "blank", "length", "nan"],
)
def test_invalid_response_preserves_cost_and_raw(env, case):
    rid = submit(env)
    raw = completion()
    if case == "missing-choices":
        raw.pop("choices")
    if case == "missing-content":
        raw["choices"][0]["message"] = {}
    if case == "blank":
        raw["choices"][0]["message"]["content"] = "   "
    if case == "length":
        raw["choices"][0]["finish_reason"] = "length"
    wire = (
        b"{invalid outer json"
        if case == "outer-json"
        else b'{"usage":NaN}'
        if case == "nan"
        else json.dumps(raw).encode()
    )
    t = FakeHTTPTransport(HTTPResponse(200, wire))
    assert Worker(env.queue, DeepSeekProvider(t)).run_one()
    assert status(env, rid).json()["state"] == "failed"
    assert reservation(env, rid)[0] == (
        "unknown" if case in ("outer-json", "nan") else "settled"
    )
    with Session(env.engine) as db:
        saved = db.get(AIResult, rid).raw_response
        if case in ("outer-json", "nan"):
            assert saved["_raw_text"] == wire.decode()
        else:
            assert saved == raw


@pytest.mark.parametrize(
    "case",
    [
        "missing",
        "cache-missing",
        "total-bad",
        "negative",
        "bool",
        "nested-bad",
        "float",
    ],
)
def test_unverified_usage_stays_reserved_and_get_remains_valid(env, case):
    rid = submit(env)
    raw = completion()
    if case == "missing":
        raw.pop("usage")
    if case == "cache-missing":
        raw["usage"].pop("prompt_cache_hit_tokens")
    if case == "total-bad":
        raw["usage"]["total_tokens"] = 999
    if case == "negative":
        raw["usage"]["completion_tokens"] = -1
    if case == "bool":
        raw["usage"]["prompt_tokens"] = True
    if case == "float":
        raw["usage"]["prompt_tokens"] = 2.5
    if case == "nested-bad":
        raw["usage"]["prompt_tokens_details"]["cached_tokens"] = 99
    p, t = provider(raw)
    assert Worker(env.queue, p).run_one()
    assert status(env, rid).status_code == 200 and reservation(env, rid)[0] == "unknown"


def test_real_network_and_real_credentials_always_blocked_before_claim(env):
    rid = submit(env)
    with pytest.raises(ProviderDisabled):
        Worker(env.queue, DeepSeekProvider()).run_one()
    with pytest.raises(ProviderDisabled) as failure:
        DeepSeekProvider(api_key=SecretStr("SYNTHETIC-SECRET-DO-NOT-PRINT"))
    assert "SYNTHETIC-SECRET" not in str(failure.value)
    assert status(env, rid).json()["state"] == "queued"
    with Session(env.engine) as db:
        assert db.scalar(select(func.count()).select_from(AIAttempt)) == 0


@pytest.mark.parametrize(
    "field,value",
    [
        ("model", "arbitrary"),
        ("max_tokens", 99999),
        ("stream", True),
        ("thinking", {"type": "enabled"}),
        ("tools", []),
    ],
)
def test_provider_cannot_accept_arbitrary_controls(env, field, value):
    p, t = provider()
    body = build_request("recognition", payload())
    body[field] = value
    with pytest.raises(ValueError):
        p.execute("recognition", body)
    assert not t.calls


def test_no_external_images_or_replaced_system_prompt():
    p, t = provider()
    body = build_request("recognition", payload())
    bad = copy.deepcopy(body)
    bad["messages"][0]["content"] = "changed"
    with pytest.raises(ValueError):
        p.execute("recognition", bad)
    bad = copy.deepcopy(body)
    bad["messages"][1]["content"][1]["image_url"]["url"] = (
        "https://example.com/image.jpg"
    )
    with pytest.raises(ValueError):
        p.execute("recognition", bad)
    assert not t.calls


def test_candidate_price_immutable_and_not_dispatchable(env):
    with Session(env.engine) as db, db.begin():
        add_candidate(db)
    with Session(env.engine) as db:
        p = db.get(ProviderPrice, POLICY["price_version_candidate"])
        assert (
            p.currency == "USD"
            and p.unit == "USD_nanodollar"
            and p.input_cap is None
            and not p.synthetic
        )
    assert reserve_candidate() is None
    assert reserve_candidate(1000, 1, 2048) == (1000 + 1024) * 300 + 2048 * 1200
    with Session(env.engine) as db, db.begin():
        db.get(AIControl, "global").price_version = POLICY["price_version_candidate"]
    assert ai(env.client, env.tokens).status_code == 503
    for command in (
        "UPDATE provider_prices SET output=1",
        "DELETE FROM provider_prices",
    ):
        with Session(env.engine) as db, pytest.raises(SQLAlchemyError):
            db.execute(text(command))
            db.commit()


def test_evidence_required_zero_not_inferred(env):
    rid = make_unknown(env)
    for change in [{"actual": 0}, {"evidence_digest": "0" * 64}, {"reason": "guess"}]:
        with pytest.raises(ValueError):
            reconcile(env.queue, **evidence(rid, **change))
    assert reservation(env, rid)[0] == "unknown"
    reconcile(
        env.queue,
        **evidence(
            rid,
            actual=0,
            reason="verified_no_charge",
            evidence_kind="synthetic_no_charge",
        ),
    )
    assert reservation(env, rid) == ("settled", 8001400, 0)


def test_append_only_adjustments_idempotency_and_corrections(env):
    rid = make_unknown(env)
    with Session(env.engine) as db:
        original = [
            (r.id, r.event, r.amount)
            for r in db.scalars(select(CostLedger).where(CostLedger.request_id == rid))
        ]
    proof = evidence(rid)
    assert reconcile(env.queue, **proof) == proof["operation_id"]
    assert reconcile(env.queue, **proof) == proof["operation_id"]
    assert (
        reconcile(
            env.queue,
            **(
                proof
                | {
                    "request_id": rid.upper(),
                    "operation_id": proof["operation_id"].upper(),
                }
            ),
        )
        == proof["operation_id"]
    )
    with pytest.raises(Fault):
        reconcile(env.queue, **(proof | {"actual": 124}))
    reconcile(env.queue, **evidence(rid, actual=90, reason="correct_prior_amount"))
    with Session(env.engine) as db:
        assert [
            (r.id, r.event, r.amount)
            for r in db.scalars(select(CostLedger).where(CostLedger.request_id == rid))
        ] == original
        assert db.scalar(select(func.count()).select_from(CostAdjustment)) == 4
        assert db.get(BudgetAccount, "user:" + env.user).spent_amount == 90
        assert (
            db.get(AIRequest, rid).state == "delivery_uncertain"
            and db.get(AIRequest, rid).reconciled_at
        )
        assert db.scalar(select(func.count()).select_from(AIAttempt)) == 1
    for table in ("cost_ledger", "cost_adjustments", "ai_reconciliations"):
        for verb in ("UPDATE", "DELETE"):
            sql = (
                f"UPDATE {table} SET id=id"
                if verb == "UPDATE"
                else f"DELETE FROM {table}"
            )
            with Session(env.engine) as db, pytest.raises(SQLAlchemyError):
                db.execute(text(sql))
                db.commit()


def test_unknown_slots_recover_without_resending_original(env):
    a = make_unknown(env)
    other = login(env.auth, register_ai(env.auth))
    b = ai(env.client, other).json()["request_id"]
    assert Worker(env.queue, FakeProvider("disconnect")).run_one()
    third = login(env.auth, register_ai(env.auth))
    c = ai(env.client, third).json()["request_id"]
    # Finished unknowns stay held in the ledger but no longer occupy dispatch
    # slots; budgets and the unknown circuit breaker bound the exposure.
    fake = FakeProvider()
    assert Worker(env.queue, fake).run_one() and fake.calls == 1
    reconcile(env.queue, **evidence(a))
    assert status(env, c).status_code == 404
    with Session(env.engine) as db:
        assert (
            db.get(AIRequest, c).state == "succeeded"
            and db.get(AIRequest, a).state == "delivery_uncertain"
        )
        assert db.get(AIReservation, b).state == "unknown"
        assert (
            db.scalar(
                select(func.count())
                .select_from(AIAttempt)
                .where(AIAttempt.request_id == a)
            )
            == 1
        )


def test_adjustment_overrun_closes_dispatch(env):
    rid = make_unknown(env)
    reconcile(env.queue, **evidence(rid, actual=200_000_000))
    with Session(env.engine) as db:
        assert not db.get(AIControl, "global").dispatch_enabled
    assert ai(env.client, env.tokens).status_code == 503


def enable_vault(env, tmp_path):
    key = tmp_path / "content.key"
    key.write_bytes(os.urandom(32))
    key.chmod(0o600)
    env.queue.cfg.content_key_file = str(key)
    env.queue.vault = ContentVault(key)
    return key


def test_encrypted_payload_result_restart_and_wrong_key(env, tmp_path, caplog):
    key = enable_vault(env, tmp_path)
    body = payload()
    body["user_description"] = "PRIVATE-CONTENT-SENTINEL"
    r = env.client.post(
        "/v1/ai/recognitions",
        json=body,
        headers=headers(env.tokens) | {"Idempotency-Key": body["operation_id"]},
    )
    rid = r.json()["request_id"]
    with Session(env.engine) as db:
        wire = json.dumps(db.get(AIPayload, rid).body)
        assert (
            "PRIVATE-CONTENT" not in wire
            and body["image"]["base64"] not in wire
            and "_sealed" in wire
        )
    p, t = provider(completion("recognition"))
    assert Worker(env.queue, p).run_one()
    with Session(env.engine) as db:
        raw = db.get(AIResult, rid)
        assert (
            "meal_name" not in json.dumps(raw.raw_response) and "_sealed" in raw.result
        )
        ciphertext = copy.deepcopy(raw.result)
    from app.queue import Queue

    reopened = Queue(env.engine, env.queue.cfg, lambda: env.now[0])
    assert reopened.access(rid, env.user)["result"]["model"] == MODEL
    wrong = tmp_path / "wrong.key"
    wrong.write_bytes(os.urandom(32))
    wrong.chmod(0o600)
    with pytest.raises(Fault):
        ContentVault(wrong).open(ciphertext, rid + ":result")
    with pytest.raises(Fault):
        ContentVault(key).open(ciphertext, str(uuid4()) + ":result")
    assert "PRIVATE-CONTENT" not in caplog.text and "Bearer" not in caplog.text


def test_encrypted_result_expiry_and_user_deletion(env, tmp_path):
    enable_vault(env, tmp_path)
    rid = submit(env)
    assert Worker(env.queue).run_one()
    from test_auth import PASSWORD

    assert (
        env.client.request(
            "DELETE", "/v1/me", json={"password": PASSWORD}, headers=headers(env.tokens)
        ).status_code
        == 202
    )
    with Session(env.engine) as db:
        assert db.get(AIResult, rid) is None and db.get(AIPayload, rid) is None
        assert (
            db.get(AIRequest, rid) is not None
            and db.get(AIReservation, rid).state == "settled"
        )


def test_key_permissions_and_ciphertext_tamper(tmp_path):
    key = tmp_path / "key"
    key.write_bytes(os.urandom(32))
    key.chmod(0o644)
    with pytest.raises(ValueError):
        ContentVault(key)
    key.chmod(0o600)
    v = ContentVault(key)
    sealed = v.seal({"text": "synthetic"}, "a:payload")
    assert v.seal({"text": "synthetic"}, "a:payload") != sealed
    sealed["ciphertext"] = "AAAA"
    with pytest.raises(Fault):
        v.open(sealed, "a:payload")


def test_pg_concurrent_reconciliation_one_adjustment_pair(env):
    if env.engine.dialect.name != "postgresql":
        pytest.skip("PG lock concurrency required")
    rid = make_unknown(env)
    proof = evidence(rid)
    with ThreadPoolExecutor(max_workers=2) as pool:
        ids = list(pool.map(lambda _: reconcile(env.queue, **proof), range(2)))
    assert ids[0] == ids[1]
    with Session(env.engine) as db:
        assert db.scalar(select(func.count()).select_from(CostAdjustment)) == 2


FOOD_CASES = json.loads((Path(__file__).parent / "fixtures.json").read_text())
RECIPE_CASES = json.loads((Path(__file__).parent / "recipe-fixtures.json").read_text())


@pytest.mark.parametrize("case", FOOD_CASES, ids=lambda c: c["name"])
def test_fixed_food_responses_through_http_adapter(
    env, case, historical_recognition_admission
):
    body = payload()
    with historical_recognition_admission():
        r = env.client.post(
            "/v1/ai/recognitions",
            json=body,
            headers=headers(env.tokens) | {"Idempotency-Key": body["operation_id"]},
        )
    assert r.status_code == 202
    raw = completion("recognition")
    raw["choices"][0]["message"]["content"] = case["content"]
    raw["choices"][0]["finish_reason"] = case["finish_reason"]
    p, t = provider(raw)
    assert Worker(env.queue, p).run_one()
    result = status(env, r.json()["request_id"]).json()["result"]
    assert (
        result["content"] == case["content"]
        and result["finish_reason"] == case["finish_reason"]
    )


@pytest.mark.parametrize("case", RECIPE_CASES)
def test_fixed_recipes_through_http_adapter(env, case):
    rid = submit(env)
    raw = completion()
    raw["choices"][0]["message"]["content"] = case["content"]
    p, t = provider(raw)
    assert Worker(env.queue, p).run_one()
    assert status(env, rid).json()["result"]["content"] == case["content"]


def test_encrypted_retention_cleans_content_not_ledger(env, tmp_path):
    enable_vault(env, tmp_path)
    rid = submit(env)
    assert Worker(env.queue).run_one()
    env.now[0] += 604801
    env.queue.recover_and_clean()
    with Session(env.engine) as db:
        assert db.get(AIResult, rid) is None and db.get(AIPayload, rid) is None
        assert (
            db.get(AIRequest, rid) is not None
            and db.get(AIReservation, rid).actual == 140
        )
        assert db.scalar(select(func.count()).select_from(CostLedger)) == 6


def test_oversized_response_never_frees_unknown_cost(env):
    rid = submit(env)
    p = DeepSeekProvider(FakeHTTPTransport(HTTPResponse(200, b"x" * (1024 * 1024 + 1))))
    assert Worker(env.queue, p).run_one()
    assert reservation(env, rid)[0] == "unknown"


def test_cli_proof_artifact_integrity_and_permissions(tmp_path):
    from app.reconciliation import verify_evidence_artifact

    artifact = tmp_path / "synthetic-proof"
    data = b"synthetic final statement"
    digest = hashlib.sha256(data).hexdigest()
    with pytest.raises(ValueError):
        verify_evidence_artifact(artifact, digest)
    artifact.write_bytes(data)
    artifact.chmod(0o600)
    verify_evidence_artifact(artifact, digest)
    with pytest.raises(ValueError):
        verify_evidence_artifact(artifact, "f" * 64)
    artifact.chmod(0o644)
    with pytest.raises(ValueError):
        verify_evidence_artifact(artifact, digest)


def test_usage_extensions_cannot_leak_content_into_ledger(env, tmp_path):
    enable_vault(env, tmp_path)
    rid = submit(env)
    raw = completion()
    raw["usage"]["untrusted_debug"] = "PRIVATE-USAGE-EXTENSION-SENTINEL"
    p, t = provider(raw)
    assert Worker(env.queue, p).run_one()
    with Session(env.engine) as db:
        for event in db.scalars(select(CostLedger)):
            assert "PRIVATE-USAGE" not in json.dumps(event.usage)
        assert "PRIVATE-USAGE" not in json.dumps(db.get(AIResult, rid).raw_response)
