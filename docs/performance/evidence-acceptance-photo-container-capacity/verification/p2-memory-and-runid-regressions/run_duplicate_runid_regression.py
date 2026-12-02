#!/usr/bin/env python3
"""Live isolated Docker regression for duplicate --run-id resource isolation.

Starts Run 1 with `--run-id dup-id-reg-01` (running real 512 MiB containers),
waits until Run 1's container, network, and explicit PostgreSQL volume are up,
then starts Run 2 with the EXACT SAME `--run-id dup-id-reg-01`.

Verifies:
  - Run 2 creates its own invocation-owned PostgreSQL volume, hits startup
    failure on duplicate network name, exits 1, and reclaims ALL resources
    created by Run 2 (verified absent via inspect and invocation_id label).
  - Run 1's container, network, and PostgreSQL volume remain completely intact
    immediately after Run 2 exits.
  - Run 1 then completes its scenarios cleanly with exit 0 and reclaims all of
    Run 1's own resources (zero leftover containers, networks, or volumes).
"""

import argparse
import json
import shutil
import subprocess
import sys
import time
from pathlib import Path

DUP_RUN_ID = "dup-id-reg-01"


def sh(cmd, check=True, timeout=300):
    return subprocess.run(cmd, check=check, capture_output=True, text=True, timeout=timeout)


def exists(kind, ident):
    return sh(["docker", kind, "inspect", ident], check=False).returncode == 0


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
    run2_dir = out_dir / "run2-duplicate-id"
    run1_dir.mkdir(parents=True, exist_ok=True)
    run2_dir.mkdir(parents=True, exist_ok=True)

    # Separate workdirs so Run 2 never overwrites Run 1's per-run keys while both use the same --run-id
    work1 = args.workdir / "workdir-run1"
    work2 = args.workdir / "workdir-run2"
    for w in (work1, work2):
        if w.exists():
            shutil.rmtree(w)
        shutil.copytree(args.workdir / "fixtures", w / "fixtures")
        shutil.copytree(args.workdir / "probe", w / "probe")

    pre_vol_count = len([x for x in sh(["docker", "volume", "ls", "-q"]).stdout.splitlines() if x.strip()])

    cmd1 = [
        sys.executable, str(args.script),
        "--workdir", str(work1),
        "--out-dir", str(run1_dir),
        "--image", args.image,
        "--source-sha", args.source_sha,
        "--run-id", DUP_RUN_ID,
        "--scenarios", "single-common,burst-c4",
        "--single-count", "2",
        "--rounds", "2",
        "--min-confirmed-rounds", "2",
    ]
    proc1 = subprocess.Popen(cmd1, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)

    run1_env = None
    run1_pg_cid = None
    run1_net_id = None
    run1_vol = None
    run1_inv = None
    try:
        # Wait until Run 1 has created its volume, network, and DB container
        deadline = time.monotonic() + 90
        env1_path = run1_dir / "environment.json"
        pg_name = f"qingshi-photo-cap-{DUP_RUN_ID}-db"
        while time.monotonic() < deadline and proc1.poll() is None:
            if env1_path.exists() and exists("container", pg_name):
                run1_env = json.loads(env1_path.read_text())
                run1_pg_cid = sh(["docker", "inspect", "-f", "{{.Id}}", pg_name]).stdout.strip()
                run1_net_id = run1_env["network"]["id"]
                run1_vol = run1_env["pg_volume"]
                run1_inv = run1_env["invocation_id"]
                if exists("network", run1_net_id) and exists("volume", run1_vol):
                    break
            time.sleep(0.2)
        else:
            raise RuntimeError(f"Run 1 did not initialize resources in time; poll={proc1.poll()}")

        print(
            f"Run 1 active: run_id={DUP_RUN_ID} inv={run1_inv[:8]} "
            f"pg={run1_pg_cid[:12]} net={run1_net_id[:12]} vol={run1_vol}",
            flush=True,
        )

        # Launch Run 2 with the EXACT SAME --run-id while Run 1 is running
        cmd2 = [
            sys.executable, str(args.script),
            "--workdir", str(work2),
            "--out-dir", str(run2_dir),
            "--image", args.image,
            "--source-sha", args.source_sha,
            "--run-id", DUP_RUN_ID,
            "--scenarios", "single-common",
            "--single-count", "1",
        ]
        res2 = sh(cmd2, check=False, timeout=120)
        save_cli_log(run2_dir / "cli.log", cmd2, res2.returncode, res2.stdout, res2.stderr)

        v2 = json.loads((run2_dir / "verdict.json").read_text())
        cl2 = json.loads((run2_dir / "cleanup.json").read_text())
        run2_inv = cl2["invocation_id"]
        run2_tracked_vols = [v["name"] for v in cl2["tracked"]["volumes"]]

        # Immediately verify Run 1's resources are STILL intact and Run 2's are GONE
        run1_after_run2 = {
            "pg_container_exists": exists("container", run1_pg_cid),
            "pg_container_running": (
                sh(["docker", "inspect", "-f", "{{.State.Running}}", run1_pg_cid], check=False).stdout.strip() == "true"
            ),
            "network_exists": exists("network", run1_net_id),
            "pg_volume_exists": exists("volume", run1_vol),
        }
        run2_reclaimed = {
            "tracked_volumes": run2_tracked_vols,
            "all_tracked_volumes_absent": all(not exists("volume", vn) for vn in run2_tracked_vols),
            "cleanup_ok": cl2["ok"],
            "remaining_labeled_containers": cl2["verification"]["remaining_labeled_containers"],
            "remaining_labeled_networks": cl2["verification"]["remaining_labeled_networks"],
            "remaining_labeled_volumes": cl2["verification"]["remaining_labeled_volumes"],
        }

        assert res2.returncode == 1, (res2.returncode, v2, cl2)
        assert v2["passed"] is False and any(f["code"] == "runtime_exception" for f in v2["failures"]), v2
        assert run2_inv != run1_inv, (run1_inv, run2_inv)
        assert len(run2_tracked_vols) == 1 and run2_tracked_vols[0] != run1_vol, (run2_tracked_vols, run1_vol)
        assert run2_reclaimed["all_tracked_volumes_absent"] and run2_reclaimed["cleanup_ok"], run2_reclaimed
        assert all(run1_after_run2.values()), run1_after_run2

        print(
            f"PASS Run 2 duplicate --run-id failed safely: exit={res2.returncode} "
            f"run2_inv={run2_inv[:8]} run2_vol_reclaimed={run2_tracked_vols[0]} "
            f"run1_intact={run1_after_run2}",
            flush=True,
        )

        # Wait for Run 1 to finish cleanly
        out1, err1 = proc1.communicate(timeout=300)
        save_cli_log(run1_dir / "cli.log", cmd1, proc1.returncode, out1, err1)
        v1 = json.loads((run1_dir / "verdict.json").read_text())
        cl1 = json.loads((run1_dir / "cleanup.json").read_text())

        run1_post_cleanup = {
            "pg_container_absent": not exists("container", run1_pg_cid),
            "network_absent": not exists("network", run1_net_id),
            "pg_volume_absent": not exists("volume", run1_vol),
            "cleanup_ok": cl1["ok"],
        }
        assert proc1.returncode == 0 and v1["passed"] is True and all(run1_post_cleanup.values()), (
            proc1.returncode, v1, run1_post_cleanup
        )
        print(
            f"PASS Run 1 completed cleanly: exit={proc1.returncode} "
            f"confirmed_4_way={v1['confirmed_4_way_rounds_total']} "
            f"run1_post_cleanup={run1_post_cleanup}",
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
    post_owner_check = {
        "pre_host_volume_count": pre_vol_count,
        "post_host_volume_count": post_vol_count,
        "any_owner_containers": [x for x in sh(["docker", "ps", "-a", "--filter", "label=qingshi.acceptance.owner=photo-container-capacity", "-q"]).stdout.splitlines() if x.strip()],
        "any_owner_networks": [x for x in sh(["docker", "network", "ls", "--filter", "label=qingshi.acceptance.owner=photo-container-capacity", "-q"]).stdout.splitlines() if x.strip()],
        "any_owner_volumes": [x for x in sh(["docker", "volume", "ls", "--filter", "label=qingshi.acceptance.owner=photo-container-capacity", "-q"]).stdout.splitlines() if x.strip()],
    }
    assert post_vol_count == pre_vol_count, post_owner_check
    assert not post_owner_check["any_owner_containers"]
    assert not post_owner_check["any_owner_networks"]
    assert not post_owner_check["any_owner_volumes"]

    summary = {
        "duplicate_run_id": DUP_RUN_ID,
        "run1": {
            "invocation_id": run1_inv,
            "exit_code": proc1.returncode,
            "verdict_passed": v1["passed"],
            "confirmed_4_way_rounds": v1["confirmed_4_way_rounds_total"],
            "pg_container_id": run1_pg_cid,
            "network_id": run1_net_id,
            "pg_volume": run1_vol,
            "intact_immediately_after_run2_exit": run1_after_run2,
            "post_run1_cleanup": run1_post_cleanup,
            "command": " ".join(cmd1),
        },
        "run2": {
            "invocation_id": run2_inv,
            "exit_code": res2.returncode,
            "verdict_passed": v2["passed"],
            "failure_codes": [f["code"] for f in v2["failures"]],
            "reclaimed_own_resources": run2_reclaimed,
            "command": " ".join(cmd2),
        },
        "post_host_check": post_owner_check,
    }
    (out_dir / "duplicate-runid-summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n")
    print("\n=== DUPLICATE --run-id REGRESSION PASSED ===", flush=True)
    print(json.dumps(post_owner_check, indent=2), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
