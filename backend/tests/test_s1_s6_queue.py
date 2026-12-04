"""Batch-3 S1/S6 regressions: control-lock modes, pre-lock payload work, and the
safety invariants they must not weaken. Offline only: FakeProvider / fake HTTP,
synthetic images, isolated database (PG-only cases skip on SQLite)."""

import base64
import hashlib
import io
import json
import logging
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import delete, event, func, select, text
from sqlalchemy.orm import Session

from app import send_limits
from app.ai_admin import stop_dispatch
from app.auth import Fault
from app.auth_schemas import CURRENT_AGREEMENTS, LEGACY_AGREEMENTS
from app.db import (
    AccountAgreement,
    AIAttempt,
    AIControl,
    AIPayload,
    AIRequest,
    AIReservation,
    AISendConsumption,
    BudgetAccount,
    CostLedger,
)
from app.deepseek_provider import prepare_body
from app.gateway_provider import FakeProvider, build_request
from app.provider import BUNDLE, CENTRAL_MEAL_V2, CENTRAL_MEAL_V2_SYSTEM
from app.queue import JPEG_PAYLOAD, PreparedPayload
from app.schemas import Recognition
from app.worker import Worker
from test_api import payload
from test_auth import PASSWORD, ai, authenv, headers, login, register, register_ai  # noqa: F401
from test_provider_safety import completion, enable_vault
from test_queue import env, pg_only, reservation, status  # noqa: F401
from test_real_send_limits import paid  # noqa: F401
from test_real_ai_continuous import run, sends, write_policy


def post_recognition(client, tokens, body=None):
    body = body or payload()
    r = client.post(
        "/v1/ai/recognitions",
        json=body,
        headers=headers(tokens) | {"Idempotency-Key": body["operation_id"]},
    )
    return r, body


def count(env, model, **where):  # noqa: F811
    with Session(env.engine) as db:
        q = select(func.count()).select_from(model)
        for k, v in where.items():
            q = q.where(getattr(model, k) == v)
        return db.scalar(q)


def budget_snapshot(env):  # noqa: F811
    with Session(env.engine) as db:
        return {
            row.id: (row.reserved_amount, row.spent_amount)
            for row in db.scalars(select(BudgetAccount))
        }


def jpeg(side=8, fmt="JPEG"):
    out = io.BytesIO()
    Image.new("RGB", (side, side), (120, 80, 40)).save(out, fmt)
    return out.getvalue()


class Recorder(FakeProvider):
    def __init__(self, *a, **kw):
        super().__init__(*a, **kw)
        self.requests = []

    def execute(self, kind, request):
        self.requests.append(request)
        return super().execute(kind, request)


# ---- 1/2/3: concurrent creation, idempotency, conflicts ---------------------


def test_pg_20_enqueues_keep_ledger_consistent(env, tmp_path):  # noqa: F811
    pg_only(env)
    enable_vault(env, tmp_path)
    tokens = [login(env.auth, register_ai(env.auth)) for _ in range(20)]

    def submit(tok):
        with TestClient(env.app) as c:
            return post_recognition(c, tok)[0]

    with ThreadPoolExecutor(max_workers=4) as pool:
        responses = list(pool.map(submit, tokens))
    assert [r.status_code for r in responses] == [202] * 20
    ids = {r.json()["request_id"] for r in responses}
    assert len(ids) == 20
    with Session(env.engine) as db:
        rows = db.scalars(select(AIRequest).where(AIRequest.id.in_(ids))).all()
        assert {r.state for r in rows} == {"queued"}
        assert len({r.user_id for r in rows}) == 20
        res = db.scalars(select(AIReservation)).all()
        assert len(res) == 20 and {r.state for r in res} == {"held"}
        assert db.scalar(select(func.count()).select_from(CostLedger)) == 40
        held = sum(r.amount for r in res)
        assert db.get(BudgetAccount, "global").reserved_amount == held
        for r in res:
            assert db.get(BudgetAccount, r.user_budget_id).reserved_amount == r.amount
        stored = db.execute(select(AIPayload.body, AIPayload.image)).all()
        assert len(stored) == 20
        assert all(b["_sealed"] == JPEG_PAYLOAD and i for b, i in stored)
    worker = Worker(env.queue, FakeProvider())
    assert sum(worker.run_one() for _ in range(25)) == 20
    with Session(env.engine) as db:
        assert db.get(BudgetAccount, "global").reserved_amount == 0
        assert count(env, AIRequest, state="succeeded") == 20
        assert db.scalar(select(func.count()).select_from(AIPayload)) == 0


def test_pg_same_operation_20_replays_then_conflicting_payload(env):  # noqa: F811
    pg_only(env)
    body = payload()

    sample = Recognition.model_validate(body)
    start = threading.Barrier(4, timeout=5)

    def replay(position):
        if position < 4:
            start.wait()
        return env.queue.enqueue(sample, "recognition", env.user, body["operation_id"])

    with ThreadPoolExecutor(max_workers=4) as pool:
        responses = list(pool.map(replay, range(20)))
    assert len({r["request_id"] for r in responses}) == 1
    other = body | {"user_description": "different content"}
    r, _ = post_recognition(env.client, env.tokens, other)
    assert r.status_code == 409 and r.json()["error"]["code"] == "idempotency_conflict"
    assert count(env, AIRequest) == count(env, AIPayload) == 1
    assert count(env, CostLedger) == 2


def test_idempotency_digest_formula_and_replay_unchanged(env):  # noqa: F811
    r, body = post_recognition(env.client, env.tokens)
    rid = r.json()["request_id"]
    dumped = Recognition.model_validate(body).model_dump(mode="json")
    expected = hashlib.sha256(
        ("recognition" + CENTRAL_MEAL_V2 + json.dumps(dumped, sort_keys=True)).encode()
    ).hexdigest()
    with Session(env.engine) as db:
        assert db.get(AIRequest, rid).payload_hash == expected
    again, _ = post_recognition(env.client, env.tokens, body)
    assert again.status_code == 202 and again.json()["request_id"] == rid


@pytest.mark.parametrize("kind", ["recognition", "recipe"])
@pytest.mark.parametrize("receipt", ["missing", "legacy", "current"])
def test_new_ai_tasks_require_current_agreement_receipt(env, kind, receipt):  # noqa: F811
    versions = {
        "missing": None,
        "legacy": LEGACY_AGREEMENTS,
        "current": CURRENT_AGREEMENTS,
    }[receipt]
    tokens = login(env.auth, register(env.auth, agreements=versions))
    body = payload() if kind == "recognition" else None
    operation_id = body["operation_id"] if body else str(uuid4())
    before = tuple(
        count(env, model) for model in (AIRequest, AIPayload, AIReservation, CostLedger)
    )
    budgets_before = budget_snapshot(env)

    if kind == "recognition":
        response = post_recognition(env.client, tokens, body)[0]
    else:
        response = ai(env.client, tokens, operation_id)

    if receipt == "current":
        assert response.status_code == 202, response.text
        after = tuple(
            count(env, model)
            for model in (AIRequest, AIPayload, AIReservation, CostLedger)
        )
        assert after == tuple(value + delta for value, delta in zip(before, (1, 1, 1, 2)))
        return

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "agreements_required"
    after = tuple(
        count(env, model) for model in (AIRequest, AIPayload, AIReservation, CostLedger)
    )
    assert after == before
    assert budget_snapshot(env) == budgets_before


@pytest.mark.parametrize("kind", ["recognition", "recipe"])
def test_existing_task_query_replay_and_settlement_survive_agreement_changes(env, kind):  # noqa: F811
    body = payload() if kind == "recognition" else None
    operation_id = body["operation_id"] if body else str(uuid4())
    if kind == "recognition":
        created = post_recognition(env.client, env.tokens, body)[0]
    else:
        created = ai(env.client, env.tokens, operation_id)
    assert created.status_code == 202, created.text
    request_id = created.json()["request_id"]
    assert status(env, request_id).status_code == 200
    before = tuple(
        count(env, model) for model in (AIRequest, AIPayload, AIReservation, CostLedger)
    )
    budgets_before = budget_snapshot(env)

    with Session(env.engine) as db, db.begin():
        db.execute(delete(AccountAgreement).where(AccountAgreement.user_id == env.user))

    if kind == "recognition":
        replayed = post_recognition(env.client, env.tokens, body)[0]
    else:
        replayed = ai(env.client, env.tokens, operation_id)
    assert replayed.status_code == 202, replayed.text
    assert replayed.json()["request_id"] == request_id
    assert status(env, request_id).status_code == 200
    after = tuple(
        count(env, model) for model in (AIRequest, AIPayload, AIReservation, CostLedger)
    )
    assert after == before
    assert budget_snapshot(env) == budgets_before

    fake = FakeProvider()
    assert Worker(env.queue, fake).run_one()
    assert fake.calls == 1
    assert status(env, request_id).json()["state"] == "succeeded"
    assert reservation(env, request_id)[0] == "settled"


# ---- refusals roll back the pre-lock payload write ---------------------------


@pytest.mark.parametrize("refusal", ["stopped", "budget", "rate", "rate_and_stopped"])
def test_refused_enqueue_persists_nothing(env, refusal):  # noqa: F811
    if refusal.startswith("rate"):
        env.queue.cfg.ai_creates_per_minute = 1
        assert post_recognition(env.client, env.tokens)[0].status_code == 202
    if refusal == "budget":
        with Session(env.engine) as db, db.begin():
            db.get(BudgetAccount, "user:" + env.user).limit_amount = 1
    if refusal in {"stopped", "rate_and_stopped"}:
        stop_dispatch(env.engine)
    before = count(env, AIRequest), count(env, AIPayload), count(env, CostLedger)
    r, _ = post_recognition(env.client, env.tokens)
    expected = {
        "stopped": (503, "dispatch_disabled"),
        "budget": (429, "budget_exhausted"),
        "rate": (429, "rate_limited"),
        # Original precedence: the switch is reported before the rate limit.
        "rate_and_stopped": (503, "dispatch_disabled"),
    }[refusal]
    assert (r.status_code, r.json()["error"]["code"]) == expected
    after = count(env, AIRequest), count(env, AIPayload), count(env, CostLedger)
    assert after == before


# ---- 6: stop vs worker gates; SHARE semantics ------------------------------


def test_pg_stop_waits_for_share_gate_then_blocks_claim(env):  # noqa: F811
    pg_only(env)
    post_recognition(env.client, env.tokens)
    done = threading.Event()
    with Session(env.engine) as db, db.begin():
        env.queue.control(db, enabled=True, share=True)
        t = threading.Thread(target=lambda: (stop_dispatch(env.engine), done.set()))
        t.start()
        assert not done.wait(0.5)  # the writer waits for the SHARE reader
    t.join(10)
    assert done.is_set()
    with pytest.raises(Fault, match="dispatch_disabled"):
        env.queue.claim("w")
    with pytest.raises(Fault, match="dispatch_disabled"):
        env.queue.check_dispatch()
    assert count(env, AIAttempt) == 0


def test_pg_share_gates_do_not_wait_for_each_other_but_wait_for_writers(env):  # noqa: F811
    pg_only(env)
    rid = post_recognition(env.client, env.tokens)[0].json()["request_id"]
    with Session(env.engine) as db, db.begin():
        env.queue.control(db, enabled=True, share=True)
        with ThreadPoolExecutor(1) as pool:
            claim = pool.submit(env.queue.claim, "a").result(timeout=5)
    assert claim[0] == rid
    pool = ThreadPoolExecutor(1)
    try:
        with Session(env.engine) as db, db.begin():
            env.queue.control(db)  # FOR UPDATE writer-mode holder
            hb = pool.submit(env.queue.heartbeat, *claim, "a")
            time.sleep(0.4)
            assert not hb.done()
        assert hb.result(timeout=10) is False  # queued, not dispatching: no renewal
    finally:
        pool.shutdown(wait=True)


def test_share_control_lock_is_never_upgraded(env):  # noqa: F811
    with Session(env.engine) as db:
        with db.begin():
            env.queue.control(db, share=True)
            env.queue.control(db, share=True)
            with pytest.raises(RuntimeError, match="cannot be upgraded"):
                env.queue.control(db)
        with db.begin():  # a new transaction starts unlocked
            env.queue.control(db)
            env.queue.control(db, share=True)  # UPDATE already covers SHARE
            env.queue.control(db)


def test_share_upgrade_guard_holds_without_explicit_begin(env):  # noqa: F811
    """T0 P3-1: before autobegin get_transaction() is None; the guard must key
    on the real (autobegun) transaction, not on None."""
    with Session(env.engine) as db:
        assert db.get_transaction() is None
        env.queue.control(db, share=True)
        with pytest.raises(RuntimeError, match="cannot be upgraded"):
            env.queue.control(db)
        db.rollback()
        env.queue.control(db)  # next transaction starts unlocked


def test_stop_between_claim_and_dispatch_never_marks_send(env):  # noqa: F811
    rid = post_recognition(env.client, env.tokens)[0].json()["request_id"]
    claim = env.queue.claim("w")
    stop_dispatch(env.engine)
    with pytest.raises(Fault, match="dispatch_disabled"):
        env.queue.dispatch(*claim, "w")
    assert count(env, AIAttempt) == 0
    assert status(env, rid).json()["state"] == "queued"
    assert reservation(env, rid)[0] == "held"


def test_stop_after_send_boundary_blocks_provider(env):  # noqa: F811
    post_recognition(env.client, env.tokens)
    provider = FakeProvider()

    def hook(point):
        if point == "dispatch_marked":
            stop_dispatch(env.engine)

    with pytest.raises(Fault, match="dispatch_disabled"):
        Worker(env.queue, provider).run_one(hook)
    assert provider.calls == 0


# ---- 7: binding / policy under SHARE gates ----------------------------------


def test_binding_change_blocks_share_gates(env):  # noqa: F811
    post_recognition(env.client, env.tokens)
    claim = env.queue.claim("w")
    assert env.queue.dispatch(*claim, "w")
    with open(env.queue.cfg.dispatch_marker_file, "w") as marker:
        marker.write(str(uuid4()))
    for call in (
        lambda: env.queue.heartbeat(*claim, "w"),
        lambda: env.queue.check_dispatch(*claim, "w"),
        lambda: env.queue.claim("other"),
    ):
        with pytest.raises(Fault, match="dispatch_isolated"):
            call()


def test_policy_expiry_between_claim_and_dispatch_refuses_send(paid):  # noqa: F811
    env = paid  # noqa: F811
    sends(env, "recognition", 2)
    post_recognition(env.client, env.tokens)
    claim = env.queue.claim("w")
    write_policy(env.queue.cfg, env.tmp, env.now[0], expires_at=env.now[0])
    with pytest.raises(Fault, match="real_ai_disabled"):
        env.queue.dispatch(*claim, "w")
    with pytest.raises(Fault, match="real_ai_disabled"):
        env.queue.check_dispatch()
    assert count(env, AISendConsumption) == 0 and count(env, AIAttempt) == 0


def test_last_send_slot_consumed_once_with_prepared_payload(paid):  # noqa: F811
    env = paid  # noqa: F811
    sends(env, "recognition", 1)
    rids = []
    for _ in range(2):
        tok = login(env.auth, register_ai(env.auth))
        r, _ = post_recognition(env.client, tok)
        if r.status_code == 202:
            rids.append(r.json()["request_id"])
    ok, conn = run(env, completion("recognition"))
    assert ok and len(conn.sent) == 1
    ok, conn2 = run(env, completion("recognition"))
    assert not ok and conn2.sent == []
    assert count(env, AISendConsumption) == 1


# ---- 8/9/10: lease, cancel race, uncertain never resent ---------------------


def test_pg_cancel_dispatch_race_outcomes_are_consistent(env):  # noqa: F811
    pg_only(env)
    env.queue.cfg.ai_creates_per_minute = 100
    for _ in range(8):
        # Fresh owner and clock each round: an uncertain request keeps its user
        # and global slot for one lease period.
        env.now[0] += env.queue.cfg.lease_seconds + 1
        tokens = login(env.auth, register_ai(env.auth))
        rid = post_recognition(env.client, tokens)[0].json()["request_id"]
        claim = env.queue.claim("w")
        assert claim[0] == rid
        barrier = threading.Barrier(2, timeout=10)

        def cancel():
            barrier.wait()
            with TestClient(env.app) as c:
                return c.post(
                    "/v1/ai/requests/" + rid + "/cancel", headers=headers(tokens)
                ).status_code

        def dispatch():
            barrier.wait()
            return env.queue.dispatch(*claim, "w")

        with ThreadPoolExecutor(2) as pool:
            c, d = pool.submit(cancel), pool.submit(dispatch)
            assert c.result() == 200
            work = d.result()
        state = env.client.get("/v1/ai/requests/" + rid, headers=headers(tokens)).json()
        res_state = reservation(env, rid)[0]
        attempts = count(env, AIAttempt, request_id=rid)
        if work is None:
            assert (state["state"], res_state, attempts) == ("cancelled", "released", 0)
        else:
            assert state["state"] == "cancelled"
            assert state["error_code"] == "user_cancel_pending"
            assert (res_state, attempts) == ("held", 1)
            assert not env.queue.check_dispatch(*claim, "w")
            assert env.queue.abort_unsent(*claim, "w")
            assert reservation(env, rid)[0] == "released"


def test_expired_lease_after_dispatch_is_never_resent(env):  # noqa: F811
    rid = post_recognition(env.client, env.tokens)[0].json()["request_id"]
    claim = env.queue.claim("dead")
    assert env.queue.dispatch(*claim, "dead")
    env.now[0] += env.queue.cfg.lease_seconds + 1
    env.queue.recover_and_clean()
    provider = FakeProvider()
    assert not Worker(env.queue, provider).run_one()
    assert provider.calls == 0
    s = status(env, rid).json()
    assert (s["state"], s["error_code"]) == (
        "delivery_uncertain",
        "lease_expired_uncertain",
    )
    assert reservation(env, rid)[0] == "unknown"
    assert not env.queue.finish(
        *claim, "dead", raw=completion("recognition")
    )


# ---- S6 pre-lock payload work ------------------------------------------------


def test_corrupt_payload_fails_closed_without_side_effects(env, tmp_path):  # noqa: F811
    enable_vault(env, tmp_path)
    rid = post_recognition(env.client, env.tokens)[0].json()["request_id"]
    with Session(env.engine) as db, db.begin():
        row = db.get(AIPayload, rid)
        body = dict(row.body)
        fields = dict(body["fields"])
        raw = bytearray(base64.b64decode(fields["ciphertext"]))
        raw[0] ^= 1
        fields["ciphertext"] = base64.b64encode(bytes(raw)).decode()
        row.body = body | {"fields": fields}
    claim = env.queue.claim("w")
    with pytest.raises(Fault, match="content_unavailable"):
        env.queue.dispatch(*claim, "w")
    assert count(env, AIAttempt) == 0
    assert status(env, rid).json()["state"] == "queued"
    assert reservation(env, rid)[0] == "held"


def test_stale_prepared_payload_never_bypasses_locked_checks(env, monkeypatch):  # noqa: F811
    rid = post_recognition(env.client, env.tokens)[0].json()["request_id"]
    claim = env.queue.claim("w")
    prepared = env.queue.prepare_dispatch(rid)
    assert prepared is not None and prepared.kind == "recognition"
    with Session(env.engine) as db, db.begin():  # e.g. cleanup removed it
        db.get(AIPayload, rid).expires_at = env.now[0] - 1
    monkeypatch.setattr(env.queue, "prepare_dispatch", lambda *_a: prepared)
    assert env.queue.dispatch(*claim, "w") is None
    assert status(env, rid).json()["state"] == "cancelled"
    assert reservation(env, rid)[0] == "released"


def test_prepared_kind_mismatch_falls_back_to_locked_decrypt(env, monkeypatch):  # noqa: F811
    rid = post_recognition(env.client, env.tokens)[0].json()["request_id"]
    claim = env.queue.claim("w")
    bogus = PreparedPayload("recipe", {"question": "x"}, 1)
    monkeypatch.setattr(env.queue, "prepare_dispatch", lambda *_a: bogus)
    kind, clear = env.queue.dispatch(*claim, "w")
    assert kind == "recognition" and "image" in clear and rid


def test_synthetic_input_bound_still_enforced(env, monkeypatch):  # noqa: F811
    # Same bound function serves the pre-lock and the in-lock fallback path.
    monkeypatch.setattr(env.queue, "_bound_bytes", lambda kind, clear: 8_000_001)
    rid = post_recognition(env.client, env.tokens)[0].json()["request_id"]
    claim = env.queue.claim("w")
    assert env.queue.dispatch(*claim, "w") is None
    s = status(env, rid).json()
    assert (s["state"], s["error_code"]) == ("failed", "input_bound_exceeded")
    assert count(env, AIAttempt) == 0
    assert reservation(env, rid)[0] == "released"


# ---- 13: ciphertext format / AAD compatibility ------------------------------


def test_envelope_format_aad_and_historical_rows(env, tmp_path):  # noqa: F811
    key = enable_vault(env, tmp_path).read_bytes()
    r, body = post_recognition(env.client, env.tokens)
    rid = r.json()["request_id"]
    with Session(env.engine) as db:
        stored = db.get(AIPayload, rid)
        outer, image = stored.body, stored.image
    assert set(outer) == {"_sealed", "fields"} and outer["_sealed"] == JPEG_PAYLOAD
    sealed = outer["fields"]
    assert set(sealed) == {"_sealed", "kid", "nonce", "ciphertext"}
    assert sealed["_sealed"] == "aes256gcm-v1"
    context = rid + ":payload:" + JPEG_PAYLOAD
    clear = AESGCM(key).decrypt(
        base64.b64decode(sealed["nonce"]),
        base64.b64decode(sealed["ciphertext"]),
        context.encode(),
    )
    expected = Recognition.model_validate(body).model_dump(mode="json")
    jpeg_bytes = base64.b64decode(expected["image"].pop("base64"))
    assert json.loads(clear) == expected | {
        "_recognition_prompt": {
            "version": CENTRAL_MEAL_V2,
            "system": CENTRAL_MEAL_V2_SYSTEM,
            "user": BUNDLE["food_user"],
        }
    }
    assert AESGCM(key).decrypt(image[:12], image[12:], (context + ":image").encode()) == (
        jpeg_bytes
    )
    # A row sealed by the historical code path (independent re-implementation).
    r2, body2 = post_recognition(env.client, env.tokens)
    rid2 = r2.json()["request_id"]
    nonce = os.urandom(12)
    legacy = json.dumps(
        Recognition.model_validate(body2).model_dump(mode="json"),
        ensure_ascii=False,
        separators=(",", ":"),
        allow_nan=False,
    ).encode()
    with Session(env.engine) as db, db.begin():
        historical = db.get(AIPayload, rid2)
        historical.body = {
            "_sealed": "aes256gcm-v1",
            "kid": hashlib.sha256(key).hexdigest()[:16],
            "nonce": base64.b64encode(nonce).decode(),
            "ciphertext": base64.b64encode(
                AESGCM(key).encrypt(nonce, legacy, (rid2 + ":payload").encode())
            ).decode(),
        }
        historical.image = None
        db.get(AIRequest, rid2).prompt_version = BUNDLE["food_prompt_version"]
    provider = Recorder()
    worker = Worker(env.queue, provider)
    assert worker.run_one() and worker.run_one()
    urls = [
        req["messages"][1]["content"][1]["image_url"]["url"]
        for req in provider.requests
    ]
    assert urls == [
        "data:image/jpeg;base64," + body["image"]["base64"],
        "data:image/jpeg;base64," + body2["image"]["base64"],
    ]


# ---- 11/12: no content in logs; image validation unchanged ------------------


def test_image_and_description_never_logged(env, tmp_path, caplog):  # noqa: F811
    caplog.set_level(logging.DEBUG)
    enable_vault(env, tmp_path)
    secret = "PRIVATE-S6-SENTINEL"
    bodies = []
    for _ in range(2):
        body = payload()
        body["user_description"] = secret
        bodies.append(post_recognition(env.client, env.tokens, body)[1])
    Worker(env.queue, FakeProvider()).run_one()
    Worker(env.queue, FakeProvider("timeout")).run_one()
    bad = payload()
    bad["image"]["sha256"] = "0" * 64
    r, _ = post_recognition(env.client, env.tokens, bad)
    assert r.status_code == 422
    text = caplog.text
    assert secret not in text
    for b in bodies + [bad]:
        assert b["image"]["base64"] not in text
    assert bad["image"]["base64"] not in r.text


def _recognition_request(b64):
    return build_request("recognition", {"image": {"base64": b64}})


@pytest.mark.parametrize(
    "case", ["png", "too_wide", "bad_chars", "truncated", "oversize"]
)
def test_provider_revalidation_still_rejects(case):
    good = base64.b64encode(jpeg()).decode()
    data = {
        "png": base64.b64encode(jpeg(fmt="PNG")).decode(),
        "too_wide": base64.b64encode(jpeg(1281)).decode(),
        "bad_chars": good[:-4] + "*!*!",
        "truncated": base64.b64encode(jpeg()[:40]).decode(),
        "oversize": "A" * (6 * 1024 * 1024 + 4),
    }[case]
    prepare_body("recognition", _recognition_request(good))
    with pytest.raises(ValueError) as exc:
        prepare_body("recognition", _recognition_request(data))
    assert data[:64] not in str(exc.value)


def test_recognition_http_boundary_still_verifies_image(env):  # noqa: F811
    raw = jpeg()
    b64 = base64.b64encode(raw).decode()
    valid = payload()
    valid["image"] = {
        "mime": "image/jpeg",
        "base64": b64,
        "sha256": hashlib.sha256(raw).hexdigest(),
    }
    assert post_recognition(env.client, env.tokens, valid)[0].status_code == 202
    before = tuple(
        count(env, model) for model in (AIRequest, AIPayload, AIReservation, CostLedger)
    )
    balances = budget_snapshot(env)
    corrupt = raw[:40] + b"\xff\xd9"
    for sha, data in [
        ("0" * 64, b64),
        (
            hashlib.sha256(jpeg(fmt="PNG")).hexdigest(),
            base64.b64encode(jpeg(fmt="PNG")).decode(),
        ),
        (hashlib.sha256(jpeg(1281)).hexdigest(), base64.b64encode(jpeg(1281)).decode()),
        (hashlib.sha256(corrupt).hexdigest(), base64.b64encode(corrupt).decode()),
        (hashlib.sha256(raw).hexdigest(), b64[:-4] + "*!*!"),
    ]:
        body = payload()
        body["image"]["base64"] = data
        body["image"]["sha256"] = sha
        response, _ = post_recognition(env.client, env.tokens, body)
        assert (response.status_code, response.json()["error"]["code"]) == (
            422,
            "invalid_params",
        )
        assert data[:64] not in response.text
    assert before == tuple(
        count(env, model) for model in (AIRequest, AIPayload, AIReservation, CostLedger)
    )
    assert budget_snapshot(env) == balances


# ---- lock modes and pre-lock ordering are pinned at statement level ---------


def test_pg_lock_modes_and_large_io_happen_outside_control_lock(env):  # noqa: F811
    pg_only(env)
    seen = []

    @event.listens_for(env.engine, "before_cursor_execute")
    def capture(conn, cursor, statement, params, context, many):
        seen.append(" ".join(statement.split()))

    def control_mode():
        locks = [s for s in seen if "FROM ai_control" in s and " FOR " in s]
        return {("SHARE" if "FOR SHARE" in s else "UPDATE") for s in locks}

    def index(pred):
        return next(i for i, s in enumerate(seen) if pred(s))

    try:
        seen.clear()
        rid = post_recognition(env.client, env.tokens)[0].json()["request_id"]
        assert control_mode() == {"UPDATE"}  # user-driven path keeps FIFO lock
        user_locks = [s for s in seen if "FROM users" in s and " FOR " in s]
        assert user_locks and all("FOR NO KEY UPDATE" in s for s in user_locks)
        # Early-reject precheck reads control without a lock, before the payload.
        assert index(lambda s: "FROM ai_control" in s and " FOR " not in s) < index(
            lambda s: s.startswith("INSERT INTO ai_payloads")
        )
        assert index(lambda s: s.startswith("INSERT INTO ai_payloads")) < index(
            lambda s: "FROM ai_control" in s and " FOR " in s
        )
        for name, args, mode in [
            ("check_dispatch", (), {"SHARE"}),
            ("claim", ("w",), {"SHARE"}),
        ]:
            seen.clear()
            result = getattr(env.queue, name)(*args)
            assert control_mode() == mode, name
            if name == "claim":
                claim = result
        seen.clear()
        assert env.queue.dispatch(*claim, "w")
        lock_at = index(lambda s: "FROM ai_control" in s and " FOR " in s)
        body_reads = [
            i
            for i, s in enumerate(seen)
            if "ai_payloads.body" in s and s.startswith("SELECT")
        ]
        assert body_reads and all(i < lock_at for i in body_reads)
        assert control_mode() == {"UPDATE"}
        seen.clear()
        assert env.queue.heartbeat(*claim, "w")
        assert control_mode() == {"SHARE"}
        seen.clear()
        assert env.queue.finish(
            *claim, "w", raw=completion("recognition")
        )
        assert control_mode() == {"UPDATE"}
        assert status(env, rid).json()["state"] == "succeeded"
    finally:
        event.remove(env.engine, "before_cursor_execute", capture)


def test_control_row_untouched_by_share_gates(env):  # noqa: F811
    with Session(env.engine) as db:
        before = db.get(AIControl, "global")
        snapshot = (before.dispatch_enabled, before.reason, before.dispatch_epoch)
    post_recognition(env.client, env.tokens)
    claim = env.queue.claim("w")
    env.queue.check_dispatch()
    assert env.queue.dispatch(*claim, "w")
    env.queue.heartbeat(*claim, "w")
    env.queue.check_dispatch(*claim, "w")
    with Session(env.engine) as db:
        after = db.get(AIControl, "global")
        assert (after.dispatch_enabled, after.reason, after.dispatch_epoch) == snapshot
    assert send_limits.DISPATCH_EXHAUSTED


# ---- T0 remediation: P1-1 refusals write nothing; P1-2 FK KEY SHARE deadlock --


_BIG = {}


def big_jpeg(target=1_000_000):
    """Synthetic ~1 MB noise JPEG (1280 px), deterministic, cached per target."""
    if target not in _BIG:
        import random

        rnd = random.Random(7)
        img = Image.frombytes("RGB", (1280, 1280), rnd.randbytes(1280 * 1280 * 3))
        for q in (95, 90, 80, 70, 60, 50, 40, 30, 20):
            out = io.BytesIO()
            img.save(out, "JPEG", quality=q)
            if len(out.getvalue()) <= target:
                break
        _BIG[target] = out.getvalue()
    return _BIG[target]


def big_body(raw):
    return {
        "operation_id": str(uuid4()),
        "consent_version": "cost-notice-v1",
        "image": {
            "mime": "image/jpeg",
            "base64": base64.b64encode(raw).decode(),
            "sha256": hashlib.sha256(raw).hexdigest(),
        },
    }


class Statements:
    """Record every statement on the engine (statement-level probe)."""

    def __init__(self, engine):
        self.engine, self.seen = engine, []
        event.listen(engine, "before_cursor_execute", self.capture)

    def capture(self, conn, cursor, statement, params, context, many):
        self.seen.append(" ".join(statement.split()))

    def close(self):
        event.remove(self.engine, "before_cursor_execute", self.capture)

    def any(self, pred):
        return any(pred(s) for s in self.seen)


def wal_lsn(env):  # noqa: F811
    with env.engine.connect() as db:
        return db.execute(text("SELECT pg_current_wal_lsn()")).scalar()


def wal_since(env, start):  # noqa: F811
    with env.engine.connect() as db:
        return int(
            db.execute(
                text("SELECT pg_wal_lsn_diff(pg_current_wal_lsn(), :s)"), {"s": start}
            ).scalar()
        )


def assert_refusals_write_nothing(env, tokens, expected, n=3):  # noqa: F811
    """n refused ~1 MB enqueues: no request/payload INSERT, no control lock, no
    persisted rows and (PG) WAL far below the image size."""
    raw = big_jpeg()
    is_pg = env.engine.dialect.name == "postgresql"
    before = count(env, AIRequest), count(env, AIPayload), count(env, CostLedger)
    probe = Statements(env.engine)
    start = wal_lsn(env) if is_pg else None
    try:
        for _ in range(n):
            r, _ = post_recognition(env.client, tokens, big_body(raw))
            assert (r.status_code, r.json()["error"]["code"]) == expected, r.text
        wal = wal_since(env, start) if is_pg else None
    finally:
        probe.close()
    assert not probe.any(lambda s: s.startswith("INSERT INTO ai_payloads"))
    assert not probe.any(lambda s: s.startswith("INSERT INTO ai_requests"))
    # The early reject never reaches the global control lock.
    assert not probe.any(lambda s: "FROM ai_control" in s and " FOR " in s)
    after = count(env, AIRequest), count(env, AIPayload), count(env, CostLedger)
    assert after == before
    if is_pg:
        # The round-1 regression wrote ~1.5 MB of WAL per refusal; now only
        # session/audit noise remains (well below a 1 MB image).
        assert wal / n < 64 * 1024, wal / n


@pytest.mark.parametrize(
    "refusal", ["stopped", "rate", "budget", "price", "rate_and_stopped"]
)
def test_refused_enqueue_never_writes_payload(env, refusal, monkeypatch):  # noqa: F811
    if refusal.startswith("rate"):
        env.queue.cfg.ai_creates_per_minute = 1
        assert post_recognition(env.client, env.tokens)[0].status_code == 202
    if refusal == "budget":
        with Session(env.engine) as db, db.begin():
            db.get(BudgetAccount, "user:" + env.user).limit_amount = 1
    if refusal == "price":
        monkeypatch.setattr(env.queue, "price_version", lambda: "no-such-price")
    if refusal in {"stopped", "rate_and_stopped"}:
        stop_dispatch(env.engine)
    expected = {
        "stopped": (503, "dispatch_disabled"),
        "rate": (429, "rate_limited"),
        "budget": (429, "budget_exhausted"),
        "price": (503, "price_unconfigured"),
        # Original precedence: the switch is reported before the rate limit.
        "rate_and_stopped": (503, "dispatch_disabled"),
    }[refusal]
    assert_refusals_write_nothing(env, env.tokens, expected)


@pytest.mark.parametrize("refusal", ["no_sends", "kind_disabled"])
def test_real_mode_refusals_never_write_payload(paid, refusal):  # noqa: F811
    env = paid  # noqa: F811
    if refusal == "kind_disabled":
        sends(env, "recognition", 5)
        write_policy(env.queue.cfg, env.tmp, env.now[0], kinds=["recipe"])
        expected = (503, "real_ai_kind_disabled")
    else:
        expected = (503, send_limits.EXHAUSTED_CODE)
    assert_refusals_write_nothing(env, env.tokens, expected)


def test_precheck_never_replaces_locked_recheck(env, monkeypatch):  # noqa: F811
    """The final gate sees a stop applied after the precheck and rolls back the payload."""
    q = env.queue
    original = q._admit
    calls = []

    def admit(db, kind, user_id, recent, *, locked):
        out = original(db, kind, user_id, recent, locked=locked)
        calls.append(locked)
        if not locked:
            if env.engine.dialect.name == "sqlite":
                # The SQLite writer lock serializes other connections.
                db.get(AIControl, "global").dispatch_enabled = False
            else:
                stop_dispatch(env.engine)
        return out

    monkeypatch.setattr(q, "_admit", admit)
    before = count(env, AIRequest), count(env, AIPayload), count(env, CostLedger)
    r, _ = post_recognition(env.client, env.tokens)
    assert (r.status_code, r.json()["error"]["code"]) == (503, "dispatch_disabled")
    assert calls == [False]  # the locked recheck raised before returning
    assert (count(env, AIRequest), count(env, AIPayload), count(env, CostLedger)) == (
        before
    )


def test_precheck_budget_race_still_refused_under_lock(env, monkeypatch):  # noqa: F811
    """The locked budget check sees the new limit and declines the reservation."""
    q = env.queue
    original = q._admit

    def admit(db, kind, user_id, recent, *, locked):
        out = original(db, kind, user_id, recent, locked=locked)
        if not locked:
            if env.engine.dialect.name == "sqlite":
                db.get(BudgetAccount, "user:" + user_id).limit_amount = 1
            else:
                with Session(env.engine) as other, other.begin():
                    other.get(BudgetAccount, "user:" + user_id).limit_amount = 1
        return out

    monkeypatch.setattr(q, "_admit", admit)
    before = count(env, AIRequest), count(env, AIPayload), count(env, CostLedger)
    r, _ = post_recognition(env.client, env.tokens)
    assert (r.status_code, r.json()["error"]["code"]) == (429, "budget_exhausted")
    assert (count(env, AIRequest), count(env, AIPayload), count(env, CostLedger)) == (
        before
    )
    with Session(env.engine) as db:
        assert db.get(BudgetAccount, "user:" + env.user).reserved_amount == 0


@pytest.mark.parametrize("path", ["cancel", "finish"])
def test_pg_fk_keyshare_recheck_does_not_deadlock_with_enqueue(env, path):  # noqa: F811
    """T0 repro: a control holder that UPDATEs an ai_requests row twice fires the
    FK re-check (FOR KEY SHARE on users) while the same user's enqueue holds its
    user row and waits for control. Must not deadlock; both sides succeed."""
    pg_only(env)
    q = env.queue
    q.cfg.ai_creates_per_minute = 1000
    rid = post_recognition(env.client, env.tokens)[0].json()["request_id"]
    if path == "finish":
        claim = q.claim("w")
        assert q.dispatch(*claim, "w")
    original = q.account
    flushed = threading.Event()

    def slow_account(db, row, *a, **kw):
        db.flush()  # first UPDATE of the row is now written under control
        flushed.set()
        time.sleep(0.6)
        return original(db, row, *a, **kw)

    q.account = slow_account
    out = {}

    def first():
        try:
            if path == "cancel":
                with TestClient(env.app) as c:
                    out["a"] = c.post(
                        "/v1/ai/requests/" + rid + "/cancel",
                        headers=headers(env.tokens),
                    ).status_code
            else:
                out["a"] = q.finish(
                    *claim, "w", raw=completion("recognition")
                )
        except Exception as exc:  # pragma: no cover - failure detail
            out["a"] = type(exc).__name__ + ":" + str(exc)[:120]

    def second():
        try:
            with TestClient(env.app) as c:
                out["b"] = post_recognition(c, env.tokens)[0].status_code
        except Exception as exc:  # pragma: no cover - failure detail
            out["b"] = type(exc).__name__ + ":" + str(exc)[:120]

    ta = threading.Thread(target=first)
    ta.start()
    try:
        assert flushed.wait(5)
        tb = threading.Thread(target=second)
        tb.start()
        ta.join(20)
        tb.join(20)
    finally:
        q.account = original
    assert out == {"a": 200 if path == "cancel" else True, "b": 202}, out
    expected = "cancelled" if path == "cancel" else "succeeded"
    assert status(env, rid).json()["state"] == expected


def test_pg_finish_is_not_deadlock_victim_of_sealing_enqueue(env):  # noqa: F811
    """T0 repro: same user's enqueue holds its user row through a (simulated
    slow) seal while finish holds control and hits the FK KEY SHARE re-check.
    A paid success must stay a success (never turned into unknown)."""
    pg_only(env)
    q = env.queue
    q.cfg.ai_creates_per_minute = 1000
    rid = post_recognition(env.client, env.tokens)[0].json()["request_id"]
    claim = q.claim("w")
    assert q.dispatch(*claim, "w")
    original_seal = q.vault.seal
    sealing = threading.Event()

    def slow_seal(value, aad):
        if aad.endswith(":payload"):
            sealing.set()
            time.sleep(0.8)
        return original_seal(value, aad)

    q.vault.seal = slow_seal
    out = {}

    def enqueue():
        with TestClient(env.app) as c:
            out["enqueue"] = post_recognition(c, env.tokens)[0].status_code

    tb = threading.Thread(target=enqueue)
    tb.start()
    try:
        assert sealing.wait(5)
        time.sleep(0.1)
        out["finish"] = q.finish(
            *claim, "w", raw=completion("recognition")
        )
        tb.join(20)
    finally:
        q.vault.seal = original_seal
    assert out == {"finish": True, "enqueue": 202}, out
    with Session(env.engine) as db:
        row = db.get(AIRequest, rid)
        assert (row.state, db.get(AIReservation, rid).state) == ("succeeded", "settled")


def test_pg_same_user_enqueues_still_serialized(env):  # noqa: F811
    """FOR NO KEY UPDATE still conflicts with itself: a second same-user enqueue
    cannot pass the user lock until the first commits (here observed via a slow
    seal), and a 1/min rate limit admits exactly one of two concurrent posts."""
    pg_only(env)
    q = env.queue
    original_seal = q.vault.seal
    events, lock = [], threading.Lock()

    def slow_seal(value, aad):
        if aad.endswith(":payload"):
            with lock:
                events.append("seal-start")
            time.sleep(0.4)
            with lock:
                events.append("seal-end")
        return original_seal(value, aad)

    def post_for(user_id):
        document = payload()
        body = Recognition.model_validate(document)
        try:
            q.enqueue(body, "recognition", user_id, document["operation_id"])
            return 202
        except Fault as error:
            return error.status

    q.vault.seal = slow_seal
    barrier = threading.Barrier(2, timeout=5)

    def submit_together(_):
        barrier.wait()
        return post_for(env.user)

    try:
        with ThreadPoolExecutor(2) as pool:
            codes = list(pool.map(submit_together, range(2)))
    finally:
        q.vault.seal = original_seal
    assert codes == [202, 202]
    assert events == ["seal-start", "seal-end", "seal-start", "seal-end"], events
    q.cfg.ai_creates_per_minute = 3
    for _ in range(3):
        tok = login(env.auth, register_ai(env.auth))
        user = env.client.get("/v1/me", headers=headers(tok)).json()["id"]
        with ThreadPoolExecutor(4) as pool:
            codes = sorted(pool.map(lambda _: post_for(user), range(6)))
        assert codes == [202, 202, 202, 429, 429, 429], codes


def test_pg_account_deletion_still_excludes_enqueue(env):  # noqa: F811
    """Deletion (users FOR UPDATE) waits for an in-flight enqueue (FOR NO KEY
    UPDATE) of the same user, then cleans its payload; enqueue after deletion
    is refused."""
    pg_only(env)
    q = env.queue
    original_seal = q.vault.seal
    sealing = threading.Event()

    def slow_seal(value, aad):
        if aad.endswith(":payload"):
            sealing.set()
            time.sleep(0.6)
        return original_seal(value, aad)

    q.vault.seal = slow_seal
    out = {}

    def enqueue():
        with TestClient(env.app) as c:
            r = post_recognition(c, env.tokens)[0]
            out["enqueue"] = (r.status_code, r.json().get("request_id"))
            out["enqueue_done"] = time.monotonic()

    def delete():
        with TestClient(env.app) as c:
            r = c.request(
                "DELETE",
                "/v1/me",
                json={"password": PASSWORD},
                headers=headers(env.tokens),
            )
            out["delete"] = r.status_code
            out["delete_done"] = time.monotonic()

    ta = threading.Thread(target=enqueue)
    ta.start()
    try:
        assert sealing.wait(5)
        tb = threading.Thread(target=delete)
        tb.start()
        ta.join(20)
        tb.join(20)
    finally:
        q.vault.seal = original_seal
    assert out["enqueue"][0] == 202 and out["delete"] == 202, out
    assert out["delete_done"] >= out["enqueue_done"]
    rid = out["enqueue"][1]
    with Session(env.engine) as db:
        assert db.get(AIPayload, rid) is None  # cleaned by the waiting deletion
        assert db.get(AIRequest, rid).state != "queued"
    r, _ = post_recognition(TestClient(env.app), env.tokens)
    assert r.status_code in (401, 403)


def test_pg_finish_vs_account_deletion_no_deadlock(env):  # noqa: F811
    """Same FK KEY SHARE cycle via deletion (user lock -> control): finish holds
    control and re-updates its row while the owner deletes the account. Both
    complete; the paid success is kept and deletion then cleans the content."""
    pg_only(env)
    q = env.queue
    rid = post_recognition(env.client, env.tokens)[0].json()["request_id"]
    claim = q.claim("w")
    assert q.dispatch(*claim, "w")
    original = q.account
    flushed = threading.Event()

    def slow_account(db, row, *a, **kw):
        db.flush()
        flushed.set()
        time.sleep(0.6)
        return original(db, row, *a, **kw)

    q.account = slow_account
    out = {}

    def finish():
        try:
            out["finish"] = q.finish(
                *claim, "w", raw=completion("recognition")
            )
        except Exception as exc:  # pragma: no cover - failure detail
            out["finish"] = type(exc).__name__ + ":" + str(exc)[:120]

    def delete():
        with TestClient(env.app, raise_server_exceptions=False) as c:
            out["delete"] = c.request(
                "DELETE",
                "/v1/me",
                json={"password": PASSWORD},
                headers=headers(env.tokens),
            ).status_code

    ta = threading.Thread(target=finish)
    ta.start()
    try:
        assert flushed.wait(5)
        tb = threading.Thread(target=delete)
        tb.start()
        ta.join(20)
        tb.join(20)
    finally:
        q.account = original
    assert out == {"finish": True, "delete": 202}, out
    with Session(env.engine) as db:
        row = db.get(AIRequest, rid)
        assert row.state == "succeeded" and row.result is None
        assert db.get(AIReservation, rid).state == "settled"


def test_dispatch_skips_predecrypt_when_stopped_or_lease_lost(env, monkeypatch):  # noqa: F811
    """T0 P2-1: the lock-free pre-read skips the decrypt when the switch is off
    or the lease is not ours; the locked path still decides (same errors)."""
    q = env.queue
    post_recognition(env.client, env.tokens)
    claim = q.claim("w")
    opened = []
    original = q.vault.open

    def counting_open(value, aad):
        opened.append(aad)
        return original(value, aad)

    monkeypatch.setattr(q.vault, "open", counting_open)
    rid, fence = claim
    assert q.prepare_dispatch(rid, fence + 1, "w") is None
    assert q.prepare_dispatch(rid, fence, "other") is None
    assert opened == []
    stop_dispatch(env.engine)
    assert q.prepare_dispatch(rid, fence, "w") is None
    with pytest.raises(Fault, match="dispatch_disabled"):
        q.dispatch(rid, fence, "w")
    assert opened == []
    assert count(env, AIAttempt) == 0
