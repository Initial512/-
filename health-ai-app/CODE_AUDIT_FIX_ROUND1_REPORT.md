# AI 健康管理 App｜代码审计第一轮修复报告

- **日期：** 2026-11-03（Asia/Shanghai）
- **项目：** `/Users/initial512/Desktop/AI健康APP/health-ai-app`
- **分支 / 基线 SHA：** `ui/orea-redesign` / `65407bcda2178394b44699ad9cc5bf56bd8b151c`
- **范围：** AUD-01、AUD-02、AUD-03、AUD-04。未清理旧 UI、未重构 `App.tsx`、未改营养算法。

## 执行摘要

四项缺陷均已实施修复。当前工作区仍未提交，分支 HEAD 未移动。`npm run verify`、独立 TypeScript 检查、ESLint、密钥扫描、`git diff --check`、Expo Android autolinking 和本地 EAS 归档预览通过。303 项自动化测试全部通过，0 skipped；原有 300 项测试均保留。

| 问题 | 原审计级别 | 本轮状态 |
|---|---:|---|
| AUD-01 版本一致性 | P1 | 已修复并由 Expo 配置输出验证 |
| AUD-02 EAS 归档安全 | P2 | EAS 本地归档文件集通过；官方 `build:inspect` 受网络阻断 |
| AUD-03 本地 transport 费用状态 | P2 | 已修复并通过临时 SQLite / Mock 行为测试 |
| AUD-04 Key 重测恢复任务确认 | P2 | 已修复并通过取消、恢复与并发行为测试 |

没有构建 APK、安装或操作手机、修改数据库、调用真实 DeepSeek、使用真实 Key 或修改健康数据。旧版 0.2.1 APK 保留，SHA-256 仍为 `125fc60fe5768c1985d7701a62dac94c718e7f856301dd4e6ea77c08e900833c`。

## 1. AUD-01｜版本一致性

| 修复前 | 修复后 |
|---|---|
| `app.json` 为 0.2.2 / code 7；`package.json`、App 展示常量和测试仍为 0.2.1 / code 6。 | `package.json` 统一为 `version=0.2.2`、`androidVersionCode=7`；Expo 配置和 App 展示都从该来源派生。 |

目标版本有 Git 历史依据：HEAD 前最新 UI 提交 `07773b1e9ac07cd8747144524bf25880bc41739f`（v14，2026-11-03）明确记录 bump 至 0.2.2 / versionCode 7；更早的 v13 提交在前一天。采用了该最新 UI 版本计划，而不是仅修改测试预期。

`app.json` 删除重复的 `expo.version` 与 `android.versionCode`；`app.config.cjs` 校验并导出 package 元数据；`src/app/version.ts` 读取相同 JSON；lockfile 根版本同步。版本测试现在比较 package、lock、运行时常量和 Expo 动态配置，并确认静态 JSON 不再重复定义版本。

验证：Node 测试中的动态配置断言通过；`npx --no-install expo config --type public` 实际解析为 `version=0.2.2`、`android.versionCode=7`。现存 0.2.1 APK 未覆盖；其历史构建 SHA/版本早于当前代码，不能作为当前 checkout 的构建验证。未生成新 APK。

## 2. AUD-03｜本地 `transportBlocked` 费用状态

### 状态变化

| 场景 | 任务 | request attempt | 授权余额 | 自动重发 |
|---|---|---|---:|---|
| 本地 transport gate 在 `fetch` 前阻断 | `failed_final`，错误类 `transport_blocked`，保存本地原因 | `reserved → not_sent`；未发送不计入网络重试次数 | 恢复 1 个预留请求 | 禁止；任务停止并等待用户显式重试 |
| 网络调用后超时、断线或送达不明 | 保留现有 uncertain 恢复语义 | `reserved → delivery_uncertain` | 不退回 | 禁止自动重发，需要用户重新确认 |

`markRequestNotSent` 在单个 SQLite 事务中检查 processing 任务、结束预留 attempt、仅在确有预留时退回额度和修正未发送 attempt 计数，再将任务置为本地失败。队列对明确的 `transportBlocked` 分支停止当前队列；普通 `httpStatus=null` 仍进入 `markDeliveryUncertain`。错误类与详情文案现在明确显示“本机阻止发送，请求未发出，预留费用额度已退回”，避免将本地问题误报成远端 HTTP 400。

新增合成任务 / 临时 Node SQLite / Mock transport 回归验证：

- 本地阻断：fetch 0 次，余额 3→3，attempt 为 `not_sent`，任务 `failed_final`、`transport_blocked`，重试计数仍为 0；后续自动触发不再请求。
- 用户显式重新授权后：只发 1 次 mock 请求，attempt 顺序为 `not_sent → succeeded`，任务成功，重试计数为 1。
- 真实网络异常：fetch 1 次，余额 3→2，attempt 为 `delivery_uncertain`，任务保留队列状态但不自动领取或重复发送。

## 3. AUD-04｜Key 重测与旧授权任务确认

重测 Key 成功后，不再直接调用 `onStartQueue`。Repository 只统计当前已验证 Key 实例下、授权仍为 granted、额度大于 0、照片可用且未删除的可恢复任务。

有可恢复任务时，Key 重测确认框展示任务数和剩余授权请求数，并说明继续可能产生额外费用。Key 测试成功后任务继续保持暂停，单独出现“继续处理已授权任务？”确认；选择“稍后”保留数据库中的 `awaiting_resume_confirmation` 暂停状态。只有单独确认继续，服务层在 Key gate 内重新核验当前状态和 Key 实例、清除暂停并由 UI 启动队列。没有可恢复的已授权任务时不会创建该二次确认。新 Key 不继承旧 Key 实例上的授权。

自动队列既有启动、回前台和网络恢复能力保留；显式恢复后的重复/并发触发仍由现有单活动队列与数据库领取保护控制。

新增/调整测试覆盖：取消恢复后状态仍暂停、Key 测试只发测试请求、旧授权任务在单独确认前不发请求、单独确认后任务恢复、手动与自动并发触发只处理一次。另有页面文案与操作分离守卫。Key、测试照片和 HTTP 都使用合成值 / mock。

## 4. AUD-02｜EAS 归档安全

仓库根实际在 `/Users/initial512/Desktop/AI健康APP`，因此有效规则是仓库根 `.easignore`。根规则新增 `.git`、NativeConfig 的 `android/build/` 与 `.gradle/`、截图/录屏/视频/健康数据目录、媒体扩展名和临时文件排除；App 子目录 `.easignore` 同步相应规则。Kotlin 模块源码、模块 `build.gradle`、`expo-module.config.json` 与生产 PNG 资源保持在构建输入内。

特别将 `.git/` 写为 `.git`：EAS Git VCS 的专用 `.git` 检查把 `.git` 路径交给 ignore matcher；使用尾斜杠时该精确检查未命中。修正后通过 EAS CLI 的 `Ignore.createForCheckingAsync(root).ignores('.git')` 验证为 true。

### 实际归档预览

- 使用本机 EAS CLI 27.3.0 的实际 `Ignore` / `makeShallowCopyAsync` 文件收集代码，并按其 Git 模式在 `/private/tmp/health-ai-round1-eas-final-report-preview` 生成临时浅克隆归档预览；没有上传。
- 预览共 230 个文件、6,507,689 bytes。
- 检查通过：`.git` 元数据、NativeConfig 生成 build 文件、Gradle 缓存、`docs/evidence`、截图/录屏/视频、SQLite/DB 数据、旧 APK/AAB/IPA 及两份本地审计报告均不在文件集合；Kotlin 源码、Gradle 配置、Expo module config 和 production icon 均在集合。
- 官方 `eas build:inspect --stage archive` 命令尝试在读取 CLI 上下文时访问 `https://api.expo.dev/graphql`，因环境 DNS 返回 `ENOTFOUND` 未能完成。上面的实际文件集合来自 EAS CLI 自身归档收集器，不是仅按 `.easignore` 文本推断；正式 inspect 命令与云端构建仍未执行。
- 本地历史证据文件没有删除或清理。归档预览位于 `/private/tmp`，未纳入 Git 工作区。

## 5. 验证结果

| 命令 / 检查 | 结果 |
|---|---|
| `npm run verify` | PASS：typecheck、lint、全部测试、密钥扫描均执行完成 |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS |
| 自动化测试 | 303 通过、0 失败、0 cancelled、0 skipped、0 todo（11 suites） |
| `npm run scan:secrets` | PASS：本轮 `verify` 扫描 535 个文件；报告生成后复扫 536 个文件，均未发现疑似真实 DeepSeek Key |
| `git diff --check` | PASS |
| Expo Android autolinking | PASS：解析到 `@ai-health/native-config` 与 `NativeConfigModule` |
| Expo public config | PASS：0.2.2 / Android versionCode 7 |
| EAS 本地归档收集预览 | PASS：上述实际文件集合断言全部通过 |
| 官方 `eas build:inspect` | NOT_VERIFIED：Expo GraphQL DNS 不可达，命令未完成；没有上传或构建 |

没有删除、skip 或弱化原有测试；修复了过时版本断言，并新增了 3 项测试（Key UI 分步确认、旧任务恢复行为、本地 transport 费用状态）。原有真实网络不确定性断言得到加强。SQLite 验证使用临时 Node SQLite；DeepSeek 请求使用 mock，不等同于 Android 真机或真实服务验证。

## 6. 实际修改文件

- **版本与 Expo 配置：** `package.json`、`package-lock.json`、`app.json`、`app.config.cjs`、`src/app/version.ts`。
- **AUD-03 状态与界面：** `src/domain/jobs/jobPolicy.ts`、`src/infrastructure/deepseek/client.ts`、`src/application/jobRunner.ts`、`src/infrastructure/persistence/mealRepository.ts`、`src/features/meals/presentation.ts`、`src/application/keySetup.ts`（本地错误文案）。
- **AUD-04 界面与服务：** `src/application/keySetup.ts`、`src/features/me/AiKeyScreen.tsx`、`src/features/me/StaticScreens.tsx`。
- **EAS 归档：** 仓库根 `.easignore`、`health-ai-app/.easignore`。
- **测试：** `__tests__/ai-key-presentation.test.ts`、`__tests__/deepseek.test.ts`、`__tests__/keySetup.test.ts`、`__tests__/native-test-build.test.ts`、`__tests__/queue-cost-consent.test.ts`、`__tests__/ui-presentation.test.ts`、`__tests__/wave1.test.ts`。

预先存在的未跟踪审计报告 `FULL_CODE_AUDIT_REPORT.md` 未修改、未覆盖。没有依赖升级或 lockfile 依赖树变化。

## 7. 当前 Git 状态

- 分支：`ui/orea-redesign`
- HEAD：`65407bcda2178394b44699ad9cc5bf56bd8b151c`（本轮未提交）
- 当前工作区：22 个文件修改；两个未跟踪报告文件（本报告与原有 `FULL_CODE_AUDIT_REPORT.md`）。
- 没有提交、推送、APK 构建或清理历史产物。
- 旧 APK `AI健康管理-0.2.1-preview-2660ebd0.apk` SHA-256 与审计基线相同，未覆盖。

## 8. 残余风险与下一步

当前代码尚无对应 0.2.2 / code 7 的 APK，因此 UI 与 Android 真机交互、权限、系统返回、键盘/底栏、动画性能及原生运行态仍未验证。本地归档集合检查通过，但标准 `eas build:inspect` 因网络不可用未能完整运行；在后续实际云构建前应在可访问 Expo 服务的环境重新运行该只读 inspect。当前没有发现需要暂停这四项修复的新安全问题。

**是否进入下一轮清理：** 本轮未执行死代码清理、旧 UI 删除或大规模模块化。按你的要求，先等待你确认本报告和修复结果，再开始下一轮。
