# 0.2.3 本地 Android Release APK 构建报告

日期：2026-11-03。结论：**本地构建成功，APK 校验通过，具备相对指定桌面 0.2.2 APK 覆盖升级的必要条件；等待人工安装验收。**

## 1. 本次实际产物

| 字段 | 实际结果 |
|---|---|
| APK | `/Users/initial512/Desktop/AI健康APP/health-ai-app/artifacts/AI健康管理-0.2.3-local-release-5f95f99.apk` |
| APK 大小 | 106,645,492 字节 |
| APK SHA-256 | `e812995af54e8b34e8f4c9414c3cf104a7e542a1a748950bf71fe4068c5a172f` |
| packageName | `com.aihealth.mvp` |
| versionName / versionCode | `0.2.3 / 8` |
| 调试 / 备份 | manifest `debuggable=false`、`allowBackup=false` |
| 签名校验 | apksigner `Verifies`，1 个 signer，APK v2 签名通过，RSA 2048 |
| 证书 SHA-256 | `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e` |
| 本地成功尝试开始 | `2026-11-03T15:22:54.606140+08:00` |
| 成功日志最后写入 | `2026-11-03T15:25:53.472427+08:00` |
| Gradle 用时 | `BUILD SUCCESSFUL in 2m 29s` |

时间来自本机日志文件创建/最后写入时间及日志里的 Gradle 用时，不把归一化 APK ZIP 时间当作实际构建时间。实际包名、版本来自 Android apkanalyzer；证书来自 apksigner，均不依赖文件名推断。

## 2. 上次本地流程的证据

用户提供的 `/Users/initial512/.codex-bot-runs/release/build.sh` 实际包含：

```sh
CI=1 EAS_NO_VCS=0 npx --yes eas-cli build --profile preview --platform android --local --non-interactive --output ~/.codex-bot-runs/release/app-v14.apk
```

同目录 `build.log` 确认使用远程签名凭证 `Build Credentials FS8WUE-ZCK (default)`，在 `/var/folders/.../eas-build-local-nodejs/f398d3bc-765d-4e0d-b48e-9ab649b23bd5/build/health-ai-app/android` 执行 `gradlew :app:assembleRelease`，成功用时 3m22s，并写入 app-v14.apk。

app-v14.apk 与桌面 `/Users/initial512/Desktop/AI健康管理-0.2.2-v14-release-07773b1.apk` 均为 SHA-256 `16031221d9f8fe3b54f327a9f1083173a3990d37f0c803a4250c7b8a4f7ae55d`；旧包实测 `com.aihealth.mvp / 0.2.2 / 7`，证书与本次相同。因此可以确认上次为 **EAS 本地 managed 构建、临时 prebuild 后 Gradle assembleRelease**，不是根据 release 文件名推测。

## 3. 本次方法、环境与重试

沿用 EAS `--local`，CLI 固定为 27.3.0，JDK 为 Temurin 21.0.13，Android SDK 为 `/Users/initial512/Android/sdk`，Gradle 9.4.1，Android build-tools 37.0.0。使用现有远程凭证，未新建或手动导出 keystore；EAS 临时构建目录已自动清理。

首次按原流程尝试，在 R8 阶段出现 Gradle daemon disappeared，退出 1，无 APK。daemon 日志确认复用了上午构建的旧进程，出现 512MiB Metaspace 不足告警及 shutdown 信息；**不能据此完全证明根因**。保留首次日志后，只调整进程参数、执行一次隔离重试。重试成功，未再循环尝试，也未改变业务源码、依赖、签名、R8 或项目 Gradle 配置。

成功命令（从项目目录运行）：

```sh
CI=1 APP_VARIANT=preview EXPO_PUBLIC_INTERNAL_BUILD=false \
JAVA_HOME=/Users/initial512/Library/Java/JavaVirtualMachines/temurin-21.jdk/Contents/Home \
ANDROID_HOME=/Users/initial512/Android/sdk \
ANDROID_SDK_ROOT=/Users/initial512/Android/sdk \
GRADLE_OPTS='-Dorg.gradle.daemon=false -Dorg.gradle.workers.max=2 -Dorg.gradle.parallel=false -Dorg.gradle.jvmargs=-Xmx4096m' \
npx --yes eas-cli@27.3.0 build --profile preview --platform android --local --non-interactive \
  --output /private/tmp/AI-health-0.2.3-local-5f95f99.apk
```

最终包经校验后复制到上表独立路径。本次保留正常 Git 读取，没有设置 EAS_NO_VCS，没有绕过 `.git` 权限。

现存项目 android/app/build.gradle 仍为旧的 0.2.1/6，且 debug.keystore 的证书为 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`，与正式包不同。因此没有直接编译这个遗留原生目录。有效 `.easignore` 排除它；本次在临时副本中 prebuild，未清理或覆盖项目原生工程。构建前后 app/build.gradle、settings.gradle、gradle.properties、AndroidManifest 的 SHA-256 均一致。

## 4. Git 与源码可追溯性

分支：`ui/qingshi-redesign`；原始与构建 HEAD 均为 `5f95f994273142f5f62d3758dec9daa5968ee427`，由用户在正常终端提交。本轮未修改 Git 索引、历史或权限，未推送。

开始本地构建时工作区仅有 `ANDROID_MANUAL_ACCEPTANCE_023.md` 文档变更，完整差异与状态保存于证据目录。构建工具因此报告 dirty=true，**不能把全工作区声称为与 SHA 完全一致**。

进一步验证：官方本地 archive inspect 的 122 个实际输入文件逐字节等于上述 HEAD；临时本地构建副本中，所有应用归档输入与该 archive 均一致，package/lock 未被 prebuild 改写。验收文档被有效 ignore 排除。因此本次生产源码、资源和配置输入与该提交对应；原生工程是在临时目录按配置生成。该关联依据输入快照、过程日志和最终 APK 哈希，不是 APK 内独立签署的源码证明。

| 追溯证据 | SHA-256 |
|---|---|
| package-lock.json | `dea6a49cf894897a26b0983587a442c3d5b8e80724201ae5e8d3bcf5386e280b` |
| 实际 122 文件源码快照 source-snapshot.tar | `96ed179d0557ae57ddb57f535dab8b34886b1a2651f5f3353d8ba7f6baaf961a` |
| 排序路径→文件哈希清单 source-manifest.json | `f0c4ae24756964380364eebe36b9fcca521f8540a2ae82fb4fd189af61a19e07` |
| 构建前完整工作区 diff | `d42dd267abf9b8088574a0e67040fc05ec2d4b097eeb448f10fbd8591c544a05` |
| 54 个临时生成原生文件的哈希清单（排除密钥和缓存） | `9728cbb338397bf051ead619a375883ad42abde28b0176d04dec3464c9a5f367` |

## 5. 本次重新执行的构建门禁

| 检查 | 结果 |
|---|---|
| npm run verify | PASS：Node 313/313 + RN UI 10/10，共 323；0 skipped |
| TypeScript / ESLint / 项目密钥扫描 | PASS（verify 内执行） |
| Expo install --check | PASS：Dependencies are up to date |
| Expo Doctor | PASS：20/20 |
| npm audit --omit=dev | 13 moderate，0 low/high/critical；未出现高风险升级 |
| Android autolinking resolve/verify | PASS，NativeConfig 已发现 |
| git diff --check | PASS |
| 官方 archive 文件集 | 122 文件均与提交一致，无禁止文件；保留 NativeConfig Kotlin/Gradle/config 与资源 |
| APK 内容检查 | 无疑似真实 sk- Key、数据库/keystore/credentials/Git 文件；包含 Hermes JS bundle |

现存 glob/minimatch 的 moderate 位于 Expo/原生生成与开发工具链；Jest deepmerge 为开发工具 low，生产 audit 不含它。此前已完成分类复核，未发现明确可利用的 Android 高风险运行时路径，不把 npm 父包传播告警等同于原生组件漏洞。风险仍保留，未隐藏或修改规则；详见 Round 4.1 与历史 Round 4.2 报告。

NativeConfig 在成功日志中有 `:ai-health-native-config:compileReleaseKotlin`；DEX 中存在 NativeConfig、fontScale、getSnapshot 标识。R8 后完整类名不可直接搜索，故静态检查不等于运行时加载证明。系统字体安全门禁、SQLite/SecureStore、费用状态机均未修改，运行时仍需真机验收。构建另有 Kotlin plugin/catalog 2.2.10/2.2.0 提示及上游 deprecated API 警告，未阻断编译，未为消除警告改动依赖。

## 6. 签名与覆盖安装判断

新旧包名相同、证书 SHA-256 完全一致、versionCode 从 7 增至 8，新 APK 签名验证通过，具备覆盖指定桌面旧包的必要条件。不曾清除数据或安装设备；SQLite、照片、健康档案、目标和 SecureStore 实际保留仍标记 **MANUAL_REQUIRED**。若手机安装的是不同签名或更高 versionCode 的其他版本，则不能仅依据本对比保证可覆盖。

旧桌面 APK 构建后再次复核哈希，未覆盖或删除。没有真实 DeepSeek 请求或真实用户数据操作。

## 7. 云构建处理与交付文件

在用户改为本地流程之前，曾按前一指令启动云构建 `8621ec8e-1365-4792-8072-f96f858d33d9`；收到新指令后官方 cancel 返回 `Build canceled`。本交付 APK 来自本机 `--local`，没有采用云构建产物或再次启动云构建。EAS 本地流程仍需联网认证及临时获取现有签名凭证，这与云端编译不同。

证据目录：`/Users/initial512/Desktop/AI健康APP/health-ai-app/docs/releases/local023`。含成功/失败日志、测试/Doctor/audit/autolinking、签名/元数据、完整构建前 diff、源码快照与哈希清单；不包含 keystore。成功日志：`/Users/initial512/Desktop/AI健康APP/health-ai-app/docs/releases/local023/build-success.log`。这些本地交付证据不属于生产构建输入，目录被 EAS docs ignore 排除。

最终仅更新报告、验收清单及本地交付证据；业务源码、Schema、依赖与 UI 均未变化。报告等输出尚未提交，不影响已固定的生产源码基线。

## 8. 待人工验收

`ANDROID_MANUAL_ACCEPTANCE_023.md` 已填写新包路径与哈希，并补充 Expo/RN/SQLite 补丁专项。覆盖升级数据与 Key 保留、NativeConfig 运行时、相机/相册权限、系统字体与前后台恢复、Qingshi 布局动画均待人工验收。Key 重测及恢复旧授权任务需要分别告知费用并取得明确同意；本次未执行任何真实收费测试。

本轮到此停止，等待用户自行安装及验收。
