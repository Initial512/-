# 容器迁移与代理验收归档（`codex/acceptance-container-migration`）

> **总验收结论：未通过（BLOCKED — 停在预检阶段 / 步骤 1 之前）**
>
> 本机（macOS 27.2.1 arm64）未安装 Docker Engine、Docker Compose、任何替代容器运行时（Podman / Colima / OrbStack / nerdctl / Lima）及 Caddy，亦无本地历史容器镜像与 `@sha256:` digest，且本次任务未指定已授权的远程 Docker 主机。依据 `backend/ops/README.md`（“只能在已授权的 Docker 主机、独立代码目录执行”“先只读检查（不自动安装 Docker、不修改防火墙）”）及不触碰生产主机的原则，**所有依赖容器、Compose、镜像 digest 与 Caddy/TLS 的验收步骤均无法在本机完成，明确停在预检（步骤 1 之前）**。
>
> 为便于后续在已授权 Docker 主机上复跑并提前暴露代码/迁移层风险，本文在单独章节补充记录了**本地隔离 PostgreSQL 17.12 多版本源码演练**（以各版本 `git archive` 干净副本直接运行真实 Uvicorn / Worker / Alembic / `psql` 与官方 PG17 回归测试）。该补充验证**不替代**容器镜像 digest、隔离 Compose 卷/网络/资源限制或真实 Caddy/TLS 验收。

---

## 1. 固定源码、镜像与数据库版本映射

### 1.1 固定源码提交与数据库 Schema

工作树路径：`/private/tmp/acceptance-container-migration`，分支：`codex/acceptance-container-migration`，基线提交：`36d01024557434654e94f769a81913b6a5a5429c`。主工作区未提交改动及现行照片并发（`PHOTO_UPLOAD_CONCURRENCY=4`）、分块（`CHUNK_BYTES=196608`，192 KiB）保持未修改。

| 阶段 / 支持数据库版本 | 固定源码完整 SHA | Readiness 要求版本 | 容器镜像 Digest（`@sha256:...`） | 说明 |
| --- | --- | --- | --- | --- |
| `0017`（历史参考） | `c880e9927700c3c863520cbdc794b86a86806f0c` | `["0017"]` | **缺失（无 Docker 运行时与镜像仓）** | 迁移 `0017_account_photo_consent.py` |
| `0018`（0020 升级起点 / 回退匹配旧版） | `615d153a0cd79ffb1180dafdc0c6eae870738a93` | `["0018"]` | **缺失（无 Docker 运行时与镜像仓）** | `0019+0020` 合入前的最新 `0018` 提交 |
| `0019`（中间版本） | *无独立 `0019` 源码提交* | *无独立旧版* | **缺失（不存在独立 `0019` 发布镜像）** | `f81564895c069d68be412b8e39afc2ec3a549b5b` 同提交同时引入 `0019` 与 `0020`，`0020` readiness 在 `0019` 固定返回 `503 schema_not_ready` |
| `0020`（0021 升级起点 / 回退匹配旧版） | `4b21e3caf708f63df215959c71e33b6b805f9d20` | `"0020"` | **缺失（无 Docker 运行时与镜像仓）** | `master` 在合入 `0021`（`041cd46`）前的最新 `0020` 提交 |
| `0021`（本次验收目标候选版） | `36d01024557434654e94f769a81913b6a5a5429c` | `"0021"` | **缺失（无 Docker 运行时，无法构建/固定 digest）** | 含 `0021_recognition_jpeg_payload.py`（带降级栅栏） |

### 1.2 隔离 Compose 参数与实际环境状态

| 参数 | 目标要求（`backend/ops/README.md`） | 本次实测状态 |
| --- | --- | --- |
| 宿主机 OS | 已授权 Linux/Docker 主机 | macOS 27.2.1 (`Darwin 27.2.0 arm64`) |
| 容器运行时 | Docker Engine + Docker Compose v2（支持 `!reset`） | **无**（`container_runtime=none`，`docker` 退出码 `127`） |
| 反向代理 | Caddy + TLS（`backend/ops/hk/Caddyfile`） | **无**（`caddy` 退出码 `127`） |
| 隔离 Compose 项目名 | 随机独立项目名（不复用 `qingshi-hk`） | **未创建**（`compose_project=null`） |
| Compose 覆盖文件 | `compose.yaml` + `ops/hk/compose.yaml` + `ops/hk/compose.release.yaml` | 未执行（`docker compose` 不可用） |
| 独立 PostgreSQL 容器 / 卷 / 端口 | `postgres:17.4` 独立卷与随机 `127.0.0.1` 端口 | 容器未创建；补充演练使用本机临时 PostgreSQL 17.12（`127.0.0.1:56290`，独立临时 `pgdata`，`qingshi_accept` / `qingshi_pytest`） |
| 照片并发与分块（实测代码配置） | 保留现行配置 | `PHOTO_UPLOAD_CONCURRENCY=4`、`CHUNK_BYTES=196608`（192 KiB）、`MAX_PHOTO_BYTES=8388608`、`PHOTO_REQUEST_BYTES=270336`、`DB_POOL_SIZE=10`、`DB_MAX_OVERFLOW=10`、`PEER_BODY_CONCURRENCY=32`、`PREAUTH_CONCURRENCY=32` |

---

## 2. 预检脱敏命令与退出码（阻断证据）

完整原始输出见 [`logs/preflight-container-caddy.txt`](logs/preflight-container-caddy.txt)。

| 检查项 | 脱敏命令 | 退出码 | 关键输出 |
| --- | --- | ---: | --- |
| Docker Engine | `docker version` | `127` | `command not found: docker` |
| Docker Compose | `docker compose version` | `127` | `command not found: docker` |
| 本地镜像与 Digest | `docker images --digests` | `127` | `command not found: docker` |
| 运行容器列表 | `docker ps -a` | `127` | `command not found: docker` |
| 替代容器运行时 | `podman --version` / `colima version` / `orb version` / `nerdctl --version` / `limactl --version` | `127`（全部） | 均未安装 |
| Docker 套接字 | `ls -la /var/run/docker.sock "$HOME/.docker/run/docker.sock" /private/tmp/docker.sock` | `1` | 全部 `No such file or directory` |
| Docker/镜像环境变量 | `env \| grep -E "^(DOCKER_HOST\|COMPOSE_PROJECT_NAME\|QINGSHI_IMAGE_REF)="` | `0` | `(none set)` |
| Caddy 版本 | `caddy version` | `127` | `command not found: caddy` |
| Caddy 配置校验 | `caddy adapt --config backend/ops/hk/Caddyfile --adapter caddyfile --validate` | `127` | `command not found: caddy` |
| 现行配置核对 | `<VENV_PYTHON> -c '...Settings() / CHUNK_BYTES...'` | `0` | `PHOTO_UPLOAD_CONCURRENCY=4`, `CHUNK_BYTES=196608`, `DB_POOL_SIZE=10`, `DB_MAX_OVERFLOW=10`, `PEER_BODY_CONCURRENCY=32`, `PREAUTH_CONCURRENCY=32` |

**明确阻断位置**：
- 停止版本：预检阶段（`0018` 旧容器尚未启动）。
- 停止步骤：验收步骤 1 开始之前（容器运行时缺失、旧镜像 digest 缺失、Caddy 缺失）。

---

## 3. 通过 / 失败 / 跳过项总表

### 3.1 正式容器 / Compose / 镜像 / Caddy 验收项

| 验收步骤 | 项目 | 状态 | 停止位置 / 原因 |
| --- | --- | --- | --- |
| 预检 | 隔离 Compose 项目、Docker 引擎、独立 PG 容器与卷 | **FAIL / BLOCKED** | `docker` / `docker compose` 退出码 `127`，无容器运行时 |
| 预检 | 固定各阶段旧/新镜像 digest（`0018` / `0020` / `0021`）与 `check_release_config.py release` | **FAIL / BLOCKED** | 无本地镜像仓与 Docker daemon，旧镜像 digest 缺失 |
| 步骤 1 | 用支持对应版本的旧镜像在 Compose 中完成 `0018 → 0020 → 0018 → 0020` 停写升级、回退、再升级与容器 readiness | **SKIPPED (BLOCKED)** | 依赖缺失的旧/新容器镜像与隔离 Compose 环境（见 §4 非容器补充演练） |
| 步骤 2 | 用新/旧容器镜像在 Compose 中完成 `0020 → 0021` 升级、JSON 与 `jpeg-v1` 双格式处理及旧 Worker 安全拒绝 | **SKIPPED (BLOCKED)** | 依赖缺失的 `0020`/`0021` 容器镜像与隔离 Compose 环境（见 §4 非容器补充演练） |
| 步骤 3 | 在 Compose 中验证 `jpeg-v1` 降级栅栏拒绝、停新版 API 后排空、降回 `0020` 切旧镜像验证及再升 `0021` 对账 | **SKIPPED (BLOCKED)** | 依赖缺失的 `0020`/`0021` 容器镜像与隔离 Compose 环境（见 §4 非容器补充演练） |
| 步骤 4 | 通过**实际 Caddy/TLS 路径**核对可信代理、入口限流、连接池及请求/队列耗时日志 | **FAIL / BLOCKED** | `caddy` 退出码 `127` 且无容器网络（`172.30.47.0/24`）；Uvicorn 直连环回对照组见 §4.4 |

### 3.2 补充验证：本地隔离 PostgreSQL 17.12 多版本源码演练（非容器，不替代 §3.1）

| 补充验证项 | 状态 | 依据 |
| --- | --- | --- |
| S1：`0018 → 0019 → 0020 → 0019 → 0018 → 0020` 迁移、配额回填、`content_kid`、对账与多版本 readiness | **PASS（非容器）** | [`pg17-rehearsal-summary.json`](pg17-rehearsal-summary.json) |
| S2：`0020 → 0021` 升级、旧 JSON + 新 `jpeg-v1` 新版 Worker 处理、旧 `0020` Worker 遇 `jpeg-v1` 零发送/零扣费/零额度消耗 | **PASS（非容器）** | [`pg17-rehearsal-summary.json`](pg17-rehearsal-summary.json) |
| S3：保留 `jpeg-v1` 降级被栅栏拒绝且数据不变；停新版 API 后新版 Worker 排空、降回 `0020` 验证 `0020` readiness 与 JSON 任务、再升 `0021` 对账 | **PASS（非容器）** | [`pg17-rehearsal-summary.json`](pg17-rehearsal-summary.json) |
| S4：Uvicorn `--proxy-headers` 可信/非可信代理分桶、同账号入口限流 `429 Retry-After: 5`、连接池配置与 `qingshi.*` 请求/队列耗时日志（无 Caddy/TLS） | **PASS（非容器/无 Caddy）** | [`pg17-rehearsal-summary.json`](pg17-rehearsal-summary.json)、[`logs/uvicorn-step4-0021-proxy-admission.log`](logs/uvicorn-step4-0021-proxy-admission.log) |
| S5：官方隔离 PostgreSQL 17.12 回归测试（`tests/test_migration.py` + `tests/test_readiness.py`） | **PASS（38/38，退出码 0）** | [`logs/pytest-migration-readiness-pg17.txt`](logs/pytest-migration-readiness-pg17.txt) |

---

## 4. 补充验证详情：本地隔离 PostgreSQL 17.12 多版本源码演练

运行脚本：[`rehearse_pg17_noncontainer.py`](rehearse_pg17_noncontainer.py)（使用固定提交的 `git archive` 干净副本、随机合成密钥与口令、独立 `pgdata` 和 `127.0.0.1:56290` 临时 PostgreSQL 17.12 实例，退出码 `0`）。全部脱敏命令与退出码见 [`pg17-rehearsal-commands.json`](pg17-rehearsal-commands.json)。

### 4.1 各阶段 Schema 与多版本 Readiness 对照

| 演练阶段 | DB `alembic_version` | `0018` (`615d153`) `/health/ready` | `0020` (`4b21e3c`) `/health/ready` | `0021` (`36d0102`) `/health/ready` |
| --- | --- | --- | --- | --- |
| `step1.0018_initial` | `0018` | **200** `{"status":"ok"}` | — | — |
| `step1.intermediate_0019` | `0019` | **503** `schema_not_ready` | **503** `schema_not_ready` | — |
| `step1.upgraded_0020` | `0020` | **503** `schema_not_ready` | **200** `{"status":"ok"}` | **503** `schema_not_ready` |
| `step1.rollback_0018` | `0018` | **200** `{"status":"ok"}` | **503** `schema_not_ready` | — |
| `step1.reupgraded_0020` | `0020` | — | **200** `{"status":"ok"}` | — |
| `step2.upgraded_0021` | `0021` | — | **503** `schema_not_ready` | **200** `{"status":"ok"}` |
| `step3.rollback_0020_after_drain` | `0020` | — | **200** `{"status":"ok"}` | **503** `schema_not_ready` |
| `step3.reupgraded_0021` | `0021` | — | **503** `schema_not_ready` | **200** `{"status":"ok"}` |

### 4.2 迁移前后对账汇总（照片、分块、删除标记、配额、密钥标识、队列与账务）

> 以下聚合指标来自与 `backend/ops/README.md` 相同的脱敏对账 SQL（完整逐阶段记录见 [`pg17-rehearsal-summary.json`](pg17-rehearsal-summary.json)）。

| 阶段 | DB 版本 | 照片（总/字节/已收/删/验） | 分块（行/密文字节） | 配额（`site` 对象/字节/待传） | `content_kid`（列存在 / 非空行） | AI 请求（queued / succeeded） | 预留（held / settled） | 账本（reserve / release / settle） | `ai_payloads`（总 / jpeg-v1 / json） |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0018 造数完成 | `0018` | `3 / 1128360 / 815617 / 1 / 1` | `5 / 815757` | *无表* | `0 / -` | `0 / 1` | `0 / 1 (actual=140)` | `2 / 2 / 2 (280)` | `0 / - / -` |
| 升至 0020（未新写） | `0020` | `3 / 1128360 / 815617 / 1 / 1` | `5 / 815757` | `2 / 1128360 / 312743` | `1 / 0` | `0 / 1` | `0 / 1 (actual=140)` | `2 / 2 / 2 (280)` | `0 / - / -` |
| 0020 写入含 `content_kid` 照片 | `0020` | `4 / 1381605 / 1068862 / 1 / 2` | `7 / 1069058` | `3 / 1381605 / 312743` | `1 / 1` | `0 / 1` | `0 / 1 (actual=140)` | `2 / 2 / 2 (280)` | `0 / - / -` |
| 回退至 0019 | `0019` | `4 / 1381605 / 1068862 / 1 / 2` | `7 / 1069058` | `3 / 1381605 / 312743` | `0 / -` | `0 / 1` | `0 / 1 (actual=140)` | `2 / 2 / 2 (280)` | `0 / - / -` |
| 回退至 0018 | `0018` | `4 / 1381605 / 1068862 / 1 / 2` | `7 / 1069058` | *无表* | `0 / -` | `0 / 1` | `0 / 1 (actual=140)` | `2 / 2 / 2 (280)` | `0 / - / -` |
| 再升至 0020 | `0020` | `4 / 1381605 / 1068862 / 1 / 2` | `7 / 1069058` | `3 / 1381605 / 312743` | `1 / 0` | `0 / 1` | `0 / 1 (actual=140)` | `2 / 2 / 2 (280)` | `0 / - / -` |
| 升至 0021（入队 L1+J1+J2） | `0021` | `4 / 1381605 / 1068862 / 1 / 2` | `7 / 1069058` | `3 / 1381605 / 312743` | `1 / 0` | `3 / 1` | `3 / 1 (actual=140)` | `8 / 2 / 2 (280)` | `3 / 2 / 1` |
| 旧 Worker 遇 J1 前 | `0021` | `4 / 1381605 / 1068862 / 1 / 2` | `7 / 1069058` | `3 / 1381605 / 312743` | `1 / 0` | `2 / 2` | `2 / 2 (actual=280)` | `8 / 4 / 4 (560)` | `2 / 2 / 0` |
| 旧 Worker 遇 J1 后 | `0021` | `4 / 1381605 / 1068862 / 1 / 2` | `7 / 1069058` | `3 / 1381605 / 312743` | `1 / 0` | `2 / 2`（不变） | `2 / 2 (actual=280)`（不变） | `8 / 4 / 4 (560)`（不变） | `2 / 2 / 0`（不变） |
| 保留 J2 降级被拒前/后 | `0021` | `4 / 1381605 / 1068862 / 1 / 2` | `7 / 1069058` | `3 / 1381605 / 312743` | `1 / 0` | `1 / 3`（前后完全一致） | `1 / 3 (actual=420)`（一致） | `8 / 6 / 6 (840)`（一致） | `1 / 1 / 0`（一致） |
| 排空 J2 → 降回 0020 → 处理 L2 | `0020` | `4 / 1381605 / 1068862 / 1 / 2` | `7 / 1069058` | `3 / 1381605 / 312743` | `1 / 0` | `0 / 5` | `0 / 5 (actual=700)` | `10 / 10 / 10 (1400)` | `0 / - / -` |
| 再升至 0021（步骤 3 终态） | `0021` | `4 / 1381605 / 1068862 / 1 / 2` | `7 / 1069058` | `3 / 1381605 / 312743` | `1 / 0` | `0 / 5` | `0 / 5 (actual=700)` | `10 / 10 / 10 (1400)` | `0 / 0 / 0` |
| 停库前终态（含步骤 4 定时样本） | `0021` | `4 / 1381605 / 1068862 / 1 / 2` | `7 / 1069058` | `3 / 1381605 / 312743` | `1 / 0` | `0 / 6` | `0 / 6 (actual=840)` | `12 / 12 / 12 (1680)` | `0 / 0 / 0` |

关键核验点：
- `ops/photo_quota_check.py` 在 `0020` 首次升级、`0020` 写入后、`0019` 回退中间态、`0020` 再升级、`0021` 终态五次执行全部退出码 `0`（`photo quota consistent: 2 scope rows`）。
- 旧 `0020` Worker（`4b21e3c`）处理 `jpeg-v1` 任务 `J1` 时返回 `Fault(503, "content_unavailable")`，`ai_attempts`（`2 -> 2`）、`cost_ledger`、`ai_reservations`、`budget_accounts`（`reserved_sum=32016384, spent_sum=560`）完全不变；租约到期后新版 `0021` Worker 恢复租约并成功结算 `J1`（`fence=3`）。
- 保留 `J2`（`jpeg-v1`）执行 `alembic downgrade 0020` 返回退出码 `1`，报错 `RuntimeError: jpeg-v1 recognition payloads remain; drain them first`，版本仍为 `0021` 且全表无变化；停新版 API、由新版 Worker 排空 `J2` 后，手册排空 SQL 返回 `jpeg_payloads=0`，降回 `0020` 成功并能正常处理旧 JSON 任务 `L2`，再升 `0021` 完整一致。

### 4.3 补充步骤 4（Uvicorn 环回代理、限流、连接池与日志，无 Caddy/TLS）

- **真实 Caddy/TLS 路径**：**跳过 / 阻断**（`caddy` 与 `docker` 缺失）。
- **Uvicorn 可信代理（`--proxy-headers`）**：
  - `--forwarded-allow-ips=127.0.0.1` 时，两个不同 `X-Forwarded-For` 来源（`198.51.100.11`、`198.51.100.22`）分别命中独立 `auth_rate_limits` HMAC 桶（各 `1` 次），`127.0.0.1` 桶为 `0`。
  - `--forwarded-allow-ips=172.30.47.1`（香港网桥网关值）时，从 `127.0.0.1` 伪造 `X-Forwarded-For: 203.0.113.99` 命中伪造桶 `0` 次，落入真实对端 `127.0.0.1` 桶 `1` 次。
- **入口限流**：同账号并发 16 次 `/v1/sync/photos/verify`，返回 `1 × 200` + `15 × 429`（全部携带 `Retry-After: 5`）。
- **连接池与数据库活动**：`DB_POOL_SIZE=10`、`DB_MAX_OVERFLOW=10`，窗口期间 `pg_stat_activity` 观测 `active=1, idle=2`。
- **请求/队列耗时日志**：捕获 21 条 `qingshi.audit` JSON `{"event": "http", ..., "duration_ms": ...}` 记录（见 [`logs/uvicorn-step4-0021-proxy-admission.log`](logs/uvicorn-step4-0021-proxy-admission.log)）以及 Worker `{"event": "ai_dispatch", ..., "queue_wait_ms": 415}` 与 `{"event": "worker_finished", ..., "provider_latency_ms": 0, "settled": true, "final_state": "succeeded"}`。

### 4.4 官方隔离 PostgreSQL 17.12 测试套件

在 `36d01024557434654e94f769a81913b6a5a5429c` 上运行 `tests/test_migration.py` 与 `tests/test_readiness.py`（隔离库 `qingshi_pytest`）：
- 退出码：`0`
- 结果：`38 passed, 0 failed, 0 skipped`（15.87s），详见 [`logs/pytest-migration-readiness-pg17.txt`](logs/pytest-migration-readiness-pg17.txt)。

---

## 5. 验收结束后的隔离环境与数据库最终状态

- **Docker Compose 项目**：未创建（`compose_project=null`；`docker` 不可用）。
- **Docker 容器 / 卷 / 网络**：无新增容器、无新增卷、无新增网桥。
- **补充演练隔离 PostgreSQL 17.12**：已正常停库（`pg_ctl stop -m fast` 退出码 `0`；停库后 `pg_ctl status` 退出码 `3`，输出 `pg_ctl: no server running`）；临时数据目录、合成密钥文件及 `git archive` 导出目录已清理。
- **主工作区与既有配置**：主工作区未提交改动完全保留；未修改 `master`，未推送，未部署；未改动现行照片并发（`4`）和分块（`192 KiB`）。

---

## 6. 归档文件清单

- [`README.md`](README.md)：本报告
- [`logs/preflight-container-caddy.txt`](logs/preflight-container-caddy.txt)：容器/Compose/Caddy 预检脱敏命令、输出与退出码
- [`rehearse_pg17_noncontainer.py`](rehearse_pg17_noncontainer.py)：隔离 PostgreSQL 17.12 补充演练脚本
- [`pg17-rehearsal-summary.json`](pg17-rehearsal-summary.json)：补充演练各阶段 schema/readiness、对账与步骤 4 原始 JSON
- [`pg17-rehearsal-commands.json`](pg17-rehearsal-commands.json)：补充演练全部脱敏命令、输出与退出码
- [`logs/pytest-migration-readiness-pg17.txt`](logs/pytest-migration-readiness-pg17.txt)：隔离 PG17 回归测试输出（38 passed）
- `logs/uvicorn-*.log`：各阶段 Uvicorn 进程及结构化 `event=http` 耗时日志
- [`SHA256SUMS`](SHA256SUMS)：本目录全部归档文件 SHA-256 校验清单

---

## 7. 解除阻断所需前置条件（供复核与后续正式容器验收）

要在已授权 Docker 主机上补齐本次被阻断的正式容器验收，需要：
1. 已授权运行 Docker Engine + Docker Compose v2（支持 `!reset`）与 Caddy 的主机。
2. 预先构建或拉取并固定以下三个阶段的本地/私有仓镜像 `@sha256:` digest：
   - `0018` 旧镜像（源码 `615d153a0cd79ffb1180dafdc0c6eae870738a93`）
   - `0020` 旧镜像（源码 `4b21e3caf708f63df215959c71e33b6b805f9d20`）
   - `0021` 候选镜像（源码 `36d01024557434654e94f769a81913b6a5a5429c`）
3. 在隔离 Compose 项目（独立项目名、独立 `pgdata` 卷、独立回环端口与合成密钥）下按 `backend/ops/README.md` 顺序重跑步骤 1–4，并经实际 Caddy/TLS 入口验证 `172.30.47.1` 可信代理、限流、连接池与日志。
