> 2026-10-30：已实现最小原生快照候选，最新结果与边界以 `WAVE1_NATIVE_CONFIG_REPORT.md` 为准。217/217 通过；原生编译和真机未验证，仍为 BUILD BLOCKED。

# 最新复核：字体配置与收费调度隔离（2026-10-29）

**BUILD BLOCKED。当前自动化 211/211 PASS（原有 206 项全部保留，0 skipped / TODO）。上一轮失败的 P0 断言保留，并增加明确的 1.0→1.3 配置证据后通过。下文旧报告的 205/206 及失败描述为历史记录，以本节为准。**

## 已实施的统一门禁

- `src/application/recoveryCoordinator.ts` 使用既有 SQLite `app_settings.queue_font_baseline_v1` 保存可信字体比例和阻止自动恢复标记，不增加迁移，不调整任务授权模型。
- 比较在初始化数据库之后串行进行：有可信旧值且当前可信、比例不变才可自动放行；比例改变或缺少可信旧值时，先完成比较，再保存新基线并阻止本次事件。监听器不会提前覆盖基线。字体不可读、异常、不可信或 SQLite 失败均返回拒绝。
- 字体改变后的阻止标记持久保留，网络恢复、到期检查和重复冷启动不能清除；下一次字体不变的正常前台恢复才可清除。任务、预算、授权均保留。首次建立基线的自动事件也不发送。
- `jobRunner.ts` 每次运行只获取一次配置许可；busy 补跑和每十项续跑复用该许可，不能把同一事件的新基线再次比较后放行。每次领取前、图片处理后、请求预算预留后均复核许可；若预留后发现变化，记录 `not_sent` 并退还预算，不发送网络请求。
- `App.tsx` 把冷启动、前台、网络、到期、Key 验证和明确手动触发的来源传给同一 runner。生产依赖统一注入门禁；网络恢复不能通过另一入口绕过。测试夹具可以注入可信字体读取，普通旧测试夹具不加载 RN。
- 明确的单张保存识别、逐餐确认继续属于手动操作，也经过协调器的显式手动分支；仍必须满足现有逐任务授权、Key 实例、暂停、网络和预算规则。未知配置只禁止自动发送，不给任何任务补授权。

## JS API 评估与仍阻塞的原生边界

实际阅读安装的 RN 0.88 源码：

1. `node_modules/react-native/Libraries/Utilities/PixelRatio.js:102`：`getFontScale()` 返回 `Dimensions.get('window').fontScale || PixelRatio.get()`。因此它不是另一次原生查询，且缺失值可能回退为像素密度。
2. `Libraries/Utilities/Dimensions.js`：初始值来自 `NativeDeviceInfo.getConstants().Dimensions`，之后通过 `didUpdateDimensions` 更新 JS 缓存；`useWindowDimensions` 订阅该缓存，也不是独立的原生新鲜度证明。
3. `ReactAndroid/.../deviceinfo/DeviceInfoModule.kt:117`：在 `onHostResume` 读取 `resources.configuration.fontScale` 并发尺寸更新；`.../appstate/AppStateModule.kt:41` 在自身 `onHostResume` 发 AppState 事件。`.../bridge/ReactContext.java:285` 依次通知已注册的生命周期监听器，没有提供给 JS 一个“本次配置读取已完成”的联合版本令牌。当前 API 契约不能保证所有恢复场景的 AppState 回调都已看到新字体。

这证明存在缺少新鲜度证据的接口边界，不等于已在某一真机复现了特定事件顺序。两个 JS 字体读数一致也只能证明同一缓存一致；固定等待不能修复证明缺口。

**因此生产 `src/bootstrap/composition.ts` 读取 Dimensions / PixelRatio 仅作为观测，将 `trusted` 明确设为 false。当前所有自动付费恢复会返回 `configuration_unknown`，不会用缓存猜测放行。** 这解决了错误自动请求的安全风险，但尚未恢复生产自动补做能力，故不能报告 BUILD READY。合成可信输入下的自动恢复通过不代表 Android 适配器已经具备该能力。

跨 JS runtime 的 SQLite 基线和阻止标记不会丢失，但新 runtime 必须先得到可信原生配置才能比较；当前缓存适配器仍拒绝自动请求。JS 模块内的冷启动布尔标记不再是费用安全依据。

### 最小 Android 原生信号建议（未实施）

增加一个本地 Expo Android 模块，提供在 Android 主线程直接读取 Activity / application 当前 `Resources.Configuration` 的接口，返回字体比例、原生进程标识、配置序号和恢复序号；在 `onConfigurationChanged` / `onResume` 记录版本。所有自动触发先主动读取当前快照，不依赖 AppState 与 Dimensions 通知的先后；发送前核对该配置令牌。无 Activity、配置状态不明、进程/序号不一致或读取失败时拒绝自动调度。SQLite 保存字体基线，原生快照只作为本次配置可信证据。先用隔离 Android 测试证明配置变化与回调顺序，再连接生产适配器；本轮没有添加未经验证的原生模块。

## 测试和真实执行结果

`npm run verify`：typecheck、lint PASS；**211/211 PASS，0 FAIL、0 skipped、0 TODO**；密钥扫描 365 个文件 PASS。原有 206 项测试保留；P0 的 0 次新请求断言未削弱，只完善了配置证据和门禁注入。

新增 / 完善的临时 SQLite + Mock 回归：普通同字体恢复；1→1.3→2；新协调器模拟 runtime 重建并读取持久基线；缺少历史值；未知 / 抛错 / 不可信缓存；字体变化与网络同时触发；下一次正常恢复；准备图片期间字体变化；预留预算后变化并返还预算；门禁放行仍不发送未知授权及 delivery_uncertain。已有同进程在途请求不重复领取的回归继续通过。

`npx expo install --check` 退出 0，但因受限网络使用本地映射并提示 offline 结果不可靠；官方在线依赖兼容性 **NOT_VERIFIED**，此前五项补丁差异未升级。没有修改依赖或锁文件。

Android 字体实际刷新顺序、Activity / JS runtime 重建、原生新鲜度接口、用户自行调整字体后的显示、TalkBack 和真实网络均为 **NOT_TESTED**。未构建、未安装、未发送真实 DeepSeek 请求、未操作真实用户数据。后续真机由用户本人验收。

---

## 上一轮实施报告（历史）

# Wave 1 · 逐任务费用授权与队列恢复实施报告

2026-10-29 · 分支 `round4/wave1` · 工作区包含此前 D-01 候选及本轮未提交更改。

**结论：BUILD BLOCKED。** 逐任务授权、预算和中断保护已有实现，并通过多项 Mock / 临时 SQLite 回归；但系统改字体后从后台返回会被当前 JS 调度器当成普通前台恢复，可能启动一项已经授权的付费任务。这与本轮明确要求冲突。相关回归保持真实失败，不能进入 0.2.1 构建准备。没有执行 EAS 构建、安装、真机操作或真实 DeepSeek 请求。

## v4 数据设计与迁移

- `src/infrastructure/persistence/migrations.ts` 追加 v4：`job_cost_consents` 以 `job_id` 为主键并关联 `ai_jobs`，记录 `granted`、`revoked` 或 `delivery_uncertain`、授权时间、来源、提示与规则版本、请求总数、剩余预算、随机 Key 实例 ID。缺少行即 unknown，不对旧任务回填。
- `job_request_attempts` 保存预留、结果和时间：发网络请求前在事务中扣预算并记录 `reserved`；收到明确响应时记录成功或失败；可能已送达但未收到结果时记为 `delivery_uncertain`。本地检查失败发生在预留之前，不创建请求记录，也不消耗请求预算。
- 合成 v3 SQLite → v4 测试保留餐食、照片、任务和档案，旧任务无授权；v2 → v4 旧计划与餐食保留的既有测试也通过。新照片和授权在同一 SQLite 事务中写入，模拟事务中途异常时均回滚。未操作任何真实数据库。
- `docs/ROUND4_IMPLEMENTATION_PLAN.md` 已将时间、体重、日报、重复检测的计划迁移顺延为 v5–v8；这是 **SQLite schema 版本**，与 Android versionCode 无关。代码中的 Android 版本仍是 0.2.0 / 5，并未执行 0.2.1 版本准备。

## Key 实例与跨存储故障

`src/infrastructure/secrets/apiKeyStore.ts` 用 Expo Crypto UUID 随机生成实例 ID，不从 Key、后四位或哈希推导。Key 更换先把安全存储实例标为 `pending`，清除验证标记，再写 Key 和新实例；验证标记绑定实例。任一环节中断、实例与验证标记不一致或旧版 Key 没有实例时均不能成为有效实例。旧 Key 需用户主动同意重新测试，旧任务仍须单独授权。

`keySetup.ts` 在变更 SecureStore 前持久暂停；失败时尽力恢复原 Key，补偿也失败时维持暂停。`keyGate.ts` 在同一 JS 进程串行化 Key 变更与照片收费请求；领取与预留事务内重新检查 Key 实例、网络快照及数据库暂停标记。跨 SecureStore 和 SQLite 没有原子事务；网络也可能在检查后断开，所以采用失配即拒绝和发送不确定即暂停的保守处理。Mock 已覆盖实例写入中断、验证写入失败、补偿成功和补偿失败，不能代替 Android Keystore 实机故障注入。

## 用户同意和状态转换

- 照片预览提供“仅保存到本机”和“同意费用并保存识别”：后者只授权所展示的 1 张照片，说明发送到 DeepSeek、首次请求可能收费及最多两次重试每次可能收费。
- 餐食详情复用月白确认框，对选中的 1 张历史照片单独确认；说明送达不确定时再次发送可能重复收费。取消不写授权、不调用 AI。确认固定具体 `job_id`，后加入的任务不会被纳入。
- 测试或替换 Key 的确认只授权内置测试请求，不给历史照片授权。测试成功后，已有、符合当前实例的已授权任务可继续；未知或旧 Key 实例任务须重新确认。
- 状态：无记录 → unknown；用户确认 → granted；有明确 HTTP 失败且预算未尽，可按原退避策略再次领取；请求预留后进程中断、超时、取消或连接中断 → delivery_uncertain，不能自动重发；用户看过重复收费提示并确认可再次授权。预算用尽、Key 不匹配、离线、暂停、未验证或餐食被删除均不得自动领取。`revoked` 已受领取过滤；本轮没有提供单独的撤销控件。
- 界面变更记录 **CR-QUEUE-01**：复用既有照片预览、餐食详情操作和月白确认框，增加本机保存 / 明确收费确认、逐餐继续、未知或送达不确定提示；未改动首页及餐食详情主体布局。真机字体、读屏和触摸行为尚未验收。

## 队列行为对照与费用边界

| 情况 | 旧行为 | 当前候选 | 结果 |
|---|---|---|---|
| 授权未知的历史照片 | 可能因 Key / 网络恢复而发送 | 无授权行，不能领取；详情可逐餐确认 | Mock PASS；保留原 P0 断言 |
| 已授权照片冷启动、后台返回、网络恢复 | D-01 候选取消了启动和前台补做 | 事件独立调度；领取及请求预留重新检查授权、预算、实例、暂停和网络 | 合成事件 / 临时 SQLite PASS；Android 生命周期 NOT_TESTED |
| 字体变化 / 本机刷新 | 本机读取不调用 AI | fontScale effect 只读；**但系统设置返回产生 background → active 时，当前调度会处理已授权任务** | **FAIL / P0** |
| 连续触发 / 超过 10 项 | busy 触发和超额任务可能遗留 | 活动请求合并，保留补跑，满一轮继续；前台每 30 秒尽力检查到期任务 | Mock PASS；移动系统限制后台运行 |
| 送达不确定 | 超时 / 中断可能自动重试 | 标记 delivery_uncertain，重新收费前必须再次确认 | Mock PASS；不能保证跨崩溃 exactly-once |
| Key 更换 / 删除 | 可能沿用旧任务 | 新随机实例与旧授权不匹配，或安全存储不一致则暂停 | Mock PASS |

### 尚未解决的 P0：字体变更与前台恢复的区分

`App.tsx` 的 AppState 监听把 `background → active` 交给 `src/app/queueTriggers.ts`，后者仅接收状态字符串，没有能可靠区分“用户从系统设置调整字体返回”与普通前台返回的信号。测试 `P0：系统改字体后的前台恢复不得启动付费队列` 用合成后台→前台序列和已授权任务，Mock 实测发送 1 次、要求 0 次。

此外，`coldStartScheduled` 是 JS 进程内标志；如果 Android 配置变化导致整个 JS runtime 重建，该标志会重置，不能证明此场景不会误判为真正冷启动。安装的 Expo Android 基础模板 `node_modules/@expo/config-plugins/build/plugins/withAndroidBaseMods.js` 的 MainActivity `configChanges` 未列出 `fontScale`；这说明不能仅凭 JS 字体 effect 推断 Activity 一定不会重建，但不能据此断言目标 APK 在所有设备上的具体生命周期。需要可靠的 Android 原生配置变更 / 进程生命周期信号及对应隔离测试，并在用户自行操作的真实设备上复核；不能通过任意等待时间或猜测把失败改为通过。

自动恢复只会尝试当前已授权项，不会因此绕过逐任务费用授权；但它仍违反“字体变化不启动收费请求”的明确要求，所以构建仍被阻塞。

## 真实验证结果

| 检查 | 结果 |
|---|---|
| `npm run verify` | **FAIL**：typecheck、lint PASS；206 项测试，205 PASS、1 FAIL、0 skipped、0 TODO。唯一失败为上述字体变更 / 前台恢复 P0（Mock 1 次，预期 0 次）。 |
| 既有 P0「授权未知任务不得因网络恢复被自动识别」 | **PASS**，保留断言；测试中 Key 已验证、任务没有授权，Mock 请求 0 次。 |
| 队列专项 | 临时 SQLite 与 Mock 覆盖迁移、单任务事务、取消 / 不授权、授权集合、新 Key、离线和网络恢复、暂停、预算、11 项连续调度、并发触发、同进程重建、中断、送达不确定、删除和安全存储故障；除上述 P0 之外通过。 |
| D-01 本机恢复回归 | 本机读取重试、最新结果、卸载保护、Key 未知和 SQLite 共享串行器等 Node 测试通过；D-01 实机复测 **NOT_TESTED**。 |
| `npm run scan:secrets` | PASS，扫描 364 个文件，未发现疑似真实 DeepSeek Key；不代表私人数据的全面审计。 |
| `npx expo install --check` | 退出 0，但网络受限，使用本地依赖映射并明确提示结果不可靠；官方在线匹配 **NOT_VERIFIED**。此前已知的 5 项 SDK 补丁差异未升级。 |
| `npx --no-install expo-doctor` | 本机未安装，受限网络下未完成，**NOT_TESTED**；没有安装或升级依赖。 |
| `git diff --check` | 本轮涉及的代码及实施计划范围 PASS；全仓检查仍受到此前其他未提交文档尾随空白影响。 |

未连接手机、未操作或清除用户数据，未发真实 DeepSeek 请求，未构建、提交或推送。后续设备验证由用户本人执行；在修复并通过上述 P0 前，不得判断 BUILD READY。
