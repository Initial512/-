# 代码审查报告 · 轻食记第一批 T1 客户端优化

**结论：未达到 T1 合入标准。** P0 为 0，P1 为 2，另有一项审查规模门槛待处理。作者未参与本轮两个独立审查分项。以下为 AI 审查和复现记录，待项目负责人逐条核对签署。

## 审查对象与规模

- 基线、当前 HEAD 均为 `17cf082498ed691694511070cb8bded6e13566ef`。工作区快照包含 `git diff HEAD -- health-ai-app` 的 13 个已跟踪文件及未跟踪的 `gatewayPolling.ts`。
- 已跟踪 diff 的 SHA-256 为 `466970a5b61814f5e9d7ff2b4c6667b872db51cb2b30c9a7c38297aee7951b4e`。新增文件的 SHA-256 为 `ddb6bc24d61a42b45d21c542503a2469e4bc2f6e48a91e36522485ff742d9a43`。审查期间源码未改。
- 有效 diff 共 636 行（新增 573、删除 63），其中源码 261 行。审查按首页快照、记录通知和托管轮询分开核对。合入前仍需按第 6 节拆分，或在变更说明交代为何不可拆分。 [审查标准](../CODE_REVIEW.md#6-审查规模与节奏)
- 分级为 T1。没有发现修改隐私数据形状、认证或会话、资金或额度、SQLite 迁移或后端派发的 hunk。

## 标准与规范

### P1-1 · 失败计数读错会卡住本可更新的首页

[homeSnapshot.ts:16](../../health-ai-app/src/application/homeSnapshot.ts#L16) 用 `Promise.all` 绑定状态和失败计数，[useAppLifecycle.ts:121](../../health-ai-app/src/app/useAppLifecycle.ts#L121) 静默丢弃拒绝。用本地 SQLite 让餐食从 `queued` 进入 `processing`，只让失败计数查询返回错误。基线发布 `processing` 并请求重试，当前切片拒绝，餐卡仍为 `queued`。另用 UI 夹具模拟完整读取已退出重试，恢复数据源后触发一次任务心跳。基线从 `error` 恢复到 `ready`，当前 [useLocalSnapshot.ts:69](../../health-ai-app/src/app/useLocalSnapshot.ts#L69) 提前退出，完整读取为 0 次。影响范围为识别运行且发生本地读取故障的首页。

整改应分别处理计数和餐卡读取结果，保留有效结果并记录失败。在首页没有可合并的快照且无完整读取在途时，恢复现有的有界读取策略。两种时序均需回归测试。

复现命令为 `cd /private/tmp/qingshi-t1-independent && node --test home-read.test.mjs`。在同目录的 `before/health-ai-app` 和 `after/health-ai-app` 执行 `npm run test:ui -- --runTestsByPath __tests__/app-lifecycle-refresh.test.tsx -t 'audit: running heartbeat recovery'` 可重跑恢复对照。

## 需求匹配

### P1-2 · 识别退避漏掉截止前已完成的结果

[jobRunner.ts:581](../../health-ai-app/src/application/jobRunner.ts#L581) 将下一次等待截到截止点，而 [jobRunner.ts:556](../../health-ai-app/src/application/jobRunner.ts#L556) 会在到达该点时直接退出。Mock POST 在 0 ms 返回 `queued`，GET 往返 100 ms，服务端在 59,000 ms 成功。基线在 59,400 ms 查询并把本机任务写成 `completed`。当前最后一次查询在 58,050 ms，本机仍为 `processing`，返回 `network_error`，需等待下一次恢复查询。属于默认 60 秒窗口内可观察的终态发现退化。

整改应为临近截止仍在途的任务保留一次有界的最后查询，并验证取消、身份切换和重复提交边界。复现命令为 `cd /private/tmp/qingshi-t1-independent && AUDIT_VARIANT=before node --test vision-deadline.test.mjs && AUDIT_VARIANT=after node --test vision-deadline.test.mjs`。两次的直接模型请求计数均为 0。

## 其余核对、误报与未覆盖范围

- 额外 UI 夹具验证识别运行中跨 04:00 切到新统计日，显式选中的历史日仍保留。既有测试覆盖前后台切换、终态立刻刷新、多餐次合并、500 ms 最大等待和卸载清理。账号链路查到数据集按 ID 重挂载，且托管网关在传输前核对数据集归属。未在真机操作账号切换。
- 食谱在 30,000 ms 发起最后一次 GET 的情况曾被列为本轮引入。基线同样在等待前检查截止点，精确时钟下也在 30,000 ms 发起 GET，因此撤销本轮新增缺陷判断。识别和食谱均引用了新增轮询 helper。定向任务结束时的 `setOperations` 缺少卸载守卫也已存在于基线，React 卸载后丢弃该更新。
- Android 15 真机（23013RK75C）安装并运行无 INTERNET 权限的独立 WebView 测试 APK。测试执行本批实际 `gatewayPolling.ts` 的编译产物，确认两路 Mock 退避、状态重置和取消，2 秒等待提前在 32 ms 结束。测试 APK 已卸载。此项覆盖 Android WebView 内的 helper，完整 React Native App、账号切换、真实网关及线上路径均未做真机验证。

## 门禁与复验

- `npm --prefix health-ai-app run verify` 退出码 0。Node 822 通过、0 失败、2 项原有跳过。Jest 376 通过、0 失败，37 个套件全过。密钥扫描和生产包审计通过。`git diff --check` 通过。
- 两个 P1 均已用本地夹具复现，未整改，尚无修复后复验。后端没有纳入本轮执行。未产生真实 DeepSeek 请求，未提交、推送或部署。
