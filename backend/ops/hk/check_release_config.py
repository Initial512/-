"""Validate a resolved Hong Kong release or rollback Compose JSON from stdin."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys

SERVICES = ("api", "worker", "account-maintenance")
COMMANDS = {
    "api": (
        ["uvicorn"],
        [
            "app.main:create_app",
            "--factory",
            "--host",
            "0.0.0.0",
            "--no-access-log",
            "--proxy-headers",
            "--forwarded-allow-ips=172.30.47.1",
        ],
    ),
    "worker": (["python"], ["-m", "app.worker"]),
    "account-maintenance": (["python"], ["-m", "app.account_maintenance"]),
}


def require(condition, message):
    if not condition:
        raise SystemExit(f"FAIL: {message}")


def image_reference(value):
    return re.fullmatch(r"[^@\s]+@sha256:[a-f0-9]{64}", value or "")


def mounted(service, target):
    return any(
        volume.get("type") == "bind"
        and volume.get("target") == target
        and volume.get("read_only")
        for volume in service.get("volumes", [])
    )


def check_mock(service, name):
    settings = service.get("environment", {})
    require(settings.get("ENVIRONMENT") == "test", f"{name} environment changed")
    require(settings.get("AUTH_MODE") == "account", f"{name} auth mode changed")
    require(settings.get("PROVIDER") == "mock", f"{name} is not using Mock")
    require(settings.get("ALLOW_REAL_AI") == "false", f"{name} can enable real AI")
    require(settings.get("MOCK_MAIL_CAPTURE") == "false", f"{name} exposes test mail")
    require(not settings.get("DEEPSEEK_KEY_FILE"), f"{name} has a provider key path")
    expected_health_path = "/run/secrets/health-content.key" if name == "api" else ""
    require(
        settings.get("HEALTH_CONTENT_KEY_FILE") == expected_health_path,
        f"{name} health content key path changed",
    )
    require(
        mounted(service, "/run/secrets/health-content.key") == (name == "api"),
        f"{name} health content key mount mismatch",
    )
    expected_ai_path = (
        "" if name == "account-maintenance" else "/run/secrets/ai-content.key"
    )
    require(
        settings.get("CONTENT_KEY_FILE") == expected_ai_path,
        f"{name} AI content key path is not least-privilege",
    )
    require(
        mounted(service, "/run/secrets/ai-content.key")
        == (name != "account-maintenance"),
        f"{name} AI content key mount mismatch",
    )
    require(
        not any(
            volume.get("target", "").rstrip("/")
            in {"/run/deepseek-key", "/run/deepseek-key/api.key", "/run"}
            for volume in service.get("volumes", [])
        ),
        f"{name} can read provider credentials",
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("release", "rollback"))
    parser.add_argument("--key-file", help="optional local preflight key to inspect")
    args = parser.parse_args()
    try:
        model = json.load(sys.stdin)
    except (OSError, ValueError):
        raise SystemExit("FAIL: Compose JSON is required on stdin") from None

    require("db" in model.get("services", {}), "existing PostgreSQL service is absent")
    active_services = SERVICES if args.mode == "release" else SERVICES[:2]
    for name in active_services:
        service = model.get("services", {}).get(name, {})
        variable = (
            "QINGSHI_ROLLBACK_WORKER_IMAGE_REF"
            if args.mode == "rollback" and name == "worker"
            else "QINGSHI_ROLLBACK_IMAGE_REF"
            if args.mode == "rollback"
            else "QINGSHI_IMAGE_REF"
        )
        image = os.environ.get(variable, "")
        if not image and variable == "QINGSHI_ROLLBACK_WORKER_IMAGE_REF":
            image = os.environ.get("QINGSHI_ROLLBACK_IMAGE_REF", "")
        require(image_reference(image), f"{variable} must use a manifest digest")
        require(service.get("image") == image, f"{name} image mismatch")
        require(not service.get("build"), f"{name} can build at deployment time")
        require(service.get("pull_policy") == "never", f"{name} can pull at startup")
        entrypoint, command = COMMANDS[name]
        require(service.get("entrypoint") == entrypoint, f"{name} entrypoint mismatch")
        require(service.get("command") == command, f"{name} command mismatch")
        require(not service.get("post_start"), f"{name} has a post-start hook")
        check_mock(service, name)

    services = model["services"]
    require(
        services["worker"].get("depends_on", {}).get("api", {}).get("condition")
        == "service_healthy",
        "Worker does not require a healthy API",
    )
    for name in ("worker", "account-maintenance")[: len(active_services) - 1]:
        require(
            services[name].get("depends_on", {}).get("api", {}).get("condition")
            == "service_healthy",
            f"{name} does not require a healthy API",
        )
        require(
            services[name].get("depends_on", {}).get("db", {}).get("condition")
            == "service_healthy",
            f"{name} does not require a healthy database",
        )
    require(
        any(
            "/health/ready" in item
            for item in services["api"].get("healthcheck", {}).get("test", [])
        ),
        "API readiness check is absent",
    )
    require(
        "127.0.0.1" in json.dumps(services["api"].get("ports", [])),
        "API is not restricted to loopback",
    )
    if args.mode == "rollback":
        maintenance = services.get("account-maintenance", {})
        require(
            maintenance.get("profiles") == ["disabled-account-maintenance-before-0012"],
            "pre-0012 rollback must disable account maintenance",
        )

    root = Path(__file__).resolve().parents[2]
    caddy = (root / "ops/hk/Caddyfile").read_text()
    for path in ("/v1/auth/*", "/v1/ai/*", "/v1/sync/*"):
        require(path in caddy, f"Caddy route is absent: {path}")

    if args.key_file:
        key = Path(args.key_file)
        require(
            key.is_file() and not key.is_symlink(), "health key must be a regular file"
        )
        require(
            stat.S_IMODE(key.stat().st_mode) & 0o077 == 0,
            "health key must not be group/other accessible",
        )
        require(len(key.read_bytes()) == 32, "health key must contain 32 bytes")
        # Only the identifier, not key material, may be retained as release evidence.
        print("HEALTH_KEY_ID=" + hashlib.sha256(key.read_bytes()).hexdigest()[:16])
    print(f"PASS: {args.mode} Mock configuration, keys, direct startup and maintenance")


if __name__ == "__main__":
    main()
