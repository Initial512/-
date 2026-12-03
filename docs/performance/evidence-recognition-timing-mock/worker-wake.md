# Worker 入队唤醒候选

开工基线为 `e77e0d7a5a4e8a38f5ecc5ab2ba00521b18b42a1`。本地候选分支为 `codex/recognition-timing`，Worker 变更接在[前台长轮询候选](foreground-long-poll.md)之后。验证使用 PostgreSQL 17.12、私有 Unix 套接字、合成账号和 Mock Provider。

## 通知与领取时序

新请求完成队列写入和账务预留后，在同一事务登记 `pg_notify('qingshi_queue_ready', '')`。PostgreSQL 只在事务提交后投递通知。重放原操作 ID 读回已有请求。Worker 进程独占一个自动提交的监听连接，与领取和结算连接池分开。启动直接查队列，每次重新 `LISTEN` 后广播一次核对信号。空闲线程收到通知后重新查询队列，500 ms 轮询继续兜底。行锁、租约、运行并发上限、派发幂等和账务规则沿用现有实现。

| 隔离场景 | 核对结果 |
| --- | --- |
| 提交与幂等重放 | 写入通知后暂停事务，另一会话查不到入队行，也收不到通知。放行事务后收到一次通知。重放返回原请求 ID，通知数仍为一次 |
| 回滚 | 已执行 `pg_notify` 后注入异常并回滚。队列无任务，监听端收到 0 次通知 |
| Worker 启动 | 先入队，再启动监听与 Worker。启动查到此前已提交的任务，Mock 派发及结算各一次 |
| 双 Worker 与重复通知 | 两个 Worker 均查到同一任务已就绪，额外发送两次通知。自开始提交至落终态约 27.3 ms，只有 1 条派发尝试、1 次 Mock 调用，账务结算一次 |
| 通知丢失 | 只屏蔽这次入队通知。从恢复空闲探测到任务结算约 532.9 ms，包含默认 500 ms 兜底及后续 Mock 执行 |
| 监听断线 | 主动断开此测试的监听后端，在重连前提交任务。新连接重新 `LISTEN` 并查出积压，约 446.3 ms 后任务结算，Mock 调用一次 |

以上毫秒数是单次本机观测。双 Worker、启动和重连用例将空闲轮询临时设为 3 秒，以区分主动唤醒和定时探测。丢通知用例使用正常 500 ms 配置。通知内容为空，任务身份、可派发性和结算依据来自数据库。

## 复跑

从独立工作树根目录执行。使用本机 PostgreSQL 二进制目录和已安装后端锁定依赖的 Python。脚本为当前运行创建并关闭独立数据库。

```bash
PGBIN=/path/to/postgresql/bin TIMING_PYTHON=python3.12 \
  bash docs/performance/evidence-recognition-timing-mock/run-postgres-wake.sh
```

在同样隔离条件下运行后端全量回归。

```bash
PGBIN=/path/to/postgresql/bin TIMING_PYTHON=python3.12 \
  bash docs/performance/evidence-recognition-timing-mock/run-postgres-wake.sh tests
```

首帧、Android 返回、429、照片计数及 K60 原始证据见[验收索引](README.md)。[全量和关键时序实测摘录](worker-wake-results.txt)
