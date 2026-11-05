# v12 真机反馈修订报告

日期：2026-11-02  
范围：Expo 58 / React Native Android；只改 JS/TS、`app.json`、测试和 v12 设计证据。没有重建原生包。

## 改动

### 1. 相机扫描框圆角遮罩

- [MealCameraScreen.tsx](../../../../src/features/meals/MealCameraScreen.tsx)：遮罩改为 `react-native-svg` evenodd Path，镂空圆角半径 20，与白色角标半径一致；扫描框设 `overflow: hidden` 和同半径，扫描线裁切在框内。
- [camera-frame.test.ts](../../../../__tests__/camera-frame.test.ts)：覆盖 evenodd 镂空、半径、裁切和旧直角遮罩移除。
- 浏览器预览用合成纯色镜头底图显出遮罩对比；不代表相机或用户照片。

### 2. AI 与 Key 测试失败根因与修复

**根因是开发包身份被生产请求门禁误拦截。** Android debug 配置在 [build.gradle](../../../../android/app/build.gradle#L108) 为包名加 `.dev`，所以真机开发包身份是 `com.aihealth.mvp.dev`。Metro 的普通应用 bundle 会把门禁解析到 [productionTransportGate.ts](../../../../src/infrastructure/deepseek/productionTransportGate.ts#L5)，原代码只放行 `com.aihealth.mvp`。应用在 [composition.ts](../../../../src/bootstrap/composition.ts#L18) 用原生包名初始化门禁，开发包于是得到 `fetchImpl = null`，请求在客户端 [client.ts](../../../../src/infrastructure/deepseek/client.ts#L67) 的 `fetch` 之前结束，返回 `httpStatus: null`、`errorClass: bad_request`。原有错误映射在 [keySetup.ts](../../../../src/application/keySetup.ts#L47) 把 `bad_request` 显示成“请求配置需要检查”，因此表面提示像 endpoint 或 body 错误，实际没有发出网络请求。

排查排除了错误 endpoint、model、请求格式、权限和开发包 mock 路由：

- 请求常量为 `https://api.deepseek.com/chat/completions`、`deepseek-flash`，见 [config.ts](../../../../src/infrastructure/deepseek/config.ts#L7)。测试请求体使用 chat-completions 视觉格式：system 文本消息、user 文本和 `image_url` data URL、`stream:false`、`thinking.type=disabled`，见 [visionRequest.ts](../../../../src/infrastructure/deepseek/visionRequest.ts#L37)。官方文档也列出此视觉 endpoint 和 model：[视觉输入](https://api-docs.deepseek.com/zh-cn/guides/vision/)、[Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion/)。
- Header 为 `Content-Type: application/json`、`Accept: application/json`、`Authorization: Bearer …`；Key 测试超时 30 秒，见 [client.ts](../../../../src/infrastructure/deepseek/client.ts#L84) 和 [keySetup.ts](../../../../src/application/keySetup.ts#L23)。应用原生 Manifest 已包含 `INTERNET` 权限：[AndroidManifest.xml](../../../../android/app/src/main/AndroidManifest.xml#L4)。`app.config.cjs` 没有给普通开发包覆盖 endpoint 的逻辑；[metro.config.js](../../../../metro.config.js#L5) 仅对 native-test 构建切换隔离 resolver，普通开发包并未走 mock。
- 用明显无效的假 Key 和内置测试图请求配置的 DeepSeek endpoint 得到 **HTTP 401，认证失败**。这证明请求抵达 endpoint 并进入认证响应；它不证明真实 Key 可用，也不单独证明服务端接受了完整视觉 body。未使用用户手机中的 Key。
- 允许的只读设备日志命令返回 `- waiting for device -`，当时 adb 未提供该设备的 logcat 行。因此报告不把缺失的设备日志当成网络证据；主证据是代码门禁和假 Key endpoint 响应。

修复内容：

- [productionTransportGate.ts](../../../../src/infrastructure/deepseek/productionTransportGate.ts#L5) 只额外允许正式包 `com.aihealth.mvp` 和开发包 `com.aihealth.mvp.dev`；隔离 native-test 与未知包仍拒绝真实网络。
- [client.ts](../../../../src/infrastructure/deepseek/client.ts#L33) 为本地门禁结果加 `transportBlocked` 标记；[keySetup.ts](../../../../src/application/keySetup.ts#L70) 保留本地阻断原因供界面展示，避免继续把“未发出请求”误说成远端请求配置错误。
- 新增 [keyNotice.ts](../../../../src/features/me/keyNotice.ts)：失败提示根据新建、替换、重测显示对应状态；[AiKeyScreen.tsx](../../../../src/features/me/AiKeyScreen.tsx#L103) 在有本次结果时隐藏重复的未验证/暂停状态提示。费用确认与保存/替换顺序没有改动。
- [deepseek.test.ts](../../../../__tests__/deepseek.test.ts)、[keySetup.test.ts](../../../../__tests__/keySetup.test.ts)、[native-test-build.test.ts](../../../../__tests__/native-test-build.test.ts)、[ai-key-presentation.test.ts](../../../../__tests__/ai-key-presentation.test.ts) 覆盖门禁、根因错误区分、包身份隔离和单条状态提示。

**真机复核方法：** 在当前开发包重新载入 Metro 提供的 JS bundle，进入「AI 与 Key」点「重新测试」，在确认框明确同意后观察状态。当前改动是 JS/TS 修复，不要求重建原生包；测试请求会使用应用内置测试图，仍可能按 DeepSeek 账户计费。成功应显示「已验证」；失败则应显示实际认证、网络、超时等结果，而不再显示本地门禁伪装出的配置错误。排队照片仍需逐张确认费用。`launchMode` 配置要等之后构建 dev client 才会进入原生包，本轮没有重建。

### 3. 精简说明文字并集中隐私披露

- [BodyRuler.tsx](../../../../src/features/health/BodyRuler.tsx)：移除可见操作说明和身高 `100–250 cm` 范围提示，保留屏幕阅读器操作说明。
- [ProfileWizardStep.tsx](../../../../src/features/health/ProfileWizardStep.tsx)：删除“男性参数/女性参数”、研究参数说明、能量公式适用范围说明；性别选项改为“男/女”。
- [HealthProfileScreen.tsx](../../../../src/features/health/HealthProfileScreen.tsx) 与 [ProfileSummary.tsx](../../../../src/features/health/ProfileSummary.tsx)：删除步骤副标题和重复档案小字；移除“仅保存档案”入口，见第 6 项。保存/确认逻辑保留。
- [AiKeyScreen.tsx](../../../../src/features/me/AiKeyScreen.tsx)：移除页面常驻费用、SecureStore、删除行为说明；保留会产生费用的测试确认框和删除确认框及其操作。
- [StaticScreens.tsx](../../../../src/features/me/StaticScreens.tsx)：从欢迎页和“我的”页移除重复隐私说明；在“隐私说明”集中保留本地存储/卸载损失、无账号和自有服务器、照片发送对象、测试图与费用、重试和不确定请求的重复计费风险、逐餐费用授权、Key 安全存储和删除效果、餐食删除范围与不可撤销、已发送请求仍可能继续处理、识别不是实测或诊断、DeepSeek 隐私政策。
- [DietSummary.tsx](../../../../src/features/records/DietSummary.tsx)、[MealResultScreen.tsx](../../../../src/features/meals/MealResultScreen.tsx)、[mealStatus.ts](../../../../src/features/meals/mealStatus.ts)：移除重复的“估算而非实测”及内部快照说明，统一由隐私页说明；实际餐食状态和缺少营养快照状态不变。
- [WeightTrendScreen.tsx](../../../../src/features/weight/WeightTrendScreen.tsx)：移除重复 BMI 标准/身高脚注；[nutritionPlan.ts](../../../../src/domain/health/nutritionPlan.ts) 将范围校验错误改为简短提示，校验规则不变。

费用同意按钮、确认时机和取消行为未变。合规/隐私信息从页面常驻小字迁至隐私说明页；需要用户确认的 Key 测试、Key 删除和照片识别说明仍留在各自确认框中。

### 4. 引导第 3 步 BMI 预览

- [ProfileWizardStep.tsx](../../../../src/features/health/ProfileWizardStep.tsx#L41)：体重卡下方新增只读 BMI 卡，调用现有 [bmi.ts](../../../../src/domain/health/bmi.ts) 中国成人分类、色带和指针位置；显示一位小数、分类、四色分段条和指针。数据缺失或无效时显示“—”且无指针。没有新增 BMI/体脂输入或适用范围选项，也不写入数据库。
- [profile-wizard.test.ts](../../../../__tests__/profile-wizard.test.ts)：检查共用 BMI 逻辑、Step 5 保存接线和数据库 schema 版本不变。

### 5. 引导第 1 步性别选项

- [ProfileWizardStep.tsx](../../../../src/features/health/ProfileWizardStep.tsx#L12)：男/女卡使用蓝色 ♂、粉色 ♀ SVG 符号，浅色圆底、粗圆端线条和对应选中边框；“不适用 / 暂不提供”保留。

### 6. 引导第 5 步保存入口

- [HealthProfileScreen.tsx](../../../../src/features/health/HealthProfileScreen.tsx#L143)：删除“仅保存档案”，只保留“保存并预览参考目标”。此按钮仍走原 `save(draftAssessment.kind === 'eligible')`，保存档案和符合条件时预览目标的既有流程未改。
- [profile-wizard.test.ts](../../../../__tests__/profile-wizard.test.ts#L87) 校验唯一入口和原保存调用仍在。

### 7. dev client 启动模式

- [app.json](../../../../app.json#L33)：增加 `expo-dev-client` 插件配置 `launchMode: "most-recent"`。仅改配置，未重建。

## 删除 / 迁移文字清单

| 页面或位置 | 删除的说明 | 去向 |
|---|---|---|
| 身高/体重步骤 | “用于估算静息能量”“用于按年龄选择适用范围”、刻度操作提示、`100–250 cm` 范围文字、研究参数和能量公式适用性说明 | 纯操作/适用范围提示不再显示；必要隐私和估算披露在隐私说明页 |
| 档案与目标 | 重复步骤副标题和档案脚注，包括保存档案不自动覆盖已确认目标的静态说明 | 删除重复脚注；保存与目标确认状态仍按原流程反馈 |
| AI 与 Key | 页面常驻费用、存储方式、删除 Key 后果说明 | 移至隐私说明；费用测试和删除的确认框保留 |
| 欢迎、“我的” | 重复的本地数据/隐私介绍 | 移至隐私说明 |
| 饮食记录、餐食结果、任务状态 | 重复的“估算不是实测”和内部营养快照解释 | 移至隐私说明；餐食状态保留 |
| 体重趋势 | 重复 BMI 标准与身高脚注 | BMI 分类仍在图表/预览中体现；身高缺失不补造 |
| 身高范围错误 | 具体范围错误文案 | 改为简短“请检查身高。”，底层范围校验不变 |

## 截图与验证

Playwright 视口为 **390×844、deviceScaleFactor 2**。预览使用 `/tmp/oura-review` 隔离 harness、内存数据库 fixture、合成 Key 和模拟 HTTP 失败；没有访问用户 SecureStore、真实餐食或 DeepSeek 真实 Key。

- [相机扫描框](screenshots/01-camera.png) · [圆角特写](screenshots/02-camera-corner-detail.png)
- [AI 与 Key 单条失败提示](screenshots/03-ai-key-failed.png) · [隐私说明](screenshots/04-privacy.png)
- [引导第 1 步](screenshots/05-onboarding-step1.png) · [女选中态](screenshots/06-onboarding-step1-female-selected.png)
- [引导第 2 步](screenshots/07-onboarding-step2.png) · [引导第 3 步 BMI 有值](screenshots/08-onboarding-step3-bmi.png) · [引导第 5 步](screenshots/09-onboarding-step5.png)
- [截图检查结果](screenshots/checks.json) · [Playwright capture 脚本](evidence/capture-v12.cjs)

`npm run verify` **通过**：typecheck、lint、292 项测试（292 通过，0 失败）和 secret scan（扫描 530 个文件，未发现疑似真实 DeepSeek Key）。完整输出保存在 [verify.log](evidence/verify.log)。

未改数据库结构、仓储格式或存储顺序。没有运行 adb 交互、没有访问正式版包、没有使用真实 Key；没有重建原生包。根目录 `android/` 未修改。

### 8. 相机提示移到扫描框下方

- [MealCameraScreen.tsx](../../../../src/features/meals/MealCameraScreen.tsx)：将扫描框和“把食物放在框内”提示放进同一垂直列，提示使用 `marginTop: 24`，因此以扫描框及四角标的实际外缘为基准。移除原先相对屏幕高度的 `top: '67%'` 定位。
- 扫描框列通过 `onLayout` 记录实际原点，SVG 遮罩镂空使用测得的位置，框与遮罩在列居中、屏幕重排时保持对齐。
- [cameraLayout.ts](../../../../src/features/meals/cameraLayout.ts) 抽出自适应尺寸纯函数；框保持最大 280dp，并受可用宽度与屏幕高度限制。 [camera-frame.test.ts](../../../../__tests__/camera-frame.test.ts) 覆盖 640、740、844、915dp 高度及 360dp 宽屏，检查 24dp 提示间距和框缩放。
- `/tmp/oura-review` 的 8089 Web harness 使用 Playwright、deviceScaleFactor 2 复核实际布局。390×844、390×740、390×915、360×640 四种视口中，提示均距框 24dp；提示距快门区依次为 183.5、131.5、219、99.9dp。360×640 的扫描框收缩到 243.2dp，四种尺寸均无框、角标、快门重叠。
- [390×844 相机页](screenshots/01-camera.png) · [360×640 相机页](screenshots/10-camera-360x640.png)。画面底图是预览用合成相机背景，不代表真实相机图像。
- 本轮 `npm run verify` 通过：typecheck、lint、293 项测试（293 通过，0 失败）和 secret scan（扫描 532 个文件，未发现疑似真实 DeepSeek Key）。布局 detector 无发现。
