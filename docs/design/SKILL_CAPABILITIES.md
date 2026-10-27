# 三个 Skill 的实际能力与使用记录

实际阅读日期2026-10-27；以安装文件为依据，未假定存在未安装的命令。

| 用户称呼 | 实际路径 / 身份 | 能力与本次使用 | 原生限制 |
|---|---|---|---|
| Taste Skill | `/Users/initial512/.codex/skills/design-taste-frontend/SKILL.md`，tasteskill v2 | 已完整读取SKILL及app-screens；使用draw应用方向探索，保留色彩/字体自主映射；样例一致性、低密度、少色、零/缺失分离、局部失败规则 | 研究样本为桌面，手机规则为作者推导；CSS/charts.js不是RN实现，inspect依赖DOM不用于原生验收 |
| Impeccable | `/Users/initial512/.codex/skills/impeccable/SKILL.md`，4.8.0 | 已读shape/new-work/init/critique、audit.native、adapt.native、android、craft-floor；用原生规则审查方案及源码风险 | context启动器permission denied，按SKILL要求已通知并读取项目上下文；没有伪称audit/detect自动执行通过；native文档明确不使用DOM detector |
| Awesome Design | `/Users/initial512/.codex/skills/awesome-design-codex/SKILL.md`，name=codex，Open Design System Skill | 语义token→组件解剖/状态→无障碍→文案→反模式→QA结构形成DESIGN.md；黑白、文字主导、无渐变/装饰影响B | 没有CLI、没有RN组件库、没有风格选择器；Open Sans/JetBrains Mono是其默认非项目依赖；A的自然绿、Android48dp与系统中文字体按用户要求调整 |

Taste可用命令：`node scripts/draw.mjs --app --list`、`--app --kind wallet --options 3`、`--style <id> --keep palette,type --out <dir>`；另有lint.mjs、inspect.mjs（浏览器）、assets.mjs（联网素材）。Impeccable的shape/critique/audit/adapt等是工作流命令参考；实际CLI启动器还有context。Awesome仅提供指南编写流程，没有命令可运行。

## Taste 实际抽取与选择

首次使用`--kind wellness`被拒绝，因为类别只支持finance/wallet/commerce/analytics等；改用最接近「个人快速查看+记录」的wallet，不虚构health类别。请求3个候选实际返回2个，分别为pastel-consumer与achromatic-ledger。本次保留两个，不反复抽取直到得到偏好。

- A取pastel-consumer的柔和消费端观感及内容归组；B取achromatic-ledger的无彩界面和可核对列表。方向记录分别为taste-a/direction.json、taste-b/direction.json。
- 提交`--keep palette,type`，因为用户指定温和自然风格且Awesome提供黑白基础；因此没有加载Manrope/Geist或照搬钴蓝。保持单一数据强调与低色彩面积。
- 原抽取的wallet付款瓷砖、桌面侧栏及34px控制不适用于本产品；替换为PRD五目的地信息架构、单一拍照FAB、48dp触控和24dp页面标题。A的20dp卡片按共同系统调整到16；该调整显式记录，不宣称照搬整套。
- 不使用大图/视频/GSAP/滚动场景，产品是每日操作界面。静态卡片无阴影，原生悬浮组件保留Material elevation。

## 工作流边界

用户已提供人群、目标、风格、四页范围、平台与不改业务的约束；本轮按这些明确事实完成可评审方案，未开启额外产品访谈，未写入未经确认的常驻工作流偏好。Impeccable中的实施、comp匹配及原生截图闸门留到方向批准后的实施，不将本轮PNG当作设备证据。
