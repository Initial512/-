# 架构整改与验收历史

合并日期：2026-11-10。收录 B4、C、D 阶段的实施、审计、真机验收及生命周期补充验证记录。项目历史摘要提供精简导览。

本册保留原报告正文、结论和证据范围；只调整标题层级，并把报告间的 Markdown 链接改为本册锚点。历史测试结果只代表各自报告日期和基线，当前产品版本及发布状态以 [产品基线](PRODUCT_BASELINE.md) 与 [APK 索引](ANDROID_APK_INDEX.md) 为准。

## 收录报告

- [B4-3 实施报告：usePhotoCapture Persistence 依赖收敛](#report-architecture-remediation-b4-3-implementation) — `architecture-remediation-b4-3-implementation.md`
- [C-Final：AI 健康管理 App 最终架构与数据安全审计](#report-architecture-remediation-c-final-audit) — `architecture-remediation-c-final-audit.md`
- [C2-3-2c Android 照片生命周期实施与验收](#report-architecture-remediation-c2-3-2c-final-implementation) — `architecture-remediation-c2-3-2c-final-implementation.md`
- [C2-3-2c 最终真机验收报告](#report-architecture-remediation-c2-3-2c-final-acceptance) — `architecture-remediation-c2-3-2c-final-acceptance.md`
- [D0 架构准入整改与自动守卫](#report-architecture-remediation-d0-implementation) — `architecture-remediation-d0-implementation.md`
- [D0.1 AST 架构守卫传递依赖检测](#report-architecture-remediation-d0-1-implementation) — `architecture-remediation-d0-1-implementation.md`
- [D-Final AI 健康管理 App 最终架构审核](#report-architecture-remediation-d-final-audit) — `architecture-remediation-d-final-audit.md`
- [保存卸载后队列恢复补充验证](#report-refactor-lifecycle-integration) — `refactor-lifecycle-integration.md`

---

<a id="report-architecture-remediation-b4-3-implementation"></a>
## B4-3 实施报告：usePhotoCapture Persistence 依赖收敛

<a id="report-architecture-remediation-b4-3-implementation-b4-3-实施报告-usephotocapture-persistence-依赖收敛"></a>

- **日期**：2026-11-06
- **基线**：`master` / `6081d09eb207395d0d267bf49dec8aa3c61523ec`
- **提交标题**：`refactor(architecture): isolate photo capture persistence access`
- **范围**：仅将 `usePhotoCapture` 的餐食读取、餐次写入和重拍删除条件查询迁入现有 Application 用例；未改数据库、事务、照片规则或队列实现。

<a id="report-architecture-remediation-b4-3-implementation-1-基线与工作区保护"></a>
### 1. 基线与工作区保护

- `master` 和 HEAD 均符合预期，`6081d09` 属于当前提交历史。
- Git 根目录是仓库顶层；npm package 位于 `health-ai-app/`。从 package 目录执行的基线 `npm run verify` 成功。
- 基线：Node 472、Jest 279、Skip 0；TypeScript 通过；密钥扫描通过。
- ESLint 有 0 error、1 条既有 warning：`__tests__/ui/records-injection.test.tsx:2` 的 `screen` 未使用。
- 所有执行前已有的未跟踪文件均保留，未暂存或纳入本轮提交。

<a id="report-architecture-remediation-b4-3-implementation-2-变更文件"></a>
### 2. 变更文件

| 文件 | 变更 |
| --- | --- |
| `health-ai-app/src/app/usePhotoCapture.ts` | 移除 Persistence import；通过 `createMealEditing` 读取重拍记录、设置餐次和查询能否删除旧记录。 |
| `health-ai-app/src/application/mealEditing.ts` | 扩展既有用例，增加 `readRecord` 与 `canDiscardForRetake`，并复用 `readRecord` 实现既有 `readRecordView`。 |
| `health-ai-app/__tests__/meal-editing.test.tsx` | 新增 3 个真实 SQLite 测试：重拍读取与缺失记录、删除条件查询、读取错误传播。 |
| `docs/reports/architecture-remediation-b4-3-implementation.md` | 本实施报告。 |

没有新增 Repository Port、Factory、Adapter 或新用例；没有修改 Schema、SQL、事务、`jobRunner`、Key、网络请求或 MealRoute。

<a id="report-architecture-remediation-b4-3-implementation-3-调用链"></a>
### 3. 调用链

```text
usePhotoCapture
  └─ useMemo(createMealEditing({ db, now, tzOffsetMin }))
       ├─ retake 展示读取 / 保存时读取
       │    └─ editing.readRecord(mealId)
       │         └─ findMealRecord(db, mealId)
       ├─ 沿用旧餐次
       │    └─ editing.updateType({ mealId, slot })
       │         └─ setMealType(db, mealId, slot, now())
       └─ 判断旧记录是否可软删除
            └─ editing.canDiscardForRetake(mealId)
                 └─ canDiscardForRetake(db, mealId)
```

新记录仍由原有 `submitPhoto` 保存；条件满足后仍由原有 `deleteMeal` 软删除旧记录。Application 方法只是将已存在的查询/更新能力归入现有用例，没有复制业务规则。

<a id="report-architecture-remediation-b4-3-implementation-4-生命周期和业务语义复核"></a>
### 4. 生命周期和业务语义复核

Hook 的异步编排与边界未重写。diff 仅替换 Persistence 调用点及其所属依赖；以下逻辑保持原样：

- `generation` 与 `isLive` 检查、`submissionLock` / `pickerLock`。
- 照片会话、capture → acceptPhoto → save 顺序、相册迟到回调的会话校验。
- 保存中卸载后的本地持久化行为、清理与错误处理。
- 重拍先读取旧记录，再按原日期/时间和可选餐次保存新记录；设置餐次失败时保留旧记录；旧记录仅在原条件成立时软删除。
- 自动追加授权、授权成功后的刷新 / `bumpDetailEpoch` / `runQueue` 调度时机。

记录不存在仍返回 `null`、不应用重拍日期/餐次；`canDiscardForRetake` 对不存在记录返回 `false`。读取错误沿原 Promise 传播，由 Hook 既有 catch 分支处理；预览标签读取仍吞掉错误。

<a id="report-architecture-remediation-b4-3-implementation-5-架构验收"></a>
### 5. 架构验收

- `usePhotoCapture.ts` 不再 import `infrastructure/persistence`，也不再直接调用 Repository 函数。
- Application 未发现 React、React Native 或 Expo import。
- Infrastructure 到 Application 的搜索只发现 `nativeConfig.ts` 对 `recoveryCoordinator.ts` 的 `import type`，没有运行时反向依赖；无 Application / Persistence 运行时循环。
- 没有新增空壳包装：新增方法均直接承接对应 Repository 查询，`updateType` 复用原有更新规则。

<a id="report-architecture-remediation-b4-3-implementation-6-测试和验证"></a>
### 6. 测试和验证

完整运行 `cd health-ai-app && npm run verify`：

| 检查 | 结果 |
| --- | --- |
| TypeScript | 通过 |
| ESLint | 0 error；同基线 1 条未使用 `screen` warning |
| Node | 472 passed / 0 failed / 0 skipped |
| Jest | 31 suites；282 passed / 0 failed（基线 279，本轮新增 3） |
| 密钥扫描 | 扫描 653 个文件，未发现疑似真实 DeepSeek Key |
| `git diff --check` | 通过 |
| `npm run verify` | exit 0 |

现有 UI 覆盖继续通过，包括正常拍照保存、餐次和历史日期沿用、旧记录不可删除时保留、相册迟到回调 / 关闭后旧相机回调防护、重复捕获与重复识别锁、保存中卸载、自动追加授权和队列调度。完整套件没有删除或弱化既有断言。

<a id="report-architecture-remediation-b4-3-implementation-7-回滚"></a>
### 7. 回滚

```bash
git revert <B4-3 提交 SHA>
```

本轮无 Schema 或数据格式变更；回滚该提交即可恢复 Hook 的原有 Persistence 调用及对应 Application / 测试扩展。

---

<a id="report-architecture-remediation-c-final-audit"></a>
## C-Final：AI 健康管理 App 最终架构与数据安全审计

<a id="report-architecture-remediation-c-final-audit-c-final-ai-健康管理-app-最终架构与数据安全审计"></a>

日期：2026-11-07（Asia/Shanghai）
分支：`spike/c2-3-2b2-android-camera`
HEAD：`bbab42f`（`feat(android): unify controlled photo lifecycle and retake recovery`）
性质：只读审计。未修改生产代码、测试代码或配置；未创建提交；本报告保持未跟踪。

---

<a id="report-architecture-remediation-c-final-audit-0-执行摘要"></a>
### 0. 执行摘要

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

<a id="report-architecture-remediation-c-final-audit-1-工作区与历史核查"></a>
### 1. 工作区与历史核查

<a id="report-architecture-remediation-c-final-audit-1-1-git-基线"></a>
#### 1.1 Git 基线

- 当前分支：`spike/c2-3-2b2-android-camera`。
- 当前 HEAD：`bbab42f`。
- `master`：`ccf5b22`；实验分支比 master 多 4 个提交（`0b88e91`、`b802b82`、`8590f9e`、`bbab42f`）。
- 工作区：
  - 已跟踪改动仅 `health-ai-app/assets/moonlight-background.png` 的删除（`D`），未恢复、未提交。
  - 其余为既有未跟踪报告与 `.workbuddy` 记忆文件；未清理、未覆盖。
  - 另有本轮之前创建的临时 worktree `/tmp/c232c-reltree`（bbab42f，detached），不属主工作区，未纳入生产改动；按只读纪律未清理。
- 未跟踪的 `docs/reports/*.md` 全部保留。本报告新增后仍为未跟踪。

<a id="report-architecture-remediation-c-final-audit-1-2-已知提交存在性"></a>
#### 1.2 已知提交存在性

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

<a id="report-architecture-remediation-c-final-audit-2-当前架构总览"></a>
### 2. 当前架构总览

<a id="report-architecture-remediation-c-final-audit-2-1-分层与真实依赖方向"></a>
#### 2.1 分层与真实依赖方向

目标方向：`App → Application → Infrastructure → Persistence`；Features 不应直接依赖 App 或 Infrastructure。

当前实际：
- **App → Application**：主路径成立（`useAppBoot`、`usePhotoCapture`、`useLocalSnapshot`、`useMealDetail` 等调用 Application）。
- **Application → Infrastructure/Persistence**：大量直接调用，例如 `src/application/homeSnapshot.ts:9-11`、`mealDetail.ts`、`retakeRecovery.ts`。这是项目既有约定；B4-4 报告也承认“Application 与 Infrastructure 之间仍使用现有具体实现”。若严格执行四层，这是 P3 架构债，但不是本轮回归。
- **Infrastructure → App**：`src/infrastructure/persistence/expoSqlite.ts:3` 直接导入 `../../app/localRecovery.ts`，仍是反向依赖（P2，历史残留）。
- **Features → Application**：大多数生产 Features 已收敛到 Application 类型/用例（`recordsDataController.ts:2`、`useRecordsData.ts:2`、`health/*`、`me/*`、`meals/presentation.ts:3-4` 等）。
- **Features → Infrastructure**：生产路径仍有一处直接边：`src/features/meals/MealCameraScreen.tsx:1` 导入 `androidPhotoTemp.ts`。这是 C2-3-2c 引入的 B4 回归（P2）。
- **测试/诊断入口**：`src/features/internal/InternalDiagnosticsScreen.tsx` 与 `src/features/nativeTest/NativeTestScreen.tsx` 仍直接导入 Infrastructure；它们由 Metro 别名在生产/预览/隔离构建中替换为空桩。生产 Bundle 不含其真实逻辑（见 2.3）。

<a id="report-architecture-remediation-c-final-audit-2-2-metro-与生产-bundle-证据"></a>
#### 2.2 Metro 与生产 Bundle 证据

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

<a id="report-architecture-remediation-c-final-audit-2-3-b4-复核结论表"></a>
#### 2.3 B4 复核结论表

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

<a id="report-architecture-remediation-c-final-audit-3-b4-架构整改复核-逐项"></a>
### 3. B4 架构整改复核（逐项）

<a id="report-architecture-remediation-c-final-audit-3-1-maintenancelock"></a>
#### 3.1 maintenanceLock

- `src/infrastructure/maintenanceLock.ts:1-44` 的全局状态只在 Infrastructure；Application 调用 `withLocalActivity`/`withMaintenance`/`withPhotoScan`。
- 但 `src/infrastructure/persistence/expoSqlite.ts:3` 仍导入 `../../app/localRecovery.ts` 的 `shareInitialization`。`localRecovery.ts` 同时包含 `shareInitialization`（纯初始化协调，第 7-13 行）和 `createLocalReader`（App 级读协调，第 28-79 行）。
- 因此：**maintenanceLock 本身已消除通过它产生的 Persistence→Application 反向依赖；但 Persistence 层整体仍有一个反向到 App 的导入，不能判定“Persistence 完全独立于 App”**。
- 历史：`git blame` 显示该导入由 `7062ee7`（native config isolation）引入，早于 B4；不是 B4 新回归，但仍是 P2 架构债。

<a id="report-architecture-remediation-c-final-audit-3-2-homesnapshot-启动-生命周期"></a>
#### 3.2 homeSnapshot / 启动 / 生命周期

- `src/application/homeSnapshot.ts:9-11` 直接组合 `dashboardRepository`、`healthRepository`、`mealRepository`；`loadLocalSnapshot` 保持 `includePicker/includeKey` 跳过语义（第 34-49 行）。
- `src/app/useLocalSnapshot.ts:11-12` 只创建 `createLocalReader` 并调用 `loadLocalSnapshot`；App 层没有首页查询 SQL。
- `src/application/startupQueries.ts` 与 `src/application/appLifecycleQueries.ts` 分别承接启动快照与生命周期查询；`useAppBoot.ts` 调用 `prepareStartupState`/`recoverOnStartup`/`deferredStartupMaintenance`，顺序正确（DB open/migrate → resumeDataClear → recoverOnStartup → first screen → deferred maintenance）。
- 结论：**PASS**。App 层仍有 `PlanningState`/`MealListRow` 的 type-only 导入（`useLocalSnapshot.ts:7-8`），属于类型耦合，不构成运行时反依赖；如严格按四层可收敛为 Application 导出类型（P3 观察）。

<a id="report-architecture-remediation-c-final-audit-3-3-usephotocapture"></a>
#### 3.3 usePhotoCapture

- `src/app/usePhotoCapture.ts` 不导入 `infrastructure/persistence`；照片提交、追加、重拍恢复均通过 Application 用例（`submitPhoto`、`appendMealPhoto`、`mealEditing`、`mealAppend`）。
- Android 相册通过 `androidPhotoTemp`（Infrastructure 适配器）与 `expo-image-picker`（非 Android 路径）；App 层使用 Infrastructure 适配器属于允许的 App→Infrastructure 平台胶水，不在 B4 “Features 不得依赖”的范围。
- 结论：**PASS**。

<a id="report-architecture-remediation-c-final-audit-3-4-settingsscreen"></a>
#### 3.4 SettingsScreen

- `src/features/me/SettingsScreen.tsx:4-5` 只导入 `config/featureFlags` 与 `application/keySetup` 类型；其余是 UI/React Native。
- 没有 Infrastructure 直接依赖。结论：**PASS**。

<a id="report-architecture-remediation-c-final-audit-3-5-photoconsent-死链"></a>
#### 3.5 photoConsent 死链

- `grep -rn "photoConsent\|usePhotoConsent\|photo_consent" src __tests__ modules` 无结果；`ed96615` 的清理已落地。结论：**PASS**。

<a id="report-architecture-remediation-c-final-audit-3-6-foodrecognition-解析与业务校验"></a>
#### 3.6 foodRecognition 解析与业务校验

- `src/infrastructure/deepseek/foodRecognition.ts:5-19`：去代码围栏 + JSON.parse + 调用 `validateFoodRecognition`。
- `src/domain/recognition/foodRecognition.ts`：schema、字段范围、营养比例、列表长度等业务校验。
- 结论：解析（Infrastructure）与业务校验（Domain）已分离。**P3 观察**：`summarizeRecognition`（第 34-39 行）把 `jobState==='completed'`、`unreliable_image` 等业务/展示语义留在 Infrastructure，并由 `src/application/recognitionResult.ts:3` re-export；建议后续移到 Application/Domain，减少边界模糊。

<a id="report-architecture-remediation-c-final-audit-3-7-infrastructure-反向依赖"></a>
#### 3.7 Infrastructure 反向依赖

- 只发现 `expoSqlite.ts:3`（Persistence→App）。无 Infrastructure 反向导入 Application 或 Features 的运行时模块。
- 结论：**部分 PASS**；反向依赖见 P2-2。

<a id="report-architecture-remediation-c-final-audit-3-8-生产入口与测试-诊断入口"></a>
#### 3.8 生产入口与测试/诊断入口

- 生产样式 Release Bundle 不包含测试/诊断真实字符串（见 2.2）。
- B4-4 报告第 36 行曾记录“正式配置中可达 Features 到 App / Infrastructure 的直接边为 0”，第 119 行称生产 Features 已收敛到 Application/Domain/UI/Config。
- **但当前 C2-3-2c 的 `MealCameraScreen.tsx:1` 打破了该结论**：生产 Feature 直接导入 Infrastructure 照片适配器，并在第 82-93 行调用 `getAndroidPhotoTemp`/`savePictureRef`/`releaseAndroidPhoto`。`git blame` 显示该行由 `bbab42f` 引入，晚于 B4-4 `510be45`。
- 结论：**FAIL（P2 回归）**。B4-4 的原“0 边”结论不能按当前 HEAD 签字；需要修复或正式豁免，并补自动架构守卫测试。

---

<a id="report-architecture-remediation-c-final-audit-4-c1-c2-仓储与事务复核"></a>
### 4. C1 / C2 仓储与事务复核

<a id="report-architecture-remediation-c-final-audit-4-1-c1-retention"></a>
#### 4.1 C1 Retention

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

<a id="report-architecture-remediation-c-final-audit-4-2-c2-ai-队列竞态"></a>
#### 4.2 C2 AI 队列竞态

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

<a id="report-architecture-remediation-c-final-audit-5-隐私与数据保留审计"></a>
### 5. 隐私与数据保留审计

<a id="report-architecture-remediation-c-final-audit-5-1-已关闭项"></a>
#### 5.1 已关闭项

- `meals.user_description`：删餐事务 `cancelMealInTransaction`（`mealRepository.ts:525-543`）在同事务置 `NULL`；启动维护 `clearDeletedMealDescriptions`（`retention.ts:28-32`）清理所有历史墓碑。
- `task_description` / `raw_content_excerpt`：`clearMealTaskText`（`mealTaskPrivacy.ts:24-32`）在删餐事务和启动维护中对已删除餐食清 `result_json.task_description` 与 `raw_content_excerpt`；对损坏 JSON/non-object 置 NULL；对重复键递归 `json_remove`。
- 历史墓碑：`clearDeletedMealTaskText` 不受 7 天节流限制（`retention.ts:35-37`）；`deferredStartupMaintenance` 首屏后执行。
- 测试：
  - `__tests__/meal-task-privacy.test.ts:11-...` 覆盖删餐清理、保留状态/授权/尝试；
  - 第 74 行覆盖历史任务清理幂等；
  - 第 102/139 行覆盖两种事务顺序与并发顺序；
  - 第 118 行覆盖历史清理异常不泄露错误内容。
- 结论：**PASS（已删除数据）**。

<a id="report-architecture-remediation-c-final-audit-5-2-活动餐食的文本保留-p3"></a>
#### 5.2 活动餐食的文本保留（P3）

- 追加/纠正任务的 `task_description` 写入 `ai_jobs.result_json`（`mealRepository.ts:236`、第 840 行），活动餐食在任务完成后仍保留；`raw_content_excerpt` 在解析失败时保留（`jobRunner.ts:276,286,295`），活动餐食不清理。
- `MEAL_LIST_SELECT` 把 `result_json`/`raw_content_excerpt` 读入 `MealListRow`（`mealRepository.ts` 的列清单）；生产 UI 的 `recognitionFromRow` 只解析 `FoodRecognition`，不展示 `task_description`；`InternalDiagnosticsScreen` 展示 raw excerpt，但生产 Bundle 已排除真实内部诊断。
- 结论：**直接 DB 文本保留，不是 UI 泄漏**；若隐私策略要求任务终态后立即删除，需要补清理（P3-5）。当前测试只覆盖“删餐清理”，不覆盖“活动任务终态清理”。

<a id="report-architecture-remediation-c-final-audit-5-3-语义回显与日志"></a>
#### 5.3 语义回显与日志

- 结构化识别结果由 `validateFoodRecognition` 只做 schema/范围校验；`display_name`、`uncertainty_notes` 等是模型自由文本，**可能语义回显用户说明**（例如用户写“少油”，模型在 notes 中复述）。没有任何确定性过滤/测试能保证不回显。
- 判定：**UNVERIFIED 风险**，不是可直接证实的缺陷；若产品要求“绝不回显”，需要在 prompt/后处理/展示层增加策略，而不是仅靠 JSON schema。
- 日志：`logger`（`src/infrastructure/logging/logger.ts:34-48`）只接收结构化事件与字段，`redactSecrets` 只处理密钥；当前 `jobRunner` 的日志不传 `user_description`/`task_description`/`raw_content_excerpt`，`logger.warn('job.failed')` 不传 message。未发现当前调用点直接记录用户自由文本。
- 但 logger API 并未禁止未来调用方传入自由文本；`logsAreRedacted` 只覆盖路径/URI/文件名/secret。判定：**当前无证据泄露；API 级防线不足（P3-6 观察）**。

---

<a id="report-architecture-remediation-c-final-audit-6-照片完整生命周期审计"></a>
### 6. 照片完整生命周期审计

<a id="report-architecture-remediation-c-final-audit-6-1-camera"></a>
#### 6.1 Camera

- `MealCameraScreen.tsx:82-93`：Android 走 `takePictureAsync({pictureRef:true})`，直接 `savePictureRef(ref)`；`finally ref.release()`；页面卸载/上下文变化时 `if (!mounted.current) return`，已保存 asset 在 `onCapture` 未接受时 `releaseAndroidPhoto`。
- `PhotoTempModule.kt:49-55` 的 `savePictureRef` 先由 Expo 解析 `SharedRef<Bitmap>`，再检查实际类名 `expo.modules.camera.PictureRef`；R8 `-keepnames` 保留类名。
- `PhotoTempStore.kt` 只写 `cache/photo-temp/<sessionId>/`，不写 Expo Camera 默认缓存；前一轮 C2-3-2c 真机验收已确认主图/缩略图进入正式目录、临时 session 只剩 `session.lock`。
- 结论：**PASS（链路/源码/前轮真机）**。真实照片内容质量/EXIF 方向仍 UNVERIFIED（用户说明全黑可能因镜头朝向桌面，不作为相机缺陷）。

<a id="report-architecture-remediation-c-final-audit-6-2-photo-picker"></a>
#### 6.2 Photo Picker

- `PhotoPickerContract.kt:14-27`：单选 `PickVisualMedia`，多选 `PickMultipleVisualMedia(limit)`，`setOrderedSelection(true)`；结果 `take(limit)`。
- `PhotoTempModule.kt:57-92`：ActivityContract 注册；`pendingPick` 以 request id 匹配；`pickImages` 校验 content URI、逐张 `importImage`，失败释放本批已导入；finally 清空 pending。
- `PhotoTempStore.kt:93-129`：直接 `resolver.openInputStream(content://)` 流式写入 `.part`，MIME 与实际文件头双重校验，40MB 上限；不经过 Expo ImagePicker `cache/ImagePicker`。
- 前轮真机：单选、取消、多选顺序、上限 3（提示“最多可选择 3 项”）、Activity 重建回传、无 Expo 缓存副本均 PASS。
- 未验证：ACTION_OPEN_DOCUMENT 回退、选择后 URI 权限撤销、同批部分失败的真实 UI 场景；判定 **UNVERIFIED**。

<a id="report-architecture-remediation-c-final-audit-6-3-imagemanipulator"></a>
#### 6.3 ImageManipulator

- `src/infrastructure/photos/imagePrep.ts:18-37`：`ImageManipulator.manipulate(fileUri, {maxWidth,maxHeight})` → `renderAsync()` → Android `saveImageRef(ref)`；不走 `saveAsync` 默认缓存；`finally` 同时 `ref.release()`/`ctx.release()`。
- `PhotoTempModule.kt:53-55` 的 `saveImageRef` 检查实际类名 `expo.modules.imagemanipulator.ImageRef`；`ImageRef.kt:7` 确认为 `SharedRef<Bitmap>`。
- `expoFileOps.ts:20-58`：主图/缩略图由 `renderJpeg` 输出，`promoteJpeg` 原子移入正式目录；质量/长边常量保持 2048/320/0.85/0.8。
- 结论：**PASS（源码/静态/前轮 Release harness）**。EXIF 方向未做专项真机像素验证，**UNVERIFIED**。

<a id="report-architecture-remediation-c-final-audit-6-4-phototempstore"></a>
#### 6.4 PhotoTempStore

- `.part → flush → fd.sync → rename`：`PhotoTempStore.kt:154-170`；rename 后检查目标非空再登记 `managedFiles`。
- 路径约束：`ensuredRoot`/`ensureSessionDir`/`ensureInsideSession`/`ensureInsideRoot`（第 471-519 行）检查 canonical parent/前缀；`promoteJpeg` 还校验正式目标 canonical 且不存在（第 228-247 行）。
- 会话锁：`initialize` 获取锁（第 62-69 行）；`recoverInternal` 通过 `tryLock` 判断活动/过期（第 345-450 行）；活动 session 跳过，过期 session 清理。
- release：同进程内 `managedFiles` + `releasedFileIds` 保证幂等；删除失败保留 managed 条目并可重试（第 249-288 行）；测试 `PhotoTempStoreTest`/JVM 覆盖重复释放、未知 ID、路径穿越、并发、删除失败。
- 正式/临时隔离：`promoteJpeg` 只写 `filesDir/photos`；`recoverInternal`/`cleanupSession` 只扫描 `cache/photo-temp`；Instrumentation `recoveryNeverTouchesDocumentPhotosOrUnrelatedCache` 验证。
- 结论：**PASS**，但存在 P3：
  - `releasedFileIds` 在生产进程内只增不清（第 44、285 行；仅 `shutdownForTests` 第 341 行清理），长期高照片量会话有内存增长风险；
  - rename 后未对目录做 fsync（第 168-170 行）；进程终止下 rename 原子性可用，但掉电持久性未验证；
  - `initialize` 先建目录再取锁，跨进程极小窗口内可能被 recovery 误判为无锁 session（未复现，待验证）。

<a id="report-architecture-remediation-c-final-audit-6-5-临时-正式照片与孤儿"></a>
#### 6.5 临时/正式照片与孤儿

- `submitPhoto.ts:40`、`appendMealPhoto.ts:15` 以 `withLocalActivity(..., true)` 包裹照片写入，孤儿扫描 `withPhotoScan` 等待 `photoWrites`，避免“已落盘、未写库”被误删。
- `persistPhoto`（`photoStore.ts:96-119`）在受控路径只清理本次输出；失败删除正式输出；临时源由调用方/清理兜底。
- `clearData` 删除 `retake_operations`/food/ai/meal_photos/meals；文件清理通过 `data_clear_progress` 可重试，崩溃不重放数据库删除。
- 结论：**PASS**；启动恢复/孤儿扫描的隔离有源码与 Instrumentation 支撑。

---

<a id="report-architecture-remediation-c-final-audit-7-重拍一致性审计"></a>
### 7. 重拍一致性审计

<a id="report-architecture-remediation-c-final-audit-7-1-事务与状态机"></a>
#### 7.1 事务与状态机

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

<a id="report-architecture-remediation-c-final-audit-7-2-文件-io-与-sqlite-边界"></a>
#### 7.2 文件 IO 与 SQLite 边界

- `finishRetake` 在 `db.transaction`（第 12 行）内调用 `deps.files.size`/`sha256`（第 29-31 行），然后才删除旧餐食；提交后才删旧文件。
- 代码**没有假设文件 IO 与 SQLite 共同回滚**：文件检查是只读；检查失败 → status pending/failed；旧文件删除在提交后；删除失败由孤儿扫描重试。正确性上成立。
- 但文件哈希/大小检查位于 `BEGIN IMMEDIATE` 写事务内，慢 IO 会持有 DB 写锁；见 P3-2。

<a id="report-architecture-remediation-c-final-audit-7-3-长期-pending"></a>
#### 7.3 长期 pending

- `replacement_files_incomplete` 每次启动重试，`attempts` 递增，但没有上限/终态；`missing_thumbnail` 测试明确断言两次维护后仍 pending、旧餐食保留。若文件永久缺失，旧餐食会一直保留，op 永远 pending（P3-3）。这是“保留旧餐食、等待修复”的有意策略，不是数据丢失；但没有自动收敛出口。

---

<a id="report-architecture-remediation-c-final-audit-8-数据库迁移审计"></a>
### 8. 数据库迁移审计

<a id="report-architecture-remediation-c-final-audit-8-1-schema-与版本"></a>
#### 8.1 Schema 与版本

- `migrations.ts` 版本 1-9 递增；无缺号。
- 唯一约束：`meals.client_op_id`、`meal_photos.relative_path`、`ai_jobs.idempotency_key`、`retake_operations.operation_id`/`new_meal_id`、`nutrition_plans.version`（部分索引）。
- 外键：
  - `meal_photos`/`ai_jobs`/`food_items` → `meals` `ON DELETE RESTRICT`；
  - `job_cost_consents`/`job_request_attempts` → `ai_jobs` `ON DELETE CASCADE`；
  - `food_items.source_photo_id/source_job_id` → `RESTRICT`；
  - `retake_operations` 无 FK（有意避免旧/新餐食删除时误级联，恢复逻辑处理缺失）。
- 索引：`idx_meals_statistics_date`、`idx_meal_photos_meal`、`idx_ai_jobs_runnable`、`idx_food_items_meal`、`idx_ai_jobs_meal_created`、`idx_ai_jobs_state_locked`、`idx_meals_captured`、`idx_consents_instance`、`idx_photos_meal_status`、`idx_ai_jobs_photo`、`idx_retake_recovery` 等。
- `migrate()` 对每个版本执行 `db.transaction`，`execAsync(m.sql)` + `INSERT schema_migrations` 同事务；失败回滚、raw close、`shareInitialization` 重置，启动可重试；重复迁移按 `MAX(version)` 跳过。

<a id="report-architecture-remediation-c-final-audit-8-2-v8-v9"></a>
#### 8.2 v8 → v9

- `migrations.ts:199-214` 创建 `retake_operations` 与 `idx_retake_recovery`；status CHECK、new_meal_id UNIQUE、new_meal_id<>old_meal_id、attempts>=0。
- `retake-recovery.test.ts:51-...` 用真实 v8 MIGRATIONS 生成 v8 库、插入餐食/照片/Job/授权，再模拟 v9 事务中断；重新打开后 `migrate` 到 9，`PRAGMA foreign_key_check` 无结果，照片/Job/授权保留。该测试覆盖迁移逻辑，但**数据库内容与数据是测试构造的**，不是真实用户旧库。
- 正式内测旧库原位升级：**UNVERIFIED**。正式包 `com.aihealth.mvp` 在本轮/前一轮均无 `files/SQLite`（从未初始化），且原包由用户主动删除；无经过核实的真实 v8 库副本。不得用上述 v8 合成测试冒充真实旧库验收。

<a id="report-architecture-remediation-c-final-audit-8-3-启动顺序"></a>
#### 8.3 启动顺序

- `bootstrap/composition.ts:createAppDeps` → `openHealthDatabase`（open + migrate）→ `useAppBoot`：`resumeDataClear` → `recoverOnStartup` → `prepareStartupState` → 首屏 → `deferredStartupMaintenance`（recoverRetakes、文本清理、保留清理、孤儿扫描）。
- 迁移先于维护/首屏；`shareInitialization` 复用同一初始化 Promise。结论：**PASS**。
- `schema_migrations` 表在 migrate 外单独 `CREATE TABLE IF NOT EXISTS`；迁移 DDL 在事务内；未发现顺序缺陷。

---

<a id="report-architecture-remediation-c-final-audit-9-android-release-与升级风险"></a>
### 9. Android Release 与升级风险

<a id="report-architecture-remediation-c-final-audit-9-1-abi-构建"></a>
#### 9.1 ABI / 构建

- `android/gradle.properties:37`：`reactNativeArchitectures=armeabi-v7a,arm64-v8a,x86,x86_64`。
- 主工程 Release `android/app/build/outputs/apk/release/app-release.apk`：101MB，4 ABI；`classes.dex` 8,100,344 bytes；`assets/index.android.bundle` 2,247,112 bytes；`minifyEnabled=true`。
- 主工程 Debug：202MB，4 ABI。
- Instrumentation 测试 APK：`:ai-health-photo-temp:assembleDebugAndroidTest -PphotoTempTestArm64Only=true`，38MB，仅 arm64-v8a；该属性默认关闭，不影响正式 App。
- 结论：**PASS（构建策略）**；正式 App 仍是 4 ABI，ARM64-only 仅测试 APK。

<a id="report-architecture-remediation-c-final-audit-9-2-r8-与-expo-module"></a>
#### 9.2 R8 与 Expo Module

- `modules/photo-temp/android/consumer-rules.pro` 保留：
  - `-keepnames class expo.modules.camera.PictureRef`
  - `-keepnames class expo.modules.imagemanipulator.ImageRef`
- `mapping.txt`：`expo.modules.camera.PictureRef -> expo.modules.camera.PictureRef`；`expo.modules.imagemanipulator.ImageRef -> ...`；`expo.modules.phototemp.PhotoTempModule -> bc3`（类名混淆，模块名/方法字符串保留）。
- `classes.dex` 字符串含 `ExpoPhotoTemp`、`savePictureRef`、`saveImageRef`、`photo-temp`。
- 前一轮 C2-3-2c 已用 `applicationId=com.aihealth.mvp.dev` 的 R8 Release 测试包真机拍照保存成功，详情页显示“本机餐食照片”，无 `NoClassDef/UnsatisfiedLink/FATAL`。
- 结论：**PASS（同代码/同 R8 配置的隔离 Release harness）**；正式 `com.aihealth.mvp` R8 产物未做运行时，**UNVERIFIED**。

<a id="report-architecture-remediation-c-final-audit-9-3-签名-包名-versioncode"></a>
#### 9.3 签名、包名、versionCode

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

<a id="report-architecture-remediation-c-final-audit-10-p0-p3-问题清单"></a>
### 10. P0-P3 问题清单

<a id="report-architecture-remediation-c-final-audit-p0-数据损坏-丢失-越权-严重安全-无"></a>
#### P0（数据损坏、丢失、越权、严重安全）：无

未发现可证实的 P0。原正式包删除为用户主动操作，按用户说明不作为事故；相机全黑可能为镜头朝向桌面，不作为相机缺陷。两者均未列入 P1/P0。

<a id="report-architecture-remediation-c-final-audit-p1-1-发布签名-升级身份未闭环-发布准备风险-不是运行时代码缺陷"></a>
#### P1-1 发布签名/升级身份未闭环（发布准备风险，不是运行时代码缺陷）

- 文件/行号：`android/app/build.gradle:95-96`（versionCode 6/0.2.1）、`:113-116`（release 使用 debug signingConfig）；`package.json:3-4`（0.3.1/17）；`eas.json`（无 production profile）；`android/app/build/outputs/apk/release/output-metadata.json`（6/0.2.1）；当前设备 `com.aihealth.mvp`（17/0.3.1，DEBUGGABLE）。
- 调用链：Gradle release 签名 → EAS 构建签名 → Android PackageManager 覆盖安装校验。当前正式替代包为 debug 签名；未来 EAS 正式包签名未知。
- 复现条件：用与当前 installed 不同的 keystore 构建 `com.aihealth.mvp`，覆盖安装当前 17 版本；或用本地 release v6 覆盖 17。预期 `INSTALL_FAILED_UPDATE_INCOMPATIBLE`/`INSTALL_FAILED_VERSION_DOWNGRADE`。
- 影响：无法原地升级；若必须卸载，未来用户数据（订单/餐食/Key 等）会丢失；正式验收不可通过。
- 测试：无（发布配置，非单测覆盖）。
- 历史：非 C2-3-2c 代码回归；属于发布配置/运维门槛。
- 建议：固定唯一签名身份；验证 EAS production credentials；统一 package.json/Gradle versionCode；为正式用户提供备份/迁移路径；不要用 debug keystore 作为正式签名。

<a id="report-architecture-remediation-c-final-audit-p2-1-生产-feature-infrastructure-回归-b4-4-结论被打破"></a>
#### P2-1 生产 Feature → Infrastructure 回归（B4-4 结论被打破）

- 文件/行号：`src/features/meals/MealCameraScreen.tsx:1`；`:82-93` 调用 `getAndroidPhotoTemp`/`savePictureRef`/`releaseAndroidPhoto`。
- 调用链：`App.tsx` → `MealCameraScreen` → `androidPhotoTemp.ts` → `ExpoPhotoTemp`。B4-4 报告（`docs/reports/architecture-remediation-b4-4-final-implementation.md:36,119`）曾记录生产 Features→Infrastructure 直接边为 0；`git blame` 显示该 import 由 `bbab42f` 引入，晚于 B4-4 `510be45`。
- 复现条件：静态解析生产入口可达模块；或对 Release Bundle 检查 `MealCameraScreen` 的 import；当前生产 Bundle 包含该路径。B4-4 的 AST 扫描若在当前 HEAD 重跑，应出现 1 条生产 Features→Infrastructure 边。
- 影响：Feature 直接掌握原生临时照片/释放策略，绕过 App/Application 边界；B4-4 的“0 边”保证失效；后续替换照片实现、测试和权限策略容易分叉。无数据损坏。
- 测试：无自动架构守卫；B4-4 的 AST 扫描是报告/一次性验证，未纳入 `npm test`；现有照片测试在 hook/Application 层，不检测该跨层边。
- 历史：C2-3-2c 新回归。
- 建议：由 App 注入 `CameraPhotoPort`/`onCapture` 适配器，将 `getAndroidPhotoTemp`/`savePictureRef`/`release` 收口到 App 或 Application；Feature 只处理 UI/权限；补自动 AST/Bundle 架构守卫。

<a id="report-architecture-remediation-c-final-audit-p2-2-persistence-app-反向依赖仍存在"></a>
#### P2-2 Persistence → App 反向依赖仍存在

- 文件/行号：`src/infrastructure/persistence/expoSqlite.ts:3` 导入 `../../app/localRecovery.ts`；`src/app/localRecovery.ts:7-13` `shareInitialization`、`:28-79` `createLocalReader`。
- 调用链：`openHealthDatabase` → `shareInitialization` → `openDatabaseAsync` + `migrate`。`localRecovery` 位于 App 层，且包含 App 级读协调逻辑，不是纯 Infrastructure 工具。
- 复现条件：静态依赖扫描；`git blame` 显示该导入由 `7062ee7` 引入（早于 B4，历史残留）。
- 影响：Persistence 与 App 层形成反向边，违反目标方向；增加循环/测试替身难度。无运行时数据损坏。
- 测试：无架构依赖测试；B4-4 的 AST 扫描未覆盖 Persistence→App 反向边（其结论只覆盖 Features→App/Infrastructure）。
- 历史：B4 前遗留；`maintenanceLock` 迁移并未消除所有 Persistence 反向依赖。
- 建议：把 `shareInitialization` 移到 `src/infrastructure/persistence/initialization.ts`（或由 composition 注入 opener）；`localRecovery.ts` 只保留 `createLocalReader`/`retryLocal`；补反向边依赖测试。

<a id="report-architecture-remediation-c-final-audit-p3-1-reserverequest-在-sqlite-写事务内执行-securestore-网络校验"></a>
#### P3-1 `reserveRequest` 在 SQLite 写事务内执行 SecureStore/网络校验

- 文件/行号：`src/infrastructure/persistence/mealRepository.ts:256-269`，validate 在第 259 行；调用方 `src/application/jobRunner.ts:213`。
- 调用链：`processJob` → `reserveRequest` → `db.transaction(BEGIN IMMEDIATE)` → validate（`deps.isOnline`、`keys.verifiedInstance`、`keys.load`）。
- 复现条件：队列发送前触发；`BEGIN IMMEDIATE` 持有期间 UI 读取同一串行 DB 连接；Keystore/网络读慢时 UI 查询排在其后。
- 影响：锁竞争/卡顿风险；无数据错误。`claimNextJob` 明确把 validate 放事务前（第 132-135 行），此处不一致。
- 测试：`queue-cost-consent.test.ts:270` 覆盖“预留同样复核”的 correctness，不测延迟/锁时长。
- 历史：C2-1 设计的一部分，非本轮新代码。
- 建议：validate 移到事务前；事务内只做便宜 `key_instance_id`/online 布尔/任务状态复核；或测量并接受最长阻塞。

<a id="report-architecture-remediation-c-final-audit-p3-2-finishretake-在-sqlite-写事务内做文件大小-sha-256"></a>
#### P3-2 `finishRetake` 在 SQLite 写事务内做文件大小/SHA-256

- 文件/行号：`src/application/retakeRecovery.ts:12-33`；文件 IO 第 29-31 行；旧餐食删除第 37 行；状态更新第 45 行。
- 调用链：`deferredStartupMaintenance` → `recoverRetakes` → `finishRetake` → `db.transaction(BEGIN IMMEDIATE)` → `files.size`/`sha256` → 旧删除/状态更新。
- 复现条件：存在 pending retake 且新照片较大/存储慢；启动维护持有写锁做哈希。
- 影响：启动维护/队列/UI 感知延迟；文件 IO 本身不能回滚，但代码没有假设共同回滚（失败 → pending/failed；旧文件删除在提交后），**无数据损坏**。
- 测试：`retake-recovery.test.ts` 覆盖 correctness/原子回滚；无延迟测试。
- 历史：C2-3-2c 实现。
- 建议：事务外先读/hash，再事务内复核 DB/所有权；或把文件检查限制在事务外并用 maintenance lock 防并发；若保留，记录锁持有上限。

<a id="report-architecture-remediation-c-final-audit-p3-3-releasedfileids-生产进程内只增不清"></a>
#### P3-3 `releasedFileIds` 生产进程内只增不清

- 文件/行号：`PhotoTempStore.kt:44`（`mutableSetOf`）、`:274/285`（add）、`:336-342`（仅测试 `shutdownForTests` clear）。
- 调用链：每次 `release`/promote 后的输出释放都会 add；生产没有 session 轮换清理。
- 复现条件：同一进程长时间拍摄/导入/处理大量照片。
- 影响：内存随文件数量增长；UUID+Set 开销，万级照片约 MB 级；无数据错误。
- 测试：无增长测试；现有测试只验证幂等语义。
- 历史：`b802b82` 幂等修复的配套 tombstone。
- 建议：改为有界 LRU/TTL，或按 session 清理，或只在最近 N 个 fileId 上保留幂等 tombstone；补长期会话测试。

<a id="report-architecture-remediation-c-final-audit-p3-4-replacementfilesincomplete-永久-pending"></a>
#### P3-4 `replacement_files_incomplete` 永久 pending

- 文件/行号：`src/application/retakeRecovery.ts:29-33`；`recoverRetakes` 第 65-73 行每次启动重试所有 pending；`attempts` 无上限。
- 复现条件：新餐食记录存在但主图/缩略图永久缺失；`missing_thumbnail` 测试明确两次维护后仍 pending、旧餐食保留。
- 影响：旧餐食长期保留、op 永久 pending、启动维护重复做哈希；用户可能看到两条记录；无数据丢失。
- 测试：`retake-recovery.test.ts` 覆盖该场景并期望 pending；属于有意“保留旧数据等待修复”。
- 历史：C2-3-2c 设计。
- 建议：设置最大 attempts 或“永久不完整”终态，保留诊断；提供手动修复/放弃入口；或明确产品接受永久 pending。

<a id="report-architecture-remediation-c-final-audit-p3-5-活动餐食的-taskdescription-rawcontentexcerpt-终态保留"></a>
#### P3-5 活动餐食的 task_description/raw_content_excerpt 终态保留

- 文件/行号：`mealRepository.ts:236/840`（task_description 写入 result_json）；`mealTaskPrivacy.ts:24-32` 只清 `deleted_at` 餐食；`jobRunner.ts:276/286/295` 写 raw excerpt。
- 复现条件：追加/纠正任务完成或失败后不删餐；`result_json.task_description`/`raw_content_excerpt` 仍在 DB；生产 UI 不展示，内部诊断可展示。
- 影响：隐私保留；不属于直接 UI 泄漏；语义回显风险见 5.3。
- 测试：`meal-task-privacy.test.ts` 只覆盖删餐/历史清理，不覆盖活动任务终态清理。
- 历史：C2-3 隐私策略选择“删餐清理”。
- 建议：明确保留期限；任务终态后清除不再需要的 task_description；raw excerpt 设置保留上限；若产品要求零回显，增加 post-filter。

<a id="report-architecture-remediation-c-final-audit-p3-6-summarizerecognition-业务-展示语义仍在-infrastructure"></a>
#### P3-6 `summarizeRecognition` 业务/展示语义仍在 Infrastructure

- 文件/行号：`src/infrastructure/deepseek/foodRecognition.ts:34-39`；`src/application/recognitionResult.ts:3` re-export。
- 影响：Infrastructure 同时承担协议解析与“completed/unreliable_image/quality”业务摘要，边界模糊；无数据错误。
- 测试：识别相关 Node 测试覆盖；无 Architecture 测试。
- 历史：W1-01 既有设计，非本轮回归。
- 建议：将 `RecognitionSummary`/`summarizeRecognition` 移到 Application 或 Domain，Infrastructure 只保留 parse/validate。

<a id="report-architecture-remediation-c-final-audit-p3-7-release-卫生-dev-client-类与版本漂移"></a>
#### P3-7 Release 卫生：dev-client 类与版本漂移

- 文件/行号：`app.json:31-33` 注册 `expo-dev-client`；`android/app/build/outputs/apk/release/app-release.apk` 的 `classes.dex` 含 `expo.modules.devlauncher.DevLauncherPackage`/`DevMenuPackage`；`android/app/build/intermediates/merged_manifests/release/processReleaseManifest/AndroidManifest.xml` 未注册其 Activity；`android/app/build.gradle:95-96` 6/0.2.1 vs `package.json:3-4` 17/0.3.1。
- 影响：Release 包体/攻击面卫生；本地 release 覆盖安装版本降级；正式 EAS 配置无 production profile，签名/升级风险见 P1-1。
- 测试：无 release 配置测试。
- 历史：开发客户端依赖配置。
- 建议：正式 production 构建移除 expo-dev-client 或确认其不可达；统一版本源；显式 production profile。

<a id="report-architecture-remediation-c-final-audit-p3-8-无自动架构守卫-覆盖率数字"></a>
#### P3-8 无自动架构守卫/覆盖率数字

- 文件/行号：`package.json` scripts 无 coverage/architecture task；`scripts/` 仅 `export-preview-source.py`/`scan-secrets.js`；无 `__tests__` 架构测试。
- 影响：B4-4 的“0 边”结论无法自动回归；P2-1 正是由此漏掉；覆盖率无数字，只有关键路径测试清单。
- 测试：`npm test` 517 + Jest 284，但不覆盖架构边；无 `jest --coverage` 配置。
- 历史：B4-4 的一次性 AST 报告。
- 建议：将 B4-4 AST/Bundle 检查纳入 `npm run verify` 或独立 `npm run audit:architecture`；补 coverage 配置与阈值（至少关键 Application/Persistence 文件）。

---

<a id="report-architecture-remediation-c-final-audit-11-已关闭问题"></a>
### 11. 已关闭问题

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

<a id="report-architecture-remediation-c-final-audit-12-尚未验证项目-unverified"></a>
### 12. 尚未验证项目（UNVERIFIED）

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

<a id="report-architecture-remediation-c-final-audit-13-是否建议进入-d-轮最终架构审核"></a>
### 13. 是否建议进入 D 轮最终架构审核

**有条件建议进入。**

条件：
1. 修复 **P2-1**（`MealCameraScreen` 生产 Feature→Infrastructure 回归）或由架构负责人正式书面豁免，并记录替代方案；
2. 修复 **P2-2**（`expoSqlite` Persistence→App 反向依赖）或将 `shareInitialization` 明确归类为 Infrastructure 工具；
3. 将 B4-4 的 AST/Bundle 架构扫描纳入 `npm run verify`，避免“0 边”结论再次失真；
4. 对 P3-1/P3-2 的锁持有做一次测量或明确接受；
5. 在 D 轮报告中明确 C 轮遗留的 UNVERIFIED 项。

当前没有 P0/P1 **代码**缺陷；D 轮可以聚焦架构边界、发布配置和真实数据升级；但不能把当前 B4-4 “生产 0 边”结论原样带入。

---

<a id="report-architecture-remediation-c-final-audit-14-是否建议进入正式产品验收"></a>
### 14. 是否建议进入正式产品验收

**不建议进入正式产品验收（当前发布准备度不通过）。**

必须先闭环：
1. **P1-1 签名/升级身份**：统一正式签名、EAS production profile、versionCode；验证覆盖安装；制定数据备份/迁移方案。
2. **真实正式旧库 v8→v9 原位升级**：获取经过核实的真实旧库副本（或正式书面接受 UNVERIFIED）。
3. **真实场景照片质量**：正常场景拍照、EXIF 方向、尺寸/质量保持；不能以黑帧验收。
4. **Picker 异常**：ACTION_OPEN_DOCUMENT 回退、URI 权限失效、批次部分失败。
5. **正式 R8 产物**：在 `com.aihealth.mvp` 正式 Release APK 上验证 ExpoPhotoTemp/PictureRef/ImageRef/释放。
6. **P3-3/P3-4/P3-5** 的长期运行/隐私策略明确接受或修复。

---

<a id="report-architecture-remediation-c-final-audit-15-最终结论"></a>
### 15. 最终结论

- **C 轮架构质量：有条件通过。**
  - 核心分层、C1/C2 事务、C2-3 隐私、照片生命周期、重拍一致性均有源码/测试/真机证据；
  - 但 B4-4 的生产 Features→Infrastructure “0 边”结论已被 C2-3-2c 的 `MealCameraScreen` 打破（P2-1），且 Persistence→App 反向依赖仍在（P2-2）；修复/豁免前不能按 B4-4 原结论签字。
- **正式发布准备度：不通过。**
  - 签名/升级身份、真实旧库迁移、真实照片质量、Picker 异常分支、正式 R8 产物均未闭环；这些是发布门槛，不是可选优化。
- **P0：0；P1：1（发布准备）；P2：2；P3：8。**

---

<a id="report-architecture-remediation-c-final-audit-16-交付状态"></a>
### 16. 交付状态

- 报告：`docs/reports/architecture-remediation-c-final-audit.md`（未跟踪）。
- 未创建 Git 提交；未修改生产代码、测试代码、配置。
- 未执行 `git reset`/`git clean`/`checkout` 覆盖；未清理既有未跟踪文件。
- `health-ai-app/assets/moonlight-background.png` 的删除保持原状。
- 本轮只读验证：
  - `npm run verify`：PASS（TypeScript、ESLint 0 error/1 warning、Node 517、Jest 31 suites/284、密钥扫描 397 files、`git diff --check`）；
  - 历史/前轮证据：Kotlin JVM 7/0、Instrumentation 21/0、A/B/C 恢复 3/3（HEAD 未变）。
- 未重新构建正式 APK；未操作正式用户数据；未做破坏性数据库测试。

---

<a id="report-architecture-remediation-c2-3-2c-final-implementation"></a>
## C2-3-2c Android 照片生命周期实施与验收

<a id="report-architecture-remediation-c2-3-2c-final-implementation-c2-3-2c-android-照片生命周期实施与验收"></a>

日期为 2026-11-07（Asia/Shanghai）。状态为**已提交实现，部分验收仍待完成**。

<a id="report-architecture-remediation-c2-3-2c-final-implementation-工作区与交付"></a>
### 工作区与交付

- 分支为 `spike/c2-3-2b2-android-camera`。开始时 HEAD 为 `8590f9e88046d597992624c7b9a1be107ec5ac80`，其中包含 `b802b82` 和 `8590f9e`。初始暂存区及已跟踪工作区干净，既有未跟踪文档均保留。
- 实施提交为 `bbab42f6a9e56bc06a3f496020ba7f061ee96fc8`。独立报告保留在工作区。
- 实施期间工作区另出现 `health-ai-app/assets/moonlight-background.png` 的删除，留在工作区，未纳入本次提交。
- 真机正式内测包 `com.aihealth.mvp` 和本次隔离调试包 `com.aihealth.mvp.dev` 分别安装。调试工程原有生成资源是蓝叶图标。使用当前 Expo 资产在临时目录生成调试资源覆盖层，核对打包的 adaptive foreground 与生成结果逐字节一致，随后更新隔离包。

<a id="report-architecture-remediation-c2-3-2c-final-implementation-android-照片链路"></a>
### Android 照片链路

- Camera 使用 Expo SDK 58 的 `takePictureAsync({pictureRef:true})`，原生保存完成后由 JS 释放引用。图片处理沿用 Expo ImageManipulator 的解码与缩放，Android 的 `renderAsync` 输出交给 `saveImageRef`。ImageRef 与处理 Context 均由 JS 在 finally 中释放。主图、缩略图和上传 JPEG 沿用 2048 / 320 / 1280 的长边上限及现有压缩配置。
- Kotlin 的 `PictureRef` 和 `ImageRef` 都是 `SharedRef<Bitmap>`。Expo 转换器检查实际 payload，PhotoTemp 再检查实际对象类。调试路径已构建，R8 规则保留两类名称，正式 minify 构建仍待验证。
- Picker 使用 AndroidX Activity 1.11.0 的 `PickVisualMedia` 和 `PickMultipleVisualMedia`，由 Expo Activity Results 注册。系统选择器支持的有序选择通过请求开启，文档选择器回退保留 provider 返回的顺序并截断至请求数量。原生支持 1–10 张，当前业务入口原本只消费一张，仍请求一张。
- Picker 在 Kotlin 中验证 `content://`、MIME、实际图像头与像素边界，单张最多 40 MiB，使用流式写入。批次导入失败时回收本批已导入的文件，单个删除失败会在下次选图重试，进程结束后由 stale session 扫描兜底。同一运行时中，Activity 重建回传可按请求 ID 唤醒等待者。进程终止且原 JS 路由已经丢失时，恢复回传无主，用户重新发起选图。
- 暂存使用 session 锁、UUID、`.part`、flush、fsync 和原子 rename。主图和缩略图先生成，再逐个原子移动至 `Document/photos`，两份发布后才开始餐食事务。任一发布失败时回收本次发布内容。文件发布成功、事务失败或进程提前退出时，由立即回收与启动孤儿扫描兜底。成功的 SQLite 事务只引用已发布文件。正式照片位于独立目录，临时文件释放和 session 恢复均只处理缓存目录。

<a id="report-architecture-remediation-c2-3-2c-final-implementation-sqlite-与重拍恢复"></a>
### SQLite 与重拍恢复

- 追加 v9 的 `retake_operations`。重用新餐食唯一 client op ID 作为 operation ID，操作表没有级联外键。新餐食、照片、任务、适用的授权记录、沿用的餐次与重拍意图在同一事务提交。
- 恢复检查新餐食、对应照片与 AIJob、主图长度和 SHA-256、缩略图非空。验证后在同一个 SQLite 事务内重查旧餐食的删除资格、执行逻辑删除并标记 completed。旧餐食缺失或已软删时可幂等完成。SQLite 或文件读取异常保留 pending。新关联记录缺失时记录 failed，保留旧餐食。用户手动清除数据时，操作表也随之清除。
- 文件删除发生在旧餐食逻辑删除事务提交后，采用既有引用检查，失败由启动扫描重试。恢复在首屏后的启动维护中运行，遵循数据清除准入锁。终态保留 30 天，pending 保留以便重试。

<a id="report-architecture-remediation-c2-3-2c-final-implementation-验收证据"></a>
### 验收证据

| 项目 | 结果 |
| --- | --- |
| TypeScript、ESLint、Node、Jest、密钥扫描、`npm run verify` | PASS。Node 517，Jest 284。ESLint 有一条既有未使用变量警告，零错误 |
| `git diff --check` | PASS，提交前检查 |
| ARM64 Android 构建 | PASS。隔离调试 APK 79,827,369 字节，Instrumentation APK 42,400,637 字节。两包均只含 arm64-v8a |
| Kotlin JVM | PASS，7 项 |
| Redmi K60 Android 15 / API 35 / arm64-v8a Instrumentation | PASS，21 项，含合约排序/限额/取消、真实 content URI 流、MIME/文件尺寸错误、JPEG 解码、释放与正式文件隔离。另分别运行 A/B/C，每次按预期杀死测试进程，重启后的三个恢复断言均通过 |
| 真实 UI，系统单选及 ImageManipulator | PASS，系统 Photo Picker 单张实际导入，原生事件显示 1440×1080 主图、320×240 缩略图、临时输入释放，隔离应用正式目录有两份输出 |
| 真实 UI，Camera 拍摄和 PictureRef 端到端保存 | UNVERIFIED。隔离包本轮没有观察到可确认的拍摄成功日志 |
| 真实 UI，多选、文档回退、Activity 重建及 EXIF 像素方向专项 | UNVERIFIED。合约顺序与限额已有 Instrumentation，业务入口仍是单选 |
| 重拍恢复与中断 | Node PASS。事务故障注入覆盖逻辑删除后写 completed 之前的回滚、旧记录已删、缺失缩略图、替代记录缺失和重复恢复。真实应用进程在重拍事务间终止的验收 UNVERIFIED |
| 数据库迁移 | Node SQLite PASS。使用实际 v8 schema 的文件库及合成餐食、照片、任务、未授权任务和既有授权，覆盖未提交迁移回滚、重复迁移及全新数据库。正式内测旧 APK 及其实际数据库的原位升级 UNVERIFIED |
| Picker 导入中断、批次部分失败、正式 minify 构建 | UNVERIFIED |

---

<a id="report-architecture-remediation-c2-3-2c-final-acceptance"></a>
## C2-3-2c 最终真机验收报告

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-c2-3-2c-最终真机验收报告"></a>

日期：2026-11-07（Asia/Shanghai）
分支：`spike/c2-3-2b2-android-camera`
实施提交：`bbab42f`（`feat(android): unify controlled photo lifecycle and retake recovery`）
本轮性质：只读验收。未提交、未合并、未推送。

---

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-0-结论摘要"></a>
### 0. 结论摘要

| 项目 | 结论 | 说明 |
| --- | --- | --- |
| Camera PictureRef 端到端 | **PASS（链路）/ UNVERIFIED（真实场景内容）** | 真实相机拍摄、PictureRef、savePictureRef、主图+缩略图、正式目录、详情重入全部通过；但设备取景全黑，保存的 JPEG 像素全黑，不能证明正常场景成像 |
| Photo Picker 单选/多选/取消/顺序/上限/Activity 重建 | **PASS** | 系统 Photo Picker 真机验证；无 Expo 默认缓存副本；导入均进入 PhotoTempStore |
| ACTION_OPEN_DOCUMENT 回退 / URI 权限失效 | **UNVERIFIED** | 设备有系统 Photo Picker，未触发回退；URI 失效仅由 Instrumentation 的缺失/不可读/格式/超限用例覆盖 |
| 重拍一致性 A/B/D | **PASS（B 窗口由运行时延迟辅助扩大）** | A 真实终止；B 真实 `am force-stop`，数据库处于新餐食+pending 意图；D 启动恢复窗口内真实终止，后续恢复完成且幂等 |
| 重拍 C（旧餐食删除后、completed 前） | **PASS（事务原子性）/ UNVERIFIED（独立进程窗口）** | 逻辑删除与 completed 更新在同一事务提交，不存在可单独命中的中间状态；未做真实进程 C 终止 |
| 正式内测旧库 v8→v9 原位升级 | **UNVERIFIED** | 正式包从未初始化数据库（无 `files/SQLite`、无 `files/photos`），设备与工作区均无真实 v8 库副本；Node 迁移测试仅作补充，不冒充正式旧库验收 |
| Picker 导入中断 / stale session / 正式照片隔离 | **PASS** | 导入中强杀留下 `.part`，重启清理 stale session；正式照片数量不变 |
| 批次部分失败 / 文件删除失败 / URI 失效 | **部分 PASS / UNVERIFIED** | 文件删除失败、格式/尺寸/不可读由 Instrumentation 覆盖；批量部分失败与真实 URI 失效未做 UI 级验证 |
| Release / R8 构建与产物 | **PASS** | 主工程 Release 101MB，`minifyEnabled=true`；R8 产物保留 PictureRef/ImageRef 与模块字符串 |
| Release / R8 运行时 | **PASS（同代码/同 R8 配置的隔离测试包）** | 以 `applicationId=com.aihealth.mvp.dev` 的 R8 Release 包真机拍照保存成功；非正式 `com.aihealth.mvp` 产物 |
| 工程回归 | **PASS** | JVM 7、Instrumentation 21、A/B/C 恢复 3、Node 517、Jest 284、typecheck、ESLint（0 error/1 warning）、密钥扫描、`npm run verify`、Debug/Release 构建 |

**总体判断：不建议无条件进入 C 轮最终审计。** 代码链路证据已较完整，但存在正式包丢失/替代包未安装、真实旧库迁移缺失、相机真实场景未验证、Picker 异常分支缺口。详见第 8 节。

---

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-1-环境与基线"></a>
### 1. 环境与基线

- 设备：Xiaomi Redmi K60（型号 23013RK75C，代号 mondrian），Android 15 / API 35，arm64-v8a，序列号脱敏 `9bf4****`。
- 系统：MIUI，已开启 USB 调试；主用户 0，另有系统分身用户 999（未改动）。
- 隔离调试包：`com.aihealth.mvp.dev`。
  - 接受 R8 Release 运行时测试时为 `versionCode=18`、`versionName=0.2.1`、`flags=[HAS_CODE]`（不可调试，minify）。
  - 测试后已恢复为 debug 构建：`versionCode=18`、`versionName=0.2.1`、`flags=[DEBUGGABLE HAS_CODE]`，测试数据保留。
- 正式内测包：`com.aihealth.mvp`，原始状态 `versionCode=17`、`versionName=0.3.1`、`lastUpdateTime=2026-11-07 12:04:27`。**本轮期间丢失，见第 2 节。**
- 实施提交 `bbab42f` 存在；工作区开始时仅有 `assets/moonlight-background.png` 的未暂存删除和既有未跟踪报告。未恢复、未提交该删除。

---

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-2-正式包丢失事件-必须单独记录"></a>
### 2. 正式包丢失事件（必须单独记录）

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-2-1-时间线"></a>
#### 2.1 时间线

- 14:31 左右：正式包仍在。`dumpsys package com.aihealth.mvp` 显示 `versionCode=17`、`versionName=0.3.1`、`lastUpdateTime=12:04:27`；`run-as` 可读其 `files`，其中只有 dev-launcher 偏好与缓存 bundle，**没有 `files/SQLite`，没有 `files/photos`**。
- 14:33 左右：为隔离安装 Release，曾切换到临时用户 10，MIUI 显示“手机分身 该空间不支持该功能”；随后切回用户 0，并执行 `pm remove-user 10` 删除该临时用户。
- 14:39–14:43：在隔离 worktree 构建 R8 Release 测试包，并以 `applicationId=com.aihealth.mvp.dev` 安装到用户 0（仅覆盖隔离调试包）。
- 14:46：复查发现正式包不存在：
  - `pm path com.aihealth.mvp` 为空；
  - `pm list packages -u` 也查不到；
  - `/data/data/com.aihealth.mvp` 不存在；
  - `cmd package install-existing --user 0 com.aihealth.mvp` 报 `Package ... doesn't exist`；
  - `dumpsys package` 仅残留一条 `com.aihealth.mvp/.MainActivity` 的 Activity 记录，无包状态。

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-2-2-已执行与未执行的命令"></a>
#### 2.2 已执行与未执行的命令

- 未执行 `pm uninstall`、`pm clear`、`adb uninstall`。
- 唯一删除性命令是删除本轮自己创建的临时用户：`pm remove-user 10`。
- 已尝试只读恢复：`pm list packages -u`、`pm path`、`cmd package install-existing`，均确认包已不存在。
- 已搜索 Desktop、Downloads、Trae 附件目录与设备，未找到原正式包 APK 或数据库副本。
- 无法确证是哪一步导致消失；可能与 MIUI 分身/用户切换有关，也可能是设备上的手动卸载。本报告不把未证实的原因写成结论。

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-2-3-数据影响"></a>
#### 2.3 数据影响

正式包此前**从未初始化数据库**：没有 SQLite、没有照片、没有餐食/AIJob/DeepSeek Key 数据。因此本次丢失的是：正式包的安装本身、dev-launcher 偏好与缓存 bundle；**没有餐食、照片、AIJob、Key 数据可丢失**。这不改变“正式旧库迁移 UNVERIFIED”的结论。

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-2-4-用户批准的重建替代包"></a>
#### 2.4 用户批准的重建替代包

- 用户明确选择“用仓库重建替代包”。
- 在隔离 worktree（`/tmp/c232c-reltree`，`bbab42f`）中仅修改测试构建配置：
  - `applicationId = com.aihealth.mvp`
  - `versionCode = 17`
  - `versionName = 0.3.1`
  - 去掉 debug 的 `.dev` 后缀
- 构建 `:app:assembleDebug` 成功：202MB，debug/dev-client、debug 签名。
- APK 已推送到设备：`/sdcard/Download/aihealth-mvp-0.3.1-rebuild.apk`。
- `adb install` 与 `pm install`（含 `/data/local/tmp` 路径）均返回 `INSTALL_FAILED_USER_RESTRICTED: Install canceled by user`；随后用户在设备上手动确认安装，15:00:52 安装成功。
- 当前状态：`com.aihealth.mvp` 已安装，`versionCode=17`、`versionName=0.3.1`、`flags=[DEBUGGABLE HAS CODE]`，APK 路径为 `/data/app/~~Aeh6yLXM9gveK8AzYBy8gQ==/com.aihealth.mvp-gIeiHgZ0N4hTFO8DuNoGiw==/base.apk`。
- **该替代包不是原 EAS 正式内测包**：构建时间、签名、是否 dev-client 均可能不同；原签名未知，后续 EAS 更新可能需要先卸载。用户已确认接受这一点。

---

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-3-camera-真机端到端"></a>
### 3. Camera 真机端到端

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-3-1-步骤"></a>
#### 3.1 步骤

1. 隔离调试包（`com.aihealth.mvp.dev`）从主页点击“记录一餐”，打开真实 `CameraView`。
2. 点击快门：`takePictureAsync({pictureRef:true, quality:1, exif:false})`。
3. 原生 `savePictureRef` 保存到 `cache/photo-temp/<sessionId>/`。
4. 无 AI Key 时自动走“只存本机”，`persistPhoto` 生成主图+缩略图到 `files/photos`，写入 SQLite。
5. 关闭“照片已存好”面板，进入餐食详情；再返回饮食页，从记录列表重新进入详情。

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-3-2-实际结果"></a>
#### 3.2 实际结果

- Camera 页面、快门、PictureRef 保存均成功；出现“照片已存好”。
- 主图：`files/photos/0bec4a48-4caa-488a-9b0c-768f82ed7e0f.jpg`，43,520 bytes；`sips` 解码为 JPEG，1536×2048。
- 缩略图：`files/photos/0bec4a48-4caa-488a-9b0c-768f82ed7e0f.thumb.jpg`，1,228 bytes；240×320。
- 主图 SHA-256 与数据库 `meal_photos.sha256` 一致：`d7708194…e9844`。
- `cache/photo-temp/<sessionId>/` 只剩 `session.lock`，无临时照片残留，说明 `release`/清理执行；JS `PictureRef.release()` 在 finally 中执行。
- 详情页显示“本机餐食照片”“照片已保存”；返回记录列表后重新进入同一餐食，详情正常打开。
- **视觉内容问题**：打开主图像素为全黑。Camera 预览与拍摄结果均为黑帧，保存链路成功但真实场景成像未验证。

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-3-3-判定"></a>
#### 3.3 判定

- 链路：**PASS**（真实相机、真实 PictureRef、真实原生保存、真实正式目录、真实详情重入）。
- 视觉内容：**UNVERIFIED**（全黑；受设备相机取景/环境限制，不能冒充真实场景通过）。
- 未使用合成 Bitmap 冒充拍照。

---

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-4-photo-picker-多选与文档回退"></a>
### 4. Photo Picker 多选与文档回退

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-4-1-验证方式"></a>
#### 4.1 验证方式

业务入口仍只请求单张（`pickImages(1)`），未修改正式入口。多选/上限/顺序通过 CDP 在隔离调试运行时直接调用原生 `ExpoPhotoTemp.pickImages(N)`，不修改源码。

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-4-2-结果"></a>
#### 4.2 结果

| 场景 | 结果 | 证据 |
| --- | --- | --- |
| 系统 Photo Picker 单选 | PASS | 业务入口真实打开系统 `PhotoPickerActivity`；取消返回空；无 `cache/ImagePicker` |
| 多选 2 张 | PASS | 返回 2 项，fileId/uri/sessionId 完整；文件进入 `cache/photo-temp/<sessionId>/` |
| 选择顺序 | PASS | 先选 1080×2338、后选 1440×3200，返回顺序为 1080×2338 → 1440×3200；系统选择器角标 1/2/3 与顺序一致 |
| 最大选择数量 | PASS | `pickImages(3)`，选 3 张后第 4 张不被接受，系统提示“最多可选择 3 项”；添加按钮保持“添加（3 项）” |
| 用户取消 | PASS | 返回 `[]`；无新临时文件，无正式照片变化 |
| Activity 重建 | PASS | `always_finish_activities=1` 下打开选择器并选 2 张；返回后 Activity 重建、结果仍回传并成功导入 2 项（同 session） |
| 无 Expo 默认缓存副本 | PASS | `cache/ImagePicker` 不存在；导入文件均在 PhotoTempStore session |
| 失败批次回收 | 部分 PASS | 原生 catch 会释放本批已导入文件；批量中单张失败的真实 UI 场景未构造，见第 7 节 |

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-4-3-actionopendocument-回退"></a>
#### 4.3 ACTION_OPEN_DOCUMENT 回退

- 实现使用 AndroidX `PickVisualMedia` / `PickMultipleVisualMedia`，系统无 Photo Picker 时会回退 `ACTION_OPEN_DOCUMENT`；本设备 API 35 有系统 Photo Picker，**回退分支未实际触发**。
- 判定：**UNVERIFIED**（源码/合约层有覆盖，真机回退未验证）。

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-4-4-uri-权限失效"></a>
#### 4.4 URI 权限失效

- 导入在 ActivityResult 返回后立即进行，未构造“选择后、导入前权限被撤销”的真实场景。
- 判定：**UNVERIFIED**（Instrumentation 已覆盖缺失 URI、不可读、MIME 不符、超限；不等于真实权限撤销 UI 验收）。

---

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-5-重拍进程终止与恢复"></a>
### 5. 重拍进程终止与恢复

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-5-1-正常重拍"></a>
#### 5.1 正常重拍

- 以真实餐食（单张正式照片、无食物、无在途任务）触发“重新拍摄”。
- 新餐食、照片、AIJob、重拍意图在同一 SQLite 事务提交；随后 `finishRetake` 校验新照片长度/SHA-256/缩略图，并在同一事务内逻辑删除旧餐食、标记 completed。
- 结果：新餐食 `18d3dcfe…` 活跃；旧餐食 `4a9301ea…` 软删除；`retake_operations` completed（attempts=1，无错误）；旧照片文件删除，新主图+缩略图存在；每个餐食只有一个 AIJob，无重复。
- 判定：**PASS**。

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-5-2-a-新餐食创建之前"></a>
#### 5.2 A：新餐食创建之前

- 触发重拍，按快门后立即 `am force-stop`。
- 结果：无新餐食、旧餐食仍活跃、`retake_operations` 为空；无新增临时照片，恢复后只有当前 session lock。
- 判定：**PASS（真实进程终止）**。

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-5-3-b-新餐食-pending-意图提交之后-旧餐食删除之前"></a>
#### 5.3 B：新餐食 + pending 意图提交之后、旧餐食删除之前

- 生产时序窗口很短（提交后立即进入 `finishRetake` 文件校验）。为稳定命中，在隔离调试运行时通过 CDP 将 `ExpoCrypto.digest` 包装为 15 秒阻塞，**不修改源码**；随后在第二个哈希延迟内执行真实 `am force-stop`。
- Metro 日志有 `submit.created {"mealId":"1ccb3e7f…"}`；数据库状态：
  - 新餐食 `1ccb3e7f…` 活跃；
  - 旧餐食 `ab27f9ee…` 仍活跃、未删除；
  - `retake_operations` 为 `14618ad6… pending, attempts=0`；
  - 新 AIJob `b3b3332c… queued`，旧 AIJob `759970f9… failed_final`，无重复；
  - 旧、新照片文件均存在。
- 判定：**PASS（真实进程终止；窗口由测试运行时延迟辅助扩大）**。这是真实进程终止，不是单纯 SQLite 故障注入；但必须披露延迟辅助。

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-5-4-c-旧餐食逻辑删除之后-completed-更新之前"></a>
#### 5.4 C：旧餐食逻辑删除之后、completed 更新之前

- 实现将“旧餐食逻辑删除 + 重拍状态 completed”放在**同一个 SQLite 事务**提交。因此不存在“旧记录已删、操作仍 pending”的可单独命中状态。
- 未做真实进程 C 终止；Node 故障注入覆盖了逻辑删除后写 completed 前回滚、旧记录已删、缩略图缺失、替代记录缺失、重复恢复。
- 判定：**PASS（事务原子性）/ UNVERIFIED（独立 C 进程窗口）**。不得声称单独 C 真机通过。

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-5-5-d-恢复过程中再次终止"></a>
#### 5.5 D：恢复过程中再次终止

- 从 B 状态重启，使用 80MB 主图扩大恢复哈希窗口；在 `app_start` 后立即真实 `force-stop`。
- 结果：Metro **没有出现** `startup.recovery` 完成日志；数据库仍保持 pending、旧餐食活跃、新餐食活跃。说明恢复未提交。
- 恢复标准 395KB 照片后再次重启：`startup.recovery` 出现；`retake_operations` completed/attempts=1；旧餐食软删除；新餐食活跃；AIJob 无重复；文件齐全。
- 再重启一次：状态不变，操作仍 completed/attempts=1，无新 Job/文件，幂等。
- 判定：**PASS（启动恢复窗口内真实终止；未证明事务执行中，可能处于恢复前/中）**，最终恢复与幂等 PASS。

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-5-6-aijob-照片一致性"></a>
#### 5.6 AIJob / 照片一致性

- 重拍全过程每个餐食仅一个 `recognize_photo` Job；无重复创建。
- 新照片主图长度、SHA-256、缩略图非空均满足恢复校验。
- 旧照片在旧餐食逻辑删除提交后删除；旧文件缺失不影响恢复。
- 判定：**PASS**。

---

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-6-正式内测旧数据库升级"></a>
### 6. 正式内测旧数据库升级

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-6-1-现状调查"></a>
#### 6.1 现状调查

- 正式包 `com.aihealth.mvp` 在本轮开始时确实是 `versionCode=17` / `versionName=0.3.1`，但其 `files` 只有：
  - `shared_prefs/…`
  - `files/profileInstalled`
  - `files/DevLauncherApp-BridgelessReactNativeDevBundle.js`
  - `no_backup/…`
- **没有 `files/SQLite`，没有 `files/photos`**。说明该安装从未初始化过数据库。
- 正式包缓存的旧 bundle 中 `retake_operations` 出现 0 次（属于 v9 之前的代码），但没有数据库文件，无法用于迁移验收。
- 设备用户 999（XSpace）未安装 aihealth 包；临时用户 10 已删除。
- Desktop、Downloads、Trae 附件目录未找到正式旧库副本。
- 随后正式包丢失（见第 2 节），更无法获取真实旧库。

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-6-2-结果"></a>
#### 6.2 结果

- 餐食记录保留、照片引用保留、AIJob 保留、DeepSeek Key 保留、未授权/已授权任务保留、`retake_operations` 初始化、重复迁移安全、迁移中断恢复：**UNVERIFIED（真实正式旧库）**。
- 已有的 Node SQLite 迁移测试（实际 v8 schema 文件库、合成餐食/照片/任务/授权、未提交迁移回滚、重复迁移、新库）随 `npm test` 通过，作为**补充证据**，不冒充正式内测旧库验收。
- 重建替代包是全新安装，会初始化 v9，不会产生“真实 v8 旧库原位升级”证据。
- 判定：**UNVERIFIED**。

---

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-7-picker-异常与文件恢复"></a>
### 7. Picker 异常与文件恢复

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-7-1-导入期间强制终止"></a>
#### 7.1 导入期间强制终止

- `pickImages(10)` 选择 10 张，点击“添加”后立即 `am force-stop`。
- 终止后 `cache/photo-temp/<sessionId>/` 留下 `0` 字节的 `*.jpg.part` 与 `session.lock`；正式照片数量保持 4（2 张主图+2 张缩略图）。
- 重启后：旧 session 被移除，新 session 只有 `session.lock`；`.part` 被清理；正式照片仍为 4。
- 判定：**PASS**。

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-7-2-批次部分失败"></a>
#### 7.2 批次部分失败

- 原生 `pickImages` 在导入异常时会逐个 `release` 本批已导入文件；单个释放失败进入 `pickerCleanup`，下次选图重试，进程结束由 stale session 扫描兜底。
- 但未构造“同一批次中一张成功、一张真实失败”的系统选择器 UI 场景（系统 Photo Picker 只展示可读图片；需要自定义 provider/云端失效 URI）。
- 判定：**UNVERIFIED（真实 UI 批次部分失败）**；源码与 Instrumentation 覆盖单张失败。

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-7-3-uri-失效-文件写入中断-删除失败"></a>
#### 7.3 URI 失效 / 文件写入中断 / 删除失败

- URI 缺失/不可读/MIME 不符/超限：Instrumentation `importsContentBytesAndRejectsMismatchedUnreadableAndOversizedFiles` PASS。
- 文件写入中断：Instrumentation `writeFailureCleansPartAndNeverPublishesFormalFile`、`renameFailureReturnsFailureAndCleansPartFile` PASS。
- 删除失败：Instrumentation `deleteFailureKeepsManagedEntryAndAllowsRetry` PASS；真实 UI 删除失败未注入。
- 正式照片不被清理：Instrumentation `recoveryNeverTouchesDocumentPhotosOrUnrelatedCache` PASS；本机导入中断后正式照片数量不变。
- 判定：**PASS（Instrumentation）/ UNVERIFIED（真实 UI URI 失效、批次部分失败）**。

---

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-8-release-r8"></a>
### 8. Release / R8

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-8-1-构建"></a>
#### 8.1 构建

- 主工程：`./gradlew :app:assembleRelease` 成功，APK 101MB（2026-11-07 14:31）。
  - `android.enableMinifyInReleaseBuilds=true`；
  - `minifyEnabled` 生效；
  - 4 个 ABI：arm64-v8a / armeabi-v7a / x86 / x86_64；
  - `assets/index.android.bundle` 2,247,112 bytes；
  - `classes.dex` 8,100,344 bytes。
- 隔离 worktree（`bbab42f`，仅改 applicationId/version 用于测试安装）：`:app:assembleRelease` 成功，101MB（14:43）。
- 未修改正式 EAS production profile。

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-8-2-r8-静态产物"></a>
#### 8.2 R8 静态产物

- `modules/photo-temp/android/consumer-rules.pro`：
  - `-keepnames class expo.modules.camera.PictureRef`
  - `-keepnames class expo.modules.imagemanipulator.ImageRef`
- `mapping.txt`：
  - `expo.modules.camera.PictureRef -> expo.modules.camera.PictureRef`
  - `expo.modules.imagemanipulator.ImageRef -> expo.modules.imagemanipulator.ImageRef`
  - `expo.modules.phototemp.PhotoTempModule -> bc3`（类名被混淆，模块名/方法字符串保留）
- dex 字符串包含：`ExpoPhotoTemp`、`savePictureRef`、`saveImageRef`、`photo-temp`、`PictureRef`、`ImageRef`。
- 判定：**PASS（静态 R8 保留规则）**。

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-8-3-r8-运行时"></a>
#### 8.3 R8 运行时

- 测试包：worktree Release，R8 minify，`applicationId=com.aihealth.mvp.dev`，`versionCode=18`，`flags=[HAS_CODE]`（非 debuggable），安装到用户 0；测试后已恢复 debug 隔离包。
- 真机步骤：
  1. 启动 Release 包，直接进入主页（嵌入式 bundle，无 Metro）。
  2. 点击“记录一餐”，打开真实 CameraView。
  3. 点击快门：PictureRef → `savePictureRef`。
  4. 无 Key 自动保存：ImageManipulator `renderAsync` → ImageRef → `saveImageRef`/`promoteJpeg` → 正式目录。
  5. 出现“照片已存好”；关闭后详情页显示“本机餐食照片”“照片已保存”。
- Logcat 无 `FATAL`、`NoClassDefFoundError`、`UnsatisfiedLinkError`、`ExpoPhotoTemp` 异常。
- 判定：**PASS（同代码/同 R8 配置的隔离 Release 包）**。
- 限制：未在 `applicationId=com.aihealth.mvp` 的正式产物上做运行时验证；正式包本轮丢失，替代包为 debug dev-client，不是 R8 Release。

---

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-9-工程回归"></a>
### 9. 工程回归

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| Kotlin JVM | **PASS，7 tests / 0 failures / 0 errors** | `:ai-health-photo-temp:testDebugUnitTest --rerun-tasks`，`PhotoTempStoreJvmTest` |
| Android Instrumentation（Store） | **PASS，21 tests / 0 failures** | `expo.modules.phototemp.PhotoTempStoreTest`，Redmi K60 |
| 进程终止 A/B/C 窗口 | **PASS（进程按预期崩溃）** | `PhotoTempProcessKillWindowTest`，每窗口 `INSTRUMENTATION_RESULT: shortMsg=Process crashed.` |
| 终止后恢复 A/B/C | **PASS，3 × 1 test** | `PhotoTempProcessKillRecoveryTest`，每窗口 `OK (1 test)` |
| TypeScript | PASS | `npm run typecheck` |
| ESLint | PASS（0 error / 1 warning） | 既有 `__tests__/ui/records-injection.test.tsx:2` 未使用变量 |
| Node 测试 | PASS，517 | `npm test` |
| Jest UI | PASS，31 suites / 284 tests | `npm run test:ui` |
| 密钥扫描 | PASS，397 files | `npm run scan:secrets`，未发现疑似真实 DeepSeek Key |
| `git diff --check` | PASS | 无空白错误 |
| `npm run verify` | PASS | typecheck + lint + Node + Jest + secrets |
| Android Debug 构建 | PASS | 主工程 `assembleDebug`，202MB，4 ABI |
| Android Release 构建 | PASS | 主工程 `assembleRelease`，101MB，4 ABI |

未删除、未跳过任何既有测试。

---

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-10-证据索引"></a>
### 10. 证据索引

- JVM：`modules/photo-temp/android/build/test-results/testDebugUnitTest/TEST-expo.modules.phototemp.PhotoTempStoreJvmTest.xml`
- Instrumentation：`/tmp/c232c/instr-store.log`、`/tmp/c232c/window-{A,B,C}.log`、`/tmp/c232c/recovery-{A,B,C}.log`
- Node/Jest/verify：`/tmp/c232c/node-tests.log`、`/tmp/c232c/jest.log`、`/tmp/c232c/verify.log`
- Release 构建：`/tmp/c232c/build-release.log`、`/tmp/c232c/devrel-build.log`
- R8 产物：`android/app/build/outputs/apk/release/app-release.apk`、`android/app/build/outputs/mapping/release/mapping.txt`
- 相机：`/tmp/c232c/photos/main.jpg`（全黑，1536×2048）、`/tmp/c232c/photos/thumb.jpg`（240×320）
- Picker：`/tmp/c232c/picker-limit4-tap.png`（“最多可选择 3 项”）、`/tmp/c232c/release-detail.png`
- 重拍 B：`/tmp/c232c/b2.sqlite`（pending 状态）、`/tmp/c232c/metro.log` 中 `submit.created {"mealId":"1ccb3e7f…"}`
- D：`/tmp/c232c/d-watch2.log`、`/tmp/c232c/d3.sqlite`（pending 保持）、`/tmp/c232c/final1.sqlite`、`/tmp/c232c/final2.sqlite`
- 正式包调查：`/tmp/c232c/formal-cache.js`（旧 bundle，无 `retake_operations`）
- 重建正式替代包：`/sdcard/Download/aihealth-mvp-0.3.1-rebuild.apk`

---

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-11-剩余风险"></a>
### 11. 剩余风险

1. **正式包已被替代包恢复，但签名/构建与原 EAS 包不同**：`com.aihealth.mvp` 当前是仓库重建的 debug dev-client 替代包（`versionCode=17` / `versionName=0.3.1` / `DEBUGGABLE`），已由用户在 15:00:52 手动安装；原 EAS 签名未知，后续 EAS 更新可能需要卸载。正式包原有数据目录在丢失前就不存在数据库，替代包会初始化新的 v9 数据库。
2. **真实 v8 旧库迁移 UNVERIFIED**：正式包从未初始化数据库；无真实旧库副本。重建替代包只能初始化 v9。
3. **相机真实场景 UNVERIFIED**：设备取景全黑，保存的 JPEG 像素全黑；链路成功但不能证明正常场景成像。
4. **Picker 回退/URI 失效/批次部分失败 UNVERIFIED**：设备有系统 Photo Picker，未触发 `ACTION_OPEN_DOCUMENT`；未构造选择后权限撤销；未构造同批部分失败。
5. **C 独立进程窗口不存在**：逻辑删除与 completed 在同一事务，无法单独命中；未做真实 C 终止。
6. **B 窗口由运行时延迟辅助扩大**：真实进程终止，但 `ExpoCrypto.digest` 15 秒阻塞是测试运行时包装，不是生产时序。
7. **R8 运行时在 dev applicationId 测试包**：同一代码/R8 配置，但不是 `com.aihealth.mvp` 正式产物。
8. **隔离调试包版本号变更**：为恢复被 Release 测试包覆盖的 dev 包，Worktree debug 构建使用 `versionCode=18`；dev 包数据保留，但版本号不再是原始 6。
9. **临时用户操作**：曾创建/删除用户 10；主用户 0 的 dev 包数据保留，XSpace 999 未改动。正式包丢失原因无法确证。

---

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-12-是否建议进入-c-轮最终审计"></a>
### 12. 是否建议进入 C 轮最终审计

**不建议无条件进入 C 轮最终审计。**

理由：
- 正式包已用仓库重建替代包恢复，但签名/构建/更新路径未确认；
- 真实正式旧库 v8→v9 原位升级仍 UNVERIFIED；
- 相机真实场景成像未验证；
- Picker 回退、URI 权限失效、批次部分失败仍是缺口；
- C 窗口无法单独真实终止，B 窗口依赖运行时延迟辅助。

如果 C 轮审计范围限定为**只读代码/实现审计**，可以进入，但必须携带本报告全部 UNVERIFIED 项，并在审计结论中单列“正式包与旧库迁移风险”。如果 C 轮包含发布/升级审计，建议先完成：
1. 正式包恢复并确认签名/更新路径；
2. 获取真实 v8 库副本并完成原位升级；
3. 真实场景相机验收；
4. 对 Picker 异常分支明确接受或补齐测试。

---

<a id="report-architecture-remediation-c2-3-2c-final-acceptance-13-git-与交付状态"></a>
### 13. Git 与交付状态

- 分支：`spike/c2-3-2b2-android-camera`；HEAD：`bbab42f`。
- 主工作区未修改源码；未提交、未合并、未推送。
- 既有 `assets/moonlight-background.png` 删除保留原状，未恢复、未提交。
- 本报告为未跟踪文件。
- 临时 worktree `/tmp/c232c-reltree` 仅用于构建测试包；主仓库未受影响。

---

<a id="report-architecture-remediation-d0-implementation"></a>
## D0 架构准入整改与自动守卫

<a id="report-architecture-remediation-d0-implementation-d0-架构准入整改与自动守卫"></a>

2026-11-07。D0 验证通过，具备提交 D 轮最终架构审核的条件，等待人工评审。

<a id="report-architecture-remediation-d0-implementation-git-基线与交付"></a>
### Git 基线与交付

- 实施前分支为 `spike/c2-3-2b2-android-camera`，HEAD 为 `bbab42f`，master 为 `ccf5b22`。最近 15 个提交与 C-Final 基线相符。起始暂存区为空。
- 工作区原有 `health-ai-app/assets/moonlight-background.png` 删除和多份未跟踪文件，包括 C-Final 报告。历史删除仍在工作区，既有报告保留。
- 实施提交为 `428098b52319e1544f93e93b174cfce31a3a354a`，共 13 个代码、测试与脚本配置文件。此报告保留为未跟踪文件。

<a id="report-architecture-remediation-d0-implementation-p2-1-相机边界"></a>
### P2-1 相机边界

`MealCameraScreen` 通过必填的 `CameraPhotoPort` 接收拍摄与释放操作。`CameraOverlay` 作为 App 组装点，注入使用既有 PhotoTemp 基础设施的实现。Android 的 PictureRef 由适配器获取，经 `ExpoPhotoTemp.savePictureRef` 进入 PhotoTempStore，SharedRef 由适配器在 `finally` 中释放。页面卸载后收到的文件由 Feature 调用注入的释放函数归还。上层同步抛出时也会归还，既有 App 回调仍负责因路由或阶段变化而拒收的照片。

非 Android 分支继续按原参数调用 `takePictureAsync`。权限、预览、正式照片路径、重拍和 AIJob 调度沿用现有实现。Application 没有新增 React Native 或 Expo 依赖。新增的五个组件用例覆盖成功、失败、取消、卸载和上层异常拒收。既有相机策略测试将拍摄参数断言迁到 App 组装点，并补充 Android 保存与 SharedRef 释放断言。P2-1 关闭。

<a id="report-architecture-remediation-d0-implementation-p2-2-persistence-初始化边界"></a>
### P2-2 Persistence 初始化边界

`shareInitialization` 原样迁移到 `src/infrastructure/persistence/initialization.ts`，由 `expoSqlite.ts` 同层导入。共享 Promise、并发去重、失败后重试，以及连接建立、迁移和迁移失败后关闭的顺序均沿用原语义。App 的 `createLocalReader` 和 `retryLocal` 仍属于 App。本轮更新测试导入，原有去重和重试断言通过。Persistence → App 直接依赖为零，P2-2 关闭。

<a id="report-architecture-remediation-d0-implementation-自动守卫与生产-bundle"></a>
### 自动守卫与生产 Bundle

- `npm run audit` 使用 TypeScript Compiler API 建立 AST，按项目 tsconfig 解析相对路径、文件扩展、目录 index、路径别名和平台后缀。检查 import、类型导入、export from、动态 import、require 与 TypeScript 的 import type expression 和 import equals。受限目录中的计算式模块引用需要改用字面量才可通过。违规输出文件、行号、方向、原始 specifier 与目标路径，退出码非零。
- 生产 Features 禁止直接依赖 App 和 Infrastructure。Persistence 禁止直接依赖 App。诊断例外按三个具体入口文件集中定义，测试目录位于检查范围之外。例外入口附近的新模块依然受检查。守卫覆盖源文件的直接依赖边，生产可达性另由实际 Metro 导出核验。
- 三个 Node 守卫测试覆盖正反例与旧 Camera 导入回归。另在临时副本给实际 `MealCameraScreen.tsx` 加回 `androidPhotoTemp` 导入，运行 `npm run audit` 得到退出码 1，并指出第 1 行 Features → Infrastructure。
- `npm run audit:bundle` 以 Android、生产模式和 preview 配置运行真实 Expo Metro export。关闭两个内部入口开关，生成 minified JS 和外部 sourcemap，脚本结束时清理专用临时目录。本次 JS 为 1,656,273 字节。Source map 确认 `index.ts` 与 `App.tsx` 可达，三个诊断屏都由各自空桩替换，测试传输层由 `productionTransportGate.ts` 替换。真实诊断模块、测试目录及七个诊断专属标记均未出现。
- `npm run verify` 依次执行 TypeScript、ESLint、AST 守卫、Node、Jest、密钥扫描和生产 Bundle 检查。Bundle 验证范围为 Metro JS 与模块隔离。

<a id="report-architecture-remediation-d0-implementation-p3-1-与-p3-2-写锁测量"></a>
### P3-1 与 P3-2 写锁测量

在本机 Node v24.22.1 使用真实文件 SQLite、WAL 和生产 `createSerializedDatabase` 调用原始用例。以底层 `BEGIN IMMEDIATE` 成功到 `COMMIT` 完成为锁持有区间。外部校验开始时向同一个序列化连接提交一个 SELECT 和一个 INSERT，分别计时至返回。第二连接在同一窗口读取实际餐食表成功，申请写事务返回 `database is locked`。每个场景使用独立临时库重复 5 次。P3-2 通过实际文件 stat、读盘与 SHA-256 检查已落盘的合成照片数据，慢路径分别在两次 size 和一次 hash 前注入等待。

以下单位为毫秒。锁区间列为中位数及最小至最大值，读写列为中位数。

| 场景 | 写锁区间 | 同连接读等待 | 同连接写等待 |
| --- | ---: | ---: | ---: |
| P3-1 无人工等待 | 0.30（0.25–0.42） | 0.22 | 0.26 |
| P3-1 三段校验共注入 90 ms | 94.49（93.89–95.37） | 94.61 | 94.88 |
| P3-1 三段校验共注入 300 ms | 304.38（302.38–305.27） | 304.50 | 304.86 |
| P3-2 1 MiB，无人工等待 | 1.43（0.88–1.80） | 1.28 | 1.35 |
| P3-2 8 MiB，无人工等待 | 3.27（3.13–4.27） | 3.18 | 3.23 |
| P3-2 8 MiB，每次文件操作注入 30 ms | 98.53（97.74–99.79） | 98.42 | 98.51 |
| P3-2 8 MiB，每次文件操作注入 100 ms | 317.30（315.47–318.71） | 317.17 | 317.43 |

**P3-1**。`reserveRequest` 在写事务内等待 validate。当前生产调用会读取网络连通状态和 Key 存储，并检查中止及维护状态。注入延迟说明慢校验会直接阻塞同连接读写。建议后续单独设计事务外的慢检查和事务内的状态复核，保留费用授权、Key 更换、餐食删除和发送前保护的并发约束。本轮保留事务实现。

**P3-2**。`finishRetake` 在写事务内执行两次 size 和一次 SHA-256。常规本机样本的耗时较短，慢 I/O 下约等长阻塞同连接。可以后续评估事务外预校验，但事务内需复核 pending、替换记录、文件路径及身份，并证明清理或文件替换无法使事务外结果过期。本轮保留原子软删除与完成标记实现。

这些数据用于证明延迟如何传递到锁持有时间。注入等待与本机文件样本不代表 Android SecureStore、网络或真实设备文件系统的耗时分布。剩余性能风险是两个路径在慢 I/O 时造成连接排队。

<a id="report-architecture-remediation-d0-implementation-最终验证与准入"></a>
### 最终验证与准入

| 项目 | 结果 |
| --- | --- |
| `npm run verify` | PASS，退出码 0 |
| TypeScript | PASS |
| ESLint | PASS，0 error，1 条既有 warning，位于 `__tests__/ui/records-injection.test.tsx:2` 的未使用 `screen` |
| Node | PASS，520 通过，0 失败，0 跳过 |
| Jest | PASS，31 个套件、289 个测试，0 失败，0 跳过 |
| 密钥扫描 | PASS，401 文件，未发现疑似真实 DeepSeek Key |
| `git diff --check` 与提交检查 | PASS |
| AST 架构守卫 | PASS，旧 Camera 依赖的反向验证返回 1 |
| 当前生产 Metro Bundle | PASS，生产入口和四个替代模块可达 |

两项 P2 均关闭。Features → App/Infrastructure 与 Persistence → App 的直接依赖已加入自动守卫，生产 Bundle 隔离也纳入 verify。P3-1/P3-2 已测量并记录剩余风险，D0 具备进入 D 轮最终架构审核的条件。

---

<a id="report-architecture-remediation-d0-1-implementation"></a>
## D0.1 AST 架构守卫传递依赖检测

<a id="report-architecture-remediation-d0-1-implementation-d0-1-ast-架构守卫传递依赖检测"></a>

<a id="report-architecture-remediation-d0-1-implementation-实施状态"></a>
### 实施状态

实验分支为 `spike/c2-3-2b2-android-camera`，起始 HEAD 为 `428098b`，master 为 `ccf5b22`，起始暂存区为空。额外 Worktree `/private/tmp/c232c-reltree` 仍在 detached HEAD。原有未跟踪报告与 `moonlight-background.png` 的未暂存删除保留。

本轮变更仅涉及架构脚本与其测试。维护者批准 Application 作为 Features 的合法出口。最终提交为 `fd24e7485de2d1321f2ab8298f9f385ff34a8eff`。

<a id="report-architecture-remediation-d0-1-implementation-守卫实现"></a>
### 守卫实现

- 以 TypeScript AST 收集模块边，沿生产 Features 与 Persistence 源文件递归可达的边检查禁止目标。每个入口按模块及首次离开 Features 的状态去重，允许合法循环。首次出口是 Application 时允许到达 Infrastructure，并继续检查 App 和解析错误。首次进入 UI 或其他中间层后，即使随后经过 Application，仍禁止到达 Infrastructure。Persistence 的所有可达路径均检查是否进入 App。每条违规输出位置、目标以及间接依赖链。
- 保留 import、import type、export/re-export、动态 import、require、import equals 与类型表达式检查。沿 tsconfig 解析别名、扩展名、目录 index 和平台后缀。相对请求、配置别名、baseUrl 下可识别的路径和内部 # 请求无法解析时报告错误，npm 外部模块不纳入本地依赖图。
- 按既有生产替换表检查真实替换目标，诊断例外仍限定于原先的具体文件。verify 沿用现有 `npm run audit` 接入。
- 审计按模块边和所有可解析的平台变体检查，静态条件不裁剪依赖。外部 npm 包内部依赖和 Metro 运行时行为仍由其自身验证范围覆盖。

<a id="report-architecture-remediation-d0-1-implementation-反向验证"></a>
### 反向验证

使用临时副本重建 D-Final 的条件动态导入，CLI 返回 1，输出：

```text
src/ui/auditBridge.ts:1 src/features/ → src/infrastructure/: forbidden dependency "../infrastructure/photos/androidPhotoTemp.ts" resolves to src/infrastructure/photos/androidPhotoTemp.ts; chain: src/features/meals/MealCameraScreen.tsx:1 → src/ui/auditBridge.ts:1 → src/infrastructure/photos/androidPhotoTemp.ts
```

测试覆盖直接违规、UI barrel、两层类型转导出、条件动态导入、Persistence 间接 require、合法 App 装配、外部包、合法循环、循环内违规以及无法解析的相对路径和别名。原有直接边、诊断例外与旧相机导入回归测试仍通过。补充用例验证合法 Application 出口、同一 Application 模块同时经合法和非法路径可达，以及合法出口后的 App 违规。

<a id="report-architecture-remediation-d0-1-implementation-历史路径复核与最终验证"></a>
### 历史路径复核与最终验证

- 逐条重新分类此前 162 条严格规则诊断。其中 141 条从入口直接进入 Application，21 条先经过另一个 Feature 模块，首次离开 Features 时同样进入 Application。现有源码按批准策略重新扫描，没有违规或无法分类的路径。
- 两次 `npm run audit` 均退出 0。D-Final 的独立反向探针仍退出 1，并给出上文完整链路。
- `npm run verify` 退出 0。TypeScript、Node 528 项、Jest 289 项、401 文件密钥扫描及当前源码 Metro 生产 Bundle 全部通过。ESLint 为 0 错误和 1 条既有未使用变量警告。
- `git diff --check` 与暂存区检查通过。报告保持未跟踪，等待人工评审。

---

<a id="report-architecture-remediation-d-final-audit"></a>
## D-Final AI 健康管理 App 最终架构审核

<a id="report-architecture-remediation-d-final-audit-d-final-ai-健康管理-app-最终架构审核"></a>

2026-11-07

| 决策 | 结论 |
| --- | --- |
| A. 架构质量 | **有条件通过**。D0 两项 P2 已关闭，当前生产 Bundle 隔离通过。守卫可防止直接依赖回归，间接转导出仍有可复现的守卫缺口。 |
| B. 合并 master | **有条件建议合并源码**。先由维护者明确接受守卫覆盖范围与下表的延期项，复核从 master 到实验分支的五个提交，仅合并已提交内容。若 master 合并会触发正式发包，先完成发布门槛。 |
| C. 正式 APK 发布准备度 | **不通过**。正式签名与升级身份、真实旧库迁移、当前正式 Release 运行时和设备验收仍待完成。 |

建议源码合并评审后转向常规产品功能开发。正式发布验收应作为单独门槛推进，P3 项按下表安排。对技术债的“可接受”表示本审核建议延期，最终接受由维护者确认。

<a id="report-architecture-remediation-d-final-audit-1-git-与-worktree"></a>
### 1. Git 与 Worktree

| 路径 | HEAD / 分支 | 工作区 |
| --- | --- | --- |
| `/Users/initial512/Desktop/AI健康APP` | `428098b52319e1544f93e93b174cfce31a3a354a`，`spike/c2-3-2b2-android-camera` | 暂存区为空。既有 `health-ai-app/assets/moonlight-background.png` 为未暂存删除。D0、C-Final、C2-3-2c 验收等报告为未跟踪文件。 |
| `/private/tmp/c232c-reltree` | `bbab42f6a9e56bc06a3f496020ba7f061ee96fc8`，detached HEAD | 暂存区和已跟踪内容干净。未跟踪的 `health-ai-app/node_modules` 是指向主工作区依赖目录的软链接。 |

master 为 `ccf5b22d615455d2a6862901af9048fc5661817f`，是当前 HEAD 的祖先。25 条日志与 Worktree 登记中只发现主 Worktree 占用实验分支。验证前后主 Worktree 的 Git porcelain 状态一致，随后新建本报告。本轮是源码审查、临时 SQLite 验证与当前 Metro 导出，未构建 APK、接触设备或访问真实用户数据。

<a id="report-architecture-remediation-d-final-audit-2-d0-复核"></a>
### 2. D0 复核

<a id="report-architecture-remediation-d-final-audit-p2-1-相机依赖注入"></a>
#### P2-1 相机依赖注入

已关闭。生产相机页面使用 `CameraPhotoPort.capture/release`，Feature 源码没有导入 Infrastructure。App 的 `CameraOverlay` 是装配点。Android 分支先初始化 PhotoTemp，再检查当前相机是否有效，调用 `takePictureAsync({pictureRef:true, quality:1, exif:false})`，把引用交给 `savePictureRef`，并在 `finally` 释放引用。拍摄过程中失去活动视图会跳过保存。异步保存完成后页面已卸载，或交接回调同步抛错时，页面调用端口归还照片。App 回调仍检查相机会话、路由、阶段和提交锁，并回收拒收的照片。释放失败由现有 pending release 和 stale session 路径兜底。非 Android 分支沿用 `takePictureAsync({quality:1, exif:false})`。

当前 Jest 验证成功、失败、取消、卸载、同步拒收与页面交互。Android PictureRef/R8 的既有真机证据来自 C2-3-2c，当前 D0 适配器改动的证据为源码、自动化与 Metro。引用与回收路径复核未发现可证实的新泄漏。代码位置为 `src/features/meals/MealCameraScreen.tsx:29,84`、`src/app/overlays/CameraOverlay.tsx:7`、`src/app/usePhotoCapture.ts:198,252` 和 `src/infrastructure/photos/androidPhotoTemp.ts:8,18`。

<a id="report-architecture-remediation-d-final-audit-p2-2-persistence-初始化边界"></a>
#### P2-2 Persistence 初始化边界

已关闭。`expoSqlite.ts:3,21–33` 导入同层 `initialization.ts:1–8`。同一模块在并发打开和 UI 重挂载时共享 Promise 与数据库串行队列，open 或 migrate 失败后重置共享 Promise。连接打开、包装、迁移、成功发布的顺序保持，迁移失败先尝试关闭连接再抛出。App 的 `retryLocal` 和 `createLocalReader` 仍在 App。原有共享、并发去重和失败重试测试通过，Persistence → App 直接边扫描为零。

<a id="report-architecture-remediation-d-final-audit-3-ast-守卫与生产-bundle"></a>
### 3. AST 守卫与生产 Bundle

`scripts/architecture-audit.ts:17–65` 使用 TypeScript AST，按项目 tsconfig 解析相对路径、扩展名、目录 index、别名及 Android/iOS/web/native 后缀。覆盖 import、import type、export from、动态 import、裸 require、import equals 和 import 类型表达式。识别到的非字面量请求会报错。诊断例外是三个具体源文件，测试目录在规则范围外，目录内其他模块继续受查。

对真实相机页面的临时副本追加 `if (__DEV__) void import("../../infrastructure/photos/androidPhotoTemp.ts")`，`npm run audit` 输出 Feature → Infrastructure、具体路径和第 202 行，退出 1。将同一依赖经临时的 `src/ui/auditBridge.ts` 转导出，再让 Feature 条件导入此桥接文件，守卫返回 0。源码上原因是只检查 Features/Persistence 的直接出边，且未解析的字面量会被略过。当前生产源码没有发现这种桥接路径。现有检查保证的是直接边，无法证明任意传递路径或 Metro 与 TypeScript 解析差异均受保护。见 `scripts/architecture-audit.ts:12–15,43–62`。

`npm run verify` 本轮用当前 HEAD 与项目 `metro.config.js` 重新运行 Android production-mode preview 导出。JS 为 1,656,273 字节，source map 确认 `index.ts`、`App.tsx` 与四个替代模块可达，真实 InternalDiagnosticsScreen、NativeTestScreen、PhotoTempPrototypeScreen、测试 transport 与七个诊断专属标记均未出现。条件导入的直接边同样被 AST 检查，当前 Bundle 没发现诊断绕行。此结果覆盖当前 JS Bundle，原生 dev-client 类另按历史 APK 复核。

<a id="report-architecture-remediation-d-final-audit-4-全局架构与-c-轮安全复核"></a>
### 4. 全局架构与 C 轮安全复核

| 范围 | 当前源码和验证证据 |
| --- | --- |
| 层次与仓储 | App 的路由、启动与 UI 生命周期组织 Application 用例，Application 负责维护、提交与队列编排，Infrastructure 提供原生/网络适配和 SQLite 仓储。App/Bootstrap 的适配器装配可直接接入 Infrastructure，Application 仍使用项目现有的具体仓储，属于当前约定。仓储封装 SQL 与事务，`sqlDatabase.ts:33–66` 统一串行化，Feature 的生产直接边通过守卫。 |
| 启动与生命周期 | `useAppBoot.ts:22–47` 先建立迁移后的依赖，恢复清除与中断任务，再发布页面状态。照片临时恢复与延后维护在首屏之后执行，重挂载与过期结果沿用取消、重试与串行队列。生命周期 Jest 通过。 |
| C1 retention | `retention.ts:46–94` 有年龄、批次、在途保护与残留筛选。空墓碑不占批次，子项清理与节流状态同事务。Node 覆盖 2/2/1 推进、在途/预留保护、到期边界、失败回滚和重复运行。 |
| C2 删除、发送与退款 | `jobRunner.ts:187–245` 在准备之后复核授权与配置，`mealRepository.ts:256–315` 记录预留、在发送前事务内重查餐食及任务存活，未发送才按 reserved 状态退款且仅一次，送达不确定保留扣额。完成/失败写回有 processing 和未删除守卫。并发、授权、取消与退款回归通过。 |
| C2-3 删除文本 | `cancelMealInTransaction` 清餐食说明并调用 `mealTaskPrivacy.ts:5–33` 清任务说明和 raw excerpt。延后维护补清历史墓碑，独立于 retention 节流。损坏 JSON、重复键、两种并发写入顺序与保留授权数据的测试通过。活动餐食文本见 P3 表。 |
| 孤儿与照片生命周期 | Camera PictureRef、Picker URI 流与 Manipulator ImageRef 进入同一原生受控流程。原生 Store 校验 UUID/归属和 canonical 路径，使用 session 文件锁，先写 .part、flush/fsync 后发布。正式文件由 `expoFileOps.ts:20–54` 发布，`keyAndMaintenance.ts:74–115` 在互斥扫描中用数据库引用保护正式照片。发布中断、临时孤儿与删除失败由扫描或重试覆盖。前轮真机证据见下一节。 |
| 重拍事务与外键 | `mealRepository.ts:60–108` 同事务写新餐食、照片、任务与 pending；`retakeRecovery.ts:8–63` 核对替换记录、照片大小/哈希和旧餐食资格，旧餐食软删与 completed 同事务，文件删除在提交后。重复运行、事务回滚、缺失主/缩略图处理的证据来自源码与 Node 测试，其中缺缩略图有专门场景。迁移启用 FK，餐食、照片和归因关联使用 RESTRICT，授权/请求尝试对子任务采用 CASCADE；retake 意图表独立保存。相关 retention 和重拍测试通过。 |
| Schema | `migrations.ts:199–237` v9 新增独立操作表和索引，迁移 SQL 与版本记录在同事务。Node 用实际 SQLite 文件和合成 v8 数据复核重复迁移、迁移中断、旧照片引用/任务/授权保留及新库。该证据不覆盖真实用户旧库原位升级。 |

<a id="report-architecture-remediation-d-final-audit-5-证据边界与待验收"></a>
### 5. 证据边界与待验收

- **当前源码及自动化**。当前 HEAD 的 Node/Jest 和 Metro 已运行。当前审核也检查原生存储源码及前轮记录。PhotoTempStore 跨进程目录刚创建至持锁间的极小窗口仍未复现，release 墓碑幂等覆盖同一进程，重启后依赖 stale session 回收。
- **前轮设备证据**。C2-3-2c 验收记录包括原生 JVM 7 项、Instrumentation 21 项和 A/B/C 原生文件恢复、真实 Camera PictureRef 保存链路、系统 Picker 单选/多选/取消/顺序/上限/Activity 重建、导入中断回收、隔离 Release 的 R8 运行。重拍 A/B/D 有历史进程终止证据，B 的窗口由测试延迟辅助扩大，D 只能证明在启动恢复窗口内，C 的软删和 completed 原子性由事务证据支持。历史 Camera 取景和成像为黑帧，真实场景画质与 EXIF 方向仍未验证。
- **异常和真实旧库**。ACTION_OPEN_DOCUMENT 回退、真实 URI 权限撤销与系统界面批次部分失败仍未验证。Instrumentation 的不可读、格式、超限、失败删除只能作为对应层证据。真实正式 v8 库仍无经核实样本，真实用户旧库升级未验证。正式 `com.aihealth.mvp` 签名 Release 运行时亦未验证。

<a id="report-architecture-remediation-d-final-audit-6-p3-技术债处置"></a>
### 6. P3 技术债处置

| 项目和调用链 | 当前状态、证据和用户影响 | 处置 |
| --- | --- | --- |
| reserveRequest 慢校验，`jobRunner.ts:213` → `mealRepository.ts:256–269` | 仍在 BEGIN IMMEDIATE 内等待网络连通状态和 SecureStore/Key 检查。D0 的真实 Node SQLite/WAL 注入 90/300 ms 时，写锁中位数 94.49/304.38 ms，同连接读写相近。可复现连接排队，真机时延分布未测。 | 后续在保留授权、Key/维护状态与发送门控的前提下拆分慢检查。可延期，建议接受为性能债。 |
| finishRetake 文件校验，`keyAndMaintenance.ts:76` → `retakeRecovery.ts:12,29–45` | 两次 size 和 SHA-256 仍在写事务。D0 8 MiB 真实文件无注入中位 3.27 ms，单操作注入 30/100 ms 时为 98.53/317.30 ms。同连接读写排队。 | 后续评估事务外校验与事务内文件身份和 pending 状态复核。可延期，建议接受为性能债。 |
| releasedFileIds，`PhotoTempStore.kt:44,249–285,336–342` | 同一进程每次确认释放后加入 UUID，清空入口仅供测试。源码可复核单调增长，现有用例覆盖幂等，未量化设备长会话内存。潜在内存增长。 | 后续评估有界或 session 级保留并保住幂等语义。可延期，建议接受。 |
| 永久不完整 pending，`retakeRecovery.ts:29–45,65–73` | 新记录存在且照片长期缺失时重试不收敛，旧餐保留，可能出现重复餐食显示及反复维护。现有 `missing_thumbnail` 测试复现两轮仍 pending。 | 后续设计可恢复终态或人工处置。可延期，建议接受保留旧餐食的现有策略。 |
| claimNextJob 照片状态，`mealRepository.ts:133–164` → `jobRunner.ts:187–195` | SQL JOIN 照片但未筛选 `p.status`。本轮临时 SQLite 复现 missing 元数据仍被领取，attempts 变为 1，剩余请求仍为 3。实际文件缺失时 worker 在预留和联网前结束。已知缺失状态会增加本地处理或产生状态差异，未观测到额外收费。 | 后续统一领取筛选与缺图终态，避免仅加 WHERE 后遗留排队任务。可延期，建议接受。 |
| 活动餐食自由文本，`mealRepository.ts:236,492,840` → `mealTaskPrivacy.ts:24–33` | 任务说明和已脱敏的模型诊断摘录仍可在活动餐食终态后留存。源码写入与删餐清理谓词可复核，测试验证删餐清除。可延长本地隐私文本保留期，未发现生产 UI 直接展示诊断摘录。 | 明确保留策略和最短期限。可延期，建议作为隐私技术债由负责人确认，若发布政策要求终态清除则发布前完成。 |
| Release dev-client 类，`app.json:31–33` → 历史 release DEX | 本轮只读旧 APK 的 classes.dex 仍含 DevLauncherPackage/DevMenuPackage，旧合并 Manifest 未找到 DevLauncher/DevMenu Activity。包体和攻击面卫生，当前 D0 正式 APK 无新证据。 | 源码合并可延期，建议接受为工程债；发布时复核候选包可达性和组件暴露。 |
| 版本漂移，`package.json:3–4` → `app.config.cjs:7–10` 与本机 `android/app/build.gradle:95–96` | Expo 来源为 0.3.1/17，本地被 Git 忽略的生成 Gradle 与历史 APK metadata 均为 0.2.1/6。低 versionCode 覆盖高版本会被拒。 | 可延期至发布准备，源码合并可接受，正式发布前必须统一并验证递增。 |
| 识别摘要与覆盖率，`foodRecognition.ts:34–39`、`application/recognitionResult.ts:3`、`package.json` | 识别摘要仍在 Infrastructure，Application 转导出。架构守卫和定向测试已补上，仍缺覆盖率基线。源码/脚本可复核，未证实用户功能异常。 | 两项可延期，建议接受为边界与测试度量债。 |

<a id="report-architecture-remediation-d-final-audit-7-最终问题分级与发布门槛"></a>
### 7. 最终问题分级与发布门槛

- **P0**。未发现可证实的数据损坏、丢失或严重安全问题。
- **P1**。延续 C-Final 的发布升级身份风险。历史本地 Gradle 的 release 使用 debug signingConfig，历史 APK 版本与 Expo 版本源不同，`eas.json` 没有仓库定义的 production profile。构建签名与 Android 覆盖安装身份尚未闭环。当前证据来自本地配置、历史产物和前轮验收，当前设备状态未复测。未发现新的 P1 运行时代码回归。
- **P2**。D0 原两个直接依赖问题关闭。剩余 P2 是守卫的传递依赖覆盖缺口，证据为本轮 Feature → UI 转导出 → Infrastructure 的临时副本反向实验。维护者应明确接受当前直接边保证，或要求补足中转层规则后再合并。
- **P3**。见第 6 节，均记录当前证据、用户影响和延期条件。

正式 APK 发布前需要固定正式构建 profile、签名连续性、包身份与单调递增的 versionCode，核验覆盖安装及备份/恢复路径。使用经过核实的真实旧库样本验证 v8 → v9 数据与引用保留。使用当前正式签名且启用 R8 的候选 APK 验证 PictureRef、ImageRef、释放和正常场景画质/EXIF，再补 Picker 回退、真实权限失效和批次部分失败验收。隔离包、历史 APK 和合成库都各有独立证据边界。

<a id="report-architecture-remediation-d-final-audit-8-当前验证结果"></a>
### 8. 当前验证结果

`npm run verify` 退出 0。TypeScript、AST 守卫、Node 520 项、Jest 31 套件共 289 项、401 文件密钥扫描和当前生产 Metro Bundle 均通过。ESLint 零错误，有既有的 `__tests__/ui/records-injection.test.tsx:2` 未使用变量警告。`git diff --check` 和 `git diff master...HEAD --check` 通过。额外反向探针与 SQLite 复现均在临时环境执行。

报告留在工作区供人工评审。

---

<a id="report-refactor-lifecycle-integration"></a>
## 保存卸载后队列恢复补充验证

<a id="report-refactor-lifecycle-integration-保存卸载后队列恢复补充验证"></a>

本次从 `b4a37f7` 开始。工作区原有未跟踪文件 `.workbuddy/memory/2026-11-06.md` 和两条 stash 均保留。

在 `photo-submit-guards.test.tsx` 中新增一项跨生命周期集成测试。测试使用同一个临时 SQLite 连接和文件目录，真实 App 启动恢复、队列执行器、配置读取器和配置门禁，使用受控 NativeConfig 快照和 Mock 传输。未模拟操作系统进程终止或关闭后重新打开数据库。

测试先创建无授权 queued 任务并验证 Key，再阻塞照片压缩，卸载 App，释放压缩并等待文件、任务和逐任务授权写入。确认卸载后相机组件没有再次渲染、队列没有调度、没有发送或预留请求，授权额度为 3，授权 Key 实例与当前已验证实例相同。

测试模拟 NativeConfig 进程标识变化，重新挂载 App 并等待真实启动调度。首次配置门禁阻止发送，额度仍为 3，请求预留为零。随后模拟合法后台到前台的序列递增，真实队列发送一次 Mock 请求，数据库请求记录指向已授权任务。重复运行前台及网络恢复触发后请求仍为一次，原未授权任务仍为 queued。

`npm run verify` 通过。Node 466/466，14 suites，0 skip。Jest/RNTL 212/212，20 suites，0 skip。TypeScript、ESLint、密钥扫描通过，扫描 632 个文件。测试仅使用临时数据及 Mock 传输。

Android 原生回调、系统终止进程后的重开数据库和设备上的恢复仍待人工或专门设备测试。此次未修改生产代码、构建 APK、操作手机、调用真实 DeepSeek 或推送远程。
