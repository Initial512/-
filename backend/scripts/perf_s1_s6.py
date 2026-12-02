"""S1/S6 benchmark: isolated PostgreSQL + offline FakeProvider + synthetic JPEGs.

Usage (isolated database only, never production):
  QINGSHI_PERF_DATABASE=postgresql+psycopg://qingshi@127.0.0.1:5432/qingshi_test \
    python scripts/perf_s1_s6.py --label before --out /tmp/before.json

Measures per queue operation: latency, SQL statements, time spent waiting on the
ai_control row lock, and time the ai_control lock is held (lock acquired ->
commit). No API key, no provider network, no image content is printed.
"""

import argparse
import base64
import hashlib
import io
import json
import os
import random
import statistics
import tempfile
import threading
import time
import tracemalloc
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from uuid import uuid4

from PIL import Image
from sqlalchemy import create_engine, event, func, select, text
from sqlalchemy.orm import Session

from app.ai_admin import configure_synthetic, stop_dispatch, synthetic_user_budget
from app.config import Settings
from app.content_vault import ContentVault
from app.db import AIRequest, Base, User
from app.deepseek_provider import encode_body, prepare_body
from app.gateway_provider import FakeProvider, build_request
from app.provider import BUNDLE
from app.queue import Queue
from app.schemas import Recipe, Recognition
from app.worker import Worker

OPS = (
    "enqueue",
    "claim",
    "dispatch",
    "check_dispatch",
    "heartbeat",
    "finish",
    "access",
)
_tl = threading.local()


def jpeg(target, *, seed, max_side=1280):
    """Random-noise JPEG close to ``target`` raw bytes (synthetic, no real photo)."""
    rnd = random.Random(seed)
    best = None
    for side in range(64, max_side + 1, 16):
        for quality in (85, 90, 95, 98, 100):
            img = Image.frombytes("RGB", (side, side), rnd.randbytes(side * side * 3))
            out = io.BytesIO()
            img.save(out, "JPEG", quality=quality, subsampling=0)
            raw = out.getvalue()
            if len(raw) > target:
                return best or raw
            best = raw
    return best


def photo(raw):
    return {
        "mime": "image/jpeg",
        "base64": base64.b64encode(raw).decode(),
        "sha256": hashlib.sha256(raw).hexdigest(),
    }


def recognition(raw, op=None):
    return Recognition.model_validate(
        {
            "operation_id": op or str(uuid4()),
            "consent_version": "cost-notice-v1",
            "image": photo(raw),
            "user_description": "合成测试图片",
        }
    )


def recipe(op=None):
    return Recipe.model_validate(
        {
            "operation_id": op or str(uuid4()),
            "consent_version": "recipe-send-v2",
            "catalog_version": BUNDLE["catalog_version"],
            "question": "推荐一份低脂晚餐",
        }
    )


def pct(values, p):
    if not values:
        return None
    values = sorted(values)
    k = (len(values) - 1) * p
    lo, hi = int(k), min(int(k) + 1, len(values) - 1)
    return values[lo] + (values[hi] - values[lo]) * (k - lo)


class Bench:
    def __init__(self, url):
        self.url = url
        self.tmp = Path(tempfile.mkdtemp(prefix="qsj-perf-"))
        self.schema = "perf_" + uuid4().hex[:12]
        boot = create_engine(url)
        with boot.begin() as db:
            db.execute(text("CREATE SCHEMA " + self.schema))
        boot.dispose()
        self.engine = create_engine(
            url,
            pool_size=40,
            max_overflow=10,
            connect_args={"options": "-csearch_path=" + self.schema},
        )
        Base.metadata.create_all(self.engine)
        key = self.tmp / "content.key"
        key.write_bytes(os.urandom(32))
        key.chmod(0o600)
        marker = self.tmp / "dispatch-epoch"
        marker.write_text(str(uuid4()))
        self.cfg = Settings(
            environment="test",
            database_url=url,
            mock_access_token="synthetic-perf-token-not-a-secret",
            auth_pepper="synthetic-perf-pepper-at-least-32-chars",
            content_key_file=str(key),
            dispatch_marker_file=str(marker),
            ai_creates_per_minute=100,
        )
        self.queue = Queue(self.engine, self.cfg)
        configure_synthetic(self.engine, global_limit=10**18)
        self.queue.authorize_empty()
        self.metrics = []
        self._lock = threading.Lock()
        self._instrument()

    def user(self):
        uid = str(uuid4())
        with Session(self.engine) as db, db.begin():
            db.add(
                User(
                    id=uid,
                    email=uid + "@example.invalid",
                    password_hash="synthetic",
                    status="active",
                    created_at=int(time.time()),
                )
            )
            db.flush()
            db.add(synthetic_user_budget(uid, 10**18))
        return uid

    def _instrument(self):
        @event.listens_for(self.engine, "before_cursor_execute")
        def before(conn, cursor, statement, params, context, many):
            st = getattr(_tl, "st", None)
            if st is not None:
                st["sql"] += 1
                st["t0"] = time.perf_counter()

        @event.listens_for(self.engine, "after_cursor_execute")
        def after(conn, cursor, statement, params, context, many):
            st = getattr(_tl, "st", None)
            if st is None:
                return
            if "ai_control" in statement and " FOR " in statement:
                now = time.perf_counter()
                st["lock_wait"] += now - st["t0"]
                st["locks"] += 1
                st.setdefault("lock_at", now)
                st["mode"] = "SHARE" if "FOR SHARE" in statement else "UPDATE"

        for name in OPS:
            original = getattr(self.queue, name)

            def wrapped(*args, _name=name, _orig=original, **kwargs):
                st = {"sql": 0, "lock_wait": 0.0, "locks": 0}
                prev, _tl.st = getattr(_tl, "st", None), st
                t0 = time.perf_counter()
                try:
                    return _orig(*args, **kwargs)
                finally:
                    t1 = time.perf_counter()
                    _tl.st = prev
                    with self._lock:
                        self.metrics.append(
                            {
                                "scenario": self.scenario,
                                "op": _name,
                                "ms": (t1 - t0) * 1000,
                                "sql": st["sql"],
                                "locks": st["locks"],
                                "mode": st.get("mode"),
                                "lock_wait_ms": st["lock_wait"] * 1000,
                                "lock_hold_ms": (t1 - st["lock_at"]) * 1000
                                if "lock_at" in st
                                else 0.0,
                            }
                        )

            setattr(self.queue, name, wrapped)

    def count_requests(self, **where):
        with Session(self.engine) as db:
            q = select(func.count()).select_from(AIRequest)
            for k, v in where.items():
                q = q.where(getattr(AIRequest, k) == v)
            return db.scalar(q)

    def drain(self, worker, total, deadline):
        done = 0
        while time.time() < deadline:
            if worker.run_one():
                done += 1
                continue
            if (
                self.count_requests(state="queued") == 0
                and self.count_requests(state="dispatching") == 0
            ):
                return done
            time.sleep(0.002)
        return done

    def close(self):
        self.engine.dispose()


def summarize(metrics):
    out = {}
    keys = sorted({(m["scenario"], m["op"]) for m in metrics})
    for scenario, op in keys:
        ms = [m for m in metrics if m["scenario"] == scenario and m["op"] == op]
        out.setdefault(scenario, {})[op] = {
            "n": len(ms),
            "p50_ms": pct([m["ms"] for m in ms], 0.5),
            "p95_ms": pct([m["ms"] for m in ms], 0.95),
            "sql_p50": pct([m["sql"] for m in ms], 0.5),
            "sql_max": max(m["sql"] for m in ms),
            "control_locks_per_call": pct([m["locks"] for m in ms], 0.5),
            "lock_mode": sorted({m["mode"] or "-" for m in ms}),
            "lock_wait_p50_ms": pct([m["lock_wait_ms"] for m in ms], 0.5),
            "lock_wait_p95_ms": pct([m["lock_wait_ms"] for m in ms], 0.95),
            "lock_wait_sum_ms": sum(m["lock_wait_ms"] for m in ms),
            "lock_hold_p50_ms": pct([m["lock_hold_ms"] for m in ms], 0.5),
            "lock_hold_p95_ms": pct([m["lock_hold_ms"] for m in ms], 0.95),
        }
    return out


def cpu_probe(images, repeat):
    key_dir = Path(tempfile.mkdtemp(prefix="qsj-probe-"))
    key = key_dir / "k"
    key.write_bytes(os.urandom(32))
    key.chmod(0o600)
    vault = ContentVault(str(key))
    out = {}
    for label, raw in images.items():
        body = recognition(raw)
        rows = {}

        def timed(name, fn):
            samples = []
            for _ in range(repeat):
                t0 = time.perf_counter()
                value = fn()
                samples.append((time.perf_counter() - t0) * 1000)
            rows[name] = statistics.median(samples)
            return value

        b64 = photo(raw)["base64"]
        timed("ingress_pydantic_validate", lambda: recognition(raw))
        payload = timed("model_dump", lambda: body.model_dump(mode="json"))
        timed(
            "digest_json_sha256",
            lambda: hashlib.sha256(
                ("recognition" + "v" + json.dumps(payload, sort_keys=True)).encode()
            ).hexdigest(),
        )
        sealed = timed("vault_seal", lambda: vault.seal(payload, "id:payload"))
        timed("vault_open", lambda: vault.open(sealed, "id:payload"))
        request = timed("build_request", lambda: build_request("recognition", payload))
        timed(
            "synthetic_bound_json",
            lambda: len(json.dumps(request, ensure_ascii=False).encode()),
        )
        prepared = timed("prepare_body", lambda: prepare_body("recognition", request))
        timed("encode_body", lambda: encode_body(prepared))
        rows["raw_bytes"] = len(raw)
        rows["base64_chars"] = len(b64)
        rows["sealed_chars"] = len(sealed["ciphertext"])
        out[label] = rows
    return out


def memory_probe(bench, raw):
    """Peak Python heap (tracemalloc) for one enqueue and one dispatch+finish."""
    uid = bench.user()
    body = recognition(raw)
    bench.scenario = "memory"
    tracemalloc.start()
    tracemalloc.reset_peak()
    base = tracemalloc.get_traced_memory()[0]
    bench.queue.enqueue(body, "recognition", uid, str(body.operation_id), raw)
    enqueue_peak = tracemalloc.get_traced_memory()[1] - base
    tracemalloc.reset_peak()
    base = tracemalloc.get_traced_memory()[0]
    Worker(bench.queue, FakeProvider(), "mem").run_one()
    worker_peak = tracemalloc.get_traced_memory()[1] - base
    tracemalloc.stop()
    return {
        "enqueue_peak_mib": enqueue_peak / 2**20,
        "worker_run_one_peak_mib": worker_peak / 2**20,
    }


def wal_lsn(engine):
    with engine.connect() as db:
        return db.execute(text("SELECT pg_current_wal_lsn()")).scalar()


def wal_bytes(engine, start, end):
    with engine.connect() as db:
        return int(
            db.execute(
                text("SELECT pg_wal_lsn_diff(:end, :start)"),
                {"start": start, "end": end},
            ).scalar()
        )


def refusal_probe(bench, images, repeat=10):
    """Refused enqueues (rate limit, stopped dispatch): latency + WAL per request.

    Also an accepted reference. Runs last because it stops dispatch.
    """
    out = {}
    cfg = bench.cfg
    for label in ("1MB", "near_max"):
        raw = images[label]
        uid = bench.user()
        bench.scenario = "accepted_" + label
        bodies = [recognition(raw) for _ in range(repeat)]
        start = wal_lsn(bench.engine)
        for body in bodies:
            bench.queue.enqueue(body, "recognition", uid, str(body.operation_id), raw)
        out["accepted_" + label] = {
            "wal_bytes_per_req": wal_bytes(bench.engine, start, wal_lsn(bench.engine))
            / repeat
        }
        bench.scenario = "refused_rate_" + label
        limit = cfg.ai_creates_per_minute
        cfg.ai_creates_per_minute = 1
        bodies = [recognition(raw) for _ in range(repeat)]
        start = wal_lsn(bench.engine)
        for body in bodies:
            try:
                bench.queue.enqueue(
                    body, "recognition", uid, str(body.operation_id), raw
                )
                raise AssertionError("rate limit not enforced")
            except Exception as exc:
                assert getattr(exc, "code", None) == "rate_limited", exc
        out["refused_rate_" + label] = {
            "wal_bytes_per_req": wal_bytes(bench.engine, start, wal_lsn(bench.engine))
            / repeat
        }
        cfg.ai_creates_per_minute = limit
    stop_dispatch(bench.engine)
    for label in ("1MB", "near_max"):
        raw = images[label]
        uid = bench.user()
        bench.scenario = "refused_stopped_" + label
        bodies = [recognition(raw) for _ in range(repeat)]
        start = wal_lsn(bench.engine)
        for body in bodies:
            try:
                bench.queue.enqueue(
                    body, "recognition", uid, str(body.operation_id), raw
                )
                raise AssertionError("stop not enforced")
            except Exception as exc:
                assert getattr(exc, "code", None) == "dispatch_disabled", exc
        out["refused_stopped_" + label] = {
            "wal_bytes_per_req": wal_bytes(bench.engine, start, wal_lsn(bench.engine))
            / repeat
        }
    return out


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--label", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--seq", type=int, default=20)
    parser.add_argument("--users", type=int, default=20)
    parser.add_argument("--per-user", type=int, default=4)
    args = parser.parse_args()
    url = os.environ["QINGSHI_PERF_DATABASE"]
    if "127.0.0.1" not in url and "localhost" not in url:
        raise SystemExit("isolated local PostgreSQL only")

    images = {
        "350KB": jpeg(350_000, seed=1),
        "1MB": jpeg(1_000_000, seed=2),
        # Schema bound: base64 <= 6 MiB, i.e. raw <= 4.5 MiB, side <= 1280.
        "near_max": jpeg(4_600_000, seed=3),
    }
    result = {"label": args.label, "images": {k: len(v) for k, v in images.items()}}
    result["cpu_probe_ms"] = cpu_probe(images, 15)

    bench = Bench(url)
    try:
        # 1) single user, sequential submit then sequential drain, per image size.
        for label, raw in images.items():
            bench.scenario = "seq_" + label
            uid = bench.user()
            bodies = [recognition(raw) for _ in range(args.seq)]
            for body in bodies:
                bench.queue.enqueue(
                    body, "recognition", uid, str(body.operation_id), raw
                )
            worker = Worker(bench.queue, FakeProvider(), "seq-" + label)
            assert bench.drain(worker, args.seq, time.time() + 120) == args.seq
        # 2) same operation_id replayed by 20 threads.
        bench.scenario = "dup_op_1MB"
        uid = bench.user()
        body = recognition(images["1MB"])

        def replay(_):
            return bench.queue.enqueue(
                body, "recognition", uid, str(body.operation_id), images["1MB"]
            )

        with ThreadPoolExecutor(20) as pool:
            ids = {r["request_id"] for r in pool.map(replay, range(20))}
        assert len(ids) == 1
        conflict = recognition(images["350KB"], op=str(body.operation_id))
        try:
            bench.queue.enqueue(
                conflict, "recognition", uid, str(body.operation_id), images["350KB"]
            )
            raise AssertionError("conflict accepted")
        except Exception as exc:  # Fault 409
            assert getattr(exc, "code", None) == "idempotency_conflict", exc
        Worker(bench.queue, FakeProvider(), "dup").run_one()
        # 3) heartbeat while a lease is held.
        bench.scenario = "heartbeat"
        uid = bench.user()
        hb = recognition(images["350KB"])
        bench.queue.enqueue(
            hb, "recognition", uid, str(hb.operation_id), images["350KB"]
        )
        claim = bench.queue.claim("hb")
        assert bench.queue.dispatch(*claim, "hb")
        for _ in range(30):
            assert bench.queue.heartbeat(*claim, "hb")
        assert bench.queue.finish(
            *claim, "hb", raw=FakeProvider().execute("recognition", {})
        )
        # 4) 20 users concurrently submit mixed work while 1 or 2 workers drain.
        for workers in (1, 2):
            bench.scenario = f"mixed_{args.users}u_{workers}w"
            users = [bench.user() for _ in range(args.users)]
            plans = [
                [
                    (recognition(images["1MB"]), "recognition")
                    if i % 2 == 0
                    else (recipe(), "recipe")
                    for i in range(args.per_user)
                ]
                for _ in users
            ]
            total = args.users * args.per_user
            submitted = threading.Event()
            start = time.perf_counter()
            submit_end = []

            def submit(index):
                for body, kind in plans[index]:
                    bench.queue.enqueue(
                        body,
                        kind,
                        users[index],
                        str(body.operation_id),
                        images["1MB"] if kind == "recognition" else None,
                    )

            def work(n):
                w = Worker(bench.queue, FakeProvider(), f"mix{workers}-{n}")
                done = 0
                deadline = time.time() + 300
                while time.time() < deadline:
                    if w.run_one():
                        done += 1
                        continue
                    if submitted.is_set() and bench.count_requests(state="queued") == 0:
                        return done
                    time.sleep(0.002)
                return done

            with ThreadPoolExecutor(args.users + workers) as pool:
                worker_futures = [pool.submit(work, n) for n in range(workers)]
                list(pool.map(submit, range(args.users)))
                submit_end.append(time.perf_counter())
                submitted.set()
                completed = sum(f.result() for f in worker_futures)
            end = time.perf_counter()
            assert completed == total, (completed, total)
            result.setdefault("throughput", {})[bench.scenario] = {
                "tasks": total,
                "submit_wall_s": submit_end[0] - start,
                "submit_per_s": total / (submit_end[0] - start),
                "end_to_end_wall_s": end - start,
                "completed_per_s": total / (end - start),
            }
        result["memory_near_max"] = memory_probe(bench, images["near_max"])
        result["refused"] = refusal_probe(bench, images)
        result["ops"] = summarize(bench.metrics)
    finally:
        bench.close()
    Path(args.out).write_text(json.dumps(result, ensure_ascii=False, indent=1))
    print(
        json.dumps({"label": args.label, "throughput": result["throughput"]}, indent=1)
    )


if __name__ == "__main__":
    main()
