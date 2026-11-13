# 代码评审合并修复计划（P0 / P1 / P2）

来源：两份独立评审（下称 **A**：性能与结构体检；**B**：逐文件精读）。两份均确认 typecheck / lint / audit / 633 测试全绿，无编译层问题；问题集中在"授权语义、重复工作、过大文件、残留语义"。
本文只做合并去重与分级，不含版本号与验证结果（见 `PRODUCT_BASELINE.md`）。

抽查已核实：`usePhotoCapture.ts` 中 `recognize` 与 `saveLocal` 同为 `save(1,false)`；保存成功后 `runQueue(deps,'manual',jobId)`，`jobRunner` 对定向任务直接 `authorizeJobs(...)` 后发请求；`photoReviewMode` 无生产调用方；`MealCameraScreen` 按钮为「只存本机」，同卡文案为「Key 可用时将发送这张照片」。

分级口径：P0 = 触及资金/隐私边界，需先定产品预期；P1 = 明确缺陷或高收益，本迭代修；P2 = 排期或顺手清理。

## 处理状态（P0 + P1）

| 项 | 状态 | 说明 |
|---|---|---|
| P0-1 | 已修 | 产品决定"保存即识别"：去掉「只存本机」、`saveLocal`/`onSaveLocal`、`photoReviewMode`；按钮改「保存并识别」，文案说明无 Key 时只保存不发送 |
| P1-1 | 待决策 | 自动重试残留语义未动：需先定"开自动重试"还是"删 retry_wait 残留"，涉及请求安全 §4 |
| P1-2 | 已修 | 无记录餐次 `kcal=null` 显示「—」，新增 `empty` 字段区分无障碍文案「未记录」/「暂无热量数据」 |
| P1-3 | 误报 | `ProfileDetails` 仅 `exerciseFrequency` 一个字段，比较本就成立；已加回归测试锁定"未变不升 revision" |
| P1-4 | 误报 | 残留行是"清除后回欢迎页、直到完成引导"的设计机制，引导后即删除，`clear-data.test.ts` 已锁定 |
| P1-5 | 已修 | 前端删除条件补齐 `revision=1`、无营养/食物/待估算；任务数与请求记录只有后端可查，仍由 `cancelMeal` 兜底 |
| P1-6 | 已修 | 定向任务进行中到达的本地恢复触发会记下，结束后补跑一次（仅 localOnly，不发请求） |
| P1-7 | 已修 | `useLocalSnapshot` 按内容签名比较，未变不 setState（覆盖 dashboard 与 planning） |
| P1-8 | 已修 | 新增 `CorrectionSheet`，输入状态下沉，敲字不再重渲染整页 |
| P1-9 | 保留现状 | 每个 gate 段内的 Key 复核正是"发送前 Key 不变"的保证；缓存或删掉会改变 Key 中途变更时的行为。"无任务先不读 Key"会改变 `stopReason` 语义（UI 依赖 `key_paused` 刷新），也不做 |
| P1-10 | 已修 | `reserveRequest` 的 validate 移到事务外；调用方与所有 Key 变更同在 `withKeyGate` 内，保证不变 |
| P1-11 | 保留现状 | `completeJob` 内再解析是仓储层防线，每次付费请求只一次；`syncMealStatusFromJobs` 实测 0.2 ms（报告 A），改写收益小于兼容风险 |
| P1-12 | 已修 | 新增 `insertActiveFoodRows` 多值 INSERT（每语句 ≤40 行），用于首次识别与局部纠正；追加照片路径未改 |

需真机验收：保存即识别（有 Key / 无 Key / 保存失败重试）、断网恢复与回前台补跑、进程被杀后恢复、一次授权只发一次请求。

## 处理状态（P2 小项）

范围：本轮只做 P2 小项。拆分 `MealResultScreen` / `mealRepository`、`claimNextJob` 改 options 对象、统一 moonlight / qingshi 色板另行立项。

| 项 | 状态 | 说明 |
|---|---|---|
| premium 死组件、`recognitionSteps`、`PLAN_FOOTER` | 已删 | `MacroRings` / `TrendSparkline` / `StepProgress` / `premium/EmptyState` 无页面引用；生产包约小 15 KB |
| `mealAppend` 测试专用方法 | 已移 | 三个逐次授权方法移到 `__tests__/helpers/legacyMealAppend.ts`，生产对象只剩 `resolvePendingAppend` |
| `theme.tsx` 暗色分支 | 已删 | 去掉 `palettes` 与恒为 false 的 `dark`；`ConfirmDialog` 唯一消费方改为固定白底（与原实际效果相同） |
| 再导出层 | 已删 | `periodOf`/`mealPeriod`、`thumbRelativePath`、`MealEditDeletedError`、`APPEND_PREFIX` 的中转导出；调用方直接从 domain 导入 |
| 只在本文件用的导出 | 已收窄 | 8 个符号去掉 `export` |
| `DatePickerSheet` | 已移 | 独立为 `features/records/DatePickerSheet.tsx`，首页日历 / 相册补记不再拉入记录页整模块 |
| 前缀字面量 | 已修 | 新增 `domain/meals/replaceOperation.ts`；仓储层改用常量；`job-key-prefixes.test.ts` 防止回退 |
| 排除项错误路径 | 已修 | 报错改指 `$.excluded_items[i]`，补测试 |
| `navRef` 同步 | 已修 | 改 `useLayoutEffect` |
| `operations` 只增不减 | 已修 | 任务结束即删除该 jobId（界面只判断是否 `running`） |
| `MealCameraScreen` `mounted` 声明顺序 | 已修 | 声明移到 `openLibrary` 之前 |
| 批量删除重复扫描 | 已修 | 新增 `deleteMeals`：逐条软删除、引用照片只扫一次；部分失败语义不变 |
| 详情页读整天看板 | 已修 | 新增 `loadDashboardMeal` 只读这一餐（与整天看板中的同一餐等价，有测试）；修正"并发读"注释 |
| 重拍恢复事务内文件 IO | 已修 | 文件校验移到写事务前，事务内重读并核对是同一份文件。行为变化：恢复校验文件期间用户点「两条都保留」会先提交并生效（仍是"先提交者胜"） |
| metro 替换防护 | 已加 | `npm run audit` 新增：替换桩存在、metro 确实路由、生产保留模块从源文件导入的名字桩都导出 |
| 基准测试 | 已加 | `perf-baseline.test.ts`：400 餐（全部识别完成）`listActiveMeals(50)` < 50 ms、删 10 餐 < 200 ms；本机实测中位数约 1 ms / 3–4 ms，只拦数量级回退 |
| 事务重入死锁 | 改为文档 | 单连接串行队列无法在运行时区分误用与正常排队；在 `transaction` 的 JSDoc 写明约束 |
| `Sheet` PanResponder 重建 | 不改 | 用 ref 规避会触发 React `react-hooks/refs` lint 错误；重建成本极低 |
| `RecordsScreen` 渲染期重置多选 | 不改 | 这是 React 推荐的"渲染期按 props 调整 state"；改 `key={date}` 会重挂载整页、丢滚动位置 |
| `mealStatus` 的 `needs_confirmation` | 保留 | `meals.status` 确实进不来，但 3 个测试锁定其"不计入"的防御行为 |
| `mealRepository.ts:184` 注释与代码不符 | 误报 | 两支不同：追加 / 替换只用任务说明，其余回退到 `user_description` |
| base64 多份字符串 | 仅评估 | 属请求构造路径（§4），本轮不改 |
| `setPhotoTaskDescription` | 记录 | 移走测试专用方法后，生产代码已无调用方，仅测试夹具使用；随 `mealRepository` 拆分一并处理 |

---

## P0：先决策，再修

| # | 问题 | 位置 | 来源 | 处理 |
|---|---|---|---|---|
| P0-1 | 点「只存本机」仍会自动授权并发出付费请求；`recognize` / `saveLocal` 同一函数，`recognizeWithConsent`、`photoReviewMode` 成死路径 | `usePhotoCapture.ts:155,307-308`、`jobRunner.ts:167-177`、`MealCameraScreen.tsx:126-129`、`cameraPolicy.ts:2` | A1 + B1 | **先定产品预期**：(a) 「只存本机」不发请求：`saveLocal` 走无授权路径，`recognize` 走 `save(1,true)`；(b) 保持"保存即识别"：改按钮与文案，删除死路径。两者都要补测试，且须对照 `PRODUCT_BASELINE.md` §4 |

> 注：A 判"无 P0"，B 判"优先确认"。本文取 B 的口径，因为涉及用户明示意图与计费不一致。

---

## P1：本迭代

**正确性 / 语义**

| # | 问题 | 位置 | 来源 |
|---|---|---|---|
| P1-1 | 重试语义残留：`retry_wait` 在正式构建跑不起来（定向授权额度固定 1，`MAX_ATTEMPTS=3` 只在无生产调用方的 `queueCorrection` 里）。决定"开自动重试"或"删残留"，且不得违反"不自动重发 delivery_uncertain" | `jobRunner` / `claimNextJob` / `mealAppend.ts` | B |
| P1-2 | 空餐次显示 0 kcal 而非"—" | `dietPresentation.ts:37` | A |
| P1-3 | 健康档案"内容没变"判断永不成立，每次保存都写库并 revision+1 | `healthRepository.ts:89` | A |
| P1-4 | 清除数据后 `data_clear_progress` 残留，冷启动恒返回 `cleared=true` | `clearData.ts:66-68` | A |
| P1-5 | 删除按钮前端不校验 revision/任务数/照片数/食物数，显示可删、点了报"状态已变化" | `MealResultScreen.tsx:157` vs `mealRepository.ts:572-580` | A |
| P1-6 | 已有定向任务时，前台/网络恢复触发的非定向运行被静默丢弃且不补跑 | `useJobQueue.ts:70-73` | B |

**性能（主路径）**

| # | 问题 | 位置 | 来源 | 建议 |
|---|---|---|---|---|
| P1-7 | 空闲首页每 30 秒整页重渲染 | `useAppLifecycle.ts:98`、`useLocalSnapshot.ts:69` | A2 | 加内容指纹，照搬识别中的 `inFlightJobSignature` |
| P1-8 | 补充说明每敲一字重渲染整屏 | `MealResultScreen.tsx:73,490` | B2 | 抽 `<CorrectionSheet>`，父级只收 `onSubmit(hint)` |
| P1-9 | 一个识别任务 8–12 次 Keystore 解密 + 多次原生网络查询；空闲 `app_resume` 也先读 Key | `jobRunner.ts:156-186,280-281`、`apiKeyStore.ts:52-63` | A3 | 复用 `doRun` 已取得的 `instance`/`apiKey`，减少重复 validate；改动涉及 Key 校验，**不得削弱"发送前 Key 仍是同一个"的保证** |
| P1-10 | `reserveRequest` 把 Key/网络校验放进 `BEGIN IMMEDIATE`，与 `claimNextJob` 注释的原则冲突 | `mealRepository.ts:276-277` | B | 校验移到事务外，事务内仅比对 `key_instance_id` |
| P1-11 | `result_json` 反复解析（`completeJob`、`dashboardRepository`、`recognitionResult` 4 次、`intakeCarryover`）；`mealStatusSync` 的 CASE 拼 3 次 | `jobRunner.ts:393`、`mealRepository.ts:405`、`dashboardRepository.ts:68-73`、`mealStatusSync.ts:21-34`、`sqlFragments.ts:18-19` | A+B | `completeJob` 收已解析对象；状态同步用 CTE/子查询只算一次 |
| P1-12 | `food_items` 逐条 INSERT（持写锁、多次桥接） | `mealRepository.ts:491-499`、`replacePhotoRepository.ts:91-103` | B4 | 多值 INSERT 或复用 prepared statement |

---

## P2：排期 / 顺手清理

**结构拆分（高维护风险，建议在 P1-8 之后做）**
- `MealResultScreen.tsx` 633 行 / 20 个 `useState` / 5 套并发锁、8 层三元：拆「菜单 / 确认框 / 日期编辑」hook；`MealRoute.tsx` 的 `starting`/`completing` 锁一并收敛（A4）。
- `mealRepository.ts` 936 行 / ~30 导出：按"任务队列 / 编辑 / 读取 / Key 暂停标记"拆分（A5）。
- `claimNextJob` 7 个位置参数，默认值 `keyInstanceId=''`、`online=false` 偏向"不安全"侧，改 options 对象（B）。
- `'append_photo:v1:'`（8 处）、`'replace_photo:v1:'`（5 处）字面量改用已有 `APPEND_PREFIX`/`REPLACE_PREFIX`（B）。

**其他性能**
- 详情页为 1 餐读整天 dashboard（`mealDetail.ts:51`）；`mealDetail.ts:43` 注释"并发"与实际串行不符。
- 批量删 N 餐 = N 次全表扫描 + N 个事务（`AppRouter.tsx:90`、`keyAndMaintenance.ts:40`）。
- 写事务内做文件 IO（`retakeRecovery.ts:61-65`）。
- `Promise.allSettled` 实为串行（`sqlDatabase.ts:33-68`）。
- base64 三份字符串、6 MB 上限设置过宽（`visionRequest.ts:90`、`client.ts:103`）。
- `Sheet.tsx:38-51` PanResponder 因内联 `onClose` 每次重建；`RecordsScreen.tsx:47-48` 渲染期 setState 改 `key={date}`；`useNavigation.ts:9` `navRef` 改 `useLayoutEffect`。
- `operations` 只增不减（`useJobQueue.ts:51/55/75`），终态或离页时删 key。

**死代码 / 冗余（约 400 行，可直接删）**
- `ui/qingshi/premium/` 的 `MacroRings`、`TrendSparkline`、`StepProgress`、`EmptyState`（仅桶文件导出）及 `MealResultScreen.tsx:556` 的 `recognitionSteps`、`nutritionPlan.ts:5` 的 `PLAN_FOOTER`。
- `theme.tsx` 的 `palettes` 与硬编码 `dark=false`；两个 `EmptyState`；moonlight / qingshi 两套色板同屏混用（后者作为设计统一议题单独立项）。
- 测试专用死码仍挂生产对象：`mealAppend.ts` 的 `authorizeRetryJob/authorizeAppendJob/queueCorrection`，移到 `__tests__/helpers`。
- 不可达分支 `mealStatus.ts:64` `needs_confirmation`（B 称受 CHECK 约束，**修前先核对 `migrations.ts:20`**）。
- 注释与代码不一致：`mealRepository.ts:184-185` 三元两支相同，`|| row.user_description` 兜底永不生效。
- 再导出层（`recordsModel`、`photoStore`、`mealRepository` 转出）；`DatePickerSheet` 迁出 `RecordsScreen.tsx` 以免拖入启动图。
- 仅文件内使用的导出（`photoRelativePath`、`useBackRegistry`、`testDeepSeekKey`、`classifyHttpStatus`、`parseUsage`、`SKELETON_DELAY_MS`、`palettes`、`ICON_STROKE`、`HEALTH_DB_NAME`）收窄为私有。
- `foodRecognition.ts:192-193` 排除项错误 path 一律写 `$.food_items[i]`；`MealCameraScreen.tsx:65` `openLibrary` 先于 `mounted` ref 声明引用。

**防护 / 工程化**
- `sqlDatabase.ts`：事务内误调 `db.transaction` 会永久死锁，加运行中标记并直接抛错。
- `productionTransportGate.ts` 仅靠人工记忆保护：给 `npm run audit` 加规则，`metro.config.js` 每个别名目标必须存在且导出同名符号。
- 基准进 `verify`：`listActiveMeals(50) < 50ms`、`deleteMeal×10 < 200ms`；真机补测冷启动到首屏可交互耗时。

---

## 两份报告的分歧与取舍

| 项 | A | B | 本文 |
|---|---|---|---|
| 最高级别问题 | 无 P0 | `recognize`/授权语义 | P0（计费与用户意图不一致） |
| 重复解析 `result_json` | 4 次，P2 | 主路径，🔴 | 提到 P1（随历史线性增长） |
| `MealResultScreen` | 拆分 P1 | 重渲染 P1 | 重渲染 P1，拆分 P2（先做低风险局部抽取） |
| 全局死代码 | 400 行 | 未覆盖 | 采用 A |

## 建议执行顺序
1. P0-1 决策 → 实现 → 测试（对照 `PRODUCT_BASELINE.md` §4，单独提交）。
2. P1-2 ~ P1-6（小而确定的缺陷，各自带回归测试）。
3. P1-7、P1-8（渲染收益最大、风险最低）。
4. P1-9 ~ P1-12（触及请求安全与 SQL，逐项提交，跑 `npm run verify`）。
5. P2 按"死代码清理 → 结构拆分 → 工程化防护"分批。

## 需真机验收
P0-1、P1-9/P1-10（Key 校验路径）改动后需真机验收：相机/选图、SecureStore、断网恢复、进程被杀后恢复。自动化测试覆盖不到。
