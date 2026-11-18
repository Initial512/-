#!/usr/bin/env bash
# Read-only; run only after the operator authorizes this SSH host.
set -eu
uname -a
cat /etc/os-release
nproc
free -h
df -h
docker version
docker compose version
docker ps --format '{{.Names}}\t{{.Ports}}\t{{.Status}}'
ss -lntup
# Read-only firewall inspection may require sudo. No rule changes.
if command -v ufw >/dev/null; then sudo -n ufw status verbose; fi
if command -v nft >/dev/null; then sudo -n nft list ruleset; fi
