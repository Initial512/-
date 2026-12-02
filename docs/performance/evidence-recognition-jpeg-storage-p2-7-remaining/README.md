# P2-7 剩余两项 P2 修复证据

## 固定版本

| 角色 | 完整 SHA |
| --- | --- |
| 指定基线 | `1c24a9d24f8a54816b8b961977ef78cb22d1b4c8` |
| JPEG 与输出守卫修复 | `0cadebf7d43724ec072d5541af2ca0c42d48b8d1` |
| 本轮复跑脚本 | `4a6520d7fb97abdd80f13248fbb0064b98b871a5` |
| 反证文案口径修正 | `1016fa46fa5eff08ec3f1c27037a19f06820f71b` |
| JPEG 反证用上一版队列代码 | `f3cdf05daef794edcf41852f79adeb02e76df037` |
| 输出守卫反证用上一版脚本 | `e27f5f23922b2b646f46563132bf6b2d2a0eb677` |

分支仅为 `codex/recognition-jpeg-storage`，未合入 `master`，未推送，未部署。0021 降级栅栏和[原始测量证据](../evidence-recognition-jpeg-storage/README.md)未改动。

## 修复一：无效 JPEG 在派发和扣费前拒绝

`_open_payload` 在还原载荷、协议校验和 SHA-256 摘要比对之后，复用 API 入口使用的 `validate_jpeg(data, 1280, 1280**2)`。图像格式、尺寸或解码校验失败统一抛出 `503 content_unavailable`。

新增 `invalid_jpeg` 回归将 `b"\xff\xd8not a JPEG\xff\xd9"` 重新密封到 `image` 列，同时重新密封与其匹配的 SHA-256 和合法 AAD，分别覆盖：

- `prepared`：锁外预读失败后按既有机制回退到事务内，再次拒绝；不进入 attempt 创建和发送额度扣减。
- `in_lock`：禁用预读，直接在事务内回退路径拒绝。

每例均断言无 attempt、账本行数不变、无发送额度消耗、无 HTTP 连接或请求，预算的预留/已花费金额及预留 ID/状态不变，任务仍为 `queued`、预留仍为 `held`。随后合法图片在同一 Worker 和连接上正常发送一次、消耗一个额度并结算，实际上行图片与原始 JPEG 一致。

## 修复二：原始输出路径先排除缺失祖先和悬空软链接

两个复跑入口继续共用 `output_dir.py`。守卫在 `realpath` 和任何 `mkdir` 之前：

1. 保留原始路径中的 `..`，向最近已存在目录回溯；若缺失分量之后出现 `..`，退出 2。
2. 回溯遇到悬空软链接即退出 2，不创建其解析目标。
3. 之后的物理路径解析、仓库 inode 祖先检查、已存在路径和缺失父目录检查保持原有行为。

因此仓库外的 `missing/../new` 和指向仓库外的悬空软链接都不能借路径规整绕过拒绝。原归档路径、软链接、`/tmp` 和大小写别名继续拒绝；独立新目录仍可复跑。

## 实跑命令

```bash
REPO=/private/tmp/qingshi-recognition-jpeg-storage
PYTHON="/Users/initial512/Desktop/AI健康APP/backend/.venv/bin/python" \
PGBIN=/Users/initial512/.kiro/crew/scratch/f872201c/pg17/bin \
bash "$REPO/docs/performance/evidence-recognition-jpeg-storage-p2-7-followup/run.sh" \
  /private/tmp/qingshi-p27-remaining-evidence \
  > /private/tmp/qingshi-p27-remaining-driver.log 2>&1
```

结果：退出码 0，无 `tests/UNEXPECTED`。原始输出保留在仓库外上述目录，本归档收录其中的 `tests/`、`results/`、环境和 PostgreSQL 日志。

静态检查：

```bash
/Users/initial512/Desktop/AI健康APP/backend/.venv/bin/python -m ruff check backend
bash -n docs/performance/evidence-recognition-jpeg-storage-p2-7/run.sh \
  docs/performance/evidence-recognition-jpeg-storage-p2-7-followup/run.sh
```

结果均通过。

## 结果

### 双库回归与 JPEG 正控制

| 运行 | SQLite | PostgreSQL |
| --- | --- | --- |
| 候选全量后端 | 665 通过，51 跳过 | 714 通过，2 跳过 |
| 新增无效 JPEG 双路径 | 2 通过 | 2 通过 |
| 上一版队列代码反证（预期失败） | 2 失败 | 2 失败 |
| 既有协议异常反证（预期失败） | 16 失败 | 16 失败 |
| 0021 去栅栏反证（预期失败） | 1 失败，1 跳过 | 2 失败 |

`tests/candidate-*` 为通过日志和 JUnit，`tests/negative-invalid-prior-code-*` 证明新增用例能拒绝上一版代码，`results/negative-invalid-prior-code-queue.diff` 是反证实际移除的校验。

### 输出路径与独立复跑

两个入口各 18 种路径，共 36 次，全部退出 2。新增的两种仓库外情形在两个入口共 4 次，`resolved_exists` 全部为 `no`，逐条见 `results/output-guard.tsv`。旧 16 种路径继续全部拒绝。

独立新目录中的 P2-7 复跑退出 0；8 个 JUnit 文件共 1460 个用例与原归档结果逐项一致，见 `results/p27-rerun-junit.tsv`。

本轮另行直接执行上一版 `output_dir.py` 的反证，对两种仓库外情形均错误退出 0 并创建解析目标；原始记录收录为 `results/negative-output-dir-before.log`。

### 降级与新旧 Worker 兼容

0021 降级交错保留两种顺序：写方先时 PostgreSQL 报 `could not obtain lock`，迁移先时写方等待 `RowExclusiveLock` 后报 `image` 列不存在；去掉栅栏的反证在 SQLite 为 1 失败、1 跳过，在 PostgreSQL 为 2 失败。

原 `compat.py`（旧 Worker 为 39eff7d）在 SQLite、PostgreSQL 各通过 30 步；`compat_p27.py` 在各数据库通过 33 步。逐步记录见 `results/compat-*.txt` 和 `results/compat-*-steps.jsonl`，降级交错见 `results/guard-*.jsonl`。

### 原始证据和仓库快照

三份既有归档的 SHA-256 全部通过：原始测量 49 项、P2-7 归档 31 项、后续归档 38 项，共 118 项。日志为 `tests/sha256-*.log`。

运行开始、输出守卫检查之后和全部结束时的三份仓库快照完全相同，见 `results/repo-before.txt`、`results/repo-after-guard.txt` 和 `results/repo-after.txt`。

### 派发耗时

沿用原始归档同一批 7 张图，PostgreSQL，每版两轮交替、每图共 10 次，取中位数（毫秒）：

| 图片 | 派发 `3f5b137` | 派发 `0cadebf` | 预读 `3f5b137` | 预读 `0cadebf` |
| --- | ---: | ---: | ---: | ---: |
| 50KB | 2.4 | 2.9 | 0.8 | 1.2 |
| 200KB | 3.7 | 5.0 | 1.5 | 3.1 |
| 500KB | 6.2 | 8.6 | 3.9 | 6.4 |
| 1MB | 9.5 | 14.6 | 7.0 | 12.1 |
| 2MB | 16.6 | 26.7 | 13.9 | 24.1 |
| 3MB | 22.7 | 34.5 | 20.1 | 31.6 |
| 4.5MB | 36.7 | 55.5 | 33.7 | 52.8 |

新增完整 JPEG 解码带来额外耗时；所有图片的上游请求体 SHA-256 两版一致。原始数据见 `results/timing-*.json` 和 `results/timing-summary.tsv`。

## 环境

macOS 27.2.1 arm64，Python 3.12.14，SQLite 3.53.1，SQLAlchemy 2.0.40，psycopg 3.2.6，Pillow 11.2.1，PostgreSQL 17.12。PostgreSQL 为临时集群，仅监听权限 0700 的 Unix 套接字；供应商使用 FakeProvider 和离线 FakeConnection。

校验值见 `SHA256SUMS`。
