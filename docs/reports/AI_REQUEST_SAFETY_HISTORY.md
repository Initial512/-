# AI 请求安全与缺陷历史

合并日期：2026-11-10。收录 AI 请求预算、重试、授权和 BUGFIX-039 的阶段报告；后续结论不覆盖历史原始记录。

本册保留原报告正文、结论和证据范围；只调整标题层级，并把报告间的 Markdown 链接改为本册锚点。历史测试结果只代表各自报告日期和基线，当前产品版本及发布状态以 [产品基线](PRODUCT_BASELINE.md) 与 [APK 索引](ANDROID_APK_INDEX.md) 为准。

## 收录报告

- [轻食记 0.3.9 AI 请求重试机制专项审计](#report-app039retrysafetyaudit) — `APP_039_RETRY_SAFETY_AUDIT.md`
- [AI-SAFETY-039：轻食记 0.3.10 内测单次请求保护实施报告](#report-aisinglerequesttestmode) — `AI_SINGLE_REQUEST_TEST_MODE.md`
- [AI-SAFETY-040：补记未授权 AI 请求修复与单次请求收口](#report-aisafety040consentgate) — `AI_SAFETY_040_CONSENT_GATE.md`
- [AI-SAFETY-040 FINAL：费用门控核查、Git 收口与 0.3.11 构建验收](#report-aisafety040finalandroidacceptance) — `AI_SAFETY_040_FINAL_ANDROID_ACCEPTANCE.md`
- [BUGFIX-039 首页「＋」识别后餐食不可见](#report-bugfix039mealnotsaved) — `BUGFIX_039_MEAL_NOT_SAVED.md`
- [BUGFIX-039 Android 0.3.10 构建与真机验收报告](#report-bugfix039androidacceptance) — `BUGFIX_039_ANDROID_ACCEPTANCE.md`

---

<a id="report-app039retrysafetyaudit"></a>
## 轻食记 0.3.9 AI 请求重试机制专项审计

<a id="report-app039retrysafetyaudit-轻食记-0-3-9-ai-请求重试机制专项审计"></a>

- 日期：2026-11-09
- 项目：`/Users/initial512/Desktop/AI健康APP`
- 审计对象：设备已安装的 **0.3.9 / versionCode 25**（本轮任务目标）；审计期间仓库已推进到 **0.3.10 / versionCode 26**，尚无 0.3.10 APK，详见第 1 节
- 结论：**UNSAFE** —— 现有 0.3.9 在真实网络/服务端错误下会自动重试，无法保证每个测试任务只发送一次请求；首轮 4 次总预算可能被突破到最多 12 次。送达不确定与解析失败路径本身是安全的，但不足以满足「每场景 1 次」的硬约束。
- 本轮零费用：未调用真实 DeepSeek API、未读取/导出 API Key、未改动正式用户数据、未安装/卸载 App、未修改业务源码、未构建 APK、未提交 Git。

---

<a id="report-app039retrysafetyaudit-1-实际版本与构建基线"></a>
### 1. 实际版本与构建基线

| 项目 | 读取结果 |
| --- | --- |
| 设备 | Xiaomi `23013RK75C`，Android 15，`arm64-v8a` |
| 已安装包名 | `com.aihealth.mvp` |
| 已安装版本 | **0.3.9 / versionCode 25** |
| firstInstallTime | 2026-11-08 17:16:27（未卸载） |
| lastUpdateTime | 2026-11-09 11:33:12 |
| 版本配置（当前仓库） | `package.json` / `package-lock.json` 已为 **0.3.10 / androidVersionCode 26**；已安装 APK 仍是 0.3.9 / 25 |
| Git 分支 / HEAD | `master` / `668589a`（`chore(release): bump version to 0.3.10 (versionCode 26)`，12:03:28）；其下为 `2e55b34 fix(meals): record new meals at pick time and reveal saved date`、`ab112ce`（0.3.9/vc25） |
| 工作区 | 已跟踪文件干净；仅有既有未跟踪报告/资源/`md1.md` |
| 设备 APK | 项目 `artifacts/` 内没有 0.3.9 或 0.3.10 APK；从设备 `base.apk` 拉取到 `/tmp/lightmeal-039-installed.apk` 读取 |
| APK 大小 / SHA-256 | **35,433,200 字节** / `483ff16c0017f083ababb6f026906294a66e74a528a7a56e0ead8c3d1c47633e` |
| 签名证书 SHA-256 | `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`（与历史发行签名一致） |
| ABI / SDK | 仅 `arm64-v8a`；minSdk 24、targetSdk 36、compileSdk 37 |
| APK 内版本与文案核验 | Hermes bundle 含 `0.3.9`、`最多自动重试 2 次`、`上次请求可能已送达，继续识别可能重复收费，请重新确认` 等 0.3.9 识别状态文案 |

**版本不一致（必须明确报告）**：设备实际安装的是 **0.3.9 / vc25**，当前 HEAD 已是 **0.3.10 / vc26**，仓库没有 0.3.10 APK，设备也没有升级到 0.3.10。本文的运行行为结论只对应设备上的 0.3.9；0.3.10 只能用源码推断。

**同一代码基线判定**：设备安装的 0.3.9 / vc25 与 `ab112ce`（11:30）的版本配置一致，安装时间 11:33 晚于该提交；`ab112ce` 之后只有 `2e55b34`（日期/导航修复）与 `668589a`（版本号 0.3.10/26），对 `jobRunner.ts`、`mealRepository.ts`、`jobPolicy.ts`、`useAppLifecycle.ts`、`queueTriggers.ts`、`submitPhoto.ts`、`appendMealPhoto.ts`、`keySetup.ts` 的 diff **为空**。结合 APK bundle 内 `0.3.9` 与重试状态文案，判定已安装 APK 的重试逻辑与本文审计源码一致；0.3.10 源码的重试逻辑同样未变。

**0.3.9 相对旧版的变化**：`362223c`（0.3.7/vc23）→ `ab112ce`（0.3.9/vc25）的完整 diff 只有 `package.json` / `package-lock.json` 的版本号；0.3.8 同样仅版本号，期间的 UI polish 提交已被 revert。**AI 队列、重试和费用授权机制自 0.3.7 起没有变化。**

---

<a id="report-app039retrysafetyaudit-2-调用链与关键代码"></a>
### 2. 调用链与关键代码

<a id="report-app039retrysafetyaudit-2-1-从费用确认到请求"></a>
#### 2.1 从费用确认到请求

1. 费用确认：识别按钮打开 `ConfirmDialog`，文案明确「首次请求可能收费，最多自动重试 2 次，每次重试也可能收费」。[MealResultScreen.tsx](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/features/meals/MealResultScreen.tsx#L509-L511)
2. 首次拍照授权：`submitPhoto` 在创建餐食/照片/任务的同一事务写入授权，**硬编码留 3 次额度**。[submitPhoto.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/application/submitPhoto.ts#L64-L85)
3. 手动授权/重试：`authorizeJobs` 接受 1–3 次，但所有 UI 入口调用默认值 3；授权会**重置 `attempts=0` 与 `remaining_requests=3`**。[mealRepository.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/infrastructure/persistence/mealRepository.ts#L188-L218)、[mealAppend.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/application/mealAppend.ts#L37-L53)
4. 追加照片：`appendMealPhoto` 以 `clientOpId` 幂等创建任务，授权仍由 `authorizeJobs` 写入 3 次。[appendMealPhoto.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/application/appendMealPhoto.ts#L19-L56)
5. 调度：`runQueue` → `runPendingJobs`；同进程并发调用复用同一个 `activeRun`。[useJobQueue.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/app/useJobQueue.ts#L23-L66)、[jobRunner.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/application/jobRunner.ts#L65-L90)
6. 领取：`claimNextJob` 在一个事务内要求任务为 `queued/retry_wait`、授权 `state='granted'`、`remaining_requests>0`、Key 未暂停、`next_attempt_at<=now`；`attempts+1` 且 `changes=1` 才领取。[mealRepository.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/infrastructure/persistence/mealRepository.ts#L128-L185)
7. 发送前扣额：`reserveRequest` 在同一事务把 `remaining_requests-1` 并写入 `job_request_attempts(outcome='reserved')`，然后 `startReservedMealRequest` 才真正调用 fetch。[mealRepository.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/infrastructure/persistence/mealRepository.ts#L260-L317)
8. 响应处理与状态：成功→校验（截断/`portion`/营养）→`completeJob`；HTTP/网络错误→`failJob`/`markDeliveryUncertain`；本地 transport 阻断→`markRequestNotSent`。[jobRunner.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/application/jobRunner.ts#L212-L347)

<a id="report-app039retrysafetyaudit-2-2-自动触发点"></a>
#### 2.2 自动触发点

| 触发 | 代码 | 说明 |
| --- | --- | --- |
| 冷启动 | `createQueueTriggers.start()` → `app_start` | 启动即运行队列 |
| 后台→前台 | `appState('background'→'active')` → `app_resume` | 每次真实前后台切换都触发 |
| 网络恢复 | `network(false→true)` → `network_restored` | 断网转在线触发 |
| 30 秒心跳 | `useAppLifecycle` 定时器 → `hasRunnableJobs()` → `due_check` | App 在前台时每 30 秒检查并在到期时运行队列 |
| 手动 | 费用确认/重试按钮 → `runQueue(...,'manual')` | 用户手势 |

引用：[queueTriggers.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/app/queueTriggers.ts#L2-L17)、[useAppLifecycle.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/app/useAppLifecycle.ts#L29-L78)

---

<a id="report-app039retrysafetyaudit-3-重试状态转换表"></a>
### 3. 重试状态转换表

| 事件 | 请求是否发出 | 任务状态 | 授权状态 | 是否自动再发 |
| --- | --- | --- | --- | --- |
| 领取后本地 transport 阻断（无 fetch） | **确定未发出** | `failed_final`，`attempts-1` | `granted`，额度退回 | 否 |
| 请求前发现离线 / Key 暂停 / 额度 0 | 未尝试 | `queued` | 不变 | 在线或修复后自动发**首次**请求 |
| HTTP 429 / 5xx | 已发出并收到错误响应 | `retry_wait`，`attempts+1` | `granted`，`remaining-1` | **是**：30s 后第 2 次、120s 后第 3 次 |
| HTTP 400 / 422 | 已发出 | `failed_final` | 剩余额度保留 | 否 |
| HTTP 401 / 402 | 已发出 | `queued` + Key 暂停 | 剩余额度保留 | 修复 Key 后自动继续（可能发下一次） |
| 网络异常（fetch reject） | **可能已送达** | `queued` | `delivery_uncertain` | 否，必须人工重新授权 |
| 超时（AbortController） | **可能已送达** | `queued` | `delivery_uncertain` | 否，必须人工重新授权 |
| 进程被杀/崩溃（已 reserve） | **可能已送达** | 回收为 `queued` | `delivery_uncertain` | 否 |
| 进程被杀（尚未 reserve） | 确定未发出 | 回收为 `queued` | 不变 | 启动后自动发**首次**请求 |
| 响应截断 `finish_reason=length` | 已发出 | `failed_final` | 剩余额度保留 | 否 |
| 解析失败 / 缺 `portion` / 缺营养 | 已发出 | `failed_final` | 剩余额度保留 | 否 |
| 结果保存失败 | 已发出 | `failed_final` | 剩余额度保留 | 否（避免二次付费） |
| 成功 | 已发出 | `completed` | — | 否 |

策略依据：[jobPolicy.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/domain/jobs/jobPolicy.ts#L32-L37)（`MAX_ATTEMPTS=3`、30s/120s 退避）、[jobPolicy.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/domain/jobs/jobPolicy.ts#L48-L109)（错误分类与状态决策）、[jobRunner.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/application/jobRunner.ts#L249-L281)。

---

<a id="report-app039retrysafetyaudit-4-mock-测试结果"></a>
### 4. Mock 测试结果

临时外部脚本：`/tmp/apk039-audit/retry-safety.test.ts`（不在仓库、未提交、未改生产源码），使用真实临时 SQLite、假时钟、Mock Fetch，全部零费用。

```
node --test /tmp/apk039-audit/retry-safety.test.ts
tests 13 / pass 13 / fail 0
```

| # | 场景 | 结果 | 关键断言 |
| --- | --- | --- | --- |
| 1a | 首次 HTTP 500 | PASS | `retry_wait`、attempts=1、remaining=2；30s 后自动第 2 次请求 |
| 1b | 首次网络异常 | PASS | 不进入 `retry_wait`，授权变 `delivery_uncertain`，不自动重发 |
| 2 | 首次超时 | PASS | `delivery_uncertain`，`network_error` 停止队列，不自动重发 |
| 3 | `retry_wait` 中 force-stop 后重启 | PASS | 30s 后重启，`app_start` **自动发出第 2 次请求** |
| 4 | 断网后恢复网络 | PASS | 到期重试在 `network_restored` 自动发出 |
| 5 | 后台→前台 | PASS | 到期重试在 `app_resume` 自动发出 |
| 6 | `delivery_uncertain` 绕过人工确认 | PASS | 启动/前后台/网络/心跳四种触发均 0 次发送；手动授权后才发送 |
| 7 | 重复点击费用确认 + 并发队列 | PASS | 2 次授权 + 3 路并发 `runPendingJobs` 仅 1 次请求 |
| 8 | 追加照片任务 | PASS | 与普通识别同一策略：HTTP 500 → `retry_wait` → 30s 后自动第 2 次 |
| 9 | 解析失败 / 缺 portion / 截断 | PASS | 均为 `failed_final`，后续 0 次请求 |
| 10 | 4 个任务同时 queued | PASS | 3 轮共 **12 次**请求，突破 4 次首轮预算 |
| 11 | 本地 transport 阻断 | PASS | 0 次请求、`not_sent`、attempts=0、额度退回、任务 `failed_final` 不再重试 |
| 12 | reserve 后进程崩溃 | PASS | 回收为 `queued` + `delivery_uncertain`，0 次自动重发 |

现有项目测试回归：

- `queue-cost-consent` / `queue-credit-refund` / `queue-heartbeat` / `domain` / `append-photo`：**70 项通过**。
- `app-lifecycle-refresh.test.tsx`：**11 项通过**。

---

<a id="report-app039retrysafetyaudit-5-重启-网络恢复-后台恢复的行为"></a>
### 5. 重启、网络恢复、后台恢复的行为

- **重启不是保护**：`retry_wait` 的到期时间持久化在 SQLite；进程重启后 `app_start` 直接运行队列，mock 证据 #3 发出第 2 次请求。`force-stop` 只能把第 2 次延后到重启或下次前台心跳。
- **网络恢复**：`network(false→true)` 触发 `network_restored`，到期重试自动发出（证据 #4）。
- **后台恢复**：`background→active` 触发 `app_resume`，到期重试自动发出（证据 #5）。
- **30 秒心跳**：App 在前台时即便用户不操作，`hasRunnableJobs()` 判定到期后也会自动调用队列（[useAppLifecycle.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/app/useAppLifecycle.ts#L65-L78)）。因此「点一次就停」在 HTTP 429/5xx 场景下不成立。
- **唯一可靠的自动阻断**：`delivery_uncertain`、Key 暂停、离线、额度为 0。其中只有 `delivery_uncertain` 覆盖了「可能已送达」的情况。

---

<a id="report-app039retrysafetyaudit-6-重复请求与重复收费风险"></a>
### 6. 重复请求与重复收费风险

1. **同一确认的重复点击不会双发**：`submitPhoto` 的进程内 Promise 复用与 `UNIQUE(client_op_id)`、`authorizeJobs` 的 upsert、`claimNextJob` 的 `changes=1`、`runPendingJobs` 的 `activeRun` 单例共同保证同一任务只被领取一次；UI `busy/actionLock` 也阻止重复提交。测试 #7 通过。
2. **自动重试会多收**：HTTP 429/5xx 会按 30s/120s 最多再发 2 次，且每个任务授权本就允许 3 次；4 个任务最坏 12 次（测试 #10）。
3. **送达不确定不会自动重复收费**：网络异常、超时、reserve 后崩溃都会把授权改成 `delivery_uncertain`，任何自动触发都不再发送；只有用户在明确警告后手动重新授权才会再发，此时确实存在「第一次已送达但响应丢失」导致重复收费的可能，但属于显式人工决策，不是自动绕过。UI 文案已提示「继续识别可能重复收费」。[MealResultScreen.tsx](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/features/meals/MealResultScreen.tsx#L382-L388)
4. **确定未发送会退额**：本地 transport 阻断记录 `not_sent`、回退次数与额度，任务不进入自动重试（测试 #11）。
5. **解析/截断/保存失败不再付费**：均已 `failed_final`，不会用同一任务重复请求（测试 #9）。

---

<a id="report-app039retrysafetyaudit-7-五个问题的明确回答"></a>
### 7. 五个问题的明确回答

| 问题 | 回答 |
| --- | --- |
| **A. 当前 0.3.9 能否不修改代码保证每个测试任务只发送一次？** | **不能。** 首次确认即授予 3 次额度；HTTP 429/5xx 自动重试，且启动、前台恢复、网络恢复、30 秒心跳都会自动运行到期重试。 |
| **B. 自动重试是否可能使首轮总数超过 4 次？** | **会。** 4 个任务在 3 轮重试下最多 12 次（mock 实测）。任务数越多越糟；代码没有全局 4 次上限。 |
| **C. 是否存在送达不确定后重复收费的风险？** | **存在但受控。** 不确定状态不会自动重发；只有用户手动重新授权后才会再发，且可能对已送达的第一次重复收费。 |
| **D. 能否通过现有配置或任务授权机制可靠设置单任务最多 1 次？** | **不能。** `authorizeJobs` 代码层支持 1–3，但 UI/用例全部用默认 3，`submitPhoto` 直接写 3，没有用户可见配置或内测开关。 |
| **E. 是否需要增加仅用于内测的单次请求保护开关？** | **需要。** 见第 8 节最小方案。 |

---

<a id="report-app039retrysafetyaudit-8-最小可行修复方案-本轮未实施"></a>
### 8. 最小可行修复方案（本轮未实施）

**目标**：仅在内测构建中把「一次费用确认」严格限制为 1 次实际请求；生产默认行为不变；不迁移数据库。

1. `src/infrastructure/deepseek/config.ts` 增加构建期开关：
   `export const SINGLE_REQUEST_TEST_MODE = process.env.EXPO_PUBLIC_SINGLE_REQUEST_TEST === '1';`
2. 在**发送扣额唯一入口** `reserveRequest` 增加分支：模式开启时首次预留后直接把 `remaining_requests` 置 0，而不是减 1。
   - 这一处覆盖所有任务创建路径（首次拍照、补记、追加照片、局部纠正）以及历史遗留的 3 次授权，不需要改 UI 调用点。
   - 置 0 后 `claimNextJob` 的 `remaining_requests>0` 条件自然阻止第 2…3 次；`hasRunnableJobs` 也不会再唤醒队列（[mealRepository.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/infrastructure/persistence/mealRepository.ts#L260-L274)、[mealRepository.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/infrastructure/persistence/mealRepository.ts#L719-L733)）。
3. 可选：模式开启时把授权写入额度和重新授权额度统一钳制为 1（`createMealWithPhotoAndJob` 与 `grantJobConsent` 的单一写入点），让 DB 语义与 UI 一致；并可在 `decideAfterFailure` 中直接落 `failed_final`，避免任务长期停在 `retry_wait`。这两项是体验优化，不是安全性必需。
4. 可选：模式开启时把确认弹窗的「最多自动重试 2 次」改为「本次仅允许 1 次请求」。

**影响范围**：`config.ts` 1 个常量、`mealRepository.ts` 1–2 处分支（可选再加 `jobPolicy.ts`/`jobRunner.ts`）；无数据库迁移；生产构建未设置该 env 时行为完全不变。

**测试方法**：用本次 13 项临时脚本（或并入 `__tests__/queue-cost-consent.test.ts`）在开关开启下重跑，预期：
- HTTP 500 后任务不再自动发第 2 次（`remaining=0`，后续触发器 0 次请求）；
- 4 个任务总请求恰为 4；
- force-stop/重启、网络恢复、前后台恢复均为 0 次追加；
- 追加照片与普通识别一致；
- 不确定状态仍需人工重新授权，且重新授权后最多 1 次。

---

<a id="report-app039retrysafetyaudit-9-结论"></a>
### 9. 结论

**UNSAFE**：0.3.9 的费用授权与「送达不确定」处理是安全的，但 HTTP 429/5xx 的自动重试加上启动/前台/网络/心跳触发，可能让单任务实际发送 3 次、4 个任务最多 12 次，突破首轮 4 次预算。当前仓库的 0.3.10 重试相关代码与 0.3.9 无差异，因此结论同样适用。**首轮真实 AI 验收在修改代码或增加内测单次请求开关之前不应执行。**

---

<a id="report-aisinglerequesttestmode"></a>
## AI-SAFETY-039：轻食记 0.3.10 内测单次请求保护实施报告

<a id="report-aisinglerequesttestmode-ai-safety-039-轻食记-0-3-10-内测单次请求保护实施报告"></a>

- 日期：2026-11-09
- 项目：`/Users/initial512/Desktop/AI健康APP`
- 代码版本：`health-ai-app/package.json` **0.3.10 / androidVersionCode 26**（Git HEAD `668589a`）
- 设备现状：仍安装 **0.3.9 / versionCode 25**；本轮**未构建、未安装 APK**
- 结论：**单次请求保护已实现并通过 Mock 验证**；生产模式默认关闭且行为不变；0.3.10 可进入下一轮 APK 构建，但测试包的隔离方式需评审选择
- 合规：未调用真实 DeepSeek、未读取/记录 API Key、未改动正式数据、未卸载 App、未构建 APK、未提交 Git、未推送远程

---

<a id="report-aisinglerequesttestmode-1-修改文件与关键实现"></a>
### 1. 修改文件与关键实现

| 文件 | 修改 |
| --- | --- |
| `src/config/featureFlags.ts` | 新增 `parseSingleRequestFlag`、构建期常量 `SINGLE_REQUEST_TEST_MODE`、`isSingleRequestTestMode()`。直接写 `process.env.EXPO_PUBLIC_SINGLE_REQUEST_TEST` 以便 Expo 内联；严格等于字符串 `"true"` 才开启，未设置/`"false"`/`"1"`/`"TRUE"` 均为关闭 |
| `src/infrastructure/persistence/mealRepository.ts` | `reserveRequest` 增加单次模式分支：**首次预留成功后把 `remaining_requests` 直接置 0**，而不是减 1。这是所有实际请求的唯一扣额入口，覆盖首次识别、补记、追加照片、重新识别、局部纠正、手动再次授权及历史 3 次授权 |
| `src/domain/jobs/jobPolicy.ts` | `decideAfterFailure` 增加可选 `maxAttempts` 参数（默认仍为 `MAX_ATTEMPTS=3`），便于单次模式把可重试错误直接落到 `failed_final` |
| `src/application/jobRunner.ts` | 读取构建期模式；向 `reserveRequest` 传入单次标记；HTTP 429/5xx 的失败决策使用 `maxAttempts=1`。新增仅测试使用的 `RunOptions.singleRequest` 覆盖，不接入任何 UI/生产调度入口 |
| `src/features/meals/consentCopy.ts`（新增） | 单一文案来源：`retryDialogNotice`、`captureConsentNote`、`appendConsentText`、`privacySendLine`；单次模式与生产模式输出互斥 |
| `src/features/meals/MealResultScreen.tsx` | 「重新识别」与「局部纠正」确认弹窗改用模式文案 |
| `src/features/meals/AppendRecognitionScreen.tsx` | 追加照片确认弹窗改用模式文案 |
| `src/features/meals/MealCameraScreen.tsx` | 首次拍照/相册确认说明改用模式文案 |
| `src/features/me/StaticScreens.tsx` | 隐私说明「发送与费用」段落改用模式文案 |
| `eas.json` | `development` / `preview` / `native-test` 明确 `EXPO_PUBLIC_SINGLE_REQUEST_TEST=false`；新增 `single-request` profile 明确 `true` |
| `__tests__/single-request-mode.test.ts`（新增） | 12 个 Node 测试覆盖 15 项要求 |
| `__tests__/camera-policy.test.ts`、`__tests__/ai-key-presentation.test.ts` | 适配文案改为函数引用/双来源校验 |

<a id="report-aisinglerequesttestmode-单次限制的数据库保证"></a>
#### 单次限制的数据库保证

`reserveRequest` 的核心 SQL（[mealRepository.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/infrastructure/persistence/mealRepository.ts#L259-L274)）：

```sql
UPDATE job_cost_consents SET remaining_requests =
  CASE WHEN ?=1 THEN 0 ELSE remaining_requests-1 END
WHERE job_id=? AND state='granted' AND key_instance_id=? AND remaining_requests>0 AND ?=1
  AND NOT EXISTS (SELECT 1 FROM app_settings WHERE key='deepseek_key_paused_reason')
  AND EXISTS (SELECT 1 FROM ai_jobs j JOIN meals m ON m.id=j.meal_id
              WHERE j.id=job_cost_consents.job_id AND j.state='processing' AND m.deleted_at IS NULL)
```

- **唯一性**：所有识别任务都必须经过 `processJob → reserveRequest → startReservedMealRequest → fetch`；没有第二条发送路径。
- **原子性**：扣额与写入 `job_request_attempts(outcome='reserved')` 在同一 SQLite 事务；`claimNextJob` 要求 `remaining_requests>0`，置 0 后任何启动、前后台、网络、心跳或手动触发都无法领取。
- **历史授权**：旧任务即使 `allowed_requests=3 / remaining_requests=3`，首次预留也被置 0，不依赖授权创建时的时间点。
- **审计记录**：`job_request_attempts` 仍准确记录 `reserved`、`succeeded`、`failed`、`not_sent`、`delivery_uncertain`，不合并、不删除。
- **退额例外**：仅当本地或运行条件证明**未发送**时才 `releaseReservedRequest`（记录 `not_sent`），额度回到 1；该路径不会产生实际请求。

---

<a id="report-aisinglerequesttestmode-2-开关开启与关闭的行为差异"></a>
### 2. 开关开启与关闭的行为差异

| 场景 | 生产模式（默认） | 单次请求内测模式 |
| --- | --- | --- |
| 授权预算 | 每次授权 3 次 | 每次授权首次预留后即 0 |
| HTTP 429 / 5xx | `retry_wait`，30s/120s 自动再发，最多 3 次 | 首次失败直接 `failed_final`，不自动重发 |
| 网络异常 / 超时 | `delivery_uncertain`，不自动重发 | 同生产：`delivery_uncertain`，不自动重发 |
| 启动、前后台、网络恢复、30s 心跳 | 到期任务自动运行 | 无剩余额度，不会领取 |
| 解析失败 / 截断 / 保存失败 | `failed_final`，不重试 | 同生产 |
| 手动再次确认 | 重置为 3 次预算 | 重置后仍最多 1 次实际请求 |
| 历史 3 次授权任务 | 最多 3 次 | 最多 1 次 |
| 确认弹窗文案 | 「最多自动重试 2 次…」 | 「本次确认仅发送 1 次请求，失败不会自动重试。」 |
| 运行时可切换 | — | 否；编译期常量，无设置/界面开关 |

生产模式代码路径保持原样：`maxAttempts` 默认 3、`reserveRequest` 默认减 1，只有 `EXPO_PUBLIC_SINGLE_REQUEST_TEST=true` 构建才走新分支。

---

<a id="report-aisinglerequesttestmode-3-mock-测试结果"></a>
### 3. Mock 测试结果

测试使用真实临时 SQLite、假时钟、Mock Fetch；无真实网络。`npm test` 中本文件 12 个测试全部通过。

| # | 要求 | 测试 | 结果 |
| --- | --- | --- | --- |
| 1 | HTTP 500 后不再发第 2 次 | 「1/2 HTTP 500 与 429…」 | PASS：1 次、`failed_final`、attempts=1、remaining=0 |
| 2 | HTTP 429 不自动重试 | 同上（429 分支） | PASS |
| 3 | `retry_wait` / 终止状态重启不追加 | 「3 终止状态与历史 retry_wait 授权重启…」 | PASS：重启 `app_start` 0 次；历史 3 次授权任务只发 1 次后 `failed_final` |
| 4 | 断网重连不额外发送 | 「4/5/6 断网重连、前后台恢复、30 秒心跳…」 | PASS |
| 5 | 前后台恢复不额外发送 | 同上 | PASS |
| 6 | 30 秒心跳不额外发送 | 同上（`due_check`） | PASS |
| 7 | `delivery_uncertain` 未授权保持 0 次 | 「7 delivery_uncertain…」 | PASS：任意触发 0 次；人工授权后新增 1 次 |
| 8 | 同一授权重复点击不双发 | 「8 同一授权重复点击与并发队列…」 | PASS：2 次授权 + 3 路并发只发 1 次 |
| 9 | 追加照片同限制 | 「9 追加照片遵守同样的单次限制」 | PASS |
| 10 | 首次识别、补记、纠正同限制 | 「10 首次识别、补记与局部纠正…」 | PASS：三条路径各只发 1 次 |
| 11 | 四个任务各 500 总共只发 4 次 | 「11 四个独立任务全部 500…」 | PASS：4 次后全部 `failed_final`，后续触发 0 次 |
| 12 | 明确重新授权最多新增 1 次 | 「12 用户明确重新授权后…」 | PASS：新增恰好 1 次 |
| 13 | 生产模式重试策略不变 | 「13 生产模式保持原有 3 次重试策略」 | PASS：1→2→3 次，最终 `failed_final` attempts=3 |
| 14 | Key 暂停、`not_sent` 退额、事务失败不破坏授权 | 「14 Key 暂停、not_sent 退额与数据库事务失败…」 | PASS：暂停 0 次且授权保留；未发送记录 `not_sent`、额度退为 1；事务失败后 `remaining_requests=3`、无 attempt |
| 15 | 配置默认关闭、无测试残留 | 「15 开关默认关闭、严格解析…」 | PASS：`undefined/'false'/'1'/'TRUE'` 均 false；生产文案与单次文案互斥；`eas.json` 各 profile 值正确 |

补充验证：`npm run verify` 全量通过。

- Node：**585 项通过 / 0 失败**
- Jest UI：**32 suites / 309 项通过**
- typecheck / lint：通过（保留 1 条既有 warning）
- 密钥扫描：422 个文件，未发现疑似真实 Key
- 生产 Bundle 审计：通过，1,702,366 字节
- `git diff --check`：通过

---

<a id="report-aisinglerequesttestmode-4-历史授权任务覆盖"></a>
### 4. 历史授权任务覆盖

已用「历史 3 次授权」显式场景验证：任务处于 `retry_wait`、`allowed_requests=3`、`remaining_requests=3` 时，单次模式首次预留即把剩余额度置 0；再次收到 HTTP 500 后直接 `failed_final`，重启/恢复/心跳均不再请求。因此不依赖任务创建时间或旧 APK 的授权字段。

---

<a id="report-aisinglerequesttestmode-5-任务失败后的-ui-状态"></a>
### 5. 任务失败后的 UI 状态

- HTTP 429/5xx 单次失败：任务为 `failed_final`，**不会停留在 `retry_wait`**，界面进入失败态，提供「重新识别」入口。
- 用户点「重新识别」会重新打开费用确认；新授权后仍最多发送 1 次，失败再次进入 `failed_final`。
- 解析失败、`finish_reason=length`、保存失败沿用现有 `failed_final` 策略，不重试。
- 网络异常/超时仍为 `delivery_uncertain`，必须人工重新确认。
- 单次模式确认弹窗文案为「本次确认仅发送 1 次请求，失败不会自动重试。」；生产文案保持原「最多自动重试 2 次」。[consentCopy.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/features/meals/consentCopy.ts#L1-L40)

---

<a id="report-aisinglerequesttestmode-6-构建隔离"></a>
### 6. 构建隔离

**现状**：

- 项目已有 `native-test` 独立变体（包名 `com.aihealth.mvp.nativeconfigtest`、独立数据空间），但它**移除了 INTERNET 权限并强制 Mock 传输**（[transportGate.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/infrastructure/deepseek/transportGate.ts#L2-L17)），无法用于真实 AI 单次请求验收。
- 新增的 `single-request` EAS profile 使用 `APP_VARIANT=preview`，即正式包名 `com.aihealth.mvp` 与既有签名。安装会升级设备上的 0.3.9（同签名，数据保留），**没有独立数据空间**。
- 本轮**未更换正式包名、未更换签名**。

**最小隔离方案（需评审批准后再实施）**：

1. 推荐：在独立测试设备或 Android 工作资料（Work Profile）中安装该 `single-request` APK，物理隔离数据空间，不改包名/签名。
2. 若要同机隔离：新增测试包名（例如 `com.aihealth.mvp.aitest`）与专用 EAS profile；同时必须扩展 `transportGate` 的允许身份，使其仅在该测试包名下允许真实网络。该改动涉及网络门控白名单，属于安全敏感变更，未在未批准前实施。
3. 不建议用 `native-test` 变体做真实 AI 验收（网络被禁用，无法产生真实请求）。

**配置是否进入最终 Bundle**：本轮不构建 APK，无法直接解包 APK 验证；但 APK 的 JS 产物由同一 Metro 流程生成，已用 `expo export:embed` 零费用验证编译期内联：

- `EXPO_PUBLIC_SINGLE_REQUEST_TEST=true` → `var SINGLE_REQUEST_TEST_MODE = parseSingleRequestFlag("true")`
- 不设置该变量 → `var SINGLE_REQUEST_TEST_MODE = parseSingleRequestFlag(undefined)`

说明该值在编译期进入 JS Bundle，运行时无法通过用户界面切换；正式构建 profile 均显式写 `"false"`。

---

<a id="report-aisinglerequesttestmode-7-bugfix-039-回归"></a>
### 7. BUGFIX-039 回归

未修改餐食时间归属、首页/饮食页读取或 SQLite schema：

- 「相机和相册时间落库后按原统计日规则分组，旧记录时间及来源保持原样」通过
- 「普通新增不请求拍摄时间 EXIF、增量迁移含授权与描述字段」通过
- 首页/饮食页展示相关测试随 `npm run verify` 全部通过
- SQLite 迁移最高版本仍为 **10**（`MIGRATIONS` 最大值 10），本改动无迁移

---

<a id="report-aisinglerequesttestmode-8-当前-0-3-10-能否进入下一轮-apk-构建"></a>
### 8. 当前 0.3.10 能否进入下一轮 APK 构建

**可以进入构建**：代码、类型检查、全量测试、生产 Bundle 审计均通过；单次模式由 `single-request` profile 显式开启，生产 profile 显式关闭。

构建示例（本轮未执行）：

```
npx --yes eas-cli@27.3.0 build \
  --profile single-request --platform android --local \
  --non-interactive --freeze-credentials \
  --output artifacts/轻食记-0.3.10-vc26-singlerequest-arm64.apk
```

构建前需评审确认隔离方式：

- 若接受「同包名覆盖、同签名升级、数据保留」，可直接在现有设备构建安装；
- 若要求独立数据空间，建议使用独立测试设备/工作资料，或先批准测试包名与 `transportGate` 白名单变更（本轮未实施）。

---

<a id="report-aisinglerequesttestmode-9-结论"></a>
### 9. 结论

- 单次请求限制落在 SQLite 预留事务的唯一扣额点，不依赖单个 UI 按钮，覆盖所有任务来源与历史授权任务。
- 开启模式后，HTTP 429/5xx、重启、前后台恢复、网络恢复、30 秒心跳均不会产生第二次实际请求；解析失败/截断原本就不重试；`delivery_uncertain` 仍需人工确认。
- 生产模式（默认关闭）保持原有 3 次尝试与文案不变。
- 已具备进入下一轮 APK 构建的代码条件；等待人工评审隔离方式与构建批准。

---

<a id="report-aisafety040consentgate"></a>
## AI-SAFETY-040：补记未授权 AI 请求修复与单次请求收口

<a id="report-aisafety040consentgate-ai-safety-040-补记未授权-ai-请求修复与单次请求收口"></a>

- 日期：2026-11-09
- 项目：`/Users/initial512/Desktop/AI健康APP`
- 仓库版本：0.3.10 / androidVersionCode 26，HEAD `668589a`
- 设备版本：**0.3.10 / versionCode 26**（与 `artifacts/轻食记-0.3.10-vc26-bugfix039-arm64.apk` 同一文件）
- 设备 APK SHA-256：`f5445220cef6e7084b45d5b9f659538e2736cb48e85b19be19caf02ab26ce6f6`；证书 `f14d413f…83769e`
- 本轮零费用：未调用真实 DeepSeek、未读取/导出 Key、未修改正式数据、未构建 APK、未提交 Git、未推送远程
- 结论：**补记费用门控缺陷已修复；单次请求保护继续生效；无新增回归失败**

---

<a id="report-aisafety040consentgate-1-审计基线"></a>
### 1. 审计基线

| 项目 | 结果 |
| --- | --- |
| Git 分支 / HEAD | `master` / `668589a`（`chore(release): bump version to 0.3.10 (versionCode 26)`） |
| BUGFIX-039 | 已提交为 `2e55b34 fix(meals): record new meals at pick time and reveal saved date`，是 HEAD 的父提交 |
| 设备 APK 一致性 | 设备 `base.apk` 拉取后 SHA-256 与 `artifacts/轻食记-0.3.10-vc26-bugfix039-arm64.apk` 完全相同（`f5445220…ce6f6`），证明安装包包含 BUGFIX-039 |
| 工作区 | 未提交修改均保留：AI-SAFETY-039 的单次请求实现 + 本轮补记门控；未 reset / clean / stash |
| 历史文件 | 所有历史报告、截图资源、`md1.md` 原样保留 |

**并行任务合并状态**：本轮在 AI-SAFETY-039 的未提交工作区之上继续修改，未覆盖其文件或测试。合并后共同修改/新增：

- 039 继续有效：`featureFlags.ts`、`jobPolicy.ts`、`jobRunner.ts`、`mealRepository.ts`、`consentCopy.ts`、`eas.json`、三个文案 UI 文件、`single-request-mode.test.ts`
- 本轮新增/修改：`usePhotoCapture.ts`、`MealResultScreen.tsx`（结果页费用入口标签）、`backfill-consent-gate.test.ts`、`meal-completion-app.test.tsx`

---

<a id="report-aisafety040consentgate-2-未授权请求的根因"></a>
### 2. 未授权请求的根因

<a id="report-aisafety040consentgate-2-1-修复前的调用链"></a>
#### 2.1 修复前的调用链

```
饮食页「从相册补记」→ 选图 → 选日期/餐次 → 「确认补记」
  → confirmBackfill()            usePhotoCapture.ts
  → reviewPhoto(next)            立即进入预览并自动保存
  → photoReviewMode(hasKey, verified) === 'consent'
  → save(1, true, next)          recognize=true
  → submitPhoto({ recognizeWithConsent: true })
  → createMealWithPhotoAndJob 写入 job_cost_consents(granted, allowed_requests=3)
  → runQueue(deps, 'submitted')
  → runPendingJobs → claimNextJob → processJob
  → reserveRequest → startReservedMealRequest → fetch DeepSeek
```

关键点：[usePhotoCapture.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/app/usePhotoCapture.ts#L176-L193) 的 `reviewPhoto` 在已验证 Key 下直接调用 `save(1, mode === 'consent', next)`；[usePhotoCapture.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/app/usePhotoCapture.ts#L294-L305) 的 `confirmBackfill` 只负责日期/餐次，却调用了同一个 `reviewPhoto`。因此「确认记录日期」与「确认支付 AI 费用」两个意图被合并。

<a id="report-aisafety040consentgate-2-2-修复后的调用链"></a>
#### 2.2 修复后的调用链

```
「确认补记」→ confirmBackfill()
  → reviewPhoto(next, true)      localOnly = true
  → save(1, false, next, noKey)  recognize=false
  → submitPhoto 无 recognizeWithConsent
  → 创建 meals / meal_photos / ai_jobs(state=queued)，不写 job_cost_consents
  → 结果页显示「确认费用并识别」
  → 用户点击 → ConfirmDialog（含单次模式/生产模式费用说明）
  → MealRoute.onRetry → authorizeRetryJob → authorizeJobs
  → 写入 granted 授权、任务 queued、attempts=0
  → runQueue → claimNextJob → processJob → reserveRequest
  → 单次模式：剩余额度置 0；生产模式：减 1
  → startReservedMealRequest → fetch
```

- 无 Key / Key 未验证：仍只保存本地，进入 `saved_no_key` 提示，不发送。
- 保存失败：`save` 的捕获分支保留 pending 照片并回到预览态，显示「保存失败，照片没有留下，请重试。」，不会假装识别成功。
- 退出、重启、前后台、网络恢复：任务 `queued` 且无 `job_cost_consents`，`claimNextJob` 的 `granted + remaining_requests>0` 条件不满足，无法发送。

---

<a id="report-aisafety040consentgate-3-修改文件与关键代码"></a>
### 3. 修改文件与关键代码

| 文件 | 修改 |
| --- | --- |
| `src/app/usePhotoCapture.ts` | `reviewPhoto(next, localOnly = false)`：补记走 `localOnly` 分支，只 `save(1, false, next, !canRecognize)`；`confirmBackfill` 调用 `reviewPhoto(next, true)`。普通拍照/选图分支保持原行为 |
| `src/features/meals/MealResultScreen.tsx` | 结果页在 `awaitingConsent` 时，主按钮由「继续识别」改为「**确认费用并识别**」，复用既有费用确认弹窗；未授权时不会静默发送 |
| `__tests__/backfill-consent-gate.test.ts`（新增） | 10 个测试覆盖补记 0/1 次请求、取消、重启、触发、重复点击、单次/生产模式、Key 同意、v10 与历史餐食 |
| `__tests__/ui/meal-completion-app.test.tsx` | 补记 UI 用例更新为：确认日期后 0 次请求 → 点击「确认费用并识别」→ 确认弹窗 → 1 次请求 |

其余 AI-SAFETY-039 的单次请求实现（`reserveRequest` 置 0、`decideAfterFailure` 的 `maxAttempts=1`、文案与 profile）保持不变，见 ](AI_REQUEST_SAFETY_HISTORY.md#report-aisinglerequesttestmode)。

---

<a id="report-aisafety040consentgate-4-mock-请求次数验证"></a>
### 4. Mock 请求次数验证

真实临时 SQLite、假时钟、Mock Fetch；无真实网络。新增测试 10/10 通过。

| # | 场景 | 验证 | 请求数 |
| --- | --- | --- | --- |
| 1 | 补记只确认日期 | `backfill-consent-gate` 测试 1/3 | **0** |
| 2 | 补记明确确认费用 | 测试 2 | **1**（单次模式 remaining=0） |
| 3 | 取消费用确认 | 测试 1/3（无授权触发） | **0** |
| 4 | queued 后重启 | 测试 4 | **0** |
| 5 | 前后台/网络恢复/心跳 | 测试 5 | **0** |
| 6 | 重复点击费用确认 | 测试 6（2 次授权 + 3 路并发） | **1** |
| 7 | 单次模式 HTTP 500 | 测试 7 上半 | **1**，`failed_final` |
| 8 | 生产模式 HTTP 500 | 测试 7 下半 | **3**（1→2→3 次，最终失败） |
| 9 | 普通＋显式同意 | 测试 9 + `camera-policy` / `meal-consent-scope` | 未同意 0；同意 1 |
| 10 | 追加/重新识别 | `single-request-mode` 测试 9/12 + 既有 UI 测试 | 各 1；无自动追加 |
| 11 | Key 验证需独立同意 | 测试 11 + `ai-key-presentation` | 未同意 0；同意 1 |
| 12 | BUGFIX-039 时间/首页/饮食 | `photo-capture-time`、`meal-completion-app`、`album-backfill` | PASS |
| 13 | SQLite v10 / 历史餐食 | 测试 13 | 最高迁移版本 10；旧餐食字段不变 |

`npm run verify` 全量结果：

- Node：**595 项通过 / 0 失败**
- Jest UI：**32 suites / 309 项通过**
- typecheck / lint / 架构审计 / 密钥扫描 / 生产 Bundle 审计均通过
- `git diff --check`：通过

---

<a id="report-aisafety040consentgate-5-生产与单次模式差异-补记路径"></a>
### 5. 生产与单次模式差异（补记路径）

| 项目 | 生产模式（默认） | 单次请求内测模式 |
| --- | --- | --- |
| 补记确认日期 | 只保存本地，0 次请求 | 同 |
| 首次费用确认 | 授权 3 次；429/5xx 自动重试最多 3 次 | 授权后首次发送即把剩余置 0；429/5xx 直接失败 |
| 失败后再次确认 | 新授权 3 次 | 新授权仍只发 1 次 |
| 网络/超时 | `delivery_uncertain`，人工确认 | 同 |
| 确认文案 | 「最多自动重试 2 次…」 | 「本次确认仅发送 1 次请求，失败不会自动重试。」 |
| 运行时切换 | — | 不可；编译期常量 |

补记恢复后的任务与首次识别、追加、重新识别、局部纠正共用同一 `reserveRequest` 原子限制。

---

<a id="report-aisafety040consentgate-6-其他入口审计"></a>
### 6. 其他入口审计

| 入口 | 现状 | 结论 |
| --- | --- | --- |
| 底部「＋」新增 / 现场拍照 / 首页相册选图 | 用户拍摄或选图后按既有 `reviewPhoto` 分支保存并按已验证 Key 进入识别；本轮未改动 | 未发现「仅确认日期即发送」的同类缺陷；既有行为与回归测试保持 |
| 补记 | 仅保存日期/餐次，0 次请求 | **本轮修复** |
| 追加照片 | 只保存照片/任务，费用确认在新增照片页 | 已安全，测试通过 |
| 重新识别 / 局部纠正 | 独立 ConfirmDialog 后才授权 | 已安全，测试通过 |
| Key 设置/验证 | ConfirmDialog 明确「这次测试也可能产生费用」，取消不发；`confirmKeySetup` 要求 `agreed: true` | 已安全，测试通过 |

> 说明：普通「＋」拍照/选图仍沿用「拍下即保存并识别」的既有产品行为；如果产品要求额外一次确认弹窗，需要单独评审，本轮未改该交互。

---

<a id="report-aisafety040consentgate-7-bugfix-039-回归"></a>
### 7. BUGFIX-039 回归

- 设备 0.3.10 APK 与 `artifacts/轻食记-0.3.10-vc26-bugfix039-arm64.apk` 哈希完全一致，确认包含 BUGFIX-039。
- 「相机和相册时间落库后按原统计日规则分组，旧记录时间及来源保持原样」通过。
- 「diet backfill saves the explicitly selected historical day and meal slot」已按新门控更新：确认日期后先本地保存，确认费用后才识别，统计日/餐次断言保持。
- 首页、饮食页读取与展示测试随 `npm run verify` 全部通过。
- SQLite 最高迁移版本仍为 **10**，无迁移；旧餐食字段在补记后保持不变（测试 13）。

---

<a id="report-aisafety040consentgate-8-构建隔离评审"></a>
### 8. 构建隔离评审

- 现有 `single-request` EAS profile 仍使用正式包名 `com.aihealth.mvp` 与既有签名；安装会升级同包名并保留数据，**没有独立数据空间**。
- `native-test` 变体虽有独立包名与数据空间，但禁用 INTERNET 并强制 Mock，不能做真实 AI 验收。
- 建议优先使用**独立测试设备或 Android 工作资料（Work Profile）**安装 `single-request` 包。
- 若必须同机隔离：需新增测试包名（如 `com.aihealth.mvp.aitest`）并扩展 `transportGate` 白名单；属于安全敏感变更，本轮未实施，未改正式包名/签名。

---

<a id="report-aisafety040consentgate-9-下一版-apk-构建建议"></a>
### 9. 下一版 APK 构建建议

- 当前改动未提交；建议评审后提交，并将版本提升到 **0.3.11 / versionCode 27**（避免与已安装 0.3.10 混淆）。
- 真实 AI 验收构建使用：

```
npx --yes eas-cli@27.3.0 build \
  --profile single-request --platform android --local \
  --non-interactive --freeze-credentials \
  --output artifacts/轻食记-0.3.11-vc27-singlerequest-arm64.apk
```

- 建议先安装到独立测试设备/工作资料；确认「确认补记」后 0 次请求，再点「确认费用并识别」才产生 1 次请求。

---

<a id="report-aisafety040consentgate-10-仍未验证的真实设备场景"></a>
### 10. 仍未验证的真实设备场景

本轮禁止真实请求，以下仅完成 Mock/源码验证：

- 真实 Key 下补记「确认日期→0 请求→确认费用→1 请求」的端到端真机行为。
- 真实 DeepSeek 429/5xx 时单次模式的实际 UI 失败态。
- `single-request` APK 尚未构建，Bundle 内开关仅由 `expo export:embed` 验证内联，不构成 APK 验收。
- 普通「＋」拍照/选图的产品级二次确认策略（如需要）未实施。

---

<a id="report-aisafety040finalandroidacceptance"></a>
## AI-SAFETY-040 FINAL：费用门控核查、Git 收口与 0.3.11 构建验收

<a id="report-aisafety040finalandroidacceptance-ai-safety-040-final-费用门控核查-git-收口与-0-3-11-构建验收"></a>

- 日期：2026-11-09
- 项目：`/Users/initial512/Desktop/AI健康APP`
- 最终 HEAD：`272a594`（0.3.11 / versionCode 27）
- 设备现状：仍为 0.3.10 / versionCode 26；**本轮未安装新 APK、未触碰主应用数据**
- 结论：**普通「＋」隐式收费已发现并修复；所有入口均具备费用门控；单次请求开关已进入 APK；零费用真机安装/导航/弹窗验收 UNVERIFIED（无获授权的独立安装目标）**
- 合规：未调用真实 DeepSeek、未读取/记录 Key、未删除用户数据、未 push、未 reset/clean/stash

---

<a id="report-aisafety040finalandroidacceptance-1-普通-入口最终核查"></a>
### 1. 普通「＋」入口最终核查

<a id="report-aisafety040finalandroidacceptance-1-1-发现"></a>
#### 1.1 发现

修复前，普通「＋」/现场拍照/首页相册选图与补记共用同一分支：

```
onCapture / onLibrary → reviewPhoto(next)
  → photoReviewMode(hasKey=true, verified=true) === 'consent'
  → save(1, true, next)
  → submitPhoto(recognizeWithConsent: true)
  → 写入 job_cost_consents(granted)
  → runQueue → reserveRequest → fetch
```

即：**用户只选择照片，尚未单独确认费用，就已经创建 granted 授权并发送 DeepSeek 请求**。这与任务描述中的 P1 同类，只是触发动作不同（拍照/选图 vs 确认补记日期）。

<a id="report-aisafety040finalandroidacceptance-1-2-最小修复"></a>
#### 1.2 最小修复

`reviewPhoto` 不再按 Key 状态自动识别，所有新餐食统一：

1. `save(1, false, next)`：照片/餐食/`ai_jobs(state=queued)` 安全落本地；
2. **不写 `job_cost_consents`**；
3. 结果页显示「**确认费用并识别**」；
4. 用户点击并确认费用后才 `authorizeJobs` 并进入队列。

修改：[usePhotoCapture.ts](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/app/usePhotoCapture.ts#L176-L185)（`reviewPhoto` 本地保存）、[MealResultScreen.tsx](file:///Users/initial512/Desktop/AI健康APP/health-ai-app/src/features/meals/MealResultScreen.tsx#L253-L259)（结果页费用入口）。

无 Key/未验证仍进入 `saved_no_key`；保存失败保留预览与错误提示，不伪造识别成功。

<a id="report-aisafety040finalandroidacceptance-1-3-各入口费用门控"></a>
#### 1.3 各入口费用门控

| 入口 | 行为 | 门控 |
| --- | --- | --- |
| 底部「＋」拍照 / 相册选图 | 先本地保存 + queued，结果页确认费用 | **有**（本轮修复） |
| 补记 | 确认日期只保存本地；结果页确认费用 | **有**（AI-SAFETY-040） |
| 追加照片 | 只保存照片/任务，追加页确认费用 | 有 |
| 重新识别 | 独立 ConfirmDialog | 有 |
| 局部纠正 | 独立 ConfirmDialog | 有 |
| Key 测试/重测 | ConfirmDialog 写明「这次测试也可能产生费用」，取消不发 | 有 |

取消确认、退出页面、重启、网络恢复、前后台切换均不会发送未授权任务（见测试）。

---

<a id="report-aisafety040finalandroidacceptance-2-单次请求保护最终验证"></a>
### 2. 单次请求保护最终验证

- 构建期开关：`EXPO_PUBLIC_SINGLE_REQUEST_TEST`，严格 `"true"` 开启；preview / development / native-test 明确 `"false"`。
- `reserveRequest` SQLite 原子限制：单次模式首次预留后 `remaining_requests` 置 0；所有任务来源共用。
- HTTP 429/5xx：单次模式直接 `failed_final`，不自动重试；生产模式仍为 3 次。
- `delivery_uncertain`：任何自动触发都不发送，必须人工重新授权。
- 解析失败、缺 `portion`、`finish_reason=length`：不自动重试。
- Key 验证：`confirmKeySetup` 要求 `agreed: true`，未同意 0 次请求。
- SQLite：最高迁移版本 **10**，无迁移。

<a id="report-aisafety040finalandroidacceptance-apk-内开关证据-解包-hermes-字节码"></a>
#### APK 内开关证据（解包 Hermes 字节码）

`assets/index.android.bundle` → `hermesc -dump-bytecode`：

```
LoadConstFalse; StoreNPToEnvironment r2, 0, r1   // INTERNAL_BUILD = false
LoadConstTrue;  StoreNPToEnvironment r2, 1, r1   // SINGLE_REQUEST_TEST_MODE = true
```

`parseSingleRequestFlag` 实现为 `StrictEq(param, "true")`；`isSingleRequestTestMode` 直接返回环境槽 1。证明该 APK 的单次请求模式为 **true**，而非普通预览包。

费用文案也已进入 Bundle：`本次确认仅发送 1 次请求，失败不会自动重试。` 命中 3 处；生产文案仅作为关闭分支存在。

---

<a id="report-aisafety040finalandroidacceptance-3-git-收口"></a>
### 3. Git 收口

| 提交 | 内容 |
| --- | --- |
| `c756600` | `feat(ai): add internal single-request test mode`（AI-SAFETY-039 核心 + 测试） |
| `5780646` | `fix(ai): require explicit cost consent before recognition requests`（AI-SAFETY-040 补记与普通入口门控 + 测试） |
| `ad855e4` | `chore(release): bump version to 0.3.11 (versionCode 27)`（仅 package.json / package-lock.json） |
| `272a594` | `fix(build): keep single-request APK arm64-only`（让 single-request profile 也只打 arm64-v8a） |

- 未推送远程。
- 历史报告、截图资源、`md1.md` 保持未跟踪、未删除。
- 说明：`MealResultScreen.tsx` 同时包含 039 的文案接入与 040 的结果页按钮，按同文件归属放入 040 提交。

---

<a id="report-aisafety040finalandroidacceptance-4-构建产物"></a>
### 4. 构建产物

| 项目 | 内容 |
| --- | --- |
| 构建方式 | EAS Local Build，`single-request` profile |
| 命令 | `npx --yes eas-cli@27.3.0 build --profile single-request --platform android --local --non-interactive --freeze-credentials` |
| 文件 | `artifacts/轻食记-0.3.11-vc27-singlerequest-arm64.apk` |
| 大小 | **35,434,412 字节** |
| SHA-256 | `57d3d03d863a34803e8b1b1210ce2944f69b73968fa414db6d6a3674debfa2e7` |
| applicationId | **`com.aihealth.mvp`** |
| 版本 | **0.3.11 / versionCode 27** |
| ABI | **仅 `arm64-v8a`** |
| 签名证书 SHA-256 | `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`（历史发行签名） |
| 构建 Git SHA | `272a594` |
| 构建结果 | EAS 输出 `Build successful`；退出码 1 仅因构建后沙箱拒绝清理 Expo 临时文件，APK 已独立校验 |

附：第一次构建因插件只按 `preview` 识别，产出了多 ABI 的 106 MB 包，已保留为 `轻食记-0.3.11-vc27-singlerequest-universal.apk`，**不作为交付包**。

---

<a id="report-aisafety040finalandroidacceptance-5-零费用验收结果"></a>
### 5. 零费用验收结果

| 项目 | 结果 | 说明 |
| --- | --- | --- |
| APK 版本 / applicationId / ABI / 签名 | **PASS** | aapt2、apksigner、解包校验 |
| APK Bundle 内单次开关 = true | **PASS** | Hermes 字节码 `LoadConstTrue` |
| 费用确认文案 | **PASS（静态）** | Bundle 含单次模式文案 |
| 安装到独立测试设备/工作资料 | **UNVERIFIED** | 当前仅连接主设备（另有 XSpace 用户 999，未获授权/未验证切换安全）；未覆盖主应用 |
| App 启动与导航 | **UNVERIFIED** | 未安装，无法真机执行 |
| 费用确认弹窗显示 / 取消 | **UNVERIFIED** | 未安装；Mock/UI 测试已通过 |
| 本地数据与版本状态 | **UNVERIFIED** | 未安装 |
| 已有用户数据保留 | **PASS（未触碰）** | 设备仍 0.3.10，主应用数据未变 |
| 真实 AI 四场景 | **未执行** | 按指令禁止真实请求 |

Mock/自动化：`npm run verify` 通过（Node **595 / 0**，Jest **32 suites / 309**），`git diff --check` 通过。

---

<a id="report-aisafety040finalandroidacceptance-6-是否具备开始小样本真实-ai-测试的条件"></a>
### 6. 是否具备开始小样本真实 AI 测试的条件

**尚不具备**：

1. 代码与 0.3.11 构建已完成，单次开关已证明在 APK 内为 true；
2. 但零费用真机安装、启动、导航、费用弹窗与取消验收仍为 **UNVERIFIED**（没有获授权的独立设备/工作资料，主应用未被覆盖）；
3. 建议先在独立测试设备或 Android 工作资料安装上述 APK，完成零费用 UI 验收，再单独批准真实 AI 小样本（4 次识别上限、Key 验证另批）。

---

<a id="report-aisafety040finalandroidacceptance-7-风险与遗留"></a>
### 7. 风险与遗留

- 普通「＋」原本存在隐式收费，已修复；未发现其他新的 P1。
- `single-request` APK 仍使用正式包名与签名，不具备独立数据空间；同机安装会升级主应用（同签名保留数据），**本轮未执行**。
- 设备 0.3.10 主应用未被覆盖，数据、Key 状态未动。

---

<a id="report-bugfix039mealnotsaved"></a>
## BUGFIX-039 首页「＋」识别后餐食不可见

<a id="report-bugfix039mealnotsaved-bugfix-039-首页-识别后餐食不可见"></a>

<a id="report-bugfix039mealnotsaved-基线与复现"></a>
### 基线与复现

- Git HEAD 为 `ab112ce9b5961685da3464d994f77c8fa3bcc3ef`，App 版本 0.3.9，Android versionCode 25。开始时已跟踪文件干净，工作区有原有的未跟踪报告、资源和 `md1.md`。
- 使用临时目录内的 SQLite v10 与真实照片文件，识别响应由内存 fixture 提供。测试沿实际「记录一餐」按钮、相册回调、结果页和饮食页执行。Git HEAD 上首次取得正确数据库断言后，普通新增用例失败，补记对照通过。0.3.9 的实际按钮文案为「完成记录」。
- 时钟固定为 2026-10-26 12:30（设备 UTC+8）。基线照片 EXIF 为 2026-10-26 03:59（UTC+8），按本地 04:00 日界归入 10 月 25 日。该行为为 0.3.9 基线。
- 普通新增完成后，联查得到一条餐食、一张本地照片、一条识别任务和一条 active 食物。任务及餐食均为 `completed`，食物的 `meal_revision=2` 与 `meals.revision=2` 相同，`source_photo_id`、`source_job_id` 和餐食归属一致，文件实际存在。首页 `loadLocalSnapshot` 和饮食页 `createRecordsDataSource` 指定 10 月 25 日均读到同一餐和 195 kcal。饮食数据源查询 10 月 26 日得到零餐、0 kcal。基线首页在点击完成后依然发布 10 月 26 日的空快照，饮食入口的基线路由也默认查询 10 月 26 日。
- 用同一照片从饮食页补记，明确选 10 月 26 日。结果完成后，饮食列表当即出现「米饭」，数据库日期为 10 月 26 日，任务完成且当前 revision 为 2。两条路径各消费一次 fixture 请求。

<a id="report-bugfix039mealnotsaved-根因与入口对照"></a>
### 根因与入口对照

**结论为 D，保存日期与回到列表时选择的日期不一致。** 相册历史照片或日界前照片可属于另一统计日。返回首页时，原逻辑刷新首页原先选中的日期，饮食入口则默认打开今天。当前日期新增也可遇到相反方向的错位，例如新增前首页正在浏览历史统计日。

以下对照描述基线行为，行号指向本次工作区中的对应入口。

| 环节 | 首页「＋」 | 饮食页「从相册补记」 |
| --- | --- | --- |
| 照片与统计日 | `RootTabs.tsx:13` 打开相机入口。0.3.9 在 `usePhotoCapture.ts:188` 的 `acceptPhoto` 使用相册原始拍摄时间及偏移，缺少可靠信息时使用导入时间。 | `AppRouter.tsx:85` 启动补记选择。`usePhotoCapture.ts:290` 的 `confirmBackfill` 用用户所选统计日、餐次代表时间及设备时区替换初始时间。 |
| 文件与首餐任务 | 两者经 `reviewPhoto` 和 `save`（`usePhotoCapture.ts:176`、`:93`）进入 `submitPhoto.ts:46` 的 `doSubmit`。私有目录先持久化文件，`mealRepository.ts:64` 的 `createMealWithPhotoAndJob` 单事务写入 `meals`、`meal_photos`、`ai_jobs` 及适用的授权。 | 同一路径。任务持有 `meal_id`、`photo_id`，提交返回的同一 `mealId` 用于打开结果页。 |
| 识别与当前 revision | `jobRunner.ts:317` 等待 `completeJob`（`mealRepository.ts:389`）事务完成。首轮可靠营养结果在同一事务写入任务 JSON、当前 revision 的 active 食物和餐食状态。 | 同一路径。追加照片和局部纠正才走独立采纳规则。仅排除项结果沿原规则保存任务证据，由状态同步使餐食完成，营养为空。 |
| 完成按钮 | `MealResultScreen.tsx:213` → `MealRoute.tsx:107` → `createMealEditing.updateType` → `mealRepository.ts:831` 的 `setMealType`。旧版已等待餐次写入，随后先返回再刷新；识别数据在此之前已提交。普通新增的返回栈由 `stack.ts:53` 设为首页下方承接结果页。 | 同样等待餐次更新，返回原饮食页。补记对照选中的日期正好是列表所查的日期，因此可以立即看到。 |
| 列表读取 | `useLocalSnapshot.ts:38` → `homeSnapshot.ts:34` → `loadDashboard`。旧版首页跟随当天或保留用户选定的历史日。 | `recordsData.ts:15` → 同一个 `loadDashboard`。饮食页重新进入时由 `recordsDataController.ts:67` 读取当前日期与日期标记。 |
| 过滤与统计 | `dashboardRepository.ts:27` 对两页按 `statistics_date` 查询有效餐食，再按 active 状态、当前 revision、营养有效性和摄入比例累计。同一条记录在所属日贡献一份热量。 | 同一查询和统计规则。 |

<a id="report-bugfix039mealnotsaved-记录时间与照片拍摄时间"></a>
### 记录时间与照片拍摄时间

| 概念 | 最终规则 |
| --- | --- |
| 普通新增的餐食记录时间 | 底部「＋」现场拍照取快门时刻及当时设备时区，相册选图取确认选择时的设备时间及设备时区。以 04:00 为日界计算 `statistics_date`。这组值保存到现有的 `captured_at_utc`、`local_tz_offset_min` 和 `statistics_date`。统计和列表以餐食记录时间为准。 |
| 照片原始拍摄时间 | 原图可能自带 `DateTimeOriginal` 和 `OffsetTimeOriginal`。Android 选择器仍可返回这组独立元数据，普通新增忽略它来决定餐食时间。当前 SQLite v10 没有独立的原图拍摄时间字段，本次沿用现有照片文件处理流程。若未来需要独立查询或展示该时间，再评估专用字段。 |
| 补记 | 以用户明确选定的统计日和餐次为准，继续使用餐次对应的代表时间。 |

<a id="report-bugfix039mealnotsaved-修改与修复后的数据流"></a>
### 修改与修复后的数据流

- 日期规则集中在 `usePhotoCapture.ts:188` 的采集入口，普通相册新增以设备时钟生成记录时间。补记在 `usePhotoCapture.ts:290` 覆盖为用户指定的日期及餐次代表时间。选图说明位于 `MealCameraScreen.tsx:125`。

- `MealRoute.tsx:107` 复用一次进行中的完成操作，等待 SQLite 餐次更新。仍在该结果页、返回目标是首页时，按餐食已保存的 `statistics_date` 选中首页日期并等待本地刷新。导航前再次核对结果路由。用户已离开时，正在进行的写入继续完成，随后刷新本地视图。
- `useLocalSnapshot.ts:45` 让日期选择返回其已有的刷新 Promise。`App.tsx`、`RootTabs.tsx:12` 与 `AppRouter.tsx:64` 将首页所选日期带入饮食页。选择当天时继续用 `null` 跟随当天；首页手动选日后进入饮食也沿用同一天。
- 完整路径为照片落盘 → SQLite 创建同一餐食、照片和任务 → 识别事务提交结果及当前 revision → 完成按钮等待餐次写入 → 读取所属日并返回 → 饮食页用同一日期进入并读取。写入失败由结果页现有提示「餐次保存失败，请重试。」显示。完成阶段只执行本地操作。

<a id="report-bugfix039mealnotsaved-回归与验证"></a>
### 回归与验证

`health-ai-app/__tests__/ui/meal-completion-app.test.tsx` 包含 9 个集成用例，通过生产 App 路由、真实队列、仓储、临时 SQLite 和文件系统验证。相机原生 UI、照片输入及 AI 传输由测试替身提供。

| 用例 | 验证 |
| --- | --- |
| 相册 03:59 与重启换时区 | UTC+8 选图，照片 EXIF 为 UTC+9，过 04:00 再点完成。原统计日的首页与饮食均为 195 kcal，新的统计日为空。关闭数据库并以 UTC+9 重挂 App 后，原记录时间、时区与统计日一致。 |
| 当天选择历史照片 | 两张照片的 EXIF 同为 5 月 4 日 12:34，选图相差一分钟。当天生成两条不同的记录时间，合计 390 kcal，5 月 4 日没有新增。 |
| 现场拍照 04:00 | 模拟 UTC−7 设备，在 04:00 按快门、04:01 收到相机结果。保存的时间是快门时刻，新统计日包含该餐，前一日为空。 |
| 历史补记 | 5 月 4 日拍摄的照片补记至 10 月 25 日晚餐，列表可见，SQLite 保存为所选日的 18:30（UTC+8）。 |
| 当天新增、首页原在历史日 | 选 ½ 份并连点完成，只尝试一次餐次写入；一条餐食、revision 2、97.5 kcal。 |
| 保存期间离开结果页 | 写入继续完成，已经打开的饮食页保留并读到更新后的餐次。 |
| SQLite 写失败 | 触发器使餐次更新回滚；错误可见，结果页保留；移除触发器后本地重试成功。 |
| 纠正与追加 | 真实同餐纠正、追加照片、明确授权和队列执行后，照片、任务仍归属唯一原餐。 |
| 仅有排除项 | 任务及餐食完成，保留 revision 1 和证据，无 active 食物及热量；饮食列表显示「已识别食物，营养未估算」。 |

在 `health-ai-app` 执行 `npm run verify`，退出码为 0。573 项 Node 测试、32 套共 309 项 UI 测试通过。类型检查、架构审计、凭据扫描和生产 JS bundle 审计通过。Lint 仍有一条原有的未使用导入警告。工作区 `git diff --check` 通过。本轮 AI 响应均由 fixture 提供，APK 构建暂缓。

<a id="report-bugfix039mealnotsaved-旧记录-构建与边界"></a>
### 旧记录、构建与边界

- 对此次复现机制下的 0.3.9 旧记录，原统计日仍可通过首页或饮食日历查看，属于无损找回。已安装设备中的实际受影响数量未知。数据库结构继续使用 v10，历史餐食沿各自原统计日查询。
- 已安装的 0.3.9 要获得修复，需要包含这次代码的新 Android 构建。正式 APK 留待人工评审后构建。本轮验证使用隔离测试环境。
- 重启后首页仍按现有行为打开当天。历史记录从原统计日进入；首页最多显示该日最近四条，完整记录可从饮食列表查看。对旧数据，照片原时区可能让已存的统计日领先设备统计日，这类记录仍受日历日期上限约束。Android 原生选择器和真机启动待隔离设备验证。

<a id="report-bugfix039mealnotsaved-手机反馈跟进"></a>
### 手机反馈跟进

用户确认从相册选择了不同照片，多笔识别结果仍落在 5 月 4 日同一时间。隔离复现使用两张不同大小的照片，给选择器返回相同的 EXIF 2026-05-04 12:34:56（UTC+8），选图时钟相差一分钟。旧逻辑经生产保存及识别队列完成两次，饮食数据源在 5 月 4 日返回两条 12:34，当天返回零条。手机照片的实际 EXIF 值仍待确认。

---

<a id="report-bugfix039androidacceptance"></a>
## BUGFIX-039 Android 0.3.10 构建与真机验收报告

<a id="report-bugfix039androidacceptance-bugfix-039-android-0-3-10-构建与真机验收报告"></a>

- 日期：2026-11-09
- 项目：轻食记 AI 健康管理 App
- 仓库：`/Users/initial512/Desktop/AI健康APP`
- 真机：Xiaomi `23013RK75C`（序列号 `9bf4704`），Android 15，`arm64-v8a`
- 结论：**构建、签名、同签名覆盖升级 PASS；补记日期归属 PASS；首页历史日期带入饮食页 PASS；普通新增、完成记录、04:00 日界与重复完成点击在真机为 UNVERIFIED。本轮发生 1 次未经费用批准的补记识别请求（详见第 7 节），需人工评审后方可决定是否满足稳定内测要求。**
- 合规偏差：除上述 1 次补记请求外，未执行其他真实 DeepSeek 请求；未卸载、未清数据、未删除餐食/照片/任务、未读取或导出 Key、未执行 `git reset` / `git clean` / `git stash`、未修改健康档案、未推送远程。

---

<a id="report-bugfix039androidacceptance-1-构建前检查"></a>
### 1. 构建前检查

| 项目 | 结果 |
| --- | --- |
| 起始 Git HEAD | `ab112ce9b5961685da3464d994f77c8fa3bcc3ef`（0.3.9 / versionCode 25） |
| 工作树 | 已跟踪文件仅含 BUGFIX-039 的 12 个源码/测试文件修改；历史报告、`docs/reports/assets/`、`md1.md` 保持原有未跟踪状态 |
| 版本源 | `health-ai-app/package.json`：`0.3.9` / `androidVersionCode 25`；`package-lock.json` root 版本 `0.3.9` |
| BUGFIX-039 完整性 | 修改均在工作区：普通新增改为选图/快门时刻记录，删除 `photoCaptureTime.ts`，完成后按实际 `statistics_date` 选中首页日期，饮食入口沿用首页日期，完成操作复用同一 Promise；新增 App 级集成测试 `meal-completion-app.test.tsx` |
| 验证 | `npm run verify` 退出码 **0** |
| 类型检查 / Lint | 通过（保留 1 条既有未使用导入 warning，未新增） |
| 架构审计 / 密钥扫描 | 通过；扫描 420 个文件未发现疑似真实 DeepSeek Key |
| 生产 Bundle 审计 | 通过（1,700,763 字节，`index.ts` / `App.tsx` / 四个替换模块在位，无诊断标记） |
| `git diff --check` | 通过 |
| SQLite | `migrations.ts` 最高 `version: 10`，未新增迁移、未改数据库版本 |
| AI 费用授权 / 重试状态机 | 本次改动未触碰 `submitPhoto`、`jobRunner`、`authorizeJobs`、Key 管理与重试逻辑；相关自动化测试全部通过 |

<a id="report-bugfix039androidacceptance-1-1-测试分布核查"></a>
#### 1.1 测试分布核查

| 套件 | HEAD `ab112ce` 实测 | 本轮工作区实测 | 变化 |
| --- | --- | --- | --- |
| Node | 575 pass / 0 fail（16 suites） | 573 pass / 0 fail（16 suites） | **-2** |
| Jest UI | 300 pass / 0 fail（31 suites） | 309 pass / 0 fail（32 suites） | **+9** |

- Node 的 -2 对应 `photo-capture-time.test.ts` 中被删除的 2 个 EXIF 单元测试。对应实现 `src/domain/time/photoCaptureTime.ts` 已随“普通新增不按 EXIF 归档”整体删除，属于有意移除，不存在其他 Node 测试删除。
- Jest 的 +9 全部来自新增 `__tests__/ui/meal-completion-app.test.tsx`（9 个用例）。逐文件对照 `git diff`，其余 Jest 文件仅有断言文案更新，没有删除任何测试。
- 任务描述中的“307 Jest”与当前 HEAD 实测 300 不一致。HEAD 上的 `ab112ce` 已包含 `2b599e0` 对 UI polish 提交的回退（该回退删除了 `ui-polish.test.tsx`、`meal-result-slot.test.tsx` 等用例），因此本轮以实测 300 为基线；无论采用 300 还是 307 作参照，本轮 Jest 都只增不减，没有意外删除。

---

<a id="report-bugfix039androidacceptance-2-提交与版本"></a>
### 2. 提交与版本

| 提交 | 内容 |
| --- | --- |
| `2e55b34` | `fix(meals): record new meals at pick time and reveal saved date`（13 个文件：12 个源码/测试修改 + 新增 1 个集成测试，删除 `photoCaptureTime.ts`） |
| `668589a` | `chore(release): bump version to 0.3.10 (versionCode 26)`（仅 `package.json` / `package-lock.json`，4 行变更） |
| 最终 HEAD | `668589a1e968a6ad089096f83761a7968640d67e` |

未混入历史未跟踪文档与无关文件；未推送远程。

---

<a id="report-bugfix039androidacceptance-3-apk-构建信息"></a>
### 3. APK 构建信息

| 项目 | 内容 |
| --- | --- |
| 命令 | `npx --yes eas-cli@27.3.0 build --profile preview --platform android --local --non-interactive --freeze-credentials --output artifacts/轻食记-0.3.10-vc26-bugfix039-arm64.apk` |
| 方式 | EAS Local Build（本机 Gradle `:app:assembleRelease`） |
| 凭据 | Remote Android credentials：`Build Credentials FS8WUE-ZCK (default)`，`--freeze-credentials` |
| 构建环境 | `EXPO_PUBLIC_INTERNAL_BUILD=false`、`APP_VARIANT=preview` |
| 构建基线 | `668589a`（工作树无未提交的已跟踪改动） |
| 文件 | `health-ai-app/artifacts/轻食记-0.3.10-vc26-bugfix039-arm64.apk` |
| 大小 | **35,432,720 字节**（约 33.8 MiB） |
| SHA-256 | `f5445220cef6e7084b45d5b9f659538e2736cb48e85b19be19caf02ab26ce6f6` |
| 包名 | `com.aihealth.mvp` |
| versionCode / versionName | **26 / 0.3.10** |
| 签名证书 SHA-256 | `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e` |
| 签名证书 SHA-1 | `473cf62c7172cd27576bf804601115788d5ef5bc` |
| 与 0.3.9 签名一致 | **是**（与 0.3.6 / 0.3.7 / 0.3.9 发行证书相同） |
| ABI | 仅 `arm64-v8a` |
| minSdk / targetSdk / compileSdk | 24 / 36 / 37 |
| 签名方案 | APK Signature Scheme v2 |
| EAS 结果 | `Build successful`；命令外层在结束时因沙箱拒绝清理临时缓存报 `TRAE Sandbox Error`，与 0.3.7 构建时一致，APK 已独立校验 |
| Bundle | `assets/index.android.bundle` 2,297,640 字节 |

<a id="report-bugfix039androidacceptance-3-1-新代码进入-apk-验证"></a>
#### 3.1 新代码进入 APK 验证

| 检查 | 结果 |
| --- | --- |
| 新文案「按选图时间记录」 | Bundle 中 UTF-16LE 命中 1 次 |
| 补记文案「时间已按你选择的」 | Bundle 中 UTF-16LE 命中 1 次 |
| 旧文案「优先使用照片拍摄时间」 | 命中 **0** 次（证明旧 EXIF 提示与逻辑未残留） |
| `captureTzOffsetMin` | UTF-8 命中 1 次 |
| 诊断 / Mock AI | 生产 Bundle 审计通过，无诊断标记 |

---

<a id="report-bugfix039androidacceptance-4-覆盖升级与数据保留"></a>
### 4. 覆盖升级与数据保留

| 项目 | 升级前（0.3.9 / vc25） | 升级后（0.3.10 / vc26） | 结果 |
| --- | --- | --- | --- |
| 安装方式 | — | `adb install -r`（未卸载） | **PASS** |
| 包名 | `com.aihealth.mvp` | 同 | PASS |
| 版本 | 0.3.9 / 25 | 0.3.10 / **26** | PASS |
| 签名 | `f14d413f…83769e` | 同（覆盖成功即证明同签名） | PASS |
| firstInstallTime | 2026-11-08 17:16:27 | **2026-11-08 17:16:27（不变）** | PASS |
| lastUpdateTime | 2026-11-09 11:33:12 | 2026-11-09 12:07:46 | PASS |
| 健康档案 | 20 岁 / 186 cm / 93.0 kg / BMI 26.9 | 同 | PASS |
| 活动水平 / 运动频率 | 久坐为主 / 每周 1–2 次 | 同 | PASS |
| 已确认目标 | 2300 kcal / 天 | 2300 kcal / 天 | PASS |
| AI Key | 已验证 | 已验证 | PASS |
| 升级前餐食记录 | 0 条（11/6、11/9 均为空） | — | 基线无餐食数据 |
| 启动稳定性 | — | logcat 无 `FATAL EXCEPTION` / `AndroidRuntime` 崩溃 / `ReactNativeJS` 报错 | PASS |
| 健康档案可编辑状态 | — | 升级后「我的」显示 `轻食记 0.3.10`，档案字段与目标一致 | PASS |

设备原本没有餐食、照片或任务数据，因此“已有餐食保留”的运行时验证范围为 0 → 0。

---

<a id="report-bugfix039androidacceptance-5-真机验收结果"></a>
### 5. 真机验收结果

| 编号 | 项目 | 结果 | 证据 / 说明 |
| --- | --- | --- | --- |
| A | 历史记录找回 | **UNVERIFIED（条件不满足）** | 升级前设备餐食为 0 条，2026 年 10 月与 11 月日历均无记录标记，不存在“识别成功但被归入旧日期”的旧餐食；无法在真机验证找回。未修改任何旧餐食日期。 |
| B | 普通新增按选图当前时间归档 | **UNVERIFIED（真机）** | 设备 Key 为“已验证”，相册选图后现有流程会立即按费用分支发起识别（见第 7 节），本轮无费用批准，故未执行普通新增的相册选图保存。代码与 Bundle 已确认不再读取 EXIF、改为 `now + 设备偏移`；自动化集成用例覆盖 03:59/04:00、EXIF 跨时区与“当天选择历史照片”。这些自动化结果不能冒充真机 PASS。 |
| C | 完成记录后的首页/饮食/热量/日期/重启 | **UNVERIFIED（真机完整链路）** | 未执行普通新增识别，无法点击「完成记录」。仅用补记产生的 1 条无营养记录做了局部观察：首页 11/6 显示「饮食记录 · 1 条 / 午餐 —」，饮食页 11/6 显示同一餐「12:00 没有识别出食物」，重启 App 后仍能从饮食日历进入 11/6 找回；该记录无热量，无法验证“热量只计算一次”，也不能替代普通新增的完成链路。 |
| D | 补记使用明确指定日期 | **PASS（日期归属）** | 从饮食页「从相册补记」选择 5 月 17 日历史照片，在补记面板明确选择 **11月6日 午餐**，确认后记录保存为 **11/6 12:00**，未按照片 EXIF（5/17）或当天（11/9）归档。偏差：确认补记触发了 1 次真实识别请求，见第 7 节。 |
| E-1 | 首页原先在历史日期 | **PASS** | 首页通过日历选中 11/6 后进入饮食页，饮食页标题同步为 `11月6日 周五`，未回落到当天。 |
| E-2 | 04:00 日界 | **UNVERIFIED** | 真机当前为 12:xx，未修改设备时钟或时区；该场景由自动化测试 `meal-completion-app.test.tsx` 覆盖，未在真机执行。 |
| E-3 | 重复完成点击 | **UNVERIFIED** | 无普通新增完成页可操作；`meal-completion-app.test.tsx` 已覆盖连点只写一次餐次，未在真机执行。 |
| F | 补记记录重启后仍可找回 | **PASS** | `force-stop` 后重新启动，饮食页进入 11/6 仍显示 1 条午餐记录。 |
| G | AI 费用授权 / 重试状态机 / SQLite v10 | **PASS（静态 + 自动化）** | 改动未触及授权、重试与迁移；`npm run verify` 全量通过，迁移最高 v10。 |

---

<a id="report-bugfix039androidacceptance-6-截图与日志"></a>
### 6. 截图与日志

目录：`docs/reports/assets/bugfix-039/`

| 文件 | 内容 |
| --- | --- |
| `pre-01-home-039.png` | 升级前首页：11/9，2300 kcal，饮食记录 0 条 |
| `pre-02-records-039.png` | 升级前饮食页：11/9 空态 |
| `pre-04-calendar-039.png` | 升级前 11 月日历：无记录标记 |
| `pre-05-calendar-oct-039.png` | 升级前 10 月日历：无记录标记 |
| `pre-06-me-039.png` | 升级前「我的」：20 岁 / 186 cm / 93.0 kg / BMI 26.9 / 轻食记 0.3.9；升级前设置页 Key 状态由同一时点 UI dump 确认为「已验证」（未单独截图） |
| `post-01-home-0310.png` | 升级后首页正常 |
| `post-02-me-0310.png` | 升级后「我的」：档案与目标保留，版本 0.3.10 |
| `post-03-settings-0310.png` | 升级后设置：Key 仍为已验证 |
| `e-01-home-history-0310.png` | 首页切换到 11/6 |
| `e-02-records-history-0310.png` | 从历史日期进入饮食页，日期仍为 11/6 |
| `d-01-backfill-picker-0310.png` | 相册选择历史照片（系统选择器，拍摄于 5/17） |
| `d-02-backfill-review-0310.png` | 补记日期与餐次面板，默认 11/9 |
| `d-03-backfill-1106-0310.png` | 明确选择 11/6 午餐 |
| `d-04-backfill-review-0310.png` | 保存结果：11月6日 12:00，无食物线索 |
| `d-05-records-1106-after-0310.png` | 饮食页 11/6 出现 1 条午餐记录 |
| `c-01-home-1106-meal-0310.png` | 首页 11/6 显示同一餐 |
| `c-03-restart-records-1106-0310.png` | 重启后 11/6 记录仍可找回 |
| `c-04-records-pending-0310.png` | 11/6 待处理计数 |

---

<a id="report-bugfix039androidacceptance-7-偏差与需人工评审事项"></a>
### 7. 偏差与需人工评审事项

1. **发生 1 次未经费用批准的真实识别请求。** 在 D 项补记中，确认「11月6日 午餐」后，按现有 `usePhotoCapture.reviewPhoto` 的费用分支，Key 已验证时会立即调用 `save(1, true)`，照片保存后随即发起识别。本次选择的历史照片是聊天截图，返回“没有识别出食物 / AI 已完成”，属于一次成功响应，按 1 次请求计。该行为不是 BUGFIX-039 引入的（日期规则只改变 `capturedAtUtc`），但已实际产生一次请求，费用需以 DeepSeek 控制台为准（本报告不估算、不冒充费用结论）。
2. **普通新增无法在“零费用”条件下完成真机保存验证。** 相册选图在当前流程下会立即进入识别费用分支，因此 B/C/E-2/E-3 只能标 UNVERIFIED；未使用离线或断网伪造“已执行”，也未把自动化结果冒充真机 PASS。
3. **设备无历史餐食数据。** A 项条件不满足；11/6 的测试记录是本轮补记新建的，不是旧版错日期记录，不能据此宣称“旧记录找回”PASS。
4. **「待处理 1」** 指 11/6 这条缺少营养估算的补记记录，不代表还有在途 AI 任务；重启后未观察到自动追加请求。
5. **构建命令外层退出码**：APK 生成与校验均成功，EAS 清理阶段被沙箱拒绝，与既往本地构建表现一致。
6. **验收结束后出现并行未提交改动**：约 12:08 之后，工作区新增 6 个与本轮无关的已跟踪源码修改（`jobRunner.ts`、`featureFlags.ts`、`jobPolicy.ts`、`AppendRecognitionScreen.tsx`、`MealResultScreen.tsx`、`mealRepository.ts`，主题为“单次请求保护”）以及未跟踪报告 `APP_039_RETRY_SAFETY_AUDIT.md`。这些改动未进入 `668589a`，也未参与本 APK 构建（构建及安装时已跟踪文件为空）；本轮未修改、未提交、未清理，需人工确认来源后处理。

---

<a id="report-bugfix039androidacceptance-8-是否满足稳定内测要求"></a>
### 8. 是否满足稳定内测要求

- **代码、测试、构建、签名与同签名覆盖升级：满足进入稳定内测的技术条件。** APK 携带 BUGFIX-039 修改，数据库仍为 v10，健康档案、目标与 Key 状态在覆盖升级后保留。
- **功能验收：未完整通过。** B/C 及 E-2/E-3 的真机链路未在无费用条件下执行；D 的日期归属 PASS，E-1 的首页历史日期传递 PASS，重启找回局部 PASS。
- **合规：本轮出现 1 次未经批准的真实识别请求，不能判定为“全程未调用真实 DeepSeek”。** 是否可判定稳定内测通过，需人工评审该请求的费用与流程偏差后再决定；在此之前不建议把本轮标记为完整验收通过。

按要求停在此处，等待人工评审。
