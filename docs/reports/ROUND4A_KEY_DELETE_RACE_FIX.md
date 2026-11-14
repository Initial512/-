# 第 4A 批：SEC-01 Key 删除/保存竞态修复

日期：2026-11-14。最终状态：**FIXED**（应用层状态一致性修复及本地自动化验收完成；Android 真机行为尚未验证）。

## 1. Git、版本与工作区保护

- 当前 HEAD：`95cf99d7b75d2e77ffa8e83d091681e63d7dba5b`，与历史审计 HEAD 相同。
- 实际版本读取 `health-ai-app/package.json`：`0.3.27` / `androidVersionCode: 43`；版本与构建配置未修改。
- 开始时执行 `git status --short`、`git rev-parse HEAD`、`git diff --check`，最后一项退出码 0。此前 18 个已跟踪修改、19 个未跟踪文件均保留，包括 1A～2B 修复及 3A～3C 报告和测量数据。
- 开始时对 857 个已跟踪/未忽略文件建立 SHA-256 快照 `/tmp/round4a-baseline.json`。最终其中 853 个完全不变；变化的 4 个已有文件为本轮的 `keySetup.ts`、`keyAndMaintenance.ts`、`keyNotice.ts` 和 `ui/ai-key-confirmations.test.tsx`。另新增有效性守卫、并发测试和本报告。
- 没有 reset、clean、stash、提交、推送、APK 构建/安装或版本升级；未操作真实用户 Key、数据库、照片或健康档案。

## 2. 修改前的正式失败测试

先新增正式测试 `health-ai-app/__tests__/key-setup-race.test.ts:50`，此时未修改生产代码。使用生产 `confirmKeySetup` / `deleteApiKey`、临时 SQLite、内存 SecretStorage 和 Deferred fakeFetch。

运行目录 `health-ai-app`，命令：

```sh
node --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON __tests__/key-setup-race.test.ts
```

实际结果：**退出码 1；1 项失败，0 项通过**。

```text
启动已同意的 Key 验证 → fakeFetch 等待
deleteApiKey 完成 → SecureStore 为 0 项
释放成功响应 → 旧 confirmKeySetup 完成
断言 late verification must not restore deleted credentials
实际 3 !== 预期 0
```

三项分别是凭据、Key instance 和 verified 标记。确认 SEC-01 在当前工作区仍然存在，而非仅引用旧报告。

边界复查还发现：仅在删除开始时推进代次，会漏掉“SecureStore 删除等待期间才启动的验证”。先补正式测试 `key-setup-race.test.ts:361`，单项运行得到 **退出码 1，实际 verified / 预期 superseded**，再补删除结束时的失效边界。该中间实现没有作为最终结果交付。

## 3. UI 可达性与生命周期验证

真实页面位于 `src/features/me/AiKeyScreen.tsx`，不是任务描述中的 `features/ai` 目录。

**CONFIRMED：**

- 页面 `agree` 使用组件本地 `busy`；替换/删除按钮受 busy 限制，确认框的取消按钮及 `onRequestClose` 在 busy 时不能关闭。
- `AppRouter.tsx:80` 将页面作为当前路由渲染；页面重建会重新初始化本地 busy。
- 验证调用没有传入页面生命周期 AbortSignal；已有读取状态 effect 的 active 清理不取消已同意的 Key 验证。组件卸载本身不会撤销验证 Promise。
- 新增真实组件测试：点击替换、输入合成 Key、同意验证；确认忙碌时取消和 requestClose 无效；外部强制卸载并重新挂载页面后，删除可以完成；旧验证成功返回为 `superseded`，SecureStore 仍为空，fakeFetch 总共 1 次。
- 另一个保持挂载的组件测试通过应用 API 删除，验证返回后页面显示“Key 操作已失效，测试结果未保存。请重新读取当前状态。”，不显示“测试成功，Key 已保存”。沿用既有 reload/onChanged 刷新机制。

**边界：**强制卸载/重挂载是生命周期模拟，不是证明普通用户能穿过 busy 原生 Modal 点击返回。尚未在 Android 上复现正常导航、Activity 重建或后台恢复触发该交错；不能将其报告为日常 UI 必然可达。应用 API 的失败复现独立成立，修复不依赖同页 busy。

## 4. 根因与原有安全边界

调用链：

```text
AiKeyScreen：用户同意
  → confirmKeySetup / retestSavedKey
    → exclusive：本进程同时只允许一个验证操作
    → 读取现有状态
    → testDeepSeekKey / callDeepSeekChat：验证 HTTP 在 Key gate 外
    → withKeyGate：暂停标记、SecureStore 保存/实例、verified 标记、解除暂停

deleteApiKey
  → withKeyGate：持久暂停 → SecureStore remove → 清理临时暂停
```

原来的 gate 只能串行化已进入它的工作，不能使尚在网络等待中的验证失效。保存分支没有删除代次检查，沿用验证开始前读取的 `existing`；临时失败的首次保存分支也会写回未验证 Key。重测成功原有“Key 文本相同”检查不足以表达删除边界，重测确定失败写暂停的分支原来还在 gate 外。

SecureStore 原有 `save` 会先发布 pending、清 verified、写 Key、发布随机实例；`remove` 先 pending，再清 Key/verified/instance。本轮没有改变这些格式和顺序。

## 5. 最小修复与并发语义

新增进程内代次守卫 `keySetupValidity.ts`，与本进程全局 Key gate / exclusive 的作用域一致。使用同一 SecureStore 的 AppDeps/适配器重建也不能绕过它。计数不含凭据，不写 SQLite 或 SecureStore。

1. 确认设置或重测在第一个异步读取前捕获当前代次。
2. `deleteApiKey` 取得现有 gate 后，在删除开始时推进代次，并在 `finally` 退出前再次推进。前者使既有操作失效；后者覆盖删除等待期间启动的操作，成功和失败均生效。
3. 验证发 HTTP 前在联网检查返回后检查有效性，防止已失效操作继续发送。
4. 验证返回后检查代次；成功保存、首次暂时失败保存、重测成功和重测确定失败写暂停，都在原有 gate 内、任何写入之前再次检查代次及 AbortSignal。
5. 失效返回独立的 `superseded`，不写凭据、不 markVerified、不修改暂停、不授予费用预算。UI 使用与其一致的提示。

**明确的顺序：**

| 顺序 | 最终语义 |
| --- | --- |
| 保存提交先取得 gate，删除后取得 | 保存先完成，随后删除清空凭据；旧保存不能越过删除回写 |
| 删除先取得 gate，旧验证后提交 | 旧提交代次失效，返回 superseded |
| 验证在删除等待 SecureStore 期间启动 | 删除退出时再次失效，不能随后保存 |
| 删除失败或部分完成 | 旧操作仍失效；不伪装删除成功；保留已有暂停/存储失败语义，用户可重试 |
| 删除后重新明确设置，旧验证已退出 | 新操作捕获新代次，正常验证保存 |
| 旧验证仍未退出时并发设置新 Key | **保留现有 busy**；不发送第二次验证。旧流程退出后须明确重试，不自动排队或补发 |
| 删除后同一 Key 文本重新明确保存 | 正常建立新实例；不复用旧实例及其授权 |
| API AbortSignal 在提交前已中止 | 不提交；原有请求前取消仍保留 rejected/cancelled 契约；晚成功或等 gate 时取消返回 superseded |

保持“同时一个验证”意味着没有两个被接受的旧/新验证相互覆盖的窗口；专项明确测试并发新操作为 busy，再显式重新设置，而不是悄悄引入并行验证。若 transport 不合作、旧验证一直不 settle，busy 仍可能持续，这是既有等待行为，本轮没有优化。

代次最后检查是提交的准入点；取得 gate 并开始写入后的操作仍按原有提交/失败恢复流程结束。没有新增中途回滚或承诺任意时刻 AbortSignal 都能撤销已发 HTTP。

## 6. 修改文件与行号

下列路径相对仓库根目录，行号为本轮最终源码：

| 文件 | 位置 | 修改 |
| --- | --- | --- |
| `health-ai-app/src/application/keySetupValidity.ts` | 1–10 | 新增进程内代次，无持久格式变化 |
| `health-ai-app/src/application/keyAndMaintenance.ts` | 20、22–36 | gate 内删除开始/退出均失效旧操作 |
| `health-ai-app/src/application/keySetup.ts` | 37、74–77、103–113、143–148、160–184 | 失效结果；请求前及各写入前有效性检查；重测确定失败纳入原 gate |
| `health-ai-app/src/features/me/keyNotice.ts` | 21–22 | 失效结果提示 |
| `health-ai-app/__tests__/key-setup-race.test.ts` | 1–394 | 新增 32 项并发/账本回归测试 |
| `health-ai-app/__tests__/ui/ai-key-confirmations.test.tsx` | 120–179 | 新增 2 项真实组件测试 |
| `docs/reports/ROUND4A_KEY_DELETE_RACE_FIX.md` | 本文件 | 交付报告 |

`keyGate.ts`、`jobRunner.ts`、DeepSeek client、SecureStore 实现、Schema、请求预留/发送事务均未修改。AiKeyScreen 本体没有修改，也未新增费用、授权或 Diff 弹窗。

## 7. 修复前后行为

| 情形 | 修复前 | 修复后 |
| --- | --- | --- |
| 删除后旧验证成功 | 可保存并恢复 verified | superseded，三项安全存储均空 |
| 首次验证暂时失败，删除后迟到 | 可保存未验证 Key 并写暂停 | 不保存、不改暂停 |
| 重测返回确定认证失败，与删除交错 | 可能在删除后重新写 auth 暂停 | 写入在 gate 内受代次保护 |
| 删除期间才开始验证 | 没有覆盖删除区间的失效边界 | 删除退出时统一失效 |
| 正常验证/替换失败/同 Key 保存 | 既有业务规则 | 保持；失败不覆盖有效凭据，同 Key 保存更新实例 |
| 删除期间有已发送识别请求 | 等现有识别 gate 结算后删除 | 保持；不取消既有结算、不返还不确定请求预算 |

## 8. 并发专项与异步顺序测试

正式应用层测试采用 Deferred 和真实临时 SQLite；超时使用 Node 模拟定时器，不真实等待 30 秒。32 项新增测试与原有 `keySetup.test.ts` 22 项合计 **54/54 通过**（退出码 0）。组件文件 **7/7 通过**，其中本轮新增 2 项。

| 测试族 | 执行结果 |
| --- | --- |
| 原始“删除完成 → 旧成功回写” | 修复前失败；最终通过 |
| 首次设置/替换，迟到成功、401、500、网络异常 | 8 个组合均 superseded，存储为空、暂停为空 |
| 旧验证与并发新设置 | 新设置 busy，只有旧验证一次 fakeFetch；旧退出后新设置正常；无自动补发 |
| 正常新 Key 保存、同 Key 再保存、先保存后删除、先删除后保存 | 均通过，同 Key 的实例确实更新 |
| 重测迟到成功、auth、server | 不恢复 verified，不写过期暂停 |
| 成功已准备提交，但删除排在 gate 前面 | gate 内复核阻止回写 |
| 首次 server 失败/重测 auth 失败已准备提交，删除排前面 | 均不会越过删除写暂停/存储 |
| 删除完全失败/部分存储删除失败 | 旧成功均失效；失败可见、保持暂停；重试删除可完成 |
| transport 已发送，取消后仍返回成功 | 不保存；调用数仍为 1，不宣称 HTTP 未发送 |
| 验证成功等 gate 时取消 | 不提交 |
| 重建 SecureStore adapter 后删除 | 旧操作仍失效 |
| 联网检查挂起期间删除 | 验证 fakeFetch 为 0 |
| 设置/重测 timeout 在删除后返回 | 均不写回未验证状态 |
| 删除等待期间启动验证，删除成功/失败退出 | 均 superseded，覆盖双边界 |
| 识别已在途：成功/网络异常/超时后删除 | 结算保留且只调用一次，后续队列不再用旧 Key 发送 |
| 识别尚在 prepareImage 时删除 | fakeFetch 为 0，账本无预留行，预算未扣 |
| 删除后明确验证新 Key，运行旧授权队列 | 只产生两次明确验证，零识别请求；不继承旧实例授权 |
| UI busy、外部卸载重进删除、挂载页面失效提示 | 真实组件断言通过；不冒称真机普通跨页已复现 |

专项命令：

```sh
node --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON __tests__/key-setup-race.test.ts __tests__/keySetup.test.ts
npm run test:ui -- --runTestsByPath __tests__/ui/ai-key-confirmations.test.tsx
```

## 9. 凭据、实例、授权与请求账本

**MEASURED（本地 Mock/SQLite，不是远端收费实测）：**

- 删除成功后检查 `SecretStorage.dump()` 为空；Key、verified 标记、instance 原始项均不存在，`verifiedAt/verifiedInstance` 均 null，页面状态 none。
- 替换认证失败前后原始 SecureStore Map 完全相同，包含原 instance 与时间戳。相同 Key 明确再次保存会生成不同实例。
- Key 验证本身没有写 `job_request_attempts` 或给历史照片补授权。
- 两个已授权餐食场景：A 已发送、B 排队。删除先等待 A 结算；A 成功时唯一 ledger 为 succeeded，授权 granted，原 3 次预算剩 2；A 网络/超时则唯一 ledger 为 delivery_uncertain、授权 delivery_uncertain、剩 2，不退款。
- B 的授权仍保留原实例及 3 次预算，未预留或发送。删除后重复 automatic run 不增加 fakeFetch；新 Key 验证成功也不把 B 的旧授权转到新实例。
- A 成功时餐食仍 completed，食物行仍为 1；删除 Key 不清除已完成识别结果。
- 网络失败、超时并未误标为 not_sent；已经调用 HTTP 的取消也仍记录为已调用一次。
- 测试检查内存日志不包含合成凭据原文，并使用既有泄露扫描检查数据库；已有“Key 不进日志和数据库”测试继续通过。未读取真实 Key。

## 10. 重复请求风险与兼容性

**CONFIRMED：**没有新增自动请求、重试、任务并发或预算转移。验证仍须既有用户同意，且全局 exclusive 保持；失效结果不是重试指令。每个识别场景 fakeFetch 为 1 次，预发送删除场景为 0 次；明确的旧验证/新验证为各 1 次。

Key gate 原有范围不变，删除仍可能等待已经发出的识别请求及其持久化。请求幂等、FIFO、发送事务、预算、超时和 delivery_uncertain 的生产实现均未改动。未声称取消远端收费，也未用假响应证明供应商是否收费。

没有数据库迁移、Key 存储格式变化或历史目标/食物/照片修改。代次只保护本 JS 进程的异步回调；进程终止后旧 Promise 不再运行，因此不需要为本问题持久化代次。跨进程写入不是当前进程内 gate 的保证范围。

## 11. 第 1A～3C 批保持情况

| 批次 | 本轮结果 |
| --- | --- |
| 1A 健康档案 | 所有既有变更逐文件 hash 不变；Node/Jest 全量回归通过 |
| 1B 酒精过滤 | 规则与测试 hash 不变；全量回归通过 |
| 1C 食谱一致性 | 数据/override/结构化规则、扫描与报告不变；全量回归通过。原报告 PARTIAL 的未核实来源不因此升级为 FIXED |
| 2A 图片资源 | 展示和测试 hash 不变；五图、回退等既有测试包含在 Jest 全量通过中 |
| 2B Android 权限 | 配置及检查 hash 不变，Node 全量包含配置回归。仍为 CONFIG_FIXED / RELEASE_MANIFEST_UNVERIFIED，本轮没有构建或验证最终 APK |
| 3A | 原报告和测试材料保留；本轮只修复其中 SEC-01，不实施门闩缩锁建议 |
| 3B | SQL 查询、配置、调查报告及数据不变；结果快照 SQL 优化候选继续保留，未实施 |
| 3C | UI/动画、资源和调查报告/数据不变，继续保留真机测量边界 |

## 12. 完整自动化检查记录

环境：macOS / Node `v24.22.1`；项目已有 Node SQLite、Jest/React Native 测试适配器。先审查脚本：Node/Jest 使用临时数据与注入 fakeFetch；架构与密钥扫描只检查项目文件；Bundle 审计使用离线生产 Metro export 到临时目录并清理，不构建 APK，不访问应用用户数据。

最终生产代码确定后重新完整执行，所有退出码如下：

| 检查 | 命令 | 实际结果 | 退出码 |
| --- | --- | --- | --- |
| TypeScript | `npm run typecheck` | 通过 | 0 |
| ESLint | `npm run lint` | 通过 | 0 |
| Node 完整测试 | `npm test` | 766 总项：764 通过、0 失败、2 既有跳过；16 suites | 0 |
| Jest 完整测试 | `npm run test:ui` | 357/357，通过 35/35 suites | 0 |
| 架构审计 | `npm run audit` | Features/Persistence 边界及生产替换通过 | 0 |
| 密钥扫描 | `npm run scan:secrets` | 扫描 425 文件，未发现疑似真实 DeepSeek Key | 0 |
| 生产 Bundle | `npm run audit:bundle` | 2,917,618 bytes；四个生产替换、无内部诊断泄漏检查通过 | 0 |
| 差异格式 | `git diff --check` | 开始、实施中与报告交付时均通过 | 0 |

Node 的两项既有 skip 是 `P2-1 budget fixture` 与 `FIX2 replay fixture`，对应外层实际模式测试通过；不是本轮新增跳过。新增 32 项 Node 测试和 2 项 UI 测试全部实际运行。

最终日志在本机 `/tmp/round4a-checks/`（`results.json` 及逐项 `.log`），专项日志 `/tmp/round4a-target-node.log`、`/tmp/round4a-target-ui.log`。这些临时路径不保证长期留存，核心结果已记录于本报告。

如实记录执行过程：最初预期失败的 SEC-01 测试及后续删除区间测试均先红后绿。UI 测试编写时曾因使用本项目 RNTL 不支持的 UNSAFE 查询、Jest 动态 import 配置而失败；已改用实际 host 事件与静态 import，没有修改生产组件以迁就测试。第一次 TypeScript 也捕获该错误查询。两个早期日志包装命令误用了 zsh 只读变量 status，已改名并以最终退出码重跑。第一个完整检查通过后，因补上删除结束边界，再次执行了本表全部检查；表内是最终实现结果，无隐藏失败或伪造通过项。

## 13. Android 仍需验证

1. Release 真机上以专用测试凭据/隔离环境验证：正常保存、替换失败、同 Key 实例更新、删除失败重试、页面或 Activity 重建后的状态刷新。
2. 验证原生 Modal busy 时系统返回键、手势、前后台及页面恢复路径；当前只证明组件行为和外部强制 remount，不证明正常用户路径会发生竞态。
3. 在受控 transport 下延迟验证，完成删除后释放响应，核对 SecureStore 三项及 UI 均不复活；若旧请求未 settle，新设置仍 busy，旧退出后明确重试可用。
4. 在途识别后删除仍应先结算原请求；排队任务不再用已删除 Key 新发送；网络断开时保留 delivery_uncertain，已完成餐食不被清除。
5. 原生 SecureStore 部分写/删失败和进程终止恢复只能通过后续隔离真机验证补证；本轮故障注入不能代替 Android Keystore 或远端收费测试。

本轮未连接真实 DeepSeek，未使用真实 API Key，未构建/安装 APK。真机待验证不被写成已通过。

## 14. 最终状态

**FIXED。**删除在现有 gate 内的开始与结束使旧验证失效；所有相关状态写入在提交前复核，迟到成功或失败均不能把已删除 Key/verified 写回，也不能恢复过期暂停状态。删除期间新启动的旧操作、失败删除、适配器重建及等 gate 的提交均有正式回归覆盖。

保留现有单验证 busy、请求费用保护、队列 FIFO 和已发请求结算语义。1A～3C 历史修改与结论保持；SQL、渲染、动画与 Key gate 性能候选未实施。本轮完成后停止，不自动进入下一批。
