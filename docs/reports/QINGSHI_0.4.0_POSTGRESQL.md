# 轻食记 0.4.0 PostgreSQL 专项验证

日期：2026-11-24（Asia/Shanghai）。验证代码基线为 `7e3c1ab41be230b4b749512b1fa1abffe87053bd`。

## 结论

隔离 PostgreSQL 17.12 全量回归 **423 passed、0 failed、0 skipped**，耗时 57.61 秒。云同步、账号清理、多用户额度隔离、认证会话、队列状态与预算并发专项均通过。`0013` 迁移往返和索引执行计划验证通过，未发现 PostgreSQL 发布阻断项。

## 隔离边界

- 使用本地临时 PostgreSQL 17.12（`server_version_num=170012`），仅监听 `127.0.0.1:5432`；新建独立数据库 `qingshi_040`，每个用例使用独立 schema。没有连接香港服务器或生产数据库。
- `QINGSHI_AUTH_TEST_DATABASE=postgresql+psycopg://initial512@127.0.0.1:5432/qingshi_040`，`PROVIDER=mock`、`ALLOW_REAL_AI=false`。测试网络限制仅放行该本机数据库连接，未调用真实 AI。
- 首轮因测试库尚未创建而出现 271 个夹具错误，未执行业务断言；创建隔离库后完整重跑并仅采用最终通过结果。临时实例已正常停止，PID 文件已消失。
- 没有改动 SQLite 持久性、认证撤销策略、应用代码或 UI，没有清理历史 ¥2.20 unknown。

## 回归覆盖

| 专项 | 结果 |
| --- | --- |
| 云同步 | 加密落库、相同实体 ID 的跨账号隔离、批次/操作幂等、整批冲突回滚、快照不可变、三方合并、删除/reset 代际隔离及 PostgreSQL 快照/游标提交顺序全部通过 |
| 账号清理 | `deleting_overdue` 指标、分批定期清理、认证保留数据清理及健康同步关联行最终清除全部通过 |
| 认证及额度 | 多用户任务隔离、会话即时撤销、刷新并发、额度竞争不超预留、发送名额原子消费及历史 unknown 保留全部通过 |
| 队列及异常 | 幂等预约、单任务单 Worker、`SKIP LOCKED`、租约恢复、发送边界、失败释放/未知保留和轮询恢复全部通过 |

完整结果为 423 项，其中纯逻辑、离线 FakeConnection 以及显式 SQLite 专用用例仍按各自夹具运行；本结果不将其冒充为 PostgreSQL 数据路径覆盖。6 条警告为既有 Starlette/AnyIO 和 Pydantic 弃用提示，无测试失败。

## 0013 迁移及索引

在独立 schema `migration_61a02a0b2fbb4e9f8a9081b7292fda86` 中，以 `0012` 建立合成用户、预算、预约和健康同步记录，然后依次执行 `0012 → 0013 → 0012 → 0013 → 0013`：

- 每一步前后的九张业务表规范化行摘要均为 `8b40db9cea1df640ecb40f546b9907b331d34f78a2e5d75ca1e580ffcc409df5`；迁移仅改变索引及 Alembic 版本，没有修改合成业务数据。
- `ix_ai_reservations_state_price` 为有效、可用的 B-tree `(state, price_version)` 索引；执行计划为 `Index Scan`。
- `ix_users_deleting_overdue` 为有效、可用的 B-tree `(delete_after) WHERE status = 'deleting'` 部分索引；执行计划为 `Index Only Scan`。
- 实际 Alembic 唯一迁移头为 `0013`，回退至 `0012` 后两个新增索引均移除；重复升级 `0013` 成功且数据不变。

本验证只证明迁移语义和小型合成数据的一致性，不提供生产表规模的锁等待或停机时长估计。正式迁移仍须按发布手册完成停写、备份/恢复演练、锁超时及回滚审批。

## 证据

- 原始测试输出：`docs/reports/evidence/qingshi-040-postgresql/postgres-full.log`
- 规范化测试汇总：`docs/reports/evidence/qingshi-040-postgresql/postgres-summary.xml`
- 迁移/索引原始结果：`docs/reports/evidence/qingshi-040-postgresql/migration-results.json`
- 复现脚本：`docs/reports/evidence/qingshi-040-postgresql/migration_check.py`
- 原始完整 JUnit XML SHA-256：`f759027cf6b19c6c98bbbd3df55c2961c98db8cbca174731610549adce86deb1`；保存在本机 `/private/tmp/qingshi-pg040/postgres-full.xml`，不提交包含本机用户名路径的原始 XML。
