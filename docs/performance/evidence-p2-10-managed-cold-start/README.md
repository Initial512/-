# P2-10 托管冷启动：四组固定场景对照（SQLite v21）

2026-12-01（北京时间）。分支 `codex/managed-cold-start`，未合入 master，未推送。

| 项目 | 值 |
| --- | --- |
| 基线 | `cb95be8e30ca6678a5901883f1dc15eeee514545`（master，迁移版本 21） |
| 候选源码 | `dce4a02432044e73b2b69299bb4b9eb2f5d9c30d`（含中间提交 `a1824a50ffb43909a7eb2c2931dfbfff6466a6b3`） |
| 证据脚本提交 | 第 6 节 `EV_COMMIT` 固定的完整 SHA：含修正版 `report.mjs`；其后的提交只改本 README。证据提交只动本目录，源码与 `dce4a02` 相同 |
| 环境 | macOS arm64，Node.js `v24.22.1`（内置 `node:sqlite`），React `19.3.0`，React Native `0.88.1`，Jest `30.5.2` + `jest-expo`，`@testing-library/react-native` `14.1.0` |
| 两种模式 | 普通 Node（不设 `QINGSHI_DISABLE_NODE_ASYNC_CONTEXT`）与 `QINGSHI_DISABLE_NODE_ASYNC_CONTEXT=1` |
| 测量脚本 | [managed-coldstart.bench.tsx](managed-coldstart.bench.tsx)（SHA-256 `d95d6bd7e70f70975b53e6f1f467fe3841c42337749023fe02d76b82db95e2a0`），[report.mjs](report.mjs)，[precheck-micro.ts](precheck-micro.ts) |
| 原始结果 | [runs/](runs/)；每份 JSON 记录源码 SHA、源码范围是否干净、脚本 SHA-256、Node 版本与模式 |

## 1. 改动

只动「启动任务恢复」：`recoverInterruptedJobs(..., sweepAllMeals=true)`，也就是 `recoverOnStartup()` 的冷启动路径。

1. 租约过期的本机任务、修复标记、在途餐食，原来是三条只读 SQL，合成一条。
2. 没有过期任务、也不需修复时，若有在途餐食，再读一次镜像是否会变。会变才开写事务；不会变就直接返回。原来这种情况总要开 `BEGIN IMMEDIATE`，跑一条不改任何行的 `UPDATE`，再 `COMMIT`，并触发一次同步写通知。
3. 镜像判断与 `syncMealStatusFromJobs` 共用同一段 SQL 片段 `MEAL_STATUS_DRIFT`；`UPDATE` 文本逐字节不变（改前改后对两种调用形态的 SHA-256 相同）。

未改：`useAppBoot` 的调用顺序、`clearData.ts`、`startupQueries.ts`、`homeSnapshot.ts`、`jobRunner.ts`（2 秒慢轮询原样）、任何界面文件。

### 为什么分两次提交

`a1824a5` 把镜像判断也塞进常跑的那一条预检。四组对照里调用数已经下降，但「已有数据」组的任务恢复段在桌面上略慢。单语句测量（[precheck-micro.ts](precheck-micro.ts)，每次重新编译语句，与 expo-sqlite 每次调用编译一致）给出原因：

| 形态（90 天历史、无在途任务） | SQL 字符数 | 每次编译+执行 p50 / p95 µs | 复用编译 p50 / p95 µs |
| --- | ---: | ---: | ---: |
| 基线三条 | — | 13.0 / 24.2 | 4.2 / 6.7 |
| `a1824a5` 一条（含镜像判断） | 2162 | 37.5 / 56.6 | 5.0 / 8.0 |
| `dce4a02` 一条（短预检） | 513 | 13.0 / 19.8 | 3.0 / 5.0 |

镜像判断的 `CASE` 很长，编译成本高。`dce4a02` 只在有在途餐食时才编译它，没有在途任务的常见冷启动不再多付这部分。数据：[runs/precheck-micro-dce4a02.json](runs/precheck-micro-dce4a02.json)。这张表是脚本自身的输出：3000 次计时升序后取第 1501、2851 个值，三种形态用同一取法；它不进入第 3 节的基线 / 候选对照。

## 2. 四组场景与口径

| 组 | 固定数据 | 对应旧归档 |
| --- | --- | --- |
| 首次建库 | 空路径，开库即 v0→v21 迁移与同步头初始化 | `empty_fresh_unmigrated` |
| 已有数据 | 90 天历史：270 餐、360 照片、810 食物、360 已完成任务（90 条已采纳加拍）、健康档案、90 条体重；修复标记已写 | `normal_history_90d` |
| 存在待恢复识别任务 | 已有数据 + 1 条托管网关已提交未回结果的任务：`processing`，`ai_gateway_operation:<jobId>` 已落库，预留请求 `reserved`，授权 `granted` | 新增；旧归档的混合组见第 4 节 |
| 清除中断后重开 | 已有数据 + `data_clear_progress` 停在 `scan_pending_v1`（意图已落库、业务数据尚未删除）+ 磁盘上 360 张照片文件 | 新增 |

- **路径**：真实 `App`（`accountScoped`），`useAppBoot` → `resumeDataClear` → `recoverOnStartup` → `reconcileStartupAppends` → 首页快照 → `MoonlightHome` ready。数据库是磁盘 `node:sqlite`，经 `createAccountDatasetDatabases` 套上生产同款租约与同步写通知。`createAppDeps` 改为打开本轮库并执行 `migrate` + `initializeSyncState`，等价于 `activateAccountDataset`（阶段 1）。
- **首屏就绪耗时**：从挂载到 `MoonlightHome` 收到 `ready` 的 effect，计时用 `process.hrtime`（jest-expo 里 `performance.now()` 只有整毫秒）。
- **SQLite 执行器调用数**：每次 `execAsync`、`runAsync`、`getFirstAsync`、`getAllAsync` 记 1 次，`BEGIN`、`COMMIT` 同样计入，与旧归档口径相同。「首屏前」= 阶段 0–6；「useAppBoot 段」= 阶段 2–6（不含数据集打开）。
- **首屏之后**：放行真实 `jobRunner` 的 `app_start` 准入。假网关记录每个请求的方法与 operationId。
- **每轮核对**（任一不符即中止，不写结果）：阶段顺序；首屏快照与此刻库内当日看板逐字段相同；准入在首屏 300 ms 之后；网关 POST 为 0；租约关闭后拒绝访问；另一账号数据集逐字节不变；按组核对迁移版本与修复标记、历史行数、清除结果、恢复任务的终态。
- **统计方法**：每组 2 轮预热 + 30 轮实测。[report.mjs](report.mjs) 从每轮原始值（JSON 的 `raw`）重新计算全部耗时统计，只在输出时统一舍入到 0.01 ms，不读 JSON 里已舍入的汇总字段。
  - 分位数只用一种算法：最近秩法，升序后取第 ⌈p/100 × n⌉ 个值，与测量脚本的 `stats()` 相同（n = 30 时 p50 是第 15 个）。
  - 基线 p50、候选 p50、p50 差（候选 p50 − 基线 p50），以及 bootstrap 每次重抽样的 p50，都用这一个 `p50()`。
  - 95% 区间：固定种子 `20261201`，10000 次有放回重抽样（每次先抽候选、再抽基线，各 30 个），取差值的 2.5 / 97.5 分位（同一算法）。表中 `-0.00` 表示大于 −0.005 的负数，区间含 0。
  - 执行器调用数每轮恒定（JSON 中按轮去重后只有一个值）。
  - 原始 JSON 里只有「准入距首屏」在测量时已舍入到 0.001 ms，其余耗时是未舍入值。

## 3. 结果

<!-- report:start -->

由 `node report.mjs` 生成（读取本目录 `runs/`）。

#### 普通 Node（基线 `cb95be8e30ca6678a5901883f1dc15eeee514545` → 候选 `dce4a02432044e73b2b69299bb4b9eb2f5d9c30d`）

| 组 | 首屏前执行器调用 基线 → 候选 | 其中 useAppBoot 段（清除恢复至快照） | 任务恢复段 | 首屏前同步写通知 | 首屏就绪 p50 / p95 / 均值 ms 基线 | 候选 | p50 差 ms（95% 区间） | 区间含 0 | 首屏快照 SHA-256 一致 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: | :---: |
| 首次建库 | 119 → 118 | 23 → 22 | 7 → 6 | 1 → 1 | 32.06 / 43.33 / 31.61 | 31.39 / 34.96 / 31.81 | -0.67（-2.38 ~ 4.03） | 是 | 是 |
| 已有数据 | 30 → 28 | 20 → 18 | 3 → 1 | 0 → 0 | 25.62 / 30.22 / 25.30 | 24.38 / 31.80 / 24.00 | -1.23（-2.75 ~ -0.09） | 否 | 是 |
| 存在待恢复识别任务 | 33 → 29 | 23 → 19 | 6 → 2 | 1 → 0 | 20.59 / 26.15 / 20.65 | 21.51 / 27.68 / 22.14 | 0.92（-0.00 ~ 2.30） | 是 | 是 |
| 清除中断后重开 | 70 → 69 | 60 → 59 | 7 → 6 | 17 → 17 | 66.96 / 105.10 / 76.96 | 67.61 / 72.49 / 66.68 | 0.65（-17.31 ~ 2.58） | 是 | 是 |

分阶段 p50 ms（基线 → 候选）：

| 组 | 1 数据集打开 | 2 清除恢复 | 3 任务恢复 | 4 追加收敛 | 5 首页快照 | 6 快照到首屏渲染 | 首屏后到 app_start 准入 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 首次建库 | 12.64 → 12.41 | 0.06 → 0.07 | 0.42 → 0.45 | 0.05 → 0.06 | 0.39 → 0.42 | 17.56 → 17.33 | 303.81 → 304.14 |
| 已有数据 | 1.71 → 1.41 | 0.06 → 0.06 | 0.12 → 0.10 | 0.27 → 0.23 | 0.85 → 0.79 | 21.46 → 21.01 | 304.25 → 304.17 |
| 存在待恢复识别任务 | 1.24 → 1.23 | 0.05 → 0.05 | 0.33 → 0.22 | 0.20 → 0.23 | 0.69 → 0.80 | 17.19 → 18.18 | 303.88 → 303.95 |
| 清除中断后重开 | 1.14 → 1.03 | 52.50 → 51.52 | 0.33 → 0.36 | 0.04 → 0.04 | 0.28 → 0.27 | 14.41 → 12.55 | 303.70 → 303.71 |

分阶段执行器调用（基线 → 候选，每轮恒定）：

| 组 | 1 数据集打开 | 2 清除恢复 | 3 任务恢复 | 4 追加收敛 | 5 首页快照 | 6 快照到首屏渲染 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 首次建库 | 96 → 96 | 2 → 2 | 7 → 6 | 1 → 1 | 13 → 13 | 0 → 0 |
| 已有数据 | 10 → 10 | 2 → 2 | 3 → 1 | 1 → 1 | 14 → 14 | 0 → 0 |
| 存在待恢复识别任务 | 10 → 10 | 2 → 2 | 6 → 2 | 1 → 1 | 14 → 14 | 0 → 0 |
| 清除中断后重开 | 10 → 10 | 39 → 39 | 7 → 6 | 1 → 1 | 13 → 13 | 0 → 0 |

#### QINGSHI_DISABLE_NODE_ASYNC_CONTEXT=1（基线 `cb95be8e30ca6678a5901883f1dc15eeee514545` → 候选 `dce4a02432044e73b2b69299bb4b9eb2f5d9c30d`）

| 组 | 首屏前执行器调用 基线 → 候选 | 其中 useAppBoot 段（清除恢复至快照） | 任务恢复段 | 首屏前同步写通知 | 首屏就绪 p50 / p95 / 均值 ms 基线 | 候选 | p50 差 ms（95% 区间） | 区间含 0 | 首屏快照 SHA-256 一致 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: | :---: |
| 首次建库 | 119 → 118 | 23 → 22 | 7 → 6 | 1 → 1 | 33.20 / 38.29 / 32.86 | 32.95 / 34.87 / 32.36 | -0.25（-1.74 ~ 0.88） | 是 | 是 |
| 已有数据 | 30 → 28 | 20 → 18 | 3 → 1 | 0 → 0 | 24.95 / 31.30 / 25.25 | 25.62 / 28.53 / 25.28 | 0.67（-0.26 ~ 1.19） | 是 | 是 |
| 存在待恢复识别任务 | 33 → 29 | 23 → 19 | 6 → 2 | 1 → 0 | 21.00 / 25.41 / 22.35 | 20.77 / 24.43 / 20.89 | -0.23（-0.77 ~ 0.47） | 是 | 是 |
| 清除中断后重开 | 70 → 69 | 60 → 59 | 7 → 6 | 17 → 17 | 65.80 / 78.31 / 67.76 | 64.61 / 74.09 / 65.54 | -1.19（-2.34 ~ 0.75） | 是 | 是 |

分阶段 p50 ms（基线 → 候选）：

| 组 | 1 数据集打开 | 2 清除恢复 | 3 任务恢复 | 4 追加收敛 | 5 首页快照 | 6 快照到首屏渲染 | 首屏后到 app_start 准入 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 首次建库 | 12.69 → 12.20 | 0.06 → 0.07 | 0.43 → 0.48 | 0.05 → 0.06 | 0.40 → 0.42 | 18.38 → 18.53 | 303.79 → 304.08 |
| 已有数据 | 1.56 → 1.52 | 0.06 → 0.06 | 0.11 → 0.10 | 0.27 → 0.30 | 0.93 → 0.93 | 21.31 → 21.96 | 304.32 → 304.43 |
| 存在待恢复识别任务 | 1.28 → 1.18 | 0.05 → 0.05 | 0.33 → 0.19 | 0.21 → 0.21 | 0.71 → 0.73 | 17.76 → 17.77 | 304.11 → 303.76 |
| 清除中断后重开 | 1.02 → 1.01 | 50.85 → 49.20 | 0.32 → 0.33 | 0.04 → 0.04 | 0.27 → 0.27 | 12.39 → 12.67 | 303.81 → 303.55 |

分阶段执行器调用（基线 → 候选，每轮恒定）：

| 组 | 1 数据集打开 | 2 清除恢复 | 3 任务恢复 | 4 追加收敛 | 5 首页快照 | 6 快照到首屏渲染 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 首次建库 | 96 → 96 | 2 → 2 | 7 → 6 | 1 → 1 | 13 → 13 | 0 → 0 |
| 已有数据 | 10 → 10 | 2 → 2 | 3 → 1 | 1 → 1 | 14 → 14 | 0 → 0 |
| 存在待恢复识别任务 | 10 → 10 | 2 → 2 | 6 → 2 | 1 → 1 | 14 → 14 | 0 → 0 |
| 清除中断后重开 | 10 → 10 | 39 → 39 | 7 → 6 | 1 → 1 | 13 → 13 | 0 → 0 |

#### 正确性核对（每轮均通过，下表取第一轮实测）

| 运行 | 组 | 阶段顺序 | 首屏快照=库内当日看板 | 首屏餐食 | 准入距首屏 ms | 网关 POST | 网关 GET（operationId） | 识别结果 | 其他账号数据集 | 租约关闭后拒绝 |
| --- | --- | :---: | :---: | --- | ---: | ---: | --- | --- | :---: | :---: |
| baseline-cb95be8-disabled | 首次建库 | 一致 | 是 | 无 | 303.44 | 0 | 无 | — | 未变 | 是 |
| baseline-cb95be8-disabled | 已有数据 | 一致 | 是 | meal-0-2:completed、meal-0-1:completed、meal-0-0:completed | 302.97 | 0 | 无 | — | 未变 | 是 |
| baseline-cb95be8-disabled | 存在待恢复识别任务 | 一致 | 是 | meal-0-2:completed、meal-gw-pending:processing、meal-0-1:completed、meal-0-0:completed | 303.68 | 0 | job-gw-pending | completed / succeeded / 食物 1 | 未变 | 是 |
| baseline-cb95be8-disabled | 清除中断后重开 | 一致 | 是 | 无 | 303.65 | 0 | 无 | — | 未变 | 是 |
| baseline-cb95be8-normal | 首次建库 | 一致 | 是 | 无 | 304.77 | 0 | 无 | — | 未变 | 是 |
| baseline-cb95be8-normal | 已有数据 | 一致 | 是 | meal-0-2:completed、meal-0-1:completed、meal-0-0:completed | 304.55 | 0 | 无 | — | 未变 | 是 |
| baseline-cb95be8-normal | 存在待恢复识别任务 | 一致 | 是 | meal-0-2:completed、meal-gw-pending:processing、meal-0-1:completed、meal-0-0:completed | 303.71 | 0 | job-gw-pending | completed / succeeded / 食物 1 | 未变 | 是 |
| baseline-cb95be8-normal | 清除中断后重开 | 一致 | 是 | 无 | 304.39 | 0 | 无 | — | 未变 | 是 |
| candidate-dce4a02-disabled | 首次建库 | 一致 | 是 | 无 | 302.75 | 0 | 无 | — | 未变 | 是 |
| candidate-dce4a02-disabled | 已有数据 | 一致 | 是 | meal-0-2:completed、meal-0-1:completed、meal-0-0:completed | 304.76 | 0 | 无 | — | 未变 | 是 |
| candidate-dce4a02-disabled | 存在待恢复识别任务 | 一致 | 是 | meal-0-2:completed、meal-gw-pending:processing、meal-0-1:completed、meal-0-0:completed | 303.61 | 0 | job-gw-pending | completed / succeeded / 食物 1 | 未变 | 是 |
| candidate-dce4a02-disabled | 清除中断后重开 | 一致 | 是 | 无 | 303.55 | 0 | 无 | — | 未变 | 是 |
| candidate-dce4a02-normal | 首次建库 | 一致 | 是 | 无 | 304.18 | 0 | 无 | — | 未变 | 是 |
| candidate-dce4a02-normal | 已有数据 | 一致 | 是 | meal-0-2:completed、meal-0-1:completed、meal-0-0:completed | 303.66 | 0 | 无 | — | 未变 | 是 |
| candidate-dce4a02-normal | 存在待恢复识别任务 | 一致 | 是 | meal-0-2:completed、meal-gw-pending:processing、meal-0-1:completed、meal-0-0:completed | 303.56 | 0 | job-gw-pending | completed / succeeded / 食物 1 | 未变 | 是 |
| candidate-dce4a02-normal | 清除中断后重开 | 一致 | 是 | 无 | 302.69 | 0 | 无 | — | 未变 | 是 |

<!-- report:end -->

### 读法

- 执行器调用：四组都下降，改动只落在任务恢复段。「存在待恢复识别任务」组首屏前不再开写事务，也不再发同步写通知。
- 首屏就绪耗时：桌面数据未显示稳定的首屏提速。8 个对照（4 组 × 2 种模式）里 7 个的 95% 区间含 0。
  - 唯一不含 0 的是普通 Node 下「已有数据」：−1.23 ms（−2.75 ~ −0.09）。同组在 `QINGSHI_DISABLE_NODE_ASYNC_CONTEXT=1` 下是 +0.67 ms（−0.26 ~ 1.19），方向相反。
  - 普通 Node 下「存在待恢复识别任务」+0.92 ms 的区间下限是 −0.0017 ms（表中 `-0.00`），刚好含 0。
  - 首屏耗时主要是阶段 6 的 React 渲染（约 12–22 ms），数据阶段都在 1 ms 以内（清除组的清除恢复约 50 ms 除外，本次未改）。
- 任务恢复段：「存在待恢复识别任务」p50 0.33 → 0.22 ms（普通）、0.33 → 0.19 ms（关闭异步上下文）；其余组持平。
- 真机：`node:sqlite` 同步执行、没有跨线程往返。expo-sqlite 每次调用都要经原生线程往返，省下的调用在真机上的绝对收益须在 Android / Hermes 上实测，本次后置。

## 4. 已归档基线复跑（旧脚本，原样）

旧脚本 [p2-10-coldstart-node.bench.ts](../evidence-p1-15-p2-9-p2-10/p2-10-coldstart-node.bench.ts)（15 轮）与 [p2-10-coldstart-ui.bench.tsx](../evidence-p1-15-p2-9-p2-10/p2-10-coldstart-ui.bench.tsx)（5 轮）分别在两份干净检出上运行，结果在 `runs/archived-*.json`。旧脚本直接依次调用各阶段函数。

Node 数据阶段（执行器调用合计 / 任务恢复段调用 / 任务恢复 p50·p95 ms / 数据阶段合计 p50·p95 ms，基线 → 候选）：

| 夹具 | 普通 Node | `QINGSHI_DISABLE_NODE_ASYNC_CONTEXT=1` |
| --- | --- | --- |
| 全新空库（含首次迁移） | 119→118；7→6；0.242/0.471→0.244/0.374；7.369/8.179→6.925/7.214 | 119→118；7→6；0.365/0.537→0.298/0.519；10.493/11.652→8.593/10.798 |
| 已迁移空库（缺修复标记） | 33→32；7→6；0.312/0.466→0.232/0.378；1.211/1.476→1.031/1.492 | 33→32；7→6；0.321/0.732→0.306/0.433；1.525/2.346→1.252/1.651 |
| 稳态空库 | 29→27；3→1；0.053/0.139→0.030/0.060；1.167/1.430→0.715/0.991 | 29→27；3→1；0.046/0.073→0.045/0.070；1.121/1.570→1.066/1.421 |
| 90 天正常历史 | 30→28；3→1；0.046/0.102→0.027/0.051；1.476/1.878→1.160/1.390 | 30→28；3→1；0.055/0.079→0.034/0.079；1.634/2.207→1.279/1.580 |
| 90 天含中断 + 待收敛（2 条本机中断、1 条网关在途、2 条待收敛加拍） | 65→63；10→8；0.488/0.786→0.466/0.705；3.319/4.178→3.199/3.416 | 65→63；10→8；0.521/0.753→0.465/0.663；3.563/6.094→3.076/3.972 |
| 365 天正常历史 | 30→28；3→1；0.039/0.053→0.047/0.097；1.920/2.303→2.213/2.307 | 30→28；3→1；0.048/0.137→0.036/0.062；2.775/3.054→1.888/2.036 |

表中数值直接取旧脚本自身 JSON 的 `p50Ms` / `p95Ms` 字段（旧脚本同样用最近秩法，输出时已舍入到 0.001 ms），没有经 `report.mjs` 重算。

旧脚本内置的恢复断言在两份检出上都通过：本机中断 `attempts=1` → `queued`、`attempts=3` → `failed_final`、网关在途保持 `processing`、两条加拍并入、修订号 1 → 2。旧 UI 脚本每轮的阶段顺序在基线与候选上相同。

## 5. 未做的事（依据数据）

| 候选 | 首屏前调用 | 结论 |
| --- | ---: | --- |
| 把日历 / 补记下限两条读取延后到首屏后 | 2 | 不做。首页渲染不用它们，但 `useLocalSnapshot` 不在范围内；`app-lifecycle-refresh.test.tsx` 的「cold boot displays a complete snapshot」要求首屏前只读一次完整快照，延后会多一次整份快照读取。 |
| 把追加收敛的全表扫描并进恢复预检 | 1 | 不做。它的失败只记警告、不挡启动；并进恢复预检后，失败会变成启动失败，并要改 `recoverOnStartup` 的返回值。 |
| 追加收敛扫描改走 `idempotency_key` 区间 | 0（只省时间） | 不做。365 天库单条约 0.60 → 0.35 ms（临时探针，未归档），但要靠 `+j.state` 关掉状态索引，并改 `LIKE` 语义，收益小。 |
| 清除恢复的两条读取合一 | 1 | 不在范围。`clearData.ts` 未动，清除恢复顺序保持原样。 |
| 首页快照两段只读事务的 `BEGIN` / `COMMIT` | 4 | 不在范围。快照与 30 秒心跳共用。 |

## 6. 复跑命令

只用完整提交 SHA，不依赖任何分支名；删掉 `codex/managed-cold-start` 后照样能跑。输出全部写到新建的临时目录，不碰本目录的 `runs/`。

```bash
set -euo pipefail
REPO="${REPO:-/Users/initial512/Desktop/AI健康APP}"                # 任何含下面三个提交的本机克隆
NODE_MODULES="${NODE_MODULES:-$REPO/health-ai-app/node_modules}"    # 已安装依赖的 health-ai-app/node_modules
EV_COMMIT=40ee002032d553ac860207f828fd01f3769f769e                  # 含修正版脚本的固定提交
BASE=cb95be8e30ca6678a5901883f1dc15eeee514545
CAND=dce4a02432044e73b2b69299bb4b9eb2f5d9c30d
ROUNDS="${ROUNDS:-30}"; WARMUP="${WARMUP:-2}"                        # 冒烟复跑可调小
ARCHIVED_NODE_ROUNDS="${ARCHIVED_NODE_ROUNDS:-15}"; ARCHIVED_UI_ROUNDS="${ARCHIVED_UI_ROUNDS:-5}"
for sha in $EV_COMMIT $BASE $CAND; do git -C "$REPO" cat-file -e "$sha^{commit}"; done
WORK=$(mktemp -d "${TMPDIR:-/tmp}/p2-10-repro.XXXXXX"); OUT="$WORK/runs"; mkdir -p "$OUT"
# 先写成文件再解包：管道里 tar 提前收尾时，pipefail 会把 git archive 的 SIGPIPE 当成失败。
git -C "$REPO" archive -o "$WORK/evidence.tar" "$EV_COMMIT" docs/performance/evidence-p2-10-managed-cold-start

for sha in $BASE $CAND; do
  wt="$WORK/wt-${sha:0:7}"
  git -C "$REPO" worktree add --detach "$wt" "$sha"
  ln -s "$NODE_MODULES" "$wt/health-ai-app/node_modules"
  tar -x -f "$WORK/evidence.tar" -C "$wt"
  # 源码范围必须干净，否则不要把结果标成该 SHA
  test -z "$(git -C "$wt" status --porcelain -- health-ai-app/App.tsx health-ai-app/src)" || { echo "dirty $wt"; exit 1; }
done

run() { # $1=短 SHA  $2=标签  $3=normal|disabled
  cd "$WORK/wt-$1/health-ai-app"
  if [ "$3" = disabled ]; then M="QINGSHI_DISABLE_NODE_ASYNC_CONTEXT=1"; else M=""; fi
  env -u QINGSHI_DISABLE_NODE_ASYNC_CONTEXT $M BENCH_LABEL=$2 BENCH_ROUNDS=$ROUNDS BENCH_WARMUP=$WARMUP BENCH_OUT="$OUT/managed-$2-$3.json" \
    npx jest --config ../docs/performance/evidence-p2-10-managed-cold-start/jest.bench.config.cjs --runInBand
  A=../docs/performance/evidence-p1-15-p2-9-p2-10
  env -u QINGSHI_DISABLE_NODE_ASYNC_CONTEXT $M BENCH_LABEL=$2 BENCH_ROUNDS=$ARCHIVED_NODE_ROUNDS BENCH_OUT="$OUT/archived-node-$2-$3.json" \
    node --import ./__tests__/helpers/externalNetworkGuard.cjs --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON $A/p2-10-coldstart-node.bench.ts
  env -u QINGSHI_DISABLE_NODE_ASYNC_CONTEXT $M BENCH_LABEL=$2 BENCH_ROUNDS=$ARCHIVED_UI_ROUNDS BENCH_OUT="$OUT/archived-ui-$2-$3.json" \
    npx jest --config $A/jest.bench.config.cjs --runInBand p2-10-coldstart-ui.bench.tsx
}
# 交替运行，减少机器状态漂移
run cb95be8 baseline-cb95be8 normal;  run dce4a02 candidate-dce4a02 normal
run cb95be8 baseline-cb95be8 disabled; run dce4a02 candidate-dce4a02 disabled

(cd "$WORK/wt-dce4a02/health-ai-app" && node --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
  ../docs/performance/evidence-p2-10-managed-cold-start/precheck-micro.ts > "$OUT/precheck-micro-dce4a02.json")
node "$WORK/wt-dce4a02/docs/performance/evidence-p2-10-managed-cold-start/report.mjs" "$OUT"

for sha in $BASE $CAND; do git -C "$REPO" worktree remove --force "$WORK/wt-${sha:0:7}"; done
echo "outputs: $OUT"
```

只从归档 `runs/` 重新生成第 3 节表格（不带参数，读取 `report.mjs` 旁边的 `runs/`；路径含中文也可）：

```bash
cd docs/performance/evidence-p2-10-managed-cold-start && node report.mjs
```

## 7. 回归（候选 `dce4a02`，两种模式结果相同）

| 项目 | 命令（在 `health-ai-app/`） | 结果 |
| --- | --- | --- |
| Node 全量（含全部真实 SQLite 专项） | `npm test` | 971 项，970 通过，1 失败：`home-date.test.ts:49`（`HomeCalendar.tsx` 源码文本断言）；基线 `cb95be8` 同样失败（965 项，964 通过），与本改动无关 |
| 启动恢复专项 | `node --import ./__tests__/helpers/externalNetworkGuard.cjs --test __tests__/startup-maintenance-c6c7.test.ts __tests__/persistence.test.ts` | 44 / 44 |
| 指定 UI 回归 | `npx jest --config jest.config.cjs --runInBand __tests__/app-lifecycle-refresh.test.tsx __tests__/router-dispatch.test.tsx __tests__/ui/recognition-ui-to-queue.test.tsx __tests__/startup-state.test.tsx __tests__/ui/startup-screen.test.tsx __tests__/app-storage-isolation.test.tsx __tests__/home-snapshot.test.tsx` | 7 套 64 / 64 |
| UI 全量 | `npm run test:ui` | 49 套 536 / 536 |
| 类型 / 规范 / 架构 | `npm run typecheck`、`npm run lint`、`npm run audit` | 全部通过 |
| 空白 | `git diff --check cb95be8 HEAD` | 通过 |

新增或改动的断言：

- `startup-maintenance-c6c7.test.ts`：无在途任务的冷启动只读 1 条（原 3 条）；托管在途任务镜像一致时只读 2 条、不写、不发同步通知、operationId 与任务行原样；5 种在途状态下预检与定向同步一致，冷启动后再同步一次不改任何行。
- `recognition-ui-to-queue.test.tsx`：账号数据集冷启动，首屏显示「识别中」，首次查询前没有任何写入，准入后只有 1 次 `GET`（原 operationId）、0 次 `POST`，结果并入、预留记为 `succeeded`、授权不变。
- 在基线上跑新测试：上述计数断言全部失败；UI 用例只在「首次查询前没有写入」一处失败，首屏与 operationId 断言在基线上同样通过。

## 8. 后置

- Android / Hermes 真机：冷启动首屏、expo-sqlite 原生往返的绝对耗时。
