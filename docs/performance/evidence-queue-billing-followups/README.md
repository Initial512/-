# C 组队列账务日志与发送限额复核

## 固定版本

| 节点 | 完整 SHA |
| --- | --- |
| 集成前本地 `master` | `cb95be8e30ca6678a5901883f1dc15eeee514545` |
| 恢复隔离账务异常日志 | `d7bf2bd5ddf168c2d19f72bb7f8abdef932a0e71` |
| 发送限额查询及并发回归 | `d24a0f4965668e38a87fed1ac664bfda65472739` |
| C 组合并提交 | `5732aaec69d7402fefba9b0f2109b6e626a9e51a` |

合并提交的两个父提交是集成基线和来源分支末端。生产变更在 `Queue.quarantine_restored()`。恢复隔离缺价事件在事务提交后发出。缺价先后两种顺序均保持 `billing_integrity_error` 优先。故障注入验证提交失败时账务完整回滚且无异常日志误报，随后成功重试只发出一次结构化事件。发送限额两次查询仍保留。

## 实跑环境与测试

macOS 27.2.1 arm64、Python 3.12.16、SQLite 3.53.1、PostgreSQL 17.4、pytest 8.3.5、SQLAlchemy 2.0.40、psycopg 3.2.6 和 FastAPI 0.115.12。测试使用合成账号、预算和测试价格。PostgreSQL 仅通过临时 Unix 套接字连接。专项包括 `test_batch_cancel.py`、`test_send_limits_available.py`、`test_real_send_limits.py` 和 `test_queue.py`。

| 阶段 | 数据库 | 四套专项通过 / 失败 / 跳过 | 后端全量通过 / 失败 / 跳过 |
| --- | --- | --- | --- |
| 推进前候选 | SQLite | 89 / 0 / 20 | — |
| 推进前候选 | PostgreSQL | 109 / 0 / 0 | — |
| 推进后合并提交 | SQLite | 89 / 0 / 20 | 561 / 0 / 49 |
| 推进后合并提交 | PostgreSQL | 109 / 0 / 0 | 610 / 0 / 0 |

已在独立干净检出对同一合并提交分别执行推进前专项和推进后全量。SQLite 跳过 PostgreSQL 专用的 SQL 测量、行锁并发等用例。通过、失败和跳过的明细以 JUnit 和原始测量为准。归档作为后续证据提交加入，后端代码与合并提交相同。

## 测量

驱动调用按 SQLAlchemy `before_cursor_execute` 事件计数，语句数按参数组计数。`executemany` 一次调用可包含多组语句。用户删除只统计 `delete_user_content` 本体，恢复隔离统计 `quarantine_restored` 整体。

| 200 条任务 | 驱动调用 | 语句 | 滚动窗口读取 |
| --- | ---: | ---: | ---: |
| 用户删除 | 17 | 810 | — |
| 恢复隔离 | 21 | 813 | — |
| 真实价格滚动窗口 | 23 | 815 | 1 |

来源分支、合并候选和本地 `master` 的测量均通过原 P2-5 的八组归一化账务快照核对。[来源测量](results/source-postgresql-measurements.jsonl) · [合入前测量](results/candidate-postgresql-measurements.jsonl) · [合入后测量](results/master-postgresql-measurements.jsonl)

| 入队场景 | SQLite 请求调用 / 语句 | PostgreSQL 请求调用 / 语句 | 限额调用 / 语句 |
| --- | ---: | ---: | ---: |
| 接受 | 28 / 30 | 29 / 31 | 2 / 2 |
| 发送额度不足 | 9 / 9 | 10 / 10 | 1 / 1 |
| 任务类型禁用 | 8 / 8 | 9 / 9 | 0 / 0 |

接受时两次限额查询各一条语句，分别位于载荷写入前和控制行加锁后。派发前原子扣减逻辑保持原样。[SQL 实跑输出](results/send-limit-sql.txt)

## 反证

| 临时变体 | 用例 | 原始与独立重放结果 |
| --- | --- | --- |
| 移除无锁预检的限额查询 | SQLite `test_enqueue_send_limit_sql_and_refusal_order[quota]` | 额度和价格都不可用时，仍为 503，但错误码从 `real_vision_slot_unavailable` 变为 `price_unconfigured`。[补丁](counterexamples/without-precheck.patch) · [原始 JUnit](counterexamples/without-precheck.sqlite.xml) |
| 移除加锁后的限额复核 | PostgreSQL `test_pg_parallel_enqueue_rechecks_last_shared_send` | 两个账号同时看到最后一个共享发送名额，第二个请求也返回 202。完整实现只接受一个请求，另一请求返回 503，重放复用已接受任务并只保留该任务的预留与账本。[补丁](counterexamples/without-locked-recheck.patch) · [原始 JUnit](counterexamples/without-locked-recheck.postgresql.xml) |

两份补丁仅用于隔离测试复现。本次合入的实现保留两次限额检查。

## 复跑

从包含本归档的本地仓库运行。预先安装后端依赖，并让 `PGBIN` 指向包含 `initdb`、`pg_ctl` 和 `postgres` 的目录。所有输出进入新建临时目录。

```bash
REPO="$(git rev-parse --show-toplevel)"
EVIDENCE="$REPO/docs/performance/evidence-queue-billing-followups"
P25="$REPO/docs/performance/evidence-p2-5-batch-cancel"
RUN="$P25/run.sh"
export PYTHON="$REPO/backend/.venv/bin/python"
export PGBIN=/absolute/path/to/postgresql/bin
WORK="$(mktemp -d)"
MERGE=5732aaec69d7402fefba9b0f2109b6e626a9e51a
mkdir "$WORK/merged"
git -C "$REPO" archive "$MERGE" backend | tar -xf - -C "$WORK/merged"
(
  cd "$WORK/merged/backend"
  bash "$RUN" sqlite "$WORK/sqlite" -s tests
  bash "$RUN" postgresql "$WORK/postgresql" -s tests
)
"$PYTHON" "$P25/verify-evidence.py" "$WORK/postgresql/measurements.jsonl"
```

专项可将 `tests` 替换为上表四个测试文件的路径。反证应在两个单独的临时导出目录重放。每个用例预期仅因上表中的业务断言失败，pytest 退出码为 1。

```bash
TIP=d24a0f4965668e38a87fed1ac664bfda65472739
replay() (
  set -eu
  variant=$1
  mode=$2
  test_path=$3
  mkdir "$WORK/$variant"
  git -C "$REPO" archive "$TIP" backend | tar -xf - -C "$WORK/$variant"
  cd "$WORK/$variant"
  git apply "$EVIDENCE/counterexamples/$variant.patch"
  cd backend
  code=0
  bash "$RUN" "$mode" "$WORK/$variant-result" -s "$test_path" || code=$?
  test "$code" = 1
)
replay without-precheck sqlite 'tests/test_real_send_limits.py::test_enqueue_send_limit_sql_and_refusal_order[quota]'
replay without-locked-recheck postgresql 'tests/test_real_send_limits.py::test_pg_parallel_enqueue_rechecks_last_shared_send'
```
