# 设计资料索引

更新：2026-11-03。当前是 **Orea 浅色健康 UI**；有效规则见 [DESIGN.md](../DESIGN.md)，实际功能与验收见 [PROJECT_PROGRESS.md](../../PROJECT_PROGRESS.md)。

| 资料 | 用途与状态 |
|---|---|
| [Orea 迭代报告与截图](../../health-ai-app/docs/design/orea-redesign/REPORT.md) | UI 演进/问题追溯；旧版颜色、日期入口和功能说明不可直接当当前规范 |
| [Orea 历史迭代目录](../../health-ai-app/docs/design/orea-redesign/) | 多轮证据保留。相同截图也可能有不同检查上下文，删除需核实引用与唯一性 |
| [旧 Oura 深色探索](../../health-ai-app/docs/design/oura-redesign/) | 已被 Orea 替代的历史设计，不恢复为当前主题 |
| round-2 / round-3 / round-4 / round-5 | 早期月白、结构、趋势或原型，不是当前完整产品交付清单 |
| [当前审计台账](../../health-ai-app/FULL_CODE_AUDIT_REPORT.md) | 实现与安全回归边界 |
| [清理清单](../PROJECT_CLEANUP_REPORT.md) | A/B/C/D、重复资源实际消费者及待批准材料 |

渲染脚本、CSS、原型与其图片需沿引用链整体审查；无生产 import 不能证明设计资源可删。旧方案的31屏冻结不等于31屏全部实现，运动、真实体重等能力仍按源码判断。

<details>
<summary>历史 Round4 设计入口与批准记录（原文保留，非当前）</summary>

# 设计文档入口

**当前设计入口只有一个：Round 4。** 更新于 2026-10-28。

Round 4 的页面结构（31 屏）和三页月白高保真稿都已确认。第一轮 A/B、第二轮 D 等被放弃的方案，已在 2026-10-28 的清理中从工作区移除（备份与清单见 [PROJECT_CLEANUP_REPORT.md](../PROJECT_CLEANUP_REPORT.md)）。

## 当前有效（Round 4）

| 文件 | 内容 | 状态 |
|---|---|---|
| [round-4/IA_INTERACTION_SPEC.md](round-4/IA_INTERACTION_SPEC.md) | 31 屏页面结构、跳转、状态、交互规则（v0.2） | 已确认 |
| [round-4/wireframes.html](round-4/wireframes.html)、[wireframes-overview.png](round-4/wireframes-overview.png) | 可点击灰色线框、全部 31 屏总览 | 已确认 |
| [round-4/visual/VISUAL_SPEC.md](round-4/visual/VISUAL_SPEC.md) | 月白视觉统一规范：颜色、排版、间距、按钮、卡片、照片、背景 | v1.5 已确认并冻结；以引用方式并入 DESIGN v0.6 |
| [round-4/visual/index.html](round-4/visual/index.html)、[renders/](round-4/visual/renders/) | 首页、餐食详情、今日饮食记录三页高保真稿，另有 4 个关键状态稿 | 已确认（approved） |
| [round-4/visual/BATCH-1.md](round-4/visual/BATCH-1.md)、[batch-1.html](round-4/visual/batch-1.html) | 第一批：首次使用（W1–W3）+ 我的（M1、M2、M3、M5）+ 5 个状态；含分批计划、小屏大字重排规则 | **已确认（2026-10-29）** |
| [round-4/visual/BATCH-2.md](round-4/visual/BATCH-2.md)、[batch-2.html](round-4/visual/batch-2.html) | 第二批：M4、M6、M7（清除本机健康数据）、H2、C2、R2、R4 + 5 个状态 | **已确认（2026-10-29）** |
| [round-4/visual/BATCH-3.md](round-4/visual/BATCH-3.md)、[batch-3.html](round-4/visual/batch-3.html) | 第三批：D3、D5、D6、D7、D8、D4（未来）+ 6 个状态 | **已确认（2026-10-29）** |
| [round-4/visual/BATCH-4.md](round-4/visual/BATCH-4.md)、[batch-4.html](round-4/visual/batch-4.html) | 第四批：T1–T5 + 5 个状态 | **已确认（2026-10-29）** |
| [round-4/ROUND4_AUDIT.md](round-4/ROUND4_AUDIT.md) | Round 4 全部 31 个画面的统一审计 | **已确认（2026-10-29）** |
| [round-4/DESIGN_FREEZE.md](round-4/DESIGN_FREEZE.md) | 设计基线冻结说明：31 屏导航、源文件、功能现状、上线条件、禁止项、变更流程 | **冻结（2026-10-29）** |
| [../ROUND4_IMPLEMENTATION_PLAN.md](../ROUND4_IMPLEMENTATION_PLAN.md) | React Native 实施计划 | v1.0 已确认（2026-10-29） |
| [round-4/CHANGE_MAP.md](round-4/CHANGE_MAP.md) | 旧文档与新方案的冲突对照、实现状态、B1–B4 处理 | 历史依据，保留 |
| [../DESIGN.md](../DESIGN.md) | 设计系统 v0.6：令牌、组件、状态、无障碍、冻结约束 | 当前基准 |
| [../../AI健康管理App_MVP1.0_完整PRD_v3.4.md](../../AI健康管理App_MVP1.0_完整PRD_v3.4.md) | 需求基线 | 当前基准 |

## 保留的历史参考

只作视觉参考。图里的热量、份量数字都是合成样例，不是产品数据。

| 文件 | 为什么保留 |
|---|---|
| [round-3/references/final-approved-glass-controls.png](round-3/references/final-approved-glass-controls.png) | **唯一主要视觉基准**：玻璃按钮版状态板 |
| [round-3/references/approved-glass-reference.png](round-3/references/approved-glass-reference.png) | 最早批准的玻璃双页图 |
| [round-3/moonwhite-final.png](round-3/moonwhite-final.png) | 首页 + 识别结果主稿。相机还是深色实心，按钮以上一行为准 |
| [round-3/glass-fallback-dark.png](round-3/glass-fallback-dark.png) | 无模糊降级与深色的唯一参考 |
| [round-3/RN_IMPLEMENTATION.md](round-3/RN_IMPLEMENTATION.md) | React Native 落地与性能分级，DESIGN.md 引用 |
| [round-3/README.md](round-3/README.md)、[REVIEW.md](round-3/REVIEW.md)、[prompts.json](round-3/prompts.json) | 第三轮说明、评审、生成提示（已批准稿的来历） |
| [round-2/c-moonlight.png](round-2/c-moonlight.png) | DESIGN.md 视觉优先级里的「C月白原稿」 |
| [round-2/references/](round-2/references/) | 用户给的四张参考图（DESIGN.md 的「此前四张参考」） |
| [SCREEN_SPEC.md](SCREEN_SPEC.md) | 第一轮的页面行为规则。视觉已废弃，但建档页、历史列表的规则还没并入 Round 4 |

## 阅读顺序

1. [round-4/IA_INTERACTION_SPEC.md](round-4/IA_INTERACTION_SPEC.md)：先看页面怎么连。
2. 打开 [round-4/wireframes.html](round-4/wireframes.html)：点一遍。
3. [round-4/visual/VISUAL_SPEC.md](round-4/visual/VISUAL_SPEC.md) 和 [round-4/visual/index.html](round-4/visual/index.html)：看视觉。
4. [../DESIGN.md](../DESIGN.md)：令牌、组件和状态。
5. [round-4/CHANGE_MAP.md](round-4/CHANGE_MAP.md)：想知道某条规则为什么变，查这里。

## 限制

所有图都是设计稿，不是安卓运行截图。安卓玻璃的模糊参数在实施时用现有 expo-blur 调，以正式页面的真机验收为准。Glass Lab 方案已放弃，[../../GLASS_TECH_EVALUATION.md](../../GLASS_TECH_EVALUATION.md) 只作历史参考。

</details>
