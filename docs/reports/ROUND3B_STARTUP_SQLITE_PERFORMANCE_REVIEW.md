# 第 3B 批：冷启动与 SQLite 性能专项验证

## 1. 最终结论

本轮为只读专项，**没有修改生产代码、SQL、Schema、配置或既有修复**。最终判断：

- **冷启动全历史同步：DEFER。** 确认位于 ready 前且随历史增长，但当前宿主机证据不支持 P0 定级；稳态不改行，不等同每次重写全库。
- **首页/详情结果快照子查询：OPTIMIZE（独立后续验证候选）。** 本次发现真实查询计划选择造成的历史规模敏感；仅在临时 SELECT 中使用已有索引提示、结果逐项相同，测得可观绝对差值。尚未修改生产 SQL，也不是 Android 收益验收。
- **墓碑残留清理：DEFER，优先采样。** 单批维护确实可使同连接读取等待，部分成本与照片外键检查扫描有关；每 7 天最多一次、批次 50，不能据此宣布每次启动都会卡顿。
- **两条 SQL 心跳、单连接架构、FULL 与 secure_delete：KEEP。** 当前高频心跳不是值得优先修复的瓶颈，可靠性与隐私保护继续保留。
- **原生冷启动/帧率、Hermes 食谱模块实际求值：UNVERIFIED。** 静态导入不能替代运行时证据。

没有将 macOS 数字乘固定系数当作 Android 实测，没有构建 APK 或调用真实 DeepSeek。第 3A 的 SEC-01 单独保留，不在本轮修复。

## 2. Git、版本与证据范围

- 日期：2026-11-14。
- 仓库 `/Users/initial512/Desktop/AI健康APP`；应用目录 `health-ai-app`。
- 开始与结束 HEAD：`95cf99d7b75d2e77ffa8e83d091681e63d7dba5b`。
- 实际 package.json：version **0.3.27**、androidVersionCode **43**；未更改版本。
- 首先运行 `git status --short`、`git rev-parse HEAD`、`git diff --check`，格式检查退出 0。
- 初始工作区：18 个 tracked 修改、15 个 untracked 文件，包含第 1A/1B/1C/2A/2B 修复、3A 报告和原审计材料。
- 对全部跟踪文件与初始 untracked 文件建立 SHA-256 快照：结束 **853/853 完全相同**。本轮只新增本报告与合成基准 JSON 附件；工具位于独立临时目录。
- 第 1C 原有 PARTIAL 来源核对、第 2B 的 RELEASE_MANIFEST_UNVERIFIED、第 3A 的 DEFER/SEC-01 均不因本轮测试通过而改变状态。

复核五份原始审计：仓库 docs/reports 下的 FULL_CODEBASE_AUDIT_0_3_27.md、PERFORMANCE_AUDIT_2026-11-14.md、PERFORMANCE_REVIEW_0_3_27.md、性能瓶颈实测分析-2026-11-14.md，以及根目录 性能瓶颈分析与优化建议_v1.0.md。实际 SQL、计划及结果以本轮源码和执行为准。

证据标签：**CONFIRMED** 为源码及执行支持，**MEASURED** 为下述特定环境实测，**LIKELY** 为有依据推断，**UNVERIFIED** 为尚无对应测量，**NOT_A_BOTTLENECK** 仅表示当前证据下不值得优先修复，不是所有设备的性能保证。

## 3. 启动链：骨架可见与数据可用不是同一个时间点

```text
Android 进程/Activity/启动主题 → 原生模块初始化 → Hermes/JS 装载
  [上述 Android 时长本轮未测]
index.ts → registerRootComponent(App)
  → MoonlightProvider（字体异步加载，仍立即渲染 children）
  → AppContent / useAppBoot
    createAppDeps → openHealthDatabase → shareInitialization
      → SQLite open → createSerializedDatabase → migrate / applyPragmas
    resumeDataClear（有中断清除时可能恢复文件清理，本轮未触发）
    recoverOnStartup
      无活动队列 → recoverInterruptedJobs(now, olderThan=0, sweepAllMeals=true)
    prepareStartupState
      acceptAllPendingAppends → loadPlanningState / countMeals / keys.status
    决定 welcome / home → setDeps → setReady(true)
      → React 安排渲染，导航/页面骨架可以出现
    不 await：recoverAndroidPhotoTemp、deferredStartupMaintenance
      与首次首页快照可能交错
  → AppContent 的 home effect → refresh → loadLocalSnapshot
    → 档案 / 当日看板 / Key / 失败数 / 日期来源
  → 数据发布，首页卡片从读取中变为可用
```

源码证据（相对应用目录）：`App.tsx:55–122`、`useAppBoot.ts:24–48`、`bootstrap/composition.ts:37`、`expoSqlite.ts:25`、`migrations.ts:244–268`、`startupQueries.ts:24–34`、`homeSnapshot.ts:34–55`。

**CONFIRMED：ready 前必须完成**数据库初始化/迁移、resumeDataClear、启动恢复和启动路由判断。prepareStartupState 中旧待采纳追加结果若存在，还会进入实际写事务；本次 fixture 没有这类待采纳结果，其功能由现有 startup-state 测试覆盖。retryLocal 发生初始化失败时会等待 300/1000ms；这是恢复策略，不是正常启动固定成本。

**CONFIRMED：不挡 ready 的工作**包括首页完整快照、原生照片临时区恢复、retake 恢复、墓碑说明/任务文本清理、7 天节流的残留回收、孤儿文件扫描。**重要边界：setReady(true) 后立刻调用异步维护，不等于屏幕已绘制**；没有 requestAnimationFrame/首帧提交屏障，维护可以先于实际首帧完成或与首屏读取争用连接。不能照注释直接宣称维护已在“首屏绘制之后”。

因此本轮只测仓储阶段，不把它命名为完整 Android TTI。导航骨架能操作、卡片数据填充、首帧绘制和原生 TTID/TTFD 需分别采样。MoonlightProvider 不因字体未加载阻止 children，不能将字体完成时间直接加进首屏必经等待。

## 4. 每次启动是否全历史同步

**CONFIRMED**：`keyAndMaintenance.ts:97–100` 在无活动队列时每次调用 recoverOnStartup 都传 sweepAllMeals=true；不仅限首次安装或某次升级。useAppBoot 重试/重挂也可能调用，活动识别队列时会跳过，不能简化成绝对每次 UI 重建必扫。

`mealRepository.ts:375–408`：

1. 先通过 state/locked 索引找过期 processing。
2. sweepAllMeals=false 且没有 stale 时直接返回，不开写事务。
3. 冷启动 sweepAllMeals=true 即使没有 stale 也开写事务，执行恢复用的条件 UPDATE，然后调用全历史 syncMealStatusFromJobs。
4. `mealStatusSync.ts:18–41` 扫未删除餐食，按 active food / 最新有效 job 计算镜像；`status IS NOT` 和非 NULL 守卫只更新确实变化的行。

扫描成本随 N 增长，但**全历史扫描 ≠ N 行写入**。应保留费用预留的送达不明恢复、租约恢复和镜像正确性；不能为了缩首屏，把完整恢复直接删掉或无条件延后。

## 5. 数据库与计时方法

环境为 darwin / arm64、Apple M6、Node v24.22.1、Node SQLite **3.53.4**。实际安装 Expo 58.0.25、expo-sqlite 58.0.15、React Native 0.88.1（与 package 范围声明分开核对）。Android 的 SQLite 版本/存储/bridge 成本未测，不能拿本机计划当所有设备固定计划。

所有 fixture 运行项目 migrate 到现有 Schema（v11），使用生产 createSerializedDatabase 和仓储函数；没有添加/删除索引，没有执行 ANALYZE，没有调整 synchronous/secure_delete/cache/自动 checkpoint 参数。仅在临时库 seed 完成后 checkpoint(TRUNCATE) 归零 WAL，作为明确的观测起点，不是生产配置优化。

数据分布：每 10 餐跨一天，当前 revision 为 1，完成餐食各 3 个有效食物，20% 餐食另有 2 条历史已完成 job，平均 1.4 job/餐；真实来源外键/触发器约束均满足。含失败、授权 queued、未来 retry_wait、过期 processing（含已预留及 attempts=3）、deleted 墓碑和待清理文本。每 97 条设置一处非删除镜像不一致以触发修复。

稀疏模式在末 12 餐放入 queued/retry_wait/processing 各 4（覆盖末尾原删除分布）；密集模式约 10% 在途。以下计数为修复前；读取基准位于首次恢复后（稀疏在途由 12 变为 10，密集由 800 变为 720）。

| 数据集 | 完成 | 失败 | queued | retry_wait | processing | deleted | jobs | food rows | 日期跨度 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0-sparse | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 天 |
| 400-sparse | 333 | 40 | 4 | 4 | 4 | 15 | 560 | 999 | 40 天 |
| 2000-sparse | 1693 | 200 | 4 | 4 | 4 | 95 | 2800 | 5079 | 200 天 |
| 8000-sparse | 6793 | 800 | 4 | 4 | 4 | 395 | 11200 | 20379 | 800 天 |
| 8000-dense | 6000 | 800 | 400 | 240 | 160 | 400 | 11200 | 18000 | 800 天 |

非空 fixture 没有真实照片文件、健康档案/确认目标或 Key；文件路径和文本为合成值。loadDashboard 的目标查询为空路径，当日稀疏数据为 10 餐、密集为 5 餐（末 5 已删除）。不能从本基准外推图片扫描、SecureStore 或目标历史密集场景。

样本与缓存：

- 常规仓储读取：同连接预热 5 次，再采 30 次；p95 为 nearest-rank。原始 SQL 的准备、绑定及取行时间另行计时，文件系统页缓存未清除。
- 全历史稳态恢复、单独同步：预热 5 次，采 15 次；均验证零改行。
- 初次 dirty 修复/隐私清理/首次 retention：各 1 次，仅报告单次，不把 n=1 作为稳定分位数证据。
- dirty 重置复测：每轮先在临时库重新制造指定 stale job 与每 97 条的镜像错误，复测 5 次，重置耗时不计入，缓存已热；不完全还原首轮所有 meal 镜像，改行数可与首轮不同，不代表物理冷启动。
- 新装：5 个独立空库测迁移及仓储启动部分。重开连接：每组 5 次，SQLite 连接缓存新建、OS cache 不受控，数据库构造本身不计在 migrate 时间内。没有伪称清除系统缓存。
- 现有索引提示实验：5 组预热对，30 对正式样本，原/提示顺序交替；同一份清理后数据，全结果 deepEqual。
- 通过 AsyncLocalStorage 记录调用入队到首条 raw SQL 的等待、事务执行窗口、逐 SQL 时间和 total_changes 差值。计时/查询 total_changes 有开销；E2E 数字包含 instrumentation，尤其微秒级查询不宜过度解读。事务执行窗口含 await/提交，不等同纯 SQL CPU。

## 6. SQLite 仓储基准

下表单位 ms，每格 **p50 / p95**；均为上述宿主机、预热样本，不是 Android。

| 查询/用例 | 空库 | 400 餐 | 2,000 餐 | 8,000 稀疏 | 8,000 密集 |
| --- | ---: | ---: | ---: | ---: | ---: |
| cold_sweep_stable | 0.078 / 0.084 | 0.251 / 0.351 | 1.039 / 1.086 | 4.294 / 4.384 | 5.005 / 5.225 |
| sync_all_stable | 0.042 / 0.064 | 0.214 / 0.254 | 0.998 / 1.083 | 4.225 / 4.318 | 4.983 / 5.207 |
| scoped_recovery_no_stale | 0.007 / 0.013 | 0.006 / 0.007 | 0.006 / 0.012 | 0.006 / 0.006 | 0.006 / 0.008 |
| loadDashboard | 0.075 / 0.091 | 0.304 / 0.386 | 2.746 / 2.996 | 11.094 / 11.443 | 5.351 / 5.649 |
| inFlightJobSignature | 0.008 / 0.009 | 0.008 / 0.009 | 0.008 / 0.009 | 0.008 / 0.010 | 0.052 / 0.055 |
| hasRunnableJobs | 0.021 / 0.024 | 0.021 / 0.022 | 0.022 / 0.024 | 0.021 / 0.023 | 0.021 / 0.023 |
| countFailedRecognition | 0.020 / 0.040 | 0.041 / 0.050 | 0.134 / 0.166 | 0.706 / 0.771 | 0.803 / 0.870 |
| listRecordDates | 0.007 / 0.008 | 0.032 / 0.043 | 0.128 / 0.131 | 0.465 / 0.500 | 0.486 / 0.566 |
| findMealRecord | 0.056 / 0.081 | 0.104 / 0.111 | 0.611 / 0.689 | 2.275 / 2.556 | 2.211 / 2.291 |
| prepareStartupState | 0.041 / 0.079 | 0.054 / 0.066 | 0.301 / 0.341 | 1.161 / 1.226 | 1.111 / 1.217 |
| homeSnapshot_light | 0.121 / 0.170 | 0.369 / 0.410 | 2.919 / 3.055 | 12.008 / 13.090 | 6.365 / 6.881 |
| homeSnapshot_full | 0.138 / 0.206 | 0.423 / 0.506 | 3.078 / 3.453 | 12.500 / 12.766 | 6.848 / 7.069 |

### 新装与连接重开

5 个全新空库：迁移中位数 2.223ms、范围 2.169–3.158ms；迁移后恢复+prepareStartupState 中位数 0.174ms。这不含原生启动、打开连接、React、Hermes 或首帧。

| 重开连接，n=5 | 已有库 migrate 检查中位数 ms | recover + prepare 中位数 ms |
| --- | ---: | ---: |
| 0-sparse | 0.211 | 0.135 |
| 400-sparse | 0.204 | 0.392 |
| 2000-sparse | 0.209 | 1.462 |
| 8000-sparse | 0.298 | 5.765 |
| 8000-dense | 0.264 | 6.345 |

这些仓储“ready 前子集”未包括 resumeDataClear、真实 Key 读取、原生 DB open、旧待采纳追加的写入或照片恢复；不能和另一报告的整机冷启动时间直接相减。

### 实际恢复写入和 WAL

changedRows 为 total_changes 增量，含所有表变更/级联，不仅 meals。下面是首次 dirty 修复单次结果；样本前已将临时 WAL checkpoint 至 0。

| 数据集 | 首次恢复 ms | 恢复 stale jobs | 总改行 | 其中 meals | DB 文件前→后 bytes | WAL 后 bytes |
| --- | ---: | ---: | ---: | ---: | --- | ---: |
| 0-sparse | 0.115 | 0 | 0 | 0 | 208896 → 208896 | 0 |
| 400-sparse | 0.513 | 4 | 20 | 8 | 1138688 → 1138688 | 74192 |
| 2000-sparse | 1.611 | 4 | 36 | 24 | 4857856 → 4857856 | 131872 |
| 8000-sparse | 5.566 | 4 | 94 | 82 | 18804736 → 18804736 | 370832 |
| 8000-dense | 9.428 | 160 | 716 | 236 | 18243584 → 18243584 | 1429672 |

随后稳态全历史恢复与单独 sync 的每次写入均为 0，WAL 文件大小不增长。dirty 重置复测的原始样本/改行数、page_count/freelist/SHM 与每阶段文件大小均保存在附件。WAL 分配长度可能因自动 checkpoint/复用保持不变，**不能用“文件没变长”断言没有写页**；本轮零写结论还由 total_changes 和 SQL 改行数支持。

## 7. SQL 计划与热点定位

附件为每条真实仓储 SQL 保存原文、参数、EXPLAIN QUERY PLAN 全行、执行 p50/p95、执行次数及改行数；此处摘录重要计划。没有用简化 SQL 替代生产查询。

| 路径 | 8,000 餐计划重点 | 判读 |
| --- | --- | --- |
| 过期任务预检 | SEARCH ai_jobs USING idx_ai_jobs_state_locked(state,locked_at)，DISTINCT 临时 B-tree | 有索引；无 stale 的常规恢复直接返回 |
| 全历史镜像 UPDATE | SCAN meals USING idx_meals_captured，相关 food/job 索引查询，最新 job 排序有 TEMP B-tree | 扫描全部未删除历史，按变化写；扫描不是毫无索引，更不是全库重写 |
| loadDashboard 外层 | SEARCH m USING idx_meals_statistics_date(statistics_date=?) | 日期条件正常，稀疏当天一直只有 10 餐 |
| 结果快照子查询 | SEARCH old USING idx_ai_jobs_state_locked(state=?)；相关 revision/food 检查与排序 | 当前计划先找历史 completed 集合，再过滤 meal_id，成本随全部 completed job 增长 |
| 当日 food 查询 | SEARCH m 用日期索引，SEARCH f 用 meal/source_photo 前缀索引 | 未发现全 food 表扫描来取当天食物 |
| findMealRecord | m/p 主键，j 的 meal_created 索引；另含同一个 activeResultJson 子查询 | 主键本身快，但嵌套快照仍可能按全历史 completed 集合筛选 |
| inFlightJobSignature | SEARCH ai_jobs USING idx_ai_jobs_state_locked(state=?) | 本次没有 SCAN ai_jobs；稀疏仅约 10 条、密集约 720 条 |
| hasRunnableJobs | MULTI-INDEX OR；两个分支走 idx_ai_jobs_state_locked，consent/meal 主键查找 | 本次没有从全 meals 表驱动；LIMIT 1 还能早停 |
| countFailedRecognition | failed state 索引 + meal 主键 + 最新 job + active food 索引 | 随失败集合增长，但当前小于 1ms 左右，不能以 COUNT 字样就判慢 |
| listRecordDates | SEARCH meals USING idx_meals_statistics_date 范围 | 跨全日期列表仍读历史索引范围；日历需要，但心跳不读取 |
| retention 候选 | SCAN m，子表索引查询，ORDER BY 临时 B-tree | 每 7 天至多一次，LIMIT 50；需结合频率评价 |
| retention 删照片 | SEARCH meal_photos 按 meal，**SCAN food_items USING COVERING INDEX idx_food_items_source_photo**，jobs 按 photo 索引 | source_photo 外键检查的索引前导列不匹配，逐照片可能扫 food 索引 |

`idx_food_items_source_photo` 的实际定义是 `(meal_id,meal_revision,source_photo_id,status)`，不能仅凭名称认为它能支持按 source_photo_id 单列的外键查找；相对地 source_job_id 有专用索引。这里未新增索引或迁移。

小表的 SCAN（如空 health_profiles）和小规模 TEMP B-tree 本身不构成瓶颈证据。Node SQLite 版本、统计信息、数据分布会影响计划；本轮没有 ANALYZE 不能证明 Android 的计划恒相同。

## 8. 独立只读索引选择实验

仅在临时 SELECT 文本中，将 `FROM ai_jobs old WHERE` 替换为 `FROM ai_jobs old INDEXED BY idx_ai_jobs_meal_created WHERE`。使用**已有索引**，不改 Schema、索引定义、PRAGMA 或生产文件；原 WHERE/JSON/排序/有效来源规则不变。每组原/提示完整结果 deepEqual，通过 8 组结果一致性断言。

此表只测对应 SELECT（loadDashboard 的第一条大 SELECT），不是整个仓储或界面；发生在首次维护后的同一数据，不能与前面的 E2E 表混算。

| 数据集 / 查询 | 原 p50 ms | 提示 p50 ms | 绝对差 ms | 相对比值 |
| --- | ---: | ---: | ---: | ---: |
| 400-sparse / loadDashboard | 0.241 | 0.065 | 0.177 | 3.7× |
| 400-sparse / findMealRecord | 0.101 | 0.067 | 0.035 | 1.5× |
| 2000-sparse / loadDashboard | 2.638 | 0.067 | 2.571 | 39.3× |
| 2000-sparse / findMealRecord | 0.577 | 0.066 | 0.511 | 8.7× |
| 8000-sparse / loadDashboard | 10.984 | 0.072 | 10.912 | 151.9× |
| 8000-sparse / findMealRecord | 2.242 | 0.070 | 2.172 | 32.0× |
| 8000-dense / loadDashboard | 5.247 | 0.060 | 5.188 | 88.0× |
| 8000-dense / findMealRecord | 2.151 | 0.070 | 2.080 | 30.5× |

**MEASURED**：该数据和查询计划下，历史敏感性来自可改变的索引选择；提示后计划是 `SEARCH old USING INDEX idx_ai_jobs_meal_created (meal_id=?)`。**LIKELY**：这是首页卡片填充/详情读取值得优先验证的优化方向。**UNVERIFIED**：Android 上同样计划、同样收益及有复杂纠正/追加历史时的完整行为。

不建议看到倍数就直接把 INDEXED BY 写进生产：它强依赖索引名称和升级完整性，可能在别的分布劣化。下一轮可比较已有索引提示、等价 SQL 组织或统计策略，仍须保留全部快照选择规则及历史兼容；本轮不实施。

## 9. 维护、事务与排队

| 首次维护动作，n=1 / ms | 空库 | 400 | 2,000 | 8,000 稀疏 | 8,000 密集 |
| --- | ---: | ---: | ---: | ---: | ---: |
| privacy_descriptions_first | 0.037 | 0.077 | 0.252 | 2.625 | 0.484 |
| privacy_tasks_first | 0.059 | 0.134 | 0.633 | 2.141 | 6.249 |
| retention_first | 0.238 | 1.433 | 11.780 | 37.067 | 32.549 |
| retention 实际清理餐数 | 0 | 15 | 50 | 50 | 50 |

首次 retention 修改行数（含级联和最后运行标记）依次为 1, 52, 171, 171, 171。非空每餐只有一张照片，清理餐数用 DELETE meal_photos 的实测行数核对。其后节流路径仅一次 app_settings 读取，30 样本基本在微秒级；描述/任务隐私清理不受 7 天节流，稳态仍检查墓碑但零写行。

### 实际维护与读取碰撞

在 8,000 稀疏临时库中，连续 5 次强制“到期”，每次仍使用生产默认 50 餐批次；在维护 BEGIN 后立刻排入真实 loadDashboard，事务回调不 await 该 reader，以避免人为死锁。这是可控最不利排队时序，不表示每天/每次启动都做 5 批。

**MEASURED**：读请求排队 33.824–35.452ms（中位数 34.826ms），其自身 readTransaction 执行 11.316–11.547ms。说明维护写事务可推迟异步读取完成，不需要假设整个网络请求占着 SQLite 锁。
另用 Deferred 人工持有写事务 25ms，实际 timer 回调 25.363ms，读请求排队 25.372ms、执行 12.623ms。该探针证明等待与查询执行可分开；**不属于真实业务事务耗时样本，也不是帧率测试**。

`sqlDatabase.ts:37–75` 的读写 API 共用一个 chain：readTransaction 使用 BEGIN DEFERRED 避免写锁升级，但仍与写事务在同一个串行队列上排队。不能照 dashboardRepository 中“不占用写事务排队位”的注释推断读写已并行。Promise.all 只能并发提交需求，不能令同一队列里的 SQL 并行。

对于真实 Expo，SQL 本身经异步原生接口执行；Node 本轮使用同步 SQLite 执行器。排队导致 Promise 完成晚，不等于 JS UI 线程同步阻塞。没有 Android UI/JS thread、Choreographer/Perfetto 帧数据，**UI 卡顿为 UNVERIFIED**。不据此建议读写分连接；那会增加快照、维护、恢复和事务顺序风险。

## 10. 心跳频率与历史报告冲突 A/B/C

**CONFIRMED（useAppLifecycle.ts:64–109）**：

- due_check 定时器 30 秒：仅前台、已知离线跳过，先 hasRunnableJobs，eligibilityVersion 排除恢复事件期间的旧结果。
- 首页空闲每 30 秒轻量快照，includePicker=false / includeKey=false；不遍历日期列表，不重读 Key。
- 首页识别中每 2 秒查在途 signature；首次/变化时才刷快照，不变时不刷。其他页面不执行这个首页心跳。
- useJobQueue 对无定向 job 的触发传 localOnly=true，只做本地恢复，不自动产生新付费识别。此前第 3A 的门闩结论不能用来推导每个心跳都发请求。

**争议 A：全表同步是否 P0？** 本轮支持“ready 前扫描全历史、成本随 N 增长”，不支持“必然导致严重真机卡顿”的 P0 判断。宿主机 8,000 稀疏稳态恢复约 4.3ms；dirty 单次约 5.6ms，密集约 9.4ms。迁移、原生启动、物理冷页、照片遍历尚未测，不据此反向宣称真机绝无问题。

**争议 B：0.22→0.0028ms 的 78 倍是否值得？** 历史数字的算术为 78.57×，每次绝对减少 **0.2172ms**，不是节省 78ms；2 秒一次、假设连续 30 分钟共 900 次，合计执行时间差约 195.48ms，但不是用户连续等待了 195ms，也不能据此计算 Android 电耗。另一历史比较 0.98→0.22ms 是 4.45×、绝对减少 0.76ms，每 30 秒一次。

本轮未复现其计划前提：稀疏 signature 约 0.008ms、密集约 0.053ms，hasRunnableJobs 约 0.021ms，均命中现有 state 索引/MULTI-INDEX OR。没有添加历史报告建议的部分索引，因此也不声称复现了那项优化。原始 fixture/统计状态与 Android 计划未知，历史数字可能依赖表形状，不能直接照搬。**NOT_A_BOTTLENECK / KEEP（当前证据）**。

**争议 C：单连接是否阻塞 UI？** 确认有队列等待，已分开测得等待和事务执行；没有掉帧证据。应先收敛慢 SQL/偶发维护事务，再考虑是否确需增加连接，而不是凭 Promise.all 或单连接字样重构。

此外，某历史报告认为“loadDashboard 在 8,000 餐始终 <0.4ms、只和当天餐数有关”，本轮真实数据不支持这一普遍结论：日期外层正常使用索引，但嵌套 activeResultJson 有历史敏感计划。当天 10 餐一直固定，未人为构造几百餐热日；对比提示后结果完全一致。不能据此认定旧报告伪造，只能认定其数据/计划不覆盖本次分布。

## 11. FULL、secure_delete、崩溃和费用账本（争议 D）

生产 applyPragmas 明确设置 WAL、foreign_keys=ON、secure_delete=ON；**未设置 synchronous**。本轮所有临时连接实读：

```text
journal_mode=wal
synchronous=2 (FULL)
secure_delete=1
foreign_keys=1
wal_autocheckpoint=1000
cache_size=-2000
page_size=4096
```

Android 实际连接值需在受控设备只读 PRAGMA 确认；不能只以本机默认代替设备配置。本轮完全没有对比切换 NORMAL/OFF/FAST，也没有据此估计可节省多少 ms。

SQLite 官方说明：WAL + NORMAL 仍保持一致性，但已提交事务在断电/系统崩溃时可能回滚；FULL 增加提交时的 WAL 同步来提高耐久性。应用进程崩溃与断电不是同一个故障模型，不能混称“杀进程也会丢已提交事务”。[SQLite synchronous 文档](https://www.sqlite.org/pragma.html#pragma_synchronous)

费用预算/请求预留记录会影响后续是否允许再次发送。降低持久性可能扩大“远端可能已收到、本地记录却丢失”的不确定窗口；仅跑 integrity_check 不能验证费用安全。反过来 FULL 也不能使 HTTP 与 SQLite 成为一个原子事务，既有 delivery_uncertain、人工启动及请求预算保护仍必须保留。

secure_delete 用于擦除普通表中删除内容；FAST/关闭会改变可残留数据范围，且 ON 本身也不是对 WAL、所有介质副本或任意虚拟表的完整擦除承诺。[SQLite secure_delete 文档](https://www.sqlite.org/pragma.html#pragma_secure_delete)

**KEEP**：保留当前设置及单连接/短事务。支付账本、健康/餐食隐私与可恢复性优先。本轮完整性/外键检查只能证明这些测试结果，没有验证断电耐久性；不把极限跑分当产品需求。

## 12. 食谱是否进入冷启动关键路径（争议 E）

**CONFIRMED**：本轮实际调用当前 metro.config.js 的 getTransformOptions，Android production 参数下返回 `experimentalImportSupport=true, inlineRequires=true`。App 静态 import askRecipeAssistant/RecipeStack，不能据此认定目录数组已求值。

- App 中 useMemo 只创建调用 askRecipeAssistant 的闭包；不是主动提问。
- useRecipeSession 的 RecipeCategory/RecipePick/Exchange 为 type import，运行时擦除；根部状态初始化没有遍历 RECIPES。
- AppRouter 的 RecipeStack 位于食谱路由分支；首页不主动渲染它。
- catalog 的 RECIPES/map、byId，以及 recipeRequest 的目录摘要一旦实际加载相关模块会求值；第 1C 的规范化也属于该模块首次执行成本。

**LIKELY**：当前 inlineRequires 与首次使用位置允许食谱模块延迟求值。**UNVERIFIED**：没有 Hermes 启动 trace/模块求值探针，不能保证具体生产 bundle 下 recipeData.generated 在首屏一定不执行，也不能把 Metro 配置当实测求值时刻。未构建或安装 APK，不为验证而更改 bundle 配置；下一阶段使用已有构建与独立测试包采样。

## 13. 候选优化评估与顺序

| 顺序/决策 | 真实触发与证据 | 潜在用户影响、绝对收益 | 复杂度与安全/并发风险 | 独立验证方式 |
| --- | --- | --- | --- | --- |
| 1：OPTIMIZE 候选，结果快照取数 | 大历史且 planner 用 state 而非 meal 过滤，配对 SQL 和计划 MEASURED | 首页数据/详情完成可能更快；8k 稀疏 SELECT 绝对差约 10.9ms，详情约 2.2ms（仅宿主机）；不代表首帧收益 | 中；须保留当前 revision、已采纳追加/纠正、有效快照排序和旧历史；强制索引有计划/版本依赖 | 先在 Android 同分布采计划/时长，再独立 SQL PoC，逐结果等价、历史/并发回归；本轮不落代码 |
| 2：DEFER，维护批次/FK 检查 | 到期且有大量墓碑；50 批次、food 外键索引扫描及实际读等待 MEASURED | 本机一次约 33–37ms，碰撞时读排队约 34–35ms；不会每个启动都发生；减少量未测 | 中；新增索引需未来迁移，分块/调度会改变清理时序；不得关闭外键/隐私擦除或删除正常历史 | 真机定位 FK scan 与 commit/bridge 占比；比较保持语义的查询/索引/调度方案；计写入代价及隐私窗口 |
| 3：DEFER，全历史镜像同步 | ready 前每次无 active queue 都扫描，稳态零改行 | 8k 宿主机可讨论的扫描分量约 4.2ms，不足以独立定 P0；Android 绝对收益未知 | 中高；按版本/仅 stale 缩小范围可能漏旧镜像损坏；费用恢复不能跳过 | 一致性契约与升级/异常状态回放，Android pre-ready trace；证明旧状态修复不回退 |
| KEEP，countFailed/listRecordDates | 失败集合/历史日期增长，均有索引 | 8k 当前约 0.7/0.46ms；日期不在心跳，用户收益有限且未测 | 改最新 job 语义风险高于微小收益 | 只有设备耗时或更大数据证据出现才做等价验证 |
| KEEP / NOT_A_BOTTLENECK，心跳 SQL | 前台 home 2s/30s、已有跳过与索引 | 当前稀疏约 0.008/0.021ms；历史倍数对应每次仅 0.2172/0.76ms | 新增索引会增加写维护与迁移成本；改 eligibility 易触发错误唤醒 | Android 计划/电耗/调用计数；不为倍数先改 Schema |
| KEEP，单连接架构 | 写事务会推迟同连接读，等待已测，帧率未测 | 拆连接不一定消除慢 SELECT，绝对 UI 收益未知 | 高；一致快照、写入顺序、维护关闭准入和费用账本风险 | 先优化事务/SQL；确有设备阻塞再专项验证多连接 |
| KEEP，FULL/secure_delete | 可靠性/隐私策略，未比较替代配置 | 未测收益，不编造省时 | 高；断电耐久性、远端已发送、本地账本丢失及残留数据 | 独立故障注入/断电和隐私取证，不能只测速度/integrity |
| UNVERIFIED，食谱/原生启动/照片扫描 | inlineRequires 已核实，Hermes/系统/文件目录未采样 | 实际启动绝对收益未知 | 不应凭静态 import 重构资源/云端或 lazy 架构 | 已有构建中模块求值、原生 launch、首帧和文件遍历独立标记 |

本表的 OPTIMIZE 是下一轮值得做的独立候选，不是授权自动进入第 3C，也不是本轮已实现的变更。SEC-01 安全事项另行优先评审，不与 SQL 性能修改捆绑。

## 14. Android 后续采样方案

不构建/安装 APK、不读取真实用户数据库的前提下，本轮未做真机测量。后续有独立授权后使用合成测试库及测试构建：

1. 至少低/中档各一台，记录系统/存储/SQLite/Hermes 版本及实际 PRAGMA；分别新进程冷启动、进程内重挂、温启动，区分 OS 缓存，不能只标“冷”。
2. 用 Perfetto/Android Studio 标记进程启动、Activity 展示、JS 首执行、DB open/migrate、recover、prepare、ready commit、首张可用首页卡片；记录 TTID/TTFD 或明确定义的交互时点，采至少 30 次给 p50/p95。
3. SQLite 插桩仅在测试构建，记录 prepare/step/rows、事务 BEGIN/COMMIT、串行队列等待、WAL checkpoint、实际变更数，覆盖 0/400/2k/8k 和任务密集、隐私清理、待采纳追加、中断清除场景。
4. 对真实热点保存 EXPLAIN QUERY PLAN 和统计状态；原/候选数据相同，结果逐行对比。单独采 JS/UI 线程与 missed frame，不能用 Promise 耗时判掉帧。
5. 首屏与维护碰撞、无碰撞分开统计；保持 7 天/24 小时/50 批次策略，观察 UI 等待而不是重复强制维护当日常负载。
6. 在 Hermes 记录 recipeData/catalog/recipeRequest 首次求值点，确认是在 ready/首页之前还是首次进入食谱/提问；Bundle 包含模块不等于模块已执行。
7. 故障测试使用合成数据：进程终止、提交失败、晚到响应；断电耐久性需要独立模型/环境，不能请求真实付费服务作为性能测量。

## 15. 回归、SEC-01 与交付

专项验证：5 组库均通过 integrity_check / foreign_key_check；所有 processing/reserved 恢复为 0，原 processing 对应的 request/consent 保持 delivery_uncertain（稀疏 4、密集 160）；所有稳态同步和读查询零改行；8 组索引提示全结果相同。它们是专项断言组，不伪装成 Node test runner 的额外测试数量。

| 实际执行 | 结果 |
| --- | --- |
| 相关 Node：queue-heartbeat、maintenance-lock、meal-retention、local-recovery、records-data-lifecycle、flows | 76/76 tests，6 suites，0 skip，退出 0 |
| 相关 Jest：startup-state、app-lifecycle-refresh、home-snapshot、ui/startup-screen | 24/24 tests，4/4 suites，退出 0 |
| 全量 `npm test` | 734 total，732 pass，0 fail，2 skip，退出 0 |
| 全量 `npm run test:ui` | 355/355 tests，35/35 suites，退出 0 |
| `git diff --check` | 初始、过程及交付前通过，退出 0 |
| 初始文件 SHA-256 | 853/853 不变 |

两个 Node skip 为既有 P2-1 budget fixture、FIX2 replay fixture；未新增跳过。第 1A/1B/1C/2A/2B 的健康、酒类过滤、食谱数据、图片资源和权限配置回归继续通过；3A 生产实现未动。

本轮未重复运行 TypeScript、ESLint、架构审计、密钥扫描、生产 Bundle 导出，也没有 APK 构建；生产代码未修改，以上均不声称本轮通过。实际 Metro transform options 读取是本地配置核对，不等于 Bundle 构建或 Hermes 验证。

**SEC-01 保留事项**：3A 已确认应用 API 层存在“先验证、再删除、迟到成功仍可重新保存 Key”；同页 busy 保护存在，跨页实际 UI 路径待核。本轮未修改 Key 门闩/保存/删除/队列，不将这个风险当 SQLite 调优收益或在此修复。

数据附件：[ROUND3B_SQLITE_BENCHMARK_RESULTS.json](ROUND3B_SQLITE_BENCHMARK_RESULTS.json)，为合成数据与真实 SQL/计划/分位数/写行/文件大小，无真实用户记录或 API Key。

复现工具仅在临时目录，命令：

```sh
node --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON /tmp/round3b-sqlite/benchmark.mjs
node --disable-warning=ExperimentalWarning /tmp/round3b-sqlite/validate.mjs
```

- benchmark.mjs SHA-256：`cd030d28efb113a653d27762eda6f4351f7690d840662d5eee8d2a6a4e383381`。
- validate.mjs SHA-256：`fde1864a6791c5ab5075fa6a731f666d72332e1950d7e091f6527e3a2f2ecbe6`。
- JSON 附件 SHA-256：`24831ed1a79eac60a3431c8558507bb21390abb766c51e2043d1e388fc527d3a`。
- 会话日志：`/tmp/round3b-sqlite/benchmark.log`、`/tmp/round3b-related-node.log`、`/tmp/round3b-related-ui.log`、`/tmp/round3b-test.log`、`/tmp/round3b-test-ui.log`。临时工具/数据库不保证长期保存，关键可核验结果已归档。

最终：**优先验证快照子查询与维护事务；冷启动同步暂缓定为 P0，心跳与可靠性配置保留。** 全程未请求真实 DeepSeek、使用真实 Key、读取/清除用户数据库或照片，未 reset/clean/stash、构建/安装 APK、升级版本、提交或推送。第 3B 批到此停止，不自动进入第 3C 批。
