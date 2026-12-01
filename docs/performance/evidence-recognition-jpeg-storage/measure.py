"""Recognition payload storage, enqueue/dispatch time and peak memory.

Run from the backend directory of the checkout under test with PYTHONPATH=. .
The same file measures 39eff7d (JSON payload) and the jpeg-v1 candidate; it
passes the verified JPEG bytes to ``Queue.enqueue`` only when that version
accepts them. Isolated databases only: a new PostgreSQL schema or SQLite file.
Offline: FakeProvider, synthetic noise JPEGs, synthetic budgets.

  gen        --out DIR                      write the JPEG batch + manifest.json
  timing     --images DIR --db URL --reps N stored bytes, enqueue/dispatch ms
  tracemalloc --images DIR --db URL         Python heap peak per operation
  rss        --images DIR --db URL --run DIR --label L --op enqueue|dispatch
                                            process RSS high-water delta
"""

import argparse
import base64
import gc
import hashlib
import inspect
import io
import json
import os
import platform
import random
import resource
import sys
import time
import tracemalloc
from pathlib import Path
from uuid import uuid4

TARGETS = {
    "50KB": 50_000,
    "200KB": 200_000,
    "500KB": 500_000,
    "1MB": 1_000_000,
    "2MB": 2_000_000,
    "3MB": 3_000_000,
    # Entry bound: base64 <= 6 MiB, i.e. raw <= 4,718,592 bytes; side <= 1280.
    "4.5MB": 4_700_000,
}


def gen(out):
    from PIL import Image

    out.mkdir(parents=True)
    manifest = []
    for seed, (label, target) in enumerate(TARGETS.items(), 1):
        rnd = random.Random(seed)
        best = None
        for side in range(128, 1281, 64):
            img = Image.frombytes("RGB", (side, side), rnd.randbytes(side * side * 3))
            lo, hi = 1, 100
            while lo <= hi:  # largest quality whose size stays <= target
                q = (lo + hi) // 2
                buf = io.BytesIO()
                img.save(buf, "JPEG", quality=q, subsampling=0)
                if len(buf.getvalue()) <= target:
                    best, lo = buf.getvalue(), q + 1
                else:
                    hi = q - 1
            if best and len(best) >= target * 0.97:
                break
        (out / (label + ".jpg")).write_bytes(best)
        manifest.append(
            {
                "label": label,
                "bytes": len(best),
                "base64_chars": len(base64.b64encode(best)),
                "sha256": hashlib.sha256(best).hexdigest(),
            }
        )
    (out / "manifest.json").write_text(json.dumps(manifest, indent=1) + "\n")


def images(folder):
    manifest = json.loads((folder / "manifest.json").read_text())
    result = []
    for item in manifest:
        raw = (folder / (item["label"] + ".jpg")).read_bytes()
        assert hashlib.sha256(raw).hexdigest() == item["sha256"]
        result.append((item["label"], raw))
    return result


class Env:
    """One isolated database, one synthetic user, one content key."""

    def __init__(self, url, run, create):
        from sqlalchemy import create_engine
        from app.config import Settings
        from app.queue import Queue

        self.run, self.url = run, url
        state_file = run / "state.json"
        if create:
            run.mkdir(parents=True, exist_ok=True)
            key, marker = run / "content.key", run / "epoch"
            key.write_bytes(os.urandom(32))
            key.chmod(0o600)
            marker.write_text(str(uuid4()))
            state = {"schema": "jpeg_" + uuid4().hex[:12], "user": str(uuid4())}
            state_file.write_text(json.dumps(state))
        state = json.loads(state_file.read_text())
        self.user = state["user"]
        if url.startswith("postgresql"):
            if create:
                boot = create_engine(url)
                with boot.begin() as db:
                    db.exec_driver_sql("CREATE SCHEMA " + state["schema"])
                boot.dispose()
            self.engine = create_engine(
                url, connect_args={"options": "-csearch_path=" + state["schema"]}
            )
        else:
            self.engine = create_engine(url)
        self.cfg = Settings(
            environment="test",
            database_url=url,
            mock_access_token="synthetic-measure-token-not-a-secret",
            auth_pepper="synthetic-measure-pepper-at-least-32-chars",
            content_key_file=str(run / "content.key"),
            dispatch_marker_file=str(run / "epoch"),
            ai_creates_per_minute=100,
        )
        self.queue = Queue(self.engine, self.cfg)
        self.takes_image = "image" in inspect.signature(Queue.enqueue).parameters
        if create:
            self._create()

    def _create(self):
        from sqlalchemy.orm import Session
        from app.ai_admin import configure_synthetic, synthetic_user_budget
        from app.auth_schemas import CURRENT_AGREEMENTS
        from app.db import AccountAgreement, Base, User

        Base.metadata.create_all(self.engine)
        configure_synthetic(self.engine, global_limit=10**18)
        self.queue.authorize_empty()
        with Session(self.engine) as db, db.begin():
            db.add(
                User(
                    id=self.user,
                    email=self.user + "@example.invalid",
                    password_hash="synthetic",
                    status="active",
                    created_at=int(time.time()),
                )
            )
            db.flush()
            db.add(
                AccountAgreement(
                    user_id=self.user,
                    terms_version=CURRENT_AGREEMENTS.terms_version,
                    privacy_version=CURRENT_AGREEMENTS.privacy_version,
                    accepted_at=int(time.time()),
                )
            )
            db.add(synthetic_user_budget(self.user, 10**18))

    def body(self, raw):
        from app.schemas import Recognition, decode_jpeg

        document = {
            "operation_id": str(uuid4()),
            "consent_version": "cost-notice-v1",
            "image": {
                "mime": "image/jpeg",
                "base64": base64.b64encode(raw).decode(),
                "sha256": hashlib.sha256(raw).hexdigest(),
            },
            "user_description": "合成测试图片",
        }
        body = Recognition.model_validate(document)
        verified = decode_jpeg(body.image.base64)  # the API entry check
        assert hashlib.sha256(verified).hexdigest() == body.image.sha256
        return body, verified

    def enqueue(self, body, verified):
        args = (body, "recognition", self.user, str(body.operation_id))
        if self.takes_image:
            args += (verified,)
        return self.queue.enqueue(*args)["request_id"]

    def finish(self, claim, work):
        from app.gateway_provider import FakeProvider, build_request

        kind, clear = work
        raw = FakeProvider().execute(kind, build_request(kind, clear))
        assert self.queue.finish(*claim, "m", raw=raw)

    def warm(self):
        body, verified = self.body(images_small())
        self.enqueue(body, verified)
        claim = self.queue.claim("m")
        self.finish(claim, self.queue.dispatch(*claim, "m"))

    def storage(self, rids):
        from sqlalchemy import inspect as sa_inspect, text

        has_image = "image" in {
            c["name"] for c in sa_inspect(self.engine).get_columns("ai_payloads")
        }
        pg = self.engine.dialect.name == "postgresql"
        body = "pg_column_size(body)" if pg else "length(CAST(body AS BLOB))"
        text_len = "octet_length(body::text)" if pg else "length(CAST(body AS BLOB))"
        image = (
            ("pg_column_size(image)" if pg else "length(image)") if has_image else "0"
        )
        image_len = ("octet_length(image)" if pg else "length(image)") if has_image else "0"
        sql = text(
            f"SELECT request_id, {body}, {text_len}, COALESCE({image}, 0),"
            f" COALESCE({image_len}, 0) FROM ai_payloads"
        )
        with self.engine.connect() as db:
            rows = {r[0]: r[1:] for r in db.execute(sql)}
        return {rid: rows[rid] for rid in rids}

    def relation_bytes(self):
        if self.engine.dialect.name != "postgresql":
            return None
        with self.engine.connect() as db:
            return db.exec_driver_sql(
                "SELECT pg_total_relation_size('ai_payloads')"
            ).scalar()


_SMALL = []


def images_small():
    if not _SMALL:
        from PIL import Image

        buf = io.BytesIO()
        Image.new("RGB", (8, 8), (90, 120, 30)).save(buf, "JPEG")
        _SMALL.append(buf.getvalue())
    return _SMALL[0]


def upstream_sha(work):
    from app.deepseek_provider import encode_body
    from app.gateway_provider import build_request

    kind, clear = work
    return hashlib.sha256(encode_body(build_request(kind, clear))).hexdigest()


def timing(env, batch, reps):
    from time import perf_counter

    env.warm()
    labels = {}
    enqueue_ms = {label: [] for label, _ in batch}
    before = env.relation_bytes()
    for _ in range(reps):
        for label, raw in batch:
            body, verified = env.body(raw)
            t0 = perf_counter()
            rid = env.enqueue(body, verified)
            enqueue_ms[label].append((perf_counter() - t0) * 1000)
            labels[rid] = label
    after = env.relation_bytes()
    stored = env.storage(labels)
    prepare_ms, dispatch_ms = {}, {label: [] for label, _ in batch}
    original = env.queue.prepare_dispatch

    def timed_prepare(*args):
        t0 = perf_counter()
        try:
            return original(*args)
        finally:
            prepare_ms.setdefault(args[0], (perf_counter() - t0) * 1000)

    env.queue.prepare_dispatch = timed_prepare
    upstream = {}
    while True:
        claim = env.queue.claim("m")
        if not claim:
            break
        t0 = perf_counter()
        work = env.queue.dispatch(*claim, "m")
        dispatch_ms[labels[claim[0]]].append((perf_counter() - t0) * 1000)
        upstream.setdefault(labels[claim[0]], set()).add(upstream_sha(work))
        env.finish(claim, work)
    env.queue.prepare_dispatch = original
    per_label = {}
    for label, _ in batch:
        rows = [stored[rid] for rid, lab in labels.items() if lab == label]
        per_label[label] = {
            "body_stored_bytes": sorted({r[0] for r in rows}),
            "body_text_bytes": sorted({r[1] for r in rows}),
            "image_stored_bytes": sorted({r[2] for r in rows}),
            "image_bytes": sorted({r[3] for r in rows}),
            "enqueue_ms": enqueue_ms[label],
            "dispatch_ms": dispatch_ms[label],
            "prepare_ms": [
                prepare_ms[rid] for rid, lab in labels.items() if lab == label
            ],
            "upstream_sha256": sorted(upstream[label]),
        }
    return {
        "relation_bytes_before": before,
        "relation_bytes_after": after,
        "tasks": len(labels),
        "per_image": per_label,
    }


def heap(env, batch):
    env.warm()
    out = {}
    for label, raw in batch:
        body, verified = env.body(raw)
        gc.collect()
        tracemalloc.start()
        base = tracemalloc.get_traced_memory()[0]
        env.enqueue(body, verified)
        enqueue_peak = tracemalloc.get_traced_memory()[1] - base
        tracemalloc.stop()
        claim = env.queue.claim("m")
        gc.collect()
        tracemalloc.start()
        base = tracemalloc.get_traced_memory()[0]
        work = env.queue.dispatch(*claim, "m")
        dispatch_peak = tracemalloc.get_traced_memory()[1] - base
        tracemalloc.stop()
        env.finish(claim, work)
        del work
        out[label] = {
            "enqueue_peak_bytes": enqueue_peak,
            "dispatch_peak_bytes": dispatch_peak,
        }
    return out


def maxrss():
    value = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return value if sys.platform == "darwin" else value * 1024


def rss(env, batch, label, op):
    raw = dict(batch)[label]
    if op == "enqueue":
        env.warm()
        body, verified = env.body(raw)
        gc.collect()
        before = maxrss()
        env.enqueue(body, verified)
        return {"label": label, "op": op, "before": before, "after": maxrss()}
    env.queue.check_dispatch()
    claim = env.queue.claim("m")
    assert claim
    gc.collect()
    before = maxrss()
    work = env.queue.dispatch(*claim, "m")
    after = maxrss()
    env.finish(claim, work)
    return {"label": label, "op": op, "before": before, "after": after}


def versions():
    import cryptography
    import fastapi
    import PIL
    import psycopg
    import sqlalchemy
    import sqlite3

    return {
        "python": platform.python_version(),
        "platform": platform.platform(),
        "sqlalchemy": sqlalchemy.__version__,
        "psycopg": psycopg.__version__,
        "fastapi": fastapi.__version__,
        "cryptography": cryptography.__version__,
        "pillow": PIL.__version__,
        "sqlite": sqlite3.sqlite_version,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["gen", "timing", "tracemalloc", "rss"])
    parser.add_argument("--out")
    parser.add_argument("--images")
    parser.add_argument("--db")
    parser.add_argument("--run")
    parser.add_argument("--reps", type=int, default=5)
    parser.add_argument("--label")
    parser.add_argument("--op", choices=["enqueue", "dispatch"])
    parser.add_argument("--version", default="")
    args = parser.parse_args()
    if args.mode == "gen":
        gen(Path(args.out))
        return
    if args.db.startswith("postgresql") and "host=" not in args.db:
        raise SystemExit("isolated PostgreSQL on a private socket only")
    batch = images(Path(args.images))
    run = Path(args.run) if args.run else Path(args.out).with_suffix(".run")
    create = not (args.mode == "rss" and args.op == "dispatch")
    env = Env(args.db, run, create)
    result = {"mode": args.mode, "version": args.version, "db": env.engine.dialect.name}
    result["jpeg_payload_api"] = env.takes_image
    if args.mode == "timing":
        result |= timing(env, batch, args.reps)
    elif args.mode == "tracemalloc":
        result["per_image"] = heap(env, batch)
    else:
        result |= rss(env, batch, args.label, args.op)
    result["versions"] = versions()
    env.engine.dispose()
    text = json.dumps(result, ensure_ascii=False, indent=1) + "\n"
    if args.out:
        Path(args.out).write_text(text)
    else:
        sys.stdout.write(text)


if __name__ == "__main__":
    main()
