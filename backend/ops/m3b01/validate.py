"""M3-B.0.1 fresh isolated project: PG regression + real dump/restore drill.

Never attaches, migrates or deletes an existing volume. FakeProvider only.
Reuses ../m3b0/compose.yaml (internal network, no host ports) with new secrets.
"""

import json
import os
from pathlib import Path
import re
import secrets
import subprocess

root = Path(__file__).resolve().parent
private = root / "private-state"
private.mkdir(mode=0o700, exist_ok=False)
project = "qingshi-m3b01-" + secrets.token_hex(5)
env = private / "test.env"
values = {
    "COMPOSE_PROJECT_NAME": project,
    **{
        k: secrets.token_hex(32)
        for k in ("POSTGRES_PASSWORD", "MOCK_ACCESS_TOKEN", "AUTH_PEPPER")
    },
}
fd = os.open(env, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
with os.fdopen(fd, "w") as out:
    out.write("".join(f"{k}={v}\n" for k, v in values.items()))
# compose.yaml mounts ./private-state/content.key relative to the m3b0 directory.
compose_dir = root.parent / "m3b0"
key_dir = compose_dir / "private-state"
if key_dir.exists():
    raise RuntimeError("m3b0/private-state must not exist in this fresh upload")
key_dir.mkdir(mode=0o700)
key = key_dir / "content.key"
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
    str(compose_dir / "compose.yaml"),
]
volumes_before = subprocess.check_output(
    ["docker", "volume", "ls", "-q"], text=True
).split()
print("project: " + project, flush=True)


def dc(*args, input=None):
    p = subprocess.run(
        compose + list(args), capture_output=True, text=True, input=input
    )
    if p.returncode:
        (private / ("failure-" + secrets.token_hex(4) + ".txt")).write_text(
            p.stdout + "\n" + p.stderr
        )
        raise RuntimeError("isolated command failed; see server-private diagnostics")
    return p.stdout


def psql(db, sql, input=None):
    return dc(
        "exec",
        "-T",
        "db",
        "psql",
        "-U",
        "qingshi",
        "-d",
        db,
        "-v",
        "ON_ERROR_STOP=1",
        "-Atq",
        *(["-c", sql] if sql else []),
        input=input,
    )


def drill(phase, db="qingshi", input=None):
    out = dc(
        "exec",
        "-T",
        "api",
        "env",
        "PYTHONPATH=/app",
        "python",
        "/tmp/m3b01-drill.py",
        phase,
        input=input,
    )
    print(out, end="", flush=True)
    return [json.loads(line) for line in out.splitlines() if line.startswith("{")]


summary = {"project": project, "passed": False, "real_deepseek_calls": 0}
try:
    dc("config", "--quiet")
    dc("build", "api", "worker", "validation")
    dc("up", "-d", "--wait", "db")
    dc("up", "-d", "--wait", "api")  # api runs alembic upgrade head; worker NOT started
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
    )
    (private / "pytest.txt").write_text(out)
    m = re.search(r"(\d+) passed(?:, (\d+) skipped)?, (\d+) warnings", out)
    assert m and " failed" not in out and " error" not in out
    summary |= {
        "pg_passed": int(m[1]),
        "pg_skipped": int(m[2] or 0),
        "pg_warnings": int(m[3]),
    }
    print(f"PG tests: {m[0]}", flush=True)

    dc("cp", str(root / "drill.py"), "api:/tmp/m3b01-drill.py")
    checks = drill("prepare")
    dump = dc(
        "exec",
        "-T",
        "db",
        "pg_dump",
        "-U",
        "qingshi",
        "--no-owner",
        "--schema=public",
        "qingshi",
    )
    backup = private / "backup.sql"
    fd = os.open(backup, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as out:
        out.write(dump)
    checks += drill("post-backup")
    psql("qingshi", "CREATE DATABASE restored TEMPLATE template0")
    # The --schema=public dump recreates the schema itself; empty fresh DB only.
    psql("restored", "DROP SCHEMA public")
    psql("restored", None, input=dump)
    checks += drill("restored", input=dump)
    logs = dc("logs", "--no-color", "api")
    assert all(v not in logs for k, v in values.items() if k != "COMPOSE_PROJECT_NAME")
    assert "M3B01-PRIVATE" not in logs
    checks.append({"check": "api logs free of known secrets/sentinels", "passed": True})
    summary |= {"drill_checks": [c["check"] for c in checks], "passed": True}
finally:
    dc("stop")
    summary["volumes_preserved"] = set(volumes_before) <= set(
        subprocess.check_output(["docker", "volume", "ls", "-q"], text=True).split()
    )
    summary["stopped"] = True
    (private / "summary.json").write_text(json.dumps(summary, indent=1))
    print(json.dumps(summary), flush=True)
