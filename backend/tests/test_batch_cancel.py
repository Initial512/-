"""P2-5: bulk cancellation (account deletion, restored-snapshot quarantine).

Offline only: FakeProvider, synthetic budgets, isolated database. The SQL
count guard and the in-flight concurrency cases need real PostgreSQL row
locks and skip on SQLite.
"""

import json
import os
import re
import time
from collections import Counter
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import event, func, select
from sqlalchemy.orm import Session

from app.db import (
    AIAttempt,
    AIPayload,
    AIRequest,
    AIReservation,
    AIResult,
    BudgetAccount,
    CostLedger,
)
from test_auth import PASSWORD, ai, authenv, headers, login, register_ai  # noqa: F401
from test_queue import env, pg_only  # noqa: F401


SQL_CALL_CAP = 25  # bulk cancel driver calls, independent of the task count


@contextmanager
def sql_counter(engine):
    """Count cursor executions (driver calls) and statement parameter sets."""
    seen = {"calls": 0, "statements": 0, "templates": Counter()}

    def before(conn, cursor, statement, parameters, context, executemany):
        seen["calls"] += 1
        seen["statements"] += len(parameters) if executemany else 1
        seen["templates"][" ".join(statement.split())[:90]] += 1

    event.listen(engine, "before_cursor_execute", before)
    started = time.perf_counter()
    try:
        yield seen
    finally:
        seen["ms"] = round((time.perf_counter() - started) * 1000, 1)
        event.remove(engine, "before_cursor_execute", before)


def roomy(env):  # noqa: F811
    """Let one test hold many pending tasks: lift the per-minute creation cap,
    the global dispatch cap (test-only) and both synthetic budget limits."""
    env.queue.cfg.ai_creates_per_minute = 10**6
    env.queue.cfg.global_concurrency = 10**6
    with Session(env.engine) as db, db.begin():
        for budget in db.scalars(select(BudgetAccount)):
            budget.limit_amount = 10**15


def submit(env, tokens):  # noqa: F811
    r = ai(env.client, tokens)
    assert r.status_code == 202, r.text
    return r.json()["request_id"]


def populate(env, users, queued_per_user):  # noqa: F811
    """Each user: one task past the send boundary (dispatching, uncertain) and
    ``queued_per_user`` queued tasks. Returns (tokens, rids, claims) in order."""
    roomy(env)
    tokens = [env.tokens] + [
        login(env.auth, register_ai(env.auth)) for _ in range(users - 1)
    ]
    roomy(env)
    rids, claims = [], []
    for i, tok in enumerate(tokens):
        rids.append(submit(env, tok))
        claim = env.queue.claim("w" + str(i))
        assert claim and claim[0] == rids[-1]
        assert env.queue.dispatch(*claim, "w" + str(i))
        claims.append((claim, "w" + str(i)))
    for tok in tokens:
        rids.extend(submit(env, tok) for _ in range(queued_per_user))
    return tokens, rids, claims


def accounting(env, rids):  # noqa: F811
    """Order-normalized money/state snapshot (request ids -> creation index)."""
    index = {rid: i for i, rid in enumerate(rids)}
    with Session(env.engine) as db:
        requests = {
            index[r.id]: (r.state, r.delivery, r.error_code, r.fence, r.lease_owner)
            for r in db.scalars(select(AIRequest).where(AIRequest.id.in_(rids)))
        }
        reservations = {
            index[r.request_id]: (r.state, str(r.amount), str(r.actual))
            for r in db.scalars(
                select(AIReservation).where(AIReservation.request_id.in_(rids))
            )
        }
        ledger = Counter(
            (index[e.request_id], e.budget_id.split(":")[0], e.event, str(e.amount))
            for e in db.scalars(
                select(CostLedger).where(CostLedger.request_id.in_(rids))
            )
        )
        attempts = {
            index[a.request_id]: (a.state, a.error_code, a.finished_at is not None)
            for a in db.scalars(select(AIAttempt).where(AIAttempt.request_id.in_(rids)))
        }
        budgets = sorted(
            (b.scope, str(b.reserved_amount), str(b.spent_amount))
            for b in db.scalars(select(BudgetAccount))
        )
        payloads = db.scalar(
            select(func.count())
            .select_from(AIPayload)
            .where(AIPayload.request_id.in_(rids))
        )
        results = db.scalar(
            select(func.count())
            .select_from(AIResult)
            .where(AIResult.request_id.in_(rids))
        )
    return {
        "requests": sorted(requests.items()),
        "reservations": sorted(reservations.items()),
        "ledger": sorted([list(k), v] for k, v in ledger.items()),
        "attempts": sorted(attempts.items()),
        "budgets": budgets,
        "payloads": payloads,
        "results": results,
    }


def evidence(name, payload):
    out = os.getenv("QINGSHI_P25_EVIDENCE")
    line = json.dumps({"case": name} | payload, ensure_ascii=False, default=str)
    print("P25 " + line)
    if out:
        with open(out, "a", encoding="utf-8") as fh:
            fh.write(line + "\n")


def measure_delete(env, queued):  # noqa: F811
    _, rids, _ = populate(env, 1, queued)
    q = env.queue
    original = q.delete_user_content
    counted = {}

    def counting(db, user_id):
        with sql_counter(env.engine) as seen:
            original(db, user_id)
        counted.update(seen)

    q.delete_user_content = counting
    try:
        with sql_counter(env.engine) as whole:
            r = env.client.request(
                "DELETE",
                "/v1/me",
                json={"password": PASSWORD},
                headers=headers(env.tokens),
            )
    finally:
        del q.delete_user_content
    assert r.status_code == 202, r.text
    return rids, counted, whole


def measure_quarantine(env, users, queued_per_user):  # noqa: F811
    _, rids, _ = populate(env, users, queued_per_user)
    Path(env.queue.cfg.dispatch_marker_file).write_text(str(uuid4()))
    with sql_counter(env.engine) as seen:
        assert env.queue.quarantine_restored() == len(rids)
    return rids, seen


@pytest.mark.parametrize("queued", [0, 9, 49, 199])
def test_pg_measure_delete_user_content(env, queued):  # noqa: F811
    pg_only(env)
    rids, seen, whole = measure_delete(env, queued)
    evidence(
        "delete_user_content",
        {
            "tasks": len(rids),
            "calls": seen["calls"],
            "statements": seen["statements"],
            "ms": seen["ms"],
            "request_calls": whole["calls"],
            "top": seen["templates"].most_common(8),
            "accounting": accounting(env, rids),
        },
    )
    # Driver calls stay flat as tasks grow (6dc806c: 9 / 126 / 646 / 2596).
    assert seen["calls"] <= SQL_CALL_CAP, seen["templates"].most_common(5)


@pytest.mark.parametrize("users,queued", [(4, 0), (4, 2), (4, 12), (4, 49)])
def test_pg_measure_quarantine_restored(env, users, queued):  # noqa: F811
    pg_only(env)
    rids, seen = measure_quarantine(env, users, queued)
    evidence(
        "quarantine_restored",
        {
            "tasks": len(rids),
            "calls": seen["calls"],
            "statements": seen["statements"],
            "ms": seen["ms"],
            "top": seen["templates"].most_common(8),
            "accounting": accounting(env, rids),
        },
    )
    # 6dc806c: 37 / 93 / 373 / 1409 driver calls for 4 / 12 / 52 / 200 tasks.
    assert seen["calls"] <= SQL_CALL_CAP, seen["templates"].most_common(5)


# ---- semantics: in-flight work, repeats, rollback ------------------------


def ledger_events(env, rids):  # noqa: F811
    """request id -> sorted (budget scope, event) pairs, duplicates kept."""
    with Session(env.engine) as db:
        out = {rid: [] for rid in rids}
        for e in db.scalars(select(CostLedger).where(CostLedger.request_id.in_(rids))):
            out[e.request_id].append((e.budget_id.split(":")[0], e.event))
    return {rid: sorted(v) for rid, v in out.items()}


def once(*events):
    """Exactly one entry per budget (global + user) for each event."""
    return sorted((scope, ev) for ev in events for scope in ("global", "user"))


def money(env):  # noqa: F811
    with Session(env.engine) as db:
        held = db.scalar(
            select(func.coalesce(func.sum(AIReservation.amount), 0)).where(
                AIReservation.state.in_(("held", "unknown"))
            )
        )
        spent = db.scalar(
            select(func.coalesce(func.sum(AIReservation.actual), 0)).where(
                AIReservation.state == "settled"
            )
        )
        budgets = {
            b.id: (b.reserved_amount, b.spent_amount)
            for b in db.scalars(select(BudgetAccount))
        }
    return held, spent, budgets


def assert_budgets_match_reservations(env):  # noqa: F811
    held, spent, budgets = money(env)
    for scope in ("global", "user:"):
        rows = [v for k, v in budgets.items() if k.startswith(scope)]
        assert sum(r for r, _ in rows) == held, budgets
        assert sum(s for _, s in rows) == spent, budgets


def control_state(env):  # noqa: F811
    from app.db import AIControl

    with Session(env.engine) as db:
        c = db.get(AIControl, "global")
        return (
            c.dispatch_enabled,
            c.dispatch_reviewed,
            c.reason,
            c.dispatch_epoch,
            c.dispatch_db_identity,
        )


def lock_user_and_delete_content(env, user_id):  # noqa: F811
    """The Auth deletion path's locks, without its account changes."""
    from app.db import User

    with Session(env.engine) as db, db.begin():
        db.scalar(
            select(User).where(User.id == user_id).with_for_update(key_share=True)
        )
        env.queue.delete_user_content(db, user_id)


@pytest.fixture(params=[1000, 2], ids=["one-chunk", "chunked"])
def chunk(request, monkeypatch):
    from app import queue

    monkeypatch.setattr(queue, "_BULK_CHUNK", request.param, raising=False)
    return request.param


@pytest.mark.parametrize("stage", ["dispatch_marked", "provider_returned"])
def test_account_deletion_with_in_flight_task(env, chunk, stage):  # noqa: F811
    from app.gateway_provider import FakeProvider
    from app.worker import Worker

    roomy(env)
    rids = [submit(env, env.tokens) for _ in range(5)]
    seen = {}

    def delete_mid_flight(at):
        if at != stage:
            return
        with Session(env.engine) as db:
            seen["inflight"] = db.scalar(
                select(AIRequest.id).where(AIRequest.state == "dispatching")
            )
        r = env.client.request(
            "DELETE", "/v1/me", json={"password": PASSWORD}, headers=headers(env.tokens)
        )
        assert r.status_code == 202, r.text
        with Session(env.engine) as db:
            row = db.get(AIRequest, seen["inflight"])
            assert (row.state, row.error_code) == ("dispatching", "user_cancel_pending")
            assert db.get(AIReservation, row.id).state == "held"
        seen["after_delete"] = accounting(env, rids)
        # A repeated cleanup (same locks) changes nothing, money included.
        lock_user_and_delete_content(env, env.user)
        assert accounting(env, rids) == seen["after_delete"]

    fake = FakeProvider()
    Worker(env.queue, fake).run_one(hook=delete_mid_flight)
    inflight = seen["inflight"]
    queued = [rid for rid in rids if rid != inflight]
    events = ledger_events(env, rids)
    with Session(env.engine) as db:
        for rid in queued:
            row = db.get(AIRequest, rid)
            assert (row.state, row.delivery) == ("cancelled", "not_sent")
            assert db.get(AIReservation, rid).state == "released"
            assert events[rid] == once("release", "reserve")
        row = db.get(AIRequest, inflight)
        if stage == "dispatch_marked":
            # The send gate saw the pending cancel: no provider call, refund.
            assert fake.calls == 0
            assert (row.state, row.error_code) == ("cancelled", "aborted_before_send")
            assert db.get(AIReservation, inflight).state == "released"
            assert events[inflight] == once("release", "reserve")
        else:
            # Already sent before deletion: settled once, result never kept.
            assert fake.calls == 1
            assert (row.state, row.error_code) == ("cancelled", "user_cancelled")
            assert db.get(AIReservation, inflight).state == "settled"
            assert events[inflight] in (
                once("reserve", "settle"),
                once("release", "reserve", "settle"),
            )
        assert db.get(AIResult, inflight) is None
        assert db.scalar(select(func.count()).select_from(AIPayload)) == 0
    assert_budgets_match_reservations(env)


def test_quarantine_with_in_flight_tasks_and_repeat(env, chunk):  # noqa: F811
    from app.auth import Fault
    from app.gateway_provider import FakeProvider
    from app.worker import Worker

    tokens, rids, claims = populate(env, 3, 2)
    rids.append(submit(env, login(env.auth, register_ai(env.auth))))
    roomy(env)
    fake = FakeProvider()

    def quarantine_mid_flight(at):
        if at == "dispatch_marked":
            Path(env.queue.cfg.dispatch_marker_file).write_text(str(uuid4()))
            assert env.queue.quarantine_restored() == len(rids)

    with pytest.raises(Fault, match="dispatch_isolated"):
        Worker(env.queue, fake).run_one(hook=quarantine_mid_flight)
    assert fake.calls == 0
    first = accounting(env, rids)
    control = control_state(env)
    assert control[:3] == (False, False, "restored_quarantine")
    # Old workers that crossed the send boundary can no longer act.
    for (rid, fence), worker in claims:
        for gate in (
            env.queue.check_dispatch,
            env.queue.heartbeat,
            env.queue.abort_unsent,
        ):
            with pytest.raises(Fault, match="dispatch_isolated"):
                gate(rid, fence, worker)
    events = ledger_events(env, rids)
    with Session(env.engine) as db:
        for rid in rids:
            row = db.get(AIRequest, rid)
            assert (row.state, row.delivery, row.error_code) == (
                "delivery_uncertain",
                "uncertain",
                "restored_uncertain",
            )
            assert row.lease_owner is None
            assert db.get(AIReservation, rid).state == "unknown"
            assert events[rid] == once("reserve", "unknown")
        attempts = list(db.scalars(select(AIAttempt)))
        assert len(attempts) == len(claims) + 1
        assert all(
            (a.state, a.error_code) == ("delivery_uncertain", "restored_uncertain")
            and a.finished_at is not None
            for a in attempts
        )
        assert db.scalar(select(func.count()).select_from(AIPayload)) == 0
    assert_budgets_match_reservations(env)
    # Repeat: nothing pending, nothing changes; still zero provider calls.
    assert env.queue.quarantine_restored() == 0
    assert accounting(env, rids) == first and control_state(env) == control
    env.queue.resume_reviewed()
    assert not Worker(env.queue, fake).run_one()
    for (rid, fence), worker in claims:
        assert not env.queue.check_dispatch(rid, fence, worker)
        assert not env.queue.heartbeat(rid, fence, worker)
        assert not env.queue.abort_unsent(rid, fence, worker)
        assert not env.queue.finish(
            rid, fence, worker, raw=FakeProvider().execute("recipe", {})
        )
    assert fake.calls == 0 and accounting(env, rids) == first


def use_real_price(env, version="real-test-v1", only=None):  # noqa: F811
    """Point reservations (all, or ``only``) at a non-synthetic price row."""
    from decimal import Decimal

    from app.db import ProviderPrice

    with Session(env.engine) as db, db.begin():
        if db.get(ProviderPrice, version) is None:
            db.add(
                ProviderPrice(
                    version=version,
                    provider="deepseek",
                    model="deepseek-flash",
                    currency="XTS",
                    synthetic=False,
                    input_hit=Decimal(1),
                    input_miss=Decimal(1),
                    output=Decimal(1),
                    input_cap=None,
                )
            )
            db.flush()
        query = select(AIReservation)
        if only is not None:
            query = query.where(AIReservation.request_id.in_(only))
        for r in db.scalars(query):
            r.price_version = version


@contextmanager
def batch_order(env, key):  # noqa: F811
    """Fix the order the bulk cancel walks its locked rows (SQL gives none)."""
    original = env.queue.cancel_rows

    def ordered(db, rows, *a, **kw):
        return original(db, sorted(rows, key=key), *a, **kw)

    env.queue.cancel_rows = ordered
    try:
        yield
    finally:
        del env.queue.cancel_rows


@contextmanager
def clock_ticks_per_row(env, seconds):  # noqa: F811
    """Advance the controllable clock after every cancelled row."""
    original = env.queue.cancel_row

    def ticking(db, row, *a, **kw):
        result = original(db, row, *a, **kw)
        env.now[0] += seconds
        return result

    env.queue.cancel_row = ticking
    try:
        yield
    finally:
        del env.queue.cancel_row


def quarantine(env, expected):  # noqa: F811
    Path(env.queue.cfg.dispatch_marker_file).write_text(str(uuid4()))
    assert env.queue.quarantine_restored() == expected


def in_flight_first(row):
    return row.lease_owner is None, row.id


WINDOW_QUERY = "FROM ai_reservations JOIN"  # within the 90-char template


def test_quarantine_unknown_threshold_checked_once_after_batch(env):  # noqa: F811
    """Real-priced uncertain rows: one window read, same stop as per row."""
    tokens, rids, claims = populate(env, 3, 1)
    use_real_price(env)
    # Three uncertain rows have attempts in the window: threshold 3 trips.
    env.queue.cfg.real_ai_unknown_stop_threshold = 3
    with sql_counter(env.engine) as seen:
        quarantine(env, len(rids))
    assert sum(n for t, n in seen["templates"].items() if WINDOW_QUERY in t) == 1
    assert control_state(env)[:3] == (False, False, "unknown_threshold")
    with Session(env.engine) as db:
        assert {r.state for r in db.scalars(select(AIReservation))} == {"unknown"}


def test_pg_measure_quarantine_real_price_ticking_clock(env):  # noqa: F811
    """Replay path at size: real prices, a new second for every row."""
    pg_only(env)
    tokens, rids, claims = populate(env, 4, 49)
    use_real_price(env)
    env.queue.cfg.real_ai_unknown_stop_threshold = 3
    with clock_ticks_per_row(env, 1), sql_counter(env.engine) as seen:
        quarantine(env, len(rids))
    evidence(
        "quarantine_restored_real_ticking",
        {
            "tasks": len(rids),
            "calls": seen["calls"],
            "statements": seen["statements"],
            "ms": seen["ms"],
            "window_reads": sum(
                n for t, n in seen["templates"].items() if WINDOW_QUERY in t
            ),
            "control": control_state(env)[:3],
        },
    )
    assert control_state(env)[:3] == (False, False, "unknown_threshold")
    assert seen["calls"] <= SQL_CALL_CAP, seen["templates"].most_common(5)


def test_quarantine_below_unknown_threshold_keeps_quarantine_reason(env):  # noqa: F811
    populate(env, 2, 1)
    use_real_price(env)
    env.queue.cfg.real_ai_unknown_stop_threshold = 3
    quarantine(env, 4)
    assert control_state(env)[:3] == (False, False, "restored_quarantine")


@pytest.mark.parametrize(
    "missing_first", [True, False], ids=["missing-first", "missing-last"]
)
@pytest.mark.parametrize("fail_commit", [False, True], ids=["commit", "rollback"])
def test_quarantine_missing_price_outranks_unknown_threshold(
    env,  # noqa: F811
    monkeypatch,
    caplog,
    missing_first,
    fail_commit,
):
    """One batch both misses a price and crosses the unknown-cost threshold:
    billing_integrity_error stays, whichever row the batch reaches first."""
    tokens, rids, claims = populate(env, 3, 1)
    use_real_price(env)
    in_flight = {claim[0] for claim, _ in claims}
    missing = next(rid for rid in rids if rid not in in_flight)  # queued, no attempt
    use_real_price(env, "real-missing-v1", only=[missing])
    original = env.queue._load_price
    monkeypatch.setattr(
        env.queue,
        "_load_price",
        lambda db, version: (
            None if version == "real-missing-v1" else original(db, version)
        ),
    )
    env.queue.cfg.real_ai_unknown_stop_threshold = 3  # the three in-flight rows
    with Session(env.engine) as db:
        amounts = {r.request_id: r.amount for r in db.scalars(select(AIReservation))}

    def anomalies():
        return [
            json.loads(record.getMessage())
            for record in caplog.records
            if record.name == "qingshi.queue"
            and '"billing_integrity_anomaly"' in record.getMessage()
        ]

    with batch_order(env, lambda row: (row.id != missing) == missing_first):
        if fail_commit:
            before = snapshot(env, rids)

            def reject_commit(conn):
                raise RuntimeError("injected quarantine commit failure")

            event.listen(env.engine, "commit", reject_commit)
            try:
                with pytest.raises(RuntimeError, match="injected quarantine commit"):
                    quarantine(env, len(rids))
            finally:
                event.remove(env.engine, "commit", reject_commit)
            assert snapshot(env, rids) == before
            assert anomalies() == []

        quarantine(env, len(rids))
    assert anomalies() == [
        {
            "event": "billing_integrity_anomaly",
            "request_id": missing,
            "kind": "recipe",
            "missing": "price",
            "price_version": "real-missing-v1",
            "reserve_ledger_count": 2,
            "provider_failed": False,
            "has_raw_response": False,
        }
    ]
    assert control_state(env)[:3] == (False, False, "billing_integrity_error")
    events = ledger_events(env, rids)
    with Session(env.engine) as db:
        # The unpriced reservation is held as unknown, at its full amount.
        held = db.get(AIReservation, missing)
        assert (held.state, held.amount) == ("unknown", amounts[missing])
        assert events[missing] == once("reserve")
        assert not db.scalar(
            select(func.count())
            .select_from(CostLedger)
            .where(CostLedger.price_version == "real-missing-v1")
        )
        for rid in rids:
            assert db.get(AIReservation, rid).amount == amounts[rid]
            if rid != missing:
                assert events[rid] == once("reserve", "unknown")
                assert {
                    e.price_version
                    for e in db.scalars(
                        select(CostLedger).where(
                            CostLedger.request_id == rid,
                            CostLedger.event == "unknown",
                        )
                    )
                } == {"real-test-v1"}
        assert db.scalar(select(func.count()).select_from(AIPayload)) == 0
    assert_budgets_match_reservations(env)


def test_quarantine_threshold_reached_mid_batch_survives_window_slide(env):  # noqa: F811
    """The per-row check would trip at the third in-flight row; by the end of
    the batch those attempts have left the window. The stop must still hold."""
    tokens, rids, claims = populate(env, 3, 2)  # attempts start at t0
    use_real_price(env)
    cfg = env.queue.cfg
    cfg.real_ai_unknown_stop_threshold = 3
    cfg.real_ai_unknown_window_seconds = 60
    t0 = env.now[0]
    env.now[0] = t0 + 50  # checks at t0+50, +55, +60 (all in window), then +65..
    with batch_order(env, in_flight_first), clock_ticks_per_row(env, 5):
        quarantine(env, len(rids))
    assert env.now[0] - cfg.real_ai_unknown_window_seconds > t0  # slid out
    assert control_state(env)[:3] == (False, False, "unknown_threshold")
    events = ledger_events(env, rids)
    assert all(events[rid] == once("reserve", "unknown") for rid in rids)
    assert_budgets_match_reservations(env)


def test_quarantine_threshold_never_reached_while_window_slides(env):  # noqa: F811
    """An earlier unknown leaves the window before the batch's second row:
    every per-row count is 2 of 3, so the quarantine reason stays."""
    tokens, rids, claims = populate(env, 3, 1)
    use_real_price(env)
    cfg = env.queue.cfg
    cfg.real_ai_unknown_stop_threshold = 3
    cfg.real_ai_unknown_window_seconds = 60
    start = env.now[0] + 10  # the batch's in-flight attempts started 10s ago
    (earlier, _), _ = claims[0]
    with Session(env.engine) as db, db.begin():
        # A finished uncertain task from before the restore, 58s old.
        row = db.get(AIRequest, earlier)
        row.state, row.delivery = "delivery_uncertain", "uncertain"
        row.error_code, row.lease_owner, row.lease_until = (
            "lease_expired_uncertain",
            None,
            None,
        )
        attempt = db.scalar(select(AIAttempt).where(AIAttempt.request_id == earlier))
        attempt.started_at, attempt.finished_at = start - 58, start - 50
        db.get(AIReservation, earlier).state = "unknown"
    env.now[0] = start
    # Checks: start -> earlier + 1st = 2; start+5 -> earlier is out, 2 in-flight = 2.
    with batch_order(env, in_flight_first), clock_ticks_per_row(env, 5):
        quarantine(env, len(rids) - 1)
    assert control_state(env)[:3] == (False, False, "restored_quarantine")


def fail_mid_loop(env):  # noqa: F811
    original = env.queue.cancel_row
    seen = []

    def failing(db, row, *a, **kw):
        seen.append(row.id)
        if len(seen) == 3:
            db.flush()  # earlier rows' changes really reach the database
            raise RuntimeError("injected mid-batch failure")
        return original(db, row, *a, **kw)

    env.queue.cancel_row = failing
    return lambda: delattr(env.queue, "cancel_row")


BATCHED_PAYLOAD_DELETE = re.compile(
    r"DELETE FROM ai_payloads WHERE ai_payloads\.request_id (IN \((?!SELECT)|= )"
)


def fail_final_delete(env):  # noqa: F811
    """Fail the batched payload delete, after every row's update was flushed
    (on 6dc806c the first per-row payload delete)."""

    def failing(conn, cursor, statement, parameters, context, executemany):
        if BATCHED_PAYLOAD_DELETE.match(statement):
            raise RuntimeError("injected failure after the batched flush")

    event.listen(env.engine, "before_cursor_execute", failing)
    return lambda: event.remove(env.engine, "before_cursor_execute", failing)


def snapshot(env, rids):  # noqa: F811
    from app.db import User

    with Session(env.engine) as db:
        users = sorted((u.id, u.status) for u in db.scalars(select(User)))
    return accounting(env, rids), control_state(env), money(env), users


@pytest.mark.parametrize("failure", [fail_mid_loop, fail_final_delete])
@pytest.mark.parametrize("path", ["delete", "quarantine"])
def test_bulk_cancel_failure_rolls_back_everything(env, path, failure):  # noqa: F811
    from fastapi.testclient import TestClient

    from app.gateway_provider import FakeProvider
    from app.worker import Worker

    _, rids, claims = populate(env, 1 if path == "delete" else 2, 4)
    if path == "quarantine":
        Path(env.queue.cfg.dispatch_marker_file).write_text(str(uuid4()))
    before = snapshot(env, rids)
    cleanup = failure(env)
    try:
        if path == "delete":
            with TestClient(env.app, raise_server_exceptions=False) as c:
                r = c.request(
                    "DELETE",
                    "/v1/me",
                    json={"password": PASSWORD},
                    headers=headers(env.tokens),
                )
            assert r.status_code == 500
        else:
            with pytest.raises(RuntimeError, match="injected"):
                env.queue.quarantine_restored()
    finally:
        cleanup()
    assert snapshot(env, rids) == before
    # The intact queue still works afterwards and in-flight work is untouched.
    if path == "delete":
        (rid, fence), worker = claims[0]
        assert env.queue.check_dispatch(rid, fence, worker)
    else:
        assert env.queue.quarantine_restored() == len(rids)
        fake = FakeProvider()
        env.queue.resume_reviewed()
        assert not Worker(env.queue, fake).run_one() and fake.calls == 0


def test_pg_bulk_delete_races_finish_enqueue_and_claim(env):  # noqa: F811
    """Deletion holds control and the batch budget locks while the owner's
    in-flight finish, another user's finish, enqueue and a claim wait. Every
    path completes (no deadlock) and money moves exactly once."""
    import threading
    import time

    from fastapi.testclient import TestClient

    from app.gateway_provider import FakeProvider

    pg_only(env)
    tokens, rids, claims = populate(env, 2, 6)
    q = env.queue
    original = q.cancel_rows
    locked = threading.Event()

    def slow(db, rows, *a, **kw):
        original(db, rows, *a, **kw)
        db.flush()
        locked.set()
        time.sleep(0.6)

    q.cancel_rows = slow
    out = {}

    def run(name, fn):
        try:
            out[name] = fn()
        except Exception as exc:  # pragma: no cover - failure detail
            out[name] = type(exc).__name__ + ":" + str(exc)[:160]

    def delete():
        with TestClient(env.app) as c:
            return c.request(
                "DELETE",
                "/v1/me",
                json={"password": PASSWORD},
                headers=headers(tokens[0]),
            ).status_code

    def finish(i):
        (rid, fence), worker = claims[i]
        return q.finish(rid, fence, worker, raw=FakeProvider().execute("recipe", {}))

    def enqueue():
        with TestClient(env.app) as c:
            return ai(c, tokens[1]).status_code

    threads = [threading.Thread(target=run, args=("delete", delete))]
    threads[0].start()
    try:
        assert locked.wait(10)
        for name, fn in (
            ("finish_owner", lambda: finish(0)),
            ("finish_other", lambda: finish(1)),
            ("enqueue_other", enqueue),
            ("claim", lambda: q.claim("w-new")),
        ):
            t = threading.Thread(target=run, args=(name, fn))
            t.start()
            threads.append(t)
        for t in threads:
            t.join(30)
    finally:
        del q.cancel_rows
    assert all(not t.is_alive() for t in threads), out
    assert out["delete"] == 202 and out["enqueue_other"] == 202, out
    assert out["finish_owner"] is True and out["finish_other"] is True, out
    events = ledger_events(env, rids)
    with Session(env.engine) as db:
        owner_inflight = claims[0][0][0]
        row = db.get(AIRequest, owner_inflight)
        assert (row.state, row.error_code) == ("cancelled", "user_cancelled")
        assert db.get(AIResult, owner_inflight) is None
        assert db.get(AIReservation, owner_inflight).state == "settled"
        owner_queued = [
            r.id
            for r in db.scalars(
                select(AIRequest).where(
                    AIRequest.user_id == env.user, AIRequest.id != owner_inflight
                )
            )
        ]
        assert len(owner_queued) == 6
        for rid in owner_queued:
            assert db.get(AIRequest, rid).state == "cancelled"
            assert events[rid] == once("release", "reserve")
        other = claims[1][0][0]
        assert db.get(AIRequest, other).state == "succeeded"
        assert db.get(AIResult, other) is not None
    assert out["claim"] is None or len(out["claim"]) == 2, out
    for rid, evs in events.items():
        assert len(evs) == len(set(evs)), (rid, evs)  # no event twice per budget
    assert_budgets_match_reservations(env)
