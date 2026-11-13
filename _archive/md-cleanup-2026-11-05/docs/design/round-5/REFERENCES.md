# 参考来源与生成记录

2026-10-31。用于视觉探索的外部参考仅为公开产品资料，不含用户真机照片、数据库或健康档案。

## Qingshi

确认对象为 [Qingshi—Calorie & Workout Tracker 的官方 App Store 页面](https://apps.apple.com/us/app/qingshi-calorie-workout-tracker/id6749298830)，开发者页面标注为子恒 张。已通过内置浏览器直接查看公开页面和截图，参考点限于日期优先、主要营养摘要与次级指标分层，以及餐食 / 时间记录的可扫描性；未登录账户或操作该 App。

references/ 的三个 webp 是浏览器 pageAssets 导出的低分辨率官方公开商店宣传截图，原始版权归其权利人；**不进入生产资产、不用于抠图复用**。这些是公开宣传图，不代表已访问完整 App 或验证其运行时信息架构。提炼出的分层是本轮设计判断，不宣称竞品所有页面都如此。

| 本地文件 | 来源内容 |
|---|---|
| qingshi-public-home.webp | 首页公开商店截图 |
| qingshi-public-capture.webp | 拍照公开商店截图，本轮只作来源记录 |
| qingshi-public-weight.webp | 身体数据分层公开商店截图 |

Qingshi 与同名 qingshi-ai.tech 网页不是本轮混用的参考对象；没有照搬其健康能力、数据值、品牌、图标、插画或 Liquid Glass 表现。

## 项目基线

读取 docs/design/round-4/visual/VISUAL_SPEC.md、docs/DESIGN.md 及两个 CR；以 CR-HOME-NAV-01 / CR-PROFILE-01 和最新源码语义覆盖旧文档中被替代的导航安排。旧 home-nokey.png 仅用于缺失营养 / 无 Key 状态参考，其中过时的托盘、右上我的和图标位置明确要求生成时忽略。

## 生成

内置 image_gen，三次独立生成，未调用 CLI、DeepSeek 或真实用户资料。每次提供相同公开 Qingshi 首页 / 体重参考图和 Round 4 home-nokey 设计示意图；新方向是用户明确要求的替换视觉世界，不继承旧玻璃色彩。

| 显示顺序 | 提示词 | 工作区预览 |
|---|---|---|
| 1 | prompts/a-matcha.txt | previews/a-matcha-board.png |
| 2 | prompts/b-peach.txt | previews/b-peach-board.png |
| 3 | prompts/c-taro.txt | previews/c-taro-board.png |

原始生成文件保留于 Codex generated_images，同时完整复制三张预览到本项目。本轮图片是高保真方向稿，不是可访问控件树或经过像素量测的生产屏幕；不能从中断言实际触控 / 对比度 / 文案精确性 / 原生渲染已通过。完整 JSON 令牌和业务规则才是后续实施的明确约束，视觉稿中轻微阴影、形状或文字差异须在方向选择后精修。
