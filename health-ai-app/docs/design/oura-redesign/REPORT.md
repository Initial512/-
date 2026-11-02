# Oura 风格视觉重设计交付说明

## 设计方向与数据映射

本轮以近黑、深炭灰与克制的低饱和色建立新的视觉语言。留白、细边框、轻字重和圆环取代月白背景及模糊玻璃；原业务判断、持久化、费用确认与权限流程继续沿用。

首页圆环表示**现有营养估算摄入 / 已确认的热量目标**，不是健康评分。目标或摄入未知时显示空轨，不将未知值当作 0；数值仍使用既有估算及范围。三大营养素显示既有数据与已确认目标。项目没有睡眠、准备度或活动分数，不展示虚构数据。

项目没有 AI 对话或建议的数据与调用。新增的「AI 识别」页是只读页面，展示当日最近一餐已有的识别状态及可用食物线索，链接到原餐食详情和 AI 与 Key 设置；不生成对话或发起新请求。不可靠识别不以食物名称冒充可靠结果。

## 设计 token

| 类别 | 值 |
| --- | --- |
| 背景 / 卡片 / 抬升表面 | `#101316` / `#1A1E22` / `#22272B` |
| 主文字 / 次文字 / 弱文字 | `#F2F1EC` / `#A5ABB0` / `#7F878B` |
| 边框 | `#30363A` |
| 雾蓝 / 灰紫 / 柔金 / 鼠尾草绿 | `#A7BEC8` / `#B6AFC7` / `#CDBD98` / `#A8BDAA` |
| 错误 | `#E3A6A4` |
| 字号 | 标签 11、说明 13、正文 15、标题 24、展示数字 48 dp；各页面按内容细调 |
| 间距 | 4 / 8 / 12 / 16 / 24 / 32 / 40 dp |
| 圆角 | 12 / 18 / 24 dp，胶囊为 999 |
| 阴影 | 黑色、透明度 0.16、半径 14、偏移 (0, 6)；主要卡片使用细边框 |
| 动效 | 按压 140 ms、入场 360 ms、圆环 800 ms；遵循系统减少动态效果 |

## 组件与页面

- `ScoreRing` 用 `react-native-svg` 的细圆角描边和渐变绘制，`Animated` 绘制进度；接受 0–1 的比例，空值保留空轨。
- `Card` 提供实色、细边框和按压反馈；`SectionHeader` 统一标题与可选操作；`FadeIn` 提供淡入和小幅上移。令牌与组件位于 `src/ui/oura/index.tsx`。
- 首页：摄入圆环、营养概览、最近记录、AI 识别入口和独立底栏；保留今日概况、来源选择、记录、拍照、我的及错误恢复。
- 餐食详情：独立照片区域和深色结果卡片；原识别状态、来源、展开详情、重试及删除确认保留。
- AI 识别：新增只读结果页和返回栈路由，显示已有状态并通往详情、记录和 Key 设置。
- 我的：重新组织档案概览、设置分组和隐私说明；资料编辑、设置入口、Key 状态、开关和版本信息保留。
- 共享 Moonlight 兼容层改为深色实色，关闭模糊，供仍使用旧组件的弹窗和其他页面一致呈现；因此未迁移页面也会继承深色配色，但其布局和行为未整体重做。状态栏使用浅色文字。

## 文件清单

- `src/ui/oura/index.tsx`：新 token、圆环、卡片、标题和入场组件。
- `src/ui/moonlight/theme.tsx`、`src/ui/moonlight/Glass.tsx`：旧组件兼容深色实色。
- `src/features/dashboard/MoonlightHome.tsx`：首页。
- `src/features/meals/MealResultScreen.tsx`：餐食详情。
- `src/features/ai/AiInsightsScreen.tsx`、`src/features/ai/insightPresentation.ts`：AI 识别页与只读标题映射。
- `src/features/me/StaticScreens.tsx`、`src/features/health/ProfileSummary.tsx`：我的与档案摘要变体。
- `src/app/navigation/stack.ts`、`App.tsx`：新增只读页面入口及路由。
- `__tests__/home-navigation.test.ts`：更新两项旧视觉结构断言，保留导航、安全区、触控尺寸以及照片来源和授权相关测试。
- `__tests__/ai-insights.test.ts`：新增两项测试，覆盖路由返回与不可靠状态的展示。

## 验证

`npm run verify` 已通过：TypeScript、ESLint、245 项测试、密钥扫描均通过；0 失败、0 跳过。首页两项依赖旧圆形按钮和固定边距的源码断言已调整为新底栏结构，业务测试未删除。截图与真机验证的边界见下方。

## 截图与评审

**未生成截图，视觉验收尚未完成。** 以下是预定的 390 × 844 输出路径，目前文件不存在：

- `screenshots/01-home.png`
- `screenshots/02-detail.png`
- `screenshots/03-ai.png`
- `screenshots/04-settings.png`

在 `/tmp/oura-review` 的临时副本中安装了 `react-native-web`、`react-dom` 和 Expo Metro runtime，以独立入口挂载四个真实页面组件并注入只存在于内存的合成数据。Expo Web 服务及 Metro Web bundle 返回 HTTP 200，但未能实际渲染：系统 Chrome 由 Playwright 启动后 SIGABRT；另行下载的 Playwright 官方 Chromium headless shell 因 `MachPortRendezvousServer: Permission denied (1100)` 以 SIGTRAP 退出；计算机浏览器接入宿主也不可用。项目的 package.json 和锁文件未加入截图依赖。

## 已知问题与待评审

- 本机没有 Android 模拟器，且 Web 渲染未能运行；Android 原生渲染、系统字体、TalkBack、动态效果、相机和系统弹窗均未验收。
- 请重点评审空数据与已有记录状态、长文案及大字号下的留白和滚动、圆环含义，以及深色主题下照片和状态提示的可读性。
- 未构建 APK、未执行真实 AI 请求，也未改变原有正式版本构建状态。
