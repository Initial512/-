# 轻食记 M3-B.1 小额真实调用预检

状态为 **BLOCKED，方案待批准**。2026-11-18（Asia/Taipei）复核公开文档。M3-B.0.2 期间真实模型请求 0 次，未配置 Key，供应商账户未访问。

## 请求范围

只批准一个隔离运行窗口与一个操作者。按视觉、食谱顺序执行，最多各发一个 POST。每条槽位在发送前写入数据库外的持久记录并消耗一次，进程退出或费用未知时槽位仍已消耗。批次串行，首笔完成账单核对并通过自动停止检查后才允许第二笔。禁用 SDK、HTTP、Worker 和运维脚本的自动重试、重定向及崩溃续跑。未来实作需离线证明这套限制才可接入真实网络。

| 槽位 | 固定请求 |
|---|---|
| 视觉 | 自制 512 × 512 JPEG，手绘一盘米饭、青菜和豆腐，无 EXIF、人物或用户数据。仅一张内联 Base64 图片，`food-portion-v8`，`max_tokens=2048`，省略 `response_format` |
| 食谱 | 合成问题「有豆腐和青菜，想做一份简单便当，有哪些轻食方案？」空历史，`recipe-recommend-v3`、当前固定目录，`max_tokens=700`，`response_format=json_object` |

两条均为 `m3b1-probe-v1`，按现有 `v1` 请求合约和固定 Prompt bundle 生成，以 `POST /chat/completions`、`model=deepseek-flash`、`stream=false`、`thinking.type=disabled` 发送。禁用历史串接、工具、外部图片 URL、文件上传、搜索与其他附加计费功能。批准前冻结两个 JSON 请求的 SHA-256、图片 SHA-256、Prompt bundle 摘要及候选价格版本 `dsflash-doc-20261118-usd-nano-peak-v1`，断言字节与批准版本一致。官方价格页将 `deepseek-flash` 指向 DeepSeek-V4.1-Flash-1017，别名可能更新。DeepSeek-V4-Pro-0813 走另一模型且不支持视觉。执行前如文档或请求合约变化，停止并重新评审。[官方价格](https://api-docs.deepseek.com/quick_start/pricing/) · [视觉](https://api-docs.deepseek.com/guides/vision/) · [Chat Completions](https://api-docs.deepseek.com/api/create-chat-completion/)

## 保守预留与供应商余额

币种固定 **USD**。Flash 每百万 Token 的 USD 费率为：

| 时段 | 输入缓存命中 | 输入缓存未命中 | 输出 |
|---|---:|---:|---:|
| 高峰 | 0.006 | 0.30 | 1.20 |
| 空闲 | 0.003 | 0.15 | 0.60 |

高峰为台北时间周一至周五 09:00–12:00 和 14:00–18:00，排除中国法定节假日。预留一律用高峰费率并假定输入全未命中。中文官方价格另列 CNY 高峰 0.04／2／8，空闲 0.02／1／4。发现非 USD 余额即停止并重新审批币种和定价。[USD 定价](https://api-docs.deepseek.com/quick_start/pricing/) · [CNY 定价](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)

| 请求 | 按 1,048,576 输入 Token 的规划金额 | 保守预留 |
|---|---:|---:|
| 视觉 | $0.3170304 | **$0.32** |
| 食谱 | $0.3154128 | **$0.32** |
| 两笔合计 | $0.6324432 | **$0.64** |

官方列出模型 1M 上下文、每张图片最多 1024 个图片 Token，`max_tokens` 限制输出。规划把 1M 向上取为 1,048,576 个输入 Token，再另加输出。完整计费输入仍含系统 Prompt、目录、few-shot、用户消息、图片包装和线上聊天模板。按上下文规划及离线计数只用于预留，完整输入上界和异常响应计费仍待验证。上述金额是应用的审批与预留阈值。供应商账单硬上限需要单独证据。[视觉 Token](https://api-docs.deepseek.com/guides/vision/) · [Token 用量](https://api-docs.deepseek.com/quick_start/token_usage/) · [输出限制](https://api-docs.deepseek.com/api/create-chat-completion/)

使用单独的供应商账户，专用于本批次，所有可用余额（赠送加充值）必须为 **USD $0.64 至 $0.70**，第二笔发送前余额至少 $0.32。关闭自动充值、备用支付、后付费与其他 Key 或工作负载。操作者在控制台确认账户与付款设置，并验证供应商存在能把承担额限制在 **USD $0.70** 的账户级硬限额，或取得明确的余额耗尽、在途请求与超额计费规则证明。最低充值额、自动扣款或负余额行为若无法满足或证实则停止。当前实际余额、币种、控制台硬限额和充值规则均未核对。余额查询及 402 文档只提供余额与余额不足时的行为说明。[官方余额接口](https://api-docs.deepseek.com/api/get-user-balance/) · [计费规则](https://api-docs.deepseek.com/quick_start/pricing/) · [错误码](https://api-docs.deepseek.com/quick_start/error_codes/)

## 账单核对与自动停止

1. 在批准窗口开启前、首笔后、次笔前及结束时记录控制台余额和 `GET /user/balance` 的 `is_available`、币种、`total_balance`、`granted_balance`、`topped_up_balance`。余额查询是单独的只读检查，限四次并纳入批准窗口。使用十进制定点计算 USD，确认账户无其他活动及余额数据时效。
2. 每次发送前核验部署门禁、请求摘要、批准时间窗、账户余额和槽位。记录本地 operation/attempt ID、UTC 时间、模型、价格版本和输入摘要。响应记录 DeepSeek completion ID、可用的供应商请求号、返回的模型版本或标识、HTTP 状态、`finish_reason`、原始 `usage` 及分项用量。按 `(hit × hit_rate + miss × miss_rate + completion × output_rate) / 1,000,000` 算预期费用，用供应商实际计价时段与账单逐笔核对。验证 `hit + miss = prompt_tokens`、`prompt_tokens + completion_tokens = total_tokens`，并检查输出未越过请求额度。控制台的舍入或延迟须按供应商证据解释，并核对余额差。余额差单独不足以确认某笔。 [Chat Completions 用量](https://api-docs.deepseek.com/api/create-chat-completion/) · [供应商扣款规则](https://api-docs.deepseek.com/quick_start/pricing/)
3. 以下任一条件触发时锁定两条槽位、停派发并关闭专用出口：余额越界、余额不可用、模型或价格变更、请求摘要不符、计费账单无法归因、账单与 usage 不符或延迟、用量越界、响应结构异常、非成功 HTTP、超时、断线、进程崩溃、到达两次 POST、到达批准窗口末尾。能确认费用的失败照实记账。发送后费用不确定、缺失 usage、账单无法确认或无法证明发送未发生时，保留全额预留与 `unknown`，待供应商证据后追加更正。人工核对先于任何新的探针审批。
4. 启动前由操作者确认隔离测试环境只有一次性客户端可使用专用 Key。经审批创建 Key，直接写入服务 UID 独占、只读挂载的临时文件，权限 0400，存于受限内存文件系统。禁止进入 Git、镜像、日志、环境转储、聊天、Android 和备份。结束或停机后立即在供应商控制台撤销 Key，核对已撤销，从容器和宿主卸载并删除文件，终止持有 Key 的进程。仅保留无凭据的账单证据和撤销记录。

## 明确审批

M3-B.1 需新的用户书面批准，注明两条请求摘要、USD 预留及供应商硬限额、窗口与负责人。执行前还需完成一次性客户端与外部计数的 Fake Provider 验证，核实供应商账户和账单能力，评审真实 transport 的启用改动。余额、硬限额、异常计费、完整线上 Token 上界、账单延迟以及真实视觉和食谱结果均为 **UNVERIFIED**。
