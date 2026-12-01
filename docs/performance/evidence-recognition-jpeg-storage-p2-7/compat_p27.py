"""P2-7 cross-version check of the fenced 0021 downgrade, with the real
39eff7d code for every old step.

  python compat_p27.py drive --old OLD/backend --new NEW/backend --db URL --run DIR

Reuses the step functions of ../evidence-recognition-jpeg-storage/compat.py
(unchanged) and adds payload tampering, a payload/reservation fingerprint and
the drain count. Each step runs in a subprocess in that checkout's backend
directory. One JSON line per step goes to DIR/steps.jsonl; the first
unexpected observation exits non-zero.
"""

import argparse
import base64
import hashlib
import importlib.util
import json
import os
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location(
    "compat", HERE.parent / "evidence-recognition-jpeg-storage" / "compat.py"
)
compat = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(compat)


def _engine(url):
    from sqlalchemy import create_engine

    return create_engine(url)


def step_tamper(run, url, args):
    """drop: save then NULL the image; restore: put it back; stray/null: set it."""
    from sqlalchemy import text

    state = compat.load(run)
    rid = state["tasks"][args.name]
    engine = _engine(url)
    with engine.begin() as db:
        current = db.execute(
            text("SELECT image FROM ai_payloads WHERE request_id = :r"), {"r": rid}
        ).scalar_one()
        saved = state.setdefault("saved_images", {})
        if args.mode == "drop":
            saved[args.name] = base64.b64encode(current).decode()
            value = None
        elif args.mode == "restore":
            value = base64.b64decode(saved.pop(args.name))
        elif args.mode == "stray":
            value = b"stray-image-bytes"
        else:
            value = None
        db.execute(
            text("UPDATE ai_payloads SET image = :v WHERE request_id = :r"),
            {"v": value, "r": rid},
        )
    engine.dispose()
    compat.save(run, state)
    return {"name": args.name, "mode": args.mode, "image_bytes": None if value is None else len(value)}


def step_fingerprint(run, url, args):
    """Digest of every payload row (with image when present) and reservation."""
    from sqlalchemy import inspect, text

    engine = _engine(url)
    image = "image" in {c["name"] for c in inspect(engine).get_columns("ai_payloads")}
    with engine.connect() as db:
        cols = "request_id, body, expires_at" + (", image" if image else "")
        rows = db.execute(text(f"SELECT {cols} FROM ai_payloads ORDER BY 1")).all()
        reservations = db.execute(
            text("SELECT request_id, state, amount, actual FROM ai_reservations ORDER BY 1")
        ).all()
        revision = db.execute(text("SELECT version_num FROM alembic_version")).scalar()
    engine.dispose()
    payloads = [
        [
            r[0],
            json.loads(r[1]) if isinstance(r[1], str) else r[1],
            r[2],
            *([None if r[3] is None else bytes(r[3]).hex()] if image else []),
        ]
        for r in rows
    ]

    def digest(value):
        return hashlib.sha256(
            json.dumps(value, sort_keys=True, default=str).encode()
        ).hexdigest()

    return {
        "revision": revision,
        "payload_rows": len(rows),
        "payload_sha256": digest(payloads),
        "reservation_sha256": digest([list(map(str, r)) for r in reservations]),
    }


def step_drain_count(run, url, args):
    """PostgreSQL: the runbook query verbatim. SQLite: the migration predicate."""
    from sqlalchemy import text

    engine = _engine(url)
    if engine.dialect.name == "postgresql":
        sql = re.search(
            r'-c "(SELECT COUNT\(\*\) AS jpeg_payloads FROM ai_payloads WHERE .+?)"',
            Path("ops/README.md").read_text(),
        ).group(1)
    else:
        spec = importlib.util.spec_from_file_location(
            "m0021", "migrations/versions/0021_recognition_jpeg_payload.py"
        )
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        sql = "SELECT COUNT(*) FROM ai_payloads WHERE " + module.JPEG_ROWS["sqlite"]
    with engine.connect() as db:
        count = db.execute(text(sql)).scalar_one()
    engine.dispose()
    return {"jpeg_payloads": count, "query": sql}


STEPS = compat.STEPS | {
    "tamper": step_tamper,
    "fingerprint": step_fingerprint,
    "drain_count": step_drain_count,
}


class Driver(compat.Driver):
    def __call__(self, tree, step, *extra):
        env = os.environ | {"PYTHONPATH": ".", "PYTHONDONTWRITEBYTECODE": "1"}
        cmd = [sys.executable, "-B", str(Path(__file__).resolve()), step]
        cmd += ["--run", str(self.run), "--db", self.url, *extra]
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


def drive(args):
    d = Driver(args)
    e = d.expect

    def count():
        return d("new", "drain_count")["jpeg_payloads"]

    def fingerprint():
        return d("new", "fingerprint")

    def refused():
        before = fingerprint()
        r = d("new", "alembic", "--direction", "downgrade", "--target", "0020")
        e(not r["ok"] and "drain" in r["error"], "downgrade refused")
        e(fingerprint() == before and before["revision"] == "0021", "nothing changed")

    e(d("old", "alembic", "--direction", "upgrade", "--target", "head")["ok"], "0020")
    d("old", "setup")
    e(d("new", "alembic", "--direction", "upgrade", "--target", "head")["ok"], "0021")
    r = d("new", "enqueue", "--name", "J1")
    e(r["tag"] == "aes256gcm-jpeg-v1" and r["tasks"]["J1"]["image"], "jpeg-v1 J1")
    r = d("old", "enqueue", "--name", "L1")
    e(r["tag"] == "aes256gcm-v1" and r["tasks"]["L1"]["image"] is False, "JSON L1")
    e(count() == 1, "one jpeg-v1 row")
    original = fingerprint()

    # The tag alone refuses: J1 with image NULL.
    d("new", "tamper", "--name", "J1", "--mode", "drop")
    e(count() == 1, "tag counted without image")
    refused()
    d("new", "tamper", "--name", "J1", "--mode", "restore")
    e(fingerprint() == original, "J1 restored")
    refused()

    # Drain J1 with the new worker; L1 stays queued.
    r = d("new", "worker", "--worker-id", "new")
    e(r["sent"] == ["J1"] and r["tasks"]["L1"]["state"] == "queued", "J1 drained")
    e(count() == 0, "drained")

    # Image bytes alone refuse: L1 untagged with image set.
    d("new", "tamper", "--name", "L1", "--mode", "stray")
    e(count() == 1, "image counted without tag")
    refused()
    d("new", "tamper", "--name", "L1", "--mode", "null")
    e(count() == 0, "L1 back to JSON only")

    # Downgrade, then the 39eff7d worker sends the JSON task queued before it.
    e(d("new", "alembic", "--direction", "downgrade", "--target", "0020")["ok"], "0020")
    r = d("old", "snapshot")
    e(r["revision"] == "0020" and not r["image_column"], "image column dropped")
    e(r["tasks"]["L1"]["reservation"] == "held", "L1 reservation held")
    e(d("old", "ready") == {"status": 200, "code": None}, "old ready 200")
    e(d("new", "ready") == {"status": 503, "code": "schema_not_ready"}, "new ready 503")
    r = d("old", "worker", "--worker-id", "old")
    e(r["sent"] == ["L1"] and r["tasks"]["L1"]["state"] == "succeeded", "old sends L1")
    e(r["tasks"]["L1"]["reservation"] == "settled", "L1 settled")
    d("old", "enqueue", "--name", "L2")
    r = d("old", "worker", "--worker-id", "old")
    e(r["sent"] == ["L2"] and r["tasks"]["L2"]["state"] == "succeeded", "old sends L2")
    e(all(b[1] == "0" for b in r["budgets"]), "nothing left reserved")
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
    parser.add_argument("--mode", choices=["drop", "restore", "stray", "null"])
    args = parser.parse_args()
    if args.step == "drive":
        drive(args)
        return
    print(json.dumps(STEPS[args.step](Path(args.run), args.db, args), ensure_ascii=False))


if __name__ == "__main__":
    main()
