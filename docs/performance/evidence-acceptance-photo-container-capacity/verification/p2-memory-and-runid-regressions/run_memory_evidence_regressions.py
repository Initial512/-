#!/usr/bin/env python3
"""Controlled-input CLI regressions for strict memory evidence validation.

Tests that run_acceptance.py --evaluate-dir:
  1. Passes (exit 0) on unmodified copies of original raw/.
  2. Fails non-zero (exit 1) and preserves JSON + verdict.json when:
     - memory.current samples are missing (memory_window missing)
     - memory.current sample_count or peak is 0
     - memory.events dictionary is empty ({})
     - a single key in memory.events (max / oom / oom_kill) is missing
     - cgroup memory.max limit is missing or non-numeric ("max")
     - cgroup memory.max limit is 1024 MiB (1073741824) instead of 512 MiB (536870912)
"""

import argparse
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
    (case_dir / "cli.log").write_text(
        f"$ {' '.join(cmd)}\n"
        f"exit_code={res.returncode}\n"
        f"--- stdout ---\n{res.stdout}"
        f"--- stderr ---\n{res.stderr}"
    )
    verdict = json.loads((case_dir / "verdict.json").read_text())
    return res.returncode, verdict, cmd


def copy_files(raw_dir: Path, dst_dir: Path, names):
    dst_dir.mkdir(parents=True, exist_ok=True)
    for fn in names:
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

    all_raw = [
        "environment.json",
        "dmesg_oom_after.json",
        "single-common-c1.json",
        "single-nearcap-c1.json",
        "burst-nearcap-c4-run1.json",
        "resume-verify-c1.json",
    ]
    summary = []

    def record(case_name, case_dir, expected_exit, rc, verdict, cmd, required_codes, required_scenarios):
        codes = {f["code"] for f in verdict["failures"]}
        scenarios = {f["scenario"] for f in verdict["failures"]}
        assert rc == expected_exit, (case_name, rc, verdict)
        if expected_exit == 0:
            assert verdict["passed"] is True and not verdict["failures"], (case_name, verdict)
        else:
            assert verdict["passed"] is False, (case_name, verdict)
            assert required_codes <= codes, (case_name, required_codes - codes, codes)
            assert required_scenarios <= scenarios, (case_name, required_scenarios - scenarios, scenarios)
        retained = sorted(p.name for p in case_dir.glob("*.json"))
        assert "verdict.json" in retained
        summary.append({
            "case": case_name,
            "expected_exit": expected_exit,
            "actual_exit": rc,
            "passed": verdict["passed"],
            "failure_scenarios": sorted(scenarios),
            "failure_codes": sorted(codes),
            "failures": verdict["failures"],
            "retained_json_files": retained,
            "command": " ".join(cmd),
        })

    # 1. Original valid raw/ -> exit 0
    d1 = out_dir / "mem-pass-original-raw"
    copy_files(raw_dir, d1, all_raw)
    rc, v, cmd = run_eval(script, d1, min_confirmed=5)
    record("mem-pass-original-raw", d1, 0, rc, v, cmd, set(), set())

    # 2. Missing memory_window samples (single-nearcap + burst round 3)
    d2 = out_dir / "mem-fail-sample-missing"
    copy_files(raw_dir, d2, ["environment.json", "dmesg_oom_after.json", "single-nearcap-c1.json", "burst-nearcap-c4-run1.json"])
    s_nc = json.loads((d2 / "single-nearcap-c1.json").read_text())
    del s_nc["memory_window"]
    (d2 / "single-nearcap-c1.json").write_text(json.dumps(s_nc, indent=2) + "\n")
    b2 = json.loads((d2 / "burst-nearcap-c4-run1.json").read_text())
    del b2["rounds"][2]["memory_window"]
    (d2 / "burst-nearcap-c4-run1.json").write_text(json.dumps(b2, indent=2) + "\n")
    rc, v, cmd = run_eval(script, d2, min_confirmed=5)
    record("mem-fail-sample-missing", d2, 1, rc, v, cmd, {"memory_samples_missing"}, {"single-nearcap-c1", "burst-nearcap-c4-run1"})

    # 3. Zero sample_count and zero peak_memory_current_bytes (single-common + burst round 5)
    d3 = out_dir / "mem-fail-sample-zero"
    copy_files(raw_dir, d3, ["environment.json", "dmesg_oom_after.json", "single-common-c1.json", "burst-nearcap-c4-run1.json"])
    s_cm = json.loads((d3 / "single-common-c1.json").read_text())
    s_cm["memory_window"]["sample_count"] = 0
    s_cm["memory_window"]["peak_memory_current_bytes"] = 0
    (d3 / "single-common-c1.json").write_text(json.dumps(s_cm, indent=2) + "\n")
    b3 = json.loads((d3 / "burst-nearcap-c4-run1.json").read_text())
    b3["rounds"][4]["memory_window"]["sample_count"] = 0
    b3["rounds"][4]["memory_window"]["peak_memory_current_bytes"] = 0
    (d3 / "burst-nearcap-c4-run1.json").write_text(json.dumps(b3, indent=2) + "\n")
    rc, v, cmd = run_eval(script, d3, min_confirmed=5)
    record(
        "mem-fail-sample-zero",
        d3,
        1,
        rc,
        v,
        cmd,
        {"memory_samples_missing_or_zero", "memory_peak_missing_or_zero"},
        {"single-common-c1", "burst-nearcap-c4-run1"},
    )

    # 4. Empty memory.events dict (single-nearcap + burst round 2)
    d4 = out_dir / "mem-fail-events-empty"
    copy_files(raw_dir, d4, ["environment.json", "dmesg_oom_after.json", "single-nearcap-c1.json", "burst-nearcap-c4-run1.json"])
    s4 = json.loads((d4 / "single-nearcap-c1.json").read_text())
    s4["memory_after_window"]["events"] = {}
    (d4 / "single-nearcap-c1.json").write_text(json.dumps(s4, indent=2) + "\n")
    b4 = json.loads((d4 / "burst-nearcap-c4-run1.json").read_text())
    b4["rounds"][1]["memory_after"]["events"] = {}
    b4["rounds"][1]["memory_events_delta"] = {}
    (d4 / "burst-nearcap-c4-run1.json").write_text(json.dumps(b4, indent=2) + "\n")
    rc, v, cmd = run_eval(script, d4, min_confirmed=5)
    record("mem-fail-events-empty", d4, 1, rc, v, cmd, {"memory_events_missing_or_empty"}, {"single-nearcap-c1", "burst-nearcap-c4-run1"})

    # 5. Single key missing in memory.events (oom_kill in resume, max/oom in burst round 4)
    d5 = out_dir / "mem-fail-event-key-missing"
    copy_files(raw_dir, d5, ["environment.json", "dmesg_oom_after.json", "resume-verify-c1.json", "burst-nearcap-c4-run1.json"])
    r5 = json.loads((d5 / "resume-verify-c1.json").read_text())
    del r5["memory_after_window"]["events"]["oom_kill"]
    (d5 / "resume-verify-c1.json").write_text(json.dumps(r5, indent=2) + "\n")
    b5 = json.loads((d5 / "burst-nearcap-c4-run1.json").read_text())
    del b5["rounds"][3]["memory_after"]["events"]["max"]
    del b5["rounds"][3]["memory_events_delta"]["oom"]
    (d5 / "burst-nearcap-c4-run1.json").write_text(json.dumps(b5, indent=2) + "\n")
    rc, v, cmd = run_eval(script, d5, min_confirmed=5)
    record("mem-fail-event-key-missing", d5, 1, rc, v, cmd, {"memory_event_key_missing"}, {"resume-verify-c1", "burst-nearcap-c4-run1"})

    # 6. Missing or non-numeric memory.max limit (single-common missing, burst set to "max")
    d6 = out_dir / "mem-fail-limit-missing"
    copy_files(raw_dir, d6, ["environment.json", "dmesg_oom_after.json", "single-common-c1.json", "burst-nearcap-c4-run1.json"])
    s6 = json.loads((d6 / "single-common-c1.json").read_text())
    del s6["container_limits"]["cgroup_limits"]["memory.max"]
    (d6 / "single-common-c1.json").write_text(json.dumps(s6, indent=2) + "\n")
    b6 = json.loads((d6 / "burst-nearcap-c4-run1.json").read_text())
    b6["container_limits"]["cgroup_limits"]["memory.max"] = "max"
    (d6 / "burst-nearcap-c4-run1.json").write_text(json.dumps(b6, indent=2) + "\n")
    rc, v, cmd = run_eval(script, d6, min_confirmed=5)
    record("mem-fail-limit-missing", d6, 1, rc, v, cmd, {"memory_limit_missing_or_invalid"}, {"single-common-c1", "burst-nearcap-c4-run1"})

    # 7. memory.max set to 1024 MiB (1073741824) instead of 512 MiB (536870912)
    d7 = out_dir / "mem-fail-limit-1024mib"
    copy_files(raw_dir, d7, ["environment.json", "dmesg_oom_after.json", "burst-nearcap-c4-run1.json"])
    b7 = json.loads((d7 / "burst-nearcap-c4-run1.json").read_text())
    b7["container_limits"]["cgroup_limits"]["memory.max"] = "1073741824"
    b7["container_limits"]["host_config"]["Memory"] = 1073741824
    (d7 / "burst-nearcap-c4-run1.json").write_text(json.dumps(b7, indent=2) + "\n")
    rc, v, cmd = run_eval(script, d7, min_confirmed=5)
    record("mem-fail-limit-1024mib", d7, 1, rc, v, cmd, {"memory_limit_mismatch", "host_memory_limit_mismatch"}, {"burst-nearcap-c4-run1"})

    (out_dir / "memory-evidence-summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps([{k: row[k] for k in ("case", "expected_exit", "actual_exit", "passed", "failure_scenarios", "failure_codes")} for row in summary], indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
