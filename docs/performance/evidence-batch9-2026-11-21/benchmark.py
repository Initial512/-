"""Run from backend with PYTHONPATH=.:tests and the locked test dependencies."""

import argparse
import asyncio
import base64
import hashlib
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from http.client import HTTPSConnection
from http.server import BaseHTTPRequestHandler
import json
import os
from pathlib import Path
import socket
import ssl
import subprocess
import tempfile
from threading import Lock, Thread
import time
import tracemalloc
from types import SimpleNamespace
from uuid import uuid4

import anyio
import httpx
from sqlalchemy import create_engine, event, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.config import Settings
from app.deepseek_provider import ENDPOINT
from app.deepseek_transport import LiveHTTPSTransport
from app.db import Base
from app.dispatch_gate import require_binding
from app.main import create_app
from app.real_vision_gate import real_ai_policy
from app.worker import Worker
from test_api import TOKEN, payload
from test_auth import ai, authenv, headers, login, register
from test_m3b01 import key_file, recipe_body
from test_real_ai_continuous import write_policy


def distribution(samples):
    ordered = sorted(samples)
    return {
        "n": len(ordered),
        "p50_ms": round(ordered[(len(ordered) - 1) * 50 // 100] * 1e3, 3),
        "p95_ms": round(ordered[(len(ordered) - 1) * 95 // 100] * 1e3, 3),
    }


def timed(operation):
    start = time.perf_counter()
    result = operation()
    return time.perf_counter() - start, result


def gate(path, env):
    client, _, _, app = env
    engine = app.state.engine
    epoch = path / "epoch"
    epoch.write_text(str(uuid4()))
    cfg = SimpleNamespace(dispatch_marker_file=str(epoch))
    now = 1800000000
    write_policy(cfg, path, now)
    with engine.connect() as connection:
        identity = connection.scalar(
            text(
                "SELECT system_identifier::text || ':' || "
                "(SELECT oid::text FROM pg_database WHERE datname = current_database()) "
                "FROM pg_control_system()"
            )
        )
    control = SimpleNamespace(
        dispatch_reviewed=True,
        dispatch_epoch=epoch.read_text(),
        dispatch_db_identity=identity,
    )
    statements = Counter()

    def count(conn, cursor, statement, parameters, context, executemany):
        if "pg_control_system" in statement:
            statements["identity"] += 1

    event.listen(engine, "before_cursor_execute", count)

    def batch(checks_per_transaction):
        def operation():
            with Session(engine) as session, session.begin():
                for _ in range(checks_per_transaction):
                    require_binding(session, control, str(epoch))
                    real_ai_policy(cfg, now)

        statements.clear()
        return distribution([timed(operation)[0] for _ in range(300)]) | {
            "identity_queries": statements["identity"],
        }

    try:
        results = {"one_check": batch(1), "three_checks": batch(3)}
        tokens = login(env, register(env))
        statements.clear()
        elapsed, response = timed(lambda: ai(client, tokens))
        assert response.status_code == 202
        results["actual_admission"] = distribution([elapsed]) | {
            "identity_queries": statements["identity"],
        }
        statements.clear()
        elapsed, success = timed(lambda: Worker(app.state.queue).run_one())
        assert success
        results["actual_mock_worker"] = distribution([elapsed]) | {
            "identity_queries": statements["identity"],
        }
        return results
    finally:
        event.remove(engine, "before_cursor_execute", count)


async def body(path, authenticated_image=False):
    limit = 7 * 1024 * 1024
    app = create_app(
        Settings(
            mock_access_token=TOKEN,
            auth_mode="legacy_mock",
            environment="test",
            database_url=f"sqlite:///{path / 'unused.sqlite'}",
        )
    )
    image = None
    if authenticated_image:
        Base.metadata.create_all(app.state.engine)
        original = base64.b64decode(payload()["image"]["base64"])
        # Valid synthetic JPEG with comment segments, close to the 6 MiB base64 limit.
        comments = (b"\xff\xfe\xff\xff" + b"x" * 65533) * 71
        raw = original[:2] + comments + original[2:]
        image = {
            "mime": "image/jpeg",
            "base64": base64.b64encode(raw).decode(),
            "sha256": hashlib.sha256(raw).hexdigest(),
        }
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://synthetic.invalid"
    ) as client:

        async def send(size, declared):
            request = payload()
            if image is not None:
                request["image"] = image

            async def pieces():
                chunk = json.dumps(request).encode()
                for offset in range(0, len(chunk), 65536):
                    await asyncio.sleep(0)
                    yield chunk[offset : offset + 65536]
                left = size - len(chunk)
                while left:
                    await asyncio.sleep(0)
                    count = min(left, 65536)
                    yield b" " * count
                    left -= count

            start = time.perf_counter()
            reply = await client.post(
                "/v1/ai/recognitions",
                content=pieces(),
                headers={
                    "Content-Type": "application/json",
                    **(
                        {
                            "Authorization": "Bearer " + TOKEN,
                            "Idempotency-Key": request["operation_id"],
                        }
                        if authenticated_image
                        else {}
                    ),
                    **({"Content-Length": str(size)} if declared else {}),
                },
            )
            return time.perf_counter() - start, reply.status_code

        measurements = {}
        cases = (
            ("near_limit", limit - 100, False, 1),
            ("near_limit_concurrent", limit - 100, True, 4),
            ("over_limit_declared", limit + 1, True, 4),
            ("over_limit_chunked", limit + 1, False, 4),
        )
        for name, size, declared, count in cases[:2] if authenticated_image else cases:
            tracemalloc.start()
            runs = []
            for _ in range(5):
                runs.extend(
                    await asyncio.gather(*(send(size, declared) for _ in range(count)))
                )
            _, peak = tracemalloc.get_traced_memory()
            tracemalloc.stop()
            measurements[name] = distribution([duration for duration, _ in runs]) | {
                "peak_bytes": peak,
                "statuses": Counter(status for _, status in runs),
            }
    app.state.engine.dispose()
    return measurements


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_POST(self):
        self.rfile.read(int(self.headers["Content-Length"]))
        self.send_response(200)
        self.send_header("Content-Length", "2")
        self.end_headers()
        self.wfile.write(b"{}")

    def log_message(self, *_):
        pass


def tls(path):
    config = path / "tls.cnf"
    config.write_text(
        "[req]\ndistinguished_name=dn\nx509_extensions=ext\nprompt=no\n"
        "[dn]\nCN=api.deepseek.com\n[ext]\nsubjectAltName=DNS:api.deepseek.com\n"
    )
    certificate, secret = path / "certificate.pem", path / "server.pem"
    subprocess.run(
        [
            "openssl",
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-days",
            "1",
            "-keyout",
            str(secret),
            "-out",
            str(certificate),
            "-config",
            str(config),
        ],
        check=True,
        capture_output=True,
    )
    server_context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    server_context.load_cert_chain(certificate, secret)

    def trial(workers, trust_certificate=True):
        threads = []
        lock = Lock()
        handshakes = 0

        def serve(sock):
            nonlocal handshakes
            try:
                with sock, server_context.wrap_socket(sock, server_side=True) as secure:
                    with lock:
                        handshakes += 1
                    Handler(secure, ("local socketpair", 0), None)
            except (BrokenPipeError, ConnectionResetError):
                pass
            except ssl.SSLError:
                if trust_certificate:
                    raise

        class Connection(HTTPSConnection):
            def connect(self):
                server, client = socket.socketpair()
                client.settimeout(self.timeout)
                thread = Thread(target=serve, args=(server,), daemon=True)
                with lock:
                    threads.append(thread)
                thread.start()
                with client:
                    self.sock = self._context.wrap_socket(
                        client, server_hostname=self.host
                    )

        transport = LiveHTTPSTransport(key_file(path), Connection)
        if trust_certificate:
            transport._context.load_verify_locations(certificate)
        request = recipe_body()
        try:
            if not trust_certificate:
                try:
                    transport.post(ENDPOINT, request, {}, 2)
                except ssl.SSLCertVerificationError:
                    return {"untrusted_certificate_rejected": True}
                raise AssertionError("TLS accepted an untrusted certificate")
            with ThreadPoolExecutor(max_workers=workers) as executor:
                runs = list(
                    executor.map(
                        lambda _: timed(
                            lambda: transport.post(ENDPOINT, request, {}, 2).status
                        ),
                        range(40),
                    )
                )
        finally:
            if hasattr(transport, "close"):
                transport.close()
            for thread in threads:
                thread.join(timeout=3)
        return distribution([duration for duration, _ in runs]) | {
            "handshakes": handshakes,
            "statuses": Counter(status for _, status in runs),
            "open_server_threads": sum(thread.is_alive() for thread in threads),
        }

    return {
        "sequential": trial(1),
        "concurrent": trial(8),
        "validation": trial(1, False),
    }


def pool(path, env):
    client, _, _, app = env
    engine = app.state.engine
    email = register(env)
    auth = headers(login(env, email))
    user_id = client.get("/v1/me", headers=auth).json()["id"]
    operation = str(uuid4())
    response = ai(client, {"access_token": auth["Authorization"].split()[1]}, operation)
    assert response.status_code == 202
    assert Worker(app.state.queue).run_one()
    url = f"/v1/ai/operations/{operation}"

    with engine.connect() as conn:
        postgres = {
            "max_connections": conn.scalar(text("SHOW max_connections")),
            "server_version": conn.scalar(text("SHOW server_version")),
            "plan": conn.execute(
                text(
                    "EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) "
                    "SELECT * FROM ai_requests WHERE operation_id = :operation AND user_id = :user"
                ),
                {"operation": operation, "user": user_id},
            ).scalar(),
        }

    async def load():
        import threading
        from sqlalchemy.pool import QueuePool

        threads = anyio.to_thread.current_default_thread_limiter().total_tokens
        pool = engine.pool
        assert isinstance(pool, QueuePool)
        samples, checked_out = [], []
        # Measure time spent acquiring a slot in QueuePool's queue, exclusive of pre-ping.
        original = pool._pool.get
        lock = threading.Lock()

        def measured_get(block=True, timeout=None):
            start = time.perf_counter()
            try:
                return original(block, timeout)
            finally:
                if block:
                    with lock:
                        samples.append(time.perf_counter() - start)

        def checkout(*_):
            with lock:
                checked_out.append(pool.checkedout())

        pool._pool.get = measured_get
        event.listen(engine, "checkout", checkout)
        result = {}
        try:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://synthetic.invalid",
            ) as test:

                async def lookup():
                    start = time.perf_counter()
                    response = await test.get(url, headers=auth)
                    return time.perf_counter() - start, response.status_code

                for concurrency in (1, 16, 40, 64):
                    runs = []
                    samples.clear()
                    checked_out.clear()
                    for _ in range(3):
                        runs.extend(
                            await asyncio.gather(
                                *(lookup() for _ in range(concurrency))
                            )
                        )
                    result[concurrency] = {
                        "request": distribution([duration for duration, _ in runs]),
                        "statuses": Counter(status for _, status in runs),
                        "max_checked_out": max(checked_out),
                        "checkout_count": len(checked_out),
                        "queue_wait": distribution(samples) if samples else None,
                    }
        finally:
            pool._pool.get = original
            event.remove(engine, "checkout", checkout)
        return result | {
            "anyio_thread_tokens": threads,
            "pool_size": pool.size(),
            "max_overflow": pool._max_overflow,
            "pre_ping": pool._pre_ping,
            "pool_timeout_seconds": pool.timeout(),
        }

    def check_pre_ping(enabled):
        test_engine = create_engine(
            engine.url, pool_pre_ping=enabled, pool_size=1, max_overflow=0
        )
        try:
            with test_engine.connect() as conn:
                conn.execute(text("SELECT 1"))
                driver = conn.connection.driver_connection
            driver.close()
            try:
                with test_engine.connect() as conn:
                    return {"first_query_recovers": conn.scalar(text("SELECT 1")) == 1}
            except DBAPIError as exc:
                return {
                    "first_query_recovers": False,
                    "connection_invalidated": exc.connection_invalidated,
                }
        finally:
            test_engine.dispose()

    return {
        "postgres": postgres,
        "load": asyncio.run(load()),
        "stale_connection": {
            "pre_ping_on": check_pre_ping(True),
            "pre_ping_off": check_pre_ping(False),
        },
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "sections", nargs="+", choices=["body", "image", "tls", "gate", "pool"]
    )
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as directory, ExitStack() as stack:
        path = Path(directory)
        env = None
        if any(section in {"gate", "pool"} for section in args.sections):
            url = os.environ["QINGSHI_AUTH_TEST_DATABASE"]
            from sqlalchemy.engine import make_url

            target = make_url(url)
            if (
                target.host is not None
                or target.database != "postgres"
                or not str(target.query.get("host", "")).startswith(
                    "/tmp/qingshi-b9-pg."
                )
            ):
                raise ValueError("requires the isolated Batch 9 Unix socket")
            from contextlib import contextmanager

            env = stack.enter_context(contextmanager(authenv.__wrapped__)(path))
        for section in args.sections:
            if section == "gate":
                data = gate(path, env)
            elif section == "body":
                data = asyncio.run(body(path))
            elif section == "image":
                data = asyncio.run(body(path, authenticated_image=True))
            elif section == "pool":
                data = pool(path, env)
            else:
                data = tls(path)
            print(json.dumps({section: data}), flush=True)


if __name__ == "__main__":
    main()
