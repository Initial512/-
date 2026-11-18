"""Full regression and recovery drill on a fresh ECS or native PostgreSQL 17.4."""

import argparse
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import time
from uuid import uuid4

from ops.dispatch_epoch import isolate, stage

BACKEND = Path(__file__).resolve().parents[2]
OPS = BACKEND / "ops"
HERE = Path(__file__).resolve().parent


class Drill:
    def __init__(self, local, local_port):
        self.local = local
        self.project = "qingshi-m3b02-" + uuid4().hex[:10]
        self.private = local / self.project if local else OPS / "m3b0" / "private-state"
        self.private.mkdir(mode=0o700)
        self.dispatch = self.private / "dispatch"
        self.probe = self.private / "probe"
        self.dispatch.mkdir(mode=0o755)
        self.probe.mkdir(mode=0o700)
        self.key = self.private / "content.key"
        self.key.write_bytes(secrets.token_bytes(32))
        self.key.chmod(0o400)
        self.children = {}
        self.env = dict(os.environ)
        self.source = "source_" + self.project.rsplit("-", 1)[1] if local else "qingshi"
        self.validation = self.source + "_tests" if local else "validation"
        self.database = self.source
        self.output = {"project": self.project, "checks": [], "real_model_requests": 0}
        generated = {
            k: secrets.token_hex(32)
            for k in ("MOCK_ACCESS_TOKEN", "POSTGRES_PASSWORD", "AUTH_PEPPER")
        }
        if local:
            self.env.update(
                generated,
                DRILL_STATE=str(self.probe),
                DRILL_API=f"http://127.0.0.1:{local_port}",
                DISPATCH_MARKER_FILE=str(self.dispatch / "epoch"),
                CONTENT_KEY_FILE=str(self.key),
                ENVIRONMENT="test",
                GLOBAL_CONCURRENCY="4",
                LEASE_SECONDS="6",
                PYTHONPATH=str(BACKEND),
            )
            self.port = str(local_port)
        else:
            os.chown(self.key, 10001, 10001)
            os.chown(self.probe, 10001, 10001)
            env_file = self.private / "test.env"
            env_file.touch(mode=0o600, exist_ok=False)
            env_file.write_text("".join(f"{k}={v}\n" for k, v in generated.items()))
            self.env["QINGSHI_PIP_INDEX_URL"] = "https://mirrors.aliyun.com/pypi/simple"
            self.compose = [
                "docker",
                "compose",
                "-p",
                self.project,
                "--env-file",
                str(env_file),
                "-f",
                str(OPS / "m3b0" / "compose.yaml"),
                "-f",
                str(HERE / "compose.yaml"),
            ]
            self.old_volumes = set(self.run("docker", "volume", "ls", "-q").split())
        print(self.project, flush=True)

    def db_url(self, database):
        return f"postgresql+psycopg://qingshi@/{database}?host={self.local / 'socket'}"

    def run(self, *command, input=None, fail=None, env_override=None):
        env = dict(self.env, DRILL_DATABASE=self.database)
        if self.local:
            env["DATABASE_URL"] = self.db_url(self.database)
        env.update(env_override or {})
        p = subprocess.run(
            command, cwd=BACKEND, env=env, input=input, capture_output=True
        )
        if (
            fail is not None
            and p.returncode
            and fail in p.stderr.decode(errors="replace")
        ):
            return None
        if p.returncode or fail is not None:
            failure = self.private / f"failure-{uuid4().hex}.log"
            failure.write_bytes(p.stdout + p.stderr)
            raise RuntimeError(
                f"{Path(command[0]).name} check failed, see {failure.name}"
            )
        return p.stdout.decode()

    def dc(self, *args, **kwargs):
        return self.run(*self.compose, *args, **kwargs)

    def pg(self, tool, database, *args, **kwargs):
        if self.local:
            prefix = [
                str(self.local / "install" / "bin" / tool),
                "-h",
                str(self.local / "socket"),
            ]
        else:
            prefix = [*self.compose, "exec", "-T", "db", tool]
        return self.run(*prefix, "-U", "qingshi", "-d", database, *args, **kwargs)

    def sql(self, database, code, **kwargs):
        return self.pg(
            "psql",
            database,
            "-XAtq",
            "-v",
            "ON_ERROR_STOP=1",
            *(("-c", code) if code else ()),
            **kwargs,
        ).strip()

    def api_cmd(self, *args, **kwargs):
        if self.local:
            return self.run(sys.executable, *args, **kwargs)
        args = tuple(
            "/opt/drill_data.py" if a == str(HERE / "drill_data.py") else a
            for a in args
        )
        return self.dc(
            "exec", "-T", "api", "env", "PYTHONPATH=/app", "python", *args, **kwargs
        )

    def data(self, *args):
        return json.loads(self.api_cmd(str(HERE / "drill_data.py"), *args))

    def admin(self, *args, **kwargs):
        return self.api_cmd("-m", "ops.ai_maintenance", *args, **kwargs)

    def wait(self, condition, description, timeout=30):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if condition():
                return
            time.sleep(0.3)
        raise RuntimeError(description)

    def log_events(self):
        path = self.probe / "worker-events"
        return path.read_text().splitlines() if path.exists() else []

    def check(self, condition, label):
        if not condition:
            raise AssertionError(label)
        self.output["checks"].append(label)
        print(label, flush=True)

    def start(self, service):
        if not self.local:
            self.dc("up", "-d", "--wait", "--no-deps", service)
            return
        command = {
            "api": [
                "-m",
                "uvicorn",
                "app.main:create_app",
                "--factory",
                "--host",
                "127.0.0.1",
                "--port",
                self.port,
                "--no-access-log",
            ],
            "worker": [str(HERE / "worker_probe.py")],
        }[service]
        with (self.private / (service + ".log")).open("ab") as log:
            self.children[service] = subprocess.Popen(
                [sys.executable, *command],
                cwd=BACKEND,
                env=dict(self.env, DATABASE_URL=self.db_url(self.database)),
                stdout=log,
                stderr=log,
            )
        if service == "api":
            self.wait(
                lambda: subprocess.run(
                    [
                        "curl",
                        "--noproxy",
                        "*",
                        "-fsS",
                        self.env["DRILL_API"] + "/health/ready",
                    ],
                    capture_output=True,
                ).returncode
                == 0,
                "local API readiness",
            )

    def stop(self, *services):
        if not self.local:
            self.dc("stop", *services)
            return
        for service in services:
            process = self.children.pop(service, None)
            if process and process.poll() is None:
                process.terminate()
                process.wait(timeout=15)

    def worker_restart(self, previous_boots, crashed=False):
        if self.local:
            if crashed:
                self.check(
                    self.children["worker"].wait(timeout=20) == 91,
                    "local process exited 91",
                )
            else:
                self.stop("worker")
            self.start("worker")
        elif not crashed:
            self.dc("restart", "worker")
        self.wait(
            lambda: self.log_events().count("boot") > previous_boots, "worker restart"
        )
        if crashed and not self.local:
            self.check(True, "Docker automatically relaunched the crashed Worker")

    def restart_db(self):
        if self.local:
            self.run(
                str(self.local / "install" / "bin" / "pg_ctl"),
                "-D",
                str(self.local / "data"),
                "-l",
                str(self.local / "server.log"),
                "-w",
                "restart",
            )
        else:
            self.dc("restart", "db")
            self.dc("up", "-d", "--wait", "--no-deps", "db")
        assert self.sql(self.database, "SELECT 1") == "1"

    def test_suite(self):
        self.sql(self.source, f"CREATE DATABASE {self.validation} TEMPLATE template0")
        if self.local:
            out = self.run(
                sys.executable,
                "-m",
                "pytest",
                "-q",
                "-p",
                "no:cacheprovider",
                env_override={
                    "QINGSHI_AUTH_TEST_DATABASE": self.db_url(self.validation),
                    "CONTENT_KEY_FILE": "",
                    "GLOBAL_CONCURRENCY": "2",
                },
            )
        else:
            out = self.dc(
                "run",
                "--rm",
                "--no-deps",
                "validation",
                "python",
                "-m",
                "pytest",
                "-q",
                "-p",
                "no:cacheprovider",
            )
        (self.private / "pytest.log").write_text(out)
        result = re.search(r"(\d+) passed, (\d+) warnings in ([\d.]+)s", out)
        assert result and " skipped" not in out
        self.output["postgresql_pytest"] = result[0]
        print(result[0], flush=True)

    def init(self):
        if self.local:
            self.sql("postgres", f"CREATE DATABASE {self.source} TEMPLATE template0")
        else:
            self.dc("config", "--quiet")
            self.dc("build", "api", "worker", "validation")
            self.dc("up", "-d", "--wait", "db")
        self.output["postgresql"] = self.sql(self.source, "SHOW server_version")
        self.test_suite()
        legacy = ("alembic", "upgrade", "0005")
        if self.local:
            self.run(sys.executable, "-m", *legacy)
        else:
            self.dc("run", "--rm", "--no-deps", "api", *legacy)
        self.sql(
            self.source,
            "INSERT INTO ai_control(id, dispatch_enabled, reason, price_version) "
            "VALUES ('global', true, 'legacy_test', 'synthetic-v1')",
        )
        if self.local:
            self.run(sys.executable, "-m", "alembic", "upgrade", "head")
        self.start("api")
        self.check(
            self.sql(self.source, "SELECT version_num FROM alembic_version") == "0006",
            "0005 database upgraded to 0006",
        )
        self.admin("seed-synthetic")
        self.admin("resume-reviewed", "--confirm-reviewed", fail="dispatch_isolated")
        self.check(
            self.data("enqueue", "bootstrap-blocked") == [503, "dispatch_isolated"],
            "old enabled switch alone refused after migration",
        )
        stage(self.dispatch)
        self.admin("authorize-empty", fail="explicit review confirmation required")
        self.admin("authorize-empty", "--confirm-reviewed")
        self.start("worker")
        self.wait(lambda: self.log_events().count("boot") >= 1, "initial worker boot")

    def state(self, label):
        return self.data("snapshot", label)["rows"][label]

    def settled(self, label, expected):
        self.wait(lambda: self.state(label) == expected, label + " did not settle")

    def assert_blocked(self, label, pending="queued"):
        before = self.log_events().count("call")
        # More than four actual Worker polling iterations.
        time.sleep(2.5)
        self.check(
            self.log_events().count("call") == before
            and self.state(label) == [pending, "held", int(pending == "dispatching")],
            label + " stayed " + pending + " with zero Fake Provider calls",
        )

    def exercise(self):
        self.init()
        assert self.data("enqueue", "initial")[0] == 202
        self.settled("initial", ["succeeded", "settled", 1])
        self.admin("stop-dispatch")
        self.stop("api")
        self.start("api")
        self.worker_restart(self.log_events().count("boot"))
        self.restart_db()
        assert self.data("enqueue", "initial") == [202, "succeeded"]
        assert self.data("enqueue", "stopped") == [503, "dispatch_disabled"]
        self.check(
            self.log_events().count("call") == 1,
            "normal restarts preserved result and stop",
        )

        self.admin("resume-reviewed", "--confirm-reviewed")
        # Queue a legitimate request before the ordinary Worker and PostgreSQL restart.
        self.stop("worker")
        assert self.data("enqueue", "restart-queued") == [202, "queued"]
        self.admin("stop-dispatch")
        self.start("worker")
        self.assert_blocked("restart-queued")
        self.stop("worker")
        self.admin("resume-reviewed", "--confirm-reviewed")
        self.stop("api")
        self.restart_db()
        self.start("api")
        self.start("worker")
        self.settled("restart-queued", ["succeeded", "settled", 1])
        self.check(
            self.log_events().count("call") == 2,
            "reviewed authorization survived API, Worker and PostgreSQL restarts",
        )

        for label, stage_name, expected, calls in (
            ("before-send", "claimed", ["succeeded", "settled", 1], 3),
            (
                "historical-unknown",
                "provider_returned",
                ["delivery_uncertain", "unknown", 1],
                4,
            ),
        ):
            (self.probe / "crash").write_text(stage_name)
            boots = self.log_events().count("boot")
            assert self.data("enqueue", label)[0] == 202
            self.wait(
                lambda: "crash:" + stage_name in self.log_events(), "crash injection"
            )
            self.worker_restart(boots, crashed=True)
            self.settled(label, expected)
            self.check(
                self.log_events().count("call") == calls,
                label + " did not duplicate sending",
            )

        self.stop("worker")
        assert self.data("enqueue", "snapshot-dispatching") == [202, "queued"]
        self.data("mark", "snapshot-dispatching")
        assert self.data("enqueue", "snapshot-queued") == [202, "queued"]
        protected_rows = (
            "initial",
            "restart-queued",
            "before-send",
            "historical-unknown",
        )
        protected_before = self.data("snapshot", *protected_rows)["digest"]
        dump = self.pg("pg_dump", self.source, "--no-owner", "--no-privileges")
        assert "_sealed" in dump and "Synthetic restore drill" not in dump
        (self.private / "snapshot.sql").write_text(dump)
        self.start("worker")
        self.settled("snapshot-queued", ["succeeded", "settled", 1])
        self.check(
            self.log_events().count("call") == 5,
            "source dispatched previously queued work after dump",
        )

        # Existing marker remains on purpose to prove the clone's database identity check.
        self.stop("worker", "api")
        restored = self.source + "_restored"
        self.sql(self.source, f"CREATE DATABASE {restored} TEMPLATE template0")
        self.sql(restored, None, input=dump.encode())
        source_identity = self.sql(
            self.source, "SELECT oid FROM pg_database WHERE datname=current_database()"
        )
        target_identity = self.sql(
            restored, "SELECT oid FROM pg_database WHERE datname=current_database()"
        )
        assert source_identity != target_identity
        self.database = restored
        self.start("api")
        self.start(
            "worker"
        )  # Intentionally wrong order. Old flag + old epoch still present.
        assert self.data("snapshot", "snapshot-queued")["enabled"]
        self.assert_blocked("snapshot-queued")
        self.admin("resume-reviewed", "--confirm-reviewed", fail="dispatch_isolated")
        self.check(
            True,
            "restored database rejected original enabled flag and matching old marker",
        )

        # The supported restore flow retires the epoch before writing the target DB.
        isolate(self.dispatch)
        self.stop("worker", "api")
        recovered = self.source + "_recovered"
        self.sql(self.source, f"CREATE DATABASE {recovered} TEMPLATE template0")
        self.sql(recovered, None, input=dump.encode())
        self.database = recovered
        self.start("api")
        self.start("worker")
        self.assert_blocked("snapshot-queued")
        stage(self.dispatch)
        self.assert_blocked("snapshot-queued")
        assert self.state("snapshot-dispatching") == ["dispatching", "held", 1]
        self.admin("quarantine-restored")
        self.data("flip")  # A restored or manually opened DB boolean is insufficient.
        assert self.data("enqueue", "still-isolated") == [503, "dispatch_isolated"]
        self.check(
            self.log_events().count("call") == 5,
            "zero restored sends before explicit review",
        )
        assert self.admin("quarantine-restored").splitlines()[0].endswith(" 0")
        self.admin("resume-reviewed", fail="explicit review confirmation required")
        self.admin("resume-reviewed", "--confirm-reviewed")
        for label, attempts in (("snapshot-queued", 0), ("snapshot-dispatching", 1)):
            assert self.state(label) == ["delivery_uncertain", "unknown", attempts]
            assert self.data("enqueue", label) == [202, "delivery_uncertain"]
        assert self.data("snapshot", *protected_rows)["digest"] == protected_before
        self.check(
            self.log_events().count("call") == 5,
            "quarantine preserved history, unknown holds, ledger and idempotency",
        )
        assert self.data("enqueue", "new-reviewed")[0] == 202
        self.settled("new-reviewed", ["succeeded", "settled", 1])
        self.check(
            self.log_events().count("call") == 6,
            "reviewed release allowed only new work",
        )

        self.admin("stop-dispatch")
        self.database = self.source
        self.check(
            self.sql(
                self.source, "SELECT count(*) FROM ai_requests WHERE state='succeeded'"
            )
            == "4",
            "original database and post-snapshot settlement preserved",
        )
        self.database = recovered
        self.output["fake_provider_calls"] = self.log_events().count("call")
        self.output["restored_unreviewed_fake_provider_calls"] = 0

    def close(self):
        try:
            try:
                isolate(self.dispatch)
            finally:
                self.stop("worker", "api", *(() if self.local else ("db",)))
            if not self.local:
                # No public API, provider or DB listener was created for this stack.
                for service in ("api", "worker", "db"):
                    container = self.dc("ps", "-a", "-q", service).strip()
                    if container:
                        binds = self.run(
                            "docker",
                            "inspect",
                            "-f",
                            "{{json .HostConfig.PortBindings}}",
                            container,
                        ).strip()
                        assert binds in ("{}", "null")
                db = self.dc("ps", "-a", "-q", "db").strip()
                if db:
                    network = self.run(
                        "docker",
                        "network",
                        "inspect",
                        "-f",
                        "{{.Internal}}",
                        self.project + "_private",
                    ).strip()
                    self.check(
                        network == "true",
                        "ECS private Docker network with no host ports",
                    )
                assert not self.dc("ps", "-q").strip()
                remaining = set(self.run("docker", "volume", "ls", "-q").split())
                self.check(
                    self.old_volumes <= remaining, "all prior ECS volumes preserved"
                )
                self.check(
                    self.project + "_pgdata" in remaining,
                    "isolated ECS volume retained",
                )
        finally:
            (self.private / "summary.json").write_text(
                json.dumps(self.output, indent=2) + "\n"
            )
            print(json.dumps(self.output), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--local", type=Path, help="fresh initialized native PG test root"
    )
    parser.add_argument("--local-port", default=18765, type=int)
    args = parser.parse_args()
    drill = Drill(args.local, args.local_port)
    try:
        drill.exercise()
        drill.output["passed"] = True
    finally:
        drill.close()


if __name__ == "__main__":
    main()
