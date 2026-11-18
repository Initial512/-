# 轻食记 M3-B.1 真实 DeepSeek 探针执行前预检

2026-11-18（Asia/Taipei）。**离线技术预检通过。第一笔真实探针仍为 BLOCKED，单独批准费用与次数后也不能立即启动。** 供应商账户硬限额、余额与逐笔扣费核对仍待证实，真实传输及其部署也需另行审核。本次向 DeepSeek 发送的推理和账户余额请求均为 **0 次**。

## 技术检查

| 检查 | 结果 |
|---|---|
| Worker 恢复门禁与停止开关 | PASS。复核 `0006` 的宿主 epoch、PostgreSQL 实例身份、审核位和停派发开关。探针验证启动及每次发送边界，先持久化预留，再用既有 `Queue.check_dispatch()` 重查。实测撤下 epoch 或关闭派发后，已写入槽位仍为已消耗，Fake POST 为 0 |
| 预算账本 | PASS。既有 Worker 按原价格版本预留和结算，未知费用继续占用原预留。候选 DeepSeek 价格仍未获派发批准，完整输入上界缺失时 `reserve_candidate()` 返回空。探针使用独立模拟预留和费用日志 |
| 两次串行调用 | PASS。视觉先执行，等待按 completion ID 归属的费用证据并核对 usage、金额、前后余额，再检查下一笔。已验证实际交给 Fake Transport 的字节、固定请求参数和顺序 |
| 首次异常及响应丢失 | PASS。首笔重定向、HTTP 402/500、超时、断线、缺 usage 均停止，Fake POST 最多一次，已保留预留。能核对费用的截断响应照实记录，不发第二笔。模拟实际扣费超预留也照实记账并停止 |
| 余额、费用及窗口异常 | PASS。余额不足、超过 $0.70、非 USD、不可用、账单价格不符、余额扣减不符或两笔之间余额变化均阻断。窗口到期后停止后续余额读取及派发 |
| 崩溃与重复启动 | PASS。独立 Python 进程在持久化槽位后、POST 前退出，以及首笔 Fake POST 后、结算前退出。另一个进程用同一目录重启时均执行 0 次 POST。并发启动、完成后重启、残缺日志也无法重复领取 |
| 真实传输门禁 | PASS。Worker 仍默认 Fake Provider，Settings 只允许 mock 且 `allow_real_ai=False`，现有 `LIVE_NETWORK_APPROVED=False`。探针只接受现有具体 `FakeHTTPTransport` 类，无读取 Key、网络客户端或真实执行入口 |

一次性客户端在预先创建的宿主私有目录中以独占创建方式打开固定文件 `m3b1-probe-v1.jsonl`，同步目录后再开始预检。每笔先追加 `reserved` 并 fsync 文件，随后才可能调用 Fake Transport。持久计数按已写入的 `reserved` 记录计算，最多两笔。异常退出时，已预留且缺少 `settled` 的槽位视为费用未知。日志存在即拒绝重开，即使为空、部分写入或已完成。日志只含版本、请求指纹、时间、允许的用量字段、费用和状态，保存 completion ID 摘要。

覆盖范围是多个进程使用同一持久目录。真实部署前必须验证目录绑定独立持久卷、实例共享该路径、数据库恢复排除该目录，并禁止删除、替换或回滚日志。另换路径或回退宿主卷可破坏持久性，仍需在部署上阻止。故障注入覆盖进程退出及重新启动，整机断电或宿主存储回退未实测。

## 冻结的合成请求

两条均使用 `m3b1-probe-v1`，固定 `deepseek-flash`、`POST /chat/completions`、`stream=false`、关闭 thinking、不启用工具。官方将该别名指向 **DeepSeek-V4.1-Flash-1017**。别名可随服务升级变动，公开请求合约未提供此版本的不可变模型 ID。启动前若官方版本或价格有变化，重新冻结并评审。[模型与 USD 价格](https://api-docs.deepseek.com/quick_start/pricing/) · [Chat Completions](https://api-docs.deepseek.com/api/create-chat-completion/)

| 请求 | Prompt 版本／输出额度 | 字节 | UTF-8 请求体 SHA-256 |
|---|---|---:|---|
| 视觉 | `food-portion-v8`／2048 | 51,315 | `f1f824f57b1ab69b8c8070976ab0927447b5ae632bdd6af38e6264c94703ac0a` |
| 食谱 | `recipe-recommend-v3`／700 | 33,347 | `2bf1a39fb76f0d507293a15e7af6427bc21e91356df6f35e6223b516d4da8f38` |

- 视觉只附一张 512 × 512 自绘 JPEG，内容为米饭、青菜和豆腐，无 EXIF，无外部图片引用，省略 `response_format`。图片 SHA-256 为 `77cba7b71ddc190be16a27ddca5476b33a3e7bc29ac70901914c9a2f0dccf19d`。[合成图片](../../backend/ops/m3b1/synthetic-meal.jpg)
- 食谱问题为「有豆腐和青菜，想做一份简单便当，有哪些轻食方案？」，使用空历史、固定食谱目录和 `json_object`。
- Prompt bundle SHA-256 为 `47b8a1366880c9b4307ee56200ff8ae990d29a192b254a2cdd6e7c38115fe141`。冻结清单 SHA-256 为 `220ef4a80feda0401466e25639c310216c5e28a336862394c05475e1b4ae4530`。[冻结清单](../../backend/ops/m3b1/manifest.json)

## 官方价格和需要批准的费用

2026-11-18 复核公开定价。每百万 Token 按「缓存命中输入／未命中输入／输出」排序。USD 高峰为 **0.006／0.30／1.20**，空闲为 **0.003／0.15／0.60**。CNY 高峰为 **0.04／2／8**，空闲为 **0.02／1／4**。公开条款说明先扣赠送余额，余额不足文档列出 402。公开接口返回余额和币种，未找到能证明单 Key 或账户在途请求硬性扣费上限的公开承诺。[USD 官方定价](https://api-docs.deepseek.com/quick_start/pricing/) · [CNY 官方定价](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) · [余额接口](https://api-docs.deepseek.com/api/get-user-balance/) · [错误码](https://api-docs.deepseek.com/quick_start/error_codes/)

审批单需写明 **USD $0.32 每笔、$0.64 总预留、最多两笔 POST**，仅一次视觉及一次食谱，第一笔对账与安全检查通过后才可进行第二笔。还需明确 **USD $0.70 的供应商承担额上限**、前置余额 $0.64 至 $0.70、次笔前余额至少 $0.32、最多四次只读余额检查、两份请求摘要、运行窗口及负责人。

$0.32 按高峰、全未命中、规划输入 1,048,576 Token 加各自输出额度向上取整，视觉与食谱规划值分别为 $0.3170304 和 $0.3154128。图片上限 1024 Token 及 `max_tokens` 有公开说明，完整输入与上游计费的可信上限仍未证实。预留仅作为应用审批和停止阈值。模拟测试已验证扣费超阈值发生时能记录并停机，无法由此推断供应商不会超扣。[视觉 Token](https://api-docs.deepseek.com/guides/vision/) · [Token 用量](https://api-docs.deepseek.com/quick_start/token_usage/) · [探针方案](M3-B1-probe-plan.md)

## DeepSeek 控制台人工核对清单

仅需记录脱敏的金额、币种、设置状态和政策依据。无需提交 Key、账户密码、完整账户标识或支付凭据。

- [ ] 专用账户的结算币种为 USD。总余额、赠送余额和充值余额能相互核对，初始可用余额在 $0.64 至 $0.70，账户无其他 Key 或并发工作负载。
- [ ] 核对最低充值额、自动充值、后付费、备用支付、负余额与欠费规则。验证账户级硬限额确能把承担额限制在 $0.70 内，或取得供应商关于余额耗尽、在途请求与超额计费的明确证明。用量告警或 402 不足以代替此验证。
- [ ] 核对用量报表的粒度、可用的逐笔请求标识、价格生效时点、时区、入账延迟、金额精度和舍入。Fake 客户端当前要求账单、usage 和余额变动精确相符。若实际精度不足，需要另审对账逻辑和证据，保留未知费用。
- [ ] 确认超时、断线、错误响应可能如何计费，以及能否由供应商证明该笔费用。查不到时保留预留与未知状态，禁止重试。
- [ ] 审核一次性 Key 的专用范围、受限临时挂载、停止时撤销和销毁，及唯一持久目录、网络出口和停止动作。仅在真实调用另行获批后配置。

## 验证与工作区保护

- 新增 26 个探针测试用例。全套 PostgreSQL 回归 241 通过、0 跳过（16.22 秒），SQLite 回归 234 通过、7 项 PostgreSQL 专属跳过（13.35 秒），各有 6 条既有依赖警告。Ruff 格式和静态检查通过。PostgreSQL 使用新初始化的本机 17.4 实例和私有 Unix socket，回归后已停止。Fake HTTP 测试覆盖真实进程两处退出，子进程禁止 socket 连接与 DNS 查询。
- 复核 Git HEAD 为 `a8794cea6c2dff1a411e77c111db788de0b392a2`。阶段开始已存在的 1,043 个 App、后端和迁移文档文件按字节摘要复核一致。仅新增 `backend/ops/m3b1/{probe.py,manifest.json,synthetic-meal.jpg}`、`backend/tests/test_m3b1_probe.py` 和本报告。未提交或推送。
- 两份既有本地源码快照均通过整体 SHA-256 和成员摘要校验。M2-B2 为 1,043 文件，M3-A 为 1,079 文件。未解压覆盖工作区、更新快照或接入既有数据库卷。历史 unknown 账目未读取、修改或释放。

## BLOCKED 与 UNVERIFIED

- **BLOCKED 第一笔真实探针。** 需上述账户核对、逐笔扣费证据流程、专用持久目录及受审真实传输、书面批准金额与次数。当前客户端只有 Fake 路径，真实开关继续关闭。
- **UNVERIFIED 供应商实况。** 实际账户币种和余额、硬限额、最低充值与透支规则、完整线上 Token 上界、异常响应计费、逐笔归属、计价时点与舍入、真实响应与费用。
- **UNVERIFIED 真实部署。** 一次性探针尚未部署到 ECS，宿主持久卷断电及回退、真实出口和 Key 撤销未执行。上一阶段的 Worker 恢复验收继续适用。本阶段以本机隔离回归验证探针。
