"""Subprocess for the rollback drill, run with the archived backend on PYTHONPATH."""

import json
from pathlib import Path
import socket
import sys

from fastapi.testclient import TestClient

from app.auth import Fault
from app.config import Settings
from app.main import create_app
from app.real_vision_provider import RealVisionProvider
from app.worker import Worker
from test_api import payload
from test_auth import headers
from test_m3b01 import FakeConnection, FakeResponse
from test_provider_safety import completion


def no_network(*_args, **_kwargs):
    raise AssertionError("rollback drill cannot use sockets")


def main():
    socket.socket.connect = no_network
    socket.create_connection = no_network
    data = json.load(sys.stdin)
    cfg = Settings(
        environment="test",
        provider="mock",
        auth_mode="account",
        database_url=data["database_url"],
        auth_pepper=data["auth_pepper"],
        dispatch_marker_file=data["marker_file"],
        content_key_file=data["content_key_file"],
        deepseek_key_file=data["fixture_key_file"],
    )
    assert cfg.database_url.startswith("sqlite:///")
    # Prove the process is using the old app mounted beside its historical migrations.
    assert (
        Path(sys.modules[Worker.__module__].__file__)
        .resolve()
        .is_relative_to(Path.cwd())
    )
    app = create_app(cfg, clock=lambda: data["now"])
    raw = completion("recognition")
    transport = FakeConnection(FakeResponse(200, [json.dumps(raw).encode("utf-8")]))
    worker = Worker(
        app.state.queue,
        RealVisionProvider(cfg, connection_factory=transport),
        worker_id="historical-0021-" + data["phase"],
    )
    try:
        if data["phase"] == "reproduce":
            faults = []
            for _ in range(2):
                try:
                    worker.run_one()
                except Fault as error:
                    faults.append({"status": error.status, "code": error.code})
                else:
                    raise AssertionError("old Worker accepted a candidate payload")
            return {"faults": faults, "provider_posts": len(transport.sent)}

        assert data["phase"] == "after-drain"
        assert not worker.run_one()
        with TestClient(app) as api:
            auth = headers(data["tokens"])
            previous = data["legacy_body"]
            replay = api.post(
                "/v1/ai/recognitions",
                json=previous,
                headers=auth | {"Idempotency-Key": previous["operation_id"]},
            )
            assert replay.status_code == 202
            replay_result = replay.json()
            prior = api.get("/v1/ai/operations/" + data["v2_operation"], headers=auth)
            assert prior.status_code == 200
            assert not worker.run_one()
            fresh = payload()
            operation = fresh["operation_id"]
            ack = api.post(
                "/v1/ai/recognitions",
                json=fresh,
                headers=auth | {"Idempotency-Key": operation},
            )
            assert ack.status_code == 202 and ack.json()["state"] == "queued"
            assert worker.run_one()
            assert not worker.run_one()
            final = api.get("/v1/ai/operations/" + operation, headers=auth)
            assert final.status_code == 200
        [(method, path, _, _)] = transport.sent
        assert (method, path) == ("POST", "/chat/completions")
        return {
            "provider_posts": len(transport.sent),
            "replayed_legacy": replay_result,
            "polled_v2": prior.json(),
            "fresh_operation_id": operation,
            "fresh_result": final.json(),
        }
    finally:
        app.state.engine.dispose()


if __name__ == "__main__":
    sys.stdout.write(json.dumps(main(), ensure_ascii=False) + "\n")
