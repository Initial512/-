# App.tsx 分层重构阶段 2 报告

阶段 2 从 `master` 上的阶段 1 提交 `a771a67` 开始。启动前工作区只有既存未跟踪文件 `.workbuddy/memory/2026-11-06.md`。本阶段通过一个新提交交付。

## 修改文件与关键差异

| 文件 | 变更 |
|---|---|
| `health-ai-app/src/app/useLocalSnapshot.ts` | 新增快照 Hook。独占首页日期、日历、快照字段、reader、元数据刷新错误标记和挂载生命周期，分组返回 `data` 与 `home`。 |
| `health-ai-app/src/app/useAppBoot.ts` | 新增启动 Hook。独占 `deps`、`ready`、`initError` 和重试计数。按原顺序执行数据库打开、恢复、首屏路由、快照读取和延后维护。 |
| `health-ai-app/App.tsx` | 装配两个 Hook，首页日期事件传入当前 `deps`，队列继续读取同一个挂载实例的生命周期。保留现有 UI、启动重试入口、路由分派和队列调度。文件从 685 行降至 577 行。 |
| `health-ai-app/__tests__/home-date.test.ts` | 将五条快照相关源码断言指向新 Hook，首页日历切片增加起止锚点验证。 |
| `health-ai-app/__tests__/date-floor.test.ts` | 将日期来源发布断言指向快照 Hook，并将旧日期下限变量禁用检查覆盖新文件。 |
| `health-ai-app/__tests__/app-lifecycle-refresh.test.tsx` | 新增三项行为回归，覆盖历史日期刷新与返回首页、启动重试耗尽后的手动重试、reader 卸载后的迟到错误与旧回调。 |
| `docs/reports/refactor-phase-2.md` | 阶段 2 报告。 |

## 导航与生命周期复核

- 阶段 1 的 `navRef` 仍由 `[nav]` Effect 同步，`push` 和 `pop` 仍是稳定回调。页面拦截器按启用状态注册，通过 ref 调用最新处理器，由注册返回的函数注销。系统返回键监听仍由 `App.tsx` 注册和清理。
- E4 在挂载时创建 reader，先于 E5 启动。空依赖保留，普通重渲染和数据库依赖变化不重建 reader。清理将生命周期标为失效，递增代次，调用 `dispose()` 并清除当前 reader。数据清除触发的重挂载仍会得到新实例。
- E5 保留阶段 1 的 `[refresh, initAttempt, dispatch]`。稳定的 `refresh` 和 `dispatch` 不引入额外触发，重试和重挂载仍会创建新的启动流程。清理沿用 `cancelled` 标志，阻止旧流程发布路由和就绪状态。
- `refresh` 仍为 `useCallback([])`，调用时读取最新 `homeDateRef`，使用传入的数据库依赖和当时的统计日。队列仍在回调内读取最新 `navRef`，并按挂载代次决定是否发布收尾状态。字体变化、前台恢复、联网和心跳的调用条件保持一致。
- 实现与方案示例有一处接口差异。为满足 ESLint 的 render ref 检查，快照 Hook 返回 `lifetime` ref，队列在回调中访问 `.current`。E4 保持空依赖。E3 的重拍读取 Effect 在组合根中移到启动 Hook 调用后，以取得 `deps`。其函数体、依赖及 `live` 清理逻辑一致，初次挂载时仍因缺少目标和数据库依赖而退出。

## 验证结果

| 检查 | 结果 |
|---|---|
| `npm run verify` | 退出码 0，TypeScript 与 ESLint 通过。 |
| Node | 466/466 通过，14 个 suite，0 skip。 |
| Jest/RNTL | 194/194 通过，20 个 suite，0 skip。较阶段 1 增加 3 项。 |
| 密钥扫描 | 扫描 622 个文件，未发现疑似真实 DeepSeek Key。 |
| 源码反向验证 | 在隔离副本中逐条改坏六处迁移断言、注入旧日期下限变量、移除两个日历切片锚点以及注入 `minDate`。十处均使对应断言失败。 |
| 完整差异 | `git diff --cached --check` 通过。比对确认启动 Effect 的函数体、保留的监听 Effect、重拍 Effect 函数体、拍照和路由 JSX 接线一致。 |

原测试全部保留。阶段 0.5 已提供字体变化、前台恢复和队列结束的行为测试，本阶段继续运行这些测试及原源码断言。

## 尚未验证

12 项真机行为仍为 `MANUAL_PENDING`，包括 Android 冷启动首屏时序、原生字体与前后台事件、跨 04:00 和清数据后的设备重挂载。自动化验证使用临时 SQLite 与 Mock，未构建 APK、操作手机或发送真实 DeepSeek 请求。
