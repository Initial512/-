import json, statistics, sys
runs = {k: [json.load(open(f"./{k}-{i}.json")) for i in (1, 2)] for k in ("before", "after")}
def g(k, path):
    vals = []
    for r in runs[k]:
        v = r
        for p in path: v = v[p]
        vals.append(v)
    return vals
def f(vals, nd=1):
    return " / ".join(f"{v:.{nd}f}" for v in vals)
print("images", runs["before"][0]["images"])
scen = ["seq_350KB", "seq_1MB", "seq_near_max", "dup_op_1MB", "heartbeat", "mixed_20u_1w", "mixed_20u_2w"]
for s in scen:
    for op in ("enqueue", "claim", "dispatch", "check_dispatch", "heartbeat", "finish"):
        try:
            b = runs["before"][0]["ops"][s][op]
        except KeyError:
            continue
        row = [s, op, str(b["n"])]
        for metric in ("p50_ms", "p95_ms", "lock_wait_p95_ms", "lock_hold_p50_ms", "lock_hold_p95_ms", "sql_p50"):
            row.append(f(g("before", ["ops", s, op, metric])) + " → " + f(g("after", ["ops", s, op, metric])))
        row.append(str(runs["before"][0]["ops"][s][op]["lock_mode"]) + "→" + str(runs["after"][0]["ops"][s][op]["lock_mode"]))
        print(" | ".join(row))
print()
for s in ("mixed_20u_1w", "mixed_20u_2w"):
    for m in ("submit_per_s", "completed_per_s", "end_to_end_wall_s"):
        print(s, m, f(g("before", ["throughput", s, m]), 2), "→", f(g("after", ["throughput", s, m]), 2))
for m in ("enqueue_peak_mib", "worker_run_one_peak_mib"):
    print("mem", m, f(g("before", ["memory_near_max", m]), 2), "→", f(g("after", ["memory_near_max", m]), 2))
for size in ("350KB", "1MB", "near_max"):
    for m in ("ingress_pydantic_validate", "digest_json_sha256", "vault_seal", "vault_open", "synthetic_bound_json", "prepare_body", "encode_body"):
        print("cpu", size, m, f(g("before", ["cpu_probe_ms", size, m]), 2), "→", f(g("after", ["cpu_probe_ms", size, m]), 2))
