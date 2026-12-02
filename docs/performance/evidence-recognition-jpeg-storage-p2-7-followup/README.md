# P2-7 后续修复：jpeg-v1 载荷协议校验与复跑脚本输出路径

## 固定版本

| 角色 | 完整 SHA |
| --- | --- |
| 基线（旧代码） | `39eff7d5c8fab92c186e4884a10d2662f82d7058` |
| 上一轮修复（降级栅栏、结构校验） | `3f5b13774f96326c25eed147980c2d4562f343b8` |
| 上一轮归档 | `564f35abeaf091555aa441ac013170105eb23760` |
| 载荷协议校验 | `f3cdf05daef794edcf41852f79adeb02e76df037` |
| 复跑脚本输出路径守卫 | `e27f5f23922b2b646f46563132bf6b2d2a0eb677` |

分支 `codex/recognition-jpeg-storage`。本归档是 `e27f5f2` 之后的纯文档提交。未合入 `master`，未推送，未部署。

[原始测量证据](../evidence-recognition-jpeg-storage/README.md)未改动。0021 降级栅栏、0020 迁移和 [P2-7 归档](../evidence-recognition-jpeg-storage-p2-7/README.md)的测试与结果文件也未改动。P2-7 归档只改了 `run.sh` 和 README 的复跑段落，并新增 `output_dir.py`。

## 修复一：解密后的载荷按识别协议校验

`_open_payload` 在原有结构校验之后：

1. 用 API 入口同一个 `Recognition` 模型校验还原后的完整载荷：`user_description` 必须为字符串或空且不超过 1000 字符，MIME 必须为 `image/jpeg`，`sha256` 必须匹配 `^[a-f0-9]{64}$`，其余字段同入口规则。
2. 要求 `image.sha256` 等于解密后 JPEG 字节的 SHA-256。

任一不符都在任何状态变化前返回 `503 content_unavailable`，预读路径和事务内回退相同。

## 修复二：复跑脚本先解析物理路径

P2-7 的 `run.sh` 和本归档的 `run.sh` 第一步都调用 [`output_dir.py`](../evidence-recognition-jpeg-storage-p2-7/output_dir.py)，在创建任何目录之前：

1. 用 `realpath` 解析软链接（含悬空软链接）、`..` 和相对路径。
2. 找到最近的已存在祖先目录，用 `chdir` + `getcwd` 取其磁盘上的真实写法，消除 `/tmp` 和大小写别名。
3. 从该祖先逐级向上比对设备号和 inode：落在仓库内（各归档都在其中）则拒绝。
4. 已存在、或父目录不存在，也拒绝。
5. `mkdir` 这一路径，再核对其真实写法和 inode 祖先未变，然后输出该路径；脚本之后只写入这一路径。

所有拒绝都以退出码 2 结束，且不创建目录。

## 实跑结果

运行：`bash run.sh "$KIROCREW_SCRATCH/p27f-run2"`（会话临时目录，在仓库外），2026-12-01 22:08–22:18（CST），退出码 0，无 `tests/UNEXPECTED`。

### 输出路径守卫

两个脚本各跑 16 种路径，共 32 次，全部退出码 2。逐条记录见 [output-guard.tsv](results/output-guard.tsv)。

| 情形 | 传入路径 | 解析结果 |
| --- | --- | --- |
| 归档下不存在的子目录（三个归档各一） | `<归档>/new-run` | 在仓库内 |
| 归档下不存在的两级目录（三个归档各一） | `<归档>/new-run/inner` | 在仓库内 |
| 归档本身（三个归档各一） | `<归档>` | 在仓库内 |
| 软链接指向归档 | `<临时>/alias-link/new-run` | 在仓库内 |
| 悬空软链接指向归档内 | `<临时>/alias-dangling` | 在仓库内 |
| 软链接后接 `..` | `<临时>/alias-link/../new-run` | 物理上是 `docs/performance/new-run`，在仓库内 |
| 在归档目录内用相对路径 | `new-run` | 在仓库内 |
| `/tmp` 别名 | `/tmp/qingshi-recognition-jpeg-storage/...` | 在仓库内 |
| 大小写别名 | `/PRIVATE/TMP/QINGSHI-RECOGNITION-JPEG-STORAGE/...` | 在仓库内 |
| 空参数 | `""` | 用法错误 |

“软链接后接 `..`”按字面规整会落在仓库外，按物理路径则在仓库内，守卫按物理路径拒绝。

仓库快照（除 `.git`、`node_modules`、`.venv` 外的每个目录、文件和软链接，文件含 SHA-256，共 2039 条）在运行开始、守卫检查之后、全部结束时三次完全相同。其中原始归档 61 条、P2-7 归档 39 条。快照见 [repo-before.txt](results/repo-before.txt)、[repo-after-guard.txt](results/repo-after-guard.txt)、[repo-after.txt](results/repo-after.txt)。首轮运行被中断后，这一轮的开始快照与首轮的开始快照也相同。

### 独立目录复跑 P2-7

P2-7 的 `run.sh`（默认 `3f5b137`）写入 `<输出>/p27-rerun`，退出码 0。与 P2-7 归档逐项比对 8 个 JUnit 文件的 1460 个用例，结果全部一致（[p27-rerun-junit.tsv](results/p27-rerun-junit.tsv)）。

### 新提交回归

| 运行 | SQLite 通过 / 失败 / 跳过 | PostgreSQL 通过 / 失败 / 跳过 |
| --- | --- | --- |
| `f3cdf05` 全量 | 663 / 0 / 51 | 712 / 0 / 2 |
| 其中协议异常（8 种 × 2 条路径） | 16 / 0 / 0 | 16 / 0 / 0 |
| 其中结构异常（上一轮 15 种 × 2） | 30 / 0 / 0 | 28 / 0 / 2 |
| 其中边界载荷（2 条路径） | 2 / 0 / 0 | 2 / 0 / 0 |
| 其中 JPEG 载荷其余用例 | 32 / 0 / 0 | 32 / 0 / 0 |
| 其中 0021 降级栅栏 | 1 / 0 / 1 | 2 / 0 / 0 |
| 其中 0021 切换与回退 | 1 / 0 / 1 | 2 / 0 / 0 |
| 原 `compat.py`（旧 = 39eff7d） | 30 步通过 | 30 步通过 |
| `compat_p27.py` | 33 步通过 | 33 步通过 |

协议异常在真实发送模式（`provider=deepseek`、离线 FakeConnection）下逐例注入：

| 情形 | 注入值 |
| --- | --- |
| 描述为整数 | `123` |
| 描述为数组 | `["米饭"]` |
| 描述过长 | 1001 个字符 |
| MIME 错误 | `image/png` |
| 摘要大写 | 正确摘要的大写 |
| 摘要非十六进制 | `z` × 64 |
| 摘要过短 | `0` × 63 |
| 摘要格式合法但不匹配 | 另一段字节的 SHA-256 |

每例都断言：

- 返回 `503 content_unavailable`；预读路径锁外、锁内各失败一次，回退路径只在锁内失败一次。
- 无 attempt，FakeConnection 未连接、未发送。
- 账本条数、预算、预留、发送计数和发送消耗记录不变；任务仍为 `queued`，预留仍为 `held`。
- 随后的合法任务只发送一次、只消耗一个额度，预留结算为 `settled` 且实际金额不超过预留。

边界载荷（1000 字符描述、`intent=append`）在两条路径上都正常发送并结算。

降级交错在两种库上照旧（[guard-candidate-postgresql.jsonl](results/guard-candidate-postgresql.jsonl)）：写方先时 PostgreSQL 报 `could not obtain lock`，迁移先时写方等待 `RowExclusiveLock` 后报 `image` 列不存在。

### 反证

| 被测代码 | 用例 | SQLite | PostgreSQL |
| --- | --- | --- | --- |
| `f3cdf05` 换回 `3f5b137` 的 `queue.py` | 协议异常 16 项 | 16 失败 | 16 失败 |
| `f3cdf05` 去掉栅栏两行 | 降级栅栏 | 1 失败 | 2 失败 |

旧 `queue.py` 下，每种数据库的 16 项协议异常均未按预期拒绝。其中描述为整数和数组的 4 项（两类描述 × 两条派发路径）在消耗发送额度后被取消，实际未发送 HTTP 请求；其余 12 项发送成功。差异文件见 `results/negative-*.diff`。

### 派发耗时

与原始归档同一批 7 张图，PostgreSQL，每版两轮交替、每图共 10 次，取中位数（毫秒）：

| 图片 | 派发 `3f5b137` | 派发 `f3cdf05` | 预读 `3f5b137` | 预读 `f3cdf05` |
| --- | ---: | ---: | ---: | ---: |
| 50KB | 2.3 | 2.5 | 0.6 | 0.7 |
| 200KB | 3.1 | 3.6 | 1.3 | 1.7 |
| 500KB | 4.7 | 5.5 | 3.0 | 3.3 |
| 1MB | 7.7 | 8.3 | 5.7 | 6.2 |
| 2MB | 13.5 | 15.5 | 11.4 | 12.9 |
| 3MB | 19.7 | 21.6 | 17.3 | 18.7 |
| 4.5MB | 30.1 | 33.5 | 28.0 | 31.0 |

增量主要来自对解密字节做 SHA-256。上游请求体 SHA-256 两版逐图一致。原始数据见 `results/timing-*.json` 和 [timing-summary.tsv](results/timing-summary.tsv)。运行开始和结束时 1 分钟负载为 3.56 和 4.54。

## 环境

macOS 27.2.1 arm64，Python 3.12.16，PostgreSQL 17.4，SQLite 3.54.1。PostgreSQL 为临时集群，只监听权限 0700 的 Unix 套接字。供应商只用 FakeProvider 和离线 FakeConnection。

## 复跑

`PYTHON` 指向装好锁定依赖的解释器，`PGBIN` 指向含 `initdb`、`pg_ctl` 和 `postgres` 的目录。输出目录必须在仓库外、尚不存在且父目录已存在，否则以退出码 2 拒绝。用时约 11 分钟；任一结果与预期不符时退出码 1，并写入 `tests/UNEXPECTED`。

```bash
REPO="$(git rev-parse --show-toplevel)"
export PYTHON="$REPO/backend/.venv/bin/python"
export PGBIN=/absolute/path/to/postgresql/bin
bash "$REPO/docs/performance/evidence-recognition-jpeg-storage-p2-7-followup/run.sh" "$(mktemp -d)/run"
```

`tests/` 存放日志和 JUnit XML，`results/` 存放守卫记录、仓库快照、复跑比对、降级交错、兼容逐步记录、反证差异和耗时。校验值见 [SHA256SUMS](SHA256SUMS)。
