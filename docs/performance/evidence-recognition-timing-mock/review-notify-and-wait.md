# 通知与长 GET 复核修复

开工分支为 `codex/recognition-timing`，实际 HEAD 为 `0b1636e9ed19c6611ffc295702a8477b2ff7dd03`，工作区和暂存区均为空。`master` 指向 `e77e0d7a5a4e8a38f5ecc5ab2ba00521b18b42a1`。验证使用真实 SQLite 文件、私有 Unix 套接字上的隔离 PostgreSQL 17.12、合成账号和 Mock Provider。

## P1 通知与业务事务

| 场景 | 修前 | 修后 |
| --- | --- | --- |
| PostgreSQL 拒绝入队通知 | 通知 SQL 中止入队事务，POST 返回 503 | 入队与预留账务先提交。随后独立事务的通知失败，POST 仍返回 202。Worker 依靠 500 ms 空闲探测领取 |
| PostgreSQL 拒绝结算通知 | 通知 SQL 中止结算事务，原 GET 等不到可查询的终态 | 结果和账务先提交。随后独立事务的通知失败，已挂起的长 GET 用约 500 ms 的周期重查读到原结果 |
| 入队或结算的业务事务回滚 | 通知登记在业务事务内，随所在事务回滚 | 暂停提交时另一连接收不到通知。回滚后通知计数为零，入队无记录，结算保留已派发状态和账务预留，未发布结果 |

故障用例把对应的 `pg_notify` 参数换成 PostgreSQL 会拒绝的 8,000 字节载荷，实际触发数据库发送事务失败。每个成功闭环校验同一 `operation_id` 的 HTTP 重放返回原 `request_id`，总计一条请求、一条派发尝试、一次 Mock 调用、一份结果、一次 140 合成单位结算和原有的 6 条账务记录。通知异常仅记录频道名，不改变已提交结果。领取、租约、并发和账务仍走原有路径。

## P2 同一操作的重复长 GET

修前两个独立客户端查询同一操作时，各自登记周期重查。旧 GET 仍挂起时重连也会启动第二轮等待。

修后在同一 API 进程内按已鉴权账号和 `operation_id` 登记一轮长等待。第二个长 GET 马上收到 `409 operation_wait_in_progress`，它不查询操作状态，也不挂定时器。普通 GET 仍可查原 ID。旧 GET 收到 HTTP 断开后先释放登记，再由后续请求重新取得等待资格。两个账号提交相同 `operation_id` 的测试核对各自只收到自己的 `request_id`。客户端隔离 UI 回归用实际账号 HTTP 适配层验证了 409 和 504 均走原 ID 的普通 GET，一次 POST、最多一个客户端 GET 在途。

## P2 数据库等待预算与断开

修前在单连接池中挡住首次鉴权借连接、首次状态读取或后续重查借连接，预算到期或收到断开后，请求仍要等连接释放。六条用例均在持有连接的情况下复现。

修后从长 GET 进入处理器起共用一个单调时钟截止点。鉴权、借连接、状态查询、末次读取和会话复核都由这个截止点约束。最后一次查询与鉴权预留最多 50 ms，极短的等待按比例预留。查询已完成且仍为待处理时，可在有效会话下返回当前状态。数据库工作卡在截止点时返回 `504 operation_wait_timeout`，客户端用原操作 ID 回退普通 GET。HTTP 断开后内部按 499 结束。

SQLite 和 PostgreSQL 的单连接池分别固定三处阻塞，验证 504 或 499 在唯一连接归还前完成，等待登记随 HTTP 结束。已经运行的同步数据库调用由驱动收尾，迟到借到的连接直接归还。用普通 GET 复核原任务仍在，Mock Worker 照常完成，重开可读同一 `request_id` 的结果。另有会话撤销用例，验证终态和待处理回复发出前均重新鉴权。

## 复跑

从工作树根目录执行。使用安装了锁定依赖的 Python，并将 `PGBIN` 指向包含 `initdb`、`pg_ctl` 和 `postgres` 的本机工具目录。

```bash
timing_python="${TIMING_PYTHON:-python3.12}"
(cd backend && env -u QINGSHI_AUTH_TEST_DATABASE PROVIDER=mock ALLOW_REAL_AI=false \
  "$timing_python" -B -m pytest -q -s -p no:cacheprovider \
  tests/test_api.py tests/test_recognition_wait.py tests/test_recognition_timing.py tests/test_terminal_result_cache.py)

PGBIN=/path/to/postgresql/bin TIMING_PYTHON="$timing_python" \
  bash docs/performance/evidence-recognition-timing-mock/run-postgres-wake.sh \
  tests/test_worker_wake.py tests/test_recognition_wait.py

(cd health-ai-app && npm run test:ui -- --silent)
(cd health-ai-app && node --import ./__tests__/helpers/externalNetworkGuard.cjs \
  --test --test-concurrency=1 --disable-warning=ExperimentalWarning \
  --disable-warning=MODULE_TYPELESS_PACKAGE_JSON '__tests__/**/*.test.ts')

TIMING_PYTHON="$timing_python" bash docs/performance/evidence-recognition-timing-mock/run-comparison.sh \
  "$(mktemp -d /tmp/qingshi-review-photo-count.XXXXXX)"
```

[修前与修后日志摘录](review-notify-and-wait-results.txt) · [首帧、离页、429 和照片计数归档](README.md) · [K60 原始归档](k60-user-11/README.md)
