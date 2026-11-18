"""Fresh-project ECS acceptance. Preserves every volume and private artifact."""

import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import time

root = Path(__file__).resolve().parent
private = root / "private-state"
private.mkdir(mode=0o700, exist_ok=True)
env = private / "test.env"
if set(sys.argv[1:]) - {"--resume", "--http-only"}:
    raise SystemExit("Unknown validation argument")
resume = "--resume" in sys.argv[1:]
http_only = "--http-only" in sys.argv[1:]
if http_only and not resume:
    raise SystemExit("HTTP-only requires an existing verified test environment")
if env.exists() and not resume:
    raise SystemExit("Existing state preserved; use a fresh test directory")
values = (
    dict(line.split("=", 1) for line in env.read_text().splitlines())
    if resume
    else {
        "COMPOSE_PROJECT_NAME": "qingshi-m3a-" + secrets.token_hex(5),
        **{
            k: secrets.token_hex(32)
            for k in ("POSTGRES_PASSWORD", "MOCK_ACCESS_TOKEN", "AUTH_PEPPER")
        },
    }
)
project = values["COMPOSE_PROJECT_NAME"]
if not resume:
    fd = os.open(env, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as out:
        out.write("".join(f"{k}={v}\n" for k, v in values.items()))
evidence = private / ("evidence-" + secrets.token_hex(5))
evidence.mkdir(mode=0o700)
compose = [
    "docker",
    "compose",
    "--env-file",
    str(env),
    "-f",
    str(root / "compose.yaml"),
]
print("Isolated project: " + project, flush=True)
print("Evidence directory: " + evidence.name, flush=True)


def dc(*args, expected=0, capture=False):
    p = subprocess.run(compose + list(args), capture_output=capture, text=True)
    if p.returncode != expected:
        if capture:
            (
                evidence / ("private-failure-" + secrets.token_hex(4) + ".txt")
            ).write_text(p.stdout + "\n" + p.stderr)
        raise RuntimeError("Isolated command failed; inspect private evidence")
    return p.stdout if capture else ""


def phase(name, suffix=""):
    out = dc(
        "exec",
        "-T",
        "api",
        "env",
        "PYTHONPATH=/app",
        "python",
        "/tmp/m3a-inside.py",
        name,
        capture=True,
    )
    (evidence / (name + suffix + ".jsonl")).write_text(out)
    print(out, end="", flush=True)


passed = False
try:
    dc("config", "--quiet")
    if not http_only:
        dc("build", "api", "worker", "validation")
    dc("up", "-d", "--wait", "db")
    if not resume:
        dc("run", "--rm", "--no-deps", "api", "alembic", "upgrade", "0003")
        dc(
            "exec",
            "-T",
            "db",
            "psql",
            "-U",
            "qingshi",
            "-v",
            "ON_ERROR_STOP=1",
            "-c",
            "INSERT INTO ai_requests(id,owner,operation_id,payload_hash,kind,state,prompt_version,result,acked) VALUES ('legacy-m3a-preserved','legacy-owner','legacy-op','legacy-hash','recipe','succeeded','recipe-recommend-v3','{\"content\":\"synthetic-legacy-result\"}',false)",
        )
    dc("up", "-d", "--wait", "api")
    dc("exec", "-T", "api", "alembic", "upgrade", "head")
    old = dc(
        "exec",
        "-T",
        "db",
        "psql",
        "-U",
        "qingshi",
        "-Atc",
        "SELECT id,owner,operation_id,payload_hash,result,user_id IS NULL FROM ai_requests WHERE id='legacy-m3a-preserved'",
        capture=True,
    )
    assert "synthetic-legacy-result" in old and old.strip().endswith("|t")
    (evidence / "legacy-preserved.txt").write_text(old)
    if not http_only:
        out = dc(
            "run",
            "--rm",
            "--no-deps",
            "validation",
            "python",
            "-m",
            "pytest",
            "-q",
            "tests",
            capture=True,
        )
        (evidence / "pytest.txt").write_text(out)
        print(out, flush=True)
    dc("cp", str(root / "inside.py"), "api:/tmp/m3a-inside.py")
    dc("up", "-d", "worker")
    phase("baseline")
    dc("restart", "api", "worker", "db")
    dc("up", "-d", "--wait", "api", "worker")
    phase("restart", "-containers")
    dc("stop", "db")
    try:
        phase("outage")
    finally:
        dc("start", "db")
    dc("up", "-d", "--wait", "api", "worker")
    phase("restart", "-database-recovery")
    for index, point in enumerate(("claimed", "dispatch_marked", "provider_returned")):
        dc("stop", "worker")
        phase("prepare-crash", "-" + point)
        crash = f"""
import os,json
from sqlalchemy import create_engine
from app.config import Settings
from app.queue import Queue
from app.worker import Worker
c=Settings();w=Worker(Queue(create_engine(c.database_url,hide_parameters=True),c))
def hook(stage):
    if stage=={point!r}:
        print(json.dumps({{'crash_boundary':stage,'fake_provider_calls':w.provider.calls}}),flush=True)
        os._exit(91)
w.run_one(hook)
raise RuntimeError('crash boundary not reached')
"""
        out = dc(
            "run",
            "--rm",
            "--no-deps",
            "worker",
            "python",
            "-c",
            crash,
            expected=91,
            capture=True,
        )
        (evidence / ("crash-" + point + ".txt")).write_text(out)
        time.sleep(7)
        dc("start", "worker")
        phase("verify-before" if index == 0 else "verify-after", "-" + point)
        time.sleep(1)
    inspections = {}
    for service in ("api", "worker", "db"):
        cid = dc("ps", "-q", service, capture=True).strip()
        data = json.loads(
            subprocess.check_output(["docker", "inspect", cid], text=True)
        )[0]
        ports = data["NetworkSettings"]["Ports"] or {}
        assert all(not value for value in ports.values())
        inspections[service] = {
            "image": data["Image"],
            "ports": ports,
            "mounts": [
                {
                    "type": m["Type"],
                    "name": m.get("Name"),
                    "destination": m["Destination"],
                }
                for m in data["Mounts"]
            ],
        }
    (evidence / "containers.json").write_text(json.dumps(inspections, indent=2))
    logs = dc("logs", "--no-color", "api", "worker", capture=True)
    assert all(v not in logs for k, v in values.items() if k != "COMPOSE_PROJECT_NAME")
    scan = subprocess.run(
        compose
        + [
            "exec",
            "-T",
            "api",
            "python",
            "-c",
            "import json,sys;from pathlib import Path;s=json.loads(Path('/tmp/qingshi-m3a-private.json').read_text())['secrets'];rows=[json.loads(p.read_text()) for p in Path('/tmp/qingshi-test-mail').glob('*.json')];s += [r[k] for r in rows for k in ('email','token')];logs=sys.stdin.read();assert all(v not in logs for v in s);print('known secret log scan passed')",
        ],
        input=logs,
        capture_output=True,
        text=True,
    )
    assert scan.returncode == 0
    (evidence / "log-scan.txt").write_text(scan.stdout)
    passed = True
finally:
    dc("stop")
    summary = {
        "project": project,
        "passed": passed,
        "stopped": True,
        "volumes_preserved": True,
        "public_ports": [],
        "provider": "offline FakeProvider",
        "real_ai_calls": 0,
        "real_mail_calls": 0,
        "https": "BLOCKED_NO_DOMAIN",
    }
    (evidence / "summary.json").write_text(json.dumps(summary, indent=2))
    print(json.dumps(summary), flush=True)
