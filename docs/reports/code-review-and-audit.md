# 代码审查与审计合并册

> 本文汇总 2026-10-29 至 2026-11-05 的历史报告，当前状态以 `../../项目进度与交接.md` 为准；原报告已归档到 `../../_archive/md-cleanup-2026-11-05/`，保留原始相对路径。原始报告均位于 `health-ai-app/`，本合并册只做主题归并，不改写原始文件。所有数字、文件名、哈希、命令与状态均取自原文；原文未记录的项不补写。

## 一、收录来源

| # | 文件名 | 日期 / 轮次 | 一句话结论 | 验证基线数字 |
|---:|---|---|---|---|
| 1 | `CODE_AUDIT_FIX_ROUND1_REPORT.md` | 2026-11-03 / 审计 Round1 | 统一版本源、修根 `.easignore`、区分 `not_sent`、Key 测试与旧队列分步确认；提交 `45e2d4c`（22 文件） | 303/303 PASS；密钥扫描 536 文件；无真实 Key 请求、改用户数据、APK 构建或设备操作 |
| 2 | `CODE_AUDIT_FIX_ROUND2_REPORT.md` | 2026-11-03 / 审计 Round2 | 删 UI shim/死 helper、117 个 Gradle 生成物移出 Git 索引、抽 `MealThumbnail`；未提交 | 303/303（11 suites，0 fail/skip）；536 文件；EAS 本地归档 230 文件 / 6,506,044 bytes |
| 3 | `CODE_AUDIT_FIX_ROUND3_REPORT.md` | 2026-11-03 / 审计 Round3 | 抽 `recordsDataController`/`useRecordsData`，按事件失效；提交 `48c0e13` | 313/313，0 skipped；新增 10 项；无真实 AI 请求或 Android 真机 Profiler |
| 4 | `FULL_CODE_AUDIT_REPORT.md` | 2026-11-03 / 全面审计整合台账 | 保留 7 项 AUD 静态证据，未发现可证实 P0；当前处置以进度文件为准 | 原审计 SHA `65407bcd`；原 `npm run verify` 唯一失败为 AUD-01 版本断言；原文未给测试总数 |
| 5 | `CODE_REVIEW_PERF_AND_DEADCODE.md` | 2026-11-04 / 性能·Bug·死代码首轮 | 识别 4 高、5 中 Bug、3 冗余、12 低死代码；只识别不改 | `tsc --noEmit` 通过、`eslint` 0；文中验证建议 Node 448 + jest 169 + secrets（未记录实际运行总数） |
| 6 | `CODE_REVIEW_PERF_BUG_DEADCODE_R2.md` | 2026-11-04 21:20 后 / 第二轮 | 复核首轮 4 高危基本修复；新增 P1×3、P2×8；分五批落地 | 基线 `tsc` 通过 / `eslint` 0 error、1 warning；迭代 448→450→454→455，jest 169/169 |
| 7 | `CODE_REVIEW_R4.md` | 2026-11-05 / R4 复查 | 用 `node:sqlite` 实测判定数据库不是瓶颈；剩余 5 项 Bug、死代码基本干净；只读 | 基线 `5ecf1ae`；112 文件 / 8,777 行；461/461 + 169/169 |
| 8 | `CODE_REVIEW_FIX_REPORT.md` | 2026-11-05 / 四报告合并 | 合并 A/B/C/D 为 31 项 + 4 项决策；31 项均给出处置，F18 明确不做 | 462/462 + 173/173；四报告口径 74/8,790、110/8,075、112/8,777、111 |
| 9 | `WAVE1_QUEUE_AUTH_REVIEW.md` | 2026-10-29 / Wave1 队列授权专项审查 | 专项未通过，0.2.1 构建阻塞；授权未知任务仍可能被网络恢复入口扫描 | 190 项，189 PASS / 1 FAIL；`npm run verify` 退出 1；secrets 360 文件 |
| 10 | `WAVE1_QUEUE_AUTH_FIX_REPORT.md` | 2026-10-29（2026-10-30 顶部更新）/ 专项修复 | v4 逐任务授权、预算、Key 实例；字体门禁；仍 BUILD BLOCKED | 206（205 PASS / 1 FAIL）→ 211/211 → 顶部更新 217/217；secrets 365 文件 |
| 11 | `WAVE1_PREBUILD_REVIEW.md` | 2026-10-29 / 0.2.0 构建前复核 | Key 测试与队列授权 P0 修复后，EAS Preview 内测 BUILD READY | 171/171（11 suites，基线 162 + 9）；secrets 294；`expo install --check` 与 doctor FAIL（5 项补丁） |
| 12 | `WAVE1_D01_FIX_REPORT.md` | 2026-10-29 / D-01 修复 | 修本机读取分项、SQLite 共享串行器、未知 Key 状态；真机未验 | 181/181（原 171 + 10）；secrets 358；Android 16 NOT_TESTED |
| 13 | `DEPENDENCY_SECURITY_FIX_023_REPORT.md` | 2026-11-03 / 依赖安全 Round4.1 | 7 项 Expo 兼容对齐；high/critical 为 0；BLOCKED_GIT_COMMIT | 323/323（Node 313 + RN 10）；Doctor 20/20；archive 122 文件 / 4,044,935 bytes；锁文件 1371→1369 |

共 13 份：审计修复 4 份（Round1/2/3 + FULL 台账）、性能与死代码审查 4 份（首轮/R2/R4/FIX）、Wave1 专项 4 份（审查/预构建/D-01/授权修复）、依赖安全 1 份。表内按任务给定清单顺序排列，非严格时间顺序；Round1/2/3 与 FULL 审计同为 2026-11-03，Wave1 四份集中在 2026-10-29 前后。

## 二、问题台账

### 2.1 审计主台账 AUD-01~07

| 编号 | 标题 | 严重级 | 出处 | 最终状态 |
|---|---|---|---|---|
| AUD-01 | 版本源不同步，验证失败且 APK 落后于代码 | P1 | `FULL_CODE_AUDIT_REPORT.md` | 已修：`package.json` 为唯一版本源，0.2.3 / versionCode 8；Expo 配置、展示、测试一致；APK 对应性依哈希/源码快照，不能只看版本名 |
| AUD-02 | EAS 有效忽略规则未排除浅层 `.git` 与已跟踪原生构建缓存 | P2 | `FULL_CODE_AUDIT_REPORT.md` | 已修：根 `.easignore` 排除 Git、私人媒体、docs、缓存；117 项生成物从索引移除，磁盘缓存保留 |
| AUD-03 | 本地 transport 被阻断时误记「可能已送达」并消耗额度 | P2 | `FULL_CODE_AUDIT_REPORT.md` | 已修：明确未 fetch 的 `transportBlocked` 记 `not_sent` 并释放预留；真实未知送达仍 `delivery_uncertain` |
| AUD-04 | 重测 Key 成功后唤醒旧的已授权任务，确认文案未说明 | P2 | `FULL_CODE_AUDIT_REPORT.md` | 已修：Key 测试与恢复旧授权任务分步确认；取消零调用；单次测试不默默恢复队列 |
| AUD-05 | 新 UI 关键交互未被真正渲染或真机驱动 | P2 | `FULL_CODE_AUDIT_REPORT.md` | 部分修：已增加真实 RN 组件事件测试；Android 系统权限、字体、真实相机与所有机型仍未全验 |
| AUD-06 | `App.tsx` 承担过多流程，队列运行时高频重复读取 | P2 | `FULL_CODE_AUDIT_REPORT.md` | 部分修：记录页 controller/Hook、代次取消与针对性失效通知已实现；`App.tsx` 仍有组合职责 |
| AUD-07 | 饮食记录行按当天全量渲染，没有虚拟化 | P2 | `FULL_CODE_AUDIT_REPORT.md` | 未修：日内记录仍全量渲染，虚拟化未实施；不在清理轮重构 |

### 2.2 四报告合并修复清单 F01~F31

| 编号 | 批次 | 标题 | 严重级 | 出处 | 最终状态 |
|---|---|---|---|---|---|
| F01 | 首批 | Key 未验证、暂停或读取失败时复习页只剩「取消」，照片无法存入本机 | 高 | D（分支审查） | 已修：复习页给「只存本机」，存为待识别、不建授权；测试覆盖未验证 Key 下可保存且任务不被领取 |
| F02 | 首批 | 追加照片选「只保存照片」后任务停在 queued 无授权，之后不能追加或补充说明 | 高 | D | 已修：无授权 queued 任务给「确认费用并识别」入口；该状态不阻塞追加与补充说明 |
| F03 | 首批 | 清除数据进度清单损坏，启动永久停在错误页，「重试」无效 | 高 | B | 已修：`JSON.parse` 失败记 `data_clear.manifest_corrupt`，置 `completed`，不挡启动 |
| F04 | 首批 | 批量删除确认框丢失三段计费/不可撤销说明 | 高 | C / R4 B-1 | 已修：仅选中项含识别中记录时加「有记录正在识别，可能已收费。」；其余保持精简 |
| F05 | 首批 | 进相机页就申请相册权限，用户连看两个权限弹窗 | 中 | C / R4 B-2 | 已修：进相机只读权限，点「从相册补记」时才申请一次 |
| F06 | 性能 | 原图不压缩、无缩略图、SHA-256 整文件读入内存 | 高 | A P0-1、A P1-2、D P2 | 已修：主图长边 2048 / q0.85 + 缩略图 320；SHA-256 按原图；原图删除；列表读缩略图，缺失回退主图 |
| F07 | 性能 | 识别前压缩未释放 `ImageManipulator` 上下文和 `ImageRef` | 中 | D | 已修：`renderJpeg` 的 `finally` 释放 `ref` 与 `ctx` |
| F08 | 性能 | 保存照片连做两次全量快照（28 条 SQL + 10 次 Keystore） | 中 | A | 已修：保存路径不再多刷一次快照，统一由 `runQueue` 结束后刷新 |
| F09 | 性能 | 冷启动 ready 前串行 22 条 SQL + 整个 `photos/` 遍历；purge 在孤儿扫描之后 | 高 | A P0-2、C B-5 | 已修：首屏前只做任务恢复；残留回收→孤儿扫描放到首屏后；扫描期间新照片写入排队，不误删 |
| F10 | 性能 | 识别中每 2 秒全量快照，每次 `setDashboard` 新对象 | 中 | A | 已修：识别中心跳先查在途任务指纹，没变不读快照 |
| F11 | 性能 | `permit()` 每轮队列都写库，值不变也写 | 中 | B | 已修：UPSERT 加 `WHERE value IS NOT excluded.value` |
| F12 | 性能 | `NumberText` 每帧 `setState`，600ms 约 180 次 | 中 | A | 已修：计数动画最多 8 次 `setState` |
| F13 | 性能 | `verifiedAt()` 同一次调用读两遍 `API_KEY_VERIFIED_STORAGE_KEY` | 中 | A、C | 已修：复用同一次读取，省一次 SecureStore |
| F14 | 性能 | 「Key 安全自检」对全库每表每列做 `instr` 全表扫描 | 中 | B | 部分修（改法调整）：没有缩小到几个列，改为每表一次扫描，覆盖面不变 |
| F15 | 性能 | `MealResultScreen` 每次渲染解析 `result_json` 与 `snapshot_foods_json` | 中 | A、C | 已修：两处 JSON 解析 `useMemo`；项目已开 React Compiler |
| F16 | 性能 | 记录页 `ScrollView` 渲染整天餐食，无虚拟化 | 中 | B | 部分修：分组与 `mealById` 改为 memo，勾选不再重算；未改 `FlatList`（外层 `ScrollView`、单日条数少） |
| F17 | 性能 | 档案页 30 秒轮询 6 条 SQL，只为「28 天复核」 | 中 | A | 已修：去掉 30 秒轮询，只在回前台读一次 |
| F18 | 性能 | `activeResultJson` 走 `idx_ai_jobs_state_locked` | 中 | A、C | 不做：R4 实测 5,000 餐亚毫秒，v7/v8 索引已覆盖，不新增索引 |
| F19 | 正确性 | `overlayOpen` 漏 `correctionVisible` / `appendSource` / `appendConsentJob`，读屏仍能聚焦底层 | 中 | B | 已修：补三个浮层；Android 使用 `importantForAccessibility` |
| F20 | 正确性 | `bounded()` 超上界静默截断，产出看似合理但错误的热量 | 中 | B | 已修：单项超上界判失败；`response_parse` 不自动重试、不多收费；宏量总和超份量仍按比例缩放 |
| F21 | 正确性 | `localDateKey` 用设备本地时区，与全库 `tzOffsetMin` 不一致 | 中 | B | 已消失：随 F25 生日逻辑删除 |
| F22 | 正确性 | 菜单 240ms、聚焦 120ms 的 `setTimeout` 卸载后仍执行 | 低 | B | 已修：延迟动作随卸载取消 |
| F23 | 正确性 | `loadDateFloorSources` 注释说取「最早计划」，实现是三列各取最小 | 低 | B | 只改注释：调用方只取最早值，列级与逐行结果相同 |
| F24 | 清理 | `reminders` / `dataPrivacy` / `help` 三开关全 false、路由全 null，打开也是「点了没反应」 | 低 | B、C | 已修：删除三个开关、`WAVE1_FEATURES`、对应文案与图标 |
| F25 | 清理 | `birthDate` 整条链路永不成立 | 低 | B | 已修：删除生日字段与推算；旧数据里的 `birthDate` 读取时丢弃 |
| F26 | 清理 | 合成体重数据静态打进 release 包 | 低 | B | 已修：mock 体重数据改为 `__DEV__` 下 `require`，放在 `previewFeatures.ts` |
| F27 | 清理 | 餐食列表约 35 行列清单抄两份 | 低 | C | 已修：抽出 `MEAL_LIST_SELECT` |
| F28 | 清理 | persistence 反向依赖 features | 低 | C | 已修：`periodOf` / `mealPeriod` 移到 `src/domain/meals/period.ts`，`recordsModel` 转出 |
| F29 | 清理 | 别名文件无「勿删」说明；`.dev` 包名放行无说明；`isAllowedDeepSeekApplicationId` 多余 export | 低 | C | 已修：两个别名文件加「由 metro.config.js 别名注入，勿删」；注明放行 `.dev` 原因；该 export 有测试引用，保留 |
| F30 | 清理 | `jsonObject(): Record<string, any>` | 低 | B | 已修：改 `Record<string, unknown>` + `objectField` 收窄 |
| F31 | 清理 | preview APK 打 4 个 ABI；GIF 解码开着 | 低 | A | 已修：新增 `plugins/withAndroidBuildSize.cjs`；GIF 关闭；只有 preview 打 `arm64-v8a`（`android/` 由 prebuild 生成且不进 Git） |

### 2.3 性能 P 系列

| 编号 | 标题 | 严重级 | 出处 | 最终状态 |
|---|---|---|---|---|
| P-1 | 空闲心跳每 30 秒执行一次全表写事务 | 高 | 首轮 | 已修：`recoverInterruptedJobs` 只读预检，无 stale 且非全表 sweep 时返回 0；状态同步传 mealId 列表，空集合直接 return |
| P-2 | 前台轮询按全量快照重算，且不区分当前页面 | 高 | 首轮 | 部分修：心跳按 `route.name === 'home'` 门控；回前台分流由 R2 附录一补；Key 状态仍在每次快照读 5 次 SecureStore |
| P-3 | 全局「版本号」驱动详情页重复查询 | 高 | 首轮 | 已修：`version` 换成 `detailEpoch`，只在任务状态变化/保存/编辑/回前台时自增 |
| P-4 | 同一天的日汇总被算两遍 | 高 | 首轮 | 已修：心跳路径消除；回前台路径由 R2 附录一按路由分流 |
| P-5 | `syncMealStatusFromJobs` 多处不带 `mealId` | 中 | 首轮 | 已修：8 个调用点全部传 id 列表 |
| P-6 | 同一段 25 行取数 SQL 复制 3 份，逐行相关子查询 | 中 | 首轮 | 已修：`sqlFragments.ts` 抽出 `activeResultJson` / `snapshotFoodsJson` |
| P-7 | 索引缺口 | 中 | 首轮 | 已修：迁移 v7 补 `idx_ai_jobs_meal_created`、`idx_ai_jobs_state_locked`、`idx_meals_captured`、`idx_consents_instance`、`idx_photos_meal_status` |
| P-8 | 长列表非虚拟化 + O(n²) 查找 | 中 | 首轮 | 部分修：`RecordsScreen` 一次遍历分组 + `mealById`；仍未改 `FlatList`/`SectionList` |
| P-9 | `BodyRuler` 每帧滚动都提升到父组件状态 | 中 | 首轮 | 未修：后续报告未再处置 |
| P1-1 | 退避期间队列每 30 秒被唤醒，3 次写事务 + 7 次 Keystore 读取 | 高 | 第二轮 | 已修：`hasRunnableJobs` 补 `next_attempt_at`、授权、Key 暂停三个条件，与 `claimNextJob` 对齐 |
| P1-2 | 首页心跳每次都跑「日历专用」全表查询 | 高 | 第二轮 | 已修：`loadLocalSnapshot` 拆 `loadPickerSources`，仅心跳传 `includePicker=false` |
| P1-3 | 写事务里 `await` Keystore 与网络 | 高 | 第二轮 | 部分修：`claimNextJob` 的 `validate` 移到事务前；`reserveRequest` 未动 |
| P2-1 | 回前台无条件刷新首页快照，记录页重复算同一天 | 中 | 第二轮 | 已修：回前台按当前路由分流，`records` 只 `refreshRecordsAll()`，其余 `refresh(deps)` |
| P2-2 | 读路径复用 `BEGIN IMMEDIATE` 写事务 | 中 | 第二轮 | 已修：新增 `readTransaction`（`BEGIN DEFERRED`），`loadDashboard`/`loadPlanningState` 改用 |
| P2-3 | 每行数据都在做 JSON 解析 | 中 | 第二轮 | 未修：`is_retired` / `active_result_json` 物化列需迁移 v8，未做 |
| P2-4 | 一次队列运行里 Key 被反复读取 | 中 | 第二轮 | 部分修：删除 `doRun` 第二次 `verifiedInstance()`；run 级 Key 缓存明确不做 |
| P2-5 | 软删除数据永不清理，`ai_jobs` 无限增长 | 中 | 第二轮 | 已修：`retention.ts` 只清已删除餐食子行，三重闸门；正常餐食审计记录不动 |
| P2-6 | 两处 O(k²)/O(n²) 聚合 | 中 | 第二轮 | 已修：`dashboardRepository` 改原地 `push`；`RecordsScreen` 一次遍历分组 |
| R4-1.1 | 数据库规模退化测试 | — | R4 | 结论：400/2,000/5,000 餐时 `loadDashboard` 0.216/0.085/0.581 ms、`listRecordDates` 0.248/0.159/0.411 ms，执行计划全走索引；不再加索引 |
| R4-1.2 | Keystore 读取次数 | 中 | R4 | 已修（F13）：`verifiedAt()` 去重一次；`claim`/`reserve` 的 validate 明确不动 |
| R4-1.3 | `MealResultScreen` 每次渲染解析 JSON | 中 | R4 | 已修（F15）：两处 `useMemo` |
| R4-1.4 | 单餐查询、再加索引、合并 `onRecordsChanged` | — | R4 | 不做：整日 0.20 ms 对单餐 0.05 ms；两次回调分别对应领取与落库，不是重复刷新 |

### 2.4 潜在 Bug B 系列（三份审查报告的 B 编号互不复用）

| 编号 | 标题 | 严重级 | 出处 | 最终状态 |
|---|---|---|---|---|
| B-1（首轮） | 相册缩略图永远不会申请媒体权限 | 中 | 首轮 | 已修：`requestPermissionsAsync(false, ['photo'])`；后续 R4 B-2 再调申请时机（F05） |
| B-2（首轮） | 设置页有入口但点击无任何反应 | 中 | 首轮 | 已修：随 F24 删除三开关与路由项，`meRows` 按 `ME_ROUTES` 过滤 |
| B-3（首轮） | 5/8 个功能开关是死配置，且与已实现功能矛盾 | 中 | 首轮 | 部分修：F24 删除 `reminders`/`dataPrivacy`/`help`；其余未读字段后续报告未单独处置 |
| B-4（首轮） | `retry_wait` 状态下「重新识别」按钮被禁用，条件疑似写反 | 低-中 | 首轮 | 已修：R4 确认 `presentation.ts` 的 `retryAction` 三重判断已正确 |
| B-5（首轮） | `weightTrend` 路由在预览关闭时渲染 `null` | 低 | 首轮 | 未修：后续报告未再提；导航层已拦截 push，仍无空白页兜底 |
| B-6（首轮） | `runQueue` 的 `abortRef` 是单例，会被并发运行覆盖 | 低 | 首轮 | 未修：后续报告未再提 |
| B-7（首轮） | `DatePickerSheet` 状态只在挂载时初始化，依赖调用方 `key` 兜底 | 低 | 首轮 | 未修：后续报告未再提 |
| B-8（首轮） | 识别无营养结果时运行汇总口径与数据库不一致 | 低 | 首轮 | 未修：原文判定 `completeJob` 该分支为不可达防御代码；后续未处置 |
| B-9（首轮） | 组合层直接写 SQL | 低 | 首轮 | 未修：后续报告未再提 |
| B-1（R2） | `hasRunnableJobs` 与 `claimNextJob` 判定不一致 | 中 | 第二轮 | 已修：P1-1 同源 SQL 条件 + `queue-heartbeat.test.ts` 8 条 |
| B-2（R2） | 批量删除是 N 次独立事务 + N 次串行文件删除 | 中 | 第二轮 | 已修：`Promise.allSettled` + 文件删除 `Promise.all`；明确不合并事务，保留逐条部分成功语义 |
| B-3（R2） | 「数据清除」进度写放大（约 N²/2 条路径） | 中 | 第二轮 | 已修：`FILE_BATCH = 25` 分批写，总写入约 N²/50，无新迁移 |
| B-4（R2） | `recoverInterruptedJobs` 冷启动传 `olderThanMs = 0` | 低-中 | 第二轮 | 已修：提为 `COLD_START_LEASE_MS`，注释固化「无活动队列」前提 |
| B-5（R2） | `AppContent` 重挂载后 `app_start` 触发不会重放 | 低 | 第二轮 | 已修：模块级 `coldStartScheduled` 改为 `useRef`，重挂载视为新启动 |
| B-6（R2） | `aiInsights` 是无生产入口的路由 | 低 | 第二轮 | 已修：删 route + 5 处分支 + 3 处测试断言，加 `assert.doesNotMatch` 防回流 |
| B-7（R2） | `meals.status` 的 `updated_at` 被无意义刷新 | 低 | 第二轮 | 已修：SQL 加 `AND status IS NOT <mirrored>`，状态不变不写库 |
| B-1（R4） | 批量删除确认框丢失计费说明 | 高 | R4 | 已修（F04）：仅含识别中记录时加一句计费提示 |
| B-2（R4） | 相册权限在进入相机页时就申请 | 中 | R4 | 已修（F05）：挪到点「从相册补记」时申请 |
| B-3（R4） | 三个功能开关是永远跑不到的死配置 | 中 | R4 | 已修（F24）：删除三字段、路由项、文案与图标 |
| B-4（R4） | 两套 transport gate 的包名白名单不一致 | 低 | R4 | 已修（F29）：注明生产侧放行 `.dev` 的原因，保留 `isAllowedDeepSeekApplicationId` export |
| B-5（R4） | retention 与孤儿扫描顺序 | 低 | R4 | 已修（F09）：purge 移到孤儿扫描之前，一次启动收干净 |

### 2.5 Wave1 专项 P0 / D-01

| 编号 | 标题 | 严重级 | 出处 | 最终状态 |
|---|---|---|---|---|
| D-01 | 字体比例 1×→1.3× 后首页本机读取失败并误报「AI 未设置」 | 高（阻塞） | `WAVE1_D01_FIX_REPORT.md` | 待真机：代码修复候选 181/181；原 0.2.0 真机 9 PASS / 0 FAIL / 8 NOT_TESTED 且 D-01 实测存在；队列专项明确「不得标为真机已关闭」 |
| P0-授权未知 | 授权未知任务不得因网络恢复被自动识别 | P0 | `WAVE1_QUEUE_AUTH_REVIEW.md` | 已修（Mock/临时 SQLite）：190 项 189 PASS/1 FAIL（Mock 1 次、预期 0）→ v4 授权模型后断言保留并通过；跨崩溃/真机 NOT_TESTED |
| P0-字体恢复 | 系统改字体后的前台恢复不得启动付费队列 | P0 | `WAVE1_QUEUE_AUTH_FIX_REPORT.md`（历史节） | 部分修：206 项 205 PASS/1 FAIL → 211/211 通过（配置证据 + 门禁注入）；生产 `trusted=false` 仍返回 `configuration_unknown`，原生快照模块未实施，BUILD BLOCKED |
| P0-原生快照 | 最小 Android 原生配置快照候选 | P0 | 同上（2026-10-30 顶部更新） | 待真机：217/217 通过；原生编译与真机未验证，仍 BUILD BLOCKED |

### 2.6 主题归并索引

| 主题 | 覆盖编号 | 合并结论 |
|---|---|---|
| 版本与发布 | AUD-01、F31、依赖安全 | `package.json` 唯一版本源 0.2.3 / versionCode 8；preview 只打 `arm64-v8a`；APK 对应性依哈希/源码快照，不只看版本名 |
| 归档与原生配置 | AUD-02、F09、F29、F31、依赖安全 | 根 `.easignore` 排除 `.git`、私人媒体、docs、缓存；117 个生成物移出索引；本地官方 archive 实查通过；原生配置读取 fail-closed |
| 队列与费用 | AUD-03、AUD-04、F01、F02、F08、F10、F11、F13、F14、D-01、Wave1 P0 | 逐任务 `job_cost_consents`、Key 实例、预算、`not_sent`/`delivery_uncertain`；Key 测试与旧队列分步确认；字体配置未知不自动恢复 |
| 图片 / 相机 / 存储 | F05、F06、F07、F09、F31、首轮 B-1、R4 B-2 | 新照片主图 2048/q0.85 + 缩略图 320；释放 `ImageManipulator`；相册权限改到点击时申请；旧照片仍无缩略图 |
| 刷新 / 性能 / 列表 | AUD-06、AUD-07、P-1~P-9、P1-1~P2-6、F08~F18、R4-1.1~1.4 | 心跳/回前台路由门控、`detailEpoch`、只读事务、索引 v7、SQL 片段收敛；物化列 v8 与列表虚拟化未做；R4 判定数据库不是瓶颈 |
| 正确性与无障碍 | F19~F23、首轮 B-4/B-8、R4 B-1 | 浮层遮罩补三项、`bounded()` 超界判失败、延迟动作卸载取消；批量删除补一句计费提示 |
| 死代码与结构 | F24~F30、首轮 B-2/B-3/B-5/B-6/B-7、R2 B-2~B-6 | 删三开关、`aiInsights` 路由、`bmi.ts` 转发壳；`periodOf` 下沉；别名文件加「勿删」说明；`weightTrend` 空白页与 `abortRef` 未修 |
| 安全与门禁 | §4 全部规则、Wave1 专项、依赖安全 | 逐任务授权、Key 不落库、预算、fail-closed、归档排除、SQLite v1–v5 连续迁移 |

## 三、各轮结论与验证

### 3.1 Round1（2026-11-03）

- 做了什么：AUD-01 以 `package.json` 为唯一版本源（当时 0.2.2 / 7，后续集成更新到 0.2.3 / 8）；AUD-02 修根 `.easignore`，排除 Git、NativeConfig build 缓存、私人媒体/数据，保留 Kotlin/Gradle/module config；AUD-03 明确未发 fetch 的本地阻断记 `not_sent` 并释放授权预留；AUD-04 Key 重测只发已同意的一次测试，展示旧任务数量/额度/费用，恢复队列需另一独立确认。
- 提交：`45e2d4c7faca53d8c094c3d4add8e60450e50476`，包含 AUD-01 至 AUD-04 的 22 个代码/配置/测试文件。
- 测试：临时 SQLite、合成任务与 Mock 验证 fetch 次数、授权余额、attempt 状态、恢复与并发；历史基线 303/303 PASS；密钥扫描 536 文件。
- 未做：没有真实 Key 请求、修改用户数据、APK 构建或设备操作。
- APK 基线（只读检查；元数据由 Android `apkanalyzer` 读取，哈希由 SHA-256 计算，未改写任何 APK）：

| 文件 | 包名 | version / versionCode | 修改时间（+08:00） | 大小 | SHA-256 |
|---|---|---|---|---|---|
| `/Users/initial512/Desktop/AI健康管理-0.2.2-v14-release-07773b1.apk` | `com.aihealth.mvp` | `0.2.2 / 7` | 2026-11-03 12:39:52 | 107,313,224 bytes | `16031221d9f8fe3b54f327a9f1083173a3990d37f0c803a4250c7b8a4f7ae55d` |
| `AI健康管理-0.2.1-preview-2660ebd0.apk` | `com.aihealth.mvp` | `0.2.1 / 6` | 2026-10-31 15:15:27 | 84,904,098 bytes | `125fc60fe5768c1985d7701a62dac94c718e7f856301dd4e6ea77c08e900833c` |
| `AI健康管理-0.2.0-preview-c532f41c.apk` | `com.aihealth.mvp` | `0.2.0 / 5` | 2026-10-29 20:11:34 | 84,106,906 bytes | `e87eeb225174ba4f663ae97bd8d0f077088214f36ce43b87f8e54102dc967d27` |
| `AI健康管理-native-test-256fb26b.apk` | `com.aihealth.mvp.nativeconfigtest` | `0.2.0 / 5` | 2026-10-30 13:23:11 | 84,156,170 bytes | `7b60b17c00229f7bafc63c4821053074543b13023d9a1d2f649b3c21d00a680d` |
| `android/app/build/outputs/apk/debug/app-debug.apk` | `com.aihealth.mvp.dev` | `0.2.1 / 6` | 2026-11-02 19:12:05 | 212,525,860 bytes | `6b597f1cb3ed4edac8827036aaf99e4144937dfab50ff79579890024aad4c714` |

- APK 结论：APK 内 `META-INF/version-control-info.textproto` 为 `generate_error_reason: NO_SUPPORTED_VCS_FOUND`，未找到 EAS Build ID；文件名 `07773b1` 与提交 `07773b1e9ac07cd8747144524bf25880bc41739f` 前缀相同，但不是 APK 内构建证明，不能据文件名/时间推断含本轮修复。

### 3.2 Round2（2026-11-03）

- 做了什么：删除 `localReadInProgress`/`localReadTicket`、`AiInsightsScreen` 12 行 shim、`featureFlags` 三项旧 helper、`ui/oura` 的 `spacing`/`typography` exports；`modules/native-config/android/build/` 的 117 个已跟踪生成物用 `git rm --cached -r` 移出索引，磁盘保留；新增 `MealThumbnail`，首页 60dp、记录页 56dp 样式与无障碍标签不变。

| 删除项 | 处理与依据 |
|---|---|
| `App.tsx` 的 `localReadInProgress` / `localReadTicket` | 全仓只有声明、写入与自清理 ticket，无读取者；`createLocalReader` 已有串行、合并与 latest-wins 保护 |
| `src/features/ai/AiInsightsScreen.tsx` | 删除 12 行兼容 shim；无静态/动态 import、测试调用、Expo/Metro 入口或包导出；旧 `aiInsights` route 保留映射到 `RecordsScreen` |
| `src/app/featureFlags.ts` 的 `homeDockSlots` / `mealMenuItems` / `homeConditionRows` | 删除仅被旧测试直接调用的三项 helper；底部导航由 `OreaTabs` 接管，Me 入口用 `meRows` |
| `src/ui/oura/index.tsx` 的 `spacing` / `typography` exports | 全仓、动态引用、测试、配置与 Git 历史均无消费者；保留其他在用的 Orea exports |
| `modules/native-config/android/build/` | 117 个已跟踪文件全是 intermediates/Kotlin 缓存/.class/.jar/.aar/合并清单/Gradle 元数据；`git rm --cached -r` 移出索引，磁盘保留 |
| 图片 / 字体 / npm 依赖 | 未找到可安全删除项；`assets/brand/` 5 项由 `app.json` 使用；`assets/moonlight-background.png` 仍被预览导出脚本 allowlist 与旧审计引用 |

- 保留：`FeatureAvailability` 规划字段、`aiInsights` 旧 route、`assets/moonlight-background.png`、`src/ui/moonlight/` 基础组件、Kotlin/Gradle/module config。
- 规模：项目路径 1,001→884；源码/测试文件 131→131；源码/测试行数 11,148→11,106；NativeConfig `android/build` 索引文件 117→0。
- 测试：303/303（11 suites，0 fail/cancelled/skipped/todo）；密钥扫描 536 文件；Expo autolinking PASS；EAS 本地浅归档 230 文件 / 6,506,044 bytes。
- 未做：未提交、未推送；未改数据库迁移、费用授权状态机、DeepSeek transport、原生配置门禁；未构建 APK、安装设备、发送网络请求或操作用户数据。

### 3.3 Round3（2026-11-03）

- 做了什么：提取 `recordsDataController` 与 `useRecordsData`，集中管理日期数据、日期标记、loading/error/重试与取消发布；首次/重进/前台/04:00 统计日变化读取当前 dashboard 与日期标记；切日期代次保护；新增/删除餐食按事件刷新；队列仅在任务状态实际变化时刷新 dashboard；读失败保留明确错误与手动重试；离开/卸载废弃结果。

| 事件 | 新的读取 / 失效规则 |
|---|---|
| 首次进入、重新进入、前台恢复、04:00 统计日变化 | 读取当前所需 dashboard 和日期标记 |
| 切换日期 | 读新日 dashboard；代次保护防旧请求覆盖 |
| 新增餐食 | 刷新餐食数据及日期标记 |
| 删除餐食 | 详情关闭后重进读取最新数据 |
| 队列领取/完成/失败实际改变任务状态 | 只刷新 dashboard；空闲无变更不刷新 |
| 读取失败 | 保留明确错误与手动重试 |
| 离开/卸载 | 废弃结果，不在已失效页面发布；不声称物理取消 SQLite 查询 |

- 提交：Round2 基线 `5e4298177de9d6cdbb20d62837e1567b0f8be05d`；Round3 独立提交 `48c0e1394a89e2bed40d3f5b930ce894dfbb0ec7`。
- 测试：新增 10 项真实控制器/临时 SQLite 行为测试；313/313 PASS、0 skipped；25 次同上下文 render 不增加查询，空队列不增加读取，快速切日旧结果不覆盖。
- 未做：未拆分整个 `App.tsx`；首页/详情读取频率、Android 生命周期顺序与 SQLite 竞争仍需后续证据；无真实 AI 请求或 Android 真机 Profiler 数据。

### 3.4 R4 前序：两轮性能 / Bug / 死代码审查（2026-11-04）

- 首轮 `CODE_REVIEW_PERF_AND_DEADCODE.md`：范围 `src/**` 94 个 `.ts/.tsx` + `App.tsx` + `modules/native-config`，约 7,860 行生产代码；识别 P-1~P-9（4 高）、B-1~B-9（5 中 Bug/行为）、A-1~A-5、5 个完全无人使用的死代码、7 个仅测试使用的生产导出；`tsc` 与 `eslint` 通过；只识别与建议，未改业务代码。
- 第二轮 `CODE_REVIEW_PERF_BUG_DEADCODE_R2.md`：范围 111 个 `.ts/.tsx` 7,864 行 + `App.tsx` 665 行 + native-config + 配置；基线 `tsc` 通过、`eslint` 0 error / 1 warning；新增 P1×3、P2×5、P2×3 Bug/风险、低 1+28。

| 轮次 | 级别 | 数量 | 类别 | 代表问题 |
|---|---|---|---|---|
| 首轮 | 高 | 4 | 性能 | 空闲每 30 秒全表写事务；前台全量快照；详情被版本号反复重查；同日汇总算两遍 |
| 首轮 | 中 | 5 | Bug / 行为 | 相册缩略图不申请权限；`openMe` 静默无响应；5/8 开关死配置；`retry_wait` 按钮条件疑似反了 |
| 首轮 | 中 | 3 | 冗余 | 25 行 SQL 复制 3 份；餐食状态 CASE 复制 2 份；两套 transport gate 并存 |
| 首轮 | 低 | 12 | 死代码 | 5 个导出完全无人使用；7 个导出只有测试在用 |
| 第二轮 | P1 | 3 | 性能 | 退避期每 30 秒唤醒整条队列；首页心跳跑日历全表查询；写事务内 await Keystore/网络 |
| 第二轮 | P2 | 5 | 性能 | 回前台双份 dashboard；读路径复用 `BEGIN IMMEDIATE`；每行 JSON 解析；软删除无清理；O(k²) 分组 |
| 第二轮 | P2 | 3 | Bug / 风险 | `hasRunnableJobs` 判定不一致；批量删除逐条事务；调试/历史路由与开关残留 |
| 第二轮 | 低 | 1+28 | 冗余 / 死代码 | 3 处已无用的间接层；28 个只在本文件使用的 `export`；1 个未使用的原生依赖 |

- 复核首轮：P-1/P-3/P-5/P-6/P-7 已修，P-2/P-4 部分修，相册权限已修，5/8 死开关保留现状（与 `ME_ROUTES` 的 `null` 护栏配合）。
- 落地：第一批 448/448（+8）、第二批 450/450（+2）、第三批 454/454（+4）、清理类 454/454、§2 收尾 455/455；jest 均 169/169；`scan:secrets` 通过。
- 未做：物化列迁移 v8、移除 `@react-native-community/datetimepicker`（需 prebuild 回归）、28 个文件内 `export` 清理、`App.tsx` 拆 `useMealCapture`；P2-3 与 P2-4 的 run 级 Key 缓存明确不做。

### 3.5 R4 / 四报告合并（2026-11-05）

- R4 复查：基线 `5ecf1ae`（工作区干净），`src/**` + `App.tsx` 共 112 文件 / 8,777 行；`npm run verify` 461/461 + 169/169。用真实仓储代码 + `node:sqlite` 造数 400 / 2,000 / 5,000 餐并跑 `EXPLAIN QUERY PLAN` 与 20 次均值：`loadDashboard` 0.216 / 0.085 / 0.581 ms，`listRecordDates` 0.248 / 0.159 / 0.411 ms；执行计划全部走 `idx_meals_statistics_date`、`idx_photos_meal_status`、`idx_ai_jobs_photo`、`idx_ai_jobs_meal_created` 等索引；结论「数据库不是瓶颈，不必再加索引」。

| 数据量 | `loadDashboard`（当天 5 餐） | `listRecordDates`（全历史） |
|---|---:|---:|
| 400 餐 / 400 任务（约 80 天） | 0.216 ms | 0.248 ms |
| 2,000 餐 / 2,000 任务（约 400 天） | 0.085 ms | 0.159 ms |
| 5,000 餐 / 5,000 任务（约 1,000 天） | 0.581 ms | 0.411 ms |

```
SEARCH m USING INDEX idx_meals_statistics_date (statistics_date=?)
SEARCH p USING INDEX idx_photos_meal_status (meal_id=? AND status=?)
SEARCH replacement USING INDEX idx_ai_jobs_photo (photo_id=?)
SEARCH rm USING INDEX sqlite_autoindex_meals_1 (id=?)
SEARCH j USING INDEX idx_ai_jobs_meal_created (meal_id=?)
```

- R4 未做：没有修改任何业务代码；未跑真机；性能数据来自 `node:sqlite`，与 `expo-sqlite` 绝对数值不同，相对结论成立；探针脚本已全部删除。
- 四报告合并：A 性能全量审查（SQL 基准 + P0/P1/P2）、B 全量审查 P1–P3（13 项）、C `CODE_REVIEW_R4.md`、D 分支审查（`master...ui/orea-redesign`，用户流程/内存）；合并后 31 项待处理 + 4 项待决定（F04/F18/F25/F06）。
- 关键抽查（`5ecf1ae` 属实）：`clearData.ts:16` 无保护 `JSON.parse`；`recoveryCoordinator.ts:32` 无条件 `ON CONFLICT DO UPDATE`；`apiKeyStore.ts` 的 `verifiedAt()` 重复读同一个 key；`HealthProfileScreen.tsx:54,105` 强制 `birthDate:null`；`RecordsScreen.tsx:134` 的 `paragraphs={[]}`；拍照与相册均为 `quality: 1`；`imagePrep.ts` 未释放 `ctx`/`ref`。
- 执行结果：F01~F31 见 §2.2；决定 F04 只在含识别中记录时加一句、F18 不加索引、F25 删除生日逻辑、F06 原图压缩后删除。`npm run verify` 462/462 + 173/173；未构建、未装机、未提交。
- 遗留：旧照片没有缩略图、也没有被压缩，列表回退读主图；原图 SHA-256 仍整文件读入内存一次（≤40MB，只在保存时）；「查看原图」改为「查看大图」；压缩画质、缩略图清晰度、相册权限时机、冷启动骨架需真机验证。

### 3.6 依赖安全（2026-11-03）

- 做了什么：修复 7 项 Expo 兼容偏差：expo 58.0.19→58.0.22、expo-dev-client 58.0.15→58.0.18、expo-file-system 58.0.11→58.0.13、expo-image-manipulator 58.0.15→58.0.16、expo-sqlite 58.0.14→58.0.15、react-native 0.88.0→0.88.1（固定版本）、jest-expo 58.0.12→58.0.13。

| 依赖 | 修复前安装版本 | 修复后安装版本 |
|---|---|---|
| `expo` | 58.0.19 | 58.0.22 |
| `expo-dev-client` | 58.0.15 | 58.0.18 |
| `expo-file-system` | 58.0.11 | 58.0.13 |
| `expo-image-manipulator` | 58.0.15 | 58.0.16 |
| `expo-sqlite` | 58.0.14 | 58.0.15 |
| `react-native` | 0.88.0 | 0.88.1 |
| `jest-expo` | 58.0.12 | 58.0.13 |

- 审计结果（`npm audit`，修复前后同口径）：

| 口径 | 修复前 | 修复后 |
|---|---|---|
| 完整安装 | 48 项：1 low / 44 moderate / 3 high / 0 critical | 46 项：1 low / 45 moderate / 0 high / 0 critical |
| `--omit=dev` | 16 项：1 low / 12 moderate / 3 high / 0 critical | 13 项：0 low / 13 moderate / 0 high / 0 critical |

- high 项来源：node-forge 1.4.0→1.4.2 覆盖 GHSA-86w9-cpqp-85rv、GHSA-7wch-p9px-956x、GHSA-jc66-7q78-782g、GHSA-8hrf-8g6f-7xwp、GHSA-hqq3-7jhf-c5jx、GHSA-5x38-2vff-x55p（同一节点 6 条 advisory）；Zod 3.25.76 从 CLI 链移除（GHSA-mrhx-c7xc-m3w5）；`@expo/cli` 58.1.15→58.1.18 移除聚合 high（via 为 config/config-plugins/inline-modules/metro-config/prebuild-config/glob/zod）。3 个 high 是受影响包节点计数，不是 3 个独立 CVE；锁文件同时把 send/serve-static 的 encodeurl 2.0.0→2.0.1（moderate）。
- 验证：323/323（Node 313 + RN 组件 10，0 skipped）；Expo Doctor 20/20；`expo install --check` 在线 PASS；`npm ls --all` 无 problems；Android autolinking resolve/verify PASS；官方 `eas-cli@27.3.0 build:inspect`（preview/archive）退出 0，归档 122 文件 / 4,044,935 bytes，112 项输入逐字节一致；锁文件 1371→1369（新增 0、移除 2、版本改变 66）；`package-lock.json` SHA-256 `dea6a49cf894897a26b0983587a442c3d5b8e80724201ae5e8d3bcf5386e280b`。
- 未做：未构建 APK、未上传 EAS Build、无 Build ID、无 APK SHA-256、无签名证书指纹；`.git` 只读导致 Round4 与本轮修改未形成独立提交，构建门禁为 `BLOCKED_GIT_COMMIT`；低/中告警仍存在，本报告不代表接受其全部风险。

### 3.7 Wave1 队列授权专项（2026-10-29 ~ 2026-10-30）

- 专项审查：基线 `round4/wave1` / `2a44a965122eb901110f7c6fed04586f10a93c6f` + 未提交 D-01 修复；结论未通过，0.2.1 构建准备阻塞。`ai_jobs` 原表无逐任务费用授权；`claimNextJob` 查询所有到期 `queued`/`retry_wait`，不检查费用同意；旧任务一律授权未知，不能批量回填。`npm run verify` 190 项 189 PASS / 1 FAIL（P0 授权未知任务因网络恢复被自动识别，Mock 实际发送 1 次、预期 0 次）；secrets 360 文件。

| 状态 / 触发 | 当前实现 | 安全目标 | 专项结果 |
|---|---|---|---|
| 有授权、`not_sent`、在线 | 正常领取并发请求 | 只有明确同意且未送达的任务可自动发 | 通过 |
| 有授权、`delivery_uncertain` | 不自动重发，等用户看重复收费提示后确认 | 不确定是否送达时零自动调用 | 通过（Mock） |
| 缺授权记录（旧任务） | 一律 unknown，不批量回填 | 不回填、不猜测、不因 Key 测试恢复 | 通过 |
| `revoked` | 不领取，不因网络恢复重新放行 | 撤销优先于网络恢复 | 通过 |
| 运行中 Key 实例变化 | 经 `keyGate` 串行；已预留任务按失败/退款规则处理 | 不让旧 Key 实例继续计费 | 通过（单进程） |
| 暂停、离线、未验证 | 不领取 | 发送前复核 | 通过 |

- D-01 修复：证据为 Android 12 华为平板 1×→1.3× 后首页本机读取失败及错误「AI 未设置」，等待 7 秒不恢复，手动重读立即恢复；原文明确「Activity 重建后数据库未就绪」是假设，日志不含生命周期/异常堆栈，不能证明数据库损坏。可证明缺陷机制：`keyState` 初始 `none`、`refresh` 的 `Promise.all` 任一项拒绝即整体错误且不更新 Key、失败仍设置 `ready`。可复现竞态：旧 `openHealthDatabase` 同一路径连接每次新建独立串行器，可能并发 `BEGIN IMMEDIATE`；共享初始化与单一串行器后并发事务通过，但不能证明平板当时必然发生。修复后 181/181（原 171 + 10）；secrets 358；Android 16 手机 NOT_TESTED，D-01 真机未关闭。

| 方面 | 0.2.0(5) 原行为 | 修复候选 |
|---|---|---|
| 初始 Key 状态 | 初始 `none`，读取失败也继续 | 本机读取分项返回 `ok/absent/corrupt/transient`；暂态失败不显示「AI 未设置」 |
| 并发读取 | `Promise.all` 任一项拒绝即整体错误 | 分项读取；`localRecovery` 300ms/1s/3s 有界重试 |
| Key 刷新 | `refresh` 不更新 Key 状态 | 读取成功后同步更新 |
| SQLite | 同一路径每次新建独立串行器，可能并发 `BEGIN IMMEDIATE` | 共享数据库初始化与单一串行器；并发事务通过 |
| 收费队列 | Key 状态未知时仍可能放行 | 队列前复核 Key 状态；未知不领取 |

- 构建前复核：对象 `12a552c`（代码）+ `584be59`（报告）+ 未提交 P0 修复，`0.2.0 / versionCode 5`；Key 测试改为「HTTP 成功且响应含非空文本」，401/402 分类、断网/超时/异常、替换失败补偿、主动取消、连点均已 Mock 覆盖；171/171（11 suites，基线 162 + 9）；secrets 294；`expo install --check` 与 `expo-doctor` FAIL（5 项补丁：expo、expo-dev-client、expo-file-system、expo-image-manipulator、react-native）；结论仅 EAS Preview 内测 BUILD READY，不代表发布就绪或真机验收；P1 为 SecureStore 极端中断回滚限制。
- 授权修复：v4 新增 `job_cost_consents`（`job_id` 主键，`granted`/`revoked`/`delivery_uncertain`、授权时间、来源、提示/规则版本、请求总数、剩余预算、随机 Key 实例 ID；缺行即 unknown，旧任务不回填）；`job_request_attempts` 记录 `reserved`/成功/失败/`delivery_uncertain`；新照片与授权同一 SQLite 事务；Key 实例用 Expo Crypto UUID，不从 Key/后四位/哈希推导，验证标记绑定实例；字体门禁 `queue_font_baseline_v1`，字体变化后阻止标记持久保留，网络恢复/到期/冷启动不清除。
- 测试与门禁：历史 206 项 205 PASS / 1 FAIL（字体变更 P0）；补配置证据与门禁注入后 211/211 PASS、0 FAIL/skipped/TODO；2026-10-30 顶部更新为最小原生快照候选 217/217。生产 `trusted=false`，自动付费恢复返回 `configuration_unknown`，原生快照模块未实施，故仍 BUILD BLOCKED。
- 未做：未构建、未安装、未发送真实 DeepSeek 请求、未操作真实用户数据；Android 字体刷新顺序、Activity/JS runtime 重建、TalkBack、真实网络均 NOT_TESTED。

## 四、必须保留的安全规则

| 规则 | 具体要求 | 出处 |
|---|---|---|
| 逐任务持久授权 | `job_cost_consents` 以 `job_id` 唯一关联任务；`unknown/granted/revoked/delivery_uncertain`；保存时间、来源、规则版本、请求/重试预算、Key 实例；缺行即 unknown；迁移不为旧任务补授权 | `WAVE1_QUEUE_AUTH_REVIEW.md`、`WAVE1_QUEUE_AUTH_FIX_REPORT.md` |
| 授权范围可证明 | 「保存并识别」只授权本次创建的具体照片任务，任务与同意记录在同一 SQLite 事务提交；Key 测试只授权内置测试请求；确认前固定待处理任务 ID 集合与数量，弹框后新入队任务不自动纳入 | 同上 |
| Key 实例 | 随机 UUID 实例，不从 Key、后四位或可离线验证的哈希推导；验证标记绑定实例；替换时先把旧实例标 `pending`、清验证标记、再写 Key 与新实例；任一环节不一致或旧版无实例即 fail closed | `WAVE1_QUEUE_AUTH_FIX_REPORT.md` |
| 预算 | 发网络请求前在事务中扣 `remaining_requests` 并记 `reserved`；预算耗尽、Key 不匹配、离线、暂停、未验证或餐食已删除均不得领取 | 同上 |
| `not_sent` / `delivery_uncertain` | `transportBlocked` 发生在任何 fetch 之前 → `not_sent` 并退回预留额度；真实网络超时、断线、响应丢失 → `delivery_uncertain`，不得自动重发 | `FULL_CODE_AUDIT_REPORT.md` AUD-03、`WAVE1_QUEUE_AUTH_FIX_REPORT.md` |
| 原生配置 fail-closed | 生产 `Dimensions`/`PixelRatio` 仅作观测，`trusted` 明确为 `false`；字体不可读、异常、不可信或 SQLite 失败均拒绝自动调度；自动付费恢复返回 `configuration_unknown`，不用缓存猜测放行 | `WAVE1_QUEUE_AUTH_FIX_REPORT.md` |
| Key 不落库 | Key 只在 SecureStore；授权表不存 Key、照片或营养数据；发布归档不含密钥容器、数据库、私人媒体/健康数据 | `WAVE1_QUEUE_AUTH_REVIEW.md`、`DEPENDENCY_SECURITY_FIX_023_REPORT.md` |
| 不确定送达不自动重试 | `delivery_uncertain` 必须让用户看过重复收费提示后再次确认；不承诺跨崩溃 exactly-once，除非未来服务提供经验证幂等能力 | 同上 |
| 发送前复核 | 领取与预留事务内复核 Key 实例、网络、暂停、预算；Key 变更与照片收费请求经 `keyGate` 在同一 JS 进程串行 | `WAVE1_QUEUE_AUTH_FIX_REPORT.md` |
| 冷启动/同进程恢复 | 同一进程有活动 `runPendingJobs` 时不得把 `processing` 当中断重排；冷启动租约 0 的前提是无活动队列；`recoverInterruptedJobs` 只读预检，无 stale 不写 | `WAVE1_QUEUE_AUTH_REVIEW.md`、`CODE_REVIEW_PERF_BUG_DEADCODE_R2.md` B-4 |
| 归档安全 | 根 `.easignore` 排除 `.git`、私人媒体、docs、缓存；117 个 Gradle 生成物移出索引；官方本地 archive 检查不含 `.git`、`node_modules`、APK、数据库、密钥容器 | AUD-02、Round2、依赖安全报告 |
| 迁移连续 | SQLite v1–v5 连续迁移；清理轮不改迁移 SQL、数据与确认时机；授权新表与领取过滤同一版本同时交付 | `FULL_CODE_AUDIT_REPORT.md`、`WAVE1_QUEUE_AUTH_REVIEW.md` |

## 五、遗留风险与未验证项

| 风险 / 未验证项 | 报告证据与现状 | 后续 |
|---|---|---|
| 依赖 high=0，但 moderate/low 仍在 | 完整审计 46（1 low / 45 moderate / 0 high / 0 critical）；omit=dev 13（13 moderate）；涉及 glob/minimatch、deepmerge 及 Expo/Jest/ESLint 父依赖传播，也涉及 datetimepicker、splash-screen 构建链 | 逐项评估实际利用条件与运行时可达性；本轮不提供风险接受授权，不扩大到未授权主版本升级 |
| `BLOCKED_GIT_COMMIT` | `.git` 路径只读，Round 4 与依赖修改未形成独立提交；新版 APK、构建时间、Build ID、APK SHA-256、签名证书指纹均无；源码仍为未提交工作区 | 正常开发环境核对归属并独立提交后，重跑全部门禁再启动 Preview 构建 |
| 真机未验证 | 压缩画质、缩略图清晰度、相册权限时机、冷启动骨架、Android 字体刷新顺序、Activity/JS runtime 重建、TalkBack、相机、SecureStore、进程被杀均 NOT_TESTED；D-01 实测仍在 | 用户本人按 `ANDROID_MANUAL_ACCEPTANCE_023.md` 验收；不安排自动操作手机 |
| `App.tsx` 职责 | R2 为 665 行 / 40+ `useState`；R4 确认 40+；FIX 明确不拆 `useMealCapture`，涉及相机/相册/保存三条流程搬迁 | 独立排期重构并配 UI 回归，不塞进审查修复 |
| 列表虚拟化 | AUD-07 未实施；F16 仅将分组与 `mealById` 改为 memo，外层仍是 `ScrollView`，未改 `FlatList`/`SectionList` | 先记录真实单日行数与低端 Android 渲染指标，达阈值再改 |
| 旧照片无缩略图 / 未压缩 | F06 只对新落盘照片生效；旧照片列表回退读主图；原图 SHA-256 仍整文件读入内存一次（≤40MB）；「查看原图」已改「查看大图」 | 旧数据回填需单独设计迁移与磁盘评估 |
| 物化列 v8 未做 | `ai_jobs.is_retired` / `meals.active_result_json` 需迁移 v8，改 `completeJob`、`discardReplacement`、纠正任务创建三处写路径，一旦上线不可回退 | 与「食品营养数据库」同批排期，不单独做 |
| 正常餐食软删除数据长期增长 | retention 只清已删除餐食子行；正常餐食的 `ai_jobs` / `food_items` 是审计记录（含计费、图像来源），不自动瘦身 | 长期增长靠物化列/归档议程，不能破坏追溯 |
| 28 个文件内 `export` 未清理 | R2 附录二/四/五均列为「仍未处理」；纯声明式清理，无运行时收益 | 单独提 `chore:` 提交，避免当前 diff 失焦 |
| `datetimepicker` 未移除 | `src` 零 import，但它是 `app.json` config plugin；删除需重新 prebuild 并回归原生构建 | 单独排期，当前环境不能验证 |
| F14 自检未缩小 | 改法调整：没有缩小到几个列（会削弱自检），改为每表一次扫描，覆盖面不变 | 保留现状 |
| EAS / APK 证据不足 | 桌面 0.2.2 APK 无 EAS Build ID、无内嵌 Git SHA（`NO_SUPPORTED_VCS_FOUND`）；文件名中的 `07773b1` 与仓库提交前缀相同，但不是 APK 内构建证明 | 以新构建产物 + SHA-256 / 源码快照核对，不能只看版本名或时间 |
| 跨崩溃 exactly-once 不保证 | 进程死亡、超时、连接中断后远端是否收到无法由本地证明；只能标 `delivery_uncertain` | 除非服务提供经验证幂等能力，否则不承诺零额外费用 |
| 四报告统计口径不同 | 74 文件 / 8,790 行、110/8,075、112/8,777、111；测试基线一致 node 461/461、jest 169/169 | 统计口径差异不影响结论；以 `5ecf1ae` 与统一测试基线为准 |
| `node:sqlite` 性能数据非真机 | R4 用真实仓储 + `node:sqlite`；与 `expo-sqlite` 绝对数值不同，相对结论（索引已覆盖、无平方级退化）成立 | 真机 Profiler/打点再定；`loadLocalSnapshot` 20 次 P50/P95、3,000 餐冷启动 <1.5 秒、拍照→保存→识别 15 秒内存峰值仍待测 |
| F18 不加索引 | R4 实测 5,000 餐亚毫秒；A 曾建议 `idx_ai_jobs_meal_state` 把 1.85ms 降到 0.03ms | 不新增索引；等真机打点再说 |
| 构建/装机未做 | 依赖轮只做本地官方 archive inspect；Wave1 未构建/安装；Round1/2/3 未构建/设备；R4/FIX 未构建/装机 | 按门禁与用户授权推进 |

## 六、口径不一致

| 冲突项 | 原报告口径不一致 | 最终决定 |
|---|---|---|
| F18 索引 | 原报告口径不一致：A 说补 `idx_ai_jobs_meal_state` 可把 1.85ms 降到 0.03ms；C/R4 说 5,000 餐仅 0.58ms、v7/v8 索引已覆盖、不必加 | 不加；F18 标记「不做」。两份都认定数据库不是瓶颈，等真机打点 |
| F25 生日链路 | 原报告口径不一致：D 说出生日期存在 `app_settings`；B 说整条链路是死逻辑，写入处强制 `birthDate: null` | 代码证实 B 对；删除生日字段与推算，旧数据 `birthDate` 读取时丢弃；F21 `localDateKey` 随删除一起消失 |
| F06 是否保留原图 | 原报告口径不一致：A 建议原图压到 2048 后删除；这会改变「查看原图」和 S6「文件完全相同」的 SHA-256 判重口径 | 先对原图算 SHA-256，再压缩落盘（主图长边 2048 / q0.85 + 缩略图 320）；原图删除；「查看原图」改为「查看大图」；列表读缩略图，缺失回退主图 |
| 四份报告文件数 / 行数 | 原报告口径不一致：74 文件 / 8,790 行、110 / 8,075、112 / 8,777、111；四份统计口径不同 | 不影响结论；测试基线一致 node 461/461、jest 169/169；统一以 `5ecf1ae` 为代码基线 |
| F04 批量删除文案 | 原报告口径不一致：C 把 `paragraphs={[]}` 列为【高】Bug；实际是 11-04 用户要求精简，去掉说明是有意的 | 保持一句标题 + 两个按钮；只在选中项含「识别中」记录时加「有记录正在识别，可能已收费。」 |
| Wave1 测试数字 | 原报告口径不一致：同一 `WAVE1_QUEUE_AUTH_FIX_REPORT.md` 内，历史节为 205/206、字体门禁复核为 211/211、2026-10-30 顶部更新为 217/217；旧报告失败描述为历史记录 | 以 217/217 为最新自动化结果；BUILD BLOCKED 不变，原生编译与真机未验证 |
| 0.2.0 APK 与 Git 对应性 | 原报告口径不一致：文件名 `07773b1` 与提交 `07773b1e9ac07cd8747144524bf25880bc41739f` 前缀相同、时间接近；但 APK 内 `META-INF/version-control-info.textproto` 为 `NO_SUPPORTED_VCS_FOUND`，无 EAS Build ID | 记录为审计前 Orea UI 基线 APK，不推断包含 AUD-01~04 修复；二进制与 Git commit 不宣称一一对应 |
