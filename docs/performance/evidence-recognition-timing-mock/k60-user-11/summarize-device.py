"""Pair device events by attempt, then join the USB Mock by operation and request."""

import json
from collections import Counter
from math import ceil
from pathlib import Path
import sys

evidence = Path(sys.argv[1])


def jsonl(path):
    rows = []
    for line in path.read_text().splitlines():
        if line.startswith("{"):
            rows.append(json.loads(line))
    return rows


def phase(rows, name):
    return [row for row in rows if row.get("phase") == name]


def only(rows, name):
    (match,) = phase(rows, name)
    return match


def optional(rows, name):
    matches = phase(rows, name)
    assert len(matches) <= 1, (name, matches)
    return matches[0] if matches else {}


raw = jsonl(evidence / "device-events.jsonl")
server = jsonl(evidence / "mock-server.log")
actions = jsonl(evidence / "device-actions.jsonl")
video = {
    row["label"]: row
    for row in json.loads((evidence / "video-page-order.json").read_text())
}
assert not [
    row
    for row in raw
    if row["tag"] == "invalid_json" and "legacy_summary" not in row["line"]
]
timing = [row for row in raw if row["tag"] == "FRAME_DIAG_TIMING"]
fixture = [row for row in raw if row["tag"] == "FRAME_DIAG_FIXTURE"]
mock = [row for row in server if row.get("event") == "k60.mock"]
expected_sha = "b2bcbf78899cc82031d4d0a7858336cc93949f8dc00e0f0ad50fe4df82a57c26"
wire_sha = "174080259d433a5e004be1a362c1c6a92230ad181d01b85efc1682705e4664e1"
attempts = []

for start in phase(timing, "attempt"):
    attempt, operation = start["attemptId"], start["operationId"]
    assert operation == start["jobId"]
    trace = [row for row in timing if row["attemptId"] == attempt]
    assert all(
        row["operationId"] == operation and row["jobId"] == operation for row in trace
    )
    (source,) = [row for row in fixture if row["operationId"] == operation]
    assert source["fixtureSha256"] == expected_sha
    assert source["source"] == {"camera": "camera", "album": "library"}[start["source"]]
    host = [row for row in mock if row.get("operation_id") == operation]
    submission = only(host, "submit")
    assert submission["jpeg_sha256"] == wire_sha
    label, request = submission["label"], submission["request_id"]
    mode = submission["mode"]
    pilot = label == "hardware-back"
    page_check = [sample["state"] for sample in video[label]["observed_pages"]]
    progress = optional(trace, "progress_frame")
    result = optional(trace, "result_frame")
    outcome = optional(trace, "outcome")
    terminal = optional(trace, "terminal_query")
    persisted = optional(trace, "persisted")
    gets = phase(host, "get_received")
    assert not [row for row in host if row.get("request_id") != request]
    enqueue = claim = provider = committed = read = {}
    if request is None:
        assert mode == "rate" and submission["status"] == 429
        assert only(host, "rejected_before_enqueue")["queue_rows"] == 0
        assert (
            not gets
            and not phase(host, "worker_returned")
            and not terminal
            and not phase(trace, "request_id")
        )
        assert not [
            row for row in phase(server, "enqueued") if row["operation_id"] == operation
        ]
        assert (
            outcome["outcome"] == "failed"
            and outcome["reason"] == "rate_limited"
            and outcome["httpStatus"] == 429
        )
        queue_ms = provider_ms = poll_ms = None
    else:
        assert submission["status"] == 202
        (enqueue,) = [
            row for row in phase(server, "enqueued") if row["operation_id"] == operation
        ]
        assert enqueue["request_id"] == request
        assert {row["requestId"] for row in phase(trace, "request_id")} == {request}
        assert (pilot and not terminal) or terminal["requestId"] == request
        worker = only(host, "worker_returned")
        assert worker["settled"] is True and worker["fake_calls"] == 1
        request_events = [
            row
            for row in server
            if row.get("event") == "recognition.timing" and row["request_id"] == request
        ]
        claim, provider, committed = (
            only(request_events, name)
            for name in ("claimed", "provider", "terminal_committed")
        )
        read = min(
            phase(request_events, "terminal_read"),
            key=lambda e: e["at_ms"],
            default={},
        )
        if read:
            assert read["operation_id"] == operation
            assert read["state"] == committed["state"]
        else:
            assert pilot and not terminal
        if terminal:
            assert terminal["state"] == committed["state"]
            assert (
                terminal["responseAt"] - terminal["fetchStartedAt"]
                == terminal["roundTripMs"]
                >= 0
            )
        queue_ms = claim["at_ms"] - enqueue["at_ms"]
        provider_ms = (provider["returned_ns"] - provider["started_ns"]) / 1e6
        poll_ms = read["at_ms"] - committed["at_ms"] if read else None
        assert queue_ms >= 0 and provider_ms >= 0
        assert poll_ms is None or poll_ms >= 0
    if mode == "back":
        assert outcome["outcome"] == "left_page" and outcome["reason"] == "back"
        assert not result and not phase(trace, "legacy_summary")
        assert progress["at"] < outcome["at"]
        local = [row for row in actions if row["label"] == label]
        back = only(local, "hardware_back_sent")
        assert back["operationId"] == operation
        assert "result" not in page_check
        assert page_check.index("progress") < page_check.index("records")
        if pilot:
            # Preserve the automation rehearsal. A UI locator delayed the first
            # release past the held GET deadline, so it is not the passing check.
            assert phase(host, "gate_expired")
        else:
            assert (
                progress["at"]
                < terminal["fetchStartedAt"]
                < outcome["at"]
                < terminal["responseAt"]
                <= persisted["at"]
            )
            assert (
                only(host, "get_held")["at_ms"]
                <= back["host_wall_ms"]
                < only(host, "release")["at_ms"]
            )
            assert len(gets) == 1
            assert only(local, "returned_to_records")["operationId"] == operation
            assert any(row.get("page") == "reopened" for row in phase(local, "visible"))
            assert page_check.index("records") < page_check.index("reopened")

    if outcome.get("outcome") in ("left_page", "cancelled"):
        kind = outcome["outcome"]
    elif progress and result:
        kind = "succeeded"
    elif progress and outcome.get("outcome") in ("failed", "timeout"):
        kind = outcome["outcome"]
    else:
        kind = "missing_frame"
    duration = result["at"] - progress["at"] if kind == "succeeded" else None
    if duration is not None:
        assert duration == result["elapsedMs"] and duration >= 0
        assert terminal["responseAt"] <= persisted["at"] <= result["at"]
        assert page_check.index("progress") < page_check.index("result")
    elif kind in ("failed", "timeout"):
        assert progress["at"] < outcome["at"]
        assert page_check.index("progress") < page_check.index("failure")
        if mode == "timeout":
            assert kind == "timeout" and outcome["reason"] == "provider_timeout"

    included = kind in ("succeeded", "failed", "timeout")
    attempts.append(
        {
            "label": label,
            "mock_mode": mode,
            "source": start["source"],
            "run_role": "driver_rehearsal" if pilot else "acceptance",
            "attempt_id": attempt,
            "operation_id": operation,
            "meal_id": source["mealId"],
            "client_request_id": next(
                (row["requestId"] for row in phase(trace, "request_id")), None
            ),
            "mock_request_id": request,
            "request_id_matches": True if request else None,
            "submit_http_status": submission["status"],
            "submit_http_trace_id": submission["http_trace_id"],
            "status_get_count": len(gets),
            "client_terminal_query_event_count": len(phase(trace, "terminal_query")),
            "input_fixture_sha256": expected_sha,
            "classification": kind,
            "outcome_reason": outcome.get("reason"),
            "progress_frame_ms": progress.get("at"),
            "result_frame_ms": result.get("at"),
            "outcome_at_ms": outcome.get("at"),
            "persisted_at_ms": persisted.get("at"),
            "progress_to_result_ms": duration,
            "included_in_denominator": included,
            "within_3000_ms": duration is not None and duration <= 3000
            if included
            else None,
            "queue_ms": queue_ms,
            "provider_ms": provider_ms,
            "poll_wait_ms": poll_ms,
            "terminal_get_rtt_ms": terminal.get("roundTripMs"),
            "terminal_get_started_mono_ms": terminal.get("fetchStartedAt"),
            "terminal_get_response_mono_ms": terminal.get("responseAt"),
            "server_timestamps": {
                "enqueued_epoch_ms": enqueue.get("at_ms"),
                "claimed_epoch_ms": claim.get("at_ms"),
                "provider_started_mono_ns": provider.get("started_ns"),
                "provider_returned_mono_ns": provider.get("returned_ns"),
                "terminal_committed_epoch_ms": committed.get("at_ms"),
                "first_terminal_read_epoch_ms": read.get("at_ms"),
            },
            "missing_reasons": {
                **(
                    {
                        "request_id": "submit_rejected_before_enqueue",
                        "queue": "not_enqueued",
                        "provider": "worker_not_claimed",
                        "poll_wait": "no_terminal_record",
                        "terminal_get_rtt": "terminal_get_not_sent",
                    }
                    if request is None
                    else {}
                ),
                **(
                    {"poll_wait": "held_get_expired"}
                    if pilot and poll_ms is None
                    else {}
                ),
                **(
                    {"terminal_get_rtt": "held_get_expired"}
                    if pilot and not terminal
                    else {}
                ),
                **(
                    {"result_frame": "left_page_before_result_frame"}
                    if kind == "left_page"
                    else {}
                ),
                **(
                    {"result_frame": "failed_before_result_frame"}
                    if kind in ("failed", "timeout")
                    else {}
                ),
            },
            "recording": video[label]["recording"],
        }
    )

assert len({row["attempt_id"] for row in attempts}) == len(attempts)
assert Counter(
    row["label"] for row in attempts if row["run_role"] == "acceptance"
) == Counter(
    {
        "camera-fast": 1,
        "camera-slow": 1,
        "album-fast": 1,
        "album-slow": 1,
        "hardware-back-verified": 1,
        "rate-limited": 1,
        "provider-timeout": 1,
    }
)
samples = sorted(
    row["progress_to_result_ms"]
    for row in attempts
    if row["classification"] == "succeeded"
)
included = sum(row["included_in_denominator"] for row in attempts)
passed = sum(row["within_3000_ms"] is True for row in attempts)
counts = Counter(row["classification"] for row in attempts)
stats = {
    "attempts": len(attempts),
    "rehearsals": sum(row["run_role"] == "driver_rehearsal" for row in attempts),
    "3s": {
        "passed": passed,
        "denominator": included,
        "fraction": passed / included,
        "included": {key: counts[key] for key in ("succeeded", "failed", "timeout")},
        "excluded": {
            key: counts[key] for key in ("left_page", "cancelled", "missing_frame")
        },
    },
    "paired_success": {
        "n": len(samples),
        "samples_ms": samples,
        "p50_ms": samples[ceil(len(samples) * 0.50) - 1],
        "p95_ms": samples[ceil(len(samples) * 0.95) - 1],
        "method": "nearest_rank",
    },
}
for name, content in (("paired-attempts", attempts), ("metrics", stats)):
    (evidence / f"{name}.json").write_text(
        json.dumps(content, ensure_ascii=False, indent=2) + "\n"
    )
print(json.dumps(stats, ensure_ascii=False, indent=2))
