"""Compare the creation-time send check with its previous Python aggregation."""

import pytest
from sqlalchemy import event, func, select
from sqlalchemy.orm import Session

from app import send_limits
from app.db import (
    AIRequest,
    AIReservation,
    AISendConsumption,
    AISendLimit,
    BudgetAccount,
    ProviderPrice,
    User,
)
from test_auth import authenv  # noqa: F401


KIND = "recipe"


def _old_available(db, kind, user_id):
    counters = dict(
        db.execute(
            select(AISendLimit.user_id, AISendLimit.granted - AISendLimit.used).where(
                AISendLimit.kind == kind
            )
        ).all()
    )
    pending = dict(
        db.execute(
            select(AIRequest.user_id, func.count())
            .where(
                AIRequest.kind == kind,
                AIRequest.user_id.is_not(None),
                AIRequest.state.in_(("accepted", "queued")),
                ~select(AISendConsumption.request_id)
                .where(AISendConsumption.request_id == AIRequest.id)
                .exists(),
                select(AIReservation.request_id)
                .join(
                    ProviderPrice, ProviderPrice.version == AIReservation.price_version
                )
                .where(
                    ProviderPrice.synthetic.is_(False),
                    AIReservation.request_id == AIRequest.id,
                )
                .exists(),
            )
            .group_by(AIRequest.user_id)
        ).all()
    )
    own = max(0, counters.get(user_id, 0) - pending.get(user_id, 0))
    shared_pending = sum(
        max(0, count - counters.get(owner, 0)) for owner, count in pending.items()
    )
    return own + max(0, counters.get(None, 0) - shared_pending)


def _seed_users(db, owners):
    db.execute(
        User.__table__.insert(),
        [
            dict(id=owner, password_hash="unused", status="active", created_at=0)
            for owner in owners
        ],
    )


def _seed_pricing(db):
    db.execute(
        ProviderPrice.__table__.insert(),
        [
            dict(
                version=version,
                provider="mock" if synthetic else "deepseek",
                model="test",
                currency="XTS" if synthetic else "CNY",
                synthetic=synthetic,
                input_hit=0,
                input_miss=1,
                output=1,
            )
            for version, synthetic in (("real", False), ("synthetic", True))
        ],
    )
    db.execute(
        BudgetAccount.__table__.insert(),
        [
            dict(id=scope, scope=scope, scope_id="test", currency="CNY", limit_amount=1)
            for scope in ("global", "user")
        ],
    )


def _seed_counters(db, limits, kind=KIND):
    if limits:
        db.execute(
            AISendLimit.__table__.insert(),
            [
                dict(
                    id=send_limits.limit_id(kind, owner),
                    kind=kind,
                    user_id=owner,
                    granted=granted,
                    used=used,
                )
                for owner, (granted, used) in limits.items()
            ],
        )


def _seed_requests(db, requests, prefix="request"):
    rows = []
    reservations = []
    for index, (owner, fields) in enumerate(requests):
        request_id = f"{prefix}-{index}"
        rows.append(
            dict(
                id=request_id,
                owner=owner or "legacy",
                user_id=owner,
                operation_id=request_id,
                payload_hash="unused",
                prompt_version="test",
                kind=fields.get("kind", KIND),
                state=fields.get("state", "queued"),
            )
        )
        price = fields.get("price", "real")
        if price is not None:
            reservations.append(
                dict(
                    request_id=request_id,
                    price_version=price,
                    user_budget_id="user",
                    global_budget_id="global",
                    amount=1,
                    state=fields.get("reservation_state", "held"),
                )
            )
    if rows:
        db.execute(AIRequest.__table__.insert(), rows)
    if reservations:
        db.execute(AIReservation.__table__.insert(), reservations)
    return [row["id"] for row in rows]


@pytest.fixture
def db(authenv):  # noqa: F811
    with Session(authenv[3].state.engine) as session, session.begin():
        _seed_pricing(session)
        yield session


@pytest.mark.parametrize(
    "limits,pending,expected",
    [
        ({}, {}, {"a": 0}),
        ({"a": (5, 2)}, {}, {"a": 3, "b": 0}),
        ({None: (5, 2)}, {"b": 2}, {"a": 1, "b": 1}),
        ({"a": (5, 5), None: (5, 0)}, {"a": 1}, {"a": 4}),
        (
            {None: (10, 0), "a": (4, 0), "b": (2, 1), "c": (20, 0)},
            {"a": 3, "b": 4, "d": 2},
            {"a": 6, "b": 5, "c": 25, "d": 5},
        ),
        ({None: (4, 1), "a": (5, 0)}, {"a": 2, "b": 4}, {"a": 3, "b": 0}),
        ({"a": (5, 2)}, {"a": 1, "b": 4}, {"a": 2, "b": 0}),
        ({None: (5, 0)}, {"b": 2}, {None: 8}),
    ],
    ids=[
        "empty",
        "personal-only",
        "shared-only",
        "personal-exhausted",
        "independent-personal-allowances-and-shared-spillover",
        "shared-exhausted",
        "missing-shared-counter",
        "null-user-compatibility",
    ],
)
def test_available_matches_old_aggregation(db, limits, pending, expected):
    _seed_users(db, ["a", "b", "c", "d"])
    _seed_counters(db, limits)
    _seed_requests(db, ((owner, {}) for owner, n in pending.items() for _ in range(n)))

    for owner, amount in expected.items():
        assert _old_available(db, KIND, owner) == amount
        assert send_limits.available(db, KIND, owner) == amount


def test_available_preserves_pending_request_filter(db):
    _seed_users(db, ["a", "b"])
    _seed_counters(db, {None: (9, 1), "a": (3, 0)})
    _seed_counters(db, {"b": (100, 0)}, kind="recognition")
    _, _, consumed, *_ = _seed_requests(
        db,
        [
            ("a", {"state": "accepted"}),
            ("b", {"reservation_state": "released"}),
            ("b", {}),
            ("b", {"kind": "recognition"}),
            ("b", {"state": "dispatching"}),
            ("b", {"state": "succeeded"}),
            ("b", {"price": "synthetic"}),
            ("b", {"price": None}),
            (None, {}),
        ],
    )
    db.execute(
        AISendConsumption.__table__.insert(),
        dict(
            request_id=consumed,
            limit_id=send_limits.limit_id(KIND),
            kind=KIND,
            created_at=0,
        ),
    )

    assert _old_available(db, KIND, "a") == send_limits.available(db, KIND, "a") == 9
    assert _old_available(db, KIND, "b") == send_limits.available(db, KIND, "b") == 7


def _measure_queries(db, check, user_id):
    connection = db.connection()
    statements = []

    def capture(conn, cursor, statement, parameters, context, executemany):
        statements.append((statement, parameters))

    event.listen(connection, "before_cursor_execute", capture)
    try:
        amount = check(db, KIND, user_id)
    finally:
        event.remove(connection, "before_cursor_execute", capture)

    # SQLite cursors report -1 for SELECT rowcount. Replay the captured reads
    # outside the listener to verify the result sizes on either backend.
    row_counts = [len(connection.exec_driver_sql(*query).all()) for query in statements]
    return amount, row_counts


@pytest.mark.parametrize("users", [4, 500])
def test_available_returns_one_row_and_uses_one_sql_statement(db, users):
    owners = [f"user-{index}" for index in range(users)]
    _seed_users(db, owners)
    _seed_counters(db, {None: (3 * users, 0), owners[0]: (5, 0)})
    _seed_requests(db, ((owner, {}) for owner in owners for _ in range(2)))
    expected = 3 + 3 * users - 2 * (users - 1)

    assert _measure_queries(db, _old_available, owners[0]) == (expected, [2, users])
    assert _measure_queries(db, send_limits.available, owners[0]) == (expected, [1])
