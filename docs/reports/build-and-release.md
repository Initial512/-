# 构建与发布合并册

本册汇总 2026-10-30 至 2026-11-03 的 Android 构建记录；其中最早的 0.2.0 preview 云构建完成于 2026-10-29 20:10:44，因属同一 Wave 1 序列，一并收录。

当前版本与状态不以此处结论为准，以 `../../项目进度与交接.md` 与 `../../README.md` 为准：进度文件（2026-11-04）记 0.2.9 / versionCode 14、HEAD `2c91cbc`、构建方式 EAS CLI 27.3.0 `preview --local`；README 仍写 0.2.3 / 8。两份权威文件本身不一致，本册不改写，只按原报告照录历史快照。

原报告归档到 `../../_archive/md-cleanup-2026-11-05/`。本次仅新建本文件，未移动、修改或删除任何原件；所有 Build ID、字节数、SHA-256 均逐字照录原报告，未重新计算。

## 一、收录来源

| 文件名 | 日期 | 版本 | 构建方式 | 一句话结论 |
|---|---|---|---|---|
| WAVE1_EAS_BUILD_REPORT.md | 2026-10-29 | 0.2.0 / 5 | EAS 云 preview | FINISHED，APK 审计通过；未安装，17 项真机验收全部 NOT_TESTED。 |
| WAVE1_NATIVE_CONFIG_REPORT.md | 2026-10-30 | 0.2.1（无产物） | 无构建（源码与 autolinking 校验） | 原生快照源码与 TS 接入完成，217/217 通过；Kotlin 未编译，正式 0.2.1 仍 BUILD BLOCKED。 |
| WAVE1_NATIVE_TEST_BUILD_REPORT.md | 2026-10-30 | 0.2.0 / 5（隔离包） | EAS 云 native-test（隔离测试包） | 隔离试编译 FINISHED、无 INTERNET 权限、模块确认进 APK；正式 0.2.1 仍 BUILD BLOCKED。 |
| WAVE1_021_INTEGRATION_BUILD_REPORT.md | 2026-10-31 | 0.2.1 / 6 | EAS 云 preview | FINISHED，243/243 通过，产物审计通过；设备行为全部 NOT_TESTED。 |
| LOCAL_ANDROID_BUILD_023_REPORT.md | 2026-11-03 | 0.2.3 / 8 | EAS `--local` preview | 本地构建成功、APK 校验通过，具备覆盖 0.2.2 的必要条件；等待人工安装验收。 |
| INTEGRATION_RELEASE_023_REPORT.md | 2026-11-03 | 0.2.3 / 8 | 无（门禁阻断） | 发布构建未获准启动：在线 Expo 兼容检查失败且 3 项 high advisory；无 APK、无 Build ID。 |
| RELEASE_023_BUILD_REPORT.md | 2026-11-03 | 0.2.3 / 8 | 无（Git 阻断） | BLOCKED_GIT_COMMIT：`.git/index` 只读无法提交；本轮无构建、无产物。 |

来源说明：第 2、3 份报告解决的是"能否编译/能否隔离验证"，不是发布 APK；第 6、7 份报告未产出任何 APK，其中第 7 份页首已声明最终交付改由 `LOCAL_ANDROID_BUILD_023_REPORT.md` 记录。

首份报告的成文日期为 2026-10-29，早于本册主区间（2026-10-30 至 2026-11-03）；因其构建与后续 Wave 1 记录连续，按原日期收录，不作日期改写，也不据此扩展区间结论。

## 二、构建记录总表

按完成时间排序（北京时间）；"APK 路径"为报告给出的交付文件名或绝对路径。

| 完成时间 | 版本（versionName / versionCode） | 构建方式 | Build ID | 源码提交 | APK 路径 | 大小（字节） | SHA-256 | 包名 | 签名证书结论 |
|---|---|---|---|---|---|---|---|---|---|
| 2026-10-29 20:10:44 | 0.2.0 / 5 | EAS 云 preview（INTERNAL APK） | `c532f41c-93af-41b0-90fc-ea3733843755` | `2a44a965122eb901110f7c6fed04586f10a93c6f` | `AI健康管理-0.2.0-preview-c532f41c.apk` | 84,106,906 | `e87eeb225174ba4f663ae97bd8d0f077088214f36ce43b87f8e54102dc967d27` | `com.aihealth.mvp` | APK v2 证书 SHA-256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`，与 0.1.3 参考 APK 一致；仅指纹比对，未独立执行 v2 加密验证 |
| 2026-10-30 13:22:04 | 0.2.0 / 5（隔离） | EAS 云 native-test（隔离测试包） | `256fb26b-e461-4b32-abd6-7040a289c1ae` | `7062ee7d5c19e655b6d93518387a8d429f42243e` | `AI健康管理-native-test-256fb26b.apk` | 84,156,170 | `7b60b17c00229f7bafc63c4821053074543b13023d9a1d2f649b3c21d00a680d` | `com.aihealth.mvp.nativeconfigtest` | 为该测试 applicationId 新建 EAS 远程凭据，未选用或修改正式包签名；报告未记录证书指纹，未做加密验签 |
| 2026-10-31 15:14:38 | 0.2.1 / 6 | EAS 云 preview（INTERNAL APK，`--freeze-credentials`） | `2660ebd0-28ee-4c6d-8190-08e82fa593b9` | `5e443511acd6156fbb2eab2caf594abaff7f834e` | `AI健康管理-0.2.1-preview-2660ebd0.apk` | 84,904,098 | `125fc60fe5768c1985d7701a62dac94c718e7f856301dd4e6ea77c08e900833c` | `com.aihealth.mvp` | APK v2 证书 SHA-256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`，与 0.1.3 / 0.2.0 指纹一致；独立加密验证 NOT_VERIFIED |
| 2026-11-03（取消时点未记录） | 0.2.3 / 8（目标配置） | EAS 云 preview（已取消） | `8621ec8e-1365-4792-8072-f96f858d33d9` | `5f95f994273142f5f62d3758dec9daa5968ee427`（页首记载提交后启动） | 未产出 | — | — | `com.aihealth.mvp`（配置目标） | 无产物，无签名结论；cancel 返回 `Build canceled` |
| 2026-11-03 15:25:53 | 0.2.3 / 8 | EAS `--local` preview（临时 prebuild 后 Gradle assembleRelease） | 无 EAS Build ID（本机构建，报告未给出） | `5f95f994273142f5f62d3758dec9daa5968ee427` | `/Users/initial512/Desktop/AI健康APP/health-ai-app/artifacts/AI健康管理-0.2.3-local-release-5f95f99.apk` | 106,645,492 | `e812995af54e8b34e8f4c9414c3cf104a7e542a1a748950bf71fe4068c5a172f` | `com.aihealth.mvp` | `apksigner` 返回 `Verifies`；1 个 signer；APK v2 通过；RSA 2048；证书 SHA-256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e` |

表下说明：

- 0.2.2 / 7 未被上述报告构建，仅作为对照基线出现：桌面包 `AI健康管理-0.2.2-v14-release-07773b1.apk` 与旧本地流程产物 `app-v14.apk` 均为 SHA-256 `16031221d9f8fe3b54f327a9f1083173a3990d37f0c803a4250c7b8a4f7ae55d`，旧包实测 `com.aihealth.mvp / 0.2.2 / 7`。
- 0.2.0 云构建时间取自 EAS 元数据；native-test 与 0.2.1 为 EAS 创建/完成时间；0.2.3 本地时间为日志首末写入时间，非 APK ZIP 归一化时间。
- 0.2.0 与 native-test 的 versionName/versionCode 相同（0.2.0 / 5），只能靠 Build ID、包名与 APK 哈希区分。
- 0.2.0、native-test、0.2.1 的 distribution 均为 INTERNAL；0.2.3 本地包同为 preview profile，`APP_VARIANT=preview`、`EXPO_PUBLIC_INTERNAL_BUILD=false`。
- 所有 SHA-256 为 APK 文件字节哈希；0.2.3 另有源码快照与清单哈希，两者不可相互替代。

## 三、分项说明

### 3.1 0.2.0 · EAS 云 preview（`c532f41c`）

- 分支 `round4/wave1`，提交仅含 `src/application/keySetup.ts`、`src/infrastructure/deepseek/client.ts`、`__tests__/keySetup.test.ts`、`WAVE1_PREBUILD_REVIEW.md`，其他工作未暂存。
- 归档使用 `EAS_NO_VCS=1`：常规预览会把 `.git` 浅克隆对象中的 376 个证据文件（含 157 个截图/录屏）带入，无法上传；无 Git 模式的实际归档为 74 个文件，与提交内容逐项 SHA-256 一致，证据目录为空目录，归档不含 `.git`、依赖、数据库、安装包、环境文件或密钥。
- 服务端 Git SHA 字段 **NOT_VERIFIED**，Build message 写入完整 SHA 仅作辅助标识；不能声称服务端独立认证了 SHA。
- 构建前：`npm run verify` PASS（171/171、密钥扫描 295 文件）；`expo install --check` FAIL（5 个已知补丁不匹配）；Doctor 19/20。
- 产物验证：`unzip -t` 通过；APK 二进制清单为 `com.aihealth.mvp / 0.2.0 / 5`、`allowBackup=false`、未设置 `debuggable`；下载 HTTP 200，签名证书指纹与 0.1.3 一致。
- `EXPO_PUBLIC_INTERNAL_BUILD=false` 由 preview profile 提供；内部危险入口在真机不可见及执行保护为 **NOT_VERIFIED**；17 项验收全为 NOT_TESTED，未安装。
- 首次 CLI 尝试因临时检出找不到本地依赖而于上传前终止；以指向原工作区依赖的临时链接解决本地配置解析，重新预览确认链接与依赖未上传后才提交任务。
- 17 项验收覆盖：0.1.3→0.2.0 覆盖安装与餐食/照片/档案/目标/Key 保留、新装 W1→W3 与稍后建档、F-01 不可靠图不显示"食物已识别"、1×/1.3×/2× 字体与首页 dock、返回栈、无 Key 拍照只排队、费用确认与排队数量、Key 错误/重测/删除、连点单请求、删除餐食、记录页日期筛选、相机权限拒绝、TalkBack、Preview 危险入口隐藏、深色与减少透明。全部 NOT_TESTED。
- 已知 P1 风险：5 个 Expo/RN 补丁落后（本轮未升级）；替换 Key 时若 SecureStore 与 SQLite 之间发生极端进程中断，新 Key 保持暂停但旧 Key 不保证可恢复。

### 3.2 NativeConfig 原生模块快照与 autolinking

- 本地模块 `modules/native-config`，无第三方原生依赖、未改 Android `configChanges`：`NativeConfigPackage.kt` 注册 Activity 的 create/resume/pause/destroy 与 Application 的 `configurationChanged`；`NativeConfigState.kt` 为进程级 object，保存原生进程 ID、Activity / 生命周期 / 恢复 / 配置序号；`NativeConfigModule.kt` 在主线程复制 `Resources.Configuration`，快照含字体比例与上述序号。
- JS 侧 `src/infrastructure/config/nativeConfig.ts` 校验版本、字段、前台状态、有效期、请求标识与序号单调性；模块缺失时返回"未知"，不退回 Dimensions，保持 fail closed。`composition.ts` 只注入 reader，未改 v4 schema、费用授权、Key 实例、预算、`delivery_uncertain` 或 DeepSeek 协议。
- 可信边界：快照只证明原生主线程采样当时 Activity 处于监听器观察到的 resumed 且读到该配置，不保证之后不会立即再变；JS fetch 与 Android 生命周期不是原子事务，不能宣称原生/JS/HTTP 原子性或跨崩溃 exactly-once。
- 失效规则：pause / destroy 使旧许可失效；Application 配置变化与"无重建的配置变化"同样递增配置序号；Activity 重建保留进程 ID 与新 Activity 序号；整进程重启后首次不匹配事件拒绝并建立新基线，只有更大恢复序号且配置不变的前台恢复才可清除 blocked。
- 拒绝条件：监听器漏注册、首次读取未观察到 create/resume、无当前 Activity、错 Activity、非 resumed、读取失败时，快照无效或 reader 返回 null，自动发送一律拒绝；网络与到期事件不能清除 blocked。
- 验证：`npm run verify` 217/217（0 skipped / TODO）；新增 6 项 TS 回归（正常恢复、1→1.3→2、Activity 重建但 JS 存活、JS 重建、进程重启、并发网络、读异常、旧响应/进程不匹配/序号倒退等）。**未执行 Kotlin 代码，不冒充 Android 单元测试**。
- `expo-modules-autolinking resolve --platform android --json` 与 `verify --platform android` 均 PASS，发现 `@ai-health/native-config` 及 `NativeConfigModule`、`NativeConfigPackage`；Gradle 配置静态检查与已安装 Expo 模块的 `com.android.library` + `expo-module-gradle-plugin` 一致。
- 环境限制：JDK 21.0.13 可用，但无 Android SDK 与 Gradle/Kotlin 工具链，未下载工具、未编译；本机无 APK/AAB/AAR/dex/class，不能确认 ABI、R8 或安装行为。结论 **BUILD BLOCKED**，不宣布 BUILD READY。
- 归档规则：`.gitignore` / `.easignore` 为模块 Android 子目录增加精确包含规则，已验证 Kotlin、Gradle、Manifest 被包含而生成的根 `android/` 仍排除；`docs/native-config/source-audit.json` 记录字节数、SHA-256 与"未编译"状态。

### 3.3 0.2.0 · 隔离 native-test 包（`256fb26b`）

- 基线：提交 `7062ee7d5c19e655b6d93518387a8d429f42243e`，54 个明确路径，无 `add -A`、无历史改写或推送；白名单临时导出，无 Git 仓库；`EAS_NO_VCS=1` 归档 81/81 文件、合计 2,214,965 字节，规范化清单 SHA-256 `34458984a06b53a2620cf1d8cc91959f8525c839761a1fd2aaa8110b9832712d`（清单哈希，非压缩包字节哈希）。
- 隔离方式：`eas.json` 新增 `native-test`（internal、APK），动态 `app.config.cjs` 在该 profile / `APP_VARIANT` 下使用 `com.aihealth.mvp.nativeconfigtest`、显示名"AI健康·原生隔离测试"、`allowBackup=false`；沿用 0.2.0/5，不占用正式 0.2.1/6。独立 applicationId 对应独立 UID、数据目录与 SecureStore，不能覆盖正式包。
- 费用安全双层：Kotlin 常量从 `Context.packageName` 取实际包身份，测试身份强制内置 Mock、不接受 transport 注入覆盖，身份未知即拒绝；测试 Manifest 显式移除 INTERNET，同时移除 CAMERA、RECORD_AUDIO、外部存储、SYSTEM_ALERT_WINDOW、VIBRATE。隔离界面仅提供快照、合成任务、到期检查、模拟网络恢复与请求计数，无 Key 输入或照片选择。
- 构建：命令 `EAS_NO_VCS=1 APP_VARIANT=native-test eas build -p android --profile native-test --no-wait`，EAS CLI 27.1.0；实际 profile 为 native-test，日志中的 "preview" 是环境变量集合名称而非 profile。创建 13:12:15、完成 13:22:04，Gradle `:app:assembleRelease` BUILD SUCCESSFUL，用时 9 分 5 秒，仅一次云构建。
- 产物：下载 HTTP 200（首次 Python urllib 403，curl 成功，未额外重建）；APK 清单实为独立包名、0.2.0/5，无 INTERNET 及上述危险权限，保留 ACCESS_WIFI_STATE、ACCESS_NETWORK_STATE、USE_BIOMETRIC、USE_FINGERPRINT 与 DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION。
- 审计：日志含 `:ai-health-native-config:compileReleaseKotlin`；DEX 中 `Ljw1;` 含 `NativeConfig`/`applicationId`/`getSnapshot`，注册表 `Ltj0;` 同时引用模块类与 `NativeConfigPackage`，证明已打包注册，不等于设备调用成功；Hermes bundle 检出 `native-test-mock`。界面计数仅本次 JS runtime，JS 重建后归零，不能当跨 runtime 审计总数。
- 构建前置：`npm run verify` 220/220（原 217 全保留）；新增隔离回归验证独立包名、移除 INTERNET、preview 原配置不变，实际 client 在测试身份下传入有效形态凭据、注入 fetch、移除环境变量后仍为真实 fetch 0 次、Mock 2 次，未知原生身份请求 0 次。
- 人工验收关注点：先只读快照核对字体比例与原生 token；首次未知基线不发模拟请求；字体 1→1.3→2 的变化事件不新增请求，字体不变的正常后台→前台可处理合格任务；未知授权任务在到期、模拟网络、多次前台恢复中均不得处理；配置变更与模拟网络同时发生时门禁不得绕过。模拟网络状态与设备实际联网无关，测试包无 INTERNET 权限，不能用于真实 DeepSeek 或真实网络重试。
- 仍为 BUILD BLOCKED 的部分：正式 0.2.1；原生运行时加载、OEM 回调顺序、字体表现、低内存、TalkBack、实际安装启动均 NOT_TESTED。

### 3.4 0.2.1 · 集成 Preview（`2660ebd0`）

- 前置：用户确认隔离 APK 人工测试通过并批准正式包名构建；提交 `5e443511acd6156fbb2eab2caf594abaff7f834e`；`npm run verify` 243/243（新增 3 项 Mock/resolver 回归，保留原 240 项）；Doctor 19/20（唯一失败仍是 5 个补丁）；在线 Expo 兼容检查仍为 5 项不匹配（expo 58.0.19→~58.0.21、expo-dev-client 58.0.15→~58.0.17、expo-file-system 58.0.11→~58.0.13、expo-image-manipulator 58.0.15→~58.0.16、react-native 0.88.0→0.88.1），未升级依赖或锁文件。
- 隔离排除：非 native-test 的 Metro resolver 使用 `productionTransportGate` 与空入口，未打包隔离页面、合成任务与 Mock transport；混入隔离 `APP_VARIANT` 时直接拒绝配置；正式 Hermes bundle 未检出 `native-test-mock`、合成创建或模拟请求标记。
- 归档：85/85 文件、2,230,979 字节，全部匹配提交；规范化清单 SHA-256 `afd99ca0dc237b34087ea29ff0cb1b12742faef4bd54f92b0c35bc01d5529c2f`；服务端 Git SHA **NOT_VERIFIED**。
- 构建：CLI 27.1.0，preview / INTERNAL / APK，`--freeze-credentials` 使用原正式远程凭据 `FS8WUE-ZCK`；15:04:19 创建、15:14:38 完成，BUILD SUCCESSFUL in 9m 10s，无失败重建；下载 HTTP 200。
- 范围与不变量：保留 CR-HOME-NAV-01（记录/拍照/我的三个独立玻璃圆按钮与来源 Sheet）与 CR-PROFILE-01（五步、生日 native picker、BMI、活动、目标确认）；原生配置 Kotlin、逐任务同意、Key 实例、预算、`delivery_uncertain`、营养公式与 DeepSeek 协议均未改；SQLite schema 仍为 v4。
- 产物核对：APK 清单 `com.aihealth.mvp / 0.2.1 / 6`；`allowBackup=false`、无 `debuggable`、无 `sharedUserId`；1,185 条目 CRC 全通过；证书指纹与 0.1.3 / 0.2.0 一致，独立加密验证 NOT_VERIFIED；日志含 NativeConfig 与 datetimepicker 的 `compileReleaseKotlin`/`JavaWithJavac`；DEX 注册与"记录这一餐"、五步标题等 UI 字符串均存在；`EXPO_PUBLIC_INTERNAL_BUILD=false` 生效但入口隐藏效果 NOT_VERIFIED；设备运行与覆盖安装 NOT_TESTED。
- 权限面：APK 保留既有 Expo 依赖合并的 CAMERA、INTERNET、旧式读写存储、SYSTEM_ALERT_WINDOW、VIBRATE、网络状态与生物识别声明，原生配置模块未新增权限；声明不等于已授权或已调用，报告把 dev-client / 权限裁剪留到后续发布前审查，本轮不再构建。
- 人工验收 9 组：覆盖安装与数据保留、首页三按钮与来源面板、五步档案与目标、字体/窄屏/软键盘/返回手势/TalkBack/深色、D-01 配置门禁、费用安全与重复领取、真实任务授权与费用、原生模块与日期选择器运行、Activity / JS / 进程重建边界；全部 NOT_TESTED，构建成功不替代运行时通过。

### 3.5 0.2.3 · 本地 Release 与被取消的云构建

- 基线：分支 `ui/orea-redesign`，原始与构建 HEAD 均为 `5f95f994273142f5f62d3758dec9daa5968ee427`（用户正常终端提交）；开始时工作区有 `ANDROID_MANUAL_ACCEPTANCE_023.md` 文档变更，工具报 `dirty=true`，报告未把全工作区声称为与 SHA 完全一致。官方 archive inspect 的 122 个输入文件逐字节等于该 HEAD，验收文档被 ignore 排除；package/lock 未被 prebuild 改写。
- 追溯哈希：`package-lock.json` `dea6a49cf894897a26b0983587a442c3d5b8e80724201ae5e8d3bcf5386e280b`；122 文件源码快照 `source-snapshot.tar` `96ed179d0557ae57ddb57f535dab8b34886b1a2651f5f3353d8ba7f6baaf961a`；路径→哈希清单 `f0c4ae24756964380364eebe36b9fcca521f8540a2ae82fb4fd189af61a19e07`；构建前工作区 diff `d42dd267abf9b8088574a0e67040fc05ec2d4b097eeb448f10fbd8591c544a05`；54 个临时生成原生文件清单 `9728cbb338397bf051ead619a375883ad42abde28b0176d04dec3464c9a5f367`。
- 环境与流程：EAS CLI 27.3.0、Temurin 21.0.13、Android SDK `/Users/initial512/Android/sdk`、Gradle 9.4.1、build-tools 37.0.0；`preview --local` 在临时副本 prebuild 后执行 `gradlew :app:assembleRelease`，`EAS_NO_VCS` 未设置，正常读取 Git，未绕过 `.git` 权限，未新建或导出 keystore。项目遗留 `android/app/build.gradle` 仍为 0.2.1/6 且其 `debug.keystore` 证书为 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`，与正式包不同，因此未直接编译该目录；构建前后 `app/build.gradle`、`settings.gradle`、`gradle.properties`、`AndroidManifest` 的 SHA-256 一致。
- 重试：首次在原流程 R8 阶段出现 `Gradle daemon disappeared`，退出 1、无 APK；daemon 日志显示复用了上午构建的旧进程并有 512MiB Metaspace 不足告警，报告注明"不能据此完全证明根因"。随后只调整进程参数（`org.gradle.daemon=false`、workers=2、parallel=false、`-Xmx4096m`）重试一次，15:22:54.606 开始、15:25:53.472 最后写入，BUILD SUCCESSFUL in 2m 29s；未改业务源码、依赖、签名、R8 或 Gradle 配置。
- 产物与门禁：第 2 节所述 106,645,492 字节 APK；`npm run verify` 323 项（Node 313 + RN UI 10），Expo install `Dependencies are up to date`，Doctor 20/20，`npm audit --omit=dev` 13 moderate、0 high/critical，autolinking PASS，`git diff --check` PASS；APK 内无疑似 `sk-` Key、数据库、keystore、credentials 或 Git 文件，含 Hermes bundle；NativeConfig 有 `compileReleaseKotlin` 与 DEX 标识。
- 云构建：用户改为本地流程前，曾按前一指令启动 `8621ec8e-1365-4792-8072-f96f858d33d9`，收到新指令后 cancel 返回 `Build canceled`；本地交付没有采用云构建产物。覆盖安装仅具备必要条件（同包名、同证书、versionCode 7→8），SQLite / 照片 / 档案 / 目标 / SecureStore 实际保留为 **MANUAL_REQUIRED**。
- 追溯限制：源码对应关系依据输入快照、过程日志与最终 APK 哈希，不是 APK 内独立签署的源码证明；本地工具因验收文档改动报 `dirty=true`，不能把整个工作区宣称为与 SHA 完全一致。
- 证据目录：`docs/releases/local023` 保存成功/失败日志、测试、Doctor、audit、autolinking、签名与元数据、构建前完整 diff、源码快照及哈希清单，不含 keystore；该目录被 EAS docs ignore 排除，不属于生产构建输入。

### 3.6 0.2.3 · 集成发布与 Git 阻断（无构建）

- 集成报告（`INTEGRATION_RELEASE_023_REPORT.md`）：HEAD 仍为 `48c0e1394a89e2bed40d3f5b930ce894dfbb0ec7`，0.2.3 版本、UI 测试、Jest 配置与归档规则均为未提交工作区修改；曾尝试建 Round 4 提交，但环境禁止写 `.git/index`（`Operation not permitted`）。自动化 323 项通过，密钥扫描 546 个文本文件 PASS，归档扫描 656 个文本文件 PASS。
- 阻断原因一：联网 `expo install --check` 退出码 1，列出 7 项期望版本：expo 58.0.19→~58.0.22、expo-dev-client 58.0.15→~58.0.18、expo-file-system 58.0.11→~58.0.13、expo-image-manipulator 58.0.15→~58.0.16、expo-sqlite 58.0.14→~58.0.15、react-native 0.88.0→0.88.1、jest-expo 58.0.12→~58.0.13；未擅自升级。
- 阻断原因二：`npm audit` 48 项（1 low、44 moderate、3 high、0 critical），`--omit=dev` 16 项（1 low、12 moderate、3 high、0 critical）；high 涉及 `@expo/cli` / `zod` 与 `node-forge`，自动修复建议含 Expo 主版本降级，判定不能安全自动应用。
- 归档：首次 inspect 发现 EAS 以仓库根为归档根，旧 `.easignore` 把 PRD、技术设计、项目进度、`.kiro`、历史设计/构建证据带入（233 文件、7.1 MB）；修正后为 122 文件（应用 120 + 根控制文件 2）、4.1 MB，排除 `.git`、node_modules、SQLite、APK/AAB、密钥容器、截图录屏、私人健康数据与 Android 构建缓存；autolinking 发现 `@ai-health/native-config@0.1.0`。
- Git 阻断报告（`RELEASE_023_BUILD_REPORT.md`）：同 HEAD `48c0e139…`、暂存区为空；`.git` 为只读的会话策略，索引属主正确、模式 644，无显式 ACL，未再次写索引、未用 sudo/chmod/删除 index；待提交集合为 13 个文件，给出正常终端两步命令；本轮无新 Build ID、构建时间、APK 路径/哈希/签名或对应源码 SHA。
- 该报告另记录依赖修复后的残余复核：`npm audit` 46 项（1 low、45 moderate、0 high、0 critical）、`--omit=dev` 13 项 moderate、0 high/critical；glob / minimatch / deepmerge 三类根 advisory 被归为受控构建/测试工具输入，未发现可利用的 Android 运行时路径。其页首更新说明用户已提交 `5f95f99…`，云构建启动后被取消，最终改本地构建。
- 版本配置：`package.json` 为唯一版本源，`app.config.cjs` 与 `src/app/version.ts` 同源读取，Expo public config 解析为 0.2.3 / 8 / `com.aihealth.mvp`；未改 SQLite schema、SecureStore 格式、EAS 项目 ID 或签名配置。
- 测试栈体积：新增 5 个开发依赖（Jest 30、jest-expo 58、RNTL 14、test-renderer 1、Jest 类型），锁文件由 781 增至 1,371 个 package 节点（+590），未增加生产依赖；报告将其列为后续维护决策信息，未因此回退测试方案。

### 3.7 各版本门禁对照

| 门禁项 | 0.2.0 preview | native-test | 0.2.1 preview | 0.2.3 local |
|---|---|---|---|---|
| `npm run verify` | 171/171 | 220/220 | 243/243 | 323（Node 313 + UI 10） |
| Expo Doctor | 19/20 | 19/20（云端） | 19/20 | 20/20 |
| `expo install --check` | FAIL：5 项补丁 | 本地离线映射退出 0、提示不可靠 | FAIL：5 项补丁 | PASS：Dependencies are up to date |
| Expo autolinking | 未记录 | PASS | PASS（含 RNDateTimePicker） | PASS |
| `npm audit` | 未记录 | 未记录 | 未记录 | 13 moderate、0 high |
| 归档校验 | 74 文件 | 81/81、2,214,965 字节 | 85/85、2,230,979 字节 | 122 文件 |
| 签名验证 | 仅证书指纹比对 | 未做证书审计 | 仅证书指纹比对 | `apksigner` Verifies |
| 真机验收 | NOT_TESTED | NOT_TESTED | NOT_TESTED | MANUAL_REQUIRED |

表中"未记录"表示对应报告未执行或未记录该项，不代表通过；各版本测试用例数不同，数字不可横比。

## 四、演进与取代关系

| 构建 / 阶段 | 结局 | 被取代或让位于 |
|---|---|---|
| 0.2.0 preview（`c532f41c`） | FINISHED，未安装 | 仅作 0.2.0 基线；原生模块验证改由隔离 native-test 包承担，发布目标转入 0.2.1 |
| native-test 隔离包（`256fb26b`） | FINISHED，仅试编译 | 不发布、不覆盖正式包；其结论用于放行 0.2.1 正式构建 |
| 0.2.1 preview（`2660ebd0`） | FINISHED，产物审计通过 | 后续 0.2.2 / 0.2.3 以更高 versionCode 覆盖，作为历史签名与哈希基线 |
| 0.2.3 云构建（`8621ec8e`） | 已取消，无产物 | 被本机 `--local` 流程取代；`Build canceled` |
| 0.2.3 local Release | 成功，唯一 0.2.3 交付产物 | 后续同版本快照与 0.2.4+ 需以哈希区分，不能按版本号覆盖结论 |

- 云构建取消后改本地的直接依据：`LOCAL_ANDROID_BUILD_023_REPORT.md` 记录 `8621ec8e` 收到新指令后被 cancel，交付 APK 来自本机 `--local`；`RELEASE_023_BUILD_REPORT.md` 页首亦声明"最终交付改为 EAS 本地构建"。`--local` 仅把编译放到本机，仍需联网认证并临时获取既有远程签名凭证，与云端编译不同。
- 0.2.3 同名版本多快照：本册收录的 0.2.3/8 仅 `e812995a…` 一个 APK；进度文件另记同版本 Splash 包 SHA-256 `b20683324890fee20c08381d81895efb16a532e7a204db780f6270cbf041d3d8`，并明确"相同 versionName/versionCode 不能唯一确定源码或验收对象"。因此 0.2.3 的任何"验收通过"或"已修复"结论必须绑定 APK 哈希 + 输入快照 + Git/worktree + 日志，不得按版本号平移。
- 0.2.0/5 亦有两个快照（正式包与隔离包），区分键是包名与 Build ID，不是版本号。
- 0.2.2/7 桌面基线未被本册任何构建取代，只用于证明 0.2.3 的 versionCode 递增与证书一致；其哈希来自对既有文件的复核，不是本轮构建产物。
- native-test 的命名容易与正式 0.2.0 混淆：两者 versionName/versionCode 相同，正式包名 `com.aihealth.mvp`，测试包名 `com.aihealth.mvp.nativeconfigtest`，且测试包永不发布、不覆盖正式包。
- 本册第三节已记录的过程与证据不再在第四节重复；第四节只描述先后与取代，不重述构建参数。

## 五、遗留风险与未验证

1. **签名一致性**：0.2.0、0.2.1、0.2.3 的证书指纹均为 `f14d413f…6e83769e`，一致；但这是指纹比对，0.2.0 明确"未独立执行 APK v2 加密签名验证"，0.2.1 标 `NOT_VERIFIED`，只有 0.2.3 由 `apksigner` 返回 `Verifies`（1 signer、v2、RSA 2048）。native-test 包使用新建测试凭据，不能用于正式覆盖判断。
2. **覆盖安装与数据保留**：0.2.0→0.1.3、0.2.1、0.2.3→0.2.2 均未在设备执行；报告只确认包名相同、versionCode 递增、证书兼容。SQLite、照片、健康档案、确认目标与 SecureStore 的实际保留一律 `MANUAL_REQUIRED` / NOT_TESTED。若设备上是不同签名或更高 versionCode 的其他版本，不能仅凭本册保证覆盖。
3. **真机验收**：0.2.0 的 17 项、0.2.1 的 9 组清单全为 NOT_TESTED；0.2.3 仅"具备覆盖升级必要条件"，相机/相册权限、系统返回手势、字体 1×/1.3×/2×、TalkBack、深色/减少透明度、低内存与进程重启边界均未验证。编译成功、DEX 注册证据、Hermes 字符串存在均不替代运行时验收。
4. **原生模块运行**：NativeConfig 的 Kotlin 代码在 0.2.0/0.2.1/0.2.3 已编译并打包，但 Expo 监听器注册时机、OEM 生命周期回调顺序、Activity/JS/进程重建边界、桥接调用与界面显示未实测；正式包 `EXPO_PUBLIC_INTERNAL_BUILD=false` 的入口隐藏与执行保护为 NOT_VERIFIED。
5. **Git 与提交**：`RELEASE_023_BUILD_REPORT.md` 的 `BLOCKED_GIT_COMMIT` 源于会话对 `.git` 只读，不是磁盘权限损坏；当时未建提交、未推送。后续由用户正常终端提交 `5f95f99…`，但该报告的质量结果（46 项告警、0 high）自述为依赖修复后的复核，不能反推为阻塞时点的门禁 PASS。
6. **归档排除规则**：必须使用 `EAS_NO_VCS=1` + 白名单导出/`.easignore`，否则 `.git` 证据对象（0.2.0 的 376 个文件）、PRD/设计/进度/`.kiro`/历史证据（0.2.3 首次 233 文件）会被带入。默认密钥扫描脚本会跳过名为 `android` 的目录，故 0.2.0 对 Kotlin/Gradle/Manifest 做了显式补充扫描；`docs/releases/local023` 与 `docs/integration-021` 等交付证据被 EAS ignore 排除，不属于生产构建输入。归档哈希是"路径 + 文件 SHA 清单"的哈希，不是云端压缩包字节哈希。
7. **依赖门禁漂移**：0.2.1（10-31）为 5 项 Expo 补丁不匹配，0.2.3（11-03）增至 7 项（新增 expo-sqlite、jest-expo，且 expo 期望由 ~58.0.21 变为 ~58.0.22）；全程选择不升级、不 `audit fix`、不做主版本降级，风险被保留而非消除。high advisory 在 0.2.3 本地构建报告中记为 0（13 moderate），但未附独立审计原始文件。
8. **产物留存与取证**：0.2.0/0.2.1/native-test 的 APK、日志、DEX 审计文件均未提交 Git、未再上传；0.2.3 证据目录不包含 keystore。证据留存位置不等于已脱敏，旧报告仍含个人路径、设备日志与可能的健康数据。
9. **重试因果未证实**：0.2.3 首次失败为 `Gradle daemon disappeared`，daemon 日志的 512MiB Metaspace 告警只是相关证据，报告明确"不能据此完全证明根因"；只做一次隔离重试，未形成可复现结论。
10. **测试计数不可横比**：171/171（0.2.0）→217/217（原生配置）→220/220（native-test）→243/243（0.2.1）→323（0.2.3）均因新增用例而增长，不能把数字变化读成同一基线的回归率或质量趋势。
11. **体积与时间口径**：0.2.x APK 由 84,106,906 字节增至 106,645,492 字节，报告未给出增量归因，不能据此断言具体依赖或资源导致增长；0.2.3 构建时间取日志首末写入，明确不把归一化 APK ZIP 时间当作构建时间。

| 构建 | 清单 / 说明规模 | 记录状态 | 关键未验证项 |
|---|---|---|---|
| 0.2.0 preview | 17 项 | 全部 NOT_TESTED | 覆盖安装数据保留、F-01、字体与读屏、内部入口隐藏 |
| native-test | 7 步人工说明 | 未安装、NOT_TESTED | 原生加载、OEM 回调顺序、跨 runtime 计数 |
| 0.2.1 preview | 9 组 | 全部 NOT_TESTED | 覆盖安装、包名/版本/签名核对、费用门禁、原生桥接 |
| 0.2.3 local | `ANDROID_MANUAL_ACCEPTANCE_023.md` | MANUAL_REQUIRED | 0.2.2→0.2.3 数据与 SecureStore、权限、字体、Orea 动画 |
| 0.2.3 云构建 | 无 | 已取消，无验收对象 | — |

## 六、口径不一致

以下仅列原文确有冲突处，均保留双方原话。

1. **0.2.3 云构建是否曾启动**（原报告口径不一致）。`INTEGRATION_RELEASE_023_REPORT.md`：「本轮没有启动 EAS Build，也没有 APK、Build ID、签名或升级安装结果。」其状态表亦写「EAS Build ID｜未生成」。`LOCAL_ANDROID_BUILD_023_REPORT.md`：「在用户改为本地流程之前，曾按前一指令启动云构建 `8621ec8e-1365-4792-8072-f96f858d33d9`；收到新指令后官方 cancel 返回 `Build canceled`。」`RELEASE_023_BUILD_REPORT.md` 页首：「依原指令启动的云构建 `8621ec8e-1365-4792-8072-f96f858d33d9` 已按后续指令取消。」三份报告日期同为 2026-11-03、版本同为 0.2.3，但未标注各自轮次时点，故"未启动"与"已启动并取消"直接冲突。
2. **同日 0.2.3 的 npm high 告警数量**（原报告口径不一致）。`INTEGRATION_RELEASE_023_REPORT.md`：「完整 `npm audit`：48 项告警，1 low、44 moderate、3 high、0 critical。」`RELEASE_023_BUILD_REPORT.md`：「本轮联网 npm audit 完整结果：46 项（1 low、45 moderate、0 high、0 critical）；omit=dev：13 项 moderate，0 high/critical。」后者自述为依赖修复后的"残余依赖风险复核"，但两份报告都未标注扫描先后与依赖快照差异，读作同一时点即为矛盾。
3. **0.2.3 是否已达可交付状态**（原报告口径不一致）。`INTEGRATION_RELEASE_023_REPORT.md`：「尚未达到发放新版 APK 的人工内测条件：APK 尚未构建，且 Expo 兼容与 high advisory 门禁未通过。」`LOCAL_ANDROID_BUILD_023_REPORT.md`：「本地构建成功，APK 校验通过，具备相对指定桌面 0.2.2 APK 覆盖升级的必要条件；等待人工安装验收。」前者断言无 APK、不可发放，后者已交付 APK 并只差人工验收；结合 `项目进度与交接.md`「会话中用户明确回复"验收通过"」及其限定「没有逐项设备/系统/场景表」，三处对"是否就绪/是否已验收"的表述需按轮次与哈希重新对齐。
4. **当前版本记载**（权威文件口径不一致，非本册 7 份报告）。`../../项目进度与交接.md`：「package.json 为唯一源：0.2.9 / versionCode 14」。`../../README.md`：「当前源码版本 **0.2.3 / versionCode 8**」。两份文件都被声明为权威，实际相差 6 个版本；本册不据此推断任何构建结论。

---

本册只合并既有报告，不替代原报告、`../../项目进度与交接.md` 或 `../../README.md`；任何对外发布结论应以最新权威进度文件与对应 APK 哈希的实测记录为准。
