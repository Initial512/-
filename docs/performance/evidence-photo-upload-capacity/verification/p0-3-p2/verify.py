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
root = (args.scratch / args.phase).resolve()
root.mkdir()
baseline = args.phase == "baseline"
code = "39eff7d5c8fab92c186e4884a10d2662f82d7058"


def run(case, runner, out, *scenarios, pgbin=pgbin):
    directory = root / case
    directory.mkdir(exist_ok=True)
    temp = directory / "tmp"
    temp.mkdir()
    cmd = [str(runner / "run.sh"), str(out), *scenarios]
    env = dict(PGBIN=str(pgbin), PYTHON=str(python), TMPDIR=str(temp), CODE=code)
    print(shlex.join([*(f"{k}={v}" for k, v in env.items()), *cmd]), flush=True)
    with (directory / "stdout.txt").open("w") as stdout, (directory / "stderr.txt").open("w") as stderr:
        done = subprocess.run(cmd, cwd=repo, env={**os.environ, **env}, stdout=stdout, stderr=stderr)
    (directory / "exit.txt").write_text(f"{done.returncode}\n")
    print(f"{case}: exit={done.returncode}", flush=True)
    return done.returncode, temp, (directory / "stderr.txt").read_text()


def isolated_runner(directory):
    runner = directory / "harness"
    shutil.copytree(harness, runner, ignore=shutil.ignore_patterns("results", "verification", "__pycache__"))
    (runner / "results").mkdir()
    return runner


def result(out, scenario):
    raw = json.loads((out / f"{scenario}.json").read_text())
    assert raw["scenario"] == scenario and raw["raw"]["requests"] and raw["raw"]["photos"]
    return raw


patches = {
    "digest": (
        '                digest.update(base64.b64decode(body["data"]))',
        '                data = base64.b64decode(body["data"])\n'
        '                if photo is photos[0] and offset == 0:\n'
        '                    data = bytes([data[0] ^ 1]) + data[1:]\n'
        '                digest.update(data)',
    ),
    "resume": (
        '            reply = json.loads(raw)\n            self.log(photo,',
        '            reply = json.loads(raw)\n'
        '            if awaiting is not None and kind == "probe" and photo["seq"] == 0:\n'
        '                reply["offset"] = 0  # stale first probe; duplicate block can be retried\n'
        '            self.log(photo,',
    ),
    "quota": (
        '        checks.update(database_checks(conninfo, fixture, measured))',
        '        with psycopg.connect(**conninfo, autocommit=True) as db:\n'
        '            db.execute("UPDATE photo_quotas SET pending_bytes = 1 WHERE scope = \'site\'")\n'
        '        checks.update(database_checks(conninfo, fixture, measured))',
    ),
}

full = "full-multi-common-c1"
resume = "resume-multi-common-c1"

with tempfile.TemporaryDirectory(prefix=".photo-p2-injection-", dir=repo) as copies:
    copies = Path(copies)
    clean_copy = isolated_runner(copies)
    case = "stop"
    directory = root / case
    wrappers = directory / "pgbin"
    wrappers.mkdir(parents=True)
    for tool in ("postgres", "initdb", "psql"):
        (wrappers / tool).symlink_to(pgbin / tool)
    real = shlex.quote(str(pgbin / "pg_ctl"))
    observed = shlex.quote(str(directory / "observed-data.txt"))
    wrapper = wrappers / "pg_ctl"
    # Stop the baseline server first to avoid removing files of a live instance.
    safe_stop = f'    {real} "$@" || exit "$?"\n' if baseline else ""
    wrapper.write_text(
        '#!/bin/bash\n'
        'if [[ "$6" == stop ]]; then\n'
        f'    printf "%s\\n" "$2" > {observed}\n'
        f'{safe_stop}'
        '    echo "injected pg_ctl stop failure (73)" >&2\n'
        '    exit 73\n'
        'fi\n'
        f'exec {real} "$@"\n'
    )
    wrapper.chmod(0o755)
    out = directory / "out"
    try:
        status, temp, stderr = run(case, harness, out, full, pgbin=wrappers)
        assert result(out, full)["completed"] == 24
        data = Path((directory / "observed-data.txt").read_text().strip())
        log = data.parent / "pg_ctl-stop.log"
        if baseline:
            assert status == 0 and not data.exists() and not any(temp.glob('photo-cap.*'))
            print("stop: reproduced exit 0 and removal after pg_ctl failure", flush=True)
        else:
            assert status == 1 and data.is_dir() and log.is_file()
            assert f"Data directory: {data}" in stderr and f"Stop log: {log}" in stderr
            assert "injected pg_ctl stop failure (73)" in log.read_text()
            shutil.copyfile(log, directory / "pg_ctl-stop.log")
            cmd = [str(pgbin / "psql"), "-h", str(data.parent), "-U", "bench",
                   "-d", "postgres", "-Atc", "SELECT 1"]
            print(shlex.join(cmd), flush=True)
            live = subprocess.check_output(cmd, text=True).strip()
            assert live == "1"
            print("stop: data and log retained, both paths on stderr, SELECT 1=1", flush=True)
    finally:
        for lab in (directory / "tmp").glob("photo-cap.*"):
            if (lab / "data/postmaster.pid").is_file():
                cmd = [str(pgbin / "pg_ctl"), "-D", str(lab / "data"), "-m", "fast", "-w", "stop"]
                print(shlex.join(cmd), flush=True)
                subprocess.run(cmd, check=True)

    for case, (old, new) in patches.items():
        runner = isolated_runner(copies / case)
        driver = runner / "measure_photo_upload.py"
        source = driver.read_text()
        assert source.count(old) == 1
        driver.write_text(source.replace(old, new))
        scenario = resume if case == "resume" else full
        out = root / case / "out"
        scenarios = (scenario, full) if case == "resume" else (scenario,)
        status, temp, stderr = run(case, runner, out, *scenarios)
        raw = result(out, scenario)
        assert raw["completed"] == raw["photos"] == 24
        checks = raw["checks"]
        if case == "digest":
            assert checks["download_sha256_match"] == 23 and checks["verify_confirmed"] == 24
            print("digest: SHA-256 matches 23/24, API verify confirms 24/24", flush=True)
        elif case == "resume":
            assert raw["resume"]["stop"]["offset_as_expected"] == 4
            photos = [dict(zip(raw["raw"]["photo_fields"], p)) for p in raw["raw"]["photos"]]
            assert photos[0]["expected_offsets"] == [196608] and photos[0]["resume_offset"] == 0
            assert result(out, full)["completed"] == 24
            print("resume: first stop expected [196608], observed 0; stop checks 4/5", flush=True)
        else:
            assert checks["quota_counters_match_rows"] is False
            assert checks["quota_site"][-1] == 1 and checks["quota_site_expected"][-1] == 0
            assert checks["quota_tool"]["exit"] == 1
            print(f"quota: site={checks['quota_site']} expected={checks['quota_site_expected']}; quota tool=1", flush=True)
        assert status == (0 if baseline else 1)
        assert not any(temp.glob('photo-cap.*'))
        if not baseline:
            assert f"scenario acceptance failed: {scenario}" in stderr

    path_runner = clean_copy if baseline else harness
    archive = path_runner / "results"
    archive_alias = root / "archive-link"
    archive_alias.symlink_to(archive, target_is_directory=True)
    if baseline:
        out = archive / "new-parent/child"
        status, _, _ = run("path-direct", path_runner, out, full)
        assert status == 0 and (out / f"{full}.json").is_file()
        print("path-direct: reproduced writing a new descendant into the copied archive", flush=True)
    else:
        before = list(sorted(archive.rglob("*")))
        targets = {
            "path-direct": archive / "p2-probe-direct/child",
            "path-symlink": archive_alias / "p2-probe-symlink/child",
            "path-symlink-root": archive_alias,
            "path-tmp-alias": Path("/tmp") / archive.relative_to("/private/tmp") / "p2-probe-tmp/child",
            "path-dotdot": archive / "../results/p2-probe-dotdot/child",
            "path-relative": archive.relative_to(repo) / "p2-probe-relative/child",
        }
        for case, target in targets.items():
            status, temp, stderr = run(case, path_runner, target, full)
            assert status == 2 and "archived results" in stderr and not any(temp.glob('photo-cap.*'))
        assert sorted(archive.rglob("*")) == before
        print("path: 6 archive targets rejected, directory listing unchanged", flush=True)

        external = root / "external"
        external.mkdir()
        output_alias = root / "output-link"
        output_alias.symlink_to(external, target_is_directory=True)
        for case, out in (("clean", external / "first"),
                          ("clean-alias", Path("/tmp") / output_alias.relative_to("/private/tmp") / "second")):
            status, temp, stderr = run(case, harness, out, full, resume, "burst-multi-common-c4")
            assert status == 0 and not stderr and not any(temp.glob('photo-cap.*'))
            for scenario in (full, resume, "burst-multi-common-c4"):
                assert result(out, scenario)["completed"] == 24
            assert (out / "environment.txt").is_file() and (out / "summary.md").is_file()
            physical = out.resolve()
            assert f"results: {physical}\n" in (root / case / "stdout.txt").read_text()
            print(f"{case}: three scenarios passed, lab removed, output={physical}", flush=True)
        status, temp, stderr = run("path-existing", harness, output_alias / "second", full)
        assert status == 2 and "output directory must be new" in stderr and not any(temp.glob('photo-cap.*'))
