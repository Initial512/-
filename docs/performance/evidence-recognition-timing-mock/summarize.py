"""Join the two log streams by operation ID and check the server request ID."""

from collections import Counter
import json
from math import ceil
from pathlib import Path
import sys

directory = Path(sys.argv[1])
optimized = sys.argv[2:] == ["optimized"]
manifest = json.loads((directory / "mock-responses.json").read_text())


def events(name):
    return [json.loads(line) for line in (directory / name).read_text().splitlines()]


def matching(events, phase):
    return [event for event in events if event["phase"] == phase]


def first(events, phase, time="at_ms"):
    return min(matching(events, phase), key=lambda e: e[time], default={})


def segment(start, end, missing_start, missing_end, scale=1):
    if start is None or end is None:
        return {
            "ms": None,
            "missing_reason": missing_start if start is None else missing_end,
        }
    if end < start:
        return {"ms": None, "missing_reason": "clock_skew_or_commit_observation_race"}
    return {"ms": (end - start) / scale, "missing_reason": None}


server = events("server.jsonl")
client = events("client.jsonl")
requests = {}
attempts = []
scenario_by_operation = {v["operationId"]: k for k, v in manifest.items()}
for scenario, response in manifest.items():
    operation = response["operationId"]
    enqueues = [
        e for e in matching(server, "enqueued") if e["operation_id"] == operation
    ]
    if not enqueues:
        (rejection,) = [
            e
            for e in matching(server, "submit_rejected")
            if e["operation_id"] == operation
        ]
        assert response["submitStatus"] == rejection["http"]["status"] == 429
        assert (
            response["submit"]["error"]["code"]
            == rejection["error_code"]
            == "rate_limited"
        )
        assert response["submit"]["request_id"] == rejection["http_trace_id"]
        assert rejection["request_id"] is None and response["terminal"] is None
        assert (
            rejection["asserted_queue_rows"]
            == rejection["asserted_provider_calls"]
            == 0
        )
        assert rejection["asserted_worker_claimed"] is False
        requests[scenario] = {
            "operation_id": operation,
            "request_id": None,
            "request_id_missing_reason": "submit_rejected_before_enqueue",
            "worker_claim_count": 0,
            "terminal_state": None,
            "queue": {"ms": None, "missing_reason": "request_not_enqueued"},
            "provider": {"ms": None, "missing_reason": "worker_not_claimed"},
            "poll": {"ms": None, "missing_reason": "terminal_not_created"},
        }
        continue
    (enqueue,) = enqueues
    request_id = enqueue["request_id"]
    assert (
        request_id
        == response["submit"]["request_id"]
        == response["terminal"]["request_id"]
    )
    trace = [e for e in server if e["request_id"] == request_id]
    read = first(trace, "terminal_read")
    if read:
        assert all(
            e["operation_id"] == operation for e in matching(trace, "terminal_read")
        )
    commits = [
        e
        for e in trace
        if not read
        or (e.get("state") == read["state"] and e.get("fence") == read["fence"])
    ]
    commit = first(commits, "terminal_committed")
    claim = first(trace, "claimed")
    provider = first(trace, "provider", "started_ns")
    provider_reason = provider.get("missing_reason") or (
        "cancelled_before_provider"
        if read.get("state") == "cancelled"
        else "provider_event_missing"
    )
    requests[scenario] = {
        "operation_id": operation,
        "request_id": request_id,
        "worker_claim_count": len(matching(trace, "claimed")),
        "terminal_state": read.get("state"),
        "queue": segment(
            enqueue.get("at_ms"), claim.get("at_ms"), "enqueue_missing", "claim_missing"
        ),
        "provider": segment(
            None if provider.get("missing_reason") else provider.get("started_ns"),
            provider.get("returned_ns"),
            provider_reason,
            "provider_return_missing",
            1_000_000,
        ),
        "poll": segment(
            commit.get("at_ms"),
            read.get("at_ms"),
            "terminal_commit_missing",
            "terminal_read_missing",
        ),
    }

for start in matching(client, "attempt"):
    attempt = start["attemptId"]
    trace = [e for e in client if e["attemptId"] == attempt]
    operation = start["operationId"]
    scenario = scenario_by_operation[operation]
    request_id = requests[scenario]["request_id"]
    assert all(e["operationId"] == operation for e in trace)
    assert all(
        e["jobId"] == start["jobId"] == operation
        for e in trace
        if e["event"] == "recognition.timing"
    )
    ids = {e["requestId"] for e in matching(trace, "request_id")}
    queries = matching(trace, "terminal_query")
    if request_id is None:
        assert not ids and not queries
        (http_calls,) = matching(trace, "http_calls")
        assert http_calls["requests"] == [{"method": "POST", "operationId": operation}]
        query = {"missingReason": "terminal_get_not_sent"}
    else:
        assert ids == {request_id}, (operation, ids, request_id)
        (query,) = queries
        assert query["requestId"] == request_id
    rtt = segment(
        query.get("fetchStartedAt"),
        query.get("responseAt"),
        query["missingReason"],
        query["missingReason"],
    )
    assert rtt["ms"] == query.get("roundTripMs")
    progress = matching(trace, "progress_frame")
    result = matching(trace, "result_frame")
    ended = matching(trace, "outcome")
    persisted = matching(trace, "persisted")
    assert len(progress) <= 1 and len(result) + len(ended) == 1
    frame = segment(
        progress[0]["at"] if progress else None,
        result[0]["at"] if result else None,
        "progress_frame_unobserved",
        "result_frame_unobserved",
    )
    status = ended[0]["outcome"] if ended else "succeeded"
    if result:
        assert frame["ms"] == result[0]["elapsedMs"]
    if request_id is None:
        assert progress and status == "failed"
        assert ended[0]["httpStatus"] == 429 and ended[0]["reason"] == "rate_limited"
        assert progress[0]["at"] < ended[0]["at"] and not persisted
    if status == "left_page":
        (reopened,) = matching(trace, "reopened_result")
        assert reopened["localJobState"] == "completed"
        assert (
            progress[0]["at"]
            < ended[0]["at"]
            < query["responseAt"]
            <= persisted[0]["at"]
            < reopened["at"]
        )
        assert (
            ended[0]["reason"]
            == {
                "left_back": "back",
                "left_home": "return_home",
                "left_hardware": "back",
            }[scenario]
        )
        if scenario == "left_hardware":
            (back_press,) = matching(trace, "hardwareBackPress")
            assert (
                back_press["handled"] is True and back_press["returnedTo"] == "records"
            )
            assert back_press["at"] == ended[0]["at"]
            assert back_press["requests"] == [
                {"method": method, "operationId": operation}
                for method in ("POST", "GET")
            ]
            assert query["fetchStartedAt"] <= back_press["at"] < query["responseAt"]
            assert reopened["visibleFoodName"] == "水饺"
        assert not result and not matching(trace, "legacy_summary")
        frame["missing_reason"] = "left_page_before_result_frame"
    if status not in {"cancelled", "left_page"} and (
        not progress or status == "missing" or (status == "succeeded" and not result)
    ):
        classification = "missing"
    else:
        classification = status
    eligible = classification in {"succeeded", "failed", "timeout"}
    within_3000_ms = (
        classification == "succeeded" and frame["ms"] <= 3000 if eligible else None
    )
    attempts.append(
        {
            "scenario": scenario,
            "job_id": start["jobId"],
            "attempt_id": attempt,
            "source": start["source"],
            "operation_id": operation,
            "client_request_id": query.get("requestId"),
            "server_request_id": request_id,
            "id_match": True if request_id is not None else None,
            "request_id_missing_reason": requests[scenario].get(
                "request_id_missing_reason"
            ),
            "included_in_3s_denominator": eligible,
            "within_3000_ms": within_3000_ms,
            "outcome": classification,
            "outcome_at_ms": ended[0]["at"] if ended else None,
            "outcome_reason": ended[0]["reason"] if ended else frame["missing_reason"],
            "progress_frame_at_ms": progress[0]["at"] if progress else None,
            "result_frame_at_ms": result[0]["at"] if result else None,
            "terminal_response_at_ms": query.get("responseAt"),
            "persisted_at_ms": persisted[0]["at"] if persisted else None,
            "persisted_to_result": segment(
                persisted[0]["at"] if persisted else None,
                result[0]["at"] if result else None,
                "persisted_unobserved",
                "left_page_before_result_frame"
                if status == "left_page"
                else "result_frame_unobserved",
            ),
            "progress_to_result": frame,
            "terminal_query_rtt": rtt,
        }
    )

assert len(requests) == 13 and len(attempts) == 14
assert len({row["attempt_id"] for row in attempts}) == len(attempts)
unique_server_requests = sum(row["request_id"] is not None for row in requests.values())
assert unique_server_requests == 12
assert Counter(row["scenario"] for row in attempts) == Counter(
    {key: 2 if key == "retry" else 1 for key in requests}
)
values = sorted(
    row["progress_to_result"]["ms"] for row in attempts if row["outcome"] == "succeeded"
)
outcomes = Counter(row["outcome"] for row in attempts)
denominator = sum(row["included_in_3s_denominator"] for row in attempts)
passed = sum(row["within_3000_ms"] is True for row in attempts)
expected_before = [2700, 2800, 3000, 3001, 3200]
assert values == (
    [value - 25 for value in expected_before] if optimized else expected_before
)
assert denominator == 9 and passed == (4 if optimized else 3)
assert outcomes["cancelled"] == outcomes["missing"] == outcomes["timeout"] == 1
assert outcomes["failed"] == 3 and outcomes["left_page"] == 3

metrics = {
    "attempts": len(attempts),
    "unique_server_requests": unique_server_requests,
    "submissions_without_enqueue": len(requests) - unique_server_requests,
    "outcomes": dict(outcomes),
    "within_3000_ms": {
        "numerator": passed,
        "denominator": denominator,
        "rate": passed / denominator,
        "included_outcomes": {
            key: outcomes[key] for key in ("succeeded", "failed", "timeout")
        },
        "excluded_outcomes": {
            key: outcomes[key] for key in ("cancelled", "left_page", "missing")
        },
    },
    "successful_paired_frames": {
        "n": len(values),
        "sample_ms": values,
        "method": "nearest_rank",
        "p50_ms": values[ceil(len(values) * 0.50) - 1],
        "p95_ms": values[ceil(len(values) * 0.95) - 1],
    },
    "segments": {
        name: {
            "n": sum(row[name]["ms"] is not None for row in requests.values()),
            "denominator": unique_server_requests,
        }
        for name in ("queue", "provider", "poll")
    },
    "terminal_query_rtt": {
        "n": sum(row["terminal_query_rtt"]["ms"] is not None for row in attempts),
        "denominator": len(attempts),
    },
}

(directory / "joined.json").write_text(
    json.dumps({"requests": requests, "attempts": attempts}, indent=2) + "\n"
)
(directory / "metrics.json").write_text(json.dumps(metrics, indent=2) + "\n")
