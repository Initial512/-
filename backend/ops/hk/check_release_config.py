"""Validate a resolved Hong Kong release or rollback Compose JSON from stdin."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
from xml.etree import ElementTree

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


def check_service(service, name, mode):
    settings = service.get("environment", {})
    deepseek_role = mode == "release-deepseek" and name in ("api", "worker")
    require(
        settings.get("ENVIRONMENT")
        == ("production" if mode in ("release", "release-deepseek") else "test"),
        f"{name} environment changed",
    )
    expected_role = "maintenance" if name == "account-maintenance" else name
    require(
        settings.get("SERVICE_ROLE") == expected_role, f"{name} service role changed"
    )
    require(
        not settings.get("MOCK_RECOGNITION_FIXTURE_FILE"),
        f"{name} loads a test fixture",
    )
    require(settings.get("AUTH_MODE") == "account", f"{name} auth mode changed")
    if deepseek_role:
        require(settings.get("PROVIDER") == "deepseek", f"{name} is not using DeepSeek")
        require(
            settings.get("ALLOW_REAL_AI") == "true", f"{name} real AI flag not enabled"
        )
        require(
            settings.get("MOCK_AUTO_ALLOWANCE") == "false",
            f"{name} must disable mock auto allowance in DeepSeek mode",
        )
        require(
            settings.get("REAL_AI_POLICY_FILE") == "/run/deepseek-state/policy.json",
            f"{name} real AI policy path changed",
        )
        expected_deepseek_key = "/run/deepseek-key/api.key" if name == "worker" else ""
        require(
            (settings.get("DEEPSEEK_KEY_FILE") or "") == expected_deepseek_key,
            f"{name} DeepSeek key path is not least-privilege",
        )
    else:
        require(settings.get("PROVIDER") == "mock", f"{name} is not using Mock")
        require(settings.get("ALLOW_REAL_AI") == "false", f"{name} can enable real AI")
        require(
            not settings.get("DEEPSEEK_KEY_FILE"), f"{name} has a provider key path"
        )
    require(settings.get("MOCK_MAIL_CAPTURE") == "false", f"{name} exposes test mail")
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
    allowed = {
        "api": {
            "/run/recipes",
            "/run/ai-dispatch",
            "/run/secrets/ai-content.key",
            "/run/secrets/health-content.key",
        }
        | ({"/run/deepseek-state"} if deepseek_role else set()),
        "worker": {"/run/ai-dispatch", "/run/secrets/ai-content.key"}
        | (
            {"/run/deepseek-state", "/run/deepseek-key"}
            if deepseek_role
            else set()
        ),
        "account-maintenance": set(),
    }[name]
    volumes = service.get("volumes", [])
    require(
        {volume.get("target") for volume in volumes} == allowed
        and len(volumes) == len(allowed)
        and all(
            volume.get("type") == "bind" and volume.get("read_only") is True
            for volume in volumes
        ),
        f"{name} private mounts do not match its role",
    )
    require(
        service.get("read_only") is True
        and service.get("cap_drop") == ["ALL"]
        and service.get("security_opt") == ["no-new-privileges:true"]
        and not service.get("privileged"),
        f"{name} container permissions are too broad",
    )


def walk(value):
    if isinstance(value, dict):
        yield value
        for child in value.values():
            yield from walk(child)
    elif isinstance(value, list):
        for child in value:
            yield from walk(child)


def check_caddy(path):
    config = json.loads(Path(path).read_text())
    servers = list(config["apps"]["http"]["servers"].values())
    require(len(servers) == 1, "expected exactly one Caddy HTTP server")
    server = servers[0]
    require(
        server.get("listen") == [":443"] and not server.get("trusted_proxies"),
        "Caddy peer boundary changed",
    )
    require(
        0 < server.get("read_header_timeout", 0) <= 5_000_000_000
        and 0 < server.get("read_timeout", 0) <= 20_000_000_000,
        "Caddy read timeouts absent",
    )
    entries = list(walk(server))
    proxies = [entry for entry in entries if entry.get("handler") == "reverse_proxy"]
    require(
        len(proxies) == 1
        and proxies[0].get("upstreams") == [{"dial": "127.0.0.1:8000"}],
        "Caddy upstream is not restricted to the local API",
    )
    headers = proxies[0].get("headers", {}).get("request", {})
    require(
        headers.get("set")
        == {
            "X-Forwarded-For": ["{http.request.remote.host}"],
            "X-Forwarded-Proto": ["{http.request.scheme}"],
            "X-Forwarded-Host": ["{http.request.host}"],
        }
        and set(headers.get("delete", [])) == {"Forwarded", "X-Real-IP"},
        "Caddy does not replace forwarded headers",
    )
    expected = {
        "/health/live",
        "/health/ready",
        "/v1/auth/*",
        "/v1/me",
        "/v1/me/agreements",
        "/v1/ai/*",
        "/v1/recipes",
        "/v1/recipes/*",
        "/v1/sync/*",
    }
    routings = [
        set(entry["path"]) for entry in entries if isinstance(entry.get("path"), list)
    ]
    require(routings == [expected], "Caddy public route allowlist changed")
    require(
        any(
            e.get("handler") == "request_body" and e.get("max_size") == 7340032
            for e in entries
        ),
        "Caddy request body limit absent",
    )


def check_pg_report(path):
    suites = ElementTree.parse(path).getroot()
    cases = list(suites.iter("testcase"))
    require(
        len(cases) >= 400
        and not any(
            any(
                case.find(outcome) is not None
                for outcome in ("failure", "error", "skipped")
            )
            for case in cases
        ),
        "isolated PostgreSQL suite missing, failed or skipped",
    )
    pg_cases = [case for case in cases if case.get("name", "").startswith("test_pg_")]
    require(
        len(pg_cases) >= 27 and all(case.find("skipped") is None for case in pg_cases),
        "isolated PostgreSQL concurrency tests were skipped",
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("release", "release-deepseek", "rollback"))
    parser.add_argument("--key-file", help="optional local preflight key to inspect")
    parser.add_argument(
        "--deepseek-key-file", help="optional DeepSeek key file to inspect (fingerprint only)"
    )
    parser.add_argument(
        "--policy-file", help="optional real AI policy file to inspect"
    )
    parser.add_argument(
        "--caddy-json", required=True, help="validated Caddyfile adapted to JSON"
    )
    parser.add_argument(
        "--pg-report", help="JUnit XML produced by verify_release_tests.py"
    )
    args = parser.parse_args()
    try:
        model = json.load(sys.stdin)
    except (OSError, ValueError):
        raise SystemExit("FAIL: Compose JSON is required on stdin") from None

    require("db" in model.get("services", {}), "existing PostgreSQL service is absent")
    active_services = SERVICES if args.mode in ("release", "release-deepseek") else SERVICES[:2]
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
        check_service(service, name, args.mode)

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
    api_ports = services["api"].get("ports", [])
    require(len(api_ports) == 1, "API must have exactly one published port")
    port = api_ports[0]
    require(
        isinstance(port, dict)
        and port.get("host_ip") == "127.0.0.1"
        and port.get("target") == 8000
        and str(port.get("published")) == "8000"
        and port.get("protocol", "tcp") == "tcp",
        "API is not restricted to loopback",
    )
    require(
        all(
            not service.get("ports")
            for name, service in services.items()
            if name != "api"
        ),
        "unexpected published service port",
    )
    network = model.get("networks", {}).get("default", {})
    require(
        network.get("ipam", {}).get("config")
        == [{"subnet": "172.30.47.0/24", "gateway": "172.30.47.1"}],
        "trusted proxy address must match the sole bridge gateway",
    )
    require(
        all(
            set(service.get("networks", {})) == {"default"}
            and not service.get("network_mode")
            for service in services.values()
        ),
        "unexpected service network",
    )
    check_caddy(args.caddy_json)
    if args.mode in ("release", "release-deepseek"):
        require(bool(args.pg_report), "isolated PostgreSQL report required")
        check_pg_report(args.pg_report)
    if args.mode == "rollback":
        maintenance = services.get("account-maintenance", {})
        require(
            maintenance.get("profiles") == ["disabled-account-maintenance-before-0012"],
            "pre-0012 rollback must disable account maintenance",
        )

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
    if args.deepseek_key_file:
        dkey = Path(args.deepseek_key_file)
        require(
            dkey.is_file() and not dkey.is_symlink(),
            "DeepSeek key must be a regular file",
        )
        require(
            stat.S_IMODE(dkey.stat().st_mode) & 0o077 == 0,
            "DeepSeek key must not be group/other accessible",
        )
        raw = dkey.read_bytes().strip()
        require(20 <= len(raw) <= 200, "DeepSeek key length out of bounds")
        print("DEEPSEEK_KEY_FP=" + hashlib.sha256(raw).hexdigest()[:8])
    if args.policy_file:
        pol = Path(args.policy_file)
        require(
            pol.is_file() and not pol.is_symlink(), "policy must be a regular file"
        )
        require(
            stat.S_IMODE(pol.stat().st_mode) & 0o077 == 0,
            "policy must not be group/other accessible",
        )
        parsed = json.loads(pol.read_text())
        require(
            parsed.get("schema") == "qingshi-real-ai-policy-v1"
            and parsed.get("currency") == "CNY"
            and parsed.get("model") == "deepseek-flash"
            and parsed.get("accept_unproven_cost_bound") is True,
            "real AI policy schema mismatch",
        )
    label = "DeepSeek" if args.mode == "release-deepseek" else "Mock"
    print(f"PASS: {args.mode} {label} configuration, keys, direct startup and maintenance")


if __name__ == "__main__":
    main()
