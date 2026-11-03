# 工程审计台账｜整合版

更新：2026-11-03。整合原始全面审计、Round1/2/3 和集成修复的结论；当前执行结果只在 [PROJECT_PROGRESS](../PROJECT_PROGRESS.md) 与本轮 [清理报告](../docs/PROJECT_CLEANUP_REPORT.md) 维护。旧行号与测试数量是原时点证据，不当作当前代码结果。

## 当前结论与待办

| ID | 原等级 | 当前处置与剩余限制 |
|---|---|---|
| AUD-01 | P1 | package.json为唯一版本源，0.2.3/8；Expo配置、展示和测试一致。APK对应性依哈希/源码快照，不能只看版本名 |
| AUD-02 | P2 | 仓库根有效.easignore排除Git、私人媒体、docs、缓存；多次官方本地archive实查保留NativeConfig。117项生成物已从索引移除，磁盘缓存不是源码 |
| AUD-03 | P2 | 确定未fetch的transportBlocked为not_sent，释放预留额度；真正未知送达仍delivery_uncertain，不自动重发 |
| AUD-04 | P2 | Key测试与恢复旧授权任务分步确认；取消零调用，单次测试不默默恢复队列；逐任务/Key实例/预算仍约束 |
| AUD-05 | P2 | 已增加真实RN组件事件测试，不再只有源码字符串守卫；Android系统权限/字体/真实相机与所有机型仍未全部验证 |
| AUD-06 | P2 | 记录页controller/Hook、代次取消与有针对性的失效通知已实现；App.tsx仍有组合职责，首页/详情后续性能需证据驱动 |
| AUD-07 | P2 | 日内记录仍全量渲染，虚拟化尚未实施；不在清理轮重构 |

## 必须保留的安全规则

逐任务持久授权；旧任务无授权不自动请求；Key实例匹配；预算耗尽停止；不确定送达不自动重发；原生配置缺失安全拒绝自动恢复。Key仅安全存储，用户资料和媒体不进入发布归档。SQLite v1–v5连续迁移，不借清理改变数据或确认时机。

## 修复阶段索引

- [Round1简版](CODE_AUDIT_FIX_ROUND1_REPORT.md)：版本、归档、not_sent、分步确认。
- [Round2原始证据](CODE_AUDIT_FIX_ROUND2_REPORT.md)：死代码/缩略图、117项索引生成物及桌面0.2.2元数据，含不可丢失的产物证据，未压缩。
- [Round3简版](CODE_AUDIT_FIX_ROUND3_REPORT.md)：记录生命周期与读取计数。
- [依赖安全原始报告](DEPENDENCY_SECURITY_FIX_023_REPORT.md)：7项SDK兼容更新与high告警完整父链/Advisory，保留。
- [本地发布原始报告](LOCAL_ANDROID_BUILD_023_REPORT.md)：0.2.3的命令、证书、哈希和失败重试。
- [Splash原始报告](SPLASH_SCREEN_OPTIMIZATION_REPORT.md)：未提交UI与实际测试APK输入快照；原生验收待用户。

## 原始审计问题证据（历史，不是当前缺陷清单）

原审计日期2026-11-03；原分支ui/orea-redesign，SHA 65407bcda2178394b44699ad9cc5bf56bd8b151c。下面保留7项原问题的路径、旧行号、触发条件与建议，以便复核审计判断。原报告完整版本可从本轮清理前HEAD的同路径恢复，不把历史FAIL当作当前FAIL。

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
