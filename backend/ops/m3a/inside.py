"""Container-private HTTP checks. Never print credentials or model payloads."""

import json
import os
from pathlib import Path
import secrets
import sys
import time
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from uuid import uuid4
from sqlalchemy import create_engine, select, func
from sqlalchemy.orm import Session
from app.config import Settings
from app.db import User, AIRequest, AIAttempt, AIReservation, CostLedger
from app.ai_admin import configure_synthetic
from app.provider import BUNDLE

STATE = Path("/tmp/qingshi-m3a-private.json")
engine = create_engine(
    Settings().database_url, pool_pre_ping=True, hide_parameters=True
)


def check(ok, label):
    if not ok:
        raise AssertionError(label)
    print(json.dumps({"check": label, "passed": True}), flush=True)


def call(path, body=None, token=None, method=None, key=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    if key:
        headers["Idempotency-Key"] = key
    req = Request(
        "http://127.0.0.1:8000" + path,
        data=json.dumps(body).encode() if body is not None else None,
        headers=headers,
        method=method,
    )
    try:
        response = urlopen(req, timeout=10)
    except HTTPError as exc:
        response = exc
    return response.status, json.loads(response.read())


def account():
    email = "m3a-" + uuid4().hex + "@example.com"
    password = secrets.token_urlsafe(24)
    check(
        call("/v1/auth/register", {"email": email, "password": password})
        == (202, {"status": "accepted"}),
        "generic register response",
    )
    rows = [
        json.loads(p.read_text()) for p in Path("/tmp/qingshi-test-mail").glob("*.json")
    ]
    challenge = next(
        r["token"] for r in rows if r["email"] == email and r["purpose"] == "verify"
    )
    check(
        call("/v1/auth/verify-email", {"token": challenge})[0] == 200,
        "private mock verification",
    )
    code, tokens = call("/v1/auth/login", {"email": email, "password": password})
    check(code == 200, "account login")
    with Session(engine) as db:
        uid = db.scalar(select(User.id).where(User.email == email))
    configure_synthetic(engine, uid)
    tokens["secrets"] = [
        email,
        password,
        challenge,
        tokens["access_token"],
        tokens["refresh_token"],
    ]
    return tokens


def enqueue(token):
    op = str(uuid4())
    body = {
        "operation_id": op,
        "consent_version": "recipe-send-v2",
        "catalog_version": BUNDLE["catalog_version"],
        "question": "合成食谱测试",
    }
    code, result = call("/v1/ai/recipe-recommendations", body, token, key=op)
    check(
        code == 202 and result["state"] == "queued",
        "HTTP accepts persistent queued task",
    )
    return body, result["request_id"]


def save(value):
    if not STATE.exists():
        fd = os.open(STATE, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        os.close(fd)
    STATE.write_text(json.dumps(value))


def wait_result(rid, token):
    for _ in range(60):
        code, result = call("/v1/ai/requests/" + rid, token=token)
        if code == 200 and result["state"] != "queued":
            return result
        time.sleep(0.25)
    raise AssertionError("worker completion timeout")


phase = sys.argv[1]
if phase == "baseline":
    first, second = account(), account()
    body, rid = enqueue(first["access_token"])
    for _ in range(60):
        result = wait_result(rid, first["access_token"])
        if result["state"] == "succeeded":
            break
        time.sleep(0.25)
    check(result["state"] == "succeeded", "persistent worker saved result")
    check(
        call("/v1/ai/requests/" + rid, token=second["access_token"])[0] == 404,
        "cross-account task denied",
    )
    code, replay = call(
        "/v1/ai/recipe-recommendations",
        body,
        first["access_token"],
        key=body["operation_id"],
    )
    check(
        code == 202 and replay["request_id"] == rid, "HTTP idempotent operation replay"
    )
    changed = body | {"question": "different payload"}
    check(
        call(
            "/v1/ai/recipe-recommendations",
            changed,
            first["access_token"],
            key=body["operation_id"],
        )[0]
        == 409,
        "HTTP changed payload conflicts",
    )
    for _ in range(2):
        check(
            call("/v1/ai/requests/" + rid + "/ack", {}, first["access_token"])[1][
                "acked"
            ],
            "ACK is repeatable",
        )
    with Session(engine) as db:
        r = db.get(AIReservation, rid)
        check(r.state == "settled" and r.actual == 140, "synthetic usage settled once")
        check(
            db.scalar(
                select(func.count())
                .select_from(CostLedger)
                .where(CostLedger.request_id == rid)
            )
            == 6,
            "ledger has unique reserve settle release events",
        )
    save(
        {
            "access": first["access_token"],
            "id": rid,
            "secrets": first["secrets"] + second["secrets"],
        }
    )
elif phase in {"restart", "outage"}:
    state = json.loads(STATE.read_text())
    expected = 503 if phase == "outage" else 200
    check(call("/health/live")[0] == 200, "live during " + phase)
    check(call("/health/ready")[0] == expected, "ready during " + phase)
    check(
        call("/v1/me", token=state["access"])[0] == expected, "session during " + phase
    )
    check(
        call("/v1/ai/requests/" + state["id"], token=state["access"])[0] == expected,
        "task during " + phase,
    )
    if phase == "restart":
        with Session(engine) as db:
            check(
                db.get(AIReservation, state["id"]).actual == 140,
                "settlement survived restart without duplicate charge",
            )
elif phase == "prepare-crash":
    user = account()
    body, rid = enqueue(user["access_token"])
    state = json.loads(STATE.read_text())
    state["crash"] = {"id": rid, "access": user["access_token"]}
    state["secrets"] += user["secrets"]
    save(state)
elif phase in {"verify-before", "verify-after"}:
    state = json.loads(STATE.read_text())["crash"]
    expected = "succeeded" if phase == "verify-before" else "delivery_uncertain"
    for _ in range(60):
        result = call("/v1/ai/requests/" + state["id"], token=state["access"])[1]
        if result["state"] == expected:
            break
        time.sleep(0.25)
    check(result["state"] == expected, "actual process crash recovery " + phase)
    with Session(engine) as db:
        row = db.get(AIRequest, state["id"])
        reservation = db.get(AIReservation, state["id"])
        check(
            db.scalar(
                select(func.count())
                .select_from(AIAttempt)
                .where(AIAttempt.request_id == row.id)
            )
            == 1,
            "crash recovery never duplicates dispatch attempt",
        )
        check(
            reservation.state == ("settled" if phase == "verify-before" else "unknown"),
            "crash reservation settlement versus unknown",
        )
        check(row.fence >= 2, "expired worker fenced off")
else:
    raise ValueError("Unknown internal phase")
engine.dispose()
