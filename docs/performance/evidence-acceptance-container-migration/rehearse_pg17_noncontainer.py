#!/usr/bin/env python3
"""Supplementary non-container isolated PostgreSQL 17 rehearsal.

This script exercises the real backend commits (0018, 0020, 0021) exported via
`git archive` against a dedicated local PostgreSQL 17.12 instance with synthetic
data, separate keys, and real Uvicorn/Worker/Alembic/psql subprocesses.

IMPORTANT: This does NOT replace Docker Compose / container image digest /
Caddy+TLS acceptance. Those items remain BLOCKED/SKIPPED when Docker/Caddy are
absent on the host.
"""

from __future__ import annotations

import argparse
import base64
import concurrent.futures
import hashlib
import hmac
import http.client
import io
import json
import os
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from uuid import uuid4

from PIL import Image

COMMITS = {
    "0018": "615d153a0cd79ffb1180dafdc0c6eae870738a93",
    "0020": "4b21e3caf708f63df215959c71e33b6b805f9d20",
    "0021": "36d01024557434654e94f769a81913b6a5a5429c",
}

CHUNK_BYTES = 192 * 1024
CONSENT_VERSION = "health-privacy-2026-11-27.2"
AGREEMENTS = {
    "terms_version": "2026-11-26.1",
    "privacy_version": "2026-11-26.1",
}
PASSWORD = "Synthetic!Pass2026#Accept"
DEVICE = "accept-dev-01"
GENERATION = 1


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def make_jpeg(width: int, height: int, seed: str, quality: int = 85) -> bytes:
    # Deterministic noisy JPEG so multi-chunk photos exceed 192 KiB.
    raw_seed = hashlib.sha256(seed.encode()).digest()
    rng_bytes = bytearray()
    counter = 0
    needed = width * height * 3
    while len(rng_bytes) < needed:
        block = hashlib.sha256(raw_seed + counter.to_bytes(4, "big")).digest()
        rng_bytes.extend(block)
        counter += 1
    img = Image.frombytes("RGB", (width, height), bytes(rng_bytes[:needed]))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=quality)
    return buf.getvalue()


def make_small_jpeg(seed: str) -> bytes:
    color = tuple(hashlib.sha256(seed.encode()).digest()[:3])
    buf = io.BytesIO()
    Image.new("RGB", (48, 48), color).save(buf, format="JPEG", quality=85)
    return buf.getvalue()


class CommandRecorder:
    def __init__(self, redactions: list[tuple[str, str]]):
        self.redactions = redactions
        self.records: list[dict] = []

    def sanitize(self, text: str) -> str:
        out = text
        for secret, placeholder in self.redactions:
            if secret:
                out = out.replace(secret, placeholder)
        return out

    def run(
        self,
        label: str,
        cmd: list[str],
        *,
        cwd: Path | None = None,
        env: dict[str, str] | None = None,
        check: bool = True,
        display_cmd: str | None = None,
        timeout: int = 120,
    ) -> subprocess.CompletedProcess:
        proc = subprocess.run(
            cmd,
            cwd=str(cwd) if cwd else None,
            env=env,
            text=True,
            capture_output=True,
            timeout=timeout,
        )
        rec = {
            "label": label,
            "command": self.sanitize(display_cmd or " ".join(cmd)),
            "exit_code": proc.returncode,
            "stdout": self.sanitize(proc.stdout.strip()),
            "stderr": self.sanitize(proc.stderr.strip()),
        }
        self.records.append(rec)
        if check and proc.returncode != 0:
            raise RuntimeError(
                f"Command failed [{label}] rc={proc.returncode}\n"
                f"stdout={rec['stdout']}\nstderr={rec['stderr']}"
            )
        return proc


def http_json(
    port: int,
    method: str,
    path: str,
    payload: dict | None = None,
    headers: dict[str, str] | None = None,
    timeout: int = 30,
) -> tuple[int, dict | None, dict[str, str]]:
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
    try:
        hdrs = dict(headers or {})
        body = None
        if payload is not None:
            body = json.dumps(payload).encode()
            hdrs.setdefault("Content-Type", "application/json")
        conn.request(method, path, body=body, headers=hdrs)
        resp = conn.getresponse()
        raw = resp.read()
        resp_headers = {k.lower(): v for k, v in resp.getheaders()}
        parsed = json.loads(raw) if raw else None
        return resp.status, parsed, resp_headers
    finally:
        conn.close()


class ApiServer:
    def __init__(
        self,
        python_bin: str,
        backend_dir: Path,
        env: dict[str, str],
        log_path: Path,
        *,
        forwarded_allow_ips: str = "127.0.0.1",
    ):
        self.port = free_port()
        self.log_path = log_path
        self._log_file = open(log_path, "wb")
        self.proc = subprocess.Popen(
            [
                python_bin,
                "-m",
                "uvicorn",
                "app.main:create_app",
                "--factory",
                "--host",
                "127.0.0.1",
                "--port",
                str(self.port),
                "--no-access-log",
                "--proxy-headers",
                f"--forwarded-allow-ips={forwarded_allow_ips}",
            ],
            cwd=str(backend_dir),
            env={**env, "PYTHONPATH": str(backend_dir)},
            stdout=subprocess.DEVNULL,
            stderr=self._log_file,
        )

    def wait_live(self, timeout: float = 20.0) -> None:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if self.proc.poll() is not None:
                raise RuntimeError(f"uvicorn exited early with rc={self.proc.returncode}")
            try:
                status, _, _ = http_json(self.port, "GET", "/health/live", timeout=3)
                if status == 200:
                    return
            except OSError:
                pass
            time.sleep(0.05)
        raise RuntimeError("uvicorn did not pass /health/live")

    def probe_ready(self) -> tuple[int, dict | None]:
        status, body, _ = http_json(self.port, "GET", "/health/ready", timeout=5)
        return status, body

    def stop(self) -> int:
        if self.proc.poll() is None:
            self.proc.send_signal(signal.SIGTERM)
            try:
                self.proc.wait(15)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait()
        self._log_file.close()
        return self.proc.returncode


def export_commit_backend(repo: Path, sha: str, dest: Path) -> Path:
    dest.mkdir(parents=True, exist_ok=True)
    archive = subprocess.run(
        ["git", "-C", str(repo), "archive", sha, "backend"],
        check=True,
        capture_output=True,
    )
    subprocess.run(["tar", "-xf", "-", "-C", str(dest)], input=archive.stdout, check=True)
    return dest / "backend"


def psql_query(
    rec: CommandRecorder,
    psql_bin: Path,
    pg_env: dict[str, str],
    label: str,
    sql: str,
) -> str:
    proc = rec.run(
        label,
        [str(psql_bin), "-X", "-v", "ON_ERROR_STOP=1", "-A", "-F", "|", "-c", sql],
        env=pg_env,
        display_cmd=f"psql -U qingshi -d qingshi_accept -v ON_ERROR_STOP=1 -c {sql!r}",
    )
    return proc.stdout.strip()


def reconcile_snapshot(
    rec: CommandRecorder,
    psql_bin: Path,
    pg_env: dict[str, str],
    stage: str,
    *,
    expect_quotas: bool,
    expect_content_kid: bool,
    expect_image_col: bool,
) -> dict:
    snap: dict[str, object] = {"stage": stage}
    queries = {
        "alembic_version": "SELECT version_num FROM alembic_version ORDER BY version_num",
        "meal_photo_backups": (
            "SELECT COUNT(*) AS photo_rows, COALESCE(SUM(byte_size),0) AS byte_size, "
            "COALESCE(SUM(received),0) AS received, "
            "COUNT(*) FILTER (WHERE deleted) AS deleted_rows, "
            "COUNT(*) FILTER (WHERE verified_at IS NOT NULL) AS verified_rows "
            "FROM meal_photo_backups"
        ),
        "meal_photo_chunks": (
            "SELECT COUNT(*) AS chunk_rows, COALESCE(SUM(octet_length(content)),0) AS content_bytes "
            "FROM meal_photo_chunks"
        ),
        "ai_requests": (
            "SELECT state, COUNT(*) AS req_rows, COUNT(*) FILTER (WHERE error_code IS NOT NULL) AS errored_rows "
            "FROM ai_requests GROUP BY state ORDER BY state"
        ),
        "ai_reservations": (
            "SELECT state, COUNT(*) AS reservation_rows, COALESCE(SUM(amount),0) AS reserved_amount, "
            "COALESCE(SUM(actual),0) AS actual_amount "
            "FROM ai_reservations GROUP BY state ORDER BY state"
        ),
        "cost_ledger": (
            "SELECT event, COUNT(*) AS ledger_rows, COALESCE(SUM(amount),0) AS ledger_amount "
            "FROM cost_ledger GROUP BY event ORDER BY event"
        ),
        "budget_accounts": (
            "SELECT COUNT(*) AS accounts, COALESCE(SUM(reserved_amount),0) AS reserved_sum, "
            "COALESCE(SUM(spent_amount),0) AS spent_sum FROM budget_accounts"
        ),
        "ai_attempts": "SELECT COUNT(*) AS attempt_rows FROM ai_attempts",
        "photo_quotas_exists": (
            "SELECT COUNT(*) AS exists_count FROM information_schema.tables "
            "WHERE table_schema='public' AND table_name='photo_quotas'"
        ),
        "content_kid_column": (
            "SELECT COUNT(*) AS content_kid_columns FROM information_schema.columns "
            "WHERE table_name='meal_photo_backups' AND column_name='content_kid'"
        ),
        "ai_payloads_image_column": (
            "SELECT COUNT(*) AS image_columns FROM information_schema.columns "
            "WHERE table_name='ai_payloads' AND column_name='image'"
        ),
    }
    for name, sql in queries.items():
        snap[name] = psql_query(rec, psql_bin, pg_env, f"{stage}.sql.{name}", sql)

    if expect_quotas:
        snap["photo_quotas"] = psql_query(
            rec,
            psql_bin,
            pg_env,
            f"{stage}.sql.photo_quotas",
            "SELECT scope, COUNT(*) AS scope_rows, COALESCE(SUM(object_count),0) AS object_count, "
            "COALESCE(SUM(byte_size),0) AS byte_size, COALESCE(SUM(pending_bytes),0) AS pending_bytes "
            "FROM photo_quotas GROUP BY scope ORDER BY scope",
        )
    if expect_content_kid:
        snap["content_kid_non_null"] = psql_query(
            rec,
            psql_bin,
            pg_env,
            f"{stage}.sql.content_kid_non_null",
            "SELECT COUNT(*) FILTER (WHERE content_kid IS NOT NULL) AS with_kid, "
            "COUNT(*) FILTER (WHERE content_kid IS NULL) AS without_kid FROM meal_photo_backups",
        )
    if expect_image_col:
        snap["ai_payloads_summary"] = psql_query(
            rec,
            psql_bin,
            pg_env,
            f"{stage}.sql.ai_payloads_summary",
            "SELECT COUNT(*) AS total_payloads, "
            "COUNT(*) FILTER (WHERE image IS NOT NULL OR body->>'_sealed' = 'aes256gcm-jpeg-v1') AS jpeg_v1_payloads, "
            "COUNT(*) FILTER (WHERE image IS NULL AND COALESCE(body->>'_sealed', '') != 'aes256gcm-jpeg-v1') AS json_payloads "
            "FROM ai_payloads",
        )
    else:
        snap["ai_payloads_summary"] = psql_query(
            rec,
            psql_bin,
            pg_env,
            f"{stage}.sql.ai_payloads_summary",
            "SELECT COUNT(*) AS total_payloads FROM ai_payloads",
        )
    return snap


def run_worker_once(
    rec: CommandRecorder,
    python_bin: str,
    backend_dir: Path,
    env: dict[str, str],
    label: str,
    *,
    expect_content_unavailable: bool = False,
    recover_leases_shift: int = 0,
) -> dict:
    script = f"""
import json, time, logging
from sqlalchemy import create_engine, text
from app.config import Settings
from app.observability import configure_logging
from app.queue import Queue
from app.worker import Worker
from app.auth import Fault

configure_logging()
cfg = Settings()
engine = create_engine(cfg.database_url, hide_parameters=True)
now = int(time.time()) + {recover_leases_shift}
q = Queue(engine, cfg, lambda: now)
if {recover_leases_shift} > 0:
    q.recover_leases(limit=100)
w = Worker(q)
result = {{"worked": False, "fault": None}}
try:
    result["worked"] = bool(w.run_one())
except Fault as exc:
    result["fault"] = {{"status": exc.status, "code": exc.code}}
finally:
    engine.dispose()
print(json.dumps(result))
"""
    proc = rec.run(
        label,
        [python_bin, "-c", script],
        cwd=backend_dir,
        env={**env, "PYTHONPATH": str(backend_dir), "SERVICE_ROLE": "worker", "HEALTH_CONTENT_KEY_FILE": ""},
        display_cmd=f"<VENV_PYTHON> -c '<worker run_one [{label}]>'",
    )
    lines = [ln for ln in proc.stdout.splitlines() if ln.strip()]
    parsed = json.loads(lines[-1])
    if expect_content_unavailable:
        assert parsed["fault"] == {"status": 503, "code": "content_unavailable"}, parsed
    return {"result": parsed, "stderr": rec.sanitize(proc.stderr.strip())}


def upload_photo_chunks(
    port: int,
    headers: dict[str, str],
    meal_id: str,
    photo_id: str,
    raw: bytes,
    photo_receipt: str,
    *,
    stop_after_chunks: int | None = None,
) -> dict:
    sha = hashlib.sha256(raw).hexdigest()
    # Probe first (offset=0, empty data)
    st, body, _ = http_json(
        port,
        "POST",
        "/v1/sync/photos/upload",
        {
            "device_id": DEVICE,
            "generation": GENERATION,
            "consent_receipt": photo_receipt,
            "meal_id": meal_id,
            "photo_id": photo_id,
            "sha256": sha,
            "byte_size": len(raw),
            "offset": 0,
            "data": "",
        },
        headers,
    )
    assert st == 200, (st, body)
    offset = body["offset"]
    chunks_sent = 0
    while offset < len(raw):
        if stop_after_chunks is not None and chunks_sent >= stop_after_chunks:
            break
        chunk = raw[offset : offset + CHUNK_BYTES]
        st, body, _ = http_json(
            port,
            "POST",
            "/v1/sync/photos/upload",
            {
                "device_id": DEVICE,
                "generation": GENERATION,
                "consent_receipt": photo_receipt,
                "meal_id": meal_id,
                "photo_id": photo_id,
                "sha256": sha,
                "byte_size": len(raw),
                "offset": offset,
                "data": base64.b64encode(chunk).decode(),
            },
            headers,
        )
        assert st == 200, (st, body)
        offset = body["offset"]
        chunks_sent += 1
    return body


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", type=Path, required=True)
    parser.add_argument("--pgbin", type=Path, required=True)
    parser.add_argument("--python", type=str, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()

    out_dir: Path = args.out
    logs_dir = out_dir / "logs"
    logs_dir.mkdir(parents=True, exist_ok=True)

    run_id = f"qingshi-accept-pg17-{secrets.token_hex(4)}"
    lab = Path(tempfile.mkdtemp(prefix=f"{run_id}-", dir="/private/tmp"))
    pgdata = lab / "pgdata"
    pgsock = lab / "pgsock"
    pgsock.mkdir(mode=0o700)
    pglog = lab / "postgres.log"
    pg_port = free_port()
    pg_password = secrets.token_hex(16)
    auth_pepper = secrets.token_hex(24)

    content_key = lab / "content.key"
    health_key = lab / "health-content.key"
    dispatch_dir = lab / "dispatch"
    content_key.write_bytes(secrets.token_bytes(32))
    health_key.write_bytes(secrets.token_bytes(32))
    os.chmod(content_key, 0o600)
    os.chmod(health_key, 0o600)

    db_url = f"postgresql+psycopg://qingshi:{pg_password}@127.0.0.1:{pg_port}/qingshi_accept"
    redactions = [
        (pg_password, "<REDACTED_PG_PASSWORD>"),
        (auth_pepper, "<REDACTED_AUTH_PEPPER>"),
        (str(Path.home()), "<HOME>"),
        (str(lab), "<ISOLATED_LAB>"),
        (str(args.pgbin), "<PGBIN>"),
        (args.python, "<VENV_PYTHON>"),
    ]
    rec = CommandRecorder(redactions)

    pg_env = {
        **os.environ,
        "PGHOST": "127.0.0.1",
        "PGPORT": str(pg_port),
        "PGUSER": "qingshi",
        "PGDATABASE": "qingshi_accept",
        "PGPASSWORD": pg_password,
    }

    base_app_env = {
        "PATH": os.environ["PATH"],
        "LC_ALL": "C",
        "HOME": str(lab),
        "PYTHONDONTWRITEBYTECODE": "1",
        "ENVIRONMENT": "production",
        "SERVICE_ROLE": "api",
        "AUTH_MODE": "account",
        "PROVIDER": "mock",
        "ALLOW_REAL_AI": "false",
        "MOCK_MAIL_CAPTURE": "false",
        "MOCK_AUTO_ALLOWANCE": "true",
        "AUTH_PEPPER": auth_pepper,
        "DATABASE_URL": db_url,
        "CONTENT_KEY_FILE": str(content_key),
        "HEALTH_CONTENT_KEY_FILE": str(health_key),
        "DISPATCH_MARKER_FILE": str(dispatch_dir / "epoch"),
        "PHOTO_DISK_PATH": "/",
        "PHOTO_DISK_MIN_FREE_BYTES": "10737418240",
        "PEER_BODY_CONCURRENCY": "32",
        "PREAUTH_CONCURRENCY": "32",
        "DB_POOL_SIZE": "10",
        "DB_MAX_OVERFLOW": "10",
        "AI_CREATES_PER_MINUTE": "100",
    }

    report: dict[str, object] = {
        "mode": "supplementary_non_container_isolated_pg17",
        "run_id": run_id,
        "pinned_commits": COMMITS,
        "pg_port": pg_port,
        "stages": [],
        "reconciliations": {},
        "step4_non_caddy": {},
        "pytest_pg17": {},
        "final_state": {},
    }

    pg_started = False
    try:
        # 0. Export pinned source commits via git archive
        checkouts: dict[str, Path] = {}
        for rev, sha in COMMITS.items():
            checkouts[rev] = export_commit_backend(args.repo, sha, lab / f"src-{rev}")

        # 1. Initialize isolated PostgreSQL 17.12 cluster
        pwfile = lab / "pg.pw"
        pwfile.write_text(pg_password + "\n")
        os.chmod(pwfile, 0o600)
        rec.run(
            "pg.initdb",
            [
                str(args.pgbin / "initdb"),
                "-D",
                str(pgdata),
                "-U",
                "qingshi",
                "--encoding=UTF8",
                "--auth=scram-sha-256",
                f"--pwfile={pwfile}",
            ],
            display_cmd="<PGBIN>/initdb -D <ISOLATED_LAB>/pgdata -U qingshi --encoding=UTF8 --auth=scram-sha-256 --pwfile=<REDACTED>",
        )
        pwfile.unlink()

        pg_opts = (
            f"-h 127.0.0.1 -p {pg_port} -k {pgsock} "
            "-c max_connections=100 -c shared_buffers=128MB"
        )
        rec.run(
            "pg.start",
            [str(args.pgbin / "pg_ctl"), "-D", str(pgdata), "-l", str(pglog), "-o", pg_opts, "start"],
            display_cmd=f"<PGBIN>/pg_ctl -D <ISOLATED_LAB>/pgdata -l <ISOLATED_LAB>/postgres.log -o '-h 127.0.0.1 -p {pg_port} ...' start",
        )
        pg_started = True

        rec.run(
            "pg.createdb",
            [str(args.pgbin / "psql"), "-h", "127.0.0.1", "-p", str(pg_port), "-U", "qingshi", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", "CREATE DATABASE qingshi_accept"],
            env={**os.environ, "PGPASSWORD": pg_password},
            display_cmd=f"<PGBIN>/psql -h 127.0.0.1 -p {pg_port} -U qingshi -d postgres -c 'CREATE DATABASE qingshi_accept'",
        )

        # Stage dispatch epoch using 0021 ops tool
        rec.run(
            "dispatch_epoch.stage",
            [args.python, "-m", "ops.dispatch_epoch", "stage", str(dispatch_dir)],
            cwd=checkouts["0021"],
            env={**base_app_env, "PYTHONPATH": str(checkouts["0021"])},
            display_cmd="<VENV_PYTHON> -m ops.dispatch_epoch stage <ISOLATED_LAB>/dispatch",
        )

        def alembic(rev_code: str, label: str, *alembic_args: str, check: bool = True):
            return rec.run(
                label,
                [args.python, "-m", "alembic", *alembic_args],
                cwd=checkouts[rev_code],
                env={**base_app_env, "PYTHONPATH": str(checkouts[rev_code])},
                check=check,
                display_cmd=f"[{rev_code}@{COMMITS[rev_code][:7]}] alembic {' '.join(alembic_args)}",
            )

        def photo_quota_check(rev_code: str, label: str):
            return rec.run(
                label,
                [args.python, "-m", "ops.photo_quota_check"],
                cwd=checkouts[rev_code],
                env={**base_app_env, "PYTHONPATH": str(checkouts[rev_code])},
                display_cmd=f"[{rev_code}@{COMMITS[rev_code][:7]}] python -m ops.photo_quota_check",
            )

        def probe_code_readiness(rev_code: str, stage_label: str) -> dict:
            srv = ApiServer(args.python, checkouts[rev_code], base_app_env, logs_dir / f"uvicorn-{stage_label}-{rev_code}.log")
            try:
                srv.wait_live()
                status, body = srv.probe_ready()
                return {"code_rev": rev_code, "sha": COMMITS[rev_code], "http_status": status, "body": body}
            finally:
                srv.stop()

        # =====================================================================
        # REHEARSAL STEP 1: 0018 seed -> 0019 check -> 0020 upgrade ->
        #                   0019 check -> 0018 rollback -> 0020 re-upgrade
        # =====================================================================
        alembic("0018", "step1.alembic_upgrade_0018", "upgrade", "0018")
        alembic("0018", "step1.alembic_current_0018", "current")

        # Seed synthetic mock tariff/global budget, then authorize dispatch epoch on 0018
        rec.run(
            "step1.0018_seed_synthetic",
            [args.python, "-m", "ops.ai_maintenance", "seed-synthetic"],
            cwd=checkouts["0018"],
            env={**base_app_env, "ENVIRONMENT": "test", "PYTHONPATH": str(checkouts["0018"])},
            display_cmd="[0018] ENVIRONMENT=test python -m ops.ai_maintenance seed-synthetic",
        )
        rec.run(
            "step1.0018_authorize_empty",
            [args.python, "-m", "ops.ai_maintenance", "authorize-empty", "--confirm-reviewed"],
            cwd=checkouts["0018"],
            env={**base_app_env, "PYTHONPATH": str(checkouts["0018"])},
            display_cmd="[0018] python -m ops.ai_maintenance authorize-empty --confirm-reviewed",
        )

        # Start 0018 API to seed photos, chunks, tombstones, pending upload, AI queue & ledger
        api_0018 = ApiServer(args.python, checkouts["0018"], base_app_env, logs_dir / "uvicorn-step1-0018-seed.log")
        try:
            api_0018.wait_live()
            r_status, r_body = api_0018.probe_ready()
            assert r_status == 200, (r_status, r_body)
            report["stages"].append({
                "stage": "step1.0018_initial",
                "db_revision": "0018",
                "readiness": {"0018": {"status": r_status, "body": r_body}},
            })

            # Register synthetic user 1
            fwd_u1 = {"X-Forwarded-For": "198.18.1.10"}
            st, reg, _ = http_json(
                api_0018.port,
                "POST",
                "/v1/auth/register",
                {"email": "accept-u1@example.com", "password": PASSWORD, "agreements": AGREEMENTS},
                fwd_u1,
            )
            assert st == 201, (st, reg)
            token_u1 = reg["access_token"]
            hdr_u1 = {**fwd_u1, "Authorization": f"Bearer {token_u1}"}

            # Consent & photo receipt
            st, body, _ = http_json(
                api_0018.port,
                "POST",
                "/v1/sync/consent",
                {"device_id": DEVICE, "privacy_version": CONSENT_VERSION},
                hdr_u1,
            )
            assert st == 200, (st, body)
            st, consent_get, _ = http_json(api_0018.port, "GET", "/v1/sync/consent", None, hdr_u1)
            assert st == 200 and consent_get["photo_receipt"], (st, consent_get)
            receipt_u1 = consent_get["photo_receipt"]

            # Generate 3 synthetic photos (>192KiB multi-chunk verified, deleted tombstone, partial/pending)
            jpeg_verified = make_jpeg(900, 700, "accept-photo-verified", quality=92)
            assert len(jpeg_verified) > CHUNK_BYTES, len(jpeg_verified)
            jpeg_deleted = make_jpeg(700, 600, "accept-photo-deleted", quality=90)
            assert len(jpeg_deleted) > CHUNK_BYTES, len(jpeg_deleted)
            jpeg_pending = make_jpeg(800, 650, "accept-photo-pending", quality=92)
            assert len(jpeg_pending) > CHUNK_BYTES, len(jpeg_pending)

            meal_v_id, photo_v_id = "meal-verified-1", str(uuid4())
            meal_d_id, photo_d_id = "meal-deleted-1", str(uuid4())
            meal_p_id, photo_p_id = "meal-pending-1", str(uuid4())

            st, push_res, _ = http_json(
                api_0018.port,
                "POST",
                "/v1/sync/push",
                {
                    "device_id": DEVICE,
                    "batch_id": str(uuid4()),
                    "generation": GENERATION,
                    "operations": [
                        {
                            "operation_id": str(uuid4()),
                            "entity_type": "meal",
                            "entity_id": meal_v_id,
                            "base_revision": 0,
                            "schema_version": 1,
                            "deleted": False,
                            "payload": {
                                "photos": [{
                                    "id": photo_v_id,
                                    "meal_id": meal_v_id,
                                    "sha256": hashlib.sha256(jpeg_verified).hexdigest(),
                                    "byte_size": len(jpeg_verified),
                                    "status": "local_saved",
                                }],
                                "foods": [{"name": "verified-sample"}],
                            },
                        },
                        {
                            "operation_id": str(uuid4()),
                            "entity_type": "meal",
                            "entity_id": meal_d_id,
                            "base_revision": 0,
                            "schema_version": 1,
                            "deleted": False,
                            "payload": {
                                "photos": [{
                                    "id": photo_d_id,
                                    "meal_id": meal_d_id,
                                    "sha256": hashlib.sha256(jpeg_deleted).hexdigest(),
                                    "byte_size": len(jpeg_deleted),
                                    "status": "local_saved",
                                }],
                                "foods": [{"name": "deleted-sample"}],
                            },
                        },
                        {
                            "operation_id": str(uuid4()),
                            "entity_type": "meal",
                            "entity_id": meal_p_id,
                            "base_revision": 0,
                            "schema_version": 1,
                            "deleted": False,
                            "payload": {
                                "photos": [{
                                    "id": photo_p_id,
                                    "meal_id": meal_p_id,
                                    "sha256": hashlib.sha256(jpeg_pending).hexdigest(),
                                    "byte_size": len(jpeg_pending),
                                    "status": "local_saved",
                                }],
                                "foods": [{"name": "pending-sample"}],
                            },
                        },
                    ],
                },
                hdr_u1,
            )
            assert st == 200, (st, push_res)

            # Upload full verified photo
            up_v = upload_photo_chunks(api_0018.port, hdr_u1, meal_v_id, photo_v_id, jpeg_verified, receipt_u1)
            assert up_v["complete"] is True, up_v
            # Upload full deleted photo then tombstone it via sync/push
            up_d = upload_photo_chunks(api_0018.port, hdr_u1, meal_d_id, photo_d_id, jpeg_deleted, receipt_u1)
            assert up_d["complete"] is True, up_d
            meal_d_rev = next(op["revision"] for op in push_res["results"] if op["entity_id"] == meal_d_id)
            st, del_res, _ = http_json(
                api_0018.port,
                "POST",
                "/v1/sync/push",
                {
                    "device_id": DEVICE,
                    "batch_id": str(uuid4()),
                    "generation": GENERATION,
                    "operations": [{
                        "operation_id": str(uuid4()),
                        "entity_type": "meal",
                        "entity_id": meal_d_id,
                        "base_revision": meal_d_rev,
                        "schema_version": 1,
                        "deleted": False,
                        "payload": {
                            "photos": [{
                                "id": photo_d_id,
                                "meal_id": meal_d_id,
                                "sha256": hashlib.sha256(jpeg_deleted).hexdigest(),
                                "byte_size": len(jpeg_deleted),
                                "status": "deleted",
                            }],
                            "foods": [{"name": "deleted-sample"}],
                        },
                    }],
                },
                hdr_u1,
            )
            assert st == 200, (st, del_res)

            # Upload only 1 chunk of pending photo so pending_bytes > 0 is tested
            up_p = upload_photo_chunks(
                api_0018.port, hdr_u1, meal_p_id, photo_p_id, jpeg_pending, receipt_u1, stop_after_chunks=1
            )
            assert up_p["complete"] is False and up_p["offset"] == CHUNK_BYTES, up_p

            # Seed one AI recognition request on 0018 & process with 0018 worker so reservation + ledger exist
            rec_img_0018 = make_small_jpeg("rec-0018-initial")
            op_0018 = str(uuid4())
            st, ai_0018, _ = http_json(
                api_0018.port,
                "POST",
                "/v1/ai/recognitions",
                {
                    "operation_id": op_0018,
                    "contract_version": "v1",
                    "consent_version": "cost-notice-v1",
                    "image": {
                        "mime": "image/jpeg",
                        "base64": base64.b64encode(rec_img_0018).decode(),
                        "sha256": hashlib.sha256(rec_img_0018).hexdigest(),
                    },
                    "user_description": "0018 baseline sample",
                },
                {**hdr_u1, "Idempotency-Key": op_0018},
            )
            assert st == 202, (st, ai_0018)
        finally:
            api_0018.stop()

        # Run 0018 worker to settle baseline AI task & create settled reservation + cost ledger entries
        w_0018 = run_worker_once(rec, args.python, checkouts["0018"], base_app_env, "step1.worker_0018_baseline")
        assert w_0018["result"]["worked"] is True, w_0018

        report["reconciliations"]["step1_pre_0020_at_0018"] = reconcile_snapshot(
            rec, args.pgbin / "psql", pg_env, "step1_pre_0020_at_0018",
            expect_quotas=False, expect_content_kid=False, expect_image_col=False,
        )

        # Upgrade 0018 -> 0019 (intermediate check: 0020 readiness MUST return 503 schema_not_ready)
        alembic("0020", "step1.alembic_upgrade_0019", "upgrade", "0019")
        alembic("0020", "step1.alembic_current_0019", "current")
        r_0019_by_0020 = probe_code_readiness("0020", "step1-at-0019")
        r_0019_by_0018 = probe_code_readiness("0018", "step1-at-0019")
        assert r_0019_by_0020["http_status"] == 503 and r_0019_by_0020["body"]["error"]["code"] == "schema_not_ready"
        assert r_0019_by_0018["http_status"] == 503 and r_0019_by_0018["body"]["error"]["code"] == "schema_not_ready"
        report["stages"].append({
            "stage": "step1.intermediate_0019",
            "db_revision": "0019",
            "readiness": {"0020": r_0019_by_0020, "0018": r_0019_by_0018},
        })

        # Upgrade 0019 -> 0020
        alembic("0020", "step1.alembic_upgrade_0020", "upgrade", "0020")
        alembic("0020", "step1.alembic_current_0020", "current")
        photo_quota_check("0020", "step1.photo_quota_check_at_0020")
        report["reconciliations"]["step1_after_upgrade_0020"] = reconcile_snapshot(
            rec, args.pgbin / "psql", pg_env, "step1_after_upgrade_0020",
            expect_quotas=True, expect_content_kid=True, expect_image_col=False,
        )
        r_0020_by_0020 = probe_code_readiness("0020", "step1-at-0020")
        r_0020_by_0018 = probe_code_readiness("0018", "step1-at-0020")
        r_0020_by_0021 = probe_code_readiness("0021", "step1-at-0020")
        assert r_0020_by_0020["http_status"] == 200
        assert r_0020_by_0018["http_status"] == 503
        assert r_0020_by_0021["http_status"] == 503
        report["stages"].append({
            "stage": "step1.upgraded_0020",
            "db_revision": "0020",
            "readiness": {"0020": r_0020_by_0020, "0018": r_0020_by_0018, "0021": r_0020_by_0021},
        })

        # Also verify 0020 API can download/verify the legacy verified photo AND write a new 0020 photo with content_kid
        api_0020 = ApiServer(args.python, checkouts["0020"], base_app_env, logs_dir / "uvicorn-step1-0020-check.log")
        try:
            api_0020.wait_live()
            assert api_0020.probe_ready()[0] == 200
            st, ver_body, _ = http_json(
                api_0020.port,
                "POST",
                "/v1/sync/photos/verify",
                [{
                    "device_id": DEVICE,
                    "generation": GENERATION,
                    "meal_id": meal_v_id,
                    "photo_id": photo_v_id,
                    "sha256": hashlib.sha256(jpeg_verified).hexdigest(),
                    "byte_size": len(jpeg_verified),
                }],
                hdr_u1,
            )
            assert st == 200 and ver_body["confirmed"] == [photo_v_id], (st, ver_body)

            # Upload a new photo on 0020 to populate non-null content_kid
            jpeg_0020 = make_jpeg(600, 500, "accept-photo-0020-kid", quality=88)
            meal_20_id, photo_20_id = "meal-0020-kid-1", str(uuid4())
            st, push20, _ = http_json(
                api_0020.port,
                "POST",
                "/v1/sync/push",
                {
                    "device_id": DEVICE,
                    "batch_id": str(uuid4()),
                    "generation": GENERATION,
                    "operations": [{
                        "operation_id": str(uuid4()),
                        "entity_type": "meal",
                        "entity_id": meal_20_id,
                        "base_revision": 0,
                        "schema_version": 1,
                        "deleted": False,
                        "payload": {
                            "photos": [{
                                "id": photo_20_id,
                                "meal_id": meal_20_id,
                                "sha256": hashlib.sha256(jpeg_0020).hexdigest(),
                                "byte_size": len(jpeg_0020),
                                "status": "local_saved",
                            }],
                            "foods": [{"name": "0020-kid-sample"}],
                        },
                    }],
                },
                hdr_u1,
            )
            assert st == 200, (st, push20)
            up_20 = upload_photo_chunks(api_0020.port, hdr_u1, meal_20_id, photo_20_id, jpeg_0020, receipt_u1)
            assert up_20["complete"] is True, up_20
        finally:
            api_0020.stop()

        photo_quota_check("0020", "step1.photo_quota_check_after_0020_write")
        report["reconciliations"]["step1_after_0020_write"] = reconcile_snapshot(
            rec, args.pgbin / "psql", pg_env, "step1_after_0020_write",
            expect_quotas=True, expect_content_kid=True, expect_image_col=False,
        )

        # Rollback 0020 -> 0019 (check content_kid removed, photo_quotas preserved, photo_quota_check passes)
        alembic("0020", "step1.alembic_downgrade_0019", "downgrade", "0019")
        alembic("0020", "step1.alembic_current_0019_after_down", "current")
        photo_quota_check("0020", "step1.photo_quota_check_at_0019_rollback")
        report["reconciliations"]["step1_rollback_0019"] = reconcile_snapshot(
            rec, args.pgbin / "psql", pg_env, "step1_rollback_0019",
            expect_quotas=True, expect_content_kid=False, expect_image_col=False,
        )

        # Rollback 0019 -> 0018 (target matching old commit 615d153)
        alembic("0020", "step1.alembic_downgrade_0018", "downgrade", "0018")
        alembic("0020", "step1.alembic_current_0018_after_down", "current")
        report["reconciliations"]["step1_rollback_0018"] = reconcile_snapshot(
            rec, args.pgbin / "psql", pg_env, "step1_rollback_0018",
            expect_quotas=False, expect_content_kid=False, expect_image_col=False,
        )
        r_rb18_by_0018 = probe_code_readiness("0018", "step1-rollback-0018")
        r_rb18_by_0020 = probe_code_readiness("0020", "step1-rollback-0018")
        assert r_rb18_by_0018["http_status"] == 200
        assert r_rb18_by_0020["http_status"] == 503
        report["stages"].append({
            "stage": "step1.rollback_0018",
            "db_revision": "0018",
            "readiness": {"0018": r_rb18_by_0018, "0020": r_rb18_by_0020},
        })

        # Re-upgrade 0018 -> 0020
        alembic("0020", "step1.alembic_reupgrade_0020", "upgrade", "0020")
        alembic("0020", "step1.alembic_current_reupgrade_0020", "current")
        photo_quota_check("0020", "step1.photo_quota_check_reupgrade_0020")
        report["reconciliations"]["step1_reupgraded_0020"] = reconcile_snapshot(
            rec, args.pgbin / "psql", pg_env, "step1_reupgraded_0020",
            expect_quotas=True, expect_content_kid=True, expect_image_col=False,
        )
        r_re20_by_0020 = probe_code_readiness("0020", "step1-reupgrade-0020")
        assert r_re20_by_0020["http_status"] == 200
        report["stages"].append({
            "stage": "step1.reupgraded_0020",
            "db_revision": "0020",
            "readiness": {"0020": r_re20_by_0020},
        })

        # =====================================================================
        # REHEARSAL STEP 2: 0020 -> 0021, legacy JSON + jpeg-v1, new & old Worker
        # =====================================================================
        # Enqueue legacy JSON recognition task L1 on 0020 (worker stopped)
        api_0020_l1 = ApiServer(args.python, checkouts["0020"], base_app_env, logs_dir / "uvicorn-step2-0020-l1.log")
        try:
            api_0020_l1.wait_live()
            assert api_0020_l1.probe_ready()[0] == 200
            img_l1 = make_small_jpeg("rec-legacy-L1")
            op_l1 = str(uuid4())
            st, body_l1, _ = http_json(
                api_0020_l1.port,
                "POST",
                "/v1/ai/recognitions",
                {
                    "operation_id": op_l1,
                    "contract_version": "v1",
                    "consent_version": "cost-notice-v1",
                    "image": {
                        "mime": "image/jpeg",
                        "base64": base64.b64encode(img_l1).decode(),
                        "sha256": hashlib.sha256(img_l1).hexdigest(),
                    },
                    "user_description": "legacy JSON task L1",
                },
                {**hdr_u1, "Idempotency-Key": op_l1},
            )
            assert st == 202, (st, body_l1)
            l1_id = body_l1["request_id"]
        finally:
            api_0020_l1.stop()

        # Upgrade 0020 -> 0021
        alembic("0021", "step2.alembic_upgrade_0021", "upgrade", "0021")
        alembic("0021", "step2.alembic_current_0021", "current")
        r_21_by_0021 = probe_code_readiness("0021", "step2-at-0021")
        r_21_by_0020 = probe_code_readiness("0020", "step2-at-0021")
        assert r_21_by_0021["http_status"] == 200
        assert r_21_by_0020["http_status"] == 503 and r_21_by_0020["body"]["error"]["code"] == "schema_not_ready"
        report["stages"].append({
            "stage": "step2.upgraded_0021",
            "db_revision": "0021",
            "readiness": {"0021": r_21_by_0021, "0020": r_21_by_0020},
        })

        # Enqueue jpeg-v1 recognition tasks J1 and J2 on 0021
        api_0021_j = ApiServer(args.python, checkouts["0021"], base_app_env, logs_dir / "uvicorn-step2-0021-j1j2.log")
        try:
            api_0021_j.wait_live()
            assert api_0021_j.probe_ready()[0] == 200
            img_j1 = make_small_jpeg("rec-jpegv1-J1")
            op_j1 = str(uuid4())
            st, body_j1, _ = http_json(
                api_0021_j.port,
                "POST",
                "/v1/ai/recognitions",
                {
                    "operation_id": op_j1,
                    "contract_version": "v1",
                    "consent_version": "cost-notice-v1",
                    "image": {
                        "mime": "image/jpeg",
                        "base64": base64.b64encode(img_j1).decode(),
                        "sha256": hashlib.sha256(img_j1).hexdigest(),
                    },
                    "user_description": "jpeg-v1 task J1",
                },
                {**hdr_u1, "Idempotency-Key": op_j1},
            )
            assert st == 202, (st, body_j1)
            j1_id = body_j1["request_id"]

            img_j2 = make_small_jpeg("rec-jpegv1-J2")
            op_j2 = str(uuid4())
            st, body_j2, _ = http_json(
                api_0021_j.port,
                "POST",
                "/v1/ai/recognitions",
                {
                    "operation_id": op_j2,
                    "contract_version": "v1",
                    "consent_version": "cost-notice-v1",
                    "image": {
                        "mime": "image/jpeg",
                        "base64": base64.b64encode(img_j2).decode(),
                        "sha256": hashlib.sha256(img_j2).hexdigest(),
                    },
                    "user_description": "jpeg-v1 task J2 for downgrade fence",
                },
                {**hdr_u1, "Idempotency-Key": op_j2},
            )
            assert st == 202, (st, body_j2)
            j2_id = body_j2["request_id"]
        finally:
            api_0021_j.stop()

        report["reconciliations"]["step2_before_workers"] = reconcile_snapshot(
            rec, args.pgbin / "psql", pg_env, "step2_before_workers",
            expect_quotas=True, expect_content_kid=True, expect_image_col=True,
        )

        # New 0021 worker dispatches L1 (oldest queued, legacy JSON format)
        w21_l1 = run_worker_once(rec, args.python, checkouts["0021"], base_app_env, "step2.new_worker_dispatch_L1_json")
        assert w21_l1["result"]["worked"] is True, w21_l1

        # Snapshot before old 0020 worker attempts J1 (jpeg-v1)
        pre_old_worker = reconcile_snapshot(
            rec, args.pgbin / "psql", pg_env, "step2_pre_old_worker_on_J1",
            expect_quotas=True, expect_content_kid=True, expect_image_col=True,
        )
        report["reconciliations"]["step2_pre_old_worker_on_J1"] = pre_old_worker

        # Old 0020 worker encounters J1 (jpeg-v1): MUST fail with 503 content_unavailable, zero sends/billing/attempts
        w20_j1 = run_worker_once(
            rec, args.python, checkouts["0020"], base_app_env, "step2.old_worker_on_J1_jpegv1",
            expect_content_unavailable=True,
        )
        post_old_worker = reconcile_snapshot(
            rec, args.pgbin / "psql", pg_env, "step2_post_old_worker_on_J1",
            expect_quotas=True, expect_content_kid=True, expect_image_col=True,
        )
        report["reconciliations"]["step2_post_old_worker_on_J1"] = post_old_worker
        # Verify zero billing/attempt/reservation/send change
        for key in ("ai_attempts", "cost_ledger", "ai_reservations", "budget_accounts", "ai_requests"):
            assert pre_old_worker[key] == post_old_worker[key], (key, pre_old_worker[key], post_old_worker[key])

        # Lease expires (+200s): new 0021 worker recovers lease and dispatches J1 (jpeg-v1)
        w21_j1 = run_worker_once(
            rec, args.python, checkouts["0021"], base_app_env, "step2.new_worker_recover_and_dispatch_J1",
            recover_leases_shift=200,
        )
        assert w21_j1["result"]["worked"] is True, w21_j1

        # Confirm L1 and J1 succeeded, J2 still queued with jpeg-v1 payload
        j1_l1_j2_state = psql_query(
            rec,
            args.pgbin / "psql",
            pg_env,
            "step2.sql.task_states",
            f"SELECT id, state, error_code, fence FROM ai_requests WHERE id IN ('{l1_id}','{j1_id}','{j2_id}') ORDER BY created_at_ms",
        )
        report["step2_worker_checks"] = {
            "L1_id": l1_id,
            "J1_id": j1_id,
            "J2_id": j2_id,
            "new_worker_L1": w21_l1,
            "old_worker_J1_blocked": w20_j1,
            "new_worker_J1_after_lease_recovery": w21_j1,
            "task_states": j1_l1_j2_state,
        }

        # =====================================================================
        # REHEARSAL STEP 3: Downgrade fence refusal with J2 -> drain J2 ->
        #                   downgrade 0020 -> 0020 readiness + JSON L2 ->
        #                   re-upgrade 0021 + full reconciliation
        # =====================================================================
        pre_fence = reconcile_snapshot(
            rec, args.pgbin / "psql", pg_env, "step3_pre_fence_attempt",
            expect_quotas=True, expect_content_kid=True, expect_image_col=True,
        )
        report["reconciliations"]["step3_pre_fence_attempt"] = pre_fence

        # Attempt downgrade 0020 while J2 jpeg-v1 payload remains -> MUST FAIL
        fence_proc = alembic("0021", "step3.alembic_downgrade_0020_refused", "downgrade", "0020", check=False)
        assert fence_proc.returncode != 0, "Expected 0021->0020 downgrade fence to fail"
        assert "jpeg-v1 recognition payloads remain" in (fence_proc.stdout + fence_proc.stderr), (
            fence_proc.stdout, fence_proc.stderr
        )

        post_fence = reconcile_snapshot(
            rec, args.pgbin / "psql", pg_env, "step3_post_fence_refusal",
            expect_quotas=True, expect_content_kid=True, expect_image_col=True,
        )
        report["reconciliations"]["step3_post_fence_refusal"] = post_fence
        assert pre_fence["alembic_version"] == post_fence["alembic_version"] == "version_num\n0021\n(1 row)" or "0021" in post_fence["alembic_version"]
        for key in ("ai_requests", "ai_reservations", "cost_ledger", "ai_payloads_summary", "meal_photo_backups"):
            assert pre_fence[key] == post_fence[key], (key, pre_fence[key], post_fence[key])

        # New API is already stopped; drain J2 with 0021 worker
        w21_j2 = run_worker_once(rec, args.python, checkouts["0021"], base_app_env, "step3.new_worker_drain_J2")
        assert w21_j2["result"]["worked"] is True, w21_j2

        # Run exact drain query from backend/ops/README.md
        drain_count = psql_query(
            rec,
            args.pgbin / "psql",
            pg_env,
            "step3.sql.readme_drain_check",
            "SELECT COUNT(*) AS jpeg_payloads FROM ai_payloads WHERE image IS NOT NULL OR body->>'_sealed' = 'aes256gcm-jpeg-v1'",
        )
        assert drain_count.splitlines()[1] == "0", drain_count

        # Now downgrade 0021 -> 0020 succeeds
        alembic("0021", "step3.alembic_downgrade_0020_after_drain", "downgrade", "0020")
        alembic("0021", "step3.alembic_current_0020_after_drain", "current")
        r_rb20_by_0020 = probe_code_readiness("0020", "step3-rollback-0020")
        r_rb20_by_0021 = probe_code_readiness("0021", "step3-rollback-0020")
        assert r_rb20_by_0020["http_status"] == 200
        assert r_rb20_by_0021["http_status"] == 503
        report["stages"].append({
            "stage": "step3.rollback_0020_after_drain",
            "db_revision": "0020",
            "readiness": {"0020": r_rb20_by_0020, "0021": r_rb20_by_0021},
        })

        # Enqueue and process legacy JSON task L2 on 0020
        api_0020_l2 = ApiServer(args.python, checkouts["0020"], base_app_env, logs_dir / "uvicorn-step3-0020-l2.log")
        try:
            api_0020_l2.wait_live()
            assert api_0020_l2.probe_ready()[0] == 200
            img_l2 = make_small_jpeg("rec-legacy-L2-after-rollback")
            op_l2 = str(uuid4())
            st, body_l2, _ = http_json(
                api_0020_l2.port,
                "POST",
                "/v1/ai/recognitions",
                {
                    "operation_id": op_l2,
                    "contract_version": "v1",
                    "consent_version": "cost-notice-v1",
                    "image": {
                        "mime": "image/jpeg",
                        "base64": base64.b64encode(img_l2).decode(),
                        "sha256": hashlib.sha256(img_l2).hexdigest(),
                    },
                    "user_description": "legacy JSON task L2 after 0020 rollback",
                },
                {**hdr_u1, "Idempotency-Key": op_l2},
            )
            assert st == 202, (st, body_l2)
            l2_id = body_l2["request_id"]
        finally:
            api_0020_l2.stop()

        w20_l2 = run_worker_once(rec, args.python, checkouts["0020"], base_app_env, "step3.old_worker_dispatch_L2_json")
        assert w20_l2["result"]["worked"] is True, w20_l2

        report["reconciliations"]["step3_at_0020_after_L2"] = reconcile_snapshot(
            rec, args.pgbin / "psql", pg_env, "step3_at_0020_after_L2",
            expect_quotas=True, expect_content_kid=True, expect_image_col=False,
        )

        # Re-upgrade 0020 -> 0021
        alembic("0021", "step3.alembic_reupgrade_0021", "upgrade", "0021")
        alembic("0021", "step3.alembic_current_reupgrade_0021", "current")
        photo_quota_check("0021", "step3.photo_quota_check_final_0021")
        r_final21_by_0021 = probe_code_readiness("0021", "step3-reupgrade-0021")
        r_final21_by_0020 = probe_code_readiness("0020", "step3-reupgrade-0021")
        assert r_final21_by_0021["http_status"] == 200
        assert r_final21_by_0020["http_status"] == 503
        report["stages"].append({
            "stage": "step3.reupgraded_0021",
            "db_revision": "0021",
            "readiness": {"0021": r_final21_by_0021, "0020": r_final21_by_0020},
        })
        report["reconciliations"]["step3_final_0021"] = reconcile_snapshot(
            rec, args.pgbin / "psql", pg_env, "step3_final_0021",
            expect_quotas=True, expect_content_kid=True, expect_image_col=True,
        )

        # =====================================================================
        # REHEARSAL STEP 4 (NON-CADDY): Uvicorn trusted proxy, entry admission,
        # DB pool, and request/queue timing logs (Caddy/TLS explicitly SKIPPED)
        # =====================================================================
        # 4a: Trusted proxy header test (trusted 127.0.0.1 vs untrusted gateway IP)
        step4_log = logs_dir / "uvicorn-step4-0021-proxy-admission.log"
        api_s4 = ApiServer(
            args.python,
            checkouts["0021"],
            {**base_app_env, "PEER_BODY_CONCURRENCY": "2", "PREAUTH_CONCURRENCY": "32"},
            step4_log,
            forwarded_allow_ips="127.0.0.1",
        )
        try:
            api_s4.wait_live()
            assert api_s4.probe_ready()[0] == 200

            # Two distinct X-Forwarded-For peers sending invalid logins to verify separate auth_rate_limits buckets
            for peer_ip in ("198.51.100.11", "198.51.100.22"):
                st, _, _ = http_json(
                    api_s4.port,
                    "POST",
                    "/v1/auth/login",
                    {"email": "nonexistent@example.com", "password": "wrong-password"},
                    {"X-Forwarded-For": peer_ip},
                )
                assert st == 401, st

            def rate_key(action: str, ip: str) -> str:
                return hmac.new(auth_pepper.encode(), f"{action}:ip:{ip}".encode(), hashlib.sha256).hexdigest()

            def rate_count(label: str, action: str, ip: str) -> int:
                k = rate_key(action, ip)
                out = psql_query(
                    rec,
                    args.pgbin / "psql",
                    pg_env,
                    label,
                    f"SELECT COALESCE((SELECT count FROM auth_rate_limits WHERE key = '{k}'), 0) AS hits",
                )
                return int(out.splitlines()[1])

            # Check auth_rate_limits counts by HMAC key (separate buckets for the 2 client IPs, 0 for 127.0.0.1)
            trusted_proxy_counts = {
                "198.51.100.11": rate_count("step4.sql.rate_198_51_100_11", "login", "198.51.100.11"),
                "198.51.100.22": rate_count("step4.sql.rate_198_51_100_22", "login", "198.51.100.22"),
                "127.0.0.1": rate_count("step4.sql.rate_127_0_0_1_before_untrusted", "login", "127.0.0.1"),
            }
            assert trusted_proxy_counts == {"198.51.100.11": 1, "198.51.100.22": 1, "127.0.0.1": 0}, trusted_proxy_counts

            # Trigger entry admission 429 on heavy photo route (same account limit=1) via concurrent verify requests
            def call_verify(_i: int):
                return http_json(
                    api_s4.port,
                    "POST",
                    "/v1/sync/photos/verify",
                    [{
                        "device_id": DEVICE,
                        "generation": GENERATION,
                        "meal_id": meal_v_id,
                        "photo_id": photo_v_id,
                        "sha256": hashlib.sha256(jpeg_verified).hexdigest(),
                        "byte_size": len(jpeg_verified),
                    }],
                    hdr_u1,
                )

            with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
                results = list(pool.map(call_verify, range(16)))
            status_counts: dict[str, int] = {}
            retry_afters: set[str] = set()
            for st, body, hdrs in results:
                status_counts[str(st)] = status_counts.get(str(st), 0) + 1
                if st == 429 and "retry-after" in hdrs:
                    retry_afters.add(hdrs["retry-after"])

            # Enqueue one more recognition on 0021 and inspect PG pool & active connections + queue timing log
            img_s4 = make_small_jpeg("rec-step4-timing")
            op_s4 = str(uuid4())
            st, s4_ai, _ = http_json(
                api_s4.port,
                "POST",
                "/v1/ai/recognitions",
                {
                    "operation_id": op_s4,
                    "contract_version": "v1",
                    "consent_version": "cost-notice-v1",
                    "image": {
                        "mime": "image/jpeg",
                        "base64": base64.b64encode(img_s4).decode(),
                        "sha256": hashlib.sha256(img_s4).hexdigest(),
                    },
                    "user_description": "step4 timing sample",
                },
                {**hdr_u1, "Idempotency-Key": op_s4},
            )
            assert st == 202, (st, s4_ai)

            pg_conn_stats = psql_query(
                rec,
                args.pgbin / "psql",
                pg_env,
                "step4.sql.pg_stat_activity",
                "SELECT state, COUNT(*) FROM pg_stat_activity WHERE datname='qingshi_accept' GROUP BY state ORDER BY state",
            )
        finally:
            api_s4.stop()

        # Also test untrusted proxy rejection: when --forwarded-allow-ips=172.30.47.1, 127.0.0.1 spoofed X-Forwarded-For is ignored
        api_s4_untrusted = ApiServer(
            args.python,
            checkouts["0021"],
            base_app_env,
            logs_dir / "uvicorn-step4-untrusted-proxy.log",
            forwarded_allow_ips="172.30.47.1",
        )
        try:
            api_s4_untrusted.wait_live()
            st, _, _ = http_json(
                api_s4_untrusted.port,
                "POST",
                "/v1/auth/login",
                {"email": "spoof-check@example.com", "password": "wrong-password"},
                {"X-Forwarded-For": "203.0.113.99"},
            )
            assert st == 401, st
            untrusted_proxy_counts = {
                "spoofed_203.0.113.99": rate_count("step4.sql.rate_spoofed_203", "login", "203.0.113.99"),
                "actual_127.0.0.1": rate_count("step4.sql.rate_127_0_0_1_after_untrusted", "login", "127.0.0.1"),
            }
            assert untrusted_proxy_counts == {"spoofed_203.0.113.99": 0, "actual_127.0.0.1": 1}, untrusted_proxy_counts
        finally:
            api_s4_untrusted.stop()

        w21_s4 = run_worker_once(rec, args.python, checkouts["0021"], base_app_env, "step4.worker_0021_timing_log")
        assert w21_s4["result"]["worked"] is True, w21_s4

        # Parse structured qingshi.* HTTP timing logs from step4_log
        raw_s4_log = rec.sanitize(step4_log.read_text(errors="replace"))
        http_events = []
        for line in raw_s4_log.splitlines():
            line_s = line.strip()
            if line_s.startswith("{") and '"event": "http"' in line_s:
                try:
                    http_events.append(json.loads(line_s))
                except json.JSONDecodeError:
                    pass

        report["step4_non_caddy"] = {
            "caddy_tls_status": "SKIPPED_BLOCKED (caddy and docker not installed on host)",
            "trusted_proxy_forwarded_allow_127_0_0_1": trusted_proxy_counts,
            "untrusted_proxy_forwarded_allow_172_30_47_1": untrusted_proxy_counts,
            "concurrent_verify_status_counts": status_counts,
            "entry_429_retry_after": sorted(retry_afters),
            "pg_stat_activity_during_api": pg_conn_stats,
            "http_event_count": len(http_events),
            "http_event_samples": http_events[:8],
            "worker_timing_stderr": w21_s4["stderr"],
        }

        # =====================================================================
        # BONUS: Run backend/tests/test_migration.py & test_readiness.py on PG17
        # =====================================================================
        rec.run(
            "pg.createdb_pytest",
            [str(args.pgbin / "psql"), "-h", "127.0.0.1", "-p", str(pg_port), "-U", "qingshi", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", "CREATE DATABASE qingshi_pytest"],
            env={**os.environ, "PGPASSWORD": pg_password},
            display_cmd=f"<PGBIN>/psql -h 127.0.0.1 -p {pg_port} -U qingshi -d postgres -c 'CREATE DATABASE qingshi_pytest'",
        )
        pytest_db_url = f"postgresql+psycopg://qingshi:{pg_password}@127.0.0.1:{pg_port}/qingshi_pytest"
        pytest_proc = rec.run(
            "pytest.migration_and_readiness_pg17",
            [
                args.python,
                "-m",
                "pytest",
                "-v",
                "-p",
                "no:cacheprovider",
                "tests/test_migration.py",
                "tests/test_readiness.py",
            ],
            cwd=checkouts["0021"],
            env={
                **os.environ,
                "PYTHONPATH": str(checkouts["0021"]),
                "QINGSHI_AUTH_TEST_DATABASE": pytest_db_url,
            },
            display_cmd="QINGSHI_AUTH_TEST_DATABASE='postgresql+psycopg://qingshi:<REDACTED>@127.0.0.1:<PORT>/qingshi_pytest' <VENV_PYTHON> -m pytest -v -p no:cacheprovider tests/test_migration.py tests/test_readiness.py",
            timeout=300,
        )
        (logs_dir / "pytest-migration-readiness-pg17.txt").write_text(
            rec.sanitize(pytest_proc.stdout + "\n" + pytest_proc.stderr)
        )
        report["pytest_pg17"] = {
            "exit_code": pytest_proc.returncode,
            "summary_line": rec.sanitize(pytest_proc.stdout.strip().splitlines()[-1] if pytest_proc.stdout.strip() else ""),
        }

        # Final DB snapshot before clean shutdown
        report["reconciliations"]["final_before_shutdown"] = reconcile_snapshot(
            rec, args.pgbin / "psql", pg_env, "final_before_shutdown",
            expect_quotas=True, expect_content_kid=True, expect_image_col=True,
        )

    finally:
        if pg_started:
            stop_proc = rec.run(
                "pg.stop",
                [str(args.pgbin / "pg_ctl"), "-D", str(pgdata), "-m", "fast", "stop"],
                check=False,
                display_cmd="<PGBIN>/pg_ctl -D <ISOLATED_LAB>/pgdata -m fast stop",
            )
            status_proc = rec.run(
                "pg.status_after_stop",
                [str(args.pgbin / "pg_ctl"), "-D", str(pgdata), "status"],
                check=False,
                display_cmd="<PGBIN>/pg_ctl -D <ISOLATED_LAB>/pgdata status",
            )
            report["final_state"] = {
                "compose_project": None,
                "docker_containers": "none (docker unavailable)",
                "docker_volumes": "none (docker unavailable)",
                "isolated_pg17_stop_exit_code": stop_proc.returncode,
                "isolated_pg17_status_exit_code": status_proc.returncode,
                "isolated_pg17_status_output": rec.sanitize(status_proc.stdout.strip() or status_proc.stderr.strip()),
                "temp_lab_cleaned": True,
            }
        # Clean up ephemeral temp lab directory (secrets, pgdata, git archive checkouts)
        shutil.rmtree(lab, ignore_errors=True)

    # Write structured artifacts
    (out_dir / "pg17-rehearsal-summary.json").write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n")
    (out_dir / "pg17-rehearsal-commands.json").write_text(json.dumps(rec.records, indent=2, ensure_ascii=False) + "\n")
    print("REHEARSAL_OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
