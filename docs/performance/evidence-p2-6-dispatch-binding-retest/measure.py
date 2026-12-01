"""Measure production Worker loops against fresh local PostgreSQL databases."""

import json
import logging
import os
import platform
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from contextvars import ContextVar
from datetime import datetime, timezone
from pathlib import Path
from subprocess import check_output
from sys import argv
from tempfile import TemporaryDirectory
from threading import Barrier, BrokenBarrierError, Event, current_thread, local
from time import perf_counter_ns
from unittest.mock import patch

import psycopg
import sqlalchemy
from psycopg import pq
from sqlalchemy import select
from sqlalchemy.engine.interfaces import ExecuteStyle
from sqlalchemy.orm import Session

import app.queue as queue_module
from app.db import AIRequest
from app.gateway_provider import FakeProvider
from app.worker import CLEANUP_INTERVAL_SECONDS, run_workers
from benchmark import Probe, summarize
from lab import Synthetic, database_url
from test_auth import ai, login, register_ai
from test_isolation import connect

WARMUP = 20
TICK_COUNTS = {"idle_tick": 500, "busy_tick": 200, "idle_tick_with_cleanup": 100}
HEARTBEATS = 200


class ConcurrentProbe(Probe):
    """Keep one sample stack per call, including context copied into ASGI threads."""

    def __init__(self, *engines):
        self._frames = ContextVar("sample_frames", default=())
        super().__init__(*engines)

    @property
    def frames(self):
        return self._frames.get()

    @frames.setter
    def frames(self, value):
        self._frames.set(tuple(value))

    def begin(self, name):
        sample = {
            "transactions": 0,
            "sql": 0,
            "executemany_extra_calls": 0,
            "binding_checks": 0,
            "identity_ns": [],
        }
        self.frames += ((name, sample, perf_counter_ns()),)
        return sample

    def after_sql(self, conn, cursor, statement, params, context, many):
        super().after_sql(conn, cursor, statement, params, context, many)
        if context.execute_style is ExecuteStyle.EXECUTEMANY:
            for _, sample, _ in self.frames:
                sample["executemany_extra_calls"] += len(params) - 1

    def end(self):
        end = perf_counter_ns()
        name, sample, start = self.frames[-1]
        self.frames = self.frames[:-1]
        sample["started_ns"] = start
        sample["wall_ns"] = end - start
        if self.keep:
            self.samples[name].append(sample)


class PollRounds:
    """Start each real poll loop round after setup, and omit its idle wait."""

    def __init__(self, probe, path, width, rounds):
        self.probe = probe
        self.path = path
        self.rounds = rounds
        self.thread = local()
        self.stopped = Event()
        self.ready = Barrier(width + 1, timeout=15)
        self.release = Barrier(width + 1, timeout=15)

    def wrap_flags(self, work_flags):
        def wrapped():
            try:
                self.ready.wait()
                self.release.wait()
            except BrokenBarrierError:
                self.stop()
                return False, False
            if self.stopped.is_set():
                return False, False
            sample = self.probe.begin(self.path)
            sample["worker_thread"] = current_thread().name
            sample["round"] = self.index
            return work_flags()

        return wrapped

    @property
    def index(self):
        return getattr(self.thread, "index", 0)

    def is_set(self):
        return self.stopped.is_set() or self.index == self.rounds

    def stop(self):
        self.stopped.set()
        self.ready.abort()
        self.release.abort()

    def end_tick(self):
        self.probe.end()
        self.thread.index = self.index + 1

    def monotonic(self):
        if self.probe.frames:
            if self.path == "busy_tick":
                # After run_one and before checking the cleanup deadline.
                # Only the warmup's first round can do a startup sweep.
                self.end_tick()
            elif self.path == "idle_tick_with_cleanup":
                return (self.index + 1) * CLEANUP_INTERVAL_SECONDS
        return 0.0

    def wait(self, _seconds):
        if self.probe.frames:
            self.end_tick()
        return self.is_set()


def postgres_snapshot(url):
    with connect(url) as conn:
        stats = conn.execute(
            """
            SELECT queryid, query, calls, total_exec_time
            FROM pg_stat_statements
            WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
              AND toplevel AND query NOT LIKE '%FROM pg_stat_statements%'
            """
        )
        return {queryid: (query, calls, ms) for queryid, query, calls, ms in stats}


def classify(query):
    normalized = " ".join(query.lower().split())
    if normalized.startswith("select c.system_identifier::text "):
        return "identity"
    if normalized in {"begin", "commit", "rollback"}:
        return "transaction_control"
    if normalized in {"select 1", "select $1"}:
        return "pre_ping"
    if normalized.startswith("deallocate "):
        return "driver"
    return "application"


def crosscheck(url, before, probe, *paths):
    rows = []
    for queryid, (query, calls, ms) in sorted(postgres_snapshot(url).items()):
        _, prior_calls, prior_ms = before.get(queryid, (query, 0, 0))
        if calls != prior_calls:
            rows.append(
                {
                    "queryid": queryid,
                    "query": query,
                    "category": classify(query),
                    "calls": calls - prior_calls,
                    "exec_total_ms": ms - prior_ms,
                }
            )
    assert all(row["calls"] > 0 for row in rows), rows
    samples = [sample for path in paths for sample in probe.samples[path]]
    client_sql = sum(row["sql"] for row in samples)
    extras = sum(row["executemany_extra_calls"] for row in samples)
    client_identity = sum(len(row["identity_ns"]) for row in samples)
    identity = [row for row in rows if row["category"] == "identity"]
    server_identity = sum(row["calls"] for row in identity)
    server_sql = server_identity + sum(
        row["calls"] for row in rows if row["category"] == "application"
    )
    if (client_sql + extras, client_identity) != (server_sql, server_identity):
        raise AssertionError(
            f"{paths}: client SQL/identity {client_sql}+{extras}/{client_identity}, "
            f"server {server_sql}/{server_identity}; {rows}"
        )
    return {
        "application_paths": paths,
        "client_sql": client_sql,
        "client_executemany_extra_calls": extras,
        "pg_stat_statements_sql": server_sql,
        "client_identity_sql": client_identity,
        "pg_stat_statements_identity_sql": server_identity,
        "pg_stat_statements_identity_exec_total_ms": sum(
            row["exec_total_ms"] for row in identity
        ),
        "statement_deltas": rows,
    }


def wrap_queue(probe, queue):
    for name in (
        "work_flags",
        "claim",
        "prepare_dispatch",
        "dispatch",
        "heartbeat",
        "finish",
        "recover_leases",
        "recover_and_clean",
    ):
        setattr(queue, name, probe.wrap(name, getattr(queue, name)))

    check = queue.check_dispatch

    def wrapped(*args, **kwargs):
        name = "check_before_send" if args else "check_before_claim"
        return probe.call(name, check, *args, **kwargs)

    queue.check_dispatch = wrapped


def per_round_overlap(samples):
    rounds = defaultdict(list)
    for row in samples:
        rounds[row["round"]].append(row)
    overlaps = sum(
        len(rows) > 1
        and max(row["started_ns"] for row in rows)
        < min(row["started_ns"] + row["wall_ns"] for row in rows)
        for rows in rounds.values()
    )
    return {"rounds": len(rounds), "rounds_with_all_samples_overlapping": overlaps}


def measure(app, queue, width):
    probe = ConcurrentProbe(app.app.state.engine, queue.engine)
    # Keep diagnostic warnings while omitting routine logs from measured paths.
    logging.disable(logging.INFO)
    with patch.object(
        queue_module,
        "require_binding",
        probe.record_binding(queue_module.require_binding),
    ):
        return measure_paths(app, queue, width, probe)


def measure_paths(app, queue, width, probe):
    provider = FakeProvider()
    wrap_queue(probe, queue)
    app.api_queue.enqueue = probe.wrap("enqueue_queue", app.api_queue.enqueue)
    tokens = [app.tokens]
    auth = (app.client, None, app.now, app.app)
    for _ in range(width - 1):
        tokens.append(login(auth, register_ai(auth)))

    def enqueue(index, round_index):
        sample = probe.begin("enqueue_http")
        sample["round"] = round_index
        try:
            response = ai(app.client, tokens[index])
            assert response.status_code == 202, response.text
            return response.json()["request_id"]
        finally:
            probe.end()

    server = {}
    submitted = []
    with ThreadPoolExecutor(max_workers=width) as clients:

        def parallel(fn, index):
            if width == 1:
                return [fn(0, index)]
            futures = [clients.submit(fn, i, index) for i in range(width)]
            return [future.result(timeout=15) for future in futures]

        for path, count in TICK_COUNTS.items():
            warm_rounds = WARMUP // width
            rounds = (count + WARMUP) // width
            assert count % width == WARMUP % width == 0
            loop = PollRounds(probe, path, width, rounds)
            with (
                patch.object(queue, "work_flags", loop.wrap_flags(queue.work_flags)),
                ThreadPoolExecutor(max_workers=1) as controller,
            ):
                worker = controller.submit(
                    run_workers,
                    queue,
                    provider,
                    loop,
                    concurrency=width,
                    monotonic=loop.monotonic,
                )
                try:
                    for index in range(rounds):
                        loop.ready.wait()
                        if index == warm_rounds:
                            before = postgres_snapshot(app.url)
                            probe.keep = True
                        if path == "busy_tick":
                            if len(submitted) and len(submitted) % 50 == 0:
                                app.now[0] += 61
                            submitted.extend(parallel(enqueue, index))
                        loop.release.wait()
                    worker.result(timeout=15)
                finally:
                    loop.stop()
                    probe.keep = False
            paths = (path, "enqueue_http") if path == "busy_tick" else (path,)
            server[path] = crosscheck(app.url, before, probe, *paths)
            assert len(probe.samples[path]) == count, path

        assert provider.calls == len(submitted) == TICK_COUNTS["busy_tick"] + WARMUP
        assert (
            len(probe.samples["enqueue_http"])
            == len(probe.samples["finish"])
            == TICK_COUNTS["busy_tick"]
        )
        assert not probe.samples["heartbeat"], (
            "Fast synthetic jobs must finish before timer renewal"
        )
        with Session(queue.engine) as db:
            states = db.execute(
                select(AIRequest.id, AIRequest.state).where(AIRequest.id.in_(submitted))
            ).all()
            assert len(states) == len(submitted) and all(
                state == "succeeded" for _, state in states
            )

        renewal_ids = parallel(enqueue, 0)
        renewals = []
        for index in range(len(renewal_ids)):
            owner = f"renewal-{index}"
            claim = queue.claim(owner)
            assert claim and claim[0] in renewal_ids and queue.dispatch(*claim, owner)
            renewals.append((*claim, owner))
        assert {claim[0] for claim in renewals} == set(renewal_ids)

        def renew(index, round_index):
            sample = probe.begin("heartbeat_round")
            sample["round"] = round_index
            try:
                assert queue.heartbeat(*renewals[index])
            finally:
                probe.end()

        for index in range((HEARTBEATS + WARMUP) // width):
            if index == WARMUP // width:
                before = postgres_snapshot(app.url)
                probe.keep = True
            app.now[0] += 1
            parallel(renew, index)
        probe.keep = False
        server["heartbeat"] = crosscheck(app.url, before, probe, "heartbeat")
        assert len(probe.samples["heartbeat"]) == HEARTBEATS
        with Session(queue.engine) as db:
            for rid in renewal_ids:
                assert (
                    db.get(AIRequest, rid).lease_until
                    == app.now[0] + app.config.lease_seconds
                )
        for claim in renewals:
            assert queue.finish(*claim, raw=FakeProvider().execute("recipe", {}))

    overlaps = {
        path: per_round_overlap(probe.samples[path])
        for path in (*TICK_COUNTS, "enqueue_http", "heartbeat_round")
    }
    if width > 1:
        assert all(
            len({row["worker_thread"] for row in probe.samples[path]}) == width
            and overlaps[path]["rounds_with_all_samples_overlapping"] > 0
            for path in TICK_COUNTS
        ), overlaps
    return probe.samples, server, overlaps, provider.calls


def summary(rows):
    return {
        **summarize(rows),
        "transactions_total": sum(row["transactions"] for row in rows),
        "sql_total": sum(row["sql"] for row in rows),
        "identity_sql_total": sum(len(row["identity_ns"]) for row in rows),
    }


def main(mode, output):
    started = datetime.now(timezone.utc).isoformat()
    assert mode in {"serial", "default"}
    url = database_url(f"p26_{mode}")
    with TemporaryDirectory(dir=os.environ["P26_LAB"]) as tmp:
        app = Synthetic(url, Path(tmp))
        width = 1 if mode == "serial" else app.config.global_concurrency
        queue = app.worker_queue()
        try:
            with connect(url) as conn:
                version, tcp_disabled, stat_version = conn.execute(
                    "SELECT version(), current_setting('listen_addresses') = '', "
                    "(SELECT extversion FROM pg_extension WHERE extname = 'pg_stat_statements')"
                ).fetchone()
                assert tcp_disabled and conn.info.host.startswith("/")
            samples, server, overlaps, calls = measure(app, queue, width)
        finally:
            queue.engine.dispose()
            app.close()
    result = {
        "sha": check_output(["git", "rev-parse", "HEAD"], text=True).strip(),
        "started_utc": started,
        "postgresql": version,
        "pg_stat_statements": stat_version,
        "host": f"{platform.system()} {platform.release()} {platform.machine()}",
        "python": platform.python_version(),
        "sqlalchemy": sqlalchemy.__version__,
        "psycopg": psycopg.__version__,
        "libpq": pq.version(),
        "topology": "Direct Unix socket, TCP disabled, separate API and shared Worker pools",
        "database": url.database,
        "mode": mode,
        "worker_concurrency": width,
        "global_concurrency_cap": app.config.global_concurrency,
        "user_concurrency_cap": app.config.user_concurrency,
        "api_pool_size": app.config.db_pool_size,
        "api_pool_overflow": app.config.db_max_overflow,
        "worker_pool_size": queue.engine.pool.size(),
        "provider_calls_in_poll_loop_including_warmup": calls,
        "warmup_per_path": WARMUP,
        "wall_overlap_by_round": overlaps,
        "summary": {name: summary(rows) for name, rows in samples.items() if rows},
        "server": server,
        "samples": samples,
    }
    Path(output).write_text(json.dumps(result, separators=(",", ":")) + "\n")
    for name, counts in server.items():
        print(
            f"{mode} {name}: {counts['client_sql']} client SQL + "
            f"{counts['client_executemany_extra_calls']} batch expansions = "
            f"{counts['pg_stat_statements_sql']} server SQL, "
            f"{counts['client_identity_sql']} identity, matches pg_stat_statements"
        )


if __name__ == "__main__":
    main(*argv[1:])
