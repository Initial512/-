# 第 4B 批：结果快照 SQL 查询优化与等价性验证

日期：2026-11-14。最终状态：**OPTIMIZED**。

已实施一个等价谓词调整及注释，没有新增索引或迁移。收益主要出现在没有统计信息且历史 completed 任务多的数据库；已有 ANALYZE 的数据通常无明显收益。Android 收益未测量，不把宿主机毫秒数当成真机数值。

## 1. Git、版本与基线保护

- 当前 HEAD：`95cf99d7b75d2e77ffa8e83d091681e63d7dba5b`。
- 实际读取 `health-ai-app/package.json`：version `0.3.27`、androidVersionCode `43`，均未修改。
- 开始执行 `git status --short`、`git rev-parse HEAD`、`git diff --check`，差异检查退出码 0。开始时已有 22 个已跟踪修改、22 个未跟踪文件，本轮保留。
- 开始对 860 个已有已跟踪/未忽略文件建立 SHA-256 快照 `/tmp/round4b-baseline.json`。最终 859 个原样保留；唯一变化的已有文件为本轮允许修改的 `sqlFragments.ts`。
- 特别核对 `keySetupValidity.ts`、`keySetup.ts`、`keyAndMaintenance.ts`、Key 结果提示、并发/UI 测试及 4A 报告，均与本轮开始时 hash 一致。
- 未 reset、clean、stash、提交、推送、构建/安装 APK，未读取真实用户数据库、密钥、照片或档案。

## 2. 原查询与实际生产调用方

原片段开头：

```sql
SELECT old.result_json FROM ai_jobs old
WHERE old.meal_id=m.id
  AND old.state='completed'
  AND old.result_json IS NOT NULL
  -- 原 replace/append accepted 过滤
ORDER BY
  -- 当前 revision 有有效食物时，将不可靠/空/损坏的结果降级
  CASE ... END,
  old.updated_at DESC, old.id DESC
LIMIT 1
```

完整修改前 SQL 独立冻结于 `health-ai-app/__tests__/helpers/resultSnapshotSql.ts:5`，没有从修改后的表达式反推预期结果。基准 JSON 同时记录每个真实仓储查询的全文、参数及 EXPLAIN QUERY PLAN。

`rg activeResultJson` 追踪到 **5 个生产插值位置、7 个直接使用路径**：

| 插值位置 | 调用路径与影响 |
| --- | --- |
| `dashboardRepository.ts:28` | readDashboardMeals → loadDashboard / loadDashboardMeal：首页与单餐详情 |
| `mealRepository.ts:691` | MEAL_LIST_SELECT → listActiveMeals / findMealRecord：记录列表与详情 |
| `mealRepository.ts:834` | canDiscardForRetake：重拍丢弃保护 |
| `appendPhotoRepository.ts:89` | applyAppend：采纳追加前读取旧快照、保留排除证据 |
| `replacePhotoRepository.ts:89` | applyReplacement：采纳纠正前读取旧快照、保留排除证据 |

只修改共享函数，以上路径一起使用最终表达式。`mealStatusSync.ts` 有独立的状态镜像查询，**不复用 activeResultJson**，本轮不修改其 SQL、写入时机或恢复语义。

## 3. 根因与查询计划证据

**CONFIRMED（当前源码 + 本地 SQLite 3.53.4）：**无统计信息的原查询选择：

```text
CORRELATED SCALAR SUBQUERY
SEARCH old USING INDEX idx_ai_jobs_state_locked (state=?)
...
SEARCH f USING COVERING INDEX idx_food_items_meal
  (meal_id=? AND meal_revision=? AND status=?)
SEARCH rm USING INDEX sqlite_autoindex_meals_1 (id=?)
USE TEMP B-TREE FOR ORDER BY
```

这不是“所有列无条件全表扫描”，而是对全库 completed 状态索引范围取候选，再过滤当前 meal_id。关联子查询随外层餐食反复执行；findMealRecord 的外层候选也可能导致多次求值。历史任务多时，候选工作量因此受全库 completed 数量影响。

只有一个字段的状态索引约束，比现有 `(meal_id, created_at)` 索引的单餐约束更宽。源码没有主动执行 ANALYZE/PRAGMA optimize；但本轮未读取用户库，不能推断每个真实用户的 sqlite_stat1 均为空。

**MEASURED：**在临时库执行 ANALYZE 后，原查询通常也选 meal_id 索引，收益消失。说明统计信息条件是重要触发因素，不能写成“每台 Android 必然采用差计划”。

正式计划回归在生产修改前先运行，退出码 1：要求 correlated production snapshot 按 meal_id 搜索，实际为 `SEARCH old ... (state=?)`。最终同一测试通过。该检查匹配搜索列，不绑定索引名称、不设置不稳定的耗时阈值；它是当前测试 SQLite 的计划防回归，不替代真机计划验证。

## 4. 候选方案比较与选择

| 方案 | 做法 | 等价性/查询计划 | 决定 |
| --- | --- | --- | --- |
| A 原查询 | 保持 state='completed' | 业务基线；无统计信息时全库状态范围 | 保留作 oracle |
| B 已有索引提示 | `FROM ai_jobs old INDEXED BY idx_ai_jobs_meal_created` | 按 meal_id 搜索，结果相同；硬编码索引名，重命名/删除会使 SQL 失败 | 不采用 |
| C 单餐派生查询 | `FROM (SELECT id,meal_id,state,result_json,idempotency_key,updated_at FROM ai_jobs WHERE meal_id=m.id LIMIT -1) old`，其余条件不变 | LIMIT -1 不截断数据；避免展开后回到全库状态索引；计划为按 meal_id 的 co-routine，再 SCAN 本餐候选 | 不采用：单餐历史多时额外 co-routine/投影开销明显 |
| D 等价状态谓词 | `AND CASE WHEN old.state='completed' THEN 1 ELSE 0 END` | 状态作为剩余过滤条件；本次计划按 meal_id 搜索；不硬编码索引名、不物化候选 | **采用** |

D 的逻辑依据：原条件为真时 CASE 返回 1；为假或 NULL 时返回 0，WHERE 保留的行完全相同。state 本身仍是现有 NOT NULL/CHECK 约束下的文本；连比较表达式都没有更换。其余筛选、排序、LIMIT、字段和返回类型不变。

这是有意的查询计划控制，代码注释解释原因；不是宣称任意未来 SQLite 都必须保持该计划。后续驱动升级时应复跑计划及基准。ANALYZE 在本轮只是临时实验条件，未作为启动维护优化写入产品。

## 5. 等价性验证与数据分布

全部使用真实迁移至版本 11 的独立临时 SQLite；正常流程使用真实仓储、合成照片和 fakeFetch，没有真实 DeepSeek 请求。既有索引、事务和安全配置没有改动。

### 5.1 正式回归

新增 `result-snapshot-sql.test.ts` 共 **5 项正式测试**：

1. 生产片段按 meal_id 的计划检查，先红后绿。
2. **34 类**边界样本：无任务；queued/processing/retry_wait/failed_final/cancelled；SQL NULL；空字符串；坏 JSON；JSON null/数组/字符串/缺字段；updated_at 与 created_at 不同；相同更新时间的 id 降序；重复 payload；当前/历史 revision 食物；deleted/needs_confirmation 食物；已删照片及餐食；append/replace accepted、pending、discarded、缺标记及大写旧前缀。先人工指定关键预期，再与独立原 SQL 逐行、原始 result_json 字节值比较。
3. v5 历史库真实升级：包含缺少后加来源列的原有食物，逐字段比较详情、首页与食物数据。
4. v9 历史库真实升级：保留来源关联后逐字段比较相同数据。
5. 真实业务顺序：初次识别 → 两次重新识别 → 两次追加（待确认及采纳）→ 多图局部纠正（待确认及采纳）→ 删除餐食。每阶段比较 7 张表的全部字段、记录详情、首页及调用次数。A/B/C/D 以及**不经 SQL 替换的最终生产实现**共五条流程一致；每条 fakeFetch 恰好 6 次。

七张表为 meals、meal_photos、ai_jobs、food_items、job_cost_consents、job_request_attempts、retake_operations。采用固定合成实例使账本可精确比较；没有为测试绕过生产约束。

### 5.2 规模与特殊分布

| 数据集 | 餐食 | 任务 | completed 任务 | 食物行 |
| --- | ---: | ---: | ---: | ---: |
| 空库 | 0 | 0 | 0 | 0 |
| 400 餐 | 400 | 560 | 493 | 999 |
| 2,000 餐 | 2000 | 2800 | 2493 | 5079 |
| 8,000 餐 | 8000 | 11200 | 9993 | 20379 |
| 8,000 餐/任务密集 | 8000 | 11200 | 9200 | 18000 |
| 8,000 餐/仅一项 completed | 8000 | 11200 | 1 | 20379 |
| 400 餐/单餐另有 2,000 历史任务 | 400 | 2560 | 1693 | 999 |
| 400 餐/单餐 2,000 排队压力样本 | 400 | 2560 | 1 | 999 |

正常分布每 10 餐跨一个日期，约 10% 当前任务失败、5% 餐食已删除，20% 餐食带两条历史任务；尾部保留排队、重试、processing 异常状态。任务密集分布额外增加 queued/retry_wait/processing 的占比。正常 completed 餐食有三条有效食物，JSON 同样有三个对应候选；8,000 餐样本的 result_json 平均约 1,430 bytes，最大 1,472 bytes。

hot_history 在一餐增加 2,000 条 completed/failed/cancelled 历史任务，并含已采纳/已放弃的追加、correction-mode 纠正及空/不可靠响应。rare_completed 是全库只剩一个 completed 的压力分布；其中旧 active 食物与新任务失败并存是 SQL 允许的数据形状。

hot_pending_stress 刻意在同一餐放入 2,000 条 queued，**违反正常应用准入限制**，仅作为约束层允许的对抗性压力样本，不冒称常见用户库。该样本的退化全部披露。

每个数据集检查 integrity_check=ok、foreign_key_check 无错误。A/B/C/D 在无统计信息及 ANALYZE 两种条件下，对每餐的 id/revision/status/deleted_at/result_json 排序后直接 deepEqual，含已删餐食、不只比较哈希。共 27,200 餐、2 种统计条件、4 个方案；每个方案/条件的行数与 SHA-256 均记录在基准明细。

随后对最终生产表达式重新逐行比对 27,200 行，并对每个库核对 5 个真实仓储读操作的完整返回值，全部相同；与无统计信息时的原结果哈希也一致。只读采样期间 total_changes 增量为 0。

## 6. 配对测量方法与 p50/p95

**MEASURED，仅限宿主机：**macOS arm64 / Apple M6 / Node v24.22.1 / SQLite 3.53.4。

- 每库同一连接、同一分布，四方案每轮轮换执行顺序；6 轮预热、40 轮正式采样，每方案各 40 样本。没有选取单次最优值。
- 使用真实仓储读取，计时包含测试 SQL 适配器、prepare、SQLite 执行、返回值/业务转换；结果 deepEqual 在计时结束后执行。
- 同连接 SQLite/OS 热缓存，没有驱逐 OS 缓存，也没有 Android 原生桥开销。无统计信息与临时 ANALYZE 是分别明确记录的条件；明细附 sqlite_stat1。
- p50/p95 使用 nearest-rank；绝对节省为两方案 p50 之差，相对值为两者 p50 比值，**不是声称某个单次配对差值的分位数**。
- 共 8 数据集 × 2 统计条件 × 5 仓储操作 × 4 方案 × 40 轮 = **12,800 次正式计时调用**，另有预热与等价性调用。

以下单位均为 **ms，单元格 p50 / p95**。

### 6.1 无 ANALYZE：四方案的首页与单餐营养读取

| 数据集 | 操作 | A 原查询 | B 索引提示 | C 单餐派生 | D 等价谓词（采用） |
| --- | --- | ---: | ---: | ---: | ---: |
| 空库 | 首页 loadDashboard | 0.0708 / 0.1001 | 0.0714 / 0.1043 | 0.0742 / 0.1160 | 0.0710 / 0.1107 |
| 空库 | 详情 loadDashboardMeal | 0.0567 / 0.0850 | 0.0558 / 0.0889 | 0.0590 / 0.0766 | 0.0564 / 0.0909 |
| 400 餐 | 首页 loadDashboard | 0.3467 / 0.7177 | 0.1277 / 0.1672 | 0.1381 / 0.1850 | 0.1271 / 0.1631 |
| 400 餐 | 详情 loadDashboardMeal | 0.1030 / 0.1420 | 0.0795 / 0.1086 | 0.0826 / 0.1139 | 0.0794 / 0.1007 |
| 2,000 餐 | 首页 loadDashboard | 6.2951 / 6.4328 | 0.1559 / 0.2135 | 0.1449 / 0.1947 | 0.1323 / 0.1892 |
| 2,000 餐 | 详情 loadDashboardMeal | 0.7073 / 0.7659 | 0.0814 / 0.1215 | 0.0859 / 0.1330 | 0.0783 / 0.1037 |
| 8,000 餐 | 首页 loadDashboard | 28.3467 / 29.6021 | 0.1838 / 0.2527 | 0.1688 / 0.2527 | 0.1466 / 0.2108 |
| 8,000 餐 | 详情 loadDashboardMeal | 2.9933 / 3.2823 | 0.1000 / 0.1525 | 0.0945 / 0.1570 | 0.0860 / 0.1115 |
| 8,000 餐/任务密集 | 首页 loadDashboard | 14.8987 / 31.1375 | 0.1555 / 0.2847 | 0.1467 / 0.2635 | 0.1217 / 0.2281 |
| 8,000 餐/任务密集 | 详情 loadDashboardMeal | 3.1681 / 3.6859 | 0.1095 / 0.1436 | 0.1096 / 0.1762 | 0.0910 / 0.1254 |
| 8,000 餐/仅一项 completed | 首页 loadDashboard | 0.1004 / 0.1209 | 0.1010 / 0.1466 | 0.1052 / 0.1445 | 0.1010 / 0.1304 |
| 8,000 餐/仅一项 completed | 详情 loadDashboardMeal | 0.0772 / 0.1064 | 0.0766 / 0.1187 | 0.0813 / 0.1116 | 0.0773 / 0.0872 |
| 400 餐/单餐另有 2,000 历史任务 | 首页 loadDashboard | 5.2798 / 5.5098 | 0.1496 / 0.2344 | 0.1467 / 0.2053 | 0.1319 / 0.1703 |
| 400 餐/单餐另有 2,000 历史任务 | 详情 loadDashboardMeal | 2.4670 / 2.5666 | 2.3738 / 2.5136 | 2.8316 / 3.0082 | 2.3821 / 2.4918 |
| 400 餐/单餐 2,000 排队压力样本 | 首页 loadDashboard | 0.0984 / 0.1272 | 0.0980 / 0.1324 | 0.1027 / 0.1450 | 0.0984 / 0.1151 |
| 400 餐/单餐 2,000 排队压力样本 | 详情 loadDashboardMeal | 1.1132 / 1.1977 | 1.5554 / 1.6766 | 1.7902 / 1.9272 | 1.5819 / 1.6883 |

### 6.2 无 ANALYZE：所选方案的其他共享路径

| 数据集 | 操作 | A 原查询 | D 最终方案 | p50 绝对节省 ms | A/D p50 比值 |
| --- | --- | ---: | ---: | ---: | ---: |
| 空库 | 详情 findMealRecord | 0.0543 / 0.0652 | 0.0543 / 0.0628 | -0.0000 | 1.00 |
| 空库 | 列表 listActiveMeals(50) | 0.1059 / 0.1520 | 0.1073 / 0.1464 | -0.0014 | 0.99 |
| 空库 | canDiscardForRetake | 0.0390 / 0.0641 | 0.0387 / 0.0601 | 0.0003 | 1.01 |
| 400 餐 | 详情 findMealRecord | 0.1251 / 0.1687 | 0.0795 / 0.1098 | 0.0456 | 1.57 |
| 400 餐 | 列表 listActiveMeals(50) | 1.5297 / 1.7333 | 0.4260 / 0.5244 | 1.1038 | 3.59 |
| 400 餐 | canDiscardForRetake | 0.0586 / 0.0967 | 0.0383 / 0.0718 | 0.0203 | 1.53 |
| 2,000 餐 | 详情 findMealRecord | 1.2936 / 1.3854 | 0.0783 / 0.1089 | 1.2153 | 16.52 |
| 2,000 餐 | 列表 listActiveMeals(50) | 31.0275 / 31.8293 | 0.4499 / 0.5447 | 30.5776 | 68.97 |
| 2,000 餐 | canDiscardForRetake | 0.6458 / 0.7218 | 0.0408 / 0.0695 | 0.6050 | 15.82 |
| 8,000 餐 | 详情 findMealRecord | 5.7080 / 5.9705 | 0.0845 / 0.1293 | 5.6235 | 67.58 |
| 8,000 餐 | 列表 listActiveMeals(50) | 140.0862 / 143.3240 | 0.4955 / 0.5471 | 139.5907 | 282.69 |
| 8,000 餐 | canDiscardForRetake | 2.8904 / 3.1946 | 0.0438 / 0.0542 | 2.8466 | 66.00 |
| 8,000 餐/任务密集 | 详情 findMealRecord | 5.8850 / 6.3732 | 0.0877 / 0.1248 | 5.7973 | 67.13 |
| 8,000 餐/任务密集 | 列表 listActiveMeals(50) | 134.4958 / 137.8436 | 0.5163 / 0.6239 | 133.9795 | 260.50 |
| 8,000 餐/任务密集 | canDiscardForRetake | 2.7501 / 2.9030 | 0.0437 / 0.0594 | 2.7064 | 62.86 |
| 8,000 餐/仅一项 completed | 详情 findMealRecord | 0.0763 / 0.1036 | 0.0776 / 0.0962 | -0.0013 | 0.98 |
| 8,000 餐/仅一项 completed | 列表 listActiveMeals(50) | 0.3712 / 0.4140 | 0.3714 / 0.4581 | -0.0002 | 1.00 |
| 8,000 餐/仅一项 completed | canDiscardForRetake | 0.0386 / 0.0709 | 0.0390 / 0.0625 | -0.0005 | 0.99 |
| 400 餐/单餐另有 2,000 历史任务 | 详情 findMealRecord | 3.2466 / 3.4196 | 3.1215 / 3.2386 | 0.1251 | 1.04 |
| 400 餐/单餐另有 2,000 历史任务 | 列表 listActiveMeals(50) | 25.9778 / 26.2912 | 0.4681 / 0.5402 | 25.5097 | 55.49 |
| 400 餐/单餐另有 2,000 历史任务 | canDiscardForRetake | 1.8638 / 2.0427 | 1.8077 / 1.9647 | 0.0561 | 1.03 |
| 400 餐/单餐 2,000 排队压力样本 | 详情 findMealRecord | 0.5897 / 0.6959 | 1.5073 / 1.5673 | -0.9176 | 0.39 |
| 400 餐/单餐 2,000 排队压力样本 | 列表 listActiveMeals(50) | 0.3657 / 0.4249 | 0.3639 / 0.4302 | 0.0018 | 1.01 |
| 400 餐/单餐 2,000 排队压力样本 | canDiscardForRetake | 0.5510 / 0.6099 | 1.0125 / 1.1199 | -0.4615 | 0.54 |

8,000 餐首页 p50 节省 **28.2001ms**（28.3467→0.1466，约 193.38 倍）；单餐营养查询节省 **2.9073ms**；详情记录节省 **5.6235ms**；列表 50 餐节省 **139.5907ms**。这些绝对差值支持最小修改，但不能换算成 Android 帧率或冷启动改善百分比。

### 6.3 有 ANALYZE：原查询已经快时

| 数据集 | 操作 | A 原查询 | D 最终方案 |
| --- | --- | ---: | ---: |
| 空库 | 首页 loadDashboard | 0.0662 / 0.0767 | 0.0672 / 0.1100 |
| 空库 | 详情 findMealRecord | 0.0553 / 0.0629 | 0.0547 / 0.0631 |
| 400 餐 | 首页 loadDashboard | 0.1200 / 0.1787 | 0.1208 / 0.1519 |
| 400 餐 | 详情 findMealRecord | 0.0779 / 0.1014 | 0.0781 / 0.1067 |
| 2,000 餐 | 首页 loadDashboard | 0.1162 / 0.1611 | 0.1165 / 0.1685 |
| 2,000 餐 | 详情 findMealRecord | 0.0794 / 0.1116 | 0.0783 / 0.1169 |
| 8,000 餐 | 首页 loadDashboard | 0.1245 / 0.1645 | 0.1254 / 0.1607 |
| 8,000 餐 | 详情 findMealRecord | 0.0782 / 0.1068 | 0.0784 / 0.0970 |
| 8,000 餐/任务密集 | 首页 loadDashboard | 0.0985 / 0.1382 | 0.0985 / 0.1352 |
| 8,000 餐/任务密集 | 详情 findMealRecord | 0.0777 / 0.1120 | 0.0781 / 0.1050 |
| 8,000 餐/仅一项 completed | 首页 loadDashboard | 0.1009 / 0.1334 | 0.1007 / 0.1222 |
| 8,000 餐/仅一项 completed | 详情 findMealRecord | 0.0750 / 0.1029 | 0.0753 / 0.1016 |
| 400 餐/单餐另有 2,000 历史任务 | 首页 loadDashboard | 0.1188 / 0.1421 | 0.1215 / 0.1607 |
| 400 餐/单餐另有 2,000 历史任务 | 详情 findMealRecord | 3.0513 / 3.1534 | 3.0660 / 3.1699 |
| 400 餐/单餐 2,000 排队压力样本 | 首页 loadDashboard | 0.0991 / 0.1303 | 0.0984 / 0.1362 |
| 400 餐/单餐 2,000 排队压力样本 | 详情 findMealRecord | 1.4848 / 1.5716 | 1.5154 / 1.6155 |

已有统计信息的普通分布基本无收益，微秒级涨跌不作为产品性能承诺。C 在 hot_history 详情读取约 2.8316ms，对比 A 2.4670ms、D 2.3821ms；该额外开销是放弃 C 的依据之一。

**退化边界：**无统计信息且全库仅一个 completed、同餐另有 2,000 queued 的对抗样本，D 的 dashboardMeal 1.1133→1.5819ms（慢约 0.4687ms），findMealRecord 0.5898→1.5073ms（慢约 0.9176ms），retakeGuard 慢约 0.4615ms。因为按 meal_id 遍历该餐大量无效候选，而原状态索引只遍历全库一个 completed。不能说优化对所有分布都更快；该异常同餐积压不能由当前正常 API 连续创建，常见规模/稀少 completed/历史密集分布未见同等级退化，因此本轮准入。若真机用户出现此类库，应另行调查，不自动扩大索引或队列改造。

所有 A/B/C/D、5 操作、两种统计条件的完整 p50/p95/min/max、查询计划和相等检查见配套 JSON。

## 7. 最终查询计划与未改变的排序

无统计信息时，最终共享片段：

```text
SEARCH old USING INDEX idx_ai_jobs_meal_created (meal_id=?)
SEARCH f USING COVERING INDEX idx_food_items_meal
  (meal_id=? AND meal_revision=? AND status=?)
SEARCH rm USING INDEX sqlite_autoindex_meals_1 (id=?)
USE TEMP B-TREE FOR ORDER BY
```

B 同样按 meal_id 搜索，但硬编码索引；C 为按 meal_id 的 co-routine 后 SCAN old，这个 SCAN 是本餐候选流，不能误报成全库扫描。D 没有新增物化/排序，保留原有排序临时 B-tree：质量优先级、updated_at DESC、id DESC、LIMIT 1 全部不变。

索引本身来自既有迁移 7：`idx_ai_jobs_meal_created ON ai_jobs(meal_id, created_at)`，本轮没有新增复合索引或把状态配置写进 schema。

## 8. 生产修改准入与独立回滚范围

八项准入条件均满足：根因可复现；正常大历史有稳定绝对收益；所有实测返回值相同；revision/重识别/追加/纠正及历史升级通过；请求/状态/恢复回归通过；无需迁移；测试不依赖单次最优值或硬编码索引名；生产仅一个共享谓词及注释。

最终生产 SQL 为：

```sql
AND CASE WHEN old.state='completed' THEN 1 ELSE 0 END
```

无连接/事务边界、schema、SQLite synchronous、secure_delete、WAL、预算、送达状态或队列并发修改。可独立恢复原谓词回滚性能选择，不需要数据回滚或迁移。没有顺带优化其他 SQL。

## 9. 修改文件与行号

| 文件（相对仓库根） | 位置 | 内容 |
| --- | --- | --- |
| `health-ai-app/src/infrastructure/persistence/sqlFragments.ts` | 5、16–21 | 注释及唯一状态谓词调整 |
| `health-ai-app/__tests__/helpers/resultSnapshotSql.ts` | 1–45 | 独立原 SQL、候选和真实事务中的测试替换适配器 |
| `health-ai-app/__tests__/result-snapshot-sql.test.ts` | 57、67、110、144 | 5 项计划、34 样本、v5/v9、真实流程测试 |
| `docs/reports/ROUND4B_RESULT_SNAPSHOT_SQL_BENCHMARK.json` | 全文 | 基准、计划、逐行相等、最终生产复核及工具源码 |
| `docs/reports/ROUND4B_RESULT_SNAPSHOT_SQL_OPTIMIZATION.md` | 本报告 | 交付说明 |

## 10. 历史数据与业务语义兼容性

- 不给 job 新增 revision 条件；保持旧规则：以当前 meal revision 的 active 食物是否存在决定不可靠快照的排序降级，再按既有任务更新时间和 id 选结果。历史识别结果仍可能合法成为当前快照。
- accepted 的 append/replace 结果保留；pending/discarded/缺标记依旧被过滤。未合并候选不覆盖已经采纳/纠正的食物。
- cancelled/failed/queued 等任务不变；已删餐食由原调用方过滤，已删照片也不被本轮新增规则擅自改变快照选择。
- SQL NULL、坏 JSON、JSON null 等返回值维持原样，不新增清洗、降级、营养推断或 JSON 字段转换。
- 修改不写数据库。真实业务流程的任务账本逐字段相同、请求次数相同；已完成识别、旧授权和历史食物不因优化丢失。

## 11. 自动化检查与真实执行结果

先执行候选语义及相关快照/追加/历史测试：58/58 通过；添加生产计划测试后，其在旧查询上按预期失败。实施后同组 **59/59 通过**，新增专项自身共 5 项。最终生产全库结果复核亦退出码 0。

测试与脚本预先审查为安全本地执行：临时 SQLite、合成照片、内存 SecretStorage、注入 fakeFetch；生产 Bundle 审计离线 export 至临时目录并清理，不构建 APK。所有 AI 调用为 Mock。

| 检查 | 实际命令 | 结果 | 退出码 |
| --- | --- | --- | --- |
| TypeScript | `npm run typecheck` | 通过 | 0 |
| ESLint | `npm run lint` | 通过 | 0 |
| Node 完整测试 | `npm test` | 771 项，769 通过、0 失败、2 既有跳过，16 suites | 0 |
| Jest 完整测试 | `npm run test:ui` | 357/357，35/35 suites | 0 |
| 架构审计 | `npm run audit` | Features/Persistence 及生产替换检查通过 | 0 |
| 密钥扫描 | `npm run scan:secrets` | 427 文件，未发现疑似真实 DeepSeek Key | 0 |
| 生产 Bundle | `npm run audit:bundle` | 2,917,646 bytes，四个生产替换及诊断隔离通过 | 0 |
| 格式 | `git diff --check` | 开始及交付检查通过 | 0 |

既有两个 skip 为 P2-1 budget fixture 与 FIX2 replay fixture，未新增跳过。所有要求的完整检查实际执行，无构建类跳过项；APK/安装按范围未执行。

如实记录测试准备：初次 34 样本的食物插入未带来源字段，被真实迁移触发器以 invalid food source 拒绝；补齐真实来源后通过，没有禁用约束。预备基准沿用了 3B 的简化单候选响应，最终重建为与三条食物来源对应的三候选响应；纠正样本也明确 mode=correction，避免把正式照片误当旧替换候选。本文只采用最终重建基准。原计划回归的预期失败已先记录，未修改预期以掩盖问题。

完整日志位于本机 `/tmp/round4b-checks/`；专项前后日志为 `/tmp/round4b-target-before.log`、`/tmp/round4b-target-after.log`；计划失败记录 `/tmp/round4b-plan-red.log`。临时路径可能后续被清理，持久化明细保留工具源码、校验值和关键结果。

## 12. 第 1A～4A 批回归与历史报告关系

| 批次 | 保留与回归 |
| --- | --- |
| 1A | 健康档案代码/测试/报告 hash 不变；Node/Jest 全量通过 |
| 1B | 酒精规则及测试不变；全量通过 |
| 1C | 数据、override、测试及扫描报告不变；全量通过。原 PARTIAL 的来源缺口仍然保留 |
| 2A | 缩略图/主图优化及测试不变；Jest 全量通过 |
| 2B | 权限配置及测试不变；全量通过。仍是 CONFIG_FIXED / RELEASE_MANIFEST_UNVERIFIED，不冒称 APK 已验 |
| 3A/3C | 原报告/测量数据不变；未改变 Key gate、队列并发、动画/渲染 |
| 3B | 原报告/数据不变；本轮仅落实其结果快照候选，未更改启动、心跳、维护及安全参数 |
| 4A | 有效性代次、删除双边界、并发测试及报告 hash 全部不变；32 项 SEC-01 与其他测试包含在 Node 全量通过中，UI 亦全量通过 |

与 3B 的数值不能逐倍直接比较：本轮使用匹配三条食物的更大 JSON、配对轮换和独立数据重建，且分别验证统计信息条件；它们共同确认按全库 completed 取候选的根因，而不是复用上一轮数字当本轮实测。

## 13. Android 尚未验证与后续采样方案

**UNVERIFIED：**Android 设备上的 SQLite 版本、真实数据统计信息、实际查询计划、原生桥/存储延迟、页面可交互时间及帧率收益。本轮没有把 Node 数值乘固定系数换算，也没有证明 OOM、卡顿或 P0 故障已解决。

下一次统一 Release 验证可使用隔离测试库，在低/中端设备分别准备 0/400/2,000/8,000 餐以及历史任务密集样本：

1. 记录 sqlite_version、已有索引、sqlite_stat1 是否存在及候选查询计划；不导出用户数据库或真实 Key。
2. 同数据、同温度/电量条件、相同查询参数交替采样 A/D，各 6 轮预热、至少 40 轮，分别测 SQLite 执行与原生桥端到端时间，报告 p50/p95/绝对差。
3. 冷开/热开首页、打开最早历史餐及最近餐、进入 50 条列表；用 Trace/Profiler 区分异步读取等待与 JS/UI 帧率，不能只看 SQL 加速比。
4. 验证旧 revision、多图采纳、纠正、删除、delivery_uncertain/恢复状态以及 SEC-01 全部保持；观察极端同餐任务多时的退化边界。
5. 不自动对用户库 ANALYZE、建索引、改 synchronous/secure_delete 或清理任务来制造收益。

本轮不自动构建或安装 APK。

## 14. 最终结论与证据交付

**OPTIMIZED。**在代表性无统计信息的大历史下有稳定绝对收益；所有已执行候选/历史/真实业务流程与最终生产返回结果相同。仅修改共享片段的等价状态谓词，没有调整快照选择、任务状态、请求账本或费用安全。

有统计信息时基本无收益；对抗性同餐排队压力样本存在已披露退化；Android 最终收益仍需独立验证。上述边界不被省略，也不延伸为 SQLite 架构重构。

配套证据：[完整基准明细](ROUND4B_RESULT_SNAPSHOT_SQL_BENCHMARK.json)，SHA-256：`2b625a988d986b658020bb94d1408eae7435f8d21129856494a14c30a50002b0`。其中保存全部候选 SQL/参数/计划、40 样本的统计值、相等断言、最终生产复核，以及 benchmark/productionVerifier 的完整临时工具源码及 SHA-256。工具写入范围为新建临时目录，路径需按执行环境调整。

本轮完成后停止，不自动进入 APK 构建或下一批，不提交或推送 Git。
