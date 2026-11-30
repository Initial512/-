# 功能交付历史

> 早期交付记录中的「AI 与 Key」和个人 Key 设置属于历史独立版。现行托管客户端无需用户填写 API Key，现行功能见[产品基线](PRODUCT_BASELINE.md)。

合并日期：2026-11-10。收录 FOOD、UX 与食物识别功能的设计、实现、修复及复核记录。专项数据资料仍单独保留。

本册保留原报告正文、结论和证据范围；只调整标题层级，并把报告间的 Markdown 链接改为本册锚点。历史测试结果只代表各自报告日期和基线，当前产品版本及发布状态以 [产品基线](PRODUCT_BASELINE.md) 与 [APK 索引](ANDROID_APK_INDEX.md) 为准。

## 收录报告

- [FOOD-1 真机验收准备](#report-food-1-device-acceptance-prep) — `food-1-device-acceptance-prep.md`
- [FOOD-1 份量估算可靠性](#report-food-1-portion-estimation) — `food-1-portion-estimation.md`
- [FOOD-3 可选摄入比例](#report-food-3-portion-selection) — `food-3-portion-selection.md`
- [UX-2 个人信息、键盘避让与追加照片](#report-ux-2-ui-and-photo-flow) — `ux-2-ui-and-photo-flow.md`
- [轻食记 0.3.14 / vc30 直接识别](#report-recognitiondirect0314) — `RECOGNITION_DIRECT_0_3_14.md`
- [RECOGNITION-UX-UNIFY](#report-recognitionuxunify2026-11-09) — `RECOGNITION_UX_UNIFY_2026-11-09.md`
- [轻食记 0.3.15 — 第一轮核心识别缺陷修复报告](#report-recognitionp1fixreport) — `RECOGNITION_P1_FIX_REPORT.md`
- [轻食记 0.3.15 — 第一轮修复后独立复核（第二轮审查）](#report-recognitionp1secondreview) — `RECOGNITION_P1_SECOND_REVIEW.md`

---

<a id="report-food-1-device-acceptance-prep"></a>
## FOOD-1 真机验收准备

<a id="report-food-1-device-acceptance-prep-food-1-真机验收准备"></a>

<a id="report-food-1-device-acceptance-prep-源码与测试"></a>
### 源码与测试

- 功能提交 `7d9c93f137c5996d231388988652a1e34e0e094a`，`feat(nutrition): improve portion estimation reliability`。
- 构建源码提交 `f344cce22e4208ddc47cab8845ebb30c781451f9`，版本 0.3.3 / Android versionCode 19。预览配置解析为 `com.aihealth.mvp`。版本、锁文件和一致性测试已同步。
- 完整 FOOD-1 diff 覆盖视觉请求、份量估算、食物快照、详情展示和回归测试。识别授权、费用结算、数据库迁移和原生照片模块没有改动。详情新增估算提示及可用区间，沿用现有的自愿纠错。
- 版本更新前后各运行一次 `npm run verify`，两次均通过。每次 Node 539 项、Jest 289 项，共 828 项，失败 0。类型、架构、密钥和生产 Bundle 检查通过。ESLint 有 1 条既有未使用导入警告。

<a id="report-food-1-device-acceptance-prep-android-验收包"></a>
### Android 验收包

使用 EAS CLI 27.3.0 的 `preview --local --non-interactive --freeze-credentials` 流程。Expo 凭据服务提供既有签名，本机执行 Gradle Release 构建。构建输入为上方版本提交，产物未使用 EAS 云构建。

| 项目 | 校验结果 |
| --- | --- |
| APK | `轻食记-0.3.3-vc19-food1-arm64.apk`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.3-vc19-food1-arm64.apk`） |
| 包名和版本 | `com.aihealth.mvp`，0.3.3 / 19，Release |
| ABI | 仅 `arm64-v8a`，21 个共享库 |
| 大小 | 35,398,932 字节 |
| APK SHA-256 | `1ea4b4e0f41ea7515d798515afa6e69d63f87711e39c49dbe51867f66f148542` |
| 签名 | `apksigner` 验证 APK v2 通过，1 个签名者，RSA 2048 |
| 证书 SHA-256 | `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`，与历史发行证书一致 |
| 生产 Bundle | 生产导出审计通过。包内 Hermes 字节码 2,264,272 字节，含 `food-portion-v3` 和 0.3.3 标记，未检出内部诊断标记及疑似真实 DeepSeek Key。ZIP 完整性通过。 |

<a id="report-food-1-device-acceptance-prep-trae-真机验收清单"></a>
### Trae 真机验收清单

| 用例 | 验收观察 |
| --- | --- |
| 升级与历史记录 | 先核对设备上旧包的签名和版本。签名相同才走保留数据的覆盖安装。打开旧餐食核对照片、营养和食物项。若设备装的是 Debug 签名包，记录阻塞并停止覆盖尝试。 |
| 主盘水饺、蘸料和背景食物 | 使用有许可的用户 A 原图，或独立同类样本。核对同盘白绿水饺仅计一份、背景不计、蘸料无依据时排除。允许数量粗估误差，少数漏数不作为失败。 |
| 大份与常见餐食 | 用大煎饺、白饭配菜、包子或水煮蛋检查大小、烹饪方式、克重和来源。用有称重或包装数据的样本才比较误差。 |
| 遮挡、共享和不明确归属 | 核对只汇总有依据的食物，详情能看到估算不确定性或不完整提示。正常识别无需输入数量或重量，也无需强制确认。 |
| 汇总、纠错和用量 | 比对详情和日汇总，确认同一有效食物只计一次。自愿纠错成功后确认替换原结果。对获授权的真实识别记录请求次数、token 用量和费用，核对正常成功只有一次请求。 |

本次准备阶段未安装、卸载或清除设备数据，也未发起真实 DeepSeek 请求。用户 A 的历史原始响应、真实照片估算偏差、费用差额、设备升级和原有数据保留均待真机验收。

---

<a id="report-food-1-portion-estimation"></a>
## FOOD-1 份量估算可靠性

<a id="report-food-1-portion-estimation-food-1-份量估算可靠性"></a>

基线为 0.3.2，`master` 起始 HEAD 为 `b9655934bdf80727151aeee5840686e4d59a32a7`，开始时工作区干净。

<a id="report-food-1-portion-estimation-根因与证据"></a>
### 根因与证据

- 相机或相册照片进入识别队列后，图片处理层生成 JPEG，最长边 1280 px。授权、Key 实例校验和额度预留通过后，App 向 `/chat/completions` 发送一个请求，照片作为用户消息中的内联 `image_url`。官方文档确认当前 `deepseek-flash` 支持此输入。本地合成请求验证了实际请求体，Key 测试的非空响应只能证明接口可达。用户 A 那次调用的视觉理解效果仍待查证。[DeepSeek 图像理解文档](https://api-docs.deepseek.com/zh-cn/guides/vision/)
- 旧提示无 Few-shot，要求模型分别给出每项可食克重、重量范围、热量和三项宏量。模型餐食总热量没有参与计算。JSON 校验会检查数值、重量区间顺序和部分营养边界，但没有实物分组、餐盘归属或数量与重量的交叉校验。只要单项通过，每项就生成一条 `ai_fallback` 记录，热量上下界也都用点估计填充。
- SQLite 在同一事务中保存解析后结果和当前餐食版本的食物快照。成功路径保存解析后的 JSON，解析失败才保存经脱敏截断的原文片段。首页汇总按当前版本的有效食物逐行相加，详情热量和宏量读取同一份汇总。合成复现确认重复可以发生在候选入库前，而同一条有效行在汇总只计一次。原详情按同名关联克重时可能显示其他照片中同名项的重量，新版按来源任务及候选索引关联。
- 用户 A 报告约 15 个水饺、少量蘸料、约 1,390 kcal，且识别结果包含白色水饺、绿色水饺、蘸料和背景盘水饺。工作区未找到对应原始响应、可确认属于该案例的照片或 SQLite 快照，当前沙盒也无法启动 ADB。因此已确认的是旧链路缺少上述约束，无法判定真实 1,390 kcal 中各项的贡献，也无法确认是原始候选重复、单项份量偏高，还是两者同时发生。

<a id="report-food-1-portion-estimation-实施"></a>
### 实施

- 单次视觉响应带实物组、区域、摄入归属、类别、可见大小、可选数量范围、可选单件克重范围、做法及依据。同一盘同类同做法的不同颜色先合组。程序按同组或有相同区域、做法与具体视觉线索的候选去重，背景和重复候选不入营养快照。无法归属的共享食物、遮挡到无法估计的食物、用量不明的蘸料保留排除证据。
- 饺子、包子、鸡蛋、寿司用按大小划分且彼此重叠的可食克重范围校验。数量与总重严重冲突时，按数量和可信单件区间重估，有大小依据时可用典型单件区间。支持大型食物的证据可保留较高重量。主食和混合菜依个人碗盘与盛装深度估算，常见范围只用于筛查。证据不足的异常项标记并排除。部分估算在详情显示提示和可用的热量区间，沿用原有自愿纠错入口。
- 项目已有快照来源字段、营养加总逻辑和通用供能换算。现有营养计划数据没有食物每 100 g 参考值。此次只引用 USDA 授权公开使用的熟白米饭与全熟水煮蛋两条参考值，按可食重量计算四项营养并保存条目标识。匹配要求名称、类别和做法一致。水饺及复杂菜保留标注来源的 AI 估算，重量重估时按原估算的单位重量营养比例换算，热量与宏量显著冲突且有宏量依据时使用 4/9/4 校正。初次识别、追加和局部替换使用同一写入规则。已保存的历史记录按原快照读取，自愿纠错成功后才写新快照。[USDA 使用授权](https://fdc.nal.usda.gov/api-guide/) · [熟白米饭 USDA SR28 报告](https://www.ars.usda.gov/ARSUserFiles/80400535/Data/SR/SR28/reports/sr28fg20.pdf) · [全熟水煮蛋 USDA SR28 报告](https://www.ars.usda.gov/ARSUserFiles/80400525/Data/SR/SR28/reports/sr28fg01.pdf)
- 提示中有七组合成 Few-shot，覆盖白绿混合饺子、蘸料、煎饺和水饺、白饭和配菜、包子和鸡蛋、遮挡、多人共享与背景食物。示例区分人工设定的可见事实与估算假设，给出结构片段和推理顺序。独立的自动化验收数据没有放进提示。

<a id="report-food-1-portion-estimation-对比与验证"></a>
### 对比与验证

下表是按用户 A 口述形态构造的回放。各行重量、营养密度、遮挡和重叠关系是测试设定，未取自真实响应或称重。

| 回放结果 | 旧结构 | 新结构 |
| --- | ---: | ---: |
| 有效食物项 | 4 | 1 |
| 主盘估算重量 | 600 g | 330 g，区间 280–384 g |
| 餐食汇总 | 1,390 kcal | 528 kcal，已计入食物约 448–614 kcal |
| 识别请求数 | 1 次模拟请求 | 1 次模拟请求 |

新结构使用 14–16 个及 20–24 g/个的合成证据重估，并排除重复子项、背景盘及用量不明的蘸料。另有独立用例覆盖有依据的 600 g 大煎饺、严重低估、单件单位冲突、同名但不同区域、白饭和全熟蛋的来源、复杂菜和蘸料、遮挡和共享、缺失营养、数量格式及用户自愿纠错。回放验证的是规则和汇总行为，当前没有可用于量化严重高估率、低估率、模型重复识别率或重量及热量准确率的真实验收集。

`npm run verify` 通过。Node 539 项，Jest 289 项，合计 828 项，失败 0。新增 11 项 FOOD-1 测试，保留原有测试。类型检查、Lint、架构审计、密钥扫描及生产 Bundle 审计通过。

<a id="report-food-1-portion-estimation-调用成本与边界"></a>
### 调用成本与边界

- 成功识别仍走一次请求，份量与营养核查均在本地执行。Key 验证请求继续使用原提示。授权、额度预留与结算、`not_sent`、`delivery_uncertain` 和既有失败恢复策略沿用原路径。餐食系统提示从 739 字符增至 2,847 字符，结构化输出也可能较长。2048 输出 token 上限沿用原配置，实际用量、缓存命中及费用差额需用获准真机样本的请求用量核对。
- 单张图很难确定遮挡、容器尺寸、馅料、用油或实际摄入。算法依赖可见证据及分组质量，两张不同照片中同一实物的关联没有证据时仍无法可靠去重。缺少新增结构的旧格式响应沿用兼容路径并标记份量依据有限。大型复杂餐食还需验证能否稳定在现有输出额度内返回完整 JSON。
- 真机验收需使用有使用许可的照片和独立样本。用户 A 若可提供脱敏任务结果及对应食物行，可逐项定位原餐高估；有称重参照时才能比较实际偏差。当前回放未发送真实 DeepSeek 请求。

---

<a id="report-food-3-portion-selection"></a>
## FOOD-3 可选摄入比例

<a id="report-food-3-portion-selection-food-3-可选摄入比例"></a>

<a id="report-food-3-portion-selection-改动前后"></a>
### 改动前后

FOOD-2 能保留共享菜的名称和可见线索，但共享候选通常无法进入营养估算。FOOD-3 将画面是否可辨认、整道菜是否可估和个人选择的摄入比例分开。属于本餐且有可食重量依据的共享菜可以保存整份估算。背景、重复项、归属不明或缺乏可靠依据的食物继续沿用原有排除及线索展示。

- 视觉提示要求使用可见尺度、烹饪方式和可食重量范围，扣除骨刺，保守处理附着酱料和油汁，避免把汤底、剩余油汁或隐藏配料都计入。程序沿用 FOOD-1 的分组和重量校验，对整道菜额外要求视觉依据及非零宽度的重量区间，并排除明显异常的能量密度。估算结果显示粗略提示和区间。
- 每个有效食物快照独立保存 ¼、½ 或 1。默认 1 指照片中这道菜的整份。SQLite v10 为现有食物行添加受约束的 `intake_ratio` 列，默认 1。原始整份重量、热量、三项宏量和热量区间保留。详情与统计从原估算乘已保存比例，追加或局部替换时复制保留菜品的比例，新菜品从 1 开始。
- 选择比例只修改本机数据库。识别仍使用同一次视觉请求和原有授权、结算及交付状态处理。

<a id="report-food-3-portion-selection-结果页与视觉检查"></a>
### 结果页与视觉检查

Taste 与 Impeccable 均已加载。Taste 运行了 App 方向抽取并保留 Qingshi 的颜色和字体。Impeccable 的 context 启动器因执行权限未运行，直接读取 Qingshi 规范并按原生 critique、layout、polish、adapt 和 harden 指引检查。主要设计判断是保留总热量的视觉层级，把选择器贴在对应菜品下方，并明确说明 1 份的含义。控件使用 Qingshi 浅色底和深蓝选中状态、按压反馈、读屏单选状态及至少 48 dp 的触控高度。大字号时纵排，热量使用等宽数字。

用 Chrome 渲染实际 React Native 组件，使用合成食物与营养值。修改前示例只计米饭 130 kcal，烤鱼只有线索。修改后示例为米饭 1 份和烤鱼 ½ 份，合计 530 kcal。截图检查了 390 × 844、320 × 568 和 320 × 568 模拟两倍字号。

- [修改前](/Users/initial512/.codex/visualizations/2026/11/08/01a1ba38-ecd1-7c83-a028-382901bdee51/food-3/before-meal-regular.png)
- [修改后](/Users/initial512/.codex/visualizations/2026/11/08/01a1ba38-ecd1-7c83-a028-382901bdee51/food-3/after-meal-regular.png)
- [小屏](/Users/initial512/.codex/visualizations/2026/11/08/01a1ba38-ecd1-7c83-a028-382901bdee51/food-3/after-meal-small.png) · [模拟大字号](/Users/initial512/.codex/visualizations/2026/11/08/01a1ba38-ecd1-7c83-a028-382901bdee51/food-3/after-meal-large-text.png)

<a id="report-food-3-portion-selection-验证与交付边界"></a>
### 验证与交付边界

`npm run verify` 通过。Node 547 项、Jest 293 项，合计 840 项通过，0 项失败。新增 3 项，覆盖整份烤鱼、无依据及异常密度、分菜缩放、重新连接数据库、详情与首页一致及选择器交互。原有水饺、授权和网络异常回归通过。保留菜品的比例随局部纠正复制也已覆盖。ESLint 有 1 条既有警告。`git diff --check` 通过。

起始 master HEAD 为 `f344cce22e4208ddc47cab8845ebb30c781451f9`，包含 FOOD-1。FOOD-2、UI-1 与图标修改在任务开始前已存在，仍保留在工作区。FOOD-3 在 FOOD-2 之上修改候选校验、食物快照、详情写入与结果页。无提交、无正式 APK、无远程推送。

真实烤鱼、火锅和其他共享菜的模型判断及份量偏差仍待验证。真机待验 Android SQLite 升级与重启、首页和详情同步、系统字体缩放、TalkBack 和快速连续点选。Chrome 预览仅提供布局证据，照片样本和 API 费用没有在本轮真机实测。

---

<a id="report-ux-2-ui-and-photo-flow"></a>
## UX-2 个人信息、键盘避让与追加照片

<a id="report-ux-2-ui-and-photo-flow-ux-2-个人信息-键盘避让与追加照片"></a>

起始基线为 `master` 的 `ebdd012`，已包含 FOOD-1、FOOD-2、FOOD-3、UI-1 和图标提交。工作区原有两份 FOOD-1 未跟踪报告保留。

<a id="report-ux-2-ui-and-photo-flow-修改前后"></a>
### 修改前后

| 场景 | 修改前 | 修改后 |
| --- | --- | --- |
| 我的 → 健康档案 | BMI 显示「27.0 · 超重」 | 原位置显示「27.0」，保留一位小数、BMI 标签及档案入口。 |
| 告诉 AI 这是什么 | 键盘可能挡住正文和重新识别按钮 | 弹层启用键盘避让。正文可滚动，输入框支持多行，重新识别按钮固定在滚动区下方。键盘出现或可用高度变小时滚动到输入区域。 |
| 已识别餐食追加照片 | 原餐食的营养与新增照片的识别步骤、进度混在一起 | 详情显示原照片和营养，另有「查看新增照片识别」入口。新增照片和其任务状态在独立页面展示。 |

[详情修改前](/Users/initial512/.codex/visualizations/2026/11/08/01a1ba38-ecd1-7c83-a028-382901bdee51/ux-2/before-meal-regular.png) · [详情修改后](/Users/initial512/.codex/visualizations/2026/11/08/01a1ba38-ecd1-7c83-a028-382901bdee51/ux-2/after-meal-regular.png)

截图使用实际 React Native 组件的 Chrome 渲染及合成餐食数据。Taste 使用现有 Qingshi 排版和控件，保持结果与操作层级。Impeccable 已加载原生 critique、layout、polish 和 harden 指引，用于分离任务状态、固定弹层操作和保留滚动。其 context 启动器因执行权限未运行，直接读取了仓库设计规范。

<a id="report-ux-2-ui-and-photo-flow-追加导航与状态"></a>
### 追加导航与状态

复用原相机和相册入口。照片与任务事务保存成功后，把携带原餐食 ID 和新增任务 ID 的页面压到详情上。页面读取该任务和对应照片，按数据库状态显示等待、处理中、完成或失败。只有追加复核记录为 `accepted` 才自动退出该任务页，回到原餐食。待确认的食物可以返回原有确认入口。

重启后原详情可以重新打开尚未结束的追加任务。原任务队列及授权路径负责离线、重试、费用不足和 `delivery_uncertain`，保留原有明确确认。追加事务按顺序插入照片，设备时钟回拨时也保留原照片在首位。现有合并事务复制旧食物及其比例并追加新增快照，同一操作 ID 重复提交仍只使用一条任务。跨不同照片拍到同一道实物仍依赖现有确认能力，同名食物可能是两份不同实物。

<a id="report-ux-2-ui-and-photo-flow-文件"></a>
### 文件

- BMI 展示在 `src/features/health/ProfileSummary.tsx`。
- 键盘避让和结果页分离在 `src/ui/moonlight/Sheet.tsx` 与 `src/features/meals/MealResultScreen.tsx`。
- 追加页和导航在 `src/features/meals/AppendRecognitionScreen.tsx`、`src/app/screens/MealRoute.tsx`、`src/app/screens/AppRouter.tsx`、`src/app/navigation/stack.ts`、`src/app/usePhotoCapture.ts`、`src/app/useMealDetail.ts` 和 `App.tsx`。
- 精确任务读取与顺序在 `src/application/mealDetail.ts`、`src/application/appendMealPhoto.ts` 和 `src/infrastructure/persistence/mealRepository.ts`。
- 回归位于 `__tests__/append-photo.test.ts` 和 `__tests__/ui/` 的 `me-settings`、`meal-append-consent-e2e`、`meal-result-slot`、`photo-append-unmount` 测试。

<a id="report-ux-2-ui-and-photo-flow-验证"></a>
### 验证

`npm run verify` 通过，Node 549 项、Jest 299 项，合计 848 项，0 失败。新增 7 项，覆盖 BMI 展示、弹层多行输入结构、进度隔离、相机与相册取消和保存、成功返回及 SQLite 合并。既有网络、费用授权及重启恢复测试通过。有 1 条既有 ESLint 警告。`git diff --check` 通过。

Android 真机仍需验证中文输入法及候选栏、不同键盘高度下的光标与按钮可见性、键盘收起后的布局、真实照片追加及离线重启后的状态。自动化只验证弹层结构和输入行为。本轮没有构建正式 APK 或推送。

---

<a id="report-recognitiondirect0314"></a>
## 轻食记 0.3.14 / vc30 直接识别

<a id="report-recognitiondirect0314-轻食记-0-3-14-vc30-直接识别"></a>

0.3.13 把不存在的自动识别设置解释成关闭。识别页的「开始识别」又进入相同的授权判断，无法改变结果。

- 缺少设置记录且 Key 已验证时，主动选图、拍照或点击识别默认允许当前任务发送一次。明确关闭后在 SQLite 存储关闭标记。启动和网络恢复继续只处理本地状态。
- 0.3.13 的关闭操作会删除设置行，历史上已删除的关闭状态无法与从未设置区分。0.3.14 起会保留明确关闭状态。
- 识别期间复用全屏大图和返回首页布局。停下时只显示「去设置」或「重试识别」。左上返回上一页。餐食管理通过详情页执行。
- 主要改动在自动识别授权、AI 与 Key 设置、餐食路由和共享识别页。SQLite 仍为 v10。
- `npm run verify` 通过。Node 607 通过、2 跳过，Jest 33 套 318 项通过。生产 Bundle 审计与 `git diff --check` 通过。
- 现有 App 路由测试使用未写入自动识别设置的已验证模拟 Key，验证选图、拍照、补记、重新识别及离开再进入。临时 SQLite 与模拟 Fetch 覆盖关闭后重启、断网、旧任务不发送、并发去重、失败后的主动重试。

<a id="report-recognitiondirect0314-apk-和真机验收"></a>
### APK 和真机验收

- 最终 APK 文件名：`轻食记-0.3.14-vc30-single-request-arm64.apk`（当前工作区未收录 APK 文件），35,470,836 字节。SHA-256 `6b3861c1e774c4ffa848f5c027287320b78e72fd93ddc78868886f3a31170212`。
- EAS CLI 27.3.0 本地构建成功。项目 APK 校验器与签名验证通过。包名 `com.aihealth.mvp.single`，0.3.14 / vc30，仅 arm64-v8a，single-request 为 true。构建使用本地未提交的工作区，Manifest SHA 声明对应基线 HEAD。Expo Doctor 提示依赖版本差异，Gradle 成功。
- [脱敏构建日志](../../health-ai-app/artifacts/eas-local-recognition-0.3.14.log)。
- 真机安装成功，正式包仍为 0.3.10 / vc26，更新时间与安装前相同。在独立测试包中核对已有验证 Key 的默认状态，关闭自动识别后拍照。实际页面保存照片并进入全屏，显示「自动识别已关闭」，仅提供「去设置」与底部「返回首页」。最终复查设置显示「关闭自动识别」按钮，说明开关已恢复为开启。
- 真机验收覆盖无付费的保存、路由与拦截界面。发送一次并自动入账由 Mock Fetch 和临时 SQLite 验证。未发起真实 DeepSeek 请求，FOOD-100 继续暂停。

---

<a id="report-recognitionuxunify2026-11-09"></a>
## RECOGNITION-UX-UNIFY

<a id="report-recognitionuxunify2026-11-09-recognition-ux-unify"></a>

<a id="report-recognitionuxunify2026-11-09-根因"></a>
### 根因

截图对应现有 `RecognitionProgressScreen`。原来相机和追加照片有各自的展示入口，相册、相机和补记保存后却通过 `openSavedMeal` 进入旧详情，随后由详情把首次待处理任务和重试接到同一个费用确认框。全屏路由原有的任务 ID 查询还限定为追加任务，导致重新识别的完成状态无法回读。

<a id="report-recognitionuxunify2026-11-09-修改"></a>
### 修改

相册、相机、补记、追加和重新识别共用现有全屏布局。识别进行中重新打开餐食会回到该布局。首次照片先保存，当前用户操作只提交本次任务 ID。失败保留照片与旧结果，并提供主动重试。新结果直接入账，追加与多图纠正的结果写入和修订提交使用同一个 SQLite 事务。

在 AI 与 Key 页面明确开启自动识别后，授权绑定已验证的 Key 实例。关闭授权或更换 Key 会阻止后续发送。应用启动、前台恢复、网络恢复与定时唤醒只做本地恢复。当前操作在发送前检查授权和网络，预算为一次。SQLite 继续使用 v10。历史已存候选仍有原来的处理入口，本轮新识别不生成需要手动审核的候选。

<a id="report-recognitionuxunify2026-11-09-修改文件"></a>
### 修改文件

- `health-ai-app/__tests__/ai-key-presentation.test.ts`
- `health-ai-app/__tests__/append-photo.test.ts`
- `health-ai-app/__tests__/backfill-consent-gate.test.ts`
- `health-ai-app/__tests__/camera-policy.test.ts`
- `health-ai-app/__tests__/photo-submit-guards.test.tsx`
- `health-ai-app/__tests__/queue-authorization-audit.test.ts`
- `health-ai-app/__tests__/single-request-mode.test.ts`
- `health-ai-app/__tests__/ui/ai-key-confirmations.test.tsx`
- `health-ai-app/__tests__/ui/meal-append-authorization.test.tsx`
- `health-ai-app/__tests__/ui/meal-append-consent-e2e.test.tsx`
- `health-ai-app/__tests__/ui/meal-completion-app.test.tsx`
- `health-ai-app/__tests__/ui/meal-consent-scope.test.tsx`
- `health-ai-app/__tests__/ui/meal-result-slot.test.tsx`
- `health-ai-app/__tests__/ui/photo-append-unmount.test.tsx`
- `health-ai-app/__tests__/ui/records-camera.test.tsx`
- `health-ai-app/package-lock.json`
- `health-ai-app/package.json`
- `health-ai-app/src/app/screens/AppRouter.tsx`
- `health-ai-app/src/app/screens/MealRoute.tsx`
- `health-ai-app/src/app/useJobQueue.ts`
- `health-ai-app/src/app/usePhotoCapture.ts`
- `health-ai-app/src/application/automaticRecognition.ts`
- `health-ai-app/src/application/jobRunner.ts`
- `health-ai-app/src/application/submitPhoto.ts`
- `health-ai-app/src/features/me/AiKeyScreen.tsx`
- `health-ai-app/src/features/me/StaticScreens.tsx`
- `health-ai-app/src/features/me/keyNotice.ts`
- `health-ai-app/src/features/meals/MealCameraScreen.tsx`
- `health-ai-app/src/features/meals/MealResultScreen.tsx`
- `health-ai-app/src/features/meals/consentCopy.ts`
- `health-ai-app/src/infrastructure/persistence/appendPhotoRepository.ts`
- `health-ai-app/src/infrastructure/persistence/mealRepository.ts`
- `health-ai-app/src/infrastructure/persistence/replacePhotoRepository.ts`

<a id="report-recognitionuxunify2026-11-09-构建来源"></a>
### 构建来源

0.3.13 / vc29，独立包 `com.aihealth.mvp.single`，使用 EAS CLI 27.3.0 和冻结签名凭据。构建输入为本地工作区中的本次修改，Manifest SHA 声明对应基线 HEAD `c58708a95453b8b5ee07e1f92bd8dcb80041ce5b`。本轮未创建 Git 提交。早期候选在回归发现任务读取范围问题后停止交付，最终候选使用独立文件名。FOOD-100 未在本轮发起真实请求。

<a id="report-recognitionuxunify2026-11-09-自动化验收"></a>
### 自动化验收

- `npm run verify` 通过。Node 测试 607 通过、2 跳过。Jest UI 测试 33 套、318 项全部通过。保留一条既有的 ESLint 未使用变量警告。
- 使用临时 SQLite、模拟 Key 和 Mock Fetch 验证一次只领取指定任务、旧授权不会在启动或网络恢复时发送、关闭授权或离线时零请求、并发触发及 HTTP 500 只发送一次。
- 在真实 App 路由的 Jest 测试中暂停模拟响应，验证相册、相机、补记、重新识别、处理中返回和重新进入，以及成功后直接入账。验证重新识别保留餐食 ID，只更新修订，失败保持上次热量。
- `git diff --check` 通过。

<a id="report-recognitionuxunify2026-11-09-最终-apk-与真机状态"></a>
### 最终 APK 与真机状态

- 0.3.13 / vc29 最终 APK 文件名：`轻食记-0.3.13-vc29-single-request-arm64-recognition-ux-final.apk`（当前工作区未收录 APK 文件）
- APK SHA-256 `aa65729792719868b1c7552fa7b87a813b5e5e96ea3115ece888e01df25f6be9`，35,469,620 字节。
- `npm run verify:apk` 通过，包名为 `com.aihealth.mvp.single`，仅 arm64-v8a，Manifest 单次模式为 true。签名验证通过，证书 SHA-256 为 `710af756c3a43bc542836bf50b2b23e8b664c0500701bcf4bd75f507590cf101`。
- [最终构建日志](../../health-ai-app/artifacts/eas-local-recognition-ux-0.3.13-release.log)。EAS 退出码 0。Expo Doctor 提示 SDK 依赖版本差异，Gradle 继续完成打包。
- 真机已成功更新独立测试包至 0.3.13 / vc29。正式包仍为 0.3.10 / vc26，设备报告的正式包更新时间与安装前一致。独立包启动命令返回成功，系统锁屏仍占用前台。真机内的选图、拍照和识别页操作待设备解锁后执行。

---

<a id="report-recognitionp1fixreport"></a>
## 轻食记 0.3.15 — 第一轮核心识别缺陷修复报告

<a id="report-recognitionp1fixreport-轻食记-0-3-15-第一轮核心识别缺陷修复报告"></a>

- 日期：2026-11-10
- 依据：`docs/reports/INDEPENDENT_CODE_REVIEW_LATEST.md`
- 范围：P1-01、P1-02、P2-01、P2-02（部分）。P0-01、P1-03、P1-04、P3-01、P3-02 按产品决策不在本轮修复范围。
- 未调用真实 DeepSeek；未构建或安装 APK；未提交、未推送；未执行 reset / clean / stash。

<a id="report-recognitionp1fixreport-结论一览"></a>
### 结论一览

| 编号 | 事项 | 状态 |
|---|---|---|
| P1-01 | 单照片纠正说明丢失 | **FIXED** |
| P1-02 | 并发定向识别任务丢失 | **FIXED** |
| P2-01 | 「最多自动重试 2 次」文案与实际不符 | **FIXED** |
| P2-02 | 旧逐次费用确认弹窗死代码 | **PARTIAL**（UI 已删；`mealAppend` 三个旧授权方法保留，见第 6 节） |
| P1-03 | 跨照片重复计算 | **ACCEPTED**（产品规则：识别到什么就加什么，不去重） |
| P0-01 | 整体 AI 授权系统 | **DEFERRED**（产品负责人延后） |
| P1-04 | APK 与 Git HEAD 不一致 | **DEFERRED**（本轮不构建 APK） |
| P3-01 / P3-02 | 发布权限收敛 / 其他旧识别 UI | **DEFERRED** |
| 真机与真实 AI | 第 10 节 | **UNVERIFIED** |

<a id="report-recognitionp1fixreport-1-修复前-git-head-与工作区"></a>
### 1. 修复前 Git HEAD 与工作区

- HEAD：`d5737978cf131a597d3f799f7e4f2f70a022fcc4`（与审计时一致，相关缺陷未被其他提交修复）。
- 当前分支：`master`；版本见 `docs/reports/PRODUCT_BASELINE.md`（本轮未改版本号）。
- 修复前已有未提交修改：`health-ai-app/src/features/meals/MealResultScreen.tsx`（文案/字重小改动）。本轮**未触碰**该文件，修改原样保留。
- 修复前已有大量未跟踪报告、`CLAUDE.md`、`.workbuddy/`、`health-ai-app/artifacts/`：全部原样保留。
- `git stash list` 中已有一条 GitHub Desktop 生成的 stash（`round4/wave1`），非本轮产生，未动。

<a id="report-recognitionp1fixreport-2-修改文件"></a>
### 2. 修改文件

生产源码：

| 文件 | 改动 |
|---|---|
| `health-ai-app/src/application/jobRunner.ts` | P1-02：进程内串行任务队列；定向任务按 jobId 去重；授权前检查任务状态（任务级幂等）；排队期间取消不授权 |
| `health-ai-app/src/infrastructure/persistence/mealRepository.ts` | P1-01：单照片纠正把说明写入 `ai_jobs.result_json.task_description`；`claimNextJob` 优先读取任务级说明；新增只读 `getJobState` |
| `health-ai-app/src/features/meals/consentCopy.ts` | P2-01：只保留 `privacySendLine`，生产文案改为「每次主动识别最多发送 1 次请求，失败不会自动重试」；删除仅被死代码使用的弹窗文案 |
| `health-ai-app/src/application/mealAppend.ts` | P2-02：仅注释，标明三个旧授权方法无生产调用方 |
| `health-ai-app/src/features/meals/AppendRecognitionScreen.tsx` | P2-02：**删除**（无路由渲染） |
| `health-ai-app/src/features/meals/useRecognitionConsent.ts` | P2-02：**删除**（只被上面的文件使用） |

测试：

| 文件 | 改动 |
|---|---|
| `health-ai-app/__tests__/recognition-p1-fix.test.ts` | **新增** 18 个回归测试 |
| `health-ai-app/__tests__/ui/meal-result-slot.test.tsx` | 删除只测旧弹窗的 F-04 用例与对应 import |
| `health-ai-app/__tests__/single-request-mode.test.ts` | 文案断言改为「两种模式都不承诺自动重试」 |
| `health-ai-app/__tests__/ai-key-presentation.test.ts` | 隐私说明关键词 `自动重试两次` → `失败不会自动重试` |

无数据库 schema 变更，无迁移，无依赖升级，无包名/签名改动。

<a id="report-recognitionp1fixreport-3-p1-01-单照片纠正说明丢失-fixed"></a>
### 3. P1-01：单照片纠正说明丢失 — FIXED

**根因**：`queueMealCorrection` 单照片分支在 `rerecognize: true`（生产 UI 唯一调用方式）时不写 `meals.user_description`，插入的任务也没有 `task_description`；`claimNextJob` 对普通任务只读 `m.user_description`，于是用户输入不进入请求体。多照片分支走 `replace_photo:v1:correction`，说明在任务上，因此正常。

**修复**：

1. 单照片分支在说明非空时，插入任务时写入 `result_json = {"task_description": "<说明>"}`（任务级，不改整餐 `user_description`）。
2. `claimNextJob` 对普通任务改为「任务级说明优先，没有时才回退到整餐 `user_description`」。追加 / 多照片纠正仍只用任务级说明，行为不变。
3. 连续纠正：每个纠正任务带自己的说明，互不覆盖；纠正文字不写入整餐字段，所以后续无说明的重新识别不会带上旧纠正文字。
4. 空说明：不写任务说明，照常重新识别（与原行为一致，回退整餐说明）。
5. 失败：沿用原有 `fail` 路径，旧营养、revision、摄入比例都不变（已测）。
6. 摄入比例继承策略（`planIntakeCarryover`）未改。完成时 `completeJob` 会把任务原 JSON 与识别结果合并，`task_description` 随结果保存；删除餐食时由现有 `mealTaskPrivacy` 清理。

已知限制（未改，留给后续）：单照片纠正的文字仍不会显示在详情页的整餐说明位置，与多照片纠正的现有行为一致。

<a id="report-recognitionp1fixreport-4-p1-02-并发识别任务丢失-fixed"></a>
### 4. P1-02：并发识别任务丢失 — FIXED

**根因**：`runPendingJobs` 中 `if (activeRun) { if (!opts.targetJobId) rerunRequested = true; return activeRun; }`。定向任务 B 在 A 运行期间直接拿到 A 的 Promise，既不授权也不领取，B 永远停在 `queued`；自动触发都是 `localOnly`，不会补发。

**调度设计**（`jobRunner.ts`，对外 API 不变）：

- 模块级串行队列 `tail`：每次运行都排在上一轮之后，同一时刻只有一轮执行（`activeRun`）。上一轮失败或抛错时用 `tail = run.catch(...)` 隔离，不阻塞后续任务。
- **定向任务**：每个 `targetJobId` 进入队列并得到**自己的**结果 Promise。`targetRuns: Map<jobId, Promise>` 合并同一 jobId 的并发触发（返回同一个 Promise），因此同一任务只执行一次。
- **任务级幂等**：定向运行在授权前读取任务状态，`completed` / `processing` 直接返回，不授权、不发送。再叠加原有的 `claimNextJob` 状态 CAS 与 `completeJob` 只接受 `processing` 状态，一个任务最多入账一次。
- **非定向运行**：保留原语义（执行中再次触发只登记一次补跑，共享同一个 Promise）。只有内部 NativeTest 页面会使用；生产自动触发仍全部是 `localOnly`。
- **清理时机**：Map 项在本轮结果交给调用方**之前**同步清除。测试中发现过一个竞态：如果放到之后清理，调用方紧接着做的手动重试会拿到已经结束的旧 Promise。已修复，并加了回归测试。
- **取消**：在队列中等待时已被 abort 的任务直接返回 `cancelled`，不授权、不发送。
- **与 UI 解耦**：调度在 application 层完成，`useJobQueue` 的 `chain` 保留（现为冗余的第二层串行，无害），导航不参与调度。
- **重启 / 恢复（保守）**：队列只存在于内存。任务本身在拍照事务中已写入 SQLite（`queued`，未授权）。进程被杀后任务不会丢，但启动、前台、网络恢复仍然只做 `localOnly` 本地恢复，**不在后台自动发送**；进度页显示「照片已保存，等待你启动识别」并提供「重试识别」。没有扩大后台发送权限。
- 原有安全机制都保留：Key 校验、`authorizeJobs(..., 1)` 单次预算、`reserveRequest` 预留、暂停保护、`delivery_uncertain` 不自动重发、单次请求构建永不重试、失败不追加付费请求。`isQueueRunActive()` 在有排队中的定向任务时也返回 true，冷启动恢复不会把在途任务误判为中断。

<a id="report-recognitionp1fixreport-5-p2-01-重试文案-fixed"></a>
### 5. P2-01：重试文案 — FIXED

当前实际行为：所有 UI 入口都以 `targetJobId` 运行 → `singleRequest = true`、授权额度 1、失败即 `failed_final`，由用户主动重试。

- 隐私说明（`StaticScreens.tsx` → `privacySendLine()`）生产文案改为：「每次主动识别最多发送 1 次请求，失败不会自动重试，需要你主动重试；每次请求都可能产生费用，请求结果不确定时再次发送也可能重复计费。」
- 删除只被死代码或测试使用的 `retryDialogNotice`、`captureConsentNote`、`appendConsentText`、`SINGLE_REQUEST_NOTICE`、`PRODUCTION_RETRY_NOTICE`（`grep` 确认无生产调用方）。
- 全仓检查其他识别 / 错误恢复文案：没有其他「自动重试 N 次」的用户可见描述。`mealStatus.ts` 的 `retry_wait`「等待重试」状态标签和 `MealResultScreen.recognitionSteps` 中的「稍后重试」对应的是遗留的 `retry_wait` 状态（P3-02 范围），本轮未改。
- 没有恢复自动重试。`jobPolicy.MAX_ATTEMPTS = 3` 仍只作用于非定向队列（仅内部 / 测试使用），相关测试保持不变。

<a id="report-recognitionp1fixreport-6-p2-02-旧弹窗清理-partial"></a>
### 6. P2-02：旧弹窗清理 — PARTIAL

引用关系核查（`grep` src / __tests__ / scripts / metro.config.js）：

| 项 | 生产调用方 | 处理 |
|---|---|---|
| `AppendRecognitionScreen.tsx`（「确认费用并识别」+ `ConfirmDialog`） | 无（仅 `meal-result-slot.test.tsx` F-04） | **已删除**，同步删除 F-04 |
| `useRecognitionConsent.ts` | 仅上面的组件 | **已删除** |
| `consentCopy.appendConsentText` 等弹窗文案 | 仅上面的组件与测试 | **已删除**（见第 5 节） |
| `recognitionConsentIntent.ts` | `MealResultScreen` 用作重新识别 / 纠正的一次性点击锁 | **保留**（仍在生产使用，删掉会失去防连点） |
| `mealAppend.authorizeRetryJob / authorizeAppendJob / queueCorrection` | 无生产调用方 | **保留并标注**：被 `single-request-mode`、`meal-append-use-cases`、`meal-completion-app` 等安全 / 预算测试当作夹具（约 25 处）。删除需要大面积重写安全测试，超出「不为清理死代码大规模重构」的范围。已在文件头注释说明不得重新接入 UI。 |

新增源码守卫测试：`src/` 中（排除注释）不得出现「确认费用并识别」、`AppendRecognitionScreen`、`useRecognitionConsent`、「最多自动重试」。

<a id="report-recognitionp1fixreport-7-p1-03-不去重-accepted-产品决策已落实"></a>
### 7. P1-03：不去重 — ACCEPTED（产品决策已落实）

- 没有新增任何去重逻辑或额外 AI 请求。追加任务仍走 `completeJob(autoApply) → applyAppend(全部 indices)`。
- 测试验证：同一餐两次追加都识别出「米饭」，最终 3 条「米饭」都计入；原食物摄入比例 0.5 保留；共 3 次请求（无额外去重请求）。
- 详情页的「待确认新增食物」UI 与启动时的 `acceptAllPendingAppends` 未改（不在本轮范围）。

<a id="report-recognitionp1fixreport-8-任务级幂等性验证"></a>
### 8. 任务级幂等性验证

| 场景 | 结果 |
|---|---|
| 同一追加 jobId 并发触发 3 次，再顺序触发 1 次 | 请求 1 次，食物只增加 1 条 |
| 同一纠正 jobId 并发触发 2 次 + 完成后再触发 | 两个并发调用拿到同一 Promise；请求 1 次 |
| 对已完成任务重放 `completeJob` | 返回 `discarded`，食物不变 |
| 两次**不同**的追加（各自 jobId） | 各自入账，允许重复（符合 P1-03 决策） |
| 失败后用户立即主动重试同一 jobId | 真正执行，第二次请求发出（手动重试仍可用） |

<a id="report-recognitionp1fixreport-9-测试结果"></a>
### 9. 测试结果

新增 `__tests__/recognition-p1-fix.test.ts`（18 项，全部使用 Mock fetch 和临时 SQLite）：

- P1-01：螺蛳粉说明进入请求体并保存在任务上；空说明；连续三次纠正不混用；失败保留营养、revision、摄入比例且不再发送；多照片纠正无回归；同一纠正任务不重复发送。
- P1-02：A 进行中提交 B（A/B 各 1 次、不串写）；连续三张；A 失败（HTTP 500）不阻塞 B；A 抛错不阻塞 B；失败后立即主动重试；进程中断后自动触发不发送、手动启动只发一次；送达不确定不自动重发；无有效 Key 不发送也不授权；排队期间取消不授权。
- 追加不去重 + 任务幂等；源码中无逐次授权弹窗。

**对照验证**：把这两个修复文件临时换回 HEAD 版本运行新测试，P1-01 的说明用例与 P1-02「A 进行中提交 B」用例失败；B 的 Promise 永不结束，导致后续用例超时连锁失败。之后已恢复修复版本，并确认恢复成功。

全量门禁（修复后最终一次）：

| 检查 | 结果 |
|---|---|
| `npm run typecheck` | PASS |
| `npm run lint` | PASS（0 error；1 warning 为既有的 `__tests__/ui/records-injection.test.tsx` 未使用变量，非本轮引入） |
| `npm run audit`（架构） | PASS |
| `npm test`（Node） | 627 项：625 pass / 0 fail / 2 skipped（既有的 `P2-1 budget fixture`、`FIX2 replay fixture` 夹具跳过） |
| `npm run test:ui`（Jest） | 33 suites / 318 tests 全部 PASS |
| `npm run scan:secrets` | PASS |
| `npm run audit:bundle`（生产 Metro bundle 检查，非 APK 构建） | PASS |
| `git diff --check` | PASS |

过程说明：调度器第一版在全量 Node 测试中出现 6 项失败（顺序调用时拿到旧 Promise，即第 4 节的清理时机竞态）。根因已修复，没有删除或放宽任何既有测试。

<a id="report-recognitionp1fixreport-10-未验证-unverified"></a>
### 10. 未验证（UNVERIFIED）

- 真机：Android 上的连续拍照 / 追加 / 纠正、进程被杀后恢复、全屏识别页的状态切换。
- 真实 DeepSeek：说明文字对识别结果的实际影响、真实网络下的并发时序与计费。
- `useJobQueue` 两层串行（hook `chain` + jobRunner 队列）在真机 UI 上的表现；单元测试只覆盖 jobRunner 层，UI 测试对 jobRunner 是 mock。
- 从旧版本数据库升级后，旧的已授权（额度 3）任务的行为：自动触发仍是 `localOnly`，理论上不会发送，但未在真机验证。

<a id="report-recognitionp1fixreport-11-剩余风险"></a>
### 11. 剩余风险

1. 队列在内存中：进程被杀时排队中的任务不会自动续跑，需要用户点「重试识别」。这是有意的保守设计，但用户可能以为会自动完成。
2. 非定向运行在结果返回前的极短窗口内被再次触发时，仍沿用旧的 `rerunRequested` 语义。生产中没有非定向发送路径，影响限于内部页面。
3. `mealAppend` 三个旧授权方法仍在源码中（PARTIAL），后续可在重写安全测试夹具时一并删除。
4. 单照片纠正文字不显示在详情页（与多照片一致），用户无法回看自己输入过的说明。
5. P1-03 不去重会让换角度补拍时热量翻倍，这是产品已接受的行为，需在用户文档或界面中说明。
6. 工作区仍有本轮之前就存在的 `MealResultScreen.tsx` 未提交修改，构建前需要决定是否一并提交。

<a id="report-recognitionp1fixreport-12-是否建议进入-apk-构建阶段"></a>
### 12. 是否建议进入 APK 构建阶段

**有条件建议**：P1-01、P1-02 已修复，自动化门禁全部通过。建议先完成以下事项，再从**干净的 Git HEAD** 构建（同时满足 P1-04 的要求）：

1. 代码审查本轮 diff（重点是 `jobRunner.ts` 调度与 `claimNextJob` 的说明来源）。
2. 决定如何处理工作区中既有的 `MealResultScreen.tsx` 修改，然后提交。
3. 构建后用单次请求包、已验证 Key 做最小真机样本：连拍两张、单照片纠正「这是一碗螺蛳粉」、追加同一盘菜各一次。

本轮按要求在此停止，未进入构建。

---

<a id="report-recognitionp1secondreview"></a>
## 轻食记 0.3.15 — 第一轮修复后独立复核（第二轮审查）

<a id="report-recognitionp1secondreview-轻食记-0-3-15-第一轮修复后独立复核-第二轮审查"></a>

- 日期：2026-11-10
- 审查对象：`docs/reports/RECOGNITION_P1_FIX_REPORT.md` 与当前工作区的实际代码
- 本轮约束：未修改任何生产代码，未创建 Git 提交，未构建 APK，未发送真实 DeepSeek 请求，未触碰真实 SQLite（全部使用 Mock fetch 与临时数据库）。
- 本轮只新增了测试文件（见第 5 节）。

<a id="report-recognitionp1secondreview-最终结论-conditional"></a>
### 最终结论：**CONDITIONAL**

P1-01、P1-02 的修复经独立追踪与新增测试验证成立，未发现阻断问题，也没有引入新的并发竞态。允许进入 Git 提交阶段；进入 APK 构建前需先满足第 10 节的 3 项条件（主要是产品文案与一处既有未提交改动的处理，不涉及逻辑缺陷）。

<a id="report-recognitionp1secondreview-1-修复版本与-git-基线"></a>
### 1. 修复版本与 Git 基线

| 项 | 值 |
|---|---|
| HEAD | `d5737978cf131a597d3f799f7e4f2f70a022fcc4`（`Unify photo recognition and enable direct requests`），与上一轮一致 |
| 分支 | `master` |
| 版本 | `0.3.15 / versionCode 31`（本轮未改） |
| `git diff --check` | 无问题 |
| 修复版代码状态 | 全部为**未提交**的工作区修改 |

<a id="report-recognitionp1secondreview-2-p1-01-独立复核-单照片纠正说明-通过"></a>
### 2. P1-01 独立复核（单照片纠正说明）— 通过

调用链逐段核对：

`MealResultScreen.doCorrect`（`hint = description.trim()`，空则不触发）→ `MealRoute.onCorrect`（先消费一次性点击锁）→ `MealRoute.start`（`description !== undefined` 时一定新建 jobId）→ `queueMealCorrection`（单照片分支把说明写入 `ai_jobs.result_json.task_description`）→ `claimNextJob`（`taskDescriptionOf(result_json) || m.user_description`）→ `buildVisionRequestBody`（拼入「用户补充线索：…」）。

| 复核点 | 结论 |
|---|---|
| 单照片说明稳定进入请求体 | 通过。Node 测试与真实 UI 测试都在 Mock 请求体里看到完整文本 |
| 多照片纠正 | 通过。仍走 `replace_photo:v1:correction` 分支，只用任务级说明，代码路径未改 |
| 连续纠正互不污染 | 通过。每个任务带自己的 `task_description`，不写整餐字段；UI 连续纠正（螺蛳粉 → 牛肉面）第二次请求不含「螺蛳粉」 |
| `task_description` 被其他 JSON 处理覆盖 | 未发现。`completeJob` 用 `{...旧 result_json, ...识别结果}` 合并，识别结果不含该键；`failJob` 不改 `result_json`；`mealTaskPrivacy` 只清理已删除餐食的任务文本 |
| 带 `task_description` 的普通任务结果能否被下游解析 | 通过。完成后 `findMealRecord`、`loadDashboard` 均正常读取（R2-7） |
| 说明为空是否用到不相关历史说明 | 不会带入**其他纠正任务**的文字。但会回退到整餐 `meals.user_description`（修复前就是这个语义）。当前 UI 已不会写该字段，只有旧版本数据会触发，见新发现 N6（Low） |
| 失败保留原营养与摄入比例 | 通过（上一轮测试 + 本轮复核）。`failJob` 不动 food_items / revision |

<a id="report-recognitionp1secondreview-3-p1-02-独立复核-串行任务调度-通过"></a>
### 3. P1-02 独立复核（串行任务调度）— 通过

代码层面：`runPendingJobs` 把定向任务放入 `tail` 串行链；`targetRuns` 按 jobId 合并；`enqueue` 的 `settle` 在结果交给调用方**之前**清理 Map；`tail = run.catch(...)` 隔离失败。

| 要求 | 结果 | 证据 |
|---|---|---|
| A 在执行时提交 B，B 排队 | 通过 | 上轮测试 + 真实 UI 并发测试 |
| 三个 jobId 连续提交不丢失 | 通过 | 上轮测试 |
| 同一 jobId 并发（含排队中）只发一次 | 通过 | 上轮测试 + R2-6（排队中重复触发，返回同一个 Promise，请求数 1） |
| A 失败 / 抛异常不阻塞 B | 通过 | 上轮测试 + R2-5（中间夹一个不存在的 jobId，rejected 后 B 仍完成） |
| A 被取消不阻塞 B，A 不被重发 | 通过 | R2-4：A 的 signal 中止 → A 为 `delivery_uncertain`，B 正常发送，后续恢复触发不重发 A |
| 排队期间 Key 被删除，B 不绕过检查 | 通过 | R2-1：B 返回 `no_key`，0 次授权，状态仍为 `queued` |
| 排队期间 Key 被暂停（A 返回 401），B 不发送 | 通过 | R2-2：B 返回 `key_paused`，请求数 1，无授权 |
| 排队期间进入数据清除，B 不发送 | 通过 | R2-3：B 返回 `busy` |
| 排队期间任务被取消，B 不继续 | 通过 | 上轮测试（`cancelled`，无授权） |
| 完成后立即主动重试，不收到旧 Promise | 通过 | 上轮测试；`settle` 先于结果交付 |
| `targetRuns` / `tail` 无永久等待、残留、循环依赖 | 通过 | `tail` 单向链，无自引用；R2-5：全部结束后 `isQueueRunActive()` 为 false，新任务 1 秒内完成；真实请求有 60s 默认超时（`DEFAULT_TIMEOUT_MS`），不会无限占住队列 |
| `delivery_uncertain` 不自动再次请求 | 通过 | R2-4、上轮测试 |
| 进程被杀后 SQLite 任务保留，恢复保守 | 通过 | 上轮测试：自动触发全部 `localOnly`，不发送；用户主动启动后只发一次 |

<a id="report-recognitionp1secondreview-4-两层串行队列是否安全-安全-但属冗余"></a>
### 4. 两层串行队列是否安全 — 安全，但属冗余

两层：`useJobQueue` 的 `chain`（按 jobId 去重 + 串行）和 `jobRunner` 的 `tail`（串行 + 按 jobId 合并）。

- **不会死锁**：hook 的 `chain.current = task.catch(...)` 与 jobRunner 的 `tail` 都是单向链；hook 层先排队，同一时刻最多一个任务进入 jobRunner，因此 jobRunner 层在 hook 路径下实际不会排队，只保护其他直接调用者（如 `NativeTestScreen`、测试）。
- **归属正确**：`onRecordsChanged` 带 `mealId`，且校验 `abortRef.current === controller`，B 的刷新不会落到 A 的页面上。
- **UI 层还有一道闸**：详情页的「开始识别 / 重新识别 / 添加照片」在全局 `running` 为真时被禁用。并发只会从「拍照 / 相册」入口发生，真实 UI 测试走的就是这条路径（见第 5 节）。
- 观察到的小问题均不在本轮引入范围内，见 N3、N4（Low）。

<a id="report-recognitionp1secondreview-5-ui-到任务调度的集成测试结果"></a>
### 5. UI 到任务调度的集成测试结果

新增（均为 Mock fetch + 临时 SQLite）：

| 文件 | 内容 | 结果 |
|---|---|---|
| `__tests__/ui/recognition-ui-to-queue.test.tsx` | **真实** `App` → 真实 `MealResultScreen` / `MealRoute` / `useJobQueue` / `jobRunner` / 仓储，只 mock 原生模块、相机屏、fetch（2 项） | 2/2 通过 |
| `__tests__/recognition-p1-second-review.test.ts` | 调度器在排队期间环境变化的场景 + P1-01 下游读取（8 项） | 8/8 通过 |

真实 UI 测试明细：
1. 相册选图 → 识别完成 → 打开餐食 → 点「不对？补充说明」→ 输入「这是一碗螺蛳粉」→ 点「重新识别」：全程**没有**「确认费用并识别」或「重新识别这份餐食？」弹窗；第 2 次请求体含「用户补充线索：这是一碗螺蛳粉」；任务完成后再次纠正为「这是一碗牛肉面」，第 3 次请求体含牛肉面且不含「螺蛳粉」；总请求数 3，无额外请求。
2. 餐食 A 用「开始识别」启动并悬挂 → 显示全屏「AI 正在识别这张照片」→ 返回首页 → 相册选 B：B 的任务已保存但请求数仍为 1；释放 A 后 B 自动执行；两个任务都 `completed`，A 食物「米饭」、B 食物「面条」，不串写，总请求数 2。

另一个发现：我最初想通过详情页给 B 点「开始识别」来制造并发，结果按钮在 A 运行期间被 `running` 禁用。这是预期的 UI 保护，因此测试改用拍照 / 相册入口。

<a id="report-recognitionp1secondreview-6-p2-02-遗留代码的实际风险-无运行风险-允许保留"></a>
### 6. P2-02 遗留代码的实际风险 — 无运行风险，允许保留

核查 `mealAppend.ts` 的 `authorizeRetryJob` / `authorizeAppendJob` / `queueCorrection`：

- `src/` 中的调用：只有 `MealRoute.tsx:123` 使用 `append.resolvePendingAppend`；三个旧方法**没有任何生产调用方**。
- 不会触发弹窗：`AppendRecognitionScreen`、`useRecognitionConsent` 已删除，`src/` 中也没有其他组件调用这些方法。
- 只被 3 个测试文件使用：`meal-append-use-cases.test.tsx`、`single-request-mode.test.ts`、`ui/meal-completion-app.test.tsx`。
- 结论：不构成运行风险；按要求不重写那约 25 处安全测试。文件头注释已说明不得重新接入 UI。

<a id="report-recognitionp1secondreview-7-mealresultscreen-tsx-的独立修改审查"></a>
### 7. `MealResultScreen.tsx` 的独立修改审查

该文件的未提交修改**早于本次修复会话**（文件时间 11 月 9 日 22:04，HEAD 提交于 21:54，所以 21:52 构建的 APK 也不包含它）。本轮修复未触碰它。具体内容：

1. **删除** `{meal?.nutrition ? <Text style={note}>AI 估算，实际摄入可能随份量和做法变化。</Text> : null}`。
2. 字重调整：「食物列表」「餐次」标题 700 → 800，`mealName` 700 → 800，`foodName` 600 → 700。

审查意见：
- 与本轮 P1/P2 修复**无冲突**（不同区域，没有重叠行）；类型检查、Jest 全绿，且没有测试依赖被删除的那句话。
- 字重调整是纯视觉改动，风险低。
- **删除「AI 估算，实际摄入可能随份量和做法变化。」需要产品确认**：`src/` 中已经没有其他位置出现这类「AI 估算」声明（其余只有按条件出现的「粗略估算」提示）。结果页对健康 / 营养数据不再有常驻的估算免责说明。如果是有意为之（例如改由别处承担），可以提交；如果是误删，应恢复。
- 建议**单独一个提交**，不与识别修复混在一起，便于回退。我没有修改或丢弃它。

<a id="report-recognitionp1secondreview-8-当前未提交文件清单"></a>
### 8. 当前未提交文件清单

修改：
- `health-ai-app/src/application/jobRunner.ts`
- `health-ai-app/src/application/mealAppend.ts`（仅注释）
- `health-ai-app/src/features/meals/consentCopy.ts`
- `health-ai-app/src/features/meals/MealResultScreen.tsx`（**既有改动，非本轮修复**）
- `health-ai-app/src/infrastructure/persistence/mealRepository.ts`
- `health-ai-app/__tests__/ai-key-presentation.test.ts`
- `health-ai-app/__tests__/single-request-mode.test.ts`
- `health-ai-app/__tests__/ui/meal-result-slot.test.tsx`

删除：
- `health-ai-app/src/features/meals/AppendRecognitionScreen.tsx`
- `health-ai-app/src/features/meals/useRecognitionConsent.ts`

新增未跟踪：
- `health-ai-app/__tests__/recognition-p1-fix.test.ts`（第一轮）
- `health-ai-app/__tests__/recognition-p1-second-review.test.ts`（本轮）
- `health-ai-app/__tests__/ui/recognition-ui-to-queue.test.tsx`（本轮）
- `docs/reports/RECOGNITION_P1_FIX_REPORT.md`、`docs/reports/RECOGNITION_P1_SECOND_REVIEW.md`
- 既有未跟踪：`CLAUDE.md`、`.workbuddy/`、`docs/reports/` 下其他报告与 `assets/`、`health-ai-app/artifacts/`（含历史 APK，未动）

<a id="report-recognitionp1secondreview-9-新发现的问题及严重等级"></a>
### 9. 新发现的问题及严重等级

没有 Blocker / High。

| 编号 | 等级 | 问题 | 建议 |
|---|---|---|---|
| N1 | **Medium**（文案一致性） | 详情页对「已排队但未授权」的任务仍显示旧授权措辞：「这张照片尚未确认当前 Key 的费用，不会自动发送。」「已用完允许的请求次数，请重新确认。」「已确认费用，等待符合条件时识别。」（`MealResultScreen.tsx:403-404`）。按钮「开始识别」已是直接发起、没有弹窗，所以行为正确，但文案暗示还存在逐次费用确认，与产品决策不符 | 改为中性文案，如「照片已保存，点击「开始识别」发送给 DeepSeek」；同步更新引用这些文案的测试 |
| N2 | **Medium**（产品确认） | `MealResultScreen.tsx` 既有未提交改动删除了唯一的「AI 估算，实际摄入可能随份量和做法变化。」说明 | 向产品确认；单独提交或恢复 |
| N3 | Low | hook 在**入队时**就把 `operations[B]` 设为 `running`，B 排队等待 A 时，进度页已显示「AI 正在识别这张照片」，而实际尚未发送 | 可接受；若在意，可单独引入 `queued` 状态 |
| N4 | Low（既有，非本轮引入） | `useJobQueue` 的 `joined` 逻辑：如果本地恢复触发（无 jobId）正在跑，此时开始的定向任务会共用 controller；本地恢复结束时会把 `abortRef` 置空并 `setRunning(false)`，定向请求在途期间 `running` 为假，「取消」失效，按钮短暂可点 | 后续单独处理；本轮不阻断 |
| N5 | Low | 定向任务遇到 `completed` / `processing` 状态时现在静默返回 `done`（processed 0），而修复前 `authorizeJobs` 会抛「任务已变化」。`processing` 状态的残留任务要等租约过期才会被恢复 | 可接受；与修复前同样要等租约恢复 |
| N6 | Low | 空说明重新识别会回退到旧版本遗留的 `meals.user_description`（R2-8 已用测试固定该行为）；当前 UI 已不再写该字段 | 保持；如要彻底隔离，可在空说明时显式不用整餐说明 |

此外，上一轮报告中的各项陈述（测试数量、PARTIAL 范围、剩余风险）经抽查与实际代码和测试结果一致；唯一需要补充的是 N1（上一轮只提到旧弹窗已清理，没有指出这几行遗留措辞）。

<a id="report-recognitionp1secondreview-10-是否允许进入-git-提交和-apk-构建阶段"></a>
### 10. 是否允许进入 Git 提交和 APK 构建阶段

| 阶段 | 结论 |
|---|---|
| **Git 提交** | **允许**。建议拆成 3 个提交：① P1-01 / P1-02 / P2 修复及其测试；② 新增的两轮复核测试；③ `MealResultScreen.tsx` 的既有改动（待 N2 确认） |
| **APK 构建** | **有条件允许**，先满足：<br>1. 在干净的 Git HEAD（所有改动已提交、`git status` 干净）上构建，避免重蹈 P1-04；<br>2. 处理 N2：确认或恢复「AI 估算」免责说明；<br>3. 决定 N1 是随本次构建修，还是接受并记入已知问题 |

<a id="report-recognitionp1secondreview-本轮验证汇总"></a>
### 本轮验证汇总

| 检查 | 结果 |
|---|---|
| `npm run typecheck` | PASS（新测试的 3 处类型错误已修正后复跑通过） |
| `npm run lint` | PASS（0 error；1 个既有 warning，在 `records-injection.test.tsx`） |
| `npm run audit` | PASS |
| `npm test`（Node） | 635 项：633 pass / 0 fail / 2 skipped（既有夹具跳过） |
| `npm run test:ui`（Jest） | 34 suites / 320 tests 全部 PASS |
| `git diff --check` | PASS |

未验证（UNVERIFIED）：Android 真机上的连续拍照 / 追加 / 纠正与进程被杀恢复，以及真实 DeepSeek 下说明文字对识别结果的影响。本轮已按要求停止，未执行任何构建或发布。
