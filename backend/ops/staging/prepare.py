"""Create fresh, local-only staging credentials. Never starts public services."""

import ipaddress
import json
import os
from pathlib import Path
import secrets
import subprocess

root = Path(__file__).resolve().parent
state = root / "private-state"
state.mkdir(mode=0o700, exist_ok=True)
target = state / "staging.env"
if target.exists():
    raise SystemExit("Existing staging state preserved; use its original env file")

# Fail before allocating a fixed proxy subnet that overlaps an existing project.
ids = subprocess.check_output(["docker", "network", "ls", "-q"], text=True).split()
networks = (
    json.loads(subprocess.check_output(["docker", "network", "inspect", *ids]))
    if ids
    else []
)
chosen = ipaddress.ip_network("172.29.218.0/28")
for network in networks:
    for config in network.get("IPAM", {}).get("Config") or []:
        subnet = config.get("Subnet")
        if subnet:
            other = ipaddress.ip_network(subnet)
            if other.version == chosen.version and chosen.overlaps(other):
                raise SystemExit(
                    "Proxy subnet overlaps an existing network; review configuration"
                )

project = "qingshi-m2b2-" + secrets.token_hex(5)
values = {
    "COMPOSE_PROJECT_NAME": project,
    "POSTGRES_PASSWORD": secrets.token_hex(32),
    "MOCK_ACCESS_TOKEN": secrets.token_hex(32),
    "AUTH_PEPPER": secrets.token_hex(32),
}
fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
with os.fdopen(fd, "w") as stream:
    stream.write("".join(f"{key}={value}\n" for key, value in values.items()))
print(json.dumps({"project": project, "env_file": str(target), "public_ports": []}))
