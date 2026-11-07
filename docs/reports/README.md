# 历史报告合并册索引

整理日期：**2026-11-07**。用途：索引历史合并报告与当前产品基线；**当前工程状态以根目录 [项目进度与交接.md](../../项目进度与交接.md) 为准，0.3.2 产品范围以 [PRODUCT_BASELINE.md](PRODUCT_BASELINE.md) 为准**。

## 当前产品基线

[PRODUCT_BASELINE.md](PRODUCT_BASELINE.md) 记录轻食记 0.3.2/18 的产品范围、内测 APK 哈希与证书、用户确认的总体真机验收、未实现功能、延期技术债、正式发布限制及下一阶段 5 人/7 天验证计划。具体未提供逐项证据的真机场景仍标记为未验证。

| 合并册 | 收录 | 时间范围 | 主题 |
|---|---:|---|---|
| [code-review-and-audit.md](code-review-and-audit.md) | 13 份 | 2026-10-29 – 2026-11-05 | 代码审查、安全审计、性能/死代码、依赖告警、队列授权专项 |
| [build-and-release.md](build-and-release.md) | 7 份 | 2026-10-29 – 2026-11-03 | EAS 云/本地构建、原生配置隔离试编译、发布门禁 |
| [test-and-acceptance.md](test-and-acceptance.md) | 8 份 | 2026-10-27 – 2026-11-03 | M0/M1-1/M1-2/月白/0.2.x 自动化与真机验收 |
| [stage-and-ui-changes.md](stage-and-ui-changes.md) | 8 份 | 2026-10-27 – 2026-11-03 | Round 4 波次、Wave 1 实施、UI 微调、Git 基线、项目清理 |
| [design-evolution.md](design-evolution.md) | 26 份（24 份已归档） | 2026-10-27 – 2026-11-02（部分原文未标日期） | 月白、round-5 探索、Oura 深色、Orea v3–v13 |

---

## 1. code-review-and-audit.md

**结论要点**：审计 Round1–R3 建立了版本唯一源、`.easignore`、`not_sent` 与逐任务授权边界，测试由 303 增至 313；四份 review 合并为 F01–F31 共 31 项并逐项给出处置，其中 F18「加索引」明确不做；R4 用 `node:sqlite` 实测确认数据库读路径不是瓶颈（5,000 餐亚毫秒），真正成本在 Keystore 读取与渲染层 JSON 解析；依赖 high/critical 归零但 moderate/low 未逐项验证；Wave1 字体门禁在系统改字体后仍可能误判恢复，自动付费恢复默认拒绝。

**收录原始报告**（均已归档）：
`CODE_AUDIT_FIX_ROUND1_REPORT.md`、`CODE_AUDIT_FIX_ROUND2_REPORT.md`、`CODE_AUDIT_FIX_ROUND3_REPORT.md`、`FULL_CODE_AUDIT_REPORT.md`、`CODE_REVIEW_PERF_AND_DEADCODE.md`、`CODE_REVIEW_PERF_BUG_DEADCODE_R2.md`、`CODE_REVIEW_R4.md`、`CODE_REVIEW_FIX_REPORT.md`、`WAVE1_QUEUE_AUTH_REVIEW.md`、`WAVE1_QUEUE_AUTH_FIX_REPORT.md`、`WAVE1_PREBUILD_REVIEW.md`、`WAVE1_D01_FIX_REPORT.md`、`DEPENDENCY_SECURITY_FIX_023_REPORT.md`

## 2. build-and-release.md

**结论要点**：0.2.0/5 云 preview 与隔离 native-test 包均 FINISHED，隔离包 `com.aihealth.mvp.nativeconfigtest` 无 INTERNET 权限；0.2.1/6 集成 preview 通过 243/243，但设备行为全部 NOT_TESTED；0.2.3/8 的云发布先因 Expo 兼容检查与 3 项 high advisory 被阻断，又因 `.git/index` 只读出现 `BLOCKED_GIT_COMMIT`，最终改由本地 `eas build --local` 产出可覆盖安装的 Release APK。相同 versionName/versionCode 存在多个快照，必须用 APK 哈希区分。

**收录原始报告**（均已归档）：
`WAVE1_EAS_BUILD_REPORT.md`、`WAVE1_NATIVE_CONFIG_REPORT.md`、`WAVE1_NATIVE_TEST_BUILD_REPORT.md`、`WAVE1_021_INTEGRATION_BUILD_REPORT.md`、`LOCAL_ANDROID_BUILD_023_REPORT.md`、`INTEGRATION_RELEASE_023_REPORT.md`、`RELEASE_023_BUILD_REPORT.md`

## 3. test-and-acceptance.md

**结论要点**：M1-1 执行 9 项全 PASS（T08 断网未测）；M1-2 执行 11 项全 PASS（T09 28 天复核未测）；月白 0.1.3 为 18 PASS / 2 FAIL（F-01 不可靠图片状态、F-02 2 倍字体 dock 遮挡）/ 6 NOT_TESTED；0.2.0 为 9 PASS / 0 FAIL / 8 NOT_TESTED；0.2.3 只有人工验收清单，会话中的「验收通过」是汇总反馈，不能扩展为逐项 PASS。自动化数字与真机结果分开记录。

**收录原始报告**（均已归档）：
`WAVE1_ANDROID_TEST_REPORT.md`、`M1_1_ANDROID_TEST_REPORT.md`、`M1_2_ANDROID_TEST_REPORT.md`、`ANDROID_MANUAL_ACCEPTANCE_023.md`、`M0_REPORT.md`、`M1_1_REPORT.md`、`M1_2_REPORT.md`、`MOONLIGHT_UI_ANDROID_TEST_REPORT.md`

## 4. stage-and-ui-changes.md

**结论要点**：Wave 1（0.2.0/5）代码完成、162/162 自动化通过，但未构建、未装机，17 项真机清单全部 NOT_TESTED；Round 4 计划共 7 个波次，迁移只加不改、失败单版本回滚、发版后修复前进；Git 基线已建 8 个标签、无远程，提交 B（忽略规则）待确认；2026-10-28 清理删除 54 个文件并通过 SHA-256 复核，2026-11-03 现行清理仅删除一个 90 字节的空 `package-lock.json`，D 类 876 项及 APK 候选仍待批准；Splash 底色 #FEF7EE，Android 12/16 冷启动仍 MANUAL_REQUIRED。

**收录原始报告**（均已归档）：
`WAVE1_IMPLEMENTATION_REPORT.md`、`ROUND4_IMPLEMENTATION_PLAN.md`、`GIT_BASELINE_PLAN.md`、`PROJECT_CLEANUP_REPORT.md`、`MOONLIGHT_UI_REPORT.md`、`HOME_NAV_UI_CHANGE_REPORT.md`、`PROFILE_UI_CHANGE_REPORT.md`、`SPLASH_SCREEN_OPTIMIZATION_REPORT.md`

## 5. design-evolution.md

**结论要点**：演进顺序为 月白 C 方案（round-2）→ round-3 玻璃精修并落地 → round-5 抹茶/蜜桃/香芋三方向探索（未选）→ Oura 深色 → Orea v3 起转浅色 → v4–v13 迭代；最终有效方向是 Orea 浅色健康 UI（浅蓝渐变、白卡、深蓝主文字、Nunito 数字、营养四色），月白玻璃与 Oura 深色均已退出；设计稿、截图与旧版本说明不能直接当当前规范。

**收录原始报告**：
`docs/design/round-2/README.md`（归档）、`docs/design/round-2/REFERENCE_AND_SKILLS.md`（归档）、`docs/design/round-3/README.md`（保留原位）、`docs/design/round-3/REVIEW.md`（保留原位）、`docs/design/round-5/README.md`、`QA_REPORT.md`、`REFERENCES.md`、`VISUAL_EXPLORATION.md`（归档）、`docs/ui-implementation/BACKGROUND_ASSET.md`、`SOURCE_REVIEW.md`、`TRAE_ACCEPTANCE.md`（归档）、`health-ai-app/docs/design/oura-redesign/REPORT.md`（归档）、`health-ai-app/docs/design/orea-redesign/REPORT.md` 及 `v3`–`v13` 各 `REPORT.md`（归档）。

---

## 保留在原位的权威文档（未移动、正文未改）

- 根目录：`README.md`、`项目进度与交接.md`、`AI健康管理App_MVP1.0_完整PRD_v3.4.md`、`AI健康管理App_MVP1.0_技术设计_v1.1.md`、`GLASS_TECH_EVALUATION.md`
- `docs/`：`DESIGN.md`、`design/README.md`、`design/SCREEN_SPEC.md`
- `docs/design/round-4/`：`IA_INTERACTION_SPEC.md`、`DESIGN_FREEZE.md`、`CHANGE_MAP.md`、`ROUND4_AUDIT.md`、`visual/VISUAL_SPEC.md`、`visual/BATCH-1.md` – `BATCH-4.md`
- `docs/design/round-3/`：`README.md`、`REVIEW.md`、`RN_IMPLEMENTATION.md`
- `health-ai-app/docs/nutrition-method.md`、`health-ai-app/.expo/README.md`、`health-ai-app/docs/design/orea-redesign/` 下的截图与渲染资源
- `.workbuddy/memory/`：未触碰

以上仅修正指向已归档报告的链接，未改正文结论。

## 归档清单

归档根：`../../_archive/md-cleanup-2026-11-05/`，保持原相对路径，可整体回滚。共 **60 份**：

- `health-ai-app/`（27 份）：`ANDROID_MANUAL_ACCEPTANCE_023.md`、`CODE_AUDIT_FIX_ROUND1/2/3_REPORT.md`、`CODE_REVIEW_FIX_REPORT.md`、`CODE_REVIEW_PERF_AND_DEADCODE.md`、`CODE_REVIEW_PERF_BUG_DEADCODE_R2.md`、`CODE_REVIEW_R4.md`、`DEPENDENCY_SECURITY_FIX_023_REPORT.md`、`FULL_CODE_AUDIT_REPORT.md`、`HOME_NAV_UI_CHANGE_REPORT.md`、`INTEGRATION_RELEASE_023_REPORT.md`、`LOCAL_ANDROID_BUILD_023_REPORT.md`、`M1_1_ANDROID_TEST_REPORT.md`、`M1_2_ANDROID_TEST_REPORT.md`、`PROFILE_UI_CHANGE_REPORT.md`、`RELEASE_023_BUILD_REPORT.md`、`SPLASH_SCREEN_OPTIMIZATION_REPORT.md`、`WAVE1_021_INTEGRATION_BUILD_REPORT.md`、`WAVE1_ANDROID_TEST_REPORT.md`、`WAVE1_D01_FIX_REPORT.md`、`WAVE1_EAS_BUILD_REPORT.md`、`WAVE1_NATIVE_CONFIG_REPORT.md`、`WAVE1_NATIVE_TEST_BUILD_REPORT.md`、`WAVE1_PREBUILD_REVIEW.md`、`WAVE1_QUEUE_AUTH_FIX_REPORT.md`、`WAVE1_QUEUE_AUTH_REVIEW.md`
- `docs/`（9 份）：`GIT_BASELINE_PLAN.md`、`M0_REPORT.md`、`M1_1_REPORT.md`、`M1_2_REPORT.md`、`MOONLIGHT_UI_ANDROID_TEST_REPORT.md`、`MOONLIGHT_UI_REPORT.md`、`PROJECT_CLEANUP_REPORT.md`、`ROUND4_IMPLEMENTATION_PLAN.md`、`WAVE1_IMPLEMENTATION_REPORT.md`
- `docs/ui-implementation/`（3 份）：`BACKGROUND_ASSET.md`、`SOURCE_REVIEW.md`、`TRAE_ACCEPTANCE.md`
- `docs/design/round-2/`（2 份）：`README.md`、`REFERENCE_AND_SKILLS.md`
- `docs/design/round-5/`（4 份）：`README.md`、`QA_REPORT.md`、`REFERENCES.md`、`VISUAL_EXPLORATION.md`
- `health-ai-app/docs/design/orea-redesign/`（14 份）：`REPORT.md`、`v3`–`v13` 各 `REPORT.md`（含 `v8.1`、`v8.2`）
- `health-ai-app/docs/design/oura-redesign/`（1 份）：`REPORT.md`

未发现空 Markdown 文件或内容完全重复的 Markdown 副本（`md5` 比对 0 组重复），因此没有额外垃圾需要归档。

## 待确认后可永久删除的候选

以下文件已归档，建议在确认一段时间内无人回溯后再删；理由均为「结论已被后续报告或合并册完整覆盖」：

1. `CODE_REVIEW_PERF_AND_DEADCODE.md`：首轮清单，其 4 项高危已由 R2 复核、31 项处置已进 `CODE_REVIEW_FIX_REPORT.md`，且该文测试口径（74 文件/8,790 行）与后续不一致。
2. `CODE_REVIEW_PERF_BUG_DEADCODE_R2.md`：中间轮，新增 P1/P2 已并入 FIX 报告的 31 项台账与 R4 复查。
3. `RELEASE_023_BUILD_REPORT.md`：仅记录 `BLOCKED_GIT_COMMIT`、无任何构建产物；0.2.3 实际交付已由 `LOCAL_ANDROID_BUILD_023_REPORT.md` 覆盖。
4. `docs/ui-implementation/TRAE_ACCEPTANCE.md`：交给 TRAE 执行的验收任务清单，未执行、无结果；0.1.3 实机结果已在 `test-and-acceptance.md`，0.2.3 有独立人工清单。
5. `docs/design/round-2/REFERENCE_AND_SKILLS.md`：过程性参考分析与 Skill 理由，设计结论已入 `design-evolution.md`。

不建议删除：`ANDROID_MANUAL_ACCEPTANCE_023.md`（仍是未执行的验收模板）、`orea-redesign/v*` 各版本报告（截图与版本上下文唯一对应，目录说明明确要求核实唯一性）、`GIT_BASELINE_PLAN.md`（提交 B 等约束仍可能被引用）。

## 维护约定

- 新增一次性过程报告优先追加到对应合并册的相应章节，不再在根目录新建零散报告。
- 合并册记录历史事实与当时口径，不随当前实现改写；当前状态一律写进 `项目进度与交接.md`。
- 归档材料含个人路径、设备日志或健康数据截图时，归档不等于脱敏，不得公开或提交到远程。
