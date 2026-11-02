# Orea v8.2 刻度尺小修报告

日期：2026-11-02。基线分支：`ui/orea-redesign`，提交：`13111c2`（v8.1）。

## 修改内容

- `BodyRuler.tsx` 使用已有 `react-native-svg` 的 `LinearGradient`、`Stop` 和 `Rect`，在可视区左右各叠加 **24dp** 白色至透明渐隐层，覆盖完整 62dp 刻度区，刻度线和数字共同淡出。渐隐层不拦截触摸、不参与读屏；每个实例使用独立渐变 ID，Web 和原生共用实现。
- 标签通过隐藏的 React Native `Text` 按相同 Nunito 字体、600 字重、13dp 字号实测宽度；字体加载后重新测量，未完成测量的标签暂不显示。隐藏测量文字不参与读屏或交互。
- 标签中心在可视区的位置为 `可视宽度/2 + 刻度内容位置 - 实际滚动偏移`。仅当 `中心 - 标签宽度/2 >= 0` 且 `中心 + 标签宽度/2 <= 可视宽度` 时渲染；24dp 遮罩不放宽可见性边界。每次滚动和宽度变化均更新判断。
- 虚拟刻度 SVG 左侧增加 32dp 绘制余量，并同步平移刻度坐标，避免量程最小值标签被 SVG 自身边界裁掉；滚动内容宽度、刻度间距和吸附步长保持原样。
- `rulerMath.ts` 新增纯展示函数 `formatRulerLabel`：整数显示 `60 / 65 / 70`，非整数如 `62.5` 保留一位小数。大数字仍沿用原 `formatBodyMeasurement`，显示 `65.5 kg`、`81.0 kg`。

## 测试及验证

- `__tests__/onboarding-ruler.test.ts` 新增两项测试，覆盖不同标签实测宽度、272／302dp 可视区、左右恰好完整可见、越界 0.01dp、中心在区外、标签比可视区宽、无效或尚未测量的宽度；覆盖整数体重标签、半公斤标签，以及大数字一位小数展示。原有模型、解析、存储精度和步进测试保留。
- **`npm run verify` 通过**：TypeScript、ESLint、268 项测试（268 成功，0 失败）、密钥扫描。见 [verify.log](verify.log)。
- `git diff --check` 通过，未执行 git 写命令。
- 预览目录为 `/tmp/oura-review`。最终截图前结束 Expo，删除项目与预览目录的 `.expo`、`node_modules/.cache`，以及 `$TMPDIR/metro-*`、`$TMPDIR/haste-map-*`，再执行 `npx expo start --web --clear --port 8089`。见 [缓存清理记录](cache-clean.log) 和 [Expo 日志](expo.log)，后者确认 `Bundler cache is empty, rebuilding`。
- 两个实现文件与预览副本逐字节一致，见 [SHA256 记录](preview-source-checks.json)。
- Playwright 使用系统 Google Chrome headless，390×844／360×844，DSF 2。正常值由体重 64 经 **36px 横向滚动**变为 65.5，身高为 172。
- 浏览器使用 SVG 文字实际 DOM 边界核对每个已渲染标签，均完整落在可视区内；同时核对两端 24dp 遮罩、刻度标签无 `.0`。额外覆盖 360 宽的多组中间滚动偏移，以及 100／25、250／350 两端量程。全部断言通过，未捕获页面运行异常。见 [运行检查结果](screenshots/checks.json)。
- 旧值使用仅供预览的内存 SQLite 桥接和原 repository：180.56789／81.2 显示为 181／81.0，读取存储仍为原始值。没有访问用户应用数据、调用 AI 或申请权限。
- 原生使用相同 SVG 和 React Native 布局 API；本轮未运行原生模拟器，原生实际显示尚未实机验证。Expo Web 仍有既有 SVG `accessible=false` 属性提示及 Animated 原生驱动回退 JS 提示。

## 逐张截图检查

以下三张最终截图均已打开检查：两端没有裁半标签，刻度与边缘数字自然淡入白色卡片，指针、大数字与底部按钮正常。

| 截图 | 尺寸与结果 |
| --- | --- |
| [08-onboarding-03-body-scrolled.png](screenshots/08-onboarding-03-body-scrolled.png) | 390×844，导出780×1688；172 cm／65.5 kg；体重标签60、65、70，左侧60随刻度一起渐隐 |
| [08-onboarding-03c-legacy-rounded.png](screenshots/08-onboarding-03c-legacy-rounded.png) | 390×844，导出780×1688；181 cm／81.0 kg；身高左侧170自然渐隐，体重标签80、85完整 |
| [08-onboarding-03-body-360.png](screenshots/08-onboarding-03-body-360.png) | 360×844，导出720×1688；172 cm／65.5 kg；左侧60因不能完整容纳而不渲染，65、70完整 |

## 范围约束

仅修改刻度尺展示、相关纯展示函数和测试，并新增本报告及验证产物。未修改数据模型、存储、校验、保存逻辑、AI 调用、权限与费用同意流程；未新增依赖。未触碰 `../docs/design/round-5/`、`WAVE1_021_INTEGRATION_BUILD_REPORT.md`、`docs/integration-021/`。
