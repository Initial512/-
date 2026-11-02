# Orea v11 + v12 合并续跑报告

2026-11-02，分支 `ui/orea-redesign`。本报告及全部截图统一放在 v11，不另建 v12 报告。

## 续跑检查与完成范围

本次开始时 `git status --short`、`git diff --stat` 均为空；当前 HEAD 为 `0f24da7`。用户提到的相机、Surface 和玻璃清理已存在于该版本中，因此直接审查并延续，没有恢复、覆盖或回滚。开始时 v11 目录有中断前的部分截图、清理前清单和脚本，但没有 REPORT.md，也缺日期弹层截图和最终检查结果。

已核查并完成第 4–6、8–13 项、图标、启动页和相册读取。第 7 项真实页面已接入新布局；**可编辑食物列表、识别后才“保存这一餐”因硬约束暂停**，原因及可选方案见下文。未修改数据库结构、仓储格式、AI 调用、照片保存顺序或费用同意规则。

## 第 4–13 项

| 项目 | 最终实现与核查 |
| --- | --- |
| 4 我的 | `src/features/me/StaticScreens.tsx` 删除“显示 / 减少透明效果”分区。应用源码全局无“年龄为保存时填写值，尚未提供生日”。 |
| 5 首页 Key 提示 | `MoonlightHome.tsx` 不再显示“AI 未设置 · 去设置”。无 Key 提示只在用户选择/拍摄照片后、照片本地保存成功后出现。AI 工具入口和离线状态保留。 |
| 6 应用内相机 | `MealCameraScreen.tsx` 经 `App.tsx` 的真实 `pick('camera', …)` 直接打开全屏 Modal。移除来源菜单和 `PhotoDraftSheet.tsx`。黑色取景、40dp 关闭/闪光灯、约 280dp 扫描框、4dp 白色圆角角标、上下循环蓝色渐变线、40% 黑色框外遮罩、72dp 白快门及外环、48dp 相册入口。拍照/选图后框内定格，保存/识别期间显示状态动画。相机拒绝或启动失败显示空状态，“去开启”打开系统设置；相册按钮始终提供替代路径。关闭、快门、来源切换在保存/识别期间受锁保护。后台不保留活动取景，回前台刷新权限。尊重系统减少动态效果。 |
| 6 保存/费用 | `acceptPhoto`、`save` 继续调用现有 `submitPhoto`、`runQueue`。无 Key 先保存本机，再显示圆角 24 白卡“去设置 / 先存下来”；保存失败留在照片确认状态。有效且已验证 Key 仍须明确点“同意费用并保存识别”；未知、暂停或未验证 Key 仅提供本地保存。没有自动授权收费。相册导入时间说明保留。 |
| 7 结果与详情 | 真实 `MealResultScreen.tsx` 统一照片大图 + 实底白卡，依次显示热量、三大营养素、食物线索、来源、深色主按钮。蛋白质/脂肪/碳水分别复用首页橙/蓝/绿。删除必须先展开才可见的营养详情门槛；缺照片、缺营养仍诚实显示不可用/待估算。新提交通过 `resultMealId` 呈现“识别结果”，从记录进入呈现“餐食详情”。编辑与保存语义限制见下一节。 |
| 8 饮食空态 | `Page.tsx` 的 `EmptyState`、`RecordsScreen.tsx` 使用实底白卡，普通正文对比清晰，无整卡淡化。空日期不造餐食或目标；已有餐食仍使用真实状态。 |
| 9 选择日期 | `DatePickerSheet` 使用圆角 28 白色底层、把手、左标题右关闭；深蓝 45% 遮罩。月份 Nunito 800，36dp 浅灰月切换按钮；星期 #697588；日期 40dp 圆、今天蓝边、选中深蓝白字，记录日蓝点 4dp。真实 `listRecordDates` 提供记录日期，未来禁点，未来月份不可前进。“回到今天”只改待选日期，“查看 X月X日”才应用。删除圆点说明。 |
| 10 全局玻璃清理 | 已移除 `Glass.tsx`、`BlurView`、`BlurTargetView`、`expo-blur`、减少透明开关和主题状态。统一 `Surface.tsx` 实底组件；完整位置清单见下文。 |
| 11 首页卡片静态化 | 删除“今日概况”Sheet、状态、焦点记录、开关、动作行；大卡右箭头删除，原 Pressable 改 View；四张小卡不传 onPress，不生成空 Pressable。对应入口不再有按压反馈或触感调用。实际餐食记录和底部导航仍可点击。新增测试仅验证删除后不可交互，不保留原弹层行为测试。 |
| 12 健康档案与目标 | `HealthProfileScreen.tsx` 删除三个指定入口及不可达历史弹层展示代码；草稿、历史和所有仓储 API 保留。`ProfileSummary.tsx` 概览白卡每行 52dp、1px 分割线，数值使用已加载 Nunito 600。目前独立“未确认草稿 / 已确认历史”的浏览入口已无；第五步仍会创建/预览新草稿并明确确认，已确认目标显示在概览和首页。不迁移或删除旧草稿/历史。 |
| 13 导航 | “我的”卡右上选择“查看”：避免整卡点击与各字段小箭头冲突，目的地明确为档案概览。各字段仍按原步骤进入编辑，体重仍按原功能开关进入体重趋势。概览点“编辑档案”才进入五步。普通编辑第一步返回到本页概览，中间步骤逐步返回，确认页返回第五步；仅保存及确认启用后也回到同一个概览。整个过程为同一 health 路由内切换 mode，不 push 新概览；首次 onboarding 的退出首页规则保留。无档案的“查看”也先进入诚实的空档案概览。 |

## 第 7 项：旧 UI 为什么看起来没有生效

对照改造前提交 `c9163d2` 和当前真实组合根：

- 旧 UI 就在 `src/features/meals/MealResultScreen.tsx`，`App.tsx` 的 `case 'meal'` 已经引用它。不是未挂路由，也不是 feature flag 或仅 mock 的组件。
- 旧组件初始 `expanded = false`。热量大数字及三大营养素分别被 `!photoUsable || !meal?.nutrition || expanded`、`meal?.nutrition && (!photoUsable || expanded)` 条件包围；完整食物列表也在 `expanded` 内。因此真实识别成功且照片存在时，这些内容默认隐藏，先显示照片上的营养气泡，需要点击“食物与营养”展开才看到另一版详情。旧路径也没有单独的“识别结果”展示语义。
- 现在移除上述展示条件，真实提交和历史餐食均使用新白卡。`resultMealId` 只是本次会话中的展示标识，不修改数据格式；重新打开已保存记录按详情语义呈现。

**暂停的部分及选项：**

1. 没有找到可复用的食物编辑提交逻辑。现有食物是 `recognitionFromRow(record).food_items` 的只读识别线索，仓储没有修改食物份量/名称并同步营养快照的既有入口。为了不出现“界面可编辑但实际没保存”的假操作，本轮保留只读列表。可选后续方案是另行批准“用户修正值”的存储与快照重算设计，再实现编辑；这涉及本轮禁止修改的存储/识别逻辑。
2. 当前 `submitPhoto` 在调用识别前就已持久化餐食和照片，识别结果也由原 job runner 写入。将识别后的按钮真正改为“保存这一餐”会改变保存顺序/授权边界，因此结果主按钮使用“完成记录”，详情使用“完成查看”，两者沿用返回行为，不二次写库。可选后续方案是另行批准草稿识别后提交的事务和失败恢复流程；本轮未做。异常、待授权状态继续使用现有“继续识别 / 重试 / 去设置”等真实操作。

## 玻璃与透明度清理清单

开始时 v11 REPORT 不存在，故先读中断留下的 [清理前清单](evidence/surface-inventory-before.txt)，再查改造前源码和本次全局搜索。当前搜索记录见 [清理后清单](evidence/surface-inventory-after.txt)。

| 清理前位置 | 处理结果 |
| --- | --- |
| `src/ui/moonlight/Glass.tsx` | 原 BlurTargetView、BlurView、canBlur 分支及 0.78/0.96 半透明白底删除；文件删除，以实底 Surface/SurfaceIconButton/MoonlightScene 替换。 |
| `src/ui/moonlight/theme.tsx` | 删除 reducedGlass、setReducedGlass、canBlur、高对比驱动玻璃的分支；保留系统 reduceMotion、字体加载、弹层焦点恢复。旧减少透明偏好不读取、不迁移；原开关本身是会话状态。 |
| `src/features/me/StaticScreens.tsx` | 整个显示分区和减少透明 Switch 删除。 |
| `src/features/dashboard/MoonlightHome.tsx` | 玻璃场景引用替换；本次进一步整段删除今日概况和内部开关、入口、焦点状态。 |
| `src/ui/moonlight/Page.tsx` | Page/Panel/空态图标/对话框实底；Callout 和 Tag 的半透明浅黄背景改实色。 |
| `src/ui/moonlight/Sheet.tsx` | 通用弹层白色 Surface；正常深色 45% 遮罩保留。 |
| `src/ui/oura/OreaTabs.tsx` | 底栏为实底 Surface；相机直接打开，旧来源菜单删除。 |
| `src/features/meals/PhotoDraftSheet.tsx` | 旧半透明照片确认组件删除，费用/本地保存操作移入相机的白卡。 |
| `src/features/meals/MealResultScreen.tsx` | 导航、照片提示、完整照片关闭按钮改实底；移除状态块整体淡入和旧折叠面板结构。 |
| `src/features/records/RecordsScreen.tsx` | 日历入口、月份按钮、日期弹层改实底。 |
| `src/features/health/ProfileSummary.tsx` | GlassSurface 改白色 Surface；本次补齐 52dp 分割行与 Nunito。 |
| `src/features/weight/WeightTrendScreen.tsx` | GlassIconButton 改 SurfaceIconButton。 |
| `src/features/health/BodyRuler.tsx` | 本次移除空值时包住整把刻度的 0.35 opacity；空值仍显示“—”、不补造值、无蓝指针。保留用于测量字体/无障碍说明的 opacity:0 隐形节点。 |
| `src/ui/oura/index.tsx` | 旧 Liquid Glass 注释清除；白卡、彩色图标及原彩虹能量条保留。 |
| `package.json`、lock、app.json | 续跑开始前 expo-blur 已移除，本次没有重复卸载；最终 npm ls 无 expo-blur，源码/配置无引用。 |

保留的透明度均有非玻璃用途：相机黑色按钮和框外遮罩、弹层/确认框深色遮罩；正常按钮按压/禁用反馈；未来日期淡化；短暂 FadeIn/步骤切换动画；字体测量的隐藏节点。阴影/细边框的 rgba 只作用于阴影或线条，不是半透明白卡。背景浅蓝渐变和彩虹热量条为明确要求保留的既有品牌视觉。

## 图标与启动页

已原样复制用户批准的 `~/.codex-bot-runs/icon/adaptive/` 下五张 PNG 到 `assets/brand/`，SHA-256 和逐文件相等检查见 [素材核对](evidence/approved-assets.json)。没有重画素材。

`app.json` 配置 `icon`、`android.adaptiveIcon.foregroundImage/backgroundImage/monochromeImage`；`expo-splash-screen` 插件使用 `#EAF3FF` 纯色、`splash-icon.png`、contain、imageWidth 180。没有改包名、版本号、versionCode。原生启动页效果没有用网页冒充，等待用户重建包后实际核查。

## 相册缩略图与权限

参考 [Expo SDK 58 MediaLibrary 文档](https://docs.expo.dev/versions/v58.0.0/sdk/media-library/) 及实际安装库的插件/类型定义，实现 `albumThumbnail.ts` 和相机中的只读适配：

- 仅打开相机后查询权限，在相机权限对话框完成后再请求相册，避免并发系统权限弹窗。一个 app 会话最多主动申请一次；拒绝不弹错误、不循环追问。
- 使用 `getPermissionsAsync(false, ['photo'])` / `requestPermissionsAsync(false, ['photo'])`，接受 `accessPrivileges: 'limited'`，不把部分照片授权误判为全部拒绝。
- `Query.eq(MEDIA_TYPE, IMAGE).orderBy(CREATION_TIME descending).limit(1)`，只解析最近一张**当前允许访问**图片的 URI 做 48dp 缩略图；不写入应用照片仓库、数据库或上传。部分访问时缩略图是授权集合中的最近一张。
- 拒绝、永久拒绝、空相册、原生模块/查询错误、缩略图加载失败均安静回退为原相册图标。系统选图仍用现有 expo-image-picker，不依赖这项读取授权。
- 插件显式 `granularPermissions: ['photo']`、中文读取说明、`savePhotosPermission: false`、关闭位置访问。blockedPermissions 阻止视频、音频、外部写入、媒体位置、录音。
- `app.config.cjs` 的既有 native-test 隔离变体同时阻止新增媒体权限，避免插件向隔离测试包引入读取权限。

### 最终 AndroidManifest 预期

通过 `expo config --type introspect --json` 只在内存运行插件，未生成/修改仓库 android/。配置生成的 Manifest 见 [权限证据](evidence/android-manifest-introspect.json)。结合依赖自身 Manifest，普通应用预期如下：

| 权限 | 用途/范围 |
| --- | --- |
| CAMERA | 应用内餐食拍照。 |
| READ_MEDIA_IMAGES | Android 13+ 仅图片读取。 |
| READ_MEDIA_VISUAL_USER_SELECTED | Android 14+ 部分照片授权支持。 |
| READ_EXTERNAL_STORAGE，maxSdkVersion=32 | 旧 Android 最小相册读取；无需写入。 |
| INTERNET | 原有网络调用/Expo。 |
| ACCESS_NETWORK_STATE、ACCESS_WIFI_STATE | 既有 expo-network 自身 Manifest 声明，用于原网络状态逻辑。 |
| VIBRATE | 既有 expo-haptics。 |
| SYSTEM_ALERT_WINDOW | Expo 模板/开发工具现有声明，非本次新增相册能力。 |

明确移除：READ_MEDIA_VIDEO、READ_MEDIA_AUDIO、WRITE_EXTERNAL_STORAGE、ACCESS_MEDIA_LOCATION、RECORD_AUDIO。blockedPermissions 会生成 `tools:node="remove"`，这些条目不是最终合并包中允许使用的权限。未请求写入、视频或音频。真正 Gradle 合并后的 Manifest 须在重建产物核对；本次没有 prebuild、构建或设备验证。

## 依赖与构建

- 已存在 `expo-camera ~58.0.14`，未重复安装。前次已配置中文 cameraPermission、关闭录音和条码能力。
- 本次使用 `npx expo install expo-media-library expo-splash-screen` 安装 SDK 58 匹配版本：`~58.0.13`、`~58.0.12`，同步 package-lock。动态 app.config.cjs 导致 CLI 无法自动登记插件的提示，已手工补齐 app.json 并用 introspect 验证。
- 安装连带更新三个插件工具依赖：@expo/config-plugins 58.0.11、@expo/image-utils 0.12.6、@expo/require-utils 58.0.5。
- `expo install --check` 提示既有 expo、dev-client、file-system、image-manipulator、sqlite、react-native 有补丁更新；本轮保持现有版本，不扩大为 SDK/原生库升级。安装过程报告现有依赖审计告警，未执行 audit fix。
- **需要用户重新 prebuild / 重建 Android 原生包**，新模块、权限、图标、启动页均不能只靠热更新生效。

## 验证、截图与复现

`npm run verify`：TypeScript 通过、ESLint 0 错误/警告、283 测试全部通过、密钥扫描通过。[完整日志](evidence/verify.log)。`git diff --check` 通过。

测试包括：`camera-policy.test.ts` 无 Key 持久化先于提示、重复提交幂等、设置 Key 不自动授予照片费用同意、相机拒绝分支；新增 `album-thumbnail.test.ts` 全部/部分授权、初次申请、拒绝/永久拒绝、空相册、权限和查询异常；新增 `profile-navigation.test.ts` 概览入口/字段入口分流、确认目的地、返回栈去重和静态首页卡片。

Web 预览 `/tmp/oura-review`，8089，`expo start --web --port 8089 --clear` 清缓存；Playwright 新上下文 390×844、DSF2。真实页面组件配独立内存测试数据库（8091），没有读取用户数据库或调用 AI。首页/我的/饮食空态不编造数据；结果、定格、日历记录点、档案及缩略图用明确标为“设计预览 · 示例餐食，非用户数据”的隔离 fixture。其标签只存在于外部 review harness，没有写入真实 App。

[主截图脚本](evidence/capture-v11.cjs)、[导航截图脚本](evidence/capture-profile.cjs)、[浏览器检查结果](screenshots/checks.json)、[导航检查结果](screenshots/profile-checks.json)。可渲染 harness 与内存 DB 源码留在 evidence 的 `.txt` 文件中，仅供复现，不是产品入口。两脚本零 pageerror；主脚本另验 360/768 宽相机无横向溢出、日期选择/回今天/未来禁用、弹层实底、结果更多菜单。

| 截图 | 内容 |
| --- | --- |
| [01](screenshots/01-me.png) | 我的，删除显示分区，健康卡“查看”。 |
| [02](screenshots/02-home.png) | 首页真实空态布局，无 Key 提示、无大卡箭头、营养卡静态。 |
| [03](screenshots/03-camera-permission.png) | Web 可渲染相机权限空态。 |
| [04](screenshots/04-camera-recognizing.png) | 框内照片定格识别中。 |
| [05](screenshots/05-no-key.png) | 无 Key 白色底部卡片。 |
| [06](screenshots/06-result.png)、[06 下部](screenshots/06-result-foods-action.png) | 识别结果大图、营养白卡、食物与真实主按钮语义。 |
| [07](screenshots/07-detail.png)、[07 下部](screenshots/07-detail-foods-action.png) | 餐食详情。 |
| [08](screenshots/08-diet-empty.png) | 饮食页实底空态。 |
| [09](screenshots/09-date-picker.png) | 日期选择白色底层。 |
| [10](screenshots/10-health-overview.png) | 52dp 档案概览，删除三入口。 |
| [11](screenshots/11-health-confirmed.png) | 五步确认后回到同一概览。 |
| [12](screenshots/12-camera-thumbnail.png) | 相册缩略图展示分支，隔离示例。 |

已逐张查看截图。设计技能沿用现有 Orea 风格；impeccable 上下文脚本因执行权限未运行，改为直接读取项目设计与 craft-floor。taste 浏览器检查发现原白卡阴影超过其通用阈值，按用户保留 v9 视觉的要求保留，原始与例外检查分别见 evidence 的 inspect JSON。字号、数字 Nunito + 中文系统字体混排和多级无障碍 heading 产生通用警告，未为消除检测器警告改变品牌或页面内容。

未操作 adb、未杀/重启 8081 Metro、未写 android/、未执行任何 Git 写命令；指定的 round-5、WAVE1_021_INTEGRATION_BUILD_REPORT.md 和 integration-021 均未触碰。本次工作保持未提交。
