# Android 0.2.1（6）集成 Preview 构建报告

2026-10-31。用户确认原生隔离 APK 人工测试通过并批准正式包名 Preview 构建。**BUILD SUCCESS：本次唯一 EAS Preview 构建 FINISHED，APK 产物审计通过。** 构建前 BUILD READY；正式集成包的实际设备行为待用户本人验收。

## 构建前门禁

- 分支 round4/wave1，完整源码 SHA：`5e443511acd6156fbb2eab2caf594abaff7f834e`；明确路径本地提交，无远程推送、历史改写或用户资料操作。
- 正式包名 `com.aihealth.mvp`，版本 `0.2.1`、Android versionCode `6`；SQLite schema 保持 v4，二者无关联。
- 保留 CR-HOME-NAV-01：记录 / 拍照 / 我的三个独立玻璃圆按钮、来源 Sheet。保留 CR-PROFILE-01 五步、生日 native picker、BMI、活动和原有明确目标确认。
- 原生配置 Kotlin 源码未改动，逐任务同意、Key 实例、预算、delivery_uncertain、营养公式和 DeepSeek 请求协议未改动。原生配置模块及 RNDateTimePickerPackage 自动链接均 PASS。
- 非 native-test 的 Metro resolver 使用 productionTransportGate 和空入口，未打包隔离测试页面 / 合成任务及 Mock transport。生产出口只接受真实原生包身份 com.aihealth.mvp，未知 / 测试身份拒绝；不会仅凭环境变量准许请求。用户任务授权及配置许可仍由原有队列规则检查。
- preview 固定 APP_VARIANT=preview、EXPO_PUBLIC_INTERNAL_BUILD=false；混入隔离 APP_VARIANT 时直接拒绝配置。新增三个纯 Mock / resolver 回归，原 240 项保留。
- `npm run verify`：**243/243 PASS**，0 fail / skipped / TODO，TypeScript / ESLint / 密钥扫描通过；`git diff --check` 通过。
- 官方在线 Expo install 检查：仍为已知五个补丁不匹配。Doctor 最终 **19/20**，唯一失败为同一组补丁，未升级或忽略检查。修正仓库 / 工程 ignore 对全部 android 子目录的广泛排除，仅排除生成工程；模块打包已由真实归档证明。

| 依赖 | 当前 | 官方建议 |
|---|---|---|
| expo | 58.0.19 | ~58.0.21 |
| expo-dev-client | 58.0.15 | ~58.0.17 |
| expo-file-system | 58.0.11 | ~58.0.13 |
| expo-image-manipulator | 58.0.15 | ~58.0.16 |
| react-native | 0.88.0 | 0.88.1 |

## 归档安全与可追踪性

从该提交白名单导出到独立临时目录，不克隆或复制 .git。`scripts/export-preview-source.py` 可复现此导出。EAS_NO_VCS=1 的 build:inspect archive 实际输出 **85/85 文件**，合计 **2,230,979 字节**；全部逐项匹配该 SHA。排除报告、证据、测试夹具、环境 / 签名文件、用户媒体 / DB、备份和 node_modules；仅一个媒体为批准的月白背景。Kotlin / Gradle / 模块 Manifest 均存在。

规范清单 SHA-256：`afd99ca0dc237b34087ea29ff0cb1b12742faef4bd54f92b0c35bc01d5529c2f`（路径及文件 SHA 清单，不是云端压缩包字节哈希）。正式 Hermes bundle 导出成功，未检出 native-test-mock、合成任务 Mock、创建合成、模拟请求标记；仅保留不可达的空入口函数名，不包含测试 UI 实现。

Metro 使用 [Expo 官方自定义 resolver 机制](https://docs.expo.dev/guides/customizing-metro/)。无 Git 模式的 EAS 服务端 SHA 不视为独立证明，标为 NOT_VERIFIED；源码关系依赖本地提交、实际归档校验及构建消息。审计及真实验证输出位于 docs/integration-021/。

## 云端构建 / 产物

Build ID：`2660ebd0-28ee-4c6d-8190-08e82fa593b9`；[EAS 构建页](https://expo.dev/accounts/initial512s-team/projects/app/builds/2660ebd0-28ee-4c6d-8190-08e82fa593b9)。

EAS CLI 27.1.0，正式 preview / INTERNAL / APK；使用 `--freeze-credentials`、原正式远程凭据 FS8WUE-ZCK。EAS 确认环境无其他 Plain text / Sensitive 变量，载入 APP_VARIANT=preview 和 EXPO_PUBLIC_INTERNAL_BUILD=false。只提交本次一次云构建。上传后再预览归档，85/85 文件未变化。

云端 Doctor 同为 19/20，仅已知五项补丁。**EAS FINISHED**；创建时间 2026-10-31 15:04:19、完成时间 15:14:38（北京时间）。`:app:assembleRelease` 完成，**BUILD SUCCESSFUL in 9m 10s**。一次构建成功，无失败重建。

[APK 下载](https://expo.dev/artifacts/eas/wTrMJf5vRPYoVCyZfUJ5HPycDUO9pdPoxi1j23bNdIk.apk)，实际下载 **HTTP 200**。本地交付：`AI健康管理-0.2.1-preview-2660ebd0.apk`，**84,904,098 字节**。

**APK SHA-256：`125fc60fe5768c1985d7701a62dac94c718e7f856301dd4e6ea77c08e900833c`**。

| 最终产物核对 | 结果 |
|---|---|
| 实际二进制 AndroidManifest | PASS：com.aihealth.mvp / versionName 0.2.1 / versionCode 6 |
| 备份 / 调试标记 | PASS：allowBackup=false；未设置 debuggable；未配置 sharedUserId |
| APK ZIP 完整性 | PASS：所有 1,185 条目 CRC 校验无错 |
| 正式签名证书 | PASS：APK v2 证书 SHA-256 为 f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e，与既有 0.1.3 / 0.2.0 报告指纹一致；独立加密签名验证 NOT_VERIFIED，覆盖安装仍待实测 |
| 本地 Kotlin 模块编译 | PASS：日志含 ai-health-native-config:compileReleaseKotlin，完整 release 成功；只有既有 Constants 弃用警告 |
| 日期选择器编译 | PASS：日志含 react-native-community_datetimepicker:compileReleaseKotlin / compileReleaseJavaWithJavac，完整 release 成功 |
| NativeConfig 进入 APK | PASS：R8 后 Lcx1; 包含 NativeConfig / getSnapshot / applicationId；注册表 Ldk0; 同时引用该模块类和 NativeConfigPackage |
| 日期选择器进入 APK | PASS：DEX 包含 DatePickerModule 等实际类；Llb2;.getModule 引用日期选择器类，证实 native 注册 / 分发实现存在 |
| 最新 UI 进入 APK | PASS：实际 Hermes bundle 含来源面板“记录这一餐”及五步标题；源文件关系以 85/85 归档校验为准；此项不等于视觉验收 |
| 隔离 Mock 排除 | PASS：归档无隔离页面 / transport 实现；实际 APK Hermes 无 native-test-mock，DEX 也无此标记 |
| 内部危险功能关闭 | PASS（配置 / 自动化）：preview false、原执行保护测试通过；APK 中实际入口隐藏 / 执行效果 NOT_VERIFIED，需设备复核 |
| EAS 服务端 Git SHA | NOT_VERIFIED：无 VCS 模式，服务端字段为空；构建 message 和归档逐文件校验关联完整本地 SHA |
| 设备运行 / 覆盖安装 | NOT_TESTED：本轮未操作手机 |

APK 保留既有 Expo 依赖合并的 CAMERA、INTERNET、旧式读写存储、SYSTEM_ALERT_WINDOW、VIBRATE、网络状态及生物识别权限声明；完整列表见 apk-audit.json。原生配置模块没有新增权限。声明权限不等于已经获得权限或发生调用，本轮没有请求设备授权。后续发布前可另行审查既有 dev-client / 权限裁剪，不在本轮额外更改依赖或再构建。

原始压缩日志与解码文本、APK / DEX / 证书 / bundle 审计、最终元数据及完整测试输出位于 docs/integration-021/。R8 移除原始类名是正常优化，以定义和注册引用审计，不根据原始名称缺失误判失败。未安装、未连接手机、未调用真实 DeepSeek。


## 人工验收清单（本次正式 APK 全部 NOT_TESTED）

由用户本人安装与操作；构建成功不等于下列运行时行为已通过。沿用用户已通过的隔离原生模块验收，但正式集成后仍复核桥接与生命周期。

1. 覆盖安装：用户已有 0.1.3 / 0.2.0 的餐食、照片、档案、确认目标、Key 保留；不卸载、不清数据。安装前同包名 / 版本 / 签名核对以本报告产物审计为准。
2. 首页 CR-HOME-NAV-01：恰好记录 / 拍照 / 我的三个独立圆按钮；右上无我的、无横向玻璃条；来源面板取消 / 遮罩 / Android 返回仅关闭；拍照 / 相册复用预览。无 Key 仅保存不联网，导入时间规则不变。
3. 档案 CR-PROFILE-01：五步跳转、后退 / 预填；原年龄不补造生日；系统年/月/日选择、闰年、未来日期、键盘替代；不适用或缺参只保存档案、不生成目标。BMI 不等于体脂率，特殊情况不生成结论。
4. 旧确认目标在修改档案 / 取消预览后不被覆盖，新目标仅明确确认生效；目标计算不因运动次数重复叠加热量。
5. 1× / 1.3× / 2×、窄屏 / 平板、软键盘、安全区；所有输入 / 主按钮可见；返回键和 Android 16 手势正确；TalkBack 焦点、标签、步骤 / 错误播报、深色及减少透明 / 动态效果。
6. D-01：首页反复调整字体并恢复，无本机读取失败假状态、Key 未知不显示未设置；配置变化事件只刷新本机 UI，不触发新请求；下一次字体不变的正常恢复可处理合格任务。
7. 费用安全：未授权 / 旧任务 unknown、未验证 Key、暂停、预算耗尽、Key 不匹配、delivery_uncertain 均不自动发送。已明确授权且全部门禁满足的任务正常恢复；连续网络 / 前台事件无重复领取。
8. 安装后的生命周期恢复可能处理此前已明确授权且仍有预算的真实任务。涉及真实请求 / Key 测试或替换，须用户另行明确同意相关费用；无授权不为测试触发请求。删除只使用隔离合成记录并获授权，不删除真实健康资料。
9. 原生模块 / 日期选择器实际加载、OEM 回调顺序、运行中 Activity 重建 / JS 重建 / 进程重启边界；编译 / DEX 注册证据不代替此项真机验收。

本轮没有自动安装、手机连接、清除资料、改变系统设置或发起真实 DeepSeek。正式包具有真实联网识别能力，但受现有逐任务授权和门禁约束，不能按隔离测试包的 Mock 用法验收。
