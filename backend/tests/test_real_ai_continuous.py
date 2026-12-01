"""Continuous real-AI mode: reviewed policy + CNY period budgets, zero network."""

import json
from uuid import uuid4

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import DatabaseError, IntegrityError
from sqlalchemy.orm import Session

from app.ai_admin import configure_cny_continuous, configure_cny_vision, stop_dispatch
from app.auth import Fault
from app.budget_policy import grant_budget, periods, status as budget_status
from app.db import (
    AIBudgetGrant,
    AIControl,
    AIReservation,
    BudgetAccount,
    CostLedger,
)
from app.dispatch_gate import deployment_epoch
from app.real_vision_gate import RESERVE_NANOYUAN, real_ai_policy
from app.send_limits import grant_sends
from app.real_vision_provider import RealVisionProvider
from app.worker import Worker
from test_auth import ai, headers, login, register_ai
from test_m3b01 import FakeConnection, FakeResponse, key_file, recognition
from test_provider_safety import completion, enable_vault
from test_queue import env, reservation, status  # noqa: F401
from test_auth import authenv  # noqa: F401

YUAN = 10**9


def write_policy(cfg, tmp_path, now, **overrides):
    path = tmp_path / "policy.json"
    value = {
        "schema": "qingshi-real-ai-policy-v1",
        "epoch": deployment_epoch(cfg.dispatch_marker_file),
        "currency": "CNY",
        "model": "deepseek-flash",
        "kinds": ["recognition", "recipe"],
        "reserve_nanos": RESERVE_NANOYUAN,
        "accept_unproven_cost_bound": True,
        "reviewed_by": "owner_review",
        "review_ref": "review:fixture",
        "reviewed_at": now - 10,
        "expires_at": now + 30 * 86400,
    } | overrides
    if path.exists():
        path.chmod(0o600)
    path.write_text(json.dumps(value))
    path.chmod(0o600)
    cfg.real_ai_policy_file = str(path)
    return path


def grant(env, scope, amount, period=None, user_id=None, op=None, **kw):  # noqa: F811
    month, day = periods(env.now[0])
    return grant_budget(
        env.engine,
        operation_id=op or str(uuid4()),
        scope=scope,
        period=period or (month if scope == "global" else day),
        amount_nanos=amount,
        reviewer=kw.get("reviewer", "owner_review"),
        reason=kw.get(
            "reason",
            {
                "global": "monthly_allocation",
                "user_daily_default": "daily_default",
                "user": "user_topup",
            }[scope],
        ),
        review_ref="review:fixture",
        user_id=user_id,
        now=env.now[0],
    )


def sends(env, kind, n, user_id=None, op=None, reason="acceptance_test"):  # noqa: F811
    return grant_sends(
        env.engine,
        operation_id=op or str(uuid4()),
        kind=kind,
        sends=n,
        reviewer="owner_review",
        reason=reason,
        review_ref="review:fixture",
        user_id=user_id,
        now=env.now[0],
    )


@pytest.fixture
def real(env, tmp_path):  # noqa: F811
    enable_vault(env, tmp_path)
    cfg = env.queue.cfg
    cfg.provider = "deepseek"
    cfg.mock_auto_allowance = False
    cfg.deepseek_key_file = str(key_file(tmp_path))
    write_policy(cfg, tmp_path, env.now[0])
    configure_cny_continuous(env.engine)
    grant(env, "global", 50 * YUAN)
    grant(env, "user_daily_default", 5 * YUAN)
    sends(env, "recognition", 50)
    sends(env, "recipe", 50)
    env.queue.resume_reviewed()
    env.tmp = tmp_path
    return env


def run(env, raw=None, **connection):  # noqa: F811
    conn = FakeConnection(
        FakeResponse(200, [json.dumps(raw).encode()]) if raw is not None else None,
        **connection,
    )
    provider = RealVisionProvider(env.queue.cfg, connection_factory=conn)
    return Worker(env.queue, provider).run_one(), conn


def recipe(env, tokens=None):  # noqa: F811
    r = ai(env.client, tokens or env.tokens)
    assert r.status_code == 202, r.text
    return r.json()["request_id"]


def control(env):  # noqa: F811
    with Session(env.engine) as db:
        row = db.get(AIControl, "global")
        return row.dispatch_enabled, row.reason


def test_policy_fails_closed(env, tmp_path):  # noqa: F811
    cfg, now = env.queue.cfg, env.now[0]
    cfg.real_ai_policy_file = None
    with pytest.raises(Fault, match="real_ai_disabled"):
        real_ai_policy(cfg, now)
    path = write_policy(cfg, tmp_path, now)
    assert real_ai_policy(cfg, now).kinds == ("recognition", "recipe")
    path.chmod(0o644)
    with pytest.raises(Fault, match="real_ai_disabled"):
        real_ai_policy(cfg, now)
    for bad in (
        {"expires_at": now - 1},
        {"expires_at": now + 40 * 86400},
        {"reviewed_at": now + 5},
        {"epoch": str(uuid4())},
        {"kinds": []},
        {"kinds": ["recognition", "chat"]},
        {"reserve_nanos": 1},
        {"model": "deepseek-pro"},
        {"accept_unproven_cost_bound": False},
        {"reviewed_by": "bad reviewer"},
        {"max_posts": 1},
    ):
        write_policy(cfg, tmp_path, now, **bad)
        with pytest.raises(Fault, match="real_ai_disabled"):
            real_ai_policy(cfg, now)


def test_continuous_two_users_both_kinds_settle_from_usage(real):
    env = real  # noqa: F811
    second_email = register_ai(env.auth)
    second = login(env.auth, second_email)
    sent = 0
    for tokens in (env.tokens, second):
        for kind in ("recognition", "recipe"):
            if kind == "recognition":
                r = env.client.post(
                    "/v1/ai/recognitions",
                    json=(body := __import__("test_api").payload()),
                    headers=headers(tokens) | {"Idempotency-Key": body["operation_id"]},
                )
                assert r.status_code == 202, r.text
                rid = r.json()["request_id"]
            else:
                rid = recipe(env, tokens)
            raw = completion(kind)
            ok, conn = run(env, raw)
            assert ok and len(conn.sent) == 1
            sent += 1
            state, amount, actual = reservation(env, rid)
            # 40 hit * 40 + 60 miss * 2000 + output * 8000 nanoyuan (documented peak)
            expected = 40 * 40 + 60 * 2000 + raw["usage"]["completion_tokens"] * 8000
            assert (state, amount, actual) == ("settled", RESERVE_NANOYUAN, expected)
            assert control(env) == (True, "administrator_reviewed")
    assert sent == 4
    month, day = periods(env.now[0])
    with Session(env.engine) as db:
        g = db.get(BudgetAccount, "cny:global:" + month)
        assert g.reserved_amount == 0 and 0 < g.spent_amount < YUAN
        users = db.scalars(
            select(BudgetAccount).where(BudgetAccount.id.like("cny:user:%:" + day))
        ).all()
        assert len(users) == 2
        assert all(u.limit_amount == 5 * YUAN and u.reserved_amount == 0 for u in users)
        assert {
            e.event
            for e in db.scalars(select(CostLedger).where(CostLedger.budget_id == g.id))
        } == {"reserve", "settle", "release"}
    # Account isolation: the second user cannot read the first user's request.
    assert (
        env.client.get(
            "/v1/ai/requests/" + rid, headers=headers(env.tokens)
        ).status_code
        == 404
    )


def test_budget_unconfigured_and_exhausted(env, tmp_path):  # noqa: F811
    enable_vault(env, tmp_path)
    cfg = env.queue.cfg
    cfg.provider, cfg.mock_auto_allowance = "deepseek", False
    cfg.deepseek_key_file = str(key_file(tmp_path))
    write_policy(cfg, tmp_path, env.now[0])
    configure_cny_continuous(env.engine)
    sends(env, "recipe", 10)
    env.queue.resume_reviewed()
    r = ai(env.client, env.tokens)
    assert (r.status_code, r.json()["error"]["code"]) == (503, "budget_unconfigured")
    grant(env, "user_daily_default", RESERVE_NANOYUAN)
    r = ai(env.client, env.tokens)
    assert (r.status_code, r.json()["error"]["code"]) == (503, "budget_unconfigured")
    grant(env, "global", 100 * YUAN)
    recipe(env)  # first request holds the whole daily allowance
    r = ai(env.client, env.tokens)
    assert (r.status_code, r.json()["error"]["code"]) == (429, "budget_exhausted")
    # A reviewed per-user top-up raises today's limit only.
    grant(env, "user", RESERVE_NANOYUAN, user_id=env.user)
    recipe(env)


def test_kind_disabled_and_kill_switches(real):
    env = real  # noqa: F811
    write_policy(env.queue.cfg, env.tmp, env.now[0], kinds=["recognition"])
    r = ai(env.client, env.tokens)
    assert (r.status_code, r.json()["error"]["code"]) == (503, "real_ai_kind_disabled")
    rid, _ = recognition(env)
    # Removing the policy file stops dispatch before any network use.
    policy = env.tmp / "policy.json"
    policy.chmod(0o600)
    policy.unlink()
    with pytest.raises(Fault, match="real_ai_disabled"):
        run(env, completion("recognition"))
    write_policy(env.queue.cfg, env.tmp, env.now[0])
    stop_dispatch(env.engine)
    conn = FakeConnection()
    with pytest.raises(Fault, match="dispatch_disabled"):
        Worker(
            env.queue, RealVisionProvider(env.queue.cfg, connection_factory=conn)
        ).run_one()
    assert conn.sent == []
    assert reservation(env, rid)[0] == "held"
    r = ai(env.client, env.tokens)
    assert (r.status_code, r.json()["error"]["code"]) == (503, "dispatch_disabled")
    with pytest.raises(Fault, match="dispatch_review_required"):
        env.queue.resume_reviewed()


@pytest.mark.parametrize("lost", ["response_error", "timeout"])
def test_uncertain_send_is_never_resent(real, lost):
    env = real  # noqa: F811
    rid, body = recognition(env)
    error = ConnectionError() if lost == "response_error" else TimeoutError()
    ok, conn = run(env, completion("recognition"), response_error=error)
    assert ok and len(conn.sent) == 1
    assert status(env, rid).json()["state"] == "delivery_uncertain"
    assert reservation(env, rid) == ("unknown", RESERVE_NANOYUAN, None)
    replay = env.client.post(
        "/v1/ai/recognitions",
        json=body,
        headers=headers(env.tokens) | {"Idempotency-Key": body["operation_id"]},
    )
    assert replay.status_code == 202 and replay.json()["request_id"] == rid
    ok, again = run(env, completion("recognition"))
    assert not ok and again.sent == []
    # One unknown is below the default threshold: service continues.
    assert control(env) == (True, "administrator_reviewed")


@pytest.mark.parametrize(("http", "code"), [(401, "auth"), (402, "balance")])
def test_auth_or_balance_failure_stops_new_work(real, http, code):
    env = real  # noqa: F811
    rid = recipe(env)
    ok, conn = run(env, {"error": {"message": "x"}})
    conn2 = FakeConnection(FakeResponse(http, [b'{"error":{}}']))
    assert ok  # first run used a 200 with invalid body -> not success
    rid2 = recipe(env)
    Worker(
        env.queue, RealVisionProvider(env.queue.cfg, connection_factory=conn2)
    ).run_one()
    assert len(conn2.sent) == 1
    assert control(env) == (False, "provider_disabled")
    assert reservation(env, rid2)[0] == "unknown"
    assert status(env, rid2).json()["error_code"] == "provider_" + code
    r = ai(env.client, env.tokens)
    assert (r.status_code, r.json()["error"]["code"]) == (503, "dispatch_disabled")
    assert rid != rid2


def test_unknown_threshold_auto_stops(real):
    env = real  # noqa: F811
    env.queue.cfg.real_ai_unknown_stop_threshold = 2
    for _ in range(2):
        recipe(env)
        ok, conn = run(env, completion("recipe"), response_error=TimeoutError())
        assert ok and len(conn.sent) == 1
    assert control(env) == (False, "unknown_threshold")
    r = ai(env.client, env.tokens)
    assert (r.status_code, r.json()["error"]["code"]) == (503, "dispatch_disabled")


def test_historical_unknown_kept_and_new_period_grant_is_audited(real):
    env = real  # noqa: F811
    # Legacy one-shot accounts (as on HK) with an untouched reservation.
    configure_cny_vision(env.engine, env.user)
    with Session(env.engine) as db:
        legacy = {
            b.id: (b.limit_amount, b.reserved_amount, b.spent_amount)
            for b in db.scalars(
                select(BudgetAccount).where(
                    BudgetAccount.id.in_(["cny:global", "cny:user:" + env.user])
                )
            )
        }
    # Re-select continuous tariff after the legacy helper changed it.
    configure_cny_continuous(env.engine)
    env.queue.resume_reviewed()
    rid = recipe(env)
    run(env, completion("recipe"), response_error=ConnectionError())
    assert reservation(env, rid)[0] == "unknown"
    with Session(env.engine) as db:
        ledger_before = db.scalar(
            text("SELECT count(*) FROM cost_ledger WHERE request_id = :r"), {"r": rid}
        )
    # Next month: the old unknown stays held in its own period account.
    env.now[0] += 32 * 86400
    env.tokens = login(env.auth, env.email)
    r = ai(env.client, env.tokens)
    assert (r.status_code, r.json()["error"]["code"]) == (503, "real_ai_disabled")
    write_policy(env.queue.cfg, env.tmp, env.now[0])  # periodic policy review
    r = ai(env.client, env.tokens)
    assert (r.status_code, r.json()["error"]["code"]) == (503, "budget_unconfigured")
    op = str(uuid4())
    grant(env, "global", 20 * YUAN, op=op, reason="new_allocation_after_unknown")
    assert (
        grant(env, "global", 20 * YUAN, op=op, reason="new_allocation_after_unknown")
        == op
    )
    with pytest.raises(Fault, match="grant_conflict"):
        grant(env, "global", 30 * YUAN, op=op, reason="new_allocation_after_unknown")
    rid2 = recipe(env)
    assert run(env, completion("recipe"))[0]
    assert reservation(env, rid2)[0] == "settled"
    assert reservation(env, rid) == ("unknown", RESERVE_NANOYUAN, None)
    with Session(env.engine) as db:
        assert (
            db.scalar(
                text("SELECT count(*) FROM cost_ledger WHERE request_id = :r"),
                {"r": rid},
            )
            == ledger_before
        )
        for bid, values in legacy.items():
            b = db.get(BudgetAccount, bid)
            assert (b.limit_amount, b.reserved_amount, b.spent_amount) == values
        old_month = db.get(AIReservation, rid).global_budget_id
        assert db.get(BudgetAccount, old_month).reserved_amount == RESERVE_NANOYUAN
        assert len(db.scalars(select(AIBudgetGrant)).all()) == 3
    with pytest.raises((DatabaseError, IntegrityError)):
        with Session(env.engine) as db, db.begin():
            db.execute(text("UPDATE ai_budget_grants SET amount = 1"))
    with pytest.raises((DatabaseError, IntegrityError)):
        with Session(env.engine) as db, db.begin():
            db.execute(text("DELETE FROM ai_budget_grants"))
    summary = budget_status(env.engine, env.now[0])
    assert summary["unknown_reservations"] == 1
    assert summary["global"]["limit"] == 20 * YUAN
    assert len(summary["legacy_cny_accounts"]) == 2


def test_grant_validation(real):
    env = real  # noqa: F811
    for kwargs in (
        dict(scope="global", amount=1),
        dict(scope="user_daily_default", amount=RESERVE_NANOYUAN - 1),
        dict(scope="global", amount=YUAN * 3, period="2026-13"),
        dict(scope="user", amount=YUAN),  # missing user
        dict(scope="global", amount=YUAN * 3, reviewer="has space"),
        dict(scope="global", amount=YUAN * 3, reason="free_money"),
    ):
        with pytest.raises(ValueError):
            grant(env, **kwargs)


def test_policy_concurrent_cache_still_validates_epoch_time_and_file(
    tmp_path, monkeypatch
):
    from concurrent.futures import ThreadPoolExecutor
    from types import SimpleNamespace
    from unittest.mock import Mock
    from app import real_vision_gate

    marker = tmp_path / "marker"
    marker.write_text(str(uuid4()))
    cfg = SimpleNamespace(dispatch_marker_file=str(marker))
    now = 1800000000
    policy = write_policy(cfg, tmp_path, now, expires_at=now + 10)
    parse = Mock(wraps=real_vision_gate._policy_cache._parse)
    monkeypatch.setattr(real_vision_gate._policy_cache, "_parse", parse)

    with ThreadPoolExecutor(max_workers=8) as executor:
        results = list(
            executor.map(lambda _: real_ai_policy(cfg, now).kinds, range(100))
        )
    assert results == [("recognition", "recipe")] * 100
    assert parse.call_count == 1
    with pytest.raises(Fault, match="real_ai_disabled"):
        real_ai_policy(cfg, now + 10)
    assert parse.call_count == 1

    write_policy(cfg, tmp_path, now, kinds=["recipe"])
    assert real_ai_policy(cfg, now).kinds == ("recipe",)
    policy.write_text("{broken!")
    with pytest.raises(Fault, match="real_ai_disabled"):
        real_ai_policy(cfg, now)
    write_policy(cfg, tmp_path, now)
    real_ai_policy(cfg, now)
    marker.write_text(str(uuid4()))
    with pytest.raises(Fault, match="real_ai_disabled"):
        real_ai_policy(cfg, now)
    policy.unlink()
    with pytest.raises(Fault, match="real_ai_disabled"):
        real_ai_policy(cfg, now)


@pytest.mark.parametrize("change", ["deleted", "expired", "invalid", "permission"])
def test_warm_policy_revocation_blocks_final_provider_send(real, change):
    from pathlib import Path

    active = real
    if change == "expired":
        write_policy(
            active.queue.cfg, active.tmp, active.now[0], expires_at=active.now[0] + 1
        )
    recipe(active)
    conn = FakeConnection()
    provider = RealVisionProvider(active.queue.cfg, connection_factory=conn)

    def revoke(stage):
        if stage == "dispatch_marked":
            path = Path(active.queue.cfg.real_ai_policy_file)
            if change == "deleted":
                path.unlink()
            elif change == "invalid":
                path.write_text("{")
            elif change == "permission":
                path.chmod(0o640)
            else:
                active.now[0] += 1

    with pytest.raises(Fault, match="real_ai_disabled"):
        Worker(active.queue, provider).run_one(hook=revoke)
    assert not conn.sent


def test_user_cancel_settles_known_real_metering_and_keeps_provider_enabled(real):
    from app.db import AIResult
    from app.gateway_provider import ProviderFailure

    for label in ("paid", "uncertain"):
        rid = recipe(real)
        claim = real.queue.claim("isolated-worker")
        assert real.queue.dispatch(*claim, "isolated-worker")
        assert status(real, rid, "/cancel").json()["state"] == "cancelled"
        assert reservation(real, rid)[0] == "held"
        assert control(real)[0]
        if label == "paid":
            assert real.queue.finish(*claim, "isolated-worker", raw=completion())
            assert reservation(real, rid)[0] == "settled"
        else:
            assert real.queue.finish(
                *claim, "isolated-worker", failure=ProviderFailure("timeout")
            )
            assert reservation(real, rid)[0] == "unknown"
        with Session(real.engine) as db:
            assert db.get(AIResult, rid) is None
    assert control(real)[0]


def test_default_provider_and_explicit_real_connection_obey_live_network_approval(real):
    from http.client import HTTPSConnection
    from app.deepseek_transport import ProviderDisabled

    for kwargs in ({}, {"connection_factory": HTTPSConnection}):
        with pytest.raises(ProviderDisabled):
            RealVisionProvider(real.queue.cfg, **kwargs)


def test_production_deepseek_settings_and_live_approval_fail_closed(tmp_path):
    from pydantic import ValidationError
    from app.config import Settings
    from app.deepseek_transport import LIVE_NETWORK_APPROVED, ProviderDisabled

    assert LIVE_NETWORK_APPROVED is False
    marker = tmp_path / "epoch"
    marker.write_text(str(uuid4()))
    dkey = key_file(tmp_path)
    ckey = tmp_path / "content.key"
    ckey.write_bytes(b"k" * 32)
    ckey.chmod(0o600)
    hkey = tmp_path / "health.key"
    hkey.write_bytes(b"h" * 32)
    hkey.chmod(0o600)
    base = dict(
        environment="production",
        auth_mode="account",
        provider="deepseek",
        allow_real_ai=True,
        mock_auto_allowance=False,
        database_url="postgresql+psycopg://qingshi:local@db/qingshi",
        auth_pepper="synthetic-test-rate-pepper-at-least-32",
        content_key_file=str(ckey),
        dispatch_marker_file=str(marker),
        real_ai_policy_file=str(tmp_path / "policy.json"),
    )

    # API in production DeepSeek mode: least privilege forbids declaring DEEPSEEK_KEY_FILE.
    api_cfg = Settings(**base, service_role="api", health_content_key_file=str(hkey))
    assert api_cfg.provider == "deepseek" and api_cfg.deepseek_key_file is None
    with pytest.raises(ValidationError):
        Settings(
            **base,
            service_role="api",
            health_content_key_file=str(hkey),
            deepseek_key_file=str(dkey),
        )

    # Maintenance must stay Mock even when production DeepSeek is enabled.
    with pytest.raises(ValidationError):
        Settings(**base, service_role="maintenance", deepseek_key_file=str(dkey))

    # Worker requires DEEPSEEK_KEY_FILE and does not require health_content_key_file.
    with pytest.raises(ValidationError):
        Settings(**base, service_role="worker")
    worker_cfg = Settings(**base, service_role="worker", deepseek_key_file=str(dkey))
    assert worker_cfg.provider == "deepseek"

    # Production worker constructs cleanly in paused state, but fails closed before any
    # socket if policy.json is missing, expired, wrong epoch, or has loose permissions.
    from app.deepseek_provider import BUNDLE, MODEL

    valid_recipe_body = {
        "model": MODEL,
        "messages": [
            {"role": "system", "content": BUNDLE["recipe_system"]},
            {"role": "user", "content": "hi"},
        ],
        "max_tokens": 700,
        "stream": False,
        "thinking": {"type": "disabled"},
        "response_format": {"type": "json_object"},
    }
    now = [1800000000]
    provider = RealVisionProvider(worker_cfg, clock=lambda: now[0])
    with pytest.raises(ProviderDisabled):
        provider.preflight()
    with pytest.raises(ProviderDisabled):
        provider.execute("recipe", valid_recipe_body)

    pol = write_policy(worker_cfg, tmp_path, now[0])
    provider.preflight()  # valid policy passes preflight (no network call)
    pol.chmod(0o644)
    with pytest.raises(ProviderDisabled):
        provider.preflight()
    pol.chmod(0o600)
    now[0] += 31 * 86400
    with pytest.raises(ProviderDisabled):
        provider.execute("recipe", valid_recipe_body)


def test_worker_aborts_unsent_when_provider_disabled_mid_dispatch(real):
    from app.deepseek_provider import ProviderDisabled

    class DisabledOnExecute:
        def execute(self, kind, body):
            raise ProviderDisabled("live DeepSeek network policy is not active")

    rid = recipe(real)
    assert Worker(real.queue, DisabledOnExecute()).run_one() is True
    assert status(real, rid).json()["state"] == "cancelled"
    assert reservation(real, rid)[0] == "released"
    assert control(real)[0] is True


def test_pg_daily_budget_precheck_is_read_only_and_rechecks_grant(real, monkeypatch):
    import base64
    import threading
    from concurrent.futures import ThreadPoolExecutor
    from sqlalchemy import event

    from app.budget_policy import user_id_for
    from app.schemas import Recognition
    from test_api import payload

    env = real  # noqa: F811
    if env.engine.dialect.name != "postgresql":
        pytest.skip("requires actual PostgreSQL control and budget locks")
    q = env.queue
    original = q._admit
    precheck_done = threading.Event()
    run_authoritative = threading.Event()
    local = threading.local()
    precheck_writes, calls = [], []

    @event.listens_for(env.engine, "before_cursor_execute")
    def capture(_conn, _cursor, statement, _parameters, _context, _many):
        if getattr(local, "precheck", False) and statement.lstrip().upper().startswith(
            ("INSERT", "UPDATE", "DELETE")
        ):
            precheck_writes.append(" ".join(statement.split()))

    def admit(db, kind, user_id, recent, *, locked):
        calls.append(locked)
        if locked:
            return original(db, kind, user_id, recent, locked=True)
        local.precheck = True
        try:
            out = original(db, kind, user_id, recent, locked=False)
        finally:
            local.precheck = False
        precheck_done.set()
        assert run_authoritative.wait(10)
        return out

    monkeypatch.setattr(q, "_admit", admit)
    document = payload()
    body = Recognition.model_validate(document)
    _, day = periods(env.now[0])
    budget_id = user_id_for(env.user, day)
    with Session(env.engine) as db:
        assert db.get(BudgetAccount, budget_id) is None
    try:
        with ThreadPoolExecutor(max_workers=1) as pool:
            pending = pool.submit(
                q.enqueue,
                body,
                "recognition",
                env.user,
                document["operation_id"],
                base64.b64decode(document["image"]["base64"]),
            )
            try:
                assert precheck_done.wait(5)
                grant(env, "user_daily_default", 9 * YUAN)
            finally:
                run_authoritative.set()
            assert pending.result(timeout=10)["state"] == "queued"
    finally:
        event.remove(env.engine, "before_cursor_execute", capture)
    assert calls == [False, True]
    assert precheck_writes == []
    with Session(env.engine) as db:
        account = db.get(BudgetAccount, budget_id)
        assert account.limit_amount == 9 * YUAN
        assert account.reserved_amount == RESERVE_NANOYUAN


@pytest.mark.parametrize("counter", ["budget", "send"])
def test_pg_user_grant_owner_lock_is_compatible_with_settlement(real, counter):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event
    from sqlalchemy import event

    if real.engine.dialect.name != "postgresql":
        pytest.skip("requires actual PostgreSQL owner and accounting locks")
    rid = recipe(real)
    claim = real.queue.claim("isolated-worker")
    assert real.queue.dispatch(*claim, "isolated-worker")
    user_locked, grant_can_continue = Event(), Event()

    def pause_after_user_lock(_conn, _cursor, statement, _parameters, _context, _many):
        if "pg_advisory_xact_lock" in statement:
            user_locked.set()
            assert grant_can_continue.wait(8)

    def perform_grant():
        if counter == "budget":
            return grant(real, "user", 1 * YUAN, user_id=real.user)
        return sends(real, "recipe", 1, user_id=real.user)

    event.listen(real.engine, "before_cursor_execute", pause_after_user_lock)
    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            granting = pool.submit(perform_grant)
            try:
                assert user_locked.wait(4)
                settled = pool.submit(
                    real.queue.finish, *claim, "isolated-worker", raw=completion()
                )
                assert settled.result(timeout=4)
            finally:
                grant_can_continue.set()
            assert granting.result(timeout=5)
    finally:
        event.remove(real.engine, "before_cursor_execute", pause_after_user_lock)
    assert reservation(real, rid)[0] == "settled"
