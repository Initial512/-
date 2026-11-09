# CODE REVIEW FIX-1.1 整改与业务回归报告

- 日期：2026-11-09
- 基线 HEAD：`c5c37e336995014267143af9ce77400f56710677`
- 代码/测试提交：`17ea81e`（master）
- 版本：0.3.6 / versionCode 22
- 范围：F-01～F-10；F-01～F-04 业务回归 + F-05～F-10 定向整改
- 自动化：575 Node / 300 Jest 全部通过；`git diff --check` 通过
- 真实 API：未调用；无费用产生
- 正式 APK：未构建；正式用户数据未修改；未推送远程

---

## 1. 总结论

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

## 2. F-01～F-04 业务回归

### F-01 仅 excluded_items

- 详情页新增 `hasEvidence = hasFoods || unestimated.length > 0`；仅未估算证据时仍显示「不对？补充说明」和「添加照片」。
- 真正无食物线索时仍走原空状态/重拍；不会误显示恢复入口。
- 失败保留证据：仅未估算证据的纠正失败后原 `excluded_items`、照片和统计不变。
- 测试：`meal-result-slot.test.tsx` 的「F-01 evidence-only detail keeps correction and append actions」；`portion-estimation.test.ts` 的「FOOD-1 仅未估算证据的重新识别失败后仍保留原证据」。

### F-02 多照片追加与历史证据

- accepted append/replace 继续写入 `carried_excluded_items`，按名称/scope/视觉证据去重；首页只统计有效 `food_items`。
- 新增 `mealEvidenceRepository.loadHistoricalExcludedEvidence`：在详情读取时聚合所有 completed 且 accepted 的旧任务 JSON，恢复修复前 accepted append 没有 carried 字段时的 excluded 线索，无需改写旧数据或迁移数据库。
- 边界过滤：只读取 `meal_photos.status='local_saved'` 且为 official photo 的任务；每张照片只采用最新 accepted 结果，旧结果被同照片的新 accepted 结果取代后不再展示；pending/未 accepted 的 replace/append 证据不展示；照片删除后其证据不再出现。
- 已计入的同名食物会过滤掉对应旧 excluded，避免重复展示；首页营养只读 active food_items，不受历史证据影响。
- 测试：`append-photo.test.ts` 的「accepted append keeps the original excluded evidence and does not recount it」「historical accepted append without carried field still exposes old excluded evidence」；`historical-evidence.test.ts` 的删除/同照片取代/未 accepted 证据边界；`meal-result-slot.test.tsx` 的 carried/历史证据 UI 测试。

### F-03 摄入比例

- 继续使用 `planIntakeCarryover`：同一来源照片、精确规范化名称、旧/新唯一时继承；新增食物默认 1；歧义保持 1 并写 `ratio_carryover.reset`，详情显示提示。
- 单照片 `completeJob` 与多照片 `resolveReplace` 共用同一规则；失败/取消不改旧比例；无重复计入。
- 测试：`intake-carryover.test.ts` 的 ½/¼、新食物、失败、多照片、歧义提示；`meal-result-slot.test.tsx` 的比例重置提示。

### F-04 追加费用确认

- 保存照片只创建 queued 任务，不授权、不发送；用户必须在新增照片识别页点击「确认费用并识别」，确认框展示费用说明后才授权并 `runQueue`。
- 取消、重启、`delivery_uncertain` 均不自动发送；确认按钮有重复点击锁；授权只针对本次任务。
- 测试：`append-photo.test.ts` 的 unconfirmed/restart、delivery_uncertain；`meal-result-slot.test.tsx` 的重复确认；`meal-append-consent-e2e` 与 `photo-append-unmount` 的取消/重启回归。

> 说明：F-01～F-04 使用真实 Node SQLite、真实临时文件系统和确定性 Mock Fetch；React Native 页面交互由 Jest UI 覆盖。本轮未重新构建 Android 测试包，因此「真实 Android 设备 UI」未作为本轮新增证据；正式 Android 文件持久化在前一轮真机验收中已 PASS。

---

## 3. F-05～F-10 定向整改

### F-05 旧记录追加兼容

- 发现：v9 及更早已有来源字段的记录可以正常追加；pre-v6 部分记录 `source_photo_id/source_job_id/candidate_index` 为 NULL，复制到新 revision 会触发来源约束，旧代码在收费成功后才报错。
- 修复：`appendMealPhoto` 在保存照片/创建任务前预检 active 食物的来源完整性；缺来源时返回「旧记录缺少食物来源，暂不支持追加照片；原记录保持不变」，不产生新照片、任务或费用。
- 测试：`legacy-append.test.ts`
  - v9 记录（有来源）追加成功，旧食物/照片/任务保留，revision +1。
  - pre-v6 记录（无来源）在生成照片/任务前失败，旧数据不变。
- 结论：v9 PASS；pre-v6 为安全失败（PARTIAL，不满足“可以追加”，但满足不丢失、不异常、不先收费后失败）。若要求 pre-v6 也能追加，需要单独批准 provenance 修复/回填策略。

### F-06 食物数量上限

- 新增 `MAX_RECOGNITION_ITEMS = 20`，由 Prompt、`validateFoodRecognition`、解析器和测试共同使用。
- Prompt 从「food_items 最多 20」改为「food_items 与 excluded_items 合计最多 20」，并补充 `excluded_items` 结构说明。
- 测试：`recognition-contract.test.ts` 验证 19 food + 1 excluded 通过、20 food + 1 excluded 拒绝；Prompt 包含合计上限；请求体 `max_tokens` 与常量一致。

### F-07 portion 字段校验

- `validateFoodRecognition` 增加 `requirePortion` 选项；`jobRunner` 对新任务使用 `{ requirePortion: true }`。
- 历史结果读取、详情、旧任务摘要仍使用默认宽松模式，不破坏旧数据。
- 缺失 / null / 错误类型 / 非法 kind 均拒绝；新任务缺 portion 不会写入营养或 completed 状态。
- 历史定型：所有 fresh 识别任务只走 `jobRunner` 严格校验；append/replace 读取的是任务完成时已严格校验的结果；详情/首页/摘要只读历史 JSON，保持宽松兼容。
- 测试：同文件 F-07 单测 + 任务级「fresh response without portion is rejected」；`portion-estimation` 的旧格式新任务拒绝。

### F-08 Few-shot 与 Schema 对齐

- `portionExamples.ts` 已重写为 5 个完整 JSON 响应示例，全部带顶层 `preparation`、`portion`、营养和布尔字段；不再出现箭头片段、中文分号或嵌套 `portion.preparation`。
- Prompt 改为「均为完整 JSON 响应，可直接按结构解析」。
- 仍为 5 个示例（未增加），示例文件体积从 4027 降到 3304 字节，Prompt 未扩大。
- 测试：每个示例用 `requirePortion: true` 解析通过；检查 preparation 不在 portion 内；`SYSTEM_PROMPT` 与实际 `buildVisionRequestBody` system content 均包含全部示例。
- 注意：Few-shot 随 JS Bundle 打包，正式安装包需要重新构建后才生效；本轮未构建正式 APK。

### F-09 照片时间来源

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

### F-10 Token 截断

- 保留 `MAX_COMPLETION_TOKENS = 2048`，未擅自提高单次输出费用。
- `jobRunner` 在解析前检查 `finish_reason === 'length'`，直接以 `response_parse` 失败，不采用截断内容、不进入营养统计。
- 解析失败/截断均不自动重试；测试确认只请求一次、`result_json` 为空、无 active food。
- 测试：`recognition-contract.test.ts` 的「finish_reason=length is a clear failure and never uses partial JSON」。
- 真实复杂中餐 20 道菜在 2048 tokens 下是否足够，无法用 Mock 证明，标记 UNVERIFIED；如后续实测不足，再评估提高额度（属于费用行为变更，需批准）。

---

## 4. 修改文件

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

## 5. 自动化结果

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

## 6. 历史数据兼容

- v9→v10 迁移未改动；F-05 使用真实 v9 SQLite 迁移后追加成功，旧 food/photo/job 保留。
- F-02 历史 accepted append：旧任务 JSON 未改写；详情读取时聚合 completed accepted 任务，恢复原 excluded 证据。
- F-07 历史结果无 portion 仍可由默认解析器读取；新任务不再接受无 portion。
- F-06/F-08 只影响新 Prompt/新响应；历史 JSON 兼容。
- F-09 若上线需 v11 迁移；旧行可为 NULL，暂无数据破坏风险，但本轮未实施。

---

## 7. Few-shot 请求体与 Token

- 5 个 Few-shot 示例全部解析通过，`preparation` 位于食物项顶层。
- 测试验证 `SYSTEM_PROMPT` 与 `buildVisionRequestBody` 的 system content 都包含全部示例。
- Few-shot 随 Bundle 打包；修改后需重新构建 APK 才进入正式安装包（本轮未构建）。
- 截断测试使用 `finish_reason: "length"` 的确定性响应：只请求 1 次、任务非 completed、`result_json` 为空、无 active food、失败信息明确。
- 2048 token 对真实复杂餐食是否足够：UNVERIFIED。

---

## 8. 尚未解决/需批准

1. **F-09 迁移**：需要 v11 增加时间来源字段；未实施，等待批准。
2. **pre-v6 追加**：无 provenance 的旧记录只能安全拒绝；如需支持，需批准来源修复/回填策略。
3. **真实 Token 额度**：2048 对复杂餐食的充足性未实测；提高额度会改变费用，需批准。
4. **真实 Android UI**：本轮使用 Node 真实 SQLite/文件系统 + Jest RN UI；未构建新的隔离测试 APK，F-01～F-04 的 Android 设备交互未作为本轮新增证据。
5. **真实 DeepSeek 质量/费用**：未调用真实收费 API。

---

## 9. 最终状态

- F-01、F-02、F-03、F-04、F-06、F-07、F-08：**PASS**（隔离集成与组件 UI）。
- F-05：**PASS（v9）/ PARTIAL（pre-v6 安全失败）**。
- F-10：**PASS（截断处理）/ UNVERIFIED（真实额度）**。
- F-09：**UNVERIFIED（需数据库迁移批准）**。
- 无 FAIL；未推送远程、未构建正式 APK、未修改正式用户数据。

## 10. Git 收口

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
