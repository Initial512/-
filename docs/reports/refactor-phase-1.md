# App.tsx 分层重构阶段 1 报告

阶段 1 从 `master` 的 `9b8e1c9`（阶段 0.5）开始。源码基线是 `6bec7ac`，由标签 `refactor-baseline-0.3.1` 指向。阶段 0 报告提交是 `c40b352`。两份历史报告的 HEAD 命名已同步澄清。

## 变更范围

| 文件 | 变更 |
|---|---|
| `health-ai-app/src/app/routes.ts` | 提取设置入口映射和底部标签栏路由常量。 |
| `health-ai-app/src/app/appTypes.ts` | 提取 `Pending`、`SnapshotRequest`、`Detail` 和 `KeyState` 类型。 |
| `health-ai-app/src/app/StartupFallback.tsx` | 提取 Android 启动页、其他平台的加载提示和初始化失败页。重试仍由 `App.tsx` 清除错误并递增重试计数。 |
| `health-ai-app/src/app/useNavigation.ts` | 管理导航栈、当前路由、导航 ref 和返回拦截器注册表。返回稳定的 `push` 和 `pop`。 |
| `health-ai-app/App.tsx` | 接入四个模块，保留路由分派及唯一的系统返回键注册点。文件从 721 行减至 685 行。 |
| `docs/reports/refactor-baseline.md`、`docs/reports/refactor-phase-0.5.md` | 分别标明源码基线提交、阶段 0 报告提交和阶段 0.5 起点。 |

## Hook 生命周期

E1 的 `navRef` 同步随 `useNavigation` 挂载，依赖仍为 `[nav]`。它在原调用位置执行，初始化值、更新时机和数据清除后的重挂载边界一致。注册表沿用 `useMemo([])`，`push` 和 `pop` 使用 `useCallback([])`。

从自定义 Hook 取出 `dispatch` 和 `navRef` 后，ESLint 无法静态识别这两个值的稳定性。本批把它们补入使用它们的队列回调及 E5、E6、E7、E9 依赖数组。依赖数组的写法与方案矩阵有差异。两个值在同一次挂载期间保持相同引用，所以不会引入新的 Effect 触发条件或改变回调身份。E6 的注册、处理和清理仍在 `App.tsx` 原处。

## 验证

| 检查 | 结果 |
|---|---|
| `npm run verify` | 退出码 0。TypeScript 通过，ESLint 0 错误、0 警告。 |
| Node | 466/466 通过，14 个 suite，0 skip。 |
| Jest/RNTL | 191/191 通过，20 个 suite，0 skip。 |
| 密钥扫描 | 扫描 620 个文件，未发现疑似真实 DeepSeek Key。 |
| 源码差异 | 比对路由常量、启动界面与样式、导航 ref 同步、队列回调和 Effect 函数体、路由与拍照接线。 |

所有原有测试及源码断言保留。现有 A 类扫描已覆盖 `App.tsx` 和 `src`，C 类路由分派仍在原文件。三个源码切片的锚点和反向验证测试均通过，本批没有移动这些断言。

12 项设备场景仍为 `MANUAL_PENDING`。本阶段使用自动化验证，未构建 APK、操作设备或发送真实 DeepSeek 请求。完整 Git diff 记录在本阶段独立提交中。
