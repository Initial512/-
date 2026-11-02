# Orea 第七版：质感升级

2026-11-02。基于 `ui/orea-redesign` / `d84dca1`，对照用户提供的 orea-1、orea-3、crop1 保留现有布局，升级绘制与材质。正式界面继续使用现有数据及统计结果。

## 清单逐条结果

| 项目 | 结果 |
| --- | --- |
| 1. 图标 | 已完成。复用 react-native-svg 自绘实心火焰、刀叉、运动人物、碳水、脂肪、蛋白质、首页及人物图标。选中 Tab 使用填充版，未选中保留描边版。设置主图标放在同色 `1A`（约 10%）圆形底中；返回、更多、行末箭头继续使用清晰的操作符号。餐食列表缩略图与刀叉占位遵循第 10 项的圆角方形规格。没有新增图标库。 |
| 2. 图表 | 已完成。首页各餐柱图改为 SVG，柱宽 7dp、圆头半径 3.5，纵向主色到 40% 透明渐变；同色 40% 透明虚线基线、淡灰餐次标签。柱高仍来自既有各餐 kcal 与真实最大值，0 保持 0，未知保持“—”，部分估算的读屏说明保留。 |
| 3. 圆环 | 已完成。首页与饮食页指标环为 5dp，供能占比环为 6dp；进度圆头，同色 12% 底轨。指标环保留轻微 SVG 线性渐变。可选的真正角向渐变未实现：这轮沿用已有 SVG 线性方案，没有为此引入额外渲染库。 |
| 4. 剩余条 | 已完成。红→橙→粉紫→蓝的五段色标，高 10dp；主蓝实心滑块、3dp 白边、柔和阴影、淡蓝竖向细线。位置仍绑定现有摄入/目标进度；没有目标或剩余不可计算时不画虚假进度与滑块。 |
| 5. 阴影边缘 | 已完成。共享 Card 使用原生 `boxShadow`：`0px 1px 2px rgba(16,24,40,.04), 0px 8px 24px rgba(16,24,40,.06)`，配 `rgba(23,36,59,.05)` 的 1dp 边缘。移除 Card 的 elevation 和旧 shadow 系列样式，没有引入 shadow-2。Chrome 实测两层阴影均生效。 |
| 6. 数字字体 | 已完成。Nunito 800 用于首页、饮食概况及详情的主要数值；仅导入一个字重文件。tabular-nums、字距 -0.5；单位恢复系统字体、次级色，约数字 40%，保持同一文本基线。字体异步加载时直接显示系统粗体，失败仍可操作，不阻塞整个应用。详情“约”与估算范围保留。 |
| 7. 根页背景 | 已完成。今天、饮食、运动、我的共用 SVG 浅蓝渐变 `#DDEEFF → #F6F9FC`。保留运动页真实“暂未接入”状态，没有绘制参考图中的虚构运动数据。 |
| 8. 底栏 | 已完成必选项。中心 + 为 `#17243B` 实心圆、白色 +、柔和阴影；选中 Tab 填充。未恢复可选的第二版悬浮胶囊：保留目前独立占位底栏及已有磨砂/减少透明效果降级，避免改变已通过的导航和内容避让。 |
| 9. 动效 | 已完成。主要数值约 600ms ease-out 计数；指标环、供能环和柱图约 600ms 生长；可点 Card 按下缩至 0.97、spring 回弹；中心 + 触发 Light haptics，调用失败不阻断来源面板。全部动态绘制与卡片缩放尊重现有系统减少动态效果状态，保留原焦点、来源控制器与导航回调。详情带 liveRegion 的标题提供最终估算文本的读屏名称，避免计数过程改变其播报文本。 |
| 10. 细节 | 已完成。食物缩略图圆角 14、小阴影；无照片/加载失败共用浅蓝渐变刀叉占位，图标前景层明确置于渐变上方。Card 主要内边距统一 20，指标卡、记录卡及餐次分组卡间距 12。保留两页各自缩略图尺寸：主页 60、饮食 56；有图/无图文字起点分别实测为 115 / 115 和 113 / 113 CSS px。章节间留白按原层级保留。 |

## 新增直接依赖

通过 `npx expo install expo-haptics expo-font @expo-google-fonts/nunito` 安装：

| 依赖 | 版本 | 理由 |
| --- | --- | --- |
| expo-haptics | ~58.0.7 | + 的轻触觉反馈 |
| expo-font | ~58.0.11 | 本地数字字体异步加载与失败回退；原间接依赖提升为直接依赖 |
| @expo-google-fonts/nunito | ^0.4.2 | Nunito_800ExtraBold 本地字体资源，仅加载该字重 |

没有新增截图依赖。预览使用 Codex 运行时已有 Playwright、pngjs、pixelmatch 与系统 Chrome；Web 运行所需依赖只在 `/tmp/oura-review` 同步安装。字体采用 `useFonts` 运行时加载，不采用构建期嵌入，所以没有为安装器提示的可选 expo-font config plugin 修改动态配置。

`expo install --check` 另外提示原有 Expo、dev-client、file-system、image-manipulator、sqlite、RN 有补丁更新建议（58.0.22、58.0.18、58.0.13、58.0.16、58.0.15、0.88.1）。本轮保留任务指定 Expo 58.0.19 / RN 0.88.0 基线，没有顺带升级这些依赖；三项新增直接依赖未被列为不兼容项。

## 文件清单

| 文件 | 变更 |
| --- | --- |
| `package.json`、`package-lock.json` | 三项直接 UI 依赖及锁定解析 |
| `src/ui/oura/Texture.tsx` | 新增数字计数、渐变背景、剩余条、SVG 渐变柱 |
| `src/ui/oura/index.tsx` | Card 双阴影、圆环底轨/动画、spring 按压与共享 token |
| `src/ui/oura/OreaTabs.tsx` | 深蓝 +、选中填充图标、触觉反馈 |
| `src/ui/oura/MealPhotoPlaceholder.tsx` | 共用浅渐变占位、阴影与图标前景层 |
| `src/ui/moonlight/Icon.tsx` | 实心 SVG 轮廓与 regular/fill 选择 |
| `src/ui/moonlight/theme.tsx` | 字体加载状态、背景 token；原减少动画设置逻辑保留 |
| `src/ui/moonlight/Glass.tsx` | 无照片场景的浅蓝背景 |
| `src/ui/moonlight/Page.tsx` | 设置图标同色圆底、内容卡间距 |
| `src/features/dashboard/MoonlightHome.tsx` | 数字、各餐柱图、剩余条、指标环与缩略图材质 |
| `src/features/dashboard/ExerciseScreen.tsx` | 渐变背景与填充运动图标 |
| `src/features/records/DietSummary.tsx` | 数字字体、细圆头供能环与生长动画 |
| `src/features/records/RecordsScreen.tsx` | 餐次卡间距/内边距、缩略图阴影 |
| `src/features/meals/MealResultScreen.tsx` | 数字、单位与面板内边距；保留估算和详情交互 |
| `src/features/me/StaticScreens.tsx` | 共用背景、圆形同色设置图标底 |
| `docs/design/orea-redesign/v7/` | 本报告、验证日志、浏览器检查结果、指定截图及补充截图 |

## 验证

- `npm run verify` 通过：TypeScript、ESLint、252 项测试、密钥扫描。没有删除、放宽或改写任何现有测试；完整输出见 [VALIDATION.txt](VALIDATION.txt)。
- `git diff --check` 通过。
- 沿用 `/tmp/oura-review`，同步 `src/` 与 UI 依赖，正式入口和正式路由不改；最终预览命令为 `npx expo start --web --no-dev --minify --port 8089`，排除开发加载提示对截图的影响。
- Playwright + 系统 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` headless；指定截图 390×844、DSF 2，PNG 为 780×1688。等待 `document.fonts.ready`，页面与滚动后均留出 3.2 秒稳定时间。
- 回归通过：各餐图及“超出 3.5g”、今日小结、早餐/午餐/晚餐分组、日历开关、待处理筛选、来源面板取消、Tab 导航、详情双按钮尺寸、详情展开、来源依据。
- 1/3/4/5 条记录标题与数量、超过四条的最近四条与全部记录入口、独立识别工具链接、空/待处理/加载/读取失败、无目标、热量超出均通过。见 [regression.json](screenshots/regression.json) 和 [checks.json](screenshots/checks.json)。
- 有图与无图行文字起点相等；共享占位的实心刀叉可见；360/390/768 宽度没有页面横向溢出。
- Chrome 实测 Nunito 字体已加载、7dp SVG 柱与双层阴影已生效。普通及减少动态效果状态均完成稳定帧对比：pixelmatch threshold 0.05，变化像素为 0；该阈值排除 GPU 阴影边缘的微量色值舍入差异。阻断字体资源后，系统字体回退仍显示完整页面与最终数字。
- 浏览器功能捕获无 pageerror；主截图脚本无未过滤 console error。沿用原预览对 RN Web SVG 非布尔属性/属性名称兼容警告的过滤。
- 额外设计 inspector 在 1440/768/390 宽度运行。用户明确要求的双阴影以 `--allow heavy-shadow` 保留，结果 0 FAIL / 4 WARN，见 [INSPECTION.txt](INSPECTION.txt)。四条提示分别为数字专用字体、RN header 角色被当成多个 h1、忽略 alpha 的边缘对比估计、32px 手机根标题；这些属于本轮明确规格或既有布局，未据此改变已批准的设计。已打开该检查的六张图；它的 page 拼图不能代替 RN 内层滚动检查，所以另外拍摄了指定下滚图。

预览继续复用 v5/v6 已有内存夹具及照片：四条共 1564 kcal，目标 2020 kcal，蛋白质 104.5 / 101g。没有新增正式样例数据、没有把参考图数据复制进产品，没有初始化存储、调用 AI 或请求权限。边界变体仅在原 `/tmp` 预览中运行。

## 截图逐张检查

| 截图 | 检查结果 |
| --- | --- |
| [01-home.png](screenshots/01-home.png) | 渐变背景、圆体数字、五段渐变条、实心指标符号、细柱、同色底轨、超出提示均可见；主卡布局保留。 |
| [01b-home-scrolled.png](screenshots/01b-home-scrolled.png) | 四条记录、刀叉占位、全部记录和识别工具完整可见，文字对齐；底栏保留且不盖住工具入口。 |
| [02-diet.png](screenshots/02-diet.png) | 今日小结和超出状态保持；细圆头供能环、圆体总值、早餐两条有图/无图行可见。 |
| [03-detail.png](screenshots/03-detail.png) | 真实预览照片、填充宏量符号、数字/单位比例、估算范围、原图入口、等尺寸动作按钮清晰，无重叠。 |
| [04-settings.png](screenshots/04-settings.png) | 蓝色背景统一、卡片双阴影、设置图标同色圆底、选中人物实心图标可见。 |
| [00-home-v6-vs-v7.png](screenshots/00-home-v6-vs-v7.png) | 左为原始 v6 文件，右为本轮首页，上方分别标注“第六版”“第七版”；1560×1760。v6 原图中的“4 餐”按用户指定保留在旧图中，正式实现仍为 v6 最终修订后的“4 条”。 |
| [04b-settings-scrolled.png](screenshots/04b-settings-scrolled.png)、[05-exercise.png](screenshots/05-exercise.png) | 补充核对设置圆底、运动浅蓝背景与真实空状态；没有添加运动统计数据。 |

所有指定图片及对比图均已逐张打开检查。

## 已知问题与范围

1. 本轮按要求未安装 Android 模拟器，也未构建或运行新 APK。Web 的阴影模糊、字体基线/抗锯齿及 SVG 渐变与 Android 原生可能不同；原生 boxShadow 设备兼容性、触觉强度与运动性能还需新 Android 包真机核对。新增原生模块需要重新构建包含它们的开发客户端/APK，旧包不能用于判断此次效果。
2. 真正角向渐变与第二版悬浮胶囊均为清单中的可选项，本轮未采用，原因见第 3、8 项。保留现有减少透明效果降级。
3. 运行时数字动画使用现有 RN Animated；列表规模仍由原展示规则控制，不引入额外动画引擎。未知数字继续用“—”，减少动态效果时直接呈现最终值。
4. 数据模型、存储、统计规则、AI 调用、权限流程和费用流程均未改；导航目的地、读屏操作名称、N 条标题、超出提示、今日小结、各餐柱图及识别工具入口保留。未执行任何 git 写命令。
5. 起始未跟踪的 `WAVE1_021_INTEGRATION_BUILD_REPORT.md`、`docs/integration-021/`、`../docs/design/round-5/` 未触碰。

本轮沿用指定 Orea 世界，不另抽取新风格。人工复核重点为数字层级、彩色实心图标、阴影边缘、渐变柱、占位对齐与底栏避让；这六项均已在最终图片中确认。未用 Web 观感代替 Android 真机验收。

## 微调

2026-11-02，基于 `af1b572` 的设计评审微调；本节更新上文第 2、6 项的最终规格。

- 今日各餐 SVG 柱宽由 7 改为 11，圆头半径 5.5，x 改为 9.5 以保持居中；纵向同色渐变为顶部 100% → 底部 55% 不透明度。虚线基线仍为 40%，餐次标签、600ms 生长动画、柱高及零值/未知值逻辑均保留。
- `NumberText` 配套单位统一为 600 字重，继续使用现有次级文字色 `#697588`。首页主数值单位为 14.4/32，营养指标为 12.15/27，饮食总量为 14.85/33，详情主值为 19.35/43、营养值为 10.35/23（均为 45%）；24 和 19 字号的紧凑数值保留约 45% 的 11 和 9 字号单位，仅增强字重。保持原嵌套文本基线及详情 `alignItems: 'baseline'`。
- `npm run verify` 通过：TypeScript、ESLint、252 项测试、密钥扫描；`git diff --check` 通过。验证日志保存在 `/tmp/oura-review/verify-micro.log`。
- 预览沿用 `/tmp/oura-review`，只同步这四个源文件，使用 `expo start --web --no-dev --minify --port 8089`；未新增依赖。Chrome 390×844、DSF 2，等待 `document.fonts.ready` 与至少 3.2 秒稳定时间后，覆盖 [01-home.png](screenshots/01-home.png)，并重新生成 [00-home-v6-vs-v7.png](screenshots/00-home-v6-vs-v7.png)。左侧 v6 原图保持原文件。
- 两张交付图片已分别打开检查：首页柱形更饱满、底部颜色清晰，零值仍无柱；单位清晰且基线不变，无换行或遮挡；对比图标题、左右版本和尺寸保持。额外打开 `/tmp/oura-review/micro-screenshots/` 中饮食页、详情页及展开详情截图，确认共享数字各处单位没有挤压内容。DOM 实测柱宽 11、半径 5.5、底部 stop-opacity 0.55，单位字重均为 600；详见 `/tmp/oura-review/inspect-micro.log`。
- 仅修改上述视觉样式、指定的两张图片及本报告；数据、存储、AI、权限、费用流程、动画与其他设计保持原样。未执行 git 写命令，未触碰起始未跟踪文件，未安装模拟器。
- 复跑原 v7 浏览器回归脚本（仅在 `/tmp` 将柱宽断言更新为 11）通过：动画稳定帧、占位对齐、各记录数量/空/待处理/加载/错误/无目标/超出状态、导航、360/390/768 宽度、减少动态效果及字体加载失败回退；输出位于 `/tmp/oura-review/micro-screenshots/regression.json`。截图流程的日历、筛选、来源面板取消及详情操作检查也通过，无浏览器运行错误。
