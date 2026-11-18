"""M2-A authorized isolated Compose run. Keeps every existing volume intact."""

import json
from pathlib import Path
import secrets
import socket
import subprocess
import tempfile
import time

root = Path(__file__).resolve().parents[1]
project = "qingshi-m2a-" + secrets.token_hex(5)
evidence = root / "validation-evidence" / project
evidence.mkdir(parents=True)


def run(command, capture=False):
    result = subprocess.run(
        command, cwd=root, text=True, capture_output=capture, check=False
    )
    if result.returncode:
        if capture:
            (evidence / "failed-command.txt").write_text(
                result.stdout + "\n" + result.stderr
            )
        raise RuntimeError("isolated command failed; private evidence retained")
    return result.stdout if capture else ""


with tempfile.TemporaryDirectory(prefix="qingshi-m2a-") as temp:
    env = Path(temp) / "test.env"
    pepper, legacy, password = [secrets.token_hex(32) for _ in range(3)]
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    env.write_text(
        f"POSTGRES_PASSWORD={password}\nMOCK_ACCESS_TOKEN={legacy}\nAUTH_PEPPER={pepper}\nAUTH_MODE=account\nENVIRONMENT=test\nMOCK_MAIL_CAPTURE=true\nM1_API_PORT={port}\n"
    )
    env.chmod(0o600)
    override = Path(temp) / "validation.yaml"
    override.write_text(
        """services:
  validation:
    build:
      context: """
        + str(root)
        + """
      target: validation
      args:
        PIP_INDEX_URL: ${QINGSHI_PIP_INDEX_URL:-https://pypi.org/simple}
    environment:
      QINGSHI_AUTH_TEST_DATABASE: postgresql+psycopg://qingshi:${POSTGRES_PASSWORD}@db/qingshi
      MOCK_ACCESS_TOKEN: ${MOCK_ACCESS_TOKEN}
      AUTH_PEPPER: ${AUTH_PEPPER}
      ENVIRONMENT: test
    profiles: [validation]
"""
    )
    compose = [
        "docker",
        "compose",
        "-p",
        project,
        "--env-file",
        str(env),
        "-f",
        str(root / "compose.yaml"),
        "-f",
        str(override),
    ]

    def dc(*args, capture=False):
        return run(compose + list(args), capture)

    def wait():
        for _ in range(50):
            result = subprocess.run(
                compose
                + [
                    "exec",
                    "-T",
                    "api",
                    "python",
                    "-c",
                    "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health/ready', timeout=4)",
                ],
                cwd=root,
                capture_output=True,
            )
            if result.returncode == 0:
                return
            time.sleep(1)
        raise RuntimeError("readiness timeout")

    def phase(name, suffix=""):
        output = dc(
            "exec",
            "-T",
            "api",
            "env",
            "PYTHONPATH=/app",
            "python",
            "/tmp/validate_auth_inside.py",
            name,
            capture=True,
        )
        (evidence / (name + suffix + ".jsonl")).write_text(output)
        print(output, end="", flush=True)

    passed = False
    try:
        dc("build", "api", "validation")
        dc("up", "-d", "--wait", "db")
        dc("run", "--rm", "--no-deps", "api", "alembic", "upgrade", "0001")
        # Seed a genuine old-schema row before applying the new migration.
        dc(
            "exec",
            "-T",
            "db",
            "psql",
            "-U",
            "qingshi",
            "-d",
            "qingshi",
            "-v",
            "ON_ERROR_STOP=1",
            "-c",
            "INSERT INTO ai_requests(id,owner,operation_id,payload_hash,kind,state,prompt_version,result,acked) VALUES ('legacy-m2a-evidence','m1-local-principal','legacy-operation','legacy-hash','recognition','succeeded','food-portion-v8','{\"content\":\"legacy-fixture\"}',false)",
        )
        dc("up", "-d", "api")
        wait()
        dc("exec", "-T", "api", "alembic", "upgrade", "head")
        preserved = dc(
            "exec",
            "-T",
            "db",
            "psql",
            "-U",
            "qingshi",
            "-d",
            "qingshi",
            "-Atc",
            "SELECT id,owner,operation_id,payload_hash,result,user_id IS NULL FROM ai_requests WHERE id='legacy-m2a-evidence'",
            capture=True,
        )
        assert "legacy-fixture" in preserved and preserved.strip().endswith("|t")
        (evidence / "legacy-preserved.txt").write_text(preserved)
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
            capture=True,
        )
        (evidence / "pytest.txt").write_text(output)
        print(output, flush=True)
        dc(
            "cp",
            str(root / "ops/validate_auth_inside.py"),
            "api:/tmp/validate_auth_inside.py",
        )
        phase("baseline")
        dc("restart", "api", "db")
        wait()
        phase("restart", "-containers")
        dc("stop", "db")
        try:
            phase("outage")
        finally:
            dc("start", "db")
        wait()
        phase("restart", "-recovery")
        for name in ["api", "db"]:
            cid = dc("ps", "-q", name, capture=True).strip()
            data = json.loads(run(["docker", "inspect", cid], capture=True))[0]
            ports = data["NetworkSettings"]["Ports"] or {}
            if name == "db":
                assert all(not x for x in ports.values())
            else:
                assert ports["8000/tcp"] == [
                    {"HostIp": "127.0.0.1", "HostPort": str(port)}
                ]
            (evidence / (name + "-inspection.json")).write_text(
                json.dumps({"image": data["Image"], "ports": ports}, indent=2)
            )
        logs = dc("logs", "--no-color", "api", capture=True)
        assert all(
            x not in logs for x in [pepper, legacy, password, "auth-isolation-test"]
        )
        # Send only captured logs into a container-local scanner. Plaintext secrets never
        # leave the private test artifact or appear in the assertion output.
        scan = subprocess.run(
            compose
            + [
                "exec",
                "-T",
                "api",
                "python",
                "-c",
                "import json,sys; from pathlib import Path; logs=sys.stdin.read(); s=json.loads(Path('/tmp/qingshi-auth-validation.json').read_text())['secrets']; rows=[json.loads(p.read_text()) for p in Path('/tmp/qingshi-test-mail').glob('*.json')]; s += [r[k] for r in rows for k in ('email','token')]; assert all(v not in logs for v in s); print('sensitive-log-scan passed')",
            ],
            cwd=root,
            input=logs,
            text=True,
            capture_output=True,
        )
        assert scan.returncode == 0, "sensitive log scan failed"
        (evidence / "log-scan.txt").write_text(scan.stdout)
        # Container-local test mailbox/token artifact: inspect for accidental log leakage,
        # print only the pass/fail result, never the secrets.
        dc(
            "exec",
            "-T",
            "api",
            "env",
            "PYTHONPATH=/app",
            "python",
            "-c",
            "from app.config import Settings; c=Settings(); assert not c.allow_real_ai and c.provider=='mock'",
        )
        passed = True
    finally:
        dc("stop")
        (evidence / "summary.json").write_text(
            json.dumps(
                {
                    "project": project,
                    "port": port,
                    "passed": passed,
                    "real_ai_calls": 0,
                    "mail_provider": "mock",
                    "stopped": True,
                },
                indent=2,
            )
        )
        print("Evidence:", evidence, flush=True)
