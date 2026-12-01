"""Photo upload capacity over the real /v1/sync/photos/upload route.

run.sh starts this from the backend/ directory of a `git archive` of the commit
under test (PYTHONPATH=.). Each scenario gets its own database, cloned from a
template migrated to 0020, and two API processes started with serve.py and the
production settings: the first creates the accounts, the second is a fresh
process that handles the measured uploads, so its memory starts clean.

    python measure_photo_upload.py --pg-host DIR --pg-user USER --template DB \
        --lab DIR --fixtures DIR --out DIR [SCENARIO ...]

SCENARIO is FLOW-ACCOUNTS-SIZE-cN (default: the matrix in MATRIX):
  FLOW      full    every photo uploads start to finish
            resume  every photo is interrupted once (INTERRUPTIONS, cycled per
                    photo) and resumed from the offset the server reports
            burst   like full, but all uploaders wait at a barrier before each
                    final chunk and send it together: the worst case for the
                    final-chunk validation (time spent waiting is excluded)
  ACCOUNTS  multi   N accounts, one uploader each, each from its own address
            same    one account from one address, N uploaders, distinct photos
  SIZE      common | mib | nearcap (fixtures/manifest.json)
  N         uploaders, i.e. concurrent requests offered by this load generator

Uploaders follow the app (health-ai-app/src/application/mealPhotoCloud.ts):
one request in flight per uploader on a keep-alive connection, a probe with
empty data first, then 192 KiB chunks at the offset the server returns, the
same reply checks. On 429 the uploader sleeps for Retry-After and starts again
with a probe. The app itself waits 5 s * 2^failures instead; its first wait is
also 5 s. Any other non-200 answer fails that photo.
"""

import argparse
import base64
import ctypes
import ctypes.util
import hashlib
import http.client
import json
import math
import os
import re
import signal
import socket
import struct
import subprocess
import sys
import threading
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from uuid import uuid4

import psycopg

from aggregate import checks_pass
from app.auth_schemas import CURRENT_AGREEMENTS
from app.config import Settings
from app.meal_photos import (
    CHUNK_BYTES,
    MAX_PHOTO_BYTES,
    PHOTO_REQUEST_BYTES,
    SEALED_OVERHEAD,
)
from app.sync_schemas import HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION

HERE = Path(__file__).resolve().parent
DEVICE = "bench-device"
GENERATION = 1
PASSWORD = "Synthetic-photo-bench-password-123"
PEPPER = "isolated-synthetic-photo-bench-pepper-0000"
SIZES = ("common", "mib", "nearcap")
MATRIX = [
    f"{flow}-{accounts}-{size}-c{n}"
    for size in SIZES
    for flow, accounts, counts in (
        ("full", "multi", (1, 2, 4, 8, 16)),
        ("full", "same", (2, 4)),
        ("resume", "multi", (1, 4, 8)),
        ("burst", "multi", (4, 8) if size == "nearcap" else (4,)),
    )
    for n in counts
]
TARGET_PHOTOS = 24  # photos per scenario; at least 2 per uploader
INTERRUPTIONS = ("stop", "abort_body", "close_after_send", "lost_reply", "lost_final")
RESUME_GAP = 0.2  # seconds between an interruption and the resuming probe
KEEPALIVE_REUSE = 4.0  # Uvicorn drops idle keep-alive connections after 5 s
HTTP_TIMEOUT = 120
MAX_REJECTIONS = 400  # 429s per photo before it counts as failed
SAMPLE_S = 0.005
SERIES_S = 0.1
REQUEST_FIELDS = [
    "t_ms", "ms", "uploader", "photo", "kind", "offset", "status", "code",
    "retry_after", "reply_offset", "complete", "new_connection",
]
PHOTO_FIELDS = [
    "uploader", "photo", "account", "t_ms", "upload_ms", "active_ms", "requests",
    "rejected_429", "connections", "complete", "error", "interruption",
    "expected_offsets", "resume_offset", "resume_complete", "resume_probe_429",
]


def nearest_rank(values, q):
    if not values:
        return None
    ordered = sorted(values)
    return round(ordered[max(0, math.ceil(q * len(ordered)) - 1)], 1)


def spread(values):
    return {
        "n": len(values),
        "p50": nearest_rank(values, 0.5),
        "p95": nearest_rank(values, 0.95),
        "max": nearest_rank(values, 1.0),
    }


# ---------------------------------------------------------------- memory


class Memory:
    """Resident size of another process. macOS: proc_pid_rusage (V2), which
    also gives phys_footprint, the figure Activity Monitor shows. Linux:
    /proc/PID/statm (no footprint)."""

    def __init__(self):
        self.darwin = sys.platform == "darwin"
        if self.darwin:
            self.lib = ctypes.CDLL(ctypes.util.find_library("proc"))
            self.buffer = ctypes.create_string_buffer(512)

    def read(self, pid):
        if self.darwin:
            if self.lib.proc_pid_rusage(pid, 2, self.buffer) != 0:
                raise OSError(ctypes.get_errno(), "proc_pid_rusage")
            resident, footprint = struct.unpack_from("<QQ", self.buffer, 64)
            return resident, footprint
        with open(f"/proc/{pid}/statm") as statm:
            return int(statm.read().split()[1]) * os.sysconf("SC_PAGE_SIZE"), None


class Sampler(threading.Thread):
    def __init__(self, read, interval=SAMPLE_S):
        super().__init__(daemon=True)
        self.read, self.interval = read, interval
        self.samples = []
        self.stopped = threading.Event()

    def run(self):
        while not self.stopped.is_set():
            try:
                self.samples.append((time.time(), *self.read()))
            except (OSError, psycopg.Error):
                if self.stopped.is_set():
                    break
                raise
            time.sleep(self.interval)

    def stop(self):
        self.stopped.set()
        self.join(5)

    def between(self, start, end):
        return [s for s in self.samples if start <= s[0] <= end]


def series(samples, start, columns):
    """Per SERIES_S interval maxima, time in ms from start."""
    buckets = {}
    for t, *values in samples:
        key = int((t - start) / SERIES_S)
        old = buckets.get(key)
        buckets[key] = values if old is None else [
            b if a is None else a if b is None else max(a, b)
            for a, b in zip(old, values)
        ]
    return {
        "columns": ["t_ms", *columns],
        "rows": [[round(k * SERIES_S * 1000), *v] for k, v in sorted(buckets.items())],
    }


# ---------------------------------------------------------------- HTTP


class Http:
    """One keep-alive connection, like one app instance."""

    def __init__(self, port):
        self.port, self.conn, self.idle_since, self.opened = port, None, 0.0, 0
        self.fresh = False

    def connection(self):
        if self.conn is not None and time.monotonic() - self.idle_since > KEEPALIVE_REUSE:
            self.close()
        self.fresh = self.conn is None
        if self.conn is None:
            self.conn = http.client.HTTPConnection(
                "127.0.0.1", self.port, timeout=HTTP_TIMEOUT
            )
            self.conn.connect()
            self.conn.sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            self.opened += 1
        return self.conn

    def call(self, method, path, body=None, headers=()):
        conn = self.connection()
        try:
            conn.request(method, path, body=body, headers=dict(headers))
            response = conn.getresponse()
            data = response.read()
        except Exception:
            self.close()
            raise
        self.idle_since = time.monotonic()
        if response.will_close:
            self.close()
        return response.status, data, response.getheader("Retry-After")

    def json(self, path, payload, headers=(), method="POST"):
        body = None if payload is None else json.dumps(payload).encode()
        hdrs = {**dict(headers)}
        if body is not None:
            hdrs["Content-Type"] = "application/json"
        status, data, retry_after = self.call(method, path, body, hdrs)
        return status, json.loads(data) if data else None, retry_after

    def close(self):
        if self.conn is not None:
            self.conn.close()
            self.conn = None


def error_code(status, data):
    if status < 400:
        return None
    try:
        return json.loads(data)["error"]["code"]
    except (ValueError, KeyError, TypeError):
        return "unparsed"


def raw_request(path, body, headers):
    head = [
        f"POST {path} HTTP/1.1",
        "Host: 127.0.0.1",
        f"Content-Length: {len(body)}",
        *(f"{name}: {value}" for name, value in headers.items()),
    ]
    return ("\r\n".join(head) + "\r\n\r\n").encode() + body


def interrupt(port, kind, payload):
    """Send a request on its own socket and return (HTTP status, diagnostic).

    Lost replies use status -1 when unconfirmed. Other interruption kinds
    return 0 without reading a response.
    """
    read_status = kind in ("lost_reply", "lost_final")
    stage = "connect"
    try:
        sock = socket.create_connection(("127.0.0.1", port), timeout=HTTP_TIMEOUT)
        with sock:
            sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            stage = "send"
            if kind == "abort_body":
                head = payload.index(b"\r\n\r\n") + 4
                sock.sendall(payload[: head + (len(payload) - head) // 2])
            else:
                sock.sendall(payload)
            if read_status:
                # Read only the status line, including its terminator.
                stage = "read_status"
                with sock.makefile("rb", buffering=0) as reply:
                    line = reply.readline(4096)
                match = re.fullmatch(
                    rb"HTTP/1\.[01] ([1-5][0-9]{2}) [\t\x20-\x7e\x80-\xff]*\r\n", line)
                return (int(match[1]) if match else -1), None
    except OSError as exc:
        if not read_status:
            raise
        return -1, f"{stage}:{exc!r}"[:200]
    return 0, None


# ---------------------------------------------------------------- API process


class Api:
    def __init__(self, args, url, name, phase):
        self.port = free_port()
        self.probe_file = args.lab / f"{name}.{phase}.probe.jsonl"
        self.log = open(args.lab / f"{name}.{phase}.stderr", "wb")
        self.process = subprocess.Popen(
            [sys.executable, str(HERE / "serve.py"), str(self.port), str(self.probe_file)],
            env=api_environment(args, url),
            stdout=subprocess.DEVNULL,
            stderr=self.log,
        )
        self.ready_at = None

    def wait_ready(self):
        deadline = time.monotonic() + 30
        client = Http(self.port)
        while time.monotonic() < deadline:
            if self.process.poll() is not None:
                raise RuntimeError(f"API exited with {self.process.returncode}")
            try:
                status, _, _ = client.call("GET", "/health/ready")
                if status == 200:
                    self.ready_at = time.time()
                    client.close()
                    return
            except OSError:
                pass
            time.sleep(0.05)
        raise RuntimeError("API did not become ready")

    def stop(self):
        if self.process.poll() is None:
            self.process.send_signal(signal.SIGTERM)
            try:
                self.process.wait(20)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()
        self.log.close()
        return self.process.returncode


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def api_environment(args, url):
    """backend/ops/hk/compose.yaml API settings plus the Compose-mapped defaults."""
    return {
        "PATH": os.environ["PATH"],
        "LC_ALL": "C",
        "HOME": str(args.lab),
        "PYTHONPATH": os.getcwd(),
        "PYTHONDONTWRITEBYTECODE": "1",
        "ENVIRONMENT": "production",
        "SERVICE_ROLE": "api",
        "AUTH_MODE": "account",
        "PROVIDER": "mock",
        "ALLOW_REAL_AI": "false",
        "MOCK_MAIL_CAPTURE": "false",
        "MOCK_AUTO_ALLOWANCE": "true",
        "AUTH_PEPPER": PEPPER,
        "DATABASE_URL": url,
        "CONTENT_KEY_FILE": str(args.lab / "content.key"),
        "HEALTH_CONTENT_KEY_FILE": str(args.lab / "health-content.key"),
        "DISPATCH_MARKER_FILE": str(args.lab / "dispatch-epoch"),
        "PHOTO_DISK_PATH": "/",
        "PHOTO_DISK_MIN_FREE_BYTES": "10737418240",
        "PEER_BODY_CONCURRENCY": "32",
        "PREAUTH_CONCURRENCY": "32",
        "DB_POOL_SIZE": "10",
        "DB_MAX_OVERFLOW": "10",
    }


def effective_settings(args, url):
    saved, environment = dict(os.environ), api_environment(args, url)
    try:
        os.environ.clear()
        os.environ.update(environment)
        cfg = Settings()
    finally:
        os.environ.clear()
        os.environ.update(saved)
    names = (
        "photo_upload_concurrency", "request_body_timeout_seconds", "max_body_bytes",
        "peer_body_concurrency", "preauth_concurrency", "db_pool_size",
        "db_max_overflow", "access_ttl_seconds", "photo_user_bytes",
        "photo_site_bytes", "photo_user_objects", "photo_site_objects",
        "photo_disk_min_free_bytes",
    )
    values = {name: getattr(cfg, name) for name in names}
    values.update(
        chunk_bytes=CHUNK_BYTES,
        max_photo_bytes=MAX_PHOTO_BYTES,
        photo_request_bytes=PHOTO_REQUEST_BYTES,
        retry_after_entry_429=5,
    )
    return values


# ---------------------------------------------------------------- accounts


def egress(index):
    return f"198.18.{index // 250}.{index % 250 + 1}"


def setup_accounts(port, plan):
    """Register, accept the health and photo sync consent, push the meals.

    plan: account index -> list of photo dicts. Each account registers from
    its own 198.19.x.y address so setup never meets the auth rate limits.
    """
    client = Http(port)
    accounts = {}
    for index, photos in sorted(plan.items()):
        setup = {"X-Forwarded-For": f"198.19.{index // 250}.{index % 250 + 1}"}
        status, body, _ = client.json(
            "/v1/auth/register",
            {
                "email": f"photo-bench-{index}-{uuid4().hex[:8]}@example.com",
                "password": PASSWORD,
                "agreements": CURRENT_AGREEMENTS.model_dump(),
            },
            setup,
        )
        assert status == 201, (status, body)
        auth = {**setup, "Authorization": "Bearer " + body["access_token"]}
        status, body, _ = client.json(
            "/v1/sync/consent",
            {"device_id": DEVICE, "privacy_version": HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION},
            auth,
        )
        assert status == 200, (status, body)
        status, body, _ = client.json("/v1/sync/consent", None, auth, method="GET")
        assert status == 200 and body["photo_receipt"], (status, body)
        receipt = body["photo_receipt"]
        for start in range(0, len(photos), 100):
            operations = [
                {
                    "operation_id": str(uuid4()),
                    "entity_type": "meal",
                    "entity_id": photo["meal_id"],
                    "base_revision": 0,
                    "schema_version": 1,
                    "deleted": False,
                    "payload": {
                        "photos": [
                            {
                                "id": photo["photo_id"],
                                "meal_id": photo["meal_id"],
                                "sha256": photo["sha256"],
                                "byte_size": photo["byte_size"],
                                "status": "local_saved",
                            }
                        ],
                        "foods": [{"name": "synthetic"}],
                    },
                }
                for photo in photos[start : start + 100]
            ]
            status, body, _ = client.json(
                "/v1/sync/push",
                {
                    "device_id": DEVICE,
                    "batch_id": str(uuid4()),
                    "generation": GENERATION,
                    "operations": operations,
                },
                auth,
            )
            assert status == 200, (status, body)
            assert all(r["status"] == "accepted" for r in body["results"]), body
        accounts[index] = {
            "authorization": auth["Authorization"],
            "receipt": receipt,
            "egress": egress(index),
        }
    client.close()
    return accounts


# ---------------------------------------------------------------- uploads


class Fixture:
    def __init__(self, root, name, meta):
        self.name = name
        self.data = (root / meta["file"]).read_bytes()
        assert hashlib.sha256(self.data).hexdigest() == meta["sha256"], name
        self.size = len(self.data)
        self.sha256 = meta["sha256"]
        self.chunks = [
            base64.b64encode(self.data[o : o + CHUNK_BYTES]).decode()
            for o in range(0, self.size, CHUNK_BYTES)
        ]
        self.meta = meta


class Uploader:
    def __init__(self, port, index, fixture, account, photos, clock, flow, finals=None):
        self.port, self.index, self.fixture = port, index, fixture
        self.account, self.photos, self.clock, self.flow = account, photos, clock, flow
        self.finals = finals  # burst: barrier shared by every uploader
        self.http = Http(port)
        self.requests, self.results = [], []

    def headers(self):
        return {
            "Authorization": self.account["authorization"],
            "X-Forwarded-For": self.account["egress"],
            "Content-Type": "application/json",
        }

    def body(self, photo, offset, data):
        return json.dumps(
            {
                "device_id": DEVICE,
                "generation": GENERATION,
                "meal_id": photo["meal_id"],
                "photo_id": photo["photo_id"],
                "sha256": photo["sha256"],
                "byte_size": photo["byte_size"],
                "offset": offset,
                "data": data,
                "consent_receipt": self.account["receipt"],
            }
        ).encode()

    def kind(self, offset):
        if offset + CHUNK_BYTES >= self.fixture.size:
            return "final"
        return "first" if offset == 0 else "middle"

    def log(self, photo, started, ms, kind, offset, status, code, retry_after,
            reply_offset=None, complete=None, new=False):
        self.requests.append([
            round((started - self.clock) * 1000, 2), round(ms, 2), self.index,
            photo["seq"], kind, offset, status, code, retry_after, reply_offset,
            complete, new,
        ])

    def interruption_kind(self, photo):
        if self.flow == "resume":
            return INTERRUPTIONS[photo["seq"] % len(INTERRUPTIONS)]
        return None

    def run(self, barrier):
        barrier.wait()
        for photo in self.photos:
            started = time.perf_counter()
            first_request, opened = len(self.requests), self.http.opened
            try:
                self.results.append(self.upload(photo))
            except Exception as exc:  # recorded as a failed photo, never hidden
                elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
                requests = self.requests[first_request:]
                failed = dict.fromkeys(PHOTO_FIELDS)
                failed.update(
                    uploader=self.index, photo=photo["seq"], account=photo["account"],
                    t_ms=round((started - self.clock) * 1000, 2),
                    upload_ms=elapsed_ms, active_ms=elapsed_ms, requests=len(requests),
                    rejected_429=sum(r[6] == 429 and not r[4].startswith("x:") for r in requests),
                    connections=self.http.opened - opened, complete=False, resume_probe_429=0,
                    interruption=self.interruption_kind(photo), error="exception:" + repr(exc)[:200],
                )
                self.results.append(failed)
        self.http.close()

    def upload(self, photo):
        size, chunks = self.fixture.size, len(self.fixture.chunks)
        plan = None
        kind = self.interruption_kind(photo)
        if kind is not None:
            index = chunks - 1 if kind == "lost_final" else chunks // 2
            plan = {"kind": kind, "offset": index * CHUNK_BYTES}
        out = dict.fromkeys(PHOTO_FIELDS)
        out.update(
            uploader=self.index, photo=photo["seq"], account=photo["account"],
            requests=0, rejected_429=0, complete=False, resume_probe_429=0,
            interruption=kind,
        )
        opened = self.http.opened
        start = time.perf_counter()
        out["t_ms"] = round((start - self.clock) * 1000, 2)
        gaps, data_offset, awaiting = 0.0, None, None
        synced = self.finals is None
        while True:
            if out["rejected_429"] > MAX_REJECTIONS:
                out["error"] = "too_many_429"
                break
            offset = 0 if data_offset is None else data_offset
            data = "" if data_offset is None else self.fixture.chunks[offset // CHUNK_BYTES]
            kind = "probe" if data_offset is None else self.kind(offset)
            body = self.body(photo, offset, data)
            if kind == "final" and not synced:
                synced = True
                waited = time.perf_counter()
                self.finals.wait(HTTP_TIMEOUT)
                gaps += time.perf_counter() - waited
            if plan and data_offset == plan["offset"] and "done" not in plan:
                plan["done"] = True
                out["requests"] += plan["kind"] != "stop"
                status = 0
                t0 = time.perf_counter()
                if plan["kind"] != "stop":
                    payload = raw_request("/v1/sync/photos/upload", body, self.headers())
                    status, code = interrupt(self.port, plan["kind"], payload)
                    self.log(photo, t0, (time.perf_counter() - t0) * 1000,
                             "x:" + plan["kind"], offset, status, code, None, new=True)
                advanced = offset + min(CHUNK_BYTES, size - offset)
                awaiting = {
                    "stop": [offset],
                    "abort_body": [offset],
                    "close_after_send": [offset, advanced],
                    "lost_reply": [offset + CHUNK_BYTES] if status == 200 else [],
                    "lost_final": [size] if status == 200 else [],
                }[plan["kind"]]
                out["expected_offsets"] = awaiting
                self.http.close()  # the app or its network starts over
                time.sleep(RESUME_GAP)
                gaps += RESUME_GAP
                data_offset = None
                continue
            t0 = time.perf_counter()
            try:
                status, raw, retry_after = self.http.call(
                    "POST", "/v1/sync/photos/upload", body, self.headers()
                )
            except (OSError, http.client.HTTPException) as exc:
                self.log(photo, t0, (time.perf_counter() - t0) * 1000, kind, offset,
                         -1, type(exc).__name__, None, new=self.http.fresh)
                out["requests"] += 1
                out["error"] = "connection:" + type(exc).__name__
                break
            ms = (time.perf_counter() - t0) * 1000
            out["requests"] += 1
            if status != 200:
                code = error_code(status, raw)
                self.log(photo, t0, ms, kind, offset, status, code, retry_after,
                         new=self.http.fresh)
                if status == 429:
                    out["rejected_429"] += 1
                    if awaiting is not None and kind == "probe":
                        out["resume_probe_429"] += 1
                    time.sleep(int(retry_after or 5))
                    data_offset = None
                    continue
                out["error"] = f"{status}:{code}"
                break
            reply = json.loads(raw)
            self.log(photo, t0, ms, kind, offset, status, None, None,
                     reply["offset"], reply["complete"], self.http.fresh)
            if awaiting is not None and kind == "probe":
                out["resume_offset"] = reply["offset"]
                out["resume_complete"] = reply["complete"]
                awaiting = None
            # The app's reply checks (mealPhotoCloud.ts upload()).
            if (
                reply["sha256"] != photo["sha256"]
                or reply["byte_size"] != size
                or not isinstance(reply["offset"], int)
                or reply["offset"] > size
                or reply["offset"] < offset
                or (data and reply["offset"] == offset)
            ):
                out["error"] = "reply_invalid"
                break
            if reply["complete"] is True and reply["offset"] == size:
                out["complete"] = True
                break
            if reply["offset"] >= size or reply["offset"] % CHUNK_BYTES:
                out["error"] = "offset_invalid"
                break
            data_offset = reply["offset"]
        end = time.perf_counter()
        out["upload_ms"] = round((end - start) * 1000, 2)
        out["active_ms"] = round((end - start - gaps) * 1000, 2)
        out["connections"] = self.http.opened - opened
        return out


def run_uploaders(port, fixture, accounts, photos_by_uploader, mode, flow):
    clock = time.perf_counter()
    finals = threading.Barrier(len(photos_by_uploader)) if flow == "burst" else None
    uploaders = [
        Uploader(port, i, fixture,
                 accounts[0 if mode == "same" else i], photos, clock, flow, finals)
        for i, photos in enumerate(photos_by_uploader)
    ]
    barrier = threading.Barrier(len(uploaders) + 1)
    threads = [threading.Thread(target=u.run, args=(barrier,)) for u in uploaders]
    for thread in threads:
        thread.start()
    barrier.wait()
    started = time.time()
    clock_start = time.perf_counter()
    for thread in threads:
        thread.join()
    ended = time.time()
    offset_ms = (clock_start - clock) * 1000
    requests = [r for u in uploaders for r in u.requests]
    results = [r for u in uploaders for r in u.results]
    for r in requests:
        r[0] = round(r[0] - offset_ms, 2)
    for r in results:
        r["t_ms"] = round(r["t_ms"] - offset_ms, 2)
    return started, ended, requests, results


# ---------------------------------------------------------------- checks


def download_and_verify(port, fixture, accounts, photos):
    """Restore every photo through /photos/download and ask /photos/verify."""
    by_account = defaultdict(list)
    for photo in photos:
        by_account[photo["account"]].append(photo)

    def restore(index):
        account, client = accounts[index], Http(port)
        headers = {"Authorization": account["authorization"],
                   "X-Forwarded-For": account["egress"]}
        digests, confirmed = {}, set()
        for photo in by_account[index]:
            ref = {k: photo[k] for k in ("meal_id", "photo_id", "sha256", "byte_size")}
            ref.update(device_id=DEVICE, generation=GENERATION)
            digest, offset = hashlib.sha256(), 0
            while offset < photo["byte_size"]:
                status, body, retry_after = client.json(
                    "/v1/sync/photos/download", {**ref, "offset": offset}, headers)
                if status == 429:
                    time.sleep(int(retry_after or 5))
                    continue
                if status != 200:
                    digests[photo["photo_id"]] = f"error:{status}"
                    break
                digest.update(base64.b64decode(body["data"]))
                offset = body["offset"]
            else:
                digests[photo["photo_id"]] = digest.hexdigest()
        refs = [
            {**{k: p[k] for k in ("meal_id", "photo_id", "sha256", "byte_size")},
             "device_id": DEVICE, "generation": GENERATION}
            for p in by_account[index]
        ]
        for start in range(0, len(refs), 25):
            while True:
                status, body, retry_after = client.json(
                    "/v1/sync/photos/verify", refs[start : start + 25], headers)
                if status != 429:
                    break
                time.sleep(int(retry_after or 5))
            if status == 200:
                confirmed.update(body["confirmed"])
        client.close()
        return digests, confirmed

    digests, confirmed = {}, set()
    with ThreadPoolExecutor(max_workers=4) as pool:
        for d, c in pool.map(restore, sorted(by_account)):
            digests.update(d)
            confirmed.update(c)
    return {
        "photos": len(photos),
        "download_sha256_match": sum(
            digests.get(p["photo_id"]) == fixture.sha256 for p in photos),
        "verify_confirmed": sum(p["photo_id"] in confirmed for p in photos),
    }


QUOTA_EXPECTED = """
SELECT 'user', user_id, COUNT(*), SUM(byte_size), SUM(byte_size - received)
FROM meal_photo_backups WHERE deleted = false GROUP BY user_id
UNION ALL
SELECT 'site', '', COUNT(*), COALESCE(SUM(byte_size), 0),
       COALESCE(SUM(byte_size - received), 0)
FROM meal_photo_backups WHERE deleted = false
"""


def database_checks(conninfo, fixture, photos):
    """Rows, chunk layout and quota counters straight from PostgreSQL."""
    expected_chunks = len(fixture.chunks)
    with psycopg.connect(**conninfo, autocommit=True) as db:
        rows = db.execute(
            """
            SELECT b.photo_id, b.sha256, b.byte_size, b.received, b.deleted,
                   b.verified_at IS NOT NULL, count(c."offset"),
                   coalesce(sum(length(c.content)), 0),
                   coalesce(bool_and(mod(c."offset", %s) = 0), true)
            FROM meal_photo_backups b
            LEFT JOIN meal_photo_chunks c
              ON (c.user_id, c.meal_id, c.photo_id) = (b.user_id, b.meal_id, b.photo_id)
            GROUP BY b.user_id, b.meal_id, b.photo_id
            """,
            (CHUNK_BYTES,),
        ).fetchall()
        orphans = db.execute(
            """
            SELECT count(*) FROM meal_photo_chunks c WHERE NOT EXISTS (
              SELECT 1 FROM meal_photo_backups b
              WHERE (b.user_id, b.meal_id, b.photo_id) = (c.user_id, c.meal_id, c.photo_id))
            """
        ).fetchone()[0]
        expected_quota = set(db.execute(QUOTA_EXPECTED).fetchall())
        quota_rows = db.execute(
            "SELECT scope, scope_id, object_count, byte_size, pending_bytes FROM photo_quotas"
        ).fetchall()
        site = db.execute(
            "SELECT object_count, byte_size, pending_bytes FROM photo_quotas"
            " WHERE scope = 'site' AND scope_id = ''"
        ).fetchone()
        sizes = db.execute(
            "SELECT pg_total_relation_size('meal_photo_chunks'),"
            " pg_database_size(current_database())"
        ).fetchone()
    measured = {p["photo_id"] for p in photos}
    good = [
        r for r in rows
        if r[0] in measured and r[1] == fixture.sha256 and r[2] == fixture.size
        and r[3] == fixture.size and not r[4] and r[5] and r[6] == expected_chunks
        and r[7] == fixture.size + SEALED_OVERHEAD * expected_chunks and r[8]
    ]
    actual_quota = {r for r in quota_rows if r[0] != "user" or any(r[2:])}
    total = len(rows)
    return {
        "backup_rows": total,
        "measured_rows_complete_and_laid_out": len(good),
        "orphan_chunks": orphans,
        "quota_counters_match_rows": actual_quota == expected_quota,
        "quota_site": list(site) if site else None,
        "quota_site_expected": [total, total * fixture.size, 0],
        "chunk_table_bytes": sizes[0],
        "database_bytes": sizes[1],
    }


def quota_tool(args, url):
    """The repository's own ops/photo_quota_check.py against this database."""
    done = subprocess.run(
        [sys.executable, "ops/photo_quota_check.py"],
        env={**api_environment(args, url), "ENVIRONMENT": "test"},
        capture_output=True, text=True, timeout=60,
    )
    return {"exit": done.returncode, "output": (done.stdout + done.stderr).strip()}


# ---------------------------------------------------------------- probes


def probe_window(path, start, end):
    lines = []
    for line in path.read_text().splitlines():
        row = json.loads(line)
        # Each line covers the 100 ms before its timestamp.
        if start < row["t"] <= end + 0.1:
            lines.append(row)
    rejected = sum((Counter(r["rejected"]) for r in lines), Counter())
    waits = [ms for r in lines for ms in r["pool_waits_ms"]]
    before = [json.loads(line) for line in path.read_text().splitlines()]
    before = [r["cpu_s"] for r in before if r["t"] <= start]
    keys = ("photo_inflight", "photo_account_inflight", "pool_out",
            "pool_overflow", "threads_busy", "threads_waiting")
    return {
        **{f"max_{k}": max((r[k] for r in lines), default=0) for k in keys},
        "rejected_by": dict(rejected),
        # API process CPU seconds between the last probe line before the window
        # and the last line inside it (100 ms resolution).
        "cpu_s": round(lines[-1]["cpu_s"] - before[-1], 3) if lines and before else None,
        "pool_waits": len(waits),
        "pool_wait_ms": spread(waits),
        "series": {
            "columns": ["t_ms", *keys],
            "rows": [[round((r["t"] - start) * 1000), *(r[k] for k in keys)]
                     for r in lines],
        },
    }


def server_http(path, start_line, end_line):
    """Server-side http events (qingshi.audit) logged during the window."""
    events = []
    with open(path, "rb") as log:
        for number, line in enumerate(log):
            if not start_line <= number < end_line:
                continue
            if not line.startswith(b'{"event": "http"'):
                continue
            event = json.loads(line)
            events.append([event["route"], event["status"], event["duration_ms"]])
    by = defaultdict(list)
    for route, status, ms in events:
        by[f"{route} {status}"].append(ms)
    return {key: spread(values) for key, values in sorted(by.items())}, events


def count_lines(path):
    with open(path, "rb") as log:
        return sum(1 for _ in log)


def server_errors(paths):
    """Lines in the API stderr logs that report an error or a traceback."""
    found = []
    for path in paths:
        with open(path, "rb") as log:
            found += [
                line.decode(errors="replace").rstrip()[:200]
                for line in log
                if b"Traceback" in line or b"ERROR" in line or b'"level": "error"' in line
            ]
    return found


# ---------------------------------------------------------------- scenario


def parse(name):
    flow, accounts, size, n = name.split("-")
    assert flow in ("full", "resume", "burst") and accounts in ("multi", "same")
    assert size in SIZES and n.startswith("c")
    return flow, accounts, size, int(n[1:])


def measure(args, name, number, fixtures):
    flow, mode, size, uploaders = parse(name)
    fixture = fixtures[size]
    per_uploader = max(2, math.ceil(TARGET_PHOTOS / uploaders))
    db_name = f"photo_{number:02d}_{name.replace('-', '_')}"
    pg = dict(host=str(args.pg_host), port="5432", user=args.pg_user)
    with psycopg.connect(**pg, dbname="postgres", autocommit=True) as admin:
        admin.execute(f'CREATE DATABASE "{db_name}" TEMPLATE "{args.template}"')
    url = (f"postgresql+psycopg://{args.pg_user}@/{db_name}"
           f"?host={args.pg_host}&port=5432")
    conninfo = {**pg, "dbname": db_name}

    seq = iter(range(10**6))
    accounts_n = 1 if mode == "same" else uploaders
    warm_index = accounts_n  # an extra account for the warm-up photo

    def photo(account):
        return {"seq": next(seq), "account": account, "meal_id": str(uuid4()),
                "photo_id": str(uuid4()), "sha256": fixture.sha256,
                "byte_size": fixture.size}

    by_uploader = [
        [photo(0 if mode == "same" else i) for _ in range(per_uploader)]
        for i in range(uploaders)
    ]
    warm = {"seq": -1, "account": warm_index, "meal_id": str(uuid4()),
            "photo_id": str(uuid4()), "sha256": fixture.sha256,
            "byte_size": fixture.size}
    plan = defaultdict(list)
    for photos in by_uploader:
        for p in photos:
            plan[p["account"]].append(p)
    plan[warm_index].append(warm)

    api = Api(args, url, name, "setup")
    try:
        api.wait_ready()
        accounts = setup_accounts(api.port, plan)
    finally:
        setup_exit = api.stop()

    memory = Memory()
    api = Api(args, url, name, "measure")
    rss = Sampler(lambda: memory.read(api.process.pid))
    pg_sampler = None
    try:
        rss.start()
        api.wait_ready()
        ready_rss = memory.read(api.process.pid)
        warm_up = Uploader(api.port, -1, fixture, accounts[warm_index], [warm],
                           time.perf_counter(), "full")
        warm_result = warm_up.upload(warm)
        warm_up.http.close()
        assert warm_result["complete"], warm_result
        time.sleep(0.3)
        log_mark = count_lines(api.log.name)
        base_rss = memory.read(api.process.pid)
        lock_waiters = Counter()
        with psycopg.connect(**conninfo, autocommit=True) as pg_conn:
            def pg_read():
                rows = pg_conn.execute(
                    "SELECT state, wait_event_type, wait_event || ': ' || left(query, 40)"
                    " FROM pg_stat_activity WHERE datname = current_database()"
                    " AND backend_type = 'client backend' AND pid <> pg_backend_pid()"
                ).fetchall()
                waiting = [q for _, wait, q in rows if wait == "Lock"]
                lock_waiters.update(waiting)
                return (
                    len(rows),
                    sum(s == "active" for s, _, _ in rows),
                    sum((s or "").startswith("idle in transaction") for s, _, _ in rows),
                    len(waiting),
                )
            pg_sampler = Sampler(pg_read)
            pg_sampler.start()
            load_before = [round(x, 2) for x in os.getloadavg()]
            started, ended, requests, results = run_uploaders(
                api.port, fixture, accounts, by_uploader, mode, flow)
            load_after = [round(x, 2) for x in os.getloadavg()]
            time.sleep(0.15)
            pg_sampler.stop()
        rss.stop()
        log_end = count_lines(api.log.name)
        measured = [p for photos in by_uploader for p in photos]
        checks = download_and_verify(api.port, fixture, accounts, measured)
        checks.update(database_checks(conninfo, fixture, measured))
        checks["quota_tool"] = quota_tool(args, url)
    finally:
        if pg_sampler is not None:
            pg_sampler.stop()
        rss.stop()
        measure_exit = api.stop()

    window = rss.between(started, ended)
    pg_window = pg_sampler.between(started, ended + 0.15)
    http_summary, http_events = server_http(
        args.lab / f"{name}.measure.stderr", log_mark, log_end)
    probe = probe_window(api.probe_file, started, ended)
    checks["server_error_lines"] = server_errors(
        [args.lab / f"{name}.setup.stderr", args.lab / f"{name}.measure.stderr"])
    with psycopg.connect(**pg, dbname="postgres", autocommit=True) as admin:
        admin.execute(f'DROP DATABASE "{db_name}"')

    done = [r for r in results if r["complete"]]
    by_kind = defaultdict(list)
    statuses = Counter()
    retry_after = Counter()
    for r in requests:
        statuses[f"{r[4]} {r[6]}{' ' + r[7] if r[7] else ''}"] += 1
        if r[6] == 200:
            by_kind[r[4]].append(r[1])
        elif r[6] == 429:
            by_kind["rejected_429"].append(r[1])
            retry_after[str(r[8])] += 1
    seconds = ended - started
    peak_rss = max((s[1] for s in window), default=None)
    peak_fp = max((s[2] for s in window if s[2] is not None), default=None)
    interrupted = [r for r in results if r["interruption"]]
    resume = defaultdict(lambda: {"photos": 0, "offset_as_expected": 0, "probe_429": 0})
    for r in interrupted:
        row = resume[r["interruption"]]
        row["photos"] += 1
        row["probe_429"] += r["resume_probe_429"]
        observed = r["resume_offset"]
        if type(observed) is int:
            complete_ok = r["resume_complete"] is (observed == fixture.size)
            row["offset_as_expected"] += observed in (r["expected_offsets"] or []) and complete_ok
            row.setdefault("observed_offsets", Counter())[str(observed)] += 1
    for row in resume.values():
        row["observed_offsets"] = dict(row.get("observed_offsets", {}))

    return {
        "scenario": name,
        "flow": flow,
        "accounts": mode,
        "size": size,
        "uploaders": uploaders,
        "accounts_used": accounts_n,
        "photos_per_uploader": per_uploader,
        "photos": len(results),
        "fixture": fixture.meta,
        "resume_gap_s": RESUME_GAP if flow == "resume" else None,
        "api_exit": {"setup": setup_exit, "measure": measure_exit},
        "window_s": round(seconds, 3),
        # The host is shared; 1/5/15-minute load averages around the window.
        "loadavg": {"before": load_before, "after": load_after},
        "completed": len(done),
        "success_rate": round(len(done) / len(results), 4) if results else None,
        "failed": dict(Counter(r["error"] for r in results if not r["complete"])),
        "photos_without_429": sum(r["rejected_429"] == 0 for r in done),
        "requests": len(requests),
        "requests_200": sum(r[6] == 200 for r in requests),
        "status_by_kind": dict(sorted(statuses.items())),
        "retry_after": dict(retry_after),
        "round_trips": spread([r["requests"] for r in results]),
        "round_trips_mean": round(sum(r["requests"] for r in results) / len(results), 2),
        "rejected_429_per_photo": spread([r["rejected_429"] for r in results]),
        "connections_per_photo": spread([r["connections"] for r in results]),
        "upload_ms": spread([r["active_ms"] for r in done]),
        "upload_ms_without_429": spread(
            [r["active_ms"] for r in done if r["rejected_429"] == 0]),
        "upload_ms_with_429": spread(
            [r["active_ms"] for r in done if r["rejected_429"] > 0]),
        "request_ms": {k: spread(v) for k, v in sorted(by_kind.items())},
        "throughput": {
            "photos_per_s": round(len(done) / seconds, 3),
            "mib_per_s": round(len(done) * fixture.size / seconds / 2**20, 3),
        },
        "memory": {
            "source": "proc_pid_rusage" if memory.darwin else "/proc/PID/statm",
            "api_pid_rss_ready": ready_rss[0],
            "api_pid_rss_before_window": base_rss[0],
            "api_pid_rss_peak": peak_rss,
            "api_pid_rss_peak_over_before": None if peak_rss is None else peak_rss - base_rss[0],
            "api_pid_footprint_before_window": base_rss[1],
            "api_pid_footprint_peak": peak_fp,
            "samples": len(window),
            "container": None,
        },
        "database": {
            "pg_client_backends_max": max((s[1] for s in pg_window), default=None),
            "pg_active_max": max((s[2] for s in pg_window), default=None),
            "pg_idle_in_transaction_max": max((s[3] for s in pg_window), default=None),
            "pg_lock_waits_max": max((s[4] for s in pg_window), default=None),
            "pg_samples": len(pg_window),
            # Samples in which a backend waited on a lock, by its statement.
            "pg_lock_wait_samples_by_query": dict(lock_waiters.most_common()),
            "pool_checked_out_max": probe["max_pool_out"],
            "pool_overflow_max": probe["max_pool_overflow"],
            "pool_waits": probe["pool_waits"],
            "pool_wait_ms": probe["pool_wait_ms"],
        },
        "server": {
            "photo_inflight_max": probe["max_photo_inflight"],
            "photo_account_inflight_max": probe["max_photo_account_inflight"],
            "threads_busy_max": probe["max_threads_busy"],
            "threads_waiting_max": probe["max_threads_waiting"],
            "cpu_s": probe["cpu_s"],
            "cpu_ms_per_photo": None if not done or probe["cpu_s"] is None
            else round(probe["cpu_s"] * 1000 / len(done), 1),
            "rejected_by": probe["rejected_by"],
            "http_ms": http_summary,
        },
        "resume": dict(resume),
        "checks": checks,
        "warm_up": warm_result,
        "raw": {
            "request_fields": REQUEST_FIELDS,
            "requests": sorted(requests),
            "photo_fields": PHOTO_FIELDS,
            "photos": [[r[f] for f in PHOTO_FIELDS] for r in results],
            "server_http_fields": ["route", "status", "duration_ms"],
            "server_http": http_events,
            "rss_series": series(
                [(t, a, b) for t, a, b in window], started,
                ["rss_max", "footprint_max"]),
            "pg_series": series(
                pg_window, started,
                ["backends_max", "active_max", "idle_in_tx_max", "lock_waits_max"]),
            "server_series": probe["series"],
        },
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--pg-host", type=Path, required=True)
    parser.add_argument("--pg-user", required=True)
    parser.add_argument("--template", required=True)
    parser.add_argument("--lab", type=Path, required=True)
    parser.add_argument("--fixtures", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("scenarios", nargs="*")
    args = parser.parse_args()
    names = args.scenarios or MATRIX
    for name in names:
        parse(name)
    manifest = json.loads((args.fixtures / "manifest.json").read_text())
    fixtures = {
        name: Fixture(args.fixtures, name, meta)
        for name, meta in manifest["fixtures"].items()
    }
    (args.lab / "content.key").write_bytes(os.urandom(32))
    (args.lab / "health-content.key").write_bytes(os.urandom(32))
    for key in ("content.key", "health-content.key"):
        (args.lab / key).chmod(0o600)
    (args.lab / "dispatch-epoch").write_text(str(uuid4()))
    url = f"postgresql+psycopg://{args.pg_user}@/{args.template}?host={args.pg_host}"
    (args.out / "settings.json").write_text(
        json.dumps(effective_settings(args, url), indent=2) + "\n")
    failed = False
    for number, name in enumerate(names, 1):
        began = time.time()
        result = measure(args, name, number, fixtures)
        result_path = args.out / f"{name}.json"
        result_path.write_text(
            json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n")
        if not checks_pass(result):
            print(f"scenario acceptance failed: {name}. Raw result: {result_path}", file=sys.stderr)
            failed = True
        print(
            f"{name}: {result['completed']}/{result['photos']} photos,"
            f" p95 {result['upload_ms']['p95']} ms,"
            f" 429 {result['retry_after']},"
            f" rss peak {result['memory']['api_pid_rss_peak']},"
            f" {round(time.time() - began, 1)} s",
            flush=True,
        )

    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
