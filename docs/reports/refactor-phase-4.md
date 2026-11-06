# App.tsx 分层重构阶段 4 报告

阶段 4 从 `master` 上的 `ed8d51b` 开始，阶段 3 的父提交为 `20250e2`。开始时工作区仅有既存未跟踪文件 `.workbuddy/memory/2026-11-06.md`。

## 文件与关键差异

| 文件 | 变更 |
|---|---|
| `health-ai-app/src/app/usePhotoCapture.ts` | 新增拍照 Hook，持有相机会话、预览、选图、补记、重拍标签、提交状态和结果餐食 ID。对外分组返回 `state` 与 `actions`。 |
| `health-ai-app/App.tsx` | 接入 Hook，保留各页面、相机和补记弹层的接线。419 行降为 277 行。 |
| `health-ai-app/__tests__/photo-submit-guards.test.tsx` | 增加九项行为回归，覆盖权限拒绝、相册取消和锁释放、旧相机回调、离页或卸载后的迟到选图、磁盘失败与重试、卸载后已开始的保存、无 Key 后续恢复及选图期间 Key 刷新。原有识别连点测试加验重复回调只调度一次。 |
| `health-ai-app/__tests__/camera-policy.test.ts`、`date-floor.test.ts`、`home-navigation.test.ts`、`queue-authorization-audit.test.ts`、`source-anchors.test.ts`、`wave1-guards.test.ts` | 迁移源码断言与切片锚点。保留 App 的识别和取消接线断言。核对两个既有系统提示的标题和正文，并扫描其余源码确保没有新增同类提示。 |
| `docs/reports/refactor-phase-4.md` | 本报告。完整差异随阶段 4 独立提交保留。 |

## 状态所有权与生命周期

- 相机组件继续管理原生权限申请、拒绝、捕获和关闭交互。Hook 持有相机会话，关闭或开启新会话后，旧组件回调无法提交到新会话。
- 相册请求和照片提交使用各自的同步 ref 锁。已选照片用对象身份、来源路由和 `clientOpId` 绑定。识别、重试及补记确认会核对当前选择，消费后的旧回调不会再次调度。锁由 `finally` 释放。
- 选图返回时检查挂载代次、发起导航栈和相机会话，避免旧选图开启预览或保存。已开始的写入继续走原来的文件和 SQLite 流程，卸载后跳过界面状态发布及识别调度。路由切换后的旧保存无法强制打开结果页。
- E3 仍以 `[retakeTarget, deps]` 为依赖，清理使旧重拍标签读取失效。事件动作使用 `useCallback`，通过 ref 检查当前会话、选择和导航。选图保留发起时的 Key 策略快照，避免稍后刷新出的已验证 Key 将一次本地保存升级为识别。
- 新餐食仍由原 `submitPhoto` 写文件并在事务内创建餐食、照片、任务及适用的授权，追加照片仍走原追加与逐任务授权入口。无 Key 时允许本地照片和未授权 queued job，设置 Key 后仍须用户选中任务并确认费用。授权规则、请求协议、SQLite Schema、营养计算和 UI 文案沿用原实现。

## 验证

| 检查 | 结果 |
|---|---|
| `npm run verify` | 退出码 0，TypeScript、ESLint 通过，ESLint 0 错误、0 警告。 |
| Node | 466/466，14 个 suite，0 skip。 |
| Jest/RNTL | 208/208，20 个 suite，0 skip。较阶段 3 增加九项。 |
| 拍照专项 | `meal-consent-scope`、`records-camera`、`photo-submit-guards` 共 44/44。阶段 4 开始前基线为 35/35。 |
| 源码反向验证 | 在隔离副本中执行 19 个反向探针，均触发对应断言失败。涵盖切片锚点、选图禁用调用、EXIF、授权、取消、补记、队列触发及系统提示。 |
| 密钥扫描 | 扫描 626 个文件，未发现疑似真实 DeepSeek Key。 |
| Git | 审阅完整差异，`git diff --cached --check` 通过。 |

## 尚未验证

测试使用 Mock、临时 SQLite 和测试文件。12 项设备场景仍为 `MANUAL_PENDING`。Android 系统相机与相册权限回调顺序、硬件返回、原生照片压缩遇到实际存储不足，以及保存途中被系统终止后的恢复仍待设备验证。阶段 4 未构建 APK、操作手机、发送真实 DeepSeek 请求或推送远程。
