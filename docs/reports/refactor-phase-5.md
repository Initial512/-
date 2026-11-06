# App.tsx 分层重构总结与阶段 5 报告

阶段 5 以 `master` 上的 `0a7cb61` 为父提交。开始时只有原有未跟踪文件 `.workbuddy/memory/2026-11-06.md`。该文件和原有两条 stash 保留。此次交付为本地独立提交。

## 阶段 0–5 提交链

| 阶段 | 提交 | 父提交 | App.tsx 行数 | 交付 |
|---|---|---|---:|---|
| 源码基线 | `6bec7ac` | `8b56380` | 721 | `refactor-baseline-0.3.1` 标签解析到此提交 |
| 0 | `c40b352` | `6bec7ac` | 721 | 基线报告与 APK 核验记录 |
| 0.5 | `9b8e1c9` | `c40b352` | 721 | 测试安全网、切片锚点校验 |
| 1 | `a771a67` | `9b8e1c9` | 685 | 导航、路由常量、共享类型和启动兜底 |
| 2 | `20250e2` | `a771a67` | 577 | 本地快照和启动 Hook |
| 3 | `ed8d51b` | `20250e2` | 419 | 详情读取、队列和 App 生命周期 Hook |
| 4 | `0a7cb61` | `ed8d51b` | 277 | 拍照、相册、补记和保存 Hook |
| 5 | 本报告所属提交 | `0a7cb61` | 105 | 路由分派、详情装配、四个覆盖层 |

## 阶段 5 文件与职责

| 文件 | 变更 |
|---|---|
| `health-ai-app/App.tsx` | 105 行，较阶段 4 减少 172 行。保留启动分流、Provider、清数据后重挂载、Hook 装配、日期派生、系统返回键和界面容器。 |
| `health-ai-app/src/app/screens/AppRouter.tsx` | 115 行。按路由渲染页面，以导航、快照、记录、详情、队列和拍照分组传入。餐食分支委托 `MealRoute`。保留内部版检查及正式版回落。 |
| `health-ai-app/src/app/screens/MealRoute.tsx` | 125 行。按餐食 ID 转发详情、结果展示和原操作回调。保留读 `navRef.current` 的授权复核、Key 实例匹配、任务归属、日期及餐次编辑的原调用顺序。 |
| `health-ai-app/src/app/overlays/RootTabs.tsx` | 13 行。底栏显示条件、标签切换的栈重置和拍照来源分派。 |
| `health-ai-app/src/app/overlays/HomeCalendar.tsx` | 15 行。快照域控制的首页日期选择。 |
| `health-ai-app/src/app/overlays/AlbumBackfill.tsx` | 14 行。记录页相册补记，使用同一日期下限和拍照 Hook 回调。 |
| `health-ai-app/src/app/overlays/CameraOverlay.tsx` | 16 行。将拍照状态、Key 状态和事件传给原相机组件。 |
| `health-ai-app/__tests__/router-dispatch.test.tsx`、`photo-submit-guards.test.tsx` | 通过真实 App 树覆盖新路由与覆盖层接线，复用原生和传输 Mock、临时 SQLite。 |
| `health-ai-app/__tests__/ai-insights.test.ts`、`camera-policy.test.ts`、`date-floor.test.ts`、`home-date.test.ts`、`home-navigation.test.ts`、`meal-date-edit.test.ts`、`profile-wizard.test.ts`、`source-anchors.test.ts`、`wave1-guards.test.ts` | 迁移源码断言，保留检查强度。详情编辑切片的起止锚点仍须有效且顺序正确。 |
| `docs/reports/refactor-phase-5.md` | 阶段报告和总结。完整差异由本地提交保留。 |

阶段 1–4 模块保持各自的状态所有权。导航 Hook 管栈与拦截器注册表，启动 Hook 管依赖与就绪，快照 Hook 管首页与本地读取，详情 Hook 管详情及待确认授权，队列 Hook 管执行状态，App 生命周期 Hook 管系统订阅与计时器，拍照 Hook 管会话及异步提交。

## 接线与生命周期复核

- 原调用顺序为窗口尺寸、导航、快照、启动、记录数据、详情、队列、返回键 Effect、App 生命周期、首页字体刷新 Effect、拍照，阶段 5 保留该顺序。六个新组件没有新状态、Effect 或订阅。App 的返回键仍只注册一次，依赖仍为 `[registry, dispatch, navRef]`，卸载调用 `remove()`。
- 保留屏幕容器及底栏、首页日历、相册补记、相机的相对顺序与挂载条件。详情页仍按餐食 ID 设置组件 key，档案页保留引导模式 key。页面拦截器、RN Modal 的返回入口和系统根页退出各沿用原路径。
- 对阶段 4 与当前源码逐段核对页面和回调。餐食详情回调除缩进和 JSX 返回形式外一致，首页与记录页复用原清理结果状态后再 push 的顺序。NativeConfig、应用服务、数据库和 UI 组件均无改动。
- 使用 TypeScript AST 从 `App.tsx` 递归核查本地运行时导入，阶段 4 的 125 个模块及本轮的 131 个模块均无循环和未解析路径。类型导入不生成运行时依赖，新装配组件以类型导入引用 Hook，未反向导入组合根。

## 验证记录

| 检查 | 结果 |
|---|---|
| `npm run verify` | 退出码 0。TypeScript、ESLint、Node、Jest 和密钥扫描全部通过。 |
| Node | 466/466，14 suites，0 skip，0 todo。 |
| Jest/RNTL | 211/211，20 suites，0 skip。保留原有 208 项并新增 3 项。 |
| 新增行为 | 详情返回保留记录页日期、系统返回键优先处理拦截器且只注册和清理一次。首页日历选择保留至切换标签后。无 Key 相册补记正确写入所选历史日和餐次代表时刻，并保留未授权 queued job。 |
| 阶段 4 对照 | 将最终版路由和拍照测试放入 `0a7cb61` 的隔离副本，两个 suite 共 18/18 通过，包含新增三项。 |
| 反向验证 | 隔离副本中 27/27 个单独变异触发预期断言失败。覆盖页面分派与旧路由、底栏与来源、档案步骤、内部版门禁、Key 直存、体重趋势、相机回调、首页日历、补记及详情日期下限、详情编辑两端锚点及注入队列或授权调用。变异未进入工作区。 |
| 密钥扫描 | 扫描 632 个文件，未发现疑似真实 DeepSeek Key。 |
| Git | 对照父提交审阅完整差异，检查空白错误。 |

## 卸载后已保存任务的恢复证据

阶段 4 的 `photo-submit-guards` 保留了「已开始保存 → 卸载 → 临时 SQLite 中照片、任务及授权写入完成 → 无提交触发、无请求」的测试。`app-lifecycle-refresh` 验证启动调度一次 `app_start`，`queue-authorization-audit`、`queue-cost-consent` 和 `native-config` 分别覆盖本地启动恢复、真实 runner 的领取约束和配置门禁。这些测试分别验证各环节，尚未串联同一次卸载保存与后续启动后的实际领取。

代码路径中，`useAppBoot` 先运行本地恢复，再由 `useAppLifecycle` 触发 `app_start`。持久化任务可在后续符合条件的调度中被领取，仍需网络、当前已验证 Key 实例、有效逐任务授权及配置许可。新 Android 进程的配置证据可能先拦截自动发送，正常前台恢复满足门禁后才可继续。无授权任务不因启动或设置 Key 被自动发送。

最小补测方案为延续阶段 4 用例，在同一临时 SQLite 中同时留一条已授权任务及一条未授权任务。卸载后释放保存并确认零请求，重开数据库并挂载 App，使用真实 runner、Mock 传输和受控 NativeConfig。验证新进程启动被门禁拦截时未预留额度，合法前台恢复后仅已授权且 Key 实例匹配的任务发送一次，未授权任务保持 queued。阶段 5 未为此改动生产行为。

## 待完成的设备验收

| 项目 | 待观察结果 | 状态 |
|---|---|---|
| L1 有 Key 和档案冷启动 | 骨架先出、数据后填、无闪白 | `MANUAL_PENDING` |
| L2 全新安装 | 欢迎页，仅在隔离设备或模拟器验收 | `MANUAL_PENDING` |
| L3 拍照 → 识别 → 详情 | 原生权限、阶段顺序、文案及数据库结果 | `MANUAL_PENDING` |
| L4 无 Key 拍照 | 本地保存、未授权任务、设置 Key 后无自动发送 | `MANUAL_PENDING` |
| L5 相册补记 | 原生相册回调、日期下限、历史日期和餐次 | `MANUAL_PENDING` |
| L6 重新拍摄 | 沿用原日期和餐次，成功后软删除旧记录 | `MANUAL_PENDING` |
| L7 识别中切后台再回来 | 2 秒/30 秒心跳切换及合法恢复 | `MANUAL_PENDING` |
| L8 跨 04:00 | 统计日切换，优先用受控时钟 | `MANUAL_PENDING` |
| L9 批量删除 | 部分失败时仍选中失败项 | `MANUAL_PENDING` |
| L10 无网络启动 | 无发送且额度不变 | `MANUAL_PENDING` |
| L11 清数据 | App 重挂载并返回欢迎页，仅在隔离环境验收 | `MANUAL_PENDING` |
| L12 系统返回键 | 弹层、页面面板、退页、根页退出顺序 | `MANUAL_PENDING` |

设备上的实际存储不足、保存途中进程被终止及重启后的恢复也待验证。重构后 APK 尚无产物，身份与签名比对为 `NOT_VERIFIED`。本轮未构建 APK、操作手机、调用真实 DeepSeek 或推送远程。
