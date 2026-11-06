# App.tsx 分层重构基线

记录日期：2026-11-06（Asia/Shanghai）
阶段：0；不含阶段 0.5 或生产代码改动。

## Git 基线

| 项目 | 记录 |
|---|---|
| 阶段 0 开始时的源码基线提交 | `6bec7acfea507e86ea59df09b3d92447de0127cd` (`docs: record 0.3.1 build and install`) |
| 阶段 0 报告提交 | `c40b3523a331381e158e91c526e66c4dfee702ad` (`docs: record App.tsx refactor baseline`) |
| 分支 | `master` |
| 基线前工作区 | 只有既存未跟踪文件 `.workbuddy/memory/2026-11-06.md`；没有 tracked、staged 或 unstaged diff。该文件未打开写入、暂存或纳入提交。 |
| 现存 stash | `stash@{0}` `On round4/wave1: !!GitHub_Desktop<round4/wave1>`；`stash@{1}` `On ui/orea-redesign: mac-2248-v6-wip`。两条均保留，未 pop、未删除。 |
| 远程 | 未配置 Git remote；未推送。 |
| 基线 tag | 初始检查时不存在；Stage 0 收尾已创建 annotated tag `refactor-baseline-0.3.1`，解析后的提交为上述源码基线提交；未覆盖同名 tag。 |

## 测试基线

在源码基线提交 `6bec7ac` 执行 `npm run verify`，退出码 0，总耗时 **19.37 秒**。验证顺序为 TypeScript、ESLint、Node 测试、Jest/RNTL、密钥扫描。

| 检查 | 结果 |
|---|---|
| `npm run typecheck` | PASS (`tsc --noEmit`) |
| `npm run lint` | PASS (`eslint .`) |
| Node | **460/460 PASS**；14 suites；0 failed、0 skipped、0 todo |
| Jest/RNTL | **17/17 suites，182/182 tests PASS**；0 snapshots；通过数等于总数，0 skipped |
| `scan:secrets` | PASS；扫描 609 个文件，未发现疑似真实 DeepSeek Key |
| 网络与数据边界 | 自动化使用注入的 Mock transport 和测试 SQLite；未发送真实 DeepSeek 请求，未读取用户真实 `health_data.sqlite`，未修改 SecureStore。 |

回归下限：Node 460 项、Jest 182 项；skip 数均为 0，后续不得增加。阶段 0.5 及各批须保留既有断言强度，并核对 Node/Jest 数量和 skip 数。

## App.tsx 结构与行为风险

当前 [`health-ai-app/App.tsx`](../../health-ai-app/App.tsx) 为 **721 行**，包含 37 个 `useState` 调用和 11 个 `useEffect`。直接依赖 47 个项目内模块及 6 个外部模块；项目内依赖跨越 `app`、`application`、`domain`、`features`、`infrastructure`、`ui` 和启动资源。

职责现状：启动与本地快照、路由和系统返回键、AppState/网络订阅与队列定时器、详情读取、拍照/相册/保存流程、页面组装仍集中在组合根。记录页数据已由 `src/features/records/useRecordsData.ts` 管理；`src/app/localSnapshot.ts`、`localRecovery.ts`、`queueTriggers.ts` 和 `navigation/stack.ts` 已存在，v2 明确要求不修改这些模块。

| 高风险行为 | 当前测试证据 | 尚未证明的边界 |
|---|---|---|
| 逐任务费用授权、Key 实例绑定、额度、送达不确定时不自动重发 | `queue-cost-consent.test.ts`、`queue-authorization-audit.test.ts` 使用 Mock 与测试 SQLite 覆盖主要业务行为。 | App Effect 拆分后仍须单独证明监听器/计时器注册与清理等价，不能只依赖队列领域测试。 |
| 队列触发与并发合并 | `createQueueTriggers`、启动/前台/网络场景和同进程重复运行有自动化覆盖；App 接线另有源码正则。 | 实际 Android AppState、网络监听器的注册次数、cleanup、心跳 2s/30s 切换未在真机验证。 |
| 照片保存、授权、重拍、补记 | `camera-policy.test.ts`、`append-photo.test.ts`、`multi-photo-review.test.ts`、`ui/meal-consent-scope.test.tsx`、`ui/records-camera.test.tsx` 覆盖多项 Mock/SQLite/RNTL 行为。 | `submissionLock`、`pickerLock` 的连点保护和权限拒绝不产生额外餐食，尚无覆盖 App 回调的完整安全网；相机硬件与 OEM 权限行为未测。 |
| 改日期/餐次必须本地处理 | 日期算法有测试；`meal-date-edit.test.ts` 对 App 回调主要使用源码切片断言。 | 尚无“编辑前后 `ai_jobs`、`job_cost_consents`、`job_request_attempts` 行数不变”的 SQLite 行为测试。 |
| 本地读取、过期异步结果、详情刷新 | `local-recovery.test.ts`、`records-data-lifecycle.test.ts` 覆盖控制器/数据生命周期；部分 App Effect 接线由源码断言覆盖。 | 拆 Hook 后须继续验证触发条件、cleanup、引用稳定性与 stale closure。 |

### 源码正则测试锚点

以下三个测试使用 `slice(indexOf(start), indexOf(end))`，但未断言锚点存在且顺序正确：

- `__tests__/home-navigation.test.ts`：`pick` 到 `save` 的片段。
- `__tests__/meal-date-edit.test.ts`：详情编辑回调片段。
- `__tests__/camera-policy.test.ts`：拍照 review 片段。

若起始锚点缺失，切片可能为空，使对应 `doesNotMatch` 断言 vacuously pass；若结束锚点缺失，切片可能扩展到文件末尾。全文件 `assert.match` 也只能证明文本存在，不能证明目标 Effect 或回调实际执行。迁移时必须先 `assert.ok(index >= 0)` 并检查区间顺序；删除任何 D 类断言前，先让行为测试通过，再逐条注入被禁止调用反向验证其会失败，并记录结果。

## 0.3.1 APK 基线核验

找到仓库外 APK：`/Users/initial512/.codex-bot-runs/release/031/轻食记-0.3.1-vc17-release.apk`。未复制、移动或纳入 Git。WeChat 文件目录中两个同版本副本的大小和 SHA-256 与该文件一致。

| 核验项 | 实测结果 |
|---|---|
| APK 二进制包名 | `com.aihealth.mvp` |
| APK versionName / versionCode | `0.3.1 / 17` |
| 文件大小 | 35,322,720 bytes |
| APK 文件 SHA-256 | `fd90227b47bda4e495cd4f3e17f052e436534020303b278c4d35b5448c64249b` |
| `apksigner verify --verbose --print-certs` | `Verifies`；1 个 signer；APK Signature Scheme v2=true；RSA 2048 |
| 签名证书 SHA-256 指纹 | `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e` |
| 仓库发布配置 | `app.json` 包名 `com.aihealth.mvp`；`package.json` 版本 `0.3.1`、versionCode `17`，与二进制一致。 |

APK 二进制检查使用 `apkanalyzer` 与 Android SDK `apksigner`；没有重建 APK，也没有安装或运行 APK。签名指纹为二进制实测值；本阶段未读取或更改 EAS 私钥/凭据。

## 12 项行为基线状态

自动化状态与实际设备状态分开记录。没有任何场景在本阶段通过真机执行；需要真机或隔离设备的未测项标为 `MANUAL_PENDING`，不以 Mock 结果冒充设备通过。新装/清数据若要执行，只能使用隔离测试设备或模拟器；跨 04:00 应优先受控时钟。

| # | 场景 | 已有自动化证据 | 实际设备状态与备注 |
|---|---|---|---|
| L1 | 有 Key 与档案冷启动 | `local-recovery`、启动屏组件测试提供局部覆盖；未验证真实骨架时机/闪白。 | `MANUAL_PENDING` |
| L2 | 全新安装进入欢迎页 | `wave1-guards.test.ts` 覆盖首次使用判定逻辑。 | `MANUAL_PENDING`；真实全新安装只可在隔离设备/模拟器执行。 |
| L3 | 拍照 → 识别 → 详情 | `meal-consent-scope` 对 App 回调与数据作 Mock/RNTL 覆盖；不包含真实相机。 | `MANUAL_PENDING` |
| L4 | 无 Key 拍照 | `camera-policy.test.ts` 验证本地保存、无网络请求、无费用授权；测试明确读到 `job_state='queued'`。 | `MANUAL_PENDING`。阶段 0.5 启动时，用户批准将方案预期统一为：允许 queued job 和本地照片；无费用授权、无 DeepSeek 请求；后续设置 Key 不自动恢复，须用户明确选择任务并确认费用后才能继续。自动化将验证此边界。 |
| L5 | 相册补记历史日期 | `ui/records-camera.test.tsx`、日期下限/夹取测试覆盖组件与日期逻辑。 | `MANUAL_PENDING` |
| L6 | 重新拍摄沿用日期/餐次并软删除旧记录 | `ui/meal-consent-scope.test.tsx` 覆盖历史日、餐次、取消与删除条件。 | `MANUAL_PENDING` |
| L7 | 识别中切后台再返回 | 队列生命周期 Mock/控制器测试覆盖前后台触发与请求保护；App 计时器实际频率未验证。 | `MANUAL_PENDING` |
| L8 | 跨 04:00 统计日边界 | `home-date.test.ts`、`date-floor.test.ts` 覆盖日期规则；没有实测 App 定时器跨界。 | `MANUAL_PENDING`；建议受控时钟。 |
| L9 | 批量删除与部分失败 | `ui/records-batch-delete-app.test.tsx` 覆盖 App 接线、软删除、文件清理及部分失败结果。 | `MANUAL_PENDING`（本轮只执行自动化）。 |
| L10 | 离线启动不发送且不扣额度 | `queue-cost-consent`、`queue-authorization-audit` 以 Mock 网络和 SQLite 覆盖。 | `MANUAL_PENDING`（方案要求用户抽查；未发真实请求）。 |
| L11 | 清数据后重挂载并回欢迎页 | `clear-data.test.ts` 覆盖清理/失败恢复；设置页 UI 测试覆盖确认交互，未验证隔离设备上的 App 重挂载全流程。 | `MANUAL_PENDING`；不得清除用户主设备数据。 |
| L12 | 返回键：面板 → 返回页面 → 退出 | 导航栈/拦截器测试和 `wave1-guards` 唯一 BackHandler 结构断言提供自动化覆盖。 | `MANUAL_PENDING`；硬件返回行为未在设备验证。 |

## 阶段 0.5 路由测试约束

当前仓库不存在 `AppRouter.tsx` 或 `screens/AppRouter.tsx`。阶段 0.5 的 `router-dispatch.test.tsx` 必须渲染现有 `App` 并通过屏幕 Mock/props 验证实际路由分派；不得提前导入不存在的模块。阶段 5 创建 `screens/AppRouter.tsx` 后，才迁移该测试入口并保持断言强度。

阶段 0.5 仍未开始。其余前置项包括：增加费用退回边界、拍照/相册连点与取消/拒绝行为、日期/餐次编辑不创建授权等测试，并在对应生产 Hook 拆分前跑绿。现有 `queue-cost-consent.test.ts` 已有 transport-blocked 的 not_sent 额度退回集成回归；新增费用测试应补齐重复退回/额度上限等边界，不应描述为完全没有行为覆盖。

## Stage 0 收尾与最终 Git 状态

- 本报告只记录基线与风险；生产代码和测试文件均未修改。
- Tag：`refactor-baseline-0.3.1` 已创建（annotated）；peeled commit 验证为 `6bec7acfea507e86ea59df09b3d92447de0127cd`，未覆盖同名 tag。
- 报告提交时只暂存本文件，不使用 `git add -A`；既存 `.workbuddy/memory/2026-11-06.md` 保持未跟踪且不纳入提交。
- 最终 Git 状态：分支 `master`；Stage 0 文档提交仅包含本报告；`git status --short --branch` 仅显示既存未跟踪文件 `.workbuddy/memory/2026-11-06.md`。不推送远程。
