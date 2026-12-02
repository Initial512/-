"""Recompute successful step 4 statistics from the archived client and server samples."""

import hashlib
import json
from pathlib import Path

from sample_load import assess


def main():
    root = Path(__file__).resolve().parent
    evidence = root / "server-attempt-b"
    summary = json.loads((evidence / "summary.json").read_text())
    assert summary["status"] == "PASSED"
    assert (evidence / "runner-exit.txt").read_text().strip() == "exit_code=0"

    for line in (evidence / "executed-inputs.sha256").read_text().splitlines():
        expected, name = line.split()
        relative = Path(name)
        if relative.parent.name == "server-step4-followup":
            artifact = root / relative.name
        elif relative.parent.name == "server-step2-4":
            artifact = root.parent / relative
        else:
            artifact = root / "source" / relative
        assert hashlib.sha256(artifact.read_bytes()).hexdigest() == expected, artifact
    print("Executed input SHA-256 values match")

    probe = [json.loads(line) for line in (evidence / "pool-probe.jsonl").read_text().splitlines()]
    for expected in summary["load_windows"]:
        n = expected["attempt"]
        window = json.loads((evidence / f"load-window-{n}.json").read_text())
        pg = json.loads((evidence / f"pg-samples-{n}.json").read_text())
        actual = assess(window, pg, probe)
        actual.update(attempt=n, started_ns=window["started_ns"], ended_ns=window["ended_ns"])
        assert actual == expected, f"Window {n} statistics differ"
        print(json.dumps(actual, indent=2))

    commands = json.loads((evidence / "commands.json").read_text())
    assert all(row["exit_code"] == 0 for row in commands)
    labels = [row["label"] for row in commands]
    for action in ("step4.stop_api_before_worker", "cleanup.stop", "cleanup.down_v"):
        index = labels.index(action)
        assert labels[index - 4:index] == [
            "p1.verify_networks_label", "p1.verify_networks_name", "p1.verify_network_identity",
            "p1.verify_container_networks",
        ]
    assert summary["cleanup"]["db_inspect_output"] == "false|exited|0"
    assert summary["cleanup"]["work_dir_deleted"] and summary["host_preserved"]
    print(f"{len(commands)} successful commands and all three guarded lifecycle actions verified")


if __name__ == "__main__":
    main()
