# Orea 第八版：体重趋势开发预览

2026-11-02，基于 `ui/orea-redesign` / `d4dab61`。本轮只实现体重趋势开发预览，对照指定参考 `/Users/initial512/.codex-bot-runs/orea-refs/orea-5.jpg`，沿用 v7 的背景、卡片、数字字体与操作反馈；未重新抽取风格，也未修改设计系统文件。

## 清单逐条结果

| 项目 | 结果 |
| --- | --- |
| 入口 | 开发模式下，“我的”健康档案中的体重单元格可进入趋势页，并显示箭头；返回回到“我的”。其他档案单元格继续进入原编辑流程。 |
| 页面结构 | 已完成返回标题、日／周／月切换、周期标题、当前体重与目标进度、BMI 分段尺、平均体重与趋势图。默认选周。 |
| 当前体重与进度 | 当前值优先读取已有档案；初始及目标值仍是明确标注的示例。橙色渐变条、白边圆形滑块、位置细线完整可见。宽屏滑块曾因拉伸呈椭圆，现以 `onLayout` 的实际宽度计算位置、固定 `r=10` 绘制，复验已修复。 |
| BMI | 用 kg／m² 计算并保留内部精度，显示一位小数；18.5／25／30 界限与既有档案一致，页面标注“20岁及以上参考”。缺失、非有限或非正参数由计算函数返回未知。 |
| 历史趋势 | 日、周、月各有独立示例序列；切换同步更新日期、平均值、首末差值、标签与曲线。SVG 橙色圆点、曲线、渐隐面积和虚线网格已完成。历史不与真实档案当前值拼接。 |
| 示例标识 | 当前体重与身高分别判断是否使用示例；初始／目标、历史始终标示例。全部回退时有四处“示例数据”标识。 |
| 交互与适配 | 延用共享 Card、NumberText、FadeIn；提供返回、周期操作和图表读屏说明。360／390／768 宽度无页面横向溢出；字体失败仍可显示完整页面。 |
| 范围 | 页面只接收 props，不保存体重、不新增记录入口，不改存储、AI、权限或费用流程。项目未新增依赖，预览继续使用 `/tmp/oura-review` 已有依赖。 |

视觉细节延用 v7：双层 `boxShadow` 与细描边、Nunito 800 数字和小号 kg、同色 12% 进度底轨、浅蓝渐变背景。体重入口及周期按钮复用 Card 的按下 0.97 与 spring 回弹，页面复用 FadeIn 入场、NumberText 数字动画，均遵守共享减少动态效果设置。

## 开关与关闭行为

`src/config/previewFeatures.ts` 的 `PREVIEW_FEATURES.weightTrend` 仅在 `__DEV__` 明确为真时开启；没有环境变量或存储覆盖。正式模式 `__DEV__ = false` 时关闭。App 同时保护入口回调与页面渲染，导航层另外保护 `initialNav`、`push`、`replaceTop`、`reset`，关闭时拒绝或移除体重趋势路由，空栈回退首页。

关闭后体重单元格是纯展示，无箭头、无可点击体重入口；档案的其他单元格与总编辑入口仍保留。另以 `--no-dev --minify` 在 8090 端口验证关闭状态：体重按钮数量为 0，点击体重不会跳转，见 [flag-off.json](screenshots/flag-off.json)。开发预览运行于 8089。

## 数据字段与接入边界

| 字段／展示 | 本轮来源与真实性 | 后续真实接入来源 |
| --- | --- | --- |
| `currentKg` | 优先 `PlanningState.profile.input.weightKg` 的有限正值，否则回退 `mockWeightData` 的 74.5 kg 并标示例。 | 已接现有档案输入；未来可接手动体重记录或 Health Connect 的 weight 记录，并明确最新有效测量规则（本轮均未实现）。 |
| `heightCm` | 独立优先 `PlanningState.profile.input.heightCm` 的有限正值，否则回退 178 cm 并标示例；不因另一个参数缺失而丢弃有效档案值。 | 已接现有档案输入。 |
| `initialKg` | 82 kg，来自 `MOCK_WEIGHT`；当前没有对应业务字段。 | 尚未接入；需未来手动体重记录或 Health Connect weight 记录中的明确起始测量。 |
| `targetKg` | 65 kg，来自 `MOCK_WEIGHT`；当前没有对应体重目标字段，不能把现有热量目标当作体重目标。 | 尚未接入；需未来档案中的目标体重字段，由用户明确设置。 |
| `bmi`、分类、指针 | 由所选当前体重与身高即时计算；只要其中任一值使用回退，BMI 区域就标示例。 | 继续由真实测量／档案参数派生。 |
| 目标进度 | 从当前、初始、目标计算并限制到 0～100%；由于后两项为示例，目前进度也属示意。 | 需真实起始测量与体重目标后才能表达真实目标进度。 |
| 日／周／月 `series`、周期标题与点标签 | 全部来自 `MOCK_WEIGHT.series`，日期也是固定示例，未读取设备当前日期生成真实历史。 | 尚未接入；需未来带时间的手动体重记录或 Health Connect weight 记录及周期查询。 |
| 平均体重、首末变化 | 仅由所选示例序列计算；日 74.6／-0.3、周 74.9／-0.6、月 75.4／-1.7 kg，显示示例标识。 | 未来从同一真实周期内有效测量派生。 |
| `sample` | 由适配函数产生的来源标志；初始、目标、历史始终为真。 | 接入真实来源后按字段明确更新，不能仅隐藏标签。 |

主截图使用 `/tmp/oura-review` 沿用的内存档案夹具：70 kg、168 cm，算得 BMI 24.8。这些是模拟档案数据，并非用户真实数据；它们用于验证实现中“已有档案优先”的路径。图中历史仍是独立示例，因此当前 70.0 kg 与曲线末点 74.5 kg 可以不同。全示例补充图展示 74.5 kg、178 cm、BMI 23.5 的回退路径。所有未来来源均是待接入边界，本轮没有新增相应数据库字段或持久化能力。

## 文件清单

| 文件 | 变更 |
| --- | --- |
| `src/config/previewFeatures.ts` | 新增仅开发模式可用的体重预览开关。 |
| `src/features/preview/mockWeightData.ts` | 示例值、三类历史序列、独立档案优先适配与来源标志。 |
| `src/features/weight/bmi.ts` | BMI 纯函数及无效参数处理。 |
| `src/features/weight/WeightTrendScreen.tsx` | 只接收 props 的趋势页面、图表与切换；无存储写入。 |
| `App.tsx` | 页面、档案数据适配与受开关保护的入口接线。 |
| `src/app/navigation/stack.ts` | 新路由及开关关闭时的导航防守。 |
| `src/features/health/ProfileSummary.tsx`、`src/features/me/StaticScreens.tsx` | 体重入口透传与关闭时纯展示；其余编辑行为保留。 |
| `__tests__/weight-preview.test.ts` | 开关／导航、BMI、示例序列与档案独立优先测试。 |
| `__tests__/wave1-guards.test.ts` | 仅对新开关文件和体重页面设置精准例外，并新增开发开关及 App／导航保护断言；其他产品页面的守门规则保持。 |
| `docs/design/orea-redesign/v8/` | 本报告、验证日志、九张截图及三份浏览器检查 JSON。 |

## 验证

- `git diff --check` 通过；未执行 git 写命令。
- 最终 `npm run verify` 通过：TypeScript、ESLint、257 项测试（0 失败）与密钥扫描；完整证据见 [VALIDATION.txt](VALIDATION.txt)。新增测试覆盖发布模式入口动作拒绝、返回、BMI 精度与非法输入、三种不同历史序列、档案体重／身高独立优先及历史不拼接。
- 浏览器检查见 [checks.json](screenshots/checks.json)：无捕获错误，体重入口可访问，三类序列可切换，返回“我的”，360／390／768 无横向溢出；字体已加载。
- 主截图使用 Chrome、390×844、DSF 2；等待 `document.fonts.ready` 及 3.5 秒，日／月切换后等待 1.2 秒。截图中的档案和示例来源按上节区分。
- 补充状态见 [states.json](screenshots/states.json)：全部示例标识数量为 4；减少动态效果稳定帧复核通过，沿用 v7 的 pixelmatch threshold 0.05，变化像素为 0；字体资源阻断后仍可用。最初直接比较图片字节会受微量渲染差异影响，因此最终使用上述像素阈值验证，未把字节差异当作动画持续运行。
- 独立视觉 reviewer 初评为 `ship`；最终复验确认宽屏滑块形变已解决，维持 `ship`。复核范围包括层级、参考一致性、示例标识、宽度适配与最终周／768 截图。

## 截图逐张检查

以下九张均已逐张打开检查；自动检查和人工观察共同作为证据。

| 截图 | 检查结果 |
| --- | --- |
| [04-settings.png](screenshots/04-settings.png) | v7 档案与设置层级保留，70 kg 后有趋势箭头，底栏无覆盖。此处档案值来自预览夹具。 |
| [04b-settings-flag-off.png](screenshots/04b-settings-flag-off.png) | 关闭时体重箭头消失，其他设置与档案编辑入口保留；按钮及点击行为另有关闭模式检查。 |
| [06-weight-week.png](screenshots/06-weight-week.png) | 默认周态、70.0 kg、BMI 24.8、圆滑块及三张卡完整；初始／目标和历史的示例标签可见，周均值与变化匹配。 |
| [06b-weight-month.png](screenshots/06b-weight-month.png) | 月选中态、2026年11月标题、月标签与独立曲线明确；75.4 kg、-1.7 kg 无挤压。 |
| [06c-weight-day.png](screenshots/06c-weight-day.png) | 日选中态、11月2日和时间标签清晰；74.6 kg、-0.3 kg，曲线与周／月不同。 |
| [extra-weight-360.png](screenshots/extra-weight-360.png) | 窄屏内容与图表标签完整，数值、变化、BMI 提示无重叠，无横向溢出。 |
| [extra-weight-768.png](screenshots/extra-weight-768.png) | 内容居中并限制最大宽度；目标进度滑块仍为圆形，图表与卡片完整，无横向溢出。 |
| [extra-weight-all-sample-reduced.png](screenshots/extra-weight-all-sample-reduced.png) | 全示例路径显示74.5 kg、178 cm、BMI 23.5，四处来源标签完整；稳定帧结果见 states.json。 |
| [extra-weight-font-fallback.png](screenshots/extra-weight-font-fallback.png) | 阻断数字字体后系统字体正常回退，70.0 kg、单位、BMI、曲线和操作均保留，无裁切。 |

## 已知问题与范围

1. 本轮是开发预览。初始体重、目标和全部历史均为示例，不能据此解释用户真实体重变化或目标达成；固定月示例也含当前日期之后的标签。
2. BMI 使用既有成人参考界限并明确提示20岁及以上，但页面未新增基于年龄／特殊健康状态的适用性门禁；本轮不替代健康档案的完整评估流程。
3. 未安装模拟器，未构建或运行新的原生包。字体、SVG、阴影、无障碍及系统减少动态效果在 Android 上的实际表现尚未原生验收；Web 证据不等于真机验收。
4. 现有数据、存储、统计、AI、权限及费用范围均未改变；未触碰起始未跟踪的 `WAVE1_021_INTEGRATION_BUILD_REPORT.md`、`docs/integration-021/`、`../docs/design/round-5/`。未执行 git 写命令。

## onboarding

2026-11-02，第八版第二项。沿用已指定的 Orea / v7 视觉世界：浅蓝顶部渐变 `#DDEEFF → #F6F9FC`、24 圆角白卡、v7 双层 `boxShadow`、`rgba(23,36,59,.05)` 发丝边缘、Nunito 数字、`#17243B` 主按钮。未抽取新风格；参考用户附图及现有 v7 截图。使用 impeccable、design-taste-frontend 的界面检查与 verification、react-best-practices 的流程/组件检查；本地 impeccable launcher 因执行权限未运行，已直接读取现有源码、报告与技能参考继续，未改动权限。

### 现有流程、路由与组件盘点

| 入口／步骤 | 原组件与字段 | 原规则及行为（本轮保留） |
| --- | --- | --- |
| 首次进入 | `src/app/startup.ts` 的 `shouldShowWelcome` → `App.tsx` 的 `welcome` → `StaticScreens.tsx / WelcomeScreen` | 可读取规划状态、没有档案、未稍后建档、无餐食且无 Key 时显示欢迎页；保留本机存储、照片发送给 DeepSeek、自备 Key、医学估算说明及隐私入口。开始建档进入 `{ name:'health', onboarding:true }`。 |
| 向导容器 | `HealthProfileScreen.tsx`；`src/app/navigation/stack.ts` 的 `health` 路由 | 首次档案为空进入 edit；已有档案默认 overview；设置摘要可用 `step` 跳到原步骤。`initialStep` 仍夹在 0–4；没有新路由。 |
| 1 先来认识你 | `ProfileWizardStep.tsx / PersonCard / ProfileChoice`：`input.sex` | `male / female / not_applicable / null`；公式参数与性别认同的说明保留。暂不提供也能保存不适用档案。 |
| 2 你的出生日期是？ | `birth`、`ageOnly`、`numbers.age` → `details.birthDate` 与 `input.age` | Android `DateTimePickerAndroid` 原生 spinner；日期输入回退 `YYYY-MM-DD`；1900 年起、不晚于今天、真实月份与闰年、年龄不超过120；年龄回退为1–120整数。年龄0仍映射缺失。旧档案只有年龄时不推造生日。 |
| 3 了解你的身体 | `numbers.heightCm / weightKg`、`input.healthScope`、`numbers.bodyFat` | 身高100–250 cm、体重25–350 kg；有限数值，**原规则未限制小数位**；三种适用声明 general/special/unsure；测量体脂0–100%，可留空。BMI 仍只在有效参数、20–64岁、普通成人声明下展示，不推断体脂。适用范围说明弹层完整保留。 |
| 4 你平时运动多吗？ | `details.exerciseFrequency`、`input.activity` | 运动次数 none / one_two / three_four / five_plus；全天活动 sedentary / moderate / active / very_active。两个字段仍独立，次数不自动改变活动系数，也不叠加运动热量。 |
| 5 你的健康目标 | `input.goal` | maintain / lose / gain；默认 maintain。适用时“保存并预览参考目标”，同时保留“仅保存档案”；不适用或不完整时仍可仅保存。 |
| 保存后确认 | `HealthProfileScreen` confirm；`healthRepository.ts` | `saveHealthProfile` → `prepareNutritionPlan` → 草稿展示 → 用户明确 `confirmNutritionPlan` 后启用。原目标不会因编辑、仅保存或预览自动覆盖。原方法说明、依据、适用边界和28天复核说明完整保留。 |
| 返回、跳步和稍后建档 | `useBackInterceptor`、顶部步骤 tabs、`skipHealthOnboarding`、`onExit` | 确认返回第5步；编辑返回上一步；第1步已有档案回概览，否则稍后建档退出；5个步骤仍可直接点选；首次退出回首页，已有档案编辑按原栈返回。 |

解析与评估仍由 `src/domain/health/nutritionPlan.ts` 的 `parseHealthNumber / assessHealth`、`profileDetails.ts` 的日期、`effectiveProfile / bodyMetrics / validateProfileDetails` 完成。数字输入仍最多12字符，空白表示缺失；指数、负号、单位、逗号小数仍不接受。业务域文件、数据库结构和 repository 均未修改。

存储沿用 `health_profiles`、`nutrition_plans` 及 `app_settings` 中的 `health_onboarding_seen`、`health_profile_details_v1`。原原子保存、revision 冲突防护、过期草稿及时间回拨防守保持。没有新增存储字段，也没有改动 AI、权限、Key 或费用流程。

### 呈现与交互改动

- 新增局部 `OnboardingUI.tsx`：左对齐30px主标题、5段顶部进度及读屏名称、可按步骤跳转、独立占位的底部按钮、安全区留白、可滚动内容；Android 以 `KeyboardAvoidingView height` 避让键盘。正文和说明内容保持原样。
- 每页仍用原来的一个主问题。第3步原有多个身体字段、第4步原有两个活动字段继续在同一步分组展示，以保留原导航顺序和语义，没有拆成新的业务步骤。
- 选项使用蓝色描边、浅蓝底及白勾，同时保留 `radio`、选中/禁用状态与原读屏名称。主动作和选项按下0.97、spring回弹、Light haptics；触觉失败不影响操作；减少动态效果时禁用缩放。延用原步骤淡入及系统减少动态效果设置。
- **没有新增“必填才能继续”的规则**。原前4步只在 busy 时禁用，最后统一校验；因此禁用截图用真实保存处理中的 busy 状态，未以未填字段制造业务门禁。
- 新增 `BodyRuler.tsx`：ScrollView + SVG 自绘刻度，刻度0.1、整数标签；仅读取可见附近的刻度，避免一次绘制整个325kg范围。手动滚动输出 cm/kg 数字字符串，端点夹取为原范围；未填写时只把尺面停在参考位置，字段仍为空、不会写入默认值。
- 数字输入始终可见，可读屏直接编辑；刻度尺提供 adjustable 角色、当前值、上下界及±0.1辅助操作。**原输入不被尺面自动夹取或四舍五入**：非法草稿继续交给原校验，任意原可接受的小数精度均可输入。已实际保存验证 `180.56789 cm` 原值；主动滑动才将体重80.2改为81.2。
- 欢迎页、日期面板、BMI 面板和确认卡一并使用v7材质；日期/年龄、身体数字、进度数字与确认热量使用已安装Nunito，字体未就绪时保留系统回退。

本轮新增 `OnboardingUI.tsx`、`BodyRuler.tsx`、`rulerMath.ts`、`__tests__/onboarding-ruler.test.ts`；修改 `HealthProfileScreen.tsx`、`ProfileWizardStep.tsx` 和 `StaticScreens.tsx` 中欢迎页。上一轮的App、路由、摘要、体重页及测试改动完整保留。

### 验证与截图逐张检查

最终代码 `npm run verify` 全部通过：TypeScript、ESLint、**260项测试，0失败**、密钥扫描，见 [ONBOARDING_VALIDATION.txt](ONBOARDING_VALIDATION.txt)。原 onboarding/profile-wizard 测试保持通过，未修改其断言。新增3项测试覆盖两个范围的所有0.1步长往返、单位换算、端点/越界/NaN/Infinity夹取、浮点误差以及原输入精度/缺失/非法格式。

浏览器从欢迎页实际走完5步、保存、生成草稿、确认启用及返回首页。预览中使用未修改的真实 `HealthProfileScreen` 和 repository，通过仅在 `/tmp` 的本机SQL桥接操作独立SQLite `:memory:`；截图用的生日、身高、体重、体脂均为测试输入。桥接用于视觉和调用路径验证，浏览器侧 transaction 是临时适配，**不能替代原生事务/设备验收**；真实事务回滚和并发边界由现有Node SQLite测试覆盖。6秒写入延迟只在临时桥接中制造busy截图，没有进入产品代码。见 [onboarding-checks.json](screenshots/onboarding-checks.json)。

补充检查见 [onboarding-states.json](screenshots/onboarding-states.json)：空字段不自动填充、清空后仍为空、99.9 cm非法草稿不被悄悄夹取、12字符高精度输入保留、仅年龄回退、360/390/768无横向溢出；500px可用高度时底部按钮仍在可视区域（y=426、高58）；减少动态效果按压矩阵为单位矩阵，稳定帧pixelmatch阈值0.05的变化像素为0。浏览器无pageerror；存在现有react-native-svg Web的 `accessible=false` 非布尔DOM属性兼容提示，以及Web Animated native-driver回退提示，已记录，未当作原生运行错误或宣称控制台绝对无警告。

截图均为390×844、DSF2（PNG 780×1688），等待 `document.fonts.ready` 和至少1.5秒稳定时间，清缓存后的最终图已逐张打开：

| 文件 | 人工检查结果 |
| --- | --- |
| [08-onboarding-00-welcome.png](screenshots/08-onboarding-00-welcome.png) | 原4项告知与隐私入口完整，白卡和固定开始按钮清晰。 |
| [08-onboarding-01-parameters-selected.png](screenshots/08-onboarding-01-parameters-selected.png) | 第1段进度、男性浅底描边勾选、另两个选项和稍后建档均可见。 |
| [08-onboarding-02-birthday.png](screenshots/08-onboarding-02-birthday.png) | Nunito日期、当前30周岁、系统滚轮入口及日期输入、年龄回退入口完整。 |
| [08-onboarding-03-body-scrolled.png](screenshots/08-onboarding-03-body-scrolled.png) | 180.56789 cm未取整；滚动后的81.2 kg、刻度和中心指针、数字输入与底部继续清晰。 |
| [08-onboarding-03b-body-scope.png](screenshots/08-onboarding-03b-body-scope.png) | 下滚查看适用声明、BMI和测量体脂字段，原说明保留，动作区独立占位。 |
| [08-onboarding-04-activity.png](screenshots/08-onboarding-04-activity.png) | 原运动次数4选项完整，第2项勾选，全天活动区延续在下方。 |
| [08-onboarding-04b-daily-activity.png](screenshots/08-onboarding-04b-daily-activity.png) | 下滚查看全天活动4选项及计算说明；经常走动选中，继续按钮始终可见。 |
| [08-onboarding-05-goal.png](screenshots/08-onboarding-05-goal.png) | 默认维持选中；另两个目标、仅保存与稍后建档、固定保存预览按钮完整。 |
| [08-onboarding-05b-saving-disabled.png](screenshots/08-onboarding-05b-saving-disabled.png) | 真实busy下按钮变浅灰并不可操作，选项和次动作同步禁用，没有新增必填规则。 |
| [08-onboarding-06-confirm.png](screenshots/08-onboarding-06-confirm.png) | Nunito参考热量、营养值、方法和适用说明完整；返回修改与底部明确确认动作保留。 |

未增加依赖，未安装模拟器，未构建原生包。Android原生键盘、安全区、系统日期控件、TalkBack调节、触觉强度及阴影的真机表现仍未在本轮实机验收；缩小Web视口只验证布局可用高度，不能等同真实软键盘测试。没有执行git写命令，没有触碰指定的3处未跟踪文件/目录。

## 首页缓存复核

已先停止旧Expo预览进程，再删除 `/tmp/oura-review/.expo`、`/tmp/oura-review/node_modules/.cache`、`$TMPDIR/metro-*` 与 `$TMPDIR/haste-map-*`；最终修正后重复清理，终端显示 `Bundler cache is empty, rebuilding`，使用 `npx expo start --web --clear --port 8089` 重启。最后逐文件比对 `/tmp/oura-review/src` 和App.tsx，与工作区完全相同，见 [cache-sync-checks.json](screenshots/cache-sync-checks.json)。

为继续沿用上一轮的纯视觉夹具，临时 `index.ts` 注册独立 `ReviewApp.tsx`；**同步到预览的App.tsx仍是工作区原文件本身**，未把夹具写入正式入口。首页仍是原4条1564kcal夹具；设置和体重仍用70kg/168cm测试档案；onboarding的测试写入只在临时内存库，互不冒充真实用户记录。

`d4dab61`相关规格已从最终DOM和PNG复核；详细数值已写入 [home-cache-checks.json](screenshots/home-cache-checks.json)，并合并到 [checks.json](screenshots/checks.json) 的 `homeCacheReview`：

| 检查 | 实测 |
| --- | --- |
| 柱宽与圆头 | 4个SVG rect属性均为 `width=11`、`rx=5.5`，零值柱高度0；3个可见柱在DSF2 PNG中点含抗锯齿边缘各占22像素。 |
| 几何屏幕宽度 | 390宽下每柱DOM包围盒为10.26666 CSS px（20.5333设备像素）；原因是原SVG `viewBox 30` 在28px容器内等比缩放。**11是SVG坐标宽度，不能把它误写成11个CSS屏幕像素**。本轮保留该原有布局与d4dab61实现，没有修改首页。 |
| 渐变底部 | 全部bottom stop-opacity为0.55，顶部仍为原主色；原虚线基线未改变。 |
| 主数值单位 | 14.4 / 32 =45%，font-weight 600。 |
| 三个营养数值单位 | 12.15 / 27 =45%，font-weight 600。 |
| 紧凑热量单位 | 11 / 24 =45.83%，font-weight 600，符合上一轮保留的紧凑数值约45%规格。 |
| 字体与像素 | Nunito加载检查为true；截图780×1688，页面390×844，DSF2。 |

清缓存后覆盖重截并逐张打开 [01-home.png](screenshots/01-home.png)、[04-settings.png](screenshots/04-settings.png)、[06-weight-week.png](screenshots/06-weight-week.png)、[06b-weight-month.png](screenshots/06b-weight-month.png)、[06c-weight-day.png](screenshots/06c-weight-day.png)：首页渐变柱、单位与数字基线正常；设置档案与底栏保留；周/月/日选中态、周期标签、独立曲线及示例标识完整。也重截并打开extra-weight-360/768两图，确认窄屏和宽屏布局未退化。以上覆盖图替代本报告前半段的上一轮截图证据，未更改其体重实现。
