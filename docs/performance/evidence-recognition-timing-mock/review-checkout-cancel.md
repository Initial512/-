# 长 GET 取连接取消复核

开工分支为 `codex/recognition-timing`，HEAD 为 `0c29a7229d8f2aa2831a090f3bb05f8afd3b7a0d`，工作区和暂存区均干净。`master` 指向 `e77e0d7a5a4e8a38f5ecc5ab2ba00521b18b42a1`。复跑使用真实 SQLite 3.53.1 文件、私有 Unix 套接字上的隔离 PostgreSQL 17.12 和 Mock Provider。两种数据库均使用一个正常连接槽，溢出上限为 0。

## 修前后时序

| 阻塞点 | 故障门控 | 修前 | 修后 |
| --- | --- | --- | --- |
| `pre_ping` | 复用已归还的真实连接，在驱动探测调用处挂起 | HTTP 以 `504` 或 `499` 结束后 250 ms，唯一槽仍被旧探测占用 | 旧探测仍挂起时，新连接接手。放行旧探测后，迟到的成功和失败都只影响旧连接 |
| 首次物理建连 | 清空池后挂住第一次 `Dialect.connect`，放行后建立真实连接 | HTTP 以 `504` 或 `499` 结束后 250 ms，唯一槽仍被旧建连占用 | 在旧建连还未返回时，新连接已处理普通请求。旧建连返回的物理连接随后关闭 |
| 探测失败后重连 | 关闭池中空闲的物理连接，观察真实探测失败和连接失效，再挂住重连 | HTTP 以 `504` 或 `499` 结束后 250 ms，唯一槽仍被旧重连占用 | 在旧重连还未返回时，新连接已处理普通请求。迟到的重连随后关闭 |

每个阻塞点在两种数据库各执行两次。一轮使用 340 ms 等待预算，超时返回 `504 operation_wait_timeout`。另一轮在 4,000 ms 预算内确认门控挂起后注入 ASGI `http.disconnect`，服务端按 `499` 退出。基线上的同一批用例在 SQLite 和 PostgreSQL 各复现 6 次槽无法及时释放。

长 GET 的排队、存活探测、物理连接、探测失败后的重连及后续 SQL 共用同一单调截止点和断开信号。取消后，连接池立即获得可用槽，迟到的驱动操作持有自己的连接直到能够关闭。旧探测的失败无法更新新槽的连接失效范围。驱动取消和关闭按旧句柄同步。每个进程最多并行 8 个长 GET 驱动取连接调用，等候执行的调用也计入原截止时间。普通请求继续由现有连接池按原规则探测、连接和复用。

## 单连接池观察

候选的最终专项复跑记录如下。释放耗时从观察到 HTTP 处理器退出，到借出数 `1 → 0`。两个普通 GET 的耗时合并计量，涵盖 `/v1/me` 和原 `operation_id` 的普通状态 GET。

| 阻塞点 | 触发 | SQLite 槽释放 / 普通 GET | PostgreSQL 槽释放 / 普通 GET |
| --- | --- | ---: | ---: |
| `pre_ping` | `504` | 0.0 / 3.8 ms | 5.7 / 6.5 ms |
| `pre_ping` | `499` | 27.6 / 2.4 ms | 22.7 / 7.2 ms |
| 首次建连 | `504` | 0.0 / 3.4 ms | 0.0 / 8.6 ms |
| 首次建连 | `499` | 27.7 / 2.5 ms | 21.9 / 8.4 ms |
| 重连 | `504` | 5.2 / 4.9 ms | 5.6 / 8.1 ms |
| 重连 | `499` | 27.5 / 2.7 ms | 27.8 / 6.2 ms |

两条普通 GET 都在旧门控保持关闭时成功。测试观察到它们借用同一条新的健康连接，并对该连接执行存活探测。保持健康连接借出，再放行旧门控，确认旧句柄关闭且健康连接仍能执行 SQL。归还健康连接后，借出、空闲、溢出数为 `0 / 1 / 0`，随后再次查询仍复用该连接。

## 原操作结果与回归

每个故障用例均用原 `operation_id` 查询待处理状态，随后由 Mock Worker 完成该任务。重开读回同一 `request_id` 的结果。每例核对一次 Mock 调用、一条派发记录、一次 140 合成单位结算和原有 6 条账务记录。已有回归继续覆盖 SQL 执行中的取消、重复长 GET 返回 `409`、通知后台发送、500 ms 兜底、通知丢失与业务回滚。

| 回归 | 结果 |
| --- | --- |
| SQLite 相关后端回归 | 115 通过，3 跳过 |
| 隔离 PostgreSQL 相关后端回归 | 176 通过 |
| 最终连接池专项复跑 | SQLite 和 PostgreSQL 各 6 通过 |
| 首帧、Android 离页、429 及照片计数客户端回归 | 3 套件，59 通过 |
| K60 用户 11 原归档 | SHA-256 逐项校验 91/91 |

## 复跑命令

从候选工作树根目录执行。用 `TIMING_PYTHON` 和 `PGBIN` 可替换本次使用的本机路径。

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
(cd "$evidence/k60-user-11" && shasum -a 256 -c SHA256SUMS)
```

专项复跑可使用 `checkout_root="$PWD"`。为复现修前故障，先在临时目录导出 `0c29a72`，复制同一份测试后将 `checkout_root` 改为该目录。基线两组专项各预期 6 失败，候选各预期 6 通过。

```bash
baseline=$(mktemp -d /private/tmp/qingshi-checkout-baseline.XXXXXX)
git archive 0c29a72 backend "$evidence/run-postgres-wake.sh" | tar -xf - -C "$baseline"
git -C "$baseline" init --quiet
cp backend/tests/test_recognition_wait.py "$baseline/backend/tests/"
checkout_root="$baseline"

(cd "$checkout_root/backend" && env -u QINGSHI_AUTH_TEST_DATABASE PROVIDER=mock ALLOW_REAL_AI=false \
  "$timing_python" -B -m pytest -q -s -p no:cacheprovider tests/test_recognition_wait.py \
  -k before_driver_checkout_returns)
(cd "$checkout_root" && PGBIN="$pgbin" TIMING_PYTHON="$timing_python" \
  bash "$evidence/run-postgres-wake.sh" tests/test_recognition_wait.py \
  -k before_driver_checkout_returns)
```

[修前与候选日志摘录](review-checkout-cancel-results.txt) · [上一轮 SQL 取消与通知回归](review-db-cancel-notifications.md) · [K60 原归档](k60-user-11/README.md)
