# D 组正式容器验收（P1/P2 修复回归 + 服务器步骤 2–4：`0020 → 0021`、降级栅栏与实际 Caddy/TLS 路径）

> **本轮验收结论：全部通过（PASSED）**
>
> - **P1/P2 修复与失败回归**：全部 6/6 用例通过（5 项失败回归 + 1 项正常退出对照，退出码 `0`），详见 §1 与 [`regressions/lifecycle-regressions.log`](regressions/lifecycle-regressions.log)。
> - **服务器正式容器验收步骤 2–4**：在独立隔离 Compose 项目（`qingshi-accept-d24-a95cdf28`）与独立回环 Caddy/TLS 实例上全部实跑通过（总计 203 条命令，除预期触发的 `0021 → 0020` 降级栅栏拒绝返回 `1` 外，其余 202 条退出码均为 `0`）。
> - **既有归档完整保留**：根目录非容器基线归档（[`../SHA256SUMS`](../SHA256SUMS)）与步骤 1 正式容器归档（[`../server-step1/SHA256SUMS`](../server-step1/SHA256SUMS)）均原样保留且 SHA-256 校验全部通过。

---

## 1. P1 / P2 生命周期守卫修复与失败回归

共用生命周期模块：[`isolated_lifecycle.py`](isolated_lifecycle.py)（由 [`run_server_step2_4.py`](run_server_step2_4.py) 直接调用）。

- **P1（独占工作目录、随机项目名与资源归属校验）**：
  - 由脚本自身独占生成随机 Compose 项目名与临时工作目录（`tempfile.mkdtemp`），并在目录内写入本轮归属标记文件（记录 `project`、`token`、`realpath` 及 `(st_dev, st_ino)`）；校验 `--output-dir` 严格位于临时工作目录之外，调用方输入路径只读不清理。
  - 启动前检查同名/同标签的容器、卷、网络全部为空；清理前再次校验目录非软链/非路径别名、`(st_dev, st_ino)` 与归属标记一致，且项目下所有容器/卷均归属本轮创建。发现冲突或归属不明时在 `stop`、`down -v` 与目录删除之前直接拒绝并返回非零。
- **P2（严格 `false|exited|0` 停库校验）**：
  - 清理前要求 `stop` 退出 `0`、`docker inspect <db_cid>` 退出 `0` 且输出**精确等于** `false|exited|0`、且本项目运行容器列表为空；若停库失败、状态检查失败或数据库非零退出（如 `137`），立即保留隔离卷、工作目录与诊断记录，不执行 `down -v` 或目录删除，并返回非零。

### 失败回归与正常对照实跑结果

运行命令与完整日志见 [`regressions/lifecycle-regressions.log`](regressions/lifecycle-regressions.log)，结构化原始记录见 [`regressions/lifecycle-regressions.json`](regressions/lifecycle-regressions.json)（退出码 `0`）。

| 用例 | 类别 | 校验断言 | 状态 |
| --- | --- | --- | --- |
| `p1_existing_compose_resource_preflight` | P1 失败回归 | 已有同名容器与卷时在启动前即拒绝，未建临时目录，未调用 `stop`/`down -v` | **PASS** |
| `p1_unowned_container_before_cleanup` | P1 失败回归 | 清理前发现同项目标签下的非本轮容器，在 `stop`/`down -v`/`rmtree` 前拒绝，原目录保留 | **PASS** |
| `p1_path_alias_to_existing_dir` | P1 失败回归 | 指向既有目录（含 `keep.txt`）的软链路径别名在 `stop`/`down -v`/`rmtree` 前被拒绝，既有目录与文件完好 | **PASS** |
| `p2_db_nonzero_exit_137` | P2 失败回归 | `docker inspect` 返回 `false\|exited\|137` 时拒绝执行 `down -v` 与目录删除，保留工作目录与诊断文件并返回失败 | **PASS** |
| `p2_db_status_check_failed` | P2 失败回归 | `docker inspect` 返回退出码 `1` 时拒绝执行 `down -v` 与目录删除，保留工作目录并返回失败 | **PASS** |
| `normal_exit_0_control` | 正常退出对照 | 归属校验通过且 `docker inspect` 精确返回 `false\|exited\|0` 后执行 `down -v` 并删除自有临时目录，外部输出目录保留 | **PASS** |

---

## 2. 固定源码、镜像 Digest 与隔离参数

基线提交：`36d01024557434654e94f769a81913b6a5a5429c`；工作分支：`codex/acceptance-container-migration`（基于 `b8f2de18b317ce5a2a37fec7910be89d5a1f844c`）。

| 角色 / Schema | 固定源码 SHA | 固定镜像 Digest（`RepoDigest`） | 说明 |
| --- | --- | --- | --- |
| `0020` 旧镜像（复用步骤 1） | `4b21e3caf708f63df215959c71e33b6b805f9d20` | `qingshi-accept-d1@sha256:50fa5abb4fffd1075ea23b1828581032301ec1aa8a2caa4ee5ee03f570b24105` | 复用步骤 1 已核验镜像，启动前 `docker inspect` 确认 digest 一致 |
| `0021` 候选镜像（本轮构建） | `36d01024557434654e94f769a81913b6a5a5429c` | `qingshi-accept-d24@sha256:5525f84ec202144cd1bfc6ca5a1f44fc58b5d3a6e81db292966d2bac37ff4cba` | `src-0021.tar.gz` SHA-256 `141c535197dc8d0f8f498b6f95e776d12aa3428307a224cc08c2e120617f025d`，标签 `qingshi-accept-d24:0021-36d0102` |
| PostgreSQL 17.4 | — | `postgres@sha256:304ab813518754228f9f792f79d6da36359b82d8ecf418096c636725f8c930ad` | `pull_policy: never` |

| 隔离参数 | 值 |
| --- | --- |
| 独占 Compose 项目名 | `qingshi-accept-d24-a95cdf28` |
| 独占临时工作目录 | `/tmp/qingshi-accept-d24-a95cdf28-zlx_ji0m`（清理后已删除；证据输出目录在其外部） |
| 隔离网段 / 网关 | `172.30.92.0/24` / `172.30.92.1`（避开既有 `172.30.47.0/24` 与 `172.18.0.0/16`） |
| 隔离回环端口 | API `127.0.0.1:46025 -> 8000/tcp`；隔离 Caddy/TLS `127.0.0.1:53901`（宿主 Caddy 与 `*:443` 均未触碰） |
| 有效照片与连接池配置 | `PHOTO_UPLOAD_CONCURRENCY=4`、同账号 `1`、`CHUNK_BYTES=196608`（192 KiB）、`DB_POOL_SIZE=10`、`DB_MAX_OVERFLOW=10`、`PEER_BODY_CONCURRENCY=32`、`PREAUTH_CONCURRENCY=32` |
| 离线上游替身与发送额度配置 | 采用 `ops/hk/compose.release.deepseek.yaml` 的 CNY 预算 + `ai_send_limits`（`enforce_send_limits=true`，授予 `sends:recognition:any = 10`）；Worker 使用仓库内置 `DeepSeekProvider` + `FakeHTTPTransport` 离线计数替身（`offline=True`，零外网连接，模拟 18–20 ms 上游耗时） |

---

## 3. 步骤 2 与步骤 3 实测结果（`0020 → 0021`、新旧 Worker、降级栅栏、排空与再升级）

原始逐阶段记录见 [`server-step2-4-summary.json`](server-step2-4-summary.json) 与 [`server-step2-4-commands.json`](server-step2-4-commands.json)。

### 3.1 各阶段 Schema 与 Readiness 对照

| 阶段 | DB `alembic_version` | `0020` 镜像 `/health/ready` | `0021` 镜像 `/health/ready` |
| --- | --- | --- | --- |
| 步骤 2 起点（入队旧 JSON `L1`） | `0020` | **200** `{"status":"ok"}` | — |
| 步骤 2 升至 `0021`（入队 `jpeg-v1` `J1`、`J2`） | `0021` | **503** `schema_not_ready` | **200** `{"status":"ok"}` |
| 步骤 3 保留 `jpeg-v1` 降级被拒 | `0021`（不变） | — | — |
| 步骤 3 排空后回退 `0020`（入队/处理旧 JSON `L2`） | `0020` | **200** `{"status":"ok"}` | **503** `schema_not_ready` |
| 步骤 3 再升 `0021` | `0021` | **503** `schema_not_ready` | **200** `{"status":"ok"}` |

### 3.2 旧 Worker 遇 `jpeg-v1` 零副作用与离线上游替身前后对照

| 核对维度 | 新版 Worker 处理旧 JSON `L1` 后（旧 Worker 运行前） | 旧版 `0020` Worker 遇 `jpeg-v1` 运行结果与运行后 | 租约到期（+200s）新版 `0021` Worker 接手后 |
| --- | --- | --- | --- |
| Worker 返回结果 | `worked=true` | `worked=false`, `Fault(503, "content_unavailable")` | `worked=true`（`fence=3`，接管并结算） |
| 离线上游替身调用数 | `1`（`provider_latency_ms=23`） | **`0`**（零发送） | `1`（`provider_latency_ms=18`） |
| `ai_requests`（queued / succeeded） | `2 / 1` | **`2 / 1`（不变）** | `1 / 2` |
| `ai_attempts` | `1` | **`1`（不变）** | `2` |
| `ai_reservations`（held / settled / actual） | `2(4.4B) / 1(2.2B, actual=520,800)` | **完全不变** | `1(2.2B) / 2(4.4B, actual=1,041,600)` |
| `cost_ledger`（reserve / release / settle） | `6 / 2 / 2 (1,041,600)` | **完全不变** | `6 / 4 / 4 (2,083,200)` |
| `budget_accounts`（`cny:global` & `cny:user`） | `reserved=4,400,000,000, spent=520,800` | **完全不变** | `reserved=2,200,000,000, spent=1,041,600` |
| **实际发送额度 `ai_send_limits`** | `sends:recognition:any: 1 / 10` | **`1 / 10`（不变，零额度消耗）** | `2 / 10` |
| **`ai_send_consumptions` 行数** | `1` | **`1`（不变）** | `2` |
| `ai_payloads`（总 / `jpeg-v1` / json） | `2 / 2 / 0` | **`2 / 2 / 0`（不变）** | `1 / 1 / 0` |

### 3.3 降级栅栏、排空回退与全阶段对账

- **保留 `jpeg-v1` 尝试降级**：执行 `alembic downgrade 0020` 返回退出码 **`1`**（`RuntimeError: jpeg-v1 recognition payloads remain; drain them first`）；前后快照逐表比对确认 `alembic_version=0021`、`ai_requests`、`ai_attempts`、`ai_reservations`、`cost_ledger`、`budget_accounts`、`ai_send_limits`（`2/10`）、`ai_send_consumptions`（`2`）与 `ai_payloads`（`1/1/0`）全部不变。
- **停新版 API 并排空回退**：新版 `0021` Worker 排空剩余 `jpeg-v1` 任务（`upstream_calls=1`，`ai_send_limits` `3/10`）；执行手册排空 SQL 返回 `jpeg_payloads = 0`；随后 `alembic downgrade 0020` 退出码 `0`（`ai_payloads.image` 列已删除 `0`）。
- **旧版 `0020` 正常处理与再升 `0021`**：切回 `0020` 镜像后 readiness 返回 `200`，成功入队并由 `0020` Worker 处理旧 JSON 任务 `L2`（`upstream_calls=1`，`ai_send_limits` `4/10`）；再升级至 `0021` 后 `photo_quota_check.py` 退出码 `0`，`0021` readiness 返回 `200`，4 条任务全部 `succeeded`、4 笔预留全部 `settled`（`reserved=0`、`spent=2,083,200`）、`ai_send_limits` `4/10`、`ai_send_consumptions=4`、`ai_payloads=0`、照片（`1` 张 `406,313 B`）与配额一致。

---

## 4. 步骤 4 实测结果（独立回环 Caddy/TLS 路径、可信代理、限流、连接池与耗时日志）

- **隔离 Caddy/TLS 实例**：使用服务器已装 `/opt/qingshi-stage/bin/caddy`（`v2.11.9`）+ 独立临时目录 `XDG_DATA_HOME`/`XDG_CONFIG_HOME` + `openssl` 生成的一次性测试 EC 证书（`SAN=IP:127.0.0.1,IP:127.0.0.2`），监听 `https://127.0.0.1:53901`，复用与 `backend/ops/hk/Caddyfile` 相同的 `header_up X-Forwarded-For/Proto/Host`、`-Forwarded`、`-X-Real-IP`、安全头与 `@backend` 路由规则；启动前 `caddy adapt --validate` 退出码 `0`，测完优雅退出（[`logs/isolated-caddy.log`](logs/isolated-caddy.log) `exit_code=0`）。主机原 Caddy 与 `*:443` 监听全程未受影响。
- **主机负载窗口**：负载前 `load average: 1.65, 0.71, 0.43`，负载后 `1.92, 0.78, 0.45`（无 C 组并发压测冲突）。
- **TLS 入口与安全头**：经实际 TLS 请求 `/health/ready` 返回 `200 {"status":"ok"}`，响应头包含 `Strict-Transport-Security: max-age=31536000`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`Cache-Control: no-store`；非 `@backend` 路径返回 `404`。
- **实际 TLS 可信代理与伪造头剥离**：分别以真实源地址 `127.0.0.1`（携带伪造 `X-Forwarded-For`/`Forwarded`/`X-Real-IP: 203.0.113.77`）和 `127.0.0.2`（携带伪造 `203.0.113.88`）经 TLS 访问 `/v1/auth/login`，核对 `auth_rate_limits` HMAC 桶：
  - `login:ip:127.0.0.1` = **`1`**，`login:ip:127.0.0.2` = **`1`**（双源独立分桶）
  - 伪造 `203.0.113.77` = **`0`**，伪造 `203.0.113.88` = **`0`**，容器网桥网关 `172.30.92.1` = **`0`**。
- **实际 TLS 入口限流与 `Retry-After`**：经 TLS 并发 24 次（12 并发线程）请求 `/v1/sync/photos/verify`，返回 **`1 × 200` + `23 × 429`**；全部 23 条 `429` 逐条校验均返回 `error.code="rate_limited"` 且携带 **`Retry-After: 5`**（原始 24 条逐请求记录见 [`server-step2-4-summary.json`](server-step2-4-summary.json)）。
- **连接池与 PostgreSQL 活动采样**：有效池配置 `DB_POOL_SIZE=10`、`DB_MAX_OVERFLOW=10`（上限 `20`）；TLS 并发期间采样 `pg_stat_activity` 观测最大连接数 `7`（低于池上限 `20`），锁等待 `0`。
- **请求 / 队列 / 上游耗时日志**：
  - API 容器日志 [`logs/step4-api-0021.log`](logs/step4-api-0021.log)：归档 32 条结构化 `{"event": "http", ..., "duration_ms": ...}` 记录（覆盖 `/health/ready`、`/v1/auth/login`、`/v1/sync/photos/verify` 200/429 及经 TLS 入队的 `/v1/ai/recognitions` 202）。
  - Worker 耗时日志 [`logs/step4-worker-timing.log`](logs/step4-worker-timing.log)：归档 `S4` 任务的 `{"event": "ai_dispatch", ..., "queue_wait_ms": 1724}` 与 `{"event": "worker_finished", ..., "provider_latency_ms": 20, "settled": true, "final_state": "succeeded"}`（步骤 4 终态 5 条任务全部结算，`ai_send_limits` `5/10`，`reserved=0`）。

---

## 5. 严格清理状态（P1 + P2 实战核验）

1. **归属复核**：`ownership_verified=true`（校验独占工作目录 inode/realpath/token 与本轮创建的容器/卷归属无误）。
2. **停库与精确退出码校验**：`cleanup.compose_stop` 退出码 `0`；`docker inspect <db_cid>` 退出码 `0` 且精确返回 **`false|exited|0`**；本项目运行容器为空（`db_stop_verified=true`）。
3. **隔离资源拆除与残留复核**：`down -v --remove-orphans` 退出码 `0`；本项目容器/卷/网络残留均为空；独占工作目录 `/tmp/qingshi-accept-d24-a95cdf28-zlx_ji0m` 已删除（`work_dir_deleted=true`），远程收发目录已删除。
4. **既有服务未受影响**：清理后核实原 6 个既有容器（`qingshi-stage-*` 4 个、`qingshi-vc63-azure-f6fd32d2-*` 2 个）持续运行中，宿主 `*:443` 监听保持原样。

---

## 6. 通过 / 失败 / 阻断项总表

| 项 | 状态 | 证据 |
| --- | --- | --- |
| P1 隔离项目与目录归属校验 + 失败回归（已有同名资源、路径别名） | **PASS** | [`isolated_lifecycle.py`](isolated_lifecycle.py)、[`regressions/lifecycle-regressions.log`](regressions/lifecycle-regressions.log) |
| P2 数据库 `false\|exited\|0` 严格校验 + 失败回归（`137`、状态检查失败、正常对照） | **PASS** | [`regressions/lifecycle-regressions.json`](regressions/lifecycle-regressions.json) |
| 步骤 2：`0020 → 0021`、新旧 Worker 兼容、离线上游替身与发送额度零副作用对照、租约接管 | **PASS** | [`server-step2-4-summary.json`](server-step2-4-summary.json) |
| 步骤 3：保留 `jpeg-v1` 降级栅栏拒绝、停新版 API 排空、回退 `0020` 验证及再升 `0021` 对账 | **PASS** | [`server-step2-4-summary.json`](server-step2-4-summary.json)、[`server-step2-4-commands.json`](server-step2-4-commands.json) |
| 步骤 4：隔离 Caddy/TLS 路径、可信代理、429 `Retry-After`、连接池采样与请求/队列/上游耗时日志 | **PASS** | [`logs/step4-api-0021.log`](logs/step4-api-0021.log)、[`logs/step4-worker-timing.log`](logs/step4-worker-timing.log)、[`logs/isolated-caddy.log`](logs/isolated-caddy.log) |
| P1 + P2 实战停库校验与隔离清理（既有服务与步骤 1 归档完整保留） | **PASS** | [`server-step2-4-summary.json`](server-step2-4-summary.json)、[`SHA256SUMS`](SHA256SUMS) |
| 失败 / 阻断项 | **无（0）** | — |

---

## 7. 本目录文件清单

- [`README.md`](README.md)：本报告
- [`isolated_lifecycle.py`](isolated_lifecycle.py)：P1/P2 独占隔离与停库守卫共用模块
- [`test_lifecycle_regressions.py`](test_lifecycle_regressions.py)：P1/P2 失败回归与正常对照脚本
- [`regressions/lifecycle-regressions.log`](regressions/lifecycle-regressions.log)、[`regressions/lifecycle-regressions.json`](regressions/lifecycle-regressions.json)：失败回归实跑日志、退出码与原始 JSON
- [`run_server_step2_4.py`](run_server_step2_4.py)：服务器步骤 2–4 执行脚本
- [`server-step2-4-summary.json`](server-step2-4-summary.json)：固定镜像 digest、步骤 2–4 结果、迁移与账务对账、Caddy/TLS 与连接池采样及清理状态
- [`server-step2-4-commands.json`](server-step2-4-commands.json)：全部 203 条脱敏命令、输出与退出码
- [`logs/isolated-caddy.log`](logs/isolated-caddy.log)、[`logs/step4-api-0021.log`](logs/step4-api-0021.log)、[`logs/step4-worker-timing.log`](logs/step4-worker-timing.log)：隔离 Caddy、API 请求耗时与 Worker 队列/上游耗时原始日志
- [`SHA256SUMS`](SHA256SUMS)：本目录全部文件 SHA-256 校验清单
