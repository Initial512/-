# D 组步骤 4 补验

**通过。** 2026-12-02 在服务器新建隔离 Compose 项目 `qingshi-accept-d4-3b60cf23`，复用了已归档的 0021 镜像。步骤 1–3 沿用原始证据。照片入口全局并发 4、同账号并发 1、分块 192 KiB，应用连接池维持 10 + 10。

## 网络归属与失败回归

启动 PostgreSQL 后，从实际 DB 容器登记已挂载的网络完整 ID 和数据卷名。单独 `stop api`、最终 `stop api db` 前，均核对目录、容器、卷及网络归属。网络校验同时查项目标签、项目名前缀、登记网络的实际 ID、名称与项目标签，以及项目容器实际挂载的网络。停库后要求 Docker 检查退出码为 0、状态精确为 `false|exited|0`、项目运行容器为空，再做一次归属核对，随后才执行 `down -v`。

原有 6 项和新增两条失败回归全部通过。第一条证明在 stop 前发现未登记网络时，单独停 API 的守卫与最终清理均拒绝，stop、down 和目录删除均未执行。它还覆盖同名异 ID、错误标签、查询失败和容器附加的外部网络。第二条证明 stop 成功、停库状态确认后出现未登记网络时，down 和目录删除均未执行。两条失败场景的隔离目录和保留文件均存在。正常对照完成清理。[归属守卫](isolated_lifecycle.py) · [回归脚本](test_lifecycle_regressions.py) · [回归原始结果](regressions/lifecycle-regressions.json) · [退出码](regressions/lifecycle-regressions.log)

## 服务器步骤 4

| 核对项 | 结果 |
| --- | --- |
| 实际 TLS readiness | 独立 Caddy `127.0.0.1:33837`，证书链与 IP SAN 验证通过。`/health/ready` 200，安全头符合预期，路由清单之外返回 404。 |
| 可信代理 | 两个真实回环 IP 分别记入独立登录桶，各 1 次。两个伪造 IP 和网桥网关桶计数均为 0。 |
| 入口限流 | 12 并发、15 波，共 180 条实际 TLS 照片核验请求。18 条 200，162 条 429。每条 429 的错误码均为 `rate_limited`，`Retry-After` 均为 `5`。 |
| API 耗时 | 195 条原生 HTTP 耗时日志，其中 180 条照片核验均与客户端请求 ID 匹配。 |
| Worker 耗时 | 经 TLS 入队 202，同一任务排队 1718 ms、离线上游耗时 20 ms，调用 1 次并成功结算。 |
| 停库和隔离清理 | DB 返回 `false\|exited\|0`。归属复核后 `down -v` 退出 0，容器、卷、网络和工作目录均已清理。 |
| 宿主服务 | 前后 6 个现有容器的 ID、运行状态及启动时间一致，宿主 `*:443` 监听的 Caddy PID 一致。隔离 Caddy 收到 SIGTERM 后退出 0。 |

成功轮服务器命令共 76 条，退出码均为 0。窗口前后查询均无 C 组 `qingshi-photo-cap-*` 容器运行。共享服务器上的本轮 D 组负载窗口为 **2026-12-02 12:58:40.174 至 12:58:43.174（UTC+08:00）**。[逐请求记录](server-attempt-b/load-window-1.json) · [命令和退出码](server-attempt-b/commands.json) · [实跑摘要](server-attempt-b/summary.json) · [TLS 日志](server-attempt-b/logs/isolated-caddy.log) · [API 日志](server-attempt-b/logs/step4-api-0021.log) · [Worker 日志](server-attempt-b/logs/step4-worker-timing.log)

首次服务器运行的传输命令使用 `umask 077`，导致隔离调度标记的挂载目录对应用 UID 不可读。`authorize-empty` 返回 `dispatch_isolated`，退出码 1，负载尚未开始。复跑显式设置了本轮只读挂载目录的可遍历权限，私有文件保持 `0600`。两轮均按守卫清理，证据取回后复核无残留并删除了两份传输目录。[首次失败摘要](server-attempt-a/summary.json) · [首次失败命令](server-attempt-a/commands.json) · [首次退出码](server-attempt-a/runner-exit.txt) · [清理复核](remote-transport-cleanup.log)

## 两层采样与复算

所有墙钟时间均来自同一台服务器，原始记录使用 Unix 纳秒。客户端每条请求有开始和结束时间。只读探针记录请求进入 ASGI 到发送最终响应体之前的服务端区间，并用标签与 API 请求 ID 匹配。只有落入至少一个匹配 ASGI 请求区间的池事件或池样本计入窗口统计。PG 样本要求整次 SQL 从语句起点到采样结束都落入同一条请求区间。两层样本共同覆盖 178 条请求。

| 观测层 | 范围与结果 |
| --- | --- |
| 应用连接池 | 每 10 ms 记录池借出数，并逐次记录成功 checkout 和 checkin，池峰值基于事件和周期样本重算。在途窗口中有 63 条周期样本、198 次 checkout，实际借出峰值 9。 |
| 取连接耗时 | 每次调用 `QueuePool.connect()` 从调用前到返回或抛异常，使用单调时钟计时，包含池排队及发生时的建连和 pre-ping。198 次取连接，最小 0.202 ms、中位秩 5.090 ms、最大 30.582 ms，池超时 0、其他取连接错误 0。该口径为取连接总耗时。 |
| PostgreSQL | 10 ms 间隔的独立持久 `psql` 会话，排除采样 PID，仅计算当前数据库的客户端后端。260 条原始样本中 60 条与 ASGI 在途请求重叠。重叠样本的连接总数峰值 12、活跃峰值 3、空闲峰值 11、锁等待峰值 0。原始零值保留。 |

[连接池及 ASGI 原始事件](server-attempt-b/pool-probe.jsonl) · [PostgreSQL 原始样本](server-attempt-b/pg-samples-1.json) · [窗口统计](server-attempt-b/summary.json) · [采样和统计代码](sample_load.py) · [只读探针](pool_probe.py) · [复算脚本](replay_evidence.py)

在本目录运行以下命令可复算窗口、核对服务器执行输入的哈希，并校验三处生命周期操作的命令顺序。

```bash
python3 -B replay_evidence.py
shasum -a 256 -c SHA256SUMS
```

## 输入与归档完整性

- 起始提交 `71162f1053409e2667e87159fa2c1f87496eb6ea`，应用固定源码 `36d01024557434654e94f769a81913b6a5a5429c`。归档由 `git archive --format=tar <source-sha> backend | gzip -n` 生成，与已有 0021 源码归档的 SHA-256 一致，值为 `141c535197dc8d0f8f498b6f95e776d12aa3428307a224cc08c2e120617f025d`。[固定源码](source/d-group-step4-source-0021.tar.gz)
- API 固定镜像 `qingshi-accept-d24@sha256:5525f84ec202144cd1bfc6ca5a1f44fc58b5d3a6e81db292966d2bac37ff4cba`，PostgreSQL 固定镜像 `postgres@sha256:304ab813518754228f9f792f79d6da36359b82d8ecf418096c636725f8c930ad`。两者的本地 digest 均经服务器检查。[实跑脚本](run_server_step4.py) · [服务器执行输入哈希](server-attempt-b/executed-inputs.sha256)
- 原目录、`server-step1`、`server-step2-4` 三份原有清单全部匹配，原始证据路径与内容保留。[旧归档复核](previous-archives-check.log) · [本轮 SHA-256 清单](SHA256SUMS)
