#!/usr/bin/env python3
"""Controlled-input CLI regressions for scripts/run_acceptance.py --evaluate-dir.

Never modifies original raw/. Copies selected raw files into an independent
regression directory, mutates controlled fields, executes run_acceptance.py as
a subprocess, and verifies exit codes, failure codes, and retained evidence.
"""

import argparse
import copy
import json
import shutil
import subprocess
import sys
from pathlib import Path


def run_eval(script: Path, case_dir: Path, min_confirmed: int = 5):
    cmd = [
        sys.executable,
        str(script),
        "--evaluate-dir",
        str(case_dir),
        "--min-confirmed-rounds",
        str(min_confirmed),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
    log_text = (
        f"$ {' '.join(cmd)}\n"
        f"exit_code={res.returncode}\n"
        f"--- stdout ---\n{res.stdout}"
        f"--- stderr ---\n{res.stderr}"
    )
    (case_dir / "cli.log").write_text(log_text)
    verdict = json.loads((case_dir / "verdict.json").read_text())
    return res.returncode, verdict, cmd


def copy_raw_json(raw_dir: Path, dst_dir: Path, filenames):
    dst_dir.mkdir(parents=True, exist_ok=True)
    for fn in filenames:
        shutil.copy2(raw_dir / fn, dst_dir / fn)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--evidence-dir", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    args = parser.parse_args()

    raw_dir = args.evidence_dir / "raw"
    script = args.evidence_dir / "scripts" / "run_acceptance.py"
    out_dir = args.out_dir
    out_dir.mkdir(parents=True, exist_ok=True)

    base_files = [
        "environment.json",
        "dmesg_oom_after.json",
        "single-common-c1.json",
        "single-nearcap-c1.json",
        "burst-nearcap-c4-run1.json",
        "resume-verify-c1.json",
    ]
    summary = []

    # 1. Normal pass against unmodified copy of original raw/
    c1 = out_dir / "eval-normal-raw"
    copy_raw_json(raw_dir, c1, base_files)
    rc, verdict, cmd = run_eval(script, c1, min_confirmed=5)
    assert rc == 0 and verdict["passed"] is True and not verdict["failures"], (rc, verdict)
    summary.append({
        "case": "eval-normal-raw",
        "expected_exit": 0,
        "actual_exit": rc,
        "passed": verdict["passed"],
        "failure_codes": [f["code"] for f in verdict["failures"]],
        "retained_raw_files": sorted(p.name for p in c1.glob("*.json")),
        "command": " ".join(cmd),
    })

    # 2. Controlled failure: insufficient 4-way overlap rounds (only 4 < 5)
    c2 = out_dir / "eval-fail-overlap"
    copy_raw_json(raw_dir, c2, ["environment.json", "dmesg_oom_after.json", "burst-nearcap-c4-run1.json"])
    burst = json.loads((c2 / "burst-nearcap-c4-run1.json").read_text())
    for r in burst["rounds"][:4]:
        r["validate_jpeg"]["max_concurrent_validate_jpeg"] = 3
        r["validate_jpeg"]["four_way_overlap_ms"] = -12.5
        r["validate_jpeg"]["confirmed_4_way_overlap"] = False
    burst["rounds_confirmed_4_way_overlap"] = 4
    (c2 / "burst-nearcap-c4-run1.json").write_text(json.dumps(burst, indent=2) + "\n")
    rc, verdict, cmd = run_eval(script, c2, min_confirmed=5)
    codes = {f["code"] for f in verdict["failures"]}
    assert rc == 1 and verdict["passed"] is False and "insufficient_confirmed_4_way_overlap" in codes, (rc, verdict)
    assert (c2 / "burst-nearcap-c4-run1.json").exists() and (c2 / "verdict.json").exists()
    summary.append({
        "case": "eval-fail-overlap",
        "expected_exit": 1,
        "actual_exit": rc,
        "passed": verdict["passed"],
        "failure_codes": sorted(codes),
        "retained_raw_files": sorted(p.name for p in c2.glob("*.json")),
        "command": " ".join(cmd),
    })

    # 3. Controlled failure: download SHA-256 digest mismatch + chunk layout mismatch
    c3 = out_dir / "eval-fail-digest"
    copy_raw_json(raw_dir, c3, ["environment.json", "dmesg_oom_after.json", "single-nearcap-c1.json", "resume-verify-c1.json"])
    s_nc = json.loads((c3 / "single-nearcap-c1.json").read_text())
    s_nc["download_verify"]["download_sha256_match"] = 5  # 5/6 mismatch
    (c3 / "single-nearcap-c1.json").write_text(json.dumps(s_nc, indent=2) + "\n")
    res_j = json.loads((c3 / "resume-verify-c1.json").read_text())
    res_j["database_checks"]["rows_complete_and_laid_out"] = 10  # 10/11 chunk layout failure
    (c3 / "resume-verify-c1.json").write_text(json.dumps(res_j, indent=2) + "\n")
    rc, verdict, cmd = run_eval(script, c3, min_confirmed=5)
    codes = {f["code"] for f in verdict["failures"]}
    assert rc == 1 and verdict["passed"] is False
    assert {"download_digest_mismatch", "chunk_layout_or_verification_failed"} <= codes, codes
    summary.append({
        "case": "eval-fail-digest",
        "expected_exit": 1,
        "actual_exit": rc,
        "passed": verdict["passed"],
        "failure_codes": sorted(codes),
        "retained_raw_files": sorted(p.name for p in c3.glob("*.json")),
        "command": " ".join(cmd),
    })

    # 4. Controlled failure: photo quota check failure & counter mismatch
    c4 = out_dir / "eval-fail-quota"
    copy_raw_json(raw_dir, c4, ["environment.json", "dmesg_oom_after.json", "resume-verify-c1.json"])
    res_q = json.loads((c4 / "resume-verify-c1.json").read_text())
    res_q["quota_tool"] = {"exit": 1, "output": "photo quota mismatch: missing=1 extra=1"}
    res_q["database_checks"]["quota_counters_match_rows"] = False
    res_q["database_checks"]["quota_site"] = [11, 44610416, 196608]
    (c4 / "resume-verify-c1.json").write_text(json.dumps(res_q, indent=2) + "\n")
    rc, verdict, cmd = run_eval(script, c4, min_confirmed=5)
    codes = {f["code"] for f in verdict["failures"]}
    assert rc == 1 and verdict["passed"] is False
    assert {"quota_tool_failed", "quota_counters_mismatch", "quota_site_pending_nonzero_or_missing"} <= codes, codes
    summary.append({
        "case": "eval-fail-quota",
        "expected_exit": 1,
        "actual_exit": rc,
        "passed": verdict["passed"],
        "failure_codes": sorted(codes),
        "retained_raw_files": sorted(p.name for p in c4.glob("*.json")),
        "command": " ".join(cmd),
    })

    # 5. Controlled failure: abnormal HTTP 500, OOM/memory.events, container restart, resume offset mismatch, orphan chunks
    c5 = out_dir / "eval-fail-http-oom-restart-resume-orphan"
    copy_raw_json(raw_dir, c5, ["environment.json", "dmesg_oom_after.json", "burst-nearcap-c4-run1.json", "resume-verify-c1.json"])
    b5 = json.loads((c5 / "burst-nearcap-c4-run1.json").read_text())
    b5["rounds"][1]["final_statuses"] = [200, 500, 200, 200]
    b5["rounds"][1]["accounts"][1]["final"]["status"] = 500
    b5["rounds"][1]["accounts"][1]["final"]["complete"] = False
    b5["rounds"][1]["accounts"][1]["final"]["error"] = "500:internal_error"
    b5["rounds"][1]["memory_events_delta"]["oom_kill"] = 1
    b5["rounds"][1]["container_state"]["OOMKilled"] = True
    b5["container_state_final"]["RestartCount"] = 1
    b5["database_checks"]["orphan_chunks"] = 2
    (c5 / "burst-nearcap-c4-run1.json").write_text(json.dumps(b5, indent=2) + "\n")
    r5 = json.loads((c5 / "resume-verify-c1.json").read_text())
    r5["all_resume_offsets_ok"] = False
    r5["photos"][0]["resume_offset_ok"] = False
    r5["photos"][0]["resume_offset"] = 0
    (c5 / "resume-verify-c1.json").write_text(json.dumps(r5, indent=2) + "\n")
    rc, verdict, cmd = run_eval(script, c5, min_confirmed=5)
    codes = {f["code"] for f in verdict["failures"]}
    assert rc == 1 and verdict["passed"] is False
    expected_codes = {
        "abnormal_http_status",
        "final_chunk_failed",
        "memory_event_oom_kill",
        "container_oom_killed",
        "container_restarted",
        "orphan_chunks_detected",
        "resume_offset_mismatch",
    }
    assert expected_codes <= codes, (expected_codes - codes, codes)
    summary.append({
        "case": "eval-fail-http-oom-restart-resume-orphan",
        "expected_exit": 1,
        "actual_exit": rc,
        "passed": verdict["passed"],
        "failure_codes": sorted(codes),
        "retained_raw_files": sorted(p.name for p in c5.glob("*.json")),
        "command": " ".join(cmd),
    })

    (out_dir / "controlled-eval-summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps(summary, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
