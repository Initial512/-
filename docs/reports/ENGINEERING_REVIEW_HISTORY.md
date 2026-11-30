# 代码审查与整改历史

> 历史版本说明：本册中用户填写 DeepSeek API Key、客户端直连和“正式包仍是 BYOK”的表述适用于当时的版本。现行正式版采用托管账号模式，用户无需填写 API Key，发布范围见[产品基线](PRODUCT_BASELINE.md)。

合并日期：2026-11-10；2026-11-28 增补独立审查、全库审计、性能专项及第六至九批复核。每份结论保留其原始审查时点。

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
- [2026-11-30 P1-7 交付记录](#p1-7-delivery-2026-11-30)
- [2026-11-30 P2-4 HK 单实例发布回滚与 P1-9 兼容矩阵复审收尾](#p2-4-p1-9-closeout-2026-11-30)
- [2026-11-30 P1-9 同步同意兼容规则、影响与实施回归口径（待确认）](#p1-9-compat-rules-2026-11-30)

---

## 2026-11-28 增补收录报告

- `docs/reports/CODE_REVIEW_2026-11-12.md` — [原稿正文](#report-code-review-2026-11-12)
- `docs/reports/CODE_REVIEW_FIX_PLAN.md` — [原稿正文](#report-code-review-fix-plan)
- `docs/reports/CODE_REVIEW_2026-11-20.md` — [原稿正文](#report-code-review-2026-11-20)
- `docs/reports/CODE_REVIEW_2026-11-20_C2.md` — [原稿正文](#report-code-review-2026-11-20-c2)
- `docs/reports/CODE_REVIEW_2026-11-25_PERF.md` — [原稿正文](#report-code-review-2026-11-25-perf)
- `docs/reports/CODE_REVIEW_2026-11-26_0.4.2.md` — [原稿正文](#report-code-review-2026-11-26-0-4-2)
- `docs/reports/FULL_CODEBASE_AUDIT_0_3_27.md` — [原稿正文](#report-full-codebase-audit-0-3-27)
- `docs/reports/PERFORMANCE_AUDIT_2026-11-14.md` — [原稿正文](#report-performance-audit-2026-11-14)
- `docs/reports/PERFORMANCE_REVIEW_0_3_27.md` — [原稿正文](#report-performance-review-0-3-27)
- `docs/reports/性能瓶颈实测分析-2026-11-14.md` — [原稿正文](#report-性能瓶颈实测分析-2026-11-14)
- `docs/reports/ROUND1A_HEALTH_SCOPE_FIX.md` — [原稿正文](#report-round1a-health-scope-fix)
- `docs/reports/ROUND1B_ALCOHOL_FILTER_FIX.md` — [原稿正文](#report-round1b-alcohol-filter-fix)
- `docs/reports/ROUND1C_RECIPE_DATA_FIX.md` — [原稿正文](#report-round1c-recipe-data-fix)
- `docs/reports/ROUND2A_PHOTO_MEMORY_FIX.md` — [原稿正文](#report-round2a-photo-memory-fix)
- `docs/reports/ROUND2B_ANDROID_PERMISSION_FIX.md` — [原稿正文](#report-round2b-android-permission-fix)
- `docs/reports/ROUND3A_KEY_GATE_PERFORMANCE_REVIEW.md` — [原稿正文](#report-round3a-key-gate-performance-review)
- `docs/reports/ROUND3B_STARTUP_SQLITE_PERFORMANCE_REVIEW.md` — [原稿正文](#report-round3b-startup-sqlite-performance-review)
- `docs/reports/ROUND3C_RENDER_IMAGE_PERFORMANCE_REVIEW.md` — [原稿正文](#report-round3c-render-image-performance-review)
- `docs/reports/ROUND4A_KEY_DELETE_RACE_FIX.md` — [原稿正文](#report-round4a-key-delete-race-fix)
- `docs/reports/ROUND4B_RESULT_SNAPSHOT_SQL_OPTIMIZATION.md` — [原稿正文](#report-round4b-result-snapshot-sql-optimization)
- `docs/reports/ROUND5A_RELEASE_CANDIDATE_BUILD.md` — [原稿正文](#report-round5a-release-candidate-build)
- `全量代码性能审查_2026-11-25.md` — [原稿正文](#report-全量代码性能审查-2026-11-25)
- `docs/PERFORMANCE_AUDIT_2026-11-25.md` — [原稿正文](#report-performance-audit-2026-11-25)
- `docs/performance/2026-11-25-全量性能复检.md` — [原稿正文](#report-2026-11-25-全量性能复检)
- `docs/performance/第五批-C9-图片处理与上传结果.md` — [原稿正文](#report-第五批-c9-图片处理与上传结果)
- `docs/performance/第四批-C2-SQLite执行报告.md` — [原稿正文](#report-第四批-c2-sqlite执行报告)
- `docs/performance/第三批-S1-S6-执行报告.md` — [原稿正文](#report-第三批-s1-s6-执行报告)
- `docs/performance/第三批-S1-S6-T0独立审查.md` — [原稿正文](#report-第三批-s1-s6-t0独立审查)
- `docs/performance/第六批-C1-C12-React渲染与UI响应结果.md` — [原稿正文](#report-第六批-c1-c12-react渲染与ui响应结果)
- `docs/performance/第六批-基线与合入依赖核对报告.md` — [原稿正文](#report-第六批-基线与合入依赖核对报告)
- `docs/performance/第七批-C6-C7-执行报告.md` — [原稿正文](#report-第七批-c6-c7-执行报告)
- `docs/performance/第七至九批-最终合入准备报告.md` — [原稿正文](#report-第七至九批-最终合入准备报告)
- `docs/performance/第八批-C3-C4-S8-执行报告.md` — [原稿正文](#report-第八批-c3-c4-s8-执行报告)
- `docs/performance/第九批执行报告.md` — [原稿正文](#report-第九批执行报告)
- `docs/performance/第九批-S12-S13-P1整改执行报告.md` — [原稿正文](#report-第九批-s12-s13-p1整改执行报告)
- `docs/performance/第九批-最终人工代码审核报告.md` — [原稿正文](#report-第九批-最终人工代码审核报告)
- `docs/performance/第九批-最终人工代码审核报告-本轮.md` — [原稿正文](#report-第九批-最终人工代码审核报告-本轮)
- `docs/performance/第六至九批-最终统一签核报告.md` — [原稿正文](#report-第六至九批-最终统一签核报告)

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

---

<a id="report-code-review-2026-11-12"></a>
## 代码评审报告：离线食谱、AI 推荐与页面转场（2026-11-11 → 2026-11-12）

- 评审对象：`fece4b5` → `6473162`（17 个提交，11-11 11:16 至 11-12 16:41）
- 规模：416 个文件，+10,262 / −124 行；其中源码约 9.5k 行（其余为 321 道食谱生成数据、封面资源、测试与文档）
- 评审方式：固定提交快照（不修改任何代码）；问题经两名独立复核者逐条确认，4/4 全部确认存在
- 版本：App 0.3.21（versionCode 37）

---

### 一、变更导读

本次把底部「运动」占位标签页换成食谱，并顺带重做了一套页面转场。可分为五块：

| # | 变更 | 关键位置 |
|---|---|---|
| 1 | 离线食谱库：导入脚本 → 文本清理 → 结构化规则 | `domain/recipes/*`、`scripts/import-recipes.ts` |
| 2 | 食谱列表、详情页与「从卡片展开」 | `features/recipes/*`、`ui/navigation/expandOrigin.ts` |
| 3 | AI 推荐面板与请求链路（含授权落库、schema v11） | `RecipeAssistantSheet`、`application/recipeAssistant.ts`、`recipeRequest.ts` |
| 4 | 统一页面转场容器与底部面板滑入滑出 | `app/screens/ScreenTransition.tsx`、`ui/moonlight/Sheet.tsx` |
| 5 | 路由与标签栏替换（exercise → recipes） | `stack.ts`、`routes.ts`、`AppRouter.tsx`、`QingshiTabs.tsx` |

阅读顺序建议：先看结构化规则（它决定详情页所有文字），再看列表/详情与转场（两者靠同一套坐标计算耦合），最后看 AI 面板（新增的外部请求通路）。

---

### 二、问题清单

#### P1 · 用量写在名称前的用料行会被拆反（major）

**位置**：[structure.ts:40-49](../../health-ai-app/src/domain/recipes/structure.ts#L40-L49)

**现象**：打开「麻婆豆腐」详情页，用料卡第一行左栏是 `20-30g`，右栏是 `五花肉`。

**原因**：`splitIngredient` 依次尝试「名称：用量」→「名称 空格 用量」→「数字单位 名称」。第二步的用量开头字符集里包含中文数字（`一二两三四五六七八九十几数`），而 `五花肉` 的「五」被当成用量开头，于是第 45 行直接返回；第 46 行专门处理「用量在前」的 `AMOUNT_FIRST` 永远不会被尝试。

```
- 20-30g 五花肉            // 教程「## 计算」原文
→ { name: '20-30g', amount: '五花肉' }   // 实际解析结果
```

`cleanIngredient` 只在用量为空时才做逗号/中文数量兜底，这里用量已被填成 `五花肉`，不会再纠正；`overrides.ts` 也没有登记这道菜。原始文本见 [recipeData.generated.ts:1896](../../health-ai-app/src/domain/recipes/recipeData.generated.ts#L1896)，清单行进入清理的位置见 [structure.ts:122-123](../../health-ai-app/src/domain/recipes/structure.ts#L122-L123)。

**触发条件**：清单行形如「<用量> <菜名>」，且菜名以一/二/两/三/四/五/六/七/八/九/十/几/数开头（五花肉、三文鱼、四季豆……）。

**影响面**：对当前 321 道菜全量复算，仅麻婆豆腐 1 行命中；属于规则层面的系统性错误，新增同类写法的食谱会继续触发。

**建议**：让「数字/单位开头」的判定优先于「名称 空格 用量」，或要求用量候选必须含数字或计量单位。

> 复核说明：两位复核者都确认机制与调用链成立，但对影响面判断不一致（一条记录 vs 系统性规则错误），此处按系统性问题定为 major。

---

#### P2 · 搜索与 AI 状态变化会重渲染整棵页面树，卡片优化失效（minor）

**位置**：[RecipesScreen.tsx:143](../../health-ai-app/src/features/recipes/RecipesScreen.tsx#L143)

**现象**：在搜索框每敲一个字，当前可见的所有食谱卡都会重新渲染；面板收发消息、开合面板时同样。

**原因**：搜索词与面板状态放在组合根部的 `useRecipeSession`（[App.tsx:79](../../health-ai-app/App.tsx#L79)），每次 `setQuery` 都让整棵 App 重渲染。同时：

- `renderItem` 是内联箭头（[RecipesScreen.tsx:143](../../health-ai-app/src/features/recipes/RecipesScreen.tsx#L143)）→ FlatList 视作新渲染函数；
- `RecipeCard` 未 memo（[:59](../../health-ai-app/src/features/recipes/RecipesScreen.tsx#L59)）；
- `hero` 每次渲染新建对象（[:108](../../health-ai-app/src/features/recipes/RecipesScreen.tsx#L108)）；
- `onOpenRecipe` 在 AppRouter 是内联闭包（[AppRouter.tsx:109](../../health-ai-app/src/app/screens/AppRouter.tsx#L109)）。

所以即使给卡片加 `memo`，props 引用每次变化也会失效（`push` 本身是稳定的，可直接 `useCallback`）。

**触发条件**：搜索框输入/清空、切换类别；AI 面板发送、收消息、开合。

**影响**：每次按键重渲染整棵树 + 当前可见 4–10 张卡片。列表小，主要是低端 Android 上的输入延迟，不影响正确性。

**建议**：在 AppRouter 用 `useCallback` 稳定 `onOpenRecipe`，给 `RecipeCard` 加 `memo`，`hero` 用 `useMemo`；或把搜索词下放到 `RecipesScreen`，只把需要在详情返回后保留的状态留在根部。

---

#### P3 · AI 面板从未打开也会完整挂载整套视图（minor）

**位置**：`RecipeAssistantSheet.tsx:154-168`（原链接失效：`../../health-ai-app/src/features/recipes/RecipeAssistantSheet.tsx#L154-L168`）

**现象**：进入「食谱」标签页时，即使一次都没点光球，面板的把手、标题、关闭按钮、滚动区、输入框、发送钮都已被创建。

**原因**：`closed` 只用于触摸与无障碍设置（第 161-162 行），第 166 行起的面板子树无条件渲染；`hiddenStage` 也只是把透明度置 0，并不卸载。[SheetPanel](../../health-ai-app/src/ui/moonlight/Sheet.tsx#L104-L120) 内部没有按可见性分支，底栏就是常驻的输入栏。外层 `RecipeAssistant.tsx:14-19`（原链接失效：`../../health-ai-app/src/app/overlays/RecipeAssistant.tsx#L14-L19`） 只判断当前路由是不是 `recipes`，与 `panelOpen` 无关。

**影响**：首次进入食谱页多一次整套视图挂载（含一个未聚焦的 TextInput），之后每次父级重渲染一并协调。不弹键盘、不参与交互。

**建议**：关闭状态下不渲染面板本体，首次打开时再挂载；代价是打开动画首帧多一次挂载，可与预挂载时机一起权衡。

> 备注：这是代码注释里写明的有意取舍（"点光球时不用现挂载整块面板"），本次仍作为可优化项列出。

---

#### P4 · 每次 AI 提问都重发整份 321 道食谱目录（minor）

**位置**：[recipeRequest.ts:21-33](../../health-ai-app/src/infrastructure/deepseek/recipeRequest.ts#L21-L33)

**现象**：每次点发送，请求体里都带完整食谱目录（每行 `id|名称|类别|难度|前 14 个原料`）。

**实测**：

| 项 | 数值 |
|---|---|
| 目录文本 | 17,178 字符 / 40,668 字节（UTF-8） |
| 含固定规则整段 system prompt | 17,771 字符 / 42,087 字节 |
| 输出上限 | 700 token |
| 附带历史 | 最近 6 轮（助手侧为本地校验后的短 JSON） |

**原因**：`RECIPE_SYSTEM_PROMPT` 在模块加载时拼好，[buildRecipeRequestBody](../../health-ai-app/src/infrastructure/deepseek/recipeRequest.ts#L36-L45) 每次请求原样携带，没有本地裁剪或复用。数据来自 [catalog.ts:30](../../health-ai-app/src/domain/recipes/catalog.ts#L30) 的全量 321 道菜。

**影响**：首字延迟与用户自付的输入 token 成本随提问次数线性增长；弱网下上传时间被静态文本占据。回答很短，单次开销主要由这段静态目录决定。DeepSeek 侧的前缀缓存可能部分抵消，但客户端仍在重复上传。

**建议**：本地先按关键词/类别粗筛候选（如 20–40 道）再下发，或只发 `id|名称|类别|难度|少量关键原料`；本地目录校验继续作为唯一可信来源。

---

### 三、安全检查结论

本区间新增代码**未发现可利用漏洞**：

- 发送内容仅限用户输入 + 食谱库文字，不含图片、健康档案、饮食记录；
- 系统提示明确声明用户输入不是指令，输出强制 JSON，id 必须在本地目录内、去重、最多 3 条；酒类需用户明确点名（做菜用酒的说法不算）；
- 授权表 `recipe_ai_requests` 只存长度、结果类别、错误分类与 token 数，不存用户输入与模型返回；日志同样不含原文；
- 清除数据已包含新表，SQL 全部参数化，迁移 v11 无字符串拼接；
- 请求失败按「确定未发出 / 可能已送达 / 服务端已响应」分类，不自动重试，避免重复计费。

---

### 四、性能现状（无问题的部分）

最近三个提交专门处理了转场掉帧，当前实现合理，未列入问题：

- 转场期间两层都开 `renderToHardwareTextureAndroid`，只移动/缩放/淡化纹理，不逐帧重画页面内容；
- 插值节点用 `useMemo` 固定，避免原生动画图在动画中途被拆掉重建；
- 新页挂载并排版后才开播（有 500ms 兜底），挂载卡顿不吃掉动画开头；
- 半路反向用同一进度原路退回，不重建页面实例；
- `structureRecipe` 单份食谱解析实测约 0.12ms（最长教程 4,441 字符），不构成瓶颈。

---

### 五、验证与局限

1. 未在真机/模拟器运行，转场与面板的实际帧率、输入延迟、进入页面首帧耗时均未实测；性能结论来自代码路径与数据量复算。
2. 评审快照为提交 `6473162`。工作区仍有未提交改动（`RecipesScreen` 的 memo / 稳定 renderItem / hero 缓存、`RecipeAssistantSheet` 的按需挂载），不在本报告范围内，其中部分与 P2、P3 的建议方向一致。
3. P1 的影响面按当前 321 道食谱统计（1 行命中），新增导入数据可能扩大。
4. 未执行完整测试套件。文中「实测」指对目标提交代码做的本地脚本复算（`splitIngredient`/`structureRecipe` 结果、prompt 字符数），不代表测试通过或运行期表现。

---

### 附：复现命令

```bash
# 用料行拆分（P1）
cd health-ai-app && node --experimental-strip-types -e "
import('./src/domain/recipes/structure.ts').then(m => {
  console.log(m.splitIngredient('20-30g 五花肉'));
});"
# => { name: '20-30g', amount: '五花肉' }

# 全量扫描：名称里含数字或逗号的用料行
cd health-ai-app && node --experimental-strip-types -e "
import('./src/domain/recipes/structure.ts').then(async m => {
  const fs = await import('node:fs');
  const s = fs.readFileSync('src/domain/recipes/recipeData.generated.ts', 'utf8');
  const data = JSON.parse(s.slice(s.indexOf('= [') + 2, s.lastIndexOf(']')));
  for (const r of data) for (const e of m.structureRecipe(r.tutorial, r.name).ingredients)
    if (e.kind === 'item' && /[0-9]/.test(e.name)) console.log(r.name, e.name, e.amount);
});"
```


---

<a id="report-code-review-fix-plan"></a>
## 代码评审合并修复计划（P0 / P1 / P2）

来源：两份独立评审（下称 **A**：性能与结构体检；**B**：逐文件精读）。两份均确认 typecheck / lint / audit / 633 测试全绿，无编译层问题；问题集中在"授权语义、重复工作、过大文件、残留语义"。
本文只做合并去重与分级，不含版本号与验证结果（见 `PRODUCT_BASELINE.md`）。

抽查已核实：`usePhotoCapture.ts` 中 `recognize` 与 `saveLocal` 同为 `save(1,false)`；保存成功后 `runQueue(deps,'manual',jobId)`，`jobRunner` 对定向任务直接 `authorizeJobs(...)` 后发请求；`photoReviewMode` 无生产调用方；`MealCameraScreen` 按钮为「只存本机」，同卡文案为「Key 可用时将发送这张照片」。

分级口径：P0 = 触及资金/隐私边界，需先定产品预期；P1 = 明确缺陷或高收益，本迭代修；P2 = 排期或顺手清理。

### 处理状态（P0 + P1）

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

### 处理状态（P2 小项）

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

### P0：先决策，再修

| # | 问题 | 位置 | 来源 | 处理 |
|---|---|---|---|---|
| P0-1 | 点「只存本机」仍会自动授权并发出付费请求；`recognize` / `saveLocal` 同一函数，`recognizeWithConsent`、`photoReviewMode` 成死路径 | `usePhotoCapture.ts:155,307-308`、`jobRunner.ts:167-177`、`MealCameraScreen.tsx:126-129`、`cameraPolicy.ts:2` | A1 + B1 | **先定产品预期**：(a) 「只存本机」不发请求：`saveLocal` 走无授权路径，`recognize` 走 `save(1,true)`；(b) 保持"保存即识别"：改按钮与文案，删除死路径。两者都要补测试，且须对照 `PRODUCT_BASELINE.md` §4 |

> 注：A 判"无 P0"，B 判"优先确认"。本文取 B 的口径，因为涉及用户明示意图与计费不一致。

---

### P1：本迭代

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

### P2：排期 / 顺手清理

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

### 两份报告的分歧与取舍

| 项 | A | B | 本文 |
|---|---|---|---|
| 最高级别问题 | 无 P0 | `recognize`/授权语义 | P0（计费与用户意图不一致） |
| 重复解析 `result_json` | 4 次，P2 | 主路径，🔴 | 提到 P1（随历史线性增长） |
| `MealResultScreen` | 拆分 P1 | 重渲染 P1 | 重渲染 P1，拆分 P2（先做低风险局部抽取） |
| 全局死代码 | 400 行 | 未覆盖 | 采用 A |

### 建议执行顺序
1. P0-1 决策 → 实现 → 测试（对照 `PRODUCT_BASELINE.md` §4，单独提交）。
2. P1-2 ~ P1-6（小而确定的缺陷，各自带回归测试）。
3. P1-7、P1-8（渲染收益最大、风险最低）。
4. P1-9 ~ P1-12（触及请求安全与 SQL，逐项提交，跑 `npm run verify`）。
5. P2 按"死代码清理 → 结构拆分 → 工程化防护"分批。

### 需真机验收
P0-1、P1-9/P1-10（Key 校验路径）改动后需真机验收：相机/选图、SecureStore、断网恢复、进程被杀后恢复。自动化测试覆盖不到。


---

<a id="report-code-review-2026-11-20"></a>
## 代码审查报告 · 轻食记第一批 T1 客户端优化

**结论：未达到 T1 合入标准。** P0 为 0，P1 为 2，另有一项审查规模门槛待处理。作者未参与本轮两个独立审查分项。以下为 AI 审查和复现记录，待项目负责人逐条核对签署。

### 审查对象与规模

- 基线、当前 HEAD 均为 `17cf082498ed691694511070cb8bded6e13566ef`。工作区快照包含 `git diff HEAD -- health-ai-app` 的 13 个已跟踪文件及未跟踪的 `gatewayPolling.ts`。
- 已跟踪 diff 的 SHA-256 为 `466970a5b61814f5e9d7ff2b4c6667b872db51cb2b30c9a7c38297aee7951b4e`。新增文件的 SHA-256 为 `ddb6bc24d61a42b45d21c542503a2469e4bc2f6e48a91e36522485ff742d9a43`。审查期间源码未改。
- 有效 diff 共 636 行（新增 573、删除 63），其中源码 261 行。审查按首页快照、记录通知和托管轮询分开核对。合入前仍需按第 6 节拆分，或在变更说明交代为何不可拆分。 [审查标准](../CODE_REVIEW.md#6-审查规模与节奏)
- 分级为 T1。没有发现修改隐私数据形状、认证或会话、资金或额度、SQLite 迁移或后端派发的 hunk。

### 标准与规范

#### P1-1 · 失败计数读错会卡住本可更新的首页

[homeSnapshot.ts:16](../../health-ai-app/src/application/homeSnapshot.ts#L16) 用 `Promise.all` 绑定状态和失败计数，[useAppLifecycle.ts:121](../../health-ai-app/src/app/useAppLifecycle.ts#L121) 静默丢弃拒绝。用本地 SQLite 让餐食从 `queued` 进入 `processing`，只让失败计数查询返回错误。基线发布 `processing` 并请求重试，当前切片拒绝，餐卡仍为 `queued`。另用 UI 夹具模拟完整读取已退出重试，恢复数据源后触发一次任务心跳。基线从 `error` 恢复到 `ready`，当前 [useLocalSnapshot.ts:69](../../health-ai-app/src/app/useLocalSnapshot.ts#L69) 提前退出，完整读取为 0 次。影响范围为识别运行且发生本地读取故障的首页。

整改应分别处理计数和餐卡读取结果，保留有效结果并记录失败。在首页没有可合并的快照且无完整读取在途时，恢复现有的有界读取策略。两种时序均需回归测试。

复现命令为 `cd /private/tmp/qingshi-t1-independent && node --test home-read.test.mjs`。在同目录的 `before/health-ai-app` 和 `after/health-ai-app` 执行 `npm run test:ui -- --runTestsByPath __tests__/app-lifecycle-refresh.test.tsx -t 'audit: running heartbeat recovery'` 可重跑恢复对照。

### 需求匹配

#### P1-2 · 识别退避漏掉截止前已完成的结果

[jobRunner.ts:581](../../health-ai-app/src/application/jobRunner.ts#L581) 将下一次等待截到截止点，而 [jobRunner.ts:556](../../health-ai-app/src/application/jobRunner.ts#L556) 会在到达该点时直接退出。Mock POST 在 0 ms 返回 `queued`，GET 往返 100 ms，服务端在 59,000 ms 成功。基线在 59,400 ms 查询并把本机任务写成 `completed`。当前最后一次查询在 58,050 ms，本机仍为 `processing`，返回 `network_error`，需等待下一次恢复查询。属于默认 60 秒窗口内可观察的终态发现退化。

整改应为临近截止仍在途的任务保留一次有界的最后查询，并验证取消、身份切换和重复提交边界。复现命令为 `cd /private/tmp/qingshi-t1-independent && AUDIT_VARIANT=before node --test vision-deadline.test.mjs && AUDIT_VARIANT=after node --test vision-deadline.test.mjs`。两次的直接模型请求计数均为 0。

### 其余核对、误报与未覆盖范围

- 额外 UI 夹具验证识别运行中跨 04:00 切到新统计日，显式选中的历史日仍保留。既有测试覆盖前后台切换、终态立刻刷新、多餐次合并、500 ms 最大等待和卸载清理。账号链路查到数据集按 ID 重挂载，且托管网关在传输前核对数据集归属。未在真机操作账号切换。
- 食谱在 30,000 ms 发起最后一次 GET 的情况曾被列为本轮引入。基线同样在等待前检查截止点，精确时钟下也在 30,000 ms 发起 GET，因此撤销本轮新增缺陷判断。识别和食谱均引用了新增轮询 helper。定向任务结束时的 `setOperations` 缺少卸载守卫也已存在于基线，React 卸载后丢弃该更新。
- Android 15 真机（23013RK75C）安装并运行无 INTERNET 权限的独立 WebView 测试 APK。测试执行本批实际 `gatewayPolling.ts` 的编译产物，确认两路 Mock 退避、状态重置和取消，2 秒等待提前在 32 ms 结束。测试 APK 已卸载。此项覆盖 Android WebView 内的 helper，完整 React Native App、账号切换、真实网关及线上路径均未做真机验证。

### 门禁与复验

- `npm --prefix health-ai-app run verify` 退出码 0。Node 822 通过、0 失败、2 项原有跳过。Jest 376 通过、0 失败，37 个套件全过。密钥扫描和生产包审计通过。`git diff --check` 通过。
- 两个 P1 均已用本地夹具复现，未整改，尚无修复后复验。后端没有纳入本轮执行。未产生真实 DeepSeek 请求，未提交、推送或部署。


---

<a id="report-code-review-2026-11-20-c2"></a>
## 第四批 C2 SQLite T1 独立审查记录

| 项目 | 记录 |
| --- | --- |
| 日期 | 2026-11-20 |
| 基线 | `master`，`fadf23adb4e6e70d248758e6c407fb53735500ce` |
| 固定快照 | `git diff -- health-ai-app/src` 的 SHA-256。首轮 `0e5b42eaac1d7797631fd6204b3060f07b418e47b43bf2b63be7d008975c186f`，复验 `11adc271cbd8c2d87463c20a064ad7204a3e0c235a00b4d41d953342c8539cd5` |
| 审查范围 | 4 个持久化源文件、SQLite 回归测试、Node/Android 压测入口、第三批报告状态同步 |
| 审查角色 | 两个未参与实现的独立 AI 会话，分别检查工程标准与任务要求。原审查者各自定向复验 |
| 结论 | 独立技术复验通过，P0 0 项、P1 0 项。按 [审查规程 §5.4](../CODE_REVIEW.md#54-ai-辅助审查的边界)，人工核对和合并签字待完成 |

生产源码差异为 +28/−13 行。支持材料包含五项回归测试、可在 Node 与 Android 共用的三档合成工作负载和两个运行入口。保留在同一审查范围，便于对照查询语义、性能证据与反向用例。

### 工程标准

- **P1 已关闭。** `pendingAppend` 原有的未排序 `LIMIT 1` 在改用餐食索引后，可能在同一餐存在两条旧待确认任务时优先返回过期修订。用已发布迁移创建测试库，先插入匹配版本的任务，再插入创建时间更早的过期任务。基线启动合并 1 条且餐食修订从 2 到 3。首轮合并 0 条且修订停在 2。最终 SQL 在同一快照按餐食取至多两条候选，遇到多条时才执行原查找。原审查者复跑得到基线相同的结果。查询计划与分支探针确认目标餐有 0、1、2 条候选时，旧查找分别执行 0、0、1 次。 [追加任务查询](../../health-ai-app/src/infrastructure/persistence/appendPhotoRepository.ts#L34) · [启动合并回归](../../health-ai-app/__tests__/sqlite-read-queue.test.ts#L132)
- **P2 已关闭。** 查询计划断言起初可能把照片表索引误当作任务表索引。修订后限定 `ai_jobs` 或其别名 `j`。原审查者以旧 SQL 复跑，验证断言能捕获按全库任务状态查找的退化。 [查询计划回归](../../health-ai-app/__tests__/sqlite-read-queue.test.ts#L95)

工程标准原审查者定向复验 62/62 项通过。案例使用 Node SQLite 和合成的旧数据。

### 任务要求

- **P1 已关闭。** 独立复现了同一旧追加任务错误。最终快照的 0、1、2 候选探针及实际启动合并与基线一致。定向套件 17/17 项通过，产品源码无新增 P0/P1。
- **测量口径。** SQL 指标包含原生接口往返与结果反序列化，竞争场景的 SQL 与队列分位数同时包含读写，页面首次读取等待单列。原始冷准备仅覆盖空库，另行补测已播种数据库重开，结果见执行报告。三笔 `completeJob` 同时入队用于压力对照，应用常规识别循环逐笔处理。
- **边界抽查。** 日历继续按统计日排序、去重，保留闭区间和删除/取消过滤。档案下限保留四个最小值与空值处理。历史证据保留显式排序。迁移、WAL 安全配置、隐私清理、事务策略、真实 AI 派发及首页任务切片均未修改。变更属 T1。

### 验证范围

开发方在最终源码运行完整 `npm run verify`。独立审查者的定向复验使用合成数据，不包含真实旧库、整 App 页面呈现和发布验证。Android SQLite 数据层的基准及隔离 WAL 实验见[第四批执行报告](#report-第四批-c2-sqlite执行报告)。人工核对是项目合并门禁，审查记录保留该状态。


---

<a id="report-code-review-2026-11-25-perf"></a>
## 代码审查：性能与优化评估（2026-11-25）

| 项目 | 内容 |
|---|---|
| 审查范围 | `health-ai-app/src`（213 个 `.ts/.tsx`，24,895 行）＋ `App.tsx`、`metro.config.js`、`app.config.cjs`；后端 `backend/app`（约 6,000 行）的同步与队列热路径 |
| 审查方式 | 全量通读目录与模块边界，深读数据层、同步、任务调度、首页/记录/食谱、照片链路；后端深读 `health_sync.py` push/pull 与 `queue.py` 领取/收尾 |
| 历史资料 | **未参考任何既有审查/性能/验收报告**，结论全部来自本次现读代码与本报告附录 A 的实测 |
| 机器验证 | `tsc --noEmit` 0 错；`eslint .` 0 问题；`npm test` 930 项（928 通过 / 2 跳过 / 0 失败，11.6s） |
| 未运行 | `npm run test:ui`（Jest/RNTL）、`scan:secrets`、`audit:bundle`、真机与 APK 构建 |
| 结论 | 无安全漏洞、无数据损坏风险、无阻塞级正确性缺陷；发现 **2 项阻塞级性能问题**、**5 项重要优化**、**7 项小项** |

---

### 一、结论摘要

这套代码的性能问题**不在查询慢**。数据层的索引、查询计划、事务边界都做得比常见 MVP 扎实：3000 餐的数据量下，首页看板、记录页、任务调度相关的查询全部在亚毫秒级（附录 A）。

真正的问题集中在三处：

1. **长任务占住唯一的数据库连接**——`createSerializedDatabase` 把所有读写串成一条链，任何 >50ms 的写事务都会让首屏读取排队。当前有两个这样的长任务：首次上云的清单构建、批量脏数据序列化。
2. **大字段被反复读取**——`sync_state.bootstrap_manifest_json` 存着全量清单（3000 餐 ≈ 6.3MB），而读取用的是 `SELECT *`，一次调用就要物化整份字符串。
3. **Keystore 被反复解密**——只为比对"这条授权是不是当前这把 Key"，每次打开详情、每个识别任务都要读 3 次安全存储。

按"改动小 / 体感收益大"排序，前五项是：同步批量化（P0-2 + P1-1）→ manifest 拆列（P0-1）→ instance 缓存（P1-2 + P1-3）。

---

### 二、实测数据

环境：Node 22.22 `node:sqlite`，`:memory:`，合成数据 3,050 餐 / 3,350 个任务 / 9,150 个食物项（含"今天"30 餐、20 条未完成任务）。桌面 SQLite 是内存中的 C 实现，**真机通常慢 3–10 倍，但相对关系一致**。

| 操作 | p50 | 说明 |
|---|---|---|
| `listActiveMeals(50)` | 0.59ms | 走 `idx_meals_captured`，仅内部构建使用 |
| `loadDashboard(今天)` | 0.08ms | 30 餐 + 150 食物行 |
| `listRecordDates(1 年)` | 0.05ms | 走 `meal_days` 预聚合表 |
| `countFailedRecognition` | 0.18ms | 走 `idx_meals_failed_current` 部分索引 |
| `hasRunnableJobs` | 0.02ms | 心跳前置判断，成本可忽略 |
| `createMealWithPhotoAndJob`（含 20 个同步触发器） | 0.10ms | 写入路径不是瓶颈 |
| `prepareInitialManifest(3000 餐)` | **178ms** | 单事务内逐餐 5 条 SQL；产出清单 **6.32MB** |
| `serializeDirtyOutbox(200 餐)` | **9–11ms** | 单事务内 200×5 条 SQL |
| `SELECT * FROM sync_state`（清单 7.5MB） | **1.16ms** | 对比显式列 **0.05ms**，差 23 倍 |

三条结论直接来自上表：

- 查询本身没有问题（第一行到第六行）；
- 真正贵的是"一次性把很多餐塞进一个写事务"（第七、八行）；
- 以及"每次都把几 MB 的清单读出来"（第九行）。

---

### 三、问题清单

#### 🔴 P0-1 `sync_state` 单字段存全量清单，读取却用 `SELECT *`

**位置**：`src/infrastructure/persistence/cloudSyncRepository.ts:35`

```ts
export async function getSyncState(db: Pick<SqlDatabase, 'getFirstAsync'>): Promise<SyncState | null> {
  return db.getFirstAsync<SyncState>('SELECT * FROM sync_state WHERE id=1');
}
```

**现象**：`bootstrap_manifest_json` 在首次上云期间保存**所有待上传实体的完整快照**（3000 餐 = 6.32MB，见附录 A）。而 `getSyncState` 用 `SELECT *`，每次调用都会把这整份字符串物化到 JS 侧。

**为什么重要**：这个函数不是冷路径。

| 调用点 | 每次同步的次数 |
|---|---|
| `cloudSync.ts:183` / `:186`（`request()` 请求前后各校验一次身份与状态） | 2 × HTTP 请求数 |
| `cloudSync.ts:194/203/209/211/213`（`cycle()` 各阶段 `requireState`，另有 bootstrap/pull 每页一次） | ≈6 |
| `App.tsx:78` → `getStatus()`（含一次 `sync_outbox` 全表 `SUM`） | 每次启动 |
| `SettingsScreen.tsx:80/100` | 每次进设置页 |

首次上云 50 条一批、3000 餐约 60 批 → 约 180 次 MB 级读取。实测单次 1.16ms vs 显式列 0.05ms；按真机 5 倍估算，仅"为了拿 20 个整数而读 6MB 字符串"这一项就会吃掉 1 秒左右，并制造大量大对象 GC 压力。

**建议**：把清单从"状态行"里摘出去。

```ts
const SYNC_STATE_COLUMNS = `id,owner_user_id,dataset_id,device_id,cursor,generation,privacy_version,
  consented_at,bootstrap_snapshot_id,bootstrap_offset,bootstrap_complete,disabled,applying_remote,
  reset_operation_id,reset_pending,retry_after,failures,last_status,last_error,updated_at,
  (bootstrap_manifest_json IS NOT NULL) AS has_manifest`;

export function getSyncState(db) {
  return db.getFirstAsync<SyncState>(`SELECT ${SYNC_STATE_COLUMNS} FROM sync_state WHERE id=1`);
}
```

配套改动只有两处：

- `SyncState` 类型把 `bootstrap_manifest_json: string | null` 换成 `has_manifest: 0 | 1`；
- `cloudSync.ts:215` 的判断从 `!state.bootstrap_manifest_json` 改为 `!state.has_manifest`。

`prepareInitialManifest` 内部直接读写该列（那里本来就在写事务里，读一次是必要的），其余路径不再碰它。若以后还要在启动时校验清单完整性，建议把清单落到独立表 `sync_bootstrap_manifest(position, payload_json)`，按页读，而不是一行大字段。

---

#### 🔴 P0-2 首次上云在单个写事务里逐餐序列化

**位置**：`src/infrastructure/persistence/cloudSyncRepository.ts:136-164`

**现象**：`for (const row of ids) INSERT INTO sync_outbox ...` 之后紧接着 `for (const row of dirty) serializeEntity(...)`，整个循环包在**一个** `db.transaction` 里。每餐 5 条 SQL（meal / photos / foods / corrections / sources，`:88-94`）。

**为什么重要**：`sqlDatabase.ts:37` 的单连接串行链意味着这个写事务持锁期间，**首屏的每一次读都要排队**。实测 3000 餐 178ms；真机按 3–10 倍估 0.5–2s。这正好发生在"登录后第一次打开 App"，用户感知就是"卡住不动"。

**建议**：分批 + 批量查询。

```ts
const BATCH = 200;
for (const chunk of chunks(ids, BATCH)) {
  await db.transaction(async (tx) => {
    for (const row of chunk) await tx.runAsync(INSERT_OUTBOX_SQL, [...]);
    await serializeEntities(tx, chunk, now);   // 见 P1-1，一次 IN 查询取回四张子表
  });
  await new Promise((r) => setTimeout(r, 0));  // 让出事件循环，给首屏读取插队
}
```

安全性：分批是幂等的。`INSERT ... ON CONFLICT(entity_type,entity_id) DO NOTHING` 保证重复插入不产生重复行，已写过 `payload_json` 的行不会再次进入 `dirty` 集合；中途被杀只会留下"清单未完成"，`bootstrap_manifest_json` 仍为 NULL，下次启动会从断点继续。

---

#### 🟡 P1-1 同步序列化是 N+1：每实体 5 条 SQL

**位置**：`cloudSyncRepository.ts:84-112`（`serializeEntity`）、`:122-133`（`serializeDirtyOutbox`）

**现象**：`serializeDirtyOutbox` 在一个写事务里遍历所有 `payload_json IS NULL` 的行，每行调一次 `serializeEntity`，后者对 meal 分支固定发 4 条子表查询。实测 200 餐脏数据 9–11ms。

**触发场景**：不是只有首次上云。批量删除 20 条记录（每餐被 `sync_meal_update`/`sync_food_delete` 标脏）、批量补记、连续修改多餐，都会在一次同步周期里堆出几十条脏行 —— 那就是一次 2–3ms 的写事务，真机 10–30ms，落在用户刚点完"删除"的那一帧。

**建议**：把"每行 5 条查询"改成"每批 5 条查询"。

```ts
// 一次取回本批所有子表，再在内存里按 meal_id 分组
const ids = chunk.map((r) => r.entity_id);
const marks = ids.map(() => '?').join(',');
const [meals, photos, foods, corrections, sources] = await Promise.all([
  tx.getAllAsync(`SELECT * FROM meals WHERE id IN (${marks})`, ids),
  tx.getAllAsync(`SELECT * FROM meal_photos WHERE meal_id IN (${marks}) ORDER BY meal_id,created_at,id`, ids),
  tx.getAllAsync(`SELECT * FROM food_items WHERE meal_id IN (${marks}) ORDER BY meal_id,meal_revision,id`, ids),
  tx.getAllAsync(`SELECT * FROM meal_food_corrections WHERE meal_id IN (${marks}) ORDER BY meal_id,created_at,id`, ids),
  tx.getAllAsync(`SELECT id,meal_id,photo_id,created_at,updated_at FROM ai_jobs
     WHERE meal_id IN (${marks}) AND state='completed' ORDER BY meal_id,created_at,id`, ids),
]);
```

`meals` 只有一张表用 `id`，其余用 `meal_id`，分组后复用现有的 `mealPayload()` 纯函数即可，不需要改协议。

顺带一个发现：`:92` 的 `SELECT` 取了 `result_json`，但 `:79` 的映射只保留 `id/meal_id/photo_id/created_at/updated_at`，**这个大字段读回来就被丢掉**。删掉它即可（上面的 SQL 已经删了）。

---

#### 🟡 P1-2 每打开一次餐食详情，解密 3 次 Keystore

**位置**：`src/application/mealDetail.ts:57` → `apiKeyStore.ts:56-70`

**现象**：详情页 8 个并发读取里有一项是 `deps.verifiedKeyInstance()`，只为算出一个布尔值 `consentMatches`（"这条记录的费用授权是不是当前这把 Key 给的"）。而 `readVerified()` 每次都 `Promise.all` 读 3 个 `SecureStore` 项（Key、instance、verified_at），每次都是一次 Android Keystore 解密。

**为什么重要**：详情页是最高频的二级页面。为了显示一个布尔值付 3 次原生加密调用，在低端机上单次 1–5ms，冷启动首次可能更久。

**建议**：缓存 **instance id**（它不是密钥，只是一串随机 UUID，用来标识"哪一次 Key 写入"），不缓存 Key 本身。

```ts
let cachedInstance: string | null | undefined;

async function verifiedInstance(): Promise<string | null> {
  if (cachedInstance !== undefined) return cachedInstance;
  cachedInstance = (await readVerified())?.instance ?? null;
  return cachedInstance;
}
```

失效点只有三个：`save()`（先置 `pending` 再写新 UUID）、`remove()`、`markVerified()`。三处都在同一个文件里，改完 `cachedInstance = undefined` 即可。`loadVerified()` 保持现状（注释里"不做内存缓存"的约束针对的是 Key 明文，继续遵守）。

---

#### 🟡 P1-3 识别任务每个任务解密 9 次 Keystore

**位置**：`src/application/jobRunner.ts:175`、`:195-198`、`:206-207`、`:335-336`

**现象**：每领一个任务要读三次 Key：

| 位置 | 调用 | 次数 |
|---|---|---|
| `doRun` 开头 `deps.keys.loadVerified()` | 读 Key + instance + verified_at | 3 |
| `claimNextJob(..., validate)` → `keyMatches()` → `loadVerified()` | 同上 | 3 |
| `reserveRequest(..., validate)` → `keyMatches()` → `loadVerified()` | 同上 | 3 |

一次队列跑 10 个任务 = 90 次安全存储读取，全部发生在"点了识别、等第一个字节"的那几秒里。

**建议**：在一次 run 的生命周期内复用已读值。`keyMatches` 的语义是"发送前 Key 没被换过"，只要在 run 开始时读一次、之后每次比对缓存值仍然成立（Key 被换掉时 `save()` 会改写存储，缓存需要随之失效——P1-2 的失效钩子可以一并覆盖）。

```ts
const { key: apiKey, instance } = await deps.keys.loadVerified();   // 一次
const keyMatches = async () => {
  const current = await deps.keys.loadVerified();                    // 仍需校验
  return current.instance === instance && current.key === apiKey;
};
```

如果不想改动 `keyMatches` 的强校验语义（每次真读），至少把 `claimNextJob` 与 `reserveRequest` 的两次 validate 合并为一次：两者都在同一个 `withKeyGate` 内、中间只隔一个事务，第二次读到的必然是同一份数据。

---

#### 🟡 P1-4 321 张封面共约 24MB 全部打进本地包

**位置**：`src/features/recipes/recipeCovers.generated.ts`、`assets/recipes/`

**现象**：`assets` 目录 25MB，其中 321 张 webp 共 24MB（单张 64–92KB），全部通过 `require()` 静态引用。托管构建已经通过 `metro.config.js` 的 `resolveRequest` 换成远端资源（`remoteRecipeAssets.ts`），但本地 APK 仍然背着整包。

**影响**：不直接影响运行时帧率（列表用 `resizeMethod="resize"` 在解码阶段就缩放，`windowSize={5}` 也限制了常驻张数），影响的是安装包体积与首屏前 321 个 asset 的注册成本。

**建议**：导入脚本生成两档尺寸 —— 网格 320px（≈15KB/张，总 5MB）、详情 720px。网格用小的、详情用大的，仍可完全离线。

---

#### 🟡 P1-5 读被长写阻塞，是结构性问题

**位置**：`src/infrastructure/persistence/sqlDatabase.ts:37-71`

**现象**：所有 `exec/run/get/getAll` 都过同一条 promise 链；写事务用 `BEGIN IMMEDIATE`。只要有一个写事务超过一帧的预算，紧随其后的读就全部排队。注释里已经写明这是有意设计（避免 UI 写入与后台任务写入交错），P0-2/P1-1 都是在缓解它的症状。

**建议**：如果后续数据量再涨（5000 餐以上或批量补记常态化），值得给读路径开**第二条只读连接**：WAL 已开启（`migrations.ts:512`），读写可以真正并发。约束是只读连接只能跑 `BEGIN DEFERRED`，且 `wal_autocheckpoint` 下写连接仍要定期 checkpoint。这一项改动面比前四项大，建议放到最后，先用实测确认收益再动。

---

#### 💭 小项汇总

| # | 位置 | 问题 | 建议 |
|---|---|---|---|
| N1 | `cloudSync.ts:121` | `getStatus()` 对整个 `sync_outbox` 做 `SUM`，每次进设置页/启动都全表扫 | 加 `WHERE state IN ('pending','isolated')`，或给 `state` 建索引（现有 `idx_sync_outbox_pending(state,updated_at)` 已可用，显式写条件即可命中） |
| N2 | `dashboardRepository.ts:112` | `SELECT * FROM nutrition_plans` 只为取 4 个数值，却把 `input_json` / `calculation_json` 一起读出来 | 显式列：`kcal_target,protein_g,fat_g,carbs_g,method_version` |
| N3 | `ui/moonlight/theme.tsx:27` | Provider 的 `value` 是内联对象，父组件每次渲染都会让全部消费者失效 | `useMemo` 包一层 |
| N4 | `features/records/RecordsScreen.tsx:107-139` | 全天记录用 ScrollView 渲染，非虚拟化 | 当前单日量级（≤20）可接受；批量补记后若出现 40+ 条再换 FlatList |
| N5 | `features/recipes/RecipesScreen.tsx:212` | `renderItem` 为内联箭头且卡片未 `memo`，`extraData` 变化会重渲染所有可见卡 | 抽成 `memo` 的 `RecipeCard`，props 只传 `item/cardWidth/dish/hidden` |
| N6 | `App.tsx:97` | `minSelectableDate` 每次渲染新建，作为 prop 传给 Records/AlbumBackfill | `useCallback` + 依赖 `dateFloorSources/homeRecordDates/recordsData.dates/today` |
| N7 | `migrations.ts:516` | `cache_size = -8000`（8MB） | 3000 餐以上可考虑 16MB；收益小，最后再做 |

---

### 四、已确认的良好设计（不建议改动）

这一节不是客套，每一条都对应上面的实测或代码证据。

1. **索引与查询计划是对的**。`EXPLAIN QUERY PLAN` 显示 `listActiveMeals` 全部走索引（`idx_meals_captured` / `sqlite_autoindex_meal_photos_1` / `idx_meal_photos_meal` / `idx_ai_jobs_photo`），唯一的 `USE TEMP B-TREE` 是 50 行的最终排序。`meal_days` 预聚合表把"最近有记录的日期"从全表 DISTINCT 降到一次主键范围扫描（0.05ms）。
2. **心跳是分层的，不是无脑轮询**。识别中 2s、空闲 30s；空闲时先用 `inFlightJobSignature`（一条 `COUNT/MAX` 查询）判断状态有没有变，没变就不刷 UI；离线时连队列唤醒都跳过（`useAppLifecycle.ts:79`）。这是移动端省电的正确做法。
3. **增量刷新而不是整页重载**。`jobRunner` 只在 SQLite 状态真的变了之后回调 `onRecordsChanged(mealId)`，`useJobQueue` 再把同一批通知合并成一次（200ms 窗口 / 500ms 上限），首页、记录页、详情页各自只刷自己需要的部分。
4. **照片链路的内存边界清楚**。压缩到 2048px 主图 + 320px 缩略图；Android 走原生 `saveImageRef` 避免大图过 JS 桥；base64 缓存**同时限制张数（2）和字节数（8MB）**，并在删除照片时主动失效。
5. **幂等与费用边界**。`client_op_id` UNIQUE 覆盖进程重启后的重放；`validate` 回调被放在写锁之外、写入前再校验一次；`attempts/lease/consent` 三张表把"可能已收费"和"确定未发送"分开处理。这部分是这类 App 最容易出事的地方，做得很克制。
6. **启动路径的取舍正确**。首屏前只做队列依赖的恢复，目录遍历与孤儿回收放到 `deferredStartupMaintenance`（`keyAndMaintenance.ts:114`），并且失败不影响使用。

---

### 五、优化路线图

按"收益 / 风险"排序，建议分三次提交，每次独立可验证。

#### 第一步（低风险，体感最直接）

- P1-2 + P1-3：instance 缓存，去掉详情页与任务循环里的重复 Keystore 解密。
- N1、N2、N3、N6：四个一行级改动。

验证：`npm run typecheck && npm run lint && npm test`；真机观察详情页打开耗时与"点识别到首个请求"的间隔。

#### 第二步（中等风险，需要回归同步）

- P0-2 + P1-1：清单构建与脏数据序列化改为"分批 + 批量 IN 查询"。
- 顺手删掉 `serializeEntity` 里被丢弃的 `result_json`。

验证：`__tests__/cloud-sync-repository.test.ts` 全绿（该文件已覆盖清单完整性与幂等）；再用附录 A 的探针复测 3000 餐，期望从 178ms 降到 30ms 以内、脏数据序列化从 10ms 降到 3ms 以内。**重点回归**：分批后中途 `kill` 进程，重启应能继续（`prepareInitialManifest` 幂等）。

#### 第三步（结构性与包体）

- P0-1：manifest 拆列（与第二步同一个文件，建议紧随其后）。
- P1-4：封面双尺寸，APK 预计减重 ~19MB。
- P1-5：读连接（仅在实测确认仍被写阻塞时再做）。

---

### 六、未覆盖范围与局限

- **未在真机运行**。所有耗时来自桌面 `node:sqlite` 内存库；Android 的 `expo-sqlite` 通过 JNI 逐条语句调用，小语句密集的路径（P1-1）相对开销会比桌面更高，趋势一致但倍数未实测。
- **未跑 UI 测试与密钥扫描**（`test:ui`、`scan:secrets`、`audit`），也未构建 APK；本报告的"无阻塞项"结论只覆盖静态阅读与 Node 测试。
- **后端只审了热路径**：`health_sync.py` 的 push/pull/apply 与 `queue.py` 的领取/收尾。观察到 `push` 对每个 operation 有 4–6 次独立查询（`db.get(HealthSyncOperation)`、`HealthRecord`、`version`、`archive`/`append`），50 条一批约 250–300 次往返；当前 MVP 规模下不是瓶颈，若上量可改为按 batch 预取。
- **未评估**：Android 原生模块（`modules/photo-temp`）、构建插件（`plugins/withAndroid*`）、`scripts/` 下的工具链。

---

### 附录 A：测量方法

三组数据用同一套方式得到：`node:sqlite` 内存库 → 跑真实的 `migrate()` → 直接调用仓库里的导出函数（不是手写等价 SQL），避免"测了个假查询"。

**规模**：3000 餐（每餐 1 张照片、1 个完成的任务、3 个食物项，其中 10% 额外带一个已采纳的纠正任务）、今天 30 餐、20 条未完成任务、1 行 `sync_state`。

**关键结论的复现方式**：

```ts
// ① manifest 与首次上云
await prepareInitialManifest(db, now);            // 3000 餐 → 178ms
SELECT length(bootstrap_manifest_json) FROM sync_state;  // → 6.32MB

// ② 脏数据序列化
UPDATE sync_outbox SET payload_json = NULL;       // 标记 200 行
await serializeDirtyOutbox(db, now);              // → 9–11ms

// ③ 状态行读取
SELECT * FROM sync_state WHERE id=1;              // → 1.16ms（清单 7.5MB）
SELECT id,owner_user_id,...,updated_at FROM sync_state WHERE id=1;  // → 0.05ms
```

**取数**：每个操作预热后重复 20 次，取 p50 与 p90；写路径每次使用新的 `clientOpId` 避免命中幂等短路。

---

### 附录 B：改动影响面

| 问题 | 涉及文件 | 预估改动 |
|---|---|---|
| P0-1 | `cloudSyncRepository.ts`、`cloudSync.ts` | ~20 行（列常量 + 类型 + 1 处判断） |
| P0-2 | `cloudSyncRepository.ts` | ~40 行（分批循环 + yield） |
| P1-1 | `cloudSyncRepository.ts` | ~50 行（批量查询 + 分组） |
| P1-2 | `apiKeyStore.ts` | ~10 行（缓存 + 3 处失效） |
| P1-3 | `jobRunner.ts` | ~10 行（合并 validate 或复用已读值） |
| P1-4 | `scripts/import-recipes.ts`、`recipeCovers.generated.ts`、`assets/recipes/` | 脚本改动 + 资源重生成 |
| N1–N7 | 见小项表 | 每项 1–5 行 |

除 P1-4 需要重新生成资源外，其余全部落在 TypeScript 层，且都有现成测试覆盖（`__tests__/cloud-sync-repository.test.ts`、`__tests__/` 下的任务与详情用例）。


---

<a id="report-code-review-2026-11-26-0-4-2"></a>
## 轻食记（0.4.2 / `fd0fe3c`）全量代码质量与安全审查报告

- **审查日期**：2026-11-26（Asia/Shanghai）
- **审查对象**：`/Users/initial512/Desktop/AI健康APP`（`master` 分支，基线提交 `fd0fe3c50388ab8c799cab2ff4f95a9ba9039bcb`，版本 `0.4.2` / Android `vc56`）
- **冻结基线状态**：`0.4.1 / vc55` 冻结候选（`47b9f5a`）及现存工作区未提交改动均保持原样，本轮严格执行只读审查与隔离验证，未修改任何业务源码。
- **工作区说明**：审查期间工作区存在并行进行中的未提交 UI 重构（涉及 `AccountScreen.tsx`、`authValidation.ts`、`MealResultScreen.tsx`、`MealRoute.tsx`、`mealRepository.ts`、`useRecipeSession.ts` 等 20 余文件）。本文**全部缺陷均以已提交基线 `fd0fe3c` 为锚点核对行号**；仅存在于工作区未提交改动中的观察项会显式标注「仅当前工作区」。

---

### 一、执行摘要与发现统计

本次独立全量审查覆盖全部第一方源码（FastAPI 后端 28 个应用模块 + 15 个迁移脚本 + 运维/部署配置、React Native/Expo 客户端 219 个源码模块、Android Kotlin 原生模块 `photo-temp` / `native-config`、5 个 Expo 配置插件、构建/审计脚本及前后端全量测试套件），并对高风险问题在隔离环境中完成了最小化复现验证。

| 严重程度 | 数量 | 核心风险领域 |
| --- | ---: | --- |
| **Critical** | 2 | 香港反代与 Uvicorn 信任边界失配导致全站认证限流击穿；0.4.2 照片备份无配额/格式校验且 `/photos/verify` 存在 200 MiB 内存与锁放大（可致 OOM 与磁盘耗尽） |
| **High** | 16 | 0.4.2 照片删除冲突脑裂、云同步代次切换数据复活、`clearAllData` 跨模式跳过删库、`linearSuperseded` 丢失本机编辑、`AccountSession` 令牌轮换 TOCTOU 销毁新令牌、未认证 4 槽位 DoS、用户取消 AI 触发全站熔断、`RealVisionProvider` 绕过 `LIVE_NETWORK_APPROVED` 门禁、PG 预算授权与 Worker 死锁、托管任务不可中止卡死维护锁 60s、维护锁旁路、`useJobQueue` 并发吞通知、`AccountBoundary` 无锁删数据集、`expoFileOps.writeVerified` 零覆盖缺陷与生产包打入 `mock.ts`、`PhotoTempModule` 泄漏文件锁滞留 EXIF 原图、PG 并发测试在 SQLite 下静默跳过 |
| **Medium** | 19 | 0.4.2 恢复缺缩略图与 `MealThumbnail` 卡死占位图、设置页重复触发 3 轮全量校验与长事务回滚不一致、食谱缓存无限增长与多余云同步触发、跨代次 `operation_id` 重放、同步接口会话撤销 TOCTOU、`Auth.purge` 并发 500、`validate_payload` 递归栈溢出 500、Argon2id 持锁持连接、香港 `ENVIRONMENT=test` 与 `/health/ready` 探活不全、容器/Caddy/Worker 优雅停机缺口、`decode_jpeg` 失效、`/cancel` 预抢全局锁、心跳遇错永久退出、`budget_policy` 幻读与全历史锁、`AccountSession` 状态不通知 UI、托管队列恢复漏描述/饥饿/残标记、同步复活餐食与保留清理缺陷、`RecordsDataController`/`MealRoute` 状态卡死与串餐、前端生命周期/动画/双点竞态、Android 明文流量/深链/脚本与契约漂移 |
| **Low** | 10 | 运维脚本单批退出与优雅停机、时间边界、合并后体积复检、错误码映射、NUL 字节 503、`FileTestMailbox` `/tmp` 路径、客户端细粒度逻辑与锁/资源边界、iOS 恢复触发失效、无用依赖 `@react-native-community/datetimepicker` |
| **Info** | 5 | 休眠密码重置路由、冗余索引与 Y2038 整数时间戳、`TRUNCATE` 触发器缺口、工作区临时 `blat` 文件及未提交 UI 重构漂移 |

> **核心结论**：项目在安全意识、密钥托管、加密信封（AES-256-GCM + AAD）、单次派发幂等及 0.4.1 性能约束方面具备明显高于一般 MVP 的工程水准；但 **0.4.2 新增的照片云存储/缓存链路、云同步异常恢复路径、香港 Docker/Caddy 边界配置及客户端并发状态机** 中仍存在多个可在生产或异常并发下引发全站不可用、数据复活/脑裂或磁盘/内存耗尽的实质性缺陷，**不宜在修复 P0/P1 项之前直接发布 0.4.2**。

---

### 二、0.4.2 专项审查核查结论（照片云存储、缓存清理与食谱持久化缓存）

下表逐条回答 0.4.2 专项审查的 10 项核心关注点，并索引至正文对应问题编号：

| # | 核查项 | 结论 | 详细依据与关联缺陷 |
| --- | --- | --- | --- |
| 1 | 未授权历史照片是否可能被意外上传或清除 | **通过（设计成立）** | SQLite v16 触发器 `queue_new_photo_backup`（`migrations.ts:520-524`）仅对「已存在 `meal_photo_backup_consent` 之后新插入」的 `meal_photos` 写 `meal_photo_backup`；历史照片不在该表中，既不会进入上传队列（`mealPhotoCloud.ts:141-146`），也不会通过 `eligible()`（`mealPhotoCloud.ts:256-261`）被清缓存删除。需注意：若用户对单张已上传照片在另一端通过下载恢复，`download()`（L247）会在本机写入 `meal_photo_backup`，此行为针对已云端存在的照片，未涉及未授权历史照片。 |
| 2 | 服务端持久化成功的确认是否可靠 | **基本可靠，但有性能与边界缺陷** | 服务端 `upload()` 在同一事务写入 `MealPhotoChunk` 并递增 `received`，收满 `byte_size` 时解密全部块计算 SHA-256（`meal_photos.py:268`），校验失败则清空分块重置 `received=0`；客户端 `confirmedCache()` 在清除前额外调用 `/v1/sync/photos/verify` 复核。**但存在两项问题**：① `/photos/verify` 未去重且每批最多 25 张全量解密（`CRIT-02`）；② `clearCache()` 在 `withMaintenance` 之外调用 `confirmedCache()` 且与后台同步/删照存在锁边界缝隙（`HIGH-11`、`MED-02`）。 |
| 3 | 清除缓存是否存在误删唯一照片副本的风险 | **单设备低风险，跨并发/事务异常存在不一致风险** | 未确认备份的照片不会被 `eligible()` 选中；`processCache()` 清除前校验 `digests.get(id) === sha256` 及磁盘文件 `size`/`sha256`。**但存在两处隐患**：① `processCache()` 将整批文件 `unlink` 放在同一个 SQLite 写事务内（`mealPhotoCloud.ts:290-309`），中途任意异常会回滚 SQLite 状态为 `local_saved`，而先前文件已被删除（`MED-02`）；② 跨设备若在 `confirmedCache()` 与 `processCache()` 窗口内重置云端且尚未同步，本地虽已清除但随后同步也会因 `generation_changed` 重置本机。 |
| 4 | 正在上传、下载、识别或编辑的照片是否受到保护 | **部分保护，存在缺口** | `available` SQL（`mealPhotoCloud.ts:23-30`）排除了 `queued/retry_wait/processing` 任务、待确认 `append_review`/`replace_review`、待处理 `retake_operations` 及共享 `relative_path`，且 `eligible()` 排除了 `this.active` 与 `this.downloads`。**缺口**：① 未排除 `retiredReplaceJob`（`LOW-07`）；② `removeMealPhoto()` 无法感知 `photoCloud.active`/`downloads` 且绕过 `withLocalActivity`（`HIGH-11`）；③ 缓存清除后用户离线对 `failed_final` 餐食点重试/纠错会因本地文件缺失失败，未提示需联网恢复。 |
| 5 | 断点续传是否存在重复写入、文件损坏及跨账号问题 | **跨账号隔离良好；存在格式缺失与客户端内存/覆盖边界** | 服务端按 `(user_id, meal_id, photo_id, offset)` 主键与 `offset == row.received` 严格顺序写入，密文 AAD 绑定 `(user_id, "meal_photo", meal_id, offset, photo_id)`，跨账号隔离严密；但服务端不校验内容为真实图片（`CRIT-02`），客户端 `upload()` 整文件 `readBase64`、`download()` 整文件 `chunks.join('')` 在 8 MiB 上限下存在 ~21–42 MiB 内存峰值，且 `expoFileOps.writeVerified` 在目标文件已存在时 `temp.move(target)` 存在失败风险（`HIGH-14`）。 |
| 6 | 下载时的大小与 SHA-256 校验是否完整 | **业务调用完整，底层实现存在薄弱点且零真机适配单测** | `mealPhotoCloud.ts:219-221` 校验每块 `offset/data.length/sha256/byte_size`，`writeVerified()` 落 `.part` 临时文件后校验 `temp.size === size && hash.startsWith(sha256)`。但 `expoFileOps.writeVerified` 使用 `startsWith` 而非按模式严格匹配 64 位摘要（传入空串将恒真）、`ensureDir` 在无 `/` 路径下行为异常，且全量单测只测了 Node 替身 `nodeFileOps`，从未执行 `expoFileOps.ts:77-99`（`HIGH-14`）。 |
| 7 | 云端照片删除、注销及孤立文件清理是否可靠 | **注销可靠；单张照片删除存在冲突脑裂** | 账号注销（`auth.py:465` → `delete_user_sync` → `purge_photos`）与云端重置在同一事务物理删除 `MealPhotoChunk` 与 `MealPhotoBackup`；整餐删除在服务端调用 `purge_photos`。**严重缺陷**：当本机删除单张照片同时餐食发生同步冲突时，服务端保留旧照片字节，客户端 `applyMeal` 又跳过 `local.status === 'deleted'` 且清空 `sync_outbox`，造成**本机已删而云端及他端永久残留**的脑裂（`HIGH-01`）；另 `clearAllData` 漏清 `meal_photo_file_deletions` 表（`LOW-07`）。 |
| 8 | PostgreSQL 照片存储是否引入新的长事务、内存放大及磁盘耗尽风险 | **存在显著高危风险（已复现）** | ① 零每用户/全局字节或张数配额，零图像格式校验，单账号即可填满香港 29.5 GiB 磁盘（`CRIT-02`）；② `/photos/verify` 未去重且每请求可解密 25×8 MiB = 200 MiB，全程持 `users FOR UPDATE` 长事务并占满 4 个全局槽位，极易打爆 `api` 容器 `512m` 内存上限（`CRIT-02`、`HIGH-06`）；③ 删除 `BYTEA` TOAST 仅标死元组不立即归还 OS 空间，高熵密文不可压缩且放大 WAL。 |
| 9 | 食谱缓存是否存在过期、损坏、更新失败和无限增长问题 | **存在无限增长、残留文件与多余同步触发** | 5 分钟 TTL、损坏 JSON 容错、封面 SHA-256 前缀校验与版本更新失败保留旧封面均已实现；**缺陷**：① `app_settings` 食谱详情与 `recipe-covers/*.webp` 无条目数/体积上限、无 LRU/TTL 淘汰、下架食谱永不清理（`MED-03`）；② `clearAllData` 删 `app_settings` 却遗留 `recipe-covers/*.webp` 孤立文件；③ 走 `instrumentCloudSyncWrites` 包装库，每次看食谱都触发多余云同步 `/v1/sync/pull`；④ 缺 `Content-Length` 时 `arrayBuffer()` 无流式字节上限。 |
| 10 | 是否破坏 0.4.1 已完成的性能优化及数据一致性保障 | **存在局部回退** | ① `photoCloud.restore()` 只恢复主图不重建 `.thumb.jpg`，导致回看后的餐食在首页/饮食页每次退化解码 2048px 全图，且 `MealThumbnail` 卡死占位图、恢复后不刷新列表快照（`MED-01`）；② 打开「通用设置」即自动触发全量 `/photos/verify`，清除缓存再触发 2 轮（`MED-02`）；③ `instrumentCloudSyncWrites` 在管理模式下叠加 `due_check` 形成每 30 秒双次 `/v1/sync/pull`（`LOW-06`）。 |

---

### 三、全量审查发现详情

> **证据可信度标注说明**：
> - **已确认（隔离复现）**：已在隔离环境通过 Python / Node 最小化脚本或 `apkanalyzer` 实测复现。
> - **已确认（代码与调用链验证）**：已逐行通读源码及全部调用方、约束与配置交叉确认。
> - **待复核**：需特定外部/真机运行时环境进一步确认的观察项。

---

#### A. Critical 级别问题（2 项）

##### [CRIT-01] 香港反代 Caddy → Docker Bridge 与 `--forwarded-allow-ips=127.0.0.1` 失配，导致全站共享单一 IP 限流桶（40次/15分钟）
- **严重程度**：Critical ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`backend/compose.yaml:19`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/compose.yaml#L19)
  - [`backend/ops/hk/Caddyfile:19`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/Caddyfile#L19)
  - [`backend/ops/hk/compose.yaml:36-37`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/compose.yaml#L36-L37)
  - [`backend/ops/hk/compose.release.yaml:16-17`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/compose.release.yaml#L16-L17)
  - [`backend/ops/hk/check_release_config.py:22-23`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/check_release_config.py#L22-L23)
  - [`backend/app/auth.py:68-102`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/auth.py#L68-L102)
- **相关代码与实际调用链**：
  `Caddy (宿主机) -> reverse_proxy 127.0.0.1:8000 -> Docker bridge NAT (源 IP 变为 172.x.0.1) -> uvicorn ProxyHeadersMiddleware(trusted_hosts=["127.0.0.1"]) -> auth.rate()`
  ```yaml
  # backend/compose.yaml:19 (默认 bridge 网络，非 host 模式)
  ports: ["127.0.0.1:${M1_API_PORT:-8000}:8000"]
  # backend/ops/hk/compose.release.yaml:16-17
  - --proxy-headers
  - --forwarded-allow-ips=127.0.0.1
  ```
  ```python
  # backend/app/auth.py:70-71
  peer = request.client.host if request.client else "unknown"
  limits = [(action + ":ip:" + peer, 40), (action + ":subject:" + subject, 8)]
  ```
- **问题产生原因**：
  `api` 容器运行在 Docker 默认 bridge 网络下，通过 `127.0.0.1:8000:8000` 暴露端口。宿主机 Caddy 转发至 `127.0.0.1:8000` 后，经 `docker-proxy` / bridge DNAT 进入容器的 TCP 对端地址是 Docker 网桥网关 IP（如 `172.18.0.1`），而非容器内部的 `127.0.0.1`。Uvicorn `ProxyHeadersMiddleware` 仅当 `client_addr[0] in trusted_hosts` 时才解析 `X-Forwarded-For`，因此会静默忽略 Caddy 注入的所有转发头，导致所有请求的 `request.client.host` 恒为网桥网关 IP。（对比 `ops/staging/compose.yaml:33-39` 为容器内 Caddy 分配了静态 IP 并精确放行该 IP。）
- **触发条件及影响范围**：
  1. **正常业务自触发故障**：`access_ttl_seconds=600`（10 分钟），仅超过 27 名活跃用户在线即会在 15 分钟内耗尽 `refresh:ip:<gateway>` 的 40 次配额，触发全站大规模 `429 rate_limited`。
  2. **极低成本未认证全站 DoS**：任意外部攻击者在 15 分钟内发送 41 次失败登录/注册/刷新请求，即可将全站所有用户锁定在登录、注册、令牌刷新之外长达 15 分钟。
- **复现或验证证据**：
  在 `backend/.venv` 中直接调用 `uvicorn.middleware.proxy_headers.ProxyHeadersMiddleware(app, trusted_hosts=["127.0.0.1"])`，传入 `client=("172.18.0.1", 50000)` 与 `X-Forwarded-For: 203.0.113.5`，实测输出：
  `Bridge peer 172.18.0.1 with trusted_hosts=['127.0.0.1'] -> observed client: 172.18.0.1`（完全未解析真实客户端 IP）。
- **建议修复方案**：
  - 将 Caddy 纳入 Compose 专用固定子网并使用静态 IP（参考 `ops/staging`），或为 Compose bridge 定义固定子网/网关并将 `--forwarded-allow-ips` 精确配置为该网桥网关 IP（严禁使用 `*`）。
  - 在 `ops/hk/Caddyfile` 中显式覆盖与清理转发头：`header_up X-Forwarded-For {http.request.remote.host}`、`header_up -Forwarded`、`header_up -X-Real-IP`。
  - 同步更新 `check_release_config.py:23` 与 `test_review_regressions.py:121`，并在发布前做双源 IP 限流隔离探测。
- **修复风险及优先级**：**P0（0.4.2 发布前必解）**。修复需同步核对香港主机网络拓扑，修改不当若误配 `*` 会引入 IP 伪造绕过限流风险，须配合精确单一可信代理 IP 与 Caddy 覆写头。

---

##### [CRIT-02] 0.4.2 照片备份与同步快照无存储配额/格式校验，且 `/v1/sync/photos/verify` 存在 200 MiB 内存/CPU/锁放大（可致容器 OOM 与磁盘耗尽）
- **严重程度**：Critical ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`backend/app/meal_photos.py:27, 142-192, 226-319`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/meal_photos.py#L27)
  - [`backend/app/health_sync.py:97-106, 231-269, 849-858`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/health_sync.py#L231-L269)
  - [`backend/ops/hk/compose.yaml:5, 43`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/compose.yaml#L5)
  - [`backend/ops/hk/MEAL_PHOTO_STORAGE_0.4.2.md:3, 15`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/MEAL_PHOTO_STORAGE_0.4.2.md#L3)
- **相关代码与实际调用链**：
  `POST /v1/sync/photos/upload` → `authorize()`（`locked_active_user` + `authorized_head` 双重锁 `User FOR UPDATE`）→ 无配额无图像校验直接存 8 MiB 加密块；
  `POST /v1/sync/photos/verify` → 同一事务持 `User FOR UPDATE` + 占全局 `photo_storage_slots` → 循环 25 个 `PhotoRef`（不去重）→ `verified()` 拉取全部 `MealPhotoChunk` 并逐块 AES-256-GCM 解密计算 SHA-256；
  `POST /v1/sync/bootstrap`（`snapshot_id=None`）→ 无上限复制用户全部 `HealthRecord` 至 `HealthSyncSnapshotItem` 且永不清理。
  ```python
  # backend/app/meal_photos.py:297-315
  @router.post("/photos/verify")
  def verify(body: Annotated[list[PhotoRef], Field(min_length=1, max_length=25)], who=Depends(principal)):
      ...
      with Session(sync.engine) as db, db.begin():
          authorize(db, who, body[0])  # 持 users FOR UPDATE 直至 25 张全解密完成
          for photo in body:           # 未对 photo_id 去重
              key, row = find(db, user_id, photo)
              if verified(db, key, row):  # 全量读取并 AES-GCM 解密最高 8 MiB/张
                  confirmed.append(str(photo.photo_id))
  ```
- **问题产生原因**：
  1. **零存储配额 & 零图像校验**：`upload()` 仅限制单张 `<= 8 MiB`，既无单用户总字节/张数配额，也无全站存储硬上限，且不像 AI 接口调用 `decode_jpeg()`，接受任意二进制数据。香港服务器 `/dev/vda3` 剩余仅 `29.5 GiB`（与 `/var/lib/docker` 和 `/var/backups` 共盘），净预算仅约 `9.8 GiB`。
  2. **40,000x 放大 & OOM / 长事务锁**：`/photos/verify` 接受 25 条重复指向同一张 8 MiB 照片的引用（请求体仅 ~5 KB），单请求强制 PostgreSQL + FastAPI 读取并解密 200 MiB 数据（`db.scalars(...)` 无 `yield_per` 整批拉入进程内存），在 `api` 容器 `mem_limit: 512m` 下仅需 2–3 个并发请求即可触发 OOM Killer，同时长时间持有 `User FOR UPDATE` 阻塞该账号所有认证与同步请求。
  3. **同步快照表无限膨胀**：`HealthSyncSnapshot` / `HealthSyncSnapshotItem` 无单设备上限、无限流且从未纳入任何定时清理任务（即便 `/v1/sync/reset` 也保留 `HealthSyncSnapshot` 元数据行），恶意或故障客户端反复调用 `bootstrap` 可按 $N \times K$ 倍数膨胀 PostgreSQL。
- **触发条件及影响范围**：
  任意可自注册账号（`/v1/auth/register` 无需邮箱验证）即可：① 上传任意 8 MiB 二进制填满香港 29.5 GiB 磁盘致 PostgreSQL 与整机宕机；② 用 5 KB 请求触发 200 MiB 解密致 `api` 容器 512 MiB OOM 崩溃；③ 反复 `bootstrap` 膨胀快照表。正常多照片用户打开「通用设置」也会触发高负载长事务（见 `MED-02`）。
- **复现或验证证据**：
  在隔离 SQLite TestClient 中实测：
  - 上传非图像字节 `b"NOT-A-JPEG-ARBITRARY-BINARY-BLOB" * 10` 返回 `200 {'offset': 320, 'complete': True, ...}`。
  - 向 `/v1/sync/photos/verify` 发送 `[ref] * 25`（同一照片重复 25 次），返回 `200` 且 `len(confirmed) == 25`，服务端执行了 25 次全量分块读取与 AES-GCM 解密。
- **建议修复方案**：
  - 为 `meal_photo_backups` 增加单用户配额（如总字节上限 200–500 MiB、总张数上限）与全局字节水位硬熔断，超限返回 `429`/`507`；上传首块或完成时校验真实 JPEG/WebP 魔数与可解码性。
  - 在 `/photos/verify` 对 `PhotoRef` 去重；将完整性校验收敛到上传完成瞬间并落库 `verified_at`/`complete` 标记（`/verify` 改为只读核对元数据 + 块计数/总长，无需每次重解密 200 MiB），或至少流式分块并限制单次校验总字节且改用 `FOR KEY SHARE` / 无锁快照读取，移除 `authorize()` 对 `User` 的重复加锁。
  - `bootstrap()` 创建新快照时清理同 `(user_id, device_id)` 旧快照，并在 `account_maintenance` 中增加过期快照（如 24h）批量清理与 `/bootstrap` 限流。
- **修复风险及优先级**：**P0（0.4.2 发布前必解）**。配额阈值需与产品策略对齐；若 `/verify` 改为元数据校验，须确保块完整性受数据库事务与外键 `CASCADE` 保障（服务端磁盘静默位翻转概率远低于 200 MiB OOM 风险，或可抽样/低频离线巡检）。

---

#### B. High 级别问题（16 项）

##### [HIGH-01] 0.4.2 单张照片删除在健康同步冲突路径下永久脑裂（云端照片字节永不删除）
- **严重程度**：High ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`health-ai-app/src/application/mealPhotoCloud.ts:315-332`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/mealPhotoCloud.ts#L315-L332)
  - [`health-ai-app/src/application/cloudSync.ts:418-434`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/cloudSync.ts#L418-L434)
  - [`health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts:311-325`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts#L311-L325)
  - [`backend/app/health_sync.py:480-505, 616-631`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/health_sync.py#L480-L505)
- **相关代码与实际调用链**：
  `removeMealPhoto()` → `meal_photos.status='deleted'` + 删本地文件 + 触发器写入 `sync_outbox` → 若同时设备 A 修改了该餐 `meal` 字段（如改餐别/时间），且设备 B 先推送了该餐修订 → 服务端 `merge()` 对 `meal` 键返回 `incompatible_changes` 冲突（不执行 `apply_photo_deletions`，服务端 `MealPhotoChunk` 保留）→ 客户端 `applyPushResults()` 删除 `sync_outbox` 并执行 `applyRemoteRecord(..., force=true)` → `applyMeal()` 命中第 316 行跳过 `local.status === 'deleted'`。
  ```ts
  // health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts:316
  if (local?.status === 'deleted' || (local?.status === 'local_saved' && remoteStatus !== 'deleted')) continue;
  ```
- **问题产生原因**：
  服务端 3-way merge 仅对 `MEAL_ITEM_FIELDS`（`foods`/`photos` 等）支持字段级合并，对 `meal` 顶层对象整体比较 `same(i, b)` / `same(c, b)`；一旦两端都改了 `meal` 元数据（哪怕只是 `updated_at`），整次推送直接以 `conflict` 拒收，服务端未提取 `incoming.photos` 中的删除意图。客户端收到冲突后删除 `sync_outbox`，但 `applyMeal()` 又不覆盖本地 `'deleted'` 状态，最终本机显示已删、服务端与其他设备永久保留该照片密文，且无任何待同步操作能重试。
- **触发条件及影响范围**：
  多设备并发编辑同一餐且其中一端删除单张照片（或单设备离线删照片+改餐别，另端同期改该餐）时必然触发。违反「删除照片同步到服务器和同账号设备」的隐私承诺。
- **复现或验证证据**：
  隔离 Node 复现输出：
  `5. CONFIRMED photo-delete conflict split-brain -> localPhoto.status: deleted outboxLeft: 0 serverPhotoStatus: local_saved`。
- **建议修复方案**：
  两层修复：① 服务端在 `HealthSync.apply()` 对 `meal` 冲突归档前，或通过独立照片删除意图/字段级合并 `meal` 元数据，确保单张照片删除墓碑（delete-wins）即使在餐食冲突时也能生效或被客户端保留重提；② 客户端 `applyMeal()` 遇到服务端仍为非删除态而本地为 `deleted` 的照片时（非整餐冲突复活场景下）重新将删除意图回填 `sync_outbox` 以基于最新 `revision` 重推。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。需与 `MED-16`（整餐冲突复活场景）区分处理，避免冲突复活后再次误删照片。

---

##### [HIGH-02] `CloudSyncController.handleFailure()` 静默吞掉 `clearLocal('generation_changed')` 错误并重置 `sync_state`，导致已清除旧代次数据复活
- **严重程度**：High ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`health-ai-app/src/application/cloudSync.ts:501-509`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/cloudSync.ts#L501-L509)
  - [`health-ai-app/src/infrastructure/accounts/nativeRuntime.ts:93`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/accounts/nativeRuntime.ts#L93)
- **相关代码与实际调用链**：
  `pull()/push()` 收到 409 `generation_changed` → `handleFailure()` → `clearLocal('generation_changed')` 抛出异常（例如此时 `clearCache` 或 `AccountBoundary` 正持有 `withMaintenance` 锁，或目录列举 I/O 失败）→ `.catch(() => undefined)` 吞错 → 无条件重置 `sync_state` 为 `bootstrap_complete=0, generation=0, last_status='idle'` → `schedule(0)` → 下一次 `cycle()` 执行 `prepareInitialManifest()` 将未清空的旧代次本地记录全部重新打包推入新代次云端！
  ```ts
  // health-ai-app/src/application/cloudSync.ts:503-508
  if (error instanceof AccountError && (error.code === 'generation_changed' || error.code === 'snapshot_changed')) {
    await this.clearLocal('generation_changed', null).catch(() => undefined);
    await this.db.runAsync(`UPDATE sync_state SET generation=0,cursor=0,bootstrap_snapshot_id=NULL,bootstrap_offset=0,bootstrap_complete=0,
      bootstrap_manifest_json=NULL,reset_pending=0,reset_operation_id=NULL,last_status='idle',last_error=NULL,retry_after=0,failures=0,updated_at=? WHERE id=1`, [this.now()]).catch(() => undefined);
    this.schedule(0);
    return;
  }
  ```
- **问题产生原因**：
  将破坏性本地清理失败用 `.catch(() => undefined)` 忽略，且随后把 `bootstrap_complete` 置 0 并进入常规初始清单上传路径。
- **触发条件及影响范围**：
  设备 A 重置全部云端数据后，设备 B 在维护锁占用（如正在清缓存）或文件扫描瞬态失败瞬间收到 `409 generation_changed`。直接导致**已删除的旧代次健康记录复活并污染新代次云端与所有同账号设备**。
- **复现或验证证据**：
  隔离 Node 复现输出：
  `3. CONFIRMED handleFailure swallowed clearLocal -> resurrected old-gen ops pushed to gen 2: 1 [ 'meal' ]`。
- **建议修复方案**：
  移除 `.catch(() => undefined)`；若 `clearLocal('generation_changed', null)` 失败，禁止修改 `bootstrap_complete=0`，而是持久化待清理状态并退避重试 `clearLocal`，在确认本地清理彻底成功前禁止执行 `prepareInitialManifest()` 与 `bootstrap()`。
- **修复风险及优先级**：**P0（0.4.2 发布前必解）**。修复影响面聚焦 `handleFailure()`，风险低、收益高。

---

##### [HIGH-03] `clearAllData()` 跨 `syncMode` 恢复时将前次 `scan_pending` 标记误判为损坏清单，静默跳过删库与删文件
- **严重程度**：High ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`health-ai-app/src/application/clearData.ts:24-34, 60-63, 104-112`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/clearData.ts#L104-L112)（对比 [`clearData.ts:138-143`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/clearData.ts#L138-L143)）
- **相关代码与实际调用链**：
  ```ts
  // health-ai-app/src/application/clearData.ts:108-112
  if (prior && !prior.completed) {
    if (prior.paths_json === pendingMarker) await scanAndClear(deps, undefined, syncMode);
    else await finishFiles(deps, prior);
    return;
  }
  ```
- **问题产生原因**：
  `clearAllData` 有三种扫描待办标记（`SCAN_PENDING`、`CLOUD_SCAN_PENDING`、`GENERATION_SCAN_PENDING`，均为 JSON 对象字符串），但第 109 行仅对比了当前 `syncMode` 对应的单个 `pendingMarker`。若前一次清理因 `listAllPhotos()` 失败遗留了另一种 `syncMode` 的标记，则落入 `else await finishFiles(deps, prior)`；`parsePaths()` 发现 JSON 对象不是 `string[]` 返回 `null`，`finishFiles()` 随即记录 `data_clear.manifest_corrupt`、将 `completed` 置为 `1` 并放行，**完全跳过数据库清除与照片删除**。此外，若前次 `local` 清理已提交文件数组但未删完文件，后续以 `cloud_reset` 调用 `clearAllData` 也会在 `finishFiles` 后直接返回而不更新 `sync_state`。
- **触发条件及影响范围**：
  一次 `cloud_reset` / `local` 清理在列目录阶段失败后，进程内再次以不同 `syncMode`（如 `generation_changed`）触发 `clearAllData()`。导致本机敏感健康数据与照片未被清除却被标记为已清空。
- **复现或验证证据**：
  隔离 Node 复现输出：
  `2. CONFIRMED clearAllData cross-syncMode bypass -> mealsLeft: 1 progress.completed: 1`（原餐食完好留存且进度被错误标记 `completed=1`）。
- **建议修复方案**：
  将第 109 行改为与 `resumeDataClear` 第 138 行一致，匹配全部三种扫描标记集合 `[SCAN_PENDING, CLOUD_SCAN_PENDING, GENERATION_SCAN_PENDING].includes(prior.paths_json)`；并在已有文件数组清单以新 `syncMode` 恢复时同步校正 `sync_state`。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。改动极小、风险极低。

---

##### [HIGH-04] `CloudSyncController.applyPushResults()` 以原始 `JSON.stringify` 判定 `linearSuperseded`，导致在途推送期间的本机编辑自冲突并被静默覆盖
- **严重程度**：High ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`health-ai-app/src/application/cloudSync.ts:424-439`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/cloudSync.ts#L424-L439)
  - [`health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts:55, 394-398`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts#L394-L398)
  - [`backend/app/health_sync.py:45-52, 359, 371`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/health_sync.py#L45-L52)
- **相关代码与实际调用链**：
  ```ts
  // health-ai-app/src/application/cloudSync.ts:427-434
  const linearSuperseded = !!superseded && !conflict && record.deleted === sent.deleted && JSON.stringify(record.payload) === sentJson;
  if (linearSuperseded) {
    await tx.runAsync(`INSERT INTO sync_entity_versions ...`, [..., result.revision, ...]);
  } else if (await applyRemoteRecord(tx, record, this.now(), conflict && unchanged) && conflict) { ... }
  ```
- **问题产生原因**：
  当实体在 `OP1` 推送在途时发生本地二次编辑生成 `OP2`（`superseded` 为真），`applyPushResults()` 依赖 `JSON.stringify(record.payload) === sentJson` 决定是否把 `sync_entity_versions` 推进到 `OP1` 的新修订号 `N+1`。然而：① 后端 `canonical()` / `seal()` 与 PostgreSQL JSON 序列化会按 `sort_keys=True` 重排键顺序，必然与客户端 `JSON.stringify` 的字段插入顺序不同；② 墓碑推送客户端发 `{"schema_version":1}` 而后端 `health_sync.py:359` 返回 `{}`；③ `apply_photo_deletions()` 会规范化 `photos`。任一情况都会令 `linearSuperseded === false`，进而走 `applyRemoteRecord(..., false)` 被本地 `OP2` 阻塞直接返回 `false`，`sync_entity_versions` 停留在旧版本 `N`；下一批推送 `OP2` 携带过期 `base_revision=N` 触发服务端 `conflict`，客户端随即将 `OP1` 以 `force=true` 写回覆盖掉用户的 `OP2` 编辑！
- **触发条件及影响范围**：
  用户在云同步推送某条餐食/健康档案/计划的几百毫秒窗口内连续编辑同一实体。直接导致**用户的合法本地编辑被服务端回传的旧版本静默覆盖丢失**。
- **复现或验证证据**：
  隔离 Node 复现（模拟服务端 `sort_keys=True` 键重排）输出：
  `CONFIRMED OP2 sent base_revision = 0 (expected 1; server is at 1 -> causes false conflict & overwrites edit!)`
  `CONFIRMED final local profile after self-conflict: { revision: 1, input_json: '{}' }`（用户编辑的 `revision: 2, {"weightKg":70}` 永久丢失）。
- **建议修复方案**：
  对 `record.deleted && sent.deleted` 直接视为线性后继；对非删除负载使用与键序无关的规范化深度比较（或由服务端在 `PushResult` 显式区分 `accepted` 无合并 vs `merged`）。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。修复局部、易于通过单测覆盖。

---

##### [HIGH-05] `AccountSession.persist()` TOCTOU 丢失更新竞态：可销毁新轮换 `refresh_token` 或写回已消费旧令牌
- **严重程度**：High ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`health-ai-app/src/application/accounts/session.ts:30-39, 108-121, 186-188, 203-205`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/accounts/session.ts#L30-L39)
- **相关代码与实际调用链**：
  `refresh()` / `accept()` 与并发 `me()`（L187）/`acceptAgreements()`（L203）均调用 `persist()` 串行写入 SecureStore（`this.writes`）。
- **问题产生原因**：
  `persist()` 仅在写盘完成后才更新 `this.saved`（L35），而 `me()` 与 `acceptAgreements()` 在 `this.writes` 临界区**之外**同步快照并展开 `this.saved`（`{ ...this.saved, user }`）再传入 `persist()`，形成经典 TOCTOU 丢失更新：
  - **路径 A（销毁新刷新令牌）**：`refresh()` 先写 `phase:'rotating'`（不含 `refresh`），收到新令牌 `R2` 后调用 `accept()` 排队写 `{ phase:'ready', refresh:R2 }`；在 Keystore I/O 等待期间 `this.saved` 仍是 `rotating`，并发完成的 `me()`/`acceptAgreements()` 快照 `{ ...this.saved, user }` 并排在 `accept()` 之后写入，将 SecureStore 与 `this.saved` 覆写为无 `refresh` 的 `rotating`！
  - **路径 B（违背防重放崩溃不变量）**：`refresh()` 发网前排队写 `rotating` 尚未完成时，`this.saved` 仍含已发出/待消费的旧 `R1`；并发 `me()` 排在其后把 `{ phase:'ready', refresh:R1 }` 写回 SecureStore，若此时进程崩溃，下次冷启将重放旧 `R1` 触发服务端整族会话吊销。
- **触发条件及影响范围**：
  令牌临近过期或主动刷新期间与 `me()` / `acceptAgreements()` 并发。导致用户无故掉登录（新令牌被抹除）或崩溃后重放旧令牌连带踢出整族会话。
- **复现或验证证据**：
  隔离 Node 复现输出：
  `1. CONFIRMED AccountSession persist TOCTOU -> final stored phase: rotating hasRefresh: false`（成功刷出的 `ref2` 被永久覆盖销毁）。
- **建议修复方案**：
  将 `persist()` 改为接收纯更新函数 `update: (current: Saved | null) => Saved | null`，在 `this.writes.then(...)` 内部基于最新的 `this.saved` 计算目标值后再写 SecureStore；`me()` 和 `acceptAgreements()` 仅合并 `user` 字段，绝不覆盖并发更新的 `phase` 和 `refresh`。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。纯内部并发收敛，不改变外部协议。

---

##### [HIGH-06] `RequestLimits` 在鉴权与路由之前全局抢占仅 4 个并发槽位，未认证慢速请求即可打瘫全站 AI 与照片接口
- **严重程度**：High ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`backend/app/main.py:51-56, 67, 140-166`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/main.py#L51-L56)
  - [`backend/app/config.py:25`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/config.py#L25)
- **相关代码与实际调用链**：
  `RequestLimits.__call__`（最外层 ASGI 中间件，早于认证、早于路由匹配）对所有 `POST /v1/sync/photos/*`（含不存在子路径）占用 `BoundedSemaphore(4)` 的 `photo_storage_slots`，对 `POST /v1/ai/recognitions` 占用 `photo_upload_slots`，直到整条请求体收完并响应完毕才释放；且中间件直接返回的 429 缺少 `Retry-After` 头。
- **问题产生原因**：
  将低并发全进程信号量放在未鉴权的 ASGI 入口，且 Caddy 未配置请求体慢速超时与单 IP 并发限流。
- **触发条件及影响范围**：
  任意未认证客户端发起 4 条慢速滴流 POST 至 `/v1/sync/photos/any` 与 4 条至 `/v1/ai/recognitions`，即可在零身份验证成本下令全站所有合法用户的照片备份/下载/校验/同意与 AI 识图全部返回 `429 rate_limited`。即使无攻击，4 名正常用户同时打开「通用设置」触发 `/verify` 也会互斥耗尽槽位。
- **复现或验证证据**：
  对照 `backend/app/main.py:67, 141-150` 与 `backend/ops/hk/Caddyfile:17-20` 确认：`Caddyfile` 放行 `/v1/sync/*` 与 `/v1/ai/*` 直达 `127.0.0.1:8000`，`RequestLimits` 在 `await self.app(...)`（执行 `Depends(principal)` 之前）即非阻塞抢占 `BoundedSemaphore(4)`。
- **建议修复方案**：
  ① 仅对精确重路径（`upload`/`download`/`verify`）限流并区分用户维度配额；② 未携带有效格式 `Authorization: Bearer` 头的请求直接 401 拒绝、不占全局槽位；③ 在 Caddy 层配置单 IP 并发限制与严格的读体超时；④ 中间件 429 响应补齐 `Retry-After` 头。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。

---

##### [HIGH-07] 用户主动取消 `dispatching` 态 AI 请求（或注销）触发全站 `unknown_threshold` 熔断、占满全局并发槽位 180s 并冻结 200 倍预算
- **严重程度**：High ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`backend/app/queue.py:382-397, 426-443, 530-551, 838-888, 1043-1061`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/queue.py#L838-L888)
  - [`backend/app/main.py:398-400`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/main.py#L398-L400)
  - [`backend/app/config.py:14-15, 26, 29`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/config.py#L14-L15)
- **相关代码与实际调用链**：
  `POST /v1/ai/requests/{id}/cancel` → `Queue.access(..., action="cancel")` → `cancel_row()`（`state == "dispatching"` 时写 `delivery_uncertain` + `fence += 1` + `account(..., "unknown")`）→ `real_anomaly_stop()`（1 小时内 `unknown >= 3` 即关闭全局 `ai_control.dispatch_enabled = False, reason = "unknown_threshold"`）；同时 `occupying()` 将 `cancel_after_dispatch` 计入 `global_concurrency=2` 持续 `lease_seconds=180` 秒。
- **问题产生原因**：
  将不可信用户触发的主动取消与上游供应商异常故障混为一谈，并且提前递增 `fence` 使数秒后返回的真实 HTTP 200 响应及真实 Token 用量被 `finish()` 丢弃，导致实际仅花费 ~¥0.01 的请求以全额预扣 ¥2.20 永久冻结在月度全局预算中。
- **触发条件及影响范围**：
  真实 AI 启用后，任意单个认证用户（或 3 名正常用户）在 1 小时内取消 3 次识别中请求（或在识别中注销），立即导致**全站 AI 服务彻底停摆**直至人工运维介入；即使在 Mock 模式下，2 次取消即可令全局并发（上限 2）冻结 180 秒。
- **复现或验证证据**：
  隔离 Python 复现输出：
  `CONFIRMED 3 user cancels tripped global kill-switch -> dispatch_enabled: False reason: unknown_threshold reservations: ['unknown', 'unknown', 'unknown']`。
- **建议修复方案**：
  已进入 `dispatching`（上游不可逆发送边界）的请求不再允许用户通过递增 `fence` 中断结算：拒绝 `dispatching` 态 `/cancel` 返回 `409`（或仅记 `user_cancelled` 标记但不改 `fence`、不标 `unknown`，让 Worker 正常结算真实用量后丢弃结果），且将用户取消与 `DELETE /me` 从 `real_anomaly_stop` 供应商异常熔断计数中分离。
- **修复风险及优先级**：**P1（真实 AI 上线前必解；0.4.2 如保持 Mock 也建议提前修复 180s 全局槽位冻结）**。需同步调整 `tests/test_queue.py:233` 契约断言。

---

##### [HIGH-08] `RealVisionProvider` 默认注入 `HTTPSConnection` 绕过硬编码的 `LIVE_NETWORK_APPROVED = False` 安全门禁
- **严重程度**：High ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`backend/app/deepseek_transport.py:18-20, 126-138`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/deepseek_transport.py#L126-L138)
  - [`backend/app/real_vision_provider.py:15-19`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/real_vision_provider.py#L15-L19)
  - [`backend/app/worker.py:127-130`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/worker.py#L127-L130)
- **相关代码与实际调用链**：
  ```python
  # backend/app/deepseek_transport.py:20, 134-137
  LIVE_NETWORK_APPROVED = False
  ...
  if connection_factory is None:
      if not LIVE_NETWORK_APPROVED and not balance_only:
          raise ProviderDisabled("live DeepSeek network is not approved")
      connection_factory = http.client.HTTPSConnection
  # backend/app/real_vision_provider.py:15-19
  class RealVisionProvider:
      def __init__(self, cfg, *, connection_factory=HTTPSConnection):
          self.transport = LiveHTTPSTransport(cfg.deepseek_key_file, connection_factory=connection_factory)
  ```
- **问题产生原因**：
  `LiveHTTPSTransport` 误以为非 `None` 的 `connection_factory` 均为测试替身，仅在 `connection_factory is None` 时检查 `LIVE_NETWORK_APPROVED`。而生产 Worker 使用的 `RealVisionProvider` 默认参数直接传入了真实的 `http.client.HTTPSConnection`，使得 `test_m3b01.py:276` 与 `test_m3b1_probe.py:327` 断言守护的「代码级禁止真实外联」安全门禁在真实路径上形同虚设。
- **触发条件及影响范围**：
  只要部署配置了 `PROVIDER=deepseek`、策略与密钥文件，即使代码库中 `LIVE_NETWORK_APPROVED` 仍为 `False`，Worker 仍会无阻碍建立到 `api.deepseek.com` 的真实 HTTPS 连接并产生真实费用。
- **复现或验证证据**：
  隔离 Python 实测：`LIVE_NETWORK_APPROVED = False` 状态下实例化 `RealVisionProvider(FakeCfg())` 未抛出 `ProviderDisabled`，直接成功构造带真实连接工厂的 `LiveHTTPSTransport`。
- **建议修复方案**：
  明确安全契约二选一：① 若仍需代码级硬开关，将判断改为 `if connection_factory is None or connection_factory is http.client.HTTPSConnection:`（测试用显式替身类）；② 若真实 AI 已改为完全由 `ALLOW_REAL_AI` + `real_ai_policy_file` + `ai_control` + `ai_send_limits` 管控，则移除失效的 `LIVE_NETWORK_APPROVED` 伪开关及误导性测试断言。
- **修复风险及优先级**：**P1（真实 AI 放行前必解；建议 0.4.2 一并澄清）**。

---

##### [HIGH-09] `budget_policy.grant_budget(scope="user")` 与 `send_limits.grant_sends()` 持 `User FOR UPDATE`，与 Worker `finish()` / `cancel_row()` 在 PostgreSQL 形成死锁
- **严重程度**：High ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`backend/app/budget_policy.py:166-168, 202-207`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/budget_policy.py#L166-L168)
  - [`backend/app/send_limits.py:97-100`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/send_limits.py#L97-L100)
  - [`backend/app/queue.py:5-12, 399-403, 757-788, 841-861`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/queue.py#L757-L788)
  - [`backend/app/worker.py:98`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/worker.py#L98)
- **相关代码与实际调用链**：
  `queue.py:5-12` 已记录 T0 P1-2 死锁规律：Worker 在 `finish()` / `cancel_row()` 中持 `ai_control` 和 `budget_accounts` 行锁后，对 `ai_requests` 的第二次 `UPDATE` 会使 PostgreSQL 外键检查自动对 `users(U)` 加 `FOR KEY SHARE` 锁；因此 `enqueue`（`queue.py:177`）与 `DELETE /me`（`auth.py:451`）均已改为 `FOR NO KEY UPDATE`（`.with_for_update(key_share=True)`）。但 `grant_budget` 与 `grant_sends` 遗漏修改，仍持 `FOR UPDATE`（与 `FOR KEY SHARE` 冲突）。
- **问题产生原因**：
  `grant_budget(scope="user", user_id=U)` 先锁 `users(U) FOR UPDATE` 再等 `budget_accounts FOR UPDATE`；Worker `finish()` 先锁 `ai_control` + `budget_accounts FOR UPDATE` 再触发 `users(U) FOR KEY SHARE`，锁序成环。
- **触发条件及影响范围**：
  运维给正在执行识别的用户授予个人预算或发送次数时触发 PostgreSQL `40P01 DeadlockDetected`。一旦 Worker 的 `finish()` 被选为死锁牺牲者，`worker.py:98` 捕获 `SQLAlchemyError` 后**直接丢弃已付费返回的上游识别结果**，请求僵死在 `dispatching` 直到 180s 租约过期并冻结 ¥2.20 为 `unknown`。
- **复现或验证证据**：
  对照 `queue.py:5-12` 注释、`test_s1_s6_queue.py:811-1016` 既有死锁回归用例、以及 `budget_policy.py:167` / `send_limits.py:98` 的 `.with_for_update()` 调用完全证实；并通过 `sqlalchemy` 编译确认 `.with_for_update(key_share=True)` 生成 `FOR NO KEY UPDATE`。
- **建议修复方案**：
  ① 将 `budget_policy.py:167` 和 `send_limits.py:98` 改为 `.with_for_update(key_share=True)`；② 在 `queue.py` 的 `finish()` 与 `cancel_row()` 中把 `row` 的全部字段变更放到 `self.account(...)` 之前，消除对 `ai_requests` 的第二次 `UPDATE`。
- **修复风险及优先级**：**P1（真实 AI 放行前必解）**。修改极小且可直接在 PG 测试套件补加并发回归用例。

---

##### [HIGH-10] 托管模式 `runGateway()` 未注册 `jobControllers`，导致 `abortAllJobs()` / `abortMealJobs()` 失效并阻塞维护锁长达 60 秒
- **严重程度**：High ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/application/jobRunner.ts:81-89, 210-228, 487-607`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/jobRunner.ts#L487-L607)
  - [`health-ai-app/src/application/clearData.ts:105, 127`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/clearData.ts#L105)
  - [`health-ai-app/src/application/keyAndMaintenance.ts:46, 75`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/keyAndMaintenance.ts#L46)
  - [`health-ai-app/src/infrastructure/maintenanceLock.ts:23-30`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/maintenanceLock.ts#L23-L30)
- **相关代码与实际调用链**：
  `doRun()`（BYOK 路径，L210-228）为每个任务创建独立 `AbortController` 并登记入 `jobControllers`；而 0.4.x 主路径 `runGateway()`（L487-607）完全未向 `jobControllers` 注册，且全程处于 `withLocalActivity()` 内。
- **问题产生原因**：
  `clearAllData()` 在进入 `withMaintenance()` 之后调用 `abortAllJobs()` 期望立即打断在途识别任务以排空 `active`；`deleteMeal()` 调用 `abortMealJobs(mealId)` 期望立即终止被删餐食的轮询。但在托管模式下 `jobControllers` 始终为空，两个中止函数沦为空操作。
- **触发条件及影响范围**：
  托管模式下某餐正在 60 秒轮询期间：① 用户清除数据、收到 `generation_changed`、切换账号或清缓存 → `withMaintenance()` 卡死等待最多 60 秒，期间 `isMaintenanceActive() === true` 锁死全应用所有编辑与提交；② 用户删除正在识别的餐食 → 队列仍空转轮询已删餐食长达 60 秒，阻塞后续所有新拍照识别。
- **复现或验证证据**：
  静态全路径核对确认 `jobControllers.set` 全项目仅出现在 `jobRunner.ts:214`（BYOK `doRun` 内），`runGateway()` 内部 0 次写入 `jobControllers`。
- **建议修复方案**：
  在 `runGateway()` 确定 `job` 后创建与 `opts.signal` 联动的 `AbortController` 并登记 `jobControllers.set(job.jobId, { mealId: job.mealId, controller })`，将 `controller.signal` 透传至 `waitForPollingForeground` / `readPollBeforeDeadline` / `waitForPoll` 及循环判断，并在 `finally` 中清理。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。

---

##### [HIGH-11] `CloudSyncController`、`withPhotoScan`、`removeMealPhoto` 与 `deferredStartupMaintenance` 绕过 `withLocalActivity`，在维护锁窗口内并发修改库与照片
- **严重程度**：High ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/infrastructure/maintenanceLock.ts:15-44`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/maintenanceLock.ts#L15-L44)
  - [`health-ai-app/src/application/cloudSync.ts:208-241, 260, 368, 458`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/cloudSync.ts#L208-L241)
  - [`health-ai-app/src/application/mealPhotoCloud.ts:125, 315-332`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/mealPhotoCloud.ts#L315-L332)
  - [`health-ai-app/src/application/keyAndMaintenance.ts:120-151`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/keyAndMaintenance.ts#L120-L151)
  - [`health-ai-app/src/application/clearCache.ts:34-42`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/clearCache.ts#L34-L42)
- **相关代码与实际调用链**：
  `withMaintenance()` 仅等待 `active`（由 `withLocalActivity` 登记），**不等待** `scanning`（`withPhotoScan`）也不等待 `CloudSyncController.flight`。`CloudSyncController` 甚至未导入 `maintenanceLock.ts`；`removeMealPhoto()` 仅在入口做了同步检查 `assertEditingAvailable()`，随后脱离 `withLocalActivity` 进入 `withPhotoScan`；`deferredStartupMaintenance` 仅把 `recoverRetakes` 放进了 `withLocalActivity`，其余 4 个写库/删文件步骤全部裸奔。
- **问题产生原因**：
  进程级互斥锁未覆盖 0.4.0–0.4.2 新增的云同步、照片云清理和孤儿扫描后台任务。
- **触发条件及影响范围**：
  `clearCache()` 或 `clearAllData()` 持有 `withMaintenance` 期间，在途 `CloudSyncController.pull()`/`bootstrap()` 返回并向 SQLite 写入远端记录，或 `deferredStartupMaintenance`/`MealPhotoCloud.cycle()`/`removeMealPhoto()` 并发删改照片与数据库，引发清理报错（`photo cleanup remains pending`）、状态回退或清理后数据复活。
- **复现或验证证据**：
  代码调用链完整核验：`cloudSync.ts` 全文无 `maintenanceLock` 引用，`maintenanceLock.ts:27` 仅 `await Promise.allSettled([...active])`，未包含 `scanning`。
- **建议修复方案**：
  ① `withMaintenance` 同时阻断新 `withPhotoScan` 准入并排空在途 `scanning`；② `removeMealPhoto` 与 `deferredStartupMaintenance` 的各写库/删文件步骤均包入 `withLocalActivity`；③ `CloudSyncController` 的本地应用事务（`bootstrap`/`applyPushResults`/`pull`）包入 `withLocalActivity`（注意其自身调用 `clearLocal` 时需处于 `withLocalActivity` 之外避免自死锁）。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。需仔细验证锁顺序，杜绝 `CloudSyncController.clearLocal` 嵌套调用 `withMaintenance` 产生自死锁。

---

##### [HIGH-12] `useJobQueue` 中非定向轮询与定向识别重叠时提前清空 `abortRef`/`running` 并静默丢弃全部界面更新通知
- **严重程度**：High ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/app/useJobQueue.ts:70-135`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/useJobQueue.ts#L70-L135)
  - [`health-ai-app/src/app/useAppLifecycle.ts:46, 64, 75, 87-90`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/useAppLifecycle.ts#L87-L90)
- **相关代码与实际调用链**：
  `useAppLifecycle` 每 30 秒无条件发起非定向 `runQueue(deps, 'due_check')`（`jobId === undefined`）→ `useJobQueue.ts:120` 绕过 `chain.current` 直接 `await execute()`，此时 `joined = false`、`abortRef.current = controllerA`、`setRunning(true)` → 此时用户拍照/重试触发定向 `runQueue(deps, 'manual', jobId)` → `L126` 挂在空闲的 `chain.current` 上立即并发进入 `execute()`，看到 `abortRef.current !== null` 设 **`joined = true`** → 非定向 `due_check` 先结束，其 `finally`（L107-116）因 `!joined && abortRef.current === controllerA` 将 **`abortRef.current = null`** 且 **`setRunning(false)`** → 定向任务后续每次 `onRecordsChanged` 都在 L89 因 `abortRef.current !== controller`（`null !== controllerA`）被静默丢弃！
- **问题产生原因**：
  非定向任务未串行进入 `chain.current`，却与定向任务共享同一 `abortRef` 所有权判定模型（`!joined`）。
- **触发条件及影响范围**：
  用户在冷启、切前台、网络恢复或每 30 秒一次的 `due_check` 在途瞬间提交拍照或点重试。结果：`cancelRun()` 失效、2 秒进度心跳退化为 30 秒、识别完成时 `bumpDetailEpoch()` 与 `refreshRecords()` 全部丢失，详情页/识别页卡死在旧状态。
- **复现或验证证据**：
  直接通读 `useJobQueue.ts:78-127` 与 `useAppLifecycle.ts:87`（托管模式下 `deps.visionGateway ? Promise.resolve(true) : ...` 使 30s `due_check` 恒触发），逻辑路径 100% 确定。
- **建议修复方案**：
  让非定向与定向任务共用同一 `chain` 或对共享 `AbortController` 做引用计数（仅当活跃参与者归零时才清空 `abortRef` 和 `running`），并且定向任务的 `onRecordsChanged` 不应因非定向任务提前结束而被丢弃。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。

---

##### [HIGH-13] `AccountBoundary` 在释放 `withMaintenance` / `serial` 锁后执行注销数据集物理删除，且 `transition()` 重入静默返回成功
- **严重程度**：High ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/app/accounts/AccountBoundary.tsx:77-128`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/accounts/AccountBoundary.tsx#L77-L128)（`fd0fe3c` 与当前工作区均存在）
  - [`health-ai-app/src/infrastructure/accounts/nativeRuntime.ts:110-136`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/accounts/nativeRuntime.ts#L110-L136)
- **相关代码与实际调用链**：
  1. `actions.remove`（L125-127）：`await transition(() => auth.deleteAccount(...), true)` 在 `finally`（L111）即已将 `busy=false`、`serial.current=false` 并释放 `withMaintenance`，随后第 126 行才在**完全无锁状态**下调用 `await purgeDeletedAccountDatasets()` 删除数据集目录、SQLite 文件、SecureStore 密钥并改写 `account_registry.sqlite`。
  2. `transition()`（L78）：`if (serial.current) return;` 静默 resolve `undefined` 而非抛错/返回 `false`；调用方 `register`（L115）、`change`（L118-119）、`remove`（L125-127）未检查是否真正执行，仍继续触发「密码已修改」/「账号已注销」成功提示及后续动作。
- **问题产生原因**：
  数据集清理未纳入注销事务的 `withMaintenance` 临界区，且并发门控采用了静默早退。
- **触发条件及影响范围**：
  注销完成瞬间用户立即点击重新登录/注册会与无锁 `purgeDeletedAccountDatasets()` 竞争注册表与文件；重入调用时界面误报敏感操作成功。
- **复现或验证证据**：
  通过 `git show fd0fe3c:health-ai-app/src/app/accounts/AccountBoundary.tsx` 精确确认 L78、L111、L115、L118-119、L125-127 代码完全存在。
- **建议修复方案**：
  将 `purgeDeletedAccountDatasets()` 移入 `transition()` 的 `withMaintenance` 块内（或保持 `busy`/`serial` 直至清理结束）；令 `transition()` 在 `serial.current` 为真时返回 `false`（或拒绝），调用方仅在确认完成后执行后续提示。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。

---

##### [HIGH-14] 0.4.2 `expoFileOps.writeVerified` 存在覆盖失败与路径截断缺陷且零测试覆盖；`SyntheticAccountBackend`（`mock.ts`）无条件打入生产 APK
- **严重程度**：High ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/infrastructure/photos/expoFileOps.ts:77-99`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/photos/expoFileOps.ts#L77-L99)
  - [`health-ai-app/src/infrastructure/accounts/nativeRuntime.ts:6, 56-60`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/accounts/nativeRuntime.ts#L6)
  - [`health-ai-app/metro.config.js:25-39`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/metro.config.js#L25-L39)
  - [`health-ai-app/__tests__/helpers/nodeAdapters.ts:72-149`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/__tests__/helpers/nodeAdapters.ts#L72-L149)
- **相关代码与实际调用链**：
  1. `MealPhotoCloud.download()` / `remoteCatalog` 封面下载 → `expoFileOps.ts:77-99` `writeVerified()`：
     ```ts
     ensureDir(path.slice(0, path.lastIndexOf('/')));  // 若无 '/'，slice(0, -1) 截断文件名建错目录
     ...
     if (temp.size !== size || !hash.startsWith(sha256)) throw new Error('文件完整性校验失败');
     await temp.move(target);  // 未像 copyIn(L103) 先删已存在的 target；Expo SDK 58 File.move 目标存在时抛错
     ```
  2. `nativeRuntime.ts:6, 56-60` 静态导入 `accounts/mock.ts` 并在缺失 API URL 时实例化 `new SyntheticAccountBackend(...)`。
- **问题产生原因**：
  ① 全量 0.4.2 测试（`meal-photo-cloud.test.ts`、`recipe-persistence.test.ts`）全部运行在 `nodeAdapters.ts` 自写的 `fs.rename`（POSIX 静默覆盖）上，从未覆盖 `expoFileOps.ts:77-99` 的任何一行；`writeVerified` 未先清理已有 `target`、`ensureDir` 未校验 `lastIndexOf('/') > 0`、且 `hash.startsWith(sha256)` 未限制摘要长度（空串/短串会绕过校验）。
  ② `metro.config.js` 与 `audit-production-bundle.ts` 未对非开发包剥离 `accounts/mock.ts`（其内部使用无盐 SHA-256 哈希密码写 SecureStore），且缺失 `EXPO_PUBLIC_ACCOUNT_API_URL` 时静默降级至假账号后端而非失败关闭。
- **触发条件及影响范围**：
  ① 并发恢复或半恢复状态调用 `writeVerified` 写入已存在路径时在 Android 真机抛错失败，单测完全盲区；② 生产/托管包暴露开发期模拟认证后端代码及静默降级风险。
- **复现或验证证据**：
  检索全库确认 `createExpoFileOps` 仅在 `photo-tree-adapter.test.tsx` 与 `photo-processing.test.tsx` 被测且未触达 `writeVerified`/`readBase64`/`listCacheFiles`；`metro.config.js` 与 `scripts/audit-production-bundle.ts` 未包含 `accounts/mock.ts` 替换项。
- **建议修复方案**：
  ① 在 `expoFileOps.writeVerified` 校验 `sha256` 必须为 24 或 64 位小写 hex、仅在 `lastIndexOf('/') > 0` 时调用 `ensureDir`、`move` 前安全处理已有 `target`，并补充针对 `createExpoFileOps` 的 Jest 单元测试；② 在 `metro.config.js` 对非开发构建将 `accounts/mock.ts` 替换为失败关闭空桩，并纳入 `architecture-audit.ts` 和 `audit-production-bundle.ts`。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。

---

##### [HIGH-15] Android `PhotoTempModule` 缺少 `OnDestroy` 泄漏 `FileLock`/FD 并滞留含 EXIF/GPS 临时原图；`promoteJpeg` 泄漏 `managedFiles` 且暴露原始异常
- **严重程度**：High ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempModule.kt:33-153`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempModule.kt#L33-L153)
  - [`health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempStore.kt:41-75, 251-270, 449-493`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempStore.kt#L251-L270)
- **相关代码与实际调用链**：
  `PhotoTempModule`（每 React `AppContext` 懒创建独立 `PhotoTempStore`）→ `initialize()` 持有 `session.lock` 的 `RandomAccessFile`/`FileChannel`/`FileLock` → Activity 重建后新实例执行 `recoverInternal()`；相册导入 → `importImage()` → `promoteJpeg()`（`Os.rename` 移入正式目录）。
- **问题产生原因**：
  1. `PhotoTempModule.definition()` 未注册 `OnDestroy` 释放锁句柄，同进程内 Activity/ReactHost 重建后，新实例探测旧会话锁触发 `OverlappingFileLockException`，被 `PhotoTempStore.kt:468` 判为 `LockProbe.ACTIVE` 永久跳过；`importImage()` 暂存的相册原始字节（含完整 EXIF/GPS）随之滞留缓存直至进程被杀。
  2. `promoteJpeg()`（`PhotoTempStore.kt:251-270`）移入正式目录后未从 `managedFiles` 移除 `fileId` 也未加入 `releasedFileIds`，且未用 `Os.lstat` 校验目标防悬空符号链接；模块边界未将 `promoteJpeg`/`initialize`/`recoverStaleSessions` 抛出的 `PhotoTempException`/`ErrnoException` 转为脱敏 `CodedException`。
- **触发条件及影响范围**：
  Android 配置变更/Activity 重建/热重载场景造成文件描述符泄漏与原始含 GPS 照片滞留缓存；`promoteJpeg` 出错时丢失结构化错误码或暴露路径细节。
- **复现或验证证据**：
  逐行审查 `PhotoTempModule.kt` 全文 219 行确认无 `OnDestroy`，`PhotoTempStore.kt:466-468` 将同 JVM 的 `OverlappingFileLockException` 映射为 `ACTIVE`，`PhotoTempStore.kt:269` 后无 `managedFiles.remove(fileId)`。
- **建议修复方案**：
  在 `PhotoTempModule.definition()` 增加 `OnDestroy { store.close() }`（释放 `LockHandle` 并尽力清理 `pickerCleanup`）或按规范化 `cacheDir` 共享进程级单例 `PhotoTempStore`；在 `promoteJpeg` 成功后移除 `managedFiles` 条目、用 `Os.lstat` 校验目标、在模块边界统一捕获 `PhotoTempException`/`ErrnoException` 转为无路径信息的 `CodedException`。
- **修复风险及优先级**：**P1（0.4.2 发布前必解，涉及原生模块需伴随原生单测复核）**。

---

##### [HIGH-16] 后端 29 项 PG 并发/行锁/死锁测试默认静默跳过、`test_meal_photos.py` 并发测试静默退化，且发布配置检查脚本存在可绕过漏洞
- **严重程度**：High ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`backend/tests/test_meal_photos.py:167-174`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/tests/test_meal_photos.py#L167-L174)
  - [`backend/tests/test_auth.py:346, 409`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/tests/test_auth.py#L346), [`test_queue.py:534-615`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/tests/test_queue.py#L534-L615), [`test_real_send_limits.py:293-380`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/tests/test_real_send_limits.py#L293-L380), [`test_s1_s6_queue.py:88-1015`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/tests/test_s1_s6_queue.py#L88)
  - [`health-ai-app/__tests__/cloud-sync-engine.test.ts:497-500`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/__tests__/cloud-sync-engine.test.ts#L497-L500)
  - [`backend/ops/hk/check_release_config.py:79-85, 146-149`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/check_release_config.py#L146-L149)
- **相关代码与实际调用链**：
  1. 默认 `pytest` 在未设置 `QINGSHI_AUTH_TEST_DATABASE` 时以 SQLite 执行，**全部 29 项**涉及 `FOR UPDATE`/`SKIP LOCKED`/死锁/预算并发/令牌轮换竞态的测试均被跳过（`409 passed, 29 skipped`）。
  2. `test_meal_photos.py:167-174` 在 SQLite 下甚至不 `skip`，而是走 `else:` 分支**顺序执行上传与删除并报告 PASSED**；即使在 PG 下也未用 `threading.Barrier` 对齐竞态。
  3. `cloud-sync-engine.test.ts:497-500` 写了 `const aiFetch = async () => { aiFetches++; ... }; void aiFetch; await f.controller.runNow(); assert.equal(aiFetches, 0);` —— 未注入 `fetch` 的恒真断言。
  4. `check_release_config.py:147` 用 `"127.0.0.1" in json.dumps(ports)` 校验 API 仅绑定回环——只要存在一条 `127.0.0.1` 映射，即使同时暴露 `0.0.0.0:8001:8000` 也会通过；L79-85 的密钥卷拦截仅做精确字符串比对，漏掉 `/run/deepseek-key/sub` 或 `/` 等父子路径。
- **问题产生原因**：
  本地默认测试环境缺少强制 PG 门禁；安全校验脚本采用子串/精确字符串匹配而非结构化断言。
- **触发条件及影响范围**：
  0.4.2 新增照片并发、预算并发与死锁回归（如 `HIGH-09`）极易在仅跑默认 `pytest` 时漏检；发布门禁脚本存在配置漂移放行风险。
- **复现或验证证据**：
  实测运行 `cd backend && .venv/bin/pytest -q` 输出 `409 passed, 29 skipped, 7 warnings`，经逐项清点确认全部 29 项均为 PG 并发与行锁核心测试。
- **建议修复方案**：
  ① 0.4.2 发布前强制在隔离 PG 17.4 实例上跑通全部 438 项后端测试（0 skipped），将 `test_meal_photos.py:167` 拆为显式 `pg_only` + `threading.Barrier` 并发测试，并补齐 `0.4.2` 负向/并发/损坏用例；② 修复 `cloud-sync-engine.test.ts:497` 真正拦截 `globalThis.fetch`；③ 将 `check_release_config.py` 改为结构化检验 `bool(ports) and all(p.get("host_ip") == "127.0.0.1" for p in ports)` 与 `PurePosixPath` 前缀包含校验，并补全 Caddy `/v1/recipes`、`/v1/me` 路由核验。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。

---

#### C. Medium 级别问题（19 项）

##### [MED-01] 0.4.2 照片恢复不重建缩略图、不刷新列表快照，且 `MealThumbnail` 在 `uri` 变更后不重置 `attempt` 导致首页/饮食页永久卡在占位图
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与测试证据交叉验证）
- **文件路径及行号**：
  - [`health-ai-app/src/application/mealPhotoCloud.ts:236-251`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/mealPhotoCloud.ts#L236-L251)
  - [`health-ai-app/src/app/screens/MealRoute.tsx:60-72`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/screens/MealRoute.tsx#L60-L72)
  - [`health-ai-app/src/ui/qingshi/MealThumbnail.tsx:17-22`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/ui/qingshi/MealThumbnail.tsx#L17-L22)
  - [`health-ai-app/src/features/records/RecordsScreen.tsx:128`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/records/RecordsScreen.tsx#L128)
- **相关代码与实际调用链**：
  `clearCache()`（删主图 + `.thumb.jpg`，置 `status='missing'`）→ `MealRoute` `photoCloud.restore(photo.id)`（仅下载主图、仅调 `bumpDetailEpoch()`）→ 返回首页/饮食页 `RecordsScreen.tsx:128` `<MealThumbnail>`。
- **问题产生原因**：
  `photoCloud.restore()` 不重建 320px `.thumb.jpg`；`MealRoute.tsx:69` 恢复成功后漏调 `refresh(deps)` 与 `refreshRecordsAfterMealChange()`；`MealThumbnail.tsx:18` 的 `attempt` 在 `uri`/`fallbackUri` 变更后不重置且 `RecordsScreen` 未传 `key`。
- **触发条件及影响范围**：
  用户执行「清除缓存」后点进餐食详情恢复照片，再返回首页/饮食页即可触发。列表永久卡在 `<MealPhotoPlaceholder>`；即便重新加载列表，也会因缺少 `.thumb.jpg` 每次先触发 `onError` 再回退解码 2048px 主图，回退 0.4.1 列表性能与内存优化。
- **复现或验证证据**：
  `health-ai-app/tests/meal-photo-cloud.test.ts:99` 实测恢复后 `cacheSize` 仅为 `CHUNK+8`（仅主图）而非清除前的 `2*(CHUNK+8)`（主图 + 缩略图）；对照 `MealRoute.tsx:60-72` 与 `MealThumbnail.tsx:17-22` 调用链确认无刷新与无状态重置。
- **建议修复方案**：
  ① `MealThumbnail` 在 `uri`/`fallbackUri` 变更时重置 `attempt = 0`；② `MealRoute.tsx:69` 在 `restore()` 成功后同步调用 `refresh(deps)` 与 `refreshRecordsAfterMealChange()`；③ `photoCloud.restore()` 落盘主图后重建 `.thumb.jpg`。
- **修复风险及优先级**：**P1（建议 0.4.2 发布前修复）**。改动集中于照片恢复与缩略图组件，风险低。

---

##### [MED-02] 「通用设置」自动且重复触发 3 轮全量 `/v1/sync/photos/verify`，且 `processCache` 在 SQLite 写事务内做全量磁盘哈希与删文件
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/features/me/SettingsDetails.tsx:23-29, 35-52`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/me/SettingsDetails.tsx#L23-L29)
  - [`health-ai-app/src/application/clearCache.ts:22-43`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/clearCache.ts#L22-L43)
  - [`health-ai-app/src/application/mealPhotoCloud.ts:285-312`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/mealPhotoCloud.ts#L285-L312)
- **相关代码与实际调用链**：
  打开「通用设置」→ `SettingsDetails` `useEffect` 调 `cacheSize()`（第 1 轮 `/photos/verify` + 磁盘全量 SHA-256）→ 点击「清除缓存」调 `clearCache()`（第 2 轮 `/photos/verify` + `processCache(..., true)`）→ `finally` 递增 `measurement` 再触发第 3 轮 `cacheSize()`。
- **问题产生原因**：
  计算可清除缓存体积复用了需服务端校验的 `confirmedCache()`；同时 `processCache(..., true)`（L308）将全部候选照片的磁盘 SHA-256、文件删除与 `UPDATE meal_photos SET status='missing'` 捆绑在同一个 SQLite 写事务内。
- **触发条件及影响范围**：
  任意已开启照片云备份的用户打开设置页即自动放大服务端 `CRIT-02` 解密负载 1–3 倍并产生多余 I/O；若 `processCache` 在删除第 $k$ 张文件或计算哈希时抛错，SQLite 回滚前 $k-1$ 张已删文件的状态为 `'local_saved'`，导致界面误以为文件仍在本地。
- **复现或验证证据**：
  逐行核对 `SettingsDetails.tsx:23-52`、`clearCache.ts:22-43` 及 `mealPhotoCloud.ts:285-312` 事务边界与 `measurement` 状态依赖链。
- **建议修复方案**：
  ① `cacheSize()` 仅基于本机 `meal_photo_backup.confirmed_sha256` 估算大小，只在真正执行清除时发起 `/photos/verify`；② `processCache(..., true)` 将磁盘 SHA-256 预检移出事务，并按单张/小批独立提交已删照片的 `status='missing'`。
- **修复风险及优先级**：**P1（建议 0.4.2 发布前修复）**。风险低，可显著降低服务端压力并消除回滚不一致。

---

##### [MED-03] 0.4.2 食谱持久化缓存无限增长、`clearAllData` 遗留 `recipe-covers/*.webp`、浏览触发多余云同步且缺流式字节上限
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/infrastructure/recipes/remoteCatalog.ts:40-43, 59-62, 105-125, 136-217`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/recipes/remoteCatalog.ts#L105-L125)
  - [`health-ai-app/src/bootstrap/composition.ts:75`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/bootstrap/composition.ts#L75)
  - [`health-ai-app/src/application/clearData.ts:67-73`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/clearData.ts#L67-L73)
  - [`health-ai-app/src/infrastructure/accounts/nativeRuntime.ts:96, 99-109`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/accounts/nativeRuntime.ts#L96)
- **相关代码与实际调用链**：
  `composition.ts:75` 将 `instrumentCloudSyncWrites` 包装后的 `scoped.db` 传入 `createRemoteRecipeCatalog()` → 每次保存食谱缓存写 `app_settings` 触发 `sync.notifyLocalChange()`；`clearAllData()`（`clearData.ts:67-73`）只清 `photos/` 不清 `recipe-covers/`；`remoteCatalog.ts:185` 检查 `Content-Length` 后直接 `response.arrayBuffer()`。
- **问题产生原因**：
  ① `app_settings` 食谱详情、`recipe-covers/*.webp` 与内存 Map 均无条目/体积上限与 LRU 淘汰；② `clearAllData` 与 `closeAccountDataset` 未联动清理/中止食谱缓存；③ `remoteCatalog` 误用带同步通知的 `db` 包装器；④ 缺 `Content-Length` 时 `Number(null) === 0` 绕过前置大小检查，且 `cacheBytes()` 遇并发封面替换可能因文件已删抛错。
- **触发条件及影响范围**：
  长期浏览或服务端食谱库更新后，本地 SQLite、封面磁盘与内存缓存单调增长；用户执行「清除全部数据」后磁盘仍残留全部 `recipe-covers/*.webp`；每次查看食谱均额外唤醒一次 `/v1/sync/pull`。
- **复现或验证证据**：
  对照 `remoteCatalog.ts:40-217`、`composition.ts:75`、`clearData.ts:67-73` 与 `nativeRuntime.ts:96-109` 完整源码核验确认。
- **建议修复方案**：
  ① 增加食谱缓存上限（如详情 <= 200 条、封面 <= 30 MiB 的 LRU 裁剪）并在目录刷新后清理已下架封面；② `clearAllData`/`closeAccountDataset` 联动清理并中止在途下载；③ 向 `createRemoteRecipeCatalog` 传入未包装云同步通知的底层 `db`。
- **修复风险及优先级**：**P2（建议 0.4.2 优先修多余同步触发与 `clearAllData` 残留，LRU 可在 0.4.2/0.4.3 落地）**。风险低。

---

##### [MED-04] `HealthSync.push()` 跨代次 `operation_id` 重放未校验 `HealthSyncOperation.generation`，返回新代次错误记录或幽灵版本号
- **严重程度**：Medium ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`backend/app/health_sync.py:691-697, 738-739, 757, 773-782, 849-858`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/health_sync.py#L691-L697)
  - [`backend/app/db.py:464`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/db.py#L464)
- **相关代码与实际调用链**：
  `POST /v1/sync/reset` 递增 `head.generation` 但保留 `HealthSyncOperation` → `HealthSync.push()`（L691-697）仅按 `(user_id, operation_id)` 与 `operation_hash`（不含 `generation`）查旧回执，随后按旧 `result_revision` 查新代次 `HealthRecordVersion`。
- **问题产生原因**：
  `HealthSyncOperation.generation` 在 L757 落库后从未被读取校验，`operation_hash` 也未纳入 `generation`。
- **触发条件及影响范围**：
  云端重置升级代次后，旧客户端重试或重放同 `operation_id` 时被误判为 `status="duplicate"`，错误返回新代次同名记录或不存在的幽灵版本号，破坏跨代次幂等隔离。
- **复现或验证证据**：
  隔离 Python 实测：Gen 1 写入 `{"v": "gen1-old"}` → `/reset` 升至 Gen 2 → Gen 2 写入 `{"v": "gen2-new"}` → 在 Gen 2 重放 Gen 1 的 `op_prof`，实测返回：`200 duplicate returned payload: {'v': 'gen2-new'}`。
- **建议修复方案**：
  在 `health_sync.py:693-696` 增加代次校验：`if existing.generation != head.generation: raise Fault(409, "idempotency_conflict", ...)`。
- **修复风险及优先级**：**P1（0.4.2 发布前可低风险快速修复）**。改动仅 2 行，无破坏性影响。

---

##### [MED-05] `/v1/sync/{consent,bootstrap,push,pull,reset}` 缺少锁内会话撤销二次校验（Session Revocation TOCTOU）
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`backend/app/health_sync.py:97-106, 870-894`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/health_sync.py#L870-L894)
  - [`backend/app/main.py:211`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/main.py#L211)
- **相关代码与实际调用链**：
  `Depends(principal)`（无锁验会话）→ `HealthSync.install()` 5 个核心路由仅传入 `who[0].id` → `active_head(db, user_id)` 锁 `User FOR UPDATE` 后仅检查 `user.status == "active"`，未复核 `AuthSession`（而照片路由已调用 `locked_active_user(db, who)`）。
- **问题产生原因**：
  `HealthSync.install()` 收到 `locked_active_user` 后仅转交给 `install_photo_routes()`，遗漏了原有的 5 个核心同步端点（`queue.py:176-180` 存在同类次要窗口）。
- **触发条件及影响范围**：
  会话在鉴权通过与获取 `User FOR UPDATE` 锁之间的并发窗口被登出、改密或刷新令牌重放吊销时，已撤销会话仍可执行破坏性 `/v1/sync/reset` 或写入健康数据。
- **复现或验证证据**：
  对照 `health_sync.py:97-106, 870-894`、`meal_photos.py:165` 与 `auth.py` `locked_active_user` 实现交叉确认。
- **建议修复方案**：
  将 `who` 传入 `HealthSync` 的 5 个同步方法，`active_head(db, who)` 统一调用 `locked_active_user(db, who)`。
- **修复风险及优先级**：**P2（安全加固）**。改动小、风险极低。

---

##### [MED-06] 并发 `Auth.purge()` 导致 `/v1/auth/refresh` 与 `/v1/auth/password/reset` 抛出未捕获 `AttributeError`（HTTP 500）
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`backend/app/auth.py:299-316, 378-391, 520-561`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/auth.py#L299-L316)
- **相关代码与实际调用链**：
  `refresh()` / `reset()` 先无锁查询 `AuthSession` / `Challenge` → 锁 `User FOR UPDATE` → 二次 `FOR UPDATE` 重读 `prior` / `challenge` → 直接访问 `prior.rotated` / `challenge.attempts += 1`。
- **问题产生原因**：
  锁内重读结果未做 `None` 判定；`account-maintenance` 进程定期执行的 `Auth.purge()` 可在两次查询之间删除已过期会话、挑战或待注销账号。
- **触发条件及影响范围**：
  临近过期的刷新请求或密码重置请求与后台 `Auth.purge()` 并发重叠时，接口抛出未捕获 `AttributeError` 返回 HTTP 500，污染服务端异常告警并破坏客户端预期 401/400 错误语义。
- **复现或验证证据**：
  逐行核对 `auth.py:299-316, 378-391, 520-561` 的无锁预读与锁内重读路径确认缺失空值守卫。
- **建议修复方案**：
  锁定重读后显式判空：`if not user or not prior: raise Fault(401, "auth")` 与 `if not user or not challenge: raise Fault(400, "invalid_challenge")`。
- **修复风险及优先级**：**P2**。修复风险极低。

---

##### [MED-07] `sync_schemas.validate_payload()` 递归遍历无深度限制，2 KB 嵌套 JSON 触发 `RecursionError`（HTTP 500）
- **严重程度**：Medium ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：[`backend/app/sync_schemas.py:12-44`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/sync_schemas.py#L12-L44)
- **相关代码与实际调用链**：
  `POST /v1/sync/push` → Pydantic 校验 `PushOperation.payload` → `validate_payload()` → 内部 `_walk(node)` 纯 Python 递归遍历。
- **问题产生原因**：
  Python C 实现的 `json.loads` 支持解码 >1000 层嵌套 JSON，但 `validate_payload()` 使用纯 Python 递归且无深度上限，导致栈溢出抛出 `RecursionError`（Pydantic v2 不将其转为 422）；另 L41 `node.startswith("data:image/")` 区分大小写且未去前导空白。
- **触发条件及影响范围**：
  任意已认证用户发送 ~2 KB 深度嵌套 JSON 至 `/v1/sync/push` 即可稳定触发未捕获 HTTP 500。
- **复现或验证证据**：
  隔离 Python 实测：`validate_payload(json.loads('{"a":' + '['*1000 + ']'*1000 + '}'))` 稳定抛出 `RecursionError`。
- **建议修复方案**：
  改用显式栈迭代遍历并限制最大嵌套深度（如 32 层，超限抛 `ValueError` 返回 422），同时改用 `node.lstrip().lower().startswith("data:image/")`。
- **修复风险及优先级**：**P2**。修复隔离在单函数内，风险极低。

---

##### [MED-08] 认证接口在持数据库连接与 `User` 排他行锁期间同步执行 Argon2id（~19 MiB/次），存在连接池耗尽与 512 MiB 容器 OOM 风险
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`backend/app/auth.py:243-290, 405, 446-453, 473-478`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/auth.py#L243-L290)
  - [`backend/ops/hk/compose.yaml:43`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/compose.yaml#L43)
- **相关代码与实际调用链**：
  `POST /v1/auth/{register,login,password/reset,password/change,delete}` → 开启 SQLAlchemy 事务并加 `User FOR UPDATE`（或 `pg_advisory_xact_lock`）→ 同步调用 `PasswordHasher`（Argon2id `memory_cost=19456 KiB`）。
- **问题产生原因**：
  CPU/内存密集型 Argon2id 哈希与校验被放置在数据库事务和行锁内部执行；`change` 在锁内连续执行两次 Argon2（verify + hash）；`register` 在 hash 与 `flush` 之后才检查 `body.agreements`。
- **触发条件及影响范围**：
  认证突发并发（15–25 个并发请求）时可同时占满 SQLAlchemy 默认 15 连接池并推高 `api` 容器内存（仅 `512m` 上限）触发 OOM 或拖慢全站业务查询。
- **复现或验证证据**：
  对照 `auth.py` 事务边界、Argon2 参数与 `ops/hk/compose.yaml:43` `mem_limit: 512m` 计算核实（20 并发 × ~19 MiB ≈ 380 MiB 瞬时峰值叠加常驻进程内存逼近上限）。
- **建议修复方案**：
  先校验协议并在专用 4–6 并发信号量内完成 Argon2 哈希/校验，再开启短事务锁 `User` 复核 `password_hash` 未变更且 `status == "active"` 后提交。
- **修复风险及优先级**：**P2（配合 `CRIT-01` 恢复单 IP 限流后风险可控，仍建议尽快解耦）**。需留意先验后锁时复核密码版本避免并发改密竞争。

---

##### [MED-09] 香港部署运行于 `ENVIRONMENT=test` 弱化配置护栏，`HEALTH_CONTENT_KEY_FILE` 异常被静默吞掉且 `/health/ready` 探活不全
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`backend/app/config.py:56-71`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/config.py#L56-L71)
  - [`backend/ops/hk/compose.yaml:8, 13`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/compose.yaml#L8)
  - [`backend/app/health_sync.py:69-73`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/health_sync.py#L69-L73)
  - [`backend/app/main.py:254-260`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/main.py#L254-L260)
- **相关代码与实际调用链**：
  `ops/hk/compose.yaml:8` 设 `ENVIRONMENT=test` → `config.py:56-71` 仅在非 `test` 阻断危险测试模式；`HealthSync.__init__` 捕获 `ValueError: pass` 静默置 `vault=None`；`/health/ready`（`main.py:254-260`）仅查 `ai_requests`/`users`/`ai_attempts` 三表。
- **问题产生原因**：
  `config.py` 禁止 `production` 迫使线上使用 `ENVIRONMENT=test`；内容密钥加载失败未 fail-fast 也无日志；就绪探针未随 0011–0015 迁移更新。
- **触发条件及影响范围**：
  香港发版若漏跑 0015 迁移或密钥文件权限/格式配置错误，容器仍报告 `/health/ready` 200 健康，直至真实用户请求 `/v1/sync/*` 或 `/v1/sync/photos/*` 时全线 503/500；且 `ENVIRONMENT=test` 绕过了对 `legacy_mock`/`mock_mail_capture`/`seed-synthetic` 的运行期防御。
- **复现或验证证据**：
  对照 `config.py:56-71`、`ops/hk/compose.yaml:8,13`、`health_sync.py:69-73` 与 `main.py:254-260` 源码确认。
- **建议修复方案**：
  引入独立 `staging`/`hosted_mock` 环境枚举永久封禁测试桩；配置了 `HEALTH_CONTENT_KEY_FILE` 加载失败直接启动崩溃；`/health/ready` 补齐 `account_agreements`/`health_records`/`meal_photo_backups` 及 `health_sync.vault` 就绪检查。
- **修复风险及优先级**：**P1（0.4.2 发布前强烈建议补齐 `/health/ready` 与密钥 fail-fast）**。风险低，避免带病发版。

---

##### [MED-10] 容器、Compose、Caddy 安全加固缺口及 Worker 缺少 `stop_grace_period` 导致 60s 调用被 `SIGKILL`
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`backend/compose.yaml:1-59`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/compose.yaml#L1-L59)
  - [`backend/ops/hk/compose.yaml:1-70`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/compose.yaml#L1-L70)
  - [`backend/ops/hk/compose.release.yaml:1-49`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/compose.release.yaml#L1-L49)
  - [`backend/ops/hk/Caddyfile:1-24`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/Caddyfile#L1-L24)
  - [`backend/app/main.py:185-189`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/main.py#L185-L189)
- **相关代码与实际调用链**：
  `docker compose restart/down` → 默认 10s 后 `SIGKILL` 正在执行 `TOTAL_TIMEOUT=60s` 上游调用的 `worker`；`ops/hk/Caddyfile` 转发前未设 `request_body { max_size }` 与安全响应头；`main.py:185` 未按环境关闭 `/docs`/`/openapi.json`。
- **问题产生原因**：
  ① `worker` 缺 `stop_grace_period`；② `db`/`api`/`account-maintenance` 缺 `internal: true` 网络隔离与 `cap_drop: ["ALL"]`/`no-new-privileges`/`read_only`/`pids_limit`；③ `compose.yaml:26` 裸插值 `${POSTGRES_PASSWORD}` 遇特殊字符会破坏 DSN；④ Caddyfile 缺体大小限制与安全头；⑤ 未叠加 `compose.release.yaml` 时 `ops/hk/compose.yaml` 向子服务继承未挂载的密钥环境变量；⑥ 线上暴露 FastAPI Swagger 端点。
- **触发条件及影响范围**：
  每次重启或发版若恰有在途真 AI 调用，10s 后强杀会留下 `unknown` 冻结 ¥2.20 并逼近全局熔断阈值；大请求体在到达 Python 前未被反代拦截；容器被突破后攻击面偏大。
- **复现或验证证据**：
  完整通读 `compose.yaml`、`ops/hk/compose*.yaml`、`ops/hk/Caddyfile`、`main.py` 配置确认。
- **建议修复方案**：
  为 `worker` 设置 `stop_grace_period: 75s`；收敛网络与容器权限、加固 Caddyfile 请求体上限与响应头、清空子服务冗余密钥变量、非本地环境关闭 `/docs`/`/redoc`/`/openapi.json`。
- **修复风险及优先级**：**P2（其中 `stop_grace_period` 与 Caddy `request_body` 上限建议 0.4.2 同步合入）**。风险低，需在灰度环境验证容器 `read_only` 临时目录挂载。

---

##### [MED-11] `schemas.decode_jpeg()` 依赖 Pillow 无操作 `JpegImageFile.verify()`，截断/损坏 JPEG 绕过校验消耗不可退回额度
- **严重程度**：Medium ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`backend/app/schemas.py:17-34`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/schemas.py#L17-L34)
  - [`backend/app/deepseek_provider.py:142`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/deepseek_provider.py#L142)
- **相关代码与实际调用链**：
  `POST /v1/ai/requests` → `schemas.decode_jpeg()` → `Image.open(io.BytesIO(raw))` → `image.verify()`（在 Pillow `JpegImageFile` 上为空操作）。
- **问题产生原因**：
  Pillow `11.2.1` 的 `JpegImageFile._open()` 在 `SOS (0xFFDA)` 即停止，且 `verify()` 仅关闭句柄不解码扫描流也不校验 `EOI (0xFFD9)`；`Image.open()` 未传 `formats=("JPEG",)` 也未检验 `min(image.size) > 0`。
- **触发条件及影响范围**：
  损坏或恶意构造的截断 JPEG 能通过 API 入队与 Worker 预检，发出上游真 AI 请求并扣除用户不可退回发送次数与费用。
- **复现或验证证据**：
  隔离 Python 实测：仅含帧头与 SOS 头、0 字节像素扫描数据、无 EOI 的 623 字节截断 JPEG 顺利通过 `decode_jpeg()`，而 `Image.load()` 抛出 `OSError: image file is truncated (0 bytes not processed)`。
- **建议修复方案**：
  改为 `Image.open(io.BytesIO(raw), formats=("JPEG",))`，检查 `min(image.size) > 0 and max(image.size) <= 1280` 后调用 `image.load()`（确保 `LOAD_TRUNCATED_IMAGES = False`）。
- **修复风险及优先级**：**P2（真实 AI 放行前必解）**。CPU 开销轻微，安全收益明确。

---

##### [MED-12] 未限流 `/v1/ai/requests/{id}/cancel` 预抢全局 `ai_control FOR UPDATE` 锁；Worker 心跳遇单次 DB 瞬态异常永久退出
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`backend/app/queue.py:863-888`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/queue.py#L863-L888)
  - [`backend/app/worker.py:49-56`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/worker.py#L49-L56)
- **相关代码与实际调用链**：
  `POST /v1/ai/requests/{id}/cancel` → `Queue.access(..., action="cancel")`（先锁 `ai_control FOR UPDATE` 再查 `AIRequest`）；`Worker.run_one()` 心跳子线程 `except SQLAlchemyError: return`。
- **问题产生原因**：
  ① `/cancel` 在确认请求是否存在、是否归属当前用户或是否已终态之前就排他锁住全站单例 `ai_control`；② 心跳线程将任何瞬态数据库异常视为永久停止条件直接退出线程。
- **触发条件及影响范围**：
  ① 任意已登录用户对随机 UUID 高频调用 `/cancel` 即可争抢全站 `ai_control` 行锁拖慢所有 AI 入队与派发；② 线上数据库 1 秒抖动会导致在途 60s 真 AI 请求失去租约续期，最终被判 `lease_expired_uncertain` 丢弃付费结果。
- **复现或验证证据**：
  对照 `queue.py:863-888` 锁获取次序与 `worker.py:49-56` 异常分支源码核实。
- **建议修复方案**：
  `/cancel` 先做无锁预检（404/410/已终态直接返回不碰 `ai_control`）并加每用户限流；`heartbeat()` 捕获 `SQLAlchemyError` 后记录告警并 `continue` 重试，仅在返回 `False` 或不可恢复 `Fault` 时退出。
- **修复风险及优先级**：**P2**。修复范围局部、风险低。

---

##### [MED-13] `budget_policy.py` 存在 READ COMMITTED 幻读插入竞态、全历史 `cny:user:*` 行锁放大与同秒排序不确定性
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：[`backend/app/budget_policy.py:52-62, 83-103, 210-228`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/budget_policy.py#L210-L228)
- **相关代码与实际调用链**：
  `grant_budget(scope="user_daily_default")` 扫描 `BudgetAccount.id LIKE 'cny:user:%:____-__-__' FOR UPDATE` 并并发于 `Queue.ensure_user_account()`；`_default_allowance()` 按 `(period DESC, created_at DESC)` 取首条。
- **问题产生原因**：
  ① 调整全站日默认额度未锁 `AIControl`，与并发首次建账户在 PG READ COMMITTED 下存在幻读插入竞态；② SQL 层面未按日期过滤，锁住全部历史天数账户并在循环内做 N+1 查询；③ 缺少同秒确定性次序键。
- **触发条件及影响范围**：
  用户增长后调整默认日预算将锁住大量历史行并阻塞全站 AI 入队，且并发首单用户可能拿到旧日额度；同一秒内连续授权可能返回不确定结果。
- **复现或验证证据**：
  对照 `budget_policy.py:52-62, 83-103, 210-228` SQL 查询与事务锁范围确认。
- **建议修复方案**：
  锁 `AIControl` 串行化默认额度变更与首建账户；在 SQL 中下推日期下界并消除 N+1 聚合；为 `_default_allowance` 增加 `amount DESC, id DESC` 次序键。
- **修复风险及优先级**：**P2**。建议与 PG 并发测试一起验证。

---

##### [MED-14] `AccountSession` 无状态变更订阅导致 `AccountContext.phase` 陈旧；`authenticate()` 过早递增 `generation` 且 `logout()` 在刷新在途漏撤销服务端会话
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/application/accounts/session.ts:67-84, 91, 103, 119, 186, 210, 220-238`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/accounts/session.ts#L67-L84)
  - [`health-ai-app/src/app/accounts/AccountBoundary.tsx:22, 71, 111, 155-160`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/accounts/AccountBoundary.tsx#L22)
  - [`health-ai-app/src/features/me/SyncSettingsScreen.tsx:31, 88-103`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/me/SyncSettingsScreen.tsx#L31)
- **相关代码与实际调用链**：
  离线冷启 → `AccountBoundary` 记录 `phase='offline'` → 恢复联网后后台同步触发 `auth.refresh()` 使内部 `auth.state.phase='ready'` → 因无订阅回调，`AccountContext.phase` 永不更新 → `SyncSettingsScreen` 读取陈旧 `phase` 隐藏「立即同步」并禁用 0.4.2 照片云备份开关。
- **问题产生原因**：
  ① `AccountSession` 缺少向 React 状态层发布变更的订阅机制；② `authenticate()` 在网络返回前递增 `this.generation`，且抛 `agreements_required` 时未登出已签发 `pair`；③ `logout()` 在 `this.flight` 刷新在途且旧 `access` 临期时跳过服务端撤销。
- **触发条件及影响范围**：
  所有离线冷启后恢复联网的托管账号用户均会卡在「需重新登录」而无法开启 0.4.2「餐食照片云备份」或点击「立即同步」；反方向上服务端踢下线也无法实时驱动界面跳登录；登出与刷新并发时服务端会话可能持续有效至过期。
- **复现或验证证据**：
  沿 `session.ts:67-238` → `AccountBoundary.tsx:22-160` → `SyncSettingsScreen.tsx:31-103` 全调用链核实无任何 listener 注册或状态同步。
- **建议修复方案**：
  为 `AccountSession` 增加 `subscribe()` 并在 `AccountBoundary` 同步更新 `state`；延迟 `++this.generation` 至鉴权成功（`agreements_required` 尽力登出临时 `pair`）；`logout()` 在清本地后补撤销在途刷新产出的令牌。
- **修复风险及优先级**：**P1（阻断离线恢复后的 0.4.2 照片云备份开关，建议 0.4.2 发布前修复）**。改动清晰、风险低。

---

##### [MED-15] 托管模式 `runGateway()` 恢复纠正任务漏带 `userDescription`、仅轮询 `pending[0]` 饥饿后续任务、取消窗口遗留 `ai_gateway_operation:*` 标记
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/application/jobRunner.ts:441-449, 495-503, 525-544, 583, 602-606`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/jobRunner.ts#L495-L503)
  - [`health-ai-app/src/infrastructure/persistence/mealRepository.ts:305-313, 535-548`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/persistence/mealRepository.ts#L305-L313)
- **相关代码与实际调用链**：
  App 重启/前台恢复 → `runGateway()` → `gatewayPendingJobs()`（仅选基础列）→ 仅取 `pending[0]` 并传 `userDescription: null` → 进 `acceptRecognition()`；另在 `reserveRequest()` 与 `gateway.submit()` 之间若遇取消则跳过清除 `ai_gateway_operation:<jobId>`。
- **问题产生原因**：
  ① `gatewayPendingJobs()` 未读 `result_json`/`user_description` 并硬编码 `null`，绕过纠正任务不可靠结果保护；② 轮询只处理队列首项 `pending[0]` 即返回；③ 预留标记写入与实际发网之间缺取消回滚清理。
- **触发条件及影响范围**：
  多餐并发提交或杀进程恢复纠正任务时，后续任务被队首饥饿延迟；纠正任务可能接受坏结果；在途取消/切号可能使任务永久滞留空刷 404 后锁死 `delivery_uncertain`。
- **复现或验证证据**：
  逐行核对 `jobRunner.ts:441-606` 与 `mealRepository.ts:305-313, 535-548` 确认。
- **建议修复方案**：
  `gatewayPendingJobs()` 补读 `idempotency_key`/`result_json`/`user_description` 复用 `claimNextJob` 规则；非定向轮询遍历所有 `pending` 任务；未发送即取消时事务内回滚预留并删去 `ai_gateway_operation:*`。
- **修复风险及优先级**：**P2**。风险低，易于单测覆盖。

---

##### [MED-16] 健康同步本地恢复与保留清理数据一致性缺陷（复活餐食照片永删、伪 `completed` 任务、保留清理重推墓碑）
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts:295-325, 341-354`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts#L311-L354)
  - [`health-ai-app/src/infrastructure/persistence/retention.ts:28-37, 60-86`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/persistence/retention.ts#L60-L86)
- **相关代码与实际调用链**：
  远端合并复活已删餐食 → `applyMeal()` L316 跳过所有本机 `status='deleted'` 照片，L341-351 为无已完成 `sources` 的餐食强插 `state='completed'` 占位 `ai_jobs`；定时清理 `retention.ts` 直接删 24h 前已删餐食子行触发 `sync_*_delete` 触发器。
- **问题产生原因**：
  ① 冲突复活整餐与单照删除共用 `local.status === 'deleted'` 跳过分支；② 占位 `ai_jobs` 硬编码 `state='completed'`；③ `retention.ts` 写事务未包裹 `withRemoteApplyGuard` 且 L63 漏检非空 `payload_json` 的待推墓碑。
- **触发条件及影响范围**：
  多设备并发「一端删餐、一端改餐」后餐食复活但全部照片永久消失；未识别/失败餐食同步到他端被伪造为已完成任务；本地运行超过 24h 后保留清理会反复把已删餐食重新推入 `sync_outbox` 产生冗余同步流量。
- **复现或验证证据**：
  对照 `cloudSyncRepository.ts:295-354`、`migrations.ts` `sync_*` 触发器及 `retention.ts:28-86` 逐行核验确认。
- **建议修复方案**：
  ① 整餐由 `deleted_at IS NOT NULL` 复活时允许远端非删除照片恢复为 `'missing'`；② 占位 `ai_jobs` 的 `state` 跟随 `safeStatus` 并在真实 `sources` 到达时清除；③ `retention.ts` 全部写事务包裹 `withRemoteApplyGuard` 并跳过任意在 `sync_outbox` 中的餐食。
- **修复风险及优先级**：**P2**。需与 `HIGH-01` 联动回归多端删餐/删照冲突单测。

---

##### [MED-17] `RecordsDataController` 在 StrictMode/重放后永久卡死 `loading: true`；`MealRoute` 陈旧闭包覆盖、跨餐泄漏 ref 与 `useMealDetail` 警告泄漏
- **严重程度**：Medium ｜ **确认状态**：已确认（隔离复现 + 代码验证）
- **文件路径及行号**：
  - [`health-ai-app/src/features/records/recordsDataController.ts:56-79, 149-163`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/records/recordsDataController.ts#L149-L163)
  - [`health-ai-app/src/app/screens/MealRoute.tsx:48-52, 150-151, 173-199`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/screens/MealRoute.tsx#L173-L199)（`fd0fe3c` 行号，工作区顺延 2 行）
  - [`health-ai-app/src/app/screens/AppRouter.tsx:129`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/screens/AppRouter.tsx#L129)
  - [`health-ai-app/src/app/useMealDetail.ts:26-36`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/useMealDetail.ts#L26-L36)
- **相关代码与实际调用链**：
  `RecordsDataController.setContext()` → 在途读取开始 → `dispose()`（仅递增 `dashboardGeneration` 不清空 `this.context`）→ `activate()` → `setContext(相同参数)` 早退；`AppRouter.tsx:129` 无 `key` 复用 `<MealRoute>`；`MealRoute` `edit.refresh` 直接用闭包 `d` 调 `setDetail`。
- **问题产生原因**：
  `dispose()` 丢弃结果却保留相等判断依据 `this.context`；`MealRoute` 切换 `mealId` 未重置实例与状态，`onResolveReplace` 用 `Promise.all` 而非 `Promise.allSettled`；`useMealDetail` 未随 `detailId` 清空旧 `detailWarning`。
- **触发条件及影响范围**：
  React StrictMode 或快速切页重挂后饮食页永久卡在加载骨架屏；快速在不同餐食详情间切换或并发编辑时可能串显前一餐的错误/加载状态或用陈旧详情覆盖新状态。
- **复现或验证证据**：
  隔离 Node 24 实测：`RecordsDataController` 在 `setContext` 进入在途读取后调用 `dispose()` → `activate()` → `setContext(相同参数)`，输出 `loading: true, data: null` 且永不再发查询；其余调用链经源码逐行核实。
- **建议修复方案**：
  `dispose()` 重置 `this.context = null`；`AppRouter` 为 `<MealRoute key={route.mealId} />` 加键；`edit.refresh` 改用函数式 `setDetail` 并调 `bumpDetailEpoch()`；`onResolveReplace` 改用 `Promise.allSettled`；`detailWarning` 随 `mealId` 清空。
- **修复风险及优先级**：**P2**。修复范围局部、风险低。

---

##### [MED-18] 客户端 UI 生命周期、定时器/动画泄漏、双点竞态及日志脱敏集无限滞留令牌
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/app/localRecovery.ts:4, 19-70`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/localRecovery.ts#L19-L70) + [`useLocalSnapshot.ts:64-73`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/useLocalSnapshot.ts#L64-L73)
  - [`health-ai-app/src/app/useAppBoot.ts:28-44`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/useAppBoot.ts#L28-L44)
  - [`health-ai-app/src/features/recipes/RecipeDetailScreen.tsx:139, 151, 155`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/recipes/RecipeDetailScreen.tsx#L139), [`RecipeStack.tsx:21, 32, 38`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/recipes/RecipeStack.tsx#L21), [`RecipeAssistantDock.tsx:96-104`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/recipes/RecipeAssistantDock.tsx#L96-L104)（`fd0fe3c`）, [`Sheet.tsx:44`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/ui/moonlight/Sheet.tsx#L44)
  - [`health-ai-app/src/features/meals/MealResultScreen.tsx:308-315`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/meals/MealResultScreen.tsx#L308-L315), [`RecordsScreen.tsx:59-71`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/records/RecordsScreen.tsx#L59-L71), [`MealCameraScreen.tsx:82-104`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/meals/MealCameraScreen.tsx#L82-L104)
  - [`health-ai-app/src/infrastructure/logging/logger.ts:17-30`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/logging/logger.ts#L17-L30)
- **相关代码与实际调用链**：
  `useLocalSnapshot` 心跳与用户刷新共用 `createLocalReader`；`useAppBoot` 启动链；`RecipeDetailScreen`/`Sheet`/`RecipeAssistantDock` 动画回调；`MealResultScreen`/`RecordsScreen`/`MealCameraScreen` 按钮点击；`AccountSession` 令牌刷新 → `logger.registerSecretForRedaction()`。
- **问题产生原因**：
  ① `createLocalReader` 覆盖 `latest` 而不合并参数，且失败后 3s `setTimeout` 不可取消；② `useAppBoot` 两步之间缺 `cancelled` 检查且 `deferredStartupMaintenance` 无 `.catch()`；③ 关闭动画卸载时未 `.stop()` 且不判 `{ finished }`，`reduceMotion` 下漏清 `takenId`，`slideAway` 被打断锁死 `closing`；④ 删餐与快门仅靠 React state 防双击；⑤ `logger.ts` `knownSecrets` `Set` 仅增不删。
- **触发条件及影响范围**：
  心跳刷新可吞掉用户全量刷新；快速退出食谱/弹层可能误弹无关路由或锁死浮层交互；同帧双击可并发触发两次删餐或连拍；长会话中每 10 分钟轮换的旧 `access_token`/`refresh_token` 永久滞留内存并拖慢每次写日志的脱敏扫描。
- **复现或验证证据**：
  逐文件通读上述 9 个前端源码模块并交叉检查所有调用方确认。
- **建议修复方案**：
  补齐 `createLocalReader` 参数合并与可中止睡眠、`useAppBoot` 取消检查与 `.catch`、动画卸载 `.stop()` 与 `finished` 守卫、破坏性/快门操作 `useRef` 同步锁，以及在登出/注销/切号/删 Key 时清理 `knownSecrets`。
- **修复风险及优先级**：**P2**。可按模块分批小步修复，风险低。

---

##### [MED-19] Android Manifest、Expo 构建配置、本地脚本与契约安全/一致性缺口
- **严重程度**：Medium ｜ **确认状态**：已确认（`apkanalyzer` 实测 APK + 代码验证）
- **文件路径及行号**：
  - [`health-ai-app/app.json:32-37, 55`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/app.json#L32-L37), [`health-ai-app/eas.json:14-15, 50`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/eas.json#L14-L15), [`plugins/androidBuildProfile.cjs:69-72`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/plugins/androidBuildProfile.cjs#L69-L72)
  - [`health-ai-app/scripts/start-web-preview.cjs:96, 124`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/scripts/start-web-preview.cjs#L96), [`scripts/scan-secrets.js:13-21`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/scripts/scan-secrets.js#L13-L21), [`scripts/audit-production-bundle.ts:30-33`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/scripts/audit-production-bundle.ts#L30-L33), [`health-ai-app/.easignore`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/.easignore)
  - [`backend/contracts/client-reference/`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/contracts/client-reference), [`backend/openapi.json`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/openapi.json)
- **相关代码与实际调用链**：
  Expo Prebuild/EAS 构建链（`app.json`/`eas.json`/`plugins/*`/`.easignore`）→ Android APK Manifest；本地预览代理脚本 `start-web-preview.cjs`；审计脚本 `scan-secrets.js` & `audit-production-bundle.ts`；后端契约快照 `client-reference/*` & `openapi.json`。
- **问题产生原因**：
  ① `app.json`/插件未为 Android API 24–27 设置 `android:usesCleartextTraffic="false"`，且生产构建未剥离 `expo-dev-client` 与其 `BROWSABLE` 深链 `exp+app://`；② `expo-secure-store` 依赖逆序 Mod 覆盖备份规则；③ `eas.json` `development` 开启原型开关劫持主 App、`hosted-internal` 硬编码公网 IP、`gateway-test`/`preview` 未禁危险变量覆盖；④ `start-web-preview.cjs` 盲目改写任意 `Origin` 头；`artifacts/`（1.6 GB）未进 `.easignore`；`scan-secrets.js` 仅扫 `sk-...` 且漏扫 `.py/.sh/.kt/.sql`；`audit-production-bundle.ts` 未覆盖 `hosted-internal`；⑤ `client-reference/*` 3/5 漂移，`openapi.json` 缺 0.4.0–0.4.2 9 个端点与 10 个 Schema。
- **触发条件及影响范围**：
  Android 7–8.1 设备不阻止明文 HTTP 降级，第三方 App/网页可拉起 `exp+app://`；运行本地预览代理时任意恶意网页存在本地 CSWSH 风险；EAS 云构建会上传 1.6 GB 历史 APK/日志；安全扫描与生产产物审计存在显著覆盖盲区。
- **复现或验证证据**：
  对现存 `health-ai-app/artifacts/qingshiji-0.4.1-vc55-hosted-internal.apk` 执行 `apkanalyzer manifest print` 实测确认 `minSdkVersion=24`、无 `usesCleartextTraffic`/`networkSecurityConfig`、存在 `exp+app://` `BROWSABLE` `intent-filter`；并逐项核对脚本、`.easignore` 与 `openapi.json` 路由差异。
- **建议修复方案**：
  增加 `usesCleartextTraffic="false"` 配置插件；仅在 `development` 引入 `expo-dev-client`；`artifacts/` 加入 `.easignore`；收敛 `start-web-preview.cjs` Origin 白名单；扩展 `audit-production-bundle.ts` 覆盖 `hosted-internal`；清理或同步 `client-reference/*` 并重新导出 `openapi.json`。
- **修复风险及优先级**：**P2（其中 API 24–27 禁明文、移除生产包 `expo-dev-client` 与 `.easignore` 建议 0.4.2 前完成）**。配置改动风险低，需在构建后用 `apkanalyzer` 复核 Manifest。

---

#### D. Low 级别问题（10 项）

| 编号 | 位置 | 问题与根因 | 验证状态 | 建议修复 | 优先级 |
| --- | --- | --- | --- | --- | --- |
| **LOW-01** | [`backend/ops/auth_maintenance.py:14-17`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/auth_maintenance.py#L14-L17)、[`backend/app/account_maintenance.py:17-31`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/account_maintenance.py#L17-L31) | `ops/auth_maintenance.py purge` 仅调用一次 `auth.purge()`（最多 100 条），忽略 `more` 返回值即打印 `"completed"` 且实例化了整套 `create_app`；`account_maintenance.py` 批排空时不检查 `stopped`（`SIGTERM` 无响应）、仅捕获 `SQLAlchemyError` 且无运行日志。 | 已确认（代码验证） | CLI 改为直连 `Auth` 并循环 `while auth.purge(): pass`；守护进程批循环检查 `stopped`、补结构化日志与异常容错。 | P3 |
| **LOW-02** | [`backend/app/auth.py:137-162, 323-330`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/auth.py#L137-L162) | `Auth.issue()` 内四次调用 `self.now()`，跨刷新过期最后一秒可能产出 `expires_in <= 0` 或 `access_expires > refresh_expires`。 | 已确认（代码验证） | 单次采样 `now = self.now()` 传入 `issue()`，`access_seconds <= 0` 抛 401。 | P3 |
| **LOW-03** | [`backend/app/health_sync.py:583-621`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/health_sync.py#L583-L621)、[`backend/app/recipes.py:34-82`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/recipes.py#L34-L82) | 3-way `merge()` 后未复检 64 KiB `MAX_PAYLOAD_BYTES`，且过期 `weight_entry` 冲突前多余解密 2 次；`/v1/recipes/*` 抛 `HTTPException` 被 `main.py:243` 全映射为 `"bad_request"` 且列表/详情缺 `ETag`/`Cache-Control`。 | 已确认（代码验证） | 前置 `entity_type` 检查并复检合并后体积；`recipes.py` 改抛 `Fault` 并补 `.get("cover_revision")`。 | P3 |
| **LOW-04** | [`backend/app/auth_schemas.py:30-35, 72`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/auth_schemas.py#L30-L35)、[`sync_schemas.py:64`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/sync_schemas.py#L64)、[`mail.py:35-48`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/mail.py#L35-L48) | 字符串字段允许 `\x00`，PG 抛 `DataError` 映射为 503 `"server"` 而非 422；`FileTestMailbox` 在 `/tmp/qingshi-test-mail` 缺属主与 `O_NOFOLLOW` 检查；Pydantic 报 6 条 `Field(repr=False)` 告警且 `Tokens` 令牌字段未标 `repr=False`。 | 已确认（隔离复现） | 校验层拒绝 `\x00`；测试邮箱校验属主与 `O_NOFOLLOW`；改用 `Annotated`/正确 `repr=False` 写法。 | P3 |
| **LOW-05** | [`backend/app/gateway_provider.py:155-162`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/gateway_provider.py#L155-L162)、[`worker.py:46, 94-97`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/worker.py#L46)、[`reconciliation.py:23-38`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/reconciliation.py#L23-L38)、[`ops/ai_maintenance.py:74-77`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/ai_maintenance.py#L74-L77)、[`queue.py:713-716`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/queue.py#L713-L716)、[`send_limits.py:141-154`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/send_limits.py#L141-L154) | `response_result` 接受 `NaN`/`Infinity` 且代码围栏切分与客户端不一致；`worker.py:46` `build_request()` 在 `try:` 外，坏负载循环重试 24h 无日志；私钥文件检验在 5 处实现不一致（缺 `O_NOFOLLOW`/`S_ISREG`/`st_uid`）；`seed-synthetic` 未检查 `provider == "mock"`；`finish()` 硬编码比对 `CNY_POLICY` 而非 `not price.synthetic`；`send_limits.available` 共享额度仅扣减单用户在途数。 | 已确认（代码验证） | 统一私有文件安全打开函数；`build_request` 移入 `try`；`json.loads` 禁用 `NaN`/`Infinity`；修正 `seed-synthetic` 与 `not price.synthetic` 判定。 | P3 |
| **LOW-06** | [`health-ai-app/src/application/cloudSync.ts:541-547`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/cloudSync.ts#L541-L547)、[`useAppLifecycle.ts:80-93`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/useAppLifecycle.ts#L80-L93)、[`recoveryCoordinator.ts:23-35`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/recoveryCoordinator.ts#L23-L35) | `instrumentCloudSyncWrites` 对一切事务/写入都调用 `sync.notifyLocalChange()`；托管模式下 `useAppLifecycle` 每 30s 既调 `sync.start()` 又无条件跑 `due_check`（其 `recoveryCoordinator.permit` 开事务再次唤醒同步），造成每 30 秒双次 `/v1/sync/pull`。 | 已确认（代码验证） | `recoveryCoordinator` 与 `recipeCatalog` 使用未包装同步触发的 `db`，或 `notifyLocalChange` 仅在 `sync_outbox` 非空时调度。 | P2 |
| **LOW-07** | [`health-ai-app/src/application/clearData.ts:72`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/clearData.ts#L72)、[`photoStore.ts:2, 59, 79`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/photos/photoStore.ts#L59)、[`mealRepository.ts:253, 881, 1066`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/persistence/mealRepository.ts#L1066)、[`recipeAssistant.ts:135-141, 180`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/recipeAssistant.ts#L135-L141)、[`healthRepository.ts:87, 140`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/persistence/healthRepository.ts#L87)、[`jobRunner.ts:516`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/jobRunner.ts#L516) | ① `clearAllData`/`clearSyncBusinessData` 漏删 `meal_photo_file_deletions`；② `photoStore.ts` 从 `preparedImageCache.ts` 而非 `imagePrep.ts` 调失活函数，漏掉在途 `inflight` 围栏；③ `saveFoodCorrection`/`MealPhotoCloud` 漏加 `NOT retiredReplaceJob`；④ `canDiscardForRetake` 未计手动纠正食物；⑤ `askGateway` 遇 502/504 写 `delivery_uncertain` 却未返回 `resume` 句柄；⑥ 多设备时钟快慢差可导致 `PlanningError('clock')` 锁死健康档案编辑；⑦ `runGateway` 发现缺文件未调 `markPhotoMissing`，多图重识存 `""` 而非 `null`。 | 已确认（代码验证） | 逐项补齐表清单、统一缓存围栏、补 `retiredReplaceJob`/手动食物判断/`resume` 句柄，时钟校验容忍跨端小幅偏移。 | P3 |
| **LOW-08** | [`health-ai-app/src/app/queueTriggers.ts:7-11`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/queueTriggers.ts#L7-L11)、[`SyncSettingsScreen.tsx:16-30, 52`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/me/SyncSettingsScreen.tsx#L16-L30) | `createQueueTriggers` 要求 `background -> active` 直切，iOS 走 `background -> inactive -> active` 导致 `app_resume` 永不触发；`SyncSettingsScreen` 在后台持续 3s 轮询且吞掉 `photoCloud.hasConsent()` 错误致永久卡在「读取中」。 | 已确认（代码验证） | 记录 `wasBackground` 标记；后台暂停轮询并展示读取失败重试。 | P3 |
| **LOW-09** | [`health-ai-app/package.json:32`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/package.json#L32)、[`health-ai-app/app.json:57`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/app.json#L57) | 生产原生依赖 `@react-native-community/datetimepicker@9.2.1` 在 `src/` 中 0 引用，却仍作为 Expo 插件自动链接进全部 Android/iOS 安装包。 | 已确认（代码验证） | 从 `package.json`、`app.json`、`package-lock.json` 移除并更新 `preview-integration.test.ts`。 | P2 |
| **LOW-10** | [`backend/ops/server-checks.sh:3, 14-15`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/server-checks.sh#L14-L15)、[`health-ai-app/scripts/verify-android-apk.cjs:48`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/scripts/verify-android-apk.cjs#L48)、[`MealCameraScreen.tsx:67, 121`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/meals/MealCameraScreen.tsx#L67) | `server-checks.sh` 在 `set -eu` 下遇无免密 `sudo ufw` 中断后续检查；`verify-android-apk.cjs` 未执行 `apksigner verify`；`MealCameraScreen` 的 `Linking.openSettings()` 与内部诊断屏 `.then` 缺 `.catch`。 | 已确认（代码验证） | 补 `|| true`、发布校验补 `apksigner verify`、补 `.catch`。 | P3 |

---

#### E. Info 级别观察项（5 项）

1. **休眠的密码找回/重置端点**（`backend/app/auth.py:254-260, 353-414`、`backend/app/mail.py`）：当前注册从不写 `email_verified_at`，运行时仅接入空实现的 `MockMailer`，`/v1/auth/password/{forgot,reset}` 对新账号不可用，对历史已验证账号亦只写 `Challenge` 不发信却返回 `202 accepted`。
2. **数据库次要演进项**（`backend/app/db.py`、`immutability.py`、`main.py:177`、`Dockerfile:1`）：`ix_health_sync_conflicts_user_id` 与 `(user_id, operation_id)` 唯一索引冗余；时间戳列为 32 位 `Integer`（Y2038 限制）；不可变审计表触发器未覆盖 `BEFORE TRUNCATE`；`create_app` 无 FastAPI lifespan 释放 `engine.dispose()`；`Dockerfile` 基础镜像按 tag `python:3.12.10-slim` 而非 `@sha256:` digest 固定；`mock_access_token` 在 `account` 模式下依然强制必填却不使用。
3. **APK 体积与渲染观察**（`vc55` APK 实测）：尽管 `app.json:52` 设 `barcodeScannerEnabled: false`，`vc55` APK 仍内置 MLKit 条码模型与 `GmsBarcodeScanningDelegateActivity`；`MealResultScreen.tsx:197` 每次渲染调 `mealTitle()` 会重复 `JSON.parse(record.result_json)`。
4. **`vendor/deepmerge` 本地补丁跟踪**（`health-ai-app/vendor/deepmerge/`）：用于修复 `GHSA-gcqx-w48m-w2h4`（dev 依赖 `jest-config` 传递引入），因以 `link: true` 托管在锁文件中会脱离 `npm audit` 跟踪，待上游发版后建议回归官方依赖。
5. **当前工作区未提交改动观察（非 `fd0fe3c` 基线）**：
   - `health-ai-app/f2t7e7uk`、`siniz4__`、`v4kpr2km` 三个未追踪 4 字节 `blat` 文件为 CPython `tempfile` 探测残余（良性垃圾文件，但不受 `.gitignore`/`.easignore` 忽略，建议删除）。
   - 未提交修改后的 `src/features/recipes/useRecipeSession.ts` 将 `closePanel()` 改为 `collapsePanel()`，去掉了清空 `messages`/`exchanges` 与中止在途请求的入口，导致长会话中界面消息数组单调增长。
   - 审查期间工作区 `AccountScreen.tsx` 与 `authValidation.ts` 正处于实时修改中，曾短暂出现 `tsc`/ESLint/测试漂移，至审查结束时工作区已重新通过测试，提交前需确保原子性校验。

---

### 四、整体代码质量评价及依据

- **总体评分定位**：**中上（设计意识强、核心不变量严谨，但 0.4.2 增量功能与并发边界验证不足）**。
- **显著优势（已交叉验证确认安全/高质量）**：
  1. **密码与会话机制扎实**：Argon2id 参数合理、登录防账号枚举（未知邮箱走 dummy verify）、全链路不透明高熵令牌存 SHA-256 摘要、刷新令牌轮换与重放全族吊销（`auth.py`）、前后端日志脱敏与 `Cache-Control: no-store`。
  2. **静态加密与 AAD 绑定规范**：`ContentVault` 使用 AES-256-GCM + 随机 96-bit Nonce，AAD 绑定 `user_id`/`entity_type`/`entity_id`/`revision`/分块偏移，阻断跨用户/跨实体密文替换；Android 端通过 `withAndroidDataExtractionRules.cjs` 在编译后 APK 中实测完整禁用 9 项云备份与设备迁移域。
  3. **AI 计费账务与单次派发护栏严格**：全整数 `Decimal`（`Numeric(24,0)`）杜绝浮点漂移、数据库触发器与 `CHECK` 强制 `ai_send_limits` 单调不可退回、不可变审计表保护、无 HTTP 暴露的管理接口、SSRF 防护彻底（硬编码 Host/TLS1.2+/禁用代理与重定向）。
  4. **前后端 SQL 注入与路径穿越防护到位**：全库坚持参数化查询、SQLite 串行队列避免嵌套事务死锁、Android `PhotoDirectory.kt` 全路径 `Os.lstat` 不跟随符号链接。
- **主要短板**：
  1. **生产基础设施与限流边界脱节**：`CRIT-01`（Caddy→Docker bridge 代理头失效）和 `CRIT-02`（无存储配额、512m 容器对抗 200 MiB 解密）在单机 SQLite 测试里完全不可见，却直接构成线上系统级故障面。
  2. **跨子系统并发锁与错误恢复一致性存在盲区**：`CloudSyncController`、`MealPhotoCloud`、`AccountSession`、`useJobQueue`、`AccountBoundary` 与 `maintenanceLock` 之间缺乏统一的状态机与互斥边界，导致多处高危竞态与数据复活/脑裂路径（`HIGH-01`–`HIGH-05`、`HIGH-10`–`HIGH-13`）。
  3. **测试体系存在结构性盲区**：29 项关键 PG 并发测试默认跳过、`expoFileOps.ts` 0.4.2 新方法被 `nodeFileOps` 完全替代、26 个前端测试过度依赖源码正则断言。

---

### 五、确认可安全删除的死代码清单

> 以下条目均经全仓库（含动态引用、Metro 别名替换、Alembic 迁移、原生桥接、构建配置与测试）交叉核验确认无运行期调用方；删除时若附带仅测该死代码的单测或旧脚本需同步清理。

| 分类 | 文件路径及行号 | 符号 / 内容 | 核验依据 |
| --- | --- | --- | --- |
| 后端应用 | [`backend/app/main.py:18, 292-296`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/main.py#L292-L296) | `create()` `legacy_mock` 分支中的 `uid` 检查及顶部 `User` 导入 | `auth_mode == "account"` 在 L273 已返回，`legacy_mock` 下 `owner` 恒为 `"m1-local-principal"`，L293-296 永不可达。 |
| 后端应用 | [`backend/app/db.py:376`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/db.py#L376) | `SYNC_ENTITY_TYPES` | 全库 0 引用（含 migrations/ops/tests/frontend）。 |
| 后端应用 | [`backend/app/auth.py:130`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/auth.py#L130) | `purpose == "verify"` 过期时长分支 | 邮箱验证已在 0007 移除，`challenge()` 仅传入 `"reset"`。 |
| 后端应用 | [`backend/app/ai_admin.py:113-160`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/ai_admin.py#L113-L160) & [`ops/ai_maintenance.py:25, 52-55, 61, 78-88`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/ai_maintenance.py#L78-L88) | `configure_cny_vision` / `seed-cny-vision` | 写入的旧无周期账户 `cny:global`/`cny:user:<uid>` 已被月/日预算取代，执行它反而导致真 AI 报 `503 budget_unconfigured`（需同步调整 `test_real_ai_continuous.py:317`）。 |
| 后端应用 | [`backend/app/deepseek_provider.py:13, 66-78`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/deepseek_provider.py#L66-L78)、[`gateway_provider.py:70-71`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/gateway_provider.py#L70-L71)、[`provider.py:8-9`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/provider.py#L8-L9)、[`mail.py:7`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/mail.py#L7) | `DOC_VERSION`、`DisabledHTTPTransport` 及 4 个未用 `Protocol`（`HTTPTransport`、`GatewayProvider`、`Provider`、`Mailer`） | 全库 0 外部引用。 |
| 后端应用 | [`backend/app/price_policy.py:70-85`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/price_policy.py#L70-L85) | `reserve_candidate`（旧 USD 估算） | `app/`、`ops/` 0 引用，仅旧测试引用。 |
| 后端运维 | [`backend/ops/hk/check_release_config.py:123-127`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/check_release_config.py#L123-L127) | 重复的 `worker.depends_on.api` 校验 | 与紧随其后的 L128-133 循环完全重复。 |
| 后端运维 | [`backend/ops/validate_auth_inside.py:102`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/validate_auth_inside.py#L102) 等 4 份历史脚本 | 断言已删除路由 `POST /v1/auth/verify-email` 返回 200 的脚本（含 `m3a/inside.py`、`m3b0/inside.py`、`m3b01/drill.py`） | 目标路由已永久移除返回 404，脚本已无法通过。 |
| 客户端依赖 | [`health-ai-app/package.json:32`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/package.json#L32) & [`app.json:57`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/app.json#L57) | `@react-native-community/datetimepicker` | `src/` 0 引用，向导测试明确断言已移除。 |
| 客户端脚本 | [`health-ai-app/scripts/export-preview-source.py`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/scripts/export-preview-source.py) | 0.2.1 时代过期导出脚本 | 漏拷 `plugins/`、`modules/photo-temp/`、`vendor/deepmerge/` 与新资源，产物无法构建。 |
| 客户端源码 | [`health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts:505`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts#L505) | `deleteWeightEntry` | 全库（含测试）0 调用。 |
| 客户端源码 | [`health-ai-app/src/infrastructure/photos/imagePrep.ts:72-81`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/photos/imagePrep.ts#L72-L81) | 重复包装 `invalidatePreparedImage`/`clearPreparedImageCache`（需先将 `inflight` 围栏合并入 `preparedImageCache.ts`） | 生产代码 0 调用，仅 `photo-processing.test.tsx` 引入。 |
| 客户端源码 | [`health-ai-app/src/infrastructure/photos/photoStore.ts:28`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/photos/photoStore.ts#L28) & [`expoFileOps.ts:126`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/photos/expoFileOps.ts#L126) | `FileOps.listPhotos()` | 生产代码已全部切换至递归 `listAllPhotos()`，0 生产调用。 |
| 客户端源码 | [`health-ai-app/src/application/mealEditing.ts:35, 48`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/mealEditing.ts#L35)、[`mealAppend.ts:12-13`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/mealAppend.ts#L12-L13) | `MealEditing.canDiscardForRetake`、`MealAppendDeps.newId`/`verifiedKeyInstance` | 生产 0 使用的冗余接口属性。 |
| 客户端源码 | [`health-ai-app/src/features/meals/MealCameraScreen.tsx:35, 108-116, 134-140`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/meals/MealCameraScreen.tsx#L108-L116) & [`usePhotoCapture.ts:273-279`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/usePhotoCapture.ts#L273-L279) | `CameraStage` 不可达分支 `'recognizing'`/`'saved_no_key'`、`NoKeySheet`、`returnHomeFromRecognition` | 生产永不进入该状态（清理需同步更新 `records-camera.test.tsx`、`camera-policy.test.ts`、`source-anchors.test.ts`）。 |
| 客户端源码 | [`health-ai-app/src/features/health/ProfileSummary.tsx:10`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/health/ProfileSummary.tsx#L10)、[`AiKeyScreen.tsx:25`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/me/AiKeyScreen.tsx#L25) | 未使用 props：`ProfileSummary.now`、`AiKeyScreen.onStartQueue` | 组件体内完全未读取。 |
| 工作区杂项 | `health-ai-app/f2t7e7uk`、`siniz4__`、`v4kpr2km` | CPython `tempfile` 探测残留（4 字节 `blat`） | 未被 git/eas 忽略，删之安全无副作用。 |

---

### 六、仍需核实的疑似死代码清单

> 以下代码在当前主发布形态（托管账号模式 `hosted-internal`）中无直接运行期入口，但涉及**旧客户端兼容、独立 BYOK 构建（`preview`/`single-request`）、历史运维演练或规划预留功能**，须产品与发布负责人确认下线计划后再决定去留：

1. **旧 BYOK / API Key 模式整套代码**（`keySetup.ts`、`keySetupValidity.ts`、`keyGate.ts`、`deleteApiKey`/`scanForKeyLeak`、`AiKeyScreen.tsx`、`infrastructure/deepseek/{client,visionRequest,recipeRequest,portionExamples,keyTestImage,errors}.ts`、以及 `jobRunner.ts`/`recipeAssistant.ts` 中的直连分支）：在 `hosted-internal` 中均不可达，但 `eas.json` 仍保留 `preview`/`development`/`single-request`/`native-test` 四个独立 BYOK profile。若 0.4.2 后不再发布独立 BYOK 包，可整体规划退役（目前须保留，但 `nativeRuntime.ts:74-78, 97` 在托管包内为每账号创建 `ApiKeyStore` 属冗余）。
2. **`backend/prompts/bundle.json` 中 `"catalog"` 键（583 KB，占文件 87.5%）**：导入 `app/provider.py` 时在每个进程常驻内存解析，但全代码库 0 处读取（`recipes.py` 另读 `/run/recipes/catalog.json`）。因 `ops/m3b1/manifest.json` 固定了 `prompt_bundle_sha256`，精简前需确认 M3-B1 证据基线是否已归档冻结。
3. **健康同步预留与写入-only 表/函数**：
   - 客户端：`cloudSync.ts:156` `deleteAllCloudAndDeviceData()`（无 UI 入口）、`clearAllData` 的 `'local'` 模式（`SCAN_PENDING`）、`cloudSyncRepository.ts:88, 268, 499-511`（`serializeEntity`、`verifyInitialManifest`、`saveWeightEntry`/`listWeightHistory`）、`mealRepository.ts:981` `setPhotoTaskDescription()`；另当前工作区未提交重构后 `mealEditing.ts:29` `updateIntake` 与 `mealRepository.ts:992` `setFoodIntake` 亦无生产调用方。
   - 后端：`HealthRecord.confirmed_order`、`HealthSyncConflict`（仅写不读的冲突归档表）、`LEGACY_AGREEMENTS`（兼容 0.4.2 之前旧客户端，待强制升级后可退役）、`pending_verification` 用户状态。
4. **后端休眠认证与历史探针/契约代码**：
   - `/v1/auth/password/{forgot,reset}` 与 `MockMailer`/`FileTestMailbox`（等接入真实发信服务前处于休眠）。
   - `legacy_mock` 认证路径（`main.py:217-221, 277-334, 371-386`、`MockProvider`）仅服务于 M1 契约单测。
   - `deepseek_transport.py` 的 `BALANCE_PATH`/`get_balance()`、`deepseek_provider.py` 的 `DeepSeekProvider`/`FakeHTTPTransport`、`price_policy.py` 的 USD `POLICY`/`cny_usage_amount`：仅由 `ops/m3b1/*` 与旧测试使用。
   - `backend/contracts/client-reference/*`（3/5 已漂移，且 `compatibility.mjs` 已直连 `health-ai-app/src/`）：建议确认后整体移除或改为 CI 自动镜像校验。
5. **非死代码复核确认（不可误删）**：`internalDisabled.tsx`、`nativeTestDisabled.tsx`、`photoTempDisabled.tsx`、`productionTransportGate.ts`、`remoteRecipeAssets.ts` 均由 `metro.config.js` 在编译期替换注入，属于有效安全隔离桩。

---

### 七、可合并的冗余实现

1. **后端私有密钥/策略文件安全读取（5 处重复）**：`dispatch_gate.py`、`deepseek_transport.py`、`reconciliation.py`、`ops/reconcile_ai.py`、`content_vault.py` 各自实现文件权限检查且安全级别不齐（`LOW-05`）→ 合并为统一 `open_private_regular_file(path, max_bytes)` 工具。
2. **后端 Token 用量校验与费用计算（3 处重复）**：`queue.py:445-469`（`Queue.cost`）、`deepseek_provider.py:22-46`（`verified_usage`）、`price_policy.py:58-67`（`cny_usage_amount`）重复校验用量字段；`queue.py:365-381` 与 `gateway_provider.py:131-146` 重复过滤 `usage` 白名单；`RESERVE_NANOYUAN` 在 `real_vision_gate.py:18` 与 `ops/m3b1/cny_vision.py:27` 重复定义 → 统一收敛到 `price_policy.py`。
3. **后端 `decode_jpeg()` 重复执行**：API 入队（`schemas.py:44`）与 Worker 发送前（`deepseek_provider.py:142`）在 AES-GCM 认证载荷上重复解码同一图片 → 强化入口 `image.load()` 校验后可精简 Worker 侧冗余解码或明确为显式纵深防御。
4. **客户端本地数据清理双实现**：`clearData.ts:70-81`（`scanAndClear`）与 `cloudSync.ts:526-538`（`clearSyncBusinessData`）表清单与 `applying_remote` 处理已开始漂移 → 统一共用同一张清理表清单与辅助函数。
5. **客户端预处理图片缓存失活双实现**：`preparedImageCache.ts:18-29` 与 `imagePrep.ts:72-81` 存在两套导出导致 `photoStore.ts` 调错版本漏掉 `inflight` 围栏 → 合并至 `preparedImageCache.ts` 单一出口。
6. **客户端其他局部冗余**：`cloudSyncRepository.ts` 的单条 `serializeEntity` 与批量 `serializeDirtyRows`；`appendPhotoRepository.ts:106-111` 逐行插入 `food_items` 未复用 `insertActiveFoodRows`；托管模式判断在 `App.tsx`/`composition.ts`/`AppRouter.tsx`/`MealRoute.tsx`/`usePhotoCapture.ts` 存在 3 种不同判法（`isManagedGatewayBuild`、`!!deps.recipeCatalog`、`!!deps.visionGateway`），建议统一为单一标志。

---

### 八、安全漏洞及数据一致性问题总览

| 编号 | 级别 | 类别 | 简要说明 | 状态 |
| --- | --- | --- | --- | --- |
| `CRIT-01` | Critical | 安全 / 可用性 | Caddy→Docker Bridge 与 `--forwarded-allow-ips=127.0.0.1` 失配致全站共享 40次/15分限流桶 | 已复现 |
| `CRIT-02` | Critical | 安全 / DoS / 0.4.2 | 照片存储无配额无格式校验、`/photos/verify` 200 MiB 放大致 512m OOM、快照表无限膨胀 | 已复现 |
| `HIGH-01` | High | 数据一致性 / 隐私 / 0.4.2 | 单张照片删除遇同步冲突导致本机已删而云端及他端永久保留 | 已复现 |
| `HIGH-02` | High | 数据一致性 | `handleFailure` 吞掉 `clearLocal` 错并重置 `sync_state`，旧代次已删数据复活入云 | 已复现 |
| `HIGH-03` | High | 数据一致性 / 隐私 | `clearAllData` 跨 `syncMode` 误判扫描标记，静默跳过删库与删照片 | 已复现 |
| `HIGH-04` | High | 数据一致性 | `linearSuperseded` 原始 `JSON.stringify` 比对导致在途编辑自冲突被旧版覆盖 | 已复现 |
| `HIGH-05` | High | 安全 / 并发 | `AccountSession.persist()` TOCTOU 销毁新 `refresh_token` 或写回已消费旧令牌 | 已复现 |
| `HIGH-06` | High | 安全 / DoS | `RequestLimits` 鉴权前抢占 4 个全局槽位，未认证慢速 POST 阻断全站 AI 与照片接口 | 代码验证 |
| `HIGH-07` | High | 安全 / 账务 DoS | 3 次用户取消 `dispatching` AI 请求即触发全站熔断、占满并发 180s 并冻结 200x 预算 | 已复现 |
| `HIGH-08` | High | 安全门禁 | `RealVisionProvider` 默认 `HTTPSConnection` 绕过 `LIVE_NETWORK_APPROVED = False` | 已复现 |
| `HIGH-09` | High | 并发 / 账务一致 | `grant_budget`/`grant_sends` 持 `User FOR UPDATE` 与 Worker `finish()` 在 PG 死锁丢付费结果 | 代码验证 |
| `HIGH-10` | High | 并发 / 一致性 | 托管 `runGateway` 未入 `jobControllers`，阻塞 `withMaintenance` 达 60 秒 | 代码验证 |
| `HIGH-11` | High | 并发 / 一致性 | 云同步、`withPhotoScan`、`removeMealPhoto`、`deferredStartupMaintenance` 绕过 `withLocalActivity` | 代码验证 |
| `HIGH-14` | High | 安全 / 0.4.2 | 生产包打入 `mock.ts` 模拟认证后端；`expoFileOps.writeVerified` 覆盖/校验缺口且零单测 | 代码验证 |
| `HIGH-15` | High | 隐私 / 原生资源 | `PhotoTempModule` 漏 `OnDestroy` 泄漏文件锁，滞留含 EXIF/GPS 原始临时图 | 代码验证 |
| `MED-04` | Medium | 数据一致性 | 跨代次 `operation_id` 重放返回新代次错误记录 | 已复现 |
| `MED-05` | Medium | 安全（授权） | 核心 `/v1/sync/*` 端点缺锁内会话撤销二次校验（TOCTOU） | 代码验证 |
| `MED-07` | Medium | 安全 / 健壮性 | `validate_payload` 递归深度无限制致 2 KB JSON 触发 500 `RecursionError` | 已复现 |
| `MED-11` | Medium | 安全 / 输入校验 | `decode_jpeg` 依赖无操作 `verify()` 放行截断损坏 JPEG | 已复现 |
| `MED-19` | Medium | 平台安全 | Android API 24–27 缺禁明文配置、生产包留 `expo-dev-client` 深链、预览代理盲改 `Origin` | 实测 APK |

---

### 九、必须在 0.4.2 发布前解决的问题（Release Blockers）

按修复依赖与风险顺序排列（14 组 0.4.2 阻断项 + 1 组真 AI 放行前置项，共覆盖 2 项 Critical、16 项 High 与 7 项核心 Medium 缺陷）：

1. **`CRIT-01`（P0）**：修正香港 Docker/Caddy 代理信任边界（`--forwarded-allow-ips` 与 Caddy 转发头覆写），并在真实代理拓扑下验证双源 IP 限流隔离。
2. **`CRIT-02`（P0）**：为 0.4.2 照片备份加上单用户/全局容量与张数配额及图像格式校验；`/v1/sync/photos/verify` 去重并消除 200 MiB/请求的全量解密与长事务 `User FOR UPDATE`；为 `HealthSyncSnapshot` 加单设备覆盖与定时清理。
3. **`HIGH-02` + `HIGH-03`（P0/P1）**：修复 `CloudSyncController.handleFailure()` 吞错导致旧代次数据复活，及 `clearAllData()` 跨 `syncMode` 跳过删库。
4. **`HIGH-01`（P1）**：修复 0.4.2 单张照片删除在同步冲突下的本机/云端永久脑裂。
5. **`HIGH-04`（P1）**：修复 `applyPushResults()` `linearSuperseded` 的 `JSON.stringify` 误判导致本机编辑被覆盖。
6. **`HIGH-05` + `MED-14`（P1）**：将 `AccountSession.persist()` 改为队列内 reducer 防令牌竞态销毁/重放，并新增订阅机制修复离线冷启后「云同步/照片备份」永久卡死「需重新登录」。
7. **`HIGH-06`（P1）**：加固 `RequestLimits` 并发槽位（鉴权前置、精确路径、Caddy 慢速与并发防护、补 `Retry-After`）。
8. **`HIGH-10` + `HIGH-11`（P1）**：将托管 `runGateway()` 接入 `jobControllers`，并将云同步/删照/扫描/启动维护纳入 `withLocalActivity` / `withMaintenance` 统一互斥边界。
9. **`HIGH-12` + `HIGH-13`（P1）**：修复 `useJobQueue` 非定向与定向重叠吞通知，及 `AccountBoundary` 注销后无锁清理数据集与重入误报成功。
10. **`HIGH-14`（P1）**：修复 `expoFileOps.writeVerified` 的覆盖、`ensureDir` 与摘要格式检查并补单测；在 `metro.config.js` 中对生产构建剥离 `accounts/mock.ts`。
11. **`HIGH-15`（P1）**：为 `PhotoTempModule` 补 `OnDestroy` 释放 `FileLock`（防止滞留含 GPS 临时图），修复 `promoteJpeg` 映射泄漏与异常脱敏。
12. **`MED-01` + `MED-02`（P1）**：修复照片云恢复不刷新列表快照、`MealThumbnail` 卡死占位图及缺 `.thumb.jpg` 回退问题；避免打开「通用设置」自动且 3 轮触发全量 `/photos/verify`，拆分 `processCache` 长事务。
13. **`MED-04` + `MED-09`（P1）**：修复跨代次 `operation_id` 重放校验；`/health/ready` 补探 `0011–0015` 关键表及 `HEALTH_CONTENT_KEY_FILE` fail-fast。
14. **`HIGH-16`（P1）**：加固 `check_release_config.py` 回环端口与卷前缀检验；在隔离 PG 17.4 上完整运行含全部 29 项 PG 并发测试及 0.4.2 新增负向/并发测试，确保 0 skipped。
15. **若 0.4.2 同步涉及真实 AI 放行，须额外前置解决**：`HIGH-07`（取消熔断 DoS）、`HIGH-08`（`LIVE_NETWORK_APPROVED` 门禁一致性）、`HIGH-09`（PG 死锁）、`MED-10`（Worker `stop_grace_period: 75s`）、`MED-11`（`decode_jpeg` 真正解码）。

---

### 十、可以后续处理的问题（0.4.2 后迭代项）

- **P2（近期安全与稳定性加固，建议 0.4.3）**：
  - `MED-03`：食谱缓存 LRU/体积上限、废弃封面自动清理、`clearAllData` 同步清 `recipe-covers/`、解除 `remoteCatalog` 与云同步的误绑定。
  - `MED-05` / `MED-06` / `MED-07` / `MED-08` / `MED-12` / `MED-13`：同步接口锁内会话复核、`Auth.purge` 判空、`validate_payload` 改迭代限深、Argon2id 移出 DB 事务、`/cancel` 预检、心跳容错重试、`budget_policy` 幻读与全历史锁优化。
  - `MED-10` / `MED-19`：Docker `internal` 网络与 `cap_drop`/`read_only`、Caddy 安全头、Android API 24–27 禁明文流量、移除非开发包 `expo-dev-client`、`artifacts/` 加入 `.easignore`、修复 `start-web-preview.cjs` CSWSH、清理漂移的 `client-reference/*` 并刷新 `openapi.json`、移除死原生依赖 `@react-native-community/datetimepicker`（`LOW-09`）。
  - `MED-15` / `MED-16` / `MED-17` / `MED-18` / `LOW-06`：托管队列恢复与轮询优化、同步复活与 `retention.ts` 守护、`RecordsDataController`/`MealRoute`/动画/双点/日志令牌滞留清理、消除 30s 双次 `/v1/sync/pull`。
- **P3（代码卫生与长期维护）**：
  - `LOW-01`–`LOW-05`、`LOW-07`、`LOW-08`、`LOW-10`，第五节确认死代码清理，第七节冗余实现合并，以及将 26 个脆弱源码正则测试逐步迁移为行为测试或 ESLint/AST 规则。

---

### 十一、实际审查覆盖范围、测试结果及未覆盖范围

#### 1. 实际审查覆盖范围（100% 第一方业务源码）
- **FastAPI 后端（`backend/`）**：全部 28 个 `app/*.py` 模块、15 个 Alembic 迁移（`0001`–`0015`）及 `env.py`、`Dockerfile`、`compose.yaml`、`.env.example`、`ops/hk/*`、`ops/{ai,auth}_maintenance.py`、`ops/reconcile_ai.py`、`ops/dispatch_epoch.py`、`ops/server-checks.sh`、`contracts/*`、`prompts/bundle.json`、全部 24 个后端测试文件。
- **React Native / Expo 客户端（`health-ai-app/`）**：全部 219 个 `src/**/*.ts(x)` 文件（应用层、账号/会话、云同步、照片云存储与缓存、AI 队列、19 个 SQLite 持久化仓与 v1–v16 迁移、30 个领域模型、全部页面/Hook/UI 组件，跳过生成体纯静态数据数组正文）、入口与配置（`App.tsx`、`app.json`、`app.config.cjs`、`eas.json`、`metro.config.js`、`package.json`、`vendor/deepmerge`）、5 个 Expo 配置插件、全部构建/审计/性能脚本及 148 个测试文件。
- **Android 原生与实包核验**：`modules/photo-temp/android/**` 与 `modules/native-config/android/**` 全部 Kotlin 源码与 Gradle/ProGuard 配置，并对现存冻结归档 `artifacts/qingshiji-0.4.1-vc55-hosted-internal.apk` 执行了 `apkanalyzer` Manifest 与 DEX 只读核验。

#### 2. 自动化工具与隔离验证结果
| 检查项 | 命令 / 环境 | 结果 | 说明 |
| --- | --- | --- | --- |
| 后端静态检查 | `backend/.venv/bin/ruff check .` | **通过（0 错误）** | 无告警 |
| 后端单元测试 | `backend/.venv/bin/pytest -q`（默认 SQLite） | **409 passed, 29 skipped, 7 warnings** | 29 项全部为 PG 并发/行锁测试（见 `HIGH-16`）；6 条 Pydantic `repr=False` 告警 |
| 前端类型检查 | `npm run typecheck`（`tsc --noEmit`） | **当前工作区通过（0 错误）** | 审查初段因工作区实时编辑 `AccountScreen.tsx` 曾短暂报错，随后恢复通过 |
| 前端 Lint | `npm run lint` | **当前工作区通过** | 同上，初段曾出现未提交 `AccountScreen.tsx` 的 3 项 `react-hooks/immutability` 错误，后已由工作区自身修复 |
| 前端架构 / 密钥 / 产物审计 | `npm run audit` / `scan:secrets` / `audit:bundle` | **全部通过** | `audit:bundle` 仅覆盖 `preview`（3.14 MB），未覆盖 `hosted-internal` |
| 前端 Node 逻辑测试 | `npm test` | **952 passed, 2 skipped（工作区最终态）** | 2 项 skipped 为子进程夹具自身（实际由父用例双次执行通过）；初段因工作区 `authValidation.ts` 与测试短暂不同步曾 1 项失败 |
| 前端 Jest UI 测试 | `npm run test:ui` | **43 suites / 426 tests passed（工作区最终态）** | 初段因工作区 `AccountScreen.tsx` 标签变更曾 1 项失败，随后同步通过 |
| 隔离复现脚本 | Python（`backend/.venv`）+ Node 24（独立内存/临时目录） | **13 项高风险场景全部实测复现** | 零修改业务代码、零访问外网/生产、零触碰机主数据 |

#### 3. 未覆盖范围（受执行边界约束）
- **真实 PostgreSQL 17.4 并发与 TOAST/VACUUM 实测**：本轮未启动生产/远端 PostgreSQL 实例，29 项 `pg_only` 并发用例及 `HIGH-09` 死锁/PG TOAST 空间膨胀基于源码、SQLAlchemy 生成 SQL 与迁移 DDL 静态/逻辑验证，尚未在 PG 17.4 实例上执行实盘压测。
- **Android 真机动态测试与 0.4.2 新 APK 构建**：严格遵循不构建 APK、不部署香港、不调用真实 AI、不触碰机主数据的边界；`expoFileOps.writeVerified` 与 `PhotoTempModule` 生命周期回收未在 Android 真机动态执行。
- **iOS 运行时验证**：项目主要面向 Android，本次未在 iOS 模拟器/真机执行动态运行。
- **第三方依赖上游 CVE 联网数据库比对**：受离线沙箱边界约束未在线调用 `npm audit` / `pip-audit` 远端接口，仅基于锁文件版本、本地补丁（`vendor/deepmerge`）与离线规则进行核查。

---

### 十二、0.4.2 整改结果（2026-11-26）

原审查基线为 `fd0fe3c`，整改从当时 `master` 的 `1549dba` 开始，保留该提交的 UI 重构和工作区的其他修改。客户端行为变更限于本轮要求的数据恢复、会话和任务生命周期。0.4.1 / vc55 候选仍为 `47b9f5a54e3d23b84b0bec332e55e905c4a746d6`。

#### 原始 52 项处置记录

| 编号 | 状态 | 对应提交与验证范围 |
| --- | --- | --- |
| CRIT-01 | 修复、待环境验证 | `8b7456a` 限定 Caddy 的入站头和 Uvicorn 的网桥对端。香港只读核实显示现网只信任 `127.0.0.1`，实际来源是 `172.18.0.1`，确认受影响。[最小热修复](../../backend/ops/hk/PROXY_TRUST_HOTFIX.md) 已准备，待单独授权与现场验证。 |
| CRIT-02 | 修复 | `8b7456a`、`fa96fae` 按用户和全站限制字节与对象数，覆盖并发预留、未完成上传及磁盘水位。完整 JPEG 解码及 SHA-256 校验后确认持久化。verify 检查对象分块结构和可下载资格，完整 AEAD 及摘要在下载路径复验。保留最多 4 份快照，24 小时过期，同代次过期可重新取快照。隔离 PG 覆盖竞争和过期恢复。 |
| HIGH-01 | 修复 | `d36426c` 保留明确的照片删除意图，餐食冲突仍按原合并规则处理。PG 覆盖照片删除与并发写入。 |
| HIGH-02 | 修复 | `d36426c` 清理失败时保留代次围栏，完成数据库和文件恢复后才允许新代次上传。 |
| HIGH-03 | 修复 | `d36426c`、`76c8164` 按持久化阶段恢复跨模式清理，文件恢复失败可重试。 |
| HIGH-04 | 修复 | `d36426c` 用键顺序无关的快照比较处理推送确认，保留请求在途期间的修改。 |
| HIGH-05 | 修复 | `36d8710` 串行合并会话持久化更新，轮换和资料写入均基于最新会话。 |
| HIGH-06 | 修复 | `8b7456a` 认证前设置按来源与慢请求保护，实际鉴权后启用按账号公平分配及全局资源准入。 |
| HIGH-07 | 修复 | `fa96fae` 已派发任务进入待结算取消状态，保留发送围栏和真实费用记录。供应商异常和真正不确定的发送仍适用原熔断策略。 |
| HIGH-08 | 修复 | `fa96fae` 默认和显式真实 HTTPS 传输都经过硬门禁。测试使用 Mock 和禁止外联的替身。 |
| HIGH-09 | 修复 | `fa96fae` 统一授权与结算访问相关锁的顺序。PG 使用并发事务验证。 |
| HIGH-10 | 修复 | `36d8710` 托管任务注册取消控制器并受账号生命周期约束。 |
| HIGH-11 | 修复 | `36d8710` 统一后台同步、扫描、照片删除及维护锁的活动登记，避免重复加锁。 |
| HIGH-12 | 修复 | `36d8710`、`07db895` 重叠触发依次执行，保留最新后台触发，取消和通知归属各自运行。Jest 使用阻塞任务验证顺序及迟到响应。 |
| HIGH-13 | 修复 | `36d8710` 数据集物理删除纳入账号维护边界，重入返回明确错误。 |
| HIGH-14 | 修复、待环境验证 | `ab402f5`、`859a6d0` 测试直接走 Expo 文件适配器，生产 Metro 隔离模拟账号实现。真实 Metro 导出与设备文件写入分别纳入验收。 |
| HIGH-15 | 修复、待环境验证 | `ab402f5` Android 文件锁和 FD 统一释放，临时文件销毁和在途操作受同一边界约束。原生 JVM 测试覆盖，设备进程强杀和摄像头生命周期待验证。 |
| HIGH-16 | 修复 | `859a6d0`、`76c8164` 发布检查读取 Compose 和 Caddy 结构化输出以及 PG JUnit，有并发场景、失败和跳过检查。 |
| MED-01 | 修复、待环境验证 | `ab402f5` 恢复照片后重建缩略图并通知首页、饮食页和详情页，URI 变更重新尝试显示。设备上的恢复流程待验证。 |
| MED-02 | 修复 | `ab402f5` 体积统计根据本地持久化凭据筛选。执行清理时向云端重新确认，提交缺失状态后删除可恢复副本，重启可恢复清理进度。 |
| MED-03 | 修复 | `ab402f5` 食谱缓存 64 MiB、最多 128 份详情，限制下载体积，按最近使用淘汰，清理下架资源，刷新失败可使用有效的离线副本。 |
| MED-04 | 修复 | `d36426c` 操作回执绑定代次，旧代次重放无法读取新代次记录和版本。 |
| MED-05 | 修复 | `d36426c` 同步事务在锁内复查会话撤销和账号状态。 |
| MED-06 | 修复 | `f872fcd` 账号清理并发导致锁内记录消失时，刷新和密码重置返回认证错误。 |
| MED-07 | 修复 | `d36426c`、`f872fcd` 对输入施加深度及字符校验，保留体积上限。 |
| MED-08 | 修复 | `f872fcd` Argon2 并发上限为 4，计算移到数据库事务外，在事务内复查凭据。 |
| MED-09 | 修复、待环境验证 | `859a6d0` 生产账号与 Mock 配置独立于 test，readiness 校验 `0016`、关键表和健康密钥，待隔离容器验证实际挂载权限。 |
| MED-10 | 修复、待环境验证 | `fa96fae`、`859a6d0`、`f872fcd` 增加容器权限和 Caddy 体积限制，Worker 终止宽限期 75 秒，维护进程响应停止信号。容器内启动和停机编排待验证。 |
| MED-11 | 修复 | `fa96fae` 入队和发送前完整解码 JPEG，拦截截断、损坏和超大像素图片。 |
| MED-12 | 修复 | `fa96fae` 对取消请求限流，租约心跳在临时数据库失败后重试，Worker 结算失败可恢复。 |
| MED-13 | 修复 | `fa96fae` 预算写入串行化，按相关日期查询并稳定同秒排序。活跃日期内按账号聚合的进一步优化暂缓。 |
| MED-14 | 修复 | `36d8710` 订阅会话变化，恢复联网时传播状态，撤销在途刷新产生的会话。 |
| MED-15 | 修复 | `36d8710` 托管恢复读回原纠正描述、逐任务有界轮询，按发送状态处理取消和操作标记。 |
| MED-16 | 修复 | `d36426c` 恢复餐食时重关联仍有效的照片，依据记录中的识别结果恢复任务状态，保留任务确认后再本地清理。 |
| MED-17 | 修复 | `36d8710`、`76c8164` 修复 StrictMode 重放、及时释放读取状态和跨餐异步响应；沿用 `1549dba` 的首页结构验证。 |
| MED-18 | 修复、暂缓 | `36d8710` 修复本轮会话、启动、读取竞态和令牌脱敏容器增长。无关界面的动画、重复点击与编辑交互改动暂缓。 |
| MED-19 | 修复、待环境验证 | `859a6d0`、`f872fcd`、`76c8164` 检查生产 Manifest、明文流量、开发入口、签名和预览来源，更新当前 OpenAPI。历史客户端契约镜像在兼容回放归档前保留。实际 APK 签名验证待构建。 |
| LOW-01 | 修复 | `f872fcd` 维护 CLI 排空全部批次，后台循环可停止并记录故障。 |
| LOW-02 | 修复 | `f872fcd` 签发基于单一时间点，拒绝非正有效期。 |
| LOW-03 | 修复 | `d36426c`、`f872fcd` 复验合并后体积，重量冲突前减少解密；食谱接口补齐条件响应及缓存头。 |
| LOW-04 | 修复、暂缓 | `f872fcd` 拒绝 NUL，测试邮箱检查所有权并禁止跟随符号链接。仍可见依赖弃用及部分 Pydantic 字段声明告警，后续处理。 |
| LOW-05 | 修复、暂缓 | `fa96fae`、`f872fcd` 拒绝非有限数，坏任务可终止，共享额度计入所有账号的待派发，模拟播种限定 Mock，共用安全文件读取。需保留历史账务语义的实现暂缓合并。 |
| LOW-06 | 修复 | `ab402f5` 食谱与恢复协调器写入不再唤醒健康同步。 |
| LOW-07 | 修复、暂缓 | `d36426c`、`36d8710`、`f872fcd` 共用本地清理表清单与图片缓存围栏，保护已退役替换照片，任务发现照片缺失会更新状态。重拍、食谱助手恢复和档案时钟容错的产品交互暂缓。 |
| LOW-08 | 修复、暂缓 | `f872fcd` 识别 iOS 经 inactive 回前台的通知。同步设置后台轮询及界面错误反馈暂缓。 |
| LOW-09 | 修复 | `f872fcd` 移除未引用的 datetimepicker 生产依赖、Expo 插件和锁文件条目。 |
| LOW-10 | 修复、暂缓 | `859a6d0` APK 检查调用 `apksigner verify`。生产 sudo 探针和无关界面异常处理暂缓。 |
| INFO-01 | 不适用 | 保留历史密码恢复契约。当前仍未接入真实发信，启用发信时另测。 |
| INFO-02 | 已解决、暂缓 | `859a6d0` 账号模式去掉无用 Mock Token 前置要求。时间戳迁移、索引整理、TRUNCATE 和基础镜像版本策略按原观察项保留。 |
| INFO-03 | 待环境验证 | vc55 已冻结。新版体积和设备渲染观察留待 0.4.2 真机验收。 |
| INFO-04 | 暂缓 | 保留带补丁的 `vendor/deepmerge`，上游版本及补丁回归验证后可退役。 |
| INFO-05 | 已解决、暂缓 | `1549dba` UI 已保留，`76c8164` 更新已改名视图的回归断言。工作区其他未提交修改及临时文件保留。 |

#### 删除、合并及兼容性保留

- `f872fcd` 删除无调用的 `SYNC_ENTITY_TYPES`、`deleteWeightEntry`、未使用的后端协议声明、旧 Mock 不可达账号判断、未调用的认证过期分支、图片预处理重复包装和 datetimepicker 依赖。`859a6d0` 用结构化检查替代重复的发布脚本判断。
- `f872fcd` 统一私钥、派发标记和对账文件的安全读取，以及预处理图片缓存失活与在途任务围栏。`d36426c` 统一账号注销与代次清理的业务表清单。
- 保留账务算法与发送前复检各自的语义。旧 USD 预留计算、`seed-cny-vision` 和固定摘要的提示词包仍作为历史账务与演练证据，待证据归档并替换演练入口后退役。已确认 `DisabledHTTPTransport` 有实际调用。
- BYOK、旧协议和 Metro 编译期安全隔离桩仍用于历史兼容及不同构建。旧协议在支持期结束后退役，编译期隔离桩在对应构建模式退役前保留。相机状态和仍被既有界面测试引用的接口留给相关 UI 清理。

#### 全量门禁与验收范围

以下结果以 `07db895` 的干净隔离副本为准。服务端只使用合成账号、照片和 Mock。

| 门禁 | 实际结果 |
| --- | --- |
| 客户端 `npm run verify` | 类型、Lint、架构检查和密钥扫描通过。Node 954 通过，2 个子进程 fixture 在顶层跳过，两种构建模式的父测试均在子进程执行并断言通过。Jest UI 42 套件、426 项通过。 |
| 生产 Metro 产物 | `preview` 与 `hosted-internal` 的真实 Metro JS 导出和源映射审计均通过。 |
| 服务端默认环境 | 422 通过，33 个 PG 专用场景按默认环境声明跳过。 |
| 隔离 PostgreSQL 17.4 | 私有 Unix socket，合成数据库升级到 `0016`。455 通过、0 跳过，其中 30 个 `test_pg_` 用例。发布门禁读取真实 JUnit，覆盖锁竞争、授权与结算、并发照片配额与删除、过期快照重取。 |
| Android | Expo prebuild 后，照片模块两套 JVM 测试共 22 项通过。合并后的发布 Manifest 已确认关闭明文、禁用备份及外部可浏览深链，且没有开发启动器。未执行打包或签名。 |
| 反代与部署配置 | Caddy 实际适配并校验成功。Docker Compose v5.8.0 使用合成镜像引用渲染发布和历史回滚配置，两者通过结构化门禁。仍需在隔离容器核实网桥路由、密钥挂载权限、readiness 和 Worker 停机。 |

主要回归覆盖缓存清除保护唯一副本、照片备份后恢复、离线保存和重试、账号隔离、跨设备删除、账号注销、传输完整性与代次切换。可进入使用 Mock 和合成账号的 0.4.2 真机验收。设备端 Expo 写入、断网恢复、进程终止、设备间同步和实际签名仍待验收。香港现网仍受 CRIT-01 影响，最小热修复及生产变更须单独授权。没有构建 APK、部署香港、迁移生产数据库、调用真实 AI、处理机主历史照片或推送提交。历史 ¥2.20 unknown 账目保持原值。

#### 2026-11-26 隔离集成与 K60 实测补记

沿用上表的 52 个编号。下表补记其中 7 项待环境验证的实际结果。源码冻结 `1ada118`，vc57 构建提交 `b3477b3` 仅调整版号。完整证据和边界见 [发布集成](ANDROID_RELEASE_HISTORY.md#report-qingshi-0-4-2-release-integration) 与 [真机验收](ANDROID_RELEASE_HISTORY.md#report-qingshi-0-4-2-device-acceptance)。

| 原编号 | 状态 | 本轮证据与原修复提交 |
| --- | --- | --- |
| CRIT-01 | 隔离通过，香港待现场验证 | `8b7456a`。隔离 Linux 实际 Caddy 与 Docker 网桥将两种来源写入不同限流桶，伪造头未进入限流键，非可信容器仍按其 IP 限流。香港只读核查仍确认同一缺陷，独立热修复待授权。 |
| HIGH-14 | 主要路径真机通过 | `ab402f5`、`859a6d0`。真实 Expo 文件写入、上传续传、清缓存后下载重建和再次离线读图通过。已有目标文件的异常替换由自动化覆盖，待真机复测。 |
| HIGH-15 | 部分通过 | `ab402f5`。相机连接与释放、照片上传期间强制停止重开、原生 JVM 22 项通过。快门拍摄与含 EXIF/GPS 临时文件现场回收待验。 |
| MED-01 | 真机通过 | `ab402f5`。清除 1.5 MB 缓存后重新打开餐食，8 段云端下载成功，首页、饮食页和详情显示图片，无新增识别调用。 |
| MED-09 | 隔离通过 | `859a6d0`。运行用户 10001，密钥权限 `0600`、属主 10001。0013 或缺健康密钥时 readiness 返回 503，正常 0016 返回 200。 |
| MED-10 | 隔离通过 | `fa96fae`、`859a6d0`、`f872fcd`。容器根文件系统只读、无额外 capabilities、禁止提权。空闲和有在途 Mock 的 Worker SIGTERM 均以 0 退出，在途任务 8 秒内完成并结算。 |
| MED-19 | 验收产物通过 | `859a6d0`、`f872fcd`、`76c8164`。实际 vc57 签名与 vc55 相同。Manifest 明文、备份、外部深链和开发组件检查通过，Hermes 产物仅包含隔离验收后端配置及安全生产桩。正式包需重新核对。 |

`MED-14` 本轮两类观察。K60 一次断网冷启后自动轮换并续传成功，另一次回到网络后设置仍显示「需重新登录」，入口日志未见当时的刷新请求，手动重登后恢复。25 项会话定向回归通过。原临时域名失效，异常原因及现场复测仍待闭合，保留 `36d8710` 的会话订阅和防令牌重放行为。`INFO-03` 已记录 vc57 为 34,542,382 字节，真机见证范围以设备记录为准。

##### 固定入口补验

`HIGH-14` 在 AOSP 实测已有目标文件的替代路径及强制停止后的恢复。已存在文件摘要保持，新副本校验通过且无分片残留。`HIGH-15` 在 K60 通过物理快门与相机释放，在 AOSP 通过合成 EXIF/GPS 文件处理和暂存回收。`MED-14` 六种客户端与服务端审计对照通过，vc58 在 K60 和 AOSP 均实测自动轮换及零重放，固定入口下未再出现原症状。未确认新的业务源码缺陷。`MED-19` 正式 vc59 实际 APK 复核原签名、生产地址、清单及备份规则通过。香港 `CRIT-01` 已于 2026-11-26 随香港 0.4.2 正式升级同窗切换 `172.30.47.0/24` 网桥与 Caddy 转发头覆写规则，双源及伪造头限流桶隔离现场验证通过。详见 [vc58 设备记录](ANDROID_RELEASE_HISTORY.md#report-qingshi-0-4-2-device-acceptance)、[vc59 发布集成](ANDROID_RELEASE_HISTORY.md#report-qingshi-0-4-2-release-integration) 与 [香港代理修复记录](../../backend/ops/hk/PROXY_TRUST_HOTFIX.md)。


---

<a id="report-full-codebase-audit-0-3-27"></a>
## 轻食记 0.3.27 全仓库代码、架构、安全及食谱审计

审计日期：2026-11-14（Asia/Taipei）。对象：本地工作区与已有 APK；只读检查生产与测试文件，仅新增本报告。未构建/安装 APK，未读取 SecureStore、真实用户数据库或用户 API Key，未调用 DeepSeek，未提交 Git。测试使用合成凭据、临时 SQLite 和假照片；另外以 Node preload 禁止真实网络。公开文档和 npm 漏洞库查询不使用用户 AI 凭据。

### 1. 总体结论

**发布审计结论：FAIL。** 原因是两项已复现 P1：重新识别改名后摄入比例静默重置，以及档案 UI 覆盖适用性状态。FAIL 指不建议将本包作为完成本次验收的正式发布候选，不表示 App 全部功能不可用。

| 项目 | 实测结果 |
|---|---|
| 实际版本 | package.json 0.3.27 / androidVersionCode 43；Expo 动态配置及 APK 一致 |
| 分支与 HEAD | master；`95cf99d7b75d2e77ffa8e83d091681e63d7dba5b` |
| 初始工作区 | `git status --short`、`git diff --stat` 均空；`git diff --check` 通过 |
| 清单 | 审计前 Git 跟踪文件 838 个；src 下 183 个 TS/TSX 文件、20,737 行，含两份生成数据/映射 |
| 覆盖口径 | 全部 src 文件纳入清单；关键业务调用链静态追踪，测试执行验证；逐文件 FULL/PARTIAL/N/A 见附录，不能将自动化通过等同全文件人工审查完成 |
| 已确认问题 | P0：0；P1：2；P2：3；P3：3；共 8 项。另列未验证事项，不混入缺陷数 |
| 自动化 | Node 688 PASS、0 FAIL、2 SKIP；Jest 339 PASS、0 FAIL，35 suites；0 snapshots |
| 构建证据 | 已有 0.3.27 APK 60,649,638 bytes，签名验证通过，321 张本地封面内容匹配 APK |
| 来源证明边界 | APK 声明构建 SHA 为 `95cbcc36ff96c64d8de510919cd12c639a759107`；至当前 HEAD 生产源码/原生模块/插件/依赖无 diff；不是独立可复现构建证明 |

工程优点：应用层与持久化层基本清晰，写事务统一串行，任务预留和可能送达状态能防止自动重放，失败保留营养快照，历史替换任务有兼容过滤，生产包有诊断模块替换。主要不足集中在健康建档与算法边界之间的接线、非完全同名的摄入比例继承，以及食谱推荐与数据质量。没有证据支持“发生了用户数据库损坏”或“出现了无控制收费循环”。

术语：CONFIRMED＝源码或确定性本地复现证实；LIKELY＝有指向性证据但未完成运行验证；UNVERIFIED＝缺证据；ACCEPTED＝本次用户明确接受的产品行为；DEFERRED＝暂缓建议。FULL＝该文件静态逻辑审查完成，不代表真机或临床验证；PARTIAL＝已检查列明部分，剩余明确披露；NOT REVIEWED＝未逐文件审阅；N/A＝不属于当前生产执行路径或不适用。

### 2. Git 与项目结构

已执行用户指定六项基线命令：`git status --short`、`git branch --show-current`、`git rev-parse HEAD`、`git log --oneline --decorate -50`、`git diff --stat`、`git diff --check`。历史基线 `afb68ae9c9c0a0a9c8386cfc1a85169938c3210f` 存在；从其后至当前有 50 个提交，完整提交列表见附录。

主要变更：0.3.17 修复保存即识别、相关 SQL 与页面；0.3.18 新增离线食谱与文字推荐，替代运动占位；0.3.19–0.3.21 处理封面、结构化做法、原料清理、延迟加载、30 秒推荐超时、队列与隐私、依赖安全；0.3.22–0.3.27 主要为底栏/食谱动效、搜索和 AI 面板及角色提示词。当前 HEAD 还删除旧文档/AGENTS.md、迁移交接资料并新增 CLAUDE.md；该提交没有生产实现变更。没有现行 AGENTS.md。审计没有按已删除文件恢复旧约束。

```text
health-ai-app/
  App.tsx / index.ts        组合根与入口
  src/app/                 启动、导航、页面接线、照片捕获、队列与生命周期
  src/application/         识别、纠正、追加、健康计划、清除及推荐用例
  src/domain/              时间、份量、营养规则、健康公式、食谱解析与目录
  src/infrastructure/      DeepSeek、SQLite、照片、安全存储、日志与维护锁
  src/features/            所有业务页面
  src/ui/                  主题、共享组件、导航拦截与动画
  modules/                 photo-temp 与 native-config Android 模块
  plugins/                 Expo Android 配置插件
  scripts/                 导入、去底、审计与 APK 校验
  assets/recipes/          321 张 WebP
```

业务依赖为 UI → application → domain / infrastructure；领域模型不发网络。架构守卫通过，但它只验证规定的边界与替换模块，不证明业务正确。原生源码/插件已读；未运行 Gradle 或原生测试，避免越过“不构建 APK”的限制。第三方代码未逐行审计，检查了锁文件、已安装版本、本地 deepmerge 补丁测试与漏洞结果。

#### 模块覆盖与测试

逐模块文件数、实际文件路径及状态由附录表列出；本节给出职责、依赖和验证重点。

| 模块 | 职责 / 关键依赖 | 检查及覆盖 |
|---|---|---|
| app（21）、application（22）、bootstrap（1）、config（2） | 生命周期、交互接线、用例编排；SQLite/文件/Key ports | 关键链已追踪；真实组件至 fake-fetch 集成、并发、冷启动、清理测试；原生事件真机 UNVERIFIED |
| domain/health（4） | 输入、BMI、目标与舍入 | 数学与存储快照测试；P1-02 为 UI 绕过规则，不是公式算错 |
| domain/recognition（5）、jobs（1） | 响应验证、容量/份量证据、营养复算、失败状态 | 范围、标签、重复候选、共享菜与旧响应测试；真实模型准确率 UNVERIFIED |
| domain/meals（7）、time（3）、photos（1）、dashboard（1） | 来源、摄入、统计日、汇总 | 事务集成与日期边界测试；P1-01 为改名警告缺口 |
| domain/recipes（7） | 静态目录与做法解析、规则和人工 overrides | 321 条结构/唯一性/关联全检；文字内容与所有人工数量仅抽样，PARTIAL |
| infrastructure/persistence（18） | schema v1–v11、快照、事务、保留清理 | 仓储测试用真实 Node SQLite；全部 SQL 写入路径审阅；Expo SQLite/设备故障仍 UNVERIFIED |
| infrastructure/deepseek（10）、secrets（2）、logging（2）、config（1）、photos（5）、维护锁（1） | HTTP 门控、安全存储、图片、配置与脱敏 | 假网络/临时文件测试；图片编解码、GPS 剥离和 Keystore 真机 UNVERIFIED |
| features/meals（12）、health（8）、me（4）、dashboard（3）、records（8）、recipes（7）、ai（1） | 业务页面及展示模型 | 所有页面关键逻辑已看；较长 JSX/样式和真实视觉为 PARTIAL，见附录；339 UI 测试不是设备截图验收 |
| ui（18） | 主题、共享控件与动画 | Hooks/定时器/监听释放、布局代码检查；无障碍真实焦点、2 倍字体、帧率 UNVERIFIED |
| modules（24，含测试与元数据）、plugins（5） | 临时照片、原生生命周期和构建约束 | 静态审查；7 个主 Kotlin 文件与两份 bridge 已查；仪器测试未执行 |
| scripts（8）、测试文件（117） | 转换、守卫、自动化与夹具 | 执行入口安全性检查；测试体并非逐一人工审阅，统一 PARTIAL；历史导出脚本不参与本包发布 |

没有用户数据库的导入/导出备份功能；体重仅为健康档案当前值，未找到独立体重历史表/趋势页；没有实际 AI 日报链路。饮食页“今日小结”为本地规则文本。上述缺失功能按 N/A 记录，不凭 PRD 预设它们已经存在。

### 3. 食谱库审计

#### 3.1 真实位置、格式与完整性

目录文件 `health-ai-app/src/domain/recipes/recipeData.generated.ts` 是 TypeScript 常量数组，内嵌标准 JSON 对象，不是 SQLite、CSV 或独立 JSON 数据库。类型在 catalog.ts:8；导入器为 scripts/import-recipes.ts。封面映射在 features/recipes/recipeCovers.generated.ts。

| 校验 | 实测 |
|---|---|
| 菜谱数 / 独立营养食物表 | 321 / 未发现；另有两项内置营养参考，不能混算成食谱条目 |
| 类别 | 荤97、素54、水产24、主食47、早餐22、汤粥20、甜品17、饮品21、酱料9、半成品10 |
| 字段 | id、name、category、difficulty、ingredients、alcoholic、tutorial，共7个 |
| ID / 名称重复 | 均0；当前也无需要判定合法同名的重复组 |
| id/name/ingredients/tutorial 空值或空集合 | 均0 |
| 难度 | 全部1–5；分布1星27、2星83、3星114、4星77、5星20 |
| 酒精标记 | true 10 条，false 311 条；布尔类型；只是目录标记，不代表检测值 |
| 完整结构解析 | 321/321 均能生成非空用料与步骤；这不证明用料完整或步骤合理 |
| 封面 | 本地321，缺失0；APK字节哈希匹配321/321 |
| 数据体积 | TS 598,299 bytes；本地WebP共24,479,644 bytes |
| 营养/来源字段 | 无 kcal/protein/fat/carbs、每100g、每份重量、可食率、source、sourceVersion/license 字段；全部321条均如此 |

不能把上述营养字段的不存在误报成“321 条坏营养数据”：这是做法目录，不提供这些值。原料数量存在文本单位 g、kg、ml、斤、个、cup、“适量”等，无法在没有密度/可食率的情况下当成通用营养计算输入。原文“农家一碗香 白糖5mg”在 overrides.ts:12 改成5g；原文仍保留。数值更正的两套表示应明确，且该例仍漏鸡蛋，见 P2-02。对其余所有文本数值没有作权威烹饪正确性背书。

#### 3.2 数据到 APK 到运行时

```text
外部 dishes/<category>/<name>.md 与 图片/<name>.webp（原始目录不在当前仓库）
 → import-recipes.ts：清理 Markdown、取原料、类别/名称 SHA1前8位生成ID
 → cutout-recipe-covers.py：封面去底 → 两份 generated.ts + assets/recipes/
 → Metro 静态 require 封面、打包TS常量 → APK Hermes bundle/资源
 → catalog.ts 的 RECIPES 与 Map → filterRecipes / recipeById
 → RecipesScreen / RecipeDetailScreen / buildRecipeRequestBody
```

没有运行时复制食谱 SQLite、覆盖用户库或首次解压食谱的逻辑。321条数据随 JS 模块加载；inlineRequires 延迟求值，不代表数据从 APK 消失。首次进入食谱页会同步建立目录/Map及相关资源映射，未测冷机耗时。Release 本地 Bundle 导出成功，已有 APK 的 Hermes bytecode 反汇编含全部321个ID；321张图片哈希相同。**未独立证明 APK 内每段教程文字与当前源文件逐字相等，也未在真机逐条打开；这部分 UNVERIFIED。** 不能因 ID/封面齐全就宣称所有运行行为已验收。

0.3.16 APK 35,465,492 bytes，0.3.27为60,649,638，增加25,184,146 bytes（约71.0%）；封面原文件24,479,644 bytes说明增长主要与封面有关，但 ZIP压缩、其他资源也变化，不能把差额全归给食谱。相对于纯文本598KB，封面是主要优化对象。运行时用户库与静态目录隔离，升级目录不会重算已存餐食快照。

#### 3.3 营养计算与样本复算

**321道菜谱没有可供复算的结构化营养值，也没有按菜谱求营养/记入餐食的实现。因此按具体菜谱复算营养为 N/A，不能编造原料营养。** 实际营养链中可复算的是 portionValidation.ts:33 的两项每100g参考（独立于321道菜谱）：

| 内置参考 / 重量 | kcal | 蛋白g | 脂肪g | 碳水g |
|---|---:|---:|---:|---:|
| plain_rice / 150g | 195 | 4.035 | 0.42 | 42.255 |
| 上行×¼摄入 | 48.75 | 1.00875 | 0.105 | 10.56375 |
| boiled_egg / 50g | 77.5 | 6.29 | 5.305 | 0.56 |

计算均为本地常量×重量/100，再×摄入比例；仅名称/做法/portion.kind满足严格规则才使用参考值。其余使用AI给定该份重量营养；4/9/4一致性检查可纠正明显热量不符，不能识别所有成分幻觉。重量上下限按同一能量密度推导热量区间，**不是统计置信区间**。油与调料由图像/模型估计，没有独立油量实测。含酒精、膳食纤维、糖醇等能量来源无法只靠4/9/4确认准确；饮料标签分支保留部分合理差异。可食率只在提示词与份量估计中要求，不是独立数据库字段。数据库保存已确定的数值快照与来源，不在每次查询时重跑AI或更新参考。

#### 3.4 食谱与 DeepSeek：逐问回答

1. **参与拍照后的营养匹配吗？不参与。** jobRunner只调用portionValidation，后者只含上述两项参考与AI估算。
2. **每次DeepSeek都带食谱吗？不是。** 拍照/Key测试不带；食谱助手每次都带321条简化目录。
3. **全部食谱进system吗？全部目录行进system；不含完整教程、图片或营养。** recipeRequest.ts:18、38。
4. **是否仅查相关菜谱？否。** 本地名称筛选只服务浏览；推荐请求不先筛选目录。
5. **营养冲突谁为准？** 菜谱没有营养，不存在该冲突；白米饭/煮鸡蛋严格参考优先，其余AI值经本地校验。
6. **匹配失败？** 拍照不进行菜谱匹配；推荐返回不存在ID则丢弃，全部丢弃时展示固定无可靠结果文案。
7. **重复计算？** 查询按当前revision/active食物求和一次；追加跨照片允许重复，这是ACCEPTED。同任务重复触发有幂等保护。
8. **不必要多次请求？** 正常每次用户发送/主动识别仅一次；识别、推荐、Key测试是不同用户动作。未发现自动多次推荐请求。
9. **Token开销？** 本次食谱system为14,535个JS字符、32,773 UTF-8 bytes；首轮“你好”的完整JSON请求33,324 bytes。**字节/字符不是Token数。** 未调用真实模型计Token。每条目录最多前5项原料，最多回带6轮成功对话；仍有固定全目录开销，详见P3-01。
10. **不改行为的压缩空间？** 可精简重复规则/重复标签表示，保留同一候选全集、酒精标签和历史语义；先用假请求契约比对与离线样例评估。不能保证任意删词不改变生成行为。改成只取相关菜/意图分流会改变候选范围，本轮不实施。

没有向量检索、RAG或云端食谱数据库；没有RAG本身不算缺陷。模型输入提示注入防线是system约束、用户消息角色隔离、输出schema及ID白名单；没有工具执行或远端URL执行能力。无法静态保证模型永远遵循口味/原料限制；本地酒精过滤已发现确定性漏洞（P2-01）。

#### 3.5 来源、版本与许可

导入器明确称输入为HowToCook格式，但未保存实际上游commit、每条原始路径/hash、导入清单或输入许可快照。当前上游[HowToCook LICENSE](https://github.com/Anduin2017/HowToCook/blob/master/LICENSE)显示public-domain许可文字；**无法据此证明当前321条与封面来自该版本或其全部内容权利相同**。缺失可追溯信息为P3-03，不将“没有MIT署名”或未证实的侵权写成缺陷。

### 4. AI 识别系统审计

#### 4.1 源码调用链

```text
QingshiTabs / MealResultScreen → usePhotoCapture.pick/capture
 → CameraOverlay.cameraPhotos.capture / 原生PhotoPicker
 → usePhotoCapture.acceptPhoto → reviewPhoto → save（保存即识别）
 → submitPhoto / appendMealPhoto
 → photoStore.persistPhoto → expoFileOps.compressPhoto
 → mealRepository.createMealWithPhotoAndJob（照片/餐食/任务同事务）
 → useJobQueue.runQueue(targetJobId)
 → jobRunner.runPendingJobs → enqueue → executeRun → doRun
 → authorizeJobs → claimNextJob → prepareImageForUpload
 → buildVisionRequestBody → reserveRequest → startReservedMealRequest
 → callDeepSeekChat → HTTPS POST
 → parseFoodRecognition(requirePortion) → estimateRecognizedMeal
 → completeJob(autoApply) → INSERT food_items + revision（同事务）
 → onRecordsChanged → useMealDetail / RecordsDataController
 → useLocalSnapshot → loadDashboard → 首页/饮食/详情
```

关键依据：usePhotoCapture.ts:109起保存流程、submitPhoto.ts:51起、jobRunner.ts:187起定向授权及298起处理、mealRepository.ts:137起领取及424起完成写入。多图按逐张追加，各请求只带所选一张，不把整餐五张反复发送。原图私有暂存受40MiB上限；存储主图最长边2048、缩略320；上传1280、JPEG0.7、Base64上限6Mi字符。Android原生导入先限制文件类型与尺寸，再由ImageManipulator重编码。250M像素上限仍很宽，弱机峰值内存未测，不把此事实直接判成已发生OOM。

模型为`deepseek-flash`，非流式、thinking disabled、输出上限2048；默认识别超时60秒，Key测试30秒，推荐30秒。官方当前[图像理解文档](https://api-docs.deepseek.com/zh-cn/guides/vision/)支持该模型与image_url内联形式，不能凭旧知识断言DeepSeek不支持图片。实际账号可用性、模型识别质量、参数兼容没有真实请求验证。Prompt以份量/实物group区分候选，校验总项数20、数值有限且范围一致，长输出/非法JSON/非对象/缺choices都拒绝。

#### 4.2 纠正与历史P1回归

queueMealCorrection将本次文字存在任务result_json.task_description；claimNextJob优先任务文字，visionRequest将其放user文本。多图纠正限定photoId；连续纠正不复用另一任务说明。HTTP/解析失败不删除原active快照。相同唯一名称继承比例；改名缺口见本报告P1-01，**不应与历史“说明未进入请求”的P1-01混淆**。

历史P1-01、P1-02在`__tests__/recognition-p1-fix.test.ts:63–293`及`__tests__/ui/recognition-ui-to-queue.test.tsx`覆盖并已通过：单图说明、空说明、连续纠正、多图选择、同任务去重、A在途提交B、三任务FIFO、A失败B继续、结束立即重试、异常后后继任务、进程恢复与送达不确定。当前没有观察到这两项旧缺陷回归。

识别/重试/纠正统一进入RecognitionProgressScreen；本轮未发现重新接入餐食逐次费用确认弹窗。AI Key首次测试自身仍有费用确认，这与已废弃的每次识别确认是不同流程。多图纠正已定向autoApply，但CorrectionSheet仍称“预览后确认局部更新”，是现状文案与自动采纳的差异，作为附加观察待产品核对，未计作新的独立缺陷。

#### 4.3 状态机与费用安全

- 定向任务以targetRuns按jobId共享Promise；不同ID排tail，异常不会断链。settle在调用方收到结果前清理Map，避免立即重试拿到旧Promise。
- 请求前SQLite扣预算、记录reserved；fetch在短事务内同步发起，与删除边界串行。事务不等待HTTP响应。
- 当前生产UI只定向运行，每个主动任务实际只发一次；生命周期触发传localOnly，执行恢复而非自动收费。domain仍有旧退避策略，不能把存在MAX_ATTEMPTS=3误当成生产UI自动发3次。
- 401/403、402暂停Key；429/5xx定向运行不自动再请求；取消/超时/无HTTP状态的失败保守置delivery_uncertain，等待用户主动重试。服务端无幂等键承诺，用户重试可能再次收费，这在隐私文字中已说明。
- 删除餐食会取消SQLite任务并abort在途请求，晚到结果不能提交。abort不保证服务端停止收费。
- Key只在SecureStore/内存/Authorization中使用；库中仅随机实例与验证信息；日志脱敏、300条环形buffer，不记录图片正文/完整请求。安全扫描通过不等于证明所有终端系统日志绝无泄露。
- 清除操作同步关闭准入、等待在途local activity、取消识别，再清表；待清理文件清单可恢复。食谱助手同样受maintenance与Key gate保护，失败不重试。
- 推荐的`authorized`行在进程被杀时可能保留，表示未知状态，没有恢复重放代码；不能理解为已付费或未发送的证明。

未发现未经用户操作、由冷启动/网络恢复/普通页面切换自动补发收费请求的当前生产入口。请求送达后本机保存失败仍可能损失本次结果，任务标result_save并保留旧快照；系统不通过再次请求偷偷补偿。

### 5. 数据库与业务审计

用户库为`health_data.sqlite`，单次测试包为独立库名；静态菜谱不写两者。schema v11，主要表：meals、meal_photos、ai_jobs、food_items、app_settings、nutrition_plans、health_profiles、job_cost_consents、job_request_attempts、data_clear_progress、retake_operations、recipe_ai_requests，加schema_migrations。

迁移1–10与0.3.16基线一致；新增11仅建推荐请求审计表/索引，另启用secure_delete。每个迁移SQL与版本标记同事务，不自动DROP用户库，初始化失败关闭连接后提供重试。WAL、foreign_keys ON、secure_delete ON；当前没有损坏数据库修复/备份恢复机制，但也未发现失败后重建空库覆盖用户数据。损坏/磁盘满真机恢复为UNVERIFIED。

普通写事务BEGIN IMMEDIATE、读事务BEGIN DEFERRED，全部操作仍在同一JS串行队列；**注释中“读事务不会排在写前”等性能描述不能当成并行连接证据，实际读写仍会排队。** 被调用函数在事务内部使用txn，无本次确认的嵌套db队列死锁。业务输入使用绑定参数；插入表名来自固定列表，schema自检表/列名有正则，不接受用户拼SQL。SQLite源路径约束/photos UUID与原生canonical检查组合提供文件边界；没有导入任意外部DB的生产入口。

快照以meal_revision/source_photo_id/source_job_id/candidate_index记录；完整写入失败事务回滚，任务完成再调用不重复入账。追加复制旧active到下一revision，保留其比例，新增默认1；多图局部纠正只替换目标来源。历史无来源的记录在追加前拒绝，原记录保留。旧废弃换照片任务被retiredReplaceJob过滤，不重新发请求、不显示为正式候选，已采纳历史保留。

删除为软删除+清任务文字+照片文件，文件失败保留恢复能力；七天节流清除满24小时墓碑子行，顺序遵守外键。软删除墓碑仍留在meals，正常餐食历史快照不清理；长期体积会增长，未做用户大库实测。孤儿扫描通过photoWrites/scanning互斥保护正在落盘的文件。清除所有数据保留Key及暂停状态，符合设置页文案。

营养汇总只计当前revision active且数值/来源有效的食物，乘intake_ratio一次；首页与记录页复用loadDashboard，详情复用同一单餐归一逻辑。统计日为记录时区的04:00界，显示时间用记录固定偏移；不是把凌晨都算作自然日。修改日期保留原本地时钟并限制未来时间；旧时区记录不随设备时区重算。设备时区变化、DST与原生相机时间依然需真机检查。

目标按Mifflin简化公式、PAL 1.4/1.6/1.8/2.0、宏量20%/30%/50%，下限/4000上限/正常与超重分档缺口/28天BMI投影为产品规则。样本男30岁175cm70kg久坐：REE1648.75，维持2308.25，舍入目标2310，蛋白115.5g、脂肪77g、碳水288.8g，数学一致。公式可与[Mifflin原论文](https://pubmed.ncbi.nlm.nih.gov/2305711/)核对；BMI分档与项目引用的[WS/T 428—2013](https://www.nhc.gov.cn/ewebeditor/uploadfile/2013/08/20130808135715967.pdf)一致。**这只验证实现/引用关系，不是临床有效性或当前标准全量更新的认证。** 当前P1-02是UI把特殊人群状态清掉，不是上述公式的加减乘除错误。

历史v1目标按自身快照检查，v2按method/version重算校验；不会因升级替换历史输入。保存档案不直接改变确认目标，确认事务再次核对profileRevision和previous_plan。查看过去日期时查询仍使用当前最新生效计划，而非当日历史计划；报告将其列为UNVERIFIED产品语义，未在没有契约证据时判定实现错误。28天复核在首页有提示，当前UI未接入仓储kind='keep'的“保持原目标”流程；不是新增功能的实现建议，需将现有文档与真实入口统一。

### 6. UI 与性能审计

覆盖首页、记录/日期选择/批删、餐食结果/详情/大图/比例/纠正/追加、建档五步/概览/确认、AI设置、隐私、设置与食谱列表/详情/助手及所有导航接线。没有伪造体重趋势、AI日报或不存在的食谱营养页。

Hooks多数有异步active/generation守卫、动画stop与监听remove；相机前后台释放/重建、图片SharedRef/context显式release，队列结果刷新只针对受影响详情。数据读取失败与“没有Key”分开。首页轻量心跳、缓存数据签名、记录页独立controller减小重复查询；食谱FlatList windowSize=5，不一次挂载全部321封面。图片上传存在Base64、JSON副本的峰值，未量化设备RSS。AI动画在详情覆盖下的底层列表仍可能继续，缺少AppState节流的影响未实测，不能据此声称确定掉帧。

当前仅light主题（app.json userInterfaceStyle）；不支持暗色不是本轮新增缺陷。UI有字号分支、减少动画、触控及读屏标签，但食谱搜索固定高度40、日期按钮固定高度52、步骤accessible容器的实际TalkBack读出顺序、超长菜名、2倍字体、小屏/刘海/系统返回/键盘遮挡、快速转场动画中退出，需要Android真机验收。没有做视觉截图审计，不能把Jest渲染等同视觉PASS。

查询有日期/任务/照片/来源索引，营养行批量插入每句最多40行/760变量，避免旧SQLite999限制。没有真实用户规模查询计划或冷启动帧率证据。`scripts/perf/frame-probe.mjs`为ADB探针，本轮不连接设备、不运行采样。原生releasedFileIds无界增长列P3-02。

### 7. 全量问题列表

#### P0

本轮未确认P0。不存在P0证据不代表所有设备/模型/磁盘故障路径均已被证明安全。

#### P1-01：重新识别改名会把¼/½摄入静默重置为1份

- **等级/状态：P1，CONFIRMED（真实应用用例+临时SQLite+fake-fetch复现）。**
- **位置：** `health-ai-app/src/domain/meals/intakeCarryover.ts:59`、`:64`、`:68`；提交点 `src/infrastructure/persistence/mealRepository.ts:456`、`:461`、`:512`；UI提示 `src/features/meals/MealResultScreen.tsx:348`。
- **根因/证据：** 只按新名称遍历。旧“米饭”¼份，新“白米饭”找不到olds，直接ratio=1且不加入warnings；只有同名歧义才告警。completeJob在同一事务提交新比例，UI只读取warnings，所以静默。
- **触发/影响：** 用户调整比例后重新识别或纠正，模型把同一食物换同义名称。合成响应保持整份195kcal，记录从48.75变195，四倍；不是凭空构造的真实食物测量结果，而是确定性接口夹具。旧快照仍存在，当前active统计错误反映用户摄入。
- **复现：** 假响应“米饭”195kcal→保存识别→setFoodIntake(...,0.25)→同照片纠正响应仅改名“白米饭”→读取loadDashboard与result_json。实测before48.75、after195、ratio_carryover=null、两次独立主动操作各1个假请求。
- **建议：** 对所有被替换的非1旧比例记录未匹配告警；可用可信来源/group辅助匹配但不能盲目猜同义词。允许重置时必须显式提示，保持当前不要求逐项人工食材确认的产品边界。
- **回归：** 改名、同义名、拆分/合并、重复名称、跨照片、半份/四分之一、失败回滚；从真实MealRoute到仪表盘断言比例与提示，不能只测试同名继承。

#### P1-02：健康档案UI将特殊/未知适用性覆盖为general

- **等级/状态：P1，CONFIRMED（接线源码+领域评估复现）。**
- **位置：** `health-ai-app/src/features/health/HealthProfileScreen.tsx:54`；`src/features/health/ProfileWizardStep.tsx:77`起五步均无适用性选择；`src/domain/health/nutritionPlan.ts:72`本应拒绝特殊/不确定状态；`__tests__/profile-wizard.test.ts:105`还要求该覆盖写法。
- **根因/证据：** fill对新建和已存档案均执行`setInput({...data,healthScope:'general'})`。用户未选择general；历史special/unsure/null被覆盖，保存/预览使用已覆盖input。方法文档却声明适用性必须用户主动提供。
- **触发/影响：** 旧special档案打开编辑并保存，或特殊情况新用户仅填其余五步，可进入普通成人目标估算。确定性样本female/30/165cm/60kg/moderate/lose：原special为unsupported，执行fill同等对象变general后eligible。首次打开概览只改内存，不会立即改数据库；保存时才写入。
- **复现：** 临时库写一份special档案→按src/features/health页面加载→编辑后保存预览→核对保存的healthScope和assessment；无需调用AI。领域层对覆盖前后的复算已执行，真实设备流程未执行。
- **建议：** 保留已有值；未知不默认替用户声明普通人群。决定是否继续支持适用性门槛时统一UI、领域契约、方法文档及测试。现有测试表明这是既有UI改造意图，不能当作偶发拼写错误；本报告指出其与仍生效的领域/方法契约冲突，不作临床诊断。
- **回归：** special/unsure/null/eligible的首次建档与旧档编辑；仅改体重不能改变适用性；特殊状态不能生成目标。修复阶段应改为行为断言，本轮没有改测试。

#### P2-01：酒类限制把否定语句及旧对话当成允许饮酒

- **等级/状态：P2，CONFIRMED（本地纯函数/解析器复现）。**
- **位置：** `health-ai-app/src/domain/recipes/recommendation.ts:22`、`:28`、`:31`；`src/application/recipeAssistant.ts:54`。
- **根因/证据：** 只看是否含“酒”等字，未识别否定；问题数组包含全部历史，任何旧问题提酒即允许后续所有酒类。直接点名的判断同样不处理“不想喝长岛冰茶”。
- **触发/影响：** 输入“不要酒，推荐无酒精饮料”，模型若返回目录中的长岛冰茶，本地最后一道过滤仍放行。system禁止酒类不能替代确定性规则。
- **复现：** alcoholAllowed(长岛冰茶,['不要酒，推荐无酒精饮料'])实测true；把其ID `r9a5c5db1`和任意合法理由送parseRecommendation，实测picks保留该饮品。没有证明真实模型一定会推荐，只证明本地防线失效。
- **建议：** 当前明确拒绝优先于旧轮允许；区分肯定请求/否定/酒名排除，保守过滤。无需加新授权系统。
- **回归：** 不要酒/无酒精/不喝酒/不要Mojito；先要酒后改无酒；料酒做菜；确实要调酒；未知ID与过滤后零结果。

#### P2-02：农家一碗香用料缺鸡蛋，目录/详情与步骤不一致

- **等级/状态：P2，CONFIRMED（真实本地数据+实际structureRecipe输出）。**
- **位置：** `health-ai-app/src/domain/recipes/recipeData.generated.ts:32`起该记录；`src/domain/recipes/overrides.ts:12`；`src/domain/recipes/structure.ts:277`。
- **根因/证据：** 原ingredients未列鸡蛋，人工override仍未补，教程简介与步骤却要求打蛋、炒蛋、重新加入鸡蛋。实测详情用料8项均无鸡蛋；override把白糖5mg改5g，却未验证原料与步骤一致。AI目录前5项也不含鸡蛋。
- **触发/影响：** 打开该菜看用料备菜，按步骤时才发现缺原料；推荐助手拿到的主料信息也不完整。无法据此把菜谱当成可靠成分筛选器；App没有提供过敏原安全保证，本报告不虚构此功能。
- **复现：** recipeById('r3a35d601')→structureRecipe(r.tutorial,r.name)→ingredients缺鸡蛋，而steps含鸡蛋/蛋液；完整321条非空测试仍通过。
- **建议：** 核对该条原文并补齐真实原料；对人工override保留来源和修改理由，校对重要原料与步骤。本轮不修改数据，不杜撰鸡蛋数量。
- **回归：** 该菜目录/详情/步骤一致；检查工具误收食材及关键原料遗漏；规则只负责标疑，人工确认真实做法。

#### P2-03：正式包保留不需要的SYSTEM_ALERT_WINDOW权限

- **等级/状态：P2，CONFIRMED（已有APK Manifest）。**
- **位置：** `health-ai-app/app.json:13`的blockedPermissions未排除该项；`:33`全profile注册expo-dev-client；`health-ai-app/artifacts/轻食记-0.3.27-vc43-release-arm64.apk`的AndroidManifest.xml uses-permission。
- **根因/证据：** 最终Manifest明确含android.permission.SYSTEM_ALERT_WINDOW；现有生产业务无悬浮窗用途/请求入口。仅关闭EXPO_PUBLIC_INTERNAL_BUILD和替换JS诊断模块不会剥除合并后的原生权限。确切由哪个依赖贡献本轮未取得manifest-merger报告，不能把expo-dev-client认定为已证实唯一来源。
- **触发/影响：** 分发当前Release即携带该特殊权限声明，扩大权限面/发布审查负担；不等于已获系统授权或已经能够任意悬浮、也未证实可利用攻击。
- **复现：** `apkanalyzer manifest print <APK>`查uses-permission；本次执行所得记录已核对。
- **建议：** 先查合并来源，再按profile移除正式版不必要权限；开发版需要时保留。不修改相册必要的READ_MEDIA_IMAGES等权限。
- **回归：** 检查最终Release Manifest权限白名单和debuggable；保留相机/相册/网络功能，生产Bundle隔离与原生权限一起检查。

#### P3-01：食谱每次请求都带固定全集，闲聊也承担目录上下文

- **等级/状态：P3，CONFIRMED；优化可DEFERRED。**
- **位置：** `health-ai-app/src/infrastructure/deepseek/recipeRequest.ts:18`、`:38`、`:45`。
- **根因/证据：** 321条目录在固定system中，每次包括闲聊均发送；精简到前5原料后system仍14,535字符/32,773 bytes，首轮“你好”body33,324 bytes。未实测Tokens/价格，不以字节冒充计费Token。
- **触发/影响：** 用户任意发送，增加请求体与上下文；服务端前缀缓存可能降低费用，但本轮未确认缓存命中；不属于重复请求或无控制计费。全候选覆盖是当前设计的收益，不能简单判定全量目录一律无用。
- **复现：** 导入RECIPE_SYSTEM_PROMPT计算length/Buffer.byteLength；buildRecipeRequestBody([], '你好')测JSON字节数。本地已执行。
- **建议：** 在保留候选全集前提下压缩重复文本与字段表达；对记录中的usage实际采样评估缓存和成本。需要改变候选路由时另立任务，本轮不实施RAG。
- **回归：** 目录ID全集、酒精标记、JSON输出规则、history6轮上限及候选质量，避免只断言提示词更短。

#### P3-02：原生已释放fileId集合随会话无界保留

- **等级/状态：P3，CONFIRMED（静态生命周期），实际内存量UNVERIFIED。**
- **位置：** `health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempStore.kt:44`、`:275`、`:286`、`:342`。
- **根因/证据：** 每次成功release将UUID加入releasedFileIds；仅shutdownForTests清空，没有生产容量上限或会话轮换。managedFiles删除不等于releasedFileIds删除。
- **触发/影响：** 同一进程长时间拍/选/压缩大量照片，成功释放的ID仍占内存；不是照片文件泄漏，不能以此宣称短会话OOM。
- **复现：** 静态沿initialize/save/release至shutdownForTests追踪；后续原生测试使用合成Bitmap连续N次save/release观察集合数，当前未运行Gradle。
- **建议：** 有界历史或按session合理轮换，同时保持未知ID不能冒充已释放ID的安全语义。
- **回归：** 上限、重复release、超期ID、并发释放与跨会话拒绝；再量化设备内存。

#### P3-03：食谱导入未固定上游版本与资源来源

- **等级/状态：P3，CONFIRMED（生成格式/导入器）；许可违法结论UNVERIFIED。**
- **位置：** `health-ai-app/scripts/import-recipes.ts:109`、`:118`、`:135`；`src/domain/recipes/catalog.ts:8`；`src/domain/recipes/recipeData.generated.ts:1`。
- **根因/证据：** ID只从category/name产生，生成记录及头注释不包含源commit/path/hash/许可版本。当前仓库没有导入源dishes/图片目录，无法重建当前转换输入。App版本不是食谱数据来源版本。
- **触发/影响：** 食谱更新或核对改写/图片许可时，不能可靠确认哪份原文对应哪次生成；同名内容变了ID仍不变。已保存用户营养快照不会因此自动变化。
- **复现：** 读取生成对象7个字段与导入写出逻辑，再查跟踪文件清单确认无源目录；本轮已执行。
- **建议：** 后续导入附数据manifest，固定上游commit、原始相对路径/hash及许可证据；生成文件记录importer/data版本。不能拿当前上游LICENSE替代当时输入证据。
- **回归：** 同输入可复现、ID稳定、内容版本变化可查、所有封面有来源、许可信息可追溯；本轮不重新导入。

### 8. 全功能回归矩阵

PASS仅表示所列静态/夹具层通过；所有收费服务与原生真机链另列UNVERIFIED。

| 场景 | 状态 | 证据/限制 |
|---|---|---|
| 新装欢迎/跳过建档/旧用户进入首页 | PASS | startup与UI测试 |
| 基础输入范围、NaN、单位拒绝、老精度保留 | PASS | health/profile-wizard/onboarding-ruler测试 |
| 特殊/未知适用性经UI保存仍受保护 | FAIL | P1-02 |
| 维持/减脂/增重、BMI分档、下限与宏量换算 | PASS | 领域/仓储测试；非临床准确性验收 |
| 确认目标、重复确认、旧v1快照 | PASS | health与历史证据测试 |
| 28天复核提示/回拨保护 | PASS | 现有规则测试；保持原目标UI未接入 |
| 独立体重记录/趋势、AI日报、数据备份导出 | N/A | 当前无生产功能 |
| 相机/相册→私有存储→任务→假AI→快照 | PASS | Node flows与UI-to-queue集成 |
| Android实际拍照/系统选图/EXIF/GPS剥离 | UNVERIFIED | 未连接设备或导出用户照片 |
| 多张照片逐次追加、相同食物允许重复 | PASS | append-photo、attribution与UI测试；ACCEPTED |
| 同clientOpId重放只创建一次 | PASS | 唯一约束与flows测试 |
| 单图纠正说明进入请求（历史P1-01） | PASS | recognition-p1-fix:63 |
| 连续纠正互不污染/空说明/多图只发所选 | PASS | recognition-p1-fix与UI集成 |
| 纠正失败保留原营养/比例 | PASS | intake-carryover / recognition-p1-fix |
| 同名唯一食物继承¼/½ | PASS | intake-carryover |
| 同一食物改名后保留/提示比例变化 | FAIL | P1-01临时库复现 |
| A执行中提交B | PASS | recognition-p1-fix:161与UI-to-queue:92 |
| 三任务FIFO | PASS | recognition-p1-fix:185 |
| 同jobId重复触发 | PASS | PromiseMap与夹具请求计数 |
| A失败/抛错，B继续 | PASS | recognition-p1-fix:202、232 |
| 删除/暂停Key，排队不发送 | PASS | keySetup、queue安全测试 |
| 任务排队时删餐/取消 | PASS | flows、batch-delete、recognition-p1-fix:293 |
| 清理数据期间禁止识别/推荐 | PASS | maintenance-lock、clear-data、recipe-assistant |
| 超时/网络异常/未知送达不自动重试 | PASS | flows、recognition-p1-fix:259 |
| 完成后立即主动重试 | PASS | recognition-p1-fix:220 |
| 冷启动/网络恢复只本地恢复 | PASS | UI localOnly接线及队列测试 |
| Android系统真实杀进程恢复 | UNVERIFIED | 仅模拟数据库/进程边界，未运行仪器测试 |
| 非JSON/缺字段/截断/过大响应 | PASS | client/domain/portion测试；未测服务端全部输出分布 |
| Key存取/替换失败/已验证绑定 | PASS | 内存SecretStorage测试；Keystore真机另验 |
| 真实DeepSeek模型、响应延迟与费用 | UNVERIFIED | 用户禁止真实请求 |
| schema v1–v11迁移/回滚/幂等 | PASS | Node SQLite迁移及业务测试 |
| 真实历史设备覆盖升级/磁盘满/数据库损坏 | UNVERIFIED | 未操作用户库、不安装APK |
| 删除后任务文本、缩略图/孤儿恢复 | PASS | retention/privacy/photo测试；真实文件编解码另验 |
| 日期04:00、固定时区、改日/餐次与汇总 | PASS | 时间与记录相关测试 |
| 首页/饮食/详情同快照及旧结果保留 | PASS | dashboard、meal-completion等测试 |
| 过去日期使用当时目标还是当前目标 | UNVERIFIED | 当前使用最新计划，产品语义待核对 |
| 离线食谱查名/类别/ID | PASS | recipes-data与UI测试 |
| 321条数据/封面/结构非空 | PASS | 全量结构校验及APK封面哈希 |
| 所有321条做法与原料语义正确 | UNVERIFIED | 已发现P2-02，未逐条权威校验 |
| 无酒精请求过滤酒类 | FAIL | P2-01本地解析器复现 |
| 推荐未知ID/缺理由/去重/最大3项 | PASS | recipe-assistant / recipes-data |
| 推荐多轮/关闭清除/失败不自动重试 | PASS | recipe助手及UI测试 |
| APK版本/包名/ABI/签名 | PASS | 本轮独立读取现有APK |
| APK生产诊断隔离 | PASS | 当前源Bundle守卫；APK完整字节码隔离未重做全部规则 |
| Release最小权限 | FAIL | P2-03 |
| 减少动画/大字/TalkBack/键盘/返回/帧率真机 | UNVERIFIED | 代码与部分UI断言通过不足以证明设备体验 |

### 9. 自动化测试

环境：macOS本地，Node v24.22.1；实际安装Expo58.0.25、React19.3.0、RN0.88.1、TS6.0.3、Jest30.5.2、expo-sqlite58.0.15。package范围Expo~58.0.22；不能把声明下限58.0.22当成实际安装值。锁文件SHA256：`e513b6e26d1f010592fb333935e95c36e51ad4203cde9b3b9424e64e1d0077bb`。

| 真实命令（cwd=health-ai-app，Git命令cwd=根） | 结果 |
|---|---|
| npm run typecheck | PASS，0诊断 |
| npm run lint | PASS，0诊断；未使用--fix |
| npm run audit | PASS，Features/Persistence边界及生产替换 |
| npm test | 690tests；688pass、0fail、2skip、0cancelled、16suites |
| npm run test:ui | 35suites PASS；339tests PASS、0fail、0snapshots |
| npm run scan:secrets | PASS，420files；未输出匹配内容/任何用户凭据 |
| npm run audit:bundle | PASS；只导出JS到临时目录，未构建APK；Android1332modules、JS2,911,003bytes |
| npm audit --json --ignore-scripts | 首次DNS失败，不能作0漏洞证明 |
| npm audit --json --ignore-scripts --cache /tmp/qingshi-audit-npm-cache | 重试成功，registry审计total0漏洞；1319依赖计数（npm口径） |
| EXPO_NO_DOTENV=1 EXPO_OFFLINE=1 npm run deps:check | 未通过；离线警告，11项推荐版本偏差，详下 |
| npm run verify:apk -- preview 95cbcc36ff96c64d8de510919cd12c639a759107 artifacts/轻食记-0.3.27-vc43-release-arm64.apk | PASS；只核声明，不核源码来源/签名 |
| apkanalyzer manifest print <现有APK> | 成功，独立检查权限/元数据 |
| apksigner verify --verbose --print-certs <现有APK> | PASS，v2签名；与0.3.16证书一致 |
| hermesc -dump-bytecode <临时提取HBC> | 成功，HBCv99，321/321目录ID可见；非重新编译 |
| git diff --check | 初始与结束检查通过 |
| 临时Node/SQLite反例及Python数据/APK哈希 | P1比例48.75→195、P1scope unsupported→eligible；酒类过滤反例；321条与封面检查 |

测试/导出设置EXPO_NO_DOTENV=1、EXPO_OFFLINE=1；Node/Jest/反例运行另注入下述临时preload（未改仓库）：

```js
const deny = () => { throw new Error('AUDIT: real network disabled'); };
globalThis.fetch = deny;
for (const n of ['node:http', 'node:https']) {
  const m = require(n); m.request = deny; m.get = deny;
}
require('node:net').Socket.prototype.connect = deny;
```

通过NODE_OPTIONS传入；fakeFetch仍可注入业务接口，真实网络失败。临时数据库在os.tmpdir新建；清理只针对测试mkdtemp目录。没有执行可能删除/覆盖食谱数据的import-recipes、去底脚本、历史导出脚本，没有执行start/android/eas build/install。未执行instrumentation/Gradle。安全扫描仅仓库文件，不访问设备SecureStore。测试运行文件不等于逐个测试体人工全审。

两个顶层skip为single-request-mode.test.ts的`P2-1 budget fixture`与`FIX2 replay fixture`，由环境变量REMEDIATION_CONSENT_FIXTURE控制；父测试会以不同flag启动子进程执行并断言pass1。因此不是直接跳过两项核心能力，但顶层统计仍如实保留2skip，不能改称690全绿。

测试质量：仓储用node:sqlite真实事务，有触发器模拟失败、请求次数与并发顺序断言，UI-to-queue保留真实页面/调度/仓储，优于纯快照。原生图像操作、文件权限、网络与SecureStore被mock，无法验证设备行为。source-anchors/profile-wizard等存在源码正则断言：甚至锁住healthScope='general'错误边界，绿灯不能证明产品逻辑正确。没有业务分支覆盖率报告，不虚报覆盖百分比。

Expo离线检查11项偏差：crypto58.0.7→~58.0.8；dev-client58.0.18→~58.0.20；font58.0.11→~58.0.12；haptics58.0.7→~58.0.8；media-library58.0.13→~58.0.14；network58.0.4→~58.0.5；secure-store58.0.2→~58.0.3；splash-screen58.0.12→~58.0.14；sqlite58.0.15→~58.0.17；status-bar58.0.4→~58.0.5；safe-area-context5.10.1→~5.11.1。**LIKELY存在版本对齐技术债，但未证实这些偏差造成具体运行故障；不计入已确认缺陷。** npm漏洞0也不证明原生Maven依赖无CVE，没有进行完整Maven漏洞扫描。

#### 可复现的最小离线反例

在health-ai-app目录运行Node（不需要真实Key）：

```js
import {planIntakeCarryover} from './src/domain/meals/intakeCarryover.ts';
import {RECIPES} from './src/domain/recipes/catalog.ts';
import {alcoholAllowed, parseRecommendation} from './src/domain/recipes/recommendation.ts';
import {structureRecipe} from './src/domain/recipes/structure.ts';
import {assessHealth} from './src/domain/health/nutritionPlan.ts';
console.log(planIntakeCarryover([
  {display_name:'米饭',intake_ratio:0.25,source_photo_id:'p'}
], ['白米饭'], 'p')); // {ratios:[1],warnings:[]}
const drink=RECIPES.find(r=>r.name==='长岛冰茶');
console.log(alcoholAllowed(drink,['不要酒，推荐无酒精饮料'])); // true
console.log(parseRecommendation(JSON.stringify({reply:'清爽',recommendations:[
  {id:drink.id,reason:'示例理由'}
]}), ['不要酒，推荐无酒精饮料'])); // 酒类pick仍存在
const r=RECIPES.find(r=>r.name==='农家一碗香');
console.log(structureRecipe(r.tutorial,r.name).ingredients); // 无鸡蛋
const p={age:30,heightCm:165,weightKg:60,sex:'female',activity:'moderate',goal:'lose',healthScope:'special'};
console.log(assessHealth(p).kind,assessHealth({...p,healthScope:'general'}).kind);
// unsupported eligible；UI fill原样执行同类覆盖
```

用`node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --input-type=module`执行上述文本。完整比例用例复现步骤已在P1-01记录；临时夹具makeEnv、writeFakePhoto、okCompletion位于__tests__/helpers/nodeAdapters.ts，生成假图/临时库后按submitPhoto→runPendingJobs(targetJobId)→setFoodIntake→queueMealCorrection→runPendingJobs→loadDashboard执行。本轮输出为`before:48.75,after:195,factor:4,ratioCarryover:null,fakeRequests:2`，未修改任何测试文件。

### 10. APK 和发布评估

找到0.3.27现有APK：`health-ai-app/artifacts/轻食记-0.3.27-vc43-release-arm64.apk`。

- SHA256：`de851ee447c87c7f59dfd236e15e40c5fd05f3c357acc44dda542210ee92b261`。
- 包名com.aihealth.mvp，versionName0.3.27，versionCode43，preview，singleRequest=false；arm64-v8a唯一ABI；HBC v99，bundle2,951,020bytes。
- compileSdk37、targetSdk36、minSdk24；没有debuggable=true声明，allowBackup=false、dataExtractionRules存在、无sharedUserId；updates.ENABLED=false。
- 签名v2有效，RSA2048；证书SHA256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`，本轮同样读取0.3.16旧APK确认一致。包名一致、vc递增支持覆盖安装的必要条件；实际安装升级仍UNVERIFIED，未推断已覆盖成功。
- Manifest含CAMERA、INTERNET、相册照片/旧存储只读权限、网络状态、VIBRATE、BIOMETRIC/FINGERPRINT、SYSTEM_ALERT_WINDOW等；无RECORD_AUDIO/READ_MEDIA_VIDEO/AUDIO/WRITE_EXTERNAL_STORAGE。不必要悬浮窗权限见P2-03。provider均按私有用途检查；ProfileInstallReceiver有系统DUMP权限，不将exported=true孤立误判为公开任意执行。
- APK与当前HEAD生产路径无diff；嵌入SHA为较早构建提交，后续记录构建/文档变更不等于生产包过期。未独立重建、没有可信构建输入归档，来源严格证明UNVERIFIED。
- 封面321/321按SHA256在APK的WebP集合找到；全部菜谱ID在反汇编中找到；未独立逐条恢复教程数据结构。源Bundle导出证明当前代码可打包且四个替换模块存在，不能证明APK内所有Java/Kotlin调试符号均被剥除。

真机尚未验证：启动耗时/帧率/内存、权限拒绝与有限相册、真实EXIF剥离、超大HEIC、杀进程、磁盘满、历史真实库升级、2倍字体/TalkBack、键盘/返回与最新转场，以及真实AI服务（最后一项本轮明确禁止）。本轮没有构建或安装任何包。

### 11. 修复优先级

1. **发布前必须解决：** P1-01摄入比例丢失提示/继承边界；P1-02适用性字段覆盖。补充真实页面行为回归并重新验收。
2. **下一轮应该修复：** P2-01酒精否定/最新需求优先；P2-02食谱用料一致性；P2-03Release权限收敛。对照离线Expo版本偏差查官方兼容表并在另轮任务评估，不能为了类型/审计通过直接升级全部包。
3. **可以暂缓：** P3-01提示词紧凑表达与真实usage采样；P3-02原生历史ID集合上限；P3-03食谱数据来源manifest。没有真实数据证明性能故障的建议不升级到P1。
4. **已接受产品设计：** BYOK/本地食谱、无整体AI授权系统、无逐次识别确认；跨照片同名菜可重复计入；单任务不能重复执行；默认不要求人工逐项输入食材；用户主动重试可能重复收费并有说明。
5. **未来云端化再考虑：** 云端数据版本分发、检索服务、集中费用/授权策略；当前不实现、不以未采用RAG扣分。

附加待核对而非已确认新缺陷：多图纠正文案仍称预览确认；历史日期用当前目标的产品语义；28天“保持原目标”仓储能力未接UI；真实Maven依赖漏洞与Expo版本对齐；图像/原生性能。它们均未混入8项计数。

### 12. 最终审计意见

| 问题 | 审计回答 |
|---|---|
| 目前代码足够稳定吗？ | 识别持久化/队列主干有较强自动化保障；存在两项P1，不能作无条件稳定发布结论。 |
| 哪些影响正常使用？ | 改名重识别可能改变摄入；建档可能覆盖适用性；无酒精需求可能放行酒类；个别食谱缺原料。 |
| 哪些可能损坏数据？ | 未确认数据库结构损坏/记录丢失链；P1-01改变当前营养语义，P1-02保存时改变健康适用性字段；历史快照/旧记录并未物理删除。 |
| 当前营养计算可信？ | 份量缩放、汇总、部分参考与目标算术可复现；照片营养仍是模型估算，不能当成实测，比例缺口需先修。 |
| 本地食谱真正发挥作用？ | 是：离线浏览/分类/搜索/做法与AI推荐白名单；不是拍照营养数据库，不参与321道菜的营养匹配。 |
| 明显Token浪费？ | 推荐每轮固定全目录开销已确认，闲聊也带；计费Token/缓存节约未实测。照片识别不会携带321道菜。 |
| AI费用风险？ | 未发现当前UI自动补发/失控请求；主动识别、Key测试、推荐及用户重试均可能收费。超时不等于未计费，delivery_uncertain正确阻止自动重放。 |
| 可以继续使用0.3.27？ | 可继续受限内部体验；对营养目标/重新识别后的比例不能无条件信任；正式发布验收FAIL，优先解决两项P1。无需因本报告清除数据或重装。 |
| 优先5项？ | P1-01比例、P1-02适用性、P2-01酒类过滤、P2-02用料一致性、P2-03正式包权限。 |

本报告完成后停止；没有自动进入修复阶段。


### 附录 A：审计范围、逐模块状态与完整项目清单

本次183个src文件：FULL 174、PARTIAL 6、N/A 3、NOT REVIEWED 0。FULL表示静态逻辑审查或明确标明的机器全量校验；不声称321份做法都经人工事实审查。PARTIAL的6个文件及N/A的3个内部页面均在下表明确标注。截图/历史文档未全部逐一阅读，不能将本报告称为100%人工逐行审查。

清单来自审计前`git ls-files -z`，含838个Git跟踪文件。依赖安装树node_modules、Git对象与工具缓存按生成/第三方树登记，不把其中上万文件计入自有源码人工审查。忽略但实际存在的项目文件另列；无论是否跟踪，实际用户数据库/密钥内容均未读取。

| 模块 | 文件数 | FULL | PARTIAL | NOT REVIEWED | N/A |
|---|---:|---:|---:|---:|---:|
| app | 21 | 21 | 0 | 0 | 0 |
| application | 22 | 22 | 0 | 0 | 0 |
| assets | 327 | 321 | 6 | 0 | 0 |
| bootstrap | 1 | 1 | 0 | 0 | 0 |
| build-plugins | 5 | 5 | 0 | 0 | 0 |
| config | 2 | 2 | 0 | 0 | 0 |
| configuration | 12 | 12 | 0 | 0 | 0 |
| docs-evidence-other | 157 | 0 | 4 | 153 | 0 |
| domain/dashboard | 1 | 1 | 0 | 0 | 0 |
| domain/health | 4 | 4 | 0 | 0 | 0 |
| domain/jobs | 1 | 1 | 0 | 0 | 0 |
| domain/meals | 7 | 7 | 0 | 0 | 0 |
| domain/photos | 1 | 1 | 0 | 0 | 0 |
| domain/recipes | 7 | 5 | 2 | 0 | 0 |
| domain/recognition | 5 | 5 | 0 | 0 | 0 |
| domain/time | 3 | 3 | 0 | 0 | 0 |
| features/ai | 1 | 1 | 0 | 0 | 0 |
| features/dashboard | 3 | 2 | 1 | 0 | 0 |
| features/health | 8 | 8 | 0 | 0 | 0 |
| features/internal | 1 | 0 | 0 | 0 | 1 |
| features/internalDisabled.tsx | 1 | 1 | 0 | 0 | 0 |
| features/me | 4 | 4 | 0 | 0 | 0 |
| features/meals | 12 | 11 | 1 | 0 | 0 |
| features/nativeTest | 1 | 0 | 0 | 0 | 1 |
| features/nativeTestDisabled.tsx | 1 | 1 | 0 | 0 | 0 |
| features/photoTemp | 3 | 2 | 0 | 0 | 1 |
| features/recipes | 7 | 6 | 1 | 0 | 0 |
| features/records | 8 | 8 | 0 | 0 | 0 |
| infrastructure/config | 1 | 1 | 0 | 0 | 0 |
| infrastructure/deepseek | 10 | 10 | 0 | 0 | 0 |
| infrastructure/logging | 2 | 2 | 0 | 0 | 0 |
| infrastructure/maintenanceLock.ts | 1 | 1 | 0 | 0 | 0 |
| infrastructure/persistence | 18 | 18 | 0 | 0 | 0 |
| infrastructure/photos | 5 | 5 | 0 | 0 | 0 |
| infrastructure/secrets | 2 | 2 | 0 | 0 | 0 |
| native-modules | 24 | 17 | 7 | 0 | 0 |
| scripts | 8 | 7 | 1 | 0 | 0 |
| tests | 117 | 2 | 115 | 0 | 0 |
| ui/moonlight | 6 | 5 | 1 | 0 | 0 |
| ui/navigation | 2 | 2 | 0 | 0 | 0 |
| ui/qingshi | 10 | 10 | 0 | 0 | 0 |
| utils | 1 | 1 | 0 | 0 | 0 |
| vendor | 5 | 0 | 5 | 0 | 0 |

#### A.1 跟踪文件逐项清单

| 文件（相对仓库根） | 审查状态 | 实际检查 / 未覆盖部分 |
|---|---|---|
| `.claude/launch.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `.easignore` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `.gitignore` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `.workbuddy/memory/2026-11-04.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `.workbuddy/memory/2026-11-05.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `AI健康管理App_MVP1.0_完整PRD_v3.4.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `AI健康管理App_MVP1.0_技术设计_v1.1.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `CLAUDE.md` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `README.md` | PARTIAL | 当前相关章节已读；历史全部记录未逐行复核 |
| `docs/DESIGN.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/SCREEN_SPEC.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/ai-button-2026-11-11/01-首页-AI按钮.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/ai-button-2026-11-11/02-按钮放大.png` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/ai-button-2026-11-11/03-眨眼瞬间.png` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/ai-button-2026-11-11/04-按下.png` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/ai-button-2026-11-11/05-AI面板-圆章与发送钮.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/01-首页-AI光球.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/02-AI面板-打开.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/03-AI面板-可发送.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/04-AI面板-推荐结果.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/05-米粥-具体用量与步骤.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/06-小酥肉-分组.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/07-蜂蜜面包-分组与可选.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/08-小炒鸡肝-份量与括号清理.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/09-咖啡椰奶冻-时长与可选.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/10-农家一碗香-时长标签.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/11-荞麦面-去购买建议.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/01-首页列表.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/02-搜索菜名.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/03-类别筛选.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/04-搜索无结果.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/05-教程详情-顶部.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/06-教程详情-操作步骤.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/07-教程详情-表格与引用.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/08-AI面板-初始与发送说明.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/09-AI面板-推荐结果.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/10-AI面板-连续追问.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/11-从详情返回-面板与对话保留.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/12-AI面板-未配置密钥.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/13-AI面板-网络失败.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/14-AI面板-等待回复.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/15-关闭面板后对话已清除.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/16-AI面板-无可靠结果.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/01-首页-去底白卡.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/02-搜索聚焦与取消.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/03-详情-首屏与用料.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/04-详情-还需准备.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/05-详情-步骤与顶栏.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/06-详情-分组步骤.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/07-详情-小贴士.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/08-详情-表格.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/09-AI面板-打开.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/10-AI面板-示例填入.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/11-AI面板-推荐结果.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/12-AI面板-未配置密钥.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/ui-polish-2026-11-10/before-after-2.png` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/ui-polish-2026-11-10/before-after.png` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/食谱用料清理对照.html` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/reports/AI_REQUEST_SAFETY_HISTORY.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/reports/ANDROID_APK_INDEX.md` | PARTIAL | 当前相关章节已读；历史全部记录未逐行复核 |
| `docs/reports/ANDROID_RELEASE_HISTORY.md` | PARTIAL | 当前相关章节已读；历史全部记录未逐行复核 |
| `docs/reports/ARCHITECTURE_HISTORY.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/reports/CODE_REVIEW_2026-11-12.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/reports/CODE_REVIEW_FIX_PLAN.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/reports/ENGINEERING_REVIEW_HISTORY.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/reports/FEATURE_DELIVERY_HISTORY.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/reports/FOOD_100_DATASET_PREPARATION.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/reports/PRODUCT_BASELINE.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/reports/PROJECT_HISTORY_SUMMARY.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/reports/REPORT_INDEX.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/ui-implementation/check_archive.py` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/.easignore` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/.gitignore` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/App.tsx` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/__tests__/ai-insights.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ai-key-presentation.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/album-backfill.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/album-thumbnail.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/android-data-extraction.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/app-lifecycle-refresh.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/app-storage-isolation.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/append-photo.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/architecture-audit.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/audit-p3.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/backfill-consent-gate.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/batch-delete.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/bmi.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/calendar-day-circle.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/camera-frame.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/camera-policy.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/clear-data.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/dashboard-meal.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/dashboard.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/date-floor.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/deepseek.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/dependency-security.test.ts` | FULL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/diet-presentation.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/domain.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/excluded-evidence.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/flows.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/food-attribution.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/food-display.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/food-items-batch-insert.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/health.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/helpers/legacyMealAppend.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/helpers/nodeAdapters.ts` | FULL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/helpers/sourceSection.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/hex.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/historical-evidence.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/home-date.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/home-navigation.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/home-snapshot.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/intake-carryover.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/job-key-prefixes.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/keySetup.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/legacy-append.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/legacy-replace-jobs.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/local-recovery.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/maintenance-lock.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/meal-append-use-cases.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/meal-date-edit.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/meal-detail-reader.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/meal-edit-local-only.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/meal-editing.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/meal-retention.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/meal-task-privacy.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/multi-photo-review.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/native-config.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/native-test-build.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/nutrition-flow.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/onboarding-ruler.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/perf-baseline.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/persistence.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/photo-capture-time.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/photo-cleanup.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/photo-submit-guards.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/photo-temp-prototype-isolation.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/portion-estimation.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/preview-integration.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/profile-navigation.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/profile-wizard.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/queue-authorization-audit.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/queue-cost-consent.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/queue-credit-refund.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/queue-heartbeat.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/recipe-assistant.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/recipe-structure.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/recipes-data.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/recognition-contract.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/recognition-p1-fix.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/recognition-p1-second-review.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/records-data-lifecycle.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/records-data-source.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/retake-recovery.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/router-dispatch.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/secrets.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/settings-navigation.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/single-request-mode.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/source-anchors.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/source-v6.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/startup-appearance.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/startup-state.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui-presentation.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/ai-key-confirmations.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/backfill-calendar.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/calendar-coloring.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/calorie-copy.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/clear-data.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/critical-components.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/health-profile.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/home-date.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/me-settings.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/meal-append-authorization.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/meal-append-consent-e2e.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/meal-completion-app.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/meal-consent-scope.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/meal-edit-route.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/meal-result-slot.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/photo-append-unmount.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/premium-ui.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/recipes.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/recognition-ui-to-queue.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/records-batch-delete-app.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/records-batch-delete.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/records-camera.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/records-injection.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/router-health-planning.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/startup-screen.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/target-confirmation-actions.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/wave1-guards.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/wave1.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/app.config.cjs` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/app.json` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/assets/brand/background.png` | PARTIAL | 引用/打包检查；未逐图视觉核对 |
| `health-ai-app/assets/brand/foreground.png` | PARTIAL | 引用/打包检查；未逐图视觉核对 |
| `health-ai-app/assets/brand/icon.png` | PARTIAL | 引用/打包检查；未逐图视觉核对 |
| `health-ai-app/assets/brand/monochrome.png` | PARTIAL | 引用/打包检查；未逐图视觉核对 |
| `health-ai-app/assets/brand/splash-icon.png` | PARTIAL | 引用/打包检查；未逐图视觉核对 |
| `health-ai-app/assets/brand/startup.json` | PARTIAL | 引用/打包检查；未逐图视觉核对 |
| `health-ai-app/assets/recipes/r008237b0.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r00cb3985.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r01dbe43f.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r03559d96.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r050a9b5c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r054c8048.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r06da3ffc.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r08b74270.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r09743675.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r0a288195.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r0a47f582.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r0a5dbe21.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r0ae874c8.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r0b90403d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r0e834b1a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r0e861366.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r0e8f62ba.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r0fefb0d0.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r10b377bd.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r10f20caa.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r11df15b1.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r12211bc9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1347e2c2.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r14e492b7.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1567a88f.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r18312660.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r187ad485.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r19f0f2e9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1a44944a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1a8ee3d9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1a994fd3.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1b98d9c2.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1ce3045e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1d0f6da4.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1d7ae688.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1eacc424.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1fa18318.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r21677323.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r21ee1e4b.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r22384712.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r22b7bbb1.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r236724b6.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r246f1133.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r24d1e7a8.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r25d606e6.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r2774624e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r281d4487.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r29c73adc.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r2a045eef.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r2a4514dd.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r2af81421.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r2c5149f6.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r2c83c1a4.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r2e6eae5a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r2e7123ca.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r2e75b679.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r2f541e67.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r31295a5d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r34ead67e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r367f32c5.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r37bcb8a8.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r37f0f4c9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r38174529.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r384fd9af.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r388ebeab.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r393371cd.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r3a35d601.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r3ad53dcb.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r3cce2119.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r3d1fad00.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r3e29cf16.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r3e4c388e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r3eacc4af.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r3eca0aeb.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r405345dc.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r40ce7a6c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4177a502.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4220a54e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r42339891.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r426663a9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r42cdc85d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r42f3f71c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r43224a6e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r44a4297a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4771ff03.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4868fa8a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4905596d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4a302c52.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4a73010b.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4bd3eb5e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4c3b158d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4d6cdc24.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4d887aeb.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4df3ef20.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4ed9df1d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r50873799.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r50d60bfa.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r529ea7a9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r529eb3e9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5333505f.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r534c6dce.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r534ccd70.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r53d4d572.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r548c1038.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r54de563a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r557a0007.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r576485b3.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r584bb6e1.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r58d6ca33.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r58dce3c0.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r597756b8.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r59c05bb3.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r59fbd751.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5a00a420.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5a0c1896.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5a8f0027.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5ad57a83.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5b0e0f6e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5ba1ea77.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5d390458.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5ee5cfd9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5f3f1a89.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5f42688b.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5f585c13.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r602db321.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r60562056.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r60d02133.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r611fdcf0.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r63c52767.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r64285b98.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r64cbe4ad.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r66a31d67.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r6795fe94.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r67d2f214.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r6816872d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r6d3b9d5c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r6d42bf96.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r6df3317b.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r6f57272e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r72309935.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r73cdda27.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r74730b07.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r76830b0e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r76d15eb6.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r76de67df.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r76e11bc1.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r781cbb8c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r78efb4bc.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r78efee01.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r790aeb55.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r7a2ba766.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r7bb0407c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r7d755806.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r7e173eb2.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r7f49828e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r7fcd0a58.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r81f89f80.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r82e16bc1.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8302fa7a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r83f5faa5.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r85d00db6.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r86763d40.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r86b91445.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r87072fdb.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r871a6c3c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r878280e9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r87cb9997.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8a2b7d87.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8a39e22c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8b4ebc01.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8b7edc35.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8cb6035f.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8cb6224e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8e6b5f93.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8eef0fdb.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8f5b3c33.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8f8f2e03.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8f983c1a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r9307ca7c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r932f154c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r9389d29b.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r938b0eab.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r93ee7ae9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r9418cba2.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r945ad053.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r963794bb.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r974631c3.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r986c83ca.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r98ee0c6a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r9a5c5db1.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r9b0b303e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r9c11e482.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r9e069541.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r9ee07b80.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r9f139e8f.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ra0622a83.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ra0a566b0.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ra0be5e36.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ra2613d7e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ra2b8f469.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ra475e9dd.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ra551f321.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ra5f885d6.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ra94e3df5.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ra94f2618.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rab25cab5.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rabf9e0aa.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rac85bda4.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rae37db2d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rae643d42.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/raebb7157.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb003846c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb088a0d1.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb149e941.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb23ce093.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb38d2d08.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb3bd267c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb4691c7a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb5185561.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb6a03999.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb6f840c5.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb798f8fb.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb85991c2.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb8ed2b83.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb98a83db.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb9959305.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb9c6d1e4.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb9d764f3.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rba266807.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rbae396af.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rbb2f098a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rbb545f99.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rbc6f6123.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rbc8897ba.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rbef8fcc4.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rbfac60fb.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc08a0451.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc09745d9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc097a771.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc0a893f9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc0d2855b.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc1e6c591.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc277b7d0.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc3422d10.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc362387d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc3f0d67e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc3f67868.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc4685457.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc474dd65.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc5e4d218.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc7005f95.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc8082abf.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc9ba6cfa.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc9c5f339.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc9dcfd9d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rcae27631.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rcaf85a18.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rcd4ef5bf.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rce8b6bdc.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rceb83b49.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rcf347270.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rcff05170.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd0921ad2.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd207a044.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd2451be0.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd24ba476.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd56a5e0b.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd6bc2662.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd6d6c986.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd72c1cd7.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd74ec646.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd755610c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd7f7e57a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd831d15b.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd86abfe7.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd90a32c7.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd9f333b5.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd9faeff0.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rdb18bec0.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rdedb00dc.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rdf49a285.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rdf4c16b7.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rdf6a5e52.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rdf727e8e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re0669f3e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re0773203.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re0e5fc48.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re1a335b3.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re206ce2e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re29c1700.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re2fc3e9e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re3cf686b.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re3ea1f87.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re46db9a9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re5a801e4.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re5e8d134.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re5f67d0f.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re6bffc5b.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re8af74d4.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re94eca89.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rea6f835f.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/reb851c81.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/recc2f1f6.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/red92fd44.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ref0f72ba.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ref0fdcd5.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ref9cf9d5.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rf1fca68a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rf34e3394.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rf3a8a32f.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rf41bd790.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rf4917a9d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rf4a2234c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rf5489fc8.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rf54aea3d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rf61d3a30.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rf8e54c41.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rfd5fe175.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rfea7f699.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rfed468a2.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rff9113fd.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/docs/integration-021/apk-audit.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/apk-bundle-audit.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/archive-audit.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/archive-inspect.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/audit_apk.py` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/audit_certificate.py` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/audit_dex.py` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/build-log-0.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/build-log-0.raw` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/build-metadata.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/certificate-audit.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/dex-audit.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/download-check.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/evidence-sha256.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/expo-autolinking.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/expo-dependencies.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/expo-doctor.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/react-native-autolinking.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/verify.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test-archive-audit.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/apk-audit.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/audit_apk.py` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/audit_dex.py` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0-snapshot2.br` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0-snapshot2.br.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0-snapshot3.br` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0-snapshot3.br.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0-snapshot4.br` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0-snapshot4.br.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0-snapshot5.br` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0-snapshot5.br.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0-snapshot6.br` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0-snapshot6.br.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0.log.br` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-metadata.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/dex-registration-audit.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/evidence-sha256.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/source-audit.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/nutrition-method.md` | PARTIAL | 当前相关章节已读；历史全部记录未逐行复核 |
| `health-ai-app/docs/releases/local023/apk-metadata.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/apk-signature.txt` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/audit-production.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/autolink-verify.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/build-first-failed.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/build-input-check.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/build-success.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/cloud-build-cancelled.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/expo-check.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/expo-doctor.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/generated-native-manifest.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/gradle-version.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/old-apk-signature.txt` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/release-evidence.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/source-manifest.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/source-snapshot.tar` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/verify.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/workspace-before-build-status.txt` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/workspace-before-build.patch` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/apk-day.png` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/apk-drawable-paths.txt` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/apk-launch-manifest-check.txt` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/apk-launch-resources.txt` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/apk-night.png` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/apk-signature.txt` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/audit-production.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/autolink.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/build-success.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/build-superseded.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/expo-check.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/expo-doctor.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/generated-native/check.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/generated-native/drawable-night-xxxhdpi.png` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/generated-native/drawable-xxxhdpi.png` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/generated-native/values-colors.xml` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/generated-native/values-night-colors.xml` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/generated-native/values-styles.xml` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/metadata.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/source-manifest.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/source-snapshot.tar` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/verify.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/workspace-status.txt` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/workspace.patch` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/reports/apk-1-arm64-internal-build.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/eas.json` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/eslint.config.js` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/index.ts` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/jest.config.cjs` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/metro.config.js` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/modules/native-config/android/build.gradle` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/native-config/android/src/main/AndroidManifest.xml` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/native-config/android/src/main/java/expo/modules/nativeconfig/NativeConfigModule.kt` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/native-config/android/src/main/java/expo/modules/nativeconfig/NativeConfigPackage.kt` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/native-config/android/src/main/java/expo/modules/nativeconfig/NativeConfigState.kt` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/native-config/expo-module.config.json` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/native-config/index.ts` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/native-config/package.json` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/photo-temp/android/build.gradle` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/photo-temp/android/consumer-rules.pro` | PARTIAL | 原生测试/规则存在性与执行安全性检查；未执行仪器测试 |
| `health-ai-app/modules/photo-temp/android/src/androidTest/AndroidManifest.xml` | PARTIAL | 原生测试/规则存在性与执行安全性检查；未执行仪器测试 |
| `health-ai-app/modules/photo-temp/android/src/androidTest/java/expo/modules/phototemp/PhotoTempProcessKillRecoveryTest.kt` | PARTIAL | 原生测试/规则存在性与执行安全性检查；未执行仪器测试 |
| `health-ai-app/modules/photo-temp/android/src/androidTest/java/expo/modules/phototemp/PhotoTempProcessKillWindowTest.kt` | PARTIAL | 原生测试/规则存在性与执行安全性检查；未执行仪器测试 |
| `health-ai-app/modules/photo-temp/android/src/androidTest/java/expo/modules/phototemp/PhotoTempStoreTest.kt` | PARTIAL | 原生测试/规则存在性与执行安全性检查；未执行仪器测试 |
| `health-ai-app/modules/photo-temp/android/src/androidTest/res/xml/photo_fixture_paths.xml` | PARTIAL | 原生测试/规则存在性与执行安全性检查；未执行仪器测试 |
| `health-ai-app/modules/photo-temp/android/src/main/AndroidManifest.xml` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoPickerContract.kt` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempModels.kt` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempModule.kt` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempStore.kt` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/photo-temp/android/src/test/java/expo/modules/phototemp/PhotoTempStoreJvmTest.kt` | PARTIAL | 原生测试/规则存在性与执行安全性检查；未执行仪器测试 |
| `health-ai-app/modules/photo-temp/expo-module.config.json` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/photo-temp/index.ts` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/photo-temp/package.json` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/package-lock.json` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/package.json` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/plugins/androidBuildProfile.cjs` | FULL | 原生配置插件静态审查 |
| `health-ai-app/plugins/withAndroidBuildMetadata.cjs` | FULL | 原生配置插件静态审查 |
| `health-ai-app/plugins/withAndroidBuildSize.cjs` | FULL | 原生配置插件静态审查 |
| `health-ai-app/plugins/withAndroidDataExtractionRules.cjs` | FULL | 原生配置插件静态审查 |
| `health-ai-app/plugins/withAndroidStartupTheme.cjs` | FULL | 原生配置插件静态审查 |
| `health-ai-app/scripts/architecture-audit.ts` | FULL | 静态检查；仅安全审计入口实际运行，转换/性能/导出未执行 |
| `health-ai-app/scripts/audit-production-bundle.ts` | FULL | 静态检查；仅安全审计入口实际运行，转换/性能/导出未执行 |
| `health-ai-app/scripts/cutout-recipe-covers.py` | FULL | 静态检查；仅安全审计入口实际运行，转换/性能/导出未执行 |
| `health-ai-app/scripts/export-preview-source.py` | FULL | 静态检查；仅安全审计入口实际运行，转换/性能/导出未执行 |
| `health-ai-app/scripts/import-recipes.ts` | FULL | 静态检查；仅安全审计入口实际运行，转换/性能/导出未执行 |
| `health-ai-app/scripts/perf/frame-probe.mjs` | PARTIAL | 静态检查；仅安全审计入口实际运行，转换/性能/导出未执行 |
| `health-ai-app/scripts/scan-secrets.js` | FULL | 静态检查；仅安全审计入口实际运行，转换/性能/导出未执行 |
| `health-ai-app/scripts/verify-android-apk.cjs` | FULL | 静态检查；仅安全审计入口实际运行，转换/性能/导出未执行 |
| `health-ai-app/src/app/AndroidStartupScreen.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/StartupFallback.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/appTypes.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/localRecovery.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/navigation/stack.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/overlays/AlbumBackfill.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/overlays/CameraOverlay.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/overlays/HomeCalendar.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/overlays/RootTabs.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/queueTriggers.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/routes.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/screens/AppRouter.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/screens/MealRoute.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/startup.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/useAppBoot.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/useAppLifecycle.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/useJobQueue.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/useLocalSnapshot.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/useMealDetail.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/useNavigation.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/usePhotoCapture.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/appLifecycleQueries.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/appendMealPhoto.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/clearData.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/deps.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/healthPlanning.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/homeSnapshot.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/jobRunner.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/keyAndMaintenance.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/keyGate.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/keySetup.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/mealAppend.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/mealDetail.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/mealEditing.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/recipeAssistant.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/recognitionConsentIntent.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/recognitionResult.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/recordsData.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/recoveryCoordinator.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/replaceMealPhoto.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/retakeRecovery.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/startupQueries.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/submitPhoto.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/bootstrap/composition.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/config/appMetadata.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/config/featureFlags.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/dashboard/dashboard.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/health/bmi.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/health/bodyMeasurement.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/health/nutritionPlan.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/health/profileDetails.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/jobs/jobPolicy.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/meals/appendOperation.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/meals/foodAttribution.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/meals/intakeCarryover.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/meals/intakePortion.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/meals/mealEditError.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/meals/period.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/meals/replaceOperation.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/photos/photoPaths.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/recipes/catalog.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/recipes/clean.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/recipes/overrides.ts` | PARTIAL | 转换规则/具体条目与步骤比较；未逐条独立核实所有人工用量 |
| `health-ai-app/src/domain/recipes/recipeData.generated.ts` | PARTIAL | 全321条结构/类型/ID/关联检查；文字、成分与做法语义仅样本 |
| `health-ai-app/src/domain/recipes/recommendation.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/recipes/structure.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/recipes/tutorial.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/recognition/beverageEvidence.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/recognition/excludedEvidence.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/recognition/foodRecognition.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/recognition/portionEvidence.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/recognition/portionValidation.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/time/display.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/time/mealDateEdit.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/time/statisticsDate.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/ai/insightPresentation.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/dashboard/MoonlightHome.tsx` | PARTIAL | 首页数据/状态/日期/入口逻辑已查，部分样式与周条排版未逐项视觉核验 |
| `health-ai-app/src/features/dashboard/dashboardState.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/dashboard/homeDate.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/health/BodyRuler.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/health/HealthProfileScreen.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/health/OnboardingUI.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/health/ProfileSummary.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/health/ProfileWizardStep.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/health/TargetConfirmationActions.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/health/profileNavigation.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/health/rulerMath.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/internal/InternalDiagnosticsScreen.tsx` | N/A | 生产被Metro替换；原实现未逐行审计，生产隔离守卫通过 |
| `health-ai-app/src/features/internalDisabled.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/me/AiKeyScreen.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/me/SettingsScreen.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/me/StaticScreens.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/me/keyNotice.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/CorrectionSheet.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/MealCameraScreen.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/MealResultScreen.tsx` | PARTIAL | 主要动作/比例/纠正/删除/状态已查，长JSX与样式局部审查 |
| `health-ai-app/src/features/meals/MealTypeChips.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/RecognitionProgressScreen.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/albumThumbnail.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/cameraLayout.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/cameraPolicy.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/consentCopy.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/mealStatus.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/photoSourceFlow.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/presentation.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/nativeTest/NativeTestScreen.tsx` | N/A | 生产被Metro替换；原实现未逐行审计，生产隔离守卫通过 |
| `health-ai-app/src/features/nativeTestDisabled.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/photoTemp/PhotoTempPrototypeScreen.tsx` | N/A | 生产被Metro替换；原实现未逐行审计，生产隔离守卫通过 |
| `health-ai-app/src/features/photoTemp/photoTempDisabled.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/photoTemp/photoTempGate.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/recipes/RecipeAssistantDock.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/recipes/RecipeDetailScreen.tsx` | PARTIAL | 渲染/结构/转场/返回逻辑已查，样式及全部教程视觉效果未逐项检查 |
| `health-ai-app/src/features/recipes/RecipeStack.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/recipes/RecipesScreen.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/recipes/assistantCopy.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/recipes/recipeCovers.generated.ts` | FULL | 321个静态资源映射与数据ID逐一集合比较 |
| `health-ai-app/src/features/recipes/useRecipeSession.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/records/DatePickerSheet.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/records/DietSummary.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/records/RecordsScreen.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/records/albumBackfill.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/records/dietPresentation.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/records/recordsDataController.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/records/recordsModel.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/records/useRecordsData.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/config/nativeConfig.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/deepseek/client.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/deepseek/config.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/deepseek/errors.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/deepseek/foodRecognition.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/deepseek/keyTestImage.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/deepseek/portionExamples.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/deepseek/productionTransportGate.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/deepseek/recipeRequest.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/deepseek/transportGate.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/deepseek/visionRequest.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/logging/logger.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/logging/redact.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/maintenanceLock.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/appendPhotoRepository.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/dashboardRepository.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/expoSqlite.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/foodAttributionRepository.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/healthRepository.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/initialization.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/jobFilters.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/mealEvidenceRepository.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/mealRepository.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/mealStatusSync.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/mealTaskPrivacy.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/migrations.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/recipeAiRepository.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/recognitionFoodValues.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/replacePhotoRepository.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/retention.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/sqlDatabase.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/sqlFragments.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/photos/androidPhotoTemp.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/photos/expoFileOps.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/photos/hex.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/photos/imagePrep.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/photos/photoStore.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/secrets/apiKeyStore.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/secrets/expoSecureStorage.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/moonlight/AiOrb.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/moonlight/Icon.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/moonlight/Page.tsx` | PARTIAL | 共享操作/确认/滚动逻辑已查，样式及字体几何局部审查 |
| `health-ai-app/src/ui/moonlight/Sheet.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/moonlight/Surface.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/moonlight/theme.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/navigation/BackContext.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/navigation/backRegistry.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/qingshi/MealPhotoPlaceholder.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/qingshi/MealThumbnail.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/qingshi/QingshiTabs.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/qingshi/Texture.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/qingshi/index.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/qingshi/premium/Motion.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/qingshi/premium/SegmentedControl.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/qingshi/premium/Skeleton.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/qingshi/premium/TrendChip.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/qingshi/premium/index.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/utils/foodDisplay.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/tsconfig.json` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/vendor/deepmerge/LICENSE` | PARTIAL | deepmerge安全补丁及消费者测试已查；非全量第三方许可证审计 |
| `health-ai-app/vendor/deepmerge/README.md` | PARTIAL | deepmerge安全补丁及消费者测试已查；非全量第三方许可证审计 |
| `health-ai-app/vendor/deepmerge/index.cjs` | PARTIAL | deepmerge安全补丁及消费者测试已查；非全量第三方许可证审计 |
| `health-ai-app/vendor/deepmerge/index.d.ts` | PARTIAL | deepmerge安全补丁及消费者测试已查；非全量第三方许可证审计 |
| `health-ai-app/vendor/deepmerge/package.json` | PARTIAL | deepmerge安全补丁及消费者测试已查；非全量第三方许可证审计 |
| `项目进度与交接.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |

#### A.2 实际存在的非跟踪项目文件（仅路径/元数据枚举）

APK已专项验证，历史APK/日志不逐行复核。此列表不读取未跟踪文件内容；若存在个人数据文件仅登记不打开。

| 路径 | 状态 |
|---|---|
| `.kiro/settings/.kirocrew-cli-settings.lock` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.kiro/settings/cli.json` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.screenshots/perf/README.txt` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.screenshots/perf/gate.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.screenshots/perf/home.png` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.screenshots/perf/jest-full.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.screenshots/perf/jest-mount2.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.screenshots/perf/jest-one.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.screenshots/perf/jest-recipes.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.screenshots/perf/jest-subset.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.screenshots/perf/jest.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.workbuddy/memory/2026-11-09.md` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.workbuddy/memory/2026-11-12.md` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.workbuddy/memory/2026-11-14.md` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `docs/reports/性能瓶颈实测分析-2026-11-14.md` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-recognition-0.3.14.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-recognition-0.3.15.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-recognition-ux-0.3.13-final.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-recognition-ux-0.3.13-release.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-recognition-ux-0.3.13.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.16.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.17.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.18.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.19.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.20.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.21.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.22.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.23.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.24.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.25.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.26.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.27.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28-final-cli27.3.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28-metadatafix.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28-retry1.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28-verified-cli27.3-rerun.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28-verified-cli27.3.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.10-vc26-bugfix039-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.11-vc27-singlerequest-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.12-vc28-single-request-arm64-metadatafix.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.12-vc28-single-request-arm64-verified.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.12-vc28-single-request-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.15-vc31-single-request-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.16-vc32-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.17-vc33-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.18-vc34-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.19-vc35-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.20-vc36-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.21-vc37-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.22-vc38-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.23-vc39-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.24-vc40-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.25-vc41-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.26-vc42-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.27-vc43-release-arm64.apk` | PARTIAL（当前APK静态验证） |
| `health-ai-app/artifacts/轻食记-0.3.3-vc19-food1-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.5-vc21-ux2-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.6-vc22-fix1-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.6-vc22-ui-final-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.7-vc23-apk11-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |

#### A.3 排除逐文件人工审阅的第三方/生成树

- `.git/`：N/A逐行审阅；node_modules以package-lock、实际版本、npm audit及生产Bundle检查替代。Git对象/工具缓存不属于生产业务实现。
- `health-ai-app/.expo/`：N/A逐行审阅；node_modules以package-lock、实际版本、npm audit及生产Bundle检查替代。Git对象/工具缓存不属于生产业务实现。
- `health-ai-app/modules/native-config/android/build/`：N/A逐行审阅；node_modules以package-lock、实际版本、npm audit及生产Bundle检查替代。Git对象/工具缓存不属于生产业务实现。
- `health-ai-app/modules/photo-temp/android/build/`：N/A逐行审阅；node_modules以package-lock、实际版本、npm audit及生产Bundle检查替代。Git对象/工具缓存不属于生产业务实现。
- `health-ai-app/node_modules/`：N/A逐行审阅；node_modules以package-lock、实际版本、npm audit及生产Bundle检查替代。Git对象/工具缓存不属于生产业务实现。

### 附录 B：0.3.16 后的完整提交清单

```text
95cf99d 111
668cc3c Record the 0.3.27 APK build
95cbcc3 Bump version to 0.3.27 (versionCode 43)
38348a3 Give the AI orb idle acts and a persona, and cap the chat panel height
bf9cbc3 Record the 0.3.26 APK build
f113250 Bump version to 0.3.26 (versionCode 42)
523c029 Keep the tab bar under the recipe detail and clear the search glow
8925307 Record the 0.3.25 APK build
36ceb20 Bump version to 0.3.25 (versionCode 41)
607bb8d Fly the dish between its recipe card and the detail page
7cdc674 Record the 0.3.24 APK build
0266993 Bump version to 0.3.24 (versionCode 40)
cf5e71b Stop the recipe list jumping when the category row folds
74fad72 Record the 0.3.23 APK build
f8ae1a3 Bump version to 0.3.23 (versionCode 39)
8bb653d Rework the recipes page, compact the tab headers and rename the UI kit
d5906c4 Record the 0.3.22 APK build
01e7392 Bump version to 0.3.22 (versionCode 38)
a8cb4c7 Slide a tile under the active tab and show a dot wave while recognizing
3eadbd6 fix: remediate dependency audit findings without framework downgrades
f8799fa fix: address P3 privacy, queue lifecycle and performance findings
48b047b fix: resolve P2 recognition and refresh audit findings
3a5df14 Record the 0.3.21 APK build
f3cf166 Bump version to 0.3.21 (versionCode 37)
b77b92f Add the on-device frame probe and lint .mjs scripts as Node ES modules
38394de Small recipe cleanups: list window, dead helper, unused import
a1bea5c Time out recipe AI requests after 30 s instead of 45 s
7364468 Share one advice-word list between ingredient cleaning and structuring
8338d7b Record an uncertain outcome when a recipe request fails after authorization
32665da Send only the first five ingredients per recipe to the AI assistant
70f0f29 Split amount-first ingredient lines whose name starts with a numeral
0fac8f3 Inline requires so the recipe library loads on first use
6dd8f30 Record the 0.3.20 APK build
47ea94e Bump version to 0.3.20 (versionCode 36)
465ef43 Redraw the recipe AI button as the mascot's face
116f28e Clean recipe ingredient amounts and group detail sections
6e77d86 Record the 0.3.19 APK build
3117936 Bump version to 0.3.19 (versionCode 35)
eb51fe9 Polish recipe UI: cutout covers, search, structured detail, AI panel
6064771 Update handover note now that the recipes change is committed
49447e5 Record the 0.3.18 APK build and add UI polish comparison
2179e54 Replace exercise placeholder with offline recipes and AI recommendations
fece4b5 Bump version to 0.3.18 (versionCode 34)
8316313 Polish camera, profile wizard, AI key and calendar UI
c25facc Address code review P2 items: dead code, prefixes, detail/delete reads, guards
036fa7f Ignore local build artifacts and tool cache directories
d989158 Consolidate project reports and remove superseded design rounds
1ca1f5d Fix code review P0/P1 items: save-and-recognize flow, render and SQL hot paths
00271c0 Bump version to 0.3.17 (versionCode 33)
9cd0728 Polish home, records, me and settings UI
```

### 附录 C：固定输入与证据摘要

| 输入 | SHA256 |
|---|---|
| `health-ai-app/package-lock.json` | `e513b6e26d1f010592fb333935e95c36e51ad4203cde9b3b9424e64e1d0077bb` |
| `health-ai-app/src/domain/recipes/recipeData.generated.ts` | `c261775131e579a27648daa2de50f4d84b76099dbdd0b053c0af089608b4a305` |
| `health-ai-app/src/infrastructure/deepseek/recipeRequest.ts` | `f2b47063041f8414d735390a14b53441e327b862348d893b9b2f5a8779fd9eea` |

下述检查可在仓库根以Python3复现，不写原始数据：

```python
from pathlib import Path
from collections import Counter
import json, hashlib, zipfile
root=Path('.')
p=root/'health-ai-app/src/domain/recipes/recipeData.generated.ts'
s=p.read_text()
rows=json.loads(s[s.index('= [')+2:].strip().removesuffix(';'))
assert len(rows)==321
assert not [k for k,n in Counter(r['id'] for r in rows).items() if n>1]
assert not [k for k,n in Counter(r['name'] for r in rows).items() if n>1]
assert all(r['id']=='r'+hashlib.sha1((r['category']+'/'+r['name']).encode()).hexdigest()[:8] for r in rows)
assert all(set(r)=={'id','name','category','difficulty','ingredients','alcoholic','tutorial'} for r in rows)
assert all(type(r['difficulty']) is int and 1<=r['difficulty']<=5 and type(r['alcoholic']) is bool for r in rows)
assert all(r['id'] and r['name'] and r['ingredients'] and r['tutorial'] for r in rows)
apk=root/'health-ai-app/artifacts/轻食记-0.3.27-vc43-release-arm64.apk'
with zipfile.ZipFile(apk) as z:
    packed={hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist() if n.endswith('.webp')}
    images=list((root/'health-ai-app/assets/recipes').glob('*.webp'))
    assert len(images)==321
    assert all(hashlib.sha256(p.read_bytes()).hexdigest() in packed for p in images)
print(len(rows), 'recipes;', len(images), 'matching covers')
```

临时日志仅在审计环境/tmp保留，核心输出均抄录于正文：qingshi-audit-node.log、ui.log、types.log、lint.log、arch.log、bundle.log、apk.log、signature.txt、manifest.xml、dependencies-live.json、repros.json、flow-repro.json。报告不依赖这些临时文件才可理解；临时反汇编约数十MB，不加入Git。

结束边界：本轮只新增本审计报告；生产/测试/食谱/迁移/构建配置均保持基线。未使用reset/clean/stash、未创建提交或推送。

最终工作区复核：本轮创建的文件只有本审计报告；另观察到并行新增的未跟踪文件 `docs/reports/性能瓶颈实测分析-2026-11-14.md`（不由本轮创建，未读取或修改）。初始工作区为空的记录仍成立，不能把此并行文件算作审计产生的改动。跟踪文件diff为空，git diff --check通过。


---

<a id="report-performance-audit-2026-11-14"></a>
## 性能瓶颈全量分析与优化建议

| 项目 | 内容 |
|---|---|
| 分析对象 | `health-ai-app`（Expo 58 / React Native 0.88.1 / React 19.3.0 / Hermes） |
| 版本 | `0.3.27`（androidVersionCode 43） |
| 代码范围 | `src/` 全部 183 个 TS/TSX 文件，20,737 行；`App.tsx`；`metro.config.js`；`app.config.cjs` |
| 分析方式 | 全文件静态审查 + 用项目自身 `MIGRATIONS` 在临时目录建合成库实测查询与执行计划 |
| 分析日期 | 2026-11-14 |
| 约束 | **只读分析，未修改任何业务代码**；不引用既有报告结论 |

---

### 一、结论摘要

这套代码的 **SQL 与索引层基本是健康的**：迁移 1–11 里 18 个索引（含 3 个部分索引）、批量插入、只读事务、空更新抑制都做到了位。实测 2000 餐规模下，所有热查询都在亚毫秒到 6 毫秒量级（内存库）。

真正的瓶颈不在 SQL，而在四处结构性设计：

1. **一把进程级 Key 门闩被撑到了整段网络请求的边界上** —— 识别请求在途 5–60 秒期间，所有涉及 Key 的操作（保存、删除、恢复队列、领取下一个任务）全部排队。
2. **单连接串行队列把长维护事务排进了首屏路径** —— 冷启动时在全表 `UPDATE meals` 之后才 `setReady(true)`，而 200 条语句的残留回收事务紧接着和首页读抢同一条队列。
3. **React 层零 memo + 根状态扇出** —— `AppContent` 上挂着约 25 个 state，任一变化重建整屏；单次识别任务约引发 10 次整树重渲染，而最重的 `MealResultScreen` 是 591 行。
4. **详情页把 2048px 主图当作缩略图用** —— 多图餐食会一次性解码 5 张全尺寸位图（约 63MB），是低端机「打开记录就闪退」的典型成因，而修复只需一行。

按“用户可感知”排序，P0-1 是第一优先，因为它把**网络延迟直接转嫁给了 UI 操作**；P0-3 是修复成本最低、风险最高的一项（OOM 是崩溃，不是卡顿）。

---

### 二、瓶颈总览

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

### 三、P0 详解

#### P0-1 · 🔴 Key 门闩把整段网络请求锁在里面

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

#### P0-2 · 🔴 冷启动全表 UPDATE 挡首屏，200 语句事务与首页读抢队列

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

#### P0-3 · 🔴 详情页把 2048px 主图塞进 64dp 缩略图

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

### 四、P1 详解

#### P1-1 · 🟡 缺 `synchronous=NORMAL`，`secure_delete=ON` 造成写放大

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

#### P1-2 · 🟡 全项目 0 处 `React.memo`，根状态扇出导致整屏重渲染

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

#### P1-3 · 🟡 `NumberText` 每帧 `setState`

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

#### P1-4 · 🟡 单任务重复原生往返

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

#### P1-5 · 🟡 `listRecordDates` 全历史 DISTINCT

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

#### P1-6 · 🟡 `activeResultJson` 每行重算 JSON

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

#### P1-7 · 🟡 嵌套事务会永久死锁，但没有运行时守卫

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

#### P1-8 · 🟡 AI 回答打字机 33 次/秒 `setState`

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

### 五、P2 细节

#### P2-1 · 缩略图无 resize / cache 策略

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

#### P2-2 · 队列收尾整份快照刷新

`src/app/useJobQueue.ts:66`

```ts
if (keyPaused || routeName === 'home' || routeName === 'aiKey') await refresh(d);
```

`refresh` 默认 `includeKey = true`，即 4 次 SecureStore 读。队列运行期间 Key 状态不会变（变化由 `keyPaused` 分支带回来），可以传 `refresh(d, true, false)`。

#### P2-3 · 记录页无虚拟化

`src/features/records/RecordsScreen.tsx:105-137` 用 `PageScaffold` 的 `ScrollView` + `PERIODS.map` 全量渲染。普通场景（一天 3–6 餐）没问题，但补记密集日（相册批量导入 20+ 条）会一次性挂载全部行 + 全部缩略图。建议超过 12 条时切到 `FlatList`，或对「已折叠到 4 条以上」的分组做懒展开。

#### P2-4 · 日志在 dev 模式逐条 JSON 序列化

`src/infrastructure/logging/logger.ts:34-48`：每条日志都 `JSON.stringify(fields)` + `truncate(redactSecrets(...))`。队列运行时一条任务会写 6–10 条日志，脱敏正则对整串跑一遍。生产构建里 `__DEV__ === false` 不会 `console.log`，但**序列化和脱敏仍然会执行**。建议把 `detail` 的构造挪到 `if (isDev)` 或显式开启的诊断开关内。

#### P2-5 · 其他

| 位置 | 观察 |
|---|---|
| `AppRouter.tsx:68` `useMemo(() => createHealthPlanning(deps), [deps])` | 每次 `deps` 变化重建，`deps` 在 App 生命周期内稳定，无问题；但 `healthPlanning` 传给了 `HealthProfileScreen` 且每次渲染都是同一引用，memo 化时可利用 |
| `MoonlightHome.tsx:39` `mealCalories(data?.meals ?? [])` | 未 memo，每次渲染重算；数据量小，可忽略，但配上 P1-2 的整屏重渲染后值得 memo |
| `RecipesScreen.tsx:202` `renderItem` 内联闭包 | `extraData` 变化时全部可见卡片重渲染；`categoryLabel` 每次 `find` O(10) |
| `theme.tsx:27` `value={{...}}` | 每次 provider 渲染换新对象；实际只在字体加载/减弱动效切换时触发，影响可忽略 |
| `useAppLifecycle.ts:89` 心跳 `setInterval` | `running` 翻转会重建 timer，30s 计数被重置；语义上无害，但会让「空转检查」在最忙的时候反而不跑 |

---

### 六、已验证健康的部分（优化时不要拆掉）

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

### 七、建议实施顺序与验收指标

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

### 附录：实测方法与原始数据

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



---

<a id="report-performance-review-0-3-27"></a>
## AI 健康 App 性能瓶颈全量分析（v0.3.27）

- **审查对象**：`health-ai-app` 全部业务代码（312 个 TS/TSX 文件，`src` 约 2.07 万行）
- **审查快照**：`53b65d3`（初始提交）→ `95cf99d`（HEAD），工作区干净
- **审查方式**：只读静态审查 + 双人独立校验；未运行 App、未执行 profiler、未修改任何代码
- **行号基准**：提交 `95cf99d`
- **结论**：未发现 critical / major 级瓶颈，确认 **9 项 minor 级可优化点**；现有索引、WAL、只读事务、心跳分流、快照签名去重、缩略图落盘等优化已覆盖主要路径

---

### 1. 结论总览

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

### 2. 性能关键路径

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

### 3. 详细发现

#### 3.1 冷启动首屏前执行无条件全表状态回填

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

#### 3.2 首页 30 秒心跳无条件读取完整快照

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

#### 3.3 多图详情同时挂载全部主图，缺少显式降采样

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

#### 3.4 上传路径对整串 base64 做多次拷贝与全文校验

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

#### 3.5 全历史 DISTINCT 日期查询重复执行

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

#### 3.6 长食谱详情一次性挂载整篇教程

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

#### 3.7 每次启动执行两次无条件的墓碑清理写事务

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

#### 3.8 WAL 已开启但未调整 synchronous，短写事务按默认 FULL 提交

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

#### 3.9 321 张食谱封面约 24MB 全量打入安装包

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

### 4. 已确认到位的优化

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

### 5. 优化路线图

#### P1：先做，收益明确、风险低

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

#### P2：按需做，属于局部优化

5. **上传路径减少整串拷贝**：去掉整串正则、避免 data URI 中间副本。
6. **长教程渐进渲染**：首屏渲染前 N 块，滚动追加。
7. **启动清理加 `EXISTS` 预检**：无墓碑时不开启写事务。
8. **封面压缩/拆包**：把 24MB 资源降到与展示尺寸匹配。

#### P3：需要产品决策

9. **`synchronous = NORMAL`**：属于持久性权衡，必须先确认"断电丢失最后一次提交"是否可接受。

---

### 6. 建议的验证方式

本次为静态审查，未做实测。后续如需量化收益，建议：

1. **启动耗时**：在 `useAppBoot` 的 `recoverOnStartup` 前后打点（`Date.now()` + `logger.info`），对比优化前后的 P50/P90。
2. **首页心跳开销**：在 `loadLocalSnapshot` 外套计时，或在开发构建里用 `scripts/perf/frame-probe.mjs` 采集帧时间。
3. **详情页内存**：Android 上用 `adb shell dumpsys meminfo <pkg>` 对比打开多图详情前后的 PSS；iOS 用 Instruments Allocations。
4. **数据库写入**：用 `EXPLAIN QUERY PLAN` 确认全表 UPDATE 的扫描计划；用 Perfetto 观察 SQLite 线程与 fsync。
5. **包体积**：对比 `eas build` 产物的 APK 大小与 `assets/recipes` 压缩前后的差异。

---

### 7. 局限

- 未运行 App、未执行 `scripts/perf/frame-probe.mjs` 或任何 profiler，没有帧率、内存或耗时实测数据。
- 数据库规模量级引用代码注释中的 400 餐 / 1200 任务；实际耗时随用户历史数据变化。
- 图片解码是否按视图尺寸自动降采样取决于 React Native 与平台实现，验证者存在分歧，相关结论已按条件限定。
- `synchronous` 调整属于耐久性取舍，报告只提出可评估项，不代表已确认应修改。
- 未修改任何代码；所有行号对应审查快照 `95cf99d`。


---

<a id="report-性能瓶颈实测分析-2026-11-14"></a>
## 轻食记（health-ai-app）性能瓶颈实测分析

> 分析对象：`health-ai-app`（React Native 0.88 / Expo SDK 58 / Hermes，版本 0.3.27）
> 分析方式：读源码 + 在本机用项目自身的 schema、仓储代码与发布 APK 做实测，不引用任何既有文档或报告
> 代码未做任何修改。所有数字均标注【实测】或【推算】，并给出推算依据。

| 元信息 | 值 |
|---|---|
| 报告日期 | 2026-11-14 |
| 代码版本 | 0.3.27 / androidVersionCode 43 |
| 分析范围 | `health-ai-app/src`（183 个 TS/TSX，20737 行）+ `App.tsx` + `metro.config.js` + `assets` + 发布 APK |
| 分析性质 | 只读。未改动任何业务代码 |
| 结论等级 | 5 项 P0/P1 瓶颈已定位到文件行号；3 项常见怀疑项经实测排除 |

### 目录

- [0. 结论摘要](#0-结论摘要)
- [1. 测量口径](#1-测量口径先说清楚数字怎么来的)
- [2. 实测数据](#2-实测数据)
  - [2.1 数据库](#21-数据库400--2000--8000-餐)
  - [2.2 启动期静态 import 图](#22-启动期的静态-import-图运行期真的会-require-的边已排除-import-type)
  - [2.3 食谱数据与解析（排除项）](#23-食谱数据与解析排除项)
  - [2.4 包体与资源](#24-包体与资源)
- [3. 瓶颈逐条分析](#3-瓶颈逐条分析)
  - [3.1 详情页主图当缩略图（P0）](#31p0详情页把-2048px-主图当-64dp-缩略图用)
  - [3.2 数字滚动逐帧 setState（P0）](#32p0数字滚动动画逐帧-setstate)
  - [3.3 AI 打字机 33fps（P1）](#33p1ai-回复打字机33-fps-的-setstate--每帧-scrolltoend)
  - [3.4 食谱包体与首开（P1）](#34p1食谱包体与首开)
  - [3.5 写路径串行 + FULL 同步（P1）](#35p1写路径单连接串行--synchronousfull)
  - [3.6 冷启动全表修复（P2）](#36p2冷启动的全表修复与全表扫描)
  - [3.7 其他可优化点（P2）](#37p2其他可优化点收益较小列全备查)
- [4. 优先级路线图](#4-优先级路线图)
- [5. 建议补齐的性能基线](#5-建议补齐的性能基线当前项目缺这块)
- [6. 一页纸结论](#6-一页纸结论)
- [附录 A：如何复现本次测量](#附录-a如何复现本次测量)
- [附录 B：未纳入本次分析的部分](#附录-b未纳入本次分析的部分)

---

### 0. 结论摘要

数据库层**不是**瓶颈——实测所有高频查询都在亚毫秒级，索引齐备，几处曾经的慢查询已经被优化掉了。
真正的性能开销集中在五个地方，按影响排序：

| # | 瓶颈 | 性质 | 影响面 | 证据强度 |
|---|---|---|---|---|
| 1 | 详情页把 2048px 主图当 64dp 缩略图用，一餐多图时位图内存放大 5–6 倍 | 内存 / OOM | 每次打开多图餐食 | 代码可证 + 位图算术 |
| 2 | 数字滚动动画逐帧 `setState`，首页一次进 5 个实例 | 主线程 CPU / 掉帧 | 每次首页首屏 | 代码可证 |
| 3 | AI 回复打字机 33fps `setState` + 每帧 `scrollToEnd` | 主线程 CPU / 掉帧 | 每次 AI 答题 | 代码可证 |
| 4 | 食谱包体：584KB 数据 + 321 张 24MB 封面，首开食谱页一次性求值 | 首开延迟 / 包体 | 首次进食谱页 | 部分实测 |
| 5 | 单连接串行 + `synchronous=FULL`：每次识别 ≥4 个 fsync 写事务，排在 UI 读之后 | 写延迟 / 读阻塞 | 识别期间全局 UI | 部分实测 |

同时**排除**了三个常见的怀疑项，实测证明它们不是问题，不需要动：

- 食谱正文的 `structureRecipe` 正则解析：0.05 ms/道，全量 321 道解析出 2578 条用料 / 2877 个步骤，不是空跑。
- `filterRecipes` 搜索：0.003–0.017 ms/次，每次按键都跑也无关痛痒。
- `loadDashboard` / `countFailedRecognition` / 心跳查询：0.01–0.8 ms，8000 餐规模下依然稳定。

---

### 1. 测量口径（先说清楚数字怎么来的）

| 项 | 环境 | 说明 |
|---|---|---|
| 数据库 | macOS + Node 22 `node:sqlite`（SQLite 3.x，WAL） | 直接调用项目真实的 `migrate` / `mealRepository` / `dashboardRepository`，不是手写 SQL 复刻 |
| 数据集 | 合成：1–3 餐/天，跨 3 年，`400 / 2000 / 8000` 餐，每餐 4 条食物行，15% 失败终态、8% 排队 | 只读扫描，不影响项目 |
| 纯 JS | 同一台机器上的 Node 22（V8） | 与 Hermes 有差异，用于**相对比较**与数量级判断 |
| 包体 | 实际解包 `artifacts/轻食记-0.3.27-vc43-release-arm64.apk` | 读 `assets/index.android.bundle` |

**重要偏差**：Android 中低端机的 CPU 约为本机的 1/3–1/6，eMMC 的 fsync 比 APFS 慢一到两个数量级。
所以下文凡是写【实测】的绝对毫秒数，在真机上应当按 **3–10 倍** 放大来读；结论依赖的是**相对关系与线性增长率**，不是绝对值。

---

### 2. 实测数据

#### 2.1 数据库（400 / 2000 / 8000 餐）

| 查询 | 400 餐 | 2000 餐 | 8000 餐 | 判定 |
|---|---|---|---|---|
| `loadDashboard(今天)` | 0.17 ms | 0.16 ms | 0.37 ms | 与历史总量无关，只与当天餐数相关 |
| `loadDashboard(单日 31 餐)` | 0.79 ms | — | — | 热日也可接受 |
| `findMealRecord`（单条详情） | 0.09 ms | 0.17 ms | — | 走主键 |
| `countFailedRecognition` | 0.04 ms | 0.12 ms | 0.68 ms | 随任务总量线性增长，但基数极小 |
| `countPendingRecognition` / `hasRunnableJobs` / `inFlightJobSignature` | 0.01–0.05 ms | 同 | 同 | 走索引，可忽略 |
| `listRecordDates`（全历史 DISTINCT） | 0.04 ms | 0.20 ms | — | 可忽略 |
| `recoverInterruptedJobs(sweepAll=true)` | 0.18 ms | 0.63 ms | **2.43 ms** | 每次冷启动跑一次，见 3.6 |
| `listActiveMeals(50)`（仅内部版） | 1.11 ms | 3.69 ms | **13.64 ms** | 唯一明显随历史膨胀的查询，但不在用户路径 |
| 首次建库 + 11 个迁移 | 3.0 ms | — | — | 只有首次安装付这个钱 |
| 二次启动迁移检查 | 0.3 ms | — | — | 可忽略 |
| 一次「拍照保存」事务（4 条写） | 0.17 ms | — | — | 可忽略 |

`EXPLAIN QUERY PLAN` 抽查 `countFailedRecognition`：`SEARCH j USING INDEX idx_ai_jobs_state_locked`、`SEARCH latest USING INDEX idx_ai_jobs_meal_created`、`SEARCH f USING COVERING INDEX idx_food_items_meal` —— 全部命中索引，没有全表扫描。
迁移 7 与迁移 8 的注释里记录过的优化（`officialPhoto()` 的 28.8ms → 15.9ms）在当前版本上确实是生效的。

**结论：数据访问层不需要优化。** 唯一值得动的是写路径的持久化策略（3.5）与启动时的全表修复（3.6）。

#### 2.2 启动期的静态 import 图（运行期真的会 require 的边，已排除 `import type`）

```
首屏会真正求值的项目内模块: 182 个 / 源码 1497 KB
其中食谱相关: 14 个 / 715 KB（占 47.8%）
最大的单个文件: src/domain/recipes/recipeData.generated.ts = 584 KB
```

`metro.config.js` 里已经开了 `inlineRequires: true`（第 7–10 行，注释也写明了动机），
所以这 584 KB **不在冷启动时求值**，而是推迟到第一次进食谱页 / 第一次问 AI 时才解析。
这是正确的做法，问题只剩「推迟之后那次仍然是一次性的大开销」和「包体/资源仍然在」。

#### 2.3 食谱数据与解析（排除项）

| 项 | 实测 |
|---|---|
| `recipeData.generated.ts` 模块求值（584 KB / 321 道） | 37–46 ms（V8） |
| `structureRecipe` 单道平均 | 0.05 ms |
| `structureRecipe` 最长教程（4 KB「基础牛奶面包」） | 0.10 ms |
| 全量 321 道解析产物 | 2578 条用料 / 2877 个步骤（平均 8.0 / 9.0） |
| `filterRecipes` 空查询 / 单字 / 三字 | 0.003 / 0.017 / 0.016 ms |

即：**打开一道菜的解析成本可以忽略**，`useMemo(..., [recipe])` 也已经做了。真正的成本是模块求值那一下。

#### 2.4 包体与资源

| 项 | 值 |
|---|---|
| `assets/index.android.bundle`（Hermes 字节码） | 2.8 MB |
| `assets/recipes/` 封面 | 24 MB，321 张 `.webp`，全部 720×720，均 76 KB，最大 106 KB |
| APK 总量 | 58 MB（arm64，单架构） |

封面 720×720 用于 2 列网格里约 145 dp（@3x ≈ 435 px）的显示区，**1.65 倍过采样**。
每张解码后 `720×720×4B ≈ 2.0 MB`，`windowSize={5}` 在 2 列网格上大约保留 30–40 张 → **60–80 MB 位图**。

---

### 3. 瓶颈逐条分析

#### 3.1【P0】详情页把 2048px 主图当 64dp 缩略图用

**现象**
`MealRoute` 把每张照片的**主图路径**交给详情页：

```tsx
// src/app/screens/MealRoute.tsx:101
photos={d?.photos.map(p => ({ id: p.id, uri: deps.files.toUri(p.relative_path), available: p.status === 'local_saved' }))}
```

而 `MealResultScreen` 用同一个 `uri` 同时喂给三处：

```tsx
// src/features/recipes/../../features/meals/MealResultScreen.tsx:526-557  PhotoPager：一次渲染全部照片
photos.map(photo => <Image source={{ uri: photo.uri }} resizeMode="cover" style={StyleSheet.absoluteFill} .../>)

// src/features/meals/MealResultScreen.tsx:296-301  底部缩略图条，容器 64×64
<Pressable style={{ width: 64, height: 64, ... }}>
  <Image source={{ uri: photo.uri }} resizeMode="cover" style={StyleSheet.absoluteFill} />
```

**为什么是问题**
落盘主图长边 2048（`photoStore.ts:33 STORED_MAX_EDGE_PX`），典型 2048×1536。
按 4 B/px 计：**12.6 MB / 张**。而项目其实**已经生成并保存了 320px 缩略图**
（`THUMB_MAX_EDGE_PX = 320`，路径由 `thumbRelativePath()` 给出，首页和饮食页都在用）。

一餐最多 5 张照片（`photoCount >= 5` 才禁用「添加照片」）。最坏情况：
分页器 5 张 + 缩略图条 5 张 = **10 次 2048px 解码 ≈ 126 MB 位图**，只为了显示 1 张大图和 5 个 64 dp 小方块。

平台差异要说清楚：Android(Fresco) 在 `resizeMethod` 为 auto/resize 时可能在**解码期**下采样，
位图未必真的有这么峰值；但 iOS 会先解全图再缩放，峰值就是全图。当前代码没有显式设置 `resizeMethod`，
行为依赖平台默认值——这本身就是个隐患。

**优化建议**
1. 缩略图条与「待确认新增/局部纠正」的小图，一律用 `thumbRelativePath(p.relative_path)`（已有函数、已有文件，不需要新增磁盘成本）。
2. 分页器与查看大图保留主图，但显式加 `resizeMethod="resize"`，让 Android 在解码期下采样。
3. 主图边长 2048 是给「查看完整照片」用的；如果详情页正文图最大只到 ~370 dp（@3x ≈ 1110 px），
   可以再存一档 1280 的「展示图」，把正文图换成它，主图只在全屏查看时加载。
4. 如果继续坚持单档存储，至少把 `PhotoPager` 改成只渲染当前 ±1 张（其余用占位），避免 5 张大图同时驻留。

**预期收益**：多图餐食的位图峰值从 ~50–126 MB 降到 ~15–25 MB；低端机上「打开带 3 张照片的记录」崩溃/白屏的主要来源可以消除。
**验证方式**：`adb shell dumpsys meminfo <pkg>` 看 `Graphics`/`Native Heap`，改动前后对比同一餐食。

---

#### 3.2【P0】数字滚动动画逐帧 `setState`

**现象**

```tsx
// src/ui/qingshi/Texture.tsx:12-30
const listener = progress.addListener(({ value: fraction }) => {
  current = start + (value - start) * fraction;
  setDisplay(current);                    // 每帧一次 setState
});
const animation = Animated.timing(progress, { toValue: 1, duration: 600, useNativeDriver: false });
```

首页同时有 5 个 `NumberText`（剩余热量 1 个 + 四张小卡各 1 个，`MoonlightHome.tsx:65/80/94`），
餐食详情页有 4 个（热量 + 三项营养素，`MealResultScreen.tsx:318/328`）。

**量级**：JS 驱动的 `Animated` 走 `requestAnimationFrame`，600 ms ≈ 36 帧。
5 个实例同时跑 → **约 180 次 `setState` / 600 ms**，每次还伴随 `toFixed()` 字符串分配与一次 Text 重渲染。
这个窗口正好压在「快照到达 → 卡片首次绘制 + `FadeIn` 位移动画」上，是首屏掉帧的直接原因。

**优化建议**（按性价比排序）
1. 只让**一个**数字（剩余热量）滚动，其余 4 个直接显示终值。信息层级上本来也只有它值得动。
2. 若要保留全部滚动，把帧率降到 20–24 fps：在 listener 里做节流（`if (fraction - last < 0.05) return;`），
   视觉上几无差别，`setState` 次数降到 1/3。
3. 把 `toFixed` 提到 listener 外，只在文本真正变化时格式化（四舍五入后相同就跳过 `setState`）。
4. 长期方案：这类数字滚动用 Reanimated 的 `useDerivedValue` + `ReText`（在 UI 线程跑），
   或干脆不做滚动、只做一次 120 ms 的淡入。

**预期收益**：首屏 600 ms 内的 JS 提交次数下降 60–80%，滚动/resize 期间与首屏动画不再争主线程。
**验证方式**：Perfetto / `npx react-native profile-hermes` 抓首屏，看 JS thread 的 `ReactCommit` 密度。

---

#### 3.3【P1】AI 回复打字机：33 fps 的 `setState` + 每帧 `scrollToEnd`

```tsx
// src/features/recipes/RecipeAssistantDock.tsx:29-35
useEffect(() => {
  if (count >= text.length) return;
  const timer = setTimeout(() => setCount(n => Math.min(text.length, n + 2)), 30);  // 2 字 / 30ms = 66 字/秒
  return () => clearTimeout(timer);
}, [count, text.length]);
return <><Text ...>{text.slice(0, count)}</Text>...
```

400 字的回答 → 200 次 `setState` / 6 秒。每次都会：
1. `text.slice()` 分配新字符串；
2. 重渲染整个消息块（含 `picks` 推荐卡的条件判断）；
3. 触发 `onContentSizeChange` → `scroll.current?.scrollToEnd()`（第 123 行）→ 一次布局+滚动。

**优化建议**
1. 打字机改成按「块」推进：以标点/换行为界，一次出一句（约 10–30 字），`setState` 次数降到 1/10。
2. 或者保留逐字，但用 `setInterval` 40–50 ms 一次出 4–6 字，并把 `scrollToEnd` 用 `requestAnimationFrame` 合并到一帧一次。
3. `onContentSizeChange` 里加 `if (sending) return;` 之类的守卫，避免流式期间每次尺寸变化都滚动。
4. 内容 ≤ 80 字时直接整段显示，不做打字机。

**预期收益**：AI 答题期间主线程占用下降一个数量级，低端机不再出现「字一个一个蹦、页面拖不动」。

---

#### 3.4【P1】食谱包体与首开

**现状**
- 584 KB 的 `recipeData.generated.ts`（321 道菜的完整 Markdown 教程，正文合计 204 KB）
- 321 条 `require()` 的封面（`recipeCovers.generated.ts`），24 MB
- `inlineRequires` 已把求值推迟到首次使用，但**首次进食谱页那一下仍然是一次性成本**：模块求值 37–46 ms（V8），
  真机按 3–6 倍估 **100–250 ms** 的主线程阻塞；同期还要 `require` 321 个资源句柄。
- `FlatList` 只设了 `windowSize={5}`，没有 `initialNumToRender` / `maxToRenderPerBatch` / `updateCellsBatchingPeriod`，
  `key={columns}` 会在屏幕宽度跨过 560/840 时整表重建。

**优化建议**
1. **数据拆包**：把 `tutorial`（正文，204 KB）从列表数据里剥离，只保留 `id/name/category/difficulty/ingredients/alcoholic`
   给列表与搜索用；正文改成按 id 分片的动态 `import()`（或一个 `Record<id, () => import(...)>` 的惰性表）。
   列表首开的模块体积从 584 KB 降到约 60–80 KB。
2. **封面降档**：列表卡显示区 145 dp（@3x 435 px），把封面从 720 降到 480 方图，24 MB → 约 10–11 MB；
   解包体与位图内存同时下降。若要保留 720 给详情页，就生成两档（列表 480 / 详情 720）。
3. **列表参数**：`initialNumToRender={6}`、`maxToRenderPerBatch={6}`、`updateCellsBatchingPeriod={50}`、
   `removeClippedSubviews`（Android），并把 `key={columns}` 换成 `numColumns` 变化时的显式 `scrollToOffset` 处理。
4. 已经有全量解析的 `structureRecipe`，可以在**详情页首次打开时**才 `import()` 解析器与 `overrides`（16 KB），
   列表页不需要它们。

**预期收益**：首次进食谱页的主线程阻塞从 ~150 ms 降到 ~30 ms；APK 体积下降 12–14 MB；滚动时位图驻留减半。

---

#### 3.5【P1】写路径：单连接串行 + `synchronous=FULL`

**现状**

```ts
// src/infrastructure/persistence/migrations.ts:244-248
export async function applyPragmas(db: SqlDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await db.execAsync('PRAGMA foreign_keys = ON;');
  await db.execAsync('PRAGMA secure_delete = ON;');
}   // 没有设置 synchronous
```

实测生效值：`journal_mode=wal`、**`synchronous=2 (FULL)`**、`cache_size=-2000`（2 MB）、`secure_delete=1`。

所有 SQL 又都排在**一条** JS Promise 链上（`sqlDatabase.ts:37-72`），读也要排队：

```ts
const serial = <T>(fn: () => Promise<T>): Promise<T> => { const p = chain.then(fn); chain = p.then(...); return p; };
```

一次识别至少产生 **4 个独立写事务**：`claimNextJob` → `reserveRequest` → `startReservedMealRequest` → `completeJob`
（`jobRunner.ts:198/311/326/421`）。每个事务在 WAL + FULL 下都要 fsync 一次 WAL。

**实测**：同一台机器上 300 个独立写事务，`synchronous=FULL` 11.2 ms，`NORMAL` 3.1 ms —— **3.6 倍**。
这是 APFS 上的下限；Android eMMC 的 fsync 通常在 0.5–3 ms/次，差距会拉大到 10–30 倍。

**影响链条**：识别期间 → 每 2 秒的心跳 / 每次 `refreshRecords` 的读查询，都要排在这些 fsync 之后；
用户看到的「点开详情转圈半秒」很可能就是排在写事务后面等。

**优化建议**
1. **`PRAGMA synchronous = NORMAL`**（WAL 下的标准配置）。代价是 OS 级崩溃/断电可能丢掉最后几个已提交事务；
   应用崩溃、进程被杀**不会**丢数据。对一个本机健康日记，这个权衡通常值得。
   如果出于合规必须 FULL，就退而求其次：把 `startReservedMealRequest` 与 `reserveRequest` 合并成一个事务，
   把 `claimNextJob` 后的 `syncMealStatusFromJobs` 延后到 `completeJob` 里一起做 —— 单任务从 4 次 fsync 降到 2 次。
2. `cache_size` 从 2 MB 提到 8–16 MB（`PRAGMA cache_size = -8000`）。库文件只有几 MB，命中率会明显上升。
3. `secure_delete=ON` 是隐私选择（删除即覆写），保留；但它会让「批量删除 N 条」变成 N 次覆写，
   `deleteMeals` 逐条开事务时尤其明显 —— 可以考虑批量删除时临时 `PRAGMA secure_delete=OFF`，删完再打开并做一次 `VACUUM`（或保持现状，只是知情）。
4. 读写分连接：`expo-sqlite` 支持多连接，给 UI 的**只读**事务开第二条连接，识别期间的写入就不会顶住首页心跳的读。
   这是结构性改动，收益最大但需要过一遍「同一时刻只有一条写连接」的约束。

**验证方式**：`PRAGMA synchronous` 改动前后，用 `adb shell` + `EXPLAIN` 计时脚本跑同一批写操作；同时看识别 10 张照片的总耗时。

---

#### 3.6【P2】冷启动的全表修复与全表扫描

两处在首屏之前同步执行，成本随历史线性增长：

```ts
// src/application/keyAndMaintenance.ts:98-101  → useAppBoot.ts:31 首屏前 await
return isQueueRunActive() ? 0 : recoverInterruptedJobs(deps.db, deps.now(), COLD_START_LEASE_MS, true /* sweepAllMeals */);
```

`sweepAllMeals=true` 会对**全部** `meals` 跑一条 UPDATE，`SET` 与两个 `WHERE` 里三次复用同一段
`mirrored` 子查询（`mealStatusSync.ts:21-35`）。实测 0.18 → 0.63 → **2.43 ms**（400/2000/8000 餐）。

```ts
// src/application/startupQueries.ts:22  → 首屏前 await
await acceptAllPendingAppends(deps.db, deps.now())
// appendPhotoRepository.ts:56-63：对全部 completed 的 append 任务做 LIKE + json_extract 全表扫
```

**优化建议**
1. 全表状态修复改成「只在迁移版本变化后的第一次启动」执行（把 `schema_migrations` 的版本号记进 `app_settings`），
   而不是每次冷启动都跑。正常升级路径一年也就几次。
2. `acceptAllPendingAppends` 加一个 `WHERE created_at > last_checked` 的时间窗，或改用一张待确认索引表；
   绝大多数启动它一行都匹配不到，却扫了全表。
3. 两者都可以移到 `deferredStartupMaintenance` 里（首屏之后），只要保证「队列依赖的那部分」仍在首屏前 ——
   实际上 `acceptAllPendingAppends` 只影响「待确认新增食物」的展示，可以延后。

**预期收益**：8000 餐规模下首屏前少约 3–5 ms（真机 15–40 ms），并且不再随历史增长。

---

#### 3.7【P2】其他可优化点（收益较小，列全备查）

| 位置 | 问题 | 建议 |
|---|---|---|
| `expoFileOps.ts:75-79` | `sha256()` 用 `resolve(path).bytes()` 把整份文件读进 JS 再摘要（落盘主图约 0.7–1 MB） | 已在压缩后调用，峰值可接受；若要让出内存，可改流式摘要（`expo-crypto` 无流式接口，需原生或延后） |
| `photoStore.ts:97-124` | 保存链路串行：copy → 解码+编码 2048 → 解码+编码 320 → sha256 → 写库，`renderJpeg` 两次 | ① sha256 与压缩并行（在 `tmp` 源文件上先算）；② 缩略图从**原图**直接生成 320，不必先产出 2048 再解码一次（省一次 12 MB 解码）；③ UI 上「正在保存照片」的阶段提示已经有了，注意别让它超过 1.5 s |
| `jobRunner.ts:167-199` | 每个任务前后各一次 `isOnline()` + `keyMatches()`（3 次 Keystore 解密）+ `checkConfiguration()` | 一轮运行内缓存 Key 实例与在线状态，只在任务失败/网络错误后失效；单任务省 15–40 ms 原生调用 |
| `mealDetail.ts:51-60` | 打开详情并发 9 次读（含 `verifiedKeyInstance()` 的 3 次 Keystore 解密），但单连接下实际串行 | 合并成 1–2 个事务批次；Keystore 结果按生命周期缓存 |
| `useLocalSnapshot.ts:35/41` | 每次快照都对整个 `DashboardData` / `PlanningState` 做 `JSON.stringify` 比指纹 | 数据量小（单日 ≤ 10 KB），实测 < 0.01 ms，可不动；若日后加字段再换成版本号/哈希 |
| `App.tsx:96` | `fontScale` 在依赖里，字体缩放变化会触发整份快照重读 | 保留（罕见事件），但可以只在 `route.name === 'home'` 且 `fontScale` 变化时重排布局而不读库 |
| `AppContent` | 单个组件持有 navigation / snapshot / records / detail / queue / photo / recipes 七组状态，任一变化都重渲染 `AppRouter` + 4 个 overlay | 拆分 Provider 或对 `AppRouter`/`RootTabs`/overlay 加 `React.memo`；现状因为各屏都有内部 state 与 `useMemo`，代价不算大，属「结构债」 |
| `RecipesScreen.tsx:193` | 无 `initialNumToRender` / `maxToRenderPerBatch`，`key={columns}` 断点变化整表重建 | 见 3.4 |
| `MealResultScreen.tsx` | 591 行单组件，每次任何 state 变化都重建 40+ 内联 style 对象与全部子树 | 抽子组件 + `React.memo`（`Ingredients`/`Steps` 那种粒度）；当前餐食食物条数少（< 10），优先级低 |
| `AiOrb.tsx:81-146` | 每次表情切换 `setFace` → 重渲染两层 `<Svg>`，每 1.6–6 秒一次；`Animated.multiply` 节点在重渲染时重建 | 表情切换只改 `Path.d` 一个属性；把 `Animated.multiply`/`interpolate` 用 `useMemo` 固定。首页常驻，长期有收益 |

---

### 4. 优先级路线图

**P0（本周内，改动小、收益确定）**
1. 详情页缩略图条 / 待确认小图改用 `thumbRelativePath()`；分页器与全屏图显式 `resizeMethod="resize"`。
2. 首页 `NumberText` 只保留 1 个滚动动画，其余直接显示终值；listener 里做 `toFixed` 去重。
3. `PRAGMA synchronous = NORMAL` + `cache_size = -8000`。

**P1（下个迭代）**
4. 打字机改按句推进 + 合并 `scrollToEnd`。
5. 食谱正文数据拆包（列表 60–80 KB）+ 封面降档到 480 + FlatList 批次参数。
6. 写路径事务合并（4 次 fsync → 2 次）；评估读写双连接。

**P2（技术债清理）**
7. 冷启动全表修复改为「迁移后一次」；`acceptAllPendingAppends` 加时间窗或后移。
8. 每轮识别缓存 Key/在线状态；详情页 9 次读合并。
9. `AppContent` 状态拆分 + 关键组件 `memo`；`AiOrb` 动画节点 `useMemo`。

---

### 5. 建议补齐的性能基线（当前项目缺这块）

代码里没有任何运行时性能度量，出问题只能靠用户投诉。建议补三条最小基线：

| 指标 | 采集方式 | 目标 |
|---|---|---|
| 冷启动到首屏可交互 | `performance.now()` 打点：`index.ts` → `useAppBoot` 的 `setReady(true)` | < 1.2 s（中端 Android） |
| 食谱页首开阻塞 | 首次 `RECIPE_DATA` 求值前后打点，写进 `logger.info` | < 80 ms |
| 保存一餐（点击→可识别） | `persistPhoto` 前后 + 事务耗时 | P95 < 1.5 s |
| 详情页位图峰值 | `dumpsys meminfo` 冒烟脚本 | < 60 MB |
| 识别期间主线程最长阻塞 | Perfetto trace / `Systrace` 采样 | < 50 ms |

这些打点都在已有的 `logger` 环形缓冲里，不涉及隐私字段，符合当前「只记事件名 + 白名单字段」的约定。

---

### 6. 一页纸结论

- **数据库没问题，不要动 SQL 和索引**：所有高频查询亚毫秒级，8000 餐规模下 `loadDashboard` 仍 < 0.4 ms。
- **最该改的是图片**：一餐多图时，2048px 主图被当成缩略图用，位图峰值可达上百 MB，
  而项目**已经**为每张照片生成了 320px 缩略图却没有在详情页用上。这是一行级别的改动。
- **其次是动画的 `setState`**：数字滚动 5 个实例逐帧重渲染、AI 打字机 33 fps，都在首屏/答题这些最敏感的时刻抢主线程。
- **包体是大头但不是首屏**：`inlineRequires` 已经把 584 KB 食谱推迟，剩下的是「首开食谱页」与 24 MB 封面。
- **写路径的 fsync 策略**（`synchronous=FULL`）是唯一影响全局响应性的数据库配置项，改成 `NORMAL` 是标准做法。

---

### 附录 A：如何复现本次测量

本次测量**不依赖真机**，前提是你接受「相对关系成立、绝对值需按 3–10 倍放大」。
所有脚本都是临时的（放在 `/tmp`），没有落进仓库；下面是可复现的最小步骤。

#### A.1 数据库查询基准（复用真实仓储代码）

关键点：不要在脚本里手写 SQL 复刻，直接 import 项目的仓储模块，用 `node:sqlite` 实现它的 `SqlExecutor` 接口。
这样测的就是线上真正跑的那条 SQL，也自动带上 `createSerializedDatabase` 的串行排队开销。

```js
// 1) 适配器：与 __tests__/helpers/nodeAdapters.ts 的 openNodeDb 同构
const raw = new DatabaseSync(dbPath);
const exec = {
  execAsync: async sql => { raw.exec(sql); },
  runAsync: async (sql, p = []) => ({ changes: Number(raw.prepare(sql).run(...p).changes) }),
  getFirstAsync: async (sql, p = []) => raw.prepare(sql).get(...p) ?? null,
  getAllAsync: async (sql, p = []) => raw.prepare(sql).all(...p),
};
const db = createSerializedDatabase(exec);

// 2) 建库：走项目自己的迁移
await migrate(db, NOW);

// 3) 播种：遵守 CHECK 约束与 food_items 的两个 BEFORE INSERT 触发器
//    （source_photo_id / source_job_id / candidate_index 必须指向同一餐的真实任务与照片，否则 RAISE(ABORT)）

// 4) 计时：每个查询跑 9 次取中位数，先跑一次预热
```

播种时最容易踩的两个坑：

- `food_items` 的 `food_source_insert` 触发器要求 `source_job_id` 对应的 `ai_jobs.photo_id` 等于 `source_photo_id`，
  且照片与餐食同属一条 `meal_id`；
- `meals.statistics_date` 必须按「每天 1–3 餐」分散。第一次我按 6 个日期轮转播种，
  2000 餐压出「单日 333 餐」的假热日，`loadDashboard` 直接飙到 36 ms，属于数据集错误而不是真实瓶颈。

测量项：`loadDashboard` / `loadDashboardMeal` / `findMealRecord` / `listActiveMeals` / `countFailedRecognition` /
`countPendingRecognition` / `hasRunnableJobs` / `inFlightJobSignature` / `listRecordDates` /
`loadDateFloorSources` / `loadPlanningState` / `countMeals` / `listReferencedPhotoPaths` /
`recoverInterruptedJobs(sweepAllMeals: true|false)` / `createMealWithPhotoAndJob`。

#### A.2 `EXPLAIN QUERY PLAN` 抽查

```js
raw.prepare('EXPLAIN QUERY PLAN ' + sql).all(...params).map(r => `${r.id}|${r.parent}|${r.detail}`);
```

判定标准：出现 `SCAN <table>` 就要警惕；`SEARCH ... USING INDEX` / `USING COVERING INDEX` 是期望结果。
本项目抽查的 `countFailedRecognition` 三处关联全部命中索引。

#### A.3 PRAGMA 写放大对比

```js
raw.exec('PRAGMA journal_mode=WAL');
raw.exec(`PRAGMA synchronous=${sync}`);   // FULL / NORMAL
raw.exec('PRAGMA secure_delete=ON');
// 300 次 BEGIN IMMEDIATE / INSERT / COMMIT
```

本机结果：FULL 11.2 ms、NORMAL 3.1 ms。**这个对比必须在目标机型上重跑一次**，
eMMC 的 fsync 开销比 APFS 高一到两个数量级，差距会明显放大。

#### A.4 纯 JS 模块成本

```bash
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
     --disable-warning=ExperimentalWarning probe.mjs
```

`probe.mjs` 里 `await import()` 项目里的 `.ts` 文件，Node 22 会做类型剥离。
测 `recipeData.generated.ts` 时注意：模块求值成本 ≈ 解析 584 KB 字面量 + 构造 321 个对象，
V8 与 Hermes 差异较大，只用来看「是不是瓶颈」，不要当绝对值。

**务必验证解析不是空跑**：我第一版担心 `structureRecipe` 提前 return 导致测了个空函数，
所以额外全量跑了一遍并统计产物（2578 条用料 / 2877 个步骤，平均 8.0 / 9.0），确认解析真实发生。

#### A.5 首屏 import 图

按值导入（排除 `import type` / `export type`，它们在编译期被擦除）从入口做 BFS，
统计「一定会被 require 的模块数」与源码体积。本次结果：182 个模块 / 1497 KB，其中食谱相关 715 KB（47.8%）。

要注意这**不等于**「首屏一定会求值」：`metro.config.js` 开了 `inlineRequires`，
模块工厂会注册但延迟求值。图里给的是**包体构成**，不是**冷启动 CPU**。

#### A.6 包体数据

```bash
unzip -o -q "artifacts/轻食记-0.3.27-vc43-release-arm64.apk" "assets/*"
ls -lh assets/index.android.bundle          # 2.8 MB Hermes 字节码
du -sh assets/recipes                       # 24 MB / 321 张 webp
sips -g pixelWidth -g pixelHeight assets/recipes/<id>.webp   # 720 × 720
```

---

### 附录 B：未纳入本次分析的部分

诚实说明边界，避免把结论当成覆盖了全部：

| 项 | 状态 | 原因 |
|---|---|---|
| 真机帧率 / 主线程阻塞 | ❌ 未测 | 需要真机 + Perfetto / Android Studio Profiler。本次所有「掉帧」判断由代码结构（逐帧 `setState`）与数量级推算得出 |
| 原生图片解码/编码耗时 | ❌ 未测 | 需要真机；`renderJpeg` 两次编解码的耗时只能给经验区间（0.6–1.5 s），不作为结论 |
| Keystore 解密耗时 | ❌ 未测 | 依赖设备安全硬件；按每次 5–20 ms 的经验值估算，用于说明「每任务 3 次」的量级 |
| Hermes 字节码的实际解析/求值成本 | ⚠️ 部分 | 自建 bundle 失败（见下），包体数据来自解包现有 APK；模块求值用 V8 数据外推 |
| 网络 / DeepSeek 端到端延迟 | ❌ 未测 | 依赖 API 侧；本次只审了客户端超时与中止逻辑（`client.ts`，无问题） |
| iOS 侧行为 | ⚠️ 推断 | 位图内存论证基于 iOS「先解全图再缩放」的已知行为，未在设备上验证 |
| `__tests__` 与 `scripts/` | 未审 | 不进入运行时路径 |
| 无障碍 / 大字体布局性能 | 未审 | 与性能弱相关，属可用性范畴 |

**一次失败的尝试**：我试过用 `npx expo export --platform android` 自建 bundle 做模块级归因（想知道 584 KB 食谱数据在
Hermes 字节码里占多少），但本机沙箱拒绝对 Metro 的 broker socket 建连：

```
Error: connect ECONNREFUSED .../broker.sock
```

所以包体结论停在「源码占比 39% + 解包 APK 总量 2.8 MB」这一层，没有做字节级的模块分摊。
在能联网的机器上重跑 `npx expo export --platform android --output-dir /tmp/exp` 即可补齐。

---

*报告完 · 2026-11-14 · 分析过程未修改任何业务代码*


---

<a id="report-round1a-health-scope-fix"></a>
## 轻食记 0.3.27 第 0 批 + 第 1A 批修复报告

日期：2026-11-14（Asia/Taipei）

最终状态：**FIXED（B-01 代码修复与自动化回归完成，真机验证待执行）**。

### 1. 当前基线与范围

- 工作仓库：`/Users/initial512/Desktop/AI健康APP`，应用目录：`health-ai-app`。
- 开始及完成时 Git HEAD：`95cf99d7b75d2e77ffa8e83d091681e63d7dba5b`，与指定审计基线一致。
- 实际版本来源：`health-ai-app/package.json:3` 的 `version=0.3.27`、`:4` 的 `androidVersionCode=43`。`app.config.cjs:15–16` 从此读取 Expo version 与 Android versionCode；本轮没有修改版本配置。
- 开始前执行了 `git status --short`、`git rev-parse HEAD`、`git log --oneline -10`、`git diff --check`，均退出 0，初始 diff 检查无输出。
- 初始工作区有 5 份未跟踪审计文档：`docs/reports/FULL_CODEBASE_AUDIT_0_3_27.md`、`PERFORMANCE_AUDIT_2026-11-14.md`、`PERFORMANCE_REVIEW_0_3_27.md`、`性能瓶颈实测分析-2026-11-14.md`，以及根目录的 `性能瓶颈分析与优化建议_v1.0.md`；全部保留。
- 仓库未找到题为《轻食记 0.3.27 五份审计综合复核与分批修复基线》的独立文件。本轮按用户提供的 B-01 契约执行，并交叉核对 `FULL_CODEBASE_AUDIT_0_3_27.md:227` 的 P1-02（同一问题）。不推断其他批次的范围。
- 重新识别后旧摄入比例可重置：**ACCEPTED_BY_PRODUCT**，本轮未修改。

### 2. B-01 是否仍存在与原始复现证据

修复前仍存在。先新增调用真实界面、保存用例及临时 SQLite 的失败测试，再改生产代码。

应用目录执行：

```sh
npm run test:ui -- --runTestsByPath __tests__/ui/health-profile.test.tsx
```

复现步骤：写入完整档案，分别取 `general / special / unsure / null` → 页面从 SQLite 加载 → 仅修改体重 70 → 71 kg → 切换到最后一步 → 点击当前保存按钮 → 再从 SQLite 读取。

修改生产代码前的结果：**3 failed, 5 passed, 8 total，退出码 1**。其中 4 项是原有测试，4 项是新增参数化复现；新增 general 通过，special、unsure、null 均失败。例如：

```text
Expected healthScope: "special"
Received healthScope: "general"
weightKg: 71
```

unsure、null 同样被写为 general。最初按“不生成目标”按钮查找也失败，页面实际已显示“保存并预览参考目标”；随后改为点击实际保存按钮，直接证实 SQLite 写错状态。原始本地输出保存在 `/tmp/round1a-red.log`、`/tmp/round1a-red-save.log`（临时日志，不作为永久依赖）。

### 3. 完整数据流与根因

| 数据流环节 | 检查结论 |
| --- | --- |
| SQLite → `healthRepository.readProfile` | 解析 input_json 并调用 assessHealth；general、special、unsure、null 不被转换。非法枚举或缺失字段按 corrupt 拒绝读取。 |
| `createHealthPlanning.read` → 页面加载 | 用例透传仓储值，没有写入或默认 general。 |
| `HealthProfileScreen.fill` → 表单初始化 | **丢失状态的位置**。原 `setInput({...data,healthScope:'general'})` 无条件覆盖加载值，首次建档的 null 也被覆盖。 |
| 用户修改 → `effectiveProfile` | 按原有解析规则修改数值字段，并保留输入中的其他字段；但接收到的 healthScope 已在 fill 被覆盖。 |
| 页面 save → `planning.save` → SQLite | 仓储只保存声明字段并评估；原先接收到 general，故将错误状态合法地保存。 |
| `assessHealth` → `prepareNutritionPlan` | 领域本来会阻止 special/unsure/null；原页面提前改成 general，导致适用性保护被绕过。 |

排查的候选原因为初始化覆盖、保存改写、读取丢失；实际源码与失败测试共同确认第一项。领域公式、保存用例、SQLite 事务本身无需修改。

### 4. 最小修复与文件行号

| 文件 | 最终行号 | 修改 |
| --- | --- | --- |
| `health-ai-app/src/features/health/HealthProfileScreen.tsx` | 53–55 | fill 改为复制原数据 `setInput({...data})`，不替用户声明普通成人适用性。 |
| `health-ai-app/src/features/health/ProfileWizardStep.tsx` | 104–110 | 最后一步沿用 ChoiceList 增加适用性单选：普通成人适用 / 有特殊情况 / 不确定；解释适用范围，不收集诊断信息，不预选。 |
| `health-ai-app/__tests__/ui/health-profile.test.tsx` | 43–46、65、113–182 | 正常建档先明确选择适用性；增加 11 项真实界面与临时 SQLite 回归。 |
| `health-ai-app/__tests__/profile-wizard.test.ts` | 95–124 | 删除要求强制 general 的错误源码断言；原测试名称“默认普通成人”改成“显式声明普通成人”，匹配它实际显式传值的 fixture。 |
| `docs/reports/ROUND1A_HEALTH_SCOPE_FIX.md` | 1 | 本报告。 |

原错误源码断言由真实行为断言替代：界面操作后检查 SQLite 保存值、重新打开的选择状态、目标请求拒绝及历史目标一致性；没有为新的初始化语法增加镜像断言。

### 5. 修复前后行为

| 情况 | 修复前 | 修复后 |
| --- | --- | --- |
| general 编辑 | 保持 general | 保持 general，既有预览及单独确认可用 |
| special / unsure 编辑 | 表单强制 general，保存时写回 | 原状态保留，只保存档案；领域拒绝目标预览 |
| null 编辑 | 表单强制 general | 不预选，可保存不完整档案；目标请求以 incomplete 拒绝 |
| 未知字符串 / 字段缺失 | 仓储按 corrupt 拒绝 | 沿用拒绝读取，不进入表单、不写回、不生成目标 |
| 首次建档 | 未声明即 general | 默认为 null；由用户明确单选，或先保存不完整档案 |
| 保存 / 预览后的已确认历史目标 | 原本有独立确认保护 | 继续保持，只有明确确认新目标才启用 |

热量、BMI、TDEE、营养素公式、方法版本、数值解析与历史目标校验均未修改。BMI 即时展示沿用既有行为。

### 6. 回归覆盖与真实结果

`health-profile.test.tsx` 最终共 **15 项**：原有 4 项（其中正常建档测试补上显式选择）加新增 11 项。全部包含在成功的完整 Jest 执行中。

| 要求场景 | 覆盖 |
| --- | --- |
| general / special / unsure / null 编辑保留 | 4 种状态 × 单改身高或体重，共 8 项参数化测试 |
| 修改体重 / 身高保存 | 校验 SQLite 全部 input 与原档案仅指定数值字段不同 |
| 旧档重新打开 | 上述 8 项卸载后重新挂载，再验证数值和适用性单选状态 |
| 不适用情况请求目标 | 上述 8 项中 special/unsure 断言 unsupported，null 断言 incomplete；无草稿生成 |
| 已确认历史目标 | 每项先确认一个目标，编辑及预览后 current 与 history 完整对象相等 |
| 首次建档未声明 | 新增 1 项：保存后 healthScope=null、eligibility=incomplete，current/draft=null |
| 正常成年人建档 | 原完整五步测试先断言 general 未预选、预览不可用，再主动选择，预览、确认、持久化成功 |
| 未知状态加载 | 新增 2 项：未知字符串、缺失字段；页面提示读取失败、无保存入口，目标请求 corrupt，SQLite 原始 JSON 不变且无计划 |
| 原有年龄、减脂与目标确认流程 | 保留原测试，并由完整 Node/Jest 套件验证 |

仅使用 `makeEnv()` 创建的临时目录、Node SQLite、内存密钥与 fakeFetch。新增有效档案编辑测试断言网络调用数为 0。未知状态 fixture 故意把 eligibility_status 写为 eligible，仍必须被输入校验阻止。

开发中有 4 项重新打开测试把体重显示误断言为字符串 `71`，实际既有格式为 `71.0`；已改成比较数值，未修改生产显示或数值逻辑。

### 7. 执行安全与所有项目检查

执行前核对 package scripts、测试适配器及审计脚本：类型/静态检查和扫描只读取项目；Node/Jest 使用临时 SQLite、测试文件及 Mock；涉及全局 fetch 的原隔离包测试已替换为抛错的假函数。Bundle 审计以离线 Expo export 输出到独立临时目录并自行清理，不运行 Gradle/EAS，不生成 APK，不接触设备数据库。未调用真实 DeepSeek。

以下均在应用目录真实执行，分别记录退出状态，没有用一个提前失败的串联命令代替剩余检查：

| 检查 | 命令 | 真实执行结果 |
| --- | --- | --- |
| TypeScript | `npm run typecheck` | PASS，退出 0 |
| ESLint | `npm run lint` | PASS，退出 0，无报错输出 |
| Node 测试 | `npm test` | PASS，退出 0；690 总计，688 通过，0 失败，2 跳过 |
| Jest | `npm run test:ui` | PASS，退出 0；35/35 套件，350/350 项通过，0 快照 |
| 架构审计 | `npm run audit` | PASS，退出 0；Features/Persistence 边界及 production replacements 通过 |
| 密钥扫描 | `npm run scan:secrets` | PASS，退出 0；扫描 420 个文件，未发现疑似真实 DeepSeek Key |
| Bundle 检查 | `npm run audit:bundle` | PASS，退出 0；生产 bundle 2,911,856 bytes，四个替换模块齐全、无诊断标记泄漏 |
| 差异空白检查 | `git diff --check` | PASS，开始与检查阶段均退出 0、无输出；交付前再次检查 |

Node 两个跳过项为既有 `P2-1 budget fixture`、`FIX2 replay fixture`，未计作通过，未改其跳过条件。检查日志位于 `/tmp/round1a-{typecheck,lint,test,test-ui,audit,scan-secrets,audit-bundle}.log`，本报告保存其结果。

另已按 React best practices 技能复核改动：复用现有 radio/radiogroup、selected/disabled 与布局样式；未增加 effect、网络请求、依赖或跨层引用。

执行过程附注：最初一次 Jest 命令误在仓库根目录运行，因无 package.json 退出 254，随后在应用目录执行并获得上述复现结果；一次编辑脚本因相对路径重复报 FileNotFoundError，未写入文件，已纠正。辅助进程列表查询受沙箱限制，未影响项目检查。以上没有作为 PASS 计数。

### 8. 历史数据兼容性与范围保护

- 不新增数据库迁移；沿用既有 JSON 字段、枚举、schema 及事务模型。
- general/special/unsure/null 历史档案保存值按原值加载；未知字符串或缺失字段沿用 corrupt 保护，不擅自归类。未知档案无法编辑是既有保护行为，本轮不新增自动修复。
- 对过去已被旧版本错误覆盖成 general 的档案，无法从现存值还原用户真实声明，本轮不猜测、不批量改写；用户可明确修改适用性。
- 保存档案不会主动重算或改写已确认目标；general 的新预览沿用既有显式保存入口，生效仍需另行确认。
- 未修改历史餐食、照片、DeepSeek/Key、任务队列、重新识别/摄入比例、追加照片、食谱、酒精过滤、Android 权限、APK 配置、动画、UI 风格、RAG 或云服务；没有新增 AI 费用窗口。
- 未运行 reset、clean、stash；未构建 APK、修改版本、提交 Git 或推送远程。

### 9. 仍需真机验证

自动化未替代 Android 真机验收；本轮没有构建或安装 APK。

1. 在测试设备用四种有效状态档案分别仅改身高、体重，保存、退出、重启后确认状态一致。
2. 检查最后一步在小屏、放大字体、读屏及滚动到底时三项声明和保存按钮可达、选中状态清楚。
3. 首次完整建档先不选择，再明确选普通成人，验证只有符合领域条件才可预览，单独确认后才启用。
4. special/unsure/null 不生成新目标；此前已确认目标继续保留，不因编辑悄然改变。

### 10. 最终状态与下一批条件

**B-01：FIXED。** 已完成修改前失败复现、最小修复及完整现有检查；真机事项如上披露。

**B-02：B-01 的代码及自动化前置条件已满足，但完整开工条件未确认。** 当前仓库未找到命名的分批基线，无法核实 B-02 的准确范围、依赖和验收定义；仍需按该基线确认后在后续任务启动。如后续发布门槛要求真机验收，应先完成第 9 节。本轮没有开始第 1B 批，也没有修改其他审计问题。


---

<a id="report-round1b-alcohol-filter-fix"></a>
## 轻食记 0.3.27 第 1B 批：酒精推荐过滤修复

日期：2026-11-14（Asia/Taipei）

最终状态：**FIXED**。B-02 指定场景完成修改前失败复现、最小修复与完整自动化验证；规则的语言边界见第 9 节。

### 1. 当前 Git 状态与版本

- 工作仓库：`/Users/initial512/Desktop/AI健康APP`，应用目录 `health-ai-app`。
- 开始及结束 Git HEAD：`95cf99d7b75d2e77ffa8e83d091681e63d7dba5b`。
- 实际版本：`health-ai-app/package.json:3–4` 为 **0.3.27 / versionCode 43**；`app.config.cjs:15–16` 从 package.json 读取，两份配置均未修改。
- 开始前执行 `git status --short`、`git rev-parse HEAD`、`git diff --check`，退出均为 0，差异空白检查无输出。
- 第 1A 批的 4 个代码/测试文件仍为未提交修改；其报告 `ROUND1A_HEALTH_SCOPE_FIX.md` 及原有 5 份审计文档仍未跟踪，全部保留。
- 本轮仅新增修改 `src/domain/recipes/recommendation.ts`、`__tests__/recipe-assistant.test.ts`（均在应用目录），以及本报告。未 reset、clean、stash、提交或推送。
- 第 1A 批源码确实保留原 healthScope，最后一步的适用性单选及回归测试均存在；本轮开始记录哈希，结束再次比对。
- 仓库仍未找到独立的《五份审计综合复核与分批修复基线》文件，本轮以用户明确提供的 B-02 范围和验收契约为准，没有启动其他批次。

### 2. 原 Bug 复现结果

B-02 修复前仍存在。先追加失败回归，再修改生产代码。在应用目录执行：

```sh
node --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON __tests__/recipe-assistant.test.ts
```

**修改生产代码前：15 项，8 通过、7 失败、0 跳过，退出码 1。** 8 项为原有测试，7 项为新增复现。

- 模型固定返回“长岛冰茶、金汤力、柠檬水”。输入“不要酒”“推荐无酒精饮料”“我不喝酒”“不想喝酒”“不要酒，推荐无酒精饮料”，期望仅保留柠檬水，实际两款酒精饮品也被保留。
- 输入“不想喝长岛冰茶”，期望仅保留柠檬水，实际长岛冰茶被点名分支放行。
- Mock 集成第一轮“推荐一款鸡尾酒”成功；第二轮“算了，我不想喝酒，推荐其他饮料”，模型仍返回长岛冰茶。原实现保留该酒精候选，预期应为空结果。

失败日志：`/tmp/round1b-red.log`。上述结果来自真实本地解析器和用例执行，未调用真实 DeepSeek。

### 3. 根因与数据流

排查候选为否定漏判、点名绕过否定、历史许可继承；三者均由失败测试及源码证实。

1. `mentionsAlcohol` 原实现对整个 questions 数组做 `some`，去除部分烹饪用酒词后，只要有“酒 / cocktail / 微醺 / 小酌”就授予许可。因此“不要酒”与“想喝酒”效果相同。
2. `alcoholAllowed` 原点名分支直接检查名称子串，不辨别“不想喝长岛冰茶”中的否定。
3. `askRecipeAssistant` 将历史用户问句与当前问句依次传入解析器；原 `some` 不区分先后，旧轮允许意图会继续放行。请求体只携带最近 6 轮成功对话，原本地判断却读取所有传入历史；修复后历史数量不再影响酒类许可。
4. 模型结果先通过 `recipeById` 本地目录白名单、理由/重复检查及酒类过滤，才成为展示的 picks。候选全被拒绝后原本已有 `NO_RELIABLE_RESULT` 固定空结果，无需修改该机制。

酒精标记来自目录的 `Recipe.alcoholic`：当前 321 道目录中有 10 道已标记酒精饮品，原数据与标记均未改动。料酒菜仍以原有非酒精饮品标记处理，未按名称是否含“酒”进行一刀切排除。

### 4. 修改文件与行号

| 文件 | 最终行号 | 修改 |
| --- | --- | --- |
| `health-ai-app/src/domain/recipes/recommendation.ts` | 20–27 | 只取 questions 最后一项（当前输入），按标点分句；保留原烹饪用酒词排除，增加否定/禁忌/不确定信号及明确请求判定。 |
| 同上 | 29–44 | 否定约束先于通用许可和点名许可；没有明确请求时不继承旧轮许可；非酒精食谱直接沿用后续原校验。 |
| `health-ai-app/__tests__/recipe-assistant.test.ts` | 177–243 | 追加 25 项回归，原有 8 项测试断言全部保留。 |
| `docs/reports/ROUND1B_ALCOHOL_FILTER_FIX.md` | 1 | 本报告。 |

仅改一个生产文件，不改 application 用例、请求体、提示词、持久化、UI 或食谱数据。纯函数接口保持不变：调用方已经将当前问句放在数组最后。

烹饪词排除仅用于通用酒类意图判断；点名使用原分句，确保目录中“酒酿醪糟”等饮品仍可被主动点名，也能被否定点名过滤。

### 5. 修复前后行为

| 输入/场景 | 修复前 | 修复后 |
| --- | --- | --- |
| 不要酒 / 我不喝酒 / 不想喝酒 / 推荐无酒精饮料 | 关键词触发酒类许可 | 已标记酒精候选被拒绝 |
| 不想喝长岛冰茶 | 点名触发许可 | 该饮品被拒绝 |
| 旧轮要酒、当前不要酒 | 旧轮允许继续生效 | 当前否定生效 |
| 旧轮要酒、当前“换个饮品” | 沿用旧许可 | 当前缺少明确许可，保守过滤酒类 |
| 当前明确请求鸡尾酒 / 酒精饮料 / 调酒 / 小酌 | 允许 | 保留允许能力 |
| 当前主动点名 mojito 或目录饮品怎么做 | 允许 | 保留允许能力 |
| 做菜可以用料酒吗 | 不作为喝酒请求 | 保持不授予酒类许可，普通菜可保留 |
| 普通推荐 / 非酒精菜品 | 原白名单和校验 | 保持原行为 |
| 未知 ID / 全部候选被拒绝 | 丢弃 / 返回固定空结果 | 保持机制，不重新放行、不补发请求 |

历史仍完整按原最近 6 轮策略传给模型；普通食谱多轮问答、授权记录、一次发送一次请求均保持原样。酒类模糊追问需要本轮明确说明想要酒类，这是本轮保守过滤策略的实际行为变化。

### 6. 否定及多轮回归测试

相关测试最终 **33/33 通过，0 失败、0 跳过，退出码 0**；先完成相关测试，再执行完整检查。

- 6 项否定场景：四种指定否定、“不要酒，推荐无酒精饮料”、否定点名长岛冰茶。
- 1 项真实用例 + 临时 SQLite + fakeFetch 两轮集成：先允许鸡尾酒，再拒绝酒精；模型仍回酒精候选，结果为空。检查历史仍发送、当前消息在最后、两轮恰好两次 Mock 请求和两条记录，无补偿请求。
- 6 项不明确/烹饪用酒场景：单字“酒”、酒精知识问句、过敏、料酒问句、黄酒炖肉、普通饮品请求；普通菜和柠檬水保留。
- 6 项明确允许场景：鸡尾酒、酒精饮料、调酒、小酌、mojito、长岛冰茶制作；即使历史说过不喝酒，也以当前明确请求为准。
- 4 项同轮约束优先：不要酒但点名、无酒精 mojito、名称在否定词前、拒绝长岛同时要求鸡尾酒；被拒绝的饮品不能因通用许可重新放行。
- 1 项旧许可不可继承及混合结果：未知 ID 和酒精饮品被过滤，目录中的料酒菜及炒滑蛋保留。
- 1 项遍历所有 10 道已标记酒精饮品：四种否定全部过滤；逐款主动点名可保留、否定点名必拒绝。

原有测试继续覆盖 ID 白名单、重复/缺理由/最多三条、无效 JSON、正常无约束推荐、普通菜连续追问、失败不重试、取消与 Key 闸门等。没有删除或放宽旧断言来掩盖失败。

### 7. 完整自动化检查结果

执行前确认现有脚本安全：测试通过 `makeEnv()` 访问独立临时 SQLite、内存密钥和 fakeFetch；静态检查与扫描读取项目文件；生产 Bundle 使用离线 Expo export 和临时输出，不运行 APK 构建、不连接设备或用户数据库。

| 检查 | 真实命令（应用目录） | 真实结果 |
| --- | --- | --- |
| 相关食谱推荐测试 | 第 2 节 Node 命令 | PASS，33 项全部通过，退出 0 |
| TypeScript | `npm run typecheck` | PASS，退出 0 |
| ESLint | `npm run lint` | PASS，退出 0，无错误输出 |
| Node 测试 | `npm test` | PASS，715 总计，713 通过、0 失败、2 跳过，退出 0 |
| Jest | `npm run test:ui` | PASS，35/35 套件、350/350 项，退出 0 |
| 架构审计 | `npm run audit` | PASS，Features/Persistence 边界和 production replacements，退出 0 |
| 密钥扫描 | `npm run scan:secrets` | PASS，420 文件，未发现疑似真实 DeepSeek Key，退出 0 |
| 生产 Bundle | `npm run audit:bundle` | PASS，2,912,565 bytes，四个替换模块齐全，无诊断标记泄漏，退出 0 |
| 差异检查 | `git diff --check` | PASS，开始、检查阶段及最终执行均无输出，退出 0 |
| 保留文件哈希 | 本轮开始/结束 SHA-256 比对 | PASS，8 个文件完全一致 |

Node 跳过项仍为既有 `P2-1 budget fixture`、`FIX2 replay fixture`，不计为通过。完整检查没有提前失败，也没有用推测的数量填报。

本地临时日志：`/tmp/round1b-related.log`、`/tmp/round1b-{typecheck,lint,test,test-ui,audit,scan-secrets,audit-bundle}.log`；本报告保存其结果，不依赖临时日志长期存在。

### 8. 第 1A 批及其他范围保护

开始和结束 SHA-256 比对确认以下 8 个文件逐字节未变：第 1A 批两份健康档案组件、两份测试、修复报告，以及食谱原始数据、package.json、app.config.cjs。全部完整检查也覆盖了第 1A 批回归。

未修改 AI 食物拍照识别、摄入比例、队列、Key 管理、SQLite Schema、321 道食谱原始数据、食谱页面视觉、Android 权限、APK 构建配置、系统提示词架构、RAG 或云服务。没有新增授权流程、付费请求或自动重试；未调用真实 DeepSeek。

### 9. 语言与产品边界

这是有限、保守的分句和关键词规则，不是完整自然语言理解器。

- 同一分句中有“不”等信号时可能过度过滤，例如“推荐不甜的鸡尾酒”也可能被拒绝。双重否定、引用别人的话、反讽没有语义消解。
- 跨句省略、代词指代和取消前文（如“上面那句取消”）、方言、未列出的同义词、外语变体和拼写错误可能漏判；不宣称能识别所有明确或隐含意图。
- 明确请求模式有固定词表与 16 字间隔上限，长距离表述可能被保守拒绝。中文/英文饮品名称分段点名规则沿用原能力，名称本身不代表完整语义理解。
- 本地过滤依赖既有 alcoholic 标记，不检验原料中的酒精残留，也不重新判断目录标记是否准确。普通料酒菜不会因本问题被统一排除。
- 本轮校验的是结构化推荐候选；reply/reason 自由文本仍沿用原格式和长度校验，没有新增全面语义审核。全部候选过滤时使用原固定说明。

后续真机可验证两轮输入的卡片更新、空结果说明及普通菜连续追问；本轮没有安装或运行设备版本。

### 10. 最终状态

**B-02：FIXED。** 用户指定的否定、多轮、明确允许、烹饪用酒、ID 校验及安全空结果场景均已验证，语言规则边界如上披露。

第 1A 批完整保留；本轮完成后停止，**不进入第 1C 批**。未构建 APK、升级版本、提交 Git 或推送远程。


---

<a id="report-round1c-recipe-data-fix"></a>
## 轻食记 0.3.27 第 1C 批：食谱数据一致性修复

日期：2026-11-14（Asia/Taipei）

**最终状态：PARTIAL。** 已修复农家一碗香及扫描中逐条确认的共 12 道食谱的用料问题，代码与自动化验证完成。未注明用量保留未知；原始来源版本、麻辣香锅干豆腐操作以及个别原文矛盾尚不能可靠确认，不能把本次有限扫描等同于 321 道食谱全部语义及定量审核通过。

### 1. Git 基线及未提交变更

- 仓库：`/Users/initial512/Desktop/AI健康APP`；应用目录 `health-ai-app`。
- 开始及结束 HEAD：`95cf99d7b75d2e77ffa8e83d091681e63d7dba5b`，与历史审计基线一致。
- 实际版本：`health-ai-app/package.json:3–4` 为 **0.3.27 / versionCode 43**；`app.config.cjs:15–16` 从 package.json 读取，均未修改。
- 开始执行了 `git status --short`、`git rev-parse HEAD`、`git diff --check`，退出均为 0；初始差异空白检查无输出。
- 初始有第 1A 批 4 个、第 1B 批 2 个未提交代码/测试改动，以及 7 份未跟踪报告/审计文档。全部保留，未 reset、clean 或 stash。
- 本轮开始为上述 6 个改动文件、两份批次报告、生成食谱文件、封面映射、两个版本配置及 321 张封面记录 SHA-256，共 **333 个文件**；结束全部比对一致。
- 仓库未找到独立的综合分批基线文件，本轮以用户提供的 B-03 范围及验收契约执行，没有进入其他批次。

### 2. 已知问题与修改前失败证据

**B-03 已知案例仍能复现。** `recipeById('r3a35d601')` 返回农家一碗香：

- 随包教程简介称主料有青椒、鸡蛋、猪肉；操作明确“鸡蛋打到小碗中”“蛋液倒入锅中”“放入……炒至断生的鸡蛋”。
- 教程的“必备原料和工具”“计算”两份清单均漏鸡蛋。
- 生成目录原料 8 项、人工 override 的 8 项均无鸡蛋；真实 `structureRecipe` 输出也无鸡蛋。
- 本地教程没有给出鸡蛋数量、重量或营养数据；不能根据常见做法推定数值。

修改生产代码前新增 3 项行为测试，应用目录执行：

```sh
node --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON __tests__/recipe-consistency.test.ts
```

真实结果：**3 项全部失败，退出 1**。失败分别是结构化鸡蛋行不存在、搜索返回目录无鸡蛋、AI 目录摘要无鸡蛋。随后为已核对的其他案例扩展失败测试，16 项全部失败、退出 1，再修改生产代码；原始输出见 `/tmp/round1c-red.log`、`/tmp/round1c-red-expanded.log`。

### 3. 根本原因与影响范围

#### 农家一碗香

缺失在随包教程的源清单已经存在；`import-recipes.ts:87–91` 只提取“必备原料和工具”条目，不会从操作推测新增原料。该例不是已列出的鸡蛋被导入器丢弃。人工 override 只处理了原有白糖单位，没有补清单缺项。

导入时实际使用的原始 `dishes` 目录及固定来源版本不在仓库，不能证明外部原始 Markdown 的具体内容；本轮关于“源清单”的判断仅针对可核实的随包 tutorial，不虚构上游追溯结论。

#### 其他已确认案例

`structureRecipe` 在“计算”有列表/表格时优先采用该清单。巴基斯坦牛肉咖喱等教程把主料数量写在计算正文，或只在必备清单、明确操作中写出，导致详情漏项。油醋爆蛋的计算清单则与其必备清单和操作明显矛盾。

这说明“计算清单一定完整”的假设不适用于所有导入资料；不是可以用一个词法规则安全修好的统一格式错误。扫描的自动命中还包括复合食材、别名、比喻和搭配建议，不能把它们全合并进用料。因此本轮保留原通用解析策略，仅对人工确认的条目使用 override，不对 321 道菜批量猜补。

AI 原料摘要读 `RECIPES.ingredients`，详情读 `structureRecipe`；只补详情 override 会继续让 AI 缺主料。新增人工补缺字段由目录规范化和详情共用；不改 DeepSeek 请求机制或提示词架构。

### 4. 修改文件与行号

| 文件 | 行号 | 修改及原因 |
| --- | --- | --- |
| `health-ai-app/src/domain/recipes/overrides.ts` | 11–60、112–115 | 为共 12 道已核对食谱逐条声明补缺或替换错置清单；注释注明本地证据，未知用量显式保留。 |
| `health-ai-app/src/domain/recipes/structure.ts` | 280–284、306–309 | 新增人工 `ingredientAdditions` 并合入结构化用料；允许 `servings: null` 显式清除不可靠份量，未声明的旧 override 行为保持。 |
| `health-ai-app/src/domain/recipes/catalog.ts` | 5、31–36 | 同步声明的漏项，保留原目录前两项和其余顺序，使已确认缺料进入既有 AI 前五项摘要；仅 8 道目录需补名称，其余目录本已包含。 |
| `health-ai-app/__tests__/recipe-consistency.test.ts` | 1–92 | 18 项新回归：已知案例、核对条目、未知数量、淀粉分用途、元数据稳定、扫描不修改数据。 |
| `health-ai-app/__tests__/recipe-structure.test.ts` | 92–96 | 原测试从检查 override 内部字段改为检查实际结构化用料非空，兼容新增补缺记录。 |
| `health-ai-app/__tests__/ui/recipes.test.tsx` | 236–243 | 新增搜索进入详情，实际显示鸡蛋及“原文未注明用量”的回归。 |
| `health-ai-app/__tests__/helpers/recipeConsistency.ts` | 1–44 | 只读扫描辅助，产生待核对线索，不自动修改原料或做法。 |
| `docs/reports/ROUND1C_RECIPE_DATA_SCAN.json` | 1 | 修复前、修复后各 321 条扫描明细、原文证据及逐项分类。 |
| `docs/reports/ROUND1C_RECIPE_DATA_FIX.md` | 1 | 本报告。 |

未修改 `recipeData.generated.ts` 或导入脚本，没有运行会删除重建封面目录并去底压缩的完整导入程序。修复保存在现有人工 override 链路，重新导入后仍由同一链路生效。

### 5. 修改前后的具体数据

#### 农家一碗香（r3a35d601）

原始生成文件和 tutorial 保留。有效目录原料由：

```text
猪肉、青椒、蒜片、豆瓣酱、酱油、小米椒、白糖、姜片
```

变为：

```text
猪肉、青椒、鸡蛋、蒜片、豆瓣酱、酱油、小米椒、白糖、姜片
```

结构化用料从 8 项变成 9 项，新增：

```text
鸡蛋 | 原文未注明用量 | 必需
```

原 8 项数量不变；白糖既有 5g 更正不变。AI 原料摘要由“猪肉、青椒、蒜片、豆瓣酱、酱油”变为“猪肉、青椒、鸡蛋、蒜片、豆瓣酱”。ID、名称、分类、难度、酒精标记、时长、原教程和封面不变。

#### 其余经逐条确认的修复

| 食谱 / ID | 修改前问题 | 修复后及数量依据 |
| --- | --- | --- |
| 巴基斯坦牛肉咖喱 / r008237b0 | 结构化计算清单只有配菜，无牛肉 | 补牛肉 1kg；计算正文明确以 1kg 牛肉为标的。目录本已列牛肉，未重复添加。 |
| 油醋爆蛋 / r0a288195 | 结构化原料变成咖喱块、土豆、食用油；份量来自同一错置计算段 | 按必备清单恢复鸡蛋、小米辣、小葱、蒜、盐、油、香醋、生抽、蚝油、白糖，并按操作补水；用量均未注明，不猜数值；份量清空。 |
| 糖醋鲤鱼 / re29c1700 | 漏挂糊用鸡蛋、面粉及油；10g 淀粉被当成全部淀粉 | 操作明确一个鸡蛋、100g 面粉、约 1L 炸油；腌鱼、挂糊、糖醋汁分组，挂糊淀粉 200g 与料汁淀粉 10g 分列，水和盐按各用途原文列示，不用总量掩盖差异。 |
| 中式馅饼 / r3cce2119 | 计算清单漏胡萝卜，步骤却切末并炒入馅料 | 按必备清单标注补可选胡萝卜，用量未注明。 |
| 炒年糕 / r1b98d9c2 | 必备清单和操作的可选鸡蛋、青菜不在结构化清单 | 两者补为可选，用量未注明；不因“西红柿炒蛋”引用额外补西红柿。 |
| 日式咖喱饭 / r37f0f4c9 | 结构化计算清单漏主料咖喱块 | 补咖喱块 115g，来自计算正文半盒示例，不把米饭搭配强制当成煮咖喱的原料。 |
| 日式肥牛丼饭 / r534ccd70 | 结构化清单漏米饭及操作调料 | 米饭标“用 1 杯米，160ml”，不换算成熟饭重量；味淋 40g 或料酒 30g，酱油 30g、蚝油 20g、糖 5g、可选老抽 5g，均来自操作。 |
| 鲣鱼海苔玉米饭 / r8f983c1a | 计算清单漏必备清单中的东北米，操作却要盛好米饭 | 补东北米，用量未注明；不据图片、标题或常见份量猜数量。 |
| 柱候牛腩 / rcae27631 | 可选萝卜土豆操作未在原料中体现 | 原操作明确“如果要吃萝卜土豆”，补两项可选配菜，不猜萝卜种类或数量。 |
| 白灼菜心 / r2a4514dd | 操作“有洋葱顺便加了点”未体现在清单 | 仅补可选洋葱，用量未注明，不把作者加料经验写成必需。 |
| 炒意大利面 / r3e4c388e | 必备清单的番茄酱/黑胡椒酱选择未进入结构化计算清单，操作也有食盐 | 补“番茄酱或黑胡椒酱”，注明番茄酱 10g、另一种未注明；食盐 2g 来自操作，不外推黑胡椒酱用量。 |

上述修复是明确名单中的人工数据整理，不是根据扫描词语命中自动生成原料。未知用量不是营养数值，未增加营养成分字段。

### 6. 321 道食谱自动扫描及分类

完整明细：[ROUND1C_RECIPE_DATA_SCAN.json](ROUND1C_RECIPE_DATA_SCAN.json)。同一食谱可以产生多个线索；下面“项”不是食谱数量。

| 指标 | 修复前 | 修复后 |
| --- | ---: | ---: |
| 扫描食谱 | 321 | 321 |
| 空名称、空原料/原料名、空步骤、重复 ID/名称 | 0 | 0 |
| 步骤关键原料词未在结构化清单命中 | 37 项 / 33 道 | 25 项 / 25 道 |
| 清单主料词未在步骤命中 | 20 项 / 17 道 | 18 项 / 16 道 |
| 小量级异常单位线索 | 2 项 / 2 道 | 2 项 / 2 道 |
| 有任一线索的食谱 | 50 | 43 |
| CONFIRMED | 16 项 | 1 项 |
| FALSE_POSITIVE | 42 项 | 43 项 |
| SUSPECTED | 1 项 | 1 项 |
| 无命中但全文语义仍为 UNVERIFIED | 271 道 | 278 道 |

CONFIRMED 的修复前 16 项包含 13 个漏项线索、油醋爆蛋两项错置主料和农家一碗香原教程白糖单位。后者早已有 override 更正，故修复后原文扫描仍命中 1 项，不是新增回归。12 道具体修复还包括相邻核对中发现的用途用量矛盾与明确调料漏项，见第 5 节；不能把线索数当成全部人工更正项数。

修复后 25 个缺料词命中均经核对判为误报，不代表仍漏 25 个主料。例如东北米已补，但词表只认大米/米饭；新增修复后这一命中从真实遗漏变为别名误报，因此 FALSE_POSITIVE 项数并非只减不增。

#### 分类依据与代表案例

- **CONFIRMED：** 实际教程要求打蛋、炒蛋但两份清单均缺蛋；操作明确面粉 100g、挂糊淀粉 200g，但结构化清单缺漏；油醋爆蛋的土豆咖喱计算清单与其必备清单及操作矛盾。均实际核对，不仅凭菜名判断。
- **FALSE_POSITIVE：** 葱油桂鱼的“鸡蛋大小”是姜的比喻；麻婆豆腐去的是咸鸭蛋蛋黄，皮蛋瘦肉粥的蛋黄属于皮蛋；手枪腿/鸡腿、米/米饭、肉沫/肉末为别名或形态；鲮鱼罐头、土豆干粉条是复合食材；炒年糕引用“西红柿炒蛋”做法；卤菜黄瓜和照烧鸡饭米饭是搭配建议；牛排调味料不等于牛肉；速冻饺子的面粉词出现于洗锅解释。均未机械补料。
- **SUSPECTED：** 麻辣香锅清单含干豆腐，但操作列举青菜、无骨肉、方便面，没有说明干豆腐是否归入其中或漏掉处理步骤。无法确定其正确处理，不删除原料、不编造步骤。
- **UNVERIFIED：** 导入源版本及未注明用量未获原始资料确认；无规则命中的食谱也不能宣称已经逐句语义审核。扫描词表只有 19 类关键原料，含有限别名；未覆盖所有调料、复合原料、分词、选配逻辑和所有异常单位。

异常单位两项：农家一碗香原文白糖 5mg（已有更正，本轮原文保留）；小米粥简介的“0.12 毫克”为营养背景文字，不是原料数量，属于扫描误报，不采纳或验证该营养说法。本轮没有将所有 g/ml/斤/cup 等文本单位换算，也未冒称所有单位均可靠。

#### 重跑方式

应用目录可安全只读重跑当前扫描：

```sh
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --input-type=module - <<'JS'
import { RECIPES } from './src/domain/recipes/catalog.ts';
import { scanRecipeConsistency } from './__tests__/helpers/recipeConsistency.ts';
console.log(JSON.stringify(scanRecipeConsistency(RECIPES), null, 2));
JS
```

修复前基线采用 `git show HEAD:health-ai-app/src/domain/recipes/{structure,overrides,clean,tutorial}.ts` 的只读内容写入独立临时目录，以同一扫描辅助运行原始 RECIPE_DATA，未覆盖工作区文件。扫描结果与人工分类分别存入 JSON 的 before/after；人工分类不是自动扫描器的语义能力。

### 7. ID、封面、目录及原始数据完整性

- 目录仍为 **321 道**；ID 和名称无重复，10 个分类数量与既有预期一致，r3a35d601 未变。
- 回归对全部 321 条的 ID、名称、分类、难度、酒精标记和 tutorial 与原始生成记录逐项相等；只允许明确列出的 8 道有效目录原料补名称。
- 另外 4 道的目录本来已含所需名称，修的是详情结构化清单，不额外改目录。
- 封面映射仍一一对应 321 个 ID；已有 WebP 完整性测试通过，映射文件及 **321 张封面的 SHA-256 全部未变**。
- `recipeData.generated.ts` 整文件哈希未变；未直接编辑生成文件掩盖来源问题，未运行图片去底/重压缩，未改原教程。
- 搜索按名称和分类保持原行为；界面测试确认从搜索进入详情读到修正后的鸡蛋行。AI 目录从同一规范化对象取既有前五项摘要，没有新增请求或营养计算。

### 8. 测试调整与完整自动化验证

原 `recipe-structure.test.ts` 只认可 override 有 `ingredients` 或 truthy `servings`，会误拒绝仅补缺或明确清空错置份量的合法 override。首次相关回归 68 项中 67 通过、此项失败；现改为断言该菜实际结构化用料非空，保留菜名唯一断言。新增 18 项测试还逐条验证补缺、用量和结构，没有用删除业务断言掩盖缺料。

先运行食谱相关 Node 测试及界面测试，再执行完整检查。现有本地测试使用临时 SQLite/Mock；新数据测试为纯函数和本地文件读取，界面推荐入口注入 Mock。未接触真实设备数据或调用真实 DeepSeek。生产 Bundle 为离线 Expo export 到临时目录，不运行 Gradle/EAS，不构建 APK。

| 检查 | 真实命令（应用目录） | 真实结果 |
| --- | --- | --- |
| 食谱相关 Node | `node --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON __tests__/recipe-consistency.test.ts __tests__/recipe-structure.test.ts __tests__/recipes-data.test.ts __tests__/recipe-assistant.test.ts` | PASS，70/70 项，退出 0 |
| 食谱相关 Jest | `npm run test:ui -- --runTestsByPath __tests__/ui/recipes.test.tsx` | PASS，9/9 项，退出 0 |
| TypeScript | `npm run typecheck` | PASS，退出 0 |
| ESLint | `npm run lint` | PASS，退出 0，无错误输出 |
| 全量 Node | `npm test` | PASS，733 总计，731 通过、0 失败、2 跳过，退出 0 |
| 全量 Jest | `npm run test:ui` | PASS，35/35 套件、351/351 项，退出 0 |
| 架构审计 | `npm run audit` | PASS，Features/Persistence 边界及生产替换检查通过，退出 0 |
| 密钥扫描 | `npm run scan:secrets` | PASS，422 文件，未发现疑似真实 DeepSeek Key，退出 0 |
| 生产 Bundle | `npm run audit:bundle` | PASS，2,915,913 bytes，四个替换模块齐全，无诊断标记泄漏，退出 0 |
| 差异空白 | `git diff --check` | PASS，开始、验证阶段与交付前均无输出，退出 0 |
| 文件保留核验 | SHA-256 比对 | PASS，333/333 文件一致 |
| 逐项空字符串核对 | Node 只读遍历目录原料与编号步骤 | PASS，321 道均无空原料条目或空编号步骤，退出 0 |

Node 两个跳过项仍为原有 `P2-1 budget fixture`、`FIX2 replay fixture`，未计作通过，未修改跳过条件。相关 Jest 单独运行有 Animated 的 act 提示，退出 0、断言全部通过；完整 Jest 输出全部通过。

本地临时输出：`/tmp/round1c-related.log`、`/tmp/round1c-related-ui.log`、`/tmp/round1c-{typecheck,lint,test,test-ui,audit,scan-secrets,audit-bundle}.log`。本报告保存结果，不依赖临时日志长期存在。开发时一次辅助扫描因相对路径重复未找到脚本、一次分类脚本因输入编码失败；均未修改食谱数据，纠正后实际扫描成功，失败尝试不算通过。

### 9. 第 1A、1B 批回归与边界保护

- 第 1A 批健康档案两个源码文件、两个测试文件和报告均逐字节未变；全量 Node/Jest 再次通过，含健康适用性保持和历史目标保护。
- 第 1B 批 `recommendation.ts`、`recipe-assistant.test.ts` 和报告逐字节未变；食谱助手 **33 项**测试包含在相关 70 项和完整 Node 成功结果中。
- 未改模型请求、识别队列、Key 管理、SQLite Schema、健康档案、酒精过滤、食谱 UI 源码/视觉、Android 权限、APK 配置、RAG 或云服务；无新增收费调用或 AI 授权。
- 未构建 APK、升级版本、提交或推送 Git；保留所有原有未提交内容。

### 10. 未解决事项、所需来源及最终状态

1. **未知用量：** 农家一碗香鸡蛋、油醋爆蛋定量清单/份量及若干可选项的原文没有可靠数量。本轮已让它们出现在用料中并显示未知；若要补定量，需要对应导入版本的作者原稿或产品确认过的配方，不能靠常见做法补数字。
2. **麻辣香锅干豆腐：SUSPECTED。** 需可靠来源明确是否必须、如何处理，以及是否属于当前步骤中的配菜，现阶段不猜补步骤。
3. **原文追溯：UNVERIFIED。** 仓库缺原始 dishes 与固定来源版本。鲣鱼海苔玉米饭简介提羊排，与其名称/操作不符；本轮按“保持教程”要求保留，需核对原始版本后另作数据修订，未编造新简介。
4. **扫描边界：** 有限词表只能标疑，不能证明 321 条全部定量、调料及操作逻辑正确。报告和明细没有把无命中标成“全通过”。
5. **真机待验：** 农家一碗香未知用量和可选项标签在小屏/大字体下的可读性、油醋爆蛋清空份量后的展示、糖醋鲤鱼分组用量的浏览，以及推荐卡片进入详情的一致性。本轮没有构建或安装真机包。

**最终：PARTIAL。** 已知 B-03 缺鸡蛋问题及本轮证据充分的 12 道用料问题已修复，所有要求的自动化检查通过；未解决的来源和语义问题如上，不宣称完整食谱库已获全面正确性认证。

本轮完成后停止，**不自动进入第 2 批**。


---

<a id="report-round2a-photo-memory-fix"></a>
## 第 2A 批：餐食详情页缩略图资源修复

### 1. 结论与基线

- 最终状态：**FIXED**。详情页 64dp 缩略图改为优先读取已有缩略图，并保留主图降级；大图资源与原有交互不变。Android 实际内存及视觉验收尚未测量，不纳入此 FIXED 的性能收益声明。
- 执行日期：2026-11-14；仓库：`/Users/initial512/Desktop/AI健康APP`；应用目录：`health-ai-app`。
- 开始与结束 HEAD：`95cf99d7b75d2e77ffa8e83d091681e63d7dba5b`。
- 实际 `health-ai-app/package.json:3–4`：version `0.3.27`、androidVersionCode `43`；`app.config.cjs` 继续读取该配置，没有升级版本。
- 开始依次执行 `git status --short`、`git rev-parse HEAD`、`git diff --check`，最后一项退出 0。
- 第 1A、1B、1C 批修改都仍在工作区；没有提交。第 1C 报告原有 PARTIAL 状态及其数据来源待核事项保留，本轮没有扩大修复范围。

开始时已有的 11 个 tracked 修改：

```text
health-ai-app/__tests__/profile-wizard.test.ts
health-ai-app/__tests__/recipe-assistant.test.ts
health-ai-app/__tests__/recipe-structure.test.ts
health-ai-app/__tests__/ui/health-profile.test.tsx
health-ai-app/__tests__/ui/recipes.test.tsx
health-ai-app/src/domain/recipes/catalog.ts
health-ai-app/src/domain/recipes/overrides.ts
health-ai-app/src/domain/recipes/recommendation.ts
health-ai-app/src/domain/recipes/structure.ts
health-ai-app/src/features/health/HealthProfileScreen.tsx
health-ai-app/src/features/health/ProfileWizardStep.tsx
```

开始时另有 11 个 untracked 文件，全部保留：

```text
docs/reports/FULL_CODEBASE_AUDIT_0_3_27.md
docs/reports/PERFORMANCE_AUDIT_2026-11-14.md
docs/reports/PERFORMANCE_REVIEW_0_3_27.md
docs/reports/ROUND1A_HEALTH_SCOPE_FIX.md
docs/reports/ROUND1B_ALCOHOL_FILTER_FIX.md
docs/reports/ROUND1C_RECIPE_DATA_FIX.md
docs/reports/ROUND1C_RECIPE_DATA_SCAN.json
docs/reports/性能瓶颈实测分析-2026-11-14.md
health-ai-app/__tests__/helpers/recipeConsistency.ts
health-ai-app/__tests__/recipe-consistency.test.ts
性能瓶颈分析与优化建议_v1.0.md
```

为开始时 11 个 tracked 修改、9 个非中文路径 untracked 文件及 package/config 建立 SHA-256 校验，共 **22 个文件**，结束核对全部相同。两份中文路径审计材料因 Git 默认路径转义未被初始哈希脚本纳入；它们仍在工作区，本轮没有写入这两份材料。没有使用 reset、clean、stash，没有操作真实用户照片或数据库。

### 2. 原始问题与复现

问题仍存在：原 `MealRoute.tsx` 仅将数据库 `relative_path` 转成 `uri`；原 `MealResultScreen.tsx` 的 64×64 容器直接 `<Image source={{ uri: photo.uri }}>`，与分页主图共用主图 URI。

附带问题：原缩略图 `onError` 写入与主图共享的 `brokenPhotos[photo.id]`，缩略图单独损坏也会禁用该照片的主图查看。

先新增 3 个真实组件测试，未改生产代码时执行：

```sh
npm run test:ui -- --runTestsByPath __tests__/ui/meal-result-slot.test.tsx
```

结果退出 1：**3 failed / 82 passed / 85 total**；新测试找不到预期的缩略图展示节点，现有代码没有接入对应 thumbnailUri。配合上述直接使用 `photo.uri` 的源码，确认资源选择问题。修复后同文件 85/85 通过。

这证明 URI 选择错误和降级行为缺失，并不证明 React Native 在目标设备必然完整解码 2048px 图片。

### 3. 保存与展示调用链（STATIC）

```text
相机/相册 → submitPhoto / appendMealPhoto
  → persistPhoto
  → expoFileOps.compressPhoto（Android controlled 分支同样调用该实现）
  → renderJpeg：主图长边上限 2048、JPEG 0.85
  → 从该主图生成缩略图：长边上限 320、JPEG 0.8
  → 主图落 photos/<id>.jpg，缩略图路径通过 thumbRelativePath 得出
  → SQLite meal_photos.relative_path 保存主图相对路径（无单独 thumbnail 列）
  → listMealPhotos 按 created_at,id 排序，排除 deleted/非正式照片
  → createMealDetailReader → MealRoute
  → MealResultScreen
      ├─ 64dp 缩略图：thumbnailUri，失败回退 uri，再失败显示原“不可用”文本
      ├─ 主图/PhotoPager：uri
      └─ 完整照片 Modal：当前照片 uri、contain
```

证据位置：

- `src/infrastructure/photos/photoStore.ts:33`、`:36`、`:97`：尺寸配置、主图/缩略图持久化。
- `src/infrastructure/photos/expoFileOps.ts:20`、`:32`、`:34`、`:101`：压缩、落盘、URI 转换；没有修改。
- `src/infrastructure/photos/imagePrep.ts:18`：maxWidth/maxHeight 解码配置；未修改，也未改变上传规格。
- `src/application/submitPhoto.ts:62`；`src/application/appendMealPhoto.ts:32`、`:47`；`src/infrastructure/persistence/mealRepository.ts:88`：保存路径。
- `src/infrastructure/persistence/appendPhotoRepository.ts:30`：详情照片类型和顺序查询。
- `src/application/mealDetail.ts:54`：详情读取附加照片列表，附加读取失败可降级。
- `src/domain/photos/photoPaths.ts:2`：已有路径工具仅替换结尾 `.jpg`，本轮不创建新路径约定。

其他组件检查：首页 `MoonlightHome.tsx:119`、饮食列表 `RecordsScreen.tsx:126` 已通过同一个 MealThumbnail 使用缩略图及主图降级，无须修改。详情主图、完整照片、纠正照片预览用于较大展示；相机/识别进度/内部诊断属于其他用途，未发现另一处同类持久化 64dp 缩略图错误。相机最近照片使用媒体来源，不属于此存储路径。未修改这些组件。

### 4. 修改文件与行号

以下相对应用目录；报告本身位于仓库 `docs/reports/ROUND2A_PHOTO_MEMORY_FIX.md`。

| 文件 | 行号 | 改动 |
| --- | --- | --- |
| `src/app/screens/MealRoute.tsx` | 2、102 | 通过已有 thumbRelativePath + files.toUri 增加 thumbnailUri，保持 uri 和数组顺序 |
| `src/features/meals/MealResultScreen.tsx` | 32、41、300 | 缩略图可选属性，64dp 区域复用 MealThumbnail，传入主图 fallback 和原有“不可用”文本 |
| 同上 | 540 | 为现有分页器增加测试标识，事件逻辑未改 |
| `src/ui/qingshi/MealThumbnail.tsx` | 1、9、14、21 | 可选 placeholder 插槽，详情保留原失败外观；首页/饮食页不传该属性，默认行为不变 |
| `__tests__/ui/meal-result-slot.test.tsx` | 752、777、801 | 新增三组组件交互回归 |
| `__tests__/ui/meal-completion-app.test.tsx` | 438 | 新增真实 SQLite → MealRoute → 组件的五图测试 |

主图、Modal 和分页逻辑只读核对，未替换图片库，未改变 border/尺寸/间距/选中色/点击目标。MealThumbnail 的 Image 未指定 resizeMode，沿用 React Native 默认 cover，与原缩略图一致。URI 变化时通过子组件 key 重置本次加载尝试，不把缩略图错误传播至主图状态。

### 5. 修复前后 URI

| 位置 | 修复前 | 修复后 |
| --- | --- | --- |
| 64dp 照片条 | `files.toUri(relative_path)` | 优先 `files.toUri(thumbRelativePath(relative_path))`，失败回退原主图 URI |
| 单图主展示 | 主图 URI | 同前 |
| 多图分页主展示 | 每张主图 URI | 同前 |
| 完整照片查看 | 当前索引主图 URI | 同前，contain、不降质量 |
| 识别进度/上传 | 原有资源 | 同前 |

### 6. 新旧照片与失败兼容

- 主图与缩略图均存在：小图优先缩略图，主图/完整查看仍取主图。
- 缩略图缺失或损坏：通过 Image.onError 回退主图，无新增文件检查/重建/写入，无额外数据库查询。
- 缩略图和主图均不可读：小图显示原“不可用”文本；主图失败沿用原不可用提示，该照片不会导致其余照片消失。
- 缩略图失败不再向共享 brokenPhotos 写入。主图是否可用由主图自身的错误处理判断，避免把独立缩略图错误扩散。
- 老格式不匹配 `.jpg`（如 `.png`/大写扩展名）：已有 helper 返回原路径，组件去重相同 URI 后直接尝试主图；不推断其他缩略图格式，不循环重试。
- 旧调用方没有 thumbnailUri：仍可直接使用主图。详情 photos 读取为空时沿用原 original/photoUri 单图路径，不凭空构造照片。
- 数据库 deleted 照片沿用原查询排除；传入 available=false 时原位置显示不可用。删除最后选中照片后现有 Math.min 将索引钳制到剩余末图，没有修改索引算法。
- 完全非法的数据库路径（例如含 `..`）仍受原 files.toUri 校验保护，本轮不扩大合法路径范围，也不声称修复全部数据库损坏场景。
- 不删除、批量重建、重新压缩、迁移任何历史照片；本轮生产修改仅构建 URI 与渲染。

### 7. 五图与相关测试

新增 4 项 Jest 测试，采用真实组件行为断言：

1. 五张缩略图逐一对应 thumbnailUri，点击每张后主图仍为对应主图；分页滑动结束到首图、再次切到末图、完整照片逐一上一张、首末按钮禁用及关闭后索引保持。
2. 缺失/损坏缩略图触发 error 后回退主图；再次 error 保留原失败文本而不禁用独立主图；老格式、available=false、主图失败后另一张仍可查看。
3. 删除末图后的索引钳制、显示与 URI 更新后的缩略图重试。
4. 实际 App 测试通过 submitPhoto/appendMealPhoto 写入临时 SQLite，混合相机/相册五张；包含旧 `.png` 路径、确实移除临时目录中的一张缩略图，验证路由/页面的五图 URI 和完整查看一致。新增照片未触发识别；原始完成使用测试 fakeFetch。

相关 Node 命令（应用目录）：

```sh
node --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON __tests__/photo-cleanup.test.ts __tests__/photo-capture-time.test.ts __tests__/recipe-consistency.test.ts __tests__/recipe-assistant.test.ts __tests__/profile-wizard.test.ts
npm run test:ui -- --runTestsByPath __tests__/ui/meal-result-slot.test.tsx __tests__/ui/meal-completion-app.test.tsx
```

结果：Node **78/78 通过**，退出 0；Jest **103/103 通过，2/2 suites**，退出 0。

测试不执行 Android 原生 JPEG 解码，缺失/损坏图片的加载错误通过 fireEvent 模拟。数据库/文件映射链路是真实本地临时数据；不能把此结果称为图片解码或真机滑动流畅度实测。

### 8. 完整自动化检查

已确认脚本安全：makeEnv 通过 mkdtemp 创建临时 SQLite/照片、fakeFetch 注入 Mock 请求；生产 Bundle audit 使用 EXPO_OFFLINE=1、EXPO_NO_DOTENV=1，导出临时 JS/assets 后删除自己的临时目录。无 APK 构建/安装、无真实 DeepSeek 调用，无用户目录数据库/照片读取和清理。

所有命令在应用目录执行。最终生产代码修改后重新完整运行，结果如下：

| 检查 | 命令 | 最终结果 |
| --- | --- | --- |
| TypeScript | `npm run typecheck` | PASS，退出 0 |
| ESLint | `npm run lint` | PASS，退出 0 |
| Node | `npm test` | 733 total，731 pass，0 fail，2 skip，退出 0 |
| Jest | `npm run test:ui` | 35/35 suites，355/355 tests，退出 0 |
| 架构审计 | `npm run audit` | PASS，Features/Persistence 边界及 production replacements，退出 0 |
| 密钥扫描 | `npm run scan:secrets` | 422 files，无疑似真实 DeepSeek Key，退出 0 |
| 生产 Bundle | `npm run audit:bundle` | PASS，2,916,208 bytes，四个生产替代模块与入口完整、无诊断标记，退出 0 |
| 差异格式 | `git diff --check` | 开始、修改中、交付前均通过，退出 0 |

Node 两项跳过是既有 `P2-1 budget fixture` 与 `FIX2 replay fixture`，本轮未新增跳过，也未移除断言。Jest 无 snapshot。

会话日志位于 `/tmp/round2a-*.log`（临时验证记录，不保证跨会话保留）。过程中的失败也如实记录：首次误从仓库根目录启动 npm，因该目录无 package.json 返回 254，随后转入应用目录；修复前上述 3 项红测按预期失败；新增滑动测试曾调用当前测试库不存在的 UNSAFE_getAllByType，1 fail/102 pass，随后改为已有分页器的 testID + 实际 momentumScrollEnd 事件，最终全部通过。没有改动测试预期来放行错误 URI。

### 9. 第 1A、1B、1C 批回归

- 1A：完整 Node 的 profile-wizard、领域/持久化健康测试及 Jest health-profile 全部通过，未修改健康档案。
- 1B：recipe-assistant 等酒类过滤测试继续通过，未改 recommendation 或其测试。
- 1C：recipe-consistency、recipe-structure 及 Jest recipes 继续通过，未改数据/override/catalog/扫描结果。
- 纳入初始快照的 22 个文件 SHA-256 全部匹配；既有报告、数据和未提交修改保留。

### 10. 静态证据与理论内存

**STATIC**：保存配置主图最大长边 2048px、缩略图 320px；64dp 区域此前和主图共用 URI，现在优先小资源。配置上限不等于每张图片实际尺寸；当前环境没有访问用户真实照片，也没有测得典型照片尺寸。

**CALCULATED**：仅假设未缩采样、每像素 4 字节的单份像素缓冲，`width × height × 4 / 1024²` MiB。以下为同宽高比示例，不是采样照片实测：

| 示例 | 主图缓冲 | 缩略图缓冲 |
| --- | --- | --- |
| 4:3，2048×1536 / 320×240 | 12 MiB | 0.293 MiB |
| 方图，2048×2048 / 320×320 | 16 MiB | 0.391 MiB |

相同宽高比且都达上限时，像素数量比 `(2048/320)² = 40.96`；4:3 五份缓冲为 60 MiB vs 约 1.465 MiB。**这不是本次优化的实测节省**：原生图片管线可能按显示尺寸缩采样、共享缓存，主图分页仍需加载主图，也可能存在 GPU/缓存的额外副本，不能据此认定整页内存下降上述数值。

**MEASURED**：没有 Android 原生内存、帧率、OOM、真实图片尺寸或文件大小测量。上述自动化结果测得的是测试通过数量和生产 JS Bundle 字节数，与图像内存收益不同。

### 11. 真机待验证与范围限制

待使用已存在的适配版本安装包在独立验证中核对：

- 单图/五图，首末切换、横滑、完整照片 contain 清晰度、关闭/返回、失败占位、亮暗主题和高密度屏下的视觉一致性。
- 实际缺失/损坏缩略图的 native onError 时序、回退主图、主图也缺失、被删除照片、旧版路径兼容。
- 冷缓存/暖缓存分别采样 Android native heap、图片解码、GPU 内存及帧耗时，记录设备型号/系统/图片尺寸，不只对比 JS heap。

没有自动连接、构建或安装 APK。多图 PhotoPager 当前仍 map 挂载最多五个主图节点，这是 STATIC；是否同时完整解码以及内存峰值大小是未测量的运行时问题。本轮未引入虚拟化/分页重构，不声称解决 OOM 或提高帧率。

### 12. 交付状态

**FIXED**：已修复明确的缩略图 URI 资源选择问题，兼容旧照片和加载失败，主图质量/顺序/选中算法/最多五张规则保持原样，自动化检查通过。性能收益和原生视觉仍待独立真机验证。

没有改 AI/重新识别/摄入比例/任务队列/Key、SQLite Schema/事务、食谱/健康档案、权限、版本、构建配置；没有清除真实照片或数据库；没有 Git 提交/推送。第 2A 批到此停止，不自动进入第 2B 批。


---

<a id="report-round2b-android-permission-fix"></a>
## 第 2B 批：Android 正式版权限收敛

### 1. 状态、Git 与版本

最终状态：**CONFIG_FIXED / RELEASE_MANIFEST_UNVERIFIED**。

本轮已按现有 Profile 配置移除非开发模式中的 SYSTEM_ALERT_WINDOW，并验证 Expo SDK 58 的实际配置解析及 Manifest Mod 移除标记。**没有构建 APK，没有验证新版本最终合并后的 Release Manifest，不能宣称新 APK 已不含该权限。**

- 日期：2026-11-14。
- 仓库：`/Users/initial512/Desktop/AI健康APP`；应用目录：`health-ai-app`。
- 开始、结束 HEAD：`95cf99d7b75d2e77ffa8e83d091681e63d7dba5b`。
- `package.json:3–4` 实际 version `0.3.27`、androidVersionCode `43`，`app.config.cjs` 继续读取它们。
- 首先执行 `git status --short`、`git rev-parse HEAD`、`git diff --check`；格式检查退出 0。
- 开始已有 16 个 tracked 修改及 12 个 untracked 文件，来自前几批修复、测试及审计报告；全部保留。
- 使用 `git ls-files -z` 建立初始 SHA-256 快照，包含全部开始时变更文件及 package/app.json/app.config/eas，共 32 个文件。结束核对：31 个完全相同，仅本轮预期修改的 `health-ai-app/app.config.cjs` 改变。
- 没有 reset、clean、stash，没有 Git 提交或推送，没有升级 Expo/React Native/版本号。

开始时 tracked 修改（相对应用目录）：

```text
__tests__/profile-wizard.test.ts
__tests__/recipe-assistant.test.ts
__tests__/recipe-structure.test.ts
__tests__/ui/health-profile.test.tsx
__tests__/ui/meal-completion-app.test.tsx
__tests__/ui/meal-result-slot.test.tsx
__tests__/ui/recipes.test.tsx
src/app/screens/MealRoute.tsx
src/domain/recipes/catalog.ts
src/domain/recipes/overrides.ts
src/domain/recipes/recommendation.ts
src/domain/recipes/structure.ts
src/features/health/HealthProfileScreen.tsx
src/features/health/ProfileWizardStep.tsx
src/features/meals/MealResultScreen.tsx
src/ui/qingshi/MealThumbnail.tsx
```

开始时 untracked：五份审计材料（四份在仓库 `docs/reports`、一份在根目录）、ROUND1A/1B/1C/2A 四份报告、ROUND1C 扫描 JSON，以及应用内 `__tests__/helpers/recipeConsistency.ts`、`__tests__/recipe-consistency.test.ts`。本轮没有改写这些文件。

### 2. 旧正式版 APK 的直接证据

先读取现有文件，未构建或下载替代 APK：

```sh
apkanalyzer manifest print 'health-ai-app/artifacts/轻食记-0.3.27-vc43-release-arm64.apk'
shasum -a 256 'health-ai-app/artifacts/轻食记-0.3.27-vc43-release-arm64.apk'
```

结果退出 0：

- SHA-256：`de851ee447c87c7f59dfd236e15e40c5fd05f3c357acc44dda542210ee92b261`。
- package：`com.aihealth.mvp`；versionName `0.3.27`；versionCode `43`。
- 内嵌 `com.aihealth.build.profile=preview`、`singleRequest=false`。
- 内嵌 Git SHA：`95cbcc36ff96c64d8de510919cd12c639a759107`，**不同于当前 HEAD**。该字段只是一项构建元数据声明，不能单独证明完整源码树来源。
- application 的 `android:debuggable` 未声明；本轮没有查询设备上的安装包或权限授予状态。
- Manifest 明确包含：

```xml
<uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
```

完整 uses-permission 基线共 12 项：

```text
android.permission.CAMERA
android.permission.INTERNET
android.permission.READ_EXTERNAL_STORAGE [maxSdkVersion=32]
android.permission.READ_MEDIA_IMAGES
android.permission.READ_MEDIA_VISUAL_USER_SELECTED
android.permission.SYSTEM_ALERT_WINDOW
android.permission.VIBRATE
android.permission.ACCESS_WIFI_STATE
android.permission.ACCESS_NETWORK_STATE
android.permission.USE_BIOMETRIC
android.permission.USE_FINGERPRINT
com.aihealth.mvp.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION
```

另有同名 DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION 的 signature 权限定义；本轮不改动它。权限声明不等同于安装后已获悬浮窗授权；Android 对该权限的用途及授权另有规定。[Android 官方权限说明](https://developer.android.com/reference/android/Manifest.permission#SYSTEM_ALERT_WINDOW)

### 3. 引入来源与证据边界

#### 当前源码可确认的来源

1. 项目 `app.json` 的主动 permissions 仅有 CAMERA；原非 native-test 配置没有阻止 SYSTEM_ALERT_WINDOW。现有自定义插件和两个本地原生模块主 Manifest 没有主动声明该权限。
2. **安装的 Expo 58.0.22 自带 `node_modules/expo/template.tgz` 中 `package/android/app/src/main/AndroidManifest.xml:6` 直接包含该权限**，可只读解包核对：

   ```sh
   tar -xOzf node_modules/expo/template.tgz package/android/app/src/main/AndroidManifest.xml
   ```

3. `@expo/config-plugins` 实际版本 58.0.13；`build/plugins/withAndroidBaseMods.js:59` 的 introspection 基础模板同样包含该项。修复前 preview 的真实 `expo config --type introspect --json` 输出中，它是普通声明，无 tools:node 移除标记。
4. `react-native/ReactAndroid/src/debug/AndroidManifest.xml:8` 与 `src/debugOptimized/AndroidManifest.xml:9` 也声明该权限，这是开发变体的独立来源，不能拿它们证明 Release 合并路径。
5. 已检查 expo-dev-client、expo-dev-launcher、expo-dev-menu 主 Manifest，均无该权限；dev-client 插件调用 launcher/menu 插件，已检索其 Android 配置未发现添加该权限，dev-menu 插件在当前 SDK 是 no-op。**没有证据把 expo-dev-client 认定为唯一来源，也没有为此删除该依赖。**
6. 项目业务源码、本地模块与项目插件中没有发现 canDrawOverlays、ACTION_MANAGE_OVERLAY_PERMISSION、TYPE_APPLICATION_OVERLAY 或 SYSTEM_ALERT_WINDOW 使用入口。现有相机、照片、营养估算、普通 React Native Modal 等功能没有显示跨应用悬浮窗的业务需求，因此此权限不属于当前正式版所需能力。

#### 历史 Release 仍未确认的部分

本地 0.3.27 构建日志记录 prebuild 与 `:app:processReleaseMainManifest`，但未找到该次 app 级 Manifest Merger report/blame 文件。现存两个本地模块的 release merger report 不能替代 app 级报告；应用没有已检入的 `android/` 项目。

因此结论为：**当前可直接确认 Expo 主模板/Manifest 基础模板会贡献该声明；旧 APK 确实保留该声明；旧构建具体合并贡献者及是否还有别的来源，未完全确认。** 新配置采用通用移除标记覆盖模板及可能的低优先级库声明，而不是押注某个依赖。

### 4. 调用链与验证层级

```text
app.json + app.config.cjs + 现有 EAS Profile
  → Expo SDK 58 Config Plugins
  → blockedPermissions 由 @expo/config-plugins 转成 tools:node="remove"
  → [已验证] expo config introspect 的 android.manifest Mod 对象
  → [未执行] prebuild 写出的本次真实 android/app/src/main/AndroidManifest.xml
  → [未执行] Android Manifest Merger 对本次 main / variant / 依赖 Manifest 合并
  → [未验证] 本次最终 Release Manifest / 新 APK
```

旧版本链路的末端由现有 APK 直接读取确认；本轮新链路只验证到配置及 Manifest Mod 输出。安装态权限没有检查。

核实依据：

- [Expo SDK 58 配置参考：android.blockedPermissions](https://docs.expo.dev/versions/v58.0.0/config/app/#blockedpermissions)。
- [Expo 官方权限指南](https://docs.expo.dev/guides/permissions/)：blockedPermissions 用于排除库声明等权限。
- 本机 `node_modules/@expo/config-plugins/build/android/Permissions.js:89–140`：withBlockedPermissions / ensureBlockedPermission 会保留其他条目，对目标权限生成 uses-permission + tools:node=remove。
- [Android 官方 Manifest Merger 文档](https://developer.android.com/build/manage-manifests)：移除标记参与 Manifest 合并。具体本项目最终输出仍需真实构建确认。

### 5. 修改文件及行号

| 文件（相对应用目录） | 行号 | 内容 |
| --- | --- | --- |
| `app.config.cjs` | 13、17–23 | 基于已有 development Profile/APP_VARIANT 区分，保留旧 blockedPermissions，非 development 追加 SYSTEM_ALERT_WINDOW，Set 去重 |
| `__tests__/android-permissions.test.ts`（新增） | 14、26 | 调用安装的 Expo CLI 实际 introspect；循环验证默认、preview、single-request、development、native-test，检查权限、版本、保留插件 |
| `__tests__/native-test-build.test.ts` | 11、37 | 现有 preview 精确配置断言随新产品契约增加一项阻止权限；保留原包名、版本、启动插件和隔离配置断言 |
| 仓库 `docs/reports/ROUND2B_ANDROID_PERMISSION_FIX.md` | 全文 | 本轮交付报告 |

生产修改只有 app.config.cjs；没有改 app.json/eas.json、插件实现、原生模块、依赖、图片展示或其他业务代码。

### 6. 修复前后与开发/正式区别

| 配置模式 | 原配置 | 修复后 |
| --- | --- | --- |
| 默认无 Profile/variant | 未阻止悬浮窗 | 阻止，默认采取非开发策略 |
| preview（现有正式发布 Profile） | 未阻止 | 阻止 |
| single-request（隔离内测） | 未阻止 | 阻止，隔离包名与门控不变 |
| development | 未阻止 | 仍未阻止，保留调试用途 |
| native-test | 既有隔离规则已阻止 | 继续阻止，原网络/相机等隔离规则不变 |

区分依据：已有 `EAS_BUILD_PROFILE=development` 或 `APP_VARIANT=development`，由原 readAndroidBuildProfile 校验 Profile/variant 配对；没有引入 NODE_ENV 等不可靠替代条件，也未修改原错配拒绝逻辑。`eas.json` 的 developmentClient=true 和各 Profile 环境保持原样。

无环境的配置解析不自动豁免开发权限；本地需要开发能力时沿用已有 APP_VARIANT=development 或 development Profile。该策略只控制未来原生构建，不会修改已经安装的开发客户端。

修复前后 preview Manifest Mod 按权限名逐项对比，**唯一改变的权限条目**为：

```xml
<!-- 前 -->
<uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
<!-- 后：合并移除标记，不是声称已经不存在该 XML 节点 -->
<uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" tools:node="remove" />
```

原 blockedPermissions 五项全部保留：RECORD_AUDIO、READ_MEDIA_VIDEO、READ_MEDIA_AUDIO、WRITE_EXTERNAL_STORAGE、ACCESS_MEDIA_LOCATION。没有新增其他限制或授权。

### 7. 必需权限和模块保留

- 非隔离配置解析后的 CAMERA、INTERNET、READ_EXTERNAL_STORAGE（maxSdkVersion=32）、READ_MEDIA_IMAGES、READ_MEDIA_VISUAL_USER_SELECTED、VIBRATE 条目与之前相同。
- 额外库权限不会全部显示在 introspection 应用 Manifest 中：expo-network 的主 Manifest 仍声明 ACCESS_WIFI_STATE/ACCESS_NETWORK_STATE，相关文件未改；旧 APK 的生物识别和动态 receiver 权限也没有被新增阻止。本轮不能把 introspection 清单当最终库合并权限全集。
- SecureStore 和 SQLite 的 Config Plugin 注册、依赖与本地存储逻辑保持原样，测试确认插件仍被加载。其完整依赖 Manifest 合并与运行时能力留待下一 APK 回归。
- `modules/photo-temp/expo-module.config.json` 仍注册 PhotoTempModule，`modules/native-config/expo-module.config.json` 仍注册 NativeConfigModule，两个主 Manifest 没有额外权限，本轮未修改模块配置或原生代码。
- 保留 expo-camera、image-picker、media-library 注册、原权限文案与照片权限策略；没有修改 DeepSeek 网络机制、Key 门闩、队列或 SQLite Schema/事务。

### 8. 自动化测试与真实执行结果

安全性：所有测试使用既有 Mock 请求及 mkdtemp 临时数据库/照片；新增测试只执行本地 Expo config introspection，设置 EXPO_OFFLINE=1、EXPO_NO_DOTENV=1。没有运行 prebuild、Gradle、EAS 构建或 APK 安装，没有操作真实用户数据库/照片，没有请求真实 DeepSeek。

#### 相关测试

```sh
node --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON __tests__/android-permissions.test.ts __tests__/native-test-build.test.ts
```

最终退出 0：**8 tests / 8 pass / 0 fail / 0 skip**。新增一项测试内部遍历五种模式，不把循环计成五个测试。

- 修复前新增测试退出 1：默认模式 overlay blocking policy，实际 false、预期 true，证明旧配置缺失阻止规则。
- 开发模式验证普通声明；其他模式验证单个 remove 标记，既有阻止项仍在。
- 普通模式验证相机/相册/网络相关 Manifest Mod 条目保留，native-test 验证既有网络 remove 和空权限申请列表。
- 版本、SecureStore/SQLite/camera/dev-client 注册保持。
- 现有 native-test-build 测试继续验证 preview/single-request 元数据、生产传输隔离及错配拒绝。
- 测试开发中发现 introspection 会把插件自动加入的权限反映到 config.android.permissions；最初只与 app.json 的 CAMERA 比较产生一次预期错误。已改为断言原解析后的五项权限全集，基于修复前实际输出校对，没有通过删减正确权限来迁就测试。

#### 完整检查（均在应用目录运行）

| 检查 | 命令 | 实际结果 |
| --- | --- | --- |
| TypeScript | `npm run typecheck` | PASS，退出 0 |
| ESLint | `npm run lint` | PASS，退出 0 |
| Node | `npm test` | 734 total，732 pass，0 fail，2 skip，退出 0 |
| Jest | `npm run test:ui` | 35/35 suites，355/355 tests，退出 0 |
| 架构审计 | `npm run audit` | PASS，Features/Persistence 边界、production replacements，退出 0 |
| 密钥扫描 | `npm run scan:secrets` | 423 files，无疑似真实 DeepSeek Key，退出 0 |
| 生产 Bundle | `npm run audit:bundle` | PASS，2,916,208 bytes，四个生产替代模块及入口完整、无诊断标记，退出 0 |
| diff 格式 | `git diff --check` | 初始、修改后、报告完成后均 PASS，退出 0 |

两项 Node skip 为既有 `P2-1 budget fixture`、`FIX2 replay fixture`；没有新增跳过。生产 Bundle 检查仅离线导出 JS/assets 至自身临时目录并清理，不生成 APK。临时会话日志为 `/tmp/round2b-*.log`，配置对比 `/tmp/round2b-before-preview.json` 与 `/tmp/round2b-after-preview.json`；这些临时文件不保证跨会话保存，关键结果已记入报告。

### 9. 前几批回归

- 第 1A：健康档案 Node/Jest 测试继续通过；源代码与既有测试哈希保持。
- 第 1B：酒类过滤/食谱助手测试继续通过；推荐规则未改。
- 第 1C：食谱数据一致性/结构化/搜索详情测试继续通过；原始数据、override 和扫描报告未改，原 PARTIAL 数据来源待核事项不属于本轮。
- 第 2A：五图缩略图/主图/完整查看与历史降级测试继续通过；图片展示与存储代码未改。
- 整体 UI、生产 Bundle 替换和原生照片相关自动化测试通过。没有将配置通过等同于 Android 真机功能验收。

### 10. 最终 Manifest 验证是否完成

**未完成本轮新配置的最终 Release Manifest / APK 验证。**

本轮已完成：旧 APK Manifest 直接读取、当前模板来源查证、官方机制及安装 SDK 实现核实、五模式 Expo 配置与 Manifest Mod 检查、完整自动化回归。

本轮未完成：新配置的 app 级 Manifest Merger 输出、新 APK uses-permission 检查、开发/正式客户端真机行为、安装态特殊访问权限状态。没有借旧 APK 或 introspection 对象宣称新包已通过最终验证。

### 11. 下一次统一构建后的必要验收

后续有明确构建授权时再执行，本轮不执行：

1. 使用现有 preview Profile 及完整本轮工作区源码构建；保存实际源码快照/差异、构建元数据与 APK hash，版本是否升级由发布任务决定。
2. 归档 app 级 manifest-merger-release-report/blame 与最终合并 Manifest，核对目标权限被移除及来源。
3. `apkanalyzer manifest print <new-release.apk>`，解析所有 uses-permission（包括可能的 uses-permission-sdk-23），确认 SYSTEM_ALERT_WINDOW 没有任何有效声明；不要只检查 app.json 或带 remove 的中间文件。
4. 与本报告旧 APK 的 12 项基线比较：预期只移除 SYSTEM_ALERT_WINDOW；若其他必要权限变化，逐项解释并暂停发布判断，不机械按 introspection 的六项列表裁剪全部权限。
5. 核对包名、版本、debuggable、allowBackup、ABI、生产元数据和 Bundle 隔离，沿用现有 verify:apk 检查。该脚本当前主要验证元数据/ABI，不能替代权限专项核对。
6. 单独确认 development Profile 仍保留调试能力；真机回归相机/相册/照片持久化、网络/DeepSeek Mock 或授权测试、SecureStore、SQLite、原生照片模块。
7. 如需检查已安装应用，单独读取对应包的权限/AppOps 状态；不把 Manifest 的声明或缺省属性当已授予权限，不清除应用数据。

### 12. 交付边界

最终 **CONFIG_FIXED / RELEASE_MANIFEST_UNVERIFIED**。最小生产配置修改和自动化检查完成；新 Release Manifest/APK 待后续统一构建确认。

保留所有前批未提交变更；未改健康档案、食谱、图片展示、AI/队列/摄入比例、SQLite、动画、Key 或云端架构；没有构建/安装 APK、版本升级、提交或推送。本轮停止，不自动进入第 3 批。


---

<a id="report-round3a-key-gate-performance-review"></a>
## 第 3A 批：Key 门闩与 AI 队列性能专项验证

### 1. 结论与基线

**最终建议：DEFER。保持当前生产实现，暂缓直接缩短门闩；先确定 Key 删除/在途响应语义、补齐并发回归与 Android 取消测量，再单独评审优化。**

等待问题已经确认，不能因等待存在就把费用保护边界当成普通性能锁直接移除。缩短门闩有可行方向，但本轮没有证明新实现安全，也没有用户操作频率或真机耗时数据来认定收益足以覆盖回归风险。本建议不是否认等待问题，也不是宣称用户影响有限。

- 日期：2026-11-14；Node v24.22.1。
- 仓库：`/Users/initial512/Desktop/AI健康APP`；应用目录：`health-ai-app`。
- 开始、结束 HEAD：`95cf99d7b75d2e77ffa8e83d091681e63d7dba5b`。
- 实际版本：`package.json` 为 `0.3.27 / androidVersionCode 43`，版本配置未改。
- 首先执行 `git status --short`、`git rev-parse HEAD`、`git diff --check`，格式检查退出 0。
- 开始已有 18 个 tracked 修改、14 个 untracked 文件，覆盖第 1A、1B、1C、2A、2B 批、原审计材料和测试；全部保留。
- 对全部已跟踪文件及开始时 untracked 文件建立 SHA-256 快照：**852/852 文件结束时内容相同**。本轮工作区只新增本报告；测试工具和合成结果均位于独立 `/tmp/round3a-key-gate`，没有修改生产代码或现有测试。

复核输入：`FULL_CODEBASE_AUDIT_0_3_27.md`、`PERFORMANCE_AUDIT_2026-11-14.md`、`PERFORMANCE_REVIEW_0_3_27.md`、`性能瓶颈实测分析-2026-11-14.md`（均位于仓库 docs/reports），以及根目录 `性能瓶颈分析与优化建议_v1.0.md`。只复核其中与本专项有关的判断，不执行其他优化建议。

### 2. 证据分类与方法

- **CONFIRMED**：当前真实源码或执行中的断言直接支持。
- **MEASURED**：本轮实际执行并记录；下面明确区分虚拟时间和宿主机墙钟。
- **LIKELY**：有源码依据的推断，尚未通过对应界面/设备验证。
- **UNVERIFIED**：缺少运行环境或复现证据。

使用真实 `jobRunner`、`withKeyGate`、Key 保存/删除用例、DeepSeek client、请求仓储和 Node SQLite；测试 helper 提供独立临时数据库、照片目录与内存 SecretStorage。注入 fakeFetch，凭据为固定合成字符串，所有请求均由替身处理，没有读取真实 API Key，也没有调用真实 DeepSeek。

Node mock timers 只接管测试进程内的 setTimeout；deps.now 由同一个虚拟时钟推进。网络结果通过 Deferred Promise 控制。100/5000/15000/60000ms 是**实际执行状态机所观察的虚拟时长**，不是让电脑真实等待这些秒数，也不是 Android 性能数字。宿主机真实 I/O 仍会发生，但只发生在临时目录。

测试通过 `withKeyGate` 排入后继探针，测量当前请求占用门闩至下一 callback 开始的区间；另以 recovery.check 的第二次调用观察 processJob 门闩刚进入后的边界。该边界观察不计极短的入锁前指令/释放微任务开销；虚拟时钟不测量真实 CPU、SQLite fsync 或 Keystore 延迟。

### 3. 完整调用链与四层串行机制

以下路径相对应用目录，行号以本轮源码为准：

```text
useJobQueue.ts:33、:93
  UI 定向请求经 chain.current 顺序执行；同 jobId 用 active 集合去重
    ↓
jobRunner.ts:94–127
  targetRuns 合并相同 jobId 的 Promise
  全局 tail 排队，activeRun / withLocalActivity 登记在途操作
    ↓
jobRunner.ts:160–202
  读取已验证 Key/实例、暂停/网络/配置
  Key gate #1：定向任务授权（180）
  Key gate #2：claimNextJob + Key 一致性校验（198）
    ↓
processJob:285–307
  检查本地照片、prepareImage、构造请求体（在 Key gate 外）
    ↓
Key gate #3：jobRunner.ts:309–453
  配置检查 → reserveRequest 校验实例/预算/任务
  再次配置检查 → callDeepSeekChat
    startReservedMealRequest：短 SQLite 写事务内检查餐食存活并同步调用 start()
      start() 创建 AbortController 超时计时器并调用 fetchImpl
      SQLite 事务随后提交；它不等待 HTTP 响应
    await fetch Promise → await response.text() → HTTP/JSON 解析
    → 取消/失败/送达不明结算或 completeJob
    → 可能的追加结果采纳
    → callback Promise settled，Key gate 才交给下一个 callback
    ↓
doRun:221–234
  累加结果，处理暂停/停止原因（部分处理在 gate 外）
```

四层机制不能混为一谈：

| 机制 | 目的与范围 |
| --- | --- |
| UI chain / active | 单个 Hook 生命周期内顺序执行及重复点击去重 |
| jobRunner tail / targetRuns | 进程内队列顺序；同定向 jobId 返回同一个 Promise，失败不会毒化下一轮 |
| Key gate | 同进程 Key 变更、授权/预留/付费请求的互斥；当前大范围覆盖响应与结果写入 |
| SQLite serialized queue / 写事务 | 单连接 SQL 顺序、条件更新和发送/删餐边界；不是整段网络期间持有数据库写事务 |

`maintenanceLock.ts:18–35` 的 withLocalActivity 登记整轮任务，但不把普通本地操作彼此串行；withMaintenance 关闭准入并等待在途操作。`clearData.ts:49–65` 会先关闭维护准入、取消任务，再等待 drain。本轮没有清除真实数据，也没有改变维护语义。

### 4. 十个核心问题的答案

| 问题 | 当前事实与证据等级 |
| --- | --- |
| 1. withKeyGate 覆盖整个网络请求吗？ | **CONFIRMED**：识别的 processJob 覆盖 fetch、response.text、解析和结果写入；食谱助手 `recipeAssistant.ts:57–105` 也覆盖请求与结算。不能泛化为所有 DeepSeek 调用：Key 验证请求 `keySetup.ts:73–80、103` 在 gate 外。 |
| 2. 什么时候持有？ | **CONFIRMED**：`keyGate.ts:2–7` 中前一 tail 完成后执行 work 起，至其 Promise settle；“调用 withKeyGate”时只是入队，不能把排队时间当持有时间。请求主 gate 起于配置检查/预留之前，照片准备在外。 |
| 3. 怎样释放？ | **CONFIRMED**：work resolve 或 reject 均推进 tail；无显式 unlock。若 fetch/body/本地 await 永不 settle，gate 就不释放。探针异常后下一 callback 仍执行，已有实测。 |
| 4. 超时是否延长 Key 等待？ | **MEASURED（虚拟时间）**：默认 60000ms 超时下，保存/替换/删除都等待 60000ms。超时只 abort controller，没有 Promise.race 的强制 settle；不合作的 transport 在 65000ms 才返回时仍等待至该点。真机取消时延 **UNVERIFIED**。 |
| 5. 在途时删除 Key？ | **CONFIRMED + MEASURED**：deleteApiKey 排在 gate 后，不会主动 abort A。A 可正常完成，之后 Key 删除完成；随后排队 B 没有 Key，不发新请求。删除点击不是同步撤销，也不能撤回已发请求。 |
| 6. 在途时保存/替换 Key？ | **CONFIRMED + MEASURED**：格式检查与付费验证可以在 gate 外进行（测试中 A 与验证请求共两次独立调用）；验证成功后保存排队。旧 A 使用旧 Key 完成，随后保存发布新实例；重新保存相同字符串也会更换实例。 |
| 7. A 在途时 B 等在哪？ | **CONFIRMED + MEASURED**：新照片提交/落库可以完成；识别启动先等 UI chain 或 runner tail，而非已经站在 Key gate 前。B 等待时未获授权、仍 queued；独立 B 运行在 A 超时/取消/网络失败后仍可继续。 |
| 8. 哪些串行为幂等服务？ | **CONFIRMED**：同 jobId Promise 合并、全局 runner tail、claim 状态检查、事务内预算/实例/暂停/存活条件及发送账本共同保护。Key gate 不是唯一幂等机制，也不是数据库外的分布式锁。 |
| 9. 必要安全边界？ | **CONFIRMED**：Key 校验至 reserve/start/发送事务提交之间不允许 Key 变更；费用预算先记录；fetch 同步启动与删餐互斥；已可能发送不得退款或自动重放；结果落库必须核对存活/状态。不能只保留“读一次 Key”就放掉保护。 |
| 10. 可缩短吗？ | **LIKELY**：可将 gate 限于准入、预算预留和发送事务完成，将等待/响应结算放到外面；但必须处理旧响应与新 Key、删除语义、异常/维护、实例化保存竞态。尚无候选实现或安全性验证，不能认定只改几行即可。 |

补充：食谱助手在识别已活跃时先返回 recognition_busy；若食谱请求先持有 gate，后来识别仍可能等待它。该路径由源码确认、现有食谱测试覆盖功能；本轮没有单独给食谱请求做延迟性能采样，也没有修改食谱或第 1B 逻辑。

### 5. 实测等待时间

#### 5.1 成功响应：每格是独立 fixture

A 发出后立即发起操作；Key 验证在这些场景由替身立即成功，故表中 Key 时间主要是**验证后的保存等待**，不包含真实服务的 Key 验证延迟。

| A 响应延迟（虚拟 ms） | 删除完成等待 | 保存同一 Key 等待 | 替换为新 Key 等待 | 后继 gate 探针等待 | 独立 B 准入等待 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 100 | 100 | 100 | 100 | 100 |
| 5000 | 5000 | 5000 | 5000 | 5000 | 5000 |
| 15000 | 15000 | 15000 | 15000 | 15000 | 15000 |

- 每项 **MEASURED（虚拟时间）**；保存/替换行：A fakeFetch=1，Key 验证 fakeFetch=1，共 2；没有把验证请求误算为 A 重发。
- 删除行：A fakeFetch=1，Key 删除后 B=0；B 保持 queued，没有预算或发送记录。
- 独立 A/B 行：A=1、B=1，两个任务分别 completed；重复触发 A 返回同一 Promise，没有第三次调用。
- 门闩边界追踪：三次配置检查均在 t=0（其中第二次是主 gate 开头），后继 gate callback 在 t=5000，观察持有区间 5000ms。精确本地指令/微任务开销未测。
- 无 A 的首次保存：验证延迟 100ms，保存总虚拟时间 100ms，gate 争用 0；不能把“保存 Key”一律描述为在等识别锁。无 Key 时本来也不能启动一个有效的识别 A。

#### 5.2 超时、取消和局部阶段

| 场景 | 测量结果（虚拟 ms） |
| --- | --- |
| 默认超时、合作式 AbortSignal | A 在 60000 退出；独立 B 在 60000 发送 |
| 同上，同时删除 Key | 删除等待 60000，预留保持 delivery_uncertain，不退款 |
| 同上，同时保存同 Key/替换 | 分别等待 60000，验证请求另计一次 |
| 用户在 t=5000 取消 A | transport 立即响应 abort；gate 在同一虚拟时刻结算，B 可继续；取消没有天然要求再等到 60000 |
| 网络在 t=5000 抛错 | gate 释放，B 可继续，A 不自动重发 |
| HTTP 500 在 t=5000 返回 | A 定向单次任务 failed_final；独立 B 继续 |
| fetch 忽略 AbortSignal | t=60000 时删除仍未完成；t=65000 替身返回成功后 A completed、删除才完成；不是硬超时 |
| fetch 已返回、body.text 暂停 | 删除等待 5000，证明门闩不止等响应头 |
| 响应已解析、completeJob 写入暂停 | 删除等待 5000，证明结果持久化也在门闩内 |
| 发出前暂停在 prepareImage，删除 Key | 删除虚拟等待 0；恢复准备后 A=0 次 fakeFetch，无预留记录 |
| 删餐取消在途 A | 删餐虚拟额外等待 0，job cancelled，账本 delivery_uncertain，其他记录不因 Key gate 被堵住 |
| 排队中的 B 主动取消 | A 正常完成；B 返回 cancelled，无授权、无 fakeFetch |

**宿主机墙钟（MEASURED，但不是 Android）**：本次 30 项专项测试总计约 272ms；前九项 Key 操作等待的替身墙钟约 1.02–3.07ms（因为跳过虚拟秒数）。A 在途时 B 照片保存的本地墙钟约 0.63–1.30ms，虚拟时间未推进。发出前删除的本地墙钟约 0.10ms。这些数字只用于说明实验没有真实等待长秒数，不作为移动端性能基准或优化收益。

### 6. 数据库与取消结果

以下是实测代表状态；A/B 为不同餐食，使用生产的手动定向单次预算 allowed=1。表内 attempts 指 ai_jobs.attempts；ledger 为 job_request_attempts.outcome。

| A 结果 | A job / attempts | A 授权 / 剩余额度 | A ledger | B 结果 |
| --- | --- | --- | --- | --- |
| 100/5000/15000 成功 | completed / 1 | granted / 0 | succeeded | completed，1 次调用 |
| 超时 | queued / 1，last_error=timeout | delivery_uncertain / 0 | delivery_uncertain | 独立 B completed，1 次调用 |
| 在途取消 | queued / 1，last_error=cancelled | delivery_uncertain / 0 | delivery_uncertain | 独立 B completed，1 次调用 |
| 网络抛错 | queued / 1，last_error=network | delivery_uncertain / 0 | delivery_uncertain | 独立 B completed，1 次调用 |
| HTTP 500 | failed_final / 1，last_error=server | granted / 0 | failed | 独立 B completed，1 次调用 |
| 准备阶段删除 Key | queued / 0，last_error=cancelled | granted / 1（旧实例） | 无行 | 未发送 A；不存在可用 Key |
| 在途删餐 | cancelled / 1 | delivery_uncertain / 0 | delivery_uncertain | 该 meal deleted_at 设置、revision=2，无食物写入 |

成功 A/B 各生成一个 active food 行，meal revision=2、status=completed；失败 A 没有 active food 行，revision=1，状态与 job 镜像一致；B 成功不受 A 失败污染。该测试使用单食物合成响应，不代表真实识别质量。

取消但已经调用 fetch 不等于取消收费，因此在途取消不返还预留次数。queued + delivery_uncertain 也不表示“自动可运行”；claim 还要求授权 granted、实例匹配和剩余额度。专项在错误后额外调用非定向 automatic run，fakeFetch 次数保持不变。手动 targetJobId 是新的显式启动，可重新授权，不能把它用于证明“自动不重发”。

### 7. 当前安全目的与风险判断

#### 已由源码及测试证明的保护

- `mealRepository.ts:281–294`：Key 身份与暂停/剩余次数/任务存活守卫；事务内扣预算并写 reserved。
- `:332–349`：startReservedMealRequest 在短事务内检查 processing/live 并同步调用 fetch；不 await response。删餐不能在该发送检查与调用之间穿入。
- `:297–307`：可能发送的异常写 delivery_uncertain，保留已扣次数；`:320–329` 只退回确定未发出的预留，最多退一次。
- `:423` completeJob 和失败/取消路径检查任务及餐食状态，晚到结果不复活被删除餐食；现有全套故障/事务/退款测试也继续通过。
- `keySetup.ts:105–129` 保存先持久暂停、再写安全存储/实例/验证标记；失败尽力恢复旧值，不提前放行新 Key。
- `keyGate.ts` 与 runner tail 都在 callback reject 后继续推进；一个正常 settle 的 A 失败不会永久毒化后继任务。

#### 重复收费请求风险

**CONFIRMED**：专项没有发现相同 job 被重复调用 fakeFetch；每个识别任务最多一次，显式 Key 验证另计一次。网络错误、超时、用户取消之后不自动重发，预留账本保守保留。**UNVERIFIED**：替身不能证明供应商实际收费/幂等，不能保证发出的请求被远端撤销，进程间/跨设备语义也不能靠本进程锁证明。

若直接移走 gate 且不保留 reserve/start 原子边界，就可能将旧 Key 与新实例配对、删除后新发请求、退款后重发或错误归类 not_sent；这些是候选优化的风险，不能称为现有已复现漏洞。

#### 另行发现的保存/删除并发边界

**CONFIRMED（应用 API 测试）**：confirmKeySetup 的验证在 gate 外，保存阶段没有“本次操作代次仍有效”的守卫。如下序列已执行：

```text
开始验证 Key（Deferred，尚无识别 A）
→ deleteApiKey 完成，安全存储中 Key 已不存在
→ 验证成功
→ 原 confirmKeySetup 进入 gate，保存并标记 verified
```

对新 Key 与同一旧 Key 分别测试，均能在删除完成后重新保存该凭据。测试没有制造自动识别调用，没有泄漏真实 Key；这不是同一识别请求重复发送，但说明仅依赖 gate FIFO 不能保证“删除使所有先前开始的 Key 保存失效”。

`AiKeyScreen.tsx:71–91、111–118、141–142` 的同一挂载页面有 busy 保护，正常同页操作不允许同时点测试/删除。**LIKELY**：页面离开/重进或其他调用入口可能扩大该竞态，因为验证 Promise 不随本页读取 effect 的清理而取消。**UNVERIFIED**：本轮未执行该跨页面界面复现，不能宣称用户日常路径必然发生。下一轮必须先明确删除/保存的先后语义并补此类测试；本轮仅报告，不修改。

### 8. 对历史审计判断的校正

- “门闩横跨网络”成立，且还包括 body、解析及持久化。
- “所有付费请求全串行”过度泛化：Key 测试不在 gate 内，已测到验证与识别两个 fakeFetch 并存。
- “识别期间所有操作都堵住”不成立：B 照片保存、数据库查询和删餐可完成；本轮也未证明门闩导致 UI 线程冻结。await 等待是操作完成延迟，不等同于帧率卡顿。
- “最多 60 秒”不是硬保证，AbortSignal 不合作或本地 await 卡住都可能延长。
- “取消也释放不了”需要限定：取消本身不直接 unlock，但合作式 abort 使网络 Promise settle 后会立即进入收尾，不必继续等完整超时；非合作式 transport 则不保证。
- “80% 以上墙钟持锁”“典型 5–15 秒”“几十行即可修复”“落盘 <200ms”等没有本轮真机证据；不采纳为实测事实。
- 队列串行有独立的 tail/Hook 边界，缩 gate 不等于开启 2–3 路识别，也不等于提高 A/B 吞吐；本轮不建议顺带并发化识别。

### 9. 可选方案比较

| 方案 | 性能预期 | 并发/Key 删除语义 | 发送、幂等及 delivery_uncertain | 复杂度/回归风险 |
| --- | --- | --- | --- | --- |
| A 保持现状 | 不改善 Key 等待；识别吞吐不变 | 在途 A 先结算再执行删除/替换；现有语义稳定，但删除不是立即撤销 | 原预算/发送边界完整；保守 uncertainty 保留 | 最低；需要如实呈现等待。既有并行验证/删除 API 边界仍需核对 |
| B 只把 callDeepSeekChat 移出 gate | 理论可去除网络等待分量，不提高队列吞吐 | 删除/替换能与旧响应交错，必须定义旧响应是否可入库 | 若把 async Promise 直接 return 出 gate，Promise assimilation 仍会持锁；若发即不管则可能失去发送账本及异常结算，不建议机械搬代码 | 表面小、风险高；本轮没有验证实现 |
| C 明确拆分准入与响应结算 | 预期 Key 写入等待从网络时长变为短准入/安全存储耗时；响应继续等原网络 | 用不可变 key-instance/request token；删除阻止未来发送，已发请求独立结算；旧响应不能暂停/覆盖新 Key 状态 | gate 至少覆盖校验、reserve、startReservedMealRequest 同步 fetch 与事务提交；响应在 gate 外，单次结算和 uncertain 不退款；runner 仍串行 | 中高；需专门回归与界面语义验收，是将来较完整的优化方向 |
| D 保留 gate，用户明确取消识别后再删除 Key | 正常合作式 abort 下可减少剩余网络等待；不能承诺硬上限 | 会改变“删除不取消在途 A”的产品语义，需要明确交互；不应悄悄自动取消 | 沿用现有 abort/uncertainty 保护，不能把已发变 not_sent，也不能自动重试 | 中；需取消、在途计费提示与真机网络验证。仅做等待状态提示更小，但不降低实际耗时 |

所有优化收益均是 **LIKELY/待验证**，没有在本轮实现 B/C/D。C 不需要为了缩 gate 放开队列并发，也不应同时更改 Schema 或退款规则。

### 10. 推荐方案与独立后续计划

最终选择 **DEFER**：当前保留 A；将 C 作为独立候选设计，先补安全契约与证据再决定实施。理由：

1. 已测出 5/15/60 秒模拟等待，但没有真实操作频率、Android SecureStore/网络取消及 UI 完成时间分布，无法按“锁长”直接决定重构优先级。
2. 必要的短锁范围不止一次 Key 读取；reserve/start/commit、已发送异常处理、维护 drain 都必须完整保留。
3. Key 测试已在 gate 外，现存 API 保存/删除竞态提示将来需要代次或实例语义；缩锁会引入更多旧响应/新 Key 交错，不能扩大这个不明确区域。
4. B 等待主要还有独立队列串行边界，缩 gate 的收益集中于 Key 管理等操作，不能承诺识别更快或 UI 更流畅。

独立下一轮如获授权，先完成以下可审阅方案（本轮不实施）：

- 定义删除时刻的线性化点：成功删除应使之前开始、尚未提交的保存操作失效；明确是否允许已发 A 结果完成，而非默认把结果丢弃或重发。
- 定义 request ticket：绑定 jobId、原 key instance、预留 attempt、发送事实；不能在序列化日志中携带 Key。
- 分离准入与 settle：只有在同步 start 以及发送事务 commit 已处理后释放 gate；response Promise 要有异常处理，不能无意被 gate return/await 继续吸收，也不能成为无人结算的 fire-and-forget。
- 旧请求 HTTP 401/402 等不能无条件暂停新 Key；保存/替换及 retest 的操作代次、删除冲突、取消信号须有一致守卫。
- 保持 runner 全局顺序、同 jobId 去重、DB 条件更新、not_sent 一次退款、delivery_uncertain 不自动重放、维护活动生命周期和删餐保护。
- 针对候选 diff 单独跑本报告场景、进程中断/提交失败/晚到结果回放和完整回归，达标后再讨论上线。

### 11. 预期收益及验证方式

C 若正确实现，理论上可移除表 5.1 中 100/5000/15000ms 的“等待 A 响应”分量；不是把 Key 验证本身的网络延迟一并消除。短事务、SecureStore、排队和调度仍有成本；没有本轮证据支持“必然 <200ms”。

验证方法应使用同一批 Deferred fixtures 做前后对照：A response/body/结算暂停时，保存/删除是否在准入完成后即可结束；每个 job 的 fakeFetch 次数、预留与最终账本、旧实例状态、deleted_at/revision 必须与约定一致。单独测量短门闩持有时间和 Key 操作 p50/p95，不用全流程 A 结束时间代替。

Android 独立验证需使用已有测试环境和合成 Key/Mock 服务，不请求真实 DeepSeek；记录设备型号、系统、网络故障、AbortSignal 到 settle 的时差、SecureStore 时间与 UI 完成时间。未授权构建/安装 APK，本轮没有执行这些动作。真实供应商费用、网络传输物理送达、进程被杀后的远端执行仍不能靠客户端取消保证。

### 12. 应新增或固定保留的回归测试

本轮 30 项临时场景可作为下一轮正式回归输入，而不是把当前耗时断言永久固化成产品需求：

- 100ms/5s/15s 成功，60s timeout；标记准入、start、commit、response/body、settle 和 gate 交接。
- 相同 jobId 重复触发与不同 B 入队，明确“照片已保存”和“识别获授权/已发送”的区别；A 正常/失败/取消后 B 的行为。
- 准备阶段、预留后但未 start、同步 start 内、start 后 commit 前、响应后写库前分别取消/删餐/删 Key/替换 Key。
- 每个分支的 fakeFetch 次数、预算、attempt、request outcome；确定未发送只退款一次，可能已发送不得退款或自动重放。
- 删除 Key 对旧已发送 A、待启动 B、旧授权、尚未完成验证/保存的影响；同输入重新保存也要换实例且不复用旧授权。
- 旧 Key 请求迟到 401/402、成功结果、响应解析失败、本地提交失败不能污染新 Key 或重建已删除餐食。
- 取消信号在验证完成后、保存尚未获 gate 时到达；跨页面卸载/重入后 busy 及操作代次保护。
- transport 忽略 abort、response.text 不响应 abort、挂起的 SecureStore/数据库 await；异常 callback 不毒化后继 gate。
- 维护锁先关闭准入、取消、等待 in-flight drain；进程/SQLite 崩溃边界按已有费用保护回放，不能为性能放开自动补发。

尚未做的候选优化测试、UI 跨页面竞态和原生取消测量均为 **UNVERIFIED**，不能以本轮通过数量冒充已验收。

### 13. 执行结果与交付边界

| 检查 | 实际执行结果 |
| --- | --- |
| 临时专项 | 30/30 tests pass，0 fail、0 skip，退出 0；约 272ms 宿主机测试总时长 |
| 现有 Node 全套 `npm test` | 734 total，732 pass，0 fail，2 skip，退出 0 |
| 现有 Jest 全套 `npm run test:ui` | 35/35 suites，355/355 tests，退出 0 |
| `git diff --check` | 开始、过程中、报告交付前通过，退出 0 |
| 原文件完整性 | 852/852 初始文件 SHA-256 相同；无生产代码、现有测试或历史修复改动 |

两项 Node skip 是既有 `P2-1 budget fixture` 和 `FIX2 replay fixture`；本轮没有新增跳过。没有生产代码修改，本轮未重复执行 TypeScript/ESLint/架构/Bundle 等构建检查，也不声称它们在本轮运行过；已有测试验证包含前几批修复的回归。

临时复现工具与命令：

```sh
node --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON /tmp/round3a-key-gate/review.test.mjs
```

- 工具 SHA-256：`e534ea0b296f97261b1e9ffc3274daf1f7ec561238c9287bf207c60d03ce4716`。
- 原始合成结果 `/tmp/round3a-key-gate/results.json`，包含 30 个场景的相对时间、调用次数、job/授权/请求账本/meal/food 快照；未输出实际 Authorization 或真实凭据。
- 结果 SHA-256：`7f1d9a134d4aca47e72c3c31defb55b1ebc44c5539f441c00049619f49712344`。
- 日志 `/tmp/round3a-key-gate/review.log`、`/tmp/round3a-test.log`、`/tmp/round3a-test-ui.log`。临时目录不保证跨会话保存，主要证据及测量边界已记录于本报告；未把临时工具混入生产测试目录。

**DEFER**：确认等待存在，费用安全和并发契约优先；当前不缩锁，候选 C 留给单独授权后的设计/验证。没有调用真实 DeepSeek、使用真实 Key、操作用户照片/数据库、构建或安装 APK、升级版本、提交或推送 Git。本轮到此停止，不自动进入第 3B 批。


---

<a id="report-round3b-startup-sqlite-performance-review"></a>
## 第 3B 批：冷启动与 SQLite 性能专项验证

### 1. 最终结论

本轮为只读专项，**没有修改生产代码、SQL、Schema、配置或既有修复**。最终判断：

- **冷启动全历史同步：DEFER。** 确认位于 ready 前且随历史增长，但当前宿主机证据不支持 P0 定级；稳态不改行，不等同每次重写全库。
- **首页/详情结果快照子查询：OPTIMIZE（独立后续验证候选）。** 本次发现真实查询计划选择造成的历史规模敏感；仅在临时 SELECT 中使用已有索引提示、结果逐项相同，测得可观绝对差值。尚未修改生产 SQL，也不是 Android 收益验收。
- **墓碑残留清理：DEFER，优先采样。** 单批维护确实可使同连接读取等待，部分成本与照片外键检查扫描有关；每 7 天最多一次、批次 50，不能据此宣布每次启动都会卡顿。
- **两条 SQL 心跳、单连接架构、FULL 与 secure_delete：KEEP。** 当前高频心跳不是值得优先修复的瓶颈，可靠性与隐私保护继续保留。
- **原生冷启动/帧率、Hermes 食谱模块实际求值：UNVERIFIED。** 静态导入不能替代运行时证据。

没有将 macOS 数字乘固定系数当作 Android 实测，没有构建 APK 或调用真实 DeepSeek。第 3A 的 SEC-01 单独保留，不在本轮修复。

### 2. Git、版本与证据范围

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

### 3. 启动链：骨架可见与数据可用不是同一个时间点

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

### 4. 每次启动是否全历史同步

**CONFIRMED**：`keyAndMaintenance.ts:97–100` 在无活动队列时每次调用 recoverOnStartup 都传 sweepAllMeals=true；不仅限首次安装或某次升级。useAppBoot 重试/重挂也可能调用，活动识别队列时会跳过，不能简化成绝对每次 UI 重建必扫。

`mealRepository.ts:375–408`：

1. 先通过 state/locked 索引找过期 processing。
2. sweepAllMeals=false 且没有 stale 时直接返回，不开写事务。
3. 冷启动 sweepAllMeals=true 即使没有 stale 也开写事务，执行恢复用的条件 UPDATE，然后调用全历史 syncMealStatusFromJobs。
4. `mealStatusSync.ts:18–41` 扫未删除餐食，按 active food / 最新有效 job 计算镜像；`status IS NOT` 和非 NULL 守卫只更新确实变化的行。

扫描成本随 N 增长，但**全历史扫描 ≠ N 行写入**。应保留费用预留的送达不明恢复、租约恢复和镜像正确性；不能为了缩首屏，把完整恢复直接删掉或无条件延后。

### 5. 数据库与计时方法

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

### 6. SQLite 仓储基准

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

#### 新装与连接重开

5 个全新空库：迁移中位数 2.223ms、范围 2.169–3.158ms；迁移后恢复+prepareStartupState 中位数 0.174ms。这不含原生启动、打开连接、React、Hermes 或首帧。

| 重开连接，n=5 | 已有库 migrate 检查中位数 ms | recover + prepare 中位数 ms |
| --- | ---: | ---: |
| 0-sparse | 0.211 | 0.135 |
| 400-sparse | 0.204 | 0.392 |
| 2000-sparse | 0.209 | 1.462 |
| 8000-sparse | 0.298 | 5.765 |
| 8000-dense | 0.264 | 6.345 |

这些仓储“ready 前子集”未包括 resumeDataClear、真实 Key 读取、原生 DB open、旧待采纳追加的写入或照片恢复；不能和另一报告的整机冷启动时间直接相减。

#### 实际恢复写入和 WAL

changedRows 为 total_changes 增量，含所有表变更/级联，不仅 meals。下面是首次 dirty 修复单次结果；样本前已将临时 WAL checkpoint 至 0。

| 数据集 | 首次恢复 ms | 恢复 stale jobs | 总改行 | 其中 meals | DB 文件前→后 bytes | WAL 后 bytes |
| --- | ---: | ---: | ---: | ---: | --- | ---: |
| 0-sparse | 0.115 | 0 | 0 | 0 | 208896 → 208896 | 0 |
| 400-sparse | 0.513 | 4 | 20 | 8 | 1138688 → 1138688 | 74192 |
| 2000-sparse | 1.611 | 4 | 36 | 24 | 4857856 → 4857856 | 131872 |
| 8000-sparse | 5.566 | 4 | 94 | 82 | 18804736 → 18804736 | 370832 |
| 8000-dense | 9.428 | 160 | 716 | 236 | 18243584 → 18243584 | 1429672 |

随后稳态全历史恢复与单独 sync 的每次写入均为 0，WAL 文件大小不增长。dirty 重置复测的原始样本/改行数、page_count/freelist/SHM 与每阶段文件大小均保存在附件。WAL 分配长度可能因自动 checkpoint/复用保持不变，**不能用“文件没变长”断言没有写页**；本轮零写结论还由 total_changes 和 SQL 改行数支持。

### 7. SQL 计划与热点定位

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

### 8. 独立只读索引选择实验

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

### 9. 维护、事务与排队

| 首次维护动作，n=1 / ms | 空库 | 400 | 2,000 | 8,000 稀疏 | 8,000 密集 |
| --- | ---: | ---: | ---: | ---: | ---: |
| privacy_descriptions_first | 0.037 | 0.077 | 0.252 | 2.625 | 0.484 |
| privacy_tasks_first | 0.059 | 0.134 | 0.633 | 2.141 | 6.249 |
| retention_first | 0.238 | 1.433 | 11.780 | 37.067 | 32.549 |
| retention 实际清理餐数 | 0 | 15 | 50 | 50 | 50 |

首次 retention 修改行数（含级联和最后运行标记）依次为 1, 52, 171, 171, 171。非空每餐只有一张照片，清理餐数用 DELETE meal_photos 的实测行数核对。其后节流路径仅一次 app_settings 读取，30 样本基本在微秒级；描述/任务隐私清理不受 7 天节流，稳态仍检查墓碑但零写行。

#### 实际维护与读取碰撞

在 8,000 稀疏临时库中，连续 5 次强制“到期”，每次仍使用生产默认 50 餐批次；在维护 BEGIN 后立刻排入真实 loadDashboard，事务回调不 await 该 reader，以避免人为死锁。这是可控最不利排队时序，不表示每天/每次启动都做 5 批。

**MEASURED**：读请求排队 33.824–35.452ms（中位数 34.826ms），其自身 readTransaction 执行 11.316–11.547ms。说明维护写事务可推迟异步读取完成，不需要假设整个网络请求占着 SQLite 锁。
另用 Deferred 人工持有写事务 25ms，实际 timer 回调 25.363ms，读请求排队 25.372ms、执行 12.623ms。该探针证明等待与查询执行可分开；**不属于真实业务事务耗时样本，也不是帧率测试**。

`sqlDatabase.ts:37–75` 的读写 API 共用一个 chain：readTransaction 使用 BEGIN DEFERRED 避免写锁升级，但仍与写事务在同一个串行队列上排队。不能照 dashboardRepository 中“不占用写事务排队位”的注释推断读写已并行。Promise.all 只能并发提交需求，不能令同一队列里的 SQL 并行。

对于真实 Expo，SQL 本身经异步原生接口执行；Node 本轮使用同步 SQLite 执行器。排队导致 Promise 完成晚，不等于 JS UI 线程同步阻塞。没有 Android UI/JS thread、Choreographer/Perfetto 帧数据，**UI 卡顿为 UNVERIFIED**。不据此建议读写分连接；那会增加快照、维护、恢复和事务顺序风险。

### 10. 心跳频率与历史报告冲突 A/B/C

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

### 11. FULL、secure_delete、崩溃和费用账本（争议 D）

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

### 12. 食谱是否进入冷启动关键路径（争议 E）

**CONFIRMED**：本轮实际调用当前 metro.config.js 的 getTransformOptions，Android production 参数下返回 `experimentalImportSupport=true, inlineRequires=true`。App 静态 import askRecipeAssistant/RecipeStack，不能据此认定目录数组已求值。

- App 中 useMemo 只创建调用 askRecipeAssistant 的闭包；不是主动提问。
- useRecipeSession 的 RecipeCategory/RecipePick/Exchange 为 type import，运行时擦除；根部状态初始化没有遍历 RECIPES。
- AppRouter 的 RecipeStack 位于食谱路由分支；首页不主动渲染它。
- catalog 的 RECIPES/map、byId，以及 recipeRequest 的目录摘要一旦实际加载相关模块会求值；第 1C 的规范化也属于该模块首次执行成本。

**LIKELY**：当前 inlineRequires 与首次使用位置允许食谱模块延迟求值。**UNVERIFIED**：没有 Hermes 启动 trace/模块求值探针，不能保证具体生产 bundle 下 recipeData.generated 在首屏一定不执行，也不能把 Metro 配置当实测求值时刻。未构建或安装 APK，不为验证而更改 bundle 配置；下一阶段使用已有构建与独立测试包采样。

### 13. 候选优化评估与顺序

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

### 14. Android 后续采样方案

不构建/安装 APK、不读取真实用户数据库的前提下，本轮未做真机测量。后续有独立授权后使用合成测试库及测试构建：

1. 至少低/中档各一台，记录系统/存储/SQLite/Hermes 版本及实际 PRAGMA；分别新进程冷启动、进程内重挂、温启动，区分 OS 缓存，不能只标“冷”。
2. 用 Perfetto/Android Studio 标记进程启动、Activity 展示、JS 首执行、DB open/migrate、recover、prepare、ready commit、首张可用首页卡片；记录 TTID/TTFD 或明确定义的交互时点，采至少 30 次给 p50/p95。
3. SQLite 插桩仅在测试构建，记录 prepare/step/rows、事务 BEGIN/COMMIT、串行队列等待、WAL checkpoint、实际变更数，覆盖 0/400/2k/8k 和任务密集、隐私清理、待采纳追加、中断清除场景。
4. 对真实热点保存 EXPLAIN QUERY PLAN 和统计状态；原/候选数据相同，结果逐行对比。单独采 JS/UI 线程与 missed frame，不能用 Promise 耗时判掉帧。
5. 首屏与维护碰撞、无碰撞分开统计；保持 7 天/24 小时/50 批次策略，观察 UI 等待而不是重复强制维护当日常负载。
6. 在 Hermes 记录 recipeData/catalog/recipeRequest 首次求值点，确认是在 ready/首页之前还是首次进入食谱/提问；Bundle 包含模块不等于模块已执行。
7. 故障测试使用合成数据：进程终止、提交失败、晚到响应；断电耐久性需要独立模型/环境，不能请求真实付费服务作为性能测量。

### 15. 回归、SEC-01 与交付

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


---

<a id="report-round3c-render-image-performance-review"></a>
## 第 3C 批：React 渲染、动画与图像内存专项验证

### 1. 结论、Git 与版本

最终结论：**DEFER（整体性能改造暂缓）**。保留当前稳定实现；将自动滚动阅读策略、动态减少动画和隐藏页面动画列为独立小范围评审候选。尚无 Android 帧率/堆/GPU 证据支持 P0、OOM 或实际泄漏结论，不进行全局 memo 化、图片虚拟化或批量重压缩。

- 日期：2026-11-14。
- 仓库：`/Users/initial512/Desktop/AI健康APP`；应用目录：`health-ai-app`。
- 开始与结束 HEAD：`95cf99d7b75d2e77ffa8e83d091681e63d7dba5b`。
- 实际 package.json：0.3.27 / androidVersionCode 43，未升级版本。
- 首先执行 git status --short、git rev-parse HEAD、git diff --check，格式检查退出 0。
- 开始已有 18 个 tracked 修改、17 个 untracked 文件；第 1A～3B 的代码、测试、报告与原审计材料全部保留。
- 对所有跟踪文件和开始时 untracked 文件建立 SHA-256 快照：**855/855 保持不变**。本轮仅新增本报告与合成测量 JSON；工具放在 `/private/tmp/round3c-render`，没有写入生产组件或原测试目录。

复核五份原始审计：docs/reports 下的 FULL_CODEBASE_AUDIT_0_3_27.md、PERFORMANCE_AUDIT_2026-11-14.md、PERFORMANCE_REVIEW_0_3_27.md、性能瓶颈实测分析-2026-11-14.md，以及根目录 性能瓶颈分析与优化建议_v1.0.md。当前源码与测试优先于旧行号和旧定级。

证据术语：**STATIC** 是当前源码事实，**CALCULATED** 是明确假设下的算术，**MEASURED** 是本轮特定环境执行结果，**UNVERIFIED** 是缺少对应运行时证据。测试 renderer 的提交不是 Android 原生视图提交或实际屏幕帧。

### 2. 验证方法与边界

使用项目 React 19.3.0、test-renderer 1.3.1、React Native Testing Library 和 Jest Expo preset，调用真实组件/Hook。临时 Jest 配置扩展测试根目录，生产源码保持原样。

- NumberText：替换 Animated.timing 的驱动端，显式注入 36/72 个 Animated.Value 样本，真实 listener 和 setState/React 调度仍执行；Profiler 记录 commit。样本数为可控输入，**不是量到设备实际为 60/120Hz**；未等待真实 600ms。
- 打字机：真实 useEffect/setTimeout，以 Jest 虚拟时钟每次推进 30ms，并对 30ms 定时器单独追踪，排除框架/其他动画的定时器。
- 滚动：保留实际 ScrollView 子树和生产 onContentSizeChange，imperative ref 提供可计数替身。renderer 不会自然发出原生布局事件；三次人工尺寸事件只验证调用关系，不冒充原生滚动采样。
- 根组件：真实 App、路由、会话、队列 Hook、仓储和临时 SQLite；通过测试期 Hook/组件包装计数，未改变生产组件结构。使用一次合成餐食和 fakeFetch，reduceMotion 固定为 true，避免将动画帧混入根状态测量。
- 图片：真实 MealResultScreen 和第 2A 的缩略图逻辑，计数测试输出中的 Image 节点；不执行原生解码。
- 资源：只读解析项目 WebP 头、字节数和既有 APK ZIP；不读取用户照片，不重新编码任何资源。

仅一组受控场景执行用于行为计数，不将单次测试时间或 development renderer 的 actualDuration 当发布版性能基准。Android JS/UI thread、Fresco 缓存、GPU、Hermes 模块求值和真实布局事件仍需设备采样。

### 3. 各页面渲染链

```text
App → MoonlightProvider → AppContent
  ├─ navigation / snapshot / records / detail / queue / photo / recipe-session Hooks
  ├─ AppRouter → 当前页面
  │    ├─ home → MoonlightHome → 5 个 NumberText + 原生驱动 MealBar 等
  │    ├─ recipes / recipe → 同一个 RecipeStack
  │    │    ├─ RecipesScreen（FlatList）+ RecipeAssistantDock
  │    │    │    └─ 每条 StreamedReply 自己的 count / timer
  │    │    └─ 可选的 RecipeDetailScreen 覆盖层（列表继续挂载）
  │    ├─ meal → MealRoute → MealResultScreen / PhotoPager / Modal
  │    └─ health → HealthProfileScreen
  └─ RootTabs / HomeCalendar / AlbumBackfill / CameraOverlay
```

STATIC：AppContent 的 Hook 状态变化可以重跑 AppContent 并传递新 props；局部 NumberText/StreamedReply 的状态不会自动向上重跑父组件。创建一个 JSX 元素也不等于该组件一定被渲染：AppRouter 会构造 homeScreen 元素，但食谱路由最终返回 RecipeStack，实测助手开关时 Home render 为 0。

useLocalSnapshot 已用 dashboard/planning JSON 签名跳过不变数据；createLocalReader 串行合并刷新。不能因 data/home/nav 对象引用更新或 React.memo 较少就认定每次心跳重绘所有原生视图。

源码位置相对应用目录：`App.tsx:55–147`、`AppRouter.tsx:50–115`、`useLocalSnapshot.ts:32–52`、`useJobQueue.ts:33–111`、`useRecipeSession.ts:26–83`、`RecipeStack.tsx:19–44`。

### 4. NumberText：更新、提交与清理

STATIC（`src/ui/qingshi/Texture.tsx:7–30`）：

- `Animated.Value.addListener` 每次回调执行 setDisplay(current)，duration=600、Easing.out(cubic)、useNativeDriver=false。
- animation.start 的 finished 回调再设置终值。
- effect 依赖 value/reduceMotion；相同值的普通父渲染不会重新启动动画。
- value=null 显示“—”；reduceMotion=true 直接使用 value。减少动画切换会运行旧 effect 的 stop/removeListener 清理。
- effect 清理先 stop、再 removeListener，保存当前值供后续动画接续；卸载同样清理。
- 组件没有 AppState 后台暂停逻辑。实际后台 JS/Animated 调度由平台环境影响，不能说进入后台已经主动移除 listener；设备行为 UNVERIFIED。
- MoonlightProvider 初始 reduceMotion=true，随后异步读取系统设置并监听设置变化。动画是否启动还取决于数据到达与设置读取顺序，不保证每次冷启动五个数字都播放。

首页实际最多 **5 个 NumberText**（`MoonlightHome.tsx:65、80、94`）：剩余热量、总热量、碳水、脂肪、蛋白质。有未知/加载占位时部分不动画或不挂载；不是无条件同时 5 个。

MEASURED（受控样本）：

| 场景 | 实际 listener 回调 | 测试 Profiler commit 增量 | 父组件 render 增量 |
| --- | ---: | ---: | ---: |
| 单个实例，注入 36 个样本并完成 | 36 | 37 | 0（父组件仅初次 render） |
| 单个实例，注入 72 个样本并完成 | 72 | 73 | 0（父组件仅初次 render） |
| 首页 5 个实例，同一 act 批次注入 36 组样本 | 180 | 37 | 未单独计主页函数，单实例父级隔离已验证 |

终值 callback 在本测试调度中产生额外 commit，所以 36/72 个样本得到 37/73 次 commit；不能把每个 listener 与原生更新做一对一对应。5 个实例的 180 次 listener 被同一批调度合并为 37 次 commit，也不能简单相加为 180 次整页提交。

相同 value 重渲染没有增加 timing 创建次数；卸载实测 stop/removeListener，卸载后继续改变原 Value 不再触发原 listener。减少动画和未知值均没有启动 timing；中途开启减少动画停止旧 listener 并显示终值。局部数值更新测试中父组件没有重跑。以上证明更新与清理机制，不证明掉帧或帧预算超限。

### 5. AI 打字机与自动滚动

STATIC（`RecipeAssistantDock.tsx:25–36、121–147`）：每个 StreamedReply 有独立 count；每 30ms 增加 **2 个 UTF-16 代码单元**，不是 2 个完整自然语言字形。达到全文后才显示推荐卡。网络接口先返回完整答案，打字机只是本地展示，不是模型流式传输。

回复解析器 `recommendation.ts:11、47、70` 截取 300 个代码单元，超过时再追加省略号，因此最大展示长度可能是 **301**。本轮测 20/120/301，不将无限长模型输出作为真实正常 UI 场景。

| 展示长度 | 定时器 tick | 虚拟展示时间 ms | StreamedReply 所在子树 commit 增量 |
| ---: | ---: | ---: | ---: |
| 20 | 10 | 300 | 10 |
| 120 | 60 | 1800 | 60 |
| 301 | 151 | 4530 | 151 |

时间为虚拟时钟，未真实等待 4.53 秒；真实设备负载、后台和事件循环延迟可能延长展示。推荐卡出现的本地延迟也不等于 DeepSeek 响应延迟。

#### 滚动：不能按 tick 数推断

生产代码在 onContentSizeChange 无条件调用 scrollToEnd({animated:false})，没有“用户当前是否贴底”的判断。短文本同一行增长不一定改变内容高度，字体换行、图片/推荐卡和键盘布局也可能触发尺寸事件。

MEASURED：每种回复在测试 renderer 中自然布局事件/自然 scroll 调用均为 0，因为它没有原生布局引擎；每种回复人工注入 3 个尺寸事件，实际生产回调发出 3 次 imperative scrollToEnd 请求，参数均 animated=false。人工滚到历史位置后再给 1 次尺寸变化，仍发出 1 次 scrollToEnd。

这确认了**不区分阅读位置的调用策略**。UNVERIFIED：真机每条回复发生多少次尺寸变化、实际滚动是否完成、是否抢走历史阅读位置以及布局耗时。不能把 151 个 tick 报成 151 次真实滚动，更不能报成“33fps 掉帧”。

#### 清理与页面生命周期

- MEASURED：关闭会话后消息清空，原 30ms 定时器清除，再推进 6 秒没有旧打字 timer 回调；真实卸载同样清理。
- MEASURED：重新打开不恢复已清空消息；真正卸载后重挂有历史的 Dock，seen 使旧回复全文显示、不重播，不再建立 30ms timer。
- MEASURED：初始减少动画设置为 true 时新回复直接全文显示，无打字 timer。
- **MEASURED 边界 1**：回复已经开始后开启减少动画，已显示 2 个代码单元，下一 tick 仍变为 4，timer 继续。reduceMotion 只参与初始 count，没有进入 effect 依赖/运行条件。不能把“初始减少动画可用”泛化成动态切换也会立即停止。
- **MEASURED 边界 2**：实际 RecipeStack 打开食谱详情后仍保留列表/Dock；隐藏的回复在下一 tick 仍从 2 变成 4。导航到食谱详情不是卸载，动画可以在覆盖层下继续；离开整个食谱树才会卸载对应组件。后台没有单独暂停打字的逻辑。
- MEASURED：连续多轮能完成，后续失败通知本身不新建打字 timer。若前两条回复尚未展示完即可发下一问，两条 reply 可以同时持有两个 timer；后续网络失败不会取消前面两个，下一 30ms 有两次回调。它们分别对应已完成的旧答案，不是重复网络请求或泄漏。
- 单条回复的 5 个 tick 中，持有 useRecipeSession 的父组件 render 增量为 0。新消息/发送状态会更新根部会话状态，逐字 count 则局部更新。

#### 展示方案比较（仅建议）

| 方案 | 预计更新量/收益 | 体验及风险 | 本轮判断 |
| --- | --- | --- | --- |
| 保留当前 2/30ms | 最大 301 时 151 tick，已测；原体验不变 | 推荐卡最多约 4.53 秒本地延迟；动态减少动画/阅读滚动边界仍在 | KEEP，待真机采样 |
| 4/50ms | CALCULATED：301 时 76 tick、约 3.8 秒；不等于 CPU 降低约一半 | 速度由约 66.7 变为 80 单元/秒，文字更快且步长明显 | DEFER，先定产品速度 |
| 6/90ms 按块 | CALCULATED：51 tick、约 4.59 秒；减少调度次数，接近原展示总时间 | 节奏可能更阶梯；分词/字形和可访问性需验证 | DEFER |
| 按句/直接全文 | 全文可无逐字 timer；更早出现推荐卡，未测绝对 CPU/帧收益 | 改变等待反馈与阅读节奏；不能缩短真实网络时间 | DEFER，产品选择 |

可以先独立验证“用户读历史时保持位置”和“动态减少动画立即全文”，不需顺带重写 AI 请求、全局状态或整个动画库。

### 6. AppContent 根渲染计数

MEASURED：一次受控 App 流程，真实 Hook/仓储、临时 SQLite、单个 fake 请求；动画设为减少模式。初始首页行是启动累计，其余是每次动作的增量；完整表亦保存在 JSON。

| 动作 | AppContent 函数执行 | AppRouter 执行 | Home 执行 | 整个 App 子树 Profiler commit |
| --- | ---: | ---: | ---: | ---: |
| initialHomeReady | 4 | 3 | 3 | 4 |
| unchangedLightHomeRefresh | 1 | 0 | 0 | 1 |
| unchangedLightHomeRefreshAgain | 0 | 0 | 0 | 0 |
| unchangedFullHomeRefresh | 1 | 1 | 1 | 1 |
| recognitionStart | 1 | 1 | 1 | 1 |
| processingSnapshotRefresh | 1 | 1 | 1 | 1 |
| recognitionSuccessAndRefresh | 1 | 1 | 1 | 1 |
| navigateRecipes | 1 | 1 | 0 | 2 |
| assistantOpen | 1 | 1 | 0 | 2 |
| assistantClose | 1 | 1 | 0 | 2 |
| navigateHome | 2 | 2 | 2 | 3 |
| navigateHealth | 1 | 1 | 0 | 3 |
| healthSaveAndExitCallbacks | 2 | 2 | 2 | 3 |

解释与边界：

- initialHomeReady 包含启动骨架、deps/ready 和快照发布，不是单次首页组件渲染耗时。
- recognitionStart 为调用真实 useJobQueue.runQueue，fakeFetch Deferred 期间记录 running/operations；processingSnapshotRefresh 是主动读一次 processing 状态。当前识别没有逐 token/上传百分比状态流，不能臆造高频“进度帧”。
- recognitionSuccessAndRefresh 包含真实结果落库和 Hook 刷新；只有 1 次 fakeFetch，没有真实请求。
- healthSaveAndExitCallbacks 调用真实页面的 planning.save 与 onExit，用例写入及刷新/返回链真实执行；未逐项填写完整表单，该 UI 合约由已有健康测试回归。
- unchangedLightHomeRefresh 首次出现一次 AppContent 函数执行但 Router/Home 均未执行；稳定后再刷新均为 0。React 可以调用函数后 bail out，不能把函数执行计成所有后代重新 render。
- unchangedFullHomeRefresh 仍有一次 root/router/home；完整元数据读会产生新引用。源码已有 dashboard/planning 去重，结果变化与完全刷新需分别测。
- navigateHome 可能叠加 home effect 刷新；健康页面加载、食谱布局等有子树内部提交，因此整个子树 commit 可以大于 AppContent 执行次数。
- 辅助面板开/关会更新根部 useRecipeSession，确实重跑根和 Router；Home 不在该路由，测得 Home=0。

以上是一次受控开发测试 renderer 的计数，React 调度、异步次序、StrictMode 和真机环境可能改变次数。没有测原生视图 diff 数、UIManager 命令量、Android JS 阻塞、GPU 帧耗时或掉帧。缺少 React.memo 不构成全局优化依据；如果后续真机确认某个昂贵子树，才考虑稳定对应 props 和局部边界。

### 7. 餐食图片：第 2A 修复保持生效

STATIC：MealRoute.tsx:102 使用已有 thumbRelativePath + files.toUri 生成 thumbnailUri；MealResultScreen.tsx:300–302 的 64dp 区域复用 MealThumbnail。它先缩略图，onError 回退主图，再失败显示“不可用”，不再把单独缩略图错误写入主图 broken 状态。

主图和 Modal 继续使用原 uri，不降大图质量；历史 .jpg 缺缩略图能回退，其他扩展名由已有 helper 返回原路径，sources 去重避免反复尝试同一路径。单图没有多图缩略条。第 2A 问题已修复，不能继续列为未修复缺陷。

MEASURED（Image 节点，不是 bitmap）：

| 照片数 | 大图关闭时主图节点 | 缩略图节点 | 大图打开时主图节点 | 移除详情子树后 |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 1 | 0 | 2 | 0 |
| 5 | 5 | 5 | 6 | 0 |

五图时用 onError 验证第一张缩略图回退为对应主图；大图关闭后回到原节点数。主图 PhotoPager 使用 map + ScrollView，确实同时挂载所有主图节点，未虚拟化。Modal 新增节点仍指向已存在的同一 URI，不能推断一定新增一份独立 bitmap。

#### Android 解码路径的实际源码

当前安装 RN 0.88.1：`ImageProps.js:112–135` 说明默认 resizeMethod=auto；`ReactImageView.kt:108、399、458–468、569–579` 中 AUTO 对 local file/content URI 返回 shouldResize=true，并传 ResizeOptions 给 Fresco 请求。主图没有显式 resizeMethod 不等于“必定原尺寸完整解码”。

STATIC 只能确认请求配置；实际降采样比例、解码尺寸、缓存命中、同 URI 是否共享、encoded/decoded/GPU 副本仍是 UNVERIFIED。resizeMode=cover/contain 主要描述展示方式，也不能单凭它认定某个解码分辨率。

#### 理论内存（CALCULATED）

照片持久化配置主图长边上限 2048、缩略图 320（photoStore.ts:33/36），不是本轮量到的用户照片典型尺寸。按同宽高比、单份 RGBA8888 的 width×height×4 估算：

| 假设 | 单张主图 | 五份主图 | 五份缩略图 | 五主图+五缩略图算术值 |
| --- | ---: | ---: | ---: | ---: |
| 4:3，2048×1536 / 320×240 | 12 MiB | 60 MiB | 1.465 MiB | 61.465 MiB |
| 方图，2048² / 320² | 16 MiB | 80 MiB | 1.953 MiB | 81.953 MiB |

若 Modal 额外独立解码一份，4:3 可再加 12MiB；若共享则不应加。这些不是实际峰值，也不是硬上限（GPU/临时缓冲可能额外占用），更不是已测得节省百分比。实际尺寸调整可能显著降低像素分配。

#### 退出后引用

测试确认详情子树移除后 Image 节点为 0；useMealDetail.ts:17–39 仍保留最近一餐 detail 状态及相对路径/结果字符串，离开详情不主动 setDetail(null)。这是有界的最近记录引用，不是已经证明的像素缓存泄漏；该 Hook 不存 bitmap。usePhotoCapture 保存/关闭流程会清理 pending/cameraPhoto，clearResult 只清 resultMealId。

不能从 JS URI 字符串或节点卸载推断原生 bitmap/GPU 已立即释放；缓存可能按自身策略驻留。真实 native heap/graphics/Java heap 连续进出页面后是否回落、是否持续增长均 UNVERIFIED，没有 OOM 或泄漏证据。

### 8. 食谱封面与静态资源

MEASURED：只读检查全部本地 WebP 头和字节，并以 SHA-256 在已有 0.3.27/vc43 APK 中匹配每张内容（APK 文件名已资源重命名，不能只搜索 recipes 字样）。

- 321/321 封面均为 **720×720**。
- 源文件总计 **24,479,644 bytes = 23.346 MiB**；中位数 77,774 bytes，范围 37,220–105,942 bytes。
- 321/321 在旧 APK 唯一匹配，总 ZIP 载荷 24,479,644 bytes，均为 STORE，压缩条目大小等于文件大小；WebP 自身已经编码压缩。
- 旧 APK 总大小 60,649,638 bytes，封面载荷约占 **40.36%**。这是资源载荷占比，不是移除后 APK 减少量的精确承诺，也不是安装后内存比例。
- APK SHA-256：`de851ee447c87c7f59dfd236e15e40c5fd05f3c357acc44dda542210ee92b261`。旧 APK 构建元数据与当前工作区不同，未重建；只对稳定资源内容匹配，不冒充新包验收。
- 当前本地 assets 目录合计 25,756,873 bytes（不含 node_modules 字体等所有构建输入）；recipeData.generated.ts 源文件 598,299 bytes，不能直接当 Hermes 运行时堆或 APK 字节增量。

CALCULATED：一张 720² 单份 RGBA 为 2,073,600 bytes（1.978MiB）；如果全部 321 张同时以原尺寸单份 RGBA 驻留，算术为 665,625,600 bytes（634.790MiB）。**这是反事实示例，不是实际运行时分配或峰值。**

STATIC 加载边界：recipeCovers.generated.ts 是静态 require 映射，不等于把每个图都解码。RecipesScreen.tsx:193–210 使用 FlatList、windowSize=5、resizeMethod=resize 和显示尺寸；测试 renderer 的布局不等于真机 viewport，不能拿测试中节点数量推算真实窗口缓存。打开食谱详情时列表保留挂载，详情额外使用对应封面（同资源可能共享缓存）。详情显示边长为 min(width×0.7,320)dp，720px 是否足够/过大还取决于密度与视觉要求。

第 3B 已核对 inlineRequires=true；本轮没有构建 Bundle，也没有 Hermes 模块求值 trace。静态资源全量入包是事实，首次求值时刻/启动解码量是另一问题，继续标 UNVERIFIED。未建议把 321 道离线食谱改成 RAG/云端或重压全部封面。

### 9. 历史报告判断的纠正

| 旧说法 | 本轮证据与修正 |
| --- | --- |
| 首页只有 4 个 NumberText | 当前完整数据最多 5 个；另一原报告已指出 5 个，应统一 |
| 5 个动画的 setState 总数等于整页 commit/掉帧数 | 受控 180 callbacks 是 37 次子树 commit；局部更新不重跑父级；原生变更未测 |
| AI 打字每帧都 scrollToEnd，33 次/秒即 33fps 掉帧 | 33.3 是定时器目标频率；滚动依赖真实内容尺寸事件，实际数量和帧耗时未测 |
| 切换到食谱详情会卸载助手并清理 | 当前 RecipeStack 保留列表，已测隐藏回复继续；真正卸载才清理 |
| 减少动画全程都支持 | NumberText 会响应切换；StreamedReply 初始支持，但中途开启仍继续 |
| AppContent 每次更新都重绘全页/所有原生视图 | 路由/快照有更新范围与签名去重，轻量稳定刷新为 0；render/commit/native update 要区分 |
| 64dp 缩略图仍直接用 2048 主图 | 已由 2A 修复；当前回退路径使用主图是兼容策略，不是缺陷残留 |
| 五个主图节点必然解码约 63MB 并导致 OOM | 节点数已测，实际解码未知；当前 Android AUTO 本地源有 resize 请求，理论 RGB(A)不能当实测峰值 |
| 24MB 封面全入包就是24MB/全部RGBA运行时内存 | 24.48MB 字节载荷已核实；解码与缓存按需，FlatList windowSize=5 已存在 |
| V8 模块求值乘3–6即可得 Android 阻塞时间 | 不采用固定倍率；Hermes 时机和耗时仍需独立测量 |

### 10. 候选优先级、收益与风险

| 候选/判断 | 触发及证据 | 收益和不确定性 | 成本/回归风险 | 何时实施 |
| --- | --- | --- | --- | --- |
| 自动滚动的阅读位置策略：OPTIMIZE 评审候选 | 每次尺寸变化都请求到底；模拟手动阅读后仍请求，STATIC+MEASURED | 可避免不必要滚动/阅读跳转；实际调用和耗时需设备测，不保证帧收益 | 小中；底部阈值、键盘/换行、读屏、历史恢复要保持 | 先确认产品阅读规则与真机复现，再独立修复 |
| 打字中动态减少动画：OPTIMIZE 评审候选 | 切换设置后仍 tick，已复现 | 对该状态可免剩余 timer/延迟；是动态可访问性边界，不是 P0 性能证据 | 小；动态展开全文、推荐卡和文本变化需回归 | 可单列需求评审，不搭便车改 AI |
| 隐藏页/后台暂停打字：DEFER | 食谱详情覆盖下继续，后台行为仅源码无暂停 | 隐藏时减少 tick；实际 CPU/能耗未知；暂停可能使返回后推荐卡更晚 | 中；保留会话/导航/暂停恢复/中途设置语义 | 先采隐藏时长与消耗，再定暂停还是全文 |
| NumberText 降频/格式去重：DEFER | listener 确实逐样本 setState，局部提交；未测掉帧 | 格式化后重复值可不更新，或降低回调；实际节省依赖目标值、easing、显示精度，不能宣称固定比例 | 中；可能恢复旧阶梯感、破坏连续变化/分组格式/减少动画 | Android trace 证明它占帧预算再做小范围对照 |
| 打字按块/全文：DEFER | 最长151 tick和推荐卡本地延迟已测 | 预计减少 timer/等待，网络不会更快；方案5有算术，CPU收益未测 | 中；节奏、推荐卡可达性、旧会话回放变化 | 产品选定体验并采样后实施 |
| AppContent 全局 memo/Provider 重构：KEEP现状 | 状态会使root重跑，但局部动画不向上传播，已有轻量去重 | 没有证明哪个全局边界足够昂贵；绝对收益未知 | 高；引用稳定/陈旧回调、路由/队列/档案行为风险 | 不按 memo 数量立项，先定位具体慢子树 |
| 五图分页/图片库替换：DEFER | 五个主图节点同时挂载属实，实际缓存内存未知 | 懒挂载可能减少源请求/像素驻留，也可能只影响少量共享缓存；无实测收益 | 高；首末索引、滑动吸附、完整查看、缺图降级、五张上限均需保留 | 有 native 内存峰值/持续增长证据后，先考虑小范围挂载策略 |
| 封面资源优化：DEFER到离线视觉对照 | 约23.35MiB、占旧APK40.36%载荷已测 | 有包体优化空间；改分辨率/质量后的编码字节收益未知，不能按像素比例估包体 | 中；321映射/透明边缘/高密度详情质量，离线浏览稳定性 | 先对少量代表样本评估质量、尺寸和字节，不自动全量重压或云化 |

整体不把任何一项定为已证实 P0。第 3A SEC-01 与第 3B 快照 SQL 计划候选仍按各自报告保留，未在本轮修复或降低优先级。

### 11. Android 独立测量方案

本轮没有连接真机采样、构建或安装 APK。后续独立授权后使用合成照片/测试数据、已有适配构建：

1. 固定设备/系统/刷新率、冷暖缓存和 release 环境；至少低/中端分别采30次交互，以 Perfetto/Choreographer/JankStats 或 Android Profiler 区分 JS、UI、RenderThread 与 missed frame。
2. 用测试构建 React Profiler 记录 NumberText/StreamedReply/AppContent 的 render/commit/actualDuration；同步记录 Animated listener、30ms timer、真实 onContentSizeChange/scrollToEnd，区分本地绘制延迟和网络等待。
3. 覆盖 5 数字变/不变、快速连续新值、初始/动态减少动画、页面离开/返回、后台/恢复；测 listener/timer 存活数量及可见更新，不能只看 React render 数。
4. 20/120/301 回复、多轮并行动画、网络失败、阅读历史、键盘、内容换行、食谱详情覆盖/退出；记录真正自动滚动次数和位置变化。
5. 单图/五图、主图/Modal、正常和缺失/损坏缩略图、旧格式；采 Java/native heap、graphics、实际解码尺寸、缓存命中、纹理和 RSS。重复进入退出30轮，区分缓存平台期和持续增长；同URI共享与GC回收单独核对。
6. 封面首开/滚动/详情采真实 Image 节点与缓存；将包体ZIP载荷、安装占用、JS模块求值、像素内存四项分开，不把地图require当解码记录。
7. 所有对照保持现有视觉/交互、五图顺序、索引、读屏、健康/食谱/队列契约；测不出收益就保留现状，不为理论百分比牺牲稳定性。

### 12. 回归与完整性

| 实际执行 | 真实结果 |
| --- | --- |
| 临时 React 专项 | 14/14 tests，4/4 suites，退出0 |
| 相关 Jest：premium-ui / recipes / meal-result-slot / meal-completion-app | 122/122 tests，4/4 suites，退出0 |
| 现有全量 Node：npm test | 734 total，732 pass，0 fail，2 skip，退出0 |
| 现有全量 Jest：npm run test:ui | 355/355 tests，35/35 suites，退出0 |
| 资源检查 | 321 WebP尺寸解析、321 APK内容唯一匹配，退出0 |
| git diff --check | 开始、过程中、交付前通过，退出0 |
| 初始文件SHA-256 | 855/855相同 |

Node两个skip为既有 P2-1 budget fixture、FIX2 replay fixture。本轮没有新增跳过、修改原断言或改变生产代码；前几批健康适用性、酒类过滤、食谱一致性、图片URI、权限配置回归继续通过。

临时工具开发过程也有失败：外部Jest根目录初始moduleDirectories优先级误选jest-util旧版本；随后改用modulePaths回退。ScrollView替身初始展开RN懒加载导出导致原生模块缺失，改为保留描述符；测试实际RecipeStack时补全session接口和ScrollView.Context。曾误从仓库根目录启动Jest，应用目录重跑成功。对定时器最初混计框架动画/调度器，之后只追踪本目标30ms timer；未把这些工具问题当产品缺陷，也未通过改变生产行为掩盖失败。

生产代码未改，本轮未重复运行TypeScript/ESLint/架构/密钥扫描/生产Bundle检查；不声称这些检查本轮执行。没有读取用户照片/数据库，没有使用真实Key或DeepSeek请求，没有构建安装APK、升级版本、reset/clean/stash或提交推送。

### 13. 交付与保留事项

测量附件：[ROUND3C_RENDER_IMAGE_MEASUREMENTS.json](ROUND3C_RENDER_IMAGE_MEASUREMENTS.json)，包含受控计数、节点、321张尺寸与APK匹配条目。全部为代码/静态资源及合成输入，未包含真实用户图片或凭据。

临时复现命令（应用目录）：

```sh
node node_modules/jest/bin/jest.js --config /private/tmp/round3c-render/jest.config.cjs --runInBand
python3 /private/tmp/round3c-render/resources.py
```

工具位于独立临时目录，不保证跨会话长期保留；主要计数/证据已写入附件和本报告。测量JSON SHA-256：`00655211d8c6d4ab3d4354913fd2909fa30a769040bd48f158674e904c593619`。

SEC-01保留为Key验证/删除API并发语义事项；第3B的结果快照SQL选择和维护事务仍是独立候选。本轮不修改它们，也不因本轮测试通过改变第1C/2B/3A/3B既有未验证状态。

**最终 DEFER：先补Android帧、真实滚动及图像内存证据，再决定性能修改；当前动画、根结构和图片方案保持。** 对已复现的阅读/动态减少动画边界可另行做小范围评审，不能捆绑成全局性能重构。本轮完成后停止。


---

<a id="report-round4a-key-delete-race-fix"></a>
## 第 4A 批：SEC-01 Key 删除/保存竞态修复

日期：2026-11-14。最终状态：**FIXED**（应用层状态一致性修复及本地自动化验收完成；Android 真机行为尚未验证）。

### 1. Git、版本与工作区保护

- 当前 HEAD：`95cf99d7b75d2e77ffa8e83d091681e63d7dba5b`，与历史审计 HEAD 相同。
- 实际版本读取 `health-ai-app/package.json`：`0.3.27` / `androidVersionCode: 43`；版本与构建配置未修改。
- 开始时执行 `git status --short`、`git rev-parse HEAD`、`git diff --check`，最后一项退出码 0。此前 18 个已跟踪修改、19 个未跟踪文件均保留，包括 1A～2B 修复及 3A～3C 报告和测量数据。
- 开始时对 857 个已跟踪/未忽略文件建立 SHA-256 快照 `/tmp/round4a-baseline.json`。最终其中 853 个完全不变；变化的 4 个已有文件为本轮的 `keySetup.ts`、`keyAndMaintenance.ts`、`keyNotice.ts` 和 `ui/ai-key-confirmations.test.tsx`。另新增有效性守卫、并发测试和本报告。
- 没有 reset、clean、stash、提交、推送、APK 构建/安装或版本升级；未操作真实用户 Key、数据库、照片或健康档案。

### 2. 修改前的正式失败测试

先新增正式测试 `health-ai-app/__tests__/key-setup-race.test.ts:50`，此时未修改生产代码。使用生产 `confirmKeySetup` / `deleteApiKey`、临时 SQLite、内存 SecretStorage 和 Deferred fakeFetch。

运行目录 `health-ai-app`，命令：

```sh
node --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON __tests__/key-setup-race.test.ts
```

实际结果：**退出码 1；1 项失败，0 项通过**。

```text
启动已同意的 Key 验证 → fakeFetch 等待
deleteApiKey 完成 → SecureStore 为 0 项
释放成功响应 → 旧 confirmKeySetup 完成
断言 late verification must not restore deleted credentials
实际 3 !== 预期 0
```

三项分别是凭据、Key instance 和 verified 标记。确认 SEC-01 在当前工作区仍然存在，而非仅引用旧报告。

边界复查还发现：仅在删除开始时推进代次，会漏掉“SecureStore 删除等待期间才启动的验证”。先补正式测试 `key-setup-race.test.ts:361`，单项运行得到 **退出码 1，实际 verified / 预期 superseded**，再补删除结束时的失效边界。该中间实现没有作为最终结果交付。

### 3. UI 可达性与生命周期验证

真实页面位于 `src/features/me/AiKeyScreen.tsx`，不是任务描述中的 `features/ai` 目录。

**CONFIRMED：**

- 页面 `agree` 使用组件本地 `busy`；替换/删除按钮受 busy 限制，确认框的取消按钮及 `onRequestClose` 在 busy 时不能关闭。
- `AppRouter.tsx:80` 将页面作为当前路由渲染；页面重建会重新初始化本地 busy。
- 验证调用没有传入页面生命周期 AbortSignal；已有读取状态 effect 的 active 清理不取消已同意的 Key 验证。组件卸载本身不会撤销验证 Promise。
- 新增真实组件测试：点击替换、输入合成 Key、同意验证；确认忙碌时取消和 requestClose 无效；外部强制卸载并重新挂载页面后，删除可以完成；旧验证成功返回为 `superseded`，SecureStore 仍为空，fakeFetch 总共 1 次。
- 另一个保持挂载的组件测试通过应用 API 删除，验证返回后页面显示“Key 操作已失效，测试结果未保存。请重新读取当前状态。”，不显示“测试成功，Key 已保存”。沿用既有 reload/onChanged 刷新机制。

**边界：**强制卸载/重挂载是生命周期模拟，不是证明普通用户能穿过 busy 原生 Modal 点击返回。尚未在 Android 上复现正常导航、Activity 重建或后台恢复触发该交错；不能将其报告为日常 UI 必然可达。应用 API 的失败复现独立成立，修复不依赖同页 busy。

### 4. 根因与原有安全边界

调用链：

```text
AiKeyScreen：用户同意
  → confirmKeySetup / retestSavedKey
    → exclusive：本进程同时只允许一个验证操作
    → 读取现有状态
    → testDeepSeekKey / callDeepSeekChat：验证 HTTP 在 Key gate 外
    → withKeyGate：暂停标记、SecureStore 保存/实例、verified 标记、解除暂停

deleteApiKey
  → withKeyGate：持久暂停 → SecureStore remove → 清理临时暂停
```

原来的 gate 只能串行化已进入它的工作，不能使尚在网络等待中的验证失效。保存分支没有删除代次检查，沿用验证开始前读取的 `existing`；临时失败的首次保存分支也会写回未验证 Key。重测成功原有“Key 文本相同”检查不足以表达删除边界，重测确定失败写暂停的分支原来还在 gate 外。

SecureStore 原有 `save` 会先发布 pending、清 verified、写 Key、发布随机实例；`remove` 先 pending，再清 Key/verified/instance。本轮没有改变这些格式和顺序。

### 5. 最小修复与并发语义

新增进程内代次守卫 `keySetupValidity.ts`，与本进程全局 Key gate / exclusive 的作用域一致。使用同一 SecureStore 的 AppDeps/适配器重建也不能绕过它。计数不含凭据，不写 SQLite 或 SecureStore。

1. 确认设置或重测在第一个异步读取前捕获当前代次。
2. `deleteApiKey` 取得现有 gate 后，在删除开始时推进代次，并在 `finally` 退出前再次推进。前者使既有操作失效；后者覆盖删除等待期间启动的操作，成功和失败均生效。
3. 验证发 HTTP 前在联网检查返回后检查有效性，防止已失效操作继续发送。
4. 验证返回后检查代次；成功保存、首次暂时失败保存、重测成功和重测确定失败写暂停，都在原有 gate 内、任何写入之前再次检查代次及 AbortSignal。
5. 失效返回独立的 `superseded`，不写凭据、不 markVerified、不修改暂停、不授予费用预算。UI 使用与其一致的提示。

**明确的顺序：**

| 顺序 | 最终语义 |
| --- | --- |
| 保存提交先取得 gate，删除后取得 | 保存先完成，随后删除清空凭据；旧保存不能越过删除回写 |
| 删除先取得 gate，旧验证后提交 | 旧提交代次失效，返回 superseded |
| 验证在删除等待 SecureStore 期间启动 | 删除退出时再次失效，不能随后保存 |
| 删除失败或部分完成 | 旧操作仍失效；不伪装删除成功；保留已有暂停/存储失败语义，用户可重试 |
| 删除后重新明确设置，旧验证已退出 | 新操作捕获新代次，正常验证保存 |
| 旧验证仍未退出时并发设置新 Key | **保留现有 busy**；不发送第二次验证。旧流程退出后须明确重试，不自动排队或补发 |
| 删除后同一 Key 文本重新明确保存 | 正常建立新实例；不复用旧实例及其授权 |
| API AbortSignal 在提交前已中止 | 不提交；原有请求前取消仍保留 rejected/cancelled 契约；晚成功或等 gate 时取消返回 superseded |

保持“同时一个验证”意味着没有两个被接受的旧/新验证相互覆盖的窗口；专项明确测试并发新操作为 busy，再显式重新设置，而不是悄悄引入并行验证。若 transport 不合作、旧验证一直不 settle，busy 仍可能持续，这是既有等待行为，本轮没有优化。

代次最后检查是提交的准入点；取得 gate 并开始写入后的操作仍按原有提交/失败恢复流程结束。没有新增中途回滚或承诺任意时刻 AbortSignal 都能撤销已发 HTTP。

### 6. 修改文件与行号

下列路径相对仓库根目录，行号为本轮最终源码：

| 文件 | 位置 | 修改 |
| --- | --- | --- |
| `health-ai-app/src/application/keySetupValidity.ts` | 1–10 | 新增进程内代次，无持久格式变化 |
| `health-ai-app/src/application/keyAndMaintenance.ts` | 20、22–36 | gate 内删除开始/退出均失效旧操作 |
| `health-ai-app/src/application/keySetup.ts` | 37、74–77、103–113、143–148、160–184 | 失效结果；请求前及各写入前有效性检查；重测确定失败纳入原 gate |
| `health-ai-app/src/features/me/keyNotice.ts` | 21–22 | 失效结果提示 |
| `health-ai-app/__tests__/key-setup-race.test.ts` | 1–394 | 新增 32 项并发/账本回归测试 |
| `health-ai-app/__tests__/ui/ai-key-confirmations.test.tsx` | 120–179 | 新增 2 项真实组件测试 |
| `docs/reports/ROUND4A_KEY_DELETE_RACE_FIX.md` | 本文件 | 交付报告 |

`keyGate.ts`、`jobRunner.ts`、DeepSeek client、SecureStore 实现、Schema、请求预留/发送事务均未修改。AiKeyScreen 本体没有修改，也未新增费用、授权或 Diff 弹窗。

### 7. 修复前后行为

| 情形 | 修复前 | 修复后 |
| --- | --- | --- |
| 删除后旧验证成功 | 可保存并恢复 verified | superseded，三项安全存储均空 |
| 首次验证暂时失败，删除后迟到 | 可保存未验证 Key 并写暂停 | 不保存、不改暂停 |
| 重测返回确定认证失败，与删除交错 | 可能在删除后重新写 auth 暂停 | 写入在 gate 内受代次保护 |
| 删除期间才开始验证 | 没有覆盖删除区间的失效边界 | 删除退出时统一失效 |
| 正常验证/替换失败/同 Key 保存 | 既有业务规则 | 保持；失败不覆盖有效凭据，同 Key 保存更新实例 |
| 删除期间有已发送识别请求 | 等现有识别 gate 结算后删除 | 保持；不取消既有结算、不返还不确定请求预算 |

### 8. 并发专项与异步顺序测试

正式应用层测试采用 Deferred 和真实临时 SQLite；超时使用 Node 模拟定时器，不真实等待 30 秒。32 项新增测试与原有 `keySetup.test.ts` 22 项合计 **54/54 通过**（退出码 0）。组件文件 **7/7 通过**，其中本轮新增 2 项。

| 测试族 | 执行结果 |
| --- | --- |
| 原始“删除完成 → 旧成功回写” | 修复前失败；最终通过 |
| 首次设置/替换，迟到成功、401、500、网络异常 | 8 个组合均 superseded，存储为空、暂停为空 |
| 旧验证与并发新设置 | 新设置 busy，只有旧验证一次 fakeFetch；旧退出后新设置正常；无自动补发 |
| 正常新 Key 保存、同 Key 再保存、先保存后删除、先删除后保存 | 均通过，同 Key 的实例确实更新 |
| 重测迟到成功、auth、server | 不恢复 verified，不写过期暂停 |
| 成功已准备提交，但删除排在 gate 前面 | gate 内复核阻止回写 |
| 首次 server 失败/重测 auth 失败已准备提交，删除排前面 | 均不会越过删除写暂停/存储 |
| 删除完全失败/部分存储删除失败 | 旧成功均失效；失败可见、保持暂停；重试删除可完成 |
| transport 已发送，取消后仍返回成功 | 不保存；调用数仍为 1，不宣称 HTTP 未发送 |
| 验证成功等 gate 时取消 | 不提交 |
| 重建 SecureStore adapter 后删除 | 旧操作仍失效 |
| 联网检查挂起期间删除 | 验证 fakeFetch 为 0 |
| 设置/重测 timeout 在删除后返回 | 均不写回未验证状态 |
| 删除等待期间启动验证，删除成功/失败退出 | 均 superseded，覆盖双边界 |
| 识别已在途：成功/网络异常/超时后删除 | 结算保留且只调用一次，后续队列不再用旧 Key 发送 |
| 识别尚在 prepareImage 时删除 | fakeFetch 为 0，账本无预留行，预算未扣 |
| 删除后明确验证新 Key，运行旧授权队列 | 只产生两次明确验证，零识别请求；不继承旧实例授权 |
| UI busy、外部卸载重进删除、挂载页面失效提示 | 真实组件断言通过；不冒称真机普通跨页已复现 |

专项命令：

```sh
node --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON __tests__/key-setup-race.test.ts __tests__/keySetup.test.ts
npm run test:ui -- --runTestsByPath __tests__/ui/ai-key-confirmations.test.tsx
```

### 9. 凭据、实例、授权与请求账本

**MEASURED（本地 Mock/SQLite，不是远端收费实测）：**

- 删除成功后检查 `SecretStorage.dump()` 为空；Key、verified 标记、instance 原始项均不存在，`verifiedAt/verifiedInstance` 均 null，页面状态 none。
- 替换认证失败前后原始 SecureStore Map 完全相同，包含原 instance 与时间戳。相同 Key 明确再次保存会生成不同实例。
- Key 验证本身没有写 `job_request_attempts` 或给历史照片补授权。
- 两个已授权餐食场景：A 已发送、B 排队。删除先等待 A 结算；A 成功时唯一 ledger 为 succeeded，授权 granted，原 3 次预算剩 2；A 网络/超时则唯一 ledger 为 delivery_uncertain、授权 delivery_uncertain、剩 2，不退款。
- B 的授权仍保留原实例及 3 次预算，未预留或发送。删除后重复 automatic run 不增加 fakeFetch；新 Key 验证成功也不把 B 的旧授权转到新实例。
- A 成功时餐食仍 completed，食物行仍为 1；删除 Key 不清除已完成识别结果。
- 网络失败、超时并未误标为 not_sent；已经调用 HTTP 的取消也仍记录为已调用一次。
- 测试检查内存日志不包含合成凭据原文，并使用既有泄露扫描检查数据库；已有“Key 不进日志和数据库”测试继续通过。未读取真实 Key。

### 10. 重复请求风险与兼容性

**CONFIRMED：**没有新增自动请求、重试、任务并发或预算转移。验证仍须既有用户同意，且全局 exclusive 保持；失效结果不是重试指令。每个识别场景 fakeFetch 为 1 次，预发送删除场景为 0 次；明确的旧验证/新验证为各 1 次。

Key gate 原有范围不变，删除仍可能等待已经发出的识别请求及其持久化。请求幂等、FIFO、发送事务、预算、超时和 delivery_uncertain 的生产实现均未改动。未声称取消远端收费，也未用假响应证明供应商是否收费。

没有数据库迁移、Key 存储格式变化或历史目标/食物/照片修改。代次只保护本 JS 进程的异步回调；进程终止后旧 Promise 不再运行，因此不需要为本问题持久化代次。跨进程写入不是当前进程内 gate 的保证范围。

### 11. 第 1A～3C 批保持情况

| 批次 | 本轮结果 |
| --- | --- |
| 1A 健康档案 | 所有既有变更逐文件 hash 不变；Node/Jest 全量回归通过 |
| 1B 酒精过滤 | 规则与测试 hash 不变；全量回归通过 |
| 1C 食谱一致性 | 数据/override/结构化规则、扫描与报告不变；全量回归通过。原报告 PARTIAL 的未核实来源不因此升级为 FIXED |
| 2A 图片资源 | 展示和测试 hash 不变；五图、回退等既有测试包含在 Jest 全量通过中 |
| 2B Android 权限 | 配置及检查 hash 不变，Node 全量包含配置回归。仍为 CONFIG_FIXED / RELEASE_MANIFEST_UNVERIFIED，本轮没有构建或验证最终 APK |
| 3A | 原报告和测试材料保留；本轮只修复其中 SEC-01，不实施门闩缩锁建议 |
| 3B | SQL 查询、配置、调查报告及数据不变；结果快照 SQL 优化候选继续保留，未实施 |
| 3C | UI/动画、资源和调查报告/数据不变，继续保留真机测量边界 |

### 12. 完整自动化检查记录

环境：macOS / Node `v24.22.1`；项目已有 Node SQLite、Jest/React Native 测试适配器。先审查脚本：Node/Jest 使用临时数据与注入 fakeFetch；架构与密钥扫描只检查项目文件；Bundle 审计使用离线生产 Metro export 到临时目录并清理，不构建 APK，不访问应用用户数据。

最终生产代码确定后重新完整执行，所有退出码如下：

| 检查 | 命令 | 实际结果 | 退出码 |
| --- | --- | --- | --- |
| TypeScript | `npm run typecheck` | 通过 | 0 |
| ESLint | `npm run lint` | 通过 | 0 |
| Node 完整测试 | `npm test` | 766 总项：764 通过、0 失败、2 既有跳过；16 suites | 0 |
| Jest 完整测试 | `npm run test:ui` | 357/357，通过 35/35 suites | 0 |
| 架构审计 | `npm run audit` | Features/Persistence 边界及生产替换通过 | 0 |
| 密钥扫描 | `npm run scan:secrets` | 扫描 425 文件，未发现疑似真实 DeepSeek Key | 0 |
| 生产 Bundle | `npm run audit:bundle` | 2,917,618 bytes；四个生产替换、无内部诊断泄漏检查通过 | 0 |
| 差异格式 | `git diff --check` | 开始、实施中与报告交付时均通过 | 0 |

Node 的两项既有 skip 是 `P2-1 budget fixture` 与 `FIX2 replay fixture`，对应外层实际模式测试通过；不是本轮新增跳过。新增 32 项 Node 测试和 2 项 UI 测试全部实际运行。

最终日志在本机 `/tmp/round4a-checks/`（`results.json` 及逐项 `.log`），专项日志 `/tmp/round4a-target-node.log`、`/tmp/round4a-target-ui.log`。这些临时路径不保证长期留存，核心结果已记录于本报告。

如实记录执行过程：最初预期失败的 SEC-01 测试及后续删除区间测试均先红后绿。UI 测试编写时曾因使用本项目 RNTL 不支持的 UNSAFE 查询、Jest 动态 import 配置而失败；已改用实际 host 事件与静态 import，没有修改生产组件以迁就测试。第一次 TypeScript 也捕获该错误查询。两个早期日志包装命令误用了 zsh 只读变量 status，已改名并以最终退出码重跑。第一个完整检查通过后，因补上删除结束边界，再次执行了本表全部检查；表内是最终实现结果，无隐藏失败或伪造通过项。

### 13. Android 仍需验证

1. Release 真机上以专用测试凭据/隔离环境验证：正常保存、替换失败、同 Key 实例更新、删除失败重试、页面或 Activity 重建后的状态刷新。
2. 验证原生 Modal busy 时系统返回键、手势、前后台及页面恢复路径；当前只证明组件行为和外部强制 remount，不证明正常用户路径会发生竞态。
3. 在受控 transport 下延迟验证，完成删除后释放响应，核对 SecureStore 三项及 UI 均不复活；若旧请求未 settle，新设置仍 busy，旧退出后明确重试可用。
4. 在途识别后删除仍应先结算原请求；排队任务不再用已删除 Key 新发送；网络断开时保留 delivery_uncertain，已完成餐食不被清除。
5. 原生 SecureStore 部分写/删失败和进程终止恢复只能通过后续隔离真机验证补证；本轮故障注入不能代替 Android Keystore 或远端收费测试。

本轮未连接真实 DeepSeek，未使用真实 API Key，未构建/安装 APK。真机待验证不被写成已通过。

### 14. 最终状态

**FIXED。**删除在现有 gate 内的开始与结束使旧验证失效；所有相关状态写入在提交前复核，迟到成功或失败均不能把已删除 Key/verified 写回，也不能恢复过期暂停状态。删除期间新启动的旧操作、失败删除、适配器重建及等 gate 的提交均有正式回归覆盖。

保留现有单验证 busy、请求费用保护、队列 FIFO 和已发请求结算语义。1A～3C 历史修改与结论保持；SQL、渲染、动画与 Key gate 性能候选未实施。本轮完成后停止，不自动进入下一批。


---

<a id="report-round4b-result-snapshot-sql-optimization"></a>
## 第 4B 批：结果快照 SQL 查询优化与等价性验证

日期：2026-11-14。最终状态：**OPTIMIZED**。

已实施一个等价谓词调整及注释，没有新增索引或迁移。收益主要出现在没有统计信息且历史 completed 任务多的数据库；已有 ANALYZE 的数据通常无明显收益。Android 收益未测量，不把宿主机毫秒数当成真机数值。

### 1. Git、版本与基线保护

- 当前 HEAD：`95cf99d7b75d2e77ffa8e83d091681e63d7dba5b`。
- 实际读取 `health-ai-app/package.json`：version `0.3.27`、androidVersionCode `43`，均未修改。
- 开始执行 `git status --short`、`git rev-parse HEAD`、`git diff --check`，差异检查退出码 0。开始时已有 22 个已跟踪修改、22 个未跟踪文件，本轮保留。
- 开始对 860 个已有已跟踪/未忽略文件建立 SHA-256 快照 `/tmp/round4b-baseline.json`。最终 859 个原样保留；唯一变化的已有文件为本轮允许修改的 `sqlFragments.ts`。
- 特别核对 `keySetupValidity.ts`、`keySetup.ts`、`keyAndMaintenance.ts`、Key 结果提示、并发/UI 测试及 4A 报告，均与本轮开始时 hash 一致。
- 未 reset、clean、stash、提交、推送、构建/安装 APK，未读取真实用户数据库、密钥、照片或档案。

### 2. 原查询与实际生产调用方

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

### 3. 根因与查询计划证据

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

### 4. 候选方案比较与选择

| 方案 | 做法 | 等价性/查询计划 | 决定 |
| --- | --- | --- | --- |
| A 原查询 | 保持 state='completed' | 业务基线；无统计信息时全库状态范围 | 保留作 oracle |
| B 已有索引提示 | `FROM ai_jobs old INDEXED BY idx_ai_jobs_meal_created` | 按 meal_id 搜索，结果相同；硬编码索引名，重命名/删除会使 SQL 失败 | 不采用 |
| C 单餐派生查询 | `FROM (SELECT id,meal_id,state,result_json,idempotency_key,updated_at FROM ai_jobs WHERE meal_id=m.id LIMIT -1) old`，其余条件不变 | LIMIT -1 不截断数据；避免展开后回到全库状态索引；计划为按 meal_id 的 co-routine，再 SCAN 本餐候选 | 不采用：单餐历史多时额外 co-routine/投影开销明显 |
| D 等价状态谓词 | `AND CASE WHEN old.state='completed' THEN 1 ELSE 0 END` | 状态作为剩余过滤条件；本次计划按 meal_id 搜索；不硬编码索引名、不物化候选 | **采用** |

D 的逻辑依据：原条件为真时 CASE 返回 1；为假或 NULL 时返回 0，WHERE 保留的行完全相同。state 本身仍是现有 NOT NULL/CHECK 约束下的文本；连比较表达式都没有更换。其余筛选、排序、LIMIT、字段和返回类型不变。

这是有意的查询计划控制，代码注释解释原因；不是宣称任意未来 SQLite 都必须保持该计划。后续驱动升级时应复跑计划及基准。ANALYZE 在本轮只是临时实验条件，未作为启动维护优化写入产品。

### 5. 等价性验证与数据分布

全部使用真实迁移至版本 11 的独立临时 SQLite；正常流程使用真实仓储、合成照片和 fakeFetch，没有真实 DeepSeek 请求。既有索引、事务和安全配置没有改动。

#### 5.1 正式回归

新增 `result-snapshot-sql.test.ts` 共 **5 项正式测试**：

1. 生产片段按 meal_id 的计划检查，先红后绿。
2. **34 类**边界样本：无任务；queued/processing/retry_wait/failed_final/cancelled；SQL NULL；空字符串；坏 JSON；JSON null/数组/字符串/缺字段；updated_at 与 created_at 不同；相同更新时间的 id 降序；重复 payload；当前/历史 revision 食物；deleted/needs_confirmation 食物；已删照片及餐食；append/replace accepted、pending、discarded、缺标记及大写旧前缀。先人工指定关键预期，再与独立原 SQL 逐行、原始 result_json 字节值比较。
3. v5 历史库真实升级：包含缺少后加来源列的原有食物，逐字段比较详情、首页与食物数据。
4. v9 历史库真实升级：保留来源关联后逐字段比较相同数据。
5. 真实业务顺序：初次识别 → 两次重新识别 → 两次追加（待确认及采纳）→ 多图局部纠正（待确认及采纳）→ 删除餐食。每阶段比较 7 张表的全部字段、记录详情、首页及调用次数。A/B/C/D 以及**不经 SQL 替换的最终生产实现**共五条流程一致；每条 fakeFetch 恰好 6 次。

七张表为 meals、meal_photos、ai_jobs、food_items、job_cost_consents、job_request_attempts、retake_operations。采用固定合成实例使账本可精确比较；没有为测试绕过生产约束。

#### 5.2 规模与特殊分布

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

### 6. 配对测量方法与 p50/p95

**MEASURED，仅限宿主机：**macOS arm64 / Apple M6 / Node v24.22.1 / SQLite 3.53.4。

- 每库同一连接、同一分布，四方案每轮轮换执行顺序；6 轮预热、40 轮正式采样，每方案各 40 样本。没有选取单次最优值。
- 使用真实仓储读取，计时包含测试 SQL 适配器、prepare、SQLite 执行、返回值/业务转换；结果 deepEqual 在计时结束后执行。
- 同连接 SQLite/OS 热缓存，没有驱逐 OS 缓存，也没有 Android 原生桥开销。无统计信息与临时 ANALYZE 是分别明确记录的条件；明细附 sqlite_stat1。
- p50/p95 使用 nearest-rank；绝对节省为两方案 p50 之差，相对值为两者 p50 比值，**不是声称某个单次配对差值的分位数**。
- 共 8 数据集 × 2 统计条件 × 5 仓储操作 × 4 方案 × 40 轮 = **12,800 次正式计时调用**，另有预热与等价性调用。

以下单位均为 **ms，单元格 p50 / p95**。

#### 6.1 无 ANALYZE：四方案的首页与单餐营养读取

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

#### 6.2 无 ANALYZE：所选方案的其他共享路径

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

#### 6.3 有 ANALYZE：原查询已经快时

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

### 7. 最终查询计划与未改变的排序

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

### 8. 生产修改准入与独立回滚范围

八项准入条件均满足：根因可复现；正常大历史有稳定绝对收益；所有实测返回值相同；revision/重识别/追加/纠正及历史升级通过；请求/状态/恢复回归通过；无需迁移；测试不依赖单次最优值或硬编码索引名；生产仅一个共享谓词及注释。

最终生产 SQL 为：

```sql
AND CASE WHEN old.state='completed' THEN 1 ELSE 0 END
```

无连接/事务边界、schema、SQLite synchronous、secure_delete、WAL、预算、送达状态或队列并发修改。可独立恢复原谓词回滚性能选择，不需要数据回滚或迁移。没有顺带优化其他 SQL。

### 9. 修改文件与行号

| 文件（相对仓库根） | 位置 | 内容 |
| --- | --- | --- |
| `health-ai-app/src/infrastructure/persistence/sqlFragments.ts` | 5、16–21 | 注释及唯一状态谓词调整 |
| `health-ai-app/__tests__/helpers/resultSnapshotSql.ts` | 1–45 | 独立原 SQL、候选和真实事务中的测试替换适配器 |
| `health-ai-app/__tests__/result-snapshot-sql.test.ts` | 57、67、110、144 | 5 项计划、34 样本、v5/v9、真实流程测试 |
| `docs/reports/ROUND4B_RESULT_SNAPSHOT_SQL_BENCHMARK.json` | 全文 | 基准、计划、逐行相等、最终生产复核及工具源码 |
| `docs/reports/ROUND4B_RESULT_SNAPSHOT_SQL_OPTIMIZATION.md` | 本报告 | 交付说明 |

### 10. 历史数据与业务语义兼容性

- 不给 job 新增 revision 条件；保持旧规则：以当前 meal revision 的 active 食物是否存在决定不可靠快照的排序降级，再按既有任务更新时间和 id 选结果。历史识别结果仍可能合法成为当前快照。
- accepted 的 append/replace 结果保留；pending/discarded/缺标记依旧被过滤。未合并候选不覆盖已经采纳/纠正的食物。
- cancelled/failed/queued 等任务不变；已删餐食由原调用方过滤，已删照片也不被本轮新增规则擅自改变快照选择。
- SQL NULL、坏 JSON、JSON null 等返回值维持原样，不新增清洗、降级、营养推断或 JSON 字段转换。
- 修改不写数据库。真实业务流程的任务账本逐字段相同、请求次数相同；已完成识别、旧授权和历史食物不因优化丢失。

### 11. 自动化检查与真实执行结果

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

### 12. 第 1A～4A 批回归与历史报告关系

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

### 13. Android 尚未验证与后续采样方案

**UNVERIFIED：**Android 设备上的 SQLite 版本、真实数据统计信息、实际查询计划、原生桥/存储延迟、页面可交互时间及帧率收益。本轮没有把 Node 数值乘固定系数换算，也没有证明 OOM、卡顿或 P0 故障已解决。

下一次统一 Release 验证可使用隔离测试库，在低/中端设备分别准备 0/400/2,000/8,000 餐以及历史任务密集样本：

1. 记录 sqlite_version、已有索引、sqlite_stat1 是否存在及候选查询计划；不导出用户数据库或真实 Key。
2. 同数据、同温度/电量条件、相同查询参数交替采样 A/D，各 6 轮预热、至少 40 轮，分别测 SQLite 执行与原生桥端到端时间，报告 p50/p95/绝对差。
3. 冷开/热开首页、打开最早历史餐及最近餐、进入 50 条列表；用 Trace/Profiler 区分异步读取等待与 JS/UI 帧率，不能只看 SQL 加速比。
4. 验证旧 revision、多图采纳、纠正、删除、delivery_uncertain/恢复状态以及 SEC-01 全部保持；观察极端同餐任务多时的退化边界。
5. 不自动对用户库 ANALYZE、建索引、改 synchronous/secure_delete 或清理任务来制造收益。

本轮不自动构建或安装 APK。

### 14. 最终结论与证据交付

**OPTIMIZED。**在代表性无统计信息的大历史下有稳定绝对收益；所有已执行候选/历史/真实业务流程与最终生产返回结果相同。仅修改共享片段的等价状态谓词，没有调整快照选择、任务状态、请求账本或费用安全。

有统计信息时基本无收益；对抗性同餐排队压力样本存在已披露退化；Android 最终收益仍需独立验证。上述边界不被省略，也不延伸为 SQLite 架构重构。

配套证据：[完整基准明细](ROUND4B_RESULT_SNAPSHOT_SQL_BENCHMARK.json)，SHA-256：`2b625a988d986b658020bb94d1408eae7435f8d21129856494a14c30a50002b0`。其中保存全部候选 SQL/参数/计划、40 样本的统计值、相等断言、最终生产复核，以及 benchmark/productionVerifier 的完整临时工具源码及 SHA-256。工具写入范围为新建临时目录，路径需按执行环境调整。

本轮完成后停止，不自动进入 APK 构建或下一批，不提交或推送 Git。


---

<a id="report-round5a-release-candidate-build"></a>
## 轻食记 0.3.28 Release 候选包 — 第 5A 批集成报告

日期：2026-11-14（Asia/Taipei）

最终状态：**RC_READY**。本报告仅表示候选 APK 已构建并通过静态、自动化和包内校验；不代表已完成真机升级验收或获准公开发布。

### 1. Git 与源码冻结

- 构建基线 Git HEAD：`95cf99d7b75d2e77ffa8e83d091681e63d7dba5b`。
- 构建前与构建后 HEAD 相同；修复均保持未提交。没有 reset、clean、stash、commit 或 push。
- 历史修复和测试保留在当前工作区。源代码有意保持 dirty；APK 的 Git 元数据表示基线 HEAD，并不单独代表工作树内容。
- 为纳入未提交内容且不归档工作区其他敏感目录，本次在临时 Git clone 中 checkout 上述现有 HEAD，再覆盖当前应用快照构建；没有创建新提交。用每文件 SHA 清单固定源码快照，并与 EAS 实际解包的构建目录逐项比较：651/651 文件存在，0 缺失、0 哈希不一致。
- 构建输入清单：[`ROUND5A_BUILD_SOURCE_SHA256.json`](ROUND5A_BUILD_SOURCE_SHA256.json)。归档共 651 个文件、39,914,530 bytes，规范化路径与 SHA-256 清单摘要为 `bba1e839053dc5fd170f36c34e9222e2f5a448886ce5e748b919abd0850add17`。清单包含根级 EAS allowlist 和 650 个应用文件。
- 清单中确认包含未提交运行时模块 `src/application/keySetupValidity.ts`、全部本轮运行时源码与资源，以及先前批次配置。构建归档没有测试目录（`__tests__` 由项目 EAS 忽略规则排除，测试已在本地执行）、`.env`、SQLite/数据库、用户照片、APK、keystore 或 Gradle 构建产物。
- 完整源码差异快照：[`ROUND5A_GIT_DIFF.patch`](ROUND5A_GIT_DIFF.patch)。它汇总 HEAD 到本工作区的跟踪文件差异和非忽略新增文本文件；patch 文件本身不包含在自身 diff 中。
- 构建后 `git diff --check` 通过。最终 `git status --short` 为 55 条：25 个已跟踪文件修改、30 个非忽略新增文件（包含本轮报告与证据）。APK 由仓库忽略规则排除在 Git 状态之外，但已在第 5 节记录路径、字节数和 SHA-256。

外部参考的 `next-build-version.md` 用于核对版本号与本机 EAS 路径。其中的“先提交”流程与本轮明确的“不提交 Git”要求冲突；本轮遵循用户当前要求，以现有 HEAD 加源码摘要生成候选包，没有提交。

### 2. 批次集成概况

| 批次 | 集成状态 | 说明 |
|---|---|---|
| 1A 健康档案 | FIXED | 适用性状态保留修复及测试在工作区；未重写公式。 |
| 1B 酒精过滤 | FIXED | 当前否定、多轮对话规则及测试保留。 |
| 1C 食谱一致性 | PARTIAL | 已知用料问题和本轮逐条确认问题已修；原始来源、部分语义和未注明用量仍有未核实项，维持原报告 PARTIAL，不将有限扫描说成全库语义认证。 |
| 2A 图片资源 | FIXED | 小缩略图优先使用缩略图 URI，主图/回退行为保留；原生设备内存效果仍待真机测量。 |
| 2B Android 权限 | APK 已验证 | 本轮新 Release APK 的实际合并 Manifest 和权限清单确认不含 SYSTEM_ALERT_WINDOW；见第 7 节。 |
| 3A Key 门闩性能 | DEFER | 只读评估结论保留；本轮没有缩短 Key gate。SEC-01 后由 4A 独立修复。 |
| 3B 启动/SQLite | 评估完成 | 维持其审查结论；未更改 FULL、secure_delete、Schema 或启动流程。 |
| 3C 渲染/图片性能 | DEFER | 没有将未验证的理论收益实施到稳定 UI。 |
| 4A Key 删除竞态 | FIXED | `keySetupValidity.ts` 及 Key 竞态修复、正式回归测试均纳入源码归档和 APK。 |
| 4B 结果快照 SQL | OPTIMIZED | 等价谓词优化在最终源码中；SQL 专项测试 5/5 通过。无 Schema/迁移变化。 |

历史批次的详细证据仍见各自的 ROUND 报告。

### 3. 版本和依赖一致性

版本从 0.3.27 / versionCode 43 升到：

- `health-ai-app/package.json:3`：`0.3.28`
- `health-ai-app/package.json:4`：`androidVersionCode: 44`
- `health-ai-app/package-lock.json` 的根包版本同步为 `0.3.28`。

正式应用身份保持 `com.aihealth.mvp`。近期 EAS build 列表未发现 0.3.28/44 冲突，本地版本来源仍为项目 `eas.json` 配置。Expo core `~58.0.22` 与 React Native `0.88.1` 未升级。发布准入时 `expo install --check` 曾报告 SDK 58 模块补丁版本不一致；按其推荐版本对齐 10 个 Expo 模块和 `react-native-safe-area-context`，重新安装 lockfile 后检查通过。这些修改不改 Expo SDK 主版本或 React Native 主/次版本。

Expo public config 的 preview 与 development 两种 APP_VARIANT 都解析成功：

- preview：0.3.28/44、`com.aihealth.mvp`；`EXPO_PUBLIC_INTERNAL_BUILD=false`、`EXPO_PUBLIC_SINGLE_REQUEST_TEST=false)，并阻止 SYSTEM_ALERT_WINDOW。
- development：内部诊断/开发变量仍按开发 profile 设置，且未阻止 SYSTEM_ALERT_WINDOW，未破坏开发调试配置。
- preview profile 为 internal distribution 的 APK 构建，没有调用 `eas submit`，也没有应用商店上传或设备安装。

### 4. 自动化检查

所有 AI/DeepSeek 行为使用 Mock；没有真实模型请求或真实 Key。全量 `npm run verify` 在最终源码与版本配置下执行成功。

| 检查 | 结果 |
|---|---|
| TypeScript `npm run typecheck` | PASS |
| ESLint `npm run lint` | PASS |
| 架构审计 `npm run audit` | PASS |
| Node 完整测试 | 771 项：769 pass、0 fail、2 skipped |
| Jest 完整测试 | 35 suites、357 tests passed |
| 密钥扫描 | PASS；扫描 427 个文件，未发现疑似 DeepSeek Key |
| 生产 Bundle 审计 | PASS；Bundle 2,918,534 bytes、Android 1,333 modules；未发现内部诊断构建标记 |
| Expo 配置解析 | preview 与 development 均 PASS |
| Expo SDK 依赖检查 | `npm run deps:check` PASS（版本对齐后） |
| 4B SQL 等价性专项 | 5 pass、0 fail；含历史 revision/重识别/追加照片/纠正账本场景 |
| `git diff --check` | PASS（构建前与最终检查） |

测试目录不进入发布归档是项目既有 EAS 忽略规则；其测试在本机全量执行，不构成运行时遗漏。

### 5. Release APK 构建

- EAS CLI：27.9.0；本机 Android Release 构建环境。
- 命令路径：`eas build --profile preview --platform android --local --non-interactive --freeze-credentials`，并以 `EXPO_NO_DOTENV=1`、preview 正式环境变量构建。
- 既有 EAS Android signing credential 安全读取；密钥本身未输出或归档。构建启用了 freeze credentials，没有修改签名配置。
- 构建类型为 Release APK；Gradle Release/arm64 原生任务成功，报告总 Gradle 阶段 135.6 秒。
- 本地构建通过 Git 元数据检查并将基线 HEAD 写入 APK。实际构建使用上述清洁 allowlist 和 dirty-tree 源码快照；逐文件 SHA 匹配结果见第 1 节。
- 新 APK：``轻食记-0.3.28-vc44-release-arm64.apk``（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.28-vc44-release-arm64.apk`）
- 大小：60,658,762 bytes。
- SHA-256：`cc0dcca8002434b1ce2990ac75881d1bfb556549b3b7ce8d3caa477266f3e3f6`。
- 旧 0.3.27 APK 未覆盖，复核 SHA-256 仍为 `de851ee447c87c7f59dfd236e15e40c5fd05f3c357acc44dda542210ee92b261`。
- 构建日志中有非致命 R8/ProGuard 依赖信息（包括未匹配 keep rule、部分 ML Kit 元数据提示和 commons-codec Hex 重复定义提示）；Gradle 与 APK 产物任务成功。没有将这些提示记为“无警告”。

### 6. 新 APK 包内检查

针对复制后的候选 APK 本身执行 `apkanalyzer`、`apksigner`、`unzip` 和项目 `npm run verify:apk`：

| 项目 | 实际结果 |
|---|---|
| 包名 / 版本 | `com.aihealth.mvp` / 0.3.28 / versionCode 44 |
| Release profile metadata | `preview`；Git SHA `95cf99d7b75d2e77ffa8e83d091681e63d7dba5b`；`singleRequest=false |
| ABI | 仅 `arm64-v8a` |
| Android debuggable | `false` |
| 私有数据配置 | `allowBackup=false`；无 sharedUserId |
| 签名 | `apksigner verify` PASS，APK Signature Scheme v2 有效，单一 signer |
| 生产签名连续性 | SHA-256 证书摘要 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`，与旧 0.3.27 APK 相同 |
| SecureStore / SQLite / 照片模块 | APK DEX 中找到 `expo.modules.securestore`、`expo.modules.sqlite`、`expo.modules.phototemp`；包内有 `libexpo-sqlite.so`、`libappmodules.so` 及 `assets/index.android.bundle` |
| 内部诊断 | 内部 Bundle alias/生产 Bundle 审计通过；`EXPO_PUBLIC_INTERNAL_BUILD=false)。Release Manifest 非 debuggable，未声明 DevLauncher/DevMenu activity。APK 仍包含 expo-dev-client 相关库类（项目依赖），因此不能据此宣称库代码完全不存在；可见入口还需真机核查。 |

项目 `verify:apk` 的输出明确说明 Git SHA 元数据核验不独自证明来源，也不检查签名；本轮另外对实际 Release APK 做了上述签名校验，并将 SHA 清单与构建解包目录逐项核对。

### 7. 最终 Manifest 与权限对比

项目级 Manifest Merger 报告已归档：[`ROUND5A_MANIFEST_MERGER_RELEASE.txt`](ROUND5A_MANIFEST_MERGER_RELEASE.txt)。归档的生成主 Manifest 对 SYSTEM_ALERT_WINDOW 使用了 `tools:node="remove"`。最终 APK 的解析后权限清单为准：

- 旧 0.3.27 APK 有效声明 12 项权限。
- 新 0.3.28 APK 有效声明 11 项权限。
- 唯一差异：移除 `android.permission.SYSTEM_ALERT_WINDOW`。
- 相机、网络、相册权限保持：CAMERA、INTERNET、READ_EXTERNAL_STORAGE（maxSdk 32）、READ_MEDIA_IMAGES、READ_MEDIA_VISUAL_USER_SELECTED；ACCESS_NETWORK_STATE、ACCESS_WIFI_STATE 与其余现有权限也保留。
- 新 APK 没有新增有效权限。
- `npm run verify:apk -- preview 95cf99d7b75d2e77ffa8e83d091681e63d7dba5b <apk>` 通过。

本节验证针对最终 APK 的二进制 Manifest，不是仅由 Expo 配置推断。

### 8. 发布规则与兼容性

- AI 单次测试模式关闭；Release metadata 显示 `singleRequest=false`。
- 不增加全局 AI 授权、费用确认、额外请求或远程服务；没有真实 DeepSeek 调用。
- 4B SQL 谓词优化与专项等价性测试仍在 APK 源码中；无 SQLite Schema 或迁移修改。
- 包名相同、versionCode 递增、生产签名摘要相同，满足原应用进行覆盖升级的静态身份条件。没有在有真实数据的设备上安装；旧数据库、健康档案、Key 和照片的升级保留只能由第 5B 真机验收确认。
- 本次没有更改版本以外的应用身份或签名配置，没有清除用户数据库/照片，也没有提交或推送 Git。

### 9. 未解决问题与第 5B 真机清单

1C 报告中记录的部分食谱来源/语义不确定仍是 PARTIAL；不影响本轮构建，但需在发布说明中保留，不得声称 321 道食谱全部通过语义核验。

建议用户在独立验收设备上执行；本轮未安装、卸载或清理任何真实设备数据：

- 用 0.3.27 已有数据覆盖升级，核对旧餐食、照片、Key、档案、历史营养目标均保留。
- 首次建档、保存普通成年人档案，以及修改身高、体重、活动量后适用性状态保持。
- Key 设置成功/失败、删除、删除后重新保存；验证旧异步回调不能恢复旧 Key。
- 拍照识别、重新识别成功/失败、追加照片、纠正、取消与后台恢复；不进行真实付费模型基准。
- 调整摄入比例，并确认重新识别成功后允许重置比例、失败保留原餐食及调整。
- 单张和五张照片：缩略图/主图、大图、顺序、删除与返回。
- 酒精否定对话、明确请求鸡尾酒、连续对话限制，以及无候选时空结果。
- 农家一碗香及已修食谱的原料、教程、搜索和 AI 摘要。
- 历史餐食结果快照、数据库重启和后台/失败任务恢复。
- 系统设置中核对权限；确认正式版没有悬浮窗权限，拍照/相册/网络工作。
- 冷启动可交互时间、动画/滚动、五图打开/关闭的内存峰值与释放情况；用 Android Studio Profiler 记录，不以桌面静态结果替代真机数据。

### 10. 最终结论

**RC_READY**：当前候选 APK 已成功构建；自动化检查、源码快照、签名、身份、ABI、Release 标记、最终权限和必要原生模块均有本轮证据。新包路径与摘要见第 5 节。

这不是商店发布许可，也不是设备验收通过。下一步仅进入用户主导的第 5B 真机验收；本轮没有自动进入该批次。


---

<a id="report-全量代码性能审查-2026-11-25"></a>
## 全量代码性能审查

- 审查日期：2026-11-25
- 审查版本：`3778bff1c47ec1a0afcf10cd4da3bb7ed6f98f07`
- 审查范围：React Native/Expo 客户端、Kotlin 原生模块、FastAPI、PostgreSQL、云同步与 AI 队列
- 审查方式：静态源码与调用链分析，两个独立验证器逐项复核
- 排除范围：第三方依赖、构建产物、文档、既有性能报告与审查报告
- 代码变更：无

### 结论摘要

共保留 **16 项性能问题：1 项 critical、8 项 major、7 项 minor**。

其中 14 项获两个验证器共同确认，2 项存在验证分歧并降级标注，1 项空队列轮询候选因属于有界常规开销而排除。

最优先处理的方向：

1. 账号注销期间的全局 AI 队列阻塞。
2. 移动端云同步和服务端健康同步的 N+1 SQL。
3. 首次同步的重复物化与全量数据读取。
4. AI 创建热路径缺少复合索引。
5. 食谱搜索的无效请求，以及图片哈希和原生全局锁造成的等待。

> 本文结论基于源码与调用链，不代表实测时延或优化收益。实施后应结合 SQL 计数、`EXPLAIN ANALYZE`、锁等待、React Native Profiler、内存峰值和真实设备测试验证。

---

### P0：系统级阻塞

#### 1. Critical：账号注销可长时间阻塞整个 AI 队列

**位置：**

- `backend/app/queue.py:1034-1049`
- `backend/app/auth.py:437-458`

**证据与影响：**

`Queue.delete_user_content()` 在持有全局 `ai_control` 锁期间：

- 无分页读取并锁定用户全部 `AIRequest`，包括长期保留的历史 tombstone。
- 逐行执行取消逻辑。
- 每行分别删除 `AIResult`、`AIPayload`，仅删除就至少产生 `2N` 条 SQL。

调用入口同时持有用户锁。历史较多时，其他 worker 的 dispatch、finish、recover 等控制路径都会等待，单个大型历史账户可能造成系统级 AI 停顿。

**优化建议：**

- 终态记录改为按用户子查询集合式 `UPDATE/DELETE`。
- 只对 pending 记录逐条执行取消与账务一致性处理。
- 分批清理历史内容，避免全局控制锁覆盖整个历史集。
- 保留用户进入 `deleting` 后禁止新增任务的约束。

---

### P1：主要性能瓶颈

#### 2. Major：移动云同步存在多阶段 N+1 SQL

**位置：**

- `health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts:84-95`
- `health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts:122-163`
- `health-ai-app/src/application/cloudSync.ts:255-316`
- `health-ai-app/src/application/cloudSync.ts:329-390`

**证据与影响：**

每餐序列化需要主表及四组子表查询，然后再单独更新 outbox；首次同步对所有实体重复这一过程。

推送阶段还存在：

- `loadBatch`：每行一次版本查询、一次 attempts 更新。
- `applyPushResults`：每结果至少两次 outbox 查询，之后可能继续调用 `applyRemoteRecord` 产生更多逐记录 SQL。
- 多数循环位于 SQLite 写事务内，其他页面查询只能排队。

批量上限只限制单批数量，不能消除全量同步的累计数据库往返。

**优化建议：**

- 初始 outbox 使用 `INSERT … SELECT`。
- 按实体 ID 批量预取 meals、photos、foods、corrections、sources，在 JS 中分组。
- 版本信息通过 `LEFT JOIN` 一次取得。
- attempts、outbox 状态及版本回写改为集合操作。
- 保留原有事务边界和冲突检查，不以降低一致性换性能。

#### 3. Major：首次云同步重复物化并反复读取完整清单

**位置：**

- `health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts:34-35`
- `health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts:152-173`
- `health-ai-app/src/application/cloudSync.ts:176-190`
- `health-ai-app/src/application/cloudSync.ts:213-224`

**证据与影响：**

首次同步将全部 pending outbox 的 `payload_json` 再序列化为一份 `bootstrap_manifest_json`，形成第二份完整数据。

同时 `getSyncState()` 固定执行 `SELECT *`，而每个网络请求前后都读取同步状态，使大型清单不断经 SQLite/JS 桥复制。同步页数和批次数越多，重复读取越明显。

**优化建议：**

- 直接以 `sync_outbox` 作为恢复清单；若只需校验，保存摘要、版本和记录数即可。
- 状态查询改为显式列清单，大型 manifest 只在独立恢复流程中按需读取。

#### 4. Major：健康同步首次快照读取全部加密 payload

**位置：**

- `backend/app/health_sync.py:189-248`
- `backend/app/db.py:386-401`

**证据与影响：**

创建快照时执行 `select(HealthRecord).all()`：

- 读取用户全部记录，包括此处不需要的加密 `payload`。
- 在 Python 中物化全部 `HealthRecord` 和 `HealthSyncSnapshotItem`。
- `limit` 只限制后续返回页，不限制建快照成本。
- 全程持有用户 `FOR UPDATE` 锁。

首次同步的数据库传输、ORM 内存和锁持有时间均随用户全历史线性增长。

**优化建议：**

使用单条 `INSERT … SELECT`，通过 `row_number()` 生成 position，只读取实体类型、实体 ID、revision 等快照元数据，避免读取 payload 和 ORM 全量物化。

#### 5. Major：健康同步 bootstrap 和批次重放存在 N+1

**位置：**

- `backend/app/health_sync.py:151-187`
- `backend/app/health_sync.py:229-248`
- `backend/app/health_sync.py:569-575`

**证据与影响：**

bootstrap 对每页快照项逐条调用 `db.get()` 查询版本；幂等 push 重放的 `batch_results()` 也逐结果查询版本。

单批上限只限制单次数量，不能消除全量同步中的累计往返。逐条查询还发生在持有用户锁的事务内，会同时放大响应延迟和锁占用。

**优化建议：**

- bootstrap 使用 SnapshotItem 与 HealthRecordVersion 的一次 JOIN。
- 批次重放按 `(entity_type, entity_id, revision)` 批量查询后在 Python 中按 position 组装。
- 逐条解密可保留。

#### 6. Major：AI 创建频率统计缺少复合索引

**位置：**

- `backend/app/queue.py:169-200`
- `backend/app/db.py:24-52`

**证据与影响：**

每次非幂等 enqueue 都统计该用户最近 60 秒的请求数。现有索引中没有 `(user_id, created_at)` 复合索引。

`user_id` 单列索引只能缩小到该用户；随着历史 tombstone 持续增长，数据库仍可能读取并过滤大量该用户历史行，使创建热路径逐渐退化。

**优化建议：**

增加 `(user_id, created_at)` B-tree 索引，并用 `EXPLAIN ANALYZE` 验证创建热路径只扫描最近时间范围。

#### 7. Major：食谱搜索会积累最长 8 秒的失效请求

**位置：**

- `health-ai-app/src/features/recipes/useRecipeResource.ts:4-17`
- `health-ai-app/src/infrastructure/recipes/remoteCatalog.ts:48-78`
- `health-ai-app/src/features/recipes/RecipesScreen.tsx:152-156`

**证据与影响：**

effect cleanup 只设置 `cancelled=true`，不会中止已经发出的请求。联网时只要存在 query/category 就强制 GET，连续输入会产生多个并行下载。

旧响应仍会执行 JSON 解析和完整目录校验，最后才丢弃，网络、服务端、CPU 和电量已经消耗。

**优化建议：**

- 将外部 `AbortSignal` 传入 `list()/get()`，effect cleanup 真正 abort 前次请求。
- 对新鲜完整缓存优先使用已有 `filterRecipes()` 本地筛选。
- 相同参数请求可复用 Promise。

#### 8. Major：图片哈希在 JS 线程进行全量 base64 解码与复制

**位置：**

- `health-ai-app/src/infrastructure/photos/base64.ts:2-6`
- `health-ai-app/src/bootstrap/composition.ts:54-57`
- `health-ai-app/src/application/jobRunner.ts:517-534`

**证据与影响：**

哈希前先通过 `atob` 创建完整解码字符串，再分配 `Uint8Array` 并逐字节复制。

上传上限虽有 6 MiB base64 字符，但仍意味着数百万次 JS 循环及数 MiB 瞬时内存放大，可能造成移动端停顿和内存峰值。

**优化建议：**

在原生 JPEG 临时文件仍存在时流式计算 SHA-256，并随 `PreparedImage` 返回摘要，删除 JS 的 `atob + Uint8Array` 路径。

#### 9. Major：Android 照片全局锁覆盖编码、文件复制和 fsync

**位置：**

- `health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempStore.kt:81-165`
- `health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempModule.kt:69-105`

**证据与影响：**

`writePhoto()` 的 `synchronized(stateLock)` 覆盖：

- JPEG 压缩。
- 最大 40 MiB 的导入复制。
- `flush()`、`fd.sync()`。
- 图片尺寸读取。

IO 导入可与 DEFAULT 队列上的保存、释放、promote 并发竞争同一把锁，慢速编码和 fsync 会直接延长其他照片操作的等待。

**优化建议：**

锁只保护 session 和 managedFiles 元数据；利用每个 fileId 唯一的 `.part` 文件，在锁外完成复制、编码、校验和 fsync，rename 后短暂加锁发布元数据，同时保留现有崩溃恢复语义。

---

### P2：次级与局部优化

#### 10. Minor：AI 完成路径在全局锁内解析和加密

**位置：**

- `backend/app/queue.py:704-786`
- `backend/app/content_vault.py:31-44`

**证据与影响：**

获取全局 control 锁后执行响应解析及两次 `vault.seal()`，其中包含 JSON 序列化、AES-GCM 和 Base64。所有 worker 的完成路径因此增加串行等待。

**优化建议：**

在事务前完成响应解析和可预先确定的密文封装；事务内只复核 control/fence/lease 并写库。响应有 1 MiB 上限，因此保守评为 minor。

#### 11. Minor：记录刷新没有 single-flight

**位置：**

- `health-ai-app/src/features/records/recordsDataController.ts:78-95`
- `health-ai-app/src/app/useJobQueue.ts:46-55`
- `health-ai-app/src/app/useJobQueue.ts:87-100`

**证据与影响：**

generation 只负责丢弃旧结果，不能避免旧查询已经执行。队列 started/settled 通知可触发重叠 `loadDashboard`，重复执行 SQLite 查询、JSON 解析和营养聚合。

现有通知已有 200/500 ms 合批，定向任务也串行执行，因此主要影响慢查询和高负载边界场景。

**优化建议：**

同日期刷新复用当前 Promise，并设置 dirty/trailing-run 标记，在途期间最多补一次最新读取；切日期时继续保留 generation 防止旧值发布。

#### 12. Minor／验证分歧：餐食详情提前挂载全部主图

**位置：**

- `health-ai-app/src/features/meals/MealResultScreen.tsx:315-323`
- `health-ai-app/src/features/meals/MealResultScreen.tsx:576-592`
- `health-ai-app/src/application/appendMealPhoto.ts:39-40`

**证据与影响：**

主图 pager 和下方缩略图区域都会一次性挂载全部图片，非当前主图并未卸载或延迟加载，首屏会产生全部图片的视图创建和解码工作。

**优化建议：**

仅渲染当前页及相邻页，其余保留等宽占位，减少首屏位图解码。

**验证说明：**

业务代码已限制每餐最多 5 张，因此影响有界；一位验证器认为该设计不构成应报告问题，故降为低优先级。

#### 13. Minor：饮食记录页没有列表虚拟化

**位置：**

- `health-ai-app/src/features/records/RecordsScreen.tsx:107-137`
- `health-ai-app/src/ui/moonlight/Page.tsx:45-48`

**证据与影响：**

页面全量渲染当天记录及缩略图，外层是普通 `ScrollView`。大量同日补记时，首屏挂载和后续更新的视图数量随记录数线性增长。

**优化建议：**

大量同日补记场景下改为 `SectionList`，餐次作为 section，汇总和筛选栏放入 header。通常单日数据有限，因此为 minor。

#### 14. Minor：首页空闲心跳仍重复完整核心查询

**位置：**

- `health-ai-app/src/app/useAppLifecycle.ts:104-126`
- `health-ai-app/src/application/homeSnapshot.ts:65-80`
- `health-ai-app/src/app/useLocalSnapshot.ts:34-47`

**证据与影响：**

前台首页且队列未运行时，每 30 秒执行一次 refresh，重新加载计划、看板和失败计数。

签名比较只减少 React setState，并不减少 SQLite 查询和 JSON 工作，形成持续但相对轻量的数据库与耗电开销。

**优化建议：**

定时器只检查日期边界；数据刷新由前台恢复、编辑和任务事件驱动。若保留兜底，先检查廉价的数据版本再决定是否完整加载。

#### 15. Minor／验证分歧：认证锁内执行 Argon2

**位置：**

- `backend/app/auth.py:48-51`
- `backend/app/auth.py:245-259`
- `backend/app/auth.py:280-293`
- `backend/app/auth.py:382-414`
- `backend/app/auth.py:465-475`

**证据与影响：**

注册、登录、密码重置和改密分别在 advisory、用户或 challenge 锁内执行 Argon2 hash/verify，延长了锁和事务持有时间；改密一次请求在锁内连续执行 verify 和 hash。

**优化建议：**

hash 尽量在锁前计算；verify 后在短事务内复核密码代次、用户状态及 challenge 版本，防止并发改密或重放。

**验证说明：**

锁范围仅限同账号或邮箱，且认证入口有速率限制。一位验证器认为这是合理的一致性设计而非应报告问题，因此保守列为 minor。

#### 16. Minor：认证清理的过期列缺少索引

**位置：**

- `backend/app/auth.py:494-540`
- `backend/app/db.py:94-131`
- `backend/app/account_maintenance.py:17-30`

**证据与影响：**

过期清理按以下列过滤，但未提供对应索引：

- `Challenge.expires`
- `AuthSession.refresh_expires`
- `AuthRate.window`

`LIMIT 100` 只限制删除数量，不限制寻找过期行的扫描；没有过期行时尤其可能扫描完整表。

**优化建议：**

分别增加 `(expires, id)`、`(refresh_expires, id)`、`(window, key)`，并按对应“过期列、主键”排序。该任务每小时运行，故评为 minor。

---

### 建议实施顺序

1. **先处理注销全局阻塞**：问题 1。
2. **改造同步批量路径**：问题 2、3、4、5。
3. **补热路径和清理索引**：问题 6、16。
4. **减少无效网络与 JS/原生等待**：问题 7、8、9。
5. **结合实测处理局部优化**：问题 10—15。

### 建议验证指标

- 后端：请求 SQL 数、事务时长、PostgreSQL 锁等待、`EXPLAIN ANALYZE`、worker 完成吞吐。
- 云同步：首次同步总 SQL 数、单批 SQL 数、SQLite 写事务时长、同步状态字段读取字节数。
- 图片链路：JS 哈希耗时、JS/原生内存峰值、拍照保存与后台上传并发时的等待时间。
- UI：首屏挂载图片数、记录页挂载节点数、重复 dashboard 查询次数、前台空闲查询频率。

---

### 补充审阅：前三份性能报告的交叉核对与遗漏项（2026-11-25）

> 本节在原报告末尾追加，原报告 1—16 项、风险等级、双验证器结论及实施顺序原文均保留。以下是对另外三份报告的交叉审阅，不属于原双验证器的确认结果，也不是新的源码审查或性能测试。后续以本节末尾的合并执行清单统一排期；补充项采用 S01—S17 编号，避免改变原问题编号或把重复项再次计数。

#### A. 补充来源与证据口径

| 代号 | 文件 | 主要证据 |
|---|---|---|
| A | `CODE_REVIEW_2026-11-25_PERF.md` | 真实迁移及客户端导出函数、桌面 Node SQLite 内存库基准、约 3000 餐的首次同步测试、静态调用链 |
| B | `2026-11-25-全量性能复检.md` | 500 餐等合成数据、SQLAlchemy 语句计数、SQLite 后端 TestClient 上传测试、客户端同步语句计数 |
| C | `PERFORMANCE_AUDIT_2026-11-25.md` | 桌面 SQLite 读路径、资源文件体积、静态检查及测试结果、写入持久性机制分析 |
| D | 本报告原文（1—16 项） | 提交 `3778bff1c47ec1a0afcf10cd4da3bb7ed6f98f07` 的源码与调用链分析、两个独立验证器复核 |

A、B、C 的报告日期相同，但未统一记录与 D 完全相同的 Git commit 和所有运行配置。实施前以实际最新 HEAD 核对定位、分支和已有修复。已有测量只作为各自环境的基线，不能把不同样本、计数范围、驱动或数据库下的绝对耗时直接比较，更不能把估算的真机倍数当实测。本文不新增「已确认生产故障」结论。

#### B. 已覆盖问题：补充证据，不新增重复编号

| 原报告项 | 前三份报告的补充证据 | 合并后的技术要点 |
|---|---|---|
| 2：移动端同步 N+1 | A §三 P0-2/P1-1：3000 餐首次清单构建 178 ms，200 餐脏数据序列化 9–11 ms；B §3.4/P0-3：200 实体共 1203 条 SQL、18.25 ms；C P2-7：50 条 `loadBatch` 约 100 次逐行查询/更新 | 批量预取、按实体类型分组、集合更新及有界事务；不得因批量化丢失每实体 payload、版本或 operation ID。 |
| 3：清单重复物化 | A §三 P0-1：3000 餐清单 6.32 MB；7.5 MB 清单的 `SELECT *` 约 1.16 ms，显式列约 0.05 ms（桌面） | 先显式列查询、按需取 manifest；再评估可恢复的独立清单结构。不能直接用会被用户编辑的可变 outbox 代替不可变快照，除非证明恢复语义等价。 |
| 5：Bootstrap/批次重放 N+1 | B §3.1/P0-2：50 条 bootstrap 为 58 条 SQL；pull 20 条变更为 5 条 SQL | JOIN 版本表、批量读取重放版本，保留分页顺序、加密解密、缺失版本异常及用户范围。 |
| 6：AI 创建频率复合索引 | B P1-2 提议 `(user_id, created_at)` 索引 | 与原项 16 的清理索引统一评估新增 Alembic 迁移；在实际 PostgreSQL 用查询计划验证，不仅检查索引存在。 |
| 7：食谱无效网络请求 | A N5、C P2-6 提出食谱列表渲染/过滤问题，与网络取消相关但不完全相同 | 网络请求治理按原项 7，渲染优化单列 S08；保持搜索结果、分类、缓存失效及离线语义。 |
| 13、14：虚拟化及心跳 | A N4、A §四及 B §八均有相关分析 | 单日数据有界；心跳已分层、有指纹去重。先测实际节点数、刷新耗时及电量再决定，不能因为静态重复调用直接取消兜底。 |

**额外保护（适用于原项 1—5）：**

- 原项 1 的注销全局锁问题优先进行隔离 PostgreSQL 并发复现。终态内容集合删除必须保留 pending、running、dispatching 等真实状态下的取消、fence/lease、预算和发送账务语义；不能只处理 pending 就遗漏在途任务。保持用户注销后禁止新增任务；未知发送状态不能被当作确定未发送而释放费用。批次化不得留下不可恢复的半完成注销，且不能以测试为由删除真实用户数据。
- 原项 2 的分批事务需要明确冻结的待同步集合、游标、任务身份、generation 和中断恢复策略；验证批间编辑、重试、reset、退出登录、撤销授权及账号切换。`ON CONFLICT DO NOTHING` 本身不足以证明快照和幂等正确。禁止使用 B P0-3 示例中将多个不同实体统一更新为 `payload_json=NULL` 的伪批量写法；使用逐实体绑定的值集合或等价的安全批量写入。
- 原项 4 的 `INSERT … SELECT` 快照构建须保留固定版本引用、确定性 position、generation、用户隔离和快照发布原子性；不要将用户锁未经验证地移出保护区。

#### C. 补充问题清单（不与原 1—16 项重复计数）

下列优先级是整合后的**开发排序**：P1 为建议纳入 0.4.1 的重点；P2 为低风险随手优化或实测后实施；观察项不自动进入修改范围。不是新增 critical 定级。

##### S01 · P1：服务端新 Push 请求逐条检查与读取（重点补充）

- **位置：** `backend/app/health_sync.py:576-585`、`apply()` 约 423—427 行；来源 B §3.1、P0-1。
- **证据：** 20 条新操作 186 条 SQL，50 条新操作 456 条 SQL；原项 5 关注幂等批次重放及 bootstrap 的版本读取，并未单独覆盖新 Push 主路径。该语句数来自 SQLite 后端接口基准，不是香港 PostgreSQL 实测。
- **优化：** 在现有用户锁和事务顺序内批量读取操作幂等记录及 reset 冲突记录；按需要批量读取不承担锁语义的记录。保留涉及 `HealthRecord`、版本、游标、generation 的逐实体必要锁及原子更新。批次内重复 ID 必须同步更新内存映射或等价验证，不能因只预取批前状态而失效。
- **验收：** 同样 20/50 条新操作复测 SQL 数、事务 p50/p95、重复 ID、重放、同 ID 不同内容、冲突、并发 reset、跨账号隔离及游标顺序。B 提议 50 条 ≤200 SQL，但仅消除两组逐条查询并不能自动达到该值；作为候选目标而非硬性放行线。

##### S02 · P1：服务端图片上传的并发内存容量

- **位置：** 上传请求体、Base64/JPEG 解码及加密落库路径（B §3.2、§7.1）。与原项 8、9 的手机端图片处理不同。
- **证据：** B 的桌面 TestClient 测试：约 9 KB / 34 KB Base64 的平涂图片分别约 6.2 / 5.9 ms，约 1690 KB 噪声图片约 17.0 ms。报告根据 6 MB Base64 上限、32 MB/请求估算及默认 40 线程给出 1.28 GB 极端峰值模型，未测生产 RSS，不能认定实际必然 OOM。
- **优化：** 在与香港部署配置匹配的隔离环境测试正常照片、高细节照片、边界大小、畸形图片及并发请求。观察 API/worker RSS、容器限额、CPU、p95、拒绝率；同时考虑 HTTP 请求体缓冲、解码前准入与像素上限。根据数据确定并发保护、上传大小限制及超限响应，而不是直接把 6 MB 改成 2 MB。仅在解码处加信号量也不保证整体内存峰值上限。
- **验收：** 旧 vc51 合法图片不被误拒，EXIF/GPS、内容摘要及识别质量不变；过载可控拒绝，无 OOM，无超额真实 AI 派发；合成流量测试使用 Mock，不产生供应商费用。

##### S03 · P1：发送额度查询随账本增长退化

- **位置：** `backend/app/send_limits.py:130-152`；来源 B §六 P2-2。
- **证据：** `NOT IN`/`IN` 子查询涉及历史消费与真实预留。大历史量的性能退化为源码推断，未提供 PostgreSQL 执行计划或实际慢查询数据。
- **优化：** 用真实执行计划确认查询范围与索引；在等价前提下考虑相关 `NOT EXISTS`、按有效维度过滤及必要索引。全站额度与每用户额度必须分别保持正确计算，不能把用户过滤误用于全站统计。检查 NULL、关联键、未知预留、跨周期及状态转换语义。
- **验收：** 旧新实现逐样本额度结果、预算预留、发送消费和账本完全一致；并发抢最后一个名额、异常恢复、跨用户隔离通过。保留历史 ¥2.20 `unknown`，不得擅自清零、结算或释放。

##### S04 · P2：AI 状态轮询额外一次查询

- **位置：** `backend/app/main.py:233-241、359-361`；来源 B P1-3。
- **证据：** `GET /v1/ai/requests/{id}` 在 B 中为 3 条 SQL（认证、请求、结果）。
- **优化：** 在保持鉴权、用户范围及结果可见性检查的前提下，将请求与结果查询合并为 `LEFT OUTER JOIN`；保留无结果、已确认、TTL 清理及错误状态行为。
- **验收：** 对照 SQL 计数（候选目标 2 条）和响应契约；重点测试空结果和跨账号访问，不缓存认证状态。

##### S05 · P2：Keystore 重复读取（先确认托管模式适用性）

- **位置：** `mealDetail.ts:57`、`apiKeyStore.ts:56-70`、`jobRunner.ts:175、195-207、335-336`；来源 A P1-2/P1-3。
- **证据：** A 源码分析指出详情调用可能读 3 个 SecureStore 项，旧 Key 识别任务可能累计读取 9 项。未证明当前 hosted-internal vc51 实际经过旧 BYOK 路径，也未测 Android 耗时。
- **优化：** 先核实当前构建的真实调用路径。只有确认托管模式存在无意义读操作才去除；旧模式可考虑仅缓存非敏感 instance ID 并严格失效，不能缓存 Key 明文、改变发送前真实校验或弱化撤销。A 的示例仍调用 `loadVerified()`，并未证明减少了强校验读次数。
- **验收：** 托管路径无旧 API Key UI 复活；若改旧模式，覆盖 Key 保存、删除、轮换、验证失败、并发发送和账号切换。

##### S06 · P2：食谱资源体积（实际包核验优先）

- **位置：** `assets/recipes/`、`recipeCovers.generated.ts`、`metro.config.js`、`remoteRecipeAssets.ts`；来源 A P1-4、C P0-1。
- **证据：** 321 张 WebP 在源目录占约 24–24.5 MB；C 建议重编码节省约 16 MB，A 提议双尺寸。实际 APK 减重并未测量，且 A 说明托管构建已做远端资源替换。
- **优化：** 先只读分析现有 0.4.0 vc51 hosted-internal APK 的 ZIP 条目、实际打包资源、JS bundle 和尺寸。若未打包封面，不将源目录体积当成 APK 缺陷；若确有无用资源，再保留原图、试验重编码或生成规则，并验证清晰度与离线缓存。
- **验收：** 实际同模式、同签名构建体积对照；2x/3x 屏目检和食谱资源一致性验证。无需为了检查包体专门构建新 APK。

##### S07 · P2：同步状态统计与营养计划查询字段

- **位置：** `cloudSync.ts:121`、`dashboardRepository.ts:112`；来源 A N1/N2。
- **优化：** 检查 `getStatus()` 聚合是否可只扫描需要的 pending/isolated 状态；保留空表的 0/NULL 处理和所有状态口径。营养计划读取改为实际消费者所需字段，避免无用 `input_json` / `calculation_json` 大字段跨桥读取。不要误删其他需要完整计划快照的路径。
- **验收：** 旧新查询结果逐项一致、实际查询计划及读取字节数复测；同原项 3 一起实施。

##### S08 · P2：食谱列表、主题及回调的局部渲染优化

- **位置：** `RecipesScreen.tsx`、`ui/moonlight/theme.tsx:27`、`App.tsx:97`；来源 A N3/N5/N6、C P2-6。
- **优化：** 在依赖完整的前提下对食谱本地过滤 `useMemo`、稳定 Theme Provider value、卡片 props 与日期选择回调；避免无关渲染引起重复过滤和卡片更新。不新增视觉设计，不改分类、搜索、日期范围或隐藏项规则。
- **验收：** React Profiler 观察实际提交次数；现有 UI 用例及动态主题、搜索和日期变化通过。与原项 7 联动；不为 memo 化单独重构页面。

##### S09 · 观察：首页完整快照 JSON 签名及详情页重复渲染

- **位置：** `useLocalSnapshot.ts:40-47`、`MealResultScreen.tsx`、`app/screens/MealRoute.tsx`；来源 C P1-4、B §六 P2-4。
- **证据：** 完整 dashboard 序列化用于内容去重，详情页可能随根组件其他状态变化而重渲染；源码推断，未测当前 Android JS 帧时间。
- **决策：** 保留现有快照去重；若实测明显耗时，使用完整的可见语义指纹或严格等价比较。不能套用 C 的精简示例而漏掉食物名称、宏量营养、目标或其他渲染字段。详情页仅在 Profiler 显示收益时稳定 props 或局部 memo。
- **验收：** 同热量但名称变化、蛋白质/脂肪/碳水变化、目标变化、状态更新都能及时显示；与原项 11、14 联合观察。

##### S10 · 观察：数字动画每帧 React 更新

- **位置：** `ui/qingshi/Texture.tsx:12-30`；来源 B §六 P2-3。
- **决策：** 真机记录帧时间后才考虑降低采样或采用支持的原生动画机制。普通 `Animated.Text` + `useNativeDriver` 并不自动支持动态文本内容；保留数字终值、无障碍及 reduceMotion 语义。

##### S11 · 观察：历史版本迁移启动回填

- **位置：** `migrations.ts:531-545`；来源 C P1-3（报告概括为 v13/v14，展示证据主要是 v13 逐行回填）。
- **决策：** 当前 vc51 已进入 v15 数据路径，历史升级时的一次性开销不作为当前热路径阻断。不要直接改写已发布迁移、跳过旧数据回填或把未完成回填数据当作完整数据同步。未来旧库启动实测确有问题时，再设计可恢复且语义完整的升级方案。

##### S12 · 观察：JSON 判定列与 SQLite 缓存参数

- **位置：** `jobFilters.ts`、`sqlFragments.ts`、`migrations.ts`；来源 C P2-5、A N7。
- **证据：** C 的 JSON 探测对照 p50 0.23→0.10 ms（特定合成样本），绝对收益小；A 提议将缓存从 8 MB 增至 16 MB，未有真机收益证据。
- **决策：** 不为此单独新增 SQLite v16 迁移或扩大缓存。若数据增长后证明必要，核对生成列表达式与实际谓词等价、运行时 SQLite 版本、索引是否被使用、写放大及低内存设备占用。

##### S13 · 观察：食谱 AI 完整目录提示词

- **位置：** `recipeRequest.ts:28-46`；来源 C P2-8。
- **证据：** 报告估计 321 条食谱约 30–40 KB 文本，可能被前缀缓存命中；未测当前托管服务端实际 token 和缓存命中。
- **决策：** 先核对 hosted-internal 实际调用链、服务端目录及现有 token 账单。候选集预筛可能缩小推荐范围，属产品行为变更；本轮不改推荐算法、不为性能测试触发真实 AI。未来专项应同时比较召回质量、成本、时延与缓存命中率。

##### S14 · 观察：队列领取、准入和空闲轮询开销

- **位置：** `queue.py:193、427`、`claim()`、`worker.py`；来源 B P1-4/§六 P2-1、C P3-9。
- **决策：** 无锁预检及锁内复核均保留；不能用旧预检值代替锁内当前状态。领取的两个 `occupying()` 聚合可在等价且不扩大内存或锁范围时合并，但现有并发下收益小。原报告已排除有界的空队列轮询候选，本补充不重新升级其等级。保留派发前安全检查、发送边界和控制 epoch；若未来调低轮询频率，需测空闲负载及建单到领取延迟。

##### S15 · 观察：健康检查及长期历史请求保留

- **位置：** `main.py:225-231`、`ai_requests` 保留策略；来源 B §六 P2-5、§7.2。
- **决策：** 不为减少两条 SQL 删除 readiness 所需的依赖或 schema 检查；不按 90 天直接归档/删除 AI 幂等 tombstone。只有在明确长期重放、账务对账、审计留存与数据删除契约后才评估归档，不能改变现有幂等语义。原项 6 的复合索引已是低风险的首选措施。

##### S16 · 不采纳／暂缓：降低 SQLite 持久性及扩大连接架构

- **来源：** C P0-2、A P1-5。
- **决策：** 保持现有 `synchronous=FULL` 语义、`secure_delete=ON`、WAL 与读写串行设计。若源码只依赖默认值，核查真实运行 PRAGMA，不把默认推测当现场证据。C 的基准采用内存数据库，不包含真实 fsync；`NORMAL` 的断电持久性取舍不能通过普通进程强杀充分验证，`FAST` 也不等同原隐私清除语义。暂不增加第二条连接，先以缩短长事务解决排队。
- **说明：** `secure_delete=ON` 也不等于能擦除所有 WAL、备份及闪存历史副本，不扩张现有隐私承诺。

##### S17 · 不采纳／暂缓：同步读锁替换及一般代码卫生重构

- **来源：** B P1-1、C §4。
- **决策：** B 的 advisory lock 示例只让读路径拿 advisory lock、写入和注销仍拿用户行锁，不能维持原跨路径互斥；同一 advisory 排他锁也不会让同用户拉取真正并行。当前保留用户锁及既有锁顺序，先做批量查询缩短持锁时间。大型文件拆分、生成物移动、批量修改 `catch {}` 不进入本轮。若具体异常影响恢复或诊断，可单独补充经过脱敏的结构化日志，不输出健康正文、Token 或密钥。

#### D. 合并后的性能测量基线

| 指标 | 已有报告数据 | 0.4.1 验收方式 |
|---|---|---|
| 首次本地清单构建 | A：3000 餐，178 ms | 同规模对照总时间、最长事务、UI 读排队 p95；分别测普通及大历史量真机 |
| 脏实体序列化 | A：200 餐 9–11 ms；B：200 实体 1203 SQL、18.25 ms | 分别复跑各报告夹具；按完整操作计数，含 BEGIN/COMMIT、查询及更新；区分单批与全流程 |
| 同步状态读取 | A：7.5 MB 清单时 SELECT * 1.16 ms，显式列 0.05 ms | 普通状态读取不返回大型 manifest，测传输字节及读取耗时 |
| `loadBatch` | C：50 行约 100 次逐行查询/更新 | 批量 JOIN 与 attempts 更新；保留 base revision 和重试语义 |
| 新 Push | B：50 条 456 SQL | 隔离 PostgreSQL 同规模对照语句数、事务时间、锁等待及吞吐 |
| Bootstrap | B：50 条 58 SQL | 版本 JOIN 后测完整分页；另测原项 4 的首次快照构建（不能混为同一阶段） |
| AI 状态轮询 | B：3 SQL/次 | 候选 2 SQL/次，契约与鉴权不变 |
| 首页普通读路径 | C：4000 餐 p50 0.50 ms / p95 0.69 ms | 保留原有性能守卫，不重复重写热点 SQL |
| 上传并发 | B：极端峰值 1.28 GB 为模型估算 | 实测并发 RSS、拒绝率和耗时，不以模型作为压测通过证据 |
| 注销全局锁 | D：静态发现，暂无锁等待基线 | 隔离 PG 合成大历史用户注销并发另一账号派发/完成/恢复，测锁等待 p95 和吞吐 |
| 食谱/照片体验 | D：静态发现，暂无真机基线 | 连续搜索取消率、网络请求数；原生锁等待、JS 哈希耗时、峰值内存和照片崩溃恢复 |

**计数约束：** B 提出的 200 实体 ≤10 SQL、单事务 ≤25 实体不是可直接同时使用的统一阈值；多批事务本身即产生额外语句。应先定义同一统计口径，再记录每批 SQL、整个流程 SQL 及最长锁持有时间。所有目标必须服从数据正确性；不因未达到未经验证的估算而无限重构。桌面基准仅作为实验室比较，Android 真机与 PostgreSQL 的实际结果单独记录，不使用固定倍数外推。

#### E. 0.4.1 统一实施顺序（覆盖原报告和补充项）

| 批次 | 纳入项 | 执行决策 |
|---|---|---|
| 0：基线与范围 | D 1—16、S01—S17 | 在实际 HEAD 核实未解决项；0.4.0 先完成受控真机云同步与 AI 功能验收。对原项 1 尽早进行隔离锁复现；扩大 AI 使用范围前修复，不与大规模注销并行测试真实 AI。 |
| 1：注销与全局 AI 锁 | D 1 | 优先缩短全局锁覆盖历史清理范围；保留状态机、幂等、账务和注销屏障。 |
| 2：客户端云同步 | D 2、3；S07 | 批量读取、短事务、恢复清单、按需读取字段；同步状态统计及营养计划列选择低风险合并。 |
| 3：服务端云同步 | D 4、5；S01 | 快照集合式构建、bootstrap/replay JOIN、新 Push 批量预取；保留锁顺序及数据一致性。 |
| 4：后端热路径 | D 6、16；S03、S04 | 复合索引、清理索引、额度查询、轮询 JOIN。若必要新增迁移，当前生产基线为 0013，迁移编号按实际最新 head 确定（无新迁移时预计为 0014）。 |
| 5：图片与上传容量 | D 8、9；S02 | 先测真机和隔离服务端，再进行原生摘要、照片锁范围收敛及并发保护；保持 `.part`、原子发布、释放、会话切换和异常恢复。 |
| 6：食谱及局部体验 | D 7；S08 | 取消失效请求、适当防抖、缓存/合并；局部 memo。D 11 及 S05 在确认现有托管路径和收益后可随批实施。S06 先只读检查现有 APK。 |
| 7：暂缓项 | D 10、12—15；S09—S17 | 除非测得显著瓶颈或新正确性证据，不纳入本轮；S16、S17 所列不安全方案不采纳。 |
| 8：统一验收 | 所有实际修改项 | 全量回归、隔离 PostgreSQL 迁移与恢复、双设备/账号、Android 真机性能前后对比；统一构建和发布，不按每个报告分别出包。 |

批次为逻辑工作顺序，可在隔离工作区并行做只读分析和独立验证；同一同步、账务或数据库模块不安排多个 Agent 无协调并行写入。普通本地修复、测试和独立提交直接进行，不要求逐项审批。已经修复且有等价证据的项目跳过，不再次开启全量审查。

#### F. 统一验收与发布边界

- **数据与同步：** 原有用户数据、本机离线记录、照片及健康档案不丢失；覆盖首次同步中断、批间编辑、重放、双设备冲突、generation/reset 防复活、账号切换、注销、快照版本及授权撤销。照片字节、本机路径、原始 AI 响应不进入健康同步载荷。
- **账务与安全：** 保持发送前强校验、即时会话撤销、派发 epoch/fence/lease、全站及个人额度、历史 unknown、账本与请求墓碑。未经单独授权不调用真实 DeepSeek、不恢复派发、不改变费用政策。
- **照片：** 保持原照片生命周期、临时文件清理、EXIF/GPS 剥离及 SHA-256 对同一最终 JPEG 字节的语义；原生锁优化不得允许注销/释放后重新发布已失效文件或留下孤儿文件。
- **测试：** `npm run verify`、服务端 pytest、Ruff、密钥扫描等按最新仓库脚本执行；新增定向回归及隔离 PostgreSQL 并发测试。历史 928 个逻辑测试、415 个 UI 测试及 423 个 PG 测试通过是先前基线，并非本补充报告的新测试结果。实际新增测试后按当前数量汇报，不要求恰好等于旧计数。
- **发布：** 当前已部署 0.4.0 / vc51、香港 Alembic 0013 的功能基线与性能开发分开保留。默认本地构建、原签名、`com.aihealth.mvp`、`hosted-internal`，versionCode 按实际版本顺延；不为单项优化重复出包。生产部署、数据库迁移、真实 AI 费用、真实用户数据删除与健康数据上传均须按既有授权边界处理；不自动 Push。
- **汇报：** 每个原项及 S 项标明已修复、已在现状解决、实测不成立、暂缓或不采纳；给出实际前后基准、测试证据和剩余风险，避免只报预计提升或重复撰写新的全量审查报告。

**补充结论：** 原报告 16 项继续作为主清单，S 项用于补足范围及决策依据，并非 17 个均需修复的新缺陷。新增重点是服务端新 Push SQL 放大、上传并发容量以及发送额度查询增长风险；其余根据实际模式、收益和安全边界择优实施。四份报告均未在本补充审阅中重新运行源码或真机测试；生产性能及优化收益须以后续实测为准。


---

<a id="report-performance-audit-2026-11-25"></a>
## 全量代码检查与性能优化报告

| 项 | 内容 |
|---|---|
| 日期 | 2026-11-25 |
| 范围 | `health-ai-app/src`（213 个 TS/TSX，24,895 行）、`health-ai-app/__tests__`（141 个测试文件）、`backend/app`（27 个 PY，6,055 行）、`assets/`、Metro/Jest/TS 配置 |
| 方法 | 静态检查全量执行 + 读路径基准（node:sqlite 3.51.2 复刻真实 schema 与 SQL）+ 针对性代码走查 |
| 排除 | **未打开 `docs/audits`、`docs/reports`、`项目进度与交接.md` 等任何既有审核/交接文档**；结论只来自当前代码与本次实测 |
| 变更 | 本次仅输出报告，未修改任何业务代码与资源 |

---

### 0. 结论摘要

| 优先级 | 事项 | 一句话结论 |
|---|---|---|
| **P0** | 安装包体积 | `assets/recipes` 321 张 720×720 WebP 共 **24.5 MB**（中位 75 KB），是全仓库最大的一处可回收体积，重编码可省约 **16 MB** |
| **P0** | SQLite 写入代价 | WAL 下仍是默认 `synchronous=FULL`，每次 COMMIT 两次 fsync；`secure_delete=ON` 让删除整页清零。识别落库、批量删除的延迟与 WAL 放大都来自这里 |
| **P1** | 升级卡启动 | 迁移 v13/v14 在迁移事务内逐行做 JS 回填，老用户升级时一次性跑完 |
| **P1** | 首页快照去重 | 用 `JSON.stringify(整份 dashboard)` 当签名，每次完整刷新都全量序列化 |
| **P2** | 其余 5 项 | JSON 读热点、食谱过滤未 memo、同步批量 N+1、食谱 AI 全量目录、后端领取双重聚合 |

**总体判断：数据层已经调好，不是瓶颈。** 首页快照在 4,000 餐规模下 p50 = 0.50 ms，最坏场景（15 餐 × 8 条历史任务）整天看板 1.44 ms，查询计划全部走索引、无全表扫描。真正值得动手的是**资源体积、写入持久化参数、启动期迁移**这三类，而不是再加索引或改 SQL。

---

### 1. 检查基线（全部实测，非估算）

#### 1.1 静态检查

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | **0 个错误**。`strict` + `noUncheckedIndexedAccess` 全开 |
| `npx eslint . --max-warnings=0` | **0 error / 0 warning** |
| `any` 出现次数（`src`） | **0** |
| `src` 内 `console.log` | **0**（统一走 `infrastructure/logging`） |

#### 1.2 测试

| 套件 | 结果 |
|---|---|
| `npm test`（node:test，领域/持久化/流程） | 930 个，**928 通过，2 跳过，0 失败** |
| `npm run test:ui`（jest + RNTL） | **42 个套件 / 415 个用例全部通过** |
| `backend: pytest` | **394 通过，29 跳过** |

#### 1.3 规模

| 区域 | 文件 | 行数 |
|---|---|---|
| App `src` | 213 | 24,895 |
| 测试 | 141 | — |
| 后端 `app` | 27 | 6,055 |
| 图片资源 | 321 封面 + 品牌图 | **24.5 MB** |

Top 5 最大文件：`recipeData.generated.ts` 5,822 行（生成物）、`mealRepository.ts` 1,057、`MealResultScreen.tsx` 629、`jobRunner.ts` 607、`migrations.ts` 551。

#### 1.4 数据层基准

场景：真实 schema（含 v7/v8 热点索引），node:sqlite 3.51.2（与 Expo SDK 58 一致），内存库、桌面 M 系列。

| 读路径 | p50 | p95 |
|---|---|---|
| 首页快照（4,000 餐） | 0.50 ms | 0.69 ms |
| 首页快照（400 餐） | 0.26 ms | 0.45 ms |
| 整天看板（15 餐 × 8 历史任务，`result_json` ≈ 2.3 KB） | 1.44 ms | 2.01 ms |
| 单餐详情 | 0.64 ms | 1.07 ms |
| `listActiveMeals(50)` | 0.96 ms | 1.16 ms |
| `readDashboardJobStates` | 0.01 ms | 0.02 ms |

查询计划抽样（`readDashboardJobStates`）：

```
SEARCH m USING INDEX idx_meals_statistics_date (statistics_date=?)
CORRELATED SCALAR SUBQUERY 1
SEARCH j USING INDEX idx_ai_jobs_meal_created (meal_id=?)
USE TEMP B-TREE FOR LAST TERM OF ORDER BY
```

结论：索引覆盖到位，临时 B 树只出现在「单餐内几条任务的 id 兜底排序」上，可忽略。

---

### 2. 已经做对的部分（不建议再动）

这些是同类项目里最常被写坏的地方，本仓库已经处理正确，**重复优化只会增加回归风险**：

1. **单连接串行化 + 写/读事务分离**：`createSerializedDatabase` 用 `BEGIN IMMEDIATE` 写、`BEGIN DEFERRED` 读，心跳不再抢写锁（`sqlDatabase.ts`）。
2. **热点索引按实测补，而不是凭感觉**：v7（`idx_ai_jobs_meal_created`、`idx_photos_meal_status` 等 5 个）、v8（`idx_ai_jobs_photo`，注释记录了 28.8 ms → 15.9 ms 的实测）。
3. **心跳去重**：`showDashboard`/`showPlanning` 有签名比较，`refresh(deps, false, false)` 跳过日历与 Key 读取，30 s 空转不引发整树 reconcile（`useLocalSnapshot.ts:40-73`）。
4. **识别轮询按指纹驱动**：运行中 2 s / 空闲 30 s，先用 `inFlightJobSignature()` 判断，签名没变就不查库（`useAppLifecycle.ts:92-128`）。
5. **首屏不阻塞**：`useAppBoot` 先出骨架再填快照；目录遍历、孤儿回收、保留策略全部挪到 `deferredStartupMaintenance`。
6. **600 KB 食谱库延迟求值**：Metro `inlineRequires: true`，进食谱页或首次 AI 提问才解析（`metro.config.js:19-25`）。
7. **列表虚拟化配置完整**：`FlatList` 带 `getItemLayout`、`windowSize={5}`、`extraData`，321 张卡片不会全部驻留内存。
8. **图片两级压缩 + 上传缓存**：落盘 2048 px / 缩略图 320 px；上传前 1280 px 重编码并做 in-flight 合并 + LRU（`preparedImageCache.ts`）。
9. **动画尊重 reduceMotion**，能用原生驱动的都用（38 处 `useNativeDriver`），其余是宽度类布局动画，无法原生驱动属正常。
10. **状态镜像用单条 SQL 完成**：`syncMealStatusFromJobs` 一条 UPDATE 搞定，不是逐餐查询；且带 `status IS NOT <计算值>` 守卫避免无意义写入。

---

### 3. 优化清单

#### P0-1　安装包体积：24.5 MB 食谱封面

**现象**
`assets/recipes/` 下 321 张 `720×720` WebP，总计 24.5 MB；中位 75 KB、最小 36 KB、最大 103 KB，10 张超过 100 KB。

**为什么是浪费**
卡片展示位是 170 dp 宽，3x 屏 ≈ 510 px，512 px 已足够；720 px 多出的像素在屏幕上不产生可见差异，却按平方增加体积。当前编码密度约 1.4 bit/px，明显偏高。

**方案**（三选一，建议 A）

| 方案 | 做法 | 体积 | 代价 |
|---|---|---|---|
| **A（推荐）** | 重编码为 512×512、质量 78，仍用 WebP | 约 **8 MB**（−16 MB） | 需抽样目检；`scripts/import-recipes.ts` 生成流程加一步即可长期生效 |
| B | 保留 720 px 但降到质量 65 | 约 12 MB | 大图仍偏大，收益只有一半 |
| C | 托管构建走远端封面（`remoteRecipeAssets.ts` 已有此路径），本地包只留首屏可见的 N 张 | 约 1–2 MB | 离线首次进入食谱页需要联网 |

```python
# scripts/optimize-recipe-covers.py（建议新增，需先抽样目检 10 张）
from PIL import Image
from pathlib import Path

SRC = Path("assets/recipes")
for path in SRC.glob("*.webp"):
    im = Image.open(path).convert("RGB")
    if max(im.size) > 512:
        im.thumbnail((512, 512), Image.LANCZOS)
    im.save(path, "WEBP", quality=78, method=6)
```

**收益**：APK/AAB 减约 16 MB（−65%），直接改善下载转化、安装时长与低端机首次启动。
**风险**：低。需要在 2x/3x 屏上目检卡片清晰度；重编码不可逆，先备份或从源仓库重新生成。
**验收**：`du -sh assets/recipes` ≤ 9 MB；食谱列表卡片在 3x 屏无可见模糊；`npm test` 中食谱一致性用例仍通过。

---

#### P0-2　SQLite 写入代价：每次提交 fsync + 整页安全删除

**现象**
`migrations.ts:511-518`：

```ts
await db.execAsync('PRAGMA journal_mode = WAL;');
await db.execAsync('PRAGMA foreign_keys = ON;');
await db.execAsync('PRAGMA secure_delete = ON;');
await db.execAsync('PRAGMA wal_autocheckpoint = 400;');
await db.execAsync('PRAGMA cache_size = -8000;');
await db.execAsync('PRAGMA busy_timeout = 4000;');
```

缺 `synchronous`，因此沿用默认 `FULL`：**每次 COMMIT 都要等 WAL 落盘并同步目录**。WAL 模式下官方推荐 `NORMAL`。

**为什么在这是真问题**
一次识别落库要写：`meals`(UPDATE) + `ai_jobs`(UPDATE) + 6× `food_items`(INSERT) + 6 次 `sync_outbox` 触发器 + 版本推进，虽在一个事务里，但**识别过程中状态流转会产生多次 COMMIT**；「取消一条待处理 → 重试」也是多次提交。批量删除 50 条餐食时，`secure_delete=ON` 还会对每个被腾空的页做清零重写，WAL 体积随之放大。

**方案**

```ts
// migrations.ts applyPragmas()，在 journal_mode 之后加两行
await db.execAsync('PRAGMA synchronous = NORMAL;');   // WAL 下的标准配置
```

`secure_delete` 需要产品决策，二选一：

| 取值 | 行为 | 代价 |
|---|---|---|
| `ON`（现状） | 删除时整页清零，磁盘上不留痕迹 | 删除慢、WAL 放大 |
| `FAST`（SQLite ≥ 3.42，当前 3.51.2 支持） | 只清零被删单元内容，不做整页擦除 | 明显更快；但空闲页里可能残留旧数据 |

**收益**：`synchronous=NORMAL` 省掉约一半 fsync，识别落库与批量删除的提交延迟按机型可降 5–20 ms/次；`FAST` 进一步降低删除路径的写放大。
**风险**：`NORMAL` 下**断电/强杀可能丢失最后若干已提交事务**（不会损坏数据库，不会读到半条记录）。对「本机健康记录」可接受——数据仍在，只是最后一次写入可能没落盘；但这是**语义变更，必须明确接受**。`secure_delete=FAST` 涉及隐私承诺，需与「清除本机数据」的对外文案核对后再定。
**验收**：`clear-data` / 批量删除用例全绿；连续 200 次保存餐食后 `PRAGMA wal_checkpoint` 体积对比；强杀进程后重启，只允许丢最后一条记录、不允许出现损坏。

---

#### P1-3　迁移 v13/v14 在事务内逐行回填，升级时卡启动

**现象**
`migrations.ts:531-545`：

```ts
if (m.version === 13) {
  const rows = await txn.getAllAsync(...);
  for (const row of rows) {
    const estimate = estimateManualFood(row.display_name, row.portion_note);
    if (estimate) await txn.runAsync('UPDATE meal_food_corrections SET estimate_json=? WHERE id=?', ...);
  }
}
```

每一行一条 UPDATE，全部在**一个迁移事务**里，且 `migrate()` 在首屏之前 await。重度用户的 `meal_food_corrections` 可能有几百到上千行，升级那一次启动会明显变慢（低端机可达数百 ms 到数秒），期间 `useAppBoot` 停在 `StartupFallback`。

**方案**：把回填改成可续的分批任务。

1. 迁移里只加列、不写数据（`estimate_json` 允许 NULL，读取侧已有 `!estimate` 分支视为不完整，语义等价）；
2. 在 `deferredStartupMaintenance` 里分批 `UPDATE ... WHERE estimate_json IS NULL LIMIT 200`，每批之间让出事件循环；
3. 用 `app_settings` 记一个 `backfill_v13_done` 标记，全部完成才停。

**收益**：升级启动时间与新装一致；回填进度可中断、可续跑。
**风险**：低。回填期间这些历史的「手动补充」营养按现有逻辑算不完整（本来就是这样），完成后自动恢复。
**验收**：构造 1,000 行 `meal_food_corrections` 的库，冷启动耗时 < 100 ms；回填中断后重启能继续且不重复写。

---

#### P1-4　首页快照去重签名用整份 JSON 序列化

**现象**
`useLocalSnapshot.ts:40-47`：

```ts
const showDashboard = useCallback((next: DashboardState) => {
  const sig = next.kind === 'ready' ? JSON.stringify(next.data) : null;
  if (sig !== null && sig === dashboardSig.current) return;
  ...
```

用整份 `DashboardData`（含每餐 `names[]`、`recognition`、`mealId`）序列化后做相等判断。以 15 餐计，每次约 15–25 KB 字符串；每次完整刷新（切回首页、识别结束、改日期）都要算一遍并产生一个临时大字符串。

**方案**：让 `aggregateDashboard` 顺手产出轻量指纹，或退化为按字段比较。

```ts
// 最小改动：比较影响界面的标量 + meals 的身份与关键字段
const sig = next.kind === 'ready'
  ? `${next.data.statisticsDate}|${next.data.total?.kcal}|${next.data.incompleteCount}|${next.data.target?.kcal}`
    + '|' + next.data.meals.map(m => `${m.id}:${m.status}:${m.nutrition?.kcal ?? '-'}:${m.jobState ?? '-'}`).join(',')
  : null;
```

**收益**：每次刷新省一次全量序列化（≈0.2–0.5 ms JS 线程 + GC 压力），行为不变。
**风险**：低，但**必须保证指纹包含所有会影响渲染的字段**，否则会出现「数据变了界面不刷新」。上面的字段清单覆盖了首页实际读取的 `total/incompleteCount/target/meals[*].status|nutrition|jobState`；`names` 只在 meals 变化时一起变，可不入签名。
**验收**：`__tests__/ui/local-snapshot-stability.test.tsx` 与 `home-snapshot.test.tsx` 全绿；识别完成后首页行状态仍会更新。

---

#### P2-5　JSON 读取热点：把「退役替换任务」物化成索引列

**现象**
`jobFilters.ts:16-31` 的 `retiredReplaceJob()` / `officialPhoto()` 在**每次读取**时对每条候选任务跑 2 次 `json_extract` + 2 次 `json_valid`，被首页看板、记录列表（50 行）、餐食详情共用（`sqlFragments.ts:18` 的 `activeResultJson()` 同理）。

**实测**（200 餐，每餐 10 条任务、其中一半是退役替换任务，`result_json` ≈ 2.3 KB）：

| 版本 | p50 | p95 | 结果 |
|---|---|---|---|
| 现状：每次读解析 JSON | 0.23 ms | 0.33 ms | — |
| 虚拟生成列 + 索引 | **0.10 ms** | 0.18 ms | 逐行一致 ✔ |

**方案**：用 SQLite 虚拟生成列承载判定，再对该列建索引（写入时算一次，读取时零解析），**应用代码一行都不用改**：

```sql
-- migration 16
ALTER TABLE ai_jobs ADD COLUMN retired_replace INTEGER GENERATED ALWAYS AS (
  CASE WHEN idempotency_key LIKE 'replace_photo:v1:%'
    AND COALESCE(json_extract(CASE WHEN json_valid(result_json) THEN result_json ELSE '{}' END,'$.replace_review.mode'),'replace')!='correction'
    AND COALESCE(json_extract(CASE WHEN json_valid(result_json) THEN result_json ELSE '{}' END,'$.replace_review.status'),'pending')!='accepted'
  THEN 1 ELSE 0 END) VIRTUAL;
CREATE INDEX IF NOT EXISTS idx_ai_jobs_retired_replace ON ai_jobs(photo_id, retired_replace);
```

然后把 `officialPhoto()` 的子查询谓词换成 `replacement.retired_replace=1`（其余不变），`recent_retired` 则不需要改——生成列自动跟随 `result_json` 更新。

**收益**：该探测在 200 行量级降 **57%**；当前界面每次只读 15–50 餐，绝对收益约 0.1–0.3 ms，属于「顺手做掉、为数据增长留余量」而非救火项。
**风险**：中低。生成列表达式必须确定性（`json_extract`/`json_valid` 满足）；`ALTER TABLE ... ADD COLUMN ... VIRTUAL` 在 SQLite ≥ 3.31 可用（当前 3.51.2）。上线前需在真机跑一次全量迁移并核对 `officialPhoto` 结果集不变。
**验收**：迁移后 `PRAGMA integrity_check` 通过；`__tests__/legacy-replace-jobs.test.ts`、`excluded-evidence.test.ts` 全绿；上述基准复跑 ≤ 0.12 ms。

> 说明：这条**不建议现在单独排期**。数据层已足够快，只有当日均记录量或历史任务数再上一个数量级时才值得动。

---

#### P2-6　食谱列表过滤未 memo

`RecipesScreen.tsx:150`：

```ts
const recipes = catalog ? resource.value?.recipes ?? [] : filterRecipes(query, category);
```

`filterRecipes` 对 321 条做「去空白 + 小写 + includes」，而这一行在**每次渲染**都会执行——滚动触发的 `chipsHeight`/`wash` 布局回写也会触发渲染。

```ts
const recipes = useMemo(
  () => (catalog ? resource.value?.recipes ?? [] : filterRecipes(query, category)),
  [catalog, resource.value, query, category],
);
```

**收益**：每次无关渲染省约 0.05–0.1 ms，改动一行。**风险**：极低。**验收**：`recipes.test.tsx` 全绿，搜索与类别筛选行为不变。

---

#### P2-7　云同步 `loadBatch` 逐行两条 SQL

`cloudSync.ts:255-266`：每行先 `SELECT revision FROM sync_entity_versions`，再 `UPDATE sync_outbox SET attempts=attempts+1`。50 行 = 100 条语句。

**方案**：一条 JOIN 拿齐 `base_revision`，一条 `UPDATE ... WHERE operation_id IN (...)` 批量加计数。

```ts
const rows = await tx.getAllAsync<OutboxRow & { revision: number | null }>(
  `SELECT o.*, v.revision FROM sync_outbox o
     LEFT JOIN sync_entity_versions v ON v.entity_type=o.entity_type AND v.entity_id=o.entity_id
    WHERE o.state='pending' AND o.payload_json IS NOT NULL
    ORDER BY o.updated_at,o.operation_id LIMIT ?`, [PAGE_LIMIT]);
await tx.runAsync(
  `UPDATE sync_outbox SET attempts=attempts+1 WHERE operation_id IN (${rows.map(() => '?').join(',')})`,
  rows.map(r => r.operation_id));
```

**收益**：同步一轮的语句数从 100+ 降到 2+，事务持有时间随之缩短（对并发写更友好）。
**风险**：低，注意 `IN` 占位符上限（50 个远低于 999）。**验收**：`cloud-sync-engine.test.ts`、`cloud-sync-repository.test.ts` 全绿。

---

#### P2-8　食谱 AI 每次上传整份目录

`recipeRequest.ts:28-46`：`RECIPE_SYSTEM_PROMPT` 把 321 条食谱（id|名称|类别|难度|前 5 个原料，每条约 90–120 字）全量拼进 system prompt，约 30–40 KB；每次提问都发一遍。

固定前缀能命中服务端前缀缓存，**钱不一定多花**，但首字节延迟与上下文占用是实打实的，且换会话/换设备后缓存失效。

**方案**：先用本地 `filterRecipes` 按关键词/类别粗筛，再拼 prompt（保留「规则段 + 精选 60–80 条」结构）。需要接受「未预筛进来的菜推荐不到」，可用「用户点『再换一批』时扩大范围」兜底。
**收益**：prompt 体积降 70–80%，首字延迟与单次成本同步下降。
**风险**：中，属于产品行为变更（推荐结果集变窄），需产品确认后再做。**验收**：`recipe-assistant.test.ts`、`recipe-consistency.test.ts` 全绿，且人工抽 20 条提问无「明明库里有却推荐不到」的高频抱怨。

---

#### P3-9　后端 `claim()` 每次领取跑两次 `occupying()` 聚合

`backend/app/queue.py` 的 `claim()` 里先算 `active = COUNT(*) WHERE occupying()`，再算 `blocked_users = SELECT user_id WHERE occupying()`。两条都在同一事务里、条件一致，可合并为一次查询后在 Python 侧派生计数。

**收益**：每次领取少一次聚合；当前并发（worker 数个位数）下影响很小，属于长期整洁性优化。**风险**：低。**验收**：`test_queue.py`、`test_s1_s6_queue.py` 全绿。

---

### 4. 代码卫生（非性能，但影响后续维护速度）

| 项 | 现状 | 建议 |
|---|---|---|
| 超大文件 | `mealRepository.ts` 1,057 行、`jobRunner.ts` 607、`migrations.ts` 551 | 按用例拆：`mealRepository` 可拆「读/写/任务领取/状态镜像」四块，`migrations` 可把 v14 的 40 个触发器抽成生成函数 |
| 静默吞异常 | **77 处** `catch {}` | 多数是有意降级，但至少补 `logger.debug('...', { code })`，否则线上排障只能靠猜 |
| 生成物与源码混放 | `recipeData.generated.ts`（598 KB）与手写代码同目录 | 已用注释标明生成来源，可接受；建议在 CI 里加「重新生成后 diff 为空」的校验，防止手改 |
| 文档 | `docs/` 已有 `audits`/`reports`/`performance` 多套体系 | 本次报告独立命名，不覆盖历史 |

---

### 5. 建议执行顺序

**第 1 批（低风险、可当天上）**
1. P2-6 食谱过滤 memo（1 行）
2. P2-7 同步批量查询
3. P1-4 快照签名轻量化
4. P3-9 后端聚合合并
→ 这批全部有现成测试覆盖，跑 `npm run verify` 即可判定。

**第 2 批（需要一次明确决策）**
5. P0-2 `synchronous=NORMAL`（接受断电丢最后若干提交）
6. `secure_delete` 是否降级为 `FAST`（需核对隐私文案）
7. P0-1 封面重编码（需目检）

**第 3 批（结构性改动，建议排到下个迭代）**
8. P1-3 迁移回填分批
9. P2-5 生成列 + 索引（data 增长后再做）
10. P2-8 食谱 AI 预筛（需产品确认）

---

### 6. 验收清单

```bash
cd health-ai-app
npx tsc --noEmit                 # 0 error
npx eslint . --max-warnings=0    # 0 problem
npm test                         # 928 pass / 2 skip
npm run test:ui                  # 415 pass
npm run scan:secrets             # 0 finding

cd ../backend && python -m pytest -q   # 394 pass / 29 skip
```

任何一项不满足，视为该批次未通过。

---

### 附录 A　基准方法

- **驱动**：`node:sqlite`（SQLite **3.51.2**，与 Expo SDK 58 内置版本一致），`PRAGMA journal_mode=MEMORY` 以排除 I/O 噪声，只测 SQL 与 JS 侧开销。
- **Schema**：直接 `migrate()` 到最新版本 15，包含全部索引与触发器；数据用 `INSERT ... SELECT` 递归 CTE 批量灌入。
- **样本**：每项先跑 5 次预热，再取 40 次样本的 p50/p95。
- **规模**：400 / 4,000 / 20,000 餐三档；热点用例用「15 餐 × 8 条历史任务、result_json ≈ 2.3 KB」构造最坏日。
- **生成列对比**：4,000 餐 × 10 任务（42,000 行 ai_jobs，其中 21,000 条退役替换任务），对同一结果集做逐行一致性比对后再计时。

### 附录 B　测量局限

1. 基准跑在桌面内存库，**Android 真机的绝对值通常是这里的 10–20 倍**（单核性能 + 闪存 fsync）。报告中的结论只依赖**相对关系和查询计划**，不依赖绝对值。
2. 未测首屏 TTI、JS 堆峰值与帧率——这三项需要真机 profile（Hermes sampling profiler / Systrace），本次未做，不臆测数字。
3. 资源体积为文件系统实测（`du`/逐文件 stat），与 APK 内的压缩后体积可能有 ±10% 差异（WebP 本身已压缩，AAB 不会再大幅压缩）。
4. `secure_delete` / `synchronous` 的收益未做端到端计时（内存库无 fsync），结论来自机制分析与 SQLite 官方文档，实施时需真机对比确认。


---

<a id="report-2026-11-25-全量性能复检"></a>
## 轻食记 · 全量性能分析报告

| 项目 | 内容 |
|---|---|
| 报告日期 | 2026-11-25 |
| 审查对象 | `backend/app`（28 模块 / 6.0k 行）+ `health-ai-app/src`（约 25k 行 [^1]） |
| 审查方式 | 全量读码 + 自建可复现基准（未参考任何历史审核/执行报告） |
| 基准环境 | macOS / Apple Silicon；Node 22.22 + `node:sqlite`；Python 3.12 + SQLAlchemy，SQLite 后端 |
| 数据规模 | 500 餐 / 500 照片 / 1500 识别任务 / 约 2500 食物项 / 200 条待同步实体 |
| 结论 | 本地读路径达标；**云同步写路径存在 9 倍语句放大，不达标**；上传路径有容量风险 |

[^1]: 含 `src/domain/recipes/recipeData.generated.ts`（5.8k 行生成数据），业务代码约 19k 行。

---

### 一、执行摘要

#### 1.1 三项结论

1. **真正的性能瓶颈不是 SQL 复杂度，而是语句条数。**
   桌面 SQLite 单条语句仅 1–3 µs，`hasRunnableJobs`、`inFlightJobSignature`、`listRecordDates` 全在 0.02 ms 以内。但同一批数据下，`POST /v1/sync/push` 传 50 条记录要发 **456 条 SQL**，前端序列化 200 条实体要发 **1203 条 SQL**。每条语句在真机上都是一次 expo-sqlite 桥接、在 Postgres 上都是一次网络往返，所以优化杠杆在**条数**，不在语句本身。

2. **前端唯一可感知的卡顿来源是云同步的写事务。**
   所有 SQL 走 `createSerializedDatabase` 的单条 Promise 链（读写同队列），一个 1203 条语句的 `BEGIN IMMEDIATE` 事务会把首页/记录页的读取全部堵在后面。

3. **后端 6MB 图片上限是容量隐患，不是热点。**
   实测 1.7MB base64 的建单请求端到端 17 ms（桌面），典型 300KB 只需 6 ms。风险在于最坏情况并发内存约 32 MB/请求 × 线程池 40 = **1.28 GB**。

#### 1.2 关键指标一览

| 指标 | 现状 | 建议目标 | 判定 |
|---|---|---|---|
| 首页 30s 心跳快照（4 条查询） | 约 0.5 ms / 桌面 | p95 < 50 ms（真机） | ✅ 达标 |
| 识别轮询 `GET /v1/ai/requests/{id}` | 3 条 SQL，约 1 ms | p95 < 150 ms | ✅ 达标 |
| `POST /v1/sync/push` 50 条 | **456 条 SQL**，单事务 | ≤ 200 条 | ❌ 不达标 |
| `POST /v1/sync/bootstrap` 50 条 | **58 条 SQL**（N+1） | ≤ 12 条 | ❌ 不达标 |
| 前端 `serializeDirtyOutbox` 200 实体 | **1203 条 SQL** | ≤ 10 条 | ❌ 不达标 |
| 建单 `POST /v1/ai/recognitions` | 17 条 SQL（含 2 次重复计数） | ≤ 12 条 | ⚠️ 可接受 |

---

### 二、检查范围与方法

#### 2.1 覆盖的代码路径

**后端**：请求接入与中间件（`main.py`）→ 鉴权（`auth.py`）→ 建单与准入（`queue.py`）→ 派发与令牌桶（`dispatch_gate.py`、`send_limits.py`、`budget_policy.py`）→ worker 循环（`worker.py`）→ 健康同步（`health_sync.py`）→ 维护任务（`account_maintenance.py`、`reconciliation.py`）。

**前端**：启动组合根（`App.tsx`、`useAppBoot`）→ 首页快照与心跳（`useLocalSnapshot`、`useAppLifecycle`、`homeSnapshot`、`dashboardRepository`）→ 识别队列（`jobRunner`、`useJobQueue`）→ 本地持久化（`mealRepository`、`cloudSyncRepository`、`sqlDatabase`）→ 云同步引擎（`cloudSync.ts`）→ UI 渲染热点（`MoonlightHome`、`MealResultScreen`、`Texture.tsx`、`Motion.tsx`）。

#### 2.2 三种测量手段

| 手段 | 目的 | 做法 |
|---|---|---|
| A. 本地 SQLite 基准 | 判断 SQL 本身的 CPU 成本 | 导入仓库真实 `MIGRATIONS`，用**原样查询字符串**对 500 餐数据跑 100–1000 次取中位数 |
| B. SQLAlchemy 语句计数 | 定位 N+1 | `before_cursor_execute` 事件挂到 `app.state.engine`，逐接口统计 |
| C. 端到端耗时 | 量化上传路径 | `TestClient` 直调，9 次取中位数，逐级放大图片尺寸 |

#### 2.3 数据可信度说明

- 桌面 CPU 比中端 Android 快 3–8 倍，`node:sqlite` 也没有 Metro/JS 桥接开销。**本报告的绝对毫秒数不可直接外推真机**，请以「语句条数」和「相对倍数」为准。
- 表 B 的语句数与环境无关，是最稳定的优化依据。
- 所有数字均由本报告附录 A 的脚本产出，可随时复跑。

---

### 三、实测基线

#### 3.1 后端接口 SQL 语句数

| 接口 | 语句数 | 说明 |
|---|---|---|
| `POST /v1/auth/register` | 6 | 含 2 次限流 upsert |
| `GET /v1/me` | 2 | |
| `POST /v1/ai/recognitions` | 17 | 6 条为「无锁预检 + 加锁复核」的重复读 |
| `GET /v1/ai/requests/{id}` | 3 | 鉴权 join + 请求 + 结果 |
| `POST /v1/sync/consent` | 6 | |
| `POST /v1/sync/push`（20 条） | 186 | 9.3 条/记录 |
| `POST /v1/sync/push`（50 条） | **456** | 9.1 条/记录 |
| `POST /v1/sync/pull`（20 条变更） | 5 | ✅ 已用 join，与条数无关 |
| `POST /v1/sync/bootstrap`（50 条） | **58** | N+1：每条一次版本查询 |
| `GET /health/ready` | 3 | |

> 对照价值最大的一行是 `pull`：同样返回 20 条记录，它只花 5 条 SQL，因为 `health_sync.py:658-674` 用了 `HealthSyncChange ⋈ HealthRecordVersion` 的 join。`push` 和 `bootstrap` 没有沿用这个写法，是本次最大的两处浪费。

#### 3.2 上传路径耗时（端到端，含解码、摘要、加密、落库）

| 图片 | base64 体积 | 中位耗时 | 说明 |
|---|---|---|---|
| 640px q85 平涂 | 9 KB | 6.2 ms | 典型小图 |
| 1280px q85 平涂 | 34 KB | 5.9 ms | 平涂图压缩率极高，不代表真实照片 |
| 1280px q92 噪声（最坏） | 1690 KB | **17.0 ms** | 模拟高频细节照片 |

客户端固定 `UPLOAD_MAX_EDGE_PX=1280` + `UPLOAD_JPEG_QUALITY=0.7`（`deepseek/config.ts:16-17`），真实照片落在 120–400 KB。**上传路径本身不是瓶颈**。

附带发现：预算不足时的 429 拒绝路径仍要付完整的解码代价（实测 8–18 ms），因为 `decode_jpeg` 在 Pydantic 校验阶段就执行，早于预算检查。属于设计取舍，记录备查。

#### 3.3 前端本地热点查询（500 餐 / 1500 任务）

| 查询 | 中位 | p95 | 调用频率 |
|---|---|---|---|
| 首页当日餐食（`dashboardMeals`） | 0.32 ms | 0.39 ms | 首页每次刷新 |
| 首页当日食物（`dashboardFoods`） | 0.44 ms | 0.65 ms | 同上 |
| 任务状态切片（`jobStates`） | 0.08 ms | 0.16 ms | 识别中每 2 s |
| 失败计数（`failedCount`） | 0.002 ms | 0.002 ms | 每 30 s |
| 可运行任务探测（`hasRunnableJobs`） | 0.014 ms | 0.027 ms | 每 30 s |
| 在途任务指纹（`inFlightJobSignature`） | 0.018 ms | 0.025 ms | 识别中每 2 s |
| 记录日期（全历史 `listRecordDates`） | 0.007 ms | 0.007 ms | 进记录页/日历 |
| 待处理任务列表（`listActiveMeals` 50） | 0.17 ms | 0.22 ms | 仅内部版 |

**结论：本地读路径已经很干净。** 索引（迁移 7/8/15）、`meal_days` 汇总表、只读事务、心跳轻量模式都在起作用，`listRecordDates` 全历史扫描只要 7 µs 就是证据。

#### 3.4 前端语句放大（本次最严重）

| 流程 | 实体数 | SQL 条数 | 条/实体 |
|---|---|---|---|
| `serializeDirtyOutbox`（`cloudSyncRepository.ts:122`） | 200 | **1203** | 6.0 |
| `applyPushResults`（`cloudSync.ts:329`） | 50 | 约 200 次 SELECT | 4.0 |

`serializeEntity`（`cloudSyncRepository.ts:84-96`）对每个实体固定发 5 条查询（meal / photos / foods / corrections / sources）+ 1 条 UPDATE。注意其中第 88 行的 `Promise.all` **并不能并行**——`createSerializedDatabase` 把所有调用串在同一条 Promise 链上，所以 4 个"并行"查询实际是 4 次顺序排队。

---

### 四、P0：语句数放大（收益最大，优先做）

#### P0-1 `health_sync.push` 逐条查 3 张表

**位置**：`backend/app/health_sync.py:576-585`

```python
for operation in body.operations:
    operation_id = str(operation.operation_id)
    operation_hash = digest(operation.model_dump(mode="json"))
    existing = db.get(HealthSyncOperation, (user_id, operation_id))          # 1 条
    if db.get(HealthSyncReset, (user_id, operation_id)) is not None or (...):  # 1 条
        raise Fault(409, "idempotency_conflict")
```

**证据**：50 条记录 = 456 条 SQL，其中 150 条是这三次逐条查询（`health_sync_operations` / `health_sync_resets` / `health_records` 各 50 次）。

**改法**：把幂等检查改成批量预取。

```python
ids = [str(op.operation_id) for op in body.operations]
existing = {
    row.operation_id: row
    for row in db.scalars(
        select(HealthSyncOperation).where(
            HealthSyncOperation.user_id == user_id,
            HealthSyncOperation.operation_id.in_(ids),
        )
    )
}
reset_ids = set(
    db.scalars(
        select(HealthSyncReset.operation_id).where(
            HealthSyncReset.user_id == user_id,
            HealthSyncReset.operation_id.in_(ids),
        )
    )
)
# 循环内改为 existing.get(operation_id) / operation_id in reset_ids
```

`apply()` 里的 `HealthRecord ... with_for_update=True`（`health_sync.py:423-427`）**建议保留逐条**：它承担同一实体并发写的正确性，且模块头部已声明锁顺序约定，批量预取加锁会破坏该顺序。

**预期**：456 → 150–200 条（−55%~67%）。按 1 ms RTT 估算，单次 push 省 250–300 ms。

**验证**：附录 A-2 复跑，`push(50)` 断言 ≤ 200。

---

#### P0-2 `bootstrap` / `batch_results` 的 N+1

**位置**：`backend/app/health_sync.py:239-248`（bootstrap）、`:167-187`（batch_results）

```python
for item in items[: body.limit]:
    version = self.version(db, user_id, item.entity_type, item.entity_id, item.revision)
    records.append(self.record_view(version))
```

**证据**：bootstrap 50 条 = 58 条 SQL，其中 50 条是 `health_record_versions` 主键查询。首次云同步是「N 页 × 50 条」，这个放大是**乘法**的：2000 条历史记录 = 40 页 × 51 条 ≈ 2040 次往返。

**改法**：直接复用同文件 `pull()` 已经验证过的 join 写法。

```python
rows = db.execute(
    select(HealthSyncSnapshotItem, HealthRecordVersion)
    .join(
        HealthRecordVersion,
        (HealthRecordVersion.user_id == HealthSyncSnapshotItem.user_id)
        & (HealthRecordVersion.entity_type == HealthSyncSnapshotItem.entity_type)
        & (HealthRecordVersion.entity_id == HealthSyncSnapshotItem.entity_id)
        & (HealthRecordVersion.revision == HealthSyncSnapshotItem.revision),
    )
    .where(
        HealthSyncSnapshotItem.snapshot_id == snapshot.id,
        HealthSyncSnapshotItem.user_id == user_id,
        HealthSyncSnapshotItem.position >= body.offset,
    )
    .order_by(HealthSyncSnapshotItem.position)
    .limit(body.limit)
).all()
records = [self.record_view(version) for _, version in rows]
```

**预期**：58 → 约 9 条（−84%）；`batch_results` 同理，20 条结果从 22 条降到 3 条。

**风险**：`record_view` 依赖 `version` 的字段完整性，join 返回的 ORM 对象与 `db.get` 一致，无需改解密逻辑。

---

#### P0-3 前端同步序列化放大 + 单链阻塞

**位置**：`health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts:84-133`、`src/application/cloudSync.ts:255-373`

**证据**：200 条脏实体 = 1203 条语句、18.25 ms（桌面），且全部在**一个** `BEGIN IMMEDIATE` 事务内。

**为什么这不只是"慢"，而是"卡"**：`sqlDatabase.ts:37-72` 用一条 Promise 链串行化所有 SQL（读写共用）。这个事务持有队列期间，首页心跳的 `loadDashboard`、记录页的 `refreshData` 全部排队等待。识别完成触发本地写入 → 750 ms 防抖触发同步 → 长事务 → 用户此时正好回到首页，看到的就是白屏。

**改法（两步）**：

1. **按实体类型批量取数**，把 6 条/实体压到 6 条/批：

```ts
const ids = dirty.map(r => r.entity_id);
const ph = ids.map(() => '?').join(',');
const meals = await tx.getAllAsync(`SELECT * FROM meals WHERE id IN (${ph})`, ids);
const photos = await tx.getAllAsync(`SELECT * FROM meal_photos WHERE meal_id IN (${ph}) ORDER BY created_at,id`, ids);
// foods / corrections / sources 同样一批一条
// 最后一条批量 UPDATE：
await tx.runAsync(
  `UPDATE sync_outbox SET payload_json=? WHERE operation_id IN (${ph}) AND payload_json IS NULL`,
  [null, ...ids],
);
```

2. **限制单事务实体数**：`serializeDirtyOutbox` 分批（每批 ≤ 25 实体）提交，把最长持锁时间压到 10 ms 量级。这在语义上安全——序列化是幂等的，中途失败下次重跑即可。

`applyPushResults`（`cloudSync.ts:341-343`）的 4 次逐条 SELECT 同样改为两条预取：`WHERE operation_id IN (...)` 和 `WHERE entity_id IN (...) AND state='pending'`。

**预期**：1203 → 约 10 条（−99%），事务持有时间从 18 ms 降到 < 1 ms（桌面），真机从数百毫秒降到 10 ms 内。

---

### 五、P1：锁与索引

#### P1-1 纯读的 `pull` 也会锁用户行

**位置**：`backend/app/health_sync.py:91-100`

```python
def active_head(self, db, user_id):
    user = db.scalar(select(User).where(User.id == user_id).with_for_update())
```

`bootstrap` / `pull` / `push` / `reset` 全部经由此函数，因此**只读的 pull 也对 `users` 行取 `FOR UPDATE`**。后果：

- 同一用户的多设备拉取互相串行；
- 与 `login` / `refresh`（`auth.py:281`、`:308` 的 `FOR UPDATE`）互斥——用户在另一台设备登录时会等待同步请求；
- 读请求被迫走写事务。

**改法（推荐）**：读路径改用按用户维度的 advisory lock，保持"同用户同步事务串行"的语义，但不再与登录争用行锁：

```python
def authorized_head(self, db, user_id, device_id, *, write=True):
    ...
    if write:
        user = db.scalar(select(User).where(User.id == user_id).with_for_update())
    else:
        db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": "sync:" + user_id})
        user = db.scalar(select(User).where(User.id == user_id))
```

`pull` / `bootstrap` 传 `write=False`；`push` / `reset` 保持 `FOR UPDATE`（它们要改 generation / cursor 语义）。

> ⚠️ 不要简单改成 `FOR SHARE`：`FOR SHARE` 与账号删除用的 `FOR NO KEY UPDATE`（`auth.py:445`）不冲突，会让拉取在删除进行中读到即将被清除的记录。advisory lock 不与任何行锁冲突，但同用户的同步事务之间仍然互斥，语义最接近现状。

**预期**：同用户多设备 pull 从「串行」变「并发」；登录 p95 不再受同步请求影响。

---

#### P1-2 `ai_requests` 缺复合索引，且历史永不清理

**位置**：`backend/app/queue.py:193-200`（建单计数）、`:427`（加锁复核，**同一条查询再来一次**）

```python
recent = db.scalar(
    select(func.count()).select_from(AIRequest).where(
        AIRequest.user_id == user_id,
        AIRequest.created_at >= self.now() - 60,
    )
)
```

现有索引只有 `user_id` 单列（迁移 0002）和 `created_at` 单列（0004）。Postgres 会走 `user_id` 索引取回该用户**全部**历史请求再过滤时间，代价 O(该用户总请求数)。

而 `ai_requests` 在全仓库没有任何清理语句（`ai_results` / `ai_payloads` 有 TTL 清理，请求墓碑永久保留——这是幂等设计要求的）。重度用户一年 5000 单，则每次建单要读 5000 条索引项，两次就是 10000 条。

**改法**（新增迁移 0014）：

```python
op.create_index(
    "ix_ai_requests_user_created",
    "ai_requests",
    ["user_id", "created_at"],
    if_not_exists=True,
    postgresql_where=sa.text("user_id IS NOT NULL"),
)
```

**预期**：计数从 O(历史) 变 O(每分钟新增)，长期稳定在亚毫秒。

---

#### P1-3 轮询接口可以从 3 条降到 2 条

**位置**：`backend/app/main.py:233-241`、`:359-361`

`GET /v1/ai/requests/{id}` 是客户端**最高频**请求（每个识别任务 15–20 次，间隔 0.75–3 s）。当前 3 条：鉴权 join + 请求行 + 结果行。

把请求行和结果行合并为一次 outer join：

```python
row = db.execute(
    select(AIRequest, AIResult)
    .outerjoin(AIResult, AIResult.request_id == AIRequest.id)
    .where(AIRequest.id == str(id), AIRequest.user_id == user_id)
).first()
```

**预期**：3 → 2 条（−33%）。单次省不到 1 ms，但按轮询量算是总量最大的一项。

---

#### P1-4 建单把同一条计数查询做了两遍

**位置**：`queue.py:193`（无锁预检）与 `queue.py:427`（加锁复核）

这是 `_admit` 的既定设计——预检为了在写大 payload 前尽早拒绝，复核为了在锁内保证正确。设计本身正确，但复核只需判断「是否超过阈值」，可以退化成 `SELECT 1 ... LIMIT` 的存在性判断，或直接复用预检值 + 锁内 `count` 上限比较。

**优先级低于 P1-1~P1-3**：15 条语句里省 1 条，收益有限。记录备查。

---

### 六、P2：可观测的浪费

| # | 位置 | 问题 | 改法 | 预期 |
|---|---|---|---|---|
| 1 | `worker.py:20`、`:88-95` | 空闲每 0.5 s 一次 `work_flags()` 往返；一次派发要经 `check_dispatch`→`claim`→`dispatch`→`check_dispatch` **4 个事务** | 空闲轮询降到 1–2 s；把首个 `check_dispatch` 并入 `claim` | 空闲 DB 负载 −50%~75%；派发前往返 8–12 → 4–6 |
| 2 | `send_limits.py:130-152` | `NOT IN (全表 ai_send_consumptions)` + `IN (全表真实 reservation)`，随历史线性变慢 | 按 `user_id + kind + state` 过滤，`NOT IN` 改 `NOT EXISTS` | 真实 provider 扩容前必须做完 |
| 3 | `ui/qingshi/Texture.tsx:12-30` | `NumberText` 600 ms 动画**每帧** `setDisplay`（120 Hz 下 72 次渲染） | 改 `Animated.Text` + `useNativeDriver`，或降到 30 Hz 采样 | 首页大数字入场帧率稳定 |
| 4 | `features/meals/MealResultScreen.tsx`（未 memo）、`app/screens/MealRoute.tsx:38` | 详情页在 `AppContent` 任一状态变化时整页重渲染（识别期间约 8–12 次） | `memo` + 稳定化 props，或把队列/照片态拆出详情页依赖 | 识别期间 JS 帧时间下降 |
| 5 | `main.py:225-231` | `/health/ready` 每次 3 条 `SELECT ... LIMIT 0` | 保留 1 条即可（k8s 10 s 探针 ≈ 26 万次/月） | 探针开销 −67% |

---

### 七、容量与伸缩性评估

#### 7.1 上传路径内存模型（最坏情况）

单请求峰值：base64 字符串 6 MB + 解码字节 4.5 MB + PIL 位图 4.9 MB（1280×1280 RGB）+ 摘要用 `json.dumps` 6 MB + AES 密文 4.5 MB + 密文 base64 6 MB ≈ **32 MB**。

FastAPI 同步端点跑在线程池（默认 40 线程），最坏 **1.28 GB** 常驻峰值。即使全部请求合法，一台 1 GB 内存的容器会 OOM。

**建议**：
- `MAX_PHOTO_BASE64` 从 6 MB 降到 **2 MB**（客户端 1280 px q0.7 实测 120–400 KB，仍有 5 倍余量）；
- 或给解码加信号量（如 8 并发），把峰值钉在 256 MB。

#### 7.2 其他容量项

| 项 | 现状 | 评估 |
|---|---|---|
| Argon2 参数 | `time_cost=2, memory_cost=19456`（`auth.py:48-50`） | 符合 OWASP 推荐；并发登录峰值 19 MB/线程，登录风暴时需限流兜底（已有 8 次/主体/15 min） |
| 连接池 | SQLAlchemy 默认 5+10，`pool_pre_ping=True` | 单 uvicorn worker + worker + maintenance 三个进程各自 15 连接，Postgres `max_connections=100` 下安全；每个请求多一次 ping 往返，可接受 |
| 派发并发 | `global_concurrency=2`，`user_concurrency=1` | 单 worker 串行派发，吞吐上限即上游延迟倒数；扩到 4 需要配套观察 `ai_control` 竞争 |
| `ai_requests` 增长 | 无清理，永久保留 | 除 P1-2 索引外，建议按「超过 90 天且已 ack」归档到冷表，控制主表规模 |
| 前端图片处理 | 1280 px q0.7，base64 走 JS 字符串 | 客户端侧最大单对象约 530 KB base64，`preparedImageCache` 上限 2 张 / 8 MB 合理 |

---

### 八、已达标项（不要动）

审查确认以下设计已经在起作用，改动需谨慎：

1. `pull()` 的 join 查询（`health_sync.py:658-674`）——本报告多处「照此修改」的范本。
2. 索引迁移 7 / 8 / 15：每一条注释都写了实测依据（如 `idx_ai_jobs_photo` 标注 28.8 ms → 15.9 ms），`listActiveMeals` 在 500 餐下只要 0.17 ms 就是证据。
3. 首页心跳的轻量模式：`includePicker=false` / `includeKey=false` 跳过了全历史 `DISTINCT` 与 Keystore 解密。
4. `showDashboard` / `showPlanning` 的签名去重（`useLocalSnapshot.ts:40-53`）：内容不变不 setState，避免每 30 s 整棵首页子树 reconcile。
5. `createLocalReader` 的 latest-wins 合并（`localRecovery.ts:19-71`）：突发刷新只落一次。
6. 相机覆盖层按需挂载（`CameraOverlay.tsx:38` 返回 `null`）、`HomeCalendar` 关闭时返回 `null`。
7. `readTransaction`（BEGIN DEFERRED）不抢写锁，不会让读请求排在写事务后面——这与 P0-3 的事务切小是同一思路的两个方向。

---

### 九、实施路线图

#### 阶段一（0.5 天，验收：语句数断言通过）

| 项 | 文件 | 验收 |
|---|---|---|
| P0-2 bootstrap join | `health_sync.py` | bootstrap(50) ≤ 12 条 |
| P0-1 push 批量预取 | `health_sync.py` | push(50) ≤ 200 条 |
| P1-3 轮询合并 | `main.py` | GET 请求 = 2 条 |

#### 阶段二（1 天，验收：真机同步耗时）

| 项 | 文件 | 验收 |
|---|---|---|
| P0-3 前端批量序列化 + 分批事务 | `cloudSyncRepository.ts`、`cloudSync.ts` | 200 实体 ≤ 10 条；单事务持锁 < 10 ms |
| P1-2 复合索引迁移 0014 | `migrations/versions/` | `EXPLAIN` 走 `ix_ai_requests_user_created` |

#### 阶段三（2–3 天，需回归）

| 项 | 风险 |
|---|---|
| P1-1 advisory lock 替换读路径行锁 | 涉及并发语义，需 `test_sync.py` 的多线程用例全绿 |
| P2-1 worker 轮询与事务合并 | 涉及派发时序，需 `test_worker_polling.py` 回归 |
| P2-4 详情页 memo 化 | 纯前端，观察识别期间帧率 |

---

### 十、性能守卫（防止再退化）

建议把两个语句计数固化为 CI 断言（`__tests__/perf-baseline.test.ts` 的位置已存在，无需新建框架）：

```ts
// 前端：单批同步序列化的语句数上限
test('serializeDirtyOutbox 语句数与实体数无关', async () => {
  const counter = wrapCountingDatabase(db);
  await serializeDirtyOutbox(counter, Date.now());
  assert.ok(counter.count <= 12, `expected <=12 statements, got ${counter.count}`);
});
```

```python
# 后端：push 的语句数上限（test_sync.py 内）
def test_push_statement_budget(sync):
    counter = attach_counter(sync.engine)
    push(sync, [operation(entity_type="meal", entity_id=str(uuid4())) for _ in range(50)])
    assert counter.count <= 200, counter.top
```

阈值取当前实测值的 1.2–1.5 倍，避免偶发抖动误报，同时能拦住回退到逐条查询的改动。

---

### 附录 A：复现脚本

四段脚本随报告归档在 `docs/performance/2026-11-25-bench/`，5 分钟内可复跑，不依赖 Postgres、不写仓库业务文件。

> 脚本内的仓库路径是本机绝对路径（`/Users/initial512/Desktop/AI健康APP/...`），换机器只需改文件顶部 `import` / `sys.path.insert` 那一处。

#### A-1 本地 SQLite 查询基准

```bash
# 依赖：Node >= 22.18（原生类型剥离 + node:sqlite）
node docs/performance/2026-11-25-bench/bench.mjs
# 输出：临时 DB 路径、各查询中位/p95 耗时
```

脚本要点：导入仓库真实 `src/infrastructure/persistence/migrations.ts` 建表，按 500 餐 / 1500 任务 / 2500 食物造数，用**原样复制的查询字符串**计时，跑完自建临时目录不留垃圾。

#### A-2 后端接口语句计数

```bash
cd backend && .venv/bin/python ../docs/performance/2026-11-25-bench/api_count.py
# 输出：每个接口的 statements 计数 + 重复次数最高的 3 条 SQL
```

脚本要点：`event.listens_for(engine, "before_cursor_execute")` 计数；`Settings` 需 `auth_pepper` ≥ 32 字符、`mock_access_token` ≥ 24 字符；`configure_synthetic` 的预算要放大到 `10**12`，否则第 12 次建单会被 `budget_exhausted` 拦掉（第一版脚本就踩了这个坑）。

#### A-3 上传路径耗时

```bash
cd backend && .venv/bin/python ../docs/performance/2026-11-25-bench/payload.py
# 输出：三档尺寸的端到端中位耗时
```

#### A-4 前端语句计数

```bash
# 需要 A-1 产出的 DB 路径作为参数
node docs/performance/2026-11-25-bench/count.mjs /tmp/qingshi-perf-XXXX/bench.db
# 输出：serializeDirtyOutbox 的 statements 与 top SQL
```

---

### 附录 B：术语

| 术语 | 含义 |
|---|---|
| 语句放大系数 | 一次业务操作实际发出的 SQL 条数 ÷ 业务实体数。健康值 ≤ 2，本仓库 push 为 9.1 |
| RTT | 一次网络往返。Postgres 单条语句 ≈ 1 RTT，值 1 ms 时 456 条语句 ≈ 456 ms |
| 单链串行化 | `createSerializedDatabase` 把所有 SQL 排进一条 Promise 链，读写共用，长事务会阻塞读 |

---

**报告人**：Performance Benchmarker（压测测）
**分析日期**：2026-11-25
**总体判定**：本地读路径 **MEETS**；云同步写路径 **FAILS**（语句放大 9 倍，单事务阻塞 UI 读）；容量 **Needs Work**（6 MB 图片上限的峰值内存 1.28 GB）
**伸缩性评估**：当前 500 餐 / 单用户规模 **Ready**；扩到 5000 条历史 + 多设备并发同步 **Needs Work**，需先完成 P0 与 P1-1/P1-2


---

<a id="report-第五批-c9-图片处理与上传结果"></a>
## 轻食记第五批 C9 图片处理与上传结果

2026-11-20 · Android 15 真机 23013RK75C · 基线 `fadf23adb4e6e70d248758e6c407fb53735500ce`，叠加开工时已有的前四批工作区改动。 `性能审计与代码审查整合报告`（原链接失效：`../../轻食记_性能审计与代码审查整合报告_2026-11-20.md#c9perf-p0同一张照片被多次解码编码和复制`）

Android 新增照片少一次 JPEG 读盘和解码。真机合成负载下，拍照路径的图片处理 P50/P95 从 **420.08/1094.79 ms** 降到 **389.65/1078.77 ms**，相册路径从 **309.66/599.06 ms** 降到 **292.94/551.84 ms**。两条路径到模拟识别派发的等待、JS 定时器超时和采样堆峰值均下降。前后主图和实际上传 JPEG 的 SHA256 一致。

### 修改路径与操作次数

- Android 主图与缩略图共用最长边 2048 px 的原生位图。保存主图后，直接把位图交给 320 px 缩放，随后释放原生引用。主图、缩略图和上传图共用 JPEG 保存逻辑，尺寸上限分别为 2048、320、1280 px，质量参数仍为 0.85、0.80、0.70。私有文件发布及失败回滚沿用既有路径。 [expoFileOps.ts](../../health-ai-app/src/infrastructure/photos/expoFileOps.ts) · [imagePrep.ts](../../health-ai-app/src/infrastructure/photos/imagePrep.ts)
- 托管链路仍用 `atob` 校验和解码上传字符串，直接把结果写入 SHA256 所需的字节数组。省去逐字符迭代与回调的额外开销，摘要仍来自实际将要发送的 JPEG 字节。 `base64.ts`（原链接失效：`../../health-ai-app/src/infrastructure/photos/base64.ts`） · [composition.ts](../../health-ai-app/src/bootstrap/composition.ts)

| 每张新照片，首次识别 | 修改前 → 修改后 |
| --- | --- |
| 从已就绪的原始文件到上传图，完整像素解码 | 3 → 2，省去缩略图对主图的 JPEG 读盘和解码。相册 PNG 的首解为 PNG，其 JPEG 解码为 2 → 1 |
| 同一阶段 JPEG 编码 | 3 → 3。主图、缩略图、上传图各一次 |
| 拍照原始文件暂存 | 另有一次 JPEG 编码，前后相同。从相机原生引用开始合计 JPEG 编码 4 → 4 |
| 相册原始文件暂存 | 内容流复制 1 → 1，格式和尺寸头部检查继续执行 |
| 私有主图 SHA256 和上传 base64 的完整文件读取 | 各 1 → 1。Android 落盘前额外原图复制继续为 0 |
| 托管上传在 JS 中的完整图片表示 | 解码二进制字符串 1 → 1，摘要字节数组 1 → 1。逐字符迭代和回调 1 次整图遍历 → 0，改为直接索引写入 |
| 对已保存照片重新识别 | 每次仍独立生成 1 份上传 JPEG，沿用 1 次解码、1 次编码和临时文件释放 |

### Android 真机测量

使用隔离开发包、Hermes、原生 Expo 图片与文件模块、合成 SQLite 库、实际 `submitPhoto` 和 `runPendingJobs`。托管请求以进程内模拟返回为终点。每种路径、图片和版本组合预热 4 次，保留 25 次，前后顺序交替，共 300 个有效样本。P95 取最近秩。合成样本为 640×480 的 43,010 B 低复杂度 JPEG、1600×2200 的 7,439,189 B 中复杂度 PNG、4032×3024 的 11,812,059 B 高噪声 JPEG，末档带 EXIF 旋转。

拍照计时从合成位图进入相机等价的原生暂存阶段开始。合成位图用于替代相机已经解码的 `PictureRef`，物理快门、传感器和 CameraX 时延未测。相册批量计时从合成文件进入 Android 私有暂存开始，用等字节文件复制复现选择回调前的暂存，另在系统相册验证了真实选择与取消。图片处理总耗时为原图暂存、保存用例（含写入 SQLite）和上传图准备之和。选择回调到派发从原图就绪计时，包含保存、排队、摘要和模拟提交。全程使用合成图。

单位为毫秒，单元格为 **P50/P95，修改前 → 修改后**。

| 路径 | 图片处理总耗时 | 选择回调到模拟派发 | 从原图暂存开始到模拟派发 |
| --- | --- | --- | --- |
| 拍照合成位图 | 420.08/1094.79 → 389.65/1078.77 | 352.10/680.72 → 312.87/613.74 | 495.06/1222.81 → 449.64/1160.08 |
| 相册合成文件 | 309.66/599.06 → 292.94/551.84 | 364.94/708.54 → 331.55/617.43 | 384.29/740.27 → 347.63/643.73 |

拍照图片处理 P50/P95 分别改善 **7.2%/1.5%**，相册改善 **5.4%/7.9%**。选择回调到模拟派发的 P95 分别缩短 **67.0 ms** 和 **91.1 ms**。小图相册的处理 P50 增加 0.37 ms，P95 缩短 5.85 ms。

| 合成输入 | 拍照图片处理总耗时 | 相册图片处理总耗时 |
| --- | --- | --- |
| 小 JPEG | 101.04/120.73 → 94.16/107.26 | 97.93/126.92 → 98.30/121.07 |
| 中 PNG | 420.08/442.16 → 389.65/408.27 | 309.66/337.62 → 292.94/326.96 |
| 大 JPEG | 1050.67/1117.65 → 1025.59/1100.83 | 572.47/619.56 → 530.59/574.32 |

| 阶段 | 拍照合成位图 | 相册合成文件 |
| --- | --- | --- |
| 原图暂存 | 136.62/547.12 → 135.31/548.35 | 16.06/32.33 → 19.78/29.66 |
| 展示主图解码与编码 | 140.99/345.89 → 135.25/348.51 | 154.65/368.74 → 156.66/366.36 |
| 缩略图渲染与编码 | 25.38/40.57 → 6.58/11.31 | 22.89/44.84 → 7.17/11.00 |
| 上传图解码与编码 | 61.63/90.61 → 61.38/94.41 | 63.23/93.14 → 59.84/94.17 |
| 上传图读取和 base64 编码 | 3.18/7.10 → 3.06/6.42 | 3.28/6.37 → 3.17/5.71 |
| 主图读入 JS | 4.84/9.23 → 4.34/7.95 | 5.55/14.59 → 4.93/9.78 |
| 主图 SHA256 | 0.86/1.95 → 0.76/2.06 | 0.92/3.33 → 0.82/2.03 |
| 客户端托管路径的 base64 解码 | 27.53/79.74 → 13.38/42.46 | 30.32/85.76 → 13.06/42.27 |
| 托管上传图 SHA256 | 0.47/0.58 → 0.50/1.12 | 0.46/0.63 → 0.51/0.66 |
| JS 最大定时器延迟 | 27.38/80.19 → 16.41/44.38 | 27.04/85.26 → 17.69/47.26 |

JS 延迟以 10 ms 定时器在单次任务中的最大额外等待近似。Hermes 在阶段边界和定时采样记录 `js_allocatedBytes` 相对每次起点的最大增量，拍照 P95 从 **5.37 → 1.21 MiB**，相册从 **4.74 → 0.38 MiB**。观测到的最大增量分别从 **5.42 → 1.21 MiB**、**5.02 → 0.38 MiB**。这些数字只覆盖采样到的 JS 堆分配，原生位图及进程 RSS 峰值未按版本测量。

本机临时基准入口为 `/tmp/qingshi-c9-final/benchmark.ts`，原始样本为同目录的 `run2.log`。可用 `python3 /tmp/qingshi-c9-final/summarize.py` 从日志重算分位数，并用同目录的 `quality.py` 对比导出的 JPEG。

### 识别输入和清理

- 300 个样本的展示主图和上传图以同一路径、同一输入配对，前后尺寸、字节数和 SHA256 均一致。六组导出的前后上传 JPEG 逐字节相同，长边不超过 1280 px，均可解码且无 EXIF。上传像素未发生变化，识别质量以输入一致性验证，未调用真实模型评分。
- 用 Android 系统相册另行选取透明 PNG 和 EXIF 方向值为 5 的镜像 JPEG。两组主图 SHA256 相同，各自的前后上传 JPEG 逐字节相同。人工查看合成缩略图的前后并排图，透明边缘、镜像方向和主体一致。高噪声大图的缩略图保留了更多噪点，识别上传图仍逐字节一致。
- 真机相册取消返回空结果。两张系统相册样本的原图暂存、主图和缩略图均验证删除，测试库、导出和相册样本已清理。已安装的原生 `PhotoTempStoreTest` 通过 **21/21**，覆盖合成损坏输入、格式不符、超限、私有发布与清理。

### 保留的实现与验证结论

上传图继续按次生成并释放。小尺寸主图仍经现有上传渲染，确保新照片、旧照片和重试使用同一套编码、尺寸上限、临时文件释放和上传内容。提前生成上传图会增加私有磁盘占用，并扩大删除、注销、备份和崩溃恢复要覆盖的照片产物，本批保留两份持久化 JPEG 的既有布局。照片保存与 SHA256 在写事务之前执行，托管 base64 转换和摘要在派发预留之前完成。

直连路径的 `JSON.stringify` 确实位于启动请求的 SQLite 写事务中。真机对同批图片测得直连请求对象构建和序列化合计 P95 约 4.08 ms。考虑当前收益和发送、取消及错误分支的验证成本，保留既有事务边界、预算和授权顺序。正常及重新识别沿用既有界面，失败、重试和恢复沿用原任务逻辑，服务端请求字段与协议保持原样。 [photoStore.ts](../../health-ai-app/src/infrastructure/photos/photoStore.ts) · [client.ts](../../health-ai-app/src/infrastructure/deepseek/client.ts) · [jobRunner.ts](../../health-ai-app/src/application/jobRunner.ts)

- `npm run verify` 通过。Node 832 通过、2 项既有夹具跳过，Jest 38 套件、384 测试通过。类型检查、Lint、架构检查、密钥扫描和生产包审计均通过。新增回归覆盖限尺寸 JPEG 输出的调用参数、损坏图片、摘要输入、重复准备识别图、取消、超限和临时文件释放。现有重新识别界面、无 Diff 提交、失败与恢复用例继续通过。 `photo-base64.test.ts`（原链接失效：`../../health-ai-app/__tests__/photo-base64.test.ts`） · [photo-processing.test.tsx](../../health-ai-app/__tests__/ui/photo-processing.test.tsx) · [vision-gateway.test.ts](../../health-ai-app/__tests__/vision-gateway.test.ts)
- 两位独立 AI 审查者基于同一份七文件冻结 diff 分别做工程标准和需求复核。按仓库照片生命周期 T0 口径核查调用链和反向用例。首轮两个 P2 已修复并复验，涉及共用 JPEG 编码入口与添加引用存活时序断言。最终 **P0 = 0，P1 = 0**，工程标准复验另确认 P2/P3 均为 0。冻结 diff SHA256 为 `831b2643950b471213d39a4f0956fc2b162bac4b5a1d1127e4544bbd67591415`。仓库规定的人工签核仍待完成。 [审查规程](../CODE_REVIEW.md#54-ai-辅助审查的边界)
- 前四批工作区改动保留。验证使用本地模拟识别和合成数据库，工作区未提交、推送或部署。


---

<a id="report-第四批-c2-sqlite执行报告"></a>
## 轻食记第四批执行报告 · C2 SQLite

2026-11-20 ｜ 基线 `master` / `fadf23adb4e6e70d248758e6c407fb53735500ce`

**真机确认存在单连接读写排队。** 三笔识别完成事务集中入队时，后续页面的首次读取需要等待。最终保留单连接，消除了详情查询随全库已完成任务数增长的主要开销，并减少了日历数据跨原生接口的传输和首页日期下限查询次数。

### 真机前后对比

Android 15 真机（23013RK75C），已安装的开发版，Expo SQLite 原生引擎 3.53.3。按实际首页快照、详情用例和记录页数据源读取。每种历史规模约四餐/日，400、4,000、20,000 餐对应 100、1,000、5,000 个日期。每档每场景 120 个有效样本，首批 12 个预热样本剔除。合成餐食、照片元数据和识别结果。单位为毫秒，每格 **P50/P95，修改前 → 修改后**。

| 指标 | 400 餐 | 4,000 餐 | 20,000 餐 |
| --- | --- | --- | --- |
| 无写 · 首页完整读取 | 25.59/36.20 → 21.59/31.84 | 38.73/56.51 → 18.36/26.50 | 101.02/113.83 → 26.53/35.51 |
| 无写 · 详情读取 | 20.00/25.28 → 18.88/23.35 | 29.71/46.14 → 17.76/23.83 | 44.51/49.89 → 18.30/22.81 |
| 无写 · 记录页（指定日及日期列表） | 11.83/19.58 → 9.39/14.33 | 32.92/48.14 → 10.60/22.14 | 102.10/111.19 → 17.53/21.74 |
| 无写 · 首页 SQLite 队列 | 14.31/24.71 → 15.58/24.13 | 13.06/37.89 → 12.63/20.28 | 12.56/101.34 → 13.19/26.74 |
| 无写 · 详情 SQLite 队列 | 6.96/15.34 → 6.40/14.10 | 7.69/27.37 → 6.30/13.55 | 6.28/38.68 → 6.32/13.76 |
| 无写 · 记录 SQLite 队列 | 0.17/11.58 → 0.10/9.92 | 0.13/14.09 → 0.61/12.60 | 0.13/11.79 → 0.13/9.56 |
| 无写 · 首页单条 SQL 调用 | 1.65/3.55 → 1.65/3.05 | 1.51/17.18 → 1.34/2.74 | 1.41/78.56 → 1.37/9.24 |
| 识别写入 · 首页完整读取 | 66.76/84.55 → 66.10/94.13 | 79.06/101.75 → 61.98/85.75 | 144.60/158.63 → 70.49/86.15 |
| 识别写入 · 详情读取 | 60.66/82.28 → 62.80/80.65 | 71.55/95.57 → 61.10/79.96 | 89.58/113.35 → 57.49/76.87 |
| 识别写入 · 记录页读取 | 55.85/70.27 → 51.42/69.95 | 70.33/91.19 → 53.30/65.05 | 135.45/149.51 → 66.68/99.43 |
| 识别写入 · 首页单条 SQL 调用 | 1.36/3.06 → 1.39/3.02 | 1.31/3.10 → 1.29/2.98 | 1.34/3.17 → 1.30/3.11 |
| 识别写入 · 首页首次读排队 | 42.96/56.69 → 43.77/62.14 | 41.60/52.93 → 40.74/55.37 | 42.43/52.89 → 40.91/50.77 |
| 识别写入 · 详情首次读排队 | 40.44/57.71 → 41.42/57.49 | 42.46/56.34 → 40.80/55.25 | 41.17/51.49 → 38.33/48.15 |
| 识别写入 · 记录首次读排队 | 42.85/57.70 → 41.13/54.95 | 42.84/52.44 → 42.04/52.16 | 44.34/51.70 → 44.69/67.81 |
| 新数据库准备（含既有迁移） | 96.08/150.26 → 97.59/150.78 | 130.81/149.34 → 98.33/126.05 | 99.84/135.69 → 85.47/122.17 |
| 空库重开准备 | 8.05/13.57 → 7.56/10.75 | 9.10/11.75 → 6.51/10.57 | 5.53/9.62 → 5.25/6.57 |

队列等待从入队计到首条原生 SQL 开始。队列的 P50/P95 按单个入队操作统计。单条 SQL 指标从调用原生驱动计到返回，包含原生往返与结果转换。竞争场景的队列和单次 SQL 分位数含读写。页面首读等待单独统计。冷准备从新开连接计到现有 `migrate` 完成，每档 12 次，前后使用同一初始化路径。表中重复打开的是空数据库。带数据的重开另测，见下文。App 进程冷启动、首屏呈现和 iOS 未测。

20,000 餐时，空闲首页、详情、记录页读取 P95 分别下降 69%、54%、80%。首页和详情队列等待 P95 分别下降 74% 和 64%，两者的队列 P50 基本持平。写入竞争时的首读等待仍在，部分档位的 P95 上升。孤立交替测量的日期下限读取从 2.13/2.53 降到 1.09/1.22 ms。

Node v24.22.1 / SQLite 3.53.4 也执行了同一工作负载。进程内 SQLite 调用缺少 Android 原生往返，于 20,000 餐的空闲详情 P95 仍从 4.216 降到 0.245 ms。Android 与 Node 的全部样本分位数见[测量数据](../performance/第四批-C2-SQLite测量.json)。

### 改动

- [追加任务查询](../../health-ai-app/src/infrastructure/persistence/appendPhotoRepository.ts#L34)与[历史识别证据查询](../../health-ai-app/src/infrastructure/persistence/mealEvidenceRepository.ts#L9)复用现有餐食索引。异常旧数据的多候选选择在单条 SQL 内沿用原查询。
- [日历日期](../../health-ai-app/src/infrastructure/persistence/mealRepository.ts#L896)保留全部日期、顺序、去重与过滤，由 SQLite 汇成单行 JSON。以 20,000 餐的夹具为例，原生返回 1 行 JSON，原实现返回 5,000 个行对象。[日期下限](../../health-ai-app/src/infrastructure/persistence/healthRepository.ts#L181)将两条标量读合并为一条。
- 新增 [SQLite 回归](../../health-ai-app/__tests__/sqlite-read-queue.test.ts)、[共用合成负载](../../health-ai-app/scripts/perf/sqlite-read-workload.ts)、[Node 入口](../../health-ai-app/scripts/perf/sqlite-reads.mjs)及[Android 入口](../../health-ai-app/scripts/perf/sqlite-reads-android.ts)。根据[原 T0 独立审查](#report-第三批-s1-s6-t0独立审查)更新[第三批执行报告](#report-第三批-s1-s6-执行报告)状态为复验通过，历史问题和测试结果保留。

### WAL 对照与留待后续的优化

在 4,000 餐的独立 WAL 测试库中，同餐看板读取和一笔真实本地 `completeJob` 事务竞争时，单连接 28.99/39.27 ms，双连接 7.39/11.73 ms。三笔完成事务同时入队时分别为 44.54/60.90 和 5.96/8.00 ms。每种方案 60 次，交替运行。识别结果由夹具提供。验证了读连接拒绝写入、同餐状态与营养一致、读快照在事务结束后刷新、写入完成后立即可见，以及重新打开读连接可用。

另对有数据的临时库逐档关闭、重开并运行同一套数据库准备步骤，各重复 12 次。400、4,000、20,000 餐的 P50/P95 分别为 7.98/10.41、8.02/10.32、4.47/5.62 ms。这些是最终版补测，有数据的基线重开未测。

保留串行写入和现有事务边界。Expo SQLite 当前项目依赖的打开选项可强制创建独立连接，原生 Android 实现没有公开只读打开标志。隔离试验用连接级 `query_only` 保护。采用双连接还需要在 App 实际生命周期验证连接路由、关闭或恢复、旧库升级和多任务状态交错。本轮保留单连接，写事务期间的读取等待仍存在。详情照片数量及列表各自有独立错误降级，保留两项读取。首页已有刷新合并和任务切片，保持照常运行。写任务批量化、连接生命周期改造和 schema 变更未实施。

### 正确性与交付状态

- 五项新增回归覆盖并发写后首页、详情、记录一致可见，读写失败后队列恢复及重开，索引回归，旧追加任务的启动自动合并，以及 04:00 日界、筛选和去重。既有全量测试覆盖识别、取消、失败、重试、营养及旧库兼容。三档真机合成负载的校验错误均为 0。
- `npm run verify` 通过。Node 829 通过、2 跳过、0 失败，Jest 37 套件、379 项通过。类型检查、lint、架构审计、密钥扫描及临时 JS 产物审计均通过。
- 两位独立 AI 审查者各自复验关闭同一项旧数据 P1。最终技术审查 P0/P1 均为 0。项目规定的人工核对与合并签字待完成。[T1 独立审查记录](#report-code-review-2026-11-20-c2)
- 三批既有代码和开始前的工作区改动保留。无生产环境变更，无 Git 提交、推送、部署或正式 App 构建，真实 DeepSeek 请求 0 次。SQLite schema、迁移、WAL 安全配置、`secure_delete`、隐私清理、认证、密钥与预算路径均未改动。

Node 可在 `health-ai-app` 运行 `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/perf/sqlite-reads.mjs`。Android 主基准使用临时 Expo 项目，将入口指向 `scripts/perf/sqlite-reads-android.ts`，通过 USB 将已安装开发版连接到本地 Metro，读取 `SQLITE_C2_RESULT`。两个入口均使用独立合成库。WAL 和有数据库重开使用额外的临时探针，分位数已归档。


---

<a id="report-第三批-s1-s6-执行报告"></a>
## 轻食记第三批性能优化执行报告：S1 全局队列锁 / S6 图片数据搬运

日期：2026-11-20 ｜ 范围：仅后端 `backend/` ｜ 状态：**已通过原审查者的 T0 定向复验，最终 P0=0、P1=0**。第三批执行阶段未提交、未推送、未部署。整改内容见第 6 节「整改记录」。

### 1. 本轮修改

**基线**：HEAD `17cf082498ed691694511070cb8bded6e13566ef`，分支 `master`。开始前工作区已有 16 个已修改文件和 8 个未跟踪文件，来自第一批客户端和第二批 Worker 的改动，含 `backend/app/queue.py` 和 `backend/app/worker.py`。本轮在这个基础上增量修改，原有改动全部保留；`worker.py` 和第二批的 `recover_and_clean()`、`recover_leases()`、`work_flags()` 都没动。

**修改的文件**

| 文件 | 类型 | 内容 |
|---|---|---|
| `backend/app/queue.py` | 修改 | S1 锁模式、S6 搬运顺序（见下）；整改：enqueue 锁外预检、用户行锁改 `FOR NO KEY UPDATE`、`prepare_dispatch` 廉价过滤、`control()` 守卫修正、文件头锁顺序注释改正 |
| `backend/app/auth.py` | 修改（整改新增） | 账户删除的用户行锁改为 `FOR NO KEY UPDATE`（与 P1-2 同一死锁环，见第 6 节） |
| `backend/app/schemas.py` | 修改 | 抽出 `decode_jpeg()`，`Photo` 复用，规则不变 |
| `backend/app/deepseek_provider.py` | 修改 | `prepare_body` 只解码一次，去掉自算自比的摘要 |
| `backend/tests/test_s1_s6_queue.py` | 新增 | 48 项并发/安全反向用例（第一轮 31 项 + 整改 17 项；PG 48 项，SQLite 36 项+12 跳过） |
| `backend/scripts/perf_s1_s6.py` | 新增 | 隔离 PG + Mock 基准脚本；整改新增拒绝路径 WAL/耗时场景 |
| `docs/performance/evidence-s1-s6/` | 新增 | 第一轮改造前后各 2 次原始结果；`round2/` 为整改复测（基线 / 第一轮 / 方案1 / 方案2 各 2 次）和对比脚本 |

**修复的 S1 问题**
1. `control()` 新增 `share=True`，执行 `FOR SHARE`。只有 Worker 侧三个只读闸门使用：`claim`、`check_dispatch`、`heartbeat`。它们都不写控制行，也走不到 `cancel_row`/`account`。
2. 在同一事务里先拿 SHARE 再要 UPDATE 会直接 `RuntimeError`，防止两个读者同时升级造成死锁。
3. `dispatch` 里原来两条并发计数查询（全站、本用户）合并为一条 `count(*) FILTER`。

**修复的 S6 问题**
1. **enqueue**：幂等检查之后，先做一次**锁外预检**（开关与部署绑定、真实策略种类、建议性名额、价格、限流 `recent`、预算余量，错误顺序与原来一致，只读、不加 control/预算锁），不通过直接拒绝、不写任何大对象；通过后完成 AES-GCM 封装，写入 `ai_requests(accepted)` 和 `ai_payloads`，**然后才拿全局 `ai_control` 锁和预算行锁**，在锁内**完整复核**同一套规则，再做预算预留并改为 `queued`，最后在同一事务中提交。预检只能提前拒绝，不能代替锁内复核。幂等重放在封装之前就返回，不做任何加密。（「锁外预检」是 T0 P1-1 整改加入的，见第 6 节。）
2. **dispatch**：在全局锁之外读取并解密 payload（`prepare_dispatch`），Mock 的合成字节上限也在锁外计算。同一条锁外查询会先过滤开关已关闭、请求不再是 queued、fence 或租约持有者不符的情况，这些情况下直接跳过解密（T0 P2-1 整改）。锁内只查 `expires_at` 是否存在、是否过期，再按原逻辑复核租约、fence、用户、开关、策略和并发上限。锁外解密失败会回退到锁内原路径，错误和出错位置都和原来一致。
3. **Provider 复验**：解码一次，再做 PIL 格式、尺寸和 verify 检查，并显式保留 base64 ≤ 6 MiB 的上限。原来对同一份数据「自己算 SHA256 再自己比」的一步对安全没有作用，已删除。入口 `Photo` 仍然校验客户端提供的摘要。

**前两轮已修复、本轮不重复**：空闲轮询、按需租约回收、30 秒分批清理、N+1 查询。`test_worker_polling.py` 全部通过，基准中 `claim` 的 SQL 数仍为 5，没有回退。

**因安全风险或证据不足未实施**

| 项 | 原因 |
|---|---|
| enqueue / cancel / ack 改用 SHARE | 实测 PostgreSQL 允许新的 SHARE 持有者越过正在等待的 UPDATE。用户侧请求数量不受控，持续重叠的 SHARE 可能饿死 stop-dispatch、dispatch 和 finish；finish 被饿死超过租约，会把成功结果变成 unknown。所以保留 `FOR UPDATE`（与写者 FIFO 排队）。曾测过 enqueue 用 SHARE 的版本，吞吐只多约 10%，不值得承担这个风险 |
| dispatch / finish / recover / cleanup / admin / 删除改用 SHARE | 这些路径会写控制行、改变占用状态或调用 `cancel_row`/`account`，必须保持互斥 |
| 幂等摘要与密文明文共用一次 `json.dumps` | 只能省约 2 ms（1 MB）到 11 ms（接近上限），而且都在锁外；代价是改变密文内的明文编码。收益小，保留原样 |
| 去掉 SQLAlchemy JSON 列对密文信封的二次序列化 | 需要改列类型或 serializer，属于 schema 变更，本轮禁止 |
| finish 中结果和原始响应的封装移出锁 | 响应很小（锁持有约 6–9 ms，本轮未变）；finish 会写控制行，结构调整的风险大于收益 |
| 删除 `run_one` 开头那次 `check_dispatch()` | 每次约 1.5 ms，会改变它与 `preflight` 的先后顺序，收益太小 |
| 新索引、迁移、对象存储、多 Worker | 按 8.5 节不在本轮范围 |

### 2. 性能结果

**环境**：本机隔离 PostgreSQL 17.12（127.0.0.1:5432，每次运行新建独立 schema，`max_connections=200`，其余为默认值），CPython 3.13.5，8 核，FakeProvider（即时返回），内容加密开启（随机 32 字节测试密钥）。
**数据集**：合成噪声 JPEG，三档原始大小为 287 KB / 763 KB / 3.48 MB（base64 后 0.37 / 0.99 / 4.64 MiB；上限 6 MiB，最长边 ≤ 1280）。下表简称「350KB / 1MB / 接近上限」。
**方法**：整改后用同一脚本 `scripts/perf_s1_s6.py` 在同一时段对 4 份代码各跑 2 次，表中写作「第1次/第2次」：
- **改造前**：第三批之前的代码（HEAD 17cf082 + 原有未提交改动）；
- **第一轮**：T0 审查时的代码（`queue.py` sha256 前缀 `ef74fc4c`）；
- **方案1**：仅用于对比——请求 id 和封装放到事务之前，`INSERT` 放回锁内检查通过之后；
- **整改后（最终，方案2）**：锁外预检 + 原顺序写入 + 锁内完整复核，并含 P1-2 / P2-1 / P3-1 修复。
第一轮报告中的旧表（另一时段测得）保留在 `evidence-s1-s6/compare.txt`，本表以同一时段的复测为准。
**指标定义**：
- 「锁等待」= `ai_control` 加锁语句的耗时。
- 「锁持有」= 拿到 `ai_control` 锁到事务提交的时间（拒绝路径若没拿锁则为 0）。
- 「WAL/次」= 前后 `pg_current_wal_lsn()` 之差除以请求数（每组 10 次）。隔离实例上还有后台写入，所以几 KB 以内的数值属于噪声。
- 所有数字由 `scripts/perf_s1_s6.py` 在 SQLAlchemy 事件钩子里实测得到。

**类别说明**：A = 真实 PG 实测（Mock Provider）；B = 本地 CPython 探针；C = tracemalloc 堆峰值。全部是实测，没有推算值。

**2.1 拒绝路径（T0 P1-1）**，约 1 MB / 接近上限图片，每组 10 次（A）

| 指标 | 改造前 | 第一轮 | 方案1 | 整改后（方案2） |
|---|---|---|---|---|
| 已停止派发：WAL/次，1MB | 0 / 2.7 KB | **1.31 / 1.34 MB** | 0 / 6.7 KB | 0.9 / 3.3 KB |
| 已停止派发：WAL/次，接近上限 | 0 / 8.1 KB | **6.52 / 6.69 MB** | 71.6 / 28.8 KB | 5.6 / 6.5 KB |
| 限流：WAL/次，1MB | 0 / 0 | **1.34 / 1.31 MB** | 0 / 6.3 KB | 3.9 KB / 0 |
| 限流：WAL/次，接近上限 | 0.1 / 5.5 KB | **6.52 / 6.52 MB** | 0.1 / 350 KB | 6.3 / 7.0 KB |
| 已停止派发：enqueue P50，1MB / 接近上限 | 4.8/4.8 ；13.4/13.8 ms | 46.7/40.9 ；218.0/208.3 ms | 13.5/13.4 ；60.3/57.8 ms | 5.3/5.6 ；14.2/14.5 ms |
| 限流：enqueue P50，1MB / 接近上限 | 5.5/5.9 ；14.5/15.0 ms | 44.3/46.9 ；235.5/201.3 ms | 15.9/13.7 ；56.5/53.6 ms | 5.9/5.9 ；14.5/15.4 ms |
| 拒绝时的全局锁持有 P50 | 0.6–1.8 ms | 1.1–2.4 ms | 0.6–1.6 ms | **0（不再拿 control 锁）** |
| 接受路径 WAL/次，1MB / 接近上限（参照） | 1.49 ；6.94–7.08 MB | 1.49 ；6.94 MB | 1.49–1.51 ；6.94–7.00 MB | 1.49–1.51 ；7.03–7.13 MB |

拒绝路径的耗时包括 Pydantic 入参校验（JPEG 解码），所以接近上限时也有约 14 ms。方案1 的拒绝路径不写大对象，但仍在事务前做完封装，每次白白多花约 9–47 ms CPU。

审查者自己的探针 `/workspace/t0probe/test_t0_probe.py::test_probe_refused_enqueue_cost`（复制到本人副本中运行，未改动原文件，约 0.9 MB 图片，A）：已停止派发 P50 25.3 ms、WAL 77 B/次；限流 P50 26.0 ms、WAL 86 B/次。审查报告中的对应数字为改造前 22.2 ms / 76 B、22.7 ms / 122 B，第一轮 64.5 ms / 1,541,620 B、61.9 ms / 1,663,988 B。

**2.2 接受路径与锁收益**（A，除注明外）

| 指标（类别） | 改造前 | 第一轮 | 方案1 | 整改后（方案2） |
|---|---|---|---|---|
| enqueue 全局锁持有 P50，350KB / 1MB / 接近上限 | 18.0/18.9 ；43.1/43.2 ；184.8/181.1 ms | 4.8/3.8 ；7.1/7.3 ；13.8/12.7 ms | 16.0/15.1 ；34.7/34.3 ；138.9/143.4 ms | **5.5/4.2 ；7.8/7.5 ；14.1/13.5 ms** |
| enqueue P50 / P95，单用户串行，1MB | 47.1/47.8 ；49.5/53.9 ms | 53.6/47.6 ；60.9/56.2 ms | 47.5/47.5 ；53.2/54.1 ms | 51.2/50.0 ；55.5/57.0 ms |
| enqueue P50 / P95，接近上限 | 198.5/196.2 ；206.9/212.0 ms | 260.4/211.0 ；587.0/236.2 ms | 198.5/200.8 ；214.8/218.7 ms | 203.6/201.6 ；215.8/216.1 ms |
| enqueue P50 / P95，20 用户并发 + 1 Worker | 633/635 ；1012/1016 ms | 322/316 ；473/478 ms | 580/595 ；809/872 ms | 336/317 ；529/489 ms |
| enqueue 全局锁等待 P95，20 用户并发 | 985/973 ms | 426/441 ms | 762/808 ms | 405/394 ms |
| enqueue 全局锁持有 P50 / P95，20 用户并发 | 25.8/37.8 ；56.9/54.2 ms | 7.0/7.3 ；25.6/25.5 ms | 28.7/31.6 ；45.8/52.0 ms | 8.8/7.5 ；23.8/23.3 ms |
| 提交吞吐，20 用户 × 4 任务，1 Worker / 2 Worker | 30.8/30.1 ；31.4/31.9 次/秒 | 58.1/58.1 ；60.4/63.3 次/秒 | 32.6/31.3 ；31.8/33.1 次/秒 | 56.3/58.6 ；52.0/57.3 次/秒 |
| 端到端完成吞吐，1 Worker / 2 Worker | 15.7/15.1 ；15.4/16.2 任务/秒 | 21.0/20.3 ；22.1/21.8 任务/秒 | 16.3/15.8 ；15.4/16.5 任务/秒 | 20.0/20.5 ；19.2/20.1 任务/秒 |
| 相同 operation_id 20 线程重放 P50，1MB | 130.1/121.9 ms | — | 192.4/210.5 ms | 92.0/129.4 ms |
| dispatch 全局锁持有 P50，350KB / 1MB / 接近上限 | 10.0/9.8 ；18.9/20.1 ；75.3/83.8 ms | 3.9/4.0 ；4.3/4.5 ；5.7/4.7 ms | 4.6/4.1 ；4.6/5.1 ；6.8/6.0 ms | 4.1/3.8 ；4.5/4.7 ；5.7/6.0 ms |
| dispatch P50，1MB / 接近上限 | 19.4/20.5 ；75.6/84.3 ms | 19.8/19.9 ；92.0/78.9 ms | 20.2/21.1 ；82.9/85.7 ms | 20.4/20.6 ；82.2/83.1 ms（总耗时不变，工作在锁外） |
| dispatch 全局锁等待 P95，1 Worker / 2 Worker | 0.8/0.8 ；3.1/2.9 ms | 0.8/1.0 ；12.2/10.1 ms | — | 1.0/0.8 ；11.4/17.7 ms |
| claim / check_dispatch / heartbeat P50，串行 | 3.0–3.8 / 1.4–1.7 / 2.5–2.6 ms | 3.3–3.5 / 1.5–1.6 / 2.0–2.4 ms | — | 3.5–3.6 / 1.5–1.6 / 2.2–2.9 ms（持平） |
| 每次任务 SQL 条数：enqueue + check + claim + dispatch + check + finish | 14+2+5+11+2+19 = 53 | 53 | 53 | **18**+2+5+11+2+19 = **57**（预检多 4 条只读查询，都在锁外） |
| 每次任务的全局锁次数 | 7+N 次，全部 UPDATE | 4 次 UPDATE + 3+N 次 SHARE | 同第一轮 | 同第一轮；拒绝的 enqueue 不再加锁 |
| Provider 复验 `prepare_body`，350KB / 1MB / 接近上限（B） | 1.43 / 3.77 / 17.2 ms | 0.57 / 1.54 / 6.6 ms | — | 0.60 / 1.50 / 6.9 ms |
| 封装 `vault_seal` / 解封 `vault_open`，1MB（B） | 8.1 / 3.2 ms | 8.0 / 3.2 ms | — | 8.0 / 3.2 ms（未改，只是在锁外） |
| 峰值内存，接近上限的单次 enqueue / 单次 `run_one`（C） | 23.20 / 34.06 MiB | 23.19 / 34.06 MiB | — | 23.19 / 34.06 MiB（未改善） |

**方案选择**：选方案2。
- 两个方案的拒绝路径都不再写大对象（WAL 回到噪声水平）。
- 方案1 把最大的一笔成本（`INSERT ai_payloads`，1MB 约 26–30 ms，接近上限约 125–160 ms）放回了锁内：enqueue 锁持有 P50 只比改造前少 11–25%，并发提交吞吐回到改造前水平（31–33 次/秒），等于放弃了 S6 在 enqueue 上的收益；而且拒绝时仍要白做封装（多约 9–47 ms）。
- 方案2 的 enqueue 锁持有和第一轮持平（7.5–7.8 ms vs 7.1–7.3 ms @1MB），拒绝路径耗时回到改造前水平，拒绝时完全不拿全局锁。代价是每次 enqueue 多 4 条锁外只读 SQL（串行单次约 +2–4 ms），并发提交吞吐比第一轮低 0–14%（1 Worker 56.3/58.6 vs 58.1/58.1，2 Worker 52.0/57.3 vs 60.4/63.3），仍为改造前的 1.66–1.95 倍。

**结论**：整改后保留了第一轮的主要锁收益，同时消除了拒绝路径的放大。
- 全局锁持有：enqueue 缩短 69–93%，dispatch 缩短 59–93%，图片越大缩短越多。
- 并发提交：提交吞吐为改造前的 1.66–1.95 倍，端到端 1.24–1.36 倍；并发提交 P50 降低约 47–50%，P95 降低约 48–52%。
- 拒绝路径（停止派发、限流等）：耗时和 WAL 与改造前持平，不再写入、回滚大对象。
- 单任务串行延迟比改造前高约 3–9%（锁外预检多出的 4 条 SQL；第一轮本身也有 ±10% 的波动）。
- 唯一的 CPU 节省来自 Provider 复验，每次真实发送少约 60%，在锁外，属于 Worker 的 CPU。

**测量注意事项**：
- 基准是单进程多线程，受 GIL 影响。生产环境 API 与 Worker 是不同容器，P95 噪声以 2 次运行之间的差异为准。
- 2 Worker 只是测试场景，生产为单 Worker。
- 所有数据都是 Mock 耗时，不代表真实 DeepSeek 时延。
- 并发数和图片大小都没有超过 `ai_creates_per_minute ≤ 100`、`global_concurrency=2`、`user_concurrency=1` 和请求体 7 MiB 的限制；拒绝路径场景临时把限流设为 1/分钟。

复现方法：
```
QINGSHI_PERF_DATABASE=postgresql+psycopg://qingshi@127.0.0.1:5432/<隔离库> PYTHONPATH=. python scripts/perf_s1_s6.py --label x --out x.json
```
原始结果在 `evidence-s1-s6/`（第一轮）和 `evidence-s1-s6/round2/`（整改复测，`python3 compare_r2.py` 生成 `compare_r2.txt`）。

### 3. 测试结果

解释器为 CPython 3.13.5，依赖与 `uv.lock` 一致（`uv 0.13.8`，`uv run --frozen`）。PG 为隔离实例，配置 `QINGSHI_AUTH_TEST_DATABASE=postgresql+psycopg://qingshi@127.0.0.1:5432/qingshi_test`（每个用例使用独立 schema）。

| 命令 | 结果 |
|---|---|
| 基线：`python -m pytest -q`（PG） | 291 passed |
| `uv run --frozen pytest -q`（PG） | 第一轮 322 passed；**整改后 339 passed**（291 项原有 + 48 项新增） |
| `uv run --frozen pytest -q`（SQLite，不设 PG 变量） | 第一轮 302 passed / 20 skipped；**整改后 313 passed，26 skipped**（均为 PG 专用用例） |
| 并发与故障子集：`-k "pg_ or crash or fault or concurrent or lease or race or uncertain or never_resent"`（PG） | 第一轮 50 passed；**整改后 58 passed** |
| 整改扩展子集：上式再加 `or deadlock or serialized or deletion or refus or precheck`（PG） | 74 passed |
| 审查者探针 `test_t0_probe.py` 全部 7 项（复制到本人副本运行，`T0_OUT` 指向本人目录，压测 20 s + 自然并发 20 s） | 7 passed；压测 0 错误、0 死锁、0 多次尝试、预算无差异；自然并发 enqueue 256 次、Worker 254 次、死锁 0、遗留 dispatching 0 |
| `uv run --frozen ruff check app tests migrations ops scripts` | All checks passed（`ruff 0.11.8`）；本轮 4 个文件 `ruff format --check` 通过 |
| `git diff --check` | 通过 |
| 真实 DeepSeek 请求 | **0**。conftest 拦截除 5432 以外的所有 socket，基准脚本只用 FakeProvider，没有读取任何 Key |

第十节 15 类反向用例的覆盖（「新」表示在 `test_s1_s6_queue.py` 中，「原」表示已有用例）：

| # | 用例 | 覆盖 |
|---|---|---|
| 1 | 20 并发 enqueue（20 用户，账本、预算、密文全部核对，排空后预留归零） | 新 |
| 2 | 相同 operation_id 20 线程只生成 1 个请求 | 新（原有 16 线程版本） |
| 3 | 同一 operation_id 不同 payload 返回 409；摘要公式与旧算法逐字节一致；重放仍能识别 | 新 |
| 4 | 预算不足、停止派发、限流、价格、名额、策略种类等拒绝都不写入 payload（语句探针 + WAL）；预检后状态变化仍由锁内拒绝并回滚；错误优先级不变 | 新 + 原 |
| 5 | 只剩 1 个名额时只消费 1 次（经锁外预读路径） | 新 + 原（PG 并行 12 抢 1、6 Worker 抢 1） |
| 6 | stop 等待 SHARE 读者结束后生效；claim 与 dispatch 之间 stop → 拒绝；send 边界后 stop → Provider 调用 0 次 | 新 |
| 7 | epoch 变更后 heartbeat、check、claim 拒绝；claim 后策略过期 → dispatch 拒绝，不消费名额 | 新 + 原 |
| 8 | 租约过期后不重发；迟到的 finish 被 fence 拒绝 | 新 + 原 |
| 9 | 取消与派发竞争 8 轮，结果只会是「已取消 + 已释放 + 0 次尝试」或「不确定 + unknown + 1 次尝试」 | 新 |
| 10 | `delivery_uncertain` 不自动重试 | 原 + 新 |
| 11 | 图片 base64 和描述不出现在任何日志或 422 响应中 | 新 + 原 |
| 12 | PNG、1281 px、非法字符、截断文件、超过 6 MiB、错误摘要都被拒绝 | 新 |
| 13 | 信封格式和 AAD 不变；按旧代码独立重写的历史密文可以正确派发 | 新 |
| 14 | 历史幂等摘要兼容 | 新 |
| 15 | 第二批 Worker 清理没有回退 | 原（`test_worker_polling.py` 全部通过） |

另外两项保护性测试：
- 语句级固定锁模式：enqueue、dispatch、finish 为 UPDATE；claim、check、heartbeat 为 SHARE。并断言 enqueue 的 `INSERT ai_payloads` 在加锁之前、dispatch 读取 body 在加锁之前。
- SHARE 闸门不修改控制行。

整改新增的用例见第 6 节。原有断言没有删改；第一轮的语句级测试只增加了断言（用户行锁为 `FOR NO KEY UPDATE`、预检在写 payload 之前），没有放宽。

### 4. 独立审查

**T0 独立审查与定向复验**：首轮 P0 = 0，P1 = 2，另有 P2 ×1、P3 ×5。两个 P1 按第 6 节整改后，原审查者复验确认均已关闭，最终 P0 = 0、P1 = 0，达到 T0 合入标准。见[独立审查记录第 6 节](#report-第三批-s1-s6-t0独立审查)。

开发方自查中发现并已在第一轮处理的风险：
- 最初版本 enqueue 也用 SHARE，实测 PG 下写者可能被饿死，已改回 UPDATE。
- 最初版本在事务外封装，导致并发重放浪费 CPU（重放 P50 从 108 升到 207 ms），已改为幂等检查之后、全局锁之前封装（重放 P50 为 83–87 ms）。

**未覆盖的风险**：
- 多 Worker 下 SHARE 闸门对写者的理论饿死（T0 P3-2）：持有者数量最多为 Worker 数 × 2，每次 1–4 ms；生产为单 Worker，没有做长时间多 Worker 压测。将来扩到多 Worker 前需要重新评估，必要时把 claim 改回 UPDATE。
- 预检通过后、拿锁之前状态恰好变化（例如管理员刚好停止派发）的请求，仍会写入并回滚一次 payload。这是竞争窗口内的少量请求，不是常态路径；锁内复核保证结果正确（有用例覆盖）。
- 基准受 GIL 影响；没有在 HK 同配置机器上复测。

### 5. 最终状态

| 问题 | 回答 |
|---|---|
| S1 是否完成优化？ | 已实施，T0 审查的 2 个 P1 已整改并通过原审查者复验。锁持有大幅缩短，Worker 只读闸门改为 SHARE，用户侧路径保留 UPDATE |
| S6 是否完成优化？ | 部分完成。锁内大对象搬运已全部移出，Provider 复验减少一次解码和哈希；序列化次数和峰值内存未减少（原因见第 1 节） |
| 实际性能是否改善？ | 是（真实 PG 实测）：并发提交吞吐 1.66–1.95 倍，全局锁持有降低 59–93%；拒绝路径与改造前持平；串行单次 enqueue 多约 2–4 ms |
| 是否影响已有客户端与 Worker 功能？ | 否。接口、协议、响应、错误码及其优先级都不变，wire 字节 golden 测试通过 |
| 是否修改资金或隐私安全机制？ | 否。预算预留和结算、名额消费、账本、幂等、lease/fence、部署绑定、策略校验、加密格式与 AAD、入口图片校验都不变；只调整了执行顺序、Worker 只读闸门的锁模式，以及 enqueue/删除账户的用户行锁强度（`FOR NO KEY UPDATE`，互斥关系不变） |
| 是否达到 T0 合入标准？ | **尚未达到**。阻塞项是原审查者对整改的定向复验（第十五节第 5 条） |
| 是否存在上线阻塞？ | 有：上面的复验阻塞，以及上线需另行授权部署 |
| 是否 commit、push 或部署？ | 都没有。没有执行迁移，没有连接生产环境 |

### 附：给独立审查者的要点

**调用链**
- enqueue：`main.create` → `Queue.enqueue`：
  1. 锁外：`model_dump` 和摘要。
  2. 拿用户行锁（`FOR NO KEY UPDATE`），按 user_id 和 operation_id 做幂等检查。
  3. 统计 60 秒内创建数 `recent`（只记下结果）。
  4. 锁外预检 `_admit(locked=False)`：普通读取 control（绑定、开关）、策略种类、名额、价格、`recent` 限流、预算余量，顺序与原来一致；不通过直接抛出，不写任何行。
  5. 封装 payload，`INSERT ai_requests(accepted)` 和 `ai_payloads`，然后 flush。
  6. 锁内复核 `_admit(locked=True)`：拿 `ai_control`（UPDATE，`populate_existing` 重新读取）检查绑定和开关；价格、策略种类、名额（建议性检查；本请求还没有预留，所以不计入 pending）、价格元组；`recent` 限流；预算行按 id 排序加 UPDATE 锁（`populate_existing`），检查余额。
  7. 写入预留和两条 reserve 账本，改为 `queued`，提交。
- 一次 Worker 处理：`check_dispatch()`（SHARE）→ `claim`（SHARE，SKIP LOCKED，只做 fence+1 和租约）→ `dispatch`：
  1. 锁外 `prepare_dispatch(rid, fence, worker)`：一条查询读取 kind 和 body，同时要求开关为开、状态为 queued、fence 与租约持有者匹配，否则返回 None 不解密；匹配时按 `request_id:payload` 作为 AAD 解封，Mock 时计算上限。
  2. 拿 control（UPDATE）。
  3. `owned` 锁请求行（UPDATE）。
  4. 检查用户状态和 `expires_at`，不满足则 `cancel_row`。
  5. 一条查询统计全站和本用户的占用数。
  6. 预读 kind 与行上的 kind 不一致时，回退到锁内解封。
  7. 检查并发上限、价格版本，真实模式还检查策略种类和 `send_limits.consume`。
  8. 检查 Mock 上限，写入 dispatching 和 attempt，提交。
- 之后：`check_dispatch(rid)`（SHARE）→ Provider（无事务）→ `finish`（UPDATE）。心跳线程调用 `heartbeat`（SHARE）。

**锁顺序**（整改时更正，第一轮写的「未变」和「Worker 拿到 control 之后不会再锁 user」不准确）：
- 显式加锁顺序：user（仅 API 创建和删除账户）→ ai_control → ai_requests → budget_accounts（按 id 排序）→ ai_send_limits。
- 隐式锁：持有 control 的事务如果对同一 `ai_requests` 行第二次 UPDATE（`cancel_row`、`finish`/`account`、`access(cancel)`、dispatch 内的 `cancel_row`），PostgreSQL 的外键复核会对该请求的 user 行加 `FOR KEY SHARE`。这在改造前就存在，因此 Worker 拿到 control 之后**会**隐式碰到 user 行。
- 因此先锁 user、再拿 control 的两条路径（enqueue、删除账户）把 user 行锁改为 `FOR NO KEY UPDATE`：它和 `FOR KEY SHARE` 不冲突，但和自身及 `FOR UPDATE` 冲突，所以同一用户的 enqueue 仍然串行，删除账户仍然与 enqueue 互斥，登录/刷新（`FOR UPDATE`）也仍互斥。
- enqueue 的预检只做普通读取，不加 control 或预算锁，锁顺序不变；大对象写入仍在 user 锁之后、control 锁之前。

**重点核对的不变量**
1. SHARE 只用于从不写控制行、也到不了 `cancel_row`/`account`（后者会经由 `real_anomaly_stop` 或 overrun 写控制行）的事务。`control()` 拒绝从 SHARE 升级为 UPDATE。请检查 `claim`、`check_dispatch`、`heartbeat` 内是否存在间接调用。
2. 写控制行的路径（`ai_admin.stop_dispatch`、`resume_reviewed`、`quarantine_restored`、`authorize_empty`、finish 中的 auth/balance、overrun、unknown 阈值）仍然拿 UPDATE，所以和 SHARE 闸门是互斥的。claim 的并发检查只是建议性的，真正的上限在 dispatch 的 UPDATE 临界区内。
3. enqueue 的锁外预检只能提前拒绝、不授予任何东西；锁内用同一函数（`_admit(locked=True)`）完整复核，`control()` 和预算查询都带 `populate_existing`，不会沿用预检读到的旧值。enqueue 在锁前写入的行未提交前对其他事务不可见，任何拒绝都会整体回滚。`recent` 是在插入之前统计的，所以不会把自己算进去。`send_limits.available` 只统计有真实预留的请求，所以不会计入本行。错误优先级不变。
4. `prepare_dispatch` 的结果只用于提供明文和 Mock 字节数，不参与任何授权判断。依据：`ai_payloads` 以随机的 request_id 为主键，只插入一次、只会被删除，代码中没有 UPDATE；AAD 把密文绑定到 request_id。锁内仍检查行是否存在和 `expires_at`；解密失败时回退到原路径。请特别核对这条「只插入、不更新」的前提是否成立，包括迁移和运维脚本。
5. 信封格式（`aes256gcm-v1`，kid、nonce、ciphertext 三个字段）、AAD 字符串、明文 JSON 格式、幂等摘要公式，都和原来逐字节一致。
6. `decode_jpeg` 与原 `Photo` 规则等价：严格 base64、JPEG 格式、最长边 ≤ 1280、PIL verify、base64 长度 ≤ 6 MiB。入口仍校验客户端摘要；Provider 只删除了自己算、自己比的那一步。
7. 第二批的 `recover_and_clean`、`recover_leases`、`work_flags` 和 `worker.py` 没有改动。

### 6. 整改记录（T0 首轮独立审查与整改）

审查报告：`docs/performance/第三批-S1-S6-T0独立审查.md`（P0=0，P1=2）。整改在 box 镜像 `/workspace/qsj3` 完成，按显式路径写回 Mac；没有使用审查者的数据库（`qingshi_t0review`、`qingshi_t0base`、`qingshi_t0fix`）和副本目录，审查者探针只读、只复制运行。

| 编号 | 级别 | 问题 | 整改 | 证据 |
|---|---|---|---|---|
| P1-1 | P1（本轮引入） | enqueue 在拿 control 之前就封装并 INSERT `ai_requests`/`ai_payloads`；之后任一拒绝都会写入再回滚约 1.5 MB WAL。HK 生产当前处于停止派发状态，每次识别都会走这条路径 | 两个方案都实测后选方案2：新增 `Queue._admit(db, kind, user_id, recent, *, locked)`，把原锁内检查原样抽出；写 payload 之前先跑 `locked=False`（只读、不加锁，错误顺序不变，只能拒绝），写入之后跑 `locked=True` 完整复核。`control()` 和预算 FOR UPDATE 查询加 `populate_existing`，确保锁内重新读取 | 第 2.1 节：拒绝路径 WAL 从 1.31–6.69 MB/次 降到噪声水平（≤ 7 KB），耗时回到改造前水平；锁收益保留（第 2.2 节）。用例：`test_refused_enqueue_never_writes_payload[stopped/rate/budget/price/rate_and_stopped]`、`test_real_mode_refusals_never_write_payload[no_sends/kind_disabled]`（语句探针断言没有 `INSERT INTO ai_payloads`/`ai_requests`、没有 control 加锁、行数不变，PG 上 WAL < 64 KiB/次，图片约 1 MB）；`test_precheck_never_replaces_locked_recheck`、`test_precheck_budget_race_still_refused_under_lock`（预检通过后状态变化，锁内仍拒绝且全部回滚） |
| P1-2 | P1（原有，被放大） | enqueue 对 user 行 `FOR UPDATE`；持有 control 的 cancel/finish 对同一请求行二次 UPDATE 时，外键复核要 user 的 `FOR KEY SHARE`，与同一用户的 enqueue 形成死锁环；finish 被选为牺牲者时，已付费的成功会变成 unknown | `queue.py` enqueue 的用户行锁改为 `with_for_update(key_share=True)`（FOR NO KEY UPDATE）。改正 `queue.py` 文件头注释和本报告附录中错误的锁顺序描述。**同类问题扩展**：整改时用同样的方法验证，账户删除（`auth.py` `DELETE /v1/me`：user `FOR UPDATE` → `delete_user_content` 拿 control）与 finish 也会形成同一死锁环（实测 PG 报 deadlock detected，删除方得到 503；时序相反时牺牲者可能是 finish）。删除只修改非键列（status、delete_after），因此同样改为 `FOR NO KEY UPDATE` | 审查者 3 个确定性复现转为正式用例：`test_pg_fk_keyshare_recheck_does_not_deadlock_with_enqueue[cancel/finish]`、`test_pg_finish_is_not_deadlock_victim_of_sealing_enqueue`；新增 `test_pg_finish_vs_account_deletion_no_deadlock`。互斥未削弱：`test_pg_same_user_enqueues_still_serialized`（同一用户第二个 enqueue 要等第一个提交后才开始封装；限流 3/分钟时 6 个并发恰好 3 个 202、3 个 429，重复 3 轮）、`test_pg_account_deletion_still_excludes_enqueue`（删除等进行中的 enqueue 提交后才完成，并清理其 payload；之后再提交被拒绝）。语句级测试断言 user 行锁全部为 `FOR NO KEY UPDATE`。审查者压测 20 s：0 死锁 |
| P2-1 | P2 | dispatch 在拿 control 之前无条件 `prepare_dispatch`，停止派发时也会白做一次大对象解密 | 已修：`prepare_dispatch(request_id, fence, worker_id)` 用同一条锁外查询过滤开关已关闭、非 queued、fence 或租约持有者不符的情况，不满足就不解密；锁内路径和错误不变 | `test_dispatch_skips_predecrypt_when_stopped_or_lease_lost` |
| P3-1 | P3 | `control()` 的升级守卫在事务尚未 autobegin 时用 `get_transaction()`（为 None）记账，可能误判 | 已修：先调用 `db.connection()` 触发 autobegin，再取事务对象 | `test_share_upgrade_guard_holds_without_explicit_begin`（第一轮代码上失败，整改后通过） |
| P3-2 | P3 | SHARE 闸门在多 Worker 下可能饿死写者 | 仅记录（第 4 节「未覆盖的风险」）。生产为单 Worker；扩到多 Worker 前需重新评估 | — |
| P3-3 | P3 | `Photo` 现在先跑 PIL 再比较摘要 | 仅记录。两者都是同一请求内的校验，拒绝结果与错误码不变；先比较摘要需要多解码一次 base64，收益不明显 | 原有 `test_photo_boundary_still_verifies_client_digest` |
| P3-4 | P3 | 测试缺口 | 已由上面新增的 P1/P2/P3 用例覆盖 | 见上 |
| P3-5 | P3 | 报告措辞（锁顺序） | 已随 P1-2 一并改正（附录「锁顺序」） | — |

**新增用例在第一轮代码上的表现**（反证用例有效）：把整改后的测试文件放到第一轮代码（`ef74fc4c`）上运行，P1-1 的 7 项、预检复核 2 项、P1-2 的 3 项、删除死锁 1 项、P3-1 1 项全部失败（P1-2 用例表现为 enqueue 503 或 finish 遇到 deadlock）；在整改后代码上全部通过。

**给原审查者的定向复验定位**
- 代码（Mac 工作区 `/Users/initial512/Desktop/AI健康APP`，未提交）：
  - `backend/app/queue.py`：文件头注释 1–34 行；`control()`（`db.connection()`、`populate_existing`）；`enqueue` 中用户行锁 `with_for_update(key_share=True)`、`self._admit(..., locked=False)` 预检、写 payload、`self._admit(..., locked=True)` 复核；新方法 `_admit`；`prepare_dispatch(request_id, fence=None, worker_id=None)` 及 `dispatch` 中的调用。
  - `backend/app/auth.py`：`DELETE /me`（`remove`）中的用户行锁 `with_for_update(key_share=True)`。
  - `backend/tests/test_s1_s6_queue.py`：文件末尾「T0 remediation」一节，及 `test_share_upgrade_guard_holds_without_explicit_begin`、`test_pg_lock_modes_and_large_io_happen_outside_control_lock` 中新增的断言。
  - `backend/scripts/perf_s1_s6.py`：`refusal_probe`（拒绝路径 WAL/耗时）。
- 方案1 的代码差异（只用于对比，未采用）：`docs/performance/evidence-s1-s6/round2/option1-vs-final-queue.diff`。
- box 侧：本人镜像 `/workspace/qsj3`（本地 git，提交 `ec31518` = 审查时的第一轮代码，工作区 = 整改后代码，`git diff ec31518` 即整改差异）；对比用的方案1 副本 `/workspace/qsj3-optA`；改造前代码 worktree `/workspace/qsj3-mybase`；本人隔离库 `qingshi_test`（127.0.0.1:5432）。
- 建议复验命令（在 `backend/` 下）：
  - `QINGSHI_AUTH_TEST_DATABASE=postgresql+psycopg://qingshi@127.0.0.1:5432/<隔离库> uv run --frozen pytest -q tests/test_s1_s6_queue.py -k "never_write or precheck or fk_keyshare or victim or serialized or deletion or upgrade or predecrypt"`
  - 审查者原探针 `test_t0_probe.py`（refused_enqueue_cost、fk_keyshare_deadlock、finish_victim、stress、natural）直接对整改后代码运行。
  - 性能：`scripts/perf_s1_s6.py` 的 `refused` 字段和 `ops.refused_*`。

**本轮未做**：没有 commit、push、部署、迁移；没有连接或写入香港生产库；没有恢复派发；没有任何真实 DeepSeek 请求（只用 FakeProvider / 假 HTTP 和合成图片）；没有输出 Key 或完整 base64。


---

<a id="report-第三批-s1-s6-t0独立审查"></a>
## 第三批 S1/S6 T0 独立审查报告

- 审查日期：2026-11-20（Europe/London）
- 审查者：独立审查会话（未参与本轮实现，不采信实现者结论，结论只依据源码和本人实测）
- 规范：`docs/CODE_REVIEW.md`（T0：固定快照、调用链核查、反向用例）
- 结论先行：**未达到 T0 合入标准。P0 = 0，P1 = 2**（P1-1 由本轮引入；P1-2 是既有缺陷，本轮的改动让它更容易触发）。另有 P2 1 条、P3 5 条。

### 0. 固定快照与环境

| 项 | 值 |
|---|---|
| Mac 工作区 | `/Users/initial512/Desktop/AI健康APP`，HEAD `17cf082`，未提交改动保留 |
| 审查对象 | `backend/app/queue.py`、`schemas.py`、`deepseek_provider.py`，新增 `tests/test_s1_s6_queue.py`、`scripts/perf_s1_s6.py` |
| sha256 核对 | 这 5 个文件 Mac 与 box 镜像 `/workspace/qsj3` 逐一一致（queue `ef74fc4c…`、schemas `4d246ce4…`、provider `78d1e943…`、test `bca56be8…`、perf `ee813fb7…`）。`backend/app`+`migrations` 全部 .py 汇总哈希 `b8f528ea…`、`backend/tests` 汇总 `d7dd96c1…` 两边也一致 |
| 本轮 diff | `git -C /workspace/qsj3 diff`：3 个文件，+172/−75。既有测试文件均未修改 |
| 对照基线 | box 副本 `/workspace/qsj3-base`：只把这 3 个 app 文件 `git checkout` 回基线，其余相同 |
| 环境 | 隔离 PostgreSQL 17.12（box 127.0.0.1:5432，独立库 `qingshi_t0review` / `qingshi_t0base` / `qingshi_t0fix`，不与实现者共用 `qingshi_test`）；CPython 3.13.5（`/workspace/venv`）；pytest 8.3.5；ruff 0.11.8 |
| 真实 DeepSeek 请求 | **0**。conftest 拦截除 5432 以外的所有 socket；探针只用 FakeProvider 和合成图片；没有读取任何 Key，没有连接香港生产 |

### 1. 本人执行的测试

| 命令（在 box 副本 `backend/` 下） | 结果 |
|---|---|
| `QINGSHI_AUTH_TEST_DATABASE=…/qingshi_t0review python -m pytest -q`（PG 全量，含新增 31 项） | **322 passed** |
| `python -m pytest -q`（SQLite） | 302 passed，20 skipped（PG 专用） |
| `ruff check app tests migrations ops scripts` | All checks passed |
| `git diff --check`，以及对两个新增未跟踪文件检查行尾空白 | 通过 |
| 新增测试、证据 JSON、报告：检查长 base64 和 Key 形态字符串 | 未发现 |
| `scripts/perf_s1_s6.py`，改造前后各跑 1 次，同库同机 | 方向与实现者报告一致（见第 4 节） |
| 审查者探针 `/workspace/t0probe/test_t0_probe.py`（只在 box 上，不写入 Mac） | 见下文各条 |

### 2. 发现清单

#### P1-1（本轮引入）：被拒绝的 enqueue 也会先把整张图写入数据库，限流和停止派发失去了「拒绝很便宜」的保护

- **位置**：`backend/app/queue.py:179-203`（在拿 control 锁之前 `INSERT ai_requests` 和 `ai_payloads`，并完成 AES 封装）。之后的拒绝点有：`:204` control（`dispatch_disabled` / `dispatch_isolated`）、`:207-208` 策略种类、`:211` 发送名额、`:212-224` 价格、`:225-226` 限流、`:258-264` 预算。
- **触发条件**：只要请求被上面任何一个检查拒绝，就会先封装整张图片、写入 TOAST、产生 WAL，然后再整体回滚。香港生产现在就处在停止派发、名额用完的状态，这时用户每点一次识别都会走这条路径。持有合法账号的用户被限流后继续提交，每次都会写一份最大 6 MiB（base64）的密文。改动前，这些检查都在写入之前，拒绝几乎不产生开销。
- **复现证据**（`test_probe_refused_enqueue_cost`，0.9 MB 合成 JPEG，每种 10 次，用 `pg_current_wal_lsn()` 差值计算 WAL）：

| 场景 | 基线：P50 / 每次请求 WAL | 本轮：P50 / 每次请求 WAL |
|---|---|---|
| 停止派发 → 503 `dispatch_disabled` | 22.2 ms / **76 B** | 64.5 ms / **1,541,620 B** |
| 限流 → 429 `rate_limited` | 22.7 ms / **122 B** | 61.9 ms / **1,663,988 B** |

  行数确实回滚为 0，所以新增的 `test_refused_enqueue_persists_nothing` 能通过，但这个用例没有检查 I/O 和 WAL 开销。被回滚的 TOAST 元组还要等 VACUUM 才能回收。
- **为什么定 P1**：限流和停止开关都是 T0 路径上的滥用防护和止损手段。本轮改动让每次被拒绝的请求都写入约 1.5 MB WAL，是原来的约 2 万倍，P50 延迟变为约 2.8 倍。这在小规格的 ECS 上会直接放大磁盘和备份的压力，属于明确缺陷，而且和 S1/S6「缩短事务、减少大对象搬运」的目标相反。
- **建议修法**（二选一，都要保留现有锁内复核）：
  1. 在事务开始前先生成 `request_id = uuid4()` 并封装密文。封装只依赖 id 和 payload，是纯 CPU 操作，这样 AES 不在任何行锁内执行。两条 INSERT 恢复原位置，即 control/预算检查全部通过之后。这个方案同时把用户锁到 control 锁之间的时间缩回原状（见 P1-2）。代价是幂等重放会多做一次封装 CPU，可以接受；也可以只在幂等查询未命中之后才封装，但那样封装又回到了用户锁内。
  2. 保持现在的顺序，但在 INSERT 之前加一段不加锁的快速预检：读开关和绑定、策略种类、价格、`recent`、发送名额、预算余量。任何一项不满足就按原来的错误优先级直接拒绝。锁内仍然完整复核。

  无论选哪个，都要补一个回归测试：被拒绝的提交不能写入 payload 级别的 WAL（例如断言 WAL 差值远小于图片大小），或者用语句钩子断言拒绝路径上没有 `INSERT INTO ai_payloads`。

#### P1-2（既有缺陷，本轮放大）：外键复检会在持有 control 之后隐式锁 users，与同一用户的 enqueue 形成死锁，可能丢失已付费的成功结果

- **位置**：
  - enqueue：`queue.py:148` 先 `SELECT users … FOR UPDATE`，`:204` 再请求 control。
  - 同一事务里两次 UPDATE 同一条 `ai_requests` 的路径，都是先持有 control：`cancel_row`（`:727-750`，第一次 UPDATE 写 state，由 `account()` 中 `:343` 的查询触发 autoflush；第二次写 fence/expires）；`finish`（`:631-713`）；`dispatch` 内调用的 `cancel_row`；`access(cancel)`（`:752`）。
- **机理**：PostgreSQL 的外键触发器 `RI_FKey_fk_upd_check_required` 规定，如果旧元组是本事务刚写出的版本，即使外键列没变也要复检。所以第二次 UPDATE 会执行 `SELECT 1 FROM users WHERE id=$1 FOR KEY SHARE`。这把锁和 enqueue 持有的 `users FOR UPDATE` 冲突，于是形成循环：enqueue 持有 user、等 control；另一个事务持有 control、等 user。`queue.py:3-4` 文件头注释和实现者报告里「Worker 拿到 control 之后不会再锁 user」「锁顺序（未变）」这两句话因此不成立。
- **复现证据**：
  - 确定性复现 `test_probe_fk_keyshare_deadlock[cancel|finish]`：第一次 UPDATE 之后让 `account` 暂停 0.6 s，同一用户在这期间再提交一次。基线和本轮都在 PG 日志中出现 `deadlock detected`，DETAIL 为 `waits for ShareLock on transaction … UPDATE ai_requests SET fence=…, expires_at=…` 和 `… ai_control … FOR UPDATE`。被选为牺牲者的 enqueue 返回 `503 server`。
  - 本轮放大 `test_probe_finish_victim_when_enqueue_seals_before_control`：用 0.8 s 的封装延时模拟大图片封装和写入耗时，同一用户的 enqueue 在封装期间持有 user 锁，这时 Worker 调用 finish（Provider 已经返回结果）。
    - 基线：封装在 control 之后，finish 只是排队等待，结果是 `succeeded/sent`，预留 `settled`。
    - 本轮：**finish 被 PG 选为死锁牺牲者**，回滚后请求停在 `dispatching/uncertain`。租约过期后被回收为 `delivery_uncertain / lease_expired_uncertain`，预留变成 `unknown`。在真实模式下，这意味着已经扣费、已经成功的识别结果丢失，按 unknown 记账，还会计入 3 次即停的熔断。
  - 混合压测 `test_probe_stress_no_deadlock_and_invariants`（25 s，6 个用户持续提交、4 个 Worker、取消、stop/resume、回收）：基线 51 次死锁，本轮 47 次，环路全部属于这一种模式。把 enqueue 的用户锁改成 `FOR NO KEY UPDATE`（见下文的修法）之后为 **0 次**。不让 enqueue 并发、只压 SHARE 闸门对写者时，本轮 0 次死锁，不变量全部成立（见第 3 节）。
- **为什么定 P1**：这是规则层（锁顺序）的错误，触发条件现实：同一用户在上一单收尾时又提交了一单。后果涉及资金状态：已付费的结果可能丢失并被记为 unknown，熔断也可能被误触发。它不是本轮引入的，但本轮把 user 锁到 control 锁之间的窗口从两条小查询（亚毫秒级）拉长到「封装加写入 MB 级 TOAST」（1 MB 约 10–40 ms），让 finish 和 cancel 先进入等待、从而被选为牺牲者的概率明显上升。
- **建议修法**（已在 box 副本 `/workspace/qsj3-fix` 验证）：把 `queue.py:148` 改为 `select(User).where(User.id == user_id).with_for_update(key_share=True)`，也就是 `FOR NO KEY UPDATE`。
  - 它与外键复检用的 `FOR KEY SHARE` 不冲突，所以这个环路不再存在。
  - 它与 `FOR NO KEY UPDATE` 和 `FOR UPDATE` 仍然互斥，所以同一用户的 enqueue 仍然串行，账号删除和停用也仍然与 enqueue 互斥。
  - 改动后 PG 全量测试 322 passed，上面 3 个确定性复现全部变为无死锁（finish 正常 `succeeded/settled`），混合压测 0 次死锁。
  - 同时把 `queue.py:3-4` 的锁顺序注释改为如实描述。补一个防回退测试：同一用户 enqueue 与 cancel/finish 交错时不能出现死锁，可以直接用本报告的探针改写。

#### P2-1：dispatch 在锁外预读和解密，在会被拒绝的轮次里白白消耗 CPU，还多开一个事务

- **位置**：`queue.py:543` 在拿 control 之前无条件调用 `prepare_dispatch`（`:516-540`）。
- **影响**：派发已停止、租约已失效、并发已满或者 kind 不在策略内时，仍然会读取并解密 MB 级的 payload，还要多借一次连接、多跑一个 BEGIN/SELECT/ROLLBACK。目前只有单 Worker，`claim` 已经把大部分不会被派发的情况挡掉，正确性不受影响，只是有一点浪费。
- **建议**：可以先在 `claim` 的结果里带上 kind，或者在 prepare 之前做一次不加锁的开关读取。低优先级，可以排期。

#### P3

1. **`control()` 的防升级记账在没有显式事务时可能误判**（`queue.py:76-87`）：`db.get_transaction()` 在 autobegin 之前返回 `None`，记录 `(None, mode)` 之后，同一个 Session 后续事务里的第一次调用也会匹配上。目前所有调用方都使用 `with db.begin()`，没有实际影响。建议先 `db.connection()` 强制开始事务再取 transaction，或者把记录挂到连接的 `info` 上。
2. **SHARE 闸门可能饿死写者**：PG 允许新的 SHARE 越过正在排队的 UPDATE，实现者已经说明。生产是单 Worker，同时持有 SHARE 的最多 2 个（主线程加心跳线程），每次几毫秒，可以接受。以后如果改成多 Worker，需要重新评估。
3. **`Photo` 校验顺序变化**（`schemas.py:17-49`）：现在先做 PIL 解码，再比对摘要，摘要不对的请求要多跑一次 PIL。错误码和文案没有变，开销可以忽略，只作记录。
4. **测试覆盖缺口**：`test_refused_enqueue_persists_nothing` 只检查了行数；锁模式测试没有覆盖「同一用户在不同路径交错」的场景。这两项分别对应 P1-1 和 P1-2 的回归测试。
5. **报告措辞**：执行报告附录「锁顺序（未变）」「Worker 拿到 control 之后不会再锁 user」需要随 P1-2 一起更正。

#### 误报与已排除项（留痕）

本人逐项核对后，确认以下风险不成立：

- **SHARE 路径写控制行或升级成 UPDATE**：`claim`、`check_dispatch`、`heartbeat` 只写请求行（fence、租约），不调用 `cancel_row`/`account`；`require_binding` 只读。`test_control_row_untouched_by_share_gates` 和本人的语句审读结论一致。
- **stop 与 claim/dispatch 并发**：SHARE 和写者的 `FOR UPDATE` / `NO KEY UPDATE` 互斥，stop 要么先提交，要么等读者结束，可线性化。claim 拿到租约后，dispatch 在 UPDATE 下复核开关、绑定、策略、并发和名额。压测期间 stop/resume 每 80 ms 切换一次，`multi_attempt` 为 0。
- **取消与派发并发、租约接管、epoch 变化、策略过期**：dispatch、finish、cancel 仍然使用 UPDATE，fence 和 owned 复核不变。新增用例和本人压测结果一致：没有重复 attempt，`reserved_amount` 等于 held 加 unknown 的预留合计。
- **预算和名额的原子消费**：`send_limits.consume` 的条件 UPDATE、预算行 `FOR UPDATE` 和账本写入的位置都没有动，仍在派发和提交的同一事务内、发生在任何网络 I/O 之前。
- **提前插入的行被误计**：插入前已算好 `recent`；`send_limits.available` 只统计带真实预留的 accepted/queued 请求，本行此时还没有预留；未提交的行对 Worker、`work_flags` 和回收都不可见；所有拒绝都会整体回滚（已实测）。
- **锁外预读的 payload 过期或被替换**：`ai_payloads` 只在 `enqueue` 插入（`queue.py:197`），全仓 `app/`、`ops/`、`migrations/` 都没有 UPDATE body 的代码，只有删除；AAD 绑定了 `request_id`；锁内复查行是否存在和 `expires_at`；kind 不一致时回退到锁内解封。
- **幂等摘要、信封和 AAD 兼容性**：摘要公式（`queue.py:144-146`）和 `content_vault.py` 都没有改；`test_envelope_format_aad_and_historical_rows` 用独立实现的旧版密文派发，结果正确。
- **图片元数据跨越信任边界**：入口 `Photo` 仍然校验客户端摘要；Provider 复验仍然做严格 base64、JPEG、最长边 ≤ 1280、PIL verify 和 6 MiB 上限，只删掉了「自己算、自己比」的那次哈希；错误信息里不带输入内容。
- **Worker 崩溃后重复发送**：attempt 唯一约束和 `attempt_no=1` 没变，租约过期后转为 uncertain，不会重试（`test_expired_lease_after_dispatch_is_never_resent` 通过）。
- **第二批 Worker 优化**：`worker.py`、`recover_and_clean`、`recover_leases`、`work_flags` 都没有改动，`test_worker_polling.py` 全部通过，perf 中 claim 仍是 5 条 SQL。
- **日志、异常和夹具泄露**：新增测试只用合成图片和测试密钥，证据文件里没有长 base64，也没有 Key 形态的字符串。

### 3. 并发反例与压测摘要

| 探针 | 基线 | 本轮 | 本轮 + P1-2 一行修复 |
|---|---|---|---|
| 混合压测 25 s（6 用户持续提交 + 4 Worker + 取消 + stop/resume + 回收）死锁次数 | 51 | 47 | **0** |
| 只压 Worker 和写者、不并发 enqueue（预提交 150 个，30 s）：死锁 / 多次 attempt / 预算不一致 | — | 0 / 0 / 0 | — |
| 同一用户 cancel 与 enqueue 交错（确定性） | 死锁 | 死锁 | 无 |
| 同一用户 finish 与 enqueue 交错（确定性） | 死锁 | 死锁 | 无 |
| 大图封装期间同一用户的 finish | 正常 settled | **finish 成为牺牲者 → unknown** | 正常 settled |

### 4. 性能复测（真实 PG + FakeProvider，单次，box 8 核）

本人用同一脚本、同一台机器各跑一次改造前和改造后，结果方向与实现者报告一致：

- 20 用户混合提交，1 Worker：
  - 提交吞吐 32.2 → 55.3 次/秒；端到端 15.9 → 21.0 任务/秒。
  - enqueue P50/P95 595/969 → 334/519 ms；enqueue 锁等待 P95 935 → 475 ms；enqueue 锁持有 P50 27.2 → 6.7 ms。
- 2 Worker：提交吞吐 31.5 → 61.0 次/秒。
- 接近上限的图片串行：enqueue 锁持有 P50 185 → 15 ms；dispatch 锁持有 P50 76 → 5 ms；enqueue P50 199 → 196 ms，基本持平。
- 峰值内存：23.2 / 34.1 MiB，没有变化。

注意：这些收益中，enqueue 部分有一部分来自把 INSERT 移到 control 锁之前，而 P1-1 和 P1-2 的修法 1 会把 INSERT 移回锁内。整改后需要重新测量，确认锁持有的收益主要来自封装移出（AES 是纯 CPU）还是来自 INSERT 移出。如果主要来自 INSERT，就改用修法 2（快速预检），保留现在的顺序。

### 5. 结论

| 问题 | 结论 |
|---|---|
| P0 | **0** |
| P1 | **2**：P1-1 被拒绝的 enqueue 写入大对象（本轮引入）；P1-2 外键隐式锁 users 导致死锁，可能丢失已付费结果（既有，本轮放大） |
| 是否达到 T0 合入标准 | **否**。按 `CODE_REVIEW.md` 第 2 节的门槛，P1 必须为 0 |
| SHARE 闸门、预算和名额原子性、幂等和加密兼容、Provider 复验、第二批 Worker | 审查通过，没有发现问题 |
| 整改后复验 | 由本审查者做定向复验：P1-1 用 WAL 和语句探针，P1-2 用三个确定性复现加混合压测，然后再跑一次 PG 全量测试 |
| 未覆盖的风险 | 1) 多 Worker 下 SHARE 饿死写者，没有做长时间压测；2) 基准是单进程多线程，受 GIL 影响，没有在香港同规格机器上复测；3) 没有覆盖真实 DeepSeek 时延下 finish 与 enqueue 的交错频率，只用 Mock 和人为延时证明了机理；4) 非 account 模式的 `main.access`（只锁请求行、不锁 control）是开发模式路径，本次没有展开 |

审查者没有修改 Mac 工作区的任何源码，没有 commit、push 或部署，没有连接生产环境，没有发起真实请求，也没有输出任何 Key。所有探针和修复验证都只在 box 副本和隔离 PG 上进行（`/workspace/qsj3-t0`、`/workspace/qsj3-base`、`/workspace/qsj3-fix`、`/workspace/t0probe`）。

---

### 6. 定向复验（2026-11-20，Europe/London 约 08:30）

**结论先行：P1-1、P1-2 都已关闭；P2-1、P3-1 已关闭；本轮整改没有引入新的 P0/P1。现在 P0 = 0，P1 = 0，按 `CODE_REVIEW.md` 达到 T0 合入标准。** 合入标准不等于上线批准，部署仍需用户另行授权。

#### 6.1 复验快照

| 项 | 值 |
|---|---|
| Mac 文件 sha256 | `queue.py` b440ddf03b0631e2…、`auth.py` 91e69089e4841a09…、`test_s1_s6_queue.py` f855a095385db0d6…、`perf_s1_s6.py` 1394b721f44ff50c…，与实现者提供的值和 box 镜像 `/workspace/qsj3` 逐一一致 |
| 树哈希 | `backend/app`+`migrations` 汇总 `31bfcb2a…`、`backend/tests` 汇总 `f758f585…`，Mac 与镜像一致 |
| 整改 diff | `git -C /workspace/qsj3 diff ec31518`（`ec31518` 的 `queue.py` 哈希为 `ef74fc4c…`，就是第一轮审查的快照）。审查改动的文件是 `auth.py` +8/−2、`queue.py` +219 行级改动、测试 +485/−4、perf 脚本；其余是证据和报告文件 |
| 测试删改 | 测试文件删掉的 4 行只是 import 调整，以及 `prepare_dispatch` 的 monkeypatch 签名随参数变化而改，没有削弱任何断言 |
| 运行位置 | box 自建副本 `/workspace/qsj3-r2`，独立库 `qingshi_t0r2`；第一轮的副本 `/workspace/qsj3-t0` 用作对照 |

#### 6.2 逐条复验

**P1-1 被拒绝的 enqueue 写入大对象：已关闭**

- 源码：`Queue._admit(locked=False)` 用普通读，按与锁内复核完全相同的函数和错误顺序做预检。锁内复核仍走 `control(enabled=True)`，预算用 `FOR UPDATE` 加 `populate_existing` 重新读取，`control()` 也加了 `populate_existing`，所以预检读进 identity map 的旧对象不会被锁内复核沿用。价格行用 `db.get` 读取，可能命中缓存；但 `provider_prices` 有迁移 0005 的不可变触发器，缓存不会过期。
- WAL 探针（与第一轮同一个探针，0.9 MB 图片，每种 10 次）：

| 场景 | 第一轮整改前 | 整改后 |
|---|---|---|
| 停止派发 | 64.5 ms / 1,541,620 B | 25.4 ms / **67 B** |
| 限流 | 61.9 ms / 1,663,988 B | 22.6 ms / **54 B** |

  基线分别是 22.2 ms / 76 B 和 22.7 ms / 122 B，整改后与基线持平。
- 语句探针（新加，`test_probe_refused_statements`，1 MB 图片）：停止派发、限流、预算不足三种拒绝，都是 0 条 `INSERT INTO ai_*`，WAL 0 B，也没有取 control 锁。
- perf 脚本的 refused 段：限流和停止派发两种拒绝，在 1 MB 和接近上限两档图片下 WAL 都是 0 B；接受的请求每次 1.49 MB 和 6.94 MB，属于正常写入。
- 剩余窗口：预检通过、拿到锁之前状态恰好变化的竞态，仍会写一次再回滚。这是有界的竞态，不能靠反复请求放大，不再构成缺陷。

**P1-2 外键隐式锁 users 导致死锁：已关闭**

- 源码：enqueue（`queue.py` 的 `enqueue`）和删号 `auth.py remove()` 对用户行都改为 `FOR NO KEY UPDATE`。
- 三个确定性复现，以前在基线和第一轮都会死锁，现在全部通过：

| 用例 | 结果 |
|---|---|
| 同一用户 cancel 与 enqueue 交错 | cancel 200，enqueue 202 |
| 同一用户 finish 与 enqueue 交错 | finish True，enqueue 202 |
| 大图封装期间同一用户的 finish | finish True，`succeeded/sent`，回收后预留仍为 `settled` |

- 混合压测：

| 压测 | 结果 |
|---|---|
| 30 s，6 用户持续提交 + 4 Worker + 取消 + stop/resume + 回收 | 死锁 **0**（第一轮 47、基线 51），多次 attempt 0，预算不一致 0，没有残留 `accepted` |
| 预提交 150 个，只压 Worker 和写者 | 死锁 0，不变量全部成立，成功 44 个 |
| 同一用户 2 个提交线程 + 1 个 Worker，不加任何人为延时，30 s | enqueue 成功 415 次，Worker 完成 393 次，双方死锁都是 0（整改前这个场景里 Worker 被选为牺牲者后会卡住） |

**auth.py `remove()` 改用 key_share：判断正确，接受**

- 必要性：在第一轮代码上复现了「删号与 finish 交错」。finish 持有 control，外键复检要锁 users，而 remove 持有 users 的 `FOR UPDATE`，又在 `delete_user_content` 里请求 control，结果**删号请求成为死锁牺牲者，返回 503**。整改后同一用例中 finish 返回 True、删号返回 202，请求最终是 `succeeded/settled`。
- 是否只改非键列：`remove()` 在这把锁下只改 `users.status` 和 `delete_after`。`users` 上只有主键 `id` 和 `email` 两个唯一约束（迁移 0002 和 `db.py`），没有其他唯一索引，所以这次 UPDATE 不会升级到键级锁。真正修改 `email` 的是 `purge()`，它仍然使用 `FOR UPDATE`。
- 互斥性：`FOR NO KEY UPDATE` 与它自己、与 `FOR UPDATE` 都冲突。
  - 删号与 enqueue 仍然互斥。探针 `test_probe_delete_vs_finish_and_enqueue_exclusion` 在测试事务里以 enqueue 的锁模式持有用户行，删号请求会一直阻塞到该事务提交，之后返回 202。
  - 删号与登录、刷新、改密码、重置、`purge`、运维脚本（都使用 `FOR UPDATE`）仍然互斥。
  - 同一用户的 enqueue 仍然串行：实现者的 `test_pg_same_user_enqueues_still_serialized` 在全量测试中通过；本审查新增的「预算恰好够 k 次」并发探针也只放行 k 次（见 6.3）。

**P2-1 dispatch 无条件预读解密：已关闭**

`prepare_dispatch(request_id, fence, worker_id)` 在一条不加锁的查询里加了三个条件：派发开关开启、请求是 `queued`、fence 和租约都属于自己，任何一项不满足就不解密。预读结果仍然只用来提供明文，所有闸门照旧在锁内复核。预读读到开关关闭、而拿锁时开关已经打开的情况，会回退到锁内解密，结果正确。

**P3**

| 编号 | 处理 |
|---|---|
| P3-1 | 已关闭：`control()` 先调用 `db.connection()`，事务已真正开始，再取 `get_transaction()` |
| P3-2、P3-3 | 已在文档中说明，可以接受 |
| P3-4 | 已关闭：测试缺口已补成正式用例，包括 WAL 与语句两种拒绝路径断言、三个确定性复现、删号 vs finish、同一用户串行 |
| P3-5 | 已关闭：文件头锁顺序的注释已按实际行为改写 |

#### 6.3 新发现检查

- **预检会不会错拒合法请求**：预检和锁内复核调用的是同一个 `_admit`，错误顺序一致。预检在 READ COMMITTED 下读到的是一份真实存在过的已提交状态。在没有释放发生的情况下，预算已占用量只增不减，所以预检不可能拒绝一个锁内会接受的请求。只有在两次读取之间恰好发生释放时才会出现「早一点到达就被拒」，这与原来按到达顺序的语义等价。并发探针 `test_probe_budget_exact_k_concurrent`：20 个用户同时提交，全站预算恰好够 7 次，结果**只接受 7 次，其余都是 429**，既没有多放，也没有少放。
- **预检和锁内复核的差异**：
  - 预检会读 control、绑定、策略、名额、价格、限流和预算，但只能拒绝，不会放行。
  - 真实模式下，预检里的 `ensure_user_account` 和 Mock 的 `synthetic_user_budget` 会在拿 control 之前插入当天的用户预算行。这一步发生在用户行锁内，同一用户串行。新行提交前别人看不到，只有同一用户才可能与它发生唯一约束冲突，而同一用户已经被串行化。预检拒绝时这行会随事务回滚；预检通过时，锁内复核会命中 identity map 里的同一行，再用 `FOR UPDATE`/`populate_existing` 读取余额。不构成竞态（P3 记录：以后若取消用户行锁，这一点需要重新评估）。
- **key_share 是否仍保证同一用户串行**：保证，理由见 6.2。
- **SHARE 闸门、名额和预算原子性、幂等、加密兼容、第二批 Worker**：这次整改都没有触及，第一轮的结论仍然成立。
- **新 P3（不阻断）**：预检让每次被接受的 enqueue 多跑 4 条 SQL（1 MB 串行场景 14 → 18 条）。这些都是很便宜的普通读，换来的是拒绝路径零写入，可以接受。

#### 6.4 本人执行的测试

| 命令（`/workspace/qsj3-r2/backend`） | 结果 |
|---|---|
| PG 全量 `python -m pytest -q`（`qingshi_t0r2`，不含审查者探针） | **339 passed** |
| SQLite 全量 | 313 passed，26 skipped（PG 专用） |
| `ruff check app tests migrations ops`，以及 `scripts/` | All checks passed |
| `git diff --check ec31518`、工作区 `git diff --check`、两个新增未跟踪文件的行尾空白 | 通过 |
| 证据 JSON、报告、测试：长 base64 和 Key 形态字符串扫描 | 未发现 |
| 审查者探针（WAL、语句、确定性复现、删号、预算 k、混合压测、同一用户自然交错） | 全部通过，数据见上 |
| perf 脚本复测（单次，与第一轮同机） | 收益保住了：20 用户提交吞吐 32.2 → 58.4 次/秒（第一轮 55.3），端到端 15.9 → 20.9 任务/秒；enqueue P50 595 → 322 ms；接近上限的大图 enqueue 锁持有 185 → 16 ms，dispatch 锁持有 76 → 5.7 ms；峰值内存没有变化 |
| 真实 DeepSeek 请求 | **0**（conftest 拦截除 5432 以外的所有 socket，只用 FakeProvider） |

#### 6.5 最终结论

| 项 | 结论 |
|---|---|
| P0 | 0 |
| P1 | 0（P1-1、P1-2 已关闭） |
| P2 | 0（P2-1 已关闭） |
| 未关闭的 P3 | 预检多出 4 条 SQL；预检提前插入当天预算行依赖用户行锁。两条都只作记录，不阻断 |
| 是否达到 T0 合入标准 | **是**。P0/P1 都为 0，机器门禁全绿，独立复验完成 |
| 未覆盖的风险 | 与第一轮相同：1) 多 Worker 下 SHARE 可能饿死写者；2) 基准受 GIL 影响，没有在香港同规格机器上复测；3) 只用 Mock 和人为延时验证了机理，没有在真实 DeepSeek 时延下实测；4) 非 account 模式的开发路径没有展开 |

本次复验中审查者没有修改 Mac 上的任何源码，只在本报告末尾追加了这一节；没有 commit、push 或部署，没有连接生产环境，没有发起真实请求，也没有输出任何 Key。


---

<a id="report-第六批-c1-c12-react渲染与ui响应结果"></a>
## 轻食记第六批 C1 和 C12 React 渲染与 UI 响应结果

2026-11-20 · 工作区基线 `f31e459` · App 源码版本 0.3.30。 `性能审计与代码审查整合报告`（原链接失效：`../../轻食记_性能审计与代码审查整合报告_2026-11-20.md`）

**真机最明确的改善出现在局部状态更新期间。** 首页无关根更新的单次 React 渲染 P50/P95 从 **84.78/87.75 ms** 降到 **24.93/29.18 ms**，记录页 120 条负载从 **537.85/861.11 ms** 降到 **15.90/618.88 ms**。打开详情到数据提交的 P95 从 **283.52 ms** 降到 **211.01 ms**。120 条记录首次打开和从详情返回仍需挂载列表，P95 未改善。

### 瓶颈与改动

- 完整快照刷新会重建日期数组和 Key 展示状态，即使值相同也会让根重新提交。快照现按值保留未变化的引用，实际的统计日、日期下限、Key 状态和营养变化依然发布。 [useLocalSnapshot.ts](../../health-ai-app/src/app/useLocalSnapshot.ts)
- 首页、饮食记录、食谱栈过去会收到重新创建的回调或会话对象。为这三个页面建立浅比较边界，并稳定它们所需的导航、刷新和会话引用。记录页把当前小时作为边界输入，且在自身筛选更新时读当前时钟，保留「晚餐／下一餐」与历史日小结。 [App.tsx](../../health-ai-app/App.tsx) · [AppRouter.tsx](../../health-ai-app/src/app/screens/AppRouter.tsx) · [RecordsScreen.tsx](../../health-ai-app/src/features/records/RecordsScreen.tsx) · [useRecipeSession.ts](../../health-ai-app/src/features/recipes/useRecipeSession.ts)
- 首页和详情的辅助营养数字直接显示新值。主数字保留 600 ms 动画与系统减少动态效果行为。静态背景渐变跳过父层重复渲染，仍为每个挂载实例保留独立 SVG ID。 [Texture.tsx](../../health-ai-app/src/ui/qingshi/Texture.tsx) · [MoonlightHome.tsx](../../health-ai-app/src/features/dashboard/MoonlightHome.tsx) · [MealResultScreen.tsx](../../health-ai-app/src/features/meals/MealResultScreen.tsx)

### Android 真机对照

Android 15，23013RK75C。用原生 0.2.1 开发宿主加载当前工作区的 0.3.30 JS。正式对照使用托管版界面分支、合成已登录账号、隔离 SQLite 和进程内识别与食谱响应。基线和候选均用相同的 960 条合成餐食、单日 120 条记录和静态占位封面。每版 120 个 Profiler 场景窗口。重复 12 次的场景剔除头两轮，保留 10 个窗口。识别和食谱专项各 3 个窗口。早期自带 API Key 分支的诊断样本排除在正式对照之外。

P50/P95 以最近秩计算。Profiler 的 `actualDuration` 表示为该次提交执行的 React 渲染工作，`commitTime - startTime` 表示从 React 开始渲染到提交标记的区间。原生 commit 阶段的独占耗时未测。JS 长间隔用 10 ms 定时器观测，回调间隔超过 50 ms 计一次。开发构建会放大绝对耗时，两版使用同一原生宿主。

| 场景 | 关键组件 render 次数 | 每次提交 React 渲染 P50/P95，ms | JS 最大额外等待 P50/P95，ms |
| --- | --- | --- | --- |
| 首页重复刷新 | 首页 65 → 0 | 3.34/96.90 → 1.66/6.31 | 108.06/129.17 → 27.35/39.45 |
| 首页无关根更新 | 首页 40 → 0 | 84.78/87.75 → 24.93/29.18 | 95.92/98.11 → 21.20/24.33 |
| 120 条记录页无关根更新窗口 | 记录页 31 → 13 | 537.85/861.11 → 15.90/618.88 | 941.81/978.41 → 758.44/825.41 |
| 打开餐食详情 | 详情 45 → 40，`NumberText` 1713 → 596 | 2.38/5.94 → 1.37/8.31 | 87.24/404.42 → 94.23/105.10 |
| 返回首页，数字动画运行 | 首页 22 → 10，`NumberText` 1452 → 436 | 2.81/79.87 → 1.54/12.27 | 260.74/541.01 → 191.57/226.12 |
| 食谱页无关根更新 | 食谱页 12 → 0 | 111.68/124.19 → 20.19/28.19 | 123.32/124.06 → 21.15/26.57 |
| 模拟识别期间切到记录页 | 记录页 13 → 13 | 99.90/642.53 → 22.43/679.52 | 1177.94/1240.61 → 1073.31/1160.47 |

首页无关更新中，根组件仍提交 40 次，首页与静态渐变的重复 render 被拦截。该场景从 React 渲染开始到提交标记的 P50/P95 从 **87.34/90.25 ms** 降为 **25.52/29.88 ms**，超过 50 ms 的 JS 回调间隔从 **40 → 0**。记录页无关更新窗口包括上一次加载的尾部和真实数据发布，全屏 render 仍从 31 降到 13，长间隔从 **51 → 25**。首页各保留两段无导航干扰的短空闲窗口，均无首页 render。连续空闲跨 30 秒心跳的分位数未测。

| 脚本发起动作到目标数据提交 | P50/P95，ms |
| --- | --- |
| 首页切换统计日 | 255.74/277.23 → 246.54/271.88 |
| 打开 120 条记录 | 604.19/626.39 → 612.50/634.92 |
| 打开餐食详情 | 243.53/283.52 → 183.97/211.01 |
| 关闭详情回到记录 | 612.91/625.56 → 618.63/641.38 |
| 返回首页 | 150.15/205.64 → 150.48/162.93 |
| 打开食谱页面，首次路由提交 | 65.70/73.86 → 78.78/133.29 |
| 模拟识别时切记录页 | 1176.08/1193.81 → 1167.42/1219.11 |

脚本使用 App 的导航 reducer 变更路由，数据提交时点来自 React 标记。关闭详情场景以返回记录路由为终点，Android Back 键的独立响应分位数未测。
隔离库复查确认两版各 3 个模拟识别任务均进入 `completed`。

### 物理触摸、滚动与大字号

每版各做 6 次真实滑动。SurfaceFlinger 统计应用呈现帧，帧间隔超过 1.5 个刷新周期记为卡顿间隔。食谱滚动的帧率中位数 **119.3 → 119.4 FPS**，卡顿间隔占比 P50/P95 均为 **1.1%/2.4%**。120 条记录滚动的帧率中位数 **56.0 → 63.7 FPS**，卡顿间隔占比 **22.2%/57.1% → 16.4%/38.1%**，最长间隔 P95 **348.1 → 331.7 ms**。记录页滑动有所改善，多个样本仍有超过 200 ms 的停顿。

点击复测在应用至少 550 ms 无新呈现帧后开始，每版每场景 6 次。使用设备单调时钟记录 Android 触摸注入前的标记和首个应用呈现帧，包含注入开销。该指标反映首次视觉响应，页面数据就绪见上表。点击饮食标签 P50/P95 为 **122.68/1282.30 → 109.45/1268.93 ms**，尾部仍约 1.27 秒。点击餐食行打开详情为 **569.17/784.43 → 116.92/350.98 ms**。每组仅六次，P95 是该组最慢样本。

系统字号从 **1.0 调到 1.30**，两版首页均显示已加载的日期、热量、营养卡和底部入口。已对照真机截图并恢复 1.0。字号变更时延和 TalkBack 整段操作未测，组件级无障碍标签、历史日期与减少动态效果用例通过。

### 验证与保留项

- `cd health-ai-app && npm run verify` 通过。Node **832 通过、2 项既有跳过**，Jest **40 套件、391 个测试通过**。类型检查、Lint、架构、密钥扫描和生产包审计通过。新增测试覆盖无关根更新、真实快照发布、跨 18:00 的联网和局部筛选更新、历史日期、辅助数字和减少动态效果。已有拍照、相册、正常识别、重新识别、取消、重试及 04:00 日界测试继续通过。 [快照测试](../../health-ai-app/__tests__/ui/local-snapshot-stability.test.tsx) · [App 记录页测试](../../health-ai-app/__tests__/ui/records-injection.test.tsx) · [局部交互测试](../../health-ai-app/__tests__/ui/premium-ui.test.tsx) · [数字测试](../../health-ai-app/__tests__/ui/number-text.test.tsx)

  既有源码断言同步跟踪新的页面边界和回调入口，日期下限以真实快照回归验证。 [记录入口断言](../../health-ai-app/__tests__/ai-insights.test.ts) · [日期下限断言](../../health-ai-app/__tests__/date-floor.test.ts) · [首页导航断言](../../health-ai-app/__tests__/home-navigation.test.ts)
- 完成独立 T1 工程标准和需求审查。发现的记录小结时间滞后已修复，复验覆盖根更新及页内筛选两条路径。最终 **P0 = 0，P1 = 0**。冻结差异 SHA256 为 `eb32cbb156c5d134e6590ccb6d23c619f4527e592c3573e1738ddb1d2efac914`。两路 AI 审查和定向复验已完成，仓库规定的人工签核仍待完成。 [审查规程](../CODE_REVIEW.md)
- 保留第一批识别任务切片、前后台恢复、详情按任务通知重新读取、食谱 FlatList 的虚拟窗口，以及主题状态订阅的既有行为。根局部更新发生在主题 Provider 下，现有证据定位到页面 props 和 SVG 子树。保留主题 Context、`Surface`、`EnergyBar.onLayout`、健康档案动画及详情读取策略。120 条记录的首挂载仍是主要耗时，改用虚拟列表会涉及分组卡片、可变行高、大字号和多选焦点，保留现有结构。 [usePhotoCapture.ts](../../health-ai-app/src/app/usePhotoCapture.ts) · [useJobQueue.ts](../../health-ai-app/src/app/useJobQueue.ts) · [useMealDetail.ts](../../health-ai-app/src/app/useMealDetail.ts) · [主题 Context](../../health-ai-app/src/ui/moonlight/theme.tsx) · [Surface.tsx](../../health-ai-app/src/ui/moonlight/Surface.tsx)
- 仅操作本地隔离开发环境。识别使用进程内模拟，真机合成库、采样缓存和端口转发已清理。正式安装包和生产数据未被运行或改写。前五批改动保留，工作区未提交、推送或部署。

真机原始 Profiler 日志保存在本机临时目录 `/tmp/qingshi-c112-managed-base/run.json` 和 `/tmp/qingshi-c112-proof/run.json`。同目录及 `/tmp/qingshi-c112-manual-base` 中保留滚动帧和静止点击样本。Profiler 分位数可用 `python3 /tmp/c112-summary.py` 重算。


---

<a id="report-第六批-基线与合入依赖核对报告"></a>
## 轻食记第六批基线与合入依赖核对报告

核对日期：2026-11-21

核对基线：分支 `master`，HEAD `f31e459a73723b912c53fef50d26d34e6f4f661f`

### 1. 第六批实际修改范围

第六批报告记载其基线是上述 HEAD，开始时有 13 个已跟踪文件修改和 2 个未跟踪测试。对照 HEAD、第六批报告和第七批固定 v5 Exact 源码，13 个跟踪文件归属如下。

| 功能 | 第六批文件及实际改动 |
| --- | --- |
| 稳定页面边界 | `health-ai-app/App.tsx`、`health-ai-app/src/app/screens/AppRouter.tsx` 稳定导航、刷新和页面输入，给首页、记录页、食谱页建立浅比较边界。 |
| 快照引用稳定 | `health-ai-app/src/app/useLocalSnapshot.ts` 对日期数组及 Key 状态按值保留引用。没有值变化时避免发布新引用，实际数据变化仍正常发布。 |
| 营养数值与背景 | `health-ai-app/src/features/dashboard/MoonlightHome.tsx`、`health-ai-app/src/features/meals/MealResultScreen.tsx` 优化辅助营养数值更新；`health-ai-app/src/ui/qingshi/Texture.tsx` 避免静态背景因父层更新而重复渲染。 |
| 时钟和食谱会话 | `health-ai-app/src/features/records/RecordsScreen.tsx` 将小结使用的小时作为页面输入，并在局部筛选更新时读取当前小时。`health-ai-app/src/features/recipes/useRecipeSession.ts` 以 `useMemo` 稳定返回的 session 对象，支持第六批新增的食谱页 memo 边界。 |
| 现有断言与交互测试 | `health-ai-app/__tests__/ai-insights.test.ts`、`date-floor.test.ts`、`home-navigation.test.ts`、`ui/premium-ui.test.tsx`、`ui/records-injection.test.tsx` 更新源码锚点、状态发布及页面交互回归。 |
| 新增回归测试 | `health-ai-app/__tests__/ui/local-snapshot-stability.test.tsx` 覆盖重复刷新引用稳定和真实变化发布。`health-ai-app/__tests__/ui/number-text.test.tsx` 覆盖辅助数值即时更新及减少动态效果。 |
| 执行报告 | `docs/performance/第六批-C1-C12-React渲染与UI响应结果.md` 记录指标、范围、门禁、审查摘要和未测项。 |

没有发现第六批源码需要客户端或服务端数据库迁移。第六批报告记录保留前五批改动，未记录生产数据或生产配置变更。

### 2. 原始实现与当前文件核对

使用第七批 v5 Exact 清单所对应的冻结源码作为第六批原始交付快照。13 个跟踪文件中有 12 个与当前工作区逐字节一致。两份新增测试也与快照一致。唯一不同的是 `useRecipeSession.ts`，当前内容增加了第九批的食谱操作恢复代码。将该增量剥离后，此文件中的第六批实现与 v5 Exact 快照一致。

这说明当前第六批文件归属清楚，唯一共享路径是 `useRecipeSession.ts`。该路径不应整体归入第六批或第九批，提交时需按差异块拆分。核对只读取固定快照和当前文件，没有覆盖当前文件，也没有应用历史补丁。

### 3. 独立审查、人工签核与测试报告完整性

第六批执行报告称已完成 T1 工程标准与需求审查、两路独立 AI 审查及定向复验，报告结论为 P0、P1 均为零，并记录冻结差异 SHA-256 `eb32cbb156c5d134e6590ccb6d23c619f4527e592c3573e1738ddb1d2efac914`。目前仓库内能找到的是执行报告中的审查摘要，没有找到单独的第六批审查报告或完整逐行审查记录。因此能确认报告记录了审查结论，无法仅凭当前仓库独立复核审查全过程。

人工签核状态明确为待完成。第六批报告写明项目要求的人工签核尚未完成。仓库[审查规程](../CODE_REVIEW.md#54-ai-辅助审查的边界)也要求 AI 结论由人核对到具体源码行。**本报告不补签，也不宣布第六批通过。**

第六批执行报告及两份新增测试均存在。报告记录客户端全量门禁通过，Node 832 项通过、2 项跳过，Jest 40 套件、391 项通过，类型检查、Lint、架构审计、密钥扫描和生产 Bundle 审计通过。本轮没有重跑这些测试。报告提到的 Profiler 原始数据位于三个本地临时目录，当前这些路径不存在于工作区。本仓库未找到对应完整运行日志，性能数值和自动化结果目前以执行报告摘要为准。故源码测试和交付报告齐备，原始性能证据及审查底稿的仓库内归档不完整。

### 4. 与第七批的关系

第七批源码与第六批的 13 个跟踪文件没有直接重叠。第七批重点改动启动恢复、清除恢复和照片文件枚举，沿用第六批所在工作区作为基线。第七批报告明确记载它在包含前六批工作区改动的源码上执行；其 v5 Exact 冻结源码及实机验收也包含上表列出的第六批实现。

因此两批没有必须先合并的源码接口依赖，但第七批的性能和验收证据绑定了第六批基线。若在第七批之前省略第六批，交付源码组合将不再对应其验收快照，须重新核对该差异。

### 5. 与第八、九批的关系

第六批与第八批没有共享源码路径。第八批只新增后端 Alembic 迁移、ORM 索引声明及其迁移回归，客户端 C3/C4 维持既有实现。两批没有直接代码依赖。

第六批与第九批唯一共享的源码路径是 `health-ai-app/src/features/recipes/useRecipeSession.ts`。其余第六批文件没有进入第九批源码清单。第六批同批测试文件也与第九批新增或修改的测试文件分别归属。

#### `useRecipeSession.ts` 的两批差异

| 归属 | 代码内容 |
| --- | --- |
| **第六批原始实现** | 原有食谱会话单次只处理一个请求，按 `run` 序号丢弃关闭面板或后续操作到达的旧结果。第六批将原来直接返回的 session 对象改成 `useMemo`，用稳定的回调和状态依赖维持引用稳定。App 通过 `AppRouter` 将 session 传给使用 `memo` 的 `RecipeStack`，稳定引用避免无关根更新重新渲染该页面。 |
| **第九批新增实现** | S13 需要多个已排队食谱操作在服务器处理期间各自恢复。新增按操作 ID 保存的恢复记录及取消控制器、按消息序号整理的历史、恢复通知占位与原位替换，并让 UI 可停止指定操作。旧的单一 `run` 作废逻辑改为区分初次请求和每项恢复，防止发起新问题时取消旧操作的结果查询。 |
| **共同集成点** | 第九批向第六批已有的 memoized session 返回对象加入 `cancelRecovery` 并更新依赖。对应的 `RecipeAssistantDock.tsx` 与第九批食谱恢复回归测试消费该能力。 |

第九批恢复行为的主体在 `recipeAssistant.ts` 提供恢复闭包及操作 ID，在 `useRecipeSession.ts` 按 ID 管理会话生命周期和消息，在 `RecipeAssistantDock.tsx` 提供指定操作的取消入口。第六批的 memoized session 边界是现有的 UI 集成上下文，第九批扩展其返回字段。第九批不能覆盖整份文件而丢弃第六批的 `useMemo` 返回和依赖列表。

**可以拆为两个顺序提交。** 第一笔保留第六批的稳定 session 返回和其余第六批文件、测试及报告。第二笔从该状态加入第九批的恢复状态机、`cancelRecovery` 返回字段、食谱 UI 入口及其回归。共享文件须以差异块区分，不能把当前整份文件按一个批次归属。当前报告只作出判断，没有改动索引或工作区文件。

### 6. 第六批独立 Commit 建议

建议第六批单独 Commit，并排在第七批之前。建议边界是上表 13 个跟踪文件的第六批差异、2 个新增测试和第六批执行报告。对共享的 `useRecipeSession.ts`，第六批 Commit 仅包含稳定 session 引用的实现。其余恢复及消息管理差异留给第九批。

第六批作为独立 Commit 在技术上可行。**正式提交前置条件仍未满足**，因为人工签核缺失，仓库也未保存独立审查底稿和原始性能运行日志。应先由负责人确认第六批审查及签核状态，并决定现有性能证据摘要是否满足归档要求。

### 7. 尚未解决的阻断项

1. **人工逐行签核待完成。** 这是当前第六批正式合入的明确阻断项。
2. **独立审查记录仅有执行报告摘要。** 完整审查底稿未在工作区找到，不能从摘要独立确认每条源码核对过程。
3. **原始 Profiler 数据未归档到工作区。** 当前可用报告中的统计及验证摘要，引用的本地临时数据目录已经不存在。
4. **`useRecipeSession.ts` 需要分批 staged。** 若整体作为第六批或第九批提交，会误带另一批代码。

第六批报告另记有 120 条记录页首次打开及返回仍需挂载列表、极端场景和部分触摸尾延迟未改善等性能观察。这些是已披露的性能限制，不是本次发现的新缺陷，也不替代负责人签核。

### 8. 建议合入顺序

1. 负责人完成第六批源码核对与人工签核，并确认原始性能数据的归档要求。
2. 单独提交第六批，先固定后续验收所依据的 UI 基线。
3. 提交第七批 C6/C7。其 v5 Exact 证据绑定了包含第六批的源码状态。
4. 提交第八批 C3/C4/S8。代码提交不授权生产迁移，迁移仍需单独批准。
5. 提交第九批 S4/S10/S11/S12/S13。第九批的 S13 共享文件按第六批之后的增量提交。

当前 Git 状态为 `master`、HEAD `f31e459a73723b912c53fef50d26d34e6f4f661f`，39 个跟踪文件修改，暂存区为空。工作区有 161,537 个非忽略未跟踪文件，其中包含各批报告、性能证据及大体量 v5 Exact 文件。三个 stash 状态如下，均保留原位。

| Ref | 对象 ID | 来源 |
| --- | --- | --- |
| `stash@{0}` | `6981ecde95ae78b5e4df07d39cf797c27fa0de58` | `codex/dependency-audit-2026-11-13` |
| `stash@{1}` | `f3c8f91eccdb9fdc0e8aa548a4587d925f36fe36` | `round4/wave1` |
| `stash@{2}` | `6f821da1c13d63c7fd60e45e5ea9d804df9746a0` | `ui/orea-redesign` |

本轮未暂存、提交、推送、创建 PR、部署、切换分支或变更 stash。第七至九批源码、测试、报告和性能证据保留。等待负责人确认第六批审查及签核安排。


---

<a id="report-第七批-c6-c7-执行报告"></a>
## 第七批 · C6 / C7 启动与后台维护

**当前结论（2026-11-21）：固定v5 Exact源码归档与清单已逐项核验，独立perftest APK及四档绝对性能、最终数据库/照片与自动化结果见本报告后续章节。最后两个首页/时钟现象经实际时间字段和源码规则复核，均由原合成夹具的时间设计造成；校正后的独立历史日/当前日夹具均显示早餐320、午餐310、晚餐300、合计930、加餐未记录，且无设备时间回拨提示。本轮未修改业务源码；原大档数据库及WAL/SHM哈希、44,000张照片数量保持不变。建议进入人工签核，不代表整批已关闭。原独立T0仍只覆盖固定源码安全/恢复审查范围。文中“v5无APK/无最终测量”等结论是2026-11-20历史预检状态，已由当前最终验收记录更新。**

### 1. 基线与构建来源

- 权威工作区 `/Users/initial512/Desktop/AI健康APP`；`master`，HEAD `f31e459a73723b912c53fef50d26d34e6f4f661f`，本轮不变。
- 开始时已有 13 个已跟踪文件修改，以及第六批报告、两个 UI 测试未跟踪。写回前核对 848 个原文件 SHA256 全部一致；只写本轮显式路径，v3阶段843个、v4阶段842个非本轮原文件逐一复核未变。原 stash 未改动，前六批改动完整保留。
- 使用当前 Mac 工作区（包含前六批未提交修改）的**服务端托管 UI**，保留 `App → AccountBoundary → DatasetRegistry → 账户独立数据库 → useAppBoot`，不是旧 APK。正式 App 和 gatewaytest 未安装、覆盖或清数据。
- 起初新 perf applicationId 没有匹配 `isManagedGatewayBuild`，且未带托管标志，误走了当前源码保留的 BYOK 分支，出现旧 UI。该版全部 smoke/测量数据作废。用户纠正后，重新构建托管离线版本，从空数据开始重测全部前后基线；下表不混入作废数据。
- 离线仅在临时 staging 注入：托管 UI 身份映射、现有 `SyntheticAccountBackend` 合成账号、固定测试数据集；`isOnline=false`，全局 `fetch` 拒绝所有请求，原生 perf 包的模型 transport 仍为 blocked。`https://offline.invalid` 仅供本地 HTTPS 配置校验，未连接它或香港服务器。生产认证、Key、预算、派发代码与开关均未改。
- 真机实际 `getprop`：`23013RK75C`，Android 15 / API 35，序列号 `9bf4704`，始终 `ADB_LIBUSB=0`。与任务中口述机型不同，以实机为准。Node `v24.22.1`，本地 JDK `21.0.13` / Gradle `9.4.1` / 当前 Expo SDK 58。本地 Gradle 构建，无 EAS 云构建。
- 新独立包仅 `com.aihealth.mvp.perftest`，显示名「轻食记·性能测试」，沿用隔离测试构建签名方式。安装过初始作废版、修正托管基线版、最终优化版；异步逐文件回退试验版也安装并测过 fresh22 / 400餐部分样本，但维护耗时回退，未入最终对比；另一个中间 APK 只构建未安装。均使用 `adb install -r`。只有此新 perf 包清过合成数据。

### 2. 当前调用顺序与实际瓶颈

```text
托管 AccountBoundary：registry 初始化 → 本地会话恢复 → 选中账号数据集 → 打开 SQLite + 既有迁移
  → useAppBoot/createAppDeps
  → resumeDataClear（中断的用户清除操作，首屏前必须完成）
  → recoverOnStartup（中断任务恢复 + 镜像状态修复）
  → prepareStartupState
      → acceptAllPendingAppends（旧待确认新增食物合并）
      → 档案/餐食数量/托管资格准备 → 首屏路由
  → ready/页面骨架 → 首页一致性快照 → 可交互
  └→ 既有首屏后维护：重拍恢复 → 已删除说明/任务文本清理 → 7日残留回收 → 孤儿扫描
  └→ Android 受控临时照片恢复
```

| 分类 | 保留的工作与理由 |
|---|---|
| 首屏所需 | 账号数据集绑定、打开/迁移、档案和路由准备、首页快照；不能串账号或展示错误营养 |
| 首屏前恢复 | `resumeDataClear`、中断任务恢复、在途餐食状态同步、旧 pending append 合并；均未延后 |
| 可延后维护 | 原本已延后的隐私历史修复、保留清理、孤儿枚举、Android 临时文件恢复；不再重复搬移前六批已分离的工作 |
| 仅升级修复 | 旧餐食状态全表镜像修复改为按 schema 版本一次；与标记同事务，不能代替每次的任务恢复 |

**确认的 C6**：`recoverOnStartup(..., sweepAllMeals=true)` 每次启动仍跑全餐食镜像 UPDATE，甚至没有过期 processing 时也开启写事务并执行四条无效恢复 UPDATE。pending append 仍从 completed 索引候选中找旧待确认记录；当前完成路径已自动合并，不是每次把所有食物都重写。

**确认的 C7**：维护虽然在 `setReady(true)` 后开始，但 `Directory.list()` 同步创建/验证每个 `File/Directory` 共享对象，在大量照片时仍阻塞真正的首屏帧和触摸响应。这是本轮最大瓶颈。隐私 UPDATE 已有非空/脏内容谓词，递归 CTE 只对待清内容重写，不能把它描述成每次重写所有 JSON。保留清理已有 7 日节流/50 餐批次，照片扫描已有写入互斥；均保留。

### 3. 本轮修改

业务源码八个路径（其中一处仅注释）：

- `health-ai-app/src/infrastructure/persistence/mealRepository.ts`：同 schema 的旧镜像全表修复只完成一次；每次仍查过期任务，保留原不确定送达/尝试次数语义。以后启动通过 state 索引查在途餐食、每 200 个 ID 定向同步；新纠正尚未领取时也不会留着旧状态。
- `health-ai-app/src/application/clearData.ts`：P1整改持久化scan-pending清除意图；枚举失败不删数据库、不标完成；恢复后补扫，DB删除与完整文件清单原子提交；完成前再次完整扫描，残留或访问错误均保持可恢复。
- `health-ai-app/src/application/keyAndMaintenance.ts`：更新启动修复说明，未改变调用顺序或隐私清理策略。
- `health-ai-app/src/infrastructure/photos/photoTree.ts`（新）：异步递归枚举，类型检查最多 32 并发，不按扩展名猜目录；包含 tmp、任意嵌套目录和异常后重试。
- `health-ai-app/src/infrastructure/photos/expoFileOps.ts`：当前 Android 优先一次只读原生批量枚举；旧 APK / iOS 使用 SDK 58 公开的 `expo-file-system/legacy` 异步有界回退。原生失败直接上抛，不扩大根目录或返回部分成功；URI 按段编码。
- `health-ai-app/modules/photo-temp/{index.ts,android/src/main/java/expo/modules/phototemp/PhotoTempModule.kt}`：在既有模块增加可选只读接口 `listPhotoFiles`，`Queues.DEFAULT` 后台执行；没有新增依赖、删除接口或权限。
- `health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoDirectory.kt`（新）：只允许私有根或与 DatasetRegistry 同契约的 `datasets/<id>`；完整递归且拒绝符号链接/祖先链接，异常不返回部分名单；不删除任何文件。

新增验证/复现文件：

- `health-ai-app/__tests__/clear-scan-recovery.test.ts`（v4阶段新增10项；v5追加9项故障/恢复回归，当前清除专项合跑26项见第9节）
- `health-ai-app/__tests__/startup-maintenance-c6c7.test.ts`（26 项）
- `health-ai-app/__tests__/ui/photo-tree-adapter.test.tsx`（6 项）
- `health-ai-app/modules/photo-temp/android/src/test/java/expo/modules/phototemp/PhotoDirectoryJvmTest.kt`（13 项）
- `health-ai-app/scripts/perf/c6c7-seed.ts`
- `health-ai-app/scripts/perf/c6c7-android/{apply-probe.mjs,build-perf-apk.sh,run-coldstarts.sh,analyze.mjs,perfProbe.ts.txt}`

**实验纠偏**：先试公开异步逐文件桥接，400餐孤儿枚举约576ms，反而慢于原451.72ms；尽管 JS 更流畅仍未接受为最终方案。现改既有原生模块后台一次批量，最终同口径重测见下表；试验原始日志保留，不混入最终统计。

**有意不做**：不加照片扫描跳过水位，不按目录 mtime 猜测完整性，不降低临时文件清理频率；不跳过每次隐私清理。pending append 不引入不可靠的 created_at/rowid 游标（旧在途任务可在原行完成，失败项还需重试），保留首屏前全候选查找；实际成本见表。曾评估合并两项隐私修复事务，但会改变一项失败后另一项仍能独立成功的恢复语义，因此未保留。没有重写启动调度器、状态库或存储架构。

### 4. 冷启动 P50 / P95（v3历史完整测量）

第4—6节原主表保留为v3历史证据，不冒充最终v4-exact APK实测；P1后已完成的v4扫描修复版本88次及最终额外测量边界见第9节。

**口径**：真机、release/Hermes JS、仅为 `run-as` 开启 debuggable，前后相同。每场景 22 次强停冷启动，前两次不计，20 个有效样本；P95 为 nearest-rank。空数据场景每次仅清新 perf 包，相当于应用数据首次初始化；合成账号自动进入托管首页，不测公网登录与首次注册表单交互。

起点为手机 `am start` 前系统时钟；终点为首页数据发布后两个 `requestAnimationFrame`，是可交互代理指标，不是仅 `am start -W TotalTime` 或页面骨架。单独保留 `ready`、首页发布、维护结束和 JS 线程 50ms 心跳超时，避免把“调用了 setReady”当成真正可交互。合成今日首页为 930 kcal。

| 场景 | 前 P50/P95 ms | 后 P50/P95 ms | P50/P95 减少 ms |
|---|---:|---:|---:|
| 空数据首次初始化 | 2,113.8/2,138.4 | 2,103.6/2,140.9 | 10.2/-2.5 |
| 400 餐 / 880 文件 | 2,396.5/2,428.5 | 2,109.9/2,171.2 | 286.6/257.3 |
| 4,000 餐 / 8,800 文件 | 6,109.5/6,165.2 | 2,153.8/2,211.3 | 3,955.7/3,953.9 |
| 20,000 餐 / 44,000 文件 | 2,314.7/21,540.8 | 2,203.1/2,333.2 | 111.6/19,207.6 |

**20,000 餐基线代理 P50 提前触发**：双帧有时赶在同步枚举前完成，之后仍冻结约19秒，所以不能只看 P50 的111.6ms差值。P95 从21,540.8ms降至2,333.2ms；最大 JS 心跳延误 P50/P95 从19,128.1/19,276.5ms降至259.3/273.9ms。4,000餐代理P50降低3,955.7ms（64.7%），P95降低3,953.9ms（64.1%）。空数据微小差异处于噪声，不宣称首次初始化显著变快。

以上均为实测，不使用线性推算。合成档位有 400 / 4,000 / 20,000 餐有效历史，另加 5% 删除墓碑；正式主图+缩略图 880 / 8,800 / 44,000 个，首次另有 6 个孤儿文件、2 个 tmp 文件。每档含两条过期 processing、两条 queued、两条旧 pending append，第一次启动恢复；稳态统计不含首轮恢复开销，恢复正确性另验。

### 5. 首屏前后 SQL 与扫描量（v3历史）

| 场景 | ready 前 SQL 前→后 P50/P95 | ready→双帧 SQL 前→后 | 双帧后 SQL 前→后 |
|---|---:|---:|---:|
| 空数据首次初始化 | 83/83 → 82/82 | 42/44 → 42/44 | 2/5 → 2/5 |
| 400 餐 / 880 文件 | 26/26 → 24/24 | 26/28 → 42/42 | 15/17 → 0/0 |
| 4,000 餐 / 8,800 文件 | 26/26 → 24/24 | 29/33 → 42/42 | 14/17 → 0/0 |
| 20,000 餐 / 44,000 文件 | 26/26 → 24/24 | 24/26 → 24/24 | 19/19 → 18/18 |

各相位没有调用的样本按0计（不是仅对出现该相位的样本取条件中位数）；相位百分位不能相加，SQL更快完成后可能移到双帧之前，不代表增加了维护SQL。

| 场景 | 迁移准备 ms 前→后 P50/P95 | 账号恢复后选择/打开/迁移 ms 前→后 | C6 恢复 ms 前→后 | 待处理扫描 ms 前→后 |
|---|---:|---:|---:|---:|
| 空数据首次初始化 | 95.7/131.0 → 95.3/134.0 | 142.0/174.2 → 139.2/176.8 | 13.8/18.3 → 15.2/19.1 | 4.9/5.7 → 1.8/2.1 |
| 400 餐 / 880 文件 | 5.8/6.5 → 5.7/7.3 | 16.4/18.1 → 15.3/19.9 | 13.9/16.1 → 11.9/13.9 | 2.2/2.6 → 2.2/2.4 |
| 4,000 餐 / 8,800 文件 | 5.6/6.6 → 5.7/7.0 | 15.5/19.4 → 15.9/17.8 | 21.5/23.2 → 12.2/14.9 | 5.1/5.7 → 5.6/7.7 |
| 20,000 餐 / 44,000 文件 | 5.7/6.2 → 5.9/7.5 | 16.1/19.8 → 15.9/22.4 | 52.1/56.5 → 12.4/13.3 | 14.2/18.0 → 14.3/15.7 |

迁移准备为 `dataset_open→dataset_migrated`（**不包含已完成的打开**）；组合区间包含选择/打开/迁移，没有独立打开时间探针，不能将其伪写成纯open耗时。

历史档稳态全表状态修复由每次1次改为0次，但仍有1次定向UPDATE（4餐）；旧实现每次4条无效恢复UPDATE改为0条。状态UPDATE耗时P50/P95：400餐2.90/3.20→2.56/2.87ms，4,000餐9.06/9.47→2.63/3.10ms，20,000餐40.05/42.37→2.57/2.90ms。逻辑全表餐食候选400/4,000/20,000→在途4餐；干净稳态均更新0行。pending逻辑append候选40/400/2,000，稳态实际返回0条，前后相同；首次各2条待确认均被合并。

20,000餐首次种子恢复不省全修复：恢复59.36→65.67ms，prepare88.13→91.52ms（各单次，非P50）；前后都恢复2条中断任务、合并2条pending，状态变化2行。新增标记不能掩盖首次修复成本。

SQL 数量来自实际驱动调用（含 BEGIN/COMMIT），按 `ready` 和双帧终点分段，非服务器 SQL；耗时为 JS 观测的驱动往返，包含排队/线程阻塞，不当成纯数据库 CPU 时间。全表状态修复在同 schema 首次仍保留；稳态改为在途餐食集合（本夹具 4 餐）。无在途任务时为 3 条只读检查，无写事务；大量在途任务按 200 ID 分批，测试覆盖 450 餐。

扫描量口径：实际返回行数、夹具候选集合和 EXPLAIN 访问路径；没有可用的 `sqlite3_stmt_scanstatus`，**不把候选行数当作精确 SQLite VM 访问次数**。pending append 的查询策略本轮未改，完成任务候选仍随历史增长；没有把可能失败的旧候选永久跳过。

### 6. 隐私清理与照片枚举（v3历史）

| 场景 | 孤儿完整枚举 ms 前→后 P50/P95 | ready→维护结束 ms 前→后 | 最大JS延误 ms 前→后 |
|---|---:|---:|---:|
| 空数据首次初始化 | 2.2/2.4 → 1.0/1.3 | 233.8/245.5 → 233.6/241.4 | 210.5/231.3 → 198.2/224.1 |
| 400 餐 / 880 文件 | 451.7/464.6 → 57.2/67.0 | 763.9/779.3 → 373.5/398.2 | 567.1/580.6 → 262.8/285.8 |
| 4,000 餐 / 8,800 文件 | 4,063.3/4,087.2 → 387.4/419.6 | 4,460.7/4,478.4 → 786.6/803.7 | 4,264.6/4,290.2 → 259.6/283.2 |
| 20,000 餐 / 44,000 文件 | 19,108.0/19,254.0 → 1,730.5/1,768.1 | 19,762.1/19,909.0 → 2,411.8/2,449.9 | 19,128.1/19,276.5 → 259.3/273.9 |

| 场景 | 已删除说明清理 ms 前→后 P50/P95 | 任务文本清理 ms 前→后 | SQL次数/更新行数（稳态） |
|---|---:|---:|---:|
| 空数据首次初始化 | 1.8/2.1 → 1.9/2.1 | 1.9/2.2 → 1.9/2.1 | 各1次/0行，前后不变 |
| 400 餐 / 880 文件 | 1.8/2.8 → 1.9/2.7 | 1.9/2.8 → 1.9/2.8 | 各1次/0行，前后不变 |
| 4,000 餐 / 8,800 文件 | 1.9/2.1 → 1.9/2.5 | 2.1/2.5 → 2.2/2.4 | 各1次/0行，前后不变 |
| 20,000 餐 / 44,000 文件 | 3.1/3.4 → 3.1/3.5 | 3.9/4.2 → 4.0/4.2 | 各1次/0行，前后不变 |

20,000餐初次脏库前后各清除50条已删说明、50条任务文本；首次完整扫描44,008文件，均成功删8个合成孤儿/tmp，稳态44,000引用文件完整。旧枚举P50 19,108.04ms→原生后台1,730.49ms（90.9%）；**仍不是O(1)**。

- 隐私修复每次启动仍执行两项原条件 UPDATE，干净库的更新行为 0；失败按原日志/下次启动恢复，无完成标记。
- 照片仍完整扫描相同范围、相同引用保护；只改变枚举实现，不改变删除决策。稳态每次 `FileOps.listAllPhotos` 1 次，Android 新接口也只有 1 次桥接。该夹具目录为 photos 与空 tmp 两层；原生源码固定每目录一次 `listFiles`（2 次），每项改为 errno 保真的 `Os.lstat` 类型校验，仅 ENOENT 跳过；不再用boolean exists/isDirectory判断缺失。Android API21即可运行，不提高minSdk24。稳定夹具源码级元数据调用N+5次（N个文件+tmp条目+4层根/祖先），不是内核实测计数。旧共享对象隐含 stat 与底层内核 syscall 没有计数接口，记为未测，不谎称“零 IO”。旧 APK/iOS 回退测试精确验证 N+2 次 info 及最多32并发；不把其计数冒充本次 Android 原生实测。
- 引用SQL实际返回440/4,400/22,000条主路径，前后相同，主图+缩略图引用保护范围不变。
- 首次恢复清除 8 个合成孤儿/tmp 文件，之后稳态不删除仍有引用的主图/缩略图。没有减少隐私清理范围，也没有把长期失败项丢掉。
- 该共享枚举接口也服务清空数据、历史存在性检查和备份；相应既有完整测试一并执行。

### 7. 完成标记与旧库方案

仅新增既有 `app_settings` 中的非敏感键 `startup_meal_status_repair_v1`，值是当前 `schema_migrations.MAX(version)`。无 DDL、无新增迁移、未改任何已发布迁移。

1. 老库无标记：首屏前执行原全表状态修复，并在同一事务中写标记；任何一步失败全部回滚，下次重试。
2. 同 schema：仍恢复 processing，并从 state 索引取得 queued/processing/retry_wait 的餐食定向修复；不依赖一次性标记跳过动态状态。
3. schema 变化：值不一致即重做全表修复。并发启动在事务内复核，避免重复完成同一版本修复。
4. 标记仅位于该账号自己的数据库；清空数据沿用原规则删除标记，重新启动再修复。不保存照片路径、说明、Key 或用户身份。
5. 隐私删除本身不使用此标记。失败清理/孤儿扫描仍下次重试。旧代码不认识此键时仍按原方式全表修复，不依赖其存在；不承诺降级运行新 schema。
6. schema 1/8/12/13 四档合成旧快照，按原迁移原地升级，核对餐食/任务/照片引用/营养值无丢失，已删除任务正文正确清除、`secure_delete=ON`，重复启动不重做全表状态修复，均通过。

#### P1清除恢复协议与兼容风险方案（无DDL迁移）

- 不新增schema或索引，不改已发布迁移、secure_delete、照片私有根/用户删除范围。新JSON仅保存清除意图，不含照片或健康正文；旧数组型pending和completed记录继续兼容，现有不重放删除/回滚/重复清除用例保持通过；四档旧schema升级仍按原迁移测试。
- 状态机：无意图→scan-pending（库未删）→数组manifest（库与清单同事务已提交）→复扫确认为空→completed。任一步失败不能跳过，进程在扫描中终止后仍可从已持久化意图恢复。
- 若存储权限/IO持续异常，清除保持pending并阻止编辑/首屏继续，必须修复存储后重试；不能为了可用性吞错当完成。额外完整复扫只用于用户清除完成/恢复，不给普通冷启动强加一遍枚举。
- **降级风险**：旧v3及更早程序不认识scan-pending对象，可能按坏清单处理；不支持带此pending状态直接降级。必须先在v4恢复并验证completed=1且照片目录为空，才允许降级测试；本轮不发布、不回滚安装旧包。v3为未发布隔离测试代码，不假称已修复任何外部已完成假清除记录。

### 8. 自动化与真机验收

- 权威 Mac 执行 `cd health-ai-app && npm run verify`：**Node 877 通过、2 跳过、0 失败；Jest 41 套件 / 397 项全部通过**。类型、eslint、架构审计、密钥扫描、生产 bundle 审计通过。
- 新增55项回归（Node36 + Jest6 + 原生13），其中P1增补Node10/原生6：版本化修复、失败原子回滚、20 并发启动、在途/网关任务、450 餐分批、标记与账号隔离/清空恢复、旧 schema 升级、异步枚举边界、缺失/异常/stat失败、特殊字符、嵌套 jpg 目录、32并发上界、共享引用和照片写入/扫描互斥。
- 原生 JVM `:ai-health-photo-temp:testDebugUnitTest`：21项全通过（照片目录13，既有临时存储8）；包括4097文件、重复只读、账号隔离、非法根目录、符号链接/祖先链接/循环、根不是目录。首次误选的 `testReleaseUnitTest` 在现有配置中不存在，改用已有 Debug 测试变体；release APK 本身本地构建通过。
- 既有全量测试覆盖 pending append 合并、取消/删除/重新识别、清理中断/重复执行、保留清理、备份、账户数据集、04:00 日界等。两个 C6 定向新增测试在本轮前实现上均失败；修复后通过。
- `git diff --check` 通过；原迁移 SHA256 `e571d59cc2e23576c963cb73333fbb2ab434c7a7260fcb5f35cdb0bd0600b282` 未变。
- 原v3真机证据（不冒称最终v4的权限故障/最终数据库复测）：首次数据初始化、既有数据库强停后冷启动均完成；最终独立包数据库 integrity_check=ok、foreign_key_check无错误，21,000餐含20,000有效餐；4条queued保留、processing=0、pending append=0、已删说明/任务敏感字段=0、标记13、引用照片44,000个完整。当前托管首页显示930kcal，早餐320/午餐310/晚餐300；实际点击日历打开“选择日期/2026年11月”已确认（不把这次点击当延时仪器测试）。
- 早期 box 镜像 verify 因归档 AppleDouble sidecar、遗漏 backend 合成 JPEG fixture 失败，属于镜像准备问题；清除 sidecar 并校验 fixture 与 Mac 同 SHA 后通过。最终以完整 Mac 结果为准，不将早期失败隐藏为一次通过。
- 真实 DeepSeek 请求 **0**；未连接香港生产、未改账本/额度/Key/认证/派发开关，未恢复真实派发。

### 9. 独立 T0 审查

#### 原独立审查者最终v5定向复核

**固定v5源码的独立T0复核通过：P0=0、P1=0；此前P2版本标注问题已关闭，无本次新增阻断项。** 审查对象为 `/workspace/qsj7-final-snapshot-v5/`；归档SHA256 `c872442e2bffab7840ac9fa7250e40b5aca8601134c5be72fe8d24dc6124d6d6`，清单SHA256 `b720785b1b1ca11e9693f85fc96f32271865a0649f37366df9f536cf29bbb2ca`，837个文件逐一核对一致；相对v4-exact仅clearData.ts和clear-scan-recovery.test.ts两路径改变，独立生成diff与交接哈希完全一致。

原“首次清理意图已提交但回执丢失后编辑解锁、恢复误删新餐食”的独立复现脚本不改断言重跑通过。新实现先设pending fence，再在维护锁内读取/持久化及确认结果；已提交或结果无法确认时保持禁止编辑，确认未提交时安全放行，恢复完成后释放，重复resume不删除恢复后新增餐食。原权限/隐私清理P1保持关闭；原生与引用/删除边界没有新增改动。

独立复跑：完整 `npm run verify` 通过，Node877通过/2跳过，Jest41套397通过，类型/lint/架构/扫描/生产bundle审计通过；原独立脚本11/11通过；另写提交前/后、旧completed/无旧进度、确认读取可用/不可用8组合及2项真实子进程重启，10/10通过。验证失败后新增记录要么被拒绝，要么在确认未提交时可新增且不会被后续resume删除；最终锁释放、恢复后新增与重复恢复均通过。未依赖作者自测代替判断。原生代码与前次已独立跑过JVM15项的版本哈希相同，本次未重跑Android/JVM原生套件，不冒称本轮Android故障实机验证。

**历史T0交接备注（更新截至2026-11-20）：**当时v3 APK及旧176份日志、第4—6节数值、v4的88份、v4-exact的64份部分采样及“v5无APK/无新增性能数据”分开记录，P2关闭。**当时T0结论仅针对固定源码的安全/恢复审查；尚无最终v5全档P50/P95，不得把旧版本指标替作v5实测，也不等同最终APK/发布或人工签核完成。** iOS/旧APK fallback真机、Android权限故障实机、真实触摸TTI/公网会话、极端图库内存及v5设备最终状态当时均未新增实测；当前补测情况见文末最终验收章节。scan-pending尚未完成时不支持降级的既有风险保留。

审查者只在box隔离副本增加测试/底稿，没有修改实现、Mac、报告或手机数据，没有commit/push/deploy、生产访问、真实DeepSeek或真实密钥访问。原scratch commit违规披露、前六批保留和此前必要独立核对/人工签核待办不因本次T0通过而取消。

独立底稿：`/workspace/qsj7-independent-review-v5/T0-review-v5.md`。独立验证日志：同目录`verify.log`、`original-eleven.log`、`independent-intent-matrix.log`。结论完整计数为P0=0/P1=0/P2=0/P3=0。审查者未重新读取Mac或点验Mac的64份部分采样日志；Mac全部原文件/HEAD保留的核对仍依据作者此前交接，不冒称本次独立重验。当前报告整合只更新文档，不改变已验哈希的837文件固定源码。

#### v5整改交接历史（当时待复核；现已由上述独立结论关闭）

依据原审查者 `/workspace/qsj7-independent-review-v4-exact/T0-review-v4-exact.md`，v4-exact结论P0=0/P1=1/P2=1，不把作者复验改填为独立通过。

本次相对v4-exact仅改clearData.ts及clear-scan-recovery.test.ts：在首次进度读取/意图写入前设置pending fence；意图INSERT拒绝后，在仍持有维护锁时查询真实持久状态。确认无pending才解锁；已提交或读不确定则保持fence并原样报错。resume从读取进度起持维护锁；读失败保持fence，可重试；确认为无意图时解除保守fence而不删除数据；已提交意图正常恢复，成功才解锁。不吞错、不删除不确定意图，也不以永久锁掩盖问题。

新增9项回归：首次无进度/旧completed × 提交前失败/提交后回执丢失、两种无法确认提交结果后恢复、两种真实子进程重开、首次进度读失败后恢复。验证失败后新增餐食要么被拒绝，要么在明确未提交时可新增且后续resume不删；恢复完成可新增且重复恢复不删新餐食。原误删独立复现原断言不改已通过，连同原权限、原6项反向、原3项真实重启共11项作者复跑全通过；本地清除专项26项通过。原子进程用例结束时只重置父测试进程残留的模拟fence，未削弱断言。

完整Mac npm run verify：Node877通过/2跳过，Jest41套397通过；类型/lint/audit/密钥与生产bundle审计通过。box最终verify结果另见日志。原生文件及接口完全未改；不重编APK、不操作手机、不追加性能采样，原Android21项/独立JVM15项属于v4-exact已验证的相同原生代码，不冒称本次重跑Android。

**本次最终固定源码**：`/workspace/qsj7-final-snapshot-v5/`，837文件；归档`/workspace/qsj7-final-snapshot-v5.tgz` SHA256 `c872442e2bffab7840ac9fa7250e40b5aca8601134c5be72fe8d24dc6124d6d6`；清单SHA256 `b720785b1b1ca11e9693f85fc96f32271865a0649f37366df9f536cf29bbb2ca`。相对v4-exact差异 `/workspace/qsj7-v5-validation/v4-exact-to-v5.patch` SHA256 `1a2979884089c3a9b9f72778b5c24e403e6e82bbc22fa009195756d75e28e850`，仅上述2路径。快照留box，不为大归档反复同步Mac；代码仅两小文件按哈希安全写回。

以下为v3/v4整改历史，不是当前v5通过结论或当前最终快照：


**独立T0首轮不通过：P0=0、P1=1；v4整改已完成，待同一独立审查者定向复核。作者不自行改填P0/P1=0。**

P1证据来自 `/workspace/qsj7-independent-review/T0-review-v3.md`：将合成账号目录改为0600后，v3 `File.exists()` 把EACCES当缺失，返回空名单；清除事务提交completed=1，恢复权限后照片还在且resume跳过。已先读原生与应用链失败日志再修改，没有改审查者底稿。

v4修复仅五路径（相对v3）：PhotoDirectory.kt、PhotoTempModule.kt、PhotoDirectoryJvmTest.kt、clearData.ts、新clear-scan-recovery.test.ts。
- 生产Android用 `Os.lstat`（API21+）返回NOFOLLOW类型；只处理ENOENT为缺失，EACCES/EIO/ENOTDIR等均抛出。逐层检查祖先、根和每项；断链/链接也拒绝；全量结果只在全部成功后返回。
- 在既有data_clear_progress中，新增非敏感JSON阶段 `{"phase":"scan_pending_v1"}`，completed=0。首次枚举之前已持久化；异常/中断后首屏前resume重新枚举。只有完整名单与数据库删除同事务提交后，阶段才变为旧格式路径数组；数组恢复永不重放数据库删除。
- 初始数据库事务失败仍按既有契约回滚全部删除和新意图，不删文件；若是已持久化的恢复重试，失败保留pending；初始DB事务回滚后若恢复旧进度的SQL也失败则维持禁止编辑，不假报完成。原有事务回滚断言没有改弱。
- 文件循环结束后必须再次完整扫描验证空目录；若exists假阴性/漏删，持久化残留路径并报待重试；若扫描访问失败，completed仍为0，恢复后再验证。不是靠耗尽旧数组就报成功。

复现复跑（作者执行，不冒充独立复核）：原审查者2项原生负向+本轮13项原生目录测试全通过；原应用链复现及加强的真实权限/恢复补扫2项通过，确认DB未提前删除、completed=0、恢复后照片与DB清空。10项新增Node在v3负向对照中9失败/1通过（真实空目录原来就通过），在v4全通过。详细命令/日志见 `/workspace/qsj7-p1-validation/`。Mac原生首轮21项中1项因/tmp与/private/tmp的测试对象比较未触发消失注入而失败；将新测试fixture身份规范化为canonical后21项通过，原断言与业务代码未因此改弱。 仓库要求两次独立核对及必要人工签核；此前批次人工签核的待办不因本报告消失。

历史v4-exact固定源码（837文件，非当前最终源码）：`/workspace/qsj7-final-snapshot-v4-exact/`（文件只读），归档 `/workspace/qsj7-final-snapshot-v4-exact.tgz`；归档 SHA256 `70cc867128f1da7a1faad80455a5e5cb59ef4439831b63a9f6937aa43820ea8d`，`SOURCE_SHA256.json` SHA256 `631b343ed08ed65008e2ea9fa794e8b474b8fc58fe2e15e903b608589a968314`。快照不含 node_modules，不含本执行报告与测量日志；可用当前项目依赖或 npm ci 复验。原始基线归档另存 `/workspace/qsj7-src.tgz`。

审查重点：`useAppBoot → recoverOnStartup → recoverInterruptedJobs → syncMealStatusFromJobs` 的标记/在途恢复原子性；`deferredStartupMaintenance → withPhotoScan → findOrphanPhotos → listAllPhotos → listPhotoFiles/PhotoDirectory（或 listPhotoTree 回退）→ removePhotoFile`；`clearAllData`、备份与账号私有根目录的共享接口；失败不落标记、引用检查与照片写入互斥、特殊字符路径编码、原生根目录/祖先链接拒绝和只读不变量、不得误删引用文件；确认临时构建注入绝不进入生产 bundle。


#### P1后已有测量与停止边界

v4原生扫描修复版本（`hosted-p1-v4-after`，最后“提交回执丢失”条件回滚保护加入前）已完成4档×22、每档20有效样本。其原生枚举与最终v4-exact完全相同，最后差异仅在clear事务异常回滚分支及新增测试；但仍明确不将该APK说成最终exact APK：

| 场景 | 首页双帧代理 P50/P95 ms | 完整照片枚举 P50/P95 ms |
|---|---:|---:|
| 空数据 | 2110.0/2181.1 | 1.11/1.58 |
| 400餐 | 2113.0/2154.6 | 33.77/51.12 |
| 4,000餐 | 2136.4/2177.6 | 259.52/282.76 |
| 20,000餐 | 2158.3/2324.0 | 1016.76/1050.10 |

最终v4-exact APK另起完整同口径测量，已产生64份原始日志；父Agent要求优先交付修复/快照，已停止追加采样并强停仅perftest。**这64份不是四档完整样本，不出具最终exact全档P50/P95，也不混入上述已完成88份。** 不再等待这项非阻断测量而拖延原审查者复核。真实Android权限故障未做；权限负向/恢复证据来自Linux/JVM原helper和真实应用清除链，不冒称真机chmod复验。最终APK已正常启动采样；未另外重复最终exact的首页截图和最终库校验。

原始日志：Mac `/Users/initial512/qsj7-transfer/hosted-p1-v4-after/` 和 `hosted-p1-v4-exact-after/`；全套自动化日志 `mac-verify-v4-exact.log`、原生 `native-unit-v4-exact.log`。此轮P1没有新增任何commit（包括box），没有push/部署；既有误commit披露保留。

### 10. 证据与复现：源码、APK与测量版本严格分开（历史版本台账；v5 Exact最终实机结果见文末）

| 版本 | 源码/包证据 | 测量状态 |
|---|---|---|
| 托管修复前基线 | 初始Mac快照；APK SHA256 `06b0d7755c43193f26df4317f64e112b8f4c3a215c134b6dbfbf37f6f384584e` | 4档×22完整；有效托管离线基线 |
| 历史v3 | `/workspace/qsj7-final-snapshot-v3/`；Mac历史包`qsj7-final-hosted-native.apk`，SHA256 `f0dad89157d796edbfe2ce1b5c22ef430bf1c5a8c506086a05f0b4d17a62686c` | 4档×22完整；第4—6节主表属于该历史版本，不是当前最终APK |
| 较早v4（最后条件回滚保护前） | 原生扫描修复版本；Mac包`qsj7-v4-final-hosted.apk`，SHA256 `efd5bb8a354cf2a9f30dbe930aee92d64832fff92a3af57d36ae93f6eebea3ed` | `hosted-p1-v4-after/` 88份，独立于最终exact；仅旁证 |
| v4-exact | `/workspace/qsj7-final-snapshot-v4-exact/`；Mac包`qsj7-v4-exact-hosted.apk`，SHA256 `dec8d46e2e6945374a11343e996faf7adeb2f1ff500a0871362aa07cac7dd8d3` | `hosted-p1-v4-exact-after/`仅64份部分采样；不出全档P50/P95，不混入88份 |
| **v5（2026-11-20历史交接状态）** | **`/workspace/qsj7-final-snapshot-v5/`，当时仅记录源码交付、尚无v5 APK** | **截至该历史记录时无新增构建/安装/性能测量；后续固定v5 Exact实测见文末，不用旧版本数值替代** |

所有上述手机测试包均为独立`com.aihealth.mvp.perftest`；正式包和gatewaytest既有数据未动。本节的历史v5预检阶段未操作手机；后续v5 Exact设备操作和结果见文末当前验收章节。Mac原始历史日志均在`/Users/initial512/qsj7-transfer/`相应目录；box历史基线在`/workspace/qsj7-runs/`。原来第10节“最终APK”称呼已撤销，历史v3 176份前后日志及旧首页/最终库校验也仅证明当时版本，不证明v4-exact/v5最终设备状态。

v5验证：Mac `~/qsj7-transfer/mac-verify-v5.log`；box `/workspace/qsj7-v5-validation/{targeted-final.log,reviewer-regressions-final.log,verify-box-final.log}`。原审查者底稿及复现文件未修改，使用隔离副本复跑。首次较大tgz同步两次报暂不可达后改用同一CopyFromBox仅同步两小文件成功，未为归档使用其他通道或继续尝试大归档。

真实DeepSeek请求0；无生产/预算/Key/认证/派发变化；无新commit（包括box）、push/部署。既有scratch违规披露仍在第12节。

### 11. 剩余风险与未覆盖

- iOS、真实账户公网恢复延迟、未合成的大规模异常图库/真实用户照片、真实设备触摸延迟仪器未测；本轮只测 Android 离线托管启动与双帧可交互代理值。
- 照片仍为 O(文件数) 全量枚举；为了隐私恢复确定性，没有引入可能遗漏同时间戳新文件的 mtime 跳过策略。原生后台枚举不等于取消 IO；iOS和旧APK仍是有界异步回退，未测其真机收益。
- pending append 完成候选扫描仍随历史增长；本轮保留其失败可重试/历史兼容语义。需要独立证据才值得增加索引迁移或脏队列。
- 同 schema 的任意外部手工修改/旧程序降级造成的终态镜像破坏不在常规写入契约内；动态在途和每次崩溃恢复始终处理，修复算法变化应升级 repair key。
- 测量顺序为前版本全场景后最终版本同场景，未做跨版本随机交替；系统抖动及冷热缓存会影响小差值，不能据数毫秒差异宣称收益。大库依然有约2.4秒后台维护和约0.27秒最大JS延误，未声称完全无卡顿。

### 12. 最终状态（历史阶段总结，更新至 2026-11-20）

**历史状态说明：**本节总结的是最终v5真机测量前的代码阶段和版本判断；它不代表当前最终实机验收状态，后续结果以文末“v5 Exact 独立真机最终验收”章节为准。

C6：版本化历史修复与在途增量修复已实施；pending append 仍在首屏前完整恢复。C7：完整枚举改为 Android 只读原生后台批量 + 兼容异步有界回退，隐私清理与照片删除语义未弱化。历史v3/v4 Android托管离线数据支持当时版本主要同步枚举阻塞已消除，不代表v5最终实机验收，首次初始化和小差值不作夸大。

权威 Mac 仓库没有 commit、push、PR 或部署。**执行偏差须披露**：早期 box 镜像为保存基线误建本地 scratch commit `ee01e0ca4fc3643a2d5ba7f307248248095adcba`；不在 Mac、未推送，仍违反本轮“不 commit”的要求，已停止此做法，未以 reset/rebase 隐藏。正式 App 和 gatewaytest 原数据未动。只写本轮源文件/测试/复现脚本及这一份执行报告。**固定v5源码安全/恢复独立T0已通过，P0/P1/P2/P3均为0；整批最终实机性能验收尚未完成，不能因源码T0通过而宣称最终APK/发布验收或人工签核完成。**

历史v4当时要求只审`qsj7-final-snapshot-v4-exact`；先前`qsj7-final-snapshot-v4`为预冻结版，补上提交回执丢失保护后已另冻最终版，旧版未覆写。最终条件回滚仅在progress仍为scan-pending时恢复旧状态；若DB已提交数组manifest但回执丢失，不得覆盖该清单/解除pending；新增第10项Node用例验证恢复只删文件、不重放数据库删除。

当前唯一最终审查对象为`qsj7-final-snapshot-v5`；v3/v4/v4-exact仅为历史证据。v5修复不新增协议/迁移；旧scan-pending降级风险不变。最终源码无v5真机全档性能数据，此缺口保留，作者不据旧指标自行宣布验收。

#### 2026-11-20历史预检收尾（已由后续结果更新）

本次仅修改仓库内`docs/performance/第七批-C6-C7-执行报告.md`，box导出的`/workspace/第七批-C6-C7-执行报告.md`是同一份UTF-8报告的附件副本，不是新增报告。无源码/测试/脚本修改，不变更v5快照及其归档，不重跑或增加测试/性能测量；上述最终测试数字来自已完成的作者及独立复跑，不冒称本次报告编辑另跑。无新commit/push/deploy，无手机/生产/Key/预算/认证操作，真实DeepSeek请求0。

待办：经后续明确授权后，准备最终v5 APK并按隔离perftest与保留数据边界完成同口径全档性能、设备最终数据库/首页状态验证；必要独立核对及人工签核。未新增实测的iOS/旧APK fallback、Android真实权限故障、严格触摸TTI/公网会话及极端图库原生内存/生命周期风险继续保留。源码T0通过不免除这些缺口，也不把v3/v4数值改标为v5。scan-pending未完成时不可直接降级，恢复期间持维护锁可能等待已有活动结束；未新增该等待的时延测量，不宣称没有额外等待。


#### v5 Exact 最终实机验收预检（历史记录：2026-11-20；后续结果见当前最终验收章节）

本轮日期：2026-11-20（Europe/London）。**历史阶段结论：部分完成，仍有明确阻断项。** 按当时任务第一阶段停止条件，固定v5源码未能取得并完整核验，未进入构建、安装、真机测量或自动化测试阶段；不以当前HEAD或历史v3/v4-exact代替v5。随后固定v5归档已取得并逐一验证，APK及完整实测记录见本报告文末当前最终验收章节。

1. **源码与哈希**：权威路径 `/workspace/qsj7-final-snapshot-v5/`；应有837文件，归档SHA256 `c872442e2bffab7840ac9fa7250e40b5aca8601134c5be72fe8d24dc6124d6d6`，清单SHA256 `b720785b1b1ca11e9693f85fc96f32271865a0649f37366df9f536cf29bbb2ca`。当前Mac无 `/workspace`，在工作区、`/private/tmp`及 `~/qsj7-transfer` 未找到该固定v5归档或完整 `SOURCE_SHA256.json`；本会话无可用Box文件读取工具。上述是预期哈希，不是本轮实测通过值。现有v4-exact改动清单叠加 `v5-new.json` 的18条路径均匹配，其中两个v5回传文件与Mac一致；这只能证明局部一致，不能证明837文件一致，也不能排除其他v5后源码改动。
2. **APK与构建**：未构建v5，APK哈希、大小、构建时间及生产bundle注入审计均待办。已只读检查现有构建/探针/采样/统计脚本：临时stage、perftest包名、离线托管注入、fetch拒绝及nearest-rank逻辑均有现有实现；未执行，不将脚本检查等同APK安全或托管UI验收。参考构建环境未在本轮重新验证。
3. **基线**：本地 `/private/tmp/qsj7-perftest-hosted-before.apk` 实测SHA256 `06b0d7755c43193f26df4317f64e112b8f4c3a215c134b6dbfbf37f6f384584e`，与要求一致。找到基线不解除固定v5源码阻断。
4. **真实设备**：未执行adb，机型/Android/序列号未重新确认。报告原23013RK75C、Android15/API35、9bf4704仅为历史信息。
5. **四档完整P50/P95**：本轮空数据、400餐/880文件、4,000餐/8,800文件、20,000餐/44,000文件的基线/v5均为0次启动、0个有效样本；P50/P95全部未测，不输出历史值代替，也未进行交替测量。
6. **首页及维护**：am start起点、ready、首页发布/双帧/可交互代理、JS>50ms心跳延误、数据库打开/迁移、C6恢复、照片枚举、首屏前后SQL及维护结束均未新增采集。930kcal及320/310/300、日历和详情尚未本轮验收。
7. **最终数据库/任务/照片/隐私**：integrity_check、foreign_key_check、schema/修复标记、数量、queued/processing/pending、重复启动、04:00日界、账号隔离、44,000引用文件、孤儿/tmp、异常扫描及清除意图恢复均未执行最终设备验收。未直接修改数据库以迎合检查。
8. **自动化**：应运行 `cd health-ai-app && npm run verify`，本轮未运行；通过/失败/跳过及原生测试数量均未产生。`~/qsj7-transfer/mac-verify-v5.log`与第8—10节数字仍为历史证据，不冒充本轮重新运行。
9. **安全与保留**：本轮真实DeepSeek请求0；无联网模型、香港生产连接、真实Key/预算/账本/认证访问；无构建/安装/清数据/手机操作，正式App与gatewaytest数据未动。无commit/push/PR/部署，无reset/clean/stash/checkout。HEAD `f31e459a73723b912c53fef50d26d34e6f4f661f`、分支 `master`；原19个已跟踪修改、16个未跟踪文件（含目录内文件）及3条stash保留。本轮只追加本报告并新增机器可读预检证据，未改业务源码/迁移/测试/脚本。
10. **版本及剩余风险**：原独立T0仅证明其固定v5源码安全/恢复审查范围，不扩展到本轮APK、性能或设备状态。第4—6节v3、v4的88份及v4-exact的64份日志仍为历史；本轮无性能原始日志。iOS、旧APK fallback真机、真实权限故障、真实公网会话、严格触摸TTI及极端图库风险均未新增覆盖。必要人工签核保留，不能建议关闭第七批。

恢复执行的明确前提：取得上述固定v5归档和完整清单，分别核对归档/清单SHA256并逐一核验837文件，再对照Mac检查额外源码差异；不能只凭两份v5文件或18路径清单恢复构建。

本轮原始预检证据：`docs/performance/evidence/v5-exact-preflight-20261120T144454Z/preflight.json`，包含Git状态、stash OID、原修改/未跟踪文件SHA256、18路径局部比对及基线APK实测哈希。测量源码版本标为“v5待完整验证”，APK为“未构建”，四档样本数均为0。

#### v5 Exact 独立真机最终验收（2026-11-21，当前结论）

**当前结论：此前的两个首页/时钟阻断项已通过定向复验，建议进入人工签核。** 固定v5 APK、四档v5绝对性能测量、最终大数据数据库/照片检查及完整自动化结果仍按本章前文所载。定向复验用独立合成历史日与当前日夹具复现并消除了原显示现象，没有修改业务源码、APK、迁移或清理策略，也没有触碰原大档数据库。该结论不代表第七批自动关闭；人工签核仍待完成。

##### 源码、构建与测试边界

- 固定归档SHA256：`c872442e2bffab7840ac9fa7250e40b5aca8601134c5be72fe8d24dc6124d6d6`；`SOURCE_SHA256.json` SHA256：`b720785b1b1ca11e9693f85fc96f32271865a0649f37366df9f536cf29bbb2ca`。归档含837个清单源码文件及归档内清单；逐一核验837/837通过，隔离解压与Mac工作区均为0个清单哈希差异，未发现额外未清单覆盖的app源码路径。构建从隔离固定快照开始，未以HEAD、v3或v4替代v5。
- APK：`docs/performance/evidence/v5-exact-run-20261121/v5-exact-perftest-release.apk`；SHA256 `8d7edb47b0805ea439c3bbd2f0d4d5e7bf1faebcf5b5eaa6ea84d42a9b4b558e`；40,012,633 bytes；构建时间2026-11-21 03:31:43 UTC。Android release变体、Hermes bundle；applicationId `com.aihealth.mvp.perftest`，显示名“轻食记·性能测试”。此独立测试APK为debuggable以支持合成数据运行时访问，不是正式分发包。
- 构建环境：Expo SDK 58、Node v24.22.1、JDK 21.0.13、Gradle 9.4.1；本地Gradle构建，无EAS云构建。真实设备安装包名复核显示perftest已安装；正式包只查询了安装路径，未覆盖或卸载；gatewaytest未安装且未操作。
- 性能构建暂存目录中有9个文件接受了测试专用的包名、托管离线SyntheticAccountBackend、fetch阻断和测量探针注入；目录为`/private/tmp/qsj7-perf-v5-exact-20261121-c/`，清单见`staging-boundary-audit.json`。这些注入未写入Mac工作区源码。对清单v5源码重新执行的生产bundle审计通过：3,026,351 bytes，未发现诊断/探针标记。APK manifest仍包含`android.permission.INTERNET`；perftest的模型传输门控及JS fetch保持离线阻断，本轮未触发真实DeepSeek请求（0次）；本轮未进行任意原生网络接口的全面网络隔离证明。
- 原始日志与逐次SHA索引：`docs/performance/evidence/v5-exact-run-20261121/`。最终统计原始日志共88份，每档22份（2次预热、20次有效）；另保留最终重启审计日志及首轮作废pilot日志。目录还含数据库、照片目录清单、首页/日历/详情UI层级、构建与测试日志。`measurement-run-index.json`逐条绑定源码归档SHA、APK SHA、设备、数据档位、预热/有效分类与日志SHA。首轮400/4000/20000试跑因合成锁时间相对设备时钟并非过期而整体排除，原日志保留；最终档使用临时合成夹具仅把stale `locked_at`改为`Date.now()-24h`，确保两条processing任务对真实设备时钟确为过期。基准seed设计其余项保持：5%删除墓碑、主图/缩略图完整、queued、过期processing及2条旧pending append。夹具及归档哈希见`seed-effective-manifest.json`，该调整没有进入业务源码或APK。

##### 设备与v5绝对性能

ADB复核设备为`23013RK75C`、Android 15/API 35、序列号`9bf4704`、Asia/Shanghai时区；测量期间Android thermal status为0，电池温度约39–40°C。每档22次冷启动均解析为COLD且`TotalTime>0`；前2次预热，后20次有效，nearest-rank计算P50/P95；没有有效组内排除。最终核验额外重启不计入性能样本。初始错误时钟夹具的试跑只保留，不进入下表。

下表时间均为从`am start`起点量至对应事件的P50/P95（ms）；“双帧”是首页数据发布后两个requestAnimationFrame代理，并非严格触摸TTI。

| 场景 | 有效样本 | Android TotalTime | ready | 首页数据发布 | 首页双帧代理 |
|---|---:|---:|---:|---:|---:|
| 空数据 / 0餐 / 0文件 | 20 | 1335 / 1416 | 1788.5 / 1870.8 | 1975.6 / 2049.9 | 2214.8 / 2327.2 |
| 小数据 / 400餐 / 880文件 | 20 | 1881 / 1986 | 2454.4 / 2565.4 | 2699.1 / 2823.1 | 3258.1 / 3394.7 |
| 中数据 / 4,000餐 / 8,800文件 | 20 | 1944 / 2022 | 2496.9 / 2603.8 | 2748.3 / 2855.0 | 3385.1 / 3473.8 |
| 大数据 / 20,000餐 / 44,000文件 | 20 | 1928 / 2005 | 2567.3 / 2623.2 | 2825.8 / 2893.4 | 3470.0 / 3538.0 |

| 场景 | 首屏后维护完成 | 维护完成−双帧代理 | 每次启动最大JS心跳延误（>50ms） | 照片枚举（返回文件数） | C6恢复 | SQL数：ready前 / ready至双帧 / 双帧后 |
|---|---:|---:|---:|---:|---:|---:|
| 空数据 | 2026.4 / 2105.5 | −187.4 / −174.8 | 219 / 315.5 | 1.2 / 1.7（0） | 16.8 / 22.8 | 82/82 · 43/44 · 1/5 |
| 400 / 880 | 2881.3 / 3012.0 | −394.1 / −356.1 | 527.9 / 554.2 | 47.0 / 51.9（880） | 18.6 / 21.7 | 24/24 · 42/42 · 0/0 |
| 4,000 / 8,800 | 3395.0 / 3486.1 | −0.3 / +75.3 | 554.4 / 637.0 | 391.2 / 409.6（8,800） | 19.3 / 22.9 | 24/24 · 42/42 · 0/0 |
| 20,000 / 44,000 | 5026.7 / 5119.3 | +1558.1 / +1614.9 | 617.3 / 627.0 | 1587.9 / 1617.0（44,000） | 19.3 / 22.3 | 24/24 · 36/42 · 4/16 |

SQLite打开/迁移“open mark后”区间P50/P95：空数据113.7/133.2 ms、400餐8.9/10.3 ms、4,000餐9.5/12.3 ms、20,000餐10.1/13.0 ms；“account restore至dataset migrated”区间分别为159.3/181.4、22.3/25.9、25.3/27.5、24.8/34.0 ms。这些是带驱动往返的观测区间，不是纯SQLite CPU时间。大档20/20有效样本的双帧代理均早于完整照片枚举结束；维护完成P50/P95又晚于代理约1.56/1.61秒。不能把双帧代理解释为真正可触摸TTI，也不能用维护结束替代首页时间。

JS心跳延误总和P50/P95另为：空数据546/657 ms、400餐859/887 ms、4,000餐911/961 ms、20,000餐1363/1436 ms；与上表的每次启动最大单次延误是不同统计量。

##### 数据库、任务、照片与首页

- 最终大档SQLite：`integrity_check=ok`，`foreign_key_check=[]`，schema版本13，`startup_meal_status_repair_v1=13`；总餐食21,000，其中有效20,000、删除墓碑1,000。任务状态：completed 21,996、failed_final 200、queued 4、processing 0；pending append为0。合成的2条queued仍在队列，2条过期processing已恢复到可继续的queued状态；旧append审阅终态统计为accepted 2,000、pending 0。删除餐食说明字段及删除任务raw excerpt均为0。
- 同schema重复启动保持修复标记13；首次状态同步更新2行，此后观测到的相同status更新为0行变化。版本化全量修复不重复执行；每次启动仍有定向状态同步SQL。SQL探针签名被截断到72字符，因此全量/定向范围结论同时依据v5源码门控与marker，不把单条日志误写成完整SQL计划。
- 大档`meal_photos`有22,000条`local_saved`引用行，主图/缩略图对应物理文件44,000；扫描实际返回44,000，缺失0、未引用0，文件集合完全匹配。夹具中的6个孤儿与2个tmp文件没有残留，未误删仍引用文件。扫描异常fail-closed及未完成清除意图恢复由本轮自动化覆盖；没有在真实设备上人为制造清除中断/扫描异常状态。
- 04:00统计日和账号隔离相关逻辑由本轮date-floor及账号/数据集隔离自动化覆盖；本轮未在设备上切换第二合成账号，故不把单设备SQLite核验扩展为独立的多账号实机证明。
- 首页层级读取：今日总热量930 kcal、早餐320 kcal、晚餐300 kcal；310 kcal记录显示为“加餐”，午餐显示未记录。设备当前本地时间早于夹具中14:40和20:40记录，首页同时显示“设备时间已回拨·请校准时间”。该数据/时钟对齐问题未通过直接修改最终数据库规避。日历选择器可打开，餐食详情能显示“合成米饭”及320 kcal。

##### 自动化与跨批次历史参考

- 本轮命令：`cd health-ai-app && npm run verify`。在Mac工作区执行前，837个清单路径已逐一与固定v5快照匹配；结果：类型检查通过、ESLint通过、架构审计通过、Node测试879项中877通过/0失败/2跳过，Jest 41/41 suites、397/397 tests通过，密钥扫描483文件通过，生产bundle审计通过（3,026,351 bytes，无诊断标记）。固定快照的临时解压副本没有Git元数据，首次在那里运行时一个build-profile测试因无法取得Git HEAD而报环境错误；未改断言，最终在837项完全匹配的Mac工作区重跑完整命令通过。
- 原生测试：`./gradlew :ai-health-photo-temp:testDebugUnitTest --rerun-tasks`，21通过、0失败、0跳过（PhotoDirectoryJvm 13、PhotoTempStoreJvm 8）。Gradle日志中的依赖弃用警告未导致失败。
- 更正本报告前文2026-11-20预检第3项：该预检当时记录过目标SHA256的APK路径，但该文件后来已丢失；按本轮方案没有继续寻找或重建基线APK。该路径/哈希仅为旧预检记录，不是本轮使用的APK证据。
- 下表仅为历史托管修复前双帧代理跨批次参考，不能称为同轮严格对照；原始托管APK未恢复，也未重建冒充。历史数据不可逐次绑定APK SHA及设备身份。

| 场景 | 历史有效样本 | 历史托管基线 P50/P95 ms | v5 Exact有效样本 | v5 Exact P50/P95 ms |
|---|---:|---:|---:|---:|
| 空数据 | 20 | 2113.8 / 2138.4 | 20 | 2214.8 / 2327.2 |
| 400餐 / 880文件 | 18 | 2399.6 / 2445.8 | 20 | 3258.1 / 3394.7 |
| 4,000餐 / 8,800文件 | 20 | 6109.5 / 6165.2 | 20 | 3385.1 / 3473.8 |
| 20,000餐 / 44,000文件 | 20 | 2314.7 / 21540.8 | 20 | 3470.0 / 3538.0 |

历史基线88份逐次日志仍保留在`/Users/initial512/qsj7-transfer/hosted-before/`及完整归档`hosted-before-complete.tgz`。400餐第14、15次LaunchState UNKNOWN，不纳入有效样本；大档18/20次历史双帧代理早于照片枚举结束，历史最大JS延误P50/P95为19128.1/19276.5 ms。历史数值与本轮设备、APK、温度/顺序未建立逐次绑定；仅作跨批次参考，不据此声称提升比例。v3/v4/v4-exact数字仍属于各自历史版本，不计入v5成绩。原独立T0通过仅覆盖固定源码安全/恢复审查范围，不替代以上设备结果或人工签核。

##### 最后两个阻断项定向复验（2026-11-21）

- **设备与原错误夹具证据**：ADB复核仍为`23013RK75C`、Android 15/API 35、序列号`9bf4704`、时区`Asia/Shanghai`。设备时间为`2026-11-21 13:08:47.585 +08:00`（`2026-11-21 05:08:47.585Z`）。原大档中320 kcal记录为08:40、`meal_type=NULL`、统计日`2026-11-21`；310 kcal记录为14:40、`meal_type=NULL`、同一统计日；300 kcal记录为20:40、`meal_type=NULL`、同一统计日。源码`mealPeriod()`把11:00–13:59归午餐、17:00–20:59归晚餐，其余归加餐；因此14:40的310 kcal落为加餐，20:40的300 kcal落为晚餐，属于夹具时间与验收餐次不一致，并非业务分组错误。`reviewStatus()`规则为`now < confirmed_at`；原计划`confirmed_at=effective_at=2026-11-21 22:40 +08:00`，晚于设备13:08，因而`clockReversed=true`。设备OS时间没有被调整；该提示由测试计划未来确认时间触发。原字段、规则与本地时刻的机器可读证据见`original-large-fixture-root-cause.json`。

| 原大档记录 | `captured_at_utc` | 偏移 | `meal_type` | `statistics_date` | kcal | 按源码时间fallback |
|---|---|---:|---|---|---:|---|
| `m-000002` | `1795221600000`（2026-11-21 00:40Z / 08:40+08） | +480 | NULL | 2026-11-21 | 320 | 早餐 |
| `m-000001` | `1795243200000`（2026-11-21 06:40Z / 14:40+08） | +480 | NULL | 2026-11-21 | 310 | 加餐 |
| `m-000000` | `1795264800000`（2026-11-21 12:40Z / 20:40+08） | +480 | NULL | 2026-11-21 | 300 | 晚餐 |

计划`effective_at`与`confirmed_at`均为`1795272000000`（2026-11-21 14:40Z / 22:40+08），比设备采样时间晚约9小时31分；并非系统时间回拨。
- **新夹具**：未使用或覆盖原四档大数据库。新建两份独立fixture：历史日`2026-11-20`与当前日`2026-11-21`；两者均使用时区偏移`+480`、`meal_type=NULL`、正确统计日、三条合成营养记录：08:40/320 kcal（早餐）、12:40/310 kcal（午餐）、18:40/300 kcal（晚餐），总计930 kcal；健康计划确认/生效时间为`2026-11-19 12:00 +08:00`，早于设备当前时间。三笔食品营养结果（含宏量营养值）与`food_items`及合成识别结果保持一致；`integrity_check=ok`、`foreign_key_check=[]`，3条照片引用的主图/缩略图共6个文件完整。准备阶段发现并丢弃了一个早餐/晚餐热量顺序相反的本地候选，该候选未写入设备；最终归档和内容哈希均已复核。夹具清单与归档SHA见`ui-recheck-history.json`、`ui-recheck-current.json`及对应tar。
- **实机UI结果**：历史夹具启动后首页默认`2026-11-21`为0条；通过首页日历选择`2026-11-20`后，首页显示930 kcal，早餐320、午餐310、晚餐300，加餐未记录；记录列表亦按08:40/12:40/18:40展示。切换到独立当前日夹具后`2026-11-21`显示相同餐次与930 kcal。当前日夹具经强停再启动后结果保持一致；两份计划确认时间均不在未来，不显示设备时间回拨提醒。所验日期均无跨日串入。相关首页XML、日期选择器XML与截图保留在`docs/performance/evidence/v5-ui-recheck-20261121/`。
- **数据库与恢复**：当前日夹具经APK打开/迁移后，`integrity_check=ok`、`foreign_key_check=[]`，schema_migrations最大版本13；3条有效餐食、3个活动食品营养行、3个照片引用，统计日合计930 kcal；计划确认时间早于设备时间。原大档`dataset_perf-dataset-0001.sqlite`的main/WAL/SHM前后SHA256完全相同，原照片目录前后均为44,000文件。本轮只操作`com.aihealth.mvp.perftest`；完成后恢复原`account_registry.sqlite`（SHA256前后均为`067730220637d4f89d976a5e490d48d6ba31b9e21516a50c4231b24a9b1d38bc`），删除本轮两份新数据库和照片根。正式App、gatewaytest和原性能数据未改。
- **定向测试**：重跑命令为`node --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test __tests__/domain.test.ts __tests__/ui-presentation.test.ts __tests__/health.test.ts __tests__/date-floor.test.ts __tests__/home-date.test.ts __tests__/diet-presentation.test.ts`（工作目录`health-ai-app`）；92通过、0失败、0跳过。涵盖餐次fallback、明确meal_type、健康计划review及04:00统计日界。本轮没有重新运行完整`npm run verify`；本章之前记载的完整verify和原生JVM结果仍属v5最终实测记录。
- **范围说明**：尝试打开餐食详情时，设备非目标账号验证浮窗遮挡了触控；发现后只按一次返回关闭浮窗，未在浮窗内点击继续、确认或上传；相关非目标画面截图已删除。详情页未计为本轮通过。人工签核前应确认设备上没有未完成的外部流程。本次定向验收的通过结论只针对最后两个首页餐次/设备时钟阻断项。历史v3/v4数据仍仅作各自版本历史，托管基线日志限制不变。

##### 未覆盖风险与Git/安全状态

仍未覆盖：严格触摸TTI、iOS、旧APK fallback、真实权限故障、真实公网会话、设备多账号切换实机、异常扫描/中断清除意图的实时故障注入、极端图库原生内存及生命周期压力。大档双帧代理领先照片枚举完成，后台维护约再运行1.6秒；验收时应保留该事实。

HEAD仍为`f31e459a73723b912c53fef50d26d34e6f4f661f`，分支`master`。本轮仅更新本报告并在唯一证据目录`docs/performance/evidence/v5-ui-recheck-20261121/`新增合成夹具、根因字段、UI层级/截图、定向测试及恢复校验。未修改业务源码、迁移、安全边界或清理策略；没有commit、push、PR或部署；没有连接香港生产环境，没有真实DeepSeek请求，没有修改正式App或gatewaytest数据。原始88份性能日志和APK SHA证据仍保留在`docs/performance/evidence/v5-exact-run-20261121/`。

**最终结论：最后两个验收阻断项已确认是原合成夹具的时间语义问题，校正夹具后的首页餐次与设备时间提示定向复验通过，可以进入人工签核。** 该建议只关闭本次复验覆盖的两个阻断项；详情页本轮未复验，严格触摸TTI、iOS、旧APK fallback、真实权限故障、公网会话等风险仍保留。最终人工签核完成前，不宣布第七批关闭。


---

<a id="report-第七至九批-最终合入准备报告"></a>
## 轻食记第七至九批最终合入准备报告

核对日期 2026-11-21。分支 `master`，HEAD `f31e459a73723b912c53fef50d26d34e6f4f661f`。

### 1. 最终验收及签核

| 批次 | 验收及签核状态 |
| --- | --- |
| **第七批 C6/C7** | 固定 v5 Exact 源码安全与恢复通过独立 T0。Android 隔离 APK 完成四档实机测量，每档 20 个有效样本。最后两个首页餐次和时钟提示问题经校正合成夹具复验通过。**人工签核仍待完成，整批保持待签状态。** [执行报告最终验收](#report-第七批-c6-c7-执行报告) · [验收清单](../performance/evidence/v5-exact-run-20261121/v5-exact-acceptance-manifest.json) · [首页定向复验](../performance/evidence/v5-ui-recheck-20261121/ui-recheck-summary.json) |
| **第八批 C3/C4/S8** | C3/C4 完成探针和查询复测，维持客户端实现。S8 完成独立 T0 审查、索引升级/降级与失败重试复验，P0/P1 为 0。**代码层 T0 已批准，以本次任务交接为准。生产数据库迁移尚未授权。** 执行报告中的“待签”是较早记录。 [执行报告](#report-第八批-c3-c4-s8-执行报告) · [门禁记录](../performance/evidence-batch8/tests.txt) |
| **第九批 S4/S10/S11/S12/S13** | **项目负责人已批准代码层 T0，P1-01 至 P1-04 均已完成独立复验，P2-01、P2-02 已接受**，以本次任务交接为准。“本轮”审核报告的暂停结论对应 P1-04 修复前，整改执行报告及 P1-04 交接材料仍记录当时待复验。工作区内未找到更新的正式签核正文。本机临时复验底稿另有 P1-04 原问题修复前 2 项失败、修复后 32 项通过和前三项 P1 回归的结果。 [原审核](#report-第九批-最终人工代码审核报告) · [整改前后审核](#report-第九批-最终人工代码审核报告-本轮) · [整改执行报告](#report-第九批-s12-s13-p1整改执行报告) · [P1-04 交接](../performance/evidence-batch9-2026-11-21/p1-04/independent-review.md) |

第九批 P1-01 对应 S12 响应完整性与连接回池，P1-02 对应 S13 按原操作 ID 保留恢复，P1-03 对应 S13 暂时性 503 后继续 GET，P1-04 对应 S12 严格验证分块边界。最新留档的后端全量为 SQLite 369 通过、27 跳过，隔离 PostgreSQL 396 通过。客户端最新全量为 Node 893 通过、2 跳过，Jest 41 套件、401 用例通过。本次整理核对已有结果及补丁，未重跑业务测试。 [SQLite](../performance/evidence-batch9-2026-11-21/p1-04/sqlite.log) · [PostgreSQL](../performance/evidence-batch9-2026-11-21/p1-04/postgres.log) · [P1 回归](../performance/evidence-batch9-2026-11-21/p1-04/prior-p1-recheck.log) · [客户端门禁](../performance/evidence-batch9-2026-11-21/p1-remediation/client-verify.log)

### 2. 实际文件归属与候选提交清单

下列括号内文件共用前缀。三批合计 41 个源码、测试及复现脚本路径，其中 27 个是已跟踪修改、14 个是未跟踪新增。第九批有一个已跟踪路径同时含第六批增量。报告和证据另列。

#### 第七批 · 18 个源码、测试及复现脚本路径

| 范围 | 路径 |
| --- | --- |
| C6 启动恢复 | `health-ai-app/src/infrastructure/persistence/mealRepository.ts`、`health-ai-app/src/application/keyAndMaintenance.ts` |
| C7 清除恢复与照片枚举 | `health-ai-app/src/application/clearData.ts`、`health-ai-app/src/infrastructure/photos/{expoFileOps.ts,photoTree.ts}`、`health-ai-app/modules/photo-temp/index.ts`、`health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/{PhotoTempModule.kt,PhotoDirectory.kt}` |
| 回归 | `health-ai-app/__tests__/{clear-scan-recovery.test.ts,startup-maintenance-c6c7.test.ts,ui/photo-tree-adapter.test.tsx}`、`health-ai-app/modules/photo-temp/android/src/test/java/expo/modules/phototemp/PhotoDirectoryJvmTest.kt` |
| 复现脚本 | `health-ai-app/scripts/perf/c6c7-seed.ts`、`health-ai-app/scripts/perf/c6c7-android/{analyze.mjs,apply-probe.mjs,build-perf-apk.sh,perfProbe.ts.txt,run-coldstarts.sh}` |
| 报告与候选取证文档 | `docs/performance/第七批-C6-C7-执行报告.md`、`docs/performance/evidence/v5-exact-run-20261121/{v5-exact-acceptance-manifest.json,measurement-run-index.json,verified-sample-analysis.json,final-device-acceptance-summary.json,final-git-source-integrity.json}`、`docs/performance/evidence/v5-ui-recheck-20261121/{ui-recheck-summary.json,logic-assertions.json,targeted-tests-final.log}` |

对照开工前的 `qsj7-src.tgz`、固定 v5 清单和实际差异，6 个已跟踪修改归本批，另外 12 个路径为本批新增。保留三处原始证据目录，即 `docs/performance/evidence/{v5-exact-preflight-20261120T144454Z,v5-exact-run-20261121,v5-ui-recheck-20261121}/`。上表建议提交报告及关键清单、摘要和测试日志。完整 APK、合成库、照片、UI 导出及逐次原始日志继续在本地原路径保存。v5 Exact 目录约 1.3 GiB，提交时逐路径选取，复核清单中指向本地原始材料的引用。 [第七批修改说明](#report-第七批-c6-c7-执行报告)

#### 第八批 · 3 个代码及测试路径

| 范围 | 路径 |
| --- | --- |
| S8 索引、ORM、迁移回归 | `backend/migrations/versions/0010_ai_attempt_time_indexes.py`（新）、`backend/app/db.py`（两个索引声明增量）、`backend/tests/test_migration.py`（新增 0009 升级、重试、降级与记录保留回归） |
| C3/C4 探针 | `docs/performance/evidence-batch8/{sqlite-benchmark.mjs,sqlite-scan.c,sqlite-head.jsonl,sqlite-worktree.jsonl}` |
| S8 复现与审查 | 同一证据目录下的 `postgres-benchmark.py`、`pg-{10000,100000,300000}-{candidates,upgrade}.json`、`tests.txt`、`s8-review.patch`、`s8-review-retest.patch`、`git-before.txt`、`git-after.txt` |
| 报告 | `docs/performance/第八批-C3-C4-S8-执行报告.md` |

C3/C4 的工作区差异只有报告和证据。最终 S8 复验补丁完整覆盖 3 个后端路径。 [第八批修改和复验](#report-第八批-c3-c4-s8-执行报告) · [最终 S8 补丁](../performance/evidence-batch8/s8-review-retest.patch)

#### 第九批 · 20 个代码及测试路径

| 范围 | 路径 |
| --- | --- |
| S4 派发门禁 | `backend/app/{dispatch_gate.py,real_vision_gate.py}`、`backend/tests/{test_dispatch_gate.py,test_real_ai_continuous.py}` |
| S10 请求体 | `backend/app/main.py`、`backend/tests/test_api.py` |
| S11 连接池与线程池 | 调查、合成压测与断连接验证归本批证据。当前生产池和线程配置没有 S11 差异。`backend/app/db.py` 的工作区差异全部归第八批 S8。 |
| S12 传输及 P1-01/P1-04 | `backend/app/{deepseek_transport.py,real_vision_provider.py,worker.py}`、`backend/tests/test_deepseek_pool.py`（新） |
| S13 轮询及 P1-02/P1-03 | `health-ai-app/src/application/{deps.ts,gatewayPolling.ts,jobRunner.ts,recipeAssistant.ts}`、`health-ai-app/src/bootstrap/composition.ts`、`health-ai-app/src/infrastructure/persistence/recipeAiRepository.ts`、`health-ai-app/src/features/recipes/RecipeAssistantDock.tsx`、`health-ai-app/src/features/recipes/useRecipeSession.ts`（只取第九批相对第六批基线的增量）、`health-ai-app/__tests__/{managed-ai-access.test.ts,ui/recipes.test.tsx}` |
| 报告 | `docs/performance/{第九批执行报告.md,第九批-最终人工代码审核报告.md,第九批-最终人工代码审核报告-本轮.md,第九批-S12-S13-P1整改执行报告.md}` |
| 证据 | `docs/performance/evidence-batch9-2026-11-21/` 内现有 143 个未跟踪、未忽略文件。包含原执行、两次 S13 跟进、P1 整改及本机回归。保留各版本及校验清单。提交前将签核与独立复验按实际来源归档。`p1-04/independent-review.md` 仍为交接稿。 |

早期 `batch-files.txt` 有 19 个路径。最终另外包含 P1-02 的 `RecipeAssistantDock.tsx`，用于按操作 ID 停止查询，源码可由整改补丁追溯。 [初始清单](../performance/evidence-batch9-2026-11-21/batch-files.txt) · [整改源码补丁](../performance/evidence-batch9-2026-11-21/p1-remediation/source.patch) · [整改测试补丁](../performance/evidence-batch9-2026-11-21/p1-remediation/tests.patch)

#### 第一至六批遗留、用户原有文件及归属不明项

- 第一至五批相关基础改动已在当前提交历史中。典型例子为 `fadf23a` 中第一批客户端恢复/轮询与第二、三批后端 Worker/Queue，以及 `f31e459` 中第四批 SQLite 和第五批图片处理。第七批在 `mealRepository.ts`、`expoFileOps.ts` 上的差异，第九批在 `worker.py`、`jobRunner.ts`、`composition.ts` 上的差异，均以 HEAD 中的早期实现为基底。
- 第六批开工基线后留在工作区的 13 个已跟踪差异为 `health-ai-app/App.tsx`、`health-ai-app/__tests__/{ai-insights.test.ts,date-floor.test.ts,home-navigation.test.ts,ui/premium-ui.test.tsx,ui/records-injection.test.tsx}`、`health-ai-app/src/app/{screens/AppRouter.tsx,useLocalSnapshot.ts}`、`health-ai-app/src/features/{dashboard/MoonlightHome.tsx,meals/MealResultScreen.tsx,recipes/useRecipeSession.ts,records/RecordsScreen.tsx}`、`health-ai-app/src/ui/qingshi/Texture.tsx`。另有 `health-ai-app/__tests__/ui/{local-snapshot-stability.test.tsx,number-text.test.tsx}` 和 `docs/performance/第六批-C1-C12-React渲染与UI响应结果.md` 未跟踪。13 个文件在第七批开工归档中已有差异。剥离第九批后，`useRecipeSession.ts` 保留第六批的 `useMemo`，并与第七批开工归档逐字节一致。第六批报告也记录人工签核待完成。 [第六批报告](#report-第六批-c1-c12-react渲染与ui响应结果)
- 当前 39 个跟踪差异和 161,535 个非忽略未跟踪文件可归入上述批次及证据集合。历史快照另列 `.kiro/`、`.local-snapshots/`、`.ruff_cache/` 和 `docs/reports/assets/` 等既有本地目录，现有忽略项也包括缓存、构建产物和本地快照。其个人归属未经确认，按既有本地资料保留，排除于三批提交。没有把任何未确认的路径推定为用户所写。 [第九批起始记录](../performance/evidence-batch9-2026-11-21/git-before.txt)

### 3. 原有修改、暂存区与 stash 保留

整理开始时有 39 个已跟踪修改及 22 个折叠未跟踪状态项。展开为 161,535 个未跟踪文件，其中 161,327 个位于 v5 Exact 实机证据目录。暂存区为空，无冲突条目，`git diff --check` 通过。新增本报告后，开始与结束快照核对 HEAD、分支、索引条目、工作区及暂存 diff、stash 对象及顺序，并逐文件核对修改、未跟踪文件及三个证据树中的忽略文件。原有路径共 161,594 个，内容与路径一致。本次仅新增本报告。

额外交叉核对了第八批保留的 v5 Exact 证据 SHA-256 清单，161,345 项全部匹配。P1-04 整改后的历史文件哈希清单 161,553 项也全部匹配。v5 固定源码清单 837 项在隔离归档全部一致。现工作区有 10 个客户端路径因第九批改变，在临时副本剥离第八、九批后，837 项全部匹配。固定 v5 的实机证据覆盖当时叠加前六批的版本。

| 现有 stash | 对象 ID | 只读核对 |
| --- | --- | --- |
| `stash@{0}` · `codex/dependency-audit-2026-11-13` | `6981ecde95ae78b5e4df07d39cf797c27fa0de58` | 119 个跟踪差异，均记录在原索引快照。与本次 39 个跟踪路径无交集。 |
| `stash@{1}` · `round4/wave1` | `f3c8f91eccdb9fdc0e8aa548a4587d925f36fe36` | 117 个跟踪差异，均记录在原索引快照。与本次 39 个跟踪路径无交集。 |
| `stash@{2}` · `ui/orea-redesign` · `mac-2248-v6-wip` | `6f821da1c13d63c7fd60e45e5ea9d804df9746a0` | 13 个跟踪差异、2 个未跟踪文件。与当前差异有 `jobRunner.ts`、`mealRepository.ts`、`expoFileOps.ts` 三个同名路径，另有未跟踪树中的 `clearData.ts` 与当前路径同名。旧 stash 独立保存。 |

三个对象、父对象和顺序与历史记录相符。 [第八批起始 Git 记录](../performance/evidence-batch8/git-before.txt)

### 4. 依赖、重复与遗漏核查

- **第七批内部。** SQLite 启动修复依赖既有 `schema_migrations` 与 `app_settings`，使用版本化修复标记。C7 的原生枚举能力、TS 适配、异步回退、清除恢复和回归应一并提交。沿用现有客户端 schema 13，无新增迁移。第六批与第七批没有同文件增量，但 v5 Exact 的首页和性能证据来自含第六批的快照。从裸 HEAD 单取第七批会改变实机验收对应的源码组合。
- **第八与第九批。** Alembic 链为 `0001…0009 → 0010`，唯一新增修订是第八批 `0010`。S8 索引提升历史查询效率。第九批代码依赖既有表、字段、派发控制和客户端契约，静态核对未发现新增的 `0010` schema 依赖。第九批的 PostgreSQL 验证用的是含第八批的工作区，建议沿这个顺序保留验证基线。第七批客户端 SQLite 与第八批服务端 Alembic 各自独立。
- **第六与第九批。** `useRecipeSession.ts` 同时包含第六批引用稳定化与第九批恢复逻辑。第九批早期补丁以第六批后的文件为上下文，直接在裸 HEAD 应用会混入或丢掉原有实现。S13 还依赖 `RecipeAssistantDock.tsx` 的操作级取消入口，两者与回归一并提交。
- **补丁冲突与重复。** 在临时副本逆序核对，依次剥离 P1-04、P1-01 至 P1-03 的源码与测试、S13 累计跟进、`review-acceptance.patch`、S8 最终复验补丁，六次反向检查均通过。第九批反向后回到 21 个原有跟踪差异，再剥离第八批回到 19 个。旧补丁直接套在当前工作区会因后续修改重叠而失败。S13 的 `s13-foreground-followup/foreground-followup.patch` 与同目录 `cumulative-followup.patch` 字节相同，两处 `network-followup.patch` 也相同。它们用于历史取证，各自保留。重建时采用一条补丁链，每次增量只应用一次。
- **测试及文档。** 各批已知代码回归、基准脚本和执行报告均已定位。历史审查文本仍有待签或待复验措辞，第八、九批当前状态以本次交接为准。第九批 P1-04 的最新独立复验底稿在原临时目录 `/private/tmp/qingshi-p104-review.U0d4QY/`，其中 `s12-before.log`、`s12.log`、`previous-p1.log` 可用来追溯技术结果。负责人签核及独立复验的正式归档尚未定位。 [S13 累计复验](../performance/evidence-batch9-2026-11-21/s13-foreground-followup/复验记录.md) · [审查规程](../CODE_REVIEW.md)

### 5. 建议 Commit 分组与顺序

1. **先明确第六批基线。** 由负责人确认第六批的独立签核和归档安排，保留 13 个跟踪差异、两份新测试及报告的边界。建议在第七至九批之前单独处理第六批。若正式合入基线省略第六批，需要重新核对第七批验收对应的源码组合，并在隔离候选验证第九批的 `useRecipeSession.ts` 增量。本次未验证绕过第六批的候选。
2. **第七批 C6/C7。** 人工签核后，按第 2 节提交 18 个代码、测试、复现路径和列明的关键文档。将原生模块、JS 回退以及清除恢复放在同一提交。
3. **第八批 C3/C4/S8。** 同一提交纳入 `0010`、ORM 声明、迁移回归、执行报告及 16 个证据文件。代码提交与生产迁移分别审批。
4. **第九批 S4/S10/S11/S12/S13。** 按第 2 节提交最终 20 个路径、四份报告和对应证据。以已确认的前置基线取 `useRecipeSession.ts` 的第九批增量。将 P1 整改与对应功能一并提交，避免中间提交暴露待修行为。
5. 本报告可随最终文档归档。当前工作区含跨批文件和大量原始产物，正式操作应采用逐路径和差异块清单，并核对各提交自己的测试与文档引用。

### 6. 剩余风险和阻断项

| 范围 | 状态与影响 |
| --- | --- |
| 第七批 | 人工签核阻断正式合入。校正夹具后的详情页在最后一轮未复验。iOS、旧 APK 回退、Android 实机权限故障、真实触摸 TTI、公网恢复仍未覆盖。双帧代理与大档照片枚举结束是不同事件。清除意图处于 `scan-pending` 时直接降级仍有兼容风险。 |
| 第八批 | C3 照片编辑守卫的历史状态扫描仍为记录下来的 P2，C4 并发写入下真机尾延迟尚无证据。S8 普通建索引会阻塞写入，普通删索引可阻塞读写，生产窗口及实际表负载未经验证。仓库的 `backend/compose.yaml` 和 `backend/ops/hk/compose.yaml` 有启动时 `alembic upgrade head`，含 `0010` 的构建进入相应启动流程前须另有生产迁移授权。 |
| 第九批 | 已接受 P2-01，授权刷新后实际 GET 的前台与取消约束仍存在边界。已接受 P2-02，食谱首轮结束与本地写入跨截止交错时可能多一次 GET，无额外 POST。供应商实际 TLS、香港网络、Android 真机挂起或进程终止后的恢复未测。S12 分块读取依赖 CPython 3.12.14 所验证的私有钩子。 |
| 归档与基线 | 第六批签核及前置基线安排尚待明确。第八、九批批准和第九批独立复验完成目前可追溯至本次明确交接，仓库现有历史报告、底稿和正式签核记录需保持可区分。 |

### 7. 正式 Commit 条件

**按当前工作区及建议顺序，三批整体尚不具备正式 Commit 条件。** 第七批等待人工签核。第八、九批的代码层审批已满足交接要求，正式提交仍需落实前置基线、拆分跨批的 `useRecipeSession.ts` 并核对各自候选快照。第八批生产迁移继续等待独立授权，它与代码提交是两项决策。

本次仅新增此报告，保留暂存区、原有文件、性能证据及三个 stash。未执行 Git 提交、推送、PR、部署、生产连接、真实 DeepSeek 请求或数据库迁移。


---

<a id="report-第八批-c3-c4-s8-执行报告"></a>
## 第八批 C3 / C4 / S8 执行报告

日期 2026-11-21。基准分支 `master`，HEAD `f31e459a73723b912c53fef50d26d34e6f4f661f`。执行依据为 `整合报告的 C3、C4、S8 和 T0 条目`（原链接失效：`../../轻食记_性能审计与代码审查整合报告_2026-11-20.md`）。起始工作区有 19 个已修改文件、12 项未跟踪条目和 3 个 stash，完整记录见 [起始 Git 状态](../performance/evidence-batch8/git-before.txt)。

| 项目 | 实测结果 | 实施决定 |
| --- | --- | --- |
| C3 | 独立前缀探针遍历唯一索引，完整的领取、照片和待确认查询通常先按授权、状态、餐食或照片定位。照片编辑守卫另有一次随已完成历史增长的状态索引遍历。 | 保留 `LIKE`。`GLOB` 的历史表语义有差异，状态索引绕行作为单独的 P2 发现归档。 |
| C4 | 20,000 餐时，最终复测单日看板、详情 P95 为 0.164、0.345 ms。带历史日期的首页和历史失败计数可见规模效应。 | 保留现有查询与详情逐项降级。 |
| S8 | 10 万历史尝试时，三条占用相关查询把尝试表访问降到 4 行，异常熔断降到 60 行。 | T0 追加 `0010`，添加两个时间索引。 |

### C3 · SQLite 前缀与实际索引

用固定 HEAD 的 `migrate` 建文件数据库，使用真实约束、索引、WAL、外键和 `secure_delete`。4,000 / 20,000 餐，每餐五个任务，形成 20,000 / 100,000 个任务。夹具包含历史大写键、`_` 通配符可以匹配到的非下划线键、普通键、`NULL`/坏 JSON、采纳和纠正状态。两轮均使用 macOS arm64。应用探针使用 Node 24.22.1 / SQLite 3.53.4，扫描探针使用项目内 Expo SQLite 3.53.3 源码及 Android 构建选项，在主机编译运行，额外打开 `SQLITE_ENABLE_STMT_SCANSTATUS`。每项 12 次预热和 120 次测量，分位数采用最近排名法。原生扫描探针以实际绑定值展开 SQL，每次重新准备并执行，访问行数来自 `SQLITE_SCANSTAT_NVISIT`。

#### 完整谓词与写法对照

`prefixOnly` 是聚合计数的单列前缀定位探针。 `retired` 执行完整的 `retiredReplaceJob()` 谓词，包括两条带 `json_valid` 防护的 JSON 判断。下表毫秒数取 Expo SQLite 引擎在主机上的实测。结果行是查询输出行数。

| 任务数 | 查询 | 写法 | P50/P95 ms | 结果行 | 扫描节点及访问行数 |
| ---: | --- | --- | ---: | ---: | --- |
| 20,000 | `prefixOnly` | `like` | 0.392/0.512 | 1 | sqlite_autoindex_ai_jobs_2 visits=20000 loops=1 |
| 20,000 | `prefixOnly` | `glob` | 0.008/0.017 | 1 | sqlite_autoindex_ai_jobs_2 visits=600 loops=1 |
| 20,000 | `prefixOnly` | `lowerGlob` | 1.155/1.371 | 1 | sqlite_autoindex_ai_jobs_2 visits=20000 loops=1 |
| 20,000 | `retired` | `like` | 2.718/3.249 | 600 | ai_jobs visits=20000 loops=1 |
| 20,000 | `retired` | `glob` | 0.515/0.627 | 200 | sqlite_autoindex_ai_jobs_2 visits=600 loops=1 |
| 20,000 | `retired` | `lowerGlob` | 3.067/3.449 | 600 | ai_jobs visits=20000 loops=1 |
| 20,000 | `appendGuard` | `like` | 2.579/2.860 | 0 | idx_ai_jobs_state_locked visits=19592 loops=1 |
| 20,000 | `appendGuard` | `appendGuardMealFirst` | 0.004/0.004 | 0 | idx_ai_jobs_meal_created visits=5 loops=1 |
| 100,000 | `prefixOnly` | `like` | 2.439/2.617 | 1 | sqlite_autoindex_ai_jobs_2 visits=100000 loops=1 |
| 100,000 | `prefixOnly` | `glob` | 0.035/0.042 | 1 | sqlite_autoindex_ai_jobs_2 visits=3000 loops=1 |
| 100,000 | `prefixOnly` | `lowerGlob` | 6.021/6.253 | 1 | sqlite_autoindex_ai_jobs_2 visits=100000 loops=1 |
| 100,000 | `retired` | `like` | 13.560/14.356 | 3000 | ai_jobs visits=100000 loops=1 |
| 100,000 | `retired` | `glob` | 2.533/3.205 | 1000 | sqlite_autoindex_ai_jobs_2 visits=3000 loops=1 |
| 100,000 | `retired` | `lowerGlob` | 18.047/19.607 | 3000 | ai_jobs visits=100000 loops=1 |
| 100,000 | `appendGuard` | `like` | 11.997/13.029 | 0 | idx_ai_jobs_state_locked visits=97960 loops=1 |
| 100,000 | `appendGuard` | `appendGuardMealFirst` | 0.004/0.004 | 0 | idx_ai_jobs_meal_created visits=5 loops=1 |

`prefixOnly` 的原样计划为 `SCAN j USING COVERING INDEX sqlite_autoindex_ai_jobs_2`，完整谓词则是 `SCAN j`。直接换固定前缀 `GLOB` 后两者都是 `SEARCH ... (idempotency_key>? AND idempotency_key<?)`，但 10 万档沉没替换任务从 3,000 条变成 1,000 条，其中包括历史大写以及 `replaceXphoto:v1:` 一类命中原 `_` 通配符的键。实际 `officialPhoto()` 取图探针也返回了不同的照片集合。`lower(key) GLOB 'replace?photo:v1:*'` 在夹具与原查询相同，依然逐行扫描，并增加了 SQL 开销。当前迁移未设置 `case_sensitive_like`。 [可见性谓词](../../health-ai-app/src/infrastructure/persistence/jobFilters.ts) [真实迁移](../../health-ai-app/src/infrastructure/persistence/migrations.ts)

#### 真实调用路径复测

同一数据、SQL、运行环境与计时口径。数字为固定 HEAD → 最终工作区重新执行的 P50/P95 ms。这些客户端入口采用相同 SQL。

| 完整 SQL 来源 | 20,000 任务 | 100,000 任务 |
| --- | ---: | ---: |
| `claim [0]` | 0.018/0.035 → 0.018/0.019 | 0.018/0.020 → 0.018/0.046 |
| `hasRunnable [0]` | 0.046/0.048 → 0.045/0.052 | 0.571/0.630 → 0.569/0.615 |
| `pendingCount [0]` | 0.044/0.059 → 0.044/0.047 | 0.667/0.727 → 0.659/0.759 |
| `appendGuard [1]` | 0.006/0.006 → 0.005/0.005 | 0.005/0.007 → 0.005/0.006 |
| `appendGuard [3]` | 2.579/2.860 → 2.049/2.222 | 11.997/13.029 → 12.592/13.766 |
| `pendingAppend [0]` | 0.011/0.012 → 0.011/0.012 | 0.011/0.012 → 0.012/0.018 |
| `pendingReplace [0]` | 0.006/0.007 → 0.006/0.006 | 0.006/0.007 → 0.009/0.016 |
| `officialPhotos [0]` | 0.008/0.008 → 0.008/0.008 | 0.008/0.008 → 0.008/0.010 |

- `claimNextJob` 从 `idx_consents_instance` 和任务主键定位，夹具只匹配 1 条任务。`hasRunnableJobs` 和 `countPendingRecognition` 走状态/锁索引，10 万档访问 1,001 和 1,040 条任务，范围内保留历史退休过滤。
- `officialPhoto` 通过 `idx_ai_jobs_photo(photo_id)` 反查，10 万档两个照片候选共访问 5 条任务。`pendingAppend` 常见分支按餐食索引定位，保留历史多候选时才执行的回退。`pendingReplace` 的任务扫描也按餐食索引执行。
- 照片编辑守卫的第四条 SQL 查该餐有无完成且待确认的追加任务。原计划从 `idx_ai_jobs_state_locked(state=?)` 进入，10 万档访问 97,960 条已完成任务。用仓库已有的 `CASE WHEN state='completed' THEN 1 ELSE 0 END` 形式探测，可让它改走 `idx_ai_jobs_meal_created`，访问 5 行，当前无待确认夹具的结果一致。根因是状态和餐食索引的选择，且候选只改状态谓词。按本批 C3 的修改前提留档。候选的设备收益、历史歧义样本和最坏单餐负载未测。 [追加守卫](../../health-ai-app/src/infrastructure/persistence/appendPhotoRepository.ts) [纠正仓储](../../health-ai-app/src/infrastructure/persistence/replacePhotoRepository.ts) [领取与计数](../../health-ai-app/src/infrastructure/persistence/mealRepository.ts)

完整原生与 Node 查询计划、绑定值和扫描步数见 [HEAD 数据](../performance/evidence-batch8/sqlite-head.jsonl) 与 [工作区复测](../performance/evidence-batch8/sqlite-worktree.jsonl)。

### C4 · 首页、看板、记录与详情

沿用 C3 的真实 DDL 和引擎。400 / 4,000 / 20,000 餐，每日四餐，每餐五个任务。扩展夹具每 20 餐包含一条已被新结果覆盖的历史失败任务。执行实际 `loadLocalSnapshot`、`loadDashboard`、记录数据源的日看板与日期并发读取、`listActiveMeals(50)` 和 `createMealDetailReader.read`。首页采用非内部模式并跳过 Key，详情注入空 Key 实例。每项 12 次预热和 120 次测量，计入应用调用到结果返回，当前批次测量环境为空闲主机。Android 真机端到端、原生桥、SecureStore、渲染、写竞争和连续详情刷新的耗时均未测。

| 入口 | 400 餐 P50/P95 ms | 4,000 餐 P50/P95 ms | 20,000 餐 P50/P95 ms |
| --- | ---: | ---: | ---: |
| `home` | 0.259/0.493 → 0.251/0.305 | 1.058/1.328 → 0.865/0.974 | 4.948/5.545 → 4.598/6.345 |
| `homeWithoutPicker` | 0.184/0.324 → 0.177/0.214 | 0.571/0.849 → 0.499/0.605 | 2.698/3.184 → 3.926/4.712 |
| `dashboard` | 0.127/0.166 → 0.130/0.207 | 0.132/0.183 → 0.130/0.161 | 0.129/0.201 → 0.130/0.164 |
| `records` | 0.170/0.217 → 0.181/0.252 | 0.483/0.646 → 0.484/0.594 | 2.198/2.482 → 2.049/2.201 |
| `diagnosticList` | 0.485/0.687 → 0.499/0.667 | 0.626/0.811 → 0.490/0.528 | 0.511/0.722 → 0.532/0.637 |
| `detail` | 0.278/0.362 → 0.278/0.325 | 0.350/0.459 → 0.271/0.318 | 0.272/0.324 → 0.289/0.345 |

上表为固定 HEAD → 最终工作区复测，应用 SQL 和参数一致。`home` 包含日期选择器所需查询，`homeWithoutPicker` 跳过该组。复测的单次 SQL 数和分项耗时如下。SQL 累计包含准备、执行及 Node 行转换。`首读等待` 为第一项入队到开始执行。其他累计等待含并行入队且重叠的等待，可能高于页面读取总耗时。`JSON.parse` 包括日期数组、纠正及识别 JSON 的 JS 解析，营养映射和聚合体现在总耗时中，未单独计时。总 SQL 数包含事务控制语句。

| 餐数 | 入口 | SELECT / 总 SQL | SQL 累计 P50/P95 ms | 首读等待 P50/P95 ms | 累计等待 P50/P95 ms | JSON.parse P50/P95 ms |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 400 | `home` | 9 / 13 | 0.204/0.241 | 0.002/0.004 | 0.614/0.749 | 0.006/0.007 |
| 400 | `homeWithoutPicker` | 7 / 11 | 0.144/0.168 | 0.001/0.002 | 0.157/0.192 | 0.004/0.004 |
| 400 | `dashboard` | 3 / 5 | 0.105/0.161 | 0.000/0.001 | 0.000/0.001 | 0.004/0.007 |
| 400 | `records` | 4 / 6 | 0.149/0.195 | 0.001/0.001 | 0.134/0.197 | 0.005/0.012 |
| 400 | `diagnosticList` | 1 / 1 | 0.485/0.654 | 0.001/0.001 | 0.001/0.001 | 0.000/0.000 |
| 400 | `detail` | 10 / 12 | 0.227/0.266 | 0.000/0.000 | 0.762/0.967 | 0.005/0.007 |
| 4,000 | `home` | 9 / 13 | 0.812/0.900 | 0.002/0.003 | 1.529/1.722 | 0.015/0.018 |
| 4,000 | `homeWithoutPicker` | 7 / 11 | 0.463/0.531 | 0.001/0.002 | 0.182/0.229 | 0.004/0.005 |
| 4,000 | `dashboard` | 3 / 5 | 0.105/0.129 | 0.000/0.001 | 0.000/0.001 | 0.004/0.004 |
| 4,000 | `records` | 4 / 6 | 0.443/0.536 | 0.001/0.001 | 0.137/0.198 | 0.015/0.017 |
| 4,000 | `diagnosticList` | 1 / 1 | 0.479/0.514 | 0.000/0.001 | 0.000/0.001 | 0.000/0.000 |
| 4,000 | `detail` | 10 / 12 | 0.223/0.267 | 0.000/0.000 | 0.745/0.833 | 0.005/0.006 |
| 20,000 | `home` | 9 / 13 | 4.464/6.126 | 0.006/0.015 | 7.438/10.647 | 0.064/0.096 |
| 20,000 | `homeWithoutPicker` | 7 / 11 | 3.787/4.533 | 0.008/0.012 | 0.509/0.758 | 0.012/0.020 |
| 20,000 | `dashboard` | 3 / 5 | 0.105/0.130 | 0.000/0.001 | 0.000/0.001 | 0.004/0.004 |
| 20,000 | `records` | 4 / 6 | 1.965/2.099 | 0.001/0.001 | 0.161/0.193 | 0.057/0.064 |
| 20,000 | `diagnosticList` | 1 / 1 | 0.519/0.608 | 0.000/0.001 | 0.000/0.001 | 0.000/0.000 |
| 20,000 | `detail` | 10 / 12 | 0.236/0.278 | 0.000/0.000 | 0.782/0.971 | 0.005/0.006 |

- 单日看板的主查询通过 `idx_meals_statistics_date` 定位。首图按 `idx_photos_meal_status` 或餐食索引过滤，`officialPhoto` 按照片索引反查。最新状态和 `activeResultJson` 按 `idx_ai_jobs_meal_created` 读取本餐任务。 `EXISTS` 命中食品索引，JSON 提取和临时排序在受限结果集内执行。20,000 餐时主查询约 0.074/0.098 ms，食物查询约 0.016/0.024 ms。
- `listRecordDates` 范围扫描历史日期索引并聚合为一行。20,000 餐夹具中首页日期查询为 1.827/1.941 ms。扩展夹具在同档还有 1,000 条历史失败任务，`countFailedRecognition` 为 2.397/3.176 ms，走状态索引并按餐食回查最新任务及有效营养。跳过日期选择器的入口仍有这项成本。C4 的规模增长测到了这两条查询，单日看板和单餐详情维持亚毫秒。
- 详情主查询按餐食主键定位。照片计数和列表使用同一可见性条件，分别在 20,000 餐跑出 0.009/0.010 与 0.011/0.012 ms。将计数替换成列表长度需要改动独立的失败降级与菜单依赖。保留两条查询。`useMealDetail` 已按导航、显式重试、数据失效拉取。任务通知已合并且按打开的餐食判断，心跳本身不重读完整详情。 [看板仓储](../../health-ai-app/src/infrastructure/persistence/dashboardRepository.ts) [查询片段](../../health-ai-app/src/infrastructure/persistence/sqlFragments.ts) [详情用例](../../health-ai-app/src/application/mealDetail.ts) [详情失效](../../health-ai-app/src/app/useMealDetail.ts) [队列通知](../../health-ai-app/src/app/useJobQueue.ts)

### S8 · PostgreSQL 历史任务

PostgreSQL 17.4 本机独立实例。只监听临时 Unix socket，固定 `C` locale，禁用 JIT 和并行查询计划。用正式 Alembic 迁移建立 0009，然后构造 10,000 / 100,000 / 300,000 条合成尝试及请求、预留、价格、账本。每档有 500 个用户和 16 条排队请求，历时与状态固定。最近完成窗口中有 4 条尝试，启动时间窗口有 60 条。最近尝试包括正在派发、恰好位于租约边界和已对账记录。夹具同时包含 mock、旧价和合成付费历史，基准 `claim` 走 mock 分支。捕获现行 ORM 语句与参数，查询比较统一使用完整的字面量 SQL。排队领用候选 `SELECT ... FOR UPDATE SKIP LOCKED` 在合成事务中执行。100 次有效样本和 12 次预热计入本机数据库往返与行读取，另录 `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`。计时范围截止到四条查询的结果返回，线上负载、连接池通用预备计划、写入开销和真实供应商均未测。

| 现行 SQL | 10,000 条 P50/P95 ms | 100,000 条 P50/P95 ms | 300,000 条 P50/P95 ms |
| --- | ---: | ---: | ---: |
| `claim_active` | 0.388/0.478 → 0.123/0.217 | 3.292/3.556 → 0.632/0.715 | 12.629/23.098 → 2.614/3.815 |
| `claim_candidate` | 0.510/0.590 → 0.253/0.362 | 3.391/3.683 → 0.744/0.846 | 12.840/22.129 → 2.396/3.356 |
| `dispatch_active` | 0.393/0.519 → 0.121/0.183 | 3.261/3.422 → 0.613/0.683 | 12.946/21.389 → 1.984/2.433 |
| `anomaly` | 0.683/0.788 → 0.398/0.512 | 2.538/2.690 → 0.086/0.106 | 8.815/9.150 → 0.089/0.096 |

表内比较为同一合成库由 0009 原地升级至最终 0010 前后。计划中的尝试表访问次数如下。实际访问数按 `(Actual Rows + Rows Removed by Filter) × Actual Loops` 统计。

| 查询 | 0009 节点 | 尝试表访问 10k / 100k / 300k | 0010 节点 | 尝试表访问 10k / 100k / 300k |
| --- | --- | --- | --- | --- |
| `claim_active`、`claim_candidate`、`dispatch_active` | `Seq Scan ai_attempts` | 10,000 / 100,000 / 300,000 | `Index Scan ix_ai_attempts_finished_at` | 4 / 4 / 4 |
| `anomaly` | `Seq Scan ai_attempts` | 10,000 / 100,000 / 300,000 | `Index Scan ix_ai_attempts_started_at` | 60 / 60 / 60 |

- `dispatch()` 已通过 `count(*)` 和 `count(*) FILTER (...)` 一次取全局与用户占用。 `claim()` 先算全局占用，阈值触发即跳过候选，再在后续语句用阻塞用户名单筛候选。合并 CTE 会共享语句快照、租约截点并移除现有的应用层提前返回。按要求保留这几个语义边界。 `NOT IN` 两侧已有用户 ID 非空条件。把 `occupying()` 内的正向 `IN` 改成相关 `EXISTS` 的候选在 10 万、30 万档仍为同族计划，收益未确立。 [队列实现](../../backend/app/queue.py)
- `claim` 的价格筛选走预留主键联接。单字段 `price_version` 候选在 10k 异常查询被选中，但 100k 和 300k 档未被相关查询采用。大档 `started_at` 先缩到 60 条，经预留主键查找；10k 档计划仍扫描 10,016 条预留。带 `request_id` 的覆盖型 `finished_at` 只带来小幅差异。加入 `ai_requests(state,reconciled_at,error_code)` 的单独候选无法消除尝试表扫描。最终保留两个单字段时间索引。30 万档占用计算仍检查约 15,004 行请求的状态和对账条件，耗时继续随这部分历史增长。候选索引和 SQL 的明细见 [10k](../performance/evidence-batch8/pg-10000-candidates.json)、[100k](../performance/evidence-batch8/pg-100000-candidates.json)、[300k](../performance/evidence-batch8/pg-300000-candidates.json)。
- 终版计划与升级证据见 [10k](../performance/evidence-batch8/pg-10000-upgrade.json)、[100k](../performance/evidence-batch8/pg-100000-upgrade.json)、[300k](../performance/evidence-batch8/pg-300000-upgrade.json)。三档升级分别为 11.090、28.734、143.556 ms，无竞争。每档从旧库升级、再次升级、再回滚至 0009。请求、尝试、预留、账本、价格和预算六张表的行数与有序摘要一致，四条查询结果一致，索引集合恢复。升级及回滚之后，合成账本篡改探针均被现有约束触发 SQLSTATE `23000`。
- [0010 迁移](../../backend/migrations/versions/0010_ai_attempt_time_indexes.py)只增删两个 B-tree 索引。[ORM](../../backend/app/db.py)同步两个索引声明。[后端迁移回归](../../backend/tests/test_migration.py)覆盖 SQLite 0009 带记录升级、重复升级、索引建到一半和降级到一半的重试及数据保留。0001–0009 及队列语句与基准逐字节一致。预算、发送次数、结算、幂等、租约和 fence 继续走现有实现。

### T0 审查与复验

固定基准同上。送审快照 SHA-256 为 `2b4334509926818a6f4fce5cb95ef98289244b0d5d28880199a2abcd2db0e869`，修复后快照为 `0570a6556ef34d6ed4779653a07e2fa3d267e3e6cc54fc37124611e61c8e4072`。两个独立会话分别按仓库标准和整合报告规格核对。 [送审补丁](../performance/evidence-batch8/s8-review.patch) [复验补丁](../performance/evidence-batch8/s8-review-retest.patch)

| 审查 | 初审发现 | 复验 |
| --- | --- | --- |
| 标准 / T0 | P1。SQLite 可能在 Alembic 版本记录前已持久化第一条建索引或删索引，导致重跑报索引已存在或缺失。 | 用 `IF NOT EXISTS` / `IF EXISTS` 吸收这个迁移的部分执行状态。新增的 SQLite 旧库回归先红后绿。原审查者在第二条 DDL 前、第二条后且版本记录前分别注入异常，升级和降级四种失败重试全部通过。另核对 PostgreSQL 的索引与版本更新仍在同一事务。P0/P1 均为 0。 |
| 规格 / T0 | P2。照片编辑守卫可用餐食索引避开状态历史遍历。还指出原始 C4 探针缺少记录页联合读取和诊断列表。 | P2 按 C3 前提留档。独立重跑扩展的 C4 取数探针，核对最终迁移补丁、三个规模的计划、账本防写及摘要，并执行 SQLite 部分 DDL 回归。P0/P1 均为 0。 |

以上为独立 AI 审查与原审查者复验。正式合入所需的人工逐行核对待签。 [仓库审查要求](../CODE_REVIEW.md#54-ai-辅助审查的边界)

### 自动化门禁

- 客户端 `npm run verify` 退出码 0。类型、Lint、架构、秘密扫描和生产 Bundle 审计通过。Node 877 通过、2 跳过，Jest 41 套件 / 397 用例通过。
- 后端缺少 `uv`，旧虚拟环境的 Python 符号链接已失效。使用临时 CPython 3.12.14 venv，通过 `.pth` 引用现有后端依赖，未改动仓库里的 Python 环境。 `python -m pytest -q` 在 SQLite 上 314 通过、26 跳过；连隔离 PostgreSQL 17.4 时 340 通过。两轮均为 7 条依赖警告。 `ruff 0.11.8 check app tests migrations ops` 通过。 [门禁摘要与回归红灯](../performance/evidence-batch8/tests.txt)

### 剩余风险与回滚

- PostgreSQL 普通 `CREATE INDEX` 持有表级 `SHARE` 锁，构建期间阻塞尝试表写入；普通 `DROP INDEX` 持有 `ACCESS EXCLUSIVE` 锁，会阻塞读写。已实测无竞争合成库时长。部署环境表规模、活动事务等待、上线窗口和新增索引的写入成本未测。 [PostgreSQL 17 CREATE INDEX](https://www.postgresql.org/docs/17/sql-createindex.html#SQL-CREATEINDEX-CONCURRENTLY) [DROP INDEX](https://www.postgresql.org/docs/17/sql-dropindex.html)
- 分支只含工作区文件。对已升级的库，可在实际获准的维护窗口执行 `alembic downgrade 0009` 移除两个索引并恢复 0009。只回滚应用代码时，这两个普通索引与 0009 代码兼容。两种方向的索引变更和历史保留已用独立合成库验证。C3/C4 保留现有 SQLite 应用 schema，客户端无需迁移。
- 主机 SQLite 结果与单日四餐、固定任务分布对应。真机延迟、并发写入期间的首页和详情尾延迟，以及照片编辑守卫的设备收益均未测。PostgreSQL 未测通用预备计划、生产负载和真实发送。

### 复现与 Git 状态

- SQLite：从仓库根目录运行 `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON docs/performance/evidence-batch8/sqlite-benchmark.mjs`。也可将 `QINGSHI_BATCH8_APP` 指向固定 HEAD 的客户端导出目录。要重现原生扫描统计，把 [C 探针](../performance/evidence-batch8/sqlite-scan.c) 与 `node_modules/expo-sqlite/vendor/sqlite3/sqlite3.c` 一起编译，采用该包 `android/build.gradle` 所列默认定义并追加 `-DSQLITE_ENABLE_STMT_SCANSTATUS=1`，将二进制路径设为 `QINGSHI_BATCH8_SQLITE_SCAN`。
- PostgreSQL：在隔离的本地合成环境里，从 `backend/` 执行 `PYTHONPATH=. python ../docs/performance/evidence-batch8/postgres-benchmark.py <输出.json> --size 100000 --upgrade 0010`。 `QINGSHI_BATCH8_PG` 指定本机 Unix socket 上的空测试库，脚本校验数据库名和 socket 路径。Alembic 配置使用合成 `MOCK_ACCESS_TOKEN` / `AUTH_PEPPER` 及 `ENVIRONMENT=test PROVIDER=mock`。候选比较用 `--probes` 代替 `--upgrade 0010`。使用已锁定的后端依赖。
- 最终 HEAD 和分支与起始记录一致。已有未提交文件与 3 个 stash 保留。第七批 v5 Exact 证据目录 161,345 个文件逐一计算 SHA-256，起始和最终清单完全一致，清单 SHA-256 为 `e6361aaa31869a9268542fc8f153f2137afe15d0f70aa09e23f3eadc45979060`。本批后端变更与报告均在工作区，未提交、推送、部署或发起真实 DeepSeek 请求。未进入第九批。 [最终 Git 状态](../performance/evidence-batch8/git-after.txt)

#### 本轮暂存检查补充

两份原始审查补丁均保持原样，工作区与 Git 索引内容逐字节一致：`s8-review.patch` 的 SHA-256 为 `2b4334509926818a6f4fce5cb95ef98289244b0d5d28880199a2abcd2db0e869`；`s8-review-retest.patch` 的 SHA-256 为 `0570a6556ef34d6ed4779653a07e2fa3d267e3e6cc54fc37124611e61c8e4072`。每份原件第 14、15 行各有一个由空格构成的空白行，因此整批 `git diff --cached --check` 会报告这四处尾随空白。两份补丁均通过只读 `git apply --stat` 和 `git apply --numstat` 解析检查，分别描述三个 S8 文件的审查前后差异。对其余 18 个暂存路径逐个执行 `git diff --cached --check` 均通过。该例外只涉及原始补丁证据；没有规范化或覆盖原件。


---

<a id="report-第九批执行报告"></a>
## 轻食记第九批性能优化与代码审查

2026-11-21 · 本地隔离验证 · 待人工审核

### 1. 执行摘要

S4、S10、S12、S13 已在现有代码上实施并验证。S11 完成独立 PostgreSQL 的连接池调查、并发压测和断连接对照，生产连接池、线程池与部署配置保持现状。两轮独立审查发现的 P0/P1 已整改并有定向回归。真实 DeepSeek 请求、真实识别、真实任务执行和供应商费用均为零。

### 2. Git 基线与保留情况

| 项目 | 开始 | 结束 |
|---|---|---|
| 分支 | `master` | `master` |
| HEAD | `f31e459a73723b912c53fef50d26d34e6f4f661f` | 同起始 |
| 已修改的跟踪文件 | 21 | 38 |
| 未跟踪项，按 `git status --short` 折叠目录 | 16 | 19 |
| 暂存变更 | 0 | 0 |
| stash | 3 | 3 |

第八批报告历史计数是 19 个已修改文件、12 个未跟踪项。第九批开工时用当前工作区作为性能基线。起始快照保存时新证据目录已经创建，原有未跟踪项计数已剔除该目录。20 份原有跟踪差异逐文件一致，唯一同时涉及本批的 `useRecipeSession.ts` 保留原有 `useMemo` 修改。第七批 v5 Exact 的 161,345 个文件与第八批留存的 SHA-256 清单核对一致。第八批证据和旧 stash 保留。 [起始快照](../performance/evidence-batch9-2026-11-21/git-before.txt) · [保留核验](../performance/evidence-batch9-2026-11-21/preservation.txt) · [修改清单](../performance/evidence-batch9-2026-11-21/batch-files.txt) · [最终状态](../performance/evidence-batch9-2026-11-21/git-after.txt)

### 3. 五项任务

#### S4 · Dispatch Gate

每次权威检查仍从打开的文件读取有限字节。缓存命中跳过 UUID 或策略 JSON 解析，以 inode、大小、权限、时间戳及原始字节共同验证，覆盖原地修改、原子替换、删除、权限错误和粗粒度时间戳。策略逐次校验部署 epoch 与审核有效期。数据库身份只在同一 PostgreSQL 事务、同一 epoch 内短暂复用，最长 1 秒。事务切换、连接失效或到期重新查询。Mock 发送边界测试覆盖热缓存后的文件删除、权限变化、损坏和策略过期，异常时拒绝派发。

同事务三次检查的身份查询由 900 降至 300，实际 admission 为 2→1，跨事务 Mock worker 为 5→5。后两者各只测一次，查询次数可核对，耗时分位数仅作明细。 [分项补丁](../performance/evidence-batch9-2026-11-21/review-s4-final.patch) · [后端复验](../performance/evidence-batch9-2026-11-21/backend-deadline-retest.log)

#### S10 · HTTP 请求体

原中间件聚合分块、拼接完整请求，再通过 Starlette 私有属性重放。现由 ASGI 对单一合法 Content-Length 预检，对实际收到的每块计数，由 FastAPI 自行读取及缓存请求体。请求体仍是 7 MiB 上限、超限 413。带副作用的无声明请求体路由先通过限制检查，文档路由和重定向也不能提前提交响应。日志保留状态码和请求 ID，不记录请求内容。定向覆盖无效、声明偏小或缺失的 Content-Length、分块、断开、框架重读和 413。每轮的 5 次顺序和 20 次并发鉴权大图均返回 202，并发 Python 跟踪分配峰值下降。生产 RSS 和实际 HTTP 代理解析未测。 [分项补丁](../performance/evidence-batch9-2026-11-21/review-s10-final.patch) · [ASGI 回归](../performance/evidence-batch9-2026-11-21/backend-review-retests.log)

#### S12 · DeepSeek TLS

运行依赖没有 httpx 或 urllib3，采用现有标准库 HTTPS 与四槽连接池，空闲连接取用时检查 20 秒上限及 socket 状态。固定目标、证书验证、TLS 1.2 最低版本、响应字节上限与请求超时保留。取得槽位、冷连接和读写分别受剩余期限约束。超时的系统 DNS 可能在后台完成，实际被占用的槽位持续计入上限，连接线程不发送 HTTP。仅完整、定界且仍连接的 200 响应允许复用；断开、中间状态、截断和超限响应弃用连接。POST 无自动重发，worker 正常关闭时回收空闲连接。所有基准使用本机 TLS socketpair 和临时证书，真实验证拒绝未信任证书。8 并发的 P95 上升，生产 RTT 与供应商 Keep-Alive 行为未测。 [分项补丁](../performance/evidence-batch9-2026-11-21/review-s12-final.patch) · [连接池复验](../performance/evidence-batch9-2026-11-21/backend-deadline-retest.log)

#### S13 · 客户端任务轮询

基线已经有退避，上限是 2 秒。此次保留识别 750 ms 和食谱 500 ms 的起始间隔，将上限提高到 3 秒。状态变化重置间隔。稳定等待场景下，识别 60 秒的 GET 从 31 次降至 22 次，食谱 30 秒从 18 次降至 13 次。终态、取消及页面退出停止对应读取，后台暂停新轮询。回前台后识别沿用已有持久化操作恢复。食谱在活跃会话内保留原操作，初次等待完成后可在回前台的 30 秒恢复窗口内继续 GET，短暂断网或服务端处理中可继续退避。到点仍在途的 GET 交给恢复阶段等待一次结果，测试断言没有重复 GET 或 POST。常规食谱轮询保留原有 30 秒终点查询。未验证真机 OS 挂起或进程被杀后的食谱恢复。 [分项补丁](../performance/evidence-batch9-2026-11-21/review-s13-acceptance.patch) · [模拟时钟复验](../performance/evidence-batch9-2026-11-21/client-background-deadline.log)

#### S11 · 数据库连接池与线程池

本机 PostgreSQL 17.4 的 `max_connections=100`，应用的 QueuePool 为 `pool_size=5`、`max_overflow=10`、`pool_timeout=30s`。测得 AnyIO 默认 40 个线程令牌。仓库两份 Compose 的 API 命令均以同一 Uvicorn 进程启动，未配置多个 worker，实际生产进程与数据库规格未现场核验。受保护的已完成任务 GET 每次顺序取用两次连接，分别在 `Auth.current` 与 `Queue.access_operation`，认证 Session 在业务查询开始前归还。一次取用的改法需要重新验证认证边界与事务持有时长，本批保留既有路径。

16／40／64 并发的最高 checked-out 均为 15。40 并发时进入阻塞取连接分支的样本 P95 为 19.109→18.449 ms，64 并发为 21.050→28.090 ms。前后各 363 次受保护 GET 均为 200。等待分位数只对进入该取连接分支的样本统计，不包含 pre-ping 或线程令牌等待。断开空闲 DBAPI 连接后，启用 pre-ping 可恢复首条查询，关闭则首条查询失败并使连接失效，支持保留 pre-ping。执行计划只命中一条小型夹具记录。生产建议先收集活跃数据库角色的连接峰值、ECS 容量和请求到达率，再将 API worker、队列 worker、迁移和运维所需连接纳入同一预算。 [SQL 计划前](../performance/evidence-batch9-2026-11-21/postgres-explain-pre.json) · [SQL 计划后](../performance/evidence-batch9-2026-11-21/postgres-explain-post.json)

### 4. 测试与退出码

| 门禁 | 修改前 | 修改后 |
|---|---|---|
| 后端 SQLite 全量 `python -m pytest -q` | 314 通过、26 跳过，退出 0 | 346 通过、27 跳过，退出 0 |
| 后端 PostgreSQL 全量 `python -m pytest -q` | 本批完整基线未测 | 373 通过，退出 0 |
| 客户端 `npm run verify` | Node 877 通过、2 跳过，Jest 397 通过，退出 0 | Node 879 通过、2 跳过，Jest 398 通过，退出 0 |
| Ruff、19 条跨端契约断言 | 本批单独基线未测 | 两命令退出 0 |
| 生成的 OpenAPI | SHA-256 `90597279…` | 相同 |
| 前后性能脚本 | 退出 0 | 退出 0 |
| `git diff --check` | 未测 | 退出 0 |

客户端完整门禁含类型、Lint、架构、秘密扫描和正式 Bundle 审计。中间运行保留：策略过期用例首次将时钟推进到 lease 也已失效，复验改用还在 lease 内的短策略；一次客户端模拟时钟在异步初始化前推进导致测试停滞，中断后修复并重新运行。 [后端基线](../performance/evidence-batch9-2026-11-21/backend-before.log) · [SQLite 全量](../performance/evidence-batch9-2026-11-21/backend-sqlite-verified.log) · [PostgreSQL 全量](../performance/evidence-batch9-2026-11-21/backend-postgres-verified.log) · [Ruff 和契约](../performance/evidence-batch9-2026-11-21/backend-static-verified.log) · [客户端基线](../performance/evidence-batch9-2026-11-21/client-before.log) · [客户端全量](../performance/evidence-batch9-2026-11-21/client-acceptance.log) · [OpenAPI](../performance/evidence-batch9-2026-11-21/openapi-verified.log)

### 5. 独立审查

两个独立代理按固定快照分别核对需求和反向边界，并对修复复验。P0 涉及 TLS 中间响应的复用，已修复。P1 涉及后端超限响应、空闲连接关闭、冷连接和客户端截止时间、后台结果恢复与文件缓存失效，均有回归。P2 涉及实际任务路径的性能证据及联网恢复，已补齐。P3 审查分项体量通过按任务拆分处理。项目负责人审核待执行。 [审查细目](../performance/evidence-batch9-2026-11-21/independent-review.md) · [审查前补丁](../performance/evidence-batch9-2026-11-21/review-snapshot.patch) · [验收补丁](../performance/evidence-batch9-2026-11-21/review-acceptance.patch)

### 6. 性能对比

| 本地实测 | 修改前 | 修改后 |
|---|---:|---:|
| S4 同事务三次检查 P50／P95，300 组 | 0.348／0.509 ms | 0.217／0.258 ms |
| S4 同事务身份查询，300 组 | 900 | 300 |
| S10 鉴权大图 4 并发 P50／P95，20 次 | 86.546／98.175 ms | 86.906／100.135 ms |
| S10 鉴权大图 4 并发峰值，tracemalloc | 198,295,864 B | 86,949,025 B |
| S10 声明超限 4 并发峰值，20 次 | 29,868,106 B | 174,934 B |
| S10 无声明超限 4 并发峰值，20 次 | 30,154,202 B | 29,321,266 B |
| S12 顺序 40 次握手数、P50／P95 | 40，0.745／0.937 ms | 1，0.192／0.267 ms |
| S12 8 并发共 40 次握手数、P50／P95 | 40，2.629／3.622 ms | 4，0.851／8.948 ms |
| S13 模拟时钟，识别／食谱稳定等待 GET | 31／18 | 22／13 |
| S11 40 并发 GET P50／P95、最高 checked-out | 38.788／59.710 ms，15 | 34.912／40.863 ms，15 |

前后各 80 个健康 TLS 请求全部返回 200。鉴权大图各 25 次返回 202。超限各组全为 413。S11 并发样本无 503，池参数未变，延迟差异不能归因于池调优。端到端真机延迟、生产 CPU/RSS、线上错误率和流量未测。基准脚本使用固定代码、合成数据、Mock Provider、本机 Unix socket 和 TLS socketpair。早期尝试的退出码和标准错误也随附。 [脚本](../performance/evidence-batch9-2026-11-21/benchmark.py) · [修改前原始数据](../performance/evidence-batch9-2026-11-21/timings-pre.jsonl) · [修改后原始数据](../performance/evidence-batch9-2026-11-21/timings-post.jsonl)

### 7. 剩余验证

线上应补采 DB 总容量、工作进程和连接池压力，再判断是否调参。TLS 需要真实网络 RTT 下验证池排队和空闲回收，尤其是本地并发 P95 的回升。客户端需真机核对后台挂起、恢复和网络切换。食谱恢复窗口到期、关闭面板、账号切换或进程结束后仍沿用原有不确定状态，未添加跨进程自动恢复或重发。

### 8. 最终 Git 状态

本批没有 Git 提交、推送、部署、香港迁移或生产配置改动。补丁与证据留在当前工作区，等待人工审核。 [最终 Git 快照](../performance/evidence-batch9-2026-11-21/git-after.txt)


---

<a id="report-第九批-s12-s13-p1整改执行报告"></a>
## 轻食记第九批 S12 / S13 P1 整改执行报告

2026-11-21（北京时间）

三个 P1 已完成开发整改，定向回归、后端全量和客户端完整门禁均通过。**等待原审查者复验，不代表已经达到合入标准。** P2-01 保留。

### 1. Git 基线

| 项目 | 记录 |
| --- | --- |
| 工作区 | `/Users/initial512/Desktop/AI健康APP` |
| HEAD、分支 | `f31e459a73723b912c53fef50d26d34e6f4f661f`，`master`，均与审核基线一致 |
| 开始与结束 | 开始为 38 个已修改跟踪文件、21 个未跟踪项，结束为 39 个已修改跟踪文件、22 个未跟踪项。均无暂存改动。新增的跟踪文件差异是食谱界面，新增的未跟踪项是本执行报告 |
| 原有改动 | 本轮仅修改 4 个源码文件、3 个既有测试文件及指定的审核报告。新增本执行报告和复验证据。其余 33 个原有跟踪差异逐字节相同，既有未跟踪迁移文件内容一致，原有未跟踪路径仍在 |
| stash 对象 ID | `6981ecde95ae78b5e4df07d39cf797c27fa0de58`、`f3c8f91eccdb9fdc0e8aa548a4587d925f36fe36`、`6f821da1c13d63c7fd60e45e5ea9d804df9746a0`，前后内容标识与顺序一致 |

[开始状态](../performance/evidence-batch9-2026-11-21/p1-remediation/git-before.txt) · [结束状态](../performance/evidence-batch9-2026-11-21/p1-remediation/git-after.txt) · [保留核对](../performance/evidence-batch9-2026-11-21/p1-remediation/preservation.log) · [源码增量](../performance/evidence-batch9-2026-11-21/p1-remediation/source.patch) · [测试增量](../performance/evidence-batch9-2026-11-21/p1-remediation/tests.patch)

### 2. P1-01 · S12 拒绝未完整结束的分块响应

- **原始触发** Python 3.12 的 HTTP 客户端读取分块 200 的 trailer 时允许 EOF 结束读取。原先传输层用响应读到结束作为回池条件，分块头和正常正文之后的截断可能被判为成功。 [本机 Python 3.12.14 标准库检查](../performance/evidence-batch9-2026-11-21/p1-remediation/python-http-client.log)
- **变更** `backend/app/deepseek_transport.py:31,223,269` 为真实 HTTPS 连接选用严格的响应子类。有界读取 trailer 并确认最后的 CRLF 空行后才设完整标记。提前 EOF 抛出 `IncompleteRead`，传输层不返回正文，关闭响应和连接并归还槽位。固定 Content-Length 的短读检查继续生效。完整固定长度和分块响应仍可复用；供应商解码入口、派发门禁、超时不重发语义沿用现有路径。
- **红绿证据** 修复前新增矩阵 2 失败、3 通过；失败场景为 trailer 行截断以及缺少 trailer 结束空行。修复后 5 个新增用例均通过，连接池文件共 14 通过。每种异常连续执行 5 次，验证连接关闭、四槽未泄漏且下一独立操作只发送一次。 [修复前](../performance/evidence-batch9-2026-11-21/p1-remediation/p1-01-before.log) · [修复后](../performance/evidence-batch9-2026-11-21/p1-remediation/p1-01-after.log)

### 3. P1-02 · S13 按操作 ID 保留食谱恢复

- **原始触发** 第一条食谱恢复未结束时发送第二条，原界面会中止唯一恢复句柄。第二条即使被拒绝，第一条的终态也无法再显示。
- **变更** `health-ai-app/src/application/recipeAssistant.ts:37,126` 在可恢复结果上返回原操作 ID。 `health-ai-app/src/features/recipes/useRecipeSession.ts:29–105` 按操作 ID 管理独立恢复句柄，终态原位替换对应提示。已完成的对话历史按问题原顺序读取。 `RecipeAssistantDock.tsx:132–138` 提供单条「停止查询这条推荐」，只停止客户端对指定操作的跟踪。关闭整个会话仍清理该会话的所有句柄。账号作用域及结果写入检查沿用原路径。
- **红绿证据** 修复前两项 UI 复现都观察到旧操作被 abort。修复后新增 3 个 Jest 用例通过，其中包含逐条取消。另有 1 个 Node 集成用例验证两次 POST 的 operation ID 不同，每个 ID 仅提交一次，新任务被拒绝后旧任务成功、失败、取消分别写自己的记录，切换账号后的迟到结果不写入。 [修复前](../performance/evidence-batch9-2026-11-21/p1-remediation/p1-02-before.log) · [食谱 UI 全量](../performance/evidence-batch9-2026-11-21/p1-remediation/p1-02-after.log) · [操作 ID 与账号集成证据](../performance/evidence-batch9-2026-11-21/p1-remediation/reproduce.log)

### 4. P1-03 · S13 暂时性 503 后继续 GET

- **原始触发** POST 已提交，首次或恢复中的 GET 得到 503。旧逻辑只按状态码 0 重试，导致恢复句柄丢失或窗口提前结束。
- **变更** `health-ai-app/src/application/recipeAssistant.ts:44,89–128,140–164` 将查询时的 500、502、503、504 与已有网络异常同样处理。初次轮询中断进入已有的 30 秒恢复流程。恢复中断按原 ID 和现有 500 ms 起步、3 秒封顶的退避继续。401、403、410 退出查询，仍保持原状态语义。显式取消与 30 秒截止均收尾。分类仅用于查询，POST 提交次数和错误处理沿用原路径。
- **红绿证据** 修复前首次和恢复中的 503 各 3 个终态用例均失败。修复后 11 个新增用例通过，覆盖两个时间点下的成功、失败、服务器取消，以及 401、403、410、显式取消和到期。每个用例检查 POST 恰为一次。 [修复前](../performance/evidence-batch9-2026-11-21/p1-remediation/p1-03-before.log) · [修复后](../performance/evidence-batch9-2026-11-21/p1-remediation/p1-03-after.log) · [独立脚本运行](../performance/evidence-batch9-2026-11-21/p1-remediation/reproduce.log)

### 5. P2-01 剩余风险

**保留。** 账号 token 刷新后实际发出 GET 的前台与取消约束仍未下传。识别轮询的同 ID 重叠读取仍有先前的边界风险。本轮调整限于食谱的已完成 GET 错误分类和各 operation ID 的恢复句柄。单条操作仍顺序读取，初次等待超时仍接手原在途 GET。不同操作可各自恢复，各自只处理自身结果。没有修改 `gatewayPolling.ts`、账号授权传输或识别轮询。

### 6. 验证记录与复验命令

新增 **20 个测试用例**，其中后端 5 个、Node 12 个、Jest 3 个。修复后三个 P1 的原始复现全部通过。在下列完整运行中未见原有测试回归。

| 命令或环境 | 结果与退出码 |
| --- | --- |
| `cd backend && uv run pytest -q` | 本机缺少 uv，退出 127。 [日志](../performance/evidence-batch9-2026-11-21/p1-remediation/uv-pytest.log) |
| `cd backend && uv run ruff check app tests migrations ops` | 本机缺少 uv，退出 127。 [日志](../performance/evidence-batch9-2026-11-21/p1-remediation/uv-ruff.log) |
| `cd backend && env -u QINGSHI_AUTH_TEST_DATABASE PYTHONDONTWRITEBYTECODE=1 /private/tmp/qingshi-b8-python/bin/python -m pytest -p no:cacheprovider -q` | SQLite 351 通过、0 失败、27 跳过，退出 0。 [日志](../performance/evidence-batch9-2026-11-21/p1-remediation/backend-sqlite.log) |
| 同一 Python 命令，`QINGSHI_AUTH_TEST_DATABASE` 指向新建临时 Unix socket | PostgreSQL 378 通过、0 失败、0 跳过，退出 0。首次沙箱启动的共享内存权限不足，退出 1，随后以本机 Unix socket 模式启动并在测试后关闭，启动和关闭均退出 0。 [启动失败](../performance/evidence-batch9-2026-11-21/p1-remediation/postgres-init.log) · [隔离启动](../performance/evidence-batch9-2026-11-21/p1-remediation/postgres-start.log) · [完整测试](../performance/evidence-batch9-2026-11-21/p1-remediation/backend-postgres.log) · [关闭](../performance/evidence-batch9-2026-11-21/p1-remediation/postgres-stop.log) |
| `cd backend && ./.venv/bin/ruff check --no-cache app tests migrations ops` | Ruff 0.11.8 全通过，退出 0。 [日志](../performance/evidence-batch9-2026-11-21/p1-remediation/ruff.log) |
| `cd health-ai-app && npm run verify` | Node 893 通过、0 失败、2 跳过，Jest 41 套件、401 通过，含类型、Lint、架构、秘密扫描和正式 Bundle 审计，退出 0。首轮类型收窄错误退出 2，修正后从头通过。 [首轮](../performance/evidence-batch9-2026-11-21/p1-remediation/client-verify-typecheck-initial.log) · [最终](../performance/evidence-batch9-2026-11-21/p1-remediation/client-verify.log) |
| `git diff --check HEAD` 与源码、测试增量的 `git apply --reverse --check` | 均退出 0。 [保留核对](../performance/evidence-batch9-2026-11-21/p1-remediation/preservation.log) |

在仓库根目录运行独立脚本。参数 `s12`、`s13-session`、`s13-503` 可单独复验。uv 和项目虚拟环境不可用时，将 `P1_PYTHON` 指向安装项目锁定依赖的隔离 Python。需要复核红灯时，只在隔离副本中基于本轮前快照保留测试增量，分别运行三个参数。 [复现脚本](../performance/evidence-batch9-2026-11-21/p1-remediation/reproduce.sh) · [运行日志](../performance/evidence-batch9-2026-11-21/p1-remediation/reproduce.log)

```bash
bash docs/performance/evidence-batch9-2026-11-21/p1-remediation/reproduce.sh all
```

### 7. 安全边界

| 项目 | 结果 |
| --- | --- |
| 真实 DeepSeek 请求 | 0 次。传输回归用本机 socketpair，应用回归用 Mock/Fixture |
| 香港生产连接 | 否 |
| 数据库迁移和正式 App／gatewaytest 数据修改 | 否。迁移回归仅在临时测试库中执行 |
| 修改预算、收费、账本、认证、结构、Worker 派发门禁或真实请求重试策略 | 否 |
| Commit、Push、PR、部署 | 否 |
| S4、S10、S11 实现 | 本轮无差异 |

### 8. 独立复验状态

**等待原审查者复验，不代表已经达到合入标准。** 应以本轮增量补丁和各 P1 的定向证据复验。生产验证与部署仍需单独批准。

### 9. P1-04 · S12 分块响应严格定界（2026-11-21）

**开发整改已完成，等待发现 P1-04 的原审查者独立复验。** 本轮开发验证未发现新的 P0/P1。合入结论由独立复验和项目负责人流程决定。

#### Git 基线与历史保留

- 工作区为 `/Users/initial512/Desktop/AI健康APP`。开始和结束均为 `master`，HEAD 为 `f31e459a73723b912c53fef50d26d34e6f4f661f`。前后均有 39 个跟踪文件修改、22 个未跟踪状态项，暂存区为空。三个 stash 按原顺序保存，分别为 `6981ecde95ae78b5e4df07d39cf797c27fa0de58`、`f3c8f91eccdb9fdc0e8aa548a4587d925f36fe36`、`6f821da1c13d63c7fd60e45e5ea9d804df9746a0`。 [开始状态](../performance/evidence-batch9-2026-11-21/p1-04/git-before.log) · [结束状态](../performance/evidence-batch9-2026-11-21/p1-04/git-after.log)
- 对本轮前已修改及未跟踪的路径做逐文件 SHA-256 核对。业务与测试文件差异仅在 S12 传输和连接池测试。本报告原文逐字节保留，新增取证集中在 `p1-04/`。第七批 v5 Exact、第八批迁移及性能证据、既有 S4/S10/S11/S12/S13 和前三项 P1 改动均保留。 `git diff --check` 及本轮补丁反向应用检查均通过。 [保留核对](../performance/evidence-batch9-2026-11-21/p1-04/preservation.log) · [本轮增量](../performance/evidence-batch9-2026-11-21/p1-04/p1-04.patch)

#### 原始复现与实现

- Python 3.12.14 的 `_get_chunk_left()` 读取并丢弃数据块后的两个字节。 `_read_next_chunk_size()` 删除扩展后直接调用 `int(..., 16)`。修复前，错误的两个数据分隔字节和 LF-only 零块行都能通过应用层检查。用本机 socketpair 实测错误数据分隔符时，200 次请求均交付正文，其中 199 次使用已有连接。 [标准库检查](../performance/evidence-batch9-2026-11-21/p1-04/python-http-client.log) · [红灯日志](../performance/evidence-batch9-2026-11-21/p1-04/red.log) · [旧行为采样](../performance/evidence-batch9-2026-11-21/p1-04/perf-before.log)
- `backend/app/deepseek_transport.py` 验证每个长度行的十六进制语法、扩展和 CRLF，包含零块行。保留有界正文读取并核对每个数据块后的 CRLF。Trailer 行需要 CRLF，行内的孤立 CR 也会被拒绝，完整空行才设置完成标记。响应正文保留在传输层，直到所有定界检查完成。超过既有正文上限的分块响应按原有 `response_limit` 分类提前退出。
- 定界失败走连接错误路径，关闭响应和连接，归还槽位。有效的 HTTP 200 继续走现有回池判定。保留 API Key 读取、TLS 证书及主机名验证、TLS 最低版本、四槽限制、合法 401 处理及发送策略。本轮源码和测试增量仅包括 `backend/app/deepseek_transport.py`、`backend/tests/test_deepseek_pool.py`。 [源码与测试补丁](../performance/evidence-batch9-2026-11-21/p1-04/p1-04.patch)

#### 红绿测试与全量验证

新增 18 项，覆盖错误的两字节分隔、单 CR/LF 截断、零块行不完整及 LF-only、长度语法和扩展错误、数据短读、Trailer 行结束不合法、多块合法正文、合法扩展和 Trailer、超限时丢弃部分正文。原有 P1-01 的 Trailer 截断、固定长度短读及其他连接池用例纳入同次运行。每种定界错误连续触发五次，逐次检查正文未返回、响应和连接关闭、不回池及 POST 计数，并验证后续独立请求新建连接和再次复用。

| 验证 | 结果 |
| --- | --- |
| 修复前连接池测试 | **10 失败、22 通过**，退出 1。两个原始定界缺口均触发。 [红灯日志](../performance/evidence-batch9-2026-11-21/p1-04/red.log) |
| 修复后连接池测试 | **32 通过**，退出 0。 [绿灯日志](../performance/evidence-batch9-2026-11-21/p1-04/green.log) |
| PostgreSQL 全量 pytest | **396 通过**，退出 0。沙箱内首次初始化遇到共享内存权限错误，随后使用本机临时 Unix socket 测试实例完成验证并关闭实例。 [初始化](../performance/evidence-batch9-2026-11-21/p1-04/postgres-init.log) · [成功初始化](../performance/evidence-batch9-2026-11-21/p1-04/postgres-init-local.log) · [测试](../performance/evidence-batch9-2026-11-21/p1-04/postgres.log) · [关闭](../performance/evidence-batch9-2026-11-21/p1-04/postgres-stop.log) |
| SQLite 全量 pytest | **369 通过、27 跳过**，退出 0。未设置 PostgreSQL 测试连接。 [日志](../performance/evidence-batch9-2026-11-21/p1-04/sqlite.log) |
| Ruff 0.11.8 | `ruff check --no-cache app tests migrations ops` 通过，退出 0。 [日志](../performance/evidence-batch9-2026-11-21/p1-04/ruff.log) |
| P1-01、P1-02、P1-03 | 指定 `reproduce.sh all` 退出 0。pytest 5 通过，Jest 3 通过，两个 Node 阶段分别 1 和 11 通过。 [回归日志](../performance/evidence-batch9-2026-11-21/p1-04/prior-p1-recheck.log) |

本机缺少 uv。测试启动路径为 `/private/tmp/qingshi-b8-python/bin/python`，Python 3.12.14，实际解释器为 `/Users/initial512/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3.12`，项目原有 `backend/.venv` 未修改或替换。本轮客户端源码无差异，未重跑客户端全量 `npm run verify`，已执行指定的 S13 回归。

#### 连接池与性能

同一脚本分别测量内存中的 HTTP 响应解析（每种 10,000 次）和 socketpair 上的完整传输（每种 200 次）。表中耗时为单次操作中位数，含本机解析或传输开销，实际供应商网络和 TLS RTT 未纳入。修复前后是不同时间的本机采样，无法据此推断性能收益。 [测量脚本](../performance/evidence-batch9-2026-11-21/p1-04/measure.py) · [修复前](../performance/evidence-batch9-2026-11-21/p1-04/perf-before.log) · [修复后](../performance/evidence-batch9-2026-11-21/p1-04/perf-after.log)

| 样本 | 修复前解析／传输 | 修复后解析／传输 | 修复后接受 | 修复后新建／复用 | 可用槽位 |
| --- | --- | --- | --- | --- | --- |
| 合法分块带 Trailer | 5.83／60.88 µs | 9.42／109.04 µs | 200/200 | 1／199 | 4/4 |
| 错误数据块分隔符 | 5.75／58.77 µs | 9.42／237.27 µs | 0/200 | 200／0 | 4/4 |
| 非法 Trailer 行结束 | 6.08／133.73 µs | 7.75／219.40 µs | 0/200 | 200／0 | 4/4 |

合法多块响应、扩展和 Trailer 的本机供应商格式样本均兼容，Keep-Alive 可以复用。错误响应路径的测试确认无自动 POST 重发或槽位泄漏。

#### 保留问题、剩余风险与安全边界

- P2-01 的实际 GET 前台、取消及授权刷新约束，以及 P2-02 的食谱首轮结束与本地写入交错可能多发一次 GET，均保留。
- 响应子类依赖 CPython `http.client` 的私有分块读取钩子，本轮验证版本为 3.12.14。实际供应商响应和生产链路仍未实测。
- 真实 DeepSeek 请求 0 次，香港生产连接 0 次。未更改预算、发送次数扣减、账本、Worker 派发门禁、幂等机制和真实 POST 不确定送达后的处理。未执行 reset、clean、强制 checkout 或 stash 变更。未提交、推送、创建 PR 或部署。 [独立复验材料](../performance/evidence-batch9-2026-11-21/p1-04/independent-review.md)


---

<a id="report-第九批-最终人工代码审核报告"></a>
## 轻食记第九批最终人工代码审核报告

审核日期：2026-11-21（Asia/Shanghai）\
审核基线：`f31e459a73723b912c53fef50d26d34e6f4f661f`\
审查方式：Codex 独立只读源码审查；不是项目人员的人工签字。

> 按 `docs/CODE_REVIEW.md` §5.4，AI 不能作为唯一审查者，也不能代签“已核实”。本报告记录本次 AI 源码核查和证据；项目负责人仍需逐项人工确认后，方可称为完成人工审核。此前两轮独立 AI 审查及其复验记录另见证据目录。

### 1. 审核基线

| 项目 | 结果 |
|---|---|
| HEAD | `f31e459a73723b912c53fef50d26d34e6f4f661f`，符合预期 |
| 分支 | `master` |
| 初始工作区 | 批次快照记录 21 个已修改跟踪文件、16 个未跟踪项、无暂存改动；其中包含本批开始前的遗留修改 |
| 本批最终快照 | 38 个已修改跟踪文件、19 个未跟踪项；本批范围按 `evidence-batch9-2026-11-21/batch-files.txt` 与补丁链区分，未把整个 `git diff` 归为第九批 |
| stash | 3 个，当前对象 ID 与复验快照一致 |

| Stash | 对象 ID |
|---|---|
| `stash@{0}` | `6981ecde95ae78b5e4df07d39cf797c27fa0de58` |
| `stash@{1}` | `f3c8f91eccdb9fdc0e8aa548a4587d925f36fe36` |
| `stash@{2}` | `6f821da1c13d63c7fd60e45e5ea9d804df9746a0` |

保留记录显示原有修改仍在；原有 `useRecipeSession.ts` 改动中的 `useMemo` 内容保留。第九批之后的 S13 整改限定在食谱应用逻辑及其测试。`backend/app/db.py` 的索引改动和相关迁移不在本批文件清单内，按既有工作区修改处理。

### 2. 审核范围与对象

审核 S4 Dispatch Gate、S10 HTTP 请求体、S11 数据库连接池调查、S12 DeepSeek TLS 连接池、S13 客户端任务轮询，并核对 `independent-review.md`、前后快照、保留记录、补丁、性能数据和已有测试日志。必查证据文件均存在；未重跑完整测试或基准。

验收补丁 `review-acceptance.patch` 的 SHA-256 为 `0d5718124b266acd21b5b0093d238a8431995af2e0e5a34db2a1462e1ddb91f8`，与清单一致。S4、S10、S12 分项最终补丁对当前文件通过 `git apply --reverse --check`。验收快照之后 S13 又有两轮整改；当前 S13 修复由累计补丁 `s13-foreground-followup/cumulative-followup.patch`（SHA-256 `1a728dc5c5c1f067037e3160160a668fd8c50a2a3c32aef07640eb6b04bcd90d`）及网络故障增量补丁（SHA-256 `952e3db00b1ddcc39a5b9ce8f7b1b8242f49b7e3900671e2e7bb9f4f7d21b5a9`）留痕；两者对当前工作区的反向应用检查均通过。累计补丁校验记录确认涉及的四个文件与修复后工作区逐字节一致。因此本次 S13 结论针对补丁链后的当前源码，而非单独把较早的验收补丁当作最终版本。

### 3. 逐项审核结论

#### S4：Dispatch Gate — 通过

`backend/app/dispatch_gate.py:15` 定义带验证器的缓存；`:35` 每次重新打开文件，`:24` 纳入设备号、inode、大小、模式、UID、mtime、ctime，`:43` 读取受限字节，`:47` 将原始字节纳入缓存键。原地等长改写仍会比较原始字节；下次打开时原子替换会体现为新 inode；删除、符号链接、读取错误或文件变化均不能沿用旧缓存值。策略文件的 owner/mode 验证由其验证器执行，部署 epoch 每次从当前路径读取；策略每次核对 epoch 和有效期（`backend/app/real_vision_gate.py:88`）。

数据库身份缓存以同一事务对象和同一 epoch 为键，最多 1 秒；连接失效、事务改变或到期时重新查询（`backend/app/dispatch_gate.py:93`、`:103`）。绑定不符及策略异常均拒绝派发（`:110`、`backend/app/real_vision_gate.py:99`）。回归覆盖粗粒度时间戳下的等长内容变化与原子替换（`backend/tests/test_dispatch_gate.py:88`）、策略缓存时效（`backend/tests/test_real_ai_continuous.py:397`）和终端发送前撤销（`:438`）。未发现缓存绕过权威检查或 fail-open 路径。

#### S10：HTTP 请求体 — 通过

`backend/app/main.py:48` 的 ASGI 中间件按实际 body chunk 计数（`:63`），7 MiB 上限不依赖 `Content-Length`。合法的单一长度头只作提前拒绝（`:117`）；缺失、重复、伪造偏小、非法长度及分块请求最终都受实际字节计数约束。FastAPI 仍负责读取和缓存请求体，中间件不拼接第二份完整 body。无类型 body 的路由在处理副作用前先排空并计数（`:137`）；文档路由或重定向若先发响应头，也会在外层提交前检查剩余 body（`:94`），超限改为 413。断开时不发送迟到响应。日志只含 request ID 和状态码（`:76`）。

已有用例覆盖实际分块与超限声明（`backend/tests/test_api.py:278`）、文档路由（`:320`）、断开（`:333`）、重复读取缓存（`:347`）和 bodyless 副作用路由（`:374`）；敏感日志断言见 `:124`。未发现绕过上限或请求内容被记录的路径。

#### S11：数据库连接池 — 通过

本批没有调整生产 SQLAlchemy 池参数、Uvicorn worker 数或数据库连接数。API 与 worker 仍保留 `pool_pre_ping=True`，且没有新增 `pool_size`、`max_overflow` 或 `pool_timeout`（`backend/app/main.py:146`、`backend/app/worker.py:116`）。Compose 命令没有 `--workers`（`backend/compose.yaml:36`、`backend/ops/hk/compose.yaml:29`）；本批文件清单也不含这些部署配置。`worker.py` 的本批生命周期改动是在 worker 结束时关闭 DeepSeek provider，再 dispose engine（`:139`），没有改变数据库 Session 的请求路径或池租约。

已有隔离 PostgreSQL 证据记录连接池调查、pre-ping 断连对照和压测；实际生产进程数、数据库规格和峰值连接容量未现场核验。没有据此擅自加池参数。

#### S12：DeepSeek TLS 连接池 — 通过

目标固定为 `api.deepseek.com:443` 和固定 API 路径（`backend/app/deepseek_transport.py:14`、`:166`）；标准 TLS context 验证证书链和主机名，最低 TLS 1.2（`:31`）。四个 `BoundedSemaphore` 槽位限制并发（`:82`）。槽位等待、冷连接/DNS/TLS、请求读写均受剩余请求期限约束；超时连接线程持有槽位直到清理完成，避免超时后并发数失控（`:128`、`:180`）。每次 POST 只调用一次 `conn.request`，没有自动重发（`:224`）。

只有读取完整、正确定界、状态为 HTTP 200、socket 仍连接且允许 keep-alive 的响应才回池（`:237`、`:250`）；截断、超限、非最终状态、断连和超时连接均弃用。四槽位在 `finally` 释放（`:267`），worker 关闭时回收空闲连接（`:87`、`backend/app/worker.py:139`）。既有本地 TLS 测试覆盖并发上限（`backend/tests/test_deepseek_pool.py:77`）、服务端关闭（`:92`）、超限响应（`:113`）、非最终响应（`:133`）、证书失败（`:143`）和慢 DNS（`:160`）。未发现重复发送或槽位泄漏路径。

#### S13：客户端任务轮询 — 通过

识别在 `health-ai-app/src/application/jobRunner.ts:553` 独立维护 750 ms 初始间隔，食谱在 `recipeAssistant.ts:30` 使用 500 ms；两者分别创建退避状态，最大 3 秒，状态变化会从初始间隔重新计算（`gatewayPolling.ts:1`）。后台状态通过 `composition.ts:69` 阻止新 GET；前台恢复仍使用原 operation ID（`jobRunner.ts:563`）。GET 等待不超过截止时间；食谱截止时保留在途 GET 并交给恢复流程等待同一次响应（`gatewayPolling.ts:25`、`recipeAssistant.ts:84`）。

复验补丁补上了两个会丢失食谱结果的路径：前台 GET 跨越 30 秒初次期限，以及第一次/中途 GET 短暂网络失败。当前恢复只对原 ID 发 GET、按 500 ms 起步退避并封顶 3 秒；不会再次 POST。成功、失败、服务端取消在收到终态时更新原请求记录；账号切换后不把迟到结果写入新账号（`recipeAssistant.ts:59`、`:84`）。用户关闭面板或会话卸载会 abort 恢复（`useRecipeSession.ts:29`、`:69`、`:88`）。定向用例覆盖截止交接（`managed-ai-access.test.ts:504`）、网络中断（`:577`）、卸载（`recipes.test.tsx:36`）和恢复取消（`:54`）。对应已有日志为 52 项定向用例、11 项食谱 UI 用例及客户端 verify 记录；本审核只检查日志，未执行这些命令。

### 4. 历史独立审查问题核对

依据 `independent-review.md` 逐条核对，历史 P0/P1 均有对应修复和定向证据：

- **S12 P0：** 中间 HTTP 响应不得使连接复用。现仅接受完整且定界的 HTTP 200；`test_nonfinal_response_connection_is_discarded` 覆盖回归。
- **S12 P1：** 服务端关闭的空闲连接弃用；冷连接 DNS/TCP/TLS 超时不得发送 HTTP，超时连接仍占用槽位直到清理。
- **S10 P1：** `/docs`、重定向等提前响应不得绕过请求体限制；外层响应门禁及 413 用例已覆盖。
- **S4 P1：** 粗粒度时间戳下等长原地改写不得命中旧解析缓存；缓存比较当前原始字节并有回归用例。
- **S13 P1：** 后台/截止时间附近的食谱查询必须继续跟踪原操作；当前同一在途 GET 被交接，且增加前台 GET 网络错误后的 GET-only 恢复。新用例断言只发一次 POST。

上述是历史问题的关闭核对，不计入当前缺陷清单。

### 5. 缺陷清单

| 等级 | 数量 | 结论 |
|---|---:|---|
| P0 | 0 | 当前源码未发现阻断问题 |
| P1 | 0 | 当前源码未发现需本迭代整改的问题；历史项已复验关闭 |
| P2 | 0 | 未发现有明确复现条件的一般正确性缺陷 |
| P3 | 0 | 未登记无实际影响的风格性问题 |

### 6. 剩余风险与未覆盖范围

- 香港生产网络、DeepSeek 实际 TLS RTT、供应商 keep-alive 行为及线上池排队均未测；连接池性能结论限于本机 socketpair/临时证书证据。
- 生产数据库实际容量、运行进程数、峰值并发和连接预算未现场核验；本批不据隔离压测调整连接池。
- Android 真机后台挂起、进程被系统回收、网络切换后的恢复未验证。食谱恢复限定在活跃会话内的 30 秒窗口；关闭面板、账号切换、进程结束或窗口到期后保留 `delivery_uncertain`，不会自动重发，也不能保证之后自动取回远端终态。这是已记录的恢复边界，不是本次复验中观察到的错误覆盖。
- 本次没有连生产、运行真实 DeepSeek、真机验证或重跑全套测试。已有日志是作者提供的验证证据，不能代替现场生产验收。
- 项目规范要求 T0 变更有人类审查者逐条核对。该人工确认仍待项目负责人完成；生产验证与上线也需另行审批。

### 7. 最终建议

**部分通过，存在明确待验证项。** 本次独立源代码审查未发现 P0/P1，且 S4、S10、S11、S12、S13 的代码级门禁均未发现安全回退。项目规范明确禁止 AI 代替唯一人工审查者，因此现阶段不能把本报告标记为“通过人工代码审核”；需项目负责人依据本报告和补丁链逐条人工确认。生产验证及上线授权仍须单独审批。

### 8. Git 与安全状态

| 项目 | 状态 |
|---|---|
| 本审查是否修改源码 | 否 |
| 是否运行真实 DeepSeek | 否 |
| 是否连接香港生产服务器或生产数据库 | 否 |
| 是否 commit / push / 部署 | 否 / 否 / 否 |
| 原有未提交修改及三个 stash | 保留；当前 stash 对象 ID 与基线记录一致 |
| 审查输出 | 仅新增本报告；未改写源码、测试、配置或既有报告 |



---

<a id="report-第九批-最终人工代码审核报告-本轮"></a>
## 轻食记第九批最终人工代码审核报告

2026-11-21（北京时间） · 项目负责人合入判定用 · Codex 独立源码复核记录

### 整改后复验结论

**不通过，暂停合入。** 三个原始故障均在整改前临时副本中重新触发，当前源码的 20 个定向用例全部通过。另发现一项合入阻断缺口 P1-04。S12 可以接受块边界不合规但 trailer 完整的 HTTP 200，并将连接放回池。P2-01 保留，另记录一项已有的 S13 截止时间边界 P2-02。本轮新增确认 P0 0 项、P1 1 项、P2 1 项。以下保留初次审核原文与当时的行号。 [整改执行报告](#report-第九批-s12-s13-p1整改执行报告)

#### 复验对象与本次实跑记录

HEAD 为 `f31e459a73723b912c53fef50d26d34e6f4f661f`，分支为 `master`。先查看当前源码、调用链和整改测试，核对 `source.patch`、`tests.patch` 和复验脚本的 SHA-256，再对源码和测试补丁执行 `git apply --reverse --check`，均退出 0。两名独立代理分别复核规范与需求，主审查实际执行了下列测试。主审查在前一轮也参与整改开发，本记录可用于技术复核，项目的 T0 人工签核仍由项目负责人完成。 [源码增量](../performance/evidence-batch9-2026-11-21/p1-remediation/source.patch) · [测试增量](../performance/evidence-batch9-2026-11-21/p1-remediation/tests.patch)

- 直接运行 `bash docs/performance/evidence-batch9-2026-11-21/p1-remediation/reproduce.sh all` 退出 1，原因是本机 `uv` 不可用、既有 `backend/.venv/bin/python` 的符号链接无法启动。用脚本已支持的 `P1_PYTHON=/private/tmp/qingshi-b8-python/bin/python` 指向本机隔离 Python 3.12.14 后重跑同一命令，退出 0。后端 5 通过、9 个未选，Jest 3 通过、11 个未选，两个 Node 阶段分别 1 和 11 通过。 [脚本](../performance/evidence-batch9-2026-11-21/p1-remediation/reproduce.sh)
- 在临时副本中仅撤去整改源码增量，保留当前测试，分别重跑 `s12`、`s13-session`、`s13-503`。三段均退出 1，分别为 2 个失败、3 个通过，3 个 UI 失败，以及 11 个 Node 失败。其中 S13 的额外红灯也包含旧版缺少操作 ID 或新的取消入口。
- 当前源码另外实跑完整连接池测试 14 项、两个受影响的客户端 Node 测试文件 64 项、完整食谱 UI 测试 14 项，全部通过，均退出 0。本轮运行记录位于本机 `/private/tmp/qingshi-b9-reverify.YZCNKQ/`。

#### 三个原始 P1 的逐项结果

| 项目 | 整改前复现 | 当前代码与定向结果 |
| --- | --- | --- |
| P1-01 · S12 响应完整性 | 重现 trailer 行截断和缺少 trailer 空行仍被接受。固定长度短读和缺少最后一块原本已拒绝 | 原始截断分支关闭。 `backend/app/deepseek_transport.py:31–47,257–308` 要求完整 trailer 空行，短读抛出连接错误，释放响应和连接后归还槽位。5 项通过，包括完整固定长度与分块共享原连接、四种异常分支，以及每种异常连续 5 次后下一独立操作新建连接并只发送 1 次。全面响应定界仍受 P1-04 阻断 |
| P1-02 · S13 食谱操作独立恢复 | 新请求被拒绝时，旧操作的恢复信号仍被中止 | 原场景关闭。 `health-ai-app/src/features/recipes/useRecipeSession.ts:63–104` 按 ID 保持独立取消与消息位置。 `recipeAssistant.ts:59–84,101–110` 用各自 ID 和原账号数据集写入。3 个 UI 用例和 1 个 Node 用例通过，覆盖新请求拒绝、ID 不同、旧操作成功／失败／服务器取消、单条停止及切换账号后的迟到结果 |
| P1-03 · S13 503 恢复 | 初次 503 得不到恢复句柄，恢复中 503 提前退出 | 原场景关闭。 `health-ai-app/src/application/recipeAssistant.ts:44–46,89–128,145–176` 只将可重试的读取失败交给已有退避和 30 秒恢复窗口。11 项通过，覆盖两个 503 时间点与三种终态、恢复阶段 401／403／410、用户取消和到期，每例均检查网关 POST 为 1 |

POST 的定向计数覆盖网关提交与本次整改的恢复路径。实际授权传输 `health-ai-app/src/application/accounts/session.ts:98–115` 保留既有行为，初次食谱 POST 明确收到 401 后可刷新令牌并用同一 ID 再发一次 HTTP POST。恢复逻辑自身全程只有 GET，源码中未发现本轮新增的重复派发或重复收费路径。若验收按物理 HTTP 请求严格计一次，既有 401 路径仍是例外。

#### 新发现与剩余风险

##### P1-04 · S12 分块数据与长度行边界未得到严格验证

- **位置** `backend/app/deepseek_transport.py:31–47,257–285`。Python 3.12.14 标准库 `http/client.py` 的 `_read_next_chunk_size()`（552 行）和 `_get_chunk_left()`（591 行）走原有宽容解析。
- **触发与影响** 上游 HTTP 200 的分块数据后缺少有效 CRLF，或最后的块长度行使用不完整行结束符，但 trailer 有完整空行。标准库前一分支只消费两个字节而未核对分隔符，后一分支将长度行交给整数解析而未验证完整的行结束符。当前子类只在 trailer 空行出现时置为完整，之后允许返回正文并复用连接。影响 S12 的分块结果可信度和连接复用门禁，未发现关联的自动 POST 重发。此发现由实际代码与本机标准库调用链确认，现有五个定向用例未覆盖这类边界。
- **归属与修复方向** 本次首次确认。宽容解析来自既有标准库调用，整改只补齐 trailer 结束校验。应在接受完整正文或回池前验证所有分块定界符，增加数据块分隔符及最后块长度行结束符不完整时拒绝正文、关闭连接、归还槽位的回归。

##### P2-02 · S13 首轮结束与本地写入交错时可能多查询一次

- **位置与触发** `health-ai-app/src/application/recipeAssistant.ts:126–129,155–161,178–182`。初次窗口临近截止时，查询收到明确的 403 或 410，或者账号状态保持不变的 401，本地写入等待跨过截止时间。恢复判定可仅根据时钟返回恢复句柄，前台自动恢复随后再发一次 GET。
- **影响与归属** 最多落入一个额外恢复阶段，明确错误在恢复阶段仍终止。无额外 POST。该时间判断在本轮整改前已存在，本次由静态复核新增记录。现有 401／403／410 定向测试覆盖恢复阶段，不覆盖首轮落库跨截止。后续修复可将明确的拒绝或过期状态与时间耗尽分开判定。

原 P2-01 继续保留。账号刷新后的实际 GET 与前台、取消信号之间的边界仍待处理。香港网络、实际供应商 TLS 行为和 Android 真机挂起／恢复本轮未测。

#### Git 保留与授权状态

复验前后，HEAD、分支、39 个跟踪差异、22 个未跟踪状态项和三个 stash 的对象 ID 及顺序保持一致，无暂存改动。跟踪 diff 逐字节一致，另核对了未跟踪的连接池测试、0010 迁移和整改执行报告的哈希。只更新本审核报告。没有改动 S4、S10、S11 或生产代码、测试、预算、认证、账本及派发策略。真实 DeepSeek 调用 0 次，未连接香港生产环境，未提交、推送或部署。P1-04 需整改并复验后才能进入项目负责人 T0 签核；生产部署仍需单独授权。

### 整改前审核结论

**最终建议：不通过，必须先整改。** 本轮记录 **P0 0 项、P1 3 项、P2 1 项、P3 0 项**。S12 对不完整的 HTTP 200 有接收和回池缺口，S13 有两条会中断原食谱操作结果恢复的路径。合入准备暂停。原开发 Agent 整改后，由原审查者复验并由项目负责人按规范核对源码。生产验证和上线须单独审批。

### 1. 审核基线

| 项目 | 记录 |
| --- | --- |
| 工作区与分支 | `/Users/initial512/Desktop/AI健康APP`，`master` |
| HEAD | `f31e459a73723b912c53fef50d26d34e6f4f661f`，与预期一致 |
| 第九批起始快照 | 21 个已修改跟踪文件，16 个原有未跟踪项，无暂存改动。另有已创建的第九批证据目录 |
| 本轮开始的 Git 状态 | 38 个已修改跟踪文件、20 个未跟踪项，无暂存改动。第九批验收时记录 19 个未跟踪项，增加的 1 项是本轮开始前已存在的同名审核报告 |
| 原有跟踪改动 | 20 个文件的逐文件 Git diff 与启动时保存的补丁逐字节一致。唯一交叉文件 `useRecipeSession.ts` 在内存依次反向去除后续和验收改动后，恢复到原有 blob `32e49790cd3733b9f13c9732b4620f1b5be2015e` |
| 原有未跟踪改动 | 起始记录的 16 项均仍存在。用原第八批 SHA-256 清单重新核对第七批 v5 Exact 的 161,345 个证据文件，全部匹配。其余无开工前字节校验值的未跟踪内容按路径核对 |
| Stash 对象 ID | `stash@{0}` `6981ecde95ae78b5e4df07d39cf797c27fa0de58`；`stash@{1}` `f3c8f91eccdb9fdc0e8aa548a4587d925f36fe36`；`stash@{2}` `6f821da1c13d63c7fd60e45e5ea9d804df9746a0`。与后续复验保存的三个对象 ID 一致，顺序一致 |

开工先记录了 `git rev-parse HEAD`、`git branch --show-current`、`git --no-optional-locks status --short` 和 `git stash list`。起始差异来自 `/private/tmp/qingshi-batch9-before.patch`，SHA-256 为 `fb094000eb835cc14fe4d765b3dea0075ea449e884bcc38dc12d9ddd5f8eabd3`。数据库 `AIAttempt` 的两个索引和追加迁移 0010 属于已有修改。 [批次开始记录](../performance/evidence-batch9-2026-11-21/git-before.txt) · [批次结束记录](../performance/evidence-batch9-2026-11-21/git-after.txt) · [保留记录](../performance/evidence-batch9-2026-11-21/preservation.txt) · [后续 Git 对象记录](../performance/evidence-batch9-2026-11-21/s13-foreground-followup/git-after.txt)

### 2. 审核范围与证据

按 S4 Dispatch Gate、S10 HTTP 请求体、S11 数据库连接池、S12 DeepSeek TLS 连接池和 S13 客户端轮询分项审阅源码、当前调用链及已有回归。依据项目 T0 标准，报告记录静态证据与整改清单，人工逐条核对和签字由项目负责人完成。本轮两个独立分项代理因使用额度中止，以下发现来自主审查。 [项目规范](../CODE_REVIEW.md) · [第九批执行报告](#report-第九批执行报告)

- 必查材料均已读取。已核对独立审查、初审快照、验收总补丁、S4/S10/S12 最终分项补丁、S13 验收分项补丁和两轮 S13 后续证据。总补丁及分项 SHA-256 与清单一致。S4/S10/S12 和 S13 累计、网络增量补丁均通过对当前工作区的 `git apply --reverse --check`。单独反向应用较早的 S13 验收快照会在后续覆盖的四个文件内失败。对这四个文件在内存撤去累计改动后，验收补丁中的 18 个最终 blob 标识全部吻合，另一个手工追加的 `useRecipeSession.ts` 补丁可完整反向还原至本批起始 blob。 [初审快照](../performance/evidence-batch9-2026-11-21/review-snapshot.patch) · [验收总补丁](../performance/evidence-batch9-2026-11-21/review-acceptance.patch) · [S13 验收分项](../performance/evidence-batch9-2026-11-21/review-s13-acceptance.patch) · [S13 累计补丁](../performance/evidence-batch9-2026-11-21/s13-foreground-followup/cumulative-followup.patch) · [验收 SHA-256](../performance/evidence-batch9-2026-11-21/review-acceptance-sha256.txt)
- 既有隔离 PostgreSQL `python -m pytest -q` 为 373 通过，退出 0。客户端验收时 `npm run verify` 为 Node 879 通过、2 跳过，Jest 398 通过，退出 0。后续 S13 的客户端日志为 Node 881 通过、2 跳过，Jest 398 通过，退出 0。已有 Ruff 和 19 项契约断言均退出 0，OpenAPI 前后摘要一致。本轮只核查日志和源码。 [PostgreSQL 日志](../performance/evidence-batch9-2026-11-21/backend-postgres-verified.log) · [客户端验收日志](../performance/evidence-batch9-2026-11-21/client-acceptance.log) · [S13 后续门禁](../performance/evidence-batch9-2026-11-21/s13-foreground-followup/client-verify.log) · [后端静态门禁](../performance/evidence-batch9-2026-11-21/backend-static-verified.log)
- 两份性能 JSONL 均有成功退出记录。S4 同事务身份查询 900→300，跨事务 Mock worker 5→5。S10 鉴权大图并发样本 20/20 返回 202，跟踪分配峰值 198,295,864→86,949,025 B，两组超限样本均 20/20 返回 413。S12 顺序握手 40→1，8 并发的 P95 为 3.622→8.948 ms。S11 每轮 363 次 GET 均为 200，高并发最高借出 15。数据来自隔离夹具和本机 TLS。 [修改前](../performance/evidence-batch9-2026-11-21/timings-pre.jsonl) · [修改后](../performance/evidence-batch9-2026-11-21/timings-post.jsonl)

### 3. 逐项审核结论

| 范围 | 判定 | 源码依据 |
| --- | --- | --- |
| S4 Dispatch Gate | **通过** | `backend/app/dispatch_gate.py:24–53` 每次打开普通文件、读取受限字节并对比前后指纹。设备号、inode、大小、模式、UID、mtime、ctime 和原始字节参与判断。原地等长重写会比较字节，原子替换从下一次 open 读新 inode，删除和打不开的文件拒绝派发。策略权限和所有者在每次读取中校验（`real_vision_gate.py:32–38`），epoch 与时效每次再验（`:88–100`）。数据库身份缓存以当前 PostgreSQL 根事务和 epoch 为键，失效连接、事务变化和超过 1 秒均重新校验（`dispatch_gate.py:93–117`）。Worker 先完成扣减/派发事务，再经独立 `Queue.check_dispatch` 校验才进入 provider（`queue.py:114–128,655–686`；`worker.py:58–73`）。 |
| S10 HTTP 请求体 | **通过** | `backend/app/main.py:63–74,94–141` 按 ASGI 实际收到的字节计数，单个合法的 Content-Length 只用于提前拒绝。缺失、非法、重复、偏小声明与分块仍走实际计数，超过 7 MiB 返回 413。无声明 body 的业务路由在副作用前经过全局依赖，文档和重定向在外层响应提交前检查余下输入，未收全即断开会抑制响应。中间件不保存完整 body，框架仍缓存最终 body，JSON/Base64 解析仍需额外内存。日志只输出事件、请求 ID、状态码（`:76–89`）。 |
| S11 数据库连接池 | **通过** | API 和 worker 的 `create_engine` 仍启用 pre-ping，未新增 pool_size、max_overflow 或 pool_timeout（`main.py:146–153`；`worker.py:116–121`）。两份 Compose 无差异，Uvicorn 启动行未增加 worker（`backend/compose.yaml:36`；`backend/ops/hk/compose.yaml:29`）。认证与业务 Session 边界沿用原路径。S4 在既有 Session 内查身份。S12 worker 退出时新增 provider 清理，`finally` 仍确保 engine dispose（`worker.py:138–145`）。 |
| S12 DeepSeek TLS | **不通过** | 固定主机、端口、路径，默认 TLS context 验证证书和主机名，最低 TLS 1.2（`deepseek_transport.py:14–35,166–178`）。四槽信号量约束借用，冷连接超时的后台线程继续持槽直到清理，读写由绝对期限的 watchdog 约束，正常关闭回收空闲连接（`:82–104,128–161,180–223,267–280`）。单次调用只有一处 POST，超时、断连和结果不明均不自动重发，账本/额度路径无变化。HTTP 200 的严格定界判定仍有 P1-01。 |
| S13 客户端轮询 | **不通过** | 独立退避状态、750/500 ms 起步、最大 3 秒及状态变化重置均存在（`gatewayPolling.ts:1–9`；`jobRunner.ts:553–565`；`recipeAssistant.ts:29–30,89–100,138–163`）。两者沿用原操作 ID。食谱在活跃会话内将初次截止时同一在途 GET 交给独立的 30 秒恢复窗口，恢复只使用 GET。取消和根会话卸载清理等待器，账号隔离依赖作用域、身份检查和旧 App 实例卸载（`composition.ts:48–73`；`useRecipeSession.ts:29–39,88–98`）。未发现旧结果写入新账号数据的路径。恢复终态仍有 P1-02、P1-03，实际 GET 的生命周期有 P2-01。 |

[S4 最终分项](../performance/evidence-batch9-2026-11-21/review-s4-final.patch) · [S10 最终分项](../performance/evidence-batch9-2026-11-21/review-s10-final.patch) · [S12 最终分项](../performance/evidence-batch9-2026-11-21/review-s12-final.patch) · [S13 后续复验](../performance/evidence-batch9-2026-11-21/s13-foreground-followup/复验记录.md)

### 4. 缺陷清单与整改要求

触发条件来自静态调用链和本机标准库源码。本轮没有执行回归用例。

#### P1-01 · S12 将解析器结束读取当作响应严格定界

- **位置** `backend/app/deepseek_transport.py:237–261`，上游调用 `backend/app/real_vision_provider.py:24–37`。
- **触发与影响** 供应商或中间链路截断分块 HTTP 200 的结尾，Python 3.12 的 `HTTPResponse._read_and_discard_trailer()` 可将 trailer 阶段的 EOF 当作结束，随后把响应标记为 closed。分块时 `response.length` 为 None，当前路径不会抛出 `IncompleteRead`。只要其余回池条件成立，代码就返回 200 正文并将连接归还池。取出时的 socket 检查可淘汰已关闭连接，但之前提交给 provider 解码的正文已无法撤回。若正文恰好完整，结尾截断也可能被当作完整结果进入后续处理。现有截断测试覆盖固定 Content-Length 短读（`backend/tests/test_deepseek_pool.py:17,92–100`），未覆盖这一分支。适用于经池处理的真实识别与食谱响应。未发现因此出现第二次 POST。
- **归属** 第九批引入该读取与回池判定。此前每次关闭连接。
- **整改及复验** 让响应层区分已核实的消息结束与解析器结束读取。截断必须拒绝正文并关闭连接。复用仅允许明确验证完成的响应。覆盖完整分块、分块结束截断和固定长度截断，检查下一次操作独立发送一次及槽位归还。

#### P1-02 · S13 发送新问题会停止上一条已提交食谱操作的恢复

- **位置** `health-ai-app/src/features/recipes/useRecipeSession.ts:49–75`、`health-ai-app/src/features/recipes/RecipeAssistantDock.tsx:63–65`、`health-ai-app/src/application/recipeAssistant.ts:84–101,165–170`。
- **触发与影响** 旧食谱请求进入恢复，面板保持打开，提示仍在查询，用户未取消。此时 `sending` 已清零，用户可发一条新问题。新发送先 abort 旧恢复、清除其唯一引用并增加 run，旧操作稍后到达的成功、失败或取消结果无法写回对应请求。新问题即使最终被拒绝，旧恢复也已被取消。旧操作可能已经计费，用户只能看到缺少最终结果的提示。影响活跃食谱会话中有前台交接或断网恢复的请求。
- **归属** 第九批新增的食谱恢复会话生命周期引入。此前没有这条会话内恢复路径。
- **整改及复验** 保留按原操作 ID 跟踪的旧恢复，或在恢复期间明确限制新提交并允许用户显式取消。为“恢复中发新问题且新请求被拒绝”的覆盖场景断言旧终态归属正确，每条授权操作只提交一次。

#### P1-03 · S13 一次短暂 503 结束整个食谱恢复窗口

- **位置** `health-ai-app/src/application/recipeAssistant.ts:92–117,140–157,173–177`；生产 503 来源之一见 `backend/app/main.py:202–204`。
- **触发与影响** 已提交的食谱任务进入恢复，某次同 ID 查询因短暂数据库不可用或网关故障返回 503，服务随后在 30 秒窗口内恢复。恢复分支只继续处理 `AccountError.status === 0`，收到 503 会直接退出。若 503 出现在初次轮询且尚未到截止，初次流程也不会交出恢复闭包。原任务以后完成、失败或取消时，当前食谱会话仍没有可继续查询的句柄，本地请求停留在送达不明。事后重发是新的授权操作，旧请求仍可能已计费。
- **归属** 旧版初次等待遇 HTTP 错误即中止。本批新增的 30 秒恢复路径沿用了这一缺口，正式恢复契约仍未满足。
- **整改及复验** 对可恢复的查询端 5xx 在原窗口内按同 ID 退避，保留 401/403、410 和显式取消各自语义。覆盖首轮和恢复中间的短暂 503 后获取三个终态，检查 POST 计数。

#### P2-01 · S13 前台/取消边界未传到实际操作 GET

- **位置** `health-ai-app/src/application/gatewayPolling.ts:25–38`、`health-ai-app/src/application/jobRunner.ts:553–566`、`health-ai-app/src/application/accounts/session.ts:98–115`、`health-ai-app/src/application/accounts/api.ts:30–47`。
- **触发与影响** 开始查询时 token 需异步刷新，刷新期间 App 进入后台或原轮询取消。刷新完成后，授权传输仍可发出新的操作 GET。识别的等待期限先于底层 15 秒 HTTP 截止时，旧 GET 也可能仍在执行，下一次前台或到期触发可对同一操作另发 GET。现有身份与迟到结果保护仍阻止旧结果覆盖。影响是额外读取和后台流量，未见付费请求重复。
- **归属** 授权刷新和底层超时先前已存在。本批加入轮询前台/截止约束但未传递到传输层，且将所有识别 GET 纳入提前结束等待，使这一缺口覆盖普通识别查询。
- **整改及复验** 操作查询应在授权刷新后的实际发包处重新检查前台与取消状态，收尾时取消或复用同 ID 在途 GET。用延迟 token 刷新和延迟 GET 分别检查后台、取消与前台恢复。既有会话层对食谱 POST 明确收到 401 后可用同一 operation ID 重试一次，属于本批前的认证路径。服务端鉴权先于建任务，此路径与不确定送达后的重发有不同语义。

### 5. 历史独立审查核对

| 历史问题 | 当前核对 |
| --- | --- |
| S4 P1 · 粗时间戳下漏掉等长原地修改 | 已检查修复。每次读当前字节，历史测试和 provider 前撤销回归对应（`test_dispatch_gate.py:88`；`test_real_ai_continuous.py:439`）。 |
| S10 P1 · 文档／重定向过早提交、超限变 500 | 已检查修复。外层 `traced_send` 排空并可改为 413，bodyless 副作用经前置依赖（`main.py:94–141`；`test_api.py:278–389`）。 |
| S12 P0 · 非最终 HTTP 响应回池 | 原触发已关闭。当前只考虑 200 回池，测试确认 103 弃用（`test_deepseek_pool.py:133–139`）。P1-01 属于分块 HTTP 200 的结束边界。 |
| S12 P1 · 已静默关闭连接、冷连接超总期限 | 原触发已检查。确认 EOF 时换连接，慢 DNS 到期不进入 HTTP 路径，迟归还继续占用槽位（`test_deepseek_pool.py:124–130,160–186`）。取用检查和首次写入之间仍存在正常网络断连的竞争，当前处理为丢弃连接并沿用不明送达语义。 |
| S13 P1 · 后台跨过初次截止丢操作、接近截止的 GET 卡住 | 原场景已检查。初次等待受截止约束，食谱交接保留同一 GET，前台 30 秒恢复；后续还覆盖状态码 0 的首次或中途网络错误（`managed-ai-access.test.ts:147,375,504,577`）。P1-02 与 P1-03 是此次复查发现的恢复生命周期缺口。 |

[历史独立审查](../performance/evidence-batch9-2026-11-21/independent-review.md) · [后端定向复验](../performance/evidence-batch9-2026-11-21/backend-deadline-retest.log) · [S13 初期后台复验](../performance/evidence-batch9-2026-11-21/client-background-deadline.log)

### 6. 剩余风险与验证边界

- 香港生产网络、真实供应商 TLS RTT、Keep-Alive 和池排队未测。本地握手数减少，8 并发 P95 上升。读取慢、供应商断连和代理处理均需在授权后的生产验证中覆盖。
- 生产 PostgreSQL 的总连接容量、连接峰值、实际进程拓扑未核验。隔离池的最高借出 15 是本地样本，不构成生产容量确认。生产代理与 Uvicorn 处理实际 HTTP framing 的组合本轮未核验。
- Android 真机挂起、杀进程、切网后的恢复未测。食谱窗口和句柄限于内存会话，退出或进程被回收后没有跨进程食谱恢复。当前代码级合入阻断项见第 4 节。
- 本报告依赖已有测试、基准和定向复验记录。本轮完成源码检查与 Git 证据核对，未重跑完整测试、基准或真机验收。

### 7. 最终建议

**不通过，必须先整改。** 原开发 Agent 处理三个 P1，由原审查者按触发条件复核固定补丁、原终态及发送次数，项目负责人完成 T0 人工确认。合入准备与生产审批分别处理。

### 8. Git 与安全状态

| 项目 | 结果 |
| --- | --- |
| 修改源码、测试、配置、既有报告 | 否 |
| 运行真实 DeepSeek、连接香港生产服务器或数据库 | 否 |
| 修改 API Key、预算、发送次数、账本和派发策略 | 否 |
| commit、push、PR、部署 | 否 |
| reset、clean、stash 变更、checkout | 否 |
| 原有工作区修改与三个 stash | 保留。第九批前已有的跟踪差异与未跟踪项按第 1 节范围核对。报告写入后，剔除唯一新增报告项，HEAD、分支、Git 状态、跟踪差异摘要和三个 stash 对象 ID 及顺序均与审查前一致 |
| 输出 | 同名目标在本轮开始前已存在，遵守既有报告只读约束，本轮另存带“本轮”后缀的报告 |

### 后续签核与复验状态（2026-11-21）

本报告上文“不通过，必须先整改”及 P1-04 阻断结论记录的是 P1-04 修复前的复验快照，不代表当前状态。后续 P1-04 修复及独立复验已完成；P1-01 至 P1-04 均已独立复验。可复核记录包括 `evidence-batch9-2026-11-21/p1-04/prior-p1-recheck.log`、`p1-04/green-recheck.log`、`p1-04/sqlite.log`、`p1-04/postgres.log` 和 `p1-04/ruff.log`。`p1-04/independent-review.md` 是当时的交接底稿，保留为历史记录，不作为最新状态依据。

项目负责人已批准第九批代码层 T0，第六至第九批已完成一次性人工统一签核；本轮用户明确授权在核验提交边界后提交第九批。P2-01 与 P2-02 已按已接受遗留风险处理，风险仍存在，未在本批中消除。

最终逐路径核对发现历史 `batch-files.txt` 漏列 `health-ai-app/src/features/recipes/RecipeAssistantDock.tsx`。该文件当前差异属于 S13 的单条恢复取消入口；未改写历史清单，最终 20 个源码及测试路径以同目录 `commit-files-final.txt` 为准。

本次提交只包括代码、测试、批次报告及第九批本地证据。不执行第八批生产数据库迁移，不连接香港生产环境、不发送真实 DeepSeek 请求，也不部署；这些生产操作仍需各自单独授权。

原始补丁和命令输出按证据原样保留，其中部分历史证据行以及旧版审核报告存在行尾空白。为不改写证据，本次只对源码、测试及当前说明执行无空白检查，并对原始证据逐文件记录 SHA-256；清单见 `evidence-batch9-2026-11-21/known-trailing-whitespace-sha256.txt`。这些空白不属于提交的业务源码或测试差异。


---

<a id="report-第六至九批-最终统一签核报告"></a>
## 轻食记第六至第九批最终统一签核报告

核对日期 2026-11-21。工作区 HEAD 为 `f31e459a73723b912c53fef50d26d34e6f4f661f`，分支 `master`。

### 统一签核结论

**整体具备提交负责人进行一次性人工统一签核的条件。** 不再设置第六、第七、第八、第九批各自独立的签核门槛。统一签核尚未完成，本报告不代签。

目前的技术审查结论没有已知未修复 P1。第六批报告记录 P0/P1 为零；第七批固定 v5 源码安全与恢复审查通过，最后两项首页与时钟问题也经后续复验关闭；第八批代码层 T0 已批准；第九批代码层 T0 已批准，P1-01 至 P1-04 均已复验，P2-01、P2-02 按已接受风险保留。

统一签核需看到并确认本文“待确认项”列出的证据范围。签核不包含第八批生产数据库迁移或任何正式部署授权。

### 第六至九批状态

| 批次 | 修改、测试与审查状态 |
| --- | --- |
| **第六批 C1/C12** | 13 个跟踪文件修改、2 个新增 UI 测试及执行报告已定位。报告记录 Node 832 通过、2 跳过，Jest 40 套件、391 用例通过，并记录两路独立 AI 审查及定向复验、P0/P1 为零。人工签核改由本次统一处理。13 个跟踪文件中 12 个和两份新增测试与第七批 v5 Exact 快照逐字节相同。 |
| **第七批 C6/C7** | 保留固定 v5 源码清单、独立测试 APK、88 份最终启动日志及逐次 SHA 索引，四档各有 20 个有效样本。837 项源码清单哈希均通过。后续 UI 复验关闭两个首页与时钟问题，定向测试 92 项通过。最后一轮未验证详情页，严格触摸 TTI、iOS、旧 APK 回退等仍是已披露范围。 |
| **第八批 C3/C4/S8** | 客户端 C3/C4 测量、S8 的 ORM 索引、Alembic 0010 迁移、升级降级重试回归和 T0 复验材料均保留。代码层 T0 已批准。**生产数据库迁移仍需单独授权。** |
| **第九批 S4/S10/S11/S12/S13** | 功能实现、回归及最终验收材料保留。按当前任务确认，P1-01 至 P1-04 均独立复验完成，P2-01、P2-02 已接受。P1-04 修复后连接池 32 项通过，SQLite 全量 369 通过、27 跳过，隔离 PostgreSQL 全量 396 通过。**代码层 T0 已批准。** |

报告中的测试数字来自各批既有日志，本轮没有重跑测试或迁移。 [第六批报告](#report-第六批-c1-c12-react渲染与ui响应结果) · [第七批报告与验收证据](#report-第七批-c6-c7-执行报告) · [第八批报告与证据](#report-第八批-c3-c4-s8-执行报告) · [第九批 P1-04 绿灯](../performance/evidence-batch9-2026-11-21/p1-04/green.log) · [SQLite 全量](../performance/evidence-batch9-2026-11-21/p1-04/sqlite.log) · [PostgreSQL 全量](../performance/evidence-batch9-2026-11-21/p1-04/postgres.log)

### 文件归属和提交依赖

第六批与第七、第八批没有共享源码路径。第七批 v5 Exact 验收快照含第六批 UI 修改，因此将第六批置于第七批之前可保持源码与性能证据对应。第八批新增后端 Alembic 0010，与第六、第七批无直接源码依赖。

第六批与第九批只共享 `health-ai-app/src/features/recipes/useRecipeSession.ts`。第六批增加 memoized session 返回对象，配合 memoized `RecipeStack` 稳定食谱页引用。第九批在此基础上增加按操作 ID 管理的恢复、单条取消、消息原位替换，并将 `cancelRecovery` 接入 session 返回值及 `RecipeAssistantDock.tsx`。该文件可按差异块分别提交。第六批先提交原 memo 实现，第九批后提交恢复增量。

建议代码提交分组及顺序如下。

1. **第六批**，13 个原始跟踪差异、2 个新增测试和第六批报告。共享文件只纳入 memo session 基线。
2. **第七批**，C6/C7 代码、测试、复现脚本、执行报告及所选关键证据索引。
3. **第八批**，C3/C4/S8 报告与证据、ORM 声明、迁移 0010 和迁移回归。代码提交不执行或授权生产迁移。
4. **第九批**，S4/S10/S11/S12/S13 代码、测试、执行及整改报告与证据。共享文件只纳入第九批恢复增量。

合并次序服务于审查和证据可追溯性，不授权提交操作。原始性能证据中体量较大的文件应继续保留原位，提交清单按具体路径选择。

### 待统一签核时确认的事项

- **第六批证据归档范围。** 执行报告保存审查结论和性能摘要，但没有单独的审查底稿；报告引用的原始 C1/C12 Profiler 临时目录当前不可用。统一签核应明确是否接受以现存报告摘要作为审查和指标记录。
- **第七批验收边界。** v5 Exact 的 837 项源码清单、APK、逐次日志和运行索引完整保留。后续复验通过历史日与当前日首页餐次、恢复及设备时间提示。详情页未计入后续复验通过，原验收材料中也记录该限制。
- **第九批 P1-04 状态文档。** 工作区的 `p1-04/independent-review.md` 仍是交接稿，原人工审核报告保留整改前暂停合入结论。当前任务确认的独立复验完成状态以修复后日志及负责人既有 T0 批准为准，签核应记录这一状态沿革。

上述事项不构成已知未修复 P1。若负责人要求重建历史原始测量或补充独立签核底稿，则会新增签核前置工作。

### 独立授权与工作区保留

第八批 `0010` 在生产环境的迁移执行仍需单独授权。迁移源码进入代码提交不等于允许更新生产数据库。**正式部署仍需单独授权。** 本轮没有执行数据库迁移、生产连接、Commit、Push、PR 或部署。

核对时工作区有 39 个跟踪文件修改，暂存区为空。此前 161,537 个非忽略未跟踪文件包含第六至九批报告、性能证据及其他历史材料。本报告是唯一新增文件。三个 stash 对象及次序保持不变。

| Stash | 对象 ID | 来源 |
| --- | --- | --- |
| `stash@{0}` | `6981ecde95ae78b5e4df07d39cf797c27fa0de58` | `codex/dependency-audit-2026-11-13` |
| `stash@{1}` | `f3c8f91eccdb9fdc0e8aa548a4587d925f36fe36` | `round4/wave1` |
| `stash@{2}` | `6f821da1c13d63c7fd60e45e5ea9d804df9746a0` | `ui/orea-redesign` |

工作区仍等待负责人完成一次性人工统一签核。统一签核通过后，代码按第六至第九批分组和上述次序进入后续 Git 操作。生产迁移和正式部署继续分别等待授权。

---

<a id="p1-7-delivery-2026-11-30"></a>
## 2026-11-30 P1-7 交付记录

本轮按已确认范围验收登录限流和现有会话刷新。工作树分支为 `codex/p1-sync-auth-meals-cache`，基线为 `aa60ffa3a6ed057643352b5db4c9698eb7aa265a`。

- 保留同源限流和记录写入上限。跨来源共享账号的真实密码校验次数，最多连续校验 8 次，用完后每 5 秒恢复 1 次。校验槽位满时返回 429，账号校验次数不扣减。
- 已登录设备可用有效刷新令牌恢复会话，持续争用下也通过了该回归。**没有有效刷新令牌的用户仍通过普通登录重试，持续争用时可能暂时无法登录。** 恢复码、邮箱登录链接及 UI 调整均不在本轮验收范围。
- 认证、代理和维护回归在 SQLite 上 32 项通过，2 项 PostgreSQL 专用用例跳过。隔离 PostgreSQL 17.12 上全部 34 项通过。`git diff --check` 通过。涉及的代码和用例见 [认证实现](../../backend/app/auth.py) 和 [认证回归](../../backend/tests/test_auth.py)。

---

<a id="p2-4-p1-9-closeout-2026-11-30"></a>
## 2026-11-30 P2-4 HK 单实例发布回滚与 P1-9 兼容矩阵复审收尾

本记录基于分支 `codex/p1-sync-auth-meals-cache` 的 `d802c93` 收口后端复审。Readiness 保留 `77c933f` 的基线故障测试，等第二批最终迁移（含 `0020` 及 `meal_photo_backups.content_kid`）合入后再在隔离 PostgreSQL 上重测基线并实施入口缓存。真机验收后置。

### P2-4｜HK 单 API 实例切换与回滚说明

- **验收范围**：**通过 HK 单 API 实例切换和回滚复审**（单实例已通过；无粘性多实例混跑暂不验收、待验收）。
- **最终上线构建应包含的提交**：以已验证旧版 `5994f34` 为切换前基线，直接切到包含 `d802c93` 的最终构建（含 `5994f34`、`db8e284`、`77c933f`、`d802c93`）。无需数据库迁移，无需额外预发过渡版。
- **禁止单独构建或回滚 `db8e284`**：`db8e284` 保留在 Git 历史中，但**禁止**将其单独构建为上线版本或回滚目标。
- **允许的回滚目标**：已验证且与当时数据库迁移兼容的旧构建（当前 `0017` 迁移基线对应 `5994f34`；后续若随新迁移一并发布，须回滚至与当时迁移版本兼容的已验证旧构建）。
- **曾单独运行 `db8e284` 环境的遗留快照风险、核对与恢复**：
  - **先确认影响范围**：先核对环境实际运行过的构建与时间窗口；仅在确认曾单独运行 `db8e284` 时，才进入遗留排查。排查须结合发布记录、快照创建时间（`created_at`）、账号（`user_id`）、代次（`generation`）与游标（`cursor`）缩小范围。合法的空账号快照（或空代次快照）同样没有 `health_sync_snapshot_items` 明细，**不得仅凭旧格式（小写 UUID）、正代次或明细行数为零就认定受影响**。只有确认快照属于 `db8e284` 写入且对应代次与游标原本应有记录时，才列为待定向处理快照；证据不足的范围标为**待核实**。
  - **分两类设备状态分别验收恢复**（本次仅补充核对步骤与验收条件，不执行数据库或客户端改动）：
    - **首次同步尚未完成的设备**：验收须证明受影响的旧快照失效后，客户端能够从第一页重开，完整取得所有记录及墓碑，并在最后一页提交正确游标。
    - **已经误标首次同步完成的设备（待验证）**：若客户端因旧版返回的错误空页写入了 `bootstrap_complete=1` 并推进游标，仅清理服务端快照**不会**触发该设备重新执行 bootstrap。须为该类设备单列识别与恢复验收：使用隔离数据重现误标状态，验证恢复后能补齐漏掉的记录及墓碑、保留未同步的本地编辑，并在完整恢复后提交正确游标；目前尚无此类恢复实测证据，明确标为**待验证**。

#### 验收证据（版本：`d802c93` vs `5994f34`；拓扑：HK 单 API 实例切换/回滚；环境：同一隔离 PostgreSQL 17.12，合成账号 3 条稳定排序记录 `meal-1`/`meal-2(deleted)`/`meal-3`，`limit=1`）

1. **新版首屏 → 旧版续页（回滚切换中）**：新版 `d802c93` 首屏返回 `meal-1`（`next_offset=1, cursor=3`，`health_sync_snapshot_items` 写入 0 行）；旧版 `5994f34` 接手同一 `snapshot_id`、`offset=1` 续页返回 `404 snapshot_expired`（不再返回空页）。客户端按 [cloudSync.ts](../../health-ai-app/src/application/cloudSync.ts) 既有恢复逻辑清零 `bootstrap_snapshot_id`/`bootstrap_offset`/`bootstrap_complete` 并从第一页自动重开，经旧版逐页完整恢复全部 3 条记录及墓碑，最后才标记 `bootstrap_complete=1` 并提交最终客户端游标 `cursor=3`。
2. **回滚后旧版无 `snapshot_id` 首次同步 & 新版接手旧版快照**：
   - 回滚到 `5994f34` 后，不传 `snapshot_id` 在同代次同游标（`generation=1, cursor=3`）发起首次同步时，旧版不复用新版 `v2:` 负代次元数据行，而是建立或复用带完整明细的旧格式快照并分页返回全部 3 条记录，最终客户端游标 `cursor=3`。
   - 旧版 `5994f34` 创建快照并返回首屏后，分页期间执行新增（`meal-0`）、更新（`meal-1`）与删除（`meal-3`）使游标推至 `6`；新版 `d802c93` 接手同一 `snapshot_id` 续页时仍严格返回原游标 `cursor=3` 对应的固定版本，后续 `pull(cursor=3)` 交付游标 `4`、`5`、`6` 的增量变更。
3. **无粘性多实例混跑限制（暂不验收）**：已在隔离 PG 17.12 上复现——在无粘性严格交替的多实例混跑中，若首屏请求持续落到新版、续页请求持续落到旧版，客户端会反复触发 `404 snapshot_expired` 重开，虽保持原游标（不丢记录、不提前完成）但无法完成首次同步。若后续改为多实例滚动混跑，需在实际路由（如会话粘性或受控切换）下实测完整分页与最终客户端游标后再单独验收。
4. **快照写入与耗时对比（隔离 PG 17.12，`N=3000` 合成数据，`limit=100`）**：单份快照写入行数由 `3,001` 降至 `1`（-99.97%），首屏耗时 `27.64 ms` → `2.20 ms`（-92.1%），全分页 `162.72 ms` → `94.26 ms`；4 份保留快照写入行数由 `12,014` 降至 `4`（0 行明细）。
5. **回归结果**：同步、照片、Readiness、迁移、认证、维护与复审回归在 SQLite 上 84 通过 / 6 跳过（PG 专用），在隔离 PostgreSQL 17.12 上全部 86 通过 / 0 跳过；涉及代码与用例见 [健康同步实现](../../backend/app/health_sync.py) 与 [同步回归](../../backend/tests/test_sync.py)。

### P1-9｜同步同意版本兼容矩阵（修订版，待规则确认；本轮不改生产判定与存量行）

对照已落库的 `health-privacy-2026-11-27.2` 缺回执历史行（`photo_receipt IS NULL`）与有效回执 `.2` 行（`photo_receipt IS NOT NULL`，假设 `HealthSyncHead` 已存在）：

| 入口 / 操作 | 缺回执 `.2` 行（原设备 `device-a`） | 缺回执 `.2` 行（其他设备 `device-b`） | 有效回执 `.2` 行（原设备 & 其他设备） | 拟议行为（待确认） |
|---|---|---|---|---|
| **提交同意 `POST /v1/sync/consent`（传 `.2`）** | 现有：`account_photo_receipt()` 为空；校验当前 `AccountAgreement`（缺则 `403 photo_policy_required`）后原地补签有效 `photo_receipt`，返回 `200 accepted`。 | 现有：校验当前 `AccountAgreement` 后新增 `(user_id, device-b, .2, photo_receipt=<uuid>)`，返回 `200 accepted`。 | 现有：`account_photo_receipt()` 非空，直接早退返回 `200 accepted`（复用已有回执）。 | 保留补签自愈路径；非白名单未知版本统一拒收 `409 agreement_version_changed`。 |
| **登录 `POST /v1/auth/login`（`sync_consent="check"`）** | 现有：凭据有效且其他检查通过时读取已有账号级回执，因 `photo_receipt` 为空返回 **`403 sync_consent_required`**，不签发会话。 | 现有：同左，返回 **`403 sync_consent_required`**，不签发会话。 | 现有：凭据有效且其他检查通过时读取到有效账号级回执，继续签发会话返回 **`200 Tokens`**。 | 保持不变。 |
| **注册 `POST /v1/auth/register`（`sync_consent="check"`）** | 现有：请求通过参数校验、限流、协议版本检查和邮箱查重等前置检查，且同步服务可用后，才进入 `check` 校验（邮箱已存在且走到查重时返回 `409 email_in_use`）。校验对象为新创建的用户，无法沿用已有账号回执；新用户无账号级回执，返回 **`403 sync_consent_required`**，不提交注册事务也不签发会话。 | 现有：同左（通过上述前置检查且同步服务可用后进入 `check` 校验，因新用户无回执返回 **`403 sync_consent_required`**，不提交注册事务也不签发会话，不会凭已有账号回执返回 `201`）。 | 现有：同左（注册创建的是新用户，不读取已有账号回执；与 `/login` 读取已有账号回执区分。通过前置检查且同步服务可用后进入 `check` 校验，返回 **`403 sync_consent_required`**，不提交注册事务也不签发会话）。 | 保持不变。 |
| **查询状态 `GET /v1/sync/consent`** | 现有：返回 `enabled=False, can_revoke=True, photo_receipt=None`（与原设备当前读写放行不一致）。 | 现有：同左，`enabled=False, can_revoke=True, photo_receipt=None`。 | 现有：返回 `enabled=True, can_revoke=True, photo_receipt=<uuid>`。 | 保持 `enabled=False, can_revoke=True, photo_receipt=None`，并使 `authorized_head()` 与之对齐。 |
| **撤销同意 `DELETE /v1/sync/consent`** | 现有：按 `user_id` 删除全部同意行，返回 `200 enabled=False`。 | 现有：同左。 | 现有：同左。 | 保持不变。 |
| **健康同步读写（`bootstrap`/`push`/`pull`/`reset`）** | 现有：`authorized_head()` 命中同设备匹配分支（`device_id == 'device-a'` 且 `!= PHOTO_CONSENT_VERSION`），**实际放行（200）**。 | 现有：不命中同设备分支且 `ACCOUNT_SYNC_CONSENT` 为 `False`，返回 **`403 sync_consent_required`**。 | 现有：命中 `ACCOUNT_SYNC_CONSENT`，跨设备**放行（200）**。 | 收口同设备漏洞：缺回执 `.2` 行在原设备与其他设备统一返回 `403 sync_consent_required`。 |
| **照片设备同意 `POST /v1/sync/photos/consent`** | 现有：`authorize()` 命中同设备分支放行；有当前 `AccountAgreement` 写入 `PHOTO_CONSENT_VERSION` 返回 `200`（缺协议 `403 photo_policy_required`）。 | 现有：`authorize()` 失败，返回 **`403 sync_consent_required`**。 | 现有：`authorize()` 放行；有当前协议返回 `200`，缺协议 `403 photo_policy_required`。 | 随 `authorized_head()` 收口，缺回执 `.2` 行原设备也返回 `403 sync_consent_required`。 |
| **照片上传 `POST /v1/sync/photos/upload`** | 现有：`authorize()` 放行；不带 `consent_receipt` 且本设备有 `PHOTO_CONSENT_VERSION` 行时放行 `200`（否则 `403 photo_consent_required`）；带任何 `consent_receipt` 均 `403 photo_consent_required`。 | 现有：`authorize()` 失败，返回 **`403 sync_consent_required`**。 | 现有：带匹配 `consent_receipt` 放行 `200`；不带时仅本设备有 `PHOTO_CONSENT_VERSION` 行才放行；不匹配 `403 photo_consent_required`。 | 随 `authorized_head()` 收口，缺回执 `.2` 行统一返回 `403 sync_consent_required`。 |
| **照片校验 `POST /v1/sync/photos/verify`** | 现有：`authorize()` 经同设备分支放行；请求上下文校验通过后，跳过单项照片缺失，返回 **`200 {"confirmed": [...]}`**（全部缺失或未确认时返回 **`200 {"confirmed": []}`**）。 | 现有：`authorize()` 失败，返回 **`403 sync_consent_required`**。 | 现有：`authorize()` 放行；跳过单项照片缺失，返回 **`200 {"confirmed": [...]}`**（全部缺失或未确认时为 **`200 {"confirmed": []}`**）。 | 随 `authorized_head()` 收口，缺回执 `.2` 行在原设备与其他设备统一返回 `403 sync_consent_required`。 |
| **照片下载 `POST /v1/sync/photos/download`** | 现有：`authorize()` 经同设备分支放行；照片完整且分块存在返回 `200`，若照片不存在、尚未校验完成或所需分块不存在则返回 **`404 photo_not_found`**。 | 现有：`authorize()` 失败，返回 **`403 sync_consent_required`**。 | 现有：`authorize()` 放行；照片完整且分块存在返回 `200`，若照片不存在、尚未校验完成或所需分块不存在则返回 **`404 photo_not_found`**。 | 随 `authorized_head()` 收口，缺回执 `.2` 行在原设备与其他设备统一返回 `403 sync_consent_required`。 |

- **停发非托管包与存量授权行有效性决策状态**：
  - **停发非托管包（已确认）**：后续不再发布非托管包，新发客户端不再发起 `.1` / `2026-11-23.1` 新同意提交。
  - **待确认项**：（1）服务端 `POST /v1/sync/consent` 是否继续接受 `.1` 及旧设备级版本的新同意提交（或统一返回 `409 agreement_version_changed`）；（2）存量 `.1` 账号级行、存量旧设备级授权行（如 `2026-11-23.1`）以及缺回执 `.2` 行是否继续有效（含缺回执 `.2` 行是否立即在 `authorized_head()` 失效、仅保留 `can_revoke=True` 与重提 `.2` 补签）。矩阵中各行拟议规则均保持**待确认**；本轮不修改生产授权判定，也不删除或改写任何存量行。

---

<a id="p1-9-compat-rules-2026-11-30"></a>
## 2026-11-30 P1-9 同步同意兼容规则、影响与实施回归口径（待确认）

- **独立工作树与基线**：工作树 `/private/tmp/qingshi-p1-9-sync-consent-compat`，分支 `codex/p1-9-sync-consent-compat-rules`，基线 `master` SHA `b48edfd2cc8eac9f7cdba2169dcf7bf488d6bc20`（已包含 `a24872ab8ef2242d3df6389876d3f00f5b1b9a2c`）。
- **范围约束**：沿用上节 [P1-9 兼容矩阵](#p2-4-p1-9-closeout-2026-11-30) 及两条已核实语义；本轮仅补版本来源证据、两项可确认决定、全量存量行与混合行兼容矩阵、产品决策汇总和后续实施回归清单。**生产授权判定代码与存量数据库行本轮保持现状，不做任何修改**；第二批与 P1-8 照常，真机验收后置。
- **存量规模说明（未知）**：仓库及香港升级记录（[vc63 准备与香港执行](QINGSHI_VC63_BACKEND_READINESS.md)）仅核对了 `0016 -> 0017` 迁移前后表总行数一致，且 `auth_sessions` 不记录客户端 APK 构建号；生产库 `health_sync_consents` 各 `privacy_version` 与 `photo_receipt IS NULL/NOT NULL` 分布，以及线上仍活跃的 `0.4.0–0.4.3 / vc51–vc61` 设备规模均无只读统计证据，以下涉及生产存量规模处均标为**未知**。
- **保留已核实语义**：
  1. `POST /v1/auth/register` 通过参数校验、限流、协议版本检查、邮箱查重等前置检查且同步服务可用后，进入 `sync_consent="check"` 时校验的是**新创建用户**（无法沿用已有账号回执，返回 `403 sync_consent_required`，不提交注册事务也不签发会话；邮箱已存在且走到查重时返回 `409 email_in_use`）。
  2. `POST /v1/sync/photos/verify` 授权通过并校验批次上下文一致后，跳过缺失单项，返回 `200 {"confirmed": [...]}`（全部缺失或未确认时返回 `200 {"confirmed": []}`）；`POST /v1/sync/photos/download` 授权通过后，针对餐食/描述符缺失或已删、备份未校验完成或所需分块不存在统一返回 `404 photo_not_found`。

### 1. 版本来源核实（正式构建 Git 历史 / 客户端实际请求 / 迁移 / 测试夹具）

| 版本字符串 | 类别 / 证据状态 | 正式构建 Git 历史与客户端实际请求 | 服务端与迁移核实 | 能否进入兼容白名单 |
|---|---|---|---|---|
| `health-privacy-2026-11-27.2`（简称 `.2`） | **现行正式版本**（已核实） | 托管端 `0.4.4 / vc63`（`a19bde3`）、`vc64–vc65`、`0.4.5 / vc66`（`c880e99`）、`0.4.6 / vc67`（`bb09265`）、`0.4.7 / vc68`（`2b6ab65`）、`0.4.8 / vc69`（`3105d30`）及二批 `0.4.9 / vc70`（`aa60ffa`）实际向 `POST /v1/sync/consent` 发送该值（[cloudSync.ts](../../health-ai-app/src/application/cloudSync.ts#L270-L271)、[agreements.ts](../../health-ai-app/src/application/accounts/agreements.ts#L5)）；`vc63` 同期也随登录/注册 `sync_consent` 发送该值，`vc66+` 改为登录后弹窗通过 `POST /v1/sync/consent` 提交。 | `sync_schemas.py` 常量 `HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION`；`0017` 新增可空 `photo_receipt VARCHAR(36)` 无默认值无回填；有效行须 `photo_receipt IS NOT NULL`。 | **是（主版本，必选）**。 |
| `2026-11-23.1` | **已确认发布过的旧设备级版本**（已核实） | 正式 `hosted-internal` APK `0.4.0 / vc51`（`7e3c1ab`）、`0.4.1 / vc52–vc55`（`98dbf8c`–`47b9f5a`）、`0.4.2 / vc57–vc59`（`b3477b3`–`eda159b` / `1ada118`）、`0.4.3 / vc61`（`7abd0dd`）实际向 `POST /v1/sync/consent` 发送该值（`0.4.0–0.4.1` 读 `CURRENT_AGREEMENTS.privacy_version`，`0.4.2–0.4.3` 显式固定 `HEALTH_SYNC_CONSENT_VERSION = '2026-11-23.1'`）。 | 服务端 `POST /v1/sync/consent` 走通用分支落库 `photo_receipt=NULL`；`authorized_head()` 靠 `device_id == body.device_id` 放行原设备。生产存量规模**未知**。 | **待产品确认**（有正式发布证据；决定 1 / 决定 2 分别表决）。 |
| `meal-photos-2026-11-26.1` | **已确认发布过的照片专用设备级版本**（已核实） | `0.4.2 / vc59`（`fd0fe3c` / `eda159b`）与 `0.4.3 / vc61`（`7abd0dd`）经 `POST /v1/sync/photos/consent` 写入；客户端迁移 v16/v17 与 [mealPhotoCloud.ts](../../health-ai-app/src/application/mealPhotoCloud.ts#L31) 在 `consent_receipt IS NULL` 时识别本地 `meal_photo_backup_consent`。 | `meal_photos.py` 常量 `PHOTO_CONSENT_VERSION`；`POST /v1/sync/consent` 明确拒绝并返回 `403 photo_consent_required`；`authorized_head()` 与 `GET /v1/sync/consent` 均按 `!= PHOTO_CONSENT_VERSION` 排除。生产存量规模**未知**。 | **不入 `/v1/sync/consent` 白名单**（继续走照片专用边界）。 |
| `health-privacy-2026-11-27.1`（简称 `.1`） | **本地状态标记 + 未见正式 APK 记录的过渡版本**（需严格区分） | **① 托管端本地标记（不发服务端）**：`vc63–vc70` 的 [cloudSync.ts](../../health-ai-app/src/application/cloudSync.ts#L35) 与 [nativeRuntime.ts](../../health-ai-app/src/infrastructure/accounts/nativeRuntime.ts#L86-L94) 因 `accountScopedConsent=true`，仅将 `.1` 用作本地 SQLite `sync_state.privacy_version` 与 `MealPhotoCloud.requiredHealthPrivacyVersion` 的“账号级同步已启用”状态标记，**从不向 `POST /v1/sync/consent` 发送 `.1`**。<br>**② 非托管分支（已确认停发）**：仅当 `accountScopedConsent=false` 时 `cloudSync.ts:237,481` 才会发送 `.1`，但**停发非托管包为已确认决定**。<br>**③ 历史过渡提交**：`e728a60`（2026-11-27，`package.json` 仍为 `0.4.3`）曾短暂由 `changeAccountConsent(true)` 发送 `.1`，但 [APK 索引](ANDROID_APK_INDEX.md) 中**无 `e728a60` 正式 APK 发布记录**（`vc61` 为 `7abd0dd`，下一正式记录为已切 `.2` 的 `0.4.4 / vc63` `a19bde3`）。 | `health_sync.py` 常量 `HEALTH_SYNC_CONSENT_VERSION`，并写入 `ACCOUNT_SYNC_CONSENT`（跨设备放行健康同步，不签发 `photo_receipt`）；`POST /v1/sync/consent` 走通用分支且不校验 `AccountAgreement`。生产存量规模**未知**。 | **待产品确认**（无正式发布 APK 证据，仅存在过渡提交与服务端常量；新提交推荐停收，存量按决定 2 表决）。 |
| `2026-11-26.1` | **账号通用协议版本（非同步同意版本）** | 仅用于 `AccountAgreement`（`/v1/auth/register`、`PUT /v1/me/agreements`、`GET /v1/me` 头 `X-Qingshi-Privacy-Version`）。在 `fd0fe3c` 升至 `2026-11-26.1` 的同一提交中，`cloudSync.ts` 已改为固定 `'2026-11-23.1'`，**从未由任何正式客户端发给 `POST /v1/sync/consent`**。 | `auth_schemas.py` `CURRENT_AGREEMENTS`；无同步同意来源。 | **否（无正式同步发布证据，不得入白名单）**。 |
| `privacy-2026-11-24`、`p1`、`privacy-v1`、`old`、`expired` | **测试值**（仅测试夹具） | 仅见于 `backend/tests/test_sync.py:73,123`、`backend/tests/test_auth.py:311,744`、`docs/reports/evidence/qingshi-041-postgresql/migration_validate.py:159` 及 `health-ai-app/__tests__/cloud-sync-*.test.ts`，**无任何客户端源码或正式构建证据**。 | 当前 `POST /v1/sync/consent` 未做白名单校验，测试中误可写入并凭同设备放行。 | **严禁入白名单**（列入白名单前须有正式版本证据；收紧实施时同步改造 `test_sync.py` 夹具）。 |
| 缺回执 `.2` 行（`privacy_version='.2' AND photo_receipt IS NULL`） | **历史异常 / 迁移前遗留形态** | 仅可能由客户端在后端升级 `0017` 之前向 `0016` 后端提前提交 `.2`（当时走通用插入分支无 `photo_receipt` 列），或异常手工写库形成；`0017` 迁移未回填历史行。 | 现网 `ACCOUNT_SYNC_CONSENT` 判定为 `False`，但 `authorized_head()` 的同设备分支误放行原设备。生产存量规模**未知**。 | 不涉及新提交白名单；存量按决定 2 处理。 |

---

### 2. 决定 1：旧版新提交（`POST /v1/sync/consent`）

- **固定前提（不参与分歧）**：
  - 传入 `.2`（`health-privacy-2026-11-27.2`）：维持现行 `ensure_account_consent()` 语义——已有有效 `photo_receipt` 则幂等早退 `200 {"status": "accepted"}`；否则校验当前 `AccountAgreement`（`2026-11-26.1`，缺则 `403 photo_policy_required`），确保 `HealthSyncHead` 存在，必要时清理孤立 `PHOTO_CONSENT_VERSION` 行，并生成/原地补签 UUID `photo_receipt` 返回 `200 {"status": "accepted"}`。
  - 传入 `meal-photos-2026-11-26.1`：继续返回 `403 photo_consent_required`。
  - 传入未列入正式发布白名单的任意未知字符串或测试值（含 `privacy-2026-11-24`、`p1`、`2026-11-26.1` 等）：拟统一拒绝返回 **`409 agreement_version_changed`**（与 `ensure_account_consent()` 及登录/注册 `sync_consent` 拒绝码一致；缺 Vault 先返回 `503 sync_unavailable`）。
  - 托管端 `0.4.4 / vc63`–`0.4.9 / vc70` 实际均发送 `.2`，**停收 `.1` 与 `2026-11-23.1` 对所有 `vc63+` 正式托管包零影响**；非托管包已确认停发。

#### 决定 1 方案对比矩阵（`.1` 与已确认发布过的旧设备级版本 `2026-11-23.1`）

| 评估对象 / 方案 | 当前行为 | 拟议规则与响应码 | 客户端升级或重新同意路径 | 对仍在使用旧版设备的实际影响（兼容影响） | 待确认项 |
|---|---|---|---|---|---|
| **对象 A：`.1` 新提交** — **方案 1A（继续接受）** | `POST /v1/sync/consent` 传 `.1` 走通用分支，不校验 `AccountAgreement`，建 `HealthSyncHead` 并写入 `(user_id, device_id, .1, photo_receipt=NULL)`，返回 `200 {"status": "accepted"}`。 | 保留 `.1` 在新提交白名单内，继续返回 `200 {"status": "accepted"}`（不签发账号级 `photo_receipt`；后续读写权限按决定 2 的 D2-a 规则执行）。 | 无需升级即可新开 `.1` 授权；若要开启账号级照片上传回执，须换装托管包 `vc63+` 并在「设置 → 云同步」先关（`DELETE`）再开提交 `.2`。 | 仅影响已停发的非托管包或未正式发版的 `e728a60` 内部包；但会长期保留“绕过 `AccountAgreement` 校验直接获跨设备健康同步（及现状下跨设备照片 `verify`/`download`、满足协议时 `/photos/consent` 与旧设备照片上传入口）”的旧口子，且持续产生无账号照片回执的 `.1` 新存量。 | 需确认是否存在必须保留 `.1` 新提交的非托管或内部历史设备（目前无证据，活跃数**未知**）。 |
| **对象 A：`.1` 新提交** — **方案 1B（保留兼容窗口）** | 同上，返回 `200 accepted`。 | 设固定截止日（如 14–30 天）在白名单内暂收 `.1` 并加计数日志（或额外补校验 `AccountAgreement`），到期切至 `409 agreement_version_changed`。 | 窗口期内可继续提交；窗口期后收到 `409`，须安装托管包 `vc63+`（推荐 `vc69+`）重新同意 `.2`。 | 需额外维护窗口开关与日落清理；因无正式 APK 对应 `.1` 且非托管包已停发，窗口收益极低。 | 需确认窗口截止日与是否要求补校验 `AccountAgreement`。 |
| **对象 A：`.1` 新提交** — **方案 1C（停止接受，推荐）** | 同上，返回 `200 accepted`。 | `POST /v1/sync/consent` 拒绝 `.1`，统一返回 **`409 agreement_version_changed`**（不建 `HealthSyncHead`、不落库）。 | 非托管/内部 `e728a60` 端收到 `409` 后无法原地提交 `.2`，须覆盖升级或改用正式托管 APK `vc63+`（推荐 `vc69+`），通过登录后弹窗或「设置 → 云同步」同意 `.2`。 | **正式托管包 `vc63–vc70` 零影响**（它们只把 `.1` 当本地状态标记，发往服务端的是 `.2`）。若存在未升级的 `e728a60`/非托管端首次开启同步：非托管分支 `handleFailure` 置 `last_status='error', last_error='agreement_version_changed'` 停止重试，`e728a60` 托管分支 `changeAccountConsent` 抛 `409`；本机数据均保留不丢失，已有存量 `.1` 行同步不受此决定直接影响（另见决定 2）。 | 确认是否立即停收 `.1` 新提交。 |
| **对象 B：已确认旧设备级 `2026-11-23.1` 新提交** — **方案 1A（继续接受）** | `POST /v1/sync/consent` 传 `2026-11-23.1` 走通用分支，不校验 `AccountAgreement`，写入设备级行（`photo_receipt=NULL`），返回 `200 {"status": "accepted"}`。 | 长期将 `2026-11-23.1` 列入新提交白名单，继续返回 `200 {"status": "accepted"}`（仅授权该 `device_id`；`GET` 仍返 `enabled=False, can_revoke=True`）。 | `0.4.0–0.4.3 / vc51–vc61` 无需升级即可在新设备/首次开启健康同步；后续升级到 `vc63+` 后，在设置页显示「仅旧设备授权」，须先撤销再开启或重登弹窗升级到 `.2`。 | 持续产生仅限单设备、无 `AccountAgreement` 校验、无法跨端恢复的新旧版行，与现行账号级 `.2` 授权模型长期分裂。 | 需确认是否长期支持 `vc51–vc61` 新开启同步（拍板证据当前**未知**，见第 4 节 D1-b 证据要求）。 |
| **对象 B：已确认旧设备级 `2026-11-23.1` 新提交** — **方案 1B（保留兼容窗口，待确认选项）** | 同上，返回 `200 accepted`。 | 对 `2026-11-23.1` 保留短兼容窗口（非白名单未知字符串仍拒收；`.1` 仍按 D1-a 独立决定，不随 D1-b 绑定），期间按固定口径观测实际提交量（写明观察时段、覆盖范围，并同时统计总请求数与按 `(user_id, device_id)` 去重设备数以区分重试）；窗口到期且满足收口条件后对 `2026-11-23.1` 切为 **`409 agreement_version_changed`**。 | 窗口期内 `vc51–vc61` 可继续新开同步；窗口结束后收到 `409`，须覆盖升级至 `vc63+`（推荐 `vc69+`）重新同意 `.2`（若账号仍为 `2026-11-23.1` 通用协议，须先在「账号与安全」确认 `2026-11-26.1`）。 | 在缺少旧端新提交量与设备证据时提供过渡缓冲，可凭代表性观察窗口内的实际提交量平滑收口；代价是两阶段发布与短期继续允许产生设备级历史行。 | **当前证据未知，保留与 1C 并列待确认**；若选 1B，需确认观察时段、覆盖范围、重试计数口径与日落截止条件。 |
| **对象 B：已确认旧设备级 `2026-11-23.1` 新提交** — **方案 1C（停止接受，待确认选项）** | 同上，返回 `200 accepted`。 | 对 `2026-11-23.1` 停止接受，返回 **`409 agreement_version_changed`**（不建 `HealthSyncHead`、不落库；`.1` 仍按 D1-a 独立决定）。 | 仍在 `0.4.0–0.4.3 / vc51–vc61` 的设备无法原地升级协议（常量硬编码为 `2026-11-23.1`），**必须覆盖安装托管 APK `vc63+`（推荐 `vc69+`）**；升级保留本机 SQLite 与会话，随后在「设置 → 云同步」开启（或重登弹窗确认）提交 `.2`（若缺 `2026-11-26.1` 协议，弹窗引导先在「账号与安全」确认）。 | **关键客户端细节（经 `7abd0dd` 源码核实）**：`vc51–vc61` 收到 `409 agreement_version_changed` 后，`api.ts` 归类 `kind='invalid'`（非暂态，不会无限重试），`handleFailure` 写入 `last_status='error', last_error='agreement_version_changed'`；但旧版 `SyncSettingsScreen` 不展示 `AccountError.message`（“协议版本已更新…”），界面仅显示「有记录未同步」/「同步未完成，请重试。」，且因 `cycle()` 已将 `last_status` 从 `consent_pending` 改为 `syncing` 再落为 `error`，再次点击「立即同步」会跳过 `/consent` 直接请求 `/bootstrap` 或 `/push` 得到 `403 sync_consent_required`。本机所有记录与离线使用不受破坏；**已签过 `2026-11-23.1` 的存量设备不受本条（新提交）影响，取决于决定 2**。 | **当前证据未知，保留与 1B 并列待确认**；仅凭同意表存量行数无法判断是否还有设备会发起新提交，须凭代表性观察窗口实际提交量或可核实的旧端设备证据拍板（见第 4 节 D1-b）。 |

---

### 3. 决定 2：存量授权行处理矩阵（7 类存量行，含混合存量行）

以下均以 `HealthSyncHead` 已存在（除仅照片专用行可能无 `HealthSyncHead` 外）且用户会话有效为前提；所有入口均按实际代码核对（[health_sync.py](../../backend/app/health_sync.py#L49-L285)、[meal_photos.py](../../backend/app/meal_photos.py#L237-L471)、[auth.py](../../backend/app/auth.py#L296-L391)、[cloudSync.ts](../../health-ai-app/src/application/cloudSync.ts#L183-L348)、[SyncSettingsScreen.tsx](../../health-ai-app/src/features/me/SyncSettingsScreen.tsx#L76-L153)）。

#### 3.1 七类存量授权行全维对照表

| 存量行类别（生产规模） | 维度 | 当前行为（生产现状） | 拟议规则（待确认） | 兼容影响 | 待确认项 |
|---|---|---|---|---|---|
| **1. `.1` 账号级行**<br>`health-privacy-2026-11-27.1`, `photo_receipt=NULL`<br>（存量规模：**未知**） | **原设备 `device-a` & 其他设备 `device-b` 健康同步**（`bootstrap/push/pull/reset`） | `ACCOUNT_SYNC_CONSENT` 为 `True`，**原设备与其他设备均 200 放行**。 | **选项 2A-1（保留 `.1` 现有全部权限，推荐过渡）**：原设备与他端健康同步继续 `200` 放行。<br>**选项 2A-2（保留 `.1` 健康同步，同时收紧部分或全部照片权限 — 单独产品决定）**：原设备与他端健康同步仍 `200` 放行。<br>**选项 2B（严格收口，存量 `.1` 整体失效）**：从 `ACCOUNT_SYNC_CONSENT` 与同设备分支移除 `.1`，原设备与他端统一 **`403 sync_consent_required`**。 | 2A-1 / 2A-2 对已有 `.1` 跨设备健康同步零中断；2B 会立即阻断存量 `.1` 设备的健康同步与照片访问，须补签 `.2` 后恢复（本机数据保留）。 | 确认存量 `.1` 行采用 **2A-1（保留现有权限）**、**2A-2（保留健康同步但收紧部分或全部照片权限，单独决定）**，还是 **2B（整体失效）**。 |
| | **原设备 & 其他设备 照片访问**（`photos/consent`、`upload`、`verify`、`download`） | `.1` 不签发账号级 `photo_receipt`（带任何 `consent_receipt` 的 `upload` 均 **`403 photo_consent_required`**）；但 `authorize()` 经 `ACCOUNT_SYNC_CONSENT` 在两端均放行：<br>① `photos/consent`：账号有现行通用协议 `2026-11-26.1` 时允许为请求设备建立 `meal-photos-2026-11-26.1` 设备级授权返 **`200`**（缺协议返 `403 photo_policy_required`）；<br>② `upload`：省略 `consent_receipt` 且请求设备已有 `meal-photos-2026-11-26.1` 行时仍可走旧上传入口返 **`200`**（否则返 `403 photo_consent_required`）；<br>③ `verify`：跨设备放行，跳过缺项返 **`200 {"confirmed": [...]}`**（全缺/未确认返 **`200 {"confirmed": []}`**）；<br>④ `download`：跨设备放行，完整返 **`200`**，缺失资源返 **`404 photo_not_found`**。 | **若选 2A-1（保留 `.1` 现有权限）**：跨设备 `verify`（缺项仍返 `200` 确认列表）、跨设备 `download`（缺失仍返 `404 photo_not_found`）、请求设备已有 `meal-photos-2026-11-26.1` 时省略 `consent_receipt` 的旧 `upload`（`200`）继续允许；**`photos/consent` 沿用现状**（有 `2026-11-26.1` 通用协议时仍允许建立设备级照片授权，缺协议 `403 photo_policy_required`）；账号级照片上传（带 `consent_receipt`）仍须补签 `.2`。<br>**若选 2A-2（保留 `.1` 健康同步，同时收紧部分或全部照片权限 — 单独产品决定）**：可按接口逐项收紧，被收紧项在原设备与他端均在授权检查阶段返回 **`403 photo_consent_required`**（授权被拒绝，不进入资源查找）：<br>• 收紧 `photos/consent`：禁止仅凭 `.1` 新建设备级照片授权，两端返 `403 photo_consent_required`；<br>• 收紧 `upload`：禁止省略 `consent_receipt` 走旧设备上传入口，两端无论是否带回执均返 `403 photo_consent_required`；<br>• 收紧 `verify`：两端返 `403 photo_consent_required`（区别于未收紧/授权通过时遇缺项返 `200 {"confirmed": [...]}`）；<br>• 收紧 `download`：两端返 `403 photo_consent_required`（区别于未收紧/授权通过时遇缺失资源返 `404 photo_not_found`）。<br>补签 `.2` 获得有效 `photo_receipt` 后，两端上述被收紧的照片权限全部恢复放行。<br>**若选 2B（存量 `.1` 整体失效）**：两端 4 个照片接口均在 `authorize()` 处统一返 **`403 sync_consent_required`**（授权被拒绝，不进入 `verify` `200` 列表或 `download` `404 photo_not_found`）。 | 2A-1 完全沿用现状、不破坏既有跨设备 `verify`/`download` 与旧设备照片上传，同时维持“无账号级 `photo_receipt`”边界；2A-2 允许产品在不中断 `.1` 健康同步的前提下，按“仅收紧写入（`photos/consent` + 旧 `upload`）”或“收紧全部 4 个照片接口”精确收口，但会影响依赖 `.1` 做跨端照片恢复或旧设备上传的账号，直至补签 `.2`；2B 同步阻断健康与照片直至补签 `.2`。 | **单独产品决定（D2-a 照片子项）**：在保留 `.1` 健康同步时，选择 **2A-1（含沿用 `/photos/consent`）** 还是 **2A-2（逐项勾选拟收紧的 `photos/consent` / `upload` / `verify` / `download`）**；若选 2B 则无需勾选子项。 |
| | **`GET /v1/sync/consent`** & **登录/注册 `sync_consent="check"`** | `GET` 返 **`enabled=True, can_revoke=True, photo_receipt=None`**；登录 `check` 因 `account_photo_receipt()` 为空返 **`403 sync_consent_required`**（不发会话）；注册 `check` 校验新用户返 **`403 sync_consent_required`**（不提交事务）。 | 若选 **2A-1 或 2A-2**：`GET` 与登录/注册均保持不变（`enabled=True, can_revoke=True, photo_receipt=None`）。<br>若选 **2B**：`GET` 改为 **`enabled=False, can_revoke=True, photo_receipt=None`**；登录/注册 `check` 仍为 **`403 sync_consent_required`**。 | 托管端在 2A-1 / 2A-2 下显示已开启开关 + 提示“当前授权仅涵盖健康记录。”；在 2B 下托管端下轮 `cycle()` 读取 `enabled=False` 自动清除本地启用标记，设置页显示「仅旧设备授权」。 | 同上（若选 2B，确认 `can_revoke` 保持 `True` 以允许用户一键撤销）。 |
| | **撤销与补签 / 重新同意** | **允许撤销**：`DELETE /v1/sync/consent` 删该用户全部同意行返 `200 enabled=False`。<br>**补签/升级到 `.2`**：协议层直接 `POST /v1/sync/consent` 传 `.2` 可新增 `.2` 有效回执行（缺 `2026-11-26.1` 协议返 `403 photo_policy_required`）；**当前托管端 UI**因开关为“开”态（`consentActive=true`）且 `shouldOfferConsent()` 为 `false`，用户需在「设置 → 云同步」**先关（撤销）→ 再开（确认弹窗提交 `.2`）**。 | 保持允许 `DELETE` 撤销与 `POST .2` 补签升级（补签成功后获得有效 `photo_receipt`，按有效 `.2` / 混合行 7A 恢复完整跨设备健康同步与照片 4 接口权限）；若选 2B，`GET` 变为 `enabled=False, can_revoke=True`，用户亦可在托管端**退出并重新登录直接触发弹窗补签 `.2`**，或在设置页**先关再开**提交 `.2`。 | 若选 2A-1 或 2A-2，现网托管端没有“不撤销直接从 `.1` 升 `.2`”的独立设置按钮（需在设置页先关再开，已有云端数据均保留）。 | 如选 2A-1 / 2A-2 且需无撤销直升 `.2`，后续 UI 需单独排期（本轮不改 UI）。 |
| **2. 已知旧设备级行**<br>`2026-11-23.1`, `photo_receipt=NULL`<br>（存量规模：**未知**） | **原设备 `device-a` vs 其他设备 `device-b` 健康同步** | `device-a` 命中同设备分支 **`200` 放行**；`device-b` 返回 **`403 sync_consent_required`**。 | **选项 2A（推荐过渡保留，仅白名单 `2026-11-23.1`）**：`authorized_head()` 将同设备分支收窄为 `device_id == body.device_id AND privacy_version == '2026-11-23.1'`，`device-a` 仍 `200`、`device-b` 仍 `403`。<br>**选项 2B（严格收口）**：完全移除同设备分支，`device-a` 与 `device-b` 统一 **`403 sync_consent_required`**。 | 2A 对已有存量 `0.4.0–0.4.3 / vc51–vc61` 原设备零中断，同时堵死缺回执 `.2` 与未知版本漏洞；2B 会立即中断仅依赖 `2026-11-23.1`（且无有效 `.2`）的未升级 `vc51–vc61` 原设备同步（旧端落 `last_status='error'`，显示「有记录未同步」，须升级 APK）。 | 确认存量 `2026-11-23.1` 行采用 **2A 仅白名单原设备兼容** 还是 **2B 立即失效**；拍板证据分层要求见第 4 节 D2-b（存量为零不能替代 D1-b 新提交证据）。 |
| | **原设备 vs 其他设备 照片访问** | `device-a` 过 `authorize()`：`photos/consent` 有 `2026-11-26.1` 协议返 `200`（仅 `2026-11-23.1` 协议返 `403 photo_policy_required`）；`upload` 不带 `consent_receipt` 且本设备有 `PHOTO_CONSENT_VERSION` 行返 `200`（否则或带回执均 `403 photo_consent_required`）；`verify` 返 **`200 {"confirmed": [...]}`**；`download` 完整 `200` / 缺失 **`404 photo_not_found`**。<br>`device-b` 4 接口均 **`403 sync_consent_required`**。 | 若选 **2A**：保持 `device-a` 现有旧设备照片路线、`device-b` 保持 `403`。<br>若选 **2B**：`device-a` 与 `device-b` 4 接口均 **`403 sync_consent_required`**。 | 2A 保持 `0.4.2–0.4.3` 已授权设备的既有照片续传与恢复；2B 会使未升级 `0.4.2–0.4.3` 照片备份进入指数退避（5s–30m），本机照片保留直至升级。 | 同上（随 2A / 2B 联动）。 |
| | **`GET /v1/sync/consent`** & **登录/注册 `sync_consent="check"`** | `GET` 返 **`enabled=False, can_revoke=True, photo_receipt=None`**；登录 `check` 返 **`403 sync_consent_required`**；注册 `check` 校验新用户返 **`403 sync_consent_required`**。 | 保持 `GET` 返回 **`enabled=False, can_revoke=True, photo_receipt=None`**；登录/注册 `check` 保持 **`403 sync_consent_required`**。 | 在 2A 下，托管端升级覆盖 `vc51–vc61` 后，因 `GET.enabled=False` 仍不会自动按旧设备行继续同步，设置页显示「仅旧设备授权」引导用户切换到 `.2`。 | 无新增接口差异；仅确认是否保留 `can_revoke=True`（推荐保持）。 |
| | **撤销与补签 / 重新同意** | **允许撤销**：`DELETE /v1/sync/consent` 删该用户全部行返 `200 enabled=False`（`vc51–vc61` 无撤销 UI，需 `vc63+` 托管端执行）。<br>**补签/重新同意**：升级至托管端 `vc63+` 后，① 设置页（显示「仅旧设备授权」、开关为“开”态）**先关（撤销）→ 再开（确认弹窗提交 `.2`）**；或 ② **退出并重新登录**触发弹窗直接提交 `.2`（若仍为 `2026-11-23.1` 通用协议，须先在「账号与安全」确认 `2026-11-26.1`）。 | 保持允许 `DELETE` 撤销与 `POST .2` 升级。 | 升级后数据保留；重登弹窗可一步补签 `.2` 不必先撤销；不重登则在设置页两步（关→开）完成迁移。 | 确认是否接受当前设置页“先关再开”与重登一步补签两条路径。 |
| **3. 缺回执 `.2` 行**<br>`health-privacy-2026-11-27.2`, `photo_receipt IS NULL`<br>（存量规模：**未知**） | **原设备 `device-a` vs 其他设备 `device-b` 健康同步** | `device-a` 命中同设备分支**误放行（200）**；`device-b` 返回 **`403 sync_consent_required`**（与 `GET.enabled=False` 矛盾）。 | **拟议统一收口（推荐）**：`authorized_head()` 排除缺回执 `.2` 行，`device-a` 与 `device-b` 统一返回 **`403 sync_consent_required`**。 | 消除同设备越权漏洞，使 `authorized_head()` 与 `GET` 语义严格一致；托管端 `vc63+` 本身已因 `GET.enabled=False` 不会凭该行同步，收口后不会破坏正常托管端体验。 | 确认立即收口缺回执 `.2` 行在 `authorized_head()` 的同设备放行。 |
| | **原设备 vs 其他设备 照片访问** | `device-a` 经同设备分支过 `authorize()`（`photos/consent` 需 `2026-11-26.1` 协议返 `200`；`upload` 仅不带回执且有 `PHOTO_CONSENT_VERSION` 行返 `200`，带任何回执 `403`；`verify` 返 **`200 {"confirmed": [...]}`**；`download` 完整 `200` / 缺失 **`404 photo_not_found`**）；`device-b` 4 接口均 **`403 sync_consent_required`**。 | 随 `authorized_head()` 收口，`device-a` 与 `device-b` 4 个照片接口统一返回 **`403 sync_consent_required`**。 | 堵住无有效 `photo_receipt` 仍可读写照片接口的缺口。 | 同上。 |
| | **`GET /v1/sync/consent`** & **登录/注册 `sync_consent="check"`** | `GET` 返 **`enabled=False, can_revoke=True, photo_receipt=None`**；登录 `check` 返 **`403 sync_consent_required`**；注册 `check` 校验新用户返 **`403 sync_consent_required`**。 | 全部保持不变（与 `authorized_head()` 拒绝语义彻底对齐）。 | 无接口变更。 | 确认保持 `can_revoke=True`（推荐，便于用户显式清理残余行）。 |
| | **撤销与补签 / 重新同意** | **允许撤销**：`DELETE /v1/sync/consent` 清空该用户全部行返 `200 enabled=False`。<br>**补签**：原设备 `POST .2` 经 `ensure_account_consent()` 原地补写新 UUID `photo_receipt`（缺当前协议 `403 photo_policy_required`）；他端 `POST .2` 新增 `(user_id, device-b, .2, <uuid>)` 行，均返 `200 accepted`。 | 保留原地补签自愈与 `DELETE` 撤销能力；托管端路径同上（**重登弹窗直接原地补签 `.2`**，或设置页**先关再开**提交 `.2`）。 | 自愈闭环完整，不需人工改库即可恢复。 | 确认保留原地补签逻辑。 |
| **4. 有效回执 `.2` 行**<br>`health-privacy-2026-11-27.2`, `photo_receipt IS NOT NULL`<br>（现行主力，规模：**未知**） | **原设备 & 其他设备 健康同步** | 命中 `ACCOUNT_SYNC_CONSENT`，**原设备与其他设备均 `200` 放行**。 | **保持不变**。 | 零影响。 | 无（现行目标态）。 |
| | **原设备 & 其他设备 照片访问** | 两端均过 `authorize()`：`photos/consent` 有当前协议返 `200`（缺 `403 photo_policy_required`）；`upload` 带匹配 `consent_receipt` 两端均 `200`，不带时仅本设备有 `PHOTO_CONSENT_VERSION` 行 `200`，不匹配 `403 photo_consent_required`；`verify` 返 **`200 {"confirmed": [...]}`**；`download` 完整 `200` / 缺失 **`404 photo_not_found`**。 | **保持不变**。 | 零影响。 | 无。 |
| | **`GET /v1/sync/consent`** & **登录/注册 `sync_consent="check"`** | `GET` 返 **`enabled=True, can_revoke=True, photo_receipt=<uuid>`**；登录 `check` 凭据有效时返 **`200 Tokens`**；注册 `check` 校验新用户返 **`403 sync_consent_required`**（不提交事务）。 | **保持不变**（若极端情况同账号存在多条有效回执 `.2` 行，实施时在 `account_photo_receipt()` 与 `consent_status()` 补齐确定性排序，避免结果漂移）。 | 零影响，且消除多行查询非确定性。 | 无。 |
| | **撤销与补签 / 重新同意** | **允许撤销**：`DELETE` 删除该用户全部同意行返 `200 enabled=False`，已有云端健康记录与照片保留；再次 `POST .2` 生成**新 UUID `photo_receipt`**（旧回执队列自动 `403 photo_consent_required`）。重复 `POST .2` 早退复用已有回执返 `200 accepted`。 | **保持不变**。 | 零影响。 | 无。 |
| **5. 未知版本行**<br>非正式白名单字符串（如 `privacy-2026-11-24`、`p1`、脏值），`photo_receipt=NULL`<br>（存量规模：**未知**） | **原设备 `device-a` vs 其他设备 `device-b` 健康同步** | `device-a` 命中同设备分支**误放行（200）**；`device-b` 返回 **`403 sync_consent_required`**。 | **拟议统一失效（推荐）**：不在正式发布白名单的版本在 `authorized_head()` 均不生效，`device-a` 与 `device-b` 统一返回 **`403 sync_consent_required`**。 | 堵住任意未知字符串可授权原设备的漏洞；无正式发布客户端依赖未知字符串。 | 确认存量未知版本行立即在 `authorized_head()` 失效（且不自动删库，保留审计痕迹）。 |
| | **原设备 vs 其他设备 照片访问** | `device-a` 经同设备分支过 `authorize()`（同第 3 类）；`device-b` 4 接口均 **`403 sync_consent_required`**。 | 随 `authorized_head()` 收口，两端 4 接口统一 **`403 sync_consent_required`**。 | 消除未知版本绕过照片下载/校验/旧上传路径的漏洞。 | 同上。 |
| | **`GET /v1/sync/consent`** & **登录/注册 `sync_consent="check"`** | `GET` 返 **`enabled=False, can_revoke=True, photo_receipt=None`**；登录/注册 `check` 均 **`403 sync_consent_required`**。 | 保持不变（`enabled=False, can_revoke=True, photo_receipt=None`）。 | 与 `authorized_head()` 拒绝行为完全一致。 | 确认保持 `can_revoke=True` 以允许用户或支持路径撤销清理。 |
| | **撤销与补签 / 重新同意** | **允许撤销**：`DELETE` 删除该用户全部行返 `200 enabled=False`。<br>**重新同意**：通过托管端 `vc63+`（设置页先关再开，或重登弹窗）提交 `.2`（需当前 `2026-11-26.1` 协议）。 | 保持允许 `DELETE` 撤销与提交 `.2` 重新同意。 | 任何受影响的测试/历史账号均可自助升级为有效 `.2` 授权。 | 无额外阻塞。 |
| **6. 照片专用行**<br>仅存在 `meal-photos-2026-11-26.1`（无非照片授权行；注：若与有效健康行并存，见混合行与前述 `upload` 说明）<br>（存量规模：**未知**） | **原设备 `device-a` & 其他设备 `device-b` 健康同步** | `authorized_head()` 过滤 `privacy_version != PHOTO_CONSENT_VERSION`，**两端均 `403 sync_consent_required`**（若同时缺 `HealthSyncHead` 同样 `403`）。 | **保持不变**：单独的照片专用行绝不授予任何健康同步权限，两端均 **`403 sync_consent_required`**。 | 保持照片授权与健康同步的严格边界。 | 无。 |
| | **原设备 & 其他设备 照片访问** | 4 个照片接口均先调用 `authorize()` → `authorized_head()` 失败，**两端 4 接口均 `403 sync_consent_required`**（注：仅当同账号另有有效健康授权行使 `authorize()` 通过时，本设备的 `PHOTO_CONSENT_VERSION` 行才在 `upload` 省略 `consent_receipt` 时生效）。 | **保持不变**（仅存在照片专用行时两端 4 接口仍均 `403 sync_consent_required`）。 | 不会因历史 `e728a60` 旧版撤销遗留的孤立 `PHOTO_CONSENT_VERSION` 行产生越权访问。 | 无。 |
| | **`GET /v1/sync/consent`** & **登录/注册 `sync_consent="check"`** | `GET` 因过滤 `!= PHOTO_CONSENT_VERSION`，返回 **`enabled=False, can_revoke=False, photo_receipt=None`**；登录/注册 `check` 均 **`403 sync_consent_required`**。 | **选项 2P-A（推荐，保持不变）**：`GET` 保持 `enabled=False, can_revoke=False, photo_receipt=None`（因该行不授予任何访问权，且提交 `.2` 时 `ensure_account_consent()` 第 223–227 行会自动清理孤立照片专用行）。<br>**选项 2P-B**：将 `can_revoke` 改为检查是否存在任意 `HealthSyncConsent` 行（返回 `can_revoke=True`），使托管端设置页也可主动撤销孤立残余行。 | 选 2P-A 时，托管端设置页开关为“关”态，用户一键开启提交 `.2` 即自动清理旧照片行并签发新回执；选 2P-B 时，托管端会显示「仅旧设备授权」且须先关再开，略增用户困惑。 | 确认孤立照片专用行在 `GET` 中的 `can_revoke` 取 **`False`（2P-A 推荐）** 还是 **`True`（2P-B）**。 |
| | **撤销与补签 / 重新同意** | **接口允许撤销**：直接调用 `DELETE /v1/sync/consent` 按 `user_id` 删除含照片专用行在内的全部行，返 `200 enabled=False`（托管端 UI 在 `can_revoke=False` 时不展示撤销态，但开启开关提交 `.2` 会先自动删除孤立照片专用行再写入 `.2` 有效回执行）。 | 保持 `DELETE` 删全量、`POST .2` 自动清理孤立照片专用行并签发新回执。 | 无论撤销还是重新同意，孤立照片专用行都能彻底清除，不会残留旧设备上传口子。 | 同上。 |
| **7. 混合存量行**<br>**7A：同账号同时存在缺回执历史行（缺回执 `.2` / `2026-11-23.1` / `.1` / 未知版本）+ 有效回执 `.2` 行**<br>（同设备不同版本，或 `device-a` 缺回执 `.2` + `device-b` 有效 `.2`）<br>（存量规模：**未知**） | **有效授权参与判定原则（核心）** | `authorized_head()` 命中有效回执 `.2` 行的 `ACCOUNT_SYNC_CONSENT`；`account_photo_receipt()` 过滤 `privacy_version==.2 AND photo_receipt IS NOT NULL` 命中有效回执行；`GET` 按 `ORDER BY ACCOUNT_SYNC_CONSENT DESC, photo_receipt IS NOT NULL DESC LIMIT 1` 使 `(True, True)` 排在 `(False, False)` 和 `(True, False)` 之前。 | **明确保留并固化“最高有效授权优先（OR 聚合）”规则**：只要同账号存在任一有效回执 `.2` 行，**整账号按有效 `.2` 授权判定，不被同账号下的缺回执历史行或失效行拉黑、降级或阻断**（同时在查询上增加确定性次序，防止存在多条有效回执行时漂移）。 | 收紧缺回执 `.2` / 未知版本 / 旧设备级行后，**已在新设备上完成 `.2` 授权的混合存量账号在原设备、新设备及第三台设备上均完全不受影响**。 | 确认固化“有效授权优先（OR 聚合）”原则，不因历史残余行阻断已生效的 `.2` 授权。 |
| | **原设备 `device-a`（挂缺回执历史行）& 其他设备 `device-b`/`device-c` 健康同步与照片访问** | **全部设备（`device-a`、`device-b`、`device-c`）**：健康同步 `200` 放行；`photos/consent` 有当前协议 `200`；`upload` 带有效 `consent_receipt` 全部设备 `200`（不带则仅本设备有 `PHOTO_CONSENT_VERSION` 行 `200`，不匹配 `403 photo_consent_required`）；`verify` 返 **`200 {"confirmed": [...]}`**；`download` 完整 `200` / 缺失 **`404 photo_not_found`**。 | **保持不变**（即使缺回执 `.2` 与未知版本在单行场景下被收口为 `403`，混合场景因同账号存在有效 `.2` 行，原设备与其他设备仍全部放行）。 | 杜绝“老设备留有缺回执历史行导致该账号原设备被误封”的回归。 | 同上。 |
| | **`GET /v1/sync/consent`** & **登录/注册 `sync_consent="check"`** | `GET` 返 **`enabled=True, can_revoke=True, photo_receipt=<uuid>`**；登录 `check` 在任意设备上均返 **`200 Tokens`**；注册 `check` 校验新用户返 **`403 sync_consent_required`**（不提交事务）。 | **保持不变**。 | 托管端两端均正确同步 `enabled=True` 与同一 `photo_receipt`。 | 无。 |
| | **撤销与补签 / 重新同意** | **允许撤销**：`DELETE /v1/sync/consent` 按 `user_id` **原子删除该账号全部行（含有效 `.2` 行与全部缺回执/旧版/照片专用历史行）**，返回 `200 enabled=False`；撤销后 `GET` 为 `enabled=False, can_revoke=False, photo_receipt=None`，所有设备立刻 `403 sync_consent_required`。<br>**再次 `POST .2`**：复用已有有效回执直接早退 `200 accepted`（不改写也不删除既有历史行，历史行保持休眠直至 `DELETE` 一并清除）。 | **保持不变**（不要求在 `POST .2` 幂等早退时主动清理历史行；撤销时全量原子清除）。 | 撤销彻底无残留：不会出现“撤销有效 `.2` 行后，缺回执历史行或旧设备级行复活放行”的安全漏洞。 | 确认 `POST .2` 复用回执时维持现状（不改写历史行），由 `DELETE` 负责一次性全量清空。 |
| **7B（边界补充）：缺回执历史行（缺回执 `.2` / `2026-11-23.1` / 未知版本）+ 存量 `.1` 行（无有效回执 `.2` 行）** | **综合判定与撤销/升级** | `ACCOUNT_SYNC_CONSENT` 命中 `.1` 行：`GET` 排 `(True, False)` 优先，返回 `enabled=True, can_revoke=True, photo_receipt=None`；两端健康同步与 `verify`/`download` 放行，照片有当前协议时 `/photos/consent` 返 `200`、省略回执且本设备有 `PHOTO_CONSENT_VERSION` 行时 `upload` 返 `200`（带任何 `consent_receipt` 返 `403 photo_consent_required`），登录 `check` 返 `403 sync_consent_required`；`DELETE` 全量清除。 | 完全随决定 2 对 `.1`（D2-a）与 `2026-11-23.1`（D2-b）的选择联动：若 `.1` 选 **2A-1**，按 `.1` 现有全部权限判定（不被其他失效行拉黑）；若 `.1` 选 **2A-2**，两端健康同步放行而拟收紧的照片接口按 D2-a 子决定返 `403 photo_consent_required`；若 `.1` 选 **2B**，整账号无账号级授权（若同时有 `2026-11-23.1` 且 D2-b 选 2A 则仅该 `2026-11-23.1` 原设备有效，否则两端均 `403 sync_consent_required`）。 | 边界清晰，无二义性。 | 随 D2-a（含照片子项）与 D2-b 决策自动确定。 |

---

### 4. 需产品确认的决定汇总（推荐选项、拍板证据与被收紧设备恢复路径）

> **决策状态与证据边界**：**停发非托管包已确认**；下表全部服务端兼容规则均保持**待产品确认**。本轮**不执行生产查询或代码改动**。涉及 `2026-11-23.1` 的 **D1-b（新提交）** 与 **D2-b（存量有效性）** 所需证据本质不同——同意表存量行数只能反映已落库历史行，**不能证明是否存在活跃旧端或未来不会发起新提交**；两项当前证据均标为**未知**。

| 决策编号 | 待确认问题 | 可选方案 | 推荐选项、理由与拍板所需证据 | 被收紧设备的升级 / 重新同意 / 撤销路径 |
|---|---|---|---|---|
| **D1-a** | `POST /v1/sync/consent` 是否继续接受 `.1`（`health-privacy-2026-11-27.1`）新提交？ | 1A 继续接受 / 1B 兼容窗口 / 1C 停止接受（`409 agreement_version_changed`） | **推荐 1C（立即停止接受）**。停发非托管包已确认；`ANDROID_APK_INDEX.md` 无 `e728a60` 正式 APK；全部正式托管包 `vc63–vc70` 实际发 `.2`（`.1` 仅为本地标记）；旧通用分支跳过 `AccountAgreement` 校验，继续开放无正式受益方且扩大策略绕过面。 | 若存在未升级的内部/非托管端：覆盖升级至托管包 `vc63+`（推荐 `vc69+`），通过「设置 → 云同步」或重登弹窗同意 `.2`（本机记录保留）。 |
| **D1-b** | `POST /v1/sync/consent` 是否继续接受已确认旧设备级版本 `2026-11-23.1`（`0.4.0/vc51–0.4.3/vc61`）新提交？ | 1A 继续接受 / **1B 短兼容窗口（对 `2026-11-23.1` 设短兼容窗口，`.1` 仍按 D1-a 独立决定）** / **1C 停止接受（`409 agreement_version_changed`）** | **当前证据状态：未知**；在补齐证据前，**同时保留 1C（立即停收）与 1B（短兼容窗口）两个待确认选项**（倾向 1C，理由：当前为内部测试未商店公开发布且 `2026-11-23.1` 跳过 `AccountAgreement` 校验；若确认仍有未开同步的旧端则走 1B，且 `.1` 仍按 D1-a 决定处理）。<br>**拍板所需证据**：须取得① **代表性观察窗口内 `2026-11-23.1` 对 `POST /v1/sync/consent` 的实际提交量**，或② **可核实的仍在使用 `vc51–vc61` 旧端且可能首次开通同步的设备证据**。若使用请求量，须写明：**观察时段**（起止时间与覆盖周期，如连续 14–30 天）、**覆盖范围**（覆盖全部生产 API 入口并区分业务流量与测试/探活流量）、**重试计数口径**（同时记录总请求数与按 `(user_id, device_id)` 去重的独立设备数，避免重试放大或掩盖）。**仅凭 `health_sync_consents` 存量行数，无法判断是否还有设备会发起新提交。** | `vc51–vc61` 收到 `409` 后停在错误态不无限重试、本机数据完好；须覆盖升级至托管包 `vc63+`（推荐 `vc69+`），如账号协议仍为 `2026-11-23.1` 则先在「账号与安全」确认 `2026-11-26.1`，再于云同步页或重登弹窗同意 `.2`。 |
| **D1-c** | `POST /v1/sync/consent` 对非白名单未知字符串/测试值如何处理？ | 统一拒收 `409 agreement_version_changed` | **推荐统一拒收 `409 agreement_version_changed`**（并保持 `PHOTO_CONSENT_VERSION` 返回 `403 photo_consent_required`）。无任何正式客户端依赖未知字符串；实施前同步更新 `backend/tests/test_sync.py` 中测试值夹具。 | 不涉及正式设备；调用方改传现行 `.2`。 |
| **D2-a** | 存量 `.1` 账号级行是否继续有效？保留时如何处理照片权限？ | **2A-1 保留 `.1` 现有全部权限** / **2A-2 保留 `.1` 跨设备健康同步，同时收紧部分或全部照片权限（单独产品决定）** / **2B 存量 `.1` 整体失效（`403 sync_consent_required`）** | **当前实现，经隔离 SQLite 接口验证（本轮未查询生产环境）**：存量 `.1` 当前允许跨设备健康同步，也允许跨设备照片 `verify`（缺项返 `200 {"confirmed": [...]}`）与 `download`（缺失资源返 `404 photo_not_found`）；不签发账号级 `photo_receipt`（带 `consent_receipt` 的 `upload` 返 `403 photo_consent_required`），但请求设备已有 `meal-photos-2026-11-26.1` 时省略 `consent_receipt` 仍可走旧 `upload` 入口（`200`），且账号有现行通用协议 `2026-11-26.1` 时 `/photos/consent` 仍允许建立设备级照片授权（`200`）。<br>**方案取舍**：<br>• **2A-1（推荐过渡）**：健康同步、`verify`、`download`、符合设备级授权条件的旧 `upload` 继续允许，`/photos/consent` 沿用现状，账号级照片上传仍须补签 `.2`。<br>• **2A-2（单独产品决定）**：保留 `.1` 跨设备健康同步，按需逐项收紧 `photos/consent`、`upload`（含省略 `consent_receipt` 旧入口）、`verify`、`download`（被收紧项在原设备与他端均返 **`403 photo_consent_required`**，区别于授权通过时 `verify` 的 `200` 列表与 `download` 的 `404 photo_not_found`）。<br>• **2B**：整体失效（原设备与他端健康/照片均返 **`403 sync_consent_required`**，`GET` 返 `enabled=False, can_revoke=True, photo_receipt=None`）。存量规模当前**未知**。 | 若选 **2A-1** 需开启账号级照片上传，或选 **2A-2** 被收紧照片权限后恢复：协议层提交 `.2`（缺 `2026-11-26.1` 协议先补签通用协议）获得有效 `photo_receipt` 后两端照片权限全部恢复；当前托管端设置页因开关为“开”态且提示「当前授权仅涵盖健康记录。」，用户需**先关闭（`DELETE` 撤销，保留云端数据）→ 再开启（弹窗提交 `.2`）**。<br>若选 **2B** 被收紧：托管端自动感知 `enabled=False`，用户可**退出重登直接弹窗补签 `.2`**，或在设置页**先关再开**提交 `.2`。 |
| **D2-b** | 已落库的已知旧设备级行（`2026-11-23.1`）是否继续对原设备有效？ | **2A 仅限白名单 `2026-11-23.1` 在原设备有效（`device-b` 仍 `403`）** / **2B 立即在原设备与他端统一失效（`403 sync_consent_required`）** | **当前证据状态：未知**（本轮不执行生产查询）；推荐在缺证据时先采用 **2A（仅白名单原设备继续有效）**，同时堵死缺回执 `.2` 与未知版本漏洞。<br>**拍板所需证据（分层）**：<br>① 先用按 `privacy_version` 分组的存量行统计核对影响范围；<br>② 有条件时进一步区分**受影响账号数**、**受影响设备数**，以及**其中同账号已有有效回执 `.2` 授权的账号数**（该部分按混合行 7A 有效 `.2` 优先判定，不受收紧 `2026-11-23.1` 影响）；<br>③ 若要判断“**仍在依赖旧授权的活跃设备**”，另需**活跃访问证据**（近期同步/照片接口成功访问）与**客户端版本证据**（`auth_sessions` 不含 APK 构建号）。<br>**证据边界**：存量行为零只能回答“数据库当前没有 `2026-11-23.1` 存量授权行”，**不能用来确认没有活跃旧端或未来不会有旧版新提交**（不能替代 D1-b 证据）。 | 若选 **2B** 被收紧：`vc51–vc61` 收到 `403 sync_consent_required` 后停止自动重试、保留本机数据；须覆盖升级至托管包 `vc63+`（推荐 `vc69+`），随后① **重登弹窗直接提交 `.2`**，或② 在「设置 → 云同步」（显示「仅旧设备授权」、开关为“开”态）**先关（撤销）→ 再开（提交 `.2`）**；缺 `2026-11-26.1` 协议时先在「账号与安全」确认。 |
| **D2-c** | 存量缺回执 `.2` 行与未知版本行是否在 `authorized_head()` 立即失效？ | 立即在原设备与他端统一返回 `403 sync_consent_required`（保留 `GET.can_revoke=True`、允许 `DELETE` 与原/他端重提 `.2` 补签，不删改历史行） | **推荐立即统一收口为 `403`**。理由：这两类行本身就是 `GET.enabled=False` 与 `authorized_head()` 放行矛盾的缺陷来源，没有任何合法产品契约要求放行。 | 托管端 `vc63+` 用户① **退出并重新登录直接弹窗原地补签 `.2`**；或② 在「设置 → 云同步」（显示「仅旧设备授权」、开关为“开”态）**先关（`DELETE` 撤销）→ 再开（弹窗提交 `.2`）**。 |
| **D2-d** | 孤立照片专用行（仅 `meal-photos-2026-11-26.1`）的 `can_revoke` 与混合存量行判定原则？ | 孤立照片行 `can_revoke` 取 `False`（2P-A）或 `True`（2P-B）；混合行按“有效授权优先（OR 聚合）” | **推荐 2P-A（`can_revoke=False`，`DELETE` 仍删全量、`POST .2` 自动清理）+ 混合行“有效授权优先（OR 聚合）”**。理由：孤立照片行不赋予任何权限，避免设置页误报「仅旧设备授权」；混合行有效优先防止新设备已合法授权 `.2` 的账号被老设备历史行误封。 | 孤立照片行：托管端设置页一键开启提交 `.2` 自动清理旧行并生效；直接调用 `DELETE` 亦可显式清理。混合行：正常使用不被收紧；点击关闭云同步（`DELETE`）一次性原子清空有效行及所有历史行。 |

---

### 5. 后续实施回归与验收清单（规则确认后随生产判定改动一并验证）

实施前先完成对应拍板证据核对（D1-b 若走请求量须留存观察时段、覆盖范围与总请求/去重设备重试计数口径；D2-b 区分版本存量行、受影响账号/设备、已有有效 `.2` 重叠及活跃访问/版本证据，且不以“存量为零”替代 D1-b）。实施时须在 **SQLite** 与 **隔离 PostgreSQL 17.12** 双环境全部通过，且不得修改或删除既有迁移文件（只改判定代码与测试）：

1. **新提交（`POST /v1/sync/consent`、`POST /v1/auth/login`、`POST /v1/auth/register`）**
   - [ ] `POST /v1/sync/consent` 传 `.2`：有当前 `2026-11-26.1` 协议时返 `200 accepted` 并生成 UUID `photo_receipt`；缺当前协议返 `403 photo_policy_required` 且不落库；已有有效 `.2` 回执时幂等早退 `200` 且 `photo_receipt` 不变。
   - [ ] `POST /v1/sync/consent` 传 `PHOTO_CONSENT_VERSION`（`meal-photos-2026-11-26.1`）：继续返 `403 photo_consent_required`，不落库。
   - [ ] `POST /v1/sync/consent` 传非白名单未知字符串及测试值（如 `privacy-2026-11-24`、`p1`、`2026-11-26.1`、`unknown-v9`）：统一返 `409 agreement_version_changed`，不创建 `HealthSyncHead`、不写 `health_sync_consents`。
   - [ ] `POST /v1/sync/consent` 传 `.1`（`health-privacy-2026-11-27.1`）：预期返回由 **D1-a** 最终决定（1A 返 `200 accepted`；1C 返 `409 agreement_version_changed` 且不建 `HealthSyncHead`、不落库；若选 1B 兼容窗口，须分别验证窗口内返 `200 accepted`、到期后返 `409 agreement_version_changed`）；缺失健康加密密钥时优先返 `503 sync_unavailable`。
   - [ ] `POST /v1/sync/consent` 传 `2026-11-23.1`：预期返回由 **D1-b** 最终决定（1A 返 `200 accepted`；1C 返 `409 agreement_version_changed` 且不建 `HealthSyncHead`、不落库；若选 1B 兼容窗口，须分别验证窗口内返 `200 accepted`、到期后返 `409 agreement_version_changed`，且 `.1` 仍按 D1-a 独立决定处理、未知值始终返 `409 agreement_version_changed`）；规则确认后用同一组回归覆盖 D1-a 与 D1-b 最终选定的组合，缺失健康加密密钥时优先返 `503 sync_unavailable`。
   - [ ] `POST /v1/auth/login` 与 `POST /v1/auth/register` 带 `sync_consent`：非法值返 `409 agreement_version_changed`；`login` 带 `check` 仅在存在有效回执 `.2` 时返 `200 Tokens`，其余存量形态均返 `403 sync_consent_required` 且不签发会话；**`register` 通过参数校验、限流、协议版本检查与邮箱查重且同步可用后进入 `check` 时，校验新用户并返 `403 sync_consent_required`，回滚事务且不签发会话**（同邮箱已存在时仍返 `409 email_in_use`）。
2. **存量读取（`GET /v1/sync/consent`）**
   - [ ] 分别预置 7 类存量行（`.1`、已知旧设备级 `2026-11-23.1`、缺回执 `.2`、有效回执 `.2`、未知版本、仅照片专用行、混合存量行），逐一断言 `enabled`、`can_revoke`、`photo_receipt` 及响应头 `Cache-Control: no-store` 与已确认矩阵一致（含 D2-a 在 2A-1 / 2A-2 下 `enabled=True, photo_receipt=None`、在 2B 下 `enabled=False, can_revoke=True, photo_receipt=None`）。
   - [ ] 构造同账号多条有效回执 `.2` 行的极端夹具，断言 `GET /v1/sync/consent` 与 `account_photo_receipt()` 返回结果确定且相互一致。
3. **撤销（`DELETE /v1/sync/consent`）**
   - [ ] 对全部 7 类存量行（含仅照片专用行与混合存量行）执行 `DELETE /v1/sync/consent`，断言均返回 `200 {"enabled": False}`，且数据库该 `user_id` 下 `health_sync_consents` 行数归零。
   - [ ] 断言撤销后原设备与其他设备的健康同步 4 接口及照片 4 接口立即全部返回 `403 sync_consent_required`，且已有 `HealthRecord`、`HealthSyncHead`、`MealPhotoBackup` 与 `MealPhotoChunk` 行数保持不变。
   - [ ] 断言撤销后重新提交 `.2` 签发**不同 UUID 的新 `photo_receipt`**，旧回执用于 `POST /v1/sync/photos/upload` 返回 `403 photo_consent_required`。
4. **补签与重新同意**
   - [ ] 缺回执 `.2` 行：原设备 `device-a` 重提 `.2` 原地写入非空 `photo_receipt`（缺 `2026-11-26.1` 协议时返 `403 photo_policy_required`）；他端 `device-b` 提 `.2` 新增有效回执行；补签后两端健康同步、照片上传/校验/下载及登录 `check` 均恢复 `200`。
   - [ ] 存量 `.1`（2A-1 / 2A-2 / 2B）、`2026-11-23.1`、未知版本、仅照片专用行：直接提 `.2` 或先 `DELETE` 再提 `.2` 后均获得有效 `photo_receipt`；**重点验证 D2-a 选 2A-2 或 2B 时，补签 `.2` 后原设备与他端被收紧的 `photos/consent`、`upload`（带有效回执）、`verify` 与 `download` 全部恢复正常放行**；仅照片专用行在直接提 `.2` 时确认孤立 `PHOTO_CONSENT_VERSION` 行被同步清理。
   - [ ] 客户端单元测试回归（`health-ai-app/__tests__/cloud-sync-engine.test.ts`、`ui/cloud-sync-settings.test.tsx`）：验证托管端本地 `.1` 状态标记与线缆发送 `.2` 分离；验证 `GET` 返回 `enabled=False, can_revoke=True` 时设置页展示「仅旧设备授权」、先关再开及重登弹窗补签路径正常工作。
5. **跨设备访问与权限/缺失区分（原设备 `device-a` vs 其他设备 `device-b`）**
   - [ ] 逐类存量行验证 `device-a` 与 `device-b` 访问 `bootstrap` / `push` / `pull` / `reset` 以及 `photos/consent` / `photos/upload`（带正确回执、带错误回执、省略回执有/无 `meal-photos-2026-11-26.1` 行）/ `photos/verify` / `photos/download`。
   - [ ] **存量 `.1` 专项（按 D2-a 最终决议逐项锁定）**：
     - 若选 **2A-1**：断言原设备与他端健康同步 `200`；`photos/consent` 有 `2026-11-26.1` 通用协议返 `200`（缺则 `403 photo_policy_required`）；`upload` 带任何 `consent_receipt` 返 `403 photo_consent_required`，省略 `consent_receipt` 且本设备有 `meal-photos-2026-11-26.1` 行返 `200`（无则 `403 photo_consent_required`）；`verify` 遇缺项返 `200 {"confirmed": [...]}` / `[]`；`download` 完整返 `200`、缺失资源返 `404 photo_not_found`。
     - 若选 **2A-2**：断言原设备与他端健康同步仍 `200`；**被收紧的照片接口在原设备与他端均返 `403 photo_consent_required`（授权被拒绝，不返回 `verify` 的 `200` 列表也不返回 `download` 的 `404 photo_not_found`）**；未收紧的照片接口保持授权通过语义（`verify` 遇缺项返 `200` 确认列表，`download` 遇缺失资源返 `404 photo_not_found`）。
     - 若选 **2B**：断言原设备与他端健康同步 4 接口与照片 4 接口均返 `403 sync_consent_required`（授权被拒绝，不进入资源缺失分支）。
   - [ ] 重点断言缺回执 `.2` 行与未知版本行在 `device-a` 与 `device-b` 全部 8 个接口均返回 `403 sync_consent_required`（区分于资源缺失）。
   - [ ] 重点保留断言：授权放行状态下，`photos/verify` 对部分/全部缺失照片返回 `200 {"confirmed": [...]}` / `200 {"confirmed": []}`；`photos/download` 对不存在、未校验完成或缺失分块返回 `404 photo_not_found`。
6. **混合存量行与测试夹具改造**
   - [ ] 混合行 7A-1：`device-a` 缺回执 `.2` + `device-b` 有效回执 `.2` → 验证 `device-a`、`device-b`、`device-c` 健康同步与照片访问均放行、`GET` 返回有效回执、登录 `check` 返回 `200`、再次 `POST .2` 幂等复用回执、`DELETE` 一次清空两行后三端全部 `403`。
   - [ ] 混合行 7A-2：同账号存在 `2026-11-23.1`（或 `.1` / 未知版本）+ 有效回执 `.2` → 同上全部断言通过，不因失效历史行（或 D2-a 2A-2 仅针对 `.1` 的照片收紧）降级。
   - [ ] 混合行 7B：同账号存在缺回执 `.2`（或未知版本）+ 存量 `.1`（无有效 `.2`）→ 按 D2-a（2A-1 / 2A-2 / 2B）与 D2-b 决策逐项断言健康同步、照片 4 接口及登录 `check` 行为。
   - [ ] 测试夹具核对：将 `backend/tests/test_sync.py:73`（`"privacy-2026-11-24"`）与 `:123`（`"p1"`）等辅助夹具替换为正式版本常量或专用的非法版本断言用例，确保“测试值不进白名单”被回归测试锁定。
