# 第二轮代码审查：性能瓶颈 / 潜在 Bug / 死代码与冗余

审查时间：2026-11-04 21:20 之后
审查范围：`health-ai-app/src/**`（111 个 .ts/.tsx，7,864 行）+ `App.tsx`（665 行）+ `modules/native-config` + `app.json` / `package.json`
基线：`npx tsc --noEmit` 通过；`npx eslint src App.tsx` **0 error / 1 warning**（见 §4.1）。
**本文只做识别与建议，未修改任何业务代码。**

---

## 0. 结论摘要

先说结论：**静态质量很高**——类型严格、事务边界清楚、费用授权链路完整、没有未使用文件、没有 `any` 泛滥、hooks 依赖没有告警。真正的问题不在"代码写得乱"，而在**刷新模型太重**和**跨进程 I/O（Keystore / 网络）被放进了热路径和写事务里**。

| 级别 | 数量 | 类别 | 代表问题 |
|---|---|---|---|
| P1 | 3 | 性能 | 退避期间每 30s 唤醒整条队列并写库；首页心跳每次都跑两次「日历用」全表查询；写事务内 await Keystore/网络 |
| P2 | 5 | 性能 | 回前台双份 dashboard；读路径复用 `BEGIN IMMEDIATE`；SQL 每行 JSON 解析；软删除数据无清理；O(k²) 分组 |
| P2 | 3 | Bug/风险 | `hasRunnableJobs` 判定与真实可运行条件不一致；批量删除逐条事务；调试/历史路由与开关残留 |
| 低 | 1+28 | 冗余/死代码 | 3 处已无人使用的间接层；28 个只在本文件使用的 `export`；1 个未使用的原生依赖 |

**上一轮（`CODE_REVIEW_PERF_AND_DEADCODE.md`）的 4 个高危性能结论已基本修复**，本报告第 2 节做了逐条复核，避免重复返工。

---

## 1. 性能瓶颈

### P1-1 退避期间，队列每 30 秒被唤醒一次：3 次写事务 + 7 次 Keystore 读取

**证据链**

- `App.tsx:319-322`
  ```ts
  const dueTimer = setInterval(() => {
    if (AppState.currentState !== 'active') return;
    void hasRunnableJobs(deps.db, deps.now()).then((has) => (has ? runQueue(deps, 'due_check') : undefined))
  }, 30_000);
  ```
  这段**不受当前页面限制**，只要 App 在前台就每 30s 跑一次。
- `mealRepository.ts:617-625` `hasRunnableJobs` 的条件是：
  ```sql
  (j.state IN ('queued','retry_wait') OR (j.state='processing' AND j.locked_at <= ?))
  ```
  **既没有 `next_attempt_at <= now`，也没有校验授权（`job_cost_consents`）**。
- 后果：只要有一条任务处于 `retry_wait`（退避最长 30 分钟，`jobPolicy.ts:41` 的 `MAX_BACKOFF_MS`），这 30 分钟内每次心跳都会命中，进而
  1. `jobRunner.ts:65` `deps.recovery.permit()` → `recoveryCoordinator.ts` 里**无条件写** `app_settings.queue_font_baseline_v1`（写事务 #1）；
  2. `jobRunner.ts:93` `recoverInterruptedJobs` → 一次只读预检（读事务 #2）；
  3. `jobRunner.ts:99-105` `verifiedInstance()` ×2（3 次 SecureStore 各）+ `load()` ×1 = **7 次 Keystore 读取**，加 2 次 `Network.getNetworkStateAsync()`；
  4. `claimNextJob`（写事务 #3）因 `next_attempt_at > now` 返回 null，立即 break。

**影响**：一条失败任务在退避期 = 每分钟约 6 次写事务、14 次 Keystore 解密、4 次原生网络查询，**什么都没做成**。这是当前最影响耗电和低端机流畅度的问题。

**建议**
```sql
-- hasRunnableJobs 应复刻 claimNextJob 的领取条件
AND (j.state IN ('queued','retry_wait') AND (j.next_attempt_at IS NULL OR j.next_attempt_at <= ?)
     OR (j.state='processing' AND j.locked_at <= ?))
AND NOT EXISTS (SELECT 1 FROM app_settings WHERE key='deepseek_key_paused_reason')
AND EXISTS (SELECT 1 FROM job_cost_consents c WHERE c.job_id=j.id AND c.state='granted' AND c.remaining_requests>0)
```
另外 `permit()` 的基线只在「证据变化」时写库，不要每次跑都写。

---

### P1-2 首页心跳每次都跑「日历专用」的全表查询

**证据链**：`localSnapshot.ts:9-18` 的 7 项并发里，有 2 项与首页渲染**完全无关**，只服务于日期选择器：

| 查询 | 位置 | 用途 | 何时真正需要 |
|---|---|---|---|
| `listRecordDates(db,'0001-01-01', today)` | `mealRepository.ts:682` | 日历圆点 / 周条上色 | 打开日历、打开记录页 |
| `loadDateFloorSources(db)` | `healthRepository.ts:174` | 补记日期的下限（2 次聚合） | 打开补记 / 改日期 |

`App.tsx:341` 心跳只在 `route.name === 'home'` 时 refresh，但首页**每 30 秒**仍会执行一次「全历史 `SELECT DISTINCT statistics_date`」+ 2 次 `MIN()` 聚合。使用一年后 `meals` 表行数上千，这条 DISTINCT 会随记录量线性变慢，且结果几乎不变。

**建议**
1. `loadLocalSnapshot` 拆成 `loadHomeSnapshot`（plan / dashboard / key / failed）与 `loadPickerSources`，后者只在 `homeCalendar` 打开或进入 records 时按需读；
2. 或在 `recordDates` 上做「按日期段增量」：首页只需要本周 7 天 + 最近 N 天，把 `'0001-01-01'` 换成 `addDays(today, -60)`，翻月再扩展。

---

### P1-3 写事务里 await Keystore 与网络（`BEGIN IMMEDIATE` 内做跨进程 I/O）

**证据链**

- `mealRepository.ts:107-135` `claimNextJob`：
  ```ts
  await db.transaction(async (txn) => {
    if (validate && !(await validate())) return;   // ← 里面是 3 次 SecureStore + 网络 + 7 次桥调用
    ...SELECT / UPDATE...
  });
  ```
- `mealRepository.ts:231-245` `reserveRequest` 同样是 `validate` 在事务内。
- `jobRunner.ts:113-114`、`207-208` 传入的 `validate` 分别是 `verifiedInstance()` + `load()` + `isOnline()`。
- `sqlDatabase.ts:43-57` 事务是 `BEGIN IMMEDIATE`（写锁），且**所有** DB 操作串行在同一条 Promise 链上。

**影响**：Android Keystore 解密单次通常 1–10ms，一次 `claimNextJob` 的 validate 最坏可达 30–50ms。这段时间里**整个 App 的本地读写全部阻塞**（包括首页渲染要的 dashboard 查询）。识别 10 条时会有可感知的卡顿。

**建议**
1. 把 `validate` 提到事务**之前**执行一次，事务内只做「乐观校验」：用 `WHERE state IN ('queued','retry_wait')` + `changes === 1` 保证原子性，Key 一致性靠 `key_instance_id` 条件（已有）；
2. 在 `runPendingJobs` 入口把 `instance` / `apiKey` 缓存到本次运行结束，避免每个 job 重新读 4 次 Keystore（见 P2-4）。

---

### P2-1 回到前台时无条件刷新首页快照，记录页会重复计算同一天

**证据链**：`App.tsx:299-306`
```ts
AppState.addEventListener('change', (state) => {
  if (state === 'active') {
    void refresh(deps);            // 永远刷新「首页」那一天的 dashboard
    setDetailEpoch((n) => n + 1);
    void refreshRecordsAll();      // 记录页再刷一次
  }
```
- 停在**饮食页**时：`refresh()` 仍会跑 `loadDashboard(homeDate)`（首页看不见），`refreshRecordsAll()` 再跑 `loadDashboard(recordsDate)`；两者同一天时**同一份 SQL 算两遍**，且 `listRecordDates` 也重复（`localSnapshot` 一次 + `recordsDataController.refreshDates` 一次）。
- 停**详情页**时：`refresh()` 与 `detailEpoch` 触发的 6 项详情查询同时发起。

**建议**：与心跳保持一致，加路由门控——`if (currentRoute(navRef.current).name === 'home') void refresh(deps)`；详情页只 bump epoch；records 页只 `refreshAll()`。首页不在前台时完全没有必要重算。

---

### P2-2 读路径复用 `BEGIN IMMEDIATE` 写事务

`dashboardRepository.ts:29`、`healthRepository.ts:48`、`recoveryCoordinator.ts` 都用 `db.transaction()` 包纯读查询。在单连接串行模型下，这等于每次读都：
1. 额外 2 次桥调用（`BEGIN IMMEDIATE` / `COMMIT`）；
2. 拿写锁，把读和队列写入互相排队。

首页一次 refresh 就有 2 个这样的「读事务」。建议 `SqlDatabase` 增 `readTransaction`（`BEGIN DEFERRED` + `COMMIT`），或读路径直接用 `getAllAsync` 串行执行（一致性由单连接串行保证，本来就够）。

---

### P2-3 每行数据都在做 JSON 解析

| 位置 | 每行成本 |
|---|---|
| `sqlFragments.ts:14-20` `activeResultJson` | 每个 meal 行一个相关子查询，内部 3~5 次 `json_valid` / `json_extract` / `json_array_length` |
| `jobFilters.ts:13` `retiredReplaceJob` | 每个 job 行 **3 次** `json_extract`（`mode`、`status`、`LIKE`） |
| `dashboardRepository.ts:30-37` | 每个 meal 行再叠 3 个相关子查询（photo_path / capture_source / job_state） |

首页单日 meal 数不多（≤10），所以现在体感没问题；但 `hasRunnableJobs`、`countFailedRecognition`、`listActiveMeals` 是**全表**语义，会随 `ai_jobs` 增长线性恶化。

**建议（中长期）**
1. 写入时维护 `ai_jobs.is_retired INTEGER` 派生列（`completeJob` / `discardReplacement` / 纠正任务创建三处写），`retiredReplaceJob` 退化为 `alias.is_retired = 1`，可用索引；
2. `meals.active_result_json` / `meals.photo_path` 同理物化，读时零解析。

---

### P2-4 一次队列运行里 Key 被反复读取（冗余 I/O）

| 调用点 | Keystore 读取次数 |
|---|---|
| `jobRunner.ts:99` `verifiedInstance()` | 3 |
| `jobRunner.ts:104` `verifiedInstance()`（复核一次） | 3 |
| `jobRunner.ts:100` `load()` | 1 |
| 每个 job：`claimNextJob` 的 validate | 4 |
| 每个 job：`reserveRequest` 的 validate | 4 |
| `processJob` 里 `deps.keys.load()` | 1 |

单次运行 = 7 次起步，每个 job 再 +9。`jobRunner.ts:104` 的第二次 `verifiedInstance()` 与前一次之间只隔了 `load()` + 一次 DB 读，收益极低，可以删掉；其余用一个「run 级缓存 + Key 变更时失效」即可降到 4 次/运行。

---

### P2-5 软删除数据永不清理，`ai_jobs` 会无限增长

全仓库搜索 `DELETE FROM`：只有 `clearData.ts:31`。`cancelMeal`（`mealRepository.ts:473`）、`completeJob` 的旧 revision 食物（`mealRepository.ts:394`）都是**软删除**。`food_items` / `ai_jobs` / `job_request_attempts` 只增不减。

叠加 P2-3，`hasRunnableJobs`（每 30s）和 `countFailedRecognition`（每次快照）都要在这些表上做带 OR 的扫描 + 逐行 JSON。上线 6~12 个月后会明显变慢。

**建议**：在 `startupRecovery` 里加一条保留策略，例如「`cancelled`/`failed_final` 且 `updated_at < now-90d` 的 job 归档到 `ai_jobs_archive` 或直接删除（连同 `job_request_attempts`）」，成本很低。

---

### P2-6 两处 O(k²) / O(n²) 的聚合写法

- `dashboardRepository.ts:42`
  ```ts
  for (const f of foods) grouped.set(f.meal_id, [...(grouped.get(f.meal_id) ?? []), f]);
  ```
  每个元素都复制一次数组，k 个食物 = k²/2 次拷贝。改 `const arr = grouped.get(id); arr ? arr.push(f) : grouped.set(id, [f])` 即可。
- `RecordsScreen.tsx:98-106`：4 个餐次 × `shown.filter(...)` + 每组内 `data?.meals.find(...)`，对 n 条记录是 O(4n + n·组内大小)。当前 n 很小，但用一次 `groupBy` 就能同时消掉两处。

---

## 2. 潜在 Bug 与风险

### B-1（中）`hasRunnableJobs` 与 `claimNextJob` 的判定不一致
见 P1-1：前者不看 `next_attempt_at`、不看授权、不看 Key 暂停，后者全看。结果是「心跳说有事，领取说没事」，形成稳定的空转循环。这既是性能问题，也是**逻辑不一致**——两处条件应该同源（抽成同一个 SQL 片段）。

### B-2（中）批量删除是 N 次独立事务 + N 次串行文件删除
`App.tsx:517-530` 逐条 `await deleteMeal(deps, id)`，每次 `cancelMeal` 一个事务、再逐张 `deps.files.remove()`。删 20 条 = 20 个事务 + 40 次文件系统调用，期间 UI 只有一个 `busy`。失败项会被保留并提示重试（这部分做得好），但建议 `cancelMeal` 支持批量 id（`WHERE id IN (...)`），文件删除并行化。

### B-3（中）「数据清除」的进度写放大
`clearData.ts:12-17`：
```ts
while (remaining.length) {
  ...
  remaining.shift();
  await deps.db.runAsync('UPDATE data_clear_progress SET paths_json=? WHERE id=1', [JSON.stringify(remaining)]);
}
```
每删一张照片就重写一次剩余数组 → 总写入约 N²/2 × 单条路径长度。1000 张照片 ≈ 20MB 的无谓写入。建议改成索引游标 `{ done: number }`，只写一个整数。

### B-4（低-中）`recoverInterruptedJobs` 冷启动传 `olderThanMs = 0`
`keyAndMaintenance.ts:49` 用租约 0，等于「任何 `locked_at <= now` 的 processing 都被回收」。目前**安全**，因为冷启动时 `isQueueRunActive()` 必为 false、进程里没有在途请求。但这是一个隐含前提：只要将来有人在「运行中」调用 `startupRecovery`（例如数据清除后的 `AppContent` 重挂载恰好与队列同 tick），正在发送的请求会被误判为中断并重排——那是**重复计费**风险。建议函数内加断言或注释固化这个前提，不要传魔法值 0。

### B-5（低）`AppContent` 重挂载后 `app_start` 触发不会重放
`App.tsx:73` 的 `coldStartScheduled` 是模块级且永不复位。数据清除后 `key={dataEpoch}` 重挂载，`triggers.start()` 不再调用。当前无害（清除后没有任务），但语义上是「进程级只跑一次」，和代码里「App 启动」的注释不符，建议改成 `useRef` 或明确注释。

### B-6（低）`aiInsights` 是一条没有生产入口的路由
`stack.ts:16` 声明，`App.tsx:173/515/635/637/590` 五处为它写分支，但**没有任何生产代码 push 它**（只有 `__tests__/ai-insights.test.ts` 和 `home-navigation.test.ts` 在 push/断言）。它是「记录页」早期的别名。建议删除 route + 5 处分支 + 3 个测试断言，能净减一层条件判断。

### B-7（低）`meals.status` 的 `updated_at` 会被无意义刷新
`mealStatusSync.ts:21-30` 对受影响的 mealId 无条件写 `updated_at = now`，即使 status 没变。当前该字段没有读路径依赖（`health_profiles.updated_at` 才参与时钟校验），所以只是写放大，建议加 `AND status IS NOT (<新值>)` 或干脆只在变化时更新。

---

## 3. 死代码

**没有「文件级」死代码。** 上一轮报告的 `src/features/nativeTestDisabled.tsx` 「无人 import」是**误报**——它由 `metro.config.js:11-13` 的 resolver 别名在非隔离构建下替换 `NativeTestScreen.tsx`，删掉会直接打包失败。这一点值得写进交接文档，避免下次再被误删。

### 3.1 真正无用的东西

| 项 | 证据 | 处理 |
|---|---|---|
| `@react-native-community/datetimepicker@9.2.1` | `src/` 与 `App.tsx` **零 import**；日历是 `RecordsScreen.tsx:139-204` 手写的 `DatePickerSheet` | 可从 `package.json` + `app.json:57` 插件移除，需一次 prebuild 回归（会少一个原生模块，减小包体） |
| `aiInsights` 路由 | 见 B-6 | 删 |
| `App.tsx:84/86` `ME_ROUTES` 中的 `data` / `help` / `internal` | `WAVE1_FEATURES.dataPrivacy/help = false`（`featureFlags.ts:41`），`meRows` 根本不会产出这些行；`internal` 在 `openMe:487` 已提前 return | 保留 `null` 是刻意的类型护栏（注释也写了），**建议不动**，只删 `internal: null` 这一条（不可达） |

### 3.2 只在文件内使用的 `export`（28 处，可选清理）

不影响运行时（打包器会 tree-shake），但会让「这个 API 是不是公共契约」变模糊。清单：

```
app/localRecovery.ts            localWait
app/navigation/BackContext.tsx  useBackRegistry
application/keySetup.ts         KEY_TEST_TIMEOUT_MS, isDefinitiveRejection, testDeepSeekKey
bootstrap/composition.ts        isOnlineNow
domain/health/nutritionPlan.ts  bmiBandOf
domain/health/profileDetails.ts validBirthDate
features/health/*               HealthAction, ProfileChoice
features/internal/…             TIMEOUT_CHOICES
features/meals/cameraLayout.ts  CAMERA_SCAN_CAPTION_GAP
features/records/albumBackfill.ts SELECTABLE_FLOOR_DAYS
infrastructure/deepseek/client.ts parseUsage
infrastructure/deepseek/errors.ts classifyHttpStatus, extractApiErrorMessage, safeMessage
infrastructure/deepseek/transportGate.ts NATIVE_TEST_APPLICATION_ID, createTransportGate
infrastructure/deepseek/visionRequest.ts SYSTEM_PROMPT, USER_PROMPT
infrastructure/persistence/*    appendReview, HEALTH_DB_NAME, recognizeJobIdempotencyKey,
                                applyPragmas, photoRelativePath, MAX_SOURCE_PHOTO_BYTES
ui/moonlight/theme.tsx          palettes
```

（`testDeepSeekKey` 属于「为了方便测试才 export」，可以保留；其余建议去掉 `export`。）

---

## 4. 冗余代码

### 4.1 唯一的 lint 告警：无用 import
`replacePhotoRepository.ts:4`
```ts
import { officialPhoto, retiredReplaceJob } from './jobFilters.ts';   // retiredReplaceJob 只用于第 8 行的 re-export
```
第 8 行 `export { officialPhoto, retiredReplaceJob } from './jobFilters.ts'` 已经重新导出，本地 import 里的 `retiredReplaceJob` 是多余的。删掉即可（`eslint` 归零）。

### 4.2 三处已无必要的「中转导出」
`jobFilters.ts` 的存在理由（文件头注释）是**避免 `replacePhotoRepository ↔ mealRepository` 循环依赖**。现在：
- `appendPhotoRepository.ts:3` → 从 `replacePhotoRepository` 拿 `officialPhoto/retiredReplaceJob`
- `dashboardRepository.ts:1` → 同上
- `replacePhotoRepository.ts:8` → 再 re-export 一次

即三个模块都该直接 `import { officialPhoto, retiredReplaceJob } from './jobFilters.ts'`。改完后 `jobFilters` 就成为唯一来源，`replacePhotoRepository` 的 re-export 行可以删，循环依赖的隐患也彻底消失。

### 4.3 `src/features/weight/bmi.ts` 是 1 行转发壳
```ts
export { calculateBmi, classifyBmi, BMI_BANDS, bmiPosition } from '../../domain/health/bmi.ts';
```
只有 2 个消费者（`WeightTrendScreen.tsx:1`、`mockWeightData.ts:2`），而 `ProfileWizardStep.tsx:9` 已经直接引 domain 版本。建议删壳、两处改直引，`features/**` 下不再出现「转发 domain」的中间层。

### 4.4 `OreaTabs.tsx:26-28` 无意义 Fragment
```tsx
return <>
  <Surface ...>...</Surface>
</>;
```
单个子元素的 Fragment。顺手去掉。

### 4.5 其它小冗余
| 位置 | 说明 |
|---|---|
| `App.tsx:635` | 每次渲染 `(['home','records','aiInsights','exercise','me'] as string[]).includes(...)` 都新建数组；提成模块常量 `TAB_ROUTES` |
| `mealRepository.ts:522` | `MealListRow.client_op_id` 被查询出来但**没有任何消费者**（`submitPhoto` 用的是独立 SQL）；可去掉该列 |
| `App.tsx:660-664` | 模块级 `styles` 只有 3 条，却与 `startup` 主题混用，可合并进 `AndroidStartupScreen` |
| `App.tsx` 665 行 / 40+ `useState` | 单个组件承担全部页面组合、相机流、队列触发、数据刷新。不是"冗余"，但已经到可维护性上限；建议把相机/相册流（`save`/`pick`/`acceptPhoto`/`reviewPhoto`）提成 `useMealCapture` hook |

---

## 5. 上一轮结论复核（避免重复返工）

| 旧编号 | 旧结论 | 当前状态 | 证据 |
|---|---|---|---|
| P-1 高 | 空闲心跳每 30s 一次全表写事务 | **已修复** | `recoverInterruptedJobs` 现在只读预检 + `if (!stale.length && !sweepAllMeals) return 0`（`mealRepository.ts:293-297`）；`syncMealStatusFromJobs` 传 mealId 列表且空集合直接 return（`mealStatusSync.ts:17`） |
| P-2 高 | 前台轮询按全量快照重算、不区分页面 | **部分修复** | 心跳已按 `route.name === 'home'` 门控（`App.tsx:341`）；但**回前台**仍无条件刷新（P2-1），Key 状态仍在每次快照里读 5 次 SecureStore |
| P-3 高 | 全局 `version` 驱动详情页重复查询 | **已修复** | `version` 换成 `detailEpoch`，只在任务状态变化/保存/编辑/回前台时自增（`App.tsx:118-120, 242, 377`） |
| P-4 高 | 同一天日汇总算两遍 | **部分修复** | 心跳路径已消除；**回前台路径仍存在**（P2-1） |
| P-5 中 | `syncMealStatusFromJobs` 多处不带 mealId | **已修复** | 8 个调用点现在全部传 id 列表 |
| P-6 中 | 25 行 SQL 复制 3 份 | **已修复** | `sqlFragments.ts` 抽出 `activeResultJson` / `snapshotFoodsJson` |
| P-7 中 | 索引缺口 | **已修复** | 迁移 v7 补 `idx_ai_jobs_meal_created` / `idx_ai_jobs_state_locked` / `idx_meals_captured` / `idx_consents_instance` / `idx_photos_meal_status` |
| Bug | 相册缩略图从不申请媒体权限 | **已修复** | `MealCameraScreen.tsx:42` 已改为 `requestPermissionsAsync(false, ['photo'])` |
| Bug | 5/8 功能开关是死配置 | **保留现状（合理）** | `featureFlags.ts` 现在与 `ME_ROUTES` 的 `null` 护栏配合，是显式的"未实现即不入口"设计 |

---

## 6. 建议的修复顺序

**第一批（1~2 小时，收益最大，风险最低）**
1. `hasRunnableJobs` 补 `next_attempt_at` + 授权条件（P1-1 / B-1）——只改一条 SQL + 补单测；
2. `App.tsx:300` 回前台刷新加路由门控（P2-1）；
3. 删 `replacePhotoRepository.ts:4` 的无用 import，lint 归零（4.1）；
4. `dashboardRepository.ts:42` 改 `push`（P2-6）。

**第二批（半天）**
5. `loadLocalSnapshot` 拆「首页快照」与「日历源」，日历源按需读（P1-2）；
6. `claimNextJob` / `reserveRequest` 的 `validate` 移出事务（P1-3）；
7. run 级缓存 `instance`/`apiKey`，删 `jobRunner.ts:104` 的重复校验（P2-4）。

**第三批（需要设计决策）**
8. `readTransaction`（`BEGIN DEFERRED`）替换读路径（P2-2）；
9. 软删除数据保留策略（P2-5）；
10. `is_retired` / `active_result_json` 物化列（P2-3）——需要一次迁移 v8，建议和「食品营养数据库」一起排期。

**清理类（可随时做，独立提交）**
11. 删 `aiInsights` 路由 + 5 处分支 + 3 处测试（B-6）；
12. 删 `features/weight/bmi.ts` 转发壳（4.3）；
13. `jobFilters` 作为唯一来源，去掉中转导出（4.2）；
14. 评估移除 `@react-native-community/datetimepicker`（需 prebuild 回归）。

---

## 7. 验证方式

- 每批改动后跑 `npm run verify`（typecheck + lint + node:test + jest + 密钥扫描）；
- P1-1 建议补一条 `__tests__` 用例：`retry_wait` 且 `next_attempt_at` 在未来时，`hasRunnableJobs` 必须返回 `false`；
- P1-3 / P2-4 的收益只能在真机量化：建议用 `logger.info` 已有的 `queue.run` / `deepseek.request` 事件统计「空跑次数」与「单 job 耗时」，改造前后各取一次 100 条任务的数据对比；
- P2-5 的保留策略务必先跑在临时库上，确认 `food_items` 外键（`ai_jobs` / `meal_photos`）与 v6 触发器的删除顺序不会报 `FOREIGN KEY constraint failed`。

---

## 附录：第一批已实施（2026-11-04）

用户确认后已落地第 1 批 4 项，`npm run verify` 全绿：typecheck ✔ / lint ✔（0 error 0 warning）/ node:test **448/448** ✔（新增 8 条）/ jest 169/169 ✔ / scan:secrets ✔。

| 项 | 文件 | 改动 |
|---|---|---|
| P1-1 / B-1 | `mealRepository.ts:616-646` | `hasRunnableJobs` 补 `next_attempt_at <= now`、`job_cost_consents`（granted 且 `remaining_requests > 0`）、Key 暂停标记三个条件，与 `claimNextJob` 对齐；`processing` 超租约分支保留（需被回收纠正状态）。注释写明为何不校验 `key_instance_id`。 |
| P2-1 | `App.tsx:299-309` | 回前台按当前路由分流：`records`/`aiInsights` 只 `refreshRecordsAll()`，其余 `refresh(deps)`；不再两条都跑。 |
| 4.1 | `replacePhotoRepository.ts:4` | 去掉未使用的 `retiredReplaceJob` import（re-export 行不受影响）。 |
| P2-6 | `dashboardRepository.ts:41-47` | 食物分组改原地 `push`，去掉每元素一次数组拷贝。 |
| 新增测试 | `__tests__/queue-heartbeat.test.ts` | 8 条用例固定新语义：空库 / 未授权 / 已授权 / 退避中（并断言退避期被强行唤醒也不发请求）/ 额度用尽 / Key 暂停 / processing 超租约仍有信号 / 餐食已删除。 |

**已知取舍**：`hasRunnableJobs` 无法校验 `consent.key_instance_id`（读当前实例要走 Keystore，正是要避免的动作）。更换 Key 后，旧实例下的授权任务会被多唤醒一次、由 `claimNextJob` 拒绝后停止；如果这类滞留任务多，建议第 3 批一起做「换 Key 时把旧实例的 queued 任务显式标成需重新授权」。

## 附录二：第二批已实施（2026-11-04）

`npm run verify` 全绿：typecheck ✔ / lint ✔ / node:test **450/450** ✔（+2）/ jest 169/169 ✔ / scan:secrets ✔。

| 项 | 文件 | 改动 |
|---|---|---|
| P1-2 | `localSnapshot.ts` | 新增私有 `loadPickerSources`（`listRecordDates` + `loadDateFloorSources`）；`loadLocalSnapshot` 增加第 4 参数 `includePicker = true`，为 false 时跳过并让这两项返回 `null`。两组 promise **并发**发起，轻量模式不会多等一轮。 |
| P1-2 | `App.tsx:186-196 / 210-219 / 349` | `refresh(d, includePicker = true)`；reader 参数加 `includePicker`；`publish` 改为 `snapshot.recordDates?.status`（null = 本次没读，保留上一次值）；**仅心跳**传 `false`，其余调用点（保存/删除/回前台/切日期/队列结束）仍是全量。 |
| P1-3 | `mealRepository.ts:106-121` | `claimNextJob` 的 `validate` 移到事务**之前**；原子性由事务内 WHERE（online / key_instance_id / 暂停标记 / 租约 / next_attempt_at）+ `changes === 1` 保证。`reserveRequest` 按约定**未动**。 |
| P2-4 | `jobRunner.ts:102-106` | 删除 `doRun` 里紧跟的第二次 `verifiedInstance()` 复核（每轮省 3 次 Keystore 解密），保留 `if (!instance)`。`claimNextJob`/`reserveRequest` 的实时校验不动，避免「用旧 Key 发请求」的计费风险。 |
| 新增测试 | `__tests__/local-recovery.test.ts` | ① 轻量快照不读日历源（`null`）、全量快照照旧返回；② 并发领取即使带 `validate` 也只有一个成功，且 `validate` 在事务外各执行一次。 |
| 测试同步 | `__tests__/home-date.test.ts:52` | 源码文本断言同步为 `loadLocalSnapshot(d, isInternalBuild(), forDate, includePicker)`。 |

**为什么不做 run 级 Key 缓存**：`claimNextJob` / `reserveRequest` 的 `validate` 是「发送前 Key 仍是同一把」的最后一道闸，缓存会把这层保护换成最多 30 秒的时间窗，一旦用户中途换 Key 就可能用旧 Key 计费。本轮只删掉纯冗余的那一次读取，实际收益（每轮 -3 次解密）已经拿到，风险为零。

## 附录三：第三批已实施（2026-11-04）

`npm run verify` 全绿：typecheck ✔ / lint ✔ / node:test **454/454** ✔（+4）/ jest 169/169 ✔ / scan:secrets ✔。

### P2-2 只读事务

| 文件 | 改动 |
|---|---|
| `sqlDatabase.ts:18-31, 46-61` | `SqlDatabase` 增加 `readTransaction`；抽出 `runTransaction(begin)`，写事务用 `BEGIN IMMEDIATE`、只读事务用 `BEGIN DEFERRED`。接口注释明确「task 内不得写库」。 |
| `dashboardRepository.ts:29` | `loadDashboard` 改用 `readTransaction`（三次查询在 DEFERRED 下拿到一致快照）。 |
| `healthRepository.ts:45-50` | `loadPlanningState` 改用 `readTransaction`（纯查询，心跳每 30 秒会调一次）。 |

`healthRepository` 里另外三个事务（建档/建草稿/确认目标）仍是写事务，未改动。

### P2-5 软删除保留策略

新增 `src/infrastructure/persistence/retention.ts`：

- `purgeDeletedMealRemnants(db, now, opts)`：只回收**已删除餐食**的子行，顺序为 `job_request_attempts → food_items → ai_jobs → meal_photos`（受四个 `ON DELETE RESTRICT` 外键约束，反序会直接 `FOREIGN KEY constraint failed`）。
- 三重闸门：`RETENTION_INTERVAL_MS`（7 天扫一次，记录在 `app_settings.meal_retention_last_run_v1`）、`DELETED_MEAL_RETENTION_MS`（删除满 24h 才回收，刚删完还在看的不要动）、`NOT EXISTS(job.state IN queued/processing/retry_wait)`（删除与领取几乎同时发生时不动它）。
- 调用点：`startupRecovery`，`try/catch` 包住——维护动作失败绝不能阻断启动，下次冷启动再试。

**边界说明（重要）**
- `meals` 行**故意保留**：删除痕迹留给将来「恢复误删」，且它就是新装判断 `countMeals` 的依据；占空间的是 `ai_jobs.result_json` 和每次纠正复制的 `food_items`，那才是回收目标。
- **正常餐食的历史一律不动**：`ai_jobs` / `food_items` 是识别与纠正的审计记录（含计费、图像来源），删掉会破坏「当前 revision 的食物来自哪张照片/哪次任务」的追溯。所以这不是「自动瘦身」，而是「只清理用户已经删掉的东西」。
- 因此本项的收益是**有界**的：它防的是「用户删过很多餐」的场景，不会让长期正常使用者的 `ai_jobs` 停止增长。那部分要靠附录四的物化列/归档议程解决。

### 测试

| 文件 | 用例 |
|---|---|
| `__tests__/meal-retention.test.ts`（新增 4 条） | ① 超期删除的餐食子行全清、`meals` 行与其它餐食不动、请求审计只清已删除那一餐的；② 未满 24h 不动；③ 周期内第二次调用 `skipped`；④ 有在途任务时跳过、任务收敛后正常回收。 |
| `__tests__/dashboard.test.ts:151` | 读失败桩从 `transaction` 改 `readTransaction`（保持「错误向上抛」的原意）。 |
| `__tests__/local-recovery.test.ts:94-100` | 同上。 |
| `__tests__/flows.test.ts:286` | `startupRecovery` 返回值新增 `purged` 字段，同步断言。 |

> 环境备注：`npm test` 默认并发跑 20 个测试文件时，本机偶发 `ENOENT`/「module does not provide an export」这类加载期错误（同一份代码 `--test-concurrency=2` 连跑两轮均 454/454 通过）。这是执行环境的文件访问层在高压并发下失败，不是用例断言失败；如 CI 上也出现，可给脚本加 `--test-concurrency=2`。

### 未做：物化列（建议单独立项）

`retiredReplaceJob` 的逐行 `json_extract` 与 `activeResultJson` 的相关子查询，彻底解决需要迁移 v8 新增 `ai_jobs.is_retired` / `meals.active_result_json` 派生列，并改动 `completeJob`、`discardReplacement`、纠错任务创建三处写路径。一旦上线不可回退，建议与「食品营养数据库」同批排期，不要单独做。

## 附录四：清理类已实施（2026-11-04）

`npm run verify` 全绿：typecheck ✔ / lint ✔ / node:test 454/454 ✔ / jest 169/169 ✔ / scan:secrets ✔。

### B-6 删除 `aiInsights` 死路由

`aiInsights` 是记录页早期 IA 的别名，**没有任何生产代码 push 它**（只有测试在 push）。共改动 7 处：

| 位置 | 改动 |
|---|---|
| `stack.ts:16` | 从 `Route` 联合类型删除 |
| `App.tsx:175` | `recordsDate` 的三元去掉一个分支 |
| `App.tsx:311` | 回前台分流只剩 `records` |
| `App.tsx:521` | 删除 `case 'aiInsights':` 落空分支 |
| `App.tsx:600` | 重拍的 `below` 判断简化 |
| `App.tsx:645` / `647` | tab 栏判断简化，并顺手把内联数组提成模块常量 `TAB_ROUTES`（原报告 4.5 的微优化，每次渲染不再新建数组） |
| `__tests__/ai-insights.test.ts` | 第二条用例改用 `records` 路由，保留「进入餐食/Key 并逐级返回」的覆盖；新增 `assert.doesNotMatch(app, /aiInsights/)` 防回流 |
| `__tests__/home-navigation.test.ts:92`、`__tests__/ui/critical-components.test.tsx:24` | 同步去掉该分支 |

### 4.3 删除 `features/weight/bmi.ts` 转发壳

该文件只有一行 `export {...} from '../../domain/health/bmi.ts'`。三个消费者改为直连 domain：`WeightTrendScreen.tsx:1`、`preview/mockWeightData.ts:2`、`__tests__/weight-preview.test.ts:5`。文件已删除。

### 4.2 `jobFilters` 成为唯一来源

原先 `officialPhoto` / `retiredReplaceJob` 有两条获取路径（直连 jobFilters、经 replacePhotoRepository 中转）。现在四处全部直连：

- `dashboardRepository.ts:1`、`appendPhotoRepository.ts:3`、`application/appendMealPhoto.ts:6` 改为 `jobFilters.ts`；
- 删除 `replacePhotoRepository.ts` 的 `export { officialPhoto, retiredReplaceJob } from './jobFilters.ts'` 中转行；
- `jobFilters.ts` 头部注释补上「这里是唯一来源，不要再经其它仓储中转」。

改完后 `replacePhotoRepository` 只剩自己的 API（`pendingReplace` / `resolveReplace` / `REPLACE_PREFIX` / `replaceReview` / `validReplaceTarget` / `discardReplacement`），依赖方向变为单向。

### 仍未处理

| 项 | 原因 |
|---|---|
| 移除 `@react-native-community/datetimepicker` | `src` 零 import，但它是 `app.json` 的 config plugin，删除需重新 prebuild 并回归原生构建，不能在当前环境验证 |
| 28 个「只在本文件使用」的 `export` | 纯声明式清理，无运行时收益；一次改 28 个文件会让这次 diff 失焦，建议单独提一个 `chore:` 提交 |
| `ME_ROUTES.internal = null` | 由 `Record<MeRow, Route \| null>` 的类型护栏要求，删除会编译报错；它不可达但有文档价值 |

## 附录五：§2 遗留风险项收尾（2026-11-04）

`npm run verify` 全绿：typecheck ✔ / lint ✔ / node:test **455/455** ✔（+1）/ jest 169/169 ✔ / scan:secrets ✔。

上一轮只处理了 §2 里的 B-1、B-6，另外 5 条一直空着。本轮全部收掉：

### B-3 数据清除的 O(N²) 写放大 → 按批写

`clearData.ts:7-31`。原来每删一张照片就 `UPDATE data_clear_progress SET paths_json=?...` 重写整个剩余数组，N 张 ≈ N²/2 条路径（1000 张约 20MB）。

改为 `FILE_BATCH = 25` 分批：每批删完写一次剩余。总写入降到约 N²/50，且**不需要加列迁移**。崩溃重试仍然幂等——清单是「未删完」的超集，重启时逐张 `exists` 检查，已删的直接跳过。

### B-7 餐食状态镜像无条件写 `updated_at` → 状态不变就不写

`mealStatusSync.ts:21-38`。把那个 CASE 提成局部常量 `mirrored`，SQL 变成：

```sql
UPDATE meals SET status = <mirrored>, updated_at = ?
 WHERE ... AND status IS NOT <mirrored>
```

状态没变时整行不写。这样每次任务状态流转不再重刷 `meals.updated_at`（原先 8 个调用点都在放大 WAL）。新增用例 `persistence.test.ts`「餐食状态镜像只在状态真的变化时写库」固定这个语义。

### B-4 冷启动租约 0 → 命名常量 + 说明前提

`keyAndMaintenance.ts:53-63`。原来直接传 `0`，看起来像漏传。现在提成 `COLD_START_LEASE_MS`，注释写明：走到这里必然 `isQueueRunActive() === false`，库里所有 `processing` 都来自已死进程，可以立即重排；改成 `PROCESSING_LEASE_MS` 会让崩溃后的任务白等 3 分钟。

### B-5 `coldStartScheduled` 模块级标记 → `useRef`

`App.tsx`。模块级 `let` 在进程生命周期内永不复位，与「App 启动」的注释不符：数据清除后 `AppContent` 以新 key 重挂载，却不会重放 `app_start`。改为组件内 `useRef`，重挂载即视为一次新启动。

### B-2 批量删除 → 并发发起，但**没有**合并成一个事务

`App.tsx` 的 `onDeleteMeals` 由串行 `for await` 改为 `Promise.allSettled(ids.map(deleteMeal))`；`deleteMeal` 内部的文件删除也由串行改为 `Promise.all`。

**这里我改了原计划**：报告原本建议「`cancelMeal` 支持批量 id」，但那样会把 N 条各自的事务合成一个，而**「部分成功」是现有产品语义并且有测试守着**（`records-batch-delete-app.test.tsx` 的「one failing meal does not stop the rest and is reported back for retry」）。合并事务会让一条失败导致整批回滚，界面就无法「保持选中可重试」。

所以选了不动事务边界、只并行化调用与文件 I/O 的方案：既保留了逐条语义，又把「等 20 条串行」变成「等待最慢的一条」。真正的瓶颈是文件删除而不是 `BEGIN/COMMIT`（单次约 1-3ms），所以这个取舍的实际收益反而更大。

### 补记：两处此前漏做的项（本轮补齐）

| 项 | 位置 | 改动 |
|---|---|---|
| P2-6 后半 | `RecordsScreen.tsx` | 原来每个餐次 `shown.filter(...)` 再对每行 `data.meals.find(...)`，对 n 行是 O(4n + n×组内大小)。改为组件内一次遍历分组（`groups` + `mealById`），并把餐次常量提成 `PERIODS`。 |
| 4.4 | `OreaTabs.tsx:16` | 删除只包一个子元素的 Fragment，直接返回 `<Surface>`。 |

### 明确不做的可读性建议

| 项 | 原因 |
|---|---|
| `MealListRow.client_op_id` | 它确实没有 UI 消费者，但**测试夹具把它当作 `MealListRow` 的一部分在构造**（`meal-result-slot.test.tsx`、`ui-presentation.test.ts`）。删类型字段要连带改夹具，收益只是每行少读一个 UUID，不值。 |
| `App.tsx` 的 `styles` 合并进 `AndroidStartupScreen` | 纯文件组织，3 条样式，改动只会让 diff 变大。 |
| `App.tsx` 拆 `useMealCapture` hook | 这是重构议题不是缺陷；涉及相机/相册/保存三条流程的搬迁，应当独立排期并配 UI 回归，不适合塞进审查修复里。 |

### 仍未处理（与上轮相同，均需当前环境之外的条件）

| 项 | 原因 |
|---|---|
| 物化列（迁移 v8） | 需要设计决策 + 不可回退，建议与食品营养数据库同批 |
| 移除 `@react-native-community/datetimepicker` | 需重新 prebuild 并回归原生构建 |
| 28 个只在本文件使用的 `export` | 建议单独 `chore:` 提交 |





