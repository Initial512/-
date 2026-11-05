# React Native 落地说明 · 月白玻璃

2026-10-27 · v0.4实施基线。视觉已确认，按本轮授权落地；实际检查与构建结果另记交付报告。所有圆形操作按钮统一磨砂玻璃，不使用深色实心右下角动作。相机通过尺寸与中心位置强调。

## 1. 当前工程与真实可用API

项目安装Expo58.0.19、ReactNative0.88.0。本轮已按Expo匹配方式安装expo-blur~58.0.5、safe-area-context~5.10.1和react-native-svg15.16.0；没有引入expo-glass-effect、Reanimated或额外sheet库。本地SDK映射和官方推荐一致，类型检查与Expo Doctor已通过；实际原生效果待设备验收。

官方SDK58的Android支持要求将待模糊内容包在BlurTargetView内，再传blurTarget ref给BlurView；blurMethod默认none。只写传统BlurView不会在Android自动得到同等背景模糊。优先选择dimezisBlurViewSdk31Plus，避免旧系统较低效的模糊后端；API31以下回退none。同一target可供范围内多个BlurView使用；动态内容应在BlurView前渲染。[Expo SDK58 BlurView](https://docs.expo.dev/versions/v58.0.0/sdk/blur-view/)

不要安装expo-glass-effect来实现Android玻璃：其原生Liquid Glass是iOS26+能力，不支持平台回普通View。设计采用相似材质，不承诺复制Apple的折射/融合。[Expo SDK58 GlassEffect](https://docs.expo.dev/versions/v58.0.0/sdk/glass-effect/)

## 2. 建议组件边界

| 设计组件 | RN表达 | 输入与职责 |
|---|---|---|
| MoonlightScene | View + Image | 静态蓝紫环境光资源，非shader，不包含文字/用户照片 |
| GlassSceneTarget | BlurTargetView | 包住可采样的背景/照片层，避免把玻璃与前景文字放进自己的采样目标 |
| GlassSurface | View + BlurView + tint View | 负责形状、模糊、tint、描边与降级；不访问DB/AI或营养算法 |
| HomeEstimateLens | GlassSurface + Text | total有值显示真实数值与范围；否则待估算；圆形不编码进度 |
| RecentMealStrip | Pressable + Image + Text | 真实照片路径和状态；没有餐食则不创建假记录 |
| CameraAction | Pressable + local icon Image | 80dp视觉圆、32dp图标；唯一高强调度，调用既有onCamera |
| IconAction | Pressable + local icon/原生兼容图标 | ≥48dp、role/label/hint/state、tooltip/focus |
| ResultPhotoScene | Image | 真实本机照片；只显示裁切，上传文件不变；原图可查看 |
| NutritionGlassPanel | 同窗口Animated.View + GlassSurface + ScrollView | 收起/展开位置、详情行；不产生业务确认或营养快照 |
| RecognitionStatus | Text + ActivityIndicator | 由真实状态转成文案/动作，未知不算0 |

图标优先采用一个统一的本地Material轮廓资源集（字体/PNG/WebP或审核后的RN图标包）。当前不假定已装SF Symbols/react-native-svg或Web图标库。所有图标必须是真实资源/原生绘制，不能用Unicode替代。

## 3. 原生层级示意

以下只为说明SDK58 API组合，写在文档中，不是新增App组件：

```tsx
// 概念结构：进入UI开发后再按已安装类型与项目规则实现。
const targetRef = useRef<ComponentRef<typeof View> | null>(null);
const useGlass = visualMode === 'glass' && Platform.OS === 'android'
  && Number(Platform.Version) >= 31;

return (
  <View style={styles.screen}>
    <BlurTargetView ref={targetRef} style={StyleSheet.absoluteFill}>
      <SceneBackground />
      <LocalMealPhoto />
    </BlurTargetView>

    {/* 采样目标在先，玻璃在后；玻璃内文字保持不透明。 */}
    <Animated.View style={[styles.panelShell, panelTranslation]}>
      <View style={styles.clippedPanel}>
        {useGlass ? (
          <BlurView
            pointerEvents="none"
            blurTarget={targetRef}
            blurMethod="dimezisBlurViewSdk31Plus"
            intensity={36}
            blurReductionFactor={4}
            tint={dark ? 'dark' : 'light'}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        <View pointerEvents="none" style={[
          StyleSheet.absoluteFill,
          { backgroundColor: useGlass ? tokens.glassTint : tokens.surfaceFallback }
        ]} />
        <NutritionPanelContent />
      </View>
    </Animated.View>
  </View>
);
```

styles.panelShell负责定位与轻层级，clippedPanel负责borderRadius/overflow:hidden和1dp描边，不能让裁切把外阴影一并切掉。tint和正文层独立，不对整个Animated容器施加持续低opacity来假造透明。实际功能组件由后续UI开发实现；此片段未编译，不能据此宣称SDK集成完成。

## 4. 一张面板的可访问展开

面板收起与展开保持**同一个原生窗口/场景**，使target采样关系稳定。可采用固定展开高度的同窗口Animated.View，以translateY在收起位置与展开位置切换；不缩放文字、不每帧改blur intensity。

- 详情图标/面板标题点击展开，关闭图标收起；拖动可作为增强，不是唯一入口。
- 展开时只锁定底层背景的交互和焦点，Android可用importantForAccessibility控制背景子树，焦点移到面板标题；收起后回详情触发项。不能把整个root隐藏连同面板一起移出读屏树。
- 无可靠手势库时先交付按钮展开+系统Back，不用JS手势硬拦Android预测性返回。未来若加入手势/Reanimated，需按SDK58匹配审核，而非本轮悄悄增加依赖。
- 若使用原生Modal承载其他菜单/对话框，不假定其BlurView能跨窗口采样原页面target；该层优先用半实色/实色材质，或在同一窗口内组织target。避免黑底、失采样或递归采样玻璃。
- 空内容、长食物名、错误原因和2×字体均可滚动；按钮区和内容分层，内容paddingBottom包含固定动作高度+system inset。

## 5. 材质模式与性能限制

下列是本项目预算和降级策略，不是库官方承诺或已测性能：

| 模式 | 条件 | 材质与行为 |
|---|---|---|
| glass | API≥31且目标机实测合格，用户未降低效果 | 一页1个场景target；首页最多2块实时模糊，结果1块；intensity32–40作为初始值，默认reduction4起调 |
| frost | API<31、用户选择少透明、实机卡顿或可读性不稳 | 不创建实时BlurView；月白/深色surfaceFallback，保持细描边与空间层级 |
| contrast | 高文字对比偏好或复杂照片影响阅读 | 不透明底色，主辅文字对比优先，保留相同按钮与信息 |

不要在每个icon/食物行/宏量项上开blur，也不做full-screen live blur、多重嵌套玻璃或动态环境光。照片在视觉层使用合适尺寸的显示资源，避免每帧解码原始大图；不改动既有原图保存/上传处理。内存压力或恢复前台时可重新选择材质档位，但不要每帧在两档之间闪烁。

展开/转场期间不动画强度；保持背景静止并移动面板。若仍有明显重采样/掉帧，手势期间使用frost，落定后再切回glass；降低过度绘制比降低文字透明度更重要。API≥31只是采用该后端的必要门槛，不保证每台手机流畅；预算目标是交互无明显卡顿，最终需目标设备上记录帧时/内存/发热，不能用生成图或浏览器帧率代替。

RN0.88本地AccessibilityInfo.js中，isReduceTransparencyEnabled标注iOS，Android直接返回false。因此Android不能靠该值检测减少透明效果。可将用户在“我的”中选择的视觉偏好与Android高文字对比结果合并作保守降级；后续偏好持久化方案另定，不借此修改本轮数据库。动画偏好独立查询isReduceMotionEnabled。[RN AccessibilityInfo](https://reactnative.dev/docs/accessibilityinfo)

## 6. 数据与用例映射

| 显示 | 现有输入 | 行为 |
|---|---|---|
| 首页今日估算 | DashboardData.total | null→待估算；有值才格式化kcal/low/high；无记录由原domain返回真实零，UI不改变语义 |
| 部分估算 | incompleteCount、total | 有有效值且存在不完整项时常显“部分估算”；数量来自输入，不写示例数 |
| 目标 | target + 既有PlanningState | 区分未设置/草稿未确认/旧计划仍有效；不填默认营养目标 |
| 最近餐/详情 | meals、photoPath、names、status、nutrition | 名称/照片真实存在才显示；completed不等于nutrition存在 |
| 拍照/相册 | 既有入口和保存用例 | 成功后才能显示已保存；不更改提交与落盘链路 |
| 重新识别 | 既有允许重排的动作 | 暂停/失败原因与费用策略原样保留；不可用时到诊断，不私建fetch |
| 勾 | 导航退出动作 | 只完成查看，不写摄入确认/快照/目标 |

主稿中食物照片是参考摄影，不代表实际从手机获取的数据。本轮未读用户数据库。部分估算规格屏的括号只是字段说明，运行组件不得直接显示任何占位词；真实值取不到就显示待估算，不用旧合成夹具补齐。范围、部分估算与失败原因不能只藏到展开面板里。

## 7. 开发后的验收顺序

1. 先以frost完成布局、语义、状态映射和原有拍照/返回入口，验证没有业务副作用。
2. 再加SDK58局部blur，在API31+设备验证target/渲染顺序/照片加载后更新，在旧系统验证none路径。
3. 用真实授权测试餐图检查光线复杂、深色/浅色照片、非圆形餐食、竖图/横图；文字不足对比则升tint/切contrast，不改图片食物内容。
4. 验证48dp命中、首用图标理解、tooltip、TalkBack焦点/中文标签、2×字体、safe-area、系统Back、展开/收起、相机返回/取消/保存失败。
5. 验证无快照、部分估算、等待、processing、retry_wait、failed_final、未确认目标及数据更新。本次已执行完整121项自动化、类型/代码/密钥检查、Android导出和Expo Doctor，并提交EAS云构建；这些不替代真机交互验证。最终构建结果见 `../../reports/stage-and-ui-changes.md`。

## 一手资料与本地证据

- [Expo SDK58 BlurView](https://docs.expo.dev/versions/v58.0.0/sdk/blur-view/)：Android目标采样与方法、渲染顺序、性能与旧系统回退。
- [Expo SDK58 GlassEffect](https://docs.expo.dev/versions/v58.0.0/sdk/glass-effect/)：平台限制，不能当Android Liquid Glass。
- [React Native AccessibilityInfo](https://reactnative.dev/docs/accessibilityinfo)：动画、透明度和高文字对比能力。在线0.88版本URL不可访问，在线当前文档只作补充；关键Android透明度判断同时以本地已安装RN0.88源码核对。
- 本地package.json、expo/bundledNativeModules.json、react-native/Libraries/Components/AccessibilityInfo/AccessibilityInfo.js、domain/dashboard/dashboard.ts及HomeDashboard.tsx只读检查，未修改。

## v0.4正式实施

基础依赖采用Expo SDK58匹配版本：expo-blur、react-native-safe-area-context、react-native-svg。SVG只绘制24dp统一轮廓图标，不引入Web DOM。所有GlassIconButton均用玻璃底，默认不额外开启逐按钮实时模糊；主要面板及首页透镜/餐条在共享target上局部采样。低性能可在概况/设置弹层切换本会话“减少透明效果”，不写数据库。页面动画只用原生Animated。已有App.tsx保存/识别/重排/删除和refresh路径继续复用；不会扩展营养引擎。

### 实际文件

- `src/ui/moonlight/theme.tsx`：浅深配色、减少动画、高文字对比与会话透明度降级。
- `Glass.tsx`：共享背景采样、局部BlurView、半透明玻璃按钮；照片上的系统栏稳定底色。
- `Icon.tsx`、`Sheet.tsx`：统一原生SVG图标、中文语义、56/80dp按钮、原生Modal中的frost面板与焦点恢复。
- `MoonlightHome.tsx`：真实DashboardData首页、今日概况/当日记录/我的弹层；没有已确认目标显示未设置。
- `MealResultScreen.tsx`：真实照片、待估算/有效快照、识别/失败状态、营养展开、重试与完整照片；普通完成仅返回。
- `PhotoDraftSheet.tsx`：原生照片预览，调用原有保存并识别流程。
- `presentation.ts`：显示与恢复入口文案；不持久化、不聚合、不生成营养值。

历史完整查询未扩展：首页记录弹层展示当日全部DashboardMeal，更早记录继续保留原诊断入口。相册在“我的”和照片预览中可用。健康建档仍复用原页面，不在本次重做。业务保护目录与HEAD逐文件相同。

背景为单独生成的不含文字/餐食/月白环境光资源，不将概念稿截图当App背景。真实照片不经Imagegen处理。进入UI开发后没有增加生成照片或其他AI服务。
