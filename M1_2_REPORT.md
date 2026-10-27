# M1-2 用户健康建档与个性化营养目标交付记录

日期：2026-10-27（Asia/Shanghai）。需求依据：PRD V3.3 §4.1/4.5/6/9、技术设计 V1.0 §4/6，以及本轮 M1-2 任务指令。

## 当前交付状态

- **已实现**：中文健康建档、跳过/补充/修改、本机档案、离线估算、草稿预览、明确确认生效、计划版本及审计输入、首页目标集成、28 天 App 内复核提示与保持/更新流程。
- **自动化通过**：110/110（原 78 项 + 新 32 项），TypeScript、ESLint、密钥扫描通过；Expo SDK 依赖匹配；Expo Doctor 20/20。
- **云构建完成**：FINISHED，0.1.2 / versionCode 3，Build ID `bcb14e38-cb6c-44b8-9579-da56c49c5558`，源码 `9ec52dd`。
- **尚待 TRAE 真机测试**：本轮没有操作真实设备、卸载 App 或清除用户数据。不能把自动化或 APK 构建通过写成真机通过。

## 开发前检查与保护

M0 基线仍为 `629a36f`，保留原标签。M1-1 为 0.1.1/2，已有真实 Android 验收报告位于 `health-ai-app/M1_1_ANDROID_TEST_REPORT.md`。报告实际执行 9 项、9 PASS，T08 仍为 NOT_TESTED / P1；未将其标记通过。

开始时存在未跟踪的该真机报告与 `docs/evidence/m1-1-device/`。本轮原样保留，不混入提交、不复制真实设备记录到 M1-2 证据。EAS 根忽略规则额外排除报告文件，原始证据目录也始终排除上传；不在本轮上传设备截图或日志。

复用已有 v2 `nutrition_plans`、首页 `NutritionTarget`、`loadDashboard`、SQLite 串行事务和 SecureStore。没有新建第二套目标表，没有新依赖或权限，没有更换 EAS 项目、包名或签名。

## 功能说明

首次没有档案且尚未跳过时进入建档，可随时“稍后建档，先去拍照记录”；跳过标记持久化。首页提供稳定的档案入口。表单主动收集年龄（周岁）、身高 cm、当前体重 kg、活动水平、体重目标、公式所需男/女生理参数和必要适用性声明。除 PRD 默认的健康维持目标外，未默认填充任何用户资料。

无效值禁止保存；缺失值允许保存为不完整档案。年龄/身高/体重及枚举校验、缺失字段提示、特殊人群限制和本地读写失败提示完整保留。资料只进入本机 SQLite，不进入日志、证据或 DeepSeek 请求；原拍照识别仍只使用既有图片任务。

“保存档案”不改变计划。“预览目标”保存 confirmed_at=NULL 的草稿。“确认并启用”才分配递增版本、确认/生效时间并更新首页。返回修改或返回首页不会确认草稿。档案改动使旧草稿无法确认；两个竞争草稿只有首个可确认，重复确认同一计划幂等。

新档案有效但未确认目标时，原计划继续生效并提示资料已变；档案不完整/不适用时，旧计划历史保留而首页暂时隐藏。无档案时不展示个人目标。没有合法食品快照的餐食摄入仍为“待估算”，目标绝不充当实际摄入。

## 营养公式、来源、边界

完整可审计方法见 `health-ai-app/docs/nutrition-method.md`，版本 `mifflin-pal-amdr-v1`。

| 项目 | 实现 |
|---|---|
| 静息能量 REE | 10×体重kg + 6.25×身高cm − 5×年龄周岁 + s；男性参数 +5，女性参数 −161 |
| 活动调整 | PAL 1.4 / 1.6 / 1.8 / 2.0，由用户选择全天整体活动档位 |
| 目标 | 维持 REE×PAL；减脂 ×0.9；增重 ×1.1 |
| 宏量 | 蛋白质 kcal×20%÷4，脂肪 kcal×30%÷9，碳水 kcal×50%÷4 |
| 舍入 | 热量至 10 kcal，宏量至 0.1 g，内部中间结果不提前截断 |

依据：[Mifflin–St Jeor 原始研究](https://pubmed.ncbi.nlm.nih.gov/2305711/)、[EFSA DRV 报告](https://www.efsa.europa.eu/sites/default/files/2017_09_DRVs_summary_report.pdf)、[Health Canada 成人宏量参考](https://www.canada.ca/en/health-canada/services/food-nutrition/healthy-eating/dietary-reference-intakes/tables/reference-values-macronutrients.html)。本轮没有声称这些外部资料验证了本 App 个体准确性。

±10% 与以下保守限制是产品策略，不能当作医学处方或安全保证：只为 19–64 岁普通成人生成目标；特殊情况/不确定/公式参数不适用时拒绝。BMI 18.5 至小于 40，BMI<25 不提供减脂限制，BMI≥25 不提供增重盈余；不推断体脂率，不把产品边界称为中国肥胖诊断标准。

结果低于男性参数 1500 / 女性参数 1200 kcal、低于自身 REE 或高于 4000 kcal 时拒绝估算，不默默裁剪。表单工程范围年龄 1–120 整数、身高 100–250 cm、体重 25–350 kg；可保存不适用资料，但不能确认不可靠目标。未对本 App 中国用户做个体准确性校准。

## 28 天复核

基于已确认计划的 UTC `confirmed_at + 28×24h`，不依赖精确后台任务。首页及档案概览均在前台每 30 秒及恢复时刷新；不覆盖正在编辑的表单，到期后显示一个稳定提示；长时间不打开、跨日或反复进入不会自动写新目标或补造多条计划。

“保持原目标”也需预览并点击确认，数值相同的新版本连接旧计划，确认时间重新开始下一个周期。若档案已变化，则须基于新资料重算和确认。没有连续体重趋势数据时不提供自动趋势调整。

时钟回拨会提示异常，不提前复核，不允许时间倒序保存或确认；首页不因回拨而回退至更旧的 v3 计划。没有新增通知权限/后台触发器，仅 App 内提示。

## SQLite v3 迁移与一致性

仅追加 migration 3，v1/v2 SQL 不变。新增 `health_profiles` 单用户本机档案及 revision、声明输入 JSON、适用状态、更新时间；在现有 `nutrition_plans` 追加 profile_revision、input_json、calculation_json、version、previous_plan_id、created_at、confirmation_kind 和必要索引。旧数据新字段允许 NULL，原行不改写。

计划输入快照包含年龄/单位/活动/目标/适用声明和公式参数；calculation_json 保存中间结果、目标系数和方法版本。历史计划均保留在数据库；界面展示最近 20 份。profile_revision 与输入快照共同用于确认事务的一致性校验，不用更新当前档案去改写历史输入。

保存、预览、确认分别使用现有 BEGIN IMMEDIATE 串行事务。确认事务重新校验当前档案 revision、输入、方法、计算结果、上个计划 ID 与时钟，再写入版本和生效状态。故障注入测试验证中途失败整笔回滚，不留下半份档案或半个确认计划。

没有写入既有 meals / food_items / meal_photos / ai_jobs，也没有读写用户 Key。M0 和 M1-1 直接升级及重复执行迁移的路径有真实 Node SQLite 测试。

## 修改文件清单

| 文件 | 作用 |
|---|---|
| `health-ai-app/src/domain/health/nutritionPlan.ts` | 纯函数校验、适用边界、REE/PAL/宏量与 28 天计算 |
| `health-ai-app/src/infrastructure/persistence/healthRepository.ts` | 档案持久化、草稿/确认、审计、版本与冲突/回拨保护 |
| `health-ai-app/src/infrastructure/persistence/migrations.ts` | 追加 v3，保留旧迁移 |
| `health-ai-app/src/infrastructure/persistence/dashboardRepository.ts` | 有效档案前提、最新已确认目标及回拨行为 |
| `health-ai-app/src/features/health/HealthProfileScreen.tsx` | 中文建档、概览、目标预览确认、复核卡片、深浅色和按钮读屏属性 |
| `health-ai-app/App.tsx` | 首次引导、档案入口、首页刷新；保留拍照及 M0 诊断 |
| `health-ai-app/__tests__/health.test.ts` | 新增 32 项纯计算、真实 SQLite 持久化、迁移与事务测试 |
| `health-ai-app/__tests__/dashboard.test.ts` | 原测试保留，目标夹具补合法档案，INSERT 指定旧列，迁移断言适配最新版本 |
| `health-ai-app/docs/nutrition-method.md` | 方法、来源、工程边界、适用性与限制 |
| `health-ai-app/app.json`、`package.json`、`package-lock.json` | 0.1.2 / 3；依赖版本保持不变 |
| 根 `.easignore` | 排除含设备信息的报告，不上传本地真机资料 |
| `health-ai-app/docs/evidence/m1-2-*`、本报告 | 本轮自动化、兼容性、归档和云构建证据 |

## 自动化及工程检查

| 检查 | 实际结果 | 证据 |
|---|---|---|
| npm run verify | exit 0，110 tests / 110 pass / 0 fail；类型、lint、密钥扫描通过 | docs/evidence/m1-2-verify.log |
| npx expo install --check | exit 0，Dependencies are up to date | docs/evidence/m1-2-expo-install-check.log |
| npx expo-doctor | exit 0，20/20 | docs/evidence/m1-2-expo-doctor.log |
| 上传归档完整性、敏感排除 | 通过：46 个归档文件、36 个生产输入逐文件哈希一致，无敏感或本地证据路径 | docs/evidence/m1-2-archive-check.json |
| EAS preview Android | FINISHED，0.1.2 / 3，完成于 2026-10-27 17:28:03（Asia/Shanghai） | docs/evidence/m1-2-eas-build.json |

新增测试覆盖输入/单位/独立公式基准、缺失参数、特殊人群与越界、活动水平、三个目标、未确认与确认生效、版本历史、并发/重复/过期操作、时钟变化、28 天保持和更新、跨日及重启、v2→v3、回滚、原数据与 Key 不变。全部为独立构造的合成数据，不读取手机用户资料。

过程中修正了 TypeScript 禁用参数属性写法；旧测试中的无列名 INSERT 因追加字段需改成显式旧列列表，同时更新迁移目标断言。未删减已有测试或减少原断言。网络检查首次自动审批超时，重试后正常执行；不影响实际检查结果。

## 遗留事项与回滚

- **T08 离线保存/恢复：P1，仍未真机执行。** 不开启飞行模式或以其他方式改变用户网络来擅自补测。
- 既有 **4 high** 依赖问题保留（见 M0 审计）；本轮依赖版本未变，未执行强制修复，未将旧审计结果写成已解决。本轮未重新执行 npm audit。
- 目标是离线参考估算，不是精确测量；活动自报、公式人群差异及产品策略尚待真实使用评估。特殊健康状态不支持通用目标。
- 本轮不实现食品营养库、食物营养快照生成、体重趋势、AI 日报、云同步或通知后台。无有效食品快照时摄入继续未知。
- 新建档与目标模块的原生布局、键盘/返回键、读屏、覆盖安装持久化均尚待真机验收。
- 回滚保留 Git 历史，通过另建分支/新提交处理；不 reset --hard，不做 DROP/清库降级迁移。v3 是增量迁移，Android 版本降级与数据库降级须另行规划，不能靠卸载清数据回滚。

## TRAE 真机验收清单（本轮全部待执行）

1. 用 0.1.2/3 APK 覆盖安装原 App；禁止卸载/pm clear。核对旧餐食、图片、队列及已保存 Key 保留，记录版本和构建 ID。
2. 首次建档页可以跳过，跳过后拍照/相册仍可用；重启不反复强制建档，首页档案入口可补建。
3. 检查空白/非数值/小数年龄/越界错误，必要的生理参数及适用声明未选时不能生成目标。仅使用测试者明确授权的合成档案，不输出实际用户健康数据到日志。
4. 对一组独立合成资料离线算目标，核对确认页热量/宏量/来源/限制，返回修改或退出不能激活草稿；点击确认后首页目标刷新，摄入仍不被目标替代。
5. 修改有效档案并仅保存，原计划保留；重新计算仍未生效，确认后产生新版本及历史。重复点击确认不多建计划。
6. 缺失/19 岁以下/65 岁以上/特殊情况/不适用参数只保存资料不生成目标，确认按钮不能绕过限制；如有旧目标则首页隐藏而历史仍可看。
7. 杀进程、重启、跨统计日后档案、草稿和已确认计划仍在。校验升级 v2→v3 无异常，原 DeepSeek 拍照识别不受影响（控制调用费用）。
8. 在独立测试环境或测试者允许的时间设置下检查 28 天到期、长时间未打开、重复进入、保持原目标、更新计划及回拨提示；概览页保持打开跨越到期点、后台恢复也应刷新，编辑中的内容不能被轮询覆盖。不能为测时钟擅自影响日常设备；可用自动化证据配合。
9. 检查浅/深色、大字体、数字键盘、滚动可达性、Android 返回键及 TalkBack。应用崩溃日志不得含档案、Key 或用户图片内容。
10. **单独保留 M1-1 T08**，仅在用户允许的断网方案下补测；本清单不代表该项已通过。

### 构建过程记录

源码提交 d6f72ac 的首个构建 `1d8beeea-102b-4c03-ab8f-7e6fc083d5ec` 已主动取消，原因是补充档案概览一直打开/从后台恢复时的复核状态刷新，避免页面保留旧的到期状态；编辑表单不会被轮询覆盖。修正后重新执行 verify，110/110 通过，并重新核对上传归档全部 36 个生产输入。最终 APK 将对应后续修正提交，旧构建不用于交付。

最终云构建：`bcb14e38-cb6c-44b8-9579-da56c49c5558`，源码 `9ec52dde020a524605d5e019f6acd6a12854ff1e`，原项目 `b471d863-d2f8-4935-a344-57b99d0b343c` / `initial512s-team`，包名 `com.aihealth.mvp`，preview/internal/APK，0.1.2 / 3，复用远程原签名配置。命令：`npx eas-cli@latest build -p android --profile preview --non-interactive --no-wait --json`。仅云构建，没有安装 Android Studio/模拟器/完整本地 SDK。

构建页面：https://expo.dev/accounts/initial512s-team/projects/app/builds/bcb14e38-cb6c-44b8-9579-da56c49c5558

最终状态：**FINISHED**，完成时间 2026-10-27 17:28:03（Asia/Shanghai）。

APK 下载：https://expo.dev/artifacts/eas/ZJ0MyaztOauiSn26-568TudSPnauqDNp1NfcSryo81c.apk

交付代码与报告均提交到现有 Git 历史；仅原有 M1-1 真机报告和设备证据仍保持未跟踪状态。没有将真实设备资料纳入本轮提交。
