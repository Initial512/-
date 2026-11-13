# 代码审查与整改历史

合并日期：2026-11-10。收录多轮代码审查、全库审计及整改复核。每份结论保留其原始审查时点。

本册保留原报告正文、结论和证据范围；只调整标题层级，并把报告间的 Markdown 链接改为本册锚点。历史测试结果只代表各自报告日期和基线，当前产品版本及发布状态以 [产品基线](PRODUCT_BASELINE.md) 与 [APK 索引](ANDROID_APK_INDEX.md) 为准。

## 收录报告

- [轻食记 AI 健康管理 App — 独立代码审查报告](#report-codereview2026-11-08) — `CODE_REVIEW_2026-11-08.md`
- [CODE-REVIEW FIX-1 修复报告](#report-codereviewfix2026-11-08) — `CODE_REVIEW_FIX_2026-11-08.md`
- [CODE REVIEW FIX-1.1 整改与业务回归报告](#report-codereviewfix11) — `CODE_REVIEW_FIX_1_1.md`
- [轻食记｜全项目独立代码审计报告](#report-fullcodebaseaudit2026-11-09) — `FULL_CODEBASE_AUDIT_2026-11-09.md`
- [轻食记｜2026-11-09 全量独立代码审查](#report-independentcodereview2026-11-09) — `INDEPENDENT_CODE_REVIEW_2026-11-09.md`
- [轻食记第一轮审计整改](#report-auditremediation12026-11-09) — `AUDIT_REMEDIATION_1_2026-11-09.md`
- [AUDIT-REMEDIATION-1 独立代码复审](#report-auditremediation1independentreview) — `AUDIT_REMEDIATION_1_INDEPENDENT_REVIEW.md`
- [AUDIT-REMEDIATION-1 FIX-2](#report-auditremediation1fix2) — `AUDIT_REMEDIATION_1_FIX2.md`
- [AUDIT-REMEDIATION-1 FIX-2 最终独立复审](#report-auditremediation1fix2finalreview) — `AUDIT_REMEDIATION_1_FIX2_FINAL_REVIEW.md`
- [AUDIT-REMEDIATION-1 FIX-3](#report-auditremediation1fix3) — `AUDIT_REMEDIATION_1_FIX3.md`
- [AUDIT-REMEDIATION-1 最终收口报告](#report-auditremediation1finalcloseout) — `AUDIT_REMEDIATION_1_FINAL_CLOSEOUT.md`
- [轻食记 AI 健康管理 App — 独立代码审计报告（LATEST）](#report-independentcodereviewlatest) — `INDEPENDENT_CODE_REVIEW_LATEST.md`

---

<a id="report-codereview2026-11-08"></a>
## 轻食记 AI 健康管理 App — 独立代码审查报告

<a id="report-codereview2026-11-08-轻食记-ai-健康管理-app-独立代码审查报告"></a>

- 报告日期：2026-11-08
- 审查对象：今日全部已提交代码改动 + 工作区未跟踪文档
- 固定基线：`b9655934bdf80727151aeee5840686e4d59a32a7`（2026-11-07 20:24）
- 固定目标：`97ba69e0526e875fe7e1e798280e5b973a283e2f`（2026-11-08 20:05，versionCode 22）
- 审查方式：只读静态审查 + 现有自动化验证；未修改任何源码、测试或配置；未执行 git reset / checkout / stash / clean；未提交或推送；未构建 APK；未发起任何真实 DeepSeek 请求。
- 最终结论：**PASS WITH WARNINGS**

---

<a id="report-codereview2026-11-08-1-审查摘要"></a>
### 1. 审查摘要

今日 13 个提交把「份量证据重估」「未估算状态」「每道菜摄入比例」「追加照片独立识别页」「相册原拍摄时间」「键盘避让与 UI 收尾」串成了一条完整链路。核心方向正确，数据库迁移、事务边界、追加幂等与费用授权路径总体保持原有约束，`npm run verify` 全量通过。

本次共确认 10 个非阻断问题：**0 个 P0、0 个 P1、5 个 P2、5 个 P3**。

最需要关注的是：

1. **仅含「未估算食物」的餐食在详情页没有任何恢复入口**：不能补充说明、不能重新识别、不能重拍，只剩返回或删除。
2. **追加照片自动合并成功后，原照片的「未计入」证据（共享菜、整份菜提示）从详情/首页消失**：营养未被重复统计，但 FOOD-2 的核心信息被新任务的 `result_json` 覆盖。
3. **单张照片的「重新识别」会把用户已选的 ¼/½ 份静默重置为 1 份**，并在无提示的情况下改变当日热量；多张照片的局部纠正却会保留比例，行为不一致。
4. **追加照片在 Key 已验证时会自动授权并立即发送**：正常路径不展示费用确认页，但相机文案仍写「保存后需单独确认费用」，费用透明度与实现不一致（此自动授权行为早于今日，但今日的独立识别页文案没有对齐）。
5. **v5/v6 之前的旧餐食追加照片时，可能先完成付费识别，再在合并阶段因 source 字段缺失失败**，只能放弃新增食物。

P3 集中在提示词契约（20 项上限口径、`excluded_items` 未定义、示例字段位置）、缺少 portion 的宽松兼容、输出 token 上限与截断处理、记录时间来源提示缺失，以及旧 `timeSource` 字段失效。

没有发现 P0/P1 级的密钥泄露、费用失控、重复计费、重复营养统计或核心导航中断。发布建议见第 12 节。

---

<a id="report-codereview2026-11-08-2-本次实际审查的代码范围"></a>
### 2. 本次实际审查的代码范围

<a id="report-codereview2026-11-08-2-1-真实审查范围"></a>
#### 2.1 真实审查范围

- 审查的是今日已提交的 13 个提交（`b965593..97ba69e`），不是仅看最新一个提交。
- 工作区在审查时为干净状态；跟踪文件与目标提交一致。
- 未跟踪文件共 5 份，均为 `docs/reports/` 下的交付/验收文档（含本次新出现的 `ui-final-android-acceptance.md`），属于文档而非代码，未纳入代码缺陷判定。
- 未发现历史未提交的代码改动；因此不存在「本次改动与历史改动混在一起」的情况。
- 基线经过确认：`b965593` 是今日第一个提交 `7d9c93f` 的父提交，且今日提交连续、无分叉。

<a id="report-codereview2026-11-08-2-2-今日提交清单"></a>
#### 2.2 今日提交清单

| 提交 | 时间 | 内容 |
| --- | --- | --- |
| `7d9c93f` | 16:29 | feat(nutrition): improve portion estimation reliability |
| `f344cce` | 16:30 | chore(release): prepare Android acceptance build 0.3.3 |
| `d73e2a9` | 18:30 | fix(nutrition): retain recognized food without an intake estimate |
| `af42e91` | 18:30 | feat(nutrition): add per-dish intake portions |
| `3a81f3a` | 18:31 | feat(ui): refine first-run and profile onboarding |
| `47c1455` | 18:31 | style(brand): tint the launcher icon light blue |
| `ebdd012` | 18:31 | chore(release): prepare Android acceptance build 0.3.4 |
| `77bbc72` | 18:55 | fix(ux): improve meal photo append flow and keyboard handling |
| `f9f25da` | 18:55 | chore(release): prepare Android acceptance build 0.3.5 |
| `5c4a77b` | 19:58 | fix(records): prefer original photo capture time |
| `0b2323a` | 20:01 | fix(records): retain capture timezone for backfills |
| `9be68f8` | 20:01 | fix(ui): polish recognition and health screens |
| `97ba69e` | 20:05 | chore(release): prepare Android acceptance build 0.3.6 |

<a id="report-codereview2026-11-08-2-3-重点审查文件"></a>
#### 2.3 重点审查文件

- 识别与份量：`src/domain/recognition/foodRecognition.ts`、`portionEvidence.ts`、`portionValidation.ts`、`src/infrastructure/deepseek/visionRequest.ts`、`portionExamples.ts`、`foodRecognition.ts`、`src/application/jobRunner.ts`
- 份量选择：`src/domain/meals/intakePortion.ts`、`src/infrastructure/persistence/mealRepository.ts`（`setFoodIntake` / `completeJob` / `findMealRecord`）、`appendPhotoRepository.ts`、`replacePhotoRepository.ts`、`recognitionFoodValues.ts`、`dashboardRepository.ts`、`sqlFragments.ts`、`mealEditing.ts`
- 追加照片：`src/features/meals/AppendRecognitionScreen.tsx`、`RecognitionProgressScreen.tsx`、`src/app/screens/MealRoute.tsx`、`src/app/navigation/stack.ts`、`src/app/usePhotoCapture.ts`、`src/app/useMealDetail.ts`、`src/application/mealDetail.ts`、`mealAppend.ts`、`appendMealPhoto.ts`
- 时间来源：`src/domain/time/photoCaptureTime.ts`、`src/app/overlays/CameraOverlay.tsx`、`submitPhoto.ts`、`RecordsScreen.tsx`、`recordsModel.ts`、`modules/photo-temp/`（Android 原生 EXIF）
- UI：`MealResultScreen.tsx`、`MealCameraScreen.tsx`、`HealthProfileScreen.tsx`、`ProfileSummary.tsx`、`ProfileWizardStep.tsx`、`OnboardingUI.tsx`、`StaticScreens.tsx`、`Sheet.tsx`、`Texture.tsx`
- 测试：`__tests__/portion-estimation.test.ts`、`photo-capture-time.test.ts`、`append-photo.test.ts`、`retake-recovery.test.ts`、`__tests__/ui/*`

---

<a id="report-codereview2026-11-08-3-git-状态与改动统计"></a>
### 3. Git 状态与改动统计

<a id="report-codereview2026-11-08-3-1-状态"></a>
#### 3.1 状态

- `git status --porcelain`：仅 5 个未跟踪文档，无暂存、无未暂存代码改动。
- `git diff`：空。
- `git diff --cached`：空。
- 没有执行任何会改变工作区或历史的 Git 命令。

<a id="report-codereview2026-11-08-3-2-改动统计-b965593-97ba69e"></a>
#### 3.2 改动统计（`b965593..97ba69e`）

| 范围 | 文件数 | 变更 |
| --- | --- | --- |
| 生产源码 + Android 原生模块（`src/`、`modules/`） | 49 | +921 / -166 |
| 测试（`__tests__/`） | 20 | +745 / -41 |
| 文档、品牌资源、版本与锁文件 | 6 | 文档新增/图片二进制/版本号 |
| 合计 | 75 | +1698 / -212 |

<a id="report-codereview2026-11-08-3-3-不属于今日代码改动的内容"></a>
#### 3.3 不属于今日代码改动的内容

- `docs/reports/food-1-portion-estimation.md`、`food-1-device-acceptance-prep.md`、`ux-2-ui-and-photo-flow.md`、`ux-2-android-acceptance.md`、`ui-final-android-acceptance.md` 均为未跟踪文档，不作为代码审查对象。
- `package.json` / `package-lock.json` 的 versionCode 与版本号变更属于发布配置，不做功能性判定；`wave1.test.ts` 对版本一致性已有断言。

---

<a id="report-codereview2026-11-08-4-问题清单"></a>
### 4. 问题清单

<a id="report-codereview2026-11-08-4-0-汇总"></a>
#### 4.0 汇总

| 编号 | 等级 | 标题 | 置信度 |
| --- | --- | --- | --- |
| F-01 | P2 | 仅含未估算食物的详情页没有任何恢复入口 | 2/2 |
| F-02 | P2 | 追加合并后原照片的未计入证据与份量警告从 UI 消失 | 2/2 |
| F-03 | P2 | 单张照片重新识别静默重置已选摄入比例 | 2/2 |
| F-04 | P2 | 追加照片自动授权发送，但无费用确认且文案称需单独确认 | 2/2 |
| F-05 | P2 | v6 前旧餐食追加照片可能先付费、后合并失败 | 2/2 |
| F-06 | P3 | 提示词 `food_items` 上限与校验器合计上限口径不一致 | 2/2（分级分歧） |
| F-07 | P3 | 新响应缺 `portion` 时仍按 AI 营养计入 | 1/2（存在分歧） |
| F-08 | P3 | 提示示例把 `preparation` 放进 `portion` 片段 | 2/2 |
| F-09 | P3 | 记录列表不再提示时间来源，导入回退无法区分 | 2/2 |
| F-10 | P3 | 2048 输出 token 上限与新版提示不匹配，无截断处理 | 2/2（待真机验证） |

<a id="report-codereview2026-11-08-4-1-p0-严重问题"></a>
#### 4.1 P0 — 严重问题

无。

<a id="report-codereview2026-11-08-4-2-p1-高优先级"></a>
#### 4.2 P1 — 高优先级

无已确认的 P1。识别失败一律保留原记录，未发现营养重复统计、密钥泄露或费用失控路径。

<a id="report-codereview2026-11-08-4-3-p2-中优先级"></a>
#### 4.3 P2 — 中优先级

<a id="report-codereview2026-11-08-f-01-仅含未估算食物的详情页没有任何恢复入口"></a>
##### F-01 仅含未估算食物的详情页没有任何恢复入口

- 等级：P2（2/2 确认）
- 文件与行：
  - `src/features/meals/MealResultScreen.tsx:140`（`canRetake` 要求 `!unestimated.length`）
  - `src/features/meals/MealResultScreen.tsx:232-236`（详情主操作只有 append / retake / back）
  - `src/features/meals/MealResultScreen.tsx:355`（「不对？补充说明」仅在 `displayFoods.length` 时渲染）
  - `src/features/meals/MealResultScreen.tsx:473-480`（菜单只有改日期、改餐次、删除）
  - `src/features/meals/mealStatus.ts:87`（`suggestsRetake` 不覆盖 `recognized_unestimated`）
- 复现条件：识别结果 `food_items=[]`、`excluded_items` 仅含 `shared`/`uncertain` 菜品（例如桌中共享的烤鱼或火锅），餐食状态为 `recognized_unestimated`，进入餐食详情。
- 根因：新状态 `recognized_unestimated` 只影响文案与列表；恢复入口仍按「有可计入食物（hasFoods）」和「有 displayFoods」判断。`onCorrect` 只能由 `MealResultScreen.tsx:355` 的链接打开，而该链接要求 `displayFoods.length > 0`；`canRetake` 又被 `!unestimated.length` 排除；菜单里没有重新识别入口。
- 实际影响：用户能看到共享菜名称与「营养未估算」，但无法补充说明、无法重新识别、无法追加照片，也无法重新拍摄，除非删除整条记录。对 FOOD-2 的「保留证据、不误导」目标形成闭环缺口。
- 推荐修复：当 `unestimated.length > 0` 时也允许打开「补充说明」重识别（失败仍保留原结果），或增加一个非破坏性的「重新识别这一餐」入口；删除应保持显式二次确认。不要用「重新拍摄」直接删除证据。
- 是否需要回归测试：需要。新增 UI 用例：仅共享菜结果 → 详情显示「不对？补充说明」/重新识别入口，截图/重识别不删除记录，失败后原证据仍在。

<a id="report-codereview2026-11-08-f-02-追加合并后原照片的未计入证据与份量警告从-ui-消失"></a>
##### F-02 追加合并后原照片的未计入证据与份量警告从 UI 消失

- 等级：P2（2/2 确认）
- 文件与行：
  - `src/infrastructure/persistence/appendPhotoRepository.ts:81-83`（只复制 `food_items`）
  - `src/infrastructure/persistence/appendPhotoRepository.ts:93`（把追加任务的 `result_json` 写回该 job）
  - `src/infrastructure/persistence/sqlFragments.ts:15-19`（`activeResultJson` 在 append accepted 后优先返回最新追加结果）
  - `src/features/meals/MealResultScreen.tsx:115-123`（`recognition` 与 `unestimated` 仅来自 active `result_json`）
- 复现条件：餐食 A 的原照片识别出「米饭 + 共享的香辣烤鱼（excluded）」；随后追加照片 B 并识别成功、自动合并为 accepted；重新打开餐食详情或首页最近一餐。
- 根因：`excluded_items`、`portion_warning`、`uncertainty_notes` 只存在于各任务自己的 `result_json`，没有跨任务持久化；追加合并只把旧 `food_items` 复制到新 revision，而 `activeResultJson` 会把「最新 accepted append」当作识别证据来源。于是详情页只展示追加照片的排除项。
- 实际影响：已计入热量不变，也不会重复统计；但原照片的「部分食物未计入」「整道菜为粗略估算」等提示、以及首页的未估算菜名会丢失。用户可能误以为共享菜已被计入或已被移除。
- 推荐修复：在合并/展示层聚合已接受任务的 `excluded_items` 与 `portion_warning`，或把排除证据按 photo/job 持久化；UI 明确标注证据来自哪张照片。禁止仅靠 `activeResultJson` 表达跨照片证据。
- 是否需要回归测试：需要。原照片含 excluded、追加照片成功的合并用例，断言详情仍显示原 excluded 名称、`portion_warning` 与热量未被重复计入。

<a id="report-codereview2026-11-08-f-03-单张照片重新识别静默重置已选摄入比例"></a>
##### F-03 单张照片重新识别静默重置已选摄入比例

- 等级：P2（2/2 确认；需产品确认是否接受）
- 文件与行：
  - `src/infrastructure/persistence/mealRepository.ts:248-252`（单照片纠正创建普通 `recognize_photo` 任务）
  - `src/infrastructure/persistence/mealRepository.ts:443-451`（`completeJob` 删除该餐全部 active 食物并重建，新行未写 `intake_ratio`，使用迁移默认 1）
  - `src/features/meals/MealResultScreen.tsx:493-495`（纠正确认文案只提示费用，不提示比例重置）
  - `src/infrastructure/persistence/replacePhotoRepository.ts:74-75`（多照片局部纠正会复制 kept 食物的 `intake_ratio`）
- 复现条件：某餐有 1 张照片、用户把某一食物设为 ½ 或 ¼；点击「不对？补充说明」并确认重新识别；识别成功。
- 根因：单张照片纠正走普通识别任务，`completeJob` 直接替换整餐食物快照；新 `food_items` 使用迁移列默认 1。多照片纠正走 replace 流程，会复制未移除食物的比例，因此两条路径不一致。文档 `food-3-portion-selection.md` 声明「新菜品从 1 开始」，但未区分「同一道菜被重新识别」。
- 实际影响：用户设置的 ½ 变回 1 份，该餐与当日总热量、宏量在无提示的情况下翻倍；用户可能认为纠正只改了识别内容。影响仅限单照片纠正/成功重试路径。
- 推荐修复：在纠正确认中明确提示「重新识别会按新结果重置每道菜比例」；或对同名/同来源候选保留原比例；多照片与单照片路径至少保持一致的产品规则。
- 是否需要回归测试：需要。数据层用例：½ 份 → 单照片纠正成功 → 断言新快照比例与产品预期一致（若要保留则断言 ½）；UI 用例：确认文案包含比例重置提示。

<a id="report-codereview2026-11-08-f-04-追加照片自动授权发送-但无费用确认且文案称需单独确认"></a>
##### F-04 追加照片自动授权发送，但无费用确认且文案称需单独确认

- 等级：P2（2/2 确认；属费用透明度/交互一致性问题）
- 文件与行：
  - `src/app/usePhotoCapture.ts:117-125`（`appendMealPhoto` 成功后直接 `tryAuthorizeAppendedJob`，成功即 `runQueue`）
  - `src/app/usePhotoCapture.ts:191`（append 分支 `reviewPhoto` 直接 `save`，不展示 review sheet）
  - `src/features/meals/MealCameraScreen.tsx:126`（appendMode 文案仍写「保存后需单独确认费用」）
  - `src/features/meals/MealResultScreen.tsx:496-499`（「添加照片」入口无费用说明）
  - `src/application/mealAppend.ts:65-71`（自动授权默认 3 次请求额度）
- 复现条件：已配置并验证 Key；在餐食详情点「添加照片」→「拍照添加」→ 按下快门。照片保存成功后，App 直接在后台授权并发送 DeepSeek 请求；正常成功路径不会展示相机 review sheet，因此不会看到「保存后需单独确认费用」。
- 根因：追加照片的自动授权是既有行为；本次 UX-2 将其改成独立识别页后，页面默认展示「等待识别/正在识别」，文案却仍承诺「保存后需单独确认费用」。添加照片入口本身没有费用提示。
- 实际影响：用户可感知的「最后一次明确动作」是拍照/选图，而不是「同意并识别」；费用透明度与新建餐食流程不一致。是否构成产品认可的授权需要产品确认；当前未发现重复计费或无限重试。
- 推荐修复：二选一：（1）在添加照片前或识别页明确展示费用与请求次数，并把「保存后需单独确认费用」改为与实际一致；（2）对追加照片也要求显式费用确认。若维持自动授权，应保证所有入口都有可见的费用告知。
- 是否需要回归测试：需要。UI 用例：追加照片成功路径显示费用告知/确认；若改为需确认，断言未确认前不调用 `runQueue`。

<a id="report-codereview2026-11-08-f-05-v6-前旧餐食追加照片可能先付费-后合并失败"></a>
##### F-05 v6 前旧餐食追加照片可能先付费、后合并失败

- 等级：P2（2/2 确认；影响范围限于 v5/v6 之前的历史活动食物）
- 文件与行：
  - `src/infrastructure/persistence/appendPhotoRepository.ts:79`（`resolveAppend` 调用 `loadFoodAttribution`）
  - `src/infrastructure/persistence/foodAttributionRepository.ts:3-8`（source 字段缺失直接抛错）
  - `src/application/appendMealPhoto.ts:30`（创建追加任务前只调用 `assertMealCanChangePhotos`，不检查 source 完整性）
  - `src/infrastructure/persistence/appendPhotoRepository.ts:13-26`（`assertMealCanChangePhotos` 不检查 source 字段）
- 复现条件：打开一条 v5 时代创建、仍带 active 食物但 `source_photo_id/source_job_id/candidate_index` 为 NULL 的旧餐食；追加一张新照片并完成识别。
- 根因：v5→v6 迁移按设计保留旧行的 NULL source 字段；`resolveAppend` 合并前要求完整来源，但任务创建与授权阶段没有预检。识别可以先完成并计费，合并阶段才抛错；`acceptPendingAppend` 的错误被吞掉，只留下 pending。
- 实际影响：付费识别已完成，但新增食物无法并入；用户只能「全部放弃」，照片仍留在这餐。旧餐食的追加功能在付费后才暴露不可用。
- 推荐修复：在 `appendMealPhoto` / 授权前预检当前 revision 的来源完整性；不满足时直接说明旧记录不支持追加，不创建任务或不授权。也可为旧行补齐来源或提供只读降级。
- 是否需要回归测试：需要。迁移后旧行追加：创建任务前被阻止，或至少不发出付费请求；现有 `source-v6.test.ts` 只验证 `loadFoodAttribution` 抛错，未覆盖 App 层追加流程。

<a id="report-codereview2026-11-08-4-4-p3-低优先级"></a>
#### 4.4 P3 — 低优先级

<a id="report-codereview2026-11-08-f-06-提示词-fooditems-上限与校验器合计上限口径不一致"></a>
##### F-06 提示词 `food_items` 上限与校验器合计上限口径不一致

- 等级：P3（2/2 确认存在；验证者分级分歧 P2/P3，本报告取 P3）
- 文件与行：
  - `src/infrastructure/deepseek/visionRequest.ts:27-33`（JSON 结构只定义 `food_items`，约束写「food_items 最多 20 项」）
  - `src/domain/recognition/foodRecognition.ts:179-183`（允许 `food_items` 单项 ≤20，但要求 `food_items + excluded_items` 总数 ≤20）
- 复现条件：模型按提示词返回 18 个计入食物 + 4 个 `excluded_items`，或 `food_items` 20 项再附 `excluded_items`。
- 根因：提示词没有定义 `excluded_items` 容器；校验器按合计 20 判失败。解析失败被归类 `response_parse`，按 `jobPolicy` 不自动重试。
- 实际影响：已付费请求可能直接失败，用户只看到「识别结果暂时无法可靠解析」；触发依赖模型输出未文档化的 `excluded_items` 数组，概率未验证。
- 推荐修复：提示词明确说明总项数上限与 `excluded_items` 结构；或校验器只对 `food_items` 限 20、对排除项单独限额，并保证两边口径一致。
- 是否需要回归测试：需要。构造「20 个 food_items + 1 个 excluded」「18+4」的响应，断言解析结果与提示口径一致。

<a id="report-codereview2026-11-08-f-07-新响应缺-portion-时仍按-ai-营养计入"></a>
##### F-07 新响应缺 `portion` 时仍按 AI 营养计入

- 等级：P3（1/2 确认；存在明确分歧，需产品确认）
- 文件与行：
  - `src/domain/recognition/foodRecognition.ts:165`（`portion` 可选）
  - `src/application/jobRunner.ts:284`（只对新 provider 响应调用 `estimateRecognizedMeal`）
  - `src/domain/recognition/portionValidation.ts:123-127`（无 `portion` 时原样 push，仅置 `portion_warning`）
  - `src/application/jobRunner.ts:285`（仅检查四项营养非空即可入库）
- 复现条件：模型因截断或不合规输出省略了 `portion`，但保留了 `kcal/protein_g/fat_g/carbs_g`。
- 根因：`portion` 在结构校验中可选；重估器把「无 portion」当作旧格式兼容路径，原样信任 AI 营养。该函数实际只在新的 provider 响应路径调用，旧库快照不会经过它。
- 实际影响：未经验证的 AI 热量可进入当日汇总；UI 只显示一句「结果为粗略估算」提示。若按文档「旧格式兼容」理解，这是有意降级；若按 FOOD-1 目标理解，这是需要收紧的漏口。
- 验证分歧：一名验证者认为这是文档与测试明确覆盖的兼容设计（`portion-estimation.test.ts` 的旧结构回放、FOOD-1 报告第 37 行），另一名确认新响应缺 portion 会被计入。按 1/2 保留，建议产品确认是否允许该降级。
- 推荐修复：若只承诺新协议，则把缺失 `portion` 的**新响应**判为 `response_parse` 或作为 `uncertain` 排除；若要保留旧格式兼容，应明确限制其仅用于历史快照或显式迁移路径。
- 是否需要回归测试：需要。新响应缺 portion → 不应进入日汇总（或明确断言可进入并标注来源）。

<a id="report-codereview2026-11-08-f-08-提示示例把-preparation-放进-portion-片段"></a>
##### F-08 提示示例把 `preparation` 放进 `portion` 片段

- 等级：P3（2/2 确认；待模型真机验证）
- 文件与行：
  - `src/infrastructure/deepseek/portionExamples.ts:6`、`:8`（示例片段对象内出现 `"preparation":"煎"` / `"水煮"`）
  - `src/domain/recognition/foodRecognition.ts:162`（顶层 `preparation` 必须是字符串）
  - `src/domain/recognition/portionEvidence.ts:7-15`（只读取 group/region/scope/kind/size/count/unit_g/basis，忽略多余键）
- 复现条件：模型模仿示例片段，将 `preparation` 放进 `portion`，而没有在食物项顶层输出 `preparation`。
- 根因：示例与真实 JSON 结构不完全一致；示例注释虽说明是「结构片段」，但仍把非 portion 字段放进 portion 形状的对象里。
- 实际影响：顶层 `preparation` 缺失会导致整条响应解析失败（已付费、不重试）；或至少丢失烹饪方式，影响「白米饭/水煮蛋」参考匹配与做法冲突提示。实际触发率需真机采样。
- 推荐修复：把示例中的 `preparation` 移到食物项顶层；或在 `portionEvidence` 中显式忽略并提示模型，确保示例与 schema 一致。
- 是否需要回归测试：需要。用示例片段形状构造模型响应，断言解析器按预期处理而不整响应失败。

<a id="report-codereview2026-11-08-f-09-记录列表不再提示时间来源-导入回退无法区分"></a>
##### F-09 记录列表不再提示时间来源，导入回退无法区分

- 等级：P3（2/2 确认）
- 文件与行：
  - `src/features/records/RecordsScreen.tsx:130`（只渲染 `r.time`）
  - `src/features/records/recordsModel.ts:13`、`:24`（仍计算 `timeSource`，但无 UI 使用方）
  - `src/domain/time/photoCaptureTime.ts:11`（无 EXIF 时回退到 `now` = 导入时间）
  - `src/application/submitPhoto.ts:61-62`（只写时间戳和时区，没有记录时间来源）
- 复现条件：从系统相册选择一张没有 `DateTimeOriginal`/`OffsetTimeOriginal` 的照片，保存后在记录详情/列表查看。
- 根因：本次移除了「可能是导入时间」标签；`capture_source` 只能区分 camera/library，不能区分「EXIF 拍摄时间」与「导入时间回退」。因此无法准确决定是否显示提示，最终选择完全不显示。
- 实际影响：列表时间可能仍是导入时刻，但用户无法分辨；回补历史照片的时间可信度提示消失。不影响统计日计算本身（时间戳和时区仍一致落库）。
- 推荐修复：持久化时间来源（如 `exif` / `import_fallback` / `backfill`），只在 `import_fallback` 时显示提示；或至少保留 `capture_source=library` 且未读到 EXIF 时的提示。同步清理未使用的 `timeSource`。
- 是否需要回归测试：需要。无 EXIF 相册照片 → 列表显示导入时间提示；有 EXIF → 不显示提示且时间正确。

<a id="report-codereview2026-11-08-f-10-2048-输出-token-上限与新版提示不匹配-无截断处理"></a>
##### F-10 2048 输出 token 上限与新版提示不匹配，无截断处理

- 等级：P3（2/2 确认风险；触发概率待真机验证）
- 文件与行：
  - `src/infrastructure/deepseek/config.ts:12`（`MAX_COMPLETION_TOKENS = 2048`）
  - `src/infrastructure/deepseek/visionRequest.ts:89`（`max_tokens` 使用该值）
  - `src/application/jobRunner.ts:304-317`（保存 `finishReason`，但未处理 `length`）
  - `src/infrastructure/deepseek/client.ts:171`（`finishReason` 解析后仅落库）
- 复现条件：一顿复杂多菜照片（接近 20 项）需要返回每项的 `portion`、`basis`、视觉证据和四项营养，输出接近或超过 2048 token。
- 根因：新提示的每项输出字段明显增多，但输出额度沿用旧值；截断后的 JSON 无法解析，按 `response_parse` 失败，且该错误类不自动重试。
- 实际影响：复杂餐食可能付费后拿不到结果，用户看到解析失败；当前无重试或降级输出。FOOD-1 报告已把该点列为待真机核对。
- 推荐修复：评估提高 `max_tokens`（或压缩输出 schema），在 `finish_reason=length` 时给出明确文案并允许一次受控重试/手动重试；加入合成大响应测试。
- 是否需要回归测试：需要（不调用真实 API）。构造接近上限的 20 项响应，断言解析行为；真机阶段再记录实际 completion_tokens。

---

<a id="report-codereview2026-11-08-5-food-系列业务逻辑审查"></a>
### 5. FOOD 系列业务逻辑审查

<a id="report-codereview2026-11-08-5-1-food-1-食物识别与份量证据"></a>
#### 5.1 FOOD-1：食物识别与份量证据

已验证正确的部分：

- `food_items` 与 `excluded_items` 在结构校验阶段按 `portion.scope` 明确分流：`meal`/`whole_dish` 进入食物项，`background`/`shared`/`uncertain`/`duplicate` 进入排除项；排除项缺少 portion 会导致整响应失败，避免静默进入营养。
- 同组、重复覆盖、同区域同视觉证据的候选会在 `estimateRecognizedMeal` 中去重；背景与重复项不会进入营养快照。
- 共享菜、整道菜、个人摄入不明有区分：`shared`/`uncertain` 保留名称与证据但不计入；`whole_dish` 要求视觉依据、非零重量区间、可信能量密度，缺一即降为排除。
- 空餐具/广告文字/无食物图片：`unreliable_image` 与空 `food_items` 分开处理，`no_food` 不会升级为已识别；FOOD-2 测试覆盖「广告菜名」场景。
- JSON 解析失败、校验失败、缺少营养、`result_save` 分别有独立错误类；`result_save` 明确不触发再次付费请求。
- 结构化数量/单件重量、异常密度、做法冲突、USDA 白饭/水煮蛋参考等已有回归用例。

问题：F-06（提示/校验上限口径）、F-07（缺 portion 的兼容路径）、F-08（示例字段位置）。均不影响正常合规响应，但在边界/模型不合规时可能浪费已付费请求或计入未验证营养。

<a id="report-codereview2026-11-08-5-2-food-2-未估算状态"></a>
#### 5.2 FOOD-2：未估算状态

- `describeMealStatus` 已把 `unestimatedCount` 放在 `candidateCount === 0` 之前，修复了「没有识别出食物」和「部分食物未计入」同时出现的问题。
- 仅含排除项时显示 `recognized_unestimated`、保留名称/视觉证据/做法/排除原因，且不计入今日估算；重开详情仍可读（`excluded_items` 存在结果 JSON 中）。
- 有可计入食物 + 部分排除时显示 `estimated`，详情额外提示「部分食物……暂未计入」；首页标题不会被误写为「没有识别出食物」。
- `canDiscardForRetake` 与 `canRetake` 都要求 `unestimated` 为空，避免重拍直接清掉证据。
- 问题：F-01（仅未估算时无恢复入口）与 F-02（追加后原证据丢失）破坏了 FOOD-2 的可用闭环与证据连续性。

<a id="report-codereview2026-11-08-5-3-food-3-每道菜独立摄入比例"></a>
#### 5.3 FOOD-3：每道菜独立摄入比例

已验证正确的部分：

- 数据库 v10 新增 `intake_ratio REAL NOT NULL DEFAULT 1 CHECK (intake_ratio IN (0.25,0.5,1))`；历史行默认 1，迁移可重复执行，中断恢复有测试。
- 原始整份营养快照保留在 `kcal_est/kcal_low/kcal_high/protein_g/fat_g/carbs_g`；比例没有写回这些列，而是在读取时按 `intake_ratio` 缩放。
- 首页汇总（`dashboardRepository`）、详情单菜热量（`snapshotFoodsJson`）、详情总热量/宏量（同一 dashboard 汇总）使用同一比例，未发现重复缩放。
- 0.25/0.5/1 均为二进制精确值；切换回 1 可恢复原始值，测试覆盖往返、重开数据库、首页/详情一致。
- 追加照片合并会复制旧食物的 `intake_ratio`，新食物默认 1；多照片局部纠正也会复制 kept 食物的比例。
- 问题：F-03（单照片全量重识别重置比例，且无提示）。

<a id="report-codereview2026-11-08-5-4-追加照片完整生命周期"></a>
#### 5.4 追加照片完整生命周期

代码追踪结论：

1. 选图/拍照 → `acceptPhoto` → `appendMealPhoto`：照片落盘 + 照片/任务同一事务；同一 `clientOpId` 幂等；最多 5 张；时钟回拨时用 `created_at` 顺序保证原照片仍为首图。
2. 任务创建 → `tryAuthorizeAppendedJob`（Key 已验证时自动授权；否则保持 queued 无 consent）→ `runQueue`。
3. DeepSeek 识别 → 解析/重估 → `completeJob` 保存追加任务结果，标记 `append_review=pending`，不直接改食物快照。
4. `acceptPendingAppend` → `resolveAppend`：复制旧 active 食物（含 intake_ratio）→ 删除旧 revision → 插入新增食物 → revision+1 → `append_review=accepted`。同一事务。
5. `MealRoute` 用 `appendJobId` 精确读取该任务与照片；`append_review=accepted` 后 `finishAppend` 弹回详情；`onRecordsChanged` 会触发详情刷新。
6. 失败（网络/解析/写入）不会删除原食物或原照片；追加照片与任务保留，可重试或放弃。
7. 主动返回首页只重置导航栈，不 abort 队列；测试断言在途请求 signal 未中止。重启后由启动查询和任务状态恢复。

未发现重复食物、重复 AI 调用或原照片丢失；失败路径保留原记录。问题：F-04（自动授权费用透明度）、F-05（旧餐食付费后合并失败）、F-02（合并后证据展示丢失）。

<a id="report-codereview2026-11-08-5-5-数据一致性"></a>
#### 5.5 数据一致性

- `completeJob`、`resolveAppend`、`resolveReplace`、`setFoodIntake`、`appendMealPhoto` 均在 SQLite 事务内；只读汇总使用 `readTransaction`。
- `food_items` 汇总按当前 revision + active 过滤；旧 revision 标记 deleted，未发现重复统计。
- `setFoodIntake` 以当前 revision 为条件，revision 变化时抛错，避免改到旧快照。
- 迁移 v10 与 v5/v6 旧数据兼容有 Node 测试；`source` 为 NULL 的旧行仍可读取，但追加合并会失败（F-05）。
- `meal_photos.created_at` 顺序修正避免时钟回拨导致新照片排到原照片之前；`ai_jobs.created_at` 同步排序。
- 未发现脏数据组合或部分保存：追加/替换/纠正均在单事务内完成，失败回滚。

---

<a id="report-codereview2026-11-08-6-ux-与-ui-审查"></a>
### 6. UX 与 UI 审查

| 检查项 | 结论 | 证据/说明 |
| --- | --- | --- |
| 我的页面 BMI 只显示具体数字 | 通过 | `ProfileSummary.tsx:15` 在 `variant='qingshi'` 时只输出 `bmi.toFixed(1)`；`StaticScreens.tsx:79` 使用 qingshi 变体；UI 测试断言只显示 27.0。 |
| 建档页 BMI 渐变左蓝右红 | 通过 | `Texture.tsx:47` 在 `scale` 变体使用 `x1=1 → x2=0`，红色 stop 在右侧、蓝色在左侧；`ProfileWizardStep.tsx:56` 使用 `variant="scale"`。 |
| 补充说明输入框键盘避让 | 结构通过，真机待验 | `Sheet.tsx:22-26,56,66-72` 增加 `keyboardAware`、`KeyboardAvoidingView`、`scrollToEnd`，按钮移出滚动区固定在 `footer`；测试只验证结构，未在 Android IME 上验证。 |
| 大字体/小屏幕溢出 | 部分缓解，真机待验 | `HealthProfileScreen` 宏量纵排阈值、`MealResultScreen` 营养列在 `fontScale>1.3` 纵排、`flexWrap` 比例控件、`OnboardingButton` `flexShrink`；仍建议 320dp + 2x 字体真机检查。 |
| 普通识别/追加识别处理中页统一 | 通过 | `RecognitionProgressScreen` 同时被 `MealCameraScreen`（普通）与 `AppendRecognitionScreen`（追加）复用；标题/返回按钮按场景不同。 |
| 普通识别完成后进入餐食详情 | 代码路径正确，缺端到端自动化 | `usePhotoCapture.save` 在提交成功后 `openSavedMeal`，队列结束关闭相机 Modal，露出详情；测试覆盖 「recognizing」页与返回首页，但没有「识别完成→详情」完整断言。 |
| 追加照片完成后返回原餐食详情 | 通过 | `accepted` 时 `finishAppend` 只弹出匹配的 append 路由；`meal-append-consent-e2e` 测试覆盖自动合并后回到详情且不新增餐食。 |
| 识别页返回首页是否影响后台任务 | 通过 | `returnHomeFromRecognition` 只重置栈并清 UI，不 abort；测试断言 `runPendingJobs` signal 未中止、照片/consent 保留。 |
| 系统返回键与页面返回一致 | 代码通过，硬件待验 | 普通识别 Modal `onRequestClose=returnHome`，与页头/底部一致；追加页用栈 pop；详情用 pop。无 Android 硬件返回自动化。 |
| 重复点击导致重复任务 | 通过 | `submissionLock`、`pickerLock`、`intakeLock`、`actionLock`、`AppendRecognitionScreen` confirm `lock`、`doCorrect/doRetry` busy 共同防护；追加任务有 clientOpId 幂等与 DB 唯一键。 |
| Taste / Impeccable | 未发现需修改的视觉阻断 | 本轮未擅自调整视觉；Qingshi 颜色/字体沿用，控件触控高度、读屏状态基本到位。唯一视觉观察：`EnergyBar` scale 变体在 BMI 极值（≤15/≥32）时圆点可伸入卡片内边距，但不越出卡片，未列为问题。 |

补充观察（未列入 P 清单）：单张照片纠正在途时，`completedDetail` 会隐藏状态行与进度条（`MealResultScreen.tsx:229,305-312,331-333`），详情底部仍有「这一餐正在识别」的 `changeBlock` 文案。该行为看起来是为已完成的详情页降噪而设计；若产品希望更明确的进度反馈，可单独调整，不影响本轮结论。

---

<a id="report-codereview2026-11-08-7-数据库与架构审查"></a>
### 7. 数据库与架构审查

<a id="report-codereview2026-11-08-7-1-分层与依赖"></a>
#### 7.1 分层与依赖

- `domain`（识别校验/份量重估/比例）不依赖 UI 或 persistence；`portionValidation` 只依赖 `foodRecognition` 类型与 `portionEvidence`，无循环。
- `application` 承担用例编排（`jobRunner`、`mealAppend`、`mealEditing`、`mealDetail`），`infrastructure/persistence` 负责 SQL 与事务，`features` 只做展示与交互编排。
- `recognitionFoodValues` 统一了初次识别、追加、局部替换的食物列写入，减少三处重复 SQL；`snapshotFoodsJson` 与 `dashboardRepository` 共用比例缩放语义。
- `architecture-audit` 通过，未发现新增跨层反向依赖。

<a id="report-codereview2026-11-08-7-2-状态同步与竞态"></a>
#### 7.2 状态同步与竞态

- `appendJobId` 路由与 `findMealRecord(db, mealId, appendJobId)` 精确绑定任务，避免并发 switch meal 串任务。
- `finishAppend` 仅在栈顶是同一餐/同一任务时弹出，切换餐食不会误弹。
- `appendMealPhoto` 的 `inFlight` + DB 幂等键防止重复创建；照片顺序使用 `MAX(created_at)+1` 防止时钟回拨。
- `setFoodIntake` 以 revision 为条件；与 append/replace 事务串行，revision 变化时更新失败而非写旧行。
- `useMealDetail` 使用 `active` 标志防止卸载后 setState；`usePhotoCapture` 使用 `lifetime`/`isLive` 防止卸载后导航。
- 未发现明显循环 useEffect 或闭包过期导致的任务重复执行；`MealRoute` 的 `accepted` effect 依赖稳定，不会无限循环。

<a id="report-codereview2026-11-08-7-3-内存与资源"></a>
#### 7.3 内存与资源

- `Sheet` 的键盘监听在关闭/卸载时 `remove()`；`usePhotoCapture` 卸载时释放 Android 临时照片；`CameraOverlay` 在 `finally` 中 `ref.release()`；无新增明显泄漏。
- `portionValidation` 全为纯函数；`recognitionFoodValues` 无大对象缓存。

<a id="report-codereview2026-11-08-7-4-类型安全"></a>
#### 7.4 类型安全

- `tsc --noEmit` 通过；新增 `IntakePortion`、`PortionEvidence`、`RecognitionSummary.unestimatedCount` 类型贯穿使用。
- `snapshot_foods_json` 仍是 `JSON.parse` 后断言为具体数组，外部损坏数据由 try/catch 兜底；属于既有模式，未新增风险。
- 新增 `result_save` 错误类在 `jobPolicy`、`errorCopy` 均已覆盖，typecheck 通过。

---

<a id="report-codereview2026-11-08-8-api-安全与成本审查"></a>
### 8. API 安全与成本审查

- **API Key 存储**：本轮未修改 Key 存储路径，仍为 Expo SecureStore；未发现 Key 写入日志或结果 JSON。
- **日志脱敏**：`redactSecrets` 测试通过；`jobRunner` 只记录 jobId、token 数、延迟、promptVersion；`rawContentExcerpt` 仅在解析失败时保存且经脱敏/截断。
- **密钥扫描**：`npm run scan:secrets` 扫描 412 个文件，未发现疑似真实 DeepSeek Key。
- **请求去重**：任务 claim + `job_cost_consents` + `job_request_attempts` + clientOpId/幂等键共同约束；未发现重复发送路径。追加自动授权只授权同一 job，不会新建任务。
- **重试上限**：授权默认 3 次；`response_parse`/`result_save` 等不自动重试；`delivery_uncertain` 需用户再次确认；401/402/timeout 走既有错误类。
- **费用失控风险**：未发现无限重试或未授权批量请求。F-04 指出追加成功路径缺少费用确认与文案不一致；属透明度问题，非失控。F-10 指出截断可能导致付费后失败。
- **用户未授权情况下的额外请求**：追加照片在 Key 已验证时会自动授权并发送（F-04）；这是既有行为，但与本次 UX-2 文案不一致，需产品确认。其余新建餐食/补记/纠正均保留显式费用提示。
- **图片压缩与存储**：`prepareImage` 仍按既有最长边 1280 压缩，未发现图片未压缩上传；照片长期存储策略未改。
- **EXIF 隐私**：Android 原生只读取 `DateTimeOriginal` 与 `OffsetTimeOriginal`，不读取/上传 GPS 或其它位置字段；iOS 仅使用 ImagePicker 的 EXIF 对象解析时间。
- **审查约束**：本次未发起任何真实 DeepSeek 请求，未构建 APK，未输出任何密钥。

---

<a id="report-codereview2026-11-08-9-自动化测试结果"></a>
### 9. 自动化测试结果

执行命令：`npm run verify`（在 `health-ai-app/` 下），退出码 0。

| 检查 | 结果 |
| --- | --- |
| `tsc --noEmit` | 通过 |
| `eslint .` | 0 error，1 条既有 warning：`__tests__/ui/records-injection.test.tsx:2` 未使用 `screen`；该文件不在今日改动范围 |
| `architecture-audit` | 通过（Features 与 Persistence 边界） |
| Node 测试（`npm test`） | 552 通过 / 0 失败（16 suites，约 3.2s） |
| Jest UI 测试（`npm run test:ui`） | 31 suites / 301 tests 全部通过 |
| `scan:secrets` | 通过，412 文件未发现疑似真实 Key |
| `audit:bundle` | 通过，生产 Bundle 1,695,288 bytes，无内部诊断标记，无真实 Key |

新增/变更测试覆盖（与今日改动相关）：

- `portion-estimation.test.ts`：FOOD-1/2/3 的端到端回放、重复候选、共享/整道菜、参考营养、结果保存失败、比例缩放与重开数据库一致性。
- `photo-capture-time.test.ts`：EXIF 时间、无偏移、无效日期、未来时间回退、时区落库与统计日。
- `append-photo.test.ts`：追加照片顺序、幂等、比例复制、按 jobId 精确读取、自动合并。
- `meal-append-consent-e2e.test.tsx`、`photo-append-unmount.test.tsx`：追加授权、取消、返回详情、自动合并、返回首页不中止队列。
- `meal-result-slot.test.tsx`：FOOD-2 证据展示、无食物文案、FOOD-3 比例控件、UX-2 键盘弹层结构、completed detail 不显示进度条。
- `retake-recovery.test.ts`：v9→v10 迁移中断恢复、历史数据保留。
- `me-settings.test.tsx` / `router-health-planning.test.tsx`：我的页 BMI 一位小数、健康档案返回首页。

注意：现有测试全部通过不等于上述候选问题已被覆盖；F-01、F-02、F-03、F-04、F-05、F-06、F-09 均缺少针对性回归测试，详见第 10 节。

---

<a id="report-codereview2026-11-08-10-尚未覆盖的测试场景"></a>
### 10. 尚未覆盖的测试场景

<a id="report-codereview2026-11-08-10-1-与本次问题直接相关"></a>
#### 10.1 与本次问题直接相关

- 仅含 `excluded_items` 的详情页：无恢复入口（F-01）。
- 原照片含 `excluded_items` + 追加照片成功合并：原证据应保留（F-02）。
- ½/¼ 比例 + 单照片纠正成功：比例是否保留/提示（F-03）。
- 追加照片成功路径的费用告知与授权顺序（F-04）。
- v5 旧行（source 为 NULL）+ 追加照片：创建前阻止或至少不付费（F-05）。
- 新响应缺少 `portion`：是否允许计入（F-07）。
- 提示示例形状（`preparation` 在 portion 内）解析行为（F-08）。
- 无 EXIF 相册照片的记录时间提示（F-09）。
- 20 项复杂响应的输出 token/截断行为（F-10）。

<a id="report-codereview2026-11-08-10-2-android-真机与系统交互"></a>
#### 10.2 Android 真机与系统交互

- v9→v10 覆盖升级、重启后旧记录/照片/授权状态保留。
- 中文输入法、候选栏、键盘高度变化、键盘收起后的 Sheet 布局与光标可见性。
- 真实相册照片的 EXIF（Android ExifInterface/HEIF、iOS ImagePicker 字段名）与跨时区照片。
- 系统返回键在普通识别 Modal、追加识别页、详情页的一致行为。
- App 后台挂起/被杀后追加任务恢复、推送/心跳触发队列。
- 320dp 小屏 + 2 倍字体下的比例控件、营养列、BMI 条与欢迎页。
- TalkBack 对 radiogroup/radio、进度页、错误提示的朗读顺序。

<a id="report-codereview2026-11-08-10-3-真实模型与成本"></a>
#### 10.3 真实模型与成本

- 真实 DeepSeek 多菜/共享菜/遮挡照片的识别质量与份量偏差。
- 新版提示在 2048 输出额度内的完整率、实际 completion tokens 与费用。
- 模型是否按提示返回 `excluded_items`、是否把 `preparation` 放错层级。
- 正常成功是否严格只有 1 次请求；重试/取消/送达不明的计费边界。

---

<a id="report-codereview2026-11-08-11-修复优先级建议"></a>
### 11. 修复优先级建议

<a id="report-codereview2026-11-08-第一批-建议下一版必修-不阻断当前验收但需尽快处理"></a>
#### 第一批（建议下一版必修，不阻断当前验收但需尽快处理）

1. **F-01**：为 `recognized_unestimated` 增加非破坏性的补充说明/重新识别入口；保留原证据。补 UI 回归。
2. **F-02**：跨任务聚合 `excluded_items`/`portion_warning`，或在 UI 明确展示「来自哪张照片」的未计入证据。补追加合并回归。

<a id="report-codereview2026-11-08-第二批-需产品-设计确认后处理"></a>
#### 第二批（需产品/设计确认后处理）

3. **F-03**：确定「重新识别后比例是否保留」的产品规则；若重置，必须在确认框提示；若保留，按同名/来源匹配复制比例。补单照片与多照片一致性测试。
4. **F-04**：统一追加照片的费用告知与授权方式；至少让成功路径显示与新建餐食一致的费用说明，修正「保存后需单独确认费用」文案。
5. **F-05**：在追加任务创建/授权前预检旧行 source 完整性，避免付费后才失败。

<a id="report-codereview2026-11-08-第三批-提示词-边界-可维护性"></a>
#### 第三批（提示词/边界/可维护性）

6. **F-06**：统一提示词的 20 项口径与 `excluded_items` 结构定义；补边界响应测试。
7. **F-07**：明确缺失 `portion` 的新响应策略（拒绝或排除），避免未验证热量进入汇总；补测试。
8. **F-08**：修正 `portionExamples.ts` 的字段位置；补示例形状解析测试。
9. **F-09**：持久化时间来源，恢复「导入回退」提示；移除或使用 `timeSource` 死字段；补无 EXIF 相册用例。
10. **F-10**：评估提高 `max_tokens`、压缩输出或处理 `finish_reason=length`；真机采样 token 用量，补大响应合成测试。

---

<a id="report-codereview2026-11-08-12-最终审查结论"></a>
### 12. 最终审查结论

**PASS WITH WARNINGS**

- 未发现已确认的 P0/P1 发布阻断项：没有密钥泄露、没有重复营养统计、没有重复计费、没有原照片/原记录丢失；`npm run verify` 全量通过。
- 存在 5 个需要关注的 P2：仅未估算餐食无恢复入口、追加后证据丢失、单照片重识别重置比例、追加费用告知不一致、旧餐追加付费后合并失败。它们不影响当前基础识别/统计正确性，但会影响 FOOD-2/FOOD-3/UX-2 的完整闭环，建议按第 11 节优先处理。
- P3 主要是提示词契约、token 上限、时间来源提示与兼容边界；不影响当前已测路径，但应在下一轮真机验收中重点采样。
- 本次审查为只读，未修改任何源码、测试或配置；结论仅基于静态代码、现有测试和文档，未替代 Android 真机验收，也未发起真实 DeepSeek 请求。

---

<a id="report-codereviewfix2026-11-08"></a>
## CODE-REVIEW FIX-1 修复报告

<a id="report-codereviewfix2026-11-08-code-review-fix-1-修复报告"></a>

- 日期：2026-11-08
- 基线 HEAD：`97ba69e0526e875fe7e1e798280e5b973a283e2f`（0.3.6）
- 修复分支：`master`
- 修复范围：F-03、F-04、F-01、F-02 四项定向修复
- 审查来源：`docs/reports/CODE_REVIEW_2026-11-08.md`
- 最终验证：`npm run verify` 通过（Node 565 / Jest 299，0 失败）
- 数据库迁移：不需要新增版本；v10 保持不变

---

<a id="report-codereviewfix2026-11-08-1-修复前后问题说明"></a>
### 1. 修复前后问题说明

| 编号 | 修复前 | 修复后 |
| --- | --- | --- |
| F-03 | 单张照片使用「补充说明」重新识别成功后，旧食物被整体替换，`intake_ratio` 默认变回 1；用户已选的 ½/¼ 份静默丢失，热量随之翻倍；多照片局部纠正却会保留 kept 食物的比例。 | 在同一来源照片内、旧/新同名食物唯一时继承原比例；新增食物默认 1；无法安全匹配时保持 1 并在详情显示「无法安全匹配原比例，已重置为 1 份」；识别失败不改旧食物、比例或统计。单照片与多照片遵循同一判定规则。 |
| F-04 | 追加照片保存成功后自动 `tryAuthorizeAppendedJob` 并 `runQueue`，Key 已验证时即发起 DeepSeek 请求；用户没有独立的费用确认；相机文案却写「保存后需单独确认费用」。 | 保存照片只创建 queued 任务，不授权、不调度；用户进入「新增照片识别」页，看到「等待确认识别费用」，点击「确认费用并识别」并在确认框确认后才授权、发送。取消、重启、送达不确定均不会自动发送。 |
| F-01 | `recognized_unestimated` 只有 excluded 证据时，详情页不能补充说明、不能追加照片，也没有重新识别入口；只能返回或删除。 | 只要存在可展示的未估算证据，详情页保留「不对？补充说明」和「添加照片」；补充说明失败仍保留原证据；真正没有食物线索（no_food）的空状态与重拍行为不变。 |
| F-02 | 追加照片 accepted 后，`activeResultJson` 指向追加结果，原照片的 `excluded_items`、`portion_warning` 从详情/首页消失；原任务 JSON 虽仍在库中，但 UI 不再展示。 | 已接受的追加/局部替换结果新增 `carried_excluded_items`，把先前照片的共享/归属不明证据去重带入；详情页合并展示当前证据与跨照片证据，已计入的同名食物会隐藏对应旧证据；首页营养仍只使用有效 `food_items`，不重复计入 excluded。 |

---

<a id="report-codereviewfix2026-11-08-2-四项问题对应的文件变更"></a>
### 2. 四项问题对应的文件变更

<a id="report-codereviewfix2026-11-08-f-03"></a>
#### F-03

| 文件 | 变更 |
| --- | --- |
| `src/domain/meals/intakeCarryover.ts`（新增） | 纯函数 `planIntakeCarryover`：按同一 source photo、精确规范化名称、旧/新唯一匹配继承比例；歧义/重复/跨照片不继承；输出 `ratios` 与 `warnings`。`carryoverWarnings` 读取存储的提示。 |
| `src/infrastructure/persistence/mealRepository.ts` | `completeJob` 在替换旧食物前读取当前 revision 的 active 食物与 `intake_ratio`；用同一源照片规划；新食物插入显式 `intake_ratio`；把无法匹配的提示写入 `ratio_carryover.reset`。 |
| `src/infrastructure/persistence/replacePhotoRepository.ts` | `resolveReplace` 对「被移除的同一照片旧食物」执行同一比例规划；新食物插入显式比例；把 `ratio_carryover` 写入接受的 replace 结果。kept 食物仍复制原比例，避免重复继承。 |
| `src/features/meals/MealResultScreen.tsx` | 读取 `ratio_carryover`，在详情显示非静默的「已重置为 1 份」提示。 |
| `__tests__/intake-carryover.test.ts`（新增） | 比例规划单测 + 单照片 ½/¼、新食物 1、失败不变、多照片一致、歧义提示、无重复计入。 |
| `__tests__/ui/meal-result-slot.test.tsx` | 新增比例重置提示可见性测试。 |

<a id="report-codereviewfix2026-11-08-f-04"></a>
#### F-04

| 文件 | 变更 |
| --- | --- |
| `src/app/usePhotoCapture.ts` | 追加照片保存后只推入识别页并刷新，不再自动授权、不再自动 `runQueue`；移除 `append` useCase 依赖。 |
| `src/application/mealAppend.ts` | 移除 `tryAuthorizeAppendedJob`（自动追加授权）接口与实现，保留 `authorizeRetryJob` / `authorizeAppendJob` 显式授权路径。 |
| `src/features/meals/AppendRecognitionScreen.tsx` | 说明文字改为「照片已保存到这餐；确认费用前不会发送 AI 请求」。确认框继续展示「首次请求及最多两次自动重试可能收费」。 |
| `__tests__/append-photo.test.ts` | 新增「未确认任务多次队列/重启不发送」「delivery_uncertain 不自动重发」。 |
| `__tests__/ui/photo-append-unmount.test.tsx` | 更新卸载场景：只保留首餐授权，追加任务无 consent、不调度。有效 Key 下同样不自动授权。 |
| `__tests__/ui/meal-consent-scope.test.tsx` | 更新追加授权范围预期：保存后不授权，等待用户在识别页确认。 |
| `__tests__/ui/meal-result-slot.test.tsx` | 新增确认按钮重复点击只调用一次 `onAuthorize`。 |
| `__tests__/meal-append-use-cases.test.tsx` | 删除已移除的 `tryAuthorizeAppendedJob` 旧测试（6 项）；保留并继续验证 `authorizeRetryJob`、`authorizeAppendJob` 的显式授权、预算重置与重复授权防护。 |

<a id="report-codereviewfix2026-11-08-f-01"></a>
#### F-01

| 文件 | 变更 |
| --- | --- |
| `src/features/meals/MealResultScreen.tsx` | 新增 `hasEvidence = hasFoods || unestimated.length > 0`；详情主操作、结果页追加入口、补充说明入口、changeBlock 提示改用 `hasEvidence`；真正无证据时保持原空状态。 |
| `__tests__/ui/meal-result-slot.test.tsx` | 新增仅 excluded 时显示「补充说明」「添加照片」，可打开补充说明并调用 `onCorrect`，可打开拍照追加。 |
| `__tests__/portion-estimation.test.ts` | 新增仅未估算证据的重新识别失败后原 `excluded_items` 仍保留、统计仍为 null。 |

<a id="report-codereviewfix2026-11-08-f-02"></a>
#### F-02

| 文件 | 变更 |
| --- | --- |
| `src/domain/recognition/excludedEvidence.ts`（新增） | 安全读取当前/携带的 excluded 证据；过滤 background/duplicate，去重共享/归属不明证据，按已计入名称隐藏已解决项；限制携带条数。 |
| `src/application/recognitionResult.ts` | 新增 `excludedEvidenceFromRow`：从 active `result_json` 读取 `excluded_items + carried_excluded_items` 与 `portion_warning`。 |
| `src/infrastructure/persistence/appendPhotoRepository.ts` | `resolveAppend` accepted 时读取先前 active 结果，合并/去重 excluded 证据到 `carried_excluded_items`；`portion_warning` 合并。 |
| `src/infrastructure/persistence/replacePhotoRepository.ts` | `resolveReplace` accepted 时执行同一证据携带逻辑。 |
| `src/features/meals/MealResultScreen.tsx` | `unestimated` 与 `portionWarning` 改用聚合证据；当前照片与携带证据一起展示；已计入名称不再显示对应旧 excluded。 |
| `__tests__/excluded-evidence.test.ts`（新增） | 3 项纯函数测试：过滤/去重/已解决隐藏、跨 prior+carried 合并、损坏历史容错。 |
| `__tests__/append-photo.test.ts` | 新增追加后原 excluded 证据保留、首页不重复计入、第二次追加仍只保留一条证据。 |
| `__tests__/ui/meal-result-slot.test.tsx` | 新增 carried 证据展示、重复去重、已计入名称隐藏。 |

---

<a id="report-codereviewfix2026-11-08-3-每项新增测试及结果"></a>
### 3. 每项新增测试及结果

最终 `npm run verify`：**Node 565 通过 / 0 失败；Jest 31 suites、299 通过 / 0 失败**。

<a id="report-codereviewfix2026-11-08-f-03-1"></a>
#### F-03

- `intake-carryover.test.ts`
  - `planner only inherits exact unique names from the same photo; ambiguity warns and defaults to 1`
  - `0.5 intake ratio survives single-photo re-recognition; new food defaults to 1`
  - `0.25 intake ratio survives single-photo re-recognition; new food defaults to 1`
  - `re-recognition failure keeps old foods, ratios and dashboard unchanged`
  - `multi-photo correction keeps kept-food ratios and carries the removed target photo ratio to its new food`
  - `ambiguous same-name re-recognition resets to 1 with a visible warning instead of silently inheriting`
- `meal-result-slot.test.tsx`：`F-03 re-recognition ratio reset is visible instead of silent`
- 结果：全部通过；原 `portion-estimation`、`multi-photo-review` 回归通过。

<a id="report-codereviewfix2026-11-08-f-04-1"></a>
#### F-04

- `append-photo.test.ts`
  - `unconfirmed appended photo stays queued across queue runs and restart without sending`
  - `delivery_uncertain appended job is not automatically resent`
- `meal-result-slot.test.tsx`：`F-04 append confirmation ignores repeated taps and waits for the user`
- 更新：`photo-append-unmount` 卸载/有效 Key 场景不再期待自动 consent；`meal-consent-scope` 期望保存后不授权。
- 结果：全部通过。原先针对已移除 `tryAuthorizeAppendedJob` 的 6 项测试已删除；`authorizeRetryJob` / `authorizeAppendJob` 的显式授权、重复授权和预算测试继续通过。

<a id="report-codereviewfix2026-11-08-f-01-1"></a>
#### F-01

- `meal-result-slot.test.tsx`：`F-01 evidence-only detail keeps correction and append actions`
- `portion-estimation.test.ts`：`FOOD-1 仅未估算证据的重新识别失败后仍保留原证据`
- 结果：全部通过；`FOOD-2 真实无食物的合成响应仍显示未识别，并允许重拍` 继续通过。

<a id="report-codereviewfix2026-11-08-f-02-1"></a>
#### F-02

- `excluded-evidence.test.ts`
  - `visible evidence drops counted names, non-shared scopes and repeated evidence`
  - `carried evidence merges prior excluded and previously carried items without duplicating`
  - `malformed evidence history is ignored instead of breaking the detail view`
- `append-photo.test.ts`：`accepted append keeps the original excluded evidence and does not recount it`（含第二次追加去重）
- `meal-result-slot.test.tsx`：`F-02 carried excluded evidence stays visible after append and solved names are hidden`
- 结果：全部通过；首页汇总仍为有效 food_items 的合计，excluded 不参与统计。

首次全量回归曾发现 `meal-consent-scope.test.tsx` 的一项旧断言仍期待追加自动授权；已按新的显式确认行为更新该测试，并删除未使用的 import。第二次全量回归通过。

---

<a id="report-codereviewfix2026-11-08-4-git-独立提交记录"></a>
### 4. Git 独立提交记录

| 顺序 | 提交 | 说明 |
| --- | --- | --- |
| 1 | `fb4c46e` | `fix(nutrition): preserve intake ratio during re-recognition`（F-03） |
| 2 | `370c40f` | `fix(billing): require explicit consent for appended photo recognition`（F-04） |
| 3 | `38b375b` | `fix(meals): restore actions for unestimated food results`（F-01） |
| 4 | `4c6a05d` | `fix(meals): preserve excluded evidence across photo appends`（F-02） |
| 5 | `c5c37e3` | `test(billing): align append consent scope expectations`（F-04 测试对齐） |

- 未执行 `git reset --hard`、`git clean`、`git stash`。
- 未推送远程。
- 未修改历史分支、tag、stash 或现有报告。
- 现有未跟踪文档（审查报告、交付报告、`md1.md`）保持原样。

---

<a id="report-codereviewfix2026-11-08-5-是否需要数据库迁移"></a>
### 5. 是否需要数据库迁移

**不需要新增数据库版本。**

- F-03 使用已有的 v10 `food_items.intake_ratio` 列（NOT NULL DEFAULT 1，CHECK 0.25/0.5/1），没有新增表或列。
- F-02 使用可选 JSON 字段 `carried_excluded_items`，属于既有 `ai_jobs.result_json` 快照的扩展；`validateFoodRecognition` 只读取已知字段，历史结果和新增字段均能继续读取。
- v10 迁移没有改动，旧数据兼容：
  - 历史结果没有 `carried_excluded_items`：UI 回退到原有 `excluded_items`，不会报错。
  - 历史食物没有 `intake_ratio` 以外的新字段：仍按默认 1 读取。
  - 删除照片/餐食时仍按既有 `meal_photos`、`ai_jobs`、`food_items` 的级联/清理规则处理；没有新增孤立数据。
- 历史遗留限制：修复前已经 accepted 的追加任务不会自动补写 `carried_excluded_items`，因此这些旧餐食的原始 excluded 证据仍保留在旧任务 JSON 中，但当前 UI 不会自动重新展示。若产品要求追溯展示，可增加一次性读取聚合或后台回填；本轮未做，以避免未经评估的数据迁移。

---

<a id="report-codereviewfix2026-11-08-6-费用授权流程变化"></a>
### 6. 费用授权流程变化

<a id="report-codereviewfix2026-11-08-修复前"></a>
#### 修复前

```
用户拍照/选图
  → appendMealPhoto 保存照片 + 创建 queued 任务
  → tryAuthorizeAppendedJob（自动授权 3 次）
  → runQueue（Key 有效时立即发送 DeepSeek）
```

<a id="report-codereviewfix2026-11-08-修复后"></a>
#### 修复后

```
用户拍照/选图
  → appendMealPhoto 保存照片 + 创建 queued 任务（无 consent）
  → 进入「新增照片识别」页
  → 显示「等待确认识别费用」+ 照片已保存
  → 用户点击「确认费用并识别」
  → 确认框展示：首次请求及最多两次自动重试可能收费
  → 用户点击「重新识别」
  → authorizeRetryJob（显式授权）
  → runQueue（此时才可能发送）
```

保留并验证的既有费用机制：

- Key 验证、暂停、换 Key 不继承授权。
- `job_cost_consents` 授权与请求预留。
- `not_sent` 退回额度。
- `delivery_uncertain` 不自动重发，需用户再次确认。
- 3 次请求上限；重复确认有 UI `lock` 防护。
- 取消确认不产生 consent、不发送，照片与 queued 任务保留。
- 重启后未确认任务保持 queued，不会被自动发送。

---

<a id="report-codereviewfix2026-11-08-7-原有功能回归情况"></a>
### 7. 原有功能回归情况

<a id="report-codereviewfix2026-11-08-自动化"></a>
#### 自动化

最终 `npm run verify` 通过：

| 检查 | 结果 |
| --- | --- |
| TypeScript | 通过 |
| ESLint | 0 error，1 条既有 warning（`records-injection.test.tsx` 未使用 `screen`，非本轮文件） |
| 架构审计 | 通过 |
| Node | 565 通过 / 0 失败 |
| Jest UI | 31 suites / 299 tests 全部通过 |
| 密钥扫描 | 通过，未发现真实 Key |
| 生产 Bundle | 审计通过（1,700,216 bytes，无诊断标记） |
| `git diff --check` | 通过 |

<a id="report-codereviewfix2026-11-08-业务回归"></a>
#### 业务回归

- **FOOD-1**：重复候选、背景过滤、共享/整道菜、份量合理性、异常密度、参考营养、解析失败与 `result_save` 均继续通过。
- **FOOD-2**：真正无食物、广告菜名、共享菜证据、失败保留原识别继续通过；新增仅未估算证据的恢复入口与失败保留测试。
- **FOOD-3**：¼/½/1 份、原始整份快照、首页与详情一致、重开数据库一致、重复缩放检查继续通过；新增重识别保留比例测试。
- **UX-2**：追加照片独立识别页、完成后返回原餐食、照片持久化、任务恢复、返回首页不中止队列继续通过；新增显式费用确认与重启/送达不确定测试。
- **费用与安全**：既有 `queue-cost-consent`、`meal-retention`、`retake-recovery`、`source-v6` 等回归通过；未发现重复请求或预算回归。

---

<a id="report-codereviewfix2026-11-08-8-尚未解决的风险"></a>
### 8. 尚未解决的风险

1. **历史已 accepted 的追加任务不会自动恢复原 excluded 证据展示**。原任务 JSON 仍在库中，数据未删除；但当前 UI 只读取 active 结果中的 `carried_excluded_items`。若需让历史餐食也显示，需要读取聚合或一次性回填。
2. **F-03 的匹配边界**：只按「同一来源照片 + 精确规范化名称 + 旧/新各唯一」继承比例。同名不同菜、同名重复份量、模型改名同一道菜时不会自动继承；其中同照片同名但不唯一会显示重置提示。不会使用模糊名称强行匹配，也不会跨照片合并。
3. **F-01 未对未估算证据开放破坏性「重新拍摄」**：当前提供补充说明与追加照片；`canRetake` 仍只给真正的空/不可靠单图记录，避免新照片保存后删除原证据。若产品要求「必要时重新拍摄」，需要额外的确认流程（明确会替换当前证据）。
4. **F-02 的去重键**为「规范化名称 + scope + 视觉证据」。不同照片中同名且视觉证据完全相同的不同菜品可能被视为同一证据；同名但视觉证据差异较大的同一菜品可能重复展示。无跨照片稳定 dish ID 时无法完美消除该歧义。
5. **F-04 是行为变更**：追加照片不再自动识别，用户必须多一步确认。若产品希望保留自动识别，需要重新定义费用提示并明确用户授权边界。
6. **未做 Android 真机验证**：中文输入法/键盘、真实 EXIF、v9→v10 覆盖升级、后台/重启恢复、TalkBack、小屏大字体仍未在设备上验证。
7. **未发起真实 DeepSeek 请求**，未构建 APK；真实模型对比例/证据的影响仍需真机样本。

---

<a id="report-codereviewfix2026-11-08-9-真机验收建议"></a>
### 9. 真机验收建议

1. **升级与数据保留**：使用 v9 历史库覆盖升级到 v10，核对旧餐食、照片、食物、`intake_ratio`、授权与请求状态；确认无数据丢失。
2. **F-03**：分别把食物设为 ½、¼，使用单照片「补充说明」成功重识别，确认比例保留、首页与详情一致；再测试同名重复/改名场景，确认出现重置提示而不是静默变化；断网/400 失败后确认旧比例与统计不变。
3. **F-03 多照片**：两张照片的餐食，对其中一张纠正并选择新食物，确认 kept 食物比例保留、被替换的同名食物继承比例、新食物为 1。
4. **F-04**：已验证 Key 下追加拍照/相册，确认保存后停在「等待确认识别费用」，后台无请求；取消后无 consent、无请求、照片与任务保留；确认后只发送一次；重复点击确认只授权一次。
5. **F-04 重启/送达不确定**：在未确认状态下杀进程重启，确认任务仍 queued 且不发送；模拟 `delivery_uncertain`，确认不会自动重发，必须再次确认。
6. **F-01**：仅共享菜/归属不明结果进入详情，确认「补充说明」与「添加照片」可用；补充说明失败后证据仍在；真正空餐食仍显示「没有识别出食物」并允许重拍。
7. **F-02**：原照片有共享菜，追加照片 accepted 后重开详情/首页，确认原「未计入」证据仍显示；已计入的同名食物不再显示旧 excluded；第二次追加不重复展示；删除整餐后无残留。
8. **回归**：FOOD-1/2/3 常规样本、普通识别、追加识别、返回首页、后台恢复、TalkBack、小屏大字体。

---

<a id="report-codereviewfix2026-11-08-最终状态"></a>
### 最终状态

四项定向修复已完成并独立提交。最终 `npm run verify` 通过，`git diff --check` 通过。未构建 APK、未推送远程、未删除历史文件。等待人工评审。

---

<a id="report-codereviewfix11"></a>
## CODE REVIEW FIX-1.1 整改与业务回归报告

<a id="report-codereviewfix11-code-review-fix-1-1-整改与业务回归报告"></a>

- 日期：2026-11-09
- 基线 HEAD：`c5c37e336995014267143af9ce77400f56710677`
- 代码/测试提交：`17ea81e`（master）
- 版本：0.3.6 / versionCode 22
- 范围：F-01～F-10；F-01～F-04 业务回归 + F-05～F-10 定向整改
- 自动化：575 Node / 300 Jest 全部通过；`git diff --check` 通过
- 真实 API：未调用；无费用产生
- 正式 APK：未构建；正式用户数据未修改；未推送远程

---

<a id="report-codereviewfix11-1-总结论"></a>
### 1. 总结论

| 项目 | 状态 | 结论 |
| --- | --- | --- |
| F-01 仅 excluded 证据的恢复入口 | **PASS** | 补充说明、追加照片可用；失败保留原证据 |
| F-02 多照片 excluded 证据 | **PASS** | carried 证据去重；历史 accepted append 通过读取聚合恢复；已删除/被替换/未 accepted 的照片证据不展示；首页不重复计入 |
| F-03 重新识别比例 | **PASS** | ¼/½ 保留；歧义提示；失败不变；单/多照片一致 |
| F-04 追加费用授权 | **PASS** | 保存不发送；取消/重启/delivery_uncertain 不发送；确认只授权一次 |
| F-05 旧记录追加兼容 | **PASS（v9） / PARTIAL（pre-v6）** | v9 可追加；无来源的 pre-v6 记录在收费前安全失败 |
| F-06 食物数量上限 | **PASS** | Prompt、校验器、解析统一 20 项（含 excluded） |
| F-07 portion 必需字段 | **PASS** | 新任务缺 portion 拒绝；历史结果仍可读；null/错误类型/异常值拒绝 |
| F-08 Few-shot 与 Schema 对齐 | **PASS** | 示例均为完整可解析 JSON；preparation 顶层；实际进入请求体 |
| F-09 照片时间来源 | **UNVERIFIED** | 数据层未持久化来源；需要 v11 迁移，已报告未实施 |
| F-10 Token 截断 | **PASS（截断处理） / UNVERIFIED（真实额度）** | finish_reason=length 明确失败、不采用部分结果、不重试；真实复杂餐食额度未实测 |

**无已确认的 FAIL。** 主要未完成项：F-09 需要数据库迁移批准；pre-v6 无 provenance 追加需要数据修复策略；真实模型 token 充足性未实测。

---

<a id="report-codereviewfix11-2-f-01-f-04-业务回归"></a>
### 2. F-01～F-04 业务回归

<a id="report-codereviewfix11-f-01-仅-excludeditems"></a>
#### F-01 仅 excluded_items

- 详情页新增 `hasEvidence = hasFoods || unestimated.length > 0`；仅未估算证据时仍显示「不对？补充说明」和「添加照片」。
- 真正无食物线索时仍走原空状态/重拍；不会误显示恢复入口。
- 失败保留证据：仅未估算证据的纠正失败后原 `excluded_items`、照片和统计不变。
- 测试：`meal-result-slot.test.tsx` 的「F-01 evidence-only detail keeps correction and append actions」；`portion-estimation.test.ts` 的「FOOD-1 仅未估算证据的重新识别失败后仍保留原证据」。

<a id="report-codereviewfix11-f-02-多照片追加与历史证据"></a>
#### F-02 多照片追加与历史证据

- accepted append/replace 继续写入 `carried_excluded_items`，按名称/scope/视觉证据去重；首页只统计有效 `food_items`。
- 新增 `mealEvidenceRepository.loadHistoricalExcludedEvidence`：在详情读取时聚合所有 completed 且 accepted 的旧任务 JSON，恢复修复前 accepted append 没有 carried 字段时的 excluded 线索，无需改写旧数据或迁移数据库。
- 边界过滤：只读取 `meal_photos.status='local_saved'` 且为 official photo 的任务；每张照片只采用最新 accepted 结果，旧结果被同照片的新 accepted 结果取代后不再展示；pending/未 accepted 的 replace/append 证据不展示；照片删除后其证据不再出现。
- 已计入的同名食物会过滤掉对应旧 excluded，避免重复展示；首页营养只读 active food_items，不受历史证据影响。
- 测试：`append-photo.test.ts` 的「accepted append keeps the original excluded evidence and does not recount it」「historical accepted append without carried field still exposes old excluded evidence」；`historical-evidence.test.ts` 的删除/同照片取代/未 accepted 证据边界；`meal-result-slot.test.tsx` 的 carried/历史证据 UI 测试。

<a id="report-codereviewfix11-f-03-摄入比例"></a>
#### F-03 摄入比例

- 继续使用 `planIntakeCarryover`：同一来源照片、精确规范化名称、旧/新唯一时继承；新增食物默认 1；歧义保持 1 并写 `ratio_carryover.reset`，详情显示提示。
- 单照片 `completeJob` 与多照片 `resolveReplace` 共用同一规则；失败/取消不改旧比例；无重复计入。
- 测试：`intake-carryover.test.ts` 的 ½/¼、新食物、失败、多照片、歧义提示；`meal-result-slot.test.tsx` 的比例重置提示。

<a id="report-codereviewfix11-f-04-追加费用确认"></a>
#### F-04 追加费用确认

- 保存照片只创建 queued 任务，不授权、不发送；用户必须在新增照片识别页点击「确认费用并识别」，确认框展示费用说明后才授权并 `runQueue`。
- 取消、重启、`delivery_uncertain` 均不自动发送；确认按钮有重复点击锁；授权只针对本次任务。
- 测试：`append-photo.test.ts` 的 unconfirmed/restart、delivery_uncertain；`meal-result-slot.test.tsx` 的重复确认；`meal-append-consent-e2e` 与 `photo-append-unmount` 的取消/重启回归。

> 说明：F-01～F-04 使用真实 Node SQLite、真实临时文件系统和确定性 Mock Fetch；React Native 页面交互由 Jest UI 覆盖。本轮未重新构建 Android 测试包，因此「真实 Android 设备 UI」未作为本轮新增证据；正式 Android 文件持久化在前一轮真机验收中已 PASS。

---

<a id="report-codereviewfix11-3-f-05-f-10-定向整改"></a>
### 3. F-05～F-10 定向整改

<a id="report-codereviewfix11-f-05-旧记录追加兼容"></a>
#### F-05 旧记录追加兼容

- 发现：v9 及更早已有来源字段的记录可以正常追加；pre-v6 部分记录 `source_photo_id/source_job_id/candidate_index` 为 NULL，复制到新 revision 会触发来源约束，旧代码在收费成功后才报错。
- 修复：`appendMealPhoto` 在保存照片/创建任务前预检 active 食物的来源完整性；缺来源时返回「旧记录缺少食物来源，暂不支持追加照片；原记录保持不变」，不产生新照片、任务或费用。
- 测试：`legacy-append.test.ts`
  - v9 记录（有来源）追加成功，旧食物/照片/任务保留，revision +1。
  - pre-v6 记录（无来源）在生成照片/任务前失败，旧数据不变。
- 结论：v9 PASS；pre-v6 为安全失败（PARTIAL，不满足“可以追加”，但满足不丢失、不异常、不先收费后失败）。若要求 pre-v6 也能追加，需要单独批准 provenance 修复/回填策略。

<a id="report-codereviewfix11-f-06-食物数量上限"></a>
#### F-06 食物数量上限

- 新增 `MAX_RECOGNITION_ITEMS = 20`，由 Prompt、`validateFoodRecognition`、解析器和测试共同使用。
- Prompt 从「food_items 最多 20」改为「food_items 与 excluded_items 合计最多 20」，并补充 `excluded_items` 结构说明。
- 测试：`recognition-contract.test.ts` 验证 19 food + 1 excluded 通过、20 food + 1 excluded 拒绝；Prompt 包含合计上限；请求体 `max_tokens` 与常量一致。

<a id="report-codereviewfix11-f-07-portion-字段校验"></a>
#### F-07 portion 字段校验

- `validateFoodRecognition` 增加 `requirePortion` 选项；`jobRunner` 对新任务使用 `{ requirePortion: true }`。
- 历史结果读取、详情、旧任务摘要仍使用默认宽松模式，不破坏旧数据。
- 缺失 / null / 错误类型 / 非法 kind 均拒绝；新任务缺 portion 不会写入营养或 completed 状态。
- 历史定型：所有 fresh 识别任务只走 `jobRunner` 严格校验；append/replace 读取的是任务完成时已严格校验的结果；详情/首页/摘要只读历史 JSON，保持宽松兼容。
- 测试：同文件 F-07 单测 + 任务级「fresh response without portion is rejected」；`portion-estimation` 的旧格式新任务拒绝。

<a id="report-codereviewfix11-f-08-few-shot-与-schema-对齐"></a>
#### F-08 Few-shot 与 Schema 对齐

- `portionExamples.ts` 已重写为 5 个完整 JSON 响应示例，全部带顶层 `preparation`、`portion`、营养和布尔字段；不再出现箭头片段、中文分号或嵌套 `portion.preparation`。
- Prompt 改为「均为完整 JSON 响应，可直接按结构解析」。
- 仍为 5 个示例（未增加），示例文件体积从 4027 降到 3304 字节，Prompt 未扩大。
- 测试：每个示例用 `requirePortion: true` 解析通过；检查 preparation 不在 portion 内；`SYSTEM_PROMPT` 与实际 `buildVisionRequestBody` system content 均包含全部示例。
- 注意：Few-shot 随 JS Bundle 打包，正式安装包需要重新构建后才生效；本轮未构建正式 APK。

<a id="report-codereviewfix11-f-09-照片时间来源"></a>
#### F-09 照片时间来源

**未实施，UNVERIFIED / 待迁移批准。**

现状核查：
- `photoCaptureTime` 只返回 `capturedAtUtc` / `captureTzOffsetMin`，没有返回 `exif | import_fallback` 来源。
- `submitPhoto` 与 `createMealWithPhotoAndJob` 只写时间戳、时区和 `capture_source: camera|library`，未持久化“EXIF 有效/导入回退”。
- 记录列表已移除「可能是导入时间」提示，因此当前 UI 没有无意义提示污染；但数据层也无法在未来做条件提示。
- 排序、跨天归属仍按记录自己的时间戳和时区计算，现有测试通过。

建议方案（需批准后实施）：
1. v11 迁移给 `meal_photos` 增加可空 `capture_time_source TEXT`（`exif` / `import_fallback` / `unknown`），旧行保留 NULL。
2. `photoCaptureTime` 返回来源；`SubmitPhotoInput`、初始/追加入库写入来源。
3. 记录查询读取首张官方照片来源；仅 `import_fallback` 显示提示。
4. 补 EXIF 缺失/非法/Offset 缺失、跨天、排序、旧 NULL 兼容测试。
- 因涉及数据库迁移，本轮停止在方案阶段，未改代码。

<a id="report-codereviewfix11-f-10-token-截断"></a>
#### F-10 Token 截断

- 保留 `MAX_COMPLETION_TOKENS = 2048`，未擅自提高单次输出费用。
- `jobRunner` 在解析前检查 `finish_reason === 'length'`，直接以 `response_parse` 失败，不采用截断内容、不进入营养统计。
- 解析失败/截断均不自动重试；测试确认只请求一次、`result_json` 为空、无 active food。
- 测试：`recognition-contract.test.ts` 的「finish_reason=length is a clear failure and never uses partial JSON」。
- 真实复杂中餐 20 道菜在 2048 tokens 下是否足够，无法用 Mock 证明，标记 UNVERIFIED；如后续实测不足，再评估提高额度（属于费用行为变更，需批准）。

---

<a id="report-codereviewfix11-4-修改文件"></a>
### 4. 修改文件

| 文件 | 原因 |
| --- | --- |
| `src/application/appendMealPhoto.ts` | F-05 追加前来源预检，避免收费后失败 |
| `src/application/jobRunner.ts` | F-07 新响应 requirePortion；F-10 finish_reason=length 明确失败 |
| `src/domain/recognition/foodRecognition.ts` | F-06 共用上限；F-07 校验选项 |
| `src/infrastructure/deepseek/foodRecognition.ts` | 解析器透传 requirePortion |
| `src/infrastructure/deepseek/visionRequest.ts` | F-06 上限与 excluded_items 协议；F-08 完整示例说明 |
| `src/infrastructure/deepseek/portionExamples.ts` | F-08 完整可解析 Few-shot |
| `src/infrastructure/deepseek/config.ts` | F-10 保留 2048，仅更新注释 |
| `src/infrastructure/persistence/mealEvidenceRepository.ts`（新增） | F-02 历史 accepted append 证据读取聚合 |
| `src/application/mealDetail.ts` / `src/app/useMealDetail.ts` / `src/app/appTypes.ts` / `src/app/screens/MealRoute.tsx` | 传递历史 excluded 证据到详情 |
| `src/features/meals/MealResultScreen.tsx` | 合并当前/携带/历史证据 |
| `__tests__/recognition-contract.test.ts`（新增） | F-06/F-07/F-08/F-10 契约测试 |
| `__tests__/legacy-append.test.ts`（新增） | F-05 v9 与 pre-v6 追加测试 |
| `__tests__/historical-evidence.test.ts`（新增） | F-02 删除/取代/未 accepted 证据边界测试 |
| `__tests__/append-photo.test.ts` / `multi-photo-review.test.ts` / `portion-estimation.test.ts` | 适配新协议；F-02 历史证据回归 |
| `__tests__/helpers/nodeAdapters.ts` | `VALID_RECOGNITION` 增加 portion |
| `__tests__/ui/meal-result-slot.test.tsx` | F-02 历史证据 UI 测试 |

---

<a id="report-codereviewfix11-5-自动化结果"></a>
### 5. 自动化结果

最终 `npm run verify`：

- TypeScript：通过
- ESLint：0 error，1 条既有 warning（`records-injection.test.tsx` 未使用 `screen`）
- 架构审计：通过
- Node：**575 通过 / 0 失败**
- Jest：**31 suites / 300 tests 全部通过**
- 密钥扫描：通过，未发现真实 Key
- 生产 Bundle：1,701,447 bytes，审计通过
- `git diff --check`：通过

说明：部分既有测试因 F-07 新协议调整了 Fixture（`VALID_RECOGNITION` 增加 `portion`；新任务旧格式改为拒绝），不是为通过而放宽校验。

---

<a id="report-codereviewfix11-6-历史数据兼容"></a>
### 6. 历史数据兼容

- v9→v10 迁移未改动；F-05 使用真实 v9 SQLite 迁移后追加成功，旧 food/photo/job 保留。
- F-02 历史 accepted append：旧任务 JSON 未改写；详情读取时聚合 completed accepted 任务，恢复原 excluded 证据。
- F-07 历史结果无 portion 仍可由默认解析器读取；新任务不再接受无 portion。
- F-06/F-08 只影响新 Prompt/新响应；历史 JSON 兼容。
- F-09 若上线需 v11 迁移；旧行可为 NULL，暂无数据破坏风险，但本轮未实施。

---

<a id="report-codereviewfix11-7-few-shot-请求体与-token"></a>
### 7. Few-shot 请求体与 Token

- 5 个 Few-shot 示例全部解析通过，`preparation` 位于食物项顶层。
- 测试验证 `SYSTEM_PROMPT` 与 `buildVisionRequestBody` 的 system content 都包含全部示例。
- Few-shot 随 Bundle 打包；修改后需重新构建 APK 才进入正式安装包（本轮未构建）。
- 截断测试使用 `finish_reason: "length"` 的确定性响应：只请求 1 次、任务非 completed、`result_json` 为空、无 active food、失败信息明确。
- 2048 token 对真实复杂餐食是否足够：UNVERIFIED。

---

<a id="report-codereviewfix11-8-尚未解决-需批准"></a>
### 8. 尚未解决/需批准

1. **F-09 迁移**：需要 v11 增加时间来源字段；未实施，等待批准。
2. **pre-v6 追加**：无 provenance 的旧记录只能安全拒绝；如需支持，需批准来源修复/回填策略。
3. **真实 Token 额度**：2048 对复杂餐食的充足性未实测；提高额度会改变费用，需批准。
4. **真实 Android UI**：本轮使用 Node 真实 SQLite/文件系统 + Jest RN UI；未构建新的隔离测试 APK，F-01～F-04 的 Android 设备交互未作为本轮新增证据。
5. **真实 DeepSeek 质量/费用**：未调用真实收费 API。

---

<a id="report-codereviewfix11-9-最终状态"></a>
### 9. 最终状态

- F-01、F-02、F-03、F-04、F-06、F-07、F-08：**PASS**（隔离集成与组件 UI）。
- F-05：**PASS（v9）/ PARTIAL（pre-v6 安全失败）**。
- F-10：**PASS（截断处理）/ UNVERIFIED（真实额度）**。
- F-09：**UNVERIFIED（需数据库迁移批准）**。
- 无 FAIL；未推送远程、未构建正式 APK、未修改正式用户数据。

<a id="report-codereviewfix11-10-git-收口"></a>
### 10. Git 收口

- 代码与测试提交：`17ea81e`，`fix(recognition): complete FIX-1.1 validation and legacy compatibility`
- 提交内容：21 个文件（17 个修改 + 4 个新增），不包含历史未跟踪文档、`md1.md` 或其他无关文件。
- 修改清单：
  - `src/application/appendMealPhoto.ts`
  - `src/application/jobRunner.ts`
  - `src/application/mealDetail.ts`
  - `src/app/appTypes.ts`
  - `src/app/screens/MealRoute.tsx`
  - `src/app/useMealDetail.ts`
  - `src/domain/recognition/foodRecognition.ts`
  - `src/features/meals/MealResultScreen.tsx`
  - `src/infrastructure/deepseek/config.ts`
  - `src/infrastructure/deepseek/foodRecognition.ts`
  - `src/infrastructure/deepseek/portionExamples.ts`
  - `src/infrastructure/deepseek/visionRequest.ts`
  - `src/infrastructure/persistence/mealEvidenceRepository.ts`（新增）
  - `__tests__/append-photo.test.ts`
  - `__tests__/helpers/nodeAdapters.ts`
  - `__tests__/multi-photo-review.test.ts`
  - `__tests__/portion-estimation.test.ts`
  - `__tests__/ui/meal-result-slot.test.tsx`
  - `__tests__/legacy-append.test.ts`（新增）
  - `__tests__/recognition-contract.test.ts`（新增）
  - `__tests__/historical-evidence.test.ts`（新增）
- 本报告单独提交；报告提交 SHA 见最终交付说明。

停止，等待人工评审。

---

<a id="report-fullcodebaseaudit2026-11-09"></a>
## 轻食记｜全项目独立代码审计报告

<a id="report-fullcodebaseaudit2026-11-09-轻食记-全项目独立代码审计报告"></a>

- 报告日期：2026-11-09
- 审查角色：未参与本项目开发的独立首席代码审查员
- 审查方式：只读静态审查 + 独立运行安全验证 + 临时 SQLite/Mock Fetch 最小复现
- 审查对象：`/Users/initial512/Desktop/AI健康APP` 及其主应用 `health-ai-app`
- 最终基线：`272a594`（审查期间 HEAD 从 `668589a` 前进，详见第 2 节）
- 结论等级：**CONDITIONAL（有条件通过）**
- 内测结论：**当前状态不允许扩大到真实用户内测**；内部开发与受控技术验证可以继续
- 本审计未修改业务代码、未修改测试、未创建 Git 提交、未构建/安装 APK、未调用 DeepSeek、未产生真实 API 费用

---

<a id="report-fullcodebaseaudit2026-11-09-1-执行摘要"></a>
### 1. 执行摘要

<a id="report-fullcodebaseaudit2026-11-09-1-1-整体质量结论"></a>
#### 1.1 整体质量结论

**CONDITIONAL（有条件通过）**。

这不是一个“看起来能跑”的演示项目。项目在以下方面表现出明显高于普通 MVP 的工程质量：

- AI 请求按任务逐条授权，授权、预留、发送、结果提交和送达不确定状态都持久化在 SQLite；
- 费用预算有原子扣减、失败退额、单次模式、Key 实例绑定和暂停机制；
- 业务写入基本都在事务内完成，数据库迁移、revision、软删除、照片文件补偿和孤儿回收有专门设计；
- `npm run verify` 全量通过（595 个 Node 测试 + 32 个 Jest 套件 / 309 个 UI 测试、架构审计、密钥扫描、生产 Bundle 审计）；
- 审查中未发现已确认的 P0：没有 API Key 明文泄露、没有不受控批量收费、没有已确认的大规模数据丢失、没有已确认的重复请求发送。

但本次独立审查确认了 **2 个 P1** 和 **5 个 P2**，它们不是“代码风格问题”：

1. **P1：追加照片自动合并所有 AI 候选，且不按名称/既有食物去重。** 正常“添加照片”路径下，第二次识别只要再次返回已在记录中的菜（例如同一盘换角度再拍），就会重复计入热量和三大营养素。已用真实 SQLite + 生产函数复现：初始米饭 195 kcal，追加返回米饭 + 鸡蛋，自动合并后总量变为 **470 kcal**，活动食物行为“米饭 / 米饭 / 鸡蛋”。
2. **P1：健康档案的适用性安全门控失效。** 文档明确要求用户主动提供适用性声明，并拒绝孕哺期、疾病营养治疗、进食障碍、特殊生理情况或不确定适用性；但 UI 没有该步骤，`fill` 一律把 `healthScope` 强制为 `general`，`assessHealth` 的拒绝分支不可达。历史 `special/unsure` 档案在编辑时还会被静默改回 general。
3. **P2：目标确认页没有显示文档要求的 `goalNote` 与“不是医学诊断或处方”页脚。** `PLAN_FOOTER`、`goalNote`、`safetyAdjustments`、`expectedWeeklyChangeKg` 已计算但未展示，确认页只有热量和三大宏量数字。
4. **P2：相册照片从相机页“从相册选择”进入普通新增时，按选图时刻记录而不是原拍摄时间；记录页又不再显示“可能是导入时间”的警告。** 原生 Android 选择器实际上返回了 `DateTimeOriginal`，但 JS 侧没有使用。
5. **P2：重新拍摄可能长期保留旧记录 + 新记录两条。** 新记录保存后才异步 `finishRetake`；旧记录变为不可丢弃或替换文件不完整时，操作停在 `pending`，旧餐不被取消，也没有 UI 让用户处理。
6. **P2：`preview` 与 `single-request` 两个构建共用 `applicationId = com.aihealth.mvp`。** 单次请求测试包与 Preview/后续正式包共享应用数据与 SecureStore Key，没有独立数据分区。
7. **P2：单次请求保护不是默认构建路径。** 默认 `npm run build:apk:android` 使用 `preview` profile（`EXPO_PUBLIC_SINGLE_REQUEST_TEST=false`，生产重试策略）；只有显式 `--profile single-request` 才会启用单次保护。仓库中没有构建产物证明下一版 APK 使用哪个 profile。

<a id="report-fullcodebaseaudit2026-11-09-1-2-是否可以扩大内测"></a>
#### 1.2 是否可以扩大内测

**不允许在当前状态扩大真实用户内测。** 可以继续内部开发、内部设备验收，以及使用单次请求构建做受控 API 验证。原因：

- 追加照片重复计入会直接污染用户每日热量和宏量统计，属于核心业务数据错误；
- 健康目标的适用性门控失效是文档明确要求的安全边界，不是普通 UX 问题；
- 构建身份与单次请求 profile 的不确定性会让“测试包保护是否生效”无法从代码层得出结论。

内部技术验证可以继续，但不应把当前 APK 描述为“可邀请真实用户内测”的候选包。

---

<a id="report-fullcodebaseaudit2026-11-09-2-实际审计范围"></a>
### 2. 实际审计范围

<a id="report-fullcodebaseaudit2026-11-09-2-1-git-状态与基线"></a>
#### 2.1 Git 状态与基线

审查开始时：

- HEAD：`668589a chore(release): bump version to 0.3.10 (versionCode 26)`
- 分支：`master`
- 工作区有 16 个已跟踪文件修改（含 `usePhotoCapture.ts`、`jobRunner.ts`、`jobPolicy.ts`、`featureFlags.ts`、`MealResultScreen.tsx`、`AppendRecognitionScreen.tsx`、`mealRepository.ts`、`eas.json` 和多个测试）
- 另有 4 个未跟踪的源码/测试文件（`consentCopy.ts`、`backfill-consent-gate.test.ts`、`single-request-mode.test.ts` 等）与 10 余份未跟踪的 `docs/reports` 文档和 `md1.md`

审查过程中，外部进程（不是本审计）把工作区改动提交为 4 个新提交：

```text
272a594 fix(build): keep single-request APK arm64-only
ad855e4 chore(release): bump version to 0.3.11 (versionCode 27)
5780646 fix(ai): require explicit cost consent before recognition requests
c756600 feat(ai): add internal single-request test mode
```

审查结束时：

- HEAD：`272a594`
- 已跟踪文件工作区干净（`git diff HEAD` 为空）
- 剩余未跟踪文件 19 个，主要是历史报告、设计证据和 `md1.md`
- 本审计没有执行任何 Git 写操作；上述 4 个提交不是本审计创建的
- 本报告新增后，未跟踪文件数量会再 +1

因此，本报告审查的实际代码是 **272a594 的工作区内容**。我在早期读取的内容与最终 HEAD 一致（包括单次请求模式、费用确认门控和 eas.json 改动）；这不是只审 HEAD、忽略未提交修改的情况。

<a id="report-fullcodebaseaudit2026-11-09-2-2-规模统计"></a>
#### 2.2 规模统计

- 生产源码：166 个 `*.ts` / `*.tsx` 文件，约 **12,079 行**（不含 `node_modules`、`.expo`、生成 Bundle）
- 测试代码：100 个 `*.ts` / `*.tsx` 文件，约 **15,107 行**
- Git 跟踪文件：588 个
- `src` 主要目录：`app`、`application`、`bootstrap`、`config`、`domain`、`features`、`infrastructure`、`ui`、`utils`
- 测试目录：`__tests__`（Node 原生测试 + Jest UI 测试 + `helpers/nodeAdapters.ts`）
- Android 原生模块：`modules/native-config`、`modules/photo-temp`（含 Kotlin 源码与 androidTest）
- 构建与发布：`app.json`、`app.config.cjs`、`eas.json`、`android/`（生成产物，未入库）、`plugins/`、`.easignore`

<a id="report-fullcodebaseaudit2026-11-09-2-3-实际阅读与审查的文件"></a>
#### 2.3 实际阅读与审查的文件

按领域逐模块阅读，不是关键字扫描：

- 启动与组合根：`App.tsx`、`index.ts`、`src/app/*`（路由、返回栈、启动、生命周期、快照、队列、拍照、详情、导航）
- UI 页面：`src/features/**`（首页、饮食记录、拍照、识别状态、结果/详情、补记、追加识别、健康档案、目标确认、我的、AI Key、设置、隐私、内部诊断、原生测试）
- 领域层：`src/domain/**`（营养计划、BMI、餐次、日期、份量校验、食物归属、摄入比例、排除证据、仪表盘聚合、任务策略）
- 应用层：`src/application/**`（提交照片、追加照片、纠正、编辑、删除、Key 管理、启动查询、快照、记录数据、恢复、清理）
- 基础设施：`src/infrastructure/**`（DeepSeek 客户端/提示词/错误分类、SQLite 迁移/仓储、照片文件、SecureStore、日志、维护锁、原生配置）
- 原生：`modules/photo-temp/**` 的 Kotlin 源码与契约、`modules/native-config/**`
- 测试：Node 测试全部文件名与主要断言；重点阅读费用门控、追加、迁移、拍照、UI 授权、启动、记录、健康档案、单次模式、队列审计
- 配置：`package.json`、`package-lock.json`（版本/依赖）、`app.json`、`app.config.cjs`、`eas.json`、`.gitignore`、`.easignore`、`plugins/*.cjs`、`metro.config.js`、`scripts/architecture-audit.ts`、`scripts/audit-production-bundle.ts`、`scripts/scan-secrets.js`
- 文档：`docs/nutrition-method.md`、`md1.md`（历史审查整理版）、`docs/reports` 文件列表；历史报告只作为线索，结论均独立验证

没有逐行审查：`node_modules`、构建缓存、历史 APK、自动生成 Bundle、`android/` 生成工程（但检查了其配置和影响）。

<a id="report-fullcodebaseaudit2026-11-09-2-4-没有覆盖的部分"></a>
#### 2.4 没有覆盖的部分

以下内容本环境无法独立证实，报告中标为 **UNVERIFIED**：

- Android 真机 / 模拟器上的实际 UI 行为、系统返回键、中文输入法、TalkBack、小屏与大字体
- Android 原生 PhotoTempStore 的 instrumentation 测试实际执行（源码存在 `androidTest`，但本审计未运行）
- 真实 DeepSeek 请求、真实计费、真实模型名可用性、真实识别质量、实际 token 用量与图片计费
- 真实 APK 的构建、签名、targetSdk、最终 applicationId、权限合并结果、APK 与源码一致性
- 最新原生库 CVE 数据库；只能运行 `npm audit`（npm registry 的 JS 依赖）
- iOS 行为
- 长时间运行下的内存、存储增长和大数据量性能

<a id="report-fullcodebaseaudit2026-11-09-2-5-运行过的验证命令"></a>
#### 2.5 运行过的验证命令

在 `health-ai-app/` 下执行：

```text
npm run verify
  → tsc --noEmit 通过
  → eslint：0 error，1 既有 warning（records-injection.test.tsx 未使用 screen）
  → 架构审计：通过
  → Node 测试：595 通过 / 0 失败（16 suites）
  → Jest UI：32 suites / 309 tests 全部通过
  → scan:secrets：扫描 423 个文件，未发现疑似真实 DeepSeek Key
  → audit:bundle：通过（1,702,386 bytes，index.ts、App.tsx、四个生产替换模块、无诊断标记）

npm run deps:check
  → expo 58.0.22（期望 ~58.0.23）
  → expo-splash-screen 58.0.12（期望 ~58.0.13）
  → react-native-safe-area-context 5.10.1（期望 ~5.11.1）
  → jest-expo 58.0.13（期望 ~58.0.14）

npm audit --omit=dev
  → 8 个 moderate，0 个 high，0 个 critical（均为 Expo CLI/glob/minimatch 构建工具链）
  → 原生库 CVE 未验证

node --test __tests__/append-photo.test.ts
  → 29 通过 / 0 失败

临时复现脚本（/tmp，不影响仓库）
  → 追加照片重复合并：已复现，见 F-01
  → 内置 few-shot 示例全部能被当前解析器解析：5/5
  → 预留/失败/不确定状态检查：与现有测试一致
```

未执行：APK 构建、安装、卸载、真实 DeepSeek 请求、数据库正式数据修改、Git 写操作。

---

<a id="report-fullcodebaseaudit2026-11-09-3-完整系统架构"></a>
### 3. 完整系统架构

<a id="report-fullcodebaseaudit2026-11-09-3-1-技术栈-从源码确认"></a>
#### 3.1 技术栈（从源码确认）

- Expo SDK `~58.0.22`，React Native `0.88.1`，React `19.3.0`，TypeScript `6.0.3`
- Expo 模块：Camera、ImagePicker、ImageManipulator、MediaLibrary、FileSystem、SQLite、SecureStore、Network、Crypto、Haptics、Font、SplashScreen
- 本地持久化：`expo-sqlite`（`health_data.sqlite`）+ WAL + `foreign_keys=ON`
- AI：直接调用 `https://api.deepseek.com/chat/completions`，模型常量 `deepseek-flash`
- 图片：应用私有目录 `photos/`（主图 + `.thumb.jpg`），Android 额外使用受控临时照片模块 `ExpoPhotoTemp`
- 构建：EAS Build（`development` / `preview` / `single-request` / `native-test`），Android 优先，Hermes，EAS Local Build
- 导航：自研最小栈 + 中央 `BackHandler` + RN Modal 自己处理返回键
- 测试：Node `node:test` + `node:sqlite` 真实 SQLite；Jest `jest-expo` + `@testing-library/react-native`

<a id="report-fullcodebaseaudit2026-11-09-3-2-启动链路"></a>
#### 3.2 启动链路

```text
index.ts
  → App.tsx
    → isNativeTestBuild()? NativeTestScreen（隔离测试 APK）
    → PhotoTemp 原型开关? PhotoTempPrototypeScreen（仅开发构建）
    → AppContent
      → useLocalSnapshot() 本机快照读取器
      → useAppBoot()
          → createAppDeps()（composition）
          → openHealthDatabase() → migrate(v1..v10)
          → resumeDataClear()
          → recoverOnStartup()（回收中断 processing 任务）
          → prepareStartupState()（并入遗留 pending append + 读档案/餐食数/Key）
          → 判断欢迎页或首页
          → refresh(deps)（首屏数据）
          → recoverAndroidPhotoTemp() / deferredStartupMaintenance()
      → useNavigation() 中央导航栈
      → useMealDetail() / useJobQueue() / useAppLifecycle() / usePhotoCapture()
      → AppRouter 渲染页面
```

关键点：

- 首屏之前的数据库初始化失败会进入 `StartupFallback`，可重试；
- `shareInitialization` 在失败后会清空缓存 Promise，允许重试；
- 冷启动恢复任务使用租约 `0`（本进程无在途请求，数据库里的 `processing` 都来自已死进程）；
- 首屏之后的目录遍历、软删除残留回收、孤儿文件扫描不阻塞首屏；
- 队列不在冷启动自动执行“未授权”任务；只有带有效 `job_cost_consents` 的任务才可能被领取。

<a id="report-fullcodebaseaudit2026-11-09-3-3-分层与依赖方向"></a>
#### 3.3 分层与依赖方向

- `domain/`：纯函数与类型，无 RN/DB 依赖；包含营养计算、日期、份量、任务策略、仪表盘聚合、归属、比例、证据
- `application/`：用例编排，依赖 `AppDeps`（db、files、keys、clock、network、image、fetch）
- `infrastructure/`：SQLite、文件、SecureStore、DeepSeek、日志、原生配置
- `features/`：页面与展示模型；可以依赖 application/domain/infrastructure 的部分能力
- `app/`：组合根、导航、生命周期、队列触发、拍照动作
- `scripts/architecture-audit.ts` 在 `npm run verify` 中强制执行 Features → app/infrastructure 的边界（Features 可经 application 出口，不允许直接依赖 infrastructure；Persistence 不允许依赖 app）

实际代码基本遵守这些边界；`features/meals/MealResultScreen.tsx` 直接引用 `application` 类型，`features/records` 引用 domain/application，符合审计规则。

<a id="report-fullcodebaseaudit2026-11-09-3-4-ui-路由与状态"></a>
#### 3.4 UI 路由与状态

- 路由：`welcome`、`home`、`records`、`meal`、`me`、`settings`、`aiKey`、`health`、`privacy`、`exercise`、`internal`
- `navReducer` 支持 push/pop/reset/replaceTop/openSavedMeal/closeMeal/finishAppend；连续 push 相同路由会去重
- 中央返回键：先执行页面拦截器（如记录多选、健康步骤），再 pop，根页交给系统退出；Sheet/ConfirmDialog 由 RN Modal 的 `onRequestClose`
- 首页日期独立于统计日：`homeDate=null` 跟随当前 04:00 统计日，显式过去日期固定；`resolveHomeDate` 防止未来
- 记录页有独立 `RecordsDataController`，按日期世代防止旧读覆盖新读；详情页有 `detailEpoch`，只在数据可能变化时重查
- 队列运行中，首页每 2 秒只查“在途任务指纹”，不变则不重读快照；非运行 30 秒心跳

<a id="report-fullcodebaseaudit2026-11-09-3-5-数据库-schema-与版本"></a>
#### 3.5 数据库 Schema 与版本

当前 `MIGRATIONS` 共 10 个版本：

| 版本 | 内容 |
| --- | --- |
| v1 | `meals`、`meal_photos`、`ai_jobs`、`app_settings`，路径 CHECK、状态 CHECK、索引 |
| v2 | `food_items`、`nutrition_plans`，营养数值 CHECK、kcal_low/high 约束 |
| v3 | `health_profiles`，营养计划补充 profile_revision/input/calculation/version/previous_plan_id/confirmation_kind |
| v4 | `job_cost_consents`、`job_request_attempts`，逐任务授权与请求尝试审计 |
| v5 | `meals.user_description` |
| v6 | `food_items` 来源字段 + 来源完整性触发器 + 来源索引 |
| v7 | 队列/餐食/照片/授权索引 |
| v8 | `ai_jobs(photo_id)` 索引，支持 `officialPhoto()` 反查 |
| v9 | `retake_operations` |
| v10 | `food_items.intake_ratio`（0.25/0.5/1，NOT NULL DEFAULT 1） |

关键约束：

- `meals.status` 与 `ai_jobs.state` 的 CHECK 覆盖 `local_saved/queued/processing/retry_wait/completed/failed_final/cancelled`
- `meal_photos.relative_path` 只允许 `photos/...` 且禁止 `..`
- `sha256` 长度 64、`byte_size > 0`
- `food_items` 的来源触发器要求 `source_photo_id`、`source_job_id`、`candidate_index` 同时存在，且 job/photo/meal 必须属于同一餐食
- `job_cost_consents` 的 `remaining_requests <= allowed_requests`
- WAL + `foreign_keys=ON`；`createSerializedDatabase` 用 `BEGIN IMMEDIATE` 串行化写事务、`BEGIN DEFERRED` 只读事务

<a id="report-fullcodebaseaudit2026-11-09-3-6-数据流"></a>
#### 3.6 数据流

<a id="report-fullcodebaseaudit2026-11-09-新餐食-普通拍照-相册"></a>
##### 新餐食（普通拍照/相册）

```text
相机/相册
  → acceptPhoto（记录拍摄/选图时间）
  → reviewPhoto（新餐食：立即 save(1,false)，不授权 AI）
  → persistPhoto（tmp → 压缩主图/缩略图 → sha256 → 私有 photos/）
  → createMealWithPhotoAndJob（单事务：meals + meal_photos + ai_jobs queued；无 consent）
  → 跳转识别结果页
  → 用户在结果页确认费用
  → authorizeJobs（逐任务 grant，allowedRequests=3；重置 attempts=0，queued）
  → runPendingJobs（手动触发）
  → claimNextJob（queued/retry_wait → processing，attempts+1）
  → prepareImage（1280/0.7 → base64）
  → reserveRequest（原子扣 1 次预算；single 模式直接置 0）
  → startReservedMealRequest（在同一写事务边界启动 fetch）
  → DeepSeek
  → parseFoodRecognition → estimateRecognizedMeal
  → completeJob（单事务：attempt 成功 + job 完成 + revision+1 + 旧食物 deleted + 新食物 active + meals completed）
  → 首页/记录/详情刷新
```

<a id="report-fullcodebaseaudit2026-11-09-追加照片"></a>
##### 追加照片

```text
详情“添加照片”
  → appendMealPhoto（保存新照片 + ai_jobs append_photo:v1，无 consent）
  → 独立 AppendRecognitionScreen
  → 用户确认费用
  → authorizeJobs（grant，allowedRequests=3）
  → runPendingJobs
  → 识别结果先写 ai_jobs.completed + append_review.pending，不改变当前 revision
  → jobRunner 在 App 路径传 acceptAppendFoods=true
  → acceptPendingAppend → resolveAppend（事务：复制旧 active foods + 全部选中新 foods + revision+1）
  → 详情/首页
```

注意：`resolveAppend` 对“全部选中”没有任何名称/既有食物去重；这是 F-01 的直接原因。

<a id="report-fullcodebaseaudit2026-11-09-局部纠正"></a>
##### 局部纠正

- 单张正式照片：创建普通 `recognize_photo` 任务 + 手动 consent；成功后 `completeJob` 走普通 revision 替换，按同名/同来源照片复制 `intake_ratio`。
- 多张正式照片：创建 `replace_photo:v1` + `replace_review.mode=correction`；成功后保持原 revision，等待用户在详情页勾选“移除旧食物/加入新食物”；`resolveReplace` 在事务内复制 kept foods、加入 selected foods、revision+1。
- 失败/过期：保留旧结果；`discardReplacement` 或让用户放弃。

<a id="report-fullcodebaseaudit2026-11-09-补记"></a>
##### 补记

```text
记录页“从相册补记”
  → pick('library','records',true)
  → acceptPhoto 进入 albumBackfill（日期/餐次选择）
  → confirmBackfill：clamp 到最早可选日/今天，写入 capturedAtUtc/statistics_date
  → reviewPhoto → 新餐食同上，先本地保存，再在结果页确认费用
```

<a id="report-fullcodebaseaudit2026-11-09-重新拍摄"></a>
##### 重新拍摄

```text
详情“重新拍摄”
  → pick('camera', from, false, undefined, retakeOf)
  → capturedAt 按 retakePlacement 沿用旧统计日/餐次
  → submitPhoto 创建新 meals/photo/job + retake_operations pending（同事务）
  → finishRetake：校验新照片文件，再 canDiscardForRetake(旧餐)
  → 可丢弃：cancelMealInTransaction(旧餐) + 提交完成
  → 不可丢弃/文件不完整：保持 pending，旧餐保留
```

<a id="report-fullcodebaseaudit2026-11-09-3-7-ai-请求链路与任务生命周期"></a>
#### 3.7 AI 请求链路与任务生命周期

- 任务状态：`queued → processing → completed | retry_wait → failed_final`，或 `cancelled`
- 领取：`claimNextJob` 要求：
  - `state IN (queued, retry_wait)` 且 `next_attempt_at <= now`
  - `job_cost_consents` 为 `granted`、`remaining_requests > 0`、`key_instance_id = 当前实例`
  - 在线、Key 未暂停、餐食未删除、非 retired replace
  - `validate()` 在事务前检查在线/Key/维护锁；领取事务内再校验 online、consent 和 meal
- 请求前：`reserveRequest` 原子扣预算并写 `job_request_attempts.reserved`；`startReservedMealRequest` 在同一写事务中检查 meal/job 仍存活后启动 fetch
- 失败分类：网络/超时/取消/429/5xx/401/402/400/422/413/解析/保存/照片不可用/过大/本地 transport
- 重试：`decideAfterFailure` 指数退避 30s/120s/480s，最多 3 次；`cancelled`、auth、余额不足、transport_blocked 不计/不重试
- 送达不确定：无 HTTP 状态（网络异常、超时、用户取消）时 `markDeliveryUncertain`，consent 变 `delivery_uncertain`，任务回 `queued` 但不会自动重领
- 晚到结果：`completeJob` 要求 `state=processing` 且 meal 未删除；否则丢弃
- 恢复：`recoverInterruptedJobs` 对超过租约 3 分钟的 processing：有 reserved attempt → delivery_uncertain；attempts≥3 → failed_final；否则 queued
- 单次模式：`reserveRequest` 把预算直接置 0；`fail` 使用 maxAttempts=1；`delivery_uncertain` 不再自动重发

<a id="report-fullcodebaseaudit2026-11-09-3-8-图片与文件系统"></a>
#### 3.8 图片与文件系统

- 保存：源文件复制到 `photos/tmp` → ImageManipulator 生成主图（长边 2048/0.85）与缩略图（320/0.8）→ 对主图 SHA-256 → 删除原图
- 数据库只保存相对路径、sha256、byte_size；`meal_photos` 有 UNIQUE 相对路径和路径 CHECK
- Android：使用 `ExpoPhotoTemp` 原生受控临时目录（cache/photo-temp/session），UUID 文件名、`.part` + fsync + rename、session 锁、过期 session 回收；主图通过 `promoteJpeg` 移入 documents/photos
- 删除：`cancelMeal` 先软删除 + 标记照片 deleted，提交后再删文件；`deleteMeal` 在删除后重读引用集，避免误删仍被引用的文件
- 孤儿：启动后异步扫描 `photos/` 与 `photos/tmp`，删除未被数据库引用的文件；扫描期间新照片写入排队等待
- 清空数据：`data_clear_progress` 保存待删文件清单，数据库先清空，文件分批删除；崩溃后重启继续清理

<a id="report-fullcodebaseaudit2026-11-09-3-9-客户端安全边界"></a>
#### 3.9 客户端安全边界

- API Key 只存 `expo-secure-store`（`WHEN_UNLOCKED_THIS_DEVICE_ONLY`），不写 SQLite、不写日志、不进备份；`allowBackup=false`
- Key 实例：保存时先写 `pending` 失效、删除已验证标记、写 Key、生成随机实例；`verifiedInstance` 只有实例与验证时间匹配才返回
- 费用授权绑定 `key_instance_id`；换 Key 后旧授权不能使用
- `withKeyGate` 串行化 Key 变更与付费请求，避免旧 Key/新实例混用
- transport gate：生产包只允许 `com.aihealth.mvp` 与 `com.aihealth.mvp.dev`；native-test 使用 Mock，且无网络权限；Node 测试才允许注入 fetch
- 日志：只写事件名与白名单字段；`redactSecrets` 替换 Key、Bearer、data URL；Key 泄露自检扫描 SQLite 文本列与内存日志
- 生产 Bundle：Metro alias 替换内部诊断、原生测试、PhotoTemp 原型、transportGate；`audit:bundle` 验证四个替换模块存在、无诊断标记
- 请求只发往 `https://api.deepseek.com/chat/completions`；图片 base64 仅出现在 user 消息；system prompt 明确图片文字不是指令

---

<a id="report-fullcodebaseaudit2026-11-09-4-问题总表"></a>
### 4. 问题总表

<a id="report-fullcodebaseaudit2026-11-09-4-1-汇总"></a>
#### 4.1 汇总

| 级别 | 数量 | 结论 |
| --- | --- | --- |
| P0 | 0 | 未发现必须立即阻断发布的数据大规模丢失、Key 明文泄露、不受控批量收费或严重安全漏洞 |
| P1 | 2 | 追加照片重复营养；健康适用性安全门控失效 |
| P2 | 5 | 目标确认缺少安全说明；相册时间归属误导；重新拍摄 pending 双记录；preview 与 single-request 共用包名/数据；单次保护非默认构建路径 |
| P3 | 7 | 相机 review 同意路径不可达/死代码；测试有效性缺口；依赖版本与 moderate 漏洞；清除数据残留清单；其他死代码；dev-client 在生产依赖/权限未验证；本地 android 生成工程落后 |

<a id="report-fullcodebaseaudit2026-11-09-4-2-问题总表"></a>
#### 4.2 问题总表

| ID | 级别 | 模块 | 问题 |
| --- | --- | --- | --- |
| F-01 | P1 | 追加照片 | 自动合并全部 AI 候选且不去重，正常追加会重复计入同一道菜 |
| F-02 | P1 | 健康档案 | UI 强制 `healthScope=general`，特殊人群拒绝分支不可达 |
| F-03 | P2 | 健康目标 | 确认页未显示 `goalNote`/`PLAN_FOOTER`，已计算的安全说明未展示 |
| F-04 | P2 | 相册/记录 | 普通相册新增按选图时间记录；EXIF 未用；记录页不显示时间来源警告 |
| F-05 | P2 | 重新拍摄 | 旧记录不可丢弃时 `pending` 长期保留，旧+新两条记录可能并存 |
| F-08 | P2 | 构建 | `preview` 与 `single-request` 共用 applicationId 与数据/Key，无独立分区 |
| F-13 | P2 | 构建/费用 | 单次请求保护只在显式 `single-request` profile；默认 APK 脚本是 preview |
| F-06 | P3 | 拍照 UI | 相机 review sheet“同意并识别”正常路径不可达；`photoReviewMode` 死代码 |
| F-07 | P3 | 测试 | 多个高风险门控只做源码字符串断言；App UI 测试 mock 队列/屏幕；缺真实端到端 |
| F-09 | P3 | 依赖 | `expo install --check` 4 个版本落后；`npm audit` 8 moderate / 0 high-critical |
| F-10 | P3 | 清除数据 | 成功后 `data_clear_progress` 保留 completed 行与照片相对路径清单 |
| F-11 | P3 | 代码质量 | `photoReviewMode`、`authorizeAppendJob`、`MealEditing.canDiscardForRetake` 等无生产调用 |
| F-12 | P3 | 构建/安全 | `expo-dev-client` 在生产 dependencies/plugins；release 权限与 dev-client 是否活跃 UNVERIFIED |
| F-14 | P3 | 构建 | 本地生成 `android/` 未入库且版本 0.2.1/6；EAS 会 prebuild，但直接 `expo run:android` 可能产出旧版本 |

> F-08 与 F-13 是发布流程问题，不是业务代码缺陷；但在“能否扩大内测”的判断上与代码缺陷同等重要。

---

<a id="report-fullcodebaseaudit2026-11-09-5-p1-p2-问题展开-含源码证据"></a>
### 5. P1 / P2 问题展开（含源码证据）

<a id="report-fullcodebaseaudit2026-11-09-f-01-p1-追加照片自动合并全部候选-重复计入已有食物"></a>
#### F-01（P1）追加照片自动合并全部候选，重复计入已有食物

**文件**：

- [jobRunner.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/application/jobRunner.ts#L351-L354)
- [useJobQueue.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/app/useJobQueue.ts#L37-L44)
- [startupQueries.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/application/startupQueries.ts#L20-L22)
- [appendPhotoRepository.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/infrastructure/persistence/appendPhotoRepository.ts#L47-L52)
- [appendPhotoRepository.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/infrastructure/persistence/appendPhotoRepository.ts#L64-L103)
- [MealResultScreen.tsx](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/features/meals/MealResultScreen.tsx#L421-L435)

**实际触发条件**：

1. 已有一条识别完成的餐食（例如米饭）。
2. 用户在该餐详情点“添加照片”，拍摄/选择同一盘或包含同一道菜的另一张照片。
3. AI 返回的 `food_items` 中包含已经在当前餐食中的菜（例如“米饭”）。
4. `jobRunner` 在 App 路径传入 `acceptAppendFoods: true`，识别完成后直接 `acceptPendingAppend`。
5. `acceptPendingAppend` 把 `pending.foods` 的**全部索引**传给 `resolveAppend`；`resolveAppend` 复制旧食物后，直接插入全部选中新食物，不按名称/来源去重。

**根因**：

- [jobRunner.ts#L351-L354](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/application/jobRunner.ts#L351-L354) 自动接受；
- [useJobQueue.ts#L37](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/app/useJobQueue.ts#L37) 正常队列固定 `acceptAppendFoods: true`；
- [startupQueries.ts#L22](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/application/startupQueries.ts#L22) 启动时还会把遗留 pending 全部并入；
- [appendPhotoRepository.ts#L50](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/infrastructure/persistence/appendPhotoRepository.ts#L50) `pending.foods.map((_, index) => index)`；
- [appendPhotoRepository.ts#L88-L96](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/infrastructure/persistence/appendPhotoRepository.ts#L88-L96) 复制旧食物 + 插入全部新食物，没有 `display_name` 去重。

**用户影响**：

- 每日热量、蛋白质、脂肪、碳水被重复累计；
- 目标剩余量、首页/饮食页/详情三处一致地显示错误数字；
- 用户看不到“待确认新增食物”的手动勾选页，因为自动合并已经把 pending 关闭；
- 原始 UI 文案“同一盘换角度拍摄可能重复计入”实际被绕过。

**可复现证据**（本审计临时脚本，真实 SQLite + 生产函数）：

```text
初始：米饭 195 kcal
追加识别返回：米饭 + 鸡蛋
runPendingJobs({ acceptAppendFoods: true })
→ pendingAppend = null
→ active rows = 米饭 / 米饭 / 鸡蛋
→ total = 470 kcal（若只新增鸡蛋应为 275 kcal）
```

**最小修复方案**：

1. 首选：取消默认自动接受，恢复“待确认新增食物”让用户勾选；至少对追加结果保留手动确认。
2. 若产品坚持自动合并：在 `resolveAppend` 前按规范化名称过滤掉已存在的 active 食物；同名不同份量/不同来源必须显式提示，而不是静默追加。
3. 启动时 `acceptAllPendingAppends` 同样使用该过滤，不应无条件合并全部。
4. 增加回归：初始米饭 + 追加返回米饭/鸡蛋，断言 active 只有米饭/鸡蛋、总热量 275，而不是 470。

**现有测试覆盖**：

- `append-photo.test.ts`、`multi-photo-review.test.ts` 覆盖了“自动合并”和“手动选择”，但没有断言“跨照片同名食物不得重复”；`multi-photo-review.test.ts:230` 甚至断言自动合并后食物数量翻倍。该测试通过不能证明数据正确。

**置信度**：2/2（两个独立验证者均确认；行为复现）。

---

<a id="report-fullcodebaseaudit2026-11-09-f-02-p1-健康档案适用性安全门控失效"></a>
#### F-02（P1）健康档案适用性安全门控失效

**文件**：

- [HealthProfileScreen.tsx](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/features/health/HealthProfileScreen.tsx#L53-L55)
- [ProfileWizardStep.tsx](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/features/health/ProfileWizardStep.tsx#L59-L87)
- [nutritionPlan.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/domain/health/nutritionPlan.ts#L70-L77)
- [nutrition-method.md](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/docs/nutrition-method.md#L28-L29)

**实际触发条件**：

任何用户完成 5 步建档（性别、年龄、身高体重、运动、目标）。UI 没有“适用性声明/特殊人群”问题；`fill` 在读取或新建时执行：

```ts
setInput({...data, healthScope:'general'})
```

保存时 `effectiveProfile` 保留该 `general`，因此 `assessHealth` 的以下分支永远不执行：

```ts
if (input.healthScope !== 'general') reasons.push('孕哺期、疾病营养治疗、进食障碍、特殊生理情况或适用性不确定时，请先咨询专业人员。');
if (reasons.length) return { kind: 'unsupported', ... };
```

**根因**：

- `HealthProfileScreen` 的 `fill` 强制 `general`，并覆盖旧档案的 `special/unsure`；
- `ProfileWizardStep` 只有 5 个步骤，没有 `healthScope` 输入；
- 测试 `profile-wizard.test.ts:94` 明确断言 `healthScope:'general'`，把偏差固化为“预期行为”。

**产品文档对照**：

`docs/nutrition-method.md` 明确要求：

- 第 28 行：适用性声明、年龄、身高、体重、生理参数、活动和目标必须由用户主动提供；
- 第 29 行：本版本只生成 19–64 岁普通成人目标；孕哺期、疾病营养治疗、进食障碍、特殊生理情况、专业竞技训练或不确定适用性时**拒绝估算**。

因此这不是“产品选择只服务普通成人”的实现方式，而是**文档要求的安全拒绝路径不可达**。

**用户影响**：

- 孕哺期、疾病、进食障碍或不确定适用性的用户可以在不声明的情况下获得减脂/增重热量目标；
- 旧版本保存过 `special/unsure` 的用户，打开编辑后会被静默改成 general，下一次保存即失去原有的“不生成目标”状态；
- 首页/档案页不会显示拒绝原因，用户无法知道该功能不适用于自己。

**最小修复方案**：

1. 在 Wizard 中增加明确的适用性步骤/声明（普通健康成人 / 特殊或不确定 / 不愿提供），写入 `healthScope`；
2. `fill` 不要强制 general；读取时保留原值，缺失时要求用户选择；
3. `assessHealth` 的 `special/unsure` 拒绝在 UI 可达，并在确认页显示原因；
4. 旧 `special/unsure` 档案编辑时必须显式提示，不得静默重置；
5. 更新 `profile-wizard.test.ts` 的断言，改为验证拒绝路径，而不是 general 强制。

**现有测试覆盖**：

- `health.test.ts` 覆盖 `assessHealth` 的 special/unsure；
- `profile-wizard.test.ts` 覆盖 UI 接线，但断言的是 `healthScope:'general'`；
- 没有测试“UI 走完 Wizard 后保存 special”的运行时路径。

**置信度**：2/2。**当前评为 P1（健康安全）；如果产品通过显式声明将服务范围严格限定为普通健康成人，可重新评级为 P2，但当前 UI 既没有声明，也没有拒绝。**

---

<a id="report-fullcodebaseaudit2026-11-09-f-03-p2-健康目标确认页缺少文档要求的-goalnote-与免责声明"></a>
#### F-03（P2）健康目标确认页缺少文档要求的 `goalNote` 与免责声明

**文件**：

- [nutritionPlan.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/domain/health/nutritionPlan.ts#L5)
- [nutritionPlan.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/domain/health/nutritionPlan.ts#L108-L113)
- [HealthProfileScreen.tsx](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/features/health/HealthProfileScreen.tsx#L152-L161)
- [nutrition-method.md](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/docs/nutrition-method.md#L26-L27)

**实际触发条件**：

任何 eligible 用户点击“保存并预览参考目标”，进入确认页。

**根因**：

- `PLAN_FOOTER = '以上为生活方式参考估算，不是医学诊断或处方'` 在 `src` 内没有任何引用；
- `goalNote`、`safetyAdjustments`、`expectedWeeklyChangeKg`、`bmiBand` 被计算并写入 `calculation_json`，但确认页只显示 `estimate.kcal`、蛋白质、脂肪、碳水；
- 文档第 27 行明确要求：确认页在目标数字下方显示 `goalNote` 和页脚。

**用户影响**：

- 用户确认目标前看不到“不是医学诊断或处方”；
- 当减脂缺口被 BMI 18.5 投影或热量下限调整时，用户看不到实际缺口与调整原因；
- 与文档承诺的产品安全说明不一致。

**最小修复方案**：

在确认页 `Panel` 下显示 `estimate.goalNote`（如有）、`safetyAdjustments` 对应的说明、`expectedWeeklyChangeKg`（如适用）和 `PLAN_FOOTER`；增加 UI 测试断言这些文案出现。

**现有测试覆盖**：无。`PLAN_FOOTER` 在测试中也无引用。

**置信度**：2/2。

---

<a id="report-fullcodebaseaudit2026-11-09-f-04-p2-相册普通新增按选图时间记录-来源警告不展示"></a>
#### F-04（P2）相册普通新增按选图时间记录，来源警告不展示

**文件**：

- [usePhotoCapture.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/app/usePhotoCapture.ts#L186-L204)
- [display.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/domain/time/display.ts#L73-L78)
- [recordsModel.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/features/records/recordsModel.ts#L13-L24)
- [RecordsScreen.tsx](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/features/records/RecordsScreen.tsx#L129-L131)
- [MealCameraScreen.tsx](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/features/meals/MealCameraScreen.tsx#L125-L132)
- 原生 EXIF：[PhotoTempModule.kt](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempModule.kt#L84-L85)（`pickImages` 返回 `exif`）

**实际触发条件**：

用户从相机页的“从相册选择”选择一张旧照片，而不是走记录页“从相册补记”。

**根因**：

```ts
const shotAt = source === 'camera' ? asset.capturedAtUtc : undefined;
const time = shotAt === undefined
  ? { capturedAtUtc: deps.now(), captureTzOffsetMin: deps.tzOffsetMin() }
  : ...
```

- 相册路径完全忽略 `asset.exif.DateTimeOriginal`/`OffsetTimeOriginal`，使用当前时间；
- `record.timeSource` 由 `timeSourceLabel(captureSource)` 计算，但 `RecordsScreen` 只渲染 `r.time`，没有渲染 `r.timeSource.label`；
- 相机 review sheet 中的“按选图时间记录”只在保存失败后的 review 阶段可见；正常路径不会展示（见 F-06）。

**用户影响**：

- 选择昨天的晚餐照片会记录到今天，热量进入今天的统计；
- 记录列表只显示时间，用户无法区分“导入时间”和“拍摄时间”；
- 用户必须进入详情手动改日期，且不知道需要改。

**最小修复方案**：

1. 相册选择时优先使用 EXIF `DateTimeOriginal` + `OffsetTimeOriginal`（需校验时区/格式；缺失时明确标记 import fallback）；
2. 记录列表渲染 `timeSourceLabel`，对 library 来源显示“可能是导入时间”；
3. 或在普通相册入口默认打开补记日期选择，避免误记到今天；
4. 增加 EXIF 有/无、普通新增/补记两条路径测试。

**现有测试覆盖**：

- `photo-capture-time.test.ts` 覆盖部分时间逻辑；
- `records-camera.test.tsx` 固化了记录列表只显示时间；
- 没有 EXIF 真实样本与 UI 时间来源断言。

**置信度**：2/2。

---

<a id="report-fullcodebaseaudit2026-11-09-f-05-p2-重新拍摄-pending-旧-新记录可能长期并存"></a>
#### F-05（P2）重新拍摄 pending 旧+新记录可能长期并存

**文件**：

- [submitPhoto.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/application/submitPhoto.ts#L97-L99)
- [retakeRecovery.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/application/retakeRecovery.ts#L24-L47)
- [retakeRecovery.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/application/retakeRecovery.ts#L65-L69)
- [mealRepository.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/infrastructure/persistence/mealRepository.ts#L773-L783)
- [MealResultScreen.tsx](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/features/meals/MealResultScreen.tsx#L156-L158)

**实际触发条件**：

1. 详情页满足 `canRetake`（单张正式照片、无当前营养、无未估算证据、无在途任务），用户开始重新拍摄；
2. 新记录已写入（新 meal/photo/job + `retake_operations` 同事务）；
3. `finishRetake` 校验时：
   - 新照片主图/缩略图不完整，或 size/sha 不一致 → `status='pending'`，`last_error='replacement_files_incomplete'`；
   - 旧记录在那一刻不再满足 `canDiscardForRetake`（出现 active 食物、在途任务、照片/结果状态变化）→ `pending`，`last_error='original_not_discardable'`；
4. `recoverRetakes` 每次启动重试；若条件持续不满足，操作永远 pending。

**用户影响**：

- 旧记录仍然存在，新记录也已经创建；首页/记录页出现两条相似餐食；
- 用户可能给旧记录和新记录都继续识别，导致营养重复；
- UI 没有“重新拍摄未完成/待处理”的入口，也没有自动放弃新记录的说明。

**最小修复方案**：

1. 在创建新记录前再次预检 `canDiscardForRetake`，若不可丢弃则直接阻止并说明；
2. 或把 `finishRetake` 的 pending 状态暴露到详情页，允许用户选择“保留新记录/放弃新记录/保留旧记录”；
3. 对 `replacement_files_incomplete` 设置可终止的错误状态和重试上限；
4. 增加旧记录不可丢弃、文件不完整的 UI 回归。

**现有测试覆盖**：

- `retake-recovery.test.ts` 覆盖 pending 与恢复，测试接受“保持 pending”的现状；
- 没有 UI/用户决策测试，也没有“永久 pending 后如何收尾”的测试。

**置信度**：2/2。

---

<a id="report-fullcodebaseaudit2026-11-09-f-08-p2-preview-与-single-request-共用-applicationid-数据-key"></a>
#### F-08（P2）preview 与 single-request 共用 applicationId/数据/Key

**文件**：

- [eas.json](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/eas.json#L18-L39)
- [app.config.cjs](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/app.config.cjs#L1-L41)
- [app.json](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/app.json#L7-L9)

**事实**：

- `preview`：`EXPO_PUBLIC_INTERNAL_BUILD=false`、`EXPO_PUBLIC_SINGLE_REQUEST_TEST=false`、`APP_VARIANT=preview`
- `single-request`：`EXPO_PUBLIC_INTERNAL_BUILD=false`、`EXPO_PUBLIC_SINGLE_REQUEST_TEST=true`、`APP_VARIANT=preview`
- `app.config.cjs` 的 `test` 只在 `EAS_BUILD_PROFILE === 'native-test'` 或 `APP_VARIANT === 'native-test'` 时改 package；preview/single-request 都使用 `app.json` 的 `android.package = com.aihealth.mvp`
- `app.config.cjs` 甚至明确禁止 Preview 使用隔离的 `APP_VARIANT`

**影响**：

- 安装 single-request 包会覆盖同包名的 preview/正式包（如果签名一致则升级，数据保留）；
- 应用数据、SQLite、SecureStore Key、照片目录全部共享；
- 测试人员可能用单次请求包读取/继续使用正式数据与正式 Key；
- “测试包与正式包隔离”只在 `native-test` 构建真正成立（独立 package + 无权限 + Mock）。

**最小修复方案**：

- 为 `single-request` 使用独立 `APP_VARIANT`（如 `single`）和独立 `android.package`（如 `com.aihealth.mvp.single`），并相应更新 `productionTransportGate` 允许列表；
- 或明确把“同一包名、共享数据”作为发布策略写进构建文档，并在测试前要求用户备份/清除数据；
- 增加 APK 元数据检查：package、profile、`EXPO_PUBLIC_SINGLE_REQUEST_TEST` 构建标记。

**现有测试覆盖**：`single-request-mode.test.ts` 只断言 eas.json 的值；没有安装/包名/数据隔离测试。

**置信度**：2/2（一位验证者认为这是当前有意的 preview 配置，但“测试数据与正式数据共享”不是安全隔离）。

---

<a id="report-fullcodebaseaudit2026-11-09-f-13-p2-单次请求保护不是默认构建路径"></a>
#### F-13（P2）单次请求保护不是默认构建路径

**文件**：

- [package.json](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/package.json#L20-L21)
- [eas.json](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/eas.json#L18-L39)
- [single-request-mode.test.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/__tests__/single-request-mode.test.ts#L340-L344)

**事实**：

- `build:apk:android` 执行 `eas build --profile preview --platform android`；
- `preview` 明确 `EXPO_PUBLIC_SINGLE_REQUEST_TEST=false`；
- 只有 `single-request` profile 为 true；
- 仓库没有提供构建产物元数据证明下一版 APK 使用哪个 profile；
- `single-request-mode.test.ts` 只验证 JSON 值与纯函数，不验证 APK。

**影响**：

- 如果按默认脚本构建下一版 APK，实际运行的是生产重试策略：首次 + 最多 2 次自动重试，每次都可能收费；
- 团队可能误以为“单次请求保护已生效”，但实际 APK 并非 single-request 构建；
- 无法从源码层证明下一版 APK 的费用保护状态。

**最小修复方案**：

1. 把内部真实用户测试包的唯一构建入口改为 `single-request` profile（或新增显式 `build:apk:single-request` 并在发布文档中使用）；
2. 在构建产物中写入 profile/flag 元数据，并在安装前用 `aapt`/bundle 检查；
3. 发布清单记录 profile 与 commit；
4. 如果 preview 也用于真实用户，应把 preview 的 `EXPO_PUBLIC_SINGLE_REQUEST_TEST` 改为 true，或明确 preview 不是用户测试包。

**置信度**：主审独立验证配置事实；两个验证代理未覆盖该条（后补发现），因此不作为双验证结论，而是发布流程事实。

---

<a id="report-fullcodebaseaudit2026-11-09-6-p3-问题与工程观察"></a>
### 6. P3 问题与工程观察

<a id="report-fullcodebaseaudit2026-11-09-f-06-p3-相机-review-sheet-的-同意并识别-正常路径不可达-photoreviewmode-为死代码"></a>
#### F-06（P3）相机 review sheet 的“同意并识别”正常路径不可达，`photoReviewMode` 为死代码

**文件**：

- [usePhotoCapture.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/app/usePhotoCapture.ts#L175-L184)
- [usePhotoCapture.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/app/usePhotoCapture.ts#L100-L117)
- [MealCameraScreen.tsx](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/features/meals/MealCameraScreen.tsx#L125-L132)
- [cameraPolicy.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/features/meals/cameraPolicy.ts#L2-L5)
- [camera-policy.test.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/__tests__/camera-policy.test.ts#L74-L86)

**事实**：

- `reviewPhoto` 对新餐食立即 `void save(1, false, next, !canRecognize)`；
- `save` 在第一个 `await` 前同步 `setCameraStage('saving')`；
- 正常成功路径不会停留在 `stage='review'`，而是保存后关闭相机并跳转结果页；
- 相机 review sheet 中的“同意并识别”只在保存失败后 `catch` 把 stage 设回 `review` 时可用；
- `photoReviewMode` 已没有任何生产调用；`camera-policy.test.ts` 只对源码字符串断言 sheet 存在，无法发现“正常路径不可达”。

**影响**：用户不会在拍照/选图时看到 `captureConsentNote`；实际费用确认只发生在结果页。费用安全不受损，但 UI 文案与实现不一致，且测试制造了“review 门控存在”的假象。

**修复**：要么删除不可达 sheet/文案与 `photoReviewMode`，要么把费用告知真正前置到保存前；增加真实 hook/transition 测试，而不是源码正则。

**置信度**：2/2，P3。

<a id="report-fullcodebaseaudit2026-11-09-f-07-p3-测试有效性-源码字符串断言与-app-级-mock-掩盖真实接线"></a>
#### F-07（P3）测试有效性：源码字符串断言与 App 级 Mock 掩盖真实接线

**事实**：

- `camera-policy.test.ts` 读取 `MealCameraScreen.tsx` 文本并匹配 `<PillButton ... />`；
- `backfill-consent-gate.test.ts` 第一条读取 `usePhotoCapture.ts` 文本，断言 `save(1,false,...)`；
- `queue-authorization-audit.test.ts` 冷启动测试读取源码；
- `profile-wizard.test.ts` 读取 UI 源码并断言 `setInput({...data,healthScope:'general'})`；
- `ui/meal-completion-app.test.tsx`、`ui/meal-consent-scope.test.tsx` 等 mock 掉 `runPendingJobs`、`MealResultScreen`、`MealCameraScreen`，只捕获 props/callback；
- 因此 F-06、F-01、F-03、F-04 的运行时行为都没有被真实 UI 端到端覆盖。

**影响**：`npm run verify` 全绿不等于核心用户路径正确；高风险门控的测试通过可能只是源码里仍然有某段字符串。

**修复**：至少增加以下运行时测试（真实 SQLite + fake fetch + 真实 hook/组件，不 mock 队列）：

1. 从拍照/相册入口 → 保存本地 → 结果页“确认费用并识别” → 只发一次请求；
2. 未确认费用时 `runPendingJobs` 不发送、`fetch` 0 次；
3. 追加照片自动合并遇到同名食物不得重复；
4. 健康档案 UI 走 special → 不生成目标；
5. 目标确认页显示 `goalNote`/页脚；
6. 相册 EXIF/导入时间与记录页来源文案。

**置信度**：2/2 partial，P3（测试质量问题，不直接造成用户故障）。

<a id="report-fullcodebaseaudit2026-11-09-f-09-p3-依赖版本与漏洞"></a>
#### F-09（P3）依赖版本与漏洞

**事实**：

- `expo install --check` 报告 4 个版本落后（expo、expo-splash-screen、react-native-safe-area-context、jest-expo）；
- `npm audit --omit=dev` 报告 8 moderate、0 high、0 critical；涉及 glob/minimatch 与 Expo CLI 构建工具链；
- 没有执行原生库 CVE 检查，也没有构建 APK，因此不能声称“已覆盖最新 CVE”。

**影响**：构建工具链 ReDoS/文件遍历类问题主要在开发/构建期；对最终 APK 运行时影响未证实。版本落后可能带来 SDK 兼容风险和 Expo Doctor 警告。

**修复**：按 Expo SDK 58 的期望版本升级；重新跑 `verify`；原生 CVE 另行用依赖清单/SCA 工具核验。

**置信度**：2/2 partial，P3。

<a id="report-fullcodebaseaudit2026-11-09-f-10-p3-清除数据残留-dataclearprogress-清单"></a>
#### F-10（P3）清除数据残留 `data_clear_progress` 清单

**文件**：[clearData.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/application/clearData.ts#L21-L47)、[clearData.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/application/clearData.ts#L62-L69)

**事实**：

- 数据清除成功后 `finishFiles` 只 `UPDATE data_clear_progress SET completed=1`；
- `resumeDataClear` 只在 `health_onboarding_seen` 存在时删除该行；如果用户尚未完成引导，行会保留；
- `paths_json` 里是历史照片相对路径（UUID 文件名，不含健康内容，但仍是本地文件清单）。

**影响**：隐私清洁度与存储卫生问题；不会恢复已删照片，也不会影响首页数据。

**修复**：成功清理后清空 `paths_json` 或删除整行；保留“完成标记”仅用于防止重复删除，不要保留文件清单。

**置信度**：2/2 partial，P3。

<a id="report-fullcodebaseaudit2026-11-09-f-11-p3-死代码与重复实现"></a>
#### F-11（P3）死代码与重复实现

- `photoReviewMode`：`cameraPolicy.ts:2-5`，生产无调用；
- `authorizeAppendJob`：`mealAppend.ts:44-53`，UI 实际使用 `authorizeRetryJob`，没有调用 `authorizeAppendJob`；
- `MealEditing.canDiscardForRetake`：`mealEditing.ts:32,43`，生产 UI/用例没有使用，只有仓储内部查询；
- `timeSourceLabel`：`display.ts:73-78` 计算字段，记录页不渲染；
- `captureConsentNote`：`consentCopy.ts:16-20`，只在保存失败后的 review 阶段可能显示。

**影响**：维护者容易误以为已有入口/门控；测试也会围绕死代码写断言。属于可维护性债务，不是直接用户故障。

**修复**：删除或接线；清理对应测试。

<a id="report-fullcodebaseaudit2026-11-09-f-12-p3-unverified-expo-dev-client-在生产依赖与插件中"></a>
#### F-12（P3 / UNVERIFIED）`expo-dev-client` 在生产依赖与插件中

**事实**：

- `package.json` 把 `expo-dev-client` 放在 `dependencies`；
- `app.json` 全局注册 `expo-dev-client`、`expo-dev-menu` 相关插件；
- 本地生成的 `android/app/src/main/AndroidManifest.xml`（未入库、来自本地旧/debug 工程）包含 `SYSTEM_ALERT_WINDOW`、`VIBRATE`；`expo-dev-launcher` 的 `DevLauncherActivity` 位于 `src/debug`；
- 由于 `android/` 被 `.gitignore` 和 `.easignore` 排除，EAS 构建会 prebuild；最终 release manifest 是否包含 dev-client 运行时活动/权限**未验证**。

**影响**：如果 preview/single-request 产物包含 dev launcher/dev menu，可能扩大攻击面（开发服务器加载、网络检查器、敏感权限）；如果只存在 debug 变体，则影响有限。不能凭本地旧 manifest 断言 release 有问题。

**修复建议**：

- 把 `expo-dev-client` 移到 `devDependencies`，仅在 development profile 使用；
- 或在 preview/single-request 的 app.config 中显式排除 dev-client 插件；
- 构建后用 `aapt dump badging`/manifest 检查 package、权限、activity、scheme；
- 发布前确认 `exp+app` deep link 不加载任意 dev server。

**置信度**：partial / UNVERIFIED，P3。

<a id="report-fullcodebaseaudit2026-11-09-f-14-p3-本地-android-生成工程落后"></a>
#### F-14（P3）本地 `android/` 生成工程落后

**事实**：

- `health-ai-app/android/` 被 `.gitignore` / `.easignore` 排除，未入库；
- 本地生成工程的 `android/app/build.gradle` 仍有 `versionCode 6`、`versionName "0.2.1"`、`applicationId com.aihealth.mvp`；
- `package.json` 当前是 `0.3.11` / `versionCode 27`；
- EAS Build 通过 `.easignore` 排除根 `android/`，会走 prebuild/app.config，理论上使用 27；但直接 `expo run:android` 或本地 Gradle 构建会使用旧生成工程。

**影响**：若团队用直接 Gradle/`expo run:android` 产出 APK，可能得到版本号 0.2.1/6 的包；EAS Local Build 需要确认 `.easignore` 生效并检查构建元数据。

**修复**：在发布构建前删除/重新生成 `android/`；所有 APK 必须检查 `versionCode`、`versionName`、applicationId 和 profile；不要用本地旧生成工程作为发布输入。

---

<a id="report-fullcodebaseaudit2026-11-09-7-ai-与费用安全专项结论"></a>
### 7. AI 与费用安全专项结论

<a id="report-fullcodebaseaudit2026-11-09-7-1-是否存在未授权请求"></a>
#### 7.1 是否存在未授权请求

**结论：没有确认的未授权请求路径。**

逐条追踪所有可能发出 DeepSeek 请求的入口：

| 入口 | 是否直接发送 | 授权条件 | 结论 |
| --- | --- | --- | --- |
| 首次拍照/相册新增 | 否 | 仅保存本地 + queued job；结果页确认后 `authorizeJobs` | 安全 |
| 相册补记 | 否 | 只写日期/本地；结果页确认 | 安全 |
| 追加照片 | 否 | 保存新照片 + queued job；独立识别页确认后 `authorizeJobs` | 安全 |
| 重新识别/重试 | 否 | 确认弹窗后 `authorizeRetryJob` | 安全 |
| 局部纠正 | 否（UI 确认后才建任务） | `queueCorrection` 在事务内 grant；调用前有确认弹窗 | 安全（授权范围需要产品确认） |
| Key 测试 | 是（内置图，1 次） | `confirmKeySetup`/`retestSavedKey` 必须 `{agreed:true}`，UI 确认框 | 安全 |
| 队列自动触发（启动/前台/网络/心跳） | 可能 | 仅领取 `granted` + 预算 + 当前 Key 实例 + 在线 + 未暂停任务 | 安全 |
| 崩溃恢复 | 可能 | 有 reserved attempt 时标记 delivery_uncertain，不自动重发 | 安全 |

`acceptAppendFoods` 只做本地合并，不发请求；`acceptAllPendingAppends` 也不发请求。

<a id="report-fullcodebaseaudit2026-11-09-7-2-是否可能重复收费"></a>
#### 7.2 是否可能重复收费

**结论：存在“用户可重新确认后的重复收费”，不存在代码自动重复发送。**

- 生产模式首次请求 + 最多 2 次自动重试，每次都可能收费；确认文案明确说明；
- HTTP 5xx/429/未知可重试错误在预算内自动重试；
- 无 HTTP 状态（网络中断/超时/取消）→ `delivery_uncertain`，不会自动重发；用户必须重新确认，且 UI 明确写“可能重复收费”；
- 同一任务同一授权不会并发重复发送：`activeRun` 单例、`claimNextJob` 唯一 UPDATE、`reserveRequest` 条件更新、`startReservedMealRequest` 同事务检查；
- 单次请求模式：首次预留后剩余置 0，失败 maxAttempts=1，历史 3 次预算也会在首次预留时归零；
- 重试预算每个任务最多 3 次；手动重新授权每次重新 grant 3 次，属于用户显式操作，但**没有全局费用上限**。

<a id="report-fullcodebaseaudit2026-11-09-7-3-单次请求模式是否可靠"></a>
#### 7.3 单次请求模式是否可靠

**代码层：可靠。**

- `parseSingleRequestFlag` 只接受严格 `"true"`；未设置/其他值均为生产模式；
- `reserveRequest(..., singleRequest)` 首次预留把 `remaining_requests` 置 0；
- `fail(..., singleRequest ? 1 : MAX_ATTEMPTS)` 使可重试错误直接 `failed_final`；
- `delivery_uncertain` 保持不自动重发；
- 测试覆盖 HTTP 500/429、断网、前台/后台、网络恢复、心跳、并发队列、历史 retry_wait、追加照片、补记、纠正；595 个 Node 测试通过。

**构建层：未确认。**

- 只有 `single-request` profile 为 true；
- `preview` 与默认 `build:apk:android` 为 false；
- 没有 APK/bundle 元数据证明实际构建使用 single-request profile；
- 因此不能对“下一版 APK 具有单次保护”下结论，见 F-13。

<a id="report-fullcodebaseaudit2026-11-09-7-4-生产重试策略是否安全"></a>
#### 7.4 生产重试策略是否安全

- 每次授权 `allowedRequests=3`，即首次 + 2 次重试；文案明确；
- `delivery_uncertain` 阻断自动重试；
- Key 暂停/更换/离线/维护锁/预算耗尽都会阻止领取；
- 失败退额只发生在“确定未发送”（transport blocked/启动前条件变化），不会把可能已送达的请求退额；
- 单轮最多 10 个任务，但队列会继续补跑直到没有可领取任务；每个任务都需自己的授权；
- 不存在“无授权批量重试”路径。

<a id="report-fullcodebaseaudit2026-11-09-7-5-是否具备真实收费测试条件"></a>
#### 7.5 是否具备真实收费测试条件

**有条件具备。**

- 费用门控、预算、重试、送达不确定、Key 实例绑定都有代码与自动化测试；
- 建议使用 `single-request` profile + 本人 Key + 受控预算，先做 1–2 次真实识别，核对 DeepSeek 账单/token；
- Key 测试本身会发送内置图并可能产生费用；
- 真实模型名 `deepseek-flash` 可用性、输出 JSON 合规率、截断率、识别准确率**未验证**；本审计未发起任何真实请求。

<a id="report-fullcodebaseaudit2026-11-09-7-6-api-key-是否可能泄露"></a>
#### 7.6 API Key 是否可能泄露

**未发现已确认泄露。**

- SecureStore + 不写 SQLite/日志 + `allowBackup=false`；
- `redactSecrets` 精确替换 + `sk-`/Bearer/data URL 兜底；
- `scan-secrets` 423 文件未发现真实 Key；
- `scanForKeyLeak` 可扫描 SQLite 文本列与内存日志；
- 生产 transport gate 默认阻断无身份/未知包；native-test 无网络权限；
- 残留风险：dev-client/网络检查器/本地构建 manifest 未验证（F-12）；debug 包 `.dev` 允许真实请求（仅开发用途）。

---

<a id="report-fullcodebaseaudit2026-11-09-8-数据可靠性专项结论"></a>
### 8. 数据可靠性专项结论

<a id="report-fullcodebaseaudit2026-11-09-8-1-是否存在数据丢失风险"></a>
#### 8.1 是否存在数据丢失风险

**未发现已确认的普通用户数据丢失。**

- 照片先落盘校验，再单事务写 meals/photos/jobs；DB 失败删除文件；
- 识别结果 `completeJob` 与食物 revision 更新在同一事务；
- 追加/纠正采纳在事务内复制旧食物、删除旧 revision、插入新 revision；
- 删除是软删除 + 事务取消任务，文件删除失败可由启动孤儿扫描补偿；
- 数据库迁移全部增量，v1–v10 有 Node 真实 SQLite 迁移测试，包括 v5→v6、v8→v9、v9→v10 中断恢复；
- 旧 source=NULL 食物被阻止追加/纠正，不会先付费后合并失败（appendMealPhoto 预检）。

**已确认的数据正确性问题**：

- F-01 追加自动合并重复营养；
- F-04 相册普通新增日期可能归属今天；
- F-05 重新拍摄 pending 可能旧+新并存；
- F-02 健康适用性门控失效（不是数据丢失，但会产生不应生成的目标）。

<a id="report-fullcodebaseaudit2026-11-09-8-2-日期归属是否一致"></a>
#### 8.2 日期归属是否一致

- 统计日 04:00 日界，`computeStatisticsDate` 使用显式 `tzOffsetMin`；
- 记录保存 `captured_at_utc` + `local_tz_offset_min` + `statistics_date`；
- 首页/饮食页/详情/日期编辑使用同一 `statistics_date`；
- 补记使用 `backfillCapturedAt` 的固定代表时间；
- `updateMealDate` 使用记录自己的时区偏移，校验 future_time；
- 重新拍摄使用 `retakePlacement` 沿用旧统计日/餐次；
- 相册普通新增是唯一的日期归属缺口（F-04）。

<a id="report-fullcodebaseaudit2026-11-09-8-3-照片与餐食关联"></a>
#### 8.3 照片与餐食关联

- `meal_photos` 外键 + `relative_path UNIQUE` + 路径 CHECK；
- `ai_jobs.photo_id` 指向照片；`food_items` 来源触发器要求 job/photo/meal 一致；
- revision 与 active foods 的查询统一使用 `meals.revision`；
- 追加照片只发送新照片，复制旧 active foods；
- 局部纠正只处理目标照片；
- 删除餐食会标记所有照片 deleted 并删除文件；
- 孤儿扫描覆盖 `photos/` 与 `photos/tmp`；
- 文件系统和 SQLite 不是原子提交，但通过“先文件后 DB、DB 失败删文件、删除后补偿、启动扫描”闭环；如果应用永远不再启动且文件删除失败，残留文件不会自动清理（P3 存储风险）。

<a id="report-fullcodebaseaudit2026-11-09-8-4-sqlite-迁移是否安全"></a>
#### 8.4 SQLite 迁移是否安全

- 所有迁移只追加，不修改已发布 SQL；
- 每个版本在 `BEGIN IMMEDIATE` 事务中执行 SQL + `schema_migrations` 插入；中断可回滚；
- v6 触发器/来源字段对旧数据保留 NULL，不强制回填；
- v10 `intake_ratio` 默认 1，旧数据兼容；
- 旧 replace 任务通过 `retiredReplaceJob` 排除领取/授权/计数，但不删除数据；
- 旧 source=NULL 食物：追加和多图局部纠正会被预检或 `loadFoodAttribution` 阻止，用户可放弃新增，不会丢旧数据；单图纠正会重建新来源，不会复制旧来源，因此可以继续使用；
- 未在真实 Android Expo SQLite 上执行迁移，Node SQLite 同 SQL 测试通过；标记 Android 真机迁移 **UNVERIFIED**。

<a id="report-fullcodebaseaudit2026-11-09-8-5-首页与饮食页统计是否准确"></a>
#### 8.5 首页与饮食页统计是否准确

- 两页都走 `loadDashboard`，同一 `statistics_date`、同一 `aggregateDashboard`；
- 只统计 `status='completed'` 且有当前 revision active 食物、有效数值、合法 source 的餐食；
- 缺失/不可靠/未估算不计入，不会写 0；
- `incompleteCount` 阻止显示“剩余”；
- `intake_ratio` 对 kcal/low/high/蛋白质/脂肪/碳水同步缩放；
- 首页与饮食页的餐次分组使用 `periodOf(mealType, time)`，一致；
- 已确认的重复统计来源只有 F-01（追加自动合并），以及 F-05 旧+新双记录被分别计入。

<a id="report-fullcodebaseaudit2026-11-09-8-6-设备切换-备份与恢复"></a>
#### 8.6 设备切换、备份与恢复

- `allowBackup=false`；无账号/无自有服务器；
- 卸载或清除数据会丢失本机记录（隐私说明已告知）；
- SecureStore 不随 iOS 备份迁移；Android Keystore + 不备份；
- 手工恢复 SQLite 备份但不同时恢复照片文件时，照片状态可能仍是 `local_saved` 但文件缺失，读取时会显示照片不可用；不会伪造营养；
- 跨设备无同步；这是产品设计，不是缺陷。

<a id="report-fullcodebaseaudit2026-11-09-8-7-性能与存储"></a>
#### 8.7 性能与存储

- 关键索引 v7/v8 覆盖队列、照片、授权、captured_at；
- 首页/记录页按日查询，不扫全表；内部诊断列表有 50 条限制；
- `recoverInterruptedJobs` 有只读预检；心跳有轻量指纹；
- `loadDashboard` 每餐有若干相关子查询，但均有索引；未发现明显 N+1；
- 长期活跃餐食的 `ai_jobs.result_json`、`raw_content_excerpt`、旧 revision 食物不会自动清理（只清理已删除餐食）；数据量随编辑/追加线性增长，属于长期存储债（P3，不是当前阻断）；
- 图片主图/缩略图存储随餐食数量线性增长；每餐最多 5 张；删除后回收；
- 数据清除后的 `data_clear_progress.paths_json` 残留见 F-10。

---

<a id="report-fullcodebaseaudit2026-11-09-9-自动化测试质量"></a>
### 9. 自动化测试质量

<a id="report-fullcodebaseaudit2026-11-09-9-1-数量与结果"></a>
#### 9.1 数量与结果

- Node 测试：595 通过 / 0 失败（16 suites），真实 `node:sqlite` + fake fetch + fake clock；
- Jest UI：32 suites / 309 tests 全部通过；
- 类型检查、ESLint、架构审计、密钥扫描、生产 Bundle 审计全部通过；
- `append-photo.test.ts` 单独 29/29 通过；
- 内置 few-shot 示例 5/5 能被当前 `parseFoodRecognition`（`requirePortion:true`）解析。

<a id="report-fullcodebaseaudit2026-11-09-9-2-真实覆盖范围-强项"></a>
#### 9.2 真实覆盖范围（强项）

- 任务领取/授权/预算/退额/送达不确定/恢复/并发触发；
- 单次请求模式的历史 3 次预算归零、HTTP 500/429、断网、前后台、网络恢复、心跳；
- Key 更换、暂停、SecureStore 写入中断、旧授权不继承；
- 追加照片幂等、照片顺序、5 张上限、删除竞态、失败保留原记录；
- 迁移 v1/v5/v8/v9→v10、来源触发器、外键、路径穿越；
- 首页/记录/详情聚合、摄入比例、日期编辑、补记、重新拍摄恢复；
- 数据清除、孤儿照片、保留策略、维护锁。

这些是项目真正的质量资产，不应因为本次 P1 而否定。

<a id="report-fullcodebaseaudit2026-11-09-9-3-mock-与假阳性局限"></a>
#### 9.3 Mock 与假阳性局限

1. **UI 测试 mock 掉核心队列和屏幕**：`ui/meal-completion-app.test.tsx`、`ui/meal-consent-scope.test.tsx`、`ui/photo-append-unmount.test.tsx` 等 mock `runPendingJobs`、`MealResultScreen`、`MealCameraScreen`，捕获 callbacks 而非真实渲染/真实队列。它们证明接线，不证明用户路径。
2. **源码字符串断言**：`camera-policy.test.ts`、`backfill-consent-gate.test.ts`、`queue-authorization-audit.test.ts`、`home-navigation.test.ts`、`profile-wizard.test.ts`、`source-anchors.test.ts` 等读取源码匹配字符串。它们无法发现死代码、不可达 UI、状态批处理导致的分支跳过。
3. **测试固化了偏差**：`profile-wizard.test.ts:94` 断言 `healthScope:'general'`，但文档要求用户声明适用性；`records-camera.test.tsx` 固化了记录列表只显示时间；`multi-photo-review.test.ts:230` 固化了自动合并后食物数量翻倍（未检验同名去重）。
4. **没有真实 Android 行为**：Jest `jest-expo` 环境不是 Android；系统返回键、权限、媒体选择器、PhotoTemp 原生目录、Expo SQLite 版本差异均未运行。
5. **没有真实 DeepSeek**：模型输出合规率、20 项上限、2048 token 截断、`deepseek-flash` 可用性、实际费用均未验证。
6. **测试环境与生产差异**：Node `node:sqlite` 与 Android `expo-sqlite` 同为 SQL 但底层版本/JSON1/触发器行为可能不同；`fetch` 是 fake；图片压缩是 Node 复制文件替身；没有真实相册 EXIF。
7. **高风险失败场景缺口**：追加同名重复、健康 special 拒绝、目标确认页文案、相册 EXIF/时间来源、重新拍摄永久 pending、构建 profile/包名隔离、真实迁移真机升级、APK 权限/签名。

<a id="report-fullcodebaseaudit2026-11-09-9-4-结论"></a>
#### 9.4 结论

测试数量与真实 SQLite 覆盖值得肯定，但**不能以“verify 全绿”作为核心用户路径正确的充分证据**。在扩大内测前，至少补充 F-01/F-02/F-03/F-04/F-05/F-13 对应的运行时回归，并在真实 Android 设备上执行费用确认、照片、迁移、返回键与中文输入法验收。

---

<a id="report-fullcodebaseaudit2026-11-09-10-发布与构建审计"></a>
### 10. 发布与构建审计

<a id="report-fullcodebaseaudit2026-11-09-10-1-当前版本状态"></a>
#### 10.1 当前版本状态

- `package.json`：`0.3.11`，`androidVersionCode: 27`
- `app.config.cjs` 从 package.json 读取版本与 versionCode，EAS `appVersionSource: local`
- Git HEAD：`272a594`
- `npm run verify` 的生产 Bundle 审计通过，Bundle 1,702,386 bytes，993 modules（Expo export 输出）
- 未构建 APK、未安装、未签名验证

<a id="report-fullcodebaseaudit2026-11-09-10-2-构建链路"></a>
#### 10.2 构建链路

- `app.json`：`applicationId com.aihealth.mvp`、`allowBackup=false`、仅 CAMERA 权限、blocked 权限移除录音/视频/音频/写外部存储/媒体位置
- `app.config.cjs`：native-test 独立 package `com.aihealth.mvp.nativeconfigtest`、`permissions: []`、blocked INTERNET/CAMERA/READ_MEDIA 等；preview 禁止隔离 APP_VARIANT
- `eas.json`：
  - development：developmentClient、internal APK、`EXPO_PUBLIC_INTERNAL_BUILD=true`、`EXPO_PUBLIC_SINGLE_REQUEST_TEST=false`
  - preview：internal APK、internal false、single false、APP_VARIANT preview
  - single-request：internal APK、internal false、single true、APP_VARIANT preview
  - native-test：internal APK、APP_VARIANT native-test、single false
- `plugins/withAndroidBuildSize.cjs`：GIF 关闭；preview/single-request 仅 arm64-v8a
- `plugins/withAndroidStartupTheme.cjs`：启动主题色
- `.easignore`：排除根 `/android/`、`/ios/`、`__tests__`、`docs`、用户媒体；EAS 应从 app.config prebuild
- `android/`、`ios/` 被 gitignore；本地 `android/` 是生成工程，当前 versionCode 6/0.2.1（F-14）

<a id="report-fullcodebaseaudit2026-11-09-10-3-测试包与生产包隔离"></a>
#### 10.3 测试包与生产包隔离

| 构建 | package | 网络 | 内部诊断 | 单次保护 | 数据隔离 |
| --- | --- | --- | --- | --- | --- |
| development | com.aihealth.mvp（debug `.dev`） | 允许真实请求（transportGate 允许 `.dev`） | 是 | 否 | 与正式包不同包名（debug suffix），数据独立 |
| preview | com.aihealth.mvp | 允许真实请求 | 否 | 否（生产 3 次重试） | **与正式包同包名，数据/Key 共享** |
| single-request | com.aihealth.mvp | 允许真实请求 | 否 | 是 | **与 preview/正式同包名，数据/Key 共享** |
| native-test | com.aihealth.mvp.nativeconfigtest | 无 INTERNET，Mock | 否 | 否 | 独立包名/权限，数据独立 |

结论：

- native-test 的隔离设计是可靠的；
- preview 与 single-request **不是数据隔离的测试包**；
- development debug `.dev` 允许真实请求是开发联调设计，但不能分发；
- current code 不能证明“测试包与生产包严格隔离”。

<a id="report-fullcodebaseaudit2026-11-09-10-4-apk-与代码差异"></a>
#### 10.4 APK 与代码差异

- 没有可审查的新 APK；不能声称 APK 与 272a594 一致；
- 本地 `android/` 不可作为 APK 证据：未入库且版本落后；
- EAS Local Build 若按 `.easignore` 从 app.config prebuild，应使用 versionCode 27、applicationId com.aihealth.mvp；但**未实际构建，UNVERIFIED**；
- 发布前必须核对：`versionCode/versionName`、applicationId、请求权限、`EXPO_PUBLIC_SINGLE_REQUEST_TEST`、Bundle hash、签名证书、Hermes、targetSdk。

<a id="report-fullcodebaseaudit2026-11-09-10-5-依赖与原生风险"></a>
#### 10.5 依赖与原生风险

- `npm audit --omit=dev`：8 moderate、0 high/critical（构建工具链 glob/minimatch/Expo CLI）；
- `expo install --check`：4 个版本落后；
- 原生库/Android targetSdk/签名证书/权限合并：没有构建产物，UNVERIFIED；
- `expo-dev-client` 在 production dependencies/plugins，release 是否包含 dev 入口/权限 UNVERIFIED（F-12）；
- `npm audit` 不是完整原生 CVE 数据库检查。

<a id="report-fullcodebaseaudit2026-11-09-10-6-发布安全风险排序"></a>
#### 10.6 发布安全风险排序

1. **单次请求保护可能未生效**：默认 preview，需显式 profile（F-13）；
2. **测试包与正式包共享数据和 Key**：同 applicationId（F-08）；
3. **dev-client / 权限 / targetSdk / 签名未验证**（F-12、10.4）；
4. **本地生成 android 工程落后**（F-14）；
5. **依赖版本落后与 moderate 构建工具链漏洞**（F-09）。

---

<a id="report-fullcodebaseaudit2026-11-09-11-修复建议与优先级"></a>
### 11. 修复建议与优先级

<a id="report-fullcodebaseaudit2026-11-09-11-1-发布阻断项-扩大内测前必须完成"></a>
#### 11.1 发布阻断项（扩大内测前必须完成）

1. **F-01 追加照片重复营养**
   - 取消默认自动接受，或按规范化名称/既有 active 食物去重；
   - 启动时的 `acceptAllPendingAppends` 同样过滤；
   - 增加真实 SQLite 回归：初始米饭 + 追加米饭/鸡蛋 → 275 kcal，而不是 470。

2. **F-02 健康适用性安全门控**
   - 增加用户主动适用性声明步骤，持久化 `healthScope`；
   - `fill` 不再强制 general，旧 special/unsure 不静默重置；
   - special/unsure 拒绝生成目标；
   - 更新 `profile-wizard.test.ts`，删除“强制 general”的断言。

<a id="report-fullcodebaseaudit2026-11-09-11-2-内测前建议修复-不修不应扩大真实用户"></a>
#### 11.2 内测前建议修复（不修不应扩大真实用户）

3. **F-03 目标确认页**
   - 显示 `goalNote`、`safetyAdjustments`、`expectedWeeklyChangeKg` 和 `PLAN_FOOTER`；
   - 增加 UI 断言。

4. **F-08 / F-13 构建隔离与单次保护**
   - single-request 独立 package/APP_VARIANT，或至少明确共享数据的风险；
   - 默认内部用户测试包使用 single-request profile；
   - 构建产物写入 profile/flag 元数据，并检查 APK。

5. **F-04 相册日期与来源**
   - 使用 EXIF `DateTimeOriginal`/`OffsetTimeOriginal`，或对 library 普通新增明确提示并按选图时间；
   - 记录页显示 `timeSourceLabel`；
   - 真实 EXIF 有无两种测试。

6. **F-05 重新拍摄 pending**
   - 创建新记录前预检旧餐可丢弃；
   - 给 pending 提供用户可见的终止/恢复入口；
   - 限制文件不完整重试。

<a id="report-fullcodebaseaudit2026-11-09-11-3-可排期修复"></a>
#### 11.3 可排期修复

7. **F-06 / F-11 死代码与不可达 UI**
   - 删除或真正前置 review 同意路径；
   - 清理 `photoReviewMode`、`authorizeAppendJob`、`MealEditing.canDiscardForRetake` 等；
   - 更新源码字符串测试为运行时测试。

8. **F-07 测试有效性**
   - 增加真实 App 级端到端：拍照/相册 → 本地保存 → 结果页同意 → 1 次 fetch；
   - 未同意 → 0 fetch；
   - 追加同名 → 不重复；
   - health special → 不生成目标；
   - 记录时间来源；
   - 构建 profile/包名。

9. **F-09 依赖**
   - 按 Expo SDK 58 期望版本升级；
   - 重新 verify；
   - 原生 CVE 单独 SCA。

10. **F-10 / F-14 / F-12**
    - 清除 `data_clear_progress` 清单；
    - 发布构建删除/重新生成 android，核对版本；
    - 将 dev-client 移出生产依赖或显式排除，构建后检查 manifest。

<a id="report-fullcodebaseaudit2026-11-09-11-4-可以延期"></a>
#### 11.4 可以延期

- 长期活跃餐食历史清理策略；
- 存储增长与旧 revision 数据归档；
- `activeResultJson` 结果选择/证据聚合的性能优化；
- 更多可访问性/小屏/大字体 polish（仍建议真机验收）；
- 账号/备份/跨设备同步（当前产品明确无账号）。

---

<a id="report-fullcodebaseaudit2026-11-09-12-最终决策建议"></a>
### 12. 最终决策建议

<a id="report-fullcodebaseaudit2026-11-09-a-当前代码是否适合继续开发"></a>
#### A. 当前代码是否适合继续开发？

**是。**

架构、事务边界、费用门控和数据补偿设计是扎实的，适合继续迭代。P1 和 P2 是可定位、可修复的具体缺陷，不是需要推翻重写的架构问题。

<a id="report-fullcodebaseaudit2026-11-09-b-是否可以构建下一版-apk"></a>
#### B. 是否可以构建下一版 APK？

**可以有条件地构建内部技术验证 APK，但不建议作为扩大内测的候选包。**

- 可以构建：用于内部开发/设备验收、验证 UI/照片/队列/迁移；
- 不应构建后直接发给真实用户：F-01/F-02 未修复；
- 构建时必须显式选择 profile，并核对：
  - `versionCode 27` / `0.3.11`
  - `applicationId com.aihealth.mvp`
  - `EXPO_PUBLIC_SINGLE_REQUEST_TEST` 是否为预期的 true/false
  - 签名证书与权限
- 默认 `npm run build:apk:android` 是 preview（非 single-request），不能默认认为单次保护生效。

<a id="report-fullcodebaseaudit2026-11-09-c-是否可以开展真实-deepseek-收费测试"></a>
#### C. 是否可以开展真实 DeepSeek 收费测试？

**有条件可以，但应使用单次请求构建并限定预算。**

- 费用门控代码与自动化测试足以支持一次受控真实调用；
- 建议使用 `single-request` profile、本人 Key、预先批准的小额预算，先 1–2 次；
- Key 测试本身也会产生费用；
- 本审计没有发起真实请求，因此模型名/计费/JSON 合规/识别准确率仍是 UNVERIFIED；
- 若目标是“验证费用门控”，代码层已经足够；若目标是“验证识别质量”，需要单独的真实样本验收计划。

<a id="report-fullcodebaseaudit2026-11-09-d-是否可以邀请小范围真实用户参与内测"></a>
#### D. 是否可以邀请小范围真实用户参与内测？

**当前不可以。**

在 F-01、F-02 修复，并至少完成 F-03/F-04/F-05/F-08/F-13 的内测前修复之前，不应邀请真实用户。修复后可先内部 2–5 人、使用单次请求包、真实 Android 设备验收，再考虑小范围外部用户。

<a id="report-fullcodebaseaudit2026-11-09-e-最需要优先处理的三个问题"></a>
#### E. 最需要优先处理的三个问题

1. **F-01 追加照片自动合并重复营养**——直接污染核心饮食统计，且已复现。
2. **F-02 健康适用性安全门控**——文档明确要求的特殊人群拒绝不可达，属于健康安全边界。
3. **F-03 + F-08/F-13 健康目标确认说明与构建/费用保护确认**——目标确认页缺少必要说明；测试包与正式包同包名/共享数据；单次保护不在默认构建路径。

> 如果只能修一个问题：先修 F-01。它是最容易被普通用户触发、且直接改变每日热量与营养统计的错误。

---

<a id="report-fullcodebaseaudit2026-11-09-13-审计声明与限制"></a>
### 13. 审计声明与限制

- 本报告是基于 272a594 及其工作区的只读审计；没有修改任何业务代码、测试、配置或数据库；
- 没有创建 Git 提交、没有推送、没有 reset/clean/stash、没有删除/移动文件；
- 没有安装/卸载 Android 应用、没有构建 APK、没有修改设备正式数据；
- 没有读取或导出真实 API Key、没有调用 DeepSeek、没有产生真实 API 费用；
- 临时复现脚本位于 `/tmp`，未写入项目；
- `npm run verify`、`npm run deps:check`、`npm audit` 与定向 Node 测试是安全本地验证；
- 真实 Android 行为、真实 DeepSeek 准确性/费用、APK 构建/签名/targetSdk、原生库 CVE 均未验证，相关结论标为 **UNVERIFIED**；
- 历史报告仅作为线索，本报告所有问题均已重新阅读源码并尽量独立复现；
- F-01 至 F-12 由两名独立只读验证者逐条核对（两人均确认 F-01/F-02/F-03/F-04/F-05/F-06/F-08/F-10/F-11；F-07/F-09/F-12 为 partial/P3；F-02/F-03/F-05 的行号/严重级别存在个别分歧，本报告采用主审复核后的评级）；F-13/F-14 为配置事实，由主审直接复核，未声称双验证；
- 本报告不替代人工真机验收，也不构成发布批准。

---

<a id="report-independentcodereview2026-11-09"></a>
## 轻食记｜2026-11-09 全量独立代码审查

<a id="report-independentcodereview2026-11-09-轻食记-2026-11-09-全量独立代码审查"></a>

> 独立高级代码审查（Senior Code Reviewer） · 只读审计
> 审查对象：`/Users/initial512/Desktop/AI健康APP`
> 审查时间：2026-11-09 13:40–14:05（Asia/Shanghai）
> 审查快照：`review-bc665e09-f53d-4445-8aa9-5f519ba4c9c3`（commits `c5c37e3..272a594`）
>
> 本次审查未修改生产源码、未修复 Bug、未提交 Git、未安装/卸载应用、未修改真实 SQLite、未读取或导出 API Key、未调用真实 DeepSeek、未构建 APK、未执行 git reset/clean/stash、未删除或移动历史文件。

---

<a id="report-independentcodereview2026-11-09-1-审查范围"></a>
### 1. 审查范围

<a id="report-independentcodereview2026-11-09-1-1-git-基线"></a>
#### 1.1 Git 基线

| 项目 | 现场结果 |
| --- | --- |
| 分支 | `master` |
| 最终 HEAD | `272a59455f8355f12e3102b0b954727389e25229`（`fix(build): keep single-request APK arm64-only`） |
| 范围基线 | `c5c37e336995014267143af9ce77400f56710677`（2026-11-08 22:10 最后一条提交） |
| 审查快照 | `review-bc665e09-f53d-4445-8aa9-5f519ba4c9c3`，`effectiveBaseCommit=c5c37e3`，`target=272a594` |
| 变更规模 | 51 个文件，+1758 / −189 |
| 当前工作区 | 已跟踪文件干净；18 个既有未跟踪条目（历史报告、截图资源、`md1.md`）原样保留；本报告为新增第 19 个未跟踪文件 |

**现场发生了基线漂移，必须记录：** 审查开始时 HEAD 为 `668589a`（0.3.10 / versionCode 26），工作区有 14 个已修改文件和 3 个新增源码/测试文件。13:43–13:52 期间，另一个窗口把工作区拆成 4 个提交（`c756600`、`5780646`、`ad855e4`、`272a594`），HEAD 前进到 `272a594`，工作区变为干净。本报告以**最终提交内容**为准；审查中对核心源码读取时的 10 个关键文件 SHA-1 与最终 HEAD 文件一致，因此源码结论没有因漂移失效。**不对“审查开始时未提交、审查结束时已提交”这一过程作 PASS 评价。**

<a id="report-independentcodereview2026-11-09-1-2-本日提交-2026-11-09"></a>
#### 1.2 本日提交（2026-11-09）

| 提交 | 时间 | 内容 |
| --- | --- | --- |
| `17ea81e` | 10:04 | FIX-1.1 识别契约、portion 必需、截断处理、历史排除证据、旧追加兼容 |
| `4d93b72` | 10:04 | 文档 |
| `362223c` | 10:38 | 0.3.7 / vc23 |
| `3e12273` | 10:58 | UI 打磨（随后整体回退） |
| `fabbf2a` | 11:15 | 0.3.8 / vc24 |
| `2b599e0` | 11:27 | Revert `3e12273`（净效果为零） |
| `ab112ce` | 11:30 | 0.3.9 / vc25 |
| `2e55b34` | 12:01 | BUGFIX-039：选图/快门时刻记餐、完成后揭示保存日 |
| `668589a` | 12:03 | 0.3.10 / vc26 |
| `c756600` | 13:43 | AI-SAFETY-039：单次请求内测模式 |
| `5780646` | 13:43 | AI-SAFETY-040：普通「＋」与补记显式费用门控 |
| `ad855e4` | 13:44 | 0.3.11 / vc27 |
| `272a594` | 13:52 | single-request 构建 arm64-only |

<a id="report-independentcodereview2026-11-09-1-3-未提交修改"></a>
#### 1.3 未提交修改

审查结束时**没有已跟踪文件的未提交修改**。18 个未跟踪条目均为历史文档/资源/`md1.md`，按只读要求未改动。审查过程中工作区被外部提交属于事实漂移，不是本次审查产生的修改。

<a id="report-independentcodereview2026-11-09-1-4-审查文件数"></a>
#### 1.4 审查文件数

- 变更文件 51 个：已逐一检查 diff。
- 其中核心源码/配置 30 个：完整读取或按调用链读取必要区域。
- 测试：执行 `npm run verify` 全量 Node 与 Jest 套件；对 `single-request-mode` 在最终 HEAD 单独复跑。
- APK：对已安装 0.3.10 APK 与 0.3.11 交付 APK 做 Hermes 字节码反汇编（只读）。

<a id="report-independentcodereview2026-11-09-1-5-已安装-apk-与源码差异-关键"></a>
#### 1.5 已安装 APK 与源码差异（关键）

| 项目 | 已安装 APK | 源码 HEAD |
| --- | --- | --- |
| 版本 | **0.3.10 / versionCode 26** | **0.3.11 / versionCode 27** |
| 安装/更新时间 | 2026-11-09 12:07:46 | — |
| 包名 | `com.aihealth.mvp` | 同左 |
| SHA-256 | `f5445220cef6e7084b45d5b9f659538e2736cb48e85b19be19caf02ab26ce6f6` | — |
| 对应产物 | `artifacts/轻食记-0.3.10-vc26-bugfix039-arm64.apk`（12:06，哈希一致） | — |
| 费用门控 | **旧逻辑：选图/补记即授权并发送** | 已改为先保存、结果页确认 |
| 单次请求开关 | **不存在**（bundle 无 `parseSingleRequestFlag`） | 代码存在；single-request 构建为 true |

两块 0.3.11 产物：

| 产物 | 时间 | 大小 | SHA-256 | ABI | 结论 |
| --- | --- | --- | --- | --- | --- |
| `轻食记-0.3.11-vc27-singlerequest-arm64.apk` | 13:56 | 35,434,412 | `57d3d03d…f4debfa2e7` | 仅 arm64-v8a | **与最终 HEAD 一致的交付候选** |
| `轻食记-0.3.11-vc27-singlerequest-universal.apk` | 13:48 | 106,532,239 | `5185e67e…448cbf075` | arm64 + armeabi-v7a + x86 + x86_64 | **早于 `272a594`，不得分发** |

已安装 APK 与源码处于**不同基线**：0.3.10 不包含 13:43 的两条安全修复，也不包含单次请求模式。

---

<a id="report-independentcodereview2026-11-09-2-总体结论"></a>
### 2. 总体结论

**CONDITIONAL（有条件通过）**

- **HEAD 源码的费用门控**：未发现未经明确费用确认就发送识别请求的路径；单次请求模式的“每次授权最多 1 次实际发送”在源码和 Mock 测试中成立。
- **已安装的 0.3.10 APK**：**不通过**。其字节码仍保留旧的 `photoReviewMode → save(1,true)` 路径，普通「＋」拍照/选图与“确认补记”都会在 Key 已验证时直接授权并发送，属于 P0。不能把它当作 040 已验收的构建。
- **0.3.11 arm64 单次请求包**：静态检查确认包含门控修复与 `SINGLE_REQUEST_TEST=true`，但**未安装、未真机验证、未真实 API 验证**。
- **发布流程**：single-request 内测包与正式包同包名、同签名、共享真实数据，属 P1 隔离缺陷。
- 源码侧无 P0/P1 缺陷；P1 是构建/测试隔离问题，P2（minor）是 4 项遗留/体验问题。

---

<a id="report-independentcodereview2026-11-09-3-问题清单"></a>
### 3. 问题清单

<a id="report-independentcodereview2026-11-09-p0-1-已安装-0-3-10-apk-仍保留-选图-补记即发送-的隐式收费路径"></a>
#### P0-1 已安装 0.3.10 APK 仍保留“选图/补记即发送”的隐式收费路径

- **严重程度**：P0（critical，双验证员 2/2）
- **文件与行号**：
  - 已安装 APK（`com.aihealth.mvp` 0.3.10/vc26，哈希 `f5445220…26ce6f6`）
  - 安装基线源码 `668589a:health-ai-app/src/app/usePhotoCapture.ts` L178-L185
  - HEAD 修复位置 [usePhotoCapture.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/app/usePhotoCapture.ts#L175-L184)
- **实际触发路径**：
  1. Key 已验证（正常使用状态）；
  2. 底部「＋」现场拍照或相册选图，或饮食页“从相册补记”并确认日期；
  3. 旧 `reviewPhoto` 立即进入 `save`，`photoReviewMode()` 返回 `consent`；
  4. `save(1, true, next)` → `submitPhoto({ recognizeWithConsent: true })` 写入 `job_cost_consents(granted, allowed_requests=3)`；
  5. `runQueue('submitted')` → `claimNextJob` → `reserveRequest` → `fetch`，产生真实请求。
- **问题原因**：费用确认与“选择照片/确认补记日期”被同一个动作合并。旧代码在同一个同步调用栈内把 `stage` 从 `review` 切到 `saving`，相机确认 Sheet（“同意并识别 / 取消”）正常流程不会渲染，用户没有看到费用确认机会。
- **用户影响**：每次拍照/选图/补记都可能直接产生 DeepSeek 费用；用户主观上只做了“选照片”或“确认日期”。连续选多张会连续扣费。这正是本次 040 要修复的 P0 同类问题。
- **最小修复建议**：不要用 0.3.10 做任何真实 AI 测试；安装 0.3.11 arm64 包（源码已改为 `save(1,false)`），并在真机零费用验收中确认“确认补记 → 0 请求 → 结果页确认费用 → 1 请求”。
- **复现/测试证据**：
  - `adb shell dumpsys package com.aihealth.mvp`：`versionName=0.3.10`、`versionCode=26`、`lastUpdateTime=2026-11-09 12:07:46`。
  - 已安装 `base.apk` 的 SHA-256 与 `artifacts/轻食记-0.3.10-vc26-bugfix039-arm64.apk` 完全一致。
  - 对该 APK 的 `assets/index.android.bundle` 反汇编（`hermesc -dump-bytecode`）：`reviewPhoto` 在 `b310.hasm` L320345–L320373 调用 `photoReviewMode(hasKey, kind==='verified' && !pauseReason)`；`consent` 分支执行 `save(1,true,next)`。
  - 该 APK 的 bundle 不含 `parseSingleRequestFlag`，也不含单次模式文案“本次确认仅发送 1 次请求”。
  - HEAD 源码 L181–L183 已改为统一 `save(1,false,next,!canRecognize)`；修复提交 `5780646`（13:43）晚于 APK 构建（12:06），因此**修复未进入已安装包**。

---

<a id="report-independentcodereview2026-11-09-p1-1-single-request-内测包复用正式包名与真实数据空间"></a>
#### P1-1 single-request 内测包复用正式包名与真实数据空间

- **严重程度**：P1（major，双验证员 2/2）
- **文件与行号**：
  - [eas.json](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/eas.json#L29-L38) L29–L38
  - [app.config.cjs](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/app.config.cjs#L6-L41) L6、L24–L41
  - [app.json](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/app.json#L8) L8
- **实际触发路径**：
  1. 用 `single-request` profile 构建；
  2. profile 设置 `APP_VARIANT=preview`，`app.config.cjs` 的 `test` 只认 `native-test`，因此返回非隔离配置；
  3. applicationId 仍为 `com.aihealth.mvp`，签名证书与已安装 0.3.10 相同；
  4. 安装到当前设备会原地升级 0.3.10 → 0.3.11，保留 `/data/data/com.aihealth.mvp` 下的真实 SQLite、SecureStore Key、照片和授权/attempt 记录；
  5. 内测的确认/请求会直接写真实用户的 `job_cost_consents`、`job_request_attempts`、`ai_jobs`。
- **问题原因**：只有 `native-test` 变体有独立包名 `com.aihealth.mvp.nativeconfigtest` 且禁用 INTERNET；`single-request` 走正式身份，无法同时满足“真实网络 + 独立数据空间”。
- **用户影响**：内测可能改变真实用户的授权额度、任务状态和尝试记录；测试失败留下的 `remaining_requests=0` / `failed_final` 会持久化到主数据。没有独立数据空间，零费用 UI 验收也会污染主应用。
- **最小修复建议**：优先在独立测试设备或 Android Work Profile 安装；若要同机隔离，新增测试包名（如 `com.aihealth.mvp.aitest`）并仅对该包名在 `productionTransportGate` 白名单放行真实网络；明确记录“不清理、不重置真实数据”。
- **复现/测试证据**：
  - `apkanalyzer manifest application-id` 两块 0.3.11 包均为 `com.aihealth.mvp`；版本 0.3.11/vc27。
  - 已安装 0.3.10 的签名证书 SHA-256 与 0.3.11 包相同（`f14d413f…`），可原地升级。
  - `native-test` 的隔离逻辑见 `app.config.cjs` L24–L41；`single-request` 不满足 `test` 条件。

---

<a id="report-independentcodereview2026-11-09-p2-1-单次模式的存储额度-3-与-ui-承诺-1-不一致"></a>
#### P2-1 单次模式的存储额度（3）与 UI 承诺（1）不一致

- **严重程度**：P2（minor，双验证员 2/2）
- **文件与行号**：
  - [mealRepository.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/infrastructure/persistence/mealRepository.ts#L189-L219) L189–L219（`authorizeJobs` 默认 3）
  - [submitPhoto.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/application/submitPhoto.ts#L84) L84（新建授权 3）
  - [mealRepository.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/infrastructure/persistence/mealRepository.ts#L242-L254) L242/L254（纠正授权 3）
  - [mealRepository.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/infrastructure/persistence/mealRepository.ts#L261-L275) L265–L269（单次模式置 0）
  - [consentCopy.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/features/meals/consentCopy.ts#L7-L38) L7/L16/L35（承诺 1 次）
  - [mealRepository.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/infrastructure/persistence/mealRepository.ts#L754-L766) L754–L766 + [AiKeyScreen.tsx](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/features/me/AiKeyScreen.tsx#L138) L138（按 `remaining` 求和显示）
- **实际触发路径**：单次构建中，任务被授权但尚未 `reserve`（例如确认后队列被维护/离线阻塞），同时 Key 处于暂停/待恢复并触发重测；AI Key 恢复弹窗按 `SUM(remaining_requests)` 显示“剩余授权最多 3 次请求”，与“本次确认仅发送 1 次请求”矛盾。
- **问题原因**：`allowed_requests` 仍写 3，只有 `reserveRequest` 在执行时把 `remaining` 置 0；展示层没有按单次模式折算。
- **用户影响**：高估可能发送次数/费用，可能导致用户放弃继续；不会造成实际多发。
- **最小修复建议**：单次模式下在 `submitPhoto` / `queueMealCorrection` / `authorizeJobs` 统一写 `allowedRequests=1`，或在 `countResumableAuthorizedJobs` 与恢复弹窗中按单次模式折算显示。
- **复现/测试证据**：
  - `authorizeJobs` 默认参数 3；`reserveRequest` 的 `CASE WHEN ?=1 THEN 0`；`countResumableAuthorizedJobs` 直接 `SUM(c.remaining_requests)`。
  - `single-request-mode` 测试 1/12 只断言 `remaining_requests=0`，未断言 `allowed_requests` 与 UI 计数一致。

---

<a id="report-independentcodereview2026-11-09-p2-2-补记跨日完成后-饮食页不回显保存日"></a>
#### P2-2 补记跨日完成后，饮食页不回显保存日

- **严重程度**：P2（minor，双验证员 2/2）
- **文件与行号**：
  - [MealRoute.tsx](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/app/screens/MealRoute.tsx#L107-L121) L107–L121（仅 `stack.at(-2)` 为 `home` 时揭示）
  - [stack.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/app/navigation/stack.ts#L53-L57) L53–L57（records 父页面保留）
  - [recordsDataController.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/features/records/recordsDataController.ts#L122) L122（`mealChanged` 只刷新当前日）
- **实际触发路径**：饮食页停在历史日 A → “从相册补记” → 日期选择另一天 B → 确认 → 结果页“完成记录” → `onComplete` 发现父路由是 `records`，不执行 `home.select`，直接 `pop` → 回到仍为 A 的饮食列表，B 上的新餐不可见。
- **问题原因**：`2e55b34` 的“揭示保存日”只覆盖首页父路由；records 父路由没有切日/替换路由逻辑，`mealChanged` 只刷新当前选中日。
- **用户影响**：餐食已正确落库（日期/热量均正确），但用户看不到刚保存的记录，容易重复补记。属于显示/导航缺口，不是数据丢失。
- **最小修复建议**：父路由为 `records` 时，以保存日 `B` 替换 `records` 路由日期（并刷新），或在该结果页返回后主动切到 B。并为“补记日期 ≠ 饮食页当前日期”新增 App 级用例。
- **复现/测试证据**：
  - `MealRoute.tsx` L115–L116 的 `revealDay` 条件明确要求 `navState.stack.at(-2)?.name === 'home'`。
  - 现有 `meal-completion-app` 补记用例中选择的 10月25日 恰好等于饮食页当前日，未覆盖跨日差异。
  - `recordsDataController.mealChanged` 只 `refreshAll`，不改 `context.date`。

---

<a id="report-independentcodereview2026-11-09-p2-3-选图后-取消-入口不可达-照片-任务已先落库"></a>
#### P2-3 选图后“取消”入口不可达，照片/任务已先落库

- **严重程度**：P2（minor，双验证员 2/2）
- **文件与行号**：
  - [usePhotoCapture.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/app/usePhotoCapture.ts#L175-L184) L175–L184
  - 同文件 L92–L101（`save` 首个 await 之前 `setCameraStage('saving')`）
  - [MealCameraScreen.tsx](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/features/meals/MealCameraScreen.tsx#L125-L132) L125–L132（仅 `stage==='review'` 显示取消）
- **实际触发路径**：拍照/选图返回 → `reviewPhoto` 同步调用 `save` → React 批处理把 `review` 与 `saving` 合并渲染 → 相机确认 Sheet 不出现 → 本地 `meals/meal_photos/ai_jobs(state=queued)` 已写入（无授权）。
- **问题原因**：`5780646` 采用“先本地落库、结果页再确认”的 save-first 设计，但保留了只在 `review` 阶段可用的取消按钮。
- **用户影响**：误选照片会立即产生一条待识别记录，用户无法在保存前取消，只能事后删除；不产生费用（无 `job_cost_consents`）。
- **最小修复建议**：保留一次可见的本地保存确认，或在结果页提供明确的“删除这张照片/不留记录”入口；删除已不可达的 Sheet 按钮，避免误导。
- **复现/测试证据**：
  - `photo-submit-guards` 与 `meal-consent-scope` 用例确认选图后直接出现结果页、`job_cost_consents=0`、`env.calls=0`。
  - `save` 在 L101 同步置 `saving`；`MealCameraScreen` 的“取消”只在 `stage==='review'`。
  - 仅在保存失败回到 `review`（L164）时取消才可达。

---

<a id="report-independentcodereview2026-11-09-p2-4-过期-universal-single-request-产物仍留在交付目录"></a>
#### P2-4 过期 universal single-request 产物仍留在交付目录

- **严重程度**：P2（minor，双验证员 2/2）
- **文件与行号**：
  - [withAndroidBuildSize.cjs](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/plugins/withAndroidBuildSize.cjs#L19-L23) L20
  - `artifacts/轻食记-0.3.11-vc27-singlerequest-universal.apk`（13:48，四套 ABI）
  - `artifacts/轻食记-0.3.11-vc27-singlerequest-arm64.apk`（13:56，仅 arm64）
- **实际触发路径**：`272a594`（13:52）才让 `single-request` 也 arm64-only；13:48 的 universal 包早于该提交，包含 arm64-v8a/armeabi-v7a/x86/x86_64。若误把 universal 当作交付包，会破坏仅 arm64 的分发约定，且不是当前 profile 的可复现产物。
- **问题原因**：构建产物与最终构建配置的时间顺序不一致，旧产物未隔离。
- **用户影响**：分发/验收对象错误，增加包体与 ABI 不确定性；不影响源码正确性。
- **最小修复建议**：把 universal 包移入明确的“废弃/历史”目录或标注不可交付；以 13:56 的 arm64 包（SHA-256 `57d3d03d…`）作为唯一交付候选。
- **复现/测试证据**：
  - `ls -lT` 与 `git show -s 272a594` 的时间对比；`unzip -l` 显示 universal 含四套 ABI。
  - 13:56 arm64 包仅含 arm64-v8a；其 manifest 为 0.3.11/vc27。

---

<a id="report-independentcodereview2026-11-09-4-费用安全专项结论"></a>
### 4. 费用安全专项结论

<a id="report-independentcodereview2026-11-09-4-1-是否可能未经用户同意发出-ai-请求"></a>
#### 4.1 是否可能未经用户同意发出 AI 请求？

- **HEAD 源码：否。** 识别的唯一发送路径是 `claimNextJob` → `processJob` → `reserveRequest` → `startReservedMealRequest` → `fetch`；`claimNextJob` 要求 `job_cost_consents.state='granted' AND remaining_requests>0`。授权只由以下显式动作写入：
  - 结果页“确认费用并识别” → `ConfirmDialog` → `authorizeRetryJob/authorizeJobs`；
  - 追加照片页“确认费用并识别” → `ConfirmDialog` → `authorizeAppendJob`；
  - 局部纠正 `ConfirmDialog` → `queueMealCorrection`；
  - Key 测试/重测 `ConfirmDialog` → `confirmKeySetup/retestSavedKey` 且 `agreed:true`；
  - 相机 Sheet 的“同意并识别”（当前正常流程不可达，见 P2-3）。
  - 普通「＋」/补记/追加照片选图本身只写 `meals/meal_photos/ai_jobs(queued)`，不写授权；测试实测 `job_cost_consents=0`、请求 0。
- **已安装 0.3.10 APK：是（P0-1）。** 旧 `reviewPhoto` 在 Key 已验证时直接 `save(1,true)`，选图/补记确认即授权并发送；确认 Sheet 不渲染。**不能把源码 PASS 当作该 APK 的 PASS。**

<a id="report-independentcodereview2026-11-09-4-2-单次请求模式是否存在多发风险"></a>
#### 4.2 单次请求模式是否存在多发风险？

- **源码层面：未发现。** `reserveRequest` 在单次模式把 `remaining_requests` 原子置 0，并写入 `job_request_attempts(outcome='reserved')`；`releaseReservedRequest` 只在**确定未发送**（transport_blocked、配置变化、启动前中止）时退 1，且同一 `reserved` 只能退一次；一旦 `start()` 真正调用，任何失败都不退额。
- **历史 3 次授权**：`reserveRequest` 不依赖授权创建时间，首次预留即置 0；测试 3 明确“历史 retry_wait + remaining=3”只发 1 次。
- **重复点击/并发**：`authorizeJobs` 可重复但只重置授权；`runPendingJobs` 单进程串行 + `claimNextJob` 原子领取；测试 8 两路授权 + 三路并发只发 1 次。
- **重启/前后台/网络恢复/30s 心跳**：均需 `claimNextJob` 的 `granted + remaining>0`；测试 3/4 覆盖，0 次追加。
- **需要注意但不构成多发**：存储的 `allowed_requests` 仍为 3（P2-1），实际发送由 `reserveRequest` 限制为 1；恢复弹窗可能显示 3。

<a id="report-independentcodereview2026-11-09-4-3-是否存在重复收费风险"></a>
#### 4.3 是否存在重复收费风险？

- **HEAD 源码的自动路径**：单次模式下 429/5xx 直接 `failed_final`，不自动重试；`finish_reason=length`、解析失败、`result_save` 均为 `failed_final`；`delivery_uncertain` 保持 queued + consent `delivery_uncertain`，任何自动触发都不会发送。生产模式仍是 1+2 次（每次都可能收费），这是既有明示策略。
- **人工再次确认**：失败/不确定后用户再次确认会新增 1 次真实请求（单次模式），这是明确披露的付费重试，不属于“未经同意重复收费”。
- **已安装 0.3.10**：每次普通拍照/选图都可能直接产生一次请求；连续操作会连续收费，且没有费用确认机会（P0-1）。
- **`not_sent`**：只在本地 transport 确认“请求未发出”时退额；`transportGate` 在 fetch 之前返回 `transportBlocked`，不会把已发送请求误标为 `not_sent`。测试 14 断言退额后 `remaining=1`、`attempts=0`、`job failed_final`，不会自动补发。

<a id="report-independentcodereview2026-11-09-4-4-是否满足-首轮最多-4-次请求-的要求"></a>
#### 4.4 是否满足“首轮最多 4 次请求”的要求？

- **单次模式的机制满足“每次授权最多 1 次实际发送”**：测试 11 用 4 个独立任务全部 500，总计恰好 4 次；此后重启/恢复/心跳 0 追加。
- **代码没有全局“4 次”计数器**；4 次是测试流程预算。按 S1/S3/S4/S2 四个场景各确认 1 次，可保持在 4 次内；Key 验证另需单独批准（不计入 4 次）。若操作者额外确认第 5 个任务或重复确认，代码会允许第 5 次（每次仍是一次授权一次发送）。
- **结论**：机制支持该预算，但不是代码强制的全局熔断；首轮必须按流程限制授权次数。

---

<a id="report-independentcodereview2026-11-09-5-餐食记录专项结论"></a>
### 5. 餐食记录专项结论

<a id="report-independentcodereview2026-11-09-5-1-普通新增能否可靠落库与展示"></a>
#### 5.1 普通新增能否可靠落库与展示？

- **HEAD 源码：能。** `acceptPhoto` 在相册返回时用 `deps.now()` + 当前 `tzOffsetMin()` 生成 `capturedAtUtc`；相机用快门时刻 `asset.capturedAtUtc` + 该时刻的设备偏移；`submitPhoto` 先落盘再单事务写 `meals/meal_photos/ai_jobs`；结果页用同一 `loadDashboard` 读取，首页与饮食页一致。
- **已安装 0.3.10**：日期修复（BUGFIX-039）已包含，但普通新增会自动发送（P0-1）；记录本身能落库。
- **测试**：`photo-capture-time`、`meal-completion-app`、`photo-submit-guards` 均 PASS；普通新增、跨日、重启换时区、重复点击完成、SQLite 写失败均有用例。

<a id="report-independentcodereview2026-11-09-5-2-统计日是否正确"></a>
#### 5.2 统计日是否正确？

- 普通相册新增使用**选图返回时刻**，不再使用 EXIF；现场拍照使用**快门时刻**；补记使用用户选择的统计日 + 餐次代表时间 + 设备偏移；统一按本地 04:00 日界计算 `statistics_date`。
- 设备时区变化后，历史记录以已保存的 `statistics_date` / `captured_at_utc` 读取，不被重新计算；测试覆盖“关闭数据库后以 UTC+9 重启仍读到原统计日”。
- 真机原生选择器/相机时间与设备时区 **UNVERIFIED**（未安装 0.3.11、未做原生验收）。

<a id="report-independentcodereview2026-11-09-5-3-补记是否正常"></a>
#### 5.3 补记是否正常？

- 补记日期/餐次与费用确认已解耦：`confirmBackfill` 只重写 `capturedAtUtc/captureTzOffsetMin` → `reviewPhoto` → `save(1,false)`，不写授权；结果页显示“确认费用并识别”。测试 1/3 断言 0 请求，测试 2 断言确认费用后 1 次。
- **缺口（P2-2）**：补记到与饮食页当前日期不同的日期后，完成后回到原日期，新餐不可见（数据正确、可切日找回）。

<a id="report-independentcodereview2026-11-09-5-4-是否存在已有数据损坏风险"></a>
#### 5.4 是否存在已有数据损坏风险？

- 无迁移；SQLite 仍为 v10；`mealEvidenceRepository` 只读历史任务；追加/纠正不改 `captured_at_utc/statistics_date`；旧记录字段在补记后保持原样（测试 13）。
- 已安装 0.3.10 的旧授权/尝试记录仍在；安装 0.3.11 会原地升级并保留数据（P1-1 的数据共享风险）。**未修改真实 SQLite**，无法验证真实历史数据的具体状态。

---

<a id="report-independentcodereview2026-11-09-6-自动化测试与覆盖盲区"></a>
### 6. 自动化测试与覆盖盲区

<a id="report-independentcodereview2026-11-09-6-1-已实际执行且-pass"></a>
#### 6.1 已实际执行且 PASS

| 项目 | 结果 |
| --- | --- |
| `npm run verify`（typecheck / lint / audit / Node / Jest / secrets / bundle） | **exit 0**；Node **595/595**；Jest **32 suites / 309/309**；typecheck 通过；lint 仅 1 条既有 warning；架构审计、密钥扫描（423 文件）、生产 Bundle 审计（1,702,386 bytes）通过 |
| `single-request-mode.test.ts` 在最终 HEAD 复跑 | **12/12 PASS**（含 272a594 新增的 `withAndroidBuildSize` 断言） |
| `git diff --check` / `git diff c5c37e3..HEAD --check` | PASS |
| APK 静态反汇编 | 0.3.10：旧 `photoReviewMode` 分支存在；0.3.11 arm64：`SINGLE_REQUEST_TEST_MODE=true`、无 `photoReviewMode` 调用点、含单次文案 |
| adb 只读核对 | 已安装 0.3.10/vc26；哈希与 0.3.10 产物一致 |

> 说明：`npm run verify` 在 `272a594` 落地前启动（输出头为 0.3.11），其 Node 阶段早于最后一条提交。最后一条提交只改了 `withAndroidBuildSize.cjs` 与一条测试断言，我已单独在最终 HEAD 复跑该测试（12/12）。除此之外没有源码差异，故不把“全量 verify 恰好运行在最终 HEAD”写成事实。

<a id="report-independentcodereview2026-11-09-6-2-有代码依据但未执行"></a>
#### 6.2 有代码依据但未执行

- 0.3.11 arm64 包的**安装/启动**、原生相机/相册时间、SecureStore 读取、真实 SQLite 事务、单次模式下的真实 429/5xx 行为：均未执行。
- `single-request` 构建的 Metro 环境内联：已通过 APK 字节码静态验证（环境槽 0=false、1=true），但未在设备运行时读取。
- `native-test` 的 INTERNET 禁用/Mock 传输：仅源码/配置依据，未构建/安装该变体。
- 0.3.11 包的签名/升级兼容：仅证书与包名静态比对，未实际 install。

<a id="report-independentcodereview2026-11-09-6-3-真机-真实-api-unverified"></a>
#### 6.3 真机 / 真实 API UNVERIFIED

- 未安装 0.3.11、未调用真实 DeepSeek、未读取/导出 Key、未产生费用。
- 已安装 0.3.10 与源码 HEAD 不同基线，不能作为 0.3.11 的真机 PASS。
- 原生相机快门时间、相册返回时间、04:00 设备日界、Keystore 实例匹配：UNVERIFIED。

<a id="report-independentcodereview2026-11-09-6-4-已有测试为何没有覆盖真实缺陷"></a>
#### 6.4 已有测试为何没有覆盖真实缺陷

- `single-request-mode` 用 `RunOptions.singleRequest` 测试覆盖，而不是构建期开关 + 已安装 APK；因此无法发现 P0-1（0.3.10 包里的旧逻辑）和 P1-1（包名/数据隔离）。
- `meal-completion-app` 的补记用例选择的日期恰好等于饮食页当前日期，未覆盖 P2-2 的跨日差异。
- `photo-submit-guards` 只断言选图后 0 次授权/0 请求，未断言“取消”入口是否可达（P2-3）；`MealCameraScreen` 的取消用例是手动传入 `stage='review'`，不等于真实流程。
- 没有任何测试检查 `artifacts/` 产物与 `eas.json`/`withAndroidBuildSize.cjs` 的时序一致性（P2-4）。
- 生产 Bundle 审计用 `EXPO_PUBLIC_SINGLE_REQUEST_TEST` 未设置（false）的导出，不验证 single-request=true 的产物；本次另行反汇编交付包验证。

---

<a id="report-independentcodereview2026-11-09-7-发布建议"></a>
### 7. 发布建议

<a id="report-independentcodereview2026-11-09-7-1-是否允许提交当前修改"></a>
#### 7.1 是否允许提交当前修改？

- **允许（事实上已完成）。** 最终 HEAD `272a594` 工作区干净；我未提交、未推送。源码侧费用门控与单次模式实现可保留在仓库。
- 若继续修复 P2-1～P2-4，建议独立提交，不与本次安全修复混在一起；P2-2 建议补一条“补记日期 ≠ 饮食页当前日”的 App 级测试后再改。

<a id="report-independentcodereview2026-11-09-7-2-是否允许构建下一版-apk"></a>
#### 7.2 是否允许构建下一版 APK？

- **允许。** 0.3.11 / vc27 的 single-request arm64 包已存在（SHA-256 `57d3d03d…`），静态确认包含门控修复与 `SINGLE_REQUEST_TEST=true`。versionCode 27 高于已安装 26，不存在版本冲突。
- **不要分发** 13:48 的 universal 包（P2-4）；以 13:56 的 arm64 包为唯一交付候选。
- 正式用户版应使用 `preview` profile（`EXPO_PUBLIC_SINGLE_REQUEST_TEST=false`），不要用 single-request 包。

<a id="report-independentcodereview2026-11-09-7-3-是否允许开启真实-ai-收费测试"></a>
#### 7.3 是否允许开启真实 AI 收费测试？

- **有条件允许。** 必须同时满足：
  1. 不在已安装的 0.3.10 上测试（P0-1）；使用 0.3.11 arm64 包；
  2. 在独立测试设备/Work Profile 安装，或由负责人明确接受“同包名升级、共享真实数据”的风险（P1-1）；
  3. 先做零费用 UI 验收：确认补记 → 0 请求；结果页确认费用 → 1 请求；取消 → 0 请求；
  4. Key 验证单独批准（不计入 4 次）；
  5. 首轮按 4 个场景、每场景 1 次授权，不额外确认第 5 个任务；不自发改发。
- **不允许**：把已安装 0.3.10 或源码测试 PASS 写成“真机 0.3.11 PASS”；在未隔离的真实主数据上做收费测试。

<a id="report-independentcodereview2026-11-09-7-4-必须先修复的阻断问题"></a>
#### 7.4 必须先修复的阻断问题

- **P0-1**：不得使用 0.3.10 进行真实 AI 测试；必须以 0.3.11 包含 `save(1,false)` 的构建替换。
- **P1-1**：真实收费测试前必须确定隔离方式（独立设备/工作资料，或批准的独立包名 + transportGate 白名单）。
- **非阻断但建议随下一版处理**：P2-1（额度/文案）、P2-2（跨日回显）、P2-3（取消入口）、P2-4（清理过期 universal 包）。

---

<a id="report-independentcodereview2026-11-09-8-审查边界与未验证声明"></a>
### 8. 审查边界与未验证声明

- 本报告未把任何开发窗口的 PASS 报告当作证明；已安装 APK 的结论来自 `adb` 只读与字节码反汇编，源码结论来自 HEAD 源码与测试执行。
- `npm run verify` 的完整运行不是严格在 `272a594` 之后启动；最后一条提交的增量测试已单独复跑 PASS。其余源码/测试与最终 HEAD 一致（文件哈希复核）。
- 0.3.11 arm64 包仅做了静态检查，**未安装、未启动、未真实请求**；所有真机/真实 API 结论均为 UNVERIFIED。
- 未读取/导出/记录 API Key；未修改真实 SQLite；未构建 APK；未安装/卸载；未调用真实 DeepSeek；未产生费用；未提交/推送；未执行 reset/clean/stash；未删除/移动历史文件。

**审查结论：CONDITIONAL。**
**已安装 0.3.10 APK 单独结论：FAIL（P0-1）。**
**HEAD 源码与 0.3.11 arm64 单次请求包：可进入隔离环境的零费用真机验收；不得据此宣称真实 AI 已 PASS。**

---

<a id="report-auditremediation12026-11-09"></a>
## 轻食记第一轮审计整改

<a id="report-auditremediation12026-11-09-轻食记第一轮审计整改"></a>

2026-11-09，台北时间。现场 HEAD 为 `272a59455f8355f12e3102b0b954727389e25229`，应用版本为 0.3.11 / versionCode 27。开始时已有 F-14 的五个工作区改动和未跟踪的审计资料，均予以保留。实际存在的独立审计报告文件名不含附件中列出的 `(1)` 后缀。 ](ENGINEERING_REVIEW_HISTORY.md#report-fullcodebaseaudit2026-11-09) · ](ENGINEERING_REVIEW_HISTORY.md#report-independentcodereview2026-11-09)

<a id="report-auditremediation12026-11-09-产品决策与处理结果"></a>
### 产品决策与处理结果

| 项目 | 处理结果 |
| --- | --- |
| F-01 追加照片 | 采用产品决策。追加识别结果自动计入，同名食物可以新增。临时 SQLite 验证同名米饭独立计入，重新打开数据库并重复执行启动恢复后，已采纳的 revision 只入账一次。 |
| F-02 特殊人群 | 采用产品决策。现有普通成人流程继续使用原计算和界面，特殊人群服务边界仅写入隐私说明。 |
| F-03 健康目标说明 | 隐私说明增加独立章节，说明 Mifflin–St Jeor 静息能量、活动系数、目标调整、20%／30%／50% 宏量分配和适用边界。渲染测试验证章节内容和「我的」页面的隔离。 |
| F-04 统计时间 | 采用 BUGFIX-039 规则。沿用快门或选图时刻、当时设备时区、补记指定日期与餐次以及 04:00 日界。现有跨时区、跨日和 EXIF 忽略测试均通过。 |
| F-05 重拍恢复 | 复制前预检，事务内再次核查原记录与已有 pending 操作。旧记录已变化时提示并拒绝新建。新记录和照片文件验证成功后，沿用安全替换事务。缺文件或原记录转为不可替换时保留原记录，详情显示 pending 原因，提供重试及保留两条记录入口。 |
| P2-2 跨日补记 | 完成时读取落库统计日。若上一页为饮食页，原子更新该页日期并返回，按保存日加载数据。App 测试从 10 月 26 日补记到 10 月 25 日并在完成后看到新记录。 |
| P2-3 误选删除 | 未授权结果页提供「删除本次记录」及确认。事务内重新校验任务、授权和发送记录，再沿用取消任务、逻辑删除和照片清理。相机保存失败的重试页只提供本机保存。App 测试验证两次确认路径、主图和缩略图清理、零发送，以及已授权记录拒绝旧删除入口。 |
| P2-1 单次额度 | 首次、追加、重试及局部纠正复用授权写入逻辑。单次模式的 `allowed_requests`、`remaining_requests` 初始均为 1，普通模式为 3。单次构建的旧授权恢复统计每任务最多显示 1；运行时调用传入 `false` 也无法解除构建期保护。 |
| F-08 构建隔离 | 正式包为 `com.aihealth.mvp`，单次包为 `com.aihealth.mvp.single`。单次构建身份不匹配时在存储初始化前失败。单次包另用 SQLite 文件名及 SecureStore 键前缀，照片继续使用各自 Android 私有文档目录。单次传输只认可精确包名，普通包保留现有网络策略，native-test 保留 Mock 和无 Internet 权限配置。 |
| F-13 构建入口 | 增加 `npm run build:apk:single-request`。普通 `build:apk:android` 指向 `preview`。构建检查拒绝混用 profile、variant 和开关。EAS Android 构建把 profile、Git SHA 和单次开关写入 Manifest，产物校验器另读取真实包名和 APK 内 ABI。 |
| P2-4 旧产物 | Universal 文件原位保留，索引标记废弃和不可分发。原 ARM64 仅作为现存唯一旧基线候选，仍使用原包名，属于隔离整改前的产物。校验器只处理显式传入的文件。 [APK 产物索引](ANDROID_APK_INDEX.md) |
| F-14 饮料 | 并入先前完成的饮料整改。饮料 Few-shot 经实际请求链路发送，按可见液量估算，有依据的 0 kcal 饮料能入账。模拟验证 `food_items`、首页、饮食页和份量调整。糖量利用现有备注字段，Schema 沿用现有结构。 |

<a id="report-auditremediation12026-11-09-实际修改文件"></a>
### 实际修改文件

应用文件均以 `health-ai-app/` 为根。数据库迁移文件未改，临时 SQLite 验证仍为 v10。

- 应用流程包括 `src/app/appTypes.ts`、`src/app/navigation/stack.ts`、`src/app/screens/MealRoute.tsx`、`src/app/useMealDetail.ts`、`src/app/usePhotoCapture.ts`、`src/application/jobRunner.ts`、`src/application/keyAndMaintenance.ts`、`src/application/mealDetail.ts`、`src/application/retakeRecovery.ts` 和 `src/application/submitPhoto.ts`。
- 界面包括 `src/features/me/StaticScreens.tsx`、`src/features/meals/MealCameraScreen.tsx` 和 `src/features/meals/MealResultScreen.tsx`。
- 存储与身份包括 `src/bootstrap/composition.ts`、`src/config/featureFlags.ts`、`src/infrastructure/deepseek/productionTransportGate.ts`、`src/infrastructure/persistence/expoSqlite.ts`、`src/infrastructure/persistence/mealRepository.ts` 和 `src/infrastructure/secrets/expoSecureStorage.ts`。
- 构建包括 `app.config.cjs`、`eas.json`、`metro.config.js`、`package.json`、`plugins/androidBuildProfile.cjs`、`plugins/withAndroidBuildMetadata.cjs` 和 `scripts/verify-android-apk.cjs`。
- 回归包括 `__tests__/app-storage-isolation.test.tsx`、`camera-policy.test.ts`、`home-navigation.test.ts`、`multi-photo-review.test.ts`、`native-test-build.test.ts`、`photo-submit-guards.test.tsx`、`preview-integration.test.ts`、`retake-recovery.test.ts`、`single-request-mode.test.ts`、`ui/me-settings.test.tsx`、`ui/meal-completion-app.test.tsx`、`ui/meal-consent-scope.test.tsx` 和 `ui/records-camera.test.tsx`，后续简写路径均在 `__tests__/` 下。
- 此前纳入的 F-14 文件包括 `src/domain/recognition/portionValidation.ts`、`src/infrastructure/deepseek/config.ts`、`src/infrastructure/deepseek/portionExamples.ts`、`src/infrastructure/deepseek/visionRequest.ts` 和 `__tests__/portion-estimation.test.ts`。
- 交付文档包括本报告和 [APK 产物索引](ANDROID_APK_INDEX.md)。

<a id="report-auditremediation12026-11-09-验证与待验收"></a>
### 验证与待验收

- `npm run verify` 通过类型检查、Lint、架构审计、Node 测试、UI 测试、凭证扫描和生产 Metro 包审计。Node 主进程 601 项通过，预算子进程专用 Fixture 在主进程跳过，由外层测试分别以普通和单次构建变量执行。UI 33 套、314 项通过。`git diff --check` 通过。
- Expo 配置解析实际生成单次包独立标识、禁用备份、仅 ARM64 的 Gradle 设置及 Manifest 构建元数据。APK 校验测试拒绝 profile、Git SHA 和 ABI 不符的输入。使用 Android SDK 只读检查了两份旧 APK，旧 universal 被新单次产物校验器拒绝。
- 单次 Metro 导出确认使用正式传输门控，并排除 native-test、内部诊断和照片临时原型实现。普通预览的 Metro 审计及 native-test 的 Mock 出口测试也通过。SQLite 隔离回归使用真实临时数据库，Key 交叉读取回归使用同一个模拟 SecureStore 后端来验证键隔离。
- **UNVERIFIED** 两个新 APK 同时安装时的实际 Android 数据目录、照片和 Keystore 隔离，以及新 EAS APK 的二进制 Manifest 与签名验收。本轮没有构建或安装 APK。现有 ARM64 包可作为旧基线，不能作为新隔离实现的证据。真实 DeepSeek 及饮料照片识别效果也留待后续验收。
- 文件不完整的重拍仍需要用户选择重试或保留记录。文件清理失败沿用现有启动孤儿扫描。旧 universal 的确切构建 SHA 无嵌入证据，索引按历史报告记录其早于 ARM64 修复提交。

人工评审后，从干净、已批准的源码提交执行 `npm run build:apk:single-request`，按索引中的命令校验新 APK，再用合成资料验证正式包与内测包并装后的数据库、照片和 Key 隔离。EAS profile 与 Git SHA 的来源为 [Expo 构建环境文档](https://docs.expo.dev/eas/environment-variables/usage/)，包名分离采用 [Expo 变体配置](https://docs.expo.dev/build-reference/variants/)。

本轮使用 Mock、合成照片、临时数据库和假时钟。没有真实 DeepSeek 请求、真实费用、真实 Key 或用户数据库访问，也没有 Git 提交或推送。两份 APK 和历史审计报告均保留。

---

<a id="report-auditremediation1independentreview"></a>
## AUDIT-REMEDIATION-1 独立代码复审

<a id="report-auditremediation1independentreview-audit-remediation-1-独立代码复审"></a>

审查基线为 `272a59455f8355f12e3102b0b954727389e25229`，现场 HEAD 与基线相同。基线之后没有提交，暂存区为空。检查了 40 个已跟踪文件的工作区差异、4 个新增应用文件，以及本轮整改报告和 APK 索引。应用版本为 0.3.11 / versionCode 27，SQLite 迁移仍止于 v10。

**结论：当前版本暂不批准提交或构建隔离测试 APK。** 有一项 P1 费用授权阻断。重拍保留竞态也应在提交前解决。F-14 的下游校验仍存在明确缺口，不能验收为完整修复。未发现 P0。

<a id="report-auditremediation1independentreview-发现"></a>
### 发现

<a id="report-auditremediation1independentreview-p1-同一次费用确认的旧回调可以再次发放额度"></a>
#### P1　同一次费用确认的旧回调可以再次发放额度

- **位置**　`health-ai-app/src/features/meals/MealResultScreen.tsx:231`、`:236`；`health-ai-app/src/app/screens/MealRoute.tsx:149`；`health-ai-app/src/application/mealAppend.ts:37`；`health-ai-app/src/infrastructure/persistence/mealRepository.ts:198`、`:215`。
- **触发**　结果页确认重试后，首个请求持有 Key 闸门。相同确认上下文的旧回调在请求期间再次进入应用函数，排在闸门后。首个请求收到 HTTP 500 后任务进入 `failed_final`，路由仍是同一个对象。旧回调通过路由校验，事务允许重新授权失败任务，并把已耗尽的额度重置为 1。
- **证据**　在实际单次构建变量下，用临时 SQLite、假时钟和暂停的 Mock Fetch 复现。保持同一 job 和路由，复用同一确认回调，在首个 Mock 请求中途重放。释放第一个响应后总共出现两次 Mock 调用和两条 `failed` 请求记录。未执行第二次新的确认。此复现走实际应用授权与队列函数。尚未在 Android 真机复现原生事件重复投递。普通结果页的 `busy` 是渲染状态，未像追加识别页那样使用同步 ref 拦截。现有重复点击测试在启动队列前连续写入授权，两次写入只覆盖同一行，未覆盖回调跨越首个请求的情形。
- **验收条件**　费用确认事件须只能消费一次，或事务必须验证用户确认时观察到的授权／任务代次。保留失败后重新打开确认框的合法重试。覆盖同一路由中已送达、HTTP 失败与 `delivery_uncertain` 后的迟到回调。

<a id="report-auditremediation1independentreview-p2-重拍恢复先提交时-保留两条记录-静默失效"></a>
#### P2　重拍恢复先提交时，「保留两条记录」静默失效

- **位置**　`health-ai-app/src/application/retakeRecovery.ts:16`、`:27`、`:54`、`:74`、`:82`；`health-ai-app/src/app/screens/MealRoute.tsx:74`。
- **触发**　冷启动恢复进入写事务，并在事务内校验新图。用户此时按下详情中已显示的「保留两条记录」，其更新排在恢复事务之后。恢复先删除原记录并提交 `completed`，保留更新匹配 0 行。应用仍按成功刷新，随后原图与缩略图可被清理。
- **证据**　临时 SQLite 中用触发器留下 pending，撤去触发器后暂停新图的 SHA 校验，在事务仍打开时调用生产 `keepRetakeRecords`。两个 Promise 均正常完成，最终操作是 `completed` 且原记录的 `deleted_at` 已写入。反向顺序独立通过，`kept_both` 先提交后，重复恢复保留了两条记录和两份主图、缩略图。
- **验收条件**　应让选择与自动恢复按明确定义的顺序决胜，并检查更新结果。若恢复已提交，界面须告知原记录已被替换。增加恢复事务与保留操作交错的回归。

<a id="report-auditremediation1independentreview-p2-饮料标签热量可能被覆盖-矛盾的容量会直接入账"></a>
#### P2　饮料标签热量可能被覆盖，矛盾的容量会直接入账

- **位置**　`health-ai-app/src/infrastructure/deepseek/visionRequest.ts:27`；`health-ai-app/src/domain/recognition/foodRecognition.ts:158`；`health-ai-app/src/domain/recognition/portionValidation.ts:54`、`:60`、`:70`、`:157`。
- **触发与证据**　用生产解析器和校验器执行两份反例。第一份仍保留原 Few-shot 的「标称 888 ml、明显未满」视觉描述和「约 450 ml」依据，但将结构化估算改为 888 g、355.2 kcal，结果原样入账。第二份将可读标签依据写为合成的 20 kcal、20 g 碳水，结果被通用宏量一致性规则改成 80 kcal。现有标签测试使用热量与宏量一致的合成值，因此无法发现优先级冲突。
- **范围**　Prompt 已明确按液面、瓶形及可见体积估算，也明确禁止伪造精确标签。解析协议与 Few-shot 兼容，当前体积和标签来源仍是自由文字，运行时无法可靠区分容量、液量或标签来源。没有证据表明真实模型一定会输出上述反例。现有测试只能证明预先构造的正确响应能走通。

<a id="report-auditremediation1independentreview-p2-零能量判定依赖名称字面-漏掉品牌水并接受反向描述"></a>
#### P2　零能量判定依赖名称字面，漏掉品牌水并接受反向描述

- **位置**　`health-ai-app/src/domain/recognition/portionValidation.ts:55`、`:64`；`health-ai-app/src/infrastructure/deepseek/visionRequest.ts:29`。
- **触发与证据**　生产解析和校验独立复现。四项全为 0 的「示例牌饮用天然矿泉水」有明确白水和液量依据，仍被排除。四项全为 0 的「含糖汽水（非零热量）」因包含「零热量」子串反而通过。规则还可能命中归类为 `other` 的普通食物名称。
- **验收条件**　覆盖品牌水、含糖与非零描述、无糖但非零的饮品及普通 `other` 食物。保留无依据时的不确定性。任何协议变更应先经产品确认。

<a id="report-auditremediation1independentreview-p3-native-test-与其他-profile-的标记冲突仍可通过配置解析"></a>
#### P3　native-test 与其他 profile 的标记冲突仍可通过配置解析

- **位置**　`health-ai-app/plugins/androidBuildProfile.cjs:9`、`:17`；`health-ai-app/app.config.cjs:24`、`:34`。
- **触发与证据**　直接执行真实配置函数时，`development + APP_VARIANT=native-test` 与 `native-test + APP_VARIANT=preview` 都返回 `nativeTest: true`。前者可用 development 元数据配上 native-test 包名。单次请求与普通预览的冲突被拒绝。
- **影响**　上述错配仍走 native-test 的 Mock 和无 Internet 配置，未发现实际联网放宽。它会造成构建归属不清。APK 校验器检查清单所声明的 Git SHA，并不能证明源码树与该提交一致。评审构建应从干净提交产生。

<a id="report-auditremediation1independentreview-其余安全结论与测试覆盖"></a>
### 其余安全结论与测试覆盖

| 领域 | 实际审查结果 |
| --- | --- |
| 重拍预检与事务 | 复制前检查原记录和 pending，插入事务中复查；恢复重新核查旧记录可替换性，校验新主图的长度和摘要及缩略图存在性。缺文件时旧记录保留，原记录逻辑删除与完成状态同事务提交。现有故障注入和重启测试有实际 SQL 与文件操作。保留竞态见 P2。 |
| 未授权删除 | 特殊删除与任务授权／领取共用 SQLite 写事务。事务中验证未授权、无请求记录、仅一任务与照片、无食物明细。独立复现授权先提交时删除拒绝、删除先提交时授权拒绝。另验证仅目标记录的主图与缩略图被清理，其他记录文件仍存在，未退款或发请求。通用删除的费用告知路径保留。 |
| 单次模式 | 新照片、追加、重试、局部纠正均走统一授权，单次额度为 1，普通默认 3。reserve 原子扣额，已知未发送才退款，疑似已送达及冷启动遗留 reserved 都需要重新确认。历史剩余额度显示按任务封顶，运行参数 `false` 无法关闭编译期开关。同一授权代次的队列并发受保护，旧确认重放另见 P1。 |
| Android 双包 | 单次包名与编译期开关在打开存储前匹配检查，传输只认 `com.aihealth.mvp.single`。普通构建保留正式与开发包名策略。SQLite 文件名、SecureStore 键前缀额外分离，照片使用应用文档目录。Expo 配置测试运行实际插件，存储测试用临时 SQLite 和同一 Mock SecureStore，传输测试使用注入 Mock。native-test 配置屏蔽 Internet，传输拒绝注入真实 fetch。 |
| 饮料与普通餐食 | 两个饮料 Few-shot 进入实际模拟请求，部分装含糖饮料与零热量水可入库并参与首页和饮食统计。既有米饭、水饺、共享菜、重复候选与营养规则回归通过。普通餐食在真实模型上的表现仍待验证。 |
| 产品决策 | 追加同名自动计入属于产品决策。真实临时 SQLite 测试确认三份同名米饭独立入账、重复启动恢复不重复采纳。特殊人群边界与免责声明仍在隐私说明范围。没有恢复 EXIF 覆盖，跨日补记及 BUGFIX-039 时间回归通过。 |

`npm run verify` 和 `git diff --check` 均通过。Node 主进程 601 项通过，1 项专用 Fixture 由外层测试在两个构建模式的子进程执行。UI 33 套、314 项通过。核对了实际业务函数及 App 路径，现有部分相机结构断言仅作为辅助。上述反例用临时 SQLite、合成照片、Mock Fetch 或直接调用生产解析与配置函数独立复现。

<a id="report-auditremediation1independentreview-变更文件清单"></a>
### 变更文件清单

以下应用路径均相对于 `health-ai-app/`。原有未跟踪历史资料不计入整改差异。

- 应用和界面共 13 个已跟踪文件。 `src/app/appTypes.ts`、`src/app/navigation/stack.ts`、`src/app/screens/MealRoute.tsx`、`src/app/useMealDetail.ts`、`src/app/usePhotoCapture.ts`、`src/application/jobRunner.ts`、`src/application/keyAndMaintenance.ts`、`src/application/mealDetail.ts`、`src/application/retakeRecovery.ts`、`src/application/submitPhoto.ts`、`src/features/me/StaticScreens.tsx`、`src/features/meals/MealCameraScreen.tsx`、`src/features/meals/MealResultScreen.tsx`。
- 配置与基础设施共 14 个已跟踪文件。 `app.config.cjs`、`eas.json`、`metro.config.js`、`package.json`、`src/bootstrap/composition.ts`、`src/config/featureFlags.ts`、`src/domain/recognition/portionValidation.ts`、`src/infrastructure/deepseek/config.ts`、`src/infrastructure/deepseek/portionExamples.ts`、`src/infrastructure/deepseek/productionTransportGate.ts`、`src/infrastructure/deepseek/visionRequest.ts`、`src/infrastructure/persistence/expoSqlite.ts`、`src/infrastructure/persistence/mealRepository.ts`、`src/infrastructure/secrets/expoSecureStorage.ts`。
- `__tests__/` 下 13 个已跟踪文件。 `camera-policy.test.ts`、`home-navigation.test.ts`、`multi-photo-review.test.ts`、`native-test-build.test.ts`、`photo-submit-guards.test.tsx`、`portion-estimation.test.ts`、`preview-integration.test.ts`、`retake-recovery.test.ts`、`single-request-mode.test.ts`、`ui/me-settings.test.tsx`、`ui/meal-completion-app.test.tsx`、`ui/meal-consent-scope.test.tsx`、`ui/records-camera.test.tsx`。
- 4 个未跟踪应用文件。 `__tests__/app-storage-isolation.test.tsx`、`plugins/androidBuildProfile.cjs`、`plugins/withAndroidBuildMetadata.cjs`、`scripts/verify-android-apk.cjs`。
- 本轮整改资料包括 ](ENGINEERING_REVIEW_HISTORY.md#report-auditremediation12026-11-09) 和 [APK 索引](ANDROID_APK_INDEX.md)。

<a id="report-auditremediation1independentreview-发布判断"></a>
### 发布判断

| 决策 | 结论 |
| --- | --- |
| 提交整改代码 | 当前快照暂不批准。先关闭 P1 费用确认重放，并处理 F-05 的保留竞态。F-14 两项仍需修复或由产品明确接受其约束后才可验收。 |
| 构建隔离测试 APK | 当前快照暂不批准。先修复费用阻断并复测。获批后从干净提交构建，核验实际 APK 的签名、Manifest、包名、权限和 ABI。旧 ARM64 属于整改前基线。 |
| 仅真机可确认 | 新包与正式包并装后的 Android UID、SQLite、SecureStore／Keystore、私有照片目录隔离、原生 applicationId 返回、系统权限和签名安装行为。尚无新 APK。 |
| 仅真实服务可确认 | 实际液面估算、标签读取、无糖与含糖识别、类别营养推断、普通餐食识别和输出截断率。应与原 Prompt 使用同一组合成或经批准的照片做对照。 |

本轮仅新增本报告。未修改业务代码或既有测试，未提交或推送 Git，未构建或安装 APK，未访问正式用户数据库或真实 Key，未调用真实 DeepSeek。

---

<a id="report-auditremediation1fix2"></a>
## AUDIT-REMEDIATION-1 FIX-2

<a id="report-auditremediation1fix2-audit-remediation-1-fix-2"></a>

现场 HEAD 为 `272a59455f8355f12e3102b0b954727389e25229`，暂存区为空。FIX-2 在第一轮未提交的整改上实施。修复前数据来自独立复审实际执行的临时 SQLite、暂停的 Mock Fetch 和生产解析器复现。 ](ENGINEERING_REVIEW_HISTORY.md#report-auditremediation1independentreview) · ](ENGINEERING_REVIEW_HISTORY.md#report-auditremediation12026-11-09)

<a id="report-auditremediation1fix2-修复前后证据"></a>
### 修复前后证据

| 问题 | 修复前实际复现 | 修复后验证 |
| --- | --- | --- |
| P1 费用确认重放 | 单次模式下，同一 job 和路由的确认回调在首个 Mock 请求等待期间被重放。首个 HTTP 500 后旧回调重新发放额度，共发出 2 次 Mock 请求。 | 两种构建模式分别在独立进程执行。同一回调连续触发只消费一次，在暂停的 Mock Fetch 中途重放、HTTP 500 后、成功后、可能已送达后及重开 SQLite 后的旧回调均返回 0。相同意图未改写授权行。失败或可能已送达后，新意图可显式授权新请求。App UI 回归另验证失败后关闭确认框，重新打开会创建不同意图。 |
| P2 重拍保留竞态 | 恢复事务停在摘要校验时发起保留，恢复先提交后原记录被替换。保留更新 0 行却正常返回。 | 两个 SQLite 并发顺序均通过。保留先提交，重启恢复跳过已处理操作，原主图和缩略图存在。恢复先提交，保留明确返回 `already_replaced`，重复操作报告相同结果。App 测试验证陈旧详情中的按钮会提示原记录已不在列表中。 |
| P2 饮料液量与标签 | 明显未满、证据约 450 ml 的 888 ml 容器可按 888 g、355.2 kcal 入账。合成的 20 kcal 标签曾被改成 80 kcal。 | 容量冲突保留识别证据与排除原因。450 g 部分量及有证据的满瓶通过，液面不清时保留粗估及提示。合理标签差异保留 20 kcal 并记录原因。标签换算值矛盾或热量与蛋白质、脂肪等明显不相容时排除。无标签仍使用原有宏量一致性校验。 |
| P2 零热量误判 | 复审中品牌矿泉水的 0 kcal 被排除，「含糖汽水（非零热量）」的全零值反而入账。 | 普通水、瓶装水、带规格的品牌矿泉水、配料明确的原味气泡水及有零热量标识的无糖汽水通过。含糖、低糖、否定表达、缺证据及普通甜点的全零值被排除。有非零热量的无糖饮料保留正常估算。 |
| P3 构建身份冲突 | 实际配置函数接受 `development + APP_VARIANT=native-test` 及 `native-test + APP_VARIANT=preview`。 | 四种 profile 与 variant 的 16 种组合均执行真实配置函数，4 种匹配通过，其余冲突拒绝。实际 EAS 构建缺少对应 variant 也失败。Expo 配置解析、APK 元数据反例和 native-test Mock 传输测试通过。 |

<a id="report-auditremediation1fix2-关键实现"></a>
### 关键实现

以下源码及测试路径以 `health-ai-app/` 为根。

- `src/application/recognitionConsentIntent.ts:2` 创建一次性意图。 `src/features/meals/useRecognitionConsent.ts:4` 为每次打开确认框创建意图，并在取消、重新打开或卸载时废止旧意图。 `src/features/meals/MealResultScreen.tsx:75`、`:236` 和 `src/features/meals/AppendRecognitionScreen.tsx:45` 将该意图随确认回调交给路由。`src/application/mealAppend.ts:38`、`:48`、`:61` 在进入异步 Key 闸门前同步消费，覆盖首次识别、补记、追加、重试和局部纠正。授权写入沿用原 SQLite 事务。进程退出后没有可重放的弹窗回调，启动仅处理已经写入的授权和请求记录。 [费用回归](../../health-ai-app/__tests__/single-request-mode.test.ts#L123)
- `src/application/retakeRecovery.ts:18` 在同一写事务中检查受影响行数、终态和两条记录是否仍在。先提交的决定生效，已完成的安全替换无法撤销。 `src/app/screens/MealRoute.tsx:74` 刷新后将冲突原因交给结果页。原主图和缩略图沿用现有引用检查与清理路径。 [SQLite 并发回归](../../health-ai-app/__tests__/retake-recovery.test.ts#L35) · [App 提示回归](../../health-ai-app/__tests__/ui/meal-completion-app.test.tsx#L233)
- `src/domain/recognition/beverageEvidence.ts:13` 从现有 `portion.basis`、`visual_evidence` 及名称交叉判断饮料类别、包装容量、当前液量、配料和标签。 `src/domain/recognition/portionValidation.ts:52` 检查标签与宏量数据，`:166` 在入账前判断液量冲突。`src/infrastructure/deepseek/visionRequest.ts:27` 与 Few-shot 调整证据文字，Prompt 版本为 `food-portion-v7`。沿用原 JSON 字段和单位。冲突时保留证据，不从矛盾值推造精确份量。 [饮料反例回归](../../health-ai-app/__tests__/portion-estimation.test.ts#L55)
- `plugins/androidBuildProfile.cjs:4` 拒绝身份冲突，`eas.json:13` 补全 development 的 variant。正式传输和存储门控沿用第一轮实现。 `scripts/verify-android-apk.cjs:42` 明示它能读取并核对 APK 内嵌的 Git SHA 声明，也能检查包名、profile、开关和 ABI。它无法独立证明源码树对应该提交，亦不验证签名。 [构建矩阵回归](../../health-ai-app/__tests__/native-test-build.test.ts#L106)

单次构建每次新授权的初始额度为 1，失败不自动重试。普通构建初始额度为 3，沿用原自动重试策略。两种构建共用一次性确认，`delivery_uncertain` 均要求新的人工确认。SQLite 保持 **v10**，未改迁移和 JSON Schema，未增加 AI 请求。追加同名自动计入、特殊人群边界、隐私说明入口、选图时间及独立包名保持产品决策。

<a id="report-auditremediation1fix2-验证与待验收"></a>
### 验证与待验收

- `npm run verify` 和 `git diff --check` 通过。Node 主进程 605 项通过，2 个专用 Fixture 由外层测试在普通和单次模式子进程执行。UI 33 套、315 项通过。另通过架构审计、凭证扫描及生产 Metro 包审计。
- **未验证** Android 真实触摸事件投递、真机双包并装后的文件与 Keystore 隔离，以及新 APK 的签名、权限和二进制清单。此处的构建证据来自本地配置、Mock 与 Metro 导出。
- **未验证** DeepSeek 对真实照片的液面、营养标签、配料与普通饭菜的识别。证据校验针对可辨识的文字和结构化矛盾，无法独立核实模型是否正确读图。

本轮未读取真实 Key 或用户数据，未调用真实 DeepSeek，未构建或安装 APK，未提交或推送 Git。历史报告和现有产物保留。停在工作区改动，等待人工复审。

---

<a id="report-auditremediation1fix2finalreview"></a>
## AUDIT-REMEDIATION-1 FIX-2 最终独立复审

<a id="report-auditremediation1fix2finalreview-audit-remediation-1-fix-2-最终独立复审"></a>

审查日期：2026-11-09
项目：`/Users/initial512/Desktop/AI健康APP`

<a id="report-auditremediation1fix2finalreview-结论"></a>
### 结论

| 项目 | 结论 | 复审结果 |
| --- | --- | --- |
| P1 同一次费用确认重复授权 | **关闭** | 一次性意图在授权用例入口同步消费；暂停中的 Mock Fetch、HTTP 500、成功、delivery_uncertain、重启后的旧回调均未再次授权。新意图可合法产生新授权。 |
| P2 重新拍摄并发 | **关闭** | 两种事务顺序均以真实临时 SQLite 和暂停的文件摘要校验验证；实际详情页显示恢复先完成后的冲突提示。 |
| P2 F-14 饮料估算 | **未关闭** | 未识别出的部分液量证据仍可被标称容量替代；标签的每 100 ml 与整份口径未由校验器核对。存在两条生产函数反例。 |
| P2 零热量饮料误判 | **未关闭** | 品牌矿泉水名称紧接容量数字时不被认作水，合法的零热量结果被排除。 |
| P3 Android 构建身份 | **部分关闭** | Profile/variant 冲突、隔离包名、传输门控和存储配置通过源码与配置测试；APK 校验器会回显版本但不校验期望版本，因而错误版本仍会通过。 |

**未发现新增 P0/P1。FIX-2 的原 P1 已关闭。当前不建议提交整改，也不建议从干净 Git 提交构建新的单次请求 APK：两个 P2 仍未关闭，APK 版本校验还有 P3 缺口。** 必须先修复这些问题并复审。当前没有真实 APK，不能把配置和 Mock 验证表述为真机隔离通过。

<a id="report-auditremediation1fix2finalreview-git-基线与审查范围"></a>
### Git 基线与审查范围

- 现场 HEAD：`272a59455f8355f12e3102b0b954727389e25229`，与参考基线相同。FIX-2 代码仍未提交；复审报告和先前报告均为未跟踪文档。暂存区为空，没有假定 HEAD 已更新。
- 审查开始时有 46 个已跟踪文件改动。修改范围包括：
  - 测试：`__tests__/camera-policy.test.ts`、`home-navigation.test.ts`、`meal-append-use-cases.test.tsx`、`multi-photo-review.test.ts`、`native-test-build.test.ts`、`photo-submit-guards.test.tsx`、`portion-estimation.test.ts`、`preview-integration.test.ts`、`retake-recovery.test.ts`、`single-request-mode.test.ts`、`ui/me-settings.test.tsx`、`ui/meal-append-authorization.test.tsx`、`ui/meal-completion-app.test.tsx`、`ui/meal-consent-scope.test.tsx`、`ui/meal-result-slot.test.tsx`、`ui/photo-append-unmount.test.tsx`、`ui/records-camera.test.tsx`。
  - 生产代码、配置和构建：`app.config.cjs`、`eas.json`、`metro.config.js`、`package.json`、`src/app/appTypes.ts`、`src/app/navigation/stack.ts`、`src/app/screens/MealRoute.tsx`、`src/app/useMealDetail.ts`、`src/app/usePhotoCapture.ts`、`src/application/jobRunner.ts`、`src/application/keyAndMaintenance.ts`、`src/application/mealAppend.ts`、`src/application/mealDetail.ts`、`src/application/retakeRecovery.ts`、`src/application/submitPhoto.ts`、`src/bootstrap/composition.ts`、`src/config/featureFlags.ts`、`src/domain/recognition/portionValidation.ts`、`src/features/me/StaticScreens.tsx`、`src/features/meals/AppendRecognitionScreen.tsx`、`src/features/meals/MealCameraScreen.tsx`、`src/features/meals/MealResultScreen.tsx`、`src/infrastructure/deepseek/config.ts`、`portionExamples.ts`、`productionTransportGate.ts`、`visionRequest.ts`、`src/infrastructure/persistence/expoSqlite.ts`、`mealRepository.ts`、`src/infrastructure/secrets/expoSecureStorage.ts`。
- 另有 7 个未跟踪的实现/测试文件：`__tests__/app-storage-isolation.test.tsx`、`plugins/androidBuildProfile.cjs`、`plugins/withAndroidBuildMetadata.cjs`、`scripts/verify-android-apk.cjs`、`src/application/recognitionConsentIntent.ts`、`src/domain/recognition/beverageEvidence.ts`、`src/features/meals/useRecognitionConsent.ts`。仓库还存在先前生成的未跟踪报告和报告素材；本复审不把它们当成代码证据。
- 本轮没有改生产代码或现有测试，只新增本报告。数据库迁移文件未改，SQLite 仍为 v10。

<a id="report-auditremediation1fix2finalreview-逐项审查"></a>
### 逐项审查

<a id="report-auditremediation1fix2finalreview-p1-重复授权"></a>
#### P1：重复授权

**结论：关闭。**

`recognitionConsentIntent.ts:2-11` 为每次确认框打开创建一次性内存意图；`useRecognitionConsent.ts:7-18` 在关闭、取消、重新打开和组件卸载时废止旧意图。`MealResultScreen.tsx:75,238-253,541-546` 将意图传给重试和局部纠正确认；`AppendRecognitionScreen.tsx:39-53` 将意图交给新增照片识别确认。实际路由在 `MealRoute.tsx:62-70,154-170` 分别连接新增照片重试、普通重试及局部纠正。

在 `mealAppend.ts:38-68`，`intent.consume()` 是每个授权用例的第一个同步操作，早于 `withKeyGate`、Key 查询和数据库等待。复用的旧意图返回 0；真正重新打开确认框会取消旧意图并生成新意图。授权写入仍由 `mealRepository.ts:189-220,224-259` 的 SQLite 事务完成；没有发现 `failed_final` 自动重置费用授权或余额的生产调用路径。仓储另有 `requeueFailedJob()`（`mealRepository.ts:581-598`），它只改任务状态、不创建或重置授权，且当前生产源码没有调用方。`delivery_uncertain` 会将授权置为不允许队列领取的状态（`mealRepository.ts:279-285`），需要新的人工确认。

回归证据：`single-request-mode.test.ts:123-177` 使用临时 SQLite、真实 `createMealAppend`/`runPendingJobs` 和暂停的 Mock Fetch。在普通和单次模式子进程中覆盖连续双触发、请求进行中重放、HTTP 500、成功、delivery_uncertain、SQLite 重开及新意图重试。旧意图只消费一次；单次模式每个显式授权最多一次实际请求。`meal-append-authorization.test.tsx:56-75` 通过真实 App 路由回调验证切换餐食后的旧重试回调不会授权或调度，并验证当前餐食回调连到授权用例；`meal-append-consent-e2e.test.tsx:68-104` 覆盖实际新增照片确认框的取消和确认，`meal-consent-scope.test.tsx:89-109` 覆盖首次新增照片先本地保存、确认后才授权。

单次模式是**每个授权的单请求预算**，不是全局四次熔断。`grantJobConsent` 把单次预算设为 1（`mealRepository.ts:212-220`），请求前 `reserveRequest` 在事务内扣减（`:263-275`）；普通模式仍用原默认 `MAX_ATTEMPTS` 预算并保留既有重试策略。Mock 回归允许用户为新确认显式建立新的授权，不代表全局请求总数受 1 或 4 限制。未增加持久化授权代次，没有 v11 迁移。

<a id="report-auditremediation1fix2finalreview-p2-重新拍摄和冷启动恢复竞态"></a>
#### P2：重新拍摄和冷启动恢复竞态

**结论：关闭。**

`keepRetakeRecords()` 在事务中只将仍为 pending 且新旧餐食都存在的操作标记为 `kept_both`；若恢复事务已经完成则返回 `already_replaced`（`retakeRecovery.ts:16-37`）。恢复事务先验证新主图、缩略图、大小和摘要，再原子提交旧记录删除与操作完成状态（`:40-80`）。文件清理重新检查仍被引用的主图和缩略图（`:90-98`）。

`retake-recovery.test.ts:24-75` 使用真实临时 SQLite，并把 `sha256()` 挂起以确定竞争顺序。保留先提交后，重复恢复不删除旧餐食或其主图/缩略图；恢复先提交后，保留返回 `already_replaced`，旧餐食及文件不存在。测试还检查重复操作。启动维护通过 `recoverRetakes` 执行恢复（`keyAndMaintenance.ts:70-80`），另有重开数据库后的重复启动恢复覆盖。

冲突状态到达实际 UI：`MealRoute.tsx:74-85` 把 `already_replaced` 转成可见提示并刷新详情和饮食页；`MealResultScreen.tsx:172-180` 展示回调返回的冲突消息。`meal-completion-app.test.tsx:226-266` 验证恢复先完成后，用户再点“保留两条记录”会看到“原记录已不在列表中，无法再保留两条”，不会显示保留成功。

<a id="report-auditremediation1fix2finalreview-p2-f-14-饮料容量与标签校验"></a>
#### P2：F-14 饮料容量与标签校验

**结论：未关闭，有两个可由生产解析/校验函数复现的缺口。**

1. **中部液面、部分饮用仍按整瓶容量入账。** `beverageEvidence.ts:22-38` 只解析明确数字液量，或少数明确的“未满/半瓶/液面低于”等短语；“液面在瓶身中部，已经饮用一部分”不会生成体积，也不匹配 `partial`。此时 `uncertain` 仅在 `beverageEvidence.ts:49-54` 标记，`portionValidation.ts:166-197` 会把它作为警告加入结果，不会因此阻止与证据冲突的满容量营养进入 `food_items`。

   独立调用生产 `parseFoodRecognition` 和 `estimateRecognizedMeal`，输入标称 888 ml、重量 888 g、355.2 kcal、88.8 g 碳水，视觉证据“瓶内液面在瓶身中部，已经饮用一部分”，依据“包装容量：888 ml；按包装容量做类别粗估”。实际结果仍为 `food_items: [{ estimated_portion_g: 888, kcal: 355.2 }]`，仅附“当前液量依据有限”提示。这表明现有逻辑没有把这类液面证据与结构化重量冲突拦住。

2. **每 100 ml 标签值可当成整份值入账。** `beverageEvidence.ts:45-47` 只能从自由文本中识别可选的“标签换算热量”总值；`portionValidation.ts:61-71` 只将该可选值与模型 `kcal` 比较，并没有用每 100 ml/每份标签数值及当前体积计算本次总量。

   独立调用生产解析/估算函数，输入橙汁 200 g、可见液量 200 ml、标签“每 100 ml 为 52 kcal、碳水 13 g”，模型字段为 52 kcal、13 g 碳水，并将“标签换算热量：52 kcal”写入依据。结果无警告地保留 52 kcal。按照输入标签口径，若这组标签值对应每 100 ml，则 200 ml 应换算成 104 kcal、26 g 碳水。校验器无法识别口径冲突。当前 Schema 没有独立标签原值/计量单位字段，所以该校验边界应先通过现有字段与兼容方案修复，不应静默扩 Schema。

现有 `visionRequest.ts:24-39` 已要求先识别包装容量、可见液量和标签来源，现有 JSON Schema 也保留 `portion.basis` 与 `visual_evidence`。`jobRunner.ts:291-335` 确认生产请求响应会依次经过结构解析、`estimateRecognizedMeal` 和 SQLite 保存，故这不是只在 Few-shot 的问题。`portion-estimation.test.ts:55-85` 覆盖了数字液量冲突、无标签粗估、整瓶标签文字冲突及否定用语，但缺少上述无数字液面的部分饮用案例和每 100 ml 分母不一致案例。普通食物的宏量校验仍通过现有回归；完整视觉表现仍需真实模型验收。

<a id="report-auditremediation1fix2finalreview-p2-零热量饮料误判"></a>
#### P2：零热量饮料误判

**结论：未关闭。**

`beverageEvidence.ts:12-13` 的 `WATER` 仅在“矿泉水/饮用水”等词后紧接结尾、空格或括号时成立；`:40` 以该匹配作为水类零热量依据。名称中容量直接相连时，例如“百岁山天然矿泉水550ml”，`BEVERAGE` 能认出是饮料，但 `WATER` 失败。没有独立标签零热量证据时，`portionValidation.ts:59` 因全零营养且 `zeroAllowed` 为 false 将候选排除。

独立生产函数复现该名称、200 g、营养全零、依据“可见液量：约 200 ml；按白水类别估算”，结果为 `food_items: []`、`excluded_items` 含“缺少可靠的营养依据”。现有测试 `portion-estimation.test.ts:75-79` 只覆盖无后缀或括号容量的品牌水，没有覆盖数字紧邻产品类别的常见写法。已有含糖/低糖/非零热量和“不是零热量”案例通过；该事实不足以关闭品牌水问题。

<a id="report-auditremediation1fix2finalreview-p3-profile-与-apk-校验器"></a>
#### P3：Profile 与 APK 校验器

**结论：Profile 冲突修复通过；按本次要求，APK 版本校验仍未关闭。**

- `androidBuildProfile.cjs:4-23` 对四种 `EAS_BUILD_PROFILE`/`APP_VARIANT` 组合要求一致；EAS 构建缺少 variant 会失败。`native-test-build.test.ts:71-115` 执行四种 profile 的 4×4 组合和缺失 variant 场景。
- `app.config.cjs:29-50` 将单次包固定为 `com.aihealth.mvp.single`，native-test 使用隔离包并从 manifest 阻止 `INTERNET`。正式 preview 仍使用 `app.json` 的 `com.aihealth.mvp`。
- 单次模式从编译期 `EXPO_PUBLIC_SINGLE_REQUEST_TEST` 得出，不提供运行时开关；`reserveRequest` 使用 `isSingleRequestTestMode() || singleRequest`，调用方传 false 不能关闭保护（`featureFlags.ts`、`mealRepository.ts:263-275`）。传输门控在单次模式只放行精确包名，在正式模式只放行 `com.aihealth.mvp` 和既有 `.dev` 包（`productionTransportGate.ts:13-16`）。native-test 使用不接受注入 fetch 的 mock gate，manifest 同时移除网络权限（`transportGate.ts:2-31`、`app.config.cjs:42-49`）。
- 单次模式使用 `health_data_single.sqlite` 和带 `single.` 前缀的 SecureStore key；正式模式沿用 `health_data.sqlite` 和原 key（`expoSqlite.ts:8-29`、`expoSecureStorage.ts:8-18`）。`app-storage-isolation.test.tsx:6-69` 用两个独立临时 SQLite 与 Mock SecureStore 验证彼此不能读取 Key 或数据库记录。照片使用应用私有文件目录；源码配置的差异不能替代安装两个 APK 后对 Android 沙盒的实测。
- **APK 校验器版本缺口：** `verify-android-apk.cjs:31-32` 把 manifest 的 `versionName` 和 `versionCode` 原样返回，没有接收或比较预期版本，也不拒绝缺失版本。独立调用实际 `verifyApkMetadata()`，提供版本 `9.9.9`/`999` 的合成 manifest，返回成功并接受这两个值。现有测试 `native-test-build.test.ts:86-101` 没有验证错误版本会失败。
- 校验器会比较包名、`allowBackup`、profile、内嵌 `gitSha` 声明、单次开关元数据与 arm64 ABI。其代码明确说明 Git SHA 只是内嵌声明，不能证明源码来源；也不检查签名证书（`verify-android-apk.cjs:6-43`）。签名仍须在真实构建后单独核验。版本比较缺口修复前不能把 APK 校验器作为完整发布门禁。

<a id="report-auditremediation1fix2finalreview-验证结果与边界"></a>
### 验证结果与边界

- `npm run verify`：通过。TypeScript 类型检查通过；ESLint 0 error、1 条既有 unused `screen` warning；架构审计通过；Node 测试 607 项中 605 通过、2 个专用 fixture 在外层测试启动的子进程中执行；UI 测试 33 套、315 项全部通过；密钥扫描检查 430 个文件、未发现疑似真实 DeepSeek Key；生产 Metro bundle 审计通过（1,723,091 bytes）。验证前只检查了 `.env` 文件名，未发现 `.env` 文件；未读取真实 Key。
- `git diff --check`：通过；暂存区为空，HEAD 仍为 `272a594…`。
- 另以临时数据直接调用当前生产解析与校验函数，复现了 F-14 两个缺口和品牌矿泉水后缀缺口；使用合成 Manifest 直接调用 APK 校验函数，复现错误版本被接受。没有调用真实网络。
- 未构建或安装 APK，故未验证真实 APK 的最终 applicationId、签名、manifest、权限、ABI 或安装隔离，也未进行双包并装、SecureStore、SQLite、照片目录的 Android 真机验收。
- 未调用真实 DeepSeek；模型能否从真实照片识别品牌/糖属性、标签单位、瓶形液面和部分剩余液量，以及这些提示对普通饭菜识别的影响，仍需后续真实照片验收。
- 未访问或修改正式用户数据；未提交、推送、reset、clean 或 stash Git。

<a id="report-auditremediation1fix2finalreview-放行判断"></a>
### 放行判断

- **允许提交当前整改：否。** 先关闭 F-14 容量/标签两个反例及品牌水后缀误判，再补齐 APK 预期版本校验并复审。
- **允许从干净 Git 提交构建新单次请求 APK：否。** 当前代码仍有上述未关闭项；后续构建仍须使用精确包名 `com.aihealth.mvp.single`，并在真实 APK 上单独验签、核对版本/包名/ABI/开关/元数据及 Android 双包数据隔离。
- **必须先修复的阻断问题：** F-14 两类错误入账风险、品牌矿泉水错误排除，以及 APK 校验器未强制核对期望版本。

复审到此结束，等待人工评审。

---

<a id="report-auditremediation1fix3"></a>
## AUDIT-REMEDIATION-1 FIX-3

<a id="report-auditremediation1fix3-audit-remediation-1-fix-3"></a>

<a id="report-auditremediation1fix3-饮料参考容量"></a>
### 饮料参考容量

包装标注清楚时，按标注容量记录参考份量。包装容量不明确时，按饮料类别、杯型或常见规格粗估，并保留不确定性和克重区间。实际摄入沿用 1、½、¼ 份调整。标注 888 ml 的普通雪碧可以按 888 ml 估算，即使照片显示已经喝过一部分。

`visionRequest.ts`、`portionExamples.ts` 和 `beverageEvidence.ts` 已统一采用参考容量。识别请求使用 `food-portion-v8`。本地校验核对参考容量与候选克重，并区分清晰包装容量和粗估容量。模型通过现有 `portion.basis` 提供容量、标签原值及单位，JSON Schema 和 SQLite v10 沿用现状。

<a id="report-auditremediation1fix3-标签与零热量"></a>
### 标签与零热量

`beverageEvidence.ts` 和 `portionValidation.ts` 用参考容量换算每 100 ml 或每份的标签值。整瓶标签直接作为瓶装参考份量的总值。校验对比可解析的标签热量和宏量营养，与标签口径冲突的候选保留识别证据并排除营养入账。例如 200 ml 饮料若每 100 ml 为 52 kcal 和 13 g 碳水，总量应为 104 kcal 和 26 g 碳水，模型重复写入错误的换算总值也无法通过。标签仍由模型读图并以现有自由文本字段提供，可校验范围取决于原值和单位是否可解析。

品牌水规则识别“百岁山天然矿泉水550ml”和带容量后缀的纯净水。回归覆盖普通含糖、无糖零热量、无糖非零热量与否定表达。使用合成响应走生产队列、临时 SQLite 和汇总逻辑，验证瓶装雪碧及零热量水进入 `food_items`、首页和饮食页，½ 份调整在本地生效。

<a id="report-auditremediation1fix3-apk-版本校验"></a>
### APK 版本校验

`verify-android-apk.cjs` 从当前源码树的 `package.json` 读取预期 `version` 与 `androidVersionCode`，同时核对 APK Manifest 的两个字段。合成 Manifest 回归分别覆盖字段缺失和错误。命令参数沿用现有形式。实际构建后仍需从对应源码树运行校验并另行验签，内嵌 Git SHA 是构建声明。

<a id="report-auditremediation1fix3-验证"></a>
### 验证

现场 HEAD 为 `272a59455f8355f12e3102b0b954727389e25229`。费用确认防重放、重拍竞态与独立内测包隔离的既有回归纳入全量验证。

- `npm run verify` 退出码为 0。Node 605 项通过，2 个专用 fixture 由外层用例在子进程运行。UI 33 套、315 项通过。架构、密钥扫描及生产 Metro 包审计通过。
- `git diff --check` 通过，暂存区为空。
- 本轮使用合成响应、临时数据库及合成 Manifest。真实照片的 DeepSeek 识别和 Android APK 验收待后续评审安排。

---

<a id="report-auditremediation1finalcloseout"></a>
## AUDIT-REMEDIATION-1 最终收口报告

<a id="report-auditremediation1finalcloseout-audit-remediation-1-最终收口报告"></a>

日期：2026-11-09

项目基线：`272a59455f8355f12e3102b0b954727389e25229`

最终分支：`master`

最终 HEAD：`3f80c633b8f3bf7a88b596a21c03b4fa5825ea8a`

本轮按 FIX-3 FINAL 指定范围完成九项定向复核。九项均通过，随后分组提交整改代码、Android 构建隔离与 APK 校验，以及下一测试版本号。本轮未构建或安装 APK。

<a id="report-auditremediation1finalcloseout-一-九项定向复核"></a>
### 一、九项定向复核

| # | 结果 | 复核证据 |
|---|---|---|
| 1 | 通过 | 直接调用 `parseFoodRecognition` 与 `estimateRecognizedMeal`，输入「雪碧（含糖）」、包装 888 ml、可见液面在中部且非满瓶；结果仍进入 `food_items`，参考份量 888 g，热量 355.2 kcal，并说明可按实际饮用量调整。生产实现见 `src/domain/recognition/beverageEvidence.ts:14`、`src/domain/recognition/portionValidation.ts:113`；相关回归见 `health-ai-app/__tests__/portion-estimation.test.ts:55`、`:91`。 |
| 2 | 通过 | 未提供包装容量的果味饮料按约 230 g 估算，保留约 184–276 g 的份量区间并标记参考容量为粗估；对应 `health-ai-app/__tests__/portion-estimation.test.ts:66`。 |
| 3 | 通过 | 200 ml 饮料的标签为每 100 ml 52 kcal、碳水 13 g 时，解析与校验接受换算后的约 104 kcal、26 g 碳水；同时覆盖每份和整瓶口径，见 `health-ai-app/__tests__/portion-estimation.test.ts:60`。 |
| 4 | 通过 | 「百岁山天然矿泉水550ml」作为饮用水类别按 0 kcal 入账，见 `health-ai-app/__tests__/portion-estimation.test.ts:79`。饮料 Mock Fixture 还验证水与雪碧进入 SQLite、首页汇总和饮食页，见 `:91`。 |
| 5 | 通过 | 含糖与无糖雪碧采用不同依据和营养值。另以相同的 888 ml 容量直接调用生产解析器与校验器：含糖为 355.2 kcal、无糖且标签标明 0 kcal 为 0 kcal。测试和实现见 `health-ai-app/__tests__/portion-estimation.test.ts:30`、`:55` 及 `src/domain/recognition/beverageEvidence.ts:4`。 |
| 6 | 通过 | 完整验证套件中的水饺数量与重量、白饭参考营养、白饭/鸡蛋/蔬菜餐食及混合菜营养校验均通过，见 `health-ai-app/__tests__/portion-estimation.test.ts:187`、`:237`、`:247`、`:281`。 |
| 7 | 通过 | APK 校验函数对错误或缺失的 `versionName`、`versionCode` 均拒绝；使用生成的 Manifest Fixture 分别覆盖 preview 与 single-request，见 `health-ai-app/__tests__/native-test-build.test.ts:71`、`scripts/verify-android-apk.cjs:7`、`:19`。这是校验函数测试，不代表已校验真实 APK。 |
| 8 | 通过 | 费用确认重放测试用临时 SQLite、暂停的 Mock Fetch 和真实授权/队列函数，覆盖 HTTP 500、成功、delivery_uncertain、请求期间重放、重启恢复及新的显式确认，见 `health-ai-app/__tests__/single-request-mode.test.ts:123`、`:134`、`:180`。单次模式失败后无自动第二次请求；重新明确授权才允许下一次。生产模式三次重试策略的回归也通过。这里的额度是每次任务授权额度，不是全局四次熔断。 |
| 9 | 通过 | 重新拍摄并发测试使用真实临时 SQLite、暂停的文件摘要校验，分别验证保留先提交和冷启动恢复先提交；核对记录状态、原照片及缩略图，并重复执行保留与恢复操作，见 `health-ai-app/__tests__/retake-recovery.test.ts:35`、`:59`、`:75`。 |

<a id="report-auditremediation1finalcloseout-二-git-收口"></a>
### 二、Git 收口

开始收口时现场 HEAD 与指定基线一致：`272a59455f8355f12e3102b0b954727389e25229`，当前分支为 `master`。提交按职责拆分如下：

1. `f4ad72b456c1879762785806fb74b6335b59de69` — `Fix meal recognition remediation`：业务整改、授权防重放、重拍恢复、饮料营养估算及相关回归测试。
2. `1181f77e4303848339133da251a44a8785ce8419` — `Isolate Android test builds and verify APK metadata`：构建 Profile、包名/存储/传输隔离、APK 校验器及相关测试。
3. `3f80c633b8f3bf7a88b596a21c03b4fa5825ea8a` — `Prepare isolated test version 0.3.12`：版本文件单独更新。

三个提交均未包含整改报告、历史报告或其他未跟踪资料。提交后没有已跟踪的工作区或暂存区差异。开始收口时的 49 个未跟踪路径（包括历史报告和 assets）全部保留、未暂存；本报告在提交后新建，因此当前未跟踪路径总数为 50。未执行 reset、clean、stash 或远程推送。

<a id="report-auditremediation1finalcloseout-三-版本与下一隔离测试包"></a>
### 三、版本与下一隔离测试包

- 当前版本：`0.3.12`，Android `versionCode=28`。`package.json` 与 lockfile 根版本一致；Expo 配置和 APK 校验器从同一版本来源读取。
- 普通/正式包身份保持 `com.aihealth.mvp`。
- `single-request` Profile 使用精确包名 `com.aihealth.mvp.single`，编译期单次请求开关为 `true`，授权额度为每个任务一次。
- `preview` 仍使用 `com.aihealth.mvp`，单次请求开关为 `false`，保留生产重试策略。
- `development`、`preview`、`single-request`、`native-test` 的 `APP_VARIANT` 与 EAS Profile 必须匹配；`native-test` 仍使用隔离身份并禁止真实网络。
- SQLite 迁移最高版本仍是 v10；本轮没有增加迁移。
- APK 校验器以当前源码中的版本、版本码为期望值，检查 Manifest、包名、ABI、开关及内嵌构建元数据。内嵌 Git SHA 只是 APK 自述值，不能单独证明构建源码来源；签名证书仍需在实际构建后另行验签。

<a id="report-auditremediation1finalcloseout-四-自动化验证"></a>
### 四、自动化验证

最终版本提交后执行：

- `npm run verify`：通过。包含 typecheck、lint、架构审计、Node 测试、UI 测试、密钥扫描及生产 Bundle 审计。
- Node 测试：607 项，605 通过、0 失败、2 项按套件既定条件跳过。
- UI 测试：33 个套件、315 项通过。
- lint：0 错误；有 1 条未使用变量 warning，位于 `__tests__/ui/records-injection.test.tsx:2`。
- 密钥扫描：扫描 430 个文件，未发现疑似真实 DeepSeek Key。没有读取 Key。
- 生产 Bundle 审计：通过；输出仅为审计使用的临时 Bundle。
- `git diff --check`：通过。

<a id="report-auditremediation1finalcloseout-五-尚待验收"></a>
### 五、尚待验收

本轮没有真实 Android APK，因此包名、SecureStore、SQLite、照片目录隔离及最终 Manifest/ABI 还需在批准构建后通过 APK 检查和 Android 真机验收。真实设备上的照片、营养统计和安装隔离尚未验证。未调用真实 DeepSeek；模型对真实饮料图片的识别质量仍待批准后使用真实样例验收。

下一隔离测试版本代码已准备为 `0.3.12 / vc28`。本轮未构建或安装 APK，等待人工批准后再构建。

---

<a id="report-independentcodereviewlatest"></a>
## 轻食记 AI 健康管理 App — 独立代码审计报告（LATEST）

<a id="report-independentcodereviewlatest-轻食记-ai-健康管理-app-独立代码审计报告-latest"></a>

- 审计日期：2026-11-09（Asia/Shanghai）
- 审计对象：`/Users/initial512/Desktop/AI健康APP`（应用目录 `health-ai-app/`）
- 技术栈：React Native 0.88.1 / Expo SDK 58 / TypeScript / SQLite（expo-sqlite）/ DeepSeek BYOK / expo-secure-store / Android 优先
- 审计性质：独立、只读审计。**未修改任何生产源码、未修改 package.json 或锁文件、未执行数据库迁移、未读取或打印真实 API Key、未调用真实 DeepSeek、未构建或安装 APK、未修改用户 SQLite、未执行 git reset/clean/stash、未创建提交、未推送远程。**
- 依据：以当前实际源码、Git Diff、静态配置与只读测试为准，不采信历史报告中的结论。历史报告只作为对照。

---

<a id="report-independentcodereviewlatest-1-审查基线"></a>
### 1. 审查基线

<a id="report-independentcodereviewlatest-1-1-git-与版本"></a>
#### 1.1 Git 与版本

| 项目 | 实际值 |
|---|---|
| 当前分支 | `master` |
| 当前 HEAD | `d5737978cf131a597d3f799f7e4f2f70a022fcc4` |
| HEAD 提交时间 | 2026-11-09 21:54:51 +0800 |
| 应用版本 | `0.3.15` / `androidVersionCode: 31` |
| SQLite 最高迁移版本 | `10`（`src/infrastructure/persistence/migrations.ts`，MIGRATIONS 最后一项 version: 10） |
| 工作区已跟踪修改 | 1 个文件（`src/features/meals/MealResultScreen.tsx`，仅字重与删除一行免责声明样式，无逻辑变化） |
| 未跟踪文件 | 69 个文件（主要是 `docs/reports/*` 历史报告与 `health-ai-app/artifacts/*` 构建日志/APK） |

<a id="report-independentcodereviewlatest-1-2-基线-668589a-与-0-3-10-之后的提交"></a>
#### 1.2 基线 `668589a` 与 0.3.10 之后的提交

`668589a`（`chore(release): bump version to 0.3.10 (versionCode 26)`）存在，是 HEAD 的祖先。`git log 668589a..HEAD` 共 9 个提交：

| 提交 | 说明 | 是否实际存在 |
|---|---|---|
| `c756600` | feat(ai): add internal single-request test mode | 存在 |
| `5780646` | fix(ai): require explicit cost consent before recognition requests | 存在 |
| `ad855e4` | chore(release): bump version to 0.3.11 (versionCode 27) | 存在 |
| `272a594` | fix(build): keep single-request APK arm64-only | 存在 |
| `f4ad72b` | Fix meal recognition remediation | 存在 |
| `1181f77` | Isolate Android test builds and verify APK metadata | 存在 |
| `3f80c63` | Prepare isolated test version 0.3.12 | 存在 |
| `c58708a` | Fix Android build metadata injection in EAS local builds | 存在 |
| `d573797` | Unify photo recognition and enable direct requests | 存在（当前 HEAD） |

> 注：任务描述中提到的 “0.3.10 之后” 的 4 个关键提交（`c756600`、`5780646`、`ad855e4`、`272a594`）均存在，但当前 HEAD 已在其之后继续前进了 5 个提交（0.3.12 → 0.3.15）。本次以 HEAD 为准。

<a id="report-independentcodereviewlatest-1-3-变更规模"></a>
#### 1.3 变更规模

`git diff --stat 668589a..HEAD`：

- 70 个文件变更，`+2358 / -466`
- 新增文件 10 个：`app-storage-isolation.test.tsx`、`backfill-consent-gate.test.ts`、`single-request-mode.test.ts`、`plugins/androidBuildProfile.cjs`、`plugins/withAndroidBuildMetadata.cjs`、`scripts/verify-android-apk.cjs`、`application/recognitionConsentIntent.ts`、`domain/recognition/beverageEvidence.ts`、`features/meals/consentCopy.ts`、`features/meals/useRecognitionConsent.ts`
- 修改文件 60 个，删除文件 0 个

<a id="report-independentcodereviewlatest-1-4-历史数据库与隔离基线"></a>
#### 1.4 历史数据库与隔离基线

- 数据库名：正式版 `health_data.sqlite`；单次请求内测版 `health_data_single.sqlite`（`src/infrastructure/persistence/expoSqlite.ts:23`）。
- 包名：正式版 `com.aihealth.mvp`（`app.json`）；单次请求内测版 `com.aihealth.mvp.single`（`app.config.cjs` + `config/featureFlags.ts:24`）。
- SecureStore Key 前缀：单次版为 `single.`（`src/infrastructure/secrets/expoSecureStorage.ts:12`）。
- 照片：写入应用私有目录，按包名天然隔离；`allowBackup: false`（`app.json` 与单次版 app.config 覆写）。

---

<a id="report-independentcodereviewlatest-2-总体评级"></a>
### 2. 总体评级

<a id="report-independentcodereviewlatest-fail"></a>
## FAIL

判定依据（不是为现有代码找通过理由）：

1. **P0 级规则（逐次 AI 请求授权弹窗）在可达 UI 上已经达成 0 次**：首次拍照、相册、重新识别、追加照片、局部纠正、失败重试、补记、重启/网络恢复均不再弹出逐次费用确认窗口。这一点必须如实肯定。
2. 但存在**严重功能缺陷**：单张照片的「不对？补充说明」文本被静默丢弃，用户纠正无效且无提示（P1-01）。
3. 存在**自动识别可靠性缺陷**：当另一张照片正在识别时发起新的拍照/追加，新任务不会被授权也不会被领取，自动识别静默失效，且自动唤醒被设计为 `localOnly`，不会补发（P1-02）。
4. 存在**数据完整性风险**：追加照片的识别结果会全量自动并入本餐，没有去重保护，同一盘菜换角度重拍会重复计入热量（P1-03）。
5. **整体授权机制不成立**：只有 `job_cost_consents` + 一次性的 Key 测试同意书；没有预算/额度、自动重试上限、显式暂停 AI、显式撤销整体授权的持久化机制，逐任务授权由 `jobRunner` 代码自动授予（P0-01）。
6. **最新 APK 与 HEAD 源码不一致且无法证明一致**：`0.3.15-vc31` APK 内嵌 `gitSha=c58708a…`，HEAD 为 `d573797…`，且 APK 文件时间早于 HEAD 提交时间（P1-04）。正式包最新仍是 0.3.10。

因此当前代码**不具备“可以直接发布”的条件**，应评为 FAIL。

---

<a id="report-independentcodereviewlatest-3-问题清单-p0-p1-p2-p3"></a>
### 3. 问题清单（P0 / P1 / P2 / P3）

> 行号均基于当前工作区（HEAD `d573797` + 仅 `MealResultScreen.tsx` 样式修改）。

<a id="report-independentcodereviewlatest-p0-01-p0-架构-整体-ai-使用授权缺失-逐任务费用授权被代码自动授予"></a>
#### P0-01（P0，架构）整体 AI 使用授权缺失，逐任务费用授权被代码自动授予

- **文件 / 行号**
  - `health-ai-app/src/application/jobRunner.ts:128-135`（target 运行时直接 `authorizeJobs(..., 'manual', 1)`）
  - `health-ai-app/src/infrastructure/persistence/mealRepository.ts:191-211`（`authorizeJobs`）、`:213-222`（`grantJobConsent`）
  - `health-ai-app/src/features/me/AiKeyScreen.tsx:124-183`（只有 Key 测试/重测/删除/解除暂停）
  - `health-ai-app/src/features/me/SettingsScreen.tsx`（设置行只有 aiKey/health/privacy/internal + 清除数据）
- **触发条件**：任意一次拍照、相册、追加、重新识别、补记，在 Key 已验证时。
- **实际影响**：
  - 用户从未在设置页做过独立的“整体 AI 使用授权”，也没有费用预算/额度、自动重试次数上限、“暂停 AI”开关或“撤销整体授权”操作。
  - 唯一的显式同意来自 Key 测试确认框（“测试这个 Key？”），其中说明“Key 验证后，主动选图、拍照或点击识别将发送照片，可能产生费用”。这是隐式的整体同意，但不是可配置、可撤销、可限额的授权机制。
  - 逐任务授权由 `authorizeJobs` 在队列内部自动写入 `job_cost_consents`，UI 不展示、不确认。费用保护退化为“Key 已验证 + 每次最多 1 次请求”。
- **代码证据**

  ```ts
  // jobRunner.ts:128-135
  if (opts.targetJobId) {
    const authorized = await withKeyGate(async () => {
      if (await deps.keys.verifiedInstance() !== instance) return false;
      await authorizeJobs(deps.db, [opts.targetJobId!], instance, deps.now(), 'manual', 1);
      return true;
    });
    if (!authorized) return { ...s, stopReason: 'key_paused' };
  }
  ```

- **完整调用链**：
  `MealResultScreen.doRetry / PhotoCapture.reviewPhoto` → `MealRoute.start` / `usePhotoCapture.save` → `runQueue(deps,'manual',jobId)` → `runPendingJobs({targetJobId})` → `doRun` → `authorizeJobs(...,1)` → `grantJobConsent` → `claimNextJob` → `reserveRequest` → `callDeepSeekChat`
- **修复建议**：新增独立的持久化“整体 AI 使用授权”记录（例如 `app_settings.ai_usage_consent_v1`，含授权时间、Key 实例、费用说明版本、预算/额度、自动重试上限、暂停/撤销状态）。识别前检查整体授权；未授权时以非弹窗方式提示“前往设置完成 AI 授权”，照片仍保存本地。保留单任务 consent 作为内部请求预算，不再把它当作授权来源。
- **回归验证方法**：设置页可开启/暂停/撤销整体授权；撤销后所有识别入口 0 次真实请求；设置预算上限后超额任务不发送；未授权时照片保存成功且进度页只显示“去设置”；已授权时自动识别不出现任何费用弹窗。
- **双验证结论**：验证员 A、B 均确认存在（A/B 均评为 major）。

---

<a id="report-independentcodereviewlatest-p1-01-p1-功能-单张照片的-不对-补充说明-文本被静默丢弃"></a>
#### P1-01（P1，功能）单张照片的「不对？补充说明」文本被静默丢弃

- **文件 / 行号**
  - `health-ai-app/src/app/screens/MealRoute.tsx:64-80`（`start()`，`:72-74` 调用 `queueMealCorrection`）
  - `health-ai-app/src/app/screens/MealRoute.tsx:183-184`（`onCorrect` → `start(description, targetPhotoId)`）
  - `health-ai-app/src/infrastructure/persistence/mealRepository.ts:225-261`（`:251-252` 仅 `!i.rerecognize` 写 `user_description`；`:253-256` 插入任务时不写 `result_json/task_description`）
  - `health-ai-app/src/application/jobRunner.ts:143-144`、`:183`（普通任务取 `m.user_description`）
  - `health-ai-app/src/infrastructure/deepseek/visionRequest.ts:87-89`（仅 `userDescription` 非空才拼“用户补充线索”）
- **触发条件**：一餐只有 1 张照片；在餐食详情点「不对？补充说明」，输入文字后点「重新识别」。
- **实际影响**：
  - 单照片分支中，因为 `rerecognize: true`，`meals.user_description` 不会更新；新建的 `ai_jobs` 也没有 `result_json.task_description`。
  - `claimNextJob` 读到的是旧的 `m.user_description`（通常为 null），`buildVisionRequestBody` 因此不会把用户补充说明拼入 prompt。
  - 用户看到“重新识别”成功、结果页刷新，但识别结果实际上完全没有使用用户输入，且没有任何错误提示；如果旧 `user_description` 为空，输入内容甚至会从界面消失。
  - 多照片分支（`photos.length > 1`）走 `replace_photo:v1:correction`，说明会写入 `result_json.task_description`，行为正确；只有单照片路径坏掉。
- **代码证据**

  ```ts
  // mealRepository.ts:249-257（单照片分支）
  const meal = { photo_id: photos[0]!.id };
  if (!i.rerecognize) await txn.runAsync('UPDATE meals SET user_description=?,updated_at=? WHERE id=? AND deleted_at IS NULL',
    [description, i.now, i.mealId]);
  await txn.runAsync(
    `INSERT INTO ai_jobs (id,idempotency_key,kind,meal_id,photo_id,state,attempts,next_attempt_at,prompt_version,created_at,updated_at)
     VALUES (?,?,'recognize_photo',?,?,'queued',0,?,?,?,?)`,
    [i.jobId, `recognize_photo:${meal.photo_id}:${i.promptVersion}:${i.jobId}`, i.mealId, meal.photo_id, i.now, i.promptVersion, i.now, i.now]);
  if (i.keyInstanceId) await grantJobConsent(txn, i.jobId, i.keyInstanceId, i.now, 'manual');
  ```

- **完整调用链**：
  `MealResultScreen.doCorrect()`（`:239-248`）→ `MealRoute.onCorrect`（`:184`）→ `start(description, targetPhotoId)` → `queueMealCorrection({description, rerecognize:true, keyInstanceId:''})` → 单照片分支不写说明 → `runQueue(target)` → `claimNextJob` 取 `m.user_description` → `buildVisionRequestBody` 无补充线索 → DeepSeek 请求不含用户纠正。
- **修复建议**：在单照片且 `description` 非空时也写入 `meals.user_description`（或把说明写入 `ai_jobs.result_json.task_description` 并让 `claimNextJob` 对这些任务读取），并保证 `rerecognize` 只表示“无说明也允许重识别”，不再抑制说明落库。同时补一条单照片 UI 纠正的集成测试，断言发送的请求体包含“用户补充线索”。
- **回归验证方法**：单照片餐食输入“这是一碗螺蛳粉”→ 断言 DeepSeek mock 收到的 prompt 含该文本；详情页 `user_description` 或任务 `task_description` 已持久化；失败后旧结果保留；多照片路径行为不回归。
- **双验证结论**：验证员 A、B 均确认存在（均 major）。

---

<a id="report-independentcodereviewlatest-p1-02-p1-可靠性-另一轮队列运行期间-新的定向识别任务被丢弃"></a>
#### P1-02（P1，可靠性）另一轮队列运行期间，新的定向识别任务被丢弃

- **文件 / 行号**
  - `health-ai-app/src/application/jobRunner.ts:80`（`if (activeRun) { if (!opts.targetJobId) rerunRequested = true; return activeRun; }`）
  - `health-ai-app/src/app/useJobQueue.ts:43`（`runPendingJobs(d, { targetJobId: jobId, localOnly: !jobId, ... })`）
  - `health-ai-app/src/app/useJobQueue.ts:74-78`（只写 `operations[jobId]`，无补跑）
  - `health-ai-app/src/app/usePhotoCapture.ts:151-156`、`:112`（拍照/追加后 `void runQueue(deps,'manual', jobId)`）
- **触发条件**：照片 A 的定向识别仍在进行（`activeRun` 非空）时，用户拍摄/选择照片 B，或对另一餐发起重新识别/追加。
- **实际影响**：
  - `runPendingJobs` 在 `activeRun` 存在时直接返回旧的 Promise；由于 `opts.targetJobId` 存在，它**不会**设置 `rerunRequested`，也不会为本轮执行 `authorizeJobs`/`claimNextJob`。
  - 照片 B 的任务保持 `queued` 且没有 `job_cost_consents`；`useJobQueue` 只把 `operations[B]` 写成 A 的结束原因。
  - 自动触发（启动、前台恢复、网络恢复、due_check）全部以 `localOnly: true` 运行（`useJobQueue.ts:43`），只做本地恢复，不会补发 B。
  - 结果：B 的自动识别静默失效，进度页显示“照片已保存，等待你启动识别”，只能用户手动点“重试识别”。这直接违反“已整体授权后自动发起识别”的目标流程。
- **代码证据**

  ```ts
  // jobRunner.ts:80
  if (activeRun) { if (!opts.targetJobId) rerunRequested = true; return activeRun; }
  ```

  ```ts
  // useJobQueue.ts:43（自动触发 localOnly，定向触发 targetJobId）
  const result = await runPendingJobs(d, { trigger, targetJobId: jobId, localOnly: !jobId, ... });
  ```

- **完整调用链**：
  照片 A 的 `runQueue(A)` 使 `activeRun` 非空 → 用户拍 B → `reviewPhoto` → `save` → `runQueue(B)` → `runPendingJobs({targetJobId:B})` 命中 `activeRun` 分支 → 返回 A 的结果 → B 未被授权、未被领取 → A 结束后无重跑 → B 停留在 queued。
- **修复建议**：把“目标任务”加入待运行集合，而不是直接复用 `activeRun`；可在 `runPendingJobs` 中为 `targetJobId` 维护排队队列，当前轮结束后串行处理；或在 `useJobQueue` 的 `finally` 中检查本次目标是否仍 `queued` 且无授权，若是则重新触发一次 `runQueue(target)`。必须避免重复请求（同一 job 只运行一次）。
- **回归验证方法**：用 Mock Fetch 让 A 的响应延迟，期间触发 B；断言 B 也被 `authorizeJobs` 并只发送 1 次；A、B 各自只产生 1 条餐食/1 次请求；快速连拍 3 张时 3 张全部完成。
- **双验证结论**：验证员 A、B 均确认存在（均 major）。

---

<a id="report-independentcodereviewlatest-p1-03-p1-数据完整性-追加照片自动并入全部候选-存在同一份食物重复累计"></a>
#### P1-03（P1，数据完整性）追加照片自动并入全部候选，存在同一份食物重复累计

- **文件 / 行号**
  - `health-ai-app/src/application/jobRunner.ts:352`（`completeJob(..., autoApply: !!opts.targetJobId)`）
  - `health-ai-app/src/infrastructure/persistence/mealRepository.ts:455-459`（`isAppend && hasNutrition && i.autoApply` → `applyAppend(..., 全部 indices)`）
  - `health-ai-app/src/infrastructure/persistence/appendPhotoRepository.ts:70-106`（`applyAppend` 复制旧食物后插入新候选，无名称/视觉去重）
  - `health-ai-app/src/features/meals/MealResultScreen.tsx:440-454`（仍保留“待确认新增食物”手动勾选 UI）
  - `health-ai-app/src/application/startupQueries.ts:20-22`（启动时 `acceptAllPendingAppends` 再次自动并入）
- **触发条件**：用户对已有餐食追加一张照片，而该照片仍包含此前已记录的同一盘食物（换角度补拍、餐盘未变）。
- **实际影响**：
  - 追加任务的识别只看到“这一张新照片”，DeepSeek 无法知道其他照片已有食物；`applyAppend` 会复制本餐全部旧食物，再把新照片的全部候选都插入新的 revision。
  - 结果是同名同份食物被累计两次，热量、蛋白质、脂肪、碳水都会翻倍；首页/饮食页统计随之偏高。
  - 详情页仍保留“待确认新增食物 / 只勾选这餐还未记录的食物 / 同一盘换角度拍摄可能重复计入”的手动确认 UI，但当前定向追加任务走 `autoApply`，这条提示实际上没有机会出现，形成“自动并入”和“手动确认”两套并存语义。
- **代码证据**

  ```ts
  // mealRepository.ts:455-459
  if (isAppend && hasNutrition && i.autoApply) {
    await applyAppend(txn, row.meal_id, i.jobId, recognition.value.food_items.map((_, index) => index), i.now);
    outcome = 'committed';
    return;
  }
  ```

- **完整调用链**：
  `MealResultScreen.onAppend` → `usePhotoCapture.pick` → `acceptPhoto` → `reviewPhoto` → `save` → `appendMealPhoto` → `runQueue(deps,'manual',appendJobId)` → `doRun(target)` → `claimNextJob` → `processJob` → `completeJob(autoApply:true)` → `applyAppend(全部 indices)`。
- **修复建议**：二选一，并明确产品语义：
  1. 追加识别结果**不自动并入全部候选**，回到“待确认新增食物”让用户勾选（最安全，但增加一次交互）；
  2. 自动并入前做**保守去重**：只对“名称 + 视觉证据 + 份量”高度一致且来源照片不同的候选提示/排除，绝不只按名称无条件去重；对无法判断的候选默认不并入。
  同时移除“启动时无条件 `acceptAllPendingAppends`”或改为仅在用户明确确认后执行，避免重启后绕过用户审核。
- **回归验证方法**：同一盘菜两张照片追加 → 断言只计一次；不同菜追加 → 两菜都计入；重启后待确认结果不会被无提示并入；`food_items` 快照的 `intake_ratio` 与总热量正确。
- **双验证结论**：验证员 A、B 均确认存在（均 major）。

---

<a id="report-independentcodereviewlatest-p1-04-p1-发布-可追溯性-最新的-0-3-15-apk-不是由当前-head-构建-内嵌-git-sha-与-head-不一致"></a>
#### P1-04（P1，发布/可追溯性）最新的 0.3.15 APK 不是由当前 HEAD 构建，内嵌 Git SHA 与 HEAD 不一致

- **文件 / 行号**
  - `health-ai-app/package.json`（version `0.3.15` / `androidVersionCode: 31`）
  - `health-ai-app/artifacts/轻食记-0.3.15-vc31-single-request-arm64.apk`（文件时间 2026-11-09 21:52:51）
  - 该 APK 的 `AndroidManifest.xml`：`com.aihealth.build.gitSha = c58708a95453b8b5ee07e1f92bd8dcb80041ce5b`
  - `health-ai-app/plugins/androidBuildProfile.cjs:23-43`（`resolveBuildGitSha` 只校验 EAS 变量与当前 HEAD 一致）
  - `health-ai-app/scripts/verify-android-apk.cjs:7-39`（校验器只校验“声明的 SHA”与外部传入值一致，不证明源码来源）
- **触发条件**：把 `artifacts/` 中最新 APK 当作 HEAD `d573797` 的产物分发或验收。
- **实际影响**：
  - HEAD 提交时间为 21:54:51，APK 生成时间为 21:52:51；APK 内嵌 SHA 指向上一个提交 `c58708a`。
  - 说明该 APK 是在工作区带有未提交修改（后来成为 `d573797`）时构建的，构建元数据声明的提交并不包含它实际使用的源码状态。
  - `verify:apk` 只能证明“APK 自己声明了 c58708a”，不能证明“c58708a 就是构建源码”。当前没有 0.3.15/HEAD 的干净提交构建产物。
  - 正式包（`com.aihealth.mvp`）最新仍是 0.3.10 / vc26（见 0.3.14 报告与 artifacts），也没有与 0.3.13–0.3.15 对应的正式包。
- **代码/事实证据**：
  - `git log -1 --format=%H` → `d5737978cf131a597d3f799f7e4f2f70a022fcc4`
  - `stat` APK mtime → `2026-11-09 21:52:51`
  - `apkanalyzer manifest print` → `versionCode=31`、`versionName=0.3.15`、`package=com.aihealth.mvp.single`、`com.aihealth.build.gitSha=c58708a95453b8b5ee07e1f92bd8dcb80041ce5b`、`allowBackup=false`
- **完整链路**：本地工作区（脏）→ EAS Local Build 读取当时的 `EAS_BUILD_GIT_COMMIT_HASH=c58708a` → 构建 → 21:52 产出 APK → 21:54 才提交 `d573797`（包含 0.3.15 版本号与识别改动）。
- **修复建议**：从**干净 HEAD**（无未提交修改）重新构建；构建前确认 `EAS_BUILD_GIT_COMMIT_HASH` 等于 HEAD；构建后用 `verify:apk` 校验并用 `git status --porcelain` 证明工作区干净；更新 `ANDROID_APK_INDEX.md`，登记 0.3.13–0.3.15 产物并标注旧 APK 不可用。
- **回归验证方法**：干净树构建 → APK 内 SHA 等于 HEAD → `npm run verify:apk -- single-request <HEAD-SHA> <apk>` PASS → 版本/包名/ABI/allowBackup 正确 → 产物索引与 artifacts 一一对应。
- **双验证结论**：验证员 A、B 均确认事实（均评为 minor；本报告将其列为发布阻断，因为审计要求回答“最新源码与实际 APK 是否一致”）。

---

<a id="report-independentcodereviewlatest-p2-01-p2-产品一致性-生产文案承诺-最多自动重试-2-次-实际所有-ui-识别只允许-1-次"></a>
#### P2-01（P2，产品一致性）生产文案承诺“最多自动重试 2 次”，实际所有 UI 识别只允许 1 次

- **文件 / 行号**
  - `health-ai-app/src/application/jobRunner.ts:137`（`const singleRequest = !!opts.targetJobId || isSingleRequestTestMode() || opts.singleRequest === true;`）
  - `health-ai-app/src/application/jobRunner.ts:131`（`authorizeJobs(..., 1)`）
  - `health-ai-app/src/application/jobRunner.ts:186`（`decideAfterFailure(..., singleRequest ? 1 : MAX_ATTEMPTS)`）
  - `health-ai-app/src/domain/jobs/jobPolicy.ts:33`（`MAX_ATTEMPTS = 3`）
  - `health-ai-app/src/features/meals/consentCopy.ts:8/19/31/38`（生产文案仍写“最多自动重试 2 次/两次”）
- **触发条件**：生产构建中任意一次 UI 识别失败（网络、429、500、超时）。
- **实际影响**：
  - 所有 UI 入口（拍照、相册、追加、重新识别、重试、补记）都通过 `runQueue(deps,'manual', jobId)` 传入 `targetJobId`，因此 `singleRequest=true`。
  - 失败时 `maxAttempts=1`，第一次失败即 `failed_final`；同时 `reserveRequest` 在单次模式下把 `remaining_requests` 置 0，后续自动运行也不会重试。
  - 隐私页 `privacySendLine()` 仍告诉用户“识别最多自动重试两次”，与实际行为不符。虽然这一保守行为对费用更安全，但文档误导用户。
- **代码证据**

  ```ts
  // jobRunner.ts:137
  const singleRequest = !!opts.targetJobId || isSingleRequestTestMode() || opts.singleRequest === true;
  ```

- **修复建议**：二选一并统一：
  1. 如果产品确定“所有识别只发 1 次、失败手动重试”，修改 `consentCopy` / 隐私页文案，删除“自动重试 2 次”；
  2. 如果生产仍需要自动重试，则把 `singleRequest` 与 `targetJobId` 解耦，仅由构建期单次请求开关决定，并在授权额度中体现真实次数。
- **回归验证方法**：生产模式模拟 500 → 断言是否自动重试与文案一致；单次模式仍只发 1 次；隐私页文案与行为一致。
- **双验证结论**：验证员 A 评 minor、验证员 B 评 major（存在严重级别分歧），但均确认存在。本报告按“用户可见文案误导、无功能阻断”定为 P2。

---

<a id="report-independentcodereviewlatest-p2-02-p2-代码卫生-回归风险-旧版逐次费用确认弹窗与授权方法仍以死代码残留-且仍被测试覆盖"></a>
#### P2-02（P2，代码卫生/回归风险）旧版逐次费用确认弹窗与授权方法仍以死代码残留，且仍被测试覆盖

- **文件 / 行号**
  - `health-ai-app/src/features/meals/AppendRecognitionScreen.tsx:18`（`useRecognitionConsent`）、`:39`（“确认费用并识别”按钮 + `consent.open()`）、`:42-53`（`ConfirmDialog`）
  - `health-ai-app/src/features/meals/useRecognitionConsent.ts:1-21`
  - `health-ai-app/src/application/recognitionConsentIntent.ts:1-15`
  - `health-ai-app/src/application/mealAppend.ts:38-70`（`authorizeRetryJob` / `authorizeAppendJob` / `queueCorrection`）
  - `health-ai-app/__tests__/ui/meal-result-slot.test.tsx:693-696`（仍渲染 `AppendRecognitionScreen` 并点击“确认费用并识别”）
- **触发条件**：当前无路由渲染 `AppendRecognitionScreen`；仅测试直接渲染它。
- **实际影响**：
  - 可达 UI 不会出现该弹窗（因此不构成 P0），但代码中仍保留完整的逐次费用确认触发逻辑与授权入口，未来任何一次路由复用/复制粘贴都可能把旧流程带回。
  - 测试仍在验证旧弹窗，制造“该流程仍受支持”的错觉，也占用测试维护成本。
  - `mealAppend.ts` 的三个授权方法在 `src/` 内已无调用方（仅测试调用）。
- **修复建议**：删除 `AppendRecognitionScreen.tsx`、`useRecognitionConsent.ts`、`mealAppend.authorizeRetryJob/authorizeAppendJob/queueCorrection`（若确认无其他用途），把 `recognitionConsentIntent.ts` 重命名为更准确的“单击锁/一次性意图”或一并移除。同步删除/改写旧测试，改为验证统一全屏识别页。
- **回归验证方法**：`grep` 确认 `src/` 内无 `确认费用并识别`、无 `useRecognitionConsent`、无 `authorizeRetryJob/authorizeAppendJob/queueCorrection` 调用；所有识别 UI 测试只覆盖新流程。
- **双验证结论**：验证员 A、B 均确认存在（均 minor）。

---

<a id="report-independentcodereviewlatest-p3-01-p3-发布加固-发布-apk-含-systemalertwindow-等非必要权限-来自-expo-dev-client"></a>
#### P3-01（P3，发布加固）发布 APK 含 `SYSTEM_ALERT_WINDOW` 等非必要权限（来自 expo-dev-client）

- **文件 / 行号**
  - `health-ai-app/package.json`（`dependencies` 含 `expo-dev-client: ~58.0.18`）
  - `health-ai-app/app.json`（`plugins` 含 `expo-dev-client`；`blockedPermissions` 未包含 `SYSTEM_ALERT_WINDOW`）
  - `health-ai-app/artifacts/轻食记-0.3.15-vc31-single-request-arm64.apk` 实际权限：`SYSTEM_ALERT_WINDOW`、`VIBRATE`、`USE_BIOMETRIC`、`USE_FINGERPRINT`、`ACCESS_WIFI_STATE`、`ACCESS_NETWORK_STATE`
- **实际影响**：`SYSTEM_ALERT_WINDOW` 属于敏感悬浮窗权限，正式/内测发布包携带它会影响应用商店审核与用户信任；`expo-dev-client` 作为运行依赖也会增大包体并可能暴露开发菜单相关能力。
- **修复建议**：把 `expo-dev-client` 移到 `devDependencies`，或在生产/内测 profile 中去除其 plugin；在 `app.json` 的 `blockedPermissions` 中显式加入 `SYSTEM_ALERT_WINDOW`、`USE_BIOMETRIC`、`USE_FINGERPRINT`（若确实不需要），并重新构建校验。
- **回归验证方法**：用 `apkanalyzer manifest print` 检查权限列表；确认发布包不含 `SYSTEM_ALERT_WINDOW`；开发包仍保留调试能力。
- **双验证结论**：验证员 A、B 均确认存在（均 minor）。

---

<a id="report-independentcodereviewlatest-p3-02-p3-代码卫生-识别流程中的旧-ui-阶段与旧组件残留"></a>
#### P3-02（P3，代码卫生）识别流程中的旧 UI 阶段与旧组件残留

- **文件 / 行号**
  - `health-ai-app/src/features/meals/MealCameraScreen.tsx:108-116`（`stage === 'recognizing'` 的全屏识别 Modal）、`:131`（`stage === 'saved_no_key'` 的 `NoKeySheet`）
  - `health-ai-app/src/app/usePhotoCapture.ts:264-270`（`returnHomeFromRecognition` 依赖 `cameraStage === 'recognizing'`，但当前无代码写入 `'recognizing'`）
  - `health-ai-app/src/features/meals/MealResultScreen.tsx:555-563`（`recognitionSteps` 导出但已无调用方）
  - `health-ai-app/src/ui/qingshi/premium/StepProgress.tsx`（旧步骤进度条组件仍存在）
- **实际影响**：不影响当前运行，但会增加“存在多个识别页面”的误读风险；`returnHomeFromRecognition` 成为不可达逻辑，`NoKeySheet` 永远不显示。
- **修复建议**：删除不可达的 `'recognizing'` / `'saved_no_key'` 阶段及相关 UI，删除未使用的 `recognitionSteps`/`StepProgress`（或明确保留给其他页面）。
- **回归验证方法**：类型检查与 lint 无未使用告警；相机流程只保留 capture/review/saving；识别只走 `RecognitionProgressScreen`。
- **双验证结论**：由本次主审静态核实（两位验证员的候选 3 结论间接覆盖同区域）。

---

<a id="report-independentcodereviewlatest-4-ai-识别专项审计-逐条回答"></a>
### 4. AI 识别专项审计（逐条回答）

<a id="report-independentcodereviewlatest-4-1-是否还有逐次-ai-请求授权-diff-弹窗"></a>
#### 4.1 是否还有逐次 AI 请求授权 Diff 弹窗？

**可达 UI：0 个。**

- 首次拍照 / 相册：`usePhotoCapture.reviewPhoto`（`usePhotoCapture.ts:177-183`）直接 `save(1,false)`，不再等待费用确认；`MealCameraScreen` 的 review Sheet 在正常路径下会被同步的 `setCameraStage('saving')` 覆盖，不会停留。
- 重新识别：`MealResultScreen.doRetry`（`:232-238`）直接 `onRetry(createRecognitionConsentIntent(), photoId)`；`MealRoute.onRetry`（`:183`）消费一次性意图后 `start()`。
- 局部纠正：`doCorrect`（`:239-248`）直接 `onCorrect(...)`；`MealRoute.onCorrect`（`:184`）消费后 `start(description)`。
- 追加照片：`MealRoute` 的 `onAppend` → `usePhotoCapture.pick(source,'home',false,mealId)` → 保存后 `runQueue(deps,'manual',result.jobId)`（`usePhotoCapture.ts:112`）。
- 失败重试：进度页 `重试识别` → `MealRoute.start()` → `runQueue(target)`。
- 补记：`confirmBackfill` → `reviewPhoto` → `save` → `runQueue(target)`。
- App 重启/网络恢复：`useAppLifecycle` 只触发 `runQueue(deps, trigger)`（无 jobId）→ `useJobQueue` 以 `localOnly:true` 调用 → `jobRunner.runPendingJobs` 的 `localOnly` 分支只做 `recoverInterruptedJobs`，不发请求。

**但**：`AppendRecognitionScreen.tsx` 仍保留“确认费用并识别”+`ConfirmDialog`，它是死代码（无路由渲染），列为 P2-02，不构成 P0。

<a id="report-independentcodereviewlatest-4-2-所有识别入口是否统一"></a>
#### 4.2 所有识别入口是否统一？

**基本统一（PASS）**：拍照、相册、补记、追加、重新识别、失败重试都进入 `MealRoute`，由同一个 `RecognitionProgressScreen` 展示（`MealRoute.tsx:82-100`），完成后回到 `MealResultScreen`。

**但**：
- `MealCameraScreen.tsx:108-116` 仍有一套 `stage === 'recognizing'` 的全屏识别页（不可达，P3-02）。
- `AppendRecognitionScreen` 是旧的独立追加识别页（不可达，P2-02）。

<a id="report-independentcodereviewlatest-4-3-是否存在旧版识别-ui"></a>
#### 4.3 是否存在旧版识别 UI？

**存在，但均不可达**：`AppendRecognitionScreen`、`MealCameraScreen` 的 `recognizing` Modal、`NoKeySheet`（`saved_no_key`）、`StepProgress`/`recognitionSteps`。当前主流程只渲染 `RecognitionProgressScreen`。详见 P2-02、P3-02。

<a id="report-independentcodereviewlatest-4-4-是否存在重复加载动画和进度条"></a>
#### 4.4 是否存在重复加载动画和进度条？

- 主流程：只有 `RecognitionProgressScreen` 中的 `PulseDot`（`RecognitionProgressScreen.tsx:24`），没有步骤圆圈或步骤条。
- `MealResultScreen` 中原有的 `StepProgress` 已在 `d573797` 移除（diff 中删除）。
- 旧 `StepProgress` 组件与 `recognitionSteps()` 仍存在但已无识别流程调用（P3-02）。

<a id="report-independentcodereviewlatest-4-5-整体授权是否已经与单次任务授权分离"></a>
#### 4.5 整体授权是否已经与单次任务授权分离？

**没有（P0-01）。**

- 数据结构只有 `job_cost_consents`（每任务）与 `job_request_attempts`（每次请求）。
- 用户可见的显式同意只有 Key 测试确认框（`AiKeyScreen.tsx:161-171`），说明“Key 验证后主动选图/拍照/点击识别将发送照片，可能产生费用”。
- `authorizeJobs` 由 `jobRunner.doRun` 自动调用，`source` 固定为 `'manual'`，但没有任何用户交互。
- 没有整体授权记录、预算/额度、自动重试上限、暂停 AI 开关或撤销整体授权操作（暂停仅由 `auth/insufficient_balance/unverified` 错误触发；撤销只能删除 Key）。

<a id="report-independentcodereviewlatest-4-6-已整体授权的用户是否能够自动识别"></a>
#### 4.6 已整体授权的用户是否能够自动识别？

**部分可以。**

- 单张照片、无并发时：可以。`start()`/`save()` → `runQueue(target)` → `authorizeJobs` → `claimNextJob` → 发送，0 弹窗。
- 并发时：**不可以**（P1-02）。当另一张照片正在识别时，新任务被 `activeRun` 分支丢弃，且自动唤醒是 `localOnly`，不会补发。
- 离线拍照：不会立即授权（`doRun` 在 `authorizeJobs` 之前检查 `isOnline`），联网后也不会自动补发，需要用户手动“重试识别”。这不属于重复请求风险，但不符合“自动识别”的完整目标。

<a id="report-independentcodereviewlatest-4-7-未授权时是否能够安全阻止请求"></a>
#### 4.7 未授权时是否能够安全阻止请求？

**可以（PASS）。**

- 无 Key / Key 未验证：`doRun` 对 target 运行返回 `no_key`（`jobRunner.ts:118`），不会 `authorizeJobs`；`claimNextJob` 要求 `job_cost_consents.state='granted'` 且 `key_instance_id` 匹配（`mealRepository.ts:156-160`），因此不会发送。
- Key 暂停：`claimNextJob` 的 `NOT EXISTS (app_settings deepseek_key_paused_reason)` 阻止领取；`reserveRequest` 也再次检查。
- 照片仍会保存到本地（`submitPhoto`/`appendMealPhoto` 先落盘），进度页以非弹窗方式提示“去设置”。

<a id="report-independentcodereviewlatest-4-8-是否存在重复请求和重复入账风险"></a>
#### 4.8 是否存在重复请求和重复入账风险？

- **同一任务并发点击（PASS）**：`submissionLock`（`usePhotoCapture.ts:55`）、`inFlight` Map（`submitPhoto.ts:36-44`、`appendMealPhoto.ts:10-17`）、`starting` ref（`MealRoute.tsx:41`/`:65`）、`intent.consume()`（`MealResultScreen.doRetry/doCorrect`）、数据库 `UNIQUE(client_op_id)` 与 `UNIQUE(idempotency_key)` 共同防重。
- **同一任务重复发送（PASS）**：`claimNextJob` 的 `UPDATE ... WHERE state IN ('queued','retry_wait')` 且 `changes===1`；`reserveRequest` 原子扣减；`delivery_uncertain` 阻止自动重发。
- **不同任务并发（FAIL）**：P1-02，第二个任务被丢弃（不是重复发送，而是不发送）。
- **重复入账（风险）**：P1-03，追加照片自动全量并入可造成同一食物重复累计。
- **重启重复入账（PASS/UNVERIFIED）**：`UNIQUE(client_op_id)` 与 `recoverInterruptedJobs` 设计正确，单测覆盖；未在真机重启验证。

---

<a id="report-independentcodereviewlatest-5-功能回归矩阵"></a>
### 5. 功能回归矩阵

> PASS = 代码与只读测试共同支持；FAIL = 代码路径明确不满足；UNVERIFIED = 未执行真实环境验证。

| 功能 / 场景 | 结果 | 依据与说明 |
|---|---|---|
| 首次识别：0 个逐次授权弹窗 | PASS | 代码 0 弹窗；UI 测试断言无“同意并识别”（`ui/records-camera.test.tsx:163/267`） |
| 相册识别：0 弹窗 | PASS | 同上，`pick('library')` → `reviewPhoto` → `save` |
| 重新识别：0 弹窗 | PASS | `doRetry` 直接调用，无 `ConfirmDialog` |
| 追加照片：0 弹窗 | PASS | `onAppend` → 保存 → `runQueue(target)`；UI 测试断言无追加费用入口 |
| 局部纠正：0 弹窗 | PASS | `doCorrect` 直接调用 |
| 局部纠正：纠正文本生效 | **FAIL** | P1-01，单照片说明被丢弃 |
| 识别重试：0 弹窗 | PASS | 进度页“重试识别”直接 `start()` |
| 未整体授权：0 次真实请求 | PASS（但机制缺失） | 无 verified Key 时 `doRun` 返回 `no_key`；整体授权机制见 P0-01 |
| 已整体授权：自动发起 | PASS（单张）/ **FAIL（并发）** | P1-02 |
| 单次请求模式：每次授权最多 1 次请求 | PASS | `grantJobConsent` 预算 1 + `reserveRequest` 置 0；`single-request-mode.test.ts` 覆盖 |
| 并发点击：不重复发送 | PASS | 多层锁 + 唯一约束 + 单测 |
| App 重启：不重复请求、不重复入账 | PASS（单测）/ UNVERIFIED（真机） | `localOnly` 自动唤醒 + `recoverInterruptedJobs` + `UNIQUE` |
| 识别成功：自动保存并刷新 | PASS（Mock） | `completeJob` + `onRecordsChanged` + 详情/记录刷新 |
| 识别失败：展示失败状态并人工重试 | PASS | 进度页显示 `last_error_message`，提供“重试识别/去设置” |
| 跨日补记：日期归属正确 | PASS | `backfillCapturedAt` + `computeStatisticsDate`（04:00 日界）；单测覆盖 |
| 追加照片：原数据保留 | PASS | `applyAppend` 先复制旧 `food_items` 再追加 |
| 多照片重复累计 | **FAIL（风险）** | P1-03 |
| 摄入比例继承与计算 | PASS | `planIntakeCarryover` 仅在“同名唯一且同源照片”时继承；单测覆盖 |
| 真实 DeepSeek 请求 | **UNVERIFIED** | 本次禁止调用真实 API |
| 真机安装/运行/双包隔离 | **UNVERIFIED** | 本次未构建、未安装 APK |
| 真实用户库迁移/数据恢复 | **UNVERIFIED** | 本次禁止触碰真实 SQLite |
| 正式版/内测版 DB/Key/照片隔离 | PASS（代码） | 不同包名 + `health_data_single.sqlite` + `single.` 前缀；`app-storage-isolation.test.tsx` 覆盖 |

---

<a id="report-independentcodereviewlatest-6-架构质量评价"></a>
### 6. 架构质量评价

| 维度 | 评价 | 说明 |
|---|---|---|
| 模块职责 | 良好 | `domain/application/infrastructure/features/app` 分层清晰；`architecture-audit` 通过（禁止 features→app/infrastructure、persistence→app） |
| 状态管理 | 中等 | 导航栈集中、详情 epoch 驱动刷新，方向正确；`resultMealId` 作为跨路由的“结果态”仍有隐式耦合（仅 `openMeal` 清除） |
| 异步任务 | 中等偏低 | 单进程 `activeRun` + `chain` 串行设计清晰，但“目标运行”与“活动运行”复用同一 Promise，导致并发任务丢失（P1-02） |
| 网络请求 | 良好 | 超时/AbortController/429/5xx/401/402 分类齐全；`transportGate` 构建期身份闸门；`delivery_uncertain` 保守防重发 |
| 错误处理 | 良好 | 错误分类到中文文案；Key 泄露脱敏；失败不自动重发付费请求 |
| SQLite 事务 | 良好 | 所有关联写入单事务；`BEGIN IMMEDIATE` 串行化；`UNIQUE`/触发器/外键约束完整；迁移只追加 |
| 数据恢复 | 良好 | `recoverInterruptedJobs`、`retry_operations`、孤儿照片扫描、软删除保留期 |
| 可测试性 | 良好 | 609 个 node:test + 319 个 Jest；纯函数 domain 可独立测试；Mock Fetch / 临时 SQLite |
| 可维护性 | 中等 | 新增的 `recognitionConsentIntent` 命名与实际用途（一次性点击锁）不符；旧识别页/旧授权方法/旧阶段残留，增加误读风险（P2-02、P3-02） |

---

<a id="report-independentcodereviewlatest-7-测试统计-真实记录"></a>
### 7. 测试统计（真实记录）

| 项目 | 结果 |
|---|---|
| `node:test`（`npm test`） | 609 个测试，607 通过，0 失败，2 跳过（约 5.6s） |
| Jest（`npm run test:ui`） | 33 个测试套件全部通过，319 个测试通过，0 失败（约 17.3s） |
| TypeScript（`npm run typecheck`） | 通过，0 错误 |
| ESLint（`npm run lint`） | 0 error，1 warning（`__tests__/ui/records-injection.test.tsx:2` 未使用 `screen`） |
| 架构审计（`npm run audit`） | PASS（Features / Persistence 边界） |
| 密钥扫描（`npm run scan:secrets`） | 扫描 441 个文件，未发现疑似真实 DeepSeek Key |
| `npm run audit:bundle` | **未执行**（会触发 Expo 导出，属于较重构建操作；本次只做只读审计） |
| 真实 DeepSeek 请求 | **未执行**（禁止） |
| 真机 / APK 安装 | **未执行**（禁止） |
| 真实 SQLite 迁移 | **未执行**（禁止触碰真实数据） |

**测试覆盖缺口（重要）**：

1. UI 测试普遍 `jest.mock('../src/application/jobRunner.ts')`，所以“UI 触发 → 真实队列授权 → 真实发送”的端到端链路没有被 Jest 覆盖；`meal-consent-scope.test.tsx:69-77` 只断言 `runPendingJobs` 被调用并带 `targetJobId`，不验证其真实执行结果。
2. 没有测试覆盖“另一轮队列正在运行时的第二个目标任务”（P1-02）。
3. 没有测试覆盖“单张照片局部纠正的说明进入请求体”（P1-01）。
4. 没有测试覆盖“同一盘菜追加照片不重复计入”（P1-03）。
5. 没有测试覆盖“取消/撤销整体授权”或“预算上限”（P0-01，机制不存在）。
6. 旧识别页 `AppendRecognitionScreen` 仍在测试中被渲染（`meal-result-slot.test.tsx:693`），测试覆盖的是死代码。

**测试环境限制**：所有 DeepSeek 调用均为 Mock Fetch；所有数据库均为临时目录或内存适配器；未读取本机 `health_data.sqlite`；未访问 `~/Library` 下的 SecureStore。

---

<a id="report-independentcodereviewlatest-8-修复优先级"></a>
### 8. 修复优先级

<a id="report-independentcodereviewlatest-必须立即修复-发布阻断"></a>
#### 必须立即修复（发布阻断）

1. **P1-01 单照片纠正说明丢失**：修复成本低、影响核心功能，建议最先修。
2. **P1-02 并发定向任务丢失**：影响“自动识别”的核心承诺，需调整 `runPendingJobs`/`useJobQueue` 的目标任务排队策略。
3. **P1-03 追加照片重复计入**：需产品先拍板“自动并入 vs 手动勾选”，再改 `completeJob/applyAppend` 与启动自动并入。
4. **P0-01 整体授权机制**：至少补齐“预算/额度 + 自动重试上限 + 暂停 AI + 撤销授权”的持久化设置；这是删除逐次弹窗后的必要安全前提。
5. **P1-04 从干净 HEAD 重建 APK**：否则不能宣称“最新 APK 与最新源码一致”。

<a id="report-independentcodereviewlatest-下一版本修复"></a>
#### 下一版本修复

6. **P2-01 生产重试文案与行为统一**（改文案或恢复自动重试）。
7. **P2-02 删除旧逐次费用弹窗死代码与旧授权方法**，同步删除/改写旧测试。
8. **P3-02 清理旧识别阶段/旧组件**（`recognizing`、`saved_no_key`、`recognitionSteps`、`StepProgress`）。

<a id="report-independentcodereviewlatest-后续优化"></a>
#### 后续优化

9. **P3-01 发布包权限收敛**：移除 `expo-dev-client` 生产依赖或屏蔽 `SYSTEM_ALERT_WINDOW` 等权限。
10. 更新 `ANDROID_APK_INDEX.md` 与构建报告，建立“源码 SHA ↔ APK”自动对照。

<a id="report-independentcodereviewlatest-依赖关系"></a>
#### 依赖关系

- P1-01、P1-02 相互独立，可并行修复。
- P1-03 依赖产品决策；若选择“手动确认”，可同时解决 P2-02 中的旧勾选 UI 去留问题。
- P0-01 是架构前提：在设计整体授权时，不应直接删除 `job_cost_consents`（它仍应作为单次请求预算），而是新增“整体授权”层。
- P1-04 必须在所有源码修复完成后执行，否则会重复出现“APK 早于提交”的问题。

---

<a id="report-independentcodereviewlatest-9-最终发布建议"></a>
### 9. 最终发布建议

1. **当前代码是否适合进入下一轮内测？**
   **不适合直接进入。** 需先修复 P1-01、P1-02、P1-03，并至少补齐 P0-01 的预算/暂停/撤销能力。P0-1（逐次弹窗）本身已达标，但整体授权缺口使费用安全无法闭环。

2. **是否可以构建新的 APK？**
   **可以构建，但当前 artifacts 中的 0.3.15 APK 不能作为 HEAD 产物。** 必须从干净 HEAD 重新构建，并确认 `com.aihealth.build.gitSha == HEAD`、`verify:apk` PASS、工作区干净。

3. **是否可以开始真实 DeepSeek 小样本测试？**
   **建议在 P1-01/P1-02 修复后再开始。** 若必须先验证费用链路，可用单次请求内测包、已验证 Key、1 张照片做最小样本；本次审计本身未调用真实 API，因此不能声称真实识别已通过。

4. **是否还有未经整体授权的请求风险？**
   **不存在“完全没有任何用户同意”的请求**：请求要求“Key 已验证”，而 Key 验证本身有一次显式费用确认。**但整体授权不是独立机制**：没有预算、没有自动重试上限、没有显式暂停/撤销；风险在于用户无法从设置层面对 AI 费用做统一控制（P0-01）。

5. **识别 UI 是否符合最新产品要求？**
   **主流程基本符合**：统一全屏识别页、无逐次授权弹窗、无旧步骤圆圈/进度条。**但旧 UI 仍以死代码形式存在**（P2-02、P3-02），建议发布前清理，避免后续回归。

6. **哪些问题必须修复后才能发布？**
   P1-01、P1-02、P1-03、P0-01、P1-04。P2-01、P2-02 建议同版本修复；P3-01 视发布渠道要求处理。

7. **下一阶段最值得投入的三个任务是什么？**
   1. 修复“单照片纠正说明丢失 + 并发定向任务丢失”（直接决定核心识别体验是否可信）。
   2. 设计并落地“整体 AI 授权 + 预算/重试上限 + 暂停/撤销”，把逐任务 consent 降级为内部预算。
   3. 明确追加照片的合并策略（去重或手动确认），并用真实小样本 + 真机验证“识别 → 入账 → 首页统计”的完整闭环。

---

<a id="report-independentcodereviewlatest-10-审计局限与未验证事项-明确声明"></a>
### 10. 审计局限与未验证事项（明确声明）

- 未调用真实 DeepSeek API，因此所有“识别成功/失败/费用”结论均来自代码与 Mock 测试，不代表真实服务行为。
- 未构建、未安装、未运行 APK；未在 Android 真机上验证双包并装、权限、相机、相册、SecureStore。
- 未修改、未读取真实用户 SQLite；未在真实 v10 数据库上执行迁移或恢复演练。
- 未对 0.3.15 APK 的 Hermes 字节码做内容比对（缺少可用的 HBC 反汇编工具）；仅验证了 Manifest 元数据、版本、包名、ABI、`allowBackup` 与权限。
- 未执行 `npm run audit:bundle`、`expo-doctor`、Gradle 构建。
- 本次工作区仅 `MealResultScreen.tsx` 有样式修改（字重、删除一行说明），不影响上述功能结论。
- 本报告不构成对真实用户数据安全的证明；数据库迁移、Key 存储和照片清理仍需真机验收。

---

*报告结束。本报告只做审计，不包含任何源码修复。*
