# 轻食记全量代码审查报告

2026-11-28 · Asia/Shanghai · `master` · `030374d`

> **2026-11-30 补注**：文中的 BYOK、`aiKey` 路由、Key 测试及直连分支均以本次审查的历史源码为范围。现工作区已移除个人 Key 设置页、路由和客户端直连请求实现。正式客户端通过账号连接托管网关，用户无需填写模型服务密钥。当前发布范围见[产品基线](PRODUCT_BASELINE.md)。

本轮新增问题 **P0 1 项、P1 4 项、P2 5 项、P3 3 项，共 13 项**。最高优先级是重登切换账号时同步请求可能携带旧数据集的数据并使用新会话发送。食谱关闭后仍发起提交、同步合并后未刷新页面、直接 API 绕过当前协议确认建任务，以及托管识别非成功终态后的重试空转，均已在隔离环境复现。vc66 的首识别进度与结果页阻断仍成立，作为既有问题单独对账。未发现生产环境实际串号、协议绕过或异常扣费的证据。

## A. 审查基线与执行结果

### A.1 源码、归档和环境

| 对象 | 本轮核对结果 | 证据范围 |
|---|---|---|
| 当前完整工作区 | `master`，`030374d42891941ce2c6b0d36d9f42a4798756f4`，领先 `origin/master` 77 个提交。审查前 tracked、暂存及 unstaged diff 均为空 | 本地 Git |
| 全部既有未跟踪项 | `.trae/documents/报告文档整合与规范计划.md`、`health-ai-app/f2t7e7uk`、`health-ai-app/siniz4__`、`health-ai-app/v4kpr2km`。后三项各 4 字节、扩展名为空、类型为 ASCII。源码和构建配置没有命名引用 | Git 全量未跟踪清单和文件类型。未读取或归类内容 |
| vc65 冻结 | `0.4.4 / vc65`，冻结源码 `870e758`。归档 APK SHA-256 前缀 `029ace25dad6`。归档两步补丁显示诊断及 SQLite v18 变更，包括把营养计划 `version` 唯一索引改为普通索引、按确认时间排序、首次快照合并回归 | 归档 APK、签名和冻结补丁。本地对象库缺少 `870e758`，无法给出精确的整树差异 |
| vc65 到当前源码 | vc65 的索引迁移、同版本计划测试和快照合并行为仍在当前树。`e728a60 → c880e99` 是可验证的 vc66 集成差异，包含账号级同步和照片回执、设置入口、餐食和食谱界面改动及 v18。随后 `c880e99 → 030374d` 的客户端业务源码差异为 13 文件、增加 258 行、减少 123 行，包含显式登录后的同步询问、食谱详情返回、搜索和滚动交互、档案与页面过渡调整。该区间的后端差异只有文档 | 冻结补丁和两个本地 Git 区间。vc66 的集成父提交与 vc65 冻结树为不同参考点 |
| K60 最近实装 | 最后验收记载 `com.aihealth.mvp`、`0.4.5 / vc66`、构建自 `c880e99`，冷启动、原会话、联网通过，餐食识别验收阻断。两份离线 APK 均核对到相同发行证书、`arm64-v8a`，vc66 摘要前缀为 `f189de5c52d5` | 11 月 28 日交接及历史安装取证。离线校验确认归档版本，实装状态未在本轮重新读取 |
| 香港最近部署 | 交接记录为 `a19bde3`、OCI `sha256:a5cb7930…f3b8c`、PostgreSQL 迁移 `0017`。最近记载为 Mock、真实 AI 停发，既有费用不确定项保留 | 生产升级和后续关停记录。本地缺少 `a19bde3` Git 对象，本轮未连生产或重新读取运行态 |
| Azure 与香港 | Azure 的独立 `0017` 候选采用同一 OCI、隔离 PostgreSQL 与合成身份，API 走回环 HTTPS 和 SSH 转发，完成从 `0016` 升级、照片续传及恢复演练。既有 Azure 公网入口在验收时仍为旧接口，同步授权 GET 返回 405。香港沿用生产卷、Caddy 代理信任、发行入口及现有 Mock 策略。两边验收数据、密钥、负载和网络路径有差异 | 候选 OpenAPI 与香港升级前 OpenAPI 的主要差异可从 `/v1/sync/consent` 的 GET、DELETE、POST 对比得到。Azure 公网状态与部署后香港状态均为历史记录 |

基线来源包括 [项目进度与交接](../../项目进度与交接.md)、[产品基线](PRODUCT_BASELINE.md)、[架构历史](ARCHITECTURE_HISTORY.md)、[技术设计 v1.1](../../AI健康管理App_MVP1.0_技术设计_v1.1.md)、[APK 索引](ANDROID_APK_INDEX.md) 和 [香港及 Azure 验收](QINGSHI_VC63_BACKEND_READINESS.md)。旧技术设计用于确认背景，发布行为以当前源码及较新的验收记录为准。

### A.2 统计口径和范围

按当前追踪路径统计物理行，含空行和注释。客户端主表包含两个根入口、`src` 的手写 TS/TSX、两个 Android 模块的 Kotlin/JS 桥和构建插件。后端主表包含 `backend/app` 的 Python 文件。生成食谱/封面清单、二进制资源、第三方依赖、APK、历史材料和测试数据排除；测试、后端迁移、运维和工具单独查看。客户端 `scripts` 为 21 文件／1,927 行，`backend/scripts` 为 2 文件／538 行，均不计入业务主表合计，但已审查构建、导出和性能工具。SQLite 迁移在客户端持久化总数内，拆分评估时按历史迁移处理。

| 客户端模块 | 文件 | 行数 | 后端模块或专项 | 文件 | 行数 |
|---|---:|---:|---|---:|---:|
| 根入口、组合根及配置 | 7 | 318 | FastAPI 业务源码 | 29 | 7,399 |
| App 顶层、导航和账号边界 | 21 | 1,957 | PostgreSQL / Alembic Python | 18 | 1,025 |
| Application 用例与任务 | 37 | 4,379 | 后端现有 Python 测试（含 conftest） | 24 | 8,540 |
| Domain | 30 | 2,311 | 运维 Python 脚本 | 26 | 4,881 |
| Features | 61 | 6,455 |  |  |  |
| Infrastructure（含 SQLite） | 47 | 5,296 |  |  |  |
| UI 和 utils | 23 | 1,549 |  |  |  |
| Android 模块与构建插件 | 16 | 1,511 |  |  |  |
| **业务主表合计** | **242** | **23,776** | **业务主表合计** | **29** | **7,399** |

主要聚集区为持久化 20 文件／3,285 行，餐食界面 15／1,453，食谱界面 7／1,409，健康界面 8／821，饮食记录界面 8／787，设置界面 7／776。Android 原生 TS 桥及 Kotlin 共 10 文件／1,277 行，构建插件 6／234。账号客户端在顶层、Application、原生运行时和 Features 间分布。Web 复用同一业务 UI，主要平台适配入口位于 `accountFlags.ts`、`nativeRuntime.ts`、`composition.ts`、`metro.config.js` 和 `scripts/start-web-preview.cjs`，`BodyRuler.tsx`、`PageSlides.tsx` 等组件另有局部平台分支。

### A.3 实际执行的验证

| 检查 | 本轮结果 |
|---|---|
| 客户端 `npm run verify` | TypeScript、ESLint、架构守卫、Node 968 通过／2 跳过、Jest 46 套 478 项通过。密钥扫描覆盖 662 文件。离线 Android Metro 生产隔离检查通过，preview 3,190,442 字节、hosted-internal 2,067,230 字节，均为检查用 JS Bundle |
| 后端 Python 3.12.14 | `pytest -q -rs` 428 通过、33 跳过、7 条 Pydantic 警告。跳过项为 PG 并发、行锁、advisory lock、真实数据库身份和隔离库配置。Ruff 检查 `app tests migrations ops scripts` 通过 |
| 契约 | 隔离 Mock 配置生成的实时 OpenAPI 与仓库 JSON 结构相等，共 30 条路径。客户端逐项核对账号、识别操作、食谱提交、同步授权、照片和分页请求 |
| 局部行为复现 | S-02 使用暂停的数据库写入与纯 Mock 网关，复现关闭后托管提交 1 次及 BYOK 未发送却记 `delivery_uncertain`。S-03 使用真实 SQLite v18、真实控制器和合成回执。S-12 的现有后端测试确认无协议记录时 AI 入队返回 202；S-13 对 `failed/cancelled/delivery_uncertain` 三种状态复跑，第二次均 `processed=0` 且网络调用不增加。外网和真实 AI 调用均为零 |
| SQLite | 复用现有 `scripts/perf/sqlite-reads.mjs`。另用 v18、20,000 餐、1,000 计划及 `ANALYZE` 执行真实 SQL 的查询计划。见 E |
| APK 和敏感内容 | 两份归档只读执行 SHA-256、`aapt` 和 `apksigner verify`。均有相机、网络及受版本限制的媒体读取权限，均无录音权限。补扫 1,050 个追踪文本文件，按 DeepSeek、常见访问密钥和私钥 PEM 标记规则，未报候选；422 个二进制或大文件排除。扫描覆盖规则有限 |
| 依赖 | `npm ls --all` 检查本地安装图；核对 lockfile、Expo 插件/Native autolink 和后端锁定依赖。安装图有 839 个包名，其中 91 个包名有多个传递版本，React、React Native、Expo、TypeScript 各只有一个版本。唯一 `npm ls` 异常为本机额外安装的 `@react-native-community/datetimepicker@9.2.1`，未见于 lockfile 或 Android 自动链接结果。321 张食谱封面有生成映射，开发客户端和原生包有配置入口。没有足够证据直接移除已声明的运行依赖 |

本轮没有 K60 操作、生产或 Azure 实时读数、Android 帧率/内存采样、当前 Chrome 视觉重测、真实旧库或真实付费验收。`npm run verify` 不执行 Gradle，PhotoTemp 的 2 个 JVM 与 3 个仪器测试文件未在本轮运行。没有可用的独立 PostgreSQL 服务，因此未重跑 PG 专项、查询计划或生产延迟。现有真机、Chrome、PG 与部署证据按原版本引用。没有修改业务源码、构建 APK、部署、Push 或读取机主业务数据。

## B. 问题总览与详单

编号按发现顺序保留，详单按严重程度排列。“源码确认”指分支、时序或协议证据明确；实际现场触发情况在对应条目另行注明。

| 编号 | 所属模块 | 问题分类 | 严重程度 | 证据状态 |
|---|---|---|---|---|
| S-01 | 账号边界／云同步 | 跨账号数据隔离 | **P0** | 源码确认 |
| S-02 | AI 食谱会话 | 关闭后发送／结果记账 | **P1** | 已复现 |
| S-03 | 云同步／页面刷新 | 合并回执状态失效 | **P1** | 已复现 |
| S-12 | 后端 AI 准入／协议 | 授权与合规 | **P1** | 已复现 |
| S-13 | 托管餐食识别 | 终态恢复／重试 | **P1** | 已复现 |
| S-04 | 相机 UI | 不可达代码 | P2 | 源码确认 |
| S-05 | SQLite 餐食详情 | 查询性能 | P2 | 已测量 |
| S-06 | SQLite 营养计划 | 查询性能 | P2 | 已测量 |
| S-07 | 设置覆盖页 | 重复轮询 | P2 | 源码确认，耗时待测 |
| S-08 | 餐食／同步／队列 | 模块职责耦合 | P2 | 源码确认 |
| S-09 | 工程文档 | 基线漂移 | P3 | 源码确认 |
| S-10 | 自动化测试 | 覆盖缺口／脆弱断言 | P3 | 源码确认 |
| S-11 | 导出与发布输入 | 可复现构建 | P3 | 源码确认 |

### S-01 · P0 · 账号隔离／同步发送 · 源码确认

- **位置** `health-ai-app/src/features/accounts/AccountScreen.tsx:160–166,180,203–204`，`src/app/accounts/AccountBoundary.tsx:119–137,175–178,235–237`，`src/application/cloudSync.ts:214–258,337–360,490`，`src/infrastructure/accounts/nativeRuntime.ts:82–99`，`src/application/accounts/session.ts:123–149,194–243`，`backend/app/health_sync.py:147–167,814–826`。
- **缺陷与触发** 已打开旧账号数据集时，「联网重新登录」允许编辑邮箱。登录转换先接受新会话，再卸载和关闭旧数据集。旧控制器在可能跨越身份变化的 SQLite await 前运行 `assertIdentity`，继续执行时没有在发送点再次绑定旧 owner。同步传输随后从全局会话选择当前凭证。响应后的身份检查可挡住写回旧库，无法阻止请求先离开设备。健康推送之外，账号授权的 GET／POST／DELETE 也在 `changeAccountConsent` 的 await 后直接进入同一全局会话路径；照片上传则有独立的发送前 owner 检查，不并入此结论。
- **实际影响** 对已启用账号级同步且代次相符的接收账号，服务端按当前凭证归属写入健康同步数据。账号级授权按设计兼容换机，旧设备 ID 自身无法区分这条错误归属的请求。可能把旧账号的餐食、档案或体重写入另一账号。授权变更也共用全局会话依赖；照片另有上传回执、归属和发送前检查，风险路径与健康推送不同。该结论基于当前源码和归档协议，本轮没有生产串号证据。
- **最小整改** 让每个数据集的同步传输携带预期 owner 和会话代次，在第一次发送及 401 后重发前，均与实际使用的凭证原子核对。复用已有身份检查与会话 generation；在切换中让旧控制器停止调度。覆盖账户授权查询、授权变更、数据传输及仍支持的恢复流程。
- **整改风险及验收** 易误拦同账号 token 轮换、离线重登和换机。使用纯本地替身对 SQLite await、重登完成和 401 重试设可控边界，断言旧作用域无法取得新凭证或进入发送函数。另验证同账号正常刷新、同步、撤回及照片恢复。优先于正式开放或分发。

### S-02 · P1 · AI 食谱／关闭后的补发与未发送误记账 · 已复现

- **位置** `health-ai-app/src/application/recipeAssistant.ts:48–65,125–143,179–185,211–256`，`src/features/recipes/useRecipeSession.ts:88–107,119–131`，`src/features/recipes/RecipeAssistantDock.tsx:177–200`，`src/application/accounts/session.ts:194–243`，`src/application/accounts/api.ts:35–49`，`src/infrastructure/deepseek/client.ts:85–129`。
- **缺陷与触发** `collapsePanel` 会取消代次、控制器和恢复查询，但非减弱动效下，已有对话的关闭手势先执行 190ms 动画再调用它。托管用例在授权写入前检查 abort，写入后直接调用 `gateway.recommend`；`AccountSession.authorized` 还可能在 restore／refresh 等待后继续请求，而托管 HTTP 层只接收自己的 15 秒超时控制器，没有面板 signal。因此授权写入、会话等待或关闭动画期间发生关闭，均可能在关闭意图后进入 POST。BYOK 虽把 signal 传到 fetch，但授权写入挂起时关闭会产生“确定未 fetch 却记 `delivery_uncertain`”。
- **实际影响** 合成复现中，托管授权写入期间 abort 后提交函数仍调用 1 次；BYOK 在相同时序 fetch 为 0，却返回 `delivery=uncertain` 并把授权行记为 `delivery_uncertain`。旧结果未污染新会话。真实派发获批时，托管路径可能新增任务、占用额度或产生费用；BYOK 的错误账本则会误导后续对账。
- **最小整改** 让关闭意图在动画开始时立即失效；授权写入、会话恢复及实际 fetch 前都绑定同一 abort／代次与账号围栏。确定未进入 fetch 的授权行记 `not_sent`；已经进入 fetch 或送达不确定的，只能按原 operationId 查询，不得改记未发送或重发。保持对话仅驻留于运行时。
- **整改风险及验收** 误把已发送任务记成未发送会破坏结算线索，直接取消动画也不能改变已确认视觉。用纯 Mock 分别覆盖关闭发生在授权写入、restore／refresh、提交前、fetch 后及动画窗口；断言 POST／fetch 次数、账本 outcome、原 ID 查询和迟到响应隔离。回归详情往返、快速重开、账号退出及全部关闭入口。

### S-03 · P1 · 云同步／合并结果未使界面失效 · 已复现

- **位置** `backend/app/health_sync.py:759–812`，`health-ai-app/src/application/cloudSync.ts:546,580,606–626,640–651`，`src/infrastructure/persistence/cloudSyncRepository.ts:408–413`，`src/app/useAppLifecycle.ts:42–51`。
- **缺陷与触发** 服务端对不同字段的兼容并发修改返回 `accepted` 和合并记录。客户端在推送回执中把合并结果写入 SQLite，但仅在 `conflict` 时产生刷新通知；携带合并记录的 `duplicate` 重试也走同一缺口。随后 pull 中同修订被幂等过滤。隔离复现实测本地档案值符合合并结果、同步回到 idle、通知次数为零。
- **实际影响** 当前档案、饮食页或餐食详情可继续显示旧快照。用户在旧视图继续编辑时可能重复操作或碰到版本检查。持久状态和同步回执正常，页面重新查询后能读到新值。
- **最小整改** 推送回执真实改变可见内容后，复用既有的批次级 `remoteRecordsChanged`；保留同修订过滤和 pending afterimage 规则。可比较已经编码的提交与回执，避免逐条无变化确认引发刷新。
- **整改风险及验收** 无变化回执或拉取回显若也触发通知，会重复读库。运行双设备不同字段编辑、合并成功、携带记录的 duplicate 重试及随后 pull 回显，断言本地值正确且只刷新一次；追加无变更回执、冲突、连续编辑及删除回归。

### S-12 · P1 · 后端 AI 准入／当前协议确认可绕过 · 已复现

- **位置** `backend/app/queue.py:164–195,245–262`，`backend/app/auth.py:216–234,255–298,490–496`，`backend/app/db.py:89–96`，`backend/tests/test_auth.py:101–129`；客户端现有闸门位于 `health-ai-app/src/application/accounts/session.ts:202–206`。
- **缺陷与触发** AI 请求体携带操作授权字段 `consent_version`，但 `Queue.enqueue` 只检查 active 账号、幂等、额度、预算和派发策略，没有读取 `AccountAgreement` 或校验当前协议回执。协议确认仅由当前客户端 `AccountSession` 阻止 `/v1/ai/*`。旧客户端或持有效 token 的直接 API 调用者，不确认当前用户协议和隐私政策也能新建识别／食谱任务。
- **实际影响** 现有后端测试在账号没有任何协议记录时，AI 入队仍返回 202；本轮用项目虚拟环境单独重跑通过，使用合成 Provider，未派发或付费。真实派发开放时，这会绕过产品既定的当前协议门控并可能产生费用。账号额度、发送次数和预算检查本身没有被绕过，也没有生产滥用证据。
- **最小整改** 在服务端新建任务的准入事务中校验当前协议回执，保持已有幂等记录查询与新建任务的边界；复用稳定的 `agreements_required` 错误合同。不得只在 UI 增加检查。若要求协议升级后阻断尚未派发任务，应在发送边界另按未发送流程处理，而非直接删除任务或账本。
- **整改风险及验收** 容易影响旧账号、协议升级、幂等重放和已排队任务。分别验证无回执／旧版本回执不能新建任务且不产生预留，当前回执可建任务，既有 operationId 查询不重复创建；补识别与食谱、直接 API、旧客户端及升级中任务的回归。

### S-13 · P1 · 托管识别／非成功终态后的重试空转 · 已复现

- **位置** `health-ai-app/src/application/jobRunner.ts:515–519,591–631`，`src/infrastructure/persistence/mealRepository.ts:281–324,331–349`，`src/app/screens/MealRoute.tsx:73–109,113–130`。
- **缺陷与触发** 服务端返回 `failed/cancelled` 后，任务成为 `failed_final`，但 `ai_gateway_operation` 标记仍保留；`delivery_uncertain` 则把任务改回 `queued` 并保留标记。手动“重试识别”再次进入 `runGateway` 时，`hasGatewayOperation` 使其直接返回：前者不能明确再次授权，后者连原 operationId 的结果查询也不会发生。当前 UI 对原任务复用同一 jobId，进一步使失败终态没有新建操作的入口。
- **实际影响** 隔离 SQLite 与纯 Mock 网关对三种状态各复现一次：首轮都有 POST＋GET，第二轮均 `processed=0`，调用总数保持 2。用户看到“重试识别”但操作无进展。当前行为没有重复发送；风险是修复时为恢复功能而破坏 unknown 不重发原则。
- **最小整改** 区分“已提交待查询”和“服务端已终态”。`delivery_uncertain` 只能恢复同一 operationId 的 GET；`failed/cancelled` 的再次识别必须由用户明确触发新的任务／操作授权，建任务前的明确拒绝则保留现有同 ID 安全重试。保持 vc66 原任务 ID 与照片归属修复的边界。
- **整改风险及验收** 新任务可能错误绑定旧照片、旧结果或重复扣费。覆盖三种终态及迟到成功：unknown 重试只允许 GET，失败／取消只能在手动操作后新增一次请求，快速连点仍合并；同时核对授权额度、任务与餐食归属、重启恢复和 vc66 首识别链路。

### S-04 · P2 · 废弃 UI／旧相机识别分支 · 源码确认

- **位置** `health-ai-app/src/app/usePhotoCapture.ts:56,95,142,161,221,281,292,325`，`src/app/overlays/CameraOverlay.tsx:30–38`，`src/features/meals/MealCameraScreen.tsx:35,107–137,155`，`__tests__/ui/records-camera.test.tsx:298`。
- **缺陷、触发与实际影响** 相机状态写入仅到 capture、saving、review。正常保存关闭相机并进 `MealRoute`，无写入 `recognizing` 或 `saved_no_key` 的运行路径。旧识别页由测试直接注入状态，旧无 Key Sheet 仅随恒为假的可见条件挂载。保留了重复的返回与授权入口，测试通过无法证明真实进度页可达或正确。
- **最小整改及风险** 取得 UI 清理确认后，移除两个旧状态和专属 wiring，保留共享 `RecognitionProgressScreen`、现用保存失败重试、无 Key 的详情入口。直接 JSX／状态／回调约 33 行；连同删除 `openAiKey` 后孤立的账号、managed、push 依赖及未使用 `keyState` 形参，合计约 38 行。旧 UI 有恢复价值，提交历史可保留设计证据。
- **验收** 从正常相机入口验证保存、识别成功、无 Key、保存失败再试、返回和原生返回键。检查只覆盖已删除路径的快照测试或源文本断言。

### S-05 · P2 · SQLite／单餐读取走日期索引 · 已测量

- **位置** `health-ai-app/src/infrastructure/persistence/dashboardRepository.ts:35–47,125–131`，`src/application/mealDetail.ts:49–60`。
- **缺陷、触发与实际影响** 单餐读取复用可空形参的 OR 条件。真实计划对单餐主查询及食物 JOIN 从 `statistics_date` 进入，不能直接按餐食主键定位。同一统计日餐食非常多时，扫描的候选多于需求。均匀分布的 20,000 餐下详情 P95 为 0.39 ms，日常场景没有测出明显卡顿。
- **最小整改及风险** 仅对指定 meal ID 使用明确等值条件，重用现有 SELECT 和结果归一化。保护空日、历史日、删除记录和主详情一致性。
- **验收** 用相同分布和大量同日数据，比较 SQL 输出、`EXPLAIN QUERY PLAN`、P95 和读取计数。无改善可保留现状。

### S-06 · P2 · SQLite／当前计划读取扫描全表并排序 · 已测量

- **位置** `health-ai-app/src/infrastructure/persistence/healthRepository.ts:41–64`，`src/infrastructure/persistence/migrations.ts:129–130,553–556`。
- **缺陷、触发与实际影响** 当前计划排序先判 `version IS NOT NULL`，历史兼容排序再考虑确认时间、版本和 ID。1,000 计划的现有查询计划为全表扫描加临时排序，历史查询也需临时排序。该读发生在档案与首页快照，同版本计划兼容正确，业务规模较小时收益有限。
- **最小整改及风险** 若实际计划规模证明有必要，先对有版本与旧无版本分支做 A/B，并复用确切排序合同。避免在迁移中恢复 version 唯一性或为低频历史页增加冗余索引。
- **验收** 合成旧库、同版本号、同确认时间、未来生效、回拨及草稿对照，确认选中同一计划，并量化读写和迁移开销。

### S-07 · P2 · 页面轮询／覆盖页继续查库 · 源码确认，耗时待测

- **位置** `health-ai-app/src/ui/navigation/PageSlides.tsx:33–41,70–74`，`src/features/me/SettingsDetails.tsx:16–20`，`src/features/me/SyncSettingsScreen.tsx:16–35,50–54`，`src/application/cloudSync.ts:162–168`。
- **缺陷与触发** 「通用设置」和其上层「云同步」均调用每 3 秒读取一次的 Hook。下层页面在整个路由栈存续期间保持挂载，隐藏层仅屏蔽交互及无障碍，仍有定时器。两层同时挂载时，稳态每 3 秒进行四次 SQLite 读，其中两次为重复的待处理／隔离队列计数；挂载还会立即读取，且 interval 不等待前次完成，因此四次不是严格上限。
- **实际影响、整改与验收** 产生串行连接上的多余读，影响幅度取决于队列规模。考虑传递路由活跃状态或在同一控制器共享状态订阅。回归点按同步后的立即读数、返回恢复、旧账号回调及页面动画；用计数确认可见页面间切换时轮询减少且无泄漏。

### S-08 · P2 · 模块职责／餐食详情、同步及任务的变更耦合 · 源码确认

- **位置** `health-ai-app/src/features/meals/MealResultScreen.tsx:38`，`src/app/screens/MealRoute.tsx:39`，`src/application/cloudSync.ts:85`，`src/infrastructure/persistence/mealRepository.ts:232,775`，`backend/app/health_sync.py:103,657,814`，`backend/app/queue.py:80,621,711`。
- **缺陷与实际影响** 识别动作、来源照片、结果快照、导航及同步回显的判断分散在多处。一次状态修改需要横跨多个界面分支、SQL 和队列；已知 vc66 占位任务混入就是这些接口缺少明确标识的实例。后端队列同时拥有建任务、派发、结算与扫尾，锁和状态规则较难局部核查。
- **整改、风险及验收** 在全部 P0／P1 和 vc66 识别稳定后按 F 域内拆分。单阶段保持业务接口和锁顺序，使用现有跨设备、餐食操作、Mock 费用和 SQLite/PG 回归门禁。

### S-09 · P3 · 工程基线／交接资料与当前实现漂移 · 源码确认

- **位置** `项目进度与交接.md:33,41,48`，`backend/README.md:1–16,38–49`。
- **缺陷与影响** 交接仍描述业务改动未提交，而审查时 tracked 工作区无改动。后端 README 混用历史 M3-A 默认配置与当前生产能力，仍称没有健康云同步，且文档初始化引用的 `.env.example` 在当前追踪树不可见。接手者可能错拿环境或以为既有功能尚未上线。
- **整改、风险及验收** 对账时明确冻结构建、当前工作区和历史隔离路径，按现有权威入口标明版本。保留历史场景说明；从干净 checkout 验证文档里的本地验证与部署模板路径。

### S-10 · P3 · 测试／脆弱断言与验证环境边界 · 源码确认

- **位置** `health-ai-app/__tests__/camera-policy.test.ts:63`，`__tests__/source-anchors.test.ts:25`，`__tests__/ui/records-camera.test.tsx:298`，`__tests__/cloud-sync-engine.test.ts:570`。
- **缺陷与影响** 旧相机 UI 被用作字符串提取边界，另一个测试直接注入正式入口不能产生的状态。旧同步切换用例覆盖迟到回执和关闭控制器，缺少 S-01 发送点前的异步切换。现有 Node／Jest 配置没有全局禁止真实网络的 setup，只有部分集成用例以替身或子进程自守；`verify` 也不运行 Android JVM／仪器测试。现有套件绿灯不能覆盖这些缺口。
- **整改、风险及验收** 以真实入口、可控 Promise、SQLite 和可计数传输替代相应的脆弱断言，增加统一的外网拒绝守卫，并把原生测试列入独立门禁而非伪装成已由 `verify` 覆盖。保留仍验证用户可见行为及真实 SQLite 的测试。确认新用例能在故障版本失败，修复后通过。

### S-11 · P3 · 工程／旧导出工具及发布输入 · 源码确认

- **位置** `health-ai-app/scripts/export-preview-source.py:10–16`，`health-ai-app/app.config.cjs:1–11`，`health-ai-app/package.json:17–27,65`，根与客户端 `.easignore`。
- **缺陷与触发** 旧预览导出的白名单只保留旧 assets 入口和 native-config，当前 `app.config.cjs` 依赖的插件、品牌资源、PhotoTemp 路径及 `package.json` 的本地 `vendor/deepmerge` 文件依赖均未纳入。手动复用历史脚本会得到缺件且无法按 lockfile 干净安装／复现构建的源码快照。当前未跟踪的无后缀小文件也没有针对性的 ignore 条目，直接从工作区准备上传时没有该项保护。
- **影响、整改及验收** 历史报告的旧脚本和已签 APK 仍有追溯价值。标出脚本适用版本并从实际构建清单复核当前路径。仅做离线归档清单检查，确认 current 所需插件、资源及本地原生模块齐全，临时文件、凭证、私有数据、归档和测试样本不在输入中。

### 已知风险及发布待办

| 已记录事项 | 当前回查 |
|---|---|
| vc66 首识别成功但进度页等待／照片丢引用，结果页布局验收阻断 | `usePhotoCapture.ts:131–150` 启动首识别将 meal ID 放入路由，原 job ID 未传给详情；`mealRepository.ts:775–784` 在缺少 job ID 时依创建时间选取。同步回执可在 `cloudSyncRepository.ts:348–365` 写入或删除占位任务。与交接中的隔离复现一致。需以原 job ID 和正确照片为准，并按已确认大图、营养与食物列表基准验收 |
| SQLite v17 旧客户端的计划版本冲突 | v18 普通索引和同版本号用例通过。旧客户端仍有唯一性约束，继续按既有兼容计划处理 |
| `meals.client_op_id` 与跨实体外键 | 已有报告记录不同餐食 ID 共享 client_op_id 的合成复现。当前 `migrations.ts:16` 唯一约束用于本机防重，`cloudSyncRepository.ts:298–305` 只处理主键冲突。随机生成的正常新增路径未发现常规碰撞。营养计划父子缺失的整批回滚也是当前明确策略。继续保留这两种兼容回归，优先验证异常数据能否隔离且游标安全 |
| 同步撤回及跨境合规 | 撤回中止授权下的后续同步，既有副本保留。云端副本清理、保留例外、备份期限、出境及行权属于发布待办 |
| Android 原生食谱、签名覆盖和真实旧库 | 食谱会话源码及 Chrome 历史用例已有通过记录，新 APK 真机和真实旧库升级仍待专项 |
| 真实 AI 持续开放及原有 unknown | 保持按既有审核和费用对账处理。历史费用不确定状态单独保留，本轮没有新账本或付费请求 |

## C. UI、路由及资源可达性

`index.ts → App → AccountBoundary（按构建）或 AppContent → AppRouter / 三个 overlay`。相对静态导入、re-export 和字面量动态 import 的 AST 扫描覆盖 230 个客户端 TS/TSX 模块（含生成清单）。九个未通过直接运行时边到达的模块全部可解释：三个纯类型模块、六个 Metro 解析替换目标。再核对路由栈、`PageSlides`、条件渲染、构建开关、测试直接挂载、Expo 配置和 Android autolink。模块可达与组件分支可达是两个层级。

分类用数字对应审查要求：①正式使用，②条件使用，③异常恢复，④旧版本或构建模式专用，⑤Web 或测试，⑥确认不可达，⑦证据不足。

| 组件、路由或疑似遗留 | 分类 | 入口及处置 |
|---|---|---|
| App 启动页、错误重试、欢迎及建档 | ①②③ | App suspense、`useAppBoot`、`AccountBoundary`、本地首次 `welcome` 路由、注册后健康向导。保留启动读取错误和重试 |
| 登录、注册、账号与安全、改密、注销确认、协议/隐私 | ①②③ | hosted 账号边界、设置 slide、离线重登、认证表单子文档。支持账号 dev/Web 替身。账号页面对 App 的覆盖仍有生命周期影响 |
| 首页、周条、日历、饮食选日、补记及批删 | ①② | RootTabs、首页卡片、`HomeCalendar`、`AlbumBackfill`、饮食页日期 Sheet 和删除确认。日期范围和消费统计使用既有 04:00 规则 |
| 相机、Picker、失败重试 | ①②③ | RootTabs 或餐食详情/记录，`CameraOverlay`，Android PhotoTemp 或非 Android picker。保存失败 `review` 可达 |
| 旧相机内识别 Modal、`NoKeySheet` | ⑤⑥ | 旧 Modal 只有测试注入让其出现；无 Key 弹层在正式、Web 和诊断入口中都无可达状态。S-04 |
| 现用进度界面、共用餐食结果／详情 | ①②③ | `MealRoute` 按首识别、手动和追加任务进入；`MealResultScreen` 处理结果呈现、重拍异常恢复、选图纠正、手工食物、摄入比例、日期、删除及原图预览。旧结果表达的恢复需项目所有者确认。共享组件保持 |
| 餐食逐次 AI 授权 Modal | ⑥／历史 | 已追到动作使用 `createRecognitionConsentIntent`、队列授权及 `CorrectionSheet` 的当前流程。旧逐次确认界面没有正式渲染入口。纠正 Sheet、无 Key 跳转、从错误重试以及用例级授权和预算守卫仍活跃 |
| 我的、设置、通用、关于、权限、协议与隐私 | ①② | `AppRouter` 的 route union 与 settings pages；关于可转协议、BYOK 分支可转隐私。账户受管理时部分入口由协议表单、账号设置提供 |
| 云同步独立页 | ② | 当前仍有 `设置 → 通用设置 → 云同步` 的 `syncSettings` 路由，受 managed 分支控制。旧顶层或「我的」独立卡片没有现用入口。保留现有页及状态 |
| 历史云同步授权确认 | ②／历史变体 ⑥ | 共用 `CloudSyncConsentDialog` 在显式登录/注册资料完成后和设置开关中可达，`f8a7248` 后重新接入明确场景。旧自动弹出路径与当前路径分读；保留共用 UI |
| 独立照片授权开关、设备授权接口 | UI ⑥，协议 ④ | 当前开关为账号级健康与原图授权。`/photos/consent`、旧回执和客户端设备权限策略服务老客户端；本机拍照与媒体授权仍有效 |
| 历史独立版：AI Key 设置、Key 测试确认、供应商拒绝恢复 | ②④ | `aiKey` 路由由 BYOK 设置、食谱或餐食异常入口进入。托管版隐藏正式入口，预览/生产构建的 Key/Mock 分支不能仅凭托管真机结果处置 |
| 食谱列表、分类、搜索、详情、AI Dock | ①② | 本地或远端目录，详情返回保持当前面板；选标签离开、主动关闭、账号卸载会断开会话。旧重试 UI 无现用按钮。同 operationId 恢复轮询可达 |
| 内部诊断、独立 native-test、PhotoTemp 原型、single-request | ④⑤ | `App.tsx:51–56`、`featureFlags.ts`、app/eas 配置与 Metro alias。病理路径及假传输有来源；两种生产 Bundle 确认诊断标记缺席 |
| Web 手机壳、内存账号和 SQLite、装配替身 | ⑤ | `npm run web` 启动本机预览，Metro 配置 Web WASM 和跨域隔离，托管预览使用合成账号，拒绝真实 AI。不能外推 Android 权限、Picker、Keychain 等行为 |
| 旧品牌变体、图标和静态资源 | ①④⑦ | 当前启动图片/配置、遮罩、主题图标及 321 张食谱封面有配置、组件或生成映射依赖。旧 `foreground.png`、`icon.png` 与 `mascot.svg` 不是当前运行时输入，但仍由 `generate-brand-art.mjs` 生成并涉及设计档案；未确认生成器与历史资产的保留价值，不计入安全清理 |
| 旧清理/重置操作、档案历史查询 | ③④⑤ | 全量清理控制器入口目前只有测试引用；服务器 reset、代次清理、旧操作幂等及升级保护仍可达。历史计划查询由显式参数读取，未发现现用独立历史 UI。保留接口和数据 |

## D. 可清理代码与冗余

| 项目 | 可证实的清理范围 | 删除前后的验证 |
|---|---|---|
| S-04 两个相机状态 | `recognizing` 和 `saved_no_key` 对应 JSX、只服务这两个状态的 callbacks/props 和状态字面量，直接范围约 33 行；连同必然孤立的账号／managed／push 依赖和 `keyState` 形参约 38 行。用现有详情替代其测试覆盖 | 比较所有状态写入，验证 App/内部/预览入口，保留共享 `RecognitionProgressScreen`、已确认视觉和异常流程 |
| `ProfileSummary` 的 `now` 形参及随附传递 | `ProfileSummary.tsx:34` 内未读取，通过调用关系确认是纯多余参数；约 1–4 处行内变更。测试严格未使用检查另发现 3 个未使用 test 参数 | 类型检查、档案页面和「我的」UI 测试。当前卡片的时间相关逻辑由 planning 状态提供 |
| 历史影子实现和资产 | 测试驱动的清除入口、旧 sync/照片协议、过去源码快照、脚本生成图、云同步诊断白名单和别名替身均有兼容或取证作用。多处本地/远端营养校验及后端 TS 合约拷贝属于跨平台/提供商契约 | 先核对生产 Bundle、协议快照、历史测试与 native autolink，维持生成器和契约检查 |

确定范围约 33–38 行业务代码，另有少量其他形参传递可去除。未确认资产、协议、历史保留物与测试直接渲染的兼容语义不计入。没有将仅凭 ESLint/TS 或命名命中的项作为删文件依据。

## E. 性能与可观测性

### E.1 本轮实测

本机 Node v24.22.1、SQLite 3.53.4。每组 120 轮，有识别内写入竞争场景，均无错误。冷启动行仅为连接与迁移阶段，每组 12 次。单位 ms，表内为 P95。

| 合成餐食总量 | 新库打开与迁移 | 同库重开 | 首页空闲／识别写入 | 详情空闲／识别写入 | 饮食空闲／识别写入 |
|---:|---:|---:|---:|---:|---:|
| 400 | 6.82 | 0.74 | 0.42／1.61 | 0.48／1.43 | 0.18／1.21 |
| 4,000 | 8.88 | 0.73 | 1.01／2.30 | 0.64／1.46 | 0.41／1.16 |
| 20,000 | 10.41 | 0.71 | 2.34／3.16 | 0.39／1.36 | 0.57／1.50 |

20,000 餐及 1,000 计划的回归查询计划如下。此组餐食分散于多日，不能作为同日极端量或 Android 桥开销的结论。

| 查询 | 计划及判断 |
|---|---|
| 首页日期、当日食物 | `idx_meals_statistics_date`、`idx_food_items_source_photo`。照片、任务、食物纠正相关子查询使用餐食/任务索引，有局部排序。SQL 一次执行中的索引探查与 JS 逐行 N+1 不同 |
| 详情 findMealRecord | 餐食主键、`idx_ai_jobs_meal_created`、照片和授权主键。原任务选择仍需业务修复 |
| 详情单餐看板及食物 | 实际计划使用日期索引找到候选，等值 ID 对照可用主键。见 S-05 |
| 当前营养计划、历史计划 | 当前扫描全表并临时排序，历史索引查找后仍临时排序。见 S-06 |
| 调试近期餐食 | `idx_meals_captured` 倒序访问，入口默认限制 50；非用户历史列表的加载策略 |

### E.2 源码结果和待验证成本

- **React、列表及动画。** 食谱主列表使用 FlatList、稳定的 recipe ID 和列数变化重挂载。首页近期餐食最多显示四项，记录页按统计日读取并分餐次 map，未发现一次渲染全历史。极端单日可测试列表行数、可见照片解码和滚动。根组件汇集导航、任务和快照，稳定回调和已存在的快照签名会限制无效更新。暂缺 render count、React Profiler、Android 帧耗时和 JS 线程证据。设置覆盖页重复轮询见 S-07。
- **照片与内存。** 文件迁移和缩略图生成与数据库生命周期分开，PhotoTemp 使用尺寸头读取和有效输入限制，详情缩略图区有缩略图，原图查看属于用户动作。AI 预处理缓存最多 2 项，Base64 字符总数上限为 8×1024²，数据集关闭时清理。云上传将最多 8 MiB 原图读成完整 Base64，再分 192 KiB 原始分块，恢复会累积 chunks 后拼接并校验。原图、Base64、字符串副本和解码可在峰值同时存在。服务端末块验证会在事务内解密、重新拼接并校验 JPEG；端到端的峰值、线程占用和成本尚待测量。
- **SQLite 写入和争用。** v18 迁移只改索引。同连接统一序列化并分 DEFERRED 读及 IMMEDIATE 写。快照/回执远端 apply 设置 guard 防止回写队列。一次处理大批待提交记录，以及计划依赖反向到达时反复扫描 deferred 数组，可能放大锁持有和 SQL 查询量。先用典型与逆序计划链量测。没有本轮证据支持删除现存索引。
- **FastAPI、PG 和网络。** Web API 多数业务 handler 是同步函数并由 FastAPI 工作线程运行；ASGI 中间件单独处理请求限额和并发。`schemas.py:34–53` 却在 Pydantic 请求验证中执行 Base64 解码、SHA-256 和 Pillow `image.load()`，该阶段位于同步 handler 进入工作线程之前，存在阻塞 ASGI 事件循环的源码风险，实际延迟待测。SQLAlchemy session 使用上下文管理，PG 有连接 pre-ping 和连接超时。账号写入、照片最终校验、批量加密涉及事务和线程占用。Worker 的队列/租约探查按 tick 执行、清理有批上限，真实负载下的池饱和、锁冲突及闲置成本需独立 PG 证据。
- **性能优先级。** 先排除跨账号和任务正确性问题；再核对已确定重复的同步状态查询、请求体验证的事件循环占用、最重照片上传恢复峰值和同日极端列表。Pydantic 阻塞点优先做最大允许图片的并发延迟测量，未测量前不升级为高影响缺陷。S-05/S-06 有查询计划证据，当前规模满足时可后置。复用 [历史工程性能证据](ENGINEERING_REVIEW_HISTORY.md) 和 [历史 Android 冷启动测量](ANDROID_RELEASE_HISTORY.md)，按其原始构建及设备条件解读。

## F. 模块化整改方案

### F.1 文件与函数排行

排行包括运行时实现、历史迁移、装配及 ORM 模型。是否拆分取决于调用接口、变更原因与回归成本。

| 排名 | 文件 | 物理行 |
|---:|---|---:|
| 1 | `health-ai-app/src/infrastructure/persistence/mealRepository.ts` | **1,105** |
| 2 | `backend/app/health_sync.py` | **1,102** |
| 3 | `backend/app/queue.py` | **1,096** |
| 4 | `health-ai-app/src/application/cloudSync.ts` | 759 |
| 5 | `health-ai-app/src/features/meals/MealResultScreen.tsx` | 680 |
| 6 | `health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempStore.kt` | 652 |
| 7 | `health-ai-app/src/application/jobRunner.ts` | 650 |
| 8 | `backend/app/auth.py` | 624 |
| 9 | `health-ai-app/src/infrastructure/persistence/migrations.ts` | 601 |
| 10 | `backend/app/db.py` | 576 |
| 11 | `backend/app/main.py` | 531 |
| 12 | `health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts` | 521 |

| 主要函数（AST 物理跨度，含内部函数） | 起始行 | 行数 | 集中职责 |
|---|---:|---:|---|
| `MealResultScreen` | 38 | 605 | 编辑、重试、展示与多个确认流程 |
| `Auth.install` | 236 | 314 | 登录注册、协议、会话与账号生命周期路由 |
| `usePhotoCapture` | 27 | 309 | 相机、Picker、补记、提交、追踪文件 |
| `create_app` | 259 | 273 | 配置、依赖、鉴权、异常处理、AI 路由 |
| `RecipeAssistantDock` | 60 | 249 | 动画、手势、键盘、聊天显示 |
| `install_photo_routes` | 236 | 236 | 照片授权、清单、传输、校验 |
| `createRemoteRecipeCatalog` | 69 | 235 | 远端目录、缓存文件和并发下载 |
| `AccountBoundary` | 27 | 229 | 会话、数据集切换、路由与授权 |
| `AccountScreen` | 28 | 220 | 认证与账号表单 |
| `HealthProfileScreen` | 34 | 186 | 向导、档案和计划呈现 |
| `MealRoute` | 39 | 184 | 详情读取、原任务追踪、照片恢复和业务操作 |
| `HealthSync.apply`／`HealthSync.push` | 657／814 | 156／156 | 冲突合并、批次去重、回执 |
| `RequestLimits.__call__` | 96 | 154 | 负载、权限分组、并发与接收流 |
| `useRecipeSession` | 35 | 112 | 会话代次、恢复查询与浏览状态 |

`useAppLifecycle` 142 行、`useLocalSnapshot` 143 行、`useJobQueue` 140 行和 `AppRouter` 136 行包含若干局部回调。回调的复杂度与外层跨度分别评估。Android PhotoTempStore 的主要职责集中为文件原子写入、恢复和清理，以阶段合同和原生测试为拆分前提。

### F.2 实施候选

| 优先级和文件 | 当前困难与候选模块 | 调整范围、接口和依赖 | 风险与回归 |
|---|---|---|---|
| 高 · `MealResultScreen.tsx` 680、`MealRoute.tsx` 222、`mealRepository.ts` 1,105 | 路由推导任务、仓储选最新任务、UI 再推导进度。先在现有 `mealDetail` 用例聚合按任务定位的视图；结果页内部按「餐食编辑」与「照片及识别结果」分离。仓储中把读取视图与写入状态的职责集中 | App route → reader/业务用例 → SQL，UI 消费原任务和来源照片。保留页面公共 props、`findMealRecord` 现有默认读取语义，并保持历史快照、照片归属 | 高；既有首识别、S-13 终态重试、补记、追加、重拍、纠正、删除以及大图结果布局回归。先修状态再评估视图提取 |
| 高 · `cloudSync.ts` 759、`cloudSyncRepository.ts` 521、`nativeRuntime.ts` 167 | 协议解析、状态机、账号授权、队列回执和 UI 通知混在一个控制流程。提取纯同步协议校验；在现有仓储集中事务回执应用和远端写入结果 | Controller 继续提供启动、状态、撤回、手动同步、订阅和关闭。数据库所有者、会话凭证和生命周期在装配时绑定。控制器依赖同步传输和仓储，仓储无需依赖会话 | 高；S-01/S-03、撤回重开、断点、失败批次、快照、重放、删除、照片续传及换机 |
| 中 · `jobRunner.ts` 650、`recipeAssistant.ts` 260 | BYOK 与托管任务在保存、发送、轮询、错误分类上有重复入口，已存在共同轮询工具。将托管识别提交流和状态恢复收在同一个运行模块，复用 `gatewayPolling` 及既有状态转换。食谱用例保留单独业务契约 | 保持 `runPendingJobs`、abort 和通知接口；同 operationId、关键存档、授权预算与发送顺序贯穿旧数据。会话 Hook 继续管理运行时状态 | 高；队列串行、快速连点、取消前后、暂态、响应丢失、结算和 BYOK 单次请求回归。优先完成 S-02／S-13 |
| 中 · `AccountBoundary.tsx` 255、`auth.py` 624、`main.py` 531 | 前端切换动作与页面挂载交织。后端 route registration 把鉴权、会话与业务响应集中在安装函数。前端把切换资源时序归入现有 runtime；后端按账号路由与 AI 路由归类依赖 | 保留路由、HTTP 错误、OpenAPI、dataset lease 和 UI 组件入口。依赖方向为界面 → 会话动作 → runtime；FastAPI 路由 → 现有 Auth 与 Queue | 中高；启动、重登、会话竞争、失败后的旧数据保护、协议、软注销和 PG 行锁套件 |
| 中 · `health_sync.py` 1,102、`meal_photos.py` 471、`queue.py` 1,096 | 服务端同步的批次持久化、领域合并、快照构建与路由集中；队列的调度及资金结算需跨文件理解。先抽离纯合并规则，账本状态变换仍以同一事务为准；后续将队列结算与已存在的预算、发送限制、对账模块聚合 | 保持 `HealthSync` 与 `Queue` 的调用接口，SQLAlchemy session 显式传给同事务实现。依赖从路由到同步/照片、从 Worker 到队列再到限额/结算，避免反向依赖引入新的锁顺序 | 高；真实 PG 锁/幂等、快照和照片一致性、停派发、lease 过期、unknown 对账及 Mock Provider 全套 |
| 低 · `PhotoTempStore.kt` 652、`migrations.ts` 601、`db.py` 576 | PhotoTemp 生命周期方法相邻，迁移及 ORM 文件是集中结构定义。现阶段保留，等待可复现的复杂度或变更需求 | 如后续拆 PhotoTemp，保留 native 模块导出、文件 ID、发布原子性与进程死亡恢复语义。SQLite 迁移历史及 Alembic 顺序作为验收基线 | 中高；进程杀死、坏文件、覆盖窗口、原生调试构建与旧库迁移 |

## G. 业务与工程覆盖对账

| 范围 | 已核对的链路和关键边界 | 仍需验证或已有证据限制 |
|---|---|---|
| 启动与账号 | 本地启动、懒加载账号边界、session restore、独立 dataset、lease 关闭、协议、过期登录和失败重试。网关对首识别前有 owner/phase/协议检查；旧数据集同步发送的问题见 S-01 | 真机前后台切换和旧 SecureStore 状态按既有验收。原生卸载、进程恢复和真实账号当前状态本轮未验证 |
| 饮食与照片 | 快门/Picker → 私有暂存 → SQLite 写入 → 定向队列 → 进度/详情；clientOpId、事务和照片/食物来源保护。检查追加、确认、局部纠正、摄入比例、相片删除、重拍恢复和缺图重试 | vc66 已知首识别状态与结果页仍阻断，S-13 另确认终态重试空转。Mock 自动化不能替代多张照片的 Android 原始解码和视觉回归 |
| 食谱 | 本地生成库/远端版本、搜索筛选、详情导航及基于目录 ID 的匹配。面板入详情保持、主动关闭结束、账号解绑时清理、迟到结果进行代次隔离。恢复按 operationId GET | S-02 是关闭与真正发送之间的缺口。Web 和 Jest 可覆盖状态，Android 键盘、过渡及手势仍待原生 |
| 档案及营养 | 计划的草稿/已确认、生效时间、同版本确认排序、复核/回拨、营养汇总边界、4 时统计日。客户端通过 `weight_entries` 实现体重存储及同步，独立体重历史界面无当前入口 | 首页用当前有效目标作参考，历史快照保留各自结果。跨 DST/设备时钟及不同步数据的端到端证据有限 |
| 云同步与照片 | 授权、快照、游标、批次/operation 幂等、冲突归档、outbox 隔离、代次与删除防复活。照片按账号/餐食/指纹、回执、续传偏移及恢复校验；撤回和上传在后端采用账号事务锁 | 新发现见 S-01/S-03。已有例外及 PostgreSQL 隔离验证范围见上。大文件、长快照和设备缓存需真机或独立环境测量 |
| AI、权限与费用 | `visionGateway` 提交 operationId 和幂等头；客户端会话校验当前协议，服务端校验 active 账号、预留、发送限额、租约/fence、结算、释放和 unknown。Worker 与 API 密钥挂载分离，生产 API 禁止供应商文件。输入/输出校验、有效食品与营养边界有契约和失效路径 | 服务端新建任务未强制当前协议回执，见 S-12。本地 BYOK Key 在 SecureStore，为独立模式。服务端 `ai_payloads` 加密最长 24h，任务结束或取消清理；`ai_results` 加密最长 7 天。客户端本机可有识别快照与元数据，食谱只保存请求元数据。日志和文本扫描未见已知模式泄露，运行态日志与真实派发未测 |
| Android、Web、构建和部署 | Expo 插件、相机、媒体权限、PhotoTemp/FileProvider、应用 ID、Metro 隔离、Compose 角色及运行镜像边界；`Dockerfile` 运行层复制代码和迁移，验证层另含测试。构建用合成 fixture、客户端及后端锁定依赖路径已对账 | 签名静态取证无法代替当前真机升级；锁定依赖没有做联网漏洞库和授权扫描；生产工具的运行配置按历史记录 |
| 测试质量 | SQLite 真实库和后端队列/授权测试比单纯渲染 Mock 更接近业务；现有 Jest 适合断言交互和时序。部分集成测试以替身和构建开关阻止外网，但没有全局网络拒绝 setup；`verify` 不含 Android JVM／仪器测试。测试源锚点、直接注入旧状态及请求发起边界有明确缺口 | 应优先补窄的业务回归。当前自动化中的视觉/字符串检查无法替代已确认 UI 的截图对照。PG 跳过用例须在独立 PG 运行，原生测试需独立执行 |

## H. 建议整改顺序及完成条件

1. **先关闭数据归属窗口。** 单独整改 S-01，覆盖同账号正常轮换、旧请求在发送前失效，以及同路径授权/撤回等入口。用两账号合成环境和 SQLite 门闩确认账号切换。未确认整改范围前保持现有发布状态。
2. **修复授权与核心流程。** 先补 S-12 服务端协议准入，再处理 S-02 关闭发送边界和 S-03 合并回执刷新；修复 vc66 首识别原任务追踪和照片引用，并按已确认结果页基准验收。S-13 必须在同一任务状态合同下恢复终态重试，保留 unknown 不重发、内存会话和费用对账语义。
3. **处理确认的性能成本。** 先以查询计数收敛 S-07；测量最大图片请求体验证的事件循环延迟，再按实际收益评估 S-05、S-06 和照片内存。将大历史和单日极端场景纳入可重复基准。
4. **经确认后清理与拆分。** 处理 S-04 与无用参数，更新历史构建入口和测试，优先选择与已修状态缺陷相关的模块分离。逐批保留已有 UI、数据库与网络契约。
5. **完整验收再发布。** 客户端 verify、后端隔离 PG 与迁移、Android JVM／仪器测试、合成双设备同步/照片、协议准入、授权撤回、Mock 账本和旧版输入兼容。再在另行授权的发布窗口进行 Android 真机及生产版本对账。正式合规和真实 AI 放行沿用独立决策。

本次交付为审查报告。整改范围由项目所有者确认后进入实施。
