"""Run bounded TLS request waves and collect time-aligned PostgreSQL samples."""

import concurrent.futures
import json
import subprocess
import threading
import time

PG_SAMPLE_SQL = """
SELECT (extract(epoch from statement_timestamp()) * 1000000)::bigint,
       count(*), count(*) FILTER (WHERE state = 'active'),
       count(*) FILTER (WHERE state = 'idle'),
       count(*) FILTER (WHERE wait_event_type = 'Lock'),
       (extract(epoch from clock_timestamp()) * 1000000)::bigint
FROM pg_stat_activity
WHERE datname = current_database() AND backend_type = 'client backend' AND pid <> pg_backend_pid();
""".replace("\n", " ").strip()


def run_window(seconds, run_number, make_request, sampler_cmd, recorder, output_dir):
    samples, requests = [], []
    stop = threading.Event()
    ready = threading.Event()
    proc = subprocess.Popen(
        sampler_cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        text=True, bufsize=1,
    )

    def sample_pg():
        while not stop.is_set():
            proc.stdin.write(PG_SAMPLE_SQL + "\n")
            proc.stdin.flush()
            before_us, total, active, idle, lock_waiting, after_us = map(
                int, proc.stdout.readline().split("|")
            )
            samples.append({
                "query_started_ns": before_us * 1000,
                "sampled_ns": after_us * 1000,
                "total": total, "active": active, "idle": idle, "lock_waiting": lock_waiting,
            })
            ready.set()
            stop.wait(0.010)

    with concurrent.futures.ThreadPoolExecutor(max_workers=13) as workers:
        sampler = workers.submit(sample_pg)

        def timed_request(index):
            tag = str(run_number * 10000 + index)
            started_ns = time.time_ns()
            status, body, headers = make_request(tag)
            return {
                "request_tag": tag, "started_ns": started_ns, "ended_ns": time.time_ns(),
                "status": status, "error_code": (body or {}).get("error", {}).get("code"),
                "retry_after": headers.get("retry-after"), "request_id": headers.get("x-request-id"),
            }

        window = {}
        try:
            if not ready.wait(timeout=5):
                if sampler.done():
                    sampler.result()
                raise RuntimeError("PostgreSQL sampler did not produce a startup sample")
            deadline = time.monotonic() + seconds
            window["started_ns"] = time.time_ns()
            index = 0
            while time.monotonic() < deadline:
                wave_started = time.monotonic()
                requests.extend(workers.map(timed_request, range(index, index + 12)))
                index += 12
                time.sleep(max(0, min(deadline, wave_started + 0.20) - time.monotonic()))
        finally:
            window.update(ended_ns=time.time_ns(), requests=requests)
            stop.set()
            try:
                sampler.result(timeout=5)
            finally:
                if not sampler.done():
                    proc.kill()
                proc.stdin.close()
                proc.stdin = None
                _, stderr = proc.communicate(timeout=5)
                recorder.commands.append({
                    "label": f"step4.pg_sampler_{run_number}",
                    "command": " ".join(sampler_cmd) + " < persistent SQL: " + PG_SAMPLE_SQL,
                    "exit_code": proc.returncode, "stdout": f"{len(samples)} samples archived",
                    "stderr": recorder.sanitize(stderr),
                })
                write_json(output_dir / f"load-window-{run_number}.json", window)
                write_json(output_dir / f"pg-samples-{run_number}.json", samples)
    assert proc.returncode == 0, proc.returncode
    return window, samples


def write_json(path, record):
    path.write_text(json.dumps(record, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def assess(window, pg_samples, probe):
    """A sample counts only inside a matching application's request interval."""
    requests = {row["request_tag"]: row for row in window["requests"]}
    app_intervals = {}
    for row in probe:
        if row["event"] == "asgi_request" and row["request_tag"] in requests:
            request = requests[row["request_tag"]]
            tag = row["request_tag"]
            assert tag not in app_intervals, tag
            assert row["request_id"] == request["request_id"], tag
            assert window["started_ns"] <= request["started_ns"] <= row["started_ns"] <= row["ts_ns"], tag
            assert row["ts_ns"] <= request["ended_ns"] <= window["ended_ns"], tag
            app_intervals[tag] = (row["started_ns"], row["ts_ns"])
    assert app_intervals.keys() == requests.keys(), (len(app_intervals), len(requests))

    def overlap(start, end):
        return {tag for tag, (left, right) in app_intervals.items() if left <= start <= end <= right}

    pool_rows = []
    pool_overlap = set()
    for row in probe:
        if row["event"] in {"pool_sample", "pool_checkout", "pool_checkin"}:
            tags = overlap(row["ts_ns"], row["ts_ns"])
            if tags:
                pool_rows.append(row)
                pool_overlap.update(tags)

    pg_rows = []
    pg_overlap = set()
    for row in pg_samples:
        tags = overlap(row["query_started_ns"], row["sampled_ns"])
        if tags:
            pg_rows.append(row)
            pg_overlap.update(tags)

    acquires = [row for row in probe if row["event"] == "pool_acquire"
                and row["request_tag"] in app_intervals]
    for row in acquires:
        left, right = app_intervals[row["request_tag"]]
        assert left <= row["started_ns"] <= row["ts_ns"] <= right, row
    durations_ns = sorted(row["duration_ns"] for row in acquires)
    status_counts = {str(status): sum(row["status"] == status for row in requests.values())
                     for status in sorted({row["status"] for row in requests.values()})}
    assert set(status_counts) <= {"200", "429"}, status_counts
    rejects = [row for row in requests.values() if row["status"] == 429]
    assert all(row["retry_after"] == "5" and row["error_code"] == "rate_limited" for row in rejects)
    shared = sorted(pg_overlap & pool_overlap)
    return {
        "status_counts": status_counts, "retry_after_5_count": len(rejects),
        "matched_asgi_intervals": len(app_intervals), "both_layers_overlap_request_tags": shared,
        "pool": {
            "interval_samples_overlapping": sum(row["event"] == "pool_sample" for row in pool_rows),
            "borrow_events_overlapping": sum(row["event"] == "pool_checkout" for row in pool_rows),
            "peak_checked_out": max((row["checked_out"] for row in pool_rows), default=None),
            "acquires": len(acquires), "pool_timeouts": sum(row["outcome"] == "pool_timeout" for row in acquires),
            "other_errors": sum(row["outcome"] not in {"ok", "pool_timeout"} for row in acquires),
            "min_acquire_ns": min(durations_ns, default=None),
            "p50_acquire_ns": durations_ns[(len(durations_ns) - 1) // 2] if durations_ns else None,
            "max_acquire_ns": max(durations_ns, default=None),
        },
        "pg": {
            "raw_samples": len(pg_samples), "overlapping_samples": len(pg_rows),
            **{f"peak_{field}": max((row[field] for row in pg_rows), default=None)
               for field in ("total", "active", "idle", "lock_waiting")},
        },
    }
