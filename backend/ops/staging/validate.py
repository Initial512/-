"""Authorized isolated ECS checks. No public ingress, TLS or Android claims."""

import json
from pathlib import Path
import secrets
import subprocess
import time

root = Path(__file__).resolve().parent
env = root / "private-state/staging.env"
if not env.is_file():
    raise SystemExit("Run prepare.py first")
evidence = root / "private-state" / ("evidence-" + secrets.token_hex(5))
evidence.mkdir(mode=0o700, exist_ok=False)
print("Evidence directory: " + evidence.name, flush=True)
compose = [
    "docker",
    "compose",
    "--env-file",
    str(env),
    "-f",
    str(root / "compose.yaml"),
]


def dc(*args, capture=False):
    result = subprocess.run(compose + list(args), capture_output=capture, text=True)
    if result.returncode:
        # Never surface full error output: it might contain connection parameters.
        raise RuntimeError("Staging command failed; inspect privately on server")
    return result.stdout if capture else ""


def wait():
    for _ in range(60):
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
            capture_output=True,
        )
        if result.returncode == 0:
            return
        time.sleep(1)
    raise RuntimeError("Readiness timeout")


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
    dc("config", "--quiet")
    dc("build", "api", "validation")
    dc("up", "-d", "--wait", "db")
    dc("up", "-d", "api")
    wait()
    dc("exec", "-T", "api", "alembic", "upgrade", "head")
    version = dc(
        "exec",
        "-T",
        "db",
        "psql",
        "-U",
        "qingshi",
        "-Atc",
        "SELECT version_num FROM alembic_version",
        capture=True,
    )
    assert version.strip() == "0003"
    (evidence / "migration.txt").write_text(version)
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
        str(root.parent / "validate_auth_inside.py"),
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
    inspections = {}
    for service in ("api", "db"):
        cid = dc("ps", "-q", service, capture=True).strip()
        data = json.loads(
            subprocess.check_output(["docker", "inspect", cid], text=True)
        )[0]
        ports = data["NetworkSettings"]["Ports"] or {}
        assert all(not mapping for mapping in ports.values())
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
    logs = dc("logs", "--no-color", "api", capture=True)
    env_secrets = [
        line.split("=", 1)[1]
        for line in env.read_text().splitlines()
        if line.startswith(("POSTGRES_PASSWORD=", "AUTH_PEPPER=", "MOCK_ACCESS_TOKEN="))
    ]
    assert all(value not in logs for value in env_secrets)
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
        input=logs,
        text=True,
        capture_output=True,
    )
    assert scan.returncode == 0
    (evidence / "log-scan.txt").write_text(scan.stdout)
    passed = True
finally:
    dc("stop")
    summary = {
        "passed": passed,
        "stopped": True,
        "transport": "container-internal HTTP",
        "https_validated": False,
        "android_api_validated": False,
        "real_ai_calls": 0,
        "mail_provider": "mock",
        "volume_preserved": True,
    }
    (evidence / "summary.json").write_text(json.dumps(summary, indent=2))
    print(json.dumps(summary), flush=True)
