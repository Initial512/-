"""Cross-version check: 39eff7d (JSON payload) and the jpeg-v1 candidate on one
isolated database, through real migrations, workers and readiness.

  python compat.py drive --old OLD/backend --new NEW/backend --db URL --run DIR

``drive`` runs each step in a subprocess whose cwd and PYTHONPATH are that
checkout's backend directory, so the old steps execute the old code. It writes
one JSON line per step to DIR/steps.jsonl and exits non-zero on the first
unexpected observation. Offline: FakeProvider, synthetic JPEGs and budgets.
"""

import argparse
import base64
import hashlib
import io
import json
import os
import subprocess
import sys
import time
from pathlib import Path
from uuid import uuid4

LEASE = 180  # Settings.lease_seconds default
PAYLOAD_TTL = 86400  # Settings.payload_ttl_seconds default


# ---- steps (run inside one checkout) ----------------------------------------


def load(run):
    return json.loads((run / "state.json").read_text())


def save(run, state):
    (run / "state.json").write_text(json.dumps(state, indent=1))


def settings(run, url):
    from app.config import Settings

    return Settings(
        environment="test",
        service_role="api",
        auth_mode="account",
        provider="mock",
        database_url=url,
        auth_pepper="synthetic-compat-pepper-at-least-32-chars",
        content_key_file=str(run / "content.key"),
        health_content_key_file=str(run / "health.key"),
        dispatch_marker_file=str(run / "epoch"),
        ai_creates_per_minute=100,
    )


def queue(run, url, state):
    from sqlalchemy import create_engine
    from app.queue import Queue

    return Queue(create_engine(url), settings(run, url), lambda: state["now"])


def jpeg(seed):
    from PIL import Image

    buf = io.BytesIO()
    color = tuple(hashlib.sha256(seed.encode()).digest()[:3])
    Image.new("RGB", (24, 24), color).save(buf, "JPEG")
    return buf.getvalue()


def has_image_column(engine):
    from sqlalchemy import inspect

    return "image" in {c["name"] for c in inspect(engine).get_columns("ai_payloads")}


def snapshot(q, state):
    from sqlalchemy import text

    names = {rid: name for name, rid in state["tasks"].items()}
    image = "p.image IS NOT NULL" if has_image_column(q.engine) else "NULL"
    with q.engine.connect() as db:
        rows = db.execute(
            text(
                "SELECT r.id, r.state, r.error_code, r.lease_owner, r.fence, s.state,"
                " (SELECT COUNT(*) FROM ai_attempts a WHERE a.request_id = r.id),"
                f" p.request_id IS NOT NULL, {image} FROM ai_requests r"
                " LEFT JOIN ai_reservations s ON s.request_id = r.id"
                " LEFT JOIN ai_payloads p ON p.request_id = r.id"
            )
        ).all()
        budgets = db.execute(
            text("SELECT id, reserved_amount, spent_amount FROM budget_accounts ORDER BY id")
        ).all()
        ledger = db.execute(text("SELECT COUNT(*) FROM cost_ledger")).scalar()
        revision = db.execute(text("SELECT version_num FROM alembic_version")).scalar()
    tasks = {
        names[r[0]]: {
            "state": r[1],
            "error_code": r[2],
            "lease_owner": r[3],
            "fence": r[4],
            "reservation": r[5],
            "attempts": r[6],
            "payload": bool(r[7]),
            "image": None if r[8] is None else bool(r[8]),
        }
        for r in rows
    }
    return {
        "revision": revision,
        "image_column": has_image_column(q.engine),
        "tasks": tasks,
        "budgets": [[b[0], str(b[1]), str(b[2])] for b in budgets],
        "ledger_rows": ledger,
    }


def step_alembic(run, url, args):
    from alembic import command
    from alembic.config import Config

    os.environ.update(
        DATABASE_URL=url,
        AUTH_MODE="account",
        ENVIRONMENT="test",
        AUTH_PEPPER="synthetic-compat-pepper-at-least-32-chars",
    )
    action = command.upgrade if args.direction == "upgrade" else command.downgrade
    try:
        action(Config("alembic.ini"), args.target)
        return {"ok": True}
    except Exception as error:  # report, the driver decides
        return {"ok": False, "error": type(error).__name__ + ": " + str(error)}


def step_setup(run, url, args):
    from sqlalchemy.orm import Session
    from app.ai_admin import configure_synthetic, synthetic_user_budget
    from app.auth_schemas import CURRENT_AGREEMENTS
    from app.db import AccountAgreement, User

    state = load(run)
    q = queue(run, url, state)
    configure_synthetic(q.engine, global_limit=10**18)
    q.authorize_empty()
    with Session(q.engine) as db, db.begin():
        db.add(
            User(
                id=state["user"],
                email=state["user"] + "@example.invalid",
                password_hash="synthetic",
                status="active",
                created_at=state["now"],
            )
        )
        db.flush()
        db.add(
            AccountAgreement(
                user_id=state["user"],
                terms_version=CURRENT_AGREEMENTS.terms_version,
                privacy_version=CURRENT_AGREEMENTS.privacy_version,
                accepted_at=state["now"],
            )
        )
        db.add(synthetic_user_budget(state["user"], 10**18))
    return snapshot(q, state)


def step_enqueue(run, url, args):
    import inspect
    from sqlalchemy import text
    from app.deepseek_provider import encode_body
    from app.gateway_provider import build_request
    from app.queue import Queue
    from app.schemas import Recognition, decode_jpeg

    state = load(run)
    state["now"] += 1  # claim order follows creation order
    raw = jpeg(args.name)
    document = {
        "operation_id": str(uuid4()),
        "consent_version": "cost-notice-v1",
        "image": {
            "mime": "image/jpeg",
            "base64": base64.b64encode(raw).decode(),
            "sha256": hashlib.sha256(raw).hexdigest(),
        },
        "user_description": "合成线索 " + args.name,
    }
    body = Recognition.model_validate(document)
    verified = decode_jpeg(body.image.base64)
    q = queue(run, url, state)
    call = (body, "recognition", state["user"], document["operation_id"])
    if "image" in inspect.signature(Queue.enqueue).parameters:
        call += (verified,)
    rid = q.enqueue(*call)["request_id"]
    state["tasks"][args.name] = rid
    request = build_request("recognition", body.model_dump(mode="json"))
    state["upstream"][args.name] = hashlib.sha256(encode_body(request)).hexdigest()
    save(run, state)
    with q.engine.connect() as db:
        body_json = db.execute(
            text("SELECT body FROM ai_payloads WHERE request_id = :r"), {"r": rid}
        ).scalar()
    body_json = json.loads(body_json) if isinstance(body_json, str) else body_json
    return {"name": args.name, "tag": body_json.get("_sealed")} | snapshot(q, state)


def step_worker(run, url, args):
    from app.auth import Fault
    from app.deepseek_provider import encode_body
    from app.gateway_provider import FakeProvider
    from app.worker import Worker

    state = load(run)
    q = queue(run, url, state)
    sent = []

    class Recorder(FakeProvider):
        def execute(self, kind, request):
            sent.append(hashlib.sha256(encode_body(request)).hexdigest())
            return super().execute(kind, request)

    try:
        outcome = {"returned": Worker(q, Recorder(), args.worker_id).run_one()}
    except Fault as error:
        outcome = {"fault": [error.status, error.code]}
    names = {sha: name for name, sha in state["upstream"].items()}
    outcome["sent"] = [names.get(sha, "UNEXPECTED:" + sha) for sha in sent]
    return outcome | snapshot(q, state)


def step_recover(run, url, args):
    state = load(run)
    state["now"] += args.seconds
    save(run, state)
    q = queue(run, url, state)
    if args.clean:
        result = {"more": q.recover_and_clean()}
    else:
        requeued, blocked = q.recover_leases(limit=100)
        result = {"requeued": requeued, "blocked": blocked}
    return result | snapshot(q, state)


def step_ready(run, url, args):
    from fastapi.testclient import TestClient
    from app.main import create_app

    cfg = settings(run, url)
    app = create_app(cfg)
    cfg.environment = "production"  # production readiness on the isolated DB
    try:
        with TestClient(app) as client:
            r = client.get("/health/ready")
            code = None if r.status_code == 200 else r.json()["error"]["code"]
            return {"status": r.status_code, "code": code}
    finally:
        app.state.engine.dispose()


def step_delete_user(run, url, args):
    from sqlalchemy import select
    from sqlalchemy.orm import Session
    from app.db import User

    state = load(run)
    q = queue(run, url, state)
    with Session(q.engine) as db, db.begin():
        db.scalar(select(User).where(User.id == state["user"]).with_for_update())
        q.delete_user_content(db, state["user"])
    return snapshot(q, state)


def step_snapshot(run, url, args):
    state = load(run)
    return snapshot(queue(run, url, state), state)


STEPS = {
    "alembic": step_alembic,
    "setup": step_setup,
    "enqueue": step_enqueue,
    "worker": step_worker,
    "recover": step_recover,
    "ready": step_ready,
    "delete_user": step_delete_user,
    "snapshot": step_snapshot,
}


# ---- driver -----------------------------------------------------------------


class Driver:
    def __init__(self, args):
        self.trees = {"old": Path(args.old).resolve(), "new": Path(args.new).resolve()}
        self.run = Path(args.run).resolve()
        self.run.mkdir(parents=True)
        self.url = args.db
        if self.url.startswith("postgresql"):
            from sqlalchemy import create_engine

            schema = "compat_" + uuid4().hex[:12]
            boot = create_engine(self.url)
            with boot.begin() as db:
                db.exec_driver_sql("CREATE SCHEMA " + schema)
            boot.dispose()
            self.url += "&options=-csearch_path%3D" + schema
        for name in ("content.key", "health.key"):
            (self.run / name).write_bytes(os.urandom(32))
            (self.run / name).chmod(0o600)
        (self.run / "epoch").write_text(str(uuid4()))
        save(
            self.run,
            {"user": str(uuid4()), "now": int(time.time()), "tasks": {}, "upstream": {}},
        )
        self.log = (self.run / "steps.jsonl").open("w")
        self.n = 0

    def __call__(self, tree, step, *extra):
        env = os.environ | {"PYTHONPATH": ".", "PYTHONDONTWRITEBYTECODE": "1"}
        cmd = [sys.executable, "-B", __file__, step, "--run", str(self.run)]
        cmd += ["--db", self.url, *extra]
        done = subprocess.run(
            cmd, cwd=self.trees[tree], env=env, capture_output=True, text=True, timeout=120
        )
        if done.returncode:
            sys.stderr.write(done.stderr)
            raise SystemExit(f"step {step} on {tree} crashed")
        result = json.loads(done.stdout.strip().splitlines()[-1])
        self.n += 1
        line = {"n": self.n, "tree": tree, "step": step, "args": list(extra)} | result
        self.log.write(json.dumps(line, ensure_ascii=False) + "\n")
        self.log.flush()
        return result

    def expect(self, ok, what):
        if not ok:
            raise SystemExit(f"step {self.n}: expected {what}")


def drive(args):
    d = Driver(args)
    e = d.expect

    # Switch: the old deployment has a queued JSON task, then 0021 lands.
    e(d("old", "alembic", "--direction", "upgrade", "--target", "head")["ok"], "0020")
    d("old", "setup")
    r = d("old", "enqueue", "--name", "L1")
    e(r["revision"] == "0020" and r["tag"] == "aes256gcm-v1", "old JSON task")
    e(d("new", "alembic", "--direction", "upgrade", "--target", "head")["ok"], "0021")
    r = d("new", "enqueue", "--name", "J1")
    e(r["tag"] == "aes256gcm-jpeg-v1" and r["tasks"]["J1"]["image"], "jpeg-v1 task")
    e(r["tasks"]["L1"]["image"] is False, "L1 untouched by 0021")
    r = d("old", "enqueue", "--name", "L2")
    e(r["tag"] == "aes256gcm-v1" and r["tasks"]["L2"]["image"] is False, "old API on 0021")
    e(d("old", "ready") == {"status": 503, "code": "schema_not_ready"}, "old ready 503")
    e(d("new", "ready") == {"status": 200, "code": None}, "new ready 200")

    # A worker from 39eff7d: JSON tasks run, the jpeg-v1 task fails closed.
    r = d("old", "worker", "--worker-id", "old")
    e(r["returned"] is True and r["sent"] == ["L1"], "old worker sends L1")
    budgets = r["budgets"]
    r = d("old", "worker", "--worker-id", "old")
    j1 = r["tasks"]["J1"]
    e(r["fault"] == [503, "content_unavailable"] and r["sent"] == [], "old fails J1")
    e(
        (j1["state"], j1["lease_owner"], j1["attempts"], j1["reservation"], j1["image"])
        == ("queued", "old", 0, "held", True),
        "J1 only leased",
    )
    e(r["budgets"] == budgets, "budgets unchanged")
    r = d("old", "worker", "--worker-id", "old")
    e(r["returned"] is True and r["sent"] == ["L2"], "old worker still sends L2")
    r = d("old", "worker", "--worker-id", "old")
    e(r["returned"] is False and r["sent"] == [], "J1 held by its lease")
    r = d("new", "recover", "--seconds", str(LEASE + 1))
    e(r["requeued"] is True and r["tasks"]["J1"]["lease_owner"] is None, "J1 requeued")
    r = d("new", "worker", "--worker-id", "new")
    e(r["returned"] is True and r["sent"] == ["J1"], "new worker sends J1")
    e(r["tasks"]["J1"]["state"] == "succeeded", "J1 succeeded")

    # Rollback: refused while jpeg-v1 is queued, allowed once drained.
    d("new", "enqueue", "--name", "J2")
    r = d("new", "alembic", "--direction", "downgrade", "--target", "0020")
    e(not r["ok"] and "drain" in r["error"], "downgrade refused")
    r = d("new", "snapshot")
    e(r["revision"] == "0021" and r["tasks"]["J2"]["image"], "J2 kept")
    r = d("new", "worker", "--worker-id", "new")
    e(r["sent"] == ["J2"] and r["tasks"]["J2"]["state"] == "succeeded", "J2 drained")
    e(d("new", "alembic", "--direction", "downgrade", "--target", "0020")["ok"], "0020")
    r = d("old", "snapshot")
    e(r["revision"] == "0020" and not r["image_column"], "column dropped")
    e(d("old", "ready") == {"status": 200, "code": None}, "old ready 200")
    e(d("new", "ready") == {"status": 503, "code": "schema_not_ready"}, "new ready 503")
    d("old", "enqueue", "--name", "L3")
    r = d("old", "worker", "--worker-id", "old")
    e(r["sent"] == ["L3"] and r["tasks"]["L3"]["state"] == "succeeded", "old on 0020")

    # Old code still expires and deletes jpeg-v1 payloads without sending.
    e(d("new", "alembic", "--direction", "upgrade", "--target", "head")["ok"], "0021")
    d("new", "enqueue", "--name", "J3")
    r = d("old", "worker", "--worker-id", "old")
    e(r["fault"] == [503, "content_unavailable"], "old fails J3")
    r = d("old", "recover", "--seconds", str(PAYLOAD_TTL + LEASE + 1), "--clean")
    j3 = r["tasks"]["J3"]
    e(
        (j3["state"], j3["reservation"], j3["attempts"], j3["payload"])
        == ("cancelled", "released", 0, False),
        "J3 expired and released",
    )
    d("new", "enqueue", "--name", "J4")
    r = d("old", "delete_user")
    j4 = r["tasks"]["J4"]
    e(
        (j4["state"], j4["reservation"], j4["payload"]) == ("cancelled", "released", False),
        "J4 removed by account deletion",
    )
    e(all(b[1] == "0" for b in r["budgets"]), "nothing left reserved")
    sent = [t for t in r["tasks"].values() if t["attempts"]]
    e(len(sent) == 5 and all(t["reservation"] == "settled" for t in sent), "5 sends")
    d.log.close()
    print(json.dumps({"steps": d.n, "result": "ok", "db": args.db.split(":")[0]}))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("step", choices=["drive", *STEPS])
    parser.add_argument("--run", required=True)
    parser.add_argument("--db", required=True)
    parser.add_argument("--old")
    parser.add_argument("--new")
    parser.add_argument("--direction", choices=["upgrade", "downgrade"])
    parser.add_argument("--target")
    parser.add_argument("--name")
    parser.add_argument("--worker-id")
    parser.add_argument("--seconds", type=int, default=0)
    parser.add_argument("--clean", action="store_true")
    args = parser.parse_args()
    if args.step == "drive":
        drive(args)
        return
    run = Path(args.run)
    print(json.dumps(STEPS[args.step](run, args.db, args), ensure_ascii=False))


if __name__ == "__main__":
    main()
