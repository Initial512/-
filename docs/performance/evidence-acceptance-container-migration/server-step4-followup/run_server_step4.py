#!/usr/bin/env python3
"""Run only D group step 4 against the archived 0021 image and isolate all state."""

import argparse
import base64
import hashlib
import hmac
import json
import os
import secrets
import shutil
import signal
import ssl
import subprocess
import sys
import tarfile
import time
from datetime import datetime
from pathlib import Path
from uuid import uuid4

from isolated_lifecycle import CommandResult, IsolatedLifecycle, OwnershipError
from sample_load import assess, run_window, write_json

# Reuse the archived HTTP, fixture upload and command helpers.
sys.path.append(str(Path(__file__).resolve().parent.parent / "server-step2-4"))
from run_server_step2_4 import (
    AGREEMENTS, CADDY_BIN, CHUNK_BYTES, COMMIT_0021, CONSENT_VERSION, CST, DEVICE,
    GENERATION, ISOLATED_GATEWAY, ISOLATED_SUBNET, POSTGRES_IMAGE_REF, Recorder,
    http_json, pick_free_loopback_port, probe_ready, upload_photo_chunks, wait_http_live,
)

IMAGE_ID = "sha256:5525f84ec202144cd1bfc6ca5a1f44fc58b5d3a6e81db292966d2bac37ff4cba"
IMAGE_REF = f"qingshi-accept-d24@{IMAGE_ID}"
SOURCE_SHA256 = "141c535197dc8d0f8f498b6f95e776d12aa3428307a224cc08c2e120617f025d"
DOCKER = ["sudo", "-n", "docker"]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--tar-0021", required=True, type=Path)
    parser.add_argument("--output-dir", required=True, type=Path)
    args = parser.parse_args()
    out = args.output_dir.resolve()
    logs = out / "logs"
    logs.mkdir(parents=True, exist_ok=True)

    pg_password, auth_pepper, password = (secrets.token_hex(24) for _ in range(3))
    password += "Aa4!"
    dummy_key = "sk-offline-standin-" + secrets.token_hex(24)
    rec = Recorder([
        (pg_password, "<PG_PASSWORD>"), (auth_pepper, "<AUTH_PEPPER>"),
        (password, "<SYNTHETIC_PASSWORD>"), (dummy_key, "<OFFLINE_KEY>"),
        (os.environ.get("USER", ""), "<SSH_USER>"),
    ])
    lifecycle = IsolatedLifecycle(prefix="qingshi-accept-d4", output_dir=out, runner=rec.lifecycle_runner)
    report = {"status": "FAILED", "pinned_source": COMMIT_0021, "started_ns": time.time_ns()}

    def host_snapshot(label):
        ps = rec.run(f"{label}.containers", DOCKER + ["ps", "--no-trunc", "--format", "{{.ID}}|{{.Names}}"])
        containers = dict(line.split("|", 1) for line in ps.stdout.splitlines())
        assert not any(name.startswith("qingshi-photo-cap-") for name in containers.values()), containers
        started = rec.run(f"{label}.container_started_at", DOCKER + [
            "inspect", "--format", "{{.Id}}|{{.State.Running}}|{{.State.StartedAt}}", *containers,
        ]).stdout.splitlines()
        listener = rec.run(f"{label}.listener", ["sudo", "-n", "ss", "-H", "-lntp", "sport = :443"]).stdout.strip()
        assert '"caddy"' in listener, listener
        return {"containers": sorted(started), "listener": " ".join(listener.split())}

    def check_c_group(label):
        active = rec.run(label, DOCKER + [
            "ps", "--filter", "name=^/qingshi-photo-cap-", "--format", "{{.Names}}",
        ]).stdout.strip()
        assert not active, f"C group is running: {active}"

    try:
        report["host_before"] = host_snapshot("preflight.host")
        report["preflight_uptime"] = rec.run("preflight.uptime", ["uptime"]).stdout.strip()
        for ref in (IMAGE_REF, POSTGRES_IMAGE_REF):
            info = rec.run("preflight.pinned_image", DOCKER + [
                "image", "inspect", ref, "--format", "{{.Id}}|{{json .RepoDigests}}",
            ]).stdout.strip()
            image_id, digests = info.split("|", 1)
            assert ref in json.loads(digests), info
            if ref == IMAGE_REF:
                assert image_id == IMAGE_ID, info
            report.setdefault("pinned_images", {})[ref] = image_id

        archive_sha = hashlib.sha256(args.tar_0021.read_bytes()).hexdigest()
        assert archive_sha == SOURCE_SHA256, archive_sha
        report["source_archive_sha256"] = archive_sha
        owned = lifecycle.allocate_exclusive()
        project, work = owned.project, owned.work_dir
        report["isolation"] = {"project": project, "work_dir": str(work), "subnet": ISOLATED_SUBNET,
                               "gateway": ISOLATED_GATEWAY}
        with tarfile.open(args.tar_0021, "r:gz") as archive:
            assert archive.pax_headers["comment"] == COMMIT_0021
            # The exact archive digest was verified before extraction.
            archive.extractall(work)
        backend = work / "backend"
        api_port, caddy_port = pick_free_loopback_port(), pick_free_loopback_port()
        while caddy_port == api_port:
            caddy_port = pick_free_loopback_port()
        report["isolation"].update(api_port=api_port, tls_port=caddy_port)

        env_file = work / "env.isolated"
        env_file.write_text(f"POSTGRES_PASSWORD={pg_password}\nAUTH_PEPPER={auth_pepper}\nM1_API_PORT={api_port}\n")
        env_file.chmod(0o600)
        pool_probe = work / "pool_probe.py"
        shutil.copyfile(Path(__file__).with_name("pool_probe.py"), pool_probe)
        pool_probe.chmod(0o644)

        override = work / "compose.isolated.yaml"
        override.write_text(f"""services:
  db:
    image: {POSTGRES_IMAGE_REF}
    pull_policy: never
  api:
    command:
      - pool_probe:create_app
      - --app-dir
      - /run/acceptance
      - --factory
      - --host
      - 0.0.0.0
      - --no-access-log
      - --proxy-headers
      - --forwarded-allow-ips={ISOLATED_GATEWAY}
    environment:
      AI_CREATES_PER_MINUTE: "100"
      DB_POOL_SIZE: "10"
      DB_MAX_OVERFLOW: "10"
      PHOTO_UPLOAD_CONCURRENCY: "4"
      PYTHONPATH: /app
      PYTHONDONTWRITEBYTECODE: "1"
    volumes:
      - {pool_probe}:/run/acceptance/pool_probe.py:ro
networks:
  default:
    ipam:
      config: !override
        - subnet: {ISOLATED_SUBNET}
          gateway: {ISOLATED_GATEWAY}
""")
        compose = ["sudo", "-n", "-E", "docker", "compose", "--project-name", project, "--env-file",
                   str(env_file), "-f", "compose.yaml", "-f", "ops/hk/compose.yaml",
                   "-f", "ops/hk/compose.release.yaml", "-f", "ops/hk/compose.release.deepseek.yaml",
                   "-f", str(override)]
        compose_env = {"PATH": os.environ["PATH"], "QINGSHI_IMAGE_REF": IMAGE_REF}

        def dc(label, parts, *, check=True, display=None):
            return rec.run(label, compose + parts, cwd=backend, env=compose_env, check=check,
                           display_cmd=f"QINGSHI_IMAGE_REF={IMAGE_REF} dc {display or ' '.join(parts)}")

        def oneoff(label, entrypoint, parts, *, service="api", display=None):
            return dc(label, ["run", "--rm", "--no-deps", "--pull", "never", "-T", "--entrypoint",
                              entrypoint, service, *parts],
                      display=f"run --rm --no-deps --pull never -T --entrypoint {entrypoint} "
                              f"{service} {display or ' '.join(parts)}")

        def psql(label, sql, extra=()):
            return dc(label, ["exec", "-T", "db", "psql", "-U", "qingshi", "-d", "qingshi",
                              "-XAt", "-v", "ON_ERROR_STOP=1", *extra, "-c", sql]).stdout.strip()

        prepare_files(backend, dummy_key, rec)
        dc("setup.up_db", ["up", "-d", "--no-build", "--pull", "never", "--wait", "db"])
        db_cid = dc("setup.db_container_id", ["ps", "-q", "db"]).stdout.strip()
        lifecycle.record_created_container(db_cid, is_db=True)
        network_id, volume = rec.run("setup.db_actual_network_and_volume", DOCKER + [
            "inspect", db_cid, "--format",
            '{{range .NetworkSettings.Networks}}{{.NetworkID}}{{end}}|'
            '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}',
        ]).stdout.strip().split("|")
        assert volume == f"{project}_pgdata", volume
        lifecycle.record_created_infra(network_id=network_id, volume_name=volume)
        report["isolation"].update(network_id=network_id, db_container_id=db_cid, pg_volume=volume)

        oneoff("setup.migrate_fresh_db", "alembic", ["upgrade", "0021"])
        schema = psql("setup.verify_0021", "SELECT version_num FROM alembic_version")
        assert schema == "0021", schema
        report["alembic_version"] = schema
        seed_worker(oneoff)
        fixtures = make_fixtures(work, rec)

        settings = oneoff("setup.effective_settings", "python", ["-c", """
import json
from app.config import Settings
from app.meal_photos import CHUNK_BYTES
s = Settings()
print(json.dumps(dict(chunk_bytes=CHUNK_BYTES, photo_upload_concurrency=s.photo_upload_concurrency,
                      db_pool_size=s.db_pool_size, db_max_overflow=s.db_max_overflow)))
"""], display="-c <report settings from fixed image>").stdout
        report["effective_settings"] = json.loads(settings)
        assert report["effective_settings"] == {
            "chunk_bytes": CHUNK_BYTES, "photo_upload_concurrency": 4, "db_pool_size": 10,
            "db_max_overflow": 10,
        }, report["effective_settings"]
        # This limit is the literal account bucket in the pinned app.main source.
        assert 'buckets.append(((group, owner), 1))' in (backend / "app/main.py").read_text()
        report["effective_settings"]["photo_account_concurrency"] = 1

        dc("setup.up_api", ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "api"])
        api_cid = dc("setup.api_container_id", ["ps", "-q", "api"]).stdout.strip()
        lifecycle.record_created_container(api_cid)
        api_image = rec.run("setup.api_image", DOCKER + [
            "inspect", api_cid, "--format", "{{.Image}}|{{.Config.Image}}|{{.State.Status}}",
        ]).stdout.strip()
        assert api_image == f"{IMAGE_ID}|{IMAGE_REF}|running", api_image
        wait_http_live(api_port)
        photo, headers = prepare_photo(api_port, password, fixtures["photo_verify.jpg"], rec)

        def capture_api():
            proc = rec.run("step4.capture_api_logs", DOCKER + ["logs", api_cid])
            raw = rec.sanitize(proc.stdout + "\n" + proc.stderr)
            rec.commands[-1].update(stdout="<archived logs>", stderr="<archived logs>")
            (logs / "step4-api-0021.log").write_text(raw, encoding="utf-8")
            pool_rows, http_events = [], []
            for line in raw.splitlines():
                if line.startswith("{"):
                    row = json.loads(line)
                    if row["event"].startswith("pool_") or row["event"] == "asgi_request":
                        pool_rows.append(row)
                    if row["event"] == "http":
                        http_events.append(row)
            with (out / "pool-probe.jsonl").open("w", encoding="utf-8") as stream:
                for row in pool_rows:
                    stream.write(json.dumps(row) + "\n")
            return pool_rows, http_events

        files = setup_caddy(work, api_port, caddy_port, rec)
        caddy_cmd, caddy_env, cert = files
        caddy_log = logs / "isolated-caddy.log"
        with caddy_log.open("wb") as log:
            caddy = subprocess.Popen(caddy_cmd, env=caddy_env, stdout=log, stderr=log)
            try:
                tls = ssl.create_default_context(cafile=str(cert))
                wait_http_live(caddy_port, tls_context=tls, timeout=20)
                report["tls"] = tls_checks(caddy_port, tls, auth_pepper, psql)

                def make_request(tag):
                    return http_json(caddy_port, "POST", "/v1/sync/photos/verify", [photo], {
                        "Authorization": headers["Authorization"], "X-Acceptance-Request": tag,
                    }, tls_context=tls, source_ip="127.0.0.1", timeout=10)

                sampler = DOCKER + [
                    "exec", "-i", "--env", "PGAPPNAME=d4-pg-sampler", db_cid, "psql", "-U", "qingshi",
                    "-d", "qingshi", "-XAt", "-v", "ON_ERROR_STOP=1",
                ]
                report["load_windows"] = []
                for attempt, seconds in enumerate((3, 6, 12), 1):
                    check_c_group(f"step4.c_group_before_{attempt}")
                    window, pg_rows = run_window(seconds, attempt, make_request, sampler, rec, out)
                    check_c_group(f"step4.c_group_after_{attempt}")
                    pool_rows, _ = capture_api()
                    stats = assess(window, pg_rows, pool_rows)
                    stats.update(attempt=attempt, started_ns=window["started_ns"], ended_ns=window["ended_ns"])
                    report["load_windows"].append(stats)
                    if (stats["both_layers_overlap_request_tags"] and stats["pool"]["interval_samples_overlapping"]
                            and stats["pool"]["borrow_events_overlapping"] and stats["pg"]["peak_active"]
                            and stats["status_counts"].get("200") and stats["status_counts"].get("429")):
                        break
                else:
                    raise RuntimeError("No load window met the two-layer overlap and admission checks")
                assert stats["pool"]["peak_checked_out"] <= 20 and not stats["pool"]["other_errors"], stats
                report["pool_config_observed"] = next(row for row in pool_rows if row["event"] == "pool_probe_start")
                assert report["pool_config_observed"]["size"] == report["pool_config_observed"]["max_overflow"] == 10

                report["recognition"] = enqueue_recognition(caddy_port, tls, headers, fixtures["S4.jpg"])
                _, http_events = capture_api()
                load_ids = {row["request_id"] for row in window["requests"]}
                assert load_ids <= {row["request_id"] for row in http_events if row["route"] == "/v1/sync/photos/verify"}
                report["http_timing_events"] = len(http_events)
            finally:
                if caddy.poll() is None:
                    caddy.send_signal(signal.SIGTERM)
                    caddy.wait(timeout=10)
                rec.commands.append({
                    "label": "step4.caddy_run", "command": " ".join(caddy_cmd),
                    "exit_code": caddy.returncode, "stdout": "<archived logs>", "stderr": "<archived logs>",
                })
        assert caddy.returncode == 0, caddy.returncode

        lifecycle.verify_before_stop()
        dc("step4.stop_api_before_worker", ["stop", "api"])
        worker = oneoff("step4.worker_timing", "python", ["-c", WORKER_CODE], service="worker",
                        display="-c <offline DeepSeek transport, 20 ms>")
        worker_log = rec.sanitize(worker.stderr)
        (logs / "step4-worker-timing.log").write_text(worker_log, encoding="utf-8")
        worker_result = json.loads(worker.stdout.strip().splitlines()[-1])
        assert worker_result["worked"] and worker_result["upstream_calls"] == 1, worker_result
        timings = {}
        for line in worker_log.splitlines():
            if line.startswith("{"):
                row = json.loads(line)
                if row["event"] in {"ai_dispatch", "worker_finished"}:
                    timings[row["event"]] = row
        assert timings["ai_dispatch"]["queue_wait_ms"] >= 0 and timings["worker_finished"]["provider_latency_ms"] >= 20
        assert timings["worker_finished"]["settled"] is True, timings
        report["worker"] = {"result": worker_result, "timings": timings}
        report["load_after_uptime"] = rec.run("step4.uptime_after", ["uptime"]).stdout.strip()
        report["status"] = "PASSED"
    except Exception as exc:
        report["error"] = rec.sanitize(str(exc))
        if isinstance(exc, OwnershipError):
            report["cleanup"] = {"scene_preserved": True, "error": report["error"]}
    finally:
        if lifecycle.owned and "cleanup" not in report:
            def cleanup_compose(label, parts):
                proc = dc(label, parts, check=False)
                return CommandResult(proc.returncode, proc.stdout, proc.stderr)

            try:
                ok, report["cleanup"] = lifecycle.cleanup(
                    compose_stop_fn=lambda: cleanup_compose("cleanup.stop", ["stop", "api", "db"]),
                    compose_down_v_fn=lambda: cleanup_compose("cleanup.down_v", ["down", "-v", "--remove-orphans"]),
                )
                if not ok:
                    report["status"] = "FAILED"
            except Exception as exc:
                report["cleanup"] = {"scene_preserved": True, "error": rec.sanitize(str(exc))}
                report["status"] = "FAILED"
        try:
            report["host_after"] = host_snapshot("cleanup.host")
            report["host_preserved"] = report["host_after"] == report.get("host_before")
            if not report["host_preserved"]:
                report["status"] = "FAILED"
        except Exception as exc:
            report["status"] = "FAILED"
            report["host_snapshot_error"] = rec.sanitize(str(exc))
        report["ended_ns"] = time.time_ns()
        write_json(out / "commands.json", rec.commands)
        write_json(out / "summary.json", report)

    print(f"SERVER_STEP4_{report['status']}")
    return int(report["status"] != "PASSED")


def prepare_files(backend, dummy_key, rec):
    priv = backend / "private-state"
    dispatch_dir = priv / "dispatch"
    ds_state_dir = priv / "deepseek-state"
    ds_key_dir = priv / "deepseek-key"
    recipe_dir = backend / "recipe-library"
    for d in (priv, dispatch_dir, ds_state_dir, ds_key_dir, recipe_dir):
        d.mkdir(mode=0o755, parents=True, exist_ok=True)
        d.chmod(0o755)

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
    ds_key_file.write_text(dummy_key + "\n", encoding="ascii")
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



def make_fixtures(work, rec):
    directory = work / "fixtures"
    directory.mkdir(mode=0o755)
    rec.run("setup.generate_fixtures", DOCKER + [
        "run", "--rm", "--pull", "never", "--network", "none", "--user",
        f"{os.getuid()}:{os.getgid()}", "-v", f"{directory}:/fixtures:rw",
        "--entrypoint", "python", IMAGE_REF, "-c",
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
                "  'S4.jpg': small('d24-S4-caddy-timing'),\n"
                "}\n"
                "m = {}\n"
                "for k, v in out.items():\n"
                "  Path('/fixtures', k).write_bytes(v)\n"
                "  m[k] = {'bytes': len(v), 'sha256': hashlib.sha256(v).hexdigest()}\n"
                "Path('/fixtures/manifest.json').write_text(json.dumps(m, indent=2))\n"
        ),
    ], display_cmd=f"docker run --rm --pull never --network none {IMAGE_REF} -c <synthetic JPEG fixtures>")
    return {path.name: path.read_bytes() for path in directory.glob("*.jpg")}


def setup_caddy(work, api_port, caddy_port, rec):
    caddy_dir = work / "caddy"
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
    # Keep the server command record compact.
    rec.commands[-1]["stdout"] = "<VALIDATED_ISOLATED_CADDY_JSON>"

    return [CADDY_BIN, "run", "--config", str(caddyfile), "--adapter", "caddyfile"], caddy_env, cert_file


WORKER_CODE = """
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
        payload = json.dumps({
            "id": "chatcmpl-offline-standin",
            "model": "deepseek-flash",
            "choices": [{
                "index": 0,
                "finish_reason": "stop",
                "message": {
                    "role": "assistant",
                    "content": json.dumps({"items": [{"name": "synthetic_food", "calories": 250}]})
                }
            }],
            "usage": {
                "prompt_tokens": 120,
                "completion_tokens": 40,
                "total_tokens": 160,
                "prompt_cache_hit_tokens": 20,
                "prompt_cache_miss_tokens": 100
            }
        }, ensure_ascii=False).encode("utf-8")
        super().__init__(HTTPResponse(200, payload))
        self.call_digests = []

    def post(self, url, body, headers, timeout):
        time.sleep(20 / 1000.0)
        self.call_digests.append(hashlib.sha256(encode_body(body)).hexdigest())
        return super().post(url, body, headers, timeout)

transport = CountingOfflineTransport()
provider = DeepSeekProvider(transport=transport)
now = int(time.time())
q = Queue(engine, cfg, lambda: now)
w = Worker(q, provider=provider)
out = {"worked": False, "fault": None, "upstream_calls": 0, "request_body_sha256": []}
try:
    out["worked"] = bool(w.run_one())
except Fault as exc:
    out["fault"] = {"status": exc.status, "code": exc.code}
finally:
    out["upstream_calls"] = len(transport.calls)
    out["request_body_sha256"] = transport.call_digests
    engine.dispose()
print(json.dumps(out))
"""


def seed_worker(oneoff):
    now = datetime.now(CST)
    common = ["-m", "ops.ai_maintenance"]
    reviewed = ["--reviewer", "acceptance_d4", "--review-ref", "d4-offline", "--confirm-reviewed"]
    oneoff("setup.seed_tariff", "python", common + ["seed-cny-real", "--confirm-reviewed"])
    for scope, period, reason in (
        ("global", now.strftime("%Y-%m"), "monthly_allocation"),
        ("user_daily_default", now.strftime("%Y-%m-%d"), "daily_default"),
    ):
        oneoff(f"setup.grant_{scope}", "python", common + [
            "grant-budget", "--operation-id", str(uuid4()), "--scope", scope, "--period", period,
            "--amount-nanos", "50000000000", "--reason", reason, *reviewed,
        ])
    oneoff("setup.grant_sends", "python", common + [
        "grant-sends", "--operation-id", str(uuid4()), "--kind", "recognition", "--sends", "10",
        "--reason", "acceptance_test", *reviewed,
    ])
    oneoff("setup.authorize_dispatch", "python", common + ["authorize-empty", "--confirm-reviewed"])


def prepare_photo(port, password, raw, rec):
    status, reg, _ = http_json(port, "POST", "/v1/auth/register", {
        "email": "accept-d4-photo@example.com", "password": password, "agreements": AGREEMENTS,
    }, {"X-Forwarded-For": "198.18.24.1"})
    assert status == 201, status
    rec.redactions.append((reg["access_token"], "<SYNTHETIC_ACCESS_TOKEN>"))
    headers = {"Authorization": f"Bearer {reg['access_token']}"}
    status, _, _ = http_json(port, "POST", "/v1/sync/consent", {
        "device_id": DEVICE, "privacy_version": CONSENT_VERSION,
    }, headers)
    assert status == 200, status
    status, consent, _ = http_json(port, "GET", "/v1/sync/consent", headers=headers)
    assert status == 200 and consent["photo_receipt"], status
    rec.redactions.append((consent["photo_receipt"], "<SYNTHETIC_PHOTO_RECEIPT>"))
    meal_id, photo_id = "d4-meal-photo-1", str(uuid4())
    photo = {"meal_id": meal_id, "sha256": hashlib.sha256(raw).hexdigest(), "byte_size": len(raw)}
    status, _, _ = http_json(port, "POST", "/v1/sync/push", {
        "device_id": DEVICE, "batch_id": str(uuid4()), "generation": GENERATION,
        "operations": [{
            "operation_id": str(uuid4()), "entity_type": "meal", "entity_id": meal_id,
            "base_revision": 0, "schema_version": 1, "deleted": False,
            "payload": {"photos": [{**photo, "id": photo_id, "status": "local_saved"}],
                        "foods": [{"name": "d4-synthetic-photo"}]},
        }],
    }, headers)
    assert status == 200, status
    assert len(raw) > CHUNK_BYTES
    uploaded = upload_photo_chunks(port, headers, meal_id, photo_id, raw, consent["photo_receipt"])
    assert uploaded["complete"] is True, uploaded
    return dict(photo, photo_id=photo_id, device_id=DEVICE, generation=GENERATION), headers


def tls_checks(port, tls, pepper, psql):
    status, body, headers = probe_ready(port, tls_context=tls)
    assert status == 200 and body == {"status": "ok"}, (status, body)
    security = {key: headers.get(key) for key in (
        "strict-transport-security", "x-content-type-options", "referrer-policy", "cache-control",
    )}
    assert security == {
        "strict-transport-security": "max-age=31536000", "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer", "cache-control": "no-store",
    }, security
    outside, _, _ = http_json(port, "GET", "/outside-backend-allowlist", tls_context=tls)
    assert outside == 404, outside

    sources = ("127.0.0.1", "127.0.0.2")
    spoofed = ("203.0.113.77", "203.0.113.88")
    for source, fake in zip(sources, spoofed):
        status_login, _, _ = http_json(port, "POST", "/v1/auth/login", {
            "email": f"proxy-{source[-1]}@example.com", "password": "synthetic-wrong-password",
        }, {"X-Forwarded-For": fake, "Forwarded": f"for={fake}", "X-Real-IP": fake},
            tls_context=tls, source_ip=source)
        assert status_login == 401, status_login

    hits = {}
    for ip in (*sources, *spoofed, ISOLATED_GATEWAY):
        key = hmac.new(pepper.encode(), f"login:ip:{ip}".encode(), hashlib.sha256).hexdigest()
        hits[ip] = int(psql(f"step4.trusted_proxy_{ip}",
                           f"SELECT COALESCE((SELECT count FROM auth_rate_limits WHERE key = '{key}'), 0)"))
    assert hits == dict(zip((*sources, *spoofed, ISOLATED_GATEWAY), (1, 1, 0, 0, 0))), hits
    return {"verified_cert_and_ip_san": True, "readiness_status": status, "readiness_body": body,
            "security_headers": security, "outside_allowlist": outside, "login_bucket_hits": hits}


def enqueue_recognition(port, tls, headers, raw):
    op = str(uuid4())
    status, body, response_headers = http_json(port, "POST", "/v1/ai/recognitions", {
        "operation_id": op, "contract_version": "v1", "consent_version": "cost-notice-v1",
        "image": {"mime": "image/jpeg", "base64": base64.b64encode(raw).decode(),
                  "sha256": hashlib.sha256(raw).hexdigest()},
        "user_description": "synthetic D4 TLS recognition",
    }, {**headers, "Idempotency-Key": op}, tls_context=tls)
    assert status == 202, (status, body)
    return {"status": status, "task_id": body["request_id"], "http_request_id": response_headers["x-request-id"]}


if __name__ == "__main__":
    raise SystemExit(main())
