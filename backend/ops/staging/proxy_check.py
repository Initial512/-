"""Real Caddy -> Uvicorn -> PG identity probe, INTERNAL HTTP ONLY, no TLS claim."""

import json
from pathlib import Path
import subprocess
import time

root = Path(__file__).resolve().parent
env = root / "private-state/staging.env"
project = next(
    line.split("=", 1)[1]
    for line in env.read_text().splitlines()
    if line.startswith("COMPOSE_PROJECT_NAME=")
)
dc = ["docker", "compose", "--env-file", str(env), "-f", str(root / "compose.yaml")]
image = "public.ecr.aws/docker/library/caddy:2.10.2"
name = project + "-proxy-check"
proxy_started = False


def run(args):
    result = subprocess.run(args, text=True, capture_output=True)
    if result.returncode:
        raise RuntimeError("Proxy check failed; inspect privately on server")
    return result.stdout


passed = False
try:
    # Validate the actual future HTTPS config without publishing/issuing any cert.
    output = run(
        [
            "docker",
            "run",
            "--rm",
            "--network",
            "none",
            "-e",
            "STAGING_DOMAIN=staging.invalid",
            "-e",
            "ACME_EMAIL=test@example.com",
            "-v",
            f"{root / 'Caddyfile'}:/etc/caddy/Caddyfile:ro",
            image,
            "caddy",
            "validate",
            "--config",
            "/etc/caddy/Caddyfile",
        ]
    )
    print(
        json.dumps(
            {"check": "Caddy HTTPS configuration validation only", "passed": True}
        ),
        flush=True,
    )
    run(dc + ["up", "-d", "db", "api"])
    for _ in range(40):
        result = subprocess.run(
            dc
            + [
                "exec",
                "-T",
                "api",
                "python",
                "-c",
                "import urllib.request; urllib.request.urlopen('http://localhost:8000/health/ready',timeout=4)",
            ],
            capture_output=True,
        )
        if result.returncode == 0:
            break
        time.sleep(1)
    else:
        raise RuntimeError("API readiness timeout")
    # Same Caddyfile, explicit HTTP-only container listener for this trust probe.
    run(
        [
            "docker",
            "run",
            "-d",
            "--rm",
            "--name",
            name,
            "--network",
            project + "_proxy",
            "--ip",
            "172.29.218.2",
            "-e",
            "STAGING_DOMAIN=http://:8080",
            "-e",
            "ACME_EMAIL=test@example.com",
            "-v",
            f"{root / 'Caddyfile'}:/etc/caddy/Caddyfile:ro",
            image,
        ]
    )
    proxy_started = True
    time.sleep(1)
    api_cid = run(dc + ["ps", "-q", "api"]).strip()
    api_image = json.loads(run(["docker", "inspect", api_cid]))[0]["Image"]
    probe = """
import json, uuid
from urllib.request import Request, urlopen
for host,port in [('172.29.218.2',8080),('172.29.218.3',8000)]:
    body=json.dumps({'email':uuid.uuid4().hex+'@example.com'}).encode()
    req=Request(f'http://{host}:{port}/v1/auth/password/forgot',data=body,
        headers={'Content-Type':'application/json','X-Forwarded-For':'198.51.100.99',
                 'Forwarded':'for=198.51.100.99','X-Real-IP':'198.51.100.99'})
    with urlopen(req,timeout=8) as r: assert r.status==202
print('probe passed')
"""
    for ip in ("172.29.218.4", "172.29.218.5"):
        run(
            [
                "docker",
                "run",
                "--rm",
                "--network",
                project + "_proxy",
                "--ip",
                ip,
                api_image,
                "python",
                "-c",
                probe,
            ]
        )
    verify = """
import hashlib,hmac
from sqlalchemy import create_engine,select
from sqlalchemy.orm import Session
from app.config import Settings
from app.db import AuthRate
c=Settings()
with Session(create_engine(c.database_url,hide_parameters=True)) as s:
    for peer,expected in [('172.29.218.4',2),('172.29.218.5',2),('172.29.218.2',None),('198.51.100.99',None)]:
        key=hmac.new(c.auth_pepper.get_secret_value().encode(),('forgot:ip:'+peer).encode(),hashlib.sha256).hexdigest()
        row=s.get(AuthRate,key)
        assert (row.count if row else None)==expected, 'IP limiter identity mismatch'
print('separate clients preserved; forged forwarded identities ignored')
"""
    print(run(dc + ["exec", "-T", "api", "python", "-c", verify]), end="", flush=True)
    proxy_cid = run(["docker", "inspect", name])
    assert not json.loads(proxy_cid)[0]["HostConfig"]["PortBindings"]
    passed = True
finally:
    if proxy_started:
        run(["docker", "stop", name])
    run(dc + ["stop"])
    summary = {
        "passed": passed,
        "transport": "internal HTTP Caddy -> Uvicorn -> PostgreSQL",
        "public_ports": [],
        "https_certificate_validated": False,
        "stopped": True,
    }
    (root / "private-state/proxy-summary.json").write_text(
        json.dumps(summary, indent=2)
    )
    print(json.dumps(summary), flush=True)
