# M1-1 首页健康仪表盘交付记录

日期：2026-10-27（Asia/Shanghai）。依据：PRD V3.3 §3.1/3.3/5.5/6/9、技术设计 V1.0 §4/5/6。范围只含首页与必需的数据读取；未开发建档、营养库、趋势、报告或备份模块。

## M0 冻结

- 原提交 `53b65d3`，冻结提交 `629a36f`，标签 `m0-baseline-2026-10-27`。开始时工作区干净；未丢弃修改。
- Mac 重跑 verify：65/65；expo-doctor：20/20。证据见 `health-ai-app/docs/evidence/m0-mac-*`。
- 用户确认历史 APK 已真机测试；本轮另通过 EAS API 查证原 preview 构建 `82945b38-570a-468a-a466-73a56d9eef77` 为 FINISHED（0.0.1 / 1）。没有据此推断真实 API / EXIF / 断网恢复等所有项目均已逐项通过。
- 高危依赖未解决：审计 4 high、0 critical；两个根因涉及 node-forge 和 zod，影响 Expo 工具链。未执行 audit fix --force、未改变依赖版本。详见 M0_REPORT.md。

## 功能和数据规则

- 默认打开中文首页，显示统计日、今日估算热量及范围、已确认目标、参考剩余、蛋白质/脂肪/碳水和进度、真实餐食概览与缩略图。支持系统深色、按钮读屏标签、加载、无记录、失败重试、待识别/处理中/失败、待完善状态。
- 首页拍照/相册 → 原 M0 图片私有落盘 → SQLite 创建记录与任务 → 原 DeepSeek 队列；没有替换 M0 识别模型或绕过安全存储。选图后可预览、保存、取消；提交成功回显本地保存状态。
- M0 工具全部保留在「AI 与诊断」：Key 管理、队列/取消/重排、JSON/超时、并发提交、自检/日志及原记录操作。
- 首页删除记录前确认，复用 M0 删除用例；保存、删除、队列完成、返回首页立即重读；前台处理中每 2 秒、其他时候每 30 秒读取，涵盖跨 04:00 统计日和其他 SQLite 修改。旧刷新结果不覆盖较新请求。
- 单个串行事务查询当日全部有效餐食，不受 M0 工具 50 条列表上限影响；照片和任务使用子查询，避免联表倍增。按持久化 statistics_date 归属，不用识别完成时间改日期。
- 仅 completed 餐食中 active、来源完整、revision 一致、数值合法的 food_items 快照计入；待确认/失败/处理中/已删除/过期快照不计入。逐项精确相加后在 UI 取整，宏量保留一位。
- 无餐食时摄入为 0；有餐食但无有效营养时显示未知，绝不把未知当零。部分估算显示不完整，剩余暂不计算。目标仅选已确认且生效的最新计划；无计划不填默认目标。进度显示封顶 100%，实际摄入不截断；范围跨越目标时不判断超标。

## 明确的能力边界

**这次交付的是首页展示、SQLite 读取与聚合能力，并非完整营养生成闭环。** 原 M0 的结果只有食物名与份量线索，没有合法营养快照，也没有健康档案生成的目标。本次迁移不植入任何示例记录、食品或目标；现有 M0 用户会看到“热量待估算 / 目标未设置”。

数字路径使用真实 SQLite 引擎和仅存在于测试目录的合成快照验证。正式 App 需后续营养库/确定性计算引擎写入带来源的 FoodItem 快照、建档模块写入已确认 NutritionPlan，才会显示对应数值。这些模块超出本轮首页范围，未宣称已完成；本轮没有新增餐食编辑页面。

## 修改文件

| 文件 | 作用 |
|---|---|
| `M0_REPORT.md`、根 `.gitignore/.easignore`、App `.gitignore/.easignore`、`docs/evidence/m0-mac-*` | M0 冻结报告、安全忽略、验证与审计证据 |
| `health-ai-app/App.tsx` | 首页接入、刷新/错误状态、拍照预览、保留 M0 工具 |
| `src/features/dashboard/HomeDashboard.tsx` | 首页卡片、营养进度、记录、状态及深浅色 |
| `src/domain/dashboard/dashboard.ts` | 纯聚合、完整性、剩余与进度规则 |
| `src/infrastructure/persistence/dashboardRepository.ts` | 一致性 SQLite 读取、目标生效、来源与 revision 筛选 |
| `src/infrastructure/persistence/migrations.ts` | 仅追加 v2：food_items、nutrition_plans 及约束/索引；v1 原 SQL 不变 |
| `__tests__/dashboard.test.ts` | 13 项首页及升级测试 |
| `app.json`、`package.json`、`package-lock.json` | App 名称与版本 0.1.1 / Android versionCode 2；依赖版本不变 |
| `docs/evidence/m1-1-*`、本报告 | 验证、打包、归档及 EAS 构建证据 |

## 验证与尚未验证

| 检查 | 实际结果 | 证据 |
|---|---|---|
| npm run verify | exit 0，78/78（原 65 + 新 13）、TypeScript/lint/密钥扫描通过 | docs/evidence/m1-1-verify.log |
| npx expo-doctor | exit 0，20/20 | docs/evidence/m1-1-expo-doctor.log |
| Android Metro/Hermes export | exit 0，711 modules | docs/evidence/m1-1-android-export.log；不是本地 APK 构建 |
| SQLite v1 → v2 / 重启幂等 / 原餐食保留 | 自动化通过 | dashboard.test.ts |
| 修改快照/跨日归属/删除重查、超过 50 餐、多照片不倍增、目标生效、缺失/异常营养 | 自动化通过 | dashboard.test.ts |
| EAS 上传归档 | 修复后实际检查 44 个非 Git 元数据文件，33 个生产输入逐文件哈希一致，无缺失或敏感路径；monorepo 根 .easignore 生效 | docs/evidence/m1-1-archive-check.json |
| EAS preview Android APK | **FINISHED**，0.1.1 / 2，构建 e339b0b1-80d3-491b-8cc0-80c78c32f8b5 | docs/evidence/m1-1-eas-build.json |
| 本轮首页原生布局、系统相机交互、深色/字体放大/读屏、覆盖安装保留真实设备数据 | **未真机执行** | 需安装本轮 APK 验收 |
| 本轮真实 DeepSeek API/模型质量、区间覆盖率 | **未执行** | 不使用替身测试替代 API 验收 |

过程中修正了测试夹具的 ID 断言笔误和 TypeScript 数组索引检查后全量重跑通过；没有因此修改 M0 核心用例。没有新增依赖或权限。根目录没有 package.json，全部正式验证日志来自 health-ai-app/。

## 数据迁移与回滚

迁移 v2 只新增表，不改写现有餐食、照片、任务和 Key；新表初始为空。将来修改营养快照时须在同一事务更新餐食 revision 和所有当前快照的 meal_revision，避免旧快照入账。已删除食物不计入。

代码回滚可基于 M0 标签另建分支，不使用 reset --hard；测试 APK 使用原包名/签名以便升级。不要卸载 App 或清除数据来回滚；Android 版本降级需要单独规划。v2 是增量表，未经备份与真机验证不做降级删除迁移。

## EAS preview 云构建

本轮采用原 Expo 项目 b471d863-d2f8-4935-a344-57b99d0b343c / initial512s-team，preview/internal/APK，版本 0.1.1 / 2，包名 com.aihealth.mvp。仅使用 EAS 云端 Android 构建，不安装 Android Studio 或模拟器。

最终重试构建 `e339b0b1-80d3-491b-8cc0-80c78c32f8b5`，源码提交 `43d9d68317efd76a2b1c48569267eef9b1ee07b9`。云端使用已有 Android Keystore 配置，上传 373 KB，没有 EAS preview 环境变量注入。最终状态 **FINISHED**，于 2026-10-27 15:56:46（Asia/Shanghai）完成。完整结果见 `health-ai-app/docs/evidence/m1-1-eas-build.json`。

构建页面：https://expo.dev/accounts/initial512s-team/projects/app/builds/e339b0b1-80d3-491b-8cc0-80c78c32f8b5

APK 下载：https://expo.dev/artifacts/eas/BMsgQU04VN08BWM224x6b48-wKd94f6CJywoDPeIN2E.apk

真机待验收清单（本轮未执行）：覆盖安装后旧记录/Key 保留；首页空态及营养待完善；拍照预览/取消/保存；识别中到完成的状态更新；删除确认和合计刷新；离线拍照保存和恢复网络补做；系统深色、大字体与读屏。没有有效营养快照和目标的设备，预期显示未知/未设置，不预期显示虚构数字。

### 首次云构建失败与修复

构建 f311ac85-796d-4462-9364-6e26b95ab305 在 EAGER_BUNDLE 阶段失败：找不到 `src/infrastructure/photos/photoStore.ts`。本轮新增的 `photos/` 忽略模式误排除了同名生产源码目录。本地 bundle 通过不足以发现上传归档缺文件。现将照片/备份/导出忽略规则锚定到仓库与 App 根目录的本地数据目录，保留 `src/infrastructure/photos/` 源码；增加归档与工作区全部生产源码逐文件哈希比较，避免再次遗漏。没有改动 M0 图片处理逻辑。
