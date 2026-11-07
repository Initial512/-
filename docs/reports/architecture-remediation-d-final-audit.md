# D-Final AI 健康管理 App 最终架构审核

2026-11-07

| 决策 | 结论 |
| --- | --- |
| A. 架构质量 | **有条件通过**。D0 两项 P2 已关闭，当前生产 Bundle 隔离通过。守卫可防止直接依赖回归，间接转导出仍有可复现的守卫缺口。 |
| B. 合并 master | **有条件建议合并源码**。先由维护者明确接受守卫覆盖范围与下表的延期项，复核从 master 到实验分支的五个提交，仅合并已提交内容。若 master 合并会触发正式发包，先完成发布门槛。 |
| C. 正式 APK 发布准备度 | **不通过**。正式签名与升级身份、真实旧库迁移、当前正式 Release 运行时和设备验收仍待完成。 |

建议源码合并评审后转向常规产品功能开发。正式发布验收应作为单独门槛推进，P3 项按下表安排。对技术债的“可接受”表示本审核建议延期，最终接受由维护者确认。

## 1. Git 与 Worktree

| 路径 | HEAD / 分支 | 工作区 |
| --- | --- | --- |
| `/Users/initial512/Desktop/AI健康APP` | `428098b52319e1544f93e93b174cfce31a3a354a`，`spike/c2-3-2b2-android-camera` | 暂存区为空。既有 `health-ai-app/assets/moonlight-background.png` 为未暂存删除。D0、C-Final、C2-3-2c 验收等报告为未跟踪文件。 |
| `/private/tmp/c232c-reltree` | `bbab42f6a9e56bc06a3f496020ba7f061ee96fc8`，detached HEAD | 暂存区和已跟踪内容干净。未跟踪的 `health-ai-app/node_modules` 是指向主工作区依赖目录的软链接。 |

master 为 `ccf5b22d615455d2a6862901af9048fc5661817f`，是当前 HEAD 的祖先。25 条日志与 Worktree 登记中只发现主 Worktree 占用实验分支。验证前后主 Worktree 的 Git porcelain 状态一致，随后新建本报告。本轮是源码审查、临时 SQLite 验证与当前 Metro 导出，未构建 APK、接触设备或访问真实用户数据。

## 2. D0 复核

### P2-1 相机依赖注入

已关闭。生产相机页面使用 `CameraPhotoPort.capture/release`，Feature 源码没有导入 Infrastructure。App 的 `CameraOverlay` 是装配点。Android 分支先初始化 PhotoTemp，再检查当前相机是否有效，调用 `takePictureAsync({pictureRef:true, quality:1, exif:false})`，把引用交给 `savePictureRef`，并在 `finally` 释放引用。拍摄过程中失去活动视图会跳过保存。异步保存完成后页面已卸载，或交接回调同步抛错时，页面调用端口归还照片。App 回调仍检查相机会话、路由、阶段和提交锁，并回收拒收的照片。释放失败由现有 pending release 和 stale session 路径兜底。非 Android 分支沿用 `takePictureAsync({quality:1, exif:false})`。

当前 Jest 验证成功、失败、取消、卸载、同步拒收与页面交互。Android PictureRef/R8 的既有真机证据来自 C2-3-2c，当前 D0 适配器改动的证据为源码、自动化与 Metro。引用与回收路径复核未发现可证实的新泄漏。代码位置为 `src/features/meals/MealCameraScreen.tsx:29,84`、`src/app/overlays/CameraOverlay.tsx:7`、`src/app/usePhotoCapture.ts:198,252` 和 `src/infrastructure/photos/androidPhotoTemp.ts:8,18`。

### P2-2 Persistence 初始化边界

已关闭。`expoSqlite.ts:3,21–33` 导入同层 `initialization.ts:1–8`。同一模块在并发打开和 UI 重挂载时共享 Promise 与数据库串行队列，open 或 migrate 失败后重置共享 Promise。连接打开、包装、迁移、成功发布的顺序保持，迁移失败先尝试关闭连接再抛出。App 的 `retryLocal` 和 `createLocalReader` 仍在 App。原有共享、并发去重和失败重试测试通过，Persistence → App 直接边扫描为零。

## 3. AST 守卫与生产 Bundle

`scripts/architecture-audit.ts:17–65` 使用 TypeScript AST，按项目 tsconfig 解析相对路径、扩展名、目录 index、别名及 Android/iOS/web/native 后缀。覆盖 import、import type、export from、动态 import、裸 require、import equals 和 import 类型表达式。识别到的非字面量请求会报错。诊断例外是三个具体源文件，测试目录在规则范围外，目录内其他模块继续受查。

对真实相机页面的临时副本追加 `if (__DEV__) void import("../../infrastructure/photos/androidPhotoTemp.ts")`，`npm run audit` 输出 Feature → Infrastructure、具体路径和第 202 行，退出 1。将同一依赖经临时的 `src/ui/auditBridge.ts` 转导出，再让 Feature 条件导入此桥接文件，守卫返回 0。源码上原因是只检查 Features/Persistence 的直接出边，且未解析的字面量会被略过。当前生产源码没有发现这种桥接路径。现有检查保证的是直接边，无法证明任意传递路径或 Metro 与 TypeScript 解析差异均受保护。见 `scripts/architecture-audit.ts:12–15,43–62`。

`npm run verify` 本轮用当前 HEAD 与项目 `metro.config.js` 重新运行 Android production-mode preview 导出。JS 为 1,656,273 字节，source map 确认 `index.ts`、`App.tsx` 与四个替代模块可达，真实 InternalDiagnosticsScreen、NativeTestScreen、PhotoTempPrototypeScreen、测试 transport 与七个诊断专属标记均未出现。条件导入的直接边同样被 AST 检查，当前 Bundle 没发现诊断绕行。此结果覆盖当前 JS Bundle，原生 dev-client 类另按历史 APK 复核。

## 4. 全局架构与 C 轮安全复核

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

## 5. 证据边界与待验收

- **当前源码及自动化**。当前 HEAD 的 Node/Jest 和 Metro 已运行。当前审核也检查原生存储源码及前轮记录。PhotoTempStore 跨进程目录刚创建至持锁间的极小窗口仍未复现，release 墓碑幂等覆盖同一进程，重启后依赖 stale session 回收。
- **前轮设备证据**。C2-3-2c 验收记录包括原生 JVM 7 项、Instrumentation 21 项和 A/B/C 原生文件恢复、真实 Camera PictureRef 保存链路、系统 Picker 单选/多选/取消/顺序/上限/Activity 重建、导入中断回收、隔离 Release 的 R8 运行。重拍 A/B/D 有历史进程终止证据，B 的窗口由测试延迟辅助扩大，D 只能证明在启动恢复窗口内，C 的软删和 completed 原子性由事务证据支持。历史 Camera 取景和成像为黑帧，真实场景画质与 EXIF 方向仍未验证。
- **异常和真实旧库**。ACTION_OPEN_DOCUMENT 回退、真实 URI 权限撤销与系统界面批次部分失败仍未验证。Instrumentation 的不可读、格式、超限、失败删除只能作为对应层证据。真实正式 v8 库仍无经核实样本，真实用户旧库升级未验证。正式 `com.aihealth.mvp` 签名 Release 运行时亦未验证。

## 6. P3 技术债处置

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

## 7. 最终问题分级与发布门槛

- **P0**。未发现可证实的数据损坏、丢失或严重安全问题。
- **P1**。延续 C-Final 的发布升级身份风险。历史本地 Gradle 的 release 使用 debug signingConfig，历史 APK 版本与 Expo 版本源不同，`eas.json` 没有仓库定义的 production profile。构建签名与 Android 覆盖安装身份尚未闭环。当前证据来自本地配置、历史产物和前轮验收，当前设备状态未复测。未发现新的 P1 运行时代码回归。
- **P2**。D0 原两个直接依赖问题关闭。剩余 P2 是守卫的传递依赖覆盖缺口，证据为本轮 Feature → UI 转导出 → Infrastructure 的临时副本反向实验。维护者应明确接受当前直接边保证，或要求补足中转层规则后再合并。
- **P3**。见第 6 节，均记录当前证据、用户影响和延期条件。

正式 APK 发布前需要固定正式构建 profile、签名连续性、包身份与单调递增的 versionCode，核验覆盖安装及备份/恢复路径。使用经过核实的真实旧库样本验证 v8 → v9 数据与引用保留。使用当前正式签名且启用 R8 的候选 APK 验证 PictureRef、ImageRef、释放和正常场景画质/EXIF，再补 Picker 回退、真实权限失效和批次部分失败验收。隔离包、历史 APK 和合成库都各有独立证据边界。

## 8. 当前验证结果

`npm run verify` 退出 0。TypeScript、AST 守卫、Node 520 项、Jest 31 套件共 289 项、401 文件密钥扫描和当前生产 Metro Bundle 均通过。ESLint 零错误，有既有的 `__tests__/ui/records-injection.test.tsx:2` 未使用变量警告。`git diff --check` 和 `git diff master...HEAD --check` 通过。额外反向探针与 SQLite 复现均在临时环境执行。

报告留在工作区供人工评审。
