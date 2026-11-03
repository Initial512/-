# 代码审计第二轮：死代码清理与低风险去冗余

- 日期：2026-11-03
- 项目：`/Users/initial512/Desktop/AI健康APP/health-ai-app`
- 分支：`ui/orea-redesign`

## 结论

本轮移除了没有当前运行时或兼容入口的 UI shim、无消费者的 Orea token exports、无效本地读取标记和三项过时 UI helper；把首页与记录页相同的图片错误回退提取为 `MealThumbnail`。NativeConfig Android 的 117 个 Gradle 生成输出已从 Git 索引移除，但保留在磁盘并由 Git 忽略。Kotlin 源码、Gradle 配置和 Expo module config 均保留。

第一轮修复已先单独提交。第二轮未提交、未推送；未改数据库迁移、费用授权状态机、DeepSeek transport 或原生配置门禁。未构建 APK、安装设备、发送网络请求或操作用户数据。

## 1. 第一轮本地 Git 基线

- 分支：`ui/orea-redesign`
- 第一轮独立提交：`45e2d4c7faca53d8c094c3d4add8e60450e50476`（`fix: address code audit round one findings`）
- 该提交包括 AUD-01 至 AUD-04 的 22 个代码/配置/测试文件，以及 `CODE_AUDIT_FIX_ROUND1_REPORT.md`。原始 `FULL_CODE_AUDIT_REPORT.md` 未暂存、未提交、未修改。
- 提交前逐项核过 22 个修改文件及两份报告；未发现真实 Key、私人健康数据或无关生成物。密钥扫描覆盖 536 个文件，没有发现疑似真实 DeepSeek Key。
- 提交后立即运行 `npm run verify`：303/303 通过，0 failed、0 skipped；包含 TypeScript、ESLint 和密钥扫描。
- 审计前工作树除上述原始审计报告外无其他未提交修改。第二轮现在的变更另列于“当前 Git 状态”。

### 审计前 UI 基线 APK（只读检查）

桌面根目录存在 Gorkbot 生成的较新 APK，不应只以项目目录内的 0.2.1 APK 为基准。APK 元数据由 Android `apkanalyzer` 读取，哈希由 SHA-256 计算；未改写任何 APK。

| 文件 | 包名 | version / versionCode | 文件修改时间（+08:00） | 大小 | SHA-256 |
|---|---|---|---|---:|---|
| `/Users/initial512/Desktop/AI健康管理-0.2.2-v14-release-07773b1.apk` | `com.aihealth.mvp` | `0.2.2 / 7` | 2026-11-03 12:39:52 | 107,313,224 bytes | `16031221d9f8fe3b54f327a9f1083173a3990d37f0c803a4250c7b8a4f7ae55d` |
| `health-ai-app/AI健康管理-0.2.1-preview-2660ebd0.apk` | `com.aihealth.mvp` | `0.2.1 / 6` | 2026-10-31 15:15:27 | 84,904,098 bytes | `125fc60fe5768c1985d7701a62dac94c718e7f856301dd4e6ea77c08e900833c` |
| `health-ai-app/AI健康管理-0.2.0-preview-c532f41c.apk` | `com.aihealth.mvp` | `0.2.0 / 5` | 2026-10-29 20:11:34 | 84,106,906 bytes | `e87eeb225174ba4f663ae97bd8d0f077088214f36ce43b87f8e54102dc967d27` |
| `health-ai-app/AI健康管理-native-test-256fb26b.apk` | `com.aihealth.mvp.nativeconfigtest` | `0.2.0 / 5` | 2026-10-30 13:23:11 | 84,156,170 bytes | `7b60b17c00229f7bafc63c4821053074543b13023d9a1d2f649b3c21d00a680d` |
| `health-ai-app/android/app/build/outputs/apk/debug/app-debug.apk` | `com.aihealth.mvp.dev` | `0.2.1 / 6` | 2026-11-02 19:12:05 | 212,525,860 bytes | `6b597f1cb3ed4edac8827036aaf99e4144937dfab50ff79579890024aad4c714` |

最新 APK 文件名中的 `07773b1` 与仓库提交 `07773b1e9ac07cd8747144524bf25880bc41739f` 前缀相同；该提交时间为 2026-11-03 12:34:44 +08:00，提交说明包含 v14 与 0.2.2 / code 7。这个 Git 提交确实存在，但 APK 内的 `META-INF/version-control-info.textproto` 为 `generate_error_reason: NO_SUPPORTED_VCS_FOUND`，因此文件名不是 APK 内的构建证明。APK ZIP 条目的时间被归一到 1981-01-01；表格中的 12:39:52 是桌面文件修改时间，不等同于可验证的内部构建时间。

APK 内未找到 EAS Build ID；桌面也没有发现与该文件名对应的 Build ID sidecar。故目前**没有可验证的 EAS Build ID，也没有 APK 内嵌的 Git SHA 证明**。不能据文件名或时间推断它是否包含 AUD-01 至 AUD-04 修复；本报告只把它记录为审计前 Orea UI 基线 APK。其哈希复核未变化。

## 2. 确定移除的死代码与生成文件

| 项目 | 核查与处理 |
|---|---|
| `App.tsx` 的 `localReadInProgress` / `localReadTicket` | 全仓只有声明、写入和用于清理自身标记的 ticket，没有读取者。`createLocalReader` 本身有串行、合并和 latest-wins 保护（`src/app/localRecovery.ts`），移除无效 ref 与 `.finally()` 包装，`refresh` 直接返回 `reader.request(d)`。 |
| `src/features/ai/AiInsightsScreen.tsx` | 删除 12 行兼容 shim。当前没有静态或动态 import、测试调用、Expo/Metro 入口或包导出；`App.tsx:339-344` 仍保留旧 `aiInsights` route 并映射到 `RecordsScreen`。历史设计文档中的引用保留为历史记录，不构成运行入口。 |
| `src/app/featureFlags.ts` 的 `homeDockSlots`、`mealMenuItems`、`homeConditionRows` 与 `DockSlot` / `MealMenuItem` | 删除仅被旧测试直接调用的三项旧 UI helper。检查当前实现后，底部导航由 `OreaTabs` 接线，Me 入口使用 `meRows`，未知 Key 状态由真实餐食状态逻辑呈现；三个 helper 均不参与运行时，也不再是有效产品行为契约。相应旧断言从现有测试函数移除/改为检查当前路径，测试函数本身保留。 |
| `src/ui/oura/index.tsx` 的 `spacing`、`typography` exports | 全仓、动态引用模式、测试、配置和 Git 历史均无消费者。该项目为 `private` App，`ui/oura/index.tsx` 不是包入口；保留其历史 import 路径及其他仍在用的 Orea exports。 |
| `modules/native-config/android/build/` | 117 个已跟踪文件全是 `intermediates`、Kotlin 编译缓存、`.class`、`.jar`、`.aar`、合并清单或 Gradle 输出元数据。使用 `git rm --cached -r` 从索引移除；117 个本地文件仍在磁盘，没有删除。 |

未找到可安全删除的图片、字体或 npm 依赖。`assets/brand/` 的 5 项资源由 `app.json` 使用；`assets/moonlight-background.png` 虽无当前屏幕直接 import，但仍被 `scripts/export-preview-source.py` allowlist 及旧归档审计引用，故保留。Knip、depcheck、ts-prune、madge 均未安装；没有为审计安装工具或改依赖/锁文件。Expo/Kotlin 原生入口另用 autolinking 与 EAS 收集器验证。

## 3. 保留但需继续观察的代码

- `FeatureAvailability` 中尚未接入的提醒、日报、餐次编辑等字段仍代表规划功能；本轮没有把规划状态误报为已实现，也没有清除这些路线图字段。
- `aiInsights` 旧 route 保留为兼容路由，当前目标页面是记录页；旧设计文档只作为历史证据保留。
- `assets/moonlight-background.png` 由预览导出脚本使用，不能按“无 UI import”删除。
- `src/ui/moonlight/` 中仍有当前页面使用的 `PageScaffold`、`Surface`、`Sheet`、`Icon` 和主题实现；Orea 页面继续使用这些基础能力，不按目录名判死代码。
- Android 的 `modules/native-config/android/build/` 生成文件从索引移除但本机保留。Gradle 可从 Kotlin 源和配置重建；若后续本地脚本依赖旧 AAR，应由 Gradle 任务重新生成，不要把 AAR 加回源代码管理。

## 4. 重复缩略图逻辑合并

新增 `src/ui/oura/MealThumbnail.tsx`，仅合并 URI 图片加载、`onError` 标记和现有 `MealPhotoPlaceholder` 回退。

- 首页调用方 `src/features/dashboard/MoonlightHome.tsx:86` 继续提供 60dp 样式、对应 fallback 样式和“最近一餐照片”无障碍标签；外层 `Card` 点击逻辑不变。
- 记录页调用方 `src/features/records/RecordsScreen.tsx:63` 继续提供 56dp 图片样式、默认 placeholder 和“餐食缩略图”无障碍标签；外层 `Pressable` 点击逻辑不变。
- `toUri(photoPath)` 仍由原调用方产生；无照片时继续使用原 placeholder。大图详情、相机预览和相册缩略图未并入这个组件。

## 5. 清理前后规模

计数基线为第一轮提交 `45e2d4c`；当前按完整第二轮工作树计算。代码行口径包括 TS/TSX/JS/CJS/MJS/Kotlin/Java/Gradle/Python/Shell 源码与测试，排除文档、图片资源、依赖目录和 NativeConfig 生成目录。

| 指标 | 清理前 | 清理后 | 说明 |
|---|---:|---:|---|
| 项目文件路径数 | 1,001 | 884 | 净减少 117 个已跟踪生成物；旧 Screen 删除与新增共享组件互相抵消。当前 R2 未提交。 |
| 源码/测试文件 | 131 | 131 | 新共享组件替代旧页面内函数，文件总数不变。 |
| 源码/测试行数 | 11,148 | 11,106 | 减少 42 行；按上方口径计算，不以压缩可读性换行数。 |
| NativeConfig `android/build` Git 索引文件 | 117 | 0 | 本地仍有 117 个可重建文件。 |

## 6. 自动化与安全验证

第二轮代码改动后运行 `npm run verify`：

- TypeScript `tsc --noEmit`：PASS
- ESLint：PASS
- Node 自动化测试：303/303 pass，11 suites，0 fail、0 cancelled、0 skipped、0 todo
- `scan:secrets`：PASS，扫描 536 个文件，未发现疑似真实 DeepSeek Key
- 原 303 个测试用例均保留；3 个测试文件中的过时 helper 断言随已删除 helper 更新。费用队列测试未修改，P0 费用授权断言没有删除或弱化。
- SQLite migration / Repository、Key 状态机、DeepSeek transport、NativeConfig 安全门禁均未修改。

`git diff --check` 与 `git diff --cached --check`：PASS（最终报告后复跑）。没有真实 DeepSeek 请求、设备测试或 APK 构建。

## 7. Expo 原生模块与 EAS 归档

- Expo Android autolinking：PASS。解析到 `@ai-health/native-config`、`expo.modules.nativeconfig.NativeConfigModule`，源目录为 `modules/native-config/android`。
- Git ignore：根 `.gitignore` 与项目 `.gitignore` 都忽略精确的 NativeConfig `android/build/`、`.gradle/` 生成目录；Kotlin 源、Manifest、`build.gradle` 和 module config 未被忽略。
- EAS 有效规则：仓库根 `.easignore`。通过缓存的 EAS CLI 27.3.0 `Ignore.createForCheckingAsync` 和 `makeShallowCopyAsync` 对整个仓库生成本地浅归档，而非仅根据 ignore 文本推断；没有上传。写入本报告后复验，实际归档为 230 个文件、6,506,044 bytes（`/var/folders/pj/ky1thns1375crftbh5bvjthc0000gn/T/health-ai-round2-final-eas-wsFMes/archive`）。
- 归档要求检查：`.git`、NativeConfig `android/build`、私人媒体/健康数据路径、数据库文件、APK/AAB 和 `*_REPORT.md` 均排除；NativeConfig Kotlin 源、Gradle 配置、`expo-module.config.json` 与 production icon 均包含。
- 没有执行云端 EAS 构建或 APK inspect；本轮目标是本地 archive 文件集检查，不构建安装包。

## 8. 回归风险与限制

- `MealThumbnail` 类型检查与全量测试通过，但没有 React Native 渲染器或 Android 真机验证图片失败时的实际像素布局；组件分别保留两处既有样式和标签，视觉差异风险低。
- `android/build` 文件留在本地磁盘并已忽略；首次需要时可能触发 Gradle 重编译，工作区不因此丢失 Kotlin 源或 module 配置。
- 公开桌面 APK 的 mtime、文件名标签和 v14 Git 提交时间相近，但缺少嵌入式 VCS 与 EAS Build ID 证据，无法严格证明二进制与该 Git commit 一一对应；更不能据此宣称它包含第一轮 AUD 修复。
- Knip 等专用静态扫描器未安装；未验证的规划字段保留，未为“多删代码”而冒险清理。

## 9. 下一轮模块化建议及优先级

以下是建议，不属于本轮实施范围：

1. **P1：记录页数据生命周期。** 评估将 `App.tsx` 中 records 查询、日期和刷新状态抽到 `useRecordsData`，由 repository 变更版本驱动刷新。测试新增、删除、异步识别完成、跨统计日移动和快速切日期；主要风险是漏刷新或旧查询覆盖新日期。
2. **P2：本地快照与队列生命周期分界。** 可将 `createLocalReader` 初始化/发布提取成 `useLocalSnapshot`，把 `runQueue`、AbortController 和恢复触发抽到 `useQueueRuntime`。需保留启动/前台/网络触发差异、请求中字体门禁、单进程合并与生命周期取消；回滚按 Hook 独立恢复。
3. **P2：相机/相册流程边界。** App 目前集中持有 picker、capture、preview、submit 状态；考虑把来源选择和预览交接整理为 feature hook，但复用 `photoSourceFlow`、`submitPhoto` 与现有费用确认，不另造第二套业务流程。回归测试覆盖权限拒绝、取消、双击和返回栈。
4. **P3：Orea/Moonlight 语义 token 映射。** 当前 Orea 和 Moonlight 基础组件共存。先做 token 使用清单和颜色/动效映射，不机械合并主题、不改变 UI；确认视觉对比和 reduce-motion 后再逐页迁移。

本轮是否可以进入下一轮清理：第二轮范围内的低风险清理已完成，建议下一轮按 P1 从记录页数据生命周期开始；本报告交付后停止，等待后续指令。

## 当前 Git 状态

第一轮提交仍为 `HEAD`，未推送。第二轮尚未提交：117 个 NativeConfig 生成物的索引删除已暂存（工作树文件保留）；其余代码、测试和 ignore 变更未暂存；`FULL_CODE_AUDIT_REPORT.md` 与本报告保持未跟踪，不纳入提交。无依赖、迁移或 APK 文件改动。
