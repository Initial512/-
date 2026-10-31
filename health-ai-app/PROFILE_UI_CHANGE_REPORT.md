# 健康档案分步 UI 变更报告

2026-10-31 · CR-PROFILE-01 · 代码与自动化检查完成，原生视觉 / 交互验收待用户进行。

## 结果

长表单改为“公式参数 → 生日 → 身高体重 / BMI → 运动频次 / 全天活动 → 健康目标”五步流程；继续复用原目标预览与明确确认。我的页面显示精简概览并支持跳转编辑。首次建档和后续编辑复用组件，预填已有字段；只存年龄的旧档案不推断生日。

完整交互、视觉及公式边界见 [CR-PROFILE-01](../docs/design/round-4/CR-PROFILE-01.md)。本轮基线 HEAD 为 2d618f8ba35d25ac9c2d7f4a0d8238b11e6fc624；未提交或推送本轮变更。

## 文件清单

| 文件 | 变化 |
|---|---|
| App.tsx | 我的概览与指定编辑步骤接线 |
| src/app/navigation/stack.ts | health 路由可选 step |
| src/features/me/StaticScreens.tsx | 我的页面健康概览，保留其他入口 |
| src/features/health/HealthProfileScreen.tsx | 五步状态、返回、固定 footer、独立草稿 revision、原目标确认 |
| src/features/health/ProfileWizardStep.tsx | 新增五步月白 UI、系统日期 picker 与键盘替代 |
| src/features/health/ProfileSummary.tsx | 新增可跳转的本机概览 |
| src/domain/health/profileDetails.ts | 新增可审计日期 / 周岁 / BMI 及补充字段校验 |
| src/infrastructure/persistence/healthRepository.ts | 原子补充字段保存、预填、生日后年龄一致性；不覆盖确认目标 |
| __tests__/profile-wizard.test.ts | 新增 12 项合成数据 / 临时 SQLite / 结构接线回归 |
| package.json / package-lock.json | 新增 datetimepicker 9.2.1，锁文件仅新增对应包；未升级其他依赖 |
| app.json | 加入 datetimepicker 官方配置插件 |
| ../docs/design/round-4/CR-PROFILE-01.md | 本轮冻结设计变更记录 |
| PROFILE_UI_CHANGE_REPORT.md | 本报告 |

## 真实验证结果

| 检查 | 状态 / 证据 |
|---|---|
| npm run verify | PASS：TypeScript、ESLint、240/240 测试、密钥扫描通过 |
| 原有测试 | PASS：原 228 项保留，P0 授权 / 原生快照 / 预算 / delivery_uncertain 安全断言未删改 |
| 新增测试 | PASS：12 项，0 跳过 / TODO；不访问真实 Key 或真实数据库 |
| 日历 | PASS：闰年、无效日期、未来日期、周岁边界、旧年龄及空生日 |
| 本地身体指标 | PASS：BMI 公式 / 原始阈值、缺参 / 特殊情况 / 年龄门槛；不预测体脂率 |
| 持久化 | PASS：补充信息与档案同事务、故障回滚、并发 revision、已确认目标不变 |
| Expo 配置 | PASS：expo config --type prebuild --json 解析插件成功，没有执行 prebuild 写入 |
| Android 自动链接 | PASS：expo-modules-autolinking react-native-config --platform android --json 包含 RNDateTimePickerPackage |
| Expo 依赖检查 | 本机兼容表 PASS：npx expo install --check 返回 Dependencies are up to date；网络禁用，官方在线最新要求 NOT_VERIFIED |
| 原生编译 / 新 APK | NOT_TESTED：本轮未构建、安装或操作设备 |
| 真实 UI / TalkBack | NOT_TESTED：源码检查不等于 UI 行为测试 |

日期选择依赖版本取自本机 Expo SDK 58 的 bundledNativeModules.json。参考 [Expo 日期选择器文档](https://docs.expo.dev/versions/latest/sdk/date-time-picker/)；Android 使用原生 spinner 弹窗，不自绘复杂滚轮。旧 APK 不含新模块，后续须在用户批准的统一构建中包含它。未调整 EAS profile、Android applicationId 或版本。

## 数据保护与范围

复用 schema v4 app_settings 的版本化补充记录，无新增迁移，后续 v5 时间、v6 体重、v7 日报、v8 重复检测预约不变。资料与当前 revision 关联；补充记录异常时不凭空补全字段。旧确认目标完整保留，新目标必须重新预览并明确确认。

逐任务费用授权、Key 实例、请求预算、delivery_uncertain、原生配置安全模块、DeepSeek 出口以及营养公式文件均无本轮改动。没有发真实 API 请求、操作真实用户数据库、执行 EAS、安装设备或推送远程。此 UI 交付不改变正式版本原有的构建 / 真机验收门槛。

## 用户人工验收清单（全部待执行）

- Android 不同宽度与 1× / 1.3× / 2× 字体：人物卡片、进度、日期、BMI、固定主按钮无裁切和遮挡；底部手势安全区正常。
- 减少透明 / 减少动态效果：材质对比度、焦点、选中态及动画降级清晰。
- 原生滚轮：快速滚动年份、闰日、月底变更、禁止未来日期、取消和系统返回；OEM 外观 / 渐隐与 TalkBack 是否可用。
- 键盘：日期替代输入及小数身高体重 / 测量体脂率；焦点输入可见、正文可滚动、保存按钮不被键盘盖住。
- TalkBack：人物单选、步骤播报、日期输入、行编辑和目标确认的阅读 / 焦点顺序。
- 首次空档案与已有年龄档案：往返各步骤不丢输入，指定步骤预填正确；跳过 / 暂不提供能保存部分资料且无虚构目标。
- 旧目标存在时编辑身高 / 体重 / 生日 / 活动，仅保存后目标不变；预览后取消不启用；明确确认才生效。
- 使用隔离的合成档案检查出生当天 / 生日变化、数据写入失败和重试；不对用户真实资料故障注入。

最终视觉和系统交互待用户本人验收；本报告不将未执行项记为 PASS。
