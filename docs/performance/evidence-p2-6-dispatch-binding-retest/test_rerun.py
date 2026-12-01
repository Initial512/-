"""Exercise the rerun shell entry point with isolated PostgreSQL and injected faults."""

import json
import os
import shlex
import shutil
import signal
import subprocess
import sys
from hashlib import sha256
from pathlib import Path
from threading import Barrier
from time import monotonic

import pytest

HERE = Path(__file__).resolve().parent


def instrument(fault, snapshot, *args):
    if "P26_LAB" in os.environ:
        lab = Path(os.environ["P26_LAB"])
        state = {
            "lab": str(lab),
            "child_pid": os.getpid(),
            "postgres": {
                name: int(
                    (lab / name / "data/postmaster.pid").read_text().splitlines()[0]
                )
                for name in ("a", "b")
            },
        }
        Path(snapshot).write_text(json.dumps(state))

    if fault != "none" and Path(args[0]).name == "measure.py":
        import httpx
        import measure

        if fault == "enqueue":
            measure.ai = lambda *_args: httpx.Response(
                503, text="injected enqueue failure"
            )
        elif fault == "barrier":
            original = measure.PollRounds

            class MissingParticipant(original):
                def __init__(self, probe, path, width, rounds):
                    super().__init__(probe, path, width, rounds)
                    if path == "busy_tick":
                        self.release = Barrier(width + 2, timeout=0.25)

            measure.PollRounds = MissingParticipant
        measure.main(*args[1:])
    else:
        os.execv(sys.executable, [sys.executable, *args])


def run_with_postgres(tmp_path, fault, limit):
    if "PGBIN" not in os.environ:
        pytest.skip("requires isolated PostgreSQL binaries via PGBIN")
    pgbin = Path(os.environ["PGBIN"]).resolve(strict=True)
    python = tmp_path / "python"
    snapshot = tmp_path / "processes.json"
    output = tmp_path / "output"
    launcher = shlex.join(
        [sys.executable, str(Path(__file__).resolve()), fault, str(snapshot)]
    )
    python.write_text(f'#!/usr/bin/env bash\nexec {launcher} "$@"\n')
    python.chmod(0o700)
    command = ["bash", str(HERE / "run.sh"), str(output)]
    env = {**os.environ, "PGBIN": str(pgbin), "PYTHON": str(python)}
    print(shlex.join(["env", f"PGBIN={pgbin}", f"PYTHON={python}", *command]))

    started = monotonic()
    timed_out = False
    with subprocess.Popen(
        command, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True
    ) as child:
        try:
            stdout, _ = child.communicate(timeout=limit)
        except subprocess.TimeoutExpired:
            timed_out = True
            # Let the shell run its EXIT trap even if a regression hangs the Python child.
            if snapshot.is_file():
                pid = json.loads(snapshot.read_text())["child_pid"]
                try:
                    os.kill(pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
            else:
                child.terminate()
            stdout, _ = child.communicate(timeout=15)
    elapsed = monotonic() - started
    print(f"{fault}: exit={child.returncode}, elapsed={elapsed:.3f}s, limit={limit}s")
    assert snapshot.is_file(), stdout
    state = json.loads(snapshot.read_text())
    lab = Path(state["lab"])
    for name, pid in state["postgres"].items():
        with pytest.raises(ProcessLookupError):
            os.kill(pid, 0)
        status = subprocess.run(
            [str(pgbin / "pg_isready"), "-h", str(lab / name), "-p", "5432", "-t", "1"],
            capture_output=True,
        )
        assert status.returncode == 2, status.stdout
        print(f"PostgreSQL {name}: PID {pid} exited, pg_isready={status.returncode}")
    assert not lab.exists(), lab
    print(f"Lab directory removed: {lab}")
    assert not timed_out and elapsed < limit, (
        f"{fault}: run.sh hung at the {limit}s deadline; killed Python child"
    )
    return child.returncode, output


@pytest.mark.parametrize(
    ("fault", "diagnostic"),
    [
        ("enqueue", "AssertionError: injected enqueue failure"),
        ("barrier", "threading.BrokenBarrierError"),
    ],
)
def test_failed_measurement_exits_and_cleans_postgres(tmp_path, fault, diagnostic):
    status, output = run_with_postgres(tmp_path, fault, limit=20)
    assert status != 0
    log = (output / "run.log").read_text()
    assert diagnostic in log and f"Exit status: {status}" in log


def inventory(directory):
    return {
        path.relative_to(directory).as_posix(): (
            sha256(path.read_bytes()).hexdigest() if path.is_file() else None
        )
        for path in directory.rglob("*")
    }


@pytest.mark.parametrize("archive_name", ["evidence-p2-6-dispatch-binding", HERE.name])
@pytest.mark.parametrize(
    "kind",
    [
        "alias",
        "absent_child",
        "alias_absent_child",
        "file_alias",
        "case_alias",
        "case_alias_absent_child",
    ],
)
def test_archive_paths_are_rejected_before_writing(tmp_path, archive_name, kind):
    # Use a fixture checkout so even an unfixed runner cannot change real archives.
    performance = tmp_path / "repo/docs/performance"
    for name in ("evidence-p2-6-dispatch-binding", HERE.name):
        directory = performance / name
        directory.mkdir(parents=True)
        (directory / "serial.json").write_text("archived evidence")
    runner = performance / HERE.name / "run.sh"
    shutil.copyfile(HERE / "run.sh", runner)
    archive = performance / archive_name
    before = inventory(performance)
    alias = tmp_path / "archive-alias"
    alias.symlink_to(archive, target_is_directory=True)
    output = alias
    if kind == "absent_child":
        output = archive / "absent/child"
    elif kind == "alias_absent_child":
        output = alias / "absent/child"
    elif kind == "file_alias":
        output = tmp_path / "independent"
        output.mkdir()
        (output / "run.log").symlink_to(archive / "absent.log")
    elif kind.startswith("case_alias"):
        output = archive.with_name(archive.name.upper())
        if not output.is_dir():
            pytest.skip("requires a case-insensitive filesystem")
        assert output.samefile(archive)
        if kind == "case_alias_absent_child":
            output /= "absent/child"
    command = ["bash", str(runner), str(output)]
    started = monotonic()
    result = subprocess.run(
        command,
        env={**os.environ, "PYTHON": sys.executable, "PGBIN": str(tmp_path)},
        capture_output=True,
        text=True,
        timeout=5,
    )
    print(
        f"{archive_name} {kind}: exit={result.returncode}, elapsed={monotonic() - started:.3f}s"
    )
    assert inventory(performance) == before
    assert result.returncode == 2
    expected = (
        "Choose a fresh output directory"
        if kind == "file_alias"
        else "Use a separate output directory"
    )
    assert expected in result.stderr


def test_independent_output_completes_rerun(tmp_path):
    status, output = run_with_postgres(tmp_path, "none", limit=150)
    assert status == 0, (output / "run.log").read_text()
    for mode, width in (("serial", 1), ("default", 2)):
        results = json.loads((output / f"{mode}.json").read_text())
        assert results["worker_concurrency"] == width
        assert results["summary"]["busy_tick"]["n"] == 200
        assert (
            sum(
                row["pg_stat_statements_identity_sql"]
                for row in results["server"].values()
            )
            == 1500
        )
    assert "Exit status: 0" in (output / "run.log").read_text()


if __name__ == "__main__":
    instrument(*sys.argv[1:])
