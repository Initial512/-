# 0.2.3 依赖兼容与安全修复报告（Round 4.1）

日期：2026-11-03。项目：`/Users/initial512/Desktop/AI健康APP/health-ai-app`，分支：`ui/qingshi-redesign`。

## 结论与构建门禁

7 项 Expo 兼容偏差已修复；完整依赖和 omit=dev 两种审计口径的 high/critical 均为 0。323/323 自动化测试通过，0 skipped；Expo Doctor 20/20，通过官方 EAS 本地 archive 检查。

**本轮未获准启动 APK 构建**：当前环境明确将仓库 `.git` 路径设为只读，Round 4 与本轮修改未形成独立 Git 提交。未尝试 sudo、权限修改、删除索引、替换 Git 元数据或绕过限制。需在正常开发环境核对并提交后重新判断构建门禁。其余低、中级告警仍存在，本报告不代表接受其全部风险。

没有构建 APK、上传 EAS Build、生成 Build ID、操作设备、发送真实 AI 请求或修改真实用户数据；桌面旧 0.2.2 APK 保留。

## 1. 工作区与修改归属

HEAD：`48c0e1394a89e2bed40d3f5b930ce894dfbb0ec7`，仍为 Round 3。Round 1 的 `45e2d4c7faca53d8c094c3d4add8e60450e50476` 与 Round 2/3 历史未变。

已核对当前源文件差异、锁文件全部节点差异及未跟踪文件集合：Round 4 包含仓库根 `.easignore`、版本测试 `__tests__/wave1.test.ts`、4 个 `__tests__/ui/*.test.tsx`、`jest.config.cjs`、package 与 lockfile，以及两个 Round 4 报告。本轮只改变 package.json 的 7 个兼容依赖声明及锁文件，另生成本报告。未改 App.tsx、src、modules、迁移或原生配置。没有暂存、提交或推送。

POSIX 检查中 `.git/index` 属于 initial512、模式 644，目录没有显式 ACL；这些信息不能解除本会话文件系统策略对 `.git` 的只读限制。此前 `index.lock: Operation not permitted` 与该限制一致；不能据此认定磁盘本身损坏或修改所有权。

版本保持唯一来源 package.json：0.2.3 / versionCode 8；包名 `com.aihealth.mvp`。没有改签名配置。

## 2. 官方兼容版本对齐

通过 npm 官方包元数据与在线 Expo 检查核对；SDK 58 对应 React Native 0.88、React 19.3.0，参见 [Expo SDK 58 文档](https://docs.expo.dev/versions/v58.0.0/)。

| 依赖 | 修复前安装 | 修复后声明 / 安装 |
|---|---|---|
| expo | 58.0.19 | ~58.0.22 / 58.0.22 |
| expo-dev-client | 58.0.15 | ~58.0.18 / 58.0.18 |
| expo-file-system | 58.0.11 | ~58.0.13 / 58.0.13 |
| expo-image-manipulator | 58.0.15 | ~58.0.16 / 58.0.16 |
| expo-sqlite | 58.0.14 | ~58.0.15 / 58.0.15 |
| react-native | 0.88.0 | 0.88.1 / 0.88.1（固定版本） |
| jest-expo | 58.0.12 | ~58.0.13 / 58.0.13（开发依赖） |

React 仍为 19.3.0，满足 RN 0.88.1 的 ^19.3.0 peer；jest-expo 接受 Jest 29/30，并要求 @react-native/jest-preset ^0.88.1，当前依赖树无 invalid/missing peer。RNTL、Jest 和 test-renderer 未主动升级。没有添加 overrides，没有执行 audit fix。

## 3. high 告警证据与处理

修复前完整审计：48（1 low、44 moderate、3 high）；omit=dev：16（1 low、12 moderate、3 high）。3 是受影响包节点计数，不是三个独立 CVE；node-forge 一个节点包含多条 advisory。

### H1：node-forge 1.4.0 → 1.4.2

完整父链：应用 → expo 58.0.19 → @expo/cli 58.1.15 → @expo/code-signing-certificates 0.0.7 → node-forge 1.4.0。父约束 ^1.4.0 允许 1.4.2；SDK 补丁安装同时解析到了兼容安全补丁，无需 override。新链是 expo 58.0.22 → CLI 58.1.18 → certificates 0.0.7 → forge 1.4.2。

以下 high 均影响 <=1.4.0，上游修复起点为 1.4.1，实际安装 1.4.2：

| Advisory | 受影响操作 / 利用条件 |
|---|---|
| [GHSA-86w9-cpqp-85rv](https://github.com/advisories/GHSA-86w9-cpqp-85rv) | RSA PKCS#1 v1.5 验签，攻击者提供特制签名结构 |
| [GHSA-7wch-p9px-956x](https://github.com/advisories/GHSA-7wch-p9px-956x) | pem.decode 对恶意 PEM 的正则拒绝服务 |
| [GHSA-jc66-7q78-782g](https://github.com/advisories/GHSA-jc66-7q78-782g) | PKCS#12 零迭代参数导致 MAC/PBE 问题 |
| [GHSA-8hrf-8g6f-7xwp](https://github.com/advisories/GHSA-8hrf-8g6f-7xwp) | forge TLS 分片握手交错记录导致拒绝服务 |
| [GHSA-hqq3-7jhf-c5jx](https://github.com/advisories/GHSA-hqq3-7jhf-c5jx) | forge TLS 递归处理大量记录导致栈耗尽 |
| [GHSA-5x38-2vff-x55p](https://github.com/advisories/GHSA-5x38-2vff-x55p) | verifyCertificateChain 对旧扩展 OID 的约束绕过 |

分类：开发/构建 CLI 的证书工具。certificates/build/main.js 确实 require node-forge，存在 CLI 证书处理调用路径，不能称其完全不可达。但业务入口 App.tsx、src、modules 未发现导入；Android 原生模块没有该 npm 加密实现。未证实应用能接收并传入上述恶意输入，也未发现 App 使用 forge TLS。按静态入口分析它不属于应用运行逻辑；本轮未生成 Android JS bundle，不能将静态判断称为产物级证明。升级后上述告警全部消失。

### H2：Zod 3.25.76 从 Expo CLI 链移除

完整父链：应用 → expo 58.0.19 → @expo/cli 58.1.15 → zod ^3.25.76（实际 3.25.76）。[GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) 影响 <4.6.6，超大受限集合验证可耗尽内存；已修复版本 >=4.6.6，不能用 Zod 4 强行替换 CLI 要求的 Zod 3。

官方 expo 补丁带来的 CLI 58.1.18 已移除这个直接依赖，锁文件中 node_modules/expo/node_modules/zod 删除。剩余 Zod 4.6.7 来自开发 ESLint hooks 工具链，满足修复范围。没有新增 Zod 运行时依赖。

分类：CLI 配置/输入验证工具。应用业务源码无 zod 导入；未证实存在 Android 用户输入到该验证器的路径。旧 CLI 是否会接受足以触发缺陷的恶意超大集合未作攻击测试；已通过移除受影响版本处理。

### H3：@expo/cli 58.1.15 → 58.1.18

完整父链：应用 → expo → @expo/cli。该项是 npm 的传递依赖聚合告警，via 为 config/config-plugins/inline-modules/metro-config/prebuild-config/glob/zod，没有独立 CLI CVE。旧 audit 聚合范围 >=0.19.0-canary-20240625-2333e70，自动建议降级 Expo 51，不适用于本项目。

采取 SDK 58 官方补丁更新，移除 Zod 3 后 CLI 降为 moderate，high 得到消除；这不是修改审计规则或人为降低日志级别。CLI 在构建机器运行，业务源码未导入。剩余 moderate 不能据此宣称已经修复。

## 4. 更新后审计与残余风险

完整 npm audit：46（1 low、45 moderate、0 high、0 critical）。omit=dev：13（0 low、13 moderate、0 high、0 critical）。omit=dev 会保留 Expo 包带入的构建 CLI，不等于 13 个 APK 运行时漏洞。

残余告警涉及 glob/minimatch、deepmerge 及其 Expo/Jest/ESLint 父依赖传播，也涉及 datetimepicker、splash-screen 的构建链。此次没有扩大到未经授权的 SDK 主版本更新或强制替换父依赖。其实际利用条件与运行时可达性尚未逐项验证，应单独评估；本轮不提供风险接受授权。

## 5. 安装、测试与原生兼容

| 检查 | 实际结果 |
|---|---|
| npm ci | PASS；首次 ENOTEMPTY 清理 jest-expo 失败，第二次同锁文件安装成功 |
| npm run verify | PASS：Node 313/313，RN 组件 10/10，总计 323，0 skipped |
| TypeScript / ESLint | PASS（verify 中执行） |
| 密钥扫描 | PASS：工作区 548 个文本文件；归档附加扫描合计 659 个 |
| Expo install --check（在线） | PASS：Dependencies are up to date |
| Expo Doctor（在线） | PASS：20/20 |
| npm ls --all | PASS：无 problems |
| npm explain | 已核实 forge、zod、CLI 完整父链 |
| git diff --check | PASS |
| Android autolinking resolve / verify | PASS：NativeConfig 被发现，Everything is fine |

原有测试没有删除、跳过或弱化；本轮无新增测试，依赖替换以全部既有安全/业务与 RN 渲染行为测试验证。npm 对 parcel/watcher、fsevents、unrs-resolver 的安装脚本审批提示仍存在，未自动批准额外脚本；当前要求的验证可正常运行。

SQLite：仅 SDK 兼容补丁 58.0.14 → 58.0.15；仓库迁移、Repository 与 schema 未修改，临时 SQLite 行为测试通过。这不替代 Android 原生 SQLite 升级数据保留验收。

SecureStore、Camera、ImagePicker、SVG 没有主动版本变化，兼容检查和自动链接通过。项目未直接安装 Reanimated，未新增或升级它。NativeConfig Kotlin/Gradle/config 不变，自动链接通过；真机字体门禁、相机和安全存储仍需人工验收。

## 6. 官方 EAS 归档检查

执行官方 npm 分发的 `eas-cli@27.3.0 build:inspect --platform android --stage archive --profile preview --output /private/tmp/eas-archive-r41 --force`，退出 0。此前尝试调用临时解包 CLI 因缺少 semver 失败，未将其当作成功；改用完整官方 CLI 后成功。

实际归档 `/private/tmp/eas-archive-r41`：122 个文件，4,044,935 字节。对 src/modules/assets 及主入口、App、Expo/EAS 配置与 package/lock 共 112 项输入逐字节比较，全部一致（忽略不应上传的 .DS_Store 和文档）。生产图片资源、3 个 NativeConfig Kotlin 文件、AndroidManifest、Gradle、Expo module config、模块 package/入口完整保留。

实际文件集合未发现 .git、node_modules、Android build/.gradle 缓存、APK、数据库、密钥容器、私人截图/录屏或健康数据目录。归档密钥扫描通过。检查是本地官方 archive inspect，不是云构建，不产生 EAS Build ID。官方入口参考 [EAS CLI 文档](https://docs.expo.dev/eas/cli/)。

## 7. 交付与人工验证

尚无新版 APK、构建时间、Build ID、APK SHA-256 或签名证书指纹。源码仍为未提交工作区，不能把 HEAD 声称为本轮完整源码 SHA。构建门禁状态为 BLOCKED_GIT_COMMIT。

正常开发环境完成归属核对与独立提交后，需确认最新工作区无额外变化，再依据全部门禁启动一次 Preview 构建；本轮没有启动。签名一致性、0.2.2 覆盖升级、SQLite/SecureStore 保留、原生权限/字体/前后台恢复继续依据 `ANDROID_MANUAL_ACCEPTANCE_023.md` 验收。任何真实 API 费用测试仍需用户明确同意。

## 8. 完整锁文件节点变化

本轮相对 Round 4 工作区：1371 → 1369 个锁文件节点，新增 0、移除 2、版本改变 66；直接依赖新增 0、移除 0，7 项版本声明变化。0.x 的 Expo 工具内部小版本变化来自官方父依赖约束；不存在 Expo SDK 或 RN 主线跨越。删除节点为 CLI 下 Zod 3 和 Jest preset 下重复的 RN polyfills。

| 锁文件路径（node_modules/ 前缀省略） | 更新前 | 更新后 |
|---|---|---|
| @babel/generator | 7.29.8 | 7.29.12 |
| @babel/helper-create-class-features-plugin | 7.29.7 | 7.29.12 |
| @babel/helper-create-class-features-plugin/node_modules/semver | 6.3.1 | 6.3.2 |
| @babel/helper-create-regexp-features-plugin/node_modules/semver | 6.3.1 | 6.3.2 |
| @babel/parser | 7.29.11 | 7.29.12 |
| @babel/plugin-transform-block-scoping | 7.29.11 | 7.29.12 |
| @babel/plugin-transform-runtime/node_modules/semver | 6.3.1 | 6.3.2 |
| @babel/traverse | 7.29.10 | 7.29.12 |
| @expo/config | 58.0.8 | 58.0.10 |
| @expo/fingerprint | 0.21.6 | 0.21.8 |
| @expo/inline-modules | 0.2.7 | 0.2.8 |
| @expo/local-build-cache-provider | 58.0.8 | 58.0.10 |
| @expo/modules-macros-linux-arm64 | 0.22.0 | 0.27.1 |
| @expo/modules-macros-linux-x64 | 0.22.0 | 0.27.1 |
| @expo/modules-macros-win32-arm64 | 0.22.0 | 0.27.1 |
| @expo/modules-macros-win32-x64 | 0.22.0 | 0.27.1 |
| @expo/prebuild-config | 58.0.16 | 58.0.18 |
| @expo/schema-utils | 58.0.2 | 58.0.3 |
| @noxcturnal/noxcturnal-darwin-arm64 | 0.1.9 | 0.1.11 |
| @noxcturnal/noxcturnal-darwin-x64 | 0.1.9 | 0.1.11 |
| @noxcturnal/noxcturnal-linux-arm64-gnu | 0.1.9 | 0.1.11 |
| @noxcturnal/noxcturnal-linux-arm64-musl | 0.1.9 | 0.1.11 |
| @noxcturnal/noxcturnal-linux-x64-gnu | 0.1.9 | 0.1.11 |
| @noxcturnal/noxcturnal-linux-x64-musl | 0.1.9 | 0.1.11 |
| @noxcturnal/noxcturnal-win32-arm64-msvc | 0.1.9 | 0.1.11 |
| @noxcturnal/noxcturnal-win32-x64-msvc | 0.1.9 | 0.1.11 |
| @react-native/asset-utils | 0.88.0 | 0.88.1 |
| @react-native/babel-plugin-codegen | 0.88.0 | 0.88.1 |
| @react-native/codegen | 0.88.0 | 0.88.1 |
| @react-native/community-cli-plugin | 0.88.0 | 0.88.1 |
| @react-native/debugger-frontend | 0.88.0 | 0.88.1 |
| @react-native/debugger-shell | 0.88.0 | 0.88.1 |
| @react-native/dev-middleware | 0.88.0 | 0.88.1 |
| @react-native/gradle-plugin | 0.88.0 | 0.88.1 |
| @react-native/js-polyfills | 0.88.0 | 0.88.1 |
| @react-native/normalize-colors | 0.88.0 | 0.88.1 |
| @react-native/virtualized-lists | 0.88.0 | 0.88.1 |
| babel-plugin-polyfill-corejs2/node_modules/semver | 6.3.1 | 6.3.2 |
| expo | 58.0.19 | 58.0.22 |
| expo-dev-client | 58.0.15 | 58.0.18 |
| expo-dev-launcher | 58.0.15 | 58.0.18 |
| expo-dev-menu | 58.0.11 | 58.0.12 |
| expo-file-system | 58.0.11 | 58.0.13 |
| expo-image-manipulator | 58.0.15 | 58.0.16 |
| expo-modules-autolinking | 58.0.15 | 58.0.16 |
| expo-modules-cli | 0.3.2 | 0.4.0 |
| expo-modules-core | 58.0.26 | 58.0.29 |
| expo-modules-jsi | 58.0.19 | 58.0.21 |
| expo-modules-macros | 0.22.0 | 0.27.1 |
| expo-sqlite | 58.0.14 | 58.0.15 |
| expo/node_modules/@expo/cli | 58.1.15 | 58.1.18 |
| expo/node_modules/@expo/cli/node_modules/@expo/router-server | 58.0.17 | 58.0.20 |
| expo/node_modules/@expo/log-box | 58.0.13 | 58.0.14 |
| expo/node_modules/@expo/metro-config | 58.0.17 | 58.0.20 |
| expo/node_modules/babel-preset-expo | 58.0.20 | 58.0.23 |
| expo/node_modules/expo-asset | 58.0.18 | 58.0.19 |
| expo/node_modules/expo-constants | 58.0.13 | 58.0.14 |
| expo/node_modules/ws | 8.22.0 | 8.22.1 |
| hermes-compiler | 260318099.0.4 | 260318099.0.5 |
| jest-expo | 58.0.12 | 58.0.13 |
| node-forge | 1.4.0 | 1.4.2 |
| noxcturnal | 0.1.9 | 0.1.11 |
| postcss | 8.5.31 | 8.5.32 |
| react-native | 0.88.0 | 0.88.1 |
| send/node_modules/encodeurl | 2.0.0 | 2.0.1 |
| serve-static/node_modules/encodeurl | 2.0.0 | 2.0.1 |

最终 package-lock.json SHA-256：`dea6a49cf894897a26b0983587a442c3d5b8e80724201ae5e8d3bcf5386e280b`。
