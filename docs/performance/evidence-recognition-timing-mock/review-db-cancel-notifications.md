# 长 GET 数据库取消与后台通知发送复核

开工分支为 `codex/recognition-timing`，HEAD 为 `7de3ba6af42a97ad55c735af968e5d97f269f83a`，工作区和暂存区均为空。`master` 指向 `e77e0d7a5a4e8a38f5ecc5ab2ba00521b18b42a1`。使用 Mock Provider、合成账号、真实 SQLite 3.53.1 文件和仅监听私有 Unix 套接字的隔离 PostgreSQL 17.12。修前用同一批故障注入测试复现。

## P2 长 GET 取消与单连接池

| 固定时序 | 修前 | 修后 |
| --- | --- | --- |
| 唯一连接被占用，长 GET 在首次鉴权借连接或周期状态重查借连接时超时 | HTTP 已返回 `504`，旧请求在连接归还后仍触发 checkout | 持有者尚未归还连接时 HTTP 已返回 `504 operation_wait_timeout`。持有者归还后，旧请求 checkout 为 0 |
| 同样的两处借连接阻塞，注入 ASGI `http.disconnect` | HTTP 已按 `499` 结束，旧请求在连接归还后仍触发 checkout | 请求在连接归还前按 `499` 结束。持有者归还后，旧请求 checkout 为 0 |
| 状态查询的 SQL 已开始执行，触发预算超时 | HTTP 结束后 250 ms 内，连接池仍有 1 个连接借出 | SQLite 收到 `SQLITE_INTERRUPT`（9），HTTP 结束时连接已归还。PostgreSQL 收到 `57014`，HTTP 结束后 5.7 ms 观察到连接归还 |
| 状态查询的 SQL 已开始执行，注入 HTTP 断开 | HTTP 结束后 250 ms 内，连接池仍有 1 个连接借出 | SQLite 收到 `SQLITE_INTERRUPT`（9），HTTP 结束时连接已归还。PostgreSQL 收到 `57014`，HTTP 结束后 5.6 ms 观察到连接归还 |

借连接用例保持唯一连接借出，直到 HTTP 退出后才归还。每个用例的借出数从 `1` 回到 `0`，归还后没有已取消请求的 checkout。运行 SQL 用例在状态 `SELECT` 中加入 SQLite 递归计算或 `pg_sleep(3)`。SQLite 由查询内部报告开始，PostgreSQL 由另一条连接观察到 `PgSleep`。HTTP 退出后每 5 ms 观察池状态。两个数据库的每个用例都验证 `/v1/me` 与普通状态 GET 在合计 350 ms 内返回。随后 Mock Worker 完成原请求，重开用同一 `operation_id` 读到原 `request_id` 的结果。

长 GET 的鉴权与状态读取共享 HTTP 的单调时钟截止点。账户模式的队列连接池在取连接前检查截止点和断开信号，已排队的旧请求退出时不会消耗已归还的连接。执行中由 PostgreSQL 事务内的 `statement_timeout` 和驱动取消机制，或 SQLite 进度回调及 `interrupt()` 终止 SQL。SQLite 文件锁等待也采用局部短上限，连接归还前恢复原设置。普通 GET 沿用原查询路径。同一进程内已鉴权账号与 `operation_id` 的重复长 GET 仍返回 `409`。客户端对 `409` 和 `504` 都沿用原 `operation_id` 走普通 GET。

## P2 提交后通知

| 固定时序 | 修前 | 修后 |
| --- | --- | --- |
| 入队提交后，独占锁挂住通知连接 | POST 等待发送，在锁保持期间超过 400 ms 仍无响应 | PostgreSQL 仍报告发送连接等待 advisory lock 时，已观察到 HTTP `202`，用时 25.7 ms。原任务在锁释放前已落库 |
| 第一条任务结算提交后，独占锁挂住结算通知，再放行同一个 Worker 的下一次领取 | Worker 等待发送，下一条任务 1 秒内未结算 | 确认发送挂起后才放行领取。同一个 Worker 在 9.3 ms 内完成下一条任务，第一条结算通知此时仍挂起 |
| 通知被 PostgreSQL 拒绝或丢失 | 业务提交已完成，发送和异常处理仍占用调用路径 | 拒绝入队通知时 POST 仍返回 `202`。丢入队通知时，Worker 的 500 ms 兜底在 539.9 ms 内完成任务。拒绝结算通知时，长 GET 的 500 ms 重查在 507.7 ms 读到结果 |
| 入队或结算的业务事务回滚 | 提交前无通知，回滚后无通知 | 两种事务均验证零通知。入队回滚无任务或预留记录，结算回滚保留派发与预留记录，终态结果未发布 |

两个发送点仍在各自业务事务成功提交之后。每个进程用一个后台发送线程和最多 128 条待发送的内存队列。发送使用独立 PostgreSQL 连接，连接超时为 3 秒，通知 SQL 超时为 500 ms。发送失败、队列满或进程退出时，由现有 500 ms 重查发现已经提交的状态。行锁、租约、并发限额与结算仍走现有路径。回归核对每条任务一条派发记录、一份结果、一次 140 合成单位结算及对应的 6 条账务记录。重放提交和查询原 `operation_id` 返回同一个 `request_id`。

## 保留的回归

| 验证 | 结果 |
| --- | --- |
| SQLite 接口、长等待、识图埋点、结果读取和就绪检查 | 109 通过，3 跳过 |
| 隔离 PostgreSQL 通知、长等待、Worker、队列、接口和就绪检查 | 170 通过 |
| 客户端 Android 返回、照片详情和识图入口 | 3 套件，59 通过 |
| 隔离首帧及照片计数对照 | 服务端 1 通过，客户端两组各 12 通过。列表读取成功时跳过独立计数，读取失败时走计数回退 |
| K60 用户 11 原归档 | SHA-256 逐项校验 91/91 |

首帧复跑中，系统返回后原尝试归为 `left_page`，后台完成并保存，重开无补记结果首帧。429 恰好计 1 次未达标，无入队或终态 GET。照片计数对照的两组共用 14 条尝试脚本，各组 3 秒分母均为 9，双帧成功分位数的样本均为 5。照片计数对照注入 25 ms 独立计数成本，两组达标数为 3 和 4，P50/P95 分别为 3,000/3,200 ms 和 2,975/3,175 ms。这组时间来自受控 Mock，K60 真机数据沿用原归档。

## 复跑命令

从工作树根目录执行。可以用 `TIMING_PYTHON` 和 `PGBIN` 指定本机安装了锁定依赖的 Python 与 PostgreSQL 工具。以下保留本次复跑使用的本机路径。

```bash
timing_python="${TIMING_PYTHON:-/Users/initial512/Desktop/AI健康APP/backend/.venv/bin/python}"
pgbin="${PGBIN:-/Users/initial512/.kiro/crew/scratch/f872201c/pg17/bin}"
evidence=docs/performance/evidence-recognition-timing-mock

(cd backend && env -u QINGSHI_AUTH_TEST_DATABASE PROVIDER=mock ALLOW_REAL_AI=false \
  "$timing_python" -B -m pytest -q -s -p no:cacheprovider \
  tests/test_api.py tests/test_recognition_wait.py tests/test_recognition_timing.py \
  tests/test_terminal_result_cache.py tests/test_readiness.py)

PGBIN="$pgbin" TIMING_PYTHON="$timing_python" bash "$evidence/run-postgres-wake.sh" \
  tests/test_worker_wake.py tests/test_recognition_wait.py tests/test_worker_polling.py \
  tests/test_queue.py tests/test_api.py tests/test_readiness.py

(cd health-ai-app && npm run test:ui -- --runTestsByPath \
  __tests__/router-dispatch.test.tsx __tests__/meal-detail-reader.test.tsx \
  __tests__/ui/recognition-ui-to-queue.test.tsx --silent)
TIMING_PYTHON="$timing_python" bash "$evidence/run-comparison.sh" \
  "$(mktemp -d /private/tmp/qingshi-db-notify-comparison.XXXXXX)"
(cd "$evidence/k60-user-11" && shasum -a 256 -c SHA256SUMS)
```

复现修前故障时，把同一批新用例放入基线临时快照。SQLite 预期 6 条失败，PostgreSQL 预期 8 条失败。

```bash
baseline=$(mktemp -d /private/tmp/qingshi-db-notify-baseline.XXXXXX)
git archive 7de3ba6 backend "$evidence/run-postgres-wake.sh" | tar -xf - -C "$baseline"
git -C "$baseline" init --quiet
cp backend/tests/test_recognition_wait.py backend/tests/test_worker_wake.py "$baseline/backend/tests/"

(cd "$baseline/backend" && env -u QINGSHI_AUTH_TEST_DATABASE PROVIDER=mock ALLOW_REAL_AI=false \
  "$timing_python" -B -m pytest -q -s -p no:cacheprovider tests/test_recognition_wait.py \
  -k 'contended_connection or running_database_statement')
(cd "$baseline" && PGBIN="$pgbin" TIMING_PYTHON="$timing_python" \
  bash "$evidence/run-postgres-wake.sh" tests/test_recognition_wait.py tests/test_worker_wake.py \
  -k 'contended_connection or running_database_statement or notification_is_blocked')
```

[修前与候选日志摘录](review-db-cancel-notifications-results.txt) · [首帧、离页及 429 归档](README.md) · [K60 真机归档](k60-user-11/README.md)
