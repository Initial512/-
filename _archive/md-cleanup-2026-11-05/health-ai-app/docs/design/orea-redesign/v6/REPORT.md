# Orea v6：占位图标与首页记录列表修订

日期：2026-11-02。基于分支 `ui/orea-redesign`、提交 `fb10d2e`（Orea v5）。先阅读 v5 报告并核对首页、饮食页、正式路由与记录排序源码。本轮只处理 A、B；v5 的“超出 3.5g”、今日小结、各餐柱状图、运动空状态实现均未改动。

## A. 无照片占位统一

已抽出共享组件 `MealPhotoPlaceholder`，首页与饮食页无照片记录均复用饮食页原有刀叉样式：

- 占位容器 56×56，圆角 14，底色 `#EFF5FB`。
- 复用既有 SVG `meal` 图标，22×22，颜色 `#697588`。
- 两页照片加载失败也复用同一占位，避免出现另一套相机或勾选框图标。正常照片样式不变。

Playwright 比较两页渲染后的容器尺寸、圆角、底色及完整 SVG，结果完全相同，见 [checks.json](screenshots/checks.json)。

## B. 标题与记录数量对应

核对发现，v5 标题使用当日总条数，但列表固定截取前三条；其后 AI 卡沿用记录卡样式，容易被当成第四条。

现采用以下展示规则：

| 当日记录数 | 首页标题与列表 | 列表下方入口 |
| --- | --- | --- |
| 0 | “饮食记录 · 0 餐”及原有空状态 | “全部记录 · 今日共 0 条” |
| 1–4 | “饮食记录 · N 餐”，展示全部 N 条 | “全部记录 · 今日共 N 条” |
| 超过 4 | “饮食记录 · 最近 4 条”，展示最近四条 | “全部记录 · 今日共 N 条” |

沿用现有仓储 `captured_at_utc DESC,id` 顺序，首页只调整展示截取上限，不修改查询或数据。记录行继续打开对应餐食详情；“全部记录”沿用原回调进入饮食页，可查看完整记录及选择历史日期。餐数仍沿用既有记录条数口径。

### AI 入口保留方式

搜索正式 `App.tsx` 与 `src/` 后确认，`aiInsights` 的导航入口只有首页 `onAi`；饮食页和餐食详情的 AI 设置按钮进入 `aiKey`，不是 `aiInsights`。

因此采用要求中的兜底方案：移除原首页 AI 卡，在完整记录区及“全部记录”入口之后，新增独立的“识别工具”标题和纯文字操作行“查看 AI 识别结果”。它没有记录卡、缩略图、时间或餐数，读屏名称为“查看 AI 识别结果，工具入口”，与餐食记录明确区分。

保留原 `onAi` 回调。正式 `aiInsights` 路由仍与 `records` 共用 `RecordsScreen`；没有删除路由、页面或调整正式导航逻辑。

## 文件清单

| 文件 | 变更 |
| --- | --- |
| `src/ui/oura/MealPhotoPlaceholder.tsx` | 新增共享刀叉占位组件 |
| `src/features/dashboard/MoonlightHome.tsx` | 复用占位；最多四条；数量标题；列表后全部记录入口；独立识别工具区 |
| `src/features/records/RecordsScreen.tsx` | 无图及图片加载失败复用共享占位 |
| `docs/design/orea-redesign/v6/REPORT.md` | 本报告 |
| `docs/design/orea-redesign/v6/VALIDATION.txt` | 完整 verify 输出 |
| `docs/design/orea-redesign/v6/screenshots/` | 三张指定截图与浏览器断言、测量结果 |

## 验证

- `npm run verify` 通过：TypeScript、ESLint、252 项测试、密钥扫描全部通过。未删除或放宽测试，见 [VALIDATION.txt](VALIDATION.txt)。
- `git diff --check` 通过。
- 沿用 `/tmp/oura-review` 隔离 Expo Web 预览，同步最新 `src/`，正式 `App.tsx` 仅复制至预览的 `App.latest-project.tsx`；正式应用入口未修改。执行 `npx expo start --web --clear --port 8089`。
- 使用预览已有 Playwright 与系统 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` headless，视口 390×844、DSF 2，三张 PNG 均为 780×1688。等待字体、网络与动画稳定后截图。
- 浏览器检查 1、3、4、5 条记录：条数、标题和总数对应；5 条时只显示最近四条，点击“全部记录”可见第五条；第四条可打开对应餐食详情。
- 空记录、待处理、加载和读取失败展示检查通过；AI 工具入口与全部记录跳转通过；360、390、768 宽度无页面横向溢出。
- 无照片占位 SVG 与容器实测完全一致；浏览器未捕获异常及未过滤 console error 均为 0。沿用预览已有 React Native Web 非布尔 DOM 属性及属性名称兼容警告过滤，未为此修改正式原生代码。
- 检查脚本位于 `/tmp/oura-review/capture-v6.cjs`，结果见 [checks.json](screenshots/checks.json)。本轮仅涉及展示与布局，以浏览器断言覆盖新增行为，未新增依赖或单元测试。

截图继续使用 v5 的四条合成内存记录：早餐两条合计 543 kcal、午餐 680、晚餐 341，总计 1564 kcal，目标 2020 kcal，蛋白质 104.5 / 101g。1、3、5 条等边界变体只在 `/tmp` 预览夹具中构造；未写入正式数据或存储，未调用 AI、权限或费用流程。

## 截图逐张检查

| 截图 | 打开检查结果 |
| --- | --- |
| [01-home.png](screenshots/01-home.png) | 今日概况、各餐柱图、蛋白质“超出 3.5g”与 v5 一致；下方标题为“饮食记录 · 4 餐”。 |
| [01b-home-scrolled.png](screenshots/01b-home-scrolled.png) | 四条记录完整可见，包括原先遗漏的 08:33 牛奶；08:39 吐司为刀叉占位；列表后有“全部记录 · 今日共 4 条”，下方独立识别工具区与记录卡明显区分，底栏无遮挡。 |
| [02-diet.png](screenshots/02-diet.png) | 今日小结与超标环保持；早餐分组两条记录可见，吐司的刀叉容器、底色、圆角与首页一致，时间和热量无裁切。 |

## 范围核对

只修改上述三个 UI 源码文件。未改数据模型、存储、统计规则、AI 调用、权限或费用流程；未改 `package.json`、锁文件或增加依赖；未执行任何 git 写命令。开始时已有未跟踪文件 `WAVE1_021_INTEGRATION_BUILD_REPORT.md`、`docs/integration-021/`、`../docs/design/round-5/` 均未触碰。

本轮沿用 Orea 既有设计，仅作局部修订；使用 design-taste-frontend 与 impeccable 的现有样式保留和截图核查流程。设计技能上下文启动器因执行权限不足未运行，改为直接读取项目报告、源码与既有 token。

## 最终微调

基于 `8cb5863`，仅修正标题单位与占位对齐，以上原报告及截图保留为当时的评审记录。

- 首页标题由“饮食记录 · N 餐”改为“饮食记录 · N 条”；超过四条仍显示“最近 4 条”。标题读屏名称直接来自同一 `SectionHeader` 文本，随之同步。
- 共享占位新增可选样式，首页无图与加载失败占位均复用缩略图的 `s.thumb`：60×60、圆角 12，与文字间距 14。饮食页保留原有 56×56、圆角 14、间距 12；两种行在各自页面内一致。
- 使用 `/tmp/oura-review` 既有隔离预览、Playwright 与系统 Chrome，视口 390×844、DSF 2，直接测量标题文本元素的 `getBoundingClientRect().x`：首页有图“一杯牛奶”与无图“牛油果鸡蛋吐司”均为 **109 CSS px**；饮食页对应两行均为 **107 CSS px**。同时断言各页两种行的尺寸、圆角、间距相等。
- 本次浏览器回归断言采用新标题与读屏名称，0、1、3 条和超过四条的数量/标题检查全部通过；未改写旧截图对应的历史检查文件。`npm run verify` 通过（TypeScript、ESLint、252 项测试、密钥扫描），`git diff --check` 通过。
- 仅修改两个 UI 源码文件与本报告；数据、存储、AI、权限、费用流程及依赖均未改动，未执行 git 写命令、未触碰现有未跟踪文件、未安装 Android 模拟器。
