# 轻食记 M3-A：AI网关、持久队列与费用安全

日期：2026-11-18（Asia/Taipei）。仅非付费基础开发及隔离验收；用户本轮明确授权本阶段，不代表批准正式M3上线。M2-B.2留下的受信HTTPS/Android真实联调阻断仍有效。本报告区分PASS（实测）、FAIL（失败并注明修复）、BLOCKED（外部前提缺失）、UNVERIFIED（未实测）。

已阅读M0审计、M1–M5方案、M2-A、M2-B2报告与当前OpenAPI，并核对服务端及客户端请求构造。没有修改App正式AI路径、营养算法、SQLite或照片；没有付费模型、真实邮件、短信、支付、Git推送或M3-B工作。

**验收结论：M3-A非付费基础PASS，真实上线/M3-B仍BLOCKED。** 最终ECS PostgreSQL全套99项通过、0跳过；本机93项通过、6项PG专属跳过。53项内部HTTP/恢复断言及三种真实进程崩溃边界通过。最终dispatch关闭，API/Worker/PG停止，卷保留。证据为[服务器端核验后重建的允许字段摘要](evidence/M3-A/verified-server-summary.json)及[最终运维现场](evidence/M3-A/ecs-final.txt)。

## 1. 开发成果保护

开始HEAD为`a8794cea6c2dff1a411e77c111db788de0b392a2`，工作区原有大量未提交M0–M2成果，不能把全部git diff当本阶段改动。

**PASS**：在修改后端前创建本地源码里程碑，包含1,043文件，并逐文件SHA256对照归档读取校验；随后实际恢复到全新临时目录，再校验全部文件。没有覆盖当前工作区或运行数据。

- 归档：`.local-snapshots/M2-B2-20261118-122822.tar.gz`，由目录内.gitignore排除Git。
- SHA256：`2611db34b8e61abec35c63ce51a800c7ac6f24192e8630083c0a4e0f2865cb94`。
- 完整清单：同目录`M2-B2-20261118-122822.tar.manifest.json`；[精简收据与恢复路径](evidence/M3-A/milestone-snapshot.json)。
- 归档来源为Git受跟踪及未忽略的源码/文档，不包含依赖、被忽略APK、运行数据库、private-state或.env。没有Git提交、reset、clean、推送或清理旧数据；既有APK等原文件仍保留。此快照是源码恢复材料，不是运行数据库灾备。

**PASS**：[798个客户端/固定合约文件摘要比较](evidence/M3-A/unchanged-client-contracts.json)与快照完全一致，含App源码、Prompt bundle和识别Schema。

## 2. 架构与状态机

```mermaid
stateDiagram-v2
  [*] --> accepted: 身份与参数校验
  accepted --> queued: 同事务预留用户和全站预算
  queued --> dispatching: Worker租约及持久发送标记
  queued --> cancelled: 确认未发送，释放预留
  dispatching --> succeeded: 保存原响应，JSON可解析
  dispatching --> failed: 已知错误或响应解析失败
  dispatching --> delivery_uncertain: 超时/断线/取消/租约失效
```

实现证据：`backend/app/queue.py`、`worker.py`、`gateway_provider.py`、`main.py`。

- 账号模式POST只入队，202返回queued；accepted是同一原子事务内的中间状态，预算失败则整个创建回滚。独立Worker持续轮询PG，不用Redis。
- 领取使用`FOR UPDATE SKIP LOCKED`，租约owner、deadline、递增fence。先领取queued，再短事务写dispatching/attempt，提交后才执行Provider。**Provider执行期间不持数据库事务**，已有连接池断言验证。
- Worker有心跳；普通默认租约180秒，ECS演练配置6秒。未越过发送标记的失效queued租约可重新领取；dispatching失效只能进入uncertain，不重新派发。
- 取消queued释放预留并清输入；取消dispatching保留未知费用，递增fence，旧Worker无法覆盖；成功后取消返回已有结果。ACK只允许succeeded、可重复，不派发或再次结算。
- GET只读取任务与结果，不创建attempt、不调用Provider。result/operation过期返回410；幂等墓碑保留，不因正文过期重新计费。
- 每用户1个、全站2个在途槽位；uncertain继续占槽，等待人工对账。领取跳过繁忙账号，避免其队首任务阻塞其他账号。

为了小规模可审计性，队列/费用状态修改先锁全局control，再锁任务和预算。创建/注销可先锁本用户；Worker不会在取得control后再锁用户。控制事务短时串行化，不声称高吞吐或完全并行调度。SKIP LOCKED确实用于跳过已锁任务，并有PG独立锁验证。机制参考[PostgreSQL官方SELECT说明](https://www.postgresql.org/docs/17/sql-select.html)与[SQLAlchemy with_for_update文档](https://docs.sqlalchemy.org/en/20/core/selectable.html#sqlalchemy.sql.expression.GenerativeSelect.with_for_update)。

**明确不承诺上游exactly-once计费**：发送标记刚提交而进程尚未真正发送就崩溃，也可能保守留作unknown。没有上游幂等/查询能力时，数据库无法证明该边界是否计费；当前选择不自动重发、不记零、不自动退款。

## 3. 数据库迁移与约束

追加`backend/migrations/versions/0004_ai_queue.py`，不修改0001–0003，不做破坏性downgrade。真实PG先0003写合成历史任务，再升0004并重复upgrade，核对原id/owner/operation/hash/result及nullable user_id保持；[摘要中的legacy_row_preserved=true](evidence/M3-A/verified-server-summary.json)。旧M2-A/M2-B.2卷没有被升级，新功能只在全新M3-A数据库运行。旧账号成功结果在新dispatch尚未配置时仍可GET/ACK，不因新预算门槛阻断历史结果确认。

| 表 | 实现及约束 |
|---|---|
| ai_requests | 保留owner与(user_id,operation_id)唯一约束；扩展状态CHECK，新增fence、lease_owner/until、created_at、expires_at、error_code、delivery和队列索引；旧成功记录的新delivery字段回填sent |
| ai_attempts | request唯一、(request_id,attempt_no)唯一、attempt_no=1 CHECK；fence、状态/时间/固定错误码；本阶段每操作最多一次派发 |
| ai_payloads | request主键/FK、原业务输入JSON、到期时间；输入成功/失败/取消后立即删除，排队默认24小时TTL |
| ai_results | request主键/FK、上游JSON原始结构raw_response、原content/model/finish_reason/usage映射、JSON校验标记；默认7天TTL |
| provider_prices | 版本主键，固定mock模型、合成币种、cache hit/miss/output整数单价、输入预留上界；非负/正值CHECK |
| budget_accounts | user/global作用域与作用域ID唯一；整数额度上限、已预留、已花费，非负CHECK |
| ai_reservations | request主键/FK，用户/全站预算FK、价格版本、预留、实际额及held/unknown/settled/released状态 |
| cost_ledger | request/attempt/budget/price关联，reserve/settle/release/unknown事件；(request,budget,event)唯一，金额非负 |
| ai_control | 单例开关、原因与当前价格版本；无配置时失败关闭 |

金额使用`NUMERIC(24,0)`及Python Decimal整数微额度，不用浮点金额。额度为本阶段**不自动重置的累计上限**，没有月费、支付或订阅。price版本只由容器内管理员配置，不能由客户端选择。未实现周期重置、真实价格维护或上游对账管理界面。

注销在原Auth用户锁事务内取消待发送任务、保留未知预留、删除输入/结果正文，保留任务/费用墓碑。没有健康云同步表，更不触碰手机数据。FK、唯一约束和事务的最终并发结论以ECS PG测试为准，本机SQLite不能代替。

## 4. 合成价格、预留、结算与未知费用

本阶段只用`synthetic-v1`、币种XTS：输入hit/miss各1、输出2；输入上界8,000,000，视觉输出2048、食谱700。它们不是DeepSeek真实价格，也不是已验证的视觉token估算。输入构造后的UTF-8字节长度另做合成上界检查，真实计价边界须M3-B重新验证。

| 场景 | 任务/费用行为 |
|---|---|
| 新任务 | 同事务锁用户与全站预算；两者都够才预留并queued，否则429；缺价格/预算/开关为503 |
| 正常usage | 按cache hit/miss/output分项结算，释放预留差额；样例100输入+20输出实际140；每用户与全站各记账 |
| 非法JSON/截断但usage合法 | 任务failed/response_parse，仍结算usage，保存raw_response，不当免费失败 |
| usage缺失、不完整或不合法 | 保留全额预留为unknown；内容可能succeeded，但费用仍未知，不记0 |
| timeout/发送后断线/发送标记后崩溃 | delivery_uncertain + unknown，保留预留及槽位，不自动重试 |
| 发送前取消/输入到期 | 释放预留，不产生attempt；不是银行退款 |
| Fake明确保证未计费的429/5xx/认证/余额错误 | failed并释放；认证/余额错误还关闭dispatch。这个Fake保证不能照搬给真实供应商 |
| 已知usage超过预留 | 保存真实合成花费并关闭新dispatch；不吞掉差额，不伪造0。真实上游费用上界未验证，不能声称可硬阻止事后超额 |

同操作/同内容返回已有任务；不同内容409；同操作的轮询、ACK、重复完成不会重复结算。新价格版本不能让旧任务换版本，账本关联创建时的price版本；管理员不得原地修改已用价格行。账本不随输入/结果TTL清理。

`ops/ai_maintenance.py stop-dispatch`为容器内紧急开关，无公共管理员API。停派发后允许查询、取消、清理和已发送结果结算。没有实现真实对账及未知费用的强制释放接口；未知预留需后续经审核的人工/供应商对账流程，不允许删表重发。

## 5. 身份、接口与业务兼容

延续M2-A不透明Bearer Token，不引入JWT解析。服务端从合法会话取user_id；pending不能调用AI，disabled/deleting/deleted不能认证，跨账号任务404。两个账号可复用同operation_id；客户端指定user_id/model/provider/api_key/system_prompt/budget_limit均由strict schema拒绝。

路由仍为原17条；AI创建/GET/cancel/ack路径不变。`backend/openapi.json`已重新导出，Status扩展为7种状态，delivery新增uncertain，新增可空error_code，声明403/410/429。**兼容性差异**：账号POST不再同步返回最终Mock结果；现有result字段/原content语义不变，待完成时为null。未来客户端adapter必须处理排队/未知/过期，不能把当前App直接切到此队列。

- `food-portion-v8`、`recipe-recommend-v3`、完整few-shot/目录及`recognition-output.schema.json`摘要不变。
- Python请求构造对照原客户端执行5项黄金比较：包括空描述、中文、BOM空白和成功食谱历史；唯一有意差异为固定model=mock-offline-v1。视觉仍2048、无强制json_mode；食谱仍700、json_object、最多6轮。
- JPEG/hash/1280尺寸、base64 6Mi字符、总请求7MiB限制沿用原schema。初识别/重识别/修正/追加保留intent，输入原样短存、不重新压缩。
- 保存原content及上游JSON结构；服务端只校验外层/JSON可解析与length标记，不重写食品/营养值。完整营养估算、portion校验、食谱目录ID/酒类过滤及SQLite局部采纳仍由原客户端负责，兼容脚本继续验证。
- 没有每日AI总结接口、云端餐食/档案表或统一Key客户端出口。

显式ENVIRONMENT=test、AUTH_MODE=legacy_mock仍保留M1同步Mock fixture路径，供历史合约测试；它只执行内存Mock，不能替代账号队列或用于真实Provider。

## 6. 自动化与故障矩阵

源：`backend/tests/test_queue.py`、既有test_auth/test_api/test_migration等。

| 验证 | 已有实测结论 |
|---|---|
| PostgreSQL全套 | PASS：最终99项、0skip、8警告，75.42秒；包括四个视觉intent及未配置dispatch时的旧结果ACK回归 |
| 同操作16并发请求 | PASS：一个逻辑任务、一个reservation、两条reserve账目 |
| 四用户竞争仅够一次的全站预算 | PASS：1个202、3个429，无超额预留 |
| 两Worker领取同任务 | PASS：一个领取成功；被另一事务锁住的任务确实SKIP LOCKED跳过 |
| 用户/全站并发及队首阻塞 | PASS：每用户1/全站2；繁忙用户不阻塞其他owner |
| Provider成功、429、5xx、auth、balance、timeout、disconnect、invalid、missing_usage | PASS：离线Fake故障注入，非真实供应商网络测试 |
| fence、heartbeat、迟到结果、取消、ACK、TTL/410、墓碑 | PASS：本机与PG自动化，过期使用注入时钟 |
| Provider返回后DB写入失败 | PASS：故障注入后保留unknown且不重发；真实PG停机还另做HTTP/Worker恢复 |
| 请求/响应业务兼容 | PASS：[原解析/营养/多图/食谱19项](evidence/M3-A/client-compatibility.txt)；[5项构造对照](evidence/M3-A/request-builder-compatibility.txt) |

记录：[本机pytest](evidence/M3-A/local-pytest.txt)、[ruff](evidence/M3-A/local-ruff.txt)、[最终PG/HTTP/崩溃/账本核验摘要](evidence/M3-A/verified-server-summary.json)。本机最终93 passed、6 skipped、6 warnings，5.45秒。最终PG运行使用同一锁定validation依赖镜像，只读挂载最终queue.py及test_queue.py；不是宣称旧测试镜像已内置新增测试。最终raw pytest保留服务器`private-state/final-8f177ee481/pytest.txt`，HTTP及进程证据在`evidence-f65ac77221`；本地不导出私有日志正文。本机6项skip不计为通过。

首轮失败未隐藏：PG测试最初假设固定180秒租约，但隔离部署为6秒；心跳测试改为读取实际租约，复验通过。HTTP脚本位于/tmp，最初缺PYTHONPATH=/app，修复后才通过。另修复繁忙账号队首阻塞、JS trim/BOM请求拼接对齐、attempt与request租约失效错误码一致性、旧结果ACK不应依赖新dispatch配置，并增加回归。失败输出保留服务器private-state，不导出Token局部变量。一次文件同步自动审批超时，重试成功，未以密码或其他路径绕过。

收尾曾误用缓慢的默认PyPI源，只取消核对过命令路径的本项目构建进程，改回已验证Aliyun源；未停止Docker daemon或其他服务。期间运行环境中断导致SSH Agent和/tmp Python失效，恢复既有钥匙串身份及同版Python3.12.16后复验；[恢复记录](evidence/M3-A/python-runtime-restore.txt)中全局同名可执行文件警告未使用--force处理，未覆盖用户全局Python。后台收尾改为服务器私有日志续验，保留旧邮箱/会话artifact，最终99项通过后停止。

## 7. ECS真实环境、进程崩溃与恢复

独立目录`/opt/qingshiji-m1-test/m3a-20261118-c79e/backend`；项目`qingshi-m3a-ee20a035c9`；新卷`qingshi-m3a-ee20a035c9_pgdata`。Docker/Compose沿用现有安装。所有API/Worker/PG仅internal Docker网络，无宿主端口；随机凭据仅服务器private-state/test.env（0600），目录0700。

POST→持久Worker→结果/账本→ACK真实内部HTTP链路通过；同键重放、改body409、跨账号404均实测。实际重启API/Worker/PG后原会话、结果和140结算保持；实际停止PG时live200、ready/me/任务503，恢复可查原结果，Worker不中途发送第二次任务。

三个单独Worker容器通过`os._exit(91)`真实退出（不是仅抛出Python异常），等待真实6秒租约超时后启动持久Worker：

| 退出点 | 退出时Fake调用数 | 恢复结果 |
|---|---|---|
| claimed，尚未发送标记 | 0 | 重新领取并成功，只有一个attempt/一次结算 |
| dispatch_marked，尚未执行Provider | 0 | delivery_uncertain、unknown预留，不调用Provider |
| provider_returned，尚未保存结果 | 1 | delivery_uncertain、unknown预留，不二次调用 |

每项核对attempt数量=1、fence递增、reservation正确。这只证明本地协议/默认保守策略，不证明真实上游exactly-once或真实超时计费规则。

测试后停止本项目API/Worker/PG，原M1.1/M2-A/M2-B.2容器和卷保留。最终06:34:54 UTC复查：三个M3-A容器均Exited(0)，旧6卷加M3-A新卷共7卷全部在；无80/443/8000/5432业务监听。dispatch已用容器内CLI关闭，未知预留仍为2笔，公共测试数据为2个uncertain+3个succeeded（含1条旧行）。没有DNS、安全组、防火墙或其他业务变更；云安全组控制台内容未审计，不以监听状态冒充云规则检查。源码快照恢复与容器持久化已验证；PG异机备份/还原、自然7天TTL、容量/负载和真实主机断电仍UNVERIFIED。

## 8. 安全、日志与运行命令

Settings仅允许mock及allow_real_ai=False，production被拒绝；没有真实Provider实现或Key读取路径。Fake没有HTTP客户端，外网出站在M3-A internal网络层关闭；pytest只允许PG5432连接。日志只记固定类别/不透明ID/状态，不输出密码、Token、照片、Prompt或供应商错误正文。Known-secret扫描、镜像检查和最终停止状态见收尾证据，不以静态声明代替实测。

最终核对每个budget：spent等于settle事件总额，reserved等于reserve减settle减release；2笔unknown仍有正预留、actual为空，所有request最多1个attempt。最终镜像metadata/history未出现本轮随机凭据，镜像无.env/private-state；已知邮箱、密码、挑战、Token及配置凭据在API/Worker日志无匹配。这是已知哨兵检查，不是完整系统取证；临时模型输入和响应在测试PG内以JSON存储，未声明应用层加密已完成。

批量导出私有日志的操作被自动审批拒绝，原因是尚未证明逐文件不含凭据。没有绕过导出原文件：改为服务器内部解析、断言通过后仅重建测试计数、布尔状态与固定枚举，输出上述verified-server-summary.json。此次涉及的最终私有日志、邮箱/Token、失败详情和test.env留在0700私有目录，未复制到本机或上传Git；本机历史执行日志仅为前序已获准命令的公开输出，不能当作最终99项完整私有日志。

```sh
# 本机实际执行
cd backend
.venv/bin/pytest -q
.venv/bin/ruff check app tests migrations ops
node scripts/compatibility.mjs
node scripts/gateway-compatibility.mjs
PYTHONPATH=. .venv/bin/python scripts/export_openapi.py
# ECS全新目录（仅首次），失败后保留原卷并显式--resume
sudo -n env QINGSHI_PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple \
  python3 -u ops/m3a/validate.py
sudo -n env QINGSHI_PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple \
  python3 -u ops/m3a/validate.py --resume
# 已通过PG后，仅修复HTTP脚本时复验尚未通过部分
sudo -n python3 -u ops/m3a/validate.py --resume --http-only
# 最终同卷账本/日志/紧急开关核对，原始日志仅服务器保存
sudo -n python3 -u ops/m3a/final_verify.py
```

完整停止/恢复/合成额度/紧急开关命令见[操作说明](../../backend/ops/m3a/README.md)。发生unknown后，不可盲目重跑HTTP基线或清库释放槽位。旧M2-A 0003同步Mock验收脚本不再作为当前0004网关入口，不直接跑在旧卷上。

## 9. 本阶段文件清单

新增：`backend/app/{queue.py,worker.py,gateway_provider.py,ai_admin.py}`；`migrations/versions/0004_ai_queue.py`；`ops/ai_maintenance.py`；`ops/m3a/{compose.yaml,inside.py,validate.py,final_verify.py,README.md,.gitignore}`；`tests/test_queue.py`；`scripts/gateway-compatibility.mjs`；本报告及evidence/M3-A。

修改：`backend/app/{db.py,config.py,main.py,auth.py,schemas.py}`、`tests/test_auth.py`（显式种合成额度）、`Dockerfile`、`.dockerignore`、`compose.yaml`（worker）、`openapi.json`、`README.md`。没有新增依赖，原锁定版本与哈希保留。后台private-state及本地源码归档不入Git。

## 10. M3-B前置条件与停止边界

本阶段只验收非付费基础。真实Provider/正式M3仍BLOCKED：

1. 受信HTTPS域名、DNS、证书及经批准的网络规则；独立Android包真实账号/Token/网络/会话及AI状态映射验收。
2. 供应商官方模型/视觉/json_mode兼容及真实价格、缓存计价、usage语义核验；当前8M合成上界不能作为真实费用保证。
3. 明确真实调用授权、最大请求数/预算/停止条件，服务器受限密钥注入及轮换；当前没有真实Key或可启用的真实实现。
4. 为未知费用、未知槽位和usage超预留制定经审核的对账处置；不要直接复用Fake的未计费保证。补齐周期额度、价格不可变运维、生产指标告警和灾备容量演练。
5. 真正切换App前还需完成M2-B遗留签名升级、API36和本地数据/任务安全准入项；本阶段不改App采纳逻辑，也不能据此宣布全部M2/M3上线验收通过。

未做真实付费探针、真实邮件、公开注册、正式APK发布或Git推送。本阶段完成后停止，等待审核，不进入M3-B或M4。
