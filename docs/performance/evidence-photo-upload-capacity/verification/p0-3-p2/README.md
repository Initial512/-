# P0-3 的三项 P2 复核

2026-12-01 在 `codex/photo-upload-capacity-evidence` 的 `92ad83a8b1f90924f1a2d7d9c9917e4f45944916` 基线和修复工作树上实跑。被测后端始终由 `git archive` 取 `39eff7d5c8fab92c186e4884a10d2662f82d7058`，使用 PostgreSQL 17.12 的独立 Unix socket 和 Python 3.12.16。故障注入仅作用于临时 `pg_ctl` 包装器、驱动副本及其隔离数据库。两次正常复跑的环境记录包含实跑脚本的 SHA-256。

## 停库失败与清理

| 场景 | 基线退出码 | 候选退出码 | 观察结果 |
| --- | ---: | ---: | --- |
| 注入 `pg_ctl stop` 返回 73 | 0 | 1 | 候选保留数据目录和 `pg_ctl-stop.log`，stderr 打印两条路径。隔离库仍响应 `SELECT 1`，之后用真实 `pg_ctl` 停库。 |
| 正常停库 | — | 0、0 | 两次正常复跑都删除了 `photo-cap.*` 临时目录。 |

基线包装器先调用真实的 `pg_ctl stop`，再返回 73。候选包装器直接返回 73，使隔离库保持运行以验证数据保留。停库步骤和实际路径见 [候选命令日志](candidate.log)、[stderr](candidate-output.txt)、[停库日志](pg_ctl-stop.log)。

## 场景验收与退出码

基线三种故障均退出 0。候选先保存原始 JSON，再以退出码 1 返回。每个注入场景均完成 24/24 张上传。

| 注入 | 退出码 | JSON 中的核验结果 |
| --- | ---: | --- |
| 翻转第一张照片下载首块的一个位 | 1 | SHA-256 匹配 23/24，API 确认 24/24。[原始 JSON](digest/full-multi-common-c1.json) |
| 第一次中断后探测返回旧偏移 0 | 1 | 预期 196608，实际 0，`stop` 类型通过 4/5。同一批之后的完整上传场景也写出 JSON。[续传 JSON](resume/resume-multi-common-c1.json) · [完整上传 JSON](resume/full-multi-common-c1.json) |
| 将隔离库全站配额的 `pending_bytes` 改为 1 | 1 | 全站行实得 `[25,12112025,1]`，预期 `[25,12112025,0]`。行汇总核验为 `false`，配额工具退出 1。[原始 JSON](quota/full-multi-common-c1.json) |
| 每批执行 `full-multi-common-c1`、`resume-multi-common-c1` 和 `burst-multi-common-c4` | 0、0 | 两次复跑各通过三个场景，共 144/144 张。[物理路径汇总](clean/summary.md) · [别名路径汇总](clean-alias/summary.md) |

## 输出路径

基线向隔离副本的归档新建子目录并写入，退出 0。候选对七种指向原始归档的目标全部退出 2，包括直接缺失的多级子目录、符号链接根、符号链接下的缺失目录、`/tmp` 别名、含 `..` 的路径、相对路径和大小写别名组合。已有的独立输出目录通过别名重用时也退出 2。两次独立新目录复跑退出 0，别名复跑报告了解析后的物理目录。[候选命令日志](candidate.log) · [大小写别名命令](path-case-alias.log)

## 原始归档完整性

从基线 `git archive` 生成文件清单和 SHA-256，对照实跑前后的工作区 `results/`。118 个文件和 4 个目录（含归档根）完全一致，无新增。原始 102 份场景 JSON 均通过共享验收规则。重新汇总的 `aggregate.md` 与归档逐字节一致。归档校验和生产代码、夹具的 `git diff --exit-code` 均退出 0。[文件清单](original-results-files.txt) · [SHA-256](original-results-sha256.txt) · [核验命令和结果](archive-check.log)

## 实跑命令

以下是本次实跑的入口，逐个 `run.sh` 命令及退出码见对应日志。`baseline` 在基线工作树执行，`candidate` 在修复工作树执行。两次验证入口均退出 0，表示各个子进程返回了预期状态。复跑时可使用本目录的同名脚本和新的临时目录。

```bash
cd /private/tmp/qingshi-photo-upload-capacity
export PYTHON="$PWD/backend/.venv/bin/python"
export PGBIN=/private/tmp/qingshi-dispatch-build/pg/bin
"$PYTHON" /private/tmp/photo-p2.usfQhE/archive.py /private/tmp/photo-p2.usfQhE/before
"$PYTHON" /private/tmp/photo-p2.usfQhE/verify.py baseline /private/tmp/photo-p2.usfQhE > /private/tmp/photo-p2.usfQhE/baseline.log 2>&1
"$PYTHON" /private/tmp/photo-p2.usfQhE/verify.py candidate /private/tmp/photo-p2.usfQhE > /private/tmp/photo-p2.usfQhE/candidate.log 2>&1
"$PYTHON" /private/tmp/photo-p2.usfQhE/archive.py /private/tmp/photo-p2.usfQhE/after
```

[基线命令和结果](baseline.log) · [候选命令和结果](candidate.log) · [候选 stdout 和 stderr](candidate-output.txt) · [验证脚本](verify.py) · [归档核对脚本](archive.py)
