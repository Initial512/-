# Orea v8.1 细节修正报告

日期：2026-11-02。基线：`ui/orea-redesign`，`d059ba6`。本次只修改界面展示、开发示例数据及相关测试；未执行任何 git 写命令。

## 1. 体重趋势示例数据与统计自洽

`mockWeightData.ts` 根据当前体重平移日／周／月的示例曲线。当前体重优先使用有效的真实档案体重；缺失时使用原有示例值 74.5 kg。每个周期的最后一点严格等于当前体重，原始模板不会被修改。

平均体重和较首次差值通过 `weightSeriesStats` 从当前周期同一组点计算，界面直接使用这些结果。示例生成仍限定在 mock 模块，原有开发标志、发布导航限制及“示例数据”标签保留；没有新增历史数据存储。

本次截图档案体重为 70 kg，三条曲线终点均为 70 kg：

| 周期 | 平均值（界面一位小数） | 较首次差值 |
| --- | --- | --- |
| 日 | 70.1 kg | -0.3 kg |
| 周 | 70.4 kg | -0.6 kg |
| 月 | 70.9 kg | -1.7 kg |

新增测试覆盖无档案、70、65.123456、180 kg，逐周期检查终点、数据均值和首末差值；原有发布导航限制测试继续通过。

## 2. onboarding 身高／体重大数字显示一位小数

新增纯展示函数 `formatBodyMeasurement`。非编辑状态显示一位小数；输入获得焦点后恢复原始字符串，输入精度、校验与保存流程保持原样。失焦仅切换显示状态，不触发 `onChange`，不回写格式化结果；空值、未完成及非法输入保留原样。

单元测试覆盖整数、长小数、空值和非法草稿。浏览器通过真实 `HealthProfileScreen` 和原有 repository 完成保存、预览、确认：身高 180.56789 显示为 180.6，体重 80.123456 显示为 80.1，重新聚焦后恢复完整精度；SQLite 中实际保存值仍为 **180.56789／80.123456**。

截图使用正常值 **172.0 cm／65.0 kg**，体重由 64 kg 通过刻度尺横向滚动增加至 65 kg。

## 3. 刻度数字标签字体

使用现有 `@expo-google-fonts/nunito` 中的 `Nunito_600SemiBold`，没有新增依赖。字体在共享主题中加载；共享 `BodyRuler` 的 SVG Text 显式指定 `fontFamily="Nunito_600SemiBold"`、`fontWeight="600"`、`fill="#697588"`，Web 与原生使用相同声明，不再依赖 SVG 默认字体。

Playwright 对页面中所有刻度标签读取 `getComputedStyle` 并断言：

| 属性 | 浏览器实测结果 |
| --- | --- |
| font-family | `Nunito_600SemiBold` |
| font-weight | `600` |
| fill（SVG 文字颜色） | `rgb(105, 117, 136)`，即 `#697588` |

`document.fonts.check('600 13px Nunito_600SemiBold')` 为 true。实测标签及属性详见 [checks.json](screenshots/checks.json)。原生显式字体声明已核对源码；本次未运行原生模拟器。

## 4. 初始体重文案

去掉“初始 82.0 kg”末尾箭头。三种周期截图及浏览器文本断言均确认不存在 `kg →`。

## 5. onboarding 欢迎页

列表行改为顶部对齐，小图标加 3 px 顶部偏移，对齐文字第一行；多行内容不会将图标垂直居中。圆点替换为 20 px 的彩色填充 SVG 相机／锁／心／钥匙，定义在 `Texture.tsx`，使用现有实心 SVG 表现方式。

标题上方增加 48 px 蓝色圆形品牌心形图标。保留原有文案、隐私说明入口及“开始建档”动作，未改权限或费用同意流程。

## 验证与截图

- `npm run verify` 通过：TypeScript、ESLint、262 项测试（262 通过、0 失败）、密钥扫描通过。完整日志：[verify.log](verify.log)。
- `git diff --check` 通过。
- 使用 React 最佳实践技能检查多文件 TSX 修改，新增展示状态独立于数据值，未新增副作用或网络调用。
- 预览目录 `/tmp/oura-review`，Expo Web 端口 8089；Playwright 使用系统 Chrome headless，视口 390×844，DSF 2，PNG 尺寸均为 780×1688。
- 清缓存前检查并结束现有 Expo 进程（当时没有运行中的 Expo）；删除仓库与预览目录的 `.expo`、`node_modules/.cache`，清理 `$TMPDIR/metro-*` 与 `$TMPDIR/haste-map-*`，再执行 `npx expo start --web --clear --port 8089`。启动日志明确显示缓存为空并重建。
- 8 个相关源码文件与预览副本逐字节一致，SHA256 记录见 [preview-source-checks.json](preview-source-checks.json)。新曲线终点、一位小数和品牌图标的运行时断言确认渲染的是新代码。
- 浏览器未捕获页面运行异常。Expo Web 有 `react-native-svg` 的 `accessible=false` DOM 属性提示，以及 Animated 原生驱动回退 JS 的开发提示；本次不改既有组件兼容策略。
- 精度保存验证使用仅供预览的内存 SQLite 桥接，调用原有 repository，不访问用户应用数据，不调用 AI，不申请权限。

以下 5 张图片均已逐张打开检查。体重曲线和对应统计一致，示例标签可见；欢迎页图标对齐首行；身高体重正常值、刻度字体、间距和底部按钮显示正常。

| 截图 | 检查结果 |
| --- | --- |
| [06-weight-week](screenshots/06-weight-week.png) | 终点 70 kg，均值 70.4，差值 -0.6，初始文案无箭头 |
| [06b-weight-month](screenshots/06b-weight-month.png) | 终点 70 kg，均值 70.9，差值 -1.7 |
| [06c-weight-day](screenshots/06c-weight-day.png) | 终点 70 kg，均值 70.1，差值 -0.3 |
| [08-onboarding-00-welcome](screenshots/08-onboarding-00-welcome.png) | 品牌圆形图标与四个实心图标正常，换行首行对齐 |
| [08-onboarding-03-body-scrolled](screenshots/08-onboarding-03-body-scrolled.png) | 172.0 cm／65.0 kg，刻度标签无衬线且间距正常 |

未修改数据模型、存储实现、AI 调用、权限与费用同意流程；未新增依赖。未触碰 `../docs/design/round-5/`、`WAVE1_021_INTEGRATION_BUILD_REPORT.md`、`docs/integration-021/`。

## 身高整数化

本节为 v8.1 追加需求，取代前文第 2 节及旧截图说明中“身高显示一位小数、手动输入保存高精度”的规则；体重规则保持不变。上一轮其余未提交修改完整保留。

### 实现

- onboarding／健康档案编辑的身高大数字、档案摘要（含“我的”入口）及体重趋势 BMI 说明中的身高，均四舍五入显示整数 cm。旧值 `180.56789` 显示为 `181`，聚焦及失焦但未输入也不改原值。
- 身高刻度尺每小格为 **1 cm**，每 5 cm 显示整数标签；每格 12 px，滚动、吸附、读屏增减及当前值均使用 1 cm。体重仍每小格 **0.1 kg**、显示一位小数。
- 手动输入身高允许填写小数草稿，失焦后四舍五入为整数；保存使用的 `effectiveProfile` 同样处理取整，覆盖未先失焦就保存的路径。空值及非法草稿保留原有处理。
- 已保存旧值不迁移、不主动回写。表单原始值与已载入档案身高相同则保留原精度；仅用户输入变更才取整。BMI 等计算继续读取原始旧值，不将显示格式化结果用于计算。
- 未修改数据模型、数据库结构或 repository，未改 AI 调用、权限与费用同意流程，未新增依赖；未执行 git 写命令，未触碰指定排除目录和报告。

### 测试及原断言调整清单

`__tests__/onboarding-ruler.test.ts`：

1. 共用刻度尺测试新增步长参数：身高为 1，体重仍为 0.1。身高的小数往返断言从“保留原小数”改为 `Math.round(value)`；体重的小数往返预期保持原样。
2. 身高 12 px／120 px 偏移预期从增加 0.1／1 改为增加 1／10；身高最大偏移从 `(max-min)*120` 改为 `(max-min)*12`。共用参数化写法中，体重对应结果仍为原来的 0.1／1 及 `(max-min)*120`。边界、越界与非有限值预期保持不变。
3. 原共用展示用例中的 `172 → 172.0` 移至新增身高测试，改为 `172 → 172`；`180.56789 → 180.6` 改为身高精度 0 的 `180.56789 → 181`。原体重 `65 → 65.0`、`80.123456 → 80.1`，空值与非法草稿断言均保留。
4. 原“旧值可保留高精度”的解析及序列化断言仍保留：`180.56789` 不因显示取整而被改写。新增手动输入 180.49／180.5 的向下／向上取整、未编辑旧档案派生仍保留精度、修改身高后保存派生取整及不修改原对象的测试。
5. 新增身高 5.9／6／18 px 分别吸附至 100／101／102 cm；同时断言体重 12 px 仍为 25.1 kg、65 显示为 65.0。

`__tests__/profile-wizard.test.ts`：

6. “步间草稿派生不修改原对象”中，手动输入身高 `180.5` 的派生结果从 `180.5` 改为 `181`；该用例的年龄、生日及原对象不变断言均未修改。

除此之外，未修改其它原测试断言；上一轮的体重趋势测试完整保留。

### 验证与截图复核

- **`npm run verify` 通过**：TypeScript、ESLint、264 项测试（264 通过、0 失败）及密钥扫描。日志：[verify-height-integer.log](verify-height-integer.log)。`git diff --check` 通过。
- 预览运行于 `/tmp/oura-review`，Expo Web 8089。确认 8089 无 Expo 残留进程后，删除仓库及预览目录的 `.expo`、`node_modules/.cache`，清理 `$TMPDIR/metro-*`、`$TMPDIR/haste-map-*`，执行 `npx expo start --web --clear --port 8089`；启动日志确认 `Bundler cache is empty, rebuilding`，见 [expo-height-integer.log](expo-height-integer.log)。
- 本次 6 个实现文件与预览副本逐字节一致，SHA256 记录：[height-preview-source-checks.json](height-preview-source-checks.json)。
- Playwright 使用系统 Chrome headless，视口 **390×844，DSF 2**，两张 PNG 均为 **780×1688**。使用真实 `HealthProfileScreen`、原 repository 和仅供预览的内存 SQLite 桥接，不访问用户应用数据。
- 运行时验证：体重从 64 经 120 px 滑动至 65.0；身高从 172 经 12 px 滑动至 173；手动输入 180.56789 后 UI 及 repository 保存为 181；体重 80.123456 仍显示 80.1、聚焦恢复原精度、保存为 80.123456。
- 向内存 SQLite 写入旧身高 180.56789，档案摘要和编辑页均显示 181；聚焦、失焦后存储仍为 180.56789，未改身高再次保存也仍为 180.56789。浏览器未捕获页面运行异常。详情：[height-integer-checks.json](screenshots/height-integer-checks.json)。本次未运行原生模拟器。

以下两张均已逐张打开检查：数字无小数残留，蓝色指针对准相应整数刻度，体重仍一位小数，字体、间距与底部“继续”按钮正常。

| 截图 | 复核结果 |
| --- | --- |
| [08-onboarding-03-body-scrolled](screenshots/08-onboarding-03-body-scrolled.png) | 已重截：172 cm／65.0 kg；身高每格 1 cm，体重每格 0.1 kg |
| [08-onboarding-03c-legacy-rounded](screenshots/08-onboarding-03c-legacy-rounded.png) | 已新增：旧身高 180.56789 显示 181 cm／体重 65.0 kg；存储精度保持原样 |


## 体重 0.5 kg 步进

本节为追加需求，取代前文中“体重每格 0.1 kg、显示普通一位小数、手动输入保留任意精度”的规则。身高整数 cm 规则不变，前两轮其余未提交改动保留。

### 实现

- 体重刻度尺每小格 **0.5 kg／12 px**，每 5 kg 显示一位小数标签（例如 80.0、85.0）；滚动吸附、当前指针、读屏当前值和增减动作均采用 0.5 kg。身高仍每小格 1 cm，每 5 cm 显示整数标签。
- 新增共用 `roundWeightKg`／`formatWeightKg`：取最近的 0.5 并显示一位小数，例如 81→81.0、81.2→81.0、81.3→81.5。恰好半步采用现有 `Math.round` 规则，例如 81.25→81.5。
- 手动输入期间保留草稿；输入发生变更后，失焦会取最近 0.5。保存派生函数 `effectiveProfile` 同样处理体重，即使尚未失焦也会取最近 0.5。空值和非法草稿沿用原处理。
- onboarding／档案编辑、档案摘要（含“我的”页面）、趋势页当前／初始／目标／平均体重、差值、纵轴和读屏体重文本均使用统一精度。趋势平均值与差值仍从原始同一组点计算，仅在显示时取最近 0.5；BMI、曲线源数据及原始统计计算不改。
- 已存旧值不迁移、不主动回写；草稿与原存储字符串相同则保存派生仍保留旧精度。仅聚焦、失焦不会触发变更，编辑时也显示取整值，但底层原值仍保留。旧身高 180.56789 与旧体重 81.2 显示为 **181 cm／81.0 kg**，未编辑再次保存仍为 **180.56789／81.2**。
- 不修改数据模型、数据库结构、repository、AI 调用、权限及费用同意流程，不新增依赖，不执行 git 写命令，不触碰指定排除路径。

### 测试及原断言调整清单

本次只修改 `__tests__/onboarding-ruler.test.ts` 中与体重精度直接冲突的原断言：

1. 参数化体重步长由 0.1 改为 0.5；体重任意十分位往返预期由原值改为最近 0.5。身高往返预期仍是取整；共用表达式写为 `Math.round(value / step) * step`，身高结果不变。
2. 参数化体重 12 px／120 px 的预期随步长从增加 0.1／1 改为增加 0.5／5；最大偏移随每公斤小格数从 `(max-min)*120` 改为 `(max-min)*24`。边界、越界、非有限值断言保留。
3. 普通一位小数显示用例中，两处 `80.123456→80.1` 改为 `80.123456→80.0`；原 `65→65.0`、非法／空草稿、原始解析及序列化精度断言均保留。
4. 原“身高半步吸附，体重仍以0.1吸附”用例更名为体重以0.5吸附；体重 12 px 预期由 25.1 改为 25.5。所有身高断言未改变。

新增覆盖：81.2／81.3、81.25／81.75 临界点、25／350 边界、非法草稿、半格偏移吸附、未编辑旧值保存仍保留精度、修改体重后保存派生取最近0.5及原对象不变。`weight-preview.test.ts` 新增旧体重显示取整、趋势原始数据／BMI精度保持、各周期显示均为 .0／.5 的测试；原有趋势统计与发布导航断言完整保留。`profile-wizard.test.ts` 本轮未再修改，上一轮身高断言调整保留。

### 验证与截图复核

- **`npm run verify` 通过**：TypeScript、ESLint、266 项测试（266 通过、0 失败）及密钥扫描。日志：[verify-weight-half-kg.log](verify-weight-half-kg.log)。`git diff --check` 通过。
- 已检查并结束 Expo 进程，删除项目及 `/tmp/oura-review` 的 `.expo`、`node_modules/.cache`，删除 `$TMPDIR/metro-*`、`$TMPDIR/haste-map-*`；随后在 `/tmp/oura-review` 执行 `npx expo start --web --clear --port 8089`。启动日志确认 `Bundler cache is empty, rebuilding`，见 [expo-weight-half-kg.log](expo-weight-half-kg.log)。
- 六个新增／修改实现文件与预览副本逐字节一致，SHA256 记录：[weight-preview-source-checks.json](weight-preview-source-checks.json)。Playwright 使用系统 Chrome headless，视口 **390×844，DSF 2**；五张 PNG 均为 **780×1688**。
- 真实 `HealthProfileScreen`、原 repository 和仅供预览的内存 SQLite 桥接完成验证：体重 64.0 经 36 px 滚动为 65.5；身高 172 经 12 px 为 173；手动体重 80.123456 失焦及保存为 80.0；旧体重 81.2 在编辑页显示81.0，聚焦／失焦／未编辑再次保存仍存81.2。手动81.3保存为81.5，摘要同步显示81.5。旧身高180.56789仍保存原精度。
- 档案摘要旧体重按钮显示81.0；刻度源码中读屏当前值使用取整后的81；浏览器核对整数标签一位小数，相邻小格12 px、相邻5 kg标签120 px；刻度字体仍为 `Nunito_600SemiBold`、600、`#697588`。运行时详情：[weight-half-kg-checks.json](screenshots/weight-half-kg-checks.json)、[weight-half-kg-extra-checks.json](screenshots/weight-half-kg-extra-checks.json)。
- 浏览器未捕获页面运行异常。Expo Web 仍有既有 `react-native-svg` 的 `accessible=false` 属性提示、Animated 原生驱动回退 JS 提示。未运行原生模拟器，不访问用户应用数据，不调用 AI，不申请权限。
- 按 React 最佳实践检查修改组件：展示派生不引入新副作用，只有用户输入变更才归一化草稿，刻度与读屏共用步长。完整链路验证覆盖输入、repository、内存SQLite和返回摘要。

以下五张已逐张打开检查。数字、指针、标签和底部按钮正常，无新增重叠或溢出。原 `08-onboarding-03c-height-legacy-rounded.png` 已删除，由指定新文件替换（前文链接已更新）。

| 截图 | 复核结果 |
| --- | --- |
| [08-onboarding-03-body-scrolled](screenshots/08-onboarding-03-body-scrolled.png) | 重截：172 cm／65.5 kg，指针对齐半公斤小格 |
| [08-onboarding-03c-legacy-rounded](screenshots/08-onboarding-03c-legacy-rounded.png) | 旧值180.56789／81.2显示181 cm／81.0 kg，存储不改 |
| [06-weight-week](screenshots/06-weight-week.png) | 重截：当前70.0，均值从70.4显示为70.5，差值从-0.6显示为-0.5 |
| [06b-weight-month](screenshots/06b-weight-month.png) | 重截：当前70.0，均值从70.9显示为71.0，差值从-1.7显示为-1.5 |
| [06c-weight-day](screenshots/06c-weight-day.png) | 重截：当前70.0，均值从70.1显示为70.0，差值从-0.3显示为-0.5 |
