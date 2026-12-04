import base64
import hashlib
import io
import json
import os
import socket
from uuid import uuid4
import pytest
from PIL import Image
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.pool import QueuePool, SingletonThreadPool
from app.config import Settings
from app.db import Base
from app.main import RequestLimits, create_app
from app.provider import BUNDLE, CENTRAL_MEAL_V2

TOKEN = "synthetic-local-test-token-only"


@pytest.fixture
def client(tmp_path, monkeypatch):
    def blocked(*args, **kwargs):
        raise AssertionError("outbound socket forbidden")

    monkeypatch.setattr(socket, "create_connection", blocked)
    monkeypatch.setattr(socket.socket, "connect", blocked)
    app = create_app(
        Settings(
            mock_access_token=TOKEN,
            auth_mode="legacy_mock",
            environment="test",
            database_url=f"sqlite:///{tmp_path}/test.sqlite",
        )
    )
    Base.metadata.create_all(app.state.engine)
    with TestClient(app) as c:
        c.headers["Authorization"] = f"Bearer {TOKEN}"
        yield c
    app.state.engine.dispose()


def payload():
    image = io.BytesIO()
    Image.new("RGB", (2, 2)).save(image, "JPEG")
    raw = image.getvalue()
    return {
        "operation_id": str(uuid4()),
        "consent_version": "cost-notice-v1",
        "image": {
            "mime": "image/jpeg",
            "base64": base64.b64encode(raw).decode(),
            "sha256": hashlib.sha256(raw).hexdigest(),
        },
    }


def send(client, body):
    return client.post(
        "/v1/ai/recognitions",
        json=body,
        headers={"Idempotency-Key": body["operation_id"]},
    )


def test_flow(client):
    body = payload()
    response = send(client, body)
    assert response.status_code == 202
    result = response.json()
    assert result["prompt_version"] == CENTRAL_MEAL_V2
    assert json.loads(result["result"]["content"]) == {
        "format": CENTRAL_MEAL_V2,
        "meal_name": None,
        "unreliable_image": False,
    }
    assert send(client, body).json() == result
    path = "/v1/ai/requests/" + result["request_id"]
    assert client.get(path).json() == result
    assert client.post(path + "/cancel").json()["state"] == "succeeded"
    assert client.post(path + "/ack").json()["acked"]
    assert client.post(path + "/ack").json()["acked"]
    body["user_description"] = "different"
    assert send(client, body).status_code == 409


@pytest.mark.parametrize("path", ["/health/live", "/health/ready"])
def test_health(client, path):
    assert client.get(path).status_code == 200


def legacy_settings(**overrides):
    return Settings(
        mock_access_token=TOKEN,
        auth_mode="legacy_mock",
        environment="test",
        **overrides,
    )


def test_entry_limits_and_pool_defaults(tmp_path):
    # File SQLite by default; the isolated PostgreSQL when the suite runs on it.
    url = os.getenv("QINGSHI_AUTH_TEST_DATABASE", f"sqlite:///{tmp_path}/limits.sqlite")
    app = create_app(legacy_settings(database_url=url))
    pool = app.state.engine.pool
    assert type(pool) is QueuePool
    assert (pool.size(), pool._max_overflow, pool.timeout()) == (10, 10, 30)
    with app.state.engine.connect() as conn:
        assert conn.execute(text("SELECT 1")).scalar_one() == 1
    (limits,) = [m for m in app.user_middleware if m.cls is RequestLimits]
    assert (limits.kwargs["peer_limit"], limits.kwargs["preauth_limit"]) == (32, 32)
    app.state.engine.dispose()


@pytest.mark.parametrize("url", ["sqlite://", "sqlite:///:memory:"])
def test_in_memory_sqlite_app_starts_and_queries(url):
    app = create_app(legacy_settings(database_url=url))
    assert type(app.state.engine.pool) is SingletonThreadPool
    with app.state.engine.connect() as conn:
        assert conn.execute(text("SELECT 1")).scalar_one() == 1
    app.state.engine.dispose()


@pytest.mark.parametrize(
    "field,value",
    [
        ("peer_body_concurrency", 0),
        ("peer_body_concurrency", 65),
        ("preauth_concurrency", 0),
        ("preauth_concurrency", 33),
        ("db_pool_size", 0),
        ("db_pool_size", 21),
        ("db_max_overflow", -1),
        ("db_max_overflow", 21),
    ],
)
def test_entry_limits_and_pool_bounds(field, value):
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        legacy_settings(**{field: value})


@pytest.mark.parametrize(
    "limits",
    [
        dict(
            peer_body_concurrency=1,
            preauth_concurrency=1,
            db_pool_size=1,
            db_max_overflow=0,
        ),
        dict(
            peer_body_concurrency=64,
            preauth_concurrency=32,
            db_pool_size=20,
            db_max_overflow=20,
        ),
    ],
)
def test_entry_limits_and_pool_accept_their_range(limits):
    cfg = legacy_settings(**limits)
    assert {name: getattr(cfg, name) for name in limits} == limits


def test_recognition_decode_does_not_block_event_loop(client, monkeypatch):
    import threading
    from concurrent.futures import ThreadPoolExecutor

    body = payload()
    decoding = threading.Event()
    release = threading.Event()
    original = Image.Image.load

    def slow_load(image):
        decoding.set()
        if not release.wait(5):
            raise RuntimeError("test decode was not released")
        return original(image)

    monkeypatch.setattr(Image.Image, "load", slow_load)
    with ThreadPoolExecutor(max_workers=2) as pool:
        recognition = pool.submit(send, client, body)
        try:
            assert decoding.wait(2)
            health = pool.submit(client.get, "/health/live")
            assert health.result(timeout=1).status_code == 200
        finally:
            release.set()
        assert recognition.result(timeout=5).status_code == 202


@pytest.mark.parametrize("change", ["hash", "extra", "key", "auth", "mime"])
def test_errors(client, change):
    body = payload()
    if change == "hash":
        body["image"]["sha256"] = "0" * 64
    if change == "extra":
        body["api_key"] = "secret"
    if change == "mime":
        body["image"]["mime"] = "image/png"
    if change == "auth":
        client.headers.pop("Authorization")
    response = (
        client.post("/v1/ai/recognitions", json=body)
        if change == "key"
        else send(client, body)
    )
    assert response.status_code in (401, 409, 422)
    assert set(response.json()) == {"error", "request_id"}
    assert response.json()["error"]["delivery"] == "not_sent"


def test_recipe(client):
    body = {
        "operation_id": str(uuid4()),
        "consent_version": "recipe-send-v2",
        "catalog_version": BUNDLE["catalog_version"],
        "question": "晚饭吃什么",
    }
    path = "/v1/ai/recipe-recommendations"
    headers = {"Idempotency-Key": body["operation_id"]}
    result = client.post(path, json=body, headers=headers)
    assert result.status_code == 202
    assert json.loads(result.json()["result"]["content"])["recommendations"] == []
    invalid = client.post(
        path, json=body, headers=headers | {"Authorization": "Bearer invalid"}
    )
    assert (invalid.status_code, invalid.json()["error"]["code"]) == (401, "auth")


def test_unknown(client):
    assert client.get("/v1/ai/requests/" + str(uuid4())).status_code == 404


def test_no_sensitive_logging(client, caplog):
    caplog.set_level("INFO", logger="qingshi.audit")
    body = payload()
    body["user_description"] = "PRIVATE_PROMPT_SENTINEL"
    send(client, body)
    client.post("/v1/ai/recognitions", json={"token": "PRIVATE_TOKEN_SENTINEL"})
    assert "PRIVATE_" not in caplog.text
    assert TOKEN not in caplog.text
    assert body["image"]["base64"] not in caplog.text


@pytest.mark.parametrize(
    "config",
    [{"provider": "deepseek"}, {"allow_real_ai": True}, {"environment": "production"}],
)
def test_fail_closed(config):
    with pytest.raises(ValueError):
        Settings(
            mock_access_token=TOKEN,
            auth_mode="legacy_mock",
            **({"environment": "test"} | config),
        )


def test_openapi(client):
    schema = client.get("/openapi.json").json()
    assert len(schema["paths"]) == 30
    assert all(
        "post" in schema["paths"][f"/v1/sync/photos/{action}"]
        for action in ("consent", "upload", "download", "verify")
    )
    assert schema["paths"]["/v1/me/agreements"]["put"]["security"]
    assert {
        "/v1/recipes",
        "/v1/recipes/{recipe_id}",
        "/v1/recipes/{recipe_id}/cover/{revision}",
    } <= schema["paths"].keys()
    assert schema["paths"]["/v1/ai/recognitions"]["post"]["security"]


def test_queued_cancel_and_ack(client):
    from sqlalchemy.orm import Session
    from app.db import AIRequest

    id = str(uuid4())
    with Session(client.app.state.engine) as db:
        db.add(
            AIRequest(
                id=id,
                owner="m1-local-principal",
                operation_id=str(uuid4()),
                payload_hash="0" * 64,
                kind="recognition",
                state="queued",
                prompt_version="food-portion-v8",
                result=None,
                acked=False,
            )
        )
        db.commit()
    path = "/v1/ai/requests/" + id
    assert client.post(path + "/ack").status_code == 409
    assert client.post(path + "/cancel").json()["state"] == "cancelled"
    assert client.post(path + "/cancel").json()["state"] == "cancelled"


def test_body_limit(client):
    response = client.post("/v1/ai/recognitions", content=b"x" * (7 * 1024 * 1024 + 1))
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "payload_too_large"


def test_isolation(client):
    from sqlalchemy.orm import Session
    from app.db import AIRequest

    id = str(uuid4())
    with Session(client.app.state.engine) as db:
        db.add(
            AIRequest(
                id=id,
                owner="other",
                operation_id=str(uuid4()),
                payload_hash="0" * 64,
                kind="recognition",
                state="queued",
                prompt_version="food-portion-v8",
                acked=False,
            )
        )
        db.commit()
    assert client.get("/v1/ai/requests/" + id).status_code == 404


def test_persistent_replay(client):
    body = payload()
    original = send(client, body).json()
    settings = Settings(
        mock_access_token=TOKEN,
        auth_mode="legacy_mock",
        environment="test",
        database_url=str(client.app.state.engine.url),
    )
    app = create_app(settings)
    with TestClient(app) as second:
        second.headers["Authorization"] = f"Bearer {TOKEN}"
        assert send(second, body).json() == original
    app.state.engine.dispose()


def test_concurrent_provider_executes_once(tmp_path):
    import threading
    from concurrent.futures import ThreadPoolExecutor
    from app.provider import MockProvider

    class CountingProvider(MockProvider):
        def __init__(self):
            self.calls = 0
            self.lock = threading.Lock()

        def complete(self, kind):
            with self.lock:
                self.calls += 1
            return super().complete(kind)

    provider = CountingProvider()
    app = create_app(
        Settings(
            mock_access_token=TOKEN,
            auth_mode="legacy_mock",
            environment="test",
            database_url=f"sqlite:///{tmp_path}/race.sqlite",
            photo_upload_concurrency=16,
        ),
        provider,
    )
    Base.metadata.create_all(app.state.engine)
    body = payload()

    def submit(_):
        with TestClient(app) as c:
            c.headers["Authorization"] = f"Bearer {TOKEN}"
            return send(c, body)

    with ThreadPoolExecutor(max_workers=8) as pool:
        responses = list(pool.map(submit, range(16)))
    assert all(r.status_code == 202 for r in responses)
    assert len({r.json()["request_id"] for r in responses}) == 1
    assert provider.calls == 1
    id = responses[0].json()["request_id"]
    with TestClient(app) as c:
        c.headers["Authorization"] = f"Bearer {TOKEN}"
        for _ in range(5):
            assert c.get("/v1/ai/requests/" + id).status_code == 200
    assert provider.calls == 1
    app.state.engine.dispose()


@pytest.mark.parametrize("declared", [None, b"1", b"bad", b"00007340033"])
@pytest.mark.parametrize("path", ["/v1/ai/recognitions", "/unmatched", "/health/live/"])
def test_asgi_request_limit_counts_actual_chunks(client, declared, path):
    limit = 7 * 1024 * 1024
    messages = [
        {"type": "http.request", "body": b" " * limit, "more_body": True},
        {"type": "http.request", "body": b"x", "more_body": False},
    ]
    received, emitted = call_asgi(client.app, path, declared, messages)
    assert len(received) == (0 if declared == b"00007340033" else 2)
    assert emitted[0]["status"] == 413
    assert json.loads(emitted[1]["body"])["error"]["code"] == "payload_too_large"


@pytest.mark.parametrize(
    "path,other_path",
    [
        ("/v1/ai/recognitions", "/v1/ai/recognitions"),
        ("/v1/sync/photos/upload", "/v1/sync/photos/verify"),
    ],
)
def test_heavy_group_concurrency_rejects_before_reading_another_body(path, other_path):
    import asyncio
    import threading
    from concurrent.futures import ThreadPoolExecutor

    entered = threading.Event()
    release = threading.Event()

    async def inner(_scope, _receive, send):
        entered.set()
        await asyncio.to_thread(release.wait, 2)
        await send({"type": "http.response.start", "status": 202, "headers": []})
        await send({"type": "http.response.body", "body": b"{}"})

    other_token = "synthetic-second-account-token"

    def authenticate(_group, credentials):
        if credentials.credentials not in {TOKEN, other_token}:
            from app.auth import Fault

            raise Fault(401, "auth")
        return credentials.credentials, object()

    app = RequestLimits(
        inner,
        max_body_bytes=1024,
        photo_upload_concurrency=1,
        authenticate=authenticate,
    )
    messages = [{"type": "http.request", "body": b" ", "more_body": False}]
    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(call_asgi, app, path, None, messages)
        assert entered.wait(1)
        unauthenticated_read, unauthenticated = call_asgi(
            app, path, None, messages, token="invalid-credential"
        )
        assert unauthenticated_read == []
        assert unauthenticated[0]["status"] == 401
        rejected_read, rejected = pool.submit(
            call_asgi, app, other_path, None, messages, token=other_token
        ).result(timeout=2)
        assert rejected_read == []
        assert rejected[0]["status"] == 429
        assert (b"retry-after", b"5") in rejected[0]["headers"]
        assert json.loads(rejected[1]["body"])["error"] == {
            "code": "rate_limited",
            "message": "rate_limited",
            "retryable": False,
            "delivery": "not_sent",
        }
        release.set()
        _, accepted = first.result(timeout=2)
        assert accepted[0]["status"] == 202

    _, after_release = call_asgi(app, other_path, None, messages)
    assert after_release[0]["status"] == 202


def call_asgi(app, path, length, messages, method="POST", token=TOKEN):
    import asyncio

    received, emitted = [], []
    headers = [
        (b"content-type", b"application/json"),
        (b"authorization", f"Bearer {token}".encode()),
    ]
    if length is not None:
        headers.append((b"content-length", length))
    scope = {
        "type": "http",
        "method": method,
        "path": path,
        "headers": headers,
        "query_string": b"",
        "root_path": "",
        "scheme": "http",
    }
    available = iter(messages)

    async def receive():
        message = next(available)
        received.append(message)
        return message

    async def send(message):
        emitted.append(message)

    asyncio.run(app(scope, receive, send))
    return received, emitted


def test_docs_returns_413_for_an_unread_oversized_body(client):
    received, emitted = call_asgi(
        client.app,
        "/docs",
        None,
        [
            {"type": "http.request", "body": b" " * (7 * 1024 * 1024), "more_body": True},
            {"type": "http.request", "body": b"x", "more_body": False},
        ],
        method="GET",
    )
    assert len(received) == 2
    assert emitted[0]["status"] == 413
    assert len(emitted) == 2


@pytest.mark.parametrize("path", ["/v1/ai/recognitions", "/unmatched"])
def test_disconnect_during_body_never_sends_response(client, path):
    received, emitted = call_asgi(
        client.app,
        path,
        None,
        [
            {"type": "http.request", "body": b"{", "more_body": True},
            {"type": "http.disconnect"},
        ],
    )
    assert len(received) == 2
    assert emitted == []


def test_bodyless_handler_can_read_cached_body_and_only_receives_each_chunk_once(
    client,
):
    from fastapi import Request

    async def repeat(request):
        first = await request.body()
        assert first is await request.body()
        return json.loads(first)

    # The handler accepts a Request but has no typed FastAPI body parameter.
    repeat.__annotations__["request"] = Request
    client.app.post("/repeat")(repeat)
    received, emitted = call_asgi(
        client.app,
        "/repeat",
        b"1",
        [
            {"type": "http.request", "body": b'{"ok":', "more_body": True},
            {"type": "http.request", "body": b"true}", "more_body": False},
        ],
    )
    assert len(received) == 2
    assert emitted[0]["status"] == 200
    assert json.loads(emitted[1]["body"]) == {"ok": True}


def test_reading_an_oversized_body_precedes_bodyless_mutation(client):
    from fastapi import Request

    mutations = []

    async def mutate(request: Request):
        mutations.append(True)
        return {}

    client.app.post("/mutate")(mutate)
    _, emitted = call_asgi(
        client.app,
        "/mutate",
        b"1",
        [
            {
                "type": "http.request",
                "body": b" " * (7 * 1024 * 1024),
                "more_body": True,
            },
            {"type": "http.request", "body": b"x", "more_body": False},
        ],
    )
    assert emitted[0]["status"] == 413
    assert not mutations


@pytest.mark.parametrize(
    "method,path", [("POST", "/v1/ai/recognitions"), ("GET", "/docs")]
)
def test_slow_body_times_out_and_releases_slot(method, path):
    import asyncio

    async def inner(_scope, receive, send):
        if method == "POST":
            await receive()
            pytest.fail("timed out request must not reach the handler")
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"{}"})

    def authenticate(_group, _credentials):
        return "account", object()

    app = RequestLimits(
        inner,
        max_body_bytes=1024,
        photo_upload_concurrency=1,
        authenticate=authenticate,
        body_timeout=0.01,
        peer_limit=1,
    )

    async def run():
        emitted = []

        async def slow_receive():
            await asyncio.sleep(1)

        async def send(message):
            emitted.append(message)

        await app(
            {
                "type": "http",
                "method": method,
                "path": path,
                "headers": [(b"authorization", b"Bearer synthetic")],
            },
            slow_receive,
            send,
        )
        assert emitted[0]["status"] == 408
        assert json.loads(emitted[1]["body"])["error"]["code"] == "request_timeout"

    asyncio.run(run())
    asyncio.run(run())
