# AI 健康管理 App｜代码审计第三轮报告

审计范围：记录页数据读取、失效通知和异步生命周期。未修改 SQLite Schema、营养公式、费用授权状态机、Key 安全存储、DeepSeek transport、NativeConfig 配置门禁或 Orea 视觉。

## 1. Git 基线

- 分支：`ui/orea-redesign`
- 第二轮基线：`5e4298177de9d6cdbb20d62837e1567b0f8be05d`
- 第二轮基线父提交：第一轮提交 `45e2d4c7faca53d8c094c3d4add8e60450e50476`
- 第二轮提交已经在本轮开始前存在且工作树干净，因此本轮没有重复创建、改写或回退该提交。
- 基线提交中包含 `FULL_CODE_AUDIT_REPORT.md`。第二轮报告此前将其记为未跟踪文件；此处只记录提交状态差异，没有改写历史。
- 本轮没有创建提交，也没有推送。最终工作树包含本轮 5 个代码/测试路径以及本报告，共 6 个未提交路径；无暂存文件。

## 2. 优化前触发关系

之前 `App.tsx` 的记录页 effect 同时读取 `loadDashboard(...)` 与 `listRecordDates(...)`，依赖 `[deps, recordsDate, today, version]`。本机快照每次发布都会增加 `version`；本机快照定时器空闲时每 30 秒触发，队列运行时每 2 秒触发。队列结束的 `finally` 也会刷新本机快照，即使队列没有处理任务。因此这些变化会重复触发两项记录页 Repository 读取。

| 事件 | 优化前实际行为 |
|---|---|
| 首次进入记录页 / AI Insights | 读取选中日 dashboard 和 400 天日期标记 |
| 切换选中日期 | 两项读取都重跑；日期标记范围本身没有变化 |
| 首页/Key/档案等本机快照发布 | `version` 改变，两项记录读取都重跑 |
| 空闲定时刷新 | 每 30 秒随本机快照重跑两项记录读取 |
| 队列运行 | 每 2 秒随本机快照重跑两项记录读取 |
| 队列结束（包括无任务） | `finally` 刷新本机快照，再重跑两项记录读取 |
| 离开记录页 | effect cleanup 阻止结果写入，但数据库读取仍会继续；重进后再读 |
| 前台恢复 / 统计日变化 | 刷新本机快照并触发记录 effect；统计日语义为本地 04:00 |

## 3. 实施后的触发关系

新增 `RecordsDataController` 与 `useRecordsData`，记录页数据不再依赖通用 `version`。dashboard 与日期标记分别使用代次号，旧请求无法覆盖当前日期或已失效的页面状态。

| 事件 | 优化后行为 |
|---|---|
| 首次进入 / 从其他页面返回 | 读取当前 dashboard 和日期标记各一次 |
| 同一记录页上下文的重复 render / `version` 变化 | 不发起记录读取 |
| 切换日期 | 仅读取新选中日 dashboard；日期标记不重读 |
| `today` 变化（包括 04:00 日界） | dashboard 和日期标记按新上下文重读 |
| 成功新增餐食 | 只在 Repository 返回 `created` 时同时刷新两项；幂等重复不触发 |
| 删除餐食 | 餐食详情关闭后记录页重新进入并读取最新数据 |
| 队列恢复、领取任务、完成/失败结果落库 | 仅在实际任务状态变更后刷新 dashboard；日期标记不变 |
| 空闲队列 / 没有实际状态变化 | 不触发记录页 Repository 读取 |
| 前台恢复 / 手动重新读取 | 同时刷新 dashboard 与日期标记 |
| 离页 / Hook 卸载 | 递增请求代次并丢弃迟到结果；数据库调用本身不支持取消 |
| 读取失败 | 保留显式 `error` 状态；页面“重新读取”会重试两项读取 |

统计日仍由现有 `computeStatisticsDate` 计算。App 原有 30 秒本机快照会令 `today` 在统计日切换后重新计算；前台恢复则立即刷新。没有改变 04:00 业务规则。

`version` 仍用于餐食详情数据 effect；它已不再参与记录页数据 Hook 的失效条件。详情页查询的频率不属于本轮修改范围。

## 4. 修改文件与边界

- `App.tsx`：移除记录页本地状态和依赖 `version` 的重复查询 effect；接入 Hook；前台恢复、成功新增、队列状态实际变更时发出有针对性的刷新。详情页仍直接读取其自身所需的餐食数据。
- `src/features/records/recordsDataController.ts`：集中管理 dashboard/日期列表读取、加载与错误状态、刷新策略、请求代次和 dispose 生命周期；复用现有 `loadDashboard`、`listRecordDates` Repository。
- `src/features/records/useRecordsData.ts`：React `useSyncExternalStore` Hook glue；上下文只依赖 enabled/date/today，不依赖首页快照版本。
- `src/application/jobRunner.ts`：增加可选 `onRecordsChanged` 通知，在中断恢复、领取任务和任务落库后调用。通知异常被隔离，不改变队列结果。没有改变授权、预算预留、Key 校验、网络调用或 delivery 状态处理。
- `__tests__/records-data-lifecycle.test.ts`：新增 10 项逻辑层行为测试，采用真实 Node SQLite、现有 Repository/应用服务和 Mock fetch；未进行外网 DeepSeek 请求。

没有数据库迁移或数据格式变化。费用授权与其安全断言没有修改或删除。

## 5. 行为测试与验证

新增 10 项测试覆盖：首次进入、25 次相同上下文 render、日期选择、快速连续切换、旧结果覆盖保护、新增、删除、AI 识别领取与结果状态、空队列无读取、离开后重进、离页时取消发布、前台恢复、04:00 日界、读取失败和手动重试、controller dispose 后不发布结果（Hook 卸载清理调用同一 dispose）。

- `npm run verify`：PASS
- TypeScript：PASS（`npm run typecheck`）
- ESLint：PASS（`npm run lint`，无 warning）
- 自动化测试：313/313 PASS，12 suites，0 fail、0 skipped、0 cancelled；原 303 项仍全部存在，新增 10 项
- `npm run verify` 内密钥扫描：PASS，扫描 540 个文件，未发现疑似真实 DeepSeek Key；报告生成后的复扫：PASS，扫描 541 个文件，同样未发现疑似真实 DeepSeek Key
- `git diff --check`：PASS
- Expo Android autolinking `resolve --platform android --json`：PASS，解析到 `@ai-health/native-config` 的 `expo.modules.nativeconfig.NativeConfigModule`
- Expo Android autolinking `verify --platform android --verbose`：PASS，找到 NativeConfig 与 32 个依赖模块，输出 `Everything is fine!`

重复读取减少的证据来自 Repository 调用计数断言：首次进入各读一次；同上下文重复 25 次没有增加读取；日期切换只增加一次 dashboard 读取；空队列运行后 dashboard 读取计数不变；AI 任务状态变更只刷新 dashboard、不刷新日期标记。测试覆盖了控制器及真实 SQLite Repository；没有运行 Android 真机或 React Native UI 生命周期测试。

## 6. 安全与限制复核

- 未使用真实 API Key，也未发送真实 DeepSeek 请求；识别成功测试使用测试 Key 与 Mock fetch。
- 未构建 APK/EAS 归档、未操作设备、未访问或修改真实用户数据库。
- `git status` 仅显示本轮 App/队列协调代码、控制器/Hooks、测试及报告；没有 Key、数据库、APK、用户媒体或生成缓存变更。
- NativeConfig Android autolinking 仍发现正确 Kotlin 模块；本轮未改 NativeConfig 源码及字体配置门禁。
- 费用授权规则、Key 实例绑定、DeepSeek transport、`delivery_uncertain`、SQLite Schema/迁移、营养算法均未改动。

## 7. 残余风险与回归关注

1. SQLite 查询无法被控制器真正取消。离页或请求过期后会丢弃结果，但已开始的本地读取仍会执行；这是底层 Repository API 能力限制。
2. 队列每个真实任务状态转移都会触发 dashboard 读取。任务密集且处理很快时，上一读取可能在下一次读取前完成不了；代次保护会阻止旧结果发布，但不会取消已发出的 SQLite 读取。若 Android 性能分析显示有明显成本，可再针对队列事件做批次合并。
3. 统计日变更仍依赖 App 现有本机刷新节奏重新计算 `today`；后台期间由 AppState active 刷新，前台空闲时最多沿用原有约 30 秒刷新间隔。
4. 日期列表读取失败与 dashboard 读取失败共同显示现有记录页错误 UI，用户可用同一“重新读取”恢复；没有改变页面错误文案或视觉。
5. 本轮未在 Android 真机检查快速识别时的列表视觉更新、AppState 事件顺序或 SQLite contention；验证为 Node SQLite 逻辑测试和 Expo autolinking。

## 8. App.tsx 后续拆分建议

这轮已把记录页数据生命周期从 `App.tsx` 移出。App 目前为 415 行，仍负责路由、相机提交、队列触发和页面组合，但本轮没有证据要求立即再做大规模拆分；建议先保持当前改动稳定。后续如单独启动架构轮次，可优先评估将相机/相册提交协调提取为小型 Hook 或 application controller，并以行为测试覆盖导航和授权边界；暂不建议整体重写 App 根组件。
