# 代码审查修复报告（四份报告去重合并）

- 生成时间：2026-11-05
- 代码基线：`5ecf1ae`（审核 2），分支 `ui/orea-redesign`
- 本报告只做合并与排序，未改任何业务代码。

## 0. 来源

| 代号 | 报告 | 侧重 |
|---|---|---|
| A | 性能全量审查（SQL 基准 + P0/P1/P2） | 性能 |
| B | 全量审查 P1–P3（13 项） | Bug、语义、无障碍 |
| C | `CODE_REVIEW_R4.md`（性能 / Bug / 死代码） | 性能、Bug、死代码 |
| D | 分支变更审查（master...ui/orea-redesign） | 用户流程、内存 |

四份报告的文件数与行数不一致（74/8,790、110/8,075、112/8,777、111），是统计口径不同，不影响结论。测试基线一致：node 461/461、jest 169/169。

下列关键说法已在 `5ecf1ae` 上抽查属实：`clearData.ts:16` 无保护的 `JSON.parse`；`recoveryCoordinator.ts:32` 无条件 `ON CONFLICT DO UPDATE`；`apiKeyStore.ts` 的 `verifiedAt()` 重复读同一个 key；`HealthProfileScreen.tsx:54,105` 强制 `birthDate:null`；`RecordsScreen.tsx:134` 的 `paragraphs={[]}`；拍照与相册均为 `quality: 1`；`imagePrep.ts` 未释放 `ctx` / `ref`。

## 1. 重复项合并表

| 合并后编号 | 问题 | 出现在 |
|---|---|---|
| F06 | 原图不压缩、无缩略图、哈希整文件读入内存 | A P0-1、A P1-2、D P2（40MB SHA-256） |
| F09 | 冷启动串行，孤儿扫描挡首屏，purge 顺序 | A P0-2、C B-5 |
| F13 | Keystore 读取冗余（`verifiedAt` 重复读） | A P2、C 1.2 |
| F15 | 全树重渲染 / `MealResultScreen` 每次渲染解析 JSON | A P1-1（部分）、C 1.3 |
| F24 | 三个功能开关是死配置 | B P3、C B-3 |
| F18 | `activeResultJson` 走 `idx_ai_jobs_state_locked` | A（建议加索引）、C（建议不加） |
| — | 「不要再动」清单（hex.ts、事务串行链、`syncMealStatusFromJobs` 守卫等） | A 三、B 末尾、C 已确认修复 |

合并后共 31 项待处理，另有 4 项需要你决定。

## 2. 报告之间的冲突（需你拍板）

| 编号 | 冲突 | 建议 |
|---|---|---|
| F04 | C 把批量删除确认框去掉说明列为【高】Bug。实际是你 11-04 要求精简，去掉说明是有意的。 | 保持一句标题 + 两个按钮。只在选中项含「识别中」时，加一句：「有记录正在识别，可能已收费。」 |
| F18 | A 说补 `idx_ai_jobs_meal_state` 可把 1.85ms 降到 0.03ms；C 说 5,000 餐仅 0.58ms，不必加。 | 不加。两份都认定数据库不是瓶颈，等真机打点再说。 |
| F25 | D 说出生日期存在 `app_settings`；B 说整条链路是死逻辑。代码证实 B 对：写入处强制为 `null`。 | 二选一：补生日输入，或删掉这条链路。 |
| F06 | A 建议原图压到 2048 后删除原图。这会改变「查看原图」和 S6「文件完全相同」的 sha256 判重口径。 | 先对原图算 sha256，再压缩落盘；原图是否保留由你定。 |

另两项 A 已标明需产品确认：PRAGMA `synchronous=NORMAL`（断电可能丢最后一笔事务）、识别并发 2（涉及计费授权语义）。本报告不排入修复。

## 3. 修复清单

### 第一批：会卡住用户或丢数据（先做）

| 编号 | 问题 | 位置 | 改法 | 验证 | 来源 |
|---|---|---|---|---|---|
| F01 | Key 未验证、已暂停或读取失败时，复习页只剩「取消」，照片无法存入本机 | 复习页 / `submitPhoto` | 加「只存本机」按钮：存为待识别，不建授权 | 新增测试：未验证 Key 下可保存，任务不被领取 | D |
| F02 | 追加照片选「只保存照片」后任务停在 queued 且无授权，之后不能再追加或补充说明 | `MealResultScreen` / 任务编排 | 给无授权 queued 任务一个「开始识别（确认收费）」入口；该状态不阻塞追加与补充说明 | 新增测试覆盖：取消授权 → 再授权 → 被领取 | D |
| F03 | 清除数据进度清单损坏，启动永久停在错误页，「重试」无效 | `src/application/clearData.ts:16` | `JSON.parse` 包 try/catch；失败视为无文件，置 `completed=1`，记 `logger.error` | 新增测试：半行 JSON 不阻塞启动 | B |
| F05 | 进相机页就申请相册权限，用户连看两个权限弹窗 | `MealCameraScreen.tsx:37-51`、`albumThumbnail.ts:9-15` | 挂载时只读权限；点「从相册补记」时才申请 | 改 1 个测试 | C |

F01 与 F02 共用「补授权入口」，建议同一次提交做。

### 第二批：性能热路径

| 编号 | 问题 | 位置 | 改法 | 来源 |
|---|---|---|---|---|
| F06 | 原图 4–12MB 直接落盘、列表与全屏直接渲染原图；sha256 整文件读入内存，40MB 时峰值数百 MB | `persistPhoto`、`MealCameraScreen.tsx:64`、`App.tsx:451`、`MealResultScreen.tsx:232/241/429` | 一次 manipulator 出两份：长边 2048 / q0.85 主图、200px 缩略图；列表只读缩略图；sha256 改为流式或分块（口径见 §2） | A、D |
| F07 | 识别前压缩未释放 `ImageManipulator` 上下文和 `ImageRef` | `src/infrastructure/photos/imagePrep.ts:18-22` | `finally` 里 `ref.release()`、`ctx.release()` | D |
| F08 | 保存照片连做两次全量快照（28 条 SQL + 10 次 Keystore） | `App.tsx` `save()` | 去掉保存路径里的 `await refresh(deps)`，统一由 `runQueue` 结束后刷新 | A |
| F09 | 冷启动 ready 前串行 22 条 SQL + 整个 photos/ 目录遍历；purge 在孤儿扫描之后，残留文件要等下次启动 | `App.tsx:289-312`、`keyAndMaintenance.ts:69-78` | 先 `setReady` 渲染骨架；孤儿扫描与 retention 放到首屏后；purge 移到孤儿扫描之前 | A、C |
| F10 | 识别中每 2 秒全量快照，每次都 `setDashboard` 新对象 | `App.tsx:378` | 心跳只查 ai_jobs 状态一行；状态没变不 `setState` | A |
| F11 | `permit()` 每轮队列都写一次库，值不变也写 | `src/application/recoveryCoordinator.ts:32` | SQL 末尾加 `WHERE value IS NOT excluded.value` | B |
| F12 | `NumberText` 每帧 `setState`，600ms 约 180 次，抢 JS 线程 | `Texture.tsx:7` | 动画结束才 `setState` 一次，或改用 `Animated.Text` | A |
| F13 | `verifiedAt()` 同一次调用读两遍 `API_KEY_VERIFIED_STORAGE_KEY` | `src/infrastructure/secrets/apiKeyStore.ts:99-105` | `verifiedInstance` 内部返回 `{instance, stored}`，省一次读 | A、C |
| F14 | 「Key 安全自检」对全库每表每列做 `instr` 全表扫描，串在唯一连接上 | `keyAndMaintenance.ts:97-111` | 只查 `ai_jobs.result_json`、`raw_content_excerpt`、`app_settings.value`、内存日志 | B |
| F15 | `MealResultScreen` 每次渲染解析 `result_json` 和 `snapshot_foods_json` | `MealResultScreen.tsx:97-101` | 两处 `useMemo`；全树 `React.memo` 等真机 Profiler 后再定 | A、C |
| F16 | 记录页 ScrollView 渲染整天餐食，无虚拟化 | `RecordsScreen.tsx` | 改 `FlatList` / `SectionList`；勾选时不重新分组 | B（进度文件已知项） |
| F17 | 档案页 30 秒轮询 6 条 SQL，只为一句「28 天复核」 | `HealthProfileScreen.tsx:77` | 改为回前台时读一次 | A |

F13 只去重这一处。C 明确：不要删 `claim` 处的 validate，否则改变「Key 变更期间仍领取任务」的语义。

### 第三批：正确性与无障碍

| 编号 | 问题 | 位置 | 改法 | 来源 |
|---|---|---|---|---|
| F19 | `overlayOpen` 漏了 `correctionVisible` / `appendSource` / `appendConsentJob`，浮层打开时读屏仍能聚焦底层 | `MealResultScreen.tsx:218` | 补上三项，Android 用 `importantForAccessibility` | B |
| F20 | `bounded()` 超上界静默截断，产出看似合理但错误的热量 | `foodRecognition.ts` | 超限直接判失败。注意：失败会增加，需确认不触发额外收费重试 | B |
| F21 | `localDateKey` 用设备本地时区，与全库 `tzOffsetMin` 不一致 | `profileDetails.ts:13` | 改用统一时区模型 | B |
| F22 | 菜单 240ms、聚焦 120ms 的 `setTimeout` 卸载后仍执行 | `MealResultScreen.tsx:196,362` | 存 ref，卸载时 clear | B |
| F23 | `loadDateFloorSources` 注释说取「最早计划」，实现是三列各取最小、跨行混合 | `healthRepository.ts:171-181` | 按注释改成取同一行，或改注释 | B |

### 第四批：死代码、结构、包体（顺手做）

| 编号 | 问题 | 位置 | 改法 | 来源 |
|---|---|---|---|---|
| F24 | `reminders` / `dataPrivacy` / `help` 三开关全 false，路由全 null，打开也是「点了没反应」 | `featureFlags.ts:26-34`、`App.tsx:80-88` | 删掉三字段与路由项；`meRows` 按 `ME_ROUTES` 过滤 | B、C |
| F25 | `birthDate` 整条链路永不成立 | `HealthProfileScreen.tsx:54,105` 等 8 处 | 见 §2 | B |
| F26 | 合成体重数据静态打进 release 包 | `App.tsx:6,541` | `__DEV__ ? require(...) : null` | B |
| F27 | 餐食列表约 35 行列清单抄了两份 | `mealRepository.ts:563-606` | 抽 `mealListColumns(alias, jobAlias)`，跑全量回归 | C |
| F28 | persistence 反向依赖 features | `mealRepository.ts:16` | `periodOf` 下沉到 `src/domain/meals/period.ts` | C |
| F29 | 别名文件无「勿删」说明；`.dev` 包名放行无说明；`isAllowedDeepSeekApplicationId` 多余 export | `productionTransportGate.ts`、`nativeTestDisabled.tsx` | 两文件头加「由 metro.config.js 别名注入，勿删」；注明放行 `.dev` 的原因；改为非导出 | C |
| F30 | `jsonObject(): Record<string, any>` | `foodAttribution.ts:4` | 改 `Record<string, unknown>`，调用处收窄 | B |
| F31 | preview APK 打 4 个 ABI；GIF 解码开着 | `gradle.properties:35,60` | 只打 `arm64-v8a`；`expo.gif.enabled=false` | A |

## 4. 明确不改（四份报告合并）

- SQL 读路径：v7/v8 索引已覆盖，5,000 餐亚毫秒；不再加索引（含 F18）。
- 详情页不新增单餐查询；`onRecordsChanged` 每任务 2 次不合并。
- `claim` 处的 Key validate。
- `hex.ts` 码点实现、`createSerializedDatabase` 事务串行链、25 处 transaction 边界。
- 删除路径 `Promise.all`、清库 `FILE_BATCH=25`、`syncMealStatusFromJobs` 的 `IS NOT NULL` 守卫。
- AI 输出校验器、Key 的 SecureStore 生命周期、日志脱敏三层、`nutritionPlan` 安全下限。
- `productionTransportGate.ts`、`nativeTestDisabled.tsx`：看似孤儿，删了会让生产包失去 transport 防护。
- 扫描脚本报的 44 处 `SELECT *`：全在 `__tests__`，误报。
- `assets/moonlight-background.png`：不进包，可选删。

## 5. 待真机确认

- `loadLocalSnapshot` 前后打点，20 次取 P50/P95，分 DB 段与 Keystore 段。
- Profiler 录「拍照 → 保存 → 识别中停 15 秒」，看 setState 频率与 `bytes()` 处内存峰值。
- 3,000 餐数据冷启动，确认可交互 < 1.5 秒。

A 中所有「预期收益」数字都是推测，需上面三项定性。

## 6. 执行结果（2026-11-05）

决定：F04 只在含识别中记录时加一句；F18 不加索引；F25 删除生日逻辑；F06 原图压缩后删除。

验证：`npm run verify` 全部通过：typecheck、lint 0 error、node 462/462、jest 173/173、密钥扫描通过。未构建、未装机、未提交。

| 编号 | 状态 | 做法 |
|---|---|---|
| F01 | 已修 | 复习页在 Key 未验证 / 暂停时给「只存本机」 |
| F02 | 已修 | 详情页对无可用授权的排队任务给「确认费用并识别」；提示改为「还没确认费用」 |
| F03 | 已修 | 清单解析失败记 `data_clear.manifest_corrupt`，置 completed，不挡启动 |
| F04 | 已修 | 选中项含识别中记录时显示「有记录正在识别，可能已收费。」 |
| F05 | 已修 | 进相机只读权限；点相册按钮时才申请一次 |
| F06 | 已修 | 落盘主图长边 2048 / q0.85 + 缩略图 320；sha256 仍按原图；原图删除；列表读缩略图，读不到回退主图 |
| F07 | 已修 | `renderJpeg` 里 finally 释放 ref 与 ctx |
| F08 | 已修 | 识别路径不再在保存后多刷一次快照 |
| F09 | 已修 | 首屏前只做任务恢复；残留回收 → 孤儿扫描放到首屏后；扫描期间新照片写入排队，不误删 |
| F10 | 已修 | 识别中心跳先查在途任务指纹，没变不读快照 |
| F11 | 已修 | UPSERT 加 `WHERE value IS NOT excluded.value` |
| F12 | 已修 | 计数动画最多 8 次 setState |
| F13 | 已修 | `verifiedAt` 复用同一次读取 |
| F14 | 改法调整 | 没有缩小到几个列（会削弱自检）；改为每表一次扫描，覆盖面不变 |
| F15 | 已修 | 两处 JSON 解析 `useMemo`（项目已开 React Compiler） |
| F16 | 部分 | 分组与 mealById 改为 memo，勾选不再重算；未改 FlatList（页面外层是 ScrollView，单日条数少） |
| F17 | 已修 | 去掉 30 秒轮询，只在回前台时读 |
| F18 | 不做 | 按决定 |
| F19 | 已修 | 遮罩判定补上三个浮层 |
| F20 | 已修 | 单项超上界判失败；response_parse 不自动重试，不多收费；宏量总和超份量仍按比例缩放 |
| F21 | 已消失 | `localDateKey` 随生日逻辑一起删除 |
| F22 | 已修 | 延迟动作随卸载取消 |
| F23 | 只改注释 | 调用方只取最早值，列级与逐行结果相同 |
| F24 | 已修 | 删除三个开关、`WAVE1_FEATURES`、对应文案与图标 |
| F25 | 已修 | 删除生日字段与推算；旧数据里的 birthDate 读取时丢弃 |
| F26 | 已修 | mock 体重数据改为 `__DEV__` 下 require，放在 `previewFeatures.ts` |
| F27 | 已修 | 抽出 `MEAL_LIST_SELECT` |
| F28 | 已修 | `periodOf` / `mealPeriod` 移到 `src/domain/meals/period.ts`，recordsModel 转出 |
| F29 | 已修 | 两个别名文件加「勿删」说明；注明放行 `.dev` 的原因。`isAllowedDeepSeekApplicationId` 有测试引用，保留 export |
| F30 | 已修 | `Record<string, unknown>` + `objectField` 收窄 |
| F31 | 已修 | 新增 `plugins/withAndroidBuildSize.cjs`：GIF 关闭；只有 preview 打 arm64-v8a（android/ 由 prebuild 生成且不进 Git） |

遗留：

- 旧照片没有缩略图，也没有被压缩，列表回退读主图。
- 原图 sha256 仍整文件读入内存一次（≤40MB，只在保存时）。
- 「查看原图」改为「查看大图」，因为原图已删除。
- 需要真机验证：压缩画质、缩略图清晰度、相册权限时机、冷启动骨架。
