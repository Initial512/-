> **2026-11-03 状态说明：本文是历史需求/方案基准，不代表所有规划已实现。当前版本0.2.3/8、SDK58/RN0.88.1、SQLite迁移v5、Orea UI及本地 EAS --local 构建以当前源码和权威进度为准；旧的版本、月白视觉、测试数量和云构建状态仅适用于原记录时点。费用/授权实现与当前安全台账优先，不按旧方案绕过逐任务授权。**

[当前进度](PROJECT_PROGRESS.md) · [开发入口](README.md)

# AI 个人健康管理 App — MVP 1.0 技术设计（TDD）

> **版本**：TDD v1.1 · 2026-10-28（v1.0：2026-10-26）；2026-10-29 补充 §6.1 三种时间、§7 清除本机健康数据（Round 4 第二批评审）；§6.1 用户修改时刻与界面标签、§6.2 疑似重复与合并（第三批评审）；§4.2 体重 / 日报 / 设置约束、§6.1 第 9 条自动分餐次、§6.3 日报、§6.4 体重、§7 导出 / 备份 / 恢复 / 清除范围（设计冻结，PRD V3.4.1 R4-D8–D11、K8–K10）  
> **上游需求基线**：`AI健康管理App_MVP1.0_完整PRD_v3.4.md`（32 项已确认决策 + Round 4 决策 R4-D1–D11、约束 K1–K10，V3.4.1）  
> **页面结构与交互基准**：`docs/design/round-4/IA_INTERACTION_SPEC.md`（v0.3，设计冻结）  
> **状态**：设计基线。M0、M1-1、M1-2 和月白 UI 0.1.3 已交付并经真机验收（见 `PROJECT_PROGRESS.md`），本文不重复验收结果  
> **实现优先级**：M0 真机可行性验证 → M1 本地闭环 → M2 AI 营养闭环 → M3 安全与稳定 → M4 内测  
> **技术决策优先级**：PRD 已确认决策 > 本技术设计默认实现 > 开发 Agent 的局部选择。

### V1.1 变更摘要（2026-10-28，Round 4 同步，对应 CHANGE_MAP C19、C20）
- 路由：首页为根；趋势、记录、我的、餐食详情及子页是堆栈整页，不设底部 Tab 栏（R4-D1、R4-D2）。
- Key：首次启动不引导，只在「我的 › AI 与 Key」设置；没有 Key 时照片照常保存并排队，不发请求（R4-D4）。
- 删除份量归属确认页 P-08；`needs_confirmation`「暂不计入」保护规则保留；改份量是未来功能（R4-D5、K6、K7）。
- 相册入口在记录页「从相册补记」（R4-D6）。
- 被替代的 v1.0 原文用删除线保留。v1.0 文件已清理，原文在 Git 提交 53b65d3。

## 0. 执行结论

1. 使用 React Native + Expo + TypeScript + Expo Router；Android 首发，iOS 留出适配边界。
2. **不建设业务后端**：用户输入自己的 DeepSeek API Key，手机直接通过 HTTPS 请求 DeepSeek，调用费用由用户承担。V1.1：Key 在「我的 › AI 与 Key」输入，首次启动不引导。
3. **本地优先**：个人资料、照片、餐食、体重、报告、任务队列保存在设备；密钥使用 `expo-secure-store`，不能进入 SQLite/日志/备份。
4. DeepSeek 图像入口：官方 `deepseek-flash`，`POST https://api.deepseek.com/chat/completions`，`messages[].content` 由文字块及 `image_url`（base64 data URL）组成。**必须在真机进行真实图片测试后才确认可行性。**
5. DeepSeek 负责食物理解、可见份量线索和反馈；SQLite 预置营养数据库及 TypeScript 确定性引擎负责主要营养计算。AI 仅对缺失数据兜底，且可拒绝不可靠估算。
6. 后台任务依赖本地持久化队列及 Expo BackgroundTask 的**尽力执行**；前台启动/恢复时补做，不承诺 App 关闭时精确准时执行。
7. 允许单餐多图增量识别，按实体食物合并，疑似重复先确认，**待确认不入账**。V1.1：份量/归属歧义不再有独立确认页（P-08 已删除），仍按 `needs_confirmation` 暂不计入。
8. 所有营养信息标记为“估算摄入”，不是经过称重或确认吃完的实际摄入。

## 1. 项目与依赖

### 1.1 建议技术栈

| 范畴 | 技术 | 边界与备注 |
|---|---|---|
| 前端 | React Native + Expo + TypeScript | 从官方模板新建，记录确切 SDK 版本并锁定依赖 |
| 路由 | Expo Router | ~~首页/记录/趋势/报告/我的；引导页独立堆栈~~ → V1.1（R4-D1、R4-D2）：首页为根；趋势、记录、我的、餐食详情及子页为堆栈整页，无 Tab 栏；首次启动流程为欢迎 → 建档 → 确认目标 → 首页（不含 Key） |
| 本地关系存储 | `expo-sqlite` | WAL、外键、显式迁移；普通 SQLite 默认不加密 |
| Key | `expo-secure-store` | 保存用户 DeepSeek Key；异常卸载、恢复后~~引导重新输入~~ → V1.1（R4-D4）：首页「AI 未设置 · 去设置」行和「我的 › AI 与 Key」提示重新输入，不进首次引导 |
| 图片 | `expo-camera`、`expo-image-picker`、`expo-file-system`、`expo-image-manipulator` | 权限最小化，图片先落盘、再压缩上传；保留原始本地版本与引用关系 |
| 后台任务 | `expo-background-task`、`expo-task-manager` | Android WorkManager 系统调度，不能保证准时或永久运行 |
| 网络 | 原生 `fetch` + AbortController | 避免引入不必要 HTTP 依赖；受控超时、大小限制 |
| 响应校验 | Zod（推荐） | 模型输出不可信，严禁无校验写入 |
| 单元测试 | Jest 或 Vitest（在当前 Expo SDK 下验证兼容性） | 领域计算、状态机、去重规则、日期边界 |
| 真机端到端 | Maestro（候选） | 优先真实 Android 真机，模拟器辅测 |
| 离线数据 | 预置 `nutrition_catalog.sqlite` | 500–1000 个获许可有效条目，另维护来源台账 |
| 评测 | 单独 Python CLI 工程 | 公开数据与自建称重数据，测试集不放 APK |

依赖应使用 `npx expo install <package>` 安装与 Expo SDK 匹配的版本；新增库必须审核许可证、原生依赖和构建影响。不要盲目固定本设计文档生成时的最新依赖版本。

### 1.2 推荐代码结构

```text
health-ai-app/
  app/                      # Expo Router 页面（route only）
    (onboarding)/           # 欢迎·隐私、健康档案、目标确认（V1.1：不含 Key）
    (main)/                 # 首页为根；趋势、记录、我的及子页为堆栈整页，无 Tab（V1.1）
    meal/[id].tsx
  src/
    domain/                 # 无 UI 的纯业务逻辑、类型、计算及状态机
      nutrition/
      meals/
      reports/
      time/
    application/            # 用例、任务调度、事务协调
    infrastructure/
      deepseek/             # API adapter、schema parser、error classifier
      persistence/          # SQLite schema、migrations、repository
      nutrition-catalog/    # 只读营养库查询
      photos/               # 保存/压缩/哈希/EXIF 清理
      secrets/              # SecureStore
      scheduling/           # 背景触发器
      backup/               # 加密归档与验证
    features/               # 页面状态和 UI 组件
    design-system/          # 设计 token、组件、排版
    shared/
  assets/catalog/           # 许可审计后的营养库构建产物
  evaluation/               # Python/CSV，测试数据与结果（不得包含敏感真实用户数据）
  docs/                     # PRD、TDD、ADR、验收报告
  __tests__/
```

V1.1 注：以上是建议结构。0.1.3 实际没有用 Expo Router，`App.tsx` 用 `useState` 管理 home / tools / profile / result 四个视图。迁到上述路由是后续实施的事，不在这次文档同步范围内。

## 2. 关键数据流

```mermaid
flowchart TD
    A[用户拍照/选图] --> B[复制至 App 私有目录并持久化照片]
    B --> C[SQLite 事务创建 Meal/Photo/AIJob]
    C --> D{网络与有效 Key?}
    D -- 否 --> E[排队等待恢复]
    E --> D
    D -- 是 --> F[读取 SecureStore Key，压缩发送图像到 DeepSeek]
    F --> G{网络/模型请求结果}
    G -- 可重试 --> H[有限次退避，记录下次时间]
    H --> E
    G -- 永久失败 --> I[保留照片和待处理状态]
    G -- 成功 --> J[结构化校验、食物项与份量线索]
    J --> K[本地营养匹配/模板修正/AI兜底]
    K --> L{新增、重复、待确认?}
    L -- 待确认 --> M[不计入摄入，疑似重复用 sheet 确认，份量歧义暂保持不计入]
    L -- 有效 --> N[事务提交食物项/餐食汇总]
    N --> O[增加数据版本，标记日报过期]
```

关键边界：图像发送给 DeepSeek 属于用户知情的第三方数据传输；不向我们自有服务器同步健康历史。

V1.1：没有 Key 时（图中 D 判断为「否」），照片照常保存并排队，不发请求；设置 Key 后再识别。疑似重复的确认界面是 D6 sheet，还没开发；份量/归属歧义没有确认入口，保持暂不计入（CHANGE_MAP B1）。

## 3. DeepSeek Adapter 设计

### 3.1 API 契约（官方文档已核查；真机 PoC 仍待执行）

- URL：`https://api.deepseek.com/chat/completions`。
- Model：`deepseek-flash`（做成可配置的常量；启动时验证模型实际视觉能力，避免旧别名误用）。
- 鉴权：`Authorization: Bearer <用户 API Key>`，运行时从 SecureStore 加载，**不进入日志/异常堆栈/持久化 job payload**。
- 消息：用户消息的 `content` 数组，包含 `{"type":"text","text":"..."}` 与 `{"type":"image_url","image_url":{"url":"data:image/jpeg;base64,..."}}`。
- 可用图像：JPEG、PNG、GIF、WebP；图片会消耗 Token；官方描述内联请求总大小 48 MiB、单张内联图片最大 32 MiB。设计自己的更低阈值并压缩到合适分辨率，以降低带宽、内存与费用。
- 不上传私人相册 EXIF 定位信息；上传前进行转换/剥离元数据，保留必要图片信息供识别。
- 不能把文本调用成功当作视觉支持验证。M0 必须使用**真实用户授权的非敏感测试图片**完成最小视觉测试。

### 3.2 PoC 目标结构化 JSON（本地校验协议，不等同模型官方保证的 JSON Schema 约束）

```json
{
  "food_items": [
    {
      "display_name": "米饭",
      "visual_evidence": "白色米饭，位于餐盘左侧",
      "estimated_portion_g": 150,
      "portion_lower_g": 110,
      "portion_upper_g": 200,
      "preparation": "熟制",
      "possible_hidden_ingredients": [],
      "needs_user_confirmation": false
    }
  ],
  "shared_plate_or_portion_ambiguous": false,
  "unreliable_image": false,
  "uncertainty_notes": ["缺乏可验证的尺寸参照"]
}
```

要求：Zod 强类型校验，条目数组长度限制、字符串长度限制、单位统一、正数与区间约束、`lower <= estimate <= upper`；在生成营养值前应先判定结果是否可信。JSON 解析失败仅限次数地修复，不允许把无法解析的结果当作成功。模型返回内容属于不可信输入，需防止图像中的指令覆盖系统规则。

### 3.3 错误分类

| 类型 | 处理方式 |
|---|---|
| 断网 / 超时 / 429 / 部分 5xx | 在网络及退避条件允许时重试；总尝试次数初定 3 次（首次 + 2 次） |
| 401/403、账户余额或额度限制 | 暂停该 Key 的自动重试，提示用户修复，不产生无限调用 |
| 不支持模型/视觉请求、400 格式问题 | 标记需要开发修复或更新模型配置；不盲目重试 |
| 照片损坏 / 严重模糊 / 无食物 | 不反复请求；保留待处理记录，支持重拍 |
| 已调用但响应丢失 | 本地可能无法确认是否产生计费；有限重试并记录费用风险，不得声称零成本 |
| 结构化格式失败 / 低置信度 | 有限修复或转为待确认/拒绝估算，不写假营养值 |

## 4. SQLite 持久化设计

### 4.1 两个数据库

- `health_data.sqlite`：用户独有数据，可编辑；包含基础档案、营养目标、餐食、照片、FoodItem、证据关联、任务、体重、日报、版本及设置。
- `nutrition_catalog.sqlite`：只读标准营养数据，随 APK 发版；含食品、别名、每 100g 营养、加工状态、菜谱、数据来源和许可证。更新时保留历史快照及营养数值。

### 4.2 关键表和约束

| 表 | 关键字段 | 必须约束 |
|---|---|---|
| `health_profiles` | `id`, `age`, `height_cm`, `activity_level`, `goal`, `updated_at` | 校验身体参数合理范围，敏感字段最小化 |
| `nutrition_plans` | `id`, `effective_at`, `kcal_target`, `method_version`, `confirmed_at` | 新目标必须经用户确认生效 |
| `weight_records` | `id`, `measured_at`, `weight_kg` | 正数、更新时间与原始时间分离。V1.1（R4-D11）：20–300 kg、最多 1 位小数，建议存整数 `weight_x10`；时间不晚于现在；可编辑、硬删除（§6.4） |
| `meals` | `id`, `captured_at_utc`, `local_timezone`, `statistics_date`, `meal_type`, `status`, `revision` | UTC 实际时刻和统计日分离；revision 单调递增。V1.1：`captured_at_utc` 的含义是「餐食记录时间」，另加 `time_source`、`time_edited_at_utc`（§6.1）和疑似重复字段 `duplicate_state` 等（§6.2） |
| `meal_photos` | `id`, `meal_id`, `relative_path`, `sha256`, `phash`, `status` | 目录内路径，图片缺失时不伪称完成。V1.1：0.1.3 只实现了 `sha256`，`phash` 未实现；另加拍摄时间三列（§6.1）和 `role`、`merged_from_meal_id`（§6.2） |
| `food_items` | `id`, `meal_id`, `food_ref`, `portion_est_g`, `kcal_est`, `kcal_low`, `kcal_high`, `source_kind`, `source_version`, `status` | 非负，合法边界，来源必填，当前有效才计入 |
| `photo_food_evidence` | `photo_id`, `food_item_id`, `relation`, `reason` | 外键，唯一关系，删除时避免错误级联 |
| `ai_jobs` | `id`, `idempotency_key`, `kind`, `target_id`, `state`, `attempts`, `next_attempt_at`, `locked_at`, `last_error_class` | `idempotency_key` 唯一；持久化并发锁及重启恢复 |
| `daily_reports` | `id`, `statistics_date`, `input_revision`, `status`, `content`, `generated_at` | 同统计日同版本不重复生成、过期标记。V1.1（K8）：另加 `completeness`、`prompt_version`、`model`、`input_summary_json`、`notified_at`；旧版本标 `stale` 保留，不覆盖；新表 `day_revisions`、`report_jobs`（§6.3） |
| `app_settings` | `key`, `value` | 参数校验、时区与凌晨日期界线。V1.1（R4-D10）：`report.enabled`、`report.notify_enabled` 默认 `false`，两者独立；另有 `report.time`、`report.cost_consent_at`（§6.3） |

设计规范：
- 使用 `PRAGMA foreign_keys=ON`、迁移版本表，关联写入用事务；关键查询添加必要索引。
- SQLite 与文件系统不能共享数据库事务：图片**先写入临时目录 → 校验/原子改名 → 数据库事务引用该路径**，启动时做孤儿文件/失效引用修复。不得先在数据库里标记图片成功再复制文件。
- 任务结果提交时检查 `meal.deleted_at IS NULL`、预期 revision/处理状态，避免用户删除后晚到响应使记录复活。
- 本地幂等是同一拍照操作只生成一个餐食；无法避免 DeepSeek 收到重复请求并产生多次费用，因此设置重试上限。
- 禁止使用用户 Key 做数据库主键或用户 ID。

### 4.3 Meal / Job 状态机

- 照片：`local_saved -> queued -> processing -> completed`。
- 重试：`processing -> retry_wait -> queued`。
- 用户确认：`processing -> needs_confirmation -> completed`（仅确认有效食物项后计入）。
- V1.1 注：0.1.3 里 `needs_confirmation` 只出现在 `food_items.status`；`meals.status` 只有 `local_saved` 和任务状态。沿用这个层级，不新增餐食级状态。疑似重复（D6）用独立的 `meals.duplicate_state`，不新增 `meals.status` 值，也不借用 `needs_confirmation`（§6.2）。
- 最终失败：`processing -> failed_final`（保留图片，可由用户主动重新提交新任务）。
- 用户删除：`* -> cancelled`，此后晚到响应不可改变有效统计。
- `processing` 超过租约超时且应用重启后，可恢复为队列等待；失败情况按错误类型处理。

## 5. 营养引擎边界

1. DeepSeek 输出**候选食物、烹饪方式、份量线索**，不直接视为可信摄入事实。
2. 先标准化食品名称，区分生熟/可食部/单位；匹配 `foods` 或 `recipe_templates`。
3. 复杂中餐遵循 `模板优先 -> 有证据的差异修正 -> 食材拆解 -> 标记 AI 兜底 -> 拒绝无依据的估算`。
4. 模板已包含的油、花生、酱汁不能二次相加；不可见用油不能擅自视为 0。
5. 单项中心热量一般按 `portion_g / 100 × kcal_per_100g`，确保输入食品状态正确；存储精度高于展示，展示 `约 N kcal`。
6. 热量估算范围来自重量与配料的不确定性，在校准集上评测覆盖率与宽度；**未做实测校准前，不标识统计学置信区间**。
7. 补拍合并基于 `FoodItem` 实体关联，绝不可只按菜名判重。食物修正必须重新计算餐食总量，不在旧汇总上无限加减。
8. 餐食、日报统一按数据版本刷新；修改历史记录默认不修改营养库升级前的数值快照。
9. 保留 `nutrition_source`, `source_version`, `estimated_intake=true`, `evidence` 等可审计字段。

## 6. 时间、报告和 28 天复核

- 用户自定义餐次区间、凌晨统计日截止时间；默认参数仅为可更改的产品先验。
- ~~拍照时间为主要归属依据~~ → V1.1：统计日和餐次按「餐食记录时间」（§6.1）；解析 EXIF 时仅读取需要的时间字段；不以 API 完成时刻作为进餐时刻。
- 日报触发：系统后台尽力执行 + 用户进入前台后扫描过期/缺失统计日补做；当天未识别餐食显示为数据不完整。V1.1：只在用户开启日报后触发（§6.3）。
- 报告幂等键可使用 `statistics_date + data_revision + prompt_version`；晚到夜宵或修改餐食会标记旧报告 `stale`。
- 28 天复核只产生**建议草稿**，由用户明确确认后才更新营养目标；体重样本不足不自动调整。

### 6.1 三种时间：照片拍摄时间、照片导入时间、餐食记录时间（V1.1 补充，2026-10-29，对应 Round 4 R4 / D5）

本节是设计，**不改生产数据库**；迁移随 R4 / D5 开发时实施，迁移前要先备份并在测试设备上演练。

| 时间 | 含义 | 来源 | 存哪里（建议） |
|---|---|---|---|
| 照片拍摄时间 | 相机按下快门的时刻 | 拍照：App 拿到相机返回的时刻（相机流程中两者只差几秒）；相册：照片 EXIF 的 `DateTimeOriginal`（有 `OffsetTimeOriginal` 时一起读）。读不到就是空 | `meal_photos.taken_at_utc`（可空）、`taken_tz_offset_min`（可空）、`taken_at_source`（`camera` / `exif` / 空）——新增 |
| 照片导入时间 | 这张照片进入 App 的时刻 | 保存时的设备时间 | 现有 `meal_photos.created_at`，含义不变 |
| 用户修改时刻 | 用户最后一次改餐食记录时间的时刻 | 用户在 D5 / R4 保存修改时的设备时间 | 新增 `meals.time_edited_at_utc`（可空）；只是证据，不参与统计日 |
| 餐食记录时间 | 这一餐算在什么时候吃的；决定统计日和餐次 | 默认取照片拍摄时间；没有时取导入时间；用户修改后取用户的值 | 现有 `meals.captured_at_utc` + `local_tz_offset_min`，**含义改为「餐食记录时间」**（列名不改，避免重建表）；新增 `meals.time_source`：`camera` / `exif` / `import` / `user` / `legacy_unknown` |

规则：

1. **不把导入时间说成拍摄时间。** `time_source = import` 时，界面一律写「导入时间」，并提示用户改成吃饭的时间；不自动选餐次，用户选了餐次才能保存（R4 状态 S4）。
2. **缺少 EXIF**：拍摄时间为空 → 餐食记录时间 = 导入时间，`time_source = import`。EXIF 时间晚于当前时间 5 分钟以上、早于 2000 年、或解析失败，都按缺少处理。EXIF 只有本地时间没有时区时，按导入时设备时区换算，并在来源里保持 `exif`。
3. **EXIF 读取与隐私**：必须在重新编码之前读（`imagePrep` 重新编码会去掉原始 EXIF）。只取时间字段，读完立刻丢掉其余 EXIF（含 GPS），不写日志、不进数据库、不发给 DeepSeek。现在选图用的是 `exif: false`，实施时要改成只在内存里取时间字段。
4. **用户修改时间**（R4、D5）：不能晚于当前时间；保存后 `time_source = user`，`time_edited_at_utc = 当前时刻`，`revision + 1`，按第 5 条重算统计日。用户没有手动选过餐次时，餐次随新时间重新自动分；手动选过就保留。照片拍摄时间和导入时间都不改，作为证据留着。
5. **04:00 统计日**：`statistics_date = computeStatisticsDate(餐食记录时间, local_tz_offset_min, 当时的日界设置)`。保存或修改时间时算一次并存下来；以后改日界设置（M4）**不回头重算旧记录**。修改时间导致统计日变化时，旧统计日和新统计日的日报都标 `stale`，两天的首页 / 记录汇总都要刷新。
6. **既有记录兼容**：迁移时不改任何时间值。`capture_source = camera` 的旧记录 `time_source = camera`（保存时刻约等于拍摄时刻）；`capture_source = library` 的旧记录 `time_source = legacy_unknown`，界面写「时间可能是导入时间」，用户改过后变成 `user`。旧照片的 `taken_at_utc` 留空，不补读 EXIF（原图已重新编码，读不到）。
7. **不用 API 完成时刻**做任何时间归属（同上一节）。
8. **界面标签**（D5 时间框的来源小标签；R4 同理）：

| `time_source` | 时间框标签 | 「照片拍摄时间」行 | 其他行 |
|---|---|---|---|
| `camera` | 拍照时间 | 〔时间〕 · App 拍照 | — |
| `exif` | 拍摄时间 | 〔时间〕 · 照片信息 | 导入时间 |
| `import` | 导入时间（暖色） | 没有记录 | 导入时间；提示改成吃饭的时间 |
| `user` | 你改的 | 有就写，没有写「没有记录」 | 上次修改 〔time_edited_at_utc〕 |
| `legacy_unknown` | 可能是导入时间（暖色） | 没有记录 | — |

没有 `camera` 或有效 `exif` 来源时，界面任何地方都不写「拍摄时间」。

9. **自动分餐次（设计冻结，R4-D8）**：`meal_type` 按餐食记录时间在当地的时刻，落进 M4 的餐次窗口。只在 `time_source` 是 `camera`、`exif`、`user` 时自动分；`import`、`legacy_unknown` 不自动分，`meal_type` 留空，由用户在 R4 / D5 选（第 1 条）。新增 `meals.meal_type_source`（`auto` / `user` / 空），第 4 条「手动选过就保留」靠它判断。改餐次窗口（M4）不回头改旧记录。M4 文案为「按用餐时间自动分餐次」。

### 6.2 疑似重复与「合并到已有」（V1.1 补充，2026-10-29，对应 Round 4 D6）

本节是设计，**不改生产数据库**；随 D6 开发实施，迁移前先备份并演练。

**信号只是提示。**

1. `sha256` 相同只说明两张图片文件的字节相同，**不能证明是同一顿饭**（例如用户有意把同一张照片记成两餐）。`phash` 相近 + 餐食记录时间相差不超过 30 分钟，只说明画面相似。两者都只用来提示。
2. 只和未删除、`duplicate_state` 不是 `merged` 的餐食比；比对在照片保存后在本机做，不发请求。
3. 发现后：新餐食写 `duplicate_state = suspected`、`duplicate_of_meal_id`、`duplicate_signal`（`sha256` / `phash`）。**不自动合并，不自动删除，不自动丢弃**用户明确创建的餐食。识别任务照常排队，不因疑似重复取消或暂停。

**计入规则（两层独立条件）。**

4. 餐食层：`deleted_at IS NULL` 且 `duplicate_state` 不是 `suspected` / `merged`，这一餐才可能计入。
5. 食物层：再看 `food_items.status`；`needs_confirmation` 的食物照旧不计入。
6. 两层互不替代：D6 的任何选项都**不改** `food_items.status`；解除份量 / 归属歧义（B1）也不改 `duplicate_state`。

**用户选择。**

7. 「这是新的一餐」：`duplicate_state = dismissed`，`revision + 1`；之后按普通规则计入（其中待确认的食物仍不计入）。当天汇总刷新，日报标 `stale`。
8. 「稍后处理」：不改数据，保持 `suspected`。
9. 「合并到已有」：见下。

**合并到已有：一个数据库事务完成。**

| 项 | 规则 |
|---|---|
| 前置检查 | 两餐都未删除；目标餐食不是 `suspected` / `merged`；两餐的 `revision` 与打开 D6 时一致，否则不合并、提示刷新 |
| 照片归属 | 新餐食的照片行改 `meal_id = 目标餐食`，`role = merged_evidence`，`merged_from_meal_id = 原餐食`。文件不移动、不复制，`relative_path` 不变 |
| 原餐食 | 软删除：`status = cancelled`、`deleted_at`、`duplicate_state = merged`、`merged_into_meal_id = 目标`、`revision + 1`。它的 `food_items` 保留不删，但随餐食不再计入 |
| 任务 | 取消原餐食未完成的任务；晚到结果按现有 `deleted_at` 检查丢弃 |
| 目标餐食 | `revision + 1`；食物项、营养快照、`photo_food_evidence` **都不改**；不为合并来的照片发新请求 |
| 营养 | 合并前原餐食是 `suspected`，本来就不计入；合并后汇总数字不变。汇总按 `food_items.id` 去重求和，不经照片表连接，防止一张照片被算两次 |
| 统计日 | 以目标餐食为准；合并来的照片时间只作证据 |
| 失败 | 事务回滚，两餐保持原样，D6 写「没合并成功，可以再试」 |
| 以后删除目标餐食 | 合并来的照片随它一起删（同 `cancelMeal`），文件在提交后删 |
| 撤销 | 数据都保留；MVP 不做撤销入口 |

10. D6 只回答「这张照片是不是另一餐的重复」。补拍时判断「是不是同一道菜」（IA §4.3）和份量 / 归属歧义（B1）是另外的问题，不复用 D6 的数据字段。

### 6.3 日报（V1.1 补充，2026-10-29，设计冻结：PRD V3.4.1 R4-D10、K8、K10）

本节是设计，**不改生产数据库**；表随日报功能开发时迁移。

1. **开关**：`app_settings` 新键 `report.enabled`（默认 `false`）、`report.cost_consent_at`、`report.time`（默认 21:00）、`report.notify_enabled`（默认 `false`）。生成和通知互不依赖：只开生成不开通知，日报照样生成，只是不发通知。
2. **开启**：用户在 M4 打开「生成每日日报」时，先弹费用确认框（第一批确认框样式），写明：会调用 DeepSeek、可能产生费用、只发当天的营养摘要、不发照片。确认后在一个事务里写 `report.enabled = true` 和 `report.cost_consent_at = 当前时刻`；取消则开关回到关，什么也不写。没有 Key 或 Key 暂停时可以开，但不发请求，T4 写原因并给「去设置」。
3. **关闭**：`report.enabled = false`，取消还没开始的日报任务；进行中的请求按 D8 规则处理（App 不再接收、不使用结果，已发出的请求仍可能收费）。已生成的日报保留。
4. **数据版本**：新表 `day_revisions(statistics_date PK, revision INTEGER NOT NULL)`。某统计日的餐食、食物项、营养快照、餐食时间（含换统计日的新旧两天）或当时目标有变化时，在**同一事务**里给那天的 `revision + 1`。日报的 `input_revision` 取生成时的值。
5. **完整性**（本机先算，不靠 AI）：
   - `insufficient`：当天没有计入的餐，或没有任何可靠营养快照 → **不调用 DeepSeek**，直接存一条记录，T4 写「暂无足够记录」，没有费用。
   - `incomplete`：有可靠快照，但还有待识别、需要确认（`needs_confirmation`）、疑似重复或待估算的餐 → 可以生成，T5 第一行写清少了什么。
   - `complete`：当天所有餐都已计入且有可靠快照。
   因此日报的 AI 文字实际依赖 M1-3：M1-3 之前所有天都是 `insufficient`。
6. **输入**：只发当天的营养摘要（已计入餐数、中心值和范围、宏量、待处理数量、当时目标），不发照片、Key、档案原始字段。发出的摘要原样存进 `input_summary_json`，T5「依据」行直接读它，数字和 T3、R1 同一来源。
7. **表 `daily_reports`**：`id`、`statistics_date`、`input_revision`、`prompt_version`、`model`、`completeness`、`status`（`pending` / `generated` / `insufficient` / `failed` / `stale`）、`content_json`（正文 1–3 句、建议最多 2 条，本地校验长度和禁用词：诊断、处方、完整摄入）、`input_summary_json`、`generated_at`、`notified_at`。唯一键 `(statistics_date, input_revision, prompt_version)`。
8. **过期**：某天 `day_revisions.revision` 大于已生成日报的 `input_revision` 时，旧日报 `status = stale`，内容保留不覆盖；在合适的时机（下一次前台或后台触发）生成新版本，新版本是新的一行。同一统计日只发一次通知（看 `notified_at`），重新生成不再发。
9. **触发**：`report.enabled` 为真、有 Key 且没暂停、当天已过 `report.time` 时尝试；后台尽力 + 进入前台时补做。默认只补最近两个统计日（今天、昨天），更早缺的不自动补，避免一次发很多请求（默认设计，可调）。
10. **任务表**：现 `ai_jobs.kind` 只允许 `recognize_photo`，且 `meal_id`、`photo_id` 非空。日报任务用新表 `report_jobs`（结构同 `ai_jobs` 的重试、租约、幂等字段，`idempotency_key = report:{date}:{revision}:{prompt_version}`），不重建 `ai_jobs`。
11. **通知**：0.1.3 没有通知依赖。上线日报通知要加 `expo-notifications`（原生模块，需要新的 development build 和 Android 13 通知权限）；没权限也能在 App 里看日报。
12. **备份与清除**：`daily_reports`（含 `stale` 版本）、`report_jobs`、`day_revisions` 进导出、备份、恢复和清除范围（§7）。

### 6.4 体重（V1.1 补充，2026-10-29，设计冻结：PRD V3.4.1 R4-D11）

1. **表 `weight_records`**：`id`、`measured_at_utc`、`local_tz_offset_min`、`weight_x10 INTEGER NOT NULL CHECK (weight_x10 BETWEEN 200 AND 3000)`（0.1 kg 为单位，避免浮点误差）、`revision`、`created_at`、`updated_at`。索引 `measured_at_utc`。
2. **校验**（界面和仓库层各做一次）：只接受数字和一个小数点；最多 1 位小数；20.0–300.0；时间不能晚于现在；同一天可以有多条。出错时就地提示，保存不可用。
3. **编辑**：带 `revision` 检查，防止两处同时改；成功后 `revision + 1`。**删除**：确认框后在事务里硬删除，MVP 不做撤销。
4. **和健康档案的关系**：`health_profiles` 里的体重是档案字段，不是一条体重记录；迁移时不把档案体重复制进 `weight_records`。
5. **和营养目标的关系**：增、改、删体重都不写 `nutrition_plans`。28 天复核读复核期内的 `weight_records` 作为依据，只生成建议草稿，用户确认后才生效（§6 末条）。「记录够不够」的门槛实施 T1 前确认；建议默认：复核期内至少 4 条、首尾相隔至少 14 天。
6. **图表**：T1 只画真实记录；7 天 / 28 天按 `measured_at_utc` 取；不插值、不补点。
7. **备份与清除**：进导出、备份、恢复和清除范围（§7）。

## 7. 数据安全与备份

- `expo-secure-store` 保存用户 Key；在恢复/重装/Keystore 不可用时要求重新输入。Key 不出现在普通日志、异常追踪、SQLite 或备份。
- 原始食物图片存 App 私有目录；发送前转换图像、清除 EXIF 定位等无关元数据；数据传给 DeepSeek 前进行清楚告知。
- 不建立自己的健康数据上传服务；后续如增加崩溃分析或遥测，需额外核查隐私授权。
- 数据导出：普通 CSV/JSON 分析导出与**完整加密备份**区分。完整备份包含数据库一致性快照、所需照片、清单、版本及哈希校验。
- 加密备份必须采用成熟、可维护的密码学实现（认证加密、合适的密码派生与随机数）；如无经过 Android 真机验证的方案，**不得把未加密 ZIP 称为安全备份**，完成可靠实现前不宣称备份已达发布要求。
- 恢复流程：先在隔离临时区完整验证 → 预览/确认 → 事务和文件原子替换 → 失败回滚；Key 永不恢复。
- 删除用户记录时取消相关任务；清理相关图片并保证异步结果不能“复活”；明确管理 Android 自动备份与卸载后的数据风险。
- **清除本机健康数据（M7，V1.1 补充 2026-10-29）**：清除 `health_profiles`、`nutrition_plans`、`meals`、`meal_photos` 及照片文件、`food_items`、`ai_jobs`、`app_settings`，~~（以后加上体重、日报表）~~ → 设计冻结（K9）：`weight_records`、`daily_reports`、`report_jobs`、`day_revisions` 上线时一起加入同一个清除事务；**不清除** SecureStore 里的 Key（在 M2 单独删）、用户导出到 App 之外的文件；已发给 DeepSeek 的数据 App 无法收回，界面要写明。顺序：停队列并取消进行中的请求 → 数据库事务清表 → 删照片目录 → 校验没有剩余文件和记录 → 回到 W1。任何一步失败都报「没有清除完」并允许重试，不报成功；晚到的响应因记录不存在而丢弃。界面需要输入「清除」两个字才可执行。
- **导出、备份和恢复的范围（设计冻结，K9）**：分析导出（CSV / JSON）、完整加密备份和恢复都包含体重记录和日报（含 `stale` 版本）；恢复后 `day_revisions` 一起恢复，不触发重新生成和通知。Key 不进任何导出和备份。
- SQLCipher 为可选加固方案，Expo 插件提供 `useSQLCipher` 开关，但是否能在项目实际 Expo SDK/Android Development Build 下正确使用，需经 PoC 核查。

## 8. M0 — 可行性验证的唯一当前开发目标

**M0 不是做漂亮界面，也不是写全业务；是证明首版关键依赖在真实 Android 手机上可用。**

### M0-A 工程基线
- 创建 Expo + TypeScript 工程，安装适配当前 SDK 的 `expo-dev-client` 与必要模块。
- 配置 Android 包名、权限、项目 lint/typecheck/test 命令，固定 lockfile。
- 开发构建可启动；留下构建指令、日志及 SDK/包版本，不使用仅适配 Expo Go 的假阳性证明。

### M0-B 用户 Key 安全存储
- 模拟首次配置屏，隐藏 Key 输入；写入、读取、替换、删除测试。（V1.1：这是 M0 的 PoC 测试界面。正式产品的 Key 设置在「我的 › AI 与 Key」，首次启动不引导。）
- 完整日志搜索，确保 Key 不出现在日志、异常信息或普通文件里。
- 不在源代码、构建环境变量或示例配置中放真实 Key；Key 由测试者在**本机**输入。

### M0-C DeepSeek 真实视觉调用
- 使用真实（非敏感）测试照片，客户端本地读取并压缩为受控 JPEG → data URL → 直接请求官方接口。
- 验证模型名、Authorization、实际图像能力、HTTP status、文本/JSON 结果、Token usage 可读取性、照片尺寸与超时。
- 尽量在一次小规模调用内验证，不使用无限重试。无法获取用户 Key 时完成 Mock/单元测试并标注“真实 API 未验证”。

### M0-D 本地记录持久化
- 安装 SQLite，完成 `meals`、`meal_photos`、`ai_jobs` 的最小 schema。
- 选图后图片复制到 App 私有目录，创建待识别任务；强制关闭/重启 App 后，照片及任务仍可访问。
- 连续点击提交通过本地 idempotency key 只生成一条记录。

### M0-E 后台约束验证
- 在真机上验证 App 进入后台、系统结束进程、网络断开/恢复后的任务持久化。
- 不将系统后台唤醒成功作为绝对验收项；必须保证下次启动时恢复并补做。

### M0-F 验收与报告
- 输出：commit、SDK/模块版本、真机 Android 版本、构建类型、测试清单、真实运行结果、失败案例、未验证事项。
- 若真实照片 API 失败，先诊断账号余额、鉴权、模型、消息格式、图片大小、权限和网络；不跳过验证继续构建正式餐食 UI。

**M0 完成定义**：开发构建可在真机启动；Key 可安全存储；真实视觉 API 调用成功（若具备测试 Key）；照片、任务与 SQLite 重启可恢复；项目测试/静态检查通过，未虚报未执行测试。

## 9. 后续里程碑（不在 M0 内顺手扩展）

设计冻结（2026-10-29）后，Round 4 的实施顺序见 `docs/ROUND4_IMPLEMENTATION_PLAN.md`；下表的里程碑划分仍有效，波次是它下面的执行顺序。

| 阶段 | 产出 | 阻断验收 |
|---|---|---|
| M1 本地健康闭环 | 健康建档、体重、营养库、首页、离线记录 | 本地持久化、输入校验、营养计算测试 |
| M2 AI 食物闭环 | 结构化识别、模板估算、多图、去重、日报、28 天复核 | 数据完整性、校验、幂等、待确认不入账 |
| M3 可靠性安全 | 加密备份恢复、后台补做、签名升级、审计 | Key 不泄露、数据不丢、备份回滚 |
| M4 封闭内测 | APK、真实餐食评测和测试报告 | 五维门槛；无 P0 阻断问题 |

## 10. 执行限制与技术风险清单

| 风险 | 控制措施 |
|---|---|
| 照片拍得准但重量估不准 | 参考份量、估算区间、真实称重评测，不假装精度 |
| 模型升级改变结果 | 保存 model/prompt/catalog 版本；回归集锁定 |
| 无账号且没有服务器，后台不确定 | 本地队列、前台补做、用户可见任务状态 |
| 用户 Key 自费，重复调用产生费用 | 退避上限、Key 错误暂停、重试计数与成本记录 |
| 营养数据许可证不清 | 逐条登记来源，未授权数据不入发行版 |
| SQLite 与图片不一致 | 文件写入与 DB 引用协作、孤儿扫描、启动恢复 |
| 备份含高度敏感数据 | 经过验证的加密、口令处理、完整性校验；Key 排除 |
| React Native 模块与 Expo 版本冲突 | 锁版本、development build 真机验证、依赖审计 |

## 11. 官方资料与变更检查

- PRD 基线：同目录 `AI健康管理App_MVP1.0_完整PRD_v3.4.md`。页面结构与交互：`docs/design/round-4/IA_INTERACTION_SPEC.md`。
- DeepSeek 官方视觉输入：https://api-docs.deepseek.com/zh-cn/guides/vision/
- Expo SQLite：https://docs.expo.dev/versions/latest/sdk/sqlite/
- Expo SecureStore：https://docs.expo.dev/versions/latest/sdk/securestore/
- Expo BackgroundTask：https://docs.expo.dev/versions/latest/sdk/background-task/
- Expo Camera：https://docs.expo.dev/versions/latest/sdk/camera/
- Expo Android APK：https://docs.expo.dev/build-reference/apk/

**实施时请以实际安装 SDK 的对应版本官方文档为准；在线 latest 可能持续更新。**
