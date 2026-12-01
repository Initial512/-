# P0-3 回执连接异常回归

2026-12-01 在 `codex/photo-upload-capacity-evidence` 的 `676c6d21fab3b5b3339bb8aca3851ac8bca832ff` 基线和修复工作树上实跑。被测后端由 `git archive` 取 `39eff7d5c8fab92c186e4884a10d2662f82d7058`，运行在 PostgreSQL 17.12 的独立 Unix socket，使用 Python 3.12.16 和合成照片。

## 建连和发送异常

每次运行只在第一个指定中断处注入一次异常。建连注入在 `socket.create_connection` 调用处模拟 `ConnectionRefusedError`。发送注入先建立真实连接，再在 `sendall` 调用处模拟 `BrokenPipeError`。后续探测、补传、下载校验和配额核对走原有 API 与隔离库。

| 中断 | 注入阶段 | 基线退出码 | 候选退出码 | 候选原始 JSON |
| --- | --- | ---: | ---: | --- |
| `lost_reply` | 建连 | `1` | `1` | [JSON](lost_reply-connect/resume-multi-common-c1.json) |
| `lost_reply` | 发送 | `1` | `1` | [JSON](lost_reply-send/resume-multi-common-c1.json) |
| `lost_final` | 建连 | `1` | `1` | [JSON](lost_final-connect/resume-multi-common-c1.json) |
| `lost_final` | 发送 | `1` | `1` | [JSON](lost_final-send/resume-multi-common-c1.json) |

基线四次都在汇总时间偏移时因 `t_ms=None` 抛出 `TypeError`，场景 JSON 均缺失。候选四次都先写出 JSON，再报告验收失败。`raw.requests` 保留 `x:lost_reply` 或 `x:lost_final`、状态 `-1` 和 `code` 中的 `connect:ConnectionRefusedError(...)` 或 `send:BrokenPipeError(...)`。四次补传均返回 200，24/24 张照片最终上传并通过下载摘要校验，原请求仍记作未确认。每份 JSON 均由 `summarize.py` 和 `aggregate.py` 读取并生成报告，两个命令均退出 `0`。

另在 `lost_reply` 注入一次意外 `RuntimeError`。场景退出 `1`，23/24 张完成。兜底照片记录保留中断类型、异常和数字计时、计数，未观测偏移留在原始行中。两个汇总命令均退出 `0`。[原始 JSON](lost_reply-unexpected/resume-multi-common-c1.json) · [单次汇总](lost_reply-unexpected/summarize.md) · [聚合汇总](lost_reply-unexpected/aggregate.md)

## 既有续传、TMPDIR 和停库回归

| 对照 | `run.sh` 退出码 | 原始 JSON 或结果 |
| --- | ---: | --- |
| 原请求 HTTP 429 | `1` | [JSON](regression/429/resume-multi-common-c1.json) |
| 原请求无状态行 | `1` | [JSON](regression/eof/resume-multi-common-c1.json) |
| 原请求只收到截断的 `HTTP/1.1 200` | `1` | [JSON](regression/truncated/resume-multi-common-c1.json) |
| 确认 HTTP 200，`close_after_send` 保持原偏移或前进一块 | `0` | [JSON](regression/close/resume-multi-common-c1.json) |
| `TMPDIR` 的七种归档路径写法 | `2`（七次） | 输出和临时库目录均未创建。 |
| 独立 `TMPDIR` 物理路径、`/tmp` 加符号链接 | `0`、`0` | 数据库正常清理。[物理路径 JSON](regression/normal/resume-multi-common-c1.json) · [别名路径 JSON](regression/normal-alias/resume-multi-common-c1.json) |
| 注入 `pg_ctl stop` 返回 73 | `1` | 保留数据目录和停库日志，stderr 输出两条物理路径。`SELECT 1` 成功，随后手动停库。[JSON](regression/stop/full-multi-common-c1.json) · [停库日志](regression/stop/pg_ctl-stop.log) |

既有回归以此前的验证驱动副本执行，仅调整线路注入点的缩进以适配新的连接异常捕获范围。[注入点调整](previous-seam.diff) · [既有回归实跑日志](previous.log)

## 原始归档完整性

实跑前后均比较原始 `results/` 的文件清单和 SHA-256。118 个文件和 4 个目录（含根目录）一致，SHA-256 全部匹配。生产代码、夹具及之前的证据目录与基线一致。[文件清单](../p0-3-p2/original-results-files.txt) · [SHA-256](../p0-3-p2/original-results-sha256.txt) · [核验日志](archive-check.log)

## 实跑命令

先在基线运行 `baseline`，其余两条在修复工作树上运行。三个验证入口均退出 `0`，表示各子进程的退出码和 JSON 符合预期。日志列出逐条实跑命令和原始输出路径。

```bash
cd /private/tmp/qingshi-photo-upload-capacity
export PYTHON="$PWD/backend/.venv/bin/python"
export PGBIN=/private/tmp/qingshi-dispatch-build/pg/bin
"$PYTHON" /private/tmp/photo-p2c.FMOk5P/verify.py baseline /private/tmp/photo-p2c.FMOk5P > /private/tmp/photo-p2c.FMOk5P/baseline.log 2>&1
"$PYTHON" /private/tmp/photo-p2c.FMOk5P/verify.py candidate /private/tmp/photo-p2c.FMOk5P > /private/tmp/photo-p2c.FMOk5P/candidate.log 2>&1
"$PYTHON" /private/tmp/photo-p2c.FMOk5P/previous/verify.py candidate /private/tmp/photo-p2c.FMOk5P/previous > /private/tmp/photo-p2c.FMOk5P/previous.log 2>&1
```

[验证驱动](verify.py) · [基线日志](baseline.log) · [候选日志](candidate.log) · [既有回归日志](previous.log)
