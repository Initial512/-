#!/usr/bin/env python3
"""Official server container acceptance runner: Step 1 (0018 -> 0019 -> 0020 -> 0019 -> 0018 -> 0020).

Stdlib-only Python 3 script executed on the authorized Docker server.
Strictly isolated to a dedicated Compose project, subnet, loopback port,
volume, and ephemeral synthetic credentials/data. Never touches existing
services or production data.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import http.client
import json
import os
import secrets
import shutil
import socket
import subprocess
import sys
import tarfile
import time
from pathlib import Path
from uuid import uuid4

COMMITS = {
    "0018": "615d153a0cd79ffb1180dafdc0c6eae870738a93",
    "0020": "4b21e3caf708f63df215959c71e33b6b805f9d20",
}
POSTGRES_IMAGE_REF = (
    "postgres@sha256:304ab813518754228f9f792f79d6da36359b82d8ecf418096c636725f8c930ad"
)
PYTHON_BASE_DIGEST = (
    "sha256:fd95fa221297a88e1cf49c55ec1828edd7c5a428187e67b5d1805692d11588db"
)
ISOLATED_SUBNET = "172.30.91.0/24"
ISOLATED_GATEWAY = "172.30.91.1"
CHUNK_BYTES = 192 * 1024
CONSENT_VERSION = "health-privacy-2026-11-27.2"
AGREEMENTS = {
    "terms_version": "2026-11-26.1",
    "privacy_version": "2026-11-26.1",
}
PASSWORD = "Synthetic!Pass2026#AcceptD1"
DEVICE = "accept-d1-dev-01"
GENERATION = 1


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
        input_text: str | None = None,
        check: bool = True,
        display_cmd: str | None = None,
        timeout: int = 300,
    ) -> subprocess.CompletedProcess:
        proc = subprocess.run(
            cmd,
            cwd=str(cwd) if cwd else None,
            env=env,
            input=input_text,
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
        self.commands.append(rec)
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
    payload: object | None = None,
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
        resp_hdrs = {k.lower(): v for k, v in resp.getheaders()}
        parsed = json.loads(raw) if raw else None
        return resp.status, parsed, resp_hdrs
    finally:
        conn.close()


def wait_http_live(port: int, timeout: float = 40.0) -> None:
    deadline = time.monotonic() + timeout
    last_err = None
    while time.monotonic() < deadline:
        try:
            st, _, _ = http_json(port, "GET", "/health/live", timeout=3)
            if st == 200:
                return
        except OSError as exc:
            last_err = exc
        time.sleep(0.2)
    raise RuntimeError(f"API /health/live did not respond 200 on 127.0.0.1:{port}: {last_err}")


def probe_ready(port: int) -> tuple[int, dict | None]:
    st, body, _ = http_json(port, "GET", "/health/ready", timeout=10)
    return st, body


def upload_photo_chunks(
    port: int,
    headers: dict[str, str],
    meal_id: str,
    photo_id: str,
    raw: bytes,
    consent_receipt: str,
    *,
    stop_after_chunks: int | None = None,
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
        chunks_sent += 1
    return body


def download_photo_sha256(
    port: int,
    headers: dict[str, str],
    meal_id: str,
    photo_id: str,
    expected_sha: str,
    byte_size: int,
) -> str:
    buf = bytearray()
    offset = 0
    while offset < byte_size:
        st, body, _ = http_json(
            port,
            "POST",
            "/v1/sync/photos/download",
            {
                "device_id": DEVICE,
                "generation": GENERATION,
                "meal_id": meal_id,
                "photo_id": photo_id,
                "sha256": expected_sha,
                "byte_size": byte_size,
                "offset": offset,
            },
            headers,
        )
        assert st == 200, (st, body)
        part = base64.b64decode(body["data"], validate=True)
        buf.extend(part)
        offset = body["offset"]
    assert len(buf) == byte_size, (len(buf), byte_size)
    actual_sha = hashlib.sha256(bytes(buf)).hexdigest()
    assert actual_sha == expected_sha, (actual_sha, expected_sha)
    return actual_sha


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--work-dir", type=Path, required=True)
    parser.add_argument("--tar-0018", type=Path, required=True)
    parser.add_argument("--tar-0020", type=Path, required=True)
    parser.add_argument("--report-out", type=Path, required=True)
    parser.add_argument("--commands-out", type=Path, required=True)
    args = parser.parse_args()

    work_dir: Path = args.work_dir.resolve()
    project = work_dir.name
    api_port = pick_free_loopback_port()
    pg_password = secrets.token_hex(16)
    auth_pepper = secrets.token_hex(24)

    redactions = [
        (pg_password, "<REDACTED_PG_PASSWORD>"),
        (auth_pepper, "<REDACTED_AUTH_PEPPER>"),
        ("48.216.241.101", "<REDACTED_SERVER_IP>"),
        ("Initialuser", "<REDACTED_SSH_USER>"),
    ]
    rec = Recorder(redactions)

    report: dict[str, object] = {
        "mode": "official_server_container_acceptance_step1",
        "timestamp_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "compose_project": project,
        "isolation": {
            "subnet": ISOLATED_SUBNET,
            "gateway": ISOLATED_GATEWAY,
            "loopback_api_port": api_port,
            "postgres_image": POSTGRES_IMAGE_REF,
            "python_base_digest": PYTHON_BASE_DIGEST,
            "photo_upload_concurrency": 4,
            "photo_account_concurrency": 1,
            "chunk_bytes": CHUNK_BYTES,
        },
        "pinned_sources": COMMITS,
        "pinned_images": {},
        "preflight_checks": {},
        "stages": [],
        "reconciliations": {},
        "usability_checks": {},
        "cleanup": {},
        "overall_status": "IN_PROGRESS",
    }

    # Extract 0018 and 0020 clean archives
    src_0018 = work_dir / "src-0018"
    src_0020 = work_dir / "src-0020"
    src_0018.mkdir(parents=True, exist_ok=True)
    src_0020.mkdir(parents=True, exist_ok=True)
    with tarfile.open(args.tar_0018, "r:gz") as tf:
        tf.extractall(src_0018)
    with tarfile.open(args.tar_0020, "r:gz") as tf:
        tf.extractall(src_0020)

    backend_0018 = src_0018 / "backend"
    backend_0020 = src_0020 / "backend"

    # Build pinned 0018 and 0020 images
    image_repo = "qingshi-accept-d1"
    tag_0018 = f"{image_repo}:0018-615d153"
    tag_0020 = f"{image_repo}:0020-4b21e3c"

    rec.run(
        "build.0018_image",
        ["sudo", "-n", "docker", "build", "--target", "runtime", "-t", tag_0018, "."],
        cwd=backend_0018,
        display_cmd=f"sudo -n docker build --target runtime -t {tag_0018} <src-0018/backend>",
        timeout=600,
    )
    rec.run(
        "build.0020_image",
        ["sudo", "-n", "docker", "build", "--target", "runtime", "-t", tag_0020, "."],
        cwd=backend_0020,
        display_cmd=f"sudo -n docker build --target runtime -t {tag_0020} <src-0020/backend>",
        timeout=600,
    )

    def inspect_image_digest(tag: str, label: str) -> dict:
        proc = rec.run(
            label,
            [
                "sudo",
                "-n",
                "docker",
                "inspect",
                tag,
                "--format",
                "{{.Id}}|{{json .RepoDigests}}|{{json .RepoTags}}",
            ],
            display_cmd=f"sudo -n docker inspect {tag} --format '{{{{.Id}}}}|{{{{json .RepoDigests}}}}|{{{{json .RepoTags}}}}'",
        )
        img_id, repo_digests_json, repo_tags_json = proc.stdout.strip().split("|", 2)
        repo_digests = json.loads(repo_digests_json)
        repo_tags = json.loads(repo_tags_json)
        if not repo_digests:
            raise RuntimeError(f"No RepoDigests available for {tag} (Id={img_id})")
        return {
            "tag": tag,
            "id": img_id,
            "ref": repo_digests[0],
            "repo_digests": repo_digests,
            "repo_tags": repo_tags,
        }

    img_0018 = inspect_image_digest(tag_0018, "inspect.0018_image")
    img_0020 = inspect_image_digest(tag_0020, "inspect.0020_image")
    report["pinned_images"] = {
        "0018": img_0018,
        "0020": img_0020,
        "postgres": {"ref": POSTGRES_IMAGE_REF},
    }

    # Prepare isolated Compose runtime workspace inside backend_0020
    # (compose.yaml, ops/hk/compose.yaml, ops/hk/compose.release.yaml resolve paths from backend/)
    priv_state = backend_0020 / "private-state"
    dispatch_dir = priv_state / "dispatch"
    recipe_dir = backend_0020 / "recipe-library"
    priv_state.mkdir(mode=0o755, parents=True, exist_ok=True)
    dispatch_dir.mkdir(mode=0o755, parents=True, exist_ok=True)
    recipe_dir.mkdir(mode=0o755, parents=True, exist_ok=True)

    content_key = priv_state / "content.key"
    health_key = priv_state / "health-content.key"
    content_key.write_bytes(secrets.token_bytes(32))
    health_key.write_bytes(secrets.token_bytes(32))
    os.chmod(content_key, 0o600)
    os.chmod(health_key, 0o600)
    rec.run(
        "setup.chown_keys",
        ["sudo", "-n", "chown", "10001:10001", str(content_key), str(health_key)],
        display_cmd="sudo -n chown 10001:10001 private-state/content.key private-state/health-content.key",
    )
    # Stage dispatch epoch (UUIDv4, mode 0644)
    epoch_file = dispatch_dir / "epoch"
    epoch_file.write_text(f"{uuid4()}\n", encoding="ascii")
    os.chmod(epoch_file, 0o644)

    env_file = work_dir / "env.isolated"
    env_file.write_text(
        f"POSTGRES_PASSWORD={pg_password}\n"
        f"AUTH_PEPPER={auth_pepper}\n"
        f"M1_API_PORT={api_port}\n",
        encoding="ascii",
    )
    os.chmod(env_file, 0o600)

    # Isolated override: non-colliding subnet/gateway + pinned postgres digest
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
        disp = display_args or " ".join(dc_args)
        return rec.run(
            label,
            dc_base_cmd() + dc_args,
            cwd=backend_0020,
            env=dc_env(image_ref),
            check=check,
            display_cmd=f"QINGSHI_IMAGE_REF={image_ref} dc {disp}",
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
            img_0020["ref"],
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

    def verify_container_image(service: str, expected_img: dict, label: str) -> dict:
        cid = dc_run(
            expected_img["ref"],
            f"{label}.ps_q",
            ["ps", "-q", service],
            display_args=f"ps -q {service}",
        ).stdout.strip()
        assert cid, f"Container not running for service {service}"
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
            display_cmd=f"sudo -n docker inspect <{service}_cid> --format '{{{{.Id}}}}|{{{{.Image}}}}|{{{{.Config.Image}}}}|{{{{.State.Status}}}}'",
        ).stdout.strip()
        full_id, actual_image_id, config_image, status = info.split("|", 3)
        assert actual_image_id == expected_img["id"], (service, actual_image_id, expected_img["id"])
        assert config_image == expected_img["ref"], (service, config_image, expected_img["ref"])
        assert status == "running", (service, status)
        return {
            "service": service,
            "container_id": full_id[:12],
            "image_id": actual_image_id,
            "config_image": config_image,
            "status": status,
        }

    def stop_writers(image_ref: str, label: str) -> str:
        dc_run(image_ref, f"{label}.stop", ["stop", "api", "worker", "account-maintenance"])
        ps_out = dc_run(
            image_ref,
            f"{label}.ps_check",
            ["ps", "--status", "running", "-q", "api", "worker", "account-maintenance"],
            display_args="ps --status running -q api worker account-maintenance",
        ).stdout.strip()
        assert ps_out == "", f"Writers still running after stop: {ps_out}"
        return "all_stopped"

    def reconcile(stage: str, *, expect_quotas: bool, expect_content_kid: bool) -> dict:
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
        }
        for name, sql in queries.items():
            snap[name] = psql(f"{stage}.sql.{name}", sql)
        if expect_quotas:
            snap["photo_quotas"] = psql(
                f"{stage}.sql.photo_quotas",
                "SELECT scope, COUNT(*) AS scope_rows, COALESCE(SUM(object_count),0) AS object_count, "
                "COALESCE(SUM(byte_size),0) AS byte_size, COALESCE(SUM(pending_bytes),0) AS pending_bytes "
                "FROM photo_quotas GROUP BY scope ORDER BY scope",
            )
        if expect_content_kid:
            snap["content_kid_non_null"] = psql(
                f"{stage}.sql.content_kid_non_null",
                "SELECT COUNT(*) FILTER (WHERE content_kid IS NOT NULL) AS with_kid, "
                "COUNT(*) FILTER (WHERE content_kid IS NULL) AS without_kid FROM meal_photo_backups",
            )
        return snap

    # Validate resolved isolated Compose config for both 0020 & 0018 (without logging secrets)
    for rev_name, img_info in (("0020", img_0020), ("0018", img_0018)):
        cfg_proc = dc_run(
            img_info["ref"],
            f"preflight.isolated_compose_config_{rev_name}",
            ["config", "--format", "json"],
            display_args="config --format json",
        )
        # Never store full compose JSON containing secrets in logs; mask stdout in command record!
        rec.commands[-1]["stdout"] = "<REDACTED_COMPOSE_CONFIG_JSON>"
        model = json.loads(cfg_proc.stdout)
        svcs = model["services"]
        for svc_name in ("api", "worker", "account-maintenance"):
            svc = svcs[svc_name]
            assert svc["image"] == img_info["ref"], (svc_name, svc["image"], img_info["ref"])
            assert svc.get("pull_policy") == "never", (svc_name, svc.get("pull_policy"))
            assert svc.get("build") is None, (svc_name, svc.get("build"))
            assert svc.get("read_only") is True, svc_name
            assert "ALL" in (svc.get("cap_drop") or []), svc_name
            env_map = svc.get("environment") or {}
            assert env_map.get("ENVIRONMENT") == "production", svc_name
            assert env_map.get("PROVIDER") == "mock", svc_name
            assert env_map.get("ALLOW_REAL_AI") == "false", svc_name
            assert env_map.get("AUTH_MODE") == "account", svc_name
        api_ports = svcs["api"].get("ports") or []
        assert len(api_ports) == 1 and api_ports[0]["host_ip"] == "127.0.0.1" and str(api_ports[0]["published"]) == str(api_port), api_ports
        assert all(not svcs[s].get("ports") for s in svcs if s != "api")
        assert svcs["db"]["image"] == POSTGRES_IMAGE_REF
        net_cfg = model["networks"]["default"]["ipam"]["config"]
        assert net_cfg == [{"subnet": ISOLATED_SUBNET, "gateway": ISOLATED_GATEWAY}], net_cfg
        report["preflight_checks"][f"isolated_compose_config_{rev_name}"] = {
            "exit_code": cfg_proc.returncode,
            "verified": True,
            "image_ref": img_info["ref"],
            "subnet": ISOLATED_SUBNET,
            "api_port": api_port,
        }

    # Candidate image preflight (backend/ops/README.md line 90)
    r_run(
        img_0020["ref"],
        "preflight.candidate_0020_files",
        [
            "--entrypoint",
            "python",
            "api",
            "-c",
            (
                "from pathlib import Path; "
                "assert Path('/app/migrations/versions/0019_photo_quota_and_upload_identity.py').is_file(); "
                "assert Path('/app/migrations/versions/0020_photo_content_key_identity.py').is_file(); "
                "assert Path('/app/ops/photo_quota_check.py').is_file(); "
                "print('candidate_0020_files_ok')"
            ),
        ],
        display_args="--entrypoint python api -c '<check 0019, 0020, photo_quota_check.py>'",
    )
    r_run(
        img_0018["ref"],
        "preflight.old_0018_files",
        [
            "--entrypoint",
            "python",
            "api",
            "-c",
            (
                "from pathlib import Path; "
                "assert Path('/app/migrations/versions/0018_ai_request_created_at_ms.py').is_file(); "
                "assert not Path('/app/migrations/versions/0019_photo_quota_and_upload_identity.py').exists(); "
                "assert not Path('/app/migrations/versions/0020_photo_content_key_identity.py').exists(); "
                "print('old_0018_files_ok')"
            ),
        ],
        display_args="--entrypoint python api -c '<check 0018 present, 0019/0020 absent>'",
    )
    settings_proc = r_run(
        img_0020["ref"],
        "preflight.effective_photo_settings",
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
                "'chunk_bytes': CHUNK_BYTES, 'max_photo_bytes': MAX_PHOTO_BYTES, "
                "'photo_request_bytes': PHOTO_REQUEST_BYTES, 'db_pool_size': s.db_pool_size, "
                "'db_max_overflow': s.db_max_overflow, 'peer_body_concurrency': s.peer_body_concurrency, "
                "'preauth_concurrency': s.preauth_concurrency}))"
            ),
        ],
        display_args="--entrypoint python api -c '<verify effective photo concurrency/chunk/pool settings>'",
    )
    effective_settings = json.loads(settings_proc.stdout.strip().splitlines()[-1])
    assert effective_settings["photo_upload_concurrency"] == 4, effective_settings
    assert effective_settings["chunk_bytes"] == 196608, effective_settings
    report["preflight_checks"]["effective_settings"] = effective_settings

    # Generate deterministic synthetic JPEG fixtures inside 0018 container (uses locked Pillow)
    fixtures_dir = work_dir / "fixtures"
    fixtures_dir.mkdir(mode=0o755, parents=True, exist_ok=True)
    rec.run(
        "setup.generate_synthetic_jpegs",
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
            img_0018["ref"],
            "-c",
            (
                "import hashlib, io, json; from pathlib import Path; from PIL import Image\n"
                "def noisy(w, h, seed, q):\n"
                "  rs = hashlib.sha256(seed.encode()).digest(); b = bytearray(); c = 0; need = w*h*3\n"
                "  while len(b) < need: b.extend(hashlib.sha256(rs + c.to_bytes(4,'big')).digest()); c += 1\n"
                "  buf = io.BytesIO(); Image.frombytes('RGB',(w,h),bytes(b[:need])).save(buf,'JPEG',quality=q); return buf.getvalue()\n"
                "def small(seed):\n"
                "  col = tuple(hashlib.sha256(seed.encode()).digest()[:3])\n"
                "  buf = io.BytesIO(); Image.new('RGB',(48,48),col).save(buf,'JPEG',quality=85); return buf.getvalue()\n"
                "out = {\n"
                "  'verified.jpg': noisy(900, 700, 'd1-photo-verified', 92),\n"
                "  'deleted.jpg': noisy(700, 600, 'd1-photo-deleted', 90),\n"
                "  'pending.jpg': noisy(800, 650, 'd1-photo-pending', 92),\n"
                "  'photo0020.jpg': noisy(600, 500, 'd1-photo-0020-kid', 88),\n"
                "  'ai0018.jpg': small('d1-ai-0018-baseline'),\n"
                "}\n"
                "manifest = {}\n"
                "for k, v in out.items():\n"
                "  Path('/fixtures', k).write_bytes(v)\n"
                "  manifest[k] = {'bytes': len(v), 'sha256': hashlib.sha256(v).hexdigest()}\n"
                "Path('/fixtures/manifest.json').write_text(json.dumps(manifest, indent=2))\n"
                "print(json.dumps(manifest))\n"
            ),
        ],
        display_cmd=f"sudo -n docker run --rm --pull never --entrypoint python {img_0018['ref']} -c '<generate deterministic JPEG fixtures>'",
    )
    jpeg_verified = (fixtures_dir / "verified.jpg").read_bytes()
    jpeg_deleted = (fixtures_dir / "deleted.jpg").read_bytes()
    jpeg_pending = (fixtures_dir / "pending.jpg").read_bytes()
    jpeg_0020 = (fixtures_dir / "photo0020.jpg").read_bytes()
    jpeg_ai_0018 = (fixtures_dir / "ai0018.jpg").read_bytes()
    assert len(jpeg_verified) > CHUNK_BYTES and len(jpeg_deleted) > CHUNK_BYTES and len(jpeg_pending) > CHUNK_BYTES
    report["fixtures"] = json.loads((fixtures_dir / "manifest.json").read_text())

    db_started = False
    test_error: Exception | None = None
    try:
        # Start isolated DB container and wait healthy
        dc_run(img_0018["ref"], "setup.up_db", ["up", "-d", "--no-build", "--pull", "never", "--wait", "db"])
        db_started = True
        db_cid = dc_run(img_0018["ref"], "setup.db_cid", ["ps", "-q", "db"]).stdout.strip()
        assert db_cid, "Isolated db container failed to start"

        # =====================================================================
        # STAGE 1: 0018 baseline migration, synthetic seed (photos/chunks/
        #          tombstone/pending + settled AI request/reservation/ledger)
        # =====================================================================
        r_run(img_0018["ref"], "stage1.alembic_upgrade_0018", ["--entrypoint", "alembic", "api", "upgrade", "0018"])
        r_run(img_0018["ref"], "stage1.alembic_current_0018", ["--entrypoint", "alembic", "api", "current"])
        r_run(
            img_0018["ref"],
            "stage1.seed_synthetic",
            ["-e", "ENVIRONMENT=test", "--entrypoint", "python", "api", "-m", "ops.ai_maintenance", "seed-synthetic"],
        )
        r_run(
            img_0018["ref"],
            "stage1.authorize_empty",
            ["--entrypoint", "python", "api", "-m", "ops.ai_maintenance", "authorize-empty", "--confirm-reviewed"],
        )

        # Start 0018 api, worker, account-maintenance
        dc_run(img_0018["ref"], "stage1.up_0018_api", ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "api"])
        wait_http_live(api_port)
        r_st, r_body = probe_ready(api_port)
        assert r_st == 200 and r_body == {"status": "ok"}, (r_st, r_body)
        dc_run(
            img_0018["ref"],
            "stage1.up_0018_workers",
            ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "worker", "account-maintenance"],
        )
        c_0018 = [
            verify_container_image(svc, img_0018, f"stage1.verify_{svc}")
            for svc in ("api", "worker", "account-maintenance")
        ]
        report["stages"].append({
            "stage": "1_0018_initial",
            "db_revision": "0018",
            "active_image": img_0018["ref"],
            "containers": c_0018,
            "readiness": {"0018": {"status": r_st, "body": r_body}},
        })

        # Seed synthetic user, consent, 3 photos (verified, deleted, pending), 1 settled AI task
        fwd_u1 = {"X-Forwarded-For": "198.18.10.1"}
        st, reg, _ = http_json(
            api_port,
            "POST",
            "/v1/auth/register",
            {"email": "accept-d1-u1@example.com", "password": PASSWORD, "agreements": AGREEMENTS},
            fwd_u1,
        )
        assert st == 201, (st, reg)
        hdr_u1 = {**fwd_u1, "Authorization": f"Bearer {reg['access_token']}"}

        st, body, _ = http_json(
            api_port,
            "POST",
            "/v1/sync/consent",
            {"device_id": DEVICE, "privacy_version": CONSENT_VERSION},
            hdr_u1,
        )
        assert st == 200, (st, body)
        st, consent_get, _ = http_json(api_port, "GET", "/v1/sync/consent", None, hdr_u1)
        assert st == 200 and consent_get["photo_receipt"], (st, consent_get)
        receipt_u1 = consent_get["photo_receipt"]

        meal_v_id, photo_v_id = "d1-meal-verified-1", str(uuid4())
        meal_d_id, photo_d_id = "d1-meal-deleted-1", str(uuid4())
        meal_p_id, photo_p_id = "d1-meal-pending-1", str(uuid4())

        st, push_res, _ = http_json(
            api_port,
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
                            "foods": [{"name": "d1-verified"}],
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
                            "foods": [{"name": "d1-deleted"}],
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
                            "foods": [{"name": "d1-pending"}],
                        },
                    },
                ],
            },
            hdr_u1,
        )
        assert st == 200, (st, push_res)

        up_v = upload_photo_chunks(api_port, hdr_u1, meal_v_id, photo_v_id, jpeg_verified, receipt_u1)
        assert up_v["complete"] is True, up_v
        up_d = upload_photo_chunks(api_port, hdr_u1, meal_d_id, photo_d_id, jpeg_deleted, receipt_u1)
        assert up_d["complete"] is True, up_d
        meal_d_rev = next(op["revision"] for op in push_res["results"] if op["entity_id"] == meal_d_id)
        st, del_res, _ = http_json(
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
                        "foods": [{"name": "d1-deleted"}],
                    },
                }],
            },
            hdr_u1,
        )
        assert st == 200, (st, del_res)

        up_p = upload_photo_chunks(
            api_port, hdr_u1, meal_p_id, photo_p_id, jpeg_pending, receipt_u1, stop_after_chunks=1
        )
        assert up_p["complete"] is False and up_p["offset"] == CHUNK_BYTES, up_p

        op_ai_0018 = str(uuid4())
        st, ai_body, _ = http_json(
            api_port,
            "POST",
            "/v1/ai/recognitions",
            {
                "operation_id": op_ai_0018,
                "contract_version": "v1",
                "consent_version": "cost-notice-v1",
                "image": {
                    "mime": "image/jpeg",
                    "base64": base64.b64encode(jpeg_ai_0018).decode(),
                    "sha256": hashlib.sha256(jpeg_ai_0018).hexdigest(),
                },
                "user_description": "d1 0018 baseline ai task",
            },
            {**hdr_u1, "Idempotency-Key": op_ai_0018},
        )
        assert st == 202, (st, ai_body)
        baseline_ai_id = ai_body["request_id"]

        # Wait for 0018 worker container to settle baseline AI task
        deadline = time.monotonic() + 30
        ai_final = None
        while time.monotonic() < deadline:
            st, ai_poll, _ = http_json(api_port, "GET", f"/v1/ai/requests/{baseline_ai_id}", None, hdr_u1)
            assert st == 200, (st, ai_poll)
            if ai_poll["state"] == "succeeded":
                ai_final = ai_poll
                break
            time.sleep(0.3)
        assert ai_final is not None, "0018 worker did not settle baseline AI task within 30s"

        # Stop all writers per backend/ops/README.md
        stop_writers(img_0018["ref"], "stage1.stop_0018_writers")
        report["reconciliations"]["1_pre_0020_at_0018"] = reconcile(
            "1_pre_0020_at_0018", expect_quotas=False, expect_content_kid=False
        )

        # =====================================================================
        # STAGE 2: 0018 -> 0019 intermediate (readiness MUST return 503
        #          schema_not_ready, writers remain stopped)
        # =====================================================================
        r_run(img_0020["ref"], "stage2.alembic_current_before_0019", ["--entrypoint", "alembic", "api", "current"])
        r_run(img_0020["ref"], "stage2.alembic_upgrade_0019", ["--entrypoint", "alembic", "api", "upgrade", "0019"])
        r_run(img_0020["ref"], "stage2.alembic_current_0019", ["--entrypoint", "alembic", "api", "current"])
        r_run(img_0020["ref"], "stage2.photo_quota_check_0019", ["--entrypoint", "python", "api", "-m", "ops.photo_quota_check"])
        report["reconciliations"]["2_intermediate_0019"] = reconcile(
            "2_intermediate_0019", expect_quotas=True, expect_content_kid=False
        )

        # Probe 0020 api readiness on 0019 -> 503 schema_not_ready, then stop api immediately (worker/maint never started)
        dc_run(img_0020["ref"], "stage2.probe_0020_api_up", ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "api"])
        wait_http_live(api_port)
        c_s2_20 = verify_container_image("api", img_0020, "stage2.verify_0020_api")
        r19_20_st, r19_20_body = probe_ready(api_port)
        stop_writers(img_0020["ref"], "stage2.stop_after_0020_probe")
        assert r19_20_st == 503 and r19_20_body["error"]["code"] == "schema_not_ready", (r19_20_st, r19_20_body)

        # Probe 0018 api readiness on 0019 -> 503 schema_not_ready, then stop api immediately
        dc_run(img_0018["ref"], "stage2.probe_0018_api_up", ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "api"])
        wait_http_live(api_port)
        c_s2_18 = verify_container_image("api", img_0018, "stage2.verify_0018_api")
        r19_18_st, r19_18_body = probe_ready(api_port)
        stop_writers(img_0018["ref"], "stage2.stop_after_0018_probe")
        assert r19_18_st == 503 and r19_18_body["error"]["code"] == "schema_not_ready", (r19_18_st, r19_18_body)

        report["stages"].append({
            "stage": "2_intermediate_0019",
            "db_revision": "0019",
            "writers_kept_stopped": True,
            "readiness": {
                "0020": {"image": img_0020["ref"], "container": c_s2_20, "status": r19_20_st, "body": r19_20_body},
                "0018": {"image": img_0018["ref"], "container": c_s2_18, "status": r19_18_st, "body": r19_18_body},
            },
        })

        # =====================================================================
        # STAGE 3: 0019 -> 0020 upgrade, quota check, readiness, legacy verify,
        #          new 0020 write populating content_kid
        # =====================================================================
        r_run(img_0020["ref"], "stage3.alembic_upgrade_0020", ["--entrypoint", "alembic", "api", "upgrade", "0020"])
        r_run(img_0020["ref"], "stage3.alembic_current_0020", ["--entrypoint", "alembic", "api", "current"])
        r_run(img_0020["ref"], "stage3.photo_quota_check_0020", ["--entrypoint", "python", "api", "-m", "ops.photo_quota_check"])
        report["reconciliations"]["3a_after_upgrade_0020"] = reconcile(
            "3a_after_upgrade_0020", expect_quotas=True, expect_content_kid=True
        )

        # Check mismatched 0018 readiness on 0020 -> 503 schema_not_ready
        dc_run(img_0018["ref"], "stage3.probe_0018_api_up", ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "api"])
        wait_http_live(api_port)
        c_s3_18 = verify_container_image("api", img_0018, "stage3.verify_0018_api")
        r20_18_st, r20_18_body = probe_ready(api_port)
        stop_writers(img_0018["ref"], "stage3.stop_after_0018_probe")
        assert r20_18_st == 503 and r20_18_body["error"]["code"] == "schema_not_ready", (r20_18_st, r20_18_body)

        # Start matched 0020 api, check readiness 200, then start worker & account-maintenance
        dc_run(img_0020["ref"], "stage3.up_0020_api", ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "api"])
        wait_http_live(api_port)
        r20_20_st, r20_20_body = probe_ready(api_port)
        assert r20_20_st == 200 and r20_20_body == {"status": "ok"}, (r20_20_st, r20_20_body)
        dc_run(
            img_0020["ref"],
            "stage3.up_0020_workers",
            ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "worker", "account-maintenance"],
        )
        c_s3_20 = [
            verify_container_image(svc, img_0020, f"stage3.verify_0020_{svc}")
            for svc in ("api", "worker", "account-maintenance")
        ]
        report["stages"].append({
            "stage": "3_upgraded_0020",
            "db_revision": "0020",
            "active_image": img_0020["ref"],
            "containers": c_s3_20,
            "readiness": {
                "0020": {"image": img_0020["ref"], "status": r20_20_st, "body": r20_20_body},
                "0018": {"image": img_0018["ref"], "container": c_s3_18, "status": r20_18_st, "body": r20_18_body},
            },
        })

        # Verify legacy verified photo download + verify on 0020, and upload new 0020 photo with content_kid
        st, ver_20, _ = http_json(
            api_port,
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
        assert st == 200 and ver_20["confirmed"] == [photo_v_id], (st, ver_20)
        dl_sha_20 = download_photo_sha256(
            api_port, hdr_u1, meal_v_id, photo_v_id, hashlib.sha256(jpeg_verified).hexdigest(), len(jpeg_verified)
        )

        meal_20_id, photo_20_id = "d1-meal-0020-kid-1", str(uuid4())
        st, push_20, _ = http_json(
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
                        "foods": [{"name": "d1-0020-kid"}],
                    },
                }],
            },
            hdr_u1,
        )
        assert st == 200, (st, push_20)
        up_20 = upload_photo_chunks(api_port, hdr_u1, meal_20_id, photo_20_id, jpeg_0020, receipt_u1)
        assert up_20["complete"] is True, up_20
        report["usability_checks"]["at_0020_upgrade"] = {
            "legacy_photo_verify_confirmed": ver_20["confirmed"],
            "legacy_photo_download_sha256_match": dl_sha_20 == hashlib.sha256(jpeg_verified).hexdigest(),
            "new_0020_photo_complete": up_20["complete"],
        }

        # Stop writers before downgrade
        stop_writers(img_0020["ref"], "stage3.stop_0020_writers")
        r_run(img_0020["ref"], "stage3.photo_quota_check_after_write", ["--entrypoint", "python", "api", "-m", "ops.photo_quota_check"])
        report["reconciliations"]["3b_after_0020_write"] = reconcile(
            "3b_after_0020_write", expect_quotas=True, expect_content_kid=True
        )

        # =====================================================================
        # STAGE 4: Rollback 0020 -> 0019 (content_kid dropped, quotas preserved)
        # =====================================================================
        r_run(img_0020["ref"], "stage4.alembic_downgrade_0019", ["--entrypoint", "alembic", "api", "downgrade", "0019"])
        r_run(img_0020["ref"], "stage4.alembic_current_0019", ["--entrypoint", "alembic", "api", "current"])
        r_run(img_0020["ref"], "stage4.photo_quota_check_0019", ["--entrypoint", "python", "api", "-m", "ops.photo_quota_check"])
        report["reconciliations"]["4_rollback_0019"] = reconcile(
            "4_rollback_0019", expect_quotas=True, expect_content_kid=False
        )
        dc_run(img_0020["ref"], "stage4.probe_0020_api_up", ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "api"])
        wait_http_live(api_port)
        c_s4_20 = verify_container_image("api", img_0020, "stage4.verify_0020_api")
        r4_19_st, r4_19_body = probe_ready(api_port)
        stop_writers(img_0020["ref"], "stage4.stop_after_0020_probe")
        assert r4_19_st == 503 and r4_19_body["error"]["code"] == "schema_not_ready", (r4_19_st, r4_19_body)
        report["stages"].append({
            "stage": "4_rollback_0019",
            "db_revision": "0019",
            "writers_kept_stopped": True,
            "readiness": {
                "0020": {"image": img_0020["ref"], "container": c_s4_20, "status": r4_19_st, "body": r4_19_body},
            },
        })

        # =====================================================================
        # STAGE 5: Rollback 0019 -> 0018, switch to 0018 image, verify
        #          readiness & legacy data usability
        # =====================================================================
        r_run(img_0020["ref"], "stage5.alembic_downgrade_0018", ["--entrypoint", "alembic", "api", "downgrade", "0018"])
        r_run(img_0020["ref"], "stage5.alembic_current_0018", ["--entrypoint", "alembic", "api", "current"])
        report["reconciliations"]["5_rollback_0018"] = reconcile(
            "5_rollback_0018", expect_quotas=False, expect_content_kid=False
        )

        # Verify mismatched 0020 readiness on 0018 -> 503 schema_not_ready
        dc_run(img_0020["ref"], "stage5.probe_0020_api_up", ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "api"])
        wait_http_live(api_port)
        c_s5_20 = verify_container_image("api", img_0020, "stage5.verify_0020_api")
        r5_20_st, r5_20_body = probe_ready(api_port)
        stop_writers(img_0020["ref"], "stage5.stop_after_0020_probe")
        assert r5_20_st == 503 and r5_20_body["error"]["code"] == "schema_not_ready", (r5_20_st, r5_20_body)

        # Switch to matched 0018 image, start api -> readiness 200, then worker & account-maintenance
        dc_run(img_0018["ref"], "stage5.up_0018_api", ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "api"])
        wait_http_live(api_port)
        r5_18_st, r5_18_body = probe_ready(api_port)
        assert r5_18_st == 200 and r5_18_body == {"status": "ok"}, (r5_18_st, r5_18_body)
        dc_run(
            img_0018["ref"],
            "stage5.up_0018_workers",
            ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "worker", "account-maintenance"],
        )
        c_s5_18 = [
            verify_container_image(svc, img_0018, f"stage5.verify_0018_{svc}")
            for svc in ("api", "worker", "account-maintenance")
        ]
        report["stages"].append({
            "stage": "5_rollback_0018",
            "db_revision": "0018",
            "active_image": img_0018["ref"],
            "containers": c_s5_18,
            "readiness": {
                "0018": {"image": img_0018["ref"], "status": r5_18_st, "body": r5_18_body},
                "0020": {"image": img_0020["ref"], "container": c_s5_20, "status": r5_20_st, "body": r5_20_body},
            },
        })

        # Verify legacy data usability on rolled-back 0018 image: verify + download photos & read baseline AI request
        st, ver_rb18, _ = http_json(
            api_port,
            "POST",
            "/v1/sync/photos/verify",
            [
                {
                    "device_id": DEVICE,
                    "generation": GENERATION,
                    "meal_id": meal_v_id,
                    "photo_id": photo_v_id,
                    "sha256": hashlib.sha256(jpeg_verified).hexdigest(),
                    "byte_size": len(jpeg_verified),
                },
                {
                    "device_id": DEVICE,
                    "generation": GENERATION,
                    "meal_id": meal_20_id,
                    "photo_id": photo_20_id,
                    "sha256": hashlib.sha256(jpeg_0020).hexdigest(),
                    "byte_size": len(jpeg_0020),
                },
            ],
            hdr_u1,
        )
        assert st == 200 and sorted(ver_rb18["confirmed"]) == sorted([photo_v_id, photo_20_id]), (st, ver_rb18)
        dl_sha_rb18 = download_photo_sha256(
            api_port, hdr_u1, meal_v_id, photo_v_id, hashlib.sha256(jpeg_verified).hexdigest(), len(jpeg_verified)
        )
        dl_sha_rb18_20 = download_photo_sha256(
            api_port, hdr_u1, meal_20_id, photo_20_id, hashlib.sha256(jpeg_0020).hexdigest(), len(jpeg_0020)
        )
        st, ai_rb18, _ = http_json(api_port, "GET", f"/v1/ai/requests/{baseline_ai_id}", None, hdr_u1)
        assert st == 200 and ai_rb18["state"] == "succeeded", (st, ai_rb18)
        report["usability_checks"]["at_0018_rollback"] = {
            "photos_verify_confirmed_count": len(ver_rb18["confirmed"]),
            "legacy_photo_download_sha256_match": dl_sha_rb18 == hashlib.sha256(jpeg_verified).hexdigest(),
            "photo0020_download_sha256_match": dl_sha_rb18_20 == hashlib.sha256(jpeg_0020).hexdigest(),
            "baseline_ai_request_state": ai_rb18["state"],
        }

        # =====================================================================
        # STAGE 6: Re-upgrade 0018 -> 0020, quota check, readiness, usability
        # =====================================================================
        stop_writers(img_0018["ref"], "stage6.stop_0018_writers")
        r_run(img_0020["ref"], "stage6.alembic_current_before_reupgrade", ["--entrypoint", "alembic", "api", "current"])
        r_run(img_0020["ref"], "stage6.alembic_reupgrade_0020", ["--entrypoint", "alembic", "api", "upgrade", "0020"])
        r_run(img_0020["ref"], "stage6.alembic_current_0020", ["--entrypoint", "alembic", "api", "current"])
        r_run(img_0020["ref"], "stage6.photo_quota_check_reupgrade_0020", ["--entrypoint", "python", "api", "-m", "ops.photo_quota_check"])
        report["reconciliations"]["6_reupgraded_0020"] = reconcile(
            "6_reupgraded_0020", expect_quotas=True, expect_content_kid=True
        )

        dc_run(img_0020["ref"], "stage6.up_0020_api", ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "api"])
        wait_http_live(api_port)
        r6_20_st, r6_20_body = probe_ready(api_port)
        assert r6_20_st == 200 and r6_20_body == {"status": "ok"}, (r6_20_st, r6_20_body)
        dc_run(
            img_0020["ref"],
            "stage6.up_0020_workers",
            ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "worker", "account-maintenance"],
        )
        c_s6_20 = [
            verify_container_image(svc, img_0020, f"stage6.verify_0020_{svc}")
            for svc in ("api", "worker", "account-maintenance")
        ]
        dl_sha_re20 = download_photo_sha256(
            api_port, hdr_u1, meal_v_id, photo_v_id, hashlib.sha256(jpeg_verified).hexdigest(), len(jpeg_verified)
        )
        st, ai_re20, _ = http_json(api_port, "GET", f"/v1/ai/requests/{baseline_ai_id}", None, hdr_u1)
        assert st == 200 and ai_re20["state"] == "succeeded", (st, ai_re20)
        report["stages"].append({
            "stage": "6_reupgraded_0020",
            "db_revision": "0020",
            "active_image": img_0020["ref"],
            "containers": c_s6_20,
            "readiness": {"0020": {"image": img_0020["ref"], "status": r6_20_st, "body": r6_20_body}},
        })
        report["usability_checks"]["at_0020_reupgrade"] = {
            "legacy_photo_download_sha256_match": dl_sha_re20 == hashlib.sha256(jpeg_verified).hexdigest(),
            "baseline_ai_request_state": ai_re20["state"],
        }
    except Exception as exc:
        test_error = exc
        report["overall_status"] = "FAILED"
        report["error"] = str(exc)

    # =========================================================================
    # STRICT CLEANUP (Requirement 4):
    # 1. Stop ONLY this isolated project's containers.
    # 2. FIRST verify test DB container is actually stopped (`false|exited`)
    #    and zero containers of this project are running.
    # 3. If stop or verification fails -> PRESERVE SCENE, report non-zero!
    # 4. Only after verified DB stopped -> remove ONLY this project's
    #    containers/network/volume and ephemeral temp dir.
    # =========================================================================
    cleanup_ok = False
    cleanup_info: dict[str, object] = {
        "project": project,
        "db_stop_verified": False,
        "scene_preserved_on_failure": False,
    }
    try:
        if db_started:
            stop_all = dc_run(
                img_0020["ref"],
                "cleanup.stop_project_containers",
                ["stop", "api", "worker", "account-maintenance", "db"],
                check=False,
            )
            cleanup_info["stop_exit_code"] = stop_all.returncode

            db_state_proc = rec.run(
                "cleanup.verify_db_stopped",
                [
                    "sudo",
                    "-n",
                    "docker",
                    "inspect",
                    db_cid,
                    "--format",
                    "{{.State.Running}}|{{.State.Status}}|{{.State.ExitCode}}",
                ],
                check=False,
                display_cmd="sudo -n docker inspect <isolated_db_cid> --format '{{.State.Running}}|{{.State.Status}}|{{.State.ExitCode}}'",
            )
            running_proj_proc = rec.run(
                "cleanup.verify_no_running_project_containers",
                [
                    "sudo",
                    "-n",
                    "docker",
                    "ps",
                    "-q",
                    "--filter",
                    f"label=com.docker.compose.project={project}",
                ],
                check=False,
                display_cmd=f"sudo -n docker ps -q --filter label=com.docker.compose.project={project}",
            )
            db_state = db_state_proc.stdout.strip()
            cleanup_info["db_inspect_after_stop"] = db_state
            cleanup_info["running_project_containers_after_stop"] = running_proj_proc.stdout.strip()

            if (
                stop_all.returncode != 0
                or db_state_proc.returncode != 0
                or not db_state.startswith("false|exited|")
                or running_proj_proc.returncode != 0
                or running_proj_proc.stdout.strip() != ""
            ):
                cleanup_info["db_stop_verified"] = False
                cleanup_info["scene_preserved_on_failure"] = True
                raise RuntimeError(
                    f"DB stop verification failed; preserving scene! "
                    f"stop_rc={stop_all.returncode} db_state={db_state!r} running={running_proj_proc.stdout.strip()!r}"
                )
            cleanup_info["db_stop_verified"] = True

            # Only AFTER verifying DB is stopped, tear down THIS project's containers, network, and volume
            down_proc = dc_run(
                img_0020["ref"],
                "cleanup.compose_down_v",
                ["down", "-v", "--remove-orphans"],
                check=False,
            )
            cleanup_info["down_v_exit_code"] = down_proc.returncode
            if down_proc.returncode != 0:
                cleanup_info["scene_preserved_on_failure"] = True
                raise RuntimeError(f"compose down -v failed with rc={down_proc.returncode}")

        # Verify zero residual containers, volumes, networks for this project
        rem_c = rec.run(
            "cleanup.verify_no_containers",
            ["sudo", "-n", "docker", "ps", "-aq", "--filter", f"label=com.docker.compose.project={project}"],
            check=False,
            display_cmd=f"sudo -n docker ps -aq --filter label=com.docker.compose.project={project}",
        )
        rem_v = rec.run(
            "cleanup.verify_no_volumes",
            ["sudo", "-n", "docker", "volume", "ls", "-q", "--filter", f"label=com.docker.compose.project={project}"],
            check=False,
            display_cmd=f"sudo -n docker volume ls -q --filter label=com.docker.compose.project={project}",
        )
        rem_n = rec.run(
            "cleanup.verify_no_networks",
            ["sudo", "-n", "docker", "network", "ls", "-q", "--filter", f"label=com.docker.compose.project={project}"],
            check=False,
            display_cmd=f"sudo -n docker network ls -q --filter label=com.docker.compose.project={project}",
        )
        cleanup_info["residual_containers"] = rem_c.stdout.strip()
        cleanup_info["residual_volumes"] = rem_v.stdout.strip()
        cleanup_info["residual_networks"] = rem_n.stdout.strip()
        if any(x.returncode != 0 or x.stdout.strip() != "" for x in (rem_c, rem_v, rem_n)):
            raise RuntimeError(f"Residual project resources found: {cleanup_info}")

        # Verify pre-existing services untouched
        existing_ps = rec.run(
            "cleanup.verify_existing_services_untouched",
            ["sudo", "-n", "docker", "ps", "--format", "{{.Names}}\t{{.Status}}\t{{.Ports}}"],
            check=False,
            display_cmd="sudo -n docker ps --format '{{.Names}}\\t{{.Status}}\\t{{.Ports}}'",
        )
        cleanup_info["existing_running_containers"] = existing_ps.stdout.strip().splitlines()

        # Remove ephemeral secrets/work files (preserving only report outputs outside work_dir!)
        env_file.unlink(missing_ok=True)
        shutil.rmtree(work_dir, ignore_errors=False)
        cleanup_info["ephemeral_work_dir_removed"] = not work_dir.exists()
        cleanup_info["retained_pinned_images_for_next_step"] = [img_0018["ref"], img_0020["ref"]]
        cleanup_ok = True
    except Exception as cleanup_exc:
        cleanup_info["cleanup_error"] = str(cleanup_exc)
        cleanup_ok = False

    report["cleanup"] = cleanup_info
    if test_error is None and cleanup_ok:
        report["overall_status"] = "PASSED"
    else:
        report["overall_status"] = "FAILED"

    args.report_out.parent.mkdir(parents=True, exist_ok=True)
    args.report_out.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n")
    args.commands_out.write_text(json.dumps(rec.commands, indent=2, ensure_ascii=False) + "\n")

    if test_error is not None or not cleanup_ok:
        sys.stderr.write(f"SERVER_STEP1_FAILED: test_error={test_error!r} cleanup_ok={cleanup_ok}\n")
        return 1
    print("SERVER_STEP1_OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
