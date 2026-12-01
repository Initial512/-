"""Print one table row per variant and scenario from measure_admission.py output."""

import json
import sys
from pathlib import Path


def accepted(outcomes):
    return sum(n for key, n in outcomes.items() if key[0] == "2")


def count(outcomes, prefix):
    return sum(n for key, n in outcomes.items() if key.startswith(prefix))


def main():
    out = Path(sys.argv[1])
    variants = sys.argv[2:]
    print(
        "variant | route egress n | ok/429/503/other | rejected_by | slow_ok"
        " | lat p50/p95/max ms | ok p95 ms | pool waits | wait p95/max ms | out"
        " | thr busy/wait"
        " | pg backends/active/lock"
    )
    for name in variants:
        data = json.loads((out / f"{name}.json").read_text())
        pool = data["pool"]
        print(
            f"# {name}: pool {pool['size']}+{pool['max_overflow']} "
            f"timeout {pool['timeout_s']}s, threads {data['threadpool_tokens']}, "
            f"settings {data['settings']}"
        )
        for r in data["results"]:
            o = r["outcomes"]
            ok, limited, unavailable = accepted(o), count(o, "429"), count(o, "503")
            other = r["requests"] - ok - limited - unavailable
            lat, wait = r["latency_ms"], r["pool_wait_ms"]
            print(
                f"{name} | {r['route']} {r['egress']} {r['concurrent']} | "
                f"{ok}/{limited}/{unavailable}/{other} | {r['rejected_by'] or '-'} | "
                f"{accepted(r['slow_outcomes']) if r['slow_outcomes'] else '-'} | "
                f"{lat['p50']}/{lat['p95']}/{lat['max']} | "
                f"{r['accepted_latency_ms']['p95']} | "
                f"{r['pool_waited_for_return']} | {wait['p95']}/{wait['max']} | "
                f"{r['max_checked_out']} | "
                f"{r['max_threads_busy']}/{r['max_threads_waiting']} | "
                f"{r['max_pg_backends']}/{r['max_pg_active']}/{r['max_pg_lock_waits']}"
            )


if __name__ == "__main__":
    main()
