# Android 0.2.0 Wave 1 构建前专项复核

日期：2026-10-29（Asia/Shanghai）
结论：**BUILD READY（仅限 EAS Preview 内测构建；不代表发布就绪或真机验收通过）**

复核对象：`round4/wave1` 的 `12a552c`（代码）与 `584be59`（报告），以及本次尚未提交的 P0 修复。版本 `0.2.0` / `versionCode 5`，`eas.json` 的 `preview` 为内部 APK，`EXPO_PUBLIC_INTERNAL_BUILD=false`。要复现本结论，构建输入必须包含本次未提交修复；仅构建 `12a552c` / `584be59` 不包含修复。没有执行 EAS 构建、真机测试、真实 DeepSeek 请求或 Git 提交。

## P0-1：Key 测试

| 检查 | 结果 | 代码、证据、修复与剩余限制 | 构建阻塞 |
|---|---|---|---|
| 空盘与认证 | **PASS（Mock；修复前 FAIL，P0）** | `src/application/keySetup.ts` 的 `testDeepSeekKey` 原先要求内置 96×96 空盘的模型回复通过 `parseFoodRecognition` 的完整餐食 schema；合法 Key 的自然语言或非标准回复会被判为未验证。现在要求 HTTP 成功且响应包含非空文本，不要求识别出食物，也不要求营养数据。`__tests__/keySetup.test.ts` 覆盖空盘自然语言及空食物列表。真实服务行为 **NOT_TESTED**；“已验证”只证明测试请求有非空响应，不证明识别可靠。 | 修复后否 |
| 识别可靠性 | **PASS（代码审查及现有测试）** | `src/application/jobRunner.ts` 的 `processJob` 仍使用 `parseFoodRecognition` 严格校验真实餐食结果；F-01 状态测试覆盖不可靠与 `needs_confirmation`。本次未修改食物识别判断或营养规则。 | 否 |
| 401 / 402 | **PASS（Mock）** | `src/infrastructure/deepseek/errors.ts` 的 `classifyHttpStatus` 分别分类为 `auth` / `insufficient_balance`；`confirmKeySetup` 拒绝保存新 Key；`retestSavedKey` 保持 Key 并暂停队列。测试覆盖首次 401、替换 402、重测 401。 | 否 |
| 断网 / 超时 / 异常 | **PASS（Mock，有边界）** | 离线不发请求；首次临时失败保存为未验证并暂停；替换失败保留旧 Key。HTTP 客户端实际 Mock 超时分类 `timeout`（10ms），既有队列测试覆盖超时重试；Key 测试默认 30 秒的完整挂起路径 **NOT_TESTED**。新增 400、422、429、500、畸形 JSON、`null`、数组、缺失 choices 与空内容测试。`client.ts` 修复 JSON 顶层 `null` 被误分类为网络错误。 | 否 |
| 替换失败 | **PASS（Mock，有边界）** | API 拒绝、网络、服务和响应失败均保留原 Key；验证成功后若安全存储后续步骤抛错，新增尽力恢复原 Key、验证时间和暂停状态的补偿，测试模拟一次写入失败。**NOT_TESTED**：Android SecureStore 故障与进程在替换写入后的瞬间被杀；跨 SQLite / SecureStore 无原子事务，强制中断可能保留新 Key 并使其处于未验证暂停，旧 Key 不保证可恢复。补偿本身失败也保持暂停。此极端恢复限制列为 P1，不阻塞内部 Preview；发布前需真机故障演练或另行设计持久回滚。 | 否，P1 待处理 |
| 主动取消 | **PASS（Mock）** | 取消确认框不调用确认函数；预先中止的请求返回 `cancelled` 且不保存。执行中取消的 RN 组件交互与真实传输 **NOT_TESTED**。 | 否 |

## P0-2：费用授权与队列恢复

路径：`AiKeyScreen.tsx` 的 `askTest` / `askRetest` → `prepareKeySetup` / `prepareRetest` 只校验与计数 → 用户点击 `agree` 才调用 `confirmKeySetup` / `retestSavedKey` → 成功后 `onStartQueue` → `App.tsx` 的 `runQueue` → `jobRunner.ts` 的 `runPendingJobs`。自动入口还包括 `app_start`、`app_resume`、`network_restored`、新照片保存和手动重试。

| 风险 | 结果 | 证据、修复与剩余限制 | 构建阻塞 |
|---|---|---|---|
| 确认前 / 取消 | **PASS（应用层 Mock + 代码追踪）** | `prepareKeySetup` 和 `prepareRetest` 不请求、不保存；空 consent 被应用层拒绝；取消只关闭对话框。RN 组件点击及系统返回键 **NOT_TESTED**。兼容旧版 Key 的既有授权队列可能独立于当前弹窗继续运行，这不属于新 Key 测试请求。 | 否 |
| 连点 | **PASS（Mock）** | `keySetup.ts` 的 `exclusive` 使并发测试返回 `busy`，测试只记录一次请求；UI 还有 `busy` / `tapLock`。真实 UI 连点 **NOT_TESTED**。 | 否 |
| 成功后队列 | **PASS（Mock + 静态路径）** | UI 只在 `verified` 调 `onStartQueue`；`runPendingJobs` 的 `activeRun` 阻止重叠处理。新增并发触发测试：一次 Key 测试、一次餐食识别，另一个运行返回 `busy`。完整 RN 回调次数 **NOT_TESTED**。 | 否 |
| 未验证 Key / 重启 | **PASS（Mock；修复前 FAIL，P0）** | 原先先写 SecureStore、后写 `unverified`，中断或并发可使无暂停的新 Key 被队列使用。`confirmKeySetup` 现在先持久化暂停再写 Key，验证标记写入后才清除暂停。新增在保存过程中运行队列、模拟异常后关闭并重开测试 SQLite、启动恢复、以及验证标记失败等测试：无意外识别。设备级强杀及实际 SecureStore **NOT_TESTED**。 | 修复后否 |
| 旧 Key 与旧队列 | **PASS（Mock）** | 没有验证标记且没有暂停的旧版 Key 保持 `legacy`，已有队列仍可运行；既有测试覆盖。旧用户覆盖安装 **NOT_TESTED**。 | 否 |
| 恢复与重试 | **PASS（应用层 Mock + 代码追踪）** | 启动、前台和网络恢复都进入 `runPendingJobs`，该函数读取暂停状态后才处理任务；401 / 402 暂停，网络 / 超时遵守队列退避。餐食手动重试经 `MealResultScreen.tsx` 的费用确认，再由 `App.tsx` 重新入队。真实 UI / 网络恢复 **NOT_TESTED**。 | 否 |

## P1-3：Expo SDK 58 依赖

实际联网执行的命令（Node 24.22.1 / npm 11.19.1）：

| 项 | 结果 |
|---|---|
| `npm run verify` | **PASS**：typecheck、lint、171 / 171 测试（11 个 suite；基线 162，加 9 项）、密钥扫描 294 个文件通过。全部新请求为 Mock。 |
| `npx expo install --check` | **FAIL（退出 1）**：Expo 官方在线版本数据提示 5 个补丁版本不符。受限网络的离线第一次运行错误地只用本地旧版映射并显示 up to date，不作为结论。 |
| `npx expo-doctor` | **FAIL（退出 1）**：19 / 20；唯一失败为同一组补丁版本不符。 |

| 包 | 当前 | 官方检查建议 |
|---|---|---|
| expo | 58.0.19 | ~58.0.21 |
| expo-dev-client | 58.0.15 | ~58.0.17 |
| expo-file-system | 58.0.11 | ~58.0.13 |
| expo-image-manipulator | 58.0.15 | ~58.0.16 |
| react-native | 0.88.0 | 0.88.1 |

[Expo SDK 58 发布说明](https://expo.dev/changelog/sdk-58) 和 [Expo Doctor 故障排查](https://docs.expo.dev/build-reference/troubleshooting/) 建议对齐 SDK 依赖并运行 Doctor；[Expo CLI 文档](https://docs.expo.dev/more/expo-cli/) 说明 `--check` 的非零退出表示版本检查不通过。检查给出最佳兼容建议，并未证明本次 EAS 构建必然失败。以上依赖是 0.1.3 时已使用的原生版本；为使此次 Preview 集中验证 Wave 1，暂不引入原生依赖变更。建议后续单独更新这 5 项及 `package-lock.json`，检查间接依赖变化，重跑全部检查并重建 development client 与真机回归。升级可能改变原生构建、文件和图片处理行为；不能仅凭自动测试宣称兼容。

本轮 **未升级依赖**，`package.json` / `package-lock.json` 均未修改；没有运行 `npm audit fix --force`。5 项不匹配是已知 P1 风险，不阻塞本次内部 Preview 构建，但应在发布前处理或明确接受。

## 变更、未测项与边界

- 本轮修改 `src/application/keySetup.ts`、`src/infrastructure/deepseek/client.ts`、`__tests__/keySetup.test.ts`，并新增本报告；未改 SQLite Schema、营养算法或无关业务。
- 修复后的实际构建与安装、Android 生命周期 / SecureStore、真实 DeepSeek 的认证与图像响应、UI 取消及旧版覆盖安装均为 **NOT_TESTED**。F-01 / F-02 在旧版 0.1.3 APK 中仍存在；新代码待真机复测。
- P0 自动化和代码路径检查已通过；P1 是 Expo 补丁不匹配与极端存储中断回滚限制。Preview 构建可用于下一阶段真机验证，不可当作发布验收。
- 生产代码修复尚在工作区，未提交；已有其他工作区改动不属于本次复核。不得只用原提交号作为这次修复的源码标识。
