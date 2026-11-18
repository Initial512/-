# M3-B.0.1：Provider 合约修正与真实调用安全准入

验收日期：2026-11-18（Asia/Taipei，UTC+8）。范围：针对性修复、离线测试和非付费准入评估。**真实 DeepSeek 请求 0 次，真实邮件/短信 0 条。真实调用仍默认关闭，没有填入真实 Key，没有进入 M3-B.1 或 M4。**

## 0. 结论

| 项目 | 状态 | 说明 |
|---|---|---|
| 视觉 JSON 模式核对 | PASS（代码早已正确，报告描述有误） | M3-B.0 源码**没有**无条件发送 `response_format`；视觉不发送，食谱发送 `json_object`。M3-B0 报告 §3 的写法与源码不一致，本报告更正 |
| 请求体黄金对照（字节级） | PASS | 6 个用例，服务器发出的字节与原客户端 `JSON.stringify(build*RequestBody())` 完全一致；含 jsonMode=true 差异检查 |
| 空白/非法 JSON/length/异常 usage | PASS | 视觉 10 种响应变体及原有食谱/通用用例 |
| 官方计价与 Token 上界 | 部分证明 | 图片≤1024、输出≤max_tokens 由文档给出；完整文本+聊天模板上界**未证明** |
| HTTP Transport | 已实现但未启用 | 三重锁关闭；离线假连接测试通过 |
| 加密与恢复 | PASS（隔离演练） | 全新 PG 实际备份→恢复，确认恢复会重新暴露已发送任务，隔离后 0 次重发 |
| 本地回归 | PASS | 202 passed、7 skipped（PG 专项） |
| ECS 独立 PostgreSQL | PASS | 209 passed、0 skipped、8 warnings |
| 真实付费调用准入 | **BLOCKED** | 需新的书面授权和第 7 节条件 |

## 1. JSON 模式差异与修复结果

### 1.1 原客户端（基准，未修改）

- `health-ai-app/src/infrastructure/deepseek/visionRequest.ts:99`：`if (opts.jsonMode) body.response_format = { type: 'json_object' };`
- `src/app/useJobQueue.ts:17`：`useState(false)`，默认 jsonMode=false；仅内部构建的诊断页 `InternalDiagnosticsScreen.tsx:35` 有开关（`AppRouter.tsx:107` 受 `isInternalBuild()` 限制）。
- Key 检查请求 `visionRequest.ts:69` 固定 `jsonMode: false`。
- `recipeRequest.ts:56`：食谱固定 `response_format: { type: 'json_object' }`。
- `git diff -- health-ai-app/src/infrastructure/deepseek` 为空，客户端请求构造未改。

### 1.2 后端源码核对（M3-B.0 实际版本）

以 ECS 上 M3-B.0 验收目录 `/opt/qingshiji-m1-test/m3b0-20261118-a650/backend`（157 项 PG 测试所用源码）为证据：

- `app/gateway_provider.py:65-66`：`if kind == "recipe": body["response_format"] = {"type": "json_object"}`（SHA-256 `33350b4a…`，与当前本地文件逐字节相同）。
- `app/deepseek_provider.py:92-94`（B0 版，SHA-256 `583322255a8f…`）：`expected = {"model","messages","max_tokens","stream","thinking"}`，仅 `kind == "recipe"` 时加入 `response_format`；视觉请求若带 `response_format` 会因键集不符被拒绝。
- `tests/test_provider_safety.py:115`（B0 已有）：`assert ("response_format" in body) == (kind == "recipe")`。
- M3-A 报告第 94 行的描述（“视觉仍 2048、无强制 json_mode”）与源码一致。

**不一致：** `M3-B0-report.md` 第 45 行写“请求固定为 … `response_format={"type":"json_object"}`”，读起来像所有请求都发送。源码从未如此。这是报告措辞错误，不是代码缺陷。本阶段**没有改变**视觉/食谱的 JSON 模式行为，只补测试和证据。

### 1.3 jsonMode=true 的处理

客户端 jsonMode=true 只是内部诊断开关，生产默认 false。后端 API 不接收 jsonMode 字段（`schemas.py` 的 `Strict` 为 `extra="forbid"`）。服务器只构造默认 false 的视觉请求；带 `response_format` 的视觉请求体被 `prepare_body` 拒绝（发送前，0 次传输）。黄金脚本证明：客户端 jsonMode=true 与 false 的请求体**只差** `response_format` 这一个字段。

需要用户决定：如果以后要在服务器端复现诊断用的 jsonMode=true，需要另外批准一个服务器端受控开关（不能由客户端控制）。本阶段不加，以免改变业务行为。

### 1.4 本阶段相对 M3-B.0 的代码改动

| 文件 | 改动 |
|---|---|
| `backend/app/deepseek_provider.py` | 新增 `encode_body()`：`ensure_ascii=False`、紧凑分隔符、禁止 NaN，生成实际发送的 UTF-8 字节；Prompt、few-shot、thinking、max_tokens、模型均未改 |
| `backend/app/deepseek_transport.py`（新） | 未启用的 HTTPS Transport，见第 4 节 |
| `backend/app/queue.py` | 新增 `quarantine_restored()`：恢复后隔离未发送任务 |
| `backend/ops/ai_maintenance.py` | 新增 `quarantine-restored` 管理命令 |
| `backend/Dockerfile` | validation 镜像额外复制 `contracts/wire-golden.json`（ECS 首轮测试因缺失而无法收集用例） |
| `backend/contracts/wire-golden.json`（新） | 6 个用例的 payload 和客户端字节 SHA-256 |
| `backend/scripts/wire-golden.mjs`（新） | 用原客户端 TS 构造器对照服务器字节 |
| `backend/tests/test_m3b01.py`（新） | 52 项测试 |
| `backend/ops/m3b01/validate.py`、`drill.py`（新） | ECS 隔离回归和恢复演练 |

`prompts/bundle.json`（`47b8a136…`）与 M3-B.0 完全相同；OpenAPI 重新导出后哈希不变（`8dc54c36…`，17 个路径）。

## 2. 请求体兼容证据

`node scripts/wire-golden.mjs`：**30 项断言通过**（6 个用例：4 个视觉、2 个食谱）。

- 视觉用例：无描述；前后普通空格；前后 BOM+空格（trim 后两例字节相同，SHA 均为 `f04f5f11…`）；含引号、反斜杠、换行、制表、控制字符、U+2028/2029、emoji、`</script>` 的转义压力描述。食谱用例：无历史；带 1 轮成功历史且问题含换行与引号。
- 每个用例：服务器 `encode_body(prepare_body(build_request()))` 与客户端 `JSON.stringify(body)` **逐字节相等**；客户端字节 SHA-256 与 `wire-golden.json` 中的冻结值一致；视觉没有 `response_format`、食谱有。
- 每个视觉用例另有：客户端 jsonMode=true 只多出 `{"type":"json_object"}`；服务器拒绝该请求体。
- 与 M3-A 的 `gateway-compatibility.mjs`（模型固定为 mock）不同，本脚本比较的是真实发送字节（`model=deepseek-flash`）。
- pytest `test_wire_bytes_match_client_golden[0-5]` 在 Python 侧独立复核相同 SHA-256。

响应侧（`test_vision_response_variants`，Fake HTTP）：

| 用例 | 任务状态 | 预留 |
|---|---|---|
| 纯 JSON（jsonMode=true 风格） | succeeded | settled |
| ```json 代码块（jsonMode=false 常见） | succeeded | settled |
| 40 个空格（JSON 模式空白输出） | failed | settled（有有效 usage，按实际计费） |
| 非 JSON 中文文本 | failed | settled |
| 截断 JSON | failed | settled |
| finish_reason=length | failed | settled |
| 顶层数组 | failed | settled |
| usage 缺失 / 不一致 / 10^12 | succeeded | **unknown**（不当作 0 结算） |

另外：usage 超出预留时关闭 dispatch（`test_completion_over_max_tokens_closes_dispatch`）。上述用例都只调用 1 次 Transport，不自动重试。原有 `test_provider_safety.py` 中的外层非法 JSON、缺 choices/content、空白、length、NaN 及 usage 用例继续通过。客户端解析/营养兼容：15+2+2 项通过。

## 3. 官方计价与 Token 上界

来源均为 2026-11-18 17:19–17:23（Asia/Taipei）访问的公开文档，详见 `evidence/M3-B01/official-sources.json`：[价格](https://api-docs.deepseek.com/quick_start/pricing/)、[中文价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)、[视觉](https://api-docs.deepseek.com/guides/vision/)、[Token](https://api-docs.deepseek.com/quick_start/token_usage/)、[Chat API](https://api-docs.deepseek.com/api/create-chat-completion/)、[JSON](https://api-docs.deepseek.com/guides/json_mode/)、[错误码](https://api-docs.deepseek.com/quick_start/error_codes/)、[限速](https://api-docs.deepseek.com/quick_start/rate_limit/)、[余额](https://api-docs.deepseek.com/api/get-user-balance)。

### 3.1 文档事实（与 B0 合约一致）

- `deepseek-flash` 对应 DeepSeek-V4.1-Flash-1017；上下文 1M；最大输出 384K。
- 每百万 Token：USD 命中 0.003/0.006、未命中 0.15/0.30、输出 0.60/1.20（闲时/高峰）；**CNY 命中 0.02/0.04、未命中 1/2、输出 4/8**。B0 合约只有 USD；账户结算币种仍未核实。
- 费用 = Token × 单价，先扣赠送余额再扣充值余额；DeepSeek 保留调价权。
- 公开文档没有找到单 Key/账户消费上限、预算告警、请求幂等键、错误响应不计费的承诺。

### 3.2 分类结论（高峰、缓存未命中、保守口径）

| 类别 | 结论 | 数值 |
|---|---|---|
| **已证明（文档）图片 Token 上界** | 每图最多 1024 Token；服务器每次最多 1 张 JPEG | 1024 Token = 307,200 nanoUSD = ¥0.002048 |
| **可从请求参数证明的输出上界** | 服务器锁定 max_tokens（视觉 2048、食谱 700）；文档定义它为生成 Token 上限；未发送 `safety_check`，所以不出现文档提到的 `safety_tokens` 计入情况 | 视觉 2,457,600 nanoUSD（¥0.016384）；食谱 840,000 nanoUSD（¥0.0056） |
| **尚不能证明：文本和聊天模板** | 官方离线 tokenizer（`deepseek_v4_tokenizer.zip`，SHA-256 `e7310d1d…`）为字节级 BPE。固定 Prompt 离线计数：food_system 2387、food_user 19、recipe_system 11236 Token。按 schema 长度和 UTF-8 字节可得**候选**文本上界：视觉 ≤13,471、食谱 ≤87,223 Token（假设“Token 数 ≤ 字节数 + 1”；离线对抗样本最大比值 1.0）。但没有证明线上 V4.1-Flash-1017 使用同一 tokenizer；随包模板不含图片/thinking 关闭标记，线上模板开销 **T 未知** | 候选（不含 T）：视觉 ≤6,806,100 nanoUSD（≈$0.0068，¥0.0454）；食谱 ≤27,006,900 nanoUSD（≈$0.0270，¥0.1800）。**不是绝对上界** |
| 文档推导的宽松上限 | 输入+输出受 1M 上下文限制（按 1,048,576 保守取值）；依赖供应商实际执行该限制和当前价格 | 单次 ≤ $0.3170 / ¥2.1135（视觉），食谱 ≤ $0.3154 / ¥2.1028。未经运行验证 |
| **供应商账户实际扣费限制** | 预付费余额是唯一可见的硬限制，余额不足返回 402；未见单 Key 限额。余额查询接口存在但本阶段未调用 | 实际限制 = 专用账户中的余额 |

字符比例（1 中文字符≈0.6 Token）只是文档给出的近似值，本报告没有拿它当上界。`price_policy.reserve_candidate()` 仍然返回 None，`trusted_complete_input_upper_bound` 仍为 null，所以真实 dispatch 仍然不可用。计数证据：`evidence/M3-B01/token-bounds.json`。

另外发现（UNVERIFIED，不影响费用）：离线 tokenizer 会把用户文本里出现的 `<｜User｜>` 等字面串编码成特殊 Token。线上是否过滤未知；原客户端也有相同情况，不是迁移引入的回归。

### 3.3 费用控制策略与风险

| 控制项 | 策略 | 现状/风险 |
|---|---|---|
| 单请求上限 | 服务器固定模型、max_tokens、单图、thinking 关闭、schema 文本长度、7 MiB 请求体、1 MiB 响应；预留按高峰未命中计算：候选文本上界 + 1024 + 输出 + 模板预留 R | R 未知。证明 T 以前，探针只能按 1M 上下文宽松上限（每次 ¥2.12 / $0.32）预留 |
| 每用户预算 | 用户并发 1；每分钟创建 ≤6；按用户 scope 原子预留，unknown 一直计入占用 | 生产环境日/月额度数值待定 |
| 全站预算 | `BudgetAccount global` 原子预留；超出预留或人工确认金额超预算时关闭 dispatch | 已测试；真实币种价格版本尚未入库 |
| 并发 | 全站 2（上限 4）、用户 1；远低于供应商 2500 | 并发越高，未知占用越多 |
| 上游止损 | 后端专用 DeepSeek 账户和专用 Key；只预充小额，不开自动充值；401/402 立即关闭新 dispatch；探针结束后撤销 Key；控制台余额前后人工对比 | 是否有单 Key 限额需在登录后的控制台核实（UNVERIFIED） |
| 未知费用预留 | 超时、断线、发送不确定、usage 缺失时保持 unknown，不释放、不重试，只能通过有证据的 CLI 对账处理 | 供应商没有查询或幂等能力，unknown 可能长期占用预算 |

主要风险：线上模板/Tokenizer 与离线版本不同；高峰/闲时按哪个时间点计价未知；USD/CNY 账户；DeepSeek 调价；错误响应可能已计费；content_filter、insufficient_system_resource、aborted 等 finish_reason 沿用客户端逻辑（只有 length 判为失败），可能结算后再由客户端判定失败。

## 4. HTTP Transport 安全设计（`app/deepseek_transport.py`，未启用）

| 要求 | 实现 | 测试 |
|---|---|---|
| TLS 证书验证 | `ssl.create_default_context()`，CERT_REQUIRED，校验主机名，最低 TLS 1.2；不满足就拒绝构造 | `test_tls_context_verifies_certificates`；证书错误归为 disconnect/unknown |
| 固定官方主机 | HOST=`api.deepseek.com`:443，PATH `/chat/completions`；URL 与 ENDPOINT 完全一致才继续；`http.client` 不读取代理环境变量，也不跟随重定向（302 归为 unknown） | 拒绝 http、相似域名、/beta、IP 4 种 URL，且没有建立连接 |
| 禁止客户端自定义 URL/模型 | API schema 禁止多余字段；`prepare_body` 锁定键集合、模型、max_tokens、stream、thinking、system Prompt 和单个内联 JPEG；调用方传入的 headers 会被忽略 | `arbitrary_controls` 等 |
| 超时和响应大小 | 连接 10 s；**总截止时间 60 s**，每次读取前重设 socket 超时，防止 keep-alive 空行一直拖延；请求 ≤7 MiB；响应读到 1 MiB+1 后截断，判为 response_limit | 慢速空行、600KB×2 大响应、请求超限都已测试 |
| 发送前持久化 | Worker 先提交 dispatching、delivery=uncertain 和 attempt，再调用 Transport | `test_send_boundary_persisted_before_transport` 用独立 Session 在发送前确认 |
| 密钥来源 | 只读取服务器绝对路径的普通文件：不跟随符号链接、0600 或更严、属于本 UID、≤256 字节、20–200 个可打印 ASCII 字符；错误信息不含 Key；repr 打码 | 6 种异常文件；Key 不出现在 repr、vars 和日志中 |
| 401/402 停止新任务 | 认证失败或余额不足时关闭全站 dispatch，返回 503，排队任务保持 queued | `test_auth_or_balance_failure_stops_new_tasks[401/402]` |
| 超时/不确定不自动重试 | 连接、读取、断线、坏状态行、超大响应、3xx：delivery_uncertain + 预留 unknown；attempt 始终为 1 | 9 种参数化用例 |

三重关闭锁：Settings 只允许 `provider=mock`、`allow_real_ai=False`；`DeepSeekProvider.preflight` 只接受 FakeHTTPTransport；`LIVE_NETWORK_APPROVED=False` 时拒绝真实 socket 工厂。生产代码（app/、ops/）没有导入 `LiveHTTPSTransport`，Worker 默认是 FakeProvider。测试的 conftest 禁止除 PG 5432 以外的所有出站连接。

保守点和已知局限：连接前失败理论上可以判为“未发送”，本实现仍按不确定处理，宁可多占预算；DNS 解析不受 socket 超时控制（UNVERIFIED，上线前应限制解析器超时）；Key 文件属主和挂载方式需按生产部署另行审核。

## 5. 加密及恢复测试结果

**加密行为：** AES-256-GCM，AAD=`<request_id>:<payload|result|raw|legacy>`；kid 是 Key 的 SHA-256 前缀。错误 Key、缺 Key、密文被篡改时返回 503（`content_unavailable`）且不泄露明文。Worker 发送前解密失败时，**不发送**，任务保持 queued，到期后释放预留（`test_wrong_key_at_dispatch_never_sends`）。

**旧明文：** 配置 Key 后，旧明文记录返回 503 `unencrypted_content_blocked`，原记录保持不变。策略是不自动迁移、不删除，由 payload 24 h / result 7 d TTL 自然过期。M3-A 旧卷不读取也不修改。

**密钥轮换：** 当前只支持一个活动 Key。直接替换 Key 会让旧密文全部 503（已测试），所以**轮换尚不可用**。可行方案：keyring（多个 kid → Key），新 Key 只用于加密，旧 Key 只读，后台重新加密，完成后再退役旧 Key。未实现（UNVERIFIED）。

**备份分离：** 数据库 dump 中只有 `_sealed` 密文（演练确认合成哨兵文本不在 dump 里）。Key 是独立文件（0400、UID 10001、只读挂载），不进入镜像、Git 或 dump。生产需要把 Key 备份放在另一处保管（KMS 或离线保险箱），并定期做“dump + 对应 Key”的恢复测试；KMS 尚未实施。

**Worker 恢复和重复发送（ECS 真实 dump/restore 演练，项目 `qingshi-m3b01-333e40414f`）：**

1. 备份时状态：done=succeeded、queued=queued、inflight=dispatching。
2. 备份后源库继续运行，queued 被发送（Fake 调用 1 次）。
3. **恢复出的副本把这条已发送请求重新显示为 queued，且 dispatch 开关为开**。证明直接在恢复库上启动 Worker 会重复发送。
4. 匹配的 Key 可以打开恢复后的密文；错误 Key 和无 Key 都返回 503。
5. 运行 `quarantine_restored()` 后：关闭 dispatch（原因 restored_quarantine）；queued/dispatching 改为 delivery_uncertain，预留改为 unknown；管理员重新打开 dispatch 后 **Provider 调用 0 次、attempt 0 次**；全站预留总额与 hold 一致。
6. API 日志中没有生成的环境密钥和哨兵文本。

恢复规程要求：只启动 DB 和 API，**先**运行 `ai_maintenance.py quarantine-restored`，**再**启动 Worker。当前没有机制在代码层面强制这个顺序（compose 中 worker 设置了 `restart: unless-stopped`），上线前应改为强制门禁（UNVERIFIED）。

**旧 unknown 记录：** 本阶段没有启动 M3-A（`qingshi-m3a-ee20a035c9`）或 M3-B.0（`qingshi-m3b0-2b0c0a4807`）的容器或数据库。两个项目的卷仍在，容器保持原来的 Exited 状态。没有修改、删除或释放任何旧 unknown 记录；本轮也没有重新读取它们的内容摘要。

## 6. 测试命令与实际结果

本地（Mac mini，`backend/`）：

| 命令 | 结果 |
|---|---|
| `.venv/bin/ruff check app tests ops migrations` | All checks passed |
| `.venv/bin/ruff format --check app tests ops migrations` | 52 files already formatted |
| `.venv/bin/pytest -q -p no:cacheprovider` | **202 passed, 7 skipped**（PG 专项），6 warnings |
| `.venv/bin/pytest -q tests/test_m3b01.py` | 52 passed |
| 黄金/JSON 模式/响应变体（`-k golden or json_mode or …`） | 19 passed |
| 假 HTTP 网络错误（live_transport_failures、slow_drip、http_errors、auth_or_balance、URL、TLS 等） | 29 passed |
| 默认关闭及无 Key（default_is_disabled、real_network_and_real_credentials、key_file_must、arbitrary_controls） | 13 passed |
| 敏感日志（sensitive_values、encrypted_payload_result_restart） | 2 passed |
| 加密/恢复（wrong_key、rotated_key、legacy_plaintext、quarantine、tamper、expiry） | 8 passed |
| `node scripts/compatibility.mjs` | 15 + 2 + 2 assertions passed |
| `node scripts/gateway-compatibility.mjs` | 5 assertions passed |
| `node scripts/wire-golden.mjs` | 30 assertions passed |
| `cd health-ai-app && npm run scan:secrets` | 扫描 449 个文件，未发现疑似真实 Key |
| 定向 grep：backend、docs/backend-migration 中的 `sk-…`、Bearer 长串、私钥头 | 只有离线占位串 |

ECS（`ssh qingshiji-ecs`，全新目录 `/opt/qingshiji-m1-test/m3b01-20261118-ff23`，`sudo -n python3 -u ops/m3b01/validate.py`，17:31–17:35）：全新 PG 17.4 卷，internal 网络，无宿主端口。**PG 全量 209 passed、0 skipped、8 warnings（165.92 s）**；恢复演练 9 项检查和日志扫描 1 项全部通过；完成后停止，卷保留。宿主机没有 8000/5432/80/443 监听。证据：`evidence/M3-B01/verified-server-summary.json`、`ecs-driver.log`。

失败的尝试也如实记录：`m3b01-20261118-9a69`（项目 52c45fc861）因 validation 镜像缺少 wire-golden.json，测试无法收集；`m3b01-20261118-0a05`（项目 bc0f506f47）PG 测试 209 项通过，但恢复步骤报 `schema "public" already exists`。修正 Dockerfile 和 validate.py（新库使用 template0 并先删除空 public schema）后，在全新目录重跑通过。两个失败项目都已停止，卷保留，没有删除。

**真实 DeepSeek 调用：0。**

## 7. M3-B.1 小额真实探针的准入条件

以下条件全部满足前，真实调用保持关闭：

1. **用户新的书面授权**，写明：模型 `deepseek-flash`；只用合成输入（自制食物照片，不用用户数据）；最多调用次数（建议 ≤3 次视觉 + ≤2 次食谱）；单次和总费用上限及币种；时间窗口；停止条件；负责人。
2. **账户隔离：** 后端专用 DeepSeek 账户和 Key，只预充小额（金额由用户决定，例如不超过 ¥10），关闭自动充值；探针后撤销 Key。确认账户币种，如为 CNY，需新建 CNY 价格版本（不能覆盖已有 USD 行）。
3. **预留口径：** T 未证明前，每次按 1M 上下文宽松上限预留（≈¥2.12 / $0.32），并确认全站预算 ≥ 次数 × 该值。预算不够就不发。
4. **Key 保管：** 只放在 ECS 服务器受限文件中（0600、服务 UID、只读挂载）；不进聊天、Git、镜像或 App。
5. **代码开关：** 需要单独评审的提交才能修改 `LIVE_NETWORK_APPROVED`、Settings 的 provider/allow_real_ai 和 preflight；只能在 ECS 隔离项目中开启，探针后立即恢复。
6. **探针目标：** 记录真实 usage（prompt/completion/cache），与离线计数对比求出模板开销 T；核对账单扣费与 usage 是否一致、计价时段和币种；不出现自动重试；unknown 只能人工对账。
7. **可信 HTTPS** 只在 Android 联调时需要；ECS 内部探针不需要，但不能省略上述费用授权。
8. 恢复时“先隔离再启动 Worker”的门禁至少写入运行手册，最好在代码中强制。

## 8. BLOCKED 与 UNVERIFIED

| 项目 | 状态 |
|---|---|
| 真实 DeepSeek 调用 / M3-B.1 | BLOCKED：等待第 7 节授权 |
| 完整输入（文本+聊天模板）可信上界 | BLOCKED：线上 tokenizer 和模板未确认；离线候选值不能代替 |
| Android→ECS 可信 HTTPS | BLOCKED：没有域名和证书 |
| 账户结算币种、计价时间点、调价生效规则 | UNVERIFIED |
| 单 Key/账户消费上限、预算告警（控制台） | UNVERIFIED：公开文档未见 |
| 错误或超时响应是否计费、请求幂等或查询 | UNVERIFIED |
| 线上是否过滤用户文本中的特殊 Token | UNVERIFIED |
| content_filter 等新 finish_reason 的业务处理 | UNVERIFIED：沿用客户端，只有 length 判失败 |
| 密钥轮换 keyring、KMS、异地 Key 备份 | UNVERIFIED：未实现 |
| 恢复后“先隔离再启动 Worker”的代码级强制 | UNVERIFIED：目前只有规程 |
| DNS 解析超时 | UNVERIFIED |
| 生产最小权限 DB 角色 | UNVERIFIED（沿用 B0） |
| 旧 unknown 内容摘要本轮复核 | 未执行（为不启动旧库而有意跳过）；卷和容器状态未变 |
| 真实视觉/食谱质量、真实 usage | UNVERIFIED |
| 服务器端 jsonMode=true 诊断路径 | 未实现，等待用户决定 |

本阶段到此停止。改动全部未提交、未推送；没有改动客户端代码、App 的费用授权逻辑或默认关闭策略；git stash 未动。
