# AI 健康管理 App｜全项目工程级代码审计报告

**审计日期：** 2026-11-03（Asia/Shanghai）  
**审计对象：** `/Users/initial512/Desktop/AI健康APP/health-ai-app`  
**基线提交：** `65407bcda2178394b44699ad9cc5bf56bd8b151c`（分支 `ui/orea-redesign`）  
**审计方式：** 只读代码检查、现有脚本验证、静态引用追踪和本地 APK 元数据检查。未修改生产代码、数据库、依赖、APK 或设备；未发起真实 DeepSeek 请求，未重新构建。

## 1. 项目健康度概览

### 基线与工程结构

Git 仓库根目录实际位于 `/Users/initial512/Desktop/AI健康APP`，App 是其中的 `health-ai-app/` 子目录。审计开始时分支为 `ui/orea-redesign`，完整 SHA 为 `65407bcda2178394b44699ad9cc5bf56bd8b151c`，工作区无未提交修改。未发现需要保留的 Gorkbot 未提交修改；审计只读期间也没有改动生产文件。

工程主要结构如下：

```text
App.tsx                         路由壳、应用生命周期、队列与相机/相册流程
src/app                        导航、feature flags、本地恢复
src/application                用例、队列、Key、照片提交与维护
src/bootstrap                  Expo/数据库依赖装配
src/config                     构建变体与预览功能配置
src/domain                     健康、饮食、营养、日期等纯业务逻辑
src/features                   首页、记录、餐食、健康档案、Key 等界面
src/infrastructure             SQLite Repository、DeepSeek、文件、密钥、原生配置
src/ui                         Moonlight/Orea 共用界面与主题
modules/native-config          Expo 本地模块与 Android Kotlin 实现
__tests__                      Node 内置测试运行器下的单元、SQL 与源码守卫测试
android                        本地 Android 工程（EAS 当前忽略该目录）
```

`src/` 下有 95 个文件；`App.tsx` 共 417 行。`modules/native-config/` 下有 125 个受 Git 跟踪文件，其中 117 个位于已跟踪的 `android/build/` 生成目录；该目录不是运行时 Kotlin 源码。`package-lock.json` 为 lockfileVersion 3，根依赖与 `package.json` 一致。Node 为 24.22.1，npm 为 11.19.1；工程声明 Node `^22.13.0 || ^24.3.0`。依赖版本为 Expo 58.0.19、React 19.3.0、React Native 0.88.0。

### 版本、构建产物与测试基线

| 项目 | 当前检查结果 |
|---|---|
| `package.json` / lock 根版本 | 0.2.1 |
| `app.json` | 0.2.2，Android `versionCode` 7 |
| `src/app/version.ts` | 0.2.1，Android 版本码 6 |
| 自动化测试 | 29 个 `*.test.ts` 文件；当前共 300 项，299 通过、1 失败、0 skipped、0 todo |
| 最新命名的正式预览 APK | `AI健康管理-0.2.1-preview-2660ebd0.apk`，84,904,098 bytes；包名 `com.aihealth.mvp`，versionName 0.2.1、versionCode 6；SHA-256 `125fc60fe5768c1985d7701a62dac94c718e7f856301dd4e6ea77c08e900833c` |
| APK 对应的 EAS 元数据 | `docs/integration-021/build-metadata.json` 记录源 SHA `5e443511acd6156fbb2eab2caf594abaff7f834e`、版本 0.2.1/code 6、构建时间 2026-10-31 |

当前 HEAD 是 2026-11-03 的提交；历史构建源 SHA 和 APK 版本都与当前代码不一致，且当前代码的 0.2.2/code 7 与 App 内版本常量不一致。因此该 APK 不能作为当前 checkout 的可验证构建产物。现存 `docs/design/orea-redesign/v13/REPORT.md` 是历史设计报告；HEAD 中已有其后的 UI 改动，但没有在本次审计中找到可证明对应当前 SHA 的新 APK 或设备运行记录。历史报告中的测试结果没有用作本次测试结果。

### 当前验证结果

| 命令 / 检查 | 结果 |
|---|---|
| `npm run typecheck` | 通过（由 `npm run verify` 执行） |
| `npm run lint` | 通过（由 `npm run verify` 执行） |
| `npm test` | 300 项中 299 通过、1 失败、无 skip；失败是版本一致性断言 |
| `npm run verify` | 失败；测试失败后因 `&&` 短路，内含的 `scan:secrets` 未执行 |
| `npm run scan:secrets` | 单独执行通过：扫描 534 个文件，未发现疑似真实 DeepSeek Key |
| 原生目录扩展密钥扫描 | 对 Android / NativeConfig 原生目录扫描 579 个文件，通过 |
| APK 内 JS bundle 字符串扫描 | 旧正式预览 APK 未发现 Key 形态字符串；native-test APK 命中的是测试假值，不是生产 Key |
| Expo Android autolinking | `expo-modules-autolinking resolve --platform android --json` 成功解析 `@ai-health/native-config` |
| `git diff --check` | 通过 |
| `npm run deps:check` | 网络不可用，Expo 明确提示离线依赖映射不可靠；兼容性仍为 NOT_VERIFIED |

测试主要在 Node `node:test` 中运行；部分 Repository 测试用 Node SQLite 执行相同 SQL，DeepSeek 网络由 mock/transport gate 隔离。若干 UI 守卫测试读取源码并匹配字符串或正则（如 `home-navigation.test.ts`、`camera-policy.test.ts`、`wave1-guards.test.ts`），不能代替 React Native 页面渲染或 Android 真机交互。未连接设备、未测真机动画/权限/键盘，也没有运行当前 SHA 的 APK。

## 2. 问题清单（按严重程度排序）

本次未发现可证实的 P0 问题。以下 P1/P2/P3 均为静态代码证据；标出的性能和 EAS 上传结果不代表已在真机或服务器端实际测量。

### AUD-01｜P1｜版本源不同步，当前验证失败且 APK 落后于代码

- **文件与行号：** `package.json:3`；`app.json:5,22`；`src/app/version.ts:1-3`；`__tests__/wave1.test.ts:196-205`；`src/features/me/StaticScreens.tsx:69`。
- **代码证据：** `app.json` 是 0.2.2/code 7；package、App 内版本常量和测试期望仍是 0.2.1/code 6。`npm run verify` 的唯一失败是测试断言 app.json 与这些旧值一致。Me 页面读取 `version.ts`，因此当前配置构建出的 APK 可能仍显示旧版本。现存预览 APK 的元数据和源 SHA 也属于旧版本/旧提交。
- **触发条件：** 运行 `npm run verify`；或从当前分支构建、展示版本、发布 APK。
- **实际影响：** 当前质量门禁必红，版本展示和安装包版本元数据可分叉，无法凭手上 APK 验证新 UI。
- **推荐修复：** 先确定唯一权威版本与 Android versionCode，再同步 package、App 常量及测试；改为由配置派生或通过一个一致性测试校验，避免测试把旧版本写死。正式验证应使用带当前 SHA/构建号的全新产物。
- **预估范围：** 3–5 个配置、常量和测试文件；另需之后按批准流程构建验证。
- **回归风险：** versionCode 选择错误会影响 Android 升级覆盖；若只改测试预期而未统一版本源，会掩盖问题。
- **可安全自动修复：** 否，版本号/code 需要产品发布决策；本轮未构建。

### AUD-02｜P2｜EAS 有效忽略规则没有排除浅层 Git 元数据和已跟踪的原生构建缓存

- **文件与行号：** 仓库根有效配置 `../.easignore:25-42`；App 子目录的 `.easignore:31-38`；`package.json:18-19`；`eas.json:1-5`；目录 `modules/native-config/android/build/`。
- **代码证据：** Git 根在 App 上一级。Expo 文档说明 EAS 只读取 Git 仓库根的 `.easignore`；根文件没有 `.git` 排除规则，也没有排除 `health-ai-app/modules/native-config/android/build/` 的规则。仓库根 `.easignore` 会排除 `/docs/`、测试目录和 root Android 工程，因此历史 `docs/` 证据被配置排除；但 `.git` 不在排除项内。App 子目录 `.easignore` 虽写了 `.git/`，在此 monorepo 结构下不是生效配置。`package.json` 的 EAS 脚本直接调用 `eas build`，`eas.json` 未要求 commit，未指定 `EAS_NO_VCS=1`。本地 `modules/native-config/android/build/` 有 117 个已跟踪文件，约 1 MB。
- **触发条件：** 从 App 目录执行 `npm run build:apk:android` 或 `npm run build:dev:android`，走默认 EAS VCS 工作流。
- **实际影响：** 按 Expo 对默认工作流的说明，归档包含浅层 `.git`；可能带入当前提交/分支等 VCS 元数据。已跟踪的 Kotlin/Gradle 增量缓存和 debug AAR 也进入项目源集合，增加无用归档内容并混淆“实际编译输入”。这不是全量 Git 历史泄露的证据；当前根配置确实排除了 `docs/` 和历史报告。由于本轮没有运行 `eas build:inspect`，归档文件清单仍未实测。
- **推荐修复：** 在仓库根 `.easignore` 明确排除 `.git/` 与 `health-ai-app/modules/native-config/android/build/`；确认 App 子目录规则与根规则统一；为本地构建提供可审查的 allowlist/export 流程。按 Expo 建议用 archive inspect 检查后再发起下一次真实构建。
- **预估范围：** 1 个有效 ignore 文件和 1 个构建脚本/流程；移除跟踪生成物时另需一次明确的 Git 清理。
- **回归风险：** 忽略规则过宽可能把 NativeConfig Kotlin 源码也排除，导致自动链接成功但云构建缺模块。
- **可安全自动修复：** 配置补充可以安全审查；删除已跟踪生成物仍需确认后单独实施。本轮未改动。
- **依据：** [Expo：EAS 项目上传流程](https://docs.expo.dev/build-reference/project-upload/)；[Expo：`.easignore` 规则与归档检查](https://docs.expo.dev/build-reference/easignore/)。

### AUD-03｜P2｜本地 transport 被阻止时误记为“可能已送达”并消耗授权额度

- **文件与行号：** `src/infrastructure/deepseek/client.ts:67-70`；`src/application/jobRunner.ts:189-217`；`src/infrastructure/persistence/mealRepository.ts:201-223`；`src/application/recoveryCoordinator.ts:15-21`。
- **代码证据：** transport gate 无法选择 fetch 时返回 `transportBlocked: true`、`httpStatus: null`，而且该分支发生在任何 `fetch` 之前。任务执行器在调用 client 前已通过 `reserveRequest` 扣减 `remaining_requests` 并写入 `reserved`；随后对所有 `httpStatus === null` 统一调用 `markDeliveryUncertain`，不区分本地明确未发出的请求和网络超时。
- **触发条件：** 用户明确提交照片并完成逐任务授权，但 Android NativeConfig/transport 身份不可用或被 gate 阻止；显式 `submitted` permit 可绕过自动队列的 native-snapshot permit 检查，最终到达 transport gate。
- **实际影响：** 没有请求发出，却把额度留在不确定状态，提示“请求可能已送达”，要求用户额外确认；该路径不会造成实际 DeepSeek 收费，但错误消耗用户请求预算并造成误导。
- **推荐修复：** 在 `transportBlocked` 明确分支下将 attempt 记为 `not_sent`、退回预留额度并将任务置为本地配置失败；只有真实网络结果不确定时保留 `delivery_uncertain`。增加不触网的 Repository/queue 测试验证额度、attempt 和任务状态。
- **预估范围：** 2 个生产文件及 1–2 个队列测试。
- **回归风险：** 若把真正网络超时也误归为 `not_sent`，用户可能自动重发并重复收费；必须依据明确 transport 标志区分。
- **可安全自动修复：** 否，涉及费用状态机；需要针对重试和迁移回归测试。

### AUD-04｜P2｜重测已保存 Key 成功后会唤醒旧的已授权任务，确认文案未明确说明

- **文件与行号：** `src/features/me/AiKeyScreen.tsx:61-77,127-134`；`App.tsx:340-342`；`src/application/keySetup.ts:143-157`；`src/infrastructure/persistence/mealRepository.ts:107-119`。
- **代码证据：** Key 测试/重测成功后 `AiKeyScreen` 调用 `onStartQueue`；App 将其映射为 `runQueue(deps, 'key_verified')`。成功重测保留原 Key 实例并清除 pause reason。确认弹层告知一次内置测试图可能收费、待识别照片不会因此获得授权，但未说明同一 Key 下先前已单独授权、额度仍有效的任务可能立即恢复。
- **触发条件：** 本地存在同一 Key 实例下已授权且仍可领取的多条任务；用户在 Key 页面同意重测并测试。
- **实际影响：** 除内置测试调用外，确认一次 Key 重测可能恢复多个已授权任务并产生额外请求/费用。数据库仍要求每条任务原有 `state='granted'`、剩余额度大于零且 Key 实例匹配；未发现绕过逐任务授权或把新任务自动授权的路径。问题是用户对“一次确认会恢复多少已授权任务”缺少即时认知。
- **推荐修复：** 测试前区分“测试 Key”和“恢复待处理任务”；若有已授权任务，展示数量及每条剩余请求数，并让恢复队列成为单独明确操作。
- **预估范围：** Key 页面提示/状态读取、队列调用条件和对应测试，约 2–4 个文件。
- **回归风险：** 改成完全不自动恢复可能令用户认为识别卡住；需保留可发现、可显式恢复的入口。
- **可安全自动修复：** 否，涉及用户收费意图与产品流程。

### AUD-05｜P2｜新 UI 的关键交互没有被真正渲染或真机驱动

- **文件与行号：** `package.json:14-16`；源码匹配示例 `__tests__/home-navigation.test.ts:6-25`、`__tests__/camera-policy.test.ts:48-75`、`__tests__/wave1-guards.test.ts:15-73`。
- **代码证据：** 当前测试命令使用 Node 内置测试运行器；上述交互测试读取 `.tsx` 源码并断言字符串、正则或结构，没有挂载 React Native 组件，也未驱动 Android 权限弹层、系统相册、手势或键盘。另有领域/Repository 行为测试，但不能证明组件回调及渲染状态在设备上正确。
- **触发条件：** UI 文案或 JSX 结构符合正则而真实状态连接/系统行为失效，或 OEM 权限/返回行为与 mock 不同。
- **实际影响：** 测试可以在入口不可达、组件状态不同步、真实系统弹层行为异常时仍通过；本轮除了静态追踪，没有当前 APK 的交互证据。
- **推荐修复：** 后续修复批次增加少量真实组件交互测试覆盖导航、相机/相册授权拒绝与取消、档案确认、Key 提示和删除确认；另在目标 Android 版本做权限/返回/键盘验收。保留现有源码守卫用于架构约束，但不作为行为测试替代品。
- **预估范围：** 新增测试基础设施和 5–8 个重点交互用例；不需要先重构所有页面。
- **回归风险：** UI 测试可能因动画、系统权限环境导致脆弱；需要稳定的测试 ID、权限适配器和少量端到端场景。
- **可安全自动修复：** 否，需选定支持的 React Native 测试/设备验证方式；本轮未安装测试依赖。

### AUD-06｜P2｜App.tsx 同时承担过多应用流程，并在队列运行时高频重复读取

- **文件与行号：** `App.tsx:69-116,128-150,153-232,236-260,272-322,330-410`。
- **代码证据：** 单个 App 组件包含依赖初始化、路由栈、返回键、AppState/网络监听、队列启动/轮询、相机与相册选择、照片保存、首页/记录/详情数据读取及所有路由映射。`refresh` 每次本机快照发布都会 `setVersion`（145）；队列运行期间 timer 每 2 秒调用一次 `refresh`（236-240），记录页 effect 依赖该 `version`，并重新执行 `loadDashboard` 与 `listRecordDates`（244-251）。
- **触发条件：** 队列运行超过 2 秒且 App 活跃；如果记录页仍为当前路由，其页面数据读取随本地快照更新重复执行。
- **实际影响：** 有代码证据证明重复本机读取、状态发布和跨关注域的组件更新；实际掉帧/电量影响没有真机测量，不能据此宣称已经出现性能故障。职责集中也增加修改导航、队列或照片流程时的回归面。
- **推荐修复：** 分阶段提取 `useLocalSnapshot`、`useQueueRuntime` 和 `usePhotoCaptureFlow`，App 保留依赖装配及 route shell；队列状态与本地健康/饮食快照分离，只有相关记录变更时刷新记录页。先加行为测试，后拆分。
- **预估范围：** 3–6 个模块文件与 App 的少量接线改动。
- **回归风险：** Hook 生命周期、StrictMode/重挂载、AbortController、定时器重复注册、返回键优先级和重复队列触发。
- **可安全自动修复：** 否，需结合现有生命周期测试逐步实施。

### AUD-07｜P2｜饮食记录行按当天全量渲染，没有虚拟化

- **文件与行号：** `src/ui/moonlight/Page.tsx:27-48`；`src/features/records/RecordsScreen.tsx:50-71`。
- **代码证据：** 通用页面使用 `ScrollView`；记录页将每餐分组后以 `group.map` 一次性创建所有当日行，没有 `FlatList`/`SectionList`。首页只展示有限条近期记录，风险集中在记录页。
- **触发条件：** 用户从相册连续补录大量照片，或未来支持批量/历史导入，导致单日记录明显增多。
- **实际影响：** 当行数大时会增加首次渲染和 React 节点数量；当前日常数据行数、内存和帧率未测，暂不能判定已造成性能问题。
- **推荐修复：** 先记录真实单日行数和低端 Android 渲染指标；达到阈值后将分组视图改为扁平化 `SectionList` 或虚拟列表，维持日期分组与空/筛选状态。
- **预估范围：** 1 个列表页面及其测试。
- **回归风险：** 日期/筛选分组、滚动位置、动态行高和详情点击索引。
- **可安全自动修复：** 否，先量化数据规模再决定是否改。

## 3. 功能接线与回归检查

| 区域 | 静态代码检查结论 | 当前验证边界 |
|---|---|---|
| 首页数据与刷新 | 首页从 `DashboardState`/Repository 数据展示；App 有初次加载、回前台刷新、网络恢复、重试和定时读取。 | Node/mock 测试覆盖域逻辑与读取路径；没有当前 APK 实测刷新体验。高频重复读取见 AUD-06。 |
| 底部导航 | 记录、相机和“我的”均接入真实路由/动作。**当前 `OreaTabs` 实际有 5 个可见位置：**首页、饮食、记录一餐（中间加号）、运动、我的（`src/ui/oura/OreaTabs.tsx:8-22`）。运动页明确是“暂未接入”的占位（`src/features/dashboard/ExerciseScreen.tsx:6-13`）。若验收标准要求恰好 3 个底栏入口，代码与该标准不一致；当前可见设计文档不足以证明这是 UI 回归还是新设计选择，列为待确认的产品验收项，不冒充已证实缺陷。 |
| 相机、相册、权限与取消 | camera/library 都经 `pick` 与同一照片接收流程；权限拒绝、取消、挂载错误和 review 取消有分支；重复点击有锁。 | `camera-policy` 等含源码断言和 mock；没有真实 Android 权限/相册测试。 |
| 照片压缩与持久化 | 原图复制到 App 私有目录，临时文件校验后 rename；识别前另用 `imagePrep` 压缩；数据库写入失败会清理正式文件，启动时会清扫无引用孤儿。相机采集关闭 EXIF。 | 单测用 Node 文件适配器；未做进程强杀/极大图片的 Android 内存测试。文件与 SQLite 无跨系统原子事务，但有失败补偿和启动恢复。 |
| 五步健康档案 | Wizard、生日年龄、身高/体重、BMI、活动水平和档案摘要均接入；目标预览与确认流程存在，保留既有目标有明确分支。 | 领域/流程 Node 测试通过；未实测 Android 日期选择器、键盘、滚动和底部动作区遮挡。 |
| 饮食记录与详情 | 日期读取、空/加载/错误态、详情、删除、重拍、重试、相册补记入口均接到业务用例/Repository。 | Node SQLite 测试覆盖 SQL 状态；组件交互缺口见 AUD-05。 |
| AI Key 与识别状态 | Key 添加/替换/删除/重测、验证/暂停/失败提示和 Key 泄露自检存在；新的照片识别需明确逐任务授权。 | 仅 mock key 请求；没有真实 DeepSeek 或真实 Key。重测后旧已授权队列恢复需改善说明（AUD-04）。 |
| Android 返回与弹层 | App 有唯一 `BackHandler`；栈 pop 交给导航状态，`Modal` 使用 `onRequestClose`；底栏只在根级页面显示。 | 源码/导航守卫有覆盖；`predictiveBackGestureEnabled:false`，实际 OEM 手势动画未验证。 |
| 规划/占位功能 | `ExerciseScreen` 是清楚标注的未接入占位，没有隐藏实现或假数据输出。 | 归类为尚未开发的规划功能，不是伪称已完成的核心饮食缺陷。 |

未发现新 UI 直接 import DeepSeek client 或执行原始 SQL 的路径；健康档案 UI 调用 Health Repository 抽象，App composition root 负责其他 Repository 接线。未确认有隐藏但仍可触发的旧 AI 洞察页面入口；旧组件仅剩无引用 shim，见死代码清单。

## 4. 死代码与废弃资源

普通 import 搜索不能覆盖 Metro 动态别名、Expo autolinking、Kotlin 类、配置插件、EAS 入口和测试调用。本表先沿实际引用链核对；本轮没有安装 Knip 或修改依赖。

### 确定无运行时调用，属于清理候选

| 资源 | 证据与处理建议 |
|---|---|
| `src/features/ai/AiInsightsScreen.tsx:1-12` | 全仓代码引用搜索未找到 import/调用；App 的 `aiInsights` 路由直接渲染 `RecordsScreen`（`App.tsx:343-348`）。文件自述兼容旧入口，但当前路由没有使用它。可在确认无外部动态模块引用后删除；本轮未删。 |
| `App.tsx:89,124-125` 的 `localReadInProgress` | 全仓只有声明和写入，没有读取；对读流程不产生门禁或 UI 状态。确定是无效 ref，可随下一轮小清理移除。 |

### 疑似无用，需结合测试契约/动态调用再确认

| 资源 | 证据与谨慎项 |
|---|---|
| `src/app/featureFlags.ts:45-47,65-68,71-76` 的 `homeDockSlots`、`mealMenuItems`、`homeConditionRows` | 当前只被测试引用，不被运行时页面调用；对应入口/判断已在 `OreaTabs`、MealResult 和首页各自实现。函数可能仍作为旧 CR/行为契约的回归夹具，不建议只因测试内可达就立刻删除。 |
| `src/ui/oura/index.tsx:15,19` 的 `spacing`、`typography` exports | 工作区引用搜索无消费方。可能是预留的 Orea design tokens；先决定是否建立统一主题后再删。 |

### 确认仍在使用，不可按“旧名字”批量删除

- `src/ui/moonlight/` 的 `PageScaffold`、`Surface`、`Sheet`、`Icon`、主题等仍被当前健康档案、Key、记录与 Orea 页面调用；部分只是历史目录名。
- `ScoreRing`、`Card`、`OreaTabs`、`Texture`、`MealPhotoPlaceholder` 是当前页面实际组件；App 中队列运行检查、失败任务重排、洞察标题映射和 NativeConfig 源码也有实际调用链。
- `assets/brand/{icon,foreground,background,monochrome,splash-icon}.png` 被 `app.json` 的 icon、adaptive icon 或 splash 配置引用。
- `assets/moonlight-background.png` 没有当前 UI 的直接静态 import，但被 `scripts/export-preview-source.py` allowlist 引用；应先确认构建脚本契约再决定是否移除。
- Expo Camera、ImagePicker、MediaLibrary、ImageManipulator、SecureStore、SQLite、Network、Haptics、SVG、字体及日期选择依赖均有实际模块/配置引用。未发现可确信不再使用的 npm 依赖。
- `modules/native-config/android/build/` 是 117 个已跟踪的 Gradle/Kotlin 生成文件。它们不是应用运行时代码，NativeConfig 由 `expo-module.config.json` 和 Kotlin source 自动链接；构建可重生成这些文件。属于确定可从版本控制清理的生成资源候选，但 EAS ignore/删除动作留待确认后的修复轮次。

## 5. 重复代码与模块化建议

本节为后续建议，不在本轮实施。

| 建议 | 当前具体问题与文件 | 拆分边界与收益 | 回归风险 |
|---|---|---|---|
| 把 App 流程按生命周期边界拆 Hook | `App.tsx:69-410` 同时掌握导航、快照读取、队列/监听、相册相机和数据装载。 | 提取 `useLocalSnapshot`、`useQueueRuntime`、`usePhotoCaptureFlow`；App 保留 route shell 和依赖装配。改善单测边界，减少一次改动影响多个流程。 | effect 重挂载、监听器重复、系统返回栈、AbortController 与队列单例；必须先补行为覆盖。 |
| 记录页数据查询生命周期 | App 在一个 `version` 上同时耦合首页本地快照和记录页查询（`App.tsx:145,236-251`）。 | 以 repository mutation 版本或明确的 meal-data invalidation 驱动记录刷新；将 `loadDashboard`/`listRecordDates` 放入 `useRecordsData`。避免队列期间两秒一次重复读。 | 新增记录、删除、异步识别完成、跨日刷新时漏更新；需覆盖这些变化。 |
| 合并缩略图错误/空态 | 首页 `MoonlightHome.tsx:100-102` 和记录页 `RecordsScreen.tsx:78-80` 各自维护失败 state 与占位图。 | 提取展示层 `MealThumbnail`，允许 size/label/placeholder props；降低两处视觉和错误处理分叉。 | 首页与记录页尺寸、无障碍 label、错误回退不同，需保持调用方参数。 |
| 整理 Orea/Moonlight 设计 Token | `src/ui/oura/index.tsx:7-20` 和 `src/ui/moonlight/theme.tsx` 同时提供颜色/视觉 Token；当前新 Orea 页面仍依赖历史 Moonlight primitives。 | 先映射语义色、排版、圆角、阴影、动效，再以单一 Token 层作为新页面依赖；避免只改目录名或机械合并颜色。 | 对比度、无障碍、旧页面颜色与新 Orea 语义混淆。 |
| 统一动画时长 Token | `src/ui/oura/index.tsx:17` 定义 `motion`，但 `DietSummary.tsx:17` 另写 600ms；其它屏幕动画参数分散。 | 把重复的时长、缓动和 reduce-motion 策略收敛到小型 token/Hook。 | 改动节奏与 SVG 动画的兼容性；必须尊重 reduce-motion 并实测帧率。 |

没有证据表明相机与相册各有一套重复业务实现：目前它们共用 `pick` / `acceptPhoto` / `submitPhoto`，输入来源由 `captureSource` 区分。数据库读写主要集中于 Repository；UI 没有手写 SQL。没有发现明确循环依赖。不要为统一而把不同语义的详情大图、首页缩略图和相册预览合并成一个过度配置组件。

## 6. 安全审计结果

| 检查项 | 状态 | 结论与证据 |
|---|---|---|
| DeepSeek 新任务逐任务持久授权 | PASS | v4 建立 `job_cost_consents` 和 `job_request_attempts`；队列领取与预留额度均检查 grant、剩余额度和当前 Key 实例（`mealRepository.ts:107-119,201-215`）。新照片只有用户明确识别路径才写 consent。 |
| 旧任务默认 unknown/不自动收费 | PASS | v4 没有给旧 `ai_jobs` 补 grant；claim 使用 consent 内连接，因此没有 consent 行的旧任务无法领取。 |
| Key 测试不得绕过费用确认 | PASS | Key 测试需用户点击“同意并测试”；测试调用使用内置测试图。没有真实 Key/网络请求参与本次审计。 |
| Key 重测后恢复既有授权任务是否充分告知 | FAIL（交互告知） | 只在原授权、未耗尽、Key 实例匹配的条件下恢复；无授权绕过。但确认框未说明旧授权任务会随重测运行，详见 AUD-04。 |
| 当前 Key 实例与 task consent 匹配 | PASS | `claimNextJob` 与 `reserveRequest` 都检查 `key_instance_id`；替换 Key 产生新实例，旧 consent 不匹配。 |
| 预算耗尽后停止 | PASS | claim 与 reserve 都要求 `remaining_requests > 0`；reserve 在事务中原子扣减。 |
| delivery_uncertain 不自动重发 | PASS（一般网络结果）/ FAIL（本地阻止分类） | uncertain 状态不符合自动 claim 的 consent 条件；需显式重新授权。已证实的例外是本地 `transportBlocked` 也被记作 uncertain 并误扣额度，见 AUD-03。 |
| 重复领取/并发请求 | PASS（静态路径） | claim 在数据库事务中把 queued/retry_wait 原子转 processing；`jobRunner.ts:47-78` 用进程内 `activeRun` 合并并发触发。没有做 Android 并发压力测试。 |
| SQLite v1-v5 迁移连续性 | PASS（代码与 Node SQLite 测试） | 迁移按 1 到 5 递增，v4 授权表为新增表，v5 只加 `user_description` 列；未见 DROP/删表迁移。测试覆盖旧任务升级和业务数据保留；未在真实设备副本上做升级。 |
| 本地 DB 连接、事务和并发 | PASS（代码路径） | `expoSqlite.ts:21-34` 共享数据库初始化；`sqlDatabase.ts:27-57` 串行操作、`BEGIN IMMEDIATE` 和失败回滚。 |
| 文件与 SQLite 保存一致性 | PASS（有补偿，非跨介质原子事务） | 图片先临时写入再校验/rename，数据库单事务创建 meal/photo/job；DB 失败会删文件，启动恢复清孤儿（`photoStore.ts:37-58`、`submitPhoto.ts:54-89`、`keyAndMaintenance.ts:49-55`）。文件系统与 SQLite 不能组成一个原子事务；强杀恢复仅有 Node 测试，仍建议真机故障注入。 |
| 删除后复活/迟到 AI 覆盖 | PASS（静态路径） | 删除软标记 meal/photo 并取消 job；complete job 检查 processing 状态及 `deleted_at`，删除记录不会被迟到结果重建（`mealRepository.ts:290-305,399-420`）。 |
| NativeConfig 自动链接与配置门禁 | PASS（配置/静态） | 本轮 autolinking 能解析 Kotlin 模块；JS 校验 snapshot 请求号、版本、状态、字体缩放和单调序列；缺失/不可信 snapshot 令自动 recovery permit 返回 null（`nativeConfig.ts:9-34`、`recoveryCoordinator.ts:15-21`）。实际 APK 加载/字体配置变化仍未真机验证。 |
| 配置变化触发额外收费 | NOT_VERIFIED | 请求前检查配置并在调用前复检；代码没有证据显示配置读取会主动触发收费。两次复检间原生配置切换的极窄竞态未用设备故障注入验证。 |
| API Key 持久化位置 | PASS（静态） | Key Storage 适配器只使用 `expo-secure-store`；Android 关闭备份；未发现写入 SQLite/普通文件的路径。内存中短暂持有用户输入属于正常请求流程。 |
| Key 写日志/错误报告 | PASS（代码+扫描） | 统一 logger 有 Key/Bearer/Data URL 脱敏；源与原生目录扫描无真实 DeepSeek Key 命中。扫描不覆盖任意二进制内容中的所有隐私数据。 |
| 真实健康数据随 APK 打包 | NOT_VERIFIED（新产物） | 当前仓库未发现 `.sqlite`/`.db` 用户数据库文件，照片运行时写 App 私有目录；检查过的旧 APK bundle 未发现真实 Key。但该 APK 不是当前 SHA 的构建，未重新归档/构建来证明当前版本内容。 |
| EAS 归档含本地敏感证据 | FAIL（Git 元数据配置）；PASS（docs 目录排除配置） | 生效仓库根 `.easignore` 排除了 `/docs/` 与报告目录，但没有 `.git` 规则；默认 EAS 工作流会包含浅层 `.git`。未实际捕获新 archive。见 AUD-02。 |
| NativeConfig 缺失时自动请求安全拒绝 | PASS（自动触发）/ FAIL（状态准确性） | 自动触发对缺失 native config fail-closed；显式提交任务仍有逐任务用户授权，但若 transport 被本地阻止会造成 AUD-03 的错误 uncertain 状态。 |

本轮没有使用真实 DeepSeek Key，没有触发真实 DeepSeek 请求，没有操作手机或修改本机数据库。

## 7. 性能与 React Native 专项

| 项目 | 结论类型 | 证据 / 限制 |
|---|---|---|
| 组件重渲染和重复读 | 代码证实的风险 | App 的 2 秒 refresh、快照 `version` 更新和记录页 effect 依赖关系见 AUD-06；没有 Profiler 数值，不能断言造成实际掉帧。 |
| 记录页虚拟化 | 代码证实的规模风险 | 单日 `group.map` 全量创建记录行；无大量数据性能复现。 |
| Orea 插画和大图片内存 | 需要真机检查 | 本次资源清单只有 app icon/splash 和 moonlight 背景；餐图缩略图走本地 URI，大图页面是否引发高峰内存需在真实高分辨率照片上测量。识别前图像另有压缩。 |
| 动画是否阻塞 JS | 代码证实实现方式，影响待测 | `ScoreRing`（`src/ui/oura/index.tsx:34-39`）和 `DietSummary`（`src/features/records/DietSummary.tsx:15-19`）对 SVG 属性动画使用 `useNativeDriver:false`。这表示动画需经过 JS 驱动；SVG 属性选择可能有技术原因，是否掉帧必须在低端 Android Profile/录屏测量后决定。其他 camera/card 动效不能据此一概而论。 |
| Timer/listener 清理 | 静态检查通过 | App interval 有 `clearInterval`；AppState/Network/BackHandler 订阅在 effect cleanup 中移除；SVG Animated effect 调用 `stop()`。未发现明确的重复注册泄漏。 |
| Stale closure/旧异步结果 | 未发现确定缺陷 | 多个异步页面读使用 active flag/request ticket/生命周期检查；本轮未运行组件渲染或真机快速切页竞争测试。 |
| 首屏串行等待 | 未发现确定缺陷 | 本机快照与 Key 读取分离并并行初始化；本轮未采集启动 trace。 |
| Android 键盘/底栏遮挡 | NOT_VERIFIED | 页面使用 safe-area、ScrollView 和独立 footer；档案编辑器、键盘弹出和 OEM resize 组合未上机验证。 |

## 8. 重构实施计划（待确认后执行）

### 第一阶段：P0/P1 与安全状态问题

1. 明确唯一 App version/versionCode，修复 AUD-01 的一致性和当前测试红灯；在未有新批准产物前不覆盖旧 APK。
2. 修正 AUD-03：让确定未发出的 `transportBlocked` 走 `not_sent` 并释放额度；保留真实网络超时 `delivery_uncertain` 的防重复发送语义。
3. 修复 AUD-02 的有效仓库根 `.easignore`：排除 `.git/` 与模块生成目录，并确认 Kotlin 源码仍进入构建归档；整理 direct EAS 脚本与当前 allowlisted export 意图。
4. 修复 AUD-04 的 Key 重测费用说明与恢复队列分步确认。

**依赖与测试：** 产品确认版本；新增 queue 状态机的 Node SQLite 测试、Key 重测授权组合测试；使用 EAS archive inspect 只生成本地归档检查目录，核对模块源码、无 `.git`、无构建缓存与文档。确认以上检查后，才在单独获批轮次运行真实云构建。  
**回滚策略：** 各状态机改动独立提交；若 `transportBlocked` 对旧构建行为有依赖，可先撤回分支且不迁移已有数据；忽略规则异常则回退单个 `.easignore`，不删除源码。

### 第二阶段：低风险死代码与重复实现

1. 核对 `AiInsightsScreen` 无外部动态调用后移除兼容 shim；清理 `localReadInProgress` 无效 ref。
2. 决定 `featureFlags` 三个仅测试使用的 helper 与未消费 spacing/typography token 是继续当契约还是移除。
3. 从 Git 清理 `modules/native-config/android/build/` 的生成物并加入 ignore；保留模块 Kotlin source、Gradle 配置及 Expo module config。
4. 抽取 Home/Records 共用餐图缩略图错误占位组件。

**依赖与测试：** 先完成全仓/动态引用复核；重跑 TypeScript、ESLint、全部 Node 测试及 Android autolinking。  
**回滚策略：** 单独小提交；若本地构建脚本依赖 tracked AAR/cache，先证明能从源重建，再清理；回滚只恢复生成文件或组件调用，不覆盖健康数据。

### 第三阶段：模块边界与性能优化

1. 为 App 数据读、队列生命周期、相机/照片流程逐步提 Hook/service，先建立组件行为测试。
2. 以明确数据失效通知替代队列期 2 秒重复重读；按实测数据量决定记录页虚拟化。
3. 在真实 Android 机型测大图、SVG 动画、首屏、键盘、返回手势和日期选择器；只有 Profile 证明有瓶颈后再改变动画或图片策略。
4. 梳理 Orea/Moonlight Token 和 reduce-motion 策略，按屏幕迁移而非整体替换。

**依赖与测试：** 第二阶段完整通过；至少一台目标 Android 版本的权限/返回/键盘与性能基线。  
**回滚策略：** 每个 Hook/页面拆分保持单独提交；用原有测试和设备基线对照；出现生命周期、授权或数据刷新问题时可单独回退对应 Hook，不改数据库 schema。

## 9. 审计结论

目前核心数据与授权架构整体有明确的 Repository、连续迁移、事务串行和逐任务 Key/费用授权；没有证据支持“新 UI 已绕过逐任务授权”或“所有旧任务自动收费”。但 `npm run verify` 当前失败，版本源和手头 APK 均落后于代码；另有 transport 被本地拒绝却误记为 delivery uncertain 的费用状态问题、Key 重测对旧授权队列恢复提示不足，以及默认 EAS VCS 归档忽略规则不完整。 UI 主流程在代码中基本接线，但缺少当前版本真机/渲染级验证，尤其运动入口仍是明确规划占位。

下一步应先由用户确认版本号和三个/五个底栏入口验收标准，再按第一阶段修复授权状态与归档配置。以上均待用户确认后分批处理；本轮只新增本报告。
