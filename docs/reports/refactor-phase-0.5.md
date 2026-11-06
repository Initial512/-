# App.tsx 分层重构阶段 0.5 报告

日期：2026-11-06（Asia/Shanghai）
基线分支：`master`
阶段 0.5 开始时的 HEAD（阶段 0 报告提交）：`c40b3523a331381e158e91c526e66c4dfee702ad`
基线 tag：`refactor-baseline-0.3.1`（阶段 0 已验证）

## 范围与方案

- 已将用户提供并批准的 v2.1 方案保存到 [`docs/plans/APP_TSX_REFACTOR_PLAN_V2_1_FOR_CODEX.md`](../plans/APP_TSX_REFACTOR_PLAN_V2_1_FOR_CODEX.md)。文件以附件原文为底稿，只补入本阶段执行所需的批准澄清。
- L4 预期现统一为：无 Key 拍照可在本地保存照片并创建 queued job；不创建费用授权、不请求 DeepSeek；后续设置 Key 不自动恢复，必须由用户明确选择任务并确认费用。
- 现有 `queue-cost-consent.test.ts` 已有 transport-blocked 的额度退回集成测试；本阶段补的是重复退回、额度上限和不确定送达边界。
- 当前 Jest 原配置只发现 `__tests__/ui/**/*.test.tsx`。为遵循批准方案中 3 个根目录 TSX 测试路径，本阶段将发现范围扩至 `__tests__/**/*.test.tsx`；原有 UI 测试仍全部运行。
- `router-dispatch.test.tsx` 渲染当前 `App` 并验证真实路由回调。没有导入或依赖阶段 5 才创建的 `AppRouter.tsx`。
- 本阶段没有修改 `App.tsx` 或任何生产业务代码；没有改 UI、SQLite Schema、费用规则、任务状态、营养算法、Key 管理或 NativeConfig。

## 新增和修正的自动化覆盖

| 文件 | 变更和覆盖 |
|---|---|
| `health-ai-app/__tests__/helpers/sourceSection.ts` | 新增源码区段提取器；缺失锚点或起止顺序不正确时立即失败。 |
| `health-ai-app/__tests__/source-anchors.test.ts` | 为三个被迁移的切片断言验证锚点；通过内存注入禁止调用，反向确认原有负向断言会失败。 |
| `health-ai-app/__tests__/home-navigation.test.ts`、`meal-date-edit.test.ts`、`camera-policy.test.ts` | 保留原断言强度，改用会校验锚点的切片 helper。 |
| `health-ai-app/__tests__/queue-credit-refund.test.ts` | 临时 SQLite 验证预留额度只退一次且不超过授权上限；`not_sent` 任务停止；`delivery_uncertain` 不退额度、不自动重试；无 Key 照片本地保存和 queued job 不会被设置 Key 或自动触发恢复，只有显式选择并手动授权后才运行 Mock 请求。 |
| `health-ai-app/__tests__/meal-edit-local-only.test.ts` | 对已产生 Mock 请求和授权的记录改日期、餐次，逐行快照比较 `ai_jobs`、`job_cost_consents`、`job_request_attempts`，确认均不变化。 |
| `health-ai-app/__tests__/photo-submit-guards.test.tsx` | RNTL 覆盖相机连点、识别连点、取消预览、相机权限拒绝、相册入口连点；验证没有多建餐食、任务、授权或请求。 |
| `health-ai-app/__tests__/router-dispatch.test.tsx` | 在真实 `App` 上覆盖 records、exercise、health step=3 和非内部构建下的 internal fallback。 |
| `health-ai-app/__tests__/app-lifecycle-refresh.test.tsx` | 覆盖 `fontScale` 本地刷新、前台恢复调度 `app_resume`，以及队列收尾在首页刷新、记录页不重复执行全量刷新。 |
| `health-ai-app/jest.config.cjs` | 扩大 TSX 测试发现路径，未排除或过滤既有测试。 |

完整修改路径和内容记录在本阶段 Git 提交中；审阅时使用 `git diff --cached` 检查了完整差异，并确认没有生产代码文件。既存未跟踪文件 `.workbuddy/memory/2026-11-06.md` 未修改、未暂存、未提交。

## 最终验收

最终 `npm run verify` 退出码为 0，包含 TypeScript、ESLint、Node、Jest/RNTL 和密钥扫描。

| 检查 | 最终结果 |
|---|---|
| TypeScript | PASS (`tsc --noEmit`) |
| ESLint | PASS，0 errors、0 warnings |
| Node | **466/466 PASS**，14 suites，0 failed、0 skipped、0 todo；相对阶段 0 的 460 项增加 6 项。 |
| Jest/RNTL | **20/20 suites，191/191 PASS**，0 snapshots、0 skipped；相对阶段 0 的 182 项增加 9 项。 |
| 密钥扫描 | PASS，扫描 616 个文件，未发现疑似真实 DeepSeek Key。 |
| Git diff 检查 | `git diff --cached --check` PASS；提交范围只含方案/报告/测试/测试发现配置。 |

所有新任务网络路径都注入 Mock transport；未调用真实 DeepSeek。只使用临时 SQLite/测试文件；没有构建 APK、操作手机或访问用户数据。

## 人工项目与状态

阶段 0 报告中的 12 项场景设备状态仍为 `MANUAL_PENDING`；本阶段没有人工设备证据，不将 Mock 结果记为真机 PASS。APK 未构建，设备未操作。本阶段没有发现需要修改生产代码的 P0 安全问题。

## 阶段结论

阶段 0.5 自动化门禁通过，测试数量高于阶段 0 基线且 skip 数为 0。生产代码未改动。报告和本阶段独立提交完成后，停止等待评审；不自动开始阶段 1。
