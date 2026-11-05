# 月白正式 UI 交付报告

2026-10-27（Asia/Shanghai）· App 0.1.3 / Android versionCode 4。

本轮仅实现已确认C月白的首页与AI识别结果及必要入口，不代表M1-3营养闭环或其他里程碑完成。

## 已完成

- 首页：月白环境光、玻璃圆形估算、真实最近餐食、图标操作；相机靠80dp尺寸突出，所有按钮包括右下角动作统一半透明玻璃。
- 结果：本机真实照片、识别状态、缺失时待估算、有有效快照才显示数值/范围，部分估算明确提示；同一玻璃面板可展开食物线索/宏量/不确定性。
- 拍照预览与结果衔接：复用原选图、私有落盘、事务入队、DeepSeek识别和刷新；保存成功后可进入该餐，不要求普通餐食再次确认入账。
- 回退与恢复：SDK58局部expo-blur；API31以下/高文字对比/会话减少透明效果走frost；费用确认后才调用现有手动重排。菜单、原图、删除确认、档案和原AI诊断工具均可访问。
- 原生细节：safe-area、中文无障碍标签、56/80dp命中、按下/禁用/加载反馈、减少动画、详情/菜单焦点恢复、大字行布局；任意照片上的系统栏使用稳定底色。

## 保护范围

`src/domain`、`src/application`、`src/infrastructure`逐文件与工作基线HEAD相同。没有修改SQLite迁移/查询、DeepSeek请求、安全存储、图片处理、任务队列、营养目标/计算。新增presentation只读显示，不生成食品成分或营养快照。

无营养快照显示待估算；目标为空显示未设置。主界面不读取概念稿数字，不使用设计样例作为数据。无餐食的真实零仍沿用既有domain语义；有餐食但未知不能转成0。

首页记录弹层仅呈现现有DashboardData的当日全部记录；完整历史模块没有扩展，较早记录仍可从原诊断工具访问。健康建档原页面未重新设计。本轮没有体重/报告/趋势或其他M1-3业务扩展。

## 文件与依赖

- App.tsx：Provider、首页/结果选择、旧用例回调和原工具保留。
- src/ui/moonlight：主题/降级、SVG图标、GlassSurface、GlassIconButton、原生Modal frost Sheet。
- src/features/dashboard/MoonlightHome.tsx；src/features/meals/MealResultScreen.tsx、PhotoDraftSheet.tsx、presentation.ts。
- assets/moonlight-background.png：内置Imagegen生成的无文字/无餐食环境光资源；仅背景，不是UI截图或用户数据。用户照片不经Imagegen处理。
- expo-blur~58.0.5、safe-area-context~5.10.1、react-native-svg15.16.0；保留原Expo58.0.19/RN0.88.0。未引入DOM/CSS/shadcn/GSAP或iOS GlassEffect。
- DESIGN.md/RN_IMPLEMENTATION.md已先更新为批准后的v0.4，最后与实际文件同步。

## 验证

| 检查 | 结果 | 证据 |
|---|---|---|
| npm run verify | **121/121**（原110+新11）；TypeScript、ESLint、密钥扫描通过 | health-ai-app/docs/evidence/moonlight-verify.log |
| UI状态与恢复入口单元测试 | 未知/真实零/范围、completed不等于营养可用、失败/Key/照片恢复、候选校验/安全文案 | __tests__/ui-presentation.test.ts |
| Expo依赖匹配 | SDK58本地映射匹配，未强制升级其他依赖 | 安装输出及package-lock.json |
| Expo Doctor | **20/20** | docs/evidence/moonlight-expo-doctor.log |
| Android Metro/Hermes export | **849 modules**，原生JS与背景资源导出成功 | docs/evidence/moonlight-android-export.log |
| EAS归档完整性 | **46个生产输入**逐文件SHA256一致，无遗漏/差异；工作树设计参考/证据/敏感路径未包含 | docs/evidence/moonlight-archive-check.json |
| 核心业务保护 | domain/application/infrastructure无改动 | 归档检查及git diff |
| 源码收尾复核 | Android多动作菜单、读屏收起焦点、大字横排、相机取消反馈已修正并复核 | docs/ui-implementation源码复核记录 |
| 实际Android截图/模糊/触控性能/TalkBack | **未执行**，无连接设备/模拟器 | 交TRAE真机验收 |

归档检查排除Git元数据计数；本次上传约44.3MB，检查目录中约43MB为Git元数据，生产工作树约2.1MB。当前构建基于未提交工作区；云元数据gitCommitHash是基线adc39d2，不能仅按该SHA推断UI内容，应以最终Build ID、版本和46项SHA清单固定输入。

## 云构建

**最终状态FINISHED**，于2026-10-27 **19:57:12（Asia/Shanghai）** 完成，版本0.1.3 / 4。

- Build ID：`abcef90a-bfd1-46eb-8974-a172086bc6c3`
- [下载Android APK](https://expo.dev/artifacts/eas/gjDVXG7qdOdSJ_XiCxMD80deCDBX6yq2cEJ--IEfuMo.apk)
- [EAS构建页面](https://expo.dev/accounts/initial512s-team/projects/app/builds/abcef90a-bfd1-46eb-8974-a172086bc6c3)
- 云构建事实：health-ai-app/docs/evidence/moonlight-eas-build.json；下载可用性：moonlight-apk-availability.json。

早期构建0200cd5d-1807-4d9f-9491-dc32cb98c682已取消，原因是补齐照片页面系统栏的稳定对比底色；不作为验收版本。最终源码固定在46项生产输入SHA256清单中。本轮没有提交Git变更，不将云端的基线SHA误称为已包含UI的提交。

保留原EAS项目b471d863-d2f8-4935-a344-57b99d0b343c、包名com.aihealth.mvp、preview/internal/APK及原Android签名，没有改账号或清空用户数据。

## TRAE交付与限制

验收单：`docs/ui-implementation/TRAE_ACCEPTANCE.md`。必须覆盖安装，不卸载/清数据；检查原餐食/照片/Key/计划保留、所有真实状态、API31+模糊、旧机frost、深色/大字/读屏/系统Back/相机取消及离线恢复。自动化与云构建成功不等于这些真机项通过。

既有依赖审计仍为4 high，本轮未强制修复或重做业务依赖升级。真实DeepSeek效果与营养精度不在UI单元测试范围。本轮没有实际操作手机、删除用户记录或调用用户Key，也未代替TRAE写真机PASS。
