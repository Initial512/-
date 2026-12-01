"""Markdown tables from the per-scenario JSON written by measure_photo_upload.py.

    python summarize.py RESULTS_DIR > summary.md
"""

import json
import sys
from pathlib import Path

MIB = 2**20


def mib(value):
    return "—" if value is None else f"{value / MIB:.1f}"


def ms(spread):
    if not spread or spread["n"] == 0:
        return "—"
    return f"{spread['p50']} / {spread['p95']}"


def table(header, rows):
    lines = ["| " + " | ".join(header) + " |",
             "| " + " | ".join("---" for _ in header) + " |"]
    lines += ["| " + " | ".join(str(c) for c in row) + " |" for row in rows]
    return "\n".join(lines)


def main(root):
    results = [
        json.loads(path.read_text())
        for path in sorted(Path(root).glob("*.json"))
        if path.name != "settings.json"
    ]
    order = {"common": 0, "mib": 1, "nearcap": 2}
    results.sort(key=lambda r: (r["flow"], r["accounts"], order[r["size"]], r["uploaders"]))
    print("# Photo upload capacity summary\n")
    print("Times in ms (p50 / p95, nearest rank). Memory in MiB of the API process "
          "(RSS; footprint is macOS phys_footprint). Container memory was not measured.\n")

    print("## Uploads\n")
    print(table(
        ["scenario", "load 1m", "photos ok", "requests", "429 (Retry-After)",
         "round trips p50/max (mean)", "upload ms", "photos/s", "MiB/s", "API CPU ms/photo",
         "RSS before → peak", "footprint peak", "photo in flight", "PG backends / pool out"],
        [[
            r["scenario"],
            r["loadavg"]["before"][0],
            f"{r['completed']}/{r['photos']}",
            r["requests"],
            sum(r["retry_after"].values()) and
            f"{sum(r['retry_after'].values())} ({', '.join(f'{k}s×{v}' for k, v in r['retry_after'].items())})",
            f"{r['round_trips']['p50']}/{r['round_trips']['max']} ({r['round_trips_mean']})",
            ms(r["upload_ms"]),
            r["throughput"]["photos_per_s"],
            r["throughput"]["mib_per_s"],
            r["server"]["cpu_ms_per_photo"],
            f"{mib(r['memory']['api_pid_rss_before_window'])} → {mib(r['memory']['api_pid_rss_peak'])}",
            mib(r["memory"]["api_pid_footprint_peak"]),
            r["server"]["photo_inflight_max"],
            f"{r['database']['pg_client_backends_max']} / {r['database']['pool_checked_out_max']}",
        ] for r in results],
    ))

    print("\n## Request latency by kind (client side, 200 only; 429 separately)\n")
    kinds = ["probe", "first", "middle", "final", "rejected_429"]
    print(table(
        ["scenario", *kinds, "upload ms without 429", "upload ms with 429"],
        [[r["scenario"], *(ms(r["request_ms"].get(k)) for k in kinds),
          ms(r["upload_ms_without_429"]), ms(r["upload_ms_with_429"])]
         for r in results],
    ))

    resumed = [r for r in results if r["flow"] == "resume"]
    if resumed:
        print("\n## Resume offsets\n")
        rows = []
        for r in resumed:
            for kind, row in sorted(r["resume"].items()):
                rows.append([r["scenario"], kind, row["photos"], row["offset_as_expected"],
                             row["probe_429"],
                             ", ".join(f"{k}×{v}" for k, v in row["observed_offsets"].items())])
        print(table(["scenario", "interruption", "photos", "offset as expected",
                     "resume probe 429", "observed offsets"], rows))

    print("\n## Checks after each scenario\n")
    print(table(
        ["scenario", "download SHA-256", "verify confirmed", "rows complete", "orphan chunks",
         "quota = rows", "site quota (objects, bytes, pending)", "expected", "quota tool",
         "API error lines", "API exit"],
        [[
            r["scenario"],
            f"{r['checks']['download_sha256_match']}/{r['checks']['photos']}",
            f"{r['checks']['verify_confirmed']}/{r['checks']['photos']}",
            f"{r['checks']['measured_rows_complete_and_laid_out']}/{r['checks']['photos']}",
            r["checks"]["orphan_chunks"],
            r["checks"]["quota_counters_match_rows"],
            r["checks"]["quota_site"],
            r["checks"]["quota_site_expected"],
            f"{r['checks']['quota_tool']['exit']}: {r['checks']['quota_tool']['output']}",
            len(r["checks"]["server_error_lines"]),
            # Uvicorn re-raises the harness's SIGTERM after a clean shutdown.
            "/".join("SIGTERM" if code == -15 else str(code)
                     for code in (r["api_exit"]["setup"], r["api_exit"]["measure"])),
        ] for r in results],
    ))

    print("\n## Database and server probes\n")
    print(table(
        ["scenario", "PG active max", "PG idle in tx max", "PG lock waits max",
         "lock-wait samples by statement", "pool overflow max", "pool waits",
         "threads busy / waiting", "rejected by"],
        [[
            r["scenario"],
            r["database"]["pg_active_max"],
            r["database"]["pg_idle_in_transaction_max"],
            r["database"]["pg_lock_waits_max"],
            "; ".join(f"{q.strip()} ×{n}" for q, n in
                      r["database"].get("pg_lock_wait_samples_by_query", {}).items()) or "—",
            r["database"]["pool_overflow_max"],
            r["database"]["pool_waits"],
            f"{r['server']['threads_busy_max']} / {r['server']['threads_waiting_max']}",
            r["server"]["rejected_by"] or "—",
        ] for r in results],
    ))


if __name__ == "__main__":
    main(sys.argv[1])
