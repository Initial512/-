"""Run the unmodified API under Uvicorn with read-only probes.

Started by measure_photo_upload.py from the backend/ directory of the tree under
test. Settings come from the environment exactly as in production
(pydantic Settings); Uvicorn gets the production flags (--no-access-log,
--proxy-headers) with 127.0.0.1 as the only trusted proxy, so X-Forwarded-For
chooses the peer address the same way Caddy's does. HTTP stays on h11 because
the lock file has neither httptools nor uvloop.

    python serve.py PORT PROBE_FILE

Probes only observe; no request takes a different path:
  * RequestLimits.admit is wrapped to record the in-flight photo count after
    each admission and which bucket refused a request.
  * The SQLAlchemy pool's _do_get is wrapped to time checkouts that started with
    every connection already lent out.
  * An event-loop task reads the AnyIO default thread limiter every 1 ms.
Every 100 ms one JSON line with the maxima of that interval and the process
CPU time so far (time.process_time) is appended to PROBE_FILE.
"""

import asyncio
import json
import sys
import threading
import time
from collections import Counter

import anyio.to_thread
import uvicorn

from app import main as api
from app.config import Settings

INTERVAL = 0.1


class Probe:
    def __init__(self, path):
        self.file = open(path, "a", buffering=1)
        self.lock = threading.Lock()
        self.fresh()

    def fresh(self):
        self.bucket = {
            "photo_inflight": 0,
            "photo_account_inflight": 0,
            "rejected": Counter(),
            "pool_out": 0,
            "pool_overflow": 0,
            "pool_waits_ms": [],
            "threads_busy": 0,
            "threads_waiting": 0,
        }

    def high(self, key, value):
        with self.lock:
            if value > self.bucket[key]:
                self.bucket[key] = value

    def flush(self):
        with self.lock:
            bucket, _ = self.bucket, self.fresh()
        bucket["t"] = round(time.time(), 3)
        bucket["cpu_s"] = round(time.process_time(), 4)
        bucket["rejected"] = dict(bucket["rejected"])
        self.file.write(json.dumps(bucket, separators=(",", ":")) + "\n")


def install(probe):
    original = api.RequestLimits.admit

    def admit(self, *buckets):
        admitted = original(self, *buckets)
        if admitted:
            route = self.active.get(("photo", None), 0)
            account = max(
                (n for (group, owner), n in self.active.items()
                 if group == "photo" and owner is not None),
                default=0,
            )
            probe.high("photo_inflight", route)
            probe.high("photo_account_inflight", account)
        else:
            for key, limit in buckets:
                if self.active[key] >= limit:
                    kind = key[0]
                    if kind not in ("peer", "preauth"):
                        kind += ":route" if key[1] is None else ":account"
                    with probe.lock:
                        probe.bucket["rejected"][kind] += 1
                    break
        return admitted

    api.RequestLimits.admit = admit


def install_pool(probe, engine):
    pool = engine.pool
    capacity = pool.size() + pool._max_overflow
    original = pool._do_get

    def timed():
        full = pool.checkedout() >= capacity
        started = time.perf_counter()
        try:
            return original()
        finally:
            if full:
                with probe.lock:
                    probe.bucket["pool_waits_ms"].append(
                        round((time.perf_counter() - started) * 1000, 2)
                    )
            probe.high("pool_out", pool.checkedout())
            probe.high("pool_overflow", max(0, pool.overflow()))

    pool._do_get = timed


async def sample_threads(probe, server):
    limiter = anyio.to_thread.current_default_thread_limiter()
    probe.total_threads = limiter.total_tokens
    while not server.should_exit:
        stats = limiter.statistics()
        probe.high("threads_busy", stats.borrowed_tokens)
        probe.high("threads_waiting", stats.tasks_waiting)
        await asyncio.sleep(0.001)


def writer(probe, stop):
    while not stop.wait(INTERVAL):
        probe.flush()
    probe.flush()


async def main(port, probe_path):
    probe = Probe(probe_path)
    install(probe)
    cfg = Settings()
    app = api.create_app(cfg)
    install_pool(probe, app.state.engine)
    config = uvicorn.Config(
        app,
        host="127.0.0.1",
        port=port,
        proxy_headers=True,
        forwarded_allow_ips="127.0.0.1",
        access_log=False,
    )
    server = uvicorn.Server(config)
    stop = threading.Event()
    thread = threading.Thread(target=writer, args=(probe, stop), daemon=True)
    thread.start()
    sampler = asyncio.create_task(sample_threads(probe, server))
    try:
        await server.serve()
    finally:
        sampler.cancel()
        stop.set()
        thread.join(2)


if __name__ == "__main__":
    asyncio.run(main(int(sys.argv[1]), sys.argv[2]))
