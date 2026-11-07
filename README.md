# 轻食记｜AI 健康管理 App

面向希望记录日常饮食、了解参考营养摄入的 Android 用户。通过拍照或相册记录餐食，使用用户自己的 DeepSeek API Key（BYOK）获取食物与营养估算，在本机保存餐食、照片、健康档案和已确认目标。AI 结果是参考估算，不是实测摄入或医疗诊断。

当前产品基线为 **0.3.2 / versionCode 18**，Android 包名 `com.aihealth.mvp`，目标 ABI `arm64-v8a`。版本来源是 [package.json](health-ai-app/package.json)；APK 哈希、签名和已知产品范围见 [PRODUCT_BASELINE.md](docs/reports/PRODUCT_BASELINE.md)。项目当前状态以唯一权威进度文件 [项目进度与交接.md](项目进度与交接.md) 为准。

## 已实现的核心功能

- 首页按统计日读取本地餐食、估算摘要和已确认目标；周日期与日历入口可查看历史日。
- 饮食记录按日期、餐次展示，提供待处理状态、详情、删除、重新识别及相册补记日期/餐次；本地统计日以 04:00 为边界。
- 相机与相册选择、预览取消、照片压缩与本地持久化；无 Key 或无逐任务授权时可先保存在本机。
- 五步健康档案、BMI、离线营养目标预览，以及单独确认后启用；修改档案不自动替换已确认目标。
- Key 安全保存、测试、替换、删除、错误/暂停提示；测试 Key 与恢复旧授权任务分别告知和确认。
- 持久任务队列、请求额度与 attempt 记录；未知送达状态阻止自动重发。
- Orea 浅色圆润 UI、Android NativeConfig 配置快照和字体安全门禁。

**尚未完成：** 运动页目前为“暂未接入”空状态；完整食品营养数据库、真实体重历史/趋势、日报、系统提醒、完整备份/恢复及完整数据管理流程仍未交付。开发态体重预览使用明确标注的合成数据，不能当作用户真实体重功能。旧 feature flag 或旧设计画面不能证明功能已经完成。

0.3.2 的总体验收由用户确认通过；没有逐项设备报告时，不把未列出的具体场景推定为 PASS。自动化结果与真机验收范围分开记录在进度文件中。

## 技术架构

| 层次 | 当前实现 |
|---|---|
| 客户端 | Expo SDK 58，React Native 0.88.1，React 19.3.0，TypeScript 6 |
| 数据与照片 | expo-sqlite；`health_data.sqlite`，连续迁移 v1–v9；Repository 封装 SQL；餐食照片保存在应用本地文件目录 |
| AI | DeepSeek 视觉请求与结构化结果校验；食物热量/宏量为模型估算，历史缺少营养字段时不补造数字；没有完整本地食品库 |
| Key | expo-secure-store；Key 实例用于绑定授权。Key 不写入业务 SQLite、日志或发布证据 |
| 费用授权 | 每个任务持久授权、Key 实例匹配、剩余额度和请求 attempt；本地确定未发送用 not_sent，网络送达不明用 delivery_uncertain |
| Android | Expo local module `modules/native-config` 的 Kotlin 快照，配合应用层配置门禁；原生缺失时自动恢复安全拒绝 |
| UI | Orea 组件与 token；`src/ui/oura` 是保留的历史目录名，`src/ui/moonlight` 仍有运行时消费者，并非可批量删除的旧 UI |
| 测试 | Node test + 临时 Node SQLite + Mock 网络；Jest / jest-expo / RNTL 组件交互测试 |

业务层与依赖注入位于 application/bootstrap，纯规则位于 domain，平台实现位于 infrastructure，界面位于 features。当前架构与安全审计见 [代码审查与审计合并册](docs/reports/code-review-and-audit.md)；营养目标依据与适用边界见 [nutrition-method.md](health-ai-app/docs/nutrition-method.md)。

## 项目结构

```text
./
├── README.md                  开发入口
├── 项目进度与交接.md        唯一当前进度与验收状态
├── docs/
│   ├── DESIGN.md              当前 Orea 约束；旧月白规范标为历史
│   ├── design/                设计索引与历史方案，非全部已实现
│   └── reports/               历史报告合并册（过程记录已归档）
└── health-ai-app/
    ├── App.tsx                页面组合、导航与应用生命周期
    ├── app.config.cjs / app.json / eas.json
    ├── src/{app,application,bootstrap,config,domain,features,infrastructure,ui}/
    ├── modules/native-config/ Android Kotlin 与 Expo module config
    ├── assets/brand/          生产品牌图片及启动配置
    ├── plugins/               Android 启动主题配置插件
    ├── __tests__/             逻辑、SQLite 与组件测试
    ├── scripts/               密钥扫描与历史源码导出工具
    ├── docs/                  方法说明、历史设计与发布证据
    └── artifacts/             本地 APK（忽略提交，保留基线）
```

现存 App 根级 `android/` 是被忽略的本地生成工程，可能仍含旧版本配置，不是正式 Release 的版本权威来源。不要按其目录存在就直接发布 `assembleRelease`，也不要无检查执行 clean/prebuild 覆盖其中手工配置。

## 环境要求

- Node 符合 `^22.13.0 || ^24.3.0`；本轮验证使用 Node 24.22.1、npm 11.19.1。锁文件使用 npm lockfile v3。
- Mac 本地 Android 构建已验证 JDK 21、Gradle Wrapper 9.4.1、Android SDK platform/build-tools 37（targetSdk 36）、NDK 27.1.12297006。Gradle/CMake/Kotlin 的具体版本由 Expo/RN 与生成工程约束确定。
- 访问 npm、Expo 服务与 Android 依赖仓库的网络。EAS 本地构建仍需认证并获取既有签名凭证，不意味着完全离线。
- 开发相机、SecureStore、SQLite 和 NativeConfig 需兼容的原生客户端；Expo Go 不能代替这些原生能力或 Release Splash 的验证。

## 本地运行

在仓库根目录：

```sh
cd health-ai-app
npm ci
npm run verify
npm run start
```

`npm run start` 执行 `expo start --dev-client`，需已有匹配当前原生依赖的 development client。`npm run android` 执行 `expo run:android`，仅在核对本地原生目录后用于开发编译。原有 `build:apk:android` / `build:dev:android` scripts 调用的是 EAS 云构建，**不是下面的本地构建流程**。

## 测试与验证

```sh
npm run typecheck
npm run lint
npm test
npm run test:ui
npm run scan:secrets
npm run verify
npx expo install --check
npx expo-doctor
npx expo-modules-autolinking resolve --platform android --json
npx expo-modules-autolinking verify --platform android --verbose
```

当前 `npm run verify` 的测试数量与检查结果见 [项目进度与交接.md](项目进度与交接.md)；历史测试数字仅代表对应时点。Node 测试使用临时 SQLite/合成餐食与 Mock fetch；RNTL 验证组件与事件，不等于 Android 系统权限、实际相机、字体缩放或真机验收。

## Android APK：已验证的本地 EAS 流程

先固定源码提交，确认无意外工作区差异；有未提交改动时保存完整 diff、实际构建输入快照与哈希，不能把 APK 冒称为仅对应 HEAD。版本只改 package.json 的 version/androidVersionCode，并运行一致性测试；发布新版本通常应增加 versionCode。本仓库留有多个历史 0.2.3/8 内测快照，必须同时核对 APK 哈希；当前基线是 0.3.2/18。

完成上述全部门禁及生产 audit 检查，再预览实际归档：

```sh
npx --yes eas-cli@27.3.0 build:inspect --platform android --stage archive --profile preview --output /tmp/health-apk-archive
```

确认源文件、资源、插件、package/lock 和 NativeConfig Kotlin/Gradle/module config 完整，并排除 Git 元数据、Key、用户数据和原生缓存。有效 `.easignore` 位于仓库根目录。

在 Mac 配好 JDK/SDK并登录自己的 EAS 账号后，使用独立文件名：

```sh
export JAVA_HOME="$(/usr/libexec/java_home -v 21)"
export ANDROID_HOME="$HOME/Android/sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
mkdir -p artifacts
release_apk="./artifacts/health-0.3.2-internal-local-$(date +%Y%m%d-%H%M%S).apk"
CI=1 APP_VARIANT=preview EXPO_PUBLIC_INTERNAL_BUILD=false \
GRADLE_OPTS='-Dorg.gradle.daemon=false -Dorg.gradle.workers.max=2 -Dorg.gradle.parallel=false -Dorg.gradle.jvmargs=-Xmx4096m' \
npx --yes eas-cli@27.3.0 build --profile preview --platform android --local --non-interactive \
  --output "$release_apk"
```

本流程在本机临时副本生成原生工程并调用 `:app:assembleRelease`；`--local` 与 EAS 云端执行不同。现有正式签名由 EAS 临时提供，不能擅自生成新密钥替代；项目自带 debug.keystore 不能推断为正式签名。用 SDK 的 `apksigner verify --print-certs` 和 `apkanalyzer apk summary` 检查实际包名、版本、证书及哈希，不能凭文件名判断。

覆盖升级需包名一致、证书兼容、versionCode 合适；保留旧 APK，先备份并由用户人工确认数据/SecureStore 保留，不自动卸载或清除数据。构建成功不等于装机验收。Key、keystore、凭证、真实数据与日志不得提交；完整发布证据保留在本地受控目录，勿未经脱敏公开。

## 隐私与费用边界

餐食、档案、目标、任务与照片以本地为主保存；SQLite/照片不能被描述成已加密数据库。用户明确授权识别时，照片及必要请求内容会发送到 DeepSeek，BYOK 不代表没有第三方数据传输或没有费用。Key 测试也可能产生一次明确告知的费用。

旧任务缺授权、Key 实例不匹配、额度耗尽或原生配置不可信时不得自动付费恢复；delivery_uncertain 不自动重发。Key 测试成功不会替用户默默恢复旧任务，需要独立确认。调试记录、媒体与证据可能包含隐私，文件忽略规则和密钥扫描不能取代人工检查。

## 开发进度与已知限制

[项目进度与交接.md](项目进度与交接.md) 是唯一当前状态；[设计入口](docs/design/README.md) 区分 Orea 与历史原型；[清理记录](docs/reports/stage-and-ui-changes.md) 列出未批准删除的证据。

0.3.2 是内部 preview 基线。用户已确认该版本总体验收通过，但没有逐项报告支持的具体场景仍不标记 PASS。运动记录、体重历史与趋势、完整营养数据库、独立每日总结和完整备份/恢复尚未实现；已知技术债与正式发布限制见 [PRODUCT_BASELINE.md](docs/reports/PRODUCT_BASELINE.md)。
