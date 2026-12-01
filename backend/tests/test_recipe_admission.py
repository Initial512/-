import asyncio
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest.mock import Mock
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db import AIRequest, AIReservation, BudgetAccount, CostLedger
from app.gateway_provider import FakeProvider
from app.worker import Worker
from test_auth import ai, authenv, headers, login, register_ai  # noqa: F401
from test_queue import env  # noqa: F401

PEER = ("192.0.2.8", 50000)


@pytest.fixture(autouse=True)
def one_photo_slot(monkeypatch):
    monkeypatch.setenv("PHOTO_UPLOAD_CONCURRENCY", "1")


def accounting(engine):
    with Session(engine) as db:
        counts = tuple(
            db.scalar(select(func.count()).select_from(model))
            for model in (AIRequest, AIReservation, CostLedger)
        )
        balances = db.execute(
            select(
                BudgetAccount.id,
                BudgetAccount.reserved_amount,
                BudgetAccount.spent_amount,
            ).order_by(BudgetAccount.id)
        ).all()
    return counts, balances


def test_recipe_admission_is_scoped_to_verified_account(env, monkeypatch):  # noqa: F811
    same_account = login(env.auth, env.email)
    other_account = login(env.auth, register_ai(env.auth))
    op = str(uuid4())
    responded, release = Event(), Event()
    enqueue = Mock(wraps=env.queue.enqueue)
    monkeypatch.setattr(env.queue, "enqueue", enqueue)

    async def paused_response(scope, receive, send):
        async def hold_response(message):
            if message["type"] == "http.response.start":
                responded.set()
                assert await asyncio.to_thread(release.wait, 10)
            await send(message)

        await env.app(scope, receive, hold_response)

    with (
        TestClient(paused_response, client=PEER) as first_client,
        TestClient(env.app, client=PEER) as client,
        ThreadPoolExecutor(max_workers=1) as pool,
    ):
        first = pool.submit(ai, first_client, env.tokens, op)
        try:
            assert responded.wait(10)
            before = accounting(env.engine)
            assert before[0] == (1, 1, 2)
            limited = ai(client, same_account)
            assert limited.status_code == 429
            assert limited.headers["Retry-After"] == "5"
            assert limited.json()["error"] == {
                "code": "rate_limited",
                "message": "rate_limited",
                "retryable": False,
                "delivery": "not_sent",
            }
            assert ai(client, same_account, op).status_code == 429
            invalid = ai(client, {"access_token": "synthetic-invalid-token"})
            assert (invalid.status_code, invalid.json()["error"]["code"]) == (
                401,
                "auth",
            )
            assert enqueue.call_count == 1
            assert accounting(env.engine) == before

            other = ai(client, other_account)
            assert other.status_code == 202
            assert other.json()["state"] == "queued"
            with_other = accounting(env.engine)
            assert with_other[0] == (2, 2, 4)
        finally:
            release.set()

        accepted = first.result(timeout=10)
        assert accepted.status_code == 202
        assert accepted.json()["state"] == "queued"
        replay = ai(client, same_account, op)
        assert replay.status_code == 202 and replay.json() == accepted.json()
        assert accounting(env.engine) == with_other

        provider = FakeProvider()
        worker = Worker(env.queue, provider)
        assert worker.run_one() and worker.run_one()
        assert not worker.run_one()
        assert provider.calls == 2

        settled = ai(client, same_account, op)
        assert settled.status_code == 202
        assert settled.json()["request_id"] == accepted.json()["request_id"]
        assert settled.json()["state"] == "succeeded"
        with Session(env.engine) as db:
            request_id = accepted.json()["request_id"]
            reservation = db.get(AIReservation, request_id)
            assert (reservation.state, reservation.actual) == ("settled", 140)
            charges = db.execute(
                select(CostLedger.budget_id, CostLedger.amount).where(
                    CostLedger.request_id == request_id, CostLedger.event == "settle"
                )
            ).all()
            assert set(charges) == {
                (reservation.user_budget_id, 140),
                (reservation.global_budget_id, 140),
            }
            assert len(charges) == 2
            assert db.get(BudgetAccount, reservation.user_budget_id).spent_amount == 140
        assert accounting(env.engine)[0] == (2, 2, 12)


def test_recipe_slot_released_after_unhandled_exception(env, monkeypatch):  # noqa: F811
    op = str(uuid4())

    def fail_enqueue(*_args):
        raise RuntimeError("synthetic enqueue exception")

    before = accounting(env.engine)
    with TestClient(env.app, client=PEER, raise_server_exceptions=False) as client:
        with monkeypatch.context() as patch:
            patch.setattr(env.queue, "enqueue", fail_enqueue)
            assert ai(client, env.tokens, op).status_code == 500
        assert accounting(env.engine) == before
        assert ai(client, env.tokens, op).status_code == 202
    assert accounting(env.engine)[0] == (1, 1, 2)


def test_recipe_slot_released_after_client_disconnect(env):  # noqa: F811
    op = str(uuid4())
    awaiting_body, disconnect = Event(), Event()
    emitted = []

    async def disconnected_request():
        scope = {
            "type": "http",
            "method": "POST",
            "path": "/v1/ai/recipe-recommendations",
            "headers": [
                (b"content-type", b"application/json"),
                (b"authorization", ("Bearer " + env.tokens["access_token"]).encode()),
                (b"idempotency-key", op.encode()),
            ],
            "query_string": b"",
            "root_path": "",
            "scheme": "http",
            "client": PEER,
        }

        async def receive():
            if not awaiting_body.is_set():
                awaiting_body.set()
                return {"type": "http.request", "body": b"{", "more_body": True}
            assert await asyncio.to_thread(disconnect.wait, 10)
            return {"type": "http.disconnect"}

        async def send(message):
            emitted.append(message)

        await env.app(scope, receive, send)

    with TestClient(env.app, client=PEER) as client, ThreadPoolExecutor(1) as pool:
        request = pool.submit(asyncio.run, disconnected_request())
        try:
            assert awaiting_body.wait(10)
            assert ai(client, env.tokens, op).status_code == 429
        finally:
            disconnect.set()
        request.result(timeout=10)
        assert emitted == []
        assert accounting(env.engine)[0] == (0, 0, 0)
        assert ai(client, env.tokens, op).status_code == 202
    assert accounting(env.engine)[0] == (1, 1, 2)


@pytest.mark.parametrize("invalidation", ["logout", "expiry"])
def test_recipe_rechecks_session_after_body(env, invalidation):  # noqa: F811
    op = str(uuid4())
    reading_body, release = Event(), Event()
    before = accounting(env.engine)
    assert before[0] == (0, 0, 0)

    async def pause_body(scope, receive, send):
        async def paused_receive():
            reading_body.set()
            assert await asyncio.to_thread(release.wait, 10)
            return await receive()

        await env.app(
            scope, paused_receive if scope["type"] == "http" else receive, send
        )

    with TestClient(pause_body, client=PEER) as paused, ThreadPoolExecutor(1) as pool:
        request = pool.submit(ai, paused, env.tokens, op)
        try:
            assert reading_body.wait(10)
            assert env.engine.pool.checkedout() == 0
            if invalidation == "logout":
                logout = env.client.post("/v1/auth/logout", headers=headers(env.tokens))
                assert logout.status_code == 204
            else:
                env.now[0] += env.tokens["expires_in"] + 1
            assert (
                env.client.get("/v1/me", headers=headers(env.tokens)).status_code == 401
            )
        finally:
            release.set()
        rejected = request.result(timeout=10)

    after = accounting(env.engine)
    assert (rejected.status_code, after[0]) == (401, (0, 0, 0))
    assert rejected.json()["error"]["code"] == "auth"
    assert after[1] == before[1]

    fresh = login(env.auth, env.email)
    accepted = ai(env.client, fresh, op)
    assert accepted.status_code == 202
    queued = accounting(env.engine)
    assert queued[0] == (1, 1, 2)
    replay = ai(env.client, fresh, op)
    assert replay.status_code == 202
    assert replay.json()["request_id"] == accepted.json()["request_id"]
    assert accounting(env.engine) == queued
