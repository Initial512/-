#!/usr/bin/env python3
"""Live isolated Docker regressions for output-directory isolation.

Regression 1 (omitted --out-dir, same --run-id, same --workdir):
  - Run 1 runs with --run-id outdir-dup-01, shared --workdir, NO --out-dir -> exit 0.
    Records Run 1's actual out_dir and SHA-256 of its verdict.json & cleanup.json.
  - Holds network name qingshi-photo-cap-outdir-dup-01-net so Run 2 hits network
    collision; runs Run 2 with the EXACT SAME --run-id and --workdir, NO --out-dir -> exit 1.
  - Verifies Run 2 writes its own verdict.json & cleanup.json into its own distinct
    out_dir (still readable after cleanup), reclaims its own PG volume & runtime dir,
    and Run 1's pre-existing verdict.json & cleanup.json SHA-256 are unchanged.

Regression 2 (explicit pre-existing --out-dir):
  - Creates a pre-existing directory containing keep-me.json (records SHA-256).
  - Snapshots Docker containers/networks/volumes and workdir/runs before calling
    run_acceptance.py with --out-dir pointing to that existing directory.
  - Verifies non-zero exit (2), keep-me.json SHA-256 unchanged, no new files in
    out_dir, no runtime_dir created, and zero Docker resources created.
"""

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

DUP_RUN_ID = "outdir-dup-01"
EXISTING_RUN_ID = "outdir-exists-01"


def sh(cmd, check=True, timeout=300):
    return subprocess.run(cmd, check=check, capture_output=True, text=True, timeout=timeout)


def sha256_file(path: Path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def docker_snapshot():
    return {
        "containers": sorted(x for x in sh(["docker", "ps", "-a", "-q", "--no-trunc"]).stdout.splitlines() if x.strip()),
        "networks": sorted(x for x in sh(["docker", "network", "ls", "-q", "--no-trunc"]).stdout.splitlines() if x.strip()),
        "volumes": sorted(x for x in sh(["docker", "volume", "ls", "-q"]).stdout.splitlines() if x.strip()),
    }


def parse_out_dir(stdout_text: str):
    m = re.search(r"out_dir=(\S+)", stdout_text)
    if not m:
        raise RuntimeError(f"could not parse out_dir from stdout:\n{stdout_text}")
    return Path(m.group(1))


def save_cli_log(path: Path, cmd, res):
    path.write_text(
        f"$ {' '.join(cmd)}\n"
        f"exit_code={res.returncode}\n"
        f"--- stdout ---\n{res.stdout}"
        f"--- stderr ---\n{res.stderr}"
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--workdir", type=Path, required=True)
    parser.add_argument("--script", type=Path, required=True)
    parser.add_argument("--image", required=True)
    parser.add_argument("--source-sha", required=True)
    parser.add_argument("--archive-dir", type=Path, required=True)
    args = parser.parse_args()

    archive_dir = args.archive_dir
    archive_dir.mkdir(parents=True, exist_ok=True)
    pre_snap = docker_snapshot()

    # ========================================================================
    # Regression 1: Same --run-id, same --workdir, both omitting --out-dir
    # ========================================================================
    cmd1 = [
        sys.executable, str(args.script),
        "--workdir", str(args.workdir),
        "--image", args.image,
        "--source-sha", args.source_sha,
        "--run-id", DUP_RUN_ID,
        "--scenarios", "single-common",
        "--single-count", "1",
    ]
    res1 = sh(cmd1, check=False, timeout=240)
    run1_out = parse_out_dir(res1.stdout)
    assert res1.returncode == 0, (res1.returncode, res1.stdout, res1.stderr)
    assert run1_out.is_dir() and (run1_out / "verdict.json").is_file() and (run1_out / "cleanup.json").is_file()

    run1_sha_before = {
        "verdict.json": sha256_file(run1_out / "verdict.json"),
        "cleanup.json": sha256_file(run1_out / "cleanup.json"),
        "single-common-c1.json": sha256_file(run1_out / "single-common-c1.json"),
    }
    print(f"PASS Reg1 Run 1: exit={res1.returncode} out_dir={run1_out}", flush=True)

    # Create a holder network with the exact name Run 2 will attempt so Run 2 fails on network collision
    holder_net = f"qingshi-photo-cap-{DUP_RUN_ID}-net"
    holder_net_id = sh([
        "docker", "network", "create", "--driver", "bridge",
        "--label", "qingshi.acceptance.test_holder=outdir-dup-01",
        holder_net,
    ]).stdout.strip()
    try:
        cmd2 = [
            sys.executable, str(args.script),
            "--workdir", str(args.workdir),
            "--image", args.image,
            "--source-sha", args.source_sha,
            "--run-id", DUP_RUN_ID,
            "--scenarios", "single-common",
            "--single-count", "1",
        ]
        res2 = sh(cmd2, check=False, timeout=120)
        run2_out = parse_out_dir(res2.stdout)
    finally:
        sh(["docker", "network", "rm", holder_net_id], check=False)

    assert res2.returncode == 1, (res2.returncode, res2.stdout, res2.stderr)
    assert run2_out != run1_out and run2_out.is_dir(), (run1_out, run2_out)
    assert (run2_out / "verdict.json").is_file() and (run2_out / "cleanup.json").is_file()
    v2 = json.loads((run2_out / "verdict.json").read_text())
    cl2 = json.loads((run2_out / "cleanup.json").read_text())
    assert v2["passed"] is False and any(f["code"] == "runtime_exception" for f in v2["failures"]), v2
    assert cl2["ok"] is True and cl2["runtime_dir_removed"] is True, cl2

    run1_sha_after = {
        "verdict.json": sha256_file(run1_out / "verdict.json"),
        "cleanup.json": sha256_file(run1_out / "cleanup.json"),
        "single-common-c1.json": sha256_file(run1_out / "single-common-c1.json"),
    }
    assert run1_sha_after == run1_sha_before, (run1_sha_before, run1_sha_after)
    print(
        f"PASS Reg1 Run 2: exit={res2.returncode} out_dir={run2_out} "
        f"run1_sha_unchanged=True cleanup2_ok={cl2['ok']}",
        flush=True,
    )

    # Copy both runs' output directories into archive_dir for archival
    reg1_arch = archive_dir / "reg1-omitted-outdir"
    shutil.copytree(run1_out, reg1_arch / "run1")
    shutil.copytree(run2_out, reg1_arch / "run2")
    save_cli_log(reg1_arch / "run1" / "cli.log", cmd1, res1)
    save_cli_log(reg1_arch / "run2" / "cli.log", cmd2, res2)

    # ========================================================================
    # Regression 2: Explicit pre-existing --out-dir refused before writes/Docker
    # ========================================================================
    existing_dir = args.workdir / "preexisting-outdir"
    existing_dir.mkdir(parents=True, exist_ok=True)
    marker = existing_dir / "keep-me.json"
    marker.write_text('{"sentinel": "must-not-be-overwritten"}\n')
    marker_sha_before = sha256_file(marker)
    runs_before = sorted(p.name for p in (args.workdir / "runs").iterdir()) if (args.workdir / "runs").exists() else []
    docker_before_r2 = docker_snapshot()

    cmd3 = [
        sys.executable, str(args.script),
        "--workdir", str(args.workdir),
        "--out-dir", str(existing_dir),
        "--image", args.image,
        "--source-sha", args.source_sha,
        "--run-id", EXISTING_RUN_ID,
        "--scenarios", "single-common",
        "--single-count", "1",
    ]
    res3 = sh(cmd3, check=False, timeout=60)
    docker_after_r2 = docker_snapshot()
    runs_after = sorted(p.name for p in (args.workdir / "runs").iterdir()) if (args.workdir / "runs").exists() else []
    marker_sha_after = sha256_file(marker)
    existing_files_after = sorted(p.name for p in existing_dir.iterdir())

    assert res3.returncode == 2, (res3.returncode, res3.stdout, res3.stderr)
    assert "REFUSED: output directory already exists" in res3.stderr, res3.stderr
    assert marker_sha_after == marker_sha_before, (marker_sha_before, marker_sha_after)
    assert existing_files_after == ["keep-me.json"], existing_files_after
    assert docker_after_r2 == docker_before_r2, (docker_before_r2, docker_after_r2)
    assert runs_after == runs_before, (runs_before, runs_after)
    print(
        f"PASS Reg2 existing --out-dir refused: exit={res3.returncode} "
        f"marker_sha_unchanged=True docker_unchanged=True",
        flush=True,
    )

    reg2_arch = archive_dir / "reg2-existing-outdir"
    reg2_arch.mkdir(parents=True, exist_ok=True)
    shutil.copy2(marker, reg2_arch / "keep-me.json")
    save_cli_log(reg2_arch / "cli.log", cmd3, res3)

    post_snap = docker_snapshot()
    assert post_snap == pre_snap, (pre_snap, post_snap)

    summary = {
        "regression_1_omitted_outdir": {
            "shared_run_id": DUP_RUN_ID,
            "shared_workdir": str(args.workdir),
            "run1": {
                "actual_out_dir": str(run1_out),
                "exit_code": res1.returncode,
                "verdict_passed": json.loads((run1_out / "verdict.json").read_text())["passed"],
                "cleanup_ok": json.loads((run1_out / "cleanup.json").read_text())["ok"],
                "sha256_before_run2": run1_sha_before,
                "sha256_after_run2": run1_sha_after,
                "sha256_identical": run1_sha_after == run1_sha_before,
                "command": " ".join(cmd1),
            },
            "run2": {
                "actual_out_dir": str(run2_out),
                "distinct_from_run1": str(run2_out) != str(run1_out),
                "exit_code": res2.returncode,
                "verdict_passed": v2["passed"],
                "failure_codes": [f["code"] for f in v2["failures"]],
                "cleanup_ok": cl2["ok"],
                "reclaimed_volumes": [v["name"] for v in cl2["tracked"]["volumes"]],
                "command": " ".join(cmd2),
            },
        },
        "regression_2_existing_outdir": {
            "run_id": EXISTING_RUN_ID,
            "existing_out_dir": str(existing_dir),
            "exit_code": res3.returncode,
            "stderr": res3.stderr.strip(),
            "marker_sha256_before": marker_sha_before,
            "marker_sha256_after": marker_sha_after,
            "marker_sha256_identical": marker_sha_after == marker_sha_before,
            "files_in_existing_dir_after": existing_files_after,
            "docker_resources_unchanged": docker_after_r2 == docker_before_r2,
            "runs_dir_unchanged": runs_after == runs_before,
            "command": " ".join(cmd3),
        },
        "host_docker_unchanged_before_vs_after": post_snap == pre_snap,
        "host_volume_count": len(post_snap["volumes"]),
    }
    (archive_dir / "outdir-regressions-summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n")
    print("\n=== ALL OUT-DIR ISOLATION REGRESSIONS PASSED ===", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
