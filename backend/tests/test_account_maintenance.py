from uuid import uuid4
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from app.account_maintenance import run_pending
from app.auth_schemas import CURRENT_AGREEMENTS
from app.db import (
    AccountAgreement,
    AuthRate,
    AuthSession,
    Challenge,
    SecurityAudit,
    User,
)
from test_auth import authenv, headers, login, register  # noqa: F401


def test_periodic_purge_is_batched_and_cleans_auth_retention(authenv):  # noqa: F811
    client, _, now, app = authenv
    users = []
    for _ in range(2):
        email = register(authenv)
        tokens = login(authenv, email)
        user_id = client.get("/v1/me", headers=headers(tokens)).json()["id"]
        users.append(user_id)
    with Session(app.state.engine) as db, db.begin():
        for user_id in users:
            user = db.get(User, user_id)
            user.status, user.delete_after = "deleting", now[0] - 1
            db.add(
                Challenge(
                    id=str(uuid4()),
                    user_id=user_id,
                    purpose="reset",
                    token_hash="0" * 64,
                    expires=now[0] - 90000,
                    attempts=0,
                    consumed=False,
                )
            )
            db.add(
                AccountAgreement(
                    user_id=user_id,
                    **CURRENT_AGREEMENTS.model_dump(),
                    accepted_at=now[0],
                )
            )
        db.add(AuthRate(key="1" * 64, window=0, count=1))
        db.add(
            SecurityAudit(id=str(uuid4()), user_id=None, event="fixture", created_at=0)
        )
    assert app.state.accounts.metrics() == {"deleting_overdue": 2}
    assert run_pending(app.state.accounts, limit=1) == 2
    assert app.state.accounts.metrics() == {"deleting_overdue": 0}
    with Session(app.state.engine) as db:
        assert all(db.get(User, user_id).status == "deleted" for user_id in users)
        assert all(db.get(User, user_id).email is None for user_id in users)
        assert db.scalar(select(func.count()).select_from(Challenge)) == 0
        assert db.scalar(select(func.count()).select_from(AuthSession)) == 0
        assert db.scalar(select(func.count()).select_from(AccountAgreement)) == 0
        assert db.get(AuthRate, "1" * 64) is None
        assert (
            db.scalar(
                select(func.count())
                .select_from(SecurityAudit)
                .where(SecurityAudit.event == "fixture")
            )
            == 0
        )
