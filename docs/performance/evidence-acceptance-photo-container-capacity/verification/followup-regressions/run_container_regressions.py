#!/usr/bin/env python3
"""Live isolated Docker container regression driver for scripts/run_acceptance.py.

Runs on the Linux Docker host to verify:
  1. Normal pass (exit 0), scoped cleanup of containers/network/explicit PG volume,
     and peer-run resource isolation (even with shared `qingshi-photo-cap-` prefix).
  2. Live acceptance failure: insufficient confirmed 4-way overlap rounds (exit 1),
     evidence retention, explicit PG volume cleanup, and peer isolation.
  3. Live mid-run abort failure after 1 scenario completes (exit 1), already-collected
     raw sample + verdict retention, explicit PG volume cleanup, and peer isolation.
  4. Live cleanup failure via real Docker volume-in-use contention (exit 1),
     preserving remaining volume identifier and Docker error log in cleanup.json & stderr.
"""

import argparse
import json
import shutil
import subprocess
import sys
import time
from pathlib import Path

PEER_RUN_ID = "peer-sentinel-20261202"
PEER_NET = "qingshi-photo-cap-peer-sentinel-net"
PEER_VOL = "qingshi-photo-cap-peer-sentinel-pgdata"
PEER_CTR = "qingshi-photo-cap-peer-sentinel-db"
LOCKER_CTR = "qingshi-photo-cap-busy-vol-locker"


def sh(cmd, check=True, timeout=300):
    return subprocess.run(cmd, check=check, capture_output=True, text=True, timeout=timeout)


def exists(kind, ident):
    return sh(["docker", kind, "inspect", ident], check=False).returncode == 0


def peer_status(peer_cid):
    c_ok = exists("container", peer_cid)
    n_ok = exists("network", PEER_NET)
    v_ok = exists("volume", PEER_VOL)
    running = False
    if c_ok:
        running = sh(["docker", "inspect", "-f", "{{.State.Running}}", peer_cid]).stdout.strip() == "true"
    return {
        "container_exists": c_ok,
        "container_running": running,
        "network_exists": n_ok,
        "volume_exists": v_ok,
        "all_intact": c_ok and running and n_ok and v_ok,
    }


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
    parser.add_argument("--out-dir", type=Path, required=True)
    args = parser.parse_args()

    out_dir = args.out_dir
    out_dir.mkdir(parents=True, exist_ok=True)
    results = []

    # Create peer sentinel resources deliberately sharing `qingshi-photo-cap-` prefix
    sh(["docker", "rm", "-f", PEER_CTR, LOCKER_CTR], check=False)
    sh(["docker", "network", "rm", PEER_NET], check=False)
    sh(["docker", "volume", "rm", PEER_VOL], check=False)

    peer_net_id = sh([
        "docker", "network", "create", "--driver", "bridge",
        "--label", f"qingshi.acceptance.run_id={PEER_RUN_ID}",
        PEER_NET,
    ]).stdout.strip()
    sh([
        "docker", "volume", "create",
        "--label", f"qingshi.acceptance.run_id={PEER_RUN_ID}",
        PEER_VOL,
    ])
    peer_cid = sh([
        "docker", "run", "-d",
        "--name", PEER_CTR,
        "--label", f"qingshi.acceptance.run_id={PEER_RUN_ID}",
        "--network", peer_net_id,
        "-v", f"{PEER_VOL}:/mnt/peer",
        "--entrypoint", "python",
        args.image,
        "-c", "import time; time.sleep(600)",
    ]).stdout.strip()

    try:
        # 1. Normal pass + scoped cleanup + peer untouched
        c1_dir = out_dir / "live-normal-pass"
        c1_dir.mkdir(parents=True, exist_ok=True)
        run1_id = "reg-normal-01"
        cmd1 = [
            sys.executable, str(args.script),
            "--workdir", str(args.workdir),
            "--out-dir", str(c1_dir),
            "--image", args.image,
            "--source-sha", args.source_sha,
            "--run-id", run1_id,
            "--scenarios", "single-common,burst-c4,resume",
            "--single-count", "2",
            "--rounds", "2",
            "--min-confirmed-rounds", "2",
        ]
        res1 = sh(cmd1, check=False, timeout=300)
        save_cli_log(c1_dir / "cli.log", cmd1, res1)
        v1 = json.loads((c1_dir / "verdict.json").read_text())
        cl1 = json.loads((c1_dir / "cleanup.json").read_text())
        p1 = peer_status(peer_cid)
        vol1 = f"qingshi-photo-cap-{run1_id}-pgdata"
        vol1_gone = not exists("volume", vol1)
        assert res1.returncode == 0 and v1["passed"] is True and cl1["ok"] is True and vol1_gone and p1["all_intact"], (
            res1.returncode, v1, cl1, vol1_gone, p1
        )
        results.append({
            "case": "live-normal-pass",
            "run_id": run1_id,
            "expected_exit": 0,
            "actual_exit": res1.returncode,
            "verdict_passed": v1["passed"],
            "confirmed_4_way_rounds": v1["confirmed_4_way_rounds_total"],
            "cleanup_ok": cl1["ok"],
            "pg_volume_reclaimed": vol1_gone,
            "pg_volume_name": vol1,
            "peer_sentinel_intact": p1["all_intact"],
            "command": " ".join(cmd1),
        })
        print(f"PASS live-normal-pass: exit={res1.returncode} vol_gone={vol1_gone} peer_intact={p1['all_intact']}", flush=True)

        # 2. Live acceptance failure: insufficient confirmed 4-way overlap rounds (1 < 2)
        c2_dir = out_dir / "live-fail-overlap"
        c2_dir.mkdir(parents=True, exist_ok=True)
        run2_id = "reg-fail-overlap-01"
        cmd2 = [
            sys.executable, str(args.script),
            "--workdir", str(args.workdir),
            "--out-dir", str(c2_dir),
            "--image", args.image,
            "--source-sha", args.source_sha,
            "--run-id", run2_id,
            "--scenarios", "burst-c4",
            "--rounds", "1",
            "--min-confirmed-rounds", "2",
        ]
        res2 = sh(cmd2, check=False, timeout=240)
        save_cli_log(c2_dir / "cli.log", cmd2, res2)
        v2 = json.loads((c2_dir / "verdict.json").read_text())
        cl2 = json.loads((c2_dir / "cleanup.json").read_text())
        p2 = peer_status(peer_cid)
        vol2 = f"qingshi-photo-cap-{run2_id}-pgdata"
        vol2_gone = not exists("volume", vol2)
        codes2 = [f["code"] for f in v2["failures"]]
        assert (
            res2.returncode == 1
            and v2["passed"] is False
            and "insufficient_confirmed_4_way_overlap" in codes2
            and (c2_dir / "burst-nearcap-c4-run1.json").exists()
            and cl2["ok"] is True
            and vol2_gone
            and p2["all_intact"]
        ), (res2.returncode, v2, cl2, vol2_gone, p2)
        results.append({
            "case": "live-fail-overlap",
            "run_id": run2_id,
            "expected_exit": 1,
            "actual_exit": res2.returncode,
            "verdict_passed": v2["passed"],
            "failure_codes": codes2,
            "retained_raw": (c2_dir / "burst-nearcap-c4-run1.json").exists(),
            "cleanup_ok": cl2["ok"],
            "pg_volume_reclaimed": vol2_gone,
            "pg_volume_name": vol2,
            "peer_sentinel_intact": p2["all_intact"],
            "command": " ".join(cmd2),
        })
        print(f"PASS live-fail-overlap: exit={res2.returncode} codes={codes2} vol_gone={vol2_gone} peer_intact={p2['all_intact']}", flush=True)

        # 3. Live mid-run abort failure (stripped fixtures missing nearcap after single-common completes)
        c3_dir = out_dir / "live-fail-midrun-abort"
        c3_dir.mkdir(parents=True, exist_ok=True)
        stripped_work = args.workdir / "workdir-midrun-stripped"
        if stripped_work.exists():
            shutil.rmtree(stripped_work)
        (stripped_work / "fixtures").mkdir(parents=True, exist_ok=True)
        (stripped_work / "probe").mkdir(parents=True, exist_ok=True)
        shutil.copy2(args.workdir / "probe" / "serve_probe.py", stripped_work / "probe" / "serve_probe.py")
        shutil.copy2(args.workdir / "fixtures" / "common.jpg", stripped_work / "fixtures" / "common.jpg")
        full_manifest = json.loads((args.workdir / "fixtures" / "manifest.json").read_text())
        stripped_manifest = {
            "pillow": full_manifest["pillow"],
            "seed": full_manifest["seed"],
            "fixtures": {"common": full_manifest["fixtures"]["common"]},
        }
        (stripped_work / "fixtures" / "manifest.json").write_text(json.dumps(stripped_manifest, indent=2) + "\n")

        run3_id = "reg-fail-midrun-01"
        cmd3 = [
            sys.executable, str(args.script),
            "--workdir", str(stripped_work),
            "--out-dir", str(c3_dir),
            "--image", args.image,
            "--source-sha", args.source_sha,
            "--run-id", run3_id,
            "--scenarios", "single-common,single-nearcap",
            "--single-count", "1",
        ]
        res3 = sh(cmd3, check=False, timeout=240)
        save_cli_log(c3_dir / "cli.log", cmd3, res3)
        v3 = json.loads((c3_dir / "verdict.json").read_text())
        cl3 = json.loads((c3_dir / "cleanup.json").read_text())
        p3 = peer_status(peer_cid)
        vol3 = f"qingshi-photo-cap-{run3_id}-pgdata"
        vol3_gone = not exists("volume", vol3)
        codes3 = [f["code"] for f in v3["failures"]]
        assert (
            res3.returncode == 1
            and v3["passed"] is False
            and "runtime_exception" in codes3
            and "missing_scenario_result" in codes3
            and (c3_dir / "single-common-c1.json").exists()
            and cl3["ok"] is True
            and vol3_gone
            and p3["all_intact"]
        ), (res3.returncode, v3, cl3, vol3_gone, p3)
        results.append({
            "case": "live-fail-midrun-abort",
            "run_id": run3_id,
            "expected_exit": 1,
            "actual_exit": res3.returncode,
            "verdict_passed": v3["passed"],
            "failure_codes": codes3,
            "retained_completed_raw": (c3_dir / "single-common-c1.json").exists(),
            "cleanup_ok": cl3["ok"],
            "pg_volume_reclaimed": vol3_gone,
            "pg_volume_name": vol3,
            "peer_sentinel_intact": p3["all_intact"],
            "command": " ".join(cmd3),
        })
        print(f"PASS live-fail-midrun-abort: exit={res3.returncode} codes={codes3} vol_gone={vol3_gone} peer_intact={p3['all_intact']}", flush=True)

        # 4. Live cleanup failure: hold PG volume busy via an unrelated container so `docker volume rm` fails
        c4_dir = out_dir / "live-fail-cleanup-busy-volume"
        c4_dir.mkdir(parents=True, exist_ok=True)
        run4_id = "reg-fail-cleanup-01"
        vol4 = f"qingshi-photo-cap-{run4_id}-pgdata"
        cmd4 = [
            sys.executable, str(args.script),
            "--workdir", str(args.workdir),
            "--out-dir", str(c4_dir),
            "--image", args.image,
            "--source-sha", args.source_sha,
            "--run-id", run4_id,
            "--scenarios", "single-common",
            "--single-count", "1",
        ]
        proc4 = subprocess.Popen(cmd4, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        locker_started = False
        try:
            deadline = time.monotonic() + 60
            while time.monotonic() < deadline and proc4.poll() is None:
                if exists("volume", vol4):
                    sh([
                        "docker", "run", "-d",
                        "--name", LOCKER_CTR,
                        "-v", f"{vol4}:/mnt/lock:ro",
                        "--entrypoint", "python",
                        args.image,
                        "-c", "import time; time.sleep(120)",
                    ])
                    locker_started = True
                    break
                time.sleep(0.2)
            out4, err4 = proc4.communicate(timeout=240)
            res4 = subprocess.CompletedProcess(cmd4, proc4.returncode, out4, err4)
            save_cli_log(c4_dir / "cli.log", cmd4, res4)
            v4 = json.loads((c4_dir / "verdict.json").read_text())
            cl4 = json.loads((c4_dir / "cleanup.json").read_text())
            p4 = peer_status(peer_cid)
            assert (
                locker_started
                and res4.returncode == 1
                and v4["passed"] is True
                and cl4["ok"] is False
                and any(v["name"] == vol4 for v in cl4["verification"]["remaining_tracked_volumes"])
                and "CLEANUP FAILED" in err4
                and p4["all_intact"]
            ), (locker_started, res4.returncode, v4, cl4, err4, p4)
        finally:
            sh(["docker", "rm", "-f", LOCKER_CTR], check=False)
            sh(["docker", "volume", "rm", vol4], check=False)
        vol4_after_manual = not exists("volume", vol4)
        assert vol4_after_manual, f"manual cleanup of {vol4} failed"
        results.append({
            "case": "live-fail-cleanup-busy-volume",
            "run_id": run4_id,
            "expected_exit": 1,
            "actual_exit": res4.returncode,
            "verdict_passed": v4["passed"],
            "cleanup_ok": cl4["ok"],
            "remaining_tracked_volumes_recorded": cl4["verification"]["remaining_tracked_volumes"],
            "cleanup_error_recorded": cl4["errors"],
            "stderr_logged_cleanup_failure": "CLEANUP FAILED" in err4,
            "manual_reclaim_after_test_ok": vol4_after_manual,
            "peer_sentinel_intact": p4["all_intact"],
            "command": " ".join(cmd4),
        })
        print(f"PASS live-fail-cleanup-busy-volume: exit={res4.returncode} cleanup_ok={cl4['ok']} peer_intact={p4['all_intact']}", flush=True)

    finally:
        # Clean up our test peer sentinel resources and verify zero leftovers
        sh(["docker", "rm", "-f", LOCKER_CTR, peer_cid], check=False)
        sh(["docker", "network", "rm", peer_net_id], check=False)
        sh(["docker", "volume", "rm", PEER_VOL], check=False)

    post_check = {
        "peer_container_removed": not exists("container", peer_cid),
        "peer_network_removed": not exists("network", peer_net_id),
        "peer_volume_removed": not exists("volume", PEER_VOL),
        "any_labeled_containers": sh(["docker", "ps", "-a", "--filter", "label=qingshi.acceptance.owner=photo-container-capacity", "-q"]).stdout.strip().splitlines(),
        "any_labeled_networks": sh(["docker", "network", "ls", "--filter", "label=qingshi.acceptance.owner=photo-container-capacity", "-q"]).stdout.strip().splitlines(),
        "any_labeled_volumes": sh(["docker", "volume", "ls", "--filter", "label=qingshi.acceptance.owner=photo-container-capacity", "-q"]).stdout.strip().splitlines(),
    }
    summary = {"results": results, "post_check": post_check}
    (out_dir / "container-regressions-summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n")
    print("\n=== ALL LIVE CONTAINER REGRESSIONS PASSED ===", flush=True)
    print(json.dumps(post_check, indent=2), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
