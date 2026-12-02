# ruff: noqa: F811
"""M3-B.0.1: wire golden, vision JSON mode, disabled live transport, restore safety.

No upstream sockets: conftest blocks connect(); transports use fake connections.
"""

import copy
import hashlib
import http.client
import json
import os
from pathlib import Path
import ssl
from uuid import uuid4
import pytest
from pydantic import ValidationError
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from test_queue import env, submit, status, reservation  # noqa: F401
from test_auth import ai, headers, authenv  # noqa: F401
from test_api import payload
from test_provider_safety import completion, provider, enable_vault
from app.auth import Fault
from app.config import Settings
from app.content_vault import ContentVault
from app.db import AIAttempt, AIControl, AIPayload, AIRequest, AIResult
from app.deepseek_provider import (
    DeepSeekProvider,
    FakeHTTPTransport,
    HTTPResponse,
    ProviderDisabled,
    ENDPOINT,
    encode_body,
    prepare_body,
)
from app import deepseek_transport
from app.deepseek_transport import LiveHTTPSTransport, load_api_key, tls_context
from app.gateway_provider import FakeProvider, build_request
from app.provider import BUNDLE
from app.queue import Queue
from app.worker import Worker

GOLDEN = json.loads(
    (Path(__file__).parents[1] / "contracts/wire-golden.json").read_text()
)
KEY = "sk-synthetic-transport-fixture-m3b01"


def recognition(env, description=None):
    body = payload()
    if description:
        body["user_description"] = description
    r = env.client.post(
        "/v1/ai/recognitions",
        json=body,
        headers=headers(env.tokens) | {"Idempotency-Key": body["operation_id"]},
    )
    assert r.status_code == 202, r.text
    return r.json()["request_id"], body


# ---- Task 1: JSON mode and request-body golden -------------------------------


@pytest.mark.parametrize("i", range(len(GOLDEN["cases"])))
def test_wire_bytes_match_client_golden(i, baseline_food_system, monkeypatch):
    monkeypatch.setitem(BUNDLE, "food_system", baseline_food_system)
    case = GOLDEN["cases"][i]
    body = prepare_body(case["kind"], build_request(case["kind"], case["payload"]))
    wire = encode_body(body)
    assert hashlib.sha256(wire).hexdigest() == case["sha256"]
    assert ("response_format" in body) == (case["kind"] == "recipe")


def test_vision_json_mode_true_is_not_a_server_path():
    """Client jsonMode=true is a diagnostics toggle; server keeps the default off."""
    case = GOLDEN["cases"][0]
    body = build_request("recognition", case["payload"])
    forced = copy.deepcopy(body) | {"response_format": {"type": "json_object"}}
    p, t = provider()
    with pytest.raises(ValueError):
        p.execute("recognition", forced)
    recipe = build_request("recipe", GOLDEN["cases"][4]["payload"])
    recipe.pop("response_format")
    with pytest.raises(ValueError):
        p.execute("recipe", recipe)
    assert not t.calls


def test_recognition_request_sent_without_response_format(env):
    rid, body = recognition(env, "  一碗米饭  ")
    p, t = provider(completion("recognition"))
    assert Worker(env.queue, p).run_one()
    url, sent, _, _ = t.calls[0]
    assert url == ENDPOINT and "response_format" not in sent
    assert sent["messages"][1]["content"][0]["text"].endswith("用户补充线索：一碗米饭")
    assert status(env, rid).json()["state"] == "succeeded"


VISION_CONTENT = json.dumps(
    {
        "food_items": [],
        "shared_plate_or_portion_ambiguous": False,
        "unreliable_image": False,
        "uncertainty_notes": [],
    },
    ensure_ascii=False,
)


@pytest.mark.parametrize(
    "case,state,reserved",
    [
        ("plain", "succeeded", "settled"),  # jsonMode=true style
        ("fenced", "succeeded", "settled"),  # jsonMode=false may add ```json
        ("blank", "failed", "settled"),  # JSON-mode blank / spaces
        ("prose", "failed", "settled"),  # non-JSON text without JSON mode
        ("truncated", "failed", "settled"),
        ("length", "failed", "settled"),
        ("array", "failed", "settled"),
        ("usage-missing", "succeeded", "unknown"),
        ("usage-inconsistent", "succeeded", "unknown"),
        ("usage-huge", "succeeded", "unknown"),
    ],
)
def test_vision_response_variants(env, case, state, reserved):
    rid, _ = recognition(env)
    raw = completion("recognition")
    message = raw["choices"][0]["message"]
    message["content"] = {
        "fenced": "```json\n" + VISION_CONTENT + "\n```",
        "blank": " " * 40,
        "prose": "这是一碗米饭。",
        "truncated": VISION_CONTENT[:30],
        "length": VISION_CONTENT[:30],
        "array": "[]",
    }.get(case, VISION_CONTENT)
    if case == "length":
        raw["choices"][0]["finish_reason"] = "length"
    if case == "usage-missing":
        raw.pop("usage")
    if case == "usage-inconsistent":
        raw["usage"]["prompt_cache_miss_tokens"] += 1
    if case == "usage-huge":
        raw["usage"]["completion_tokens"] = 10**12
    p, t = provider(raw)
    assert Worker(env.queue, p).run_one() and len(t.calls) == 1
    assert status(env, rid).json()["state"] == state
    assert reservation(env, rid)[0] == reserved
    assert not Worker(env.queue, p).run_one() and len(t.calls) == 1


def test_completion_over_max_tokens_closes_dispatch(env):
    """Usage beyond the reserved output bound is an overrun, never hidden."""
    submit(env)
    raw = completion()
    raw["usage"].update(completion_tokens=10_000_000, total_tokens=10_000_100)
    p, _ = provider(raw)
    assert Worker(env.queue, p).run_one()
    with Session(env.engine) as db:
        assert not db.get(AIControl, "global").dispatch_enabled
    assert ai(env.client, env.tokens).status_code == 503


# ---- Task 3: send-boundary, stop conditions, live transport -----------------


class AssertingTransport(FakeHTTPTransport):
    def __init__(self, env, outcome):
        super().__init__(outcome)
        self.env = env

    def post(self, url, body, headers, timeout):
        # A separate session sees the committed send boundary before any bytes go.
        with Session(self.env.engine) as db:
            row = db.scalar(select(AIRequest).where(AIRequest.state == "dispatching"))
            assert row is not None and row.delivery == "uncertain"
            assert db.scalar(
                select(func.count())
                .select_from(AIAttempt)
                .where(AIAttempt.request_id == row.id)
            )
        return super().post(url, body, headers, timeout)


def test_send_boundary_persisted_before_transport(env):
    rid = submit(env)
    t = AssertingTransport(env, HTTPResponse(200, json.dumps(completion()).encode()))
    assert Worker(env.queue, DeepSeekProvider(t)).run_one() and len(t.calls) == 1
    assert status(env, rid).json()["state"] == "succeeded"


@pytest.mark.parametrize("code", [401, 402])
def test_auth_or_balance_failure_stops_new_tasks(env, code):
    rid = submit(env)
    queued = submit(env)
    p, t = provider({"error": {"message": "synthetic"}}, code)
    # user concurrency 1: second request waits; first one fails with auth/balance.
    assert Worker(env.queue, p).run_one()
    assert ai(env.client, env.tokens).status_code == 503
    with pytest.raises(Fault):
        Worker(env.queue, p).run_one()
    states = sorted(reservation(env, r)[0] for r in (rid, queued))
    assert len(t.calls) == 1 and states == ["held", "unknown"]
    assert sorted(status(env, r).json()["state"] for r in (rid, queued)) == [
        "delivery_uncertain",
        "queued",
    ]


def key_file(tmp_path, value=KEY, mode=0o600):
    path = tmp_path / ("key-" + uuid4().hex)
    path.write_text(value + "\n")
    path.chmod(mode)
    return path


class FakeSock:
    def __init__(self):
        self.timeouts = []

    def settimeout(self, value):
        self.timeouts.append(value)


class FakeResponse:
    def __init__(self, status, chunks, on_read=None):
        self.status, self.chunks, self.on_read = status, list(chunks), on_read

    def read1(self, n):
        if self.on_read:
            self.on_read()
        if not self.chunks:
            return b""
        chunk = self.chunks.pop(0)
        if isinstance(chunk, Exception):
            raise chunk
        return chunk


class FakeConnection:
    def __init__(self, response=None, connect_error=None, response_error=None):
        self.response, self.connect_error = response, connect_error
        self.response_error, self.sent, self.closed = response_error, [], False
        self.args = None
        self.sock = FakeSock()

    def __call__(self, host, port, timeout, context):
        self.args = (host, port, timeout, context)
        return self

    def connect(self):
        if self.connect_error:
            raise self.connect_error

    def request(self, method, path, body, headers):
        self.sent.append((method, path, body, headers))

    def getresponse(self):
        if self.response_error:
            raise self.response_error
        return self.response

    def close(self):
        self.closed = True


def ok_body():
    return json.dumps(completion()).encode()


def recipe_body():
    case = GOLDEN["cases"][4]
    return prepare_body("recipe", build_request("recipe", case["payload"]))


def test_live_transport_default_is_disabled(tmp_path):
    assert deepseek_transport.LIVE_NETWORK_APPROVED is False
    with pytest.raises(ProviderDisabled):
        LiveHTTPSTransport(key_file(tmp_path))
    # Even with an injected connection, the provider refuses any non-fake transport.
    live = LiveHTTPSTransport(key_file(tmp_path), FakeConnection())
    with pytest.raises(ProviderDisabled):
        DeepSeekProvider(live).preflight()
    with pytest.raises(ValidationError):
        Settings(
            mock_access_token="x" * 24, auth_mode="legacy_mock", provider="deepseek"
        )
    with pytest.raises(ValidationError):
        Settings(
            mock_access_token="x" * 24, auth_mode="legacy_mock", allow_real_ai=True
        )


def test_tls_context_verifies_certificates():
    context = tls_context()
    assert context.verify_mode == ssl.CERT_REQUIRED and context.check_hostname
    assert context.minimum_version >= ssl.TLSVersion.TLSv1_2


def test_live_transport_fixed_host_exact_bytes_and_secret_handling(tmp_path, caplog):
    conn = FakeConnection(FakeResponse(200, [ok_body()]))
    live = LiveHTTPSTransport(key_file(tmp_path), conn)
    body = recipe_body()
    response = live.post(ENDPOINT, body, {"Authorization": "Bearer caller"}, 60)
    assert response.status == 200 and json.loads(response.body)["model"]
    host, port, timeout, context = conn.args
    assert (host, port, timeout) == ("api.deepseek.com", 443, 10)
    assert context.verify_mode == ssl.CERT_REQUIRED and context.check_hostname
    method, path, sent, h = conn.sent[0]
    assert (method, path) == ("POST", "/chat/completions") and sent == encode_body(body)
    assert h["Authorization"] == "Bearer " + KEY and conn.closed
    assert set(h) == {"Content-Type", "Accept", "Authorization", "User-Agent"}
    assert (
        KEY not in repr(live) and KEY not in str(vars(live)) and KEY not in caplog.text
    )
    assert all(0 < x <= 60 for x in conn.sock.timeouts)


@pytest.mark.parametrize(
    "url",
    [
        "http://api.deepseek.com/chat/completions",
        "https://api.deepseek.com.evil.example/chat/completions",
        "https://api.deepseek.com/beta/chat/completions",
        "https://127.0.0.1/chat/completions",
    ],
)
def test_live_transport_rejects_any_other_url_before_connecting(tmp_path, url):
    conn = FakeConnection(FakeResponse(200, [ok_body()]))
    live = LiveHTTPSTransport(key_file(tmp_path), conn)
    with pytest.raises(ValueError):
        live.post(url, recipe_body(), {}, 60)
    assert conn.args is None and not conn.sent


@pytest.mark.parametrize(
    "case", ["relative", "group-readable", "symlink", "short", "space", "non-ascii"]
)
def test_key_file_must_be_restricted_and_well_formed(tmp_path, case):
    path = key_file(tmp_path)
    if case == "relative":
        path = Path(os.path.relpath(path))
    if case == "group-readable":
        path.chmod(0o640)
    if case == "symlink":
        link = tmp_path / "link"
        link.symlink_to(path)
        path = link
    if case == "short":
        path = key_file(tmp_path, "sk-short")
    if case == "space":
        path = key_file(tmp_path, "sk-SYNTHETIC KEY-0123456789-abc")
    if case == "non-ascii":
        path = key_file(tmp_path, "sk-SYNTHETIC-钥匙-0123456789-abcdef")
    with pytest.raises(ValueError) as failure:
        load_api_key(path)
    assert "SYNTHETIC" not in str(failure.value)


class OfflineLive(FakeHTTPTransport):
    """Runs the live transport code over a fake connection; still offline."""

    def __init__(self, live):
        super().__init__(None)
        self.live = live

    def post(self, url, body, headers, timeout):
        self.calls.append((url, body, headers, timeout))
        return self.live.post(url, body, headers, timeout)


def live_provider(tmp_path, conn, clock=None):
    kwargs = {"clock": clock} if clock else {}
    return DeepSeekProvider(
        OfflineLive(LiveHTTPSTransport(key_file(tmp_path), conn, **kwargs))
    )


@pytest.mark.parametrize(
    "conn,code",
    [
        (
            FakeConnection(connect_error=ssl.SSLCertVerificationError("bad cert")),
            "disconnect",
        ),
        (FakeConnection(connect_error=TimeoutError()), "timeout"),
        (FakeConnection(connect_error=ConnectionRefusedError()), "disconnect"),
        (FakeConnection(response_error=TimeoutError()), "timeout"),
        (FakeConnection(response_error=http.client.BadStatusLine("x")), "disconnect"),
        (FakeConnection(response_error=http.client.RemoteDisconnected()), "disconnect"),
        (
            FakeConnection(FakeResponse(200, [b'{"id":', ConnectionResetError()])),
            "disconnect",
        ),
        (
            FakeConnection(FakeResponse(200, [b"x" * 600_000, b"y" * 600_000, b"z"])),
            "response_limit",
        ),
        (FakeConnection(FakeResponse(302, [b""])), "unknown"),
    ],
)
def test_live_transport_failures_are_uncertain_and_never_retried(
    env, tmp_path, conn, code
):
    rid = submit(env)
    p = live_provider(tmp_path, conn)
    assert Worker(env.queue, p).run_one()
    state = status(env, rid).json()
    assert (
        state["state"] == "delivery_uncertain"
        and state["error_code"] == "provider_" + code
    )
    assert reservation(env, rid)[0] == "unknown" and conn.closed
    assert not Worker(env.queue, p).run_one()
    with Session(env.engine) as db:
        assert db.scalar(select(func.count()).select_from(AIAttempt)) == 1


def test_live_transport_total_deadline_against_slow_drip(env, tmp_path):
    """Keep-alive blank lines must not extend the 60 s total deadline."""
    now = [0.0]

    def tick():
        now[0] += 7

    conn = FakeConnection(FakeResponse(200, [b"\n"] * 50, on_read=tick))
    rid = submit(env)
    p = live_provider(tmp_path, conn, clock=lambda: now[0])
    assert Worker(env.queue, p).run_one()
    assert status(env, rid).json()["error_code"] == "provider_timeout"
    assert reservation(env, rid)[0] == "unknown" and now[0] <= 70


def test_live_transport_bounds_request_size(tmp_path, monkeypatch):
    conn = FakeConnection(FakeResponse(200, [ok_body()]))
    live = LiveHTTPSTransport(key_file(tmp_path), conn)
    monkeypatch.setattr(deepseek_transport, "MAX_REQUEST_BYTES", 100)
    with pytest.raises(ValueError):
        live.post(ENDPOINT, recipe_body(), {}, 60)
    assert conn.args is None


# ---- Task 4: encryption failure and restore safety ---------------------------


def test_wrong_key_at_dispatch_never_sends(env, tmp_path):
    enable_vault(env, tmp_path)
    rid, _ = recognition(env)
    other = tmp_path / "rotated.key"
    other.write_bytes(os.urandom(32))
    other.chmod(0o600)
    env.queue.vault = ContentVault(other)  # key replaced without a keyring
    p, t = provider(completion("recognition"))
    with pytest.raises(Fault):
        Worker(env.queue, p).run_one()
    assert not t.calls
    with Session(env.engine) as db:
        assert db.get(AIRequest, rid).state == "queued"
        assert db.scalar(select(func.count()).select_from(AIAttempt)) == 0
    # Payload TTL expiry releases the hold without ever sending.
    env.now[0] += 86401
    env.queue.recover_and_clean()
    assert reservation(env, rid)[0] == "released" and not t.calls


def test_rotated_key_fails_closed_for_results_not_plaintext(env, tmp_path):
    enable_vault(env, tmp_path)
    rid = submit(env)
    assert Worker(env.queue).run_one()
    other = tmp_path / "rotated.key"
    other.write_bytes(os.urandom(32))
    other.chmod(0o600)
    env.queue.vault = ContentVault(other)
    assert status(env, rid).status_code == 503


def test_legacy_plaintext_blocked_and_untouched_with_key(env, tmp_path):
    rid = submit(env)
    assert Worker(env.queue).run_one()  # stored as plaintext (no key yet)
    with Session(env.engine) as db:
        before = copy.deepcopy(db.get(AIResult, rid).result)
    enable_vault(env, tmp_path)
    r = status(env, rid)
    assert (
        r.status_code == 503
        and r.json()["error"]["code"] == "unencrypted_content_blocked"
    )
    with Session(env.engine) as db:
        assert db.get(AIResult, rid).result == before


def test_restore_quarantine_prevents_duplicate_send(env):
    """Backup taken while queued; restored copy must never be dispatched again."""
    other = ai(env.client, env.tokens).json()["request_id"]  # queued
    with Session(env.engine) as db, db.begin():
        db.get(AIRequest, other).state = "dispatching"  # mid-flight at backup
        db.get(AIRequest, other).lease_until = env.now[0] + 100
    queued = submit(env)
    Path(env.queue.cfg.dispatch_marker_file).write_text(str(uuid4()))
    assert env.queue.quarantine_restored() == 2
    fake = FakeProvider()
    with pytest.raises(Fault):
        Worker(env.queue, fake).run_one()
    with Session(env.engine) as db, db.begin():
        db.get(
            AIControl, "global"
        ).dispatch_enabled = True  # switch alone cannot resume
    with pytest.raises(Fault, match="dispatch_isolated"):
        Worker(env.queue, fake).run_one()
    env.queue.resume_reviewed()
    assert not Worker(env.queue, fake).run_one() and fake.calls == 0
    for rid in (queued, other):
        assert status(env, rid).json()["state"] == "delivery_uncertain"
        assert reservation(env, rid)[0] == "unknown"
    with Session(env.engine) as db:
        assert db.scalar(select(func.count()).select_from(AIPayload)) == 0


def test_known_sensitive_values_absent_from_logs(env, tmp_path, caplog):
    enable_vault(env, tmp_path)
    rid, body = recognition(env, "PRIVATE-DESCRIPTION-SENTINEL")
    conn = FakeConnection(
        FakeResponse(401, [b'{"error":{"message":"PRIVATE-UPSTREAM"}}'])
    )
    p = live_provider(tmp_path, conn)
    caplog.set_level("DEBUG")
    assert Worker(env.queue, p).run_one()
    reopened = Queue(env.engine, env.queue.cfg, lambda: env.now[0])
    reopened.recover_and_clean()
    for secret in (
        KEY,
        "PRIVATE-DESCRIPTION",
        "PRIVATE-UPSTREAM",
        body["image"]["base64"],
    ):
        assert secret not in caplog.text
