# 轻食记 0.3.27 第 0 批 + 第 1A 批修复报告

日期：2026-11-14（Asia/Taipei）

最终状态：**FIXED（B-01 代码修复与自动化回归完成，真机验证待执行）**。

## 1. 当前基线与范围

- 工作仓库：`/Users/initial512/Desktop/AI健康APP`，应用目录：`health-ai-app`。
- 开始及完成时 Git HEAD：`95cf99d7b75d2e77ffa8e83d091681e63d7dba5b`，与指定审计基线一致。
- 实际版本来源：`health-ai-app/package.json:3` 的 `version=0.3.27`、`:4` 的 `androidVersionCode=43`。`app.config.cjs:15–16` 从此读取 Expo version 与 Android versionCode；本轮没有修改版本配置。
- 开始前执行了 `git status --short`、`git rev-parse HEAD`、`git log --oneline -10`、`git diff --check`，均退出 0，初始 diff 检查无输出。
- 初始工作区有 5 份未跟踪审计文档：`docs/reports/FULL_CODEBASE_AUDIT_0_3_27.md`、`PERFORMANCE_AUDIT_2026-11-14.md`、`PERFORMANCE_REVIEW_0_3_27.md`、`性能瓶颈实测分析-2026-11-14.md`，以及根目录的 `性能瓶颈分析与优化建议_v1.0.md`；全部保留。
- 仓库未找到题为《轻食记 0.3.27 五份审计综合复核与分批修复基线》的独立文件。本轮按用户提供的 B-01 契约执行，并交叉核对 `FULL_CODEBASE_AUDIT_0_3_27.md:227` 的 P1-02（同一问题）。不推断其他批次的范围。
- 重新识别后旧摄入比例可重置：**ACCEPTED_BY_PRODUCT**，本轮未修改。

## 2. B-01 是否仍存在与原始复现证据

修复前仍存在。先新增调用真实界面、保存用例及临时 SQLite 的失败测试，再改生产代码。

应用目录执行：

```sh
npm run test:ui -- --runTestsByPath __tests__/ui/health-profile.test.tsx
```

复现步骤：写入完整档案，分别取 `general / special / unsure / null` → 页面从 SQLite 加载 → 仅修改体重 70 → 71 kg → 切换到最后一步 → 点击当前保存按钮 → 再从 SQLite 读取。

修改生产代码前的结果：**3 failed, 5 passed, 8 total，退出码 1**。其中 4 项是原有测试，4 项是新增参数化复现；新增 general 通过，special、unsure、null 均失败。例如：

```text
Expected healthScope: "special"
Received healthScope: "general"
weightKg: 71
```

unsure、null 同样被写为 general。最初按“不生成目标”按钮查找也失败，页面实际已显示“保存并预览参考目标”；随后改为点击实际保存按钮，直接证实 SQLite 写错状态。原始本地输出保存在 `/tmp/round1a-red.log`、`/tmp/round1a-red-save.log`（临时日志，不作为永久依赖）。

## 3. 完整数据流与根因

| 数据流环节 | 检查结论 |
| --- | --- |
| SQLite → `healthRepository.readProfile` | 解析 input_json 并调用 assessHealth；general、special、unsure、null 不被转换。非法枚举或缺失字段按 corrupt 拒绝读取。 |
| `createHealthPlanning.read` → 页面加载 | 用例透传仓储值，没有写入或默认 general。 |
| `HealthProfileScreen.fill` → 表单初始化 | **丢失状态的位置**。原 `setInput({...data,healthScope:'general'})` 无条件覆盖加载值，首次建档的 null 也被覆盖。 |
| 用户修改 → `effectiveProfile` | 按原有解析规则修改数值字段，并保留输入中的其他字段；但接收到的 healthScope 已在 fill 被覆盖。 |
| 页面 save → `planning.save` → SQLite | 仓储只保存声明字段并评估；原先接收到 general，故将错误状态合法地保存。 |
| `assessHealth` → `prepareNutritionPlan` | 领域本来会阻止 special/unsure/null；原页面提前改成 general，导致适用性保护被绕过。 |

排查的候选原因为初始化覆盖、保存改写、读取丢失；实际源码与失败测试共同确认第一项。领域公式、保存用例、SQLite 事务本身无需修改。

## 4. 最小修复与文件行号

| 文件 | 最终行号 | 修改 |
| --- | --- | --- |
| `health-ai-app/src/features/health/HealthProfileScreen.tsx` | 53–55 | fill 改为复制原数据 `setInput({...data})`，不替用户声明普通成人适用性。 |
| `health-ai-app/src/features/health/ProfileWizardStep.tsx` | 104–110 | 最后一步沿用 ChoiceList 增加适用性单选：普通成人适用 / 有特殊情况 / 不确定；解释适用范围，不收集诊断信息，不预选。 |
| `health-ai-app/__tests__/ui/health-profile.test.tsx` | 43–46、65、113–182 | 正常建档先明确选择适用性；增加 11 项真实界面与临时 SQLite 回归。 |
| `health-ai-app/__tests__/profile-wizard.test.ts` | 95–124 | 删除要求强制 general 的错误源码断言；原测试名称“默认普通成人”改成“显式声明普通成人”，匹配它实际显式传值的 fixture。 |
| `docs/reports/ROUND1A_HEALTH_SCOPE_FIX.md` | 1 | 本报告。 |

原错误源码断言由真实行为断言替代：界面操作后检查 SQLite 保存值、重新打开的选择状态、目标请求拒绝及历史目标一致性；没有为新的初始化语法增加镜像断言。

## 5. 修复前后行为

| 情况 | 修复前 | 修复后 |
| --- | --- | --- |
| general 编辑 | 保持 general | 保持 general，既有预览及单独确认可用 |
| special / unsure 编辑 | 表单强制 general，保存时写回 | 原状态保留，只保存档案；领域拒绝目标预览 |
| null 编辑 | 表单强制 general | 不预选，可保存不完整档案；目标请求以 incomplete 拒绝 |
| 未知字符串 / 字段缺失 | 仓储按 corrupt 拒绝 | 沿用拒绝读取，不进入表单、不写回、不生成目标 |
| 首次建档 | 未声明即 general | 默认为 null；由用户明确单选，或先保存不完整档案 |
| 保存 / 预览后的已确认历史目标 | 原本有独立确认保护 | 继续保持，只有明确确认新目标才启用 |

热量、BMI、TDEE、营养素公式、方法版本、数值解析与历史目标校验均未修改。BMI 即时展示沿用既有行为。

## 6. 回归覆盖与真实结果

`health-profile.test.tsx` 最终共 **15 项**：原有 4 项（其中正常建档测试补上显式选择）加新增 11 项。全部包含在成功的完整 Jest 执行中。

| 要求场景 | 覆盖 |
| --- | --- |
| general / special / unsure / null 编辑保留 | 4 种状态 × 单改身高或体重，共 8 项参数化测试 |
| 修改体重 / 身高保存 | 校验 SQLite 全部 input 与原档案仅指定数值字段不同 |
| 旧档重新打开 | 上述 8 项卸载后重新挂载，再验证数值和适用性单选状态 |
| 不适用情况请求目标 | 上述 8 项中 special/unsure 断言 unsupported，null 断言 incomplete；无草稿生成 |
| 已确认历史目标 | 每项先确认一个目标，编辑及预览后 current 与 history 完整对象相等 |
| 首次建档未声明 | 新增 1 项：保存后 healthScope=null、eligibility=incomplete，current/draft=null |
| 正常成年人建档 | 原完整五步测试先断言 general 未预选、预览不可用，再主动选择，预览、确认、持久化成功 |
| 未知状态加载 | 新增 2 项：未知字符串、缺失字段；页面提示读取失败、无保存入口，目标请求 corrupt，SQLite 原始 JSON 不变且无计划 |
| 原有年龄、减脂与目标确认流程 | 保留原测试，并由完整 Node/Jest 套件验证 |

仅使用 `makeEnv()` 创建的临时目录、Node SQLite、内存密钥与 fakeFetch。新增有效档案编辑测试断言网络调用数为 0。未知状态 fixture 故意把 eligibility_status 写为 eligible，仍必须被输入校验阻止。

开发中有 4 项重新打开测试把体重显示误断言为字符串 `71`，实际既有格式为 `71.0`；已改成比较数值，未修改生产显示或数值逻辑。

## 7. 执行安全与所有项目检查

执行前核对 package scripts、测试适配器及审计脚本：类型/静态检查和扫描只读取项目；Node/Jest 使用临时 SQLite、测试文件及 Mock；涉及全局 fetch 的原隔离包测试已替换为抛错的假函数。Bundle 审计以离线 Expo export 输出到独立临时目录并自行清理，不运行 Gradle/EAS，不生成 APK，不接触设备数据库。未调用真实 DeepSeek。

以下均在应用目录真实执行，分别记录退出状态，没有用一个提前失败的串联命令代替剩余检查：

| 检查 | 命令 | 真实执行结果 |
| --- | --- | --- |
| TypeScript | `npm run typecheck` | PASS，退出 0 |
| ESLint | `npm run lint` | PASS，退出 0，无报错输出 |
| Node 测试 | `npm test` | PASS，退出 0；690 总计，688 通过，0 失败，2 跳过 |
| Jest | `npm run test:ui` | PASS，退出 0；35/35 套件，350/350 项通过，0 快照 |
| 架构审计 | `npm run audit` | PASS，退出 0；Features/Persistence 边界及 production replacements 通过 |
| 密钥扫描 | `npm run scan:secrets` | PASS，退出 0；扫描 420 个文件，未发现疑似真实 DeepSeek Key |
| Bundle 检查 | `npm run audit:bundle` | PASS，退出 0；生产 bundle 2,911,856 bytes，四个替换模块齐全、无诊断标记泄漏 |
| 差异空白检查 | `git diff --check` | PASS，开始与检查阶段均退出 0、无输出；交付前再次检查 |

Node 两个跳过项为既有 `P2-1 budget fixture`、`FIX2 replay fixture`，未计作通过，未改其跳过条件。检查日志位于 `/tmp/round1a-{typecheck,lint,test,test-ui,audit,scan-secrets,audit-bundle}.log`，本报告保存其结果。

另已按 React best practices 技能复核改动：复用现有 radio/radiogroup、selected/disabled 与布局样式；未增加 effect、网络请求、依赖或跨层引用。

执行过程附注：最初一次 Jest 命令误在仓库根目录运行，因无 package.json 退出 254，随后在应用目录执行并获得上述复现结果；一次编辑脚本因相对路径重复报 FileNotFoundError，未写入文件，已纠正。辅助进程列表查询受沙箱限制，未影响项目检查。以上没有作为 PASS 计数。

## 8. 历史数据兼容性与范围保护

- 不新增数据库迁移；沿用既有 JSON 字段、枚举、schema 及事务模型。
- general/special/unsure/null 历史档案保存值按原值加载；未知字符串或缺失字段沿用 corrupt 保护，不擅自归类。未知档案无法编辑是既有保护行为，本轮不新增自动修复。
- 对过去已被旧版本错误覆盖成 general 的档案，无法从现存值还原用户真实声明，本轮不猜测、不批量改写；用户可明确修改适用性。
- 保存档案不会主动重算或改写已确认目标；general 的新预览沿用既有显式保存入口，生效仍需另行确认。
- 未修改历史餐食、照片、DeepSeek/Key、任务队列、重新识别/摄入比例、追加照片、食谱、酒精过滤、Android 权限、APK 配置、动画、UI 风格、RAG 或云服务；没有新增 AI 费用窗口。
- 未运行 reset、clean、stash；未构建 APK、修改版本、提交 Git 或推送远程。

## 9. 仍需真机验证

自动化未替代 Android 真机验收；本轮没有构建或安装 APK。

1. 在测试设备用四种有效状态档案分别仅改身高、体重，保存、退出、重启后确认状态一致。
2. 检查最后一步在小屏、放大字体、读屏及滚动到底时三项声明和保存按钮可达、选中状态清楚。
3. 首次完整建档先不选择，再明确选普通成人，验证只有符合领域条件才可预览，单独确认后才启用。
4. special/unsure/null 不生成新目标；此前已确认目标继续保留，不因编辑悄然改变。

## 10. 最终状态与下一批条件

**B-01：FIXED。** 已完成修改前失败复现、最小修复及完整现有检查；真机事项如上披露。

**B-02：B-01 的代码及自动化前置条件已满足，但完整开工条件未确认。** 当前仓库未找到命名的分批基线，无法核实 B-02 的准确范围、依赖和验收定义；仍需按该基线确认后在后续任务启动。如后续发布门槛要求真机验收，应先完成第 9 节。本轮没有开始第 1B 批，也没有修改其他审计问题。
