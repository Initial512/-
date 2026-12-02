# C 组复跑脚本收尾与清理回归核验

基于 `codex/acceptance-photo-container-capacity` 的 `80f9e8b305d97c2e56dc868333e405b656862728` 收尾 `scripts/run_acceptance.py`：
1. 按全部通过标准评估并落盘 `verdict.json`，失败或中途异常先保留已采集原始 JSON 与具体失败原因，再清理并以非零退出。
2. 移除按固定前缀遍历删除的逻辑；为每轮生成唯一 `run_id` 与所有权标签（`qingshi.acceptance.run_id=<run_id>`），显式创建/追踪/回收并核对本轮容器、网络与 PostgreSQL 数据卷，写入 `cleanup.json`；清理失败时保留资源标识与错误日志并以非零退出。

原有 `raw/` 全部 12 个文件未作任何改动，SHA-256 与基线提交 `80f9e8b305d97c2e56dc868333e405b656862728` 逐字节一致。

---

## 1. 受控输入 CLI 回归（`scripts/run_acceptance.py --evaluate-dir`）

在隔离副本上运行 `run_controlled_eval_regressions.py`，逐项验证正常通过以及重叠不足、摘要/分块不符、配额失败与 HTTP 5xx / OOM / 重启 / 续传偏移 / 孤立块等全部故障分支：

| 用例 | 注入或输入 | 期望退出码 | 实测退出码 | `verdict.passed` | 记录的失败原因码 | 证据保留 |
| --- | --- | ---: | ---: | --- | --- | --- |
| `eval-normal-raw` | 原 `raw/` 无改动副本（`--min-confirmed-rounds 5`） | `0` | **`0`** | `true` | `[]` | [verdict.json](controlled-eval/eval-normal-raw/verdict.json) · [cli.log](controlled-eval/eval-normal-raw/cli.log) |
| `eval-fail-overlap` | 将前 4 轮改为 `max_concurrent_validate_jpeg=3`、`confirmed_4_way_overlap=false`（仅 4 < 5 轮） | `1` | **`1`** | `false` | `insufficient_confirmed_4_way_overlap` | [verdict.json](controlled-eval/eval-fail-overlap/verdict.json) · [cli.log](controlled-eval/eval-fail-overlap/cli.log) |
| `eval-fail-digest` | `single-nearcap-c1` `download_sha256_match=5/6`、`resume-verify-c1` `rows_complete_and_laid_out=10/11` | `1` | **`1`** | `false` | `download_digest_mismatch`, `chunk_layout_or_verification_failed` | [verdict.json](controlled-eval/eval-fail-digest/verdict.json) · [cli.log](controlled-eval/eval-fail-digest/cli.log) |
| `eval-fail-quota` | `quota_tool.exit=1`、`quota_counters_match_rows=false`、`quota_site.pending_bytes=196608` | `1` | **`1`** | `false` | `quota_tool_failed`, `quota_counters_mismatch`, `quota_site_pending_nonzero_or_missing` | [verdict.json](controlled-eval/eval-fail-quota/verdict.json) · [cli.log](controlled-eval/eval-fail-quota/cli.log) |
| `eval-fail-http-oom-restart-resume-orphan` | HTTP 500、`memory_events_delta.oom_kill=1`、`OOMKilled=true`、`RestartCount=1`、`orphan_chunks=2`、`resume_offset_ok=false` | `1` | **`1`** | `false` | `abnormal_http_status`, `final_chunk_failed`, `memory_event_oom_kill`, `container_oom_killed`, `container_restarted`, `orphan_chunks_detected`, `resume_offset_mismatch` | [verdict.json](controlled-eval/eval-fail-http-oom-restart-resume-orphan/verdict.json) · [cli.log](controlled-eval/eval-fail-http-oom-restart-resume-orphan/cli.log) |

汇总文件：[controlled-eval-summary.json](controlled-eval/controlled-eval-summary.json)。

---

## 2. 隔离 Linux 容器与 PostgreSQL 数据卷清理回归

在隔离 Linux Docker 主机（`qingshiji-hk`）基于 `36d01024557434654e94f769a81913b6a5a5429c` 构建 `qingshi-photo-cap-api:36d010245574` 执行 `run_container_regressions.py`。全程预先挂起一组**刻意共享 `qingshi-photo-cap-` 名称前缀但使用不同 `run_id=peer-sentinel-20261202`** 的同行哨兵资源（容器 `qingshi-photo-cap-peer-sentinel-db`、网络 `qingshi-photo-cap-peer-sentinel-net`、卷 `qingshi-photo-cap-peer-sentinel-pgdata`），验证每轮只回收自身资源且不触碰同行资源：

| 用例 | `run_id` | 期望 / 实测退出码 | `verdict.passed` | `cleanup.ok` | 本轮显式 PG 卷及回收核对 | 同行哨兵资源 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `live-normal-pass` | `reg-normal-01` | `0` / **`0`** | `true`（2/2 轮 4 并发确认） | `true` | `qingshi-photo-cap-reg-normal-01-pgdata` 已回收（`inspect` 不存在、标签查询为空） | 完好且持续运行 | [verdict.json](live-container/live-normal-pass/verdict.json) · [cleanup.json](live-container/live-normal-pass/cleanup.json) · [cli.log](live-container/live-normal-pass/cli.log) |
| `live-fail-overlap` | `reg-fail-overlap-01` | `1` / **`1`** | `false`（`insufficient_confirmed_4_way_overlap`，1 < 2 轮） | `true` | `qingshi-photo-cap-reg-fail-overlap-01-pgdata` 已回收；原始 `burst-nearcap-c4-run1.json` 保留 | 完好且持续运行 | [verdict.json](live-container/live-fail-overlap/verdict.json) · [cleanup.json](live-container/live-fail-overlap/cleanup.json) · [cli.log](live-container/live-fail-overlap/cli.log) |
| `live-fail-midrun-abort` | `reg-fail-midrun-01` | `1` / **`1`** | `false`（`missing_scenario_result`, `runtime_exception`） | `true` | `qingshi-photo-cap-reg-fail-midrun-01-pgdata` 已回收；已完成的 `single-common-c1.json` 保留 | 完好且持续运行 | [verdict.json](live-container/live-fail-midrun-abort/verdict.json) · [cleanup.json](live-container/live-fail-midrun-abort/cleanup.json) · [cli.log](live-container/live-fail-midrun-abort/cli.log) |
| `live-fail-cleanup-busy-volume` | `reg-fail-cleanup-01` | `1` / **`1`** | `true`（单场景验收通过） | `false` | 外部锁定容器占用卷，真实触发 Docker `volume is in use`；`cleanup.json` 与 `stderr` 保留卷名及 daemon 报错并退出 `1`；测试驱动随后解锁并手工回收确认无残留 | 完好且持续运行 | [verdict.json](live-container/live-fail-cleanup-busy-volume/verdict.json) · [cleanup.json](live-container/live-fail-cleanup-busy-volume/cleanup.json) · [cli.log](live-container/live-fail-cleanup-busy-volume/cli.log) |

**PostgreSQL 卷与全局残留核对**：
- 回归前主机 Docker 卷总数：`9`；回归并清理哨兵资源后主机 Docker 卷总数：**`9`**（零匿名卷或具名卷泄漏）。
- `docker ps -a / network ls / volume ls --filter label=qingshi.acceptance.owner=photo-container-capacity` 均为空 `[]`。
- 生产容器 `qingshi-hk-*` 全程未触碰，保持 `Up 47 hours (healthy)`。

汇总文件：[container-regressions-summary.json](live-container/container-regressions-summary.json) · [driver.log](live-container/driver.log)。

---

## 3. 实跑命令

```bash
# 1. 受控输入 CLI 回归
python3 docs/performance/evidence-acceptance-photo-container-capacity/verification/followup-regressions/run_controlled_eval_regressions.py \
  --evidence-dir docs/performance/evidence-acceptance-photo-container-capacity \
  --out-dir docs/performance/evidence-acceptance-photo-container-capacity/verification/followup-regressions/controlled-eval

# 2. 隔离 Linux 容器正常/故障/清理回归（在隔离目录与固定 36d010245574 镜像上运行）
python3 /tmp/qingshi-photo-cap-reg-20261202/probe/run_container_regressions.py \
  --workdir /tmp/qingshi-photo-cap-reg-20261202 \
  --script /tmp/qingshi-photo-cap-reg-20261202/probe/run_acceptance.py \
  --image qingshi-photo-cap-api:36d010245574 \
  --source-sha 36d01024557434654e94f769a81913b6a5a5429c \
  --out-dir /tmp/qingshi-photo-cap-reg-20261202/reg-out
```
