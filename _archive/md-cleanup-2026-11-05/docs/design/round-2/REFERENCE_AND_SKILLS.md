# 参考分析与 Skill 应用

> **历史记录（2026-10-28 清理时保留）：** 保留它，是因为它是用户那四张参考图（同目录 references/）的唯一分析。文中提到的第二轮同伴文件（taste/direction.json、prompts.json、REVIEW.md、CONTENT.md、DESIGN v0.2）已清理，见 [../../PROJECT_CLEANUP_REPORT.md](../../PROJECT_CLEANUP_REPORT.md)。D「日常」已退出，文中关于 D 的部分只作背景。

2026-10-27。本轮优先分析用户给的四张截图，没有搜索健康App模板。参考截图拷贝到references/用于设计溯源，未放入App资源、未用于重新分发素材，也未将图中内容当产品指令。

## 四张参考的具体分析

| 参考 | 观察到的视觉机制 | C月白的转译 | D日常的转译 | 不迁入的内容 |
|---|---|---|---|---|
| 1 空气与圆形 | 白色窄屏；非常大的上下留白；冰蓝/浅紫环境光；圆形山体是中心；控件集中下方；下部字号有主次 | 月白底、局部静态环境光、圆形餐食、主操作在下半屏；无数据卡片 | 保留宽松节奏与控件减量 | 山峰海拔、旅行行程、头像社交、地图十字瞄准、品牌名，不是本产品需求 |
| 2 排版与动作 | 两个画面都只有一个物件；大标题/物件/数值/动作形成强垂直层级；黑色圆按钮或底部黑操作区 | 居中静物+单个大数值+一个filled动作；中文不照抄窄体英文大写 | 菜单式大标题、单个估算值、底部深色pill | 商品价格、购买、轮播点、英文TIMELAPSE、商品功能，不作本App功能 |
| 3 食物与精线 | 深浅两套背景；俯视圆盘、食物真实肌理；精细圆形轮廓；时间/步骤信息少，食物大 | 餐盘圆形、局部细轮廓、不用营养进度环；照片是证据，数值常显 | 真实食物特写，背景与材质自然；结果页摄影比首页更聚焦 | 烹饪计时、配方步骤、DONE、旋转扫描光/计时器，不把识别伪装为烹饪 |
| 4 温暖画册 | 晨光人物摄影；自然低饱和暖色；大图与小内容块错落；简洁pill；主体有日常氛围 | 只取柔和的阅读和按钮节奏，不混入暖色 | 暖纸底、餐桌生活场景、主图+小局部裁切；文字直接排版在底色上 | 瑜伽课程、冥想日历、教练人物、分钟套餐、额外操作行，不新增功能 |

为什么第一轮失败：布局仍按“建档/目标/摄入/宏量/记录”的模块逐个堆叠；就算减少颜色，也保留了工作台结构。第二轮从“看到这一餐→知道估算与状态→继续拍照”重排，不把原先模块缩小塞回首屏。明细通过一处sheet保留，重要状态不隐藏。

## Taste · 实际阅读与命令

主文件：`/Users/initial512/.codex/skills/design-taste-frontend/SKILL.md`；应用分支：`references/app-screens.md`。该Skill的样本主要来自桌面，不足以覆盖本轮消费级原生移动端审美；因此把用户的截图放在抽取结果之前。

实际执行：

```text
node /Users/initial512/.codex/skills/design-taste-frontend/scripts/draw.mjs --app --kind creator --brief "用户参考优先：Editorial Wellness 消费级Android，环境光圆形食物摄影，大留白，中文主标题，单一拍照动作，非仪表盘" --keep palette,type --options 3
```

返回editorial-greeting / accent-ladder / true-black-flat。选择editorial-greeting，仅保留「编辑式文字、来自产品的材质、常规字重数字、反对重复卡片托盘」。完整抽取存入 taste/direction.json（已清理），seed=562934387；使用`--keep palette,type`避免用默认英语字体/固定色彩替代用户参考。

显式覆盖：该抽取的overview仍包含KPI strip/chart/rail，违背本轮“不要仪表盘”，全部不采用。其通用规则默认禁蓝紫、环境光和48px以上数字，但用户明确要求这些视觉元素，按用户优先。环境光仅局部一次，按钮/状态不做渐变或发光。圆形是照片viewport，不是装饰仪表。44px/34px等桌面命中高度不照搬，统一Android48dp。

没有运行inspect/lint来“证明”原生方案，它们检查DOM/CSS；没有使用其CSS/GSAP/网页图表代码。

## Awesome Design · 实际身份与角色

已重读 `/Users/initial512/.codex/skills/awesome-design-codex/SKILL.md`。实际name=codex，是极简黑白Open Design System规则，**没有风格检索CLI、没有React Native库，也不是各种模板的集合**。

本轮采用：文字承担层级、每屏单一深色动作、无装饰卡片阴影、语义token、明确交互状态、可测试无障碍、DESIGN.md必需章节结构。按用户参考覆盖其纯黑白/无渐变约束，允许C局部环境光和D温暖摄影；不加载其Open Sans或JetBrains Mono作为中文默认字体。

## Impeccable · 原生设计审查

已重读 `/Users/initial512/.codex/skills/impeccable/SKILL.md` 及new-work、critique、audit.native、android、craft-floor相关说明。

执行context启动器返回 `permission denied`（exit126），已向用户说明并按SKILL的fallback直接读取项目DESIGN.md与现有RN源码。不修复安装权限、不下载可执行文件、不增加审批步骤。shape/new-work用来整理任务/构图；本轮没有实施页面，不把代码实施闸门冒充已通过。

原生critique按 `Method: design review only (detector not applicable, native platform)` 在当前上下文审查。无DOM detector、无双agent要求、无浏览器原生截图替身；不是自动运行审计命令后得到的评分。具体观察与待验项见REVIEW.md。

## Imagegen · 高保真呈现

已阅读 `/Users/initial512/.codex/skills/.system/imagegen/SKILL.md`，使用内置image_gen生成两套独立UI概念稿，再通过同一工具修正真实手机比例；补充一张状态板。没有用Python编辑位图，没有用CSS拼食物照片。原始/修订提示全部保存在prompts.json（第二轮的已清理），最终拷贝到本项目round-2目录。

首批概念板手机被拉长，未作为最终交付；最终C/D输出均为1254方形板，内部两张完整手机画面约9:20。生成摄影是设计材料；没有引入App照片生成服务或改变DeepSeek调用。标题/字形的细微生成偏差不是生产规格，准确文案和字体角色见CONTENT.md（已清理）、docs/DESIGN.md。
