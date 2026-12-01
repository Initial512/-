# P2-5 复核问题修复证据

## 身份与范围

- 基线：`8ff5c727c031c0cdf14f6d535c629cafb5b3a838`
- 被测修复提交：`2228a53e8cadc19d3236aa71a04e341a365d7d3f`
- 分支：`codex/terminal-result-cache`
- 本目录为独立新增证据；未合入 master、未推送、未部署。

## 修复与回归

### TTL 锁内判定

`TerminalResultCache.open` 现在取得缓存锁后才读取时钟并判断过期。`test_lock_wait_expiry_uses_clock_after_lock_acquisition` 使用可控时钟和可观测锁：请求在 4.9 秒开始等锁，时钟推进到 5.1 秒后释放锁；获得锁后重新解密，解密计数由 1 增至 2。

### 闲置到期释放

每个缓存条目拥有到期定时器；定时器回调只携带键和到期时间，不携带明文。命中不延长 TTL；覆盖、过期、LRU 逐出及 `clear` 会取消对应定时器。`test_idle_timer_releases_cached_plaintext_without_another_open` 在首次写入后不再调用 `open`，触发到期回调后以弱引用确认缓存持有的明文副本已释放。

既有 LRU 容量、GET 鉴权与归属、结果清理、密钥校验、ACK、取消、重放及 legacy 行为测试保持不变并全部通过。

### PostgreSQL 清理

`run.sh` 只有 `pg_ctl -w stop` 成功后才删除临时目录。停止失败会保存 `postgresql-stop.log`，打印数据目录和停止日志路径，并以状态 1 退出，即使 SQLite/PostgreSQL 测量均成功。

故障注入结果见 `cleanup/failure-preserved.json`：返回码 1、数据目录和 `postmaster.pid` 保留、两个测量均成功、现场路径已打印。完成断言后，验证驱动使用真实 `pg_ctl` 停止实例并清理测试现场，恢复返回码为 0。正常路径返回 0，`normal-results/postgresql-stop.log` 显示 `server stopped`，临时目录已删除。

## 实跑结果

| 验证 | 结果 |
|---|---|
| 真实 SQLite 缓存专项 | 12 passed |
| 隔离 PostgreSQL 缓存专项 | 12 passed |
| 正常 PostgreSQL 清理 | returncode=0，lab_removed=true |
| 注入 `pg_ctl stop` 失败 | returncode=1，测量成功，数据与日志保留，路径已打印 |
| 故障后的外部恢复 | pg_ctl returncode=0 |
| 原始测量文件 SHA-256 | 18 个 results/ 文件，mismatches=[] |
| ruff | All checks passed |

## 实跑命令

### SQLite 专项

工作目录：`/private/tmp/qingshi-terminal-result-cache/backend`

```bash
PYTHON=/private/tmp/qingshi-terminal-result-cache-venv/bin/python \
PGBIN=/Users/initial512/.cache/uv/archive-v0/ixG0FFlKh9XGtmNs/pgserver/pginstall/bin \
bash ../docs/performance/evidence-p2-5-batch-cancel/run.sh \
  sqlite \
  /private/tmp/qingshi-terminal-result-cache/docs/performance/evidence-terminal-result-cache/review-fixes-2228a53e8cad/sqlite \
  tests/test_terminal_result_cache.py
```

### 隔离 PostgreSQL 专项

工作目录：`/private/tmp/qingshi-terminal-result-cache/backend`

```bash
PYTHON=/private/tmp/qingshi-terminal-result-cache-venv/bin/python \
PGBIN=/Users/initial512/.cache/uv/archive-v0/ixG0FFlKh9XGtmNs/pgserver/pginstall/bin \
bash ../docs/performance/evidence-p2-5-batch-cancel/run.sh \
  postgresql \
  /private/tmp/qingshi-terminal-result-cache/docs/performance/evidence-terminal-result-cache/review-fixes-2228a53e8cad/postgresql \
  tests/test_terminal_result_cache.py
```

### 正常清理与停止失败注入

工作目录：`/private/tmp/qingshi-terminal-result-cache`

```bash
BASE=2228a53e8cadc19d3236aa71a04e341a365d7d3f \
PYTHON=/private/tmp/qingshi-terminal-result-cache-venv/bin/python \
PGBIN=/Users/initial512/.cache/uv/archive-v0/ixG0FFlKh9XGtmNs/pgserver/pginstall/bin \
/private/tmp/qingshi-terminal-result-cache-venv/bin/python \
  docs/performance/evidence-terminal-result-cache/verify_run_cleanup.py \
  /private/tmp/qingshi-terminal-result-cache/docs/performance/evidence-terminal-result-cache/review-fixes-2228a53e8cad/cleanup
```

### 原始测量文件校验

工作目录：`docs/performance/evidence-terminal-result-cache`。按原清单筛选 `results/` 条目，以 SHA-256 逐文件比较；输出保存于 `original-sha256.log`。原始 18 个文件均未修改。

根清单仅更新本次变更的 `run.sh` 并加入新验证工具；新增证据由本目录的 `SHA256SUMS` 单独校验。

### 静态检查

工作目录：`/private/tmp/qingshi-terminal-result-cache/backend`

```bash
/private/tmp/qingshi-terminal-result-cache-venv/bin/ruff check \
  app/terminal_result_cache.py \
  tests/test_terminal_result_cache.py \
  ../docs/performance/evidence-terminal-result-cache/verify_run_cleanup.py
```
