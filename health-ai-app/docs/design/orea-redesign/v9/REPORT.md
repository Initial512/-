# Orea v9 修改与验证报告

2026-11-02。基于 `ui/orea-redesign`，起点与当前 HEAD 均为 `8a2cdf0`，未执行 Git 写命令。

已完整读取 `~/.codex-bot-runs/orea-refs/taste-review.md`。P0 全部完成；P1 除用户明确要求保留的样式外全部完成；P2 的 14–20 均已处理，其中部分细微间距保留现有布局，见逐条说明。

## 逐条对应评审清单

| 编号 | 级别 | 做／未做 | 实际修改与原因 | 截图证据 |
| --- | --- | --- | --- | --- |
| 1 | P0 | 已做 | 同一个 `current` 取整值驱动非编辑文字与滚动偏移；更新值后用 `requestAnimationFrame` 定位；`onLayout` 后再校准。单位测试与真实 DOM 几何检查覆盖旧值 81.2→81.0、180.56789→181、滚动、宽度变化和量程边界。只读旧值时不回写原数据。 | 03-body-scrolled、03c-legacy-rounded |
| 2 | P0 | 已做 | 共享纯函数 `calculateBmi`、`classifyBmi`；18.5 / 24 / 28 分类边界；范围 15–32，色带宽度分别为 3.5 / 5.5 / 4 / 4，标签采用相同权重，色带无间隙；指针 `(bmi−15)/17`，范围外钳制至端点。超重文字 #B26A00、16/800。体重趋势、引导、档案概览统一中国标准。BMI 计算保持原始精度。 | 06、06b、06c、04、03d-bmi |
| 3 | P1 | 已做；图标统一色未做 | 去掉设置列表每行图标的彩色圆底；图标仍为原彩色、20px，与文字间距 12px，行高 64px，1px #EEF1F5 分隔线从文字左边缘开始。原卡内边距 20px，因此文字／分隔线相对卡左边为 52px；未硬改为 56px。按用户要求不改单色。 | 04、04b |
| 4 | P1 | 未做（用户明确保留） | 四个信息行保留 20px 彩色实心图标；标题上方圆形品牌爱心保留。未统一图标颜色，未删除品牌圆标。 | 08-onboarding-00-welcome |
| 5 | P1 | 已做 | 首页三张宏量卡删除右上圆环；18px 彩色图标移至标签左侧，间距 6px；底部进度条 6px／圆角 3px。主数字遵照用户覆盖要求使用 28px，而非清单第 5 条的 32px。 | 01-home |
| 6 | P1 | 已做 | 四张小卡主数字 28px、Nunito 800、`tabular-nums`；单位 13px/700。三宏量主值和剩余／超出量统一一位小数，并在首页为 g 加空格。热量仍为整数。 | 01-home |
| 7 | P1 | 已做 | 首页超出文字使用 #E5533D、13/700；超出进度条降为 #F2A08F；蛋白质图标色改为 #F5A524。共用蛋白质色令饮食图例和餐食详情同步使用相同黄橙色，未改变数值。 | 01、02、03 |
| 8 | P1 | 已做 | 保存中主按钮保持 #17243B、不降低透明度，左侧 16px 白色 ActivityIndicator，文字“保存中…”。可重复提交的原有锁保留，次要动作禁用透明度 0.5；保存仍由实际异步写入驱动。原有校验原因继续显示。 | 08-onboarding-05b-saving |
| 9 | P1 | 已做 | 删除“仅保存档案”的描边按钮；改为 15/700 深色文字，与“稍后建档”并排，保留原保存／跳过回调。底部唯一实心主动作仍是保存并预览。 | 08-onboarding-05 |
| 10 | P1 | 已做 | 卡内仅有“每日目标”、40/800 热量大数、三宏量三列（12px 标签、18/800 值、1px 分隔线）。计算过程／依据移入“计算方式 ›”打开的现有 Sheet（原生 Modal 底部面板）；该弹窗使用不透明白底，避免透字。确认页删除方法版本 ID，返回修改在卡外。未改变目标计算算法。 | 08-onboarding-06-confirm、06b-method-sheet |
| 11 | P1 | 已做 | 数字与单位的布局间距改为 4px，基线对齐；单位 18/700。按实际 Nunito 文本宽度测量输入框，去掉固定最小 100px 造成的空隙；保留输入框正常内边距。 | 03-body-scrolled、03c-legacy-rounded |
| 12 | P1 | 已做 | 体重曲线改为 2px 直线，无样条过冲；删除各中间点；末点直径 8px，外圈每侧 4px、20% 透明；保留三条虚线和淡填充。 | 06、06b、06c |
| 13 | P1 | 已做轨道打磨；改色未做 | 按用户要求完整保留彩虹渐变；轨道 #EEF2F7、10px／圆角 5px，删除圆点后的竖线游标。 | 01-home |
| 14 | P2 | 已做主要打磨 | 选中日 56×64、圆角 16，白底和 0/2/8、6% 阴影；未选中数字 #9AA4B2、18/800；未来日期透明度 0.6。保留原周几 12px 字号及系统字重，未额外改为 600。 | 01-home |
| 15 | P2 | 已做 | 所有档案单元格保持整块可点并带 16px #B6BECB 箭头；体重有趋势入口时进入趋势，否则编辑身体资料。“编辑”改为深色 15/700。 | 04-settings |
| 16 | P2 | 已做 | 删除“你的健康，由你掌握。”，仅保留 14px 的本机存储说明。 | 04-settings |
| 17 | P2 | 已做 | 当前体重 48/800、平均体重 24/800；示例说明在日期下方仅出现一次，并明确历史趋势、初始与目标体重属于示例。缺失身体数据时说明同样纳入示例范围。 | 06、06b、06c |
| 18 | P2 | 已做文案；间距未统一改 | 通用隐私／确认说明仅在第 1 步；其余依次说明年龄范围、身体指标、活动消耗、目标确认。14px #697588。保留现有 scaffold 的 20px 内容间距，未单独重排为 12px。 | 08-onboarding-01、02、03、04、05 |
| 19 | P2 | 已做 | 选中项白底、2px #17243B 描边及深色勾；人形选中深色、未选中 #9AA4B2；范围、活动、目标选择一致。彩色实心品牌与营养图标不受影响。 | 08-onboarding-01、03b、04、04b、05 |
| 20 | P2 | 已做 | 日／周／月容器 #E9EEF5、48px、圆角 24、内边距 4；选中块白色、0/1/3 的 8% 阴影；文字选中 16/800、未选中 16/700。 | 06、06b、06c |

截图简称均位于本目录 `screenshots/`；例如 03c 指 `08-onboarding-03c-legacy-rounded.png`。

## 核心正确性证据

- `npm run verify`：通过；类型检查、ESLint、270 项测试、密钥扫描均通过。[完整日志](evidence/verify.log)。
- 新增／更新测试覆盖 BMI 18.4999、18.5、23.9999、24、27.9999、28，以及共用档案分类与色带位置；营养目标计算相关既有测试全部保留并通过。
- 刻度检查同时验证数学往返和实际浏览器内 SVG 标签中心。真实指针值由“中心指针相对最近标签的像素位移 ÷ 12px × step + 标签值”求出；并非仅比较 `aria-valuenow`。
- 旧体重 81.2：显示 81.0、实际指针 81.0、scrollLeft 1344px，误差 **0 < 0.25kg**。
- 旧身高 180.56789：显示 181、实际指针 181、scrollLeft 972px，误差 **0 < 0.5cm**。
- 360、390、768 宽度及 100/250cm、25/350kg 两端均通过，误差为 0；刻度标签保持完整可见。原数据库值仍为 81.2、180.56789。[浏览器测量记录](screenshots/checks.json)。
- 真实页面调用现有 repository 完成“保存档案 → 生成预览 → 打开/关闭计算方式 → 确认目标 → 回到首页”，并检查内存 SQLite 中确有 `confirmed_at`；未直接伪造确认状态。
- BMI 采用 [国家卫健委 WS/T 428《成人体重判定》](https://www.nhc.gov.cn/wjw/yingyang/201308/a233d450fdbc47c5ad4f08b7e394d1e8.shtml) 的分类阈值；应用原有 20–64 岁、普通成人等适用性筛选保持原样，未扩大适用人群。

## 预览与截图

预览目录 `/tmp/oura-review`，Expo Web 端口 8089。使用 Playwright 和系统 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`，headless，390×844，DSF 2（PNG 780×1688）。

最终截图前已结束 Expo，清理主项目与预览目录的 `.expo`、`node_modules/.cache`，以及 `$TMPDIR/metro-*`、`$TMPDIR/haste-map-*`，再运行 `expo start --web --clear --port 8089`。

沿用原有独立 ReviewApp 预览夹具：餐食与图片来自既有评审数据；体重历史为既有开发预览示例。引导页通过仅在预览目录运行的内存 SQLite 桥调用真实业务代码。没有把夹具加入生产应用，没有以示例冒充真实用户记录；本次未新编造餐食／趋势数据。保存中截图通过预览桥延迟现有异步写入捕获。

已逐张打开检查以下 **21 张**最终 PNG：

| 截图 | 检查结论 |
| --- | --- |
| [01-home](screenshots/01-home.png) | 彩虹条／浅蓝渐变保留；宏量环已去除，数字／单位／精度正确，超出信号收敛。 |
| [02-diet](screenshots/02-diet.png) | 共用蛋白质配色同步，原数据和布局完整。 |
| [03-meal-detail](screenshots/03-meal-detail.png) | 蛋白质黄橙图标正常，照片、估算值与交互入口完整。 |
| [04-settings](screenshots/04-settings.png) | BMI 24.8 为超重，标签注明中国标准；档案箭头一致，彩色列表图标无底块。 |
| [04b-settings-scrolled](screenshots/04b-settings-scrolled.png) | 全部设置行、缩进分隔线、显示开关正常。 |
| [06-weight-week](screenshots/06-weight-week.png) | BMI 分段／指针一致，直线与末点清楚，示例说明只出现一次。 |
| [06b-weight-month](screenshots/06b-weight-month.png) | 月统计和折线完整，末点为当前值。 |
| [06c-weight-day](screenshots/06c-weight-day.png) | 日统计和分段选中态正常。 |
| [08-onboarding-00-welcome](screenshots/08-onboarding-00-welcome.png) | 彩色实心信息图标和圆形品牌标志保留。 |
| [08-onboarding-01](screenshots/08-onboarding-01.png) | 男性已选中，白底深色描边与勾，主按钮可见。 |
| [08-onboarding-02](screenshots/08-onboarding-02.png) | 日期和年龄对应，步骤专属帮助显示。 |
| [08-onboarding-03-body-scrolled](screenshots/08-onboarding-03-body-scrolled.png) | 身高172、体重65.5与指针对齐，单位靠近数字。 |
| [08-onboarding-03b-body-scope](screenshots/08-onboarding-03b-body-scope.png) | 范围选中态统一，页面可正常向下滚动。 |
| [08-onboarding-03c-legacy-rounded](screenshots/08-onboarding-03c-legacy-rounded.png) | 181／81.0 的指针对齐，边缘标签完整。 |
| [08-onboarding-03d-bmi](screenshots/08-onboarding-03d-bmi.png) | 引导 BMI 同样显示超重与中国标准，测量体脂字段保留。 |
| [08-onboarding-04](screenshots/08-onboarding-04.png) | 运动次数选中态、帮助和固定主按钮正常。 |
| [08-onboarding-04b](screenshots/08-onboarding-04b.png) | 全天活动选择独立存在，深色描边与勾一致。 |
| [08-onboarding-05](screenshots/08-onboarding-05.png) | 次要文字动作并排，唯一实心主动作保留。 |
| [08-onboarding-05b-saving](screenshots/08-onboarding-05b-saving.png) | 深色主按钮、白色指示器和“保存中…”可读，次要动作禁用。 |
| [08-onboarding-06-confirm](screenshots/08-onboarding-06-confirm.png) | 目标卡只有标签、大数与三宏量；无方法 ID／文字墙。 |
| [08-onboarding-06b-method-sheet](screenshots/08-onboarding-06b-method-sheet.png) | 计算依据完整，不透明底部弹窗无透字，关闭按钮可用。 |

## 视觉复核与工具限制

使用 design-taste-frontend 应用界面检查及 React 最佳实践清单。没有重新抽取设计方向：本任务明确沿用 Orea、Nunito、顶部浅蓝渐变与彩色数据图标。

自动浏览器检查在 390 / 768 / 1440 下为 **0 FAIL、4 WARN**，已打开其全部 6 张输出图。命令显式允许 `palette-terracotta`（清单指定的 #E5533D 超出信号）和 `heavy-shadow`（现有 Orea 轻阴影，原评审已认可）；未为了通用规则改掉指定风格。[自动检查结果](evidence/taste-inspect.log)。

四项警告的处置：

- 数字与单位混合字体：Nunito 承担数值、系统字体承担单位，符合本次明确的单位样式要求。
- 多个 h1：React Native `accessibilityRole="header"` 的 Web 映射所致，属既有语义映射，本轮未全局重构。
- 卡片边框：工具将未设置颜色且宽度为 0 的浏览器边框颜色也计入，截图中没有对应深色卡片框。
- 手机标题 32px：沿用 Orea 现有根标题；本轮没有要求缩小首页标题。

源码通用 lint 仍把 `OnboardingUI.tsx` 导入名 `shadow` 报为 1 项 FAIL；这是既有 Orea 卡片 token，非 TypeScript／ESLint 错误，未通过删除品牌样式或隐藏报告消除此项。[原始记录](evidence/taste-lint.log)。

Expo Web 预览仍有既有的 react-native-svg 相关 React 控制台提示和 `useNativeDriver` Web 回退提示；浏览器 `pageerror` 为 0，截图与点击流程正常。本报告只证明 Web 评审与项目验证，没有宣称做过 Android 真机验证或生产构建。

最终视觉轮次（主观自评，采用应用界面范围）：

- 一秒看到：剩余热量、体重趋势、确认页每日目标，各页主信息明确。
- 设计想法：保留 Orea 的轻蓝背景与彩色营养线索，让真实数值和下一步动作承担主要层级。
- 可交互内容：刻度尺、步骤选项、日周月切换、目标确认与计算方式弹窗。
- 布局：日期条／摘要／二列指标／记录；档案网格／设置列表；目标摘要／说明弹窗／固定主按钮。
- 设计 7.5、可用性 8、创意 6.5、内容 8，加权 7.5/10；这是现有设计内的修订，非全新视觉概念。品牌渐变与应用图表按用户要求保留，不套用营销页的图片数量等限制。
- 首轮发现并修正：档案标准文字拥挤（04）；弹窗透字（06b）；测量数字输入框留白（03／03c）。仍保留根标题和轻阴影，以及上表注明的 P2 次要间距差异。

## 范围核对

未新增依赖；未修改数据模型、数据库结构、迁移、持久化实现、AI 调用、权限／费用同意流程、营养目标算法；旧值未编辑时存储精度不变。BMI 原有持久化元信息版本未变更，仅统一当前计算／分类显示。

未触碰 `../docs/design/round-5/`、`WAVE1_021_INTEGRATION_BUILD_REPORT.md`、`docs/integration-021/`。未提交、暂存、切换或写入 Git 状态。
