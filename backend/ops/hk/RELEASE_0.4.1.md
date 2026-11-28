# 香港 0.4.1 后端候选与发布方案（未部署）

更新日期 2026-11-26（Asia/Shanghai）。最终候选源码 `47b9f5a54e3d23b84b0bec332e55e905c4a746d6`，与 Android vc55 同一提交。

**本文是候选归档和获批维护窗口的操作模板，不是生产变更批准。** 本轮只构建并验证候选、执行本机隔离 PostgreSQL 演练及用合成环境校验 Compose。没有部署香港生产、没有迁移生产数据库、没有启动生产 API/Worker/维护服务、没有真实 AI 调用、没有 Push。

## 1. 已固定的候选与回滚身份

| 项目 | 已核验值 |
| --- | --- |
| 候选源码 | `47b9f5a54e3d23b84b0bec332e55e905c4a746d6` |
| 平台 / UID / 迁移头 | `linux/amd64` / `10001` / 单头 `0014` |
| 候选 manifest digest | `sha256:105461d460b12c3d230667f68a5689aa419229f07981045f1664ccaf8b8a54dd` |
| 候选 OCI config digest | `sha256:95ca71a426d2abc809017059e4179d724f0a5d83aca4f8e63f6f018f15524615` |
| OCI 归档 SHA-256 | `59234fb266ea5df15f580ad476f6f9e21479921c0a01e52aa6fcebb453a26140`，78,049,280 字节 |
| 本机候选归档 | [`qingshiji-0.4.1-47b9f5a-linux-amd64.oci.tar`](../../validation-evidence/qingshiji-0.4.1-47b9f5a-linux-amd64.oci.tar)，归档标签 `qingshiji-backend:0.4.1-47b9f5a` |
| 静态校验 | 复用已验证的 15 层，重制 `COPY app app` 一层。重新校验 manifest、config、全部层、未压缩 diff ID、UID 及运行时 49 个文件与源码逐字节相等。`/app` 层无密钥、凭据、SQLite 或 Git 文件 |
| 目标环境验证 | 待在获批路径导入本次精确归档，并用 `--network none --read-only` 核对 UID 和迁移头。此前 `98dbf8c` 的 OCI 导入证据只适用于旧归档 |
| 当前 0.4.0 回滚镜像 | `qingshiji-backend@sha256:a8339fa0d19713b1aa7d00a6d9c8617bc205cfcf1ba05d6414bbce03fd45a546`，标签 `qingshiji-backend:0.4.0-9c3cd52`；执行时仍须现场复核 |
| Compose 合成配置 | 候选及“回滚到 0.4.0、保留维护服务”两种组合均通过 `check_release_config.py release`；最终候选的 Compose 文件相同。窗口内用本次 digest 重新核对 |

香港现存 0.4.1 早期镜像 `98dbf8c` 缺少删除修复。其导入和配置验证见 [历史镜像证据](../../../docs/reports/evidence/qingshi-041-postgresql/hk-image-results.json)。本次归档留在本机，发布前须确认获批的取回路径并核定实际镜像 ID、manifest、revision、平台与归档 SHA-256。

## 2. `0014` 变更及已完成的隔离演练

`0013 → 0014` 只新增四个普通 B-tree 索引，不修改业务行：

- `ai_requests(user_id, created_at)`；
- `auth_challenges(expires, id)`；
- `auth_sessions(refresh_expires, id)`；
- `auth_rate_limits(window, key)`。

本机隔离 PostgreSQL 17.4 已完成 `0013 → 0014 → 0014 → 0013 → 0014`，并从恢复出的 `0013` 备份再次升级。升级前后 33 张业务表摘要一致、103 项约束身份一致；`0013` 和 `0014` custom-format 备份均成功另库恢复。六个 `0013/0014` 索引均有效并被实际 `EXPLAIN ANALYZE` 计划使用。全量后端最终为 430 passed。详见 [0.4.1 PostgreSQL 验收](../../../docs/reports/ANDROID_RELEASE_HISTORY.md#report-qingshi-0-4-1-postgresql)。

普通 `CREATE INDEX` 会阻塞写入；降级 `DROP INDEX` 也需要维护窗口。合成小规模耗时不能用于推算生产停写时长。生产只允许显式迁移一次，不通过 API 启动自动迁移，不在生产做重复升级或降级演练。

## 3. 获批维护窗口的执行前置条件

1. 核对候选批准引用和旧镜像均可取回，平台/revision/ID 与第 1 节一致。用最终归档完成精确镜像导入及无网络、只读冒烟后，同步同一提交的 Compose 文件。
2. 现场只读确认数据库起点恰为 `0013`，四个 `0014` 索引缺席且不存在同名错误定义；记录长事务、锁、磁盘及所有写入入口。
3. 保持 Mock、`ALLOW_REAL_AI=false`，停止派发；不执行 `resume-reviewed`、预算授权或任何供应商探针。
4. 记录去标识业务摘要：账号、会话、同步表、请求/attempt/reservation、预算、费用账本、发送授权/消费及历史 ¥2.20 `unknown`。不得修改或清零历史 `unknown`。
5. 健康密钥和 AI 内容密钥保持原文件、权限和离线副本；禁止换钥。候选运行配置继续使用 `compose.release.yaml`，禁止启动时 build/pull 或自动迁移。
6. 真机未通过项不得由本文替代；Android 验收状态见 [0.4.1 发布集成记录](../../../docs/reports/ANDROID_RELEASE_HISTORY.md#report-qingshi-0-4-1-release-integration)。

以下命令仅在实际获批后执行。`HK_ENV_FILE` 沿用原受限文件，不能把其内容或完整生产 Compose JSON 写入日志。

```bash
set -euo pipefail
cd /opt/qingshiji-hk/backend
export QINGSHI_IMAGE_REF='approved.repository/qingshi-backend@sha256:105461d460b12c3d230667f68a5689aa419229f07981045f1664ccaf8b8a54dd'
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

在同一隔离 `0014` 库切换两版 API 后，vc55 的删除意图可在 0.4.0 上按服务器返回的修订号继续提交。vc51/vc53 连接新服务也通过。旧客户端与旧服务器的组合仍有原来的创建确认丢失缺陷。若需回滚，记录该组合的风险，出现同步删除异常时优先恢复修复后的镜像。证据见[发布集成记录](../../../docs/reports/ANDROID_RELEASE_HISTORY.md#report-qingshi-0-4-1-release-integration)。

### 确需数据库降级到 `0013`

这不是默认回滚。必须另开停写窗口、重新备份并确认没有依赖新增索引的运维决策，再用包含 `0014` 的候选迁移工具显式执行 `alembic downgrade 0013`，复核四个索引已删除、两个 `0013` 索引保留及业务摘要不变。随后仍按直接启动方式恢复 0.4.0。

### 事故恢复

custom dump 恢复只用于另行批准的事故处置。先保全当前状态和停写后的新业务，核对时间点、账号、账本及密钥，禁止用旧备份覆盖停写后合法数据。历史 ¥2.20 `unknown` 不得借回滚或恢复改写。

## 7. 当前未放行的生产事项

- 本机已生成并核对最终 OCI。获批后验证目标 daemon 的精确归档导入与无网络冒烟。观察时生产仍为 `0013`，`PROVIDER=mock`、`ALLOW_REAL_AI=false`，派发关闭，在途任务为零。
- 生产窗口的新 `0013` 备份、隔离恢复、停写最终备份和实际 `0014` 迁移尚未执行。
- Android 状态见[真机验收记录](../../../docs/reports/ANDROID_RELEASE_HISTORY.md#report-qingshi-0-4-1-device-acceptance)。
