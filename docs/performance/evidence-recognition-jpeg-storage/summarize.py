"""Fold one run.sh output directory into summary.json and summary.md."""

import json
import statistics
import sys
from pathlib import Path


def load(path):
    return json.loads(path.read_text())


def median(values):
    return statistics.median(values) if values else None


def main(out):
    results = out / "results"
    manifest = load(out / "images" / "manifest.json")
    labels = [m["label"] for m in manifest]
    raw = {m["label"]: m["bytes"] for m in manifest}
    runs = {}
    for path in sorted(results.glob("timing-*.json")):
        _, db, version, _ = path.stem.split("-")
        runs.setdefault((db, version), []).append(load(path))
    summary = {"images": manifest, "storage": {}, "timing": {}, "memory": {}}
    for (db, version), items in runs.items():
        first = items[0]["per_image"]
        summary["storage"].setdefault(db, {})[version] = {
            label: {
                "body": first[label]["body_stored_bytes"],
                "image": first[label]["image_stored_bytes"],
                "total": first[label]["body_stored_bytes"][0]
                + first[label]["image_stored_bytes"][0],
            }
            for label in labels
        }
        if db == "pg":
            summary["storage"].setdefault("pg_relation", {})[version] = [
                (i["relation_bytes_after"] - i["relation_bytes_before"], i["tasks"])
                for i in items
            ]
        summary["timing"].setdefault(db, {})[version] = {
            label: {
                key: median([v for i in items for v in i["per_image"][label][key]])
                for key in ("enqueue_ms", "dispatch_ms", "prepare_ms")
            }
            | {"samples": sum(len(i["per_image"][label]["enqueue_ms"]) for i in items)}
            for label in labels
        }
        summary["timing"][db][version]["upstream"] = {
            label: sorted({s for i in items for s in i["per_image"][label]["upstream_sha256"]})
            for label in labels
        }
    for path in sorted(results.glob("tracemalloc-*.json")):
        version = path.stem.split("-")[-1]
        summary["memory"].setdefault("tracemalloc", {})[version] = load(path)["per_image"]
    for path in sorted(results.glob("rss-*.json")):
        item = load(path)
        version = path.stem.split("-")[1]
        summary["memory"].setdefault("rss_delta", {}).setdefault(version, {}).setdefault(
            item["label"], {}
        )[item["op"]] = max(0, item["after"] - item["before"])
    (out / "summary.json").write_text(json.dumps(summary, indent=1) + "\n")

    def mib(value):
        return f"{value / 2**20:.2f}"

    lines = []
    s = summary["storage"]
    lines.append("| 图片 | 原始字节 | 旧版 PG 落库 | 新版 PG 落库 | 新/旧 | 新/原始 | 旧版 SQLite | 新版 SQLite |")
    lines.append("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |")
    for label in labels:
        old, new = s["pg"]["old"][label]["total"], s["pg"]["new"][label]["total"]
        lines.append(
            f"| {label} | {raw[label]:,} | {old:,} | {new:,} | {new / old:.3f} |"
            f" {new / raw[label]:.4f} | {s['sqlite']['old'][label]['total']:,} |"
            f" {s['sqlite']['new'][label]['total']:,} |"
        )
    lines.append("")
    t = summary["timing"]["pg"]
    lines.append("| 图片 | 入队 旧 / 新 ms | 派发 旧 / 新 ms | 其中预读 旧 / 新 ms | 样本 |")
    lines.append("| --- | ---: | ---: | ---: | ---: |")
    for label in labels:
        o, n = t["old"][label], t["new"][label]
        lines.append(
            f"| {label} | {o['enqueue_ms']:.1f} / {n['enqueue_ms']:.1f} |"
            f" {o['dispatch_ms']:.1f} / {n['dispatch_ms']:.1f} |"
            f" {o['prepare_ms']:.1f} / {n['prepare_ms']:.1f} | {o['samples']} / {n['samples']} |"
        )
    lines.append("")
    m = summary["memory"]
    lines.append("| 图片 | 入队堆峰值 旧 / 新 MiB | 派发堆峰值 旧 / 新 MiB | 入队 RSS 增量 旧 / 新 MiB | 派发 RSS 增量 旧 / 新 MiB |")
    lines.append("| --- | ---: | ---: | ---: | ---: |")
    for label in labels:
        to, tn = m["tracemalloc"]["old"][label], m["tracemalloc"]["new"][label]
        ro, rn = m["rss_delta"]["old"][label], m["rss_delta"]["new"][label]
        lines.append(
            f"| {label} | {mib(to['enqueue_peak_bytes'])} / {mib(tn['enqueue_peak_bytes'])} |"
            f" {mib(to['dispatch_peak_bytes'])} / {mib(tn['dispatch_peak_bytes'])} |"
            f" {mib(ro['enqueue'])} / {mib(rn['enqueue'])} |"
            f" {mib(ro['dispatch'])} / {mib(rn['dispatch'])} |"
        )
    lines.append("")
    same = all(
        t["old"]["upstream"][label] == t["new"]["upstream"][label]
        and len(t["old"]["upstream"][label]) == 1
        for label in labels
    )
    lines.append(f"上游请求体 SHA-256 新旧逐图一致：{'是' if same else '否'}")
    (out / "summary.md").write_text("\n".join(lines) + "\n")
    print("\n".join(lines))
    return 0 if same else 1


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1])))
