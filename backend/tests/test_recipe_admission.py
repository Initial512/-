import asyncio
from concurrent.futures import ThreadPoolExecutor
from threading import Event, Semaphore
from unittest.mock import Mock
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.content_vault import ContentVault
from app.db import AIRequest, AIReservation, BudgetAccount, CostLedger
from app.gateway_provider import FakeProvider
from app.sync_schemas import HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION
from app.worker import Worker
from test_auth import ai, authenv, headers, login, register_ai  # noqa: F401
from test_queue import env  # noqa: F401

PEER = ("192.0.2.8", 50000)
OTHER_PEER = ("192.0.2.9", 50000)
DEVICE = "admission-device"


@pytest.fixture(autouse=True)
def one_photo_slot(monkeypatch):
    monkeypatch.setenv("PHOTO_UPLOAD_CONCURRENCY", "1")


@pytest.fixture
def three_peer_slots(monkeypatch):
    # Requested before env, so the app is built with this shared limit.
    monkeypatch.setenv("PEER_BODY_CONCURRENCY", "3")


def held_responses(app, started, release):
    """Hold each response at its start to exercise account admission."""

    async def wrapper(scope, receive, send):
        async def hold(message):
            if message["type"] == "http.response.start":
                started.release()
                while not release.is_set():
                    await asyncio.sleep(0.005)
            await send(message)

        await app(scope, receive, hold if scope["type"] == "http" else send)

    return wrapper


def held_bodies(app, started, release):
    async def wrapper(scope, receive, send):
        async def hold():
            started.release()
            while not release.is_set():
                await asyncio.sleep(0.005)
            return await receive()

        await app(scope, hold if scope["type"] == "http" else receive, send)

    return wrapper


def wait_started(started, count):
    for _ in range(count):
        assert started.acquire(timeout=10)


def pull(client, tokens):
    return client.post(
        "/v1/sync/pull",
        json={"device_id": DEVICE, "cursor": 0, "limit": 500, "generation": 1},
        headers=headers(tokens),
    )


def disconnect_during_body(app, tokens):
    emitted = []
    op = str(uuid4())
    messages = iter(
        [
            {"type": "http.request", "body": b"{", "more_body": True},
            {"type": "http.disconnect"},
        ]
    )

    async def receive():
        return next(messages)

    async def send(message):
        emitted.append(message)

    scope = {
        "type": "http",
        "method": "POST",
        "path": "/v1/ai/recipe-recommendations",
        "headers": [
            (b"content-type", b"application/json"),
            (b"authorization", ("Bearer " + tokens["access_token"]).encode()),
            (b"idempotency-key", op.encode()),
        ],
        "query_string": b"",
        "root_path": "",
        "scheme": "http",
        "client": PEER,
    }
    asyncio.run(app(scope, receive, send))
    return emitted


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

    def fail_enqueue(*_args, **_kwargs):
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


def test_same_egress_ordinary_requests_share_the_peer_limit(env, tmp_path):  # noqa: F811
    limit = 32  # default peer_body_concurrency
    key = tmp_path / "health-content-key"
    key.write_bytes(bytes(range(32)))
    key.chmod(0o600)
    env.app.state.health_sync.vault = ContentVault(str(key))
    accounts = [env.tokens, *(login(env.auth, register_ai(env.auth)) for _ in range(3))]
    for tokens in accounts:
        consent = env.client.post(
            "/v1/sync/consent",
            json={
                "device_id": DEVICE,
                "privacy_version": HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION,
            },
            headers=headers(tokens),
        )
        assert consent.status_code == 200, consent.text
    started, release = Semaphore(0), Event()

    with (
        TestClient(held_bodies(env.app, started, release), client=PEER) as held,
        TestClient(env.app, client=PEER) as same,
        TestClient(env.app, client=OTHER_PEER) as other,
        ThreadPoolExecutor(max_workers=limit) as pool,
    ):
        # Four accounts behind one egress keep the whole shared limit in use.
        futures = [
            pool.submit(pull, held, accounts[i % len(accounts)]) for i in range(limit)
        ]
        try:
            wait_started(started, limit)
            limited = pull(same, accounts[0])
            assert limited.status_code == 429
            assert limited.headers["Retry-After"] == "5"
            assert limited.json()["error"]["code"] == "rate_limited"
            assert pull(other, accounts[0]).status_code == 200
        finally:
            release.set()
        assert [f.result(timeout=10).status_code for f in futures] == [200] * limit
        assert pull(same, accounts[0]).status_code == 200


def test_recipe_accounts_beyond_eight_submit_from_one_egress(env, monkeypatch):  # noqa: F811
    accounts = [env.tokens, *(login(env.auth, register_ai(env.auth)) for _ in range(8))]
    enqueue = Mock(wraps=env.queue.enqueue)
    monkeypatch.setattr(env.queue, "enqueue", enqueue)
    started, release = Semaphore(0), Event()

    with (
        TestClient(held_responses(env.app, started, release), client=PEER) as held,
        TestClient(env.app, client=PEER) as client,
        ThreadPoolExecutor(max_workers=len(accounts)) as pool,
    ):
        futures = [pool.submit(ai, held, tokens) for tokens in accounts]
        try:
            wait_started(started, len(accounts))
            queued = accounting(env.engine)
            assert queued[0] == (9, 9, 18)
            limited = ai(client, accounts[-1])
            assert limited.status_code == 429
            assert limited.headers["Retry-After"] == "5"
            assert enqueue.call_count == len(accounts)
            assert accounting(env.engine) == queued
        finally:
            release.set()
        assert [f.result(timeout=10).status_code for f in futures] == [202] * 9
    assert accounting(env.engine) == queued


@pytest.mark.parametrize("failure", ["exception", "disconnect"])
def test_recipe_shared_peer_limit_releases_every_slot(
    three_peer_slots,
    env,  # noqa: F811
    monkeypatch,
    failure,
):
    accounts = [env.tokens, *(login(env.auth, register_ai(env.auth)) for _ in range(3))]
    holders, extra = accounts[:3], accounts[3]
    enqueue = Mock(wraps=env.queue.enqueue)
    monkeypatch.setattr(env.queue, "enqueue", enqueue)

    with (
        TestClient(env.app, client=PEER, raise_server_exceptions=False) as same,
        TestClient(env.app, client=OTHER_PEER) as other,
        ThreadPoolExecutor(max_workers=len(holders)) as pool,
    ):

        def fill_shared_limit(check):
            started, release = Semaphore(0), Event()
            with TestClient(
                held_bodies(env.app, started, release), client=PEER
            ) as held:
                futures = [pool.submit(ai, held, tokens) for tokens in holders]
                try:
                    wait_started(started, len(holders))
                    calls = enqueue.call_count
                    # Another account on the full egress is outside the shared limit.
                    limited = ai(same, extra)
                    assert limited.status_code == 429
                    assert limited.headers["Retry-After"] == "5"
                    assert enqueue.call_count == calls
                    check()
                finally:
                    release.set()
                assert [f.result(timeout=10).status_code for f in futures] == [202] * 3

        def account_slot_follows_account():
            assert ai(other, extra).status_code == 202
            busy = ai(other, holders[0])
            assert (busy.status_code, busy.headers["Retry-After"]) == (429, "5")

        fill_shared_limit(account_slot_follows_account)

        before = accounting(env.engine)
        for tokens in holders:
            if failure == "exception":
                with monkeypatch.context() as patch:
                    patch.setattr(
                        env.queue,
                        "enqueue",
                        Mock(side_effect=RuntimeError("synthetic enqueue exception")),
                    )
                    assert ai(same, tokens).status_code == 500
            else:
                assert disconnect_during_body(env.app, tokens) == []
        assert accounting(env.engine) == before

        # Every failed request gave back both its egress and account slots.
        fill_shared_limit(lambda: None)
        assert ai(same, extra).status_code == 202
