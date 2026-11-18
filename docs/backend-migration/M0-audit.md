# 轻食记后端迁移 M0 只读审计

审计日期：2026-11-17（Asia/Taipei）。代码基线：`a8794cea6c2dff1a411e77c111db788de0b392a2`，App 0.3.28。开始时工作树干净。仅静态读取源码；未运行 App、测试、构建、服务器操作或 DeepSeek 请求。本报告的“已验证”指代码证据，不代表真机或线上验证。

路径均相对仓库根；下文 `src/` 统一指 `health-ai-app/src/`。证据以文件、函数或行号定位。源代码注释中的 M0/M2 是历史阶段名，不是本次迁移阶段。

## 1. 结论与边界

**已验证**：运行时代码只有三个 `callDeepSeekChat` 调用点：`src/application/jobRunner.ts:319`、`keySetup.ts:79`、`recipeAssistant.ts:69`。统一 HTTP 出口为 `src/infrastructure/deepseek/client.ts:96`，原生 fetch，无模型 SDK（`health-ai-app/package.json` dependencies）。检索范围为 src、scripts、测试及依赖声明；未对 node_modules、编译产物和云服务器作审计。

**已验证**：每日小结不是 AI；`src/features/records/DietSummary.tsx` 调用 `dietPresentation.ts` 的 `dietInsight`，使用本地汇总。单项摄入比例修改也不是 AI；补充说明/局部纠正会重新发送目标照片。不能把这些操作一概新增成独立收费接口。

**设计建议**：后端先接管请求、身份、预算及结果恢复，客户端继续执行既有营养校验、估算、摄入比例与 SQLite 采纳事务。账号只关联设备本地数据集，不自动上传饮食、体重、档案或历史照片。

## 2. 入口与调用链清单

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

## 3. 模型、Prompt 和 JSON 合约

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

## 4. 照片、安全与异常行为

**已验证**：`src/infrastructure/photos/photoStore.ts` 最大源文件40 MiB，主图2048/质量0.85，缩略图320/0.8，私有 photos 路径、SHA256和大小；先临时文件再正式落盘。上传再次压为最长边1280、JPEG0.7、base64最多6×1024×1024字符（不是6 MiB二进制），内联 JSON，无独立远端文件上传接口。`imagePrep.ts` 释放原生图像引用/缓存；EXIF完全剥离仅有代码意图，真机仍待核实。

**已验证**：client.ts 默认60秒 AbortController，调用本身无重试。`domain/jobs/jobPolicy.ts` 定义最多3尝试、30秒/120秒退避、3分钟租约；但实际 `jobRunner.ts:342–363` 对已发送后取消、无HTTP状态等标记 delivery_uncertain，不按普通网络错误直接重发。`mealRepository.ts` reserveRequest/startReservedMealRequest/grantJobConsent 与 job_request_attempts 约束发送次数及Key实例。启动/前后台无目标job的 runQueue 使用 localOnly（useJobQueue.ts），恢复不能自动收费。

已知 HTTP 错误分类在 `src/infrastructure/deepseek/errors.ts`；认证和余额问题暂停Key，响应解析/图片/参数错误终止，符合授权条件的429/服务错误才按策略退避。识别失败保留旧有效快照（`mealStatusSync.ts`）；结果保存失败也必须与上游是否已计费分开处理。

食谱30秒，inFlight + withKeyGate，识别忙时拒绝；每点击授权一次，任何失败不自动重试。数据库只记长度、轮次、tokens、结果类别；响应成功但解析失败仍记 succeeded + response_parse（recipeAssistant.ts）。现有 SQLite 账目并非货币账本，也不能提供跨设备幂等。

传输开关证据：`transportGate.ts`、`productionTransportGate.ts`、`bootstrap/composition.ts` 按原生身份选择 mock/real/blocked；不能仅靠JS功能开关防误收费。

## 5. 本地数据与账号影响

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

## 6. 待确认与验证缺口

- 云服务器OS、CPU/RAM/磁盘、域名/TLS、网络区域、现有服务/备份均未检查；“已部署”来自任务背景。
- 模型可用性、vision和json_mode兼容、价格/币种/缓存计价未在线验证；上线前查供应商官方资料，付费探针另行批准。
- 账号登录标识（建议邮箱+密码）、找回通道、已有用户迁移提示、退出后本地访问政策需产品确认。
- 日/月预算、账号配额、并发量、结果短期保存期与数据区域待确认；方案中的数值是初始建议。
- 本次未做真机相机/相册、杀进程、EXIF检查和数据恢复演练；未声明测试通过。
- 后续用脱敏固定响应建立黄金样本，覆盖饮料、共享菜、排除项、旧JSON、单项比例、多照片归属与局部采纳；不能拿真实付费模型随机输出做等价性断言。
