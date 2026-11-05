# 五个组件站调研 · 能给 Orea 加什么

2026-11-05 · 状态：**提案，未接线到任何页面**

配套视觉预演：[`proposals.html`](./proposals.html)（可点击、可重播动效）；出图：`renders/`。
已落地的可复用组件：`health-ai-app/src/ui/oura/premium/`（6 个文件，未改动任何现有页面）。

---

## 0. 一句话结论

这五家里只有 **HeroUI Pro** 和 **beUI Pro** 提供 React Native 版本，但**没有一个组件能直接搬过来**：它们的默认视觉是深色底、高对比、大圆角配彩色光晕的现代 SaaS 语言，而轻食记是浅色白卡、极淡边框、柔和阴影的 Orea 语言。直接引入会在页面上形成明显的"外来物"。

可借用的是**手法**，不是实现。下面 6 个手法全部能用现有的 `react-native-svg` + `Animated` 复刻，不新增运行时依赖。

---

## 1. 五个站点是什么

| 站点 | 技术栈 | 视觉语言 | 与 Orea 的距离 | 值得借的 |
|---|---|---|---|---|
| **BoardUI** | React 19 + Tailwind 4 + React Aria | 智能体仪表盘，109 组件，深/浅双主题 | 远。信息密度高、组件偏桌面 | 活动圆环、多步进度、径向图 |
| **bencho.dev** | React + Framer Motion | 微交互合集，160+ blocks，追焦/堆叠/形变 | 远。依赖 hover 和鼠标 | toast 堆叠的层级关系 |
| **HeroUI Pro** | React + React Native 双端 | 中性高级感，材质与尺寸系统 | 中。它的 Native 端结构可以直接读 | 趋势胶囊、空状态、图表十字线 |
| **beUI Pro** | React Native + Reanimated + Uniwind | 电商/结账，动作精细（飞行、滚动数字、绘制） | 中。交互思路可借，业务不匹配 | 折线"画出来"、绘制型对勾 |
| **libraries.dev** | React（Beam/Orb 有 RN 版） | 纯视觉特效：液态金属、Gooey、磁吸 | 远。需要持续动画的深色表面 | 几乎没有，见第 4 节 |

HeroUI Pro 的 Native 组件清单里，与本项目相关的只有：`ProgressCircle`、`NumberValue`、`TrendChip`、`EmptyState`、`Timeline`、`StackedMeter`、`SwipeableRow`。其中 `ProgressCircle` 和 `NumberValue` **项目里已经有了**（`ScoreRing`、`NumberText`），不需要再引入。

---

## 2. 六个落地项

### 01 · 三大宏量换成同心三环　`MacroRings.tsx`

| | |
|---|---|
| 来源 | BoardUI 的 Activity Rings / HeroUI 的 RadialChart |
| 现状 | `features/dashboard/MoonlightHome.tsx`：一张热量卡 + 碳水/脂肪/蛋白质三张独立卡，各自一条横向进度条。四块同权重信息平铺，看起来像设置项 |
| 改法 | 一张卡：三条同心弧（直径约 172 / 128 / 84，12dp 圆头），中心是当日热量，下方三列图例各带细条 |
| 改动量 | 组件已完成；接入约 50 行，替换 `s.grid` 里的三张卡 |
| 风险 | **改变首页信息架构**，属于版式变更，需要先确认再动。这也是六项里唯一需要设计签字的 |

业务约束已经写进组件：`value` 或 `target` 为 `null` 时，整组环退化为虚线空环，中心显示「待估算」，绝不画成 0。

### 02 · 识别中改成三步进度　`StepProgress.tsx`

| | |
|---|---|
| 来源 | BoardUI 的 Agent Progress + Composer Loader |
| 现状 | `features/meals/MealResultScreen.tsx`：识别过程只有一个 `ActivityIndicator`，用户不知道卡在哪一步 |
| 改法 | 上传照片 → 识别食材 → 估算营养 三步；完成打勾、当前步旋转细弧、未开始留点；底部 3dp 轨道加一道白色扫光 |
| 改动量 | 组件已完成；接入约 30 行，把 `view.kind` 映射成 `StepState` |
| 风险 | 低。**不能新造状态**——三步必须由现有 `describeMealStatus` 的输出推导，否则会出现"进度条走完了但结果没出来"的假承诺 |

BoardUI 原版是彩虹光带。这里刻意降级为单色（`#417FE8`），因为 VISUAL_SPEC §4 明确写了「不用彩色光晕边框」。

### 03 · 趋势线画出来，并且能按读取值　`TrendSparkline.tsx`

| | |
|---|---|
| 来源 | beUI Pro 的 Order Tracking（路线绘制）+ HeroUI 的 ChartCrosshair |
| 现状 | `features/weight/WeightTrendScreen.tsx` 的 `TrendChart`：静态 `Path` + 末端固定圆点，看不出变化方向，也查不了某一天 |
| 改法 | 入场 `stroke-dashoffset` 900ms 画完；按住横向滑动出现十字线、吸附最近点、气泡显示「周三 68.4 kg」 |
| 改动量 | 组件已完成；接入约 60 行，替换 `TrendChart` |
| 风险 | **手势会与 `ScrollView` 争抢**。组件已用 `PanResponder` 的 `onMoveShouldSetPanResponder`，但真机上仍需确认纵向滚动不被劫持；若冲突，改为「点按选择」而不是「拖动选择」 |

### 04 · 趋势胶囊　`TrendChip.tsx`

| | |
|---|---|
| 来源 | HeroUI Pro 的 TrendChip |
| 现状 | `WeightTrendScreen.tsx` 的 delta 是纯文本 `+1.2 kg`，颜色与正文一致，要读一遍才知道好坏 |
| 改法 | 26dp 高胶囊：箭头 + 数值 + 中性后缀。颜色由 `tone` 传入，不由正负决定 |
| 改动量 | 约 5 行 |
| 风险 | 极低。**但必须注意**：健康语境里「变重」不永远是坏事，增重计划中方向相反。所以组件强制要求调用方给 `tone`，不给就默认灰色 |

### 05 · 空状态给一张线稿　`EmptyState.tsx`

| | |
|---|---|
| 来源 | HeroUI Pro 的 EmptyState |
| 现状 | `MoonlightHome.tsx` 的空态是一张白卡两行灰字，无图形无按钮，视觉重量接近零 |
| 改法 | 132 见方线稿（实线外盘 + 虚线内盘 + 中心蓝色加号）+ 标题 + 说明 + 深色胶囊按钮 |
| 改动量 | 约 15 行 |
| 风险 | 低。线宽统一 1.8，与 `Icon.tsx` 同源。注意**不要**把「读取失败」画成空状态——两者语义不同 |

### 06 · 删除后追加一条可撤销提示　`ToastStack.tsx`

| | |
|---|---|
| 来源 | bencho 的 toast-stack + beUI Bag 的 swipe + Undo |
| 现状 | `RecordsScreen.tsx` 批量删除走二次确认，确认后不可逆 |
| 改法 | **保留二次确认对话框**，确认并执行后再补一条 4.4 秒撤销窗口；旧提示下沉 10 / 20dp 并向内收 13 / 26dp |
| 改动量 | 组件已完成；接入约 80 行（含 App 根部挂载与撤销回调） |
| 风险 | 中。需要全局状态与根部挂载，会动 `App.tsx` |

**这里改过一次方案**：最初想把「确认对话框」换成「直接删除 + 撤销」，但 PRD §4 明确写了「危险操作用对话框（删除一餐、删除全部数据）」。所以改成加法：对话框照旧，撤销只是事后补救。这样不违反需求文档，也不用改 `deleteMeal` 的软删除语义。

---

## 3. 排除项

| 东西 | 来源 | 为什么不进 |
|---|---|---|
| 液态金属 / Gooey / Magnetic | libraries.dev | 前提是有持续动画的深色表面。Orea 是静态白卡，放上去会变成页面里的异物 |
| 彩虹光带 / 极光边框 | BoardUI、libraries.dev | VISUAL_SPEC §4 明确禁止「彩色光晕边框」；且这是 AI 助手类产品的语言，用户只是在记一日三餐 |
| 电商组件本体 | beUI Pro | Product Detail / Bag / Checkout / Order Tracking 的业务含义与饮食记录不同，只借手法 |
| 滑动确认按钮 | HeroUI Pro | 把确认换成「拖到底」在 TalkBack 下几乎无法完成，已有的深色确认按钮更稳 |
| Data Table / KPI / Token 用量 | BoardUI | 桌面仪表盘语义，手机上没有对应场景 |
| ProgressCircle / NumberValue | HeroUI Pro | 已有等价实现（`ScoreRing`、`NumberText`），重复引入只会分裂样式 |

---

## 4. 已写好的组件

目录：`health-ai-app/src/ui/oura/premium/`

| 文件 | 导出 | 依赖 |
|---|---|---|
| `MacroRings.tsx` | `MacroRings`、`RingDatum` | svg、Animated、NumberText |
| `StepProgress.tsx` | `StepProgress`、`ProgressStep`、`StepState` | Animated、Icon |
| `TrendSparkline.tsx` | `TrendSparkline`、`SparkPoint` | svg、Animated、PanResponder |
| `TrendChip.tsx` | `TrendChip`、`TrendTone` | svg |
| `EmptyState.tsx` | `EmptyState` | svg、Pressable |
| `ToastStack.tsx` | `ToastStack`、`ToastItem` | Animated |
| `index.ts` | 统一导出 | — |

验证状态：

- `npx tsc --noEmit` 通过
- `npx eslint src/ui/oura/premium` 通过
- **未接入任何页面**，因此不影响现有 448 个 core 测试与 169 个 UI 测试
- 未在真机运行过。`PanResponder` 手势、`boxShadow` 与 `transformOrigin` 的实际渲染需要真机确认

全部组件都读取 `useMoonlight().reduceMotion`：为真时，环不增长、线不绘制、旋转与扫光停止，只保留最终状态。数字与文案本身不依赖动画。

---

## 5. 建议顺序

**第一批（低风险，先做）**
04 趋势胶囊 → 05 空状态 → 03 折线绘制。三项都不改信息架构，只换表现层。

**第二批（体验提升明显）**
02 识别三步进度。需要先确认 `describeMealStatus` 到 `StepState` 的映射不会产生假进度。

**第三批（需要决策）**
01 同心三环，改首页版式，需要设计确认。
06 撤销提示，动 `App.tsx` 根部，需要确定 toast 的归属与生命周期。

---

## 6. 验收时容易漏的点

- 1× / 1.3× / 2× 字体：`MacroRings` 的中心大字与图例是最容易挤爆的地方（F-02 同类问题）
- `reduceMotion` 开启时不能有残留的无限循环动画
- TalkBack：折线图的 `accessibilityLabel` 要能读出全部数据点；十字线气泡是纯视觉，不进焦点
- 折线手势与页面滚动的关系，必须在真机上向下滑动试一次
- 所有数字都来自真实快照；本提案里的 1,240 / 68.4 只是示例
