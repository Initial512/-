# C 组 P2 修复核验：同 `--workdir` 文件隔离与四路重叠窗口内存采样校验

基于 `codex/acceptance-photo-container-capacity` 的 `c8949d6b606a9e4c851d709cd19643b1cc263045` 修复两项 P2 并执行隔离回归：

1. **同 `--run-id`、同 `--workdir` 文件隔离**：`scripts/run_acceptance.py` 为每次执行在 `<workdir>/runs/<run_id>-<invocation_id[:12]>/` 下创建独立运行目录，存放本次执行的 `secrets/content.key`、`secrets/health-content.key`、`dispatch/epoch` 与 `recipes/`，容器只挂载本轮运行目录，清理时只删除本次执行的运行目录与 `invocation_id` 归属的 Docker 资源。
2. **四路重叠窗口内有效 `memory.current` 样本校验**：`CgroupSampler` 与容器内 `serve_probe.py` 统一使用共享 Linux 内核 `CLOCK_MONOTONIC_ns`（`time.monotonic_ns()`），每轮四并发记录 `overlap_memory_window`（含窗口起止 `mono_ns` 及窗口内全部 2 ms 样本）；`evaluate_acceptance()` 强校验每一轮四并发重叠窗口内至少存在 1 条有效 `memory.current` 样本（兼容旧版 `raw/` 历史格式按同主机时钟核验），仅有窗口外样本时即使总样本数与峰值大于 0 也在 `verdict.json` 记录失败轮次和原因，保留已采集采样并以非零退出。

原有 `raw/` 全部 12 个文件未作任何改动，SHA-256 与基线提交 `80f9e8b305d97c2e56dc868333e405b656862728` 逐字节一致（见 [raw-sha256-verify.log](raw-sha256-verify.log)）。

---

## 1. 同 `--run-id` + 同 `--workdir` 并发隔离与实时重叠采样回归（隔离 Linux 容器）

共享 `--run-id dup-wd-reg-01` 与 `--workdir /tmp/qingshi-photo-cap-p2b-20261202`，仅输出目录不同：

| 执行轮次 | 独立 `invocation_id` | 独立运行目录 | 期望 / 实测退出码 | 核对结果 | 证据 |
| --- | --- | --- | --- | --- | --- |
| 第一轮 (`run1-primary`) | `368cd24976534627b27032eb1c163dba` | `.../runs/dup-wd-reg-01-368cd2497653` | `0` / **`0`** | 第二轮失败退出后，第一轮 3 个密钥/派发文件 SHA-256 前后 100% 一致，Docker 容器/网络/PG 卷全部完好；第一轮随后顺利完成并自清理（`cleanup.ok=true`） | [verdict.json](same-workdir-duplicate/run1-primary/verdict.json) · [cleanup.json](same-workdir-duplicate/run1-primary/cleanup.json) · [cli.log](same-workdir-duplicate/run1-primary/cli.log) |
| 第二轮 (`run2-same-workdir-same-runid`) | `b8d92c95be184137b8f83505f676c35a` | `.../runs/dup-wd-reg-01-b8d92c95be18` | `1` / **`1`** | 第二轮写入自身运行目录、创建自身 PG 卷 `qingshi-photo-cap-dup-wd-reg-01-b8d92c95-pgdata`，随后因网络重名启动失败；清理仅回收自身 PG 卷与自身运行目录（`cleanup.ok=true`），未触碰第一轮文件或 Docker 资源 | [verdict.json](same-workdir-duplicate/run2-same-workdir-same-runid/verdict.json) · [cleanup.json](same-workdir-duplicate/run2-same-workdir-same-runid/cleanup.json) · [cli.log](same-workdir-duplicate/run2-same-workdir-same-runid/cli.log) |

### 第一轮 3 个运行文件 SHA-256（第二轮执行前后完全一致）

| 文件（位于 `runs/dup-wd-reg-01-368cd2497653/`） | 第二轮前 SHA-256 | 第二轮后 SHA-256 | 一致 |
| --- | --- | --- | --- |
| `secrets/content.key` | `0213b53929573bd88e83a65aed041c67b5bdac185994332088e5676f37768cd7` | `0213b53929573bd88e83a65aed041c67b5bdac185994332088e5676f37768cd7` | 是 |
| `secrets/health-content.key` | `bf91742df86f7306cb62dc4b727d35e46ee556d9ad67a57f3e4399e8946b559f` | `bf91742df86f7306cb62dc4b727d35e46ee556d9ad67a57f3e4399e8946b559f` | 是 |
| `dispatch/epoch` | `32771451456a8f43c4177df944fecedb608ceb84daf360cc22c722bb19d417e1` | `32771451456a8f43c4177df944fecedb608ceb84daf360cc22c722bb19d417e1` | 是 |

### 第一轮实时 `CLOCK_MONOTONIC_ns` 四路重叠窗口内采样证据

来源：[run1-primary/burst-nearcap-c4-run1.json](same-workdir-duplicate/run1-primary/burst-nearcap-c4-run1.json)：

| 轮次 | 时钟口径 | 重叠时长 (ms) | 重叠窗口 `[start, end]` (`mono_ns`) | 窗口内首/末样本 (`mono_ns`) | 窗口内样本数 | 窗口内采样峰值 (MiB) |
| --- | --- | ---: | --- | --- | ---: | ---: |
| R1 | `CLOCK_MONOTONIC_ns` | 191.127 | `[1182976177152926, 1182976368279712]` | `[1182976179126643, 1182976367986876]` | **71** | 369.62 |
| R2 | `CLOCK_MONOTONIC_ns` | 237.505 | `[1182980948279319, 1182981185784799]` | `[1182980949377507, 1182981184300919]` | **95** | 371.65 |

主机核对：前后 Docker 卷总数均为 `9`，带 `photo-container-capacity` 标签的容器/网络/卷均为 `[]`，`qingshi-hk-*` 生产容器全程未触碰。汇总：[same-workdir-duplicate-summary.json](same-workdir-duplicate/same-workdir-duplicate-summary.json) · [driver.log](same-workdir-duplicate/driver.log)。

---

## 2. 重叠窗口内存采样受控回归（`--evaluate-dir`）

| 用例 | 受控输入 | 期望 / 实测退出码 | `verdict.passed` | 失败原因与保留采样 | 证据 |
| --- | --- | --- | --- | --- | --- |
| `overlap-pass-original-raw` | 原 `raw/` 完整合格副本（8/8 轮 `peak_snapshot` 落在重叠窗口内） | `0` / **`0`** | `true` | `[]` | [verdict.json](overlap-sampling/overlap-pass-original-raw/verdict.json) · [cli.log](overlap-sampling/overlap-pass-original-raw/cli.log) |
| `overlap-pass-monotonic-in-window` | `CLOCK_MONOTONIC_ns` 窗口内有效样本通过对照 | `0` / **`0`** | `true` | `[]` | [verdict.json](overlap-sampling/overlap-pass-monotonic-in-window/verdict.json) · [cli.log](overlap-sampling/overlap-pass-monotonic-in-window/cli.log) |
| `overlap-fail-stopped-before-overlap` | 第 3 轮采样在四路重叠前 50 ms 中断（窗口外仍有 1600 条样本与 210 MB 峰值，重叠窗口内 0 条） | `1` / **`1`** | `false` | `overlap_window_memory_samples_missing`（写明 `round=3`），保留已采集 JSON | [verdict.json](overlap-sampling/overlap-fail-stopped-before-overlap/verdict.json) · [cli.log](overlap-sampling/overlap-fail-stopped-before-overlap/cli.log) |
| `overlap-fail-only-outside-window-samples` | 第 6 轮仅有窗口外时间戳样本（窗口前 5 ms / 后 5 ms） | `1` / **`1`** | `false` | `overlap_window_memory_samples_missing`（写明 `round=6`），保留已采集 JSON | [verdict.json](overlap-sampling/overlap-fail-only-outside-window-samples/verdict.json) · [cli.log](overlap-sampling/overlap-fail-only-outside-window-samples/cli.log) |
| `overlap-fail-legacy-only-outside-window` | 旧格式第 2 轮 `peak_snapshot` 与 `tail_samples` 均落在窗口外（总样本 2139、峰值 > 0） | `1` / **`1`** | `false` | `overlap_window_memory_samples_missing`（写明 `round=2`），保留已采集 JSON | [verdict.json](overlap-sampling/overlap-fail-legacy-only-outside-window/verdict.json) · [cli.log](overlap-sampling/overlap-fail-legacy-only-outside-window/cli.log) |

汇总：[overlap-sampling-summary.json](overlap-sampling/overlap-sampling-summary.json)。

---

## 3. 实跑命令

```bash
# 1. 重叠窗口内存采样受控回归
python3 docs/performance/evidence-acceptance-photo-container-capacity/verification/p2-workdir-and-overlap-sampling/run_overlap_sampling_regressions.py \
  --evidence-dir docs/performance/evidence-acceptance-photo-container-capacity \
  --out-dir docs/performance/evidence-acceptance-photo-container-capacity/verification/p2-workdir-and-overlap-sampling/overlap-sampling

# 2. 同 --run-id + 同 --workdir 隔离及实时 CLOCK_MONOTONIC_ns 重叠窗口采样回归
python3 /tmp/qingshi-photo-cap-p2b-20261202/probe/run_same_workdir_duplicate_regression.py \
  --workdir /tmp/qingshi-photo-cap-p2b-20261202 \
  --script /tmp/qingshi-photo-cap-p2b-20261202/probe/run_acceptance.py \
  --image qingshi-photo-cap-api:36d010245574 \
  --source-sha 36d01024557434654e94f769a81913b6a5a5429c \
  --out-dir /tmp/qingshi-photo-cap-p2b-20261202/live-out
```
