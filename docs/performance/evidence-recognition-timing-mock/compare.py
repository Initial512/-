"""Check the client change against the same replayed server request and delays."""

import json
from pathlib import Path
import sys

root = Path(sys.argv[1])


def read(variant, name):
    return json.loads((root / variant / name).read_text())


before, after = (read(variant, "joined.json") for variant in ("before", "after"))
assert before["requests"] == after["requests"]
costs = [
    json.loads(line)
    for line in (root / "before" / "detail-count-reads.jsonl").read_text().splitlines()
]
assert not (root / "after" / "detail-count-reads.jsonl").read_text().strip()


def by_attempt(joined):
    return {(row["operation_id"], row["source"]): row for row in joined["attempts"]}


baseline = by_attempt(before)
optimized = by_attempt(after)
assert baseline.keys() == optimized.keys()
pairs = []
for key, old in baseline.items():
    new = optimized[key]
    assert old["client_request_id"] == new["client_request_id"]
    assert old["outcome"] == new["outcome"]
    assert old["terminal_query_rtt"] == new["terminal_query_rtt"]
    if old["outcome"] != "succeeded":
        continue
    assert old["terminal_response_at_ms"] - old["progress_frame_at_ms"] == (
        new["terminal_response_at_ms"] - new["progress_frame_at_ms"]
    )
    assert old["persisted_at_ms"] - old["progress_frame_at_ms"] == (
        new["persisted_at_ms"] - new["progress_frame_at_ms"]
    )
    (observed_count,) = [
        cost for cost in costs if cost["attemptId"] == old["attempt_id"]
    ]
    start, end = (row["progress_to_result"]["ms"] for row in (old, new))
    saved = start - end
    assert saved == observed_count["injectedMs"] == 25
    assert old["persisted_to_result"]["ms"] == 25
    assert new["persisted_to_result"]["ms"] == 0
    pairs.append(
        {
            "scenario": old["scenario"],
            "request_id": old["server_request_id"],
            "before_ms": start,
            "after_ms": end,
            "saved_ms": saved,
        }
    )

assert len(pairs) == 5
result = {
    "injected_client_count_ms": 25,
    "before": read("before", "metrics.json"),
    "after": read("after", "metrics.json"),
    "paired_successes": pairs,
}
(root / "comparison.json").write_text(json.dumps(result, indent=2) + "\n")
