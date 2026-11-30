# P1-15 顶层 Hook、P2-9 食谱列表与 P2-10 托管版冷启动实测记录

2026-11-30（北京时间）。独立工作树 `/private/tmp/qingshi-perf-p1-15-p2-9-p2-10`（分支 `perf/p1-15-p2-9-p2-10`），基于 `master` 基线提交 `bd6ea84fed6240992350e634a57ca961329ffac8`。

环境：macOS arm64、Node.js `v24.22.1`（内置 `node:sqlite`）、React `19.3.0`、React Native `0.88.1`、Jest `30.5.2` + `jest-expo`、`@testing-library/react-native` `14.1.0`。

---

## 1. P1-15 顶层 Hook（`useLocalSnapshot` / `useJobQueue` / `usePhotoCapture`）

### 1.1 返回值消费追踪（从 `App.tsx` 出发）

| 顶层 Hook | 基线返回值引用稳定性 | 直接接收组件 / 下游消费路径 | 基线是否 `memo` |
| --- | --- | --- | --- |
| `useLocalSnapshot()` | `session`、`session.data`、`session.home` 每次渲染均新建对象；`refresh`/`refreshJobStatus`/`recoverHomeSnapshot`/`home.select` 为 `useCallback`；`homeRecordDates`/`dateFloorSources` 经 `keepEqualValues` 稳定；`dashboard`/`planning` 经 JSON 签名去重 | `AppRouter`（解构后把字段传给 `HomeScreen = memo(MoonlightHome)`、`RecordsPage = memo(RecordsScreen)`、`RecipeStack = memo(RecipeStack)`、`MeScreen`、`InternalDiagnosticsScreen`；整包传给 `MealRoute`）；`HomeCalendar`（直接接收 `home={home}`，内部渲染 `DatePickerSheet`） | `HomeScreen` / `RecordsPage` / `RecipeStack` 已 `memo`；`AppRouter` / `HomeCalendar` / `MealRoute` 未 `memo` |
| `useJobQueue()` | `queue` 每次渲染均新建对象；`runQueue`/`cancelRun`/`setRecordNotificationsActive` 为 `useCallback` | `AppRouter`（解构给 `InternalDiagnosticsScreen`；整包传给 `MealRoute`） | `AppRouter` / `MealRoute` 未 `memo` |
| `usePhotoCapture()` | `photo`、`photo.state`、`photo.actions` 每次渲染均新建对象；`pick`/`openRecordsCamera`/`save` 等随 `nav`/`pending`/`recordsDate` 变化 | `AppRouter`（解构 `cameraFrom`/`pending`/`submitting`/`submitMsg`/`pick`/`save` 给 `RecipeStack`/`RootTabs`/`RecordsPage`/`InternalDiagnosticsScreen`；整包传给 `MealRoute`）；`AlbumBackfill`（整包 `photo`，内部渲染 `DatePickerSheet`）；`CameraOverlay`（整包 `photo`） | `AlbumBackfill` / `CameraOverlay` / `RootTabs` / `MealRoute` 未 `memo` |

### 1.2 观测口径与样本

- **样本数据**：真实 `node:sqlite` 库，预置健康档案 + 15 天餐食（15 餐完整识别结果），视口 `390x844@2x`。
- **观测口径**：通过 `React.Profiler`（`actualDuration` / `baseDuration`，单位 ms）与保持 `React.memo` 语义的渲染计数器，记录每轮各消费者的渲染次数、提交次数与提交耗时；在 `AppRouter` 边界对比上一帧引用，统计 7 个 Hook 容器对象的引用变更次数。
- **轮数**：1 轮预热 + 10 轮测量（`BENCH_ROUNDS=10`）。
- **复现命令**（在 `health-ai-app/` 目录执行）：

```bash
BENCH_LABEL=baseline BENCH_ROUNDS=10 npx jest --config ../docs/performance/evidence-p1-15-p2-9-p2-10/jest.bench.config.cjs --runInBand p1-15-hooks.bench.tsx
```

### 1.3 三组对照实测（Baseline vs 仅 Hook `useMemo` vs 配套 `memo(HomeCalendar)` + `memo(RootTabs)`）

数据文件：[results-p1-15-baseline.json](results-p1-15-baseline.json) · [results-p1-15-hooks-only.json](results-p1-15-hooks-only.json) · [results-p1-15-after.json](results-p1-15-after.json)

1. **先证伪与证实**：
   - 在 `A1_home_refresh_unchanged`（30s 心跳、数据未变）下，基线本身因 `dashboardSig`/`planningSig`/`keepEqualValues` 去重，`AppContent` 渲染 **0 次**，所有消费者均为 **0**。
   - 在 `B1`（首页识别状态切换）、`C1`（首页网络状态切换）、`C2`（首页日历开关）下，**已 `memo` 的 `MoonlightHome` 渲染次数均为 0**——因为 `AppRouter` 解构并传入稳定字段，Hook 容器引用变化未触发首页主视图额外渲染。
   - **仅对 `useLocalSnapshot` / `useJobQueue` 加 `useMemo`（`hooks-only`）** 时，`session` / `session.home` / `queue` 在无关更新中的引用变更降至 **0**，但因 `HomeCalendar`、`RootTabs`、`AlbumBackfill`、`CameraOverlay`、`MealRoute` 未 `memo`，消费者渲染次数**零减少**。
   - **将 `useLocalSnapshot` / `useJobQueue` 返回值 `useMemo` 与独立文件 `memo(HomeCalendar)`、`memo(RootTabs)` 配套后**，所有与 `HomeCalendar` / `RootTabs` 无关的场景中，二者渲染次数均降至 **0**，隐藏态 `DatePickerSheet` 渲染减半：

| 场景（每轮动作） | 目标/无关消费者 | Baseline（渲染 / actualMs 均值） | `hooks-only`（渲染 / actualMs 均值） | After（渲染 / actualMs 均值） |
| --- | --- | ---: | ---: | ---: |
| **A2** 首页刷新（新增 1 餐） | `MoonlightHome`（预期） | 1 / 4.6 ms | 1 / 5.1 ms | 1 / 6.7 ms |
| | `HomeCalendar`（无关） | 1 / 0.8 ms | 1 / 1.2 ms | **0 / 0 ms** |
| | `RootTabs`（无关） | 1 / 1.4 ms | 1 / 1.2 ms | **0 / 0 ms** |
| | `DatePickerSheet`（隐藏态） | 2 / 2.2 ms | 2 / 2.0 ms | **1 / 1.4 ms** |
| **B1** 识别状态变化（首页 `runQueue` 起止） | `MoonlightHome`（无关） | 0 / 0 ms | 0 / 0 ms | 0 / 0 ms |
| | `AppRouter` | 2 / 2.3 ms | 2 / 1.6 ms | **2 / 0.1 ms** |
| | `HomeCalendar`（无关） | 2 / 1.1 ms | 2 / 0.9 ms | **0 / 0 ms** |
| | `RootTabs`（无关） | 2 / 2.3 ms | 2 / 1.5 ms | **0 / 0 ms** |
| | `DatePickerSheet`（隐藏态） | 4 / 2.2 ms | 4 / 2.2 ms | **2 / 1.6 ms** |
| **C1** 无关状态更新（首页 `online` 切换 ×2） | `AppRouter` | 2 / 1.3 ms | 2 / 1.5 ms | **2 / 0.3 ms** |
| | `HomeCalendar`（无关） | 2 / 1.2 ms | 2 / 1.0 ms | **0 / 0 ms** |
| | `RootTabs`（无关） | 2 / 1.3 ms | 2 / 1.2 ms | **0 / 0 ms** |
| | `DatePickerSheet`（隐藏态） | 4 / 2.1 ms | 4 / 2.1 ms | **2 / 0.7 ms** |
| **C2** 无关状态更新（首页日历开关 ×2） | `AppRouter` | 2 / 1.7 ms | 2 / 1.8 ms | **2 / 0.0 ms** |
| | `RootTabs`（无关） | 2 / 1.7 ms | 2 / 1.4 ms | **0 / 0 ms** |
| **C4** 无关状态更新（食谱页 AI 草稿 5 次） | `AppRouter` | 5 / 16.4 ms | 5 / 16.2 ms | **5 / 12.7 ms** |
| | `HomeCalendar`（无关） | 5 / 3.3 ms | 5 / 2.5 ms | **0 / 0 ms** |
| | `RootTabs`（无关） | 5 / 3.4 ms | 5 / 3.4 ms | **0 / 0 ms** |
| | `DatePickerSheet`（隐藏态） | 10 / 6.1 ms | 10 / 5.5 ms | **5 / 4.8 ms** |

### 1.4 `usePhotoCapture` 路径证据（本轮仅记录，待第二批合入后再改）

- 剩余的 `DatePickerSheet` 渲染（A2: 1 次 / 1.4 ms；B1/B2/C1/C3: 2 次 / 0.7–1.6 ms；C4: 5 次 / 4.8–5.1 ms）全部来自 `AlbumBackfill`（消费 `usePhotoCapture` 返回的 `photo` 对象），以及 `CameraOverlay` 在打开相机期间同样直接消费 `photo`。
- `MealRoute` 同时受 `usePhotoCapture` 与第二批改动影响（`C3_unrelated_online_toggle_on_meal_route` 中 `MealRoute` 渲染 2 次 / 2.7 ms，且其本身依赖 `online` 触发 `photoCloud` 恢复和断网文案）。
- 因第二批正在修改 `usePhotoCapture.ts` 与 `MealRoute.tsx`，本轮不改动这两个文件，已记录完整数据供第二批合入后继续处理。

---

## 2. P2-9 食谱列表（`RecipesScreen.tsx`）

### 2.1 观测口径与样本

- **样本数据**：完整 321 道真实食谱（`RECIPES` 映射为带 `cover_revision` 的目录行），`numColumns=2`、`windowSize=5`、视口 `390x844`、首屏挂载 30 张卡片（15 行）。
- **观测口径**：
  - `flatListRenders`：监听 `FlatList.prototype.render`，观察 `FlatList`（`React.PureComponent`）是否因 prop 变更而重跑 `render()`。
  - `renderItemRefChanges` / `renderItemCalls`：通过 `WeakMap` 按原始函数引用做 1:1 包装（严格保持原函数引用变化/稳定的语义），分别记录 `renderItem` 引用变更次数与回调实际调用次数。
  - `recipeCardRenders`：通过 `catalog.cover(row)` 记录 `RecipeCard`（已 `memo`）内部执行次数（注：场景 4 打开详情页时 `RecipeDetailScreen` 也会调用 `catalog.cover` 约 2–3 次，该计数含详情页封面读取，列表卡片本身为 0）。
  - `profilerActualMs`：`RecipeStack` 外层 `React.Profiler` 提交耗时（mean / p50 / p95）。
- **轮数**：1 轮预热 + 10 轮测量（`BENCH_ROUNDS=10`）。
- **复现命令**（在 `health-ai-app/` 目录执行）：

```bash
BENCH_LABEL=baseline BENCH_ROUNDS=10 npx jest --config ../docs/performance/evidence-p1-15-p2-9-p2-10/jest.bench.config.cjs --runInBand p2-9-recipes.bench.tsx
```

### 2.2 三组对照实测（Baseline vs 仅 `useCallback(renderItem)` vs 稳定 `renderItem` + `FlatList` 其余内联 props）

数据文件：[results-p2-9-baseline.json](results-p2-9-baseline.json) · [results-p2-9-renderItem-only.json](results-p2-9-renderItem-only.json) · [results-p2-9-after.json](results-p2-9-after.json)

**关键根因发现（React Native 0.88.1 `FlatList.js` 第 679 行）**：
`FlatList` 继承自 `React.PureComponent`，但默认 `strictMode=false`，每次 `FlatList.render()` 执行都会调用 `this._renderer(...)` 生成新的内部 `renderProp` 传给 `VirtualizedList` -> `CellRenderer`（`PureComponent`）。因此：
- **仅稳定 `renderItem`（`renderItem-only`）**：虽然 `renderItemRefChanges` 降至 0，但因 `FlatList` 上仍有内联 `keyExtractor`、`contentContainerStyle`、`getItemLayout`、`onScrollBeginDrag`、`onScroll`、`ListEmptyComponent`（及其依赖的非稳定 `resource.retry`），`FlatList.render()` 照常触发，**回调调用次数 60 / 75 / 150 / 60 毫无下降**！
- **同时稳定 `renderItem` 与 `FlatList` 其余内联 props（`after`）**（完全避开第二批修改的分类恢复行 `144/181/196/284/342-344`）：`FlatList` `PureComponent` 真正跳过重绘：

| 场景（每轮动作） | 指标 | Baseline | 仅 `renderItem` | After（完整稳定 `FlatList` props） | 变化 |
| --- | --- | ---: | ---: | ---: | --- |
| **1a** 无关更新：`hasKey` 切换 ×2 | `flatListRenders` / `renderItemCalls` / `cardRenders` | 2 / **60** / 0 | 2 / **60** / 0 | **0 / 0 / 0** | 回调 **-100%** |
| | `profilerActualMs`（mean / p50 / p95） | 7.8 / 8 / 10 | 6.4 / 6 / 8 | **6.1 / 5 / 10** | -21.8% |
| **1b** 无关更新：`online` 切换 ×2 | `flatListRenders` / `renderItemCalls` / `cardRenders` | 2.2 / **66** / 0 | 2.5 / **75** / 0 | **0.1 / 3 / 0** | 回调 **-95.5%**（偶发 `useRecipeResource` 异步回写新数组） |
| **1c** 无关更新：AI 助手展开+3次草稿+收起 | `flatListRenders` / `renderItemCalls` / `cardRenders` | 5 / **150** / 0 | 5 / **150** / 0 | **0 / 0 / 0** | 回调 **-100%** |
| | `profilerActualMs`（mean / p50 / p95） | 10.1 / 9 / 16 | 8.6 / 8 / 11 | **6.9 / 7 / 8** | -31.7% |
| **2** 搜索（`鸡` → `鸡蛋` → 清空） | `flatListRenders` / `renderItemCalls` / `cardRenders` | 6 / 73 / 73 | 6 / 73 / 73 | 6 / 73 / 73 | 数据真实变化，保持一致 |
| | `profilerActualMs`（mean / p50 / p95） | 74.9 / 72 / 90 | 73.3 / 73 / 80 | 74.0 / 73 / 87 | 持平 |
| **3** 切分类（荤菜 → 素菜 → 全部） | `flatListRenders` / `renderItemCalls` / `cardRenders` | 6 / 90 / 90 | 6 / 90 / 90 | 6 / 90 / 90 | 数据真实变化，保持一致 |
| | `profilerActualMs`（mean / p50 / p95） | 35.3 / 32 / 47 | 37.0 / 36 / 53 | 33.2 / 27 / 56 | 持平略优 |
| **4** 进详情再返回 | `flatListRenders` / `renderItemCalls` / `coverCalls*` | 2 / **60** / 2.5 | 2 / **60** / 2.5 | **0 / 0 / 2.6** | 列表回调 **-100%**（`coverCalls*` 为详情页自身封面） |
| | `profilerActualMs`（mean / p50 / p95） | 13.7 / 11 / 19 | 10.7 / 11 / 12 | 13.1 / 14 / 16 | -4.4% |

---

## 3. P2-10 托管版冷启动（`accountScoped` 路径基线与瓶颈分析）

本轮仅交付基线测量与瓶颈判断，**保持恢复顺序与队列准入不变**。

### 3.1 观测口径与样本

- **双层口径**：
  1. **Node 真实磁盘 SQLite 分段基准**（[p2-10-coldstart-node.bench.ts](p2-10-coldstart-node.bench.ts)，[results-p2-10-node-baseline.json](results-p2-10-node-baseline.json)）：每轮从模板库复制全新 `.sqlite` 文件冷开，完整执行 `DatabaseSync` 打开 + `migrate` + `initializeSyncState` + `createAccountDatasetDatabases` + `AppDeps` 装配 + `resumeDataClear` + `recoverOnStartup` + `reconcileStartupAppends` + `loadLocalSnapshot(includePicker=true, includeKey=true)`，2 轮预热 + 15 轮实测；另采 SQL 语句数与 `EXPLAIN QUERY PLAN`。
  2. **React `accountScoped: true` 端到端冷启动**（[p2-10-coldstart-ui.bench.tsx](p2-10-coldstart-ui.bench.tsx)，[results-p2-10-ui-baseline.json](results-p2-10-ui-baseline.json)）：在 `AccountContext.Provider` 下挂载真实 `<App />`（进入 `useAppBoot({ accountScoped: true })`），测量各阶段至 `MoonlightHome` `state.kind === 'ready'` 提交完成以及 `startupReady` 后 +300ms 的 `queue:app_start` 准入，1 轮预热 + 5 轮实测。
- **数据库样本**：
  - `empty_first_boot`（340 KiB）：新建空库首次启动（尚无 `startup_meal_status_repair_v1` 标记）。
  - `empty_steady`（340 KiB）：空库二次启动（已有修复标记）。
  - `normal_history_90d`（1.27 MiB）：90 天历史（270 餐、360 照片、810 食物、360 已完成 `ai_jobs` 含 90 条已确认历史 `append:`、健康档案、90 条体重）。
  - `interrupted_and_pending_90d`（1.27 MiB）：在 90 天库上注入 2 条本机中断 `processing` 任务（`attempts=1` 与 `attempts=3`，均含 `reserved` 尝试与授权）、1 条已提交托管网关 `processing` 任务（含 `ai_gateway_operation:` 键）、2 条待收敛 `append:`（`append_review.status='pending'`，各 2 道待并入食物）。
  - `normal_history_365d`（4.13 MiB，扩展尺度探针）：365 天历史（1,095 餐、1,460 已完成 `ai_jobs` 含 365 条历史 `append:`）。
- **复现命令**（在 `health-ai-app/` 目录执行）：

```bash
node --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON ../docs/performance/evidence-p1-15-p2-9-p2-10/p2-10-coldstart-node.bench.ts
BENCH_ROUNDS=5 npx jest --config ../docs/performance/evidence-p1-15-p2-9-p2-10/jest.bench.config.cjs --runInBand p2-10-coldstart-ui.bench.tsx
```

### 3.2 分段耗时结果

#### A. Node 真实磁盘 SQLite 应用数据阶段（15 轮，p50 / p95 ms，括号内为 SQL 语句数）

| 阶段 | `empty_first_boot` | `empty_steady` | `normal_history_90d` | `interrupted_and_pending_90d` | `normal_history_365d` |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1a. 数据库打开、迁移与同步头初始化 | 0.560 / 0.862 (10) | 0.543 / 0.794 (10) | 0.542 / 0.892 (10) | 0.584 / 0.819 (10) | 0.625 / 0.781 (10) |
| 1b. `AppDeps` 装配 | 0.014 / 0.036 (0) | 0.005 / 0.014 (0) | 0.007 / 0.020 (0) | 0.009 / 0.011 (0) | 0.011 / 0.025 (0) |
| 2. 清除恢复 `resumeDataClear()` | 0.016 / 0.031 (2) | 0.012 / 0.044 (2) | 0.012 / 0.026 (2) | 0.014 / 0.017 (2) | 0.014 / 0.026 (2) |
| 3. 任务恢复 `recoverOnStartup()` | 0.250 / 0.795 (7) | 0.029 / 0.089 (3) | 0.031 / 0.089 (3) | 0.431 / 0.758 (10) | 0.035 / 0.065 (3) |
| 4. 追加记录收敛 `reconcileStartupAppends()` | 0.018 / 0.031 (1) | 0.013 / 0.031 (1) | **0.180 / 0.284 (1)** | **1.214 / 1.314 (29)** | **0.678 / 0.913 (1)** |
| 5. 首页快照读取 `loadLocalSnapshot()` | 0.166 / 0.331 (13) | 0.134 / 0.259 (13) | 0.355 / 0.576 (14) | 0.309 / 0.384 (14) | 0.412 / 0.712 (14) |
| **应用数据阶段总计（1a–5）** | **1.102 / 1.636** | **0.763 / 1.051** | **1.186 / 1.575** | **2.569 / 2.935** | **1.800 / 2.219** |

#### B. React `accountScoped: true` 端到端冷启动（5 轮，mean / p50 / p95 ms）

| 阶段 | `empty_steady` | `normal_history_90d` | `interrupted_and_pending_90d` |
| --- | ---: | ---: | ---: |
| 1. 依赖与数据库初始化 | 1.8 / 2 / 3 | 1.8 / 2 / 3 | 1.8 / 2 / 2 |
| 2. 清除恢复 `resumeDataClear()` | 0.2 / 0 / 1 | 0.2 / 0 / 1 | 0.0 / 0 / 0 |
| 3. `recoverOnStartup()` | 0.0 / 0 / 0 | 0.0 / 0 / 0 | 1.4 / 1 / 2 |
| 4. `reconcileStartupAppends()` | 0.2 / 0 / 1 | 0.2 / 0 / 1 | 3.0 / 3 / 3 |
| 5. 首页快照读取 `loadLocalSnapshot()` | 0.6 / 1 / 1 | 0.8 / 1 / 1 | 1.0 / 1 / 1 |
| 6. 界面就绪（快照完成 → `MoonlightHome ready` 提交） | **20.8 / 19 / 24** | **21.0 / 21 / 23** | **21.8 / 21 / 24** |
| **挂起到界面就绪总计（1–6）** | **24.4 / 22 / 29** | **24.6 / 25 / 27** | **30.0 / 29 / 33** |
| 首屏就绪 → 队列 `app_start` 准入 | 312.4 / 311 / 319 | 312.4 / 311 / 319 | 309.2 / 310 / 310 |

### 3.3 瓶颈判断、恢复正确性与桌面/真机边界

1. **真正阻塞首屏的步骤排序（桌面应用层）**：
   - 在 `useAppBoot(accountScoped=true)` 中，步骤 1→2→3→4→5 全部以串行 `await` 阻塞 `setReady(true)`（`StartupFallback` 撤下与 `MoonlightHome` 挂载），**其中**：
     - **桌面端总耗时大头是第 6 步界面就绪（~21 ms，占 73%–85%）**，即 React 首次构建 `AppRouter` + `MoonlightHome` + 隐藏 overlays 树。
     - **数据层随历史规模线性增长的最大瓶颈是第 4 步 `reconcileStartupAppends()`**：`EXPLAIN QUERY PLAN` 证实其查询使用 `idx_ai_jobs_state_locked (state='completed')` 扫描**全部历史已完成任务**，且 `idempotency_key LIKE 'append:%'`（SQLite 默认大小写不敏感 `LIKE` 无法走索引）对所有历史 `append:` 行逐条执行 `json_valid(result_json)` + `json_extract(...)`。即使 0 条待收敛，365 天库也从 0.013 ms 暴涨至 **0.678 ms**（41.6×，已超过开库+迁移与首页快照）；含 2 条待收敛时达 **1.214 ms**（29 条 SQL，占数据阶段 47%）。
     - **第 1a 步（开库/迁移检查/同步头初始化）** 稳定约 **0.54–0.63 ms**（10 条 SQL），**第 5 步（首页快照读取）** 约 **0.13–0.41 ms**（13–14 条 SQL，其中 `countFailedRecognition` 走 `SCAN meals USING INDEX idx_meals_captured`）。
     - **第 3 步 `recoverOnStartup()` 在常态无中断任务时已经很轻（0.029–0.035 ms，3 条只读索引查询）**，仅在首次建库无修复标记（0.250 ms，7 SQL）或确有中断任务（0.431 ms，10 SQL）时开写事务。因此常态下缩短 `recoverOnStartup()` 本身在桌面层面的边际收益极小（<0.04 ms），是否值得合并/延迟必须等第二批最终 SQLite 读写队列合入并在真机测量异步桥接 IPC 开销后再定。
2. **中断任务恢复与队列准入正确性（已验证）**：
   - `interrupted_and_pending_90d` 冷启动后：
     - 本机中断且未达上限任务 `job-int-requeue` → `queued`，其 `job_request_attempts.outcome` 与 `job_cost_consents.state` 均准确转为 `delivery_uncertain`。
     - 本机中断且已达上限任务 `job-int-exhausted`（`attempts=3`）→ `failed_final`。
     - 已提交托管网关任务 `job-gw-pending`（带 `ai_gateway_operation:`）→ **保持 `processing`**，未被误判为本机中断重排。
     - 2 条待收敛追加记录 `job-pending-append-0/2` → 均成功合并（`append_review.status='accepted'`，`meals.revision` 1→2）。
   - 全部 18 轮 E2E 冷启动严格按 `createAppDeps → resumeDataClear → recoverOnStartup → reconcileStartupAppends → loadLocalSnapshot → ui:home_ready → queue:app_start (+300ms)` 顺序执行，队列准入无提前触发。
3. **必须区分桌面可测 vs 第二批合入后/真机才可验证的结论**：
   - **本轮桌面已可确认**：SQL 执行计划与复杂度（特别是 `reconcileStartupAppends` 的历史全量 `completed` 扫描与 JSON 解析、`countFailedRecognition` 的索引扫描）、串行阶段顺序、无中断常态下 `recoverOnStartup` 的 O(1) 只读预检、恢复语义与队列准入时序。
   - **必须等第二批合入再复跑**：第二批重写了 `sqlDatabase.ts` 读写队列、`migrations.ts`、`mealRepository.ts` 与 `jobRunner.ts`，各阶段串行/并发排队开销与慢轮询 3 秒档需在最终实现上复测。
   - **必须等真机实测**：Android 进程冷启动、Hermes JS Bundle 加载与编译、Expo 模块与字体加载、`expo-secure-store` Keystore 解密（`AccountBoundary` 的 `auth.restore`）、`account_registry.sqlite` + 账号数据集的真实 `expo-sqlite` JNI/C++ 跨桥往返延迟（桌面 `node:sqlite` 无跨桥异步序列化成本，每条 SQL 仅几十微秒，而真机每次 `expo-sqlite` 桥接调用常在 0.3–1.5 ms，10–30 条串行 SQL 的放大效应须真机实测）、以及首屏原生视图排版与 GPU 首帧绘制时间。

---

## 4. 第二批合入后的复跑清单

1. **P2-10 托管冷启动复跑**：在合入第二批最终 `sqlDatabase.ts` / `migrations.ts` / `mealRepository.ts` / `AccountBoundary.tsx` 后，重跑 `p2-10-coldstart-node.bench.ts` 与 `p2-10-coldstart-ui.bench.tsx`，确认无待恢复任务时 `recoverOnStartup` / `reconcileStartupAppends` 的最终耗时，再决定是否优化无待恢复路径或为待收敛追加记录增加定向索引/标记。
2. **识别慢轮询 3 秒档评估**：在第二批最终 `jobRunner.ts`（含 `recognitionTiming.ts`）上对照现有轮询阶梯与 3 秒档，量化「完成感知延迟（p50/p95）」与「单次识别额外请求数 / 后端负载」。
3. **P1-15 `usePhotoCapture` 路径收口**：第二批合入 `usePhotoCapture.ts` 与 `MealRoute.tsx` 后，评估 `usePhotoCapture` 返回值 `useMemo` + `memo(AlbumBackfill)` + `memo(CameraOverlay)`，复跑 `p1-15-hooks.bench.tsx` 验证隐藏态 `DatePickerSheet` 从 1–5 次降至 0 次。
4. **P2-9 食谱列表合并后回归**：与第二批 `RecipesScreen.tsx` 合入后，复跑 `__tests__/ui/recipes.test.tsx`（含「失效食谱分类在恢复时回退到全部」）及 `p2-9-recipes.bench.tsx`。
5. **真机首屏冷启动实测**：在托管 APK（Android 真机）上采集 `AccountBoundary`（`auth.restore` + `account_registry` + `activateAccountDataset`）至 `useAppBoot` 首屏绘制完成的真实 wall-clock 分段耗时。
