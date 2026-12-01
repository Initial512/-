"""Measure repeated managed-recognition GETs against the checkout in cwd."""

import hashlib
import json
import os
import statistics
import sys
import tempfile
import time
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

from sqlalchemy import create_engine, event

sys.path.insert(0, os.path.join(os.getcwd(), "tests"))
sys.path.insert(0, os.getcwd())

from app.db import Base  # noqa: E402
from app.main import create_app  # noqa: E402
from app.config import Settings  # noqa: E402
from app.gateway_provider import FakeProvider  # noqa: E402
from app.worker import Worker  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from test_auth import TestMailbox, headers, login, register_ai  # noqa: E402
from test_provider_safety import enable_vault  # noqa: E402
from test_s1_s6_queue import post_recognition  # noqa: E402


url, label, repeats_arg = sys.argv[1:4]
repeats = int(repeats_arg)
engine = create_engine(url)
Base.metadata.create_all(engine)
engine.dispose()

with tempfile.TemporaryDirectory(prefix="terminal-result-measure-") as tmp:
    tmp_path = Path(tmp)
    marker = tmp_path / "dispatch-epoch"
    marker.write_text(str(uuid4()))
    now = [1800000000]
    cfg = Settings(
        database_url=url,
        mock_access_token="synthetic-legacy-token-unused",
        auth_pepper="synthetic-test-rate-pepper-at-least-32",
        dispatch_marker_file=str(marker),
    )
    app = create_app(cfg, mailer=(mail := TestMailbox()), clock=lambda: now[0])
    client = TestClient(app)
    try:
        env = (client, mail, now, app)
        tokens = login(env, register_ai(env))
        queue = app.state.queue
        enable_vault(SimpleNamespace(queue=queue), tmp_path)
        sql_events = []
        opened = []

        def capture(_conn, _cursor, statement, parameters, _context, executemany):
            sql_events.append((statement, len(parameters) if executemany else 1))

        original_open = queue.vault.open

        def counting_open(value, aad):
            if aad.endswith(":result"):
                opened.append(aad)
            return original_open(value, aad)

        queue.vault.open = counting_open
        event.listen(app.state.engine, "before_cursor_execute", capture)

        def completed_task():
            response, body = post_recognition(client, tokens)
            assert response.status_code == 202, response.text
            assert Worker(queue, FakeProvider()).run_one()
            return response.json()["request_id"], body["operation_id"]

        def measure(route):
            request_id, operation_id = completed_task()
            path = (
                "/v1/ai/requests/" + request_id
                if route == "request_id"
                else "/v1/ai/operations/" + operation_id
            )
            samples = []
            responses = []
            for index in range(repeats + 1):
                sql_start = len(sql_events)
                decrypt_start = len(opened)
                started = time.perf_counter_ns()
                response = client.get(path, headers=headers(tokens))
                elapsed_ns = time.perf_counter_ns() - started
                assert response.status_code == 200, response.text
                body = response.json()
                responses.append(body)
                current_sql = sql_events[sql_start:]
                samples.append(
                    {
                        "index": index,
                        "phase": "cold" if index == 0 else "warm",
                        "status": response.status_code,
                        "response_sha256": hashlib.sha256(
                            response.content
                        ).hexdigest(),
                        "decrypts": len(opened) - decrypt_start,
                        "sql_calls": len(current_sql),
                        "sql_statements": sum(item[1] for item in current_sql),
                        "sql_templates": [
                            " ".join(item[0].split())[:160] for item in current_sql
                        ],
                        "elapsed_ns": elapsed_ns,
                    }
                )
            assert all(body == responses[0] for body in responses)
            warm = samples[1:]
            return {
                "route": route,
                "request_id": request_id,
                "gets": len(samples),
                "total_decrypts": sum(s["decrypts"] for s in samples),
                "warm_decrypts": sum(s["decrypts"] for s in warm),
                "total_sql_calls": sum(s["sql_calls"] for s in samples),
                "total_elapsed_ms": sum(s["elapsed_ns"] for s in samples) / 1e6,
                "cold_elapsed_ms": samples[0]["elapsed_ns"] / 1e6,
                "warm_mean_ms": statistics.mean(s["elapsed_ns"] for s in warm) / 1e6,
                "warm_median_ms": statistics.median(s["elapsed_ns"] for s in warm)
                / 1e6,
                "samples": samples,
            }

        results = [measure("request_id"), measure("operation_id")]
        print(
            json.dumps(
                {
                    "label": label,
                    "database": app.state.engine.dialect.name,
                    "python": sys.version.split()[0],
                    "repeats_per_route": repeats,
                    "results": results,
                },
                ensure_ascii=False,
                indent=2,
            )
        )
    finally:
        client.close()
        app.state.engine.dispose()
