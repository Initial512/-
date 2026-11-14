# 第 3A 批：Key 门闩与 AI 队列性能专项验证

## 1. 结论与基线

**最终建议：DEFER。保持当前生产实现，暂缓直接缩短门闩；先确定 Key 删除/在途响应语义、补齐并发回归与 Android 取消测量，再单独评审优化。**

等待问题已经确认，不能因等待存在就把费用保护边界当成普通性能锁直接移除。缩短门闩有可行方向，但本轮没有证明新实现安全，也没有用户操作频率或真机耗时数据来认定收益足以覆盖回归风险。本建议不是否认等待问题，也不是宣称用户影响有限。

- 日期：2026-11-14；Node v24.22.1。
- 仓库：`/Users/initial512/Desktop/AI健康APP`；应用目录：`health-ai-app`。
- 开始、结束 HEAD：`95cf99d7b75d2e77ffa8e83d091681e63d7dba5b`。
- 实际版本：`package.json` 为 `0.3.27 / androidVersionCode 43`，版本配置未改。
- 首先执行 `git status --short`、`git rev-parse HEAD`、`git diff --check`，格式检查退出 0。
- 开始已有 18 个 tracked 修改、14 个 untracked 文件，覆盖第 1A、1B、1C、2A、2B 批、原审计材料和测试；全部保留。
- 对全部已跟踪文件及开始时 untracked 文件建立 SHA-256 快照：**852/852 文件结束时内容相同**。本轮工作区只新增本报告；测试工具和合成结果均位于独立 `/tmp/round3a-key-gate`，没有修改生产代码或现有测试。

复核输入：`FULL_CODEBASE_AUDIT_0_3_27.md`、`PERFORMANCE_AUDIT_2026-11-14.md`、`PERFORMANCE_REVIEW_0_3_27.md`、`性能瓶颈实测分析-2026-11-14.md`（均位于仓库 docs/reports），以及根目录 `性能瓶颈分析与优化建议_v1.0.md`。只复核其中与本专项有关的判断，不执行其他优化建议。

## 2. 证据分类与方法

- **CONFIRMED**：当前真实源码或执行中的断言直接支持。
- **MEASURED**：本轮实际执行并记录；下面明确区分虚拟时间和宿主机墙钟。
- **LIKELY**：有源码依据的推断，尚未通过对应界面/设备验证。
- **UNVERIFIED**：缺少运行环境或复现证据。

使用真实 `jobRunner`、`withKeyGate`、Key 保存/删除用例、DeepSeek client、请求仓储和 Node SQLite；测试 helper 提供独立临时数据库、照片目录与内存 SecretStorage。注入 fakeFetch，凭据为固定合成字符串，所有请求均由替身处理，没有读取真实 API Key，也没有调用真实 DeepSeek。

Node mock timers 只接管测试进程内的 setTimeout；deps.now 由同一个虚拟时钟推进。网络结果通过 Deferred Promise 控制。100/5000/15000/60000ms 是**实际执行状态机所观察的虚拟时长**，不是让电脑真实等待这些秒数，也不是 Android 性能数字。宿主机真实 I/O 仍会发生，但只发生在临时目录。

测试通过 `withKeyGate` 排入后继探针，测量当前请求占用门闩至下一 callback 开始的区间；另以 recovery.check 的第二次调用观察 processJob 门闩刚进入后的边界。该边界观察不计极短的入锁前指令/释放微任务开销；虚拟时钟不测量真实 CPU、SQLite fsync 或 Keystore 延迟。

## 3. 完整调用链与四层串行机制

以下路径相对应用目录，行号以本轮源码为准：

```text
useJobQueue.ts:33、:93
  UI 定向请求经 chain.current 顺序执行；同 jobId 用 active 集合去重
    ↓
jobRunner.ts:94–127
  targetRuns 合并相同 jobId 的 Promise
  全局 tail 排队，activeRun / withLocalActivity 登记在途操作
    ↓
jobRunner.ts:160–202
  读取已验证 Key/实例、暂停/网络/配置
  Key gate #1：定向任务授权（180）
  Key gate #2：claimNextJob + Key 一致性校验（198）
    ↓
processJob:285–307
  检查本地照片、prepareImage、构造请求体（在 Key gate 外）
    ↓
Key gate #3：jobRunner.ts:309–453
  配置检查 → reserveRequest 校验实例/预算/任务
  再次配置检查 → callDeepSeekChat
    startReservedMealRequest：短 SQLite 写事务内检查餐食存活并同步调用 start()
      start() 创建 AbortController 超时计时器并调用 fetchImpl
      SQLite 事务随后提交；它不等待 HTTP 响应
    await fetch Promise → await response.text() → HTTP/JSON 解析
    → 取消/失败/送达不明结算或 completeJob
    → 可能的追加结果采纳
    → callback Promise settled，Key gate 才交给下一个 callback
    ↓
doRun:221–234
  累加结果，处理暂停/停止原因（部分处理在 gate 外）
```

四层机制不能混为一谈：

| 机制 | 目的与范围 |
| --- | --- |
| UI chain / active | 单个 Hook 生命周期内顺序执行及重复点击去重 |
| jobRunner tail / targetRuns | 进程内队列顺序；同定向 jobId 返回同一个 Promise，失败不会毒化下一轮 |
| Key gate | 同进程 Key 变更、授权/预留/付费请求的互斥；当前大范围覆盖响应与结果写入 |
| SQLite serialized queue / 写事务 | 单连接 SQL 顺序、条件更新和发送/删餐边界；不是整段网络期间持有数据库写事务 |

`maintenanceLock.ts:18–35` 的 withLocalActivity 登记整轮任务，但不把普通本地操作彼此串行；withMaintenance 关闭准入并等待在途操作。`clearData.ts:49–65` 会先关闭维护准入、取消任务，再等待 drain。本轮没有清除真实数据，也没有改变维护语义。

## 4. 十个核心问题的答案

| 问题 | 当前事实与证据等级 |
| --- | --- |
| 1. withKeyGate 覆盖整个网络请求吗？ | **CONFIRMED**：识别的 processJob 覆盖 fetch、response.text、解析和结果写入；食谱助手 `recipeAssistant.ts:57–105` 也覆盖请求与结算。不能泛化为所有 DeepSeek 调用：Key 验证请求 `keySetup.ts:73–80、103` 在 gate 外。 |
| 2. 什么时候持有？ | **CONFIRMED**：`keyGate.ts:2–7` 中前一 tail 完成后执行 work 起，至其 Promise settle；“调用 withKeyGate”时只是入队，不能把排队时间当持有时间。请求主 gate 起于配置检查/预留之前，照片准备在外。 |
| 3. 怎样释放？ | **CONFIRMED**：work resolve 或 reject 均推进 tail；无显式 unlock。若 fetch/body/本地 await 永不 settle，gate 就不释放。探针异常后下一 callback 仍执行，已有实测。 |
| 4. 超时是否延长 Key 等待？ | **MEASURED（虚拟时间）**：默认 60000ms 超时下，保存/替换/删除都等待 60000ms。超时只 abort controller，没有 Promise.race 的强制 settle；不合作的 transport 在 65000ms 才返回时仍等待至该点。真机取消时延 **UNVERIFIED**。 |
| 5. 在途时删除 Key？ | **CONFIRMED + MEASURED**：deleteApiKey 排在 gate 后，不会主动 abort A。A 可正常完成，之后 Key 删除完成；随后排队 B 没有 Key，不发新请求。删除点击不是同步撤销，也不能撤回已发请求。 |
| 6. 在途时保存/替换 Key？ | **CONFIRMED + MEASURED**：格式检查与付费验证可以在 gate 外进行（测试中 A 与验证请求共两次独立调用）；验证成功后保存排队。旧 A 使用旧 Key 完成，随后保存发布新实例；重新保存相同字符串也会更换实例。 |
| 7. A 在途时 B 等在哪？ | **CONFIRMED + MEASURED**：新照片提交/落库可以完成；识别启动先等 UI chain 或 runner tail，而非已经站在 Key gate 前。B 等待时未获授权、仍 queued；独立 B 运行在 A 超时/取消/网络失败后仍可继续。 |
| 8. 哪些串行为幂等服务？ | **CONFIRMED**：同 jobId Promise 合并、全局 runner tail、claim 状态检查、事务内预算/实例/暂停/存活条件及发送账本共同保护。Key gate 不是唯一幂等机制，也不是数据库外的分布式锁。 |
| 9. 必要安全边界？ | **CONFIRMED**：Key 校验至 reserve/start/发送事务提交之间不允许 Key 变更；费用预算先记录；fetch 同步启动与删餐互斥；已可能发送不得退款或自动重放；结果落库必须核对存活/状态。不能只保留“读一次 Key”就放掉保护。 |
| 10. 可缩短吗？ | **LIKELY**：可将 gate 限于准入、预算预留和发送事务完成，将等待/响应结算放到外面；但必须处理旧响应与新 Key、删除语义、异常/维护、实例化保存竞态。尚无候选实现或安全性验证，不能认定只改几行即可。 |

补充：食谱助手在识别已活跃时先返回 recognition_busy；若食谱请求先持有 gate，后来识别仍可能等待它。该路径由源码确认、现有食谱测试覆盖功能；本轮没有单独给食谱请求做延迟性能采样，也没有修改食谱或第 1B 逻辑。

## 5. 实测等待时间

### 5.1 成功响应：每格是独立 fixture

A 发出后立即发起操作；Key 验证在这些场景由替身立即成功，故表中 Key 时间主要是**验证后的保存等待**，不包含真实服务的 Key 验证延迟。

| A 响应延迟（虚拟 ms） | 删除完成等待 | 保存同一 Key 等待 | 替换为新 Key 等待 | 后继 gate 探针等待 | 独立 B 准入等待 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 100 | 100 | 100 | 100 | 100 |
| 5000 | 5000 | 5000 | 5000 | 5000 | 5000 |
| 15000 | 15000 | 15000 | 15000 | 15000 | 15000 |

- 每项 **MEASURED（虚拟时间）**；保存/替换行：A fakeFetch=1，Key 验证 fakeFetch=1，共 2；没有把验证请求误算为 A 重发。
- 删除行：A fakeFetch=1，Key 删除后 B=0；B 保持 queued，没有预算或发送记录。
- 独立 A/B 行：A=1、B=1，两个任务分别 completed；重复触发 A 返回同一 Promise，没有第三次调用。
- 门闩边界追踪：三次配置检查均在 t=0（其中第二次是主 gate 开头），后继 gate callback 在 t=5000，观察持有区间 5000ms。精确本地指令/微任务开销未测。
- 无 A 的首次保存：验证延迟 100ms，保存总虚拟时间 100ms，gate 争用 0；不能把“保存 Key”一律描述为在等识别锁。无 Key 时本来也不能启动一个有效的识别 A。

### 5.2 超时、取消和局部阶段

| 场景 | 测量结果（虚拟 ms） |
| --- | --- |
| 默认超时、合作式 AbortSignal | A 在 60000 退出；独立 B 在 60000 发送 |
| 同上，同时删除 Key | 删除等待 60000，预留保持 delivery_uncertain，不退款 |
| 同上，同时保存同 Key/替换 | 分别等待 60000，验证请求另计一次 |
| 用户在 t=5000 取消 A | transport 立即响应 abort；gate 在同一虚拟时刻结算，B 可继续；取消没有天然要求再等到 60000 |
| 网络在 t=5000 抛错 | gate 释放，B 可继续，A 不自动重发 |
| HTTP 500 在 t=5000 返回 | A 定向单次任务 failed_final；独立 B 继续 |
| fetch 忽略 AbortSignal | t=60000 时删除仍未完成；t=65000 替身返回成功后 A completed、删除才完成；不是硬超时 |
| fetch 已返回、body.text 暂停 | 删除等待 5000，证明门闩不止等响应头 |
| 响应已解析、completeJob 写入暂停 | 删除等待 5000，证明结果持久化也在门闩内 |
| 发出前暂停在 prepareImage，删除 Key | 删除虚拟等待 0；恢复准备后 A=0 次 fakeFetch，无预留记录 |
| 删餐取消在途 A | 删餐虚拟额外等待 0，job cancelled，账本 delivery_uncertain，其他记录不因 Key gate 被堵住 |
| 排队中的 B 主动取消 | A 正常完成；B 返回 cancelled，无授权、无 fakeFetch |

**宿主机墙钟（MEASURED，但不是 Android）**：本次 30 项专项测试总计约 272ms；前九项 Key 操作等待的替身墙钟约 1.02–3.07ms（因为跳过虚拟秒数）。A 在途时 B 照片保存的本地墙钟约 0.63–1.30ms，虚拟时间未推进。发出前删除的本地墙钟约 0.10ms。这些数字只用于说明实验没有真实等待长秒数，不作为移动端性能基准或优化收益。

## 6. 数据库与取消结果

以下是实测代表状态；A/B 为不同餐食，使用生产的手动定向单次预算 allowed=1。表内 attempts 指 ai_jobs.attempts；ledger 为 job_request_attempts.outcome。

| A 结果 | A job / attempts | A 授权 / 剩余额度 | A ledger | B 结果 |
| --- | --- | --- | --- | --- |
| 100/5000/15000 成功 | completed / 1 | granted / 0 | succeeded | completed，1 次调用 |
| 超时 | queued / 1，last_error=timeout | delivery_uncertain / 0 | delivery_uncertain | 独立 B completed，1 次调用 |
| 在途取消 | queued / 1，last_error=cancelled | delivery_uncertain / 0 | delivery_uncertain | 独立 B completed，1 次调用 |
| 网络抛错 | queued / 1，last_error=network | delivery_uncertain / 0 | delivery_uncertain | 独立 B completed，1 次调用 |
| HTTP 500 | failed_final / 1，last_error=server | granted / 0 | failed | 独立 B completed，1 次调用 |
| 准备阶段删除 Key | queued / 0，last_error=cancelled | granted / 1（旧实例） | 无行 | 未发送 A；不存在可用 Key |
| 在途删餐 | cancelled / 1 | delivery_uncertain / 0 | delivery_uncertain | 该 meal deleted_at 设置、revision=2，无食物写入 |

成功 A/B 各生成一个 active food 行，meal revision=2、status=completed；失败 A 没有 active food 行，revision=1，状态与 job 镜像一致；B 成功不受 A 失败污染。该测试使用单食物合成响应，不代表真实识别质量。

取消但已经调用 fetch 不等于取消收费，因此在途取消不返还预留次数。queued + delivery_uncertain 也不表示“自动可运行”；claim 还要求授权 granted、实例匹配和剩余额度。专项在错误后额外调用非定向 automatic run，fakeFetch 次数保持不变。手动 targetJobId 是新的显式启动，可重新授权，不能把它用于证明“自动不重发”。

## 7. 当前安全目的与风险判断

### 已由源码及测试证明的保护

- `mealRepository.ts:281–294`：Key 身份与暂停/剩余次数/任务存活守卫；事务内扣预算并写 reserved。
- `:332–349`：startReservedMealRequest 在短事务内检查 processing/live 并同步调用 fetch；不 await response。删餐不能在该发送检查与调用之间穿入。
- `:297–307`：可能发送的异常写 delivery_uncertain，保留已扣次数；`:320–329` 只退回确定未发出的预留，最多退一次。
- `:423` completeJob 和失败/取消路径检查任务及餐食状态，晚到结果不复活被删除餐食；现有全套故障/事务/退款测试也继续通过。
- `keySetup.ts:105–129` 保存先持久暂停、再写安全存储/实例/验证标记；失败尽力恢复旧值，不提前放行新 Key。
- `keyGate.ts` 与 runner tail 都在 callback reject 后继续推进；一个正常 settle 的 A 失败不会永久毒化后继任务。

### 重复收费请求风险

**CONFIRMED**：专项没有发现相同 job 被重复调用 fakeFetch；每个识别任务最多一次，显式 Key 验证另计一次。网络错误、超时、用户取消之后不自动重发，预留账本保守保留。**UNVERIFIED**：替身不能证明供应商实际收费/幂等，不能保证发出的请求被远端撤销，进程间/跨设备语义也不能靠本进程锁证明。

若直接移走 gate 且不保留 reserve/start 原子边界，就可能将旧 Key 与新实例配对、删除后新发请求、退款后重发或错误归类 not_sent；这些是候选优化的风险，不能称为现有已复现漏洞。

### 另行发现的保存/删除并发边界

**CONFIRMED（应用 API 测试）**：confirmKeySetup 的验证在 gate 外，保存阶段没有“本次操作代次仍有效”的守卫。如下序列已执行：

```text
开始验证 Key（Deferred，尚无识别 A）
→ deleteApiKey 完成，安全存储中 Key 已不存在
→ 验证成功
→ 原 confirmKeySetup 进入 gate，保存并标记 verified
```

对新 Key 与同一旧 Key 分别测试，均能在删除完成后重新保存该凭据。测试没有制造自动识别调用，没有泄漏真实 Key；这不是同一识别请求重复发送，但说明仅依赖 gate FIFO 不能保证“删除使所有先前开始的 Key 保存失效”。

`AiKeyScreen.tsx:71–91、111–118、141–142` 的同一挂载页面有 busy 保护，正常同页操作不允许同时点测试/删除。**LIKELY**：页面离开/重进或其他调用入口可能扩大该竞态，因为验证 Promise 不随本页读取 effect 的清理而取消。**UNVERIFIED**：本轮未执行该跨页面界面复现，不能宣称用户日常路径必然发生。下一轮必须先明确删除/保存的先后语义并补此类测试；本轮仅报告，不修改。

## 8. 对历史审计判断的校正

- “门闩横跨网络”成立，且还包括 body、解析及持久化。
- “所有付费请求全串行”过度泛化：Key 测试不在 gate 内，已测到验证与识别两个 fakeFetch 并存。
- “识别期间所有操作都堵住”不成立：B 照片保存、数据库查询和删餐可完成；本轮也未证明门闩导致 UI 线程冻结。await 等待是操作完成延迟，不等同于帧率卡顿。
- “最多 60 秒”不是硬保证，AbortSignal 不合作或本地 await 卡住都可能延长。
- “取消也释放不了”需要限定：取消本身不直接 unlock，但合作式 abort 使网络 Promise settle 后会立即进入收尾，不必继续等完整超时；非合作式 transport 则不保证。
- “80% 以上墙钟持锁”“典型 5–15 秒”“几十行即可修复”“落盘 <200ms”等没有本轮真机证据；不采纳为实测事实。
- 队列串行有独立的 tail/Hook 边界，缩 gate 不等于开启 2–3 路识别，也不等于提高 A/B 吞吐；本轮不建议顺带并发化识别。

## 9. 可选方案比较

| 方案 | 性能预期 | 并发/Key 删除语义 | 发送、幂等及 delivery_uncertain | 复杂度/回归风险 |
| --- | --- | --- | --- | --- |
| A 保持现状 | 不改善 Key 等待；识别吞吐不变 | 在途 A 先结算再执行删除/替换；现有语义稳定，但删除不是立即撤销 | 原预算/发送边界完整；保守 uncertainty 保留 | 最低；需要如实呈现等待。既有并行验证/删除 API 边界仍需核对 |
| B 只把 callDeepSeekChat 移出 gate | 理论可去除网络等待分量，不提高队列吞吐 | 删除/替换能与旧响应交错，必须定义旧响应是否可入库 | 若把 async Promise 直接 return 出 gate，Promise assimilation 仍会持锁；若发即不管则可能失去发送账本及异常结算，不建议机械搬代码 | 表面小、风险高；本轮没有验证实现 |
| C 明确拆分准入与响应结算 | 预期 Key 写入等待从网络时长变为短准入/安全存储耗时；响应继续等原网络 | 用不可变 key-instance/request token；删除阻止未来发送，已发请求独立结算；旧响应不能暂停/覆盖新 Key 状态 | gate 至少覆盖校验、reserve、startReservedMealRequest 同步 fetch 与事务提交；响应在 gate 外，单次结算和 uncertain 不退款；runner 仍串行 | 中高；需专门回归与界面语义验收，是将来较完整的优化方向 |
| D 保留 gate，用户明确取消识别后再删除 Key | 正常合作式 abort 下可减少剩余网络等待；不能承诺硬上限 | 会改变“删除不取消在途 A”的产品语义，需要明确交互；不应悄悄自动取消 | 沿用现有 abort/uncertainty 保护，不能把已发变 not_sent，也不能自动重试 | 中；需取消、在途计费提示与真机网络验证。仅做等待状态提示更小，但不降低实际耗时 |

所有优化收益均是 **LIKELY/待验证**，没有在本轮实现 B/C/D。C 不需要为了缩 gate 放开队列并发，也不应同时更改 Schema 或退款规则。

## 10. 推荐方案与独立后续计划

最终选择 **DEFER**：当前保留 A；将 C 作为独立候选设计，先补安全契约与证据再决定实施。理由：

1. 已测出 5/15/60 秒模拟等待，但没有真实操作频率、Android SecureStore/网络取消及 UI 完成时间分布，无法按“锁长”直接决定重构优先级。
2. 必要的短锁范围不止一次 Key 读取；reserve/start/commit、已发送异常处理、维护 drain 都必须完整保留。
3. Key 测试已在 gate 外，现存 API 保存/删除竞态提示将来需要代次或实例语义；缩锁会引入更多旧响应/新 Key 交错，不能扩大这个不明确区域。
4. B 等待主要还有独立队列串行边界，缩 gate 的收益集中于 Key 管理等操作，不能承诺识别更快或 UI 更流畅。

独立下一轮如获授权，先完成以下可审阅方案（本轮不实施）：

- 定义删除时刻的线性化点：成功删除应使之前开始、尚未提交的保存操作失效；明确是否允许已发 A 结果完成，而非默认把结果丢弃或重发。
- 定义 request ticket：绑定 jobId、原 key instance、预留 attempt、发送事实；不能在序列化日志中携带 Key。
- 分离准入与 settle：只有在同步 start 以及发送事务 commit 已处理后释放 gate；response Promise 要有异常处理，不能无意被 gate return/await 继续吸收，也不能成为无人结算的 fire-and-forget。
- 旧请求 HTTP 401/402 等不能无条件暂停新 Key；保存/替换及 retest 的操作代次、删除冲突、取消信号须有一致守卫。
- 保持 runner 全局顺序、同 jobId 去重、DB 条件更新、not_sent 一次退款、delivery_uncertain 不自动重放、维护活动生命周期和删餐保护。
- 针对候选 diff 单独跑本报告场景、进程中断/提交失败/晚到结果回放和完整回归，达标后再讨论上线。

## 11. 预期收益及验证方式

C 若正确实现，理论上可移除表 5.1 中 100/5000/15000ms 的“等待 A 响应”分量；不是把 Key 验证本身的网络延迟一并消除。短事务、SecureStore、排队和调度仍有成本；没有本轮证据支持“必然 <200ms”。

验证方法应使用同一批 Deferred fixtures 做前后对照：A response/body/结算暂停时，保存/删除是否在准入完成后即可结束；每个 job 的 fakeFetch 次数、预留与最终账本、旧实例状态、deleted_at/revision 必须与约定一致。单独测量短门闩持有时间和 Key 操作 p50/p95，不用全流程 A 结束时间代替。

Android 独立验证需使用已有测试环境和合成 Key/Mock 服务，不请求真实 DeepSeek；记录设备型号、系统、网络故障、AbortSignal 到 settle 的时差、SecureStore 时间与 UI 完成时间。未授权构建/安装 APK，本轮没有执行这些动作。真实供应商费用、网络传输物理送达、进程被杀后的远端执行仍不能靠客户端取消保证。

## 12. 应新增或固定保留的回归测试

本轮 30 项临时场景可作为下一轮正式回归输入，而不是把当前耗时断言永久固化成产品需求：

- 100ms/5s/15s 成功，60s timeout；标记准入、start、commit、response/body、settle 和 gate 交接。
- 相同 jobId 重复触发与不同 B 入队，明确“照片已保存”和“识别获授权/已发送”的区别；A 正常/失败/取消后 B 的行为。
- 准备阶段、预留后但未 start、同步 start 内、start 后 commit 前、响应后写库前分别取消/删餐/删 Key/替换 Key。
- 每个分支的 fakeFetch 次数、预算、attempt、request outcome；确定未发送只退款一次，可能已发送不得退款或自动重放。
- 删除 Key 对旧已发送 A、待启动 B、旧授权、尚未完成验证/保存的影响；同输入重新保存也要换实例且不复用旧授权。
- 旧 Key 请求迟到 401/402、成功结果、响应解析失败、本地提交失败不能污染新 Key 或重建已删除餐食。
- 取消信号在验证完成后、保存尚未获 gate 时到达；跨页面卸载/重入后 busy 及操作代次保护。
- transport 忽略 abort、response.text 不响应 abort、挂起的 SecureStore/数据库 await；异常 callback 不毒化后继 gate。
- 维护锁先关闭准入、取消、等待 in-flight drain；进程/SQLite 崩溃边界按已有费用保护回放，不能为性能放开自动补发。

尚未做的候选优化测试、UI 跨页面竞态和原生取消测量均为 **UNVERIFIED**，不能以本轮通过数量冒充已验收。

## 13. 执行结果与交付边界

| 检查 | 实际执行结果 |
| --- | --- |
| 临时专项 | 30/30 tests pass，0 fail、0 skip，退出 0；约 272ms 宿主机测试总时长 |
| 现有 Node 全套 `npm test` | 734 total，732 pass，0 fail，2 skip，退出 0 |
| 现有 Jest 全套 `npm run test:ui` | 35/35 suites，355/355 tests，退出 0 |
| `git diff --check` | 开始、过程中、报告交付前通过，退出 0 |
| 原文件完整性 | 852/852 初始文件 SHA-256 相同；无生产代码、现有测试或历史修复改动 |

两项 Node skip 是既有 `P2-1 budget fixture` 和 `FIX2 replay fixture`；本轮没有新增跳过。没有生产代码修改，本轮未重复执行 TypeScript/ESLint/架构/Bundle 等构建检查，也不声称它们在本轮运行过；已有测试验证包含前几批修复的回归。

临时复现工具与命令：

```sh
node --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON /tmp/round3a-key-gate/review.test.mjs
```

- 工具 SHA-256：`e534ea0b296f97261b1e9ffc3274daf1f7ec561238c9287bf207c60d03ce4716`。
- 原始合成结果 `/tmp/round3a-key-gate/results.json`，包含 30 个场景的相对时间、调用次数、job/授权/请求账本/meal/food 快照；未输出实际 Authorization 或真实凭据。
- 结果 SHA-256：`7f1d9a134d4aca47e72c3c31defb55b1ebc44c5539f441c00049619f49712344`。
- 日志 `/tmp/round3a-key-gate/review.log`、`/tmp/round3a-test.log`、`/tmp/round3a-test-ui.log`。临时目录不保证跨会话保存，主要证据及测量边界已记录于本报告；未把临时工具混入生产测试目录。

**DEFER**：确认等待存在，费用安全和并发契约优先；当前不缩锁，候选 C 留给单独授权后的设计/验证。没有调用真实 DeepSeek、使用真实 Key、操作用户照片/数据库、构建或安装 APK、升级版本、提交或推送 Git。本轮到此停止，不自动进入第 3B 批。
