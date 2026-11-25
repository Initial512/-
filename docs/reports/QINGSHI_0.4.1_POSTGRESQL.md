# 轻食记 0.4.1 PostgreSQL 与同步验收

日期：2026-11-25（Asia/Shanghai）。最终代码基线：`98dbf8c2365bb8eb60dd1933d648f1f5b36cb8d5`；性能开发基线为 `ab35cc7`，云恢复修复为 `f4c5ea1`。

## 结论与边界

隔离 PostgreSQL 17.4 全量后端最终 **430 passed、0 failed、0 skipped**，`0013/0014` 实际迁移、重复升级、降级重升、custom-format 备份恢复、索引执行计划、注销并发、发送额度及云同步专项均通过。

本机临时实例仅监听 `127.0.0.1:5432`，使用独立数据库和随机 schema；`PROVIDER=mock`、`ALLOW_REAL_AI=false`，没有真实 AI、生产写入、机主数据或历史 ¥2.20 `unknown` 修改。PostgreSQL 官方 17.4 源码 SHA-256 为 `c4605b73fea11963406699f949b966e5d173a7ee0ccaef8938dec0ca8a995fe7`。所有性能数字只代表本机合成数据，不是生产预估值或真机结果。

## 1. 全量后端与测试修正

最终运行：`430 passed, 6 warnings in 55.07s`。原始 JUnit SHA-256 为 `f6cec22d1e3640497b957f988b2f1be1f1cfe54a58baaf0f46f82eb721bde036`；仓库只保留套件计数摘要，完整 XML 留在 `/private/tmp/qingshi-release-041/evidence/postgres-full-final.xml`。

首轮为 428 passed、2 failed。失败来自 `2f6e4ac` 新增识别入口默认 4 并发上限：两个旧用例仍以 20 个同时进行的 HTTP 请求要求全部 202，实际返回预期的 429 `rate_limited`。仅将两组测试改为默认 4 个工作线程，仍各执行 20 次建单/重放并保留全部账务、幂等及状态断言；应用代码和生产上限未改。两个定向用例随后通过，完整套件重跑全部通过。首轮日志和最终日志均保留。

## 2. `0013/0014` 迁移及备份恢复

独立 schema：`migration_dc62534c3cc24f38aea432e13dded75e`。

| 顺序 | 操作 | 本机合成环境耗时 ms |
| --- | --- | ---: |
| 1 | 建到 `0013` 并写入合成账号、AI、认证和健康同步行 | 115.167 |
| 2 | `0013 → 0014` | 9.250 |
| 3 | 重复 `upgrade 0014` | 5.263 |
| 4 | `0014 → 0013` | 5.877 |
| 5 | 再升 `0014` | 6.332 |
| 6 | 恢复 `0013` 备份后再升 `0014` | 7.120 |

- 每一步业务行均未改变：33 张业务表规范化摘要均为 `59d7b3b485b06ce074d7a89f5b8f60a85c19afad61992d4e1ad727fdac31c66e`。
- 103 项约束的名称、类型、表/键、验证及外键动作摘要一致。恢复后 PostgreSQL 可能对 CHECK 数组采用不同但等价的文本反解析，因此没有以文本形式差异误判约束变化。
- 六个 `0013/0014` 索引定义、列、谓词及 valid/ready/live 均正确；降级仅移除 `0014` 四个索引。
- `0013` custom dump：96,782 bytes，SHA-256 `34121cf07166a26f4593664de71085c5442a5977a13d6cf1a077a1fe2e6bab98`。
- `0014` custom dump：98,522 bytes，SHA-256 `243e1e7fb860d598ba947a9ff0a2dc095939b4f3d7d1ebf7e98a026c9019ec0e`。
- 两份 dump 均通过 `pg_restore --list`、`--single-transaction --exit-on-error` 另库恢复；恢复后数据/约束摘要一致。`0013` 恢复库再升级也通过。dump 仅含合成数据，保留在受限临时目录，不提交仓库。

这些耗时只证明小规模语义与事务行为，不用于估计香港生产停写时间。普通 `CREATE INDEX`/`DROP INDEX` 仍需停写、锁超时和现场备份。

## 3. 注销与其他账号 AI 队列并发

场景：账号 A 有 2,000 条终态历史及已成功结算的账务；账号 B 同时执行 40 个识别任务，全程 FakeProvider。

| 指标 | 实测 |
| --- | ---: |
| A 终态内容清理 | 42.156 ms，5 SQL，**0 次全局 `ai_control` 锁** |
| B 控制锁 SQL 耗时 P50 / P95（含等待和数据库往返） | 0.284 / 0.411 ms |
| B `run_one` P50 / P95 | 5.244 / 7.370 ms |
| 清理窗口内完成的 B 任务 | 5 |
| B 完成吞吐 | 175.781 tasks/s，40/40 succeeded |
| 数据与账务 | A 的 payload/result/legacy result 均为 0，保留 2,000 墓碑；预算、reservation、账本不变 |

清理后的 `ai_requests.result` 是 ORM 读取为 `None` 的 JSON `null`；验收按 ORM 值核对，不把 PostgreSQL `IS NOT NULL` 的 JSON 空值误作敏感正文。独立队列基准的 20 用户、80 任务吞吐为单 Worker 33.72 tasks/s、双 Worker 41.35 tasks/s；不与上述不同口径场景混比。

## 4. `EXPLAIN ANALYZE` 与发送额度

合成规模：目标账号 20,000 条 AI 历史、全库 40,000 条 AI 历史；三类认证表各 20,000 行。`enable_seqscan/indexscan/bitmapscan` 全部保持 `on`，没有通过关闭顺序扫描伪造索引命中。

| 实际查询 | 命中索引 | 执行 ms | 结果 |
| --- | --- | ---: | --- |
| 最近一分钟 AI 建单计数 | `ix_ai_requests_user_created`，Index Only Scan | 0.010 | 120 |
| held + price reservation | `ix_ai_reservations_state_price`，Bitmap Index Scan | 0.054 | 1,000 |
| 到期注销选择 | `ix_users_deleting_overdue` | 0.040 | LIMIT 100 |
| challenges 过期 DELETE 子查询 | `ix_auth_challenges_expires_id` | 0.289 | 删除 100 后回滚 |
| sessions 过期 DELETE 子查询 | `ix_auth_sessions_refresh_expires_id` | 0.279 | 删除 100 后回滚 |
| rate limits 过期 DELETE 子查询 | `ix_auth_rate_limits_window_key` | 1.236 | 删除 100 后回滚 |

认证 DELETE 使用代码中的 `key IN (SELECT ... ORDER BY ... LIMIT 100)` 形态，执行后回滚，三表最终仍各 20,000 行。完整节点、Shared Hit/Read 和其他 Buffers 见 JSON。

`send_limits.available` 实际捕获 2 条 SQL：用户及全局剩余 2,700，真实且未消费 pending 为 1,000，返回及独立计算均为 **1,700**。调用 7.296 ms；两条计划执行分别为 0.003 ms、5.675 ms。没有执行真实发送或额度消费。

## 5. 云同步 SQL、事务、分页和并发

SQL 数不含事务控制；括号内为加一次 BEGIN 和一次 COMMIT 的完整口径。

| 操作 | SQL（含事务控制） | 事务 ms | 调用 ms |
| --- | ---: | ---: | ---: |
| 新 Push 20 | 147（149） | 22.735 | 22.925 |
| 重放 20 | 6（8） | 4.026 | 4.248 |
| 新 Push 50 | 357（359） | 82.333 | 82.703 |
| 重放 50 | 6（8） | 1.949 | 2.136 |

两次重放响应与首次完全一致，records、versions 和 cursor 均未增加。批量预取消除了按 operation 重复读取；每行版本、变更和结果写入仍按现有账务/历史语义保留，不强行追求此前预估 SQL 数或时延。

- Bootstrap limit 6：`6/6/6/2`，共 20 个唯一实体，snapshot cursor 21；跨账号使用 snapshot 返回 404。
- Pull limit 5：`5/5/5/5/1`，cursor 精确连续为 1–21；营养计划当前记录和历史版本的 `confirmed_order` 一致。
- 8 账号并发，每账号 5 轮、每轮 Push 10 条并 Pull：400/400 accepted/pulled，40 Push + 40 Pull，总耗时 0.3655 s。Push P95 75.689 ms，Pull P95 10.499 ms；每账号 records/versions/changes 均 50，revision 全为 1、最终 cursor 均 50。跨账号复用相同逻辑实体、operation 和 batch ID 仍保持隔离。

## 6. `f4c5ea1` 同账号云恢复

客户端定向 Node/SQLite 测试 **29/29 通过**，覆盖：

- 三代营养计划逆序及重复拉取按依赖应用，缺父记录整批回滚；
- 父计划删除等待子计划解除引用；
- bootstrap 子计划先出现、父计划跨页后出现，第二次请求中断时不提交 offset/cursor，重取后完整恢复且重复记录幂等；
- 增量 pull 后续页才出现父计划时才提交缓冲记录和 cursor；
- bootstrap/pull 最终缺父记录均不推进游标或实体版本；
- 批量预取 SQL、历史记录、跨账号切换及不调用 AI 的边界。

完整客户端门禁也通过：Node 939 passed / 2 skipped，Jest 42 套件 / 417 用例通过，typecheck、lint、架构、秘密扫描和生产 Bundle 审计通过。上述客户端定向用例使用真实 SQLite 与模拟 HTTP。

另用两个设备会话、真实本地 HTTPS、迁移到 `0014` 的独立 PostgreSQL 和空白 Node/SQLite 数据库联通验证同一合成账号恢复。父计划晚于子计划跨页到达，Bootstrap 和增量 Pull 第二页响应各模拟丢失一次。客户端未提前推进游标，重试后恢复 103 条实体，最终游标与服务端同为 105；旧餐食可见、体重和计划更新对齐、历史计划 revision/confirmed_order 保留且无回声 Push。最终外键检查零违规，恢复端 SQLite 实测 `FULL`、`secure_delete=ON`、`foreign_keys=ON`。Android 真机同账号恢复仍待设备连接。

## 7. 证据索引

- [最终全量日志](evidence/qingshi-041-postgresql/postgres-full.log) · [首轮失败日志](evidence/qingshi-041-postgresql/postgres-full-initial-failed.log) · [JUnit 摘要](evidence/qingshi-041-postgresql/postgres-summary.xml)
- [迁移结果](evidence/qingshi-041-postgresql/migration-results.json) · [迁移日志](evidence/qingshi-041-postgresql/migration.log) · [复现脚本](evidence/qingshi-041-postgresql/migration_validate.py)
- [注销并发结果](evidence/qingshi-041-postgresql/account-lock.json) · [复现脚本](evidence/qingshi-041-postgresql/account_lock_ab.py)
- [执行计划与同步结果](evidence/qingshi-041-postgresql/plan-sync-results.json) · [原始日志](evidence/qingshi-041-postgresql/plan-sync.log) · [复现脚本](evidence/qingshi-041-postgresql/plan_sync_validate.py)
- [队列基准](evidence/qingshi-041-postgresql/queue-perf.json) · [香港候选镜像结果](evidence/qingshi-041-postgresql/hk-image-results.json)
- [客户端完整门禁](evidence/qingshi-041-postgresql/client-verify.json) · [同账号 HTTPS 联通恢复](evidence/qingshi-041-postgresql/same-account-recovery.json)
