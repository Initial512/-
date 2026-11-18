"""Run on an authorized Docker host. Never deletes volumes or touches other projects."""

import json
from pathlib import Path
import secrets
import shutil
import sys
import socket
import subprocess
import tempfile
import time

if not shutil.which("docker"):
    sys.exit(
        "BLOCKED: Docker is not installed; no containers started and no PostgreSQL checks executed"
    )

root = Path(__file__).resolve().parents[1]
project = "qingshi-m11-" + secrets.token_hex(5)
evidence = root / "validation-evidence" / project
evidence.mkdir(parents=True)


def run(args, capture=False):
    result = subprocess.run(
        args, cwd=root, check=True, text=True, capture_output=capture
    )
    return result.stdout if capture else ""


run(["docker", "version"])
run(["docker", "compose", "version"])
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
# Credentials only live in a mode-0600 temporary env file, never printed.
with tempfile.TemporaryDirectory(prefix="qingshi-m11-") as temp:
    env = Path(temp) / "test.env"
    token = secrets.token_urlsafe(32)
    env.write_text(
        "AUTH_MODE=legacy_mock\nENVIRONMENT=test\nPOSTGRES_PASSWORD="
        + secrets.token_hex(24)
        + "\nMOCK_ACCESS_TOKEN="
        + token
        + "\nM1_API_PORT="
        + str(port)
        + "\n"
    )
    env.chmod(0o600)
    compose = [
        "docker",
        "compose",
        "--project-name",
        project,
        "--env-file",
        str(env),
        "-f",
        str(root / "compose.yaml"),
    ]

    def dc(*args, capture=False):
        return run(compose + list(args), capture)

    def inside(phase):
        output = dc(
            "exec",
            "-T",
            "api",
            "env",
            "PYTHONPATH=/app",
            "python",
            "/tmp/validate_inside.py",
            phase,
            capture=True,
        )
        (evidence / (phase + ".jsonl")).write_text(output)
        print(output, end="")

    def wait_ready():
        for _ in range(40):
            result = subprocess.run(
                compose
                + [
                    "exec",
                    "-T",
                    "api",
                    "python",
                    "-c",
                    "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health/ready',timeout=4)",
                ],
                cwd=root,
                capture_output=True,
            )
            if result.returncode == 0:
                return
            time.sleep(1)
        raise RuntimeError("readiness timeout")

    try:
        dc("up", "-d", "--build", "--wait", "--wait-timeout", "120")
        wait_ready()
        # Verify actual publication, not only YAML.
        api_id = dc("ps", "-q", "api", capture=True).strip()
        db_id = dc("ps", "-q", "db", capture=True).strip()
        for name, cid in [("api", api_id), ("db", db_id)]:
            data = json.loads(run(["docker", "inspect", cid], capture=True))[0]
            ports = data["NetworkSettings"]["Ports"] or {}
            if name == "db":
                assert all(not bindings for bindings in ports.values()), (
                    "database port published"
                )
                assert any(
                    m["Type"] == "volume"
                    and m["Destination"] == "/var/lib/postgresql/data"
                    for m in data["Mounts"]
                )
            else:
                assert ports["8000/tcp"] == [
                    {"HostIp": "127.0.0.1", "HostPort": str(port)}
                ]
            # Inspect allowlist: no Config.Env (contains credentials).
            (evidence / (name + "-inspection.json")).write_text(
                json.dumps(
                    {
                        "image": data["Image"],
                        "ports": ports,
                        "mounts": [
                            {"type": m["Type"], "destination": m["Destination"]}
                            for m in data["Mounts"]
                        ],
                    },
                    indent=2,
                )
            )
        dc("exec", "-T", "api", "alembic", "upgrade", "head")
        dc("exec", "-T", "api", "alembic", "upgrade", "head")
        dc("cp", str(root / "ops/validate_inside.py"), "api:/tmp/validate_inside.py")
        inside("baseline")
        dc("restart", "api", "db")
        wait_ready()
        inside("restart")
        dc("stop", "db")  # only the newly created, random project
        try:
            inside("outage")
        finally:
            dc("start", "db")
        wait_ready()
        inside("restart")
        for assignment in [
            "PROVIDER=deepseek",
            "ALLOW_REAL_AI=true",
            "ENVIRONMENT=production",
        ]:
            probe = subprocess.run(
                compose
                + [
                    "exec",
                    "-T",
                    "api",
                    "env",
                    assignment,
                    "python",
                    "-c",
                    "from app.config import Settings; Settings()",
                ],
                cwd=root,
                capture_output=True,
            )
            assert probe.returncode != 0, "fail-closed configuration accepted"
        logs = dc("logs", "--no-color", "api", capture=True)
        assert token not in logs and "M11 synthetic prompt sentinel" not in logs
        (evidence / "summary.json").write_text(
            json.dumps(
                {
                    "project": project,
                    "port": port,
                    "passed": True,
                    "real_provider_calls": 0,
                    "log_sentinel_scan": "passed",
                },
                indent=2,
            )
        )
    finally:
        # Retain containers and volume for inspection, stop only this fresh project.
        dc("stop")
        print("Stopped isolated project; volume retained:", project)
        print("Evidence:", evidence)
