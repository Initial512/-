# App.tsx 分层重构阶段 3 报告

阶段 3 起点为 `master` 的 `20250e2`，其父提交为 `a771a67`。开始时仅有既存未跟踪文件 `.workbuddy/memory/2026-11-06.md`。

## 文件与关键差异

| 文件 | 变更 |
|---|---|
| `health-ai-app/src/app/useJobQueue.ts` | 独占运行状态、运行结果、诊断参数、AbortController 和选项 ref。并发触发共用同一 controller，真实队列仍由现有 runner 合并，只有发起者发布收尾结果。 |
| `health-ai-app/src/app/useAppLifecycle.ts` | 独占在线状态、冷启动标记、统计日与心跳。一个 Effect 管理 AppState、网络和 30 秒到期轮询，另一个 Effect 管理 2 秒或 30 秒心跳。 |
| `health-ai-app/src/app/useMealDetail.ts` | 独占详情数据、错误、重试计数、失效代次和照片确认状态。保留并发读取、路由切换清理和旧结果保护。 |
| `health-ai-app/App.tsx` | 接入三个 Hook，保留字体变化刷新、系统返回键与原页面接线。577 行降为 419 行。 |
| `health-ai-app/__tests__/app-lifecycle-refresh.test.tsx` | 增加 5 项行为测试，覆盖重复通知和卸载、心跳切换与旧查询、队列合并取消、最新选项和 Key 暂停收尾、切换详情与迟到错误。原字体测试加强为同时检查队列调用数和订阅数。 |
| `health-ai-app/__tests__/home-date.test.ts`、`local-recovery.test.ts`、`queue-authorization-audit.test.ts` | 将七条源码断言移到实际执行逻辑的文件，保留原断言与 App 接线断言。 |
| `docs/reports/refactor-phase-3.md` | 本报告。完整差异见阶段 3 独立提交。 |

## Effect 与过期回调

- **E2 队列选项**仍随 `jsonMode` 和 `timeoutSec` 同步。队列运行时读取选项 ref，页面更新通过 `navRef` 判断最新路由。阶段 2 已显式使用的 `navRef`、`lifetime` 以及新增的 `bumpDetailEpoch` 均为稳定引用，列入依赖以满足 ESLint。过期运行的通知检查挂载代次及 controller，避免触发旧页面刷新。
- **E7 订阅和到期轮询**仅随有效依赖变化重建，切换路由、字体大小或运行状态不会重订阅。清理先标记失效，再清除轮询并移除两个订阅。晚到的初始网络查询仍不能覆盖较新的事件。已开始的到期查询只有在同一订阅、前台且未离线、期间未跨越前后台或连接状态变化时才可继续调度。
- **E9 心跳**仍由 `running` 选择 2 秒或 30 秒，每次切换清除旧心跳。空闲时仅首页执行轻量快照，运行时仅首页检查任务指纹，相同指纹不刷新。旧心跳异步结果返回后重新核对 Effect、前台和首页条件。统计日检查仍在前台心跳内先于路由判断。
- **E10 与 E11 详情**保留原依赖和失效规则，路由变化清掉不属于当前餐食的确认状态。旧读取继续由 cleanup 的 `active` 标记阻止发布数据或错误。
- Hook 装配使 E10、E11 在 E7 前声明，并让 E7、E9 同属一个 Hook，E8 留在调用点之后。首挂载时详情和生命周期 Effect 均受数据库依赖门控。E9 只登记定时器，E8 仍立即读本机。原有返回键注册点、触发判断和队列授权入口保留。

## 验证结果

| 检查 | 结果 |
|---|---|
| `npm run verify` | 退出码 0，TypeScript 通过，ESLint 0 错误、0 警告。 |
| Node | 466/466，14 个 suite，0 skip。 |
| Jest/RNTL | 199/199，20 个 suite，0 skip。较阶段 2 增加 5 项。 |
| 独立安全回归 | `queue-cost-consent` 22/22，`queue-authorization-audit` 9/9，`queue-credit-refund` 4/4，`keySetup` 22/22，`native-config` 6/6。 |
| 源码反向验证 | 隔离副本逐条破坏七条迁移断言所守护的代码，全部按预期失败。 |
| 密钥扫描 | 扫描 625 个文件，未发现疑似真实 DeepSeek Key。 |
| Git | 完整差异审阅和 `git diff --cached --check` 通过。 |

专项和全量测试使用 Mock、临时 SQLite 与受控定时器回调。任务授权、Key 管理、请求协议及费用交互沿用原实现。本轮没有构建 APK、操作手机或发送真实 DeepSeek 请求。

12 项设备场景仍为 `MANUAL_PENDING`。原生 AppState、网络与字体通知的实际顺序、跨 04:00 的设备计时及进程重建仍待设备验证。
