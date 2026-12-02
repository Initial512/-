"""Read-only mount for the isolated 0021 API. Emits JSON to container stdout."""

import json
import threading
import time
from contextvars import ContextVar

from sqlalchemy import event
from sqlalchemy.exc import TimeoutError
from sqlalchemy.pool import QueuePool

from app.main import create_app as create_fixed_app

SAMPLE_INTERVAL_S = 0.010
request_tag = ContextVar("acceptance_request_tag", default=None)


def emit(event_name, **fields):
    print(json.dumps({"event": event_name, "ts_ns": time.time_ns(), **fields}), flush=True)


def create_app():
    app = create_fixed_app()
    pool = app.state.engine.pool
    assert isinstance(pool, QueuePool)
    connect = pool.connect
    borrowed = set()
    lock = threading.Lock()
    stopped = threading.Event()

    emit("pool_probe_start", size=pool.size(), max_overflow=pool._max_overflow,
         timeout_s=pool.timeout(), pre_ping=pool._pre_ping, interval_s=SAMPLE_INTERVAL_S)

    @event.listens_for(pool, "checkout")
    def checkout(_dbapi_connection, record, _proxy):
        with lock:
            borrowed.add(record)
            emit("pool_checkout", checked_out=len(borrowed), request_tag=request_tag.get())

    @event.listens_for(pool, "checkin")
    def checkin(_dbapi_connection, record):
        with lock:
            if record in borrowed:
                borrowed.remove(record)
                emit("pool_checkin", checked_out=len(borrowed), request_tag=request_tag.get())

    def measured_connect():
        started_ns = time.time_ns()
        started_perf_ns = time.perf_counter_ns()
        outcome = "ok"
        try:
            return connect()
        except TimeoutError:
            outcome = "pool_timeout"
            raise
        except Exception as exc:
            outcome = type(exc).__name__
            raise
        finally:
            emit("pool_acquire", started_ns=started_ns, duration_ns=time.perf_counter_ns() - started_perf_ns,
                 outcome=outcome, request_tag=request_tag.get())

    pool.connect = measured_connect

    def sample():
        while not stopped.wait(SAMPLE_INTERVAL_S):
            with lock:
                emit("pool_sample", checked_out=len(borrowed))

    sampler = threading.Thread(target=sample, daemon=True)
    sampler.start()

    async def instrumented(scope, receive, send):
        if scope["type"] == "lifespan":
            try:
                await app(scope, receive, send)
            finally:
                stopped.set()
                sampler.join()
            return
        if scope["type"] != "http":
            await app(scope, receive, send)
            return
        tag = dict(scope["headers"]).get(b"x-acceptance-request", b"").decode("ascii", errors="ignore")
        if not tag.isdecimal():
            await app(scope, receive, send)
            return
        token = request_tag.set(tag)
        start_ns = time.time_ns()

        async def traced_send(message):
            if message["type"] == "http.response.body" and not message.get("more_body", False):
                emit("asgi_request", request_tag=tag, started_ns=start_ns,
                     request_id=scope.get("state", {}).get("trace"))
            await send(message)

        try:
            await app(scope, receive, traced_send)
        finally:
            request_tag.reset(token)

    return instrumented
