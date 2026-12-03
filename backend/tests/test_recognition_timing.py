"""Exercise the real gateway and worker with synthetic images, SQLite and virtual clocks."""

import json
import logging
import os
from pathlib import Path

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db import AIRequest

from app.gateway_provider import FakeProvider
from app.worker import Worker
from test_auth import authenv, headers, login  # noqa: F401
from test_queue import env  # noqa: F401
from test_s1_s6_queue import post_recognition


@pytest.fixture(autouse=True)
def isolated_sqlite(monkeypatch):
    monkeypatch.delenv("QINGSHI_AUTH_TEST_DATABASE", raising=False)


def test_recognition_timing_mock(env, caplog, monkeypatch):  # noqa: F811
    assert env.engine.dialect.name == "sqlite"
    caplog.set_level(logging.INFO, logger="qingshi")
    now_ms = 1_800_000_000_000
    provider_ns = 5_000_000_000
    monkeypatch.setattr(env.queue, "now_ms", lambda: now_ms)
    monkeypatch.setattr("app.worker.monotonic_ns", lambda: provider_ns)

    def advance(ms):
        nonlocal now_ms, provider_ns
        now_ms += ms
        provider_ns += ms * 1_000_000

    scenarios = {
        "control": (100, 200, 300, "success"),
        "queue": (600, 200, 300, "success"),
        "provider": (100, 700, 300, "success"),
        "poll": (100, 200, 800, "success"),
        "failed": (100, 200, 300, "5xx"),
        "timeout": (100, 200, 300, "timeout"),
        "missing": (100, 200, 300, "success"),
        "retry": (100, 200, 300, "success"),
        "left_back": (100, 200, 300, "success"),
        "left_home": (100, 200, 300, "success"),
        "left_hardware": (100, 200, 300, "success"),
        "cancelled": (100, None, 300, None),
    }
    recognition_fixture = json.loads(
        Path(__file__).with_name("fixtures.json").read_text()
    )[0]["content"]
    all_events, responses = [], {}
    for name, (queue_ms, provider_ms, poll_ms, mode) in scenarios.items():
        caplog.clear()
        # Keep one recognition per synthetic minute so admission limits are exercised unchanged.
        advance(61_000)
        env.now[0] = now_ms // 1000
        if name == "left_back":
            # The virtual run spans the access token's ten-minute lifetime.
            env.tokens = login(env.auth, env.email)
        response, body = post_recognition(env.client, env.tokens)
        assert response.status_code == 202, response.text
        submitted = response.json()
        request_id, operation_id = submitted["request_id"], body["operation_id"]
        path = "/v1/ai/operations/" + operation_id
        auth = headers(env.tokens)
        assert env.client.get(path, headers=auth).json()["state"] == "queued"
        replay, _ = post_recognition(env.client, env.tokens, body)
        assert replay.json()["request_id"] == request_id

        advance(queue_ms)
        if mode is None:
            # User cancels after dispatch, before any provider call.
            claimed = env.queue.claim("cancelled-worker")
            assert claimed is not None and claimed[0] == request_id
            assert env.queue.dispatch(*claimed, "cancelled-worker") is not None
            cancelled = env.client.post(
                f"/v1/ai/requests/{request_id}/cancel", headers=auth
            )
            assert cancelled.json()["state"] == "cancelled"
        else:

            class DelayedProvider(FakeProvider):
                def execute(self, kind, payload):
                    advance(provider_ms)
                    return super().execute(kind, payload)

            provider = DelayedProvider(mode, recognition_fixture=recognition_fixture)
            assert Worker(env.queue, provider).run_one()
        advance(poll_ms)
        first_read = env.client.get(path, headers=auth).json()
        assert first_read["request_id"] == request_id
        expected = {"5xx": "failed", "timeout": "delivery_uncertain", None: "cancelled"}
        assert first_read["state"] == expected.get(mode, "succeeded")
        advance(200)
        assert (
            env.client.get(f"/v1/ai/requests/{request_id}", headers=auth).json()
            == first_read
        )

        events = [
            json.loads(record.getMessage())
            for record in caplog.records
            if record.getMessage().startswith('{"event": "recognition.timing"')
        ]
        by_phase = {
            phase: [event for event in events if event["phase"] == phase]
            for phase in (
                "enqueued",
                "claimed",
                "provider",
                "terminal_committed",
                "terminal_read",
            )
        }
        (enqueued,) = by_phase["enqueued"]
        (committed,) = by_phase["terminal_committed"]
        first, second = by_phase["terminal_read"]
        assert {event["request_id"] for event in events} == {request_id}
        assert (
            enqueued["operation_id"]
            == first["operation_id"]
            == second["operation_id"]
            == operation_id
        )
        assert first["at_ms"] - committed["at_ms"] == poll_ms
        assert second["at_ms"] - first["at_ms"] == 200
        (claimed,) = by_phase["claimed"]
        assert claimed["at_ms"] - enqueued["at_ms"] == queue_ms
        if mode is None:
            assert first_read["error_code"] == "user_cancel_pending"
            assert not by_phase["provider"]
        else:
            (provider,) = by_phase["provider"]
            assert (
                provider["returned_ns"] - provider["started_ns"]
                == provider_ms * 1_000_000
            )
            assert (
                claimed["fence"]
                == provider["fence"]
                == committed["fence"]
                == first["fence"]
            )
        all_events.extend(events)
        responses[name] = {
            "operationId": operation_id,
            "submit": submitted,
            "terminal": first_read,
        }
    # The last accepted request is still within this user's rate window.
    monkeypatch.setattr(env.queue.cfg, "ai_creates_per_minute", 1)
    caplog.clear()
    rejected, body = post_recognition(env.client, env.tokens)
    assert rejected.status_code == 429
    assert rejected.json()["error"]["code"] == "rate_limited"
    assert rejected.json()["request_id"] == rejected.headers["x-request-id"]
    operation = body["operation_id"]
    with Session(env.engine) as db:
        enqueued = db.scalar(
            select(func.count())
            .select_from(AIRequest)
            .where(AIRequest.operation_id == operation)
        )
    assert enqueued == 0
    provider = FakeProvider()
    claimed = Worker(env.queue, provider).run_one()
    assert not claimed and provider.calls == 0
    assert not any(
        '"event": "recognition.timing"' in record.getMessage()
        for record in caplog.records
    )
    (http_event,) = [
        json.loads(record.getMessage())
        for record in caplog.records
        if record.getMessage().startswith('{"event": "http"')
    ]
    assert http_event["request_id"] == rejected.headers["x-request-id"]
    assert http_event["method"] == "POST" and http_event["status"] == 429
    all_events.append(
        {
            "event": "mock.observation",
            "http": http_event,
            "operation_id": operation,
            "http_trace_id": http_event["request_id"],
            "request_id": None,
            "phase": "submit_rejected",
            "error_code": "rate_limited",
            "asserted_queue_rows": enqueued,
            "asserted_worker_claimed": claimed,
            "asserted_provider_calls": provider.calls,
        }
    )
    responses["rate_limited"] = {
        "operationId": operation,
        "submit": rejected.json(),
        "submitStatus": 429,
        "terminal": None,
    }
    if destination := os.getenv("RECOGNITION_TIMING_EVIDENCE"):
        directory = Path(destination)
        (directory / "server.jsonl").write_text(
            "".join(json.dumps(event) + "\n" for event in all_events)
        )
        (directory / "mock-responses.json").write_text(
            json.dumps(responses, indent=2) + "\n"
        )
