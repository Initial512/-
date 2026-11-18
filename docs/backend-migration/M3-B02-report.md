# 轻食记 M3-B.0.2 Worker 恢复强制门禁

日期为 2026-11-18（Asia/Taipei）。**本机与 ECS PostgreSQL 17.4 全套各 215 项通过，均 0 跳过。两端旧快照恢复演练中，未经审核的 Worker 对恢复任务调用 Fake Provider 均为 0 次。ECS Docker 自动重启验收通过。真实模型、真实邮件、短信均为 0 次。**

## 门禁与费用账本

- 数据库迁移 `0006` 给 `ai_control` 增加部署 epoch、数据库实例标识和人工审核位。增量迁移保留既有行，审核位默认关闭。即使旧数据库中的 `dispatch_enabled=true` 被恢复，单独的开关无法授权。
- 宿主机在 PGDATA、备份、镜像之外保存随机 UUIDv4。API 和 Worker 只读挂载标记所在目录。文件每次重新读取，宿主机能撤下或更换标记，已运行容器可看到变化。标记缺失、格式错误、符号链接、不可读、与数据库不匹配或数据库不可用都会阻止发送。普通 API、Worker 和 PostgreSQL 重启继续使用同一标记。
- PostgreSQL 身份取当前集群的 `pg_control_system().system_identifier` 和当前数据库在 `pg_database` 的 OID。逻辑恢复到新数据库时，即使错误地保留了旧外部标记，数据库身份不匹配仍能阻止派发。当前隔离角色已验证查询权限，生产最小权限角色待验证。[PostgreSQL 控制数据函数](https://www.postgresql.org/docs/17/functions-info.html#FUNCTIONS-CONTROLDATA) · [pg_database](https://www.postgresql.org/docs/17/catalog-pg-database.html)
- Worker 循环先检查绑定和审核，随后在领取、写入持久发送标记和调用 Provider 前再次检查。发送前还检查该任务持有的 fence 及租约。API 在创建新任务时验证相同门禁，未隔离的恢复任务不会经取消或例行过期清理而释放预留。既有结果查询与幂等回放仍可工作。
- `quarantine-restored` 在一个事务中关闭派发、清除审核位，将 `accepted`、`queued`、`dispatching` 置为 `delivery_uncertain`，递增 fence，清理输入，保留原任务与幂等墓碑。原有预留转为 `unknown` 并追加对应账目，源于排队快照的任务可保持 0 个 attempt，已有 attempt 的任务保留该 attempt。既有费用事件与历史 unknown 原记录保留。任务隔离与新绑定随同一事务提交。`resume-reviewed --confirm-reviewed` 显式审核后可接收新任务，恢复任务仍维持 unknown。
- 物理快照、同库覆盖、同集群原 OID 回退可能保留整个数据库身份。该场景依赖下述受控流程先撤下外部 epoch。仍保留匹配 epoch 的非授权原地回退不能被普遍识别。发送前最后一次校验与上游 I/O 之间存在调度窗口，恢复前必须排空未完成发送并停止旧 Worker。此门禁不能撤回已开始的请求。

## 受控恢复规程

当前流程使用 0006 及以上 Worker。历史里程碑脚本与镜像对应各自版本，恢复期间只运行当前 Worker。根 Compose 的标记目录是 `backend/private-state/dispatch`，M3-B.0 内网 Compose 的相对路径以 `backend/ops/m3b0` 为基准。运行以下宿主命令时以根 Compose 为例，使用该部署已有的 Compose 项目及环境参数。多宿主部署应先确认全部 Worker 的标记路径均已撤下，且进程已停止。

1. **隔离**。在复制回任何旧数据、切换连接地址或启动恢复库前，先执行 `python ops/dispatch_epoch.py isolate private-state/dispatch`。这会将活动标记移到挂载目录外，并同步目录变更。保留已有目录和历史标记供审核。然后停止 API、Worker 和可能改写任务的维护操作。记录或排空此前在途请求，保留发送与账单证据。
2. **恢复**。保留源卷和源账本，将备份恢复到独立库或卷，运行 `alembic upgrade head` 并核对内容密钥。标记仍缺失时，Worker 即使启动也无法发送。禁止用旧版本 Worker 指向恢复库。
3. **隔离恢复任务**。宿主机执行 `python ops/dispatch_epoch.py stage private-state/dispatch` 发布全新 epoch，随后在确认 API 管理 CLI 已指向恢复目标后执行 `docker compose exec -T api python -m ops.ai_maintenance quarantine-restored`。存在旧绑定时校验 epoch 已变化。恢复库缺少 `ai_control` 时，仅隔离合成环境可先用 `seed-synthetic` 创建关闭的控制行。
4. **复核与解除**。复核账本、墓碑和未知预留，结合源库、WAL 或独立费用记录清点备份时间之后的任务。旧快照可能完全没有备份窗口之后产生的请求或结算；保留源证据，把缺失的已发送操作从重放来源隔离，证据不足时保持停派发。批准后运行 `docker compose exec -T api python -m ops.ai_maintenance resume-reviewed --confirm-reviewed`。普通运行时临时停派发用 `stop-dispatch`，恢复仍用 `resume-reviewed --confirm-reviewed`，正常重启无需轮换标记。
5. **新库或迁移上线**。合成环境先用 `seed-synthetic` 配置价格与预算，再发布标记。没有待派发任务的未绑定库可以用 `authorize-empty --confirm-reviewed`；有历史待派发任务的库走隔离审核流程。升级前若希望正常发送已排队任务，应在受控条件下先让原系统正常排空。新库未审核前一直关闭。

## 故障注入与数据库验证

本机以官方 PostgreSQL 17.4 源码在临时目录编译、初始化独立实例，通过私有 Unix socket 连接，API 仅监听 loopback。回归、源库和两个恢复库分别隔离。Worker 使用真实入口与 Fake Provider，发送计数记录在数据库外。恢复演练使用实际 `pg_dump` 与 `psql`，演练以 4 个合成并发槽验证历史 unknown 占用后仍可接收新任务。全量回归单独验证默认 2 个槽的规则。[本机验收摘要](evidence/M3-B02/local-postgresql-summary.json)

| 场景 | 本机与 ECS 结果 |
|---|---|
| API、Worker 普通重启 | PASS，原幂等回放返回已成功结果，仍保持停派发 |
| Worker 发送前崩溃 | PASS，在领取后、发送标记前退出 91。本机测试监督程序及 ECS Docker 均自动重启 Worker。租约到期后合法请求只发送一次 |
| Worker 发送后崩溃 | PASS，Provider 返回后、结果入库前退出 91。本机测试监督程序及 ECS Docker 均自动重启。任务转为 `delivery_uncertain`，保留一笔 unknown 和原 attempt，0 次重发 |
| PostgreSQL 普通重启 | PASS，数据库身份与 epoch 保持，停派发时旧合法队列未送。审核恢复后再重启 API、Worker、PostgreSQL，原任务无需新的批准便成功发送一次 |
| 实际旧快照与错误启动顺序 | PASS，备份后源库实际发送了备份时的 queued。恢复到新库后仍看到同一任务 queued、旧开关开及相同的旧 epoch。提前启动 Worker 实际 Fake 调用 0 次 |
| 撤下外部标记再恢复 | PASS，目标库标记缺失与发布不匹配的新 epoch 两种情况下均提前运行 Worker，0 次调用。恢复出的 dispatching 未在隔离前被例行清理 |
| 审核与显式停止 | PASS，单独打开库内布尔值不派发。无确认参数拒绝恢复。审核解除后只发送一条新任务 |
| 恢复后状态与费用 | PASS，旧 queued 和 dispatching 均为 unknown；attempt 分别为 0、1。原成功记录与崩溃产生的历史 unknown 的请求、attempt、预留、原费用事件摘要一致。预算持有额及支出与状态一致，重复 operation ID 返回原墓碑 |
| 数据库迁移 | PASS，实际 PostgreSQL 从早期迁移建到 0005、写入旧开关再到 0006，旧开启位无法单独派发。另有 SQLite 从头重复升至 head 回归 |
| 标记故障与发送边界 | PASS，单测覆盖缺失、畸形、符号链接、错误 epoch、错误 DB 绑定，以及写完发送标记后撤下外部标记 |
| 真实网络发送 | 真实 DeepSeek、邮件、短信均为 0。每端 Worker 演练各 6 次 Fake 调用，两个恢复目标旧任务均未调用 Fake Provider |

本机 SQLite 回归为 208 通过、7 项 PostgreSQL 专属跳过。实际 PostgreSQL 运行 215 通过、0 跳过、6 条既有依赖警告。Ruff 检查通过。客户端兼容脚本 19 项、请求构造 5 项、黄金请求字节 30 项通过，正式 Android App 未修改。

本机首轮演练把内容加密及并发参数传入全套回归，修复为独立测试数据库及回归参数后通过。次轮本机 HTTP 夹具的 JSON 解析失败，限定夹具直接使用 loopback 后重跑全套通过。

ECS 起初仅完成只读预检。整包源码传输先被自动审查拒绝，理由为缺少明确传输授权。用户随后批准仅传送本阶段差异。实际提交为 10 个既有文件的补丁与 8 个新增代码／合成测试文件，应用于 ECS 内既有 M3-B.0.1 基线的全新副本。

ECS 在 `/opt/qingshiji-m1-test/m3b02-20261118-40fc/backend` 创建独立项目 `qingshi-m3b02-1df75d939f` 与专用卷 `qingshi-m3b02-1df75d939f_pgdata`。PostgreSQL 17.4 全套 215 通过、0 跳过、6 警告（157.94 秒）。真实 Docker 重启策略在两次注入崩溃后分别重新拉起 Worker，本阶段的 API、Worker 和数据库只在隔离内网上运行，均无宿主端口映射。测试结束后撤下部署标记，停止全部本阶段容器并保留新旧卷。M3-A、M3-B.0、M3-B.0.1 的容器和卷未在本阶段启动、迁移或覆盖。原始日志与 SQL 备份留在服务器私有目录。[ECS 脱敏验收摘要](evidence/M3-B02/ecs-postgresql-summary.json)

## 实际修改文件

| 类型 | 路径 |
|---|---|
| 绑定、授权与 Worker | `backend/app/{dispatch_gate,config,db,queue,worker,ai_admin}.py`，`backend/migrations/versions/0006_dispatch_gate.py` |
| 操作与配置 | `backend/ops/{ai_maintenance,dispatch_epoch}.py`，`backend/compose.yaml`，`backend/ops/m3b0/compose.yaml`，`backend/.dockerignore`，`backend/.gitignore` |
| 回归与恢复演练 | `backend/tests/{test_auth,test_m3b01,test_dispatch_gate}.py`，`backend/ops/m3b02/{compose.yaml,validate.py,drill_data.py,worker_probe.py}` |
| 文档与证据 | `backend/README.md`，`backend/ops/m3b0/README.md`，本报告、探针方案及本机和 ECS PostgreSQL 摘要 |

## 真实调用预检与未决项

- **BLOCKED M3-B.1。** 重新核对官方 USD/CNY 模型价，建议首轮一张合成餐食图片及一条合成食谱请求，USD 每次预留 $0.32、共 $0.64。另需验证供应商实际账户能在 $0.70 内限制费用。本阶段仅完成预检和方案。[小额探针计划](M3-B1-probe-plan.md)
- **UNVERIFIED 恢复范围。** 未进行物理 PGDATA/PITR 回退、宿主机掉电、跨宿主隔离、生产最小权限角色验证或源库完全丢失后的 RPO 账目恢复。未重新读取旧里程碑卷中的历史账本。
- **UNVERIFIED 真实费用。** 供应商账户余额、币种、账户硬上限、异常请求计费、线上完整输入 Token 上界、实际出账时点和真实视觉／食谱效果均未验证。保留历史阶段尚未实测的 KMS、内容密钥轮换和 Android 到 ECS 的可信 HTTPS。
- DeepSeek Provider 仍默认关闭。未设置真实 Key，未推送 Git，未修改阿里云 DNS 或安全组。
