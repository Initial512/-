# 长 GET 冷启动首次方言初始化取消复核

开工分支为 `codex/recognition-timing`，实际 HEAD 为 `74afb12f64f1f4ae952c49da1e802721d1334a32`，工作区和暂存区均干净。`master` 指向 `e77e0d7a5a4e8a38f5ecc5ab2ba00521b18b42a1`。使用锁定的 SQLAlchemy 2.0.40、真实 SQLite 3.53.1 文件、私有 Unix 套接字上的隔离 PostgreSQL 17.12 和 Mock Provider。

## 修前后时序

用一个 API 实例预置合成账号与待处理任务，再创建同库的独立冷 API 实例。受测 API 池大小为 1，溢出上限为 0，且尚未运行方言初始化。物理连接建立后，在首次 `dialect.initialize` 入口挂起旧长 GET。超时用例的长 GET 预算为 350 ms。断开用例的预算为 4,000 ms，在确认进入初始化后注入 ASGI `http.disconnect`。

基线中，长 GET 按 `504` 或 `499` 结束，连接池的借出数回到 0。普通请求建好替换物理连接后，仍在等待旧初始化持有的 SQLAlchemy `connect` 事件锁。两种数据库各有两条用例复现。

候选把方言探测放到已取得物理连接的 checkout 阶段。原有每连接设置仍在 `connect` 事件执行。初始化登记使用短锁，锁内无数据库 I/O。初始化归属随长 GET 的单调截止点或断开信号失效，普通请求可以接手。长 GET 在独立方言状态上执行首次探测，只有预算内完成的探测才发布元数据。迟到的操作仍负责清理旧物理连接。用例刻意让旧初始化在放行时写入一个过期的 schema 值，核对替换连接继续使用已发布的正确值。

## 单连接池观察

槽释放耗时从观察到 HTTP 处理器退出到借出数 `1 → 0`。普通 GET 观察从开始请求 `/v1/me` 起计，涵盖紧接着的原 `operation_id` 状态 GET。表中所有读数均在旧初始化门控未放行时取得。

| 数据库 | HTTP 退出 | 基线槽释放 | 基线普通 GET | 候选槽释放 | 候选两个 GET 合计 |
| --- | --- | ---: | --- | ---: | ---: |
| SQLite | `504` | 0.0 ms | 452.0 ms 时仍等待 | 0.0 ms | 6.0 ms |
| SQLite | `499` | 27.7 ms | 451.4 ms 时仍等待 | 22.3 ms | 5.2 ms |
| PostgreSQL | `504` | 0.0 ms | 452.7 ms 时仍等待 | 0.0 ms | 22.0 ms |
| PostgreSQL | `499` | 28.4 ms | 452.9 ms 时仍等待 | 22.8 ms | 6.4 ms |

每个候选用例均保持替换连接借出，再放行旧初始化。测试观察到旧连接关闭，替换连接继续执行 `SELECT 1`。归还后，池的借出、空闲、溢出读数为 `0 / 1 / 0`，后续请求复用替换连接。另有正常完成的冷长 GET 用例，验证方言信息只初始化一次，后续新物理连接继续使用已发布的配置。

## 原操作结果与回归

每条故障用例先用原 `operation_id` 普通读取待处理状态，再由 Mock Worker 完成。重开读取到同一 `request_id` 的结果，每例核对一次 Mock 调用、一条派发记录、一次 140 合成单位结算及原有 6 条账务记录。已有回归覆盖 `pre_ping`、首次建连、重连、执行中 SQL 取消、重复长 GET 的 `409`、后台通知及 500 ms 兜底。

首轮 PostgreSQL 全组中，既有的丢通知用例出现一次约 21 ms 的唤醒。用例原先只观察数据库中的 LISTEN 状态，启动回调可能在故障计时开始后才唤醒 Worker。测试现在等待真实 LISTEN 的启动回调完成，再启动 Worker 的探测循环。复跑中丢通知后 524.8 ms 完成，结算通知失败后 509.5 ms 读到原结果。Worker 和通知生产逻辑沿用现有代码。

SQLite 后端回归 153 条通过、5 条跳过，隔离 PostgreSQL 后端复跑 216 条通过。客户端的首帧、Android 离页、429 和照片计数回归 59 条通过。K60 原归档的 91 项 SHA-256 校验全部通过。

## 复跑命令

从候选工作树根目录执行。用 `TIMING_PYTHON` 和 `PGBIN` 可替换本次使用的本机路径。

```bash
timing_python="${TIMING_PYTHON:-/Users/initial512/Desktop/AI健康APP/backend/.venv/bin/python}"
pgbin="${PGBIN:-/Users/initial512/.kiro/crew/scratch/f872201c/pg17/bin}"
evidence=docs/performance/evidence-recognition-timing-mock

(cd backend && env -u QINGSHI_AUTH_TEST_DATABASE PROVIDER=mock ALLOW_REAL_AI=false \
  "$timing_python" -B -m pytest -q -s -p no:cacheprovider \
  tests/test_api.py tests/test_auth.py tests/test_recognition_wait.py \
  tests/test_recognition_timing.py tests/test_terminal_result_cache.py tests/test_readiness.py)

PGBIN="$pgbin" TIMING_PYTHON="$timing_python" bash "$evidence/run-postgres-wake.sh" \
  tests/test_worker_wake.py tests/test_recognition_wait.py tests/test_worker_polling.py \
  tests/test_queue.py tests/test_api.py tests/test_auth.py tests/test_readiness.py

(cd health-ai-app && npm run test:ui -- --runTestsByPath \
  __tests__/router-dispatch.test.tsx __tests__/meal-detail-reader.test.tsx \
  __tests__/ui/recognition-ui-to-queue.test.tsx --silent)
(cd "$evidence/k60-user-11" && shasum -a 256 -c SHA256SUMS)
```

以下命令在基线临时快照运行同一份故障门控测试，预期两种数据库各失败两条。把 `checkout_root` 设为候选工作树即可复跑修后专项。

```bash
baseline=$(mktemp -d /private/tmp/qingshi-init-baseline.XXXXXX)
git archive 74afb12 backend "$evidence/run-postgres-wake.sh" | tar -xf - -C "$baseline"
git -C "$baseline" init --quiet
cp backend/tests/test_recognition_wait.py "$baseline/backend/tests/"
checkout_root="$baseline"

(cd "$checkout_root/backend" && env -u QINGSHI_AUTH_TEST_DATABASE PROVIDER=mock ALLOW_REAL_AI=false \
  "$timing_python" -B -m pytest -q -s -p no:cacheprovider tests/test_recognition_wait.py \
  -k cold_wait_releases)
(cd "$checkout_root" && PGBIN="$pgbin" TIMING_PYTHON="$timing_python" \
  bash "$evidence/run-postgres-wake.sh" tests/test_recognition_wait.py -k cold_wait_releases)
```

[修前与候选日志摘录](review-cold-dialect-init-results.txt) · [上一轮取连接取消回归](review-checkout-cancel.md) · [K60 原归档](k60-user-11/README.md)
