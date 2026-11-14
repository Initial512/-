# AI 健康 App 性能瓶颈全量分析（v0.3.27）

- **审查对象**：`health-ai-app` 全部业务代码（312 个 TS/TSX 文件，`src` 约 2.07 万行）
- **审查快照**：`53b65d3`（初始提交）→ `95cf99d`（HEAD），工作区干净
- **审查方式**：只读静态审查 + 双人独立校验；未运行 App、未执行 profiler、未修改任何代码
- **行号基准**：提交 `95cf99d`
- **结论**：未发现 critical / major 级瓶颈，确认 **9 项 minor 级可优化点**；现有索引、WAL、只读事务、心跳分流、快照签名去重、缩略图落盘等优化已覆盖主要路径

---

## 1. 结论总览

| # | 问题 | 主要位置 | 级别 | 建议优先级 |
|---|------|----------|------|-----------|
| 1 | 冷启动首屏前执行无条件全表状态回填 | `infrastructure/persistence/mealRepository.ts:374-404` | minor | P1 |
| 2 | 首页 30 秒心跳无条件读取完整快照 | `app/useAppLifecycle.ts:89-108` | minor | P1 |
| 3 | 多图详情同时挂载全部主图，缺少显式降采样 | `features/meals/MealResultScreen.tsx:526-556` | minor（验证分歧） | P1 |
| 4 | 上传路径对整串 base64 多次拷贝与全文校验 | `infrastructure/deepseek/visionRequest.ts:76-101` | minor（验证分歧） | P2 |
| 5 | 全历史 DISTINCT 日期查询重复执行 | `application/homeSnapshot.ts:17-23` | minor | P2 |
| 6 | 长食谱详情一次性挂载整篇教程 | `features/recipes/RecipeDetailScreen.tsx:163-197` | minor | P2 |
| 7 | 每次启动执行两次无条件墓碑清理写事务 | `application/keyAndMaintenance.ts:107-121` | minor | P2 |
| 8 | WAL 已开启但未调整 synchronous | `infrastructure/persistence/migrations.ts:244-248` | minor（取舍项） | P3 |
| 9 | 321 张食谱封面约 24MB 全量入包 | `features/recipes/recipeCovers.generated.ts:1-6` | minor | P2 |

> 级别说明：本次没有出现用户可感知的严重卡顿或崩溃级问题，所有条目均为"可持续优化"级别。

---

## 2. 性能关键路径

整个 App 的性能压力集中在五条链路：

```
冷启动
  openHealthDatabase → migrate → resumeDataClear → recoverOnStartup
  → acceptAllPendingAppends → prepareStartupState → setReady
  → 首屏渲染 → deferredStartupMaintenance（重拍恢复 / 墓碑清理 / 保留策略 / 孤儿扫描）

首页稳态
  30s 定时器：hasRunnableJobs → 可能启动队列
  30s / 2s 定时器：refresh() 完整快照 或 inFlightJobSignature 指纹短路
  AppState active / 进入首页：refresh()

识别队列
  claimNextJob（写事务）→ prepareImage（1280px JPEG → base64）
  → buildVisionRequestBody（data URI）→ reserveRequest（写事务）
  → callDeepSeekChat（JSON.stringify）→ completeJob（写事务）

照片展示
  落盘：源图 → 2048px 主图 + 320px 缩略图 → sha256 → 写库
  列表：缩略图；详情：主图（最多 5 张同时挂载）；相机回看：原始全分辨率照片

离线食谱
  首次进入食谱页时才求值：recipeData.generated.ts（584KB）
  + recipeCovers.generated.ts（321 条 require，24MB 资源）
```

---

## 3. 详细发现

### 3.1 冷启动首屏前执行无条件全表状态回填

**位置**：`health-ai-app/src/infrastructure/persistence/mealRepository.ts:374-404`

**现象**
每次进程冷启动，首屏出现之前都会进入一个 `BEGIN IMMEDIATE` 写事务，扫描全部 `meals` 行，并按相关子查询回填 `meals.status`。

**证据链**

1. `app/useAppBoot.ts:31` 先 `await recoverOnStartup(d)`，第 39 行才 `setReady(true)`；该步骤位于首屏关键路径。
2. `application/keyAndMaintenance.ts:97-101` 调用 `recoverInterruptedJobs(db, now, COLD_START_LEASE_MS = 0, true)`，`sweepAllMeals` 恒为 `true`。
3. `mealRepository.ts:380` 的快速返回是 `if (!stale.length && !sweepAllMeals) return 0;`，因此没有超时任务时也不会提前返回。
4. 第 400 行 `syncMealStatusFromJobs(txn, now)` 不传 `mealIds`，退化为全表 `UPDATE meals`；`mealStatusSync.ts:29-36` 中每行都要执行 `EXISTS food_items` 和"最新任务"子查询。
5. `status IS NOT <计算结果>` 守卫只避免实际写行，不避免扫描与子查询求值。

**触发条件**
每次冷启动；数据清除后 `AppContent` 重新挂载时再执行一次。

**影响**
- 与历史餐食数线性相关，直接推迟可用首屏；
- 写事务占用单连接串行队列，紧随其后的快照读取需要排队；
- 按当前量级通常为毫秒到数十毫秒，尚不构成卡死，但属于完全可避免的首屏前开销。

**建议**
- 用 `app_settings` 记录"已修复版本"，全表回填只在版本变化时执行一次；
- 或整体移到 `deferredStartupMaintenance`；
- 启动路径只保留"超时 `processing` 任务恢复"，并保留只读预检。

---

### 3.2 首页 30 秒心跳无条件读取完整快照

**位置**：`health-ai-app/src/app/useAppLifecycle.ts:89-108`

**现象**
停留在首页时，前台每 30 秒执行一次完整快照读取（档案、当日看板、失败计数），即使数据没有变化；变化检测发生在读取之后。

**证据链**

1. `useAppLifecycle.ts:89-106`：非识别状态直接 `refresh(deps, false, false)`；只有 `running` 分支先用 `inFlightJobSignature` 比较指纹。
2. `app/useLocalSnapshot.ts:53-58` → `application/homeSnapshot.ts:34-50`：读取 `loadPlanningState`、`loadDashboard`、`countFailedRecognition`。
3. `infrastructure/persistence/dashboardRepository.ts:69`：对每餐再解析一次 `result_json`（`summarizeRecognition`）。
4. `useLocalSnapshot.ts:34-45`：`JSON.stringify` 只用于避免重复 `setState`，不能省掉数据库读取与 JSON 解析。

**触发条件**
App 前台、当前路由为首页、没有识别任务运行。

**影响**
- 长时间停留首页时的持续耗电；
- 周期性占用 CPU 与数据库，与用户操作争用串行连接；
- 历史数据越多，单次看板查询越慢。

**建议**
读取前先计算廉价变更签名，例如 `meals` / `ai_jobs` 的 `COUNT(*)` 与 `MAX(updated_at)`（可参考 `mealRepository.inFlightJobSignature` 的写法），签名未变则跳过整份快照读取。识别中的 2 秒心跳已经采用这个模式，空闲状态可以复用。

---

### 3.3 多图详情同时挂载全部主图，缺少显式降采样

**位置**：`health-ai-app/src/features/meals/MealResultScreen.tsx:526-556`

**现象**
多照片详情把全部照片同时挂进横向 `ScrollView`，每张都按存储主图（长边 2048）加载，没有虚拟化或显式降采样；相机回看还直接显示全分辨率原片。

**证据链**

1. `MealResultScreen.tsx:542` 用 `photos.map` 渲染全部照片，第 546 行每张使用 `absoluteFill` 的 `Image`，上限 5 张（第 178 行）。
2. `app/screens/MealRoute.tsx:97-104` 传入的是 `listMealPhotos` 的 `relative_path` 主图，不是缩略图。
3. `infrastructure/photos/photoStore.ts:29-37`：主图 `STORED_MAX_EDGE_PX = 2048`，缩略图 `THUMB_MAX_EDGE_PX = 320`。
4. `app/usePhotoCapture.ts:177-183`：`reviewPhoto` 把原始 `sourceUri` 设为 `cameraPhoto`，相机展示层（`MealCameraScreen.tsx:178-192`）直接显示该原片；原片来自 `CameraOverlay.tsx` 的 `takePictureAsync({ quality: 1 })`。

**触发条件**
打开含 2–5 张照片的餐食详情，或拍照后进入回看阶段。

**影响**
- 若平台未按视图尺寸自动降采样，多张 2048px 位图会同时驻留内存；
- 相机回看阶段单张原片的内存更大；
- 低端 Android 设备可能出现 GC 抖动、掉帧，极端情况触发 OOM。

> **不确定性**：两位验证者对"React Native 是否会自动按视图降采样"存在分歧。本条按 minor 记录，结论限定为"缺少显式降采样与挂载上限"，不代表已在真机复现 OOM。

**建议**
- 分页只渲染当前索引前后各一张；
- 使用缩略图或显示尺寸变体；
- 显式指定 `resizeMethod` / 目标尺寸，或改用 `expo-image` 的降采样与缓存；
- 相机回看改用压缩后的临时文件。

---

### 3.4 上传路径对整串 base64 做多次拷贝与全文校验

**位置**：`health-ai-app/src/infrastructure/deepseek/visionRequest.ts:76-101`

**现象**
识别上传前会把同一份 base64 图片复制多次：整串正则校验、拼接 data URI、再 `JSON.stringify` 整个请求体。

**证据链**

1. `infrastructure/photos/imagePrep.ts:45-56`：`prepareImageForUpload` 在 1280 长边、质量 0.7 下重新编码并返回 base64。
2. `visionRequest.ts:77`：`/^[A-Za-z0-9+/]+=*$/` 扫描整个字符串。
3. `visionRequest.ts:90`：模板字符串拼接 `data:image/jpeg;base64,${base64}`，生成第二份。
4. `client.ts:103`：`JSON.stringify(opts.body)` 生成第三份。

**触发条件**
每次提交识别任务（`jobRunner.processJob` 调用 `prepareImage` 并构造请求体）。

**影响**
- JS 线程连续分配数份接近完整图片大小的字符串；
- 与相机保存、页面刷新落在同一时间段，容易叠加成可感知卡顿。

> **不确定性**：验证者认为请求体构造所需的拷贝不可避免，且 1280px / q0.7 的实际体积小于最初估计，因此影响限定在低端设备。

**建议**
- 去掉整串正则，改为长度、字符集抽样或首尾校验；
- 一次性构造 data URI 并直接序列化，避免中间副本；
- 条件允许时改用二进制或多部分上传；
- 请求发出后尽快释放 base64 引用。

---

### 3.5 全历史 DISTINCT 日期查询重复执行

**位置**：`health-ai-app/src/application/homeSnapshot.ts:17-23`

**现象**
每次完整快照刷新都会用 `0001-01-01` 起查全历史有记录日期（`DISTINCT statistics_date`）。

**证据链**

1. `homeSnapshot.ts:17-23`：`loadPickerSources` 在 `includePicker = true` 时调用 `listRecordDates(db, '0001-01-01', today)`。
2. 调用点：`App.tsx:96` 进入首页、`app/useJobQueue.ts:66` 队列收尾、`app/usePhotoCapture.ts:157` 保存之后。
3. `application/recordsData.ts:15-20`：记录页再次使用同一全历史范围。
4. `mealRepository.ts:864-871`：查询依赖 `statistics_date` 索引，但仍需扫描全部历史并去重。

**触发条件**
进入首页、保存照片后、识别队列结束时、切到记录页时。30 秒心跳已用 `includePicker = false` 跳过。

**影响**
- 历史记录越多刷新延迟越高；
- 短时间内多个触发点会重复得到相同结果，属于可避免的重复读取。

**建议**
按会话缓存日期集合，在餐食新增、删除或改日期时增量更新；或只查询当前可见月份，翻页时补齐。

---

### 3.6 长食谱详情一次性挂载整篇教程

**位置**：`health-ai-app/src/features/recipes/RecipeDetailScreen.tsx:163-197`

**现象**
食谱详情在普通 `Animated.ScrollView` 中一次性挂载整篇教程，最长教程约 1.1 万字符，会生成上百个文本节点。

**证据链**

1. `RecipeDetailScreen.tsx:171-196`：简介、用料、步骤、小贴士、附加卡片全部直接 `map`，没有虚拟化。
2. `domain/recipes/tutorial.ts:35-76`：`parseTutorial` 按行生成块；解析已在 `useMemo` 中只做一次。
3. `domain/recipes/recipeData.generated.ts:3423`：单条 `tutorial` 源码行长度 11,275 字符（去除换行转义后约 10,911）。

**触发条件**
打开步骤或小贴士特别长的食谱（例如第 3423 行对应的那条）。

**影响**
- 从列表进入详情时，React 在一次提交中创建大量 `Text`/`View` 节点；
- 转场动画期间可能出现可感知 JS 停顿，低端设备更明显；
- 属于单次导航开销，不影响列表滚动。

**建议**
- 首屏只渲染前若干块，滚动到底再追加；
- 或改用 `FlatList` 按块虚拟化；
- 为 `Block` / `Spans` 增加 `memo`，减少重复 reconcile。

---

### 3.7 每次启动执行两次无条件的墓碑清理写事务

**位置**：`health-ai-app/src/application/keyAndMaintenance.ts:107-121`

**现象**
每次启动都会执行两次墓碑文本清理写事务，即使没有任何已删除记录需要清理。

**证据链**

1. `keyAndMaintenance.ts:113-121`：`deferredStartupMaintenance` 无条件调用 `clearDeletedMealDescriptions` 与 `clearDeletedMealTaskText`。
2. `infrastructure/persistence/retention.ts:28-32`：前者是 `meals` 全表 `UPDATE`。
3. `infrastructure/persistence/mealTaskPrivacy.ts:24-33`：后者对已删除餐食的 `ai_jobs` 执行递归 CTE 与 `json_valid`。
4. 两处都有 `WHERE` 守卫，无匹配行时不会写行，但仍会开启写事务并占用串行连接。

**触发条件**
每次冷启动后的 `deferredStartupMaintenance`。

**影响**
- 与首屏后的第一批数据读取争用同一条串行连接；
- 写事务期间 UI 读取需要排队；
- 实际影响取决于墓碑数量，无残留时只有扫描与加锁开销。

**建议**
先做 `EXISTS` 预检再决定是否开事务，或把这两步并入已有的 7 天节流维护（`purgeDeletedMealRemnants`）。

---

### 3.8 WAL 已开启但未调整 synchronous，短写事务按默认 FULL 提交

**位置**：`health-ai-app/src/infrastructure/persistence/migrations.ts:244-248`

**现象**
数据库只设置了 WAL、外键和 `secure_delete`，没有调整 `synchronous`；写事务按默认 `FULL` 提交。

**证据链**

1. `migrations.ts:244-248`：`applyPragmas` 只执行 `journal_mode = WAL`、`foreign_keys = ON`、`secure_delete = ON`。
2. 仓库中没有 `synchronous`、`cache_size` 或自动 checkpoint 配置。
3. `infrastructure/persistence/sqlDatabase.ts:48-62`：每次 `transaction` 都是 `BEGIN IMMEDIATE` + 少量 SQL + `COMMIT`，识别流程中会反复进入。

**触发条件**
任何写事务，尤其是识别队列高频的状态更新（领取、预留、完成、失败、状态同步）。

**影响**
- 默认同步级别下每次提交都要等待落盘；
- 叠加 `secure_delete` 的写放大，放大本地写入延迟；
- 拉长占用串行连接的时间。

**建议**
在确认可接受的持久性边界后评估 `PRAGMA synchronous = NORMAL`（WAL 下通常安全，但断电可能丢失最后一次提交）。这是**耐久性取舍**，需要产品明确后再改；不建议为了性能直接调整。

---

### 3.9 321 张食谱封面约 24MB 全量打入安装包

**位置**：`health-ai-app/src/features/recipes/recipeCovers.generated.ts:1-6`

**现象**
321 张食谱封面（约 24MB）通过静态 `require` 全量打进安装包。

**证据链**

1. `recipeCovers.generated.ts` 为每道菜生成一条 `require('../../../assets/recipes/<id>.webp')`，Metro 会把全部图片打进包。
2. `assets/recipes` 实测 321 个 webp，合计约 24MB（最大约 106KB）。
3. `RecipesScreen.tsx:200-211`：列表卡片已按列宽固定尺寸，并使用 `resizeMethod="resize"`，因此运行时解码内存已受控。

**触发条件**
构建与安装、更新 APK 时。

**影响**
- 下载、安装与更新成本增加；
- 对存储紧张的设备不友好；
- 对运行时帧率影响有限。

**建议**
- 把封面压到实际展示尺寸与统一质量；
- 或按类别拆分按需资源；
- 在构建脚本中加入包体积预算，防止资源继续膨胀。

---

## 4. 已确认到位的优化

以下机制在审查中确认存在，不应在优化时回退：

| 机制 | 位置 | 作用 |
|------|------|------|
| 覆盖率较高的索引 | `migrations.ts` v7 / v8 | `(meal_id, created_at)`、`(state, locked_at)`、`captured_at`、`ai_jobs(photo_id)` 等，避免详情/首页全表扫描 |
| 只读事务 | `dashboardRepository.ts:83`、`healthRepository.ts:53` | 首页快照用 `BEGIN DEFERRED`，不抢写锁 |
| 单连接串行化 | `sqlDatabase.ts:37-71` | 避免 UI 写入与后台任务写入交错、`database is locked` |
| 心跳分流 | `useAppLifecycle.ts:98-105` | 识别中改查在途任务指纹，避免每 2 秒读整份快照 |
| 快照签名去重 | `useLocalSnapshot.ts:34-45` | 内容不变时不 `setState`，避免整棵子树 reconcile |
| 缩略图落盘 | `photoStore.ts:29-37` | 列表使用 320px 缩略图，主图仅详情使用 |
| 队列唤醒前置检查 | `mealRepository.ts:777-792` | 没有可运行任务时不启动队列，避免空转 |
| 食谱库延迟求值 | `metro.config.js:5-10` | `inlineRequires` 使 584KB 食谱数据推迟到首次进入食谱页 |
| 维护任务后置 | `keyAndMaintenance.ts:107` | 目录遍历、孤儿回收不挡首屏 |
| 保留策略节流 | `retention.ts:18-23` | 软删除子行清理每 7 天一次、单批 50 条 |

---

## 5. 优化路线图

### P1：先做，收益明确、风险低

1. **全表状态回填改为一次性/延后**
   - 用 `app_settings` 记录已修复版本，或移到 `deferredStartupMaintenance`；
   - 预期收益：缩短首屏前的写事务时间，随历史数据量增长而放大。
2. **首页空闲心跳加变更签名**
   - 复用 `inFlightJobSignature` 模式，签名不变直接 return；
   - 预期收益：空闲停留时每 30 秒的数据库与 JSON 解析开销降为一条廉价查询。
3. **多图详情限制挂载与降采样**
   - 只渲染当前 ±1，使用缩略图/显示尺寸变体，显式 `resizeMethod`；
   - 预期收益：降低详情页内存峰值与打开延迟。
4. **记录日期集合缓存**
   - 会话级缓存 + 餐食变更时增量更新；
   - 预期收益：减少每次刷新的一条全历史扫描。

### P2：按需做，属于局部优化

5. **上传路径减少整串拷贝**：去掉整串正则、避免 data URI 中间副本。
6. **长教程渐进渲染**：首屏渲染前 N 块，滚动追加。
7. **启动清理加 `EXISTS` 预检**：无墓碑时不开启写事务。
8. **封面压缩/拆包**：把 24MB 资源降到与展示尺寸匹配。

### P3：需要产品决策

9. **`synchronous = NORMAL`**：属于持久性权衡，必须先确认"断电丢失最后一次提交"是否可接受。

---

## 6. 建议的验证方式

本次为静态审查，未做实测。后续如需量化收益，建议：

1. **启动耗时**：在 `useAppBoot` 的 `recoverOnStartup` 前后打点（`Date.now()` + `logger.info`），对比优化前后的 P50/P90。
2. **首页心跳开销**：在 `loadLocalSnapshot` 外套计时，或在开发构建里用 `scripts/perf/frame-probe.mjs` 采集帧时间。
3. **详情页内存**：Android 上用 `adb shell dumpsys meminfo <pkg>` 对比打开多图详情前后的 PSS；iOS 用 Instruments Allocations。
4. **数据库写入**：用 `EXPLAIN QUERY PLAN` 确认全表 UPDATE 的扫描计划；用 Perfetto 观察 SQLite 线程与 fsync。
5. **包体积**：对比 `eas build` 产物的 APK 大小与 `assets/recipes` 压缩前后的差异。

---

## 7. 局限

- 未运行 App、未执行 `scripts/perf/frame-probe.mjs` 或任何 profiler，没有帧率、内存或耗时实测数据。
- 数据库规模量级引用代码注释中的 400 餐 / 1200 任务；实际耗时随用户历史数据变化。
- 图片解码是否按视图尺寸自动降采样取决于 React Native 与平台实现，验证者存在分歧，相关结论已按条件限定。
- `synchronous` 调整属于耐久性取舍，报告只提出可评估项，不代表已确认应修改。
- 未修改任何代码；所有行号对应审查快照 `95cf99d`。
