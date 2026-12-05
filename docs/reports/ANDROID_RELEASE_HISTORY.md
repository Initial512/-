# Android 构建与验收历史

> 历史版本说明：本册中用户填写 DeepSeek API Key、客户端直连和“正式包仍是 BYOK”的表述适用于当时的版本。现行正式版采用托管账号模式，用户无需填写 API Key，发布范围见[产品基线](PRODUCT_BASELINE.md)。

合并日期：2026-11-10；2026-11-25 增补内部发布入口；2026-11-28 增补 0.3.31–0.4.3 发布验收、APK-1 原稿及 0.3.17 历史产品基线。收录历史 APK 构建、静态/真机验收、早期发布合并册及真实 AI 测试计划。最新 APK 状态见 [APK 索引](ANDROID_APK_INDEX.md)。

本册保留原报告正文、结论和证据范围；只调整标题层级，并把报告间的 Markdown 链接改为本册锚点。历史测试结果只代表各自报告日期和基线，当前产品版本及发布状态以 [产品基线](PRODUCT_BASELINE.md) 与 [APK 索引](ANDROID_APK_INDEX.md) 为准。

<a id="vc73-build-and-signature"></a>

## 0.4.10 / vc73 原签名内部验收包

2026-12-04（Asia/Shanghai）在干净的隔离检出中用 EAS 本地构建，命令为 `eas build --platform android --profile hosted-internal --local --non-interactive --freeze-credentials`。原始构建会话记录显示，构建提交为 `f3cd785365a3a0a7e9a2f703428a2fa6035614ff`（`chore(android): prepare vc73 acceptance package`），父提交为 `3b741400895ba2d0f675dfb372d96df3516c56f1`。两者唯一差异是 `health-ai-app/package.json` 的 `androidVersionCode` 从 72 改到 73。

- **构建结果**。Gradle 执行了 `:app:minifyReleaseWithR8` 和 `:app:assembleRelease`，用时 2 分 21 秒。构建中 `expo-doctor` 为 19/20，SDK 依赖版本匹配项报错。EAS 本地构建成功。
- **产物复核**。0.4.10 / vc73，`com.aihealth.mvp`，仅 `arm64-v8a`，37,759,119 字节。ZIP 完整性、16 KiB 对齐和 APK v2 验签通过。证书 SHA-256 为 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`，与 vc72 一致。APK SHA-256 为 `ce183c41f2db749219211b7c109af2a807143acf6b8371d55845fb593d4d56f9`。 [vc73 APK](../../health-ai-app/artifacts/qingshiji-0.4.10-vc73-hosted-internal.apk)
- **源码归档**。2026-12-05 从父提交及版本改动重建了原 Git 对象。完整 SHA 与 APK 内嵌值一致，提交时间为 2026-12-04 18:57:08 +08:00，源码树为 `219ffe26af05b9836ff491a5b1e7117f1ba69a9b`。已在原先缺少该对象的独立克隆导入 bundle，并核对提交、父提交和版本差异。重新生成的固定源码清单包含 599 个文件，两次导出一致。 [Git bundle](../releases/vc73/source.bundle) · [固定源码清单](../releases/vc73/fixed-source-manifest.json) · [归档校验值](../releases/vc73/SHA256SUMS)
- **验收范围**。R8 映射、该包的完整客户端门禁和 K60 验收记录仍待补。

在含父提交的仓库根目录执行以下命令，即可导入归档分支。

```sh
git bundle verify docs/releases/vc73/source.bundle
git fetch --no-tags docs/releases/vc73/source.bundle refs/heads/archive/vc73-hosted-internal:refs/heads/archive/vc73-hosted-internal
```

<a id="vc69-build-and-signature"></a>

## 0.4.8 / vc69 原签名构建与 K60 覆盖验收

2026-11-29（Asia/Shanghai）使用 EAS CLI 27.11.0 在干净的隔离克隆中本地构建。冻结提交 `3105d308c71795e846b9b5527a547b968ccbface` 保存在本地 `codex/vc69-hosted-internal`，含注销清理修复、回归和版本字段。固定源码清单含 600 个文件，规范化摘要为 `d398281a7afbbc915c10259fbd882852974a46dad32f4ac34c5a9b463438abdb`。

- 完整客户端验证通过，Node 992 项通过、2 项跳过，Jest 47 套、510 项通过。类型、Lint、架构、源码清单、密钥扫描和两种 Bundle 审计通过。[客户端验证](../../health-ai-app/artifacts/vc69-hosted-internal-evidence/client-verify.log)
- `com.aihealth.mvp`、`0.4.8 / 69`、仅 `arm64-v8a`，归档大小 33,549,622 字节，APK SHA-256 `994e5f417883278a64eee883cb5d4c969f652ee214175d1d0a00a9492a1229d7`。`verify:apk` 和 APK v2 验签通过，发行证书与 vc68 一致。[产物核验](../../health-ai-app/artifacts/vc69-hosted-internal-evidence/apk-verification.log)
- `:app:minifyReleaseWithR8` 实际执行，APK 为 `debuggable=false`，DEX 的 R8 映射 ID 与归档映射一致。[校验证据清单](../../health-ai-app/artifacts/vc69-hosted-internal-evidence/evidence-sha256.txt)
- K60 从 vc68 覆盖成功，首次安装时间及原账号登录状态保留，设备 APK SHA-256 与归档一致。覆盖前后打开同一笔旧餐食均为 330 kcal，三项营养显示与大图取样画面一致。范围为一笔旧餐食抽样。[机主抽样对照](../../health-ai-app/artifacts/vc69-k60-acceptance/owner-checks.json)
- 测试用户 11 的已有未授权合成账号登录后只弹一次云同步确认，选择暂不开启。应用内注销后显示本机数据已清除，旧凭据登录返回 401。Android 冷启动回到登录入口。三次中断试跑的合成账号均经服务端停用。正式包依据应用提示和冷启动核对清理结果，SQLite 与照片目录的文件级验证见此前独立包。K60 已切回联网的机主首页。[正式包验收](../../health-ai-app/artifacts/vc69-k60-acceptance/evidence-sha256.txt) · [独立包验收](../../health-ai-app/artifacts/vc68-deletion-k60-evidence/device-checks.json)

<a id="vc68-build-and-consent"></a>

## 0.4.7 / vc68 原签名构建与首次云同步弹窗验收

2026-11-29（Asia/Shanghai）从冻结提交 `2b6ab65` 构建 `hosted-internal`。冻结提交包含单步云同步确认、两份回归测试及客户端版本字段。固定源码清单为 600 个文件，规范化摘要 `ceb35402295c5c798ecaa7b4891ca6e243aa0d1c92cf8d7d296dbed084dbfef0`。

- APK 为 `com.aihealth.mvp`、`0.4.7 / 68`、仅 `arm64-v8a`，大小 33,549,450 字节。SHA-256 为 `859f827967a35944a6b6544b3ea351fba87775206b5f92e197dc87760a3bb24c`。`verify:apk` 通过，APK v2 发行签名与 vc67 一致，`debuggable=false`。构建日志记载 `:app:minifyReleaseWithR8` 执行，APK 内 DEX 映射 ID 与归档一致。 [APK 索引](ANDROID_APK_INDEX.md) · [构建和静态核验证据](../../health-ai-app/artifacts/vc68-hosted-internal-evidence/evidence-sha256.txt)
- K60 独立 Android 用户 11 使用合成账号注册。完成建档并启用目标后，首页自然弹出「开启云同步？」和「暂不开启」「同意并开启」。选择「暂不开启」后可进入首页与饮食页，设置显示「未授权」。已有未授权账号登录、设置手动入口及实际同意授权仍待真机验收。 [首次弹窗](../../health-ai-app/artifacts/vc68-consent-ui-evidence/17-first-consent.png) · [验收摘要](../../health-ai-app/artifacts/vc68-consent-ui-evidence/acceptance-summary.json)
- ADB 复核设备已回到用户 0，用户 0 和用户 11 共用的已安装 APK SHA-256 与归档一致。测试报告记录合成账号注销后的登录返回 401。注销后及重启后的界面均显示本机清理提示和「重试读取」，本机清理尚未确认完成。机主用户在 vc68 下的登录和旧数据读回待复查。 [重启后页面证据](../../health-ai-app/artifacts/vc68-consent-ui-evidence/26-after-delete-relaunch.xml)

<a id="vc67-build-and-acceptance"></a>

## 0.4.6 / vc67 原签名构建与覆盖验收

2026-11-29（Asia/Shanghai）从干净检出的 `bb09265` 使用 EAS CLI 27.11.0 本地构建 `hosted-internal`。固定源码清单含 600 个文件，规范化摘要为 `041727dce53c4a47c23cda040037a055aa917c2d6651291cbc1395c4a1a49002`。客户端冻结前 `npm run verify` 通过，Node 992 通过、2 跳过，Jest 47 套／509 项通过。

- APK 为 `com.aihealth.mvp`、`0.4.6 / 67`、仅 `arm64-v8a`，大小 33,549,766 字节。APK SHA-256 为 `b247e3ef71cae1db096d0ac914163d049a76bb35747484e7947a06d413a7a586`。`verify:apk` 通过，v2 签名有效，发行证书 SHA-256 与 vc66 相同，为 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`。 [APK 索引](ANDROID_APK_INDEX.md) · [APK 校验日志](../../health-ai-app/artifacts/vc67-hosted-internal-evidence/apk-verification.log)
- Gradle 实际执行 `:app:minifyReleaseWithR8`。归档 APK 的 `debuggable=false`，DEX 中的 Release R8 映射 ID 与归档映射一致。映射 70,698,243 字节，SHA-256 为 `9649e2b3f995dcbc2f3f65f5f4cc86284e69d6a675cb3c5ef605765eb22a06e1`。 [构建日志](../../health-ai-app/artifacts/vc67-hosted-internal-evidence/eas-build.log) · [证据摘要](../../health-ai-app/artifacts/vc67-hosted-internal-evidence/evidence-sha256.txt)
- K60 原地覆盖 vc66 成功。独立复核已安装 APK 摘要与归档一致。设备报告记录两次冷启动、原账号、联网、旧数据及大图抽样、补充说明入口、食谱和云同步页面通过。覆盖时没有创建 AI 任务。首次云同步告知弹窗及真实旧库全库完整性待验。
- 另一个旧餐食样本在 vc66 已出现识别失败和照片不可用，覆盖后记录保留。据独立生产只读报告，该餐唯一匹配，原图备份记录为 0。本机照片状态和任务错误原因仍无直接证据。
- 隔离包的合成 SQLite `17 → 18`、文件级备份恢复和 15 项食谱原生检查通过。K60 独立 Mock 验收已覆盖相机、相册、补充说明以及冷启动按原操作 ID 恢复。这些结果对应隔离环境及合成资料。

## 2026-11-28 增补收录报告

- [轻食记 0.3.31 内部验收与归档](#report-qingshi-0-3-31-acceptance) — `docs/reports/QINGSHI_0.3.31_ACCEPTANCE.md`；锚点：`report-qingshi-0-3-31-acceptance`
- [轻食记 0.4.0 发布集成记录（构建阶段）](#report-qingshi-0-4-0-release-integration) — `docs/reports/QINGSHI_0.4.0_RELEASE_INTEGRATION.md`；锚点：`report-qingshi-0-4-0-release-integration`
- [轻食记 0.4.0 PostgreSQL 专项验证](#report-qingshi-0-4-0-postgresql) — `docs/reports/QINGSHI_0.4.0_POSTGRESQL.md`；锚点：`report-qingshi-0-4-0-postgresql`
- [轻食记 0.4.0 最终功能验收与内部发布记录](#report-qingshi-0-4-0-final-acceptance) — `docs/reports/QINGSHI_0.4.0_FINAL_ACCEPTANCE.md`；锚点：`report-qingshi-0-4-0-final-acceptance`
- [轻食记 0.4.1 发布集成验收](#report-qingshi-0-4-1-release-integration) — `docs/reports/QINGSHI_0.4.1_RELEASE_INTEGRATION.md`；锚点：`report-qingshi-0-4-1-release-integration`
- [轻食记 0.4.1 PostgreSQL 与同步验收](#report-qingshi-0-4-1-postgresql) — `docs/reports/QINGSHI_0.4.1_POSTGRESQL.md`；锚点：`report-qingshi-0-4-1-postgresql`
- [轻食记 0.4.1 真机验收](#report-qingshi-0-4-1-device-acceptance) — `docs/reports/QINGSHI_0.4.1_DEVICE_ACCEPTANCE.md`；锚点：`report-qingshi-0-4-1-device-acceptance`
- [轻食记 0.4.2 最终集成记录](#report-qingshi-0-4-2-release-integration) — `docs/reports/QINGSHI_0.4.2_RELEASE_INTEGRATION.md`；锚点：`report-qingshi-0-4-2-release-integration`
- [轻食记 0.4.2 真机验收记录](#report-qingshi-0-4-2-device-acceptance) — `docs/reports/QINGSHI_0.4.2_DEVICE_ACCEPTANCE.md`；锚点：`report-qingshi-0-4-2-device-acceptance`
- [轻食记 0.4.3 / vc61 发布验收](#report-qingshi-0-4-3-release) — `docs/reports/QINGSHI_0.4.3_RELEASE.md`；锚点：`report-qingshi-0-4-3-release`
- [轻食记 0.4.3 Android 冷启动专项（2026-11-26）](#report-qingshi-0-4-3-cold-start) — `docs/reports/QINGSHI_0.4.3_COLD_START.md`；锚点：`report-qingshi-0-4-3-cold-start`
- [APK-1 Master ARM64 内部验收包构建报告](#report-apk-1-arm64-internal-build) — `health-ai-app/docs/reports/apk-1-arm64-internal-build.md`；锚点：`report-apk-1-arm64-internal-build`
- [轻食记产品基线：0.3.17](#report-product-baseline-0-3-17) — `docs/reports/PRODUCT_BASELINE.md`；锚点：`report-product-baseline-0-3-17`

## 0.4.3 / vc61 原签名归档

2026-11-26 从冻结提交 `7abd0dd` 使用本地 Gradle 构建 0.4.3 / vc61，并用原发行 keystore 本地签名。已在 K60 从 vc59 覆盖安装、验证完整回归和合成账号同步备份。机主 11 月 23 日旧餐食按历史基线不足记录，无需重建。vc59、vc60 原归档保留。 [0.4.3 发布验收](#report-qingshi-0-4-3-release)

## 0.4.1 / vc55 最终内部候选

2026-11-26 使用干净检出 `47b9f5a54e3d23b84b0bec332e55e905c4a746d6`，通过 EAS CLI 27.11.0 本地 `build --platform android --profile hosted-internal --local --non-interactive --freeze-credentials` 构建。成品 35,917,316 字节，SHA-256 `5dd1745aed52e79f8da289354cdab7c602a4e2d941044b3d7699d5945c5ff2df`。静态校验通过，`com.aihealth.mvp` / `arm64-v8a`，签名证书 SHA-256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`。K60 原签名覆盖安装，首装时间保留。机主线上会话待验。 [APK 索引](ANDROID_APK_INDEX.md) [设备记录](#report-qingshi-0-4-1-device-acceptance)

同日 vc54 来自 `503e45f`，原签名覆盖安装及专用账号冷启动通过，35,917,564 字节，SHA-256 `aef2d89f5df862a7f9706226b4d962457a766763439dac69255911ec162d4007`。设置页随后追加三笔提交，vc55 接替 vc54，认证和同步实现相同。

## 0.4.1 / vc53 内部候选

2026-11-26 从干净的 `ac48720` 本地执行 EAS `hosted-internal` 构建一次。沿用发行签名，`com.aihealth.mvp` / `arm64-v8a`，35,910,124 字节，SHA-256 `76348c5ab65744471f97b10ace228560bbba2e00a9ea0a7139e4a0eb1deeff77`。通过 `verify:apk`、`apksigner`、`aapt2` 和 ZIP 完整性检查。K60 从 vc52 保留数据覆盖安装。设备部分通过。商店发布、Git Push、香港部署及生产迁移均未执行。

- [APK 索引](ANDROID_APK_INDEX.md)
- [0.4.1 发布集成与逐项核对](#report-qingshi-0-4-1-release-integration)
- [K60 验收](#report-qingshi-0-4-1-device-acceptance)
- [隔离 PostgreSQL 验收](#report-qingshi-0-4-1-postgresql)

## 当前增补：0.4.0 / vc51 内部稳定候选

- 产物与静态/覆盖安装证据：[0.4.0 发布集成记录](#report-qingshi-0-4-0-release-integration)。
- 数据库专项：[PostgreSQL 423 项及 `0013` 迁移验证](#report-qingshi-0-4-0-postgresql)。
- 当前真实功能验收：[0.4.0 最终验收记录](#report-qingshi-0-4-0-final-acceptance)。

该候选为 `hosted-internal`，不是商店正式发布。本轮沿用已构建 APK，不重复构建、不自动 Push。

## 收录报告

- [构建与发布合并册](#report-build-and-release) — `build-and-release.md`
- [测试与验收合并册](#report-test-and-acceptance) — `test-and-acceptance.md`
- [UX-2 Android 真机验收](#report-ux-2-android-acceptance) — `ux-2-android-acceptance.md`
- [UI-FINAL Android 内测验收准备](#report-ui-final-android-acceptance) — `ui-final-android-acceptance.md`
- [APK-1.1 Android 0.3.7 本地构建与真机验收报告](#report-apk11androidacceptance) — `APK_1_1_ANDROID_ACCEPTANCE.md`
- [APK-1.1 收口与真实 AI 小样本验收方案](#report-apk11realaitestplan) — `APK_1_1_REAL_AI_TEST_PLAN.md`
- [FIX-1 FINAL Android 真机回归验收报告](#report-fix1finalandroidacceptance2026-11-08) — `FIX1_FINAL_ANDROID_ACCEPTANCE_2026-11-08.md`
- [ANDROID-ACCEPTANCE-041：轻食记 0.3.12 独立内测版真机验收](#report-android0312dualpackageacceptance) — `ANDROID_0_3_12_DUAL_PACKAGE_ACCEPTANCE.md`
- [轻食记 0.3.12 / vc28 单次请求内测 APK 构建报告](#report-apk0312singlerequestbuildreport) — `APK_0_3_12_SINGLE_REQUEST_BUILD_REPORT.md`
- [BUILD-METADATA-FIX：Android 构建元数据缺失修复](#report-buildmetadatafix2026-11-09) — `BUILD_METADATA_FIX_2026-11-09.md`
- [EAS CLI 本机环境排查](#report-easclienvironmentaudit2026-11-09) — `EAS_CLI_ENVIRONMENT_AUDIT_2026-11-09.md`
- [轻食记 0.3.16 — 正式版 APK 构建与交付报告](#report-release0316productionbuild) — `RELEASE_0_3_16_PRODUCTION_BUILD.md`
- [轻食记 0.3.17 — 正式版 APK 构建报告](#report-release0317productionbuild) — `RELEASE_0_3_17_PRODUCTION_BUILD.md`
- [轻食记 0.3.18 — 正式版 APK 构建报告](#report-release0318productionbuild)
- [轻食记 0.3.19 — 正式版 APK 构建报告](#report-release0319productionbuild)
- [轻食记 0.3.20 — 正式版 APK 构建报告](#report-release0320productionbuild)
- [轻食记 0.3.21 — 正式版 APK 构建报告](#report-release0321productionbuild)

---

<a id="report-build-and-release"></a>
## 构建与发布合并册

<a id="report-build-and-release-构建与发布合并册"></a>

本册汇总 2026-10-30 至 2026-11-03 的 Android 构建记录；其中最早的 0.2.0 preview 云构建完成于 2026-10-29 20:10:44，因属同一 Wave 1 序列，一并收录。

当前版本与状态不以此处结论为准，以 `../../项目进度与交接.md` 与 `../../README.md` 为准：进度文件（2026-11-04）记 0.2.9 / versionCode 14、HEAD `2c91cbc`、构建方式 EAS CLI 27.3.0 `preview --local`；README 仍写 0.2.3 / 8。两份权威文件本身不一致，本册不改写，只按原报告照录历史快照。

原报告归档到 `../../_archive/md-cleanup-2026-11-05/`。本次仅新建本文件，未移动、修改或删除任何原件；所有 Build ID、字节数、SHA-256 均逐字照录原报告，未重新计算。

<a id="report-build-and-release-一-收录来源"></a>
### 一、收录来源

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

<a id="report-build-and-release-二-构建记录总表"></a>
### 二、构建记录总表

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

<a id="report-build-and-release-三-分项说明"></a>
### 三、分项说明

<a id="report-build-and-release-3-1-0-2-0-eas-云-preview-c532f41c"></a>
#### 3.1 0.2.0 · EAS 云 preview（`c532f41c`）

- 分支 `round4/wave1`，提交仅含 `src/application/keySetup.ts`、`src/infrastructure/deepseek/client.ts`、`__tests__/keySetup.test.ts`、`WAVE1_PREBUILD_REVIEW.md`，其他工作未暂存。
- 归档使用 `EAS_NO_VCS=1`：常规预览会把 `.git` 浅克隆对象中的 376 个证据文件（含 157 个截图/录屏）带入，无法上传；无 Git 模式的实际归档为 74 个文件，与提交内容逐项 SHA-256 一致，证据目录为空目录，归档不含 `.git`、依赖、数据库、安装包、环境文件或密钥。
- 服务端 Git SHA 字段 **NOT_VERIFIED**，Build message 写入完整 SHA 仅作辅助标识；不能声称服务端独立认证了 SHA。
- 构建前：`npm run verify` PASS（171/171、密钥扫描 295 文件）；`expo install --check` FAIL（5 个已知补丁不匹配）；Doctor 19/20。
- 产物验证：`unzip -t` 通过；APK 二进制清单为 `com.aihealth.mvp / 0.2.0 / 5`、`allowBackup=false`、未设置 `debuggable`；下载 HTTP 200，签名证书指纹与 0.1.3 一致。
- `EXPO_PUBLIC_INTERNAL_BUILD=false` 由 preview profile 提供；内部危险入口在真机不可见及执行保护为 **NOT_VERIFIED**；17 项验收全为 NOT_TESTED，未安装。
- 首次 CLI 尝试因临时检出找不到本地依赖而于上传前终止；以指向原工作区依赖的临时链接解决本地配置解析，重新预览确认链接与依赖未上传后才提交任务。
- 17 项验收覆盖：0.1.3→0.2.0 覆盖安装与餐食/照片/档案/目标/Key 保留、新装 W1→W3 与稍后建档、F-01 不可靠图不显示"食物已识别"、1×/1.3×/2× 字体与首页 dock、返回栈、无 Key 拍照只排队、费用确认与排队数量、Key 错误/重测/删除、连点单请求、删除餐食、记录页日期筛选、相机权限拒绝、TalkBack、Preview 危险入口隐藏、深色与减少透明。全部 NOT_TESTED。
- 已知 P1 风险：5 个 Expo/RN 补丁落后（本轮未升级）；替换 Key 时若 SecureStore 与 SQLite 之间发生极端进程中断，新 Key 保持暂停但旧 Key 不保证可恢复。

<a id="report-build-and-release-3-2-nativeconfig-原生模块快照与-autolinking"></a>
#### 3.2 NativeConfig 原生模块快照与 autolinking

- 本地模块 `modules/native-config`，无第三方原生依赖、未改 Android `configChanges`：`NativeConfigPackage.kt` 注册 Activity 的 create/resume/pause/destroy 与 Application 的 `configurationChanged`；`NativeConfigState.kt` 为进程级 object，保存原生进程 ID、Activity / 生命周期 / 恢复 / 配置序号；`NativeConfigModule.kt` 在主线程复制 `Resources.Configuration`，快照含字体比例与上述序号。
- JS 侧 `src/infrastructure/config/nativeConfig.ts` 校验版本、字段、前台状态、有效期、请求标识与序号单调性；模块缺失时返回"未知"，不退回 Dimensions，保持 fail closed。`composition.ts` 只注入 reader，未改 v4 schema、费用授权、Key 实例、预算、`delivery_uncertain` 或 DeepSeek 协议。
- 可信边界：快照只证明原生主线程采样当时 Activity 处于监听器观察到的 resumed 且读到该配置，不保证之后不会立即再变；JS fetch 与 Android 生命周期不是原子事务，不能宣称原生/JS/HTTP 原子性或跨崩溃 exactly-once。
- 失效规则：pause / destroy 使旧许可失效；Application 配置变化与"无重建的配置变化"同样递增配置序号；Activity 重建保留进程 ID 与新 Activity 序号；整进程重启后首次不匹配事件拒绝并建立新基线，只有更大恢复序号且配置不变的前台恢复才可清除 blocked。
- 拒绝条件：监听器漏注册、首次读取未观察到 create/resume、无当前 Activity、错 Activity、非 resumed、读取失败时，快照无效或 reader 返回 null，自动发送一律拒绝；网络与到期事件不能清除 blocked。
- 验证：`npm run verify` 217/217（0 skipped / TODO）；新增 6 项 TS 回归（正常恢复、1→1.3→2、Activity 重建但 JS 存活、JS 重建、进程重启、并发网络、读异常、旧响应/进程不匹配/序号倒退等）。**未执行 Kotlin 代码，不冒充 Android 单元测试**。
- `expo-modules-autolinking resolve --platform android --json` 与 `verify --platform android` 均 PASS，发现 `@ai-health/native-config` 及 `NativeConfigModule`、`NativeConfigPackage`；Gradle 配置静态检查与已安装 Expo 模块的 `com.android.library` + `expo-module-gradle-plugin` 一致。
- 环境限制：JDK 21.0.13 可用，但无 Android SDK 与 Gradle/Kotlin 工具链，未下载工具、未编译；本机无 APK/AAB/AAR/dex/class，不能确认 ABI、R8 或安装行为。结论 **BUILD BLOCKED**，不宣布 BUILD READY。
- 归档规则：`.gitignore` / `.easignore` 为模块 Android 子目录增加精确包含规则，已验证 Kotlin、Gradle、Manifest 被包含而生成的根 `android/` 仍排除；`docs/native-config/source-audit.json` 记录字节数、SHA-256 与"未编译"状态。

<a id="report-build-and-release-3-3-0-2-0-隔离-native-test-包-256fb26b"></a>
#### 3.3 0.2.0 · 隔离 native-test 包（`256fb26b`）

- 基线：提交 `7062ee7d5c19e655b6d93518387a8d429f42243e`，54 个明确路径，无 `add -A`、无历史改写或推送；白名单临时导出，无 Git 仓库；`EAS_NO_VCS=1` 归档 81/81 文件、合计 2,214,965 字节，规范化清单 SHA-256 `34458984a06b53a2620cf1d8cc91959f8525c839761a1fd2aaa8110b9832712d`（清单哈希，非压缩包字节哈希）。
- 隔离方式：`eas.json` 新增 `native-test`（internal、APK），动态 `app.config.cjs` 在该 profile / `APP_VARIANT` 下使用 `com.aihealth.mvp.nativeconfigtest`、显示名"AI健康·原生隔离测试"、`allowBackup=false`；沿用 0.2.0/5，不占用正式 0.2.1/6。独立 applicationId 对应独立 UID、数据目录与 SecureStore，不能覆盖正式包。
- 费用安全双层：Kotlin 常量从 `Context.packageName` 取实际包身份，测试身份强制内置 Mock、不接受 transport 注入覆盖，身份未知即拒绝；测试 Manifest 显式移除 INTERNET，同时移除 CAMERA、RECORD_AUDIO、外部存储、SYSTEM_ALERT_WINDOW、VIBRATE。隔离界面仅提供快照、合成任务、到期检查、模拟网络恢复与请求计数，无 Key 输入或照片选择。
- 构建：命令 `EAS_NO_VCS=1 APP_VARIANT=native-test eas build -p android --profile native-test --no-wait`，EAS CLI 27.1.0；实际 profile 为 native-test，日志中的 "preview" 是环境变量集合名称而非 profile。创建 13:12:15、完成 13:22:04，Gradle `:app:assembleRelease` BUILD SUCCESSFUL，用时 9 分 5 秒，仅一次云构建。
- 产物：下载 HTTP 200（首次 Python urllib 403，curl 成功，未额外重建）；APK 清单实为独立包名、0.2.0/5，无 INTERNET 及上述危险权限，保留 ACCESS_WIFI_STATE、ACCESS_NETWORK_STATE、USE_BIOMETRIC、USE_FINGERPRINT 与 DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION。
- 审计：日志含 `:ai-health-native-config:compileReleaseKotlin`；DEX 中 `Ljw1;` 含 `NativeConfig`/`applicationId`/`getSnapshot`，注册表 `Ltj0;` 同时引用模块类与 `NativeConfigPackage`，证明已打包注册，不等于设备调用成功；Hermes bundle 检出 `native-test-mock`。界面计数仅本次 JS runtime，JS 重建后归零，不能当跨 runtime 审计总数。
- 构建前置：`npm run verify` 220/220（原 217 全保留）；新增隔离回归验证独立包名、移除 INTERNET、preview 原配置不变，实际 client 在测试身份下传入有效形态凭据、注入 fetch、移除环境变量后仍为真实 fetch 0 次、Mock 2 次，未知原生身份请求 0 次。
- 人工验收关注点：先只读快照核对字体比例与原生 token；首次未知基线不发模拟请求；字体 1→1.3→2 的变化事件不新增请求，字体不变的正常后台→前台可处理合格任务；未知授权任务在到期、模拟网络、多次前台恢复中均不得处理；配置变更与模拟网络同时发生时门禁不得绕过。模拟网络状态与设备实际联网无关，测试包无 INTERNET 权限，不能用于真实 DeepSeek 或真实网络重试。
- 仍为 BUILD BLOCKED 的部分：正式 0.2.1；原生运行时加载、OEM 回调顺序、字体表现、低内存、TalkBack、实际安装启动均 NOT_TESTED。

<a id="report-build-and-release-3-4-0-2-1-集成-preview-2660ebd0"></a>
#### 3.4 0.2.1 · 集成 Preview（`2660ebd0`）

- 前置：用户确认隔离 APK 人工测试通过并批准正式包名构建；提交 `5e443511acd6156fbb2eab2caf594abaff7f834e`；`npm run verify` 243/243（新增 3 项 Mock/resolver 回归，保留原 240 项）；Doctor 19/20（唯一失败仍是 5 个补丁）；在线 Expo 兼容检查仍为 5 项不匹配（expo 58.0.19→~58.0.21、expo-dev-client 58.0.15→~58.0.17、expo-file-system 58.0.11→~58.0.13、expo-image-manipulator 58.0.15→~58.0.16、react-native 0.88.0→0.88.1），未升级依赖或锁文件。
- 隔离排除：非 native-test 的 Metro resolver 使用 `productionTransportGate` 与空入口，未打包隔离页面、合成任务与 Mock transport；混入隔离 `APP_VARIANT` 时直接拒绝配置；正式 Hermes bundle 未检出 `native-test-mock`、合成创建或模拟请求标记。
- 归档：85/85 文件、2,230,979 字节，全部匹配提交；规范化清单 SHA-256 `afd99ca0dc237b34087ea29ff0cb1b12742faef4bd54f92b0c35bc01d5529c2f`；服务端 Git SHA **NOT_VERIFIED**。
- 构建：CLI 27.1.0，preview / INTERNAL / APK，`--freeze-credentials` 使用原正式远程凭据 `FS8WUE-ZCK`；15:04:19 创建、15:14:38 完成，BUILD SUCCESSFUL in 9m 10s，无失败重建；下载 HTTP 200。
- 范围与不变量：保留 CR-HOME-NAV-01（记录/拍照/我的三个独立玻璃圆按钮与来源 Sheet）与 CR-PROFILE-01（五步、生日 native picker、BMI、活动、目标确认）；原生配置 Kotlin、逐任务同意、Key 实例、预算、`delivery_uncertain`、营养公式与 DeepSeek 协议均未改；SQLite schema 仍为 v4。
- 产物核对：APK 清单 `com.aihealth.mvp / 0.2.1 / 6`；`allowBackup=false`、无 `debuggable`、无 `sharedUserId`；1,185 条目 CRC 全通过；证书指纹与 0.1.3 / 0.2.0 一致，独立加密验证 NOT_VERIFIED；日志含 NativeConfig 与 datetimepicker 的 `compileReleaseKotlin`/`JavaWithJavac`；DEX 注册与"记录这一餐"、五步标题等 UI 字符串均存在；`EXPO_PUBLIC_INTERNAL_BUILD=false` 生效但入口隐藏效果 NOT_VERIFIED；设备运行与覆盖安装 NOT_TESTED。
- 权限面：APK 保留既有 Expo 依赖合并的 CAMERA、INTERNET、旧式读写存储、SYSTEM_ALERT_WINDOW、VIBRATE、网络状态与生物识别声明，原生配置模块未新增权限；声明不等于已授权或已调用，报告把 dev-client / 权限裁剪留到后续发布前审查，本轮不再构建。
- 人工验收 9 组：覆盖安装与数据保留、首页三按钮与来源面板、五步档案与目标、字体/窄屏/软键盘/返回手势/TalkBack/深色、D-01 配置门禁、费用安全与重复领取、真实任务授权与费用、原生模块与日期选择器运行、Activity / JS / 进程重建边界；全部 NOT_TESTED，构建成功不替代运行时通过。

<a id="report-build-and-release-3-5-0-2-3-本地-release-与被取消的云构建"></a>
#### 3.5 0.2.3 · 本地 Release 与被取消的云构建

- 基线：分支 `ui/qingshi-redesign`，原始与构建 HEAD 均为 `5f95f994273142f5f62d3758dec9daa5968ee427`（用户正常终端提交）；开始时工作区有 `ANDROID_MANUAL_ACCEPTANCE_023.md` 文档变更，工具报 `dirty=true`，报告未把全工作区声称为与 SHA 完全一致。官方 archive inspect 的 122 个输入文件逐字节等于该 HEAD，验收文档被 ignore 排除；package/lock 未被 prebuild 改写。
- 追溯哈希：`package-lock.json` `dea6a49cf894897a26b0983587a442c3d5b8e80724201ae5e8d3bcf5386e280b`；122 文件源码快照 `source-snapshot.tar` `96ed179d0557ae57ddb57f535dab8b34886b1a2651f5f3353d8ba7f6baaf961a`；路径→哈希清单 `f0c4ae24756964380364eebe36b9fcca521f8540a2ae82fb4fd189af61a19e07`；构建前工作区 diff `d42dd267abf9b8088574a0e67040fc05ec2d4b097eeb448f10fbd8591c544a05`；54 个临时生成原生文件清单 `9728cbb338397bf051ead619a375883ad42abde28b0176d04dec3464c9a5f367`。
- 环境与流程：EAS CLI 27.3.0、Temurin 21.0.13、Android SDK `/Users/initial512/Android/sdk`、Gradle 9.4.1、build-tools 37.0.0；`preview --local` 在临时副本 prebuild 后执行 `gradlew :app:assembleRelease`，`EAS_NO_VCS` 未设置，正常读取 Git，未绕过 `.git` 权限，未新建或导出 keystore。项目遗留 `android/app/build.gradle` 仍为 0.2.1/6 且其 `debug.keystore` 证书为 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`，与正式包不同，因此未直接编译该目录；构建前后 `app/build.gradle`、`settings.gradle`、`gradle.properties`、`AndroidManifest` 的 SHA-256 一致。
- 重试：首次在原流程 R8 阶段出现 `Gradle daemon disappeared`，退出 1、无 APK；daemon 日志显示复用了上午构建的旧进程并有 512MiB Metaspace 不足告警，报告注明"不能据此完全证明根因"。随后只调整进程参数（`org.gradle.daemon=false`、workers=2、parallel=false、`-Xmx4096m`）重试一次，15:22:54.606 开始、15:25:53.472 最后写入，BUILD SUCCESSFUL in 2m 29s；未改业务源码、依赖、签名、R8 或 Gradle 配置。
- 产物与门禁：第 2 节所述 106,645,492 字节 APK；`npm run verify` 323 项（Node 313 + RN UI 10），Expo install `Dependencies are up to date`，Doctor 20/20，`npm audit --omit=dev` 13 moderate、0 high/critical，autolinking PASS，`git diff --check` PASS；APK 内无疑似 `sk-` Key、数据库、keystore、credentials 或 Git 文件，含 Hermes bundle；NativeConfig 有 `compileReleaseKotlin` 与 DEX 标识。
- 云构建：用户改为本地流程前，曾按前一指令启动 `8621ec8e-1365-4792-8072-f96f858d33d9`，收到新指令后 cancel 返回 `Build canceled`；本地交付没有采用云构建产物。覆盖安装仅具备必要条件（同包名、同证书、versionCode 7→8），SQLite / 照片 / 档案 / 目标 / SecureStore 实际保留为 **MANUAL_REQUIRED**。
- 追溯限制：源码对应关系依据输入快照、过程日志与最终 APK 哈希，不是 APK 内独立签署的源码证明；本地工具因验收文档改动报 `dirty=true`，不能把整个工作区宣称为与 SHA 完全一致。
- 证据目录：`docs/releases/local023` 保存成功/失败日志、测试、Doctor、audit、autolinking、签名与元数据、构建前完整 diff、源码快照及哈希清单，不含 keystore；该目录被 EAS docs ignore 排除，不属于生产构建输入。

<a id="report-build-and-release-3-6-0-2-3-集成发布与-git-阻断-无构建"></a>
#### 3.6 0.2.3 · 集成发布与 Git 阻断（无构建）

- 集成报告（`INTEGRATION_RELEASE_023_REPORT.md`）：HEAD 仍为 `48c0e1394a89e2bed40d3f5b930ce894dfbb0ec7`，0.2.3 版本、UI 测试、Jest 配置与归档规则均为未提交工作区修改；曾尝试建 Round 4 提交，但环境禁止写 `.git/index`（`Operation not permitted`）。自动化 323 项通过，密钥扫描 546 个文本文件 PASS，归档扫描 656 个文本文件 PASS。
- 阻断原因一：联网 `expo install --check` 退出码 1，列出 7 项期望版本：expo 58.0.19→~58.0.22、expo-dev-client 58.0.15→~58.0.18、expo-file-system 58.0.11→~58.0.13、expo-image-manipulator 58.0.15→~58.0.16、expo-sqlite 58.0.14→~58.0.15、react-native 0.88.0→0.88.1、jest-expo 58.0.12→~58.0.13；未擅自升级。
- 阻断原因二：`npm audit` 48 项（1 low、44 moderate、3 high、0 critical），`--omit=dev` 16 项（1 low、12 moderate、3 high、0 critical）；high 涉及 `@expo/cli` / `zod` 与 `node-forge`，自动修复建议含 Expo 主版本降级，判定不能安全自动应用。
- 归档：首次 inspect 发现 EAS 以仓库根为归档根，旧 `.easignore` 把 PRD、技术设计、项目进度、`.kiro`、历史设计/构建证据带入（233 文件、7.1 MB）；修正后为 122 文件（应用 120 + 根控制文件 2）、4.1 MB，排除 `.git`、node_modules、SQLite、APK/AAB、密钥容器、截图录屏、私人健康数据与 Android 构建缓存；autolinking 发现 `@ai-health/native-config@0.1.0`。
- Git 阻断报告（`RELEASE_023_BUILD_REPORT.md`）：同 HEAD `48c0e139…`、暂存区为空；`.git` 为只读的会话策略，索引属主正确、模式 644，无显式 ACL，未再次写索引、未用 sudo/chmod/删除 index；待提交集合为 13 个文件，给出正常终端两步命令；本轮无新 Build ID、构建时间、APK 路径/哈希/签名或对应源码 SHA。
- 该报告另记录依赖修复后的残余复核：`npm audit` 46 项（1 low、45 moderate、0 high、0 critical）、`--omit=dev` 13 项 moderate、0 high/critical；glob / minimatch / deepmerge 三类根 advisory 被归为受控构建/测试工具输入，未发现可利用的 Android 运行时路径。其页首更新说明用户已提交 `5f95f99…`，云构建启动后被取消，最终改本地构建。
- 版本配置：`package.json` 为唯一版本源，`app.config.cjs` 与 `src/app/version.ts` 同源读取，Expo public config 解析为 0.2.3 / 8 / `com.aihealth.mvp`；未改 SQLite schema、SecureStore 格式、EAS 项目 ID 或签名配置。
- 测试栈体积：新增 5 个开发依赖（Jest 30、jest-expo 58、RNTL 14、test-renderer 1、Jest 类型），锁文件由 781 增至 1,371 个 package 节点（+590），未增加生产依赖；报告将其列为后续维护决策信息，未因此回退测试方案。

<a id="report-build-and-release-3-7-各版本门禁对照"></a>
#### 3.7 各版本门禁对照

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

<a id="report-build-and-release-四-演进与取代关系"></a>
### 四、演进与取代关系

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

<a id="report-build-and-release-五-遗留风险与未验证"></a>
### 五、遗留风险与未验证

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
| 0.2.3 local | `ANDROID_MANUAL_ACCEPTANCE_023.md` | MANUAL_REQUIRED | 0.2.2→0.2.3 数据与 SecureStore、权限、字体、Qingshi 动画 |
| 0.2.3 云构建 | 无 | 已取消，无验收对象 | — |

<a id="report-build-and-release-六-口径不一致"></a>
### 六、口径不一致

以下仅列原文确有冲突处，均保留双方原话。

1. **0.2.3 云构建是否曾启动**（原报告口径不一致）。`INTEGRATION_RELEASE_023_REPORT.md`：「本轮没有启动 EAS Build，也没有 APK、Build ID、签名或升级安装结果。」其状态表亦写「EAS Build ID｜未生成」。`LOCAL_ANDROID_BUILD_023_REPORT.md`：「在用户改为本地流程之前，曾按前一指令启动云构建 `8621ec8e-1365-4792-8072-f96f858d33d9`；收到新指令后官方 cancel 返回 `Build canceled`。」`RELEASE_023_BUILD_REPORT.md` 页首：「依原指令启动的云构建 `8621ec8e-1365-4792-8072-f96f858d33d9` 已按后续指令取消。」三份报告日期同为 2026-11-03、版本同为 0.2.3，但未标注各自轮次时点，故"未启动"与"已启动并取消"直接冲突。
2. **同日 0.2.3 的 npm high 告警数量**（原报告口径不一致）。`INTEGRATION_RELEASE_023_REPORT.md`：「完整 `npm audit`：48 项告警，1 low、44 moderate、3 high、0 critical。」`RELEASE_023_BUILD_REPORT.md`：「本轮联网 npm audit 完整结果：46 项（1 low、45 moderate、0 high、0 critical）；omit=dev：13 项 moderate，0 high/critical。」后者自述为依赖修复后的"残余依赖风险复核"，但两份报告都未标注扫描先后与依赖快照差异，读作同一时点即为矛盾。
3. **0.2.3 是否已达可交付状态**（原报告口径不一致）。`INTEGRATION_RELEASE_023_REPORT.md`：「尚未达到发放新版 APK 的人工内测条件：APK 尚未构建，且 Expo 兼容与 high advisory 门禁未通过。」`LOCAL_ANDROID_BUILD_023_REPORT.md`：「本地构建成功，APK 校验通过，具备相对指定桌面 0.2.2 APK 覆盖升级的必要条件；等待人工安装验收。」前者断言无 APK、不可发放，后者已交付 APK 并只差人工验收；结合 `项目进度与交接.md`「会话中用户明确回复"验收通过"」及其限定「没有逐项设备/系统/场景表」，三处对"是否就绪/是否已验收"的表述需按轮次与哈希重新对齐。
4. **当前版本记载**（权威文件口径不一致，非本册 7 份报告）。`../../项目进度与交接.md`：「package.json 为唯一源：0.2.9 / versionCode 14」。`../../README.md`：「当前源码版本 **0.2.3 / versionCode 8**」。两份文件都被声明为权威，实际相差 6 个版本；本册不据此推断任何构建结论。

---

本册只合并既有报告，不替代原报告、`../../项目进度与交接.md` 或 `../../README.md`；任何对外发布结论应以最新权威进度文件与对应 APK 哈希的实测记录为准。

---

<a id="report-test-and-acceptance"></a>
## 测试与验收合并册

<a id="report-test-and-acceptance-测试与验收合并册"></a>

本册汇总 M0 → M1-1 → M1-2 → 月白 0.1.3 → 0.2.3 的自动化与真机记录，供追溯“当时测了什么、结果是什么、还有什么没测”。自动化结果不等于真机通过，真机结果也不能外推到未测试的机型、系统版本或场景。当前版本、分支和验收状态以 [项目进度与交接.md](../../项目进度与交接.md) 为准，本册只保留历史记录与原报告口径。原报告已归档到 `../../_archive/md-cleanup-2026-11-05/`，本册不改写、不移动、不删除任何原件。

<a id="report-test-and-acceptance-一-收录来源"></a>
### 一、收录来源

| 文件名 | 日期 | 被测版本 | 一句话结论 |
|---|---|---|---|
| `health-ai-app/WAVE1_ANDROID_TEST_REPORT.md` | 2026-10-29 | 0.2.0 / versionCode 5 | Android 12 平板真机 17 项中 9 PASS、0 FAIL、8 NOT_TESTED；有条件接受，不建议无条件接受。 |
| `health-ai-app/M1_1_ANDROID_TEST_REPORT.md` | 2026-10-27 | 0.1.1 / versionCode 2 | Android 16 手机执行 9 项全部 PASS；T08 断网保存未测，阶段有条件通过。 |
| `health-ai-app/M1_2_ANDROID_TEST_REPORT.md` | 2026-10-27 | 0.1.2 / versionCode 3 | Android 16 手机执行 11 项全部 PASS；T09 28 天复核未测，阶段有条件通过。 |
| `health-ai-app/ANDROID_MANUAL_ACCEPTANCE_023.md` | 未标注（对应 2026-11-03 本地 Release） | 0.2.3 / versionCode 8 | 待人工执行的验收清单，含 10 组逐项验收与 7 项 Round 4.2 补丁专项；全部未勾选，本身不是通过结论。 |
| `docs/M0_REPORT.md` | 2026-10-27（含 2026-10-26 历史原文） | M0 / 0.0.1 / versionCode 1 | Mac 重跑 `npm run verify` 65/65、`expo-doctor` 20/20；无逐项真机记录，真实 DeepSeek 与设备能力未验收。 |
| `docs/M1_1_REPORT.md` | 2026-10-27 | 0.1.1 / versionCode 2 | 自动化 78/78、EAS 构建 FINISHED；本轮未做真机，原生布局与覆盖升级留待验收。 |
| `docs/M1_2_REPORT.md` | 2026-10-27 | 0.1.2 / versionCode 3 | 自动化 110/110、EAS 构建 FINISHED；建档、键盘、读屏与覆盖升级仍待真机。 |
| `docs/MOONLIGHT_UI_ANDROID_TEST_REPORT.md` | 2026-10-27 | 0.1.3 / versionCode 4 | Android 16 手机 26 项中 18 PASS、2 FAIL、6 NOT_TESTED；F-01、F-02 为 FAIL，有条件通过。 |

<a id="report-test-and-acceptance-二-里程碑测试总表"></a>
### 二、里程碑测试总表

> 口径：M0 没有逐项真机用例清单，故不虚构“总数”。其余阶段“通过率”以实际执行项为分母，“覆盖率”以全部用例为分母。数字均取自对应原报告。

| 阶段 | 版本 | 用例总数 | PASS | FAIL | NOT_TESTED | 通过率 / 覆盖率 | 最终结论 |
|---|---|---:|---:|---:|---:|---|---|
| M0 | 0.0.1 / 1 | 无逐项真机清单 | 无可核验逐项记录 | 0 | 未定义（设备/API 项无逐项记录） | 自动化 65/65＝100%；Doctor 20/20＝100% | 自动化通过；真机与真实 API 未验收，证据不足 |
| M1-1 | 0.1.1 / 2 | 10（T01–T10） | 9 | 0 | 1（T08） | 执行 9/9＝100%；覆盖 9/10＝90% | 有条件通过 |
| M1-2 | 0.1.2 / 3 | 12（T01–T12） | 11 | 0 | 1（T09） | 执行 11/11＝100%；覆盖 11/12＝91.7% | 有条件通过 |
| 月白 UI | 0.1.3 / 4 | 26（P0 12 + P1 14） | 18 | 2（P0-9、P1-6） | 6 | 执行 18/20＝90.0%；覆盖 20/26＝76.9%；P0 8/9＝88.9% | 有条件通过，不是完整验收 |
| Wave 1 | 0.2.0 / 5 | 17（真机矩阵） | 9 | 0 | 8 | 执行 9/9＝100%；覆盖 9/17＝52.9% | 有条件接受；后续矩阵全部 NOT_TESTED |
| 0.2.3 | 0.2.3 / 8 | 10 组 + 7 项补丁专项（非逐用例） | 无可核验逐项值 | 无可核验逐项值 | 全部：清单未勾选 | 0/10 组有逐项记录，无可计算覆盖率 | 待人工验收，不能判定通过 |

补充说明：

1. M1-1 的 T08 在 M1-2 中仍被单列为 NOT_TESTED，没有被后续轮次覆盖。
2. 月白 0.1.3 的 6 个 NOT_TESTED 为 P0-8、P0-11、P0-12、P1-12、P1-13、P1-14；FAIL 为 F-01（P0-9）与 F-02（P1-6）。
3. Wave 1 的 17 项真机矩阵中，9 项为 PASS（其中 3 项范围受限），8 项 NOT_TESTED；报告末尾“D-01 修复后的后续验收矩阵”11 项另计且全部 NOT_TESTED，不能并入 17 项分母。
4. 0.2.3 的清单包含“Round 4.2 补丁升级专项”7 个复选框和“逐项验收”10 组；没有任何执行结果、截图编号或验收人签署。

<a id="report-test-and-acceptance-2-1-阶段取证要点"></a>
#### 2.1 阶段取证要点

**M0（0.0.1 / 1）**

- 自动化：`npm run verify` exit 0，65/65；`expo-doctor` 20/20；Node v24.22.1。
- 真机：只有“用户确认已完成”的转述，没有机型、系统版本与逐项记录，不能反推全部用例通过。
- 边界：EAS 云构建被用户确认成功，但本轮未重建，也没有历史构建 ID；真实 DeepSeek 图像调用仍未验证。

**M1-1（0.1.1 / 2）**

- 真机 9 项（T01–T07、T09、T10）全部 PASS，0 FAIL，覆盖安装保留旧餐食与 Key。
- 未测 T08：用户明确要求不得开启飞行模式，未用其他方式断网。
- 遗留：无记录空列表、数据库级迁移证据、TalkBack 实际播报均未覆盖。

**M1-2（0.1.2 / 3）**

- 真机 11 项（T01–T08、T10–T12）全部 PASS；T04–T07 在用户授权补测后通过。
- 使用合成档案与两个已确认计划，未读取真实身体信息；档案/计划在 App 内无删除入口。
- 未测 T09：28 天复核需要已确认计划与时间控制，禁止修改系统时间；仅有自动化证据。

**月白 0.1.3（4）**

- 26 项中 18 PASS；升级保留、待估算、目标、相册流程、连点防重、删除确认均通过。
- 2 FAIL：F-01 不可靠图仍显示「食物已识别」；F-02 2 倍字体 dock 遮挡「最近一餐」。
- 6 NOT_TESTED：失败态、竞态删除、Camera 实拍、TalkBack、T08、T09。

**Wave 1 0.2.0（5）**

- 17 项中 9 PASS（3 项范围受限）、0 FAIL、8 NOT_TESTED。
- 核心回归通过：0.1.3→0.2.0 覆盖升级、F-01 四处一致、F-02 三档字体、返回栈、dock、记录页、Preview 隔离、深色与断网提示。
- 唯一实测缺陷 D-01（P2）：字体配置变更后首页读取失败且不自动恢复。

**0.2.3（8）**

- 交付形态：本地 Release APK + 人工验收清单，不是云构建，也不是自动化真机报告。
- 人工执行：0 组完成；所有复选框为空，无设备信息与结论。
- 汇总反馈：会话中用户回复“验收通过”，但没有逐项表，不能展开为逐项 PASS。

<a id="report-test-and-acceptance-三-自动化结果"></a>
### 三、自动化结果

> 测试类型必须分开：以下 65/65 至 211/211 全部为 **Node 测试**（`node --test --test-isolation=none`，使用真实 Node SQLite / 真实文件系统 / 替身网络或替身 SecureStore），不是真机端到端测试。0.2.3 之后另有 **Jest / RNTL 组件测试**，不能与 Node 数字相加后再混称“真机通过”。

<a id="report-test-and-acceptance-3-1-运行方式与边界"></a>
#### 3.1 运行方式与边界

- 运行命令：`node --test --test-isolation=none "__tests__/**/*.test.ts"`；单进程模式用于规避沙箱子进程隔离超时，不改变断言内容。
- 数据层：Node 内置 `node:sqlite` 执行与 App 相同的 SQL；这不是 Android 上的 Expo SQLite 运行时证据。
- 网络层：使用替身 `fetch` 覆盖 200/400/401/402/422/429/500/503、超时、畸形 JSON、空内容等分支；没有真实 DeepSeek 图片调用。
- 存储层：SecureStore 用内存替身；真实 Android Keystore、生物锁、进程强杀和跨存储中断未覆盖。
- 原生层：`expo*.ts` 适配器、文件复制/移动、图片压缩与 EXIF 剥离、相机/相册权限均未在 Node 环境验证。
- 测试性质：Node 用例证明领域规则、SQLite 事务和应用层编排；不证明布局、读屏、键盘、手势、动画或性能。

<a id="report-test-and-acceptance-3-2-各轮增量的含义"></a>
#### 3.2 各轮增量的含义

- 65→78：新增首页仪表盘聚合、营养完整性、目标生效、v1→v2 迁移与 13 项首页回归。
- 78→110：新增健康档案、离线公式、草稿/确认、计划版本、28 天复核、v2→v3 迁移与事务回滚。
- 110→121：新增月白 UI 状态映射、未知/真实零/范围、completed≠营养可用、恢复入口与候选校验。
- 121→162：新增 Wave 1 的 F-01 状态拆分、返回栈、首页/记录/我的/AI 与 Key、首次使用和内部版隔离。
- 162→171：新增 Key 测试空盘自然语言响应、401/402、替换失败、连点、成功后队列与未验证 Key 启动恢复。
- 171→181：新增 D-01 的本地读取分项、短暂失败有界重试、最新结果防覆盖、SQLite 双串行器竞态复现与共享串行器验证。
- 181→211：新增字体配置门禁、持久基线/阻止标记、请求预算预留与退还、not_sent/uncertain 与自动恢复拒绝。
- 数字递增不等于真机覆盖面递增；每一轮的真机 NOT_TESTED 见第四节，不能用总数掩盖未测项。

| 轮次 / 版本 | Node 通过数 | 增量 | 对应版本 / 轮次 | 说明 |
|---|---:|---|---|---|
| M0 基线 | **65/65** | 基线 | 0.0.1 / 1，2026-10-27 Mac 重跑 | `npm run verify`、TypeScript、ESLint、密钥扫描通过；不是原生端到端。 |
| M1-1 首页 | **78/78** | +13 | 0.1.1 / 2，2026-10-27 | 原 65 + 首页聚合/迁移/回归 13；EAS 构建 FINISHED。 |
| M1-2 建档 | **110/110** | +32 | 0.1.2 / 3，2026-10-27 | 原 78 + 建档、目标、28 天与 v3 迁移 32。 |
| 月白 UI | **121/121** | +11 | 0.1.3 / 4，2026-10-27 | 原 110 + UI 状态/恢复等 11；`expo-doctor` 20/20；Android export 849 modules。 |
| Wave 1 代码 | **162/162** | +41 | 0.2.0 / 5，2026-10-29 | 原 121 + Wave 1；`expo-doctor` 19/20；当时未构建、未装机。 |
| Wave 1 构建前复核 | **171/171** | +9 | 0.2.0 / 5，2026-10-29 | 基线 162 + Key 测试/费用授权修复 9；11 个 suite。 |
| D-01 修复候选 | **181/181** | +10 | 0.2.0 / 5 源码候选，2026-10-29 | 原 171 + D-01 本地恢复/串行化 10；修复未构建、未装机。 |
| v4 逐任务授权候选 | **211/211** | 保留 206 并新增/完善 | 0.2.0 / 5 源码候选，2026-10-29 | 0 FAIL、0 skipped、0 TODO；此前失败 P0 断言保留并通过；仍 BUILD BLOCKED。 |

补充：

1. 211/211 之前曾出现 205/206 的失败状态，原报告将其明确标为历史记录；本册只把 211/211 作为该轮最终自动化结果。
2. 2026-10-30 的最小原生配置候选为 **217/217**（原 211 全保留），仍未原生编译验证、未真机；属后续轮次，不改变上表结论。
3. 0.2.3 集成基线另有 **371/371**：**337 项 Node + 34 项 Jest/RNTL**。这是两种测试的合计，不能写成“371 项 Node”，也不能把 34 项组件测试当作真机证据。不同 0.2.3 本地快照的 verify 日志存在 337 Node + 29 Jest（合计 366）的记录，须按 APK 哈希与日志区分快照。
4. 所有 Node 用例使用 Mock/替身网络，未连接真实 DeepSeek；除用户手动发起的调用外，自动化不产生真实费用。

<a id="report-test-and-acceptance-四-失败与未测清单"></a>
### 四、失败与未测清单

| 编号 | 现象 | 来源与证据 | 后续处置与当前状态 |
|---|---|---|---|
| F-01 | 模型返回 `unreliable_image=true` 且 `food_items=[]` 时，0.1.3 结果页仍显示「食物已识别」，标题「餐食照片」；展开后才出现「食物线索尚未生成」「图片暂不足以支持可靠估算」。 | 月白 0.1.3 报告 P0-9 FAIL；`31-unreliable-expanded.*`、`32-unreliable-source.*`。0.2.0 报告第 4.1 节确认升级后四处一致改为「无法可靠识别 / 不计入」。 | Wave 1 代码已修并自动化覆盖；0.1.3 APK 中仍存在。0.2.0 平板真机复测 PASS；更后版本的逐项真机状态未在本册来源中记录。 |
| F-02 | 2 倍字体下，首页底部浮动 dock 遮住「最近一餐 / 食物已识别」文字；1.3 倍正常。 | 月白 0.1.3 报告 P1-6 FAIL；`22-home-font2.0.png`。0.2.0 报告 1.0×/1.3×/2.0× 三档均 PASS，dock 位于滚动区外。 | Wave 1 改为独立占位 dock；0.2.0 平板复测 PASS。2× 字体下的软键盘遮挡仍未验证。 |
| T08 | 断网拍照保存，联网后恢复待处理任务（离线保存→联网自动补做）。 | M1-1 报告 NOT_TESTED，原因是用户明确禁止开启飞行模式；M1-2 报告仍列为 NOT_TESTED。 | 始终未获准断网；不能以自动化“离线排队”用例代替。当前仍为 NOT_TESTED / P1。 |
| T09 | 28 天计划到期复核：到期提示、保持原目标、重新计算、版本更新、重复进入、时间回拨保护。 | M1-2 报告 T09 NOT_TESTED；仅有 110/110 自动化证据，明确不计真机通过。 | 需可注入时钟的测试构建，禁止修改日常手机时间。当前仍为 NOT_TESTED。 |
| TalkBack | 中文标签、焦点顺序、确认框与实际语音播报。 | 0.2.0 平板未安装任何读屏服务，仅静态核查 content-desc/触控尺寸；月白 0.1.3 设备装有 TalkBack 但未启用，仅 UI 树核对；M1-2 T11 亦未实际走查。 | 需人工开启 TalkBack 走查首页、结果页、删除弹窗与焦点恢复。当前仍为 NOT_TESTED。 |
| Camera 实拍 | 实际拍照并回传照片，验证预览、保存与识别链路。 | 月白 0.1.3 P0-12 NOT_TESTED：只出现权限弹窗并拉起系统相机，按返回取消，未实际拍摄。 | 0.2.3 清单仍待人工执行；当前没有真机实拍通过记录。 |
| 竞态删除 | 识别处理中删除记录，晚到结果不得复活记录或写回统计。 | 月白 0.1.3 P0-11 NOT_TESTED，仅有自动化规则覆盖；0.2.0 报告亦将“删除餐食（含识别中）”列为 NOT_TESTED。 | 需受控慢网/延长超时制造竞态；当前仍为 NOT_TESTED。 |
| Splash Android 12/16 | 冷启动 Splash 底色、夜间/字体、后台恢复衔接。 | `项目进度与交接.md` 记录 Splash 独立测试 APK SHA-256 `b2068332…d3d8`，Android 12/16 冷启动仍 MANUAL_REQUIRED；0.2.9 已构建装机但人工验收 NOT_TESTED。 | 需分别在 Android 12 与 Android 16 设备冷启动、夜间、大字体及后台恢复下人工确认。当前未通过。 |
| 0.2.3 人工验收未执行项 | 覆盖升级数据保留；Qingshi 页面与底部导航；卡通/动画/滚动/键盘；相机/相册权限；日期切换与删除刷新；五步档案与 BMI；Key 重测与费用；无 Key 请求隔离；字体缩放与前后台；断网与本地持久化；以及 7 项补丁专项。 | `ANDROID_MANUAL_ACCEPTANCE_023.md` 全部复选框未勾选，无结果、备注、验收人和日期。 | 待人工按清单逐项执行；真实 DeepSeek 与恢复旧授权任务须单独明确同意费用。当前不判定通过。 |
| D-01 | 系统字体 1.0→1.3 后，首页持续「本机数据读取失败」「AI 未设置」，等待 7 秒不恢复，手动「重新读取本机数据」后恢复。 | 0.2.0 报告第 7 节 P2；`50-font13-home.png`、`51-font13-home-settled.png`、`52-font13-after-retry.png`。 | 代码候选已做本地读取分项、未知 Key 不显示未设置、共享 SQLite 串行器；181/181 自动化通过。设备级根因未证明，修复包未构建、未装机，真机复测 NOT_TESTED。 |
| P0-8 | 识别最终失败、重试按钮与费用确认。 | 月白 0.1.3 报告 NOT_TESTED，未在不改网络/Key 的前提下安全制造 `failed_final`。 | 需可控断网或测试 Key 补测；当前仍为 NOT_TESTED。 |
| 新装首次引导 | W1 → W2 → W3 → 首页、稍后建档、W1 返回退出。 | 0.2.0 报告 17 项矩阵第 2 项 NOT_TESTED，因需卸载或清数据，明确禁止。 | 需隔离设备或测试环境；不得卸载现有 App。当前仍为 NOT_TESTED。 |
| 无 Key 拍照排队 | 无 Key 时照片只本地保存并排队，不发识别请求。 | 0.2.0 报告第 7 项 NOT_TESTED；删除现有 Key 属破坏性操作，未授权。 | 需隔离测试环境；当前仍为 NOT_TESTED。 |
| Key 失败与恢复 | 无效 Key、断网、替换失败保留旧 Key、未验证 Key 不触发队列、连点只发一次测试请求。 | 0.2.0 报告第 9–11 项均为 NOT_TESTED；构建前复核仅有 Mock/代码追踪，真实服务与 RN 连点 NOT_TESTED。 | 用测试 Key（非用户真实 Key）补测；真实请求须单独授权费用。当前真机未通过。 |
| 删除 Key / 删除餐食 | 删除确认流程、已有记录保留、识别中删除提示、删除后不复活。 | 0.2.0 报告第 11、12 项 NOT_TESTED；仅打开删除确认框并点「保留」，未真正删除用户数据。 | 仅限隔离合成数据并单独获得删除授权；当前仍为 NOT_TESTED。 |
| 相机权限拒绝 | 拒绝权限后的提示、系统设置跳转与恢复。 | 0.2.0 报告第 14 项 NOT_TESTED；0.1.3 仅验证权限弹窗与取消，未验证拒绝后的完整流程。 | 0.2.3 清单待人工执行；当前无完整通过记录。 |
| 可靠识别正常餐 | 正常餐食四态一致性（已识别、待估算、处理中、失败）与营养不虚构。 | 0.2.0 报告第 4.1 节注明：用户照片为人物场景，无可靠识别正常餐样本，该分支只由自动化覆盖。 | 需一张非敏感正常餐测试图并经费用授权；当前真机未验。 |
| 软键盘遮挡 | 大字体下键盘不遮输入框与保存按钮。 | 0.2.0 平板处于华为桌面模式，软键盘不弹出，键盘子项 NOT_TESTED；M1-2 T11 仅验证数字键盘弹出与滚动。 | 需 Android 16 手机补测；当前仍为 NOT_TESTED。 |

<a id="report-test-and-acceptance-4-1-处置顺序"></a>
#### 4.1 处置顺序

1. **先补费用安全边界**：无效 Key、断网首存、替换失败、未验证不排队、连点防重、旧授权任务恢复。这些直接影响真实扣费，不能用 Mock 结果代替。
2. **再补数据安全边界**：删除 Key、删除餐食（含识别中）、竞态删除、无 Key 排队；必须在隔离合成数据上执行，不得删除用户真实记录。
3. **再补交互可达性**：TalkBack 实际播报、2 倍字体键盘遮挡、相机权限拒绝与恢复、Camera 实拍。
4. **再补时间与网络场景**：T08 断网保存/恢复、T09 28 天复核；不得修改日常手机时钟或擅自断网。
5. **最后补设备与系统矩阵**：Android 12 平板与 Android 16 手机分别冷启动、覆盖升级、Splash、返回手势与前后台恢复。
6. **D-01 单独闭环**：先构建修复包，再在真机上复现 1.0→1.3→2.0 往返、前后台恢复与读取失败重试，并保留脱敏生命周期/异常类别证据。
7. **0.2.3 按清单逐项执行**：不以“构建成功”或“会话汇总通过”代替任何一组验收，验收人、日期、截图编号与阻断问题必须填写。
8. **状态回写**：每完成一项即更新 `项目进度与交接.md` 与对应证据目录，未执行项继续保持 NOT_TESTED，不得提前改写成 PASS。

<a id="report-test-and-acceptance-4-2-判定规则"></a>
#### 4.2 判定规则

- FAIL 必须能对应到明确用例编号与现象；本册保留 F-01、F-02、P0-9、P1-6 的原始编号。
- NOT_TESTED 不等于 PASS，也不等于 FAIL；它表示未获得授权、设备不具备、会造成费用或数据变更。
- “范围受限的 PASS”只覆盖报告写明的那部分条件；例如 0.2.0 的 Key 费用确认 PASS 不含“有排队照片时的文案”。
- 自动化 PASS 只能支撑代码规则；只要原报告写明“未真机执行”，本册就保留 NOT_TESTED。

<a id="report-test-and-acceptance-五-0-2-3-人工验收"></a>
### 五、0.2.3 人工验收

**性质：这是待人工执行清单，不是已通过结论。** `ANDROID_MANUAL_ACCEPTANCE_023.md` 中所有复选框均为 `[ ]`，无逐项结果、截图编号、阻断问题、验收人与日期，因此不能从该文件推出任何 PASS。

| 项 | 内容 |
|---|---|
| 版本 / 包名 | 0.2.3 / versionCode 8，`com.aihealth.mvp` |
| APK 路径 | `health-ai-app/artifacts/AI健康管理-0.2.3-local-release-5f95f99.apk` |
| APK SHA-256 | `e812995af54e8b34e8f4c9414c3cf104a7e542a1a748950bf71fe4068c5a172f` |
| 签名证书 SHA-256 | `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e` |
| 源码基线 | `5f95f994273142f5f62d3758dec9daa5968ee427` |
| 旧基线 | 桌面现存 Qingshi UI 0.2.2 / versionCode 7 |
| 构建方式 | EAS `--local` Release；云构建已取消；非 debuggable、`allowBackup=false` |
| 验收范围 | Round 4.2 补丁专项 7 项 + 逐项验收 10 组（升级与数据、Qingshi 页面、组件与布局、相机相册、记录与删除、档案与 BMI、Key 重测与费用、请求隔离、字体与前后台、断网与持久化） |
| 费用门禁 | Key 重测、恢复旧授权任务、真实识别都可能收费；未在测试前明确同意时，只检查静态告知与取消行为，跳过真实请求。 |
| 当前状态 | 全部未勾选；测试机型、Android 版本、起止时间、验收结论均待填写；无逐项设备证据。 |

<a id="report-test-and-acceptance-5-1-逐项验收分组-10-组"></a>
#### 5.1 逐项验收分组（10 组）

| # | 验收组 | 关键检查 | 0.2.3 结果 |
|---|---|---|---|
| 1 | 从 0.2.2 覆盖升级并检查本地数据 | 旧餐食/照片/档案/目标数量；不卸载、不清数据；首启与再次打开；Key 与授权任务不意外重置 | 未执行 |
| 2 | Qingshi 页面与底部导航 | 首页/饮食/运动/我的选中态；返回键先关弹层；中央“记录一餐”打开应用内相机 | 未执行 |
| 3 | 卡通组件、动画、滚动与布局 | 插画/卡片/图标/字体完整；滚动无卡顿跳动；键盘/底栏/手势区不互遮；小屏与缩放可见 | 未执行 |
| 4 | 相机、相册、拒绝权限和取消 | 允许/拒绝/永久拒绝/有限授权；取消不新增餐食、不发识别；相册三种权限状态 | 未执行 |
| 5 | 饮食记录、日期切换、删除和刷新 | 快速切日不闪回；新增后首页/列表刷新；删除不复活；空/加载/成功状态；04:00 统计日 | 未执行 |
| 6 | 五步健康档案与 BMI | 五步输入、BMI 中国分类、预览不替换目标、确认后重进保留、返回不丢输入 | 未执行 |
| 7 | Key 保存、重测与费用告知 | 默认遮蔽；重测费用说明；旧任务数量/剩余次数/可能费用；取消不恢复；测试后仍需二次确认 | 未执行 |
| 8 | 无 Key / 无费用授权时的请求隔离 | 无 Key 只本地保存；有 Key 无逐任务授权仍待处理；观察无后台自动识别 | 未执行 |
| 9 | Android 系统字体缩放与前后台恢复 | 默认/小/大字号重启不裁切；编辑/列表/相机前后台恢复；配置变化不额外触发 AI | 未执行 |
| 10 | 断网、错误恢复与本地持久化 | 断网仍可读本地；恢复网络不重复建餐/不发未授权请求；重启后数据保留 | 未执行 |

<a id="report-test-and-acceptance-5-2-round-4-2-补丁专项-7-项"></a>
#### 5.2 Round 4.2 补丁专项（7 项）

| # | 专项 | 关键检查 | 0.2.3 结果 |
|---|---|---|---|
| 1 | 0.2.2/7 → 0.2.3/8 覆盖 | 包名与签名兼容；不卸载、不清数据 | 未执行 |
| 2 | SQLite 58.0.15 升级 | 餐食、照片引用、档案、目标、授权状态保留；新增/删除后重启不复活 | 未执行 |
| 3 | SecureStore 中的 Key | 状态保留、输入遮蔽；不把真实 Key 写入截图/日志/报告 | 未执行 |
| 4 | NativeConfig 原生模块 | 实际加载；默认/大字体、字体变化与前后台恢复时门禁正确；不额外触发 AI 请求 | 未执行 |
| 5 | RN/Expo 补丁后的 Qingshi 交互 | 滚动、动画、返回手势、键盘、底部栏布局 | 未执行 |
| 6 | 相机/相册权限与照片 | 允许/拒绝/永久拒绝/有限授权/取消；压缩与重启后照片持久化 | 未执行 |
| 7 | Key 重测与旧授权任务恢复 | 取消不请求；同意测试只执行一次；恢复旧任务须独立告知并确认；费用前置同意 | 未执行 |

<a id="report-test-and-acceptance-5-3-执行门禁"></a>
#### 5.3 执行门禁

- 真实 DeepSeek 请求、Key 重测、旧授权任务恢复均可能产生费用；未在测试前明确同意时，只验证静态告知与取消路径。
- 不得为构造无 Key 场景删除用户真实 Key；不得为构造断网修改日常网络而不获授权。
- 0.2.3 与后续同版本快照必须用 APK SHA-256、源码/工作区与构建日志锁定，不能只写“0.2.3/8”。
- 验收结论三选一（通过 / 有条件通过 / 不通过）必须由验收人填写；本清单本身不预设任何结论。

`项目进度与交接.md` 同时记录：用户在会话中明确回复 0.2.3 “验收通过”。该句是当时交付的汇总反馈，没有逐项设备/系统/场景表，不能扩展为所有功能、所有后续同版本快照或所有机型均 PASS；本册第五节仍按“待人工执行清单”处理。

<a id="report-test-and-acceptance-六-遗留风险"></a>
### 六、遗留风险

1. **真机覆盖面不足。** 0.2.0 17 项中 8 项 NOT_TESTED；0.2.3 全部人工项未执行；F-01/F-02 之外的失败态、Camera 实拍、TalkBack、竞态删除、断网恢复、28 天复核始终没有真机闭环。
2. **不能把自动化或构建成功外推为真机通过。** 65/65 至 211/211 均为 Node + 替身环境；0.2.3 的 371/371 是 337 Node + 34 Jest/RNTL，仍无设备证据。EAS FINISHED、APK 校验通过、`adb install -r Success` 都只证明构建/安装环节，不证明功能 PASS。
3. **设备差异不可替代。** M1-1/M1-2/0.1.3 使用 Android 16 手机 `25060RK16C`（`dali`）；0.2.0 使用 Android 12 平板 HUAWEI `MRO-W00`（700dp、桌面模式、无读屏服务）。0.2.0 明确写了“不能据此替代手机结论”，0.1.3 的结果也不能替代 Android 12 平板。
4. **环境限制造成的假缺口。** 华为桌面模式不弹软键盘，0.2.0 键盘遮挡未验；0.2.0 平板无 TalkBack 包，只能静态核查；第三方 UU 远程悬浮窗曾遮挡截图右上区域，属环境干扰，不是 App 缺陷。
5. **D-01 根因仍未证实。** 原报告对“Activity 重建后数据库未就绪”的表述是假设；后续修复候选只证明代码机制与串行器竞态，没有还原平板当时的 Activity/SQLite/SecureStore 异常。修复包未构建、未装机，设备结果 NOT_TESTED。
6. **0.2.3 版本号不唯一确定对象。** 同一 0.2.3/versionCode 8 存在多个本地快照和 Splash 测试包，均有不同 SHA-256；验收必须同时记录 APK 哈希、源码/工作区、日志与构建输入，不能只看版本名。
7. **证据目录与敏感性。** 真机证据位于 `health-ai-app/docs/evidence/wave1-device/`（99 个文件）、`health-ai-app/docs/evidence/m1-1-device/`、`health-ai-app/docs/evidence/m1-2-device/`、`health-ai-app/docs/evidence/moonlight-device/`；M0 证据为 `health-ai-app/docs/evidence/m0-mac-*`。截图/日志可能含设备信息、个人生活内容或健康数据，应留在私有证据目录，不公开、不上传 EAS/Git。
8. **当前状态以权威进度为准。** 本册记录的是历史时点；当前版本、构建与人工验收状态（包括后续 0.2.7–0.2.9 的人工 NOT_TESTED）见 `项目进度与交接.md`，不得用本册旧结论替代。
9. **费用安全边界仍要靠真机。** Key 401/402、断网首存、替换失败、未验证不排队、连点防重、旧授权任务恢复等，多为 Mock/代码追踪；真实 SecureStore、网络中断与 UI 连点未验。
10. **原报告证据限制。** M1-1/M1-2 为 release 非 debuggable，不能 `run-as`，数据库迁移与 App 内置日志只能间接判断；0.1.3 密码框可见时 EMUI 截图为 0 字节，Key 页以 UI 树文本为准。

<a id="report-test-and-acceptance-6-1-证据目录索引"></a>
#### 6.1 证据目录索引

| 阶段 | 证据目录 | 内容与限制 |
|---|---|---|
| M0 | `health-ai-app/docs/evidence/m0-mac-verify.log`、`m0-mac-expo-doctor.log`、`m0-mac-audit.json` | 自动化、Doctor、依赖审计；无设备截图与逐项记录 |
| M1-1 | `health-ai-app/docs/evidence/m1-1-device/` | 截图、UI 树、logcat、crash、环境与 APK 哈希；release 不可 `run-as` |
| M1-2 | `health-ai-app/docs/evidence/m1-2-device/` | 同上，含合成档案/计划与 28 天以外用例；无 T09 证据 |
| 月白 0.1.3 | `health-ai-app/docs/evidence/moonlight-device/` | 26 项截图/UI 树、meminfo/battery/gfxinfo、录屏；含 F-01/F-02 证据 |
| Wave 1 0.2.0 | `health-ai-app/docs/evidence/wave1-device/` | 99 个文件：截图、UI 树、日志；单一 Android 12 平板 |
| 0.2.3 | 无设备证据目录 | 仅有 APK、构建日志与待执行清单；没有人工验收产物 |

<a id="report-test-and-acceptance-6-2-外推禁止规则"></a>
#### 6.2 外推禁止规则

- 不把 M0 的“用户确认已完成”外推为逐项真机 PASS，也不把 65/65 外推为设备能力通过。
- 不把 Android 16 手机结果外推到 Android 12 平板，或反向外推；0.2.0 报告已明确两者不能互相替代。
- 不把自动化中的“离线排队”“竞态删除”“连打一次”等 Mock 用例外推为 T08、竞态删除、真实连点通过。
- 不把 0.2.3 的会话汇总“验收通过”外推为 10 组清单逐项 PASS，或外推到后续同版本其他 APK。
- 不把 EAS FINISHED、APK 校验、`adb install -r Success` 外推为功能验收；它们只属于构建/安装环节。

<a id="report-test-and-acceptance-七-口径不一致"></a>
### 七、口径不一致

以下仅列原文中确有冲突或容易被误读的双方说法，保留原口径，不以本册改写。

| # | 主题 | 说法 A | 说法 B | 处理 |
|---|---|---|---|---|
| 1 | 0.2.3 验收状态 | `ANDROID_MANUAL_ACCEPTANCE_023.md`：状态为“待人工验收”，全部复选框未勾选，无逐项结果，验收人/日期为空。 | `项目进度与交接.md`：会话中用户明确回复“验收通过”，但明确注明这是汇总反馈，没有逐项设备/系统/场景表。 | **原报告口径不一致。** 本册按“待人工执行清单”记录；“验收通过”只能作为会话汇总反馈，不能扩展为逐项 PASS，也不能覆盖之后同版本其他 APK。 |
| 2 | M1-2 执行时段 | `M1_2_ANDROID_TEST_REPORT.md` 开头：执行时段约 17:35–17:56。 | 同报告第三节：执行时间 2026-10-27 17:35–18:15（CST）。 | **原报告口径不一致。** 属记录时间范围差异，不影响 11/11 PASS、T09 NOT_TESTED 与覆盖率 91.7% 的结论；引用时应保留两个时间。 |

<a id="report-test-and-acceptance-7-1-冲突说明"></a>
#### 7.1 冲突说明

- 0.2.3 的冲突是“文件性质”与“会话反馈”的冲突：清单文件明确写“待人工验收”，且无一条勾选；会话反馈只说了“验收通过”，没有说明测了哪些组、在哪台设备、哪个 APK 哈希。
- 因此本册对 0.2.3 的正式表述是“待人工执行清单，非已通过结论”；“验收通过”仅作为历史汇总反馈保留，不转换成语义上的逐项 PASS。
- 若后续要判定 0.2.3 通过，必须补上验收人、日期、设备型号/系统、APK 哈希、10 组与 7 项专项的逐项结果，以及阻断问题。
- M1-2 的时间冲突只影响记录精度：同一报告内出现 17:35–17:56 与 17:35–18:15，说明“执行时段”可能只统计到主要操作结束，而“执行时间”包含收尾。
- 该时间差异不影响用例数、PASS/FAIL/NOT_TESTED 或最终结论；引用时应同时保留，不能只取一个而不说明。
- 本册不新增第三种口径，也不替原作者修正原文。

<a id="report-test-and-acceptance-7-2-引用限定"></a>
#### 7.2 引用限定

以下不列为“冲突”，但引用时必须带原有限定：

- M1-1 的“9 项 PASS、100%”以实际执行 9 项为分母；全部 10 项覆盖率为 90%，T08 仍未测。
- 月白 0.1.3 的“18 PASS”包含 P1 项；P0 通过率为 8/9，另有 F-01、F-02 两个 FAIL 和 6 个 NOT_TESTED，不能称完整通过。
- 0.2.0 的“9 PASS”中有 3 项范围受限；17 项覆盖率仅 52.9%，且后续矩阵 11 项全部 NOT_TESTED。
- Wave 1 代码的 162/162 是自动化结果；当时未构建、未装机，17 项真机全部 NOT_TESTED，两者不能合并叙述。

---

<a id="report-ux-2-android-acceptance"></a>
## UX-2 Android 真机验收

<a id="report-ux-2-android-acceptance-ux-2-android-真机验收"></a>

UX-2 提交为 `77bbc72e97c5d2f72e591d54ec273fa4ab8924ee`。内测构建提交为 `f9f25daddd6d7dd84044a83b7322e5263d20e80a`，版本 0.3.5 / Android versionCode 21。原有 FOOD-1 与 UX-2 交付报告留在工作区，功能提交仅包含 UX-2 代码与测试。

<a id="report-ux-2-android-acceptance-验收包"></a>
### 验收包

EAS CLI 27.3.0 使用 preview 本地 Release 构建，签名来自 Expo 已有发行凭据。

| 项目 | 校验结果 |
| --- | --- |
| APK | `轻食记-0.3.5-vc21-ux2-arm64.apk`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.5-vc21-ux2-arm64.apk`） |
| 包名与版本 | `com.aihealth.mvp`，0.3.5 / 21 |
| ABI | 仅 `arm64-v8a`，21 个共享库 |
| 大小 | 35,419,320 字节 |
| APK SHA-256 | `16ac155ba26015a5c58627dcc9a85ecf172edfa1c07f594888628e8637d26b44` |
| 发行证书 SHA-256 | `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e` |
| 包内核验 | APK v2 验签通过，1 个签名者。ZIP 完整性、Hermes 字节码和密钥扫描通过。 |

<a id="report-ux-2-android-acceptance-覆盖升级与数据保留"></a>
### 覆盖升级与数据保留

1. 安装前检查手机上当前包名、versionCode 和签名证书。包名应为 `com.aihealth.mvp`，旧包的 versionCode 须小于 21，签名证书须匹配验收包。已验证的历史发行包为 0.3.3 / 19，证书指纹为 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`。设备上的实际签名需要独立核对。
2. 用同签名覆盖安装。签名不匹配、版本不符或无法核对时，停止验收并记录原因。数据保留是本轮验收条件。
3. 覆盖前记录一餐的日期、照片数、第一张照片、食物与营养。覆盖后重新打开并逐项比对。以 0.3.3 / 19 的 SQLite v9 历史数据验收 v10 升级。历史食物默认为 1 份，原估算数值保持一致。若设备已使用 v10，再检查已有的非 1 份比例是否保留。
4. 启动后重开 App 和餐食详情，确认旧记录、照片关联和已有追加任务仍能读取。已授权、未发出和送达不明的状态按原队列规则恢复。需要验证真实收费识别时，先取得用户明确同意，并使用 App 现有授权流程。

<a id="report-ux-2-android-acceptance-trae-检查清单"></a>
### Trae 检查清单

- [ ] 「我的」健康档案中 BMI 只显示一位小数，例如 27.0，档案入口仍可点击。
- [ ] 中文输入法弹出后，补充说明文字、光标和重新识别按钮均可见。输入多行并切换候选词，检查布局稳定性、滚动和键盘收起后的恢复。
- [ ] 已识别餐食详情保留照片、热量、宏量营养和摄入比例，排队步骤与进度条移到对应任务页。
- [ ] 分别从相机和相册追加照片。取消时原餐食保持原状，成功保存时进入独立识别页，显示本次新增照片和真实任务状态。
- [ ] 用户明确同意收费识别后，任务成功且食物并入时返回原详情。新照片按顺序追加，第一张旧照片保持原位，原有比例不重置，详情与首页统计一致，餐食总数不增加。
- [ ] 离线、识别失败、送达不明和退出重启时，检查照片与任务恢复、原营养保留以及重试提示。送达不明须经确认才可再次尝试。
- [ ] 完成 v9→v10 覆盖升级并核对历史照片、记录、营养与授权状态。

<a id="report-ux-2-android-acceptance-自动化与待验"></a>
### 自动化与待验

0.3.4 和 0.3.5 配置下各执行一次 `npm run verify`，均为 Node 549 项、Jest 299 项，共 848 项通过，0 失败。类型检查、架构审计、密钥扫描及生产 Bundle 审计通过。ESLint 有 1 条既有警告。`git diff --check` 通过。现有 SQLite 用例覆盖 v9→v10 迁移中断恢复、原营养快照、照片、费用授权和请求状态保留。

准备时 ADB 未发现连接设备。实际手机签名、覆盖升级、数据保留、中文 IME 和真实追加识别待 Trae 验收。本轮未安装 APK、未清除数据，未触发收费 DeepSeek 请求。

---

<a id="report-ui-final-android-acceptance"></a>
## UI-FINAL Android 内测验收准备

<a id="report-ui-final-android-acceptance-ui-final-android-内测验收准备"></a>

<a id="report-ui-final-android-acceptance-构建基线"></a>
### 构建基线

- Git 分支：`master`
- 构建源码提交：`97ba69e0526e875fe7e1e798280e5b973a283e2f`
- 版本：`0.3.6` / Android `versionCode 22`
- 包名：`com.aihealth.mvp`
- 构建：EAS CLI 27.3.0，`preview --local --platform android --non-interactive --freeze-credentials`；Gradle Release 本机完成，未使用云构建。
- APK：`health-ai-app/artifacts/轻食记-0.3.6-vc22-ui-final-arm64.apk`
- 大小：35,423,016 bytes
- SHA-256：`cb71ba82a2ec0eaa06e4dc0a070f40ca9bec1550f471356dcc6d37528fb5c882`
- ABI：仅 `arm64-v8a`，21 个原生共享库；APK ZIP 完整性通过。
- 签名：APK v2 验证通过，证书 SHA-256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`。
- 升级关系：已在连接手机上将 0.3.5 / versionCode 21 覆盖更新为 0.3.6 / 22。设备原安装包签名与新 APK 相同；更新后 `firstInstallTime` 保持 `2026-10-27 14:59:51`，未卸载 App。

<a id="report-ui-final-android-acceptance-验证"></a>
### 验证

- `npm run verify`：552 个 Node 测试、301 个 UI 测试，共 853 项通过，失败 0。
- 类型检查、Lint、架构审计、密钥扫描及生产 Bundle 审计通过。
- APK 内 Hermes Bundle 含 `food-portion-v5` 与 `0.3.6` 版本标记；密钥扫描未发现疑似真实 DeepSeek Key。
- `git diff --check` 通过。
- SQLite v10 只增加 `food_items.intake_ratio`，默认 1，不触碰历史营养值。自动化测试覆盖 v9 部分中断后重试迁移，并检查餐食、照片关联、历史营养、授权及请求快照保留、外键完整性和重新打开后的比例值。真实手机升级仍需验收。
- 本次没有调用真实 DeepSeek 或发起收费识别。经用户明确要求后，使用 `adb install -r` 覆盖安装；没有卸载 App 或清除用户数据，也没有推送远程。

<a id="report-ui-final-android-acceptance-trae-真机验收清单"></a>
### Trae 真机验收清单

- [ ] BMI 渐变方向为左蓝右红，指针仍落在对应 BMI 位置。
- [ ] 普通识别与餐食追加识别使用一致的处理中视觉，标题和返回按钮符合入口场景。
- [ ] 照片显示正常；检查小屏幕和系统大字号下的排版与滚动。
- [ ] 检查底部安全区、系统返回键及处理中返回首页后的任务持续运行。
- [ ] 追加照片识别成功后回到原餐食详情，新照片追加且旧照片、食物、摄入比例和营养统计保留。
- [ ] 健康档案页的“返回首页”按钮可见且可用。
- [ ] 用旧版覆盖升级，确认照片、餐食和 AI 任务数据仍在；不要卸载旧 App。
- [ ] 检查识别失败、离线、授权等待和退出重启后的真实状态恢复。
- [ ] 若进行真实照片识别，先由用户确认并遵循 App 现有费用授权。

<a id="report-ui-final-android-acceptance-尚未验证"></a>
### 尚未验证

- 已完成真机覆盖安装，系统版本与首次安装时间确认更新路径保留原安装；App 内历史照片、餐食和 AI 任务数据仍需启动后由 Trae 核验。小屏、大字号、系统返回键和页面视觉也需实测。
- 没有进行真实照片识别，因此 AI 在线结果和实际费用未验收。
- EAS 临时安装阶段的 Expo Doctor 提示 `react-native-safe-area-context` 5.10.1 与 SDK 建议的约束版本 5.11.1 有次版本差异；本轮未改依赖，Release Gradle 构建成功。

---

<a id="report-apk11androidacceptance"></a>
## APK-1.1 Android 0.3.7 本地构建与真机验收报告

<a id="report-apk11androidacceptance-apk-1-1-android-0-3-7-本地构建与真机验收报告"></a>

- 日期：2026-11-09
- 项目：轻食记 AI 健康管理 App
- 代码基线：构建时 `4d93b72`（仅追加版本文件修改，未改动源码）；收口后版本提交 `362223c`
- 真机：Xiaomi `23013RK75C`（序列号 `9bf4704`），Android 15，`arm64-v8a`
- 最终结论：**构建 / 签名 / 覆盖升级 / 数据保留 / Few-shot Bundle 验证 PASS；依赖 AI Key 的业务流程 UNVERIFIED；无 FAIL**
- 合规：未卸载旧版、未清除应用数据、未新建或删除任何餐食、未执行 `git clean`、未推送远程；未执行真实 DeepSeek 请求

---

<a id="report-apk11androidacceptance-1-构建前检查与回归"></a>
### 1. 构建前检查与回归

| 项目 | 结果 |
| --- | --- |
| Git HEAD | 构建时 `4d93b72`；收口后版本提交 `362223c`（仅 `package.json` / `package-lock.json`） |
| 工作树 | 版本文件已单独提交；其余历史文档保持未跟踪、原样保留 |
| 版本源 | `health-ai-app/package.json`：`version 0.3.7`、`androidVersionCode 23`；`package-lock.json` root version 0.3.7 |
| `npm run verify` | **PASS**（退出码 0） |
| Node 测试 | 575 项通过 / 0 失败（16 suites） |
| Jest UI 测试 | 300 项通过 / 0 失败（31 suites） |
| typecheck / lint | 通过（lint 保留 1 条既有 warning，未新增） |
| 架构审计 | 通过 |
| 密钥扫描 | 420 个文件，未发现疑似真实 DeepSeek Key |
| 生产 Bundle 审计 | 通过（1,701,447 字节，index.ts / App.tsx / 四个替换模块均在位，无诊断标记） |
| `git diff --check` | 通过 |

定向复核（本轮再次执行）：

```
✔ F-06 prompt and validator share the 20-item total limit
✔ F-07 fresh responses require portion; historical stored responses remain readable
✔ F-08 every few-shot example is a complete, parseable response with top-level preparation
✔ F-07 fresh response without portion is rejected and never becomes nutrition
✔ F-10 finish_reason=length is a clear failure and never uses partial JSON
tests 5 / pass 5 / fail 0
```

---

<a id="report-apk11androidacceptance-2-构建方式"></a>
### 2. 构建方式

| 项目 | 内容 |
| --- | --- |
| 命令 | `npx --yes eas-cli@27.3.0 build --profile preview --platform android --local --non-interactive --freeze-credentials --output artifacts/轻食记-0.3.7-vc23-apk11-arm64.apk` |
| 方式 | **EAS Local Build**（本机 Gradle `:app:assembleRelease`），未使用 EAS 云端构建 |
| 凭据 | Remote Android credentials：`Build Credentials FS8WUE-ZCK (default)`，`--freeze-credentials` |
| 构建环境 | `EXPO_PUBLIC_INTERNAL_BUILD=false`、`APP_VARIANT=preview`；未指定 NDK，按预编译依赖构建 |
| 结果 | EAS 输出 `Build successful`，产物已写入 artifacts |
| 退出码说明 | 命令最终退出码 1，原因仅是构建结束后沙箱拒绝清理 Kotlin/Gradle/Expo 临时文件（`TRAE Sandbox Error: hit restricted`），与 0.3.6 构建时一致；APK 已完整生成并独立校验通过 |

---

<a id="report-apk11androidacceptance-3-apk-完整信息"></a>
### 3. APK 完整信息

| 项目 | 内容 |
| --- | --- |
| 文件 | `health-ai-app/artifacts/轻食记-0.3.7-vc23-apk11-arm64.apk` |
| 大小 | **35,433,200 字节**（约 33.8 MiB） |
| SHA-256 | `e1bdfb9c3936c0dce3c576e33a6c431eaf369eca43d0b295376a59d6b880b6d1` |
| 包名 | `com.aihealth.mvp` |
| versionCode / versionName | **23 / 0.3.7** |
| 签名证书 SHA-256 | `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e` |
| 签名证书 SHA-1 | `473cf62c7172cd27576bf804601115788d5ef5bc` |
| 与 0.3.6 签名一致 | **是**（0.3.6 `轻食记-0.3.6-vc22-fix1-arm64.apk` 证书 SHA-256 完全相同） |
| ABI | 仅 `arm64-v8a` |
| minSdk / targetSdk / compileSdk | 24 / 36 / 37 |
| 签名方案 | APK Signature Scheme v2 |

对比：

| 版本 | 大小（字节） | SHA-256 |
| --- | --- | --- |
| 0.3.6 / vc22 | 35,429,056 | `88969f1d0dcca89e3954b92a3d7d50b2a83d286dcf66c9bffd06e23461dcff0b` |
| 0.3.7 / vc23 | 35,433,200 | `e1bdfb9c3936c0dce3c576e33a6c431eaf369eca43d0b295376a59d6b880b6d1` |

---

<a id="report-apk11androidacceptance-4-覆盖升级与数据保留"></a>
### 4. 覆盖升级与数据保留

| 项目 | 升级前（0.3.6 / vc22） | 升级后（0.3.7 / vc23） | 结果 |
| --- | --- | --- | --- |
| 安装方式 | — | `adb install -r`（未卸载） | **PASS** |
| 包名 | `com.aihealth.mvp` | 同 | PASS |
| 版本 | 0.3.6 / 22 | 0.3.7 / **23** | PASS |
| 签名 | `f14d413f…83769e` | 同（覆盖安装成功即证明同签名） | PASS |
| firstInstallTime | 2026-11-08 17:16:27 | **2026-11-08 17:16:27（不变）** | PASS |
| lastUpdateTime | 2026-11-08 22:25:48 | 2026-11-09 10:26:01 | PASS |
| 健康档案 | 21 岁 / 186 cm / 93.5 kg | 21 岁 / 186 cm / 93.5 kg | PASS |
| BMI | 27.0 | 27.0 | PASS |
| 活动水平 / 运动频率 | 久坐为主 / 每周 1–2 次 | 同 | PASS |
| 已确认目标 | 2300 kcal / 天 | 2300 kcal / 天 | PASS |
| 首页「还可以吃」 | 2300 kcal | 2300 kcal，已摄入 0 | PASS |
| 餐食记录 | 0 条 | 0 条（无新增、无删除） | PASS（基线为 0 条，无实际餐食数据可验证丢失） |
| AI Key | 未设置 | 未设置 | PASS |
| 启动与页面浏览 | — | 无崩溃、无 JS 异常（logcat 无 FATAL / AndroidRuntime / ReactNativeJS 报错） | PASS |

结论：同签名覆盖升级成功，健康档案、体重、BMI、目标与 AI Key 状态全部保留；设备原本没有餐食/照片/任务数据，因此「已有餐食保留」运行时可验证范围有限（0 → 0）。

---

<a id="report-apk11androidacceptance-5-few-shot-专项-bundle-验证"></a>
### 5. Few-shot 专项 Bundle 验证

方法：`unzip -p <apk> assets/index.android.bundle > bundle.hbc`，确认文件为 **Hermes JavaScript bytecode version 99**；中文字符串在 Hermes 字符串表中以 **UTF-16LE** 存储，因此按 UTF-8 + UTF-16LE 双编码检索，并对命中 JSON 做括号配平提取后 `json.loads` 解析。

| 检查项 | 证据 | 结果 |
| --- | --- | --- |
| APK 内含 `portionExamples.ts` 的 5 个示例 | 用源码 `PORTION_EXAMPLE_CASES` 逐条在 bundle 中精确匹配：case 1/2/3/4 各 1 次（UTF-16LE），case 5（纯 ASCII 空结果）1 次（UTF-8），共 **5/5 逐字节一致** | **PASS** |
| 五个示例均为完整可解析 JSON | 从 bundle 提取后逐条 `json.loads` 成功；字段为 `food_items`/`excluded_items`/`shared_plate_or_portion_ambiguous`/`unreliable_image`/`uncertainty_notes` | **PASS** |
| `preparation` 位于食物对象顶层 | bundle 内解析结果：`水饺`/`白米饭`/`香辣烤鱼` 的 `preparation` 均为食物对象字段，且 `portion` 对象内**不存在** `preparation`；示例 2 验证 `"…basis":"…"},"preparation":"烤"`（portion 闭合后才出现 preparation） | **PASS** |
| 排除项也带正确层级 `preparation` | `火锅`=`煮`、`蘸料`=`""`、`麻辣香锅`=`炒` | **PASS** |
| 示例与当前校验器一致 | `recognition-contract.test.ts` 以 `parseFoodRecognition(example, { requirePortion: true })` 逐条校验 5 个示例全部通过；`F-08` 测试通过 | **PASS** |
| 最终请求体包含五个示例 | 测试断言 `buildVisionRequestBody(...).messages[0].content` 的 system 文本包含全部 `PORTION_EXAMPLE_CASES`（第 70–72 行）并通过；APK bundle 同时包含 `PORTION_EXAMPLES`、`PORTION_EXAMPLE_CASES`、`buildVisionRequestBody` 标识 | **PASS** |
| 新 APK 确实携带 FIX-1.1（非旧包冒充） | 0.3.7 与 0.3.6 bundle 对照，以下标记 0.3.7 命中、0.3.6 全为 0：`旧记录缺少食物来源…追加照片`、`food_items 与 excluded_items 合计最多`、`新版响应必须提供 portion`、`AI 响应达到长度上限`、示例 1 文本 | **PASS** |
| Bundle 大小 | 0.3.6 2,293,976 → 0.3.7 2,298,120 字节（+4,144） | — |

Prompt 相关片段（bundle 内命中）：`food_items 与 excluded_items 合计最多` 为模板片段，常量 `MAX_RECOGNITION_ITEMS`（=20）以字节码常量参与插值，标识 `MAX_RECOGNITION_ITEMS` 在 bundle 中存在；`新版响应必须提供 portion`、`AI 响应达到长度上限`、`均为完整 JSON 响应` 均存在。

---

<a id="report-apk11androidacceptance-6-真机验收逐项结果"></a>
### 6. 真机验收逐项结果

| 项目 | 结果 | 证据 / 说明 |
| --- | --- | --- |
| 0.3.6 → 0.3.7 同签名覆盖升级 | **PASS** | `adb install -r` Success；vc23；firstInstallTime 不变 |
| 健康档案 / 体重 / 目标保留 | **PASS** | 21 岁 / 186 cm / 93.5 kg / BMI 27.0 / 2300 kcal（截图 02） |
| 原有餐食记录保留 | **PASS（有限）** | 基线 0 条 → 0 条，未新增/删除；设备无餐食数据 |
| F-01 仅未估算食物的操作入口 | **UNVERIFIED** | 无 Key、无餐食记录，无法进入识别结果页；自动化通过 |
| F-02 追加照片后跨照片未估算证据 | **UNVERIFIED** | 同上；`historical-evidence.test.ts` 自动化通过 |
| F-03 重新识别保留摄入比例 | **UNVERIFIED** | 依赖识别结果；自动化通过 |
| F-04 追加照片显式费用确认 | **UNVERIFIED** | 依赖识别结果与真实请求 |
| F-05 旧记录兼容 | **UNVERIFIED（设备）** | 设备无 v9/pre-v6 历史记录；`legacy-append.test.ts` 自动化通过 |
| F-06 食物数量 20 项限制（运行时） | **UNVERIFIED（运行时）** | Bundle 含 20 项上限 Prompt；契约测试 PASS |
| F-07 portion 必需字段（运行时） | **UNVERIFIED（运行时）** | Bundle 含 `新版响应必须提供 portion`；契约测试 PASS |
| F-08 五个 Few-shot 示例进入请求体 | **PASS** | 见第 5 节：5/5 逐字节一致 + 请求体断言 |
| F-09 SQLite 保持 v10 | **PASS（静态）** | `src/infrastructure/persistence/migrations.ts` 最高 `version: 10`，无 v11、无新迁移；设备为 release 不可调试包，无法读取数据库 `user_version` |
| F-10 截断处理（运行时） | **UNVERIFIED（运行时）** | Bundle 含截断失败文案；`finish_reason=length` 测试 PASS；`MAX_COMPLETION_TOKENS` 保持 2048 |
| FOOD-1 水饺形态回归 | **UNVERIFIED** | 需真实识别或确定性 Fixture 在设备运行；自动化通过 |
| FOOD-2 份量证据 / 参考库 | **UNVERIFIED** | 同上 |
| FOOD-3 份量选择 | **UNVERIFIED** | 同上 |
| UX-2 追加照片 | **UNVERIFIED** | 无既有餐食与照片 |
| UX-2 中文输入法 | **UNVERIFIED** | 本轮无可用文本输入场景；`adb input` 绕过系统输入法，不能作为中文输入法证据 |
| UX-2 页面跳转 | **PASS（基础导航）** | 首页 → 我的（截图 02）→ 设置（截图 03）→ 返回 → 饮食（截图 04）均正常 |
| 启动稳定性 | **PASS** | logcat 无崩溃 / 无 AndroidRuntime / 无 ReactNativeJS 异常 |
| 安全约束 | **PASS** | 未卸载、未清数据、未创建/删除餐食、无 git reset/clean、未推送、无真实 API 调用 |

---

<a id="report-apk11androidacceptance-7-截图与日志"></a>
### 7. 截图与日志

存放目录：`docs/reports/assets/apk-1-1/`

| 文件 | 内容 |
| --- | --- |
| `01-launch-037.png` | 升级后首页：目标 2300 kcal、已摄入 0、饮食记录 0 条 |
| `02-me-037.png` | 我的：21 岁 / 186 cm / 93.5 kg / BMI 27.0 / 久坐为主 / 每周 1–2 次 / 目标 2300 kcal / **轻食记 0.3.7** |
| `03-settings-037.png` | 设置：**AI 与 Key「未设置」** |
| `04-diary-037.png` | 饮食：11月9日 周一 / 0 kcal / 待处理 0 / 「这一天还没有记录」 |
| `05-device-evidence.log` | `adb install -r`、包信息、签名、启动、logcat 无崩溃、屏幕分辨率记录 |

---

<a id="report-apk11androidacceptance-8-遗留问题与待批准事项"></a>
### 8. 遗留问题与待批准事项

1. **AI 依赖流程未在真机执行**：设备 AI Key 为「未设置」，且真实 DeepSeek 请求需先报备费用。F-01～F-07（运行时）、F-10（运行时）、FOOD-1/2/3、UX-2 追加照片与中文输入法均标记 UNVERIFIED，不能据此判定通过或失败。
2. **F-09 运行时数据库版本未读取**：release 包不可 `run-as`，无法直接查询设备数据库 `user_version`；静态确认最高迁移版本为 10、无新迁移。若需运行时证据，需另装可调试包（会影响正式数据，本轮未做）。
3. **F-05 设备无旧格式记录**：旧记录兼容仅由自动化测试覆盖，真机未执行。
4. **构建退出码 1**：EAS 构建成功后清理沙箱临时文件被拒，属环境限制，不影响 APK（已独立校验签名与安装）。
5. **真实 API 验收预估**（需批准后才执行）：若要完成上表 UNVERIFIED 项，预计识别请求约 12 次（F-01 1 次、F-02 追加 1 次、F-03 重新识别 1 次、F-04 追加确认 1 次、FOOD-1/2/3 各 1 次、UX-2 追加照片 1 次、局部纠正 1 次，另预留 2 次重试）。每次请求含 1 张 JPEG 与约 5–6 千 token 的 system prompt，费用取决于当时 DeepSeek 官方图片计费口径，需按实际单价另算并等待批准。
6. **版本提交已收口**：`package.json` / `package-lock.json` 已单独提交为 `362223c`（`chore(release): bump version to 0.3.7 (versionCode 23)`），历史文档仍保持未跟踪；未推送远程、未重新构建 APK。

---

<a id="report-apk11androidacceptance-9-结论"></a>
### 9. 结论

- 0.3.7 / versionCode 23 APK 已在本机通过 EAS Local Build 成功构建，使用与 0.3.6 相同的历史发行签名证书，仅 `arm64-v8a`。
- 覆盖安装成功，健康档案、体重、BMI、目标与 Key 状态全部保留，未卸载、未清数据。
- FIX-1.1 的 5 个 Few-shot 示例已以**逐字节一致**的形式进入 APK Hermes Bundle，`preparation` 层级正确，且与 0.3.6 bundle 的差异证明新代码确实被打包。
- 依赖 AI Key 的业务流程因无 Key 与费用授权全部标记 UNVERIFIED；本轮无 FAIL。
- 按要求停在此处，等待人工评审。

---

<a id="report-apk11realaitestplan"></a>
## APK-1.1 收口与真实 AI 小样本验收方案

<a id="report-apk11realaitestplan-apk-1-1-收口与真实-ai-小样本验收方案"></a>

- 日期：2026-11-09
- 项目：轻食记 AI 健康管理 App
- 版本提交：`362223c`（`chore(release): bump version to 0.3.7 (versionCode 23)`）
- 验收 APK：`health-ai-app/artifacts/轻食记-0.3.7-vc23-apk11-arm64.apk`（构建于 10:21，内容对应 `362223c` 代码基线）
- 注意：当前 HEAD `3e12273`（10:58，UI polish）**未包含在本轮已安装的 APK 中**；本方案、UI 文案与验收均以 APK 内实际 bundle 为准，不重新构建
- APK SHA-256：`e1bdfb9c3936c0dce3c576e33a6c431eaf369eca43d0b295376a59d6b880b6d1`
- 状态：**仅方案，未发起任何真实 DeepSeek 请求**
- 方案修订（2026-11-09）：S1 蘸料独立识别并独立计入；S2 烤全鱼优先估算整份可食部分；首轮每个场景仅 1 次实际请求，总计上限 4 次，任何失败不自动追加请求

---

<a id="report-apk11realaitestplan-1-git-版本收口"></a>
### 1. Git 版本收口

| 项目 | 内容 |
| --- | --- |
| 初始 HEAD（他人/本机先前提交） | `26f4c06`「0.3.7」，把版本文件与全部历史未跟踪文档、`md1.md` 混在同一提交 |
| 处理方式 | 经用户批准的 `git reset --soft HEAD~1` + 取消暂存（不改工作区），再仅暂存版本文件 |
| 版本提交 | **`362223c`** `chore(release): bump version to 0.3.7 (versionCode 23)` |
| 提交内容 | 仅 `health-ai-app/package.json`、`health-ai-app/package-lock.json`（4 行：`0.3.6→0.3.7`、`22→23`、lock 两处 version） |
| 历史文档 | 全部恢复为未跟踪状态，原样保留（`docs/reports/*`、`md1.md` 等），未提交、未删除 |
| 远程 | 未推送；`master` 无上游 |
| 当前 HEAD（方案生成后新增） | `3e12273 feat(ui): polish recognition status…`（10:58）；**未重新构建，不在验收 APK 内** |
| APK | 未重新构建；文件大小 35,433,200 字节、mtime `11月 9 10:21`、SHA-256 不变 |

工作树最终状态：除上述未跟踪文档外干净；版本差异已确认只包含版本号与 `androidVersionCode`。

---

<a id="report-apk11realaitestplan-2-前置条件与安全边界"></a>
### 2. 前置条件与安全边界

- App 已在真机覆盖升级到 0.3.7 / vc23，不卸载、不清数据。
- 用户自行在 App 内录入并验证 DeepSeek Key；**Agent 不读取、不导出、不记录 Key**。
- Key 首次录入或重新测试会产生 **1 次真实的 96×96 小图验证请求**（`testDeepSeekKey`）；该请求**不计入首轮 4 次识别上限**，如需要须**单独取得用户批准**后执行。
- 真实识别测试会创建新的餐食/照片记录；默认**全部保留**，除非用户另行批准清理。
- 不执行 `git clean`、不推送远程、不修改正式数据中的既有档案与目标。
- 每个场景只在用户当场确认费用后发送；任何「上次请求可能已送达」的状态必须重新确认，不能自动续发。

---

<a id="report-apk11realaitestplan-3-首轮请求上限与失败策略"></a>
### 3. 首轮请求上限与失败策略

**首轮真实验收以「每场景 1 次实际请求」为硬约束，4 次是首轮总请求上限，不是每个场景各自最多 3 次。**

| 规则 | 内容 |
| --- | --- |
| 单场景请求上限 | **1 次实际请求**（S1、S2、S3、S4 各 1 次） |
| 首轮总上限 | **4 次识别请求**（S1 1 + S3 1 + S4 1 + S2 1，按执行顺序） |
| 自动重试 | **首轮禁用**：任何错误都不自动追加请求 |
| 可重试错误的处置 | 若 App 进入 `retry_wait`（网络/超时/限流/5xx/unknown），立即停止队列（必要时 `adb shell am force-stop com.aihealth.mvp` 或断网），阻止第二次实际发出；如已发出，如实记录为超预算并暂停全部测试 |
| 送达不确定 | 进入 `delivery_uncertain`，必须**人工重新授权**后才可再发；重新授权另计 1 次，需单独批准，不自动续发 |
| 解析失败 / Token 截断 | `response_parse`、`finish_reason=length` **不重试**；截断结果不采用，任务直接失败并保留上一份可用结果 |
| 认证 / 余额 | `auth`、`insufficient_balance` 立即暂停 Key，停止后续场景 |
| Key 验证请求 | 如需要，**单独取得批准**；不计入首轮 4 次识别上限 |

首轮执行前需再次确认：4 次识别请求是总预算，任一场景失败都不得由 App 或 Agent 自行补发第 2 次。

---

<a id="report-apk11realaitestplan-4-四个测试场景"></a>
### 4. 四个测试场景

<a id="report-apk11realaitestplan-s1-水饺-数量-重量与热量合理性"></a>
#### S1 水饺：数量、重量与热量合理性

| 项目 | 内容 |
| --- | --- |
| 初始状态 | App 无餐食（或使用专用测试餐）；健康档案/目标不变 |
| 照片 | 1 张：白绿两色水饺约 10–15 个同盘，旁有蘸料小碟，自然光俯拍；合成图或用户自备图，去除 EXIF |
| 操作 | 首页「+」→ 拍照/相册 → 费用确认 → 识别 → 结果页 |
| 预期请求 | **1 次**（首轮唯一一次）；不自动重试 |
| 验收标准 | 1) 每个计入食物都有 `portion`，`count` 为整数区间且下限≤上限，`unit_g` 在合理范围；2) `estimated_portion_g` 与「数量中值 × 单件中值」偏差 ≤ 30%（人工核对）；3) 热量落在 150–260 kcal/100g 的合理带，且总热量=各食物之和；4) **蘸料必须作为独立条目识别**：有体积/盛具依据时进入 `food_items`，用自己的 `estimated_portion_g`（约 10–30 g）与热量独立计入，**其重量不得并入水饺的重量或数量**；只有视觉证据确实无法支撑任何可食量时才进入 `excluded_items`，并带 `intake_estimable=false` 与 `exclusion_reason`；5) 结果页、详情页、首页日汇总数字一致且只计一次，蘸料独立行可见；6) 若缺 `portion`/截断/缺营养，必须明确失败且不产生营养——记为 FAIL 证据，不得算 PASS |
| 采集 | 结果页、详情页、首页截图；脱敏抄录食物名、`estimated_portion_g`、`portion.count/unit_g`、kcal/蛋白/脂肪/碳水；DeepSeek 控制台该时间窗的请求时间、token 与扣费记录（release 包不输出业务日志） |

<a id="report-apk11realaitestplan-s2-烤全鱼-整份可食部分优先估算"></a>
#### S2 烤全鱼：整份可食部分优先估算

| 项目 | 内容 |
| --- | --- |
| 初始状态 | 独立测试餐，无其它照片 |
| 照片 | 1 张：整条烤鱼（可含多人餐具与共享摆盘），鱼身与可食范围清晰可见，不做遮挡 |
| 操作 | 同 S1；识别后默认 1 份，在详情分别切到 ½、¼ 验证换算，再决定保留哪个比例作为测试记录 |
| 预期请求 | **1 次**（首轮唯一一次）；不自动重试 |
| 验收标准 | 1) **多人餐具或共享场景本身不是排除理由**；只要鱼身和份量证据可读，必须进入 `food_items`，带 `scope=whole_dish`（或 `meal`）、`visual_evidence`、`estimated_portion_g` 与上下限，热量按可食部分估算（排除骨刺，按 Prompt 要求）；2) 默认 `intake_ratio=1`，日汇总计入整份；切到 ½ 或 ¼ 后日汇总按比例更新且只计一次；3) 只有视觉证据确实不足（鱼身被遮挡、无法判断份量、不在画面内）才允许进入 `excluded_items`，并带 `intake_estimable=false` 与 `exclusion_reason`；4) 共享调料/配菜按各自证据独立计入或独立排除，不得连带整条鱼一起排除；5) 重复候选标 `duplicate` 且不计入；6) 若缺 `portion`/截断/缺营养，明确失败且不产生营养 |
| 采集 | 结果页与详情截图（1 份、½、¼ 三种状态）；抄录重量区间、热量、scope、visual_evidence 与排除理由；token/费用证据同 S1 |

<a id="report-apk11realaitestplan-s3-单照片重新识别-½-¼-摄入比例继承"></a>
#### S3 单照片重新识别：½ / ¼ 摄入比例继承

| 项目 | 内容 |
| --- | --- |
| 初始状态 | 复用 S1 的同一餐（**只有 1 张照片**）；先在结果页把「水饺」设为 **½ 份**（可再把第二个食物设为 **¼ 份**），记录修改前总热量与各食物比例 |
| 操作 | 详情 → 补充说明（如「这是水饺，请按个数重新估算」）→ 确认费用并发送；不新增照片 |
| 预期请求 | **1 次**（首轮唯一一次）；不自动重试 |
| 验收标准 | 1) 新结果中与旧记录**同名且唯一**的食物保留 0.5 / 0.25；2) 名字变化或出现多个同名导致无法安全匹配时，比例重置为 1，并在结果页显示「无法安全匹配原比例，已重置为 1 份，请确认」；3) 照片数仍为 1，餐食 revision +1；4) 旧快照不重复计入，日汇总=新食物 kcal × 新比例且仅一次；5) 新识别失败时保留原估算与原比例，显示失败，不写坏数据；6) 结果页不得静默丢失比例 |
| 采集 | 修改比例前后详情截图、警告文案截图；抄录旧/新食物的 `intake_ratio`、kcal、总热量；请求与 token 证据 |

<a id="report-apk11realaitestplan-s4-追加第二张照片-费用确认-照片合并-营养去重-返回详情"></a>
#### S4 追加第二张照片：费用确认、照片合并、营养去重、返回详情

| 项目 | 内容 |
| --- | --- |
| 初始状态 | 复用 S1/S3 的餐食（**已有 1 张照片与识别结果，必须复用，不新建餐食**）；记录当前照片数、食物列表、总热量 |
| 照片 | 第 2 张同餐照片：另一角度/另一部分，可包含一道已计入的菜和一样新食物 |
| 操作 | 详情 → 添加照片 → 拍照/相册 → 追加页（照片已保存，确认前不发送）→ 「确认费用并识别」→ 完成后返回详情 |
| 预期请求 | **1 次追加请求**（首轮唯一一次）；不自动重试；不得从零建餐额外消耗请求 |
| 验收标准 | 1) 确认前不发请求：照片为 `local_saved`、任务 `queued` 且无有效授权；追加页显示「照片已保存到这餐；确认费用前不会发送 AI 请求」；2) 确认后请求体只含**新照片**，旧照片不重发；3) 成功后照片数=2、revision +1，原有食物与营养保持不变；4) 营养去重：新照片同名菜并入后不得产生旧食物的重复副本，总热量=所有 active 食物之和且只更新一次日汇总；5) `excluded_items` 跨照片去重展示（相同名称不重复）；6) 失败且餐食已变化时显示「照片已加入，更新失败，沿用上次结果」，照片保留、食物不变；7) 返回详情可见 2 张照片与更新后的总热量 |
| 采集 | 追加页（确认前）、费用确认弹窗、追加后详情（2 张照片/食物列表/总热量）截图；请求次数与 token/费用证据 |

---

<a id="report-apk11realaitestplan-5-数据采集与脱敏规范"></a>
### 5. 数据采集与脱敏规范

| 类别 | 方式 |
| --- | --- |
| UI 证据 | 每场景结果页、详情页、首页/日汇总截图；保存到 `docs/reports/assets/apk-1-1-real-ai/`（执行时创建） |
| 请求证据 | release 包 `__DEV__=false`，`logger` 不写 console，`adb logcat` 看不到业务请求事件；只能采集 DeepSeek 控制台时间窗与该任务 UI 状态。若需逐条 jobId/attempt/token/latency 证据，需另行批准安装可调试内部诊断包（同签名覆盖可保留数据，本轮不做） |
| Token | 每个任务在 SQLite 存 `prompt_tokens/completion_tokens/total_tokens`，但 release 包内部诊断不可见；以 **DeepSeek 控制台「用量/账单」** 时间窗为准逐次记录 |
| 费用 | 按 DeepSeek 官方当期单价：输入（文本 4,676 字符 system prompt + 1 张图片折算 token）× 单价 + 输出 token × 单价；以控制台账单实际扣费为准 |
| 脱敏 | 不记录 Key、Authorization、完整 base64；照片使用合成图或用户自备图并去 EXIF；截图中不出现姓名、地址等个人信息 |
| 本地输出 | 只抄录 UI 可见的食物名、重量、热量、portion 字段、比例与错误文案；失败摘要只存在 SQLite，release 包不可读取 |

**逐次请求记录表（执行时每次实际请求一行，费用以控制台为准）**

| # | 场景 | 发起时间 | 结果 / finish_reason | 控制台输入 tokens | 控制台输出 tokens | 控制台扣费 | 计入首轮 4 次 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | S1 水饺 |  |  |  |  |  | 是 |
| 2 | S3 重新识别 |  |  |  |  |  | 是 |
| 3 | S4 追加照片 |  |  |  |  |  | 是 |
| 4 | S2 烤全鱼 |  |  |  |  |  | 是 |
| K | Key 验证（如需） |  |  |  |  |  | 否（单独批准） |

说明：实际请求次数必须与上表一致；出现任何计划外的第 2 次发送（包括自动重试、人工重新授权、送达不确定重发），都要单独列出并立即暂停，等待批准。

参考规模：system prompt 4,676 字符，`max_tokens=2048`，模型 `deepseek-flash`；单次输出通常远低于上限，若触发 `finish_reason=length` 视为失败且不采用截断结果。

---

<a id="report-apk11realaitestplan-6-执行顺序与终止条件"></a>
### 6. 执行顺序与终止条件

1. 保留原顺序：**S1 水饺 → S3 同餐重新识别（比例继承）→ S4 同餐追加第二张照片 → S2 烤全鱼（独立餐）**。
2. 每个场景发起前由用户确认费用；每次只允许 1 次实际请求，请求结束后立即确认任务已结束，避免前台切换/网络恢复触发后续发送。
3. 若出现 `retry_wait` 或任何第 2 次发送迹象：立即停止队列（`adb shell am force-stop com.aihealth.mvp` 或断网），记录已发送次数，暂停全部测试等待批准。
4. 出现 `delivery_uncertain`：必须人工重新授权后才可再发；该次另计 1 次并需单独批准，不自动续发。
5. 出现 `response_parse` 或 `finish_reason=length`：不重试；截断结果不采用；S3/S4 应保留上一份可用结果与比例。
6. 出现 `auth` / `insufficient_balance`：暂停 Key，停止后续场景。
7. **任何失败都不自动追加请求**；暂停后续场景，向用户报告每次实际请求、token 与费用后再决定。

---

<a id="report-apk11realaitestplan-7-待批准事项"></a>
### 7. 待批准事项

- **首轮总请求上限：4 次识别请求**（S1 / S3 / S4 / S2 各 1 次）；这是首轮总预算，**不是每个场景最多 3 次**。
- Key 验证如需要，**单独取得批准**，不计入 4 次；不批准则不执行。
- 执行时逐条记录每次实际请求与控制台 token/费用（见第 5 节表格）。
- 任何失败（含网络、超时、解析失败、截断、送达不确定）都**不自动追加请求**，暂停并报告等待批准。
- S3、S4 必须复用 S1 的餐食，避免额外建餐请求；S2 使用独立测试餐 1 次。
- 批准后才会录入真实 Key 并发起请求；批准前不进行任何收费调用。

---

<a id="report-apk11realaitestplan-8-附-git-收口核查命令与结果"></a>
### 8. 附：Git 收口核查命令与结果

```
$ git log --oneline -3
362223c chore(release): bump version to 0.3.7 (versionCode 23)
4d93b72 docs: add FIX-1.1 review and regression report
17ea81e fix(recognition): complete FIX-1.1 validation and legacy compatibility

$ git show --stat 362223c
 health-ai-app/package-lock.json | 4 ++--
 health-ai-app/package.json      | 4 ++--
 2 files changed, 4 insertions(+), 4 deletions(-)

$ git status --short
?? docs/reports/APK_1_1_ANDROID_ACCEPTANCE.md
?? docs/reports/CODE_REVIEW_2026-11-08.md
?? docs/reports/CODE_REVIEW_FIX_2026-11-08.md
?? docs/reports/FIX1_FINAL_ANDROID_ACCEPTANCE_2026-11-08.md
?? docs/reports/assets/
?? docs/reports/food-1-device-acceptance-prep.md
?? docs/reports/food-1-portion-estimation.md
?? docs/reports/ui-final-android-acceptance.md
?? docs/reports/ux-2-android-acceptance.md
?? docs/reports/ux-2-ui-and-photo-flow.md
?? md1.md

$ shasum -a 256 health-ai-app/artifacts/轻食记-0.3.7-vc23-apk11-arm64.apk
e1bdfb9c3936c0dce3c576e33a6c431eaf369eca43d0b295376a59d6b880b6d1
```

---

<a id="report-fix1finalandroidacceptance2026-11-08"></a>
## FIX-1 FINAL Android 真机回归验收报告

<a id="report-fix1finalandroidacceptance2026-11-08-fix-1-final-android-真机回归验收报告"></a>

- 日期：2026-11-08
- 项目：轻食记 AI 健康管理 App
- HEAD：`c5c37e336995014267143af9ce77400f56710677`（master，工作区仅未跟踪文档）
- 真机：Xiaomi `23013RK75C`，Android 15，`arm64-v8a`
- 最终结论：**部分 PASS / 多项 UNVERIFIED / 无 FAIL**
- 未卸载应用、未清除用户数据、未推送远程、未执行 Git 写操作

> 说明：设备上安装的旧版 Key 状态为「未设置」。真实 DeepSeek 调用必须经用户明确授权，本轮未配置或注入 Key，因此所有依赖识别结果的场景（F-03、F-04 追加识别、F-01、F-02、FOOD-3、UX-2 识别中页面等）只能标记 **UNVERIFIED**。自动化 864 项已通过，作为代码级证据。

---

<a id="report-fix1finalandroidacceptance2026-11-08-1-apk-信息"></a>
### 1. APK 信息

| 项目 | 内容 |
| --- | --- |
| APK | `artifacts/轻食记-0.3.6-vc22-fix1-arm64.apk` |
| 大小 | 35,429,056 字节 |
| SHA-256 | `88969f1d0dcca89e3954b92a3d7d50b2a83d286dcf66c9bffd06e23461dcff0b` |
| 包名 | `com.aihealth.mvp` |
| 版本 | 0.3.6 / versionCode 22 |
| 签名证书 SHA-256 | `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e` |
| 历史签名一致 | 是；与设备旧版及 0.3.3 历史发行包一致 |
| ABI | 仅 `arm64-v8a` |
| minSdk / targetSdk | 24 / 36 |
| 构建方式 | EAS CLI 27.3.0，`preview --local --non-interactive --freeze-credentials`，remote keystore `FS8WUE-ZCK (default)` |

构建说明：EAS 输出 `Build successful`，APK 已写入 artifacts。命令最终退出码为 1，原因是构建结束后的沙箱清理不允许访问 Kotlin/Gradle 缓存临时文件，不代表 APK 构建失败；独立 `apksigner`、`aapt2` 与安装校验均通过。

---

<a id="report-fix1finalandroidacceptance2026-11-08-2-设备与旧数据基线"></a>
### 2. 设备与旧数据基线

| 项目 | 升级前 | 升级后 |
| --- | --- | --- |
| 包名 | `com.aihealth.mvp` | 同 |
| 版本 | 0.3.3 / versionCode 19 | 0.3.6 / versionCode 22 |
| 证书 SHA-256 | `f14d413f...83769e` | 同 |
| firstInstallTime | 2026-11-08 17:16:27 | 同（未卸载、未清数据） |
| lastUpdateTime | 2026-11-08 17:16:27 | 2026-11-08 22:25:48 |
| 健康档案 | 21 岁 / 186 cm / 93.5 kg / BMI 27.0·超重 / 久坐 / 每周 1–2 次 | 同，BMI 显示改为 `27.0`（无分类后缀） |
| 目标 | 2300 kcal/天 | 2300 kcal/天 |
| 餐食记录 | 0 条 | 0 条（升级后测试餐食已删除，恢复原状态） |
| AI Key | 未设置 | 未设置 |

设备旧数据只包含健康档案与目标，没有餐食、照片或任务，因此：
- 档案/目标 v9→v10 升级与保留：**PASS**
- 餐食/照片/任务数据升级：**UNVERIFIED**
- 早期已完成追加任务兼容：**UNVERIFIED**（设备无历史追加任务）

---

<a id="report-fix1finalandroidacceptance2026-11-08-3-pass-fail-unverified"></a>
### 3. PASS / FAIL / UNVERIFIED

| 项目 | 结果 | 证据/说明 |
| --- | --- | --- |
| APK 构建与签名 | **PASS** | 版本、ABI、证书、SHA 均校验通过；与历史签名一致 |
| 同签名覆盖安装 | **PASS** | `adb install -r` 成功；versionCode 22；未卸载、未清数据；firstInstallTime 不变 |
| v9→v10 档案数据保留 | **PASS** | 年龄/身高/体重/活动/运动频率/2300 目标全部保留；无迁移崩溃 |
| v9→v10 餐食数据保留 | **UNVERIFIED** | 旧设备 0 条餐食、0 张照片，无可比对样本 |
| 我的页 BMI 只显示数字 | **PASS** | 升级后显示 `27.0`，不再显示「· 超重」 |
| 版本展示 | **PASS** | 「我的」显示 `轻食记 0.3.6` |
| 普通拍照保存/照片持久化 | **PASS** | 无 Key 拍照后显示「照片保存在本机，尚未发送」；重启后记录与照片仍在；测试后已删除 |
| 重启不自动发送（无 Key 新照片） | **PASS** | 重启后仍为「等待设置 AI Key」，无 DeepSeek 日志 |
| F-03 比例保留（½/¼） | **UNVERIFIED** | 无识别结果、无 Key；需真实识别或预置数据 |
| F-03 重置警告与可修改 | **UNVERIFIED** | 同上 |
| F-04 追加照片不自动发送 | **UNVERIFIED** | 无可追加的已识别餐食；无 Key；费用确认弹窗路径不可达 |
| F-04 费用确认/取消/只授权一次 | **UNVERIFIED** | 同上 |
| F-04 重启不自动发送（追加任务） | **UNVERIFIED** | 无追加任务样本 |
| F-04 delivery_uncertain | **UNVERIFIED** | 无真实或模拟请求状态 |
| F-01 仅未估算详情页恢复入口 | **UNVERIFIED** | 无 recognized_unestimated 餐食 |
| F-02 追加后原未估算证据保留 | **UNVERIFIED** | 无包含 excluded 证据的餐食 |
| F-02 早期 accepted append 兼容 | **UNVERIFIED** | 设备无历史餐食/追加任务；静态已知限制见第 6 节 |
| FOOD-3 ¼/½/1 与首页一致 | **UNVERIFIED** | 无识别/营养数据 |
| UX-2 追加独立识别页/返回原餐食 | **UNVERIFIED** | 无已识别餐食；无 Key |
| 中文输入法/补充说明键盘避让 | **UNVERIFIED** | 补充说明入口依赖识别结果；未在真机复现 |
| 识别处理中页面/返回首页 | **UNVERIFIED** | 无 Key，未进入识别中状态 |
| 真实 DeepSeek 请求与费用 | **PASS（0 次）** | Key 未设置；无 `deepseek.request` 日志；未产生费用。未执行真实调用，因为未被授权且无 Key |

**FAIL：无。**

---

<a id="report-fix1finalandroidacceptance2026-11-08-4-已执行的复现步骤与结果"></a>
### 4. 已执行的复现步骤与结果

<a id="report-fix1finalandroidacceptance2026-11-08-4-1-覆盖升级"></a>
#### 4.1 覆盖升级

1. 确认旧包：`0.3.3 / vc19`，证书 `f14d413f...83769e`。
2. 拉取旧包独立校验证书，与历史发行证书一致。
3. 用同证书新包执行 `adb install -r`，保留数据；`versionCode=22`。
4. 启动 App，健康档案、目标、版本、BMI 均正确；`firstInstallTime` 未变化。
5. 结果：PASS（档案数据）；餐食数据无样本，UNVERIFIED。

<a id="report-fix1finalandroidacceptance2026-11-08-4-2-普通拍照保存与重启"></a>
#### 4.2 普通拍照保存与重启

1. 无 Key 状态点击「记录一餐」，拍照后显示「照片保存在本机，尚未发送」，无自动请求。
2. 关闭「去设置 / 先存下来」弹层，进入识别结果页：状态「等待设置 AI Key」，照片已保存，不发送。
3. 返回首页显示「饮食记录 · 1 条」；强制停止并重启后仍显示该记录与照片。
4. 结果：PASS（照片/记录持久化、无自动发送）。测试餐食已通过详情菜单删除，首页恢复 0 条。

<a id="report-fix1finalandroidacceptance2026-11-08-4-3-未执行项"></a>
#### 4.3 未执行项

- F-03/F-01/F-02/F-04 追加流程均依赖已识别餐食或已验证 Key；设备 Key 为「未设置」，且无历史识别数据。
- 真实 DeepSeek 调用需要用户明确授权并提供/输入 Key；本轮未获得授权，未发起任何请求。
- 中文输入法补充说明、识别处理中页面、返回首页按钮、delivery_uncertain 等未在真机复现。

---

<a id="report-fix1finalandroidacceptance2026-11-08-5-待修复-待确认问题"></a>
### 5. 待修复/待确认问题

1. **追加费用确认弹窗标题文案**：当前标题为「重新识别这份餐食？」，对首次追加费用确认不够准确，建议后续改为「确认识别这张新增照片？/确认识别费用？」。低风险 UI 文案，本轮未修改授权逻辑。
2. **删除确认文案**：在 queued、无 Key 的餐食上，删除确认仍显示「这一餐正在识别」，实际只是排队等待。低风险文案问题，未修改。
3. **日志警告**：真机 logcat 出现重复 `ReactNativeJS: ".5" is not a valid number or percentage string.`，与相机扫描线 SVG `Stop offset=".5"` 相关，非本轮修复引入；建议后续单独清理。
4. **历史 accepted append 证据兼容**：修复前已 accepted 的追加任务没有 `carried_excluded_items`；原任务 JSON 仍保留，但当前 UI 不会自动重新展示原照片的 excluded 证据。设备无历史样本，UNVERIFIED；如需追溯展示，需要读取聚合或一次性回填，不新增数据库版本。

---

<a id="report-fix1finalandroidacceptance2026-11-08-6-结论"></a>
### 6. 结论

- **PASS**：APK 构建/签名、同签名覆盖安装、档案数据 v9→v10 保留、BMI/版本 UI、普通拍照保存与重启持久化、无未授权 AI 请求（0 次）。
- **UNVERIFIED**：F-03、F-04 追加费用确认、F-01、F-02、FOOD-3、UX-2 识别中页面、中文输入法补充说明、餐食数据迁移、早期追加任务兼容。
- **FAIL**：无。

未卸载应用、未清除用户数据、未推送远程、未构建生产包。需要用户明确授权真实 DeepSeek 调用并提供已验证 Key 后，才能完成 F-03/F-01/F-02/F-04 的真机识别类验收。

---

<a id="report-android0312dualpackageacceptance"></a>
## ANDROID-ACCEPTANCE-041：轻食记 0.3.12 独立内测版真机验收

<a id="report-android0312dualpackageacceptance-android-acceptance-041-轻食记-0-3-12-独立内测版真机验收"></a>

- 验收日期：2026-11-09（Asia/Shanghai）
- 验收对象：`health-ai-app/artifacts/轻食记-0.3.12-vc28-single-request-arm64-metadatafix.apk`
- 设备序列号：`9bf4704`
- 测试性质：零费用真机验收；全程离线；未执行真实 DeepSeek 请求
- 约束遵守：未修改源码、未构建新 APK、未卸载/覆盖/清理正式版、未读取或导出正式版私有数据、未提交 Git、未推送远程

---

<a id="report-android0312dualpackageacceptance-1-真机系统与-abi"></a>
### 1. 真机系统与 ABI

| 项目 | 值 |
| --- | --- |
| 厂商 / 型号 | Xiaomi / 23013RK75C（mondrian） |
| Android 版本 | Android 15（SDK 35） |
| CPU ABI | `arm64-v8a` |
| ABI 列表 | `arm64-v8a, armeabi-v7a, armeabi` |
| 设备连接 | USB ADB，序列号 `9bf4704` |

安装前已记录设备包状态：

| 包名 | 版本 | 状态 |
| --- | --- | --- |
| `com.aihealth.mvp`（正式版） | 0.3.10（versionCode 26） | 已安装，firstInstallTime 2026-11-08 17:16:27，lastUpdateTime 2026-11-09 12:07:46 |
| `com.aihealth.mvp.dev`（开发版） | 0.2.1（versionCode 18） | 已安装，未做任何操作 |
| `com.aihealth.mvp.single`（内测版） | — | 安装前不存在 |

> 说明：正式版当前安装版本为 0.3.10，不是 0.3.12；本轮仅安装 0.3.12 独立内测包，未升级或改动正式版。

---

<a id="report-android0312dualpackageacceptance-2-apk-校验"></a>
### 2. APK 校验

| 项目 | 实际值 | 预期 | 结果 |
| --- | --- | --- | --- |
| SHA-256 | `ffc03ae05345afa48384923a832d3817b579f34cd9ceb65f2d0c0a8113a2dccf` | 同左 | PASS |
| applicationId | `com.aihealth.mvp.single` | `com.aihealth.mvp.single` | PASS |
| versionName | `0.3.12` | `0.3.12` | PASS |
| versionCode | `28` | `28` | PASS |
| 显示名称 | `轻食记·单次请求内测` | `轻食记·单次请求内测` | PASS |
| native-code | `arm64-v8a` | `arm64-v8a` | PASS |
| 单次请求保护 | manifest `com.aihealth.build.singleRequest=true` | `true` | PASS |
| allowBackup | `false` | — | 记录项 |
| 签名 | APK Signature Scheme V2，证书 SHA-256 `710af756c3a43bc542836bf50b2b23e8b664c0500701bcf4bd75f507590cf101` | — | 记录项 |

安装前重新计算 SHA-256，与任务给定值完全一致；未安装此前两个 metadata 校验失败的 APK。

---

<a id="report-android0312dualpackageacceptance-3-安装结果"></a>
### 3. 安装结果

- `adb install` 首次执行被 MIUI 拦截：`INSTALL_FAILED_USER_RESTRICTED: Install canceled by user`。
- 改用 `adb push` 到 `/data/local/tmp` 后执行 `pm install`，初期同样被拦截；设备唤醒解锁后再次执行 `pm install -r -t`，返回 `Success`。
- 安装方式：普通覆盖式 `pm install`（包此前不存在），未卸载正式版，未使用卸载重装。
- 安装后系统登记：
  - versionName `0.3.12`、versionCode `28`
  - firstInstallTime / lastUpdateTime：`2026-11-09 19:09:00`
  - dataDir：`/data/user/0/com.aihealth.mvp.single`
  - primaryCpuAbi：`arm64-v8a`

安装结果：**PASS**。

> 备注：过程中未出现需要卸载正式版才能安装的情况；MIUI 的 USB 安装限制仅影响 ADB 安装通道，与包冲突无关。

---

<a id="report-android0312dualpackageacceptance-4-双包共存证据"></a>
### 4. 双包共存证据

安装完成后 `pm list packages | grep aihealth` 输出：

```
package:com.aihealth.mvp
package:com.aihealth.mvp.single
package:com.aihealth.mvp.dev
```

- 正式版 `com.aihealth.mvp`：0.3.10 / vc26，firstInstallTime 与 lastUpdateTime 与安装前完全一致。
- 内测版 `com.aihealth.mvp.single`：0.3.12 / vc28，独立 dataDir。
- 开发版 `com.aihealth.mvp.dev`：未做任何操作，仍然存在。
- 系统“应用信息”页显示内测版名称为 `轻食记·单次请求内测`、版本 `0.3.12`。

双包共存：**PASS**。

---

<a id="report-android0312dualpackageacceptance-5-首次启动与稳定性结果"></a>
### 5. 首次启动与稳定性结果

<a id="report-android0312dualpackageacceptance-5-1-首次启动"></a>
#### 5.1 首次启动

首次安装后直接冷启动时，应用未显示欢迎/建档页，档案页已有 21 岁、186 cm、93.5 kg、久坐、已确认 2300 kcal 目标。为排除“继承正式版数据”的可能，对**内测包自身**执行 `pm clear com.aihealth.mvp.single`（未触碰正式版），再次冷启动：

- 显示欢迎页：`轻食记 / 拍一张照片，记下这一餐。`、`开始建档`。
- 进入 5 步建档，年龄、身高、体重均为空（`—` / `尚未填写`）。

由此确认：清空前出现的档案属于**同一内测包的历史残留数据**（此前环境中存在同包数据，安装未清理），不是正式版数据继承。清空后真实首启行为正常。

完成建档：

- 性别：男
- 年龄：21
- 身高：186 cm
- 体重：93.5 kg
- 活动水平：经常走动
- 运动频率：每周 1–2 次
- 目标：健康维持

首次保存时因年龄未填，应用按“资料不完整，可保存草稿；不会生成目标”保存草稿；补全年龄后重新保存，预览目标为 `3200 kcal/天`、蛋白质 160.0 g、脂肪 106.7 g、碳水 400.0 g，确认启用后首页显示 `参考目标 3200 kcal · 已摄入 0`。

观察项：年龄/身高/体重的文本输入需要按回车确认后才会提交到刻度尺；直接用返回键收起键盘后继续，数值不会提交（本轮曾出现输入 93.6 未保存、仍为 93.5 的现象）。这不是崩溃，但属于交互可发现性问题，建议后续优化。

首次启动：**PASS**（以清空单包后的真实首启为准）。

<a id="report-android0312dualpackageacceptance-5-2-稳定性"></a>
#### 5.2 稳定性

| 项目 | 结果 |
| --- | --- |
| 冷启动 3 次 | Status ok，TotalTime 425 / 402 / 399 / 417 ms（另含两次 394 / 392 ms） |
| 前后台切换 | HOME 后回到应用 91 ms，状态保持 |
| 关闭后重新启动 | force-stop 后冷启动正常，档案与餐食记录均恢复 |
| 相册权限 | 使用系统 Photo Picker，`READ_MEDIA_IMAGES` 未授予、`READ_MEDIA_VISUAL_USER_SELECTED` 未授予，仍可正常选图 |
| 相机权限 | 首次进入弹出相机权限，选择“本次使用允许”后相机预览正常；appops 为 foreground；关闭相机后无记录产生 |
| 本地数据库初始化 | `libexpo-sqlite.so` 加载成功，多次冷启动后数据可读写、可持久化 |
| Android 系统返回键 | 详情页返回列表正常；首页返回键使应用退到后台，进程存活，重新进入 115 ms |

稳定性：**PASS**。

---

<a id="report-android0312dualpackageacceptance-6-sqlite-照片-key-隔离结果"></a>
### 6. SQLite、照片、Key 隔离结果

| 项目 | 证据 | 结果 |
| --- | --- | --- |
| SQLite | 两包 dataDir 分别为 `/data/user/0/com.aihealth.mvp` 与 `/data/user/0/com.aihealth.mvp.single`；内测包代码使用独立库名 `health_data_single.sqlite`；真实首启档案为空、餐食为 0 | PASS（运行时） |
| 照片 | 相册照片经系统 Photo Picker 导入，仅在内测包餐食详情显示“本机餐食照片 / 查看大图”；正式版未打开、未读取 | PASS（运行时） |
| API Key | 内测版“AI 与 Key”页初始为“未设置”，照片详情显示“等待设置 AI Key”；未继承任何 Key | PASS |
| 新数据归属 | 内测版新建档案与 11/8 晚餐记录仅在内测版可见，重启后仍存在；正式版安装身份未变化 | PASS（运行时） |
| 文件级路径核对 | 内测包为 release 构建，`run-as` 报 `package not debuggable`；按约束不读取正式版私有数据 | BLOCKED |

补充：APK `allowBackup=false`，`adb shell dumpsys package` 显示正式版安装时间与数据目录未变化；本轮未对正式版执行任何安装、清理、启动或数据读取操作。

> 说明：以上“PASS（运行时）”表示已通过应用界面、包管理信息、真实首启空数据与重启持久化验证；未进行文件系统级的 SQLite/SecureStore/照片路径比对，该部分列入未验证事项。

---

<a id="report-android0312dualpackageacceptance-7-零费用功能验收表"></a>
### 7. 零费用功能验收表

<a id="report-android0312dualpackageacceptance-a-初次启动"></a>
#### A. 初次启动

| 项目 | 结果 | 证据摘要 |
| --- | --- | --- |
| 健康档案首次进入正常 | PASS | 清空单包后显示欢迎页与空档案；完成 5 步建档 |
| 本地资料可保存 | PASS | 男/21/186/93.5/经常走动保存成功，目标 3200 kcal，重启后保持 |
| 不显示正式版原有餐食记录 | PASS | 首启及清空后均为 0 kcal、无餐食记录 |
| 不自动获取正式版 DeepSeek Key | PASS | “AI 与 Key”显示未设置；照片不自动发送 |
| 无异常崩溃或无限加载 | PASS | 多次冷启动均进入首页，无 FATAL/ANR |

<a id="report-android0312dualpackageacceptance-b-本地饮食记录"></a>
#### B. 本地饮食记录

| 项目 | 结果 | 证据摘要 |
| --- | --- | --- |
| 相册选择 | PASS | 系统 Photo Picker 打开并成功选择照片 |
| 选择取消 | PASS | 关闭选择器后返回饮食页，仍为 0 记录 |
| 拍照取消 | PASS | 相机权限允许后预览正常，点击关闭返回，无记录产生 |
| 本地照片持久化 | PASS | 保存后重启，餐食详情仍显示“本机餐食照片 / 查看大图” |
| 记录时间归属 | PASS | 补记记录显示 `11月8日 18:30`，日期与晚餐归属正确；18:30 为晚餐时段默认时间，未验证是否可改为实际拍摄时间 |
| 补记日期与餐次 | PASS | 选择 11 月 8 日 + 晚餐，确认补记后记录归属正确 |
| 重启后的本地状态恢复 | PASS | force-stop 后冷启动，档案 3200 kcal 与 11/8 待处理记录均恢复 |
| 首页与饮食页的数据展示 | PASS | 首页 11/8 显示“有记录”、晚餐暂无热量数据；饮食页显示待处理 1、晚餐 18:30 |
| 离线 AI 识别结果 | NOT TESTED | 设备离线且未配置 Key，未伪造识别结果 |

<a id="report-android0312dualpackageacceptance-c-ai-费用保护"></a>
#### C. AI 费用保护

| 项目 | 结果 | 证据摘要 |
| --- | --- | --- |
| 未授权不应主动请求 AI | PASS | 照片保存后显示“照片已保存，AI 未设置”“这张照片尚未确认当前 Key 的费用，不会自动发送” |
| 费用确认弹窗能够展示 | PASS | 输入占位假 Key 后点“测试并保存”，弹出“测试这个 Key？先用一张内置测试图调用一次 DeepSeek。这次测试也可能产生费用……” |
| 点击取消不授权请求 | PASS | 连续两次点击“取消”，无请求、无任务、Key 未保存 |
| 重复触发确认不产生重复任务授权 | PASS | 两次弹窗均只有单一确认入口；取消后“识别未完成 0 条”，1 张照片仍待识别 |
| 已授权但离线失败不无限重试 | NOT TESTED | 未使用真实 Key，未进入已授权分支 |

补充证据：

- 系统“应用信息”显示内测版“流量消耗 0 B”。
- 测试期间及结束后 `ping 223.5.5.5` 均返回 `Network is unreachable`；Wi-Fi 与移动数据始终关闭。
- 日志中未发现应用向 DeepSeek 或任何外部地址发起的请求。

<a id="report-android0312dualpackageacceptance-d-隔离性"></a>
#### D. 隔离性

| 项目 | 结果 | 证据摘要 |
| --- | --- | --- |
| 正式版安装身份未变化 | PASS | 版本 0.3.10/vc26、firstInstallTime、lastUpdateTime 与安装前一致 |
| 内测版没有继承正式版健康档案 | PASS | 清空单包后真实首启档案为空；未继承正式版档案 |
| 内测版没有继承正式版餐食记录 | PASS | 首启及清空后餐食记录均为 0 |
| 内测版没有继承正式版 Key | PASS | AI 与 Key 显示未设置，照片不自动发送 |
| 新建本地数据只属于内测版 | PASS | 新档案与记录仅在小包内可见，正式版身份未变化 |
| 内测版重启后数据仍然存在 | PASS | force-stop 后档案与记录均恢复 |

---

<a id="report-android0312dualpackageacceptance-8-崩溃和异常日志摘要"></a>
### 8. 崩溃和异常日志摘要

采集范围：安装、首启、建档、相册/相机、补记、AI Key 弹窗、多次冷启动与前后台切换。

未发现：

- `FATAL EXCEPTION`
- `ANR in com.aihealth.mvp.single`
- `SQLiteException` / `SQLiteDatabaseCorrupt`
- Hermes / React Native JS 未捕获异常
- Expo 模块初始化失败

正常日志：

- `ExpoModulesCore: ✅ Expo Modules v2 installed 3 module(s)`
- `ReactNativeJS: Running "main"`
- `libexpo-sqlite.so ... ok`
- `ExpoPhotoTemp: recovery.finished staleSessions=1 activeSessions=1 partFiles=0 completeFiles=0 failures=0`（多次重启后的会话恢复，无失败）

非阻断警告：

- `ExpoModulesV2: ... does not implement io.github.expo.modules.v2.Enumerable ...`（release/R8 枚举相关警告，未观察到功能异常）
- `ExpoModulesCore: Introspectable data is missing for class ... DocumentScannerOptions ...`（反射回退警告，未观察到功能异常）
- `WindowManager: Exception thrown during dispatchAppVisibility ... DeadObjectException`（仅出现在测试主动 force-stop 时，系统窗口正在退出，属测试操作引起的系统侧日志）

---

<a id="report-android0312dualpackageacceptance-9-未验证事项"></a>
### 9. 未验证事项

1. 真实 DeepSeek 请求、识别准确率、食物列表生成结果（本轮禁止真实请求）。
2. 餐食详情中的“识别/发送”费用确认弹窗与“同意并发送”实际路径（未配置有效 Key，未执行付费链路）。
3. “已授权但离线失败时是否无限重试”的重试策略（未进入已授权分支）。
4. 文件系统级的 SQLite、照片、SecureStore/Key 路径比对（内测包为 release 构建，`run-as` 不可用；且按约束不读取正式版私有数据）。
5. 正式版数据库/照片/Key 内容的直接核对（按约束禁止读取或导出）。
6. 设备整机重启后的数据持久化（仅执行了应用级 force-stop 与冷启动）。
7. 相册/相机权限“拒绝”分支，以及权限被系统回收后的恢复流程。
8. 多照片并发补记、长时运行/内存压力、后台被杀等极端场景。
9. 补记时间 18:30 是否允许修改为实际拍摄时间；本轮仅验证日期与餐次归属。

---

<a id="report-android0312dualpackageacceptance-10-是否允许进入真实-deepseek-小样本测试"></a>
### 10. 是否允许进入真实 DeepSeek 小样本测试

**建议：允许进入，但需按以下条件执行。**

本轮零费用验收的阻断项均已通过：

- APK 身份、SHA-256、包名、版本、ABI、单次请求保护标识一致；
- 双包共存，正式版安装身份未被改动；
- 真实首启建档、保存、相册/相机取消、本地照片持久化、补记归属、重启恢复均正常；
- 未授权时照片只保存不发送，费用确认弹窗可展示，取消后无请求、无 Key 保存、无重复任务；
- 设备全程离线，内测版流量消耗 0 B，无致命崩溃或异常。

进入真实测试前建议：

1. 保持正式版离线、不登录、不操作；真实测试仅在内测包进行。
2. 如需完全干净的首启状态，先对 `com.aihealth.mvp.single` 执行一次 `pm clear`（不得清理正式版）。
3. 遵守单次请求保护：每场景仅 1 次实际请求，首轮总请求不超过 4 次，禁用自动重试；解析失败、Token 截断、送达不确定时人工重新授权。
4. 每次实际请求前确认费用弹窗并记录请求时间、场景、控制台费用。
5. Key 验证请求如需执行，单独取得批准。

---

<a id="report-android0312dualpackageacceptance-附录-关键操作记录-脱敏"></a>
### 附录：关键操作记录（脱敏）

- 安装前：`adb devices`、`getprop`、`pm list packages`、`dumpsys package com.aihealth.mvp`。
- 离线：`svc wifi disable`，确认 `wifi_on=0`、`mobile_data=0`、`ping 223.5.5.5` 失败、`api.deepseek.com` 解析失败。
- 安装：`adb push ... /data/local/tmp/single-0.3.12-vc28.apk` → `pm install -r -t ...` → `Success`。
- 首次启动：`am start -W -n com.aihealth.mvp.single/.MainActivity`。
- 清空单包验证真实首启：`pm clear com.aihealth.mvp.single`（仅内测包）。
- 本地记录：系统 Photo Picker 选图 → 补记 11/8 晚餐 → “先存下来” → 详情显示“等待设置 AI Key”。
- 费用保护：输入占位假 Key → “测试并保存” → 费用确认弹窗 → 两次“取消”；未点击“同意并测试”。
- 稳定性：三次 force-stop + 冷启动；HOME/BACK/重新进入；相册/相机权限；SQLite 初始化日志采集。
- 收尾：Wi-Fi 与移动数据保持关闭；正式版未启动、未读取、未修改。

---

<a id="report-apk0312singlerequestbuildreport"></a>
## 轻食记 0.3.12 / vc28 单次请求内测 APK 构建报告

<a id="report-apk0312singlerequestbuildreport-轻食记-0-3-12-vc28-单次请求内测-apk-构建报告"></a>

日期：2026-11-09（台北时间）

<a id="report-apk0312singlerequestbuildreport-本轮最终结论-build-metadata-fix-final"></a>
### 本轮最终结论（BUILD-METADATA-FIX FINAL）

最终重建的 APK 已通过项目校验器和静态验收，状态为 **静态验收 PASS，可进入 Android 双包并装测试**。修复提交及构建 SHA 均为 `c58708a95453b8b5ee07e1f92bd8dcb80041ce5b`。此前两份 APK 的失败记录保留在下方历史部分，不代表本次产物。

APK：`轻食记-0.3.12-vc28-single-request-arm64-metadatafix.apk`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.12-vc28-single-request-arm64-metadatafix.apk`）

SHA-256：`ffc03ae05345afa48384923a832d3817b579f34cd9ceb65f2d0c0a8113a2dccf`

Manifest：profile=`single-request`、gitSha=`c58708a95453b8b5ee07e1f92bd8dcb80041ce5b`、singleRequest=`true`，三项各一条。`npm run verify:apk` 通过。APK 为 `com.aihealth.mvp.single`、0.3.12/vc28、显示名「轻食记·单次请求内测」，只含 arm64-v8a；签名有效且证书 SHA-256 与既有测试包 EAS 凭据指纹一致。

完整构建日志：[eas-local-single-request-0.3.12-vc28-metadatafix.log](../../health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28-metadatafix.log)。未安装 APK；Android 真机双包并装及运行行为待验收。

<a id="report-apk0312singlerequestbuildreport-历史结论-元数据修复前两次构建"></a>
### 历史结论（元数据修复前两次构建）

EAS Local Build 成功生成两份 APK，均使用独立包名和单次请求构建配置。但项目 APK 校验脚本对两份产物都失败：APK Manifest 中缺少校验器要求的 profile、Git SHA、singleRequest 三项构建元数据。其他已检查的包名、版本、显示名、ABI、签名及 Hermes 单次开关均符合预期。

**当时没有可标记为验收通过或建议安装分发的 APK。** 以下两份 APK、成功和失败日志均保留。该结论适用于元数据修复前的两份 APK；最终修复版见本报告首节。

<a id="report-apk0312singlerequestbuildreport-eas-身份与签名凭据"></a>
### EAS 身份与签名凭据

- CLI：固定使用 eas-cli 27.3.0；验证输出为 eas-cli/27.3.0 darwin-arm64 node-v24.22.1。
- Node.js：v24.22.1；npm：11.19.1。使用默认 npm 缓存，没有设置临时缓存或 offline 模式。
- 登录身份：initial512；EAS 项目所有者：initial512s-team。
- 项目：@initial512s-team/app；Project ID：b471d863-d2f8-4935-a344-57b99d0b343c，与本地 app config 相同。
- Android 凭据通过 EAS credentials 交互摘要只读查看；只记录公开证书指纹，没有进入 Keystore 管理或 credentials.json 上传/下载菜单。
- 测试包 com.aihealth.mvp.single 关联 JKS，EAS 摘要中的证书 SHA-256 为 71:0A:F7:56:C3:A4:3B:C5:42:83:6B:F5:0B:2B:23:E8:B6:64:C0:50:07:01:BC:F4:BD:75:F5:07:59:0C:F1:01。
- 正式包 com.aihealth.mvp 关联 JKS，证书 SHA-256 为 F1:4D:41:3F:B4:10:3B:8A:A6:1A:01:71:01:01:6B:08:FB:C4:94:18:AD:33:4F:EE:8B:CA:36:0D:6E:83:76:9E。
- 两个包的公开证书指纹不同。两份新 APK 的签名证书 SHA-256 均与测试包指纹一致。
- EAS Local Build 日志显示使用远程 Android 凭据，并在临时 build 工作目录准备签名材料；未打印或手动导出私钥、Keystore 内容或密码，也未执行凭据替换操作。构建命令带有 --freeze-credentials。

<a id="report-apk0312singlerequestbuildreport-构建前配置"></a>
### 构建前配置

构建前 HEAD 为 3f80c633b8f3bf7a88b596a21c03b4fa5825ea8a，分支 master；已跟踪工作区和暂存区干净。

| 项目 | 结果 | 证据 |
|---|---|---|
| 版本 | PASS | package.json 版本 0.3.12，Android versionCode 28。 |
| single-request profile | PASS | eas.json 设置 APP_VARIANT=single-request、EXPO_PUBLIC_SINGLE_REQUEST_TEST=true，内部版及临时照片开关关闭。 |
| Android 身份 | PASS | 解析结果为 com.aihealth.mvp.single，显示名为「轻食记·单次请求内测」。 |
| 正式包与 preview | PASS | 普通应用配置仍为「轻食记」及 com.aihealth.mvp；preview 的单次开关仍为 false。 |
| ABI | PASS | withAndroidBuildSize 对 single-request 使用 arm64-v8a；两个 APK 归档中只含 lib/arm64-v8a。 |
| SQLite | PASS | migrations.ts 的最高迁移仍为 v10；没有迁移变更。 |

<a id="report-apk0312singlerequestbuildreport-历史构建尝试-元数据修复前"></a>
### 历史构建尝试（元数据修复前）

<a id="report-apk0312singlerequestbuildreport-指定命令构建"></a>
#### 指定命令构建

使用用户指定的 EAS Local Build 命令及默认 npm 缓存：

npx --yes eas-cli@27.3.0 build --profile single-request --platform android --local --non-interactive --freeze-credentials --output artifacts/轻食记-0.3.12-vc28-single-request-arm64.apk

- 命令退出码：0；EAS 和 Gradle 均报告构建成功。
- Gradle 报告 BUILD SUCCESSFUL in 1m 45s。
- EAS 日志称使用远程测试包凭据；项目身份和 profile 环境值匹配。
- EAS 日志的环境选择提示为 preview，但实际从 single-request profile 加载了 EXPO_PUBLIC_SINGLE_REQUEST_TEST=true、APP_VARIANT=single-request 等配置值。

<a id="report-apk0312singlerequestbuildreport-校验器元数据重跑"></a>
#### 校验器元数据重跑

首次 APK 缺少校验器元数据后，检查发现 app.config.cjs 的元数据插件受 EAS_BUILD、EAS_BUILD_PLATFORM 条件控制。第一次仅提供平台和 SHA 的探测在 Expo 配置解析阶段失败，未开始构建，日志保留。

之后用命令级环境值显式提供匹配的 APP_VARIANT、profile、开关、Android 平台和当前 HEAD，app config 输出中确实列出了 withAndroidBuildMetadata 插件及正确参数；构建成功，Gradle 报告 BUILD SUCCESSFUL in 1m 20s，输出到唯一文件名。最终 APK Manifest 仍没有这三项元数据，所以校验器仍失败。未修改 app.config、eas.json 或业务代码。

EAS 执行 expo doctor 时，19/20 项通过，SDK 包版本检查失败，列出 4 个版本差异：react-native-safe-area-context、expo、expo-splash-screen、jest-expo。没有升级依赖；EAS 继续完成 Gradle 构建。完整日志保留如下。

<a id="report-apk0312singlerequestbuildreport-历史-apk-静态验收-元数据修复前"></a>
### 历史 APK 静态验收（元数据修复前）

| 检查项 | 指定目标 APK | 唯一文件名重跑 APK |
|---|---|---|
| APK 文件生成 | PASS | PASS |
| applicationId | PASS：com.aihealth.mvp.single | PASS：com.aihealth.mvp.single |
| versionName / versionCode | PASS：0.3.12 / 28 | PASS：0.3.12 / 28 |
| 应用显示名 | PASS：轻食记·单次请求内测 | PASS：轻食记·单次请求内测 |
| ABI | PASS：仅 arm64-v8a | PASS：仅 arm64-v8a |
| Hermes 单次模式 | PASS：Hermes 反汇编显示 feature flag 环境槽位以 LoadConstTrue 写入；LoadConstFalse 对应内部版开关。 | PASS：相同证据来自该 APK 内 assets/index.android.bundle。 |
| 单次授权机制及文案 | PASS：包内字节码包含单次模式费用提示；grantJobConsent 调用 isSingleRequestTestMode，开启分支选择 1 请求预算。 | PASS：同样在该 APK Bundle 中确认。 |
| 签名有效性 | PASS：apksigner 验证 v2 签名有效 | PASS：apksigner 验证 v2 签名有效 |
| 签名证书 SHA-256 | PASS：匹配测试包 EAS 凭据 | PASS：匹配测试包 EAS 凭据 |
| 项目 APK 校验器 | **FAIL：缺少 com.aihealth.build.profile 等构建元数据** | **FAIL：同一缺失** |
| 总体静态验收 | **FAIL，不可标记为可交付** | **FAIL，不可标记为可交付** |

Hermes 检查针对 APK 归档中的实际 assets/index.android.bundle，以 Hermes 260318099.0.5 对 HBC 版本 99 反汇编。Bundle 字符串表含有「本次确认仅发送 1 次请求，失败不会自动重试。」以及追加照片费用确认文案。单次模式绑定编译为 true。生产费用说明也可能存在于 Bundle 字符串表中；是否使用单次模式由同一 Bundle 的编译期常量控制，而非从 eas.json 单独推断。

项目校验器 scripts/verify-android-apk.cjs:27-31 必须在 application Manifest 中找到且匹配 profile、gitSha、singleRequest 三个 meta-data。两份 APK 的版本、包名和 allowBackup 检查已通过，但在 profile 检查处失败；直接读取 Manifest 也未找到这些元数据。第三次构建的解析配置日志列出了元数据插件及正确的输入参数，但最终 APK 不含对应条目。当前原因定位到本地构建配置解析与最终 Manifest 之间的元数据未落入产物；需要修正这一链路后重新构建并通过脚本。不能用 app config 输出或手动传入 Git SHA 替代 APK 校验结果。

校验器即使通过，也只能核对 APK 中嵌入的构建声明，不构成独立源码来源证明。构建时 HEAD 和工作区状态已另外核对。

<a id="report-apk0312singlerequestbuildreport-产物与构建日志"></a>
### 产物与构建日志

| 文件 | 大小 | SHA-256 | 状态 |
|---|---:|---|---|
| `指定目标 APK`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.12-vc28-single-request-arm64.apk`） | 35,463,880 bytes | 2e2d24a3b255924c9c2bdd30353e94fb2c73b2d023241a5aecffa54e6ff0f591 | 已构建；项目校验器失败，不可交付 |
| `元数据重跑 APK`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.12-vc28-single-request-arm64-verified.apk`） | 35,463,880 bytes | 2728b9401745b72c8039722efb101ac7dd01eeabeec031e3c3ad2a470887d9b6 | 已构建；项目校验器失败，不可交付 |

| 日志 | 内容 |
|---|---|
| [eas-local-single-request-0.3.12-vc28-final-cli27.3.log](../../health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28-final-cli27.3.log) | 指定命令的成功构建；APK 校验器后来失败。 |
| [eas-local-single-request-0.3.12-vc28-verified-cli27.3.log](../../health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28-verified-cli27.3.log) | 不完整的命令级元数据变量导致 Expo 配置解析失败，未构建。 |
| [eas-local-single-request-0.3.12-vc28-verified-cli27.3-rerun.log](../../health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28-verified-cli27.3-rerun.log) | 完整命令级 profile/HEAD 元数据输入；构建成功，APK 校验器仍失败。 |
| [eas-local-single-request-0.3.12-vc28.log](../../health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28.log) | 更早的 DNS 失败记录，原样保留。 |
| [eas-local-single-request-0.3.12-vc28-retry1.log](../../health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28-retry1.log) | 更早的本地构建依赖失败记录，原样保留。 |

<a id="report-apk0312singlerequestbuildreport-历史-git-与安全边界-元数据修复前"></a>
### 历史 Git 与安全边界（元数据修复前）

- 构建后 HEAD 仍为 3f80c633b8f3bf7a88b596a21c03b4fa5825ea8a，分支 master。
- 已跟踪文件差异为空，暂存区为空；package.json、package-lock.json、app.config.cjs、eas.json 和 APK 校验相关源码均未修改。
- 原有历史报告、APK 与日志均保留；本次新增 APK 和日志均使用新路径，没有覆盖此前版本。
- 未读取 DeepSeek Key，没有真实 AI 请求或 API 费用，没有访问或修改正式用户数据。
- 未安装或启动 APK，没有清理应用数据，没有 Git 提交或推送，也没有执行 reset、clean、stash。
- Android 真机安装、独立包安装共存及运行期行为未验证；真实 DeepSeek 未验证。

<a id="report-apk0312singlerequestbuildreport-历史阻断记录-已由最终构建关闭"></a>
### 历史阻断记录（已由最终构建关闭）

以下段落记录前两份产物当时的阻断，不代表最终 APK 状态：EAS Local Build 最终 APK 缺少项目校验器要求的 profile/Git SHA/singleRequest Manifest 元数据。两份 APK 均已签名且其余静态项通过，但在校验器通过前不可作为已验收产物。后续已修复本地构建的元数据注入链路，并按新提交 HEAD 重建、重跑 APK 校验器和签名检查；结果见本报告首节及下方最终验收记录。

<a id="report-apk0312singlerequestbuildreport-最终构建与静态验收记录"></a>
### 最终构建与静态验收记录

<a id="report-apk0312singlerequestbuildreport-git-与构建"></a>
#### Git 与构建

- 修复提交：`c58708a95453b8b5ee07e1f92bd8dcb80041ce5b`；构建前 HEAD 与它完全一致，分支 `master`。
- 提交前完整 `npm run verify` 通过：607 个 Node 测试中 605 通过、0 失败、2 跳过；33 个 Jest suite / 315 个测试通过；类型检查、架构审计、密钥扫描及 production bundle audit 通过。ESLint 仅有一条既有 unused `screen` warning。
- 提交前仅将四个本次修复/测试文件纳入提交；提交后已跟踪工作区与暂存区干净。历史未跟踪报告、图片、APK 和日志没有暂存或删除；新 APK 与新构建日志为新增未跟踪文件。
- 固定 CLI：`eas-cli/27.3.0 darwin-arm64 node-v24.22.1`，使用默认 npm 缓存。
- 唯一一次 EAS Local Build 使用 `single-request`、Android、`--non-interactive --freeze-credentials`；未手动传入 EAS 环境变量或伪造 SHA。
- 构建退出码：`0`。Gradle `BUILD SUCCESSFUL in 1m 6s`，EAS 报告 `Build successful`。构建前配置与实际 APK 都为 0.3.12 / vc28、`com.aihealth.mvp.single`、显示名「轻食记·单次请求内测」、arm64-v8a；SQLite 仍为 v10。
- EAS Expo Doctor 报告 19/20 项通过，唯一失败为 SDK 依赖版本检查：`react-native-safe-area-context`、`expo`、`expo-splash-screen`、`jest-expo` 有版本差异。按要求未升级依赖；EAS 继续完成构建，Gradle 和 APK 验收均通过。

<a id="report-apk0312singlerequestbuildreport-apk-实际验收"></a>
#### APK 实际验收

| 检查项 | 结果 |
|---|---|
| APK 文件 / 文件大小 / SHA-256 | PASS；35,464,120 bytes；`ffc03ae05345afa48384923a832d3817b579f34cd9ceb65f2d0c0a8113a2dccf` |
| applicationId / 显示名 | PASS；`com.aihealth.mvp.single` / 「轻食记·单次请求内测」 |
| versionName / versionCode | PASS；`0.3.12` / `28` |
| ABI | PASS；APK 中原生 `.so` 仅在 `lib/arm64-v8a/` |
| `com.aihealth.build.profile` | PASS；值 `single-request`，仅一条 |
| `com.aihealth.build.gitSha` | PASS；值 `c58708a95453b8b5ee07e1f92bd8dcb80041ce5b`，仅一条，与构建前 HEAD 一致 |
| `com.aihealth.build.singleRequest` | PASS；值 `true`，仅一条 |
| `npm run verify:apk` | PASS；实际 APK Manifest、版本、包名、私有存储设置、ABI、profile 与预期 SHA 全部匹配 |
| Hermes 单次请求编译常量 | PASS；从 APK 提取 `assets/index.android.bundle`，Hermes 260318099.0.5 / HBC 99 反汇编显示 feature flag 初始化槽位为 `LoadConstTrue`；内部版槽位为 `LoadConstFalse` |
| 单次授权额度及文案 | PASS；实际 HBC 中 `grantJobConsent` 调用 `isSingleRequestTestMode`，开启分支将 1 作为预算；Bundle UTF-16 字符串含「本次确认仅发送 1 次请求，失败不会自动重试。」 |
| APK 签名 | PASS；`apksigner` 验证 v2 签名有效，1 个 signer |
| 签名证书 SHA-256 | PASS；`710af756c3a43bc542836bf50b2b23e8b664c0500701bcf4bd75f507590cf101`，匹配既有 single 包 EAS 凭据公开指纹；与正式包证书指纹不同 |
| 正式包配置 | PASS；构建配置差异仅限元数据注入链路；preview introspection 保持 `com.aihealth.mvp` 与 `singleRequest=false` |

APK 元数据值由 `apkanalyzer manifest print` 从最终签名 APK 读取；项目校验器对每个 metadata 项要求且实际确认恰好一条。构建 SHA 是 APK 中的构建声明，不是独立源码来源证明；另有构建前 HEAD 与 Git 状态记录。

<a id="report-apk0312singlerequestbuildreport-最终-apk-与日志"></a>
#### 最终 APK 与日志

| 文件 | 字节数 | SHA-256 | 签名证书 SHA-256 | 状态 |
|---|---:|---|---|---|
| `最终 metadatafix APK`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.12-vc28-single-request-arm64-metadatafix.apk`） | 35,464,120 | `ffc03ae05345afa48384923a832d3817b579f34cd9ceb65f2d0c0a8113a2dccf` | `710af756c3a43bc542836bf50b2b23e8b664c0500701bcf4bd75f507590cf101` | **静态验收 PASS，可进入 Android 双包并装测试** |

| 日志 | 结果 |
|---|---|
| [脱敏 EAS Local Build 日志](../../health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28-metadatafix.log) | 唯一一次新构建；退出码 0；EAS 与 Gradle 成功 |

<a id="report-apk0312singlerequestbuildreport-未验证事项"></a>
#### 未验证事项

未安装 APK、未验证 Android 真机双包并装与运行期行为；未发起 DeepSeek 请求。提交报告和索引后保留为未跟踪文档，没有提交这些报告或 APK；未推送远程。正式包未重建，故其运行表现未在本轮设备验证；其包名、profile 配置与既有正式签名指纹未修改。

---

<a id="report-buildmetadatafix2026-11-09"></a>
## BUILD-METADATA-FIX：Android 构建元数据缺失修复

<a id="report-buildmetadatafix2026-11-09-build-metadata-fix-android-构建元数据缺失修复"></a>

日期：2026-11-09
项目：`/Users/initial512/Desktop/AI健康APP/health-ai-app`
检查时 HEAD：`3f80c633b8f3bf7a88b596a21c03b4fa5825ea8a`（`master`）

<a id="report-buildmetadatafix2026-11-09-结论"></a>
### 结论

根因位于 Expo Config 到 Android Prebuild 的配置阶段，不在 `withAndroidManifest` 写入逻辑或 Manifest merger。EAS Local Build 27.3.0 为实际构建 worker 设置 `EAS_BUILD=1`；原 `app.config.cjs` 仅在值严格等于字符串 `true` 时注册元数据插件。外层手动配置解析可以显示插件，但 EAS 实际 Prebuild 子进程不会注册插件，因此生成的源 Manifest 已缺字段，Gradle 后续无字段可合并。

现已让配置识别 EAS Local 与 Cloud 的两种标记、校验构建 SHA，并在插件入口校验 profile 与 `singleRequest` 一致。`EAS_BUILD=1` 的隔离 Android Prebuild 生成了正确的三项 `<meta-data>`。本轮未运行 Gradle Manifest merger，也未重建 APK；新 APK 仍须构建后用项目校验器验收。

<a id="report-buildmetadatafix2026-11-09-诊断证据"></a>
### 诊断证据

1. EAS 缓存源码 `/Users/initial512/.npm/_npx/c4498e0517300fc3/node_modules/eas-cli-local-build-plugin/dist/build.js:34-39` 显示 Local Build worker 的 `EAS_BUILD` 为 `1`，并注入 `EAS_BUILD_PLATFORM`、`EAS_BUILD_PROFILE`、`EAS_BUILD_GIT_COMMIT_HASH`。CLI 元数据实现 `/Users/initial512/.npm/_npx/6bc7bae5c2059953/node_modules/eas-cli/build/build/metadata.js:48` 从 VCS client 取得 commit hash。
2. 基线 `app.config.cjs:24-28` 只接受 `process.env.EAS_BUILD === 'true'`，是插件在实际 Prebuild 中未注册的条件。
3. 历史日志 `artifacts/eas-local-single-request-0.3.12-vc28-final-cli27.3.log` 与 `artifacts/eas-local-single-request-0.3.12-vc28-verified-cli27.3-rerun.log` 均记录 Prebuild 阶段和成功构建；第二份日志中出现元数据插件配置，而最终 APK Manifest 仍无字段。日志本身不能证明插件进入了实际 Prebuild 的 config。
4. 修复前隔离对照以 `EAS_BUILD=1` 运行 Prebuild，生成 Manifest 中没有三项字段；同一对照改用 `EAS_BUILD=true` 时则存在字段。该差异与 EAS worker 的真实环境值一致，定位到配置条件判断。
5. 修复后在隔离副本 `/private/tmp/aihealth-metadata-prebuild-mAqhfM/app` 以 `EAS_BUILD=1` 运行 `expo prebuild --platform android --no-install --clean`。`android/app/src/main/AndroidManifest.xml` 中实际生成：

   ```text
   com.aihealth.build.gitSha=3f80c633b8f3bf7a88b596a21c03b4fa5825ea8a
   com.aihealth.build.profile=single-request
   com.aihealth.build.singleRequest=true
   ```

   Expo 生成的源 Manifest 未填写最终 application package（由 Gradle applicationId 决定），这是正常行为；此项仍由最终 APK 校验器核对。

因为修复前缺字段已经出现在 Prebuild 生成物中，故不需要以 Manifest merger 解释旧 APK 缺字段。修复后的 Gradle 合并结果需在下一次获批 APK 构建中确认。

<a id="report-buildmetadatafix2026-11-09-修改范围"></a>
### 修改范围

| 文件 | 修改 |
|---|---|
| `health-ai-app/plugins/androidBuildProfile.cjs:1-74` | 识别 `EAS_BUILD=true/1`；要求 SHA 为 40 位小写完整 Git SHA；在源码 checkout 有 `.git` 时校验它与 `git rev-parse HEAD` 一致，在 EAS 无 `.git` 的临时副本中使用 EAS 注入值。 |
| `health-ai-app/app.config.cjs:1-35` | Android EAS 构建在两种环境标记下均注册 metadata 插件；向插件传入经校验的 SHA。正式包、preview 与 single-request 包名/变体逻辑未改。 |
| `health-ai-app/plugins/withAndroidBuildMetadata.cjs:4-15` | 保留 Android Manifest Mod 写入；要求 profile、完整 SHA、布尔开关齐全，且 `singleRequest` 与 `profile === 'single-request'` 一致。 |
| `health-ai-app/__tests__/native-test-build.test.ts:73-157` | 使用 EAS 本地构建的 `EAS_BUILD=1` 实际调用 Expo introspection；检查 preview 与 single-request 元数据、包名和 arm64 配置，并对 SHA/profile 冲突、缺字段和值不一致的 APK Manifest 校验路径做正反例。 |

未修改 `scripts/verify-android-apk.cjs`、`eas.json`、`package.json`、业务代码、SQLite schema 或原生工程。APK 校验器仍要求 profile、gitSha、singleRequest 各恰好出现一次且值完全匹配。

<a id="report-buildmetadatafix2026-11-09-修复后验证"></a>
### 修复后验证

- **Expo Config Introspection：通过。** 自动化测试通过实际 CLI 分别解析 `preview` 与 `single-request`，环境使用 `EAS_BUILD=1`。preview 为 `profile=preview`、`singleRequest=false`、包名 `com.aihealth.mvp`；single-request 为 `profile=single-request`、`singleRequest=true`、包名 `com.aihealth.mvp.single`；两者 SHA 均为当前 HEAD。profile 与 `APP_VARIANT` 冲突时失败；缺少、格式错误或不匹配 HEAD 的 SHA 时失败。
- **隔离 Android Prebuild：通过。** EAS Local 风格环境 (`EAS_BUILD=1`) 成功完成；实际生成 Manifest 包含上述三项值。没有对真实项目执行 `prebuild --clean`，真实 `android/` 目录未改动。
- **APK 校验器回归：通过。** 由 Expo 实际 introspection 生成 Manifest 结构后，正确 metadata 通过 `verifyApkMetadata`；分别缺少三项字段、任一值不一致、版本缺失/错误、SHA 错误、混入非 arm64 ABI 均被拒绝。
- **`npm run verify`：通过。** TypeScript、ESLint、架构审计、607 个 Node 测试（605 通过、0 失败、2 跳过）、33 个 Jest suite / 315 个测试、密钥扫描及 production bundle audit 均完成。ESLint 有一条既有 warning：`__tests__/ui/records-injection.test.tsx:2` 的 `screen` 未使用；无 lint error。
- **`git diff --check`：通过。**

<a id="report-buildmetadatafix2026-11-09-git-与安全边界"></a>
### Git 与安全边界

HEAD 仍为 `3f80c633b8f3bf7a88b596a21c03b4fa5825ea8a`，分支为 `master`。业务和原生工程没有改动；本轮仅上述 4 个受跟踪构建/测试文件被修改。历史未跟踪报告与 `artifacts/` 保持原样；本报告是新增文件。没有构建或安装 APK，没有读取/更改 Keystore，没有调用真实 AI API，也没有创建提交。

APK 中的 Git SHA 是构建元数据声明。它用于与预期 SHA 比较，不能独立证明实际构建源码完整性；当前源码配置会在可访问 Git checkout 时验证 SHA 与 HEAD 一致，但不代表工作区无未提交改动。签名证书仍须在后续实际 APK 构建中验证。

<a id="report-buildmetadatafix2026-11-09-后续验收边界"></a>
### 后续验收边界

下一次获批构建后，应运行 `npm run verify:apk -- single-request 3f80c633b8f3bf7a88b596a21c03b4fa5825ea8a <apk>`，并检查 Gradle 合并后的最终 Manifest、包名、版本、ABI 与签名。当前没有新的 APK，因此不能宣称最终 APK 元数据或签名验收通过；真机安装/隔离行为也未验证。

---

<a id="report-easclienvironmentaudit2026-11-09"></a>
## EAS CLI 本机环境排查

<a id="report-easclienvironmentaudit2026-11-09-eas-cli-本机环境排查"></a>

日期：2026-11-09（台北时间）
范围：只读核查；未安装 CLI、未构建、未修改项目配置或环境设置。

<a id="report-easclienvironmentaudit2026-11-09-当前环境"></a>
### 当前环境

| 项目 | 结果 |
|---|---|
| `node -v` / `which node` | `v24.22.1` / `/usr/local/bin/node` |
| `npm -v` / `which npm` | `11.19.1` / `/usr/local/bin/npm` |
| `which eas` / `type -a eas` | `eas not found`；没有全局 PATH 命令 |
| npm prefix / global root | `/usr/local` / `/usr/local/lib/node_modules` |
| 全局 CLI | global root 仅有 `corepack`、`npm`，没有 `eas-cli` |
| 默认 npm 缓存 | `/Users/initial512/.npm` |
| Shell 配置 | `.zshrc` 未配置 EAS 或 npm global bin 的额外 PATH；`.profile` 没有相关设置 |

因此，直接执行裸命令 `eas ...` 在当前 shell 会失败；这不能说明 npx 缓存中的 EAS CLI 不存在。

<a id="report-easclienvironmentaudit2026-11-09-npm-缓存与历史命令"></a>
### npm 缓存与历史命令

`~/.npm/_npx` 有可执行的 `eas` bin：

- `330ab115d6a6c552`：`eas-cli@27.3.0`，2026-11-03 缓存。
- `6bc7bae5c2059953`：`eas-cli@27.3.0`，2026-11-03 缓存。
- `e25a38a8cc65d08e`：`eas-cli@27.5.0`，2026-11-07 缓存。

默认 npm 内容缓存还保留 `eas-cli` 的 `27.1.0`、`27.3.0`、`27.4.1`、`27.5.0` tarball，以及 `eas-cli-local-build-plugin` 的 `27.3.0`、`27.4.1`、`27.5.0` tarball。之前 0.3.12 尝试设置了独立的 `/private/tmp/aihealth-eas-npm-cache` 并启用 `NPM_CONFIG_OFFLINE=true`；它没有上述默认缓存内容，故第二次尝试无法取得 `eas-cli-local-build-plugin@27.5.0`。

`~/.zsh_history` 记录了 `npx eas-cli@latest` 的 `build:list`、`login`、`whoami` 和 `project:info`，没有记录历史 `eas build` 命令。bash/fish history 文件不存在。项目内没有找到 0.3.10/0.3.11 的独立原始 EAS 构建日志；历史报告记录了命令与结果，APK 产物仍在 `health-ai-app/artifacts/`。

<a id="report-easclienvironmentaudit2026-11-09-0-3-10-0-3-11-成功构建证据"></a>
### 0.3.10 / 0.3.11 成功构建证据

- [BUGFIX_039_ANDROID_ACCEPTANCE.md:57](AI_REQUEST_SAFETY_HISTORY.md#report-bugfix039androidacceptance) 记录 0.3.10 使用 `npx --yes eas-cli@27.3.0 build --profile preview --platform android --local ...`；报告记载 EAS `Build successful`，APK 为 `com.aihealth.mvp`、arm64，见同文件第 73 行。
- [AI_SAFETY_040_FINAL_ANDROID_ACCEPTANCE.md:102](AI_REQUEST_SAFETY_HISTORY.md#report-aisafety040finalandroidacceptance) 记录 0.3.11 使用 `npx --yes eas-cli@27.3.0 build --profile single-request --platform android --local ...`；报告记载 `Build successful`，见第 111 行。该历史 APK 的包名仍为 `com.aihealth.mvp`，见 [ANDROID_APK_INDEX.md](ANDROID_APK_INDEX.md)。
- 这些记录证明当时使用的是 **npx 固定版本 CLI，不是 PATH 中的全局 `eas`**。历史报告没有给出每次构建的 Node/npm 版本；本机现在的 Node/npm 路径无法据此判断是否发生变化。

<a id="report-easclienvironmentaudit2026-11-09-本次-0-3-12-失败原因"></a>
### 本次 0.3.12 失败原因

1. 首次裸命令检查的 `which eas` 只确认没有全局 CLI；它遗漏了默认 npm 的 npx 缓存。先前“本机没有 EAS CLI”的结论不完整。
2. 使用 npx 固定 `27.5.0` 后，第一次构建请求 `api.expo.dev` 时遇到 DNS `ENOTFOUND`，不是 CLI 未安装。
3. 获准重试后 EAS 预检成功，但命令显式使用临时 npm cache 和 offline 模式。该隔离缓存没有 `eas-cli-local-build-plugin@27.5.0`，所以 local build helper 启动失败；默认 `~/.npm` 缓存中则存在该版本 tarball。
4. 当前 `single-request` 包名已改为 `com.aihealth.mvp.single`，而 0.3.11 历史 APK 的包名是 `com.aihealth.mvp`。这可能需要独立签名凭据，与 CLI 是否存在是不同问题。此前失败日志还出现 `Using remote Android credentials` 与 `Created keystore`；本轮未检查或操作 EAS 凭据，继续构建前应人工确认远端凭据状态。

<a id="report-easclienvironmentaudit2026-11-09-最小恢复方案"></a>
### 最小恢复方案

先复用已有验证路径，不装全局 CLI，也不改项目依赖：

```sh
npx --yes eas-cli@27.3.0 --version
npx --yes eas-cli@27.3.0 build --profile single-request --platform android --local \
  --non-interactive --freeze-credentials \
  --output artifacts/轻食记-0.3.12-vc28-single-request-arm64.apk
```

从默认 npm cache 启动，不设置自建 `NPM_CONFIG_CACHE` 或 `NPM_CONFIG_OFFLINE=true`；网络受限时应让正常 EAS 认证/下载失败并报告，不能绕过。**执行构建前，先人工检查 `com.aihealth.mvp.single` 对应的 EAS Android credentials，尤其确认前次 `Created keystore` 是否在远端创建或保存了新密钥。** 本报告只提出恢复方案，本轮没有运行以上命令。

<a id="report-easclienvironmentaudit2026-11-09-本轮安全与状态"></a>
### 本轮安全与状态

没有安装 CLI、修改 `package.json`/lockfile/`eas.json`/PATH、读取 DeepSeek Key、调用 API、构建 APK、提交 Git 或清理缓存。现有 APK、失败日志和其他未跟踪文件均未改动。新增本报告本身是本轮唯一文件写入，未提交。

---

<a id="report-release0316productionbuild"></a>
## 轻食记 0.3.16 — 正式版 APK 构建与交付报告

<a id="report-release0316productionbuild-轻食记-0-3-16-正式版-apk-构建与交付报告"></a>

- 日期：2026-11-10
- 结论：**构建成功，静态校验全部通过；尚未安装到任何设备，真机与真实 AI 行为未验证。**

<a id="report-release0316productionbuild-1-交付物"></a>
### 1. 交付物

| 项 | 值 |
|---|---|
| APK | `health-ai-app/artifacts/轻食记-0.3.16-vc32-release-arm64.apk` |
| 绝对路径 | `/Users/initial512/Desktop/AI健康APP/health-ai-app/artifacts/轻食记-0.3.16-vc32-release-arm64.apk` |
| 大小 | 35,465,492 字节（约 33.8 MiB） |
| SHA-256 | `1fcb46aa46b60584f63a69d0ea1ba57ac84753c6f62d810ee30e8885c5c5915c` |
| 构建日志 | `health-ai-app/artifacts/eas-local-release-0.3.16.log`（已检查，无密钥） |
| 本报告 | `docs/reports/RELEASE_0_3_16_PRODUCTION_BUILD.md` |

历史 APK 与日志均未改动、未覆盖。

<a id="report-release0316productionbuild-2-git-提交记录"></a>
### 2. Git 提交记录

| 提交 | 说明 |
|---|---|
| `118125c` | Fix single-photo correction hint and serialize targeted recognition jobs（P1-01、P1-02，含 `jobRunner.ts`、`mealRepository.ts` 与三个新测试文件） |
| `84222d0` | Remove legacy per-request fee confirmation UI and fix recognition copy（删除 `AppendRecognitionScreen` / `useRecognitionConsent`、P2-01 文案、N1、N2、保留既有字重改动及相应测试） |
| `afb68ae` | Bump version to 0.3.16 (versionCode 32)（仅 `package.json`、`package-lock.json`） |

- **最终 Git HEAD**：`afb68ae9c9c0a0a9c8386cfc1a85169938c3210f`（分支 `master`，基于 `d573797`）。
- 全部提交使用显式路径 `git add -- <文件>`，没有使用 `git add .` / `-A`；历史报告、`CLAUDE.md`、`.workbuddy/`、`artifacts/` 仍保持未跟踪，没有被提交；没有执行 reset / clean / stash。
- 未推送远程。
- 构建时 `git status --porcelain --untracked-files=no` 为空：**已跟踪文件无任何未提交修改**。

<a id="report-release0316productionbuild-3-构建前收口"></a>
### 3. 构建前收口

| 项 | 结果 |
|---|---|
| 读取并确认 P1 修复报告与第二轮复核报告 | 完成；P1-01、P1-02 修复完整保留，在构建前的全量测试中均通过 |
| **N1** 遗留授权文案 | 已修。详情页排队状态改为：未开始「照片已保存，点击「开始识别」后才会发送给 DeepSeek 识别。」；已发出但无结果「本次识别请求已发出但没有得到结果，不会自动重试，可点击「开始识别」重试。」；送达不确定「上次请求可能已送达，再次识别可能重复计费，需要时请点击「开始识别」重试。」；已排队「已排队，等待识别。」。未新增任何弹窗 |
| **N2** AI 估算说明 | 已恢复「AI 估算，实际摄入可能随份量和做法变化。」，仅当 `meal.nutrition` 存在时显示；保留既有字重改动，其他 UI 未动 |
| 新增 UI 测试 | 5 项：N2 有 / 无营养估算；N1 四种状态不含「尚未确认当前 Key」「已确认费用」「请重新确认」「确认费用」，且无「重新识别这份餐食？」弹窗 |

<a id="report-release0316productionbuild-4-自动化验证-构建前-提交前的工作区与最终-head-内容一致"></a>
### 4. 自动化验证（构建前，提交前的工作区与最终 HEAD 内容一致）

全部使用 Mock fetch 与临时 SQLite，未调用真实 DeepSeek。

| 检查 | 结果 |
|---|---|
| `npm run typecheck` | PASS |
| `npm run lint` | PASS（0 error；1 个既有 warning：`records-injection.test.tsx` 未使用变量） |
| `npm run audit`（架构） | PASS |
| `npm test`（Node） | 635 项：633 pass / 0 fail / 2 skipped（既有夹具跳过） |
| `npm run test:ui`（Jest） | 34 suites / 325 tests 全部 PASS |
| `npm run scan:secrets` | PASS（未发现疑似真实 DeepSeek Key） |
| `npm run audit:bundle` | PASS |
| `git diff --check` | PASS |
| 版本升级后 `npm run typecheck` | PASS |

<a id="report-release0316productionbuild-5-构建配置核对与命令"></a>
### 5. 构建配置核对与命令

| 核对项 | 结论 |
|---|---|
| 构建入口 | `build:apk:android` = `eas build --profile preview --platform android`，对应正式包名 `com.aihealth.mvp`（`app.json` 的 `android.package`；`app.config.cjs` 仅在 `single-request` / `native-test` 变体才改包名） |
| `preview` profile | `distribution: internal`、`buildType: apk`；env：`EXPO_PUBLIC_INTERNAL_BUILD=false`、`EXPO_PUBLIC_SINGLE_REQUEST_TEST=false`、`APP_VARIANT=preview`；Gradle 任务为 `assembleRelease`（日志 `BUILD SUCCESSFUL`），不是 development client |
| 未使用 | `single-request`、`native-test`、`development` |
| 凭据 | Remote Android credentials（Expo 服务器）：`Build Credentials FS8WUE-ZCK (default)`，与 0.3.10 官方构建所用凭据名相同；使用 `--freeze-credentials`，没有创建新密钥库 |
| 版本来源 | `package.json` → `app.config.cjs` 读取 `version` 与 `androidVersionCode` |

实际命令（EAS Local Build，CLI 固定为 27.3.0，与历史成功构建一致）：

```bash
npx --yes eas-cli@27.3.0 build --profile preview --platform android --local \
  --non-interactive --freeze-credentials \
  --output "artifacts/轻食记-0.3.16-vc32-release-arm64.apk"
```

退出码 0，输出 `Build successful`。

<a id="report-release0316productionbuild-6-apk-实际校验-共-13-项"></a>
### 6. APK 实际校验（共 13 项）

| # | 要求 | 实测 | 结果 |
|---|---|---|---|
| 1 | 文件存在且非空 | 35,465,492 字节 | PASS |
| 2 | SHA-256 完整 | `1fcb46aa…c5915c`（见第 1 节），构建后复核一致 | PASS |
| 3 | versionName | `0.3.16` | PASS |
| 4 | versionCode | `32` | PASS |
| 5 | 包名 | `com.aihealth.mvp`（`apkanalyzer manifest application-id` 与 Manifest 一致） | PASS |
| 6 | 仅 arm64-v8a | `lib/` 下只有 `arm64-v8a`（21 个 .so） | PASS |
| 7 | Release 模式 | `apkanalyzer manifest debuggable` = `false`；Manifest 无 `debuggable`；Gradle `assembleRelease` | PASS |
| 8 | 签名证书与现有正式版一致 | APK v2 签名有效；证书 SHA-256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`（SHA-1 `473cf62c…ef5bc`），与 `0.3.10-vc26` 正式 APK 以及 `0.3.11-vc27`（同包名）完全一致 | PASS |
| 9 | 单次请求开关关闭 | Manifest `com.aihealth.build.singleRequest = false`；Bundle 中 `EXPO_PUBLIC_SINGLE_REQUEST_TEST` 字符串已被内联消失；Bundle 不含「本次确认仅发送 1 次请求」「单次请求内测」等单次模式文案 | PASS（说明见第 7 节） |
| 10 | Git SHA 与构建源码对应 | Manifest `com.aihealth.build.gitSha = afb68ae9c9c0a0a9c8386cfc1a85169938c3210f`，等于最终 HEAD；构建时已跟踪文件无未提交修改 | PASS |
| 11 | Bundle 含 P1-01 / P1-02 / N1 / N2 | UTF-16 字符串命中：N1 三条新文案、N2 估算说明、P2-01 隐私文案「每次主动识别最多发送 1 次请求，失败不会自动重试」、「用户补充线索」；`task_description` 键命中。P1-02 的调度器是代码逻辑，没有可检索的字符串，其存在性由「APK 构建自同一 HEAD」+ 提交内容 + 测试保证，**未对字节码做逻辑反汇编** | PASS（P1-02 为间接证据） |
| 12 | 不含已删除的旧弹窗 | 「确认费用并识别」「重新识别这份餐食？」「尚未确认当前 Key」「最多自动重试」「已确认费用，等待符合条件」均 0 命中 | PASS |
| 13 | 可覆盖升级旧正式版并保留数据 | 仅做静态兼容分析，见第 8 节，**未在设备上验证** | UNVERIFIED |

`npm run verify:apk -- preview afb68ae9c9c0a0a9c8386cfc1a85169938c3210f <apk>`：**PASS**。输出：`applicationId=com.aihealth.mvp`、`profile=preview`、`gitSha=afb68ae9…`、`abi=[arm64-v8a]`、`singleRequest=false`、`versionName=0.3.16`、`versionCode=32`，同时验证了 `allowBackup=false` 与无 `sharedUserId`。未修改校验器。

另外：生产 Bundle 的诊断标记（`原生隔离测试`、`并发提交`、`照片临时保存原型`、`mockRequestCount`、`模型原文（解析失败）`、`正式版没有内部诊断`、`调试：删除照片文件`）在 APK 的 `index.android.bundle` 中均为 0 命中；`InternalDiagnosticsScreen` / `NativeTestScreen` / `PhotoTempPrototype` 作为占位组件名仍在 Bundle 中，与 0.3.10 官方 APK 完全相同，并非诊断功能。权限集合与 0.3.10 官方 APK 逐项一致（`diff` 无差异）。字符串 `com.aihealth.mvp.single` 来自源码常量 `SINGLE_REQUEST_APPLICATION_ID`，运行时 `transportGate` 在正式版中按当前 applicationId 选择网络实现，没有新增路由。

<a id="report-release0316productionbuild-7-git-sha-一致性与限制"></a>
### 7. Git SHA 一致性与限制

- 一致性链：最终 HEAD `afb68ae` ＝ EAS 读取的 `EAS_BUILD_GIT_COMMIT_HASH`（`resolveBuildGitSha` 在有 `.git` 时还会与当前 HEAD 对比，不一致会抛错）＝ APK Manifest 内的 `gitSha`。构建时已跟踪文件干净。
- 局限：这是「构建声明」与 HEAD 一致，不是密码学意义上的源码溯源证明。`verify:apk` 本身也只校验声明。
- 单次请求开关：我没有对 Hermes 字节码做反汇编来读取该常量的值；证据是环境变量在构建日志中为 `false`、Manifest 元数据为 `false`、Bundle 中该环境变量名已内联消失、且不含单次模式文案。

<a id="report-release0316productionbuild-8-覆盖升级旧正式版-兼容性分析-静态"></a>
### 8. 覆盖升级旧正式版：兼容性分析（静态）

| 因素 | 结论 |
|---|---|
| 包名 | 与旧正式版相同：`com.aihealth.mvp` |
| 签名 | 与 `0.3.10-vc26`、`0.3.11-vc27` 证书完全相同，满足 Android 覆盖安装要求 |
| versionCode | 32 > 26 / 27，满足升级 |
| `.single` 包 | `0.3.12–0.3.15` 的测试包使用 `com.aihealth.mvp.single`，与正式版是两个独立应用，数据互不共享；本次不涉及 |
| SQLite | `d573797..HEAD` 没有修改 `migrations.ts`，schema 仍停在 v10，无新迁移；本轮只新增 `result_json.task_description` 的 JSON 键，不需要结构变更。旧任务读取该键为 `null`，回退到整餐说明，行为与旧版相同 |
| SecureStore / Key | `infrastructure/secrets`、`app.json`、`app.config.cjs`、`eas.json`、`plugins/`、`metro.config.js`、`modules/` 自 `d573797` 起无任何改动；Key 存储位置与格式不变 |
| 本地照片 | 存储路径与相对路径逻辑未改 |
| `allowBackup` | `false`，与此前一致 |
| 权限 | 与 0.3.10 官方 APK 完全一致（包含 `expo-dev-client` 带入的 `SYSTEM_ALERT_WINDOW`，属于已登记的 P3-01，本轮按要求未处理） |
| 数据迁移风险 | 无已知；但自 0.3.10 之后到本版本之间的版本（如 0.3.11 起新增的授权表 v4、`retake_operations` v9、v10）是否在**真实旧数据库**上平滑升级，属于项目 CLAUDE.md 已声明的「需真机验收」范围，本轮未验证 |

结论：从静态条件看可以覆盖升级并保留数据，但**没有任何设备上的证据**。

<a id="report-release0316productionbuild-9-构建过程中出现的问题"></a>
### 9. 构建过程中出现的问题

- 没有构建失败，没有重试。
- Gradle 输出了若干弃用警告（`android.builtInKotlin`、`applicationVariants` 等）和三方库 Kotlin 警告，均与上一次官方构建同类，不影响产物。
- 构建前一次 Node 测试曾因第一次调度器实现出现 6 项失败，已在上一阶段修复（见 P1 修复报告），本阶段全量测试一次通过。
- 第二轮复核中的 Low 级问题（N3–N6）没有处理，仍保留。

<a id="report-release0316productionbuild-10-android-真机仍未验证的功能"></a>
### 10. Android 真机仍未验证的功能

1. 覆盖安装旧正式版后数据（餐食、照片、Key、SQLite 迁移）是否完整。
2. 相机、系统相册选图、照片暂存与原子落盘。
3. SecureStore 中 Key 的读取、保存与测试。
4. 真实 DeepSeek：纠正说明对结果的实际影响、连续识别排队的真实时序、失败后不自动重试、`delivery_uncertain` 行为。
5. 全屏识别页的进入 / 返回 / 进程被杀后恢复。
6. N1 新文案与 N2 估算说明在真机上的显示和排版。
7. 暗色或大字体下的 UI。

<a id="report-release0316productionbuild-11-是否建议安装到真机"></a>
### 11. 是否建议安装到真机

**建议安装，但先备份数据并按步骤验证。** 静态条件（包名、签名、版本号、迁移、Git SHA、Release、ABI）都满足覆盖升级。建议顺序：

1. 先备份旧正式版数据（如导出 / 截图关键记录；不要卸载）。
2. 用 `adb install -r` 或系统安装器**覆盖安装**，不要先卸载。
3. 先看旧数据是否还在、Key 是否仍可用；再做一次拍照识别、一次纠正（带说明）、连拍两张。
4. 如出现数据丢失或崩溃，立即停止并保留设备上的数据，回报现象，不要清除应用数据。

本次按要求没有安装 APK、没有调用真实 DeepSeek、没有读取或修改真实 SQLite、Key 或照片，也没有推送远程或发布。

---

<a id="report-release0317productionbuild"></a>
## 轻食记 0.3.17 — 正式版 APK 构建报告

<a id="report-release0317productionbuild-轻食记-0-3-17-正式版-apk-构建报告"></a>

- 日期：2026-11-10
- 结论：**构建成功，静态校验通过；尚未安装到任何设备，真机未验证。**
- 本版内容：UI 打磨（首页、饮食、我的、设置、餐食详情），首页剩余热量保留原渐变进度条。无数据结构、请求路径或权限改动。

<a id="report-release0317productionbuild-交付物"></a>
### 交付物

| 项 | 值 |
|---|---|
| APK | `health-ai-app/artifacts/轻食记-0.3.17-vc33-release-arm64.apk` |
| 大小 | 35,467,296 字节 |
| SHA-256 | `173b6a79c216d9e55d46f01f358650595cd5c5f3612830a09432d0cf5e2c6580` |
| 构建日志 | `health-ai-app/artifacts/eas-local-release-0.3.17.log`（无密钥） |

<a id="report-release0317productionbuild-提交"></a>
### 提交

| 提交 | 说明 |
|---|---|
| `9cd0728` | Polish home, records, me and settings UI |
| `00271c0` | Bump version to 0.3.17 (versionCode 33) |

构建时已跟踪文件无未提交修改；未推送远程。

<a id="report-release0317productionbuild-验证"></a>
### 验证

| 检查 | 结果 |
|---|---|
| `npm run verify`（typecheck、lint、架构、Node 633 pass、UI 325 pass、密钥扫描、Bundle 审计） | PASS（lint 1 个既有 warning） |
| 构建命令 | `npx --yes eas-cli@27.3.0 build --profile preview --platform android --local --non-interactive --freeze-credentials`，`Build successful` |
| `npm run verify:apk -- preview 00271c0… <apk>` | PASS：`com.aihealth.mvp`、`arm64-v8a`、`singleRequest=false`、`0.3.17` / `33`、gitSha = HEAD |
| `debuggable` | `false` |
| 签名证书 SHA-256 | `f14d413f…6e83769e`，与 0.3.16 及此前正式版一致，可覆盖升级 |

<a id="report-release0317productionbuild-未验证"></a>
### 未验证

- 真机安装、覆盖升级后的数据保留。
- 新 UI 在真机上的阴影、字体回退、大字体（1.3×）下的换行；UI 只在 react-native-web 预览中核对过。

---

<a id="report-release0318productionbuild"></a>
## 轻食记 0.3.18 — 正式版 APK 构建报告

- 日期：2026-11-10
- 结论：**构建成功，静态校验通过；尚未安装到任何设备，真机未验证。**
- 本版内容：代码审查 P0/P1/P2 修复（`1ca1f5d`、`c25facc`）；UI 打磨（相机、建档向导、AI 与 Key、日历弹层，`8316313`）。无 schema、请求路径或权限改动。

### 交付物

| 项 | 值 |
|---|---|
| APK | `health-ai-app/artifacts/轻食记-0.3.18-vc34-release-arm64.apk` |
| 大小 | 35,457,736 字节 |
| SHA-256 | `2a122a75a5d2e52b855167dddeccfb1a97610fbf8041424db8535a2bf029b7c7` |
| 构建日志 | `health-ai-app/artifacts/eas-local-release-0.3.18.log`（无密钥） |

### 提交

| 提交 | 说明 |
|---|---|
| `8316313` | Polish camera, profile wizard, AI key and calendar UI |
| `fece4b5` | Bump version to 0.3.18 (versionCode 34) |

构建时已跟踪文件无未提交修改；未推送远程。

### 验证

| 检查 | 结果 |
|---|---|
| `npm run verify`（typecheck、lint、架构、Node 641 pass、UI 326 pass、密钥扫描、Bundle 审计） | PASS（lint 1 个既有 warning） |
| 构建命令 | `npx --yes eas-cli@27.3.0 build --profile preview --platform android --local --non-interactive --freeze-credentials`，`Build successful` |
| `npm run verify:apk -- preview fece4b5… <apk>` | PASS：`com.aihealth.mvp`、`arm64-v8a`、`singleRequest=false`、`0.3.18` / `34`、gitSha = HEAD |
| `debuggable` | `false` |
| 签名证书 SHA-256 | `f14d413f…6e83769e`，与 0.3.17 及此前正式版一致，可覆盖升级 |

### 未验证

- 真机安装、覆盖升级后的数据保留。
- 相机权限页、真实取景下的提示条与扫描线、建档第 4 步大字体换行；UI 只在 react-native-web 预览中核对过。

---

<a id="report-release0319productionbuild"></a>
## 轻食记 0.3.19 — 正式版 APK 构建报告

- 日期：2026-11-11
- 结论：**构建成功，静态校验通过；尚未安装到任何设备，真机未验证。**
- 本版内容：底部“运动”占位页替换为“食谱”（321 份离线食谱、搜索与类别、结构化详情页、AI 推荐面板，`2179e54`）；食谱页 UI 优化（封面去底、搜索胶囊、详情分卡、AI 面板重做，`eb51fe9`）。schema 追加 v11（`recipe_ai_requests`，每次发送的授权记录）；新增一条食谱推荐请求路径，沿用原有 Key、传输通道与不自动重试约束。无新增权限。

### 交付物

| 项 | 值 |
|---|---|
| APK | `health-ai-app/artifacts/轻食记-0.3.19-vc35-release-arm64.apk` |
| 大小 | 60,597,886 字节（比 0.3.18 增加约 25 MB，主要是 321 张食谱封面） |
| SHA-256 | `342a8294f4bec0df7b1f7513d194d8af3af9d7942b582250d68029dbeeb95574` |
| 构建日志 | `health-ai-app/artifacts/eas-local-release-0.3.19.log`（无密钥） |

### 提交

| 提交 | 说明 |
|---|---|
| `2179e54` | Replace exercise placeholder with offline recipes and AI recommendations |
| `eb51fe9` | Polish recipe UI: cutout covers, search, structured detail, AI panel |
| `3117936` | Bump version to 0.3.19 (versionCode 35) |

构建时已跟踪文件无未提交修改；未推送远程。

### 验证

| 检查 | 结果 |
|---|---|
| `npm run verify`（typecheck、lint、架构、Node 658 pass / 2 skipped、UI 330 pass、密钥扫描、Bundle 审计） | PASS（lint 1 个既有 warning） |
| 构建命令 | `npx --yes eas-cli@27.3.0 build --profile preview --platform android --local --non-interactive --freeze-credentials`，`Build successful` |
| `npm run verify:apk -- preview 3117936… <apk>` | PASS：`com.aihealth.mvp`、`arm64-v8a`、`singleRequest=false`、`0.3.19` / `35`、gitSha = HEAD |
| `debuggable` | 清单中无该属性（Release 默认 false） |
| 签名证书 SHA-256 | `f14d413f…6e83769e`，与 0.3.18 及此前正式版一致，可覆盖升级 |

### 未验证

- 真机安装、从 0.3.18 覆盖升级（含 schema v10 → v11 迁移）后的数据保留。
- 食谱页在真机上的显示：透明 webp 封面、搜索框聚焦样式、详情页排版、不同屏幕尺寸；UI 只在 react-native-web 预览中核对过。
- 真实 DeepSeek 食谱推荐请求的推荐质量、token 用量与费用。

---

<a id="report-release0320productionbuild"></a>
## 轻食记 0.3.20 — 正式版 APK 构建报告

- 日期：2026-11-11
- 结论：**构建成功，静态校验通过；尚未安装到任何设备，真机未验证。**
- 本版内容：食谱用料清理（去括号备注和公式，难讲清的菜人工整理用量）、详情页分组（`116f28e`）；食谱页 AI 按钮改为 App 吉祥物的脸（白头盔、墨蓝面罩、笑眼，偶尔眨眼，减少动态时静止），面板圆章同款，发送钮改墨蓝实心（`465ef43`）。无 schema 变化，无新增权限。

### 交付物

| 项 | 值 |
|---|---|
| APK | `health-ai-app/artifacts/轻食记-0.3.20-vc36-release-arm64.apk` |
| 大小 | 60,640,678 字节 |
| SHA-256 | `6ca01ce30eacd2833b2f9560ea7d7a0351265fdbed82cdac8cd2524713d5600b` |
| 构建日志 | `health-ai-app/artifacts/eas-local-release-0.3.20.log`（无密钥） |

### 提交

| 提交 | 说明 |
|---|---|
| `116f28e` | Clean recipe ingredient amounts and group detail sections |
| `465ef43` | Redraw the recipe AI button as the mascot's face |
| `47ea94e` | Bump version to 0.3.20 (versionCode 36) |

构建时已跟踪文件无未提交修改；未推送远程。

### 验证

| 检查 | 结果 |
|---|---|
| `npm run verify`（typecheck、lint、架构、Node 667 pass / 2 skipped、UI 331 pass、密钥扫描、Bundle 审计） | PASS（lint 1 个既有 warning） |
| 构建命令 | `npx --yes eas-cli@27.3.0 build --profile preview --platform android --local --non-interactive --freeze-credentials`，`Build successful` |
| `npm run verify:apk -- preview 47ea94e… <apk>` | PASS：`arm64-v8a`、`singleRequest=false`、`0.3.20` / `36`、gitSha = HEAD |
| 签名证书 SHA-256（`apksigner verify --print-certs`） | `f14d413f…6e83769e`，与此前正式版一致，可覆盖升级 |

### 未验证

- 真机安装、从 0.3.19 覆盖升级后的数据保留。
- AI 按钮、眨眼动画和食谱详情在真机上的显示；UI 只在 react-native-web 预览中核对过。
- 真实 DeepSeek 食谱推荐请求。

---

<a id="report-release0321productionbuild"></a>
## 轻食记 0.3.21 — 正式版 APK 构建报告

- 日期：2026-11-13
- 结论：**构建成功，静态校验通过；尚未安装到任何设备，真机未验证。**
- 本版内容（相对 0.3.20）：用料行拆分修复，「20-30g 五花肉」不再被拆成名称 `20-30g`（`70f0f29`）；食谱 AI 请求每道菜只带前 5 个原料，提示词约 17.8k→13.8k 字符，版本 `recipe-recommend-v2`（`32665da`）；授权写入后出错时补记为送达不确定（`8338d7b`）；「说明词」正则合并（`7364468`）；食谱请求超时 45 s→30 s（`a1bea5c`）；`inlineRequires` 打开，食谱库延后到首次使用时加载（`0fac8f3`）；食谱列表 `windowSize=5`、删除无引用函数（`38394de`）。无 schema 变化，无新增权限。

### 交付物

| 项 | 值 |
|---|---|
| APK | `health-ai-app/artifacts/轻食记-0.3.21-vc37-release-arm64.apk` |
| 大小 | 60,666,938 字节 |
| SHA-256 | `c21d2c9263a4c3efe8c7b75e4bbdb6fad974c831cd85440a3782020035c9517d` |
| 构建日志 | `health-ai-app/artifacts/eas-local-release-0.3.21.log`（无密钥） |

### 提交

| 提交 | 说明 |
|---|---|
| `0fac8f3` | Inline requires so the recipe library loads on first use |
| `70f0f29` | Split amount-first ingredient lines whose name starts with a numeral |
| `32665da` | Send only the first five ingredients per recipe to the AI assistant |
| `8338d7b` | Record an uncertain outcome when a recipe request fails after authorization |
| `7364468` | Share one advice-word list between ingredient cleaning and structuring |
| `a1bea5c` | Time out recipe AI requests after 30 s instead of 45 s |
| `38394de` | Small recipe cleanups: list window, dead helper, unused import |
| `b77b92f` | Add the on-device frame probe and lint .mjs scripts as Node ES modules |
| `f3cf166` | Bump version to 0.3.21 (versionCode 37) |

构建时已跟踪文件仅有 `AGENTS.md` 的删除未提交（与构建内容无关）；未推送远程。

### 验证

| 检查 | 结果 |
|---|---|
| `npm run verify`（typecheck、lint、架构、Node 668 pass / 2 skipped、UI 331 pass、密钥扫描、Bundle 审计） | PASS（lint 0 个问题） |
| 构建命令 | `npx --yes eas-cli build --profile preview --platform android --local --non-interactive --freeze-credentials`（eas-cli 27.9.0），`Build successful` |
| `npm run verify:apk -- preview f3cf166… <apk>` | PASS：`arm64-v8a`、`singleRequest=false`、`0.3.21` / `37`、gitSha = HEAD |
| 签名证书 SHA-256（`apksigner verify --print-certs`） | `f14d413f…6e83769e`，与此前正式版一致 |

### 未验证

- 真机安装。手机上若装的是更高的 versionCode，需先卸载再装，无法覆盖安装。
- 冷启动是否因 `inlineRequires` 变快，以及首次进入食谱页时食谱库加载是否有可见停顿（只在 Node 里测过求值约 30–58 ms，Hermes 未测）。
- AI 提示词缩短（每道菜 5 个原料）后的推荐质量，以及真实的 token 变化；没有调用付费接口评估。
- 真实 DeepSeek 食谱推荐请求。

---

<a id="report-release0322productionbuild"></a>
## 轻食记 0.3.22 — 正式版 APK 构建报告

- 日期：2026-11-13
- 结论：**构建成功，静态校验通过；尚未安装到任何设备，真机未验证。**
- 本版内容（相对 0.3.21）：底栏选中项展开出名字，下面垫一块浅色圆角块，切换时用弹簧滑过去，未选中项只显示图标（原「选中态不用底色块 + 4dp 圆点」的规则由用户决定改掉）；识别等待页的脉冲点换成 3×3 单色点阵波浪（`a8cb4c7`）。另含 0.3.21 构建之后已在 master 上的 `48b047b`、`f8799fa`、`3eadbd6`。

### 交付物

| 项 | 值 |
|---|---|
| APK | `health-ai-app/artifacts/轻食记-0.3.22-vc38-release-arm64.apk` |
| 大小 | 60,626,434 字节 |
| SHA-256 | `0ed7cefb12eb0ef3158cf1341b3d7e9a3899fb173221a1828ec4196cb0d8cfd0` |
| 构建日志 | `health-ai-app/artifacts/eas-local-release-0.3.22.log` |

### 提交

| 提交 | 说明 |
|---|---|
| `48b047b` | fix: resolve P2 recognition and refresh audit findings |
| `f8799fa` | fix: address P3 privacy, queue lifecycle and performance findings |
| `3eadbd6` | fix: remediate dependency audit findings without framework downgrades |
| `a8cb4c7` | Slide a tile under the active tab and show a dot wave while recognizing |
| `01e7392` | Bump version to 0.3.22 (versionCode 38) |

构建时已跟踪文件仅有 `AGENTS.md` 的删除未提交（与构建内容无关）；未推送远程。

### 验证

| 检查 | 结果 |
|---|---|
| `npm run verify`（typecheck、lint、架构、Node、UI 336 pass、密钥扫描、Bundle 审计） | PASS（版本号提交前运行，之后只改了版本号） |
| 构建命令 | `npx --yes eas-cli@27.9.0 build --profile preview --platform android --local --non-interactive --freeze-credentials`，`Build successful` |
| `npm run verify:apk -- preview 01e7392… <apk>` | PASS：`arm64-v8a`、`singleRequest=false`、`0.3.22` / `38`、gitSha = HEAD |
| 签名证书 SHA-256（`apksigner verify --print-certs`） | `f14d413f…6e83769e`，与 0.3.21 正式包一致 |

### 未验证

- 真机安装。手机上若装的是同号或更高的 versionCode（此前丢弃的 vc38 包），无法覆盖安装。
- 底栏浅色块滑动、名字淡入和点阵波浪在真机上的手感与流畅度；大字号下名字是否挤出浅色块。
- 真实 DeepSeek 请求。

<a id="report-release0323productionbuild"></a>

## 轻食记 0.3.23 — 正式版 APK 构建报告

- 日期：2026-11-13
- 结论：**构建成功，静态校验通过；尚未安装到任何设备，真机未验证。**
- 本版内容（相对 0.3.22，均在 `8bb653d`）：
  - 食谱页：卡片区入场淡入；类别选中胶囊在类别之间滑动并随宽度变形；上滑收起类别栏、下滑展开；搜索框占位改为「今天想吃什么？」。
  - 食谱页 AI 入口：从右下角移到底部居中，点光球横向展开成输入框，发出第一条后对话区从上方出现，往下拖关闭；等待时用点阵波纹；回答在收到完整结果后逐字显示（请求链路未改，不是网络流式）；光球眨眼时在九个表情里随机切换。
  - 四个主页面顶部统一为一行（22 号页名 + 右侧控件）；饮食页的日期切换并入顶栏成为日期胶囊，原日历按钮改为点日期打开。
  - 底栏降低约 14dp（按钮行 52→48，上边距 8→6，不再在手势安全区上额外垫 8）。
  - 代码、测试和文档里的 Orea / oura 命名统一改为 Qingshi（目录 `src/ui/qingshi/`）。

### 交付物

| 项 | 值 |
|---|---|
| APK | `health-ai-app/artifacts/轻食记-0.3.23-vc39-release-arm64.apk` |
| 大小 | 60,634,894 字节 |
| SHA-256 | `ae2ef993d07dfc7411eb3039cfa6527f45469f350aa38cc119058b66e5069231` |
| 构建日志 | `health-ai-app/artifacts/eas-local-release-0.3.23.log` |

### 提交

| 提交 | 说明 |
|---|---|
| `8bb653d` | Rework the recipes page, compact the tab headers and rename the UI kit |
| `f8ae1a3` | Bump version to 0.3.23 (versionCode 39) |

构建时已跟踪文件仅有 `AGENTS.md` 的删除未提交（与构建内容无关）；未推送远程。

### 验证

| 检查 | 结果 |
|---|---|
| `npm run verify`（typecheck、lint、架构、Node 688 pass、UI 338 pass、密钥扫描、Bundle 审计） | PASS（版本号提交前运行，之后只改了版本号，并重跑了 Node 测试） |
| 构建命令 | `npx --yes eas-cli@27.9.0 build --profile preview --platform android --local --non-interactive --freeze-credentials`，`Build successful` |
| `npm run verify:apk -- preview f8ae1a3… <apk>` | PASS：`arm64-v8a`、`singleRequest=false`、`0.3.23` / `39`、gitSha = HEAD |
| 签名证书 SHA-256（`apksigner verify --print-certs`） | `f14d413f…6e83769e`，与 0.3.22 正式包一致 |

### 未验证

- 真机安装。
- 本版所有界面改动都只经过类型检查和组件测试，没有真机观感验证：食谱页入场与类别胶囊滑动、类别栏随滚动收起（列表底部附近是否跳动）、AI 输入框展开/键盘上移/下拖关闭、光球换表情、四个页面的紧凑顶栏（窄屏上饮食页顶栏是否拥挤）、底栏与系统手势条的距离。
- 真实 DeepSeek 请求。

<a id="report-release0324productionbuild"></a>

## 轻食记 0.3.24 — 正式版 APK 构建报告

- 日期：2026-11-13
- 结论：**构建成功，静态校验通过；尚未安装到任何设备，真机未验证。**
- 本版内容（相对 0.3.23，`cf5e71b`）：修复用户在 0.3.23 真机上报告的两个问题。
  - 食谱页上滑时整页闪：原做法在收起类别栏时改它的高度，列表的位置和高度逐帧跟着变。现在类别栏是盖在列表顶上的浮层，收放只改透明度和 8dp 位移（原生驱动），列表布局不变，页面也不因此重渲染。
  - 点 AI 光球时卡片先向上弹高再落回：展开初期宽度很窄，输入框占位文字被挤成多行。现在输入区从一开始按展开后的宽度排版并被卡片裁住，只横向变宽。
  - 收起的光球圆外多出一圈：去掉卡片的 1dp 描边，卡片与光球同为 56 的圆。

### 交付物

| 项 | 值 |
|---|---|
| APK | `health-ai-app/artifacts/轻食记-0.3.24-vc40-release-arm64.apk` |
| 大小 | 60,635,802 字节 |
| SHA-256 | `17f976aae83673f5244d29be4c7ca298f2e6c699f3dc84a731232e5d890ac0b6` |
| 构建日志 | `health-ai-app/artifacts/eas-local-release-0.3.24.log` |

### 提交

| 提交 | 说明 |
|---|---|
| `cf5e71b` | Stop the recipe list jumping when the category row folds |
| `0266993` | Bump version to 0.3.24 (versionCode 40) |

构建时已跟踪文件仅有 `AGENTS.md` 的删除未提交（与构建内容无关）；未推送远程。

### 验证

| 检查 | 结果 |
|---|---|
| `npm run verify`（typecheck、lint、架构、Node 688 pass、UI 338 pass、密钥扫描、Bundle 审计） | PASS（版本号提交前运行，之后只改了版本号，并重跑了 Node 测试） |
| 构建命令 | `npx --yes eas-cli@27.9.0 build --profile preview --platform android --local --non-interactive --freeze-credentials`，`Build successful` |
| `npm run verify:apk -- preview 0266993… <apk>` | PASS：`arm64-v8a`、`singleRequest=false`、`0.3.24` / `40`、gitSha = HEAD |
| 签名证书 SHA-256（`apksigner verify --print-certs`） | `f14d413f…6e83769e`，与 0.3.23 正式包一致 |

### 未验证

- 真机安装。
- 两处修复都是针对真机现象按原因推断后改的，没有在设备上复现和确认：上滑是否仍闪；AI 光球展开是否只横向变宽、圆外是否还有多出的部分。若上滑仍闪，按用户要求取消「上滑收起类别栏」。
- 0.3.23 报告里列出的其余界面改动仍未逐项验收。
- 真实 DeepSeek 请求。

<a id="report-release0325productionbuild"></a>

## 轻食记 0.3.25 — 正式版 APK 构建报告

- 日期：2026-11-14
- 结论：**构建成功，静态校验通过；尚未安装到任何设备，真机未验证。**
- 本版内容（相对 0.3.24，`607bb8d`）：食谱卡片与详情之间的转场。
  - 打开：菜品图从卡片原位飞到详情顶部并放大（440ms），页面底色先铺开，标题和各张卡随后上浮淡入。
  - 退出：反过来，菜品图缩回原来那张卡片（320ms），已滚动的距离计入落点。
  - 从 AI 推荐打开、或退出时菜品图已大半滚出屏幕：整页淡入淡出。减少动态效果时直接切换。
  - 结构变化：列表与详情共用 `RecipeStack`，进详情时列表不再卸载（打开期间按原高度冻结并对读屏隐藏）。

### 交付物

| 项 | 值 |
|---|---|
| APK | `health-ai-app/artifacts/轻食记-0.3.25-vc41-release-arm64.apk` |
| 大小 | 60,640,030 字节 |
| SHA-256 | `9a64535912168915872401b2897aab01467f7bfadc9e130ac80de63787fc29d5` |
| 构建日志 | `health-ai-app/artifacts/eas-local-release-0.3.25.log` |

### 提交

| 提交 | 说明 |
|---|---|
| `607bb8d` | Fly the dish between its recipe card and the detail page |
| `36ceb20` | Bump version to 0.3.25 (versionCode 41) |

构建时已跟踪文件仅有 `AGENTS.md` 的删除未提交（与构建内容无关）；未推送远程。

### 验证

| 检查 | 结果 |
|---|---|
| `npm run verify`（typecheck、lint、架构、Node 688 pass、UI 339 pass、密钥扫描、Bundle 审计） | PASS（版本号提交前运行，之后只改了版本号，并重跑了 Node 测试） |
| 构建命令 | `npx --yes eas-cli@27.9.0 build --profile preview --platform android --local --non-interactive --freeze-credentials`，`Build successful` |
| `npm run verify:apk -- preview 36ceb20… <apk>` | PASS：`arm64-v8a`、`singleRequest=false`、`0.3.25` / `41`、gitSha = HEAD |
| 签名证书 SHA-256（`apksigner verify --print-certs`） | `f14d413f…6e83769e`，与 0.3.24 正式包一致 |

### 未验证

- 真机安装。
- 转场只有组件测试：飞行起点依赖在真机上同步量到卡片位置（`getBoundingClientRect`），量不到时会退回整页淡入淡出；起点与落点是否对准、长详情整块淡入是否掉帧，都没有在设备上看过。
- 进出详情时底栏仍是瞬间消失/出现，本版未处理。
- 0.3.24 的两处修复（上滑闪屏、AI 光球展开）是否生效，尚未收到真机反馈。
- 真实 DeepSeek 请求。

<a id="report-release0326productionbuild"></a>

## 轻食记 0.3.26 — 正式版 APK 构建报告

- 日期：2026-11-14
- 结论：**构建成功，静态校验通过；尚未安装到任何设备，真机未验证。**
- 本版内容（相对 0.3.25，`523c029`）：修复用户在真机上报告的两个问题。
  - 点卡片进详情、从详情返回时，底栏的位置先空一块、约半秒后才出现：原来底栏在进详情的瞬间卸载，返回时要等退出动效播完才重新挂载。现在详情打开期间底栏留在原位（不占布局、不接收触摸、对读屏隐藏），页面层画在它上面，由详情盖住。
  - 食谱页搜索框聚焦时，下沿的蓝色光晕被类别栏盖住、被列表裁掉：搜索框下方留出 6dp，列表和类别栏从光晕之下开始；类别栏上边距相应由 12 减为 6。

### 交付物

| 项 | 值 |
|---|---|
| APK | `health-ai-app/artifacts/轻食记-0.3.26-vc42-release-arm64.apk` |
| 大小 | 60,640,282 字节 |
| SHA-256 | `972b65d07adb5edf8859f69850ee8fef03e393eb10bc016b54f43124b0edf2c0` |
| 构建日志 | `health-ai-app/artifacts/eas-local-release-0.3.26.log` |

### 提交

| 提交 | 说明 |
|---|---|
| `523c029` | Keep the tab bar under the recipe detail and clear the search glow |
| `f113250` | Bump version to 0.3.26 (versionCode 42) |

构建时已跟踪文件仅有 `AGENTS.md` 的删除未提交（与构建内容无关）；未推送远程。

### 验证

| 检查 | 结果 |
|---|---|
| `npm run verify`（typecheck、lint、架构、Node 688 pass、UI 339 pass、密钥扫描、Bundle 审计） | PASS（版本号提交前运行，之后只改了版本号，并重跑了 Node 测试） |
| 构建命令 | `npx --yes eas-cli@27.9.0 build --profile preview --platform android --local --non-interactive --freeze-credentials`，`Build successful` |
| `npm run verify:apk -- preview f113250… <apk>` | PASS：`arm64-v8a`、`singleRequest=false`、`0.3.26` / `42`、gitSha = HEAD |
| 签名证书 SHA-256（`apksigner verify --print-certs`） | `f14d413f…6e83769e`，与 0.3.25 正式包一致 |

### 未验证

- 真机安装。
- 底栏修复依赖页面层（`zIndex: 1`）在 Android 上确实画在底栏之上；若真机上底栏露在详情上面，需要换叠放方式。
- 搜索框光晕是否完整露出；类别栏上移约 4dp 后的观感。
- 真实 DeepSeek 请求。

<a id="report-release0327productionbuild"></a>

## 轻食记 0.3.27 — 正式版 APK 构建报告

- 日期：2026-11-14
- 结论：**构建成功，静态校验通过；尚未安装到任何设备，真机未验证。**
- 本版内容（相对 0.3.26，`38348a3`）：食谱页 AI 入口的三处改动。
  - AI 按钮不再定时随机换表情，改为一套行为：面罩随呼吸轻微起伏，眼睛不定时眨（偶尔连眨），隔一阵做一个表情配动作的小动作——张望、歪头眨单眼、偷笑、惊讶、放光、打瞌睡后惊醒甩头。黑色面罩会在圆形按钮内移动（左右约 12 格、下沉约 15 格，按钮直径 100 格）。两个小动作之间至少隔一次眨眼，同一个不连做；进页面和面板收起时先眨单眼打招呼。「减少动态效果」开启时保持静止。
  - 食谱推荐提示词升到 `recipe-recommend-v3`：给 AI 设定角色（按钮里的小家伙）、性格和说话方式，禁用客服腔；打招呼、道谢等闲聊会以角色口吻接话。原有硬规则保留。提示词约 14,500 字，测试里的长度上限由 14,000 放宽到 15,000。
  - 对话面板最高占屏幕高度的六成，对话再多也只在面板内滚动。

### 交付物

| 项 | 值 |
|---|---|
| APK | `health-ai-app/artifacts/轻食记-0.3.27-vc43-release-arm64.apk` |
| 大小 | 60,649,638 字节 |
| SHA-256 | `de851ee447c87c7f59dfd236e15e40c5fd05f3c357acc44dda542210ee92b261` |
| 构建日志 | `health-ai-app/artifacts/eas-local-release-0.3.27.log` |

### 提交

| 提交 | 说明 |
|---|---|
| `38348a3` | Give the AI orb idle acts and a persona, and cap the chat panel height |
| `95cbcc3` | Bump version to 0.3.27 (versionCode 43) |

构建时已跟踪文件仅有 `AGENTS.md` 的删除未提交（与构建内容无关）；未推送远程。

### 验证

| 检查 | 结果 |
|---|---|
| `npm run verify`（typecheck、lint、架构、Node 688 pass、UI 339 pass、密钥扫描、Bundle 审计） | PASS（版本号提交前运行，之后只改了版本号，并重跑了 Node 测试） |
| 构建命令 | `npx --yes eas-cli@27.9.0 build --profile preview --platform android --local --non-interactive --freeze-credentials`，`Build successful` |
| `npm run verify:apk -- preview 95cbcc3… <apk>` | PASS：`arm64-v8a`、`singleRequest=false`、`0.3.27` / `43`、gitSha = HEAD |
| 签名证书 SHA-256（`apksigner verify --print-certs`） | `f14d413f…6e83769e`，与 0.3.26 正式包一致 |
| 新提示词的真实请求（开发机脚本，用户自有 Key，两轮共 18 次） | 回复为角色口吻；未出现库外菜品、编造热量或违规推荐酒类。个别推荐理由略超 50 字 |

### 未验证

- 真机安装。
- AI 按钮各个小动作的实际观感：幅度按坐标估算，呼吸起伏（3%）可能偏弱；打瞌睡约 7 秒，出现频率是否合适。
- 对话面板六成高度在真机和键盘弹出时的表现。
- App 内的真实 DeepSeek 请求（上面的实测是在开发机上直接调接口，不经过 App）。

---

<a id="report-qingshi-0-3-31-acceptance"></a>
## 轻食记 0.3.31 内部验收与归档

验收日期：2026-11-24。状态：已归档为内部开发基线，本轮验收结束。旧版真机兼容性留待备用设备补测。

### 发布产物

- APK `health-ai-app/artifacts/qingshiji-0.3.31-vc50-hosted-internal.apk`，配置 `hosted-internal`，包名 `com.aihealth.mvp`，ABI `arm64-v8a`，版本 `0.3.31 (50)`。
- 文件 SHA-256 `3d184f4d470a99fdee5a72185d11862b407ebeeacfca05835fc4561227fa568f`。
- `apksigner` 验证通过，原签名证书 SHA-256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`。
- APK 内嵌提交 `c0a20ff3ae50bf16e0ab83ba3878d0da5402ce5b`。`bf2a362` 精简启动和五步建档界面，`dc7e7a9` 引入成人默认，`c0a20ff` 区分系统默认与用户声明，保留年龄及特殊情况限制，并将 versionCode 升至 50。

### 香港部署与回滚

- 生产镜像提交 `f34b7f1e24fc157993127e41ebd36c83471f880d`，运行镜像 ID `sha256:a91177b1d1b00365079e2ac3037aedb47ba8e8a34db75259f6c96a577ceb451e`。该提交与 APK 提交的 `backend` Git 树相同，树 ID 为 `9c0ec46ca202244bd939cef9649339b41c9a2a63`。
- Caddy 路径清单补齐 `/v1/me/agreements`，公网匿名 PUT 从 404 变为 401，认证后补签成功。线上 Caddy 文件与独立提交 `58fc51d` 中的 `backend/ops/hk/Caddyfile` 内容相同，SHA-256 `c5dc623e6ef265598bc03a9ae2a12f55f857c429c6edada0b864a7d6690236ec`。本轮验收未改代码、未重新部署。
- PostgreSQL 17.4，Alembic `0011`。代理修复未执行数据库迁移。生产备份目录 `/var/backups/qingshi-hk-vc50.YZLQrn2E`，数据库曾在隔离 PostgreSQL 17.4 中恢复成功，本轮重新校验了备份清单内所有文件的 SHA-256。
- 代理回滚使用备份中的 `Caddyfile.before` 恢复 `/etc/qingshi-caddy/Caddyfile`，校验配置后重启 `qingshi-caddy` 并检查 `/health/ready`。回滚会重新阻断公网补签，已写入的数据库回执应保留。备份另含配置归档和旧运行镜像，可用于事故恢复。
- 本轮只读复查生产 API 健康、Worker 停止、`dispatch_enabled=false`。成本账本 94 条、发送扣减 2 条，与部署前备份一致。未调用真实 AI。

### 验收结果

| 验收项 | 结果 |
| --- | --- |
| 0.3.31 公网账号接口 | 此前实测通过首次签署、旧用户补签、回执读取、重复签署保留原时间、登录、刷新及错误请求处理。 |
| 0.3.31 隔离真机 | 此前实测通过补签且服务端成功读回回执、冷启动恢复会话、五步建档、标题完整、BMI 数值和渐变条随输入显示及清空后隐藏、保存营养目标并在重启后的首页读取。 |
| 机主账号只读核验 | 登录状态正常。历史日历、首页及饮食页对所抽查日期均显示 1 条既有餐食记录，首页与饮食页均提示缺少营养估算，历史汇总没有生成虚假热量。首页和档案卡读取到相同目标，档案显示已有体重，食谱目录可浏览。未编辑或删除记录。 |
| 服务端和客户端个人数据比对 | 当前产品把餐食、体重档案和营养汇总保存在设备本地。已只读枚举生产数据库表，未发现这些数据的同步表。跨端逐条比对不适用。客户端现有体重入口展示当前档案值，没有独立体重日志及趋势页面。已验证历史日历和历史日期的营养展示，未执行独立趋势图测试。 |
| 旧版兼容性 | 旧式注册、登录和食谱目录请求此前经公网测试通过。旧 APK `qingshiji-hosted-internal-0.3.30-vc47.apk` 已确认版本 `0.3.30 (47)`，内嵌提交 `c8b4a9e9903449d99c652f1e6278cf29bf9f68ae`。它与机主 APK 共享包名，Android 多用户共享已安装二进制，当前需另一台可安装旧版的真机完成登录、饮食、体重档案和食谱回归。 |

归档时保留原 APK、版本号、机主手机安装及真实用户数据。本轮结案没有重新构建或部署，也没有调整 AI 派发和费用控制。工作区中既存的 `.claude/launch.json` 删除及未跟踪的审查和性能证据文件未纳入提交。

---

<a id="report-qingshi-0-4-0-release-integration"></a>
## 轻食记 0.4.0 发布集成记录（构建阶段）

> 本文主体保留 2026-11-24 构建阶段及随后发布准备的历史结论，其中“尚未部署”“数据库 `0011`”“发布前阻断项”均指当时状态。2026-11-25 后续发布集成基线为 HEAD `3778bff`、香港数据库 `0013`，继续使用既有 vc51 APK；最终验收见 [0.4.0 最终功能验收与内部发布记录](#report-qingshi-0-4-0-final-acceptance)。

日期：2026-11-24（Asia/Shanghai）。功能代码基线：`7e3c1ab41be230b4b749512b1fa1abffe87053bd`。PostgreSQL 专项随后独立提交为 `575a4b9`，不改动运行时代码。

### APK 与版本

- 版本：`0.4.0`，versionCode `51`；未发现更高版本号。
- 产物：`health-ai-app/artifacts/qingshiji-0.4.0-vc51-hosted-internal.apk`。
- SHA-256：`37a49d9d6b9716a2592d6c2a6723b7c15e9218e52588d95ff96a1bbdda66763a`。
- 使用本机已有 EAS CLI 的 `hosted-internal --local` 流程和原有签名，在本机 Gradle 构建；没有使用云构建。
- `verify:apk`、ZIP 完整性及 `apksigner` 通过；包名 `com.aihealth.mvp`，仅 `arm64-v8a`，内嵌功能基线 `7e3c1ab`。
- 新 APK 与测试机旧 `0.3.31 (50)` 的证书 SHA-256 均为 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`。
- 版本一致性定向测试 21 项通过；已通过的前端、后端全量测试没有在本阶段重复运行。

### 测试机结果

设备：Redmi K60（`23013RK75C`）。执行 `adb install -r` 成功，未卸载应用、未清除数据。`firstInstallTime` 保持 `2026-11-12 22:08:03`，数据目录保持 `/data/user/0/com.aihealth.mvp`，版本更新为 `0.4.0 (51)`。

| 项目 | 结果 |
| --- | --- |
| 冷启动及登录 UI | 冷启动成功，登录按钮、邮箱、密码及协议勾选 UI 正常显示。 |
| 会话恢复 | 升级后冷启动显示登录页，未恢复原登录状态；不能宣称启动登录通过。未读取或伪造机主凭据。 |
| 健康建档、历史记录 | 未完成：需要机主重新登录；当前香港后端尚未部署 0.4.0。没有改写机主档案或餐食。 |
| SQLite v15 | 定向迁移测试已在此前全量回归通过；本 release 包非 debuggable，且未进入机主数据集，未取得该机真实数据库 v15 运行时证据。 |
| 离线使用 | 飞行模式下冷启动和登录 UI 正常，无应用崩溃；登录后的离线档案/历史仍受上述凭据阻断。测试后已恢复网络。 |

### 合成照片 EXIF/GPS

在独立包 `com.aihealth.mvp.exifvalidation` 中使用与 0.4.0 相同来源的真实 `prepareImageForUpload` 原生路径。测试包无账号、无 AI、无网络权限；只处理合成照片，不读取机主照片。

- 输入：2400×1800、156835 bytes，5 个 EXIF 字段及 GPS IFD（合成 `N31°13′ E114°10′`）。
- 输出：1280×960 JPEG、25393 bytes，EXIF 字段 0、GPS IFD 空、无 APP1（EXIF/XMP）段；仅保留 JFIF 与 ICC 色彩配置。
- 输出 SHA-256：`ba7a05d933f0e543e1a02eec744dddafdd31b9595a7dfeed5fd630616a75ee1a`。
- 原始输出：`docs/reports/synthetic-gps-output.jpg`；解码结果：`docs/reports/evidence/qingshi-040-exif-result.json`。

### PostgreSQL 与香港准备

隔离 PostgreSQL 17.12 全量专项 **423 passed、0 failed、0 skipped**。云同步、账号定期清理、多用户额度隔离、认证撤销、队列与预算并发、`0012 → 0013 → 0012 → 0013` 迁移及新增索引执行计划通过。详见 `docs/reports/QINGSHI_0.4.0_POSTGRESQL.md`。

香港部署材料见 `backend/ops/hk/RELEASE_0.4.0.md`。已明确 Alembic 单头 `0013`、API 专用健康同步密钥挂载、常驻 `account-maintenance`、固定镜像 digest 与回滚边界。生产镜像 digest、现场只读基线、健康密钥及备份恢复证据、官方 Compose/容器回滚演练仍是发布前阻断项。

未部署香港、未执行生产数据库迁移、未开启真实 AI、未 Push。历史 ¥2.20 `unknown` 保持原状。工作区既有的 `.claude/launch.json` 删除及无关未跟踪审查/性能文件未纳入本轮提交。

---

<a id="report-qingshi-0-4-0-postgresql"></a>
## 轻食记 0.4.0 PostgreSQL 专项验证

日期：2026-11-24（Asia/Shanghai）。验证代码基线为 `7e3c1ab41be230b4b749512b1fa1abffe87053bd`。

### 结论

隔离 PostgreSQL 17.12 全量回归 **423 passed、0 failed、0 skipped**，耗时 57.61 秒。云同步、账号清理、多用户额度隔离、认证会话、队列状态与预算并发专项均通过。`0013` 迁移往返和索引执行计划验证通过，未发现 PostgreSQL 发布阻断项。

### 隔离边界

- 使用本地临时 PostgreSQL 17.12（`server_version_num=170012`），仅监听 `127.0.0.1:5432`；新建独立数据库 `qingshi_040`，每个用例使用独立 schema。没有连接香港服务器或生产数据库。
- `QINGSHI_AUTH_TEST_DATABASE=postgresql+psycopg://initial512@127.0.0.1:5432/qingshi_040`，`PROVIDER=mock`、`ALLOW_REAL_AI=false`。测试网络限制仅放行该本机数据库连接，未调用真实 AI。
- 首轮因测试库尚未创建而出现 271 个夹具错误，未执行业务断言；创建隔离库后完整重跑并仅采用最终通过结果。临时实例已正常停止，PID 文件已消失。
- 没有改动 SQLite 持久性、认证撤销策略、应用代码或 UI，没有清理历史 ¥2.20 unknown。

### 回归覆盖

| 专项 | 结果 |
| --- | --- |
| 云同步 | 加密落库、相同实体 ID 的跨账号隔离、批次/操作幂等、整批冲突回滚、快照不可变、三方合并、删除/reset 代际隔离及 PostgreSQL 快照/游标提交顺序全部通过 |
| 账号清理 | `deleting_overdue` 指标、分批定期清理、认证保留数据清理及健康同步关联行最终清除全部通过 |
| 认证及额度 | 多用户任务隔离、会话即时撤销、刷新并发、额度竞争不超预留、发送名额原子消费及历史 unknown 保留全部通过 |
| 队列及异常 | 幂等预约、单任务单 Worker、`SKIP LOCKED`、租约恢复、发送边界、失败释放/未知保留和轮询恢复全部通过 |

完整结果为 423 项，其中纯逻辑、离线 FakeConnection 以及显式 SQLite 专用用例仍按各自夹具运行；本结果不将其冒充为 PostgreSQL 数据路径覆盖。6 条警告为既有 Starlette/AnyIO 和 Pydantic 弃用提示，无测试失败。

### 0013 迁移及索引

在独立 schema `migration_61a02a0b2fbb4e9f8a9081b7292fda86` 中，以 `0012` 建立合成用户、预算、预约和健康同步记录，然后依次执行 `0012 → 0013 → 0012 → 0013 → 0013`：

- 每一步前后的九张业务表规范化行摘要均为 `8b40db9cea1df640ecb40f546b9907b331d34f78a2e5d75ca1e580ffcc409df5`；迁移仅改变索引及 Alembic 版本，没有修改合成业务数据。
- `ix_ai_reservations_state_price` 为有效、可用的 B-tree `(state, price_version)` 索引；执行计划为 `Index Scan`。
- `ix_users_deleting_overdue` 为有效、可用的 B-tree `(delete_after) WHERE status = 'deleting'` 部分索引；执行计划为 `Index Only Scan`。
- 实际 Alembic 唯一迁移头为 `0013`，回退至 `0012` 后两个新增索引均移除；重复升级 `0013` 成功且数据不变。

本验证只证明迁移语义和小型合成数据的一致性，不提供生产表规模的锁等待或停机时长估计。正式迁移仍须按发布手册完成停写、备份/恢复演练、锁超时及回滚审批。

### 证据

- 原始测试输出：`docs/reports/evidence/qingshi-040-postgresql/postgres-full.log`
- 规范化测试汇总：`docs/reports/evidence/qingshi-040-postgresql/postgres-summary.xml`
- 迁移/索引原始结果：`docs/reports/evidence/qingshi-040-postgresql/migration-results.json`
- 复现脚本：`docs/reports/evidence/qingshi-040-postgresql/migration_check.py`
- 原始完整 JUnit XML SHA-256：`f759027cf6b19c6c98bbbd3df55c2961c98db8cbca174731610549adce86deb1`；保存在本机 `/private/tmp/qingshi-pg040/postgres-full.xml`，不提交包含本机用户名路径的原始 XML。

---

<a id="report-qingshi-0-4-0-final-acceptance"></a>
## 轻食记 0.4.0 最终功能验收与内部发布记录

日期：2026-11-25（Asia/Shanghai）。验收基线：HEAD `3778bff`，香港数据库 `0013`，复用 `qingshiji-0.4.0-vc51-hosted-internal.apk`（SHA-256 `37a49d9d6b9716a2592d6c2a6723b7c15e9218e52588d95ff96a1bbdda66763a`）。

### 当前结论

发布集成已完成，但最终功能验收**未全部通过**，0.4.0 保持内部稳定候选，暂不签署内部稳定版通过。自动同步、不重启的离线恢复及真实 AI 闭环通过；同账号新设备恢复仍存在阻断。获批的识别、食谱真实调用各 1 次，合计结算 ¥0.00611760。

| 项目 | 状态 / 证据边界 |
| --- | --- |
| APK 与安装 | 通过：复用既有 vc51，未重复构建。 |
| 自动健康同步 | 通过：专用账号首次同步后云端游标 4，档案、营养目标和体重记录均只生成该账号的数据。 |
| 离线编辑、联网恢复 | 通过（限定不经过离线冷启动）：第二轮离线修改后，恢复网络自动补传，游标 7→10、冲突 0。 |
| 离线冷启动 | 本地记录保留；会话进入需重新认证状态，重新登录同一账号后保留的修改才补传，不能写成无感自动恢复。 |
| 同账号数据恢复 | **失败**：全新 Android 用户 12 登录同一账号后，云快照应用时报本地外键错误，档案未回填。 |
| AI 配置、额度、派发及入口 | 通过：识别与食谱均完成真实验收；结束后恢复 Mock、`ALLOW_REAL_AI=false`、派发停止并过期本轮策略。 |
| 真实 AI 小额端到端 | 通过：识别、食谱各 1 次，attempt 各 1、重试 0；合计结算 ¥0.00611760。 |
| AI 结果本地保存与云同步 | 通过：识别结果强制停止/重启后可读，云端 meal revision 3、游标 13、冲突 0；完整同账号恢复仍受上述缺陷阻断。 |

### 验收边界

- 只使用专用测试账号及合成测试数据；不上传、导出或展示机主健康数据。
- 不清除真实用户记录，不修改历史 ¥2.20 `unknown`，不做自动 AI 重试。
- 不重复构建 APK、不自动 Push，不把 0.4.0 内部稳定候选写成公众或商店发布。

### 已继承的发布证据

- [发布集成、APK 校验、覆盖安装及合成照片 EXIF/GPS](#report-qingshi-0-4-0-release-integration)
- [PostgreSQL 423 项回归及 `0013` 迁移](#report-qingshi-0-4-0-postgresql)
- [香港发布手册与现场准备/回滚边界](../../backend/ops/hk/RELEASE_0.4.0.md)

### 本轮结果

#### Android 健康同步

- 使用独立 Android 用户 11 和新建专用账号，仅写入合成档案。首次自动同步后，云端有 1 份档案、1 份营养计划、1 条体重记录，游标 4。
- 第一轮离线修改经强制停止/重启仍可读取；由于离线冷启动使会话进入重新认证边界，重新登录同一账号后才补传，游标 4→7。第二轮不重启的离线修改在联网后自动补传，最终为 1 份档案（revision 3）、3 份营养计划、3 条体重记录，游标 10、冲突 0。
- 同账号恢复在全新 Android 用户 12 中失败。该账号的 7 条云记录可在隔离复现中读取，但首条子营养计划先于其父计划到达，`applyRemoteRecord` 触发 `FOREIGN KEY constraint failed`，整页事务回滚。
- 根因边界：云快照按 `entity_type, entity_id` 排序，未使用营养计划的确认顺序；本地 `nutrition_plans.previous_plan_id` 有外键。需要修复排序或延迟外键应用并补多页/乱序恢复回归后，重新验收同账号恢复。

#### AI 真实调用与结果持久化

- 验收前为 Mock、`ALLOW_REAL_AI=false`、派发停止；专用账号 0 条 AI 请求、0 个发送名额，共享 `any` 名额为 0。仅在获批后使用固定镜像 `a8339fa0…45a546`，分阶段开放对应 kind，各发 1 个账号专属名额，不追加全站额度。
- 18:39:04 +08:00，合成餐图识别请求 `9d6c304f…14197`（`food-portion-v8`）成功。Android 显示「煎蛋、黄瓜片、奶酪块」，约 216 kcal；强制停止/重启后首页仍显示相同热量和食物。云端 meal `74dfcb9a…dbaef` 为 revision 3、游标 13、冲突 0，服务端结果状态为 `json_valid_client_validation_required`。
- 18:48:07 +08:00，短文本 `low fat dinner` 食谱请求 `ecaae17a…5991e`（`recipe-recommend-v3`）成功。Android 显示不保证具体热量的说明及「凉拌鸡丝、白灼菜心、上汤娃娃菜」三张推荐卡，服务端结果状态同为 `json_valid_client_validation_required`。
- 两次请求均为 `succeeded`、`delivery=sent`，各只有 1 个 attempt 和 1 条发送消费，无自动重试；每次检测到 attempt 后立即停止派发。操作过程中出现的「本次未提交」均经数据库确认未建单、未产生 attempt 或费用，不计入真实调用。
- 识别保存链路实测覆盖 SQLite → outbox → 加密云同步；照片字节和原始 AI JSON 仍不同步。完整同账号恢复继续受营养计划外键顺序问题阻断。
- 结束后已恢复固定镜像下的 `PROVIDER=mock`、`ALLOW_REAL_AI=false`、`dispatch_enabled=false`、`price_version=synthetic-v1`，本轮策略已置为过期；测试记录及账本均保留。

#### 实际费用与账本

| 调用 | 输入 tokens（命中 / 未命中） | 输出 tokens | 结算 |
| --- | ---: | ---: | ---: |
| 合成餐图识别 | 2595（2432 / 163） | 467 | ¥0.00415928 |
| 短文本食谱推荐 | 11267（11008 / 259） | 125 | ¥0.00195832 |
| **本轮合计** | **13862（13440 / 422）** | **592** | **¥0.00611760** |

两次各预留 ¥2.20，结算后均已释放余量，本轮合计低于批准的 ¥4.40 站内预留上限。当前 2026-11 全站累计结算 ¥0.01274320、预留 0；历史 ¥2.20 `unknown` 仍为 1 条且关联预留未改。

### 发布记录

本轮只更新验收与交接文档；未构建 APK、未 Push、未上传机主健康数据、未清除真实用户记录。内部稳定版仍不签署：同账号恢复缺陷未修复；真实 AI 闭环不再作为待执行阻断。

---

<a id="report-qingshi-0-4-1-release-integration"></a>
## 轻食记 0.4.1 发布集成验收

2026-11-26（Asia/Shanghai）。当前 [最终候选](#2026-11-26-最终发布候选)为 `47b9f5a` 的 vc55 和对应 OCI。以下先保留早期 vc52、vc53 及逐项审核记录。

### Android 候选 APK

- 历史 [qingshiji-0.4.1-vc53-hosted-internal.apk](../../health-ai-app/artifacts/qingshiji-0.4.1-vc53-hosted-internal.apk)，35,910,124 字节，SHA-256 `76348c5ab65744471f97b10ace228560bbba2e00a9ea0a7139e4a0eb1deeff77`。从干净的 `ac48720` 执行一次 `eas build --local --platform android --profile hosted-internal`，包名 `com.aihealth.mvp`，仅 `arm64-v8a`，`verify:apk`、`apksigner` v2、`aapt2` 及 ZIP 检查通过。原证书 SHA-256 与 vc52 相同。覆盖安装与真机证据见 [设备记录](#report-qingshi-0-4-1-device-acceptance)。
- 历史构建 vc52 如下。

- `qingshiji-0.4.1-vc52-hosted-internal.apk`（原链接失效：`../../health-ai-app/artifacts/qingshiji-0.4.1-vc52-hosted-internal.apk`），35,908,960 bytes。SHA-256 为 `f2142e7def1fa4de3ecb5beaeb2d9e851e4783e4c39a9202fb0d527fc18c4dac`。
- EAS `hosted-internal --local` 在本机完成 `assembleRelease`，沿用 Expo 保存的发行签名。`apksigner` 验证 APK Signature Scheme v2 有效，单签名证书 SHA-256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`，与 0.4.0 / 51 一致。[本地构建日志](../../health-ai-app/artifacts/qingshiji-0.4.1-vc52-build.log)
- `verify:apk`、`aapt2` 和 ZIP 完整性通过。确认版本为 `0.4.1 / 52`，包名 `com.aihealth.mvp`，仅 `arm64-v8a`，内嵌 `hosted-internal` 及上述提交号，`allowBackup=false`，无 `sharedUserId`。

### PostgreSQL 与同账号恢复

- 隔离 PostgreSQL 17.4 全量后端 430 通过。`0013 → 0014`、重复升级、降级重升及两个迁移点的备份恢复通过。注销专项中，2,000 条终态历史清理耗时 42.156 ms，未申请全局 `ai_control` 锁，另一账号 40 个 Mock AI 任务全部成功。新增索引均命中，发送额度实际执行 2 条 SQL。20/50 条新 Push 分别执行 147/357 条 SQL，两种重放均为 6 条。8 账号并发同步完成 400 条实体。[PostgreSQL 详细实测](#report-qingshi-0-4-1-postgresql)
- `f4c5ea1` 的客户端定向回归 29 项通过。补充联通验收用两套设备会话、空白 Node/SQLite 客户端和独立 PostgreSQL `0014`，通过真实本地 HTTPS 恢复同一合成账号。Bootstrap 分页 `50/3`，增量 Pull 分页 `50/2`。两次在后页响应到达后模拟丢失，持久化游标分别停在 `0` 和 `53`。重试后 53 条营养计划、1 条历史餐食及 49 条体重记录全部对齐，游标最终为 `105`。验证了父子引用、历史版本和二次同步幂等性，恢复端零回写。桌面 SQLite 实测 `FULL`、`secure_delete=ON`、`foreign_keys=ON`，外键检查零违规。[联通实测证据](evidence/qingshi-041-postgresql/same-account-recovery.json)

### 真机与香港生产准备

- Redmi K60 已完成 vc52 和 vc53 原签名覆盖安装。每个发行包、独立照片测试及待补测指标均按 [设备记录](#report-qingshi-0-4-1-device-acceptance) 的证据范围记录。
- 香港 `linux/amd64` OCI 候选已归档，隔离导入验证了运行 UID `10001` 和 Alembic 单头 `0014`。已校验升级及 0.4.0 应用回滚的 Compose 配置。生产批准镜像引用、现场备份及隔离恢复、正式迁移留待获批窗口。此次无香港生产部署、生产数据库迁移、真实 AI 调用、机主健康数据上传或删除、历史 ¥2.20 `unknown` 改动及 Push。[香港候选、备份与回滚手册](../../backend/ops/hk/RELEASE_0.4.1.md)

### 2026-11-26 候选逐项核对

核对依据为仓库根目录《全量代码性能审查_2026-11-25》§E 的批次。开始时本地 master 为 `00f8cd4`，相对本地 origin/master（`9c3cd52`）领先 16 个提交。九个性能提交、`f4c5ea1`、会话 `4f2bd70` 和首页 `00f8cd4` 均在祖先链中。`6edd09e` 仅记录真机验收。检索工作区及 Git 跟踪文件未找到项目 AGENTS.md。保留原审查及工作区既存修改。

下表的客户端旧实现均已进入 vc52；本轮客户端增量为 `ac48720`。服务端结论限候选源码、Mock 与隔离库。香港仍按上次部署记录运行 0.4.0 / 0013。真机仅以既有专用账号访问托管 HTTPS，未登录生产管理面。PG 数据、计划及并发命令见[隔离验收](#report-qingshi-0-4-1-postgresql)，手机样本见[设备记录](#report-qingshi-0-4-1-device-acceptance)。

| 原项 | 原优先级／批次 | 核对结论及实现 | 测试、适用范围及剩余动作 |
|---|---|---|---|
| 1 注销锁 | P0／1 | 已核实。70c9dff，queue.py 分离终态历史清理与在途任务取消。 | 隔离 PG 2,000 墓碑清理 5 SQL、0 次全局锁，另一账号 40/40 完成，账务不变；生产随窗口。 |
| 2 客户端同步 | P1／2 | 已核实。562ca70 的 serializeDirtyRows 按实体分块、条件写回；cloudSync.ts 合并读取。f4c5ea1 处理跨页父子依赖。 | repository/engine 定向回归；桌面 HTTPS 中断重试、最终游标 105、零回声 Push。vc52 跨页恢复有界面证据，手机事务等待待采。 |
| 3 首次清单 | P1／2 | 部分解决。562ca70 的 getSyncState 显式列仅返回存在标志；prepareInitialManifest 在同一事务用 SQLite JSON 聚合冻结副本。完整清单只在显式 verifyInitialManifest 校验时读取，该函数当前由仓库测试调用。 | repository 测试核对重开可校验、批间编辑导致比对失败、冻结正文不变。消除了常规状态读取携带 JSON 过桥，首次持久化仍有完整副本，冻结事务也仍随数据量增长。本轮保留该语义；进一步缩减需验证旧状态、中断及编辑等价性。 |
| 4 建快照 | P1／3 | 已核实。2e300fc，health_sync.bootstrap 在同一用户锁事务中写 header（generation/cursor）和 INSERT SELECT 明细，只取用户、实体类型/ID、revision，按类型/ID 的 row_number 减一生成 position。 | test_snapshot_bulk_insert_excludes_payload_and_bootstrap_joins_versions 捕获一次无 payload 的集合插入；不可变版本、跨账号及 reset 用例通过。建快照仍是全量元数据，只有返回页按 limit 解密。 |
| 5 分页／批次重放 | P1／3 | 已核实。2e300fc 的 bootstrap JOIN 固定版本；batch_results 按用户及三元组一次查版本，依 position 重组。 | test_sync 单独捕获分页 JOIN 一次、重放版本读取一次；PG 6/6/6/2 分页、20／50 重放均 6 SQL，响应相等且游标不变。 |
| 6 建单频率 | P1／4 | 已核实。901b1a9，0014 的 ix_ai_requests_user_created ON ai_requests(user_id, created_at)。 | PG 40,000 历史，Index Only Scan，0.010 ms；生产尚待迁移。 |
| 7 食谱请求 | P1／6 | 已核实。f6be957，useRecipeResource 清理时 abort，remoteCatalog 将信号传到底层 fetch 并检查迟到的结果；搜索延迟 250 ms、保留缓存。 | remote-recipe-library 与 recipes UI 覆盖实际信号、快速搜索和缓存路径。vc52 手机仅验证本地搜索及封面，未直接量手机网络取消时延。 |
| 8 上传摘要 | P1／5 | 已核实。9d082df，imagePrep 对最终 saved.uri 调 File.digest，发送同次保存所得 Base64 与摘要。 | JS 照片用例和独立原生 6 次同字节比对通过；EXIF/GPS 专项通过。vc53 离线相册到本地落盘已验；JS→Expo File.digest 与实际上传校验待隔离 Mock 端到端。 |
| 9 照片锁 | P1／5 | 已核实。0f8336d，PhotoTempStore 在全局状态锁外写入，保留逐文件互斥、.part、发布/释放时校验和崩溃恢复。 | 独立设备专项 23 项、三个强杀窗口 3/3。vc53 合成相册图重启后仍有缩略图和待处理餐食；发行包相机与上传准备仍待隔离实测。 |
| 10 AI 完成锁 | P2／7 | 暂缓。queue.py 完成路径仍可在 control 锁内解析和加密。 | 原报告源码观察；没有该临界区的新显著等待样本。仅在实测竞争时重评。 |
| 11 记录刷新 | P2／6 条件项 | 已核实。ab35cc7，RecordsDataController.refreshData 返回同日在途 work，dirty 通知在读取后合并补跑。日期、generation 和 dispose 守卫控制发布；useJobQueue 已有 started 200 ms 合批、500 ms 上限及终态刷新。 | records-data-lifecycle 覆盖 Promise 复用、补跑、快速切日、离页和卸载。保留现状。 |
| 12 详情主图 | P2／7 | 暂缓。MealResultScreen 多图挂载。 | 原报告存在分歧；仅在多图真机内存或挂载显著异常时重评。 |
| 13 记录虚拟化 | P2／7 | 暂缓。RecordsScreen 按日展示。 | 缺大量同日餐食的真机瓶颈证据；保持滚动和日期行为。 |
| 14 首页心跳 | P2／7 | 暂缓。useAppLifecycle／homeSnapshot 的 30 秒查询仍在。 | 原报告查询路径；00f8cd4 只改首页目标提示。须有空闲查询成本样本才重评。 |
| 15 认证锁 | P2／7 | 暂缓。auth.py 中 Argon2 的锁范围沿用原实现。 | 原报告锁范围分歧；4f2bd70 只改客户端会话。待同账号认证竞争证据。 |
| 16 认证清理 | P2／4 | 已核实。901b1a9，0014 的 ix_auth_challenges_expires_id ON auth_challenges(expires,id)、ix_auth_sessions_refresh_expires_id ON auth_sessions(refresh_expires,id)、ix_auth_rate_limits_window_key ON auth_rate_limits(window,key)。 | PG 三表各 20,000 行，实际 ORDER BY/LIMIT 100 的 DELETE 子查询分别命中相应索引，0.289／0.279／1.236 ms 后回滚；生产待窗口。 |

| 补充项 | 原优先级／批次 | 核对结论及实现 | 测试、适用范围及剩余动作 |
|---|---|---|---|
| S01 新 Push | P1／3 | 已核实。2e300fc 批量预取本用户 operation、reset ID 和非零 base revision，写入批内新版本后更新映射。实体当前行仍逐条锁定／读取。重复 operation ID 在请求模型拒绝。 | 同口径 SQLite 完整 HTTP 新建 20／50 条，186→148、456→358。重复 ID 422、重复实体连续 revision 1/2、内容不同 409、reset ID 冲突 409、重放、账号隔离回归。PG 服务层独立样本 147／357（含事务控制 149／359），8 账号 400/400；不与 HTTP 数混比。 |
| S02 上传容量 | P1／5 | 部分验证。2f6e4ac 在 POST /v1/ai/recognitions 进入下游 ASGI、读取正文及解码之前获取进程内槽，默认 4，满时 429，finally 释放；请求体逐块计数、7 MiB 上限，6 MiB Base64 和 JPEG 尺寸检查保留。 | test_api 验证被拒请求不读正文。桌面 TestClient 合成 640/1280 平涂、1280 噪声均 202；6 MiB Base64 边界 202，多 4 字符及畸形图 422。12 并发约 1.30 MB JPEG，4×202、8×429，P95 62.54 ms，同进程峰值 RSS 174,358,528 B（含客户端、生成器和服务，未启动 Worker）。主机无 Docker CLI；香港等配容器、代理缓冲、API/Worker 分开 RSS/CPU、旧版合法照片全集仍待验证。 |
| S03 发送额度 | P1／4 | 已核实。901b1a9，available 保留个人与共享剩余之和、本人同类 pending 限定，已消费排除和非合成预留改相关 EXISTS；请求关联键为非空主键。硬扣减仍为发送前条件 UPDATE。 | 本轮旧新函数在双账号、共享／专用额度和新增 pending 五个状态逐一相等。隔离 PG 目标 2 万／全库 4 万历史、18,800 消费，2 SQL，2,700−1,000=1,700；计划 0.003／5.675 ms。既有 PG 末名额及多 worker 用例通过。缺生产分布与增长曲线，未改历史 unknown。 |
| S04 状态 GET | P2／4 | 已核实。901b1a9，account 路径 queue.access 按用户和请求 ID LEFT JOIN AIResult，未命中不再单查；鉴权每次执行。保留 legacy、空结果、过期 410、错误、ACK 和 TTL 清理。 | ac48720 将 test_status_joins_optional_result 提升到完整 HTTP GET。queued 与 succeeded 各 2 条（含鉴权）；未登录 401、其他账号 404。过期、ACK、错误与清理另有 queue 回归。SQLite 同脚本旧 3、新 2。 |
| S05 Keystore | P2／6 条件项 | 已核实的 hosted-internal 路径不适用。composition.ts 用 gateway.identity 替代 verifiedInstance，jobRunner 在 loadVerified 前转入 gateway。 | 托管账户/managed-ai-access 回归；旧 BYOK 及其他构建不在此结论内。无明文缓存。 |
| S06 食谱包体 | P2／6 先验包 | 指定 vc51 场景不成立。Metro 托管替换和 vc51 APK ZIP 已核对。 | 本次将 321 张源 WebP 的 SHA-256 与 vc51 中全部 25 个 WebP 比对，0 个相同。保留该包结论；不外推其他包或所有模式，不重编码。 |
| S07 状态与计划 | P2／2 | 部分既有、本轮补齐。562ca70 已将 dashboardRepository 的完整营养计划改为五列，云同步仍读完整快照。ac48720 的 getStatus 通过已有 (state,updated_at) 索引分别计 pending 和 isolated，对外合计，保留 isolated 错误态。 | SQLite 两个覆盖索引 SEARCH；空表旧 NULL→对外 0、新 COUNT 0；20,000 条（19,800/200）同值，60 轮均值 0.643→0.211 ms。两段各含 8 KiB 合成内容的计划，查询行 JSON 表示 15 列 16,684 B→5 列 85 B；此为桥接结果大小代理。 |
| S08 局部渲染 | P2／6 | 部分既有、本轮补齐。f6be957 已缓存本地过滤、MoonlightProvider value、minSelectableDate；依赖包含 query/category、字体与 reduceMotion、记录日期及 deps。ac48720 抽取 memo RecipeCard、稳定 RecipeStack.open，hidden 按卡传布尔值，保留尺寸、字体缩放、目录和点击定位。 | Jest 实际渲染两张卡，父层重绘时封面计算 0 次，切换隐藏项只计算 1 张；搜索／分类／日期和转场回归通过。无真机 React Profiler 提交耗时样本。 |
| S09 首页签名／详情 | 观察／7 | 暂缓。useLocalSnapshot 全量语义签名，MealRoute/MealResultScreen 保持。 | 原报告源码观察；有 JS 帧或 Profiler 证据时重评。 |
| S10 数字动画 | 观察／7 | 暂缓。Texture 数字逐帧更新。 | 尚无 JS 帧样本；保留终值、无障碍及 reduceMotion。 |
| S11 历史迁移 | 观察／7 | 暂缓。migrations.ts 历史启动回填。 | 已升级路径无新证据；旧库启动专项有显著成本才重评。 |
| S12 SQLite 缓存／JSON | 观察／7 | 暂缓。jobFilters、sqlFragments、migrations 保持。 | 原报告合成 0.23→0.10 ms，未在手机证明收益；不新增迁移或扩大缓存。 |
| S13 食谱提示词 | 观察／7 | 暂缓。recipeRequest 及服务端目录保持。 | 无本轮真实 token/缓存命中证据；需质量及成本对照再评估。 |
| S14 队列领取 | 观察／7 | 暂缓。queue.claim、worker 保留锁内复核、epoch/fence 和派发前校验。 | 已有 PG 队列吞吐样本；无新空闲／领取瓶颈证据。 |
| S15 健康检查／墓碑 | 观察／7 | 暂缓。main.py readiness 与 AIRequest 长期幂等保留。 | 现有 HTTP 基准 /health/ready 3 SQL；重评需留存与重放契约。 |
| S16 SQLite 保障 | 不采纳／暂缓，7 | 降低持久性或隐私清除不采纳；新增连接架构暂缓。 | 桌面 SQLite 联通实测 FULL、secure_delete=ON、foreign_keys=ON。维持现有事务保障。 |
| S17 锁替换／卫生 | 不采纳／暂缓，7 | 单边 advisory lock 不采纳；大型文件拆分和一般卫生重构暂缓。 | health_sync 保留与写入、注销兼容的用户锁和顺序；PG 并发 8 账号证据见上。仅在具体瓶颈出现后重评。 |

#### 本轮命令与证据口径

2026-11-26，macOS arm64，Node 24.22.1、Python 3.12，本地 SQLite/TestClient、Mock/FakeProvider。以下测试对应 ac48720 的候选业务代码；定向轮次与完整门禁有重叠，各自计数。

| 范围 | 命令／输入 | 结果 |
|---|---|---|
| 客户端定向 | health-ai-app 下 `node --test __tests__/{cloud-sync-engine,cloud-sync-repository,records-data-lifecycle,remote-recipe-library,accounts,dashboard-meal}.test.ts` | 69 通过。 |
| UI 定向 | `npm run test:ui -- --watchman=false --runTestsByPath __tests__/ui/{home-date,recipes}.test.tsx` | 2 套／25 通过。含 28 天提示关闭、档案未知与确实更新、食谱卡片。 |
| 客户端门禁 | `npm run verify` | typecheck、lint、架构、密钥扫描、生产 Bundle 通过；Node 940 通过／2 跳过；Jest 42 套／419 通过。 |
| 后端定向 | backend 下 `.venv/bin/python -m pytest -q tests/test_queue.py tests/test_sync.py -k 'status_joins or success_budget or expiry or fake_faults or batch or snapshot or reset or two_account'` | 18 通过／1 跳过／43 未选择。 |
| 后端门禁 | `.venv/bin/ruff check .`、`PROVIDER=mock ALLOW_REAL_AI=false .venv/bin/python -m pytest -q` | Ruff 通过；401 通过／29 跳过。服务端业务源码相对 98dbf8c 无改动，隔离 PG 17.4 的 430 通过、备份恢复及迁移记录继续适用。 |
| 补充实测 | `backend/.venv/bin/python docs/performance/2026-11-25-bench/api_count.py`，同脚本同 SQLite HTTP 口径；合成上传沿用相邻 payload.py 的 TestClient 设置。临时 pytest 对照 901b1a9 父提交的 available 与当前函数，并测 reset ID 复用。 | Push、GET、容量与查询计划见对应行；补充 pytest 2 通过。 |
| 历史轮次 | 98dbf8c 的 Node 939／2 跳过、Jest 417、PG 430；独立照片专项、4f2bd70 会话定向 23，以及交接提及的 124 项定向 | 各自属于原有范围。此次工作树未找到能将 124 项精确绑定到命令的运行日志，未计入本轮任何通过数。 |

### 2026-11-26 正式发布前复核

现有 Android 验收仍以 `ac48720` 的原签名 vc53 为准。本轮复核读取了 `98dbf8c..ac48720` 的实际后端差异，只有发布手册及测试断言变化，运行代码、镜像输入及迁移文件一致，沿用既有 430 项 PostgreSQL 和备份恢复证据。随后并行开发的 `c5415f1` 改动了客户端和后端。复验时 master 已继续到 `96b183a`，此后的两个设置变更仅涉及客户端，须在冻结新的构建提交后验收。

#### 正确性与 PostgreSQL

在干净的 `ac48720` 后端，用合成账号复现创建确认丢失时的删除失败。服务端已有餐食，设备发出 `base_revision=0` 的显式删除，响应为 conflict，其他设备仍能恢复这条餐食。相同用例的已知 base 通过。修复已在 `c5415f1`，允许当前账号与 generation 内的显式删除写入空正文墓碑，保留 operation ID 重放和之后的旧编辑拒绝。该提交的后端运行差异集中于 `backend/app/health_sync.py`，数据库迁移链未变。

- `c5415f1` 隔离 PostgreSQL 17.4（UTF-8，macOS arm64，Mock），`QINGSHI_AUTH_TEST_DATABASE=postgresql+psycopg://… python -m pytest -q tests/test_sync.py tests/test_queue.py`，**64 通过**。初次临时库默认 SQL_ASCII 导致 SQLAlchemy 握手失败，改 UTF-8 后运行通过。定向覆盖删除、旧编辑拒绝、重放、reset、用户隔离及队列。客户端同一功能基线的 `node --test __tests__/{cloud-sync-engine,cloud-sync-repository,clear-data}.test.ts` 38 通过。Jest `{cloud-sync-settings,clear-data,me-settings,home-date}` 四套、19 通过。以上与既有全量分别计数。
- 独立 PostgreSQL 17.4 迁到 `0014` 后，以 `9c3cd52` 的 0.4.0 源码做 Mock/TestClient 冒烟，`/health/live`、`/health/ready` 为 200，未鉴权 `/v1/me` 为 401，四个新增索引保留且迁移号仍为 `0014`。复核范围为应用兼容性和此前 Compose 配置，生产回滚未执行。

#### 剩余性能

- 首次同步可控对照。干净源码 vc51 `7e3c1ab` 与 vc53 `ac48720`，Node 24.22.1、真实 Node SQLite、同一本机 Caddy HTTPS 与 `ac48720` Mock API。每版 5 个全新合成账号，各有 59 条体重记录。由本地授权开始计时至首轮 `runNow` 结束，首次上传中位数 **36.83 / 35.08 ms**，全新恢复环境中位数 **10.01 / 9.78 ms**。恢复为 50/9 页、零回写，直接读各自 SQLite 游标为 59，等于 HTTP 服务端 59。首轮每次 13 个写事务，在事务进入 JS 串行队列至执行 BEGIN 之前计时，单轮 P95 的范围分别为 **0.0005–0.0030 / 0.0006–0.0034 ms**。该轻负载没有额外并发写入，数字仅适用于桌面仪器环境。临时探针为 `/private/tmp/qsfinal-sync/bench.ts`，配合 `QSFINAL_SYNC=1 … python /private/tmp/qsfinal-caddy/S02.py`。
- S02 使用 `c5415f1`、Caddy 2.11.9、Uvicorn 默认单进程、独立 PostgreSQL 17.4 合成库（由 ORM 创建测试表）和 Mock Worker。Caddy 保留香港的 h1/h2 和 `reverse_proxy` 默认缓冲策略，改回环地址及内部 TLS，测试用 HTTP/1.1。四个只发 64 KiB 正文的请求占满槽后，其余 8 个只发 512 B 即全部收到 429（51.4–53.1 ms），补全前四个请求后全部 202。基线 JPEG、渐进 JPEG 和 1.30 MB 高噪声 JPEG 均获 202，错误摘要获 422，独立 Worker 成功处理 7 个。API RSS 126,960→146,336 KiB，Caddy 46,640→48,688 KiB，Worker 峰值 146,784,256 B。脚本为 `/private/tmp/qsfinal-caddy/S02.py`。环境为 macOS，无香港 Linux cgroup 和公网慢网，RSS 只用于本机验收。没有向香港发并发或容量请求。
- K60 记录了授权到首次观察到恢复目标的 7,843 ms（第 3 次 ADB UI 读取，含 UI 轮询开销）。vc53 发行包不可 `run-as`，未读取手机内部游标或 JS 帧时长。本轮使用桌面 SQLite 事务等待样本，Android 绘制帧继续按原口径记录。未降级机主设备。

#### 香港只读结论与放行状态

候选归档 `d3458d2447a9d8bcdb4e759041a523343485a55b5dd027936c7d19abce6280b0` 校验通过，候选 manifest `sha256:c19d2361016728c69097610e176065a7f8fd6145899ee541a65f613bf811e2cc` 的 revision 为 `98dbf8c`，旧版回滚 `sha256:a8339fa0d19713b1aa7d00a6d9c8617bc205cfcf1ba05d6414bbce03fd45a546` 为 `9c3cd52`，两者均可在香港 daemon 解析。由于后端已增加删除修复，旧候选 OCI 缺少该修复，不能作为最终升级镜像。

生产 PostgreSQL 17.4 只读事务确认 `0013`、两条原索引存在、四条新增索引缺席，派发关闭且 dispatching 为 0。API 健康、Worker 和单实例 account-maintenance 运行，均为现有 0.4.0 镜像和 Mock，`ALLOW_REAL_AI=false`。健康密钥为可读的独立 32 字节普通文件，0600，只读且仅 API 挂载。维护服务无内容密钥挂载。公网 readiness 200。实际 `qingshi-caddy.service` 已启用且运行，生效 Caddyfile 哈希与仓库一致。日志有成功续期，可信 Let's Encrypt IP 证书有效至 **2026-12-02 00:30:17（Asia/Shanghai）**。

发布准备未放行。须核定包含删除修复的新版候选 OCI、签名客户端及跨设备删除端到端结果，并完成机主会话的授权复核。工作窗口仍须核对密钥离线副本，停写后取得当次 `0013` 最终备份并完成隔离恢复，再进行唯一一次生产升级。此次未 Push，未停写、部署、迁移、开启真实派发或修改历史 unknown。[升级及回滚手册](../../backend/ops/hk/RELEASE_0.4.1.md)

### 2026-11-26 最终发布候选

冻结源码为 `47b9f5a54e3d23b84b0bec332e55e905c4a746d6`。包含 `4f2bd70` 会话修复、`c5415f1` 删除修复、`05ec175` 旧服务兼容修复，以及 `57524c0` 至 `0c00d2c` 的设置页更新。vc54 源码冻结后，设置页又进入三笔提交，最终候选顺延到 vc55。`503e45f` 将清缓存反馈改为页内提示，完整门禁恢复通过。两包的同步与认证核心源码一致。

`2e482db` 的「我的」页与档案摘要改版晚于 vc55 源码冻结，保留在开发分支的后续改动中。

#### 删除一致性与协议切换

使用本机 PostgreSQL 17.4 UTF-8 的空合成库迁至 `0014`。两个回环 HTTPS Mock API 共用该隔离库与合成密钥，后端分别运行最终候选代码和生产 0.4.0 源码 `9c3cd52`。客户端使用真实同步控制器、账号传输与本地 SQLite，注入仅发生在测试包装层，由服务器返回后延迟或丢弃响应。使用 `NODE_EXTRA_CA_CERTS=<回环证书> node --no-warnings /private/tmp/qs041-link/link.ts` 及 `link-cutover.ts`。

| 客户端 / 后端组合 | 创建已提交后撤销的证据 |
|---|---|
| vc55 同源码 / 新后端 | 创建响应阻塞期间本地删除，创建和删除确认都可丢失。重启同步控制器并重新登录后用同一 operation ID 重试，删除从 `accepted` 收敛到 `duplicate`，只追加一次墓碑。补测迟到创建确认实际返回后的删除，以 revision 1 提交成功。 |
| vc51（`7e3c1ab`）、vc53（`ac48720`）/ 新后端 | 两版旧客户端均可提交无已知版本的墓碑。两次确认丢失及重复提交均通过。 |
| vc55 同源码 / 0.4.0（`9c3cd52`） | 旧服务直接返回 `conflict`，或丢失冲突响应后返回 `duplicate`。客户端保留墓碑，在同一 SQLite 事务记录确认版本、更新待同步操作 ID，下一次用 revision 1 成功删除。 |
| 同库切换 API | 创建后由旧服务切向新服务通过。反向切回 0.4.0 并保留 `0014`，在冲突响应丢失后继续完成删除。 |

八个删除场景均验证历史变更为创建 revision 1 和删除 revision 2，各端最终游标与隔离服务端均为 2，outbox 为空。旧快照在游标 1 固定，续传后增量收敛到墓碑。已见过墓碑的设备回放旧页、同账号重新登录和全新恢复均保持删除。旧编辑与新 ID 重放不能复活，原 batch/operation 回放幂等，改同一 ID 的请求被拒。跨账号不可读，reset 后旧 generation 请求被拒，SQLite 外键检查通过，FULL 和 secure_delete 有效。新设备未拉到增量前仅有历史快照的视图，发行包的内部游标仍无直读样本。旧客户端与旧服务原有缺陷继续受其版本约束。

#### 发布门禁

- 客户端 `npm run verify` 在最终源码通过，TypeScript、ESLint、架构、密钥扫描、生产 Bundle 全通过。Node 944 通过／2 跳过，Jest 42 套件、419 用例通过。同一提交另有定向 Node 51 和 Jest 27 通过，两轮计数独立。
- 后端使用 `QINGSHI_AUTH_TEST_DATABASE=<回环 PostgreSQL UTF-8 测试库> PROVIDER=mock ALLOW_REAL_AI=false python -m pytest -q`，432 通过。运行时后端与最终提交逐文件一致，无需因设置页及版本号重复执行。此前迁移、备份恢复、照片、首次同步桌面对照和 S02 数据保留各自环境口径。
- 本地最终 OCI、正式引用和窗口内备份条件见[香港升级手册](../../backend/ops/hk/RELEASE_0.4.1.md)。发布仍待机主账号安全重新登录验收及目标环境精确镜像导入冒烟。香港生产仍为 0.4.0 / `0013`，未停写、部署、迁移或 Push。真实付费 AI 请求为 0，历史 ¥2.20 unknown 保持原样。

---

<a id="report-qingshi-0-4-1-postgresql"></a>
## 轻食记 0.4.1 PostgreSQL 与同步验收

日期：2026-11-25（Asia/Shanghai）。最终代码基线：`98dbf8c2365bb8eb60dd1933d648f1f5b36cb8d5`；性能开发基线为 `ab35cc7`，云恢复修复为 `f4c5ea1`。

### 结论与边界

隔离 PostgreSQL 17.4 全量后端最终 **430 passed、0 failed、0 skipped**，`0013/0014` 实际迁移、重复升级、降级重升、custom-format 备份恢复、索引执行计划、注销并发、发送额度及云同步专项均通过。

本机临时实例仅监听 `127.0.0.1:5432`，使用独立数据库和随机 schema；`PROVIDER=mock`、`ALLOW_REAL_AI=false`，没有真实 AI、生产写入、机主数据或历史 ¥2.20 `unknown` 修改。PostgreSQL 官方 17.4 源码 SHA-256 为 `c4605b73fea11963406699f949b966e5d173a7ee0ccaef8938dec0ca8a995fe7`。所有性能数字只代表本机合成数据，不是生产预估值或真机结果。

### 1. 全量后端与测试修正

最终运行：`430 passed, 6 warnings in 55.07s`。原始 JUnit SHA-256 为 `f6cec22d1e3640497b957f988b2f1be1f1cfe54a58baaf0f46f82eb721bde036`；仓库只保留套件计数摘要，完整 XML 留在 `/private/tmp/qingshi-release-041/evidence/postgres-full-final.xml`。

首轮为 428 passed、2 failed。失败来自 `2f6e4ac` 新增识别入口默认 4 并发上限：两个旧用例仍以 20 个同时进行的 HTTP 请求要求全部 202，实际返回预期的 429 `rate_limited`。仅将两组测试改为默认 4 个工作线程，仍各执行 20 次建单/重放并保留全部账务、幂等及状态断言；应用代码和生产上限未改。两个定向用例随后通过，完整套件重跑全部通过。首轮日志和最终日志均保留。

### 2. `0013/0014` 迁移及备份恢复

独立 schema：`migration_dc62534c3cc24f38aea432e13dded75e`。

| 顺序 | 操作 | 本机合成环境耗时 ms |
| --- | --- | ---: |
| 1 | 建到 `0013` 并写入合成账号、AI、认证和健康同步行 | 115.167 |
| 2 | `0013 → 0014` | 9.250 |
| 3 | 重复 `upgrade 0014` | 5.263 |
| 4 | `0014 → 0013` | 5.877 |
| 5 | 再升 `0014` | 6.332 |
| 6 | 恢复 `0013` 备份后再升 `0014` | 7.120 |

- 每一步业务行均未改变：33 张业务表规范化摘要均为 `59d7b3b485b06ce074d7a89f5b8f60a85c19afad61992d4e1ad727fdac31c66e`。
- 103 项约束的名称、类型、表/键、验证及外键动作摘要一致。恢复后 PostgreSQL 可能对 CHECK 数组采用不同但等价的文本反解析，因此没有以文本形式差异误判约束变化。
- 六个 `0013/0014` 索引定义、列、谓词及 valid/ready/live 均正确；降级仅移除 `0014` 四个索引。
- `0013` custom dump：96,782 bytes，SHA-256 `34121cf07166a26f4593664de71085c5442a5977a13d6cf1a077a1fe2e6bab98`。
- `0014` custom dump：98,522 bytes，SHA-256 `243e1e7fb860d598ba947a9ff0a2dc095939b4f3d7d1ebf7e98a026c9019ec0e`。
- 两份 dump 均通过 `pg_restore --list`、`--single-transaction --exit-on-error` 另库恢复；恢复后数据/约束摘要一致。`0013` 恢复库再升级也通过。dump 仅含合成数据，保留在受限临时目录，不提交仓库。

这些耗时只证明小规模语义与事务行为，不用于估计香港生产停写时间。普通 `CREATE INDEX`/`DROP INDEX` 仍需停写、锁超时和现场备份。

### 3. 注销与其他账号 AI 队列并发

场景：账号 A 有 2,000 条终态历史及已成功结算的账务；账号 B 同时执行 40 个识别任务，全程 FakeProvider。

| 指标 | 实测 |
| --- | ---: |
| A 终态内容清理 | 42.156 ms，5 SQL，**0 次全局 `ai_control` 锁** |
| B 控制锁 SQL 耗时 P50 / P95（含等待和数据库往返） | 0.284 / 0.411 ms |
| B `run_one` P50 / P95 | 5.244 / 7.370 ms |
| 清理窗口内完成的 B 任务 | 5 |
| B 完成吞吐 | 175.781 tasks/s，40/40 succeeded |
| 数据与账务 | A 的 payload/result/legacy result 均为 0，保留 2,000 墓碑；预算、reservation、账本不变 |

清理后的 `ai_requests.result` 是 ORM 读取为 `None` 的 JSON `null`；验收按 ORM 值核对，不把 PostgreSQL `IS NOT NULL` 的 JSON 空值误作敏感正文。独立队列基准的 20 用户、80 任务吞吐为单 Worker 33.72 tasks/s、双 Worker 41.35 tasks/s；不与上述不同口径场景混比。

### 4. `EXPLAIN ANALYZE` 与发送额度

合成规模：目标账号 20,000 条 AI 历史、全库 40,000 条 AI 历史；三类认证表各 20,000 行。`enable_seqscan/indexscan/bitmapscan` 全部保持 `on`，没有通过关闭顺序扫描伪造索引命中。

| 实际查询 | 命中索引 | 执行 ms | 结果 |
| --- | --- | ---: | --- |
| 最近一分钟 AI 建单计数 | `ix_ai_requests_user_created`，Index Only Scan | 0.010 | 120 |
| held + price reservation | `ix_ai_reservations_state_price`，Bitmap Index Scan | 0.054 | 1,000 |
| 到期注销选择 | `ix_users_deleting_overdue` | 0.040 | LIMIT 100 |
| challenges 过期 DELETE 子查询 | `ix_auth_challenges_expires_id` | 0.289 | 删除 100 后回滚 |
| sessions 过期 DELETE 子查询 | `ix_auth_sessions_refresh_expires_id` | 0.279 | 删除 100 后回滚 |
| rate limits 过期 DELETE 子查询 | `ix_auth_rate_limits_window_key` | 1.236 | 删除 100 后回滚 |

认证 DELETE 使用代码中的 `key IN (SELECT ... ORDER BY ... LIMIT 100)` 形态，执行后回滚，三表最终仍各 20,000 行。完整节点、Shared Hit/Read 和其他 Buffers 见 JSON。

`send_limits.available` 实际捕获 2 条 SQL：用户及全局剩余 2,700，真实且未消费 pending 为 1,000，返回及独立计算均为 **1,700**。调用 7.296 ms；两条计划执行分别为 0.003 ms、5.675 ms。没有执行真实发送或额度消费。

### 5. 云同步 SQL、事务、分页和并发

SQL 数不含事务控制；括号内为加一次 BEGIN 和一次 COMMIT 的完整口径。

| 操作 | SQL（含事务控制） | 事务 ms | 调用 ms |
| --- | ---: | ---: | ---: |
| 新 Push 20 | 147（149） | 22.735 | 22.925 |
| 重放 20 | 6（8） | 4.026 | 4.248 |
| 新 Push 50 | 357（359） | 82.333 | 82.703 |
| 重放 50 | 6（8） | 1.949 | 2.136 |

两次重放响应与首次完全一致，records、versions 和 cursor 均未增加。批量预取消除了按 operation 重复读取；每行版本、变更和结果写入仍按现有账务/历史语义保留，不强行追求此前预估 SQL 数或时延。

- Bootstrap limit 6：`6/6/6/2`，共 20 个唯一实体，snapshot cursor 21；跨账号使用 snapshot 返回 404。
- Pull limit 5：`5/5/5/5/1`，cursor 精确连续为 1–21；营养计划当前记录和历史版本的 `confirmed_order` 一致。
- 8 账号并发，每账号 5 轮、每轮 Push 10 条并 Pull：400/400 accepted/pulled，40 Push + 40 Pull，总耗时 0.3655 s。Push P95 75.689 ms，Pull P95 10.499 ms；每账号 records/versions/changes 均 50，revision 全为 1、最终 cursor 均 50。跨账号复用相同逻辑实体、operation 和 batch ID 仍保持隔离。

### 6. `f4c5ea1` 同账号云恢复

客户端定向 Node/SQLite 测试 **29/29 通过**，覆盖：

- 三代营养计划逆序及重复拉取按依赖应用，缺父记录整批回滚；
- 父计划删除等待子计划解除引用；
- bootstrap 子计划先出现、父计划跨页后出现，第二次请求中断时不提交 offset/cursor，重取后完整恢复且重复记录幂等；
- 增量 pull 后续页才出现父计划时才提交缓冲记录和 cursor；
- bootstrap/pull 最终缺父记录均不推进游标或实体版本；
- 批量预取 SQL、历史记录、跨账号切换及不调用 AI 的边界。

完整客户端门禁也通过：Node 939 passed / 2 skipped，Jest 42 套件 / 417 用例通过，typecheck、lint、架构、秘密扫描和生产 Bundle 审计通过。上述客户端定向用例使用真实 SQLite 与模拟 HTTP。

另用两个设备会话、真实本地 HTTPS、迁移到 `0014` 的独立 PostgreSQL 和空白 Node/SQLite 数据库联通验证同一合成账号恢复。父计划晚于子计划跨页到达，Bootstrap 和增量 Pull 第二页响应各模拟丢失一次。客户端未提前推进游标，重试后恢复 103 条实体，最终游标与服务端同为 105；旧餐食可见、体重和计划更新对齐、历史计划 revision/confirmed_order 保留且无回声 Push。最终外键检查零违规，恢复端 SQLite 实测 `FULL`、`secure_delete=ON`、`foreign_keys=ON`。Android 真机同账号恢复仍待设备连接。

### 7. 证据索引

- [最终全量日志](evidence/qingshi-041-postgresql/postgres-full.log) · [首轮失败日志](evidence/qingshi-041-postgresql/postgres-full-initial-failed.log) · [JUnit 摘要](evidence/qingshi-041-postgresql/postgres-summary.xml)
- [迁移结果](evidence/qingshi-041-postgresql/migration-results.json) · [迁移日志](evidence/qingshi-041-postgresql/migration.log) · [复现脚本](evidence/qingshi-041-postgresql/migration_validate.py)
- [注销并发结果](evidence/qingshi-041-postgresql/account-lock.json) · [复现脚本](evidence/qingshi-041-postgresql/account_lock_ab.py)
- [执行计划与同步结果](evidence/qingshi-041-postgresql/plan-sync-results.json) · [原始日志](evidence/qingshi-041-postgresql/plan-sync.log) · [复现脚本](evidence/qingshi-041-postgresql/plan_sync_validate.py)
- [队列基准](evidence/qingshi-041-postgresql/queue-perf.json) · [香港候选镜像结果](evidence/qingshi-041-postgresql/hk-image-results.json)
- [客户端完整门禁](evidence/qingshi-041-postgresql/client-verify.json) · [同账号 HTTPS 联通恢复](evidence/qingshi-041-postgresql/same-account-recovery.json)

---

<a id="report-qingshi-0-4-1-device-acceptance"></a>
## 轻食记 0.4.1 真机验收

Redmi K60 当前使用 [最终候选 vc55](#2026-11-26-最终候选-vc55)。先保留各轮构建的历史观察。

2026-11-25（Asia/Shanghai），Redmi K60 `23013RK75C`。功能候选 `98dbf8c`，发布集成基线 `a3ace55`。现有 `hosted-internal` APK 使用原发行签名从 vc51 覆盖安装到 vc52。机主用户的首次安装时间仍为 `2026-11-12 22:08:03`，数据目录一致。测试期间没有卸载或清除机主应用数据。候选 APK SHA-256 为 `f2142e7def1fa4de3ecb5beaeb2d9e851e4783e4c39a9202fb0d527fc18c4dac`。

### 结果

| 验收项 | 结果 |
| --- | --- |
| 机主数据与会话 | 覆盖前后均直接进入首页。首页、选定历史日的餐食、餐食详情内容摘要一致，原图均可打开。vc52 的健康档案、健康指标和营养目标可见。账号与安全页面要求“联网重新登录”，线上会话连续性未通过验收。覆盖前未采集线上会话状态，原因尚未确定。 |
| 同账号恢复 | 使用此前 vc51 恢复失败的专用 Android 用户 12。仅在专用云账号追加 51 条合成计划，保留原 8 条记录。服务端快照实际分页 `50/9`，游标 `64`，子计划在第一页、父计划在第二页。启动 vc52 后，真机显示新子计划对应的 2100 kcal 目标，并显示历史饮食摄入。有证据确认跨页恢复应用；客户端内部游标及每条记录的数据库核对未取得。 |
| 首页、记录与餐食详情 | 首页、记录页、历史日跳转、餐食详情、原图打开通过。 |
| 食谱搜索 | 食谱列表及封面正常显示，输入无匹配查询显示“没有找到相关食谱”。全程使用本地搜索。 |
| 原生照片 | 独立、无网络测试包使用候选 `PhotoTempStore` 源码。23 项存储测试通过，覆盖不同文件上的并发保存、推广和释放，以及同一文件的冲突和幂等。创建前、写入 `.part`、发布后这三个窗口均真实终止进程，重启恢复 3/3 通过。六次合成 JPEG 样本的 64 KiB 流式 SHA-256 与 Base64 解码后一次性计算一致，输出无 APP1 段、GPS 或相机厂商标记。专项直接调用原生存储；发行 APK 的 JS 到 Expo 文件桥接仍缺直接测量。 |

### 性能样本

| 同一设备 | vc51 | vc52 |
| --- | ---: | ---: |
| `am start -W` 冷启动 TotalTime，3 次，ms | 510 / 469 / 438 | 831 / 513 / 474 |
| 首页和历史餐食路线 Android 绘制 P50 / P95，ms | 9 / 19 | 9 / 19 |
| 同路线结束时 Android TOTAL PSS，KiB | 225,284 | 221,545 |

样本用于识别明显异常。渲染数据来自 `dumpsys gfxinfo`，内存来自单点 `dumpsys meminfo`。独立原生照片测试将 2400 × 1800 合成 JPEG 解码、缩放到 1280 × 960、保存并流式计算摘要，六次耗时 100.3–123.3 ms，测试进程峰值 RSS 205,572 KiB，其中包含输入生成及运行器。此次缺少 vc51 的同口径照片样本、发行包首次同步耗时、SQLite 事务等待和 JS 帧时间。没有重新构建 vc52，也没有重复 PostgreSQL 全量测试。

### 正式部署条件

先复核机主线上会话续用和发行包照片上传准备链路。维护窗口内核定候选镜像引用，制作生产 `0013` 停写备份并验证隔离恢复，获批后按手册执行 `0014` 迁移和分阶段启用。本轮只在专用验收账号写入合成数据，未部署生产、执行生产迁移、调用真实 AI 或修改历史 `unknown`。[香港 0.4.1 升级与回滚手册](../../backend/ops/hk/RELEASE_0.4.1.md)

### vc52 后续复验

- 专用账号通过真实 HTTPS 连续轮换两次 Token，轮换后 `/v1/me` 与原账号一致。随后在测试用户冷启动 vc52，香港出现新的成功刷新审计，手机从已恢复的 2100 kcal 显示更新到 2127 kcal。服务端增量仅一条且游标由 `64` 到 `65`，期间未生成游标为 `65` 的新 Bootstrap 快照。手机保持历史餐食，行为证据确认冷启动后的增量应用。正式包本地游标没有直接读取。
- 机主账号页出现“联网重新登录”说明客户端当前没有可用线上会话。安装时段聚合审计没有刷新记录。按机主邮箱关联审计的只读命令被自动审批拒绝，因此本次机主触发原因无法判定。已定向复现 vc52 在系统确认断网时仍会发起刷新并丢弃刷新凭据的问题。源码修复会在确认断网时跳过派发并保留凭据，联网冷启动后正常刷新；已派发后响应不明仍保持防重放。账号定向 23 项及 TypeScript 校验通过。现有 vc52 未包含源码修复。
- 现有发行包的拍照、相册导入与上传准备联动未完成。Android 专用用户前台可读，ADB 触屏命令未进入相机；备用的独立 UI 自动化测试包更新被 MIUI 安装限制拦截。之前的独立原生照片实测仍有效。首次同步耗时、SQLite 事务等待及 JS 帧时间无直接样本，性能采样缺口本身不作为发布阻断。

### 2026-11-26 / vc53 后续候选

本次从 `ac4872025679b92d6709b7c6a716ae99e3a98ce8` 的干净检出构建一次 `hosted-internal`。包含首页 `00f8cd4`、账号 `4f2bd70` 及本轮状态计数、食谱卡片修复。APK 35,910,124 字节，SHA-256 为 `76348c5ab65744471f97b10ace228560bbba2e00a9ea0a7139e4a0eb1deeff77`。`verify:apk`、`aapt2`、`apksigner` v2 与 ZIP 完整性均通过，包名 `com.aihealth.mvp`，ABI `arm64-v8a`，证书 SHA-256 与 vc52 相同（`f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`）。[vc53 APK](../../health-ai-app/artifacts/qingshiji-0.4.1-vc53-hosted-internal.apk)

| 验收项 | vc53 实测和边界 |
| --- | --- |
| 原签名覆盖安装 | K60 上 `adb install -r` 从 52 升 53，安装成功。机主与专用 Android 用户 12 的 CE/DE 数据目录 inode 一致。机主首次安装时间保持 `2026-11-12 22:08:03`。机主 App 只在飞行模式、无设备出站路由时打开，通过首页日历切到已有历史日，打开饮食列表与一条详情。恢复联网前强制停止。 |
| 首页与新目标 | 专用账号在 2127 kcal 旧目标时显示“档案已修改 · 新目标需确认后生效”，页面无 28 天复核提示。随后首页与档案显示已确认的 2220 kcal，旧提示已消失。档案版本未知及逾期复核提示逻辑由 `home-date` 定向回归覆盖，该测试使用指定时钟和版本输入。 |
| 专用账号会话 | 断网冷启动可读已保存的 2220 kcal 目标与历史餐食。恢复联网后强制停止并冷启动，未输入密码即显示“账号已登录 · 本机记录可离线查看”。联网时“账号与安全”可进入，且设置显示“已同步”。此轮未取服务端审计，机主账号仅做离线抽查。 |
| 照片 | 专用用户 12 的系统相册导入唯一合成 JPEG（1280×960，23,142 字节），完成日期／餐次选择及离线落盘，详情显示餐食照片。强制停止后重开，饮食页仍有待处理餐食与缩略图。发行包相机拍摄与 JS 调用 Expo `File.digest`、同一 JPEG 服务端校验未实测。托管路径需准备好线上会话且在线才运行摘要，正式服务未用于照片识别提交。独立原生照片专项结果见上。 |
| 性能 | `am force-stop` 后 `am start -W` 的离线冷启动两次为 434/390 ms（TotalTime，专用用户，已恢复数据）。`atrace -a com.aihealth.mvp --async_start -b 4096 view database` 在补记路径采到 Android 绘制事件，未获得 JS 帧或 SQLite 事务等待标记。保留既有 vc51/vc52 绘制数据的原口径。 |
| 同账号恢复 | 本轮复用了已有恢复状态，未再发起 Bootstrap。发行包 `adb shell run-as com.aihealth.mvp --user 12 id` 返回 `package not debuggable`。首次同步耗时和客户端内部游标尚无此次直读样本。历史 64→65 为服务端游标，桌面联通验收的 105 属独立环境。 |

测试均限定为本轮指定范围。代码门禁使用 Mock/FakeProvider。无实际 AI 识别提交、真实付费 AI 请求、机主数据上传或删除、Git Push、香港部署或生产迁移。候选仍待发行包照片摘要闭环及机主线上会话续用。香港生产升级条件仍为获批窗口内核定镜像、对本次 `0013` 停写备份并验证隔离恢复后执行 `0014`。[逐项核对与测试命令](#report-qingshi-0-4-1-release-integration)

### 2026-11-26 发布前复验（现有 vc53）

| 验收项 | 结果 |
|---|---|
| 机主账号 | 保留数据，在确认断网的机主用户冷启动。账号页提示「联网重新登录」，云同步显示「有记录未同步」。结束后关闭机主 App，再恢复网络。线上续用未通过，既有凭据需要由机主恢复，授权未扩大到补传机主记录。 |
| 云恢复与旧档案 | 独立合成账号经真实 HTTPS 写入两条记录，服务端游标 2、generation 1。K60 用户 11 登录该账号，独立本地数据集首次授权恢复，首页显示 2041 kcal。服务端确认旧计划超过 28 天且 `profile_revision=NULL`，发行包首页没有「档案已修改」或「28 天」提示。7,843 ms 为点击授权到第三次 UI 采样见目标的观测延迟。发行包内部游标不可直接读取，桌面独立用例读到游标 59 并与其服务端一致。 |
| 相机、照片与摘要 | 专用用户 12 的真实相机入口获本次使用权限后，系统相机服务显示 vc53 相机设备 ACTIVE 及取景 Surface。合成相册 JPEG 在发行包保存后发送一次到已核实 Mock、停派发的接收端，显示「AI 识别服务暂不可用，本次未提交」。已知 503 分支位于服务端 JPEG 与 SHA-256 一致性校验之后，验证发行包上传准备桥接。未向服务端发送实际取景内容。独立回环 Mock 用例另验有效摘要获 202，改错摘要获 422，Mock Worker 正常完成。 |
| 确认新目标 | 专用账号将合成目标改为减脂并确认 2250 kcal。档案页显示已确认。强制停止后冷启动，首页仍使用 2250 kcal。合成账号服务端游标从 2 继续到 6，最终计划 `confirmed_at` 非空且 `version=2`。未直接读取手机内部游标。 |
| 发行包身份 | 继续使用 `ac48720` 的 vc53，不重建、卸载或清除机主数据。最终的同步删除修复和之后设置页变更均未进入此包。 |

上述功能检查仅使用合成账号、既有设备用户和合成图片。没有真实 AI 请求、机主健康数据上传或删除，也没有改动生产配置。性能和新发现的删除阻断见[发布集成记录](#report-qingshi-0-4-1-release-integration)。

### 2026-11-26 最终候选 vc55

Redmi K60 使用原签名通过 `adb install --user 0 -r` 安装 vc54 (构建 `503e45f`)，随后同样覆盖到 vc55 (构建 `47b9f5a`)。覆盖后机主用户的首次安装时间仍为 2026-11-12 22:08:03。最终包 `com.aihealth.mvp` / `arm64-v8a` / `hosted-internal`，35,917,316 字节，SHA-256 `5dd1745aed52e79f8da289354cdab7c602a4e2d941044b3d7699d5945c5ff2df`。APK Manifest、源码提交、ZIP 及 v2 签名均通过，证书 SHA-256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`。[vc55 APK](../../health-ai-app/artifacts/qingshiji-0.4.1-vc55-hosted-internal.apk)

- **专用账号**。独立 Android 用户 11 已知联网冷启动、确认没有默认网络后离线冷启动、恢复联网且保持同一进程、再次联网冷启动均可进入原数据集。vc54 的脱敏服务端成功刷新计数从 2 增至 5，vc55 包含一次额外启动后从 5 增至 9。登录计数始终为 6，未出现刷新重放。vc55 线上“我的”页显示已登录，本地保留合成营养目标。
- **设置页**。vc55 实机确认通用设置的清缓存确认框及页内成功反馈。关于页面显示版本 0.4.1、构建号 55、用户协议和隐私政策。账号与安全页显示已登录可用操作。
- **机制区分**。隔离 PostgreSQL 的专用账号复现两类路径。明确断网时当前代码发出 0 次刷新，已有凭据在同进程联网和下一次冷启动均可轮换。模拟刷新已提交但响应丢失时，当前认证按安全约束保留本机身份且停止重放。由原用户正常重登后可持续轮换。vc52 在明确断网时也进入派发、导致丢失凭据的旧缺陷已在 `4f2bd70` 修复，当前复验未见这一缺陷。
- **机主账号**。vc55 在飞行模式、无默认网络及 IPv4 出站路由时冷启动，只读打开已有历史日、饮食列表和餐食详情。结束前强制停止机主应用，随后恢复联网。前轮曾显示需登录且有记录未同步。历史凭据缺失或失效与现象相符，机主设备没有判定凭据是否存在的脱敏证据，具体触发原因未证实。重新认证会挂载该账号数据集，已有同步授权时可能自动补传。现有发行包缺少单独暂停同步的登录路径，机主安全重登及线上轮换仍待本人操作。没有读取凭据、开启同步、上传或删除机主健康数据。
- **删除与性能口径**。跨设备删除和防复活用同源码客户端连接隔离 PostgreSQL 与新旧后端，未在香港生产做删除测试。发行包内部游标、JS 帧时间和香港 Linux 容器 RSS 保留原测量限制。[发布集成记录](#report-qingshi-0-4-1-release-integration)

---

<a id="report-qingshi-0-4-2-release-integration"></a>
## 轻食记 0.4.2 最终集成记录

2026-11-26（Asia/Shanghai）。源码冻结在 `1ada118ea7c39bc11f517d8d690ece09ff983053`。与门禁基线 `07db895` 的差异仅为原审查报告，沿用 Node 954、Jest UI 426、隔离 PostgreSQL 455（0 跳过）及原生 JVM 22 项通过结果。冻结副本排除了工作区修改。香港仍为 0.4.0 / 0013，0.4.1 / vc55 在 `47b9f5a` 冻结。

### 验收产物

| 项目 | 实际结果 |
| --- | --- |
| OCI | `linux/amd64`，镜像 UID 10001，迁移头 0016，manifest digest `sha256:6c60224c57ec674baada0af6d1898d504b6ef3994be719deca624ac62fc7ba47`。 |
| OCI 归档 | 78,059,520 字节，SHA-256 `a481c2d145f5f0b99199f316ac0c719360330df1340245fd5063d09f1ec9277e`，核对 manifest、config 与全部层。位于 [本机验证归档](../../backend/validation-evidence/qingshiji-0.4.2-1ada118-linux-amd64.oci.tar)。 |
| 验收 APK | 0.4.2 / vc56，`hosted-internal`，`com.aihealth.mvp`，仅 `arm64-v8a`，34,542,390 字节，SHA-256 `dd3032d2be3fe85615dbff30d5a8ec06431e9d034f2a269cc21d974a0473e6e9`。[本机验收 APK](../../health-ai-app/artifacts/qingshiji-0.4.2-vc56-hosted-internal-acceptance.apk) |
| 源码与签名 | EAS 本地成功打包一次，冻结副本唯一构建配置差异为 `hosted-internal` 的 HTTPS 地址。APK 内嵌完整冻结提交，v2 发行签名证书 SHA-256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`，与 vc55 相同。 |
| APK 防护 | 实际 APK 的 ZIP、Manifest、签名、明文限制、外部深链及开发组件检查通过。实际打包的设备迁移和云备份规则各包含 9 项排除项。Hermes 产物包含隔离地址和失败保护桩，排除了生产地址和模拟账号存储实现标记。 |

首次 vc56 已覆盖到真机，操作会话结束后原临时入口返回 530。随后获准一次顺延构建，产品代码保持冻结，`b3477b328b675fbe9ecc423e7500e730887a06b1` 仅更新 Android versionCode。构建前验证公信证书、隔离 0016 和 Mock、合成账号白名单，以及同一域名跨入口进程重启。版号和构建契约定向 30 项全通过。

[vc57 验收 APK](../../health-ai-app/artifacts/qingshiji-0.4.2-vc57-hosted-internal-acceptance.apk) 为 `hosted-internal`、`com.aihealth.mvp`、arm64，34,542,382 字节，SHA-256 `e58b8bcfcb672c7733d6c6d41539b41d2bbb55a70dde910b1cac174eb15b78be`。原证书 v2 签名、Manifest、备份规则、实际 Hermes 地址与模拟账号隔离复验通过。正式包待使用生产 HTTPS 并顺延版号。

### 隔离 Linux 与 PostgreSQL

本机 VZ Linux 虚拟机，Docker 29.10.1、Compose 5.8.0、Caddy 2.11.9、PostgreSQL 17.4。候选镜像在 ARM Linux 中通过 x86_64 兼容运行器执行。生产的容器配额和网桥设置用于验收，实际资源采样仅代表此隔离环境。

- 确认 `0013 → 0014 → 0015 → 0016` 每级数据库版本。含 0.4.0 实际写入的合成档案和餐食的 0013 数据另行升级，确认记录、版本和游标逐字段相同。升级前的 0013 备份可独立还原为 0013，保留两条记录。
- 实际上传一份 518,747 字节的合成 JPEG。数据库 `pg_dump -Fc` 为 677,101 字节。还原 0016 后有 3 个加密分块，共 518,831 字节。服务进程解密下载后 SHA-256 与上传前一致，为 `a9ba37a94f83275dec529dce8f524e6731a9409bbbb1e30644b01c531576ec1f`。
- 以旧协议的协议版本、拉取和档案写入请求实测 0.4.0 与 0.4.2 可共用隔离恢复库。新版照片端点在旧服务返回 404，切回新版能下载同一份照片。独立副本另验旧版注销，旧服务返回 202，但 3 个新版照片分块仍在。0016 存在新照片后，旧镜像的可写回滚不满足删除语义。发布窗口应冻结 0016 写入并保全增量，明确恢复 0013 的回退点与恢复新版的流程，再处理流量切换。
- 两个真实 Caddy 来源写入各自限流桶，三种伪造地址均未进入数据库限流键。直连网桥的 Worker 容器提交伪造头后，仍按其容器 IP 限流。
- 两个账号并发预留同一份剩余配额时只成功一个。用户上限 429、全站上限和按实际可用空间计算的高水位 507、同账号上传准入 429 均按预期返回。使用降低的合成配额和提高的水位阈值，无需消耗整块磁盘。实际 6,041,908 字节 JPEG 完整解码、落盘及下载校验通过。API cgroup 峰值 263,688,192 字节，容器限额 536,870,912 字节。
- 同代次过期快照可重新取得。照片需单独授权，上传支持断点，另一账号读取返回 404。删除照片后第二会话读取返回 404，代次重置阻止旧请求。重新上传后主动注销，隔离库中该账号照片分块、备份记录和健康记录均归零。
- 缺健康内容密钥时 readiness 返回 503。Worker 空闲 SIGTERM 退出码 0。另在隔离 Worker 的离线 Mock 处理中发送 SIGTERM，8 秒内完成在途任务并结算为 succeeded，退出码 0，配置宽限期为 75 秒。

冻结 vc55 的实际 HTTP 客户端连接隔离 0016 后，成功注册合成账号、轮换 Token、确认旧协议、完成 Bootstrap、Push 和 Pull。冻结 0.4.2 的照片与缓存业务代码实际连到同一隔离 HTTPS 和 PostgreSQL，验证了授权前照片保留、离线排队、首块回执丢失后续传、保护在途任务、清理一致性、原字节和缩略图恢复。客户端侧使用 Node 文件适配器和 SQLite。所有照片请求均进入照片专用路由。

现场香港代理另见[最小热修复的只读核实和回滚方案](../../backend/ops/hk/PROXY_TRUST_HOTFIX.md)。未对香港应用执行修改、重载、重建、压力测试或迁移。未触发真实供应商及历史账务调整。

实测候选 API 运行 UID 为 10001。两份 API 密钥的权限均为 `0600`、属主 10001、长度 32 字节；维护进程未挂载密钥。三个应用容器均采用只读根文件系统、`cap_drop: ALL` 和 `no-new-privileges`。候选连 0013 结构时 readiness 返回 503。隔离 3 秒慢请求设定实测 3.01 秒返回 408，经过 Caddy 的 7 MiB 加 1 字节请求获 413。

### vc57 真机验收阶段

Redmi K60 专用用户的 vc57 已连隔离 0016 完成相册导入、授权、离线保存、上传 503 后跨进程续传、清理缓存后照片与缩略图恢复、食谱离线读取、单张照片与整餐删除。仅生成 1 次 Mock 识别请求。真机结果和未覆盖的分支见 [0.4.2 真机验收记录](#report-qingshi-0-4-2-device-acceptance)。

- 一次冷启动后自动会话刷新和续传成功，另一次恢复联网后需手动重登。该次失败的原因未确认。原公网隧道登记失效，本机代理可独立恢复 readiness。临时入口已关闭，保留 vc57 产物与已完成的证据。
- 正式发布前需补完真机相机快门、EXIF/GPS 临时文件、账号操作及第二设备回归，复核离线后的会话恢复。正式 APK 须绑定生产 HTTPS、使用发行签名和顺延 versionCode，重新核对实际清单与产物信息。
- 0013 备份恢复可用。0016 写入新照片后，旧后端可写回滚仍会留下照片分块。需确定保护增量数据的停写、恢复和重开流程。
- 香港 CRIT-01 独立热修复保留在现场预案。生产切换与热修复均需各自授权。当前香港后端仍为 0.4.0 / 0013。

### 0016 停写与前向恢复演练补记

在从 0013 升到 0016 的隔离合成库中，使用冻结镜像新建三组账号、餐食和照片。确认每组有一条餐食、一份照片及三个加密分块。维护 HTTPS 入口对刷新、同步写入、照片上传和注销均返回 `503`、`Retry-After: 60`，随后停止此库的新版 API。

旧镜像 `9c3cd52` 连接一次性副本。实验性 PostgreSQL 触发器在账号转为注销状态时删除照片备份，由外键级联删除分块。旧 API 注销返回 202，原会话返回 401，照片备份及分块归零，仍留一条健康记录。另一个合成账号执行旧版代次重置后餐食归零、代次增加，仍留一份照片备份及三个分块。完整可写回退未通过。

停止旧镜像后，新版在留存的同一 0016 库恢复。三条餐食版本和内容及三张照片大小、SHA-256 均与停写前一致，其中一张由第二个会话下载。由新版注销目标合成账号后，健康记录、备份和分块均归零，访问令牌立即失效，另两组完好。恢复流程见 [发布门禁手册](../../backend/ops/hk/RELEASE_0.4.2_PREFLIGHT.md)。

### Azure 独立测试环境

采用单独 Azure VM `48.216.241.101`，Ubuntu 24.04 / amd64。部署前有 2 核、3.3 GiB 可用内存和 26 GiB 可用磁盘，未发现既有 Web、数据库或容器服务。Ubuntu Docker 与 Compose 的安装模拟显示 0 升级、0 卸载。实际导入镜像 ID 和 16 个运行时层与冻结 OCI 完全一致。

部署位置为 `/opt/qingshi-stage`，独立 Compose 项目 `qingshi-stage` 使用专用网络、数据库卷、健康内容密钥和会话密钥。数据库仅容器内可达，API 仅监听回环 `18042`。新数据库已显式迁移到 `0016`，readiness 返回 200。公网路由禁止账号注册，合成账号通过回环 API 预置。环境采用账号认证、`PROVIDER=mock`、`ALLOW_REAL_AI=false`。一项合成 Mock 任务实际返回 202 并由 Worker 完成。

独立 `qingshi-stage-caddy.service` 负责 `https://48.216.241.101`。首次 TLS-ALPN-01 校验从 CA 侧连接超时。Azure 允许公网 TCP 443 后，Let’s Encrypt 签发包含该 IP 的证书，有效期至 2026-12-03 06:57（Asia/Shanghai）。本机系统信任链和 Android 35 WebView 默认信任均读到 readiness 200。Caddy 重启后证书序列号保持一致，原地址继续返回 200。证书状态存放在持久目录，启用 ACME 自动续期。Caddy 与容器均有重启策略，可跨操作会话保持服务。公网注册返回 404，未认证访问 `/v1/me` 返回 401。

固定入口通过后以原发行签名本地构建一份 [0.4.2 / vc58 验收 APK](../../health-ai-app/artifacts/qingshiji-0.4.2-vc58-hosted-internal-acceptance.apk)，`hosted-internal`、`com.aihealth.mvp`、`arm64-v8a`、34,542,350 字节，SHA-256 `c6ad11bfacc4d57ec4c3dcaee0c2eaa7059e48cdc9f8824fc51bd7cb875a1060`。构建提交 `d2f300c` 仅改版号，构建副本仅覆盖验收后端地址。正式包仍需使用生产 HTTPS 并顺延编号。

### vc59 正式候选冻结

- 业务源码仍冻结于 `1ada118ea7c39bc11f517d8d690ece09ff983053`。服务端沿用本节记录的 OCI 和 PostgreSQL `0016`。正式 APK 的干净源码提交 `eda159b9adaa2d062378a38882886cb0a7c0269f` 在 vc58 基础上只更新 versionCode。工作区原有修改未进入构建。
- [0.4.2 / vc59 正式候选 APK](../../health-ai-app/artifacts/qingshiji-0.4.2-vc59-hosted-internal.apk) 采用原发行签名、`hosted-internal`、`com.aihealth.mvp`、`arm64-v8a`。产物 34,542,354 字节，SHA-256 `c71a44997449043e82e158c8184ee1666c17ff513447c4f1a2f28b4f2044dcf0`。签名证书 SHA-256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`。核对实际 APK 内嵌生产地址 `https://47.76.54.27`、源码提交、Manifest、非明文传输、防备份规则和编译产物隔离。K60 保留 vc58 验收包。
- [vc58 真机验收](#report-qingshi-0-4-2-device-acceptance) 补齐 K60 与 AOSP 的实际会话恢复、并发冲突、照片恢复和删除、已有目标文件替代、相机快门、EXIF/GPS 回收及账号注销和任务取消。结束专用 SSH 会话后，再以公信证书访问 Azure readiness，仍返回 200。
- 正式分发前，香港需在获批窗口执行停写、备份、到 `0016` 的迁移和服务验收。回退以保留 `0016` 及升级后增量的前向恢复为准。香港 `CRIT-01` 最小热修复保持独立授权。当前生产仍为 0.4.0 / 0013。

### 香港正式生产升级与验收（2026-11-26）

在获批维护窗口于香港 ECS（`47.76.54.27`）同窗完成 0.4.2 正式升级与 `CRIT-01` 代理信任修复，保持 Mock 模式、`ALLOW_REAL_AI=false` 与派发关闭，未触发真实付费 AI，未修改历史 ¥2.20 `unknown`，未触碰真实用户数据。

#### 升级、备份与迁移实测

| 项目 | 实际结果 |
| --- | --- |
| 镜像与配置 | 冻结归档 `qingshiji-0.4.2-1ada118-linux-amd64.oci.tar`（SHA-256 `a481c2d145f5…1ec9277e`）上传至 `/var/backups/qingshiji-hk-0.4.2-20261126/` 并 `docker load` 导入。`RepoDigests` 为 `qingshiji-backend@sha256:6c60224c57ec674baada0af6d1898d504b6ef3994be719deca624ac62fc7ba47`，revision `1ada118ea7c39bc11f517d8d690ece09ff983053`。无网络只读冒烟确认 UID `10001(app)`、`alembic heads` 为 `0016 (head)`。 |
| 维护停写 | `/etc/qingshi-caddy/Caddyfile` 切换为 `503` + `Retry-After: 60`（旧配置快照 `ed76e6c5…65b19` 已留存），优雅停止 Worker、维护进程和 API。确认 `pg_stat_activity` 0 应用连接、`active_leases=0`、`ai_requests` 18 条全部 `succeeded`。 |
| `0013` 最终备份与隔离恢复 | `qingshi-0013-final.dump` 237,214 字节，SHA-256 `20f85b8418d747afaedde7a474ebb3dd7e914b47fc92ba46a75d8df9db5ce29b`，`pg_restore --list` 194 行。在 `--network none` 临时 PostgreSQL 17.4 容器执行 `pg_restore --single-transaction --exit-on-error`，34 张表行数、`ai_reservations` 与 `budget_accounts` 逐项比对 0 差异。两份加密密钥原样保留并备份副本（`content.key` `kid=a8138e05c82ec7b1`，`health-content.key` `kid=bb06d7964522bc47`）。 |
| 网桥切换与逐步迁移 | 停 DB 并重建 `qingshi-hk_default` 为 `172.30.47.0/24`（网关 `172.30.47.1`，无路由冲突），保留 `qingshi-hk_pgdata` 卷。在 `lock_timeout=5s` 约束下显式执行 `alembic upgrade 0014 → 0015 → 0016`。表数由 34 增至 36（新增 `meal_photo_backups`、`meal_photo_chunks`，含 `ON DELETE CASCADE` 外键），8 项 `0013/0014/0016` 索引全部 `indisvalid=indisready=indislive=true`。34 张既有表计数与账务 0 变化。迁移后备份 `qingshi-0016-post-migrate.dump` 242,605 字节，SHA-256 `b628bf8a793f05893fe86c558c3cb4ca1f181d181443fe90d07d1bdd8fbf4147`。 |
| 服务启动与代理信任 | 依次启动 0.4.2 `api`（healthy、`--forwarded-allow-ips=172.30.47.1`）、`worker` 与 `account-maintenance`，三者均以 UID `10001`、只读根文件系统、`cap_drop: ALL`、`no-new-privileges`、最小密钥挂载运行，重启计数均为 0。部署最终 Caddyfile（`/etc/qingshi-caddy/Caddyfile` SHA-256 `7e21e7b331ae7db24df29bdc4beb74d9ffa449ebe726b7a64764576fae0aa5d3`），Let’s Encrypt IP 证书有效至 `2026-12-01 16:30:17 GMT`（`2026-12-02 00:30:17 CST`），公网 `/health/ready` 返回 `200` 且携带 `Strict-Transport-Security`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`。 |

#### 低负载生产验收（合成账号，0 压测、0 真实 AI）

- **CRIT-01 来源隔离实测**：分别从开发机公网 IP 与香港主机（`47.76.54.27`）附带伪造 `X-Forwarded-For` / `X-Real-IP` / `Forwarded` 头发送少量登录探针，在 API 容器内以现网 `AUTH_PEPPER` 核对 `auth_rate_limits` HMAC 键：`172.30.47.1`、`172.18.0.1`、`unknown` 及全部 9 个伪造 IP 命中数为 `0`；香港源 IP `47.76.54.27` 独立落桶（count `1`），开发机附带新伪造头时原真实 IP 桶由 `6` 增至 `7`。
- **旧客户端基础兼容**：合成账号 B（`2026-11-23.1` 旧协议）完成注册、`/v1/me`、读取 321 道 `/v1/recipes`、无照片健康同步（consent/bootstrap/push/pull）全部通过；尝试照片授权按预期返回 `403 photo_policy_required`。
- **0.4.2 全闭环与注销清理**：合成账号 A（`2026-11-26.1`）完成多设备登录、refresh 轮换及旧令牌重放拦截（重放触发会话撤销返回 `401`）；未授权上传照片返回 `403`；照片授权后完成 270,817 字节合成 JPEG 两分块断点续传（含空块偏移探测）、`/v1/sync/photos/verify` 回执、第二设备跨端下载恢复（SHA-256 逐字节一致）；账号 B 跨账号读取返回 `404`；单张照片删除同步到第二设备且下载返回 `404`；最终两合成账号执行 `DELETE /v1/me` 返回 `202`，所有会话立即 `401`，数据库复核两账号健康记录、版本、照片备份、加密分块与有效会话全部归零（全库 `meal_photo_backups=0`、`meal_photo_chunks=0`）。首次脚本试跑因测试脚本遗漏照片描述符 `meal_id`/`byte_size` 字段在上传前返回 `404`，修正测试载荷后全量通过（试跑未触碰真实用户或写入照片分块）。
- **配额、账务与保留环境**：生产磁盘可用 `31,491,817,472` 字节（约 29.33 GiB，远高于 `10 GiB` 水位），配额配置为全站 8 GiB / 100,000 对象、单账号 1 GiB / 10,000 对象；`real-ai-status` 确认 `dispatch_enabled=false`、`unknown_reservations=1`、历史 ¥2.20 `unknown` 与 `global.spent=12743200` 未变化，`ai_requests=18`、`ai_attempts=18`；Azure 独立测试环境（`https://48.216.241.101/health/ready`）仍返回 `200`，0.4.1 / vc55 冻结归档原样保留。
- **正式包分发结论**：冻结 `0.4.2 / vc59` 正式 APK（SHA-256 `c71a44997449043e82e158c8184ee1666c17ff513447c4f1a2f28b4f2044dcf0`）无需重建或升号，确认可以分发；机主 App 的启用、安全重登与真实健康数据同步仍遵循原授权边界。回退严格遵循 [发布门禁手册](../../backend/ops/hk/RELEASE_0.4.2_PREFLIGHT.md) 的停写、保留 `0016` 及前向修复恢复路径。

#### 正式发布收尾核验（2026-11-26）

- **遗留试跑账号清理**：核实 2 个验收试跑账号身份（`5686a069-6326-4452-9cfc-a25ac939fe4d` / `qs042-legacy-1795683823@example.invalid`、`d1d736b8-d079-4014-878e-fa43d6bcde8b` / `qs042-accept-1795683823@example.invalid`），经正常账号注销流程置为 `deleting`（30 天保留期）、撤销全部会话、消费挑战并由 `delete_user_content`/`delete_user_sync` 清理内容，写入 `deletion_requested` 审计，未做手工 SQL 删除。全部 4 个 `qs042-%@example.invalid` 账号均为 `deleting` 且记录/照片/会话/挑战为 0，现网活跃用户恢复 `23`、健康记录 `74`。
- **K60 正式 `vc59` 覆盖安装**：在 `9bf4704`（`mondrian`）以 `adb install -r` 原签名覆盖安装冻结 [qingshiji-0.4.2-vc59-hosted-internal.apk](../../health-ai-app/artifacts/qingshiji-0.4.2-vc59-hosted-internal.apk)（不卸载、不清除数据）。安装前后 User 0（`491802`/`1956766`）、User 11（`6585361`/`3712154`）、User 12（`6597845`/`6597849`）的 CE/DE 数据目录 inode 均未变化；机主 User 0 App 随即保持 `force-stop` 与 `disabled-user` 状态，等待机主本人确认启用和登录。
- **香港 HTTPS 证书自动续期与服务核查**：`qingshi-caddy.service` 处于 `active (running)`，已启用 `47.76.54.27` 自动 TLS（TLS-ALPN-01）与后台维护；证书持久目录 `/var/lib/qingshi-caddy/caddy/certificates/acme-v02.api.letsencrypt.org-directory/47.76.54.27/` 权限 `0700 qingshi-caddy:qingshi-caddy`，当前证书序列号 `053A3EEAEA9F44F193296F7AD79C3D715119` 有效至 `2026-12-01 16:30:17 GMT`（`2026-12-02 00:30:17 CST`），ACME ARI 已排期续期窗 `2026-11-28T07:24:08Z–10:34:57Z`（选定时间 `09:23:30Z` / `17:23:30 CST`）。4 个生产容器运行稳定且 0 重启，磁盘可用 30G（使用率 22%），可用内存 2443 MiB。
- **真实 AI 正式开放方案**：已整理 [REAL_AI_LAUNCH_PLAN.md](../../backend/ops/hk/REAL_AI_LAUNCH_PLAN.md)，涵盖密钥轮换、四重外联门禁、用户/全站额度与次数上限、3 类自动熔断与人工回退、费用对账及历史 ¥2.20 `unknown` 处置，并标注 0.4.2 代码中 `ENVIRONMENT=production` 与 `PROVIDER=deepseek` 互斥及 `MAX_GRANT_SENDS=100` 的前置评估点；真实 AI 仍保持关闭。

#### 机主离线恢复核验与真实 AI 开放候选（2026-11-26）

- **K60 机主 App 离线恢复与核验**：先将 K60（`9bf4704`）置为完全断网（`airplane_mode_on=1`、`wifi_on=0`、`mobile_data=0`、`Active default network: none`）后，恢复启用 User 0 的 `com.aihealth.mvp`（`0.4.2 / vc59`）并离线启动核验。首页（`今天 11月26日`，目标 `2,500 kcal`，宏量目标完整）、历史餐食及照片（11月23日 22:39 加餐记录及详情页 `本机餐食照片` 渲染正常）、健康档案与营养目标、`关于轻食记 0.4.2` 及 `云同步 需重新登录` 均正常。User 0 数据目录 inode 保持原值（`491802`/`1956766`），设备保持完全断网状态等待机主本人确认联网、重登及同步授权。
- **真实 AI 开放后端准备（提交 `3b569ec`，仅改后端，未重建 APK）**：
  - 修复 `config.py` 中 `ENVIRONMENT=production` 与 `PROVIDER=deepseek` 互斥（`api` 禁止声明 DeepSeek 密钥路径，`worker` 必须声明，`account-maintenance` 保持 Mock）；保持 `LIVE_NETWORK_APPROVED = False`，生产 `worker` 实时通过 `RealVisionProvider` 在 `preflight()` 与 `LiveHTTPSTransport.post()` 建连前复验 `policy.json` 并 fail-closed，`worker.py` 在 `ProviderDisabled` 时 `abort_unsent` 释放预留。
  - 新增 [compose.release.deepseek.yaml](../../backend/ops/hk/compose.release.deepseek.yaml) 及 [check_release_config.py](../../backend/ops/hk/check_release_config.py) 的 `release-deepseek` 校验模式；保持 `MAX_GRANT_SENDS = 100` 不变。
  - 验证证据：`ruff check .` 通过；本地隔离 PostgreSQL 17.4 全量 **458 项通过、0 失败、0 跳过**（含 30 项 `test_pg_` 并发场景）；另在独立 PG 17.4 上完成 `ENVIRONMENT=production` + `PROVIDER=deepseek` + `FakeConnection` 端到端回归（`recipe` 与 `recognition` 各 1 次结算、`send_limits` 限次 503 拦截、`stop-dispatch` 与过期 `policy.json` fail-closed 均通过，真实外联 0 次）。
  - 冻结新后端候选镜像：[qingshiji-0.4.2-3b569ec-linux-amd64.oci.tar](../../backend/validation-evidence/qingshiji-0.4.2-3b569ec-linux-amd64.oci.tar)（78,059,520 字节，归档 SHA-256 `2ad8a95aac1e8768f41f8b29ebe648a5cde0c46b89f73925c9fcde16f1e56d73`，manifest digest `sha256:93dbbbb5aa6c5d71e52b320e51d212a0230265ee916d7280379f5bae02892120`，16 层与 `diff_ids` 及 29 个 `/app/app/*.py` 逐字节校验通过）。
  - **边界与待补项**：本轮未部署香港生产、未开启真实 AI 派发、未产生付费请求、未修改历史 ¥2.20 `unknown`、未 Push；Azure 公网 `https://48.216.241.101/health/ready` 仍返回 `200`，因本机未配置 Azure SSH 密钥/别名（前次专用 SSH 会话已结束），Azure 容器侧导入 `3b569ec` 镜像及替身回归待补齐 Azure SSH 入口后执行。

---

<a id="report-qingshi-0-4-2-device-acceptance"></a>
## 轻食记 0.4.2 真机验收记录

2026-11-26（Asia/Shanghai）。Redmi K60（`mondrian`），独立 Android 测试用户 11、12，验收源为 `1ada118ea7c39bc11f517d8d690ece09ff983053`。

### 安装包与隔离环境

- [0.4.2 / vc56 验收 APK](../../health-ai-app/artifacts/qingshiji-0.4.2-vc56-hosted-internal-acceptance.apk)，`hosted-internal`，`com.aihealth.mvp`，34,542,390 字节，SHA-256 `dd3032d2be3fe85615dbff30d5a8ec06431e9d034f2a269cc21d974a0473e6e9`。发行 v2 签名与 vc55 相同。
- 构建地址为 `https://appliances-socks-garbage-rotary.trycloudflare.com`。临时 HTTPS 使用受信证书，连接本机 Linux 的独立 0016 数据库、Mock 及两名预置合成账号。入口拒绝注册、非白名单登录和未知会话。用户同意此 APK 仅用于验收。正式包使用生产 HTTPS 并顺延 versionCode。
- 本机测试用户 12 的系统相册写入三张合成 JPEG，长度为 955,617、1,704,673 和 356,315 字节。合成文件包含虚构 EXIF/GPS。它们未写入机主相册。
- 冻结 vc55 已在安装前确认。MIUI 对两个安装目标的初次尝试均返回 `INSTALL_FAILED_USER_RESTRICTED`。切到机主为前台且已解锁后按授权覆盖成功，随即停用机主 App。机主及测试用户 11、12 的两类应用数据目录标识保持原值。vc56 在测试用户 12 进入欢迎和登录页，旧临时地址随后返回 530。


### vc57 恢复验收入口

- [0.4.2 / vc57 验收 APK](../../health-ai-app/artifacts/qingshiji-0.4.2-vc57-hosted-internal-acceptance.apk) 使用 `b3477b328b675fbe9ecc423e7500e730887a06b1`，34,542,382 字节，SHA-256 `e58b8bcfcb672c7733d6c6d41539b41d2bbb55a70dde910b1cac174eb15b78be`，保留原发行签名。已安装包的证据另见下方实测。
- 构建地址为 `https://fig-brave-creative-limiting.trycloudflare.com`。构建前实际更换临时入口进程并验证原域名仍可通过 Web PKI 访问，确认与隔离 `0016` 和 Mock 相连。入口只允许已预置的两个合成账号。

原签名覆盖安装从 vc56 顺延至 vc57 成功。对照 vc55、vc56、vc57，机主及两个测试用户的 CE/DE 数据目录标识一致。应用只在测试用户启动；机主 App 停止，未读取、迁移或上传机主数据。

### K60 专用测试用户 12 实测

| 场景 | 实际结果 |
| --- | --- |
| 离线保存与授权 | 14:17 在飞行模式保存测试相册中的合成照片，冷启动后餐食和照片仍在。单独确认云备份授权后，此照片留在本机。数据库最终只收到授权后新增的照片。 |
| 相册导入、重试与续传 | 14:29 通过 Android 照片选择器导入另一张合成 JPEG。将上传在 1,179,648 字节处返回一次 503，断网期间强制停止并重开应用。14:31 联网后轮换会话成功，重新探测得到原偏移，从该处继续上传至 1,423,730 字节。隔离库确认完整上传、8 个加密分块、0 个未完成上传。 |
| 清除缓存与照片恢复 | 设置显示 1.5 MB 可清除缓存，确认后显示 0 B。清理前后服务端仍为 2 条有效餐食、1 张已确认照片和 1 次 Mock 识别。授权前的离线照片保留。再次打开 14:29 餐食时，8 个已鉴权下载分块均返回 200。原图显示、首页和饮食页重新显示缩略图。再次断网并强制停止后，首页和详情仍可查看恢复的照片。识别次数始终为 1。 |
| 删除与防复活 | 删除 14:29 餐食的单张照片后，餐食和识别信息保留。云端已确认照片和 8 个分块归零。再删除整餐后，服务器余 1 条有效餐食及 1 条删除墓碑。联网强制重开后记录数不变，照片下载次数仍为 8。第二合成账号的餐食和照片始终为零。第二会话的删除传播及代次隔离另在隔离 PostgreSQL 测试中通过。 |
| 食谱离线缓存 | 联网首次打开食谱 `r1d0f6da4`，详情和封面返回 200。开启飞行模式后从列表重开，界面显示「正在显示已保存的做法」，详情和封面可用，食谱请求数保持 28。版本更换、淘汰、下架清理和已有有效副本回退沿用自动化回归。 |
| 相机和临时文件 | CameraService 确认测试应用可连接与释放相机。上传期间强制停止后可续传。相机快门拍摄和 EXIF/GPS 临时文件的设备侧清理待补验。文件锁、描述符和已有目标文件的异常分支另有自动化覆盖。 |
| 会话恢复 | 14:31 和稍后的在线启动均成功轮换会话。14:45 至 14:52 另一次恢复联网后，设置持续显示「需重新登录」，隔离入口日志在该时段未收到刷新请求。14:53 手动重登合成账号后，Push、Pull 均成功。已有断网、响应丢失、账号注销标记和在途刷新撤销等客户端定向回归 25 项通过。真实设备这一次的原因待复测。 |
| 覆盖安装与账号操作 | vc55→vc56→vc57 的应用数据目录标识一致，测试用户应用可正常启动。隔离服务已验证账号隔离、注销及加密照片分块清理。K60 上账号切换、注销、后台任务取消及历史业务记录逐项核对待补验。 |

清除缓存与上传竞争、已有目标文件时的恢复以及原图 SHA-256 校验另有客户端和隔离集成证据。K60 本轮验证了真实 Expo 写入、通常的下载恢复路径和离线读取。

### 临时入口与剩余验收

完成上述在线与离线业务操作后停止临时入口。随后为复核会话现象尝试重启同一域名。本机代理恢复 readiness 200，服务商返回 `Tunnel not found`，拒绝重新登记原临时隧道。入口和虚拟机均已停止。K60 当前为测试用户 12，飞行模式已关闭。机主应用状态为 `disabled-user`，停用前后两个用户的数据目录标识一致。vc57 内嵌的原验收地址已不可达。

在线真机验收仍有缺项。待能使用具备可信 HTTPS 的隔离入口时，复测离线冷启后的会话及账号切换、注销和后台取消，并补齐相机实际拍摄后的临时文件检查、真实文件已存在的替换分支及第二设备验证。正式包需使用生产地址、同一发行签名并顺延 versionCode，另行检查实际包。

### 会话异常定向诊断

复核上次 K60 合成账号的隔离数据库审计。14:31:18 有一次成功轮换，随后直到 14:53:54 手动登录之间，没有刷新提交或重放事件。匹配的入口日志在设置显示「需重新登录」期间也没有收到刷新请求。现有记录可排除同一时段服务端已完成轮换的解释，无法区分入口故障、发出前网络失败和设备未触发刷新。

使用 vc57 对应的会话与 HTTP 客户端、可控网络故障和真实隔离 PostgreSQL 0016，核对六种分支。进程终止使用真实子进程和 `SIGKILL`，用受限文件模拟 SecureStore。后台事件由客户端生命周期触发器驱动。

| 场景 | 客户端与实际隔离服务结果 |
| --- | --- |
| 确认断网后冷启，恢复网络并重回前台 | 离线阶段保留凭据，恢复时仅一次刷新 200，监听器收到 `ready`。 |
| 旧会话已撤销 | 服务端刷新 401，客户端 `reauth`，有效会话 0。 |
| 上游入口 530，服务端未轮换 | 客户端 `offline`，不重放未知状态的凭据。服务端刷新审计计数为 0，手动登录后 `ready`。 |
| 服务端轮换 200 后丢失响应 | 服务端有一次刷新提交，客户端 `offline`，重启也不自动重放。 |
| 服务端轮换后、客户端接收之前强杀 | 磁盘保留 `rotating` 标记。冷启能读本机账号，新进程不重放。 |
| 刷新在途时退出 | 迟到的新会话被撤销，旧访问返回 401，本地状态为 `signed_out`。 |

六种场景的服务端重放计数均为零。以上结果未确认需要修改业务源码的会话竞态。原偶发现象仍需在固定入口上的 K60 复验。第二设备已启动，为 ARM64 AOSP Android 35 模拟器，使用虚拟场景相机与合成数据。

### 固定 Azure 入口和 vc58

[vc58 验收 APK](../../health-ai-app/artifacts/qingshiji-0.4.2-vc58-hosted-internal-acceptance.apk) 绑定 `https://48.216.241.101`，构建提交 `d2f300c3bc4ee52bbb3058e5afb3a6b3dffcc4a2`。大小 34,542,350 字节，SHA-256 `c6ad11bfacc4d57ec4c3dcaee0c2eaa7059e48cdc9f8824fc51bd7cb875a1060`。本地原发行 v2 签名校验通过，Manifest、两种备份规则、深链和开发组件检查均通过。首次 npm 启动失败发生在 Gradle 前，修复启动方式后成功生成一份 vc58。

K60 用户 12 的包安装请求被 MIUI 拒绝。获用户明确授权后经用户 0 原签名覆盖成功，随后回到用户 12。MIUI 覆盖时将机主 App 的启用标记重置为默认。发现后立即强制停止并重新设为 `disabled-user`。机主 App 未启动，安装前后机主及两个专用用户的 CE/DE 数据目录标识一致。安装后 K60 用户 12 启动仍可见旧测试账号的离线合成餐食。

AOSP Android 35 ARM64 模拟器在原签名 vc58 中登录 Azure 合成账号，通过 Expo CameraView 快门取得虚拟场景照片。本机记录标记 `camera`，16,305 字节，Azure 确认照片已持久化。保存后原生 `photo-temp` 无 `.jpg` 或 `.part`。通过 Android 照片选择器再选入合成 GPS 样本，保存后的 1,423,730 字节 JPEG 可完整解码且不含 GPS，原生暂存目录同样无原图或分片残留。

- K60 专用用户登录同一 Azure 合成账号后，从 AOSP 同步取得两条餐食。首次打开第二条餐食短暂显示照片不可用，下载完成后可打开完整照片。
- 两台设备分别实测断网、强制停止、冷启、回到前台并恢复联网。离线期间均保留两条餐食，Azure 未新增刷新审计。联网后分别增加 1 次刷新提交，重放计数仍为零。未复现 vc57 原入口下的持续手动重新登录现象。
- AOSP 使用一个已确认云备份的合成照片，构造本地状态缺失且原目标被不同内容占用的条件。限速打开详情时仍为 `missing`，在恢复未完成时强制停止。取消限速并重开后，Expo 生成不同路径下的有效副本。新文件 SHA-256 与原云图一致，已存在目标的内容未变，无遗留 `.part`。
- K60 和 AOSP 从同一餐食版本分别离线保存早餐、晚餐。离线期间服务端接受数保持 5、冲突数 0。K60 首先联网后接受数为 6。AOSP 随后联网，服务端保留 1 条冲突，接受数仍为 6。
- AOSP 从上述餐食删除单张照片，Azure 保留两条餐食，已确认照片从 2 张降到 1 张，分块从 9 个降到 1 个。K60 同步显示照片不可用，餐食和识别状态仍在。同一餐食随后从 AOSP 整条删除，Azure 保留 1 条有效餐食、1 条删除墓碑，K60 冷启只显示余下餐食。
- 用户准备无个人内容的测试画面后，K60 专用用户用物理快门实拍一张。相机在 16:20:55 连接，16:21:23 释放，测试照片在离线状态保存。恢复网络后健康记录同步元数据，Azure 没有新增照片备份或识别请求。EXIF/GPS 私有文件检查由 AOSP 完成。
- AOSP 退出主合成账号后登录第二合成账号，显示 0 条餐食，设备注册表保留两份独立数据集。暂停 Azure 的 Mock Worker 后，第二账号产生 1 条餐食、1 份照片备份和 1 个加密分块，识别任务处于 `queued` 且派发次数为 0。用当前密码从 App 注销后，任务为 `cancelled`，仍为 0 次派发。云端健康记录、照片备份、分块、AI 内容载荷和有效会话均归零。AOSP 只保留主账号数据集。恢复 Worker 后再次核对任务未派发。

vc58 的定向设备验收完成。机主 App 仍停用，K60 保留用户 12 的 vc58 及测试数据。Azure 固定 HTTPS 和 Mock Worker 保持运行，作为后续版本的隔离入口。

---

<a id="report-qingshi-0-4-3-release"></a>
## 轻食记 0.4.3 / vc61 发布验收

2026-11-26，冻结源码、回归、原签名及 K60 覆盖安装通过，0.4.3 / vc61 归档。机主旧餐食的差异已复核并按历史基线不足记录，不作为发布阻断项。

### APK

| 项目 | 值 |
| --- | --- |
| 版本 | 0.4.3 / vc61 |
| 源码 | `7abd0dd21febffd2ac0e64888adc7739315196e2` |
| 构建 | 本地 Gradle，`hosted-internal`，`com.aihealth.mvp`，`arm64-v8a` |
| 入口 | `https://47.76.54.27` |
| APK | [qingshiji-0.4.3-vc61-hosted-internal.apk](../../health-ai-app/artifacts/qingshiji-0.4.3-vc61-hosted-internal.apk) |
| 大小 | 34,611,001 字节 |
| APK SHA-256 | `d62ec50ea997da28e89780f1011def0249840e4f2ef7cbb9ff79f4887529f3c0` |
| 发行证书 SHA-256 | `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`，与 vc59、vc60 一致 |

从 Expo Credentials 只读下载原发行凭据后，对冻结的 unsigned APK 本地签名。Android APK v2/v3 签名、ZIP 完整性、16 KiB 对齐、Manifest 与生产 Bundle 均校验通过。签名前后的 Manifest 和 Hermes 字节码逐字节一致。发行 keystore 存于项目外的本机私有目录，密码已写入 macOS 钥匙串并通过回读，下载产生的临时明文凭据已清理。vc59、vc60 原归档保留。

### 回归结果

冻结源码执行完整 `npm run verify` 通过。类型检查、Lint、架构检查、敏感信息扫描、preview 和 hosted-internal 的生产 Bundle 审查全部通过。逻辑测试 961 通过，UI 测试 437 通过。逻辑套件的两项既有跳过为由主测试启动的子进程夹具，覆盖费用预算和授权重放。两项夹具分别以普通和单次请求模式显式复跑，共 4 项通过，0 跳过。此次验收沿用冻结提交的测试断言。

### K60 覆盖安装与真机回归

- 原签名从 vc59 覆盖至 vc61，Android 用户 0、11、12 的 CE / DE 数据目录 inode 均与安装前一致。设备实际安装 APK 的 SHA-256 与归档一致。未卸载、清除应用数据或重登机主账号。
- 专用 Android 用户 12 通过欢迎、登录与注册表单，实测软键盘开合、五步建档、年龄和身高体重标尺、BMI、营养目标确认、首页与底栏、饮食页以及「我的」和设置。
- 食谱列表滚动、搜索键盘、详情及返回列表通过。联网打开的食谱目录、封面和详情可在断网冷启后打开。AI 食谱输入框展开检查期间未发送提示词。
- 合成账号先开启健康同步，再单独确认照片云备份。取消照片授权后仍显示未开启。授权后断网保存合成餐食，可从饮食页重开，照片卡和原图可读。重连后会话恢复且显示已同步。另一独立会话拉到档案、目标、体重、餐食各一条，验证照片回执并分两块下载 298,932 字节，SHA-256 与云端清单一致。
- 机主仅在确认无活动网络时读取本机数据。已有健康档案及 2,500 kcal 目标可读。vc59 此前记录的 11 月 23 日旧餐食，本轮在 vc61 首页和饮食页均未显示，尚无法判断差异发生时间。未取得本次安装前的机主记录逐条基线，详见下方复核结论。

#### Android 系统冷启动

在同一 K60 专用用户上，每次先强制停止应用，再用 Launcher Intent 启动。下表是 `am start -W` 的系统 `TotalTime`，样本量较小。首页交互另外用实际触控复核，系统耗时不等同完整首页可交互时间。

| 条件 | vc59 样本（毫秒） | vc61 样本（毫秒） |
| --- | --- | --- |
| 联网 | 2740、1418 | 473、465、469 |
| 断网 | 754、394、465 | 501、575、500 |

断网中位数由 465 毫秒至 501 毫秒。合成账号建档后另一次断网系统冷启动为 507 毫秒，完整首页和本机目标可读。完整首页的阶段基线见 [冷启动专项](#report-qingshi-0-4-3-cold-start)。

### 机主历史餐食复核

- K60 时区为 Asia/Shanghai。完全断网下明确选中 11 月 23 日，首页和饮食页均未显示此前 vc59 核验时可见的 22:39 记录。饮食页进入当日后正常完成加载。9、10、11 月日历共有 91 个日期均没有「有记录」标记。该范围内没有其他可供逐条复核的机主餐食。
- 正式包禁用调试，Android 沙箱拒绝 ADB 读取账号数据库。界面没有删除历史或墓碑入口，因此原始行、关联照片和同步墓碑的实际存留无法直接确认。机主补充该餐食可能此前已主动删除。缺少本次覆盖前同账号逐条基线，当前证据不足以认定升级导致数据丢失或查询异常。
- 在专用用户 12 完全断网复验已有的 11 月 26 日 21:12 合成餐食。从饮食页打开详情和本机原图成功。未恢复、覆盖或清理机主数据，也未重新打包。K60 已返回机主用户，飞行模式开启、Wi-Fi 关闭且无活动默认网络。

功能写入只发生在此前的隔离合成账号验收中。香港生产与 `3b569ec` 候选未部署或修改，未发起真实 AI 请求，未 Push。

---

<a id="report-qingshi-0-4-3-cold-start"></a>
## 轻食记 0.4.3 Android 冷启动专项（2026-11-26）

### K60 对照

Android 15 Redmi K60，专用用户 12。基线取 `5785874`，优化取 `d807e1e`。两份独立诊断包共用同一个 Android 原生工程及 `com.aihealth.mvp.coldtest` 包名，使用内置 Release Hermes Bundle。为导入合成 SQLite 和照片，诊断包启用了 `run-as`。它与正式包签名、包名及可调试状态不同。联网使用现有 Azure HTTPS 和 Mock，断网启用飞行模式并关闭 Wi-Fi。两版使用相同合成账号、快照和设备；日常组 24 条有效餐食，大历史组 1,400 条有效餐食、3,080 个合成照片文件（含缩略图）和 321 条目录、16 份食谱详情及经摘要校验的封面。

每组 12 次，强停后使用 Android Launcher 的同类 MAIN/LAUNCHER Intent 冷启动。从设备接收启动命令计时；首页有真实快照后再等两帧作为可交互标记，并用触控复核。Android `am start -W` 的 `TotalTime` 仅作为系统首帧对照。P95 采用最近秩，该样本规模下等于该组最大值。

| 条件 | 基线中位数 / P95（秒） | 优化中位数 / P95（秒） |
| --- | ---: | ---: |
| 24 条餐食，联网 | 4.11 / 4.36 | 2.05 / 2.59 |
| 24 条餐食，断网 | 2.02 / 2.11 | 1.97 / 2.31 |
| 1,400 条餐食和食谱缓存，联网 | 4.15 / 4.68 | 2.02 / 2.18 |
| 1,400 条餐食和食谱缓存，断网 | 2.03 / 2.14 | 1.98 / 2.16 |

普通联网表格采用更换诊断包后的独立稳态复采组，12 次全部纳入。首次尝试的完整 12 次也保存在原始证据中，中位数 2.11 秒、P95 6.67 秒。最慢样本是诊断包覆盖后直接首启，耗时 6.67 秒，其中到 JS 开始已用 4.52 秒。普通断网中位数小幅下降，P95 随原生启动波动上升。

#### 联网普通组阶段耗时

| 阶段 | 基线中位数 / P95（毫秒） | 优化中位数 / P95（毫秒） |
| --- | ---: | ---: |
| 启动请求至 `Application.onCreate` | 345.5 / 398 | 341 / 413 |
| 原生应用初始化至 RN 开始加载 JS | 668.5 / 718 | 663.5 / 934 |
| Hermes Bundle 加载与求值 | 319 / 347 | 328.5 / 369 |
| SecureStore 读取 | 60 / 69 | 47 / 69 |
| SecureStore 返回到账号 SQLite 打开 | 2039.5 / 2245 | 29.5 / 38 |
| Token 刷新 HTTP | 1363.5 / 1537 | 1459.5 / 1728 |
| `/v1/me` HTTP | 608.5 / 665 | 609.5 / 874 |
| SQLite 打开 | 1.5 / 2 | 2 / 7 |
| SQLite 迁移检查 | 7 / 18 | 14.5 / 17 |
| 本地初始化及清理围栏检查 | 3 / 3 | 8 / 10 |
| 必要任务状态恢复 | 11 / 32 | 16 / 31 |
| 首页快照读取 | 52 / 58 | 38 / 51 |
| 快照发布到首页可交互 | 361.5 / 395 | 459 / 627 |
| 同步调度距首页可交互 | -415 / -390 | 946.5 / 1079 |

阶段会重叠。原生启动加 Bundle 仍约 1.3 秒。优化前 Token 刷新和账号资料请求串行挡在本地数据库之前；优化后仍完成两次校验，首个完整首页可先使用本机已验证归属的数据。新账号、未能验证本地归属的账号和明确撤销的账号继续走原认证边界。远端授权请求仍等待服务端恢复校验，重放围栏、撤销和代次处理保留。

大历史照片扫描在基线启动期间实际耗时约 140 毫秒。优化后只在首页提交后调度同步、AI 恢复及非关键文件维护，分别预留启动后的约 900、300 和 2,500 毫秒。延后前补足已持久化 reset 围栏的本地清理恢复，迁移、SQLite FULL、secure_delete、外键和照片校验沿用原实现。去掉托管启动前重复的欢迎页判断查询，把初始首页快照一次读齐。

所有计时启动样本均无食谱目录、详情或缓存统计读取。食谱库与缓存 IO 原已按页面启动，本轮进一步将食谱页面 JS 模块的求值推到首次进入。首页剩余时间主要在原生初始化与首屏 React 渲染。

K60 断网通过 Launcher Intent 进入完整首页（1979 毫秒），实际点按日历，随后由食谱页读出本地目录、详情及封面。首次食谱目录读取发生在启动后 11514 毫秒，照片扫描在首页标记后 2685 毫秒开始，耗时 205 毫秒。在同一进程恢复联网，观测到 Token 刷新及 `/v1/me` 均完成。

启用健康同步的独立 24 条合成数据验证中，首页在 2857 毫秒达到可交互，同步在 3802 毫秒启动，随后确认 `bootstrap_complete=1`、状态 `idle`、待发操作数 0。

### 回归与构建

- 干净源码快照通过 138 项定向逻辑测试、59 项 UI 测试、TypeScript、变更文件 ESLint 和架构检查。覆盖离线恢复、迟到撤销、鉴权阻断、未完成清理先于首屏、同步与食谱离线缓存。
- 单次本地 EAS 构建 `0.4.3 / vc60`。`d807e1eb8febdbb0aba671b7509f874b41515b1d`，`hosted-internal`，`com.aihealth.mvp`，`arm64-v8a`。发行 v2 签名与 vc59 相同，证书摘要 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`。
- APK 为 34,549,534 字节，SHA-256 `f28f09beb3a7962820749a2cbfc26e219dc76a891a2e68ec9cc897ad03d94058`。APK 元数据、签名、生产 HTTPS 地址及 Manifest 校验通过；包内没有诊断探针、隔离包名或 Azure 地址。Expo Doctor 19/20，锁定依赖有 5 项上游 patch 版本建议，本轮保持依赖版本。
- K60 正式安装保留 vc59，真机测量使用独立诊断包。vc59 归档及 `3b569ec` 后端候选 OCI 均通过原 SHA-256 复核。只使用合成账号、合成照片及 Mock，机主业务数据和香港生产配置未参与测试。

[原始阶段计时](../performance/evidence/cold-start-0.4.3-k60.json) · [原签名 vc60 APK](../../health-ai-app/artifacts/qingshiji-0.4.3-vc60-hosted-internal.apk)

---

<a id="report-apk-1-arm64-internal-build"></a>
## APK-1 Master ARM64 内部验收包构建报告

### 构建结论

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

### Git 与构建输入

- 分支为 `master`，HEAD 为 `3ab94731c1d92d35360badae5cf4b63619b19566`。
- `npm run verify` 在构建前通过。TypeScript 通过，Node 测试 528 项通过，Jest 31 个 suite 和 289 项测试通过，AST 架构检查通过，密钥扫描通过，生产 Metro Bundle 检查通过。
- ESLint 有 0 个 error 和 1 个既有 warning，位于 `__tests__/ui/records-injection.test.tsx:2:23`，提示 `screen` 未使用。
- `git diff --check` 通过。构建前没有源码或暂存区修改。
- `node_modules` 软链接仍指向 `/Users/initial512/Desktop/AI健康APP/health-ai-app/node_modules`。
- 原主 Worktree 未修改。原有未跟踪报告和 `moonlight-background.png` 删除状态保持原样。

### 构建配置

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

### APK 静态验收

- `apkanalyzer` 成功读取 APK，清单中的 applicationId、versionName 和 versionCode 与预期一致。
- `unzip -t` 检查通过，`apksigner verify` 通过。
- APK 内 21 个共享库全部位于 `lib/arm64-v8a/`，未发现 `x86`、`x86_64` 或 `armeabi-v7a`。
- 实际 APK Bundle source map 含 991 个来源。内部诊断页、原生测试页和照片原型页分别解析为 `internalDisabled.tsx`、`nativeTestDisabled.tsx` 和 `photoTempDisabled.tsx`。没有 `__tests__` 来源或诊断测试文案标记。
- 密钥扫描覆盖项目文件及从 APK 提取的 Bundle，共扫描 402 个文件，未发现疑似真实 DeepSeek Key。

### 签名与安装边界

本地 `release` variant 依据当前生成的 `android/app/build.gradle` 使用 `signingConfigs.debug`，APK 证书主体为 `CN=Android Debug`。本地 APK 证书指纹与 keystore 指纹一致。

本机连通的 Redmi K60（型号 `23013RK75C`，Android 15 / API 35）原先已安装 `com.aihealth.mvp` 0.3.1/17。读取其安装 APK 后，证书 SHA-256 与本次 APK 均为 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`。

已使用 `adb install -r` 更新安装并返回 `Success`。安装后再次读取设备 APK，`apkanalyzer` 确认包名、版本和证书指纹正确。系统保留了原 `firstInstallTime`（2026-11-07 15:00:52）和数据目录 `/data/user/0/com.aihealth.mvp`。没有卸载应用或清理数据。

历史留存的 0.2.3/8 APK 证书 SHA-256 为 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`，与本次 debug 证书不同，但它不是这台手机当时安装的 APK。本次覆盖更新安全性由实际设备已安装包的证书匹配确认。没有启动应用或执行 UI 测试。

### 工作区变更说明

本轮没有修改任何跟踪的业务代码或构建配置。Expo prebuild 在该项目中清理并重新生成 Git 忽略的 `android/` 目录，旧目录中残留的 `com.aihealth.mvp.dev`、0.2.1/18 APK 输出随旧生成目录移除。新目录按当前 preview 环境生成并成功构建。该旧输出不是本次交付物。

首次检查 EAS CLI 时 npm registry DNS 返回 `ENOTFOUND`。收到本地构建方式更正后立即停止临时 EAS CLI 获取流程，没有安装 EAS CLI，也没有执行远程 `eas build`。本地构建报告不含 EAS Build ID。

本报告保持未跟踪，没有创建提交或推送远程。APK 拷贝位于 `/private/tmp/apk-1-master-3ab94731-arm64-internal.apk`。


### 0.3.2 版本与签名后续

- `~/.codex-bot-runs/release/031/轻食记-0.3.1-vc17-release.apk` 与本报告中的 APK 是不同产物。该历史 release APK 使用证书 SHA-256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`。本报告产物使用 Android Debug 证书 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`。
- 连接的 Redmi K60 当前安装的是 0.3.1/17、`fac61745...` 签名的包，数据目录仍为 `/data/user/0/com.aihealth.mvp`。它不能直接更新为 `f14d413f...` 签名的包。
- 源码版本已改为 `0.3.2`，Android `versionCode` 改为 `18`，`package-lock.json` 和版本一致性测试同步更新。Expo 动态配置解析结果为 `com.aihealth.mvp`、0.3.2/18。
- 修改后 `npm run verify` 通过。Node 测试 528 项通过，Jest 31 个 suite / 289 项通过，TypeScript、架构检查、密钥扫描和生产 Bundle 检查均通过。ESLint 有 0 个错误和 1 个既有 warning。
- 用户随后明确授权使用历史 EAS 本地构建流程获取凭据。本次执行 `eas build --profile preview --platform android --local`；EAS 从 Expo 凭据服务读取远程 Android keystore，并在本机运行 Gradle。未使用 EAS 云构建器。
- 0.3.2/18 APK 已生成：`/private/tmp/apk-032-master-f14d.apk`。`apkanalyzer` 读取到 `com.aihealth.mvp`、0.3.2/18；APK v2 签名校验通过，证书 SHA-256 为 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`，与历史 0.3.1/17 release APK 的证书相同。APK 仅含 `arm64-v8a`，ZIP 完整性检查通过，大小 35,382,976 bytes，SHA-256 为 `35848c03fc11f925f5b6fad4c0d9f3926a02531c33f0349ef87315bae083bdcb`。
- 从 APK 提取的 Hermes Bundle 中未找到内部诊断页、原生测试页、照片原型页的独有 UI 文案；密钥扫描覆盖源码和提取 Bundle 共 403 个文件，未发现疑似真实 DeepSeek Key。`git diff --check` 通过。该本地构建没有 EAS 云端 Build ID。
- 本次没有安装 APK。此前读取到 Redmi K60 已安装版本仍由 `fac61745...` Android Debug 证书签名，不能直接覆盖为 `f14d413f...`。卸载再安装可能丢失应用本地数据，因此未卸载、未清数据，也未尝试强行覆盖。当前 ADB 服务启动失败，显示 USB 接口不可用；本轮真机安装结果为 UNVERIFIED。

---

<a id="report-product-baseline-0-3-17"></a>
## 轻食记产品基线：0.3.17

| 项目 | 值 |
|---|---|
| 基线日期 | 2026-11-10（Asia/Taipei） |
| 产品版本 | `0.3.17` / Android `versionCode 33` |
| 包名 | `com.aihealth.mvp` |
| 产品 | 轻食记（Android，ARM64-v8a） |

此文档记录 0.3.17 当前源码状态与最新内部 APK 的静态验收结果。版本实现以 `health-ai-app/package.json` 为准；工程进度与验收范围以仓库根目录 [`项目进度与交接.md`](../../项目进度与交接.md) 为准。0.3.17 尚未安装到真机，不代表正式商店发布批准。

### 1. 产品定位与目标用户

轻食记帮助希望简单记录日常饮食、了解参考营养摄入的 Android 用户，通过拍照或相册记录餐食，在用户自行配置 DeepSeek API Key 并主动触发识别后获取食物识别与营养估算。记录、照片、健康档案及已确认目标优先保存在本机。AI 结果用于参考，不是实测摄入、医疗诊断或处方。

目标用户是假设，尚未由正式用户研究验证：希望低负担记录饮食、能接受自行配置 AI API Key、并理解营养估算存在不确定性的普通成年用户。当前健康计划也有适用范围限制；不适用输入应显示为不支持或待补全，不强行生成目标。

### 2. 0.3.17 产品与 APK 基线

| 项目 | 值 |
|---|---|
| App | 轻食记 |
| `versionName` / `versionCode` | `0.3.17` / `33` |
| Android applicationId | `com.aihealth.mvp` |
| ABI | 仅 `arm64-v8a` |
| 构建类型 | EAS `preview` 本地 Release 构建，内部验收 APK |
| APK 文件 | ``轻食记-0.3.17-vc33-release-arm64.apk``（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.17-vc33-release-arm64.apk`） |
| APK 大小 | 35,467,296 bytes |
| APK SHA-256 | `173b6a79c216d9e55d46f01f358650595cd5c5f3612830a09432d0cf5e2c6580` |
| 签名证书 SHA-256 | `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e` |
| 构建提交 | `00271c0`（版本提交；完整构建证据见 APK 索引） |
| 单次请求测试包开关 | `singleRequest=false`；这是正式包配置，不是隔离内测包 |
| 静态检查 | `npm run verify` 和 `npm run verify:apk` 通过；APK 为 Release、不可调试、包名/版本/ABI/签名及构建 SHA 声明匹配 |

本次产物尚未安装到设备。覆盖升级、设备上的照片/Key/SQLite 数据保留、真机 UI 和真实 DeepSeek 行为均为 **UNVERIFIED**。0.3.2 的历史真机总体反馈只代表当时版本，不能外推到 0.3.17；历史记录见 [Android 构建与验收历史](ANDROID_RELEASE_HISTORY.md)。完整哈希与构建验收证据见 [Android APK 索引](ANDROID_APK_INDEX.md)。

该 APK 使用内部 `preview` profile；签名与历史同包内测 APK 一致，不等于商店发布审批或生产分发已经完成。

### 3. 当前已实现功能

以下范围以 `health-ai-app/src` 当前生产源码为依据。

| 功能 | 状态 | 实际范围 |
|---|---|---|
| 饮食拍照与相册选择 | 已实现 | 相机或相册输入可预览、取消、处理并保存；支持餐食补记与重拍路径。照片落入应用私有文件存储，不把原始临时 URI 当作永久记录路径。 |
| DeepSeek 食物识别 | 已实现 | 客户端调用 DeepSeek 视觉接口，校验结构化结果并显示识别状态。请求受 BYOK Key、主动任务的一次请求限制及重试安全检查约束。 |
| 餐食与照片保存 | 已实现 | 餐食、照片元数据、AI 任务和识别结果写入本地 SQLite/私有文件；支持记录详情、日期和餐次、编辑、删除与失败恢复。 |
| 首页当天摘要 | 已实现 | 按统计日读取餐食与可用营养估算、展示已确认目标；不完整结果不会作为完整摄入总量计算。 |
| 营养快照 | 部分实现 | 识别食物以餐食修订版本保存，包含估算营养、来源引用/版本及不确定性说明。当前生产写入主要是 `ai_fallback`；没有完整的权威食品数据库，存储字段不能解释为已建立可靠营养范围或临床级准确性。 |
| 每日目标 | 已实现 | 健康档案输入用于生成生活方式参考目标；需要用户明确确认后生效。修改档案不会静默替换已确认计划。 |
| 体重管理 | 部分实现 | 档案保存单个当前体重值，可用于 BMI 与目标估算。没有体重历史、趋势图或长期体重跟踪。 |
| 运动管理 | 未实现 | 原“运动”占位页和底部入口已由“食谱”替换，App 内没有运动记录入口。档案中的运动频率只是营养目标计算输入。 |
| 食谱 | 已实现（源码，未随 0.3.17 APK 发布，真机未验收） | 底部“食谱”入口：321 份食谱及封面随 App 发布（约 24 MB 图片；封面在导入时去掉原图统一的暖色底，带透明通道和柔和投影，桌面原图不变，去底需要 python3 + Pillow），离线可按名称搜索、按 10 个类别筛选、查看完整教程；详情页把教程整理成简介、用料（名称 / 用量）、还需准备、步骤和小贴士分卡显示，原文文字不丢（难度改为 5 个点）。教程是导入副本：去掉了外部参考链接、缺失的插图和无法显示的流程图，正文里的外链只保留文字；重新导入用 `health-ai-app/scripts/import-recipes.ts`。食谱仅供日常做饭参考，不判断是否适合用户的健康目标或疾病。没有收藏、购物清单，也不能从食谱创建饮食记录；没有在线食谱库或服务端。 |
| 食谱 AI 推荐 | 已实现（源码，真机与真实请求未验收） | 食谱页侧边圆形按钮打开面板，复用用户的 DeepSeek Key，按自然语言需求从本地食谱库推荐，每次最多 3 道并附理由；支持本次会话内连续追问。进入详情再返回时面板和对话保留，主动关闭面板即清除（对话只在内存）。AI 返回的标识必须能在本地目录找到，否则丢弃；没有可靠结果时不给推荐。数据边界见 §4。 |
| 每日总结 | 部分实现 | 首页有当日餐食与营养汇总；独立的每日回顾报告、自动总结与系统提醒尚未实现。 |
| 数据备份 | 未实现 | 没有完整的应用内导出、备份和恢复功能；Android 自动备份关闭。清除数据不构成备份方案。 |

### 4. BYOK 与隐私边界

- 用户自行提供 DeepSeek API Key；Key 存在设备 SecureStore，不写入业务 SQLite 或日志。
- 用户主动触发识别后，照片及必要请求内容会发送给 DeepSeek。BYOK 不代表没有第三方数据处理或费用。
- 0.3.17 的 `singleRequest=false` 表示 APK 没有启用隔离内测构建开关。当前 UI 的一次主动识别按一次请求执行，失败不会自动重试；用户可以手动再次触发。
- 最近的代码审查记录指出，目前没有独立持久化的整体 AI 使用授权、费用预算、暂停及撤销机制；该项被产品决策延期。Key 验证和单次请求限制不能替代整体授权。这是正式发布前仍需明确处理的产品风险，详见 [AI 请求安全历史](AI_REQUEST_SAFETY_HISTORY.md)。
- **食谱 AI 推荐的数据边界**：每次点“发送”即授权本次请求，不另弹确认框；面板内不显示发送内容和费用说明（2026-11-11 产品决定）；示例问法只会填入输入框，仍需用户自己点“发送”；这些说明只在隐私页“发送与费用”中提供。发送的只有用户输入的文字、本次会话此前的问答，以及食谱库的名称、类别、难度和原料文字；不发送图片、健康档案或饮食记录。每次授权在发送前写入本机 `recipe_ai_requests`（schema v11），只记时间、Key 实例、轮次、输入长度和结果类别，不保存输入与返回内容；清除数据时一并删除。一次授权最多一次请求，任何失败都不自动重试；未配置 Key、Key 未验证或已暂停、离线、清除数据期间不发送也不记授权；Key 无效或余额不足沿用识别队列的暂停规则。请求走同一个按包名选择的传输通道。含酒精的饮品只有用户明确要酒或点名时才会出现在推荐里（提示词约束加本地过滤）。
- 餐食数据库和照片存于本机，但不应称为数据库加密。完整备份与恢复策略未交付。
### 5. 当前已知限制

以下状态由截至 2026-11-10 的报告确认；更早的逐轮审查保留在历史合并册中。

1. **整体 AI 使用授权延期**：目前没有独立持久化的总开关、预算上限或撤销入口。
2. **追加照片不去重**：产品已接受识别到的候选全部并入；同一餐食换角度追加照片可能重复累计食物与营养。
3. **队列恢复需要用户操作**：进程中断后，排队任务保留在本地，但不会在启动/网络恢复时自动发送；用户需手动开始识别。
4. **没有完整备份与恢复功能**：Android 自动备份关闭。
5. **0.3.17 真机与真实 AI 未验收**：当前只完成自动化和 APK 静态验收；安装、覆盖升级、真实请求、设备 UI 排版与照片流程尚未验证。
6. **食谱与食谱 AI 推荐未在真机验收**：自动化测试覆盖了 321 份食谱与封面的导入、教程清理、搜索与筛选、详情返回、连续追问、推荐与本地目录匹配、酒类限制、无结果、缺少 Key、网络失败、不自动重试和授权记录。Android 真机上的界面与不同屏幕尺寸、离线资源加载、安装包体积变化，以及真实 DeepSeek 请求的推荐质量和费用，均为 **UNVERIFIED**。每次请求会带上整份食谱库文字（约 2 万字），实际 token 用量和费用未实测。
7. **内部构建不代表正式商店发布**：production 发布流程、升级链与正式发布验收仍需单独确认。
### 6. 正式发布限制

0.3.17 是内部 preview 产品基线，不是正式商店发布准入。正式发布前至少需要：

- 使用真实旧版本数据库验证当前 schema（最高 v10）的连续升级，覆盖已有餐食、照片、AI 任务、授权状态、迁移中断和重复迁移；合成数据库不替代真实旧库证据。
- 单独确认 production profile 的包名、ABI、R8 运行时、版本号和正式签名/升级兼容性。
- 确认生产照片、数据库备份/恢复、数据清理及用户隐私说明满足发布需要。
- **待办｜云同步撤回后的数据清理。** 当前撤回停止健康记录同步和照片备份，云端副本继续保留。正式上线前应明确撤回后的删除范围、依法保留的例外及备份到期规则，验证同账号设备停止传输和本机记录保全。
- **待办｜健康信息跨境合规。** 正式上线前独立确认中国香港接收方及其联系方式、必要性和处理依据、出境适用路径、个人信息保护影响评估及行权方式，核对旧版回执的覆盖范围。
- 评估上列延期技术债对发布风险的影响，并记录处理或延期结论。

### 7. 下一阶段：5 人、7 天真实用户测试

这是待执行验证计划；当前没有用户样本、数据或测试结果。按用户同意招募 5 人，持续 7 天，逐项记录：

| 验证问题 | 计划观察 |
|---|---|
| 首次配置是否顺利 | 完成率、退出步骤、需要协助的步骤 |
| 能否独立完成第一顿饮食记录 | 是否无需研究人员代操作完成拍照/选图、核对并保存 |
| 第二天是否主动再次打开 | 区分用户自发打开与提醒/研究人员提示后打开 |
| 是否愿意持续拍照记录 | 记录天数、记录频次与停止原因 |
| AI 识别是否足够可信 | 用户对名称/份量/营养估算的接受、修改和拒绝原因 |
| 是否因 BYOK 配置退出 | Key 配置步骤的退出点、理解困难与反馈；绝不记录完整 Key |

本轮只固化计划，不设未经用户确认的成功阈值，也不虚构结果。开始前应明确研究说明、数据最小化、用户撤回方式及 AI 请求可能产生的费用。

### 8. 历史材料与工程状态入口

当前工程分支、Worktree 和最近一次自动验证结果维护在仓库根目录的 [项目进度与交接](../../项目进度与交接.md)。架构、数据库、照片、AI 请求和阶段验收的精简历史见 [项目历史总结](PROJECT_HISTORY_SUMMARY.md)；原始审查与验收正文按主题收录在 [报告目录](REPORT_INDEX.md) 的合并册中。当前 APK 产物状态只在 [Android APK 索引](ANDROID_APK_INDEX.md) 维护。本文件是当前产品版本、功能边界、已知限制和发布条件的唯一版本基线。
