# Android 冷启动视觉优化报告

日期：2026-11-03（Asia/Shanghai）。状态：实现、自动验证及独立本地 Release 测试 APK 已完成；Android 12/16 真机冷启动与恢复效果待人工确认。

## 1. 颜色与原始素材证据

准确底色：**#FEF7EE / RGB(254,247,238)**，读取自项目原始 PNG 像素。`assets/brand/background.png` 的 1024×1024 全部像素均为该颜色且不透明；`icon.png` 的背景/边缘像素一致。没有依据截图估色。

直接复用 `assets/brand/foreground.png`：1024×1024 RGBA，alpha 0–255，包含现有像素机器人、苹果、食物、健康清单、心形与光点，透明背景没有圆角方框。没有重绘、生成式替换、抠图或覆盖原始品牌图片。

5 个原始品牌 PNG（icon、foreground、background、monochrome、splash-icon）均逐字节比对 HEAD，未修改。桌面 icon 与 adaptiveIcon 配置未改。

启动图片布局：240×240 dp 居中 contain；素材自带透明留白，实际可见插画约 148.8×137.3 dp。原图 alpha 包围框 [194,219,829,805)，缩放后最大非透明半径约 85.0 dp，位于 Android 无图标背板启动图常用的 96 dp 安全圆内。生成的 xxxhdpi 资源为 1152×1152，透明画布中保持相同插画。

## 2. 三层启动衔接

| 层次 | 实施内容 | 验证界限 |
|---|---|---|
| Android 系统启动画面 | MainActivity 使用 Theme.App.SplashScreen；windowSplashScreenBackground 指向奶油白颜色；插画引用透明 foreground 生成资源；图标背板透明 | 已核对实际 APK manifest、编译资源表与图片像素；系统动画/厂商行为待真机 |
| Expo Splash | Expo Android 插件生成上述 AndroidX/system splash，day/night 同色同图；保持默认自动隐藏时机 | 不是额外叠加一个蓝色 Expo 页面；未增加延时、动画或手动 hide/收费相关调用 |
| React Native 初始化首屏 | AndroidStartupScreen 使用同一配置的背景和 240dp 素材，替换原来的裸背景数据库 spinner；初始化错误页也使用奶油白并保留原重试入口 | 就绪条件、数据库初始化与重试逻辑未改；业务页面原有 Orea 主题未改 |

启动主题与 postSplashScreen AppTheme 的 windowBackground 都为奶油白，覆盖原生窗口到 RN 首帧之间的空隙。启动阶段声明 windowLightStatusBar=true、windowLightNavigationBar=true，RN 加载页使用 dark StatusBar；无进度百分比、进度条、额外动画或人为等待。

Android 16 强制 edge-to-edge 下系统栏颜色行为可能由 OS 调整，深色图标及背后奶油白内容均已配置；实际对比度和衔接仍须真机确认。正常主页显示其既有主题属于进入业务页面，不是将全局主题改成奶油白。

Android 专属覆盖由 app.config.cjs 的 expo-splash-screen.android 提供。app.json 中公共 Splash 设置保留给 iOS；不能仅看该公共旧蓝色值判断 Android 最终资源。已检查生成的 Android 日间/夜间 colors 与实际 APK 均为奶油白。

## 3. 本轮修改文件

- `assets/brand/startup.json`：Android 启动颜色、图片引用和尺寸的共享来源。
- `app.config.cjs`：仅覆盖 Android Splash day/night 设置，注册原生启动主题插件；版本、包名与隔离安全约束保持。
- `plugins/withAndroidStartupTheme.cjs`：生成工程中的启动/接续窗口底色、深色系统栏图标、透明背板；没有改写已有 android 目录。
- `src/app/AndroidStartupScreen.tsx`：Android RN 初始化视觉，纯展示组件。
- `App.tsx`：Android 初始化分支接入上述组件；初始化错误背景衔接。原 ready/error 条件和业务初始化不变，iOS 保留原显示分支。
- `__tests__/startup-appearance.test.ts`：原图颜色与透明度、配置、主题幂等及真实 Expo mod 链。
- `__tests__/ui/startup-screen.test.tsx`：渲染背景、图片、尺寸、状态栏及无进度 UI。
- `__tests__/native-test-build.test.ts`：完整配置断言显式加入允许的 Android 启动设置，其余字段与隔离包网络/身份安全断言全部保留。

上一轮饮食标题修改原已未提交，本轮保留；它也包含在本测试 APK 的当前工作区中，未继续扩展。SQLite、识别、Prompt、费用授权与桌面图标均未改。

## 4. 自动化与资源验证

- `npm run verify`：**337 Node + 29 RN 组件 = 366/366 PASS，0 skipped**；本轮新增 5 项测试，上一轮 361 项保留。TypeScript、ESLint、密钥扫描均通过。
- Expo public config 路径/Android 专属设置解析通过；Expo install --check：PASS；Expo Doctor：20/20。
- Android autolinking：PASS；生产 audit：13 moderate，0 high/critical；未升级依赖。
- 官方 EAS 本地 archive inspect：128 文件，与工作区实际输入一致；新 JSON 与 config plugin 均在归档中。
- 真正的本地生成工程：values 与 values-night 都为 #FEF7EE；启动主题深色图标与透明背板设置保留。
- APK aapt2 编译资源：splashscreen_background=#fffef7ee；MainActivity 实际引用 Theme.App.SplashScreen，主题关联正确。
- APK 中昼夜 xxxhdpi 图片各为 1152×1152，解码后像素与已目视检查的原生生成图片完全一致，外部透明、没有方框。
- APK 密钥/敏感文件检查：未发现疑似真实 sk- Key、数据库、keystore、credentials 或 Git 元数据。
- `git diff --check`：PASS。原 android 的 build.gradle、settings.gradle、gradle.properties 与 Manifest 构建前后哈希不变。

首次本地尝试的实际资源检查发现 Expo mod 执行顺序会覆盖补充主题项，因此停止该尝试、修正注册顺序并新增真实链测试；不交付那个中间结果。最终本地尝试成功，Gradle 用时 2m24s。没有安装或操作设备，不能把静态/组件检查称为 Android 12/16 真机 PASS。

## 5. 独立测试 APK 与可追溯性

APK：`/Users/initial512/Desktop/AI健康APP/health-ai-app/artifacts/轻食记-0.2.3-splash-cream-test.apk`

| 字段 | 结果 |
|---|---|
| 包名 / 版本 | com.aihealth.mvp / 0.2.3 / versionCode 8 |
| 大小 | 107,421,792 字节 |
| APK SHA-256 | `b20683324890fee20c08381d81895efb16a532e7a204db780f6270cbf041d3d8` |
| 签名 | APK v2 verifies，1 个 signer；与原 0.2.3/0.2.2 一致 |
| 证书 SHA-256 | `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e` |
| 本地尝试开始 / 成功日志最后写入 | 2026-11-03T18:35:50.030632+08:00 / 2026-11-03T18:38:43.060038+08:00 |
| 原始 HEAD | `70459f28d2bf318a9b1d7dd07e56960682c84698` |
| 实际输入快照 tar SHA-256 | `dc8c389a1d8803421c85c62feea53d4c9ab869b8d829a22d49765d444db09ec5` |
| 文件哈希清单 SHA-256 | `5df1326a0aa32b78064eb2020202122c34e95eb7f9e55f8be189a839c474bb83` |
| 锁文件 SHA-256 | `dea6a49cf894897a26b0983587a442c3d5b8e80724201ae5e8d3bcf5386e280b` |

使用 EAS CLI 27.3.0 的 preview `--local --non-interactive`，沿用现有远程签名凭证 FS8WUE-ZCK；JDK21、SDK ~/Android/sdk。进程参数沿用已成功验证的 single-use daemon / 4GB heap / workers=2 / parallel=false，无项目 Gradle 改动。成功命令为：

```sh
CI=1 APP_VARIANT=preview EXPO_PUBLIC_INTERNAL_BUILD=false \
JAVA_HOME=/Users/initial512/Library/Java/JavaVirtualMachines/temurin-21.jdk/Contents/Home \
ANDROID_HOME=/Users/initial512/Android/sdk ANDROID_SDK_ROOT=/Users/initial512/Android/sdk \
GRADLE_OPTS='-Dorg.gradle.daemon=false -Dorg.gradle.workers.max=2 -Dorg.gradle.parallel=false -Dorg.gradle.jvmargs=-Xmx4096m' \
npx --yes eas-cli@27.3.0 build --profile preview --platform android --local --non-interactive \
  --output /private/tmp/AI-health-0.2.3-splash-cream-final.apk
```

当前代码尚未提交，所以不能把 APK 声称为仅对应 HEAD。实际输入快照、全量 tracked diff 与日志保存于 `docs/releases/splash-cream-023/`；128 个归档输入与最终临时工程比对一致，构建未改写输入/锁文件。无云构建、无推送，无新建或手动保存签名密钥；原 APK 保留。

## 6. 人工验收（全部 MANUAL_REQUIRED）

- [ ] Android 12：从桌面图标冷启动，检查系统图形没有圆角方框、裁切、蓝色或白色闪帧。
- [ ] Android 16：重复冷启动，检查 edge-to-edge 状态栏、导航区域颜色与深色图标对比度。
- [ ] 两个版本分别在系统日间、夜间模式下重复；奶油白及素材一致。
- [ ] 检查吉祥物垂直/水平居中、尺寸和留白，苹果、食物、清单、叶子与光点完整。
- [ ] 正常切到后台再恢复应回到原页面，不因本改动重复进入加载画面；若系统已杀死进程，则属于重新冷启动，应按冷启动检查。
- [ ] 从 Splash 到初始化、再进入首页，无额外 spinner/进度条或人为等待；数据库错误时仍可重试。
- [ ] 覆盖安装本测试包后核实原数据与 Key 保留；同包名、同签名、同 versionCode 8，不要卸载或清除数据。

本轮未发送真实 DeepSeek 请求；这些视觉验收不需要授权 AI 任务或产生 API 费用。

参考：[Expo SDK 58 SplashScreen 文档](https://docs.expo.dev/versions/v58.0.0/sdk/splash-screen/)明确建议用 Release 包检查原生 Splash，本测试包据此生成；本报告未把 Expo Go 或组件测试当作系统启动动画验证。
