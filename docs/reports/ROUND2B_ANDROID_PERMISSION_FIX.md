# 第 2B 批：Android 正式版权限收敛

## 1. 状态、Git 与版本

最终状态：**CONFIG_FIXED / RELEASE_MANIFEST_UNVERIFIED**。

本轮已按现有 Profile 配置移除非开发模式中的 SYSTEM_ALERT_WINDOW，并验证 Expo SDK 58 的实际配置解析及 Manifest Mod 移除标记。**没有构建 APK，没有验证新版本最终合并后的 Release Manifest，不能宣称新 APK 已不含该权限。**

- 日期：2026-11-14。
- 仓库：`/Users/initial512/Desktop/AI健康APP`；应用目录：`health-ai-app`。
- 开始、结束 HEAD：`95cf99d7b75d2e77ffa8e83d091681e63d7dba5b`。
- `package.json:3–4` 实际 version `0.3.27`、androidVersionCode `43`，`app.config.cjs` 继续读取它们。
- 首先执行 `git status --short`、`git rev-parse HEAD`、`git diff --check`；格式检查退出 0。
- 开始已有 16 个 tracked 修改及 12 个 untracked 文件，来自前几批修复、测试及审计报告；全部保留。
- 使用 `git ls-files -z` 建立初始 SHA-256 快照，包含全部开始时变更文件及 package/app.json/app.config/eas，共 32 个文件。结束核对：31 个完全相同，仅本轮预期修改的 `health-ai-app/app.config.cjs` 改变。
- 没有 reset、clean、stash，没有 Git 提交或推送，没有升级 Expo/React Native/版本号。

开始时 tracked 修改（相对应用目录）：

```text
__tests__/profile-wizard.test.ts
__tests__/recipe-assistant.test.ts
__tests__/recipe-structure.test.ts
__tests__/ui/health-profile.test.tsx
__tests__/ui/meal-completion-app.test.tsx
__tests__/ui/meal-result-slot.test.tsx
__tests__/ui/recipes.test.tsx
src/app/screens/MealRoute.tsx
src/domain/recipes/catalog.ts
src/domain/recipes/overrides.ts
src/domain/recipes/recommendation.ts
src/domain/recipes/structure.ts
src/features/health/HealthProfileScreen.tsx
src/features/health/ProfileWizardStep.tsx
src/features/meals/MealResultScreen.tsx
src/ui/qingshi/MealThumbnail.tsx
```

开始时 untracked：五份审计材料（四份在仓库 `docs/reports`、一份在根目录）、ROUND1A/1B/1C/2A 四份报告、ROUND1C 扫描 JSON，以及应用内 `__tests__/helpers/recipeConsistency.ts`、`__tests__/recipe-consistency.test.ts`。本轮没有改写这些文件。

## 2. 旧正式版 APK 的直接证据

先读取现有文件，未构建或下载替代 APK：

```sh
apkanalyzer manifest print 'health-ai-app/artifacts/轻食记-0.3.27-vc43-release-arm64.apk'
shasum -a 256 'health-ai-app/artifacts/轻食记-0.3.27-vc43-release-arm64.apk'
```

结果退出 0：

- SHA-256：`de851ee447c87c7f59dfd236e15e40c5fd05f3c357acc44dda542210ee92b261`。
- package：`com.aihealth.mvp`；versionName `0.3.27`；versionCode `43`。
- 内嵌 `com.aihealth.build.profile=preview`、`singleRequest=false`。
- 内嵌 Git SHA：`95cbcc36ff96c64d8de510919cd12c639a759107`，**不同于当前 HEAD**。该字段只是一项构建元数据声明，不能单独证明完整源码树来源。
- application 的 `android:debuggable` 未声明；本轮没有查询设备上的安装包或权限授予状态。
- Manifest 明确包含：

```xml
<uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
```

完整 uses-permission 基线共 12 项：

```text
android.permission.CAMERA
android.permission.INTERNET
android.permission.READ_EXTERNAL_STORAGE [maxSdkVersion=32]
android.permission.READ_MEDIA_IMAGES
android.permission.READ_MEDIA_VISUAL_USER_SELECTED
android.permission.SYSTEM_ALERT_WINDOW
android.permission.VIBRATE
android.permission.ACCESS_WIFI_STATE
android.permission.ACCESS_NETWORK_STATE
android.permission.USE_BIOMETRIC
android.permission.USE_FINGERPRINT
com.aihealth.mvp.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION
```

另有同名 DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION 的 signature 权限定义；本轮不改动它。权限声明不等同于安装后已获悬浮窗授权；Android 对该权限的用途及授权另有规定。[Android 官方权限说明](https://developer.android.com/reference/android/Manifest.permission#SYSTEM_ALERT_WINDOW)

## 3. 引入来源与证据边界

### 当前源码可确认的来源

1. 项目 `app.json` 的主动 permissions 仅有 CAMERA；原非 native-test 配置没有阻止 SYSTEM_ALERT_WINDOW。现有自定义插件和两个本地原生模块主 Manifest 没有主动声明该权限。
2. **安装的 Expo 58.0.22 自带 `node_modules/expo/template.tgz` 中 `package/android/app/src/main/AndroidManifest.xml:6` 直接包含该权限**，可只读解包核对：

   ```sh
   tar -xOzf node_modules/expo/template.tgz package/android/app/src/main/AndroidManifest.xml
   ```

3. `@expo/config-plugins` 实际版本 58.0.13；`build/plugins/withAndroidBaseMods.js:59` 的 introspection 基础模板同样包含该项。修复前 preview 的真实 `expo config --type introspect --json` 输出中，它是普通声明，无 tools:node 移除标记。
4. `react-native/ReactAndroid/src/debug/AndroidManifest.xml:8` 与 `src/debugOptimized/AndroidManifest.xml:9` 也声明该权限，这是开发变体的独立来源，不能拿它们证明 Release 合并路径。
5. 已检查 expo-dev-client、expo-dev-launcher、expo-dev-menu 主 Manifest，均无该权限；dev-client 插件调用 launcher/menu 插件，已检索其 Android 配置未发现添加该权限，dev-menu 插件在当前 SDK 是 no-op。**没有证据把 expo-dev-client 认定为唯一来源，也没有为此删除该依赖。**
6. 项目业务源码、本地模块与项目插件中没有发现 canDrawOverlays、ACTION_MANAGE_OVERLAY_PERMISSION、TYPE_APPLICATION_OVERLAY 或 SYSTEM_ALERT_WINDOW 使用入口。现有相机、照片、营养估算、普通 React Native Modal 等功能没有显示跨应用悬浮窗的业务需求，因此此权限不属于当前正式版所需能力。

### 历史 Release 仍未确认的部分

本地 0.3.27 构建日志记录 prebuild 与 `:app:processReleaseMainManifest`，但未找到该次 app 级 Manifest Merger report/blame 文件。现存两个本地模块的 release merger report 不能替代 app 级报告；应用没有已检入的 `android/` 项目。

因此结论为：**当前可直接确认 Expo 主模板/Manifest 基础模板会贡献该声明；旧 APK 确实保留该声明；旧构建具体合并贡献者及是否还有别的来源，未完全确认。** 新配置采用通用移除标记覆盖模板及可能的低优先级库声明，而不是押注某个依赖。

## 4. 调用链与验证层级

```text
app.json + app.config.cjs + 现有 EAS Profile
  → Expo SDK 58 Config Plugins
  → blockedPermissions 由 @expo/config-plugins 转成 tools:node="remove"
  → [已验证] expo config introspect 的 android.manifest Mod 对象
  → [未执行] prebuild 写出的本次真实 android/app/src/main/AndroidManifest.xml
  → [未执行] Android Manifest Merger 对本次 main / variant / 依赖 Manifest 合并
  → [未验证] 本次最终 Release Manifest / 新 APK
```

旧版本链路的末端由现有 APK 直接读取确认；本轮新链路只验证到配置及 Manifest Mod 输出。安装态权限没有检查。

核实依据：

- [Expo SDK 58 配置参考：android.blockedPermissions](https://docs.expo.dev/versions/v58.0.0/config/app/#blockedpermissions)。
- [Expo 官方权限指南](https://docs.expo.dev/guides/permissions/)：blockedPermissions 用于排除库声明等权限。
- 本机 `node_modules/@expo/config-plugins/build/android/Permissions.js:89–140`：withBlockedPermissions / ensureBlockedPermission 会保留其他条目，对目标权限生成 uses-permission + tools:node=remove。
- [Android 官方 Manifest Merger 文档](https://developer.android.com/build/manage-manifests)：移除标记参与 Manifest 合并。具体本项目最终输出仍需真实构建确认。

## 5. 修改文件及行号

| 文件（相对应用目录） | 行号 | 内容 |
| --- | --- | --- |
| `app.config.cjs` | 13、17–23 | 基于已有 development Profile/APP_VARIANT 区分，保留旧 blockedPermissions，非 development 追加 SYSTEM_ALERT_WINDOW，Set 去重 |
| `__tests__/android-permissions.test.ts`（新增） | 14、26 | 调用安装的 Expo CLI 实际 introspect；循环验证默认、preview、single-request、development、native-test，检查权限、版本、保留插件 |
| `__tests__/native-test-build.test.ts` | 11、37 | 现有 preview 精确配置断言随新产品契约增加一项阻止权限；保留原包名、版本、启动插件和隔离配置断言 |
| 仓库 `docs/reports/ROUND2B_ANDROID_PERMISSION_FIX.md` | 全文 | 本轮交付报告 |

生产修改只有 app.config.cjs；没有改 app.json/eas.json、插件实现、原生模块、依赖、图片展示或其他业务代码。

## 6. 修复前后与开发/正式区别

| 配置模式 | 原配置 | 修复后 |
| --- | --- | --- |
| 默认无 Profile/variant | 未阻止悬浮窗 | 阻止，默认采取非开发策略 |
| preview（现有正式发布 Profile） | 未阻止 | 阻止 |
| single-request（隔离内测） | 未阻止 | 阻止，隔离包名与门控不变 |
| development | 未阻止 | 仍未阻止，保留调试用途 |
| native-test | 既有隔离规则已阻止 | 继续阻止，原网络/相机等隔离规则不变 |

区分依据：已有 `EAS_BUILD_PROFILE=development` 或 `APP_VARIANT=development`，由原 readAndroidBuildProfile 校验 Profile/variant 配对；没有引入 NODE_ENV 等不可靠替代条件，也未修改原错配拒绝逻辑。`eas.json` 的 developmentClient=true 和各 Profile 环境保持原样。

无环境的配置解析不自动豁免开发权限；本地需要开发能力时沿用已有 APP_VARIANT=development 或 development Profile。该策略只控制未来原生构建，不会修改已经安装的开发客户端。

修复前后 preview Manifest Mod 按权限名逐项对比，**唯一改变的权限条目**为：

```xml
<!-- 前 -->
<uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
<!-- 后：合并移除标记，不是声称已经不存在该 XML 节点 -->
<uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" tools:node="remove" />
```

原 blockedPermissions 五项全部保留：RECORD_AUDIO、READ_MEDIA_VIDEO、READ_MEDIA_AUDIO、WRITE_EXTERNAL_STORAGE、ACCESS_MEDIA_LOCATION。没有新增其他限制或授权。

## 7. 必需权限和模块保留

- 非隔离配置解析后的 CAMERA、INTERNET、READ_EXTERNAL_STORAGE（maxSdkVersion=32）、READ_MEDIA_IMAGES、READ_MEDIA_VISUAL_USER_SELECTED、VIBRATE 条目与之前相同。
- 额外库权限不会全部显示在 introspection 应用 Manifest 中：expo-network 的主 Manifest 仍声明 ACCESS_WIFI_STATE/ACCESS_NETWORK_STATE，相关文件未改；旧 APK 的生物识别和动态 receiver 权限也没有被新增阻止。本轮不能把 introspection 清单当最终库合并权限全集。
- SecureStore 和 SQLite 的 Config Plugin 注册、依赖与本地存储逻辑保持原样，测试确认插件仍被加载。其完整依赖 Manifest 合并与运行时能力留待下一 APK 回归。
- `modules/photo-temp/expo-module.config.json` 仍注册 PhotoTempModule，`modules/native-config/expo-module.config.json` 仍注册 NativeConfigModule，两个主 Manifest 没有额外权限，本轮未修改模块配置或原生代码。
- 保留 expo-camera、image-picker、media-library 注册、原权限文案与照片权限策略；没有修改 DeepSeek 网络机制、Key 门闩、队列或 SQLite Schema/事务。

## 8. 自动化测试与真实执行结果

安全性：所有测试使用既有 Mock 请求及 mkdtemp 临时数据库/照片；新增测试只执行本地 Expo config introspection，设置 EXPO_OFFLINE=1、EXPO_NO_DOTENV=1。没有运行 prebuild、Gradle、EAS 构建或 APK 安装，没有操作真实用户数据库/照片，没有请求真实 DeepSeek。

### 相关测试

```sh
node --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON __tests__/android-permissions.test.ts __tests__/native-test-build.test.ts
```

最终退出 0：**8 tests / 8 pass / 0 fail / 0 skip**。新增一项测试内部遍历五种模式，不把循环计成五个测试。

- 修复前新增测试退出 1：默认模式 overlay blocking policy，实际 false、预期 true，证明旧配置缺失阻止规则。
- 开发模式验证普通声明；其他模式验证单个 remove 标记，既有阻止项仍在。
- 普通模式验证相机/相册/网络相关 Manifest Mod 条目保留，native-test 验证既有网络 remove 和空权限申请列表。
- 版本、SecureStore/SQLite/camera/dev-client 注册保持。
- 现有 native-test-build 测试继续验证 preview/single-request 元数据、生产传输隔离及错配拒绝。
- 测试开发中发现 introspection 会把插件自动加入的权限反映到 config.android.permissions；最初只与 app.json 的 CAMERA 比较产生一次预期错误。已改为断言原解析后的五项权限全集，基于修复前实际输出校对，没有通过删减正确权限来迁就测试。

### 完整检查（均在应用目录运行）

| 检查 | 命令 | 实际结果 |
| --- | --- | --- |
| TypeScript | `npm run typecheck` | PASS，退出 0 |
| ESLint | `npm run lint` | PASS，退出 0 |
| Node | `npm test` | 734 total，732 pass，0 fail，2 skip，退出 0 |
| Jest | `npm run test:ui` | 35/35 suites，355/355 tests，退出 0 |
| 架构审计 | `npm run audit` | PASS，Features/Persistence 边界、production replacements，退出 0 |
| 密钥扫描 | `npm run scan:secrets` | 423 files，无疑似真实 DeepSeek Key，退出 0 |
| 生产 Bundle | `npm run audit:bundle` | PASS，2,916,208 bytes，四个生产替代模块及入口完整、无诊断标记，退出 0 |
| diff 格式 | `git diff --check` | 初始、修改后、报告完成后均 PASS，退出 0 |

两项 Node skip 为既有 `P2-1 budget fixture`、`FIX2 replay fixture`；没有新增跳过。生产 Bundle 检查仅离线导出 JS/assets 至自身临时目录并清理，不生成 APK。临时会话日志为 `/tmp/round2b-*.log`，配置对比 `/tmp/round2b-before-preview.json` 与 `/tmp/round2b-after-preview.json`；这些临时文件不保证跨会话保存，关键结果已记入报告。

## 9. 前几批回归

- 第 1A：健康档案 Node/Jest 测试继续通过；源代码与既有测试哈希保持。
- 第 1B：酒类过滤/食谱助手测试继续通过；推荐规则未改。
- 第 1C：食谱数据一致性/结构化/搜索详情测试继续通过；原始数据、override 和扫描报告未改，原 PARTIAL 数据来源待核事项不属于本轮。
- 第 2A：五图缩略图/主图/完整查看与历史降级测试继续通过；图片展示与存储代码未改。
- 整体 UI、生产 Bundle 替换和原生照片相关自动化测试通过。没有将配置通过等同于 Android 真机功能验收。

## 10. 最终 Manifest 验证是否完成

**未完成本轮新配置的最终 Release Manifest / APK 验证。**

本轮已完成：旧 APK Manifest 直接读取、当前模板来源查证、官方机制及安装 SDK 实现核实、五模式 Expo 配置与 Manifest Mod 检查、完整自动化回归。

本轮未完成：新配置的 app 级 Manifest Merger 输出、新 APK uses-permission 检查、开发/正式客户端真机行为、安装态特殊访问权限状态。没有借旧 APK 或 introspection 对象宣称新包已通过最终验证。

## 11. 下一次统一构建后的必要验收

后续有明确构建授权时再执行，本轮不执行：

1. 使用现有 preview Profile 及完整本轮工作区源码构建；保存实际源码快照/差异、构建元数据与 APK hash，版本是否升级由发布任务决定。
2. 归档 app 级 manifest-merger-release-report/blame 与最终合并 Manifest，核对目标权限被移除及来源。
3. `apkanalyzer manifest print <new-release.apk>`，解析所有 uses-permission（包括可能的 uses-permission-sdk-23），确认 SYSTEM_ALERT_WINDOW 没有任何有效声明；不要只检查 app.json 或带 remove 的中间文件。
4. 与本报告旧 APK 的 12 项基线比较：预期只移除 SYSTEM_ALERT_WINDOW；若其他必要权限变化，逐项解释并暂停发布判断，不机械按 introspection 的六项列表裁剪全部权限。
5. 核对包名、版本、debuggable、allowBackup、ABI、生产元数据和 Bundle 隔离，沿用现有 verify:apk 检查。该脚本当前主要验证元数据/ABI，不能替代权限专项核对。
6. 单独确认 development Profile 仍保留调试能力；真机回归相机/相册/照片持久化、网络/DeepSeek Mock 或授权测试、SecureStore、SQLite、原生照片模块。
7. 如需检查已安装应用，单独读取对应包的权限/AppOps 状态；不把 Manifest 的声明或缺省属性当已授予权限，不清除应用数据。

## 12. 交付边界

最终 **CONFIG_FIXED / RELEASE_MANIFEST_UNVERIFIED**。最小生产配置修改和自动化检查完成；新 Release Manifest/APK 待后续统一构建确认。

保留所有前批未提交变更；未改健康档案、食谱、图片展示、AI/队列/摄入比例、SQLite、动画、Key 或云端架构；没有构建/安装 APK、版本升级、提交或推送。本轮停止，不自动进入第 3 批。
