# 轻食记 0.3.28 Release 候选包 — 第 5A 批集成报告

日期：2026-11-14（Asia/Taipei）

最终状态：**RC_READY**。本报告仅表示候选 APK 已构建并通过静态、自动化和包内校验；不代表已完成真机升级验收或获准公开发布。

## 1. Git 与源码冻结

- 构建基线 Git HEAD：`95cf99d7b75d2e77ffa8e83d091681e63d7dba5b`。
- 构建前与构建后 HEAD 相同；修复均保持未提交。没有 reset、clean、stash、commit 或 push。
- 历史修复和测试保留在当前工作区。源代码有意保持 dirty；APK 的 Git 元数据表示基线 HEAD，并不单独代表工作树内容。
- 为纳入未提交内容且不归档工作区其他敏感目录，本次在临时 Git clone 中 checkout 上述现有 HEAD，再覆盖当前应用快照构建；没有创建新提交。用每文件 SHA 清单固定源码快照，并与 EAS 实际解包的构建目录逐项比较：651/651 文件存在，0 缺失、0 哈希不一致。
- 构建输入清单：[`ROUND5A_BUILD_SOURCE_SHA256.json`](ROUND5A_BUILD_SOURCE_SHA256.json)。归档共 651 个文件、39,914,530 bytes，规范化路径与 SHA-256 清单摘要为 `bba1e839053dc5fd170f36c34e9222e2f5a448886ce5e748b919abd0850add17`。清单包含根级 EAS allowlist 和 650 个应用文件。
- 清单中确认包含未提交运行时模块 `src/application/keySetupValidity.ts`、全部本轮运行时源码与资源，以及先前批次配置。构建归档没有测试目录（`__tests__` 由项目 EAS 忽略规则排除，测试已在本地执行）、`.env`、SQLite/数据库、用户照片、APK、keystore 或 Gradle 构建产物。
- 完整源码差异快照：[`ROUND5A_GIT_DIFF.patch`](ROUND5A_GIT_DIFF.patch)。它汇总 HEAD 到本工作区的跟踪文件差异和非忽略新增文本文件；patch 文件本身不包含在自身 diff 中。
- 构建后 `git diff --check` 通过。最终 `git status --short` 为 55 条：25 个已跟踪文件修改、30 个非忽略新增文件（包含本轮报告与证据）。APK 由仓库忽略规则排除在 Git 状态之外，但已在第 5 节记录路径、字节数和 SHA-256。

外部参考的 `next-build-version.md` 用于核对版本号与本机 EAS 路径。其中的“先提交”流程与本轮明确的“不提交 Git”要求冲突；本轮遵循用户当前要求，以现有 HEAD 加源码摘要生成候选包，没有提交。

## 2. 批次集成概况

| 批次 | 集成状态 | 说明 |
|---|---|---|
| 1A 健康档案 | FIXED | 适用性状态保留修复及测试在工作区；未重写公式。 |
| 1B 酒精过滤 | FIXED | 当前否定、多轮对话规则及测试保留。 |
| 1C 食谱一致性 | PARTIAL | 已知用料问题和本轮逐条确认问题已修；原始来源、部分语义和未注明用量仍有未核实项，维持原报告 PARTIAL，不将有限扫描说成全库语义认证。 |
| 2A 图片资源 | FIXED | 小缩略图优先使用缩略图 URI，主图/回退行为保留；原生设备内存效果仍待真机测量。 |
| 2B Android 权限 | APK 已验证 | 本轮新 Release APK 的实际合并 Manifest 和权限清单确认不含 SYSTEM_ALERT_WINDOW；见第 7 节。 |
| 3A Key 门闩性能 | DEFER | 只读评估结论保留；本轮没有缩短 Key gate。SEC-01 后由 4A 独立修复。 |
| 3B 启动/SQLite | 评估完成 | 维持其审查结论；未更改 FULL、secure_delete、Schema 或启动流程。 |
| 3C 渲染/图片性能 | DEFER | 没有将未验证的理论收益实施到稳定 UI。 |
| 4A Key 删除竞态 | FIXED | `keySetupValidity.ts` 及 Key 竞态修复、正式回归测试均纳入源码归档和 APK。 |
| 4B 结果快照 SQL | OPTIMIZED | 等价谓词优化在最终源码中；SQL 专项测试 5/5 通过。无 Schema/迁移变化。 |

历史批次的详细证据仍见各自的 ROUND 报告。

## 3. 版本和依赖一致性

版本从 0.3.27 / versionCode 43 升到：

- `health-ai-app/package.json:3`：`0.3.28`
- `health-ai-app/package.json:4`：`androidVersionCode: 44`
- `health-ai-app/package-lock.json` 的根包版本同步为 `0.3.28`。

正式应用身份保持 `com.aihealth.mvp`。近期 EAS build 列表未发现 0.3.28/44 冲突，本地版本来源仍为项目 `eas.json` 配置。Expo core `~58.0.22` 与 React Native `0.88.1` 未升级。发布准入时 `expo install --check` 曾报告 SDK 58 模块补丁版本不一致；按其推荐版本对齐 10 个 Expo 模块和 `react-native-safe-area-context`，重新安装 lockfile 后检查通过。这些修改不改 Expo SDK 主版本或 React Native 主/次版本。

Expo public config 的 preview 与 development 两种 APP_VARIANT 都解析成功：

- preview：0.3.28/44、`com.aihealth.mvp`；`EXPO_PUBLIC_INTERNAL_BUILD=false`、`EXPO_PUBLIC_SINGLE_REQUEST_TEST=false)，并阻止 SYSTEM_ALERT_WINDOW。
- development：内部诊断/开发变量仍按开发 profile 设置，且未阻止 SYSTEM_ALERT_WINDOW，未破坏开发调试配置。
- preview profile 为 internal distribution 的 APK 构建，没有调用 `eas submit`，也没有应用商店上传或设备安装。

## 4. 自动化检查

所有 AI/DeepSeek 行为使用 Mock；没有真实模型请求或真实 Key。全量 `npm run verify` 在最终源码与版本配置下执行成功。

| 检查 | 结果 |
|---|---|
| TypeScript `npm run typecheck` | PASS |
| ESLint `npm run lint` | PASS |
| 架构审计 `npm run audit` | PASS |
| Node 完整测试 | 771 项：769 pass、0 fail、2 skipped |
| Jest 完整测试 | 35 suites、357 tests passed |
| 密钥扫描 | PASS；扫描 427 个文件，未发现疑似 DeepSeek Key |
| 生产 Bundle 审计 | PASS；Bundle 2,918,534 bytes、Android 1,333 modules；未发现内部诊断构建标记 |
| Expo 配置解析 | preview 与 development 均 PASS |
| Expo SDK 依赖检查 | `npm run deps:check` PASS（版本对齐后） |
| 4B SQL 等价性专项 | 5 pass、0 fail；含历史 revision/重识别/追加照片/纠正账本场景 |
| `git diff --check` | PASS（构建前与最终检查） |

测试目录不进入发布归档是项目既有 EAS 忽略规则；其测试在本机全量执行，不构成运行时遗漏。

## 5. Release APK 构建

- EAS CLI：27.9.0；本机 Android Release 构建环境。
- 命令路径：`eas build --profile preview --platform android --local --non-interactive --freeze-credentials`，并以 `EXPO_NO_DOTENV=1`、preview 正式环境变量构建。
- 既有 EAS Android signing credential 安全读取；密钥本身未输出或归档。构建启用了 freeze credentials，没有修改签名配置。
- 构建类型为 Release APK；Gradle Release/arm64 原生任务成功，报告总 Gradle 阶段 135.6 秒。
- 本地构建通过 Git 元数据检查并将基线 HEAD 写入 APK。实际构建使用上述清洁 allowlist 和 dirty-tree 源码快照；逐文件 SHA 匹配结果见第 1 节。
- 新 APK：[`轻食记-0.3.28-vc44-release-arm64.apk`](../../health-ai-app/artifacts/轻食记-0.3.28-vc44-release-arm64.apk)
- 大小：60,658,762 bytes。
- SHA-256：`cc0dcca8002434b1ce2990ac75881d1bfb556549b3b7ce8d3caa477266f3e3f6`。
- 旧 0.3.27 APK 未覆盖，复核 SHA-256 仍为 `de851ee447c87c7f59dfd236e15e40c5fd05f3c357acc44dda542210ee92b261`。
- 构建日志中有非致命 R8/ProGuard 依赖信息（包括未匹配 keep rule、部分 ML Kit 元数据提示和 commons-codec Hex 重复定义提示）；Gradle 与 APK 产物任务成功。没有将这些提示记为“无警告”。

## 6. 新 APK 包内检查

针对复制后的候选 APK 本身执行 `apkanalyzer`、`apksigner`、`unzip` 和项目 `npm run verify:apk`：

| 项目 | 实际结果 |
|---|---|
| 包名 / 版本 | `com.aihealth.mvp` / 0.3.28 / versionCode 44 |
| Release profile metadata | `preview`；Git SHA `95cf99d7b75d2e77ffa8e83d091681e63d7dba5b`；`singleRequest=false |
| ABI | 仅 `arm64-v8a` |
| Android debuggable | `false` |
| 私有数据配置 | `allowBackup=false`；无 sharedUserId |
| 签名 | `apksigner verify` PASS，APK Signature Scheme v2 有效，单一 signer |
| 生产签名连续性 | SHA-256 证书摘要 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`，与旧 0.3.27 APK 相同 |
| SecureStore / SQLite / 照片模块 | APK DEX 中找到 `expo.modules.securestore`、`expo.modules.sqlite`、`expo.modules.phototemp`；包内有 `libexpo-sqlite.so`、`libappmodules.so` 及 `assets/index.android.bundle` |
| 内部诊断 | 内部 Bundle alias/生产 Bundle 审计通过；`EXPO_PUBLIC_INTERNAL_BUILD=false)。Release Manifest 非 debuggable，未声明 DevLauncher/DevMenu activity。APK 仍包含 expo-dev-client 相关库类（项目依赖），因此不能据此宣称库代码完全不存在；可见入口还需真机核查。 |

项目 `verify:apk` 的输出明确说明 Git SHA 元数据核验不独自证明来源，也不检查签名；本轮另外对实际 Release APK 做了上述签名校验，并将 SHA 清单与构建解包目录逐项核对。

## 7. 最终 Manifest 与权限对比

项目级 Manifest Merger 报告已归档：[`ROUND5A_MANIFEST_MERGER_RELEASE.txt`](ROUND5A_MANIFEST_MERGER_RELEASE.txt)。归档的生成主 Manifest 对 SYSTEM_ALERT_WINDOW 使用了 `tools:node="remove"`。最终 APK 的解析后权限清单为准：

- 旧 0.3.27 APK 有效声明 12 项权限。
- 新 0.3.28 APK 有效声明 11 项权限。
- 唯一差异：移除 `android.permission.SYSTEM_ALERT_WINDOW`。
- 相机、网络、相册权限保持：CAMERA、INTERNET、READ_EXTERNAL_STORAGE（maxSdk 32）、READ_MEDIA_IMAGES、READ_MEDIA_VISUAL_USER_SELECTED；ACCESS_NETWORK_STATE、ACCESS_WIFI_STATE 与其余现有权限也保留。
- 新 APK 没有新增有效权限。
- `npm run verify:apk -- preview 95cf99d7b75d2e77ffa8e83d091681e63d7dba5b <apk>` 通过。

本节验证针对最终 APK 的二进制 Manifest，不是仅由 Expo 配置推断。

## 8. 发布规则与兼容性

- AI 单次测试模式关闭；Release metadata 显示 `singleRequest=false`。
- 不增加全局 AI 授权、费用确认、额外请求或远程服务；没有真实 DeepSeek 调用。
- 4B SQL 谓词优化与专项等价性测试仍在 APK 源码中；无 SQLite Schema 或迁移修改。
- 包名相同、versionCode 递增、生产签名摘要相同，满足原应用进行覆盖升级的静态身份条件。没有在有真实数据的设备上安装；旧数据库、健康档案、Key 和照片的升级保留只能由第 5B 真机验收确认。
- 本次没有更改版本以外的应用身份或签名配置，没有清除用户数据库/照片，也没有提交或推送 Git。

## 9. 未解决问题与第 5B 真机清单

1C 报告中记录的部分食谱来源/语义不确定仍是 PARTIAL；不影响本轮构建，但需在发布说明中保留，不得声称 321 道食谱全部通过语义核验。

建议用户在独立验收设备上执行；本轮未安装、卸载或清理任何真实设备数据：

- 用 0.3.27 已有数据覆盖升级，核对旧餐食、照片、Key、档案、历史营养目标均保留。
- 首次建档、保存普通成年人档案，以及修改身高、体重、活动量后适用性状态保持。
- Key 设置成功/失败、删除、删除后重新保存；验证旧异步回调不能恢复旧 Key。
- 拍照识别、重新识别成功/失败、追加照片、纠正、取消与后台恢复；不进行真实付费模型基准。
- 调整摄入比例，并确认重新识别成功后允许重置比例、失败保留原餐食及调整。
- 单张和五张照片：缩略图/主图、大图、顺序、删除与返回。
- 酒精否定对话、明确请求鸡尾酒、连续对话限制，以及无候选时空结果。
- 农家一碗香及已修食谱的原料、教程、搜索和 AI 摘要。
- 历史餐食结果快照、数据库重启和后台/失败任务恢复。
- 系统设置中核对权限；确认正式版没有悬浮窗权限，拍照/相册/网络工作。
- 冷启动可交互时间、动画/滚动、五图打开/关闭的内存峰值与释放情况；用 Android Studio Profiler 记录，不以桌面静态结果替代真机数据。

## 10. 最终结论

**RC_READY**：当前候选 APK 已成功构建；自动化检查、源码快照、签名、身份、ABI、Release 标记、最终权限和必要原生模块均有本轮证据。新包路径与摘要见第 5 节。

这不是商店发布许可，也不是设备验收通过。下一步仅进入用户主导的第 5B 真机验收；本轮没有自动进入该批次。
