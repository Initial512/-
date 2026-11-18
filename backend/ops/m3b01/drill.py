"""M3-B.0.1 restore drill, run inside the isolated api container. Synthetic only.

Phases: prepare (source DB) -> post-backup (source DB) -> restored (restored DB).
FakeProvider only; no upstream socket exists in this network.
"""

import json
import os
from pathlib import Path
import secrets
import sys
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4
from sqlalchemy import create_engine, select, func
from sqlalchemy.orm import Session
from app.ai_admin import configure_synthetic
from app.auth import Fault
from app.config import Settings
from app.content_vault import ContentVault
from app.db import AIAttempt, AIControl, AIRequest, AIReservation, BudgetAccount
from app.gateway_provider import FakeProvider
from app.provider import BUNDLE
from app.queue import Queue
from app.worker import Worker

state_file = Path("/tmp/m3b01-drill.json")
SENTINEL = "M3B01-PRIVATE-QUESTION-SENTINEL"


def check(ok, label, **data):
    if not ok:
        raise AssertionError(label)
    print(json.dumps({"check": label, "passed": True, **data}), flush=True)


def call(path, body=None, token=None, key=None):
    h = {"Content-Type": "application/json"}
    if token:
        h["Authorization"] = "Bearer " + token
    if key:
        h["Idempotency-Key"] = key
    data = json.dumps(body).encode() if body is not None else None
    try:
        r = urlopen(Request("http://127.0.0.1:8000" + path, data, h), timeout=12)
    except HTTPError as exc:
        r = exc
    return r.status, json.loads(r.read())


def account(engine):
    email = "m3b01-" + uuid4().hex + "@example.com"
    password = secrets.token_urlsafe(24)
    assert call("/v1/auth/register", {"email": email, "password": password})[0] == 202
    mail = [
        json.loads(p.read_text()) for p in Path("/tmp/qingshi-test-mail").glob("*.json")
    ]
    token = next(
        m["token"] for m in mail if m["email"] == email and m["purpose"] == "verify"
    )
    assert call("/v1/auth/verify-email", {"token": token})[0] == 200
    code, tokens = call("/v1/auth/login", {"email": email, "password": password})
    assert code == 200
    user = call("/v1/me", token=tokens["access_token"])[1]["id"]
    configure_synthetic(engine, user)
    return tokens["access_token"]


def recipe(token, question="synthetic recipe only"):
    op = str(uuid4())
    body = {
        "operation_id": op,
        "consent_version": "recipe-send-v2",
        "catalog_version": BUNDLE["catalog_version"],
        "question": question,
    }
    code, r = call("/v1/ai/recipe-recommendations", body, token, op)
    assert code == 202
    return r["request_id"]


def engine_for(name):
    cfg = Settings()
    url = cfg.database_url.rsplit("/", 1)[0] + "/" + name
    return cfg, create_engine(url, hide_parameters=True)


def prepare():
    cfg, engine = engine_for("qingshi")
    queue = Queue(engine, cfg)
    a, b, c = account(engine), account(engine), account(engine)
    done = recipe(a)
    assert Worker(queue, FakeProvider()).run_one()
    inflight = recipe(c)  # the only queued row: claim + mark sent, never answered
    claim = queue.claim("drill-worker")
    assert claim and claim[0] == inflight
    assert queue.dispatch(inflight, claim[1], "drill-worker") is not None
    queued = recipe(b, SENTINEL)
    with Session(engine) as db:
        states = {
            k: db.get(AIRequest, v).state
            for k, v in {"done": done, "queued": queued, "inflight": inflight}.items()
        }
    check(
        states == {"done": "succeeded", "queued": "queued", "inflight": "dispatching"},
        "source states at backup time",
        states=states,
    )
    fd = os.open(state_file, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(fd, "w") as out:
        json.dump({"done": done, "queued": queued, "inflight": inflight}, out)


def post_backup():
    """After the dump the source keeps running: the queued request is sent."""
    cfg, engine = engine_for("qingshi")
    ids = json.loads(state_file.read_text())
    queue = Queue(engine, cfg)
    fake = FakeProvider()
    for _ in range(4):
        Worker(queue, fake).run_one()
    with Session(engine) as db:
        state = db.get(AIRequest, ids["queued"]).state
    check(
        state == "succeeded" and fake.calls >= 1,
        "source sent the queued request after backup",
        calls=fake.calls,
    )


def restored(dump):
    cfg, engine = engine_for("restored")
    ids = json.loads(state_file.read_text())
    check(SENTINEL not in dump and "_sealed" in dump, "dump holds ciphertext only")
    queue = Queue(engine, cfg)
    with Session(engine) as db:
        user = db.get(AIRequest, ids["done"]).user_id
        before = {k: db.get(AIRequest, v).state for k, v in ids.items()}
        control = db.get(AIControl, "global").dispatch_enabled
    check(
        before["queued"] == "queued" and control,
        "restored copy re-exposes a request the source already sent",
        states=before,
    )
    check(
        queue.access(ids["done"], user)["state"] == "succeeded",
        "restored ciphertext opens with the matching key",
    )
    wrong = Path("/tmp/m3b01-wrong.key")
    fd = os.open(wrong, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(fd, "wb") as out:
        out.write(os.urandom(32))
    for label, vault in (
        ("wrong key", ContentVault(wrong)),
        ("no key", ContentVault()),
    ):
        queue.vault = vault
        try:
            queue.access(ids["done"], user)
            raise AssertionError(label + " opened content")
        except Fault as failure:
            check(failure.status == 503, label + " fails closed with 503")
    queue.vault = ContentVault(cfg.content_key_file)
    count = queue.quarantine_restored()
    with Session(engine, expire_on_commit=False) as db, db.begin():
        db.get(AIControl, "global").dispatch_enabled = True  # admin reopens
    fake = FakeProvider()
    Worker(queue, fake).run_one()
    with Session(engine) as db:
        after = {k: db.get(AIRequest, v).state for k, v in ids.items()}
        holds = {
            k: db.get(AIReservation, v).state for k, v in ids.items() if k != "done"
        }
        attempts = db.scalar(
            select(func.count())
            .select_from(AIAttempt)
            .where(AIAttempt.request_id == ids["queued"])
        )
        reserved = db.get(BudgetAccount, "global").reserved_amount
        held = db.scalar(
            select(func.sum(AIReservation.amount)).where(
                AIReservation.state.in_(["held", "unknown"])
            )
        )
    check(
        count >= 2
        and fake.calls == 0
        and attempts == 0
        and after["queued"] == after["inflight"] == "delivery_uncertain"
        and set(holds.values()) == {"unknown"},
        "quarantine: no duplicate send, holds kept unknown",
        quarantined=count,
        provider_calls=fake.calls,
    )
    check(reserved == held, "restored budget reservations match holds")
    wrong.unlink()


if __name__ == "__main__":
    phase = sys.argv[1]
    if phase == "restored":
        restored(sys.stdin.read())
    else:
        {"prepare": prepare, "post-backup": post_backup}[phase]()
