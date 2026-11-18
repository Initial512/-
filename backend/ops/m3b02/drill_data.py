"""Synthetic HTTP and database assertions, run only in an isolated test stack."""

import hashlib
import json
import os
import sys
import time
from urllib.error import HTTPError
from urllib.request import ProxyHandler, Request, build_opener
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session

from app.ai_admin import configure_synthetic
from app.auth import Auth
from app.config import Settings
from app.db import AIAttempt, AIControl, AIRequest, AIReservation, BudgetAccount
from app.db import CostLedger, User
from app.mail import MockMailer
from app.provider import BUNDLE
from app.queue import Queue


def identifier(label, part):
    return str(uuid5(NAMESPACE_URL, "m3b02:" + label + ":" + part))


def row_for(db, label):
    return db.scalar(
        select(AIRequest).where(
            AIRequest.operation_id == identifier(label, "operation")
        )
    )


def enqueue(engine, cfg, label):
    user_id = identifier(label, "user")
    auth = Auth(engine, cfg, MockMailer())
    with Session(engine) as db, db.begin():
        user = db.get(User, user_id)
        if user is None:
            user = User(
                id=user_id,
                email=label + "@example.invalid",
                password_hash="unused-test-only",
                status="active",
                created_at=int(time.time()),
            )
            db.add(user)
            db.flush()
        token = auth.issue(db, user, "restore-drill")["access_token"]
    configure_synthetic(engine, user_id)
    operation = identifier(label, "operation")
    body = {
        "operation_id": operation,
        "consent_version": "recipe-send-v2",
        "catalog_version": BUNDLE["catalog_version"],
        "question": "Synthetic restore drill " + label,
    }
    req = Request(
        os.environ.get("DRILL_API", "http://127.0.0.1:8000")
        + "/v1/ai/recipe-recommendations",
        json.dumps(body).encode(),
        {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + token,
            "Idempotency-Key": operation,
        },
    )
    try:
        result = build_opener(ProxyHandler({})).open(req, timeout=8)
    except HTTPError as exc:
        result = exc
    with result:
        response = json.load(result)
        if result.status == 202:
            with Session(engine) as db:
                assert response["request_id"] == row_for(db, label).id
        return [
            result.status,
            response.get("state", response.get("error", {}).get("code")),
        ]


def snapshot(engine, labels):
    with Session(engine) as db:
        control = db.get(AIControl, "global")
        states = {}
        digest = hashlib.sha256()
        for label in labels:
            row = row_for(db, label)
            reservation = db.get(AIReservation, row.id)
            attempt = db.scalar(select(AIAttempt).where(AIAttempt.request_id == row.id))
            ledger = db.scalars(
                select(CostLedger.id)
                .where(CostLedger.request_id == row.id)
                .order_by(CostLedger.id)
            ).all()
            states[label] = [row.state, reservation.state, int(attempt is not None)]
            # Compare complete persisted rows, including previous unknown ledger events.
            for table, key in (
                ("ai_requests", "id"),
                ("ai_attempts", "request_id"),
                ("ai_reservations", "request_id"),
                ("cost_ledger", "request_id"),
            ):
                records = (
                    db.execute(
                        text(
                            f"SELECT row_to_json(t)::text FROM {table} t WHERE {key} = :id ORDER BY 1"
                        ),
                        {"id": row.id},
                    )
                    .scalars()
                    .all()
                )
                digest.update(json.dumps(records).encode())
            assert len(ledger) >= 2

        reservations = db.scalars(select(AIReservation)).all()
        for budget in db.scalars(select(BudgetAccount)):
            holds = [
                r
                for r in reservations
                if budget.id in (r.global_budget_id, r.user_budget_id)
                and r.state in ("held", "unknown")
            ]
            assert budget.reserved_amount == sum(r.amount for r in holds)
            spent = [
                r.actual
                for r in reservations
                if budget.id in (r.global_budget_id, r.user_budget_id)
                and r.state == "settled"
            ]
            assert budget.spent_amount == sum(spent)
        return {
            "enabled": control.dispatch_enabled,
            "reviewed": control.dispatch_reviewed,
            "rows": states,
            "digest": digest.hexdigest(),
        }


def main(action, *args):
    cfg = Settings()
    engine = create_engine(cfg.database_url, hide_parameters=True)
    queue = Queue(engine, cfg)
    try:
        if action == "enqueue":
            return enqueue(engine, cfg, *args)
        if action == "snapshot":
            return snapshot(engine, args)
        if action == "mark":
            claim = queue.claim("backup-inflight")
            assert claim is not None
            assert queue.dispatch(*claim, "backup-inflight") is not None
            with Session(engine) as db:
                assert claim[0] == row_for(db, args[0]).id
        if action == "flip":
            with Session(engine) as db, db.begin():
                db.get(AIControl, "global").dispatch_enabled = True
    finally:
        engine.dispose()


if __name__ == "__main__":
    print(json.dumps(main(*sys.argv[1:])))
