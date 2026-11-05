# 第三轮 · C月白玻璃精修（已确认，保留作视觉参考）

> **已最终确认，并已进入正式 UI 落地。** 当前设计系统是 [../../DESIGN.md](../../DESIGN.md)（v0.5），页面结构以 [../round-4/](../round-4/IA_INTERACTION_SPEC.md) 为准。实施结果与 APK 见 [../../reports/stage-and-ui-changes.md](../../reports/stage-and-ui-changes.md)。本目录的图只作视觉参考，不再请求选择或确认方向。

2026-10-27 · C 方向已定，本轮只设计了首页与 AI 识别结果。

## 保留的视觉稿

- [references/final-approved-glass-controls.png](references/final-approved-glass-controls.png)：**唯一主要视觉基准**。识别中、识别失败、营养面板展开、部分估算显示规则四屏，按钮都是半透明磨砂玻璃。第四屏的〔中心值〕/〔下界〕/〔上界〕是设计绑定说明，不是产品文案；运行时必须取真实快照，拿不到就写「待估算」。
- [references/approved-glass-reference.png](references/approved-glass-reference.png)：最早批准的玻璃双页图。图里的 900 kcal、640 kcal 是示例，不是产品数据。
- [moonwhite-final.png](moonwhite-final.png)：首页 + AI 识别结果主稿。月白、柔和蓝紫环境光、圆形玻璃信息透镜、图标操作，两页都写「待估算」。相机按钮在这张图里还是深色实心，已被最终批准稿的玻璃按钮取代。
- [glass-fallback-dark.png](glass-fallback-dark.png)：同一结果页在局部模糊、半实色无模糊和深色低透光三种材质下的对照。

以上都是内置 Imagegen 生成的高保真设计图，不是 App 运行截图。食物摄影是视觉参考，没有读取 SQLite 或手机上的用户照片；实际 App 只显示用户本机真实照片，不重绘餐食。

## 第三轮收敛的结果

首页去掉了文字拍照 pill 和多组「图标 + 标签」，底部只留三个动作，只有相机高强调度（Round 4 起，左下由「今日概况」改为「趋势」，见 [../round-4/IA_INTERACTION_SPEC.md](../round-4/IA_INTERACTION_SPEC.md)）。目标未确认只是一句状态。

结果页不放独立的「查看明细」文字按钮：照片占主视觉，营养在同一张玻璃面板里展开。左下详情图标展开，右下勾返回，勾不代表确认摄入。失败时同一位置变成重试并配简短文字，必要原因不隐藏。

## Android 实现结论

用 expo-blur 的 Android 局部目标采样方案，配稳定 tint、细边缘和轻层级；旧系统或性能不足时关闭实时模糊，用月白半实色面板保持构图。Apple 的 expo-glass-effect 在 Android 没有同等效果，不用。API 与限制见 [RN_IMPLEMENTATION.md](RN_IMPLEMENTATION.md)。

玻璃的真机观感后来被评为偏弱（约 91% 不透明），专项评估见 [../../../GLASS_TECH_EVALUATION.md](../../../GLASS_TECH_EVALUATION.md)。

## 文档

- [RN_IMPLEMENTATION.md](RN_IMPLEMENTATION.md)：原生树、实际 blur API、依赖与降级、数据字段绑定。
- [REVIEW.md](REVIEW.md)：参考、Skill 与 UX 复核，采纳与覆盖理由。
- [prompts.json](prompts.json)：已批准稿的完整生成与修订提示。

## 已清理（2026-10-28）

第三轮早期状态板 states.png（被最终批准稿取代）、DESIGN v0.3 / v0.4 旧规范、RN 落地说明 v0.3 副本，以及按旧底色算的 checks.json 与 verify_design.py。清单与备份位置见 [../../reports/stage-and-ui-changes.md](../../reports/stage-and-ui-changes.md)。
