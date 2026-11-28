# 香港 0.4.0 后端部署手册

> 本手册主体是发布前的准备与操作模板，以下“未部署”“数据库 `0011`”均描述当时现场，不是当前状态。2026-11-25 后续发布集成基线为香港数据库 `0013`；复用既有 vc51 APK，最终真实功能验收见 [0.4.0 验收记录](../../../docs/reports/ANDROID_RELEASE_HISTORY.md#report-qingshi-0-4-0-final-acceptance)。任何真实 AI 派发及费用仍须单独批准。

2026-11-24；2026-11-25 更新现场准备结果（Asia/Shanghai）

**这是部署准备，不是生产变更批准。** 本轮只读核对香港现场，生成服务器内受限备份与独立健康同步密钥，完成隔离恢复/迁移和候选镜像构建。没有执行生产 Alembic、生产应用部署或真实 AI 调用，生产数据库仍为 `0011`。正式放行前仍须使用下述同一干净提交、最终 digest 和现场最终停写备份，另行批准维护窗口。

## 1. 已核对事实

| 项目 | 结果 |
| --- | --- |
| 实际迁移链 | 单头 `0013`：`0010 → 0011 → 0012 → 0013`。香港 0.3.31 的已归档基线为 `0011`，所以下一维护窗口需追加 `0012` 和 `0013`；现场仍须只读复核，不能沿用文档假称已核实。 |
| `0012` | 新建健康记录、版本、增量游标、快照、操作幂等、冲突、重置及授权表。第一次打开同步是数据面扩容，不能把它误当作只加索引。 |
| `0013` | `ai_reservations(state, price_version)` 普通 B-tree；`users(delete_after) WHERE status = 'deleting'` 部分 B-tree。两者用于预算预留匹配及到期账号清理。 |
| 同步入口 | `Caddyfile` 已包含 `/v1/sync/*`，API 对 `/v1/sync/*` 设置 `Cache-Control: no-store`。 |
| 代理安全 | API 只信任 `127.0.0.1` 的转发头，宿主 Caddy 转发到回环地址；发布覆盖不能改回 `--no-proxy-headers`。 |
| 健康内容密钥 | API 配置为 `/run/secrets/health-content.key`，只读绑定 `./private-state/health-content.key`，与 AI 内容密钥分离。`ContentVault` 要求普通非符号链接文件、32 字节、权限不含组/其他位（本地预检统一要求 0600）。 |
| 注销维护 | 独立 `account-maintenance` 每 3600 秒运行一次，单批最多 100 个账号；进程启动时立即运行。同步记录、历史版本、冲突、快照、游标、操作和重置在匿名化账号之前同一事务删除。`real-ai-status` 输出 `deleting_overdue`。 |
| 当前 AI 策略 | 发布模板只使用 Mock，`ALLOW_REAL_AI=false`，不追加 `compose.deepseek.yaml`。没有把供应商 Key 或 DeepSeek 覆盖交给 API、Worker 或维护进程。 |

已提供：

- `compose.release.yaml`：显式镜像 digest、禁止启动时构建/拉取、绕过应用自动迁移，并固定 API 代理头和维护服务启动。
- `compose.rollback.yaml`：显式旧镜像引用及 `0011` 回退所需的数据库前置条件。
- `check_release_config.py`：从 Compose 标准输入校验合并 JSON，不输出密码、Token 或环境文件；可选密钥预检只输出 SHA-256 派生的 `kid`。

发布覆盖还修正了继承环境中的无效密钥声明：Worker 没有健康密钥挂载，故显式设置 `HEALTH_CONTENT_KEY_FILE=""`；维护进程不做内容加解密，故清空内容密钥路径。只有 API 能读取健康同步密钥，Worker 保留原 AI 密钥挂载。该变更是运行配置收敛，不改客户端、AI 派发或数据库持久性。

## 2. 发布前不可省略的现场值

以下值本机无法且不应猜测，必须写入受控发布清单（密钥本身不得写入报告或 Git）：

1. 同一干净提交的 API/Worker/维护服务镜像 manifest digest。三角色共用同一运行镜像；核对 `org.opencontainers.image.revision`、平台、UID 10001 和实际镜像 ID。原运行镜像必须另存可验证的 digest 或 image ID 归档。
2. 现场 Compose 文件序列、项目名、环境文件路径、网络、`pgdata` 卷、食谱目录、Caddy 文件、派发 epoch 和原命令。基线只读输出不能包含完整 `Config.Env`。
3. `private-state/health-content.key` 的存在性、属主、0600 权限、32 字节长度和 `kid`；与原 AI `content.key` 的路径、文件 ID 和 `kid` 不同。本轮在确认健康表和健康密文均不存在、目标文件原本缺席后生成新密钥，未修改原 AI 密钥。
4. 独立离线备份中同一健康密钥的副本及恢复演练记录。没有原密钥，已有健康密文不可读取；密钥轮换不是本版本功能，禁止用新随机值覆盖旧文件。
5. 停写后的 `alembic_version`、健康同步表和索引是否存在、索引定义、各同步表行数、账号删除状态、队列/租约/预留、账本与发送消费的去标识摘要。历史 ¥2.20 `unknown` 关联和金额必须原样保留；没有供应商账单对账不得结算、释放或清零。

### 本地密钥预检（不读取内容到日志）

在获批的香港受限会话执行，不把私钥复制到开发机或构建上下文：

```bash
cd /opt/qingshiji-hk/backend
test "$(stat -f '%Lp' private-state/health-content.key 2>/dev/null || stat -c '%a' private-state/health-content.key)" = 600
test "$(wc -c < private-state/health-content.key)" -eq 32
test ! -L private-state/health-content.key
python3 - <<'PY'
from hashlib import sha256
from pathlib import Path
for name in ("content.key", "health-content.key"):
    key = Path("private-state") / name
    print(name, "kid=" + sha256(key.read_bytes()).hexdigest()[:16])
PY
```

只有预检发现**全新、尚无健康同步密文**的安装缺少密钥时，才可由负责人用 `umask 077; openssl rand -out private-state/health-content.key 32` 生成并离线备份。已有安装不得据此换钥。

## 3. 固定发布配置

从已核对的香港 `backend/` 目录运行，下面的命令只作获批后的模板；本轮只执行了 `config` 和校验，没有执行 `up` 或生产迁移。`HK_ENV_FILE` 继续使用原受限环境文件；`QINGSHI_IMAGE_REF` 必须是由镜像 `RepoDigests` 和实际 ID 双重确认的批准值。不要把真实合并 JSON 或 `--env-file` 内容写入日志。

```bash
set -euo pipefail
export QINGSHI_IMAGE_REF='approved.repository/qingshi-backend@sha256:REPLACE_WITH_VERIFIED_64_HEX_DIGEST'
export QINGSHI_ROLLBACK_IMAGE_REF='saved.repository/qingshi-backend@sha256:REPLACE_WITH_OLD_VERIFIED_DIGEST'
dc=(
  docker compose --project-name qingshi-hk --env-file "$HK_ENV_FILE"
  -f compose.yaml -f ops/hk/compose.yaml -f ops/hk/compose.release.yaml
)
"${dc[@]}" config --quiet
"${dc[@]}" config --format json |
  python3 ops/hk/check_release_config.py release
```

若旧 Worker 的镜像与旧 API 不同，另设已验证的 `QINGSHI_ROLLBACK_WORKER_IMAGE_REF`。旧镜像没有可取回 digest 时，须先按历史第十二批 A 的方案归档、恢复并分配本地回滚标签；本模板的 digest 校验在取得该证据前会故意阻断，不允许用浮动 `latest` 绕过。

`docker compose config` 必须在现场通过才能继续；本轮已用干净 HEAD 文件和现场受限环境完成官方 Compose 合并校验。使用支持 `!reset` 的 Compose 版本，并确认实际命令与模板一致。

## 4. 备份、停写与一次性迁移

1. **只读核对和隔离恢复。** 使用 PostgreSQL 17 工具取得新的自定义格式备份；`umask 077`、`pg_dump --format=custom --lock-wait-timeout=5s`，保存退出码、大小、SHA-256 和 `pg_restore --list`。在无供应商出口、无生产写入口的隔离 PostgreSQL 17 实例用 `pg_restore --single-transaction --exit-on-error` 恢复，核对数据、约束及账本。同步备份健康密钥，并验证 API 能解密一条合成或已有健康记录。
2. **保持 Mock 并停止派发。** `docker compose ... exec -T api env PYTHONPATH=/app python ops/ai_maintenance.py stop-dispatch`。记录 `real-ai-status`，确认 `dispatch_enabled=false`。不得运行 `resume-reviewed`、预算 grant 或任何 DeepSeek 探针。
3. **停止写入。** 优雅停 Worker，再停 API；保持 DB、Caddy 和原卷不变。确认无派发中任务、有效租约及待提交业务写入。保存停写后最终备份与摘要；与演练备份不同则重新恢复验证。
4. **核对迁移起点。** 必须为 `0011`，健康同步表和 `0013` 索引按实际起点缺席。检查长事务和锁。`0012` 建表与 `0013` 普通索引在迁移事务内执行；当前代码未做零停机在线迁移，必须预留维护窗口。
5. **显式执行一次。** 禁止通过启动整栈触发自动迁移：

```bash
"${dc[@]}" run --rm --no-deps --pull never -T \
  -e 'PGOPTIONS=-c lock_timeout=5s -c statement_timeout=300s -c transaction_timeout=600s' \
  --entrypoint alembic api upgrade 0013
"${dc[@]}" run --rm --no-deps --pull never -T \
  --entrypoint alembic api current
```

失败、锁冲突、超时、非零退出、版本不符或数据摘要变化均停止推进。不盲目重试、不手工改 `alembic_version`、不删除账本或健康表恢复服务。

### 迁移后只读验收

```sql
SELECT version_num FROM alembic_version; -- 仅 0013
SELECT indexname, indexdef FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN ('ix_ai_reservations_state_price','ix_users_deleting_overdue')
ORDER BY indexname;
SELECT c.relname, i.indisvalid, i.indisready, i.indislive
FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
WHERE c.relname IN ('ix_ai_reservations_state_price','ix_users_deleting_overdue');
```

两条定义应分别精确对应：

```text
CREATE INDEX ix_ai_reservations_state_price ON public.ai_reservations USING btree (state, price_version)
CREATE INDEX ix_users_deleting_overdue ON public.users USING btree (delete_after) WHERE (status = 'deleting'::text)
```

检查 `0012` 的 12 张健康同步表、主键/外键/实体类型约束。将停写摘要与迁移后摘要比较，未知预留、预算、账本和既有请求不能因 DDL 被改动。索引存在不等于有效；上述三个状态必须全为真。

## 5. 分阶段启动与观察

1. `up -d --no-deps --no-build --pull never api`，检查实际镜像、`/health/live`、`/health/ready` 和 `0013`。公网 `/v1/sync/*` 未认证应返回 401 而不是 404；不要为探针注册真实账号。
2. 在 API 健康且派发仍关闭时启动 `worker`，核对 Mock、零供应商出口和无旧任务重派发。此阶段可以启动而不恢复派发。
3. `up -d --no-deps --no-build --pull never account-maintenance`。检查单副本、命令、无内容密钥挂载和无重启循环。记录进程启动日志与 `deleting_overdue` 前后值。
4. 对已经获批的到期注销测试账号，观察实际删除：账号状态 `deleted`、邮箱清空、会话失效、12 张同步表中该用户数据全部消失。生产真实用户不应作为测试样本；如需完整时钟验证，使用授权隔离环境而不是修改生产 `delete_after`。
5. 每小时为正常轮询间隔，不能声称“实时”清理。`deleting_overdue > 0` 是待清理积压，不是单独的错误码；持续超过一个轮询周期时应告警并检查 DB/锁/日志，批次积压按现场基线另定阈值。日志只能包含事件名，不能输出 Token、密码、健康正文或密钥。

发布前后使用同一去标识脚本比较账号、会话、健康表、队列状态、attempt、预留、预算、账本及发送消费。正常账号清理或 TTL 产生的变化须单独列出，不得把它混作迁移造成的数据丢失。

## 6. 回滚边界

### 首选：应用回滚，保留 `0013`

**这不是可直接执行的免审回退。** 旧 0.3.31 代码没有健康同步和定期清理功能；在 `0013` 上继续使用旧镜像会失去新客户端同步入口和维护服务，须由负责人确认兼容性、暂时停止相关客户端入口，并做同版本旧镜像的隔离回归。

保持 Mock、停止派发，先停 Worker/维护进程再停 API。追加 `compose.rollback.yaml`，以已验证旧镜像按 API 健康后 Worker 的顺序恢复。保留 `0012` 表和 `0013` 索引，不删健康密文，不换密钥。此模式需要明确接受“旧应用不提供同步与注销清理”的降级窗口，不能把 API 健康说成云同步仍可用。

```bash
# 仅在兼容性获得批准、且旧镜像已验证后。
export QINGSHI_ROLLBACK_IMAGE_REF='saved.repository/qingshi-backend@sha256:REPLACE_WITH_OLD_VERIFIED_DIGEST'
# 0011 旧应用没有定期清理功能，明确停用该 profile 中的服务。
rollback_dc=("${dc[@]}" --profile disabled-account-maintenance-before-0012 -f ops/hk/compose.rollback.yaml)
"${rollback_dc[@]}" config --format json |
  python3 ops/hk/check_release_config.py rollback
```

### 数据库回退到 `0011`

若新客户端可能已写入健康同步数据，**不允许直接 downgrade**：`0012` 的 downgrade 会删除全部健康同步表。先停止所有新客户端同步写入并导出、核验用户数据，另行批准保留/恢复方案。仅从尚未有健康同步业务数据的维护窗口回退时，也须重新备份、停写并确认表计数/摘要为零；非空数据需要经批准的导出和独立恢复方案，不得用“已备份”代替用户数据保留证明。

```bash
# 新窗口、新备份、无健康数据丢失风险且另行批准后：
"${dc[@]}" run --rm --no-deps --pull never -T \
  --entrypoint alembic api downgrade 0011
```

回退后再次比对账号、预算、预留、账本和发送消费，确认历史 `unknown` 保持原状。备份恢复属于独立事故处置，不允许用覆盖整库的方式丢弃停写后业务数据。

## 7. 现场验证与剩余阻断

### 2026-11-25 现场结果

- 生产仍为 PostgreSQL 17.4 / Alembic `0011`，健康同步表为 0；API healthy，Worker 停止，无 account-maintenance 容器，`dispatch_enabled=false`。历史 `unknown` 预留仍为 1 条，未修改。
- 最终候选来自干净提交 `9c3cd5281a0bc86aaea3ad5861869b5735598e66` 的 Git archive，`linux/amd64`、UID 10001，OCI index digest 为 `sha256:a8339fa0d19713b1aa7d00a6d9c8617bc205cfcf1ba05d6414bbce03fd45a546`。首次构建未显式携带完整 revision，补全标签后从同一 archive 重建；最终清单只使用上述 digest。
- 旧 API revision `f34b7f1e24fc157993127e41ebd36c83471f880d`、Worker 原镜像均已归档并执行 save/load 回原 image ID；这只证明镜像可恢复，不等于旧应用兼容性或回滚演练通过。
- 生产 `0011` custom dump 为 118179 字节，SHA-256 `5e891e88aa4b14a041a1de9877edb22385ccfd930ddd1f31bc8099865e576dc1`，`pg_restore --list` 通过。在仅内部网络、无宿主端口的 PostgreSQL 17.4 副本恢复后业务聚合一致；直接升到 `0013` 与显式 `0012 → 0013` 均成功。迁移副本共 34 张表（新增 12 张健康表）、103 个约束、36 个外键、65 个索引；两个 `0013` 索引存在且 valid/ready/live 均为真，业务计数不变。
- 新健康密钥为普通非符号链接文件，UID/GID 10001、0600、32 字节，`kid=bb06d7964522bc47`；原 AI 密钥 `kid=a8138e05c82ec7b1` 未变。合成 seal/open 通过，没有解密真实健康正文。备份、最终候选、旧镜像和同一份健康密钥副本保存在服务器受限目录 `/var/backups/qingshiji-hk-0.4.0-preparation-20261125T1210CST`（0700），归档 SHA-256 复核通过；密钥未下载、未写入 Git 或 APK。
- 使用干净 HEAD 的 Compose 基础文件、发布覆盖和受限环境文件，Docker Compose 5.8.0 的 `config --quiet`、release/rollback 检查及最终 digest 引用均通过；回滚检查显式使用 `--profile disabled-account-maintenance-before-0012`。生产当前基础 Compose 与候选 HEAD 不同，正式获批部署时必须同步采用同一干净提交的发布材料，不能用旧基础文件套用新覆盖。
- Caddy 证书实际续期记录为 2026-11-25 09:28:52 CST；`notBefore=2026-11-25 08:30:18 CST`、`notAfter=2026-12-02 00:30:17 CST`，IP SAN 有效，`/health/ready` 返回 200。实际单元为 `qingshi-caddy.service`（loaded/active/running），`/usr/local/bin/caddy run` 进程监听 `*:443`；泛名 `caddy` 单元返回 `inactive` 只是查询了错误单元名，不是代理故障。

### 剩余限制

- 旧应用在 `0013` 副本上的实际 smoke 尚未完成。首次测试仅因运行镜像缺少 `httpx` 而失败：`RuntimeError: The starlette.testclient module requires the httpx package to be installed.`；这不是数据库兼容性结论。镜像 save/load 成功也不得替代旧应用回归。应用回滚仍须负责人接受旧版没有云同步和定期清理的降级窗口，并补做同版本实际回归。
- 定期清理的真实容器计时、实际到期账号流程与告警阈值尚需部署后观察；本轮未执行生产部署、生产迁移、真实 AI 派发或真实账号注销。
- 正式维护窗口仍须在停写后取得最终备份并重新核对业务摘要；本轮演练备份不替代停写后的最终备份。
- `ENVIRONMENT=test` 是当前代码支持的托管内测配置，不是面向公众的生产模式批准；真实 AI 继续保持关闭。
