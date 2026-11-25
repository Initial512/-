# 香港 0.4.1 后端候选与发布方案（未部署）

日期：2026-11-25（Asia/Shanghai）。功能候选提交：`98dbf8c2365bb8eb60dd1933d648f1f5b36cb8d5`，基于性能开发结束提交 `ab35cc7`。

**本文是候选归档和获批维护窗口的操作模板，不是生产变更批准。** 本轮只构建并验证候选、执行本机隔离 PostgreSQL 演练及用合成环境校验 Compose。没有部署香港生产、没有迁移生产数据库、没有启动生产 API/Worker/维护服务、没有真实 AI 调用、没有 Push。

## 1. 已固定的候选与回滚身份

| 项目 | 已核验值 |
| --- | --- |
| 候选源码 | `98dbf8c2365bb8eb60dd1933d648f1f5b36cb8d5` |
| 平台 / UID / 迁移头 | `linux/amd64` / `10001` / 单头 `0014` |
| 候选 manifest digest | `sha256:c19d2361016728c69097610e176065a7f8fd6145899ee541a65f613bf811e2cc` |
| 候选 OCI config digest | `sha256:046f3c9c29de66f72efe68c12eae9db50a695f040abb1ab87624f50ebc57bba3` |
| OCI 归档 SHA-256 | `d3458d2447a9d8bcdb4e759041a523343485a55b5dd027936c7d19abce6280b0` |
| 香港受限归档 | `/var/backups/qingshiji-hk-0.4.1-candidate-98dbf8c/qingshi-backend-0.4.1-linux-amd64.oci.tar` |
| 实际 OCI 导入验证 | 镜像 ID 与上述 manifest digest 一致；`qingshiji-candidate-oci:0.4.1-98dbf8c`；`--network none`、只读根文件系统下 UID/迁移头通过 |
| 香港目标 daemon 只读复核 | `qingshiji-candidate-oci@sha256:c19d2361016728c69097610e176065a7f8fd6145899ee541a65f613bf811e2cc` 与 0.4.0 回滚 digest 均可直接解析，归档 SHA-256、候选 revision 与架构一致 |
| 内容边界 | 未上传镜像仓库；OCI 层扫描未发现 `.env`、`private-state`、内容密钥、凭据 JSON 或 Git 数据 |
| 当前 0.4.0 回滚镜像 | `qingshiji-backend@sha256:a8339fa0d19713b1aa7d00a6d9c8617bc205cfcf1ba05d6414bbce03fd45a546`，标签 `qingshiji-backend:0.4.0-9c3cd52`；执行时仍须现场复核 |
| Compose 合成配置 | 候选及“回滚到 0.4.0、保留维护服务”两种组合均通过 `check_release_config.py release`；只执行 `config`，未执行 `up` |

候选完整证据见 [hk-image-results.json](../../../docs/reports/evidence/qingshi-041-postgresql/hk-image-results.json)。香港已有可解析的本地 digest 引用和对应 OCI 归档，供获批维护窗口使用。生产执行前须确认批准的镜像来源并再次核定实际镜像 ID、digest、revision、平台及归档 SHA-256。

## 2. `0014` 变更及已完成的隔离演练

`0013 → 0014` 只新增四个普通 B-tree 索引，不修改业务行：

- `ai_requests(user_id, created_at)`；
- `auth_challenges(expires, id)`；
- `auth_sessions(refresh_expires, id)`；
- `auth_rate_limits(window, key)`。

本机隔离 PostgreSQL 17.4 已完成 `0013 → 0014 → 0014 → 0013 → 0014`，并从恢复出的 `0013` 备份再次升级。升级前后 33 张业务表摘要一致、103 项约束身份一致；`0013` 和 `0014` custom-format 备份均成功另库恢复。六个 `0013/0014` 索引均有效并被实际 `EXPLAIN ANALYZE` 计划使用。全量后端最终为 430 passed。详见 [0.4.1 PostgreSQL 验收](../../../docs/reports/QINGSHI_0.4.1_POSTGRESQL.md)。

普通 `CREATE INDEX` 会阻塞写入；降级 `DROP INDEX` 也需要维护窗口。合成小规模耗时不能用于推算生产停写时长。生产只允许显式迁移一次，不通过 API 启动自动迁移，不在生产做重复升级或降级演练。

## 3. 获批维护窗口的执行前置条件

1. 核对候选批准引用和旧镜像均可取回，平台/revision/ID 与第 1 节一致；同步同一提交的 Compose 文件但不启动服务。
2. 现场只读确认数据库起点恰为 `0013`，四个 `0014` 索引缺席且不存在同名错误定义；记录长事务、锁、磁盘及所有写入入口。
3. 保持 Mock、`ALLOW_REAL_AI=false`，停止派发；不执行 `resume-reviewed`、预算授权或任何供应商探针。
4. 记录去标识业务摘要：账号、会话、同步表、请求/attempt/reservation、预算、费用账本、发送授权/消费及历史 ¥2.20 `unknown`。不得修改或清零历史 `unknown`。
5. 健康密钥和 AI 内容密钥保持原文件、权限和离线副本；禁止换钥。候选运行配置继续使用 `compose.release.yaml`，禁止启动时 build/pull 或自动迁移。
6. 真机未通过项不得由本文替代；Android 验收状态见 [0.4.1 发布集成记录](../../../docs/reports/QINGSHI_0.4.1_RELEASE_INTEGRATION.md)。

以下命令仅在实际获批后执行。`HK_ENV_FILE` 沿用原受限文件，不能把其内容或完整生产 Compose JSON 写入日志。

```bash
set -euo pipefail
cd /opt/qingshiji-hk/backend
export QINGSHI_IMAGE_REF='approved.repository/qingshi-backend@sha256:c19d2361016728c69097610e176065a7f8fd6145899ee541a65f613bf811e2cc'
dc=(
  docker compose --project-name qingshi-hk --env-file "$HK_ENV_FILE"
  -f compose.yaml -f ops/hk/compose.yaml -f ops/hk/compose.release.yaml
)
"${dc[@]}" config --quiet
"${dc[@]}" config --format json | python3 ops/hk/check_release_config.py release
```

## 4. 备份、停写和一次性迁移

1. 在新的受限目录生成 `0013` custom-format 备份，保存大小、SHA-256 和 `pg_restore --list`。使用 PostgreSQL 17 工具；备份和恢复日志不得包含健康正文或密钥。
2. 在无生产写入口、无供应商出口、无 Worker 的隔离 PostgreSQL 17 实例，将备份恢复到一个全新空库：`pg_restore --single-transaction --exit-on-error`。核对迁移号、33 张业务表、约束、账号隔离、预算/账本及历史 `unknown`，随后在该副本演练 `upgrade 0014` 和只读索引验收。
3. 优雅停止 Worker 和 account-maintenance，再停止 API；保持原 DB、Caddy、卷和密钥不变。确认无派发中任务、有效租约和其他业务写入。取停写后的最终备份；若与已演练备份不同，必须重新恢复验证。
4. 确认起点仍为 `0013` 后，只执行一次显式迁移：

```bash
"${dc[@]}" run --rm --no-deps --pull never -T \
  -e 'PGOPTIONS=-c lock_timeout=5s -c statement_timeout=300s -c transaction_timeout=600s' \
  --entrypoint alembic api upgrade 0014
"${dc[@]}" run --rm --no-deps --pull never -T \
  --entrypoint alembic api current
```

备份不完整、恢复失败、起点错误、锁冲突、超时、非零退出、版本或索引定义错误、业务摘要异常、真实出站请求出现时，立即停止。不得盲目重试、手工修改 `alembic_version` 或启动整栈触发迁移。

## 5. 迁移后只读验收与分阶段启动

```sql
SELECT version_num FROM alembic_version; -- 必须仅为 0014
SELECT c.relname, pg_get_indexdef(i.indexrelid), i.indisvalid, i.indisready, i.indislive
FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN (
  'ix_ai_requests_user_created',
  'ix_auth_challenges_expires_id',
  'ix_auth_sessions_refresh_expires_id',
  'ix_auth_rate_limits_window_key',
  'ix_ai_reservations_state_price',
  'ix_users_deleting_overdue'
)
ORDER BY c.relname;
```

四个新定义必须与第 2 节逐列一致，原 `0013` 两个索引也须保留；所有 valid/ready/live 均为真。仅有同名索引不足以通过。业务摘要和历史 `unknown` 不得因 DDL 改变。

1. `up -d --no-deps --no-build --pull never api`，核对实际镜像、live/ready、`0014` 和 Mock，确认派发关闭及零供应商请求。
2. API 健康后启动 Worker，核对无旧任务重派发、无真实 AI、无重启循环。
3. 启动 account-maintenance，核对单副本、无内容密钥挂载和正常清理日志。合法 TTL/账号清理产生的数据变化须单独解释，不能混作迁移差异。
4. 只做获批的专用账号/合成验收；不读取或清除机主记录，不上传机主健康数据。

## 6. 回滚方案

### 首选：回滚应用到 0.4.0，保留 `0014`

`0014` 只有新增索引，优先保留数据库，避免无收益地扩大锁窗口。保持 Mock 和停止派发，先停 Worker/维护服务再停 API，将 `QINGSHI_IMAGE_REF` 设为第 1 节已核验的 0.4.0 digest，仍使用 `compose.release.yaml` 的直接启动命令，按 API 健康后 Worker、再维护服务的顺序恢复。

**不要把 `compose.rollback.yaml` 用于此路径。** 该文件是旧 `0011` 应用的降级模板，会停用 account-maintenance；0.4.0 已支持健康同步和定期清理，应保留维护服务。回滚组合已用合成环境按 `check_release_config.py release` 验证通过，但实际生产执行仍须重新审批并核对现场镜像。

### 确需数据库降级到 `0013`

这不是默认回滚。必须另开停写窗口、重新备份并确认没有依赖新增索引的运维决策，再用包含 `0014` 的候选迁移工具显式执行 `alembic downgrade 0013`，复核四个索引已删除、两个 `0013` 索引保留及业务摘要不变。随后仍按直接启动方式恢复 0.4.0。

### 事故恢复

custom dump 恢复只用于另行批准的事故处置。先保全当前状态和停写后的新业务，核对时间点、账号、账本及密钥，禁止用旧备份覆盖停写后合法数据。历史 ¥2.20 `unknown` 不得借回滚或恢复改写。

## 7. 当前未放行的生产事项

- 目标 daemon 和归档已核对。观察时生产仍为 `0013`，`PROVIDER=mock`、`ALLOW_REAL_AI=false`，派发关闭，在途任务为零。镜像来源审批与现场复核留待维护窗口。
- 生产窗口的新 `0013` 备份、隔离恢复、停写最终备份和实际 `0014` 迁移尚未执行。
- Android 状态见[真机验收记录](../../../docs/reports/QINGSHI_0.4.1_DEVICE_ACCEPTANCE.md)。
