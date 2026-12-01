"""P1-2 / P1-8: same-egress admission and API connection-pool waits over real HTTP.

The API runs in this process under Uvicorn on 127.0.0.1 with forwarded headers
trusted only from 127.0.0.1, so X-Forwarded-For chooses the egress address the
same way the production proxy does. PROVIDER=mock, no worker runs, no provider
is called. Every account is registered from its own TEST-NET-3 address through
the ASGI test client, so setup never touches the measured egress addresses.

Usage (from the backend/ directory of the tree under test):
    python measure_admission.py DATABASE_URL LABEL > result.json

Variant settings come from the environment (pydantic Settings), so the same
script measures the baseline and every candidate configuration.
"""

import asyncio
import json
import math
import os
import selectors
import socket
import sys
import tempfile
import threading
import time
from collections import Counter
from pathlib import Path
from uuid import uuid4

import anyio.to_thread
import psycopg
import uvicorn
from fastapi.testclient import TestClient
from sqlalchemy.engine import make_url

from app import main as api
from app.ai_admin import configure_synthetic
from app.auth_schemas import CURRENT_AGREEMENTS
from app.config import Settings
from app.main import create_app
from app.provider import BUNDLE
from app.sync_schemas import HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION

PASSWORD = "Synthetic-bench-password-123"
DEVICE = "bench-device"
ROUNDS = int(os.getenv("BENCH_ROUNDS", "5"))
ACCOUNTS = int(os.getenv("BENCH_ACCOUNTS", "320"))
SAME = "198.51.100.7"
SLOW = 8  # uploads from the same egress that are still sending their body
SCENARIOS = [
    # (route, egress, sizes); "slow" adds SLOW unfinished uploads on the same egress
    ("pull", "same", (8, 16, 32, 64)),
    ("pull", "slow", (8, 16, 32)),
    ("pull", "spread", (16, 32, 64, 128)),
    ("recipe", "same", (8, 16, 32, 64)),
    ("recipe", "spread", (16, 32, 64)),
]

REJECTED_BY = Counter()
_admit = api.RequestLimits.admit


def _attributed_admit(self, *buckets):
    """Record which bucket refused. Admission runs on the server loop thread."""
    if _admit(self, *buckets):
        return True
    for key, limit in buckets:
        if self.active[key] >= limit:
            kind = key[0]
            if kind not in ("peer", "preauth"):
                kind += ":route" if key[1] is None else ":account"
            REJECTED_BY[kind] += 1
            break
    return False


api.RequestLimits.admit = _attributed_admit


def nearest_rank(values, q):
    if not values:
        return None
    ordered = sorted(values)
    return round(ordered[max(0, math.ceil(q * len(ordered)) - 1)], 1)


def spread(values):
    return {
        "p50": nearest_rank(values, 0.50),
        "p95": nearest_rank(values, 0.95),
        "max": nearest_rank(values, 1.0),
    }


class PoolProbe:
    """Times every pool checkout and notes whether the pool was full on entry."""

    def __init__(self, engine):
        self.pool = engine.pool
        self.capacity = self.pool.size() + self.pool._max_overflow
        self.records = []
        self.max_out = 0
        original = self.pool._do_get

        def timed():
            full = self.pool.checkedout() >= self.capacity
            started = time.perf_counter()
            try:
                return original()
            finally:
                self.records.append((full, (time.perf_counter() - started) * 1000))
                self.max_out = max(self.max_out, self.pool.checkedout())

        self.pool._do_get = timed

    def reset(self):
        self.records, self.max_out = [], self.pool.checkedout()

    def summary(self):
        waited = [round(ms, 2) for full, ms in self.records if full]
        return {
            "checkouts": len(self.records),
            "waited_for_return": len(waited),
            "wait_ms": spread(waited),
            "max_checked_out": self.max_out,
            "waits_ms": waited,
        }


class PgProbe(threading.Thread):
    """Samples client backends of the measured database every 2 ms."""

    def __init__(self, url):
        super().__init__(daemon=True)
        parsed = make_url(url)
        self.conninfo = dict(
            host=parsed.query["host"],
            port=parsed.query.get("port", "5432"),
            user=parsed.username,
            dbname=parsed.database,
        )
        self.measuring = threading.Event()
        self.stopped = threading.Event()
        self.reset()

    def reset(self):
        self.max = {"backends": 0, "active": 0, "lock_waits": 0}

    def run(self):
        with psycopg.connect(**self.conninfo, autocommit=True) as conn:
            while not self.stopped.is_set():
                if not self.measuring.wait(0.05):
                    continue
                row = conn.execute(
                    "SELECT count(*), count(*) FILTER (WHERE state = 'active'),"
                    " count(*) FILTER (WHERE wait_event_type = 'Lock')"
                    " FROM pg_stat_activity WHERE datname = current_database()"
                    " AND backend_type = 'client backend' AND pid <> pg_backend_pid()"
                ).fetchone()
                for key, value in zip(self.max, row):
                    self.max[key] = max(self.max[key], value)
                time.sleep(0.002)


class Server:
    def __init__(self, app):
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.sock.bind(("127.0.0.1", 0))
        self.port = self.sock.getsockname()[1]
        config = uvicorn.Config(
            app,
            proxy_headers=True,
            forwarded_allow_ips="127.0.0.1",
            log_level="warning",
            access_log=False,
            backlog=2048,
            timeout_keep_alive=60,
        )
        self.server = uvicorn.Server(config)
        self.loop = asyncio.new_event_loop()
        self.thread = threading.Thread(target=self._run, daemon=True)
        self.threads = {"total": None, "max_busy": 0, "max_waiting": 0}
        self.sampling = threading.Event()

    def _run(self):
        asyncio.set_event_loop(self.loop)
        self.loop.run_until_complete(self.server.serve(sockets=[self.sock]))

    def start(self):
        self.thread.start()
        deadline = time.monotonic() + 10
        while not self.server.started:
            if time.monotonic() > deadline:
                raise RuntimeError("uvicorn did not start")
            time.sleep(0.01)
        asyncio.run_coroutine_threadsafe(self._sample_threads(), self.loop)

    async def _sample_threads(self):
        limiter = anyio.to_thread.current_default_thread_limiter()
        self.threads["total"] = limiter.total_tokens
        while not self.server.should_exit:
            if self.sampling.is_set():
                stats = limiter.statistics()
                self.threads["max_busy"] = max(
                    self.threads["max_busy"], stats.borrowed_tokens
                )
                self.threads["max_waiting"] = max(
                    self.threads["max_waiting"], stats.tasks_waiting
                )
            await asyncio.sleep(0.001)

    def reset(self):
        self.threads["max_busy"] = self.threads["max_waiting"] = 0

    def stop(self):
        self.server.should_exit = True
        self.thread.join(10)


def setup_accounts(app, count):
    engine = app.state.engine
    accounts = []
    for index in range(count):
        peer = (f"203.0.113.{index % 250 + 1}", 40000 + index // 250)
        client = TestClient(app, client=peer)
        email = f"bench-{index}-{uuid4().hex[:8]}@example.com"
        registered = client.post(
            "/v1/auth/register",
            json={
                "email": email,
                "password": PASSWORD,
                "agreements": CURRENT_AGREEMENTS.model_dump(),
            },
        )
        assert registered.status_code == 201, registered.text
        tokens = registered.json()
        auth = {"Authorization": "Bearer " + tokens["access_token"]}
        user_id = client.get("/v1/me", headers=auth).json()["id"]
        configure_synthetic(engine, user_id, global_limit=10**15, user_limit=10**12)
        if index == 0:
            app.state.queue.authorize_empty()
        consent = client.post(
            "/v1/sync/consent",
            json={
                "device_id": DEVICE,
                "privacy_version": HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION,
            },
            headers=auth,
        )
        assert consent.status_code == 200, consent.text
        accounts.append(auth)
    return accounts


def build(route, auth, egress):
    """One pre-encoded HTTP/1.1 request; Connection: close marks its end."""
    headers = {**auth, "X-Forwarded-For": egress}
    if route == "pull":
        path = "/v1/sync/pull"
        body = {"device_id": DEVICE, "cursor": 0, "limit": 500, "generation": 1}
    else:
        path = "/v1/ai/recipe-recommendations"
        op = str(uuid4())
        body = {
            "operation_id": op,
            "consent_version": "recipe-send-v2",
            "catalog_version": BUNDLE["catalog_version"],
            "question": "晚饭吃什么",
        }
        headers["Idempotency-Key"] = op
    raw = json.dumps(body).encode()
    head = [f"POST {path} HTTP/1.1", "Host: 127.0.0.1", "Connection: close",
            "Content-Type: application/json", f"Content-Length: {len(raw)}"]
    head += [f"{name}: {value}" for name, value in headers.items()]
    return ("\r\n".join(head) + "\r\n\r\n").encode() + raw


def parse(data):
    head, _, body = data.partition(b"\r\n\r\n")
    lines = head.decode("latin-1").split("\r\n")
    status = int(lines[0].split()[1]) if lines and lines[0] else 0
    fields = dict(
        (name.strip().lower(), value.strip())
        for name, _, value in (line.partition(":") for line in lines[1:])
    )
    code = None
    if status >= 400:
        try:
            code = json.loads(body)["error"]["code"]
        except (ValueError, KeyError, TypeError):
            code = "unparsed"
    return status, code, fields.get("retry-after")


def connect(port):
    sock = socket.create_connection(("127.0.0.1", port))
    sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
    return sock


def read_all(socks, started):
    selector = selectors.DefaultSelector()
    chunks, finished = {sock: [] for sock in socks}, {}
    for sock in socks:
        selector.register(sock, selectors.EVENT_READ)
    deadline = time.monotonic() + 120
    while len(finished) < len(socks) and time.monotonic() < deadline:
        for key, _ in selector.select(timeout=1):
            sock = key.fileobj
            try:
                data = sock.recv(65536)
            except ConnectionError:
                data = b""
            if data:
                chunks[sock].append(data)
                continue
            finished[sock] = time.perf_counter()
            selector.unregister(sock)
    selector.close()
    records = []
    for sock in socks:
        sock.close()
        status, code, retry_after = parse(b"".join(chunks[sock]))
        end = finished.get(sock)
        if end is None:
            status, code = 0, "client_timeout"
        records.append({
            "status": status,
            "code": code,
            "retry_after": retry_after,
            "ms": round(((end or time.perf_counter()) - started[sock]) * 1000, 2),
        })
    return records


def burst(port, requests, slow=()):
    """Open every connection first, then write all requests back to back.

    ``slow`` requests send all but the last bytes of their body first and keep
    their admission slots until the measured burst has been answered.
    """
    held = [connect(port) for _ in slow]
    for sock, payload in zip(held, slow):
        sock.sendall(payload[:-8])
    socks = [connect(port) for _ in requests]
    time.sleep(0.05)  # let the server accept every connection
    started = {}
    for sock, payload in zip(socks, requests):
        started[sock] = time.perf_counter()
        sock.sendall(payload)
    records = read_all(socks, started)
    slow_started = {}
    for sock, payload in zip(held, slow):
        slow_started[sock] = time.perf_counter()
        sock.sendall(payload[-8:])
    return records, read_all(held, slow_started)


def outcome(record):
    if 0 < record["status"] < 400:
        return str(record["status"])
    return f"{record['status']} {record['code']} retry_after={record['retry_after']}"


def measure(server, pool, pg, accounts):
    results = []
    cursor = 0
    for route, egress, sizes in SCENARIOS:
        for size in sizes:
            rounds = []
            for round_index in range(ROUNDS + 1):
                if route == "recipe":
                    chosen = [accounts[(cursor + i) % len(accounts)] for i in range(size)]
                    cursor += size
                else:
                    chosen = accounts[:size]
                requests = [
                    build(route, auth,
                          f"198.51.100.{20 + i // 8}" if egress == "spread" else SAME)
                    for i, auth in enumerate(chosen)
                ]
                slow = [build("pull", auth, SAME) for auth in accounts[-SLOW:]] \
                    if egress == "slow" else []
                while pool.pool.checkedout():
                    time.sleep(0.01)
                pool.reset()
                pg.reset()
                server.reset()
                REJECTED_BY.clear()
                pg.measuring.set()
                server.sampling.set()
                records, held = burst(server.port, requests, slow)
                time.sleep(0.02)
                pg.measuring.clear()
                server.sampling.clear()
                if round_index == 0:
                    continue  # warm-up round, discarded
                rounds.append({
                    "outcomes": dict(Counter(map(outcome, records))),
                    "rejected_by": dict(REJECTED_BY),
                    "slow_outcomes": dict(Counter(map(outcome, held))),
                    "latency_ms": spread([r["ms"] for r in records]),
                    "pool": pool.summary(),
                    "threads": dict(server.threads),
                    "postgres": dict(pg.max),
                    "records": records,
                })
            every = [r for round_ in rounds for r in round_["records"]]
            accepted = [r["ms"] for r in every if 0 < r["status"] < 400]
            results.append({
                "route": route,
                "egress": egress,
                "concurrent": size,
                "rounds": ROUNDS,
                "requests": len(every),
                "outcomes": dict(Counter(map(outcome, every))),
                "rejected_by": dict(sum(
                    (Counter(r["rejected_by"]) for r in rounds), Counter())),
                "slow_outcomes": dict(sum(
                    (Counter(r["slow_outcomes"]) for r in rounds), Counter())),
                "latency_ms": spread([r["ms"] for r in every]),
                "accepted_latency_ms": spread(accepted),
                "pool_waited_for_return": sum(
                    r["pool"]["waited_for_return"] for r in rounds),
                "pool_wait_ms": spread([
                    ms for r in rounds for ms in r["pool"]["waits_ms"]]),
                "max_checked_out": max(r["pool"]["max_checked_out"] for r in rounds),
                "max_threads_busy": max(r["threads"]["max_busy"] for r in rounds),
                "max_threads_waiting": max(r["threads"]["max_waiting"] for r in rounds),
                "max_pg_backends": max(r["postgres"]["backends"] for r in rounds),
                "max_pg_active": max(r["postgres"]["active"] for r in rounds),
                "max_pg_lock_waits": max(r["postgres"]["lock_waits"] for r in rounds),
                "per_round": rounds,
            })
    return results


def main():
    url, label = sys.argv[1], sys.argv[2]
    lab = Path(tempfile.mkdtemp(prefix="p12p18-"))
    marker = lab / "dispatch-epoch"
    marker.write_text(str(uuid4()))
    key = lab / "health-content-key"
    key.write_bytes(os.urandom(32))
    key.chmod(0o600)
    cfg = Settings(
        environment="test",
        database_url=url,
        auth_pepper="synthetic-bench-rate-pepper-at-least-32",
        dispatch_marker_file=str(marker),
        health_content_key_file=str(key),
        access_ttl_seconds=900,
    )
    app = create_app(cfg)
    accounts = setup_accounts(app, ACCOUNTS)
    pool = PoolProbe(app.state.engine)
    pg = PgProbe(url)
    pg.start()
    server = Server(app)
    server.start()
    try:
        results = measure(server, pool, pg, accounts)
    finally:
        server.stop()
        pg.stopped.set()
        pg.join(5)
    engine_pool = app.state.engine.pool
    settings = {
        name: getattr(cfg, name)
        for name in type(cfg).model_fields
        if name.startswith("db_") or name.endswith("_concurrency")
    }
    json.dump({
        "label": label,
        "settings": settings,
        "pool": {
            "class": type(engine_pool).__name__,
            "size": engine_pool.size(),
            "max_overflow": engine_pool._max_overflow,
            "timeout_s": engine_pool.timeout(),
        },
        "threadpool_tokens": server.threads["total"],
        "rounds": ROUNDS,
        "accounts": ACCOUNTS,
        "results": results,
    }, sys.stdout, ensure_ascii=False, separators=(",", ":"))
    print()


if __name__ == "__main__":
    main()
