# 报告目录与维护规则

更新日期：2026-11-28（Asia/Shanghai）

本目录只保留当前权威文档、历史摘要、主题合并册和少量独立专项。合并册保留原报告正文、标题层级、来源文件名和固定锚点；报告中的旧结论只代表其历史时点，当前状态以项目进度、产品基线和 APK 索引为准。

## 1. 当前权威入口

| 用途 | 文档 | 维护范围 |
|---|---|---|
| 当前工程状态 | [项目进度与交接](../../项目进度与交接.md) | 当前快照、最近 6 次构建、当前验证和待办。 |
| 当前产品与发布边界 | [PRODUCT_BASELINE.md](PRODUCT_BASELINE.md) | 当前版本、功能边界、隐私限制和发布条件。 |
| APK 产物 | [ANDROID_APK_INDEX.md](ANDROID_APK_INDEX.md) | 当前及历史 APK 的路径、哈希、签名和设备状态。 |
| 项目总导航 | [README.md](../../README.md) | 文档入口、工程结构、开发、验证和费用边界。 |

## 2. 历史摘要与主题合并册

| 文档 | 收录范围 |
|---|---|
| [PROJECT_HISTORY_SUMMARY.md](PROJECT_HISTORY_SUMMARY.md) | 架构、数据、安全和关键交付的精简历史摘要。 |
| [ENGINEERING_REVIEW_HISTORY.md](ENGINEERING_REVIEW_HISTORY.md) | 代码审查、全库审计、性能专项及整改复核。 |
| [AI_REQUEST_SAFETY_HISTORY.md](AI_REQUEST_SAFETY_HISTORY.md) | AI 费用授权、单次请求、重试安全及缺陷记录。 |
| [ANDROID_RELEASE_HISTORY.md](ANDROID_RELEASE_HISTORY.md) | APK 构建、Android 验收、版本发布和历史产品基线。 |
| [FEATURE_DELIVERY_HISTORY.md](FEATURE_DELIVERY_HISTORY.md) | FOOD、UX 和识别流程的设计、实现与修复。 |
| [ARCHITECTURE_HISTORY.md](ARCHITECTURE_HISTORY.md) | B4、C、D 架构整改及对应审计和验收。 |
| [BACKEND_MIGRATION_HISTORY.md](BACKEND_MIGRATION_HISTORY.md) | 后端迁移、香港部署、托管接入及真实 AI 联调。 |

每册开头均有来源报告目录，可按原文件名搜索。原报告间的本地链接已改为相应文件或小节锚点；历史测试结果不能外推为当前结论。

## 3. 独立专项、计划与证据

| 内容 | 保留原因 |
|---|---|
| [QINGSHI_VC63_BACKEND_READINESS.md](QINGSHI_VC63_BACKEND_READINESS.md) | 仍承接当前香港生产、K60 和 vc65 的锚点引用。 |
| [2026-11-24-EXIF-GPS-真机验证.md](2026-11-24-EXIF-GPS-真机验证.md) | 与图片和真机结果共同构成专项证据。 |
| [FOOD_100_DATASET_PREPARATION.md](FOOD_100_DATASET_PREPARATION.md) | 独立的数据集准备资料。 |
| [后端迁移实施计划](../backend-migration/implementation-plan.md)、[账号设计](../backend-migration/M2-A-auth-design.md)、[真实探针计划](../backend-migration/M3-B1-probe-plan.md) | 计划或设计资料，不按历史报告删除。 |
| `docs/performance/evidence-*/`、`docs/backend-migration/evidence/` | 独立审查、复验、日志、补丁和截图的证据包，保持原目录。 |
| `backend/ops/`、`backend/validation-evidence/`、`health-ai-app/artifacts/` | 运维手册、验证证据和构建产物，本轮不清理。 |

## 4. 文档维护规范

- 当前状态只更新项目进度、产品基线或 APK 索引，不回写历史报告制造“当前结论”。
- 新历史报告按主题并入对应合并册，登记原文件名和固定锚点；项目历史摘要只保留长期决策，不拼接完整原稿。
- 日期写作 `YYYY-MM-DD`，版本写作 `X.Y.Z / vcN`，提交引用使用 7 位短哈希。
- 自动化测试、Android 真机、生产环境和真实 AI 是不同证据层，不得互相替代。
- 合并正文只允许调整标题层级、相对链接、来源说明和锚点；哈希、金额、Token、测试数量及证据范围必须保留。
- 删除重复原稿前，必须完成正文收录、全仓库改链和链接复检；不得仅按“零入链”删除。
- 图片、日志、补丁、数据库和验证产物不属于 Markdown 去重范围，须单独审批后处理。
