#!/usr/bin/env python3
"""Official server container acceptance runner: Steps 2, 3, and 4.

Uses `isolated_lifecycle.IsolatedLifecycle` (P1 exclusive ownership + P2 strict
`false|exited|0` DB stop verification).

Steps executed:
- Step 2: 0020 -> 0021 upgrade (reusing verified Step 1 0020 digest + building
  pinned 0021 digest from 36d0102), dual-format JSON & jpeg-v1 Worker handling,
  old 0020 Worker encountering jpeg-v1 with offline upstream stand-in verifying
  content_unavailable + zero upstream calls / attempts / billing / send-limits,
  lease recovery and settlement by new 0021 Worker.
- Step 3: 0021 -> 0020 downgrade fence refusal with jpeg-v1 queued (non-zero,
  schema & data unchanged), stop new API, drain by new 0021 Worker, verify
  README drain SQL == 0, downgrade to 0020, verify 0020 readiness & legacy JSON
  task handling, re-upgrade to 0021 and full reconciliation.
- Step 4: Isolated Caddy/TLS instance on dedicated loopback port with ephemeral
  self-signed test cert (leaving host Caddy/:443 untouched); real TLS requests
  from two distinct loopback source IPs with spoofed forwarding headers to check
  trusted proxy, entry admission 429 + Retry-After on every 429, PostgreSQL
  pg_stat_activity & DB pool sampling under TLS load, and structured HTTP /
  Worker queue / upstream latency logs.
"""

from __future__ import annotations

import argparse
import base64
import concurrent.futures
import hashlib
import hmac
import http.client
import json
import os
import secrets
import signal
import socket
import ssl
import subprocess
import sys
import tarfile
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parent))
from isolated_lifecycle import CommandResult, IsolatedLifecycle

COMMIT_0020 = "4b21e3caf708f63df215959c71e33b6b805f9d20"
COMMIT_0021 = "36d01024557434654e94f769a81913b6a5a5429c"
IMG_0020_VERIFIED_REF = (
    "qingshi-accept-d1@sha256:50fa5abb4fffd1075ea23b1828581032301ec1aa8a2caa4ee5ee03f570b24105"
)
IMG_0020_VERIFIED_ID = (
    "sha256:50fa5abb4fffd1075ea23b1828581032301ec1aa8a2caa4ee5ee03f570b24105"
)
POSTGRES_IMAGE_REF = (
    "postgres@sha256:304ab813518754228f9f792f79d6da36359b82d8ecf418096c636725f8c930ad"
)
CADDY_BIN = "/opt/qingshi-stage/bin/caddy"
ISOLATED_SUBNET = "172.30.92.0/24"
ISOLATED_GATEWAY = "172.30.92.1"
CHUNK_BYTES = 192 * 1024
CONSENT_VERSION = "health-privacy-2026-11-27.2"
AGREEMENTS = {
    "terms_version": "2026-11-26.1",
    "privacy_version": "2026-11-26.1",
}
PASSWORD = "Synthetic!Pass2026#AcceptD24"
DEVICE = "accept-d24-dev-01"
GENERATION = 1
CST = timezone(timedelta(hours=8))


def pick_free_loopback_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


class Recorder:
    def __init__(self, redactions: list[tuple[str, str]]):
        self.redactions = redactions
        self.commands: list[dict] = []

    def sanitize(self, text: str) -> str:
        out = text
        for raw, mask in self.redactions:
            if raw:
                out = out.replace(raw, mask)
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
        timeout: int = 300,
    ) -> subprocess.CompletedProcess:
        proc = subprocess.run(
            cmd,
            cwd=str(cwd) if cwd else None,
            env=env,
            text=True,
            capture_output=True,
            timeout=timeout,
        )
        self.commands.append(
            {
                "label": label,
                "command": self.sanitize(display_cmd or " ".join(cmd)),
                "exit_code": proc.returncode,
                "stdout": self.sanitize(proc.stdout.strip()),
                "stderr": self.sanitize(proc.stderr.strip()),
            }
        )
        if check and proc.returncode != 0:
            raise RuntimeError(
                f"Command failed [{label}] rc={proc.returncode}\n"
                f"stdout={self.commands[-1]['stdout']}\nstderr={self.commands[-1]['stderr']}"
            )
        return proc

    def lifecycle_runner(
        self,
        label: str,
        cmd: list[str],
        cwd: Path | None,
        env: dict[str, str] | None,
        display: str | None,
    ) -> CommandResult:
        proc = self.run(label, cmd, cwd=cwd, env=env, check=False, display_cmd=display)
        return CommandResult(proc.returncode, proc.stdout, proc.stderr)


def http_json(
    port: int,
    method: str,
    path: str,
    payload: object | None = None,
    headers: dict[str, str] | None = None,
    *,
    tls_context: ssl.SSLContext | None = None,
    source_ip: str | None = None,
    timeout: int = 30,
) -> tuple[int, dict | None, dict[str, str]]:
    source_addr = (source_ip, 0) if source_ip else None
    if tls_context is not None:
        conn = http.client.HTTPSConnection(
            "127.0.0.1", port, timeout=timeout, context=tls_context, source_address=source_addr
        )
    else:
        conn = http.client.HTTPConnection(
            "127.0.0.1", port, timeout=timeout, source_address=source_addr
        )
    try:
        hdrs = dict(headers or {})
        body = None
        if payload is not None:
            body = json.dumps(payload).encode()
            hdrs.setdefault("Content-Type", "application/json")
        conn.request(method, path, body=body, headers=hdrs)
        resp = conn.getresponse()
        raw = resp.read()
        resp_hdrs = {k.lower(): v for k, v in resp.getheaders()}
        parsed = None
        if raw:
            try:
                parsed = json.loads(raw)
            except ValueError:
                parsed = {"_raw": raw.decode("utf-8", errors="replace")}
        return resp.status, parsed, resp_hdrs
    finally:
        conn.close()


def wait_http_live(port: int, *, tls_context: ssl.SSLContext | None = None, timeout: float = 40.0) -> None:
    deadline = time.monotonic() + timeout
    last_err = None
    while time.monotonic() < deadline:
        try:
            st, _, _ = http_json(port, "GET", "/health/live", tls_context=tls_context, timeout=3)
            if st == 200:
                return
        except OSError as exc:
            last_err = exc
        time.sleep(0.2)
    raise RuntimeError(f"/health/live did not respond 200 on 127.0.0.1:{port}: {last_err}")


def probe_ready(port: int, *, tls_context: ssl.SSLContext | None = None) -> tuple[int, dict | None, dict[str, str]]:
    return http_json(port, "GET", "/health/ready", tls_context=tls_context, timeout=10)


def upload_photo_chunks(
    port: int,
    headers: dict[str, str],
    meal_id: str,
    photo_id: str,
    raw: bytes,
    consent_receipt: str,
) -> dict:
    sha = hashlib.sha256(raw).hexdigest()
    st, body, _ = http_json(
        port,
        "POST",
        "/v1/sync/photos/upload",
        {
            "device_id": DEVICE,
            "generation": GENERATION,
            "consent_receipt": consent_receipt,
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
    while offset < len(raw):
        chunk = raw[offset : offset + CHUNK_BYTES]
        st, body, _ = http_json(
            port,
            "POST",
            "/v1/sync/photos/upload",
            {
                "device_id": DEVICE,
                "generation": GENERATION,
                "consent_receipt": consent_receipt,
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
    return body


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--tar-0021", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()

    out_dir: Path = args.output_dir.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    logs_dir = out_dir / "logs"
    logs_dir.mkdir(parents=True, exist_ok=True)

    pg_password = secrets.token_hex(16)
    auth_pepper = secrets.token_hex(24)
    dummy_deepseek_key = "sk-offline-standin-synthetic-" + secrets.token_hex(12)
    api_port = pick_free_loopback_port()
    caddy_port = pick_free_loopback_port()
    while caddy_port == api_port:
        caddy_port = pick_free_loopback_port()

    redactions = [
        (pg_password, "<REDACTED_PG_PASSWORD>"),
        (auth_pepper, "<REDACTED_AUTH_PEPPER>"),
        (dummy_deepseek_key, "<REDACTED_OFFLINE_KEY>"),
        (os.environ.get("USER", ""), "<REDACTED_SSH_USER>"),
        ("Initialuser", "<REDACTED_SSH_USER>"),
    ]
    rec = Recorder(redactions)

    # P1: Script exclusively allocates random Compose project name + temp work_dir
    lifecycle = IsolatedLifecycle(
        prefix="qingshi-accept-d24",
        base_tmp_dir=Path("/tmp"),
        output_dir=out_dir,
        runner=rec.lifecycle_runner,
        docker_prefix=["sudo", "-n", "docker"],
    )
    owned = lifecycle.allocate_exclusive()
    project = owned.project
    work_dir = owned.work_dir

    report: dict[str, object] = {
        "mode": "official_server_container_acceptance_step2_4",
        "timestamp_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "compose_project": project,
        "isolation": {
            "subnet": ISOLATED_SUBNET,
            "gateway": ISOLATED_GATEWAY,
            "loopback_api_port": api_port,
            "loopback_caddy_tls_port": caddy_port,
            "postgres_image": POSTGRES_IMAGE_REF,
            "photo_upload_concurrency": 4,
            "photo_account_concurrency": 1,
            "chunk_bytes": CHUNK_BYTES,
        },
        "pinned_sources": {"0020": COMMIT_0020, "0021": COMMIT_0021},
        "pinned_images": {},
        "preflight_checks": {},
        "step2": {},
        "step3": {},
        "step4": {},
        "reconciliations": {},
        "cleanup": {},
        "overall_status": "IN_PROGRESS",
    }

    # Verify Step 1 0020 image digest exists locally on server
    insp_20 = rec.run(
        "preflight.verify_existing_0020_image",
        [
            "sudo",
            "-n",
            "docker",
            "inspect",
            IMG_0020_VERIFIED_REF,
            "--format",
            "{{.Id}}|{{json .RepoDigests}}|{{json .RepoTags}}",
        ],
        display_cmd=f"sudo -n docker inspect {IMG_0020_VERIFIED_REF} --format '{{{{.Id}}}}|{{{{json .RepoDigests}}}}|{{{{json .RepoTags}}}}'",
    )
    id_20, digests_20_j, tags_20_j = insp_20.stdout.strip().split("|", 2)
    assert id_20 == IMG_0020_VERIFIED_ID, (id_20, IMG_0020_VERIFIED_ID)
    img_0020 = {
        "ref": IMG_0020_VERIFIED_REF,
        "id": id_20,
        "repo_digests": json.loads(digests_20_j),
        "repo_tags": json.loads(tags_20_j),
    }

    # Extract read-only 0021 tarball into our exclusive work_dir and build pinned 0021 image
    src_0021 = work_dir / "src-0021"
    src_0021.mkdir(parents=True, exist_ok=True)
    with tarfile.open(args.tar_0021, "r:gz") as tf:
        tf.extractall(src_0021)
    backend_0021 = src_0021 / "backend"

    tag_0021 = "qingshi-accept-d24:0021-36d0102"
    rec.run(
        "build.0021_image",
        ["sudo", "-n", "docker", "build", "--target", "runtime", "-t", tag_0021, "."],
        cwd=backend_0021,
        display_cmd=f"sudo -n docker build --target runtime -t {tag_0021} <src-0021/backend>",
        timeout=600,
    )
    insp_21 = rec.run(
        "inspect.0021_image",
        [
            "sudo",
            "-n",
            "docker",
            "inspect",
            tag_0021,
            "--format",
            "{{.Id}}|{{json .RepoDigests}}|{{json .RepoTags}}",
        ],
        display_cmd=f"sudo -n docker inspect {tag_0021} --format '{{{{.Id}}}}|{{{{json .RepoDigests}}}}|{{{{json .RepoTags}}}}'",
    )
    id_21, digests_21_j, tags_21_j = insp_21.stdout.strip().split("|", 2)
    digests_21 = json.loads(digests_21_j)
    assert digests_21, f"No RepoDigests for {tag_0021}"
    img_0021 = {
        "tag": tag_0021,
        "ref": digests_21[0],
        "id": id_21,
        "repo_digests": digests_21,
        "repo_tags": json.loads(tags_21_j),
    }
    report["pinned_images"] = {
        "0020": img_0020,
        "0021": img_0021,
        "postgres": {"ref": POSTGRES_IMAGE_REF},
    }

    # Prepare isolated runtime files inside exclusive work_dir
    priv = backend_0021 / "private-state"
    dispatch_dir = priv / "dispatch"
    ds_state_dir = priv / "deepseek-state"
    ds_key_dir = priv / "deepseek-key"
    recipe_dir = backend_0021 / "recipe-library"
    for d in (priv, dispatch_dir, ds_state_dir, ds_key_dir, recipe_dir):
        d.mkdir(mode=0o755, parents=True, exist_ok=True)

    content_key = priv / "content.key"
    health_key = priv / "health-content.key"
    content_key.write_bytes(secrets.token_bytes(32))
    health_key.write_bytes(secrets.token_bytes(32))
    os.chmod(content_key, 0o600)
    os.chmod(health_key, 0o600)

    epoch_val = str(uuid4())
    epoch_file = dispatch_dir / "epoch"
    epoch_file.write_text(epoch_val + "\n", encoding="ascii")
    os.chmod(epoch_file, 0o644)

    now_ts = int(time.time())
    policy_file = ds_state_dir / "policy.json"
    policy_file.write_text(
        json.dumps(
            {
                "schema": "qingshi-real-ai-policy-v1",
                "epoch": epoch_val,
                "currency": "CNY",
                "model": "deepseek-flash",
                "kinds": ["recognition", "recipe"],
                "reserve_nanos": 2_200_000_000,
                "accept_unproven_cost_bound": True,
                "enforce_send_limits": True,
                "reviewed_by": "acceptance_d24",
                "review_ref": "d24-offline-standin-01",
                "reviewed_at": now_ts - 60,
                "expires_at": now_ts + 86400,
            },
            indent=2,
        )
        + "\n",
        encoding="ascii",
    )
    os.chmod(policy_file, 0o600)

    ds_key_file = ds_key_dir / "api.key"
    ds_key_file.write_text(dummy_deepseek_key + "\n", encoding="ascii")
    os.chmod(ds_key_file, 0o600)

    rec.run(
        "setup.chown_private_files",
        [
            "sudo",
            "-n",
            "chown",
            "10001:10001",
            str(content_key),
            str(health_key),
            str(policy_file),
            str(ds_key_file),
        ],
        display_cmd="sudo -n chown 10001:10001 private-state/{content.key,health-content.key,deepseek-state/policy.json,deepseek-key/api.key}",
    )

    env_file = work_dir / "env.isolated"
    env_file.write_text(
        f"POSTGRES_PASSWORD={pg_password}\n"
        f"AUTH_PEPPER={auth_pepper}\n"
        f"M1_API_PORT={api_port}\n",
        encoding="ascii",
    )
    os.chmod(env_file, 0o600)

    isolated_compose = work_dir / "compose.isolated.yaml"
    isolated_compose.write_text(
        f"""services:
  db:
    image: {POSTGRES_IMAGE_REF}
    pull_policy: never
  api:
    command:
      - app.main:create_app
      - --factory
      - --host
      - 0.0.0.0
      - --no-access-log
      - --proxy-headers
      - --forwarded-allow-ips={ISOLATED_GATEWAY}
    environment:
      AI_CREATES_PER_MINUTE: "100"
networks:
  default:
    ipam:
      config: !override
        - subnet: {ISOLATED_SUBNET}
          gateway: {ISOLATED_GATEWAY}
""",
        encoding="ascii",
    )

    def dc_env(image_ref: str) -> dict[str, str]:
        return {**os.environ, "QINGSHI_IMAGE_REF": image_ref}

    def dc_base_cmd() -> list[str]:
        return [
            "sudo",
            "-n",
            "-E",
            "docker",
            "compose",
            "--project-name",
            project,
            "--env-file",
            str(env_file),
            "-f",
            "compose.yaml",
            "-f",
            "ops/hk/compose.yaml",
            "-f",
            "ops/hk/compose.release.yaml",
            "-f",
            "ops/hk/compose.release.deepseek.yaml",
            "-f",
            str(isolated_compose),
        ]

    def dc_run(
        image_ref: str,
        label: str,
        dc_args: list[str],
        *,
        check: bool = True,
        display_args: str | None = None,
    ) -> subprocess.CompletedProcess:
        return rec.run(
            label,
            dc_base_cmd() + dc_args,
            cwd=backend_0021,
            env=dc_env(image_ref),
            check=check,
            display_cmd=f"QINGSHI_IMAGE_REF={image_ref} dc {display_args or ' '.join(dc_args)}",
        )

    def r_run(
        image_ref: str,
        label: str,
        run_args: list[str],
        *,
        check: bool = True,
        display_args: str | None = None,
    ) -> subprocess.CompletedProcess:
        return dc_run(
            image_ref,
            label,
            ["run", "--rm", "--no-deps", "--pull", "never", "-T", *run_args],
            check=check,
            display_args=f"run --rm --no-deps --pull never -T {display_args or ' '.join(run_args)}",
        )

    def psql(label: str, sql: str) -> str:
        proc = dc_run(
            img_0021["ref"],
            label,
            [
                "exec",
                "-T",
                "db",
                "psql",
                "-U",
                "qingshi",
                "-d",
                "qingshi",
                "-X",
                "-v",
                "ON_ERROR_STOP=1",
                "-A",
                "-F",
                "|",
                "-c",
                sql,
            ],
            display_args=f"exec -T db psql -U qingshi -d qingshi -v ON_ERROR_STOP=1 -c {sql!r}",
        )
        return proc.stdout.strip()

    def verify_api_container(expected_img: dict, label: str) -> dict:
        cid = dc_run(
            expected_img["ref"], f"{label}.ps_q", ["ps", "-q", "api"], display_args="ps -q api"
        ).stdout.strip()
        assert cid, "api container not running"
        lifecycle.record_created_container(cid)
        info = rec.run(
            f"{label}.inspect",
            [
                "sudo",
                "-n",
                "docker",
                "inspect",
                cid,
                "--format",
                "{{.Id}}|{{.Image}}|{{.Config.Image}}|{{.State.Status}}",
            ],
            display_cmd="sudo -n docker inspect <api_cid> --format '{{.Id}}|{{.Image}}|{{.Config.Image}}|{{.State.Status}}'",
        ).stdout.strip()
        full_id, actual_image_id, cfg_image, status = info.split("|", 3)
        lifecycle.record_created_container(full_id)
        assert actual_image_id == expected_img["id"], (actual_image_id, expected_img["id"])
        assert cfg_image == expected_img["ref"], (cfg_image, expected_img["ref"])
        assert status == "running", status
        return {
            "container_id": full_id[:12],
            "image_id": actual_image_id,
            "config_image": cfg_image,
            "status": status,
        }

    def stop_api(image_ref: str, label: str) -> None:
        dc_run(image_ref, f"{label}.stop", ["stop", "api"])
        running = dc_run(
            image_ref,
            f"{label}.ps",
            ["ps", "--status", "running", "-q", "api", "worker", "account-maintenance"],
        ).stdout.strip()
        assert running == "", f"Writers still running: {running}"

    def reconcile(stage: str, *, expect_image_col: bool) -> dict:
        snap: dict[str, object] = {"stage": stage}
        queries = {
            "alembic_version": "SELECT version_num FROM alembic_version ORDER BY version_num",
            "ai_requests": (
                "SELECT state, COUNT(*) AS req_rows, COUNT(*) FILTER (WHERE error_code IS NOT NULL) AS errored_rows "
                "FROM ai_requests GROUP BY state ORDER BY state"
            ),
            "ai_attempts": "SELECT COUNT(*) AS attempt_rows FROM ai_attempts",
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
                "SELECT id, limit_amount, reserved_amount, spent_amount FROM budget_accounts ORDER BY id"
            ),
            "ai_send_limits": (
                "SELECT id, kind, granted, used FROM ai_send_limits ORDER BY id"
            ),
            "ai_send_consumptions": "SELECT COUNT(*) AS consumed_rows FROM ai_send_consumptions",
            "ai_payloads_image_column": (
                "SELECT COUNT(*) AS image_columns FROM information_schema.columns "
                "WHERE table_name='ai_payloads' AND column_name='image'"
            ),
            "meal_photo_backups": (
                "SELECT COUNT(*) AS photo_rows, COALESCE(SUM(byte_size),0) AS byte_size, "
                "COALESCE(SUM(received),0) AS received, COUNT(*) FILTER (WHERE verified_at IS NOT NULL) AS verified_rows "
                "FROM meal_photo_backups"
            ),
            "photo_quotas": (
                "SELECT scope, COUNT(*) AS scope_rows, COALESCE(SUM(object_count),0) AS object_count, "
                "COALESCE(SUM(byte_size),0) AS byte_size, COALESCE(SUM(pending_bytes),0) AS pending_bytes "
                "FROM photo_quotas GROUP BY scope ORDER BY scope"
            ),
        }
        for name, sql in queries.items():
            snap[name] = psql(f"{stage}.sql.{name}", sql)
        if expect_image_col:
            snap["ai_payloads_summary"] = psql(
                f"{stage}.sql.ai_payloads_summary",
                "SELECT COUNT(*) AS total_payloads, "
                "COUNT(*) FILTER (WHERE image IS NOT NULL OR body->>'_sealed' = 'aes256gcm-jpeg-v1') AS jpeg_v1_payloads, "
                "COUNT(*) FILTER (WHERE image IS NULL AND COALESCE(body->>'_sealed', '') != 'aes256gcm-jpeg-v1') AS json_payloads "
                "FROM ai_payloads",
            )
        else:
            snap["ai_payloads_summary"] = psql(
                f"{stage}.sql.ai_payloads_summary",
                "SELECT COUNT(*) AS total_payloads FROM ai_payloads",
            )
        return snap

    def run_container_worker_offline_standin(
        image_ref: str,
        label: str,
        *,
        sleep_ms: int = 18,
        recover_leases_shift: int = 0,
        expect_content_unavailable: bool = False,
    ) -> dict:
        worker_py = f"""
import hashlib, json, time
from sqlalchemy import create_engine
from app.auth import Fault
from app.config import Settings
from app.deepseek_provider import DeepSeekProvider, FakeHTTPTransport, HTTPResponse, encode_body
from app.observability import configure_logging
from app.queue import Queue
from app.worker import Worker

configure_logging()
cfg = Settings()
engine = create_engine(cfg.database_url, hide_parameters=True)

class CountingOfflineTransport(FakeHTTPTransport):
    def __init__(self):
        payload = json.dumps({{
            "id": "chatcmpl-offline-standin",
            "model": "deepseek-flash",
            "choices": [{{
                "index": 0,
                "finish_reason": "stop",
                "message": {{
                    "role": "assistant",
                    "content": json.dumps({{"items": [{{"name": "synthetic_food", "calories": 250}}]}})
                }}
            }}],
            "usage": {{
                "prompt_tokens": 120,
                "completion_tokens": 40,
                "total_tokens": 160,
                "prompt_cache_hit_tokens": 20,
                "prompt_cache_miss_tokens": 100
            }}
        }}, ensure_ascii=False).encode("utf-8")
        super().__init__(HTTPResponse(200, payload))
        self.call_digests = []

    def post(self, url, body, headers, timeout):
        time.sleep({sleep_ms} / 1000.0)
        self.call_digests.append(hashlib.sha256(encode_body(body)).hexdigest())
        return super().post(url, body, headers, timeout)

transport = CountingOfflineTransport()
provider = DeepSeekProvider(transport=transport)
now = int(time.time()) + {recover_leases_shift}
q = Queue(engine, cfg, lambda: now)
if {recover_leases_shift} > 0:
    q.recover_leases(limit=100)
w = Worker(q, provider=provider)
out = {{"worked": False, "fault": None, "upstream_calls": 0, "request_body_sha256": []}}
try:
    out["worked"] = bool(w.run_one())
except Fault as exc:
    out["fault"] = {{"status": exc.status, "code": exc.code}}
finally:
    out["upstream_calls"] = len(transport.calls)
    out["request_body_sha256"] = transport.call_digests
    engine.dispose()
print(json.dumps(out))
"""
        proc = r_run(
            image_ref,
            label,
            ["--entrypoint", "python", "worker", "-c", worker_py],
            display_args=f"--entrypoint python worker -c '<offline stand-in worker [{label}]>'",
        )
        lines = [ln for ln in proc.stdout.splitlines() if ln.strip()]
        parsed = json.loads(lines[-1])
        if expect_content_unavailable:
            assert parsed["fault"] == {"status": 503, "code": "content_unavailable"}, parsed
            assert parsed["upstream_calls"] == 0, parsed
        return {
            "result": parsed,
            "stderr_logs": rec.sanitize(proc.stderr.strip()),
        }

    # Preflight candidate 0021 files & effective photo/pool settings
    r_run(
        img_0021["ref"],
        "preflight.candidate_0021_files",
        [
            "--entrypoint",
            "python",
            "api",
            "-c",
            (
                "from pathlib import Path; "
                "assert Path('/app/migrations/versions/0021_recognition_jpeg_payload.py').is_file(); "
                "assert Path('/app/ops/photo_quota_check.py').is_file(); "
                "print('candidate_0021_files_ok')"
            ),
        ],
        display_args="--entrypoint python api -c '<check 0021 & photo_quota_check.py>'",
    )
    settings_proc = r_run(
        img_0021["ref"],
        "preflight.effective_settings_0021",
        [
            "--entrypoint",
            "python",
            "api",
            "-c",
            (
                "import json; from app.config import Settings; "
                "from app.meal_photos import CHUNK_BYTES, MAX_PHOTO_BYTES, PHOTO_REQUEST_BYTES; "
                "s = Settings(); "
                "print(json.dumps({'photo_upload_concurrency': s.photo_upload_concurrency, "
                "'chunk_bytes': CHUNK_BYTES, 'db_pool_size': s.db_pool_size, "
                "'db_max_overflow': s.db_max_overflow, 'peer_body_concurrency': s.peer_body_concurrency, "
                "'preauth_concurrency': s.preauth_concurrency, 'provider': s.provider, 'allow_real_ai': s.allow_real_ai}))"
            ),
        ],
        display_args="--entrypoint python api -c '<verify effective settings>'",
    )
    eff_settings = json.loads(settings_proc.stdout.strip().splitlines()[-1])
    assert eff_settings["photo_upload_concurrency"] == 4 and eff_settings["chunk_bytes"] == 196608, eff_settings
    report["preflight_checks"]["effective_settings_0021"] = eff_settings

    # Generate deterministic JPEG fixtures inside 0021 container
    fixtures_dir = work_dir / "fixtures"
    fixtures_dir.mkdir(mode=0o755, parents=True, exist_ok=True)
    rec.run(
        "setup.generate_fixtures",
        [
            "sudo",
            "-n",
            "docker",
            "run",
            "--rm",
            "--pull",
            "never",
            "--user",
            f"{os.getuid()}:{os.getgid()}",
            "-v",
            f"{fixtures_dir}:/fixtures:rw",
            "--entrypoint",
            "python",
            img_0021["ref"],
            "-c",
            (
                "import hashlib, io, json; from pathlib import Path; from PIL import Image\n"
                "def noisy(w, h, seed, q):\n"
                "  rs = hashlib.sha256(seed.encode()).digest(); b = bytearray(); c = 0; need = w*h*3\n"
                "  while len(b) < need: b.extend(hashlib.sha256(rs + c.to_bytes(4,'big')).digest()); c += 1\n"
                "  buf = io.BytesIO(); Image.frombytes('RGB',(w,h),bytes(b[:need])).save(buf,'JPEG',quality=q); return buf.getvalue()\n"
                "def small(seed):\n"
                "  col = tuple(hashlib.sha256(seed.encode()).digest()[:3])\n"
                "  buf = io.BytesIO(); Image.new('RGB',(64,64),col).save(buf,'JPEG',quality=85); return buf.getvalue()\n"
                "out = {\n"
                "  'photo_verify.jpg': noisy(750, 600, 'd24-photo-verify', 90),\n"
                "  'L1.jpg': small('d24-L1-json'),\n"
                "  'J1.jpg': small('d24-J1-jpegv1'),\n"
                "  'J2.jpg': small('d24-J2-jpegv1-fence'),\n"
                "  'L2.jpg': small('d24-L2-json-after-rb'),\n"
                "  'S4.jpg': small('d24-S4-caddy-timing'),\n"
                "}\n"
                "m = {}\n"
                "for k, v in out.items():\n"
                "  Path('/fixtures', k).write_bytes(v)\n"
                "  m[k] = {'bytes': len(v), 'sha256': hashlib.sha256(v).hexdigest()}\n"
                "Path('/fixtures/manifest.json').write_text(json.dumps(m, indent=2))\n"
            ),
        ],
        display_cmd=f"sudo -n docker run --rm --pull never --entrypoint python {img_0021['ref']} -c '<generate deterministic JPEG fixtures>'",
    )
    report["fixtures"] = json.loads((fixtures_dir / "manifest.json").read_text())
    fx = {k: (fixtures_dir / k).read_bytes() for k in report["fixtures"]}

    caddy_proc: subprocess.Popen | None = None
    test_error: Exception | None = None
    try:
        # Start isolated DB and record exact ownership in IsolatedLifecycle
        dc_run(img_0020["ref"], "setup.up_db", ["up", "-d", "--no-build", "--pull", "never", "--wait", "db"])
        db_cid_full = rec.run(
            "setup.inspect_db_cid",
            [
                "sudo",
                "-n",
                "docker",
                "ps",
                "-aq",
                "--no-trunc",
                "--filter",
                f"label=com.docker.compose.project={project}",
                "--filter",
                "label=com.docker.compose.service=db",
            ],
            display_cmd=f"sudo -n docker ps -aq --no-trunc --filter label=com.docker.compose.project={project} --filter label=com.docker.compose.service=db",
        ).stdout.strip()
        assert db_cid_full, "DB container not found after up -d"
        lifecycle.record_created_container(db_cid_full, is_db=True)
        lifecycle.record_created_infra(volume_name=f"{project}_pgdata")

        # =====================================================================
        # STEP 2: 0020 baseline -> enqueue L1 (JSON) -> upgrade 0021 ->
        #         enqueue J1, J2 (jpeg-v1) -> new worker L1 -> old worker J1
        #         (content_unavailable, 0 calls/attempts/billing/send-limits) ->
        #         lease recovery + new worker J1
        # =====================================================================
        r_run(img_0020["ref"], "step2.alembic_upgrade_0020", ["--entrypoint", "alembic", "api", "upgrade", "0020"])
        r_run(img_0020["ref"], "step2.alembic_current_0020", ["--entrypoint", "alembic", "api", "current"])

        # Configure CNY tariff + budget grants + send-limit grants (10 recognition sends) + authorize dispatch
        cst_now = datetime.fromtimestamp(time.time(), CST)
        month_period = cst_now.strftime("%Y-%m")
        day_period = cst_now.strftime("%Y-%m-%d")
        r_run(img_0020["ref"], "step2.seed_cny_real", ["--entrypoint", "python", "api", "-m", "ops.ai_maintenance", "seed-cny-real", "--confirm-reviewed"])
        r_run(
            img_0020["ref"],
            "step2.grant_budget_global",
            [
                "--entrypoint", "python", "api", "-m", "ops.ai_maintenance", "grant-budget",
                "--operation-id", str(uuid4()), "--scope", "global", "--period", month_period,
                "--amount-nanos", "50000000000", "--reviewer", "acceptance_d24",
                "--reason", "monthly_allocation", "--review-ref", "d24-global-01", "--confirm-reviewed",
            ],
        )
        r_run(
            img_0020["ref"],
            "step2.grant_budget_user_default",
            [
                "--entrypoint", "python", "api", "-m", "ops.ai_maintenance", "grant-budget",
                "--operation-id", str(uuid4()), "--scope", "user_daily_default", "--period", day_period,
                "--amount-nanos", "50000000000", "--reviewer", "acceptance_d24",
                "--reason", "daily_default", "--review-ref", "d24-daily-01", "--confirm-reviewed",
            ],
        )
        r_run(
            img_0020["ref"],
            "step2.grant_sends_recognition",
            [
                "--entrypoint", "python", "api", "-m", "ops.ai_maintenance", "grant-sends",
                "--operation-id", str(uuid4()), "--kind", "recognition", "--sends", "10",
                "--reviewer", "acceptance_d24", "--reason", "acceptance_test",
                "--review-ref", "d24-sends-01", "--confirm-reviewed",
            ],
        )
        r_run(img_0020["ref"], "step2.authorize_empty", ["--entrypoint", "python", "api", "-m", "ops.ai_maintenance", "authorize-empty", "--confirm-reviewed"])

        # Start 0020 API -> verify readiness 200 -> register synthetic user -> upload 1 photo -> enqueue L1 (JSON)
        dc_run(img_0020["ref"], "step2.up_0020_api", ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "api"])
        wait_http_live(api_port)
        c_20_init = verify_api_container(img_0020, "step2.verify_0020_api")
        st_r20, body_r20, _ = probe_ready(api_port)
        assert st_r20 == 200 and body_r20 == {"status": "ok"}, (st_r20, body_r20)

        fwd_u1 = {"X-Forwarded-For": "198.18.24.1"}
        st, reg, _ = http_json(
            api_port,
            "POST",
            "/v1/auth/register",
            {"email": "accept-d24-u1@example.com", "password": PASSWORD, "agreements": AGREEMENTS},
            fwd_u1,
        )
        assert st == 201, (st, reg)
        hdr_u1 = {**fwd_u1, "Authorization": f"Bearer {reg['access_token']}"}
        st, _, _ = http_json(
            api_port, "POST", "/v1/sync/consent", {"device_id": DEVICE, "privacy_version": CONSENT_VERSION}, hdr_u1
        )
        assert st == 200, st
        st, cg, _ = http_json(api_port, "GET", "/v1/sync/consent", None, hdr_u1)
        assert st == 200 and cg["photo_receipt"], (st, cg)
        receipt_u1 = cg["photo_receipt"]

        # Upload 1 verified multi-chunk photo for Step 4 rate-limit/verify + quota checks
        meal_v_id, photo_v_id = "d24-meal-photo-1", str(uuid4())
        photo_raw = fx["photo_verify.jpg"]
        photo_sha = hashlib.sha256(photo_raw).hexdigest()
        st, push_r, _ = http_json(
            api_port,
            "POST",
            "/v1/sync/push",
            {
                "device_id": DEVICE,
                "batch_id": str(uuid4()),
                "generation": GENERATION,
                "operations": [{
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
                            "sha256": photo_sha,
                            "byte_size": len(photo_raw),
                            "status": "local_saved",
                        }],
                        "foods": [{"name": "d24-verify-sample"}],
                    },
                }],
            },
            hdr_u1,
        )
        assert st == 200, (st, push_r)
        up_r = upload_photo_chunks(api_port, hdr_u1, meal_v_id, photo_v_id, photo_raw, receipt_u1)
        assert up_r["complete"] is True, up_r

        def enqueue_recognition(port: int, img_bytes: bytes, desc: str, *, tls_ctx: ssl.SSLContext | None = None, extra_hdrs: dict[str, str] | None = None) -> str:
            op = str(uuid4())
            hdrs = {**hdr_u1, **(extra_hdrs or {}), "Idempotency-Key": op}
            st_c, body_c, _ = http_json(
                port,
                "POST",
                "/v1/ai/recognitions",
                {
                    "operation_id": op,
                    "contract_version": "v1",
                    "consent_version": "cost-notice-v1",
                    "image": {
                        "mime": "image/jpeg",
                        "base64": base64.b64encode(img_bytes).decode(),
                        "sha256": hashlib.sha256(img_bytes).hexdigest(),
                    },
                    "user_description": desc,
                },
                hdrs,
                tls_context=tls_ctx,
            )
            assert st_c == 202, (st_c, body_c)
            return body_c["request_id"]

        l1_id = enqueue_recognition(api_port, fx["L1.jpg"], "d24 legacy JSON L1 on 0020")
        stop_api(img_0020["ref"], "step2.stop_0020_api")
        report["reconciliations"]["step2_pre_0021_at_0020"] = reconcile("step2_pre_0021_at_0020", expect_image_col=False)

        # Upgrade 0020 -> 0021
        r_run(img_0021["ref"], "step2.alembic_upgrade_0021", ["--entrypoint", "alembic", "api", "upgrade", "0021"])
        r_run(img_0021["ref"], "step2.alembic_current_0021", ["--entrypoint", "alembic", "api", "current"])

        # Probe mismatched 0020 readiness on 0021 -> 503 schema_not_ready
        dc_run(img_0020["ref"], "step2.probe_0020_on_0021", ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "api"])
        wait_http_live(api_port)
        verify_api_container(img_0020, "step2.verify_0020_on_0021")
        st_20_on_21, body_20_on_21, _ = probe_ready(api_port)
        stop_api(img_0020["ref"], "step2.stop_0020_probe")
        assert st_20_on_21 == 503 and body_20_on_21["error"]["code"] == "schema_not_ready", (st_20_on_21, body_20_on_21)

        # Start matched 0021 API -> readiness 200 -> enqueue J1, J2 (jpeg-v1) -> stop API
        dc_run(img_0021["ref"], "step2.up_0021_api", ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "api"])
        wait_http_live(api_port)
        c_21_init = verify_api_container(img_0021, "step2.verify_0021_api")
        st_21_on_21, body_21_on_21, _ = probe_ready(api_port)
        assert st_21_on_21 == 200 and body_21_on_21 == {"status": "ok"}, (st_21_on_21, body_21_on_21)

        j1_id = enqueue_recognition(api_port, fx["J1.jpg"], "d24 jpeg-v1 J1 on 0021")
        j2_id = enqueue_recognition(api_port, fx["J2.jpg"], "d24 jpeg-v1 J2 for downgrade fence")
        stop_api(img_0021["ref"], "step2.stop_0021_api_before_workers")

        report["reconciliations"]["step2_queued_L1_J1_J2"] = reconcile("step2_queued_L1_J1_J2", expect_image_col=True)

        # Worker 1: New 0021 Worker processes L1 (legacy JSON)
        w21_l1 = run_container_worker_offline_standin(img_0021["ref"], "step2.new_worker_L1_json", sleep_ms=18)
        assert w21_l1["result"]["worked"] is True and w21_l1["result"]["upstream_calls"] == 1, w21_l1

        # Snapshot BEFORE Old 0020 Worker encounters J1 (jpeg-v1)
        pre_old = reconcile("step2_pre_old_worker_J1", expect_image_col=True)
        report["reconciliations"]["step2_pre_old_worker_J1"] = pre_old

        # Worker 2: Old 0020 Worker encounters J1 (jpeg-v1) -> content_unavailable, 0 calls/attempts/billing/send-limits
        w20_j1 = run_container_worker_offline_standin(
            img_0020["ref"], "step2.old_worker_J1_jpegv1", expect_content_unavailable=True
        )

        post_old = reconcile("step2_post_old_worker_J1", expect_image_col=True)
        report["reconciliations"]["step2_post_old_worker_J1"] = post_old
        for key in (
            "ai_requests",
            "ai_attempts",
            "ai_reservations",
            "cost_ledger",
            "budget_accounts",
            "ai_send_limits",
            "ai_send_consumptions",
            "ai_payloads_summary",
        ):
            assert pre_old[key] == post_old[key], (key, pre_old[key], post_old[key])

        # Worker 3: Lease expires (+200s) -> New 0021 Worker recovers lease & settles J1 (jpeg-v1)
        w21_j1 = run_container_worker_offline_standin(
            img_0021["ref"], "step2.new_worker_recover_J1_jpegv1", sleep_ms=18, recover_leases_shift=200
        )
        assert w21_j1["result"]["worked"] is True and w21_j1["result"]["upstream_calls"] == 1, w21_j1

        s2_states = psql(
            "step2.sql.task_states",
            f"SELECT id, state, error_code, fence FROM ai_requests WHERE id IN ('{l1_id}','{j1_id}','{j2_id}') ORDER BY created_at_ms",
        )
        report["step2"] = {
            "L1_id": l1_id,
            "J1_id": j1_id,
            "J2_id": j2_id,
            "readiness_0020_at_0020": {"status": st_r20, "body": body_r20, "container": c_20_init},
            "readiness_0020_at_0021": {"status": st_20_on_21, "body": body_20_on_21},
            "readiness_0021_at_0021": {"status": st_21_on_21, "body": body_21_on_21, "container": c_21_init},
            "new_worker_L1": w21_l1,
            "old_worker_J1_refused": w20_j1,
            "old_worker_zero_side_effects_verified": True,
            "new_worker_J1_recovered": w21_j1,
            "task_states": s2_states,
        }

        # =====================================================================
        # STEP 3: Downgrade fence refusal with J2 queued -> drain J2 ->
        #         verify README drain SQL == 0 -> downgrade 0020 ->
        #         0020 readiness + legacy JSON L2 -> re-upgrade 0021 + reconcile
        # =====================================================================
        pre_fence = reconcile("step3_pre_fence_attempt", expect_image_col=True)
        report["reconciliations"]["step3_pre_fence_attempt"] = pre_fence

        fence_proc = r_run(
            img_0021["ref"],
            "step3.alembic_downgrade_0020_refused",
            ["--entrypoint", "alembic", "api", "downgrade", "0020"],
            check=False,
        )
        assert fence_proc.returncode != 0, "Expected 0021->0020 downgrade fence to refuse while J2 remains"
        assert "jpeg-v1 recognition payloads remain" in (fence_proc.stdout + fence_proc.stderr)

        post_fence = reconcile("step3_post_fence_refusal", expect_image_col=True)
        report["reconciliations"]["step3_post_fence_refusal"] = post_fence
        for key in (
            "alembic_version",
            "ai_requests",
            "ai_attempts",
            "ai_reservations",
            "cost_ledger",
            "budget_accounts",
            "ai_send_limits",
            "ai_send_consumptions",
            "ai_payloads_summary",
        ):
            assert pre_fence[key] == post_fence[key], (key, pre_fence[key], post_fence[key])

        # New API is already stopped; drain J2 with New 0021 Worker
        w21_j2 = run_container_worker_offline_standin(img_0021["ref"], "step3.new_worker_drain_J2", sleep_ms=18)
        assert w21_j2["result"]["worked"] is True and w21_j2["result"]["upstream_calls"] == 1, w21_j2

        # Exact README drain SQL must return 0
        drain_sql = "SELECT COUNT(*) AS jpeg_payloads FROM ai_payloads WHERE image IS NOT NULL OR body->>'_sealed' = 'aes256gcm-jpeg-v1'"
        drain_out = psql("step3.sql.readme_drain_check", drain_sql)
        assert drain_out.splitlines()[1] == "0", drain_out

        # Downgrade 0021 -> 0020 succeeds
        r_run(img_0021["ref"], "step3.alembic_downgrade_0020_after_drain", ["--entrypoint", "alembic", "api", "downgrade", "0020"])
        r_run(img_0021["ref"], "step3.alembic_current_0020", ["--entrypoint", "alembic", "api", "current"])

        # Mismatched 0021 readiness on 0020 -> 503
        dc_run(img_0021["ref"], "step3.probe_0021_on_0020", ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "api"])
        wait_http_live(api_port)
        verify_api_container(img_0021, "step3.verify_0021_on_0020")
        st_21_on_20, body_21_on_20, _ = probe_ready(api_port)
        stop_api(img_0021["ref"], "step3.stop_0021_probe")
        assert st_21_on_20 == 503 and body_21_on_20["error"]["code"] == "schema_not_ready"

        # Matched 0020 API readiness -> 200 + enqueue legacy JSON L2 + old 0020 Worker settles L2
        dc_run(img_0020["ref"], "step3.up_0020_api_after_rb", ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "api"])
        wait_http_live(api_port)
        c_20_rb = verify_api_container(img_0020, "step3.verify_0020_after_rb")
        st_20_rb, body_20_rb, _ = probe_ready(api_port)
        assert st_20_rb == 200 and body_20_rb == {"status": "ok"}, (st_20_rb, body_20_rb)

        l2_id = enqueue_recognition(api_port, fx["L2.jpg"], "d24 legacy JSON L2 on rolled-back 0020")
        stop_api(img_0020["ref"], "step3.stop_0020_api_after_L2")
        w20_l2 = run_container_worker_offline_standin(img_0020["ref"], "step3.old_worker_L2_json", sleep_ms=18)
        assert w20_l2["result"]["worked"] is True and w20_l2["result"]["upstream_calls"] == 1, w20_l2
        report["reconciliations"]["step3_at_0020_after_L2"] = reconcile("step3_at_0020_after_L2", expect_image_col=False)

        # Re-upgrade 0020 -> 0021
        r_run(img_0021["ref"], "step3.alembic_reupgrade_0021", ["--entrypoint", "alembic", "api", "upgrade", "0021"])
        r_run(img_0021["ref"], "step3.alembic_current_reupgrade_0021", ["--entrypoint", "alembic", "api", "current"])
        r_run(img_0021["ref"], "step3.photo_quota_check_0021", ["--entrypoint", "python", "api", "-m", "ops.photo_quota_check"])

        dc_run(img_0020["ref"], "step3.probe_0020_on_re21", ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "api"])
        wait_http_live(api_port)
        verify_api_container(img_0020, "step3.verify_0020_on_re21")
        st_20_re21, body_20_re21, _ = probe_ready(api_port)
        stop_api(img_0020["ref"], "step3.stop_0020_re21_probe")
        assert st_20_re21 == 503 and body_20_re21["error"]["code"] == "schema_not_ready"

        dc_run(img_0021["ref"], "step3.up_0021_api_reupgraded", ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "api"])
        wait_http_live(api_port)
        c_21_re = verify_api_container(img_0021, "step3.verify_0021_reupgraded")
        st_21_re, body_21_re, _ = probe_ready(api_port)
        assert st_21_re == 200 and body_21_re == {"status": "ok"}, (st_21_re, body_21_re)
        report["reconciliations"]["step3_reupgraded_0021"] = reconcile("step3_reupgraded_0021", expect_image_col=True)

        report["step3"] = {
            "fence_refusal_exit_code": fence_proc.returncode,
            "fence_refusal_message_matched": True,
            "fence_data_unchanged_verified": True,
            "drain_J2_worker": w21_j2,
            "readme_drain_sql_output": drain_out,
            "readiness_0021_at_0020": {"status": st_21_on_20, "body": body_21_on_20},
            "readiness_0020_at_0020_rb": {"status": st_20_rb, "body": body_20_rb, "container": c_20_rb},
            "L2_id": l2_id,
            "old_worker_L2": w20_l2,
            "readiness_0020_at_re21": {"status": st_20_re21, "body": body_20_re21},
            "readiness_0021_at_re21": {"status": st_21_re, "body": body_21_re, "container": c_21_re},
        }

        # =====================================================================
        # STEP 4: Isolated Caddy/TLS path on dedicated loopback port + test cert
        #         Trusted proxy, entry 429 + Retry-After, DB pool/pg_stat_activity
        #         sampling, and request / queue / upstream timing logs
        # =====================================================================
        load_before = rec.run("step4.uptime_before", ["uptime"], display_cmd="uptime").stdout.strip()

        caddy_dir = work_dir / "caddy"
        caddy_dir.mkdir(mode=0o755, parents=True, exist_ok=True)
        cert_file = caddy_dir / "test-cert.pem"
        key_file = caddy_dir / "test-key.pem"
        rec.run(
            "step4.generate_self_signed_tls_cert",
            [
                "openssl",
                "req",
                "-x509",
                "-newkey",
                "ec",
                "-pkeyopt",
                "ec_paramgen_curve:prime256v1",
                "-keyout",
                str(key_file),
                "-out",
                str(cert_file),
                "-days",
                "2",
                "-nodes",
                "-subj",
                "/CN=127.0.0.1",
                "-addext",
                "subjectAltName=IP:127.0.0.1,IP:127.0.0.2",
            ],
            display_cmd="openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -subj '/CN=127.0.0.1' -addext 'subjectAltName=IP:127.0.0.1,IP:127.0.0.2' ...",
        )
        os.chmod(key_file, 0o600)

        caddyfile = caddy_dir / "Caddyfile"
        caddyfile.write_text(
            f"""{{
\tauto_https off
\tadmin off
\tservers {{
\t\tprotocols h1 h2
\t\ttimeouts {{
\t\t\tread_header 5s
\t\t\tread_body 20s
\t\t\tidle 60s
\t\t}}
\t}}
}}
https://127.0.0.1:{caddy_port} {{
\tbind 127.0.0.1
\ttls {cert_file} {key_file}
\t@backend path /health/live /health/ready /v1/auth/* /v1/me /v1/me/agreements /v1/ai/* /v1/recipes /v1/recipes/* /v1/sync/*
\thandle @backend {{
\t\trequest_body {{
\t\t\tmax_size 7340032
\t\t}}
\t\theader {{
\t\t\tStrict-Transport-Security "max-age=31536000"
\t\t\tX-Content-Type-Options "nosniff"
\t\t\tReferrer-Policy "no-referrer"
\t\t}}
\t\treverse_proxy 127.0.0.1:{api_port} {{
\t\t\theader_up X-Forwarded-For {{http.request.remote.host}}
\t\t\theader_up X-Forwarded-Proto {{http.request.scheme}}
\t\t\theader_up X-Forwarded-Host {{http.request.host}}
\t\t\theader_up -Forwarded
\t\t\theader_up -X-Real-IP
\t\t}}
\t}}
\thandle {{
\t\trespond 404
\t}}
}}
""",
            encoding="ascii",
        )

        caddy_env = {
            **os.environ,
            "XDG_DATA_HOME": str(caddy_dir / "data"),
            "XDG_CONFIG_HOME": str(caddy_dir / "config"),
        }
        # Validate isolated Caddyfile before running
        rec.run(
            "step4.caddy_adapt_validate",
            [CADDY_BIN, "adapt", "--config", str(caddyfile), "--adapter", "caddyfile", "--validate"],
            env=caddy_env,
            display_cmd=f"{CADDY_BIN} adapt --config <isolated_caddyfile> --adapter caddyfile --validate",
        )
        # Mask adapted JSON stdout verbosity to keep commands JSON compact
        rec.commands[-1]["stdout"] = "<VALIDATED_ISOLATED_CADDY_JSON>"

        caddy_log_path = logs_dir / "isolated-caddy.log"
        caddy_log_fh = open(caddy_log_path, "wb")
        try:
            caddy_proc = subprocess.Popen(
                [CADDY_BIN, "run", "--config", str(caddyfile), "--adapter", "caddyfile"],
                env=caddy_env,
                stdout=caddy_log_fh,
                stderr=caddy_log_fh,
            )
            tls_ctx = ssl.create_default_context(cafile=str(cert_file))
            wait_http_live(caddy_port, tls_context=tls_ctx, timeout=20.0)

            # 4a. Real TLS readiness + security headers + non-backend 404
            st_tls_r, body_tls_r, hdrs_tls_r = probe_ready(caddy_port, tls_context=tls_ctx)
            assert st_tls_r == 200 and body_tls_r == {"status": "ok"}, (st_tls_r, body_tls_r)
            assert hdrs_tls_r.get("strict-transport-security") == "max-age=31536000", hdrs_tls_r
            assert hdrs_tls_r.get("x-content-type-options") == "nosniff", hdrs_tls_r
            assert hdrs_tls_r.get("referrer-policy") == "no-referrer", hdrs_tls_r

            st_404, _, _ = http_json(caddy_port, "GET", "/outside-backend-allowlist", tls_context=tls_ctx)
            assert st_404 == 404, st_404

            # 4b. Trusted proxy & spoof stripping over REAL TLS from two distinct loopback source IPs
            st_p1, _, _ = http_json(
                caddy_port,
                "POST",
                "/v1/auth/login",
                {"email": "proxy-check-1@example.com", "password": "wrong-password"},
                {
                    "X-Forwarded-For": "203.0.113.77",
                    "Forwarded": "for=203.0.113.77",
                    "X-Real-IP": "203.0.113.77",
                },
                tls_context=tls_ctx,
                source_ip="127.0.0.1",
            )
            st_p2, _, _ = http_json(
                caddy_port,
                "POST",
                "/v1/auth/login",
                {"email": "proxy-check-2@example.com", "password": "wrong-password"},
                {"X-Forwarded-For": "203.0.113.88", "X-Real-IP": "203.0.113.88"},
                tls_context=tls_ctx,
                source_ip="127.0.0.2",
            )
            assert st_p1 == 401 and st_p2 == 401, (st_p1, st_p2)

            def rate_hits(label: str, ip: str) -> int:
                k = hmac.new(auth_pepper.encode(), f"login:ip:{ip}".encode(), hashlib.sha256).hexdigest()
                out = psql(
                    label,
                    f"SELECT COALESCE((SELECT count FROM auth_rate_limits WHERE key = '{k}'), 0) AS hits",
                )
                return int(out.splitlines()[1])

            trusted_proxy_hits = {
                "real_tls_127_0_0_1": rate_hits("step4.sql.rate_127_0_0_1", "127.0.0.1"),
                "real_tls_127_0_0_2": rate_hits("step4.sql.rate_127_0_0_2", "127.0.0.2"),
                "spoofed_203_0_113_77": rate_hits("step4.sql.rate_spoof_77", "203.0.113.77"),
                "spoofed_203_0_113_88": rate_hits("step4.sql.rate_spoof_88", "203.0.113.88"),
                "bridge_gw_172_30_92_1": rate_hits("step4.sql.rate_bridge_gw", ISOLATED_GATEWAY),
            }
            assert trusted_proxy_hits == {
                "real_tls_127_0_0_1": 1,
                "real_tls_127_0_0_2": 1,
                "spoofed_203_0_113_77": 0,
                "spoofed_203_0_113_88": 0,
                "bridge_gw_172_30_92_1": 0,
            }, trusted_proxy_hits

            # 4c. Concurrent TLS load through Caddy -> entry 429 + Retry-After on EVERY 429
            #     + live PostgreSQL pg_stat_activity & pool connection sampling
            pg_samples: list[dict] = []
            stop_sampler = threading.Event()

            def sample_pg():
                sample_cmd = dc_base_cmd() + [
                    "exec", "-T", "db", "psql", "-U", "qingshi", "-d", "qingshi", "-t", "-A", "-F", "|",
                    "-c",
                    (
                        "SELECT COUNT(*), COUNT(*) FILTER (WHERE state='active'), "
                        "COUNT(*) FILTER (WHERE state='idle'), "
                        "COUNT(*) FILTER (WHERE wait_event_type='Lock') "
                        "FROM pg_stat_activity WHERE datname='qingshi' AND pid <> pg_backend_pid()"
                    ),
                ]
                while not stop_sampler.is_set():
                    t_ms = int(time.time() * 1000)
                    p = subprocess.run(sample_cmd, cwd=str(backend_0021), env=dc_env(img_0021["ref"]), text=True, capture_output=True)
                    if p.returncode == 0 and p.stdout.strip():
                        parts = p.stdout.strip().split("|")
                        if len(parts) == 4:
                            pg_samples.append({
                                "t_ms": t_ms,
                                "total_conns": int(parts[0]),
                                "active": int(parts[1]),
                                "idle": int(parts[2]),
                                "lock_waiting": int(parts[3]),
                            })
                    time.sleep(0.05)

            sampler_thread = threading.Thread(target=sample_pg, daemon=True)
            sampler_thread.start()

            def tls_verify_call(idx: int) -> dict:
                t0 = time.monotonic()
                st_c, body_c, hdrs_c = http_json(
                    caddy_port,
                    "POST",
                    "/v1/sync/photos/verify",
                    [{
                        "device_id": DEVICE,
                        "generation": GENERATION,
                        "meal_id": meal_v_id,
                        "photo_id": photo_v_id,
                        "sha256": photo_sha,
                        "byte_size": len(photo_raw),
                    }],
                    {"Authorization": hdr_u1["Authorization"]},
                    tls_context=tls_ctx,
                    source_ip="127.0.0.1",
                )
                return {
                    "idx": idx,
                    "status": st_c,
                    "duration_ms": round((time.monotonic() - t0) * 1000, 1),
                    "error_code": (body_c or {}).get("error", {}).get("code") if st_c >= 400 else None,
                    "retry_after": hdrs_c.get("retry-after"),
                    "request_id": hdrs_c.get("x-request-id"),
                }

            try:
                with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
                    burst_results = list(pool.map(tls_verify_call, range(24)))
                # Also enqueue S4 recognition over real TLS via Caddy
                s4_id = enqueue_recognition(
                    caddy_port,
                    fx["S4.jpg"],
                    "d24 step4 real caddy tls recognition",
                    tls_ctx=tls_ctx,
                    extra_hdrs={"Authorization": hdr_u1["Authorization"]},
                )
                time.sleep(0.2)
            finally:
                stop_sampler.set()
                sampler_thread.join(timeout=5)

            status_counts: dict[str, int] = {}
            responses_429 = []
            for r in burst_results:
                status_counts[str(r["status"])] = status_counts.get(str(r["status"]), 0) + 1
                if r["status"] == 429:
                    responses_429.append(r)
            assert status_counts.get("200", 0) >= 1, status_counts
            assert len(responses_429) >= 1, f"Expected 429 responses under concurrent same-account verify: {status_counts}"
            all_429_retry_after_5 = all(
                r["retry_after"] == "5" and r["error_code"] == "rate_limited" for r in responses_429
            )
            assert all_429_retry_after_5, responses_429

            # Capture API container structured HTTP logs
            api_cid_s4 = dc_run(img_0021["ref"], "step4.api_cid", ["ps", "-q", "api"]).stdout.strip()
            api_logs_proc = rec.run(
                "step4.capture_api_logs",
                ["sudo", "-n", "docker", "logs", api_cid_s4],
                display_cmd="sudo -n docker logs <isolated_api_cid>",
            )
            raw_api_logs = rec.sanitize(api_logs_proc.stdout + "\n" + api_logs_proc.stderr)
            (logs_dir / "step4-api-0021.log").write_text(raw_api_logs, encoding="utf-8")
            http_events = []
            for ln in raw_api_logs.splitlines():
                s = ln.strip()
                if s.startswith("{") and '"event": "http"' in s:
                    try:
                        http_events.append(json.loads(s))
                    except ValueError:
                        pass
            assert len(http_events) >= 10, f"Expected structured http timing events, got {len(http_events)}"
        finally:
            if caddy_proc is not None and caddy_proc.poll() is None:
                caddy_proc.send_signal(signal.SIGTERM)
                try:
                    caddy_proc.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    caddy_proc.kill()
                    caddy_proc.wait()
            caddy_log_fh.close()

        # Process S4 task via 0021 Worker + offline stand-in (20ms upstream latency) to archive queue + upstream timing
        stop_api(img_0021["ref"], "step4.stop_api_before_worker")
        w21_s4 = run_container_worker_offline_standin(img_0021["ref"], "step4.worker_S4_timing", sleep_ms=20)
        assert w21_s4["result"]["worked"] is True and w21_s4["result"]["upstream_calls"] == 1, w21_s4
        (logs_dir / "step4-worker-timing.log").write_text(w21_s4["stderr_logs"] + "\n", encoding="utf-8")

        load_after = rec.run("step4.uptime_after", ["uptime"], display_cmd="uptime").stdout.strip()
        report["reconciliations"]["step4_final_0021"] = reconcile("step4_final_0021", expect_image_col=True)

        max_total_conns = max((s["total_conns"] for s in pg_samples), default=0)
        max_active_conns = max((s["active"] for s in pg_samples), default=0)
        max_lock_wait = max((s["lock_waiting"] for s in pg_samples), default=0)
        report["step4"] = {
            "uptime_before": load_before,
            "uptime_after": load_after,
            "isolated_caddy_tls_port": caddy_port,
            "tls_ready_status": st_tls_r,
            "tls_security_headers": {
                "strict-transport-security": hdrs_tls_r.get("strict-transport-security"),
                "x-content-type-options": hdrs_tls_r.get("x-content-type-options"),
                "referrer-policy": hdrs_tls_r.get("referrer-policy"),
                "cache-control": hdrs_tls_r.get("cache-control"),
            },
            "non_backend_404_status": st_404,
            "trusted_proxy_auth_rate_hits": trusted_proxy_hits,
            "concurrent_tls_verify_status_counts": status_counts,
            "total_429_count": len(responses_429),
            "all_429_have_retry_after_5": all_429_retry_after_5,
            "burst_request_records": burst_results,
            "pool_config": {
                "db_pool_size": eff_settings["db_pool_size"],
                "db_max_overflow": eff_settings["db_max_overflow"],
                "pool_capacity": eff_settings["db_pool_size"] + eff_settings["db_max_overflow"],
            },
            "pg_stat_activity_summary": {
                "sample_count": len(pg_samples),
                "max_total_conns": max_total_conns,
                "max_active_conns": max_active_conns,
                "max_lock_waiting": max_lock_wait,
                "samples": pg_samples,
            },
            "http_timing_event_count": len(http_events),
            "http_timing_samples": http_events[:12],
            "S4_id": s4_id,
            "worker_timing_result": w21_s4,
        }
    except Exception as exc:
        test_error = exc
        report["overall_status"] = "FAILED"
        report["error"] = str(exc)

    # =========================================================================
    # P1 + P2 STRICT CLEANUP via IsolatedLifecycle
    # =========================================================================
    def _compose_stop() -> CommandResult:
        p = dc_run(
            img_0021["ref"],
            "cleanup.compose_stop",
            ["stop", "api", "worker", "account-maintenance", "db"],
            check=False,
        )
        return CommandResult(p.returncode, p.stdout, p.stderr)

    def _compose_down_v() -> CommandResult:
        p = dc_run(
            img_0021["ref"],
            "cleanup.compose_down_v",
            ["down", "-v", "--remove-orphans"],
            check=False,
        )
        return CommandResult(p.returncode, p.stdout, p.stderr)

    cleanup_ok, cleanup_info = lifecycle.cleanup(
        compose_stop_fn=_compose_stop,
        compose_down_v_fn=_compose_down_v,
    )

    # Verify pre-existing host containers & host Caddy :443 untouched
    existing_ps = rec.run(
        "cleanup.verify_existing_containers_untouched",
        ["sudo", "-n", "docker", "ps", "--format", "{{.Names}}\t{{.Status}}\t{{.Ports}}"],
        check=False,
        display_cmd="sudo -n docker ps --format '{{.Names}}\\t{{.Status}}\\t{{.Ports}}'",
    )
    host_caddy_check = rec.run(
        "cleanup.verify_host_caddy_443_untouched",
        ["sudo", "-n", "ss", "-lnt", "sport = :443"],
        check=False,
        display_cmd="sudo -n ss -lnt 'sport = :443'",
    )
    cleanup_info["existing_running_containers"] = existing_ps.stdout.strip().splitlines()
    cleanup_info["host_443_listener"] = host_caddy_check.stdout.strip()
    cleanup_info["retained_pinned_images"] = [img_0020["ref"], img_0021["ref"]]
    report["cleanup"] = cleanup_info

    if test_error is None and cleanup_ok:
        report["overall_status"] = "PASSED"
    else:
        report["overall_status"] = "FAILED"

    (out_dir / "server-step2-4-summary.json").write_text(
        json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    (out_dir / "server-step2-4-commands.json").write_text(
        json.dumps(rec.commands, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )

    if test_error is not None or not cleanup_ok:
        sys.stderr.write(f"SERVER_STEP2_4_FAILED: test_error={test_error!r} cleanup_ok={cleanup_ok}\n")
        return 1
    print("SERVER_STEP2_4_OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
