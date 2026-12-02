# C 组输出目录防覆盖修复与回归核验

基于 `codex/acceptance-photo-container-capacity` 的 `bbcfc168ad743508657ea388e3acec0716ed06ae` 修复输出目录覆盖问题并执行两条隔离容器回归：

1. **省略 `--out-dir`**：`scripts/run_acceptance.py` 按本次执行的 `invocation_id` 原子创建独立输出目录 `<workdir>/out/<run_id>-<invocation_id[:12]>/`，与清理目录 `<workdir>/runs/<run_id>-<invocation_id[:12]>/` 分离，确保同 `run_id`、同 `workdir` 的多次执行各自保留原始采样、`verdict.json` 和 `cleanup.json`，且清理后仍可读取。
2. **显式指定 `--out-dir`**：在写入任何文件、创建运行目录或创建 Docker 资源前，通过原子 `os.mkdir(out_dir)` 创建目标目录；若路径已存在（含并发竞态），立即打印 `REFUSED: output directory already exists: ...` 到 `stderr` 并以退出码 `2` 退出。

原有 `raw/` 全部 12 个文件未作任何改动，SHA-256 与基线提交 `80f9e8b305d97c2e56dc868333e405b656862728` 逐字节一致（见 [raw-sha256-verify.log](raw-sha256-verify.log)）。

---

## 1. 回归一：同 `run_id`、同 `workdir` 且省略 `--out-dir`

共享 `--run-id outdir-dup-01`、`--workdir /tmp/qingshi-photo-cap-outdir-20261202`，两轮均省略 `--out-dir`：

| 轮次 | 实际输出路径 | 期望 / 实测退出码 | 结果与清理 | 证据 |
| --- | --- | --- | --- | --- |
| 第一轮 (`run1`) | `/tmp/qingshi-photo-cap-outdir-20261202/out/outdir-dup-01-b3931a481eef` | `0` / **`0`** | `verdict.passed=true`、`cleanup.ok=true`，清理后输出目录仍完整可读 | [verdict.json](results/reg1-omitted-outdir/run1/verdict.json) · [cleanup.json](results/reg1-omitted-outdir/run1/cleanup.json) · [cli.log](results/reg1-omitted-outdir/run1/cli.log) |
| 第二轮 (`run2`) | `/tmp/qingshi-photo-cap-outdir-20261202/out/outdir-dup-01-955239750af4` | `1` / **`1`** | 网络 `qingshi-photo-cap-outdir-dup-01-net` 重名启动失败；失败判定与清理记录写入自身独立目录（`verdict.passed=false`、`cleanup.ok=true`，回收自身 PG 卷 `qingshi-photo-cap-outdir-dup-01-95523975-pgdata`），清理后目录仍可读 | [verdict.json](results/reg1-omitted-outdir/run2/verdict.json) · [cleanup.json](results/reg1-omitted-outdir/run2/cleanup.json) · [cli.log](results/reg1-omitted-outdir/run2/cli.log) |

**第一轮已有文件 SHA-256（第二轮执行前后 100% 一致）**：

| 第一轮文件 | 第二轮前 SHA-256 | 第二轮后 SHA-256 | 一致 |
| --- | --- | --- | --- |
| `verdict.json` | `669cf79ae390a392adb240cee647330b2dd3f71b860b72a21bf9584f4a98a057` | `669cf79ae390a392adb240cee647330b2dd3f71b860b72a21bf9584f4a98a057` | 是 |
| `cleanup.json` | `97301e413ce901241bdad9a823031f945e8a1be9f1774b2cdd84d56f84255be3` | `97301e413ce901241bdad9a823031f945e8a1be9f1774b2cdd84d56f84255be3` | 是 |
| `single-common-c1.json` | `6aba898dd1bdba779c2d9c8eec2c12a8bc37d5caf2233ebc8ce8d929c2c7d7a3` | `6aba898dd1bdba779c2d9c8eec2c12a8bc37d5caf2233ebc8ce8d929c2c7d7a3` | 是 |

---

## 2. 回归二：显式传入已有 `--out-dir`

- **已有目录**：`/tmp/qingshi-photo-cap-outdir-20261202/preexisting-outdir`（预置 `keep-me.json`）
- **退出码**：**`2`**（非零）；`stderr`：`REFUSED: output directory already exists: /tmp/qingshi-photo-cap-outdir-20261202/preexisting-outdir`
- **文件校验和**：`keep-me.json` 执行前后 SHA-256 均为 `0e643a21601322eef3babe8050bfc1a8acd773e3b1e33faa60b5dc4f49199b1b`，目录内无新增文件
- **资源核对**：执行前后 Docker 容器、网络、卷快照完全一致（未创建任何 Docker 资源，卷总数保持 `9`），`<workdir>/runs` 无新增运行目录。
- **证据**：[cli.log](results/reg2-existing-outdir/cli.log) · [keep-me.json](results/reg2-existing-outdir/keep-me.json) · [outdir-regressions-summary.json](results/outdir-regressions-summary.json) · [driver.log](results/driver.log)。

---

## 3. 实跑命令

```bash
python3 /tmp/qingshi-photo-cap-outdir-20261202/probe/run_outdir_regressions.py \
  --workdir /tmp/qingshi-photo-cap-outdir-20261202 \
  --script /tmp/qingshi-photo-cap-outdir-20261202/probe/run_acceptance.py \
  --image qingshi-photo-cap-api:36d010245574 \
  --source-sha 36d01024557434654e94f769a81913b6a5a5429c \
  --archive-dir /tmp/qingshi-photo-cap-outdir-20261202/arch
```
