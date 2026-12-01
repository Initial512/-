"""Run the P0-3 resume and TMPDIR checks from the repository root on macOS."""
import argparse
import json
import os
import shlex
import shutil
import subprocess
import tempfile
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("phase", choices=("baseline", "candidate"))
parser.add_argument("scratch", type=Path)
args = parser.parse_args()
repo = Path.cwd().resolve()
harness = repo / "docs/performance/evidence-photo-upload-capacity"
python = Path(os.environ["PYTHON"]).absolute()
pgbin = Path(os.environ["PGBIN"]).resolve()
code = "39eff7d5c8fab92c186e4884a10d2662f82d7058"
root = args.scratch.resolve() / args.phase
root.mkdir()
baseline = args.phase == "baseline"
scenario = "resume-multi-common-c1"


def run(case, runner, temp, *, tools=pgbin, name=scenario):
    directory = root / case
    directory.mkdir()
    out = directory / "out"
    env = dict(PGBIN=str(tools), PYTHON=str(python), TMPDIR=str(temp), CODE=code)
    cmd = [str(runner / "run.sh"), str(out), name]
    print(shlex.join([*(f"{k}={v}" for k, v in env.items()), *cmd]), flush=True)
    done = subprocess.run(cmd, env={**os.environ, **env}, text=True, capture_output=True)
    print(f"{case}: exit={done.returncode}", flush=True)
    for stream in ("stdout", "stderr"):
        (directory / f"{stream}.txt").write_text(getattr(done, stream))
        if getattr(done, stream):
            print(f"{stream}:\n{getattr(done, stream).rstrip()}", flush=True)
    return done, out


def copy_harness(target):
    shutil.copytree(harness, target, ignore=shutil.ignore_patterns("results", "verification", "__pycache__"))
    (target / "results").mkdir()
    return target


def replace(file, old, new):
    source = file.read_text()
    assert source.count(old) == 1, old
    file.write_text(source.replace(old, new))


def fault_runner(target, mode):
    runner = copy_harness(target)
    shutil.copyfile(Path(__file__).with_name("wire_faults.py"), runner / "wire_faults.py")
    driver = runner / "measure_photo_upload.py"
    replace(driver, "from aggregate import checks_pass",
            "from wire_faults import mark_fault\nfrom aggregate import checks_pass")
    replace(driver, "    sock = socket.create_connection((\"127.0.0.1\", port), timeout=HTTP_TIMEOUT)",
            f"    payload = mark_fault(payload, kind, {mode!r})\n"
            "    sock = socket.create_connection((\"127.0.0.1\", port), timeout=HTTP_TIMEOUT)")
    serve = runner / "serve.py"
    replace(serve, "import uvicorn\n",
            "import uvicorn\nfrom wire_faults import FaultProtocol, inject_responses\n")
    replace(serve, "        app,\n        host=", "        inject_responses(app),\n        http=FaultProtocol,\n        host=")
    return runner


def raw_result(out, name=scenario):
    raw = json.loads((out / f"{name}.json").read_text())
    assert raw["photos"] == raw["completed"] == raw["checks"]["download_sha256_match"] == 24
    assert not raw["failed"] and not raw["checks"]["server_error_lines"]
    raw = raw["raw"]
    photos = [dict(zip(raw["photo_fields"], p)) for p in raw["photos"]]
    requests = [dict(zip(raw["request_fields"], r)) for r in raw["requests"]]
    return photos, requests


def check_resume(out, *, bad_status=None, unchanged_close=False):
    photos, requests = raw_result(out)
    report = json.loads((out / f"{scenario}.json").read_text())
    size = report["fixture"]["byte_size"]
    chunk = 196608
    for kind in ("lost_reply", "lost_final", "close_after_send"):
        attempts = {r["photo"]: r for r in requests if r["kind"] == "x:" + kind}
        group = [p for p in photos if p["interruption"] == kind]
        for index, photo in enumerate(group):
            attempt = attempts[photo["photo"]]
            offset = attempt["offset"]
            if kind == "close_after_send":
                assert attempt["status"] == 0 and photo["expected_offsets"] == [offset, offset + chunk]
                observed = offset if unchanged_close and index == 0 else offset + chunk
                assert photo["resume_offset"] == observed and photo["resume_complete"] is False
            elif index == 0 and bad_status is not None:
                assert attempt["status"] == bad_status
                assert photo["resume_offset"] == offset and photo["resume_complete"] is False
                assert photo["expected_offsets"] == ([offset] if baseline else [])
                assert any(r["photo"] == photo["photo"] and r["kind"] in ("middle", "final")
                           and r["offset"] == offset and r["status"] == 200
                           and r["t_ms"] > attempt["t_ms"] for r in requests)
                print(f"{kind}: original={bad_status}, first probe={offset}, retransmit=200, upload complete", flush=True)
            else:
                expected = size if kind == "lost_final" else offset + chunk
                assert attempt["status"] == 200 and photo["resume_offset"] == expected
                assert photo["expected_offsets"] == [expected]
                assert photo["resume_complete"] is (kind == "lost_final")
        accepted = len(group) - int(not baseline and bad_status is not None and kind != "close_after_send")
        row = report["resume"][kind]
        assert row["photos"] == len(group) and row["offset_as_expected"] == accepted
        print(f"{kind}: accepted={accepted}/{len(group)}, offsets={row['observed_offsets']}", flush=True)


with tempfile.TemporaryDirectory(prefix=".p2-", dir=repo) as copies:
    copies = Path(copies)
    modes = ("429", "eof") if baseline else ("429", "eof", "truncated", "close")
    for mode in modes:
        temp = root / ("t-" + mode)
        temp.mkdir()
        done, out = run(mode, fault_runner(copies / mode, mode), temp)
        expected = 0 if baseline or mode == "close" else 1
        assert done.returncode == expected and not list(temp.glob("photo-cap.*"))
        if expected == 1:
            assert f"scenario acceptance failed: {scenario}. Raw result: {out / (scenario + '.json')}" in done.stderr
        check_resume(out, bad_status={"429": 429, "eof": -1, "truncated": -1}.get(mode),
                     unchanged_close=mode == "close")

    if baseline:
        runner = copy_harness(copies / "paths")
        archive = runner / "results"
        # initdb records its actual datadir outside the copied archive for verification.
        tools = root / "wrapped-pg"
        tools.mkdir()
        for name in ("pg_ctl", "psql", "postgres"):
            (tools / name).symlink_to(pgbin / name)
        wrapper = tools / "initdb"
        marker = root / "initdb-path.txt"
        wrapper.write_text("#!/bin/bash\n"
                           f"printf '%s\\n' \"$2\" > {shlex.quote(str(marker))}\n"
                           f"exec {shlex.quote(str(pgbin / 'initdb'))} \"$@\"\n")
        wrapper.chmod(0o755)
        done, out = run("archive-tmp", runner, archive, tools=tools, name="full-multi-common-c1")
        assert done.returncode == 0
        raw_result(out, "full-multi-common-c1")
        data = Path(marker.read_text().strip())
        assert data.parent.parent == archive and not data.exists()
        print(f"archive-tmp: initdb data was under copied archive at {data}", flush=True)
    else:
        archive = harness / "results"
        before = sorted(archive.rglob("*"))
        archive_link = root / "archive-link-target"
        archive_link.symlink_to(archive, target_is_directory=True)
        archive_alias = Path("/tmp") / archive.relative_to("/private/tmp")
        targets = {
            "archive-root": archive,
            "archive-child": archive / "run-1",
            "archive-link": archive_link,
            "archive-link-child": archive_link / "run-2",
            "archive-tmp-alias": archive_alias,
            "archive-tmp-child": archive_alias / "run-3",
            "archive-relative": (archive / "run-1").relative_to(repo),
        }
        for case, temp in targets.items():
            done, out = run(case, harness, temp)
            assert done.returncode == 2 and "archived results" in done.stderr and not out.exists()
        assert sorted(archive.rglob("*")) == before
        print("archive-tmp: seven targets refused before creating output; archive listing unchanged", flush=True)

        temp = root / "physical"
        temp.mkdir()
        link = root / "tmp-link"
        link.symlink_to(temp, target_is_directory=True)
        alias = Path("/tmp") / link.relative_to("/private/tmp")
        for case, path in (("normal", temp), ("normal-alias", alias)):
            done, out = run(case, harness, path)
            assert done.returncode == 0 and not done.stderr and not list(temp.glob("photo-cap.*"))
            assert (out / "environment.txt").is_file() and (out / "summary.md").is_file()
            check_resume(out)

        tools = root / "wrapped-pg"
        tools.mkdir()
        for name in ("postgres", "initdb", "psql"):
            (tools / name).symlink_to(pgbin / name)
        wrapper = tools / "pg_ctl"
        wrapper.write_text(
            '#!/bin/bash\n'
            'if [[ "$6" == stop ]]; then\n'
            '    echo "injected pg_ctl stop failure (73)" >&2\n'
            '    exit 73\n'
            'fi\n'
            f'exec {shlex.quote(str(pgbin / "pg_ctl"))} "$@"\n'
        )
        wrapper.chmod(0o755)
        try:
            done, out = run("stop", harness, alias, tools=tools, name="full-multi-common-c1")
            assert done.returncode == 1
            raw_result(out, "full-multi-common-c1")
            lab, = temp.glob("photo-cap.*")
            data = lab / "data"
            log = lab / "pg_ctl-stop.log"
            assert data.is_dir() and "injected pg_ctl stop failure (73)" in log.read_text()
            assert f"Data directory: {data}\n" in done.stderr
            assert f"Stop log: {log}\n" in done.stderr
            shutil.copyfile(log, root / "stop" / log.name)
            cmd = [str(pgbin / "psql"), "-h", str(lab), "-U", "bench", "-d", "postgres",
                   "-Atc", "SELECT 1"]
            print(shlex.join(cmd), flush=True)
            assert subprocess.check_output(cmd, text=True).strip() == "1"
            print("stop: retained under physical TMPDIR, both paths on stderr, SELECT 1=1", flush=True)
        finally:
            for lab in temp.glob("photo-cap.*"):
                if (lab / "data/postmaster.pid").exists():
                    cmd = [str(pgbin / "pg_ctl"), "-D", str(lab / "data"), "-m", "fast", "-w", "stop"]
                    print(shlex.join(cmd), flush=True)
                    subprocess.run(cmd, check=True)
