"""Compare archived or fresh P2-5 measurements with the eight reference snapshots."""

import json
from pathlib import Path
import sys

ARCHIVE = Path(__file__).resolve().parent


def load_rows(path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]


def snapshots(rows):
    result = {
        (row["case"], row["tasks"]): row["accounting"]
        for row in rows
        if "accounting" in row
    }
    assert len(result) == 8, len(result)
    return result


def assert_candidate_counts(rows):
    by_case = {(row["case"], row["tasks"]): row for row in rows}
    for case, calls, statements in (
        ("delete_user_content", 17, 810),
        ("quarantine_restored", 21, 813),
        ("quarantine_restored_real_ticking", 23, 815),
    ):
        row = by_case[(case, 200)]
        assert (row["calls"], row["statements"]) == (calls, statements), row
    assert by_case[("quarantine_restored_real_ticking", 200)]["window_reads"] == 1


reference = snapshots(load_rows(ARCHIVE / "normalized-accounting.jsonl"))
for revision in ("6dc806c", "9d9a7d5", "823c91b"):
    assert snapshots(load_rows(ARCHIVE / "original" / f"{revision}.jsonl")) == reference
    print(revision, "8 accounting snapshots match")

historical = load_rows(ARCHIVE / "original" / "real-price-ticking.jsonl")
assert [(row["calls"], row["statements"], row["window_reads"]) for row in historical] == [
    (1808, 2008, 200),
    (23, 815, 1),
    (23, 815, 1),
]

for filename in sys.argv[1:]:
    path = Path(filename)
    rows = load_rows(path)
    assert snapshots(rows) == reference, path
    assert_candidate_counts(rows)
    print(path, "8 snapshots match; 17 / 21 / 23 calls; 1 window read")
