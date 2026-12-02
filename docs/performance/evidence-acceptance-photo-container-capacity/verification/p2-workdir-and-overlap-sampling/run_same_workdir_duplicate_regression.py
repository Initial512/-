#!/usr/bin/env python3
"""Live isolated Docker regression for:
  1. Same --run-id AND same --workdir (different --out-dir) file & resource isolation.
  2. Live CLOCK_MONOTONIC_ns memory.current sampling strictly inside 4-way overlap windows.
"""

import argparse
import hashlib
import json
import subprocess
import sys
import time
from pathlib import Path

SHARED_RUN_ID = "dup-wd-reg-01"


def sh(cmd, check=True, timeout=300):
    return subprocess.run(cmd, check=check, capture_output=True, text=True, timeout=timeout)


def exists(kind, ident):
    return sh(["docker", kind, "inspect", ident], check=False).returncode == 0


def sha256_file(path: Path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def hash_runtime_files(runtime_dir: Path):
    return {
        "secrets/content.key": sha256_file(runtime_dir / "secrets" / "content.key"),
        "secrets/health-content.key": sha256_file(runtime_dir / "secrets" / "health-content.key"),
        "dispatch/epoch": sha256_file(runtime_dir / "dispatch" / "epoch"),
    }


def save_cli_log(path: Path, cmd, rc, out, err):
    path.write_text(
        f"$ {' '.join(cmd)}\n"
        f"exit_code={rc}\n"
        f"--- stdout ---\n{out}"
        f"--- stderr ---\n{err}"
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--workdir", type=Path, required=True)
    parser.add_argument("--script", type=Path, required=True)
    parser.add_argument("--image", required=True)
    parser.add_argument("--source-sha", required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    args = parser.parse_args()

    out_dir = args.out_dir
    run1_dir = out_dir / "run1-primary"
    run2_dir = out_dir / "run2-same-workdir-same-runid"
    run1_dir.mkdir(parents=True, exist_ok=True)
    run2_dir.mkdir(parents=True, exist_ok=True)

    pre_vol_count = len([x for x in sh(["docker", "volume", "ls", "-q"]).stdout.splitlines() if x.strip()])

    # BOTH Run 1 and Run 2 receive the EXACT SAME --run-id AND EXACT SAME --workdir
    cmd1 = [
        sys.executable, str(args.script),
        "--workdir", str(args.workdir),
        "--out-dir", str(run1_dir),
        "--image", args.image,
        "--source-sha", args.source_sha,
        "--run-id", SHARED_RUN_ID,
        "--scenarios", "single-common,burst-c4",
        "--single-count", "2",
        "--rounds", "2",
        "--min-confirmed-rounds", "2",
    ]
    proc1 = subprocess.Popen(cmd1, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)

    try:
        deadline = time.monotonic() + 90
        env1_path = run1_dir / "environment.json"
        pg_name = f"qingshi-photo-cap-{SHARED_RUN_ID}-db"
        while time.monotonic() < deadline and proc1.poll() is None:
            if env1_path.exists() and exists("container", pg_name):
                run1_env = json.loads(env1_path.read_text())
                run1_runtime_dir = Path(run1_env["runtime_dir"])
                run1_pg_cid = sh(["docker", "inspect", "-f", "{{.Id}}", pg_name]).stdout.strip()
                run1_net_id = run1_env["network"]["id"]
                run1_vol = run1_env["pg_volume"]
                run1_inv = run1_env["invocation_id"]
                if run1_runtime_dir.is_dir() and exists("network", run1_net_id) and exists("volume", run1_vol):
                    break
            time.sleep(0.2)
        else:
            raise RuntimeError(f"Run 1 did not initialize in time; poll={proc1.poll()}")

        sha_before = hash_runtime_files(run1_runtime_dir)
        assert sha_before == run1_env["runtime_files_sha256"], (sha_before, run1_env["runtime_files_sha256"])
        print(
            f"Run 1 active: run_id={SHARED_RUN_ID} inv={run1_inv[:8]} "
            f"runtime_dir={run1_runtime_dir} vol={run1_vol}",
            flush=True,
        )

        # Launch Run 2 with IDENTICAL --run-id and IDENTICAL --workdir, different --out-dir
        cmd2 = [
            sys.executable, str(args.script),
            "--workdir", str(args.workdir),
            "--out-dir", str(run2_dir),
            "--image", args.image,
            "--source-sha", args.source_sha,
            "--run-id", SHARED_RUN_ID,
            "--scenarios", "single-common",
            "--single-count", "1",
        ]
        res2 = sh(cmd2, check=False, timeout=120)
        save_cli_log(run2_dir / "cli.log", cmd2, res2.returncode, res2.stdout, res2.stderr)

        v2 = json.loads((run2_dir / "verdict.json").read_text())
        cl2 = json.loads((run2_dir / "cleanup.json").read_text())
        run2_inv = cl2["invocation_id"]
        run2_runtime_dir = Path(cl2["runtime_dir"])
        run2_vols = [v["name"] for v in cl2["tracked"]["volumes"]]

        # Immediately check Run 1's 3 runtime files AND Docker resources after Run 2 exits
        sha_after = hash_runtime_files(run1_runtime_dir)
        files_unchanged = sha_after == sha_before
        run1_docker_intact = {
            "pg_container_exists": exists("container", run1_pg_cid),
            "pg_container_running": (
                sh(["docker", "inspect", "-f", "{{.State.Running}}", run1_pg_cid], check=False).stdout.strip() == "true"
            ),
            "network_exists": exists("network", run1_net_id),
            "pg_volume_exists": exists("volume", run1_vol),
        }
        run2_reclaimed = {
            "tracked_volumes": run2_vols,
            "all_tracked_volumes_absent": all(not exists("volume", vn) for vn in run2_vols),
            "runtime_dir_removed": cl2["runtime_dir_removed"] and not run2_runtime_dir.exists(),
            "cleanup_ok": cl2["ok"],
        }

        assert res2.returncode == 1, (res2.returncode, v2, cl2)
        assert v2["passed"] is False and any(f["code"] == "runtime_exception" for f in v2["failures"]), v2
        assert run2_inv != run1_inv and run2_runtime_dir != run1_runtime_dir
        assert files_unchanged, (sha_before, sha_after)
        assert all(run1_docker_intact.values()), run1_docker_intact
        assert len(run2_vols) == 1 and run2_vols[0] != run1_vol
        assert all(run2_reclaimed[k] for k in ("all_tracked_volumes_absent", "runtime_dir_removed", "cleanup_ok")), run2_reclaimed

        print(
            f"PASS Run 2 failed safely (exit=1): run1_files_sha256_unchanged={files_unchanged} "
            f"run1_docker_intact={run1_docker_intact} run2_vol_reclaimed={run2_vols[0]}",
            flush=True,
        )

        # Wait for Run 1 to finish cleanly and check its live CLOCK_MONOTONIC_ns overlap samples
        out1, err1 = proc1.communicate(timeout=300)
        save_cli_log(run1_dir / "cli.log", cmd1, proc1.returncode, out1, err1)
        v1 = json.loads((run1_dir / "verdict.json").read_text())
        cl1 = json.loads((run1_dir / "cleanup.json").read_text())
        burst1 = json.loads((run1_dir / "burst-nearcap-c4-run1.json").read_text())

        overlap_evidence = []
        for r in burst1["rounds"]:
            omw = r["overlap_memory_window"]
            assert omw["clock"] == "CLOCK_MONOTONIC_ns"
            assert omw["sample_count"] > 0 and omw["peak_memory_current_bytes"] > 0
            assert omw["overlap_start_mono_ns"] <= omw["first_sample_mono_ns"] <= omw["last_sample_mono_ns"] <= omw["overlap_end_mono_ns"]
            overlap_evidence.append({
                "round": r["round"],
                "clock": omw["clock"],
                "overlap_ms": r["validate_jpeg"]["four_way_overlap_ms"],
                "overlap_start_mono_ns": omw["overlap_start_mono_ns"],
                "overlap_end_mono_ns": omw["overlap_end_mono_ns"],
                "first_sample_mono_ns": omw["first_sample_mono_ns"],
                "last_sample_mono_ns": omw["last_sample_mono_ns"],
                "in_overlap_sample_count": omw["sample_count"],
                "in_overlap_peak_mib": omw["peak_memory_current_mib"],
            })

        run1_post_cleanup = {
            "pg_container_absent": not exists("container", run1_pg_cid),
            "network_absent": not exists("network", run1_net_id),
            "pg_volume_absent": not exists("volume", run1_vol),
            "runtime_dir_absent": not run1_runtime_dir.exists(),
            "cleanup_ok": cl1["ok"],
        }
        assert proc1.returncode == 0 and v1["passed"] is True and all(run1_post_cleanup.values()), (
            proc1.returncode, v1, run1_post_cleanup
        )
        print(
            f"PASS Run 1 completed cleanly (exit=0): overlap_evidence={overlap_evidence}",
            flush=True,
        )
    finally:
        if proc1.poll() is None:
            proc1.terminate()
            try:
                proc1.wait(timeout=30)
            except subprocess.TimeoutExpired:
                proc1.kill()

    post_vol_count = len([x for x in sh(["docker", "volume", "ls", "-q"]).stdout.splitlines() if x.strip()])
    post_host_check = {
        "pre_host_volume_count": pre_vol_count,
        "post_host_volume_count": post_vol_count,
        "any_owner_containers": [x for x in sh(["docker", "ps", "-a", "--filter", "label=qingshi.acceptance.owner=photo-container-capacity", "-q"]).stdout.splitlines() if x.strip()],
        "any_owner_networks": [x for x in sh(["docker", "network", "ls", "--filter", "label=qingshi.acceptance.owner=photo-container-capacity", "-q"]).stdout.splitlines() if x.strip()],
        "any_owner_volumes": [x for x in sh(["docker", "volume", "ls", "--filter", "label=qingshi.acceptance.owner=photo-container-capacity", "-q"]).stdout.splitlines() if x.strip()],
    }
    assert post_vol_count == pre_vol_count and not any(post_host_check[k] for k in ("any_owner_containers", "any_owner_networks", "any_owner_volumes")), post_host_check

    summary = {
        "shared_run_id": SHARED_RUN_ID,
        "shared_workdir": str(args.workdir),
        "run1": {
            "invocation_id": run1_inv,
            "runtime_dir": str(run1_runtime_dir),
            "exit_code": proc1.returncode,
            "verdict_passed": v1["passed"],
            "files_sha256_before_run2": sha_before,
            "files_sha256_after_run2": sha_after,
            "files_sha256_identical": files_unchanged,
            "docker_intact_after_run2": run1_docker_intact,
            "live_overlap_memory_evidence": overlap_evidence,
            "post_cleanup": run1_post_cleanup,
            "command": " ".join(cmd1),
        },
        "run2": {
            "invocation_id": run2_inv,
            "runtime_dir": str(run2_runtime_dir),
            "exit_code": res2.returncode,
            "verdict_passed": v2["passed"],
            "failure_codes": [f["code"] for f in v2["failures"]],
            "reclaimed_own_resources": run2_reclaimed,
            "command": " ".join(cmd2),
        },
        "post_host_check": post_host_check,
    }
    (out_dir / "same-workdir-duplicate-summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n")
    print("\n=== SAME-WORKDIR DUPLICATE --run-id & MONOTONIC OVERLAP REGRESSION PASSED ===", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
