"""Independent real-send count limit: reviewed, monotonic, consumed pre-send."""

import json
import threading
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from sqlalchemy import event, func, select, text
from sqlalchemy.exc import DatabaseError, IntegrityError
from sqlalchemy.orm import Session

from app import budget_policy, send_limits
from app.auth import Fault
from app.db import (
    AIAttempt,
    AIPayload,
    AIRequest,
    AIReservation,
    AISendConsumption,
    AISendGrant,
    AISendLimit,
    BudgetAccount,
    CostLedger,
)
from app.real_vision_provider import RealVisionProvider
from app.worker import Worker
from test_api import payload
from test_auth import headers, login, register_ai
from test_m3b01 import FakeConnection, FakeResponse, key_file
from test_provider_safety import completion, enable_vault
from test_queue import env, pg_only, reservation, status  # noqa: F401
from test_auth import authenv  # noqa: F401
from test_real_ai_continuous import YUAN, grant, run, sends, write_policy
from app.ai_admin import configure_cny_continuous

CODE = "real_vision_slot_unavailable"


@pytest.fixture
def paid(env, tmp_path):  # noqa: F811
    """Real mode with budget but WITHOUT any send grant."""
    enable_vault(env, tmp_path)
    cfg = env.queue.cfg
    cfg.provider, cfg.mock_auto_allowance = "deepseek", False
    cfg.deepseek_key_file = str(key_file(tmp_path))
    cfg.ai_creates_per_minute = 100
    write_policy(cfg, tmp_path, env.now[0])
    configure_cny_continuous(env.engine)
    grant(env, "global", 100 * YUAN)
    grant(env, "user_daily_default", 50 * YUAN)
    env.queue.resume_reviewed()
    env.tmp = tmp_path
    return env


def post(env, kind, tokens=None, body=None):  # noqa: F811
    if kind == "recognition":
        body = body or payload()
        path = "/v1/ai/recognitions"
    else:
        from app.provider import BUNDLE

        body = body or {
            "operation_id": str(uuid4()),
            "question": "晚餐吃什么",
            "consent_version": "recipe-send-v2",
            "catalog_version": BUNDLE["catalog_version"],
        }
        path = "/v1/ai/recipe-recommendations"
    r = env.client.post(
        path,
        json=body,
        headers=headers(tokens or env.tokens)
        | {"Idempotency-Key": body["operation_id"]},
    )
    return r, body


def counters(env):  # noqa: F811
    with Session(env.engine) as db:
        return {
            r.id: (r.granted, r.used) for r in db.scalars(select(AISendLimit)).all()
        }


def consumed(env):  # noqa: F811
    with Session(env.engine) as db:
        return db.scalar(select(func.count()).select_from(AISendConsumption))


def test_no_grant_no_request_even_with_budget(paid):
    env = paid  # noqa: F811
    for kind in ("recognition", "recipe"):
        r, _ = post(env, kind)
        assert (r.status_code, r.json()["error"]["code"]) == (503, CODE)
        assert r.json()["error"]["delivery"] == "not_sent"
    with Session(env.engine) as db:
        assert db.scalar(select(func.count()).select_from(AIRequest)) == 0


@pytest.mark.parametrize(
    "refusal", [None, CODE, "real_ai_kind_disabled"], ids=["accepted", "quota", "kind"]
)
def test_enqueue_send_limit_sql_and_refusal_order(paid, refusal, monkeypatch):
    env = paid  # noqa: F811
    if refusal is None:
        sends(env, "recipe", 1)
    else:
        # Missing price would also refuse the request, but has lower priority.
        monkeypatch.setattr(env.queue, "price_version", lambda: "missing-test-price")
        if refusal == "real_ai_kind_disabled":
            write_policy(env.queue.cfg, env.tmp, env.now[0], kinds=["recognition"])

    statements = []

    def capture(conn, cursor, statement, parameters, context, executemany):
        statements.append(
            (" ".join(statement.lower().split()), len(parameters) if executemany else 1)
        )

    event.listen(env.engine, "before_cursor_execute", capture)
    try:
        response, _ = post(env, "recipe")
    finally:
        event.remove(env.engine, "before_cursor_execute", capture)

    send_reads = [
        i for i, (sql, _) in enumerate(statements) if "from ai_send_limits " in sql
    ]
    payload_writes = [
        i
        for i, (sql, _) in enumerate(statements)
        if sql.startswith("insert into ai_payloads ")
    ]
    send_statements = [statements[i][1] for i in send_reads]
    print(
        f"P1-3 {refusal or 'accepted'}: request={len(statements)}/"
        f"{sum(count for _, count in statements)}, "
        f"send_limit={len(send_reads)}/{sum(send_statements)}"
    )
    if refusal is not None:
        assert (response.status_code, response.json()["error"]["code"]) == (
            503,
            refusal,
        )
        assert send_statements == ([1] if refusal == CODE else [])
        assert not payload_writes
        return

    assert response.status_code == 202, response.text
    assert send_statements == [1, 1]
    precheck, locked = send_reads
    (payload_write,) = payload_writes
    assert precheck < payload_write < locked
    if env.engine.dialect.name == "postgresql":
        (control_lock,) = [
            i
            for i, (sql, _) in enumerate(statements)
            if "from ai_control " in sql and "for update" in sql
        ]
        (budget_lock,) = [
            i
            for i, (sql, _) in enumerate(statements)
            if "from budget_accounts " in sql and "for update" in sql
        ]
        assert payload_write < control_lock < locked < budget_lock


def test_budget_only_records_each_real_send_without_a_counter(paid):
    env = paid  # noqa: F811
    write_policy(env.queue.cfg, env.tmp, env.now[0], enforce_send_limits=False)
    new_account = login(env.auth, register_ai(env.auth))
    for kind in ("recognition", "recipe"):
        response, body = post(env, kind, new_account)
        assert response.status_code == 202
        request_id = response.json()["request_id"]
        ok, connection = run(env, completion(kind))
        assert ok and len(connection.sent) == 1
        result = env.client.get(
            "/v1/ai/operations/" + body["operation_id"], headers=headers(new_account)
        )
        assert result.json()["state"] == "succeeded"
        replay, _ = post(env, kind, new_account, body=body)
        assert replay.json()["request_id"] == request_id
        with Session(env.engine) as db:
            attempt = db.scalars(
                select(AIAttempt).where(AIAttempt.request_id == request_id)
            ).one()
            assert attempt.attempt_no == 1 and attempt.state == "succeeded"
    assert counters(env) == {} and consumed(env) == 0


def test_budget_only_retains_money_gate_and_rejects_invalid_policy(paid):
    env = paid  # noqa: F811
    write_policy(env.queue.cfg, env.tmp, env.now[0], enforce_send_limits="false")
    denied, _ = post(env, "recognition")
    assert (denied.status_code, denied.json()["error"]["code"]) == (503, "real_ai_disabled")
    write_policy(env.queue.cfg, env.tmp, env.now[0], enforce_send_limits=False)
    month, _ = budget_policy.periods(env.now[0])
    with Session(env.engine) as db, db.begin():
        db.get(BudgetAccount, budget_policy.global_id(month)).limit_amount = 0
    denied, _ = post(env, "recognition")
    assert (denied.status_code, denied.json()["error"]["code"]) == (429, "budget_exhausted")
    assert consumed(env) == 0


def test_sequential_vision_then_recipe_gate(paid):
    env = paid  # noqa: F811
    other = login(env.auth, register_ai(env.auth))
    # Call #1: one reviewed recognition send for the test account only.
    sends(env, "recognition", 1, user_id=env.user, reason="probe")
    r, _ = post(env, "recipe")
    assert (r.status_code, r.json()["error"]["code"]) == (503, CODE)
    r, _ = post(env, "recognition", other)  # other accounts get nothing
    assert (r.status_code, r.json()["error"]["code"]) == (503, CODE)
    r, body = post(env, "recognition")
    assert r.status_code == 202
    rid = r.json()["request_id"]
    r2, _ = post(env, "recognition")  # pending request already holds the send
    assert (r2.status_code, r2.json()["error"]["code"]) == (503, CODE)
    ok, conn = run(env, completion("recognition"))
    assert ok and len(conn.sent) == 1
    assert status(env, rid).json()["state"] == "succeeded"
    assert counters(env) == {"sends:recognition:" + env.user: (1, 1)}
    # Idempotent replay never consumes a second send.
    replay, _ = post(env, "recognition", body=body)
    assert replay.status_code == 202 and replay.json()["request_id"] == rid
    r, _ = post(env, "recognition")
    assert (r.status_code, r.json()["error"]["code"]) == (503, CODE)
    ok, again = run(env, completion("recognition"))
    assert not ok and again.sent == []
    # Call #2 is only possible after a separate reviewed recipe grant.
    sends(env, "recipe", 1, user_id=env.user, reason="probe")
    r, _ = post(env, "recipe")
    assert r.status_code == 202
    ok, conn = run(env, completion("recipe"))
    assert ok and len(conn.sent) == 1
    r, _ = post(env, "recipe")
    assert (r.status_code, r.json()["error"]["code"]) == (503, CODE)
    assert consumed(env) == 2
    assert sorted(counters(env).values()) == [(1, 1), (1, 1)]


@pytest.mark.parametrize("outcome", ["timeout", "lost", "http401", "bad_body"])
def test_send_is_consumed_before_network_and_never_refunded(paid, outcome):
    env = paid  # noqa: F811
    sends(env, "recipe", 1, user_id=env.user)
    r, _ = post(env, "recipe")
    rid = r.json()["request_id"]
    if outcome == "http401":
        conn = FakeConnection(FakeResponse(401, [b'{"error":{}}']))
        Worker(
            env.queue, RealVisionProvider(env.queue.cfg, connection_factory=conn)
        ).run_one()
    elif outcome == "bad_body":
        _, conn = run(env, {"error": {"message": "x"}})
    else:
        error = TimeoutError() if outcome == "timeout" else ConnectionError()
        _, conn = run(env, completion("recipe"), response_error=error)
    assert len(conn.sent) == 1
    assert status(env, rid).json()["state"] != "succeeded"
    assert counters(env) == {"sends:recipe:" + env.user: (1, 1)}
    assert consumed(env) == 1
    r, _ = post(env, "recipe")
    assert r.status_code == 503


def test_connect_failure_still_consumes_send(paid):
    """The send is taken in the send-boundary commit, before connect()."""
    env = paid  # noqa: F811
    sends(env, "recognition", 1, user_id=env.user)
    post(env, "recognition")
    _, conn = run(env, completion("recognition"), connect_error=OSError())
    assert counters(env)["sends:recognition:" + env.user] == (1, 1)


def test_dispatch_time_exhaustion_cancels_and_releases(paid, monkeypatch):
    env = paid  # noqa: F811
    # Bypass the advisory creation check to reach the hard dispatch gate.
    monkeypatch.setattr(send_limits, "require_available", lambda *a: None)
    sends(env, "recognition", 1)  # shared "any" counter
    users = [env.tokens, login(env.auth, register_ai(env.auth))]
    rids = [post(env, "recognition", t)[0].json()["request_id"] for t in users]
    total = 0
    for _ in rids:
        ok, conn = run(env, completion("recognition"))
        total += len(conn.sent)
    assert total == 1
    states = sorted(
        (status_of(env, rid, t)["state"], status_of(env, rid, t)["error_code"])
        for rid, t in zip(rids, users)
    )
    assert states == [("cancelled", "real_send_limit_exhausted"), ("succeeded", None)]
    cancelled = [
        rid
        for rid, t in zip(rids, users)
        if status_of(env, rid, t)["state"] == "cancelled"
    ][0]
    assert reservation(env, cancelled)[0] == "released"
    assert counters(env) == {"sends:recognition:any": (1, 1)}


def status_of(env, rid, tokens):  # noqa: F811
    return env.client.get("/v1/ai/requests/" + rid, headers=headers(tokens)).json()


def test_user_counter_first_then_shared(paid):
    env = paid  # noqa: F811
    sends(env, "recipe", 1, user_id=env.user)
    sends(env, "recipe", 1)
    for _ in range(2):
        assert post(env, "recipe")[0].status_code == 202
        ok, conn = run(env, completion("recipe"))
        assert len(conn.sent) == 1
    assert counters(env) == {
        "sends:recipe:" + env.user: (1, 1),
        "sends:recipe:any": (1, 1),
    }
    assert post(env, "recipe")[0].status_code == 503


def test_counter_is_monotonic_and_audit_append_only(paid):
    env = paid  # noqa: F811
    op = str(uuid4())
    sends(env, "recipe", 2, user_id=env.user, op=op)
    assert sends(env, "recipe", 2, user_id=env.user, op=op) == op  # idempotent
    with pytest.raises(Fault, match="grant_conflict"):
        sends(env, "recipe", 3, user_id=env.user, op=op)
    post(env, "recipe")
    run(env, completion("recipe"))
    lid = "sends:recipe:" + env.user
    assert counters(env) == {lid: (2, 1)}
    for sql in (
        "UPDATE ai_send_limits SET used = 0",
        "UPDATE ai_send_limits SET granted = 1",
        "UPDATE ai_send_limits SET used = 3",  # CHECK used <= granted
        "UPDATE ai_send_limits SET user_id = NULL",
        "DELETE FROM ai_send_limits",
        "UPDATE ai_send_grants SET sends = 50",
        "DELETE FROM ai_send_grants",
        "DELETE FROM ai_send_consumptions",
        "UPDATE ai_send_consumptions SET kind = 'recognition'",
    ):
        with pytest.raises((DatabaseError, IntegrityError)):
            with Session(env.engine) as db, db.begin():
                db.execute(text(sql))
    assert counters(env) == {lid: (2, 1)}
    with Session(env.engine) as db:
        assert len(db.scalars(select(AISendGrant)).all()) == 1


def test_grant_validation(paid):
    env = paid  # noqa: F811
    for kwargs in (
        dict(kind="chat", n=1),
        dict(kind="recipe", n=0),
        dict(kind="recipe", n=101),
        dict(kind="recipe", n=1, reason="free"),
        dict(kind="recipe", n=1, user_id=str(uuid4())),  # no such active user
    ):
        with pytest.raises(ValueError):
            sends(env, kwargs.pop("kind"), kwargs.pop("n"), **kwargs)
    with pytest.raises(ValueError):
        send_limits.grant_sends(
            env.engine,
            operation_id=str(uuid4()),
            kind="recipe",
            sends=1,
            reviewer="has space",
            reason="probe",
            review_ref="r:1",
            now=env.now[0],
        )
    assert counters(env) == {}


def test_mock_mode_ignores_send_limits(env):  # noqa: F811
    r, _ = post(env, "recipe")
    assert r.status_code == 202
    assert counters(env) == {}


def test_send_limit_does_not_bypass_cny_budget(paid):
    env = paid  # noqa: F811
    sends(env, "recipe", 50, user_id=env.user)
    # Daily allowance ¥50 holds at most 22 queued ¥2.20 reserves.
    codes = [post(env, "recipe")[0].status_code for _ in range(23)]
    assert codes[:22] == [202] * 22
    r, _ = post(env, "recipe")
    assert (r.status_code, r.json()["error"]["code"]) == (429, "budget_exhausted")
    assert counters(env) == {"sends:recipe:" + env.user: (50, 0)}


# ---- PostgreSQL concurrency --------------------------------------------------


def test_pg_parallel_enqueue_rechecks_last_shared_send(paid, monkeypatch):
    env = paid  # noqa: F811
    pg_only(env)
    other = login(env.auth, register_ai(env.auth))
    sends(env, "recipe", 1)
    after_precheck = threading.Barrier(2, timeout=10)
    seal = env.queue.vault.seal

    def synchronized_seal(payload, aad):
        # Both accounts reach sealing, so both saw the same slot in precheck.
        after_precheck.wait()
        return seal(payload, aad)

    def enqueue(tokens):
        response, body = post(env, "recipe", tokens)
        return response, body, tokens

    with monkeypatch.context() as patch:
        patch.setattr(env.queue.vault, "seal", synchronized_seal)
        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = sorted(
                pool.map(enqueue, [env.tokens, other]), key=lambda r: r[0].status_code
            )

    (accepted, body, owner), (refused, _, _) = outcomes
    assert accepted.status_code == 202, accepted.text
    assert refused.status_code == 503, refused.text
    assert refused.json()["error"]["code"] == CODE
    rid = accepted.json()["request_id"]
    replay, _ = post(env, "recipe", owner, body)
    assert replay.status_code == 202 and replay.json()["request_id"] == rid

    with Session(env.engine) as db:
        assert db.scalars(select(AIRequest.id)).one() == rid
        assert db.scalars(select(AIPayload.request_id)).one() == rid
        held = db.scalars(select(AIReservation)).one()
        assert (held.request_id, held.state) == (rid, "held")
        entries = list(db.scalars(select(CostLedger)))
        assert {entry.budget_id for entry in entries} == {
            held.global_budget_id,
            held.user_budget_id,
        }
        assert [(entry.request_id, entry.event, entry.amount) for entry in entries] == [
            (rid, "reserve", held.amount),
            (rid, "reserve", held.amount),
        ]
        for budget_id in (held.global_budget_id, held.user_budget_id):
            budget = db.get(BudgetAccount, budget_id)
            assert (budget.reserved_amount, budget.spent_amount) == (held.amount, 0)
    assert counters(env) == {"sends:recipe:any": (1, 0)}
    assert consumed(env) == 0


def _queued_requests(env, n, monkeypatch):  # noqa: F811
    monkeypatch.setattr(send_limits, "require_available", lambda *a: None)
    rids = []
    for _ in range(n):
        tokens = login(env.auth, register_ai(env.auth))
        r, _ = post(env, "recognition", tokens)
        assert r.status_code == 202, r.text
        rids.append(r.json()["request_id"])
    return rids


def test_pg_parallel_consume_one_send_exactly_one_winner(paid, monkeypatch):
    env = paid  # noqa: F811
    pg_only(env)
    # 12 < SQLAlchemy default pool (5 + 10 overflow): all hold a connection.
    rids = _queued_requests(env, 12, monkeypatch)
    sends(env, "recognition", 1)
    barrier = threading.Barrier(len(rids), timeout=30)

    def attempt(rid):
        # Deliberately NOT holding the ai_control lock: the counter alone must
        # serialise competing consumers.
        with Session(env.engine) as db, db.begin():
            row = db.get(AIRequest, rid)
            barrier.wait()
            return send_limits.consume(db, row, env.now[0])

    with ThreadPoolExecutor(max_workers=len(rids)) as pool:
        results = list(pool.map(attempt, rids))
    assert sum(r is not None for r in results) == 1
    assert counters(env) == {"sends:recognition:any": (1, 1)}
    assert consumed(env) == 1


def test_pg_parallel_consume_three_sends_exactly_three(paid, monkeypatch):
    env = paid  # noqa: F811
    pg_only(env)
    rids = _queued_requests(env, 12, monkeypatch)
    sends(env, "recognition", 3)
    barrier = threading.Barrier(len(rids), timeout=30)

    def attempt(rid):
        with Session(env.engine) as db, db.begin():
            row = db.get(AIRequest, rid)
            barrier.wait()
            return send_limits.consume(db, row, env.now[0])

    with ThreadPoolExecutor(max_workers=len(rids)) as pool:
        results = list(pool.map(attempt, rids))
    assert sum(r is not None for r in results) == 3
    assert counters(env) == {"sends:recognition:any": (3, 3)}
    assert consumed(env) == 3


def test_pg_parallel_workers_one_send_one_post(paid, monkeypatch):
    env = paid  # noqa: F811
    pg_only(env)
    env.queue.cfg.global_concurrency = 4
    rids = _queued_requests(env, 6, monkeypatch)
    sends(env, "recognition", 1)
    raw = json.dumps(completion("recognition")).encode()

    def work(_):
        conn = FakeConnection(FakeResponse(200, [raw]))
        provider = RealVisionProvider(env.queue.cfg, connection_factory=conn)
        worker = Worker(env.queue, provider)
        posts = 0
        for _ in range(3):
            try:
                worker.run_one()
            except Fault:
                pass
        posts += len(conn.sent)
        return posts

    with ThreadPoolExecutor(max_workers=6) as pool:
        posts = list(pool.map(work, range(6)))
    assert sum(posts) == 1
    assert counters(env) == {"sends:recognition:any": (1, 1)}
    assert consumed(env) == 1
    with Session(env.engine) as db:
        states = [db.get(AIRequest, rid).state for rid in rids]
    assert states.count("succeeded") == 1
    assert "dispatching" not in states


def test_pg_parallel_grants_same_operation_once(paid):
    env = paid  # noqa: F811
    pg_only(env)
    op = str(uuid4())
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(
            pool.map(lambda _: _try(lambda: sends(env, "recipe", 2, op=op)), range(8))
        )
    assert op in results
    assert counters(env) == {"sends:recipe:any": (2, 0)}
    with Session(env.engine) as db:
        assert len(db.scalars(select(AISendGrant)).all()) == 1


def _try(fn):
    try:
        return fn()
    except (IntegrityError, DatabaseError):
        return None


def test_migration_0009_tables_and_guards(tmp_path, monkeypatch):
    from alembic import command
    from alembic.config import Config
    from sqlalchemy import create_engine, inspect

    monkeypatch.setenv("AUTH_MODE", "legacy_mock")
    monkeypatch.setenv("ENVIRONMENT", "test")
    url = f"sqlite:///{tmp_path}/m.sqlite"
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("MOCK_ACCESS_TOKEN", "synthetic-migration-token-only")
    command.upgrade(Config("alembic.ini"), "head")
    engine = create_engine(url)
    names = set(inspect(engine).get_table_names())
    assert {"ai_send_grants", "ai_send_limits", "ai_send_consumptions"} <= names
    with engine.begin() as db:
        db.execute(
            text(
                "INSERT INTO ai_send_limits (id, kind, user_id, granted, used) "
                "VALUES ('sends:recipe:any', 'recipe', NULL, 1, 0)"
            )
        )
        db.execute(text("UPDATE ai_send_limits SET used = 1"))
    for sql in (
        "UPDATE ai_send_limits SET used = 0",
        "UPDATE ai_send_limits SET used = 2",
        "DELETE FROM ai_send_limits",
    ):
        with pytest.raises((DatabaseError, IntegrityError)):
            with engine.begin() as db:
                db.execute(text(sql))
    engine.dispose()
