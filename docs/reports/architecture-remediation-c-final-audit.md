# C-Final：AI 健康管理 App 最终架构与数据安全审计

日期：2026-11-07（Asia/Shanghai）
分支：`spike/c2-3-2b2-android-camera`
HEAD：`bbab42f`（`feat(android): unify controlled photo lifecycle and retake recovery`）
性质：只读审计。未修改生产代码、测试代码或配置；未创建提交；本报告保持未跟踪。

---

## 0. 执行摘要

| 结论项 | 结果 |
| --- | --- |
| 架构质量 | **有条件通过**：四层方向总体成立，无 P0/P1 代码缺陷；但 B4-4 “生产 Features 到 Infrastructure 直接边为 0” 已被 C2-3-2c 的 `MealCameraScreen` 打破，另有 Persistence→App 历史反向依赖；两处 P2 需修复或正式豁免 |
| 正式发布准备度 | **不通过**：签名/升级身份未闭环、真实正式旧库升级 UNVERIFIED、真实场景照片质量 UNVERIFIED、Picker 回退/URI 失效/批次部分失败 UNVERIFIED、正式 `com.aihealth.mvp` R8 产物未做真机运行时验证 |
| P0 | 0 |
| P1 | 1（发布准备风险：签名/升级身份不一致） |
| P2 | 2（生产 Feature→Infrastructure 回归；Persistence→App 反向依赖） |
| P3 | 8（事务/锁边界、墓碑增长、重拍 pending 收敛、领取照片状态、活动任务文本保留、识别摘要边界、Release 卫生、覆盖率/架构守卫缺口） |
| 是否建议进入 D 轮最终架构审核 | **有条件建议**：先修复或正式豁免两处 P2，并补充自动架构守卫；无 P0/P1 代码缺陷 |
| 是否建议进入正式产品验收 | **不建议**：发布门槛未闭环 |

---

## 1. 工作区与历史核查

### 1.1 Git 基线

- 当前分支：`spike/c2-3-2b2-android-camera`。
- 当前 HEAD：`bbab42f`。
- `master`：`ccf5b22`；实验分支比 master 多 4 个提交（`0b88e91`、`b802b82`、`8590f9e`、`bbab42f`）。
- 工作区：
  - 已跟踪改动仅 `health-ai-app/assets/moonlight-background.png` 的删除（`D`），未恢复、未提交。
  - 其余为既有未跟踪报告与 `.workbuddy` 记忆文件；未清理、未覆盖。
  - 另有本轮之前创建的临时 worktree `/tmp/c232c-reltree`（bbab42f，detached），不属主工作区，未纳入生产改动；按只读纪律未清理。
- 未跟踪的 `docs/reports/*.md` 全部保留。本报告新增后仍为未跟踪。

### 1.2 已知提交存在性

以下提交均存在，且均为 HEAD 的祖先：

| 阶段 | 提交 | 是否在 HEAD 历史 |
| --- | --- | --- |
| B4-1 | `de50f93` | 是 |
| B4-2 | `6081d09` | 是 |
| B4-3 | `a612cce` | 是 |
| B4-4 | `ed96615`、`510be45` | 是 |
| C1 | `879a86b` | 是 |
| C2-1 | `350cede` | 是 |
| C2-2 | `9eb6e81` | 是 |
| C2-3-1 | `245ba59`、`3a46da1` | 是 |
| C2-3-2a | `ccf5b22` | 是 |
| Android 重复释放 | `b802b82` | 是 |
| ARM64 构建优化 | `8590f9e` | 是 |
| C2-3-2c | `bbab42f` | 是（HEAD） |

未发现“已知提交不在当前分支”的情况。未执行 `git reset`、`git clean`、`checkout` 覆盖或任何破坏性操作。

---

## 2. 当前架构总览

### 2.1 分层与真实依赖方向

目标方向：`App → Application → Infrastructure → Persistence`；Features 不应直接依赖 App 或 Infrastructure。

当前实际：
- **App → Application**：主路径成立（`useAppBoot`、`usePhotoCapture`、`useLocalSnapshot`、`useMealDetail` 等调用 Application）。
- **Application → Infrastructure/Persistence**：大量直接调用，例如 `src/application/homeSnapshot.ts:9-11`、`mealDetail.ts`、`retakeRecovery.ts`。这是项目既有约定；B4-4 报告也承认“Application 与 Infrastructure 之间仍使用现有具体实现”。若严格执行四层，这是 P3 架构债，但不是本轮回归。
- **Infrastructure → App**：`src/infrastructure/persistence/expoSqlite.ts:3` 直接导入 `../../app/localRecovery.ts`，仍是反向依赖（P2，历史残留）。
- **Features → Application**：大多数生产 Features 已收敛到 Application 类型/用例（`recordsDataController.ts:2`、`useRecordsData.ts:2`、`health/*`、`me/*`、`meals/presentation.ts:3-4` 等）。
- **Features → Infrastructure**：生产路径仍有一处直接边：`src/features/meals/MealCameraScreen.tsx:1` 导入 `androidPhotoTemp.ts`。这是 C2-3-2c 引入的 B4 回归（P2）。
- **测试/诊断入口**：`src/features/internal/InternalDiagnosticsScreen.tsx` 与 `src/features/nativeTest/NativeTestScreen.tsx` 仍直接导入 Infrastructure；它们由 Metro 别名在生产/预览/隔离构建中替换为空桩。生产 Bundle 不含其真实逻辑（见 2.3）。

### 2.2 Metro 与生产 Bundle 证据

`metro.config.js:5-20` 定义三类替换：
- 非 native-test：`transportGate.ts` → `productionTransportGate.ts`；`nativeTest/NativeTestScreen.tsx` → `nativeTestDisabled.tsx`。
- 非 internal：`internal/InternalDiagnosticsScreen.tsx` → `internalDisabled.tsx`。
- 非开发原型：`photoTemp/PhotoTempPrototypeScreen.tsx` → `photoTempDisabled.tsx`。

对本地 Release Bundle `android/app/build/generated/assets/react/release/index.android.bundle` 的实际字符串检查：

| 测试/诊断专属字符串 | 出现次数 |
| --- | --- |
| 原生隔离测试 | 0 |
| 并发提交 | 0 |
| 照片临时保存原型 | 0 |
| mockRequestCount | 0 |
| 模型原文（解析失败） | 0 |
| 正式版没有内部诊断 | 0 |
| 调试：删除照片文件 | 0 |

Bundle 中仍出现 `InternalDiagnostics`、`NativeTestScreen`、`PhotoTempPrototypeScreen` 标识符；它们是 `App.tsx:7-8` 与 `AppRouter.tsx:11` 引用的空桩组件名，不是真实测试逻辑。结论：**生产样式 Bundle 不包含测试/诊断真实代码**；development EAS profile 按 `eas.json` 明确开启内部诊断/照片原型，属于有意的内部构建，不应与生产构建混同。

### 2.3 B4 复核结论表

| 检查项 | 结论 | 证据 |
| --- | --- | --- |
| maintenanceLock 是否消除 Persistence→Application | **部分 PASS** | `src/infrastructure/maintenanceLock.ts:1-44` 已无 Application 导入；但 `expoSqlite.ts:3` 仍导入 App `localRecovery`（P2，历史） |
| homeSnapshot 承接首页/启动/生命周期查询 | **PASS** | `src/application/homeSnapshot.ts:9-46` 组合 persistence 查询；`useLocalSnapshot.ts:11-12` 只委托，不直接查库；`startupQueries.ts`/`appLifecycleQueries.ts` 分离 |
| usePhotoCapture 隔离 Persistence | **PASS** | `src/app/usePhotoCapture.ts:1-20` 只导入 Application/Infrastructure 适配器与类型，无 persistence 查询 |
| SettingsScreen 是否有不合理 Infrastructure 依赖 | **PASS** | `src/features/me/SettingsScreen.tsx:4-5` 只导入 config 与 Application 类型；无 Infrastructure |
| photoConsent 死链 | **PASS** | `grep -rn photoConsent/usePhotoConsent src __tests__ modules` 无结果 |
| foodRecognition 协议解析与业务校验分离 | **PASS（P3 观察）** | `src/infrastructure/deepseek/foodRecognition.ts:1-19` 负责 fence/JSON 解析；`src/domain/recognition/foodRecognition.ts` 负责 schema/营养校验；但 `summarizeRecognition` 仍留在 Infrastructure（P3） |
| Infrastructure 是否存在反向 Application 类型 | **部分 PASS** | 仅 `expoSqlite.ts:3` 反向到 App；无反向到 Application/Features 的运行时导入 |
| re-export/条件解析隐藏依赖 | **PASS（附条件）** | `features/meals/presentation.ts:7` 只 re-export Application；Metro 别名生产排除测试逻辑；`eas.json` development 配置有意保留内部/原型 |

---

## 3. B4 架构整改复核（逐项）

### 3.1 maintenanceLock

- `src/infrastructure/maintenanceLock.ts:1-44` 的全局状态只在 Infrastructure；Application 调用 `withLocalActivity`/`withMaintenance`/`withPhotoScan`。
- 但 `src/infrastructure/persistence/expoSqlite.ts:3` 仍导入 `../../app/localRecovery.ts` 的 `shareInitialization`。`localRecovery.ts` 同时包含 `shareInitialization`（纯初始化协调，第 7-13 行）和 `createLocalReader`（App 级读协调，第 28-79 行）。
- 因此：**maintenanceLock 本身已消除通过它产生的 Persistence→Application 反向依赖；但 Persistence 层整体仍有一个反向到 App 的导入，不能判定“Persistence 完全独立于 App”**。
- 历史：`git blame` 显示该导入由 `7062ee7`（native config isolation）引入，早于 B4；不是 B4 新回归，但仍是 P2 架构债。

### 3.2 homeSnapshot / 启动 / 生命周期

- `src/application/homeSnapshot.ts:9-11` 直接组合 `dashboardRepository`、`healthRepository`、`mealRepository`；`loadLocalSnapshot` 保持 `includePicker/includeKey` 跳过语义（第 34-49 行）。
- `src/app/useLocalSnapshot.ts:11-12` 只创建 `createLocalReader` 并调用 `loadLocalSnapshot`；App 层没有首页查询 SQL。
- `src/application/startupQueries.ts` 与 `src/application/appLifecycleQueries.ts` 分别承接启动快照与生命周期查询；`useAppBoot.ts` 调用 `prepareStartupState`/`recoverOnStartup`/`deferredStartupMaintenance`，顺序正确（DB open/migrate → resumeDataClear → recoverOnStartup → first screen → deferred maintenance）。
- 结论：**PASS**。App 层仍有 `PlanningState`/`MealListRow` 的 type-only 导入（`useLocalSnapshot.ts:7-8`），属于类型耦合，不构成运行时反依赖；如严格按四层可收敛为 Application 导出类型（P3 观察）。

### 3.3 usePhotoCapture

- `src/app/usePhotoCapture.ts` 不导入 `infrastructure/persistence`；照片提交、追加、重拍恢复均通过 Application 用例（`submitPhoto`、`appendMealPhoto`、`mealEditing`、`mealAppend`）。
- Android 相册通过 `androidPhotoTemp`（Infrastructure 适配器）与 `expo-image-picker`（非 Android 路径）；App 层使用 Infrastructure 适配器属于允许的 App→Infrastructure 平台胶水，不在 B4 “Features 不得依赖”的范围。
- 结论：**PASS**。

### 3.4 SettingsScreen

- `src/features/me/SettingsScreen.tsx:4-5` 只导入 `config/featureFlags` 与 `application/keySetup` 类型；其余是 UI/React Native。
- 没有 Infrastructure 直接依赖。结论：**PASS**。

### 3.5 photoConsent 死链

- `grep -rn "photoConsent\|usePhotoConsent\|photo_consent" src __tests__ modules` 无结果；`ed96615` 的清理已落地。结论：**PASS**。

### 3.6 foodRecognition 解析与业务校验

- `src/infrastructure/deepseek/foodRecognition.ts:5-19`：去代码围栏 + JSON.parse + 调用 `validateFoodRecognition`。
- `src/domain/recognition/foodRecognition.ts`：schema、字段范围、营养比例、列表长度等业务校验。
- 结论：解析（Infrastructure）与业务校验（Domain）已分离。**P3 观察**：`summarizeRecognition`（第 34-39 行）把 `jobState==='completed'`、`unreliable_image` 等业务/展示语义留在 Infrastructure，并由 `src/application/recognitionResult.ts:3` re-export；建议后续移到 Application/Domain，减少边界模糊。

### 3.7 Infrastructure 反向依赖

- 只发现 `expoSqlite.ts:3`（Persistence→App）。无 Infrastructure 反向导入 Application 或 Features 的运行时模块。
- 结论：**部分 PASS**；反向依赖见 P2-2。

### 3.8 生产入口与测试/诊断入口

- 生产样式 Release Bundle 不包含测试/诊断真实字符串（见 2.2）。
- B4-4 报告第 36 行曾记录“正式配置中可达 Features 到 App / Infrastructure 的直接边为 0”，第 119 行称生产 Features 已收敛到 Application/Domain/UI/Config。
- **但当前 C2-3-2c 的 `MealCameraScreen.tsx:1` 打破了该结论**：生产 Feature 直接导入 Infrastructure 照片适配器，并在第 82-93 行调用 `getAndroidPhotoTemp`/`savePictureRef`/`releaseAndroidPhoto`。`git blame` 显示该行由 `bbab42f` 引入，晚于 B4-4 `510be45`。
- 结论：**FAIL（P2 回归）**。B4-4 的原“0 边”结论不能按当前 HEAD 签字；需要修复或正式豁免，并补自动架构守卫测试。

---

## 4. C1 / C2 仓储与事务复核

### 4.1 C1 Retention

已复核 `src/infrastructure/persistence/retention.ts`：

- 候选查询（第 60-71 行）只选择：
  - `deleted_at` 超过保留期；
  - 不存在 `queued/processing/retry_wait` 在途任务；
  - 仍存在 `ai_jobs`/`food_items`/`meal_photos` 任一子行。
- 空墓碑因 `EXISTS` 条件不占批次名额；重复清理返回 `purged=0` 并推进节流时间（第 86-89 行）。
- 批次默认 50、7 天间隔、24 小时保留期；测试用 batch=2 验证 2、2、1 跨周期推进。
- 外键：`job_request_attempts`/`job_cost_consents` 对 `ai_jobs` `ON DELETE CASCADE`（`migrations.ts:135-150`）；`food_items` 的 `source_photo_id/source_job_id` 为 `RESTRICT`（第 164-165 行）。清理顺序先非 reserved 尝试、再 food_items、ai_jobs、meal_photos，符合约束。
- `reserved` 是本地额度预留，不是送达证明；候选排除 processing，最终任务删除时 reserved 尝试随 CASCADE 删除。C2-2 报告已明确该语义。

测试：
- `__tests__/meal-retention.test.ts:216-252` 覆盖 2/2/1 跨周期、历史空墓碑、仅照片元数据；
- 第 176-193 行覆盖在途任务保护；
- 第 254-267 行覆盖重复清理零结果；
- 还有 24 小时边界、批量回滚、立即重试等。

结论：**PASS**；无新的 P1/P2。50 条/7 天意味着超过 50 条的墓碑要跨周期处理，这是明确的节流设计，不是批次饥饿回归。

### 4.2 C2 AI 队列竞态

- `claimNextJob`（`mealRepository.ts:132-181`）在事务前执行 `validate`，事务内用 `state IN ('queued','retry_wait')`、授权、在线、Key 暂停、`next_attempt_at`、`m.deleted_at IS NULL`、`retiredReplaceJob` 过滤，`UPDATE ... changes=1` 原子领取。
- `reserveRequest`（第 256-269 行）扣减额度并创建 `reserved` 尝试；`releaseReservedRequest`（第 283-293 行）只把 `reserved` 转 `not_sent` 并退回一次，重复调用 changes=0 不重复退款。
- `startReservedMealRequest`（第 295-313 行）在写事务内复核 `j.state='processing'` 且餐食未删除，再调用 `start()`；删除事务与发送启动被同一 SQLite 写边界串行化。
- 晚到结果：`completeJob`（第 385-392 行起）要求 `row.state==='processing'` 且 `row.deleted_at===null`，否则丢弃；`failJob`（第 473-480 行）同样检查。`syncMealStatusFromJobs`（`mealStatusSync.ts`）只更新 `deleted_at IS NULL` 的餐食。
- 退款语义：
  - 发送前取消/配置变化：`releaseReservedRequest`/`markRequestNotSent`，已预留额度退回；
  - 发送后明确失败：`failJob` 标记尝试 failed，不退款；
  - 送达不确定：`markDeliveryUncertain` 保留扣额并转 `delivery_uncertain`，不自动重发；
  - 成功：`completeJob` 把 reserved 转 succeeded。
- 测试：`queue-cost-consent.test.ts` 覆盖领取复核、预留复核、删除后不能授权/领取、进程中断送达不确定、transport 阻止退款；`queue-credit-refund.test.ts` 覆盖只退一次、重复退款、送达不确定、未发送任务；`queue-authorization-audit.test.ts` 覆盖活动请求重建/冷启动/网络恢复。

结论：**PASS**；未发现新的删除/发送竞态或错误退款。遗留 P3：
- `claimNextJob` 查询未过滤 `p.status='local_saved'`（`mealRepository.ts:146-158`）；缺失照片的任务会被领取一次，由 `processJob` 的文件存在检查转为 `photo_missing`（`jobRunner.ts:188-190`），该错误不可重试；无数据错误，但多做一次领取。建议在查询加 `p.status='local_saved'`。
- `reserveRequest` 的 `validate` 在 `db.transaction` 内执行（第 258-259 行），可能持有 `BEGIN IMMEDIATE` 做 SecureStore/网络检查；`claimNextJob` 则明确把 validate 放在事务前（第 132-135 行）。无数据错误，但存在锁竞争/卡顿风险，详见 P3-1。

---

## 5. 隐私与数据保留审计

### 5.1 已关闭项

- `meals.user_description`：删餐事务 `cancelMealInTransaction`（`mealRepository.ts:525-543`）在同事务置 `NULL`；启动维护 `clearDeletedMealDescriptions`（`retention.ts:28-32`）清理所有历史墓碑。
- `task_description` / `raw_content_excerpt`：`clearMealTaskText`（`mealTaskPrivacy.ts:24-32`）在删餐事务和启动维护中对已删除餐食清 `result_json.task_description` 与 `raw_content_excerpt`；对损坏 JSON/non-object 置 NULL；对重复键递归 `json_remove`。
- 历史墓碑：`clearDeletedMealTaskText` 不受 7 天节流限制（`retention.ts:35-37`）；`deferredStartupMaintenance` 首屏后执行。
- 测试：
  - `__tests__/meal-task-privacy.test.ts:11-...` 覆盖删餐清理、保留状态/授权/尝试；
  - 第 74 行覆盖历史任务清理幂等；
  - 第 102/139 行覆盖两种事务顺序与并发顺序；
  - 第 118 行覆盖历史清理异常不泄露错误内容。
- 结论：**PASS（已删除数据）**。

### 5.2 活动餐食的文本保留（P3）

- 追加/纠正任务的 `task_description` 写入 `ai_jobs.result_json`（`mealRepository.ts:236`、第 840 行），活动餐食在任务完成后仍保留；`raw_content_excerpt` 在解析失败时保留（`jobRunner.ts:276,286,295`），活动餐食不清理。
- `MEAL_LIST_SELECT` 把 `result_json`/`raw_content_excerpt` 读入 `MealListRow`（`mealRepository.ts` 的列清单）；生产 UI 的 `recognitionFromRow` 只解析 `FoodRecognition`，不展示 `task_description`；`InternalDiagnosticsScreen` 展示 raw excerpt，但生产 Bundle 已排除真实内部诊断。
- 结论：**直接 DB 文本保留，不是 UI 泄漏**；若隐私策略要求任务终态后立即删除，需要补清理（P3-5）。当前测试只覆盖“删餐清理”，不覆盖“活动任务终态清理”。

### 5.3 语义回显与日志

- 结构化识别结果由 `validateFoodRecognition` 只做 schema/范围校验；`display_name`、`uncertainty_notes` 等是模型自由文本，**可能语义回显用户说明**（例如用户写“少油”，模型在 notes 中复述）。没有任何确定性过滤/测试能保证不回显。
- 判定：**UNVERIFIED 风险**，不是可直接证实的缺陷；若产品要求“绝不回显”，需要在 prompt/后处理/展示层增加策略，而不是仅靠 JSON schema。
- 日志：`logger`（`src/infrastructure/logging/logger.ts:34-48`）只接收结构化事件与字段，`redactSecrets` 只处理密钥；当前 `jobRunner` 的日志不传 `user_description`/`task_description`/`raw_content_excerpt`，`logger.warn('job.failed')` 不传 message。未发现当前调用点直接记录用户自由文本。
- 但 logger API 并未禁止未来调用方传入自由文本；`logsAreRedacted` 只覆盖路径/URI/文件名/secret。判定：**当前无证据泄露；API 级防线不足（P3-6 观察）**。

---

## 6. 照片完整生命周期审计

### 6.1 Camera

- `MealCameraScreen.tsx:82-93`：Android 走 `takePictureAsync({pictureRef:true})`，直接 `savePictureRef(ref)`；`finally ref.release()`；页面卸载/上下文变化时 `if (!mounted.current) return`，已保存 asset 在 `onCapture` 未接受时 `releaseAndroidPhoto`。
- `PhotoTempModule.kt:49-55` 的 `savePictureRef` 先由 Expo 解析 `SharedRef<Bitmap>`，再检查实际类名 `expo.modules.camera.PictureRef`；R8 `-keepnames` 保留类名。
- `PhotoTempStore.kt` 只写 `cache/photo-temp/<sessionId>/`，不写 Expo Camera 默认缓存；前一轮 C2-3-2c 真机验收已确认主图/缩略图进入正式目录、临时 session 只剩 `session.lock`。
- 结论：**PASS（链路/源码/前轮真机）**。真实照片内容质量/EXIF 方向仍 UNVERIFIED（用户说明全黑可能因镜头朝向桌面，不作为相机缺陷）。

### 6.2 Photo Picker

- `PhotoPickerContract.kt:14-27`：单选 `PickVisualMedia`，多选 `PickMultipleVisualMedia(limit)`，`setOrderedSelection(true)`；结果 `take(limit)`。
- `PhotoTempModule.kt:57-92`：ActivityContract 注册；`pendingPick` 以 request id 匹配；`pickImages` 校验 content URI、逐张 `importImage`，失败释放本批已导入；finally 清空 pending。
- `PhotoTempStore.kt:93-129`：直接 `resolver.openInputStream(content://)` 流式写入 `.part`，MIME 与实际文件头双重校验，40MB 上限；不经过 Expo ImagePicker `cache/ImagePicker`。
- 前轮真机：单选、取消、多选顺序、上限 3（提示“最多可选择 3 项”）、Activity 重建回传、无 Expo 缓存副本均 PASS。
- 未验证：ACTION_OPEN_DOCUMENT 回退、选择后 URI 权限撤销、同批部分失败的真实 UI 场景；判定 **UNVERIFIED**。

### 6.3 ImageManipulator

- `src/infrastructure/photos/imagePrep.ts:18-37`：`ImageManipulator.manipulate(fileUri, {maxWidth,maxHeight})` → `renderAsync()` → Android `saveImageRef(ref)`；不走 `saveAsync` 默认缓存；`finally` 同时 `ref.release()`/`ctx.release()`。
- `PhotoTempModule.kt:53-55` 的 `saveImageRef` 检查实际类名 `expo.modules.imagemanipulator.ImageRef`；`ImageRef.kt:7` 确认为 `SharedRef<Bitmap>`。
- `expoFileOps.ts:20-58`：主图/缩略图由 `renderJpeg` 输出，`promoteJpeg` 原子移入正式目录；质量/长边常量保持 2048/320/0.85/0.8。
- 结论：**PASS（源码/静态/前轮 Release harness）**。EXIF 方向未做专项真机像素验证，**UNVERIFIED**。

### 6.4 PhotoTempStore

- `.part → flush → fd.sync → rename`：`PhotoTempStore.kt:154-170`；rename 后检查目标非空再登记 `managedFiles`。
- 路径约束：`ensuredRoot`/`ensureSessionDir`/`ensureInsideSession`/`ensureInsideRoot`（第 471-519 行）检查 canonical parent/前缀；`promoteJpeg` 还校验正式目标 canonical 且不存在（第 228-247 行）。
- 会话锁：`initialize` 获取锁（第 62-69 行）；`recoverInternal` 通过 `tryLock` 判断活动/过期（第 345-450 行）；活动 session 跳过，过期 session 清理。
- release：同进程内 `managedFiles` + `releasedFileIds` 保证幂等；删除失败保留 managed 条目并可重试（第 249-288 行）；测试 `PhotoTempStoreTest`/JVM 覆盖重复释放、未知 ID、路径穿越、并发、删除失败。
- 正式/临时隔离：`promoteJpeg` 只写 `filesDir/photos`；`recoverInternal`/`cleanupSession` 只扫描 `cache/photo-temp`；Instrumentation `recoveryNeverTouchesDocumentPhotosOrUnrelatedCache` 验证。
- 结论：**PASS**，但存在 P3：
  - `releasedFileIds` 在生产进程内只增不清（第 44、285 行；仅 `shutdownForTests` 第 341 行清理），长期高照片量会话有内存增长风险；
  - rename 后未对目录做 fsync（第 168-170 行）；进程终止下 rename 原子性可用，但掉电持久性未验证；
  - `initialize` 先建目录再取锁，跨进程极小窗口内可能被 recovery 误判为无锁 session（未复现，待验证）。

### 6.5 临时/正式照片与孤儿

- `submitPhoto.ts:40`、`appendMealPhoto.ts:15` 以 `withLocalActivity(..., true)` 包裹照片写入，孤儿扫描 `withPhotoScan` 等待 `photoWrites`，避免“已落盘、未写库”被误删。
- `persistPhoto`（`photoStore.ts:96-119`）在受控路径只清理本次输出；失败删除正式输出；临时源由调用方/清理兜底。
- `clearData` 删除 `retake_operations`/food/ai/meal_photos/meals；文件清理通过 `data_clear_progress` 可重试，崩溃不重放数据库删除。
- 结论：**PASS**；启动恢复/孤儿扫描的隔离有源码与 Instrumentation 支撑。

---

## 7. 重拍一致性审计

### 7.1 事务与状态机

- `createMealWithPhotoAndJob`（`mealRepository.ts:60-108`）：新餐食、meal_photos、ai_jobs、可选 consent、`retake_operations` 全部在同一 SQLite 事务提交；`retake_operations` 以 `operation_id`（= client_op_id）、`new_meal_id UNIQUE`、status check、attempts、last_error 存储。
- `finishRetake`（`retakeRecovery.ts:8-47`）：
  1. 读 pending op；
  2. 校验新餐食/照片/Job 存在且未删除、照片 `local_saved`；
  3. 校验主图长度、缩略图非空、SHA-256；
  4. 校验旧餐食 `canDiscardForRetake`（单张正式照片、无当前有效食物、无 queued/processing/retry_wait）；
  5. 在同一事务内逻辑删除旧餐食并更新 op 为 completed；
  6. 提交后才删除旧照片文件；失败由孤儿扫描重试。
- 因此：
  - 新餐食与 pending 意图同事务：**PASS**；
  - 旧餐食不会在新照片验证前删除：**PASS**；
  - 新餐食记录/文件不完整时保留旧餐食：**PASS**（`replacement_records_missing` → failed；`replacement_files_incomplete` → pending）；
  - 旧餐食已删除但 completed 未更新：不存在可提交的中间状态；事务原子；外部删除时 old 查询为空 → completed；**PASS（设计原子性）**；
  - 重复启动：pending 才处理，completed/failed 不重复；**PASS**；
  - AIJob 重复：新 job 使用 `recognize_photo:photoId:promptVersion` 唯一键；`retake_operations` 唯一 new_meal_id；测试与正常重拍均只 1 个 job；**PASS**；
  - 外键误删重拍操作：`retake_operations` 无外键，不会被 meals 级联删除；`clearData` 显式删除；**PASS（有意不设 FK）**。
- 测试：`__tests__/retake-recovery.test.ts:13-49` 覆盖 atomic_retry/old_already_gone/missing_thumbnail/missing_replacement；第 51 行起用 v8 合成库验证迁移与中断事务（**合成库，不是真实旧库验收**）。前一轮 C2-3-2c 真机 A/B/D 与正常重拍已 PASS。

### 7.2 文件 IO 与 SQLite 边界

- `finishRetake` 在 `db.transaction`（第 12 行）内调用 `deps.files.size`/`sha256`（第 29-31 行），然后才删除旧餐食；提交后才删旧文件。
- 代码**没有假设文件 IO 与 SQLite 共同回滚**：文件检查是只读；检查失败 → status pending/failed；旧文件删除在提交后；删除失败由孤儿扫描重试。正确性上成立。
- 但文件哈希/大小检查位于 `BEGIN IMMEDIATE` 写事务内，慢 IO 会持有 DB 写锁；见 P3-2。

### 7.3 长期 pending

- `replacement_files_incomplete` 每次启动重试，`attempts` 递增，但没有上限/终态；`missing_thumbnail` 测试明确断言两次维护后仍 pending、旧餐食保留。若文件永久缺失，旧餐食会一直保留，op 永远 pending（P3-3）。这是“保留旧餐食、等待修复”的有意策略，不是数据丢失；但没有自动收敛出口。

---

## 8. 数据库迁移审计

### 8.1 Schema 与版本

- `migrations.ts` 版本 1-9 递增；无缺号。
- 唯一约束：`meals.client_op_id`、`meal_photos.relative_path`、`ai_jobs.idempotency_key`、`retake_operations.operation_id`/`new_meal_id`、`nutrition_plans.version`（部分索引）。
- 外键：
  - `meal_photos`/`ai_jobs`/`food_items` → `meals` `ON DELETE RESTRICT`；
  - `job_cost_consents`/`job_request_attempts` → `ai_jobs` `ON DELETE CASCADE`；
  - `food_items.source_photo_id/source_job_id` → `RESTRICT`；
  - `retake_operations` 无 FK（有意避免旧/新餐食删除时误级联，恢复逻辑处理缺失）。
- 索引：`idx_meals_statistics_date`、`idx_meal_photos_meal`、`idx_ai_jobs_runnable`、`idx_food_items_meal`、`idx_ai_jobs_meal_created`、`idx_ai_jobs_state_locked`、`idx_meals_captured`、`idx_consents_instance`、`idx_photos_meal_status`、`idx_ai_jobs_photo`、`idx_retake_recovery` 等。
- `migrate()` 对每个版本执行 `db.transaction`，`execAsync(m.sql)` + `INSERT schema_migrations` 同事务；失败回滚、raw close、`shareInitialization` 重置，启动可重试；重复迁移按 `MAX(version)` 跳过。

### 8.2 v8 → v9

- `migrations.ts:199-214` 创建 `retake_operations` 与 `idx_retake_recovery`；status CHECK、new_meal_id UNIQUE、new_meal_id<>old_meal_id、attempts>=0。
- `retake-recovery.test.ts:51-...` 用真实 v8 MIGRATIONS 生成 v8 库、插入餐食/照片/Job/授权，再模拟 v9 事务中断；重新打开后 `migrate` 到 9，`PRAGMA foreign_key_check` 无结果，照片/Job/授权保留。该测试覆盖迁移逻辑，但**数据库内容与数据是测试构造的**，不是真实用户旧库。
- 正式内测旧库原位升级：**UNVERIFIED**。正式包 `com.aihealth.mvp` 在本轮/前一轮均无 `files/SQLite`（从未初始化），且原包由用户主动删除；无经过核实的真实 v8 库副本。不得用上述 v8 合成测试冒充真实旧库验收。

### 8.3 启动顺序

- `bootstrap/composition.ts:createAppDeps` → `openHealthDatabase`（open + migrate）→ `useAppBoot`：`resumeDataClear` → `recoverOnStartup` → `prepareStartupState` → 首屏 → `deferredStartupMaintenance`（recoverRetakes、文本清理、保留清理、孤儿扫描）。
- 迁移先于维护/首屏；`shareInitialization` 复用同一初始化 Promise。结论：**PASS**。
- `schema_migrations` 表在 migrate 外单独 `CREATE TABLE IF NOT EXISTS`；迁移 DDL 在事务内；未发现顺序缺陷。

---

## 9. Android Release 与升级风险

### 9.1 ABI / 构建

- `android/gradle.properties:37`：`reactNativeArchitectures=armeabi-v7a,arm64-v8a,x86,x86_64`。
- 主工程 Release `android/app/build/outputs/apk/release/app-release.apk`：101MB，4 ABI；`classes.dex` 8,100,344 bytes；`assets/index.android.bundle` 2,247,112 bytes；`minifyEnabled=true`。
- 主工程 Debug：202MB，4 ABI。
- Instrumentation 测试 APK：`:ai-health-photo-temp:assembleDebugAndroidTest -PphotoTempTestArm64Only=true`，38MB，仅 arm64-v8a；该属性默认关闭，不影响正式 App。
- 结论：**PASS（构建策略）**；正式 App 仍是 4 ABI，ARM64-only 仅测试 APK。

### 9.2 R8 与 Expo Module

- `modules/photo-temp/android/consumer-rules.pro` 保留：
  - `-keepnames class expo.modules.camera.PictureRef`
  - `-keepnames class expo.modules.imagemanipulator.ImageRef`
- `mapping.txt`：`expo.modules.camera.PictureRef -> expo.modules.camera.PictureRef`；`expo.modules.imagemanipulator.ImageRef -> ...`；`expo.modules.phototemp.PhotoTempModule -> bc3`（类名混淆，模块名/方法字符串保留）。
- `classes.dex` 字符串含 `ExpoPhotoTemp`、`savePictureRef`、`saveImageRef`、`photo-temp`。
- 前一轮 C2-3-2c 已用 `applicationId=com.aihealth.mvp.dev` 的 R8 Release 测试包真机拍照保存成功，详情页显示“本机餐食照片”，无 `NoClassDef/UnsatisfiedLink/FATAL`。
- 结论：**PASS（同代码/同 R8 配置的隔离 Release harness）**；正式 `com.aihealth.mvp` R8 产物未做运行时，**UNVERIFIED**。

### 9.3 签名、包名、versionCode

- `android/app/build.gradle:92`：`applicationId com.aihealth.mvp`；第 95-96 行 `versionCode 6`、`versionName 0.2.1`。
- 第 108-116 行：`release` 使用 `signingConfig signingConfigs.debug`；release 产物 `output-metadata.json` 记录 `applicationId com.aihealth.mvp`、`versionCode 6`、`versionName 0.2.1`。
- `package.json:3-4`：`version 0.3.1`、`androidVersionCode 17`；`app.config.cjs` 把这些注入 EAS 配置；当前安装的 `com.aihealth.mvp` 为仓库重建 debug 替代包，`versionCode=17`/`versionName=0.3.1`/`DEBUGGABLE`。
- `eas.json` 只有 `development`、`preview`、`native-test`；**没有 production profile**。development 明确设置 `EXPO_PUBLIC_INTERNAL_BUILD=true`、`EXPO_PUBLIC_PHOTO_TEMP_PROTOTYPE=true`；preview/native-test 关闭 internal。
- 风险：
  - **P1 发布准备**：本地 release 用 debug keystore，当前正式替代包 debug 签名；未来 EAS 正式包若用另一签名，覆盖安装会 `INSTALL_FAILED_UPDATE_INCOMPATIBLE`，需要卸载（未来用户数据会丢失）；原正式签名不可得，无法验证连续性。
  - **P3 版本漂移**：本地 Gradle 6/0.2.1 vs package.json 17/0.3.1；本地 release APK 若覆盖当前 17 会降级失败。
  - **P3 Release 卫生**：Release `classes.dex` 仍包含 `expo.modules.devlauncher.DevLauncherPackage`/`DevMenuPackage` 类；Release 合并 Manifest 未注册 DevLauncher/DevMenu Activity（launchable-activity 为 `com.aihealth.mvp.MainActivity`）。这是包体/攻击面卫生问题，当前未发现导出入口。
- 未修改 EAS production profile；未重新构建正式 APK。

---

## 10. P0-P3 问题清单

### P0（数据损坏、丢失、越权、严重安全）：无

未发现可证实的 P0。原正式包删除为用户主动操作，按用户说明不作为事故；相机全黑可能为镜头朝向桌面，不作为相机缺陷。两者均未列入 P1/P0。

### P1-1 发布签名/升级身份未闭环（发布准备风险，不是运行时代码缺陷）

- 文件/行号：`android/app/build.gradle:95-96`（versionCode 6/0.2.1）、`:113-116`（release 使用 debug signingConfig）；`package.json:3-4`（0.3.1/17）；`eas.json`（无 production profile）；`android/app/build/outputs/apk/release/output-metadata.json`（6/0.2.1）；当前设备 `com.aihealth.mvp`（17/0.3.1，DEBUGGABLE）。
- 调用链：Gradle release 签名 → EAS 构建签名 → Android PackageManager 覆盖安装校验。当前正式替代包为 debug 签名；未来 EAS 正式包签名未知。
- 复现条件：用与当前 installed 不同的 keystore 构建 `com.aihealth.mvp`，覆盖安装当前 17 版本；或用本地 release v6 覆盖 17。预期 `INSTALL_FAILED_UPDATE_INCOMPATIBLE`/`INSTALL_FAILED_VERSION_DOWNGRADE`。
- 影响：无法原地升级；若必须卸载，未来用户数据（订单/餐食/Key 等）会丢失；正式验收不可通过。
- 测试：无（发布配置，非单测覆盖）。
- 历史：非 C2-3-2c 代码回归；属于发布配置/运维门槛。
- 建议：固定唯一签名身份；验证 EAS production credentials；统一 package.json/Gradle versionCode；为正式用户提供备份/迁移路径；不要用 debug keystore 作为正式签名。

### P2-1 生产 Feature → Infrastructure 回归（B4-4 结论被打破）

- 文件/行号：`src/features/meals/MealCameraScreen.tsx:1`；`:82-93` 调用 `getAndroidPhotoTemp`/`savePictureRef`/`releaseAndroidPhoto`。
- 调用链：`App.tsx` → `MealCameraScreen` → `androidPhotoTemp.ts` → `ExpoPhotoTemp`。B4-4 报告（`docs/reports/architecture-remediation-b4-4-final-implementation.md:36,119`）曾记录生产 Features→Infrastructure 直接边为 0；`git blame` 显示该 import 由 `bbab42f` 引入，晚于 B4-4 `510be45`。
- 复现条件：静态解析生产入口可达模块；或对 Release Bundle 检查 `MealCameraScreen` 的 import；当前生产 Bundle 包含该路径。B4-4 的 AST 扫描若在当前 HEAD 重跑，应出现 1 条生产 Features→Infrastructure 边。
- 影响：Feature 直接掌握原生临时照片/释放策略，绕过 App/Application 边界；B4-4 的“0 边”保证失效；后续替换照片实现、测试和权限策略容易分叉。无数据损坏。
- 测试：无自动架构守卫；B4-4 的 AST 扫描是报告/一次性验证，未纳入 `npm test`；现有照片测试在 hook/Application 层，不检测该跨层边。
- 历史：C2-3-2c 新回归。
- 建议：由 App 注入 `CameraPhotoPort`/`onCapture` 适配器，将 `getAndroidPhotoTemp`/`savePictureRef`/`release` 收口到 App 或 Application；Feature 只处理 UI/权限；补自动 AST/Bundle 架构守卫。

### P2-2 Persistence → App 反向依赖仍存在

- 文件/行号：`src/infrastructure/persistence/expoSqlite.ts:3` 导入 `../../app/localRecovery.ts`；`src/app/localRecovery.ts:7-13` `shareInitialization`、`:28-79` `createLocalReader`。
- 调用链：`openHealthDatabase` → `shareInitialization` → `openDatabaseAsync` + `migrate`。`localRecovery` 位于 App 层，且包含 App 级读协调逻辑，不是纯 Infrastructure 工具。
- 复现条件：静态依赖扫描；`git blame` 显示该导入由 `7062ee7` 引入（早于 B4，历史残留）。
- 影响：Persistence 与 App 层形成反向边，违反目标方向；增加循环/测试替身难度。无运行时数据损坏。
- 测试：无架构依赖测试；B4-4 的 AST 扫描未覆盖 Persistence→App 反向边（其结论只覆盖 Features→App/Infrastructure）。
- 历史：B4 前遗留；`maintenanceLock` 迁移并未消除所有 Persistence 反向依赖。
- 建议：把 `shareInitialization` 移到 `src/infrastructure/persistence/initialization.ts`（或由 composition 注入 opener）；`localRecovery.ts` 只保留 `createLocalReader`/`retryLocal`；补反向边依赖测试。

### P3-1 `reserveRequest` 在 SQLite 写事务内执行 SecureStore/网络校验

- 文件/行号：`src/infrastructure/persistence/mealRepository.ts:256-269`，validate 在第 259 行；调用方 `src/application/jobRunner.ts:213`。
- 调用链：`processJob` → `reserveRequest` → `db.transaction(BEGIN IMMEDIATE)` → validate（`deps.isOnline`、`keys.verifiedInstance`、`keys.load`）。
- 复现条件：队列发送前触发；`BEGIN IMMEDIATE` 持有期间 UI 读取同一串行 DB 连接；Keystore/网络读慢时 UI 查询排在其后。
- 影响：锁竞争/卡顿风险；无数据错误。`claimNextJob` 明确把 validate 放事务前（第 132-135 行），此处不一致。
- 测试：`queue-cost-consent.test.ts:270` 覆盖“预留同样复核”的 correctness，不测延迟/锁时长。
- 历史：C2-1 设计的一部分，非本轮新代码。
- 建议：validate 移到事务前；事务内只做便宜 `key_instance_id`/online 布尔/任务状态复核；或测量并接受最长阻塞。

### P3-2 `finishRetake` 在 SQLite 写事务内做文件大小/SHA-256

- 文件/行号：`src/application/retakeRecovery.ts:12-33`；文件 IO 第 29-31 行；旧餐食删除第 37 行；状态更新第 45 行。
- 调用链：`deferredStartupMaintenance` → `recoverRetakes` → `finishRetake` → `db.transaction(BEGIN IMMEDIATE)` → `files.size`/`sha256` → 旧删除/状态更新。
- 复现条件：存在 pending retake 且新照片较大/存储慢；启动维护持有写锁做哈希。
- 影响：启动维护/队列/UI 感知延迟；文件 IO 本身不能回滚，但代码没有假设共同回滚（失败 → pending/failed；旧文件删除在提交后），**无数据损坏**。
- 测试：`retake-recovery.test.ts` 覆盖 correctness/原子回滚；无延迟测试。
- 历史：C2-3-2c 实现。
- 建议：事务外先读/hash，再事务内复核 DB/所有权；或把文件检查限制在事务外并用 maintenance lock 防并发；若保留，记录锁持有上限。

### P3-3 `releasedFileIds` 生产进程内只增不清

- 文件/行号：`PhotoTempStore.kt:44`（`mutableSetOf`）、`:274/285`（add）、`:336-342`（仅测试 `shutdownForTests` clear）。
- 调用链：每次 `release`/promote 后的输出释放都会 add；生产没有 session 轮换清理。
- 复现条件：同一进程长时间拍摄/导入/处理大量照片。
- 影响：内存随文件数量增长；UUID+Set 开销，万级照片约 MB 级；无数据错误。
- 测试：无增长测试；现有测试只验证幂等语义。
- 历史：`b802b82` 幂等修复的配套 tombstone。
- 建议：改为有界 LRU/TTL，或按 session 清理，或只在最近 N 个 fileId 上保留幂等 tombstone；补长期会话测试。

### P3-4 `replacement_files_incomplete` 永久 pending

- 文件/行号：`src/application/retakeRecovery.ts:29-33`；`recoverRetakes` 第 65-73 行每次启动重试所有 pending；`attempts` 无上限。
- 复现条件：新餐食记录存在但主图/缩略图永久缺失；`missing_thumbnail` 测试明确两次维护后仍 pending、旧餐食保留。
- 影响：旧餐食长期保留、op 永久 pending、启动维护重复做哈希；用户可能看到两条记录；无数据丢失。
- 测试：`retake-recovery.test.ts` 覆盖该场景并期望 pending；属于有意“保留旧数据等待修复”。
- 历史：C2-3-2c 设计。
- 建议：设置最大 attempts 或“永久不完整”终态，保留诊断；提供手动修复/放弃入口；或明确产品接受永久 pending。

### P3-5 活动餐食的 task_description/raw_content_excerpt 终态保留

- 文件/行号：`mealRepository.ts:236/840`（task_description 写入 result_json）；`mealTaskPrivacy.ts:24-32` 只清 `deleted_at` 餐食；`jobRunner.ts:276/286/295` 写 raw excerpt。
- 复现条件：追加/纠正任务完成或失败后不删餐；`result_json.task_description`/`raw_content_excerpt` 仍在 DB；生产 UI 不展示，内部诊断可展示。
- 影响：隐私保留；不属于直接 UI 泄漏；语义回显风险见 5.3。
- 测试：`meal-task-privacy.test.ts` 只覆盖删餐/历史清理，不覆盖活动任务终态清理。
- 历史：C2-3 隐私策略选择“删餐清理”。
- 建议：明确保留期限；任务终态后清除不再需要的 task_description；raw excerpt 设置保留上限；若产品要求零回显，增加 post-filter。

### P3-6 `summarizeRecognition` 业务/展示语义仍在 Infrastructure

- 文件/行号：`src/infrastructure/deepseek/foodRecognition.ts:34-39`；`src/application/recognitionResult.ts:3` re-export。
- 影响：Infrastructure 同时承担协议解析与“completed/unreliable_image/quality”业务摘要，边界模糊；无数据错误。
- 测试：识别相关 Node 测试覆盖；无 Architecture 测试。
- 历史：W1-01 既有设计，非本轮回归。
- 建议：将 `RecognitionSummary`/`summarizeRecognition` 移到 Application 或 Domain，Infrastructure 只保留 parse/validate。

### P3-7 Release 卫生：dev-client 类与版本漂移

- 文件/行号：`app.json:31-33` 注册 `expo-dev-client`；`android/app/build/outputs/apk/release/app-release.apk` 的 `classes.dex` 含 `expo.modules.devlauncher.DevLauncherPackage`/`DevMenuPackage`；`android/app/build/intermediates/merged_manifests/release/processReleaseManifest/AndroidManifest.xml` 未注册其 Activity；`android/app/build.gradle:95-96` 6/0.2.1 vs `package.json:3-4` 17/0.3.1。
- 影响：Release 包体/攻击面卫生；本地 release 覆盖安装版本降级；正式 EAS 配置无 production profile，签名/升级风险见 P1-1。
- 测试：无 release 配置测试。
- 历史：开发客户端依赖配置。
- 建议：正式 production 构建移除 expo-dev-client 或确认其不可达；统一版本源；显式 production profile。

### P3-8 无自动架构守卫/覆盖率数字

- 文件/行号：`package.json` scripts 无 coverage/architecture task；`scripts/` 仅 `export-preview-source.py`/`scan-secrets.js`；无 `__tests__` 架构测试。
- 影响：B4-4 的“0 边”结论无法自动回归；P2-1 正是由此漏掉；覆盖率无数字，只有关键路径测试清单。
- 测试：`npm test` 517 + Jest 284，但不覆盖架构边；无 `jest --coverage` 配置。
- 历史：B4-4 的一次性 AST 报告。
- 建议：将 B4-4 AST/Bundle 检查纳入 `npm run verify` 或独立 `npm run audit:architecture`；补 coverage 配置与阈值（至少关键 Application/Persistence 文件）。

---

## 11. 已关闭问题

| 已关闭项 | 证据 |
| --- | --- |
| C1 空墓碑批次饥饿 | `retention.ts:60-71` 的 EXISTS 过滤；`meal-retention.test.ts:216-252` |
| C1 50 批跨周期推进 | `BATCH=50`；测试 batch=2 的 2/2/1 |
| C1 在途任务保护 | `retention.ts:63`；`meal-retention.test.ts:176-193` |
| C1 reserved/外键级联 | `migrations.ts:135-150`；C2-2 报告与测试 |
| C2 删除/发送竞态 | `startReservedMealRequest` 同事务复核；C2-1 报告与测试 |
| C2 晚到结果丢弃 | `completeJob`/`failJob` 的 processing + deleted_at 守卫 |
| C2 退款语义 | `releaseReservedRequest` only reserved；`queue-credit-refund.test.ts` |
| C2 送达不确定 | `markDeliveryUncertain` 保留扣额、不自动重发；测试 |
| C2-3 user_description | `cancelMealInTransaction:527`；`clearDeletedMealDescriptions` |
| C2-3 task_description/raw excerpt（删餐） | `clearMealTaskText`；`meal-task-privacy.test.ts` |
| C2-3 损坏 JSON/重复键 | `CLEAN_RESULT` 递归 json_remove；测试 |
| C2-3 历史墓碑清理 | `clearDeletedMealTaskText` 独立于节流；测试 |
| C2-3-2 Camera PictureRef | `MealCameraScreen.tsx:82-93`；前轮真机 |
| C2-3-2 Picker 无 Expo 缓存 | `PhotoTempModule.kt:57-92`；前轮真机/无 cache/ImagePicker |
| C2-3-2 ImageManipulator ImageRef | `imagePrep.ts:18-37`；`PhotoTempModule.kt:53-55`；R8 keepnames |
| C2-3-2 PhotoTempStore 原子写/路径/锁/恢复 | `PhotoTempStore.kt:154-170/471-519/345-424`；JVM/Instrumentation |
| C2-3-2 release 幂等 | `PhotoTempStore.kt:249-288`；`b802b82`；JVM/Instrumentation |
| 重拍新餐食+pending 同事务 | `mealRepository.ts:60-108`；`retake-recovery.test.ts` |
| 重拍旧记录延迟删除 | `retakeRecovery.ts:17-45`；正常重拍与前轮真机 |
| 重拍重复 AIJob | `recognize_photo:photoId:promptVersion` 唯一；测试 |
| ARM64 测试包 | `build.gradle` 属性；38MB/arm64；前轮 21 项 |
| R8 静态保留 | `consumer-rules.pro`；mapping；Release dex 字符串 |
| B4 maintenanceLock 迁移 | `src/infrastructure/maintenanceLock.ts:1-44`；Application 调用 |
| B4 homeSnapshot / usePhotoCapture / SettingsScreen / photoConsent | 见第 3 节；grep/import 证据 |
| B4 生产测试入口隔离 | `metro.config.js:5-20`；Release Bundle 专属字符串 0 |

---

## 12. 尚未验证项目（UNVERIFIED）

1. **真实正式内测旧库 v8→v9 原位升级**：无经过核实的真实旧库副本；正式包从未初始化 SQLite，且原包由用户主动删除。`retake-recovery.test.ts:51` 是合成 v8 库，不可冒充真实用户数据库。
2. **真实场景照片质量/EXIF 方向**：前轮真机照片像素全黑；用户说明可能因镜头朝向桌面，不判相机缺陷；仍需正常场景 + EXIF 旋转专项验证。
3. **ACTION_OPEN_DOCUMENT 回退**：设备有系统 Photo Picker，未触发回退。
4. **URI 权限撤销**：未构造“选择后、导入前权限被撤销”的真实场景；Instrumentation 只覆盖缺失/不可读/MIME/超限。
5. **批次部分失败**：未构造同一批一张成功、一张真实失败的系统 UI 场景。
6. **正式 `com.aihealth.mvp` R8 产物运行时**：R8 运行时在 `applicationId=com.aihealth.mvp.dev` 的隔离 Release 包；正式包当前为 debug 替代包。
7. **EAS production profile/签名/更新兼容性**：`eas.json` 无 production；原正式签名不可得；无法验证覆盖升级。
8. **覆盖率数字**：无 `--coverage` 配置/脚本，只有关键路径测试清单。
9. **跨进程 release 幂等**：`releasedFileIds` 进程内有效；进程重启后未知 ID 返回 `unknown_file_id`，调用方按已移除处理；无持久化 tombstone。
10. **PhotoTempStore 跨进程 initialize/recovery 极小窗口**：目录创建后、锁获取前被另一进程扫描的竞态未复现，待验证。

---

## 13. 是否建议进入 D 轮最终架构审核

**有条件建议进入。**

条件：
1. 修复 **P2-1**（`MealCameraScreen` 生产 Feature→Infrastructure 回归）或由架构负责人正式书面豁免，并记录替代方案；
2. 修复 **P2-2**（`expoSqlite` Persistence→App 反向依赖）或将 `shareInitialization` 明确归类为 Infrastructure 工具；
3. 将 B4-4 的 AST/Bundle 架构扫描纳入 `npm run verify`，避免“0 边”结论再次失真；
4. 对 P3-1/P3-2 的锁持有做一次测量或明确接受；
5. 在 D 轮报告中明确 C 轮遗留的 UNVERIFIED 项。

当前没有 P0/P1 **代码**缺陷；D 轮可以聚焦架构边界、发布配置和真实数据升级；但不能把当前 B4-4 “生产 0 边”结论原样带入。

---

## 14. 是否建议进入正式产品验收

**不建议进入正式产品验收（当前发布准备度不通过）。**

必须先闭环：
1. **P1-1 签名/升级身份**：统一正式签名、EAS production profile、versionCode；验证覆盖安装；制定数据备份/迁移方案。
2. **真实正式旧库 v8→v9 原位升级**：获取经过核实的真实旧库副本（或正式书面接受 UNVERIFIED）。
3. **真实场景照片质量**：正常场景拍照、EXIF 方向、尺寸/质量保持；不能以黑帧验收。
4. **Picker 异常**：ACTION_OPEN_DOCUMENT 回退、URI 权限失效、批次部分失败。
5. **正式 R8 产物**：在 `com.aihealth.mvp` 正式 Release APK 上验证 ExpoPhotoTemp/PictureRef/ImageRef/释放。
6. **P3-3/P3-4/P3-5** 的长期运行/隐私策略明确接受或修复。

---

## 15. 最终结论

- **C 轮架构质量：有条件通过。**
  - 核心分层、C1/C2 事务、C2-3 隐私、照片生命周期、重拍一致性均有源码/测试/真机证据；
  - 但 B4-4 的生产 Features→Infrastructure “0 边”结论已被 C2-3-2c 的 `MealCameraScreen` 打破（P2-1），且 Persistence→App 反向依赖仍在（P2-2）；修复/豁免前不能按 B4-4 原结论签字。
- **正式发布准备度：不通过。**
  - 签名/升级身份、真实旧库迁移、真实照片质量、Picker 异常分支、正式 R8 产物均未闭环；这些是发布门槛，不是可选优化。
- **P0：0；P1：1（发布准备）；P2：2；P3：8。**

---

## 16. 交付状态

- 报告：`docs/reports/architecture-remediation-c-final-audit.md`（未跟踪）。
- 未创建 Git 提交；未修改生产代码、测试代码、配置。
- 未执行 `git reset`/`git clean`/`checkout` 覆盖；未清理既有未跟踪文件。
- `health-ai-app/assets/moonlight-background.png` 的删除保持原状。
- 本轮只读验证：
  - `npm run verify`：PASS（TypeScript、ESLint 0 error/1 warning、Node 517、Jest 31 suites/284、密钥扫描 397 files、`git diff --check`）；
  - 历史/前轮证据：Kotlin JVM 7/0、Instrumentation 21/0、A/B/C 恢复 3/3（HEAD 未变）。
- 未重新构建正式 APK；未操作正式用户数据；未做破坏性数据库测试。
