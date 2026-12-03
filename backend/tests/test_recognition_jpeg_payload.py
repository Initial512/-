"""jpeg-v1 recognition payloads: storage format, JSON tasks written before it,
both dispatch paths (pre-read and in-lock), idempotent replay, corruption,
expiry and cleanup, malformed jpeg-v1 structure in real-send mode, and a worker
from before the format. Offline: synthetic JPEGs, FakeProvider and a fake HTTP
connection; SQLite by default, PostgreSQL with QINGSHI_AUTH_TEST_DATABASE."""

import base64
import hashlib
import json
import io
import os
from types import SimpleNamespace

import pytest
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from PIL import Image
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.auth import Fault
from app.content_vault import ContentVault
from app.db import (
    AIAttempt,
    AIPayload,
    AIRequest,
    AIReservation,
    BudgetAccount,
    CostLedger,
)
from app.gateway_provider import FakeProvider, build_request
from app.provider import BUNDLE, CENTRAL_MEAL_V2, CENTRAL_MEAL_V2_SYSTEM
from app.queue import JPEG_PAYLOAD, Queue, request_fingerprint
from app.real_vision_provider import RealVisionProvider
from app.schemas import Recognition
from app.worker import Worker
from test_api import payload
from test_auth import PASSWORD, authenv, headers  # noqa: F401
from test_m3b01 import FakeConnection, FakeResponse
from test_provider_safety import completion, enable_vault
from test_queue import env, reservation, status  # noqa: F401
from test_real_ai_continuous import sends
from test_real_send_limits import consumed, counters, paid  # noqa: F401


def post(env, body):  # noqa: F811
    return env.client.post(
        "/v1/ai/recognitions",
        json=body,
        headers=headers(env.tokens) | {"Idempotency-Key": body["operation_id"]},
    )


def photo(color=None):
    """A distinct synthetic recognition body (the fixture JPEG is constant)."""
    image = io.BytesIO()
    Image.new("RGB", (16, 16), color or tuple(os.urandom(3))).save(image, "JPEG")
    raw = image.getvalue()
    return payload() | {
        "image": {
            "mime": "image/jpeg",
            "base64": base64.b64encode(raw).decode(),
            "sha256": hashlib.sha256(raw).hexdigest(),
        }
    }


def submit(env, body=None):  # noqa: F811
    body = body or photo()
    r = post(env, body)
    assert r.status_code == 202, r.text
    return r.json()["request_id"], body


def unavailable(call):
    with pytest.raises(Fault) as caught:
        call()
    assert (caught.value.status, caught.value.code) == (503, "content_unavailable")


def task(env, rid):  # noqa: F811
    """State straight from the database (the clock may outlive the access token)."""
    with Session(env.engine) as db:
        row = db.get(AIRequest, rid)
        return row.state, row.delivery, row.error_code


def clear(body):
    return Recognition.model_validate(body).model_dump(mode="json")


def v2_fields(body):
    return clear(body) | {
        "_recognition_prompt": {
            "version": CENTRAL_MEAL_V2,
            "system": CENTRAL_MEAL_V2_SYSTEM,
            "user": BUNDLE["food_user"],
        }
    }


def jpeg_bytes(body):
    return base64.b64decode(body["image"]["base64"])


def legacy_envelope(key, rid, body):
    """A JSON ciphertext as written before jpeg-v1, without ContentVault."""
    nonce = os.urandom(12)
    data = json.dumps(
        clear(body), ensure_ascii=False, separators=(",", ":"), allow_nan=False
    ).encode()
    return {
        "_sealed": "aes256gcm-v1",
        "kid": hashlib.sha256(key).hexdigest()[:16],
        "nonce": base64.b64encode(nonce).decode(),
        "ciphertext": base64.b64encode(
            AESGCM(key).encrypt(nonce, data, (rid + ":payload").encode())
        ).decode(),
    }


def make_legacy(queue, rid, body):
    with Session(queue.engine) as db, db.begin():
        row = db.get(AIPayload, rid)
        row.body, row.image = legacy_envelope(queue.vault.key, rid, body), None
        request = db.get(AIRequest, rid)
        request.prompt_version = BUNDLE["food_prompt_version"]
        request.payload_hash = request_fingerprint(
            "recognition", request.prompt_version, clear(body)
        )


def stored(env, rid):  # noqa: F811
    with Session(env.engine) as db:
        row = db.get(AIPayload, rid)
        return None if row is None else (row.body, row.image)


def payload_rows(env):  # noqa: F811
    with Session(env.engine) as db:
        return db.scalar(select(func.count()).select_from(AIPayload))


def ledger_snapshot(env):  # noqa: F811
    """What a refused dispatch must not change (claim fence/lease excluded)."""
    with Session(env.engine) as db:
        return (
            db.scalar(select(func.count()).select_from(AIAttempt)),
            db.scalar(select(func.count()).select_from(CostLedger)),
            sorted(
                (b.id, b.reserved_amount, b.spent_amount)
                for b in db.scalars(select(BudgetAccount))
            ),
            sorted((r.request_id, r.state) for r in db.scalars(select(AIReservation))),
        )


class Recorder(FakeProvider):
    def __init__(self):
        super().__init__()
        self.requests = []

    def execute(self, kind, request):
        self.requests.append(request)
        return super().execute(kind, request)


@pytest.fixture(params=["prepared", "in_lock"])
def path(request, env, monkeypatch):  # noqa: F811
    """Record payload opens around dispatch's control lock.

    ``prepared`` keeps the lock-free pre-read; ``in_lock`` makes it return
    None so ``_dispatch_tx`` opens the payload under the lock.
    """
    queue, events = env.queue, []
    originals = {n: getattr(queue, n) for n in ("_open_payload", "control", "dispatch")}

    def traced(name, label):
        def call(*args, **kwargs):
            events.append(label)
            return originals[name](*args, **kwargs)

        return call

    monkeypatch.setattr(queue, "_open_payload", traced("_open_payload", "open"))
    monkeypatch.setattr(queue, "control", traced("control", "control"))
    monkeypatch.setattr(queue, "dispatch", traced("dispatch", "dispatch"))
    if request.param == "in_lock":
        monkeypatch.setattr(queue, "prepare_dispatch", lambda *_a: None)
    return SimpleNamespace(name=request.param, events=events)


def opens_around_lock(path):
    """(opens before, opens after) dispatch's first control lock."""
    tail = path.events[path.events.index("dispatch") + 1 :]
    lock = tail.index("control")
    return tail[:lock].count("open"), tail[lock:].count("open")


def expected_opens(path):
    return (1, 0) if path.name == "prepared" else (0, 1)


# ---- storage format ---------------------------------------------------------


def test_new_task_stores_sealed_verified_jpeg_bytes(env, tmp_path):  # noqa: F811
    key = enable_vault(env, tmp_path).read_bytes()
    body = photo() | {"user_description": "PRIVATE-JPEG-SENTINEL", "intent": "append"}
    rid, _ = submit(env, body)
    other, _ = submit(env)
    outer, image = stored(env, rid)
    raw = jpeg_bytes(body)
    assert set(outer) == {"_sealed", "fields"} and outer["_sealed"] == JPEG_PAYLOAD
    assert outer["fields"]["_sealed"] == "aes256gcm-v1"
    assert isinstance(image, bytes) and len(image) == 12 + len(raw) + 16
    wire = json.dumps(outer)
    assert body["image"]["base64"] not in wire and "PRIVATE-JPEG" not in wire
    assert raw not in image
    context = rid + ":payload:" + JPEG_PAYLOAD
    assert (
        AESGCM(key).decrypt(image[:12], image[12:], (context + ":image").encode())
        == raw
    )
    vault = env.queue.vault
    fields = v2_fields(body)
    del fields["image"]["base64"]
    assert vault.open(outer["fields"], context) == fields
    # Both parts stay bound to this request and to this format.
    for bad in (
        lambda: vault.open_bytes(image, other + ":payload:" + JPEG_PAYLOAD + ":image"),
        lambda: vault.open_bytes(image, rid + ":payload"),
        lambda: vault.open(outer["fields"], rid + ":payload"),
        lambda: vault.open(outer["fields"], other + ":payload:" + JPEG_PAYLOAD),
        # The exact call a worker from before jpeg-v1 makes.
        lambda: vault.open(outer, rid + ":payload"),
    ):
        unavailable(bad)
    # The digest and the rebuilt payload are those of the client JSON body.
    with Session(env.engine) as db:
        digest = db.get(AIRequest, rid).payload_hash
    assert (
        digest
        == hashlib.sha256(
            (
                "recognition"
                + CENTRAL_MEAL_V2
                + json.dumps(clear(body), sort_keys=True)
            ).encode()
        ).hexdigest()
    )
    prepared = env.queue.prepare_dispatch(rid)
    assert prepared.kind == "recognition"
    assert prepared.clear == v2_fields(body)
    assert prepared.request_bytes == env.queue._bound_bytes(
        "recognition", v2_fields(body)
    )


def test_without_content_key_payload_stays_json(env):  # noqa: F811
    rid, body = submit(env)
    fields = v2_fields(body)
    assert stored(env, rid) == (fields, None)
    provider = Recorder()
    assert Worker(env.queue, provider).run_one()
    assert provider.requests == [build_request("recognition", fields)]


# ---- old JSON tasks and new tasks, on both dispatch paths -------------------


def test_json_and_jpeg_tasks_keep_their_upstream_prompt_and_image(env, tmp_path, path):  # noqa: F811
    enable_vault(env, tmp_path)
    old_rid, old_body = submit(env)
    make_legacy(env.queue, old_rid, old_body)
    env.now[0] += 1  # claim order: created_at, then a random id
    new_rid, new_body = submit(env, photo() | {"user_description": "  米饭  "})
    assert stored(env, new_rid)[0]["_sealed"] == JPEG_PAYLOAD
    provider = Recorder()
    for rid in (old_rid, new_rid):
        path.events.clear()
        assert Worker(env.queue, provider).run_one()
        assert opens_around_lock(path) == expected_opens(path)
        assert status(env, rid).json()["state"] == "succeeded"
        assert reservation(env, rid)[0] == "settled"
        assert stored(env, rid) is None
    assert provider.requests == [
        build_request("recognition", clear(old_body)),
        build_request("recognition", v2_fields(new_body)),
    ]
    assert [
        r["messages"][1]["content"][1]["image_url"]["url"] for r in provider.requests
    ] == [
        "data:image/jpeg;base64," + body["image"]["base64"]
        for body in (old_body, new_body)
    ]


def test_idempotent_replay_keeps_one_sealed_payload(env, tmp_path, monkeypatch):  # noqa: F811
    enable_vault(env, tmp_path)
    body = photo((200, 30, 30))
    rid, _ = submit(env, body)
    legacy_rid, legacy_body = submit(env)
    make_legacy(env.queue, legacy_rid, legacy_body)
    before = stored(env, rid), stored(env, legacy_rid)
    seals = []
    seal_bytes = env.queue.vault.seal_bytes
    monkeypatch.setattr(
        env.queue.vault, "seal_bytes", lambda v, c: seals.append(c) or seal_bytes(v, c)
    )
    for _ in range(3):
        for target, sent in ((rid, body), (legacy_rid, legacy_body)):
            r = post(env, sent)
            assert (r.status_code, r.json()["request_id"]) == (202, target)
    other = photo((30, 30, 200)) | {"operation_id": body["operation_id"]}
    described = body | {"user_description": "changed"}
    for conflict in (other, described):
        r = post(env, conflict)
        assert (r.status_code, r.json()["error"]["code"]) == (
            409,
            "idempotency_conflict",
        )
    assert seals == [] and payload_rows(env) == 2
    assert (stored(env, rid), stored(env, legacy_rid)) == before
    worker = Worker(env.queue, FakeProvider())
    assert worker.run_one() and worker.run_one()
    r = post(env, body)
    assert (r.json()["request_id"], r.json()["state"]) == (rid, "succeeded")
    assert seals == [] and payload_rows(env) == 0


# ---- corruption, expiry and cleanup -----------------------------------------


def _flip(data, index=0):
    data = bytearray(data)
    data[index] ^= 1
    return bytes(data)


def _flip_fields(outer):
    fields = dict(outer["fields"])
    cipher = base64.b64decode(fields["ciphertext"])
    fields["ciphertext"] = base64.b64encode(_flip(cipher)).decode()
    return outer | {"fields": fields}


def corruptions(outer, image, other, legacy):
    """Column changes per case; ``other`` is another request's (body, image)."""
    return {
        "image_bit": {"image": _flip(image, -1)},
        "image_nonce_bit": {"image": _flip(image)},
        "image_truncated": {"image": image[:20]},
        "image_missing": {"image": None},
        "image_of_other_request": {"image": other[1]},
        "fields_bit": {"body": _flip_fields(outer)},
        "fields_missing": {"body": {"_sealed": JPEG_PAYLOAD}},
        "fields_of_other_request": {"body": other[0]},
        "json_with_image": {"body": legacy},
        "json_bit": {"body": _flip_fields({"fields": legacy})["fields"], "image": None},
    }


CASES = (
    "image_bit",
    "image_nonce_bit",
    "image_truncated",
    "image_missing",
    "image_of_other_request",
    "fields_bit",
    "fields_missing",
    "fields_of_other_request",
    "json_with_image",
    "json_bit",
    "wrong_key",
)


@pytest.mark.parametrize("case", CASES)
def test_corrupt_payload_fails_closed_until_expiry(env, tmp_path, path, case):  # noqa: F811
    enable_vault(env, tmp_path)
    rid, body = submit(env)
    env.now[0] += 1  # claim order: created_at, then a random id
    other, _ = submit(env)
    if case == "wrong_key":
        key = tmp_path / "rotated.key"
        key.write_bytes(os.urandom(32))
        key.chmod(0o600)
        env.queue.vault = ContentVault(str(key))
    else:
        legacy = legacy_envelope(env.queue.vault.key, rid, body)
        change = corruptions(*stored(env, rid), stored(env, other), legacy)[case]
        with Session(env.engine) as db, db.begin():
            row = db.get(AIPayload, rid)
            for column, value in change.items():
                setattr(row, column, value)
    before = ledger_snapshot(env)
    claim = env.queue.claim("w")
    assert claim[0] == rid
    assert env.queue.prepare_dispatch(rid, *claim[1:], "w") is None
    path.events.clear()
    unavailable(lambda: env.queue.dispatch(*claim, "w"))
    # A failed pre-read falls back to the in-lock open, which raises.
    assert opens_around_lock(path) == ((1, 1) if path.name == "prepared" else (0, 1))
    assert ledger_snapshot(env) == before
    with Session(env.engine) as db:
        row = db.get(AIRequest, rid)
        assert (row.state, row.lease_owner, row.fence) == ("queued", "w", claim[1])
    # The dead lease is requeued without a send; the payload expiry releases it.
    env.now[0] += env.queue.cfg.lease_seconds + 1
    assert env.queue.recover_leases(limit=10) == (True, False)
    assert ledger_snapshot(env) == before
    env.now[0] += env.queue.cfg.payload_ttl_seconds
    env.queue.recover_and_clean()
    assert task(env, rid)[:2] == ("cancelled", "not_sent")
    assert reservation(env, rid)[0] == "released"
    assert stored(env, rid) is None and payload_rows(env) == 0
    with Session(env.engine) as db:
        assert db.scalar(select(func.count()).select_from(AIAttempt)) == 0


def test_expired_payloads_are_released_and_deleted(env, tmp_path):  # noqa: F811
    enable_vault(env, tmp_path)
    old_rid, old_body = submit(env)
    make_legacy(env.queue, old_rid, old_body)
    new_rid, _ = submit(env)
    env.now[0] += env.queue.cfg.payload_ttl_seconds
    assert env.queue.work_flags() == (False, False)
    assert env.queue.claim("w") is None
    env.queue.recover_and_clean()
    for rid in (old_rid, new_rid):
        assert task(env, rid)[:2] == ("cancelled", "not_sent")
        assert reservation(env, rid)[0] == "released"
    assert payload_rows(env) == 0


def test_expiry_after_pre_read_rechecked(env, tmp_path, path, monkeypatch):  # noqa: F811
    enable_vault(env, tmp_path)
    rid, _ = submit(env)
    claim = env.queue.claim("w")
    if path.name == "prepared":
        prepared = env.queue.prepare_dispatch(rid, *claim[1:], "w")
        assert prepared is not None
        monkeypatch.setattr(env.queue, "prepare_dispatch", lambda *_a: prepared)
    with Session(env.engine) as db, db.begin():
        db.get(AIPayload, rid).expires_at = env.now[0]
    path.events.clear()
    assert env.queue.dispatch(*claim, "w") is None
    assert "open" not in path.events
    assert status(env, rid).json()["state"] == "cancelled"
    assert reservation(env, rid)[0] == "released"
    assert stored(env, rid) is None


def test_cancel_finish_and_account_deletion_remove_jpeg_payloads(env, tmp_path):  # noqa: F811
    enable_vault(env, tmp_path)
    finished, _ = submit(env)
    assert Worker(env.queue, FakeProvider()).run_one()
    assert stored(env, finished) is None
    flagged, _ = submit(env)
    claim = env.queue.claim("w")
    assert env.queue.dispatch(*claim, "w")
    url = "/v1/ai/requests/" + flagged + "/cancel"
    assert env.client.post(url, headers=headers(env.tokens)).status_code == 200
    assert stored(env, flagged) is None
    assert env.queue.abort_unsent(*claim, "w")
    cancelled, _ = submit(env)
    url = "/v1/ai/requests/" + cancelled + "/cancel"
    assert (
        env.client.post(url, headers=headers(env.tokens)).json()["state"] == "cancelled"
    )
    assert stored(env, cancelled) is None
    queued = [submit(env)[0] for _ in range(2)]
    assert payload_rows(env) == 2
    r = env.client.request(
        "DELETE", "/v1/me", json={"password": PASSWORD}, headers=headers(env.tokens)
    )
    assert r.status_code == 202
    assert payload_rows(env) == 0
    for rid in queued + [cancelled, flagged]:
        assert reservation(env, rid)[0] == "released"


# ---- a worker from before jpeg-v1 -------------------------------------------


def test_pre_jpeg_worker_fails_closed_and_new_worker_dispatches(env, tmp_path):  # noqa: F811
    enable_vault(env, tmp_path)
    old_rid, old_body = submit(env)
    make_legacy(env.queue, old_rid, old_body)
    env.now[0] += 1  # claim order: created_at, then a random id
    new_rid, new_body = submit(env)
    old = Queue(env.engine, env.queue.cfg, lambda: env.now[0])
    old.vault = env.queue.vault
    # 39eff7d opens ``body`` alone with this call, before and under the lock.
    old._open_payload = lambda rid, body, image: old.vault.open(body, rid + ":payload")
    provider = Recorder()
    old_worker = Worker(old, provider, "old")
    assert old_worker.run_one()
    assert status(env, old_rid).json()["state"] == "succeeded"
    before = ledger_snapshot(env)
    unavailable(old_worker.run_one)
    assert ledger_snapshot(env) == before
    with Session(env.engine) as db:
        row = db.get(AIRequest, new_rid)
        assert (row.state, row.lease_owner) == ("queued", "old")
    assert env.queue.work_flags() == (False, False)
    env.now[0] += env.queue.cfg.lease_seconds + 1
    assert env.queue.recover_leases(limit=10) == (True, False)
    assert Worker(env.queue, provider, "new").run_one()
    assert status(env, new_rid).json()["state"] == "succeeded"
    assert reservation(env, new_rid)[0] == "settled"
    assert provider.requests == [
        build_request("recognition", clear(old_body)),
        build_request("recognition", v2_fields(new_body)),
    ]


# ---- malformed jpeg-v1 structure, real-send mode ----------------------------


def _reseal(vault, rid, outer, change):
    """A jpeg-v1 body whose fields decrypt to ``change(fields)`` (valid AAD)."""
    context = rid + ":payload:" + JPEG_PAYLOAD
    fields = vault.open(outer["fields"], context)
    return {"_sealed": JPEG_PAYLOAD, "fields": vault.seal(change(fields), context)}


def malformed(vault, rid, outer):
    """Column changes per case; every one must be content_unavailable."""
    inner = outer["fields"]
    invalid_jpeg = b"\xff\xd8not a JPEG\xff\xd9"

    def fields(change):
        return {"body": _reseal(vault, rid, outer, change)}

    def photo_with(**values):
        return lambda f: f | {"image": f["image"] | values}

    def upper_digest(f):
        return photo_with(sha256=f["image"]["sha256"].upper())(f)

    return {
        "envelope_empty": {"body": {"_sealed": JPEG_PAYLOAD, "fields": {}}},
        "envelope_unsealed": {
            "body": {
                "_sealed": JPEG_PAYLOAD,
                "fields": {"image": {"mime": "image/jpeg"}},
            }
        },
        "envelope_not_object": {"body": outer | {"fields": inner["ciphertext"]}},
        "envelope_wrong_tag": {"body": outer | {"fields": inner | {"_sealed": "v0"}}},
        "envelope_missing_nonce": {
            "body": outer | {"fields": {k: v for k, v in inner.items() if k != "nonce"}}
        },
        "body_extra_key": {"body": outer | {"image": "inline"}},
        "fields_not_object": fields(lambda f: [f]),
        "fields_missing_image": fields(
            lambda f: {k: v for k, v in f.items() if k != "image"}
        ),
        "fields_image_string": fields(lambda f: f | {"image": "image/jpeg"}),
        "fields_image_list": fields(lambda f: f | {"image": [f["image"]]}),
        "fields_image_with_base64": fields(photo_with(base64="AAAA")),
        "fields_image_extra_key": fields(photo_with(width="16")),
        "fields_mime_not_string": fields(photo_with(mime=1)),
        "fields_sha256_missing": fields(
            lambda f: f | {"image": {"mime": f["image"]["mime"]}}
        ),
        # Recognition protocol on the decrypted fields.
        "description_int": fields(lambda f: f | {"user_description": 123}),
        "description_list": fields(lambda f: f | {"user_description": ["米饭"]}),
        "description_too_long": fields(lambda f: f | {"user_description": "饭" * 1001}),
        "mime_not_jpeg": fields(photo_with(mime="image/png")),
        "sha256_uppercase": fields(upper_digest),
        "sha256_not_hex": fields(photo_with(sha256="z" * 64)),
        "sha256_short": fields(photo_with(sha256="0" * 63)),
        "sha256_mismatch": fields(
            photo_with(sha256=hashlib.sha256(b"another image").hexdigest())
        ),
        "invalid_jpeg": {
            "body": fields(
                photo_with(sha256=hashlib.sha256(invalid_jpeg).hexdigest())
            )["body"],
            "image": vault.seal_bytes(
                invalid_jpeg, rid + ":payload:" + JPEG_PAYLOAD + ":image"
            ),
        },
    }


MALFORMED_CASES = (
    "envelope_empty",
    "envelope_unsealed",
    "envelope_not_object",
    "envelope_wrong_tag",
    "envelope_missing_nonce",
    "body_extra_key",
    "fields_not_object",
    "fields_missing_image",
    "fields_image_string",
    "fields_image_list",
    "fields_image_with_base64",
    "fields_image_extra_key",
    "fields_mime_not_string",
    "fields_sha256_missing",
    "image_column_text",
    "description_int",
    "description_list",
    "description_too_long",
    "mime_not_jpeg",
    "sha256_uppercase",
    "sha256_not_hex",
    "sha256_short",
    "sha256_mismatch",
    "invalid_jpeg",
)


@pytest.mark.parametrize("case", MALFORMED_CASES)
def test_malformed_jpeg_payload_never_sends_or_spends(paid, path, case):  # noqa: F811
    env = paid  # noqa: F811
    sends(env, "recognition", 3)
    rid, _ = submit(env)
    env.now[0] += 1  # claim order: created_at, then a random id
    good, good_body = submit(env)
    if case == "image_column_text":
        if env.engine.dialect.name == "postgresql":
            pytest.skip("bytea cannot hold text; SQLite stores any type")
        with env.engine.begin() as db:
            db.execute(
                text(
                    "UPDATE ai_payloads SET image = 'not-bytes' WHERE request_id = :r"
                ),
                {"r": rid},
            )
    else:
        outer, _ = stored(env, rid)
        change = malformed(env.queue.vault, rid, outer)[case]
        with Session(env.engine) as db, db.begin():
            row = db.get(AIPayload, rid)
            for column, value in change.items():
                setattr(row, column, value)
    before = ledger_snapshot(env), counters(env), consumed(env)
    assert before[2] == 0
    conn = FakeConnection(
        FakeResponse(200, [json.dumps(completion("recognition")).encode()])
    )
    worker = Worker(
        env.queue, RealVisionProvider(env.queue.cfg, connection_factory=conn)
    )
    path.events.clear()
    unavailable(worker.run_one)
    assert opens_around_lock(path) == ((1, 1) if path.name == "prepared" else (0, 1))
    # No provider call, no charge, no send slot, no attempt.
    assert conn.args is None and conn.sent == []
    assert (ledger_snapshot(env), counters(env), consumed(env)) == before
    with Session(env.engine) as db:
        row = db.get(AIRequest, rid)
        assert (row.state, row.lease_owner) == ("queued", worker.id)
    assert reservation(env, rid)[0] == "held"
    # Positive control: the next valid task is sent once, uses one slot, settles.
    assert worker.run_one()
    assert len(conn.sent) == 1 and task(env, good)[0] == "succeeded"
    assert consumed(env) == 1
    state, amount, actual = reservation(env, good)
    assert state == "settled" and 0 < actual <= amount
    sent = json.loads(conn.sent[0][2])
    url = sent["messages"][1]["content"][1]["image_url"]["url"]
    assert url == "data:image/jpeg;base64," + good_body["image"]["base64"]
    assert task(env, rid)[0] == "queued" and reservation(env, rid)[0] == "held"


def test_protocol_boundary_payload_dispatches_and_settles(paid, path):  # noqa: F811
    """Longest allowed description and the other protocol values still go out."""
    env = paid  # noqa: F811
    sends(env, "recognition", 1)
    body = photo() | {"user_description": "饭" * 1000, "intent": "append"}
    rid, _ = submit(env, body)
    conn = FakeConnection(
        FakeResponse(200, [json.dumps(completion("recognition")).encode()])
    )
    worker = Worker(
        env.queue, RealVisionProvider(env.queue.cfg, connection_factory=conn)
    )
    path.events.clear()
    assert worker.run_one()
    assert opens_around_lock(path) == expected_opens(path)
    assert len(conn.sent) == 1 and consumed(env) == 1
    assert task(env, rid)[0] == "succeeded"
    state, amount, actual = reservation(env, rid)
    assert state == "settled" and 0 < actual <= amount
    sent = json.loads(conn.sent[0][2])
    assert sent["messages"][1]["content"][0]["text"].endswith("饭" * 1000)
    url = sent["messages"][1]["content"][1]["image_url"]["url"]
    assert url == "data:image/jpeg;base64," + body["image"]["base64"]
