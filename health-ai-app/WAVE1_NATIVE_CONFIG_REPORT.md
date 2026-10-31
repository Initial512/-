> 2026-10-30 后续：已完成获批 native-test 隔离云构建与 APK 静态审计，Kotlin / Gradle 编译通过；实际运行仍未验收。最新记录见 `WAVE1_NATIVE_TEST_BUILD_REPORT.md`，正式 0.2.1 仍 BUILD BLOCKED。以下为实施阶段历史记录。

# Wave 1 · Android 原生配置快照实施

2026-10-30（Asia/Shanghai）。结论：**原生快照源码与 TS 接入已完成；217/217 自动化通过。Wave 1 仍为 BUILD BLOCKED，原生编译与设备行为尚未验证。**

具备发起一次隔离试编译的源码前置条件，试编译本身用于验证 Kotlin / Android 兼容性，不代表已经拥有可安装或已验收的 APK。现有 preview 使用正式包名，不能直接视为隔离环境；用户决定构建后，须先准备独立包名 / 数据目录和禁止真实 API 请求的测试配置。当前没有新建该构建配置，也没有执行构建。

## 实现与范围

本地模块 `modules/native-config`，不增加第三方原生依赖，不修改 Android configChanges：

- `NativeConfigPackage.kt` 通过 Expo 官方 `Package` 注册 Activity 的 create / resume / pause / destroy 和 Application 的 configurationChanged。
- `NativeConfigState.kt` 为 Kotlin process-lifetime object：随机原生进程 ID、Activity 序号、生命周期序号、恢复序号和配置序号不随 Activity 或 JS runtime 重建清零。仅进程退出后重新生成 ID、重置计数。
- `NativeConfigModule.kt` 的 `getSnapshot(requestId)` 在 Android 主线程执行，主动复制当前 Activity 的 `Resources.Configuration`。快照包含字体比例、各序号、状态、有效性、elapsedRealtime 采样时间和本次请求标识。
- `src/infrastructure/config/nativeConfig.ts` 校验版本、字段、前台状态、有效性、请求标识与序号单调性；同一 reader 发现进程变更或旧响应时拒绝。`modules/native-config/index.ts` 使用 optional native module，没有模块时返回未知，不退回 Dimensions。
- `composition.ts` 将原生 reader 注入既有协调器。仅修改配置许可，不修改 v4 schema、任务费用授权、Key 实例、预算、delivery_uncertain、DeepSeek 请求协议或营养逻辑。

接口选择依据：[Expo Android 生命周期监听](https://docs.expo.dev/modules/android-lifecycle-listeners/)、[Expo 本地原生代码](https://docs.expo.dev/workflow/customizing/)。已与本机 expo-modules-core 的 Java 接口及 AsyncFunction / Queues.MAIN 源码核对，未假设存在 Activity onConfigurationChanged 的 Expo 监听接口。

## 状态与失效规则

| 事件 | 原生处理 | 自动发送 |
|---|---|---|
| Activity create | 记录弱引用，Activity / 生命周期序号递增，读取配置，状态 created | 拒绝 |
| tracked Activity resume | 主动读取配置，恢复 / 生命周期序号递增，状态 resumed | 必须再经过持久基线比较 |
| pause / destroy | 生命周期序号递增；destroy 清弱引用 | 拒绝，旧许可失效 |
| Application 配置变化 | 配置序号递增 | 与旧配置许可不再匹配 |
| 无重建的配置变化 | 每次快照主动比较 Configuration，变化则递增配置序号 | 同样阻止该配置事件 |
| Activity 重建 | 进程 ID / 全局计数保留，新 Activity 序号递增 | 旧许可失效；新配置先比较基线 |
| JS runtime 重建 | 原生单例和 SQLite 基线保留；reader 重新主动查询 | 不使用旧 JS 许可 |
| 整个进程重启 | 新进程 ID；SQLite 原基线保留 | 首次进程不匹配事件拒绝并建立新基线，后续正常恢复再比较 |
| 未加载模块、无当前 Activity、错 Activity、非 resumed、读取失败 | 快照无效或 reader 返回 null | 拒绝自动发送 |

Configuration 全值变化也会保守地使许可失效，范围可能大于字体；允许额外暂停，不允许为追求恢复率猜测授权条件。

协调器在 SQLite 保存字体比例、原生 token 和 blockedResume。缺少可信原生历史基线、比例 / 进程 / 配置序号不匹配时，本次自动事件不发送。网络与到期事件不能清除 blocked；同进程中后续 **更大的恢复序号** 且配置不变的正常前台恢复才能清除。网络若先收到新恢复状态，不会覆盖被阻止的恢复序号，后续 AppState 仍能正确比较。同一次恢复重复调用不能自己解锁。

既有 runner 每轮只取一次许可，每次领取前、图片处理后和预留请求预算后重新主动读取原生状态并比较完整 token。许可发放后发生 pause、Activity 重建、resume、进程变更或配置变更，旧 token 不再匹配。预留后发现变化沿用已有 not_sent / 返还预算路径。没有延时猜测事件来源。

显式手动继续和单张同意识别保留既有协调器的手动分支，费用仍由逐任务同意等条件约束；模块本身不接触 SQLite、Key、照片、健康档案、网络或队列。

## 保证的边界

可信快照仅证明 **原生主线程采样当时** 对应的 Activity 处于监听器观察到的 resumed，且主动读到该配置；不保证之后设备不会立即再次变化。JS 发起 fetch 与 Android 生命周期不是一个原子事务，最后一次复核之后的外部变化不能撤回已经发送的请求，不能宣称原生 / JS / HTTP 原子性或跨崩溃 exactly-once。

旧快照通过每次请求标识、原生单调时间 / 序号和每次主动复核拒绝复用；时间戳不被当作跨进程时钟，也不靠固定等待判断事件来源。若监听器漏注册、首次读取时 Activity 已恢复但未观察到 create/resume，模块不会推断状态，自动调度保持关闭。实际 Expo 注册时机和 OEM 生命周期行为须在原生编译后的隔离设备验证。

首次引入原生基线、原生进程重启、配置变化会牺牲该次自动补做；任务不删除。之后正常同配置恢复或显式手动操作仍可继续。旧 APK / Expo Go 没有本模块时维持 fail closed。

## 真实验证与产物审计

| 检查 | 真实结果 |
|---|---|
| npm run verify | PASS：217/217（原 211 全保留），0 skipped / TODO；typecheck、lint、密钥扫描通过 |
| 新增回归 | 6 项 TS + 合成原生快照 / 临时 SQLite：正常恢复、1→1.3→2、Activity 重建但 JS 存活、JS 重建、进程重启、并发网络、读异常、旧响应 / 进程不匹配 / 序号倒退、配置许可后变化、后续恢复。**未执行 Kotlin 代码，不冒充 Android 单元测试** |
| autolinking resolve --platform android --json | PASS，发现 @ai-health/native-config；同时列出 NativeConfigModule 和 NativeConfigPackage |
| autolinking verify --platform android | PASS（Everything is fine） |
| Gradle 配置静态检查 | 与已安装 Expo 模块的 com.android.library + expo-module-gradle-plugin 配置一致；生命周期 Java 签名和 Queues.MAIN 源码匹配 |
| Kotlin / Android 编译、原生单元或 instrumentation | **NOT_VERIFIED / NOT_TESTED**。JDK 21.0.13 可用，未找到 Android SDK、Gradle / Kotlin 编译工具链；未下载工具或运行构建 |
| Expo install --check | 退出 0，但网络禁用，使用本地映射并提示不可靠；官方在线兼容性 NOT_VERIFIED，原补丁风险未升级 |
| git diff --check（本轮代码范围） | PASS |
| 密钥扫描 | 默认扫描通过；另外显式扫描全部 Kotlin、Gradle 和 Manifest 通过（默认脚本跳过名为 android 的目录） |
| 原生构建产物 | 无 APK / AAB / AAR / dex / 编译 class。不能审计尚未生成的产物，也不能确认 ABI / R8 / 安装行为 |

`docs/native-config/source-audit.json` 保存本地模块和适配 / 协调器源码字节数、SHA-256、真实自动链接记录及“未编译”状态。`.gitignore` 和 `.easignore` 为本地模块 Android 子目录增加精确包含规则；已用 ignore 解析器验证 Kotlin、Gradle、Manifest 被包含，而生成的根 android 工程仍排除。未更改现有用户文件或未提交工作，未 add / commit / push。

## 用户本人进行的隔离验收清单

构建前需用户单独决定是否执行，并采用独立 applicationId / 数据目录；现有 com.aihealth.mvp preview 不适用于隔离安装。禁止使用真实 Key / 真实健康资料，测试构建必须阻断真实 DeepSeek transport，若验证请求次数则用合成数据与 Mock / 受控测试端点。

1. 查看构建日志，确认生成的 Expo package list 包含模块与 Package；实际 Kotlin 编译、Android 打包通过后再记录 APK SHA-256 和包名。
2. 首次启动 / 无基线自动不请求；退出到后台后正常返回，同字体、合成已授权任务可处理；未知授权与送达不确定始终不发送。
3. 用户自行调整 1×→1.3×→2×，覆盖 Activity 重建和未重建；本机 UI 恢复，每个变化事件新请求为 0。检查 native process / activity / resume / config token，不记录 Key 或健康资料。
4. 配置变化同时网络恢复、连续切前后台、图片准备或预算预留期间变化，确认旧许可失效及无重复领取；下一次正常恢复可继续。
5. 分别重建 JS、重建 Activity、终止测试 App 进程后重启；核对进程 ID 与计数保留 / 重置规则及持久阻止状态，不将重启当作费用同意。
6. 模块缺失、无 Activity、非前台、异常或旧快照均拒绝自动发送；手动继续仍须明确逐任务确认。
7. 真机验证字体显示、返回手势、TalkBack、原生监听器顺序和低内存行为；未执行项继续标记 NOT_TESTED。

**最终判断：可以交由用户决定是否进入隔离试编译准备；源码 / 自动链接检查通过，原生构建成功与运行兼容性均未确认。当前不宣布 BUILD READY，不执行任何 EAS 或安装操作。**
