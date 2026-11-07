# APK-1 Master ARM64 内部验收包构建报告

## 构建结论

基于本地 master `3ab94731c1d92d35360badae5cf4b63619b19566` 使用 Mac Gradle Wrapper 构建成功。输出为 Android release variant APK，原生库仅包含 `arm64-v8a`。

| 项目 | 结果 |
| --- | --- |
| APK 文件 | `/private/tmp/apk-1-master-3ab94731-arm64-internal.apk` |
| Gradle 原始输出 | `android/app/build/outputs/apk/release/app-release.apk` |
| EAS Build ID | 无，本轮为本地 Gradle 构建 |
| applicationId | `com.aihealth.mvp` |
| versionName | `0.3.1` |
| versionCode | `17` |
| ABI | 仅 `arm64-v8a`，共 21 个 `.so` |
| 文件大小 | 35,383,452 bytes，33.74 MiB |
| SHA-256 | `adf2d599d08e68f1bce3344d7565345cc2b3baa7a661554a7442204c94ba7a6c` |
| 签名 | APK Signature Scheme v2 验证通过 |
| 证书 SHA-256 | `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c` |

## Git 与构建输入

- 分支为 `master`，HEAD 为 `3ab94731c1d92d35360badae5cf4b63619b19566`。
- `npm run verify` 在构建前通过。TypeScript 通过，Node 测试 528 项通过，Jest 31 个 suite 和 289 项测试通过，AST 架构检查通过，密钥扫描通过，生产 Metro Bundle 检查通过。
- ESLint 有 0 个 error 和 1 个既有 warning，位于 `__tests__/ui/records-injection.test.tsx:2:23`，提示 `screen` 未使用。
- `git diff --check` 通过。构建前没有源码或暂存区修改。
- `node_modules` 软链接仍指向 `/Users/initial512/Desktop/AI健康APP/health-ai-app/node_modules`。
- 原主 Worktree 未修改。原有未跟踪报告和 `moonlight-background.png` 删除状态保持原样。

## 构建配置

`eas.json` 的 `preview` profile 仍设置为 internal distribution 和 APK，`APP_VARIANT=preview` 且 `EXPO_PUBLIC_INTERNAL_BUILD=false`。EAS 项目 ID 为 `b471d863-d2f8-4935-a344-57b99d0b343c`。本轮没有改动 `eas.json`、应用 ID、版本号或 production 签名配置。

`plugins/withAndroidBuildSize.cjs` 已有 preview 专用 ABI 规则。本地 prebuild 使用 preview 环境生成 Android 项目，生成的 `android/gradle.properties` 中 `reactNativeArchitectures=arm64-v8a`。Gradle 日志中的 CMake 任务也只针对 `[arm64-v8a]`。

执行命令如下。

```sh
EAS_BUILD_PROFILE=preview APP_VARIANT=preview EXPO_PUBLIC_INTERNAL_BUILD=false \
  node_modules/.bin/expo prebuild --platform android --no-install

EAS_BUILD_PROFILE=preview APP_VARIANT=preview EXPO_PUBLIC_INTERNAL_BUILD=false \
  ./gradlew :app:assembleRelease --no-daemon
```

Gradle 9.4.1 在 1 分 14 秒内构建成功，714 个任务中 682 个执行，32 个为 up-to-date。日志包含现有 Android Gradle、Kotlin 和 Expo API 弃用提示，没有阻止构建的错误。

## APK 静态验收

- `apkanalyzer` 成功读取 APK，清单中的 applicationId、versionName 和 versionCode 与预期一致。
- `unzip -t` 检查通过，`apksigner verify` 通过。
- APK 内 21 个共享库全部位于 `lib/arm64-v8a/`，未发现 `x86`、`x86_64` 或 `armeabi-v7a`。
- 实际 APK Bundle source map 含 991 个来源。内部诊断页、原生测试页和照片原型页分别解析为 `internalDisabled.tsx`、`nativeTestDisabled.tsx` 和 `photoTempDisabled.tsx`。没有 `__tests__` 来源或诊断测试文案标记。
- 密钥扫描覆盖项目文件及从 APK 提取的 Bundle，共扫描 402 个文件，未发现疑似真实 DeepSeek Key。

## 签名与安装边界

本地 `release` variant 依据当前生成的 `android/app/build.gradle` 使用 `signingConfigs.debug`，APK 证书主体为 `CN=Android Debug`。本地 APK 证书指纹与 keystore 指纹一致。

本机连通的 Redmi K60（型号 `23013RK75C`，Android 15 / API 35）原先已安装 `com.aihealth.mvp` 0.3.1/17。读取其安装 APK 后，证书 SHA-256 与本次 APK 均为 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`。

已使用 `adb install -r` 更新安装并返回 `Success`。安装后再次读取设备 APK，`apkanalyzer` 确认包名、版本和证书指纹正确。系统保留了原 `firstInstallTime`（2026-11-07 15:00:52）和数据目录 `/data/user/0/com.aihealth.mvp`。没有卸载应用或清理数据。

历史留存的 0.2.3/8 APK 证书 SHA-256 为 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`，与本次 debug 证书不同，但它不是这台手机当时安装的 APK。本次覆盖更新安全性由实际设备已安装包的证书匹配确认。没有启动应用或执行 UI 测试。

## 工作区变更说明

本轮没有修改任何跟踪的业务代码或构建配置。Expo prebuild 在该项目中清理并重新生成 Git 忽略的 `android/` 目录，旧目录中残留的 `com.aihealth.mvp.dev`、0.2.1/18 APK 输出随旧生成目录移除。新目录按当前 preview 环境生成并成功构建。该旧输出不是本次交付物。

首次检查 EAS CLI 时 npm registry DNS 返回 `ENOTFOUND`。收到本地构建方式更正后立即停止临时 EAS CLI 获取流程，没有安装 EAS CLI，也没有执行远程 `eas build`。本地构建报告不含 EAS Build ID。

本报告保持未跟踪，没有创建提交或推送远程。APK 拷贝位于 `/private/tmp/apk-1-master-3ab94731-arm64-internal.apk`。


## 0.3.2 版本与签名后续

- `~/.codex-bot-runs/release/031/轻食记-0.3.1-vc17-release.apk` 与本报告中的 APK 是不同产物。该历史 release APK 使用证书 SHA-256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`。本报告产物使用 Android Debug 证书 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`。
- 连接的 Redmi K60 当前安装的是 0.3.1/17、`fac61745...` 签名的包，数据目录仍为 `/data/user/0/com.aihealth.mvp`。它不能直接更新为 `f14d413f...` 签名的包。
- 源码版本已改为 `0.3.2`，Android `versionCode` 改为 `18`，`package-lock.json` 和版本一致性测试同步更新。Expo 动态配置解析结果为 `com.aihealth.mvp`、0.3.2/18。
- 修改后 `npm run verify` 通过。Node 测试 528 项通过，Jest 31 个 suite / 289 项通过，TypeScript、架构检查、密钥扫描和生产 Bundle 检查均通过。ESLint 有 0 个错误和 1 个既有 warning。
- 用户随后明确授权使用历史 EAS 本地构建流程获取凭据。本次执行 `eas build --profile preview --platform android --local`；EAS 从 Expo 凭据服务读取远程 Android keystore，并在本机运行 Gradle。未使用 EAS 云构建器。
- 0.3.2/18 APK 已生成：`/private/tmp/apk-032-master-f14d.apk`。`apkanalyzer` 读取到 `com.aihealth.mvp`、0.3.2/18；APK v2 签名校验通过，证书 SHA-256 为 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`，与历史 0.3.1/17 release APK 的证书相同。APK 仅含 `arm64-v8a`，ZIP 完整性检查通过，大小 35,382,976 bytes，SHA-256 为 `35848c03fc11f925f5b6fad4c0d9f3926a02531c33f0349ef87315bae083bdcb`。
- 从 APK 提取的 Hermes Bundle 中未找到内部诊断页、原生测试页、照片原型页的独有 UI 文案；密钥扫描覆盖源码和提取 Bundle 共 403 个文件，未发现疑似真实 DeepSeek Key。`git diff --check` 通过。该本地构建没有 EAS 云端 Build ID。
- 本次没有安装 APK。此前读取到 Redmi K60 已安装版本仍由 `fac61745...` Android Debug 证书签名，不能直接覆盖为 `f14d413f...`。卸载再安装可能丢失应用本地数据，因此未卸载、未清数据，也未尝试强行覆盖。当前 ADB 服务启动失败，显示 USB 接口不可用；本轮真机安装结果为 UNVERIFIED。
