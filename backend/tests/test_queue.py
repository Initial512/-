"""Offline gateway tests; PG-only assertions run in the isolated ECS database."""

import json
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from threading import Event
from types import SimpleNamespace
from uuid import uuid4
import pytest
from sqlalchemy import event, select, func
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session
from fastapi.testclient import TestClient
from test_auth import (
    NEW_PASSWORD,
    PASSWORD,
    authenv,  # noqa: F401
    register_ai,
    login,
    headers,
    ai,
)
from test_api import payload
from app.db import (
    AIRequest,
    AIAttempt,
    AIResult,
    AIPayload,
    AIReservation,
    AuthSession,
    BudgetAccount,
    CostLedger,
    AIControl,
    User,
)
from app.auth import Fault
from app.ai_admin import stop_dispatch
from app.gateway_provider import FakeProvider, build_request
from app.main import create_app
from app.provider import BUNDLE, CENTRAL_MEAL_V2
from app.schemas import Recipe
from app.worker import Worker


@pytest.fixture
def env(authenv):  # noqa: F811 - imported pytest fixture
    client, mail, now, app = authenv
    email = register_ai(authenv)
    tokens = login(authenv, email)
    user = client.get("/v1/me", headers=headers(tokens)).json()["id"]
    return SimpleNamespace(
        client=client,
        app=app,
        queue=app.state.queue,
        engine=app.state.engine,
        user=user,
        tokens=tokens,
        email=email,
        now=now,
        auth=authenv,
    )


def submit(env, op=None):
    r = ai(env.client, env.tokens, op)
    assert r.status_code == 202, r.text
    return r.json()["request_id"]


def recognize(env, body):
    return env.client.post(
        "/v1/ai/recognitions",
        json=body,
        headers=headers(env.tokens) | {"Idempotency-Key": body["operation_id"]},
    )


def status(env, request_id, suffix=""):
    path = "/v1/ai/requests/" + request_id + suffix
    if suffix:
        return env.client.post(path, headers=headers(env.tokens))
    return env.client.get(path, headers=headers(env.tokens))


def reservation(env, request_id):
    with Session(env.engine) as db:
        row = db.get(AIReservation, request_id)
        return row.state, row.amount, row.actual


def write_snapshot(env):
    models = (AIRequest, AIReservation, BudgetAccount, CostLedger)
    with Session(env.engine) as db:
        return tuple(
            db.execute(select(table).order_by(*table.primary_key)).all()
            for table in (model.__table__ for model in models)
        )


@pytest.mark.parametrize("kind", ["recognition", "recipe"])
def test_sqlite_replays_while_another_account_holds_writer(env, kind):
    if env.engine.dialect.name != "sqlite":
        pytest.skip("requires the SQLite database-wide writer lock")
    other_email = register_ai(env.auth)
    if kind == "recognition":
        path = "/v1/ai/recognitions"
        document = payload()
        changed = {"user_description": "A different synthetic meal"}
    else:
        path = "/v1/ai/recipe-recommendations"
        document = {
            "operation_id": str(uuid4()),
            "consent_version": "recipe-send-v2",
            "catalog_version": BUNDLE["catalog_version"],
            "question": "晚饭吃什么",
        }
        changed = {"question": "早餐吃什么"}
    key = document["operation_id"]

    def post(body, idempotency_key):
        return env.client.post(
            path,
            json=body,
            headers=headers(env.tokens) | {"Idempotency-Key": idempotency_key},
        )

    first = post(document, key)
    assert first.status_code == 202, first.text
    request_id = first.json()["request_id"]
    before = write_snapshot(env)
    with closing(sqlite3.connect(env.engine.url.database)) as writer:
        writer.execute("BEGIN IMMEDIATE")
        updated = writer.execute(
            "UPDATE users SET status = 'disabled' WHERE email = ?", (other_email,)
        )
        assert updated.rowcount == 1
        replay = post(document, key)
        assert writer.in_transaction
        assert replay.status_code == 202, replay.text
        assert replay.json()["request_id"] == request_id
        for conflict in (post(document | changed, key), post(document, str(uuid4()))):
            assert conflict.status_code == 409, conflict.text
            assert conflict.json()["error"]["code"] == "idempotency_conflict"
        assert write_snapshot(env) == before


def test_sqlite_enqueue_rechecks_miss_after_another_api_commits(env):
    if env.engine.dialect.name != "sqlite":
        pytest.skip("requires the SQLite read-to-write transition")
    op = str(uuid4())
    second_app = create_app(env.queue.cfg, clock=env.queue.clock)
    starting_write, resume = Event(), Event()

    def pause_at_write(_conn, _cursor, statement, *_rest):
        if statement == "BEGIN IMMEDIATE":
            starting_write.set()
            assert resume.wait(10)

    event.listen(env.engine, "before_cursor_execute", pause_at_write)
    try:
        with TestClient(second_app) as second, ThreadPoolExecutor(1) as pool:
            pending = pool.submit(ai, env.client, env.tokens, op)
            try:
                assert starting_write.wait(10)
                created = ai(second, env.tokens, op)
                assert created.status_code == 202, created.text
                queued = write_snapshot(env)
            finally:
                resume.set()
            replay = pending.result(timeout=10)
    finally:
        event.remove(env.engine, "before_cursor_execute", pause_at_write)
        second_app.state.engine.dispose()

    assert replay.status_code == 202, replay.text
    assert replay.json()["request_id"] == created.json()["request_id"]
    tasks, reservations, _, ledger = queued
    assert (len(tasks), len(reservations), len(ledger)) == (1, 1, 2)
    assert write_snapshot(env) == queued


@pytest.mark.parametrize(
    "action",
    ["recognition", "recipe", "recognition_replay", "recipe_replay", "cancel", "ack"],
)
@pytest.mark.parametrize(
    "invalidation", ["logout", "refresh", "password", "expiry", "disabled", "owner"]
)
def test_ai_write_rejects_session_invalidated_after_route_auth(
    env, monkeypatch, action, invalidation
):
    is_replay = action.endswith("_replay")
    action = action.removesuffix("_replay")
    if action == "recognition":
        post, args = recognize, (env, payload())
    elif action == "recipe":
        post, args = ai, (env.client, env.tokens, str(uuid4()))
    else:
        rid = submit(env)
        if action == "ack":
            assert Worker(env.queue, FakeProvider()).run_one()
        task = status(env, rid).json()
        assert task["state"] == ("succeeded" if action == "ack" else "queued")
        assert not task["acked"]
        post, args = status, (env, rid, "/" + action)
    if is_replay:
        assert post(*args).status_code == 202

    other_email = register_ai(env.auth) if invalidation == "owner" else None
    before = write_snapshot(env)
    accounts = env.app.state.accounts
    current = accounts.current
    method = "enqueue" if action in {"recognition", "recipe"} else "access"
    write = getattr(env.queue, method)
    checked_sessions = []
    ready, resume = Event(), Event()

    def observe_current(credentials, **kwargs):
        principal = current(credentials, **kwargs)
        if credentials.credentials == env.tokens["access_token"]:
            checked_sessions.append(principal[1].id)
        return principal

    def pause_write(*args, **kwargs):
        ready.set()
        assert resume.wait(10)
        return write(*args, **kwargs)

    monkeypatch.setattr(accounts, "current", observe_current)
    monkeypatch.setattr(env.queue, method, pause_write)
    with ThreadPoolExecutor(1) as pool:
        pending = pool.submit(post, *args)
        try:
            assert ready.wait(10)
            assert len(checked_sessions) == (1 if action == "ack" else 2)
            assert len(set(checked_sessions)) == 1
            assert env.engine.pool.checkedout() == 0
            if invalidation == "logout":
                assert env.client.post(
                    "/v1/auth/logout", headers=headers(env.tokens)
                ).status_code == 204
            elif invalidation == "refresh":
                assert env.client.post(
                    "/v1/auth/refresh", json={"refresh_token": env.tokens["refresh_token"]}
                ).status_code == 200
            elif invalidation == "password":
                assert env.client.post(
                    "/v1/auth/password/change",
                    headers=headers(env.tokens),
                    json={"current_password": PASSWORD, "password": NEW_PASSWORD},
                ).status_code == 204
            elif invalidation == "expiry":
                env.now[0] += env.tokens["expires_in"]
            else:
                with Session(env.engine) as db, db.begin():
                    if invalidation == "disabled":
                        db.get(User, env.user).status = "disabled"
                    else:
                        db.get(AuthSession, checked_sessions[0]).user_id = db.scalar(
                            select(User.id).where(User.email == other_email)
                        )
        finally:
            resume.set()
        response = pending.result(timeout=10)

    assert response.status_code == 401, response.text
    assert response.json()["error"]["code"] == "auth"
    assert write_snapshot(env) == before


def test_enqueue_holds_auth_locks_and_rolls_back_at_expiry(env):
    before = write_snapshot(env)
    accounts = env.app.state.accounts
    with Session(env.engine) as db:
        session_id = db.scalar(
            select(AuthSession.id).where(
                AuthSession.access_hash == accounts.digest(env.tokens["access_token"])
            )
        )
    assert session_id is not None

    def expire_during_write(_conn, _cursor, statement, *_rest):
        if not statement.startswith("INSERT INTO ai_requests"):
            return
        if env.engine.dialect.name == "sqlite":
            with closing(
                sqlite3.connect(env.engine.url.database, timeout=0)
            ) as contender:
                with pytest.raises(sqlite3.OperationalError) as locked:
                    contender.execute("BEGIN IMMEDIATE")
                assert locked.value.sqlite_errorcode == sqlite3.SQLITE_BUSY
        else:
            for model, key in ((User, env.user), (AuthSession, session_id)):
                with Session(env.engine) as contender:
                    with pytest.raises(OperationalError) as locked:
                        contender.scalar(
                            select(model.id)
                            .where(model.id == key)
                            .with_for_update(nowait=True)
                        )
                    assert locked.value.orig.sqlstate == "55P03"
        env.now[0] += env.tokens["expires_in"]

    event.listen(env.engine, "before_cursor_execute", expire_during_write)
    try:
        response = ai(env.client, env.tokens)
    finally:
        event.remove(env.engine, "before_cursor_execute", expire_during_write)
    assert response.status_code == 401, response.text
    assert response.json()["error"]["code"] == "auth"
    assert write_snapshot(env) == before


def test_status_joins_optional_result(env):
    rid = submit(env)
    other = login(env.auth, register_ai(env.auth))
    path = "/v1/ai/requests/" + rid
    assert env.client.get(path).status_code == 401
    assert env.client.get(path, headers=headers(other)).status_code == 404
    statements = []

    def capture(_conn, _cursor, statement, _parameters, _context, _executemany):
        statements.append(" ".join(statement.split()))

    event.listen(env.engine, "before_cursor_execute", capture)
    try:
        queued = status(env, rid).json()
    finally:
        event.remove(env.engine, "before_cursor_execute", capture)
    assert queued["result"] is None
    assert len(statements) == 2
    assert "auth_sessions" in statements[0] and "JOIN ai_results" in statements[1]

    assert Worker(env.queue, FakeProvider()).run_one()
    statements.clear()
    event.listen(env.engine, "before_cursor_execute", capture)
    try:
        completed = status(env, rid).json()
    finally:
        event.remove(env.engine, "before_cursor_execute", capture)
    assert completed["result"] is not None
    assert len(statements) == 2
    assert "auth_sessions" in statements[0] and "JOIN ai_results" in statements[1]


@pytest.mark.parametrize("kind", ["recipe", "recognition"])
def test_persistent_success_budget_and_ack(env, kind):
    body = payload()

    def enqueue():
        if kind == "recognition":
            return recognize(env, body)
        return ai(env.client, env.tokens, body["operation_id"])

    first = enqueue()
    assert first.status_code == 202
    rid = first.json()["request_id"]
    queued = write_snapshot(env)
    replay = enqueue()
    assert replay.status_code == 202 and replay.json()["request_id"] == rid
    assert write_snapshot(env) == queued
    with Session(env.engine) as db:
        assert db.scalars(select(AIReservation.request_id)).all() == [rid]
        assert db.scalars(select(CostLedger.event)).all() == ["reserve", "reserve"]
    assert status(env, rid).json()["state"] == "queued"
    assert status(env, rid, "/ack").status_code == 409
    fake = FakeProvider()
    for _ in range(4):
        assert status(env, rid).status_code == 200
    assert fake.calls == 0
    assert Worker(env.queue, fake).run_one()
    result = status(env, rid).json()
    assert result["state"] == "succeeded"
    assert result["result"]["usage"]["total_tokens"] == 120
    settled = write_snapshot(env)
    replay = enqueue()
    assert replay.status_code == 202 and replay.json()["request_id"] == rid
    assert write_snapshot(env) == settled
    assert reservation(env, rid)[0] == "settled"
    assert reservation(env, rid)[2] == 140
    for _ in range(2):
        assert status(env, rid, "/ack").json()["acked"]
    assert status(env, rid, "/cancel").json()["state"] == "succeeded"
    assert not Worker(env.queue, fake).run_one()
    assert fake.calls == 1
    with Session(env.engine) as db:
        assert db.get(AIPayload, rid) is None
        assert db.get(AIResult, rid).raw_response["usage"]["total_tokens"] == 120
        events = db.scalars(
            select(CostLedger.event)
            .where(CostLedger.request_id == rid)
            .order_by(CostLedger.event)
        ).all()
        assert events == ["release", "release", "reserve", "reserve", "settle", "settle"]
        for b in db.scalars(select(BudgetAccount)):
            assert b.spent_amount == 140 and b.reserved_amount == 0


@pytest.mark.parametrize(
    "mode,state,account",
    [
        ("429", "failed", "released"),
        ("5xx", "failed", "released"),
        ("auth", "failed", "released"),
        ("balance", "failed", "released"),
        ("timeout", "delivery_uncertain", "unknown"),
        ("disconnect", "delivery_uncertain", "unknown"),
        ("invalid", "failed", "settled"),
        ("missing_usage", "succeeded", "unknown"),
    ],
)
def test_fake_faults_never_implicitly_retry(env, mode, state, account):
    rid = submit(env)
    fake = FakeProvider(mode)
    assert Worker(env.queue, fake).run_one()
    assert status(env, rid).json()["state"] == state
    assert reservation(env, rid)[0] == account
    env.now[0] += 600
    env.queue.recover_and_clean()
    try:
        assert not Worker(env.queue, fake).run_one()
    except Fault as exc:
        assert mode in {"auth", "balance"} and exc.code == "dispatch_disabled"
    assert fake.calls == 1
    with Session(env.engine) as db:
        if account == "unknown":
            assert all(
                b.reserved_amount > 0 and b.spent_amount == 0
                for b in db.scalars(select(BudgetAccount))
            )
        if mode == "invalid":
            assert (
                db.get(AIResult, rid).raw_response["choices"][0]["message"]["content"]
                == "{truncated"
            )
            assert all(b.spent_amount == 140 for b in db.scalars(select(BudgetAccount)))


@pytest.mark.parametrize(
    "point,calls,expected",
    [
        ("claimed", 0, "queued"),
        ("dispatch_marked", 0, "delivery_uncertain"),
        ("provider_returned", 1, "delivery_uncertain"),
    ],
)
def test_crash_boundary_and_fencing(env, point, calls, expected):
    rid = submit(env)
    fake = FakeProvider()
    worker = Worker(env.queue, fake, "old")

    def crash(stage):
        if stage == point:
            raise SystemExit("synthetic worker crash")

    with pytest.raises(SystemExit):
        worker.run_one(crash)
    assert fake.calls == calls
    with Session(env.engine) as db:
        old_fence = db.get(AIRequest, rid).fence
    env.now[0] += 181
    env.queue.recover_and_clean()
    assert status(env, rid).json()["state"] == expected
    assert not env.queue.finish(
        rid, old_fence, "old", raw=FakeProvider().execute("recipe", {})
    )
    if point == "claimed":
        assert Worker(env.queue, fake, "new").run_one()
        assert fake.calls == 1 and reservation(env, rid)[0] == "settled"
    else:
        assert not Worker(env.queue, fake, "new").run_one()
        assert fake.calls == calls and reservation(env, rid)[0] == "unknown"
        with Session(env.engine) as db:
            attempt = db.scalar(select(AIAttempt).where(AIAttempt.request_id == rid))
            assert (
                attempt.error_code
                == db.get(AIRequest, rid).error_code
                == "lease_expired_uncertain"
            )


def test_cancel_before_send_refunds_only_reservation(env):
    rid = submit(env)
    for _ in range(2):
        assert status(env, rid, "/cancel").json()["state"] == "cancelled"
    assert reservation(env, rid)[0] == "released"
    fake = FakeProvider()
    assert not Worker(env.queue, fake).run_one()
    with Session(env.engine) as db:
        assert db.get(AIPayload, rid) is None
        assert db.scalar(select(func.count()).select_from(AIAttempt)) == 0
        assert all(
            b.reserved_amount == 0 and b.spent_amount == 0
            for b in db.scalars(select(BudgetAccount))
        )


def test_cancel_during_dispatch_settles_without_publishing_the_result(env):
    rid = submit(env)
    worker = "old"
    claim = env.queue.claim(worker)
    assert env.queue.dispatch(*claim, worker)
    assert status(env, rid, "/cancel").json()["state"] == "cancelled"
    assert reservation(env, rid)[0] == "held"
    assert env.queue.heartbeat(*claim, worker)
    assert env.queue.finish(*claim, worker, raw=FakeProvider().execute("recipe", {}))
    assert reservation(env, rid)[0] == "settled"
    assert status(env, rid).json()["state"] == "cancelled"
    assert not env.queue.heartbeat(*claim, worker)
    with Session(env.engine) as db:
        assert db.get(AIResult, rid) is None


def test_payload_and_result_expiry_keep_idempotency_tombstone(env):
    op = str(uuid4())
    rid = submit(env, op)
    env.now[0] += 86401
    env.queue.recover_and_clean()
    env.tokens = login(env.auth, env.email)
    assert status(env, rid).json()["state"] == "cancelled"
    assert reservation(env, rid)[0] == "released"
    assert submit(env, op) == rid
    rid2 = submit(env)
    Worker(env.queue).run_one()
    env.now[0] += 604801
    env.queue.recover_and_clean()
    assert ai(env.client, env.tokens, op).status_code == 401
    env.tokens = login(env.auth, env.email)
    assert status(env, rid2).status_code == 410
    assert ai(env.client, env.tokens, op).status_code == 410
    with Session(env.engine) as db:
        assert db.get(AIResult, rid2) is None and db.get(AIRequest, rid2) is not None


@pytest.mark.parametrize("missing", ["price", "global", "user", "switch"])
def test_missing_configuration_fails_closed(env, missing):
    with Session(env.engine) as db, db.begin():
        if missing == "price":
            db.get(AIControl, "global").price_version = "unconfigured-price-version"
        elif missing == "global":
            db.delete(db.get(BudgetAccount, "global"))
        elif missing == "user":
            db.delete(db.get(BudgetAccount, "user:" + env.user))
        else:
            db.get(AIControl, "global").dispatch_enabled = False
    assert ai(env.client, env.tokens).status_code == 503
    with Session(env.engine) as db:
        assert db.scalar(select(func.count()).select_from(AIRequest)) == 0


def test_legacy_account_result_can_ack_without_new_dispatch_configuration(env):
    rid = str(uuid4())
    with Session(env.engine) as db, db.begin():
        db.delete(db.get(AIControl, "global"))
        db.add(
            AIRequest(
                id=rid,
                owner="user:" + env.user,
                user_id=env.user,
                operation_id=str(uuid4()),
                payload_hash="0" * 64,
                kind="recipe",
                state="succeeded",
                prompt_version="recipe-recommend-v3",
                acked=False,
                delivery="sent",
                result={
                    "content": "{}",
                    "model": "mock-offline-v1",
                    "finish_reason": "stop",
                    "usage": None,
                },
            )
        )
    assert status(env, rid).status_code == 200
    assert status(env, rid, "/ack").json()["acked"]
    assert status(env, rid, "/cancel").json()["state"] == "succeeded"
    assert ai(env.client, env.tokens).status_code == 503


def test_budget_exhaustion_replay_and_emergency_stop(env):
    rid = submit(env)
    with Session(env.engine) as db, db.begin():
        for b in db.scalars(select(BudgetAccount)):
            b.limit_amount = b.reserved_amount
        operation = db.get(AIRequest, rid).operation_id
    assert ai(env.client, env.tokens).status_code == 429
    assert submit(env, operation) == rid
    stop_dispatch(env.engine)
    assert submit(env, operation) == rid
    assert status(env, rid).status_code == 200
    with pytest.raises(Fault):
        Worker(env.queue).run_one()
    assert status(env, rid, "/cancel").json()["state"] == "cancelled"


def test_heartbeat_and_account_disabled_before_dispatch(env):
    submit(env)
    claim = env.queue.claim("test")
    assert env.queue.dispatch(*claim, "test")
    env.now[0] += max(1, env.queue.cfg.lease_seconds // 2)
    assert env.queue.heartbeat(*claim, "test")
    env.now[0] += max(1, env.queue.cfg.lease_seconds // 2)
    assert env.queue.finish(*claim, "test", raw=FakeProvider().execute("recipe", {}))
    rid2 = submit(env)
    with Session(env.engine) as db, db.begin():
        db.get(User, env.user).status = "disabled"
    fake = FakeProvider()
    assert not Worker(env.queue, fake).run_one()
    assert fake.calls == 0 and reservation(env, rid2)[0] == "released"


@pytest.mark.parametrize("dispatched", [False, True])
def test_account_deletion_cleans_sensitive_content_and_keeps_money(env, dispatched):
    from test_auth import PASSWORD

    rid = submit(env)
    if dispatched:
        claim = env.queue.claim("test")
        env.queue.dispatch(*claim, "test")
    r = env.client.request(
        "DELETE", "/v1/me", json={"password": PASSWORD}, headers=headers(env.tokens)
    )
    assert r.status_code == 202
    with Session(env.engine) as db:
        assert db.get(AIPayload, rid) is None and db.get(AIResult, rid) is None
        assert db.get(AIReservation, rid).state == (
            "held" if dispatched else "released"
        )
        assert db.get(AIRequest, rid) is not None


def test_account_deletion_terminal_history_skips_global_control(env, monkeypatch):
    from test_auth import PASSWORD

    rid = submit(env)
    claim = env.queue.claim("test")
    env.queue.dispatch(*claim, "test")
    assert env.queue.finish(*claim, "test", raw=FakeProvider().execute("recipe", {}))

    def unexpected_control(*args, **kwargs):
        raise AssertionError("terminal history must not lock global AI control")

    monkeypatch.setattr(env.queue, "control", unexpected_control)
    response = env.client.request(
        "DELETE", "/v1/me", json={"password": PASSWORD}, headers=headers(env.tokens)
    )
    assert response.status_code == 202
    with Session(env.engine) as db:
        assert db.get(AIResult, rid) is None
        assert db.get(AIPayload, rid) is None
        assert db.get(AIRequest, rid).result is None


def test_provider_executes_without_open_database_transaction(env):
    rid = submit(env)

    class Probe(FakeProvider):
        def execute(self, kind, request):
            assert env.engine.pool.checkedout() == 0
            return super().execute(kind, request)

    assert Worker(env.queue, Probe()).run_one()
    assert status(env, rid).json()["state"] == "succeeded"


def test_database_loss_after_provider_result_never_resends(env, monkeypatch):
    rid = submit(env)
    fake = FakeProvider()
    original = env.queue.finish

    def outage(*args, **kwargs):
        raise OperationalError("synthetic unavailable", {}, None)

    monkeypatch.setattr(env.queue, "finish", outage)
    with pytest.raises(OperationalError):
        Worker(env.queue, fake).run_one()
    monkeypatch.setattr(env.queue, "finish", original)
    env.now[0] += 181
    env.queue.recover_and_clean()
    assert reservation(env, rid)[0] == "unknown"
    assert not Worker(env.queue, fake).run_one() and fake.calls == 1


@pytest.mark.parametrize(
    "usage",
    [
        None,
        {},
        {"prompt_tokens": True, "completion_tokens": 1},
        {"prompt_tokens": -1, "completion_tokens": 1},
        {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 3},
        {"prompt_tokens": 2, "completion_tokens": 1, "prompt_cache_hit_tokens": 1},
    ],
)
def test_bad_usage_does_not_become_free(env, usage):
    rid = submit(env)
    claim = env.queue.claim("test")
    env.queue.dispatch(*claim, "test")
    raw = FakeProvider().execute("recipe", {})
    raw["usage"] = usage
    assert env.queue.finish(*claim, "test", raw=raw)
    assert reservation(env, rid)[0] == "unknown"


def test_usage_overrun_keeps_true_cost_and_stops_dispatch(env):
    rid = submit(env)
    claim = env.queue.claim("test")
    env.queue.dispatch(*claim, "test")
    raw = FakeProvider().execute("recipe", {})
    raw["usage"] = {"prompt_tokens": 20_000_000, "completion_tokens": 0}
    assert env.queue.finish(*claim, "test", raw=raw)
    assert reservation(env, rid)[2] == 20_000_000
    with Session(env.engine) as db:
        assert not db.get(AIControl, "global").dispatch_enabled
        assert db.get(BudgetAccount, "global").spent_amount == 20_000_000


def test_request_builder_keeps_prompts_and_no_client_controls(env):
    body = payload()
    body["user_description"] = "  一碗饭  "
    request = build_request("recognition", body)
    assert request["messages"][0]["content"] == BUNDLE["food_system"]
    assert (
        request["messages"][1]["content"][0]["text"]
        == BUNDLE["food_user"] + "\n用户补充线索：一碗饭"
    )
    assert request["max_tokens"] == 2048 and "response_format" not in request
    for field in [
        "provider",
        "model",
        "api_key",
        "system_prompt",
        "budget_limit",
        "user_id",
    ]:
        bad = body | {field: "not-allowed"}
        r = env.client.post(
            "/v1/ai/recognitions",
            json=bad,
            headers=headers(env.tokens) | {"Idempotency-Key": body["operation_id"]},
        )
        assert r.status_code == 422
    recipe = build_request(
        "recipe",
        {
            "question": "晚饭",
            "history": [{"question": "嗨", "answer": {"reply": "你好", "picks": []}}],
        },
    )
    assert recipe["messages"][0]["content"] == BUNDLE["recipe_system"]
    assert json.loads(recipe["messages"][2]["content"]) == {
        "reply": "你好",
        "recommendations": [],
    }
    assert recipe["max_tokens"] == 700 and recipe["response_format"] == {
        "type": "json_object"
    }


@pytest.mark.parametrize("intent", ["initial", "rerecognize", "correction", "append"])
def test_recognition_queue_preserves_intent_and_raw_content(env, intent):
    body = payload() | {"intent": intent, "user_description": "  合成米饭线索  "}
    sent = env.client.post(
        "/v1/ai/recognitions",
        json=body,
        headers=headers(env.tokens) | {"Idempotency-Key": body["operation_id"]},
    )
    assert sent.status_code == 202
    rid = sent.json()["request_id"]
    with Session(env.engine) as db:
        assert db.get(AIPayload, rid).body["intent"] == intent
        assert db.get(AIPayload, rid).body["image"] == body["image"]
        assert db.get(AIReservation, rid).amount == 8_004_096

    class Captured(FakeProvider):
        def execute(self, kind, request):
            assert kind == "recognition" and request["max_tokens"] == 2048
            assert (
                request["messages"][1]["content"][1]["image_url"]["url"]
                == "data:image/jpeg;base64," + body["image"]["base64"]
            )
            return super().execute(kind, request)

    assert Worker(env.queue, Captured()).run_one()
    result = status(env, rid).json()
    assert (
        result["prompt_version"] == CENTRAL_MEAL_V2 and result["state"] == "succeeded"
    )
    assert json.loads(result["result"]["content"]) == {
        "format": CENTRAL_MEAL_V2,
        "meal_name": None,
        "unreliable_image": False,
    }
    with Session(env.engine) as db:
        raw = db.get(AIResult, rid).raw_response
        assert result["result"]["content"] == raw["choices"][0]["message"]["content"]


def pg_only(env):
    if env.engine.dialect.name != "postgresql":
        pytest.skip("Real PG row locks required")


def test_pg_concurrent_same_operation_one_reservation(env):
    pg_only(env)
    body = Recipe(
        operation_id=uuid4(),
        consent_version="recipe-send-v2",
        catalog_version=BUNDLE["catalog_version"],
        question="晚饭吃什么",
    )

    def enqueue(_):
        return env.queue.enqueue(body, "recipe", env.user, str(body.operation_id))

    with ThreadPoolExecutor(max_workers=8) as pool:
        responses = list(pool.map(enqueue, range(16)))
    assert len({r["request_id"] for r in responses}) == 1
    with Session(env.engine) as db:
        assert db.scalar(select(func.count()).select_from(AIRequest)) == 1
        assert db.scalar(select(func.count()).select_from(AIReservation)) == 1
        assert db.scalar(select(func.count()).select_from(CostLedger)) == 2


def test_pg_budget_competition_cannot_overreserve(env):
    pg_only(env)
    with Session(env.engine) as db, db.begin():
        db.get(BudgetAccount, "global").limit_amount = 8_001_400
    users = [env.tokens]
    for _ in range(3):
        users.append(login(env.auth, register_ai(env.auth)))

    def post(token):
        with TestClient(env.app) as c:
            return ai(c, token)

    with ThreadPoolExecutor(max_workers=4) as pool:
        responses = list(pool.map(post, users))
    assert sorted(r.status_code for r in responses) == [202, 429, 429, 429]
    with Session(env.engine) as db:
        b = db.get(BudgetAccount, "global")
        assert b.reserved_amount == b.limit_amount and b.spent_amount == 0


def test_pg_two_workers_one_claim(env):
    pg_only(env)
    rid = submit(env)
    with ThreadPoolExecutor(max_workers=2) as pool:
        claims = list(pool.map(env.queue.claim, ["one", "two"]))
    assert len([c for c in claims if c]) == 1
    assert next(c for c in claims if c)[0] == rid


def test_pg_skip_locked_row_is_skipped(env):
    pg_only(env)
    a = submit(env)
    b = submit(env)
    with Session(env.engine) as db, db.begin():
        db.execute(select(AIRequest).where(AIRequest.id == a).with_for_update())
        with ThreadPoolExecutor(max_workers=1) as pool:
            claim = pool.submit(env.queue.claim, "other").result(timeout=5)
        assert claim[0] == b


def test_pg_user_and_global_concurrency_caps(env):
    pg_only(env)
    first = submit(env)
    submit(env)
    a = env.queue.claim("a")
    assert env.queue.dispatch(*a, "a")
    assert env.queue.claim("b") is None
    assert status(env, first).json()["state"] in {"queued", "dispatching"}
    # Two independent owners can use the two slots, a third must wait.
    other = []
    for _ in range(2):
        tok = login(env.auth, register_ai(env.auth))
        r = ai(env.client, tok)
        other.append(r.json()["request_id"])
    claims = []
    for i, rid in enumerate(other):
        claim = env.queue.claim("c" + str(i))
        claims.append(env.queue.dispatch(*claim, "c" + str(i)) if claim else None)
    assert claims[0] is not None and claims[1] is None


def test_busy_user_does_not_block_other_queue_owners(env):
    first = submit(env)
    submit(env)
    claim = env.queue.claim("first")
    assert env.queue.dispatch(*claim, "first")
    other = login(env.auth, register_ai(env.auth))
    other_id = ai(env.client, other).json()["request_id"]
    claim2 = env.queue.claim("second")
    assert claim2[0] == other_id and claim2[0] != first
