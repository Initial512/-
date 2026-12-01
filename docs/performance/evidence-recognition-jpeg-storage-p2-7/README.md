# P2-7 复核修复：0021 降级栅栏与 jpeg-v1 结构校验

## 固定版本

| 角色 | 完整 SHA |
| --- | --- |
| 基线（旧代码） | `39eff7d5c8fab92c186e4884a10d2662f82d7058` |
| 复核对象 | `ab6ec3ee20884752ed9d8be6bb4ce8b43b8f3386` |
| 修复提交 | `3f5b13774f96326c25eed147980c2d4562f343b8` |

分支 `codex/recognition-jpeg-storage`。本归档是修复提交之后的纯文档提交。未合入 `master`，未推送，未部署。所有结果都来自三个提交的 `git archive` 干净副本。

[原始测量证据](../evidence-recognition-jpeg-storage/README.md)保持不变。0020 迁移未改动。0021 尚未发布，所以直接修改其降级逻辑，没有新增迁移。本次修复只在 `_open_payload` 中增加字典和集合比较，没有重测落库字节、耗时和内存。

## P1：降级先建栅栏，再检查、删列

| 步骤 | PostgreSQL | SQLite |
| --- | --- | --- |
| 1. 栅栏 | `LOCK TABLE ai_payloads IN ACCESS EXCLUSIVE MODE NOWAIT` | 空写 `UPDATE ai_payloads ... WHERE 0 = 1`，开启事务并持有库写锁 |
| 2. 检查 | `image IS NOT NULL OR body->>'_sealed' = 'aes256gcm-jpeg-v1'` | `image IS NOT NULL OR json_extract(body, '$._sealed') = 'aes256gcm-jpeg-v1'` |
| 3. 删列 | 与 1、2 同一迁移事务 | 与 1、2 同一事务 |

两个判定写在迁移的 `JPEG_ROWS` 常量里。运维手册 0021 节的排空查询原样使用 PostgreSQL 判定，测试会逐字比对。

## P2：jpeg-v1 结构校验

`_open_payload` 只接受 `_seal_payload` 写出的结构，其余一律在任何状态变化前返回 `503 content_unavailable`：

- 外层 `body`：键必须恰为 `_sealed`、`fields`。
- 内层信封：键必须恰为 `_sealed`、`kid`、`nonce`、`ciphertext`，`_sealed` 必须是 `aes256gcm-v1`。
- `image` 列：必须是 `bytes`。
- 解密后的字段：必须是对象；其 `image` 必须是对象，键恰为 `mime`、`sha256`，值均为字符串。

旧 JSON 载荷的处理不变。

## 测试结果

| 运行 | SQLite 通过 / 失败 / 跳过 | PostgreSQL 通过 / 失败 / 跳过 |
| --- | --- | --- |
| 修复提交全量 | 645 / 0 / 51 | 694 / 0 / 2 |
| 其中 `test_0021_downgrade_guard_*` | 1 / 0 / 1 | 2 / 0 / 0 |
| 其中 `test_malformed_jpeg_payload_never_sends_or_spends` | 30 / 0 / 0 | 28 / 0 / 2 |
| 其中 JPEG 载荷原有用例 | 32 / 0 / 0 | 32 / 0 / 0 |
| 其中 0021 切换与回退 | 1 / 0 / 1 | 2 / 0 / 0 |
| 其中更早的迁移用例 | 6 / 0 / 1 | 7 / 0 / 0 |

SQLite 跳过的是只在 PostgreSQL 运行的用例。PostgreSQL 跳过的 2 项是 `image_column_text`：`bytea` 列存不了文本，这一情形只在 SQLite 上测。

### 降级拒绝

`test_0021_downgrade_guard_{sqlite,postgresql}` 依次验证：

| 情形 | 结果 |
| --- | --- |
| 带标记、`image` 为 NULL | 拒绝，`drain` 报错 |
| 无标记、`image` 非空 | 拒绝，`drain` 报错 |
| 排空后 | 降级成功，`image` 列删除 |

每次拒绝都比对前后的迁移版本、载荷（含 `image` 字节）、请求、预留、预算和账本条数，全部不变。排空后，降级前排队的 JSON 任务仍按 39eff7d 的方式（`vault.open(body, "<id>:payload")`）解开。再升级到 0021 后，新版 Worker 派发它，上游请求等于 `build_request(原载荷)`。

### 两条连接的交错

实测记录见 [guard-candidate-postgresql.jsonl](results/guard-candidate-postgresql.jsonl) 和 [guard-candidate-sqlite.jsonl](results/guard-candidate-sqlite.jsonl)。PostgreSQL 那次全量运行也包含 SQLite 用例，所以该文件里两种库的行都有。

| 先后 | PostgreSQL | SQLite |
| --- | --- | --- |
| 写方先：新版入队已插入 jpeg-v1 载荷，未提交 | 降级 0.01 秒内报 `could not obtain lock on relation "ai_payloads"` 并回滚；写方提交后再降级，因检查命中被拒 | 降级等 5.2 秒（Alembic 引擎的 SQLite 默认忙等）后报 `database is locked` 并回滚；写方提交后同样被拒 |
| 迁移先：检查完成、删列之前暂停 | 迁移持有 `AccessExclusiveLock`，写方在 `pg_locks` 中等待 `RowExclusiveLock`；迁移提交后写方报 `column "image" of relation "ai_payloads" does not exist`，整笔入队回滚 | 写方首次写入即报 `database is locked` |

两种先后下，版本都停在 0021 或安全降到 0020。没有 jpeg-v1 行在检查与删列之间落库。迁移先的情形结束后，请求、载荷、预留、预算和账本与暂停前相同。

### 异常载荷不发送、不扣费、不耗额度

`test_malformed_jpeg_payload_never_sends_or_spends` 在真实发送模式（`provider=deepseek`、离线 FakeConnection、发送额度 3）下，对 15 种异常各走派发预读和事务内回退两条路径：

- 空信封、未加密信封、信封不是对象、信封标记错、缺 nonce、外层多键。
- 解密后不是对象、缺 `image`、`image` 是字符串、`image` 是数组、`image` 带 `base64`、`image` 多键、`mime` 不是字符串、缺 `sha256`。
- `image` 列存文本（仅 SQLite）。

断言：

- Worker 抛出 `503 content_unavailable`。
- 预读路径先在锁外失败一次，再在锁内失败一次；回退路径只在锁内失败一次。
- FakeConnection 未建立连接、未发送。
- attempt、账本条数、预算、预留、发送计数和发送消耗记录全部不变；任务仍为 `queued`，预留仍为 `held`。
- 同一 Worker 接着派发一条正常任务：只发送一次，只消耗一个额度，图片与原 base64 一致。

### 反证

| 被测代码 | 用例 | SQLite | PostgreSQL |
| --- | --- | --- | --- |
| ab6ec3e 的 `queue.py` 与 0021 降级 | 降级拒绝 | 1 失败 | 2 失败 |
| ab6ec3e 的 `queue.py` | 异常载荷 | 22 失败 / 8 通过 | 22 失败 / 6 通过 / 2 跳过 |
| 修复版去掉栅栏两行 | 降级拒绝 | 1 失败 | 2 失败 |

- ab6ec3e 的降级在带标记、`image` 为 NULL 时直接删列。
- ab6ec3e 的 `_open_payload` 在 11 种情形（每种两条路径，共 22 项）下未报 `content_unavailable`：
  - 外层多键、`image` 带 `base64`、`image` 多键、`mime` 不是字符串、缺 `sha256` 照常发送。
  - 空信封、未加密信封报 `unencrypted_content_blocked`。
  - 其余抛出 `KeyError` 或 `TypeError`。
- 去掉栅栏后：SQLite 写方在检查与删列之间写入了一行 jpeg-v1；PostgreSQL 的降级不再拒绝，而是等写方结束后删列。
- 为让降级测试能读取判定，ab6ec3e 的迁移副本末尾追加了 `JPEG_ROWS` 常量，其降级逻辑不变。各副本相对修复版的差异见 `results/negative-*.diff`。

## 新旧 Worker 兼容

| 脚本 | SQLite | PostgreSQL |
| --- | --- | --- |
| 原 [compat.py](../evidence-recognition-jpeg-storage/compat.py)（未改，旧 = 39eff7d，新 = 修复提交） | 30 步通过 | 30 步通过 |
| [compat_p27.py](compat_p27.py) | 33 步通过 | 33 步通过 |

`compat_p27.py` 复用原脚本的步骤，增加篡改、指纹和排空计数三步，流程为：

1. 新版写 J1（jpeg-v1），旧版写 L1（JSON）。
2. 去掉 J1 的 `image` 后降级被拒，载荷与预留指纹不变；恢复后仍被拒。
3. 新版 Worker 排空 J1。
4. 给 L1 塞入 `image` 后降级被拒；清空后排空计数为 0。
5. 降级成功。旧 readiness 200，新 readiness 503。
6. 39eff7d 的 Worker 发送降级前排队的 L1 并结算；旧版继续写入并发送 L2，最终无预留残留。

排空计数在 PostgreSQL 上逐字执行运维手册的查询。逐步记录见 `results/compat*-steps.jsonl`。

## 环境

macOS 27.2.1 arm64，Python 3.12.16，SQLAlchemy 2.0.40，psycopg 3.2.6，SQLite 3.54.1，PostgreSQL 17.4。PostgreSQL 为临时集群，只监听权限 0700 的 Unix 套接字。供应商只用 FakeProvider 和离线 FakeConnection。运行于 2026-12-01 21:31–21:37（CST）。

## 复跑

`PYTHON` 指向装好锁定依赖的解释器（在任一检出的 `backend` 下执行 `uv sync --frozen`），`PGBIN` 指向含 `initdb`、`pg_ctl` 和 `postgres` 的目录。输出目录须为新目录，且父目录已存在。脚本依次运行全量测试、反证和两个兼容脚本；任一结果与预期不符时退出码非零，并写入 `tests/UNEXPECTED`。

脚本先用 [`output_dir.py`](output_dir.py) 解析输出目录的物理路径（软链接、悬空软链接、`..`、相对路径、`/tmp` 和大小写别名都先解析），再检查并创建，之后只写入这一路径。路径落在仓库内（各归档都在其中）、已存在或父目录不存在时，以退出码 2 拒绝，不创建任何目录。验证见 [P2-7 后续归档](../evidence-recognition-jpeg-storage-p2-7-followup/README.md)。

```bash
REPO="$(git rev-parse --show-toplevel)"
export PYTHON="$REPO/backend/.venv/bin/python"
export PGBIN=/absolute/path/to/postgresql/bin
bash "$REPO/docs/performance/evidence-recognition-jpeg-storage-p2-7/run.sh" "$(mktemp -d)/run"
```

`tests/` 存放各次运行的日志和 JUnit XML，`results/` 存放交错记录、兼容逐步记录和反证差异。校验值见 [SHA256SUMS](SHA256SUMS)。
