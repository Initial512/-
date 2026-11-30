# P1-15 顶层 Hook、P2-9 食谱列表与 P2-10 托管版冷启动性能报告（v2 可复现版）

2026-11-30（北京时间）。独立工作树 `/private/tmp/qingshi-perf-p1-15-p2-9-p2-10`，分支 `perf/p1-15-p2-9-p2-10`。

- **环境**：macOS arm64、Node.js `v24.22.1`（内置 `node:sqlite`）、React `19.3.0`、React Native `0.88.1`、Jest `30.5.2` + `jest-expo`、`@testing-library/react-native` `14.1.0`。
- **脚本版本**：`v2-2026-11-30`（本文件由 [generate-report.mjs](generate-report.mjs) 直接读取 [runs-v2/](runs-v2/) 下的原始 JSON 生成，表格与正文数字同源）。
- **归档说明**：首轮探索产生的旧文件（根目录 `results-*.json`）原样保留作历史记录；本报告所有表格、SQL 计划与结论均严格以 `runs-v2/*.json` 为唯一数据来源，每份 JSON 内均记录实际源码提交 SHA、补丁标识、工作树 diff SHA-256、脚本 SHA-256、轮数与运行命令。

---

## 0. 源码状态映射与可复现流程

### 0.1 各测量组对应的精确源码状态

| 项目 | 测量组 | 对应源码状态 | 补丁文件 / SHA-256 | 结果 JSON |
| --- | --- | --- | --- | --- |
| **P1-15** | 基线 | `bd6ea84fed6240992350e634a57ca961329ffac8`（干净工作树） | 无 | [p1-15-baseline-bd6ea84.json](runs-v2/p1-15-baseline-bd6ea84.json) |
| **P1-15** | 中间方案（仅稳定 Hook 返回值） | `bd6ea84fed6240992350e634a57ca961329ffac8` + 补丁（仅给 `useLocalSnapshot`、`useJobQueue` 返回对象加 `useMemo`，未加消费者 `memo`） | [p1-15-hooks-only.patch](patches/p1-15-hooks-only.patch)<br>`64d9617efde426b427569ca326bb502ac9711e09faf11bb799b21ca68e3b4b7a` | [p1-15-hooks-only-bd6ea84-patch.json](runs-v2/p1-15-hooks-only-bd6ea84-patch.json) |
| **P1-15** | 最终方案（去掉 `useJobQueue` memo） | `d286292f65b0091bf2937b4a9ec5d25c08446698`（干净工作树；相对 `bd6ea84` 仅改动 `useLocalSnapshot.ts`、`HomeCalendar.tsx`、`RootTabs.tsx`，`useJobQueue.ts` 已完全恢复基线） | 无 | [p1-15-final-d286292.json](runs-v2/p1-15-final-d286292.json) |
| **P2-9** | 基线 | `bd6ea84fed6240992350e634a57ca961329ffac8`（干净工作树） | 无 | [p2-9-baseline-bd6ea84.json](runs-v2/p2-9-baseline-bd6ea84.json) |
| **P2-9** | 中间方案（仅稳定 `renderItem`） | `bd6ea84fed6240992350e634a57ca961329ffac8` + 补丁（仅给 `RecipesScreen.tsx` 的 `renderItem` 加 `useCallback`，保留其余内联 props） | [p2-9-renderItem-only.patch](patches/p2-9-renderItem-only.patch)<br>`e8644affd5a527f67089c5b78c577b0262b6e6d5c7aaf2c1df5416e34a1bb95f` | [p2-9-renderItem-only-bd6ea84-patch.json](runs-v2/p2-9-renderItem-only-bd6ea84-patch.json) |
| **P2-9** | 最终方案（稳定 `renderItem` 及 `FlatList` 其余内联 props） | `d286292f65b0091bf2937b4a9ec5d25c08446698`（干净工作树；`RecipesScreen.tsx` 与 `af29831ee53fe80446d17d979bfb0a856e5c1692` 字节完全一致） | 无 | [p2-9-final-d286292.json](runs-v2/p2-9-final-d286292.json) |
| **P2-10** | 托管冷启动基线（Node SQLite） | `bd6ea84fed6240992350e634a57ca961329ffac8`（干净工作树） | 无 | [p2-10-node-baseline-bd6ea84.json](runs-v2/p2-10-node-baseline-bd6ea84.json) |
| **P2-10** | 托管冷启动基线（React `accountScoped` E2E） | `bd6ea84fed6240992350e634a57ca961329ffac8`（干净工作树） | 无 | [p2-10-ui-baseline-bd6ea84.json](runs-v2/p2-10-ui-baseline-bd6ea84.json) |

> **说明**：`runs-v2` 中 P1-15 最终方案与 P2-9 最终方案均在 `d286292`（干净工作树）上实测。因 `d286292` 同时包含 P2-9 的 `RecipesScreen.tsx`（`af29831`）与 P1-15 最终改动（`8617145` + 撤回 `useJobQueue` memo 的 `d286292`），P1-15 最终结果中 `C4`（食谱页草稿输入）的 `RecipeStack` 渲染耗时也叠加受益于 `af29831`，而 `HomeCalendar` / `RootTabs` / 隐藏态 `DatePickerSheet` 的渲染归零与 `af29831` 无关。

### 0.2 固定版本的可复现运行命令（基线 / 中间 / 最终均在独立 detached 检出中运行）

基线提交 `bd6ea84fed6240992350e634a57ca961329ffac8` 当时尚未包含 `docs/performance/evidence-p1-15-p2-9-p2-10/`，而最终方案提交 `d286292f65b0091bf2937b4a9ec5d25c08446698` 仅含旧版脚本。因此**基线、中间和最终三组统一在对应目标 SHA 的独立 detached 工作树中运行**，并从同一个 `EVIDENCE_COMMIT` 带入完全相同版本的测量脚本与配置。

开跑前通过 `verify_source_state` 强制校验实际 `HEAD` 与目标 SHA 一致，并按与 [provenance.ts](provenance.ts) 相同的源码范围（`health-ai-app/App.tsx` 与 `health-ai-app/src`）校验工作树状态：若版本不符、干净组存在非预期改动，或中间组补丁摘要不匹配，立即中止该组复跑，避免把当前分支 HEAD 或脏工作树的结果误标为 `baseline-bd6ea84` / `final-d286292`。所有输出均经 `BENCH_OUT` 写入新建独立临时目录，不会覆盖 `results-*.json` 或 `runs-v2/*.json`。

```bash
# 0. 固定路径、目标 SHA 与同一证据提交（可先导出 EVIDENCE_COMMIT=<归档提交SHA>）
REPO=/private/tmp/qingshi-perf-p1-15-p2-9-p2-10
EVIDENCE_COMMIT=$(git -C "$REPO" rev-parse "${EVIDENCE_COMMIT:-HEAD}")
BASE_SHA=bd6ea84fed6240992350e634a57ca961329ffac8
FINAL_SHA=d286292f65b0091bf2937b4a9ec5d25c08446698
OUT=$(mktemp -d /tmp/qingshi-perf-repro.XXXXXX)

# 公共前置校验：核对 HEAD 与被测源码范围（health-ai-app/App.tsx、health-ai-app/src）
# 版本不符或存在非预期改动时返回非零并停止该组复跑
verify_source_state() {
  local wt="$1" expected_sha="$2" mode="$3" patch_file="${4:-}"
  local actual_sha status_out untracked_out actual_diff_sha expected_diff_sha
  actual_sha=$(git -C "$wt" rev-parse HEAD) || return 1
  if [ "$actual_sha" != "$expected_sha" ]; then
    echo "ABORT: HEAD mismatch in $wt (actual=$actual_sha expected=$expected_sha)" >&2
    return 1
  fi
  status_out=$(git -C "$wt" status --porcelain -- health-ai-app/App.tsx health-ai-app/src)
  if [ "$mode" = "clean" ]; then
    if [ -n "$status_out" ]; then
      echo "ABORT: unexpected source changes under health-ai-app/App.tsx or health-ai-app/src:" >&2
      printf '%s\n' "$status_out" >&2
      return 1
    fi
  elif [ "$mode" = "patched" ]; then
    untracked_out=$(git -C "$wt" ls-files --others --exclude-standard -- health-ai-app/App.tsx health-ai-app/src)
    if [ -n "$untracked_out" ]; then
      echo "ABORT: unexpected untracked files under health-ai-app/App.tsx or health-ai-app/src:" >&2
      printf '%s\n' "$untracked_out" >&2
      return 1
    fi
    actual_diff_sha=$(git -C "$wt" diff HEAD -- health-ai-app/App.tsx health-ai-app/src | shasum -a 256 | awk '{print $1}')
    expected_diff_sha=$(shasum -a 256 "$patch_file" | awk '{print $1}')
    if [ "$actual_diff_sha" != "$expected_diff_sha" ]; then
      echo "ABORT: source diff SHA mismatch (actual=$actual_diff_sha expected=$expected_diff_sha)" >&2
      return 1
    fi
  else
    echo "ABORT: unknown mode $mode" >&2
    return 1
  fi
}

# 1. 从基线 bd6ea84 建立独立 detached 检出，并从同一 EVIDENCE_COMMIT 带入脚本与配置
WT_BASE=$(mktemp -d /tmp/qingshi-wt-bd6ea84.XXXXXX) && rmdir "$WT_BASE"
git -C "$REPO" worktree add --detach "$WT_BASE" "$BASE_SHA"
ln -s "$REPO/health-ai-app/node_modules" "$WT_BASE/health-ai-app/node_modules"
rm -rf "$WT_BASE/docs/performance/evidence-p1-15-p2-9-p2-10"
git -C "$REPO" archive "$EVIDENCE_COMMIT" docs/performance/evidence-p1-15-p2-9-p2-10 | tar -x -C "$WT_BASE"

# 2. 在干净基线 bd6ea84 上复跑基线组（开跑前校验 HEAD 与源码干净）
(verify_source_state "$WT_BASE" "$BASE_SHA" clean && \
  cd "$WT_BASE/health-ai-app" && \
  BENCH_LABEL=baseline-bd6ea84 BENCH_ROUNDS=10 BENCH_OUT="$OUT/p1-15-baseline.json" \
    npx jest --config ../docs/performance/evidence-p1-15-p2-9-p2-10/jest.bench.config.cjs --runInBand p1-15-hooks.bench.tsx && \
  BENCH_LABEL=baseline-bd6ea84 BENCH_ROUNDS=10 BENCH_OUT="$OUT/p2-9-baseline.json" \
    npx jest --config ../docs/performance/evidence-p1-15-p2-9-p2-10/jest.bench.config.cjs --runInBand p2-9-recipes.bench.tsx && \
  BENCH_LABEL=baseline-bd6ea84 BENCH_ROUNDS=15 BENCH_OUT="$OUT/p2-10-node-baseline.json" \
    node --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON ../docs/performance/evidence-p1-15-p2-9-p2-10/p2-10-coldstart-node.bench.ts && \
  BENCH_LABEL=baseline-bd6ea84 BENCH_ROUNDS=5 BENCH_OUT="$OUT/p2-10-ui-baseline.json" \
    npx jest --config ../docs/performance/evidence-p1-15-p2-9-p2-10/jest.bench.config.cjs --runInBand p2-10-coldstart-ui.bench.tsx)

# 3. 复跑两个中间方案（依次打入归档补丁，校验 HEAD 与补丁 SHA-256 后运行并恢复）
PATCH_P15="$WT_BASE/docs/performance/evidence-p1-15-p2-9-p2-10/patches/p1-15-hooks-only.patch"
git -C "$WT_BASE" apply "$PATCH_P15"
(verify_source_state "$WT_BASE" "$BASE_SHA" patched "$PATCH_P15" && \
  cd "$WT_BASE/health-ai-app" && \
  BENCH_LABEL=hooks-only BENCH_PATCH_ID=patches/p1-15-hooks-only.patch BENCH_ROUNDS=10 BENCH_OUT="$OUT/p1-15-hooks-only.json" \
    npx jest --config ../docs/performance/evidence-p1-15-p2-9-p2-10/jest.bench.config.cjs --runInBand p1-15-hooks.bench.tsx)
git -C "$WT_BASE" checkout -- health-ai-app/App.tsx health-ai-app/src

PATCH_P29="$WT_BASE/docs/performance/evidence-p1-15-p2-9-p2-10/patches/p2-9-renderItem-only.patch"
git -C "$WT_BASE" apply "$PATCH_P29"
(verify_source_state "$WT_BASE" "$BASE_SHA" patched "$PATCH_P29" && \
  cd "$WT_BASE/health-ai-app" && \
  BENCH_LABEL=renderItem-only BENCH_PATCH_ID=patches/p2-9-renderItem-only.patch BENCH_ROUNDS=10 BENCH_OUT="$OUT/p2-9-renderItem-only.json" \
    npx jest --config ../docs/performance/evidence-p1-15-p2-9-p2-10/jest.bench.config.cjs --runInBand p2-9-recipes.bench.tsx)
git -C "$WT_BASE" checkout -- health-ai-app/App.tsx health-ai-app/src
git -C "$REPO" worktree remove --force "$WT_BASE"

# 4. 在最终提交 d286292 的独立 detached 检出上复跑最终方案（从同一 EVIDENCE_COMMIT 带入脚本与配置）
WT_FINAL=$(mktemp -d /tmp/qingshi-wt-d286292.XXXXXX) && rmdir "$WT_FINAL"
git -C "$REPO" worktree add --detach "$WT_FINAL" "$FINAL_SHA"
ln -s "$REPO/health-ai-app/node_modules" "$WT_FINAL/health-ai-app/node_modules"
rm -rf "$WT_FINAL/docs/performance/evidence-p1-15-p2-9-p2-10"
git -C "$REPO" archive "$EVIDENCE_COMMIT" docs/performance/evidence-p1-15-p2-9-p2-10 | tar -x -C "$WT_FINAL"

(verify_source_state "$WT_FINAL" "$FINAL_SHA" clean && \
  cd "$WT_FINAL/health-ai-app" && \
  BENCH_LABEL=final-d286292 BENCH_ROUNDS=10 BENCH_OUT="$OUT/p1-15-final.json" \
    npx jest --config ../docs/performance/evidence-p1-15-p2-9-p2-10/jest.bench.config.cjs --runInBand p1-15-hooks.bench.tsx && \
  BENCH_LABEL=final-d286292 BENCH_ROUNDS=10 BENCH_OUT="$OUT/p2-9-final.json" \
    npx jest --config ../docs/performance/evidence-p1-15-p2-9-p2-10/jest.bench.config.cjs --runInBand p2-9-recipes.bench.tsx)
git -C "$REPO" worktree remove --force "$WT_FINAL"

printf 'Outputs written to: %s\n' "$OUT"
```

---

## 1. P1-15 顶层 Hook（已移除无收益证据的 `useJobQueue` memo）

### 1.1 返回值传递链与移除 `useJobQueue` memo 依据

- **`useLocalSnapshot()`**：`AppRouter` 解构字段传给 `HomeScreen = memo(MoonlightHome)`、`RecordsPage = memo(RecordsScreen)`、`RecipeStack = memo(RecipeStack)`，而 `HomeCalendar` 直接接收 `home={home}`。因此对 `useLocalSnapshot` 稳定 `home`（及 `data` / 顶层返回对象）并与 `memo(HomeCalendar)` 配套时，可直接消除 `HomeCalendar` 及其内部隐藏态 `DatePickerSheet` 在无关状态更新中的重渲染。
- **`useJobQueue()`**：唯一直接接收 `queue` 整包对象的下游是未 `memo` 且处于第二批修改路径中的 `MealRoute`；首页与其余页面均不直接消费 `queue` 对象。中间方案实测证实 `useJobQueue` 返回值 `useMemo` 本身带来 **0 次渲染减少**，故在提交 `d286292` 中已完整恢复 `useJobQueue.ts` 原返回方式并移除未使用的 `useMemo` 导入。
- **`usePhotoCapture()`**：直接传给 `AlbumBackfill`（内部渲染隐藏态 `DatePickerSheet`）、`CameraOverlay` 与 `MealRoute`。因第二批正在修改 `usePhotoCapture.ts` 与 `MealRoute.tsx`，本轮保持原样，仅记录其剩余渲染证据供第二批合入后处理。

### 1.2 样本、口径与引用变更观测

- **样本**：真实 `node:sqlite`（健康档案 + 15 天 / 15 餐完整识别数据），视口 `390x844@2x`，1 轮预热 + 10 轮测量。
- **口径**：每单元格给出 `渲染次数 / 提交次数 / actualDuration 均值 (p50, p95)`；其中 `actualDuration` 为 React Profiler 渲染耗时（ms），提交次数单独列出。

#### Hook 容器引用变更次数（每轮，`session / session.home / queue`）

| 场景 | 基线 (`bd6ea84`) | 中间方案 (`+p1-15-hooks-only.patch`) | 最终方案 (`d286292`，无 `useJobQueue` memo) |
| --- | ---: | ---: | ---: |
| A1 首页刷新（心跳未变） | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| A2 首页刷新（新增 1 餐） | 1 / 1 / 1 | 1 / 0 / 0 | 1 / 0 / 1 |
| B1 首页识别状态切换（`runQueue` 起止） | 2 / 2 / 2 | 0 / 0 / 2 | 0 / 0 / 2 |
| B2 餐食详情页识别状态切换（`runQueue` 起止） | 2 / 2 / 2 | 0 / 0 / 2 | 0 / 0 / 2 |
| C1 首页网络切换（`online` ×2） | 2 / 2 / 2 | 0 / 0 / 0 | 0 / 0 / 2 |
| C2 首页日历开关（×2） | 2 / 2 / 2 | 2 / 2 / 0 | 2 / 2 / 2 |
| C3 餐食详情页网络切换（`online` ×2） | 2 / 2 / 2 | 0 / 0 / 0 | 0 / 0 / 2 |
| C4 食谱页 AI 草稿输入（5 次状态更新） | 5 / 5 / 5 | 0 / 0 / 0 | 0 / 0 / 5 |

### 1.3 逐场景消费者实测对比（渲染次数 / 提交次数 / `actualDuration` 渲染耗时）

| 场景 | 消费者 | 基线 (`bd6ea84`) | 中间方案 (`+p1-15-hooks-only.patch`) | 最终方案 (`d286292`) |
| --- | --- | ---: | ---: | ---: |
| A1 首页刷新（心跳未变） | （无消费者触发渲染） | 0 / 0 / 0 ms | 0 / 0 / 0 ms | 0 / 0 / 0 ms |
| A2 首页刷新（新增 1 餐） | `AlbumBackfill` | 1 / 1 / 1.3 ms (p50=1, p95=2) | 1 / 1 / 1 ms (p50=1, p95=2) | 1 / 1 / 1.2 ms (p50=1, p95=2) |
|  | `AppRouter` | 1 / 1 / 6.4 ms (p50=6, p95=9) | 1 / 1 / 8.2 ms (p50=8, p95=13) | 1 / 1 / 5.6 ms (p50=5, p95=8) |
|  | `CameraOverlay` | 1 / 1 / 0 ms (p50=0, p95=0) | 1 / 1 / 0 ms (p50=0, p95=0) | 1 / 1 / 0 ms (p50=0, p95=0) |
|  | `DatePickerSheet` | 2 / 2 / 2.4 ms (p50=2, p95=4) | 2 / 2 / 2.2 ms (p50=2, p95=5) | 1 / 1 / 1.2 ms (p50=1, p95=2) |
|  | `HomeCalendar` | 1 / 1 / 1.1 ms (p50=1, p95=2) | 1 / 1 / 1.2 ms (p50=1, p95=3) | 0 / 0 / 0 ms (p50=0, p95=0) |
|  | `MoonlightHome` | 1 / 1 / 5 ms (p50=4, p95=7) | 1 / 1 / 6.2 ms (p50=6, p95=10) | 1 / 1 / 5.5 ms (p50=5, p95=8) |
|  | `RootTabs` | 1 / 1 / 1.3 ms (p50=1, p95=2) | 1 / 1 / 1.8 ms (p50=2, p95=3) | 0 / 0 / 0 ms (p50=0, p95=0) |
| B1 首页识别状态切换（`runQueue` 起止） | `AlbumBackfill` | 2 / 2 / 2.8 ms (p50=3, p95=4) | 2 / 2 / 1.1 ms (p50=1, p95=2) | 2 / 2 / 1.8 ms (p50=2, p95=2) |
|  | `AppRouter` | 2 / 2 / 3.8 ms (p50=4, p95=5) | 2 / 2 / 1.8 ms (p50=2, p95=2) | 2 / 2 / 0 ms (p50=0, p95=0) |
|  | `CameraOverlay` | 2 / 2 / 0 ms (p50=0, p95=0) | 2 / 2 / 0 ms (p50=0, p95=0) | 2 / 2 / 0 ms (p50=0, p95=0) |
|  | `DatePickerSheet` | 4 / 4 / 4.8 ms (p50=5, p95=6) | 4 / 4 / 2.2 ms (p50=2, p95=3) | 2 / 2 / 1.7 ms (p50=2, p95=2) |
|  | `HomeCalendar` | 2 / 2 / 2.2 ms (p50=2, p95=3) | 2 / 2 / 1.2 ms (p50=1, p95=2) | 0 / 0 / 0 ms (p50=0, p95=0) |
|  | `RootTabs` | 2 / 2 / 3.6 ms (p50=4, p95=5) | 2 / 2 / 1.8 ms (p50=2, p95=2) | 0 / 0 / 0 ms (p50=0, p95=0) |
| B2 餐食详情页识别状态切换（`runQueue` 起止） | `AlbumBackfill` | 2 / 2 / 1.1 ms (p50=1, p95=2) | 2 / 2 / 1.3 ms (p50=1, p95=2) | 2 / 2 / 1 ms (p50=1, p95=2) |
|  | `AppRouter` | 2 / 4.1 / 3.6 ms (p50=4, p95=5) | 2 / 4.3 / 3.3 ms (p50=3, p95=4) | 2 / 4.2 / 3 ms (p50=3, p95=5) |
|  | `CameraOverlay` | 2 / 2 / 0 ms (p50=0, p95=0) | 2 / 2 / 0 ms (p50=0, p95=0) | 2 / 2 / 0 ms (p50=0, p95=0) |
|  | `DatePickerSheet` | 4 / 4 / 2.1 ms (p50=2, p95=3) | 4 / 4 / 1.9 ms (p50=2, p95=2) | 2 / 2 / 1 ms (p50=1, p95=2) |
|  | `HomeCalendar` | 2 / 2 / 1 ms (p50=1, p95=2) | 2 / 2 / 0.6 ms (p50=1, p95=1) | 0 / 0 / 0 ms (p50=0, p95=0) |
|  | `MealRoute` | 2 / 4.1 / 3.6 ms (p50=4, p95=5) | 2 / 4.3 / 3.2 ms (p50=3, p95=4) | 2 / 4.2 / 2.9 ms (p50=3, p95=5) |
|  | `RootTabs` | 2 / 2 / 0 ms (p50=0, p95=0) | 2 / 2 / 0 ms (p50=0, p95=0) | 0 / 0 / 0 ms (p50=0, p95=0) |
| C1 首页网络切换（`online` ×2） | `AlbumBackfill` | 2 / 2 / 0.7 ms (p50=1, p95=2) | 2 / 2 / 1.3 ms (p50=1, p95=2) | 2 / 2 / 1.1 ms (p50=1, p95=2) |
|  | `AppRouter` | 2 / 2 / 2.2 ms (p50=2, p95=3) | 2 / 2 / 2.5 ms (p50=2, p95=4) | 2 / 2 / 0.1 ms (p50=0, p95=1) |
|  | `CameraOverlay` | 2 / 2 / 0.1 ms (p50=0, p95=1) | 2 / 2 / 0 ms (p50=0, p95=0) | 2 / 2 / 0 ms (p50=0, p95=0) |
|  | `DatePickerSheet` | 4 / 4 / 2 ms (p50=2, p95=3) | 4 / 4 / 2.4 ms (p50=2, p95=4) | 2 / 2 / 1 ms (p50=1, p95=2) |
|  | `HomeCalendar` | 2 / 2 / 1.5 ms (p50=2, p95=2) | 2 / 2 / 1.3 ms (p50=1, p95=3) | 0 / 0 / 0 ms (p50=0, p95=0) |
|  | `RootTabs` | 2 / 2 / 2.2 ms (p50=2, p95=3) | 2 / 2 / 2.4 ms (p50=2, p95=4) | 0 / 0 / 0 ms (p50=0, p95=0) |
| C2 首页日历开关（×2） | `AlbumBackfill` | 2 / 2 / 0.9 ms (p50=1, p95=2) | 2 / 2 / 1.3 ms (p50=1, p95=2) | 2 / 2 / 1 ms (p50=1, p95=2) |
|  | `AppRouter` | 2 / 2 / 2.4 ms (p50=2, p95=3) | 2 / 2 / 1.7 ms (p50=2, p95=3) | 2 / 2 / 0 ms (p50=0, p95=0) |
|  | `CameraOverlay` | 2 / 2 / 0 ms (p50=0, p95=0) | 2 / 2 / 0 ms (p50=0, p95=0) | 2 / 2 / 0 ms (p50=0, p95=0) |
|  | `DatePickerSheet` | 4 / 4 / 6.4 ms (p50=6, p95=8) | 4 / 4 / 6.9 ms (p50=7, p95=9) | 4 / 4 / 5.8 ms (p50=6, p95=7) |
|  | `HomeCalendar` | 2 / 2 / 5.5 ms (p50=5, p95=7) | 2 / 2 / 5.7 ms (p50=6, p95=7) | 2 / 2 / 4.9 ms (p50=5, p95=6) |
|  | `RootTabs` | 2 / 2 / 2.2 ms (p50=2, p95=3) | 2 / 2 / 1.7 ms (p50=2, p95=3) | 0 / 0 / 0 ms (p50=0, p95=0) |
| C3 餐食详情页网络切换（`online` ×2） | `AlbumBackfill` | 2 / 2 / 1.4 ms (p50=1, p95=2) | 2 / 2 / 2.5 ms (p50=2, p95=4) | 2 / 2 / 0.9 ms (p50=1, p95=2) |
|  | `AppRouter` | 2 / 4.2 / 3.2 ms (p50=3, p95=4) | 2 / 4.7 / 8 ms (p50=8, p95=18) | 2 / 4.4 / 3.2 ms (p50=3, p95=4) |
|  | `CameraOverlay` | 2 / 2 / 0 ms (p50=0, p95=0) | 2 / 2 / 0 ms (p50=0, p95=0) | 2 / 2 / 0 ms (p50=0, p95=0) |
|  | `DatePickerSheet` | 4 / 4 / 2.3 ms (p50=2, p95=4) | 4 / 4 / 4.6 ms (p50=4, p95=9) | 2 / 2 / 0.9 ms (p50=1, p95=2) |
|  | `HomeCalendar` | 2 / 2 / 0.9 ms (p50=1, p95=2) | 2 / 2 / 2.1 ms (p50=2, p95=5) | 0 / 0 / 0 ms (p50=0, p95=0) |
|  | `MealRoute` | 2 / 4.2 / 3.2 ms (p50=3, p95=4) | 2 / 4.7 / 7.7 ms (p50=8, p95=17) | 2 / 4.4 / 3.1 ms (p50=3, p95=4) |
|  | `RootTabs` | 2 / 2 / 0 ms (p50=0, p95=0) | 2 / 2 / 0 ms (p50=0, p95=0) | 0 / 0 / 0 ms (p50=0, p95=0) |
| C4 食谱页 AI 草稿输入（5 次状态更新） | `AlbumBackfill` | 5 / 5 / 3.9 ms (p50=3, p95=9) | 5 / 5 / 2.8 ms (p50=3, p95=4) | 5 / 5 / 2.7 ms (p50=3, p95=3) |
|  | `AppRouter` | 5 / 7.6 / 19.1 ms (p50=16, p95=32) | 5 / 7.5 / 16.4 ms (p50=14, p95=27) | 5 / 7 / 7.9 ms (p50=8, p95=9) |
|  | `CameraOverlay` | 5 / 5 / 0 ms (p50=0, p95=0) | 5 / 5 / 0 ms (p50=0, p95=0) | 5 / 5 / 0 ms (p50=0, p95=0) |
|  | `DatePickerSheet` | 10 / 10 / 7.4 ms (p50=6, p95=15) | 10 / 10 / 5.8 ms (p50=5, p95=9) | 5 / 5 / 2.6 ms (p50=3, p95=3) |
|  | `HomeCalendar` | 5 / 5 / 3.5 ms (p50=3, p95=7) | 5 / 5 / 3.3 ms (p50=3, p95=5) | 0 / 0 / 0 ms (p50=0, p95=0) |
|  | `RecipeStack` | 5 / 7.6 / 14.6 ms (p50=12, p95=24) | 5 / 7.5 / 12.6 ms (p50=12, p95=21) | 5 / 7 / 7.6 ms (p50=7, p95=9) |
|  | `RootTabs` | 5 / 5 / 4.2 ms (p50=4, p95=7) | 5 / 5 / 3.4 ms (p50=3, p95=6) | 0 / 0 / 0 ms (p50=0, p95=0) |

- **核对结论**：去掉 `useJobQueue` memo 后（`queue` 引用变更在 A2/C1/C2/C3/C4 恢复为 1/2/2/2/5），**`HomeCalendar` 在全部 6 个无关场景（A2/B1/B2/C1/C3/C4）仍稳定为 0 次渲染 / 0 次提交 / 0 ms**，**`RootTabs` 在全部 7 个场景（A2/B1/B2/C1/C2/C3/C4）仍稳定为 0 次渲染 / 0 次提交 / 0 ms**，隐藏态 `DatePickerSheet` 渲染在 A2/B1/B2/C1/C3/C4 均减半（剩余 1/2/2/2/2/5 次全部来自待第二批合入后再评估的 `AlbumBackfill`）。

---

## 2. P2-9 食谱列表（`RecipesScreen.tsx`）

### 2.1 样本与口径

- **样本**：全量 321 道食谱（远程目录行模式），`numColumns=2`、`windowSize=5`、视口 `390x844`、首屏挂载 30 张卡片，1 轮预热 + 10 轮测量。
- **分开观测口径**：
  - **`FlatList` 渲染次数**：监听 `FlatList.prototype.render`，判断 `PureComponent` 是否命中跳过。
  - **`renderItem` 引用变更 / 调用次数**：通过 `WeakMap` 按原函数引用做 1:1 包装，不改变函数引用语义。
  - **`RecipeCard` 渲染次数 vs 详情大图调用次数**：列表行打标 `__coverRole='card'`，详情/预取行打标 `__coverRole='detail'`，在 `catalog.cover()` 中严格分账计数。
  - **提交次数与渲染耗时**：由 `RecipeStack` 外层 `React.Profiler` 分别记录 `commits`（提交次数）与 `actualDuration`（渲染耗时，mean / p50 / p95 ms）。

### 2.2 三组方案逐场景对照

| 场景 | 方案 | `FlatList` 渲染 | `renderItem` 引用变更 | `renderItem` 调用 | `RecipeCard` 渲染 | Profiler 提交次数 | 渲染耗时 `actualDuration` (mean / p50 / p95 ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1a 无关状态：`hasKey` 切换 ×2 | 基线 (`bd6ea84`) | 2 | 2 | 60 | 0 | 4.4 | 7.7 / 8 / 9 |
|  | 中间 (`+p2-9-renderItem-only.patch`) | 2 | 0 | 60 | 0 | 4.2 | 6.1 / 6 / 8 |
|  | 最终 (`d286292` / 同 `af29831`) | 0 | 0 | 0 | 0 | 4.3 | 3.4 / 4 / 5 |
| 1b 无关状态：`online` 切换 ×2 | 基线 (`bd6ea84`) | 2.4 | 2.4 | 72 | 0 | 4.7 | 4.2 / 4 / 8 |
|  | 中间 (`+p2-9-renderItem-only.patch`) | 2.4 | 0 | 72 | 0 | 5 | 3.6 / 3 / 6 |
|  | 最终 (`d286292` / 同 `af29831`) | 0.3 | 0 | 9 | 0 | 4.6 | 4.1 / 4 / 7 |
| 1c 无关状态：AI 助手展开+3次草稿+收起 | 基线 (`bd6ea84`) | 5 | 5 | 150 | 0 | 10.9 | 9.8 / 10 / 12 |
|  | 中间 (`+p2-9-renderItem-only.patch`) | 5 | 0 | 150 | 0 | 11 | 11.8 / 9 / 30 |
|  | 最终 (`d286292` / 同 `af29831`) | 0 | 0 | 0 | 0 | 11.6 | 6.2 / 6 / 7 |
| 2 搜索（`鸡` → `鸡蛋` → 清空） | 基线 (`bd6ea84`) | 6 | 6 | 73 | 73 | 9 | 70.6 / 69 / 79 |
|  | 中间 (`+p2-9-renderItem-only.patch`) | 6 | 0 | 73 | 73 | 9 | 71.8 / 67 / 95 |
|  | 最终 (`d286292` / 同 `af29831`) | 6 | 0 | 73 | 73 | 8.9 | 75.2 / 68 / 107 |
| 3 切分类（荤菜 → 素菜 → 全部） | 基线 (`bd6ea84`) | 6 | 6 | 90 | 90 | 8.8 | 65.9 / 55 / 123 |
|  | 中间 (`+p2-9-renderItem-only.patch`) | 6 | 0 | 90 | 90 | 8.9 | 33.9 / 31 / 45 |
|  | 最终 (`d286292` / 同 `af29831`) | 6 | 0 | 90 | 90 | 8.8 | 37.2 / 33 / 50 |
| 4 进详情再返回 | 基线 (`bd6ea84`) | 2 | 2 | 60 | 0（详情大图 2.4） | 5.4 | 26.4 / 29 / 36 |
|  | 中间 (`+p2-9-renderItem-only.patch`) | 2 | 0 | 60 | 0（详情大图 2.6） | 5.6 | 12.7 / 10 / 26 |
|  | 最终 (`d286292` / 同 `af29831`) | 0 | 0 | 0 | 0（详情大图 2.5） | 4.5 | 11.5 / 10 / 22 |

### 2.3 观测结论（含方向不一致场景说明）

1. **为什么中间方案（仅稳定 `renderItem`）无效**：React Native `0.88.1` 中 `FlatList` 虽继承 `React.PureComponent`，但默认 `strictMode=false`；只要 `FlatList` 上存在任意其他不稳定 prop（`keyExtractor`、`contentContainerStyle`、`getItemLayout`、`onScrollBeginDrag`、`onScroll` 及依赖非稳定 `resource.retry` 的 `ListEmptyComponent`），`FlatList.render()` 就会执行并调用 `this._renderer(...)` 生成新内部回调，使 `renderItem` 调用次数在 1a/1b/1c/4 中维持 `60 / 72 / 150 / 60`，**零减少**。
2. **最终方案（`af29831` / `d286292`）效果**：
   - **1a `hasKey` 切换**：`FlatList` 渲染 `2 → 0`、`renderItem` 调用 `60 → 0`、`RecipeCard` 渲染保持 `0`，渲染耗时 `actualDuration` mean 从 `7.7 ms` 降至 `3.4 ms`。
   - **1c AI 草稿输入（5 次）**：`FlatList` 渲染 `5 → 0`、`renderItem` 调用 `150 → 0`、`RecipeCard` 渲染保持 `0`，渲染耗时 `actualDuration` mean 从 `9.8 ms` 降至 `6.2 ms`（p50 `10 → 6 ms`）。
   - **4 进详情再返回**：`FlatList` 渲染 `2 → 0`、`renderItem` 调用 `60 → 0`、**列表 `RecipeCard` 渲染严格为 `0`**（`catalog.cover` 的 `2.4 / 2.6 / 2.5` 次调用全部归属 `RecipeDetailScreen` 详情大图），渲染耗时 `actualDuration` mean 从 `26.4 ms` 降至 `11.5 ms`。
   - **方向不一致/持平场景（如实保留）**：
     - **1b `online` 切换**：`renderItem` 调用从 `72` 降至 `9`（剩余偶发来自 `useRecipeResource` 因 `online` 变化重触发读取返回新数组），但该场景总耗时本就很小，平均渲染耗时 `actualDuration` 从 `4.2 ms` 变为 `4.1 ms`（中间方案 `3.6 ms`，p50 均为 `4 / 3 / 4 ms`，差异在桌面单毫秒噪声范围内）。
     - **2 搜索与 3 切分类**：列表数据本身真实变更，`FlatList` 渲染（6 次）、`renderItem` 调用（73 / 90 次）与 `RecipeCard` 渲染（73 / 90 次）三组完全一致；搜索流程平均渲染耗时在 `70.6 / 71.8 / 75.2 ms` 区间波动（p50 分别为 `69 / 67 / 68 ms`）。

---

## 3. P2-10 托管版冷启动（`accountScoped` 路径基线与生产查询计划）

本轮仅交付基线测量与瓶颈判断，**保持生产启动顺序与队列准入不变**。数据唯一来源：[p2-10-node-baseline-bd6ea84.json](runs-v2/p2-10-node-baseline-bd6ea84.json) 与 [p2-10-ui-baseline-bd6ea84.json](runs-v2/p2-10-ui-baseline-bd6ea84.json)。

### 3.1 样本说明（明确区分空库是否含首次迁移）

- **`empty_fresh_unmigrated`（全新空库，含首次迁移）**：从未打开、未迁移、未初始化同步头的空路径，从开库前开始计时，完整包含 `migrate(root)`（v0→head）与 `initializeSyncState`，共 119 次 SQLite 执行器调用（其中阶段 1a 占 96 次；单次 `execAsync(m.sql)` 可执行多条迁移 SQL，且 `BEGIN`/`COMMIT` 等事务控制调用亦计入）。
- **`empty_pre_migrated_no_repair_marker`（已迁移空库，缺修复标记）**：对应旧归档中的 `empty_first_boot`——计时前已完成迁移并初始化同步头，仅缺少 `startup_meal_status_repair_v1` 标记，用于隔离首次全表修复写事务的独立成本（**不含首次迁移**）。
- **`empty_steady`（稳态空库）**：已迁移、已初始化同步头、已有 `startup_meal_status_repair_v1` 标记的常态空库启动。
- **`normal_history_90d`**：90 天历史（270 餐、360 照片、810 食物、360 已完成 `ai_jobs` 含 90 条已确认历史 `append:`、健康档案、90 条体重）。
- **`interrupted_and_pending_90d`**：90 天历史 + 2 条本机中断 `processing` 任务（`attempts=1` 与 `attempts=3`）+ 1 条托管网关在途 `processing` 任务（带 `ai_gateway_operation:`）+ 2 条待收敛 `append:`（`append_review.status='pending'`）。
- **`normal_history_365d`**：365 天扩展探针（1,095 餐、1,460 已完成 `ai_jobs` 含 365 条历史 `append:`）。

### 3.2 分段耗时结果

#### A. Node 真实磁盘 SQLite 应用数据阶段（2 轮预热 + 15 轮实测，p50 / p95 ms，括号内为 SQLite 执行器调用次数）

> **计数口径（SQLite 执行器调用次数）**：每次调用 `execAsync`、`runAsync`、`getFirstAsync` 或 `getAllAsync` 记 1 次，`BEGIN`、`COMMIT` 等事务控制调用同样计入。一次 `execAsync(m.sql)` 可以执行多条 SQL，因此首次迁移阶段 1a 的 96 次与已迁移/稳态阶段 1a 的 10 次均为 SQLite 执行器调用次数（`runs-v2/p2-10-node-baseline-bd6ea84.json` 保留原归档字段名 `sqlStatementsByPhase`）。

| 阶段（p50 / p95 ms，括号内为 SQLite 执行器调用次数） | 全新空库（含首次迁移） | 已迁移空库（缺修复标记） | 稳态空库（有修复标记） | 90 天正常历史库 | 90 天含中断+待收敛库 | 365 天正常历史库（探针） |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 是否包含首次建表迁移（v0→head） | **是** | 否 | 否 | 否 | 否 | 否 |
| 库体积（启动前 → 启动后） | 0 → 340 KiB | 340 → 340 KiB | 340 → 340 KiB | 1300 → 1300 KiB | 1304 → 1308 KiB | 4232 → 4232 KiB |
| 1a. 开库、迁移与同步头初始化 | 8.468 / 9.912 (96) | 0.526 / 0.774 (10) | 0.504 / 0.929 (10) | 0.775 / 1.264 (10) | 0.679 / 1.407 (10) | 0.955 / 1.408 (10) |
| 1b. `AppDeps` 装配 | 0.035 / 0.143 (0) | 0.007 / 0.012 (0) | 0.005 / 0.022 (0) | 0.010 / 0.125 (0) | 0.011 / 0.028 (0) | 0.019 / 0.053 (0) |
| 2. 清除恢复 `resumeDataClear()` | 0.027 / 0.047 (2) | 0.013 / 0.024 (2) | 0.011 / 0.020 (2) | 0.014 / 0.092 (2) | 0.014 / 0.037 (2) | 0.026 / 0.168 (2) |
| 3. 任务恢复 `recoverOnStartup()` | 0.311 / 0.528 (7) | 0.237 / 0.589 (7) | 0.033 / 0.050 (3) | 0.038 / 0.116 (3) | 0.614 / 0.842 (10) | 0.057 / 0.176 (3) |
| 4. 追加记录收敛 `reconcileStartupAppends()` | 0.025 / 0.155 (1) | 0.019 / 0.095 (1) | 0.013 / 0.022 (1) | 0.243 / 0.384 (1) | 1.621 / 2.317 (29) | 0.893 / 1.322 (1) |
| 5. 首页快照读取 `loadLocalSnapshot()` | 0.266 / 0.582 (13) | 0.169 / 0.379 (13) | 0.152 / 0.234 (13) | 0.445 / 1.164 (14) | 0.374 / 0.756 (14) | 0.692 / 1.091 (14) |
| **应用数据阶段总计（1a–5）** | **9.125 / 10.734 (119)** | **1.058 / 1.599 (33)** | **0.744 / 1.138 (29)** | **1.641 / 2.188 (30)** | **3.502 / 4.375 (65)** | **2.815 / 3.160 (30)** |

#### B. React `accountScoped: true` 端到端冷启动（1 轮预热 + 5 轮实测，mean / p50 / p95 ms）

| 阶段（mean / p50 / p95 ms） | 全新空库（含首次迁移） | 稳态空库 | 90 天正常历史库 | 90 天含中断+待收敛库 |
| --- | ---: | ---: | ---: | ---: |
| 1. 依赖与数据库初始化 | 11.2 / 11 / 13 | 1.8 / 2 / 2 | 1.2 / 1 / 2 | 1.6 / 2 / 2 |
| 2. 清除恢复 `resumeDataClear()` | 0 / 0 / 0 | 0.2 / 0 / 1 | 0.2 / 0 / 1 | 0.2 / 0 / 1 |
| 3. 任务恢复 `recoverOnStartup()` | 0.2 / 0 / 1 | 0.4 / 0 / 1 | 0 / 0 / 0 | 1 / 1 / 1 |
| 4. 追加记录收敛 `reconcileStartupAppends()` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | 3 / 3 / 4 |
| 5. 首页快照读取 `loadLocalSnapshot()` | 1 / 1 / 1 | 0.4 / 0 / 1 | 1 / 1 / 1 | 0.8 / 1 / 1 |
| 6. 界面就绪（快照完成 → `MoonlightHome ready`） | 19.2 / 18 / 25 | 21.6 / 23 / 24 | 19 / 19 / 24 | 22.6 / 23 / 24 |
| **挂载到界面就绪总计（1–6）** | **32.2 / 31 / 40** | **25.2 / 27 / 27** | **22.4 / 22 / 28** | **30.2 / 31 / 34** |
| 首屏就绪 → 队列 `app_start` 准入 | 310.6 / 311 / 313 | 310.6 / 310 / 312 | 311 / 311 / 316 | 310.4 / 310 / 315 |

### 3.3 实采生产 SQL 与 `EXPLAIN QUERY PLAN`（非计时轮次直接在 90 天库上采集）

脚本已移除全部手写 `EXPLAIN`，改为在专用非计时追踪轮次拦截托管冷启动路径实际执行的 SQL 与绑定参数，并在同一 90 天库上逐条执行 `EXPLAIN QUERY PLAN`（完整 14 条生产只读查询计划见 [p2-10-node-baseline-bd6ea84.json](runs-v2/p2-10-node-baseline-bd6ea84.json) 的 `productionQueryPlans` 字段）。重点查询摘录如下：

| 查询职责 | 实采生产 SQL | 绑定参数 | 实测 `EXPLAIN QUERY PLAN` |
| --- | --- | --- | --- |
| `recoverOnStartup` 租约预检 | `SELECT DISTINCT meal_id FROM ai_jobs WHERE state='processing' AND locked_at<=? AND NOT EXISTS (SELECT 1 FROM app_settings s WHERE s.key='ai_gateway_operation:'||ai_jobs.id)` | `[1793016000000]` | `SEARCH ai_jobs USING INDEX idx_ai_jobs_state_locked (state=? AND locked_at<?)`<br>`CORRELATED SCALAR SUBQUERY 1`<br>`SEARCH s USING COVERING INDEX sqlite_autoindex_app_settings_1 (key=?)`<br>`USE TEMP B-TREE FOR DISTINCT` |
| `recoverOnStartup` 在途餐食检查 | `SELECT DISTINCT meal_id FROM ai_jobs WHERE state IN ('queued','processing','retry_wait')` | `[]` | `SEARCH ai_jobs USING INDEX idx_ai_jobs_state_locked (state=?)`<br>`USE TEMP B-TREE FOR DISTINCT` |
| `reconcileStartupAppends` 待收敛追加查询 | `SELECT DISTINCT j.meal_id FROM ai_jobs j JOIN meals m ON m.id=j.meal_id WHERE m.deleted_at IS NULL AND j.idempotency_key LIKE 'append_photo:v1:%' AND j.state='completed' AND json_extract(CASE WHEN json_valid(j.result_json) THEN j.result_json ELSE '{}' END,'$.append_review.status')='pending'` | `[]` | `SEARCH j USING INDEX idx_ai_jobs_state_locked (state=?)`<br>`SEARCH m USING INDEX sqlite_autoindex_meals_1 (id=?)`<br>`USE TEMP B-TREE FOR DISTINCT` |
| `listRecordDates` 首页记录日期（`meal_days`） | `SELECT json_group_array(statistics_date) AS dates FROM ( SELECT statistics_date FROM meal_days WHERE statistics_date BETWEEN ? AND ? ORDER BY statistics_date )` | `["0001-01-01","2026-10-26"]` | `CO-ROUTINE (subquery-1)`<br>`SEARCH meal_days USING COVERING INDEX sqlite_autoindex_meal_days_1 (statistics_date>? AND statistics_date<?)`<br>`SCAN (subquery-1)` |
| `countFailedRecognition` 失败计数（`failed_final` 且排除有效食物） | `SELECT COUNT(*) AS n FROM meals m WHERE m.deleted_at IS NULL AND m.status = 'failed_final' AND NOT EXISTS ( SELECT 1 FROM food_items f WHERE f.meal_id = m.id AND f.meal_revision = m.revision AND f.status = 'active' )` | `[]` | `SCAN m USING INDEX idx_meals_captured`<br>`CORRELATED SCALAR SUBQUERY 1`<br>`SEARCH f USING COVERING INDEX idx_food_items_meal (meal_id=? AND meal_revision=? AND status=?)` |

### 3.4 瓶颈判断、恢复正确性与桌面/真机边界

1. **真正阻塞首屏的步骤**：
   - **首次建库冷启动（`empty_fresh_unmigrated`）**：数据层主要由首次全量迁移主导，阶段 1a 达 **8.468 / 9.912 ms**（96 次 SQLite 执行器调用；单次 `execAsync(m.sql)` 可包含多条迁移 SQL，且事务控制调用一并计入），使应用数据总计达 **9.125 ms**（UI 端到端阶段 1 为 11 ms，总计 31 ms）。后续冷启动不再重复建表，阶段 1a 回落至 **0.526–0.955 ms**（10 次 SQLite 执行器调用）。
   - **历史库数据层随规模增长最快的瓶颈是第 4 步 `reconcileStartupAppends()`**：实采生产计划显示其以 `idx_ai_jobs_state_locked (state='completed')` 扫描**全部历史已完成任务**，并对 `append_photo:v1:%` 行逐条做 `json_valid` / `json_extract`。即便 0 条待收敛，p50 仍从稳态空库 **0.013 ms** 增至 90 天 **0.243 ms**（**18.7×**）和 365 天 **0.893 ms**（**68.7×**）；当确有 2 条待收敛追加时达 **1.621 ms**（29 次 SQLite 执行器调用，占数据总耗时 3.502 ms 的 **46.3%**）。
   - **首页快照中的重点查询**：`listRecordDates` 已直接命中 `meal_days` 覆盖索引（`SEARCH meal_days USING COVERING INDEX sqlite_autoindex_meal_days_1`）；而 `countFailedRecognition`（过滤 `status = 'failed_final'` 并排除已有 `active` `food_items` 的餐食）在未跑 `ANALYZE` 的 90 天库上实际执行计划为 `SCAN m USING INDEX idx_meals_captured` + 关联覆盖索引子查询 `idx_food_items_meal`，未走部分索引 `idx_meals_failed_current`，后续可随第二批最终 SQLite 实现一并复核。
   - **`recoverOnStartup()` 常态开销已很低**：无中断且已有修复标记时仅 3 次只读 SQLite 执行器调用，稳态空库 / 90 天 / 365 天 p50 分别为 **0.033 / 0.038 / 0.057 ms**；仅缺少修复标记（0.237 ms，7 次 SQLite 执行器调用）或确有中断任务（0.614 ms，10 次 SQLite 执行器调用）时才开写事务（`BEGIN`/`COMMIT` 等事务控制调用一并计入）。
   - **桌面 E2E 最大头是第 6 步界面就绪**：挂载 `AppRouter` + `MoonlightHome` + overlays 耗时 p50 约 **18–23 ms**，占桌面挂载至首屏就绪的 58%–85%。
2. **中断任务恢复与队列准入正确性（全部断言通过）**：
   - `job-int-requeue`（`attempts=1`）→ `queued`，对应尝试记录与授权状态均转为 `delivery_uncertain` / `delivery_uncertain`。
   - `job-int-exhausted`（`attempts=3`）→ `failed_final`。
   - `job-gw-pending`（托管网关在途）→ 保持 `processing`，未被误重排。
   - `job-pending-append-0/2` → 均收敛为 `accepted`，`meal-0-0` 与 `meal-0-2` 修订号由 1 升至 `2`。
   - 全部 24 轮（4 夹具 × 6 轮）React E2E 严格满足 `createAppDeps → resumeDataClear → recoverOnStartup → reconcileStartupAppends → loadLocalSnapshot → ui:home_ready → queue:app_start (+300ms)`。
3. **待第二批合入与真机验证项**：
   - **待第二批合入**：最终 `sqlDatabase.ts` 读写队列、`migrations.ts`、`mealRepository.ts` 与 `AccountBoundary.tsx` 合入后复跑冷启动，再决定是否缩短无待恢复任务路径；在最终 `jobRunner.ts` 上评估识别慢轮询 3 秒档（比较完成感知延迟与额外请求数）；复跑 `RecipesScreen.tsx` 分类恢复回归与 `usePhotoCapture` 消费者评估。
   - **待真机验收（后置）**：Android 进程冷启动、Hermes JS Bundle 加载、`SecureStore` Keystore 解密（`auth.restore`）、`expo-sqlite` JNI 异步桥接往返（桌面 `node:sqlite` 无跨桥放大，真机 10–96 次串行 SQLite 执行器调用的绝对耗时须真机实测）、原生首屏渲染与 Android 图片解码验收。
