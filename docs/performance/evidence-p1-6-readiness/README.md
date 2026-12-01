# P1-6 `/health/ready` SQL 次数与故障回归证据

## 版本

| 角色 | SHA |
|---|---|
| 基线（master） | `6dc806c6c590b93448c7a9d8016e59592a2d9228` |
| 第一版候选（已被本轮取代） | `cbdc626618506e77389e13d61d64fc83e142b6c5` |
| 候选代码（本轮测量与回归对象） | `6baab1f32bdc97cde08142284cb4419593671ad8` |

本目录由其后的一次纯文档提交加入。该提交只改 `docs/`，后端代码与 `6baab1f` 相同。

## 环境

见 `results/environment.txt`。macOS 27.2.1 arm64，PostgreSQL 17.4，Python 3.12.14，SQLAlchemy 2.0.40，psycopg 3.2.6，FastAPI 0.115.12，httpx 0.28.1。

PostgreSQL 是一次性本地集群。只开 Unix 套接字（`-h ''`），不监听 TCP，信任认证只给本地临时用户。两个空库分别用基线和候选代码执行 `alembic upgrade head`，结果都是 `alembic_version = ['0020']`。全程用合成凭据，`PROVIDER=mock`，`ALLOW_REAL_AI=false`，不连生产库。

## 复现

```bash
cd docs/performance/evidence-p1-6-readiness
PGBIN=<含 initdb/pg_ctl/postgres 的目录> \
PYTHON=<装好后端依赖的 python> \
CAND=6baab1f32bdc97cde08142284cb4419593671ad8 \
./run.sh results
```

`run.sh` 的步骤：

1. 用 `git archive` 把两个 SHA 的 `backend/` 导出到临时目录，不改动工作区。
2. 初始化临时集群，建 `p16_base` 和 `p16_cand` 两个库，对这两个库设 `log_statement='all'`。
3. 两个库分别迁移到 0020 并核对版本。
4. 分别运行 `measure_ready.py`。
5. 停库并删除临时目录。

测量走真实 `/health/ready` 路由，用 httpx `ASGITransport` 调用，生产分支。做法与专项测试相同：用 `environment=test` 创建应用，再把配置切到 `production`，并装好 vault。

## 测量阶段

| 阶段 | 做法 |
|---|---|
| 冷启动 | 新进程第 1 次探针 |
| 连续 | 紧接着串行 10 次 |
| 缓存到期后并发 | 候选：把 readiness 时钟拨过 TTL，再用 `asyncio.gather` 同时发 16 次。基线没有缓存，直接同时发 16 次 |

## 统计口径

- **应用 SQL**：应用引擎上 SQLAlchemy `before_cursor_execute` 事件的次数。它不含连接池 pre-ping、方言初始化和驱动内部查询。
- **库端语句**：PostgreSQL `log_statement=all` 中带 `db=<测量库>` 前缀的 `LOG` 条目。简单协议（`statement:`）和扩展协议（`execute <name>:`）都计入，所以带参数的驱动类型查询也算在内。多行语句按一条计。
- 库端语句分四类：
  - `app`：与本阶段应用 SQL 文本一致。
  - `transaction`：只有 `BEGIN`、`COMMIT`、`ROLLBACK`。psycopg 在第一条语句前隐式发 `BEGIN`，连接归还时 SQLAlchemy 发 `ROLLBACK`。所以每次探针固定 2 条。冷启动另多 2 条，来自方言初始化。
  - `pool_ping`：`;`，即 `pool_pre_ping` 在复用旧连接时发的探测。新建的连接不发。所以冷启动是 0，并发阶段的数量取决于池里有几条可复用连接（本轮基线 2、候选 3）。
  - `driver_dialect`：首次建连时的方言初始化和驱动类型查询。共 7 条：`show standard_conforming_strings`、`select pg_catalog.version()`、`select current_schema()`、`show transaction isolation level`，以及 psycopg `TypeInfo` 的 `pg_type` 类型查询，加上包住它的 `SAVEPOINT "_pg3_1"` 和 `RELEASE "_pg3_1"`。`SAVEPOINT` 和 `RELEASE` 归在这一类，不归 `transaction`。
- `server_excluding_transaction` = 库端语句总数 − `transaction` 类。它包含驱动类型查询。

## 结果

原始数据见 `results/base.json` 和 `results/cand.json`。

| 阶段 | 探针 | 应用 SQL 基线→候选 | 库端合计 基线→候选 | 库端不含事务 基线→候选 |
|---|---|---|---|---|
| 冷启动 | 1 | 18 → 18 | 29 → 29 | 25 → 25 |
| 连续 | 10 | 180 → 10 | 210 → 40 | 190 → 20 |
| 缓存到期后并发 | 16 | 288 → 33 | 322 → 68 | 290 → 36 |

两边每次探针的返回都是 200 和 `{"status":"ok"}`。

- 候选每次探针 1 条应用 SQL，即 `SELECT version_num FROM alembic_version`。冷启动和到期时另加 17 条结构检查，合计 18 条。
- 并发 33 = 16 条版本检查 + 1 套 17 条结构检查。说明同一进程只刷新了一次。
- 报告里写的 15 条是旧基线。0020 上的实测是每次 18 条。

## 故障回归

以下测试都在 `backend/tests/test_readiness.py`，用可控时钟。

| 故障 | 何时发现 | 返回 | 测试 |
|---|---|---|---|
| 断库 | 立即 | 503 `server` | `test_database_outage_detected_immediately_and_recovers` |
| 断库且 vault 缺失 | 立即 | 503 `server`（先取连接） | `test_connection_outage_wins_over_missing_vault` |
| 仅 vault 缺失 | 立即 | 503 `sync_unavailable` | 同上，以及 `test_vault_missing_detected_immediately_and_recovers` |
| 版本错（`0019`、空、多行、`0021`） | 立即 | 503 `schema_not_ready` | `test_revision_mismatch_detected_immediately_and_recovers` |
| 冷启动时 0020 必需列缺失 | 立即 | 503 `server` | `test_schema_fault_on_cold_start_detected_immediately` |
| 运行中表或列缺失（`photo_quotas`、`health_sync_heads`、`content_kid`、`photo_receipt`） | 最晚 TTL（15 秒）到期 | 503 `server` | `test_schema_fault_detected_by_ttl_expiry_and_recovers` |
| 刷新者跑完最后一条结构 SQL 后、退出连接前被断开（真实 PostgreSQL，`pg_terminate_backend`） | 立即 | 刷新者和同批 5 个等待者都返回 503 `server`。等待者不重试。恢复后首个探针跑满 18 条 | `test_refresh_connection_exit_failure_fails_leader_and_waiters` |
| 刷新进行中，另一探针失败并清缓存（真实 SQLite 和 PostgreSQL） | 不写回旧结果 | 恢复后首个探针跑满 18 条。必需列缺失时返回 503 `server` | `test_refresh_started_before_failure_does_not_publish` |
| 刷新者在结构检查中失败 | 立即 | 刷新者和等待者都返回 503 `server`，下次跑满 18 条 | `test_concurrent_refresh_is_merged[True]` |
| 任一故障修好 | 下一次探针 | 200，并跑完整结构检查 | 以上各项 |

### 测试结果

| 文件 | 内容 |
|---|---|
| `results/tests-readiness-postgresql.txt` | 专项测试，19 通过 |
| `results/tests-readiness-sqlite.txt` | 专项测试，18 通过，1 跳过（仅限 PostgreSQL 的断连测试） |
| `results/tests-full-summary.txt` | 全量回归。PostgreSQL 572 通过，0 跳过。SQLite 535 通过，37 跳过，全是仅限 PostgreSQL 的用例 |
| `results/tests-reproduce-on-cbdc626.txt` | 用 `cbdc626` 的应用代码跑新增测试。PostgreSQL 4 项失败，SQLite 3 项失败，证明这些测试能抓到本轮修的问题 |

### 专项测试命令

在 `backend/` 下运行：

```bash
# SQLite
env -u QINGSHI_AUTH_TEST_DATABASE python -m pytest -v -p no:cacheprovider tests/test_readiness.py
# 隔离 PostgreSQL
QINGSHI_AUTH_TEST_DATABASE='postgresql+psycopg://p16@/p16_tests?host=<socket_dir>&port=5432' \
  python -m pytest -v -p no:cacheprovider tests/test_readiness.py
# 全量
python -m pytest -q -p no:cacheprovider -rs tests
```
