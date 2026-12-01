# P2-10 识别慢速轮询上限 3s → 2s 实测证据

2026-12-01（北京时间）。分支 `perf/p2-10-recognition-polling`。

| 组 | 提交 | 慢速档（轮询开始 15s 后） |
|---|---|---|
| 基线 | `6dc806c6c590b93448c7a9d8016e59592a2d9228` | 同一状态重复时 2s → 3s 退避 |
| 候选 | `5e71954058ea7298d867700c50c6610d9dc7c252` | 固定 2s |

前 15s 快速档（500 / 750 / 1000ms 退避）、恢复轮询窗口、60s 超时与临近超时的 `finalLookup` 收尾两组相同。

- **环境**：macOS arm64，Node.js `v24.22.1`（四份 JSON 的 `node` 字段均为该值）。
- **方法**：`polling-bench.test.ts` 直接调用目标检出中的真实 `runPendingJobs`，用 `node:test` 的模拟计时器（`setTimeout` + `Date`）每步推进 250ms；网关桩在 POST 时返回 `queued`，GET 时若距 POST 已达设定完成时刻则返回 `succeeded`，否则返回 `queued`。「发现延迟」= 首次读到 `succeeded` 的 GET 时刻 − 设定完成时刻。
- **两种模式**：普通 Node（不设置 `QINGSHI_DISABLE_NODE_ASYNC_CONTEXT`）与 `QINGSHI_DISABLE_NODE_ASYNC_CONTEXT=1`。同组两种模式的 JSON 除 `label`、`asyncContextDisabled` 外逐字段一致。

## 文件

| 路径 | SHA-256 |
|---|---|
| `polling-bench.test.ts` | `99dbdf7a32c0e686a780be8d24c722db650f18d0d4b117ea4b355da674908009` |
| `runs/baseline-node.json` | `7032329a41100c882d145d8d0709f321432487597ba645997ef32ee33d8d8211` |
| `runs/baseline-noasync.json` | `3127a9734874bf2f0fe8bb0d1ff2a78a36815a63ea70fb1a641b194351cdf709` |
| `runs/candidate-node.json` | `eedadbd89f2010593fb00a92d8e9e99dfe190ce5aae2f0f6b0d3e94f75399c1d` |
| `runs/candidate-noasync.json` | `b23023f27a468b3209cd496add46cd5eb9dc9b726730530ff8d7ef8c7f1d1ebe` |

`runs/` 为原始输出，未改动。基线两份在 `6dc806c` 干净 detached 检出中运行；候选两份在提交 `5e71954` 之前的工作树中运行，当时 `health-ai-app/src` 与 `5e71954` 字节一致（`5e71954` 其余改动仅为测试文件，脚本不加载）。原始 `label` 字段不统一（`baseline-6dc806c` / `baseline` / `candidate`），核对时忽略该字段。

## 结果

### 慢速档均匀扫描

完成时刻从 15.25s 到 59.5s，每 250ms 一个，共 178 个样本。完成于 59.5s 的样本两组都在 60s 超时前读不到结果，因此**平均、p50、p95、最大发现延迟只统计各自 178 个样本中在超时前读到结果的 177 个**。

| 指标 | 基线 | 候选 |
|---|---|---|
| 样本 / 读到结果 | 178 / 177 | 178 / 177 |
| 平均发现延迟 | 1345ms | 870ms |
| p50 | 1250ms | 750ms |
| p95 | 2750ms | 1750ms |
| 最大 | 2750ms | 1750ms |
| 平均 GET 次数（177 个） | 24.11 | 27.44 |

### 持续排队满 60 秒

服务器始终返回 `queued`，直到 60s 超时（JSON 中的 `timeout`）：

| 指标 | 基线 | 候选 |
|---|---|---|
| POST | 1 | 1 |
| GET | 31 | 38 |
| 请求总数 | 32 | 39 |

### 指定完成时刻（JSON 中的 `named`）

| 完成时刻 | 基线发现于 / 延迟 / GET | 候选发现于 / 延迟 / GET |
|---|---|---|
| 1s | 1.25s / 250ms / 2 | 1.25s / 250ms / 2 |
| 10s | 10.25s / 250ms / 11 | 10.25s / 250ms / 11 |
| 15s | 15.25s / 250ms / 16 | 15.25s / 250ms / 16 |
| 18s | 20.25s / 2250ms / 18 | 19.25s / 1250ms / 18 |
| 21s | 23.25s / 2250ms / 19 | 21.25s / 250ms / 19 |
| 30s | 32.25s / 2250ms / 22 | 31.25s / 1250ms / 24 |
| 50s | 50.25s / 250ms / 28 | 51.25s / 1250ms / 34 |
| 59s | 59.25s / 250ms / 31 | 59.25s / 250ms / 38 |

单点延迟取决于轮询相位，个别点（如 20s、50s）候选更晚；比较以均匀扫描为准。完整 18 个点见 JSON。

## 复跑命令

从任一同时含两个 SHA 的克隆建立两个干净检出，并调用**同一份**归档脚本（本目录所在提交中的 `polling-bench.test.ts`）。两个 SHA 的 `health-ai-app/package.json` 与 `package-lock.json` 相同；下面复用已安装的 `node_modules`，也可在两个检出的 `health-ai-app` 内各自执行 `npm ci`。

```sh
REPO=/path/to/clone                                   # 已安装 health-ai-app/node_modules 的克隆
EVIDENCE=/path/to/evidence-checkout/docs/performance/evidence-p2-10-recognition-polling
WORK=/path/to/empty-dir                               # 新建空目录
OUT="$WORK/out"                                       # 独立输出目录，不写回 runs/
BASE_SHA=6dc806c6c590b93448c7a9d8016e59592a2d9228
CAND_SHA=5e71954058ea7298d867700c50c6610d9dc7c252

git -C "$REPO" worktree add --detach "$WORK/base" "$BASE_SHA"
git -C "$REPO" worktree add --detach "$WORK/cand" "$CAND_SHA"
ln -s "$REPO/health-ai-app/node_modules" "$WORK/base/health-ai-app/node_modules"
ln -s "$REPO/health-ai-app/node_modules" "$WORK/cand/health-ai-app/node_modules"
mkdir -p "$OUT"

NODE_ARGS="--import ./__tests__/helpers/externalNetworkGuard.cjs --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON"

# 基线：工作目录必须是检出内的 health-ai-app（--import 用相对路径加载网络护栏）
cd "$WORK/base/health-ai-app"
env -u QINGSHI_DISABLE_NODE_ASYNC_CONTEXT BENCH_ROOT="$PWD" BENCH_LABEL=baseline-6dc806c \
  BENCH_OUT="$OUT/baseline-node.json" node $=NODE_ARGS "$EVIDENCE/polling-bench.test.ts"
env QINGSHI_DISABLE_NODE_ASYNC_CONTEXT=1 BENCH_ROOT="$PWD" BENCH_LABEL=baseline-6dc806c \
  BENCH_OUT="$OUT/baseline-noasync.json" node $=NODE_ARGS "$EVIDENCE/polling-bench.test.ts"

# 候选
cd "$WORK/cand/health-ai-app"
env -u QINGSHI_DISABLE_NODE_ASYNC_CONTEXT BENCH_ROOT="$PWD" BENCH_LABEL=candidate-5e71954 \
  BENCH_OUT="$OUT/candidate-node.json" node $=NODE_ARGS "$EVIDENCE/polling-bench.test.ts"
env QINGSHI_DISABLE_NODE_ASYNC_CONTEXT=1 BENCH_ROOT="$PWD" BENCH_LABEL=candidate-5e71954 \
  BENCH_OUT="$OUT/candidate-noasync.json" node $=NODE_ARGS "$EVIDENCE/polling-bench.test.ts"
```

`$=NODE_ARGS` 为 zsh 写法；bash 下改为不加引号的 `$NODE_ARGS`。

核对复跑输出与原始 JSON（忽略 `label`）：

```sh
python3 - "$EVIDENCE/runs" "$OUT" <<'EOF'
import json, sys
raw, out = sys.argv[1:]
for name in ['baseline-node', 'baseline-noasync', 'candidate-node', 'candidate-noasync']:
    a, b = (json.load(open(f'{d}/{name}.json')) for d in (raw, out))
    a.pop('label'); b.pop('label')
    s, t = b['slowSweep'], b['timeout']
    print(name, 'MATCH' if a == b else 'DIFF', b['node'], b['asyncContextDisabled'],
          f"posts={t['posts']} gets={t['gets']} requests={t['requests']}",
          f"completed={s['completed']}/{s['samples']} mean={s['latencyMean']} p95={s['latencyP95']}")
EOF
```

清理：`git -C "$REPO" worktree remove "$WORK/base"`、`git -C "$REPO" worktree remove "$WORK/cand"`（先删除两处 `node_modules` 软链接）。

## 复跑记录（2026-12-01）

按上述命令在新建目录中复跑四组，`OUT` 独立于 `runs/`。两个检出 `git status --short` 均为空，`HEAD` 分别为 `6dc806c6c590b93448c7a9d8016e59592a2d9228` 和 `5e71954058ea7298d867700c50c6610d9dc7c252`；四组 `node:test` 均 `pass 1 / fail 0`。核对输出：

```text
baseline-node MATCH v24.22.1 False posts=1 gets=31 requests=32 completed=177/178 mean=1345 p95=2750
baseline-noasync MATCH v24.22.1 True posts=1 gets=31 requests=32 completed=177/178 mean=1345 p95=2750
candidate-node MATCH v24.22.1 False posts=1 gets=38 requests=39 completed=177/178 mean=870 p95=1750
candidate-noasync MATCH v24.22.1 True posts=1 gets=38 requests=39 completed=177/178 mean=870 p95=1750
```

`MATCH` 表示除 `label` 外，复跑 JSON 与 `runs/` 中原始 JSON 全部字段（`named`、`timeout` 含完整 GET 时刻、`slowSweep`）完全一致。
