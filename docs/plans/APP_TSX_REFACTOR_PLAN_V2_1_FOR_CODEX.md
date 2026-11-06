# App.tsx 分层重构 · 修订版方案（v2）

> 相对 v1 的修订：新增阶段 0 与阶段 0.5；Effect 约束从「文本不变」改为「行为等价」；测试迁移从「45 条全搬」改为分类处置；高风险批次前置安全网；补充模块接口契约表；验收标准不再以行数为准。\
> 状态：**有条件通过（执行版）**。以下附录 A 的补充约束优先于正文存在冲突的条款。

\---

## 一、六点修订对照

| # | 你的要求            | 本版做法                                                            | 章节     |
| - | --------------- | --------------------------------------------------------------- | ------ |
| 1 | 增加第零阶段          | 阶段 0 固化 Git / 测试 / APK / 业务行为四项基线，零生产代码改动                       | §3     |
| 2 | 修正 useEffect 约束 | 废弃「依赖数组文本不变」；改为 11 个 Effect 的等价性矩阵 + 跨 Hook 函数引用稳定性清单           | §5     |
| 3 | 调整测试迁移策略        | A/B/C/D 四类处置，15 条转真实行为测试，不机械搬运                                  | §7     |
| 4 | 加强高风险批次验收       | 新增阶段 0.5：在动生产代码\*\*之前\*\*补齐 3 个覆盖缺口 + 7 项安全回归                   | §4、§8  |
| 5 | 增加模块接口审查        | 13 个模块的状态所有者 / 输入 / 输出 / 生命周期 / 副作用 / 错误边界 / 稳定回调契约表；分组返回避免超大对象 | §6     |
| 6 | 保留五批独立提交        | 阶段 0 / 0.5 / 1-5 共 7 个独立 commit，每批全量质量门禁 + 最终 APK 集成验证          | §9、§11 |

\---

## 二、目标与验收标准

### 架构目标

```
组合根（App.tsx）      只做：Provider、Hook 装配、BackHandler 唯一注册、启动兜底
路由分派（AppRouter）  只做：route → 屏幕，7 个 case 内联，meal 委托容器
页面容器（MealRoute）  只做：把领域对象翻译成某个屏幕的 props
独立 Hooks            每个 Hook 独占一类状态，对外暴露分组接口
```

### 验收标准（**不以行数为准**）

全部满足才算完成：

1. **单一状态所有权**：每一份可变状态只被一个 Hook 拥有，其他模块只读或通过显式动作修改。
2. **依赖无环**：Hook 依赖图可拓扑排序，无循环。
3. **加页面成本**：新增一个路由页 = `stack.ts` 加一条 `Route` + `AppRouter.tsx` 加一个 case，**不需要改 App.tsx**。
4. **可独立测试**：每个 Hook 的状态与动作可以在不渲染完整 App 的情况下被断言。
5. **Effect 等价**：11 个 Effect 的触发条件、清理时机、注册次数与重构前逐条等价（§5 矩阵全部核对通过）。
6. **质量门禁全绿**：`npm run verify` 全通过，且**测试总数不减少、断言强度不降低**。
7. **APK 行为一致**：最终 APK 在真机跑通 §11 的 12 个场景。

`App.tsx` 行数作为**参考指标**记录，不作验收条件——如果某个 Hook 职责更清晰但 App.tsx 落在 130 行，这是可接受的结果。

\---

## 三、阶段 0：基线固化（零生产代码改动）

### 3.1 Git 基线

已采集到的现状：

| 项         | 值                                                                                       |
| --------- | --------------------------------------------------------------------------------------- |
| HEAD      | \`6bec7acfea507e86ea59df09b3d92447de0127cd\`（\`docs: record 0.3.1 build and install\`）  |
| 分支        | \`master\`（注：\`项目进度与交接.md\` 写的是 \`feat/premium-ui\`，\*\*实际已不是\*\*，文档待校正）                |
| 工作区       | 干净，仅 \`../.workbuddy/memory/\` 未跟踪                                                      |
| stash     | \`stash@{0}\` \`On round4/wave1\`、\`stash@{1}\` \`On ui/orea-redesign\` —— \*\*保留不动\*\* |
| 0.3.1 tag | \*\*不存在\*\*（最近 tag 为 \`m0-baseline-2026-10-27\`）                                        |

动作：

- 新建 tag `refactor-baseline-0.3.1` 指向 HEAD
- 记录 `git stash list`、`git rev-parse HEAD`、`git status --porcelain` 到基线文档
- **不删除、不 pop 任何 stash**

### 3.2 测试基线

- 完整跑一次 `npm run verify`，把原始输出存 `docs/reports/refactor-baseline.md`
- 记录：Node 测试数、Jest suite/test 数、`scan:secrets` 文件数、总耗时
- 记录当前已知的 460 / 182 / 609 三个数字作为回归下限
- **记录基线时同时记录 skip 数量，后续不得增加**

### 3.3 APK 基线

0.3.1 APK 已确认存在，但不在仓库 `artifacts/` 内（该目录仅有 0.2.9 的 5 个快照）。**阶段 0 不重建 APK**，只做以下记录：

1. 记录「基线 APK 存在于仓库外受控目录」这一事实；**不复制、不移动、不纳入 git**
2. 记录当前发布身份：包名 `com.aihealth.mvp`、versionName `0.3.1`、versionCode `17`、EAS 签名凭证未变更
3. 阶段 5 产物的合格条件：包名 / versionName / versionCode 与上述一致，且用同一 EAS 凭证签名（否则无法覆盖安装）
4. 真机行为基线以 §3.4 的 12 场景观察记录为准，**不做 APK 二进制比对**

### 3.4 关键生命周期基线（人工记录，作为重构后对照）

| #   | 场景             | 要记录的观察点                         | 执行方                               |
| --- | -------------- | ------------------------------- | --------------------------------- |
| L1  | 冷启动（有 Key、有档案） | 骨架耗时、首屏数据出现时机、有无闪白              | 用户（真机）                            |
| L2  | 冷启动（全新安装）      | 是否进欢迎页                          | 用户（仅隔离测试设备/模拟器）                         |
| L3  | 拍照 → 识别 → 详情   | 各阶段文案、stage 切换顺序、数据库行数变化        | 用户 + 自动化辅助                        |
| L4  | 无 Key 拍照       | 照片本地保存，可创建未授权 queued job；不创建费用授权、不请求 DeepSeek；设置 Key 本身不恢复任务，须用户明确选择任务并确认费用后才可继续 | 用户 + \`photo-submit-guards\` |
| L5  | 相册补记到历史日       | 日期/餐次选择、clamp 表现                | 用户                                |
| L6  | 重新拍摄           | 原日期餐次沿用、旧记录被软删除                 | 用户 + \`meal-consent-scope\`       |
| L7  | 识别中切后台再回来      | 心跳频率变化、恢复后状态                    | 用户                                |
| L8  | 跨 04:00        | 统计日切换、today 重算                  | 用户（改系统时间，或次日 04:00 后补测）           |
| L9  | 批量删除           | 部分失败时保持选中                       | 自动化（\`records-batch-delete-app\`） |
| L10 | 无网络启动          | 队列不发送、额度不变                      | 自动化（\`queue-cost-consent\`）+ 用户抽查 |
| L11 | 设置页清数据         | 重挂载、回到欢迎页                       | 自动化（\`clear-data\`）               |
| L12 | 返回键路径          | 面板 → 退页 → 退出                    | 自动化（\`critical-components\`）      |

> 我负责 L9-L12 的自动化覆盖，并产出 L1-L8 的逐条检查清单与记录模板；真机观察由你执行后回填。每一步重构后不对真机逐次验证，只在阶段 0 与阶段 5 各做一轮，中间靠自动化门禁。

产出：`docs/reports/refactor-baseline.md`，包含三部分——Git 与测试基线数据（含 skip 计数）、发布身份记录（包名 / versionName / versionCode / 签名凭证未变更）、12 场景的「基线观察」与「重构后」双栏对照表。

\---

## 四、阶段 0.5：安全网补齐（只新增测试，不改生产代码）

### 4.1 为什么必须有这个阶段

你要求第 3、4 批「单独增加安全回归测试」。如果等重构完再补，测试本身也是照着新代码写的，等于用被验证对象证明自己。

**正确顺序：先在旧代码上写测试、跑绿，再用它保护重构。** 这样每批重构后这些测试转红就一定是重构引入的。

### 4.2 已核实的覆盖缺口

| 安全点                               | 现有覆盖                                                                 | 结论         |
| --------------------------------- | -------------------------------------------------------------------- | ---------- |
| 逐任务费用授权                           | \`queue-cost-consent.test.ts\`、\`queue-authorization-audit.test.ts\` | 有          |
| 当前 Key 实例匹配                       | \`queue-cost-consent.test.ts\`（\`key_instance_id\` 条件）               | 有          |
| \*\*本地未发送请求退回预留额度\*\* | \`queue-cost-consent.test.ts\` 覆盖 transport-blocked 集成路径；重复退回和额度上限边界未覆盖 | 需补边界 |
| \`delivery_uncertain\` 不自动重试      | \`queue-cost-consent.test.ts\`、\`flows.test.ts\`                     | 有          |
| Key 重测与旧任务恢复分步确认                  | \`keySetup.test.ts\`                                                 | 有          |
| NativeConfig 门禁                   | \`native-config.test.ts\`                                            | 有          |
| \*\*权限拒绝 / 取消 / 快速重复点击不产生额外餐食\*\* | \*\*无\*\*（\`submissionLock\` / \`pickerLock\` 零测试）                   | \*\*缺口\*\* |
| 改日期/改餐次不触发授权                      | 仅源码正则（\`meal-date-edit\`）                                            | 需转真实测试     |

### 4.3 新增测试文件（5 个，全部先跑绿）

| 文件                                               | 类型                                               | 覆盖                                                                                                                                                                                              |
| ------------------------------------------------ | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| \`\_\_tests\_\_/queue-credit-refund.test.ts\`    | 临时 SQLite                                        | \`releaseReservedRequest\`：\`not_sent\` 时额度退回且不超 \`allowed_requests\`；重复调用不双退；\`markRequestNotSent\` 后任务停止；\`delivery_uncertain\` 不退额度且不重排；无 Key 照片可本地保存并创建 queued job，但无授权/请求，设置 Key 后自动触发不恢复，须明确选择任务并确认费用 |
| \`\_\_tests\_\_/photo-submit-guards.test.tsx\`   | RNTL 渲染 App（复用 \`meal-consent-scope\` 的 mock 套路） | 连点 \`onCapture\` 两次 → 只 1 条 meal；连点 \`onRecognize\` 两次 → 只 1 个 job；\`onCancelReview\` → 0 条 meal；权限拒绝 → 0 条 meal、0 job；相机/相册入口连点不重复创建 |
| \`\_\_tests\_\_/meal-edit-local-only.test.ts\`   | 临时 SQLite                                        | 改日期 / 改餐次后：\`ai_jobs\` 行数不变、\`job_cost_consents\` 不变、\`job_request_attempts\` 不变                                                                                                                |
| \`\_\_tests\_\_/router-dispatch.test.tsx\`       | RNTL                                             | \`route=records\` → 渲染 \`RecordsScreen\`；\`route=health, step=3\` → \`HealthProfileScreen\` 收 \`initialStep=3\`；\`route=exercise\` → \`ExerciseScreen\`；\`route=internal\` 且非内部版 → \`MeScreen\` |
| \`\_\_tests\_\_/app-lifecycle-refresh.test.tsx\` | RNTL                                             | \`fontScale\` 变化 → 触发一次 \`loadLocalSnapshot\`；前台恢复 → 读本机 + 调度 \`app_resume\`；队列收尾在首页刷新、在记录页不重复刷新                                                                                                |

> 若 RNTL 的 `renderHook` 在 14.1.0 不可用，则退化为「渲染 App + 从 mock 组件读 props / 调 props 回调」，与现有 2 个集成测试同套路，不新增依赖。当前 Jest 配置只发现 `__tests__/ui/**/*.test.tsx`；为保留本表所列 Stage 0.5 文件路径，阶段 0.5 会仅扩展 Jest 的 TSX 测试发现范围到 `__tests__/**/*.test.tsx`，不改变断言或测试命令边界。

### 4.4 执行纪律：先加后删

§7 中 D 类断言（可删除的源码正则）必须满足：

1. 新的行为测试已写好并跑绿
2. 新测试在**故意改坏生产代码**时会转红（逐个验证）
3. 之后才能删除旧断言

任一条件不满足，旧断言保留。

\---

## 五、Effect 等价性审查矩阵（替代「依赖数组文本不变」）

### 5.1 判定标准

一个 Effect 重构后合格，当且仅当：

- **E-a 实际触发条件等价**：同样的输入变化集合触发重跑
- **E-b 执行与清理时机正确**：cleanup 在该跑的时候跑，且不早于依赖的下游
- **E-c 不重复注册监听器**：连续多次重跑后监听器数量不累积
- **E-d 无 stale closure**：回调读到的是最新值，不是首次渲染捕获的
- **E-e 队列不重复运行**：`runQueue` 并发调用仍复用同一 controller
- **E-f 卸载后不发布旧状态**：`dispose` 后不再 setState

### 5.2 11 个 Effect 的逐一归属与依赖

| #   | Effect                        | 原依赖                                              | 新归属                  | 新依赖                        | 等价性论证                                                                                                                                                   | 风险        |
| --- | ----------------------------- | ------------------------------------------------ | -------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| E1  | \`navRef\` 同步                 | \`[nav]\`                                        | \`useNavigation\`    | \`[nav]\`                  | 同构搬移                                                                                                                                                    | 低         |
| E2  | \`optsRef\` 同步                | \`[jsonMode, timeoutSec]\`                       | \`useJobQueue\`      | \`[jsonMode, timeoutSec]\` | 同构搬移                                                                                                                                                    | 低         |
| E3  | \`retakeTarget\` 查记录          | \`[retakeTarget, deps]\`                         | \`usePhotoCapture\`  | 同                          | 同构搬移                                                                                                                                                    | 低         |
| E4  | reader 创建                     | \`[]\`                                           | \`useLocalSnapshot\` | \`[]\`                     | \`alive\`/\`lifecycle\` 改为 \`lifetime\` 对象；\`useRef({alive:false,lifecycle:0}).current\` 身份永久稳定，不影响 \`[]\` 语义                                           | \*\*中\*\* |
| E5  | 启动                            | \`[refresh, initAttempt]\`                       | \`useAppBoot\`       | 同                          | \`refresh\` 是 \`useCallback([])\`，身份稳定；\`initAttempt\` 语义不变                                                                                             | \*\*中\*\* |
| E6  | BackHandler                   | \`[registry]\`                                   | \*\*App.tsx 不变\*\*   | 同                          | 完全不改（保留「唯一注册点」不变量）                                                                                                                                      | 无         |
| E7  | appState / network / dueTimer | \`[deps, runQueue, refresh, refreshRecordsAll]\` | \`useAppLifecycle\`  | 同                          | \`runQueue\`=\`useCallback([refresh, refreshRecords])\`，两个依赖均稳定 → 稳定；\`refreshRecordsAll\`=\`controller.refreshAll\`（readonly 箭头函数，随 controller 固定）→ 稳定 | \*\*高\*\* |
| E8  | fontScale 刷新                  | \`[deps, fontScale, refresh, route.name]\`       | \*\*App.tsx 不变\*\*   | 同                          | 保留在组合根，\`refresh\`/\`route\` 以裸名解构                                                                                                                      | 低         |
| E9  | 心跳 30s/2s                     | \`[deps, refresh, running]\`                     | \`useAppLifecycle\`  | 同                          | \`running\` 来自 \`useJobQueue\`，每次变化重建 timer 是\*\*原设计意图\*\*（2s↔30s 切换）                                                                                   | \*\*高\*\* |
| E10 | photoConsent 失效               | \`[detailId, setPhotoConsent]\`                  | \`useMealDetail\`    | 同                          | \`setPhotoConsent\`=\`useCallback([])\`                                                                                                                 | 低         |
| E11 | detail 加载                     | \`[deps, detailId, detailEpoch, detailAttempt]\` | \`useMealDetail\`    | 同                          | 四者语义不变；\`detailEpoch\` 仍由三个写入方 \`bumpDetailEpoch()\` 驱动                                                                                                 | 中         |

> E7 / E9 标记为高风险：前者涉及监听器注册与 `coldStartScheduled` 一次性标记，后者涉及 timer 重建频率。两处都必须在阶段 0.5 的 `app-lifecycle-refresh` 测试覆盖后，才能在阶段 3 动。

### 5.3 跨 Hook 函数引用稳定性清单

这是跨 Hook 拆分最容易出错的地方。**未列在此表的函数一律禁止进入 `useEffect` 依赖数组。**

| 函数                                                     | 来源                                                           | 稳定性             | 能否进 deps  |
| ------------------------------------------------------ | ------------------------------------------------------------ | --------------- | --------- |
| \`refresh\`                                            | \`useLocalSnapshot\` ← \`useCallback([], …)\`                | 永久稳定            | 可以        |
| \`runQueue\`                                           | \`useJobQueue\` ← \`useCallback([refresh, refreshRecords])\` | 依赖均稳定 → 稳定      | 可以        |
| \`bumpDetailEpoch\`                                    | \`useMealDetail\` ← \`useCallback([])\`                      | 永久稳定            | 可以        |
| \`recordsData.refreshAll / refreshData / mealChanged\` | \`RecordsDataController\` readonly 箭头函数                      | 随 controller 稳定 | 可以        |
| \`setPhotoConsent\`                                    | \`useMealDetail\` ← \`useCallback([])\`                      | 永久稳定            | 可以        |
| \`selectHomeDate\`                                     | \`useLocalSnapshot\` 内联                                      | \*\*每次渲染新引用\*\* | 禁止，仅事件处理器 |
| \`minSelectableDate\`                                  | App.tsx 内联                                                   | \*\*每次渲染新引用\*\* | 禁止，仅事件处理器 |
| \`openMeal\` / \`openMealDetail\`                      | App.tsx 内联                                                   | \*\*每次渲染新引用\*\* | 禁止，仅事件处理器 |

若某个 Effect 确实需要不稳定函数，必须改为 ref 转发（参照现有 `navRef` / `homeDateRef` / `optsRef` 手法），不得直接放进 deps。

### 5.4 Stale closure 专项（必须在重构中原样保留的手法）

现有代码用 4 个 ref 规避闭包捕获：

| ref                 | 用途                                                   | 若丢失的后果            |
| ------------------- | ---------------------------------------------------- | ----------------- |
| \`homeDateRef\`     | \`refresh\` 读最新选中日，而不是 \`useCallback([])\` 捕获的初始值    | 选过去日期后刷新永远读今天     |
| \`navRef\`          | \`runQueue\` 收尾时判断当前路由、\`onAuthorizeAppend\` 断言餐食未切换 | 队列刷新错页面 / 授权到错误餐食 |
| \`keyStateRef\`     | 回调里读最新 Key 状态                                        | Key 变更后仍按旧状态分支    |
| \`photoConsentRef\` | 批量删除/重拍/授权时读最新 consent                               | 清错 consent        |

`cameraMealId` / `cameraRetakeOf` / `submissionLock` / `pickerLock` 同属此类，搬入 `usePhotoCapture` 时必须保持 ref 而非 state。

### 5.5 卸载后不发布旧状态（已有保障，需确认调用时机）

`createLocalReader` 内部已有完整保护（`localRecovery.ts` L36/44/48/52/56/66/78）：

- `disposed` 标志在 `load` 返回后、`publish` 前都检查
- `dispose()` 执行 `requested += 1`，让所有 in-flight ticket 失效

重构要求：`useLocalSnapshot` 的 cleanup 必须**恰好在组件卸载时**调用 `reader.dispose()`，且不得因 `deps` 变化提前 dispose。方案：effect 依赖保持 `[]`，`dispose` 写在同一个 effect 的 cleanup 里。

\---

## 六、模块接口契约（第 5 点）

### 6.1 文件清单与状态所有权

| 模块                        | 独占的状态                                                                                                                                                                            | 行数估算 |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| \`routes.ts\`             | 无（常量）                                                                                                                                                                            | 20   |
| \`appTypes.ts\`           | 无（类型）                                                                                                                                                                            | 40   |
| \`StartupFallback.tsx\`   | 无                                                                                                                                                                                | 30   |
| \`useNavigation.ts\`      | \`nav\` / \`navRef\` / \`registry\`                                                                                                                                              | 50   |
| \`useLocalSnapshot.ts\`   | \`planning\` \`homeDate\` \`homeCalendar\` \`homeRecordDates\` \`dateFloorSources\` \`dashboard\` \`keyState\` \`failedCount\` \`meals\` \`mealCount\` + \`reader\` \`lifetime\` | 180  |
| \`useAppBoot.ts\`         | \`deps\` \`ready\` \`initError\` \`initAttempt\`                                                                                                                                 | 60   |
| \`useMealDetail.ts\`      | \`detail\` \`detailError\` \`detailWarning\` \`detailAttempt\` \`detailEpoch\` \`photoConsent\`                                                                                  | 90   |
| \`useJobQueue.ts\`        | \`running\` \`lastRun\` \`jsonMode\` \`timeoutSec\` \`abortRef\` \`optsRef\`                                                                                                     | 90   |
| \`useAppLifecycle.ts\`    | \`online\` \`coldStartScheduled\` \`statsDayRef\` \`pulseDay\`                                                                                                                   | 100  |
| \`usePhotoCapture.ts\`    | \`pending\` \`albumBackfill\` \`retakeTo\` \`cameraFrom/Photo/Source/Stage\` \`submitting\` \`submitMsg\` \`resultMealId\` \`submissionLock\` \`pickerLock\`                     | 220  |
| \`screens/AppRouter.tsx\` | 无（纯分派）                                                                                                                                                                           | 130  |
| \`screens/MealRoute.tsx\` | 无（纯翻译）                                                                                                                                                                           | 110  |
| \`overlays/\*.tsx\` ×4    | 无                                                                                                                                                                                | 120  |

### 6.2 接口契约表

| 模块                   | 输入                                                                                                                                           | 输出                                                                                                                                                                  | 生命周期                       | 副作用                                      | 错误边界                                                                                                 | 稳定回调要求                                                            |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| \`useNavigation\`    | 无                                                                                                                                            | \`{ nav, route, navRef, registry, dispatch, push, pop }\`                                                                                                           | 组件挂载期                      | 无（纯 reducer）                             | 无                                                                                                    | \`push\`/\`pop\` 必须 \`useCallback([])\`                           |
| \`useLocalSnapshot\` | 无                                                                                                                                            | \`{ data: {…8 项}, home: { date, calendar, setCalendar, select }, refresh, lifetime, metadataRefreshFailed }\`                                                       | reader 挂载即创建、卸载即 dispose   | 创建 reader、启动读取、日志                        | 读失败置 \`dashboard='error'\` / \`keyState='error'\`；\`onError\` 兜底                                     | \`refresh\` 必须 \`useCallback([])\` 且只读 \`homeDateRef\`            |
| \`useAppBoot\`       | \`{ dispatch, refresh }\`                                                                                                                    | \`{ deps, ready, initError, retryInit }\`                                                                                                                           | 挂载跑一次；\`initAttempt\` 变化重跑 | 打开数据库、迁移、恢复、\`setDeps\`、首次 refresh       | \`catch\` → \`setInitError(message)\`；\`cancelled\` 标志阻止卸载后 setState                                 | \`retryInit\` 可内联                                                 |
| \`useMealDetail\`    | \`{ deps, detailId }\`                                                                                                                       | \`{ detail, setDetail, detailError, detailWarning, detailAttempt, setDetailAttempt, detailEpoch, bumpDetailEpoch, detailId, consent: { value, set, ref, clear } }\` | 跟随 \`detailId\`            | 6 路 \`Promise.allSettled\` 读详情           | 整体失败 → \`detailError\`；部分失败 → \`detailWarning\`；\`active\` 标志                                        | \`setDetail\`/\`bumpDetailEpoch\`/\`clear\` 均 \`useCallback([])\` |
| \`useJobQueue\`      | \`{ lifetime, navRef, refresh, refreshRecords, bumpDetailEpoch }\`                                                                           | \`{ runQueue, running, lastRun, jsonMode, setJsonMode, timeoutSec, setTimeoutSec, cancelRun }\`                                                                     | 常驻                         | 运行队列、abort、日志                            | \`try/catch\` → \`queue.run_crashed\`；\`finally\` 保证 \`running=false\`                               | \`runQueue\` 依赖必须恰好 \`[refresh, refreshRecords]\`                 |
| \`useAppLifecycle\`  | \`{ deps, navRef, refresh, refreshRecordsAll, runQueue, running, bumpDetailEpoch }\`                                                         | \`{ online }\`                                                                                                                                                      | 跟随 \`deps\`                | 注册 AppState/Network 监听、dueTimer、心跳 timer | 网络读取 \`.catch(undefined)\`；\`hasRunnableJobs\` \`.catch\`                                            | 无导出回调                                                             |
| \`usePhotoCapture\`  | \`{ deps, nav, refresh, refreshRecordsAfterMealChange, bumpDetailEpoch, runQueue, keyState, recordsDate, minSelectableDate, clearConsent }\` | \`{ state: {…11 项}, actions: {…12 项} }\`                                                                                                                            | 常驻                         | 调用 ImagePicker、写库、导航、跑队列                 | \`pick\` catch → Alert + \`submitMsg\`；\`save\` catch → \`submitMsg\` + 回 \`review\`；\`finally\` 释放锁 | \`actions\` 全部 \`useCallback\`，依赖中含 \`deps\`                      |

### 6.3 如何避免「超大返回对象」与「几十个无关 props」

**分组返回**（不是摊平）：

```
// useLocalSnapshot：5 个顶层字段，而不是 15 个
{ data: {...}, home: {...}, refresh, lifetime, metadataRefreshFailed }

// usePhotoCapture：2 个顶层字段，而不是 23 个
{ state: {...}, actions: {...} }
```

**AppRouter 只收领域分组，不收散字段**：

```
interface AppRouterProps {
  deps; today; recordsDate;
  nav;        // 导航域
  session;    // 快照域
  records;    // 记录页域
  detail;     // 详情域
  queue;      // 队列域
  photo;      // 拍摄域
  resultMealId; minSelectableDate; selectHomeDate;
  openMeal; onDataCleared;
}
```

14 个字段，但 6 个是**领域分组对象**，不是"几十个无关 props"。

**MealRoute 只解构它需要的 6 个分组**：

```
const { pop, push, navRef, dispatch } = nav;
const { refresh, data, metadataRefreshFailed } = session;
const { running, runQueue } = queue;
const { detail, setDetail, photoConsent, clear } = mealDetail;
const { pick } = photo.actions;
const refreshRecordsAfterMealChange = records.mealChanged;
```

禁止把 `lifecycle`、`boot`、`records.dates` 等无关字段传进 `MealRoute`。

### 6.4 三个关键设计决策（沿用 v1，论证不变）

1. **只把 `case 'meal'` 拆容器**：88 行 vs 其余 7 个 case 合计 47 行。为 1-4 行的 case 建文件是纯转发。且 6 条路由接线断言钉在 switch 上，拆散反而弱化语义。
2. **心跳独立成 `useAppLifecycle`**：心跳需要 `running`（来自 `useJobQueue`），而 `useJobQueue` 需要 `refresh`（来自 `useLocalSnapshot`）。放进 snapshot 必成环。
3. **`BackHandler` 留在 `App.tsx`**：`wave1-guards` 的断言标题即「只有 App.tsx 注册系统返回键」，组合根唯一注册本就是该不变式的结构性表达。这条断言**不需要任何改动**。

\---

## 七、测试迁移策略（第 3 点）

### 7.1 四类处置

| 类         | 定义                    | 数量 | 处置                                  |
| --------- | --------------------- | -- | ----------------------------------- |
| \*\*A\*\* | 架构 / 安全不变量（文本断言是恰当表达） | 18 | 保留，只改读哪个文件；5 条顺带扩大扫描范围              |
| \*\*B\*\* | 「这段代码不该做危险的事」，行为测试更准确 | 15 | \*\*转为真实逻辑 / RNTL 行为测试\*\*，转成功后删原断言 |
| \*\*C\*\* | 路由接线语义（JSX 结构本身即契约）   | 6  | 保留，改落点                              |
| \*\*D\*\* | 语义已被 B 类新测试完全覆盖       | 6  | \*\*先加后删\*\*（§4.4 三条纪律）             |

### 7.2 A 类：保留的架构不变量（18 条）

`BackHandler` 唯一 · `Alert.alert` 恰好 2 处且文案固定 · `exif: false` · `saveApiKey`/`'key_saved'` 不在 UI 层 · 无 `statusText(` · 无 `toast|snackbar` · 无 `__DEV__` · 无 `示例数据|〔|〕` · 无 `今日日报|趋势页|记录体重|改份量` · 迁移数 = 8 · 无 `weightTrend|previewFeatures` · `runInternalOnly(isInternalBuild())` ×2 · 无 `earliestUseDate` · 无 `launchCameraAsync|PhotoDraftSheet` · 无 `aiInsights` · 取消拍摄 5 条 setState 串

### 7.3 B 类：转为行为测试（15 条）

| 原断言                                                                         | 转换后的测试（阶段 0.5 或对应批次）                                                                                                      | 断言强度                    |                                           |                         |                                                                           |                             |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ----------------------------------------- | ----------------------- | ------------------------------------------------------------------------- | --------------------------- |
| \`meal-date-edit\`：\`edit\` 切片内无 \`authorizeJobs\\                          | queueMealCorrection\\                                                                                                     | runQueue\\              | pop\\                                     | dispatch\`              | 改日期/餐次后 \`ai_jobs\`、\`job_cost_consents\`、\`job_request_attempts\` 三表行数不变 | \*\*更强\*\*（查真实数据，不只查代码有没有写） |
| \`home-navigation\`：\`pick\` 内无 \`submitPhoto\\                             | runQueue\\                                                                                                                | authorizeJobs\`         | 选相册只落 \`meal_photos\`，不建 \`ai_jobs\`、不扣额度 | \*\*更强\*\*              |                                                                           |                             |
| \`camera-policy\`：\`=== 'save_first') void save(1, false, next, true)\`     | 无 Key 时保存后：1 条 meal + 0 job                                                                                               | \*\*更强\*\*              |                                           |                         |                                                                           |                             |
| \`camera-policy\`：\`if (noKey) setCameraStage('saved_no_key')\`             | 同上，断言最终 stage                                                                                                             | 等价                      |                                           |                         |                                                                           |                             |
| \`camera-policy\`：\`onRecognize\` / \`onCancelReview\`                      | RNTL 点「取消」→ 0 条 meal；点两次「识别」→ 1 个 job                                                                                     | \*\*更强\*\*              |                                           |                         |                                                                           |                             |
| \`local-recovery\`：\`[deps, fontScale, refresh, route.name]\`               | 改 \`fontScale\` → 触发一次 \`loadLocalSnapshot\`                                                                              | \*\*更强\*\*（测行为而非文本）     |                                           |                         |                                                                           |                             |
| \`local-recovery\`：\`state === 'active'…void refresh(deps)\`                | 前台恢复 → 读一次本机、不启动队列                                                                                                        | \*\*更强\*\*              |                                           |                         |                                                                           |                             |
| \`local-recovery\`：\`keyPaused \\                                           | \\                                                                                                                        | routeName === 'home' \\ | \\                                        | routeName === 'aiKey'\` | 队列结束后：首页刷新 / 记录页不重复刷新 / Key 暂停时任何页都刷新                                     | \*\*更强\*\*                  |
| \`queue-authorization\`：\`triggers.start()\` / \`appState\` / \`network\`   | 冷启动调 1 次 \`app_start\`；\`background→active\` 调 1 次 \`app_resume\`；\`offline→online\` 调 1 次 \`network_restored\`，重复事件不重复触发 | 等价（已有纯函数测试可复用）          |                                           |                         |                                                                           |                             |
| \`queue-authorization\`：\`runQueue(deps, 'submitted')\`                     | 提交照片后队列恰好运行 1 次，且只认领本任务授权                                                                                                 | \*\*更强\*\*              |                                           |                         |                                                                           |                             |
| \`ai-insights\`：\`case 'records':…\<RecordsScreen\`                         | 渲染 \`AppRouter\`（route=records）→ 出现 \`RecordsScreen\`                                                                     | 等价                      |                                           |                         |                                                                           |                             |
| \`home-navigation\`：\`\<OreaTabs active=\`                                  | 渲染 \`RootTabs\` → \`active\` prop 正确                                                                                      | 等价                      |                                           |                         |                                                                           |                             |
| \`profile-wizard\`：\`initialStep={route.step}\`                             | 渲染 \`AppRouter\`（route=health, step=3）→ \`HealthProfileScreen\` 收 \`initialStep=3\`                                       | 等价                      |                                           |                         |                                                                           |                             |
| \`date-floor\`：\`clampBackfillDate(...)\`                                   | 补记日期超范围被 clamp 到下限                                                                                                        | 等价                      |                                           |                         |                                                                           |                             |
| \`home-date\`：\`forDate: resolveHomeDate(homeDateRef.current, currentDay)\` | 选过去日期 → 刷新读的是那一天；重新进入首页仍停在那天                                                                                              | \*\*更强\*\*              |                                           |                         |                                                                           |                             |

### 7.4 C 类：路由接线（6 条，改落点）

`case 'internal':\n\s+screen = isInternalBuild()` · `case 'exercise': screen = <ExerciseScreen` · `onRecords={() => push({ name: 'records'` · `onSelect={(tab) => { const next: Route = tab === 'records'` · `onPickSource={(source) => pick(…)` · `onLibrary={() => { void pick('library', 'records', true)`

### 7.5 D 类：先加后删（6 条）

`homeCalendar && today ? <DatePickerSheet…` · `doesNotMatch(slice({homeCalendar &&…{albumBackfill &&), /minDate=/)` · `backfill={{ minDate: …` · `today, minDate: minSelectableDate(today)` · `selectedDate, minDate: …` · `setDateFloorSources(snapshot.dateFloorSources.value)`

### 7.6 防「静默失效」（硬性要求）

现有 3 处 `slice(indexOf(a), indexOf(b))` 断言：若锚点找不到，`indexOf` 返回 -1，`slice` 得空串，`doesNotMatch` **恒真** —— 测试显示绿色但什么都没验证。

迁移硬性要求：

1. 每个 `slice` 前加 `assert.ok(index >= 0, '锚点必须命中: <锚点原文>')`
2. 迁移完成后**逐个反向验证**：故意在对应位置插入被禁止的调用（如给 `save` 加一个 `runQueue(`），确认测试变红，再撤销
3. 反向验证结果记录在 commit message 或基线文档

\---

## 八、高风险批次安全回归清单（第 4 点）

### 8.1 七项安全点的验收矩阵

| # | 安全点                          | 保护测试                                                | 在哪个批次前必须绿   |
| - | ---------------------------- | --------------------------------------------------- | ----------- |
| 1 | 逐任务费用授权不变                    | \`queue-cost-consent.test.ts\`                      | 阶段 0 基线（已有） |
| 2 | 当前 Key 实例匹配不变                | \`queue-cost-consent.test.ts\`（\`key_instance_id\`） | 阶段 0（已有）    |
| 3 | 本地未发送请求退回预留额度 | \`queue-cost-consent.test.ts\` + \`queue-credit-refund.test.ts\`（阶段 0.5 新建） | 阶段 3 前 |
| 4 | \`delivery_uncertain\` 不自动重试 | \`queue-cost-consent.test.ts\` + 新测试补不退额度、不重排       | 阶段 3 前      |
| 5 | Key 重测与旧任务恢复分步确认             | \`keySetup.test.ts\`                                | 阶段 0（已有）    |
| 6 | NativeConfig 门禁不被绕过          | \`native-config.test.ts\`                           | 阶段 0（已有）    |
| 7 | 权限拒绝 / 取消 / 连点不产生额外餐食或 AI 请求 | \`photo-submit-guards.test.tsx\`（阶段 0.5 新建） | 阶段 4 前 |

### 8.2 阶段 3（useJobQueue / useAppLifecycle）专项门禁

进入阶段 3 前必须满足：

- 8.1 中 #1–#6 全绿
- `app-lifecycle-refresh.test.tsx` 全绿
- 该批次 commit 前额外跑：`npm test -- queue-cost-consent queue-authorization-audit queue-credit-refund`（每组单独跑一遍，排除测试间污染）

### 8.3 阶段 4（usePhotoCapture）专项门禁

进入阶段 4 前必须满足：

- 8.1 中 #7 全绿
- `photo-submit-guards.test.tsx` 覆盖 4 个场景：连点拍摄、连点识别、取消、权限拒绝
- 该批次 commit 前额外跑：`npm run test:ui -- meal-consent-scope records-camera photo-submit-guards`

### 8.4 全部测试只允许 Mock 网络与临时 SQLite

- 不调用真实 DeepSeek 接口
- 不读写用户真实 `health_data.sqlite`
- 不修改 SecureStore
- 新增测试全部沿用现有 `__tests__/helpers/nodeAdapters.ts` 的 `makeEnv()`

\---

## 九、提交计划（阶段 0 / 0.5 / 1-5，共 7 个独立 commit）

**目标分支：`master`**（已确认，不新建分支）。基线提交为 `6bec7ac`。每批一个 commit，commit message 统一前缀 `refactor(app):`，并写明「纯结构搬移 + 断言落点迁移，无行为变更」。任一批失败用 `git revert <sha>` 回滚，不回退已通过的批次。

| 阶段          | 内容                                                                         | 生产代码改动 | 测试改动              | 门禁                    |
| ----------- | -------------------------------------------------------------------------- | ------ | ----------------- | --------------------- |
| \*\*0\*\*   | 基线固化：tag + 基线文档 + 基线 APK + 12 场景记录                                         | 无      | 无                 | \`npm run verify\` 存档 |
| \*\*0.5\*\* | 安全网：5 个新测试文件                                                               | 无      | 只新增               | 5 个新文件全绿 + 反向验证       |
| \*\*1\*\*   | \`routes.ts\` \`appTypes.ts\` \`StartupFallback.tsx\` \`useNavigation.ts\` | 有      | A/C 类落点调整         | 全量 verify             |
| \*\*2\*\*   | \`useLocalSnapshot.ts\` \`useAppBoot.ts\`                                  | 有      | B 类 3 条转测试 + 落点   | 全量 verify             |
| \*\*3\*\*   | \`useMealDetail.ts\` \`useJobQueue.ts\` \`useAppLifecycle.ts\`             | 有      | B 类 4 条 + §8.2 专项 | 全量 verify + 专项        |
| \*\*4\*\*   | \`usePhotoCapture.ts\`                                                     | 有      | B 类 5 条 + §8.3 专项 | 全量 verify + 专项        |
| \*\*5\*\*   | \`screens/AppRouter\` \`screens/MealRoute\` \`overlays/\*4\`               | 有      | C 类落点 + D 类先加后删   | 全量 verify + APK 构建    |

### 9.1 每批必须满足

1. `npm run typecheck && npm run lint && npm test && npm run test:ui && npm run scan:secrets` 全绿
2. **测试总数不减少**（node 与 jest 分别核对；D 类删除必须先由 B 类新增覆盖，净值不得为负）
3. **skip 数不增加**
4. 不得出现 `test.skip` / `describe.skip` / `--passWithNoTests` / 放宽 `assert` 参数

### 9.2 禁止的变绿手段（明确列出）

- 删除测试文件或测试用例
- 加 `.skip` / `.todo` / `xit`
- 把 `assert.equal` 改成 `assert.ok(true)`
- 把 `doesNotMatch` 改成 `match` 以规避失败
- 缩小扫描范围（唯一例外：A 类中 5 条**扩大**范围）
- 修改 `jest.config` / `tsconfig` 放宽严格度
- 注释掉断言

\---

## 十、风险控制表

| #   | 风险               | 触发条件                                        | 影响                           | 概率            | 检测手段                                                     | 缓解措施                                                  | 回滚点    |
| --- | ---------------- | ------------------------------------------- | ---------------------------- | ------------- | -------------------------------------------------------- | ----------------------------------------------------- | ------ |
| R1  | Effect 触发条件漂移    | 跨 Hook 后 deps 值变化                           | 重复刷新 / 不刷新 / 队列重复跑           | 中             | §5 矩阵逐条核对 + \`app-lifecycle-refresh\` 测试                 | 高风险 Effect（E7/E9）留到最后；不稳定函数用 ref 转发                   | 阶段 3   |
| R2  | Stale closure    | 丢了 \`homeDateRef\`/\`navRef\` 等 4 个 ref 的读法 | 选日期失效 / 队列刷新错页 / 授权到错餐食      | 中             | code review 清单（§5.4）+ 手动跑 L8/L3/L12                      | 搬移时 ref 保持 ref，不改 useState                            | 阶段 2/4 |
| R3  | 队列重复运行           | \`runQueue\` 引用不稳定导致 effect 重跑              | 重复扣费、重复 AI 请求                | \*\*低但后果重\*\* | \`queue-authorization-audit\` + 新增「队列恰好跑 1 次」测试          | \`joined\` 复用 controller 逻辑原样保留；\`abortRef\` 不移出 hook | 阶段 3   |
| R4  | 卸载后发布旧状态         | \`reader.dispose\` 时机改变                     | 内存泄漏 / setState on unmounted | 低             | \`createLocalReader\` 自带 disposed 检查                     | effect 依赖保持 \`[]\`，cleanup 只调 dispose                 | 阶段 2   |
| R5  | 费用授权被绕过          | 授权逻辑被搬错 hook 或提前调用                          | \*\*真金白银损失\*\*               | 低             | \`queue-cost-consent\` 12 项 + \`queue-credit-refund\` 新增 | 授权路径不重写，只搬位置；阶段 3/4 专项门禁                              | 阶段 3/4 |
| R6  | 测试静默失效           | \`slice\` 锚点落空                              | 假绿，掩盖回归                      | \*\*中高\*\*    | \`assert.ok(index>=0)\` + 逐个反向验证                         | §7.6 三条硬性要求                                           | 每批     |
| R7  | 断言强度被削弱          | 迁移时顺手放宽                                     | 回归漏检                         | 中             | 逐条 diff 审查                                               | §7.1 分类表 + §9.2 禁止清单                                  | 每批     |
| R8  | APK 行为与源码不一致     | 基线 APK 缺失 / 构建输入不干净                         | 无法证明「行为等价」                   | 中             | 阶段 0 的 \`apksigner\` + \`apkanalyzer\` 比对                | 构建前 \`git status\` 必须干净；记录源文件哈希                       | 阶段 0   |
| R9  | 范围膨胀             | 「顺手」修 \`photoConsent\` 死路径、改 UI、动营养算法       | 混淆行为变更与结构变更                  | 中             | commit diff 只看搬迁与重命名                                     | §12 明确不做清单                                            | 每批     |
| R10 | 阶段 0.5 测试依赖新基建失败 | \`renderHook\` 在 RNTL 14 不可用                | 0.5 卡住                       | 中             | 阶段 0.5 第一天先跑通 1 个最小 RNTL 用例                              | 退化方案：渲染 App + 调 props 回调（与现有 2 个集成测试同套路）              | 阶段 0.5 |

\---

## 十一、最终 APK 集成验证计划

阶段 5 完成后执行：

1. **构建前检查**：`git status` 干净、`package.json` 版本未变（0.3.1 / 17）、`.easignore` 有效
2. **构建**：沿用已验证流程（`eas-cli@27.3.0 build --profile preview --platform android --local`），输出独立文件名
3. **签名与元信息核对**：`apksigner verify --print-certs` + `apkanalyzer apk summary`，确认包名 `com.aihealth.mvp`、versionName `0.3.1`、versionCode `17` 与阶段 0 记录一致，且签名证书与既有安装的证书兼容（否则无法覆盖升级）
4. **真机覆盖安装**：先备份，不卸载、不清数据
5. **12 个场景人工回归**（与阶段 0 记录逐条对照，填入基线文档的「重构后」栏）：

| #   | 场景           | 通过标准              |
| --- | ------------ | ----------------- |
| L1  | 冷启动（有 Key）   | 骨架先出、数据后填，无闪白     |
| L2  | 全新安装         | 进欢迎页              |
| L3  | 拍照 → 识别 → 详情 | 文案与 stage 顺序与基线一致 |
| L4  | 无 Key 拍照     | 照片本地保存；queued job 可存在，但无费用授权、无 DeepSeek 请求；设置 Key 不自动恢复，须明确选择任务并确认费用 |
| L5  | 相册补记历史日      | 日期/餐次正确，clamp 生效  |
| L6  | 重新拍摄         | 原日期餐次沿用，旧记录软删     |
| L7  | 识别中切后台       | 心跳频率切换、恢复正确       |
| L8  | 跨 04:00      | 统计日切换             |
| L9  | 批量删除         | 部分失败保持选中          |
| L10 | 无网络启动        | 队列不发送、额度不变        |
| L11 | 清数据          | 重挂载回欢迎页           |
| L12 | 返回键          | 面板 → 退页 → 退出      |

6. **失败处置**：任一场景与基线不一致 → 停止发版，定位到具体批次并回滚该 commit，不带着差异继续

\---

## 十二、明确不做

1. 不改 UI（视觉、文案、布局、动画）
2. 不改营养算法（`mifflin-pal-amdr-v2`、BMI、目标计算）
3. 不改数据库结构（迁移仍是 v1-v8，不新增迁移）
4. 不改 API 请求协议（DeepSeek 请求体、`PROMPT_VERSION`）
5. 不改费用授权策略（逐任务授权、Key 实例绑定、额度规则、`delivery_uncertain` 处理）
6. 不清理 `photoConsent` 死路径（全仓库仅 `setPhotoConsent(null)`，`onAuthorizeAppend` 不可达）—— 记录在案，重构后单独评估
7. 不做列表虚拟化（记录页单日数据 3-8 条；改 `FlatList` 需动共享 `PageScaffold`，复杂度上升性能不变）
8. 不给 `AppDeps` 加 Context
9. 不新增第三方依赖
10. 不改 `useRecordsData` / `RecordsDataController` / `localSnapshot` / `localRecovery` / `queueTriggers` / `navigation/stack`
11. 不 pop 或删除现有 stash

\---

## 十三、已确认的决定

| 项      | 决定                           | 对方案的影响                                             |
| ------ | ---------------------------- | -------------------------------------------------- |
| 基线 APK | APK 已存在，只是不在仓库目录内，\*\*忽略\*\* | 阶段 0 不重建 APK，只记录发布身份（§3.3）；阶段 5 按包名 / 版本 / 证书一致性核对 |
| 真机验证   | 分工：自动化能覆盖的由我完成，拍照与切后台由你执行    | §3.4 已逐条标注执行方；我产出 L1-L8 的检查清单与记录模板                 |
| 分支     | 直接提交 \`master\`              | §9 首段已更新；单批失败用 \`git revert \<sha>\`，不回退已通过批次      |

### 实施中需先行试探的一个技术前提

阶段 0.5 的 3 个 RNTL 测试依赖 `@testing-library/react-native@14.1.0` 的 hook 能力。已初步核实包内 `dist/index.d.ts` 未直接暴露 `renderHook` 字样，因此**阶段 0.5 第一天先用一个最小用例试探**：

- 可用 → 按 hook 级测试写
- 不可用 → 退化为「渲染真实 App + 从 mock 组件读 props / 调 props 回调」，与现有 `meal-consent-scope`、`records-batch-delete-app` 完全同一套路，不新增依赖

这不改变方案结构，只影响测试写法。无论走哪条路，§4.3 的 5 个覆盖目标不变。

---

## 附录 A：评审补充约束（v2.1 执行说明，优先于冲突正文）

1. **阶段 0.5 路由测试**：`AppRouter.tsx` 仅在阶段 5 创建。阶段 0.5 的 `router-dispatch.test.tsx` 应测试现有 `App` 的真实路由行为，阶段 5 提取路由表后再迁移测试入口；不得让阶段 0.5 依赖不存在的模块。
2. **真机安全**：全新安装、清除数据只在隔离测试设备/模拟器进行，不得卸载或清除用户主设备数据；跨 04:00 优先使用受控时钟；真实 DeepSeek 请求必须单独获得用户许可，默认 Mock；无法完成的人工测试标记 `MANUAL_PENDING`，不能伪造 PASS。
3. **APK 核验**：阶段 0 优先验证现存 APK 的实际包名、版本、SHA-256、签名证书指纹。找不到文件则记录 `NOT_VERIFIED`，不能用构建配置代替二进制核验。相同版本号的重构 APK 必须用不同文件名和 SHA-256 区分；版本号/版本码变更需用户批准。
4. **Git 可回退性**：当前选择 `master` 的约束保持，但应优先建议独立分支；若必须在 `master`，先建立并验证基线 tag，每批独立提交并记录测试结果。不要假设任意早期 commit 可在后续若干提交之后无冲突单独 `git revert`。
5. **阶段 0 完成定义**：仅有只读扫描与全绿测试并不等于阶段 0 结束。应将 HEAD、完整测试与 skip 数、锚点缺陷、APK 核验结果、12 个手动/自动场景真实状态记入仓库内基线文档；创建并验证基线 tag（例如 `refactor-baseline-0.3.1`）。缺失的手动证据标 `MANUAL_PENDING`，缺失的 APK 证据标 `NOT_VERIFIED`。如需修改文件或提交，先检查当前工作区，不能覆盖既存未跟踪文件/工作成果。
6. **阶段门禁**：每批只执行经用户明确指定的阶段；测试失败、回归原因未明、安全属性无法证明时停止。真实 API 不得用于自动化回归，最终 APK 构建和真机安装单独获得用户同意。
