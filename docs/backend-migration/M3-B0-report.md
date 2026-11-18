# M3-B.0：DeepSeek 接入准备与费用安全加固

验收日期：2026-11-18。范围：非付费协议适配、费用安全和临时内容保护。**本阶段通过，不代表真实模型发送或上线获批。真实 DeepSeek 请求 0，真实邮件/短信 0；真实 Provider 默认关闭且没有可启用的网络 Transport。**

## 1. 结论与证据口径

| 项目 | 状态 | 证据/边界 |
|---|---|---|
| 官方文档读取、版本及价格候选固化 | PASS | `backend/contracts/deepseek-20261118.json`，仅读取公开文档，未调用认证、余额或推理 API |
| DeepSeek 协议适配、Fake HTTP 故障测试 | PASS | `backend/app/deepseek_provider.py`、`backend/tests/test_provider_safety.py` |
| 默认关闭、无 Key、无真实网络发送 | PASS | DisabledHTTPTransport；Settings 只允许 mock/allow_real_ai=False；测试拒绝传入 Key |
| 本地后端回归 | PASS | 150 passed、7 skipped、6 warnings；跳过的都是 PostgreSQL 专项 |
| ECS 独立 PostgreSQL 全量回归 | PASS | 最终 157 passed、0 skipped、8 warnings；131.1 秒 |
| ECS 容器/Worker/备份密文/预算恢复 | PASS | 初轮 31 项集成检查；最终再次执行持久化、CLI 证明校验、账本和泄漏扫描 |
| M3-A 旧 unknown 与旧卷完整性 | PASS | 原 unknown 2 笔、cost_ledger 20 行，前后摘要一致 |
| 真实模型效果、真实 usage/计费 | UNVERIFIED | 没有调用真实上游；文档确认不等同于运行确认 |
| 可信完整输入费用上界、真实 dispatch | BLOCKED | 完整文本/聊天模板 Token 上界未建立；不能使用合成上界代替 |
| Android→ECS 受信 HTTPS | BLOCKED | 无已配置域名和可信 HTTPS 地址；本阶段未绕过证书校验 |
| KMS、密钥轮换、备份灾难恢复 | UNVERIFIED | 当前仅测试单密钥加密、重启和密文备份检查，未实施生产恢复体系 |

允许字段服务器摘要：`docs/backend-migration/evidence/M3-B0/verified-server-summary.json`。私有完整测试输出保留 ECS，不批量下载含合成会话、照片或验证码的原始文件。所有供应商故障均为 Fake HTTP；所有费用均为合成额度，不是实际 DeepSeek 消费。

## 2. 基线保护

开始时 HEAD：`a8794cea6c2dff1a411e77c111db788de0b392a2`。工作区原有 App、backend 和迁移文档修改，未重置、清理、推送或混入正式版本发布。预检记录在 `evidence/M3-B0/git-before.txt`。

本地快照 `.local-snapshots/M3-A-20261118-150559.tar.gz`，1079 文件，SHA-256 `2d0ba5916406341304e635a7d075550249738cf46fdcb3f254d04e82072e7e19`。快照不含运行密钥、.env 或私有测试状态；恢复凭据不属于源码快照。快照验证回执：`evidence/M3-B0/snapshot.json`。

结束逐文件对比快照：796 个 App 文件，以及既有 Prompt、OpenAPI、0001–0004 迁移等 6 个冻结文件均未变，见 `evidence/M3-B0/source-integrity.json`。工作区中的 App 修改是进入本阶段前已有成果，本阶段没有改正式 AI 路径、营养算法或 SQLite。

原 M3-A 项目 `qingshi-m3a-ee20a035c9` / 卷 `qingshi-m3a-ee20a035c9_pgdata`：仅短暂启动原数据库只读 SELECT，随后停止；未运行迁移或对账。两笔 unknown 的前后摘要均为 `f2980c6cb89d507865cc3456f5a140bb0f483b9c046d4748aeb18e24d563883b`，原 ledger 20 行。见 `m3a-preserved-before.json` / `m3a-preserved-after.json`。**没有为清理测试而将旧 unknown 置零、删除或释放。**

## 3. 官方接口核验

以下是 2026-11-18 访问的官方在线文档（无独立文档版本号），链接、访问日和政策摘要另存 `evidence/M3-B0/official-sources.json`。文档的后续更新需要新价格/合约版本，不能覆盖已有价格行。

| 核验内容 | 文档确认 | 尚未确认 |
|---|---|---|
| 图片模型 | `deepseek-flash`，文档展示服务版本 `DeepSeek-V4.1-Flash-1017`；Pro0813 不支持图片 | 可在请求中锁定权重版本的独立不可变 model ID |
| 图片结构 | Chat Completions 的 user.content 包含 text 和 image_url；图片可用 data URL | 真实图片识别质量、实际重采样/usage |
| 图片计量 | 文档说明自动缩放，每图片最多 1024 Token | 完整请求文本、聊天模板、图片组合的可信总输入上界 |

依据：[价格/模型](https://api-docs.deepseek.com/quick_start/pricing/)、[视觉输入](https://api-docs.deepseek.com/guides/vision/)。不采用旧实验视觉模型的 384 Token 数值。

请求固定为 `POST https://api.deepseek.com/chat/completions`，`model=deepseek-flash`、`stream=false`、`thinking={"type":"disabled"}`、`response_format={"type":"json_object"}`；保留客户端原 max_tokens：识别 2048、食谱 700。官方范围包含这些值。JSON 模式仍可能产生空白或被长度截断；不能将 response_format 当作业务 Schema 保证。[Chat 合约](https://api-docs.deepseek.com/api/create-chat-completion/)、[thinking](https://api-docs.deepseek.com/guides/thinking_mode/)、[JSON 模式](https://api-docs.deepseek.com/guides/json_mode/)。

本地保留单张 JPEG、最长边 1280、Base64 上限 6Mi 字符及总请求 7MiB 的既有较严约束；不引入外部图片 URL、文件引用、工具或额外照片格式。多照片归属仍沿用现有合成图片和业务响应字段，不重写客户端压缩。

usage 保留 prompt_tokens、completion_tokens、total_tokens、prompt_cache_hit_tokens、prompt_cache_miss_tokens 及完整原始扩展字段。校验整数非负、总量/缓存分解一致；若有 prompt_tokens_details.cached_tokens 则须与命中数一致。缺失或异常不能结算为零。文本字符/Token 的近似值不能当费用上界。[Chat usage](https://api-docs.deepseek.com/api/create-chat-completion/)、[Token 说明](https://api-docs.deepseek.com/quick_start/token_usage/)。

错误分类：400 格式、401 认证、402 余额、422 参数、429 限流、500/503 服务错误。文档没有提供这些响应“一定未计费”的保证，本实现不据此退款或自动重试；认证/余额异常同时关闭新 dispatch。[官方错误说明](https://api-docs.deepseek.com/quick_start/error_codes/)。

**UNVERIFIED：**未在已核验的 Chat 文档中找到可依赖的请求幂等键或执行历史查询契约。Responses 文档明确无状态，store/previous_response_id/background 不支持；这不能推出供应商所有产品都没有查询能力，也不能据此宣称绝对 exactly-once 计费。当前无法自动对账未知上游执行。[Responses 限制](https://api-docs.deepseek.com/guides/responses_api/)。

## 4. 价格候选与费用上界

官方文档价格单位为 **USD / 1,000,000 Token**：

| Flash | 缓存命中输入 | 缓存未命中输入 | 输出 |
|---|---:|---:|---:|
| 非高峰 | 0.003 | 0.15 | 0.60 |
| 高峰 | 0.006 | 0.30 | 1.20 |

文档高峰区间为工作日 UTC 01–04、06–10，中国法定节假日除外。具体账户结算币种、汇率以及跨区间请求采用哪个计价时点仍 UNVERIFIED；本阶段不实现自动时段判价。[官方价格](https://api-docs.deepseek.com/quick_start/pricing/)。

不可变候选 `dsflash-doc-20261118-usd-nano-peak-v1`：currency=USD、unit=USD_nanodollar（十亿分之一美元），每 Token 整数费率命中 6、未命中 300、输出 1200，保守采用高峰档。`source` 留来源、访问日、模型展示版本和政策摘要；`synthetic=False`、`input_cap=NULL`、`dispatch_approved=False`。它不会被设为可用调度价格。

`reserve_candidate()` 默认返回 None。只有未来审定完整文本/模板 Token 上界 T 后，才可评审类似 `(T + 1024 × 图片数) × 300 + 最大输出Token × 1200` 的保守候选；这只是条件公式，**当前不能证明 T，不能据此放行真实调用**。不把 synthetic-v1、XTS 或 8,000,000 合成上界解释为真实规则。

现有 Mock 预算继续原子预留/按合成 usage 结算，真实费率没有混入 XTS 账户。解析失败但有效 usage 已存在时保留计费信息；usage 缺失、发送后断线、无法确认计费的错误保留 reservation 为 unknown。超预留关停 dispatch 并保留异常占用，不将差额隐藏为零；人工确认金额超过预算同样触发关停。

## 5. Provider 与业务兼容

`DeepSeekProvider` 在既有 execute 抽象下实现固定请求构造、响应封装和错误分类。默认 DisabledHTTPTransport；仅接受显式注入的离线 FakeHTTPTransport，拒绝 API Key。没有真实 HTTP 发送实现、真实密钥配置或客户端可控 URL/model/provider/system Prompt。Worker 在领取任务前运行适配器 preflight，默认依旧 FakeProvider。

单次调用不自动重试，超时 60 秒，保留响应大小上限 1MiB；超时、断线、外层非法 JSON、截断、缺字段和非 JSON 业务内容都不能推动未知发送重发。非 JSON 文本可在加密原响应中保存，非 UTF-8 采用替换解码；超大响应不完整留存，不能宣称逐字节保存所有上游字节。

完整响应、finish_reason、完整 usage 进入加密 raw；客户端 status.usage 仅投影既有五个数字/nullable 字段，避免嵌套 usage 破坏旧平面结构。异常 usage 扩展文本不进入明文账本。food-portion-v8、recipe-recommend-v3、few-shot 和客户端解析/营养计算保持原样，不新增每日 AI 总结。

兼容回归：15 解析/营养断言、2 多图归属、2 食谱固定断言共 19；请求构造对照 5。正常食物、饮料、共享菜、排除项、不可靠图片、旧版响应、酒类过滤和食谱继续使用既有固定集。真实视觉质量仍 UNVERIFIED。

## 6. unknown 管理员处置

新增 `ai_reconciliations` 与 `cost_adjustments`（模型 AIReconciliation/CostAdjustment），同时保留原 request、attempt、reservation 和 cost_ledger。价格、原 ledger、调整/处置事件通过数据库触发器拒绝 UPDATE/DELETE；不是可以抵抗数据库超级用户的防篡改系统。

处置入口仅 `backend/ops/reconcile_ai.py`，无 HTTP 管理 API。受信 SSH 管理员提供私有元数据及原始证明文件：operator、reason、operation_id、金额、证据类型/引用/SHA-256；文件权限/摘要/大小均校验。摘要只能证明文件完整性，供应商证明真实性及请求归属仍需人工核对。无证据不能清零；零额仅接受明确未计费证明；synthetic 证明不能用于真实价格。

锁顺序 control→request→budget。初次对账通过追加事件释放预留并计入确认金额；修正使用新 operation_id 追加正/负差额，绝不修改旧结算事件。同 operation_id 同参数幂等、不同参数 409；UUID 标准化。原任务仍为 delivery_uncertain，reconciled_at 标记并递增 fence，释放其并发槽；不会回到 queued，不重新发送。

新 B0 环境实际演练两笔 unknown 占满槽位、第三笔排队：对账 A=123 后 C 可执行；随后带实体合成证明更正 A=124，重复 CLI 不重复入账。最终处置头 2、调整事件 4、原任务 attempt 仍为 1、原 ledger 未改变；另有 1 笔 B0 synthetic unknown 故意保留。123/124 是合成单位，不是美元。M3-A 原两笔 unknown 没有参与演练。

详细停止/恢复、证明格式和命令见 `backend/ops/m3b0/README.md`。供应商没有已确认历史查询能力时，保留未知及占用，等待正式证明；不能根据租约、HTTP 错误或余额差猜测零费。

## 7. 临时内容与隐私

输入确实包含照片 Base64、用户描述、历史对话/健康相关文本。固定系统 Prompt 由 bundle 版本构造，不额外复制入输入表。新增 AES-256-GCM：32 字节外置 key、随机 12 字节 nonce、AAD 绑定 request_id 和 payload/raw/result；新 B0 的 ai_payloads、ai_results 业务字段存密文封套。完整 usage 在加密 raw；账本只保存白名单数字计数，不保存照片、Prompt 或扩展 usage 文本。

ECS key 0400、仅 UID10001 读取，环境文件 0600，private-state/PGDATA 0700，SQL 备份 0600；镜像不复制 key/.env/private-state。测试扫描日志和镜像元数据未见已知密钥/Token/照片/Prompt 哨兵，实际 pg_dump 未见合成照片/文本哨兵且存在密文封套；这不是对任意敏感字段绝对无泄漏的证明。

当前加密为显式 key 配置：未设 key 的兼容 Mock 环境仍可明文运行；设 key 的环境拒绝旧明文内容。没有改写旧 M3-A 数据，不能把它描述为全库加密。认证邮箱、任务元数据和财务事件仍有明文字段。

现有策略：执行后删除输入、未执行输入默认 24 小时、结果默认 7 天；注销账号内容按既有清理/maintenance 路径测试，保留幂等墓碑和财务记录。TTL 是逻辑删除，不保证 WAL、旧页或旧备份物理擦除。供应商默认前缀缓存另有其自身保留策略，确切保留时长/删除 SLA 未核实；store=false 不等于供应商完全不保留。[官方缓存说明](https://api-docs.deepseek.com/guides/kv_cache/)。

生产建议：短期业务备份与长期财务备份分离、受限备份访问、独立密钥托管和轮换、最小权限非超级用户 DB 角色。当前单 DEK 无 keyring/KMS/用户级密码销毁；key 与备份仍处同一受限服务器，不具备生产灾备隔离。原始私有合成 state/Mock 邮箱用于跨进程验收，保留服务器受限区，不作为生产调试日志导出。

本阶段实际验证重启解密与备份内容检查，**未执行完整备份恢复**。未来恢复必须先停 dispatch，校验匹配 key，隔离恢复卷，对 RPO 内 queued/dispatching 和丢失结果做人工核对；不能因恢复后无结果自动重发。旧镜像不能直接接入密文新卷。

## 8. 数据库迁移与文件清单

新增 `0005_provider_safety.py` 为增量迁移：reconciled_at、价格 unit/source/可空 input_cap、处置和调整表及不可变触发器。0001–0004 不变。在全新 B0 卷先用 0004 写入旧行，再 upgrade head 并重复执行，确认旧行保留。没有对原 M3-A/M2 卷执行此迁移。迁移回滚为 forward-only，不能以删除审计表作为回滚办法。

本阶段新增：

- `backend/app/deepseek_provider.py`、`content_vault.py`、`price_policy.py`、`reconciliation.py`、`immutability.py`。
- `backend/contracts/deepseek-20261118.json`、`backend/migrations/versions/0005_provider_safety.py`。
- `backend/ops/reconcile_ai.py`；`backend/ops/m3b0/{compose.yaml,validate.py,inside.py,final_verify.py,README.md}`。
- `backend/tests/test_provider_safety.py`（新增 58 项用例/参数实例）。

本阶段修改：`backend/app/{config.py,db.py,queue.py,worker.py,gateway_provider.py}`、`backend/tests/test_queue.py`（改用无效价格指针测试，不能再删除不可变价格）、`backend/{Dockerfile,.dockerignore,README.md,pyproject.toml,uv.lock,requirements.lock,requirements-test.lock}`。cryptography 固定 50.0.2，依赖锁含 hash；AESGCM 用法参考[官方 AEAD 文档](https://cryptography.io/en/latest/hazmat/primitives/aead/)。报告与证据新增于 `docs/backend-migration/evidence/M3-B0/` 及本文件。

## 9. 实际执行与 ECS 验收

以下命令均实际执行；初轮部署脚本在后续仅修正重复阶段证据文件名为独占随机名，避免覆盖本轮早期阶段文件。完整初轮固定检查保存在 driver.log；该辅助文件命名修正未重新执行整套部署。最终运行代码和测试已重新验证。

```sh
# 本地：依赖安装、静态检查及回归
cd backend
UV_CACHE_DIR=/tmp/qingshi-m3b0-uv-cache /Users/initial512/.local/bin/uv sync --frozen --group dev
.venv/bin/ruff check app tests ops migrations
.venv/bin/pytest -q
node scripts/compatibility.mjs
node scripts/gateway-compatibility.mjs
PYTHONPATH=. .venv/bin/python scripts/export_openapi.py
# ECS：只在全新目录执行初始化
ssh -o BatchMode=yes qingshiji-ecs
cd /opt/qingshiji-m1-test/m3b0-20261118-a650/backend
sudo -n python3 -u ops/m3b0/validate.py
sudo -n python3 -u ops/m3b0/final_verify.py
```

命令结果依据：`dependency-install.txt`、`local-ruff.txt`、`local-pytest.txt`、`client-compatibility.txt`、`request-builder-parity.txt`、`verified-server-summary.json`。OpenAPI 17 路径与 M3-A 字节一致，未增加公开对账或真实模型入口。

ECS Ubuntu 22.04、2 vCPU/4GiB；独立项目 `qingshi-m3b0-2b0c0a4807`、PostgreSQL 17.4、新卷 `qingshi-m3b0-2b0c0a4807_pgdata`。Docker build、迁移、健康、API/Worker 成功；初轮 PG 155 passed，最终加固后 **157 passed**。最终 warnings 为依赖弃用/字段属性及测试数据库建表相关提示，未作为失败隐去；完整输出服务器保留。

最终 PG 回归覆盖：并发结算/幂等、价格及账本不可变、故障分类、超时断线、非法/截断/缺字段响应、usage 缺失/不一致/扩展注入、真实关闭与无 Key 拒绝、A/B 归属、加密完整性/AAD/错 key、TTL/注销和并发管理员处置。既有队列双 Worker、fencing、未知不重试等测试继续通过。

跨容器集成包括：持久 Worker 解密输入→Mock 结果→账号 GET；两 unknown 阻塞→CLI 对账释放槽位→第三任务运行；实际 PG/API/Worker 重启后可读密文；停 PG 时 ready/me 返回 503、live 200，恢复后可读；费用 scope 汇总含 adjustment 后一致；原任务不增加 attempt。

最终服务器只读核对：B0 api/worker/db 均 Exited(0)，所有 8 个旧/新 PG 卷保留；B0 internal 网络，无宿主端口映射。ss 未发现 8000/5432/80/443 监听；公网 SSH 为既有配置，另有既有本机服务。没有修改 DNS、安全组或防火墙。安全组规则未调用阿里云控制面另行审计，不能将宿主端口检查等同完整云规则审计。

服务角色沿用独立测试 POSTGRES_USER 初始化角色，具有管理员权限；触发器仅证明普通 DML 不可更改，不能替代生产应用最小权限、审计存储分权。原始 driver.log、final-driver.log 与私有证据保留本 ECS 项目目录；未复制旧卷、不使用 down -v、不删除任何原任务/账本。

## 10. 阻断项与 M3-B.1 准入

| 项目 | 状态 | 解除要求 |
|---|---|---|
| 完整输入 Token/费用上界 | BLOCKED | 核实聊天模板/文本/图片总上界，价格单位及最大输出，评审预留模型；不能用近似字符估算放行 |
| 不可变模型/计价时点、账户币种 | UNVERIFIED | 官方说明或明确受控验证；价格变化新建版本 |
| 真实网络 Transport | BLOCKED | 单独实现和审核 TLS、密钥注入、连接阶段错误、响应限制；不得在本阶段默认启用 |
| 上游真实 usage、错误计费、查询/幂等 | UNVERIFIED | 官方支持确认或后续获批的小额实验；无法确认时保持 unknown/人工证明 |
| 真实账号 Android HTTPS | BLOCKED | 用户提供已授权域名/DNS/受信证书，另行批准必要变更；不能用隧道 HTTP 冒充 |
| 生产内容保护与恢复 | UNVERIFIED | 最小权限角色、密钥轮换/备份分离、完整恢复演练、旧明文治理和供应商保留策略 |

进入任何真实调用前必须取得**新的明确授权**：允许使用的模型/合成输入、最大调用次数、每次和总费用上限及币种、停止条件、授权时间窗、受限密钥配置方式和责任人。密钥应进入受限服务端配置，不能写入聊天/Git/镜像/App。还需建立可信预留和账户/全站预算，明确未知请求将持续占用预算，不以自动重试排障。公开 Android 联调另需可信 HTTPS；即使只在 ECS 内部做受控付费探针，也不能省略费用授权。

本次仅完成 M3-B.0，已停止隔离容器并保留证据、密钥、备份和持久卷。未进入 M3-B.1/M4，未执行任何真实模型调用。
