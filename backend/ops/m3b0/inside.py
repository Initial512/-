"""Private synthetic HTTP + encrypted-content + reconciliation integration."""

import base64
import hashlib
import io
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import time
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from uuid import uuid4
from PIL import Image
from sqlalchemy import create_engine, select, func
from sqlalchemy.orm import Session
from app.config import Settings
from app.db import (
    AIRequest,
    AIPayload,
    AIResult,
    AIAttempt,
    AIReservation,
    CostLedger,
    CostAdjustment,
    BudgetAccount,
)
from app.ai_admin import configure_synthetic, stop_dispatch
from app.price_policy import add_candidate
from app.queue import Queue
from app.worker import Worker
from app.gateway_provider import FakeProvider
from app.provider import BUNDLE

cfg = Settings()
engine = create_engine(cfg.database_url, hide_parameters=True, pool_pre_ping=True)
queue = Queue(engine, cfg)
statefile = Path("/tmp/m3b0-private.json")


def check(ok, label):
    if not ok:
        raise AssertionError(label)
    print(json.dumps({"check": label, "passed": True}), flush=True)


def call(path, body=None, token=None, key=None):
    h = {"Content-Type": "application/json"}
    if token:
        h["Authorization"] = "Bearer " + token
    if key:
        h["Idempotency-Key"] = key
    req = Request(
        "http://127.0.0.1:8000" + path,
        data=json.dumps(body).encode() if body is not None else None,
        headers=h,
    )
    try:
        r = urlopen(req, timeout=12)
    except HTTPError as exc:
        r = exc
    return r.status, json.loads(r.read())


def account():
    email = "m3b0-" + uuid4().hex + "@example.com"
    password = secrets.token_urlsafe(24)
    assert call("/v1/auth/register", {"email": email, "password": password})[0] == 202
    messages = [
        json.loads(p.read_text()) for p in Path("/tmp/qingshi-test-mail").glob("*.json")
    ]
    challenge = next(
        m["token"] for m in messages if m["email"] == email and m["purpose"] == "verify"
    )
    assert call("/v1/auth/verify-email", {"token": challenge})[0] == 200
    code, tokens = call("/v1/auth/login", {"email": email, "password": password})
    assert code == 200
    code, user = call("/v1/me", token=tokens["access_token"])
    assert code == 200
    configure_synthetic(engine, user["id"])
    return {
        "token": tokens["access_token"],
        "user": user["id"],
        "secrets": [
            email,
            password,
            challenge,
            tokens["access_token"],
            tokens["refresh_token"],
        ],
    }


def save(state):
    if not statefile.exists():
        fd = os.open(statefile, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        os.close(fd)
    statefile.write_text(json.dumps(state))


def recipe(user):
    op = str(uuid4())
    body = {
        "operation_id": op,
        "consent_version": "recipe-send-v2",
        "catalog_version": BUNDLE["catalog_version"],
        "question": "synthetic recipe only",
    }
    code, result = call("/v1/ai/recipe-recommendations", body, user["token"], op)
    assert code == 202
    return result["request_id"]


def wait(rid, user):
    for _ in range(80):
        code, result = call("/v1/ai/requests/" + rid, token=user["token"])
        if code == 200 and result["state"] == "succeeded":
            return result
        time.sleep(0.25)
    raise AssertionError("persistent mock worker timeout")


phase = sys.argv[1]
if phase == "prepare":
    a = account()
    with Session(engine) as db, db.begin():
        add_candidate(db)
    image = io.BytesIO()
    Image.new("RGB", (2, 2)).save(image, "JPEG")
    photo = image.getvalue()
    b64 = base64.b64encode(photo).decode()
    op = str(uuid4())
    description = "PRIVATE-M3B0-FOOD-SENTINEL"
    body = {
        "operation_id": op,
        "consent_version": "cost-notice-v1",
        "image": {
            "mime": "image/jpeg",
            "base64": b64,
            "sha256": hashlib.sha256(photo).hexdigest(),
        },
        "user_description": description,
    }
    code, r = call("/v1/ai/recognitions", body, a["token"], op)
    check(code == 202, "encrypted recognition queued")
    with Session(engine) as db:
        text = json.dumps(db.get(AIPayload, r["request_id"]).body)
        check(
            "_sealed" in text and description not in text and b64 not in text,
            "database photo and text are encrypted",
        )
    save(
        {
            "a": a,
            "first": r["request_id"],
            "secrets": a["secrets"] + [description, b64],
            "b64": b64,
            "description": description,
        }
    )
elif phase == "backup-scan":
    state = json.loads(statefile.read_text())
    dump = sys.stdin.read()
    check(
        state["b64"] not in dump
        and state["description"] not in dump
        and "_sealed" in dump,
        "public-schema backup retains ciphertext without fixture photo/text",
    )
elif phase == "result":
    state = json.loads(statefile.read_text())
    result = wait(state["first"], state["a"])
    check(
        result["prompt_version"] == "food-portion-v8",
        "worker decrypts input and preserves prompt contract",
    )
    with Session(engine) as db:
        r = db.get(AIResult, state["first"])
        check(
            "_sealed" in r.raw_response and "_sealed" in r.result,
            "stored raw response and client result encrypted",
        )
elif phase == "unknowns":
    state = json.loads(statefile.read_text())
    a = state["a"]
    ar = recipe(a)
    check(Worker(queue, FakeProvider("timeout")).run_one(), "synthetic first unknown")
    b = account()
    br = recipe(b)
    check(
        Worker(queue, FakeProvider("disconnect")).run_one(), "synthetic second unknown"
    )
    c = account()
    cr = recipe(c)
    check(queue.claim("blocked") is None, "unknown tasks occupy all dispatch slots")
    with Session(engine) as db:
        before = [
            (r.id, r.event, str(r.amount))
            for r in db.scalars(
                select(CostLedger)
                .where(CostLedger.request_id == ar)
                .order_by(CostLedger.id)
            )
        ]
    proof = {
        "request_id": ar,
        "operation_id": str(uuid4()),
        "actual": 123,
        "operator": "admin-isolated-test",
        "reason": "billing_confirmed",
        "evidence_kind": "synthetic_fixture",
        "evidence_ref": "case:" + str(uuid4()),
        "evidence_digest": "pending-artifact-digest",
    }
    artifact = Path("/tmp/m3b0-synthetic-proof.json")
    proof_bytes = json.dumps(
        {
            "request_id": ar,
            "actual": 123,
            "synthetic": True,
            "statement_status": "final",
        }
    ).encode()
    fd = os.open(artifact, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(fd, "wb") as out:
        out.write(proof_bytes)
    proof["evidence_digest"] = hashlib.sha256(proof_bytes).hexdigest()
    file = Path("/tmp/m3b0-evidence.json")
    fd = os.open(file, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(fd, "w") as out:
        json.dump(proof, out)
    for _ in range(2):
        r = subprocess.run(
            [
                sys.executable,
                "/app/ops/reconcile_ai.py",
                "--evidence-file",
                str(file),
                "--proof-file",
                str(artifact),
            ],
            env={**os.environ, "PYTHONPATH": "/app"},
            capture_output=True,
        )
        check(r.returncode == 0, "admin CLI reconciliation is idempotent")
    with Session(engine) as db:
        after = [
            (r.id, r.event, str(r.amount))
            for r in db.scalars(
                select(CostLedger)
                .where(CostLedger.request_id == ar)
                .order_by(CostLedger.id)
            )
        ]
        check(before == after, "original ledger events unchanged")
        check(
            db.scalar(select(func.count()).select_from(CostAdjustment)) == 2,
            "one append-only adjustment per scope",
        )
        check(
            db.get(AIRequest, ar).state == "delivery_uncertain",
            "delivery history is not rewritten as success",
        )
    state.update(
        {
            "b": b,
            "c": c,
            "ar": ar,
            "br": br,
            "cr": cr,
            "secrets": state["secrets"] + b["secrets"] + c["secrets"],
        }
    )
    save(state)
elif phase in {"resolved", "restart"}:
    state = json.loads(statefile.read_text())
    wait(state["first"], state["a"])
    wait(state["cr"], state["c"])
    with Session(engine) as db:
        check(
            db.get(AIReservation, state["ar"]).actual == 123,
            "manual evidenced amount persisted",
        )
        check(
            db.get(AIReservation, state["br"]).state == "unknown",
            "unresolved cost remains reserved",
        )
        check(
            db.scalar(
                select(func.count())
                .select_from(AIAttempt)
                .where(AIAttempt.request_id == state["ar"])
            )
            == 1,
            "original uncertain task never resent",
        )
    check(
        call("/v1/ai/requests/" + state["first"], token=state["b"]["token"])[0] == 404,
        "cross-account encrypted content denied",
    )
elif phase == "outage":
    state = json.loads(statefile.read_text())
    check(call("/health/live")[0] == 200, "live while PG unavailable")
    check(call("/health/ready")[0] == 503, "ready fails closed while PG unavailable")
    check(
        call("/v1/me", token=state["a"]["token"])[0] == 503,
        "authenticated query reports database outage",
    )
elif phase == "scan":
    state = json.loads(statefile.read_text())
    logs = sys.stdin.read()
    rows = [
        json.loads(p.read_text()) for p in Path("/tmp/qingshi-test-mail").glob("*.json")
    ]
    values = state["secrets"] + [r[k] for r in rows for k in ("email", "token")]
    check(
        all(v not in logs for v in values),
        "known credentials photo and text absent from logs",
    )
    with Session(engine) as db:
        for b in db.scalars(select(BudgetAccount)):
            totals = {
                event: sum(
                    db.scalars(
                        select(CostLedger.amount).where(
                            CostLedger.budget_id == b.id, CostLedger.event == event
                        )
                    ),
                    0,
                )
                for event in ("reserve", "release", "settle")
            }
            adjustments = list(
                db.scalars(
                    select(CostAdjustment).where(CostAdjustment.budget_id == b.id)
                )
            )
            assert b.reserved_amount == totals["reserve"] - totals["release"] - totals[
                "settle"
            ] + sum(r.reserved_delta for r in adjustments)
            assert b.spent_amount == totals["settle"] + sum(
                r.spent_delta for r in adjustments
            )
    check(True, "budget balances include immutable adjustments")
    stop_dispatch(engine)
    check(True, "new dispatch administratively stopped")
else:
    raise ValueError("unknown private test phase")
engine.dispose()
