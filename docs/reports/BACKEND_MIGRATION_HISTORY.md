# 香港后端迁移历史

> 历史版本说明：本册中用户填写 DeepSeek API Key、客户端直连和“正式包仍是 BYOK”的表述适用于当时的版本。现行正式版采用托管账号模式，用户无需填写 API Key，发布范围见[产品基线](PRODUCT_BASELINE.md)。

合并日期：2026-11-28。收录 `docs/backend-migration/` 中计划指定的 20 份 M0–M3 及香港验收、复核报告。

本册保留原报告正文、结论和证据范围；只调整标题层级，将收录报告之间的链接改为本册锚点，并按新位置重算其他相对链接。历史结论只代表各自报告日期、代码基线和验证环境，不覆盖后续结果，也不作为当前生产状态或发布批准。

当前权威入口：[项目进度与交接](../../项目进度与交接.md)、[产品基线](PRODUCT_BASELINE.md)、[APK 索引](ANDROID_APK_INDEX.md) 和 [香港生产执行记录](QINGSHI_VC63_BACKEND_READINESS.md#香港生产执行结果)。

来源目录：`docs/backend-migration/`。[实施方案](../backend-migration/implementation-plan.md)、[认证设计](../backend-migration/M2-A-auth-design.md)、[M3-B.1 探针计划](../backend-migration/M3-B1-probe-plan.md) 和全部 `evidence/**` 保留原位，不并入本册。

## 收录报告

- [轻食记后端迁移 M0 只读审计](#report-m0-audit) — `M0-audit.md`
- [M1 后端骨架与接口合约实现报告](#report-m1-report) — `M1-report.md`
- [M1.1 Docker + PostgreSQL真实环境验收报告](#report-m1-1-environment-validation) — `M1.1-environment-validation.md`
- [轻食记 M2-A：账号认证后端交付报告](#report-m2-a-report) — `M2-A-report.md`
- [轻食记 M2-B：App 账号接入与本地多账号隔离](#report-m2-b-report) — `M2-B-report.md`
- [M2-B.1 只读预检](#report-m2-b1-preflight) — `M2-B1-preflight.md`
- [轻食记 M2-B.1：真实环境集成与数据安全补充验收](#report-m2-b1-validation-report) — `M2-B1-validation-report.md`
- [轻食记 M2-B.2：HTTPS 测试环境与真实账号联调](#report-m2-b2-report) — `M2-B2-report.md`
- [轻食记 M3-A：AI网关、持久队列与费用安全](#report-m3-a-report) — `M3-A-report.md`
- [M3-B.0：DeepSeek 接入准备与费用安全加固](#report-m3-b0-report) — `M3-B0-report.md`
- [M3-B.0.1：Provider 合约修正与真实调用安全准入](#report-m3-b01-report) — `M3-B01-report.md`
- [轻食记 M3-B.0.2 Worker 恢复强制门禁](#report-m3-b02-report) — `M3-B02-report.md`
- [轻食记 M3-B.1 真实 DeepSeek 探针执行前预检](#report-m3-b1-preflight-report) — `M3-B1-preflight-report.md`
- [轻食记香港 ECS 迁移验收报告](#report-hk-ecs-migration-report) — `HK-ECS-migration-report.md`
- [轻食记「我的」与香港食谱库验收](#report-hk-account-and-recipe-library-acceptance) — `HK-account-and-recipe-library-acceptance.md`
- [香港服务：清理个人 DeepSeek Key 依赖验收（2026-11-18，台北时间）](#report-hk-api-key-cleanup-acceptance) — `HK-api-key-cleanup-acceptance.md`
- [轻食记：AI 食谱推荐真实验证准备、首页凌晨日期、餐次误触（2026-11-19，台北时间）](#report-hk-recipe-date-mealtype-acceptance) — `HK-recipe-date-mealtype-acceptance.md`
- [轻食记香港真机识别验收](#report-hk-android-deepseek-acceptance) — `HK-Android-DeepSeek-acceptance.md`
- [轻食记：香港服务端持续真实 AI 集成验收（2026-11-19，台北时间）](#report-hk-real-ai-enablement-acceptance) — `HK-real-ai-enablement-acceptance.md`
- [轻食记识别与费用复核](#report-hk-meal-quality-and-cny-review) — `HK-meal-quality-and-cny-review.md`
- [香港 Daybreak 后端部署与验收（2026-12-04）](#report-hk-daybreak-deploy-2026-12-04)

---

<a id="report-m0-audit"></a>
## 轻食记后端迁移 M0 只读审计

审计日期：2026-11-17（Asia/Taipei）。代码基线：`a8794cea6c2dff1a411e77c111db788de0b392a2`，App 0.3.28。开始时工作树干净。仅静态读取源码；未运行 App、测试、构建、服务器操作或 DeepSeek 请求。本报告的“已验证”指代码证据，不代表真机或线上验证。

路径均相对仓库根；下文 `src/` 统一指 `health-ai-app/src/`。证据以文件、函数或行号定位。源代码注释中的 M0/M2 是历史阶段名，不是本次迁移阶段。

### 1. 结论与边界

**已验证**：运行时代码只有三个 `callDeepSeekChat` 调用点：`src/application/jobRunner.ts:319`、`keySetup.ts:79`、`recipeAssistant.ts:69`。统一 HTTP 出口为 `src/infrastructure/deepseek/client.ts:96`，原生 fetch，无模型 SDK（`health-ai-app/package.json` dependencies）。检索范围为 src、scripts、测试及依赖声明；未对 node_modules、编译产物和云服务器作审计。

**已验证**：每日小结不是 AI；`src/features/records/DietSummary.tsx` 调用 `dietPresentation.ts` 的 `dietInsight`，使用本地汇总。单项摄入比例修改也不是 AI；补充说明/局部纠正会重新发送目标照片。不能把这些操作一概新增成独立收费接口。

**设计建议**：后端先接管请求、身份、预算及结果恢复，客户端继续执行既有营养校验、估算、摄入比例与 SQLite 采纳事务。账号只关联设备本地数据集，不自动上传饮食、体重、档案或历史照片。

### 2. 入口与调用链清单

| 功能 | 已验证入口/证据 | 网络及数据依赖 |
|---|---|---|
| 拍照 | `src/app/overlays/CameraOverlay.tsx`；`src/application/submitPhoto.ts:39` submitPhoto | captureSource=camera，先落照片，事务创建 meal/photo/job，再定向执行 jobRunner |
| 相册识别 | `src/app/overlays/AlbumBackfill.tsx`；同一 submitPhoto | captureSource=library，保存拍摄时间/时区及 statistics_date；沿用同一视觉请求 |
| 重新识别 | `src/infrastructure/persistence/mealRepository.ts:234` queueMealCorrection 的 rerecognize 参数；`src/features/meals/MealResultScreen.tsx` | 复用本地照片、新任务；多照片要求指定目标，不能误当新餐或覆盖其他照片 |
| 补充说明、局部/单项纠正 | 同函数；`src/features/meals/CorrectionSheet.tsx`；`src/infrastructure/persistence/replacePhotoRepository.ts:57` applyReplacement | 文字最长1000，目标照片和 baseRevision；多照片结果进入 pending review，由 selectedIndices/removedFoodIds 采纳；不是独立单食物模型 |
| 单项摄入调整 | `src/application/mealEditing.ts` updateIntake；migrations v10 | 本地 setFoodIntake，intake_ratio 为0.25/0.5/1，不发 AI |
| 追加照片 | `src/application/appendMealPhoto.ts`、`mealAppend.ts`、`src/infrastructure/persistence/appendPhotoRepository.ts` | 同视觉 runner，保留归属与采纳协议；失败不能擦掉旧结果 |
| 重拍恢复 | `src/application/submitPhoto.ts` retake；`retakeRecovery.ts`；migrations v9 | retake_operations 独立恢复日志；不能简单删除旧餐再请求 |
| 每日总结 | `src/features/records/DietSummary.tsx` DietSummary、`dietPresentation.ts` dietInsight | 本地 total/target/incompleteCount 和时刻，无模型/Prompt/网络 Schema |
| 食谱 AI | `src/application/recipeAssistant.ts:36` askRecipeAssistant；`src/infrastructure/deepseek/recipeRequest.ts` | 文字目录和最近6轮成功问答，输入300字符；无照片、健康档案和饮食历史 |
| Key 保存/验证/重测 | `src/application/keySetup.ts` prepareKeySetup/confirmKeySetup/retestSavedKey | 格式检查本地；确认后内置测试图执行一次真实视觉请求，30秒；这不是免费连通性探测 |

已移除换图功能的历史任务仍存在兼容过滤：`src/infrastructure/persistence/jobFilters.ts` retiredReplaceJob。迁移不得重新激活这些任务。

### 3. 模型、Prompt 和 JSON 合约

**已验证配置**（`src/infrastructure/deepseek/config.ts:7`）：URL `https://api.deepseek.com/chat/completions`；模型字符串 `deepseek-flash`；识别 Prompt `food-portion-v8`；输出2048 tokens。这里仅证明代码配置，不保证供应商当前可用性和价格。

视觉完整 Prompt 的权威来源是 `src/infrastructure/deepseek/visionRequest.ts` SYSTEM_PROMPT + `portionExamples.ts` PORTION_EXAMPLES；用户消息为 USER_PROMPT + 补充线索。规则含实物分组、背景/共享/重复排除、整道菜和个人摄入分离、饮料标签、份量区间、不猜隐藏成分。不得在迁移时简化或改写这些规则。

请求结构（类型证据：visionRequest.ts ChatCompletionBody/buildRequestBody）：

```ts
{
 model: string,
 messages: [
  {role:'system', content:string},
  {role:'user', content:[{type:'text',text:string},
   {type:'image_url',image_url:{url:'data:image/jpeg;base64,...'}}]}
 ],
 max_tokens:2048, stream:false, thinking:{type:'disabled'},
 response_format?:{type:'json_object'}
}
```

识别默认 jsonMode=false（`src/app/useJobQueue.ts:24`）；不能默默改成强制 JSON 模式。HTTP 返回对象取 `choices[0].message.content:string`、可选 `finish_reason`、model、usage 的 prompt_tokens/completion_tokens/total_tokens/prompt_cache_hit_tokens/prompt_cache_miss_tokens；非法 JSON 或缺 content 为 response_parse（client.ts）。

模型 content 的业务 Schema（`src/domain/recognition/foodRecognition.ts:10–45`、`visionRequest.ts`）：

```ts
type Food = {
 display_name:string; visual_evidence:string;
 estimated_portion_g:number; portion_lower_g:number; portion_upper_g:number;
 kcal:number|null; protein_g:number|null; fat_g:number|null; carbs_g:number|null;
 preparation:string; possible_hidden_ingredients:string[];
 needs_user_confirmation:boolean;
 portion?:{group:string;region:string;
  scope:'meal'|'whole_dish'|'background'|'shared'|'uncertain'|'duplicate';
  kind:'dumpling'|'bun'|'egg'|'sushi'|'staple'|'mixed'|'sauce'|'other';
  size:'small'|'medium'|'large'|'unknown';count?:[number,number];unit_g?:[number,number];basis:string};
 nutrition_reference?:'plain_rice'|'boiled_egg';
};
type Recognition = {
 food_items:Food[];shared_plate_or_portion_ambiguous:boolean;
 unreliable_image:boolean;uncertainty_notes:string[];portion_warning?:boolean;
 excluded_items?:{display_name:string;visual_evidence?:string;preparation?:string;
  exclusion_reason?:string;portion_estimable?:boolean;intake_estimable?:boolean;
  portion:NonNullable<Food['portion']>}[];
};
```

这是可读 Schema 摘要，精确接受/拒绝行为以 `validateFoodRecognition`、`portionValidation.ts`、`beverageEvidence.ts` 为准：最多20项，新请求 requirePortion=true，历史读取宽松；JSON 围栏可剥离；截断 length 拒绝；估算后任何纳入食物仍缺营养则失败。`jobRunner.ts:391` 后执行 parse → estimateRecognizedMeal → completeJob；不能把未经校验的模型 JSON 当最终营养数据。保留 null、缺省、排除项、区间和旧协议字段语义。

食谱使用同模型，Prompt `recipe-recommend-v3`（recipeRequest.ts），目录每菜前5种原料、输出700 tokens、json_object、thinking disabled、stream false。messages 为 system + 成功历史 user/assistant + 本次 user；assistant 历史由校验后 picks 重建。响应 content 为 `{reply:string,recommendations:[{id:string,reason:string}]}`；客户端变为 `{reply,picks}`。`src/domain/recipes/recommendation.ts` 限最多3项、目录ID存在、去重、当前输入的酒类许可；Prompt 80/50字与解析裁剪300/120字不是同一个限制，迁移须保持。无照片。

Key 验证使用独立 KEY_CHECK_SYSTEM_PROMPT 和内置 KEY_TEST_IMAGE_BASE64，2048 tokens、jsonMode=false；只要求成功且非空 content，不验证食品 Schema（keySetup.ts:85）。后端账号登录不能继续触发此付费测试。

### 4. 照片、安全与异常行为

**已验证**：`src/infrastructure/photos/photoStore.ts` 最大源文件40 MiB，主图2048/质量0.85，缩略图320/0.8，私有 photos 路径、SHA256和大小；先临时文件再正式落盘。上传再次压为最长边1280、JPEG0.7、base64最多6×1024×1024字符（不是6 MiB二进制），内联 JSON，无独立远端文件上传接口。`imagePrep.ts` 释放原生图像引用/缓存；EXIF完全剥离仅有代码意图，真机仍待核实。

**已验证**：client.ts 默认60秒 AbortController，调用本身无重试。`domain/jobs/jobPolicy.ts` 定义最多3尝试、30秒/120秒退避、3分钟租约；但实际 `jobRunner.ts:342–363` 对已发送后取消、无HTTP状态等标记 delivery_uncertain，不按普通网络错误直接重发。`mealRepository.ts` reserveRequest/startReservedMealRequest/grantJobConsent 与 job_request_attempts 约束发送次数及Key实例。启动/前后台无目标job的 runQueue 使用 localOnly（useJobQueue.ts），恢复不能自动收费。

已知 HTTP 错误分类在 `src/infrastructure/deepseek/errors.ts`；认证和余额问题暂停Key，响应解析/图片/参数错误终止，符合授权条件的429/服务错误才按策略退避。识别失败保留旧有效快照（`mealStatusSync.ts`）；结果保存失败也必须与上游是否已计费分开处理。

食谱30秒，inFlight + withKeyGate，识别忙时拒绝；每点击授权一次，任何失败不自动重试。数据库只记长度、轮次、tokens、结果类别；响应成功但解析失败仍记 succeeded + response_parse（recipeAssistant.ts）。现有 SQLite 账目并非货币账本，也不能提供跨设备幂等。

传输开关证据：`transportGate.ts`、`productionTransportGate.ts`、`bootstrap/composition.ts` 按原生身份选择 mock/real/blocked；不能仅靠JS功能开关防误收费。

### 5. 本地数据与账号影响

**已验证**：`src/infrastructure/persistence/expoSqlite.ts:8` 使用单个 health_data.sqlite，初始化共享连接。migrations.ts 当前v1–11，WAL、foreign_keys、secure_delete。没有 user_id；health_profiles 强制 id='local'。

| 本地表/存储 | 需完整保留的关系 |
|---|---|
| meals | client_op_id唯一、revision、统计日期/时区、软删除、user_description |
| meal_photos | meal外键、路径唯一、哈希/大小/来源/状态 |
| ai_jobs | meal/photo外键、唯一idempotency_key、状态/租约/结果/Prompt/tokens |
| food_items | meal_revision、source_photo_id/source_job_id/candidate_index触发器、营养区间、intake_ratio |
| health_profiles / nutrition_plans | input_json、档案revision、确认时间、计划版本、旧计划引用及计算快照 |
| app_settings | 引导标记、Key暂停状态及 health_profile_details_v1 等；不能全部误当全局设置 |
| job_cost_consents / job_request_attempts | Key实例授权、剩余次数、发送状态 |
| retake_operations / data_clear_progress | 崩溃恢复、清除进度 |
| recipe_ai_requests / schema_migrations | 请求审计与迁移版本 |

体重在 `domain/health/nutritionPlan.ts` HealthInput.weightKg，持久化到 health_profiles.input_json 及计划快照（healthRepository.ts）；未发现独立体重时间序列表。不能承诺现有完整体重趋势历史，需确认已发布APK是否另有来源。

启动证据：`src/app/useAppBoot.ts` 创建依赖→恢复清除→恢复任务→prepareStartupState→欢迎/首页；老用户有餐食/Key/档案/引导记录不重走首次进入。新增登录不可先清库或用登录失败阻断本地浏览。

Key证据：`apiKeyStore.ts` 三个 SecureStore 键（key、verified_at、instance），pending先失效后替换；格式20–200可打印非空白ASCII，验证实例绑定；`expoSecureStorage.ts` 按包名隔离。迁移采用独立Token命名空间，不覆盖旧Key槽、不把旧授权当后端授权。最终统一Key仅在服务器。

**设计建议**：本地数据集隔离优先于逐表临时加WHERE条件。保留旧数据库和photos作为 legacy 数据集，建立独立数据集注册表（dataset_id、owner_user_id可空、数据库路径、照片根、迁移状态）。用户首次登录明确选择“将本机历史关联此账号”或“创建空数据集”，不复制到每个新账号；关联是本地元数据变更，无健康上传。新账号各自数据库/照片目录，保留现有表内local单例。旧照片路径通过每数据集 FileOps 根解析，禁止直接移动后让旧引用失效。

退出/切换顺序：停止新提交→递增session generation→取消客户端等待→持久记录在途request_id→撤销会话→清Token和所有UI/食谱内存→关闭旧数据库→切换数据集→恢复本地快照。迟到响应只能写其原数据集且通过revision/operation检查，不能写当前账号；不确定请求下次原账号登录只查询结果。退出不是clearData；离线退出先本地隔离，远端撤销待联网，短期访问Token风险需产品确认。

### 6. 待确认与验证缺口

- 云服务器OS、CPU/RAM/磁盘、域名/TLS、网络区域、现有服务/备份均未检查；“已部署”来自任务背景。
- 模型可用性、vision和json_mode兼容、价格/币种/缓存计价未在线验证；上线前查供应商官方资料，付费探针另行批准。
- 账号登录标识（建议邮箱+密码）、找回通道、已有用户迁移提示、退出后本地访问政策需产品确认。
- 日/月预算、账号配额、并发量、结果短期保存期与数据区域待确认；方案中的数值是初始建议。
- 本次未做真机相机/相册、杀进程、EXIF检查和数据恢复演练；未声明测试通过。
- 后续用脱敏固定响应建立黄金样本，覆盖饮料、共享菜、排除项、旧JSON、单项比例、多照片归属与局部采纳；不能拿真实付费模型随机输出做等价性断言。


---

<a id="report-m1-report"></a>
## M1 后端骨架与接口合约实现报告

日期：2026-11-17。已完整阅读M0两份文档并核对客户端源码。M1代码与离线验证已交付；**Docker Compose和真实PostgreSQL验收尚未完成**，不能将本报告视为全部环境验收通过。停止于M1，不进入M2。

### 交付与文件清单

所有本次代码新增于 `backend/`；未修改App正式源码、UI、SQLite、营养计算或采纳逻辑。既有M0两份文档保留未修改（开始时它们已是未跟踪文件）。

- 工程：`backend/pyproject.toml`、`uv.lock`（含全部传递依赖）、`requirements.lock`（运行依赖精确版本与哈希）、`Dockerfile`、`compose.yaml`、`.env.example`、`.gitignore`、`.dockerignore`、`README.md`。
- 应用：`app/config.py`、`db.py`、`main.py`、`provider.py`、`schemas.py`。
- 迁移：`alembic.ini`、`migrations/env.py`、`migrations/versions/0001_requests.py`；生成的PostgreSQL DDL为 `contracts/initial-postgresql.sql`。
- 合约：`openapi.json`、`contracts/README.md`、`contracts/recognition-output.schema.json`。
- 原约束快照：`contracts/client-reference/{foodRecognition,portionEvidence,portionValidation,beverageEvidence,recommendation}.ts`。
- Prompt及目录：`prompts/bundle.json`，保留完整food-portion-v8、recipe-recommend-v3及嵌入few-shot；目录此前无单独版本，以提取JSON的SHA256标记。
- 工具：`scripts/{extract.mjs,recipe-fixtures.mjs,compatibility.mjs,export_openapi.py}`。
- 测试：`tests/{conftest.py,test_api.py,test_fixtures.py,test_recipe_fixtures.py,test_migration.py,fixtures.json,recipe-fixtures.json}`。
- 本报告：`docs/backend-migration/M1-report.md`。

### 实现范围

7个指定端点全部定义并实现。AI端点必须携带本地Mock测试Bearer Token；配置拒绝生产环境、非mock provider及allow_real_ai=true。生产环境无法启动此M1服务。Compose API只绑定127.0.0.1，数据库无宿主公开端口。没有真实DeepSeek实现、Key配置或出站HTTP调用代码。

SQLAlchemy持久化Mock操作及结果，唯一(owner,operation_id)约束、请求内容哈希、重复请求返回原ID，冲突409；状态查询无副作用。初始表为ai_requests，未创建健康同步表、登录业务、worker或货币账本。未来账号owner外键及attempt/ledger迁移接缝见实施方案；M1单一本地身份不能用于生产多用户。

基础限制：请求体7MiB、图片base64 6Mi字符、有效JPEG及SHA256、最长边1280、文本/历史上限、额外字段拒绝、目录版本验证。日志只允许event/request_id/status，不记录原始URL、请求头、正文或验证输入。启用uvicorn时关闭access log。M3跨进程限流、预算保护未实现。

### 实际运行命令与结果

命令以仓库根或明确的backend工作目录执行，所有测试凭据均是合成的本地Mock字符串。

| 命令/动作 | 结果 |
|---|---|
| `python3 --version`、`node --version`、`command -v uv`、`command -v docker` | 系统Python3.9.6、Node24.22.1、uv可用、Docker未找到 |
| `uv sync --project backend --python 3.12` | 首次默认缓存/安装目录权限失败；切换/tmp目录后网络DNS失败；允许下载后成功安装Python3.12.16及29个包 |
| `UV_CACHE_DIR=/tmp/qingshi-uv UV_PYTHON_INSTALL_DIR=/tmp/qingshi-python uv sync --project backend --python 3.12` | 成功；uv.lock解析33个跨平台包，安装29个本平台包 |
| `uv export --project backend --frozen --no-dev --no-emit-project --format requirements-txt --output-file backend/requirements.lock`（配置/tmp缓存） | 成功，含传递依赖哈希；Docker pip使用--require-hashes |
| `node backend/scripts/extract.mjs`、`node backend/scripts/recipe-fixtures.mjs` | 成功提取完整Prompt与合成fixture |
| `node backend/scripts/compatibility.mjs` | 最终19项断言通过（15+2多图归属+2固定食谱） |
| `node --test --disable-warning=MODULE_TYPELESS_PACKAGE_JSON health-ai-app/__tests__/food-attribution.test.ts health-ai-app/__tests__/portion-estimation.test.ts` | **25测试通过**，0失败；使用测试专用临时数据与fake transport |
| backend内 `.venv/bin/python -m compileall` 对app/migrations/tests（从根使用对应路径） | 通过 |
| backend内 `.venv/bin/ruff format app tests migrations scripts` | 12文件格式化 |
| backend内 `.venv/bin/ruff check app tests migrations scripts` | 通过 |
| backend内 `.venv/bin/pytest -q` | **33测试通过**，0失败；格式化后复跑仍33通过 |
| backend内 `PYTHONPATH=. .venv/bin/python scripts/export_openapi.py` | 导出openapi.json；不连接数据库/供应商 |
| backend内 `MOCK_ACCESS_TOKEN=<synthetic> .venv/bin/alembic upgrade head --sql` | 成功生成PostgreSQL DDL；仅SQL生成，不代表PG执行通过 |
| 本地临时SQLite的 `alembic upgrade head` | 成功；pytest另验证重复upgrade与唯一约束 |
| 本地uvicorn绑定127.0.0.1:18761 | 初次沙箱拒绝绑定，允许本地绑定后启动成功 |
| httpx请求上述本机服务 | 初次沙箱拒绝连接；允许后环境代理返回502；`trust_env=False`直连成功：live/ready=200，食谱Mock创建=202/succeeded，GET/cancel/ack=200 |
| Ctrl-C停止临时uvicorn | 正常关闭完成；无遗留服务 |
| Docker Compose build/up | **未执行：本机无docker命令** |
| `git diff --name-only` | 空；现有已跟踪生产文件无变化；新增文件尚未提交Git |

后端pytest覆盖：正常创建/持久重放、幂等冲突、鉴权、图像/参数错误、请求体限制、状态查询、queued取消和重复取消、成功后取消不抹结果、ACK与非法ACK、跨owner查询404、离线健康检查、OpenAPI、日志敏感数据、配置失败关闭、固定响应传输及迁移。pytest自动阻止所有外发socket连接；测试数据库为独立临时SQLite，不是App数据库。

### 兼容性与差异

- 固定识别fixture来自原合成few-shot，覆盖普通食物、饮料、共享菜和排除项；补充不可靠图片、旧版、非法JSON、length截断。通过真实HTTP处理链保存和回传原content/finish_reason，Node再调用原parseFoodRecognition与estimateRecognizedMeal比较固定基线。
- 多照片使用现有attributionPolicy/validateAttributionSelection断言并运行原food-attribution测试；没有把归属算法迁到Python。既有portion-estimation回归还覆盖临时SQLite、首页及日汇总。
- 食谱固定响应通过端点原样回传，原parseRecommendation验证目录ID和酒类过滤。完整Prompt和目录从原导出值取得，不手工精简。
- 首次兼容比较发现undefined自有属性与JSON省略的差异；修正比较器按JSON序列化比较，null仍保留。未修改客户端解析器或营养结果。
- OpenAPI是传输信封合约；业务content保持字符串，非法JSON/length并不在M1服务端重新解释成营养成功。消费者仍须原有解析/失败处理。结构Schema是新Prompt输出文档，跨字段约束、历史默认值和计算以客户端源码及fixture为准，不声称两套校验器完全等价。
- M1确定性Mock同步生成结果，202通常直接succeeded；不模拟真实网络dispatch/uncertain或生产计费。GET不执行任务；完成后取消保留结果，queued取消可测试；ACK不删除幂等记录。
- 接口新增UUID操作键和目录版本；未来App适配层需要提供，当前正式App不改、不切流量。
- 每日总结仍本地规则，未新增AI功能。

### 零费用与日志证据

真实DeepSeek调用次数：**0**。后端仅MockProvider，无真实HTTP实现；pytest禁止外发socket；Node检查仅导入纯函数及既有fake-transport测试。依赖安装访问软件包源，本机smoke只访问127.0.0.1，不构成AI调用。没有读取或创建真实DeepSeek Key。

日志测试以合成Token、Prompt标记和base64验证不出现敏感数据。此结论限于M1受测日志路径；生产代理/集中日志尚无验证。未配置真实支付、订阅或费用结算。

### 未验证项目及M2前阻断

1. **Docker/真实PostgreSQL**：需可用Docker环境执行compose build/up、PG在线upgrade、重启持久化和并发幂等测试。SQLite验证不能替代PG并发/锁语义。本次不能宣称M1全部自动化验收完成。
2. Docker镜像Python3.12.10与本机3.12.16尚未容器交叉验证；基础镜像按版本固定，未固定镜像摘要。全部Python依赖已锁定版本和哈希。
3. Starlette TestClient报告一条AnyIO BlockingPortal别名弃用警告；当前33测试通过，后续升级依赖前重跑锁定合约。
4. 无真机App接入、无真实模型兼容探针、无云部署/TLS/备份恢复验证；均不在本次已完成项中。
5. M2实施前需确认登录标识/找回方式、历史关联文案和离线退出政策，并完成缺失的PG环境验收。Mock Token只是开发闸门，不能作为账号认证上线。
6. 预算账本、全局并发控制、结果TTL清理及不确定请求对账留M3。M1不得公开部署，也不得启用真实付费Provider。


---

<a id="report-m1-1-environment-validation"></a>
## M1.1 Docker + PostgreSQL真实环境验收报告

2026-11-17（Asia/Taipei）。**授权远程验收已完成，Docker/PostgreSQL技术测试通过；停留M1.1等待审核，不进入M2。** 本报告替换此前“缺少连接信息”的阻断结论。阿里云安全组仍待控制台人工核对，不声称已完成云端安全组审计。

### 实际环境与授权范围

通过用户明确授权的`ssh qingshiji-ecs`，强制BatchMode及PasswordAuthentication=no，使用codex密钥身份与免密sudo。未使用密码认证、未读取或上传私钥。测试目录原先不存在，创建`/opt/qingshiji-m1-test`后仅向其上传后端，不含.env、虚拟环境或真实Key。

实测Ubuntu22.04.5 LTS、x86_64、2CPU、3623MiB内存，无swap；40GB磁盘，开始35GB可用，结束33GB可用。原有SSH、阿里云代理、安全代理及云备份服务保持运行。

Docker原先未安装；使用Ubuntu已有阿里云软件源执行apt-get update/install，安装Docker Engine29.1.3、Compose2.40.3、containerd2.2.1并enable/start Docker。未升级已有系统包，未手工调整防火墙。Docker创建了自身网络/NAT规则，主机UFW原本inactive。

### 实际命令与结果

| 命令/动作 | 实测结果 |
|---|---|
| `ssh -o BatchMode=yes -o PasswordAuthentication=no -o ConnectTimeout=15 qingshiji-ecs ...` | 成功；id确认codex；sudo -n true通过 |
| 远端`uname -a; cat /etc/os-release; nproc; free -h; df -h /; ss -lntup` | 得到上述资源与服务基线；测试目录原不存在 |
| `sudo apt-get update && sudo apt-get install -y docker.io docker-compose-v2 && sudo systemctl enable --now docker` | 成功；未重启原有服务 |
| 打包backend、scp到/tmp、在测试目录解包 | 成功；未复制客户端/App数据库 |
| `sudo ufw status verbose`、`sudo nft list ruleset`、服务与端口检查 | UFW inactive；Docker规则无公网测试端口；原有服务保留 |
| `sudo python3 ops/validate_environment.py` | 首次Docker Hub拉postgres超时，未创建数据库容器；该轮不计通过 |
| 从`public.ecr.aws/docker/library/{postgres:17.4,python:3.12.10-slim}`拉取并打本地标签 | 成功；没有关闭TLS或使用未知镜像代理 |
| 直接PyPI构建 | 下载长时间无进展，后检查无pip/Compose残留进程；该轮未计通过。对旧pip PID的TERM尝试返回No such process，没有杀死其他服务 |
| `sudo env QINGSHI_PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple python3 -u ops/validate_environment.py` | 包源切换后成功安装所有锁定依赖，仍启用pip --require-hashes |
| 发现AppleDouble迁移元数据、修复.dockerignore后重跑 | 构建、启动与全部测试通过 |
| 修复Compose信号转发、补测照片接口，再次执行同命令 | **最终项目qingshi-m11-db3e8b6e9e，退出码0，全部验收通过** |
| 本地`ruff check backend/app backend/tests backend/ops`、backend内`pytest -q` | 静态检查通过，**34 passed，0失败**；AnyIO弃用警告仍在 |
| 最终docker ps/ss/systemctl、inspect退出码 | 测试容器均停止；最终api/db均exit0，API OOMKilled=false；原服务active |

Compose提示缺buildx而未使用Bake，实际docker driver构建成功；不是阻断。构建镜像Python3.12.10与本地Python3.12.16差异已由实际容器端到端验证覆盖。

### 最终PostgreSQL/API证据

最终脱敏证据在 [evidence/M1.1/qingshi-m11-db3e8b6e9e](../backend-migration/evidence/M1.1/qingshi-m11-db3e8b6e9e/summary.json)，服务器同名目录位于`backend/validation-evidence/`。包含baseline.jsonl、restart.jsonl、outage.jsonl、summary.json及api/db-inspection.json。所有断言失败均会非零退出，本次最终summary.passed=true。

| 验收项 | 实测结果 |
|---|---|
| PostgreSQL版本与持久卷 | PostgreSQL17.4；Docker命名卷挂载/var/lib/postgresql/data |
| Alembic | 启动执行upgrade head，随后重复执行两次均成功；未触及客户端SQLite |
| 表/约束/事务 | PostgreSQL读取ai_requests正常，(owner,operation_id)唯一约束存在，flush后rollback无残留行 |
| 同键同payload | 12线程发送24个POST，全部202，同一request_id，数据库严格1行；顺序重放也保持原结果 |
| 同键不同payload | HTTP409 |
| 跨owner | 插入另一个测试owner的任务，以当前Mock身份GET返回404；不代表已开发双账号认证 |
| GET | 重复10次结果不变；实现无Provider调用。另本地计数测试确认16并发Provider仅1次、随后GET不增加调用 |
| 取消/ACK | queued ACK=409；queued重复取消=cancelled；已完成取消保留succeeded；重复ACK保持acked=true |
| 照片识别 | 合成2×2 JPEG在真实PG上POST=202/succeeded，Mock业务JSON可解析，重复提交相同结果 |
| 食谱推荐 | 固定文字Mock请求成功，目录版本有效，原content保留 |
| 容器重启 | 同时restart API和DB后可查询原结果及ACK状态 |
| DB暂不可用 | 停止本项目DB：live200；ready503；任务GET503；创建POST503；重启DB后原数据仍可读 |
| 请求限制/鉴权 | 超过7MiB正文413；无测试Token401 |
| 配置失败关闭 | PROVIDER=deepseek、ALLOW_REAL_AI=true、ENVIRONMENT=production均启动校验失败 |
| 日志哨兵 | 未发现随机测试Token或合成Prompt哨兵；本地测试另覆盖base64/验证输入不泄漏。不是完整生产日志审计 |

最终并发operation_id=`daf1537a-30ff-4b90-b404-5a72b72f95ae`；request_id=`f541ef19-2195-4eb9-8595-169a0880d151`。这些仅为合成测试标识。

### 网络边界与最终状态

实际docker inspect确认API仅`127.0.0.1:50157 → 8000/tcp`；DB的5432/tcp绑定为null，无宿主端口映射。没有开放公网8000或5432，没有修改安全组。测试结束后这些端口均不再监听。

最终项目api/db均退出0，命名卷`qingshi-m11-db3e8b6e9e_pgdata`保留。此前失败及首轮项目同样停止、卷保留，没有执行down -v、prune、DROP或删除其他数据。Docker和containerd作为基础服务仍运行。复查原ssh/hbrclient/aegis/aliyun全部active。

安全组仅凭SSH不能完整验证，本次未调用云控制台/API或读取云凭据；需用户审核所有关联安全组入站规则。本报告只证明实际主机/容器未新增公网业务监听，未进行外部全网端口扫描。

### 修复与新增文件

- `backend/app/main.py`：先flush争取唯一操作键再执行Mock，避免并发重复生成；pool_pre_ping及PG连接超时3秒。禁止直接将该事务内Mock替换为真实网络调用。
- `backend/tests/test_api.py`：新增16并发计数与GET不调用Provider回归。
- `backend/compose.yaml`：随机本机端口支持、可选构建包源；使用`exec uvicorn`解决shell不转发停止信号。修复前exit137，最终复验exit0。
- `backend/Dockerfile`：可配置PIP_INDEX_URL，默认官方源；所有依赖版本与哈希不变。
- `backend/.dockerignore`：排除macOS `._*`/`.DS_Store`。此前Alembic读取AppleDouble文件报null bytes；修复后原迁移直接通过，无需重置数据。
- `backend/ops/{validate_environment.py,validate_inside.py,server-checks.sh,README.md}`：隔离测试、只读检查、环境准备、恢复与清理命令。
- `backend/.gitignore`、`backend/README.md`：忽略服务器测试证据目录，说明操作入口。
- 本报告及`docs/backend-migration/evidence/M1.1/`脱敏证据；`final-state.txt`记录最终现场检查。

### 复现、恢复与清理

详见 [backend/ops/README.md](../../backend/ops/README.md)。服务器内执行：

```sh
cd /opt/qingshiji-m1-test/backend
sudo env QINGSHI_PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple python3 -u ops/validate_environment.py
```

每次新随机项目/端口/凭据，不复用旧测试库；结束stop保留卷。恢复最终项目可精确指定：

```sh
sudo docker start qingshi-m11-db3e8b6e9e-db-1
sudo docker start qingshi-m11-db3e8b6e9e-api-1
# 审核结束后停止：
sudo docker stop qingshi-m11-db3e8b6e9e-api-1 qingshi-m11-db3e8b6e9e-db-1
```

临时.env已销毁，容器保留配置用于恢复；不要公开完整docker inspect或Config.Env。可选容器清理命令在ops说明中，删除后不能直接start恢复；数据卷不自动删除。服务器文件属于root，后续操作沿用sudo，不开放宽松权限。

### M2准入与未验证项

**Docker/PostgreSQL技术阻断已解除，可提交M1.1审核。** 是否正式进入M2仍由用户审核决定；阿里云安全组人工复核、M2登录/找回方式与本地历史关联政策待确认。未验证真实模型、支付、账号系统、真机切流量、生产HTTPS、异机备份恢复或负载容量上限；不把这些宣称为本次通过项。

真实DeepSeek调用严格为0。仅软件包/镜像下载及本机容器HTTP；未新增真实Key或Provider，不修改App数据，不进入M2。


---

<a id="report-m2-a-report"></a>
## 轻食记 M2-A：账号认证后端交付报告

日期：2026-11-17（Asia/Taipei）。**账号后端已实现，并完成隔离服务器验收。停止于M2-A，未进入M2-B或M3。** 正式App、客户端SQLite、照片、营养计算和采纳逻辑均未修改；真实DeepSeek与真实邮件调用为零。

### 1. 交付范围与文件

已阅读M0、M1、M1.1及原实施方案，并核对现有后端。新增/主要修改：

- `backend/app/auth.py`：注册、验证、登录、Access/Refresh、会话撤销、密码恢复/修改、注销、限流和审计。
- `backend/app/auth_schemas.py`、`mail.py`：认证Pydantic合约及可替换Mock邮件接口。
- `backend/app/db.py`、`migrations/versions/0002_auth.py`、`0003_user_idempotency.py`：新增账号表及owner兼容迁移。
- `backend/app/main.py`、`config.py`、`schemas.py`：身份依赖、失败关闭、配置脱敏、就绪检查和统一错误。
- `backend/pyproject.toml`、`uv.lock`、`requirements.lock`、`requirements-test.lock`：锁定Argon2及全部传递依赖/哈希。
- `backend/Dockerfile`、`compose.yaml`、`.env.example`：runtime/validation分阶段构建、仅本机绑定、账号默认鉴权、隔离邮件捕获开关。
- `backend/tests/test_auth.py`及既有测试/fixture配置：账号安全测试和显式M1兼容回归。
- `backend/ops/validate_auth_environment.py`、`validate_auth_inside.py`、`auth_maintenance.py`、`M2-A-runbook.md`：真实PG验收、HTTP/恢复测试、管理员维护命令。
- `backend/README.md`、`openapi.json`、`scripts/export_openapi.py`：当前运行说明及OpenAPI。
- [认证与迁移说明](../backend-migration/M2-A-auth-design.md)、本报告及[evidence/M2-A](../backend-migration/evidence/M2-A/qingshi-m2a-8c15660e53/summary.json)。

没有修改已发布的0001迁移；当前仓库新增后端及文档尚未提交Git。

### 2. 数据库模型

使用SQLAlchemy和PostgreSQL；时间字段为UTC epoch秒，标识为UUID字符串。以下均已实现，精确字段见db.py及追加迁移。

| 表 | 字段及约束 |
|---|---|
| users | id主键、规范化email唯一且允许注销后null、Argon2id password_hash、status CHECK、created_at、email_verified_at、delete_after |
| auth_sessions | id、user_id FK、family_id、device_id、唯一access_hash/refresh_hash、两类到期时间、rotated/revoked；user/family索引 |
| auth_challenges | id、user_id FK、purpose、token_hash、expires、attempts、consumed；只存完整挑战的SHA256 |
| security_audit | id、可空user_id FK、固定event代码、created_at；不存密码、邮箱、Token或密钥正文 |
| auth_rate_limits | HMAC后的用途/来源或主体键、900秒窗口、次数；原子upsert跨进程计数 |
| ai_requests（扩展） | 保留owner及原唯一约束；追加nullable user_id FK/索引；0003追加(user_id,operation_id)唯一约束 |

账号状态：pending_verification、active、disabled、deleting、deleted（匿名墓碑）。管理员CLI可禁用/恢复；恢复按email_verified_at决定active或pending，不绕过邮箱验证。

旧数据不自动认领：历史user_id保持null，原owner/result/op等不变。新任务由服务器鉴权得到user_id，写owner=`user:<UUID>`。默认AUTH_MODE=account拒绝旧Mock Token；legacy_mock只能在ENVIRONMENT=test显式开启，供M1回归，不与真实身份混用。

### 3. API与OpenAPI

完整定义：[backend/openapi.json](../../backend/openapi.json)。错误沿用`{request_id,error:{code,message,retryable,delivery}}`；不会回传验证输入或数据库参数。已声明的Pydantic请求正文禁止额外字段，任务不接收user_id。

| API | 行为 |
|---|---|
| POST /v1/auth/register | 邮箱/密码；202泛化accepted，不返回用户ID或验证密钥；重复注册不覆盖原密码；pending重复注册可重发验证 |
| POST /v1/auth/verify-email | 一次性token；成功激活邮箱 |
| POST /v1/auth/login | 邮箱/密码/device_id；签发Token对；pending可登录读取/me |
| POST /v1/auth/refresh | 轮换Token对；旧Refresh重放触发会话族撤销 |
| POST /v1/auth/logout | Access鉴权，撤销当前设备会话族 |
| POST /v1/auth/logout-all | Access鉴权，撤销全部设备会话 |
| POST /v1/auth/password/forgot | 202泛化accepted；不区分未知邮箱 |
| POST /v1/auth/password/reset | 挑战token+新密码；撤销全部旧会话，不自动验证邮箱 |
| POST /v1/auth/password/change | 当前密码+新密码；撤销全部旧会话，需重新登录 |
| GET /v1/me | 从Access会话返回当前id/email/status |
| DELETE /v1/me | Access+当前密码；202注销处理中及30天保留策略 |

Mock AI接口和业务JSON保持不变，身份默认改为真实账号。pending邮箱对全部AI操作返回403；disabled/deleting/deleted不能继续认证。跨账号任务查询/采纳相关ack/cancel统一404；不同账号可使用同一operation_id，同账号重放保持结果。

### 4. 密码、Token、限流和邮件

Argon2id参数：time_cost=2、memory_cost=19456KiB、parallelism=1；密码12–128字符。登录未知用户仍执行虚拟Argon2验证，错误密码/不存在用户使用相同401；重复注册和忘记密码使用泛化响应。

Access为32随机字节的不透明Bearer Token，默认600秒；Refresh为48随机字节，绝对30天，轮换不延长原到期；临近Refresh到期的Access也受绝对到期约束。两者数据库仅存SHA256。**与原JWT设计建议的差异**：本阶段采用可立即撤销的不透明Token，每次读取服务器会话和账号状态；客户端仍只使用Bearer合约，不可信任或自行解析user_id。

PG刷新按user→session加行锁。每次成功创建同family的新会话行，旧行标rotated；重放旧Refresh撤销整个family，新Token也失效。两个并发刷新结果为200/401，但最终该族被撤销；其他设备不受影响。网络成功响应丢失后重试旧Refresh也采用此保守策略，客户端必须single-flight，必要时重新登录。

验证挑战24小时、重置挑战30分钟，一次性、最多5次尝试；同用途重发使旧挑战失效。每用途/主体900秒最多8次，直接来源IP最多40次，覆盖登录、注册/验证、忘记/重置、刷新及敏感修改；429附Retry-After。来源只取直接peer，不相信X-Forwarded-For；未来代理需要可信代理配置。

Mailer为可替换接口。默认Mock丢弃内容，无真实投递网络；只有隔离ENVIRONMENT=test且MOCK_MAIL_CAPTURE=true时写容器私有0700目录、0600文件。没有公网验证码/密钥读取API。测试使用注入邮箱或容器内私有文件取密钥，不把密钥放进接口响应/日志/报告。配置与SQL异常隐藏输入参数。

### 5. 注销与维护策略

DELETE立即设置deleting，撤销会话、消耗挑战、清除本账号服务器AI缓存结果并保留操作墓碑；账号无法继续登录。30天后由`auth_maintenance.py purge`匿名化email/password、删除会话和挑战，保留UUID墓碑及必要审计。审计保留90天；过期挑战/会话可于到期一天后清理。管理员disable/enable也会撤销会话。

**未安装全局定时任务**：提供明确维护命令与测试，正式运行前需安排周期purge及备份过期策略。30天清理在测试中以注入时钟验证，没有等待真实30天；不声称已验证90天自然运行。无取消注销/恢复注销账号接口。所有操作只涉及服务端账号/请求缓存，不接触移动端SQLite或照片。

### 6. 实际测试命令与结果

| 命令/动作 | 结果 |
|---|---|
| 使用/tmp缓存的`uv sync --project backend --python 3.12` | 成功安装锁定argon2-cffi23.1.0及绑定依赖 |
| `uv export --frozen ...`分别导出运行/测试requirements | 成功，版本和哈希明确；Docker安装启用--require-hashes |
| backend内`.venv/bin/pytest -q` | **50 passed、1 skipped**；唯一skip是PG行锁并发刷新；证据local/pytest.txt |
| backend内`.venv/bin/ruff check app tests migrations ops` | 通过；证据local/ruff.txt |
| `node backend/scripts/compatibility.mjs` | 19项客户端Prompt/识别营养/多图归属/食谱兼容断言通过 |
| backend内`PYTHONPATH=. .venv/bin/python scripts/export_openapi.py` | OpenAPI成功导出 |
| SCP至独立m2a-auth-release目录 | 首次连接被远端关闭导致上传失败；重试成功，未触及M1目录/卷 |
| 服务器`sudo env QINGSHI_PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple python3 -u ops/validate_auth_environment.py` | 两轮隔离测试均通过；最终项目qingshi-m2a-8c15660e53 |
| validation容器`python -m pytest -q tests` | **51 passed，0 skipped，0 failed，20.88秒**；含真实PG并发刷新 |
| 真实容器HTTP阶段baseline/restart/outage/recovery | 全部通过；详见jsonl证据 |
| 敏感日志容器内扫描 | 密码、Token、邮箱验证密钥及邮箱均未发现，导出仅通过标记 |

服务器测试有8条非失败警告：Starlette/AnyIO弃用、Pydantic repr字段元数据警告、非root测试容器无法写pytest缓存。无测试失败，不将警告隐藏为零。

### 7. PostgreSQL与服务器实测

目标Ubuntu22.04开发ECS，Docker/Compose沿用M1.1。测试运行于`/opt/qingshiji-m1-test/m2a-auth-release/backend`，并创建独立随机Compose项目/卷/凭据/端口。**没有升级、清空或删除旧M1卷**；迁移保留证明使用新隔离数据库中实际0001旧表及历史行，而非声称原卷已升级。

- 建0001，写入legacy-m2a-evidence历史行，再升级head到0003并重复upgrade。
- 旧id/owner/op/hash/result保持，user_id仍null；证据legacy-preserved.txt。
- 注册/验证/重置/注销、尝试限制、Token到期、密码修改撤销及双用户隔离在真实PG独立schema测试。
- 并发Refresh实测200/401，新Token因重放撤销；不是SQLite模拟结论。
- 两个真实HTTP账号可用同一操作键创建不同任务；跨账号GET404，同账号重放结果稳定。
- 模拟刷新成功响应丢失，再重放旧Refresh得到401；这是应用层响应丢弃模拟，不是破坏SSH或全局网络。
- 实际restart API/PG后，Access、Refresh、用户和任务仍可用；实际停止PG后live200、ready/me/任务503，恢复后原会话可刷新。
- 实际inspect检查API只绑定127.0.0.1:36347；DB5432无宿主映射。安全组未修改，未开放公网注册。
- 最终测试容器已停止，卷和测试schema保留。原有SSH/备份/代理服务的最终检查另见final-state.txt。

### 8. 兼容性与限制

旧M1幂等/响应fixture和识别业务语义保留；旧Mock鉴权只在显式隔离测试启用。真实账号默认无法读取或认领旧M1任务。没有实现健康数据云同步、App账号UI、本地多账号隔离、真实AI或费用账本。

真实邮件服务、生产HTTPS、云安全组控制台审计、真实用户投递、密码泄露库检查、大规模负载、异机备份/恢复、自然时间长期清理均未验证。这里不是公网或生产发布授权。没有MFA/第三方登录扩展，不属于本阶段交付。

### 9. M2-B依赖与准入事项

M2-A服务端与隔离PG验收已完成，可供审核。M2-B开始前仍需用户明确授权并确定本地数据集隔离、旧历史关联与退出/切换账号规则；必须实现SecureStore存储、single-flight刷新、重放撤销后的重新登录流程，不能把登录当健康云同步。

真实用户使用前还需配置获批的真实邮件、HTTPS、可信代理限流、周期purge与备份保留规则，并核对阿里云安全组。本文没有批准或执行这些后续上线操作。

**真实DeepSeek/真实邮件/短信调用均为0。已停止M2-A测试资源，等待审核，不进入M2-B或M3。**


---

<a id="report-m2-b-report"></a>
## 轻食记 M2-B：App 账号接入与本地多账号隔离

验收日期：2026-11-17（Asia/Taipei）。App 基线 0.3.28。范围为开发开关下的 Android 账号与本地数据集；完成后停在 M2-B，等待审核。

### 1. 结论与证据边界

**已实现并测试**：独立账号 API Client、不透明 Token 会话管理、账号页面、每账号独立 SQLite/照片根目录、历史关联前原生一致性备份和持久恢复日志、切换时完整业务子树卸载及旧连接租约失效。默认正式功能关闭。没有新增健康云同步表，没有迁移正式 AI 请求路径，没有配置真实 Key、邮件或支付。

**实际验收**：macOS 本地自动化；Android 15 / API 35、型号 `23013RK75C` 的 USB 真机。独立应用 ID `com.aihealth.mvp.accounttest2`，本机合成认证服务和合成照片。设备原有 `com.aihealth.mvp`、`.dev` 的数据未读写、未覆盖安装、未清除。早期另一个独立包 `.accounttest` 的测试数据也保留。

**未验证**：正式旧安装 APK 升级、真实 HTTPS 服务联调和真实邮件投递、飞行模式下的实际无线断网、大规模/低存储迁移、完整账号管理页面的逐项真机回归。不能据此宣称正式用户升级或公网账号可上线。M3 准入结论见第 11 节。

主要证据：[自动化结果摘要](../backend-migration/evidence/M2-B/verification-summary.json)、[真机16项结果](../backend-migration/evidence/M2-B/device-checks.json)、[真机诊断截图](../backend-migration/evidence/M2-B/device-checks.png)、[UI检查](../backend-migration/evidence/M2-B/ui-checks.json)、[账号页](../backend-migration/evidence/M2-B/ui-account.png)、[A恢复页](../backend-migration/evidence/M2-B/ui-a-restored.png)、[新账号空数据页](../backend-migration/evidence/M2-B/ui-new-account-empty.png)、[日志/安全存储检查](../backend-migration/evidence/M2-B/privacy-check.json)、两份 [备份1](../backend-migration/evidence/M2-B/backup-manifest-1.json) / [备份2](../backend-migration/evidence/M2-B/backup-manifest-2.json)。这些文件只有合成数据；诊断断言总数16，其中最后一项为完成标记。

### 2. 阅读与源码审计

已读取 M0、实施方案、M1、M1.1、M2-A 报告、`backend/openapi.json` 及现有实现。以下路径均相对仓库根，`src/` 指 `health-ai-app/src/`。

| 已验证事实 | 源码证据与本阶段处理 |
|---|---|
| 原健康库为单例 `health_data.sqlite`，迁移启用 WAL | `src/infrastructure/persistence/expoSqlite.ts`、`migrations.ts`（v1–v11）。不改变健康表；账号模式改用独立原生连接并运行原迁移 |
| 档案 local ID 与营养计算依赖库内部状态 | `src/application/healthPlanning.ts`、原 migrations。保留原 ID、公式和结果；数据库文件隔离，无临时 WHERE owner 过滤 |
| FileOps 与数据库保存相对照片路径，原生 promoteJpeg 固定写原 photos 目录 | `src/infrastructure/photos/expoFileOps.ts`、`modules/photo-temp`。保留 legacy 原路径；新数据集将已编码原生临时 JPEG 复制到自己的根目录，再沿用原临时资源释放流程 |
| 恢复、重拍、追加、纠正与费用同意属于原数据库事务 | `src/application/jobRunner.ts`、`retakeRecovery.ts`、`recoveryCoordinator.ts` 和 persistence repositories。注入不可变的库/文件依赖；不更改采纳和营养业务 JSON |
| 原任务存在发送不确定状态，不可因启动/切换自动重发 | `src/application/jobRunner.ts`、`src/app/useJobQueue.ts`。卸载中止当前 controller，维护屏障等待旧作业收尾；继续保留 delivery_uncertain/localOnly 策略 |
| 根 App 管理唯一 Android 返回键监听 | `App.tsx`。账号页面通过 Context 注册返回处理，未新增第二个 BackHandler 监听 |
| 原 SecureStore 是 BYOK 存储 | `src/infrastructure/secrets/apiKeyStore.ts`。账号用新键，旧键不覆盖；新数据集的 BYOK 使用独立前缀 |
| 每日小结是本地计算 | `src/features/records/DietSummary.tsx`。未改成 AI 功能 |

### 3. 新增和修改文件

新增：

- `src/application/accounts/api.ts`：HTTPS Client、响应验证、分类错误。
- `src/application/accounts/session.ts`：Token 生命周期和 generation fence。
- `src/application/accounts/datasets.ts`：注册表、关联日志、连接租约。
- `src/application/accounts/mock.ts`：离线合成账号服务，独立 SecureStore 槽位。
- `src/application/accounts/context.tsx`、`runtime.ts`：UI入口和应用层运行时出口。
- `src/infrastructure/accounts/nativeRuntime.ts`：原生 SQLite、备份、带根目录的依赖。
- `src/infrastructure/accounts/archiveGuard.ts`：关闭开发功能时，禁止把已认领的旧库暴露成游客库。
- `src/config/accountFlags.ts`：默认关闭，要求 `__DEV__` 且显式 `EXPO_PUBLIC_ACCOUNT_DEV=true`。
- `src/app/accounts/AccountBoundary.tsx`：启动恢复、关联选择、切换屏障和整树重挂载。
- `src/features/accounts/AccountScreen.tsx`：登录、注册、验证、找回/重置、修改密码、账号资料、单设备/全部退出、注销二次确认、首次历史选择。
- `src/application/accounts/deviceChecks.ts`、`src/app/accounts/AccountDeviceChecks.tsx`、`AccountDeviceChecksDisabled.tsx`：受独立包名及开发标志双重限制的真机合成验收。
- `health-ai-app/__tests__/accounts.test.ts`、`__tests__/ui/accounts.test.tsx`：16项账号核心测试、3项账号UI测试。
- `health-ai-app/scripts/accounts/stage-device-test.sh`：在新临时目录准备独立测试工程，保留本地原生模块。
- 本报告及 `docs/backend-migration/evidence/M2-B/` 证据。

修改：

- `health-ai-app/App.tsx`：开发功能懒加载包装、唯一返回键分派。
- `src/bootstrap/composition.ts`：仅账号开发模式注入数据集依赖及离线 AI transport；正式模式仍使用原依赖。
- `src/app/useJobQueue.ts`：组件卸载中止当前任务。
- `src/features/me/StaticScreens.tsx`：开发账号入口、账号资料入口和开发模式隐私说明；空数据集也能管理已登录账号。
- `src/infrastructure/photos/expoFileOps.ts`：工厂式根目录；legacy 导出保持原语义。
- `src/infrastructure/persistence/expoSqlite.ts`：打开旧库前执行已认领保护。
- `health-ai-app/metro.config.js`、`scripts/architecture-audit.ts`：正式包替换真机诊断模块。
- `health-ai-app/__tests__/wave1-guards.test.ts`：只允许 `accountFlags.ts` 使用集中开发门控，其余原保护继续生效。

本阶段未修改 `backend/`、App 健康 migrations、食物解析/营养计算、Prompt、采纳协议或正式 Android 包配置。没有新增 npm 依赖。

### 4. API 与 Token 生命周期

合约来源：`backend/openapi.json` 和 M2-A 已实现 `/v1/auth/password/change`。账号 Client 独立于既有 AI Client，不向服务器发送客户端 user_id。

| 方法与路径 | 客户端请求正文/行为 |
|---|---|
| POST /v1/auth/register | email、password；accepted不当成自动登录 |
| POST /v1/auth/verify-email | token；待验证用户可登录查看 /me 和验证入口 |
| POST /v1/auth/login | email、password、device_id；再用 Access 读取 /me，校验后才选数据集 |
| POST /v1/auth/refresh | refresh_token；single-flight |
| POST /v1/auth/logout | Bearer，空对象；本地退出与远程撤销分别处理 |
| POST /v1/auth/logout-all | Bearer，空对象；过期时尝试刷新后撤销 |
| POST /v1/auth/password/forgot | email；泛化提示 |
| POST /v1/auth/password/reset | token、password；成功清当前会话 |
| POST /v1/auth/password/change | current_password、password；成功清当前会话 |
| GET /v1/me | Bearer；id、email（可null）、status |
| DELETE /v1/me | Bearer + password；二次确认，清会话，不清本机数据 |

Access/Refresh 完全不透明，不拆分 JWT、不解析声明。Access 只在内存，按服务端 expires_in 提前5秒刷新。Refresh 和必要缓存资料写入 SecureStore 的单个 JSON 信封 `qingshi_account_session_v1`。写入串行，generation 在登录/退出改变，迟到成功结果不得恢复旧会话。

刷新在发出请求**之前**持久化 rotating，并移除旧 Refresh；成功后原子替换整个信封。响应丢失、网络错误或进程在中途结束，下次要求重新登录，不重放旧 Refresh。代价是一次不确定故障会要求重新登录；不会清本机数据。并发已发 Access 请求遇401，复用已经更新的 Access，最多刷新重试一次。403、429、网络、5xx不走无限重试。HTTP 超时15秒，拒绝 HTTP、URL凭据/查询串/片段和重定向；不把服务端原始错误正文显示或记录。

缓存身份保留用于离线查看该账号已有关联数据；远程撤销后凭据失效并提示重新登录，本机记录保留。显式退出则清缓存身份并切换游客数据集。断网退出若远程撤销未确认，界面明确提示。注销不释放已认领历史给其他账号。

本机 Mock 只用于合成验收，状态在另外的加密 SecureStore 槽位，密码仅测试摘要；不是生产 Argon2/限流实现。验证/重置密钥只由本机私有测试控制取得，没有公网接口、日志或URL。生产邮箱/限流由 M2-A 服务负责。

### 5. 数据集、照片、历史关联

```text
SQLite/account_registry.sqlite
  datasets(dataset_id PK, owner_user_id UNIQUE nullable,
           db_name UNIQUE, root UNIQUE, legacy)
  dataset_claims(dataset_id PK, owner_user_id,
                 stage: backing_up / verified / committed, manifest_json)
SQLite/health_data.sqlite                 # legacy，原地保留
SQLite/dataset_<random-uuid>.sqlite        # 每账号或游客独立库及其WAL/SHM
files/photos/...                          # legacy，URI不变
files/datasets/<uuid>/photos/...          # 新账号照片
files/account-backups/<backup-id>/health.sqlite
files/account-backups/<backup-id>/photos/...
files/account-backups/<backup-id>/manifest.json
```

每个 owner 至多一个数据集。每次登录未知 owner，明确选择“关联现有记录”或“空数据集”。旧库已认领/被别的账号预留时不提供关联按钮。退出后，已认领旧库不再作为游客库，使用独立游客库。未登录的原有用户仍可查看未关联旧记录，认证故障不清库、不要求先迁移。

关联步骤：关闭业务UI和旧连接 → 持久记录 backing_up 及预留 owner → 原生 `SQLite.backupDatabaseAsync` 复制包含已提交 WAL 的一致快照 → integrity_check、逐表行数比较、local_saved照片存在检查、全部照片和缩略图复制/大小/SHA256校验 → 关闭快照后计算数据库SHA256、写manifest → verified → 单事务设置 owner 并 committed。源数据库和照片不移动、不删除；不直接复制仍打开的 sqlite 主文件。实际两份manifest显示：schema_migrations=11，meals=1、meal_photos=1、ai_jobs=1、health_profiles=1、nutrition_plans=1；两张主/缩略照片均保留校验信息。

崩溃恢复：从持久注册表找预留owner，只有该账号可继续，重新生成完整备份再提交；旧备份保留。未完成关联不能改选空库绕过恢复，避免锁死/孤立历史。失败不提交 owner，不删除源文件。照片不存在或校验失败则关闭提交并提示检查。

**回滚/恢复方案**：

1. 未提交关联时重启开发App、登录原预留账号继续；保留原库和所有备份。不手工删除注册表或 WAL。
2. 已提交后优先使用带同一注册表/隔离保护的修复版本。关闭开发标志的本版本会拒绝把已认领legacy当游客打开。
3. 不支持直接降级到完全不认识注册表的旧二进制；它可能绕过隔离。不得用删除registry、清App或覆盖health_data.sqlite的方式回滚。
4. 数据损坏时先保留完整私有目录与SecureStore关联状态，停App后由恢复版本把已校验快照还原到**新的**数据集并重验照片/行数，再经用户审核原子切换注册表。此人工恢复工具尚未实现，不能宣称已演练灾难恢复。

大数据快照/照片哈希目前会读取文件内容到内存；在2GB级历史/低空间设备上的压力与磁盘容量预检尚待专项验收。失败保留源文件，但可能保留部分备份，占用空间；没有自动清理旧备份或用户数据。

### 6. 切换与任务安全

`AccountBoundary` 先停止渲染整个原 AppContent，等待 effect 清理和维护屏障。useJobQueue abort 后，原不确定发送通过既有事务记账；数据集 lease 停止接收新工作，等待已开始操作结束，再 `closeAsync`。新库迁移和选取完成后重建业务子树，导航、详情、食谱对话、照片引用均重新初始化。账号页覆盖期间底层视图 display:none，避免无障碍树读到背后档案。

DB/FileOps/KeyStore 代理捕获原 lease 和根目录，绝不把旧对象改指向新库；旧网络/压缩回调不能写入B。同步 toUri 只是对原根目录的纯映射，允许最后一次卸载前渲染，异步读写仍拒绝。原生图片缓存没有增加全局清除；通过卸载引用和不同URI隔离，不宣称对操作系统内存作密码学擦除。

开发 Fast Refresh 将原生运行时放在 globalThis，初始化先 quiesce，避免热重载丢失旧连接或同时刷新。改变后端地址需要冷启动。维护屏障期间不启动新识别。旧AI任务保存在原库，切换/重启不自动恢复收费发送。Core测试直接运行既有 jobRunner，取消后检查 delivery_uncertain，再 localOnly 执行不会产生第二次发送。

### 7. 自动化实测

环境：Node v24.22.1、npm 11.19.1，已有锁文件依赖；没有额外联网安装。最后源码检查成功：

```sh
cd health-ai-app
node --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON __tests__/accounts.test.ts
npm run verify
bash -n scripts/accounts/stage-device-test.sh
scripts/accounts/stage-device-test.sh
cd ..
git diff --check
```

| 检查 | 实际结果 |
|---|---|
| 账号核心定向测试 | 最终16项，通过；包含12并发刷新、过期Access、响应丢失、rotating崩溃、远程撤销、迟到结果、重置/注销、真实Node SQLite A/B与恢复、原jobRunner不确定发送、HTTP字段/错误脱敏 |
| `npm run verify` typecheck/lint/architecture | 通过 |
| Node全量 | 787项：785通过，2项既有跳过，0失败 |
| Jest UI全量 | 36 suites / 360 tests 全通过；其中账号UI3项 |
| secret scan | 通过 |
| Android正式模式bundle审计 | 通过，2,957,823 bytes；四个正式替换模块，无诊断标记 |
| staging脚本 | bash语法通过；实际创建新临时目录，保留原生模块，未自动安装/覆盖设备App |
| diff whitespace | 通过 |

测试详细用例见 `__tests__/accounts.test.ts` 和 `__tests__/ui/accounts.test.tsx`。错误分类覆盖401/403/429/503/网络；未验证邮箱可登录并验证，与M2-A一致。没有在本阶段把App AI接到账号后端；未验证邮箱的付费AI拒绝仍是服务端边界。

过程中曾在仓库根而非 `health-ai-app` 运行 npm verify，返回缺少该根 package.json，随后切到正确目录成功；不计作通过。完整最终日志保存在本机 `/tmp/qingshi-m2b-verify-final.log`，关键结果摘录已在本报告列明。

### 8. Android 真机实测与复现

实际构建在 `/tmp/qingshi-m2b-device`，没有生成/修改正式App的原生工程。首次隔离构建遗漏本地 modules 的 android 目录，导致 NativeConfig 不可用；修复staging保留原生模块并重新构建，最终Gradle BUILD SUCCESSFUL（约30秒）。通过 `adb install` 仅安装独立测试包；签名不兼容时禁止卸载清数据，应停止检查。

最终运行过的核心命令：

```sh
adb devices
# 新工程可用脚本输出的目录替换下面 /tmp/qingshi-m2b-device
cd /tmp/qingshi-m2b-device
APP_VARIANT=development npx --no-install expo prebuild --platform android --no-install
cd android
./gradlew :app:assembleDebug -PreactNativeArchitectures=arm64-v8a --console=plain
adb install -r app/build/outputs/apk/debug/app-debug.apk
cd ..
APP_VARIANT=development EXPO_PUBLIC_ACCOUNT_DEV=true EXPO_PUBLIC_ACCOUNT_DIAGNOSTICS=true \
EXPO_PUBLIC_PHOTO_TEMP_PROTOTYPE=false EXPO_PUBLIC_INTERNAL_BUILD=false \
npx --no-install expo start --dev-client --port 8087 --localhost
# 另一个终端；只转发本地USB，不开放Mock服务公网端口
adb reverse tcp:8087 tcp:8087
adb shell am start -a android.intent.action.VIEW \
  -d 'exp+app://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8087' \
  com.aihealth.mvp.accounttest2
# 点击 开始/继续验收，看到 KILL_READY 后才强制停止
adb shell am force-stop com.aihealth.mvp.accounttest2
# 同一deep link重启，点击 开始/继续验收，直至PASS
adb exec-out run-as com.aihealth.mvp.accounttest2 cat files/account-device-results.json
adb shell getprop ro.build.version.release
adb shell getprop ro.build.version.sdk
```

此开发 APK 的 Metro HTTP 仅用于USB调试 JS，账号 HTTP Client 始终要求HTTPS；未在正式Android包启用明文HTTP。诊断入口只允许独立测试包和双开发标志；正式Metro解析替换成空模块。离线合成账号模式不需要 ECS，不对公网开放任何端口。

| 任务要求 | 证据与结果 |
|---|---|
| 新安装注册/邮箱验证/登录 | 真实UI操作合成 `synthetic-ui@example.com`，仅本机验证信息，成功 |
| 旧版历史保留 | 在隔离App原legacy库用原submitPhoto/healthPlanning生成1餐+档案+计划，11版schema；照片/快照校验通过。**不是**真实旧APK覆盖升级 |
| 关联A，A退出/B登录，再A返回 | 原生诊断16项通过：B空库/无A档案、照片独立，A照片SHA和档案计划恢复，B记录不出现在A |
| 关联中强杀进程 | KILL_READY后实际 `am force-stop`；重启恢复预留owner，另一账号不能认领，两份备份均保留 |
| UI切换 | A退出回空游客，新账号只显示空数据集选项；返回A显示64kg/2230kcal |
| Token持久恢复 | 真机SecureStore恢复并轮换；其他设备撤销/并发/丢响应由自动化注入验证 |
| SQLite/照片路径 | 真实Expo SQLite、WAL备份、照片SHA、原URI和新namespace均通过；所有历史版本组合升级未穷举 |
| AI迟到/自动重发 | 真机旧连接租约拒绝迟到写；Node原jobRunner发送中取消保持uncertain，不自动重发 |
| 日志/安全存储 | 只读当前测试进程日志，已知合成密码/邮箱、Token字段/照片编码匹配0；SecureStore XML无已知密码/邮箱明文。没有导出Token。非全系统取证 |
| 无付费操作 | 本机合成auth、注入离线AI、无真实Key/邮箱配置；未调用真实DeepSeek、邮件或短信 |

真机UI发现并修复：旧连接在Fast Refresh中被提前关闭；旧最后渲染toUri误触 lease；root重复BackHandler；初次迁移中改选空库绕过未完关联；空数据集已登录入口文案；账号覆盖页底层无障碍节点可见（改为display:none后实测仅账号节点）。初次 `.accounttest` 的误选已停止，没有删除或重置原始合成库，随后使用 `.accounttest2` 独立复验。

清理/恢复：结束本次Metro进程、`adb shell am force-stop com.aihealth.mvp.accounttest2`、`adb reverse --remove tcp:8087`。不执行 `pm clear`、uninstall、删除 SQLite/照片/备份、adb kill-server 或全局logcat清理。实际已强制停止独立测试包、移除8087转发并结束本次Metro；已安装测试包/数据保留供审核，重新启动Metro和deep link可继续查看。

### 9. 隐私与生产边界

默认 `EXPO_PUBLIC_ACCOUNT_DEV` 未设置：无账号UI、无账号恢复网络。release即使误设true，`__DEV__=false`也关闭。正式AI transport、Key校验、营养计算和采纳仍为原实现；开发账号模式只用离线AI，绝无统一DeepSeek Key。

新账号的SQLite与照片保存在App私有目录，不做服务器健康同步；Refresh在SecureStore，不进入AsyncStorage、URL和日志。既有BYOK键不覆盖。并不提供每账号数据库加密、设备失窃保护或生物识别锁；缓存owner离线阅览是本阶段明确行为，应在正式安全策略中确认。账号注销后本地数据保留但不允许转给其他账号，账号不可再登录时的本地导出/恢复政策待确认。

### 10. 未完成或未验证

- 无正式HTTPS域名/证书和真实邮件；本阶段没有连接ECS，也没有用HTTP隧道绕过Client限制。真实M2-A请求响应、Token撤销、服务器故障到App的集成验收尚缺；M2-A自身PostgreSQL验收不等于客户端联调。
- 原有正式App的原地升级和真实历史没有触碰；需要专门的脱敏升级样本、真实历史版本矩阵。
- 断网本地读取/凭据不确定与服务不可用有自动化模拟；未切换用户手机的全局飞行模式或网络设置。
- 修改密码、找回/重置、注销、全部退出实现了入口/API；其中重置/注销会话清理有核心测试，未逐项完成真机UI回归与真实服务联调。
- 识别、重新识别、追加与局部纠正的既有全量测试通过；未逐个在真机识别页面发模拟识别期间切换账号。真机验证的是原submitPhoto流程、旧AI任务保存和迟到DB写拒绝；Node覆盖发送中取消不重发。
- 高存储量、磁盘不足、备份中系统断电、坏盘、损坏registry和人工恢复工具尚未验收。源文件不删除，但部分备份的用户可见管理尚未实现。
- 尚未用带签名的正式release APK在设备验证门控；已执行源码门控测试及正式Metro包审计。
- 合成Mock不实现生产邮箱频控/完整Token期限/Argon2；这些由M2-A负责。不能把Mock部署成公开认证服务。

### 11. M3 准入判断

**当前不认定已满足完整M3准入。** M2-B开发实现、自动化和核心原生隔离/崩溃恢复证据已具备，可进行代码审核。M3前至少补齐：受信HTTPS上的M2-A客户端联调与撤销/故障验收、脱敏旧APK升级、完整账号/识别交互真机矩阵、低空间/大历史备份与可操作恢复方案，并确认离线缓存身份和注销后本地访问政策。正式邮件和公开注册上线需单独批准。

本次不自动进入M3/M4，不部署公网服务，不进行收费操作。等待审核。


---

<a id="report-m2-b1-preflight"></a>
## M2-B.1 只读预检

日期：2026-11-17。阶段一在修改实现和启动测试前完成。后续状态见 M2-B1-validation-report.md。标签：PASS 已实测；FAIL 实测不满足；BLOCKED 缺少外部前提；UNVERIFIED 未实测。

### 工作区与基线

- PASS：HEAD `a8794cea6c2dff1a411e77c111db788de0b392a2`；App package.json=0.3.28/vc44。不是干净工作区，M0–M2-B成果主要尚未提交；见 [git-before.txt](../backend-migration/evidence/M2-B1/git-before.txt)。不重置、不回退已有改动，不推送Git。
- PASS：已读 M1.1、M2-A、M2-B报告；本轮只补充验收，不重建账号业务。

### ECS 实际现场

2026-11-17 14:28 UTC，通过密钥 `ssh -o BatchMode=yes -o PasswordAuthentication=no qingshiji-ecs` 只读检查。

- PASS：Ubuntu内核5.15.0-198-generic，Docker29.1.3 / Compose2.40.3；根分区40GB，33GB可用。
- PASS：存在 `/opt/qingshiji-m1-test/m2a-auth-release/backend/{compose.yaml,openapi.json}` 和 M2-A两个保留Compose项目。最终项目 `qingshi-m2a-8c15660e53` 的API/PG均Exited(0)，不是运行中的服务。
- PASS：该API保留绑定127.0.0.1:36347→8000；PG无宿主映射，命名卷 `qingshi-m2a-8c15660e53_pgdata` 保留。M1.1等其他卷也保留。本轮未启动、迁移、清空或覆盖这些卷。
- BLOCKED：`ss -lntp`无80/443业务监听；未发现 `/etc/letsencrypt/live`、nginx/caddy配置目录或测试目录代理配置。没有获知有效受信HTTPS域名/API地址。不能声称系统其他位置绝无证书，但现有证据不足以验证HTTPS。
- 按用户要求停止真实公网联调；不新建自签证书、不关闭TLS校验、不改安全组、不开放注册或数据库。仅SSH可达不等于HTTPS可用。也不因缺HTTPS而无目的重启旧M2-A容器。

### APK / 签名 / 设备

- PASS：artifacts实际有 `health-ai-app/artifacts/轻食记-0.3.28-vc44-release-arm64.apk`，aapt确认包名com.aihealth.mvp、versionName0.3.28、versionCode44、targetSdk36。用户本轮明确确认分发基线为0.3.28/vc44。
- PASS：apksigner验证签名成功；证书SHA256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`，见certificate/sha256证据。
- BLOCKED：仓库内未找到原发行keystore/credentials文件；证书指纹不等于具备签名私钥。不得构建/发布正式APK；只有同签名的隔离升级候选具备时才能覆盖测试安装。
- PASS：USB设备型号23013RK75C，Android15/API35；包含独立accounttest2与正式com.aihealth.mvp。只读dumpsys显示手机正式包为0.3.22/vc38；不会覆盖、卸载或读取其私有健康数据。
- BLOCKED（优先环境）：没有已安装的Android16/API36模拟器system image或AVD；现有设备API35可用于独立回归，不能冒称API36结果。
- UNVERIFIED：正式APK内部数据库schema/照片目录的动态证据，需在隔离设备安装确认为实际分发的旧包，再创建合成数据后提取；不能从包版本或源代码推断运行库状态。

### 开发模式与可执行范围

- PASS：`src/config/accountFlags.ts` 要求__DEV__且EXPO_PUBLIC_ACCOUNT_DEV=true；默认关闭。ACCOUNT_API_URL空则本机合成auth，非空必须HTTPS。Access/Refresh不透明。
- PASS：`scripts/accounts/stage-device-test.sh`生成独立com.aihealth.mvp.accounttest2，Metro诊断还要求ACCOUNT_DIAGNOSTICS=true及development；正式包替换诊断模块。账号开发AI为离线transport，不接真实Key。
- 可以执行：源码只读审计；合成SQLite/照片及受控存储配额故障测试；必要的备份哈希/容量/恢复修复及回归；独立包真机UI/任务生命周期回归。允许构建隔离debug APK，不修改正式版本号。
- 暂不能执行：受信HTTPS的真实ECS客户端联调；同签名0.3.28正式包覆盖升级；API36真机/模拟器结论。上述阻断不阻止独立的数据安全检查。

### 只读命令摘要

`git rev-parse HEAD`、`git status --short`、报告读取；SSH `docker version/compose version/ps -a/volume ls/inspect`（只导出image/project/port/mount，无环境密钥）、`ss -lntp`、限定目录find、`df -h`；本地aapt、apksigner、APK SHA256；`adb devices/getprop/dumpsys package/pm path`。找不到证书目录、system-images和AVD的命令返回非零，作为缺少材料证据，不算测试通过。


---

<a id="report-m2-b1-validation-report"></a>
## 轻食记 M2-B.1：真实环境集成与数据安全补充验收

检查开始于2026-11-17，最终回归于2026-11-18（Asia/Taipei）。范围：0.3.28/vc44、独立账号开发包 `com.aihealth.mvp.accounttest2`；没有构建或发布正式APK、推送Git、进入M3，也没有覆盖手机正式包。

状态定义：**PASS** 为本轮实际检查通过；**FAIL** 为实际失败（修复后标注复验）；**BLOCKED** 为外部前提缺失；**UNVERIFIED** 为尚未实测。不以本机模拟替代ECS或真实旧APK验收。

### 1. 预检与总体结论

预检：[M2-B1-preflight.md](#report-m2-b1-preflight)。HEAD `a8794cea6c2dff1a411e77c111db788de0b392a2`，已有大量M0–M2-B未提交成果，未重置或覆盖它们。[开始工作区](../backend-migration/evidence/M2-B1/git-before.txt)与最终状态记录区分了既有改动。

| 项目 | 状态 | 证据/结论 |
|---|---|---|
| ECS现场只读检查 | PASS | M2-A文件、容器及卷存在；保留容器均已停止，不是运行中的账号服务 |
| 受信HTTPS的App→ECS联调 | BLOCKED | 未提供可验证域名/API地址，未发现HTTPS监听及既有代理/证书目录；没有绕过TLS |
| 实际旧正式APK | PASS | 用户确认分发基线为0.3.28/vc44；对应APK存在、签名验证成功 |
| 同签名覆盖升级 | BLOCKED | 未找到原签名keystore、没有隔离模拟器；手机正式包实际为0.3.22，禁止覆盖 |
| Android15/API35独立回归 | PASS（范围见下） | 原生备份恢复、账号管理UI与注册建档门控；不是API36结果 |
| Android16/API36 | BLOCKED | 当前无对应设备、system image和AVD |
| 大量照片/32.6MiB SQLite、WAL快照 | PASS | 129餐、258文件、512行大BLOB表，真实Expo SQLite和文件系统 |
| 低容量/复制错误/校验不一致 | PASS（故障注入） | 不耗尽真实设备磁盘，故障副本保留、拒绝完成 |
| 恢复演练 | PASS | 校验后切到新库/新照片目录；原库和备份保留、重复恢复不增加逻辑数据集 |
| 4类AI任务发送中切换 | PASS（Node真实SQLite+离线transport）；真机UI UNVERIFIED | 没有把Node测试写成Android发送实测 |
| M3准入 | BLOCKED | HTTPS联调、真实旧包升级、API36/完整识别页面矩阵尚缺 |

### 2. ECS、PostgreSQL、HTTPS实际状态

[脱敏现场JSON](../backend-migration/evidence/M2-B1/ecs-preflight.json)记录2026-11-17 14:48 UTC的只读结果。Docker29.1.3、Compose2.40.3；最终M2-A项目 `qingshi-m2a-8c15660e53` 的API和PG为Exited(0)。另一个M2-A及M1.1项目也保留停止状态。路径 `/opt/qingshiji-m1-test/m2a-auth-release/backend` 存在Compose/OpenAPI。

已核对最终M2-A API保留配置为127.0.0.1:36347→8000，PG无宿主端口映射；卷 `qingshi-m2a-8c15660e53_pgdata` 及原M1.1各卷均保留。主机无80/443/8000/5432业务监听。未发现 `/etc/letsencrypt/live`、`/etc/nginx`、`/etc/caddy` 或测试目录代理配置；这不证明其他位置绝无证书，而是没有具备验证条件的HTTPS地址。

本轮没有启动/迁移任何ECS数据库，没有创建公网注册、邮件管理或PostgreSQL端口，没有修改安全组、旧卷、原服务。缺少受信HTTPS时按要求停止真实公网联调，不部署自签证书、不设置insecure、不把SSH/HTTP隧道当HTTPS，不启用收费邮件。M2-A以往PG验收仍见原报告，不能算本轮App集成通过。

#### 真实账号API验收矩阵

以下全部以“App通过受信HTTPS连接本次ECS”为判定条件：

| 场景 | 状态 |
|---|---|
| 注册、邮箱验证、登录、GET /v1/me | BLOCKED |
| Access到期、Refresh轮换、并发single-flight | BLOCKED |
| 当前设备退出、全部设备撤销、修改密码及旧会话失效 | BLOCKED |
| 503/服务端不可用、网络恢复、已撤销会话访问 | BLOCKED |

真实公网HTTPS请求数为0。没有通过公网端点获取验证密钥。本机Mock邮箱UI和注入错误测试见后文，明确不替代此表。

11月18日最后一次SSH只读复查返回 `Permission denied (publickey,password)`；BatchMode及禁止密码认证保持启用，没有尝试密码。复查发现SSH agent没有已加载身份。因此服务器状态结论以已保存的11月17日现场为准，11月18日当前状态为UNVERIFIED，不能把此前停止状态冒称为刚刚重验。需要恢复密钥agent后再检查。

### 3. 旧APK升级材料与阻断

实际文件 `health-ai-app/artifacts/轻食记-0.3.28-vc44-release-arm64.apk`：

- 包名com.aihealth.mvp，versionName0.3.28，versionCode44，targetSdk36，minSdk24。
- apksigner验证成功，签名证书SHA256：`f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`。
- [证书输出](../backend-migration/evidence/M2-B1/apk-certificate.txt)、[APK文件SHA256](../backend-migration/evidence/M2-B1/apk-sha256.txt)。证书指纹不是可签名的私钥。

只读dumpsys确认手机正式安装为0.3.22/vc38。用户已明确分发基线为0.3.28/vc44，因此未拿手机0.3.22或其他早期APK替代升级基线。仓库未找到原发行keystore/credentials；没有同签名的新隔离升级候选，也没有已安装模拟器。未安装旧正式APK、未覆盖现有正式包、未pm clear或卸载。

**BLOCKED**：旧APK合成记录→同签名覆盖→Schema/照片/BYOK/营养校验→关联与A/B隔离。旧APK实际运行SQLite Schema和照片结构 **UNVERIFIED**；源码当前迁移v1–v11只是静态信息。本轮原生快照的schema_migrations=11不能冒充正式旧包升级证明。

解除条件：原签名keystore的安全本机路径/可用签名方式，以及隔离设备或模拟器。不得在聊天中发送密码或私钥。无需再次确认基线，已确认为0.3.28/vc44。

### 4. 数据安全发现、必要修复与回归

| 发现 | 修复与定位 | 状态/回归 |
|---|---|---|
| 原备份整文件读取照片/SQLite SHA，随历史增长占用内存 | `application/accounts/streamHash.ts`、`infrastructure/accounts/nativeRuntime.ts`：64KiB读取+增量SHA256，finally关闭句柄，检查短读/增长/大小变化 | PASS；13个边界长度与Node crypto对照、64MiB+7字节生成流；真机32.6MiB快照再次校验一致 |
| 无空间预检 | `backupSafety.ts`：至少2×数据库逻辑页大小+照片总字节+32MiB余量；复制前再检查剩余照片量，容量未知失败关闭 | PASS；Node边界、真机注入0字节，创建目录前拒绝。不是实际ENOSPC/磁盘耗尽 |
| 部分备份不可明确辨认 | 全新不可覆盖UUID目录，status copying/complete/incomplete；只有完成清单可恢复，旧无status清单兼容时仍做全部校验 | PASS；实际复制故障、篡改目标副本、incomplete恢复拒绝，副本全部保留 |
| 同名目录失败路径可能改写旧备份status | 只在本次成功创建目录后写失败标记；已有目录碰撞直接拒绝 | PASS；原生注入同一个backupId，manifest/status字节保持不变 |
| Android SQLite绝对路径不总是File URI | `infrastructure/accounts/sqlitePaths.ts`统一转换，用于恢复目标与archiveGuard | 初测FAIL；修复后PASS。Node路径测试及真机已认领legacy保护均通过 |
| 恢复工具缺失 | 新增校验恢复primitive、`dataset_restores`日志及`dataset_active_restores`选择表；先新建私有候选，最后事务切换，不改旧库owner或删除原件 | PASS；见实际演练与重试回归 |
| 注销弹窗前密码被run清空 | `features/accounts/AccountScreen.tsx`：确认步骤不提前清密码，真正提交后再清 | 初测FAIL；修复后UI回归及真机注销通过 |
| 用户补充：未注册不能建档，入口同时出现建档按钮 | Welcome游客只保留“注册 / 登录后建档”；AppRouter拦新档案路由；HealthPlanning保存用例二次校验注册身份 | PASS（自动化）；最终真机证据见第6节 |

所有修复未改变营养公式、识别JSON、Prompt、采纳算法、正式AI出口、App版本或正式Android网络策略。既有普通照片FileOps的压缩图SHA仍沿用原实现；本轮分块修复针对可能很大的账号备份/恢复文件，不宣称全App所有字节读取均已流式化。

### 5. 原生备份恢复演练

[11项原生结果](../backend-migration/evidence/M2-B1/native-backup-checks.json)、[恢复摘要](../backend-migration/evidence/M2-B1/native-backup-summary.json)、[PASS截图](../backend-migration/evidence/M2-B1/native-backup-pass.png)、[最终保护复测](../backend-migration/evidence/M2-B1/native-backup-postchecks.json)。

在独立包已有合成A的legacy库，使用原submitPhoto生成128餐/照片，保留原1餐，合计129餐、258张主图/缩略图。添加仅测试用 `account_backup_b1_blobs`：512×65536字节；快照实际34,193,408字节。此表仅存在隔离测试数据，不是正式健康migration。

打开第二个原生SQLite连接，journal_mode=WAL、wal_autocheckpoint=0，提交大BLOB更新并保持连接打开。原生backupDatabaseAsync快照含全部512行；复制并逐文件分块校验，随后恢复新数据集 `7da90ffe-e2e9-484d-a081-078febfb30ad`。全部餐食、档案/计划快照和照片校验一致，旧库和原照片仍在。新旧根目录都不成为其他账号/游客可用的库。

恢复步骤为：验证manifest结构/路径/摘要→备份SQLite/全部照片校验→容量预检→事务预留唯一(owner,backup)候选→复制到新库、新photos根（已有候选只接受完全一致的文件，不覆盖坏副本）→integrity_check、逐表行数、local_saved照片覆盖检查→verified→事务切换active restore映射。原datasets与owner、原备份不修改。

`DatasetRegistry.owned()`优先使用已提交恢复映射；guest排除全部恢复候选。原legacy仍属于A，不能重新认领。恢复后的A继续使用原legacy SecureStore作用域，不复制或导出BYOK秘密；新照片与数据库使用独立根目录。真实BYOK值没有读取或输出，因此原正式包BYOK兼容依旧随升级项BLOCKED。

重试验证：同owner/backup恢复重复执行仍返回同一个候选；Node实际关闭/重开SQLite后恢复preparing日志，无重复逻辑数据集、A原数据不变、B拒绝、游客隔离。真机M2-B此前关联强杀证据未重标成本轮恢复强杀；本轮恢复过程中系统强杀/断电 **UNVERIFIED**。未完成照片副本与损坏副本保留incomplete，不能恢复。

最终优化后的32.6MiB文件哈希真机耗时27,625ms、读取块64KiB，降低了文件内容峰值内存，但纯JS哈希仍有明显CPU耗时。未宣称达到多GB或低端2GB手机性能目标。未触发真实磁盘耗尽；设备至少512MiB可用时才允许生成受限测试集。

#### 可执行复现与恢复入口

```sh
cd health-ai-app
scripts/accounts/stage-device-test.sh
# 使用脚本输出的新目录，已有独立开发包可直接加载JS；不覆盖正式包
APP_VARIANT=development EXPO_PUBLIC_ACCOUNT_DEV=true EXPO_PUBLIC_ACCOUNT_DIAGNOSTICS=true \
EXPO_PUBLIC_PHOTO_TEMP_PROTOTYPE=false EXPO_PUBLIC_INTERNAL_BUILD=false \
npx --no-install expo start --dev-client --port 8087 --localhost
adb reverse tcp:8087 tcp:8087
adb shell am start -a android.intent.action.VIEW \
  -d 'exp+app://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8087' \
  com.aihealth.mvp.accounttest2
```

首次先完成原A/B合成历史检查，再使用“备份与恢复补充验收”。完成标记存在后该按钮只运行不覆盖/不完整副本/最终哈希复测，不重复造数据。入口同时校验开发标志和原生测试包名，正式包无法运行。恢复primitive只接受当前本机账号对应的已认领legacy，要求旧数据集关闭。此工具仅供隔离演练，不是通用用户导出UI。

候选中若已经存在损坏目标文件，恢复会拒绝覆盖并保留副本；本轮没有实现对损坏候选的一键重新建副本。维护者应先保留现场并审核新恢复尝试，禁止删除registry/WAL、覆盖原库或清App强行重试。多GB、损坏registry、系统断电和人工灾备仍UNVERIFIED。

### 6. Android账号UI、注册建档与任务回归

实际设备：23013RK75C，Android15/API35；测试包accounttest2。没有新建正式APK，使用此前独立原生开发包加载本轮JS；原com.aihealth.mvp、.dev及其他应用未覆盖。

| 场景 | 状态与实际范围 |
|---|---|
| 新合成账号注册、邮箱验证、登录、空数据集 | PASS：真实Android页面，本机Mock邮箱私有验证；无邮件网络 |
| A退出，空游客/新账号看不到A；恢复后A档案可读 | PASS：实际UI及原生恢复断言；M2-B原A/B完整记录另见原报告，不混作本轮重跑 |
| 忘记密码→Mock重置→新密码登录 | PASS：真实页面操作 |
| 修改密码→退出→修改后密码重新登录 | PASS：真实页面操作 |
| 退出所有设备→重新登录 | PASS（本机Mock服务）；真实ECS跨设备撤销仍BLOCKED |
| 注销二次确认→返回游客；不清本机库 | PASS：修复后真机操作；[确认页](../backend-migration/evidence/M2-B1/ui-delete-confirm.png) |
| 未注册不能新建档案 | PASS：自动化拒绝游客保存；最终真机游客仅显示注册入口，注册页没有建档按钮；已注册可建档，旧记录仍可读/编辑 |
| Token到期/并发刷新/远程撤销/401/403/429/503/网络恢复 | PASS（离线自动化）；真实Android网络/服务端会话仍BLOCKED或UNVERIFIED |
| 拍照、相册追加、重识别、局部纠正发送中切换 | 4项Node回归PASS：真实SQLite、原submitPhoto/append/queueCorrection/jobRunner、阻塞离线响应+取消、lease拒绝迟到写、B库0行、uncertain后localOnly不重发 |
| 真机识别/加载/详情/每日小结完整交互矩阵 | UNVERIFIED；独立包原生transportGate拒绝真实AI，未放开或修改正式出口以制造在途请求。Node测试不能替代页面实测 |

`__tests__/account-task-isolation.test.ts`四类用例都保留A原营养明细数量，B不接收A记录；并非只验证一个假的状态枚举。没有真实DeepSeek调用或统一Key。

最终真机证据：[游客仅注册入口](../backend-migration/evidence/M2-B1/ui-guest-registration-only.png)、[注册页无建档](../backend-migration/evidence/M2-B1/ui-register-no-profile.png)、[真机断言](../backend-migration/evidence/M2-B1/ui-registration-gate.json)。

用户本轮新增规则仅在账号开发模式启用：无注册身份的游客无法创建新档案；欢迎页只显示一个“注册 / 登录后建档”，不会同时显示“开始建档”。已注册并缓存的本机身份仍按原离线政策使用；未额外要求邮箱验证才能本地建档。原未关联历史的查看/编辑保留。默认正式账号开关仍关闭，未把此开发规则提前发布给正式用户。

### 7. 自动化命令与结果

```sh
cd health-ai-app
node --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
  __tests__/account-backup-safety.test.ts __tests__/account-task-isolation.test.ts __tests__/accounts.test.ts
npm run verify
cd ..
git diff --check
```

最终结果摘要：[verification-summary.json](../backend-migration/evidence/M2-B1/verification-summary.json)。完整日志：[frontend-verify.txt](../backend-migration/evidence/M2-B1/frontend-verify.txt)。798项Node：796 PASS、2既有skip、0失败；36 suites / 365项UI PASS。typecheck、lint、架构、secret扫描和production Metro包审计PASS；bundle 2,969,833字节，诊断模块已替换，无诊断标记。正式Metro包审计不是构建/发布正式APK。

新增安全测试7项（含注册建档门控）、任务隔离4项；账号UI从3项扩展到8项。原帐号核心16项继续通过。期间发现并修复的注销失败与路径失败如第4节，不将中间失败计作最终通过。新增测试曾遇到TS Promise类型和Jest动态import/mock加载顺序问题，已修复测试写法并全量复验。

后端在11月17日实际本机执行pytest为50 passed、1 skipped（PG并发行锁）、6警告；不是新一轮ECS验收。11月18日临时Python目录清理使已有venv链接失效，首次重跑exit127；恢复同版本临时Python后再次执行，最终50 passed、1 skipped、6 warnings，2.26秒，见[backend-pytest.txt](../backend-migration/evidence/M2-B1/backend-pytest.txt)和[运行时恢复记录](../backend-migration/evidence/M2-B1/python-runtime-restore.txt)。不修改依赖锁或服务器环境。

### 8. 产品安全策略检查

| 行为 | 当前实现（保持原策略） |
|---|---|
| 离线缓存身份 | SecureStore缓存owner用于该账号已关联本机数据；不代表仍可访问服务端 |
| 远程撤销 | 在线认证失败清凭据、要求重新登录；缓存owner的本地数据仍可看，不自动擦库 |
| 主动退出 | 清本机会话身份，旧数据保留，切到隔离游客库；不会触发clearData |
| 账号注销 | 服务端会话撤销/30天策略不变；客户端本地数据保留且不释放给B，账号不能再登录时的用户访问/导出政策仍待确认 |
| 用户可执行导出 | 当前没有正式的用户健康数据/照片导出UI；本轮内部恢复工具不是该功能，不冒称已实现 |
| 新建档案 | 用户本轮明确要求注册前不允许；开发模式UI+保存用例双重拦截；已有历史不删除 |

没有擅自加入离线身份期限、远程擦除、生物识别锁、每账号数据库加密或注销后删除本地数据。

### 9. 本轮修改清单

以下是相对预检时M2-B工作区的增量；Git尚未提交，不能把整个git diff都当本轮修改。

新增：

- `health-ai-app/src/application/accounts/streamHash.ts`、`backupSafety.ts`：增量摘要与容量/manifest验证。
- `health-ai-app/src/infrastructure/accounts/sqlitePaths.ts`：SQLite目录URI归一化。
- `health-ai-app/src/application/accounts/backupDeviceChecks.ts`：受独立包名保护的原生合成恢复和故障注入。
- `health-ai-app/__tests__/account-backup-safety.test.ts`、`account-task-isolation.test.ts`：安全与任务回归。
- 本预检、验收报告与 `docs/backend-migration/evidence/M2-B1/`。

修改：

- `application/accounts/datasets.ts`：仅追加恢复注册表/日志，保留原datasets/claims/owner数据。
- `infrastructure/accounts/nativeRuntime.ts`、`application/accounts/runtime.ts`：备份/恢复、分块摘要、容量/碰撞保护、恢复凭据作用域。
- `infrastructure/accounts/archiveGuard.ts`：File URI修复。
- `app/accounts/AccountDeviceChecks.tsx`：内部演练按钮；`application/accounts/deviceChecks.ts`仅为旧历史合成fixture明确绕过新建档门控。
- `features/accounts/AccountScreen.tsx`、`__tests__/ui/accounts.test.tsx`：注销确认修复及8项账号/入口回归。
- `features/me/StaticScreens.tsx`、`app/screens/AppRouter.tsx`、`application/deps.ts`、`application/healthPlanning.ts`、`bootstrap/composition.ts`：用户新增注册建档要求，仅账号开发依赖启用。

未修改backend源码/迁移/Compose、正式版本/签名/网络策略、正式AI请求路径、健康表migration、Prompt和营养算法；未推送Git。开始/结束工作区证据均保留。

### 10. 未完成与准入判断

**M3：BLOCKED，停止等待审核。** 必须补齐受信HTTPS地址、M2-A staging真实App联调；提供原签名及隔离升级环境以验收0.3.28旧正式包；安排API36及真机完整识别交互矩阵。多GB/低端内存、实际ENOSPC、恢复中系统强杀、损坏候选/registry灾备、正式用户导出和注销后本地访问政策仍未完成。

本轮PASS仅适用于明确列出的设备、合成数据和故障注入。没有将本机Mock描述为真实服务器；没有修改安全组、开放数据库/Mock邮箱管理、调用真实DeepSeek或真实邮件/短信。

有限哨兵隐私检查见[privacy-check.json](../backend-migration/evidence/M2-B1/privacy-check.json)：当前独立测试进程中已知合成密码/邮箱、Token字段及照片编码匹配0，SecureStore无已知密码/邮箱明文；不宣称完整系统取证。测试结束已停止本项目Metro和独立测试包；复查8087转发已不存在，未改其他转发。所有数据库、原照片、备份和失败副本保留。


---

<a id="report-m2-b2-report"></a>
## 轻食记 M2-B.2：HTTPS 测试环境与真实账号联调

日期：2026-11-18，Asia/Taipei。HEAD：`a8794cea6c2dff1a411e77c111db788de0b392a2`。已完整阅读M2-B1预检、M2-B1验收、M2-A报告，并检查当前OpenAPI、账号Client和服务端实现。

**结论：SSH阻断已解除，独立ECS staging及真实PostgreSQL/内部代理验收通过；缺少获授权的域名及DNS条件，受信HTTPS与Android真实API联调仍BLOCKED。M3不准入。** 没有将内部HTTP、配置语法校验或ASGI测试写成TLS/Android验收。

PASS=本轮实际验证；FAIL=本轮实际失败（注明修复复验）；BLOCKED=外部前提缺失；UNVERIFIED=未实测。

### 1. 环境与SSH恢复

| 检查 | 状态 | 证据 |
|---|---|---|
| Git基线/工作区 | PASS | 原有大量未提交M0–M2-B成果保留，不重置；[开始状态](../backend-migration/evidence/M2-B2/git-before.txt) |
| 初始沙箱网络检查 | FAIL（环境限制） | Agent/socket及TCP连接返回Operation not permitted；获准的沙箱外检查后可连接SSH主机 |
| 初始密钥认证 | FAIL→修复后PASS | Agent为空；IdentityFile存在且权限0600，服务器认可对应ED25519公钥，但非交互签名未完成 |
| 密钥恢复 | PASS | `ssh-add --apple-load-keychain ~/.ssh/qingshiji_codex </dev/null` 从已有macOS钥匙串加载成功；不索取或打印口令/私钥 |
| SSH与sudo | PASS | `ssh -o BatchMode=yes -o PasswordAuthentication=no qingshiji-ecs 'whoami && sudo -n whoami'`返回codex、root；最终现场再次确认 |

有效Host：codex@123.57.191.139:22，IdentityFile `~/.ssh/qingshiji_codex`，IdentitiesOnly=yes。SSH_AUTH_SOCK为macOS launchd agent socket；恢复后agent有对应身份。没有关闭主机密钥检查，没有启用密码登录，没有修改服务器sshd或authorized_keys。

[开始现场](../backend-migration/evidence/M2-B2/ecs-before.txt)、[最终现场](../backend-migration/evidence/M2-B2/ecs-final.txt)。实际Ubuntu22.04、2vCPU规格，free报告3623MiB内存；根分区40GiB、约33GiB可用；Docker29.1.3、Compose2.40.3。原M1.1/M2-A容器均停止、5个原持久卷保留。本轮未重新安装Docker或更改其他业务。

### 2. HTTPS、域名、证书与网络边界

| 项目 | 状态 | 结论 |
|---|---|---|
| 获授权的测试域名/API地址 | BLOCKED | 用户随后明确确认尚未购买域名，也没有现成HTTPS地址；本阶段只完成内部准备与验证 |
| DNS A/AAAA/CAA实测 | BLOCKED | 缺少域名，不能以公网IP或猜测第三方域名代替 |
| 现存代理/证书 | UNVERIFIED（无可用证据） | 常见`/etc/caddy`、`/etc/nginx`、`/etc/letsencrypt/live`均不存在；未发现80/443监听，不能由此断言整台主机绝无其他位置证书 |
| HTTPS配置解析 | PASS | ECS固定版本Caddy实际执行validate成功；这不包含证书签发或信任链验证 |
| 受信证书签发/有效期/主机名/链验证 | BLOCKED | 未启用公网Caddy、未联系ACME申请证书，未进行Android TLS握手 |
| 阿里云安全组 | UNVERIFIED | 无控制台/API读取授权凭据；未修改任何安全组规则；主机监听状态不能代替云规则审计 |
| 主机防火墙/端口 | PASS（只读） | ufw inactive；前后ss无80/443/8000/5432业务监听；数据库和API没有宿主映射 |

已准备 `backend/ops/staging/{compose.yaml,https.yaml,Caddyfile,prepare.py,validate.py,proxy_check.py,README.md}`。默认只启动内部服务；公网80/443只在未来明确加入https.yaml时发布，仍须用户批准域名/DNS和必要入站规则。无自签、insecure、正式包明文HTTP或SSH隧道冒充HTTPS。

Docker Hub拉取caddy:2.10.2实际超时（[失败记录](../backend-migration/evidence/M2-B2/caddy-image.txt)）。备用 `public.ecr.aws/docker/library/caddy:2.10.2` 拉取成功，[记录](../backend-migration/evidence/M2-B2/caddy-image-ecr.txt)中的摘要为`sha256:c3d7ee5d2b11f9dc54f947f68a734c84e9c9666c92c88a7f30b9cba5da182adb`。未来Compose支持显式CADDY_IMAGE选择该固定版本源。没有更改Docker daemon镜像源配置。

### 3. 独立M2-A staging部署与PostgreSQL

- 独立目录：`/opt/qingshiji-m1-test/m2b2-20261118-0308/backend`；首次创建前检查目录不存在。
- Compose项目：`qingshi-m2b2-33ef0c0d62`。
- 新卷：`qingshi-m2b2-33ef0c0d62_pgdata`，不引用原M1.1/M2-A卷。
- PostgreSQL17.4、现有锁定Python/FastAPI依赖；runtime/validation镜像实际构建成功。
- 随机测试数据库密码、Auth Pepper及兼容Mock Token由服务器secrets生成；`private-state`0700、`staging.env`0600，保留服务器本地，不导出到仓库。
- ENVIRONMENT=test、AUTH_MODE=account、PROVIDER=mock、MOCK_MAIL_CAPTURE=true。Access TTL=60秒仅用于staging；生产环境和真实Provider仍被Settings拒绝。没有DeepSeek Key。
- API无宿主ports，DB仅内部private网络，无宿主5432。Caddy与API使用单独proxy网络；API固定172.29.218.3，只信任代理172.29.218.2。prepare检查此网段不与已有Docker网段重叠。

**首次启动FAIL，已修复复验PASS**：现有Settings `allow_real_ai: Literal[False]`不能把环境字符串`"false"`解析为合法字面值，启动失败并保持关闭。staging移除此环境字符串，沿用类型化False默认值；没有放宽校验。原失败日志及结果留在服务器`private-state/evidence`；本地[首次记录](../backend-migration/evidence/M2-B2/ecs-validation.txt)保留失败。修复后同项目、同凭据、同卷重跑，不清库，证据目录`evidence-1662a1d753`。

真实Alembic `upgrade head`及重复upgrade成功，当前`0003`，见[migration.txt](../backend-migration/evidence/M2-B2/migration.txt)。不是升级原旧卷；该轮没有执行破坏性迁移、down -v或prune。[容器映射/卷](../backend-migration/evidence/M2-B2/containers.json)保存镜像ID及精简inspect字段，不导出完整环境变量。

实际停止/重启本轮API与PG后，原Access会话、Refresh、AI逻辑任务仍可查询及继续刷新；实际停止PG时live200、ready/me/任务503，恢复后会话与刷新可用。证据：[重启](../backend-migration/evidence/M2-B2/restart-containers.jsonl)、[数据库故障](../backend-migration/evidence/M2-B2/outage.jsonl)、[恢复](../backend-migration/evidence/M2-B2/restart-recovery.jsonl)。这是数据库持久化与服务故障恢复，不等于异机备份还原；本轮未做pg_dump/pg_restore灾备演练。

### 4. Token、账号API与隔离：实际验证范围

ECS validation容器执行真实PostgreSQL测试：**55 passed、0 skipped、8 warnings，16.93秒**，[完整pytest](../backend-migration/evidence/M2-B2/pytest.txt)。包含原账号安全测试及新增4项Uvicorn代理信任边界测试。pytest的Token到期使用注入时钟，不声称自然等待Android上的60秒到期。

真实API容器内HTTP断言共29项，见[baseline](../backend-migration/evidence/M2-B2/baseline.jsonl)及上节重启/故障文件。只打印固定检查名、布尔结果，不打印邮箱/密码/Token/验证挑战。

| 场景 | ECS本轮结论 | Android通过受信HTTPS |
|---|---|---|
| 注册、重复注册、邮箱验证、登录、/v1/me | PASS：真实PG pytest及容器HTTP；密钥只从容器私有Mock邮箱读取 | BLOCKED |
| 邮箱未验证不能调用AI（403） | PASS：HTTP真实pending账户验证 | BLOCKED |
| 错误密码/无效或已撤销Access（401） | PASS：PG及HTTP | BLOCKED |
| Access/Refresh到期 | PASS：PG测试注入时钟；不是Android自然到期 | BLOCKED |
| Refresh轮换、旧Token重放及响应丢失后重试 | PASS：真实PG及HTTP；重放撤销整个family | BLOCKED |
| 并发Refresh | PASS：真实PG行锁测试，200/401后族撤销 | BLOCKED |
| App single-flight | 本轮未新测；既有离线实现/结果见M2-B1 | BLOCKED（真实网络） |
| 当前设备退出、全部设备撤销 | PASS：真实PG测试 | BLOCKED |
| 修改/重置密码后旧会话失效 | PASS：真实PG测试 | BLOCKED |
| 429限流/挑战尝试限制 | PASS：真实PG测试 | BLOCKED |
| 服务端503/数据库不可用与恢复 | PASS：真实停止PG及恢复HTTP检查 | BLOCKED |
| API/PG重启后状态保留 | PASS：实际容器重启 | BLOCKED（Android侧故障体验） |
| A/B相同operation_id、跨用户拒绝 | PASS：HTTP两个真实账号同键生成不同任务、跨账号GET404、同账号重放稳定 | BLOCKED |

后端仅从合法Access映射真实user_id，未接受客户端owner替代；业务JSON/OpenAPI和App营养逻辑未变。当前声明的接口路径已检查，与 `backend/openapi.json` 一致。邮箱捕获没有公网读取接口，HTTP检查404；无真实邮件、短信或付费AI。

Android本轮只读ADB检查：设备`9bf4704`、23013RK75C、API35；正式包仍为com.aihealth.mvp 0.3.22/vc38。没有为本轮启动Metro、安装或修改任何App；独立开发包没有被配置成HTTP，也没有将SyntheticAccountBackend测试结果当作ECS账号联调结果。真实HTTPS请求证据不存在，因此不列伪造的请求截图或Request ID。

### 5. 反向代理真实IP与日志安全

检查原`backend/app/auth.py:Auth.rate`只使用ASGI request.client，不盲信任转发头。staging使用Uvicorn `--proxy-headers --forwarded-allow-ips=172.29.218.2`；Caddy覆盖X-Forwarded-For为直接TCP来源，删除Forwarded/X-Real-IP，不配信任任意上游。

**PASS：[真实内部代理探针](../backend-migration/evidence/M2-B2/proxy-check.txt)**。临时Caddy容器固定.2，无任何宿主端口；两个临时合成客户端.4/.5，各自经过Caddy和直接向API提交带伪造转发头的请求。真实PG的HMAC限流记录分别为.4/.5各2次，代理.2与伪造198.51.100.99没有对应记录；证明没有把所有人归成代理，也不能绕过限流伪造来源。探针全程**内部HTTP**，不证明TLS证书有效。4项本机/PG测试还覆盖两个受信来源及两个不受信peer。

Caddy validate只校验未来HTTPS配置；内部探针临时将同配置主机名参数设为`http://:8080`。退出时只停止本次临时代理并停止本项目API/PG，不启动公网代理。配置来源策略参照[Caddy官方文档](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)，请求大小限制参照[官方request_body文档](https://caddyserver.com/docs/caddyfile/directives/request_body)。未来加CDN必须重新审核信任链，不能直接信任所有私网。

API不开access log，应用日志保留固定事件/状态/request_id；Caddy无请求访问日志。真实容器日志逐一检查本轮生成的密码、Token、测试邮箱、挑战、配置凭据均无匹配，[结果](../backend-migration/evidence/M2-B2/log-scan.txt)。镜像metadata/history未含本轮随机凭据，镜像无.env/私有状态，[镜像检查](../backend-migration/evidence/M2-B2/image-secret-scan.json)。这是已知哨兵检查，不宣称全系统取证。没有将私钥、Token、验证密钥或健康数据写入报告。

### 6. 旧APK、签名与Android16/API36准备

| 项目 | 状态 | 实际证据/缺口 |
|---|---|---|
| 0.3.28/vc44正式旧APK | PASS | 实际artifacts文件aapt确认com.aihealth.mvp、code44、target36；用户已确认其为分发基线 |
| 旧APK证书 | PASS | 本轮apksigner验证成功；[证书输出](../backend-migration/evidence/M2-B2/apk-certificate.txt)，SHA256 f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e |
| 原签名配置/私钥引用 | BLOCKED | 搜索仓库、Desktop、~/.gradle、~/.android的jks/keystore/credentials文件路径，只发现~/.android/debug.keystore；eas.json没有本机原发行签名引用。未读任何keystore正文，也未发起远端EAS凭据下载 |
| 同签名覆盖升级 | BLOCKED | 尚无原发行签名方式；未重签冒充原证书、未安装旧包到现有正式App |
| API36模拟器可准备性 | PASS（只读条件检查） | Apple ARM64、kern.hv_support=1、磁盘约121GiB可用；官方sdkmanager列出API36 google_apis ARM64镜像 |
| API36安装/运行 | BLOCKED（缺安装前提）/UNVERIFIED（实际运行） | SDK实际路径为/Users/initial512/Android/sdk，当前无emulator、system-images或AVD；只有platform37不等于API36系统镜像。本轮按只读要求未安装 |

[SDK仓库只读查询](../backend-migration/evidence/M2-B2/api36-availability.txt)列出 `system-images;android-36;google_apis;arm64-v8a` revision7和emulator37.2.13；命令行工具有SDK XML版本警告，不掩盖。后续隔离模拟器准备命令如下，**本轮未执行安装/创建**：

```sh
"$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" \
  'emulator' 'platforms;android-36' 'system-images;android-36;google_apis;arm64-v8a'
# 安装后确认许可证及镜像完整，再创建独立AVD：
"$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager" create avd \
  -n qingshi_m2b2_api36 -k 'system-images;android-36;google_apis;arm64-v8a'
"$ANDROID_HOME/emulator/emulator" -avd qingshi_m2b2_api36 -no-snapshot
```

创建前检查同名AVD不存在；不要使用强制覆盖参数。仅在该隔离模拟器中安装实际0.3.28旧包并造合成数据，待有同签名候选后做覆盖升级。手机正式包不卸载、不清除、不覆盖；没有读取其私有SQLite或照片。

额外只查询本机debug.keystore的公开证书摘要：[debug证书](../backend-migration/evidence/M2-B2/debug-certificate.txt)。其SHA256为D3:A5:D8:FF:5E:5A:E4:C2:AA:89:E8:3C:B5:19:6C:A6:5A:16:59:C8:AF:92:6C:EF:DA:3F:C1:13:BD:80:61:93，与原发行证书不一致，不能拿它冒充同签名候选；未导出任何私钥。

### 7. 命令、修改清单与最终状态

实际核心命令（部署细节及恢复命令见[staging操作说明](../../backend/ops/staging/README.md)）：

```sh
ssh-add -l
ssh -G qingshiji-ecs
ssh-add --apple-load-keychain ~/.ssh/qingshiji_codex </dev/null
ssh -o BatchMode=yes -o PasswordAuthentication=no qingshiji-ecs 'whoami && sudo -n whoami'
# 本机：
cd backend
.venv/bin/pytest -q
.venv/bin/ruff check app tests migrations ops
# ECS新目录：
sudo -n python3 backend/ops/staging/prepare.py
sudo -n env QINGSHI_PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple \
  python3 -u backend/ops/staging/validate.py
sudo -n python3 -u backend/ops/staging/proxy_check.py
```

本机pytest **54 passed、1 skipped、6 warnings，2.12秒**；唯一skip为依赖PG的并发测试，ECS该项实际PASS。[本机结果](../backend-migration/evidence/M2-B2/local-pytest.txt)、[ruff](../backend-migration/evidence/M2-B2/local-ruff.txt)。ECS55项全通过；8个非失败警告为既有库弃用/Field元数据及非root pytest缓存不可写。未修改App，因此未重复构建正式包或将M2-B1旧UI统计当本轮结果。

本轮新增：staging目录8个配置/脚本/说明（含.gitignore）、`backend/tests/test_proxy.py`、本报告与`evidence/M2-B2`。修改`backend/.dockerignore`排除私有staging状态及旧验收目录。没有改App源码、账号业务实现、OpenAPI、锁定依赖、SQLite、营养公式、正式AI请求路径、版本或签名。工作区此前就有大量改动，不能把所有git diff视为本轮新增；[最终Git状态](../backend-migration/evidence/M2-B2/git-after.txt)。

最终ECS现场03:13 UTC：本轮API/PG Exited(0)，临时代理已停止并移除，所有旧项目状态保持；新增卷与5个旧卷全部保留，80/443/8000/5432无监听。随机凭据和测试邮箱留在服务器私有区域，没有导出。构建镜像、证据和卷保留，未清理删除。首次tar上传有macOS扩展属性未知字段警告，解包及后续构建成功，没有视为业务测试失败。

### 8. 尚未解除的阻断与M3判断

**M3：BLOCKED，停止等待审核。** 当前必须先提供/授权测试域名、确认DNS与证书条件，并批准必要入站变更，之后才能实际启用HTTPS、验证证书并进行独立Android包的真实账号矩阵。不得凭本轮内部HTTP PASS宣布HTTPS完成。

此外，同签名旧APK覆盖升级缺原发行签名方式；API36实际运行缺本机Emulator/镜像安装与新AVD；M2-B1列出的真机完整AI在途切换、实际低存储/系统强杀、用户导出与注销后本地访问政策等事项仍未由本轮解除。

本轮真实DeepSeek、真实邮件、短信和付费服务调用均为0。没有发布正式APK、推送Git、改安全组、接入统一AI Key或进入M3。

### 9. 无域名条件下的补充收尾

用户明确要求暂不配置DNS、安全组或公网HTTPS；继续沿用上述独立目录、项目和PostgreSQL卷，不再创建重复环境，不覆盖原有服务。FastAPI、Mock Mailer、Mock AI及迁移均已完成部署准备；测试结束保持容器停止，凭据/数据库卷保留，可按staging说明恢复内部运行。

#### HTTPS及证书续期配置检查

- PASS（配置）：Caddy使用域名站点及内置自动HTTPS管理；没有禁用自动续期，不需要额外certbot或cron。证书及ACME状态使用本项目`caddy_data:/data`持久卷，配置状态使用`caddy_config:/config`，挂载可写。
- PASS（配置）：补充`restart: unless-stopped`，用于未来获批启用后的异常恢复；本次不启动该HTTPS服务，也未创建正式证书卷。人工停止的服务不会因该配置自动重新公开。
- PASS（实测）：服务器上合并Compose配置解析、Caddy实际validate通过；合并配置仍确认API和数据库无宿主端口映射。此处使用占位域名仅作无网络校验，没有用其申请证书。
- BLOCKED：无域名无法完成受信证书签发、Android信任链验证；实际续期为UNVERIFIED。未来续期还要求代理运行、DNS持续有效、挑战及CA网络可达、持久存储可写。需在域名就绪后验证首次签发和到期监控，不能以配置检查替代续期实测。

自动续期机制依据[Caddy官方自动HTTPS说明](https://caddyserver.com/docs/automatic-https)，容器持久化及运行策略依据[官方容器说明](https://caddyserver.com/docs/running#docker-compose)。未改服务器DNS、云安全组、主机防火墙或其他生产配置。

#### 内部接口补充验证

本次在同一staging内临时启动API/PG，使用新合成邮箱和随机密码进行容器内部HTTP验证：live/ready、未认证/me返回401、注册、通过容器私有Mock邮箱验证、登录及已激活/me；测试后停止本项目容器。验证密钥和Token仅在容器内存中使用，不打印或导出。[补充验证证据](../backend-migration/evidence/M2-B2/no-domain-followup.json)记录实际时间与结果。

先前55项ECS PostgreSQL测试及29项HTTP断言仍是本阶段有效证据，本次没有无意义重复全套测试，也没有把这些数量说成本次补充新增。Android真实HTTPS继续BLOCKED。原签名、API36实际运行及M3准入结论不变。完成本阶段准备并停止，等待用户后续域名/DNS条件就绪与审核。


---

<a id="report-m3-a-report"></a>
## 轻食记 M3-A：AI网关、持久队列与费用安全

日期：2026-11-18（Asia/Taipei）。仅非付费基础开发及隔离验收；用户本轮明确授权本阶段，不代表批准正式M3上线。M2-B.2留下的受信HTTPS/Android真实联调阻断仍有效。本报告区分PASS（实测）、FAIL（失败并注明修复）、BLOCKED（外部前提缺失）、UNVERIFIED（未实测）。

已阅读M0审计、M1–M5方案、M2-A、M2-B2报告与当前OpenAPI，并核对服务端及客户端请求构造。没有修改App正式AI路径、营养算法、SQLite或照片；没有付费模型、真实邮件、短信、支付、Git推送或M3-B工作。

**验收结论：M3-A非付费基础PASS，真实上线/M3-B仍BLOCKED。** 最终ECS PostgreSQL全套99项通过、0跳过；本机93项通过、6项PG专属跳过。53项内部HTTP/恢复断言及三种真实进程崩溃边界通过。最终dispatch关闭，API/Worker/PG停止，卷保留。证据为[服务器端核验后重建的允许字段摘要](../backend-migration/evidence/M3-A/verified-server-summary.json)及[最终运维现场](../backend-migration/evidence/M3-A/ecs-final.txt)。

### 1. 开发成果保护

开始HEAD为`a8794cea6c2dff1a411e77c111db788de0b392a2`，工作区原有大量未提交M0–M2成果，不能把全部git diff当本阶段改动。

**PASS**：在修改后端前创建本地源码里程碑，包含1,043文件，并逐文件SHA256对照归档读取校验；随后实际恢复到全新临时目录，再校验全部文件。没有覆盖当前工作区或运行数据。

- 归档：`.local-snapshots/M2-B2-20261118-122822.tar.gz`，由目录内.gitignore排除Git。
- SHA256：`2611db34b8e61abec35c63ce51a800c7ac6f24192e8630083c0a4e0f2865cb94`。
- 完整清单：同目录`M2-B2-20261118-122822.tar.manifest.json`；[精简收据与恢复路径](../backend-migration/evidence/M3-A/milestone-snapshot.json)。
- 归档来源为Git受跟踪及未忽略的源码/文档，不包含依赖、被忽略APK、运行数据库、private-state或.env。没有Git提交、reset、clean、推送或清理旧数据；既有APK等原文件仍保留。此快照是源码恢复材料，不是运行数据库灾备。

**PASS**：[798个客户端/固定合约文件摘要比较](../backend-migration/evidence/M3-A/unchanged-client-contracts.json)与快照完全一致，含App源码、Prompt bundle和识别Schema。

### 2. 架构与状态机

```mermaid
stateDiagram-v2
  [*] --> accepted: 身份与参数校验
  accepted --> queued: 同事务预留用户和全站预算
  queued --> dispatching: Worker租约及持久发送标记
  queued --> cancelled: 确认未发送，释放预留
  dispatching --> succeeded: 保存原响应，JSON可解析
  dispatching --> failed: 已知错误或响应解析失败
  dispatching --> delivery_uncertain: 超时/断线/取消/租约失效
```

实现证据：`backend/app/queue.py`、`worker.py`、`gateway_provider.py`、`main.py`。

- 账号模式POST只入队，202返回queued；accepted是同一原子事务内的中间状态，预算失败则整个创建回滚。独立Worker持续轮询PG，不用Redis。
- 领取使用`FOR UPDATE SKIP LOCKED`，租约owner、deadline、递增fence。先领取queued，再短事务写dispatching/attempt，提交后才执行Provider。**Provider执行期间不持数据库事务**，已有连接池断言验证。
- Worker有心跳；普通默认租约180秒，ECS演练配置6秒。未越过发送标记的失效queued租约可重新领取；dispatching失效只能进入uncertain，不重新派发。
- 取消queued释放预留并清输入；取消dispatching保留未知费用，递增fence，旧Worker无法覆盖；成功后取消返回已有结果。ACK只允许succeeded、可重复，不派发或再次结算。
- GET只读取任务与结果，不创建attempt、不调用Provider。result/operation过期返回410；幂等墓碑保留，不因正文过期重新计费。
- 每用户1个、全站2个在途槽位；uncertain继续占槽，等待人工对账。领取跳过繁忙账号，避免其队首任务阻塞其他账号。

为了小规模可审计性，队列/费用状态修改先锁全局control，再锁任务和预算。创建/注销可先锁本用户；Worker不会在取得control后再锁用户。控制事务短时串行化，不声称高吞吐或完全并行调度。SKIP LOCKED确实用于跳过已锁任务，并有PG独立锁验证。机制参考[PostgreSQL官方SELECT说明](https://www.postgresql.org/docs/17/sql-select.html)与[SQLAlchemy with_for_update文档](https://docs.sqlalchemy.org/en/20/core/selectable.html#sqlalchemy.sql.expression.GenerativeSelect.with_for_update)。

**明确不承诺上游exactly-once计费**：发送标记刚提交而进程尚未真正发送就崩溃，也可能保守留作unknown。没有上游幂等/查询能力时，数据库无法证明该边界是否计费；当前选择不自动重发、不记零、不自动退款。

### 3. 数据库迁移与约束

追加`backend/migrations/versions/0004_ai_queue.py`，不修改0001–0003，不做破坏性downgrade。真实PG先0003写合成历史任务，再升0004并重复upgrade，核对原id/owner/operation/hash/result及nullable user_id保持；[摘要中的legacy_row_preserved=true](../backend-migration/evidence/M3-A/verified-server-summary.json)。旧M2-A/M2-B.2卷没有被升级，新功能只在全新M3-A数据库运行。旧账号成功结果在新dispatch尚未配置时仍可GET/ACK，不因新预算门槛阻断历史结果确认。

| 表 | 实现及约束 |
|---|---|
| ai_requests | 保留owner与(user_id,operation_id)唯一约束；扩展状态CHECK，新增fence、lease_owner/until、created_at、expires_at、error_code、delivery和队列索引；旧成功记录的新delivery字段回填sent |
| ai_attempts | request唯一、(request_id,attempt_no)唯一、attempt_no=1 CHECK；fence、状态/时间/固定错误码；本阶段每操作最多一次派发 |
| ai_payloads | request主键/FK、原业务输入JSON、到期时间；输入成功/失败/取消后立即删除，排队默认24小时TTL |
| ai_results | request主键/FK、上游JSON原始结构raw_response、原content/model/finish_reason/usage映射、JSON校验标记；默认7天TTL |
| provider_prices | 版本主键，固定mock模型、合成币种、cache hit/miss/output整数单价、输入预留上界；非负/正值CHECK |
| budget_accounts | user/global作用域与作用域ID唯一；整数额度上限、已预留、已花费，非负CHECK |
| ai_reservations | request主键/FK，用户/全站预算FK、价格版本、预留、实际额及held/unknown/settled/released状态 |
| cost_ledger | request/attempt/budget/price关联，reserve/settle/release/unknown事件；(request,budget,event)唯一，金额非负 |
| ai_control | 单例开关、原因与当前价格版本；无配置时失败关闭 |

金额使用`NUMERIC(24,0)`及Python Decimal整数微额度，不用浮点金额。额度为本阶段**不自动重置的累计上限**，没有月费、支付或订阅。price版本只由容器内管理员配置，不能由客户端选择。未实现周期重置、真实价格维护或上游对账管理界面。

注销在原Auth用户锁事务内取消待发送任务、保留未知预留、删除输入/结果正文，保留任务/费用墓碑。没有健康云同步表，更不触碰手机数据。FK、唯一约束和事务的最终并发结论以ECS PG测试为准，本机SQLite不能代替。

### 4. 合成价格、预留、结算与未知费用

本阶段只用`synthetic-v1`、币种XTS：输入hit/miss各1、输出2；输入上界8,000,000，视觉输出2048、食谱700。它们不是DeepSeek真实价格，也不是已验证的视觉token估算。输入构造后的UTF-8字节长度另做合成上界检查，真实计价边界须M3-B重新验证。

| 场景 | 任务/费用行为 |
|---|---|
| 新任务 | 同事务锁用户与全站预算；两者都够才预留并queued，否则429；缺价格/预算/开关为503 |
| 正常usage | 按cache hit/miss/output分项结算，释放预留差额；样例100输入+20输出实际140；每用户与全站各记账 |
| 非法JSON/截断但usage合法 | 任务failed/response_parse，仍结算usage，保存raw_response，不当免费失败 |
| usage缺失、不完整或不合法 | 保留全额预留为unknown；内容可能succeeded，但费用仍未知，不记0 |
| timeout/发送后断线/发送标记后崩溃 | delivery_uncertain + unknown，保留预留及槽位，不自动重试 |
| 发送前取消/输入到期 | 释放预留，不产生attempt；不是银行退款 |
| Fake明确保证未计费的429/5xx/认证/余额错误 | failed并释放；认证/余额错误还关闭dispatch。这个Fake保证不能照搬给真实供应商 |
| 已知usage超过预留 | 保存真实合成花费并关闭新dispatch；不吞掉差额，不伪造0。真实上游费用上界未验证，不能声称可硬阻止事后超额 |

同操作/同内容返回已有任务；不同内容409；同操作的轮询、ACK、重复完成不会重复结算。新价格版本不能让旧任务换版本，账本关联创建时的price版本；管理员不得原地修改已用价格行。账本不随输入/结果TTL清理。

`ops/ai_maintenance.py stop-dispatch`为容器内紧急开关，无公共管理员API。停派发后允许查询、取消、清理和已发送结果结算。没有实现真实对账及未知费用的强制释放接口；未知预留需后续经审核的人工/供应商对账流程，不允许删表重发。

### 5. 身份、接口与业务兼容

延续M2-A不透明Bearer Token，不引入JWT解析。服务端从合法会话取user_id；pending不能调用AI，disabled/deleting/deleted不能认证，跨账号任务404。两个账号可复用同operation_id；客户端指定user_id/model/provider/api_key/system_prompt/budget_limit均由strict schema拒绝。

路由仍为原17条；AI创建/GET/cancel/ack路径不变。`backend/openapi.json`已重新导出，Status扩展为7种状态，delivery新增uncertain，新增可空error_code，声明403/410/429。**兼容性差异**：账号POST不再同步返回最终Mock结果；现有result字段/原content语义不变，待完成时为null。未来客户端adapter必须处理排队/未知/过期，不能把当前App直接切到此队列。

- `food-portion-v8`、`recipe-recommend-v3`、完整few-shot/目录及`recognition-output.schema.json`摘要不变。
- Python请求构造对照原客户端执行5项黄金比较：包括空描述、中文、BOM空白和成功食谱历史；唯一有意差异为固定model=mock-offline-v1。视觉仍2048、无强制json_mode；食谱仍700、json_object、最多6轮。
- JPEG/hash/1280尺寸、base64 6Mi字符、总请求7MiB限制沿用原schema。初识别/重识别/修正/追加保留intent，输入原样短存、不重新压缩。
- 保存原content及上游JSON结构；服务端只校验外层/JSON可解析与length标记，不重写食品/营养值。完整营养估算、portion校验、食谱目录ID/酒类过滤及SQLite局部采纳仍由原客户端负责，兼容脚本继续验证。
- 没有每日AI总结接口、云端餐食/档案表或统一Key客户端出口。

显式ENVIRONMENT=test、AUTH_MODE=legacy_mock仍保留M1同步Mock fixture路径，供历史合约测试；它只执行内存Mock，不能替代账号队列或用于真实Provider。

### 6. 自动化与故障矩阵

源：`backend/tests/test_queue.py`、既有test_auth/test_api/test_migration等。

| 验证 | 已有实测结论 |
|---|---|
| PostgreSQL全套 | PASS：最终99项、0skip、8警告，75.42秒；包括四个视觉intent及未配置dispatch时的旧结果ACK回归 |
| 同操作16并发请求 | PASS：一个逻辑任务、一个reservation、两条reserve账目 |
| 四用户竞争仅够一次的全站预算 | PASS：1个202、3个429，无超额预留 |
| 两Worker领取同任务 | PASS：一个领取成功；被另一事务锁住的任务确实SKIP LOCKED跳过 |
| 用户/全站并发及队首阻塞 | PASS：每用户1/全站2；繁忙用户不阻塞其他owner |
| Provider成功、429、5xx、auth、balance、timeout、disconnect、invalid、missing_usage | PASS：离线Fake故障注入，非真实供应商网络测试 |
| fence、heartbeat、迟到结果、取消、ACK、TTL/410、墓碑 | PASS：本机与PG自动化，过期使用注入时钟 |
| Provider返回后DB写入失败 | PASS：故障注入后保留unknown且不重发；真实PG停机还另做HTTP/Worker恢复 |
| 请求/响应业务兼容 | PASS：[原解析/营养/多图/食谱19项](../backend-migration/evidence/M3-A/client-compatibility.txt)；[5项构造对照](../backend-migration/evidence/M3-A/request-builder-compatibility.txt) |

记录：[本机pytest](../backend-migration/evidence/M3-A/local-pytest.txt)、[ruff](../backend-migration/evidence/M3-A/local-ruff.txt)、[最终PG/HTTP/崩溃/账本核验摘要](../backend-migration/evidence/M3-A/verified-server-summary.json)。本机最终93 passed、6 skipped、6 warnings，5.45秒。最终PG运行使用同一锁定validation依赖镜像，只读挂载最终queue.py及test_queue.py；不是宣称旧测试镜像已内置新增测试。最终raw pytest保留服务器`private-state/final-8f177ee481/pytest.txt`，HTTP及进程证据在`evidence-f65ac77221`；本地不导出私有日志正文。本机6项skip不计为通过。

首轮失败未隐藏：PG测试最初假设固定180秒租约，但隔离部署为6秒；心跳测试改为读取实际租约，复验通过。HTTP脚本位于/tmp，最初缺PYTHONPATH=/app，修复后才通过。另修复繁忙账号队首阻塞、JS trim/BOM请求拼接对齐、attempt与request租约失效错误码一致性、旧结果ACK不应依赖新dispatch配置，并增加回归。失败输出保留服务器private-state，不导出Token局部变量。一次文件同步自动审批超时，重试成功，未以密码或其他路径绕过。

收尾曾误用缓慢的默认PyPI源，只取消核对过命令路径的本项目构建进程，改回已验证Aliyun源；未停止Docker daemon或其他服务。期间运行环境中断导致SSH Agent和/tmp Python失效，恢复既有钥匙串身份及同版Python3.12.16后复验；[恢复记录](../backend-migration/evidence/M3-A/python-runtime-restore.txt)中全局同名可执行文件警告未使用--force处理，未覆盖用户全局Python。后台收尾改为服务器私有日志续验，保留旧邮箱/会话artifact，最终99项通过后停止。

### 7. ECS真实环境、进程崩溃与恢复

独立目录`/opt/qingshiji-m1-test/m3a-20261118-c79e/backend`；项目`qingshi-m3a-ee20a035c9`；新卷`qingshi-m3a-ee20a035c9_pgdata`。Docker/Compose沿用现有安装。所有API/Worker/PG仅internal Docker网络，无宿主端口；随机凭据仅服务器private-state/test.env（0600），目录0700。

POST→持久Worker→结果/账本→ACK真实内部HTTP链路通过；同键重放、改body409、跨账号404均实测。实际重启API/Worker/PG后原会话、结果和140结算保持；实际停止PG时live200、ready/me/任务503，恢复可查原结果，Worker不中途发送第二次任务。

三个单独Worker容器通过`os._exit(91)`真实退出（不是仅抛出Python异常），等待真实6秒租约超时后启动持久Worker：

| 退出点 | 退出时Fake调用数 | 恢复结果 |
|---|---|---|
| claimed，尚未发送标记 | 0 | 重新领取并成功，只有一个attempt/一次结算 |
| dispatch_marked，尚未执行Provider | 0 | delivery_uncertain、unknown预留，不调用Provider |
| provider_returned，尚未保存结果 | 1 | delivery_uncertain、unknown预留，不二次调用 |

每项核对attempt数量=1、fence递增、reservation正确。这只证明本地协议/默认保守策略，不证明真实上游exactly-once或真实超时计费规则。

测试后停止本项目API/Worker/PG，原M1.1/M2-A/M2-B.2容器和卷保留。最终06:34:54 UTC复查：三个M3-A容器均Exited(0)，旧6卷加M3-A新卷共7卷全部在；无80/443/8000/5432业务监听。dispatch已用容器内CLI关闭，未知预留仍为2笔，公共测试数据为2个uncertain+3个succeeded（含1条旧行）。没有DNS、安全组、防火墙或其他业务变更；云安全组控制台内容未审计，不以监听状态冒充云规则检查。源码快照恢复与容器持久化已验证；PG异机备份/还原、自然7天TTL、容量/负载和真实主机断电仍UNVERIFIED。

### 8. 安全、日志与运行命令

Settings仅允许mock及allow_real_ai=False，production被拒绝；没有真实Provider实现或Key读取路径。Fake没有HTTP客户端，外网出站在M3-A internal网络层关闭；pytest只允许PG5432连接。日志只记固定类别/不透明ID/状态，不输出密码、Token、照片、Prompt或供应商错误正文。Known-secret扫描、镜像检查和最终停止状态见收尾证据，不以静态声明代替实测。

最终核对每个budget：spent等于settle事件总额，reserved等于reserve减settle减release；2笔unknown仍有正预留、actual为空，所有request最多1个attempt。最终镜像metadata/history未出现本轮随机凭据，镜像无.env/private-state；已知邮箱、密码、挑战、Token及配置凭据在API/Worker日志无匹配。这是已知哨兵检查，不是完整系统取证；临时模型输入和响应在测试PG内以JSON存储，未声明应用层加密已完成。

批量导出私有日志的操作被自动审批拒绝，原因是尚未证明逐文件不含凭据。没有绕过导出原文件：改为服务器内部解析、断言通过后仅重建测试计数、布尔状态与固定枚举，输出上述verified-server-summary.json。此次涉及的最终私有日志、邮箱/Token、失败详情和test.env留在0700私有目录，未复制到本机或上传Git；本机历史执行日志仅为前序已获准命令的公开输出，不能当作最终99项完整私有日志。

```sh
# 本机实际执行
cd backend
.venv/bin/pytest -q
.venv/bin/ruff check app tests migrations ops
node scripts/compatibility.mjs
node scripts/gateway-compatibility.mjs
PYTHONPATH=. .venv/bin/python scripts/export_openapi.py
# ECS全新目录（仅首次），失败后保留原卷并显式--resume
sudo -n env QINGSHI_PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple \
  python3 -u ops/m3a/validate.py
sudo -n env QINGSHI_PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple \
  python3 -u ops/m3a/validate.py --resume
# 已通过PG后，仅修复HTTP脚本时复验尚未通过部分
sudo -n python3 -u ops/m3a/validate.py --resume --http-only
# 最终同卷账本/日志/紧急开关核对，原始日志仅服务器保存
sudo -n python3 -u ops/m3a/final_verify.py
```

完整停止/恢复/合成额度/紧急开关命令见[操作说明](../../backend/ops/m3a/README.md)。发生unknown后，不可盲目重跑HTTP基线或清库释放槽位。旧M2-A 0003同步Mock验收脚本不再作为当前0004网关入口，不直接跑在旧卷上。

### 9. 本阶段文件清单

新增：`backend/app/{queue.py,worker.py,gateway_provider.py,ai_admin.py}`；`migrations/versions/0004_ai_queue.py`；`ops/ai_maintenance.py`；`ops/m3a/{compose.yaml,inside.py,validate.py,final_verify.py,README.md,.gitignore}`；`tests/test_queue.py`；`scripts/gateway-compatibility.mjs`；本报告及evidence/M3-A。

修改：`backend/app/{db.py,config.py,main.py,auth.py,schemas.py}`、`tests/test_auth.py`（显式种合成额度）、`Dockerfile`、`.dockerignore`、`compose.yaml`（worker）、`openapi.json`、`README.md`。没有新增依赖，原锁定版本与哈希保留。后台private-state及本地源码归档不入Git。

### 10. M3-B前置条件与停止边界

本阶段只验收非付费基础。真实Provider/正式M3仍BLOCKED：

1. 受信HTTPS域名、DNS、证书及经批准的网络规则；独立Android包真实账号/Token/网络/会话及AI状态映射验收。
2. 供应商官方模型/视觉/json_mode兼容及真实价格、缓存计价、usage语义核验；当前8M合成上界不能作为真实费用保证。
3. 明确真实调用授权、最大请求数/预算/停止条件，服务器受限密钥注入及轮换；当前没有真实Key或可启用的真实实现。
4. 为未知费用、未知槽位和usage超预留制定经审核的对账处置；不要直接复用Fake的未计费保证。补齐周期额度、价格不可变运维、生产指标告警和灾备容量演练。
5. 真正切换App前还需完成M2-B遗留签名升级、API36和本地数据/任务安全准入项；本阶段不改App采纳逻辑，也不能据此宣布全部M2/M3上线验收通过。

未做真实付费探针、真实邮件、公开注册、正式APK发布或Git推送。本阶段完成后停止，等待审核，不进入M3-B或M4。


---

<a id="report-m3-b0-report"></a>
## M3-B.0：DeepSeek 接入准备与费用安全加固

验收日期：2026-11-18。范围：非付费协议适配、费用安全和临时内容保护。**本阶段通过，不代表真实模型发送或上线获批。真实 DeepSeek 请求 0，真实邮件/短信 0；真实 Provider 默认关闭且没有可启用的网络 Transport。**

### 1. 结论与证据口径

| 项目 | 状态 | 证据/边界 |
|---|---|---|
| 官方文档读取、版本及价格候选固化 | PASS | `backend/contracts/deepseek-20261118.json`，仅读取公开文档，未调用认证、余额或推理 API |
| DeepSeek 协议适配、Fake HTTP 故障测试 | PASS | `backend/app/deepseek_provider.py`、`backend/tests/test_provider_safety.py` |
| 默认关闭、无 Key、无真实网络发送 | PASS | DisabledHTTPTransport；Settings 只允许 mock/allow_real_ai=False；测试拒绝传入 Key |
| 本地后端回归 | PASS | 150 passed、7 skipped、6 warnings；跳过的都是 PostgreSQL 专项 |
| ECS 独立 PostgreSQL 全量回归 | PASS | 最终 157 passed、0 skipped、8 warnings；131.1 秒 |
| ECS 容器/Worker/备份密文/预算恢复 | PASS | 初轮 31 项集成检查；最终再次执行持久化、CLI 证明校验、账本和泄漏扫描 |
| M3-A 旧 unknown 与旧卷完整性 | PASS | 原 unknown 2 笔、cost_ledger 20 行，前后摘要一致 |
| 真实模型效果、真实 usage/计费 | UNVERIFIED | 没有调用真实上游；文档确认不等同于运行确认 |
| 可信完整输入费用上界、真实 dispatch | BLOCKED | 完整文本/聊天模板 Token 上界未建立；不能使用合成上界代替 |
| Android→ECS 受信 HTTPS | BLOCKED | 无已配置域名和可信 HTTPS 地址；本阶段未绕过证书校验 |
| KMS、密钥轮换、备份灾难恢复 | UNVERIFIED | 当前仅测试单密钥加密、重启和密文备份检查，未实施生产恢复体系 |

允许字段服务器摘要：`docs/backend-migration/evidence/M3-B0/verified-server-summary.json`。私有完整测试输出保留 ECS，不批量下载含合成会话、照片或验证码的原始文件。所有供应商故障均为 Fake HTTP；所有费用均为合成额度，不是实际 DeepSeek 消费。

### 2. 基线保护

开始时 HEAD：`a8794cea6c2dff1a411e77c111db788de0b392a2`。工作区原有 App、backend 和迁移文档修改，未重置、清理、推送或混入正式版本发布。预检记录在 `evidence/M3-B0/git-before.txt`。

本地快照 `.local-snapshots/M3-A-20261118-150559.tar.gz`，1079 文件，SHA-256 `2d0ba5916406341304e635a7d075550249738cf46fdcb3f254d04e82072e7e19`。快照不含运行密钥、.env 或私有测试状态；恢复凭据不属于源码快照。快照验证回执：`evidence/M3-B0/snapshot.json`。

结束逐文件对比快照：796 个 App 文件，以及既有 Prompt、OpenAPI、0001–0004 迁移等 6 个冻结文件均未变，见 `evidence/M3-B0/source-integrity.json`。工作区中的 App 修改是进入本阶段前已有成果，本阶段没有改正式 AI 路径、营养算法或 SQLite。

原 M3-A 项目 `qingshi-m3a-ee20a035c9` / 卷 `qingshi-m3a-ee20a035c9_pgdata`：仅短暂启动原数据库只读 SELECT，随后停止；未运行迁移或对账。两笔 unknown 的前后摘要均为 `f2980c6cb89d507865cc3456f5a140bb0f483b9c046d4748aeb18e24d563883b`，原 ledger 20 行。见 `m3a-preserved-before.json` / `m3a-preserved-after.json`。**没有为清理测试而将旧 unknown 置零、删除或释放。**

### 3. 官方接口核验

以下是 2026-11-18 访问的官方在线文档（无独立文档版本号），链接、访问日和政策摘要另存 `evidence/M3-B0/official-sources.json`。文档的后续更新需要新价格/合约版本，不能覆盖已有价格行。

| 核验内容 | 文档确认 | 尚未确认 |
|---|---|---|
| 图片模型 | `deepseek-flash`，文档展示服务版本 `DeepSeek-V4.1-Flash-1017`；Pro0813 不支持图片 | 可在请求中锁定权重版本的独立不可变 model ID |
| 图片结构 | Chat Completions 的 user.content 包含 text 和 image_url；图片可用 data URL | 真实图片识别质量、实际重采样/usage |
| 图片计量 | 文档说明自动缩放，每图片最多 1024 Token | 完整请求文本、聊天模板、图片组合的可信总输入上界 |

依据：[价格/模型](https://api-docs.deepseek.com/quick_start/pricing/)、[视觉输入](https://api-docs.deepseek.com/guides/vision/)。不采用旧实验视觉模型的 384 Token 数值。

请求固定为 `POST https://api.deepseek.com/chat/completions`，`model=deepseek-flash`、`stream=false`、`thinking={"type":"disabled"}`、`response_format={"type":"json_object"}`；保留客户端原 max_tokens：识别 2048、食谱 700。官方范围包含这些值。JSON 模式仍可能产生空白或被长度截断；不能将 response_format 当作业务 Schema 保证。[Chat 合约](https://api-docs.deepseek.com/api/create-chat-completion/)、[thinking](https://api-docs.deepseek.com/guides/thinking_mode/)、[JSON 模式](https://api-docs.deepseek.com/guides/json_mode/)。

本地保留单张 JPEG、最长边 1280、Base64 上限 6Mi 字符及总请求 7MiB 的既有较严约束；不引入外部图片 URL、文件引用、工具或额外照片格式。多照片归属仍沿用现有合成图片和业务响应字段，不重写客户端压缩。

usage 保留 prompt_tokens、completion_tokens、total_tokens、prompt_cache_hit_tokens、prompt_cache_miss_tokens 及完整原始扩展字段。校验整数非负、总量/缓存分解一致；若有 prompt_tokens_details.cached_tokens 则须与命中数一致。缺失或异常不能结算为零。文本字符/Token 的近似值不能当费用上界。[Chat usage](https://api-docs.deepseek.com/api/create-chat-completion/)、[Token 说明](https://api-docs.deepseek.com/quick_start/token_usage/)。

错误分类：400 格式、401 认证、402 余额、422 参数、429 限流、500/503 服务错误。文档没有提供这些响应“一定未计费”的保证，本实现不据此退款或自动重试；认证/余额异常同时关闭新 dispatch。[官方错误说明](https://api-docs.deepseek.com/quick_start/error_codes/)。

**UNVERIFIED：**未在已核验的 Chat 文档中找到可依赖的请求幂等键或执行历史查询契约。Responses 文档明确无状态，store/previous_response_id/background 不支持；这不能推出供应商所有产品都没有查询能力，也不能据此宣称绝对 exactly-once 计费。当前无法自动对账未知上游执行。[Responses 限制](https://api-docs.deepseek.com/guides/responses_api/)。

### 4. 价格候选与费用上界

官方文档价格单位为 **USD / 1,000,000 Token**：

| Flash | 缓存命中输入 | 缓存未命中输入 | 输出 |
|---|---:|---:|---:|
| 非高峰 | 0.003 | 0.15 | 0.60 |
| 高峰 | 0.006 | 0.30 | 1.20 |

文档高峰区间为工作日 UTC 01–04、06–10，中国法定节假日除外。具体账户结算币种、汇率以及跨区间请求采用哪个计价时点仍 UNVERIFIED；本阶段不实现自动时段判价。[官方价格](https://api-docs.deepseek.com/quick_start/pricing/)。

不可变候选 `dsflash-doc-20261118-usd-nano-peak-v1`：currency=USD、unit=USD_nanodollar（十亿分之一美元），每 Token 整数费率命中 6、未命中 300、输出 1200，保守采用高峰档。`source` 留来源、访问日、模型展示版本和政策摘要；`synthetic=False`、`input_cap=NULL`、`dispatch_approved=False`。它不会被设为可用调度价格。

`reserve_candidate()` 默认返回 None。只有未来审定完整文本/模板 Token 上界 T 后，才可评审类似 `(T + 1024 × 图片数) × 300 + 最大输出Token × 1200` 的保守候选；这只是条件公式，**当前不能证明 T，不能据此放行真实调用**。不把 synthetic-v1、XTS 或 8,000,000 合成上界解释为真实规则。

现有 Mock 预算继续原子预留/按合成 usage 结算，真实费率没有混入 XTS 账户。解析失败但有效 usage 已存在时保留计费信息；usage 缺失、发送后断线、无法确认计费的错误保留 reservation 为 unknown。超预留关停 dispatch 并保留异常占用，不将差额隐藏为零；人工确认金额超过预算同样触发关停。

### 5. Provider 与业务兼容

`DeepSeekProvider` 在既有 execute 抽象下实现固定请求构造、响应封装和错误分类。默认 DisabledHTTPTransport；仅接受显式注入的离线 FakeHTTPTransport，拒绝 API Key。没有真实 HTTP 发送实现、真实密钥配置或客户端可控 URL/model/provider/system Prompt。Worker 在领取任务前运行适配器 preflight，默认依旧 FakeProvider。

单次调用不自动重试，超时 60 秒，保留响应大小上限 1MiB；超时、断线、外层非法 JSON、截断、缺字段和非 JSON 业务内容都不能推动未知发送重发。非 JSON 文本可在加密原响应中保存，非 UTF-8 采用替换解码；超大响应不完整留存，不能宣称逐字节保存所有上游字节。

完整响应、finish_reason、完整 usage 进入加密 raw；客户端 status.usage 仅投影既有五个数字/nullable 字段，避免嵌套 usage 破坏旧平面结构。异常 usage 扩展文本不进入明文账本。food-portion-v8、recipe-recommend-v3、few-shot 和客户端解析/营养计算保持原样，不新增每日 AI 总结。

兼容回归：15 解析/营养断言、2 多图归属、2 食谱固定断言共 19；请求构造对照 5。正常食物、饮料、共享菜、排除项、不可靠图片、旧版响应、酒类过滤和食谱继续使用既有固定集。真实视觉质量仍 UNVERIFIED。

### 6. unknown 管理员处置

新增 `ai_reconciliations` 与 `cost_adjustments`（模型 AIReconciliation/CostAdjustment），同时保留原 request、attempt、reservation 和 cost_ledger。价格、原 ledger、调整/处置事件通过数据库触发器拒绝 UPDATE/DELETE；不是可以抵抗数据库超级用户的防篡改系统。

处置入口仅 `backend/ops/reconcile_ai.py`，无 HTTP 管理 API。受信 SSH 管理员提供私有元数据及原始证明文件：operator、reason、operation_id、金额、证据类型/引用/SHA-256；文件权限/摘要/大小均校验。摘要只能证明文件完整性，供应商证明真实性及请求归属仍需人工核对。无证据不能清零；零额仅接受明确未计费证明；synthetic 证明不能用于真实价格。

锁顺序 control→request→budget。初次对账通过追加事件释放预留并计入确认金额；修正使用新 operation_id 追加正/负差额，绝不修改旧结算事件。同 operation_id 同参数幂等、不同参数 409；UUID 标准化。原任务仍为 delivery_uncertain，reconciled_at 标记并递增 fence，释放其并发槽；不会回到 queued，不重新发送。

新 B0 环境实际演练两笔 unknown 占满槽位、第三笔排队：对账 A=123 后 C 可执行；随后带实体合成证明更正 A=124，重复 CLI 不重复入账。最终处置头 2、调整事件 4、原任务 attempt 仍为 1、原 ledger 未改变；另有 1 笔 B0 synthetic unknown 故意保留。123/124 是合成单位，不是美元。M3-A 原两笔 unknown 没有参与演练。

详细停止/恢复、证明格式和命令见 `backend/ops/m3b0/README.md`。供应商没有已确认历史查询能力时，保留未知及占用，等待正式证明；不能根据租约、HTTP 错误或余额差猜测零费。

### 7. 临时内容与隐私

输入确实包含照片 Base64、用户描述、历史对话/健康相关文本。固定系统 Prompt 由 bundle 版本构造，不额外复制入输入表。新增 AES-256-GCM：32 字节外置 key、随机 12 字节 nonce、AAD 绑定 request_id 和 payload/raw/result；新 B0 的 ai_payloads、ai_results 业务字段存密文封套。完整 usage 在加密 raw；账本只保存白名单数字计数，不保存照片、Prompt 或扩展 usage 文本。

ECS key 0400、仅 UID10001 读取，环境文件 0600，private-state/PGDATA 0700，SQL 备份 0600；镜像不复制 key/.env/private-state。测试扫描日志和镜像元数据未见已知密钥/Token/照片/Prompt 哨兵，实际 pg_dump 未见合成照片/文本哨兵且存在密文封套；这不是对任意敏感字段绝对无泄漏的证明。

当前加密为显式 key 配置：未设 key 的兼容 Mock 环境仍可明文运行；设 key 的环境拒绝旧明文内容。没有改写旧 M3-A 数据，不能把它描述为全库加密。认证邮箱、任务元数据和财务事件仍有明文字段。

现有策略：执行后删除输入、未执行输入默认 24 小时、结果默认 7 天；注销账号内容按既有清理/maintenance 路径测试，保留幂等墓碑和财务记录。TTL 是逻辑删除，不保证 WAL、旧页或旧备份物理擦除。供应商默认前缀缓存另有其自身保留策略，确切保留时长/删除 SLA 未核实；store=false 不等于供应商完全不保留。[官方缓存说明](https://api-docs.deepseek.com/guides/kv_cache/)。

生产建议：短期业务备份与长期财务备份分离、受限备份访问、独立密钥托管和轮换、最小权限非超级用户 DB 角色。当前单 DEK 无 keyring/KMS/用户级密码销毁；key 与备份仍处同一受限服务器，不具备生产灾备隔离。原始私有合成 state/Mock 邮箱用于跨进程验收，保留服务器受限区，不作为生产调试日志导出。

本阶段实际验证重启解密与备份内容检查，**未执行完整备份恢复**。未来恢复必须先停 dispatch，校验匹配 key，隔离恢复卷，对 RPO 内 queued/dispatching 和丢失结果做人工核对；不能因恢复后无结果自动重发。旧镜像不能直接接入密文新卷。

### 8. 数据库迁移与文件清单

新增 `0005_provider_safety.py` 为增量迁移：reconciled_at、价格 unit/source/可空 input_cap、处置和调整表及不可变触发器。0001–0004 不变。在全新 B0 卷先用 0004 写入旧行，再 upgrade head 并重复执行，确认旧行保留。没有对原 M3-A/M2 卷执行此迁移。迁移回滚为 forward-only，不能以删除审计表作为回滚办法。

本阶段新增：

- `backend/app/deepseek_provider.py`、`content_vault.py`、`price_policy.py`、`reconciliation.py`、`immutability.py`。
- `backend/contracts/deepseek-20261118.json`、`backend/migrations/versions/0005_provider_safety.py`。
- `backend/ops/reconcile_ai.py`；`backend/ops/m3b0/{compose.yaml,validate.py,inside.py,final_verify.py,README.md}`。
- `backend/tests/test_provider_safety.py`（新增 58 项用例/参数实例）。

本阶段修改：`backend/app/{config.py,db.py,queue.py,worker.py,gateway_provider.py}`、`backend/tests/test_queue.py`（改用无效价格指针测试，不能再删除不可变价格）、`backend/{Dockerfile,.dockerignore,README.md,pyproject.toml,uv.lock,requirements.lock,requirements-test.lock}`。cryptography 固定 50.0.2，依赖锁含 hash；AESGCM 用法参考[官方 AEAD 文档](https://cryptography.io/en/latest/hazmat/primitives/aead/)。报告与证据新增于 `docs/backend-migration/evidence/M3-B0/` 及本文件。

### 9. 实际执行与 ECS 验收

以下命令均实际执行；初轮部署脚本在后续仅修正重复阶段证据文件名为独占随机名，避免覆盖本轮早期阶段文件。完整初轮固定检查保存在 driver.log；该辅助文件命名修正未重新执行整套部署。最终运行代码和测试已重新验证。

```sh
# 本地：依赖安装、静态检查及回归
cd backend
UV_CACHE_DIR=/tmp/qingshi-m3b0-uv-cache /Users/initial512/.local/bin/uv sync --frozen --group dev
.venv/bin/ruff check app tests ops migrations
.venv/bin/pytest -q
node scripts/compatibility.mjs
node scripts/gateway-compatibility.mjs
PYTHONPATH=. .venv/bin/python scripts/export_openapi.py
# ECS：只在全新目录执行初始化
ssh -o BatchMode=yes qingshiji-ecs
cd /opt/qingshiji-m1-test/m3b0-20261118-a650/backend
sudo -n python3 -u ops/m3b0/validate.py
sudo -n python3 -u ops/m3b0/final_verify.py
```

命令结果依据：`dependency-install.txt`、`local-ruff.txt`、`local-pytest.txt`、`client-compatibility.txt`、`request-builder-parity.txt`、`verified-server-summary.json`。OpenAPI 17 路径与 M3-A 字节一致，未增加公开对账或真实模型入口。

ECS Ubuntu 22.04、2 vCPU/4GiB；独立项目 `qingshi-m3b0-2b0c0a4807`、PostgreSQL 17.4、新卷 `qingshi-m3b0-2b0c0a4807_pgdata`。Docker build、迁移、健康、API/Worker 成功；初轮 PG 155 passed，最终加固后 **157 passed**。最终 warnings 为依赖弃用/字段属性及测试数据库建表相关提示，未作为失败隐去；完整输出服务器保留。

最终 PG 回归覆盖：并发结算/幂等、价格及账本不可变、故障分类、超时断线、非法/截断/缺字段响应、usage 缺失/不一致/扩展注入、真实关闭与无 Key 拒绝、A/B 归属、加密完整性/AAD/错 key、TTL/注销和并发管理员处置。既有队列双 Worker、fencing、未知不重试等测试继续通过。

跨容器集成包括：持久 Worker 解密输入→Mock 结果→账号 GET；两 unknown 阻塞→CLI 对账释放槽位→第三任务运行；实际 PG/API/Worker 重启后可读密文；停 PG 时 ready/me 返回 503、live 200，恢复后可读；费用 scope 汇总含 adjustment 后一致；原任务不增加 attempt。

最终服务器只读核对：B0 api/worker/db 均 Exited(0)，所有 8 个旧/新 PG 卷保留；B0 internal 网络，无宿主端口映射。ss 未发现 8000/5432/80/443 监听；公网 SSH 为既有配置，另有既有本机服务。没有修改 DNS、安全组或防火墙。安全组规则未调用阿里云控制面另行审计，不能将宿主端口检查等同完整云规则审计。

服务角色沿用独立测试 POSTGRES_USER 初始化角色，具有管理员权限；触发器仅证明普通 DML 不可更改，不能替代生产应用最小权限、审计存储分权。原始 driver.log、final-driver.log 与私有证据保留本 ECS 项目目录；未复制旧卷、不使用 down -v、不删除任何原任务/账本。

### 10. 阻断项与 M3-B.1 准入

| 项目 | 状态 | 解除要求 |
|---|---|---|
| 完整输入 Token/费用上界 | BLOCKED | 核实聊天模板/文本/图片总上界，价格单位及最大输出，评审预留模型；不能用近似字符估算放行 |
| 不可变模型/计价时点、账户币种 | UNVERIFIED | 官方说明或明确受控验证；价格变化新建版本 |
| 真实网络 Transport | BLOCKED | 单独实现和审核 TLS、密钥注入、连接阶段错误、响应限制；不得在本阶段默认启用 |
| 上游真实 usage、错误计费、查询/幂等 | UNVERIFIED | 官方支持确认或后续获批的小额实验；无法确认时保持 unknown/人工证明 |
| 真实账号 Android HTTPS | BLOCKED | 用户提供已授权域名/DNS/受信证书，另行批准必要变更；不能用隧道 HTTP 冒充 |
| 生产内容保护与恢复 | UNVERIFIED | 最小权限角色、密钥轮换/备份分离、完整恢复演练、旧明文治理和供应商保留策略 |

进入任何真实调用前必须取得**新的明确授权**：允许使用的模型/合成输入、最大调用次数、每次和总费用上限及币种、停止条件、授权时间窗、受限密钥配置方式和责任人。密钥应进入受限服务端配置，不能写入聊天/Git/镜像/App。还需建立可信预留和账户/全站预算，明确未知请求将持续占用预算，不以自动重试排障。公开 Android 联调另需可信 HTTPS；即使只在 ECS 内部做受控付费探针，也不能省略费用授权。

本次仅完成 M3-B.0，已停止隔离容器并保留证据、密钥、备份和持久卷。未进入 M3-B.1/M4，未执行任何真实模型调用。


---

<a id="report-m3-b01-report"></a>
## M3-B.0.1：Provider 合约修正与真实调用安全准入

验收日期：2026-11-18（Asia/Taipei，UTC+8）。范围：针对性修复、离线测试和非付费准入评估。**真实 DeepSeek 请求 0 次，真实邮件/短信 0 条。真实调用仍默认关闭，没有填入真实 Key，没有进入 M3-B.1 或 M4。**

### 0. 结论

| 项目 | 状态 | 说明 |
|---|---|---|
| 视觉 JSON 模式核对 | PASS（代码早已正确，报告描述有误） | M3-B.0 源码**没有**无条件发送 `response_format`；视觉不发送，食谱发送 `json_object`。M3-B0 报告 §3 的写法与源码不一致，本报告更正 |
| 请求体黄金对照（字节级） | PASS | 6 个用例，服务器发出的字节与原客户端 `JSON.stringify(build*RequestBody())` 完全一致；含 jsonMode=true 差异检查 |
| 空白/非法 JSON/length/异常 usage | PASS | 视觉 10 种响应变体及原有食谱/通用用例 |
| 官方计价与 Token 上界 | 部分证明 | 图片≤1024、输出≤max_tokens 由文档给出；完整文本+聊天模板上界**未证明** |
| HTTP Transport | 已实现但未启用 | 三重锁关闭；离线假连接测试通过 |
| 加密与恢复 | PASS（隔离演练） | 全新 PG 实际备份→恢复，确认恢复会重新暴露已发送任务，隔离后 0 次重发 |
| 本地回归 | PASS | 202 passed、7 skipped（PG 专项） |
| ECS 独立 PostgreSQL | PASS | 209 passed、0 skipped、8 warnings |
| 真实付费调用准入 | **BLOCKED** | 需新的书面授权和第 7 节条件 |

### 1. JSON 模式差异与修复结果

#### 1.1 原客户端（基准，未修改）

- `health-ai-app/src/infrastructure/deepseek/visionRequest.ts:99`：`if (opts.jsonMode) body.response_format = { type: 'json_object' };`
- `src/app/useJobQueue.ts:17`：`useState(false)`，默认 jsonMode=false；仅内部构建的诊断页 `InternalDiagnosticsScreen.tsx:35` 有开关（`AppRouter.tsx:107` 受 `isInternalBuild()` 限制）。
- Key 检查请求 `visionRequest.ts:69` 固定 `jsonMode: false`。
- `recipeRequest.ts:56`：食谱固定 `response_format: { type: 'json_object' }`。
- `git diff -- health-ai-app/src/infrastructure/deepseek` 为空，客户端请求构造未改。

#### 1.2 后端源码核对（M3-B.0 实际版本）

以 ECS 上 M3-B.0 验收目录 `/opt/qingshiji-m1-test/m3b0-20261118-a650/backend`（157 项 PG 测试所用源码）为证据：

- `app/gateway_provider.py:65-66`：`if kind == "recipe": body["response_format"] = {"type": "json_object"}`（SHA-256 `33350b4a…`，与当前本地文件逐字节相同）。
- `app/deepseek_provider.py:92-94`（B0 版，SHA-256 `583322255a8f…`）：`expected = {"model","messages","max_tokens","stream","thinking"}`，仅 `kind == "recipe"` 时加入 `response_format`；视觉请求若带 `response_format` 会因键集不符被拒绝。
- `tests/test_provider_safety.py:115`（B0 已有）：`assert ("response_format" in body) == (kind == "recipe")`。
- M3-A 报告第 94 行的描述（“视觉仍 2048、无强制 json_mode”）与源码一致。

**不一致：** `M3-B0-report.md` 第 45 行写“请求固定为 … `response_format={"type":"json_object"}`”，读起来像所有请求都发送。源码从未如此。这是报告措辞错误，不是代码缺陷。本阶段**没有改变**视觉/食谱的 JSON 模式行为，只补测试和证据。

#### 1.3 jsonMode=true 的处理

客户端 jsonMode=true 只是内部诊断开关，生产默认 false。后端 API 不接收 jsonMode 字段（`schemas.py` 的 `Strict` 为 `extra="forbid"`）。服务器只构造默认 false 的视觉请求；带 `response_format` 的视觉请求体被 `prepare_body` 拒绝（发送前，0 次传输）。黄金脚本证明：客户端 jsonMode=true 与 false 的请求体**只差** `response_format` 这一个字段。

需要用户决定：如果以后要在服务器端复现诊断用的 jsonMode=true，需要另外批准一个服务器端受控开关（不能由客户端控制）。本阶段不加，以免改变业务行为。

#### 1.4 本阶段相对 M3-B.0 的代码改动

| 文件 | 改动 |
|---|---|
| `backend/app/deepseek_provider.py` | 新增 `encode_body()`：`ensure_ascii=False`、紧凑分隔符、禁止 NaN，生成实际发送的 UTF-8 字节；Prompt、few-shot、thinking、max_tokens、模型均未改 |
| `backend/app/deepseek_transport.py`（新） | 未启用的 HTTPS Transport，见第 4 节 |
| `backend/app/queue.py` | 新增 `quarantine_restored()`：恢复后隔离未发送任务 |
| `backend/ops/ai_maintenance.py` | 新增 `quarantine-restored` 管理命令 |
| `backend/Dockerfile` | validation 镜像额外复制 `contracts/wire-golden.json`（ECS 首轮测试因缺失而无法收集用例） |
| `backend/contracts/wire-golden.json`（新） | 6 个用例的 payload 和客户端字节 SHA-256 |
| `backend/scripts/wire-golden.mjs`（新） | 用原客户端 TS 构造器对照服务器字节 |
| `backend/tests/test_m3b01.py`（新） | 52 项测试 |
| `backend/ops/m3b01/validate.py`、`drill.py`（新） | ECS 隔离回归和恢复演练 |

`prompts/bundle.json`（`47b8a136…`）与 M3-B.0 完全相同；OpenAPI 重新导出后哈希不变（`8dc54c36…`，17 个路径）。

### 2. 请求体兼容证据

`node scripts/wire-golden.mjs`：**30 项断言通过**（6 个用例：4 个视觉、2 个食谱）。

- 视觉用例：无描述；前后普通空格；前后 BOM+空格（trim 后两例字节相同，SHA 均为 `f04f5f11…`）；含引号、反斜杠、换行、制表、控制字符、U+2028/2029、emoji、`</script>` 的转义压力描述。食谱用例：无历史；带 1 轮成功历史且问题含换行与引号。
- 每个用例：服务器 `encode_body(prepare_body(build_request()))` 与客户端 `JSON.stringify(body)` **逐字节相等**；客户端字节 SHA-256 与 `wire-golden.json` 中的冻结值一致；视觉没有 `response_format`、食谱有。
- 每个视觉用例另有：客户端 jsonMode=true 只多出 `{"type":"json_object"}`；服务器拒绝该请求体。
- 与 M3-A 的 `gateway-compatibility.mjs`（模型固定为 mock）不同，本脚本比较的是真实发送字节（`model=deepseek-flash`）。
- pytest `test_wire_bytes_match_client_golden[0-5]` 在 Python 侧独立复核相同 SHA-256。

响应侧（`test_vision_response_variants`，Fake HTTP）：

| 用例 | 任务状态 | 预留 |
|---|---|---|
| 纯 JSON（jsonMode=true 风格） | succeeded | settled |
| ```json 代码块（jsonMode=false 常见） | succeeded | settled |
| 40 个空格（JSON 模式空白输出） | failed | settled（有有效 usage，按实际计费） |
| 非 JSON 中文文本 | failed | settled |
| 截断 JSON | failed | settled |
| finish_reason=length | failed | settled |
| 顶层数组 | failed | settled |
| usage 缺失 / 不一致 / 10^12 | succeeded | **unknown**（不当作 0 结算） |

另外：usage 超出预留时关闭 dispatch（`test_completion_over_max_tokens_closes_dispatch`）。上述用例都只调用 1 次 Transport，不自动重试。原有 `test_provider_safety.py` 中的外层非法 JSON、缺 choices/content、空白、length、NaN 及 usage 用例继续通过。客户端解析/营养兼容：15+2+2 项通过。

### 3. 官方计价与 Token 上界

来源均为 2026-11-18 17:19–17:23（Asia/Taipei）访问的公开文档，详见 `evidence/M3-B01/official-sources.json`：[价格](https://api-docs.deepseek.com/quick_start/pricing/)、[中文价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)、[视觉](https://api-docs.deepseek.com/guides/vision/)、[Token](https://api-docs.deepseek.com/quick_start/token_usage/)、[Chat API](https://api-docs.deepseek.com/api/create-chat-completion/)、[JSON](https://api-docs.deepseek.com/guides/json_mode/)、[错误码](https://api-docs.deepseek.com/quick_start/error_codes/)、[限速](https://api-docs.deepseek.com/quick_start/rate_limit/)、[余额](https://api-docs.deepseek.com/api/get-user-balance)。

#### 3.1 文档事实（与 B0 合约一致）

- `deepseek-flash` 对应 DeepSeek-V4.1-Flash-1017；上下文 1M；最大输出 384K。
- 每百万 Token：USD 命中 0.003/0.006、未命中 0.15/0.30、输出 0.60/1.20（闲时/高峰）；**CNY 命中 0.02/0.04、未命中 1/2、输出 4/8**。B0 合约只有 USD；账户结算币种仍未核实。
- 费用 = Token × 单价，先扣赠送余额再扣充值余额；DeepSeek 保留调价权。
- 公开文档没有找到单 Key/账户消费上限、预算告警、请求幂等键、错误响应不计费的承诺。

#### 3.2 分类结论（高峰、缓存未命中、保守口径）

| 类别 | 结论 | 数值 |
|---|---|---|
| **已证明（文档）图片 Token 上界** | 每图最多 1024 Token；服务器每次最多 1 张 JPEG | 1024 Token = 307,200 nanoUSD = ¥0.002048 |
| **可从请求参数证明的输出上界** | 服务器锁定 max_tokens（视觉 2048、食谱 700）；文档定义它为生成 Token 上限；未发送 `safety_check`，所以不出现文档提到的 `safety_tokens` 计入情况 | 视觉 2,457,600 nanoUSD（¥0.016384）；食谱 840,000 nanoUSD（¥0.0056） |
| **尚不能证明：文本和聊天模板** | 官方离线 tokenizer（`deepseek_v4_tokenizer.zip`，SHA-256 `e7310d1d…`）为字节级 BPE。固定 Prompt 离线计数：food_system 2387、food_user 19、recipe_system 11236 Token。按 schema 长度和 UTF-8 字节可得**候选**文本上界：视觉 ≤13,471、食谱 ≤87,223 Token（假设“Token 数 ≤ 字节数 + 1”；离线对抗样本最大比值 1.0）。但没有证明线上 V4.1-Flash-1017 使用同一 tokenizer；随包模板不含图片/thinking 关闭标记，线上模板开销 **T 未知** | 候选（不含 T）：视觉 ≤6,806,100 nanoUSD（≈$0.0068，¥0.0454）；食谱 ≤27,006,900 nanoUSD（≈$0.0270，¥0.1800）。**不是绝对上界** |
| 文档推导的宽松上限 | 输入+输出受 1M 上下文限制（按 1,048,576 保守取值）；依赖供应商实际执行该限制和当前价格 | 单次 ≤ $0.3170 / ¥2.1135（视觉），食谱 ≤ $0.3154 / ¥2.1028。未经运行验证 |
| **供应商账户实际扣费限制** | 预付费余额是唯一可见的硬限制，余额不足返回 402；未见单 Key 限额。余额查询接口存在但本阶段未调用 | 实际限制 = 专用账户中的余额 |

字符比例（1 中文字符≈0.6 Token）只是文档给出的近似值，本报告没有拿它当上界。`price_policy.reserve_candidate()` 仍然返回 None，`trusted_complete_input_upper_bound` 仍为 null，所以真实 dispatch 仍然不可用。计数证据：`evidence/M3-B01/token-bounds.json`。

另外发现（UNVERIFIED，不影响费用）：离线 tokenizer 会把用户文本里出现的 `<｜User｜>` 等字面串编码成特殊 Token。线上是否过滤未知；原客户端也有相同情况，不是迁移引入的回归。

#### 3.3 费用控制策略与风险

| 控制项 | 策略 | 现状/风险 |
|---|---|---|
| 单请求上限 | 服务器固定模型、max_tokens、单图、thinking 关闭、schema 文本长度、7 MiB 请求体、1 MiB 响应；预留按高峰未命中计算：候选文本上界 + 1024 + 输出 + 模板预留 R | R 未知。证明 T 以前，探针只能按 1M 上下文宽松上限（每次 ¥2.12 / $0.32）预留 |
| 每用户预算 | 用户并发 1；每分钟创建 ≤6；按用户 scope 原子预留，unknown 一直计入占用 | 生产环境日/月额度数值待定 |
| 全站预算 | `BudgetAccount global` 原子预留；超出预留或人工确认金额超预算时关闭 dispatch | 已测试；真实币种价格版本尚未入库 |
| 并发 | 全站 2（上限 4）、用户 1；远低于供应商 2500 | 并发越高，未知占用越多 |
| 上游止损 | 后端专用 DeepSeek 账户和专用 Key；只预充小额，不开自动充值；401/402 立即关闭新 dispatch；探针结束后撤销 Key；控制台余额前后人工对比 | 是否有单 Key 限额需在登录后的控制台核实（UNVERIFIED） |
| 未知费用预留 | 超时、断线、发送不确定、usage 缺失时保持 unknown，不释放、不重试，只能通过有证据的 CLI 对账处理 | 供应商没有查询或幂等能力，unknown 可能长期占用预算 |

主要风险：线上模板/Tokenizer 与离线版本不同；高峰/闲时按哪个时间点计价未知；USD/CNY 账户；DeepSeek 调价；错误响应可能已计费；content_filter、insufficient_system_resource、aborted 等 finish_reason 沿用客户端逻辑（只有 length 判为失败），可能结算后再由客户端判定失败。

### 4. HTTP Transport 安全设计（`app/deepseek_transport.py`，未启用）

| 要求 | 实现 | 测试 |
|---|---|---|
| TLS 证书验证 | `ssl.create_default_context()`，CERT_REQUIRED，校验主机名，最低 TLS 1.2；不满足就拒绝构造 | `test_tls_context_verifies_certificates`；证书错误归为 disconnect/unknown |
| 固定官方主机 | HOST=`api.deepseek.com`:443，PATH `/chat/completions`；URL 与 ENDPOINT 完全一致才继续；`http.client` 不读取代理环境变量，也不跟随重定向（302 归为 unknown） | 拒绝 http、相似域名、/beta、IP 4 种 URL，且没有建立连接 |
| 禁止客户端自定义 URL/模型 | API schema 禁止多余字段；`prepare_body` 锁定键集合、模型、max_tokens、stream、thinking、system Prompt 和单个内联 JPEG；调用方传入的 headers 会被忽略 | `arbitrary_controls` 等 |
| 超时和响应大小 | 连接 10 s；**总截止时间 60 s**，每次读取前重设 socket 超时，防止 keep-alive 空行一直拖延；请求 ≤7 MiB；响应读到 1 MiB+1 后截断，判为 response_limit | 慢速空行、600KB×2 大响应、请求超限都已测试 |
| 发送前持久化 | Worker 先提交 dispatching、delivery=uncertain 和 attempt，再调用 Transport | `test_send_boundary_persisted_before_transport` 用独立 Session 在发送前确认 |
| 密钥来源 | 只读取服务器绝对路径的普通文件：不跟随符号链接、0600 或更严、属于本 UID、≤256 字节、20–200 个可打印 ASCII 字符；错误信息不含 Key；repr 打码 | 6 种异常文件；Key 不出现在 repr、vars 和日志中 |
| 401/402 停止新任务 | 认证失败或余额不足时关闭全站 dispatch，返回 503，排队任务保持 queued | `test_auth_or_balance_failure_stops_new_tasks[401/402]` |
| 超时/不确定不自动重试 | 连接、读取、断线、坏状态行、超大响应、3xx：delivery_uncertain + 预留 unknown；attempt 始终为 1 | 9 种参数化用例 |

三重关闭锁：Settings 只允许 `provider=mock`、`allow_real_ai=False`；`DeepSeekProvider.preflight` 只接受 FakeHTTPTransport；`LIVE_NETWORK_APPROVED=False` 时拒绝真实 socket 工厂。生产代码（app/、ops/）没有导入 `LiveHTTPSTransport`，Worker 默认是 FakeProvider。测试的 conftest 禁止除 PG 5432 以外的所有出站连接。

保守点和已知局限：连接前失败理论上可以判为“未发送”，本实现仍按不确定处理，宁可多占预算；DNS 解析不受 socket 超时控制（UNVERIFIED，上线前应限制解析器超时）；Key 文件属主和挂载方式需按生产部署另行审核。

### 5. 加密及恢复测试结果

**加密行为：** AES-256-GCM，AAD=`<request_id>:<payload|result|raw|legacy>`；kid 是 Key 的 SHA-256 前缀。错误 Key、缺 Key、密文被篡改时返回 503（`content_unavailable`）且不泄露明文。Worker 发送前解密失败时，**不发送**，任务保持 queued，到期后释放预留（`test_wrong_key_at_dispatch_never_sends`）。

**旧明文：** 配置 Key 后，旧明文记录返回 503 `unencrypted_content_blocked`，原记录保持不变。策略是不自动迁移、不删除，由 payload 24 h / result 7 d TTL 自然过期。M3-A 旧卷不读取也不修改。

**密钥轮换：** 当前只支持一个活动 Key。直接替换 Key 会让旧密文全部 503（已测试），所以**轮换尚不可用**。可行方案：keyring（多个 kid → Key），新 Key 只用于加密，旧 Key 只读，后台重新加密，完成后再退役旧 Key。未实现（UNVERIFIED）。

**备份分离：** 数据库 dump 中只有 `_sealed` 密文（演练确认合成哨兵文本不在 dump 里）。Key 是独立文件（0400、UID 10001、只读挂载），不进入镜像、Git 或 dump。生产需要把 Key 备份放在另一处保管（KMS 或离线保险箱），并定期做“dump + 对应 Key”的恢复测试；KMS 尚未实施。

**Worker 恢复和重复发送（ECS 真实 dump/restore 演练，项目 `qingshi-m3b01-333e40414f`）：**

1. 备份时状态：done=succeeded、queued=queued、inflight=dispatching。
2. 备份后源库继续运行，queued 被发送（Fake 调用 1 次）。
3. **恢复出的副本把这条已发送请求重新显示为 queued，且 dispatch 开关为开**。证明直接在恢复库上启动 Worker 会重复发送。
4. 匹配的 Key 可以打开恢复后的密文；错误 Key 和无 Key 都返回 503。
5. 运行 `quarantine_restored()` 后：关闭 dispatch（原因 restored_quarantine）；queued/dispatching 改为 delivery_uncertain，预留改为 unknown；管理员重新打开 dispatch 后 **Provider 调用 0 次、attempt 0 次**；全站预留总额与 hold 一致。
6. API 日志中没有生成的环境密钥和哨兵文本。

恢复规程要求：只启动 DB 和 API，**先**运行 `ai_maintenance.py quarantine-restored`，**再**启动 Worker。当前没有机制在代码层面强制这个顺序（compose 中 worker 设置了 `restart: unless-stopped`），上线前应改为强制门禁（UNVERIFIED）。

**旧 unknown 记录：** 本阶段没有启动 M3-A（`qingshi-m3a-ee20a035c9`）或 M3-B.0（`qingshi-m3b0-2b0c0a4807`）的容器或数据库。两个项目的卷仍在，容器保持原来的 Exited 状态。没有修改、删除或释放任何旧 unknown 记录；本轮也没有重新读取它们的内容摘要。

### 6. 测试命令与实际结果

本地（Mac mini，`backend/`）：

| 命令 | 结果 |
|---|---|
| `.venv/bin/ruff check app tests ops migrations` | All checks passed |
| `.venv/bin/ruff format --check app tests ops migrations` | 52 files already formatted |
| `.venv/bin/pytest -q -p no:cacheprovider` | **202 passed, 7 skipped**（PG 专项），6 warnings |
| `.venv/bin/pytest -q tests/test_m3b01.py` | 52 passed |
| 黄金/JSON 模式/响应变体（`-k golden or json_mode or …`） | 19 passed |
| 假 HTTP 网络错误（live_transport_failures、slow_drip、http_errors、auth_or_balance、URL、TLS 等） | 29 passed |
| 默认关闭及无 Key（default_is_disabled、real_network_and_real_credentials、key_file_must、arbitrary_controls） | 13 passed |
| 敏感日志（sensitive_values、encrypted_payload_result_restart） | 2 passed |
| 加密/恢复（wrong_key、rotated_key、legacy_plaintext、quarantine、tamper、expiry） | 8 passed |
| `node scripts/compatibility.mjs` | 15 + 2 + 2 assertions passed |
| `node scripts/gateway-compatibility.mjs` | 5 assertions passed |
| `node scripts/wire-golden.mjs` | 30 assertions passed |
| `cd health-ai-app && npm run scan:secrets` | 扫描 449 个文件，未发现疑似真实 Key |
| 定向 grep：backend、docs/backend-migration 中的 `sk-…`、Bearer 长串、私钥头 | 只有离线占位串 |

ECS（`ssh qingshiji-ecs`，全新目录 `/opt/qingshiji-m1-test/m3b01-20261118-ff23`，`sudo -n python3 -u ops/m3b01/validate.py`，17:31–17:35）：全新 PG 17.4 卷，internal 网络，无宿主端口。**PG 全量 209 passed、0 skipped、8 warnings（165.92 s）**；恢复演练 9 项检查和日志扫描 1 项全部通过；完成后停止，卷保留。宿主机没有 8000/5432/80/443 监听。证据：`evidence/M3-B01/verified-server-summary.json`、`ecs-driver.log`。

失败的尝试也如实记录：`m3b01-20261118-9a69`（项目 52c45fc861）因 validation 镜像缺少 wire-golden.json，测试无法收集；`m3b01-20261118-0a05`（项目 bc0f506f47）PG 测试 209 项通过，但恢复步骤报 `schema "public" already exists`。修正 Dockerfile 和 validate.py（新库使用 template0 并先删除空 public schema）后，在全新目录重跑通过。两个失败项目都已停止，卷保留，没有删除。

**真实 DeepSeek 调用：0。**

### 7. M3-B.1 小额真实探针的准入条件

以下条件全部满足前，真实调用保持关闭：

1. **用户新的书面授权**，写明：模型 `deepseek-flash`；只用合成输入（自制食物照片，不用用户数据）；最多调用次数（建议 ≤3 次视觉 + ≤2 次食谱）；单次和总费用上限及币种；时间窗口；停止条件；负责人。
2. **账户隔离：** 后端专用 DeepSeek 账户和 Key，只预充小额（金额由用户决定，例如不超过 ¥10），关闭自动充值；探针后撤销 Key。确认账户币种，如为 CNY，需新建 CNY 价格版本（不能覆盖已有 USD 行）。
3. **预留口径：** T 未证明前，每次按 1M 上下文宽松上限预留（≈¥2.12 / $0.32），并确认全站预算 ≥ 次数 × 该值。预算不够就不发。
4. **Key 保管：** 只放在 ECS 服务器受限文件中（0600、服务 UID、只读挂载）；不进聊天、Git、镜像或 App。
5. **代码开关：** 需要单独评审的提交才能修改 `LIVE_NETWORK_APPROVED`、Settings 的 provider/allow_real_ai 和 preflight；只能在 ECS 隔离项目中开启，探针后立即恢复。
6. **探针目标：** 记录真实 usage（prompt/completion/cache），与离线计数对比求出模板开销 T；核对账单扣费与 usage 是否一致、计价时段和币种；不出现自动重试；unknown 只能人工对账。
7. **可信 HTTPS** 只在 Android 联调时需要；ECS 内部探针不需要，但不能省略上述费用授权。
8. 恢复时“先隔离再启动 Worker”的门禁至少写入运行手册，最好在代码中强制。

### 8. BLOCKED 与 UNVERIFIED

| 项目 | 状态 |
|---|---|
| 真实 DeepSeek 调用 / M3-B.1 | BLOCKED：等待第 7 节授权 |
| 完整输入（文本+聊天模板）可信上界 | BLOCKED：线上 tokenizer 和模板未确认；离线候选值不能代替 |
| Android→ECS 可信 HTTPS | BLOCKED：没有域名和证书 |
| 账户结算币种、计价时间点、调价生效规则 | UNVERIFIED |
| 单 Key/账户消费上限、预算告警（控制台） | UNVERIFIED：公开文档未见 |
| 错误或超时响应是否计费、请求幂等或查询 | UNVERIFIED |
| 线上是否过滤用户文本中的特殊 Token | UNVERIFIED |
| content_filter 等新 finish_reason 的业务处理 | UNVERIFIED：沿用客户端，只有 length 判失败 |
| 密钥轮换 keyring、KMS、异地 Key 备份 | UNVERIFIED：未实现 |
| 恢复后“先隔离再启动 Worker”的代码级强制 | UNVERIFIED：目前只有规程 |
| DNS 解析超时 | UNVERIFIED |
| 生产最小权限 DB 角色 | UNVERIFIED（沿用 B0） |
| 旧 unknown 内容摘要本轮复核 | 未执行（为不启动旧库而有意跳过）；卷和容器状态未变 |
| 真实视觉/食谱质量、真实 usage | UNVERIFIED |
| 服务器端 jsonMode=true 诊断路径 | 未实现，等待用户决定 |

本阶段到此停止。改动全部未提交、未推送；没有改动客户端代码、App 的费用授权逻辑或默认关闭策略；git stash 未动。


---

<a id="report-m3-b02-report"></a>
## 轻食记 M3-B.0.2 Worker 恢复强制门禁

日期为 2026-11-18（Asia/Taipei）。**本机与 ECS PostgreSQL 17.4 全套各 215 项通过，均 0 跳过。两端旧快照恢复演练中，未经审核的 Worker 对恢复任务调用 Fake Provider 均为 0 次。ECS Docker 自动重启验收通过。真实模型、真实邮件、短信均为 0 次。**

### 门禁与费用账本

- 数据库迁移 `0006` 给 `ai_control` 增加部署 epoch、数据库实例标识和人工审核位。增量迁移保留既有行，审核位默认关闭。即使旧数据库中的 `dispatch_enabled=true` 被恢复，单独的开关无法授权。
- 宿主机在 PGDATA、备份、镜像之外保存随机 UUIDv4。API 和 Worker 只读挂载标记所在目录。文件每次重新读取，宿主机能撤下或更换标记，已运行容器可看到变化。标记缺失、格式错误、符号链接、不可读、与数据库不匹配或数据库不可用都会阻止发送。普通 API、Worker 和 PostgreSQL 重启继续使用同一标记。
- PostgreSQL 身份取当前集群的 `pg_control_system().system_identifier` 和当前数据库在 `pg_database` 的 OID。逻辑恢复到新数据库时，即使错误地保留了旧外部标记，数据库身份不匹配仍能阻止派发。当前隔离角色已验证查询权限，生产最小权限角色待验证。[PostgreSQL 控制数据函数](https://www.postgresql.org/docs/17/functions-info.html#FUNCTIONS-CONTROLDATA) · [pg_database](https://www.postgresql.org/docs/17/catalog-pg-database.html)
- Worker 循环先检查绑定和审核，随后在领取、写入持久发送标记和调用 Provider 前再次检查。发送前还检查该任务持有的 fence 及租约。API 在创建新任务时验证相同门禁，未隔离的恢复任务不会经取消或例行过期清理而释放预留。既有结果查询与幂等回放仍可工作。
- `quarantine-restored` 在一个事务中关闭派发、清除审核位，将 `accepted`、`queued`、`dispatching` 置为 `delivery_uncertain`，递增 fence，清理输入，保留原任务与幂等墓碑。原有预留转为 `unknown` 并追加对应账目，源于排队快照的任务可保持 0 个 attempt，已有 attempt 的任务保留该 attempt。既有费用事件与历史 unknown 原记录保留。任务隔离与新绑定随同一事务提交。`resume-reviewed --confirm-reviewed` 显式审核后可接收新任务，恢复任务仍维持 unknown。
- 物理快照、同库覆盖、同集群原 OID 回退可能保留整个数据库身份。该场景依赖下述受控流程先撤下外部 epoch。仍保留匹配 epoch 的非授权原地回退不能被普遍识别。发送前最后一次校验与上游 I/O 之间存在调度窗口，恢复前必须排空未完成发送并停止旧 Worker。此门禁不能撤回已开始的请求。

### 受控恢复规程

当前流程使用 0006 及以上 Worker。历史里程碑脚本与镜像对应各自版本，恢复期间只运行当前 Worker。根 Compose 的标记目录是 `backend/private-state/dispatch`，M3-B.0 内网 Compose 的相对路径以 `backend/ops/m3b0` 为基准。运行以下宿主命令时以根 Compose 为例，使用该部署已有的 Compose 项目及环境参数。多宿主部署应先确认全部 Worker 的标记路径均已撤下，且进程已停止。

1. **隔离**。在复制回任何旧数据、切换连接地址或启动恢复库前，先执行 `python ops/dispatch_epoch.py isolate private-state/dispatch`。这会将活动标记移到挂载目录外，并同步目录变更。保留已有目录和历史标记供审核。然后停止 API、Worker 和可能改写任务的维护操作。记录或排空此前在途请求，保留发送与账单证据。
2. **恢复**。保留源卷和源账本，将备份恢复到独立库或卷，运行 `alembic upgrade head` 并核对内容密钥。标记仍缺失时，Worker 即使启动也无法发送。禁止用旧版本 Worker 指向恢复库。
3. **隔离恢复任务**。宿主机执行 `python ops/dispatch_epoch.py stage private-state/dispatch` 发布全新 epoch，随后在确认 API 管理 CLI 已指向恢复目标后执行 `docker compose exec -T api python -m ops.ai_maintenance quarantine-restored`。存在旧绑定时校验 epoch 已变化。恢复库缺少 `ai_control` 时，仅隔离合成环境可先用 `seed-synthetic` 创建关闭的控制行。
4. **复核与解除**。复核账本、墓碑和未知预留，结合源库、WAL 或独立费用记录清点备份时间之后的任务。旧快照可能完全没有备份窗口之后产生的请求或结算；保留源证据，把缺失的已发送操作从重放来源隔离，证据不足时保持停派发。批准后运行 `docker compose exec -T api python -m ops.ai_maintenance resume-reviewed --confirm-reviewed`。普通运行时临时停派发用 `stop-dispatch`，恢复仍用 `resume-reviewed --confirm-reviewed`，正常重启无需轮换标记。
5. **新库或迁移上线**。合成环境先用 `seed-synthetic` 配置价格与预算，再发布标记。没有待派发任务的未绑定库可以用 `authorize-empty --confirm-reviewed`；有历史待派发任务的库走隔离审核流程。升级前若希望正常发送已排队任务，应在受控条件下先让原系统正常排空。新库未审核前一直关闭。

### 故障注入与数据库验证

本机以官方 PostgreSQL 17.4 源码在临时目录编译、初始化独立实例，通过私有 Unix socket 连接，API 仅监听 loopback。回归、源库和两个恢复库分别隔离。Worker 使用真实入口与 Fake Provider，发送计数记录在数据库外。恢复演练使用实际 `pg_dump` 与 `psql`，演练以 4 个合成并发槽验证历史 unknown 占用后仍可接收新任务。全量回归单独验证默认 2 个槽的规则。[本机验收摘要](../backend-migration/evidence/M3-B02/local-postgresql-summary.json)

| 场景 | 本机与 ECS 结果 |
|---|---|
| API、Worker 普通重启 | PASS，原幂等回放返回已成功结果，仍保持停派发 |
| Worker 发送前崩溃 | PASS，在领取后、发送标记前退出 91。本机测试监督程序及 ECS Docker 均自动重启 Worker。租约到期后合法请求只发送一次 |
| Worker 发送后崩溃 | PASS，Provider 返回后、结果入库前退出 91。本机测试监督程序及 ECS Docker 均自动重启。任务转为 `delivery_uncertain`，保留一笔 unknown 和原 attempt，0 次重发 |
| PostgreSQL 普通重启 | PASS，数据库身份与 epoch 保持，停派发时旧合法队列未送。审核恢复后再重启 API、Worker、PostgreSQL，原任务无需新的批准便成功发送一次 |
| 实际旧快照与错误启动顺序 | PASS，备份后源库实际发送了备份时的 queued。恢复到新库后仍看到同一任务 queued、旧开关开及相同的旧 epoch。提前启动 Worker 实际 Fake 调用 0 次 |
| 撤下外部标记再恢复 | PASS，目标库标记缺失与发布不匹配的新 epoch 两种情况下均提前运行 Worker，0 次调用。恢复出的 dispatching 未在隔离前被例行清理 |
| 审核与显式停止 | PASS，单独打开库内布尔值不派发。无确认参数拒绝恢复。审核解除后只发送一条新任务 |
| 恢复后状态与费用 | PASS，旧 queued 和 dispatching 均为 unknown；attempt 分别为 0、1。原成功记录与崩溃产生的历史 unknown 的请求、attempt、预留、原费用事件摘要一致。预算持有额及支出与状态一致，重复 operation ID 返回原墓碑 |
| 数据库迁移 | PASS，实际 PostgreSQL 从早期迁移建到 0005、写入旧开关再到 0006，旧开启位无法单独派发。另有 SQLite 从头重复升至 head 回归 |
| 标记故障与发送边界 | PASS，单测覆盖缺失、畸形、符号链接、错误 epoch、错误 DB 绑定，以及写完发送标记后撤下外部标记 |
| 真实网络发送 | 真实 DeepSeek、邮件、短信均为 0。每端 Worker 演练各 6 次 Fake 调用，两个恢复目标旧任务均未调用 Fake Provider |

本机 SQLite 回归为 208 通过、7 项 PostgreSQL 专属跳过。实际 PostgreSQL 运行 215 通过、0 跳过、6 条既有依赖警告。Ruff 检查通过。客户端兼容脚本 19 项、请求构造 5 项、黄金请求字节 30 项通过，正式 Android App 未修改。

本机首轮演练把内容加密及并发参数传入全套回归，修复为独立测试数据库及回归参数后通过。次轮本机 HTTP 夹具的 JSON 解析失败，限定夹具直接使用 loopback 后重跑全套通过。

ECS 起初仅完成只读预检。整包源码传输先被自动审查拒绝，理由为缺少明确传输授权。用户随后批准仅传送本阶段差异。实际提交为 10 个既有文件的补丁与 8 个新增代码／合成测试文件，应用于 ECS 内既有 M3-B.0.1 基线的全新副本。

ECS 在 `/opt/qingshiji-m1-test/m3b02-20261118-40fc/backend` 创建独立项目 `qingshi-m3b02-1df75d939f` 与专用卷 `qingshi-m3b02-1df75d939f_pgdata`。PostgreSQL 17.4 全套 215 通过、0 跳过、6 警告（157.94 秒）。真实 Docker 重启策略在两次注入崩溃后分别重新拉起 Worker，本阶段的 API、Worker 和数据库只在隔离内网上运行，均无宿主端口映射。测试结束后撤下部署标记，停止全部本阶段容器并保留新旧卷。M3-A、M3-B.0、M3-B.0.1 的容器和卷未在本阶段启动、迁移或覆盖。原始日志与 SQL 备份留在服务器私有目录。[ECS 脱敏验收摘要](../backend-migration/evidence/M3-B02/ecs-postgresql-summary.json)

### 实际修改文件

| 类型 | 路径 |
|---|---|
| 绑定、授权与 Worker | `backend/app/{dispatch_gate,config,db,queue,worker,ai_admin}.py`，`backend/migrations/versions/0006_dispatch_gate.py` |
| 操作与配置 | `backend/ops/{ai_maintenance,dispatch_epoch}.py`，`backend/compose.yaml`，`backend/ops/m3b0/compose.yaml`，`backend/.dockerignore`，`backend/.gitignore` |
| 回归与恢复演练 | `backend/tests/{test_auth,test_m3b01,test_dispatch_gate}.py`，`backend/ops/m3b02/{compose.yaml,validate.py,drill_data.py,worker_probe.py}` |
| 文档与证据 | `backend/README.md`，`backend/ops/m3b0/README.md`，本报告、探针方案及本机和 ECS PostgreSQL 摘要 |

### 真实调用预检与未决项

- **BLOCKED M3-B.1。** 重新核对官方 USD/CNY 模型价，建议首轮一张合成餐食图片及一条合成食谱请求，USD 每次预留 $0.32、共 $0.64。另需验证供应商实际账户能在 $0.70 内限制费用。本阶段仅完成预检和方案。[小额探针计划](../backend-migration/M3-B1-probe-plan.md)
- **UNVERIFIED 恢复范围。** 未进行物理 PGDATA/PITR 回退、宿主机掉电、跨宿主隔离、生产最小权限角色验证或源库完全丢失后的 RPO 账目恢复。未重新读取旧里程碑卷中的历史账本。
- **UNVERIFIED 真实费用。** 供应商账户余额、币种、账户硬上限、异常请求计费、线上完整输入 Token 上界、实际出账时点和真实视觉／食谱效果均未验证。保留历史阶段尚未实测的 KMS、内容密钥轮换和 Android 到 ECS 的可信 HTTPS。
- DeepSeek Provider 仍默认关闭。未设置真实 Key，未推送 Git，未修改阿里云 DNS 或安全组。


---

<a id="report-m3-b1-preflight-report"></a>
## 轻食记 M3-B.1 真实 DeepSeek 探针执行前预检

2026-11-18（Asia/Taipei）。**离线技术预检通过。第一笔真实探针仍为 BLOCKED，单独批准费用与次数后也不能立即启动。** 供应商账户硬限额、余额与逐笔扣费核对仍待证实，真实传输及其部署也需另行审核。本次向 DeepSeek 发送的推理和账户余额请求均为 **0 次**。

### 技术检查

| 检查 | 结果 |
|---|---|
| Worker 恢复门禁与停止开关 | PASS。复核 `0006` 的宿主 epoch、PostgreSQL 实例身份、审核位和停派发开关。探针验证启动及每次发送边界，先持久化预留，再用既有 `Queue.check_dispatch()` 重查。实测撤下 epoch 或关闭派发后，已写入槽位仍为已消耗，Fake POST 为 0 |
| 预算账本 | PASS。既有 Worker 按原价格版本预留和结算，未知费用继续占用原预留。候选 DeepSeek 价格仍未获派发批准，完整输入上界缺失时 `reserve_candidate()` 返回空。探针使用独立模拟预留和费用日志 |
| 两次串行调用 | PASS。视觉先执行，等待按 completion ID 归属的费用证据并核对 usage、金额、前后余额，再检查下一笔。已验证实际交给 Fake Transport 的字节、固定请求参数和顺序 |
| 首次异常及响应丢失 | PASS。首笔重定向、HTTP 402/500、超时、断线、缺 usage 均停止，Fake POST 最多一次，已保留预留。能核对费用的截断响应照实记录，不发第二笔。模拟实际扣费超预留也照实记账并停止 |
| 余额、费用及窗口异常 | PASS。余额不足、超过 $0.70、非 USD、不可用、账单价格不符、余额扣减不符或两笔之间余额变化均阻断。窗口到期后停止后续余额读取及派发 |
| 崩溃与重复启动 | PASS。独立 Python 进程在持久化槽位后、POST 前退出，以及首笔 Fake POST 后、结算前退出。另一个进程用同一目录重启时均执行 0 次 POST。并发启动、完成后重启、残缺日志也无法重复领取 |
| 真实传输门禁 | PASS。Worker 仍默认 Fake Provider，Settings 只允许 mock 且 `allow_real_ai=False`，现有 `LIVE_NETWORK_APPROVED=False`。探针只接受现有具体 `FakeHTTPTransport` 类，无读取 Key、网络客户端或真实执行入口 |

一次性客户端在预先创建的宿主私有目录中以独占创建方式打开固定文件 `m3b1-probe-v1.jsonl`，同步目录后再开始预检。每笔先追加 `reserved` 并 fsync 文件，随后才可能调用 Fake Transport。持久计数按已写入的 `reserved` 记录计算，最多两笔。异常退出时，已预留且缺少 `settled` 的槽位视为费用未知。日志存在即拒绝重开，即使为空、部分写入或已完成。日志只含版本、请求指纹、时间、允许的用量字段、费用和状态，保存 completion ID 摘要。

覆盖范围是多个进程使用同一持久目录。真实部署前必须验证目录绑定独立持久卷、实例共享该路径、数据库恢复排除该目录，并禁止删除、替换或回滚日志。另换路径或回退宿主卷可破坏持久性，仍需在部署上阻止。故障注入覆盖进程退出及重新启动，整机断电或宿主存储回退未实测。

### 冻结的合成请求

两条均使用 `m3b1-probe-v1`，固定 `deepseek-flash`、`POST /chat/completions`、`stream=false`、关闭 thinking、不启用工具。官方将该别名指向 **DeepSeek-V4.1-Flash-1017**。别名可随服务升级变动，公开请求合约未提供此版本的不可变模型 ID。启动前若官方版本或价格有变化，重新冻结并评审。[模型与 USD 价格](https://api-docs.deepseek.com/quick_start/pricing/) · [Chat Completions](https://api-docs.deepseek.com/api/create-chat-completion/)

| 请求 | Prompt 版本／输出额度 | 字节 | UTF-8 请求体 SHA-256 |
|---|---|---:|---|
| 视觉 | `food-portion-v8`／2048 | 51,315 | `f1f824f57b1ab69b8c8070976ab0927447b5ae632bdd6af38e6264c94703ac0a` |
| 食谱 | `recipe-recommend-v3`／700 | 33,347 | `2bf1a39fb76f0d507293a15e7af6427bc21e91356df6f35e6223b516d4da8f38` |

- 视觉只附一张 512 × 512 自绘 JPEG，内容为米饭、青菜和豆腐，无 EXIF，无外部图片引用，省略 `response_format`。图片 SHA-256 为 `77cba7b71ddc190be16a27ddca5476b33a3e7bc29ac70901914c9a2f0dccf19d`。[合成图片](../../backend/ops/m3b1/synthetic-meal.jpg)
- 食谱问题为「有豆腐和青菜，想做一份简单便当，有哪些轻食方案？」，使用空历史、固定食谱目录和 `json_object`。
- Prompt bundle SHA-256 为 `47b8a1366880c9b4307ee56200ff8ae990d29a192b254a2cdd6e7c38115fe141`。冻结清单 SHA-256 为 `220ef4a80feda0401466e25639c310216c5e28a336862394c05475e1b4ae4530`。[冻结清单](../../backend/ops/m3b1/manifest.json)

### 官方价格和需要批准的费用

2026-11-18 复核公开定价。每百万 Token 按「缓存命中输入／未命中输入／输出」排序。USD 高峰为 **0.006／0.30／1.20**，空闲为 **0.003／0.15／0.60**。CNY 高峰为 **0.04／2／8**，空闲为 **0.02／1／4**。公开条款说明先扣赠送余额，余额不足文档列出 402。公开接口返回余额和币种，未找到能证明单 Key 或账户在途请求硬性扣费上限的公开承诺。[USD 官方定价](https://api-docs.deepseek.com/quick_start/pricing/) · [CNY 官方定价](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) · [余额接口](https://api-docs.deepseek.com/api/get-user-balance/) · [错误码](https://api-docs.deepseek.com/quick_start/error_codes/)

审批单需写明 **USD $0.32 每笔、$0.64 总预留、最多两笔 POST**，仅一次视觉及一次食谱，第一笔对账与安全检查通过后才可进行第二笔。还需明确 **USD $0.70 的供应商承担额上限**、前置余额 $0.64 至 $0.70、次笔前余额至少 $0.32、最多四次只读余额检查、两份请求摘要、运行窗口及负责人。

$0.32 按高峰、全未命中、规划输入 1,048,576 Token 加各自输出额度向上取整，视觉与食谱规划值分别为 $0.3170304 和 $0.3154128。图片上限 1024 Token 及 `max_tokens` 有公开说明，完整输入与上游计费的可信上限仍未证实。预留仅作为应用审批和停止阈值。模拟测试已验证扣费超阈值发生时能记录并停机，无法由此推断供应商不会超扣。[视觉 Token](https://api-docs.deepseek.com/guides/vision/) · [Token 用量](https://api-docs.deepseek.com/quick_start/token_usage/) · [探针方案](../backend-migration/M3-B1-probe-plan.md)

### DeepSeek 控制台人工核对清单

仅需记录脱敏的金额、币种、设置状态和政策依据。无需提交 Key、账户密码、完整账户标识或支付凭据。

- [ ] 专用账户的结算币种为 USD。总余额、赠送余额和充值余额能相互核对，初始可用余额在 $0.64 至 $0.70，账户无其他 Key 或并发工作负载。
- [ ] 核对最低充值额、自动充值、后付费、备用支付、负余额与欠费规则。验证账户级硬限额确能把承担额限制在 $0.70 内，或取得供应商关于余额耗尽、在途请求与超额计费的明确证明。用量告警或 402 不足以代替此验证。
- [ ] 核对用量报表的粒度、可用的逐笔请求标识、价格生效时点、时区、入账延迟、金额精度和舍入。Fake 客户端当前要求账单、usage 和余额变动精确相符。若实际精度不足，需要另审对账逻辑和证据，保留未知费用。
- [ ] 确认超时、断线、错误响应可能如何计费，以及能否由供应商证明该笔费用。查不到时保留预留与未知状态，禁止重试。
- [ ] 审核一次性 Key 的专用范围、受限临时挂载、停止时撤销和销毁，及唯一持久目录、网络出口和停止动作。仅在真实调用另行获批后配置。

### 验证与工作区保护

- 新增 26 个探针测试用例。全套 PostgreSQL 回归 241 通过、0 跳过（16.22 秒），SQLite 回归 234 通过、7 项 PostgreSQL 专属跳过（13.35 秒），各有 6 条既有依赖警告。Ruff 格式和静态检查通过。PostgreSQL 使用新初始化的本机 17.4 实例和私有 Unix socket，回归后已停止。Fake HTTP 测试覆盖真实进程两处退出，子进程禁止 socket 连接与 DNS 查询。
- 复核 Git HEAD 为 `a8794cea6c2dff1a411e77c111db788de0b392a2`。阶段开始已存在的 1,043 个 App、后端和迁移文档文件按字节摘要复核一致。仅新增 `backend/ops/m3b1/{probe.py,manifest.json,synthetic-meal.jpg}`、`backend/tests/test_m3b1_probe.py` 和本报告。未提交或推送。
- 两份既有本地源码快照均通过整体 SHA-256 和成员摘要校验。M2-B2 为 1,043 文件，M3-A 为 1,079 文件。未解压覆盖工作区、更新快照或接入既有数据库卷。历史 unknown 账目未读取、修改或释放。

### BLOCKED 与 UNVERIFIED

- **BLOCKED 第一笔真实探针。** 需上述账户核对、逐笔扣费证据流程、专用持久目录及受审真实传输、书面批准金额与次数。当前客户端只有 Fake 路径，真实开关继续关闭。
- **UNVERIFIED 供应商实况。** 实际账户币种和余额、硬限额、最低充值与透支规则、完整线上 Token 上界、异常响应计费、逐笔归属、计价时点与舍入、真实响应与费用。
- **UNVERIFIED 真实部署。** 一次性探针尚未部署到 ECS，宿主持久卷断电及回退、真实出口和 Key 撤销未执行。上一阶段的 Worker 恢复验收继续适用。本阶段以本机隔离回归验证探针。


---

<a id="report-hk-ecs-migration-report"></a>
## 轻食记香港 ECS 迁移验收报告

2026-11-18（台北时间）

**香港后端、免验证码账号和 Android 真机 Mock 链路验收通过。真实 AI 维持关闭，北京尚未下线。**

### 香港部署与数据

- 香港实例 `i-j6c1wah8foc6k50gmxaw`，公网 IP `47.76.54.27`。Workbench 主机指纹与 OpenSSH 固定记录一致，实例元数据确认 `cn-hongkong-c`。使用独立 SSH 别名 `qingshiji-hk`，已验证管理权限。
- 香港 FastAPI、PostgreSQL 17.4 和 Worker 已运行，沿用同一个持久卷完成 Alembic `0007`。FastAPI 只绑定 `127.0.0.1:8000`，PostgreSQL 无宿主端口映射。香港使用新生成的数据库、认证、内容加密和派发配置，真实 Provider 关闭。
- Mac 迁移前源码快照包含 1,148 个跟踪及未忽略文件，逐文件核对过归档内容，包含未提交修改。SHA-256 为 `6628df91d87290a4162872c23fbefa06db0b3efb4881a138b78846faf7c78dd3`。[本地快照](</Users/initial512/Desktop/AI健康APP/.local-snapshots/hk-migration-20261118-201719.tar.gz>)
- 北京 `qingshiji-ecs` 清查到 12 个已停止的轻食记 PostgreSQL 卷。逐卷做物理备份、校验 SHA-256，并以隔离容器启动副本读取。已检查的业务账号均为保留测试域名，历史任务及 `unknown` 留在北京。历史付费探针的账费证据单独归档。北京的备份目录为 `/var/backups/qingshi-migration-nVaaC6Ri`，测试卷、账本和其内容密钥没有导入香港运行库。
- 香港备份位于 `/var/backups/qingshi-hk-I9sVBPQB`，包括 `0007` 升级前后经校验的逻辑备份。旧排队快照恢复到独立库后，旧 epoch 被拒绝，Provider 调用 0 次。隔离将旧任务费用留为 `unknown`，保留历史账目。源库原任务随后正常执行一次，PostgreSQL 重启后仍可查到。同机备份仍需另有一份受控副本才能作为北京退役依据。

### 账号、HTTPS 与 Android

- 香港公网 API 验证通过。注册使用邮箱和密码，Argon2id 哈希及会话在同一事务创建。新会话立即可用，邮箱验证状态仍是未验证。邮箱重复返回 409，错误密码返回 401。原有已验证和待验证合成账号都能用原密码登录。保留限流、会话轮换与撤销、账号停用与注销。App 隐藏邮箱重置并保留登录后修改密码。后端旧重置端点只认可历史已验证邮箱，香港邮件捕获关闭。
- 香港已签发 Let’s Encrypt 公网 IP 证书，IP SAN 为 `47.76.54.27`。Mac 使用默认信任链验证 `/health/ready` 返回 200。仅由用户添加香港安全组 TCP 443，Caddy 2.11.9 用 TLS-ALPN-01 完成签发。短周期证书到期时间为台北时间 2026-11-25 11:34:47，Caddy 已取得续期时间，首轮实际续期尚未发生。[Let’s Encrypt IP 证书](https://letsencrypt.org/2026/01/15/6day-and-ip-general-availability) · [Caddy 2.11.9](https://github.com/caddyserver/caddy/releases/tag/v2.11.9)
- Android 15 真机安装独立测试包 `com.aihealth.mvp.gatewaytest`。新账号免验证码注册后自动登录，可建档并启用合成营养目标。App 重启后会话恢复，服务器确认 Refresh Token 已轮换。既有测试账号仍可用原密码登录。
- 真机通过相册选择合成照片，经公网 HTTPS 完成 Mock 识别。页面显示水饺、480 kcal 和「照片已保存」；完成记录、关闭并重开 App 后，SQLite 仍读取 1 条餐次和已保存档案。服务器只记录 1 个逻辑任务及 1 次 Worker 执行，结算 140 XTS。退出后登录另一账号，页面显示其自身的 0 条记录，未显示前一账号的餐次或档案。切回新账号后两项数据仍可读取。[香港 Android 测试 APK](</Users/initial512/Desktop/AI健康APP/health-ai-app/artifacts/qingshiji-hk-gateway-test-arm64.apk>)
- 本机 PostgreSQL 目标回归 99 项、Android 应用层 21 项、账号界面 8 项通过。公网 Mock 识别两次提交同一操作标识只产生一次 attempt，返回有效结果和用量，模拟费用记入 XTS。香港登记了独立的未启用 CNY 价目。

### 费用与北京下线

- 本轮真实 DeepSeek 推理 0 次，模型扣费 ¥0。从香港无凭据调用官方只读目录返回 401，TLS 验证通过。历史北京探针由用户核对低于 ¥0.01，按历史 usage 推算 ¥0.00232252；估算和内部预留均无法限制供应商实际扣费。真机本轮验证的是 Mock；历史真实探针曾将米饭误识别为煎蛋。[DeepSeek 人民币价目](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)
- 控制台截图当时显示 ECS 试用总额度 ¥300、已用 ¥6.907，每小时已用 ¥0.560、额度 ¥0.833。两台按量实例并行和公网出流量可能产生账单。以费用中心的当前额度、适用范围和实际账单为准，本轮未核对结算金额。[阿里云公网带宽计费](https://www.alibabacloud.com/help/en/ecs/public-bandwidth)
- 北京保持现状。下线前确认实际用户入口已切换，核对无客户端或运维任务依赖北京地址。另存一份独立可恢复的北京备份，安全保管其恢复密钥与账费证据，并确认保留期和回滚责任人。停止和释放分别等待用户批准。


---

<a id="report-hk-account-and-recipe-library-acceptance"></a>
## 轻食记「我的」与香港食谱库验收

2026-11-18（台北时间）

- **「我的」页面**只保留「我的信息」和底部「退出登录」。健康资料可编辑，邮箱行可打开账号管理。Android 15 真机核对了档案入口、修改密码、退出所有设备及退出确认。测试版已移除个人 API Key 入口，更新后原有 3 条餐食仍可读。
- **香港食谱库**已通过可信 HTTPS 提供 321 道食谱和 321 张原封面。保留原 ID、用料、做法及营养内容。真机验证了列表、菜名搜索、类别筛选和详情。AI 推荐复用香港账号和任务队列，真机收到一次 Mock 回复，账本记录一次尝试。真实模型调用为 0，费用 ¥0。
- **离线缓存**通过真机断网重启验证，可浏览已保存的列表、做法与已缓存封面。首次打开未缓存的详情时，会提示联网重试。测试后已恢复手机原网络设置。
- **APK 体积**以同包名的 ARM64 独立测试版比较，从 60,796,694 字节降至 35,728,412 字节，减少 **41.2%**。已按内容哈希核对，包内食谱封面从 321 张降至 0 张，原内置目录也已从测试包移除。正式 App 未覆盖。


---

<a id="report-hk-api-key-cleanup-acceptance"></a>
## 香港服务：清理个人 DeepSeek Key 依赖验收（2026-11-18，台北时间）

证据等级标签：【本地代码检查】【Mock 联调】【Android 真机 HTTPS】【真实 DeepSeek】。本轮真实 DeepSeek 请求 **0 次**；ECS 保持 `PROVIDER=mock`、`ALLOW_REAL_AI=false`，未改动任何服务端配置。

### 结论
在独立测试包 `com.aihealth.mvp.gatewaytest`（托管模式）中，AI 识别和 AI 食谱推荐只要求登录和联网，不读取、不要求个人 Key，也不再出现 Key 引导；所有 AI 请求都走香港 ECS（`https://47.76.54.27`）。正式包 `com.aihealth.mvp` 没有改动，仍是 BYOK（用户自带 Key）构建，是否切到香港属于发布决定，见“阻塞项”。

### 七个问题
1. **旧 Key 依赖是否清理**：托管模式下已清理【本地代码检查+Android 真机 HTTPS】。启动时不再读个人 Key（`startupQueries`）；识别、相册、多照片、补充照片、重新识别统一由 `jobRunner` 走 `visionGateway`；直连 DeepSeek 的传输层对 gatewaytest 包是拦截的（测试中直连调用 0 次）。BYOK 代码（AiKeyScreen、apiKeyStore、api.deepseek.com 配置）仍随包保留，只供正式 BYOK 构建使用；托管模式下没有入口（`aiKey` 路由渲染的是欢迎页）。旧版本存在 SecureStore 里的个人 Key 在托管模式下不读取，也没有删除。
2. **是否有按钮因没有本地 Key 而不可点**：没有。托管模式下“开始识别”、重新识别、食谱 AI 发送只看登录状态；未登录时按钮显示为“登录轻食记”【Android 真机 HTTPS，截图 03–06】。
3. **AI 入口是否统一经香港 ECS**：是。识别走 `POST /v1/ai/recognitions`，食谱走 `/v1/ai/recipe-recommendations`，都带 operation_id 和 Idempotency-Key；结果丢失时只查 `GET /v1/ai/operations/{id}`。真机上做了一次相册识别、一次食谱推荐，服务端各新增 1 条 mock 记录（23:36:14 recognition、23:37:56 recipe）；离线发送没有产生服务端记录【Android 真机 HTTPS + Mock 联调】。
4. **登录、刷新、网络、额度怎么处理**：
   - 未登录或会话失效：提示“登录后可使用 AI 识别 / AI 食谱推荐”，照片标为“已保存 · 等待登录”，不会发送【真机】。token 刷新沿用原有机制。
   - 没有网络：提示“当前没有网络，请求没有发出，也没有产生费用”，食谱回退到离线缓存【真机，截图 10】。
   - 401/403 → 重新登录；429 budget_exhausted → “额度不足，本次未提交”；429 其他 → “提交太频繁”；明确的 503 code（dispatch_disabled、price/budget_unconfigured、real_vision_* 等）→ “服务暂不可用，请稍后重试”；400/409/413/422 → “服务器未接受”。这些都判定为“未提交”，记成 failed_final，不会自动重发，手动重试时沿用同一个 operation【本地代码检查，Node 测试】。
   - 超时、502、没有 code 等无法确定的情况：只按 operation 查询，不会第二次 POST【本地代码检查，Node 测试】。
   - 额度不足和 503 没有在真机上复现，因为复现需要改服务端状态。
5. **识别和食谱推荐的原有行为是否保留**：保留。相册识别的结果为“水饺 约 480 kcal”（Mock），营养数据在本地计算并写入 SQLite，重启 App 后记录仍在；食谱 AI 正常返回 Mock 回复，搜索和浏览不受影响；加载页、无 Diff 弹窗、名称/份量修正的代码没有改动【真机 + 本地测试】。
6. **还没接通真实 Provider 的功能**：识别和食谱推荐目前都由服务端 Mock 返回，没有连续可用的真实 AI。服务端的真实模式只能单用户、单类型、单次使用，需要 ≤1h 的审批文件，每次预留 ¥2.20，并且拒绝 `environment=production`。另外，CNY 预算（global 和用户各 ¥2.20）已被一次结果未知的请求全额预留，在对账前任何真实请求都会返回 429 budget_exhausted【只读查询】。
7. **是否影响账号、SQLite、照片、食谱数据**：没有影响。旧测试账号的数据保留（3 餐，1205 kcal）；新注册账号选择“建立全新空数据集”，看到的是 0 条记录（账号隔离有效）；退出登录时提示本机记录会保留。没有清除 App 数据，也没有卸载；正式包仍是 0.3.22，lastUpdateTime 2026-11-12 22:23:31 没变【真机】。

### 修改文件（health-ai-app/，均未提交）
`App.tsx`、`src/app/overlays/CameraOverlay.tsx`、`src/application/{accounts/api.ts,accounts/visionGateway.ts,deps.ts,jobRunner.ts,recipeAssistant.ts,startupQueries.ts,submitPhoto.ts}`、`src/features/meals/{MealCameraScreen.tsx,MealResultScreen.tsx,presentation.ts}`、`src/features/recipes/{RecipeAssistantDock.tsx,RecipeDetailScreen.tsx,RecipeStack.tsx,RecipesScreen.tsx,assistantCopy.ts,useRecipeResource.ts}`、`src/infrastructure/persistence/mealRepository.ts`；新增 `__tests__/managed-ai-access.test.ts`（9 个测试）。其中 `features/recipes/*` 和 `deps.ts` 改为通过 application 层导入类型，修复了基线就存在的 architecture audit 失败。

### 测试
- `npm run verify`：退出码 0。typecheck、eslint、架构审计通过；Node 815 个（813 pass、0 fail、2 skip）；Jest 36 suites / 366 tests 全部通过；scan:secrets 扫描 462 个文件，未发现疑似 Key；生产 bundle 审计通过。
- 后端（代码未改）：pytest 242 passed、8 skipped（只能在 PG 上跑的用例）；`ruff check` 通过；`ruff format --check` 报 1 个已有问题（`migrations/versions/0007_password_registration.py`，来自 d1990f0，未改动）。
- 真机：APK 包名 gatewaytest，版本 0.3.28 (44)，SHA-256 `59e90913…a87a9e`，用 `adb install -r` 安装。截图在 `evidence/hk-api-key-cleanup/01–11`，照片区域已打码。

### 剩余阻塞项
1. 正式包仍是 BYOK，切到香港托管需要发布决定和正式构建。
2. 服务端没有连续可用的真实 AI：审批机制只允许单次，production 环境被拒，CNY 预算已全额预留，需要先对账，并且需要人工配置每个用户的 CNY 预算。
3. HK 使用的 Let's Encrypt IP 证书 2026-11-25 11:34:47（台北）到期，自动续期还没验证。
4. 北京旧服务还没退役。
5. “清除数据只保留 DeepSeek Key”规则只适用于 BYOK 构建；托管模式下没有清除数据入口，账号凭据不受影响。


---

<a id="report-hk-recipe-date-mealtype-acceptance"></a>
## 轻食记：AI 食谱推荐真实验证准备、首页凌晨日期、餐次误触（2026-11-19，台北时间）

证据等级：【本地代码检查】【Mock 联调】【Android 真机 HTTPS】【真实 DeepSeek】。本轮真实 DeepSeek 模型请求 **0 次，¥0**。香港生产仍为 `provider=deepseek`、派发 `administrator_stop`，本轮未恢复派发、未改策略文件、未加任何额度或发送次数；历史账本 88 条、unknown 1 笔未动。

### 结论
| 项 | 结论 |
|---|---|
| 首页 11-19 凌晨显示 11-18 | **不是计算错误**，是 PRD v3.4 §349「初始统计日边界：本地 04:00」的既定规则（`computeStatisticsDate`，SCREEN_SPEC 同）。问题在于页面没说明，看起来像错。已在首页加一句提示，规则不变 |
| 餐次误触「晚餐」 | 已修复：餐次只在页面静止时的原地点按才改变；滚动中、惯性刚停 300 ms 内、按住期间页面滚过、手指滑开超过 10 dp 都不改 |
| 食谱 Mock 链路 | ECS 隔离库端到端通过；真机在派发暂停态得到「服务暂时不可用」且服务端零新增 |
| 真实食谱推荐 | 11-19 20:54 经所有者批准执行 1 次：**成功**，¥0.00217，派发已停（见末节「第 2 次真实调用结果」） |

### 任务 2：首页日期
- **原因**：首页「今天」= 统计日 `computeStatisticsDate(now, 设备偏移, 04:00)`。02:19（台北，设备时区 Asia/Shanghai，UTC+8）减 4 小时仍是 11-18，因此首页、周条和保存的 `statistics_date` 都是 11-18。时区处理正确（显式偏移 +480，非 UTC 日期）；跨过 04:00 的刷新已存在（30 秒心跳 + 回前台刷新）。
- **餐次日期保存**：11-19 凌晨的 00:22、02:19、02:48 三餐在真机都归入 11-18 统计日，与 23:36 那餐同列；`captured_at_utc` 保存真实时刻、`local_tz_offset_min=480`。符合规则，未改。补记规则（最早为档案创建日、至少回看 7 天、不能选未来）未改。
- **修复**：本地 00:00–03:59 且首页正在看「今天」时，标题下显示「凌晨 4 点前的记录仍算在这一天」；白天或浏览历史日期时不显示。心跳同时跟踪自然日，0 点和 4 点都会自动切换提示。没有改日界规则、统计、保存或历史归属。
- **真机**：03:18 首页显示「今天 11月18日 周三」+ 提示（`evidence/hk-recipe-date-mealtype/01`）。04:00 之后的切换没有在真机上等，靠自动化测试覆盖（下同）。

### 任务 3：餐次选择
- **原因**：`MealTypeChips` 用的是 `onPress`（没有用 `onPressIn`），但 Android 上手指在选项范围内小幅拖动、或在惯性滚动中按下让页面停住时，`Pressable` 仍会触发点按。识别结果页的餐次行紧挨在「完成记录」上方，滚动时手指很容易落在上面。
- **修复**：新增 `scrollTapGuard.ts`。结果页外层 `ScrollView` 记录拖动和惯性的开始/结束；餐次按钮记录按下坐标和时间，只有「按下时页面不在滚动、离上次滚动结束超过 300 ms、抬起时手指和按钮相对位置移动都不超过 10 dp」才算选择。没有按下坐标的点按（无障碍、程序化）照常生效。样式、选项、默认餐次和保存逻辑都不变。修改餐次弹窗用的是同一组件，也有移动判断。
- **真机**（`gatewaytest`，02:19 那餐详情 →「修改餐次」弹窗，没有保存）：从「晚餐」上滑 200 px → 仍是「加餐」；在「晚餐」按钮内横向拖动 72 px（旧代码会选中）→ 仍是「加餐」；原地点按「晚餐」→ 选中。随后点回「加餐」并关闭弹窗，没有保存，记录未变。识别结果页的滚动守卫需要新的识别结果才能出现，生产派发暂停，所以只有 Jest 覆盖。

### 任务 1：AI 食谱推荐
**代码核对【本地代码检查】**：客户端经 `visionGateway.ts` 调用 `POST /v1/ai/recipe-recommendations`（consent `recipe-send-v2`、带 catalog_version）。服务端会依次检查策略文件 kinds 是否含 `recipe`、`recipe` 发送次数、全站和用户日 CNY 额度、每次预留 ¥2.20；Provider 固定 `max_tokens=700`、`response_format=json_object`、thinking 关闭。客户端把 `real_ai_kind_disabled`、`real_vision_slot_unavailable` 归为“服务暂不可用”，`budget_exhausted` 归为额度不足，不确定状态只查原任务、不重发。

**ECS 隔离联调【Mock 联调】**：用全新 PostgreSQL 17.4 和 `--internal` 网络（无外网），`api.deepseek.com` 指向 127.0.0.1，镜像为生产同版本代码（与本地 HEAD 的 app/migrations/prompts 校验和一致）；Key 是合成假值。
- pytest（隔离 PG）：**280 passed**。
- Mock：创建 202 → worker → `succeeded`，attempt 1；同一 operation_id 重放返回同一任务、不再发送；他人读取 404；未登录 401。
- 真实模式（离线）：kinds 仅 recognition → 503 `real_ai_kind_disabled`；kinds 为 recipe 但没有发送次数 → 503 `real_vision_slot_unavailable`；给 1 次后 202，预留 ¥2.20；第 2 次 → 503；worker 连接被拒 → `delivery_uncertain`，attempt 1，发送计数 1/1，重放不重发，worker 再跑也不发。
- 注意：连接被拒也会被保守记为“不确定”，¥2.20 预留不会自动释放。
- 脚本：`evidence/hk-recipe-date-mealtype/recipe_e2e.py`。隔离库容器已停，数据卷保留（`qingshi-recipecheck-202611190308`）。

**真机【Android 真机 HTTPS】**：派发暂停态下在测试包食谱页发送 1 次 AI 推荐 → 显示「食谱推荐服务暂时不可用，请稍后重试。」（`evidence/.../02`）。服务端 `ai_requests`（recipe 4 / recognition 11）、`ai_attempts` 15、`cost_ledger` 88 前后不变。生产 Mock 端到端没有做，因为需要恢复派发。

### 测试
- `npm run verify` 退出码 0：Node **818（816 通过 / 0 失败 / 2 跳过）**，Jest **37 个套件 369 项全部通过**，密钥扫描 465 个文件，生产 bundle 审计通过。新增 `day-cutoff-and-tap-guard.test.ts`（3 项）和 `meal-type-scroll-guard.test.tsx`（3 项）。
- 后端没有改：本地 pytest 268 passed / 12 skipped，`ruff check` 通过；ECS 隔离 PG 280 passed。
- 测试包：`com.aihealth.mvp.gatewaytest` 0.3.28 (44)，APK SHA-256 `d2c9c176…a859`，用 `adb install -r` 覆盖安装，数据保留（11-18 仍 4 餐、1163 kcal）。正式包 `com.aihealth.mvp` 0.3.22，lastUpdateTime 2026-11-12 22:23:31，没有改动。

### 其他发现
- 真机 11-18 统计日有一条 02:48 的「识别未完成 · 照片已保留」（不是本轮创建，当时派发已暂停）。只要识别次数 1/1 用尽、策略不含 recognition，它就不会产生费用；以后持续开放识别时，它可能被正常发送一次。
- Key 现状没有变化：服务器仍用指纹 `cf099823`（03:19 用免费的 `GET /user/balance` 查过，HTTP 200）。旧 Key `721cac4d` 本轮没有复测：它不在服务器上，我也没有去会话记录里找明文。

### 本轮修改的文件
`health-ai-app/src/features/meals/{MealTypeChips.tsx,MealResultScreen.tsx,scrollTapGuard.ts(新)}`、`health-ai-app/src/features/dashboard/MoonlightHome.tsx`、`health-ai-app/src/app/{screens/AppRouter.tsx,useAppLifecycle.ts}`、`health-ai-app/__tests__/{day-cutoff-and-tap-guard.test.ts,meal-type-scroll-guard.test.tsx}`（新），以及本报告和 `evidence/hk-recipe-date-mealtype/`。

### 第 2 次真实调用：AI 食谱推荐（待授权，未执行）
- **次数**：1 次。测试包、测试账号 `48d7e8eb-…e782`，食谱页 AI 推荐发送 1 个问题；数据库只给 recipe 1 个发送名额，第 2 次在建任务前就返回 503。识别不开放。
- **预留**：每次 ¥2.20。全站 2026-11 余量 ¥4.3955（¥4.40 − ¥0.00445528）；测试账号 2026-11-19 日余量同为 ¥4.3955，台北 11-19 当天内不需要新额度；跨到 11-20 需要另外给当日 ¥2.20。
- **预计费用**：按价目 `dsflash-doc-20261118-cny-nano-peak-v1`（未命中 ¥2/百万、命中 ¥0.04/百万、输出 ¥8/百万），输入约 11,236（离线 tokenizer 数出的食谱系统 Prompt）+ 约 100 Token，输出 ≤700：缓存全未命中约 **¥0.023 + ≤¥0.0056 ≈ ¥0.03**；命中缓存时约 ¥0.006。按 M3-B.0.1 的候选文本上界（≤87,223 Token，不是绝对上界）约 ¥0.18。
- **最坏情况**：¥2.20 预留。如果结果不确定，这 ¥2.20 会一直占着，等对账再处理。
- **供应商余额**：¥4.68（2026-11-19 03:19，台北时间，免费接口），没有自动充值。
- **Key**：仍是 `cf099823`；它和 `721cac4d` 都还没撤销，所有者已知悉。
- **切换步骤**（ECS root，沿用 `backend/ops/hk/real-probe-runbook.md` 的变量）：
  1. `$CR exec -T api $M real-ai-status` 核对：dispatch stopped、recognition 1/1、unknown=1、legacy 两账户不变。
  2. `$C exec -T api $M stop-dispatch`（幂等）。
  3. 重写 `policy.json`：`kinds:["recipe"]`、`review_ref=owner:20261119-call2-recipe`、有效期 24 小时、uid 10001、0600（文件即时生效，不需要重建）。
  4. `grant-sends --confirm-reviewed --kind recipe --sends 1 --user-id 48d7e8eb-… --reviewer Garwth --reason probe --review-ref $REF`。
  5. 只有台北日期已经不是 2026-11-19 时才做：`grant-budget --scope user --period $DAY --amount-nanos 2200000000 --user-id 48d7e8eb-… --reason user_topup`。
  6. 再查 `real-ai-status`：send_limits 中 recipe 1/0。
  7. `resume-reviewed --confirm-reviewed` → 手机发送 1 次 → 核对 succeeded、attempt=1、预留按 usage 结算、计数 1/1、余额 → **立即 `stop-dispatch`**。不重试，不切回 Mock，账本保留。

### 第 2 次真实调用结果：AI 食谱推荐（2026-11-19 20:54，台北时间，所有者批准后执行）

证据等级：【Android 真机 HTTPS】【真实 DeepSeek】。**真实模型请求 1 次，¥0.00217032**；没有重发，没有切回 Mock。

- **Key**：所有者已在服务器上自行更换 DeepSeek Key（`private-state/deepseek-key/api.key`，属主 10001、0600，Worker 已重启）。新 Key 的指纹与旧的 `721cac4d`、`cf099823` 都不同，报告里不写新指纹。全程没有读取或输出 Key、Token、AUTH_PEPPER 或密码。
- **调用前复核（20:47–20:53）**：
  - 派发 `administrator_stop`。
  - 全站 2026-11 余量 ¥4.3955，测试账号 2026-11-19 日余量 ¥4.3955，两项都 ≥ ¥2.20，没有追加任何人民币额度。
  - 发送名额：recipe 原来没有，recognition 1/1 已用。
  - 账本 88 行，unknown 1 笔，legacy 两个账户（各预留 ¥2.20）。
  - 供应商余额 ¥4.68（免费 `GET /user/balance`，HTTP 200）。
- **开启**：
  - `policy.json` 只开 `kinds:["recipe"]`，`review_ref=owner:20261119-call2-recipe`，有效期到 11-20 20:53:55，属主 10001、0600。
  - `grant-sends --kind recipe --sends 1`，只给测试账号 `48d7e8eb-…e782`，grant `35602d82…`，有审计。
  - 20:54:08 执行 `resume-reviewed`，`/health/ready` 显示 provider=deepseek。
- **发送**：在测试包 `com.aihealth.mvp.gatewaytest` 的食谱页 AI 输入框里输入「推荐一份低脂晚餐」，只点了一次发送（20:54:14）。
  - 请求 `1c44e7a1…`：`recipe-recommend-v3`，`succeeded`，`delivery=sent`，attempt 1，耗时约 2 秒（20:54:15→20:54:17）。
- **停止**：20:54:54 执行 `stop-dispatch`，`dispatch_enabled=false`（`administrator_stop`）。
- **推荐内容**：
  - 开头说明：「食谱里没标热量和脂肪，只能从原料上看哪些清爽些」。模型没有编造热量，这一点符合预期。
  - 推荐 3 道，都来自本地食谱库：**凉拌鸡丝**、**蚝油生菜**、**清蒸鲈鱼**，每道都附一句理由。
- **客户端显示**：对话卡片显示正常，有用户问题气泡、说明文字和 3 张带图的食谱卡片，可以点开。
  - 截图：`evidence/hk-recipe-date-mealtype/03-real-recipe-result.jpg`。截图里只有食谱页，没有个人照片。
  - 服务端保存的结果是加密存储，校验状态 `json_valid_client_validation_required`。
- **发送次数**：recipe 1/1，`ai_send_consumptions` 只有 1 行；recognition 仍是 1/1，没有增加；没有第 2 次发送。
- **Token 与费用**（价目 `dsflash-doc-20261118-cny-nano-peak-v1`）：

  | 项目 | Token | 费用 |
  |---|---|---|
  | 输入，缓存命中 | 11,008 | ¥0.00044 |
  | 输入，未命中 | 261 | ¥0.00052 |
  | 输出 | 151 | ¥0.00121 |
  | **合计** | 11,420 | **¥0.00217032** |

  费用接近此前预估的缓存命中情况（约 ¥0.006 以内）。
- **账本**：`cost_ledger` 88 → 94，新增 6 行（global 和 user 各一组 reserve ¥2.20 / release ¥2.19782968 / settle ¥0.00217032）。
  - 预留状态 `settled`，actual 为 2170320 nanos，¥2.20 中未用的部分已全部退回。
  - 全站已用 ¥0.00445528 → ¥0.0066256，预留 0。测试账号当日数字相同。
  - unknown 仍为 1 笔，legacy 两个账户没变，没有改动或清零任何历史行。
- **供应商余额**：调用前后都是 ¥4.68（20:48 / 20:56）。本次费用低于余额显示精度。
- **最终状态**：派发停止。`ai_requests` 16 条（recipe 5 / recognition 11），attempts 16 条。
  - API 和 db healthy，Worker 运行中，日志里没有错误。
  - 策略文件在 11-20 20:53 自动失效。recipe 和 recognition 名额都已用完，即使误开派发也不会再发送。
  - 正式包 `com.aihealth.mvp` 没有动，测试包没有重装。


---

<a id="report-hk-android-deepseek-acceptance"></a>
## 轻食记香港真机识别验收

2026-11-18（台北时间）

**通过。** Android 15 独立联调包先完成 Mock 全流程，再用同一张合成图，经香港 HTTPS、FastAPI 和 PostgreSQL 队列完成一次真实 DeepSeek 识别。真机显示原有加载页和结果页，未弹出 Diff 确认。将煎豆腐改为半份后，估算从 170 降为 140 kcal。完成记录并重启 App，仍能从 SQLite 打开该餐并读到 140 kcal。

- **调用与费用。** `deepseek-flash` 成功返回。香港共记录 1 个逻辑任务、1 次发送、0 次重试，响应 ID 尾码 `27f18de8`。用量为 2,595 个输入和 505 个输出 token，输入含 2,176 个缓存命中。用户确认实际扣款 **低于 ¥0.01**，按官方人民币闲时价估算为 **¥0.00248252**。余额前后均显示 ¥4.68。精确扣款金额待核实，单用户和全站的 ¥2.20 预留仍在 CNY 账本中，费用状态为 `unknown`。[DeepSeek 官方价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)
- **保护验证。** PostgreSQL 后端测试 248 项通过，覆盖账号隔离、幂等、响应丢失和恢复门禁。一次性授权已撤下，已用标记持久保留，香港已恢复默认 Mock。正式 App 和原有数据未改动，流程只使用香港 ECS。
- **待解决。** 模型识别出煎蛋、清炒西兰花和煎豆腐，其中合成图中的米饭仍被误判为煎蛋。份量调整已验证，食物名称保留模型原始结果。


---

<a id="report-hk-real-ai-enablement-acceptance"></a>
## 轻食记：香港服务端持续真实 AI 集成验收（2026-11-19，台北时间）

证据等级：【本地代码检查】【Mock 联调】【Android 真机 HTTPS】【真实 DeepSeek】。本轮真实 DeepSeek 请求 **0 次，¥0**。香港生产栈已部署新代码，但仍是 `PROVIDER=mock`、`ALLOW_REAL_AI=false`；真实 Key 文件未读取、未改动。

### 结论
代码层面已从“单次授权”改为“持续运行”：真实 AI 由一份经审核的服务器策略文件开启，开启后任何已登录用户在额度内可直接使用拍照识别和 AI 食谱推荐，无需逐次审批，也无需用户填写 Key。是否真正对普通用户打开，取决于下文的小额真实探针和你对配置切换的批准。

### 开工前冲突检查
- 营养估算（另一 Agent）的改动已由你在 `977c666 后端第二阶段`（2026-11-18 23:54）提交：`manualNutrition.ts`、`ManualFoodSheet.tsx`、`portionValidation.ts`、`foodRecognition.ts`、`nutritionReferences.ts`、`migrations.ts` 等，最后修改时间是 22:40–22:48，对应报告 `HK-meal-quality-and-cny-review.md` 写明已完成。开工时工作区干净，也没有发现其他 Agent 进程在运行。
- 本轮没有碰这些文件。补丁用 `git apply --check` 应用，确认没有覆盖任何未提交内容；stash 未动。

### 改了什么
1. **一次性审批 → 审核策略文件**（`app/real_vision_gate.py`）：`REAL_AI_POLICY_FILE` 为 owner-only JSON，绑定部署 epoch，列出开放的功能（recognition/recipe），写明审核人和审核编号，有效期最长 31 天。文件缺失、过期、权限不对或 epoch 不符时，返回 503 `real_ai_disabled`，不会发出请求。取消“每个 epoch 只能发一次”和“完成后自动停机”这两条限制。
2. **CNY 周期预算 + 审核额度**（`app/budget_policy.py`，新表 `ai_budget_grants`，迁移 `0008`，PostgreSQL 触发器保证只增不改）：
   - 全站：`cny:global:<YYYY-MM>`，只能由审核过的 `global` 额度创建或提高；
   - 每用户：`cny:user:<id>:<YYYY-MM-DD>`，首次使用时按最新的 `user_daily_default` 自动建账，可再加单用户 `user` 额度；
   - 每次额度审核都会记录审核人、原因、审核编号和幂等 operation_id；只能调高，不改动已有的预留和支出。
3. **历史 unknown 原样保留**：旧的 `cny:global`、`cny:user:6c5f…` 两个账户（各预留 ¥2.20）和 1 条 unknown 预留、64 条账本记录都没有动。新额度记在新的周期账户上，旧记录以后仍可用供应商账单对账。
4. **结算方式**：真实请求成功后，按 usage 和官方高峰价（不低于闲时价）结算，多出的预留随即释放；usage 无法核验时记为 unknown 并继续占用预留。每次请求预留 ¥2.20。
5. **异常停机**：DeepSeek 返回 401/402 时停机（沿用原逻辑）；usage 超出预留时停机（沿用原逻辑）；新增熔断，1 小时内出现 3 笔 unknown 时自动停机（`unknown_threshold`，阈值可配置）。停机后新任务返回 503，需要管理员执行 `resume-reviewed` 才会恢复。
6. **不自动重发**：超时、断连或响应丢失的请求都定为 `delivery_uncertain`，只发 1 次 POST，重放只返回原任务。已结束的不确定任务不再占用并发槽位（以前 2 笔 unknown 就会让全站静默卡住），风险改由预算和熔断控制。刚回收租约的任务仍保留槽位 1 个租约周期。
7. **运维命令**（`ops/ai_maintenance.py`）：`seed-cny-real`、`grant-budget`、`real-ai-status`（只输出聚合数，不含用户 ID）。真实模式的 compose 覆盖文件已改为挂载只读的 `policy.json`。
8. **客户端**：`visionGateway.ts` 把 `real_ai_disabled`、`real_ai_kind_disabled` 归为“服务暂不可用”（未提交、不扣费、不自动重发）。识别页、营养估算、无 Diff 弹窗、食谱库和 SQLite 逻辑都没有改。

### 测试（实际数字）
- 【本地代码检查】后端 pytest **254 passed、8 skipped**（PostgreSQL 专项）；新增 `test_real_ai_continuous.py` 11 项、`test_cny_vision.py` 改写 3 项并新增 1 项；`ruff check` 通过；`ruff format --check` 只报 1 处已有问题（`0007`，不是本轮引入，未改）。
- 【本地代码检查】`npm run verify` 退出码 0：Node 815（813 通过 / 0 失败 / 2 跳过），Jest 36 个套件 366 项全部通过，密钥扫描 462 个文件，生产 bundle 审计通过。
- 【ECS 隔离 PostgreSQL 17.4】全新容器、`--internal` 网络（无外网）：**262 passed、0 skipped**。
- 【迁移演练】把香港生产库导出、恢复到隔离库后升级到 `0008`，再执行 `seed-cny-real` 和两笔演练额度：旧 CNY 账户的数值、64 条账本和 unknown 预留都不变；对 `ai_budget_grants` 执行 UPDATE 和对 `cost_ledger` 执行 DELETE 都被触发器拒绝。
- 【生产部署（Mock）】升级前备份放在 `/var/backups/qingshi-hk-realai-202611190010/`（`pre-0008.dump`，SHA-256 `fbbccce3…`，另有旧代码包）。生产库已升级到 `0008`，`/health/ready` 返回 `provider: mock`，worker 日志没有错误。
- 【Android 真机 HTTPS + Mock 联调】测试包 `com.aihealth.mvp.gatewaytest` 0.3.28 (44)，APK SHA-256 `9273a6a9…d2a9`，用 `adb install -r` 覆盖安装。相册识别合成餐图得到“水饺 约 480 kcal”，没有出现 Diff 弹窗；AI 食谱推荐拿到 Mock 回复；强制停止再重开 App 后，记录仍在 SQLite 中（截图见 `evidence/hk-real-ai-enablement/01–03`）。服务端新增 1 条 recognition 和 1 条 recipe，各 1 次 attempt，均已按 synthetic 结算。正式包 `com.aihealth.mvp` 仍是 0.3.22，lastUpdateTime 2026-11-12 22:23:31，没有变化。
- 【真实 DeepSeek】0 次。

### 普通用户能否登录后直接用真实 AI
按下文切换配置后，测试包能用：登录、联网，并且当日额度和全站月额度都够时，识别和食谱推荐会直接走真实模型。仍有以下阻断：
1. 你还没批准小额真实探针和配置切换（见下）。
2. 正式包 `com.aihealth.mvp` 仍是 BYOK，需要由你决定发布，并重新出正式包。
3. 香港 IP 证书在 2026-11-25 11:34（台北时间）到期，自动续期还没验证。
4. 香港栈的 `ENVIRONMENT` 标签仍是 `test`（`production` 被 M1 校验拒绝），这是命名问题，不影响功能；全站月额度需要每月审核，策略文件至少每 31 天续一次。
5. 历史 ¥2.20 unknown 仍需凭供应商逐笔账单对账，它不再阻塞新额度。北京旧服务还没下线。

### 真实探针计划（需你授权，本轮未执行）
- **次数**：共 5 次，识别 3 次（合成餐图 2 次、带文字补充 1 次），食谱推荐 2 次，只用测试包和测试账号，按顺序发送。
- **费用**：每次预留 ¥2.20；全站额度一次性审核 **¥11.00（=5×2.20）**，即使 5 次全部 unknown 也发不出第 6 次；用户日额度 ¥3.00。按上次实测（约 ¥0.0025/次）估算，实际扣费约 ¥0.02，供应商账户余额（约 ¥4.68）是最终上限。
- **需要切换的配置**：
  1. `stop-dispatch`；
  2. 写入 `private-state/deepseek-state/policy.json`（uid 10001，0600，kinds 两项，有效期 ≤ 31 天）；
  3. 用 `compose.yaml + ops/hk/compose.yaml + ops/hk/compose.deepseek.yaml` 重建 api 和 worker；
  4. 执行 `seed-cny-real --confirm-reviewed`；
  5. 执行 `grant-budget`：global 2026-11 ¥11（理由 `new_allocation_after_unknown`），`user_daily_default` ¥3；
  6. `resume-reviewed --confirm-reviewed`。
- **回滚**：`stop-dispatch` → 不带 deepseek 覆盖文件重建 → `select-mock --confirm-reviewed` → `resume-reviewed` → 删除或让 `policy.json` 过期。账本和额度记录全部保留。

### 本轮修改的文件
`backend/app/{ai_admin.py,budget_policy.py(新),config.py,db.py,queue.py,real_vision_gate.py}`、`backend/migrations/versions/0008_real_ai_budget_grants.py`（新）、`backend/ops/{ai_maintenance.py,hk/compose.deepseek.yaml}`、`backend/tests/{test_cny_vision.py,test_provider_safety.py,test_real_ai_continuous.py(新)}`、`health-ai-app/src/application/accounts/visionGateway.ts`、`health-ai-app/__tests__/managed-ai-access.test.ts`，以及本报告和 `evidence/hk-real-ai-enablement/`。

### 第 1 次真实探针：Android 相册餐食识别（2026-11-19，台北时间）
证据等级：【Android 真机 HTTPS】+【真实 DeepSeek】。所有者明确批准且仅批准 1 次识别（预留 ¥2.20，使用当前服务器 Key 指纹 `cf099823`，所有者知悉该 Key 曾暴露仍同意使用）。食谱推荐本轮未开放。

- **账号**：测试包 `com.aihealth.mvp.gatewaytest` 0.3.28 (44)，「我的」页邮箱与服务器 `users` 记录一致 → user_id `48d7e8eb-…e782`。正式包 `com.aihealth.mvp` 0.3.22、lastUpdateTime 2026-11-12 22:23:31，未改动。
- **切换（按 `backend/ops/hk/real-probe-runbook.md`）**：02:15 `stop-dispatch` → 写 `policy.json`（kinds 仅 `recognition`，reviewed_by `Garwth`，review_ref `owner:20261119-call1-user-approved-first-real-probe`，0600 / uid 10001，2026-11-20 02:15:49 失效）→ 带 `compose.deepseek.yaml` 重建 api/worker → `seed-cny-real` → 全站 2026-11 ¥4.40、测试账号 2026-11-19 ¥4.40、识别发送次数 1（均 reviewer Garwth）→ `real-ai-status` 核对 global 4.4e9/0/0、send_limits recognition 1/0、legacy 两账户与 unknown=1 不变 → 02:19:38 `resume-reviewed`。
- **调用**：02:19:52 在相册选择合成餐图（`Qingshiji-HK-Synthetic.jpg`）点按 1 次。请求 `9aada8e4-…440b`，recognition，prompt `food-portion-v8`，attempt 共 **1** 次（02:19:53 → 02:19:58），状态 `succeeded / sent`，无错误码，未重试。
- **暂停**：02:20:15 确认 succeeded，02:20:24 `stop-dispatch`，状态 `dispatch_enabled=false, reason=administrator_stop`。按要求**未恢复 Mock**：`/health/ready` 仍为 `provider: deepseek`，策略文件保留至自然过期，识别发送次数已用尽（1/1），食谱未列入策略。
- **识别结果（真机）**：「白粥、清炒绿叶菜、煎豆腐块」，约 **203 kcal**（白粥约 280 g 112 kcal；清炒绿叶菜约 60 g 36 kcal；煎豆腐块约 45 g 55 kcal），蛋白质 8.5 g / 脂肪 6.5 g / 碳水 28.5 g。原加载页 →「识别结果」页，未出现 Diff 弹窗；餐次保持默认「加餐」后「完成记录」；强制停止并重开 App，首页饮食记录仍显示该餐 203 kcal（SQLite 持久化）。上次真实识别把米饭误判为煎蛋，这次识别为白粥。
- **用量与费用**：prompt 2595 tokens（缓存命中 2432、未命中 163），completion 504，总计 3099。按价目 `dsflash-doc-20261118-cny-nano-peak-v1` 结算 **¥0.00445528**（4,455,280 nano-CNY）。
- **账本**：本请求 6 条 `cost_ledger`（global 与用户日账户各 reserve ¥2.20 → settle ¥0.00445528 → release ¥2.19554472），预留状态 `settled`。`cny:global:2026-11` 与 `cny:user:48d7e8eb…:2026-11-19` 均为 limit 4.4e9 / reserved 0 / spent 4,455,280。账本总数 82 → 88；除本请求外的旧账本 md5 前后一致（`f6a04b8b…`），legacy `cny:global`、`cny:user:6c5f…` 仍各预留 ¥2.20，历史 unknown 预留 `435e7b79-…` 未改动。
- **发送次数**：`ai_send_limits` recognition 1/1，`ai_send_consumptions` 1 条。
- **供应商余额（免费 `GET /user/balance`）**：调用前 ¥4.68（02:12:59），调用后 ¥4.68（02:20:49）；本次费用小于余额显示精度（0.01），供应商侧扣费可能有延迟。
- **异常停机**：未触发（无 401/402、usage 未超预留、无 unknown）；worker 日志无 error/traceback，api 无 5xx。
- **证书**：仍为 Let's Encrypt，notAfter 2026-11-25 11:34:47（台北时间），由宿主机 Caddy 进程负责续期，续期尚未实测。
- **证据**：`evidence/hk-real-ai-probe1/01–04`（合成图，无隐私信息）。
- **全程真实上游请求：1 次。**

#### 保持真实 AI 持续开启的条件（需所有者另行批准，未执行）
1. Key：撤销已暴露的 `721cac4d` 与 `cf099823`，换新 Key 并由所有者本人写入服务器；清理本机会话记录中的明文。
2. 食谱推荐单独完成 1 次真实探针（runbook 第 2 次）。
3. 长期策略：policy.json kinds 两项、有效期 ≤ 31 天按期续审；全站月额度与 `user_daily_default` 经审核设定；发送次数改为面向普通用户的持续额度（`continuous_allocation`），否则用完即 503。
4. 供应商余额充足且不开自动充值；设定余额告警，余额是最后兜底。
5. 证书续期实测（预计 11-22 前后），确认 Caddy 能自动续上。
6. 正式包仍是 BYOK，需要所有者决定发布托管版正式包。


---

<a id="report-hk-meal-quality-and-cny-review"></a>
## 轻食记识别与费用复核

2026-11-18（台北时间）

- **真实识别。** 回放香港已完成的合成餐食请求，3 类食物识对 2 类。豆腐识为 3 块，西兰花估为 4–6 份，参考图有 4 个可见块。米饭漏识别，并被误判成煎蛋。原图没有称重，模型的克数准确性仍待实测。另一张双水饺标准图以 Mock 响应验证了名称、2 只和约 50 g 的解析及 SQLite 保存。
- **用户修正。** Android 15 独立测试包上，把历史合成餐食的煎蛋改为米饭并录入 1 碗。误识别项停止计入，餐食估算从 140 降到 50 kcal，重启后仍可读回。食物列表可本地更名、移除、补录和填写数量或份量，保留原有份量比例和营养计算。新增或更名的食物标为营养未估算。UI 与真实 SQLite 集成测试也覆盖补录和移除，修正不触发 AI 或 Diff 确认。
- **费用账本。** 上次实际扣款低于 ¥0.01，逐笔精确金额仍缺。香港保留 ¥2.20 的 `unknown` 预留和原始审计事件。已部署 CNY 结算校验，逐笔供应商金额或明确免扣费凭证经核对后，可追加结算并释放对应预留。隔离 PostgreSQL 已验证拒绝仅有区间或 usage 的结算、幂等重放，以及经审核单独增加未来全站与用户额度时保留旧预留。香港仍运行 Mock，本轮新增付费调用 **0 次，¥0**。

<a id="report-hk-daybreak-deploy-2026-12-04"></a>
## 香港 Daybreak 后端部署与验收（2026-12-04）

### 发布来源与镜像

部署源码为 `fafc6e165a88902a60beac8c46591bd43b2de43b`（`fafc6e1`）。从线上 `a5bf20c` 镜像构建候选，核对了镜像内 66 个运行文件。相较旧镜像，变更集中在 Daybreak A 组的请求体限流和 B 组的原会话事务校验及 SQLite 幂等重放，对应 [main.py](../../backend/app/main.py) 与 [queue.py](../../backend/app/queue.py)。

| 用途 | 镜像引用 |
|---|---|
| 发布镜像 | `qingshi-backend@sha256:51501c6245a718b0b130231d419796d9e814c0d4c1987d4c18c59a62ac1f7259` |
| 回退镜像 | `qingshi-backend@sha256:0b95d5596e9785f8823998b070d95c4ce9b7bf3406b516425c79c2c07b7ab598`（`a5bf20c`） |

镜像归档位于服务器 `/opt/qingshiji-hk/tmp/daybreak-fafc6e1.9MqsAfAF/qingshi-backend-fafc6e1-linux-amd64.tar`，SHA-256 为 `b4078c45f6882edbe19ae71a1f291738cfd80a922156fef96c35beef2dfe999b`。

### 切换与健康检查

2026-12-04 12:49:36.374 开始停止写方，12:49:45.737 从 Caddy HTTPS 确认就绪，切换耗时 **9.36 秒**（Asia/Shanghai）。Worker 在停止前排空现有请求，待处理任务、租约、未结束 attempt 和 `held` 预留均为 0。

API、Worker 和账号维护使用同一新摘要，重启计数均为 0。公网及回环 `live`、`ready` 均返回 `200`。PostgreSQL 和 Caddy 进程沿用原实例，Alembic 保持 `0021`。派发在切换前后均为开启，审核策略文件一致，两笔历史 `unknown` 预留保留。公网验收使用健康探针，业务回归使用 Mock/Fake Provider。

### 镜像回归

| 环境 | 通过 | 失败 | 跳过 |
|---|---:|---:|---:|
| 真实 SQLite | 144 | 0 | 1 |
| 隔离 PostgreSQL 17.4 首跑 | 141 | 1 | 3 |
| 隔离 PostgreSQL 17.4 原测试复跑 | 142 | 0 | 3 |

SQLite 跳过 1 项 PostgreSQL 行锁专项，PostgreSQL 跳过 3 项 SQLite 专项。首跑的长轮询读次数断言在旧镜像和候选上均可复现，原测试复跑通过后完成切换。[长轮询测试稳定性跟踪](../performance/postgres-recognition-wait-test-follow-up.md)

### 备份与回退

切换前数据库备份为 `/var/backups/qingshiji-hk-daybreak-fafc6e1-20261204.U5T6fD5I/qingshi-0021-before-daybreak.pgcustom`，权限 `600`，SHA-256 为 `9c656bcc8cae3377632a9e47566861e3295f61d7d8f5e317c6b575b1eeacd70d`。归档目录清单有 211 行。备份在无网络的独立 PostgreSQL 中通过单事务恢复，确认 Alembic `0021` 和 37 张业务表。

回退镜像在服务器上已核对可用。回退范围为 API、Worker 和账号维护三个应用容器的镜像，沿用原 `0021` 数据库和现有生产配置。切换前的受限 Compose 环境文件副本保存在同一备份目录。该目录还保留 `cutover-summary.json`、`sqlite.log`、`postgres.log` 和恢复校验记录。
