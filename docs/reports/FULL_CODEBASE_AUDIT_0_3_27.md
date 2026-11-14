# 轻食记 0.3.27 全仓库代码、架构、安全及食谱审计

审计日期：2026-11-14（Asia/Taipei）。对象：本地工作区与已有 APK；只读检查生产与测试文件，仅新增本报告。未构建/安装 APK，未读取 SecureStore、真实用户数据库或用户 API Key，未调用 DeepSeek，未提交 Git。测试使用合成凭据、临时 SQLite 和假照片；另外以 Node preload 禁止真实网络。公开文档和 npm 漏洞库查询不使用用户 AI 凭据。

## 1. 总体结论

**发布审计结论：FAIL。** 原因是两项已复现 P1：重新识别改名后摄入比例静默重置，以及档案 UI 覆盖适用性状态。FAIL 指不建议将本包作为完成本次验收的正式发布候选，不表示 App 全部功能不可用。

| 项目 | 实测结果 |
|---|---|
| 实际版本 | package.json 0.3.27 / androidVersionCode 43；Expo 动态配置及 APK 一致 |
| 分支与 HEAD | master；`95cf99d7b75d2e77ffa8e83d091681e63d7dba5b` |
| 初始工作区 | `git status --short`、`git diff --stat` 均空；`git diff --check` 通过 |
| 清单 | 审计前 Git 跟踪文件 838 个；src 下 183 个 TS/TSX 文件、20,737 行，含两份生成数据/映射 |
| 覆盖口径 | 全部 src 文件纳入清单；关键业务调用链静态追踪，测试执行验证；逐文件 FULL/PARTIAL/N/A 见附录，不能将自动化通过等同全文件人工审查完成 |
| 已确认问题 | P0：0；P1：2；P2：3；P3：3；共 8 项。另列未验证事项，不混入缺陷数 |
| 自动化 | Node 688 PASS、0 FAIL、2 SKIP；Jest 339 PASS、0 FAIL，35 suites；0 snapshots |
| 构建证据 | 已有 0.3.27 APK 60,649,638 bytes，签名验证通过，321 张本地封面内容匹配 APK |
| 来源证明边界 | APK 声明构建 SHA 为 `95cbcc36ff96c64d8de510919cd12c639a759107`；至当前 HEAD 生产源码/原生模块/插件/依赖无 diff；不是独立可复现构建证明 |

工程优点：应用层与持久化层基本清晰，写事务统一串行，任务预留和可能送达状态能防止自动重放，失败保留营养快照，历史替换任务有兼容过滤，生产包有诊断模块替换。主要不足集中在健康建档与算法边界之间的接线、非完全同名的摄入比例继承，以及食谱推荐与数据质量。没有证据支持“发生了用户数据库损坏”或“出现了无控制收费循环”。

术语：CONFIRMED＝源码或确定性本地复现证实；LIKELY＝有指向性证据但未完成运行验证；UNVERIFIED＝缺证据；ACCEPTED＝本次用户明确接受的产品行为；DEFERRED＝暂缓建议。FULL＝该文件静态逻辑审查完成，不代表真机或临床验证；PARTIAL＝已检查列明部分，剩余明确披露；NOT REVIEWED＝未逐文件审阅；N/A＝不属于当前生产执行路径或不适用。

## 2. Git 与项目结构

已执行用户指定六项基线命令：`git status --short`、`git branch --show-current`、`git rev-parse HEAD`、`git log --oneline --decorate -50`、`git diff --stat`、`git diff --check`。历史基线 `afb68ae9c9c0a0a9c8386cfc1a85169938c3210f` 存在；从其后至当前有 50 个提交，完整提交列表见附录。

主要变更：0.3.17 修复保存即识别、相关 SQL 与页面；0.3.18 新增离线食谱与文字推荐，替代运动占位；0.3.19–0.3.21 处理封面、结构化做法、原料清理、延迟加载、30 秒推荐超时、队列与隐私、依赖安全；0.3.22–0.3.27 主要为底栏/食谱动效、搜索和 AI 面板及角色提示词。当前 HEAD 还删除旧文档/AGENTS.md、迁移交接资料并新增 CLAUDE.md；该提交没有生产实现变更。没有现行 AGENTS.md。审计没有按已删除文件恢复旧约束。

```text
health-ai-app/
  App.tsx / index.ts        组合根与入口
  src/app/                 启动、导航、页面接线、照片捕获、队列与生命周期
  src/application/         识别、纠正、追加、健康计划、清除及推荐用例
  src/domain/              时间、份量、营养规则、健康公式、食谱解析与目录
  src/infrastructure/      DeepSeek、SQLite、照片、安全存储、日志与维护锁
  src/features/            所有业务页面
  src/ui/                  主题、共享组件、导航拦截与动画
  modules/                 photo-temp 与 native-config Android 模块
  plugins/                 Expo Android 配置插件
  scripts/                 导入、去底、审计与 APK 校验
  assets/recipes/          321 张 WebP
```

业务依赖为 UI → application → domain / infrastructure；领域模型不发网络。架构守卫通过，但它只验证规定的边界与替换模块，不证明业务正确。原生源码/插件已读；未运行 Gradle 或原生测试，避免越过“不构建 APK”的限制。第三方代码未逐行审计，检查了锁文件、已安装版本、本地 deepmerge 补丁测试与漏洞结果。

### 模块覆盖与测试

逐模块文件数、实际文件路径及状态由附录表列出；本节给出职责、依赖和验证重点。

| 模块 | 职责 / 关键依赖 | 检查及覆盖 |
|---|---|---|
| app（21）、application（22）、bootstrap（1）、config（2） | 生命周期、交互接线、用例编排；SQLite/文件/Key ports | 关键链已追踪；真实组件至 fake-fetch 集成、并发、冷启动、清理测试；原生事件真机 UNVERIFIED |
| domain/health（4） | 输入、BMI、目标与舍入 | 数学与存储快照测试；P1-02 为 UI 绕过规则，不是公式算错 |
| domain/recognition（5）、jobs（1） | 响应验证、容量/份量证据、营养复算、失败状态 | 范围、标签、重复候选、共享菜与旧响应测试；真实模型准确率 UNVERIFIED |
| domain/meals（7）、time（3）、photos（1）、dashboard（1） | 来源、摄入、统计日、汇总 | 事务集成与日期边界测试；P1-01 为改名警告缺口 |
| domain/recipes（7） | 静态目录与做法解析、规则和人工 overrides | 321 条结构/唯一性/关联全检；文字内容与所有人工数量仅抽样，PARTIAL |
| infrastructure/persistence（18） | schema v1–v11、快照、事务、保留清理 | 仓储测试用真实 Node SQLite；全部 SQL 写入路径审阅；Expo SQLite/设备故障仍 UNVERIFIED |
| infrastructure/deepseek（10）、secrets（2）、logging（2）、config（1）、photos（5）、维护锁（1） | HTTP 门控、安全存储、图片、配置与脱敏 | 假网络/临时文件测试；图片编解码、GPS 剥离和 Keystore 真机 UNVERIFIED |
| features/meals（12）、health（8）、me（4）、dashboard（3）、records（8）、recipes（7）、ai（1） | 业务页面及展示模型 | 所有页面关键逻辑已看；较长 JSX/样式和真实视觉为 PARTIAL，见附录；339 UI 测试不是设备截图验收 |
| ui（18） | 主题、共享控件与动画 | Hooks/定时器/监听释放、布局代码检查；无障碍真实焦点、2 倍字体、帧率 UNVERIFIED |
| modules（24，含测试与元数据）、plugins（5） | 临时照片、原生生命周期和构建约束 | 静态审查；7 个主 Kotlin 文件与两份 bridge 已查；仪器测试未执行 |
| scripts（8）、测试文件（117） | 转换、守卫、自动化与夹具 | 执行入口安全性检查；测试体并非逐一人工审阅，统一 PARTIAL；历史导出脚本不参与本包发布 |

没有用户数据库的导入/导出备份功能；体重仅为健康档案当前值，未找到独立体重历史表/趋势页；没有实际 AI 日报链路。饮食页“今日小结”为本地规则文本。上述缺失功能按 N/A 记录，不凭 PRD 预设它们已经存在。

## 3. 食谱库审计

### 3.1 真实位置、格式与完整性

目录文件 `health-ai-app/src/domain/recipes/recipeData.generated.ts` 是 TypeScript 常量数组，内嵌标准 JSON 对象，不是 SQLite、CSV 或独立 JSON 数据库。类型在 catalog.ts:8；导入器为 scripts/import-recipes.ts。封面映射在 features/recipes/recipeCovers.generated.ts。

| 校验 | 实测 |
|---|---|
| 菜谱数 / 独立营养食物表 | 321 / 未发现；另有两项内置营养参考，不能混算成食谱条目 |
| 类别 | 荤97、素54、水产24、主食47、早餐22、汤粥20、甜品17、饮品21、酱料9、半成品10 |
| 字段 | id、name、category、difficulty、ingredients、alcoholic、tutorial，共7个 |
| ID / 名称重复 | 均0；当前也无需要判定合法同名的重复组 |
| id/name/ingredients/tutorial 空值或空集合 | 均0 |
| 难度 | 全部1–5；分布1星27、2星83、3星114、4星77、5星20 |
| 酒精标记 | true 10 条，false 311 条；布尔类型；只是目录标记，不代表检测值 |
| 完整结构解析 | 321/321 均能生成非空用料与步骤；这不证明用料完整或步骤合理 |
| 封面 | 本地321，缺失0；APK字节哈希匹配321/321 |
| 数据体积 | TS 598,299 bytes；本地WebP共24,479,644 bytes |
| 营养/来源字段 | 无 kcal/protein/fat/carbs、每100g、每份重量、可食率、source、sourceVersion/license 字段；全部321条均如此 |

不能把上述营养字段的不存在误报成“321 条坏营养数据”：这是做法目录，不提供这些值。原料数量存在文本单位 g、kg、ml、斤、个、cup、“适量”等，无法在没有密度/可食率的情况下当成通用营养计算输入。原文“农家一碗香 白糖5mg”在 overrides.ts:12 改成5g；原文仍保留。数值更正的两套表示应明确，且该例仍漏鸡蛋，见 P2-02。对其余所有文本数值没有作权威烹饪正确性背书。

### 3.2 数据到 APK 到运行时

```text
外部 dishes/<category>/<name>.md 与 图片/<name>.webp（原始目录不在当前仓库）
 → import-recipes.ts：清理 Markdown、取原料、类别/名称 SHA1前8位生成ID
 → cutout-recipe-covers.py：封面去底 → 两份 generated.ts + assets/recipes/
 → Metro 静态 require 封面、打包TS常量 → APK Hermes bundle/资源
 → catalog.ts 的 RECIPES 与 Map → filterRecipes / recipeById
 → RecipesScreen / RecipeDetailScreen / buildRecipeRequestBody
```

没有运行时复制食谱 SQLite、覆盖用户库或首次解压食谱的逻辑。321条数据随 JS 模块加载；inlineRequires 延迟求值，不代表数据从 APK 消失。首次进入食谱页会同步建立目录/Map及相关资源映射，未测冷机耗时。Release 本地 Bundle 导出成功，已有 APK 的 Hermes bytecode 反汇编含全部321个ID；321张图片哈希相同。**未独立证明 APK 内每段教程文字与当前源文件逐字相等，也未在真机逐条打开；这部分 UNVERIFIED。** 不能因 ID/封面齐全就宣称所有运行行为已验收。

0.3.16 APK 35,465,492 bytes，0.3.27为60,649,638，增加25,184,146 bytes（约71.0%）；封面原文件24,479,644 bytes说明增长主要与封面有关，但 ZIP压缩、其他资源也变化，不能把差额全归给食谱。相对于纯文本598KB，封面是主要优化对象。运行时用户库与静态目录隔离，升级目录不会重算已存餐食快照。

### 3.3 营养计算与样本复算

**321道菜谱没有可供复算的结构化营养值，也没有按菜谱求营养/记入餐食的实现。因此按具体菜谱复算营养为 N/A，不能编造原料营养。** 实际营养链中可复算的是 portionValidation.ts:33 的两项每100g参考（独立于321道菜谱）：

| 内置参考 / 重量 | kcal | 蛋白g | 脂肪g | 碳水g |
|---|---:|---:|---:|---:|
| plain_rice / 150g | 195 | 4.035 | 0.42 | 42.255 |
| 上行×¼摄入 | 48.75 | 1.00875 | 0.105 | 10.56375 |
| boiled_egg / 50g | 77.5 | 6.29 | 5.305 | 0.56 |

计算均为本地常量×重量/100，再×摄入比例；仅名称/做法/portion.kind满足严格规则才使用参考值。其余使用AI给定该份重量营养；4/9/4一致性检查可纠正明显热量不符，不能识别所有成分幻觉。重量上下限按同一能量密度推导热量区间，**不是统计置信区间**。油与调料由图像/模型估计，没有独立油量实测。含酒精、膳食纤维、糖醇等能量来源无法只靠4/9/4确认准确；饮料标签分支保留部分合理差异。可食率只在提示词与份量估计中要求，不是独立数据库字段。数据库保存已确定的数值快照与来源，不在每次查询时重跑AI或更新参考。

### 3.4 食谱与 DeepSeek：逐问回答

1. **参与拍照后的营养匹配吗？不参与。** jobRunner只调用portionValidation，后者只含上述两项参考与AI估算。
2. **每次DeepSeek都带食谱吗？不是。** 拍照/Key测试不带；食谱助手每次都带321条简化目录。
3. **全部食谱进system吗？全部目录行进system；不含完整教程、图片或营养。** recipeRequest.ts:18、38。
4. **是否仅查相关菜谱？否。** 本地名称筛选只服务浏览；推荐请求不先筛选目录。
5. **营养冲突谁为准？** 菜谱没有营养，不存在该冲突；白米饭/煮鸡蛋严格参考优先，其余AI值经本地校验。
6. **匹配失败？** 拍照不进行菜谱匹配；推荐返回不存在ID则丢弃，全部丢弃时展示固定无可靠结果文案。
7. **重复计算？** 查询按当前revision/active食物求和一次；追加跨照片允许重复，这是ACCEPTED。同任务重复触发有幂等保护。
8. **不必要多次请求？** 正常每次用户发送/主动识别仅一次；识别、推荐、Key测试是不同用户动作。未发现自动多次推荐请求。
9. **Token开销？** 本次食谱system为14,535个JS字符、32,773 UTF-8 bytes；首轮“你好”的完整JSON请求33,324 bytes。**字节/字符不是Token数。** 未调用真实模型计Token。每条目录最多前5项原料，最多回带6轮成功对话；仍有固定全目录开销，详见P3-01。
10. **不改行为的压缩空间？** 可精简重复规则/重复标签表示，保留同一候选全集、酒精标签和历史语义；先用假请求契约比对与离线样例评估。不能保证任意删词不改变生成行为。改成只取相关菜/意图分流会改变候选范围，本轮不实施。

没有向量检索、RAG或云端食谱数据库；没有RAG本身不算缺陷。模型输入提示注入防线是system约束、用户消息角色隔离、输出schema及ID白名单；没有工具执行或远端URL执行能力。无法静态保证模型永远遵循口味/原料限制；本地酒精过滤已发现确定性漏洞（P2-01）。

### 3.5 来源、版本与许可

导入器明确称输入为HowToCook格式，但未保存实际上游commit、每条原始路径/hash、导入清单或输入许可快照。当前上游[HowToCook LICENSE](https://github.com/Anduin2017/HowToCook/blob/master/LICENSE)显示public-domain许可文字；**无法据此证明当前321条与封面来自该版本或其全部内容权利相同**。缺失可追溯信息为P3-03，不将“没有MIT署名”或未证实的侵权写成缺陷。

## 4. AI 识别系统审计

### 4.1 源码调用链

```text
QingshiTabs / MealResultScreen → usePhotoCapture.pick/capture
 → CameraOverlay.cameraPhotos.capture / 原生PhotoPicker
 → usePhotoCapture.acceptPhoto → reviewPhoto → save（保存即识别）
 → submitPhoto / appendMealPhoto
 → photoStore.persistPhoto → expoFileOps.compressPhoto
 → mealRepository.createMealWithPhotoAndJob（照片/餐食/任务同事务）
 → useJobQueue.runQueue(targetJobId)
 → jobRunner.runPendingJobs → enqueue → executeRun → doRun
 → authorizeJobs → claimNextJob → prepareImageForUpload
 → buildVisionRequestBody → reserveRequest → startReservedMealRequest
 → callDeepSeekChat → HTTPS POST
 → parseFoodRecognition(requirePortion) → estimateRecognizedMeal
 → completeJob(autoApply) → INSERT food_items + revision（同事务）
 → onRecordsChanged → useMealDetail / RecordsDataController
 → useLocalSnapshot → loadDashboard → 首页/饮食/详情
```

关键依据：usePhotoCapture.ts:109起保存流程、submitPhoto.ts:51起、jobRunner.ts:187起定向授权及298起处理、mealRepository.ts:137起领取及424起完成写入。多图按逐张追加，各请求只带所选一张，不把整餐五张反复发送。原图私有暂存受40MiB上限；存储主图最长边2048、缩略320；上传1280、JPEG0.7、Base64上限6Mi字符。Android原生导入先限制文件类型与尺寸，再由ImageManipulator重编码。250M像素上限仍很宽，弱机峰值内存未测，不把此事实直接判成已发生OOM。

模型为`deepseek-flash`，非流式、thinking disabled、输出上限2048；默认识别超时60秒，Key测试30秒，推荐30秒。官方当前[图像理解文档](https://api-docs.deepseek.com/zh-cn/guides/vision/)支持该模型与image_url内联形式，不能凭旧知识断言DeepSeek不支持图片。实际账号可用性、模型识别质量、参数兼容没有真实请求验证。Prompt以份量/实物group区分候选，校验总项数20、数值有限且范围一致，长输出/非法JSON/非对象/缺choices都拒绝。

### 4.2 纠正与历史P1回归

queueMealCorrection将本次文字存在任务result_json.task_description；claimNextJob优先任务文字，visionRequest将其放user文本。多图纠正限定photoId；连续纠正不复用另一任务说明。HTTP/解析失败不删除原active快照。相同唯一名称继承比例；改名缺口见本报告P1-01，**不应与历史“说明未进入请求”的P1-01混淆**。

历史P1-01、P1-02在`__tests__/recognition-p1-fix.test.ts:63–293`及`__tests__/ui/recognition-ui-to-queue.test.tsx`覆盖并已通过：单图说明、空说明、连续纠正、多图选择、同任务去重、A在途提交B、三任务FIFO、A失败B继续、结束立即重试、异常后后继任务、进程恢复与送达不确定。当前没有观察到这两项旧缺陷回归。

识别/重试/纠正统一进入RecognitionProgressScreen；本轮未发现重新接入餐食逐次费用确认弹窗。AI Key首次测试自身仍有费用确认，这与已废弃的每次识别确认是不同流程。多图纠正已定向autoApply，但CorrectionSheet仍称“预览后确认局部更新”，是现状文案与自动采纳的差异，作为附加观察待产品核对，未计作新的独立缺陷。

### 4.3 状态机与费用安全

- 定向任务以targetRuns按jobId共享Promise；不同ID排tail，异常不会断链。settle在调用方收到结果前清理Map，避免立即重试拿到旧Promise。
- 请求前SQLite扣预算、记录reserved；fetch在短事务内同步发起，与删除边界串行。事务不等待HTTP响应。
- 当前生产UI只定向运行，每个主动任务实际只发一次；生命周期触发传localOnly，执行恢复而非自动收费。domain仍有旧退避策略，不能把存在MAX_ATTEMPTS=3误当成生产UI自动发3次。
- 401/403、402暂停Key；429/5xx定向运行不自动再请求；取消/超时/无HTTP状态的失败保守置delivery_uncertain，等待用户主动重试。服务端无幂等键承诺，用户重试可能再次收费，这在隐私文字中已说明。
- 删除餐食会取消SQLite任务并abort在途请求，晚到结果不能提交。abort不保证服务端停止收费。
- Key只在SecureStore/内存/Authorization中使用；库中仅随机实例与验证信息；日志脱敏、300条环形buffer，不记录图片正文/完整请求。安全扫描通过不等于证明所有终端系统日志绝无泄露。
- 清除操作同步关闭准入、等待在途local activity、取消识别，再清表；待清理文件清单可恢复。食谱助手同样受maintenance与Key gate保护，失败不重试。
- 推荐的`authorized`行在进程被杀时可能保留，表示未知状态，没有恢复重放代码；不能理解为已付费或未发送的证明。

未发现未经用户操作、由冷启动/网络恢复/普通页面切换自动补发收费请求的当前生产入口。请求送达后本机保存失败仍可能损失本次结果，任务标result_save并保留旧快照；系统不通过再次请求偷偷补偿。

## 5. 数据库与业务审计

用户库为`health_data.sqlite`，单次测试包为独立库名；静态菜谱不写两者。schema v11，主要表：meals、meal_photos、ai_jobs、food_items、app_settings、nutrition_plans、health_profiles、job_cost_consents、job_request_attempts、data_clear_progress、retake_operations、recipe_ai_requests，加schema_migrations。

迁移1–10与0.3.16基线一致；新增11仅建推荐请求审计表/索引，另启用secure_delete。每个迁移SQL与版本标记同事务，不自动DROP用户库，初始化失败关闭连接后提供重试。WAL、foreign_keys ON、secure_delete ON；当前没有损坏数据库修复/备份恢复机制，但也未发现失败后重建空库覆盖用户数据。损坏/磁盘满真机恢复为UNVERIFIED。

普通写事务BEGIN IMMEDIATE、读事务BEGIN DEFERRED，全部操作仍在同一JS串行队列；**注释中“读事务不会排在写前”等性能描述不能当成并行连接证据，实际读写仍会排队。** 被调用函数在事务内部使用txn，无本次确认的嵌套db队列死锁。业务输入使用绑定参数；插入表名来自固定列表，schema自检表/列名有正则，不接受用户拼SQL。SQLite源路径约束/photos UUID与原生canonical检查组合提供文件边界；没有导入任意外部DB的生产入口。

快照以meal_revision/source_photo_id/source_job_id/candidate_index记录；完整写入失败事务回滚，任务完成再调用不重复入账。追加复制旧active到下一revision，保留其比例，新增默认1；多图局部纠正只替换目标来源。历史无来源的记录在追加前拒绝，原记录保留。旧废弃换照片任务被retiredReplaceJob过滤，不重新发请求、不显示为正式候选，已采纳历史保留。

删除为软删除+清任务文字+照片文件，文件失败保留恢复能力；七天节流清除满24小时墓碑子行，顺序遵守外键。软删除墓碑仍留在meals，正常餐食历史快照不清理；长期体积会增长，未做用户大库实测。孤儿扫描通过photoWrites/scanning互斥保护正在落盘的文件。清除所有数据保留Key及暂停状态，符合设置页文案。

营养汇总只计当前revision active且数值/来源有效的食物，乘intake_ratio一次；首页与记录页复用loadDashboard，详情复用同一单餐归一逻辑。统计日为记录时区的04:00界，显示时间用记录固定偏移；不是把凌晨都算作自然日。修改日期保留原本地时钟并限制未来时间；旧时区记录不随设备时区重算。设备时区变化、DST与原生相机时间依然需真机检查。

目标按Mifflin简化公式、PAL 1.4/1.6/1.8/2.0、宏量20%/30%/50%，下限/4000上限/正常与超重分档缺口/28天BMI投影为产品规则。样本男30岁175cm70kg久坐：REE1648.75，维持2308.25，舍入目标2310，蛋白115.5g、脂肪77g、碳水288.8g，数学一致。公式可与[Mifflin原论文](https://pubmed.ncbi.nlm.nih.gov/2305711/)核对；BMI分档与项目引用的[WS/T 428—2013](https://www.nhc.gov.cn/ewebeditor/uploadfile/2013/08/20130808135715967.pdf)一致。**这只验证实现/引用关系，不是临床有效性或当前标准全量更新的认证。** 当前P1-02是UI把特殊人群状态清掉，不是上述公式的加减乘除错误。

历史v1目标按自身快照检查，v2按method/version重算校验；不会因升级替换历史输入。保存档案不直接改变确认目标，确认事务再次核对profileRevision和previous_plan。查看过去日期时查询仍使用当前最新生效计划，而非当日历史计划；报告将其列为UNVERIFIED产品语义，未在没有契约证据时判定实现错误。28天复核在首页有提示，当前UI未接入仓储kind='keep'的“保持原目标”流程；不是新增功能的实现建议，需将现有文档与真实入口统一。

## 6. UI 与性能审计

覆盖首页、记录/日期选择/批删、餐食结果/详情/大图/比例/纠正/追加、建档五步/概览/确认、AI设置、隐私、设置与食谱列表/详情/助手及所有导航接线。没有伪造体重趋势、AI日报或不存在的食谱营养页。

Hooks多数有异步active/generation守卫、动画stop与监听remove；相机前后台释放/重建、图片SharedRef/context显式release，队列结果刷新只针对受影响详情。数据读取失败与“没有Key”分开。首页轻量心跳、缓存数据签名、记录页独立controller减小重复查询；食谱FlatList windowSize=5，不一次挂载全部321封面。图片上传存在Base64、JSON副本的峰值，未量化设备RSS。AI动画在详情覆盖下的底层列表仍可能继续，缺少AppState节流的影响未实测，不能据此声称确定掉帧。

当前仅light主题（app.json userInterfaceStyle）；不支持暗色不是本轮新增缺陷。UI有字号分支、减少动画、触控及读屏标签，但食谱搜索固定高度40、日期按钮固定高度52、步骤accessible容器的实际TalkBack读出顺序、超长菜名、2倍字体、小屏/刘海/系统返回/键盘遮挡、快速转场动画中退出，需要Android真机验收。没有做视觉截图审计，不能把Jest渲染等同视觉PASS。

查询有日期/任务/照片/来源索引，营养行批量插入每句最多40行/760变量，避免旧SQLite999限制。没有真实用户规模查询计划或冷启动帧率证据。`scripts/perf/frame-probe.mjs`为ADB探针，本轮不连接设备、不运行采样。原生releasedFileIds无界增长列P3-02。

## 7. 全量问题列表

### P0

本轮未确认P0。不存在P0证据不代表所有设备/模型/磁盘故障路径均已被证明安全。

### P1-01：重新识别改名会把¼/½摄入静默重置为1份

- **等级/状态：P1，CONFIRMED（真实应用用例+临时SQLite+fake-fetch复现）。**
- **位置：** `health-ai-app/src/domain/meals/intakeCarryover.ts:59`、`:64`、`:68`；提交点 `src/infrastructure/persistence/mealRepository.ts:456`、`:461`、`:512`；UI提示 `src/features/meals/MealResultScreen.tsx:348`。
- **根因/证据：** 只按新名称遍历。旧“米饭”¼份，新“白米饭”找不到olds，直接ratio=1且不加入warnings；只有同名歧义才告警。completeJob在同一事务提交新比例，UI只读取warnings，所以静默。
- **触发/影响：** 用户调整比例后重新识别或纠正，模型把同一食物换同义名称。合成响应保持整份195kcal，记录从48.75变195，四倍；不是凭空构造的真实食物测量结果，而是确定性接口夹具。旧快照仍存在，当前active统计错误反映用户摄入。
- **复现：** 假响应“米饭”195kcal→保存识别→setFoodIntake(...,0.25)→同照片纠正响应仅改名“白米饭”→读取loadDashboard与result_json。实测before48.75、after195、ratio_carryover=null、两次独立主动操作各1个假请求。
- **建议：** 对所有被替换的非1旧比例记录未匹配告警；可用可信来源/group辅助匹配但不能盲目猜同义词。允许重置时必须显式提示，保持当前不要求逐项人工食材确认的产品边界。
- **回归：** 改名、同义名、拆分/合并、重复名称、跨照片、半份/四分之一、失败回滚；从真实MealRoute到仪表盘断言比例与提示，不能只测试同名继承。

### P1-02：健康档案UI将特殊/未知适用性覆盖为general

- **等级/状态：P1，CONFIRMED（接线源码+领域评估复现）。**
- **位置：** `health-ai-app/src/features/health/HealthProfileScreen.tsx:54`；`src/features/health/ProfileWizardStep.tsx:77`起五步均无适用性选择；`src/domain/health/nutritionPlan.ts:72`本应拒绝特殊/不确定状态；`__tests__/profile-wizard.test.ts:105`还要求该覆盖写法。
- **根因/证据：** fill对新建和已存档案均执行`setInput({...data,healthScope:'general'})`。用户未选择general；历史special/unsure/null被覆盖，保存/预览使用已覆盖input。方法文档却声明适用性必须用户主动提供。
- **触发/影响：** 旧special档案打开编辑并保存，或特殊情况新用户仅填其余五步，可进入普通成人目标估算。确定性样本female/30/165cm/60kg/moderate/lose：原special为unsupported，执行fill同等对象变general后eligible。首次打开概览只改内存，不会立即改数据库；保存时才写入。
- **复现：** 临时库写一份special档案→按src/features/health页面加载→编辑后保存预览→核对保存的healthScope和assessment；无需调用AI。领域层对覆盖前后的复算已执行，真实设备流程未执行。
- **建议：** 保留已有值；未知不默认替用户声明普通人群。决定是否继续支持适用性门槛时统一UI、领域契约、方法文档及测试。现有测试表明这是既有UI改造意图，不能当作偶发拼写错误；本报告指出其与仍生效的领域/方法契约冲突，不作临床诊断。
- **回归：** special/unsure/null/eligible的首次建档与旧档编辑；仅改体重不能改变适用性；特殊状态不能生成目标。修复阶段应改为行为断言，本轮没有改测试。

### P2-01：酒类限制把否定语句及旧对话当成允许饮酒

- **等级/状态：P2，CONFIRMED（本地纯函数/解析器复现）。**
- **位置：** `health-ai-app/src/domain/recipes/recommendation.ts:22`、`:28`、`:31`；`src/application/recipeAssistant.ts:54`。
- **根因/证据：** 只看是否含“酒”等字，未识别否定；问题数组包含全部历史，任何旧问题提酒即允许后续所有酒类。直接点名的判断同样不处理“不想喝长岛冰茶”。
- **触发/影响：** 输入“不要酒，推荐无酒精饮料”，模型若返回目录中的长岛冰茶，本地最后一道过滤仍放行。system禁止酒类不能替代确定性规则。
- **复现：** alcoholAllowed(长岛冰茶,['不要酒，推荐无酒精饮料'])实测true；把其ID `r9a5c5db1`和任意合法理由送parseRecommendation，实测picks保留该饮品。没有证明真实模型一定会推荐，只证明本地防线失效。
- **建议：** 当前明确拒绝优先于旧轮允许；区分肯定请求/否定/酒名排除，保守过滤。无需加新授权系统。
- **回归：** 不要酒/无酒精/不喝酒/不要Mojito；先要酒后改无酒；料酒做菜；确实要调酒；未知ID与过滤后零结果。

### P2-02：农家一碗香用料缺鸡蛋，目录/详情与步骤不一致

- **等级/状态：P2，CONFIRMED（真实本地数据+实际structureRecipe输出）。**
- **位置：** `health-ai-app/src/domain/recipes/recipeData.generated.ts:32`起该记录；`src/domain/recipes/overrides.ts:12`；`src/domain/recipes/structure.ts:277`。
- **根因/证据：** 原ingredients未列鸡蛋，人工override仍未补，教程简介与步骤却要求打蛋、炒蛋、重新加入鸡蛋。实测详情用料8项均无鸡蛋；override把白糖5mg改5g，却未验证原料与步骤一致。AI目录前5项也不含鸡蛋。
- **触发/影响：** 打开该菜看用料备菜，按步骤时才发现缺原料；推荐助手拿到的主料信息也不完整。无法据此把菜谱当成可靠成分筛选器；App没有提供过敏原安全保证，本报告不虚构此功能。
- **复现：** recipeById('r3a35d601')→structureRecipe(r.tutorial,r.name)→ingredients缺鸡蛋，而steps含鸡蛋/蛋液；完整321条非空测试仍通过。
- **建议：** 核对该条原文并补齐真实原料；对人工override保留来源和修改理由，校对重要原料与步骤。本轮不修改数据，不杜撰鸡蛋数量。
- **回归：** 该菜目录/详情/步骤一致；检查工具误收食材及关键原料遗漏；规则只负责标疑，人工确认真实做法。

### P2-03：正式包保留不需要的SYSTEM_ALERT_WINDOW权限

- **等级/状态：P2，CONFIRMED（已有APK Manifest）。**
- **位置：** `health-ai-app/app.json:13`的blockedPermissions未排除该项；`:33`全profile注册expo-dev-client；`health-ai-app/artifacts/轻食记-0.3.27-vc43-release-arm64.apk`的AndroidManifest.xml uses-permission。
- **根因/证据：** 最终Manifest明确含android.permission.SYSTEM_ALERT_WINDOW；现有生产业务无悬浮窗用途/请求入口。仅关闭EXPO_PUBLIC_INTERNAL_BUILD和替换JS诊断模块不会剥除合并后的原生权限。确切由哪个依赖贡献本轮未取得manifest-merger报告，不能把expo-dev-client认定为已证实唯一来源。
- **触发/影响：** 分发当前Release即携带该特殊权限声明，扩大权限面/发布审查负担；不等于已获系统授权或已经能够任意悬浮、也未证实可利用攻击。
- **复现：** `apkanalyzer manifest print <APK>`查uses-permission；本次执行所得记录已核对。
- **建议：** 先查合并来源，再按profile移除正式版不必要权限；开发版需要时保留。不修改相册必要的READ_MEDIA_IMAGES等权限。
- **回归：** 检查最终Release Manifest权限白名单和debuggable；保留相机/相册/网络功能，生产Bundle隔离与原生权限一起检查。

### P3-01：食谱每次请求都带固定全集，闲聊也承担目录上下文

- **等级/状态：P3，CONFIRMED；优化可DEFERRED。**
- **位置：** `health-ai-app/src/infrastructure/deepseek/recipeRequest.ts:18`、`:38`、`:45`。
- **根因/证据：** 321条目录在固定system中，每次包括闲聊均发送；精简到前5原料后system仍14,535字符/32,773 bytes，首轮“你好”body33,324 bytes。未实测Tokens/价格，不以字节冒充计费Token。
- **触发/影响：** 用户任意发送，增加请求体与上下文；服务端前缀缓存可能降低费用，但本轮未确认缓存命中；不属于重复请求或无控制计费。全候选覆盖是当前设计的收益，不能简单判定全量目录一律无用。
- **复现：** 导入RECIPE_SYSTEM_PROMPT计算length/Buffer.byteLength；buildRecipeRequestBody([], '你好')测JSON字节数。本地已执行。
- **建议：** 在保留候选全集前提下压缩重复文本与字段表达；对记录中的usage实际采样评估缓存和成本。需要改变候选路由时另立任务，本轮不实施RAG。
- **回归：** 目录ID全集、酒精标记、JSON输出规则、history6轮上限及候选质量，避免只断言提示词更短。

### P3-02：原生已释放fileId集合随会话无界保留

- **等级/状态：P3，CONFIRMED（静态生命周期），实际内存量UNVERIFIED。**
- **位置：** `health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempStore.kt:44`、`:275`、`:286`、`:342`。
- **根因/证据：** 每次成功release将UUID加入releasedFileIds；仅shutdownForTests清空，没有生产容量上限或会话轮换。managedFiles删除不等于releasedFileIds删除。
- **触发/影响：** 同一进程长时间拍/选/压缩大量照片，成功释放的ID仍占内存；不是照片文件泄漏，不能以此宣称短会话OOM。
- **复现：** 静态沿initialize/save/release至shutdownForTests追踪；后续原生测试使用合成Bitmap连续N次save/release观察集合数，当前未运行Gradle。
- **建议：** 有界历史或按session合理轮换，同时保持未知ID不能冒充已释放ID的安全语义。
- **回归：** 上限、重复release、超期ID、并发释放与跨会话拒绝；再量化设备内存。

### P3-03：食谱导入未固定上游版本与资源来源

- **等级/状态：P3，CONFIRMED（生成格式/导入器）；许可违法结论UNVERIFIED。**
- **位置：** `health-ai-app/scripts/import-recipes.ts:109`、`:118`、`:135`；`src/domain/recipes/catalog.ts:8`；`src/domain/recipes/recipeData.generated.ts:1`。
- **根因/证据：** ID只从category/name产生，生成记录及头注释不包含源commit/path/hash/许可版本。当前仓库没有导入源dishes/图片目录，无法重建当前转换输入。App版本不是食谱数据来源版本。
- **触发/影响：** 食谱更新或核对改写/图片许可时，不能可靠确认哪份原文对应哪次生成；同名内容变了ID仍不变。已保存用户营养快照不会因此自动变化。
- **复现：** 读取生成对象7个字段与导入写出逻辑，再查跟踪文件清单确认无源目录；本轮已执行。
- **建议：** 后续导入附数据manifest，固定上游commit、原始相对路径/hash及许可证据；生成文件记录importer/data版本。不能拿当前上游LICENSE替代当时输入证据。
- **回归：** 同输入可复现、ID稳定、内容版本变化可查、所有封面有来源、许可信息可追溯；本轮不重新导入。

## 8. 全功能回归矩阵

PASS仅表示所列静态/夹具层通过；所有收费服务与原生真机链另列UNVERIFIED。

| 场景 | 状态 | 证据/限制 |
|---|---|---|
| 新装欢迎/跳过建档/旧用户进入首页 | PASS | startup与UI测试 |
| 基础输入范围、NaN、单位拒绝、老精度保留 | PASS | health/profile-wizard/onboarding-ruler测试 |
| 特殊/未知适用性经UI保存仍受保护 | FAIL | P1-02 |
| 维持/减脂/增重、BMI分档、下限与宏量换算 | PASS | 领域/仓储测试；非临床准确性验收 |
| 确认目标、重复确认、旧v1快照 | PASS | health与历史证据测试 |
| 28天复核提示/回拨保护 | PASS | 现有规则测试；保持原目标UI未接入 |
| 独立体重记录/趋势、AI日报、数据备份导出 | N/A | 当前无生产功能 |
| 相机/相册→私有存储→任务→假AI→快照 | PASS | Node flows与UI-to-queue集成 |
| Android实际拍照/系统选图/EXIF/GPS剥离 | UNVERIFIED | 未连接设备或导出用户照片 |
| 多张照片逐次追加、相同食物允许重复 | PASS | append-photo、attribution与UI测试；ACCEPTED |
| 同clientOpId重放只创建一次 | PASS | 唯一约束与flows测试 |
| 单图纠正说明进入请求（历史P1-01） | PASS | recognition-p1-fix:63 |
| 连续纠正互不污染/空说明/多图只发所选 | PASS | recognition-p1-fix与UI集成 |
| 纠正失败保留原营养/比例 | PASS | intake-carryover / recognition-p1-fix |
| 同名唯一食物继承¼/½ | PASS | intake-carryover |
| 同一食物改名后保留/提示比例变化 | FAIL | P1-01临时库复现 |
| A执行中提交B | PASS | recognition-p1-fix:161与UI-to-queue:92 |
| 三任务FIFO | PASS | recognition-p1-fix:185 |
| 同jobId重复触发 | PASS | PromiseMap与夹具请求计数 |
| A失败/抛错，B继续 | PASS | recognition-p1-fix:202、232 |
| 删除/暂停Key，排队不发送 | PASS | keySetup、queue安全测试 |
| 任务排队时删餐/取消 | PASS | flows、batch-delete、recognition-p1-fix:293 |
| 清理数据期间禁止识别/推荐 | PASS | maintenance-lock、clear-data、recipe-assistant |
| 超时/网络异常/未知送达不自动重试 | PASS | flows、recognition-p1-fix:259 |
| 完成后立即主动重试 | PASS | recognition-p1-fix:220 |
| 冷启动/网络恢复只本地恢复 | PASS | UI localOnly接线及队列测试 |
| Android系统真实杀进程恢复 | UNVERIFIED | 仅模拟数据库/进程边界，未运行仪器测试 |
| 非JSON/缺字段/截断/过大响应 | PASS | client/domain/portion测试；未测服务端全部输出分布 |
| Key存取/替换失败/已验证绑定 | PASS | 内存SecretStorage测试；Keystore真机另验 |
| 真实DeepSeek模型、响应延迟与费用 | UNVERIFIED | 用户禁止真实请求 |
| schema v1–v11迁移/回滚/幂等 | PASS | Node SQLite迁移及业务测试 |
| 真实历史设备覆盖升级/磁盘满/数据库损坏 | UNVERIFIED | 未操作用户库、不安装APK |
| 删除后任务文本、缩略图/孤儿恢复 | PASS | retention/privacy/photo测试；真实文件编解码另验 |
| 日期04:00、固定时区、改日/餐次与汇总 | PASS | 时间与记录相关测试 |
| 首页/饮食/详情同快照及旧结果保留 | PASS | dashboard、meal-completion等测试 |
| 过去日期使用当时目标还是当前目标 | UNVERIFIED | 当前使用最新计划，产品语义待核对 |
| 离线食谱查名/类别/ID | PASS | recipes-data与UI测试 |
| 321条数据/封面/结构非空 | PASS | 全量结构校验及APK封面哈希 |
| 所有321条做法与原料语义正确 | UNVERIFIED | 已发现P2-02，未逐条权威校验 |
| 无酒精请求过滤酒类 | FAIL | P2-01本地解析器复现 |
| 推荐未知ID/缺理由/去重/最大3项 | PASS | recipe-assistant / recipes-data |
| 推荐多轮/关闭清除/失败不自动重试 | PASS | recipe助手及UI测试 |
| APK版本/包名/ABI/签名 | PASS | 本轮独立读取现有APK |
| APK生产诊断隔离 | PASS | 当前源Bundle守卫；APK完整字节码隔离未重做全部规则 |
| Release最小权限 | FAIL | P2-03 |
| 减少动画/大字/TalkBack/键盘/返回/帧率真机 | UNVERIFIED | 代码与部分UI断言通过不足以证明设备体验 |

## 9. 自动化测试

环境：macOS本地，Node v24.22.1；实际安装Expo58.0.25、React19.3.0、RN0.88.1、TS6.0.3、Jest30.5.2、expo-sqlite58.0.15。package范围Expo~58.0.22；不能把声明下限58.0.22当成实际安装值。锁文件SHA256：`e513b6e26d1f010592fb333935e95c36e51ad4203cde9b3b9424e64e1d0077bb`。

| 真实命令（cwd=health-ai-app，Git命令cwd=根） | 结果 |
|---|---|
| npm run typecheck | PASS，0诊断 |
| npm run lint | PASS，0诊断；未使用--fix |
| npm run audit | PASS，Features/Persistence边界及生产替换 |
| npm test | 690tests；688pass、0fail、2skip、0cancelled、16suites |
| npm run test:ui | 35suites PASS；339tests PASS、0fail、0snapshots |
| npm run scan:secrets | PASS，420files；未输出匹配内容/任何用户凭据 |
| npm run audit:bundle | PASS；只导出JS到临时目录，未构建APK；Android1332modules、JS2,911,003bytes |
| npm audit --json --ignore-scripts | 首次DNS失败，不能作0漏洞证明 |
| npm audit --json --ignore-scripts --cache /tmp/qingshi-audit-npm-cache | 重试成功，registry审计total0漏洞；1319依赖计数（npm口径） |
| EXPO_NO_DOTENV=1 EXPO_OFFLINE=1 npm run deps:check | 未通过；离线警告，11项推荐版本偏差，详下 |
| npm run verify:apk -- preview 95cbcc36ff96c64d8de510919cd12c639a759107 artifacts/轻食记-0.3.27-vc43-release-arm64.apk | PASS；只核声明，不核源码来源/签名 |
| apkanalyzer manifest print <现有APK> | 成功，独立检查权限/元数据 |
| apksigner verify --verbose --print-certs <现有APK> | PASS，v2签名；与0.3.16证书一致 |
| hermesc -dump-bytecode <临时提取HBC> | 成功，HBCv99，321/321目录ID可见；非重新编译 |
| git diff --check | 初始与结束检查通过 |
| 临时Node/SQLite反例及Python数据/APK哈希 | P1比例48.75→195、P1scope unsupported→eligible；酒类过滤反例；321条与封面检查 |

测试/导出设置EXPO_NO_DOTENV=1、EXPO_OFFLINE=1；Node/Jest/反例运行另注入下述临时preload（未改仓库）：

```js
const deny = () => { throw new Error('AUDIT: real network disabled'); };
globalThis.fetch = deny;
for (const n of ['node:http', 'node:https']) {
  const m = require(n); m.request = deny; m.get = deny;
}
require('node:net').Socket.prototype.connect = deny;
```

通过NODE_OPTIONS传入；fakeFetch仍可注入业务接口，真实网络失败。临时数据库在os.tmpdir新建；清理只针对测试mkdtemp目录。没有执行可能删除/覆盖食谱数据的import-recipes、去底脚本、历史导出脚本，没有执行start/android/eas build/install。未执行instrumentation/Gradle。安全扫描仅仓库文件，不访问设备SecureStore。测试运行文件不等于逐个测试体人工全审。

两个顶层skip为single-request-mode.test.ts的`P2-1 budget fixture`与`FIX2 replay fixture`，由环境变量REMEDIATION_CONSENT_FIXTURE控制；父测试会以不同flag启动子进程执行并断言pass1。因此不是直接跳过两项核心能力，但顶层统计仍如实保留2skip，不能改称690全绿。

测试质量：仓储用node:sqlite真实事务，有触发器模拟失败、请求次数与并发顺序断言，UI-to-queue保留真实页面/调度/仓储，优于纯快照。原生图像操作、文件权限、网络与SecureStore被mock，无法验证设备行为。source-anchors/profile-wizard等存在源码正则断言：甚至锁住healthScope='general'错误边界，绿灯不能证明产品逻辑正确。没有业务分支覆盖率报告，不虚报覆盖百分比。

Expo离线检查11项偏差：crypto58.0.7→~58.0.8；dev-client58.0.18→~58.0.20；font58.0.11→~58.0.12；haptics58.0.7→~58.0.8；media-library58.0.13→~58.0.14；network58.0.4→~58.0.5；secure-store58.0.2→~58.0.3；splash-screen58.0.12→~58.0.14；sqlite58.0.15→~58.0.17；status-bar58.0.4→~58.0.5；safe-area-context5.10.1→~5.11.1。**LIKELY存在版本对齐技术债，但未证实这些偏差造成具体运行故障；不计入已确认缺陷。** npm漏洞0也不证明原生Maven依赖无CVE，没有进行完整Maven漏洞扫描。

### 可复现的最小离线反例

在health-ai-app目录运行Node（不需要真实Key）：

```js
import {planIntakeCarryover} from './src/domain/meals/intakeCarryover.ts';
import {RECIPES} from './src/domain/recipes/catalog.ts';
import {alcoholAllowed, parseRecommendation} from './src/domain/recipes/recommendation.ts';
import {structureRecipe} from './src/domain/recipes/structure.ts';
import {assessHealth} from './src/domain/health/nutritionPlan.ts';
console.log(planIntakeCarryover([
  {display_name:'米饭',intake_ratio:0.25,source_photo_id:'p'}
], ['白米饭'], 'p')); // {ratios:[1],warnings:[]}
const drink=RECIPES.find(r=>r.name==='长岛冰茶');
console.log(alcoholAllowed(drink,['不要酒，推荐无酒精饮料'])); // true
console.log(parseRecommendation(JSON.stringify({reply:'清爽',recommendations:[
  {id:drink.id,reason:'示例理由'}
]}), ['不要酒，推荐无酒精饮料'])); // 酒类pick仍存在
const r=RECIPES.find(r=>r.name==='农家一碗香');
console.log(structureRecipe(r.tutorial,r.name).ingredients); // 无鸡蛋
const p={age:30,heightCm:165,weightKg:60,sex:'female',activity:'moderate',goal:'lose',healthScope:'special'};
console.log(assessHealth(p).kind,assessHealth({...p,healthScope:'general'}).kind);
// unsupported eligible；UI fill原样执行同类覆盖
```

用`node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --input-type=module`执行上述文本。完整比例用例复现步骤已在P1-01记录；临时夹具makeEnv、writeFakePhoto、okCompletion位于__tests__/helpers/nodeAdapters.ts，生成假图/临时库后按submitPhoto→runPendingJobs(targetJobId)→setFoodIntake→queueMealCorrection→runPendingJobs→loadDashboard执行。本轮输出为`before:48.75,after:195,factor:4,ratioCarryover:null,fakeRequests:2`，未修改任何测试文件。

## 10. APK 和发布评估

找到0.3.27现有APK：`health-ai-app/artifacts/轻食记-0.3.27-vc43-release-arm64.apk`。

- SHA256：`de851ee447c87c7f59dfd236e15e40c5fd05f3c357acc44dda542210ee92b261`。
- 包名com.aihealth.mvp，versionName0.3.27，versionCode43，preview，singleRequest=false；arm64-v8a唯一ABI；HBC v99，bundle2,951,020bytes。
- compileSdk37、targetSdk36、minSdk24；没有debuggable=true声明，allowBackup=false、dataExtractionRules存在、无sharedUserId；updates.ENABLED=false。
- 签名v2有效，RSA2048；证书SHA256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`，本轮同样读取0.3.16旧APK确认一致。包名一致、vc递增支持覆盖安装的必要条件；实际安装升级仍UNVERIFIED，未推断已覆盖成功。
- Manifest含CAMERA、INTERNET、相册照片/旧存储只读权限、网络状态、VIBRATE、BIOMETRIC/FINGERPRINT、SYSTEM_ALERT_WINDOW等；无RECORD_AUDIO/READ_MEDIA_VIDEO/AUDIO/WRITE_EXTERNAL_STORAGE。不必要悬浮窗权限见P2-03。provider均按私有用途检查；ProfileInstallReceiver有系统DUMP权限，不将exported=true孤立误判为公开任意执行。
- APK与当前HEAD生产路径无diff；嵌入SHA为较早构建提交，后续记录构建/文档变更不等于生产包过期。未独立重建、没有可信构建输入归档，来源严格证明UNVERIFIED。
- 封面321/321按SHA256在APK的WebP集合找到；全部菜谱ID在反汇编中找到；未独立逐条恢复教程数据结构。源Bundle导出证明当前代码可打包且四个替换模块存在，不能证明APK内所有Java/Kotlin调试符号均被剥除。

真机尚未验证：启动耗时/帧率/内存、权限拒绝与有限相册、真实EXIF剥离、超大HEIC、杀进程、磁盘满、历史真实库升级、2倍字体/TalkBack、键盘/返回与最新转场，以及真实AI服务（最后一项本轮明确禁止）。本轮没有构建或安装任何包。

## 11. 修复优先级

1. **发布前必须解决：** P1-01摄入比例丢失提示/继承边界；P1-02适用性字段覆盖。补充真实页面行为回归并重新验收。
2. **下一轮应该修复：** P2-01酒精否定/最新需求优先；P2-02食谱用料一致性；P2-03Release权限收敛。对照离线Expo版本偏差查官方兼容表并在另轮任务评估，不能为了类型/审计通过直接升级全部包。
3. **可以暂缓：** P3-01提示词紧凑表达与真实usage采样；P3-02原生历史ID集合上限；P3-03食谱数据来源manifest。没有真实数据证明性能故障的建议不升级到P1。
4. **已接受产品设计：** BYOK/本地食谱、无整体AI授权系统、无逐次识别确认；跨照片同名菜可重复计入；单任务不能重复执行；默认不要求人工逐项输入食材；用户主动重试可能重复收费并有说明。
5. **未来云端化再考虑：** 云端数据版本分发、检索服务、集中费用/授权策略；当前不实现、不以未采用RAG扣分。

附加待核对而非已确认新缺陷：多图纠正文案仍称预览确认；历史日期用当前目标的产品语义；28天“保持原目标”仓储能力未接UI；真实Maven依赖漏洞与Expo版本对齐；图像/原生性能。它们均未混入8项计数。

## 12. 最终审计意见

| 问题 | 审计回答 |
|---|---|
| 目前代码足够稳定吗？ | 识别持久化/队列主干有较强自动化保障；存在两项P1，不能作无条件稳定发布结论。 |
| 哪些影响正常使用？ | 改名重识别可能改变摄入；建档可能覆盖适用性；无酒精需求可能放行酒类；个别食谱缺原料。 |
| 哪些可能损坏数据？ | 未确认数据库结构损坏/记录丢失链；P1-01改变当前营养语义，P1-02保存时改变健康适用性字段；历史快照/旧记录并未物理删除。 |
| 当前营养计算可信？ | 份量缩放、汇总、部分参考与目标算术可复现；照片营养仍是模型估算，不能当成实测，比例缺口需先修。 |
| 本地食谱真正发挥作用？ | 是：离线浏览/分类/搜索/做法与AI推荐白名单；不是拍照营养数据库，不参与321道菜的营养匹配。 |
| 明显Token浪费？ | 推荐每轮固定全目录开销已确认，闲聊也带；计费Token/缓存节约未实测。照片识别不会携带321道菜。 |
| AI费用风险？ | 未发现当前UI自动补发/失控请求；主动识别、Key测试、推荐及用户重试均可能收费。超时不等于未计费，delivery_uncertain正确阻止自动重放。 |
| 可以继续使用0.3.27？ | 可继续受限内部体验；对营养目标/重新识别后的比例不能无条件信任；正式发布验收FAIL，优先解决两项P1。无需因本报告清除数据或重装。 |
| 优先5项？ | P1-01比例、P1-02适用性、P2-01酒类过滤、P2-02用料一致性、P2-03正式包权限。 |

本报告完成后停止；没有自动进入修复阶段。


## 附录 A：审计范围、逐模块状态与完整项目清单

本次183个src文件：FULL 174、PARTIAL 6、N/A 3、NOT REVIEWED 0。FULL表示静态逻辑审查或明确标明的机器全量校验；不声称321份做法都经人工事实审查。PARTIAL的6个文件及N/A的3个内部页面均在下表明确标注。截图/历史文档未全部逐一阅读，不能将本报告称为100%人工逐行审查。

清单来自审计前`git ls-files -z`，含838个Git跟踪文件。依赖安装树node_modules、Git对象与工具缓存按生成/第三方树登记，不把其中上万文件计入自有源码人工审查。忽略但实际存在的项目文件另列；无论是否跟踪，实际用户数据库/密钥内容均未读取。

| 模块 | 文件数 | FULL | PARTIAL | NOT REVIEWED | N/A |
|---|---:|---:|---:|---:|---:|
| app | 21 | 21 | 0 | 0 | 0 |
| application | 22 | 22 | 0 | 0 | 0 |
| assets | 327 | 321 | 6 | 0 | 0 |
| bootstrap | 1 | 1 | 0 | 0 | 0 |
| build-plugins | 5 | 5 | 0 | 0 | 0 |
| config | 2 | 2 | 0 | 0 | 0 |
| configuration | 12 | 12 | 0 | 0 | 0 |
| docs-evidence-other | 157 | 0 | 4 | 153 | 0 |
| domain/dashboard | 1 | 1 | 0 | 0 | 0 |
| domain/health | 4 | 4 | 0 | 0 | 0 |
| domain/jobs | 1 | 1 | 0 | 0 | 0 |
| domain/meals | 7 | 7 | 0 | 0 | 0 |
| domain/photos | 1 | 1 | 0 | 0 | 0 |
| domain/recipes | 7 | 5 | 2 | 0 | 0 |
| domain/recognition | 5 | 5 | 0 | 0 | 0 |
| domain/time | 3 | 3 | 0 | 0 | 0 |
| features/ai | 1 | 1 | 0 | 0 | 0 |
| features/dashboard | 3 | 2 | 1 | 0 | 0 |
| features/health | 8 | 8 | 0 | 0 | 0 |
| features/internal | 1 | 0 | 0 | 0 | 1 |
| features/internalDisabled.tsx | 1 | 1 | 0 | 0 | 0 |
| features/me | 4 | 4 | 0 | 0 | 0 |
| features/meals | 12 | 11 | 1 | 0 | 0 |
| features/nativeTest | 1 | 0 | 0 | 0 | 1 |
| features/nativeTestDisabled.tsx | 1 | 1 | 0 | 0 | 0 |
| features/photoTemp | 3 | 2 | 0 | 0 | 1 |
| features/recipes | 7 | 6 | 1 | 0 | 0 |
| features/records | 8 | 8 | 0 | 0 | 0 |
| infrastructure/config | 1 | 1 | 0 | 0 | 0 |
| infrastructure/deepseek | 10 | 10 | 0 | 0 | 0 |
| infrastructure/logging | 2 | 2 | 0 | 0 | 0 |
| infrastructure/maintenanceLock.ts | 1 | 1 | 0 | 0 | 0 |
| infrastructure/persistence | 18 | 18 | 0 | 0 | 0 |
| infrastructure/photos | 5 | 5 | 0 | 0 | 0 |
| infrastructure/secrets | 2 | 2 | 0 | 0 | 0 |
| native-modules | 24 | 17 | 7 | 0 | 0 |
| scripts | 8 | 7 | 1 | 0 | 0 |
| tests | 117 | 2 | 115 | 0 | 0 |
| ui/moonlight | 6 | 5 | 1 | 0 | 0 |
| ui/navigation | 2 | 2 | 0 | 0 | 0 |
| ui/qingshi | 10 | 10 | 0 | 0 | 0 |
| utils | 1 | 1 | 0 | 0 | 0 |
| vendor | 5 | 0 | 5 | 0 | 0 |

### A.1 跟踪文件逐项清单

| 文件（相对仓库根） | 审查状态 | 实际检查 / 未覆盖部分 |
|---|---|---|
| `.claude/launch.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `.easignore` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `.gitignore` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `.workbuddy/memory/2026-11-04.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `.workbuddy/memory/2026-11-05.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `AI健康管理App_MVP1.0_完整PRD_v3.4.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `AI健康管理App_MVP1.0_技术设计_v1.1.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `CLAUDE.md` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `README.md` | PARTIAL | 当前相关章节已读；历史全部记录未逐行复核 |
| `docs/DESIGN.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/SCREEN_SPEC.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/ai-button-2026-11-11/01-首页-AI按钮.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/ai-button-2026-11-11/02-按钮放大.png` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/ai-button-2026-11-11/03-眨眼瞬间.png` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/ai-button-2026-11-11/04-按下.png` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/ai-button-2026-11-11/05-AI面板-圆章与发送钮.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/01-首页-AI光球.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/02-AI面板-打开.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/03-AI面板-可发送.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/04-AI面板-推荐结果.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/05-米粥-具体用量与步骤.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/06-小酥肉-分组.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/07-蜂蜜面包-分组与可选.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/08-小炒鸡肝-份量与括号清理.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/09-咖啡椰奶冻-时长与可选.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/10-农家一碗香-时长标签.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-round2-2026-11-11/11-荞麦面-去购买建议.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/01-首页列表.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/02-搜索菜名.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/03-类别筛选.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/04-搜索无结果.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/05-教程详情-顶部.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/06-教程详情-操作步骤.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/07-教程详情-表格与引用.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/08-AI面板-初始与发送说明.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/09-AI面板-推荐结果.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/10-AI面板-连续追问.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/11-从详情返回-面板与对话保留.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/12-AI面板-未配置密钥.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/13-AI面板-网络失败.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/14-AI面板-等待回复.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/15-关闭面板后对话已清除.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-screenshots/16-AI面板-无可靠结果.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/01-首页-去底白卡.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/02-搜索聚焦与取消.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/03-详情-首屏与用料.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/04-详情-还需准备.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/05-详情-步骤与顶栏.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/06-详情-分组步骤.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/07-详情-小贴士.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/08-详情-表格.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/09-AI面板-打开.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/10-AI面板-示例填入.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/11-AI面板-推荐结果.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/recipes-ui-polish-2026-11-11/12-AI面板-未配置密钥.jpg` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/ui-polish-2026-11-10/before-after-2.png` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/ui-polish-2026-11-10/before-after.png` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/design/食谱用料清理对照.html` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/reports/AI_REQUEST_SAFETY_HISTORY.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/reports/ANDROID_APK_INDEX.md` | PARTIAL | 当前相关章节已读；历史全部记录未逐行复核 |
| `docs/reports/ANDROID_RELEASE_HISTORY.md` | PARTIAL | 当前相关章节已读；历史全部记录未逐行复核 |
| `docs/reports/ARCHITECTURE_HISTORY.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/reports/CODE_REVIEW_2026-11-12.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/reports/CODE_REVIEW_FIX_PLAN.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/reports/ENGINEERING_REVIEW_HISTORY.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/reports/FEATURE_DELIVERY_HISTORY.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/reports/FOOD_100_DATASET_PREPARATION.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/reports/PRODUCT_BASELINE.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/reports/PROJECT_HISTORY_SUMMARY.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/reports/REPORT_INDEX.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `docs/ui-implementation/check_archive.py` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/.easignore` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/.gitignore` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/App.tsx` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/__tests__/ai-insights.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ai-key-presentation.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/album-backfill.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/album-thumbnail.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/android-data-extraction.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/app-lifecycle-refresh.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/app-storage-isolation.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/append-photo.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/architecture-audit.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/audit-p3.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/backfill-consent-gate.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/batch-delete.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/bmi.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/calendar-day-circle.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/camera-frame.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/camera-policy.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/clear-data.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/dashboard-meal.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/dashboard.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/date-floor.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/deepseek.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/dependency-security.test.ts` | FULL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/diet-presentation.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/domain.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/excluded-evidence.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/flows.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/food-attribution.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/food-display.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/food-items-batch-insert.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/health.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/helpers/legacyMealAppend.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/helpers/nodeAdapters.ts` | FULL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/helpers/sourceSection.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/hex.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/historical-evidence.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/home-date.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/home-navigation.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/home-snapshot.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/intake-carryover.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/job-key-prefixes.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/keySetup.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/legacy-append.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/legacy-replace-jobs.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/local-recovery.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/maintenance-lock.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/meal-append-use-cases.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/meal-date-edit.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/meal-detail-reader.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/meal-edit-local-only.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/meal-editing.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/meal-retention.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/meal-task-privacy.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/multi-photo-review.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/native-config.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/native-test-build.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/nutrition-flow.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/onboarding-ruler.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/perf-baseline.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/persistence.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/photo-capture-time.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/photo-cleanup.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/photo-submit-guards.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/photo-temp-prototype-isolation.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/portion-estimation.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/preview-integration.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/profile-navigation.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/profile-wizard.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/queue-authorization-audit.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/queue-cost-consent.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/queue-credit-refund.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/queue-heartbeat.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/recipe-assistant.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/recipe-structure.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/recipes-data.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/recognition-contract.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/recognition-p1-fix.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/recognition-p1-second-review.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/records-data-lifecycle.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/records-data-source.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/retake-recovery.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/router-dispatch.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/secrets.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/settings-navigation.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/single-request-mode.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/source-anchors.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/source-v6.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/startup-appearance.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/startup-state.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui-presentation.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/ai-key-confirmations.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/backfill-calendar.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/calendar-coloring.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/calorie-copy.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/clear-data.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/critical-components.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/health-profile.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/home-date.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/me-settings.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/meal-append-authorization.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/meal-append-consent-e2e.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/meal-completion-app.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/meal-consent-scope.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/meal-edit-route.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/meal-result-slot.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/photo-append-unmount.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/premium-ui.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/recipes.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/recognition-ui-to-queue.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/records-batch-delete-app.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/records-batch-delete.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/records-camera.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/records-injection.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/router-health-planning.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/startup-screen.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/ui/target-confirmation-actions.test.tsx` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/wave1-guards.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/__tests__/wave1.test.ts` | PARTIAL | 自动化执行/调用链检查；测试体仅重点样本人工审查 |
| `health-ai-app/app.config.cjs` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/app.json` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/assets/brand/background.png` | PARTIAL | 引用/打包检查；未逐图视觉核对 |
| `health-ai-app/assets/brand/foreground.png` | PARTIAL | 引用/打包检查；未逐图视觉核对 |
| `health-ai-app/assets/brand/icon.png` | PARTIAL | 引用/打包检查；未逐图视觉核对 |
| `health-ai-app/assets/brand/monochrome.png` | PARTIAL | 引用/打包检查；未逐图视觉核对 |
| `health-ai-app/assets/brand/splash-icon.png` | PARTIAL | 引用/打包检查；未逐图视觉核对 |
| `health-ai-app/assets/brand/startup.json` | PARTIAL | 引用/打包检查；未逐图视觉核对 |
| `health-ai-app/assets/recipes/r008237b0.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r00cb3985.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r01dbe43f.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r03559d96.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r050a9b5c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r054c8048.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r06da3ffc.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r08b74270.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r09743675.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r0a288195.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r0a47f582.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r0a5dbe21.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r0ae874c8.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r0b90403d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r0e834b1a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r0e861366.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r0e8f62ba.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r0fefb0d0.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r10b377bd.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r10f20caa.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r11df15b1.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r12211bc9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1347e2c2.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r14e492b7.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1567a88f.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r18312660.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r187ad485.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r19f0f2e9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1a44944a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1a8ee3d9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1a994fd3.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1b98d9c2.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1ce3045e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1d0f6da4.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1d7ae688.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1eacc424.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r1fa18318.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r21677323.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r21ee1e4b.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r22384712.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r22b7bbb1.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r236724b6.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r246f1133.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r24d1e7a8.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r25d606e6.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r2774624e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r281d4487.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r29c73adc.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r2a045eef.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r2a4514dd.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r2af81421.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r2c5149f6.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r2c83c1a4.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r2e6eae5a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r2e7123ca.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r2e75b679.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r2f541e67.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r31295a5d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r34ead67e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r367f32c5.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r37bcb8a8.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r37f0f4c9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r38174529.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r384fd9af.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r388ebeab.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r393371cd.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r3a35d601.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r3ad53dcb.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r3cce2119.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r3d1fad00.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r3e29cf16.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r3e4c388e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r3eacc4af.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r3eca0aeb.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r405345dc.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r40ce7a6c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4177a502.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4220a54e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r42339891.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r426663a9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r42cdc85d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r42f3f71c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r43224a6e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r44a4297a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4771ff03.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4868fa8a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4905596d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4a302c52.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4a73010b.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4bd3eb5e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4c3b158d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4d6cdc24.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4d887aeb.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4df3ef20.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r4ed9df1d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r50873799.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r50d60bfa.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r529ea7a9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r529eb3e9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5333505f.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r534c6dce.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r534ccd70.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r53d4d572.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r548c1038.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r54de563a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r557a0007.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r576485b3.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r584bb6e1.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r58d6ca33.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r58dce3c0.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r597756b8.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r59c05bb3.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r59fbd751.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5a00a420.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5a0c1896.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5a8f0027.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5ad57a83.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5b0e0f6e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5ba1ea77.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5d390458.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5ee5cfd9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5f3f1a89.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5f42688b.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r5f585c13.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r602db321.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r60562056.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r60d02133.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r611fdcf0.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r63c52767.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r64285b98.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r64cbe4ad.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r66a31d67.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r6795fe94.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r67d2f214.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r6816872d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r6d3b9d5c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r6d42bf96.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r6df3317b.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r6f57272e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r72309935.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r73cdda27.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r74730b07.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r76830b0e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r76d15eb6.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r76de67df.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r76e11bc1.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r781cbb8c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r78efb4bc.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r78efee01.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r790aeb55.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r7a2ba766.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r7bb0407c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r7d755806.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r7e173eb2.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r7f49828e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r7fcd0a58.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r81f89f80.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r82e16bc1.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8302fa7a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r83f5faa5.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r85d00db6.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r86763d40.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r86b91445.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r87072fdb.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r871a6c3c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r878280e9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r87cb9997.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8a2b7d87.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8a39e22c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8b4ebc01.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8b7edc35.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8cb6035f.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8cb6224e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8e6b5f93.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8eef0fdb.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8f5b3c33.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8f8f2e03.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r8f983c1a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r9307ca7c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r932f154c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r9389d29b.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r938b0eab.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r93ee7ae9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r9418cba2.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r945ad053.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r963794bb.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r974631c3.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r986c83ca.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r98ee0c6a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r9a5c5db1.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r9b0b303e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r9c11e482.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r9e069541.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r9ee07b80.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/r9f139e8f.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ra0622a83.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ra0a566b0.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ra0be5e36.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ra2613d7e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ra2b8f469.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ra475e9dd.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ra551f321.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ra5f885d6.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ra94e3df5.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ra94f2618.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rab25cab5.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rabf9e0aa.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rac85bda4.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rae37db2d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rae643d42.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/raebb7157.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb003846c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb088a0d1.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb149e941.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb23ce093.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb38d2d08.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb3bd267c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb4691c7a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb5185561.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb6a03999.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb6f840c5.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb798f8fb.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb85991c2.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb8ed2b83.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb98a83db.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb9959305.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb9c6d1e4.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rb9d764f3.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rba266807.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rbae396af.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rbb2f098a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rbb545f99.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rbc6f6123.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rbc8897ba.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rbef8fcc4.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rbfac60fb.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc08a0451.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc09745d9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc097a771.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc0a893f9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc0d2855b.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc1e6c591.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc277b7d0.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc3422d10.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc362387d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc3f0d67e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc3f67868.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc4685457.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc474dd65.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc5e4d218.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc7005f95.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc8082abf.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc9ba6cfa.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc9c5f339.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rc9dcfd9d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rcae27631.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rcaf85a18.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rcd4ef5bf.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rce8b6bdc.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rceb83b49.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rcf347270.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rcff05170.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd0921ad2.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd207a044.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd2451be0.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd24ba476.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd56a5e0b.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd6bc2662.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd6d6c986.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd72c1cd7.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd74ec646.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd755610c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd7f7e57a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd831d15b.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd86abfe7.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd90a32c7.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd9f333b5.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rd9faeff0.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rdb18bec0.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rdedb00dc.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rdf49a285.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rdf4c16b7.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rdf6a5e52.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rdf727e8e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re0669f3e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re0773203.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re0e5fc48.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re1a335b3.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re206ce2e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re29c1700.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re2fc3e9e.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re3cf686b.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re3ea1f87.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re46db9a9.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re5a801e4.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re5e8d134.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re5f67d0f.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re6bffc5b.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re8af74d4.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/re94eca89.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rea6f835f.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/reb851c81.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/recc2f1f6.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/red92fd44.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ref0f72ba.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ref0fdcd5.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/ref9cf9d5.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rf1fca68a.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rf34e3394.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rf3a8a32f.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rf41bd790.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rf4917a9d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rf4a2234c.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rf5489fc8.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rf54aea3d.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rf61d3a30.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rf8e54c41.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rfd5fe175.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rfea7f699.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rfed468a2.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/assets/recipes/rff9113fd.webp` | FULL | 内容SHA256与APK逐张比较；图片艺术/菜品真实性未鉴定 |
| `health-ai-app/docs/integration-021/apk-audit.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/apk-bundle-audit.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/archive-audit.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/archive-inspect.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/audit_apk.py` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/audit_certificate.py` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/audit_dex.py` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/build-log-0.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/build-log-0.raw` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/build-metadata.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/certificate-audit.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/dex-audit.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/download-check.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/evidence-sha256.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/expo-autolinking.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/expo-dependencies.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/expo-doctor.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/react-native-autolinking.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/integration-021/verify.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test-archive-audit.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/apk-audit.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/audit_apk.py` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/audit_dex.py` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0-snapshot2.br` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0-snapshot2.br.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0-snapshot3.br` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0-snapshot3.br.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0-snapshot4.br` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0-snapshot4.br.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0-snapshot5.br` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0-snapshot5.br.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0-snapshot6.br` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0-snapshot6.br.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-256fb26b-e461-4b32-abd6-7040a289c1ae-0.log.br` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/build-metadata.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/dex-registration-audit.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/native-test/evidence-sha256.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/native-config/source-audit.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/nutrition-method.md` | PARTIAL | 当前相关章节已读；历史全部记录未逐行复核 |
| `health-ai-app/docs/releases/local023/apk-metadata.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/apk-signature.txt` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/audit-production.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/autolink-verify.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/build-first-failed.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/build-input-check.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/build-success.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/cloud-build-cancelled.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/expo-check.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/expo-doctor.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/generated-native-manifest.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/gradle-version.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/old-apk-signature.txt` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/release-evidence.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/source-manifest.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/source-snapshot.tar` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/verify.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/workspace-before-build-status.txt` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/local023/workspace-before-build.patch` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/apk-day.png` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/apk-drawable-paths.txt` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/apk-launch-manifest-check.txt` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/apk-launch-resources.txt` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/apk-night.png` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/apk-signature.txt` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/audit-production.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/autolink.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/build-success.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/build-superseded.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/expo-check.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/expo-doctor.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/generated-native/check.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/generated-native/drawable-night-xxxhdpi.png` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/generated-native/drawable-xxxhdpi.png` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/generated-native/values-colors.xml` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/generated-native/values-night-colors.xml` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/generated-native/values-styles.xml` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/metadata.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/source-manifest.json` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/source-snapshot.tar` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/verify.log` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/workspace-status.txt` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/releases/splash-cream-023/workspace.patch` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/docs/reports/apk-1-arm64-internal-build.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |
| `health-ai-app/eas.json` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/eslint.config.js` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/index.ts` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/jest.config.cjs` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/metro.config.js` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/modules/native-config/android/build.gradle` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/native-config/android/src/main/AndroidManifest.xml` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/native-config/android/src/main/java/expo/modules/nativeconfig/NativeConfigModule.kt` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/native-config/android/src/main/java/expo/modules/nativeconfig/NativeConfigPackage.kt` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/native-config/android/src/main/java/expo/modules/nativeconfig/NativeConfigState.kt` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/native-config/expo-module.config.json` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/native-config/index.ts` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/native-config/package.json` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/photo-temp/android/build.gradle` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/photo-temp/android/consumer-rules.pro` | PARTIAL | 原生测试/规则存在性与执行安全性检查；未执行仪器测试 |
| `health-ai-app/modules/photo-temp/android/src/androidTest/AndroidManifest.xml` | PARTIAL | 原生测试/规则存在性与执行安全性检查；未执行仪器测试 |
| `health-ai-app/modules/photo-temp/android/src/androidTest/java/expo/modules/phototemp/PhotoTempProcessKillRecoveryTest.kt` | PARTIAL | 原生测试/规则存在性与执行安全性检查；未执行仪器测试 |
| `health-ai-app/modules/photo-temp/android/src/androidTest/java/expo/modules/phototemp/PhotoTempProcessKillWindowTest.kt` | PARTIAL | 原生测试/规则存在性与执行安全性检查；未执行仪器测试 |
| `health-ai-app/modules/photo-temp/android/src/androidTest/java/expo/modules/phototemp/PhotoTempStoreTest.kt` | PARTIAL | 原生测试/规则存在性与执行安全性检查；未执行仪器测试 |
| `health-ai-app/modules/photo-temp/android/src/androidTest/res/xml/photo_fixture_paths.xml` | PARTIAL | 原生测试/规则存在性与执行安全性检查；未执行仪器测试 |
| `health-ai-app/modules/photo-temp/android/src/main/AndroidManifest.xml` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoPickerContract.kt` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempModels.kt` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempModule.kt` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempStore.kt` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/photo-temp/android/src/test/java/expo/modules/phototemp/PhotoTempStoreJvmTest.kt` | PARTIAL | 原生测试/规则存在性与执行安全性检查；未执行仪器测试 |
| `health-ai-app/modules/photo-temp/expo-module.config.json` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/photo-temp/index.ts` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/modules/photo-temp/package.json` | FULL | 原生主代码/bridge/配置静态审查；未运行Gradle |
| `health-ai-app/package-lock.json` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/package.json` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/plugins/androidBuildProfile.cjs` | FULL | 原生配置插件静态审查 |
| `health-ai-app/plugins/withAndroidBuildMetadata.cjs` | FULL | 原生配置插件静态审查 |
| `health-ai-app/plugins/withAndroidBuildSize.cjs` | FULL | 原生配置插件静态审查 |
| `health-ai-app/plugins/withAndroidDataExtractionRules.cjs` | FULL | 原生配置插件静态审查 |
| `health-ai-app/plugins/withAndroidStartupTheme.cjs` | FULL | 原生配置插件静态审查 |
| `health-ai-app/scripts/architecture-audit.ts` | FULL | 静态检查；仅安全审计入口实际运行，转换/性能/导出未执行 |
| `health-ai-app/scripts/audit-production-bundle.ts` | FULL | 静态检查；仅安全审计入口实际运行，转换/性能/导出未执行 |
| `health-ai-app/scripts/cutout-recipe-covers.py` | FULL | 静态检查；仅安全审计入口实际运行，转换/性能/导出未执行 |
| `health-ai-app/scripts/export-preview-source.py` | FULL | 静态检查；仅安全审计入口实际运行，转换/性能/导出未执行 |
| `health-ai-app/scripts/import-recipes.ts` | FULL | 静态检查；仅安全审计入口实际运行，转换/性能/导出未执行 |
| `health-ai-app/scripts/perf/frame-probe.mjs` | PARTIAL | 静态检查；仅安全审计入口实际运行，转换/性能/导出未执行 |
| `health-ai-app/scripts/scan-secrets.js` | FULL | 静态检查；仅安全审计入口实际运行，转换/性能/导出未执行 |
| `health-ai-app/scripts/verify-android-apk.cjs` | FULL | 静态检查；仅安全审计入口实际运行，转换/性能/导出未执行 |
| `health-ai-app/src/app/AndroidStartupScreen.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/StartupFallback.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/appTypes.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/localRecovery.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/navigation/stack.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/overlays/AlbumBackfill.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/overlays/CameraOverlay.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/overlays/HomeCalendar.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/overlays/RootTabs.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/queueTriggers.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/routes.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/screens/AppRouter.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/screens/MealRoute.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/startup.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/useAppBoot.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/useAppLifecycle.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/useJobQueue.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/useLocalSnapshot.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/useMealDetail.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/useNavigation.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/app/usePhotoCapture.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/appLifecycleQueries.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/appendMealPhoto.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/clearData.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/deps.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/healthPlanning.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/homeSnapshot.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/jobRunner.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/keyAndMaintenance.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/keyGate.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/keySetup.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/mealAppend.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/mealDetail.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/mealEditing.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/recipeAssistant.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/recognitionConsentIntent.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/recognitionResult.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/recordsData.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/recoveryCoordinator.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/replaceMealPhoto.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/retakeRecovery.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/startupQueries.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/application/submitPhoto.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/bootstrap/composition.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/config/appMetadata.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/config/featureFlags.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/dashboard/dashboard.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/health/bmi.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/health/bodyMeasurement.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/health/nutritionPlan.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/health/profileDetails.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/jobs/jobPolicy.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/meals/appendOperation.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/meals/foodAttribution.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/meals/intakeCarryover.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/meals/intakePortion.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/meals/mealEditError.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/meals/period.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/meals/replaceOperation.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/photos/photoPaths.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/recipes/catalog.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/recipes/clean.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/recipes/overrides.ts` | PARTIAL | 转换规则/具体条目与步骤比较；未逐条独立核实所有人工用量 |
| `health-ai-app/src/domain/recipes/recipeData.generated.ts` | PARTIAL | 全321条结构/类型/ID/关联检查；文字、成分与做法语义仅样本 |
| `health-ai-app/src/domain/recipes/recommendation.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/recipes/structure.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/recipes/tutorial.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/recognition/beverageEvidence.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/recognition/excludedEvidence.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/recognition/foodRecognition.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/recognition/portionEvidence.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/recognition/portionValidation.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/time/display.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/time/mealDateEdit.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/domain/time/statisticsDate.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/ai/insightPresentation.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/dashboard/MoonlightHome.tsx` | PARTIAL | 首页数据/状态/日期/入口逻辑已查，部分样式与周条排版未逐项视觉核验 |
| `health-ai-app/src/features/dashboard/dashboardState.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/dashboard/homeDate.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/health/BodyRuler.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/health/HealthProfileScreen.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/health/OnboardingUI.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/health/ProfileSummary.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/health/ProfileWizardStep.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/health/TargetConfirmationActions.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/health/profileNavigation.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/health/rulerMath.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/internal/InternalDiagnosticsScreen.tsx` | N/A | 生产被Metro替换；原实现未逐行审计，生产隔离守卫通过 |
| `health-ai-app/src/features/internalDisabled.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/me/AiKeyScreen.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/me/SettingsScreen.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/me/StaticScreens.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/me/keyNotice.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/CorrectionSheet.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/MealCameraScreen.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/MealResultScreen.tsx` | PARTIAL | 主要动作/比例/纠正/删除/状态已查，长JSX与样式局部审查 |
| `health-ai-app/src/features/meals/MealTypeChips.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/RecognitionProgressScreen.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/albumThumbnail.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/cameraLayout.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/cameraPolicy.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/consentCopy.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/mealStatus.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/photoSourceFlow.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/meals/presentation.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/nativeTest/NativeTestScreen.tsx` | N/A | 生产被Metro替换；原实现未逐行审计，生产隔离守卫通过 |
| `health-ai-app/src/features/nativeTestDisabled.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/photoTemp/PhotoTempPrototypeScreen.tsx` | N/A | 生产被Metro替换；原实现未逐行审计，生产隔离守卫通过 |
| `health-ai-app/src/features/photoTemp/photoTempDisabled.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/photoTemp/photoTempGate.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/recipes/RecipeAssistantDock.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/recipes/RecipeDetailScreen.tsx` | PARTIAL | 渲染/结构/转场/返回逻辑已查，样式及全部教程视觉效果未逐项检查 |
| `health-ai-app/src/features/recipes/RecipeStack.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/recipes/RecipesScreen.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/recipes/assistantCopy.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/recipes/recipeCovers.generated.ts` | FULL | 321个静态资源映射与数据ID逐一集合比较 |
| `health-ai-app/src/features/recipes/useRecipeSession.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/records/DatePickerSheet.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/records/DietSummary.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/records/RecordsScreen.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/records/albumBackfill.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/records/dietPresentation.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/records/recordsDataController.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/records/recordsModel.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/features/records/useRecordsData.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/config/nativeConfig.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/deepseek/client.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/deepseek/config.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/deepseek/errors.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/deepseek/foodRecognition.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/deepseek/keyTestImage.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/deepseek/portionExamples.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/deepseek/productionTransportGate.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/deepseek/recipeRequest.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/deepseek/transportGate.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/deepseek/visionRequest.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/logging/logger.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/logging/redact.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/maintenanceLock.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/appendPhotoRepository.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/dashboardRepository.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/expoSqlite.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/foodAttributionRepository.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/healthRepository.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/initialization.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/jobFilters.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/mealEvidenceRepository.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/mealRepository.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/mealStatusSync.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/mealTaskPrivacy.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/migrations.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/recipeAiRepository.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/recognitionFoodValues.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/replacePhotoRepository.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/retention.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/sqlDatabase.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/persistence/sqlFragments.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/photos/androidPhotoTemp.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/photos/expoFileOps.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/photos/hex.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/photos/imagePrep.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/photos/photoStore.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/secrets/apiKeyStore.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/infrastructure/secrets/expoSecureStorage.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/moonlight/AiOrb.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/moonlight/Icon.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/moonlight/Page.tsx` | PARTIAL | 共享操作/确认/滚动逻辑已查，样式及字体几何局部审查 |
| `health-ai-app/src/ui/moonlight/Sheet.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/moonlight/Surface.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/moonlight/theme.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/navigation/BackContext.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/navigation/backRegistry.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/qingshi/MealPhotoPlaceholder.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/qingshi/MealThumbnail.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/qingshi/QingshiTabs.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/qingshi/Texture.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/qingshi/index.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/qingshi/premium/Motion.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/qingshi/premium/SegmentedControl.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/qingshi/premium/Skeleton.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/qingshi/premium/TrendChip.tsx` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/ui/qingshi/premium/index.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/src/utils/foodDisplay.ts` | FULL | 静态逻辑/调用关系；不代表真机验收 |
| `health-ai-app/tsconfig.json` | FULL | 配置/入口/锁文件检查；第三方包实现未逐行审查 |
| `health-ai-app/vendor/deepmerge/LICENSE` | PARTIAL | deepmerge安全补丁及消费者测试已查；非全量第三方许可证审计 |
| `health-ai-app/vendor/deepmerge/README.md` | PARTIAL | deepmerge安全补丁及消费者测试已查；非全量第三方许可证审计 |
| `health-ai-app/vendor/deepmerge/index.cjs` | PARTIAL | deepmerge安全补丁及消费者测试已查；非全量第三方许可证审计 |
| `health-ai-app/vendor/deepmerge/index.d.ts` | PARTIAL | deepmerge安全补丁及消费者测试已查；非全量第三方许可证审计 |
| `health-ai-app/vendor/deepmerge/package.json` | PARTIAL | deepmerge安全补丁及消费者测试已查；非全量第三方许可证审计 |
| `项目进度与交接.md` | NOT REVIEWED | 历史文档/截图/配置或证据归档；列入清单，未逐文件内容复核 |

### A.2 实际存在的非跟踪项目文件（仅路径/元数据枚举）

APK已专项验证，历史APK/日志不逐行复核。此列表不读取未跟踪文件内容；若存在个人数据文件仅登记不打开。

| 路径 | 状态 |
|---|---|
| `.kiro/settings/.kirocrew-cli-settings.lock` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.kiro/settings/cli.json` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.screenshots/perf/README.txt` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.screenshots/perf/gate.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.screenshots/perf/home.png` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.screenshots/perf/jest-full.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.screenshots/perf/jest-mount2.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.screenshots/perf/jest-one.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.screenshots/perf/jest-recipes.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.screenshots/perf/jest-subset.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.screenshots/perf/jest.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.workbuddy/memory/2026-11-09.md` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.workbuddy/memory/2026-11-12.md` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `.workbuddy/memory/2026-11-14.md` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `docs/reports/性能瓶颈实测分析-2026-11-14.md` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-recognition-0.3.14.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-recognition-0.3.15.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-recognition-ux-0.3.13-final.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-recognition-ux-0.3.13-release.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-recognition-ux-0.3.13.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.16.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.17.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.18.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.19.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.20.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.21.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.22.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.23.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.24.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.25.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.26.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-release-0.3.27.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28-final-cli27.3.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28-metadatafix.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28-retry1.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28-verified-cli27.3-rerun.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28-verified-cli27.3.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28.log` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.10-vc26-bugfix039-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.11-vc27-singlerequest-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.12-vc28-single-request-arm64-metadatafix.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.12-vc28-single-request-arm64-verified.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.12-vc28-single-request-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.15-vc31-single-request-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.16-vc32-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.17-vc33-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.18-vc34-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.19-vc35-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.20-vc36-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.21-vc37-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.22-vc38-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.23-vc39-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.24-vc40-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.25-vc41-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.26-vc42-release-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.27-vc43-release-arm64.apk` | PARTIAL（当前APK静态验证） |
| `health-ai-app/artifacts/轻食记-0.3.3-vc19-food1-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.5-vc21-ux2-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.6-vc22-fix1-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.6-vc22-ui-final-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |
| `health-ai-app/artifacts/轻食记-0.3.7-vc23-apk11-arm64.apk` | NOT REVIEWED（历史产物/工具文件，仅清单） |

### A.3 排除逐文件人工审阅的第三方/生成树

- `.git/`：N/A逐行审阅；node_modules以package-lock、实际版本、npm audit及生产Bundle检查替代。Git对象/工具缓存不属于生产业务实现。
- `health-ai-app/.expo/`：N/A逐行审阅；node_modules以package-lock、实际版本、npm audit及生产Bundle检查替代。Git对象/工具缓存不属于生产业务实现。
- `health-ai-app/modules/native-config/android/build/`：N/A逐行审阅；node_modules以package-lock、实际版本、npm audit及生产Bundle检查替代。Git对象/工具缓存不属于生产业务实现。
- `health-ai-app/modules/photo-temp/android/build/`：N/A逐行审阅；node_modules以package-lock、实际版本、npm audit及生产Bundle检查替代。Git对象/工具缓存不属于生产业务实现。
- `health-ai-app/node_modules/`：N/A逐行审阅；node_modules以package-lock、实际版本、npm audit及生产Bundle检查替代。Git对象/工具缓存不属于生产业务实现。

## 附录 B：0.3.16 后的完整提交清单

```text
95cf99d 111
668cc3c Record the 0.3.27 APK build
95cbcc3 Bump version to 0.3.27 (versionCode 43)
38348a3 Give the AI orb idle acts and a persona, and cap the chat panel height
bf9cbc3 Record the 0.3.26 APK build
f113250 Bump version to 0.3.26 (versionCode 42)
523c029 Keep the tab bar under the recipe detail and clear the search glow
8925307 Record the 0.3.25 APK build
36ceb20 Bump version to 0.3.25 (versionCode 41)
607bb8d Fly the dish between its recipe card and the detail page
7cdc674 Record the 0.3.24 APK build
0266993 Bump version to 0.3.24 (versionCode 40)
cf5e71b Stop the recipe list jumping when the category row folds
74fad72 Record the 0.3.23 APK build
f8ae1a3 Bump version to 0.3.23 (versionCode 39)
8bb653d Rework the recipes page, compact the tab headers and rename the UI kit
d5906c4 Record the 0.3.22 APK build
01e7392 Bump version to 0.3.22 (versionCode 38)
a8cb4c7 Slide a tile under the active tab and show a dot wave while recognizing
3eadbd6 fix: remediate dependency audit findings without framework downgrades
f8799fa fix: address P3 privacy, queue lifecycle and performance findings
48b047b fix: resolve P2 recognition and refresh audit findings
3a5df14 Record the 0.3.21 APK build
f3cf166 Bump version to 0.3.21 (versionCode 37)
b77b92f Add the on-device frame probe and lint .mjs scripts as Node ES modules
38394de Small recipe cleanups: list window, dead helper, unused import
a1bea5c Time out recipe AI requests after 30 s instead of 45 s
7364468 Share one advice-word list between ingredient cleaning and structuring
8338d7b Record an uncertain outcome when a recipe request fails after authorization
32665da Send only the first five ingredients per recipe to the AI assistant
70f0f29 Split amount-first ingredient lines whose name starts with a numeral
0fac8f3 Inline requires so the recipe library loads on first use
6dd8f30 Record the 0.3.20 APK build
47ea94e Bump version to 0.3.20 (versionCode 36)
465ef43 Redraw the recipe AI button as the mascot's face
116f28e Clean recipe ingredient amounts and group detail sections
6e77d86 Record the 0.3.19 APK build
3117936 Bump version to 0.3.19 (versionCode 35)
eb51fe9 Polish recipe UI: cutout covers, search, structured detail, AI panel
6064771 Update handover note now that the recipes change is committed
49447e5 Record the 0.3.18 APK build and add UI polish comparison
2179e54 Replace exercise placeholder with offline recipes and AI recommendations
fece4b5 Bump version to 0.3.18 (versionCode 34)
8316313 Polish camera, profile wizard, AI key and calendar UI
c25facc Address code review P2 items: dead code, prefixes, detail/delete reads, guards
036fa7f Ignore local build artifacts and tool cache directories
d989158 Consolidate project reports and remove superseded design rounds
1ca1f5d Fix code review P0/P1 items: save-and-recognize flow, render and SQL hot paths
00271c0 Bump version to 0.3.17 (versionCode 33)
9cd0728 Polish home, records, me and settings UI
```

## 附录 C：固定输入与证据摘要

| 输入 | SHA256 |
|---|---|
| `health-ai-app/package-lock.json` | `e513b6e26d1f010592fb333935e95c36e51ad4203cde9b3b9424e64e1d0077bb` |
| `health-ai-app/src/domain/recipes/recipeData.generated.ts` | `c261775131e579a27648daa2de50f4d84b76099dbdd0b053c0af089608b4a305` |
| `health-ai-app/src/infrastructure/deepseek/recipeRequest.ts` | `f2b47063041f8414d735390a14b53441e327b862348d893b9b2f5a8779fd9eea` |

下述检查可在仓库根以Python3复现，不写原始数据：

```python
from pathlib import Path
from collections import Counter
import json, hashlib, zipfile
root=Path('.')
p=root/'health-ai-app/src/domain/recipes/recipeData.generated.ts'
s=p.read_text()
rows=json.loads(s[s.index('= [')+2:].strip().removesuffix(';'))
assert len(rows)==321
assert not [k for k,n in Counter(r['id'] for r in rows).items() if n>1]
assert not [k for k,n in Counter(r['name'] for r in rows).items() if n>1]
assert all(r['id']=='r'+hashlib.sha1((r['category']+'/'+r['name']).encode()).hexdigest()[:8] for r in rows)
assert all(set(r)=={'id','name','category','difficulty','ingredients','alcoholic','tutorial'} for r in rows)
assert all(type(r['difficulty']) is int and 1<=r['difficulty']<=5 and type(r['alcoholic']) is bool for r in rows)
assert all(r['id'] and r['name'] and r['ingredients'] and r['tutorial'] for r in rows)
apk=root/'health-ai-app/artifacts/轻食记-0.3.27-vc43-release-arm64.apk'
with zipfile.ZipFile(apk) as z:
    packed={hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist() if n.endswith('.webp')}
    images=list((root/'health-ai-app/assets/recipes').glob('*.webp'))
    assert len(images)==321
    assert all(hashlib.sha256(p.read_bytes()).hexdigest() in packed for p in images)
print(len(rows), 'recipes;', len(images), 'matching covers')
```

临时日志仅在审计环境/tmp保留，核心输出均抄录于正文：qingshi-audit-node.log、ui.log、types.log、lint.log、arch.log、bundle.log、apk.log、signature.txt、manifest.xml、dependencies-live.json、repros.json、flow-repro.json。报告不依赖这些临时文件才可理解；临时反汇编约数十MB，不加入Git。

结束边界：本轮只新增本审计报告；生产/测试/食谱/迁移/构建配置均保持基线。未使用reset/clean/stash、未创建提交或推送。

最终工作区复核：本轮创建的文件只有本审计报告；另观察到并行新增的未跟踪文件 `docs/reports/性能瓶颈实测分析-2026-11-14.md`（不由本轮创建，未读取或修改）。初始工作区为空的记录仍成立，不能把此并行文件算作审计产生的改动。跟踪文件diff为空，git diff --check通过。
