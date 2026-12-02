#!/usr/bin/env python3
"""Cold-start sampler for the isolated Hermes acceptance probe.

Each round force-stops the package, starts it with `am start -W`, captures only the probe's
ReactNativeJS tag and reconstructs the chunked QSJ_PERF payload. It records wall-clock launch
time, JS marks, JS event-loop lag and Expo SQLite round-trip durations. It never logs file paths,
user data or network payloads.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import time
from pathlib import Path

TAG = "ReactNativeJS:W"
PREFIX = "QSJ_PERF "


class Adb:
    def __init__(self, serial: str):
        self.base = ["adb", "-s", serial]

    def run(self, *args: str, check: bool = True, timeout: int = 90) -> str:
        result = subprocess.run(self.base + list(args), text=True, capture_output=True, timeout=timeout)
        if check and result.returncode:
            raise RuntimeError(result.stderr or result.stdout)
        return result.stdout


def parse_chunks(text: str) -> dict:
    groups: dict[str, dict[int, str]] = {}
    for match in re.finditer(r"QSJ_PERF (\w+) (\d+)/(\d+) (.*)", text):
        ident, index, total, chunk = match.groups()
        groups.setdefault(ident, {})[int(index)] = chunk
        groups[ident]["__total__"] = int(total)
    for index_map in groups.values():
        total = index_map.pop("__total__")
        if len(index_map) == total:
            payload = "".join(index_map[i] for i in range(1, total + 1))
            try:
                return json.loads(payload)
            except json.JSONDecodeError:
                continue
    return {}


def percentile(values: list[float], quantile: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    rank = max(1, min(len(ordered), int(-(-quantile * len(ordered) // 1))))
    return ordered[rank - 1]


def summarize(rounds: list[dict]) -> dict:
    marks = ("js_start", "ready", "boot_start", "deps_ready", "clear_resumed", "recovered",
             "startup_prepared", "home_published", "home_interactive", "dataset_open",
             "dataset_migrated", "maintenance_done")

    def delta(round_data: dict, start: str, end: str) -> float | None:
        payload = round_data.get("payload") or {}
        values = payload.get("marks") or {}
        if start in values and end in values:
            return round_data["markBase"] + values[end] - (round_data["markBase"] + values[start])
        return None

    fields = {
        "jsReadyMs": ("js_start", "ready"),
        "depsMs": ("boot_start", "deps_ready"),
        "startupPreparedMs": ("js_start", "startup_prepared"),
        "homeInteractiveMs": ("js_start", "home_interactive"),
        "datasetOpenMigrateMs": ("dataset_open", "dataset_migrated"),
        "recoveryMs": ("js_start", "recovered"),
    }
    summary = {"rounds": len(rounds), "metrics": {}}
    for name, (start, end) in fields.items():
        values = [v for r in rounds if (v := delta(r, start, end)) is not None]
        summary["metrics"][name] = {
            "count": len(values),
            "p50": percentile(values, 0.5),
            "p95": percentile(values, 0.95),
            "values": values,
        }
    launches = [r["amTotalTimeMs"] for r in rounds if r["amTotalTimeMs"] is not None]
    summary["amTotalTimeMs"] = {"count": len(launches), "p50": percentile(launches, 0.5),
                                "p95": percentile(launches, 0.95), "values": launches}
    lag_max = [r["payload"].get("lagMax") for r in rounds if r.get("payload")]
    lag_total = [r["payload"].get("lagTotal") for r in rounds if r.get("payload")]
    summary["jsLagMs"] = {"max": max(lag_max) if lag_max else None,
                          "total": max(lag_total) if lag_total else None}
    sql_durations: list[float] = []
    sql_by_call: dict[str, list[float]] = {}
    for r in rounds:
        for event in (r.get("payload") or {}).get("sql", []):
            sql_durations.append(event["d"])
            sql_by_call.setdefault(event["s"], []).append(event["d"])
    summary["sqlite"] = {
        "callCount": len(sql_durations),
        "p50": percentile(sql_durations, 0.5),
        "p95": percentile(sql_durations, 0.95),
        "byCall": {name: {"count": len(v), "p50": percentile(v, 0.5), "p95": percentile(v, 0.95)}
                   for name, v in sql_by_call.items()},
    }
    summary["markNames"] = [m for m in marks if any(m in (r.get("payload") or {}).get("marks", {})
                                                    for r in rounds)]
    summary["maintenanceObserved"] = sum(1 for r in rounds
                                         if (r.get("payload") or {}).get("maintenanceDone"))
    return summary


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--serial", default="9bf4704")
    parser.add_argument("--package", default="com.aihealth.mvp.acceptance")
    parser.add_argument("--rounds", type=int, default=5)
    parser.add_argument("--round-timeout", type=float, default=45)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--label", default="cold")
    args = parser.parse_args()

    args.out.mkdir(parents=True, exist_ok=True)
    adb = Adb(args.serial)
    rounds: list[dict] = []
    for index in range(1, args.rounds + 1):
        log_path = args.out / f"{args.label}-round{index}-logcat.txt"
        adb.run("shell", "am", "force-stop", args.package)
        adb.run("logcat", "-c")
        capture = subprocess.Popen(adb.base + ["logcat", "-v", "epoch", "-s", TAG, "*:S"],
                                   text=True, stdout=open(log_path, "w"))
        started = time.monotonic()
        try:
            am = adb.run("shell", "am", "start", "-W", "-n", f"{args.package}/.MainActivity",
                         timeout=60)
            deadline = time.monotonic() + args.round_timeout
            while time.monotonic() < deadline:
                text = log_path.read_text(errors="ignore")
                if parse_chunks(text):
                    break
                time.sleep(0.2)
            time.sleep(1.2)  # allow the final chunk to flush
        finally:
            capture.terminate()
            capture.wait(timeout=10)
        text = log_path.read_text(errors="ignore")
        payload = parse_chunks(text)
        total = re.search(r"TotalTime:\s*(\d+)", am)
        wall = round((time.monotonic() - started) * 1000)
        rounds.append({
            "round": index,
            "wallMs": wall,
            "amTotalTimeMs": int(total.group(1)) if total else None,
            "markBase": 0,
            "payload": payload,
            "payloadComplete": bool(payload),
        })
        print(json.dumps({"round": index, "amTotalTimeMs": rounds[-1]["amTotalTimeMs"],
                          "payloadComplete": bool(payload)}, ensure_ascii=False), flush=True)

    combined = {"label": args.label, "package": args.package, "rounds": rounds,
                "summary": summarize(rounds)}
    (args.out / f"{args.label}-summary.json").write_text(
        json.dumps(combined, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps(combined["summary"], ensure_ascii=False))
    missing = [r["round"] for r in rounds if not r["payloadComplete"]]
    if missing:
        raise SystemExit(f"incomplete rounds: {missing}")


if __name__ == "__main__":
    main()
