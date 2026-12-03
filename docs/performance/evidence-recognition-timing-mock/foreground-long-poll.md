# 识别页前台长轮询候选

开工实际 HEAD 为 `e77e0d7a5a4e8a38f5ecc5ab2ba00521b18b42a1`。开工时工作树为 detached HEAD，`master` 指向同一 SHA，暂存区为空。已有 16 个已跟踪文件有改动（654 行新增、82 行删除），另有 126 个未跟踪文件。候选提交落在本地 `codex/recognition-timing`。第一个提交纳入已复核的首帧、Android 离页、429、照片计数和文本证据。K60 的 91 项归档摘要复核通过，诊断 APK、源码压缩包和录屏继续保存在该工作树的 `health-ai-app/artifacts` 下。[K60 验收归档](k60-user-11/README.md)

## 查询时序

| 场景 | 隔离验证 |
| --- | --- |
| 结果先到 | 已提交终态的操作用原 ID 请求，立即读到同一 `request_id` 和结果。普通 GET 与长 GET 返回一致 |
| 等待中完成 | 长 GET 先读到待处理状态，再释放连接和事务。SQLite 单连接池的 `/v1/me` 正常返回。Mock Worker 开始运行到等待中 GET 收到结果用了 8.6 ms。隔离 PostgreSQL 的独立 Queue Worker 用时 16.7 ms。两条都是单次本机样本，包含 Worker 执行 |
| 超时或失败 | SQLite 的 60 ms 等待配置约 62.0 ms 返回待处理状态。客户端依次用同一 ID 发长 GET 和普通 GET，Mock 503 也走普通 GET |
| 主动离页 | 只中止当前前台 GET 的 HTTP signal。SQLite 真实 ASGI 断开让服务端结束等待，Worker 仍可完成同一请求。客户端普通 GET 等上次传输退出后才发出，真实本地 SQLite 保存结果，重开同一餐可见结果，原尝试只有一条 `left_page` |
| 离页后查询失败再重开 | 普通 GET 返回 503 时保留本地待查记录。重开从已持久化的操作 ID 发起只读恢复，结果落库后显示在餐食详情，原尝试未补记结果首帧 |
| App 切后台 | 中止前台长 GET。等 App 恢复活跃后用同一 ID 继续普通 GET，原首帧保持 |
| 幂等与账务 | SQLite 场景中 1 条请求、1 条派发尝试、1 次 FakeProvider 调用，结算保留 140 合成单位和基线的 6 条账务记录。客户端各场景只发 1 次 POST，最多 1 个 GET 同时在途 |

客户端配置一个最长 4 秒的长 GET，服务端等待参数范围为 0–5,000 ms，预留普通 GET 回退时间。正在等待的请求只注册内存事件，数据库连接仅在读取操作状态和鉴权时短暂借用。PostgreSQL 在终态事务提交后投递通知，SQLite 同进程在事务提交后触发事件。每 500 ms 的短查询覆盖通知丢失与其他终态变更，读到终态后仍核验当前登录。长 GET 的客户端 HTTP 往返包含服务端等待，原始埋点附带 `requestedWaitMs`，服务器的终态提交到首次读出仍独立计时。

长 GET 的等待预算独立于接收请求体的时限。SQLite 回归用 250 ms 的请求体时限等待 350 ms，按长轮询窗口返回待处理状态。

全量 UI 测试中的两处相机断言已补齐原埋点传入的 `camera` 参数。两处旧断言均在本轮开工时的源码副本中复现，快门处理和埋点行为沿用原代码。

## 复跑

从工作树根目录执行，`TIMING_PYTHON` 指向安装了后端锁定依赖的 Python。使用测试用户、合成图片和 Mock Provider。

```bash
timing_python="${TIMING_PYTHON:-python3.12}"
(cd backend && "$timing_python" -B -m pytest -q -s -p no:cacheprovider \
  tests/test_recognition_wait.py tests/test_recognition_timing.py)
(cd health-ai-app && npm run test:ui -- --silent --runTestsByPath \
  __tests__/ui/recognition-ui-to-queue.test.tsx __tests__/meal-detail-reader.test.tsx \
  __tests__/router-dispatch.test.tsx)
TIMING_PYTHON="$timing_python" bash docs/performance/evidence-recognition-timing-mock/run-mock.sh \
  "$(mktemp -d /tmp/qingshi-first-frames.XXXXXX)"
```

设置 `QINGSHI_AUTH_TEST_DATABASE` 指向使用私有 Unix 套接字的临时 PostgreSQL，再运行下列检查。

```bash
(cd backend && "$timing_python" -B -m pytest -q -s -p no:cacheprovider \
  tests/test_recognition_wait.py -k test_pg)
```
