"""USB-loopback relay for the reviewed API and Worker with a synthetic SQLite DB."""

import argparse
import json
import re
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from uuid import uuid4

PORT = 39141
DELAYS = {
    "fast": (80, 670),
    "slow": (80, 3_720),
    "back": (80, 180),
    "timeout": (80, 1_250),
    "rate": (None, None),
}


def outbound_blocked(*_args, **_kwargs):
    raise PermissionError("The Mock server cannot initiate network connections")


socket.socket.connect = outbound_blocked
socket.socket.connect_ex = outbound_blocked
socket.create_connection = outbound_blocked

from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import Settings
from app.db import AIRequest, Base
from app.gateway_provider import FakeProvider
from app.mail import TestMailbox
from app.main import create_app
from app.worker import Worker
from test_auth import headers, login, register_ai

lock = threading.Lock()
plans = {}
operations = {}
armed = None


def event(phase, **fields):
    print(
        json.dumps(
            {
                "event": "k60.mock",
                "phase": phase,
                "at_ms": time.time_ns() // 1_000_000,
                "mono_ms": time.monotonic_ns() / 1_000_000,
                **fields,
            },
            ensure_ascii=False,
        ),
        flush=True,
    )


def identity(plan):
    return {
        key: plan.get(key) for key in ("label", "mode", "operation_id", "request_id")
    }


def run_worker(plan):
    queue_ms, provider_ms = DELAYS[plan["mode"]]
    time.sleep(queue_ms / 1_000)

    class DelayedMock(FakeProvider):
        def execute(self, kind, request):
            time.sleep(provider_ms / 1_000)
            return super().execute(kind, request)

    sample = json.loads(fixture_content)
    sample["food_items"][0]["display_name"] = plan["food"]
    provider = DelayedMock(
        "timeout" if plan["mode"] == "timeout" else "success",
        recognition_fixture=json.dumps(sample, ensure_ascii=False),
    )
    settled = Worker(app.state.queue, provider).run_one()
    event(
        "worker_returned", **identity(plan), settled=settled, fake_calls=provider.calls
    )


class Handler(BaseHTTPRequestHandler):
    def log_message(self, _message, *_args):
        pass

    def reply(self, code, payload):
        data = json.dumps(payload, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def read_body(self):
        size = int(self.headers.get("Content-Length", "0"))
        if not 0 < size <= 7 * 1024 * 1024:
            raise ValueError("Invalid Mock request length")
        return json.loads(self.rfile.read(size))

    def do_POST(self):
        global armed
        try:
            data = self.read_body()
            if self.path == "/_diag/arm":
                label, mode, food = data["label"], data["mode"], data["food"]
                assert re.fullmatch(r"[a-z0-9-]{1,48}", label)
                assert mode in DELAYS and food in {
                    "米饭",
                    "面条",
                    "燕麦",
                    "南瓜",
                    "水饺",
                    "青菜",
                }
                with lock:
                    assert armed is None and label not in plans
                    armed = {
                        "label": label,
                        "mode": mode,
                        "food": food,
                        "auth": headers(login(authenv, email)),
                        "gate": threading.Event(),
                        "calls": [],
                    }
                    plans[label] = armed
                event(
                    "armed", label=label, mode=mode, food=food, delays_ms=DELAYS[mode]
                )
                return self.reply(200, {"label": label})
            if self.path == "/_diag/release":
                plan = plans[data["label"]]
                assert (
                    plan["mode"] == "back"
                    and plan.get("get_held")
                    and not plan["gate"].is_set()
                )
                event("release", **identity(plan))
                plan["gate"].set()
                return self.reply(200, identity(plan))
            if self.path != "/v1/ai/recognitions":
                return self.reply(404, {"error": {"code": "mock_route_unavailable"}})

            operation = str(data["operation_id"])
            assert operation == self.headers.get("Idempotency-Key")
            with lock:
                assert armed is not None and operation not in operations
                plan = armed
                armed = None
                plan["operation_id"] = operation
                plan["calls"].append("POST")
                operations[operation] = plan

            if plan["mode"] == "rate":
                time.sleep(1)
                settings.ai_creates_per_minute = 1
            try:
                response = api.post(
                    self.path,
                    json=data,
                    headers={
                        **plan["auth"],
                        "Idempotency-Key": operation,
                    },
                )
            finally:
                settings.ai_creates_per_minute = 100
            body = response.json()
            plan["request_id"] = (
                body.get("request_id") if response.status_code == 202 else None
            )
            event(
                "submit",
                **identity(plan),
                status=response.status_code,
                jpeg_sha256=data["image"]["sha256"],
                http_trace_id=response.headers["x-request-id"],
            )
            if plan["mode"] == "rate":
                assert (
                    response.status_code == 429
                    and body["error"]["code"] == "rate_limited"
                )
                with Session(app.state.engine) as db:
                    rows = db.scalar(
                        select(func.count())
                        .select_from(AIRequest)
                        .where(AIRequest.operation_id == operation)
                    )
                assert rows == 0
                event(
                    "rejected_before_enqueue",
                    **identity(plan),
                    queue_rows=rows,
                    error="rate_limited",
                )
            else:
                assert response.status_code == 202 and plan["request_id"]
                threading.Thread(target=run_worker, args=(plan,), daemon=True).start()
            return self.reply(response.status_code, body)
        except (AssertionError, KeyError, ValueError, TypeError, TimeoutError) as error:
            event("invalid_mock_request", path=self.path, error=type(error).__name__)
            return self.reply(409, {"error": {"code": "invalid_mock_request"}})

    def do_GET(self):
        if self.path == "/_diag/ready":
            return self.reply(
                200,
                {
                    "provider": settings.provider,
                    "allow_real_ai": settings.allow_real_ai,
                    "database": "sqlite",
                    "outbound_connect": "denied",
                },
            )
        if self.path.startswith("/_diag/status/"):
            plan = plans.get(self.path.removeprefix("/_diag/status/"))
            return (
                self.reply(
                    200,
                    {
                        **identity(plan),
                        "calls": plan["calls"],
                        "get_held": bool(plan.get("get_held")),
                    },
                )
                if plan
                else self.reply(404, {})
            )
        if not self.path.startswith("/v1/ai/operations/"):
            return self.reply(404, {})
        plan = operations.get(self.path.removeprefix("/v1/ai/operations/"))
        if plan is None:
            return self.reply(404, {"error": {"code": "not_found"}})
        plan["calls"].append("GET")
        event("get_received", **identity(plan))
        if plan["mode"] == "back" and not plan["gate"].is_set():
            plan["get_held"] = True
            event("get_held", **identity(plan), timeout_ms=13_000)
            if not plan["gate"].wait(13):
                event("gate_expired", **identity(plan))
                return self.reply(504, {"error": {"code": "mock_gate_expired"}})
        response = api.get(self.path, headers=plan["auth"])
        body = response.json()
        event(
            "get_response",
            **identity(plan),
            state=body.get("state"),
            status=response.status_code,
        )
        try:
            self.reply(response.status_code, body)
        except (BrokenPipeError, ConnectionResetError):
            event("client_disconnected", **identity(plan))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("data", type=Path)
    parser.add_argument("fixtures", type=Path)
    args = parser.parse_args()
    args.data.mkdir(parents=True, exist_ok=False)
    marker = args.data / "dispatch-epoch"
    marker.write_text(str(uuid4()))
    settings = Settings(
        _env_file=None,
        environment="test",
        service_role="api",
        provider="mock",
        allow_real_ai=False,
        database_url=f"sqlite:///{args.data / 'mock.sqlite'}",
        auth_mode="account",
        auth_pepper=uuid4().hex + uuid4().hex,
        dispatch_marker_file=str(marker),
        mock_mail_capture=False,
        mock_auto_allowance=False,
        ai_creates_per_minute=100,
        mock_recognition_fixture_file=None,
        content_key_file=None,
        health_content_key_file=None,
        real_ai_policy_file=None,
        deepseek_key_file=None,
    )
    assert settings.provider == "mock" and not settings.allow_real_ai
    fixture_content = json.loads(args.fixtures.read_text())[0]["content"]
    mailer = TestMailbox()
    app = create_app(settings, mailer=mailer)
    Base.metadata.create_all(app.state.engine)
    api = TestClient(app)
    authenv = (api, mailer, [int(time.time())], app)
    email = register_ai(authenv)
    try:
        socket.create_connection(("192.0.2.1", 443), timeout=1)
    except PermissionError:
        event(
            "outbound_probe_blocked", address="TEST-NET-1", socket_connect_called=False
        )
    else:
        raise AssertionError("outbound probe unexpectedly passed")
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    event(
        "ready",
        bind=server.server_address[0],
        port=PORT,
        provider=settings.provider,
        allow_real_ai=settings.allow_real_ai,
        database="sqlite",
        delays_ms=DELAYS,
    )
    server.serve_forever()
