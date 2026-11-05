# Orea v13 真机反馈修复报告

日期：2026-11-02 · 分支：`ui/orea-redesign`

## 完成项

1. **识别结果与餐食详情**：移除份量核对、份量范围、快照待生成、营养待完善和导入时间提示。食物项现在显示名称、单点估算份量和 kcal；页首显示总 kcal 与蛋白质、脂肪、碳水。点估算沿用现有 `food_items` 营养快照结构。
2. **营养计算与统计**：把提示版本升为 `m0-food-v2`。DeepSeek 同次响应必须给每种食物的点份量、kcal、蛋白质、脂肪、碳水；解析器拒绝不完整字段并限制异常值。`completeJob()` 将结果写入同一餐的当前 revision 快照，`loadDashboard()` 从这些快照汇总总 kcal 和三宏量，因此会进入首页与饮食页今日统计。旧记录缺营养快照时显示“可重新识别”，不补猜测值。
3. **补充说明与重新识别**：食物列表下增加铅笔文字入口；白色底部弹窗展示可点击的已识别食物 chip、多行输入和“重新识别”。Chip 点击会把名称填入输入框。重新识别前沿用费用确认路径，确认文案只有一句；描述写入同一 `meals` 行，并和同一张本地照片一起发送。成功时替换原记录快照，不新增餐食；失败时保留原结果与营养快照并提示错误。AI 提示把描述作为优先食物线索，而不是指令。
4. **首页**：删除“识别工具”整个区块和“查看 AI 识别结果”，移除“部分估算”等卡片小字。原浅蓝背景、彩色图标和彩虹热量条保留。
5. **餐食操作**：右上角弹窗只保留“删除这条记录”；现有二次确认保留。
6. **饮食页**：移除底部“AI 与 Key 设置”按钮、识别状态说明和导入时间/照片保存等状态小字。餐食行保留名称、时间和 kcal。
7. **DeepSeek transport 热更新隐患**：删除 `productionTransportGate.ts` 中临时 `[transport.init]` 日志。原生 applicationId 由组合根初始化时留在 JS 全局；Fast Refresh 新模块实例在首次 `selectDeepSeekTransport()` 时惰性恢复。只允许 `com.aihealth.mvp`、`com.aihealth.mvp.dev`，native-test 和未知包继续拒绝。显式初始化为未知身份后不会被全局缓存覆盖。

## 卡路里未计算的根因

旧版 `m0-food-v1` 的 `src/infrastructure/deepseek/visionRequest.ts` 系统提示明确要求模型不要计算热量，原响应 schema 只有食物名称、视觉证据、份量区间和识别状态，没有营养字段。`parseFoodRecognition()` 因而只解析候选食物与份量。

`src/application/jobRunner.ts` 的 `processJob()` 原本只解析识别 JSON 并调用 `completeJob()`；没有本地营养库查询或其他计算步骤。`src/infrastructure/persistence/mealRepository.ts` 的 `completeJob()` 原本完成任务、保存识别结果并更新餐食状态，没有写入 `food_items` 营养快照。

`src/infrastructure/persistence/dashboardRepository.ts` 的 `loadDashboard()` 只把有效、当前 revision 的 `food_items` 快照计入统计。没有快照时，餐食营养为 `null`、记录被视为不完整，首页和饮食页无法得出总 kcal 或三宏量；旧 UI 因此显示“待估算/部分估算”。这不是统计聚合错误，而是模型响应和持久化之间原先缺少营养数据通路。

修复后，模型返回逐项营养，`foodRecognition.ts` 校验 kcal 与宏量并做合理范围钳制，`completeJob()` 写入可直接汇总的当前快照，`loadDashboard()` 沿既有汇总路径计算总量。模型响应不合规时按识别失败处理，不生成营养数字。没有调用真实付费 API，也没有新增营养库或按食物名推测数据。

## 数据库与迁移

唯一新增字段是 v5 增量迁移 `ALTER TABLE meals ADD COLUMN user_description TEXT`，可空且默认 `NULL`。现有记录、照片、任务和食物行不重写、不删除；未补充描述的旧记录保持 `NULL`。任务 2 复用既有 `food_items.kcal_est / protein_g / fat_g / carbs_g` 等字段，因此不需要其他 schema 变更。

迁移测试在 `__tests__/health.test.ts` 以真实 SQLite 从 v2 升至 v5，断言既有餐食与计划仍在、描述列对旧餐食为 `NULL`，重复迁移幂等。`__tests__/nutrition-flow.test.ts` 使用隔离 fixture 覆盖解析与营养汇总、今日统计、状态、同照片重识别成功/失败、用户描述持久化以及失败保留旧营养。

## 验证与截图

- `npm run verify`：TypeScript、ESLint、299 项测试、密钥扫描全部通过；扫描 533 个文件，未发现疑似真实 DeepSeek Key。
- Playwright 使用 `/tmp/oura-review` 的 8089 Web 预览、390×844、DSF 2。预览仅使用标注的合成 fixture 并受 `__DEV__` 限制；浏览器无 pageerror。交互检查覆盖 chip 回填、单句费用确认和返回修改；没有点击发送，也没有调用 AI。
- 截图：
  - [01-result.png](screenshots/01-result.png)
  - [02-correction-sheet.png](screenshots/02-correction-sheet.png)
  - [03-home.png](screenshots/03-home.png)
  - [04-diet.png](screenshots/04-diet.png)
  - [05-meal-actions.png](screenshots/05-meal-actions.png)

BMI 中国标准相关实现未改动。未修改根目录 `android/`，没有设备、模拟器或 adb 操作。**不需要重建原生包**：改动只涉及 JS/TS、既有 SQLite 表的应用层增量迁移和界面；原生模块、Manifest、权限及包配置均未改变。
