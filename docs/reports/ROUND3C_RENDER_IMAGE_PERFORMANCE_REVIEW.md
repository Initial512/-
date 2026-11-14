# 第 3C 批：React 渲染、动画与图像内存专项验证

## 1. 结论、Git 与版本

最终结论：**DEFER（整体性能改造暂缓）**。保留当前稳定实现；将自动滚动阅读策略、动态减少动画和隐藏页面动画列为独立小范围评审候选。尚无 Android 帧率/堆/GPU 证据支持 P0、OOM 或实际泄漏结论，不进行全局 memo 化、图片虚拟化或批量重压缩。

- 日期：2026-11-14。
- 仓库：`/Users/initial512/Desktop/AI健康APP`；应用目录：`health-ai-app`。
- 开始与结束 HEAD：`95cf99d7b75d2e77ffa8e83d091681e63d7dba5b`。
- 实际 package.json：0.3.27 / androidVersionCode 43，未升级版本。
- 首先执行 git status --short、git rev-parse HEAD、git diff --check，格式检查退出 0。
- 开始已有 18 个 tracked 修改、17 个 untracked 文件；第 1A～3B 的代码、测试、报告与原审计材料全部保留。
- 对所有跟踪文件和开始时 untracked 文件建立 SHA-256 快照：**855/855 保持不变**。本轮仅新增本报告与合成测量 JSON；工具放在 `/private/tmp/round3c-render`，没有写入生产组件或原测试目录。

复核五份原始审计：docs/reports 下的 FULL_CODEBASE_AUDIT_0_3_27.md、PERFORMANCE_AUDIT_2026-11-14.md、PERFORMANCE_REVIEW_0_3_27.md、性能瓶颈实测分析-2026-11-14.md，以及根目录 性能瓶颈分析与优化建议_v1.0.md。当前源码与测试优先于旧行号和旧定级。

证据术语：**STATIC** 是当前源码事实，**CALCULATED** 是明确假设下的算术，**MEASURED** 是本轮特定环境执行结果，**UNVERIFIED** 是缺少对应运行时证据。测试 renderer 的提交不是 Android 原生视图提交或实际屏幕帧。

## 2. 验证方法与边界

使用项目 React 19.3.0、test-renderer 1.3.1、React Native Testing Library 和 Jest Expo preset，调用真实组件/Hook。临时 Jest 配置扩展测试根目录，生产源码保持原样。

- NumberText：替换 Animated.timing 的驱动端，显式注入 36/72 个 Animated.Value 样本，真实 listener 和 setState/React 调度仍执行；Profiler 记录 commit。样本数为可控输入，**不是量到设备实际为 60/120Hz**；未等待真实 600ms。
- 打字机：真实 useEffect/setTimeout，以 Jest 虚拟时钟每次推进 30ms，并对 30ms 定时器单独追踪，排除框架/其他动画的定时器。
- 滚动：保留实际 ScrollView 子树和生产 onContentSizeChange，imperative ref 提供可计数替身。renderer 不会自然发出原生布局事件；三次人工尺寸事件只验证调用关系，不冒充原生滚动采样。
- 根组件：真实 App、路由、会话、队列 Hook、仓储和临时 SQLite；通过测试期 Hook/组件包装计数，未改变生产组件结构。使用一次合成餐食和 fakeFetch，reduceMotion 固定为 true，避免将动画帧混入根状态测量。
- 图片：真实 MealResultScreen 和第 2A 的缩略图逻辑，计数测试输出中的 Image 节点；不执行原生解码。
- 资源：只读解析项目 WebP 头、字节数和既有 APK ZIP；不读取用户照片，不重新编码任何资源。

仅一组受控场景执行用于行为计数，不将单次测试时间或 development renderer 的 actualDuration 当发布版性能基准。Android JS/UI thread、Fresco 缓存、GPU、Hermes 模块求值和真实布局事件仍需设备采样。

## 3. 各页面渲染链

```text
App → MoonlightProvider → AppContent
  ├─ navigation / snapshot / records / detail / queue / photo / recipe-session Hooks
  ├─ AppRouter → 当前页面
  │    ├─ home → MoonlightHome → 5 个 NumberText + 原生驱动 MealBar 等
  │    ├─ recipes / recipe → 同一个 RecipeStack
  │    │    ├─ RecipesScreen（FlatList）+ RecipeAssistantDock
  │    │    │    └─ 每条 StreamedReply 自己的 count / timer
  │    │    └─ 可选的 RecipeDetailScreen 覆盖层（列表继续挂载）
  │    ├─ meal → MealRoute → MealResultScreen / PhotoPager / Modal
  │    └─ health → HealthProfileScreen
  └─ RootTabs / HomeCalendar / AlbumBackfill / CameraOverlay
```

STATIC：AppContent 的 Hook 状态变化可以重跑 AppContent 并传递新 props；局部 NumberText/StreamedReply 的状态不会自动向上重跑父组件。创建一个 JSX 元素也不等于该组件一定被渲染：AppRouter 会构造 homeScreen 元素，但食谱路由最终返回 RecipeStack，实测助手开关时 Home render 为 0。

useLocalSnapshot 已用 dashboard/planning JSON 签名跳过不变数据；createLocalReader 串行合并刷新。不能因 data/home/nav 对象引用更新或 React.memo 较少就认定每次心跳重绘所有原生视图。

源码位置相对应用目录：`App.tsx:55–147`、`AppRouter.tsx:50–115`、`useLocalSnapshot.ts:32–52`、`useJobQueue.ts:33–111`、`useRecipeSession.ts:26–83`、`RecipeStack.tsx:19–44`。

## 4. NumberText：更新、提交与清理

STATIC（`src/ui/qingshi/Texture.tsx:7–30`）：

- `Animated.Value.addListener` 每次回调执行 setDisplay(current)，duration=600、Easing.out(cubic)、useNativeDriver=false。
- animation.start 的 finished 回调再设置终值。
- effect 依赖 value/reduceMotion；相同值的普通父渲染不会重新启动动画。
- value=null 显示“—”；reduceMotion=true 直接使用 value。减少动画切换会运行旧 effect 的 stop/removeListener 清理。
- effect 清理先 stop、再 removeListener，保存当前值供后续动画接续；卸载同样清理。
- 组件没有 AppState 后台暂停逻辑。实际后台 JS/Animated 调度由平台环境影响，不能说进入后台已经主动移除 listener；设备行为 UNVERIFIED。
- MoonlightProvider 初始 reduceMotion=true，随后异步读取系统设置并监听设置变化。动画是否启动还取决于数据到达与设置读取顺序，不保证每次冷启动五个数字都播放。

首页实际最多 **5 个 NumberText**（`MoonlightHome.tsx:65、80、94`）：剩余热量、总热量、碳水、脂肪、蛋白质。有未知/加载占位时部分不动画或不挂载；不是无条件同时 5 个。

MEASURED（受控样本）：

| 场景 | 实际 listener 回调 | 测试 Profiler commit 增量 | 父组件 render 增量 |
| --- | ---: | ---: | ---: |
| 单个实例，注入 36 个样本并完成 | 36 | 37 | 0（父组件仅初次 render） |
| 单个实例，注入 72 个样本并完成 | 72 | 73 | 0（父组件仅初次 render） |
| 首页 5 个实例，同一 act 批次注入 36 组样本 | 180 | 37 | 未单独计主页函数，单实例父级隔离已验证 |

终值 callback 在本测试调度中产生额外 commit，所以 36/72 个样本得到 37/73 次 commit；不能把每个 listener 与原生更新做一对一对应。5 个实例的 180 次 listener 被同一批调度合并为 37 次 commit，也不能简单相加为 180 次整页提交。

相同 value 重渲染没有增加 timing 创建次数；卸载实测 stop/removeListener，卸载后继续改变原 Value 不再触发原 listener。减少动画和未知值均没有启动 timing；中途开启减少动画停止旧 listener 并显示终值。局部数值更新测试中父组件没有重跑。以上证明更新与清理机制，不证明掉帧或帧预算超限。

## 5. AI 打字机与自动滚动

STATIC（`RecipeAssistantDock.tsx:25–36、121–147`）：每个 StreamedReply 有独立 count；每 30ms 增加 **2 个 UTF-16 代码单元**，不是 2 个完整自然语言字形。达到全文后才显示推荐卡。网络接口先返回完整答案，打字机只是本地展示，不是模型流式传输。

回复解析器 `recommendation.ts:11、47、70` 截取 300 个代码单元，超过时再追加省略号，因此最大展示长度可能是 **301**。本轮测 20/120/301，不将无限长模型输出作为真实正常 UI 场景。

| 展示长度 | 定时器 tick | 虚拟展示时间 ms | StreamedReply 所在子树 commit 增量 |
| ---: | ---: | ---: | ---: |
| 20 | 10 | 300 | 10 |
| 120 | 60 | 1800 | 60 |
| 301 | 151 | 4530 | 151 |

时间为虚拟时钟，未真实等待 4.53 秒；真实设备负载、后台和事件循环延迟可能延长展示。推荐卡出现的本地延迟也不等于 DeepSeek 响应延迟。

### 滚动：不能按 tick 数推断

生产代码在 onContentSizeChange 无条件调用 scrollToEnd({animated:false})，没有“用户当前是否贴底”的判断。短文本同一行增长不一定改变内容高度，字体换行、图片/推荐卡和键盘布局也可能触发尺寸事件。

MEASURED：每种回复在测试 renderer 中自然布局事件/自然 scroll 调用均为 0，因为它没有原生布局引擎；每种回复人工注入 3 个尺寸事件，实际生产回调发出 3 次 imperative scrollToEnd 请求，参数均 animated=false。人工滚到历史位置后再给 1 次尺寸变化，仍发出 1 次 scrollToEnd。

这确认了**不区分阅读位置的调用策略**。UNVERIFIED：真机每条回复发生多少次尺寸变化、实际滚动是否完成、是否抢走历史阅读位置以及布局耗时。不能把 151 个 tick 报成 151 次真实滚动，更不能报成“33fps 掉帧”。

### 清理与页面生命周期

- MEASURED：关闭会话后消息清空，原 30ms 定时器清除，再推进 6 秒没有旧打字 timer 回调；真实卸载同样清理。
- MEASURED：重新打开不恢复已清空消息；真正卸载后重挂有历史的 Dock，seen 使旧回复全文显示、不重播，不再建立 30ms timer。
- MEASURED：初始减少动画设置为 true 时新回复直接全文显示，无打字 timer。
- **MEASURED 边界 1**：回复已经开始后开启减少动画，已显示 2 个代码单元，下一 tick 仍变为 4，timer 继续。reduceMotion 只参与初始 count，没有进入 effect 依赖/运行条件。不能把“初始减少动画可用”泛化成动态切换也会立即停止。
- **MEASURED 边界 2**：实际 RecipeStack 打开食谱详情后仍保留列表/Dock；隐藏的回复在下一 tick 仍从 2 变成 4。导航到食谱详情不是卸载，动画可以在覆盖层下继续；离开整个食谱树才会卸载对应组件。后台没有单独暂停打字的逻辑。
- MEASURED：连续多轮能完成，后续失败通知本身不新建打字 timer。若前两条回复尚未展示完即可发下一问，两条 reply 可以同时持有两个 timer；后续网络失败不会取消前面两个，下一 30ms 有两次回调。它们分别对应已完成的旧答案，不是重复网络请求或泄漏。
- 单条回复的 5 个 tick 中，持有 useRecipeSession 的父组件 render 增量为 0。新消息/发送状态会更新根部会话状态，逐字 count 则局部更新。

### 展示方案比较（仅建议）

| 方案 | 预计更新量/收益 | 体验及风险 | 本轮判断 |
| --- | --- | --- | --- |
| 保留当前 2/30ms | 最大 301 时 151 tick，已测；原体验不变 | 推荐卡最多约 4.53 秒本地延迟；动态减少动画/阅读滚动边界仍在 | KEEP，待真机采样 |
| 4/50ms | CALCULATED：301 时 76 tick、约 3.8 秒；不等于 CPU 降低约一半 | 速度由约 66.7 变为 80 单元/秒，文字更快且步长明显 | DEFER，先定产品速度 |
| 6/90ms 按块 | CALCULATED：51 tick、约 4.59 秒；减少调度次数，接近原展示总时间 | 节奏可能更阶梯；分词/字形和可访问性需验证 | DEFER |
| 按句/直接全文 | 全文可无逐字 timer；更早出现推荐卡，未测绝对 CPU/帧收益 | 改变等待反馈与阅读节奏；不能缩短真实网络时间 | DEFER，产品选择 |

可以先独立验证“用户读历史时保持位置”和“动态减少动画立即全文”，不需顺带重写 AI 请求、全局状态或整个动画库。

## 6. AppContent 根渲染计数

MEASURED：一次受控 App 流程，真实 Hook/仓储、临时 SQLite、单个 fake 请求；动画设为减少模式。初始首页行是启动累计，其余是每次动作的增量；完整表亦保存在 JSON。

| 动作 | AppContent 函数执行 | AppRouter 执行 | Home 执行 | 整个 App 子树 Profiler commit |
| --- | ---: | ---: | ---: | ---: |
| initialHomeReady | 4 | 3 | 3 | 4 |
| unchangedLightHomeRefresh | 1 | 0 | 0 | 1 |
| unchangedLightHomeRefreshAgain | 0 | 0 | 0 | 0 |
| unchangedFullHomeRefresh | 1 | 1 | 1 | 1 |
| recognitionStart | 1 | 1 | 1 | 1 |
| processingSnapshotRefresh | 1 | 1 | 1 | 1 |
| recognitionSuccessAndRefresh | 1 | 1 | 1 | 1 |
| navigateRecipes | 1 | 1 | 0 | 2 |
| assistantOpen | 1 | 1 | 0 | 2 |
| assistantClose | 1 | 1 | 0 | 2 |
| navigateHome | 2 | 2 | 2 | 3 |
| navigateHealth | 1 | 1 | 0 | 3 |
| healthSaveAndExitCallbacks | 2 | 2 | 2 | 3 |

解释与边界：

- initialHomeReady 包含启动骨架、deps/ready 和快照发布，不是单次首页组件渲染耗时。
- recognitionStart 为调用真实 useJobQueue.runQueue，fakeFetch Deferred 期间记录 running/operations；processingSnapshotRefresh 是主动读一次 processing 状态。当前识别没有逐 token/上传百分比状态流，不能臆造高频“进度帧”。
- recognitionSuccessAndRefresh 包含真实结果落库和 Hook 刷新；只有 1 次 fakeFetch，没有真实请求。
- healthSaveAndExitCallbacks 调用真实页面的 planning.save 与 onExit，用例写入及刷新/返回链真实执行；未逐项填写完整表单，该 UI 合约由已有健康测试回归。
- unchangedLightHomeRefresh 首次出现一次 AppContent 函数执行但 Router/Home 均未执行；稳定后再刷新均为 0。React 可以调用函数后 bail out，不能把函数执行计成所有后代重新 render。
- unchangedFullHomeRefresh 仍有一次 root/router/home；完整元数据读会产生新引用。源码已有 dashboard/planning 去重，结果变化与完全刷新需分别测。
- navigateHome 可能叠加 home effect 刷新；健康页面加载、食谱布局等有子树内部提交，因此整个子树 commit 可以大于 AppContent 执行次数。
- 辅助面板开/关会更新根部 useRecipeSession，确实重跑根和 Router；Home 不在该路由，测得 Home=0。

以上是一次受控开发测试 renderer 的计数，React 调度、异步次序、StrictMode 和真机环境可能改变次数。没有测原生视图 diff 数、UIManager 命令量、Android JS 阻塞、GPU 帧耗时或掉帧。缺少 React.memo 不构成全局优化依据；如果后续真机确认某个昂贵子树，才考虑稳定对应 props 和局部边界。

## 7. 餐食图片：第 2A 修复保持生效

STATIC：MealRoute.tsx:102 使用已有 thumbRelativePath + files.toUri 生成 thumbnailUri；MealResultScreen.tsx:300–302 的 64dp 区域复用 MealThumbnail。它先缩略图，onError 回退主图，再失败显示“不可用”，不再把单独缩略图错误写入主图 broken 状态。

主图和 Modal 继续使用原 uri，不降大图质量；历史 .jpg 缺缩略图能回退，其他扩展名由已有 helper 返回原路径，sources 去重避免反复尝试同一路径。单图没有多图缩略条。第 2A 问题已修复，不能继续列为未修复缺陷。

MEASURED（Image 节点，不是 bitmap）：

| 照片数 | 大图关闭时主图节点 | 缩略图节点 | 大图打开时主图节点 | 移除详情子树后 |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 1 | 0 | 2 | 0 |
| 5 | 5 | 5 | 6 | 0 |

五图时用 onError 验证第一张缩略图回退为对应主图；大图关闭后回到原节点数。主图 PhotoPager 使用 map + ScrollView，确实同时挂载所有主图节点，未虚拟化。Modal 新增节点仍指向已存在的同一 URI，不能推断一定新增一份独立 bitmap。

### Android 解码路径的实际源码

当前安装 RN 0.88.1：`ImageProps.js:112–135` 说明默认 resizeMethod=auto；`ReactImageView.kt:108、399、458–468、569–579` 中 AUTO 对 local file/content URI 返回 shouldResize=true，并传 ResizeOptions 给 Fresco 请求。主图没有显式 resizeMethod 不等于“必定原尺寸完整解码”。

STATIC 只能确认请求配置；实际降采样比例、解码尺寸、缓存命中、同 URI 是否共享、encoded/decoded/GPU 副本仍是 UNVERIFIED。resizeMode=cover/contain 主要描述展示方式，也不能单凭它认定某个解码分辨率。

### 理论内存（CALCULATED）

照片持久化配置主图长边上限 2048、缩略图 320（photoStore.ts:33/36），不是本轮量到的用户照片典型尺寸。按同宽高比、单份 RGBA8888 的 width×height×4 估算：

| 假设 | 单张主图 | 五份主图 | 五份缩略图 | 五主图+五缩略图算术值 |
| --- | ---: | ---: | ---: | ---: |
| 4:3，2048×1536 / 320×240 | 12 MiB | 60 MiB | 1.465 MiB | 61.465 MiB |
| 方图，2048² / 320² | 16 MiB | 80 MiB | 1.953 MiB | 81.953 MiB |

若 Modal 额外独立解码一份，4:3 可再加 12MiB；若共享则不应加。这些不是实际峰值，也不是硬上限（GPU/临时缓冲可能额外占用），更不是已测得节省百分比。实际尺寸调整可能显著降低像素分配。

### 退出后引用

测试确认详情子树移除后 Image 节点为 0；useMealDetail.ts:17–39 仍保留最近一餐 detail 状态及相对路径/结果字符串，离开详情不主动 setDetail(null)。这是有界的最近记录引用，不是已经证明的像素缓存泄漏；该 Hook 不存 bitmap。usePhotoCapture 保存/关闭流程会清理 pending/cameraPhoto，clearResult 只清 resultMealId。

不能从 JS URI 字符串或节点卸载推断原生 bitmap/GPU 已立即释放；缓存可能按自身策略驻留。真实 native heap/graphics/Java heap 连续进出页面后是否回落、是否持续增长均 UNVERIFIED，没有 OOM 或泄漏证据。

## 8. 食谱封面与静态资源

MEASURED：只读检查全部本地 WebP 头和字节，并以 SHA-256 在已有 0.3.27/vc43 APK 中匹配每张内容（APK 文件名已资源重命名，不能只搜索 recipes 字样）。

- 321/321 封面均为 **720×720**。
- 源文件总计 **24,479,644 bytes = 23.346 MiB**；中位数 77,774 bytes，范围 37,220–105,942 bytes。
- 321/321 在旧 APK 唯一匹配，总 ZIP 载荷 24,479,644 bytes，均为 STORE，压缩条目大小等于文件大小；WebP 自身已经编码压缩。
- 旧 APK 总大小 60,649,638 bytes，封面载荷约占 **40.36%**。这是资源载荷占比，不是移除后 APK 减少量的精确承诺，也不是安装后内存比例。
- APK SHA-256：`de851ee447c87c7f59dfd236e15e40c5fd05f3c357acc44dda542210ee92b261`。旧 APK 构建元数据与当前工作区不同，未重建；只对稳定资源内容匹配，不冒充新包验收。
- 当前本地 assets 目录合计 25,756,873 bytes（不含 node_modules 字体等所有构建输入）；recipeData.generated.ts 源文件 598,299 bytes，不能直接当 Hermes 运行时堆或 APK 字节增量。

CALCULATED：一张 720² 单份 RGBA 为 2,073,600 bytes（1.978MiB）；如果全部 321 张同时以原尺寸单份 RGBA 驻留，算术为 665,625,600 bytes（634.790MiB）。**这是反事实示例，不是实际运行时分配或峰值。**

STATIC 加载边界：recipeCovers.generated.ts 是静态 require 映射，不等于把每个图都解码。RecipesScreen.tsx:193–210 使用 FlatList、windowSize=5、resizeMethod=resize 和显示尺寸；测试 renderer 的布局不等于真机 viewport，不能拿测试中节点数量推算真实窗口缓存。打开食谱详情时列表保留挂载，详情额外使用对应封面（同资源可能共享缓存）。详情显示边长为 min(width×0.7,320)dp，720px 是否足够/过大还取决于密度与视觉要求。

第 3B 已核对 inlineRequires=true；本轮没有构建 Bundle，也没有 Hermes 模块求值 trace。静态资源全量入包是事实，首次求值时刻/启动解码量是另一问题，继续标 UNVERIFIED。未建议把 321 道离线食谱改成 RAG/云端或重压全部封面。

## 9. 历史报告判断的纠正

| 旧说法 | 本轮证据与修正 |
| --- | --- |
| 首页只有 4 个 NumberText | 当前完整数据最多 5 个；另一原报告已指出 5 个，应统一 |
| 5 个动画的 setState 总数等于整页 commit/掉帧数 | 受控 180 callbacks 是 37 次子树 commit；局部更新不重跑父级；原生变更未测 |
| AI 打字每帧都 scrollToEnd，33 次/秒即 33fps 掉帧 | 33.3 是定时器目标频率；滚动依赖真实内容尺寸事件，实际数量和帧耗时未测 |
| 切换到食谱详情会卸载助手并清理 | 当前 RecipeStack 保留列表，已测隐藏回复继续；真正卸载才清理 |
| 减少动画全程都支持 | NumberText 会响应切换；StreamedReply 初始支持，但中途开启仍继续 |
| AppContent 每次更新都重绘全页/所有原生视图 | 路由/快照有更新范围与签名去重，轻量稳定刷新为 0；render/commit/native update 要区分 |
| 64dp 缩略图仍直接用 2048 主图 | 已由 2A 修复；当前回退路径使用主图是兼容策略，不是缺陷残留 |
| 五个主图节点必然解码约 63MB 并导致 OOM | 节点数已测，实际解码未知；当前 Android AUTO 本地源有 resize 请求，理论 RGB(A)不能当实测峰值 |
| 24MB 封面全入包就是24MB/全部RGBA运行时内存 | 24.48MB 字节载荷已核实；解码与缓存按需，FlatList windowSize=5 已存在 |
| V8 模块求值乘3–6即可得 Android 阻塞时间 | 不采用固定倍率；Hermes 时机和耗时仍需独立测量 |

## 10. 候选优先级、收益与风险

| 候选/判断 | 触发及证据 | 收益和不确定性 | 成本/回归风险 | 何时实施 |
| --- | --- | --- | --- | --- |
| 自动滚动的阅读位置策略：OPTIMIZE 评审候选 | 每次尺寸变化都请求到底；模拟手动阅读后仍请求，STATIC+MEASURED | 可避免不必要滚动/阅读跳转；实际调用和耗时需设备测，不保证帧收益 | 小中；底部阈值、键盘/换行、读屏、历史恢复要保持 | 先确认产品阅读规则与真机复现，再独立修复 |
| 打字中动态减少动画：OPTIMIZE 评审候选 | 切换设置后仍 tick，已复现 | 对该状态可免剩余 timer/延迟；是动态可访问性边界，不是 P0 性能证据 | 小；动态展开全文、推荐卡和文本变化需回归 | 可单列需求评审，不搭便车改 AI |
| 隐藏页/后台暂停打字：DEFER | 食谱详情覆盖下继续，后台行为仅源码无暂停 | 隐藏时减少 tick；实际 CPU/能耗未知；暂停可能使返回后推荐卡更晚 | 中；保留会话/导航/暂停恢复/中途设置语义 | 先采隐藏时长与消耗，再定暂停还是全文 |
| NumberText 降频/格式去重：DEFER | listener 确实逐样本 setState，局部提交；未测掉帧 | 格式化后重复值可不更新，或降低回调；实际节省依赖目标值、easing、显示精度，不能宣称固定比例 | 中；可能恢复旧阶梯感、破坏连续变化/分组格式/减少动画 | Android trace 证明它占帧预算再做小范围对照 |
| 打字按块/全文：DEFER | 最长151 tick和推荐卡本地延迟已测 | 预计减少 timer/等待，网络不会更快；方案5有算术，CPU收益未测 | 中；节奏、推荐卡可达性、旧会话回放变化 | 产品选定体验并采样后实施 |
| AppContent 全局 memo/Provider 重构：KEEP现状 | 状态会使root重跑，但局部动画不向上传播，已有轻量去重 | 没有证明哪个全局边界足够昂贵；绝对收益未知 | 高；引用稳定/陈旧回调、路由/队列/档案行为风险 | 不按 memo 数量立项，先定位具体慢子树 |
| 五图分页/图片库替换：DEFER | 五个主图节点同时挂载属实，实际缓存内存未知 | 懒挂载可能减少源请求/像素驻留，也可能只影响少量共享缓存；无实测收益 | 高；首末索引、滑动吸附、完整查看、缺图降级、五张上限均需保留 | 有 native 内存峰值/持续增长证据后，先考虑小范围挂载策略 |
| 封面资源优化：DEFER到离线视觉对照 | 约23.35MiB、占旧APK40.36%载荷已测 | 有包体优化空间；改分辨率/质量后的编码字节收益未知，不能按像素比例估包体 | 中；321映射/透明边缘/高密度详情质量，离线浏览稳定性 | 先对少量代表样本评估质量、尺寸和字节，不自动全量重压或云化 |

整体不把任何一项定为已证实 P0。第 3A SEC-01 与第 3B 快照 SQL 计划候选仍按各自报告保留，未在本轮修复或降低优先级。

## 11. Android 独立测量方案

本轮没有连接真机采样、构建或安装 APK。后续独立授权后使用合成照片/测试数据、已有适配构建：

1. 固定设备/系统/刷新率、冷暖缓存和 release 环境；至少低/中端分别采30次交互，以 Perfetto/Choreographer/JankStats 或 Android Profiler 区分 JS、UI、RenderThread 与 missed frame。
2. 用测试构建 React Profiler 记录 NumberText/StreamedReply/AppContent 的 render/commit/actualDuration；同步记录 Animated listener、30ms timer、真实 onContentSizeChange/scrollToEnd，区分本地绘制延迟和网络等待。
3. 覆盖 5 数字变/不变、快速连续新值、初始/动态减少动画、页面离开/返回、后台/恢复；测 listener/timer 存活数量及可见更新，不能只看 React render 数。
4. 20/120/301 回复、多轮并行动画、网络失败、阅读历史、键盘、内容换行、食谱详情覆盖/退出；记录真正自动滚动次数和位置变化。
5. 单图/五图、主图/Modal、正常和缺失/损坏缩略图、旧格式；采 Java/native heap、graphics、实际解码尺寸、缓存命中、纹理和 RSS。重复进入退出30轮，区分缓存平台期和持续增长；同URI共享与GC回收单独核对。
6. 封面首开/滚动/详情采真实 Image 节点与缓存；将包体ZIP载荷、安装占用、JS模块求值、像素内存四项分开，不把地图require当解码记录。
7. 所有对照保持现有视觉/交互、五图顺序、索引、读屏、健康/食谱/队列契约；测不出收益就保留现状，不为理论百分比牺牲稳定性。

## 12. 回归与完整性

| 实际执行 | 真实结果 |
| --- | --- |
| 临时 React 专项 | 14/14 tests，4/4 suites，退出0 |
| 相关 Jest：premium-ui / recipes / meal-result-slot / meal-completion-app | 122/122 tests，4/4 suites，退出0 |
| 现有全量 Node：npm test | 734 total，732 pass，0 fail，2 skip，退出0 |
| 现有全量 Jest：npm run test:ui | 355/355 tests，35/35 suites，退出0 |
| 资源检查 | 321 WebP尺寸解析、321 APK内容唯一匹配，退出0 |
| git diff --check | 开始、过程中、交付前通过，退出0 |
| 初始文件SHA-256 | 855/855相同 |

Node两个skip为既有 P2-1 budget fixture、FIX2 replay fixture。本轮没有新增跳过、修改原断言或改变生产代码；前几批健康适用性、酒类过滤、食谱一致性、图片URI、权限配置回归继续通过。

临时工具开发过程也有失败：外部Jest根目录初始moduleDirectories优先级误选jest-util旧版本；随后改用modulePaths回退。ScrollView替身初始展开RN懒加载导出导致原生模块缺失，改为保留描述符；测试实际RecipeStack时补全session接口和ScrollView.Context。曾误从仓库根目录启动Jest，应用目录重跑成功。对定时器最初混计框架动画/调度器，之后只追踪本目标30ms timer；未把这些工具问题当产品缺陷，也未通过改变生产行为掩盖失败。

生产代码未改，本轮未重复运行TypeScript/ESLint/架构/密钥扫描/生产Bundle检查；不声称这些检查本轮执行。没有读取用户照片/数据库，没有使用真实Key或DeepSeek请求，没有构建安装APK、升级版本、reset/clean/stash或提交推送。

## 13. 交付与保留事项

测量附件：[ROUND3C_RENDER_IMAGE_MEASUREMENTS.json](ROUND3C_RENDER_IMAGE_MEASUREMENTS.json)，包含受控计数、节点、321张尺寸与APK匹配条目。全部为代码/静态资源及合成输入，未包含真实用户图片或凭据。

临时复现命令（应用目录）：

```sh
node node_modules/jest/bin/jest.js --config /private/tmp/round3c-render/jest.config.cjs --runInBand
python3 /private/tmp/round3c-render/resources.py
```

工具位于独立临时目录，不保证跨会话长期保留；主要计数/证据已写入附件和本报告。测量JSON SHA-256：`00655211d8c6d4ab3d4354913fd2909fa30a769040bd48f158674e904c593619`。

SEC-01保留为Key验证/删除API并发语义事项；第3B的结果快照SQL选择和维护事务仍是独立候选。本轮不修改它们，也不因本轮测试通过改变第1C/2B/3A/3B既有未验证状态。

**最终 DEFER：先补Android帧、真实滚动及图像内存证据，再决定性能修改；当前动画、根结构和图片方案保持。** 对已复现的阅读/动态减少动画边界可另行做小范围评审，不能捆绑成全局性能重构。本轮完成后停止。
