# C 组 P2 修复核验：重复 `--run-id` 资源隔离与严格内存证据校验

基于 `codex/acceptance-photo-container-capacity` 的 `5fd97b230aca375f8b03bc2df9b8ece32392a836` 修复两项 P2 并执行隔离回归：

1. **重复 `--run-id` 资源隔离**：`scripts/run_acceptance.py` 每次执行生成不可覆盖的唯一所有权标识 `invocation_id`（`qingshi.acceptance.invocation_id=<uuid>`）；PostgreSQL 卷名包含 `invocation_id[:8]` 并在创建后核验所有权标签；清理与残留核验严格限定为本次执行追踪的 ID 及 `qingshi.acceptance.invocation_id=<inv>`，绝不按用户传入的 `--run-id` 跨执行删除资源。
2. **严格内存证据校验**：取消缺失字段默认 0 或默认 `536870912` 的兜底逻辑。每个场景（`single-*`、`resume-*`）及四并发每一轮都必须有正整数的 `sample_count` 和 `peak_memory_current_bytes`；`memory.events`（及轮次增量）必须为非空字典且显式包含非负整数键 `max`、`oom`、`oom_kill`；`cgroup_limits["memory.max"]` 与 `host_config["Memory"]` 必须严格等于 `536870912`（512 MiB）。任何缺失、为零或上限不符均保留已采集 JSON、写入 `verdict.json`（含场景与原因码）并以非零退出。

原有 `raw/` 全部 12 个文件未作任何改动，SHA-256 与基线提交 `80f9e8b305d97c2e56dc868333e405b656862728` 逐字节一致（见 [raw-sha256-verify.log](raw-sha256-verify.log)）。

---

## 1. 重复 `--run-id` 实时隔离回归（隔离 Linux 容器）

在隔离 Linux Docker 主机上，第一轮使用 `--run-id dup-id-reg-01` 启动并保持运行（容器、网络、显式 PG 卷均处于活跃状态），期间使用**相同的 `--run-id dup-id-reg-01`** 启动第二轮：

| 执行轮次 | `--run-id` | 独立 `invocation_id` | 期望 / 实测退出码 | PG 卷 / 网络 / 容器核对 | 证据 |
| --- | --- | --- | --- | --- | --- |
| 第一轮 (`run1-primary`) | `dup-id-reg-01` | `f977569e04134ef28f9c0798181a6648` | `0` / **`0`** | 第二轮失败退出瞬间，第一轮 PG 容器 `539422b858ae`（Running）、网络 `e33623af1159`、PG 卷 `qingshi-photo-cap-dup-id-reg-01-f977569e-pgdata` **全部完好保留**；随后第一轮跑完 `single-common` + 2 轮 `burst-c4`（2/2 四并发确认）并以退出码 `0` 完成自清理 | [verdict.json](duplicate-runid/run1-primary/verdict.json) · [cleanup.json](duplicate-runid/run1-primary/cleanup.json) · [cli.log](duplicate-runid/run1-primary/cli.log) |
| 第二轮 (`run2-duplicate-id`) | `dup-id-reg-01` | `03bb621b0e80403ca46c14f509dc383a` | `1` / **`1`** | 第二轮先创建自身 PG 卷 `qingshi-photo-cap-dup-id-reg-01-03bb621b-pgdata`，随后在 `docker network create qingshi-photo-cap-dup-id-reg-01-net` 触发网络重名启动失败；写入 `verdict.json`（`runtime_exception`, `missing_scenario_result`），清理**仅回收第二轮已创建的 PG 卷**（`cleanup.ok=true`、`inspect` 不存在、`remaining_labeled_*=[]`），未触碰第一轮任何资源 | [verdict.json](duplicate-runid/run2-duplicate-id/verdict.json) · [cleanup.json](duplicate-runid/run2-duplicate-id/cleanup.json) · [cli.log](duplicate-runid/run2-duplicate-id/cli.log) |

**主机收尾核对**：回归前后主机 Docker 卷总数均为 `9`；`label=qingshi.acceptance.owner=photo-container-capacity` 的容器/网络/卷均为 `[]`；生产容器 `qingshi-hk-*` 全程未触碰（`Up 47 hours (healthy)`）。汇总：[duplicate-runid-summary.json](duplicate-runid/duplicate-runid-summary.json) · [driver.log](duplicate-runid/driver.log)。

---

## 2. 内存证据严格校验受控回归（`--evaluate-dir`）

| 用例 | 受控输入 | 期望 / 实测退出码 | `verdict.passed` | 失败场景 | 失败原因码 | 证据 |
| --- | --- | --- | --- | --- | --- | --- |
| `mem-pass-original-raw` | 原 `raw/` 完整合格副本 | `0` / **`0`** | `true` | `[]` | `[]` | [verdict.json](memory-evidence/mem-pass-original-raw/verdict.json) · [cli.log](memory-evidence/mem-pass-original-raw/cli.log) |
| `mem-fail-sample-missing` | 删除 `single-nearcap-c1` 与 `burst` 第 3 轮 `memory_window` | `1` / **`1`** | `false` | `single-nearcap-c1`, `burst-nearcap-c4-run1` | `memory_samples_missing` | [verdict.json](memory-evidence/mem-fail-sample-missing/verdict.json) · [cli.log](memory-evidence/mem-fail-sample-missing/cli.log) |
| `mem-fail-sample-zero` | `single-common-c1` 与 `burst` 第 5 轮 `sample_count=0`、`peak_memory_current_bytes=0` | `1` / **`1`** | `false` | `single-common-c1`, `burst-nearcap-c4-run1` | `memory_samples_missing_or_zero`, `memory_peak_missing_or_zero` | [verdict.json](memory-evidence/mem-fail-sample-zero/verdict.json) · [cli.log](memory-evidence/mem-fail-sample-zero/cli.log) |
| `mem-fail-events-empty` | `single-nearcap-c1` 与 `burst` 第 2 轮 `memory.events={}`（含增量 `{}`） | `1` / **`1`** | `false` | `single-nearcap-c1`, `burst-nearcap-c4-run1` | `memory_events_missing_or_empty` | [verdict.json](memory-evidence/mem-fail-events-empty/verdict.json) · [cli.log](memory-evidence/mem-fail-events-empty/cli.log) |
| `mem-fail-event-key-missing` | `resume-verify-c1` 缺 `oom_kill`，`burst` 第 4 轮缺 `max` 与增量 `oom` | `1` / **`1`** | `false` | `resume-verify-c1`, `burst-nearcap-c4-run1` | `memory_event_key_missing` | [verdict.json](memory-evidence/mem-fail-event-key-missing/verdict.json) · [cli.log](memory-evidence/mem-fail-event-key-missing/cli.log) |
| `mem-fail-limit-missing` | `single-common-c1` 缺 `memory.max`，`burst` 设为 `"max"` | `1` / **`1`** | `false` | `single-common-c1`, `burst-nearcap-c4-run1` | `memory_limit_missing_or_invalid` | [verdict.json](memory-evidence/mem-fail-limit-missing/verdict.json) · [cli.log](memory-evidence/mem-fail-limit-missing/cli.log) |
| `mem-fail-limit-1024mib` | `burst` `memory.max="1073741824"`、`HostConfig.Memory=1073741824`（1024 MiB） | `1` / **`1`** | `false` | `burst-nearcap-c4-run1` | `memory_limit_mismatch`, `host_memory_limit_mismatch` | [verdict.json](memory-evidence/mem-fail-limit-1024mib/verdict.json) · [cli.log](memory-evidence/mem-fail-limit-1024mib/cli.log) |

汇总：[memory-evidence-summary.json](memory-evidence/memory-evidence-summary.json)。

---

## 3. 实跑命令

```bash
# 1. 内存证据严格校验受控回归
python3 docs/performance/evidence-acceptance-photo-container-capacity/verification/p2-memory-and-runid-regressions/run_memory_evidence_regressions.py \
  --evidence-dir docs/performance/evidence-acceptance-photo-container-capacity \
  --out-dir docs/performance/evidence-acceptance-photo-container-capacity/verification/p2-memory-and-runid-regressions/memory-evidence

# 2. 隔离 Linux 容器重复 --run-id 实时隔离回归
python3 /tmp/qingshi-photo-cap-p2-20261202/probe/run_duplicate_runid_regression.py \
  --workdir /tmp/qingshi-photo-cap-p2-20261202 \
  --script /tmp/qingshi-photo-cap-p2-20261202/probe/run_acceptance.py \
  --image qingshi-photo-cap-api:36d010245574 \
  --source-sha 36d01024557434654e94f769a81913b6a5a5429c \
  --out-dir /tmp/qingshi-photo-cap-p2-20261202/dup-out
```
