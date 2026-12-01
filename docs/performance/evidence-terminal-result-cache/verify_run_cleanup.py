"""Exercise normal and failed PostgreSQL cleanup in run.sh."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


here = Path(__file__).resolve().parent
run_sh = here / "run.sh"
out = Path(sys.argv[1]).resolve()
if out.exists():
    raise SystemExit(f"Output must be new: {out}")
out.mkdir(parents=True)
repo = subprocess.check_output(
    ["git", "-C", str(here), "rev-parse", "--show-toplevel"], text=True
).strip()
real_pgbin = Path(os.environ["PGBIN"]).resolve()
real_pg_ctl = real_pgbin / "pg_ctl"
recovery_pg_ctl = real_pg_ctl
root = Path(tempfile.mkdtemp(prefix="terminal-result-cleanup-", dir="/tmp"))
failure_tmp = root / "failure-labs"
failure_tmp.mkdir()
failure_labs = []
recovery_returncodes = []
recovery_failed = False


def require(condition, detail):
    if not condition:
        raise SystemExit(f"Verification failed: {detail}")


def invoke(name, pgbin, tmpdir, extra_env=None):
    env = os.environ.copy()
    env.update(
        {
            "PYTHON": sys.executable,
            "PGBIN": str(pgbin),
            "TMPDIR": str(tmpdir),
            "REPEATS": "1",
        }
    )
    if extra_env:
        env.update(extra_env)
    with (out / f"{name}.stdout.log").open("w") as stdout, (
        out / f"{name}.stderr.log"
    ).open("w") as stderr:
        return subprocess.run(
            ["bash", str(run_sh), str(out / f"{name}-results")],
            cwd=repo,
            env=env,
            stdout=stdout,
            stderr=stderr,
            check=False,
        )


try:
    normal_tmp = root / "normal-labs"
    normal_tmp.mkdir()
    normal = invoke("normal", real_pgbin, normal_tmp)
    require(normal.returncode == 0, f"normal run returned {normal.returncode}")
    require(
        not list(normal_tmp.glob("terminal-result-cache.*")),
        "normal PostgreSQL lab was not removed",
    )
    require(
        (out / "normal-results/postgresql-stop.log").is_file(),
        "normal PostgreSQL stop log is missing",
    )

    fake_pgbin = root / "fake-pgbin"
    fake_pgbin.mkdir()
    for executable in ("initdb", "postgres"):
        (fake_pgbin / executable).symlink_to(real_pgbin / executable)
    fake_pg_ctl = fake_pgbin / "pg_ctl"
    fake_pg_ctl.write_text(
        """#!/usr/bin/env bash
if [[ " $* " == *" stop "* ]]; then
    if [[ -n ${FAILURE_PID_CAPTURE:-} ]]; then
        cp "$2/postmaster.pid" "$FAILURE_PID_CAPTURE"
    fi
    echo "injected pg_ctl stop failure" >&2
    exit 42
fi
exec "${REAL_PG_CTL:?}" "$@"
"""
    )
    fake_pg_ctl.chmod(0o755)
    if os.environ.get("INJECT_RECOVERY_STOP_FAILURE") == "1":
        recovery_pg_ctl = fake_pg_ctl
    if os.environ.get("INJECT_RECOVERY_STOP_OSERROR") == "1":
        recovery_pg_ctl = root / "missing-recovery-pg_ctl"

    failure = invoke(
        "failure",
        fake_pgbin,
        failure_tmp,
        {
            "REAL_PG_CTL": str(real_pg_ctl),
            "FAILURE_PID_CAPTURE": str(out / "failure-postmaster.pid"),
        },
    )
    failure_stderr = (out / "failure.stderr.log").read_text()
    failure_labs = list(failure_tmp.glob("terminal-result-cache.*"))
    require(failure.returncode != 0, f"failure run returned {failure.returncode}")
    require(len(failure_labs) == 1, f"failure labs: {failure_labs}")
    data = failure_labs[0] / "data"
    stop_log = out / "failure-results/postgresql-stop.log"
    preserved = {
        "returncode": failure.returncode,
        "data_directory": str(data),
        "data_directory_exists": data.is_dir(),
        "postmaster_pid_exists": (data / "postmaster.pid").is_file(),
        "server_log_exists": (
            out / "failure-results/postgresql-server.log"
        ).is_file(),
        "stop_log": str(stop_log),
        "stop_log_exists": stop_log.is_file(),
        "path_printed": str(data) in failure_stderr and str(stop_log) in failure_stderr,
        "sqlite_measurement_succeeded": (
            out / "failure-results/base-sqlite.json"
        ).is_file(),
        "postgresql_measurement_succeeded": (
            out / "failure-results/base-postgresql.json"
        ).is_file(),
    }
    require(
        all(
            value
            for key, value in preserved.items()
            if key not in {"returncode", "data_directory", "stop_log"}
        ),
        f"failure preservation mismatch: {preserved}",
    )
    (out / "failure-preserved.json").write_text(
        json.dumps(preserved, indent=2) + "\n"
    )
finally:
    recovery_log = out / "failure-recovery-stop.log"
    with recovery_log.open("w") as log:
        for lab in root.glob("*-labs/terminal-result-cache.*"):
            data = lab / "data"
            if (data / "postmaster.pid").is_file():
                try:
                    result = subprocess.run(
                        [
                            str(recovery_pg_ctl),
                            "-D",
                            str(data),
                            "-m",
                            "fast",
                            "-w",
                            "stop",
                        ],
                        stdout=log,
                        stderr=subprocess.STDOUT,
                        check=False,
                    )
                except OSError as exc:
                    recovery_failed = True
                    message = f"PostgreSQL recovery stop could not start: {exc}"
                    print(message, file=log)
                else:
                    recovery_returncodes.append(result.returncode)
                    if result.returncode == 0:
                        continue
                    recovery_failed = True
                    message = "PostgreSQL recovery stop failed"
                print(message, file=sys.stderr)
                print(f"Preserved data directory: {data}", file=sys.stderr)
                print(f"PostgreSQL recovery stop log: {recovery_log}", file=sys.stderr)
    if not recovery_failed:
        shutil.rmtree(root)

if recovery_failed or recovery_returncodes != [0]:
    raise SystemExit(f"PostgreSQL recovery failed: {recovery_returncodes}")
summary = {
    "normal": {"returncode": normal.returncode, "lab_removed": True},
    "stop_failure": {
        "returncode": failure.returncode,
        "measurements_succeeded": True,
        "data_and_logs_preserved_until_external_recovery": True,
        "printed_preservation_paths": True,
        "external_recovery_returncodes": recovery_returncodes,
    },
}
(out / "summary.json").write_text(json.dumps(summary, indent=2) + "\n")
print(json.dumps(summary, indent=2))
