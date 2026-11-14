# 性能瓶颈全量分析与优化建议

| 项目 | 内容 |
|---|---|
| 分析对象 | `health-ai-app`（Expo 58 / React Native 0.88.1 / React 19.3.0 / Hermes） |
| 版本 | `0.3.27`（androidVersionCode 43） |
| 代码范围 | `src/` 全部 183 个 TS/TSX 文件，20,737 行；`App.tsx`；`metro.config.js`；`app.config.cjs` |
| 分析方式 | 全文件静态审查 + 用项目自身 `MIGRATIONS` 在临时目录建合成库实测查询与执行计划 |
| 分析日期 | 2026-11-14 |
| 约束 | **只读分析，未修改任何业务代码**；不引用既有报告结论 |

---

## 一、结论摘要

这套代码的 **SQL 与索引层基本是健康的**：迁移 1–11 里 18 个索引（含 3 个部分索引）、批量插入、只读事务、空更新抑制都做到了位。实测 2000 餐规模下，所有热查询都在亚毫秒到 6 毫秒量级（内存库）。

真正的瓶颈不在 SQL，而在四处结构性设计：

1. **一把进程级 Key 门闩被撑到了整段网络请求的边界上** —— 识别请求在途 5–60 秒期间，所有涉及 Key 的操作（保存、删除、恢复队列、领取下一个任务）全部排队。
2. **单连接串行队列把长维护事务排进了首屏路径** —— 冷启动时在全表 `UPDATE meals` 之后才 `setReady(true)`，而 200 条语句的残留回收事务紧接着和首页读抢同一条队列。
3. **React 层零 memo + 根状态扇出** —— `AppContent` 上挂着约 25 个 state，任一变化重建整屏；单次识别任务约引发 10 次整树重渲染，而最重的 `MealResultScreen` 是 591 行。
4. **详情页把 2048px 主图当作缩略图用** —— 多图餐食会一次性解码 5 张全尺寸位图（约 63MB），是低端机「打开记录就闪退」的典型成因，而修复只需一行。

按“用户可感知”排序，P0-1 是第一优先，因为它把**网络延迟直接转嫁给了 UI 操作**；P0-3 是修复成本最低、风险最高的一项（OOM 是崩溃，不是卡顿）。

---

## 二、瓶颈总览

| ID | 级别 | 问题 | 主要位置 | 影响面 | 预估收益 | 改动成本 |
|---|---|---|---|---|---|---|
| P0-1 | 🔴 P0 | Key 门闩横跨网络请求 | `jobRunner.ts:309-453` | 识别期间所有 Key 操作挂起 ≤60s | 高 | 小 |
| P0-2 | 🔴 P0 | 冷启动全表 UPDATE 挡首屏 + 200 语句事务抢连接 | `keyAndMaintenance.ts:98-101`、`retention.ts:74-90` | 冷启动耗时、首屏骨架停留 | 高 | 中 |
| P0-3 | 🔴 P0 | 详情页用 2048px 主图做 64dp 缩略图 | `MealRoute.tsx:101`、`MealResultScreen.tsx:298-306` | 多图餐食内存峰值 ≈63MB，抖动/OOM | 高 | 极小 |
| P1-1 | 🟡 P1 | 缺 `synchronous=NORMAL`，`secure_delete=ON` 写放大 | `migrations.ts:244-248` | 全部写路径延迟 | 中高 | 极小 |
| P1-2 | 🟡 P1 | 零 `React.memo` + 根状态扇出 | `App.tsx:46-118`、全局 | 每次状态变化整屏 reconcile | 高 | 大 |
| P1-3 | 🟡 P1 | `NumberText` 每帧 `setState` | `Texture.tsx:12-27` | 首页数据到达时 600ms 掉帧 | 中 | 小 |
| P1-4 | 🟡 P1 | 单任务重复原生往返（Keystore ×6、网络状态 ×3） | `jobRunner.ts:193-199, 311-312` | 队列吞吐 | 中 | 小 |
| P1-5 | 🟡 P1 | `listRecordDates` 全历史 DISTINCT | `recordsData.ts:19` | 记录页进入、每次改餐 | 低中 | 小 |
| P1-6 | 🟡 P1 | `activeResultJson` 每行重算 JSON | `sqlFragments.ts:16-22` | 首页/内部诊断 | 中（随时长增长） | 中 |
| P1-7 | 🟡 P1 | 嵌套事务永久死锁无运行时守卫 | `sqlDatabase.ts:19-24` | 一次重构即“App 卡死无日志” | 风险 | 极小 |
| P1-8 | 🟡 P1 | AI 回答打字机 33 次/秒 `setState` | `RecipeAssistantDock.tsx:27-36` | 食谱页 AI 回答期间持续掉帧 | 中 | 小 |
| P2-1 | 💭 P2 | 列表缩略图无 resize/cache 策略 | `MealThumbnail.tsx:21` | 列表滚动灰闪、iOS 大图解码 | 低 | 极小 |
| P2-2 | 💭 P2 | 队列收尾整份快照刷新 | `useJobQueue.ts:66` | 每次任务多 4 次 Keystore | 低 | 极小 |
| P2-3 | 💭 P2 | 记录页无虚拟化 | `RecordsScreen.tsx:105-137` | 补记密集日 | 低 | 中 |
| P2-4 | 💭 P2 | 日志 dev 模式逐条 JSON 序列化 | `logger.ts:34-48` | 队列运行期 JS 抖动 | 低 | 极小 |

---

## 三、P0 详解

### P0-1 · 🔴 Key 门闩把整段网络请求锁在里面

**位置**：`src/application/jobRunner.ts:309`（`processJob` 内）

```ts
return withKeyGate(async () => {
  if (!(await configurationCheck())) return fail(...);
  ...
  const res = await callDeepSeekChat({ ... });   // ← 5–60 秒都在这把锁里
  ...
  outcome = await completeJob(deps.db, { ... });
  ...
});                                              // :453 才释放
```

**为什么是阻塞**

`withKeyGate`（`src/application/keyGate.ts:2-7`）是进程级单链互斥：

```ts
let tail: Promise<unknown> = Promise.resolve();
export function withKeyGate<T>(work: () => Promise<T>): Promise<T> {
  const run = tail.then(work);
  tail = run.then(() => undefined, () => undefined);
  return run;
}
```

锁只在 `work` 返回的 promise settle 时释放。而 `DEFAULT_TIMEOUT_MS = 60_000`（`deepseek/config.ts:11`），视觉请求典型 5–15 秒。这段时间内下列操作全部排队：

| 被阻塞的操作 | 位置 | 用户可见后果 |
|---|---|---|
| 保存 / 替换 Key 的写盘段 | `keySetup.ts:105, 135, 152` | 点“保存”后按钮一直转圈，最长 60 秒 |
| 删除 Key | `keyAndMaintenance.ts:22` | 整段无响应 |
| 恢复已授权队列 | `keySetup.ts:176` | 点击无反馈 |
| `claimNextJob`（下一个任务） | `jobRunner.ts:198` | 队列串行被网络延迟二次放大 |

一次 `maxJobs = 10` 的队列运行，门闩有 **80% 以上的墙钟时间**被持有。更糟的是**取消也释放不了**：`cancelRun` 只 abort fetch，锁要等整个 promise 收尾走完。

**建议**

门闩只需要覆盖「读 Key → 校验实例 → 起请求」三步，不需要覆盖等待响应和落库：

```ts
// 建议形态（示意，不是最终实现）
const admitted = await withKeyGate(async () => {
  if (!(await configurationCheck())) return null;
  const ok = await reserveRequest(deps.db, job.jobId, instance, deps.now(), true,
    async () => !opts.signal?.aborted && await deps.isOnline() && await keyMatches(), singleRequest);
  return ok ? { apiKey } : null;
});
if (!admitted) return fail(deps, job, 'cancelled', '未发送请求：授权或运行条件已变化');

const res = await callDeepSeekChat({ apiKey: admitted.apiKey, body, ... });  // 锁外
```

`startReservedMealRequest` 已经在 `BEGIN IMMEDIATE` 内做了「发送前最后一次条件校验」，可以承担这个职责；把 `await callDeepSeekChat(...)` 之后的解析与 `completeJob` 完全移出闸门即可。锁持有时间从秒级降到毫秒级。

**注意**：移动边界时不要破坏 `delivery.sent` 的记账语义 —— `startFetch` 回调里的 `invoked` 仍是「请求是否真的发出」的唯一真值，这个不变。

---

### P0-2 · 🔴 冷启动全表 UPDATE 挡首屏，200 语句事务与首页读抢队列

**位置**：
- `src/app/useAppBoot.ts:31` → `recoverOnStartup(d)`，在 `:39` 的 `setReady(true)` **之前**
- `src/application/keyAndMaintenance.ts:98-101` → `recoverInterruptedJobs(..., sweepAllMeals = true)`
- `src/infrastructure/persistence/retention.ts:74-90`

**链路**

```
useAppBoot (首屏前)
  └─ recoverOnStartup
       └─ recoverInterruptedJobs(sweepAllMeals=true)
            └─ syncMealStatusFromJobs(txn, now)          ← 全表 UPDATE meals
                 WHERE 里再算 CASE + 2 个相关子查询

setReady(true)
  └─ deferredStartupMaintenance
       ├─ purgeDeletedMealRemnants → 一个事务内最多 50×4 = 200 条语句
       ├─ clearDeletedMealTaskText → 全表 UPDATE ai_jobs（含递归 CTE）
       └─ findOrphanPhotos → 递归遍历 photos/ 目录
```

**实测证据**

用项目自身的 `MIGRATIONS` + `jobFilters.retiredReplaceJob` 在 /tmp 建 2000 餐 / 2400 任务 / 12000 食物行，跑 `EXPLAIN QUERY PLAN`：

```
SCAN meals USING INDEX idx_meals_captured
CORRELATED SCALAR SUBQUERY 3 → SEARCH j → USE TEMP B-TREE FOR LAST TERM OF ORDER BY
CORRELATED SCALAR SUBQUERY 4 → SEARCH f USING COVERING INDEX idx_food_items_meal
CORRELATED SCALAR SUBQUERY 5 → SEARCH j → USE TEMP B-TREE FOR LAST TERM OF ORDER BY
CORRELATED SCALAR SUBQUERY 1 → SEARCH f ...
CORRELATED SCALAR SUBQUERY 2 → SEARCH j → USE TEMP B-TREE FOR LAST TERM OF ORDER BY
```

`mealStatusSync.ts` 里的 `mirrored` 表达式在 `SET`、`IS NOT NULL`、`status IS NOT` 三处各求值一遍，加上 `EXISTS` 前置条件，**每行最多 5 次子查询 + 3 次临时 B 树排序**。内存库 2000 行耗时 0.8ms；换算到中端 Android（WAL + `secure_delete` + 冷页缓存未命中）约为 20–60ms。

关键不在这个绝对数字，而在于它**串在首屏路径上，并且和首页第一次 `loadDashboard` + `loadPlanningState` 共用同一条串行连接**（`sqlDatabase.ts:37-72`）。

`purgeDeletedMealRemnants` 更重：单事务 200 条 `DELETE`，删除对象是 `ai_jobs.result_json`（单条可达数十 KB），而 `secure_delete = ON` 会让每次删除额外做清零写。

**建议**

1. **`mirrored` 只算一次**。当前写法把它当宏展开 3–5 遍，最直接的改法是先筛出候选行，再对候选行算状态：

   ```sql
   -- 先用廉价条件缩小集合（走索引，不做子查询）
   WITH affected AS (
     SELECT id, revision FROM meals
     WHERE deleted_at IS NULL AND EXISTS (SELECT 1 FROM ai_jobs j WHERE j.meal_id = meals.id)
   )
   UPDATE meals SET status = <mirrored>, updated_at = ?
   WHERE id IN (SELECT id FROM affected)
     AND status IS NOT <mirrored>;
   ```

   或更彻底：给 `meals` 加一列 `status_mirror`，在 `claimNextJob` / `completeJob` / `failJob` 写路径上维护，读路径直接比列。这样状态同步从「每行 5 次子查询」变成一次列比较。

2. **`sweepAllMeals` 用版本号 gating**。当前每次冷启动都做全表修复，但注释里写明它的目的是「旧版本升级可能留下不一致」。用 `app_settings` 记一个 schema/版本号，只有版本变化才 sweep：

   ```ts
   const lastSwept = await db.getFirstAsync<{ value: string }>(
     "SELECT value FROM app_settings WHERE key='meal_status_swept_version'");
   if (lastSwept?.value === String(SCHEMA_VERSION)) return 0;
   ```

3. **`purgeDeletedMealRemnants` 拆小事务**。`batch = 50` 改成「每餐一个事务」或 `batch = 5`，让 UI 读请求能在事务之间插队。代价是失去原子性，但这个操作本身可重入（下次启动会重扫），原子性不是硬要求。

4. **维护任务延后到交互之后**。`deferredStartupMaintenance` 已命名为 deferred，但仍紧跟 `setReady` 同步触发。用 `InteractionManager.runAfterInteractions` 包一层，让首帧渲染先完成。

---

### P0-3 · 🔴 详情页把 2048px 主图塞进 64dp 缩略图

**位置**：
- `src/app/screens/MealRoute.tsx:101` —— 只传了主图 URI
- `src/features/meals/MealResultScreen.tsx:298-306` —— 用它在 64×64 的槽位里渲染

```tsx
// MealRoute.tsx:101
photos={d?.photos.map(p => ({ id: p.id, uri: deps.files.toUri(p.relative_path), available: ... }))}

// MealResultScreen.tsx:~299-303（多图时底部的 64dp 缩略图条）
<Pressable style={{ width: 64, height: 64, ... }}>
  <Image source={{ uri: photo.uri }} resizeMode="cover" style={StyleSheet.absoluteFill}
    onError={...} />
</Pressable>
```

**为什么是问题**

`p.relative_path` 是**落盘主图**，规格由 `photoStore.ts:33` 决定：

```ts
export const STORED_MAX_EDGE_PX = 2048;
export const THUMB_MAX_EDGE_PX = 320;   // 缩略图已经生成了，但详情页没用
```

一张 4:3 的 2048×1536 图解码成 RGBA 位图是 `2048 × 1536 × 4B ≈ 12.6MB`。RN 的 `Image` 在 **iOS 不做解码前降采样**（`resizeMethod` 是 Android 专有），Android 在没有 `resizeMethod="resize"` 时也倾向于原尺寸解码。所以：

- 单图餐食：主图区 1 张 ≈12.6MB（合理，它本来就是全宽展示）
- **5 图餐食：主图 12.6MB + 缩略图条 5×12.6MB ≈ 75MB**，全部为 64dp 的视觉服务

这是低端 Android 上「打开一条多图记录就卡住甚至闪退」的典型成因 —— OOM 是崩溃，不是卡顿，所以排在 P0。

**建议**

`thumbRelativePath()` 已经存在（`domain/photos/photoPaths.ts`），首页 `MoonlightHome.tsx:119` 和记录页 `RecordsScreen.tsx:126` 都在正确使用它，只有详情页漏了：

```tsx
// MealRoute.tsx
photos={d?.photos.map(p => ({
  id: p.id,
  uri: deps.files.toUri(p.relative_path),
  thumbUri: deps.files.toUri(thumbRelativePath(p.relative_path)),   // 新增
  available: p.status === 'local_saved',
}))}

// MealResultScreen.tsx：64dp 条改用 thumbUri，并且直接复用 MealThumbnail
<MealThumbnail uri={photo.thumbUri} fallbackUri={photo.uri}
  imageStyle={{ width: 64, height: 64 }} placeholderStyle={{ width: 64, height: 64 }}
  accessibilityLabel={`第 ${index + 1} 张照片`} />
```

复用 `MealThumbnail` 而不是裸 `Image` 还有个额外好处：旧版本照片没有缩略图时，它会自动回退到主图，不需要写降级分支。

**验收**：打开一条 5 图餐食，用 Android Studio Memory Profiler 看 `Bitmap` 峰值应从 ≈75MB 降到 ≈15–20MB（只剩主图区一张）。

---

## 四、P1 详解

### P1-1 · 🟡 缺 `synchronous=NORMAL`，`secure_delete=ON` 造成写放大

**位置**：`src/infrastructure/persistence/migrations.ts:244-248`

```ts
export async function applyPragmas(db: SqlDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await db.execAsync('PRAGMA foreign_keys = ON;');
  await db.execAsync('PRAGMA secure_delete = ON;');
}
```

**问题 A：`synchronous` 未设置**

WAL 模式下 SQLite 默认 `synchronous = FULL`，即**每次 COMMIT 都要 fsync WAL 文件**。单次识别任务至少 4 个写事务：

| 阶段 | 函数 | 事务 |
|---|---|---|
| 领取 | `claimNextJob` | BEGIN IMMEDIATE → UPDATE ai_jobs → UPDATE meals → COMMIT |
| 预留额度 | `reserveRequest` | BEGIN → UPDATE consent → INSERT attempt → COMMIT |
| 发送前校验 | `startReservedMealRequest` | BEGIN → SELECT → COMMIT |
| 完成 | `completeJob` | BEGIN → 3×SELECT → UPDATE ×2 → DELETE food → INSERT food → UPDATE meals → COMMIT |

一次 `maxJobs = 10` 的运行就是 40 次 fsync。Android eMMC 在随机写压力下单次 fsync 可达 2–10ms，这是 80–400ms 的纯等待。

**建议**：

```ts
await db.execAsync('PRAGMA synchronous = NORMAL;');
```

WAL + `NORMAL` 是 SQLite 官方推荐的移动端配置：应用崩溃不会丢数据，只在**操作系统崩溃或断电**时可能丢最后一个事务，且**不会损坏数据库**。对本 App 而言，最坏情况是「刚写入的识别结果丢失，任务回到 queued 重跑」——可接受。

**问题 B：`secure_delete = ON`**

它让每次 `DELETE` 和每次让行变短的 `UPDATE` 都把旧内容用 0 覆写。这个 App 的删除很频繁：

- `purgeDeletedMealRemnants` 删 `ai_jobs.result_json`（大 BLOB）
- `clearMealTaskText` 把 `result_json` / `raw_content_excerpt` 置 NULL（行缩短 → 清零）
- 每次纠正复制 `food_items` 后删旧行

**建议**：改成 `PRAGMA secure_delete = FAST;` —— 仍然清零被删除记录的内容，但不擦除整页与空闲页，写放大显著下降。对「照片文件不走数据库」「用户说明有独立的 `clearMealTaskText` 收敛」这两条既有保证没有影响。

**问题 C：其余 pragma 未调**

```ts
await db.execAsync('PRAGMA cache_size = -8000;');    // 约 8MB page cache
await db.execAsync('PRAGMA temp_store = MEMORY;');   // 那些 TEMP B-TREE 走内存
```

`temp_store = MEMORY` 对 P1-7 里那 3 次 `USE TEMP B-TREE FOR ORDER BY` 特别对症。

---

### P1-2 · 🟡 全项目 0 处 `React.memo`，根状态扇出导致整屏重渲染

**位置**：`App.tsx:46-118`

**问题**

`AppContent` 一个组件里挂了 7 个 hook 的全部状态：

| Hook | 暴露的 state |
|---|---|
| `useLocalSnapshot` | `planning`、`homeDate`、`homeCalendar`、`homeRecordDates`、`dateFloorSources`、`dashboard`、`keyState`、`failedCount`、`meals`、`mealCount` |
| `useRecordsData` | `useSyncExternalStore` 根级订阅（`date`/`data`/`loading`/`error`/`dates`） |
| `useJobQueue` | `running`、`lastRun`、`operations`、`jsonMode`、`timeoutSec` |
| `useMealDetail` | `detailEpoch`、`detail`、`detailError`、`detailWarning` |
| `usePhotoCapture` | `pending`、`cameraSession`、`cameraPhoto`、`cameraStage`、`submitting`、`submitMsg`、`albumBackfill`… |
| `useRecipeSession` | `panelOpen`、`messages`、`sending` |
| `useNavigation` | `nav`（每次 dispatch 换新对象） |

任何一处 `setState` → `AppContent` 重渲染 → `screen = <AppRouter .../>` 重建 → `AppRouter` 重渲染 → 当前整屏 reconcile。

而 **`grep -rn "React.memo"` 在整个 `src/` 返回 0 条**，没有任何一处可以 bail out。

**单次识别任务的重渲染次数**（从相机进入结果页这条路径）：

```
save()          setPending(null) / setSubmitting(true) / setCameraSession(null) / setCameraPhoto(null) / setResultMealId
runQueue        setRunning(true) / setOperations(+)
onRecordsChanged bumpDetailEpoch → setDetailEpoch
收尾            setRunning(false) / setOperations(−) / setLastRun
detail 读取完成  setDetail
```

约 **10 次整树重渲染**，每次都要 reconcile `MealResultScreen`（591 行、上百个元素）。

**建议（按依赖顺序，不能跳步）**

1. **先稳定回调**。现在这些每次渲染都是新函数，memo 会被直接击穿：
   - `App.tsx:57` `selectHomeDate`、`:104` `openMeal`、`:72` `minSelectableDate`
   - `AppRouter.tsx:57` `openMe`、`:66` `onReload` / `onOpenHealth` / `onRecords`
   - `useLocalSnapshot` 返回的 `data` / `home` 每次都是新对象 —— 改成按字段直传，或对 `data` 做 `useMemo`。
2. **再 memo 边界组件**：`AppRouter`、`MoonlightHome`、`RecordsScreen`、`MealResultScreen`、`RootTabs`、四个 overlay。
3. **最后把 `operations` 下移**。`useJobQueue` 的 `operations` 只有内部诊断页用（`AppRouter.tsx:102-106`），却挂在根上；把它挪到 `InternalDiagnosticsScreen` 内部的 store 可省掉两次根渲染。
4. **`nav` 是 memo 的最大敌人**。`useNavigation` 每次 dispatch 都换 `nav` 对象引用，而 `usePhotoCapture` 的 12 个 `useCallback` 全都 `dep: nav`。建议在 `stack.ts` 里按 `route.name` + `route` 的字段做一层浅比较，让相同位置的导航状态保持引用稳定。

这一步是收益最高、但工作量也最大的一项，建议**单独一个迭代**做，并配一个「重渲染次数」的回归指标。

---

### P1-3 · 🟡 `NumberText` 每帧 `setState`

**位置**：`src/ui/qingshi/Texture.tsx:12-27`

```tsx
const listener = progress.addListener(({ value: fraction }) => {
  current = start + (value - start) * fraction;
  setDisplay(current);                       // ← 每一帧一次
});
const animation = Animated.timing(progress, { toValue: 1, duration: 600,
  easing: Easing.out(Easing.cubic), useNativeDriver: false });
```

`useNativeDriver: false` + JS 监听器 = **600ms 内 36–60 次 React 提交**。首页有 4 个 `NumberText`（剩余热量 + 碳水/脂肪/蛋白质），数据到达时同时播放；全项目共 8 处使用。

注释里写「每次 setState 只重渲染当前 Text」，这个判断是对的 —— 单次提交很便宜。但在低端 Android 上，600ms 内每帧 4 个 Text 的 Fabric commit，正好撞上首屏图片解码与列表挂载，是「首页进来先顿一下」的典型成因。

**建议（三选一，按侵入性递增）**

- 最省事：`if (reduceMotion) 直接显示终值`之外，再加一个「首帧不做过渡」的守卫，只在**数值变化**（`from.current !== 0`）时才播动画。
- 中等：把插值降到 15–20 帧的阶梯（`duration: 600` 但每 40ms 更新一次）。
- 最彻底：`Animated.Text` + `setNativeProps({ text })`，绕开 React 提交树。注意 `setNativeProps` 与 Fabric 的兼容性需要在 RN 0.88 上验证一次。

---

### P1-4 · 🟡 单任务重复原生往返

**位置**：`src/application/jobRunner.ts:193-199` 与 `:311-312`

`doRun` 的每轮循环里：

| 调用 | 次数 | 底层成本 |
|---|---|---|
| `checkConfiguration()`（`permit.check`） | 2 | native config 读 + `JSON.stringify` 比较 |
| `deps.isOnline()` | 3 | `Network.getNetworkStateAsync()` 原生 IPC |
| `keyMatches()` → `deps.keys.loadVerified()` | 2 | 每次 3 次 SecureStore 读 = **6 次 Keystore 解密** |

注释里已经注意到「读 Key 是 5 次 Keystore 解密」，并在心跳路径上做了跳过（`useLocalSnapshot.ts:53` 的 `includeKey`），但**队列路径没做同样的优化**。

**建议**

一次 `executeRun` 内缓存：

```ts
// executeRun 开头读一次，循环内复用
const { key: apiKey, instance } = await deps.keys.loadVerified();   // 已有，:167
let lastOnline = await deps.isOnline();
```

`keyMatches()` 的语义是「发送前 Key 没被换掉」，而 `withKeyGate` 已经保证了「换 Key 的操作不可能与请求并发」—— 所以循环内的重复校验可以降为「只在 gate 边界处查一次」。稳态下这能把每任务的 6 次 Keystore 解密降到 0–2 次。

---

### P1-5 · 🟡 `listRecordDates` 全历史 DISTINCT

**位置**：`src/features/records/recordsData.ts:19`

```ts
listRecordDates: (today) => listRecordDates(deps.db, '0001-01-01', today),
```

注释说明这是刻意的（「补记最早日取全部已有统计日，不截取近 400 天」）。但代价是：**每次进入记录页 + 每次 `refreshAll`（= 每次改餐、每次任务状态变化）** 都跑一次全历史范围扫描。虽然 `idx_meals_statistics_date` 让 `DISTINCT` 可以通过索引跳跃完成，成本仍随历史线性增长。

**建议**

任选其一：

1. 维护一张 `record_dates(statistics_date TEXT PRIMARY KEY)`，在 `submitPhoto` / `cancelMeal` 写路径里同步维护——查询退化为一次全表扫索引，通常是几十行。
2. 缓存到 `app_settings`（JSON 数组），写路径失效，读路径命中即返回。
3. 至少分两段：近 90 天走索引，更早的按 `strftime('%Y-%m')` 聚合后只取月份首日。

---

### P1-6 · 🟡 `activeResultJson` 每行重算 JSON

**位置**：`src/infrastructure/persistence/sqlFragments.ts:16-22`

一个相关标量子查询，内部：

- `json_valid(old.result_json)` 出现 3 次
- `json_extract(... '$.replace_review.status')` 1 次
- `json_extract(... '$.append_review.status')` 1 次
- `ORDER BY CASE WHEN EXISTS(...) AND CASE WHEN json_valid(...) ... END` —— 无法走索引，必然建临时 B 树

被用于 `readDashboardMeals`（每天每餐一行）和 `listActiveMeals`（50 行，且每行还叠加一个 `snapshotFoodsJson`）。

**实测（内存库，`listActiveMeals(50)`）**

| 规模 | 耗时 |
|---|---|
| 600 餐 / 720 任务 / 3600 食物 | 2.32 ms |
| 2000 餐 / 2400 任务 / 12000 食物 | 6.35 ms |

对规模是**线性**的 —— 说明 `LIMIT 50` 的提前终止没有生效，每行都在重算。

**建议**

把 JSON 里的两个派生字段落成真正的列（迁移 12）：

```sql
ALTER TABLE ai_jobs ADD COLUMN replace_review_status TEXT;
ALTER TABLE ai_jobs ADD COLUMN append_review_status TEXT;
CREATE INDEX idx_ai_jobs_review ON ai_jobs(meal_id, state, replace_review_status, append_review_status);
```

在 `completeJob` / `failJob` 写 `result_json` 的同一处顺带解析并写入（解析本来就在做）。`json_valid` 的兜底逻辑保留在写入侧一次，读侧不再需要 `CASE WHEN json_valid(...)` 三连。

---

### P1-7 · 🟡 嵌套事务会永久死锁，但没有运行时守卫

**位置**：`src/infrastructure/persistence/sqlDatabase.ts:19-24`

```ts
/**
 * **在 task 内调用外层 db（包括再开 db.transaction / db.runAsync）会永久死锁**：
 * 它排在本事务之后，而本事务在等它。
 */
```

文档写得很清楚，但只靠注释约束。以性能视角看，这是**最坏的失败模式**：不是报错、不是降级，而是 App 直接冻住且日志里什么都没有。

**建议**

加一个运行时标记，让误用**快速失败**：

```ts
let inTransaction = false;
const runTransaction = (begin: string) => (task: (txn: SqlExecutor) => Promise<void>) =>
  serial(async () => {
    if (inTransaction) throw new Error('nested transaction: 事务内不得调用外层 db');
    inTransaction = true;
    try { await raw.execAsync(begin); ... } finally { inTransaction = false; }
  });
```

同时在 `runAsync` / `getFirstAsync` / `getAllAsync` 里也检查这个标记（它们同样会死锁）。多写 6 行，换掉一个「无法诊断的生产事故」。

---

### P1-8 · 🟡 AI 回答打字机 33 次/秒 `setState`

**位置**：`src/features/recipes/RecipeAssistantDock.tsx:27-36`

```tsx
function StreamedReply({ text, animate, children }) {
  const [count, setCount] = useState(animate && !reduceMotion ? 0 : text.length);
  useEffect(() => {
    if (count >= text.length) return;
    const timer = setTimeout(() => setCount(n => Math.min(text.length, n + 2)), 30);
    return () => clearTimeout(timer);
  }, [count, text.length]);
  ...
  return <><Text accessibilityLabel={text} style={s.reply}>{text.slice(0, count)}</Text>...
```

**成本**

每 30ms 推进 2 个字符 = **33 次/秒 `setState`**。回复上限 `MAX_REPLY_CHARS = 300`（`recommendation.ts:11`），所以一条完整回答要 150 个 tick ≈ **4.5 秒的 33fps 重渲染**。

单次提交本身很便宜（一个 `Text` + 一次 `slice`），问题在于它持续占用 JS 线程 —— 而这段时间用户往往正在面板里滚动看推荐卡，滚动动画与每 33ms 一次的 commit 抢同一条线程。`reduceMotion` 分支已经存在（直接显示全文），说明作者意识到动效成本，但**默认路径仍是最贵的那条**。

**建议**

按剩余长度自适应步长，让总时长固定而不是随文本线性增长：

```tsx
const remaining = text.length - count;
const step = Math.max(2, Math.ceil(remaining / 30));   // 约 30 个 tick ≈ 1s 走完
const timer = setTimeout(() => setCount(n => Math.min(text.length, n + step)), 30);
```

或者在中文场景下按「每 tick 推进 1 个语义片段（标点/词）」，视觉上更像真流式，帧数还更少。

---

## 五、P2 细节

### P2-1 · 缩略图无 resize / cache 策略

`src/ui/qingshi/MealThumbnail.tsx:21`

```tsx
<Image key={current} source={{ uri: current }} style={imageStyle}
  onError={() => setAttempt(n => n + 1)} accessibilityLabel={accessibilityLabel} />
```

三个缺失：

- Android 没有 `resizeMethod="resize"`，默认 300ms 淡入会让快速滚动时列表背景发灰；加 `fadeDuration={0}` 可消除。
- iOS 不支持 `resizeMethod`，`fallbackUri` 回退到 **2048px 主图**时会全尺寸解码（约 16MB/张）。
- `sources` 数组每次渲染重建（`useMemo` 可省）。

建议：回退分支不要直接上主图，改为「首次保存时就生成缩略图」的强约束（旧数据用一次性迁移补齐），或给 `Image` 加 `blurRadius` 占位 + `defaultSource`。

### P2-2 · 队列收尾整份快照刷新

`src/app/useJobQueue.ts:66`

```ts
if (keyPaused || routeName === 'home' || routeName === 'aiKey') await refresh(d);
```

`refresh` 默认 `includeKey = true`，即 4 次 SecureStore 读。队列运行期间 Key 状态不会变（变化由 `keyPaused` 分支带回来），可以传 `refresh(d, true, false)`。

### P2-3 · 记录页无虚拟化

`src/features/records/RecordsScreen.tsx:105-137` 用 `PageScaffold` 的 `ScrollView` + `PERIODS.map` 全量渲染。普通场景（一天 3–6 餐）没问题，但补记密集日（相册批量导入 20+ 条）会一次性挂载全部行 + 全部缩略图。建议超过 12 条时切到 `FlatList`，或对「已折叠到 4 条以上」的分组做懒展开。

### P2-4 · 日志在 dev 模式逐条 JSON 序列化

`src/infrastructure/logging/logger.ts:34-48`：每条日志都 `JSON.stringify(fields)` + `truncate(redactSecrets(...))`。队列运行时一条任务会写 6–10 条日志，脱敏正则对整串跑一遍。生产构建里 `__DEV__ === false` 不会 `console.log`，但**序列化和脱敏仍然会执行**。建议把 `detail` 的构造挪到 `if (isDev)` 或显式开启的诊断开关内。

### P2-5 · 其他

| 位置 | 观察 |
|---|---|
| `AppRouter.tsx:68` `useMemo(() => createHealthPlanning(deps), [deps])` | 每次 `deps` 变化重建，`deps` 在 App 生命周期内稳定，无问题；但 `healthPlanning` 传给了 `HealthProfileScreen` 且每次渲染都是同一引用，memo 化时可利用 |
| `MoonlightHome.tsx:39` `mealCalories(data?.meals ?? [])` | 未 memo，每次渲染重算；数据量小，可忽略，但配上 P1-2 的整屏重渲染后值得 memo |
| `RecipesScreen.tsx:202` `renderItem` 内联闭包 | `extraData` 变化时全部可见卡片重渲染；`categoryLabel` 每次 `find` O(10) |
| `theme.tsx:27` `value={{...}}` | 每次 provider 渲染换新对象；实际只在字体加载/减弱动效切换时触发，影响可忽略 |
| `useAppLifecycle.ts:89` 心跳 `setInterval` | `running` 翻转会重建 timer，30s 计数被重置；语义上无害，但会让「空转检查」在最忙的时候反而不跑 |

---

## 六、已验证健康的部分（优化时不要拆掉）

这些是代码里已经做对的地方，回顾时值得保留：

**数据库层**

- `insertActiveFoodRows`（`recognitionFoodValues.ts:14-21`）批量插入 40 行/语句，并且用 `19 × 40 = 760 < 999` 守住旧 SQLite 的参数上限 —— 这是很少见的细致。
- 迁移 7 的 5 个补充索引、迁移 8 的 `idx_ai_jobs_photo`（注释里留了 28.8ms → 15.9ms 的实测）。
- 部分索引 `WHERE deleted_at IS NULL`（`meals`、`meal_photos`）让软删除不污染索引体积。
- `readTransaction`（DEFERRED）用于首页/档案这类纯查询，注释明确「不拿写锁」。
- `syncMealStatusFromJobs` 里 `status IS NOT <计算值>` 的空更新抑制，避免无意义地放大 WAL。

**React 层**

- 心跳的三层节流做得非常到位：`inFlightJobSignature` 指纹去重（`useAppLifecycle.ts:100`）+ `showDashboard` 的 JSON 签名去重（`useLocalSnapshot.ts:34-39`）+ 2s 心跳跳过 Key 与日历查询（`includeKey` / `includePicker`）。这三项把「每 30 秒一次全量读」压成了「一条 SQL」。
- `RecordsDataController` 用 `useSyncExternalStore` + generation 计数处理竞态，比在 effect 里 `setState` 干净。
- `RecipesScreen` 的 `FlatList` 配置是教科书级：`getItemLayout` + 固定 `rowHeight` + `windowSize={5}` + `key={columns}`，还带滚动位置恢复。

**IO / 打包**

- `hex.ts` 的 `toHex` 分段实现，注释里留了 644ms/701MB → 70ms/113MB 的实测对比，并且解释了为什么不能用 `Array.from(...).join('')`。
- `prepareImageForUpload` 对原生图片引用 `release()`，`renderJpeg` 的 `finally` 里同时释放 `ref` 与 `ctx`，避免连续处理时峰值叠加。
- `metro.config.js` 的 `inlineRequires: true` + 隔离模块别名，让 584KB 的 `recipeData.generated.ts` 不在冷启动解析；321 张 720×720 / 平均 74KB 的 webp 对 150dp 卡片是合理规格。

---

## 七、建议实施顺序与验收指标

| 阶段 | 内容 | 改动量 | 验收指标 |
|---|---|---|---|
| **0** | P0-3 详情页缩略图改用 `thumbRelativePath` + `MealThumbnail` | ~10 行 | 5 图餐食详情页 Bitmap 峰值 ≈75MB → ≈15–20MB |
| **1** | P0-1 收缩 Key 门闩 | ~30 行 | 识别请求在途时点「保存 Key」，落盘耗时 < 200ms；不再出现 > 2s 的按钮转圈 |
| **2** | P1-1 三条 PRAGMA（`synchronous=NORMAL`、`secure_delete=FAST`、`temp_store=MEMORY`） | 3 行 | 单任务 4 次提交的总耗时下降；`PRAGMA integrity_check` 通过 |
| **3** | P1-7 嵌套事务守卫 + P0-2 的 sweep 版本化 | ~20 行 | 误用嵌套事务时立刻抛错；冷启动不再有全表 UPDATE |
| **4** | P0-2 的 purge 拆事务 + 维护任务延后 | ~15 行 | 首屏骨架停留时间不随历史数据量增长 |
| **5** | P1-4 队列内缓存 Key/online | ~20 行 | 单任务 Keystore 解密次数 6 → ≤2（可在 `logger` 里加计数验证） |
| **6** | P1-3 / P1-8 两处逐帧 `setState` 降频 | ~20 行 | 首页数据到达、AI 回答流式输出期间无掉帧 |
| **7** | P1-5 / P1-6 数据模型优化（`record_dates` 表、`*_review_status` 列） | 迁移 + 写路径 | `listActiveMeals` 在 2000 餐规模下 < 1ms；`listRecordDates` 与历史无关 |
| **8** | P1-2 memo 化（**独立迭代**） | 大 | 单次识别任务的整树重渲染次数 10 → ≤3 |

**建议先做 0–5**：阶段 0 是一行改动换一次可能的闪退，优先级最高；1–2 是「卡住」和「写慢」；3–5 是首屏与队列。这六步全部是小改动，不触碰数据模型。7 之后的改动涉及迁移与写路径，需要配套回归测试（项目 `__tests__/` 下已有 114 个测试文件可以依托）。

---

## 附录：实测方法与原始数据

**环境**：Node v22.22.2 / `node:sqlite` 3.51.2（内存库，WAL，`foreign_keys=ON`）
**Schema 来源**：直接 `import` 项目自身的 `MIGRATIONS`（`migrations.ts`），保证与线上一致
**SQL 来源**：直接 `import` 项目自身的 `listActiveMeals` / `loadDashboard` / `countFailedRecognition` / `hasRunnableJobs` / `inFlightJobSignature` / `findMealRecord`
**数据构造**：每餐 1 张照片、1 条 completed 任务（含 4–8 个 food_items，`result_json` 约 1–2KB）；每 10 餐插入 1 条 `replace_photo:v1:correction:*` 任务、每 10 餐插入 1 条 `append_photo:v1:*` 排队任务 —— 覆盖 `retiredReplaceJob` / `officialPhoto` / `activeResultJson` 全部分支

**查询耗时（取 20 次平均）**

| 查询 | 600 餐 | 2000 餐 |
|---|---|---|
| `listActiveMeals(50)` | 2.32 ms | 6.35 ms |
| `loadDashboard(今天)` | 0.29 ms | 0.50 ms |
| `countFailedRecognition()` | 0.05 ms | 0.14 ms |
| `hasRunnableJobs()` | 0.02 ms | 0.02 ms |
| `inFlightJobSignature()` | 0.01 ms | 0.03 ms |
| `findMealRecord(单餐)` | 0.09 ms | 0.17 ms |
| `syncMealStatusFromJobs` 全表 UPDATE | — | 0.8 ms |
| `purgeDeletedMealRemnants` 候选查询（无墓碑） | — | 0.1 ms |

**读法说明**：这些是**桌面内存库**数字，不直接代表真机。中端 Android + WAL + 冷页缓存的典型倍率是 **10–30×**。但相对关系（谁是热点、谁随规模线性增长）是可信的 —— 只有 `listActiveMeals` 表现出明显的线性增长，其余都是常数量级。

**关于未覆盖的部分**：本报告不含真机 profiler 数据（JS 帧耗时、Native 侧 fsync 实测、内存峰值）。上述 P1-2 / P1-3 的收益预估基于代码结构推断，建议在改动前后各跑一次 `npx react-native profiler` 或 Android Studio System Trace 做对照。

