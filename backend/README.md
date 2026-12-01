# 轻食记后端（本机／隔离测试）

M3-A 是本机／隔离测试的历史里程碑，原始场景与卷隔离规则保留在[迁移历史](../docs/reports/BACKEND_MIGRATION_HISTORY.md#report-m3-a-report)和[ops/m3a/README.md](ops/m3a/README.md)。当前另有M3-B.0非付费接入准备：官方协议DeepSeekProvider（仅注入Fake HTTP、无真实发送）、不可变价格/账本、追加式管理员对账、可选AES-GCM内容保护。新隔离验收见[ops/m3b0/README.md](ops/m3b0/README.md)，不直接升级旧M3-A卷；真实模型发送仍关闭。

Python3.12 + FastAPI + PostgreSQL + Alembic；依赖及哈希见uv.lock和requirements*.lock。根 Compose 默认使用 development、Mock AI 和 Mock 邮件，不注入生产秘密或真实 AI 配置；应用源码具有独立的生产及 DeepSeek 门控，真实派发状态以最近部署记录为准。Compose仅绑定127.0.0.1，数据库无宿主公开端口。

```sh
uv sync --frozen
cp .env.example .env
# 编辑随机POSTGRES_PASSWORD、MOCK_ACCESS_TOKEN、独立AUTH_PEPPER（至少32字符）
docker compose --env-file .env up --build
```

[`.env.example`](.env.example) 是只含占位值的本地 Mock 模板，由根 `.gitignore` 精确放行；真实 `.env`、`.env.local`、`.env.production` 及其他环境变体继续忽略。模板供 `docker compose --env-file` 使用，不会被直接执行的 `uv run` 自动读取。

默认AUTH_MODE=account，AI接口需要真实账号Access Token且邮箱已验证。旧Mock Token不再是默认身份。AUTH_MODE=legacy_mock仅允许ENVIRONMENT=test，用于M1回归；不会把旧任务认领给账号，也不能作为生产鉴权。迁移只追加，保留旧owner和历史任务，新任务写user_id外键及user:<UUID> owner。

账号模式由独立 Worker 调度离线 Fake Provider，GET 只读。API 创建和 Worker 派发均要求库内授权匹配独立部署标记与 PostgreSQL 实例。配置合成价格和预算后，需显式审核才能启用。根 Compose 提供 Worker，隔离 ECS 验收使用无宿主端口的 M3-B.0 Compose 和 M3-B.0.2 演练覆盖文件。[启动、停派发和快照恢复规程](../docs/reports/BACKEND_MIGRATION_HISTORY.md#report-m3-b02-report)

API合约见openapi.json。认证用不透明随机Bearer Access Token，600秒；Refresh绝对30天，轮换、不延长到期，重放撤销整个设备会话族。两者仅SHA256哈希入库。密码为Argon2id。并发刷新视重复使用：一方成功，另一方检测重放并撤销新会话；客户端必须single-flight，丢失刷新响应需重新登录。

API 入口限额和连接池按进程配置。`PEER_BODY_CONCURRENCY` 是同一出口地址的带请求体在途请求上限，默认 32，范围 1–64。`PREAUTH_CONCURRENCY` 是托管食谱、识别、照片、快照和取消请求在读取请求体前的全进程鉴权并发，默认 32，范围 1–32。`DB_POOL_SIZE` 和 `DB_MAX_OVERFLOW` 默认各 10，范围分别为 1–20 和 0–20，取连接最长等待仍为 30 秒；内存 SQLite 用单连接池，不使用这两项。Compose 的 API 服务按同名变量传入，未设置时取上述默认值。出口地址取 Uvicorn 可信代理改写后的客户端：`--forwarded-allow-ips` 必须精确指向本机代理，代理必须覆写 `X-Forwarded-For`；指错时全站共用代理地址的一个额度，放宽到不可信来源时客户端可伪造地址。计数只在单个 API 进程内有效，多进程或多副本会让各上限和同账号 1 个在途请求按进程数放大，扩容前需另行评估共享限流。实测见 [P1-2 / P1-8 证据](../docs/performance/evidence-p1-2-p1-8-admission/README.md)。

Mock邮件默认丢弃内容，不提供公网读取端点；仅ENVIRONMENT=test且MOCK_MAIL_CAPTURE=true时将邮件写容器/tmp/qingshi-test-mail（目录0700、文件0600），供隔离测试读取，不输出日志。真实邮件适配Mailer接口，需另行批准配置；当前默认Mock不能完成真实用户投递，不可公开注册服务。重复注册泛化响应，待验证账号可通过重复注册重发验证信，原密码不会被覆盖。

```sh
uv run pytest -q
uv run ruff check app tests migrations ops
node scripts/compatibility.mjs
PYTHONPATH=. uv run python scripts/export_openapi.py
```

以下 M2-A 脚本是 0003 同步 Mock 基线的历史验收入口。0006 请在全新隔离项目运行 `PYTHONPATH=. python -m ops.m3b02.validate`，保留各里程碑的既有卷：

```sh
sudo env QINGSHI_PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple python3 -u ops/validate_auth_environment.py
```

输出脱敏证据到validation-evidence/；结束停止测试容器，保留卷。测试先建立0001旧表和历史行，再升级head验证保留；完整pytest在真实PG独立schema执行；另执行容器HTTP、会话重启/故障恢复。

账号DELETE /v1/me要求当前密码：立即撤销全部会话、消耗挑战、清除服务器该账号AI缓存正文并阻断访问；30天后由管理员维护命令匿名化邮箱/密码、删除会话和挑战，保留UUID及幂等墓碑。安全审计保留90天。客户端SQLite/照片完全不处理。

```sh
# 在配置好的API容器中，明确执行维护；不输出敏感资料
# runtime镜像默认不含ops，将auth_maintenance.py复制到容器后使用PYTHONPATH=/app
PYTHONPATH=. python ops/auth_maintenance.py purge
PYTHONPATH=. python ops/auth_maintenance.py disable --user-id <UUID>
PYTHONPATH=. python ops/auth_maintenance.py enable --user-id <UUID>
```

启用账号将按email_verified_at恢复active或pending，不能绕过验证。维护purge需定期执行；本阶段交付命令和测试，不修改服务器全局cron。上线前还需真实邮件投递、TLS、安全组、监控、定期维护执行及本地数据集策略审批。M3-A 历史阶段没有真实 AI、支付、健康云同步或 App 接入；当前源码已有受门控的 DeepSeek、健康记录与照片云同步及 App 接入，仍无支付能力。源码能力不等于已经部署或持续开放，最近香港历史部署记录仍为 Mock、真实 AI 停发。

M1.1原始验收入口和清理/恢复命令见ops/README.md；新认证服务默认不兼容旧M1固定Token，只在隔离回归显式启用legacy_mock。
