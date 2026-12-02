#!/usr/bin/env python3
"""Controlled-input CLI regressions for 4-way overlap-window memory sampling.

Verifies:
  1. overlap-pass-original-raw: unmodified copy of original raw/ -> exit 0.
  2. overlap-pass-monotonic-in-window: CLOCK_MONOTONIC_ns overlap_memory_window
     with valid samples strictly inside [ov_start_mono, ov_end_mono] -> exit 0.
  3. overlap-fail-stopped-before-overlap: sampler stopped before 4-way overlap
     on round 3 (memory_window still has sample_count>0 & peak>0 from pre-overlap,
     overlap_memory_window has 0 samples) -> exit 1, raw JSON + verdict retained.
  4. overlap-fail-only-outside-window-samples: round 6 has non-empty samples
     strictly outside [ov_start_mono, ov_end_mono] -> exit 1, raw JSON + verdict retained.
  5. overlap-fail-legacy-only-outside-window: legacy schema without overlap_memory_window
     where round 2's peak_snapshot and tail_samples fall strictly outside the overlap
     window despite sample_count>0 & peak>0 -> exit 1, raw JSON + verdict retained.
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


def add_valid_monotonic_overlap_windows(burst_data):
    for r in burst_data["rounds"]:
        exits = r["validate_jpeg"]["exits"]
        ov_start = max(e["enter_mono_ns"] for e in exits)
        ov_end = min(e["exit_mono_ns"] for e in exits)
        peak_b = r["memory_window"]["peak_memory_current_bytes"]
        mid = (ov_start + ov_end) // 2
        samples = [
            [ov_start + 2_000_000, peak_b - 20_000_000],
            [mid, peak_b - 5_000_000],
            [ov_end - 2_000_000, peak_b],
        ]
        r["overlap_memory_window"] = {
            "clock": "CLOCK_MONOTONIC_ns",
            "overlap_start_mono_ns": ov_start,
            "overlap_end_mono_ns": ov_end,
            "sample_count": len(samples),
            "peak_memory_current_bytes": peak_b,
            "peak_memory_current_mib": round(peak_b / (1024 * 1024), 2),
            "first_sample_mono_ns": samples[0][0],
            "last_sample_mono_ns": samples[-1][0],
            "samples": samples,
        }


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

    def record(case_name, case_dir, expected_exit, rc, verdict, cmd, required_substr=None):
        codes = sorted({f["code"] for f in verdict["failures"]})
        assert rc == expected_exit, (case_name, rc, verdict)
        if expected_exit == 0:
            assert verdict["passed"] is True and not verdict["failures"], (case_name, verdict)
        else:
            assert verdict["passed"] is False and "overlap_window_memory_samples_missing" in codes, (case_name, verdict)
            if required_substr:
                assert any(required_substr in str(f.get("detail", "")) for f in verdict["failures"]), (case_name, verdict)
        retained = sorted(p.name for p in case_dir.glob("*.json"))
        assert "burst-nearcap-c4-run1.json" in retained and "verdict.json" in retained
        summary.append({
            "case": case_name,
            "expected_exit": expected_exit,
            "actual_exit": rc,
            "passed": verdict["passed"],
            "failure_codes": codes,
            "failures": verdict["failures"],
            "retained_json_files": retained,
            "command": " ".join(cmd),
        })

    # 1. Original raw/ -> exit 0
    d1 = out_dir / "overlap-pass-original-raw"
    copy_files(raw_dir, d1, all_raw)
    rc, v, cmd = run_eval(script, d1, min_confirmed=5)
    record("overlap-pass-original-raw", d1, 0, rc, v, cmd)

    # 2. Monotonic CLOCK_MONOTONIC_ns in-window samples -> exit 0
    d2 = out_dir / "overlap-pass-monotonic-in-window"
    copy_files(raw_dir, d2, ["environment.json", "dmesg_oom_after.json", "burst-nearcap-c4-run1.json"])
    b2 = json.loads((d2 / "burst-nearcap-c4-run1.json").read_text())
    add_valid_monotonic_overlap_windows(b2)
    (d2 / "burst-nearcap-c4-run1.json").write_text(json.dumps(b2, indent=2) + "\n")
    rc, v, cmd = run_eval(script, d2, min_confirmed=5)
    record("overlap-pass-monotonic-in-window", d2, 0, rc, v, cmd)

    # 3. Sampler stopped BEFORE 4-way overlap on round 3 (only pre-overlap samples in memory_window)
    d3 = out_dir / "overlap-fail-stopped-before-overlap"
    copy_files(raw_dir, d3, ["environment.json", "dmesg_oom_after.json", "burst-nearcap-c4-run1.json"])
    b3 = json.loads((d3 / "burst-nearcap-c4-run1.json").read_text())
    add_valid_monotonic_overlap_windows(b3)
    r3 = b3["rounds"][2]
    ov_start3 = r3["overlap_memory_window"]["overlap_start_mono_ns"]
    r3["memory_window"]["clock"] = "CLOCK_MONOTONIC_ns"
    r3["memory_window"]["sample_count"] = 1600
    r3["memory_window"]["peak_memory_current_bytes"] = 210_000_000
    r3["memory_window"]["first_sample_mono_ns"] = ov_start3 - 3_200_000_000
    r3["memory_window"]["last_sample_mono_ns"] = ov_start3 - 50_000_000  # stopped 50 ms before overlap
    r3["overlap_memory_window"].update({
        "sample_count": 0,
        "peak_memory_current_bytes": None,
        "peak_memory_current_mib": None,
        "first_sample_mono_ns": None,
        "last_sample_mono_ns": None,
        "samples": [],
    })
    (d3 / "burst-nearcap-c4-run1.json").write_text(json.dumps(b3, indent=2) + "\n")
    rc, v, cmd = run_eval(script, d3, min_confirmed=5)
    record("overlap-fail-stopped-before-overlap", d3, 1, rc, v, cmd, required_substr="round=3")

    # 4. Only out-of-window timestamps in overlap_memory_window.samples on round 6
    d4 = out_dir / "overlap-fail-only-outside-window-samples"
    copy_files(raw_dir, d4, ["environment.json", "dmesg_oom_after.json", "burst-nearcap-c4-run1.json"])
    b4 = json.loads((d4 / "burst-nearcap-c4-run1.json").read_text())
    add_valid_monotonic_overlap_windows(b4)
    r6 = b4["rounds"][5]
    ov_s6 = r6["overlap_memory_window"]["overlap_start_mono_ns"]
    ov_e6 = r6["overlap_memory_window"]["overlap_end_mono_ns"]
    r6["overlap_memory_window"].update({
        "sample_count": 2,
        "peak_memory_current_bytes": 380_000_000,
        "peak_memory_current_mib": 362.4,
        "first_sample_mono_ns": ov_s6 - 5_000_000,
        "last_sample_mono_ns": ov_e6 + 5_000_000,
        "samples": [
            [ov_s6 - 5_000_000, 320_000_000],
            [ov_e6 + 5_000_000, 380_000_000],
        ],
    })
    (d4 / "burst-nearcap-c4-run1.json").write_text(json.dumps(b4, indent=2) + "\n")
    rc, v, cmd = run_eval(script, d4, min_confirmed=5)
    record("overlap-fail-only-outside-window-samples", d4, 1, rc, v, cmd, required_substr="round=6")

    # 5. Legacy schema without overlap_memory_window where round 2 only has outside-window samples
    d5 = out_dir / "overlap-fail-legacy-only-outside-window"
    copy_files(raw_dir, d5, ["environment.json", "dmesg_oom_after.json", "burst-nearcap-c4-run1.json"])
    b5 = json.loads((d5 / "burst-nearcap-c4-run1.json").read_text())
    r2 = b5["rounds"][1]
    ov_start_w = max(e["enter_wall"] for e in r2["validate_jpeg"]["exits"])
    ov_end_w = min(e["exit_wall"] for e in r2["validate_jpeg"]["exits"])
    r2["memory_window"]["peak_snapshot"]["wall"] = round(ov_start_w - 0.5, 4)
    r2["memory_window"]["last_snapshot"]["wall"] = round(ov_end_w + 0.2, 4)
    r2["memory_window"]["tail_samples"] = [
        [round(ov_start_w - 0.52, 4), 190_000_000],
        [round(ov_start_w - 0.50, 4), 205_000_000],
    ]
    (d5 / "burst-nearcap-c4-run1.json").write_text(json.dumps(b5, indent=2) + "\n")
    rc, v, cmd = run_eval(script, d5, min_confirmed=5)
    record("overlap-fail-legacy-only-outside-window", d5, 1, rc, v, cmd, required_substr="round=2")

    (out_dir / "overlap-sampling-summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps([{k: row[k] for k in ("case", "expected_exit", "actual_exit", "passed", "failure_codes")} for row in summary], indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
