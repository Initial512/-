# M1.1 隔离环境验收

只能在已授权的Docker主机、独立代码目录执行。需要Python3（标准库）、Docker Engine及Compose；镜像构建需要访问镜像仓库与Python包源。无DeepSeek连接或费用。

先只读检查（不自动安装Docker、不修改防火墙）：

```sh
bash backend/ops/server-checks.sh
```

在阿里云控制台人工核对该ECS实例关联的全部安全组，记录入站/出站规则和来源范围。禁止新增公网8000/5432。主机防火墙输出不能替代云安全组证据。检查80/443/8000/5432现有用途，不能停止占用服务。只读检查可能因无sudo权限而中断，保留已输出部分并请管理员读取其余规则。

执行隔离验收：

```sh
python3 backend/ops/validate_environment.py
```

脚本创建随机Compose项目名、随机测试密码和Token、随机127.0.0.1端口；不会读写原项目.env，也不访问已有Compose项目。密码只在0600临时env文件和容器环境中使用，不输出到报告。不要启用shell xtrace，不要把完整docker inspect/config或环境变量转存为公开日志。

脚本会构建镜像、启动自己的db/api、校验实际端口和持久卷、重复执行Alembic、24并发竞争同键、不同payload冲突、跨owner拒绝、事务回滚、GET不改结果、取消和ACK、重启api/db、短暂停止自己的db并检查503及恢复。配置失败关闭和日志哨兵检查也包含在内。owner隔离用DB创建另一测试owner任务，因M1仅有一个Mock身份，不代表已实现双账号登录。

结果写入backend/validation-evidence/<随机项目名>/（Git忽略），只包含脱敏断言和检查字段；任何失败以非零退出，不能算验收通过。脚本结束停止自己新建的容器，保留卷与容器供复查，不执行down -v、prune或数据库重置。临时凭据文件随后删除；需要重新运行时会创建新项目，旧项目不复用。后续清理必须核对项目标签后由操作者单独决定。

并发验收只证明Mock路径的逻辑幂等；M3需要重新设计真实发送、费用及未知交付状态，不得把当前事务内Mock调用替换为真实网络调用。

## Ubuntu 22.04 环境准备与恢复

授权的SSH终端内先运行只读检查。Docker不存在时，可由管理员使用Ubuntu源安装（不升级系统已有包、不修改安全组）：

```sh
sudo apt-get update
sudo apt-get install -y docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo docker version
sudo docker compose version
```

将不含.env/.venv/凭据的backend复制到独立目录后：

```sh
cd /opt/qingshiji-m1-test/backend
sudo python3 ops/validate_environment.py
```

若Docker Hub超时，可拉取Docker官方镜像的AWS公共副本并按同版本打本地标签；不要关闭TLS校验或使用来历不明的镜像：

```sh
sudo docker pull public.ecr.aws/docker/library/postgres:17.4
sudo docker tag public.ecr.aws/docker/library/postgres:17.4 postgres:17.4
sudo docker pull public.ecr.aws/docker/library/python:3.12.10-slim
sudo docker tag public.ecr.aws/docker/library/python:3.12.10-slim python:3.12.10-slim
```

脚本正常退出后容器已停止。凭据临时文件销毁，但容器保留原配置，可通过精确项目标签恢复。先从summary.json确认项目名，手工设置PROJECT为该次随机名，再检查标签和容器名，禁止使用全局docker stop/prune：

```sh
PROJECT=qingshi-m11-替换为报告中的随机后缀
sudo docker ps -a --filter "label=com.docker.compose.project=$PROJECT" --format '{{.ID}} {{.Names}} {{.Status}}'
# 仅在确认上面只有该次验收的api/db后执行：
sudo docker ps -aq --filter "label=com.docker.compose.project=$PROJECT" | xargs -r sudo docker start
# 检查容器状态与绑定；不导出完整inspect环境变量
sudo docker ps --filter "label=com.docker.compose.project=$PROJECT" --format '{{.Names}} {{.Ports}} {{.Status}}'
# 完成复查后停止本项目：
sudo docker ps -q --filter "label=com.docker.compose.project=$PROJECT" | xargs -r sudo docker stop
# 可选清理已停止测试容器（保留数据库卷，删除后不能用docker start恢复）：
sudo docker ps -aq --filter "label=com.docker.compose.project=$PROJECT" | xargs -r sudo docker rm
sudo docker volume ls --filter "label=com.docker.compose.project=$PROJECT"
```

不自动删除数据卷。需要保留恢复能力时不要执行最后的rm；若端口冲突，不停止占用方，重新运行脚本使用新随机端口。构建失败保留退出信息后重跑即可；DB故障只启动本项目db，不重置卷。脚本每次新建项目，旧结果不混入新验收。

## 0020 照片内容密钥与配额迁移：停写、核对与回退

0019 的 PostgreSQL `SHARE ROW EXCLUSIVE ... NOWAIT` 栅栏只是最后防线：发现旧写入时迁移回滚，不代替停写。旧 API、Worker 和账号维护必须在整个窗口保持停止；禁止让旧镜像在 0019 或 0020 上继续写照片。新版 readiness 只接受 0020，升级到 0019 后仍必须返回 503 `schema_not_ready`，不得恢复写方。

以下模板从已核对的香港 `backend/` 目录执行。`HK_ENV_FILE` 沿用原受限环境文件；候选镜像必须包含 `0019`、`0020` 和 `ops/photo_quota_check.py`。香港发布覆盖把 API 固定为 `uvicorn` entrypoint，因此所有迁移和核对命令都必须显式使用 `--entrypoint alembic` 或 `--entrypoint python`，不能把命令交给 Uvicorn。

```bash
set -euo pipefail
: "${HK_ENV_FILE:?指向既有受限生产环境文件}"
export QINGSHI_IMAGE_REF='approved.repository/qingshi-backend@sha256:REPLACE_WITH_0020_CANDIDATE_DIGEST'
dc=(
  docker compose --project-name qingshi-hk --env-file "$HK_ENV_FILE"
  -f compose.yaml -f ops/hk/compose.yaml -f ops/hk/compose.release.yaml
)
r() { "${dc[@]}" run --rm --no-deps --pull never -T "$@"; }
"${dc[@]}" config --format json | python3 ops/hk/check_release_config.py release
# 候选镜像预检；缺失任一文件都停止，不改用旧镜像执行 0019/0020。
r --entrypoint python api -c 'from pathlib import Path; assert Path("/app/migrations/versions/0019_photo_quota_and_upload_identity.py").is_file(); assert Path("/app/migrations/versions/0020_photo_content_key_identity.py").is_file(); assert Path("/app/ops/photo_quota_check.py").is_file()'
```

升级（停写、备份和镜像预检完成后执行）：

```bash
# 1. 停旧写方并等待在途请求结束；定时/手工 auth_maintenance 也保持停止。
"${dc[@]}" stop api worker account-maintenance
"${dc[@]}" ps api worker account-maintenance
# 2. 按既有规程备份 pgdata。起点必须为 0018；不要启动 API 触发迁移。
r --entrypoint alembic api current
r --entrypoint alembic api upgrade 0020
r --entrypoint alembic api current
# 3. 核对用户/全站对象数、字节和 pending；不一致则禁止放流。
r --entrypoint python api -m ops.photo_quota_check
# 与停写前脱敏聚合摘要比较照片、分块、删除标记、预留和账本；不输出原始标识或完整账务行。
"${dc[@]}" exec -T db psql -U qingshi -d qingshi -v ON_ERROR_STOP=1 \
  -c 'SELECT COUNT(*) AS photo_rows,COALESCE(SUM(byte_size),0) AS byte_size,COALESCE(SUM(received),0) AS received,COUNT(*) FILTER (WHERE deleted) AS deleted_rows,COUNT(*) FILTER (WHERE verified_at IS NOT NULL) AS verified_rows FROM meal_photo_backups' \
  -c 'SELECT COUNT(*) AS chunk_rows,COALESCE(SUM(octet_length(content)),0) AS content_bytes FROM meal_photo_chunks' \
  -c 'SELECT scope,COUNT(*) AS scope_rows,COALESCE(SUM(object_count),0) AS object_count,COALESCE(SUM(byte_size),0) AS byte_size,COALESCE(SUM(pending_bytes),0) AS pending_bytes FROM photo_quotas GROUP BY scope ORDER BY scope' \
  -c 'SELECT state,COUNT(*) AS reservation_rows,COALESCE(SUM(amount),0) AS reserved_amount,COALESCE(SUM(actual),0) AS actual_amount FROM ai_reservations GROUP BY state ORDER BY state' \
  -c 'SELECT event,COUNT(*) AS ledger_rows,COALESCE(SUM(amount),0) AS ledger_amount FROM cost_ledger GROUP BY event ORDER BY event'
# 4. 启动同一候选镜像并检查实际新版 readiness，再恢复其余写方。
"${dc[@]}" up -d --no-deps --no-build --pull never api
curl -fsS http://127.0.0.1:8000/health/ready
"${dc[@]}" up -d --no-deps --no-build --pull never worker account-maintenance
```

回退（先停新版写方，再降到目标旧镜像支持的版本）：

```bash
# 目标旧镜像支持 0019 时设为 0019；只支持 0018/0017 时继续降到对应版本，并准备匹配的已验证旧 digest。
TARGET_REVISION=0019
OLD_IMAGE_REF='saved.repository/qingshi-backend@sha256:REPLACE_WITH_MATCHING_OLD_DIGEST'
"${dc[@]}" stop api worker account-maintenance
# 按既有规程重新备份。降级仍使用含 0020 脚本的候选镜像，不能先切旧镜像。
r --entrypoint alembic api downgrade "$TARGET_REVISION"
r --entrypoint alembic api current
# 再次以脱敏聚合统计比较照片、分块、删除标记、历史预留和账本。
"${dc[@]}" exec -T db psql -U qingshi -d qingshi -v ON_ERROR_STOP=1 \
  -c 'SELECT COUNT(*) AS photo_rows,COALESCE(SUM(byte_size),0) AS byte_size,COALESCE(SUM(received),0) AS received,COUNT(*) FILTER (WHERE deleted) AS deleted_rows,COUNT(*) FILTER (WHERE verified_at IS NOT NULL) AS verified_rows FROM meal_photo_backups' \
  -c 'SELECT COUNT(*) AS chunk_rows,COALESCE(SUM(octet_length(content)),0) AS content_bytes FROM meal_photo_chunks' \
  -c 'SELECT state,COUNT(*) AS reservation_rows,COALESCE(SUM(amount),0) AS reserved_amount,COALESCE(SUM(actual),0) AS actual_amount FROM ai_reservations GROUP BY state ORDER BY state' \
  -c 'SELECT event,COUNT(*) AS ledger_rows,COALESCE(SUM(amount),0) AS ledger_amount FROM cost_ledger GROUP BY event ORDER BY event'
# 0020→0019 必须移除 content_kid、保留照片配额；0018/0017 不应有 photo_quotas 表。
if [ "$TARGET_REVISION" = "0019" ]; then
  "${dc[@]}" exec -T db psql -U qingshi -d qingshi -v ON_ERROR_STOP=1 \
    -c "SELECT COUNT(*) AS content_kid_columns FROM information_schema.columns WHERE table_name='meal_photo_backups' AND column_name='content_kid'" \
    -c 'SELECT scope,COUNT(*) AS scope_rows,COALESCE(SUM(object_count),0) AS object_count,COALESCE(SUM(byte_size),0) AS byte_size,COALESCE(SUM(pending_bytes),0) AS pending_bytes FROM photo_quotas GROUP BY scope ORDER BY scope'
  r --entrypoint python api -m ops.photo_quota_check
fi
# 确认 current 与 TARGET_REVISION 一致后才切旧镜像，检查实际旧版 readiness。
export QINGSHI_IMAGE_REF="$OLD_IMAGE_REF"
"${dc[@]}" config --format json | python3 ops/hk/check_release_config.py release
"${dc[@]}" up -d --no-deps --no-build --pull never api
curl -fsS http://127.0.0.1:8000/health/ready
"${dc[@]}" up -d --no-deps --no-build --pull never worker account-maintenance
```

隔离 PostgreSQL 回归 `tests/test_migration.py::test_0020_postgresql_write_fence_upgrade_rollback_and_readiness` 固定旧写入与回填的交错顺序，执行 `0018→0019→0020→0019→0018→0017→0020` 迁移及新旧 readiness 检查，并验证配额门禁、照片/分块/删除标记、`content_kid`、历史预留和账本。真实容器发布与回退仍需按本手册在香港环境演练。

## 0021 识别 JPEG 载荷：切换与回退

0021 只给 `ai_payloads` 加可空的 `image` 列，不改写已有行。已有的 JSON 密文任务 `image` 为空，新版 Worker 照常派发。配置了内容密钥的新版 API 把识别任务写成 `jpeg-v1`：`image` 存入口已校验 JPEG 原始字节的 AES-GCM 密文，`body` 只存带 `aes256gcm-jpeg-v1` 标记的其余字段信封。两段的 AAD 都以该请求的 `<request_id>:payload` 开头。派发时还原原 JSON 载荷，上游请求格式不变。新版 readiness 只接受 0021。

旧版 Worker 读到 `jpeg-v1` 时，在任何状态变化前以 `content_unavailable` 失败并回滚。任务只留下认领租约，租约到期后重新排队，不发送、不计费、不消耗发送额度。新版 Worker 上线后照常派发。若一直没有新版 Worker，载荷到期（`PAYLOAD_TTL_SECONDS`，默认 86400 秒）后任务取消并释放预留。

升级沿用 0020 的 `dc` 和 `r` 定义，候选镜像须含 `0021_recognition_jpeg_payload.py`：

```bash
"${dc[@]}" stop api worker account-maintenance
r --entrypoint alembic api current
r --entrypoint alembic api upgrade 0021
"${dc[@]}" up -d --no-deps --no-build --pull never api
curl -fsS http://127.0.0.1:8000/health/ready
"${dc[@]}" up -d --no-deps --no-build --pull never worker account-maintenance
```

回退时先停新版 API，让新版 Worker 派发完剩余的 `jpeg-v1` 任务，再降级。只要有一行 `body` 带 `aes256gcm-jpeg-v1` 标记或 `image` 非空，`downgrade 0020` 就拒绝执行，不删除排队内容。降级先以 `ACCESS EXCLUSIVE ... NOWAIT` 锁住 `ai_payloads`，再在同一事务里检查并删列：仍有写方或读方持锁时报 `could not obtain lock` 并回滚，停掉它后重试即可；锁住之后开始的载荷写入会等待，降级提交后因 `image` 列已删而失败。下面的排空查询与降级检查用同一判定：

```bash
OLD_IMAGE_REF='saved.repository/qingshi-backend@sha256:REPLACE_WITH_VERIFIED_0020_DIGEST'
"${dc[@]}" stop api
# 重复执行，直到为 0；也可等载荷到期后由 Worker 清理。
"${dc[@]}" exec -T db psql -U qingshi -d qingshi -v ON_ERROR_STOP=1 \
  -c "SELECT COUNT(*) AS jpeg_payloads FROM ai_payloads WHERE image IS NOT NULL OR body->>'_sealed' = 'aes256gcm-jpeg-v1'"
"${dc[@]}" stop worker account-maintenance
r --entrypoint alembic api downgrade 0020
r --entrypoint alembic api current
export QINGSHI_IMAGE_REF="$OLD_IMAGE_REF"
"${dc[@]}" config --format json | python3 ops/hk/check_release_config.py release
"${dc[@]}" up -d --no-deps --no-build --pull never api
curl -fsS http://127.0.0.1:8000/health/ready
"${dc[@]}" up -d --no-deps --no-build --pull never worker account-maintenance
```

`tests/test_migration.py::test_0021_jpeg_payload_switch_and_rollback_*` 在 SQLite 和隔离 PostgreSQL 上执行 `0021→0020→0021`、有 `jpeg-v1` 时拒绝降级、派发两种格式、排空后 `0021→0020→0021`，并检查请求、预留、账本、载荷和新旧 readiness。`tests/test_migration.py::test_0021_downgrade_guard_*` 覆盖带标记但 `image` 为空、无标记但 `image` 非空两种拒绝，用两条连接固定检查与并发写入的先后，并在 PostgreSQL 上执行本节的排空查询。
