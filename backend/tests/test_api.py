import base64
import hashlib
import io
import json
import socket
from uuid import uuid4
import pytest
from PIL import Image
from fastapi.testclient import TestClient
from app.config import Settings
from app.db import Base
from app.main import create_app
from app.provider import BUNDLE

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
    result = client.post(
        "/v1/ai/recipe-recommendations",
        json=body,
        headers={"Idempotency-Key": body["operation_id"]},
    )
    assert result.status_code == 202
    assert json.loads(result.json()["result"]["content"])["recommendations"] == []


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
    assert len(schema["paths"]) == 20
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
