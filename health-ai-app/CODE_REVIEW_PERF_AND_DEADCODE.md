# 代码审查：性能瓶颈 / 潜在 Bug / 死代码与冗余

审查时间：2026-11-04
审查范围：`health-ai-app/src/**`（94 个 .ts/.tsx）+ `App.tsx` + `modules/native-config`（约 7,860 行生产代码）
基线检查：`npx tsc --noEmit` 通过；`npx eslint src App.tsx` 0 问题。
**本文只做识别与建议，未修改任何业务代码。**

---

## 0. 结论摘要

| 级别 | 数量 | 类别 | 代表问题 |
|---|---|---|---|
| 高 | 4 | 性能 | 空闲每 30 秒一次全表写事务；前台轮询按"全量快照"重算；详情页被全局版本号反复重查；同一日汇总算两遍 |
| 中 | 5 | Bug / 行为 | 相册缩略图从不申请媒体权限；`openMe` 对未实现入口静默无响应；5/8 功能开关是死配置；`retry_wait` 按钮禁用条件疑似反了 |
| 中 | 3 | 冗余 | 25 行 SQL 复制 3 份；餐食状态 CASE 复制 3 份；两套 transport gate 并存 |
| 低 | 12 | 死代码 | 5 个导出完全无人使用；7 个导出只有测试在用 |

核心判断：**代码本身质量不差**（类型严格、事务边界清晰、费用授权链路完整），主要问题集中在两类：
1. **"刷新"用的是最重的实现**——任何事件都重建整个本地快照，而不是按需增量；
2. **数据层缺少索引与局部更新**——全表 UPDATE、按行相关子查询、非虚拟化长列表。

---

## 1. 性能瓶颈

### P-1（高）空闲心跳每 30 秒执行一次全表写事务

**证据链**
- `App.tsx:294`：`setInterval(() => runQueue(deps, 'due_check'), 30_000)`，无论有没有待办任务。
- `jobRunner.ts:92`：`doRun()` 第一行无条件 `recoverInterruptedJobs(...)`——在检查 Key、在线状态、待办数量之前。
- `mealRepository.ts:276-299`：4 条 UPDATE + **无条件** `syncMealStatusFromJobs(txn, now)`（第 295 行）。
- `mealRepository.ts:308-317`：该函数对**所有未删除餐食**执行 UPDATE，每行带一个相关子查询，并改写 `updated_at = now`。

**影响**
即使 0 条待办、没有配置 Key，每个 30 秒周期仍会：`BEGIN IMMEDIATE` → 4 条 UPDATE（0 行）→ 全表餐食 UPDATE → `COMMIT`。
餐食 1,000 条时 = 每分钟约 2,000 行写入。WAL 持续增长、低端机周期性卡顿、耗电增加。

**建议**
1. `recoverInterruptedJobs` 只在"进程可能中断过"的场景调用（冷启动、后台恢复超过 `PROCESSING_LEASE_MS`），不要放在每次 `doRun` 开头；
2. 函数内先 `SELECT COUNT(*) FROM ai_jobs WHERE state='processing' AND locked_at<=?`，为 0 直接 return，不写库；
3. `syncMealStatusFromJobs` 只在 `changes > 0` 时执行；
4. 心跳本身改为"有 pending 任务才跑"：`SELECT 1 FROM ai_jobs WHERE state IN ('queued','retry_wait') LIMIT 1`。

---

### P-2（高）前台轮询按"全量快照"重算，且不区分当前页面

**证据链**
- `App.tsx:300-304`：`setInterval(refresh, running ? 2_000 : 30_000)`，**不判断当前路由**。
- `App.tsx:275-281`：`AppState === 'active'` 时同时触发 `refresh()` 和 `refreshRecordsAll()`。
- `localSnapshot.ts:9-18`：单次 `refresh` 并发 7 项 —— `loadPlanningState`（事务内 5 条查询）、`loadDashboard`（逐餐 4 个相关子查询）、`readKeyStatus`、`countFailedRecognition`、`listRecordDates('0001-01-01', today)`（DISTINCT 全表）、`loadDateFloorSources`。
- `keySetup.ts:189-195` + `apiKeyStore.ts:51-59`：`readKeyStatus` 内部实际触发 **5 次 SecureStore 读取**（`status` 1 次；`verifiedAt → verifiedInstance` 3+1 次）。
- 识别进行中（`running === true`）上述全部每 **2 秒**执行一次。

**影响**
- 停在饮食页/详情页时，仍在反复重算**首页**的日汇总（`homeDate`）；
- 每个心跳 5 次 Keystore 跨桥调用，是纯浪费；
- 识别期间 2 秒一轮的全量重建会与列表渲染竞争主线程。

**建议**
1. `refresh` 加路由门控：只有 `route.name === 'home'` 才刷新 dashboard，其余路由只刷新 Key 状态摘要或跳过；
2. Key 状态用内存缓存（`useRef`）+ 仅在 Key 相关操作后失效，不要进心跳；
3. 识别期间用 `onRecordsChanged` 的增量回调（只刷当前日的记录）替代整体快照重建。

---

### P-3（高）全局"版本号"驱动详情页重复查询

**证据链**
- `App.tsx:206`：`setVersion(v => v + 1)` 在每次快照发布时执行（即每个心跳）。
- `App.tsx:312-337`：详情加载 effect 的依赖里包含 `version`，每次执行 6 项并发查询（`findMealRecord`、`loadDashboard`、`countMealPhotos`、`listMealPhotos`、`pendingAppend`、`pendingReplace`、`verifiedInstance`）。

**影响**
打开任一餐食详情后，每 30 秒（识别时每 2 秒）重新读 6~7 次数据库并重建 `detail` state → 页面重渲染、滚动/图片可能闪烁。

**建议**
把"数据失效信号"从全局 `version` 改为 `detailId` + 明确的失效事件（任务状态变化、编辑保存成功、追加照片后）。`version` 只用于首页快照的渲染 key。

---

### P-4（高）同一天的日汇总被算两遍

**证据链**
- 记录页同时存在两条刷新路径：`App.tsx:302` 的 `refresh()` → `loadDashboard(homeDate)`；`recordsDataController.ts:85-102` 的 `refreshData()` → `loadDashboard(recordsDate)`。
- 当 `recordsDate === homeDate`（最常见情况）时，同一份 SQL 每周期执行两次；`AppState active` 时 `App.tsx:277-278` 再叠加一次。

**建议**
记录页复用 `RecordsDataController` 的结果，`App` 在非 `home` 路由跳过 dashboard 刷新（与 P-2 的第 1 条一起解决）。

---

### P-5（中）全表状态同步缺少 `mealId` 过滤

`syncMealStatusFromJobs` 共 8 个调用点，其中 **5 处不带 `mealId`**（`mealRepository.ts:171, 247, 268, 295, 509`）。
`authorizeJobs`（单餐操作）、`requeueFailedJob`（单任务操作）也重写整表。

**建议**：所有能确定餐食的路径都传 `mealId`；确实需要全表的（如恢复中断任务）改为"只同步受影响的餐食 id 列表"。

---

### P-6（中）同一段 25 行 SQL 复制 3 份，且逐行执行相关子查询

- `mealRepository.ts:550-575`（`listActiveMeals`）
- `mealRepository.ts:578-603`（`findMealRecord`，与上面除 `WHERE`/`LIMIT` 外几乎逐字相同）
- `dashboardRepository.ts:32-38`（同一段 `result_json` 取数逻辑的变体）

其中每个餐食行要执行 4 个相关子查询，含多次 `json_valid` / `json_extract` / `json_array_length`。

**建议**
1. 抽成模块级常量（如 `const ACTIVE_RESULT_JSON_SUBQUERY = (alias: string) => ...`），消除三份拷贝；
2. 中长期在写入时维护 `meals.active_result_json` 派生列（`completeJob` / `resolveAppend` / `resolveReplace` 三处写），读时零 JSON 解析。

---

### P-7（中）索引缺口

`migrations.ts:26` 只有 `idx_meals_statistics_date`（partial）。缺失的高频条件：

| 缺失索引 | 受影响的查询 |
|---|---|
| `ai_jobs(meal_id, created_at)` | 所有 `WHERE j.meal_id=?`、`NOT EXISTS`/`LIMIT 1` 相关子查询（`mealRepository` 与 `dashboardRepository` 共 8 处），目前走全表扫描 |
| `meals(captured_at_utc)` | `listActiveMeals` 的 `ORDER BY captured_at_utc DESC`、`dashboardRepository` 同日排序 |
| `job_cost_consents(key_instance_id)` | `claimNextJob` 的 join 条件 |
| `ai_jobs(state, locked_at)` | `recoverInterruptedJobs` 的两个 UPDATE |

另外 `listRecordDates(db, '0001-01-01', today)` 每次都是 DISTINCT 全表 —— 建议单独维护一张"有记录的日期"轻表或加覆盖索引。

---

### P-8（中）长列表非虚拟化 + O(n²) 查找

- `recordsDataController.ts:167`：日期列表取 `'0001-01-01'` 至今（全量）；
- `RecordsScreen.tsx:101`：`group.map(r => data?.meals.find(m => m.id === r.id))` —— 每个分组内 O(n²)；`rows` 与 `data.meals` 排序方向还相反；
- `RecordsScreen.tsx:97-125` 一次性渲染全部餐食（进度文件已知的"未虚拟化"）。

**建议**：`useMemo` 建一次 `Map<id, meal>`；列表换 `FlatList`/`SectionList`（配合 P-3 的稳定引用）。

---

### P-9（中）BodyRuler 每帧滚动都提升到父组件状态

`BodyRuler.tsx:89-95`：`onScroll`（32ms 节流）里同时 `setScrollOffset` + `setWindowStart` + `change(...)` → `onChange` 写父表单 state → 整个 `HealthProfileScreen` 重渲染，并重新生成刻度数组（`BodyRuler.tsx:98` 的 `Array.from({length: tickCount+1})`，最坏约 150+ 个 `<Line>`）。

同时 `HealthProfileScreen.tsx:137` 每次渲染都重算 `assessHealth(effectiveProfile(...))`。

**建议**：滚动过程只更新 `Animated.Value`/ref，`onScrollEndDrag` 再提交数值；刻度用 `useMemo`；`draftAssessment` 用 `useMemo`。

---

## 2. 潜在 Bug

### B-1（中）相册缩略图永远不会申请媒体权限

`MealCameraScreen.tsx:41-42`：

```ts
permission: () => MediaLibrary.getPermissionsAsync(false, ['photo']),
request:    () => MediaLibrary.getPermissionsAsync(false, ['photo']),   // ← 应该是 requestPermissionsAsync
```

而 `albumThumbnail.ts:3-13` **从未调用 `request` 端口**（该参数是死参数）：

```ts
const permission = await ports.permission();
if (!permission.granted && permission.accessPrivileges !== 'limited') return null;
return await ports.latest();
```

**影响**：Android 13+ 首次安装时媒体权限必然未授予 → 相机页"从相册选择"按钮右侧永远只显示图标，不会出现最近一张照片；用户也不会被引导授权。功能静默降级。
**修复**：`readAlbumThumbnail` 中在 `!granted && canAskAgain` 时调用 `ports.request()`，并传入真正的 `requestPermissionsAsync`。

---

### B-2（中）设置页有入口但点击无任何反应

`App.tsx:445-450` 的 `openMe` 只处理 `aiKey | health | privacy | internal`；
`featureFlags.ts:44-53` 的 `meRows` 会输出 `reminders | data | help`，`SettingsScreen.tsx:36` 也为它们准备了文案与图标。

**影响**：目前 `WAVE1_FEATURES` 三项都是 `false` 所以不可达；一旦有人打开开关，用户点击后**没有任何反馈**（既不跳转也不提示），属于埋着的坑。
**修复**：`openMe` 补齐分支，或让 `meRows` 只输出已实现项（更稳妥：入口表与实现同源）。

---

### B-3（中）5/8 个功能开关是死配置，且与已实现功能矛盾

`featureFlags.ts:37-40` 中 `weightTrends`、`dailyReport`、`mealTimeEdit`、`extraPhoto`、`portionEdit`、`help` 等字段**从未被读取**（只有 `reminders` / `dataPrivacy` / `help` 参与 `meRows`）。
其中 `mealTimeEdit`、`extraPhoto` 对应的功能（改餐次/日期、追加照片）**已经实现并在用**（`MealResultScreen` 的编辑菜单、`onAppend`）。

**影响**：开关与真实能力不一致，后续按开关判断会得出错误结论（进度文件也提到"部分 false 已落后"）。
**修复**：删除未读取字段，或让它们真正门控对应 UI；不要留"看起来能关但关不掉"的配置。

---

### B-4（低-中）`retry_wait` 状态下"重新识别"按钮被禁用，条件疑似写反

`MealResultScreen.tsx:314`：

```ts
disabled={replacement.state === 'processing'
  || (replacement.state === 'retry_wait' && consentMatches && record?.consent_state === 'granted' && !!record.remaining_requests)}
```

即"仍在重试等待 + 授权有效 + 还有剩余次数"三个条件**同时成立时禁用按钮**——字面语义正好是"一切正常所以不让点"。若意图是"等自动重试，别重复点"，应加注释；若是笔误，会把唯一的手动重试入口锁死。建议作者确认。

---

### B-5（低）`weightTrend` 路由在预览关闭时渲染 `null`

`App.tsx:458`：`screen = PREVIEW_FEATURES.weightTrend ? <WeightTrendScreen ... /> : null;`

导航层（`stack.ts:44-47`）已拦截 push，当前不可达；但一旦从别处 `dispatch`，会得到一个**没有标题栏、没有返回按钮的空白页**（只能靠系统返回键）。
**修复**：默认回退到 `<MoonlightHome />` 或渲染"暂未开放"页。

---

### B-6（低）`runQueue` 的 `abortRef` 是单例，会被并发运行覆盖

`App.tsx:218` 每次调用都 `abortRef.current = controller`，`App.tsx:227-228` 的 `finally` 又无条件置 `null`。
`runPendingJobs` 已做单例（`jobRunner.ts:61`），但这里仍会创建多个 controller：后一次 run 覆盖前一次引用，前一次 run 结束又把引用清空 → 内部诊断页的"取消"可能 abort 错的对象或彻底失效。
**修复**：controller 与 `activeRun` 同生命周期（在 `runPendingJobs` 内部持有），或用 `Set`。

---

### B-7（低）就地表单状态只在挂载时初始化，依赖调用方用 `key` 兜底

`RecordsScreen.tsx:139-167` 的 `DatePickerSheet` 用 `useState(initialDate)` / `useState(month)` 初始化，`visible` 再次变 true 时**不会重置**。
目前靠 `RecordsScreen.tsx:127` 的 `key={picker ? \`open-${date}\` : 'closed'}` 规避；`App.tsx:594` 与 `App.tsx:597` 靠条件挂载规避。
这是可用的，但很脆弱——新增调用方忘记加 `key` 就会拿到上一次的选中日。
**建议**：在组件内部用 `useEffect([visible, selected])` 同步，去掉对调用方 `key` 的隐性依赖。

---

### B-8（低）识别无营养结果时的运行汇总口径与数据库不一致

`completeJob`（`mealRepository.ts:383-388`）在 `isAppend || isReplace` 且无营养时把任务改成 `failed_final`，但返回 `'committed'`；`jobRunner.ts:291-295` 据此记 `completed += 1`。
内部诊断页看到的"完成数"与实际 `failed_final` 不一致（只影响诊断，不影响计费与授权）。
顺带：`jobRunner.ts:260-277` 已在调用前拦掉同类情况，`completeJob` 里的这段分支实际是**不可达的防御代码**。

---

### B-9（低）组合层直接写 SQL

`App.tsx:507`：`await deps.db.getFirstAsync('SELECT meal_id FROM ai_jobs WHERE id=?', [jobId])`
其余所有 SQL 都在 `infrastructure/persistence` 下。这一处破坏了分层约定，也让 App.tsx 更难测。
**建议**：抽成 `assertJobBelongsToMeal(db, jobId, mealId)`。

---

### 顺带确认过的"不是 bug"

- `decision.pausesKey` 时回退 `attempts`：`jobPolicy.ts:93` 已正确处理；
- `jobRunner.ts:210-215` 手工退还额度后走 `fail(..., 'cancelled')`，`cancelled` 的 `countsAttempt=false` 会把 claim 时 +1 的次数退回，**没有**多扣重试次数；
- `submitPhoto` 的 `inFlight` 去重 + `UNIQUE(client_op_id)` 双保险工作正常；
- `createLocalReader` 的 generation 校验、`RecordsDataController` 的 `dashboardGeneration/datesGeneration` 陈旧响应保护正确；
- `clearAllData` / `resumeDataClear` 的"先写 manifest 再删文件"顺序正确，中断可恢复。

---

## 3. 死代码（完全无人使用，含测试）

| 位置 | 符号 | 说明 |
|---|---|---|
| `src/domain/health/nutritionPlan.ts:8` | `ACTIVITY_LABELS` | 与 `ACTIVITIES` 重复定义，UI 用的是 `OnboardingUI` 里的文案 |
| `src/ui/oura/Texture.tsx:59` | `WelcomeSymbol` | 组件已无消费者（欢迎页改用 `WelcomeBrand`） |
| `src/features/health/HealthProfileScreen.tsx:28-43` | `PlanningCard` | 整个组件（含 `HealthAction` 依赖）无人引用 |
| `src/ui/moonlight/Page.tsx:86-94` | `SwitchRow` | 无消费者；所有开关行都手写 |
| `src/domain/jobs/jobPolicy.ts:65-67` | `errorTraits` | 包装函数无人调用（内部直接读 `TRAITS`） |

合计约 **120 行**，可直接删除（建议同批补一条 `wave1-guards` 断言防止回流）。

## 4. 仅测试使用的生产导出（需决策：留或删）

| 符号 | 生产代码 | 备注 |
|---|---|---|
| `recordsModel.daySummary` | 未使用 | `DietSummary` 自己算小结；测试仍在断言文案 |
| `jobPolicy.canTransition` + `ALLOWED` 表 | 未使用 | 状态机只做文档/测试用途，实际靠 SQL 条件约束 |
| `localRecovery.canResumeOnNetwork` | 未使用 | 网络恢复判断已内联到 `queueTriggers` |
| `logger.clearLogs` | 未使用 | 只有测试在清理缓冲 |
| `keyAndMaintenance.saveApiKey` | 未使用 | `wave1-guards.test.ts:60` 明确断言 UI 不许用它 |
| `photoSourceFlow.createPhotoSourceController` | 未使用 | App 直接用 `pick()` 手写流程 |
| `features/records/recordTitle.ts`（整文件） | 未使用 | 列表标题实际用 `insightPresentation.insightTitle` → `formatMealTitle`；`recordTitle` 的括号处理逻辑与 `utils/foodDisplay.ts` 的 `displayFoodName` **功能重叠** |

**建议**：`recordTitle.ts` 与 `daySummary`、`createPhotoSourceController` 建议删除（连同测试），因为它们维护的是"另一套实现"，会误导后续改动；`canTransition` / `clearLogs` 保留成本低，可留作测试工具。

---

## 5. 冗余与重复实现

1. **25 行取数 SQL 三份**（见 P-6）。
2. **餐食状态 CASE 表达式两份**：`mealRepository.ts:308-317` 与 `replacePhotoRepository.ts:37-40`（后者是前者的手抄版，已开始轻微分叉）。
3. **两套 transport gate**：`transportGate.ts` 与 `productionTransportGate.ts` 逻辑不同——
   - 前者只认 `com.aihealth.mvp`；后者额外允许 `com.aihealth.mvp.dev`（`nativeConfig.ts` 已把 `.dev` 视为合法身份，两者不一致）；
   - 前者暴露 `mockRequestCount` / `NATIVE_TEST_APPLICATION_ID`，后者没有。
   由 `metro.config.js` 在打包期替换，属于有意设计，但两份实现会持续分叉，建议用"共享核心 + 不同默认值"收敛。
4. **两套颜色 token**：`ui/oura/index.tsx:7-12` 的 `colors` 与 `ui/moonlight/theme.tsx:7-9` 的 `oreaPalette` 定义几乎相同的色值（`#F6F9FC`、`#17243B`、`#697588`、`#EAF0F5`…），且 `palettes.light === palettes.dark`（深色主题实际未实现，但类型上假装支持）。
5. **额度退还逻辑**：`jobRunner.ts:211-215` 手写了一遍 `markRequestNotSent`（`mealRepository.ts:252-270`）的一半，且不写 `last_error_class/message`——建议复用同一函数。
6. **两套"日期刷新下限"计算**：`App.tsx:164-165` 与 `recordsDataController.ts:167` 各自传 `'0001-01-01'`，语义重复。
7. **`App.tsx` 624 行 / 60+ 个 `useState`**：`AppContent` 同时承担导航、拍照流程、Key 状态、内部诊断、队列触发。这是性能问题（任一 state 变化整页重渲染）也是可维护性问题。建议至少拆出 `useCaptureFlow()` 与 `useQueueController()` 两个 hook。

---

## 6. 架构与可维护性

| 编号 | 问题 | 位置 | 建议 |
|---|---|---|---|
| A-1 | 分层倒置：persistence 反向依赖 features | `mealRepository.ts:13` `import { periodOf } from '../../features/records/recordsModel.ts'` | 把 `periodOf` / `mealPeriod` 下移到 `domain/time/` |
| A-2 | persistence 依赖 application | `mealRepository.ts:1`、`replacePhotoRepository.ts:1`、`foodAttributionRepository.ts:1` 都 import `application/maintenanceLock` | 把锁下沉为 `infrastructure` 级原语，或用注入的守卫函数 |
| A-3 | 组合层写 SQL | 见 B-9 | 抽 repository 函数 |
| A-4 | 图片压缩产物清理不完整 | `imagePrep.ts:23-29` 删除临时文件在 `!saved.base64` 抛错**之前**（顺序正确），但 `renderAsync` 失败的路径不会清理 | 用 `try/finally` 包裹 `renderAsync` |
| A-5 | `prepareImageForUpload` 每次任务都重新解码整图 | `jobRunner.ts:188` | 可在 `submitPhoto` 落盘时生成一份"上传版"缓存，重试时直接复用（重试是最常见路径） |

---

## 7. 建议的修复顺序

**第一批（收益最高、风险最低，只改刷新与恢复路径）**
1. P-1：`doRun` 不再每次调用 `recoverInterruptedJobs`；`recoverInterruptedJobs` 无 `processing` 行时零写入；`syncMealStatusFromJobs` 仅在有变化时执行。
2. P-2/P-4：`refresh` 加路由门控；Key 状态移出心跳；记录页与首页不再重复算同一日。
3. P-3：详情页依赖从 `version` 改为 `detailId` + 显式失效事件。

**第二批（Bug 修正）**
4. B-1 相册权限；B-2/B-3 入口表与功能开关对齐；B-5 空白页兜底。

**第三批（数据层）**
5. P-5 补 `mealId`；P-6 抽 SQL 常量；P-7 补索引（v7 迁移，只加索引不动表结构）。

**第四批（清理）**
6. 删除 5 个死组件/常量 + `recordTitle.ts`，合并两套状态 CASE 与退还逻辑。

**验证方式**
- 每批改动后跑 `npm run verify`（Node 448 + jest 169 + secrets scan）；
- P-1/P-2 建议在真机上用 `adb shell dumpsys gfxinfo` + SQLite `PRAGMA wal_checkpoint` 前后对比；
- 补一条守卫测试：断言 `runPendingJobs` 在无待办时**不产生** `BEGIN IMMEDIATE`（可用测试用 SQLite 的语句钩子统计）。
