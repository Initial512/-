"""Same SQLite 0021 queue across the candidate API and archived Worker."""

from contextlib import nullcontext
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile

import pytest
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.db import AIAttempt, AIPayload, AIRequest, AIReservation, BudgetAccount
from app.queue import PENDING_STATES
from app.worker import Worker
from test_api import payload
from test_provider_safety import enable_vault
from test_recognition_response_contract import V2, V2_MEAL, fake_upstream, post
from test_queue import authenv, env  # noqa: F401


ROOT = Path(__file__).resolve().parents[2]
LEGACY_SHA = "88635bc331afbf50758fc653a68844dea89d89c9"
LEGACY_HELPER = Path(__file__).with_name("helpers") / "legacy_recognition_0021.py"


@pytest.fixture
def rollback_env(request, tmp_path, monkeypatch):
    if not (ROOT / ".git").exists():
        pytest.skip("requires the historical Git checkout")
    source = subprocess.check_output(
        ["git", "archive", LEGACY_SHA, "backend"], cwd=ROOT
    )
    with tarfile.open(fileobj=io.BytesIO(source)) as archive:
        archive.extractall(tmp_path / "previous", filter="data")
    old_backend = tmp_path / "previous/backend"
    url = f"sqlite:///{tmp_path}/rollback.sqlite"
    old_env = os.environ | {
        "DATABASE_URL": url,
        "ENVIRONMENT": "test",
        "AUTH_MODE": "legacy_mock",
        "PROVIDER": "mock",
        "ALLOW_REAL_AI": "false",
        "MOCK_ACCESS_TOKEN": "synthetic-migration-token-only",
        "PYTHONPATH": os.pathsep.join(map(str, (old_backend, old_backend / "tests"))),
        "PYTHONDONTWRITEBYTECODE": "1",
    }
    subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "0021"],
        cwd=old_backend,
        env=old_env,
        capture_output=True,
        check=True,
        timeout=20,
    )
    monkeypatch.setenv("QINGSHI_AUTH_TEST_DATABASE", url)
    server = request.getfixturevalue("env")
    key = tmp_path / "fixture-provider.key"
    key.write_text("sk-synthetic-offline-rollback-fixture", encoding="ascii")
    key.chmod(0o600)
    return server, old_backend, old_env, key


def inventory(server):
    with Session(server.engine) as db:
        rows = db.execute(
            select(AIRequest, AIReservation, AIAttempt)
            .join(AIReservation, AIReservation.request_id == AIRequest.id)
            .outerjoin(AIAttempt, AIAttempt.request_id == AIRequest.id)
            .where(AIRequest.kind == "recognition")
            .order_by(AIRequest.created_at, AIRequest.id)
        ).all()
        return {
            "revision": db.scalar(text("SELECT version_num FROM alembic_version")),
            "requests": [
                {
                    "operation_id": request.operation_id,
                    "request_id": request.id,
                    "prompt_version": request.prompt_version,
                    "state": request.state,
                    "lease_owner": request.lease_owner,
                    "reservation": reservation.state,
                    "reserved": int(reservation.amount),
                    "actual": None
                    if reservation.actual is None
                    else int(reservation.actual),
                    "payload_present": db.get(AIPayload, request.id) is not None,
                    "attempts": int(attempt is not None),
                }
                for request, reservation, attempt in rows
            ],
            "budgets": {
                account.scope: {
                    "reserved": int(account.reserved_amount),
                    "spent": int(account.spent_amount),
                }
                for account in db.scalars(select(BudgetAccount))
            },
        }


def test_0021_worker_can_take_over_only_after_candidate_queue_is_drained(
    rollback_env, tmp_path, historical_recognition_admission
):
    server, old_backend, old_env, fixture_key = rollback_env
    content_key = enable_vault(server, tmp_path)
    legacy, modern = payload(), payload()
    records = []
    for body, capability in ((legacy, None), (modern, V2)):
        with (
            historical_recognition_admission() if capability is None else nullcontext()
        ):
            response = post(server, body, capability)
        assert response.status_code == 202
        records.append(response.json())
        server.now[0] += 1
    replay = post(server, legacy, V2)
    assert replay.status_code == 202 and replay.json() == records[0]
    assert (
        post(server, legacy | {"user_description": "different"}, V2).status_code == 409
    )
    initial = inventory(server)
    assert initial["revision"] == "0021"
    assert [row["operation_id"] for row in initial["requests"]] == [
        legacy["operation_id"],
        modern["operation_id"],
    ]
    assert all(
        row["state"] == "queued" and row["reservation"] == "held"
        for row in initial["requests"]
    )
    with Session(server.engine) as db:
        for row, body in zip(initial["requests"], (legacy, modern), strict=True):
            sealed = db.get(AIPayload, row["request_id"])
            assert sealed.body["_sealed"] == "aes256gcm-jpeg-v1" and sealed.image
            clear = server.queue._open_payload(
                row["request_id"], sealed.body, sealed.image
            )
            assert clear["operation_id"] == body["operation_id"]
            assert clear["_recognition_prompt"]["version"] == row["prompt_version"]

    def run_legacy(phase):
        process = subprocess.run(
            [sys.executable, str(LEGACY_HELPER)],
            cwd=old_backend,
            env=old_env,
            input=json.dumps(
                {
                    "phase": phase,
                    "now": server.now[0],
                    "database_url": server.queue.cfg.database_url,
                    "auth_pepper": server.queue.cfg.auth_pepper.get_secret_value(),
                    "marker_file": server.queue.cfg.dispatch_marker_file,
                    "content_key_file": str(content_key),
                    "fixture_key_file": str(fixture_key),
                    "tokens": server.tokens,
                    "legacy_body": legacy,
                    "v2_operation": modern["operation_id"],
                }
            ),
            capture_output=True,
            text=True,
            timeout=20,
        )
        assert process.returncode == 0, process.stderr
        return json.loads(process.stdout)

    rejected = run_legacy("reproduce")
    assert rejected == {
        "faults": [{"status": 503, "code": "content_unavailable"}] * 2,
        "provider_posts": 0,
    }
    after_rejection = inventory(server)
    assert after_rejection["budgets"] == initial["budgets"]
    assert all(
        row["state"] == "queued"
        and row["reservation"] == "held"
        and row["attempts"] == 0
        and row["lease_owner"] == "historical-0021-reproduce"
        and row["payload_present"]
        for row in after_rejection["requests"]
    )
    assert [row["request_id"] for row in after_rejection["requests"]] == [
        record["request_id"] for record in records
    ]

    # Shut the only candidate ingress in the drill. Keep its Worker and dispatch gate available.
    server.client.close()
    with pytest.raises(RuntimeError, match="client has been closed"):
        post(server, payload(), V2)
    assert inventory(server) == after_rejection

    def cutover():
        with Session(server.engine) as db:
            pending = db.scalars(
                select(AIRequest.id).where(
                    AIRequest.kind == "recognition",
                    AIRequest.state.in_(PENDING_STATES),
                )
            ).all()
        if pending:
            return {"pending": sorted(pending), "started_legacy_worker": False}
        return run_legacy("after-drain") | {"started_legacy_worker": True}

    blocked = cutover()
    assert blocked == {
        "pending": sorted(row["request_id"] for row in records),
        "started_legacy_worker": False,
    }
    server.now[0] += server.queue.cfg.lease_seconds + 1
    assert server.queue.recover_leases(limit=10) == (True, False)
    candidate_posts = 0
    after_each = []
    for body, response in ((legacy, {"food_items": []}), (modern, V2_MEAL)):
        adapter, connection = fake_upstream(server, tmp_path, response)
        assert Worker(server.queue, adapter).run_one()
        assert len(connection.sent) == 1
        candidate_posts += len(connection.sent)
        result = server.queue.access_operation(body["operation_id"], server.user)
        assert result["state"] == "succeeded"
        content = json.loads(result["result"]["content"])
        assert content == response
        after_each.append(inventory(server))
        if body is legacy:
            blocked_half = cutover()
            assert blocked_half == {
                "pending": [records[1]["request_id"]],
                "started_legacy_worker": False,
            }
    drained = after_each[-1]
    assert all(
        row["reservation"] == "settled"
        and row["attempts"] == 1
        and not row["payload_present"]
        for row in drained["requests"]
    )
    assert all(budget["reserved"] == 0 for budget in drained["budgets"].values())
    assert [row["request_id"] for row in drained["requests"]] == [
        record["request_id"] for record in records
    ]
    assert not Worker(server.queue).run_one()

    resumed = cutover()
    assert resumed["started_legacy_worker"]
    assert resumed["provider_posts"] == 1
    assert resumed["replayed_legacy"]["request_id"] == records[0]["request_id"]
    assert resumed["polled_v2"]["request_id"] == records[1]["request_id"]
    assert json.loads(resumed["polled_v2"]["result"]["content"]) == V2_MEAL
    assert resumed["fresh_result"]["state"] == "succeeded"
    assert json.loads(resumed["fresh_result"]["result"]["content"])["food_items"] == []
    final = inventory(server)
    assert final["revision"] == drained["revision"] == "0021"
    assert final["requests"][:2] == drained["requests"]
    assert final["requests"][2]["operation_id"] == resumed["fresh_operation_id"]
    assert final["requests"][2]["reservation"] == "settled"
    assert final["requests"][2]["attempts"] == 1
    assert all(budget["reserved"] == 0 for budget in final["budgets"].values())
    print(
        json.dumps(
            {
                "legacy_sha": LEGACY_SHA,
                "initial": initial,
                "old_worker": rejected,
                "after_rejection": after_rejection,
                "candidate_ingress_closed": True,
                "blocked": blocked,
                "after_first_drain": after_each[0],
                "blocked_half": blocked_half,
                "drained": drained,
                "candidate_posts": candidate_posts,
                "legacy_after_drain": resumed,
                "final": final,
            },
            ensure_ascii=False,
        )
    )
