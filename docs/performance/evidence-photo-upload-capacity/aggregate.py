"""Pool the repeated runs: one row per scenario over every run directory.

    python aggregate.py RUN_DIR [RUN_DIR ...] > aggregate.md

Percentiles pool every photo or request of all runs (nearest rank). Throughput
and peak memory are per run, shown as min–max. Counts are summed.
"""

import json
import math
import sys
from collections import defaultdict
from pathlib import Path

MIB = 2**20
ORDER = {"common": 0, "mib": 1, "nearcap": 2}


def rank(values, q):
    ordered = sorted(values)
    return round(ordered[max(0, math.ceil(q * len(ordered)) - 1)], 1) if ordered else None


def pq(values):
    return "—" if not values else f"{rank(values, 0.5)} / {rank(values, 0.95)}"


def span(values, fmt="{:.1f}"):
    values = [v for v in values if v is not None]
    if not values:
        return "—"
    low, high = min(values), max(values)
    return fmt.format(low) if low == high else f"{fmt.format(low)}–{fmt.format(high)}"


def table(header, rows):
    out = ["| " + " | ".join(header) + " |", "|" + "---|" * len(header)]
    out += ["| " + " | ".join(str(c) for c in row) + " |" for row in rows]
    return "\n".join(out)


def load(dirs):
    runs = defaultdict(list)
    for directory in dirs:
        for path in sorted(Path(directory).glob("*.json")):
            if path.name == "settings.json":
                continue
            result = json.loads(path.read_text())
            runs[result["scenario"]].append(result)
    return sorted(
        runs.items(),
        key=lambda item: (item[1][0]["flow"], item[1][0]["accounts"],
                          ORDER[item[1][0]["size"]], item[1][0]["uploaders"]),
    )


def column(result, table_name, field):
    fields = result["raw"][f"{table_name}_fields"]
    index = fields.index(field)
    return [row[index] for row in result["raw"][table_name + "s"]], fields


def photos(result):
    fields = result["raw"]["photo_fields"]
    return [dict(zip(fields, row)) for row in result["raw"]["photos"]]


def requests(result):
    fields = result["raw"]["request_fields"]
    return [dict(zip(fields, row)) for row in result["raw"]["requests"]]


def checks_pass(r):
    c = r["checks"]
    return (
        c["download_sha256_match"] == c["verify_confirmed"]
        == c["measured_rows_complete_and_laid_out"] == c["photos"]
        and c["orphan_chunks"] == 0 and c["quota_counters_match_rows"]
        and c["quota_site"] == c["quota_site_expected"] and c["quota_tool"]["exit"] == 0
        and not c["server_error_lines"] and not r["failed"]
        and all(row["photos"] == row["offset_as_expected"] for row in r["resume"].values())
    )


def main(dirs):
    scenarios = load(dirs)
    print("# Photo upload capacity, pooled over runs\n")
    print(f"Runs: {', '.join(Path(d).name for d in dirs)}. "
          "Percentiles pool all runs (nearest rank); per-run figures as min–max.\n")

    rows = []
    for name, results in scenarios:
        ps = [p for r in results for p in photos(r)]
        done = [p for p in ps if p["complete"]]
        rejected = sum(sum(r["retry_after"].values()) for r in results)
        values = sorted({k for r in results for k in r["retry_after"]})
        rows.append([
            name,
            len(results),
            f"{len(done)}/{len(ps)}",
            f"{sum(p['rejected_429'] == 0 for p in done)}/{len(done)}",
            f"{rejected}" + (f" ({', '.join(v + ' s' for v in values)})" if values else ""),
            f"{sum(p['requests'] for p in ps) / len(ps):.2f} / {max(p['requests'] for p in ps)}",
            pq([p["active_ms"] for p in done]),
            pq([p["active_ms"] for p in done if p["rejected_429"] == 0]),
            span([r["throughput"]["photos_per_s"] for r in results], "{:.2f}"),
            span([r["throughput"]["mib_per_s"] for r in results]),
            span([r["server"]["cpu_ms_per_photo"] for r in results], "{:.0f}"),
            span([r["loadavg"]["before"][0] for r in results]),
        ])
    print("## Success, 429, round trips, upload time, throughput\n")
    print(table(
        ["scenario", "runs", "photos ok", "ok without 429", "429 (Retry-After)",
         "round trips mean / max", "upload ms p50 / p95", "… without 429",
         "photos/s", "MiB/s", "API CPU ms/photo", "host load 1m"],
        rows,
    ))

    rows = []
    for name, results in scenarios:
        rs = [q for r in results for q in requests(r)]
        ok = lambda kind: [q["ms"] for q in rs if q["kind"] == kind and q["status"] == 200]
        rows.append([
            name,
            pq(ok("probe")), pq(ok("first")), pq(ok("middle")), pq(ok("final")),
            pq([q["ms"] for q in rs if q["status"] == 429]),
        ])
    print("\n## Request time by kind, client side (ms p50 / p95, 200 only; 429 separately)\n")
    print(table(["scenario", "probe", "first chunk", "middle chunk",
                 "final chunk (validates)", "429"], rows))

    rows = []
    for name, results in scenarios:
        m = [r["memory"] for r in results]
        d = [r["database"] for r in results]
        s = [r["server"] for r in results]
        rows.append([
            name,
            span([x["api_pid_rss_ready"] / MIB for x in m]),
            span([x["api_pid_rss_before_window"] / MIB for x in m]),
            span([x["api_pid_rss_peak"] / MIB for x in m]),
            span([x["api_pid_footprint_peak"] / MIB for x in m]),
            max(x["photo_inflight_max"] for x in s),
            max(x["photo_account_inflight_max"] for x in s),
            max(x["pg_client_backends_max"] for x in d),
            max(x["pg_active_max"] for x in d),
            max(x["pool_checked_out_max"] for x in d),
            sum(x["pool_waits"] for x in d),
            max(x["threads_busy_max"] for x in s),
        ])
    print("\n## Memory (API process, MiB) and connections, per run min–max or max\n")
    print(table(
        ["scenario", "RSS ready", "RSS before window", "RSS peak", "footprint peak",
         "photo in flight", "same-account in flight", "PG backends", "PG active",
         "pool out", "pool waits", "threads busy"],
        rows,
    ))

    rows = []
    for name, results in scenarios:
        if results[0]["flow"] != "resume":
            continue
        by = defaultdict(lambda: [0, 0, 0, set()])
        for r in results:
            for kind, row in r["resume"].items():
                by[kind][0] += row["photos"]
                by[kind][1] += row["offset_as_expected"]
                by[kind][2] += row["probe_429"]
                by[kind][3].update(row["observed_offsets"])
        for kind, (n, good, probe_429, offsets) in sorted(by.items()):
            rows.append([name, kind, n, good, probe_429, ", ".join(sorted(offsets, key=int))])
    print("\n## Resume offsets (all runs)\n")
    print(table(["scenario", "interruption", "photos", "offset as expected",
                 "resume probe 429", "observed offsets"], rows))

    rows = []
    for name, results in scenarios:
        rows.append([
            name,
            f"{sum(checks_pass(r) for r in results)}/{len(results)}",
            sum(r["checks"]["download_sha256_match"] for r in results),
            sum(r["checks"]["verify_confirmed"] for r in results),
            sum(r["checks"]["measured_rows_complete_and_laid_out"] for r in results),
            sum(r["checks"]["photos"] for r in results),
            sum(r["checks"]["orphan_chunks"] for r in results),
            sum(r["checks"]["quota_counters_match_rows"] for r in results),
            sum(r["checks"]["quota_site"] == r["checks"]["quota_site_expected"]
                for r in results),
            sorted({r["checks"]["quota_tool"]["output"] for r in results}),
            sum(len(r["checks"]["server_error_lines"]) for r in results),
        ])
    print("\n## Checks (all runs)\n")
    print("A run passes when every photo restores with the fixture SHA-256, /photos/verify "
          "confirms it, its row is complete with the expected chunk layout, no chunk is "
          "orphaned, the quota counters equal the row aggregates, the site counter equals "
          "(photos, bytes, 0 pending), ops/photo_quota_check.py exits 0, the API logs no "
          "error, no photo failed and every resume offset was as expected.\n")
    print(table(["scenario", "runs all checks pass", "download SHA-256 match",
                 "verify confirmed", "rows complete", "photos", "orphan chunks",
                 "quota = rows (runs)", "site quota = expected (runs)",
                 "ops/photo_quota_check.py", "API error lines"], rows))


if __name__ == "__main__":
    main(sys.argv[1:])
