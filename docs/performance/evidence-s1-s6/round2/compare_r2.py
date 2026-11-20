"""Round-2 (T0 remediation) comparison: base (pre-batch-3) vs option 1 vs option 2 (chosen).
Same script (scripts/perf_s1_s6.py), same isolated PG, 2 runs each."""
import json, os
here = os.path.dirname(os.path.abspath(__file__))
V = ("base", "round1", "optA", "optB")
runs = {k: [json.load(open(os.path.join(here, f"{k}-{i}.json"))) for i in (1, 2)] for k in V}
def g(k, path):
    out = []
    for r in runs[k]:
        v = r
        try:
            for p in path: v = v[p]
        except (KeyError, TypeError):
            v = None
        out.append(v)
    return out
def f(vals, nd=1):
    return " / ".join("-" if v is None else f"{v:.{nd}f}" for v in vals)
def line(label, path, nd=1):
    print(f"{label} | " + " | ".join(f(g(k, path), nd) for k in V))
print("metric | base (run1 / run2) | round1 as reviewed | option1: INSERT after locked checks | option2: lock-free precheck (chosen)")
for s in ("refused_stopped_1MB", "refused_stopped_near_max", "refused_rate_1MB", "refused_rate_near_max", "accepted_1MB", "accepted_near_max"):
    line(f"WAL bytes/req {s}", ["refused", s, "wal_bytes_per_req"], 0)
for s in ("refused_stopped_1MB", "refused_stopped_near_max", "refused_rate_1MB", "refused_rate_near_max"):
    for m in ("p50_ms", "lock_hold_p50_ms", "sql_p50"):
        line(f"{s} enqueue {m}", ["ops", s, "enqueue", m])
for s in ("seq_350KB", "seq_1MB", "seq_near_max", "dup_op_1MB", "mixed_20u_1w", "mixed_20u_2w"):
    for m in ("p50_ms", "p95_ms", "lock_wait_p95_ms", "lock_hold_p50_ms", "lock_hold_p95_ms", "sql_p50"):
        line(f"{s} enqueue {m}", ["ops", s, "enqueue", m])
for s in ("seq_350KB", "seq_1MB", "seq_near_max"):
    for m in ("p50_ms", "lock_hold_p50_ms", "sql_p50"):
        line(f"{s} dispatch {m}", ["ops", s, "dispatch", m])
for s in ("mixed_20u_1w", "mixed_20u_2w"):
    for m in ("submit_per_s", "completed_per_s"):
        line(f"{s} {m}", ["throughput", s, m], 2)
for s in ("seq_1MB",):
    for op in ("check_dispatch", "claim", "finish"):
        line(f"{s} {op} sql_p50", ["ops", s, op, "sql_p50"])
