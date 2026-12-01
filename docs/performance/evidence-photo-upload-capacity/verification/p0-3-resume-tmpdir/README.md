# P0-3 续传验收与 TMPDIR 复核

2026-12-01 在 `codex/photo-upload-capacity-evidence` 的 `9e05731bc7a1fe8d14f7dbc3824ec7d595d4d114` 基线和修复工作树上实跑。被测后端由 `git archive` 取 `39eff7d5c8fab92c186e4884a10d2662f82d7058`。实跑使用 PostgreSQL 17.12 的隔离 Unix socket、Python 3.12.16 和合成照片。线路注入只装在临时测试驱动和 Uvicorn 副本中。

## 续传回执验收

| 注入或对照 | 基线 `run.sh` | 候选 `run.sh` | 实跑结果 |
| --- | ---: | ---: | --- |
| 首个 `lost_reply` 和 `lost_final` 的原请求各返回 HTTP 429 | `0` | `1` | 两个原请求均记录 429，后续补传均返回 200，24/24 张照片完成。`lost_reply` 验收 4/5，`lost_final` 验收 3/4。[原始 JSON](429/resume-multi-common-c1.json) |
| 首个 `lost_reply` 和 `lost_final` 的连接均在状态行前关闭 | `0` | `1` | 两个原请求均记录 `-1`，后续补传均返回 200，24/24 完成。验收分别为 4/5 和 3/4。[原始 JSON](eof/resume-multi-common-c1.json) |
| 首个 `lost_reply` 和 `lost_final` 均只收到截断的 `HTTP/1.1 200` | — | `1` | 两个原请求均记录 `-1`，后续补传均返回 200，24/24 完成。验收分别为 4/5 和 3/4。[原始 JSON](truncated/resume-multi-common-c1.json) |
| 确认 200 的两种回执丢失，加两种 `close_after_send` 偏移 | — | `0` | `lost_reply` 5/5 从 196608 前进到 393216，`lost_final` 4/4 到达 484481 且 `complete=true`。`close_after_send` 5/5，其中 1 次保持 196608、4 次前进到 393216。[原始 JSON](close/resume-multi-common-c1.json) |

故障场景均由 `run.sh` 先写出原始 JSON，再报告验收失败。注入器对标记请求消耗请求体后返回 429，或丢弃线路响应并关闭连接。后续探测和补传走原有 API 与数据库。

## TMPDIR 路径与停库回归

| 场景 | 候选 `run.sh` | 实跑结果 |
| --- | ---: | --- |
| `TMPDIR` 指向原始 `results/`、其子目录、符号链接及其子目录、`/tmp` 别名及其子目录、相对路径 | `2`（七次） | 在创建输出目录与临时库前拒绝，原始归档清单无新增。基线对隔离归档副本退出 `0`，`initdb` 包装器证实数据目录曾在副本的 `results/` 下。 |
| 独立 `TMPDIR` 物理路径及 `/tmp` 加符号链接 | `0`、`0` | 两次运行都通过 `resume-multi-common-c1`，各 24/24 张，临时库均清理。[物理路径汇总](normal/summary.md) · [别名路径汇总](normal-alias/summary.md) |
| 用别名指定独立 `TMPDIR`，注入 `pg_ctl stop` 返回 73 | `1` | 保留物理路径下的数据目录和停库日志，stderr 打印两条物理路径。`SELECT 1` 成功，随后用真实 `pg_ctl` 手动停库。[停库日志](pg_ctl-stop.log) |

## 原始归档完整性

原始 `results/` 与本轮基线的 Git 树一致。对照实跑前后清单及已存档的 SHA-256，118 个文件和 4 个目录（含根目录）均一致。原始记录中 `lost_reply` 的 135 个原请求和 `lost_final` 的 108 个原请求均为 HTTP 200。[文件清单](../p0-3-p2/original-results-files.txt) · [SHA-256](../p0-3-p2/original-results-sha256.txt) · [核验命令与结果](archive-check.log)

## 实跑命令

以下命令分别在未修改的基线工作树和修复工作树运行，两次验证入口最终均退出 `0`。候选验证首次因驱动的符号链接与日志目录重名中止，修正驱动后用同一候选代码完整重跑。每个 `run.sh` 的实跑命令、退出码与 stderr 在日志中。可用本目录的两份 Python 脚本和新的临时目录重跑。

```bash
cd /private/tmp/qingshi-photo-upload-capacity
export PYTHON="$PWD/backend/.venv/bin/python"
export PGBIN=/private/tmp/qingshi-dispatch-build/pg/bin
"$PYTHON" /private/tmp/photo-p2b.l9JYf3/verify.py baseline /private/tmp/photo-p2b.l9JYf3 > /private/tmp/photo-p2b.l9JYf3/baseline.log 2>&1
"$PYTHON" /private/tmp/photo-p2b.l9JYf3/verify.py candidate /private/tmp/photo-p2b.l9JYf3 > /private/tmp/photo-p2b.l9JYf3/candidate.log 2>&1
```

[基线命令与结果](baseline.log) · [候选命令与结果](candidate.log) · [验证驱动](verify.py) · [线路注入](wire_faults.py)
