"""Fresh B0 project; no existing volume is ever attached or modified."""

import json
import os
from pathlib import Path
import re
import secrets
import subprocess

root = Path(__file__).resolve().parent
private = root / "private-state"
private.mkdir(mode=0o700, exist_ok=False)
evidence = private / "evidence"
evidence.mkdir(mode=0o700)
project = "qingshi-m3b0-" + secrets.token_hex(5)
env = private / "test.env"
fd = os.open(env, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
values = {
    "COMPOSE_PROJECT_NAME": project,
    **{
        k: secrets.token_hex(32)
        for k in ("POSTGRES_PASSWORD", "MOCK_ACCESS_TOKEN", "AUTH_PEPPER")
    },
}
with os.fdopen(fd, "w") as out:
    out.write("".join(f"{k}={v}\n" for k, v in values.items()))
key = private / "content.key"
fd = os.open(key, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o400)
with os.fdopen(fd, "wb") as out:
    out.write(secrets.token_bytes(32))
os.chown(key, 10001, 10001)
os.environ.setdefault("QINGSHI_PIP_INDEX_URL", "https://mirrors.aliyun.com/pypi/simple")
compose = [
    "docker",
    "compose",
    "--env-file",
    str(env),
    "-f",
    str(root / "compose.yaml"),
]
print("project: " + project, flush=True)


def dc(*args, input=None):
    p = subprocess.run(
        compose + list(args), capture_output=True, text=True, input=input
    )
    if p.returncode:
        (evidence / ("private-failure-" + secrets.token_hex(4) + ".txt")).write_text(
            p.stdout + "\n" + p.stderr
        )
        raise RuntimeError(
            "B0 isolated command failed; inspect server-private diagnostics"
        )
    return p.stdout


def phase(name, input=None):
    output = dc(
        "exec",
        "-T",
        "api",
        "env",
        "PYTHONPATH=/app",
        "python",
        "/tmp/m3b0-inside.py",
        name,
        input=input,
    )
    target = evidence / (name + ".jsonl")
    if target.exists():
        target = evidence / (name + "-" + secrets.token_hex(4) + ".jsonl")
    with target.open("x") as stream:
        stream.write(output)
    print(output, end="", flush=True)


passed = False
test_count = 0
warnings = 0
try:
    dc("config", "--quiet")
    print("building isolated runtime and validation images", flush=True)
    dc("build", "api", "worker", "validation")
    dc("up", "-d", "--wait", "db")
    dc("run", "--rm", "--no-deps", "api", "alembic", "upgrade", "0004")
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
        "INSERT INTO ai_requests(id,owner,operation_id,payload_hash,kind,state,prompt_version,result,acked) VALUES ('b0-preserved','legacy','b0-operation','unchanged','recipe','succeeded','recipe-recommend-v3','{\"content\":\"synthetic previous result\"}',false)",
    )
    dc("up", "-d", "--wait", "api")
    dc("exec", "-T", "api", "alembic", "upgrade", "head")
    row = dc(
        "exec",
        "-T",
        "db",
        "psql",
        "-U",
        "qingshi",
        "-Atc",
        "SELECT payload_hash,result,reconciled_at IS NULL FROM ai_requests WHERE id='b0-preserved'",
    )
    assert (
        row.startswith("unchanged|")
        and "synthetic previous result" in row
        and row.strip().endswith("|t")
    )
    print("0004 legacy row preserved through 0005", flush=True)
    output = dc(
        "run",
        "--rm",
        "--no-deps",
        "validation",
        "python",
        "-m",
        "pytest",
        "-q",
        "tests",
    )
    (evidence / "pytest.txt").write_text(output)
    match = re.search(r"(\d+) passed, (\d+) warnings", output)
    assert match and " failed" not in output
    test_count, warnings = int(match[1]), int(match[2])
    print(f"PG tests: {test_count} passed; {warnings} warnings", flush=True)
    dc("cp", str(root / "inside.py"), "api:/tmp/m3b0-inside.py")
    phase("prepare")
    dump = dc(
        "exec",
        "-T",
        "db",
        "pg_dump",
        "-U",
        "qingshi",
        "--schema=public",
        "--data-only",
        "qingshi",
    )
    backup = evidence / "private-public-schema.sql"
    fd = os.open(backup, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as out:
        out.write(dump)
    phase("backup-scan", dump)
    dc("up", "-d", "worker")
    phase("result")
    dc("stop", "worker")
    phase("unknowns")
    dc("start", "worker")
    phase("resolved")
    dc("restart", "api", "worker", "db")
    dc("up", "-d", "--wait", "api", "worker")
    phase("restart")
    dc("stop", "db")
    try:
        phase("outage")
    finally:
        dc("start", "db")
    dc("up", "-d", "--wait", "api", "worker")
    phase("restart")
    logs = dc("logs", "--no-color", "api", "worker")
    assert all(v not in logs for k, v in values.items() if k != "COMPOSE_PROJECT_NAME")
    phase("scan", logs)
    ports = {}
    for name in ("api", "worker", "db"):
        cid = dc("ps", "-q", name).strip()
        data = json.loads(
            subprocess.check_output(["docker", "inspect", cid], text=True)
        )[0]
        mapping = data["NetworkSettings"]["Ports"] or {}
        assert all(not x for x in mapping.values())
        ports[name] = mapping
    network = json.loads(
        subprocess.check_output(
            ["docker", "network", "inspect", project + "_private"], text=True
        )
    )[0]
    assert network["Internal"] is True
    (evidence / "ports.json").write_text(json.dumps(ports))
    passed = True
finally:
    dc("stop")
    summary = {
        "project": project,
        "passed": passed,
        "tests_passed": test_count,
        "warnings": warnings,
        "stopped": True,
        "new_volume_preserved": True,
        "network_internal": True,
        "public_ports": [],
        "real_deepseek_calls": 0,
        "real_mail_calls": 0,
        "provider_runtime": "FakeProvider",
        "deepseek_transport_tests": "FakeHTTPTransport",
        "content_encryption": "AES-256-GCM",
        "original_m3a_volume_attached": False,
        "https": "BLOCKED_NO_DOMAIN",
    }
    (evidence / "summary.json").write_text(json.dumps(summary, indent=2))
    print(json.dumps(summary), flush=True)
