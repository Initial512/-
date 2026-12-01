# P2-5 优化模式清理验证修复证据

## 身份与范围

- 工作树：`/private/tmp/qingshi-terminal-result-cache`
- 分支：`codex/terminal-result-cache`
- 本轮基线：`f6429461ff82d79b9eec441d99593dcb3ec59aaf`
- 被测验证器修复提交：`e8184325681755ac839365301d7595b640be396e`
- 本目录为全新独立输出目录；历史 `results/` 和此前复核证据目录未改写。
- 未合入 master，未推送，未部署。

## 修复前复现

### 优化模式删除恢复结果 assert

使用 `python -O` 和 `INJECT_RECOVERY_STOP_FAILURE=1`，首次停库失败后恢复停库返回 42。旧验证器仍以状态 0 退出，并生成 `prefix-optimized-stop42/summary.json`，其中包含 `external_recovery_returncodes: [42]`。这证明决定退出码的 `assert recovery_returncodes == [0]` 被优化模式移除。

### 恢复 pg_ctl 启动 OSError

使用 `python -O` 和 `INJECT_RECOVERY_STOP_OSERROR=1`，恢复用 `pg_ctl` 指向不存在的可执行文件，`subprocess.run` 抛出 `FileNotFoundError`。旧路径虽然退出 1 且未生成成功摘要，但 `prefix-optimized-oserror.verify.log` 只有 traceback，没有打印临时数据目录和恢复日志路径。

两个修复前现场均在断言后由真实 `pg_ctl` 成功停库，确认停止后才删除临时根目录。

## 修复内容

`verify_run_cleanup.py` 中 7 处决定验证成败的 `assert` 全部改为 `require(condition, detail)`；条件不满足时显式 `raise SystemExit(...)`，不再受 `python -O` 或 `PYTHONOPTIMIZE` 影响。脚本中已无 `assert`。

恢复 `pg_ctl` 时捕获 `OSError`，将启动错误写入恢复日志和 stderr。启动失败与进程返回非零统一执行以下处理：

- 标记恢复失败并保留临时根目录；
- 在 stderr 打印数据目录和恢复日志路径；
- 在生成成功摘要前显式非零退出。

正常停库和首次失败后恢复成功的行为不变：恢复返回 `[0]`、日志确认 `server stopped`，然后才执行 `shutil.rmtree(root)` 并生成 `summary.json`。

## 最终实跑结果

所有最终场景均使用 `python -O`、隔离 PostgreSQL 16.2 和独立 Unix socket。

| 验证 | 退出码 | 结果 |
|---|---:|---|
| 修复前优化模式返回 42 | 0（缺陷复现） | 错误生成含 `[42]` 的成功摘要 |
| 修复前优化模式 OSError | 1（缺陷复现） | 仅 traceback，未打印两个现场路径 |
| 优化模式二次停库返回 42 | 1（预期） | 报告 `[42]`，数据与日志保留，路径完整，无成功摘要 |
| 优化模式恢复 pg_ctl 启动 OSError | 1（预期） | 报告 `Errno 2`，数据与日志保留，路径完整，无成功摘要 |
| 返回 42 现场断言 | 0 | `preserved-after-exit.json` 全部断言通过 |
| OSError 现场断言 | 0 | `preserved-after-exit.json` 全部断言通过 |
| 优化模式正常停库和首次失败恢复 | 0 | 正常目录删除，恢复 `[0]`，成功摘要存在 |
| 正常恢复后目录检查 | 0 | `server stopped`，临时根目录已删除 |
| 两个最终故障现场的外部恢复 | 0／0 | 均 `server stopped`，随后才删除现场 |
| ruff | 0 | All checks passed |
| AST 显式检查 | 0 | `assert_nodes=[]` |
| 原始测量 SHA-256 | 0 | `original_result_files=18 mismatches=[]` |
| 根 SHA256SUMS | 0 | 28 项全部 OK |

`optimized-stop42/failure-recovery-stop.log` 记录注入的返回 42；`optimized-oserror/failure-recovery-stop.log` 记录启动 `pg_ctl` 的 `Errno 2`。两个 `optimized-*.verify.log` 均包含数据目录、恢复日志路径和显式失败退出信息，两个输出目录均不存在 `summary.json`。

## 可重复执行的三场景命令

以下命令从任意干净检出的仓库根目录逐条执行。`BASE` 固定用于 run.sh 的测量源码，被测验证器来自当前检出。三个场景分别用 `mktemp -d` 新建独立 `RUN_DIR`，验证输出统一写入本轮 `$RUN_DIR/results`，顶层 stdout/stderr 统一重定向到本轮 `$RUN_DIR/verify.log`，不会写入仓库证据归档。

先设置本次干净检出和工具路径：

```bash
REPO=$(git rev-parse --show-toplevel)
PYTHON=/private/tmp/qingshi-terminal-result-cache-venv/bin/python
PGBIN=/Users/initial512/.cache/uv/archive-v0/ixG0FFlKh9XGtmNs/pgserver/pginstall/bin
BASE=f6429461ff82d79b9eec441d99593dcb3ec59aaf
```

以下三个辅助函数只读取当前场景变量。现场检查从本次 `$OUT/failure-preserved.json` 获取实际数据目录；恢复命令从该 JSON 动态取得 `data_directory`，再推导本次 `lab_root`，不使用历史随机路径。

```bash
inspect_normal() {
  "$PYTHON" - "$OUT" <<'PY'
import json
from pathlib import Path
import sys

out = Path(sys.argv[1])
preserved = json.loads((out / "failure-preserved.json").read_text())
summary = json.loads((out / "summary.json").read_text())
lab_root = Path(preserved["data_directory"]).parents[2]
checks = {
    "normal_returncode_0": summary["normal"]["returncode"] == 0,
    "normal_lab_removed": summary["normal"]["lab_removed"] is True,
    "first_stop_returncode_1": summary["stop_failure"]["returncode"] == 1,
    "recovery_returncode_0": summary["stop_failure"]["external_recovery_returncodes"] == [0],
    "normal_server_stopped": "server stopped" in (out / "normal-results/postgresql-stop.log").read_text(),
    "recovery_server_stopped": "server stopped" in (out / "failure-recovery-stop.log").read_text(),
    "lab_root_removed_after_stop": not lab_root.exists(),
}
result = {"lab_root": str(lab_root), "checks": checks}
(out / "cleanup-after-recovery.json").write_text(json.dumps(result, indent=2) + "\n")
print(json.dumps(result, indent=2))
if not all(checks.values()):
    raise SystemExit(1)
PY
}

inspect_failure() {
  local mode=$1
  "$PYTHON" - "$OUT" "$RUN_DIR/verify.log" "$mode" <<'PY'
import json
from pathlib import Path
import sys

out = Path(sys.argv[1])
verify_log = Path(sys.argv[2]).read_text()
mode = sys.argv[3]
preserved = json.loads((out / "failure-preserved.json").read_text())
data = Path(preserved["data_directory"])
recovery_log = out / "failure-recovery-stop.log"
checks = {
    "data_directory_exists": data.is_dir(),
    "postmaster_pid_exists": (data / "postmaster.pid").is_file(),
    "first_stop_log_exists": Path(preserved["stop_log"]).is_file(),
    "server_log_exists": (out / "failure-results/postgresql-server.log").is_file(),
    "recovery_log_exists": recovery_log.is_file(),
    "both_paths_printed": str(data) in verify_log and str(recovery_log) in verify_log,
    "success_summary_absent": not (out / "summary.json").exists(),
}
if mode == "stop42":
    checks["returncode_42_reported"] = "PostgreSQL recovery failed: [42]" in verify_log
elif mode == "oserror":
    checks["oserror_reported"] = (
        "could not start" in verify_log and "Errno 2" in verify_log
    )
    checks["oserror_logged"] = (
        "could not start" in recovery_log.read_text()
        and "Errno 2" in recovery_log.read_text()
    )
else:
    raise SystemExit(f"unknown mode: {mode}")
result = {
    "data_directory": str(data),
    "recovery_log": str(recovery_log),
    "checks": checks,
}
(out / "preserved-after-exit.json").write_text(json.dumps(result, indent=2) + "\n")
print(json.dumps(result, indent=2))
if not all(checks.values()):
    raise SystemExit(1)
PY
}

recover_failure() {
  local data_directory lab_root
  data_directory=$("$PYTHON" -c \
    'import json,sys; print(json.loads(open(sys.argv[1]).read())["data_directory"])' \
    "$OUT/failure-preserved.json")
  lab_root=$("$PYTHON" -c \
    'from pathlib import Path; import sys; print(Path(sys.argv[1]).parents[2])' \
    "$data_directory")
  printf 'data directory: %s\nlab root: %s\n' "$data_directory" "$lab_root"
  "$PGBIN/pg_ctl" -D "$data_directory" -m fast -w stop \
    >"$OUT/external-recovery-stop.log" 2>&1 \
    && "$PYTHON" -c 'import shutil,sys; shutil.rmtree(sys.argv[1])' "$lab_root"
  [[ ! -d $lab_root ]]
}
```

### 正常停库与首次失败后恢复成功（预期退出 0）

```bash
RUN_DIR=$(mktemp -d "${TMPDIR:-/tmp}/qingshi-cleanup-normal.XXXXXX")
OUT="$RUN_DIR/results"
printf 'run directory: %s\n' "$RUN_DIR"
BASE="$BASE" PYTHON="$PYTHON" PGBIN="$PGBIN" \
  "$PYTHON" -O "$REPO/docs/performance/evidence-terminal-result-cache/verify_run_cleanup.py" \
  "$OUT" >"$RUN_DIR/verify.log" 2>&1
status=$?
printf 'verify exit=%s\n' "$status"
[[ $status -eq 0 ]]
inspect_normal
```

`$OUT/cleanup-after-recovery.json` 记录本次正常返回 0、首次失败返回 1、恢复 `[0]`、两份停止日志均为 `server stopped`，以及确认停止后实验根目录已删除。

### 二次停库返回 42（预期退出 1）

```bash
RUN_DIR=$(mktemp -d "${TMPDIR:-/tmp}/qingshi-cleanup-stop42.XXXXXX")
OUT="$RUN_DIR/results"
printf 'run directory: %s\n' "$RUN_DIR"
BASE="$BASE" INJECT_RECOVERY_STOP_FAILURE=1 PYTHON="$PYTHON" PGBIN="$PGBIN" \
  "$PYTHON" -O "$REPO/docs/performance/evidence-terminal-result-cache/verify_run_cleanup.py" \
  "$OUT" >"$RUN_DIR/verify.log" 2>&1
status=$?
printf 'verify exit=%s\n' "$status"
[[ $status -eq 1 ]]
inspect_failure stop42
recover_failure
```

`inspect_failure` 将本次检查结果写入 `$OUT/preserved-after-exit.json`。`recover_failure` 把真实停止日志写入 `$OUT/external-recovery-stop.log`，只有实际 `pg_ctl` 返回 0 后才删除本次 `lab_root`。

### 恢复 pg_ctl 启动抛 OSError（预期退出 1）

```bash
RUN_DIR=$(mktemp -d "${TMPDIR:-/tmp}/qingshi-cleanup-oserror.XXXXXX")
OUT="$RUN_DIR/results"
printf 'run directory: %s\n' "$RUN_DIR"
BASE="$BASE" INJECT_RECOVERY_STOP_OSERROR=1 PYTHON="$PYTHON" PGBIN="$PGBIN" \
  "$PYTHON" -O "$REPO/docs/performance/evidence-terminal-result-cache/verify_run_cleanup.py" \
  "$OUT" >"$RUN_DIR/verify.log" 2>&1
status=$?
printf 'verify exit=%s\n' "$status"
[[ $status -eq 1 ]]
inspect_failure oserror
recover_failure
```

本场景的检查与恢复同样只使用本次 `$RUN_DIR`、`$OUT` 和 JSON 中的实际路径。上文 `optimized-*` 路径仅指向此前归档的历史结果，不再作为复跑输出位置。

## Timer 故障回归跨提交复跑

根目录 `../README.md` 的“Timer 故障回归跨提交复跑”章节给出完整命令：

- 旧提交 `db64c23c1acfa9bf049959218100ffc6c3f35544` 使用独立 worktree，只叠加 `44b9c8a27a5000f4e5a6801533ccc6796a234a62` 的 `test_terminal_result_cache.py`，保持旧实现，预期退出 1、`3 failed, 12 deselected`。
- 修复提交 `44b9c8a27a5000f4e5a6801533ccc6796a234a62` 使用另一个完整 worktree 和全新输出目录，不覆盖文件，预期退出 0、`3 passed, 12 deselected`。

既有实跑对照保留在 `../review-fixes-p2-5-second-round/prefix-timer/` 和 `../review-fixes-p2-5-second-round/timer/`。

## 静态检查与证据完整性

工作目录：`/private/tmp/qingshi-terminal-result-cache`。

```bash
/private/tmp/qingshi-terminal-result-cache-venv/bin/ruff check \
  docs/performance/evidence-terminal-result-cache/verify_run_cleanup.py \
  > docs/performance/evidence-terminal-result-cache/review-fixes-p2-5-explicit-checks/ruff.log 2>&1
```

从根 `SHA256SUMS` 筛选 `results/` 条目，以 `hashlib.sha256` 对原始 18 份测量文件逐文件比对，结果保存于 `original-sha256.log`。根清单只更新本轮修改的根 README 和 `verify_run_cleanup.py` 哈希；本轮新增文件由本目录独立 `SHA256SUMS` 校验。
