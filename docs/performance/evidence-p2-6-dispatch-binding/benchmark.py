"""Profile real queue entry points with SQLAlchemy events and PostgreSQL counters."""

import json
import logging
import math
import os
import platform
from collections import Counter, defaultdict
from contextlib import contextmanager
from pathlib import Path
from statistics import mean
from subprocess import check_output
from sys import argv
from tempfile import TemporaryDirectory
from time import perf_counter_ns
from unittest.mock import patch
from uuid import uuid4

import psycopg
import sqlalchemy
from sqlalchemy import event
from sqlalchemy.orm import Session

import app.queue as queue_module
from app.db import AIRequest
from app.gateway_provider import FakeProvider
from app.worker import MAINTENANCE_BATCH_SIZE, Worker, run_worker
from lab import Synthetic, database_url


class Probe:
    def __init__(self, *engines):
        self.frames = []
        self.samples = defaultdict(list)
        self.keep = False
        for engine in engines:
            event.listen(engine, "begin", self.on_begin)
            event.listen(engine, "before_cursor_execute", self.before_sql)
            event.listen(engine, "after_cursor_execute", self.after_sql)

    def on_begin(self, _conn):
        for _, sample, _ in self.frames:
            sample["transactions"] += 1

    def before_sql(self, _conn, _cursor, statement, _params, context, _many):
        if self.frames:
            context.p26_identity = "pg_catalog.pg_control_system()" in statement
            context.p26_start = perf_counter_ns()

    def after_sql(self, _conn, _cursor, _statement, _params, context, _many):
        if self.frames:
            duration = perf_counter_ns() - context.p26_start
            for _, sample, _ in self.frames:
                sample["sql"] += 1
                if context.p26_identity:
                    sample["identity_ns"].append(duration)

    def record_binding(self, fn):
        def wrapped(*args, **kwargs):
            for _, sample, _ in self.frames:
                sample["binding_checks"] += 1
            return fn(*args, **kwargs)

        return wrapped

    def begin(self, name):
        sample = {"transactions": 0, "sql": 0, "binding_checks": 0, "identity_ns": []}
        self.frames.append((name, sample, perf_counter_ns()))

    def end(self):
        end = perf_counter_ns()
        name, sample, start = self.frames.pop()
        sample["wall_ns"] = end - start
        if self.keep:
            self.samples[name].append(sample)

    def call(self, name, fn, *args, **kwargs):
        self.begin(name)
        try:
            return fn(*args, **kwargs)
        finally:
            self.end()

    def wrap(self, name, fn):
        def wrapped(*args, **kwargs):
            return self.call(name, fn, *args, **kwargs)

        return wrapped


class Ticks:
    """Let run_worker execute its real loop while the test supplies the tick clock."""

    def __init__(self, count, tick, advance):
        self.count = count
        self.index = 0
        self.tick = tick
        self.advance = advance

    def is_set(self):
        return self.index >= self.count

    def wait(self, _interval):
        self.tick.end()
        self.index += 1
        if not self.is_set():
            self.advance(self.index)

    def run(self, worker):
        self.advance(self.index)
        run_worker(worker, self, monotonic=lambda: 0.0)


def server_identity_stats(url):
    with psycopg.connect(
        host=url.query["host"],
        port=url.query["port"],
        dbname=url.database,
        user=url.username,
    ) as conn:
        return conn.execute(
            "SELECT coalesce(sum(calls), 0)::bigint, "
            "coalesce(sum(total_exec_time), 0) "
            "FROM pg_stat_statements "
            "WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database()) "
            "AND toplevel AND query LIKE 'SELECT c.system_identifier::text %'"
        ).fetchone()


@contextmanager
def cohort(name, url, probe, server):
    before_calls, before_ms = server_identity_stats(url)
    probe.keep = True
    try:
        yield
    finally:
        probe.keep = False
    calls, ms = server_identity_stats(url)
    calls, ms = calls - before_calls, ms - before_ms
    assert calls == sum(len(row["identity_ns"]) for row in probe.samples[name])
    server[name] = {
        "calls": calls,
        "exec_total_ms": ms,
        "exec_mean_ms": ms / calls if calls else None,
    }


def frequencies(values):
    return dict(sorted(Counter(values).items()))


def latency(values):
    if not values:
        return None
    ordered = sorted(values)
    return {
        "mean_ms": mean(ordered) / 1e6,
        "p50_ms": ordered[math.ceil(len(ordered) * 0.50) - 1] / 1e6,
        "p95_ms": ordered[math.ceil(len(ordered) * 0.95) - 1] / 1e6,
    }


def summarize(samples):
    walls = [row["wall_ns"] for row in samples]
    identity = [ns for row in samples for ns in row["identity_ns"]]
    return {
        "n": len(samples),
        "transactions_per_sample": frequencies(
            [row["transactions"] for row in samples]
        ),
        "binding_checks_per_sample": frequencies(
            [row["binding_checks"] for row in samples]
        ),
        "sql_per_sample": frequencies([row["sql"] for row in samples]),
        "identity_sql_per_sample": frequencies(
            [len(row["identity_ns"]) for row in samples]
        ),
        "wall": latency(walls),
        "client_identity_sql": latency(identity),
        "identity_pct_of_wall": 100 * sum(identity) / sum(walls),
    }


def benchmark(app, queue):
    provider = FakeProvider()
    worker = Worker(queue, provider, "p26-worker")
    probe = Probe(app.app.state.engine, queue.engine)
    server = {}
    for method in (
        "work_flags",
        "check_dispatch",
        "claim",
        "prepare_dispatch",
        "dispatch",
        "heartbeat",
        "finish",
        "recover_leases",
        "recover_and_clean",
    ):
        original = getattr(queue, method)

        def wrap_queue(*args, original=original, method=method, **kwargs):
            label = method
            if method == "check_dispatch":
                label = "check_before_send" if args else "check_before_claim"
            return probe.call(label, original, *args, **kwargs)

        setattr(queue, method, wrap_queue)
    original_enqueue = app.api_queue.enqueue
    app.api_queue.enqueue = probe.wrap("enqueue_queue", original_enqueue)
    logging.disable(logging.CRITICAL)

    submitted = []

    def enqueue_one():
        if len(submitted) and len(submitted) % 50 == 0:
            app.now[0] += 61
        submitted.append(app.submit())

    with patch.object(
        queue_module,
        "require_binding",
        probe.record_binding(queue_module.require_binding),
    ):
        for name, count, busy in (("idle_tick", 500, False), ("busy_tick", 200, True)):
            # Separate the startup sweep from steady-state ticks while using run_worker.
            before = None

            def advance(index):
                nonlocal before
                if index == 20:
                    before = server_identity_stats(app.url)
                    probe.keep = True
                if busy:
                    probe.call("enqueue_http", enqueue_one)
                probe.begin(name)

            Ticks(count + 20, probe, advance).run(worker)
            probe.keep = False
            after = server_identity_stats(app.url)
            calls, elapsed = after[0] - before[0], after[1] - before[1]
            scope = [name, "enqueue_http"] if busy else [name]
            assert calls == sum(
                len(row["identity_ns"]) for path in scope for row in probe.samples[path]
            )
            server["busy_tick_plus_enqueue" if busy else name] = {
                "calls": calls,
                "exec_total_ms": elapsed,
                "exec_mean_ms": elapsed / calls if calls else None,
            }
        assert provider.calls == len(submitted) == 220
        with Session(queue.engine) as db:
            assert all(db.get(AIRequest, rid).state == "succeeded" for rid in submitted)

        op = str(uuid4())
        rid = app.submit(op)
        for _ in range(20):
            assert app.submit(op) == rid
        app.api_queue.enqueue = probe.wrap("replay_queue", original_enqueue)
        with cohort("replay_http", app.url, probe, server):
            for _ in range(100):
                assert probe.call("replay_http", app.submit, op) == rid
        app.api_queue.enqueue = original_enqueue

        claimed = queue.claim(worker.id)
        assert claimed and claimed[0] == rid
        assert queue.dispatch(*claimed, worker.id)
        for _ in range(20):
            app.now[0] += 1
            assert queue.heartbeat(*claimed, worker.id)
        with cohort("heartbeat", app.url, probe, server):
            for _ in range(200):
                app.now[0] += 1
                assert queue.heartbeat(*claimed, worker.id)
        assert all(row["sql"] == 4 for row in probe.samples["heartbeat"])
        with Session(queue.engine) as db:
            assert (
                db.get(AIRequest, rid).lease_until
                == app.now[0] + app.config.lease_seconds
            )
        raw = FakeProvider().execute("recipe", {})
        assert queue.finish(*claimed, worker.id, raw=raw)

        def single_startup_tick():
            ticks = Ticks(1, probe, lambda _: probe.begin("idle_tick_with_cleanup"))
            ticks.run(worker)

        for _ in range(20):
            single_startup_tick()
        with cohort("idle_tick_with_cleanup", app.url, probe, server):
            for _ in range(100):
                single_startup_tick()

        recover = app.submit()

        def expire_claim():
            claim = queue.claim(worker.id)
            assert claim and claim[0] == recover
            app.now[0] += app.config.lease_seconds + 1

        for _ in range(20):
            expire_claim()
            assert queue.recover_leases(limit=MAINTENANCE_BATCH_SIZE) == (True, False)
        before_calls, before_ms = server_identity_stats(app.url)
        for _ in range(50):
            expire_claim()
            probe.keep = True
            assert queue.recover_leases(limit=MAINTENANCE_BATCH_SIZE) == (True, False)
            probe.keep = False
        calls, elapsed = server_identity_stats(app.url)
        # Each untimed expired-claim setup independently checks identity once.
        server["recover_leases_plus_claim_setup"] = {
            "calls": calls - before_calls,
            "exec_total_ms": elapsed - before_ms,
            "exec_mean_ms": (elapsed - before_ms) / (calls - before_calls),
        }
        assert calls - before_calls == 100

    return probe.samples, server


def main(output):
    url = database_url("p26_bench")
    with TemporaryDirectory(dir=os.environ["P26_LAB"]) as tmp:
        app = Synthetic(url, Path(tmp))
        queue = app.worker_queue()
        try:
            with queue.engine.connect() as conn:
                version = conn.exec_driver_sql("SELECT version()").scalar_one()
            samples, server = benchmark(app, queue)
        finally:
            queue.engine.dispose()
            app.close()
    results = {
        "sha": check_output(["git", "rev-parse", "HEAD"], text=True).strip(),
        "postgresql": version,
        "host": f"{platform.system()} {platform.release()} {platform.machine()}",
        "python": platform.python_version(),
        "sqlalchemy": sqlalchemy.__version__,
        "psycopg": psycopg.__version__,
        "summary": {name: summarize(rows) for name, rows in samples.items()},
        "server_identity_sql": server,
        "samples": samples,
    }
    Path(output).write_text(json.dumps(results, separators=(",", ":")) + "\n")
    print(
        json.dumps(
            {key: value for key, value in results.items() if key != "samples"}, indent=2
        )
    )


if __name__ == "__main__":
    main(argv[1])
