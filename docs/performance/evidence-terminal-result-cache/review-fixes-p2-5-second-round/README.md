# P2-5 第二轮复核问题修复证据

## 身份与范围

- 工作树：`/private/tmp/qingshi-terminal-result-cache`
- 分支：`codex/terminal-result-cache`
- 本轮基线：`db64c23c1acfa9bf049959218100ffc6c3f35544`
- 被测修复提交：`44b9c8a27a5000f4e5a6801533ccc6796a234a62`
- 本目录为独立新增证据；原始 `results/` 和上一轮证据目录未改写。
- 未合入 master，未推送，未部署。

## 修复与回归

### Timer.start 失败降级

`TerminalResultCache.open` 保留原有锁内过期判断、覆盖取消、闲置到期回调和 LRU 容量处理。只有当前条目仍位于缓存中时启动定时器；`timer.start()` 抛出 `RuntimeError` 时删除当前条目并取消定时器，已成功解密的明文仍按原路径返回。

新增三项回归：

- request-ID GET：注入后连续两次响应均为 200 且等于正常结果，每次缓存长度均为 0，`:result` 解密两次。
- operation-ID GET：同上，证明下一次请求没有命中失败写入的缓存并重新解密。
- 弱引用回归：首次 `open` 返回原始解密对象，缓存持有的深拷贝在失败返回后可回收，缓存长度为 0；再次 `open` 会重新调用 vault。

修复前 `prefix-timer/pytest.log` 为 `3 failed, 12 deselected`，两条 HTTP 路径均抛出注入的 `RuntimeError`。修复后 `timer/pytest.log` 为 `3 passed, 12 deselected`。完整专项同时通过原有 TTL、锁内过期、闲置回收和 LRU 测试。

### 二次停库失败保留现场

`verify_run_cleanup.py` 新增 `INJECT_RECOVERY_STOP_FAILURE=1` 故障注入：run.sh 首次停库失败后，验证器的恢复停库也返回 42。恢复流程扫描本次所有临时实验实例；任一恢复停库失败时保留临时根目录，向 stderr 打印数据目录与恢复日志路径，随后因恢复返回码非零而以状态 1 退出。只有全部需要的恢复停库成功后才执行 `shutil.rmtree(root)`。

正常/单次失败回归 `cleanup/summary.json`：正常 run.sh 返回 0 且临时目录删除；单次停止失败返回 1、测量成功、数据和日志保留至外部恢复，恢复返回码为 0。

双重失败回归 `cleanup-double.verify.log` 和 `cleanup-double/preserved-after-exit.json`：验证器返回 1；首次 run.sh 停止失败返回 1，恢复停止注入返回 42；验证器退出后数据目录和 `postmaster.pid` 仍存在，首次停止日志、服务日志、恢复日志均存在，数据目录与恢复日志两个路径均已打印。完成断言后使用真实 `pg_ctl` 外部恢复，返回 0 且日志显示 `server stopped`，随后才删除临时根目录。

## 实跑结果

| 验证 | 退出码 | 结果 |
|---|---:|---|
| 修复前 Timer 故障回归 | 1 | 3 failed，复现两条 GET 异常及明文释放回归失败 |
| 修复后 Timer 故障回归 | 0 | 3 passed，12 deselected |
| 真实 SQLite 完整缓存专项 | 0 | 15 passed，3 warnings |
| 隔离 PostgreSQL 完整缓存专项 | 0 | 15 passed，3 warnings |
| 正常清理与单次停止失败恢复 | 0 | 正常目录删除；单次失败现场保留后恢复成功 |
| 首次和二次停止均失败 | 1（预期） | 数据目录和日志保留，两个路径均打印，恢复码 `[42]` |
| 双重失败现场断言 | 0 | 所有存在性和路径打印断言通过 |
| 双重失败后的真实外部恢复 | 0 | `server stopped`，确认停库后才清理现场 |
| 原始测量 SHA-256 | 0 | `original_result_files=18 mismatches=[]` |
| 根 SHA256SUMS | 0 | 28 项全部 OK |
| ruff | 0 | All checks passed |

环境为 macOS arm64、Python 3.12.14、PostgreSQL 16.2。PostgreSQL 专项使用独立临时集群和 Unix socket；未访问外部 AI 服务。

## 关键实跑命令

以下相对路径命令的工作目录均为 `/private/tmp/qingshi-terminal-result-cache/backend`，SQLite/PostgreSQL 专项与 Timer 回归使用同一形式。

### 修复前 Timer 故障回归（退出 1）

```bash
PYTHON=/private/tmp/qingshi-terminal-result-cache-venv/bin/python \
PGBIN=/Users/initial512/.cache/uv/archive-v0/ixG0FFlKh9XGtmNs/pgserver/pginstall/bin \
bash ../docs/performance/evidence-p2-5-batch-cancel/run.sh \
  sqlite \
  ../docs/performance/evidence-terminal-result-cache/review-fixes-p2-5-second-round/prefix-timer \
  tests/test_terminal_result_cache.py -k timer_start_failure
```

### 修复后 Timer 故障回归（退出 0）

```bash
PYTHON=/private/tmp/qingshi-terminal-result-cache-venv/bin/python \
PGBIN=/Users/initial512/.cache/uv/archive-v0/ixG0FFlKh9XGtmNs/pgserver/pginstall/bin \
bash ../docs/performance/evidence-p2-5-batch-cancel/run.sh \
  sqlite \
  ../docs/performance/evidence-terminal-result-cache/review-fixes-p2-5-second-round/timer \
  tests/test_terminal_result_cache.py -k timer_start_failure
```

### 真实 SQLite 完整缓存专项（退出 0）

```bash
PYTHON=/private/tmp/qingshi-terminal-result-cache-venv/bin/python \
PGBIN=/Users/initial512/.cache/uv/archive-v0/ixG0FFlKh9XGtmNs/pgserver/pginstall/bin \
bash ../docs/performance/evidence-p2-5-batch-cancel/run.sh \
  sqlite \
  ../docs/performance/evidence-terminal-result-cache/review-fixes-p2-5-second-round/sqlite \
  tests/test_terminal_result_cache.py
```

### 隔离 PostgreSQL 完整缓存专项（退出 0）

```bash
PYTHON=/private/tmp/qingshi-terminal-result-cache-venv/bin/python \
PGBIN=/Users/initial512/.cache/uv/archive-v0/ixG0FFlKh9XGtmNs/pgserver/pginstall/bin \
bash ../docs/performance/evidence-p2-5-batch-cancel/run.sh \
  postgresql \
  ../docs/performance/evidence-terminal-result-cache/review-fixes-p2-5-second-round/postgresql \
  tests/test_terminal_result_cache.py
```

### 正常清理与单次停止失败恢复（退出 0）

工作目录：`/private/tmp/qingshi-terminal-result-cache`。

```bash
BASE=db64c23c1acfa9bf049959218100ffc6c3f35544 \
PYTHON=/private/tmp/qingshi-terminal-result-cache-venv/bin/python \
PGBIN=/Users/initial512/.cache/uv/archive-v0/ixG0FFlKh9XGtmNs/pgserver/pginstall/bin \
/private/tmp/qingshi-terminal-result-cache-venv/bin/python \
  docs/performance/evidence-terminal-result-cache/verify_run_cleanup.py \
  docs/performance/evidence-terminal-result-cache/review-fixes-p2-5-second-round/cleanup \
  > docs/performance/evidence-terminal-result-cache/review-fixes-p2-5-second-round/cleanup.verify.log 2>&1
```

### 首次和二次停止均失败（预期退出 1）

```bash
BASE=db64c23c1acfa9bf049959218100ffc6c3f35544 \
INJECT_RECOVERY_STOP_FAILURE=1 \
PYTHON=/private/tmp/qingshi-terminal-result-cache-venv/bin/python \
PGBIN=/Users/initial512/.cache/uv/archive-v0/ixG0FFlKh9XGtmNs/pgserver/pginstall/bin \
/private/tmp/qingshi-terminal-result-cache-venv/bin/python \
  docs/performance/evidence-terminal-result-cache/verify_run_cleanup.py \
  docs/performance/evidence-terminal-result-cache/review-fixes-p2-5-second-round/cleanup-double \
  > docs/performance/evidence-terminal-result-cache/review-fixes-p2-5-second-round/cleanup-double.verify.log 2>&1
```

双重失败现场由 Python 断言读取 `failure-preserved.json` 并检查退出后的目录、PID、日志及路径打印，结果写入 `preserved-after-exit.json`，断言命令退出 0。随后实际执行以下外部恢复；只有第一条命令成功才执行第二条清理命令，组合命令退出 0。

```bash
/Users/initial512/.cache/uv/archive-v0/ixG0FFlKh9XGtmNs/pgserver/pginstall/bin/pg_ctl \
  -D /tmp/terminal-result-cleanup-5cxjzmpp/failure-labs/terminal-result-cache.CFYgaB/data \
  -m fast -w stop \
  > /private/tmp/qingshi-terminal-result-cache/docs/performance/evidence-terminal-result-cache/review-fixes-p2-5-second-round/cleanup-double/external-recovery-stop.log 2>&1 \
  && /private/tmp/qingshi-terminal-result-cache-venv/bin/python \
    -c 'import shutil; shutil.rmtree("/tmp/terminal-result-cleanup-5cxjzmpp")'
```

### 静态检查（退出 0）

工作目录：`/private/tmp/qingshi-terminal-result-cache/backend`。

```bash
/private/tmp/qingshi-terminal-result-cache-venv/bin/ruff check \
  app/terminal_result_cache.py \
  tests/test_terminal_result_cache.py \
  ../docs/performance/evidence-terminal-result-cache/verify_run_cleanup.py \
  > ../docs/performance/evidence-terminal-result-cache/review-fixes-p2-5-second-round/ruff.log 2>&1
```

### SHA-256（退出 0）

从 `docs/performance/evidence-terminal-result-cache/SHA256SUMS` 筛选全部 `results/` 条目，使用 Python `hashlib.sha256` 对 18 份原始文件逐文件计算并比较，断言数量为 18 且差异列表为空；结果保存于 `original-sha256.log`。

根清单同时实际执行以下命令，输出保存于 `root-sha256sums-verify.log`。根清单仅更新本轮修改的 `verify_run_cleanup.py` 哈希；本目录文件由独立的 `SHA256SUMS` 校验。

```bash
shasum -a 256 -c SHA256SUMS \
  > review-fixes-p2-5-second-round/root-sha256sums-verify.log
```
