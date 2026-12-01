# Managed recognition 终态结果缓存证据

## 交付身份

- 工作树：`/private/tmp/qingshi-terminal-result-cache`
- 分支：`codex/terminal-result-cache`
- 基线完整 SHA：`39eff7d5c8fab92c186e4884a10d2662f82d7058`
- 被测候选代码完整 SHA：`e195ad733e35c519ef40437ea7e92d3089d25235`
- 候选代码提交时间：`2026-12-01T20:28:33+08:00`
- 本目录为独立证据提交；最终交付 SHA 以候选分支 `HEAD` 和交付回复为准。
- 未合入 master，未推送，未部署；主工作区未用于修改或测试。

## 实现边界

`backend/app/terminal_result_cache.py` 提供默认 5 秒 TTL、128 条上限的线程安全进程内 LRU。仅 managed recognition 的终态 `AIResult.result` 在成功 `ContentVault.open` 后进入缓存。键绑定 request ID、固定 `:result` 解密上下文、当前完整 envelope 的规范 JSON 摘要和当前密钥的完整 SHA-256 指纹。

`queue.py` 仅在 `Queue.view`、`Queue.access`、`Queue.access_operation` 接线。每条 GET 仍执行现有 HTTP 会话认证、账号归属查询、请求过期检查、原始状态读取、当前 `AIResult` 读取和响应组装；缓存只替代命中时的 AES-GCM 解密与 JSON 解码。ACK、取消、幂等重放、legacy 来源和明文兼容路径默认不使用缓存。

未修改 `queue.py` 文件头、构造、入队、派发、payload、数据库模型或清理逻辑，未触碰 P2-7 范围。

## 测量方法

测量脚本通过 `git archive` 导出指定完整 SHA 的 `backend/`，因此基线和候选均从干净源码运行。每个数据库、每条 GET 路径使用独立完成的 managed recognition，开启真实 AES-GCM，Worker 使用项目现有 `FakeProvider`。

每条路径记录 1 次冷 GET 加 30 次热 GET，逐次保存：HTTP 状态、响应 SHA-256、目标 `:result` 解密次数、SQLAlchemy 游标调用数/参数组数/SQL 模板以及 `perf_counter_ns` 墙钟耗时。所有响应逐次相等。SQL 数包含现有 HTTP 会话认证查询；request-ID 每次 2 条，operation-ID 每次 3 条。

PostgreSQL 为临时独立 16.2 集群，仅使用 Unix socket；SQLite 为真实临时文件数据库。环境为 macOS 27.2.1 arm64、Python 3.12.14，锁定依赖详见各 `environment.txt`。

## 缓存前独立基线

首次成功基线测量时间为 `2026-12-01T20:23:06+08:00`，早于候选代码提交。原始数据位于 `results/baseline-preimplementation/`。

| 数据库 | GET 路径 | 31 次 GET 解密数 | 总 SQL 数 | 冷 GET ms | 热 GET 平均 ms |
|---|---|---:|---:|---:|---:|
| SQLite | request ID | 31 | 62 | 5.205 | 2.697 |
| SQLite | operation ID | 31 | 93 | 3.605 | 3.221 |
| PostgreSQL | request ID | 31 | 62 | 7.099 | 2.262 |
| PostgreSQL | operation ID | 31 | 93 | 3.164 | 2.069 |

## 固定 SHA 前后对照

对照运行时间为 `2026-12-01T20:28:49+08:00`，原始逐次样本位于 `results/comparison-e195ad733e35c5/`。下表中的计数均为 31 次 GET 合计；耗时为单次毫秒，格式为“基线 → 候选”。

| 数据库 | GET 路径 | 解密数 基线 → 候选 | SQL 基线 → 候选 | 冷 GET ms | 热平均 ms | 热中位 ms |
|---|---|---:|---:|---:|---:|---:|
| SQLite | request ID | 31 → 1 | 62 → 62 | 3.968 → 4.664 | 3.624 → 3.108 | 3.445 → 2.994 |
| SQLite | operation ID | 31 → 1 | 93 → 93 | 24.353 → 4.508 | 10.803 → 5.942 | 6.178 → 4.909 |
| PostgreSQL | request ID | 31 → 1 | 62 → 62 | 6.756 → 5.245 | 4.138 → 3.615 | 3.732 → 3.553 |
| PostgreSQL | operation ID | 31 → 1 | 93 → 93 | 4.645 → 4.802 | 4.350 → 3.867 | 3.968 → 3.793 |

确定的收益是 TTL 内 30 次热 GET 的结果解密数由 30 降为 0，SQL 数没有减少。耗时仅来自上述单次运行；SQLite operation-ID 基线存在明显离群值，不能把表中的均值差异当作稳定延迟承诺。冷 GET 仍需解密，耗时可升可降。

## 实跑命令

以下命令均实际成功执行；路径按本次机器原样记录。

### 缓存前基线

工作目录：`/private/tmp/qingshi-terminal-result-cache`

```bash
BASE=39eff7d5c8fab92c186e4884a10d2662f82d7058 \
PYTHON=/private/tmp/qingshi-terminal-result-cache-venv/bin/python \
PGBIN=/Users/initial512/.cache/uv/archive-v0/ixG0FFlKh9XGtmNs/pgserver/pginstall/bin \
REPEATS=30 \
bash /private/tmp/qingshi-terminal-result-cache/docs/performance/evidence-terminal-result-cache/run.sh \
  /private/tmp/qingshi-terminal-result-cache/docs/performance/evidence-terminal-result-cache/results/baseline-preimplementation
```

### 固定 SHA 前后对照

工作目录：`/private/tmp/qingshi-terminal-result-cache`

```bash
BASE=39eff7d5c8fab92c186e4884a10d2662f82d7058 \
CAND=e195ad733e35c519ef40437ea7e92d3089d25235 \
PYTHON=/private/tmp/qingshi-terminal-result-cache-venv/bin/python \
PGBIN=/Users/initial512/.cache/uv/archive-v0/ixG0FFlKh9XGtmNs/pgserver/pginstall/bin \
REPEATS=30 \
bash /private/tmp/qingshi-terminal-result-cache/docs/performance/evidence-terminal-result-cache/run.sh \
  /private/tmp/qingshi-terminal-result-cache/docs/performance/evidence-terminal-result-cache/results/comparison-e195ad733e35c5
```

### 全量 SQLite 回归

工作目录：`/private/tmp/qingshi-terminal-result-cache/backend`

```bash
PYTHON=/private/tmp/qingshi-terminal-result-cache-venv/bin/python \
PGBIN=/Users/initial512/.cache/uv/archive-v0/ixG0FFlKh9XGtmNs/pgserver/pginstall/bin \
bash /private/tmp/qingshi-terminal-result-cache/docs/performance/evidence-p2-5-batch-cancel/run.sh \
  sqlite \
  /private/tmp/qingshi-terminal-result-cache/docs/performance/evidence-terminal-result-cache/verification/sqlite \
  tests
```

### 全量隔离 PostgreSQL 回归

工作目录：`/private/tmp/qingshi-terminal-result-cache/backend`

```bash
PYTHON=/private/tmp/qingshi-terminal-result-cache-venv/bin/python \
PGBIN=/Users/initial512/.cache/uv/archive-v0/ixG0FFlKh9XGtmNs/pgserver/pginstall/bin \
bash /private/tmp/qingshi-terminal-result-cache/docs/performance/evidence-p2-5-batch-cancel/run.sh \
  postgresql \
  /private/tmp/qingshi-terminal-result-cache/docs/performance/evidence-terminal-result-cache/verification/postgresql \
  tests
```

### 静态检查

工作目录：`/private/tmp/qingshi-terminal-result-cache/backend`

```bash
/private/tmp/qingshi-terminal-result-cache-venv/bin/ruff check \
  tests/test_terminal_result_cache.py app/terminal_result_cache.py app/queue.py
```

## 回归结果

| 验证 | 结果 |
|---|---|
| 独立缓存专项，真实 SQLite | 10 passed |
| 独立缓存专项，隔离 PostgreSQL | 10 passed |
| legacy_mock、ACK、清理、密钥相关既有定向回归 | 58 passed |
| 全量真实 SQLite | 590 passed，49 skipped（均为既有 PostgreSQL 专用用例），7 warnings |
| 全量隔离 PostgreSQL | 639 passed，7 warnings |
| ruff | All checks passed |

专项覆盖两条 GET、SQL 保持、跨账号 401/404、queued/dispatching 实时读取、TTL、LRU 容量、结果清理、请求过期、账号删除、密文合法变化与篡改、错误/缺失密钥、ACK、取消、幂等重放、legacy/plaintext、并发容量及返回值对象隔离。完整输出和 JUnit 位于 `verification/`。

## 剩余限制

- 缓存按进程隔离，多进程不共享；128 是条目上限而非字节上限。并发 miss 允许多余解密，未引入 single-flight。
- TTL/LRU 回收不等于安全擦除；清理或账号删除后，旧明文可能仍等待内存回收，但当前数据库读取使其不能再次从 GET 返回。
- 现有 `ContentVault` 不支持磁盘密钥文件热加载。密钥失效通过替换当前 vault 和无密钥 vault 验证；仅改写磁盘文件不属于新增可感知能力。
- 缓存不减少 SQL。小结果下规范序列化、指纹和深拷贝有成本，延迟收益需以生产代表性结果大小和多样本压测复验。
- 一致性边界是每次 GET 的当前数据库读取；与基线相同，读取后的并发清理不能撤回已经开始返回的响应。
- Provider 使用离线 `FakeProvider`，未访问外部 AI 服务；真实覆盖的是 HTTP、会话、数据库、Worker 终态和 AES-GCM 路径。

## 后续复核证据

- TTL 锁内判断、闲置回收与首次停库失败：`review-fixes-2228a53e8cad/`。
- Timer 启动失败降级与二次停库失败现场保留：`review-fixes-p2-5-second-round/`。
- Python 优化模式下的显式退出检查、二次停库返回 42 和恢复 `pg_ctl` 启动 OSError：`review-fixes-p2-5-explicit-checks/`。该轮基线为 `f6429461ff82d79b9eec441d99593dcb3ec59aaf`，验证器修复提交为 `e8184325681755ac839365301d7595b640be396e`。

## Timer 故障回归跨提交复跑

旧提交 `db64c23c1acfa9bf049959218100ffc6c3f35544` 不包含新增 Timer 测试，必须先导出该提交，再只叠加修复提交 `44b9c8a27a5000f4e5a6801533ccc6796a234a62` 中的测试文件。这样实现仍来自旧提交，可复现两条 GET 抛出 `RuntimeError` 和弱引用回归失败，预期为退出 1、`3 failed, 12 deselected`。

以下 worktree 和输出路径都必须不存在。第一步创建旧实现 worktree，并仅覆盖测试文件：

```bash
git -C /private/tmp/qingshi-terminal-result-cache worktree add --detach \
  /private/tmp/qingshi-terminal-result-cache-timer-db64c23c \
  db64c23c1acfa9bf049959218100ffc6c3f35544

git -C /private/tmp/qingshi-terminal-result-cache show \
  44b9c8a27a5000f4e5a6801533ccc6796a234a62:backend/tests/test_terminal_result_cache.py \
  > /private/tmp/qingshi-terminal-result-cache-timer-db64c23c/backend/tests/test_terminal_result_cache.py
```

工作目录切换为 `/private/tmp/qingshi-terminal-result-cache-timer-db64c23c/backend`，运行：

```bash
PYTHON=/private/tmp/qingshi-terminal-result-cache-venv/bin/python \
PGBIN=/Users/initial512/.cache/uv/archive-v0/ixG0FFlKh9XGtmNs/pgserver/pginstall/bin \
bash ../docs/performance/evidence-p2-5-batch-cancel/run.sh \
  sqlite \
  /private/tmp/qingshi-terminal-result-cache-timer-db64c23c-results \
  tests/test_terminal_result_cache.py -k timer_start_failure
```

修复提交对照使用完整 `44b9c8a27a5000f4e5a6801533ccc6796a234a62`，不覆盖任何文件：

```bash
git -C /private/tmp/qingshi-terminal-result-cache worktree add --detach \
  /private/tmp/qingshi-terminal-result-cache-timer-44b9c8a \
  44b9c8a27a5000f4e5a6801533ccc6796a234a62
```

工作目录切换为 `/private/tmp/qingshi-terminal-result-cache-timer-44b9c8a/backend`，使用另一个全新输出目录运行：

```bash
PYTHON=/private/tmp/qingshi-terminal-result-cache-venv/bin/python \
PGBIN=/Users/initial512/.cache/uv/archive-v0/ixG0FFlKh9XGtmNs/pgserver/pginstall/bin \
bash ../docs/performance/evidence-p2-5-batch-cancel/run.sh \
  sqlite \
  /private/tmp/qingshi-terminal-result-cache-timer-44b9c8a-results \
  tests/test_terminal_result_cache.py -k timer_start_failure
```

修复对照预期退出 0、`3 passed, 12 deselected`。既有实跑输出分别保存在 `review-fixes-p2-5-second-round/prefix-timer/` 和 `review-fixes-p2-5-second-round/timer/`；上述命令用于在独立 worktree 重新生成对照，不会改写既有证据。
