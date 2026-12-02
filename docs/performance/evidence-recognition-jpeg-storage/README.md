# 识别载荷改存加密 JPEG 字节（jpeg-v1）

## 固定版本

| 角色 | 完整 SHA |
| --- | --- |
| 基线（主仓 `master`） | `39eff7d5c8fab92c186e4884a10d2662f82d7058` |
| 候选代码提交 | `c1ed537d427eec8a40b87dfcc068ce7e49db3941` |

候选分支 `codex/recognition-jpeg-storage`，工作树 `/private/tmp/qingshi-recognition-jpeg-storage`。本归档是候选代码提交之后的纯文档提交。未合入 `master`，未推送，未部署。下文所有测量和测试都在两个提交的 `git archive` 干净副本上运行。

## 存储格式

| 列 | JSON 载荷 | jpeg-v1 |
| --- | --- | --- |
| 适用 | 39eff7d 写入的全部任务；候选版的食谱任务；候选版未配内容密钥时的识别任务 | 候选版配了内容密钥的识别任务 |
| `body` | `aes256gcm-v1` 信封，明文是整个 JSON 载荷（含图片 base64），AAD `<id>:payload`；无密钥时为明文 JSON | `{"_sealed": "aes256gcm-jpeg-v1", "fields": <aes256gcm-v1 信封>}`，`fields` 是去掉 `image.base64` 的其余字段，AAD `<id>:payload:aes256gcm-jpeg-v1` |
| `image`（0021 新增，可空） | NULL | `seal_bytes` 输出：12 字节 nonce、密文、16 字节标签。明文是 API 入口 `decode_jpeg` 解出并通过 `image.sha256` 校验的字节，AAD `<id>:payload:aes256gcm-jpeg-v1:image` |

格式只看 `body._sealed`：带 jpeg-v1 标记时必须有 `image`，否则必须没有。任一不符、任一段解密失败或换了密钥，都按 `503 content_unavailable` 处理。两段 AAD 都含请求 ID，不能挪到别的请求，也不能当作 JSON 信封打开。

入口 `recognition()` 把已校验的字节传给 `Queue.enqueue`，加密用现有的 `ContentVault.seal_bytes` / `open_bytes`，`ContentVault` 未改。派发的预读（`prepare_dispatch`）和事务内回退（`_dispatch_tx`）都用 `_open_payload` 打开两种格式，并还原出原 JSON 载荷。

以下不变：客户端 JSON 请求协议（`openapi.json` 重新导出无差异）、入口图片摘要校验、幂等摘要（仍对客户端 JSON 体计算）、`build_request` 生成的上游请求、租约、fence、载荷过期、发送限额和账务。`queue.py` 只改了文件头、两个格式辅助方法（放在构造方法之后）、`enqueue`、`prepare_dispatch` 和 `_dispatch_tx` 的载荷读写。`Queue.view`、`Queue.access`、`Queue.access_operation` 和终态结果缓存未动，留给 P2-5。

一处文本差异：jpeg-v1 派发时重新做标准 base64 编码。客户端若送来末位填充位非零的非标准 base64（`b64decode(validate=True)` 接受），上游请求里的 base64 文本会变成标准写法，解出的 JPEG 字节相同。标准编码器不会产生这种输入，本归档的 7 张图上游请求体 SHA-256 新旧逐图一致。

## 旧 Worker 遇到 jpeg-v1

39eff7d 在预读和事务内都调用 `vault.open(body, "<id>:payload")`。jpeg-v1 的 `body` 有 `_sealed` 但没有 `kid`，于是抛出 `Fault(503, "content_unavailable")`。预读返回 None，事务内再次抛出，整个派发事务回滚。解密在并发判断、预留、价格、策略和发送额度之前，所以：

- 任务保持 `queued`，只留下认领时的 fence+1 和租约，没有 attempt，不发送，不计费，不消耗发送额度，预算和账本不变。
- `run_worker` 吞掉该 Fault 后继续轮询，仍能派发 JSON 任务。租约内这条任务不会再被认领。
- 租约到期（默认 180 秒）后 `recover_leases` 把它重新排队。新版 Worker 可以照常派发。只有旧版 Worker 时，每个租约周期重复一次上述失败。
- 载荷到期（默认 86400 秒）后，旧版 `recover_and_clean` 把它取消为 `cancelled / not_sent` 并释放预留。旧版的取消、完成、账号删除和过期清理都按 `request_id` 删除整行，`image` 一并删除。
- 旧版 readiness 只接受 0020，在 0021 上返回 `503 schema_not_ready`。

## 切换与回退

[`compat.py`](compat.py) 在同一个隔离库上交替运行两个干净副本：旧步骤执行 39eff7d 的代码、迁移和 readiness，新步骤执行候选代码。SQLite 和 PostgreSQL 各 30 步全部符合预期，逐步记录见 [SQLite](results/compat-sqlite-steps.jsonl) 和 [PostgreSQL](results/compat-postgresql-steps.jsonl)。

| 阶段 | 步骤 | 结果 |
| --- | --- | --- |
| 切换 | 旧版在 0020 写 JSON 任务 L1；新版升级到 0021 后写 J1；旧 API 在 0021 写 L2 | L1、L2 `image` 为空；J1 为 jpeg-v1 |
| 混跑 | 旧 Worker 依次处理 | 发送 L1；J1 抛出 `content_unavailable`，只留租约，预算不变；继续发送 L2；随后无可认领任务 |
| 接管 | 租约到期后新版恢复并派发 | J1 发送且上游请求体与原载荷一致，预留结算 |
| 回退 | 新版写 J2 后执行 `downgrade 0020` | 拒绝：`jpeg-v1 recognition payloads remain; drain them first`，版本仍为 0021，J2 完好 |
| 回退 | 新版 Worker 派发 J2 后再降级 | 成功，`image` 列删除；旧 readiness 200，新 readiness 503；旧版在 0020 写并发送 L3 |
| 旧版清理 | 重新升级，新版写 J3、J4；旧 Worker 处理 J3，再过载荷期限；旧版删除账号 | J3 取消并释放，无 attempt；J4 取消并释放；最终无预留残留，5 次发送均结算 |

`tests/test_migration.py::test_0021_jpeg_payload_switch_and_rollback_{sqlite,postgresql}` 用候选代码重复迁移层面的路径：JSON 任务经 `0021→0020→0021` 后不变；有 jpeg-v1 时拒绝降级；新版 Worker 派发两种格式，上游请求与原载荷一致；排空后 `0021→0020→0021`，请求、预留、账本和载荷历史不变，新旧 readiness 分别为 200/503。运维步骤见 [`backend/ops/README.md`](../../../backend/ops/README.md#0021-识别-jpeg-载荷切换与回退)。

## 测试

| 副本 | SQLite 通过 / 失败 / 跳过 | PostgreSQL 通过 / 失败 / 跳过 |
| --- | --- | --- |
| 候选 `c1ed537` | 614 / 0 / 50 | 664 / 0 / 0 |
| 基线 `39eff7d` | 580 / 0 / 49 | 629 / 0 / 0 |

新增 `tests/test_recognition_jpeg_payload.py` 在两种数据库上均为 32 / 0 / 0。它覆盖：

- 新格式落库：长度为原始字节加 28，AAD 绑定请求和格式，旧版的 `vault.open` 调用失败，幂等摘要不变。
- 无内容密钥时仍存 JSON。
- 旧 JSON 密文任务和新任务分别走预读和事务内回退两条路径，上游请求等于 `build_request(原载荷)`，并核对解密发生在锁前或锁后。
- 新旧两种任务的幂等重放和冲突，重放不再加密。
- 11 种载荷损坏，各走两条路径：`content_unavailable`、无状态和账务变化、租约到期重排、载荷到期释放并删除。
- 过期：认领跳过并释放；预读之后才过期时，锁内复查后取消。
- 取消（排队中和派发中）、完成和账号删除都删除 jpeg-v1 载荷。
- 模拟 39eff7d 的载荷打开方式，验证旧 Worker 失败关闭、新 Worker 接管。

迁移测试 SQLite 1 / 0 / 1（PostgreSQL 版跳过），PostgreSQL 2 / 0 / 0。

改动的既有测试：

- readiness 版本改为 0021，新增 `ai_payloads.image` 列故障用例，完整检查语句数由 18 变为 19。
- 0020 PostgreSQL 迁移测试在 0020 上改用 0020 的 readiness 规则判断，候选 readiness 在 0020 返回 503。
- S6 的格式、损坏和 20 并发入队断言改为 jpeg-v1。
- 一处直接调用 `enqueue` 的 PostgreSQL 测试补传已校验字节。
- `scripts/perf_s1_s6.py` 的识别入队调用补传对应图片字节。

## 测量口径

- 批次：[`measure.py gen`](measure.py) 用固定种子生成 7 张合成噪声 JPEG，边长不超过 1280，最大一张的 base64 为 6,251,996 字符，在入口上限 6 MiB 内。字节数和 SHA-256 见 [manifest](images/manifest.json)。噪声图压缩比低于真实照片，只用来覆盖尺寸区间。
- 环境：macOS 27.2.1 arm64，Python 3.12.16，SQLAlchemy 2.0.40，psycopg 3.2.6，FastAPI 0.115.12，cryptography 50.0.2，Pillow 11.2.1，SQLite 3.54.1，PostgreSQL 17.4。PostgreSQL 为临时集群，只监听权限 0700 的 Unix 套接字。运行开始和结束时 1 分钟负载为 8.05 和 5.47，开始前一分钟同机还有另一组基准进程，耗时会有噪声。
- 落库字节：PostgreSQL 取 `pg_column_size(body) + pg_column_size(image)`，即落库后的数据大小（含 TOAST，压缩时为压缩后大小）。SQLite 取 `length(CAST(body AS BLOB)) + length(image)`。另记 35 个任务入队前后的 `pg_total_relation_size('ai_payloads')`，含 TOAST 表和索引。
- 耗时：`perf_counter` 只包住 `Queue.enqueue` 和 `Queue.dispatch`（预读加锁内事务），另记其中 `prepare_dispatch` 一段。入口 `decode_jpeg` 和摘要校验两版相同，不计入。PostgreSQL 每版两轮、每轮每图 5 次，两版交替运行，取 10 个样本的中位数，暖机任务不计。
- 峰值内存：`tracemalloc` 堆峰值为单次操作期间新分配的 Python 对象峰值，不含 libpq 等 C 缓冲。RSS 增量为新进程内单次操作前后 `ru_maxrss` 的差值，入队和派发各用一个进程，含 C 层分配。

## 结果

PostgreSQL 与 SQLite 单行落库字节：

| 图片 | 原始字节 | 旧版 PG | 新版 PG | 新/旧 | 新/原始 | 旧版 SQLite | 新版 SQLite |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 50KB | 49,942 | 89,301 | 50,515 | 0.566 | 1.0115 | 89,301 | 50,511 |
| 200KB | 199,866 | 355,829 | 200,439 | 0.563 | 1.0029 | 355,829 | 200,435 |
| 500KB | 486,013 | 864,537 | 486,586 | 0.563 | 1.0012 | 864,537 | 486,582 |
| 1MB | 991,566 | 1,763,297 | 992,139 | 0.563 | 1.0006 | 1,763,297 | 992,135 |
| 2MB | 1,986,897 | 3,532,773 | 1,987,470 | 0.563 | 1.0003 | 3,532,773 | 1,987,466 |
| 3MB | 2,954,145 | 5,252,325 | 2,954,718 | 0.563 | 1.0002 | 5,252,325 | 2,954,714 |
| 4.5MB | 4,688,996 | 8,336,505 | 4,689,569 | 0.563 | 1.0001 | 8,336,505 | 4,689,565 |

新版每行是 545 字节的 `body` 加原始字节外 28 字节的 `image`。旧版是两层 base64（约 1.78 倍）。35 个任务使 `ai_payloads` 关系总大小增加：旧版 104,824,832 字节，新版 59,023,360 字节，两轮相同。

PostgreSQL 耗时中位数（毫秒）：

| 图片 | 入队 旧 / 新 | 派发 旧 / 新 | 其中预读 旧 / 新 |
| --- | ---: | ---: | ---: |
| 50KB | 4.2 / 3.2 | 2.7 / 2.4 | 0.8 / 0.7 |
| 200KB | 8.0 / 3.8 | 3.9 / 3.6 | 1.9 / 1.7 |
| 500KB | 16.0 / 5.0 | 6.6 / 5.3 | 4.3 / 3.3 |
| 1MB | 30.9 / 8.0 | 10.0 / 8.4 | 8.1 / 6.0 |
| 2MB | 66.7 / 14.9 | 17.9 / 14.1 | 15.4 / 11.9 |
| 3MB | 115.7 / 26.2 | 25.2 / 20.0 | 23.1 / 17.6 |
| 4.5MB | 220.4 / 50.1 | 40.2 / 31.1 | 37.6 / 28.4 |

SQLite 每版一轮、每图 3 次，4.5MB 入队 43.2 / 15.4 毫秒，派发 31.7 / 18.2 毫秒，完整数据见 `results/timing-sqlite-*.json`。

峰值内存（MiB，PostgreSQL）：

| 图片 | 入队堆峰值 旧 / 新 | 派发堆峰值 旧 / 新 | 入队 RSS 增量 旧 / 新 | 派发 RSS 增量 旧 / 新 |
| --- | ---: | ---: | ---: | ---: |
| 50KB | 0.36 / 0.15 | 0.53 / 0.49 | 0.02 / 0.00 | 1.30 / 1.23 |
| 200KB | 1.31 / 0.57 | 1.92 / 1.78 | 0.66 / 0.30 | 2.56 / 2.73 |
| 500KB | 3.13 / 1.39 | 4.59 / 4.23 | 0.86 / 0.47 | 5.28 / 3.92 |
| 1MB | 6.34 / 2.84 | 9.31 / 8.57 | 8.52 / 2.02 | 13.58 / 10.39 |
| 2MB | 12.67 / 5.69 | 18.59 / 17.11 | 21.23 / 5.62 | 32.08 / 22.16 |
| 3MB | 18.82 / 8.45 | 27.61 / 25.42 | 31.52 / 6.64 | 43.94 / 37.09 |
| 4.5MB | 29.85 / 13.42 | 43.78 / 40.31 | 49.88 / 10.50 | 70.97 / 58.06 |

派发仍要还原 base64 载荷供 `build_request` 使用，所以派发内存降幅小于入队。RSS 增量是单次采样，小图受分配器粒度影响。汇总由 [`summarize.py`](summarize.py) 生成，见 [summary.json](summary.json) 和 [summary.md](summary.md)。各文件校验值见 [SHA256SUMS](SHA256SUMS)。

## 复跑

从包含两个提交和本归档的仓库运行。`PYTHON` 指向装好锁定依赖的解释器（在任一检出的 `backend` 下执行 `uv sync --frozen`），`PGBIN` 指向含 `initdb`、`pg_ctl` 和 `postgres` 的目录。输出目录须为新目录；脚本依次运行两个副本在两种数据库上的全量测试、全部测量和 `compat.py`，任一失败时退出码非零。

```bash
REPO="$(git rev-parse --show-toplevel)"
EVIDENCE="$REPO/docs/performance/evidence-recognition-jpeg-storage"
export PYTHON="$REPO/backend/.venv/bin/python"
export PGBIN=/absolute/path/to/postgresql/bin
bash "$EVIDENCE/run.sh" "$(mktemp -d)/run"
```

本归档的原始输出来自上述同一命令（输出到会话临时目录），2026-12-01 20:58–21:06（CST），用时 8 分钟。`src/`、`tmp/` 和图片文件未归档：源码由两个 SHA 还原，图片由固定种子重新生成并按 manifest 校验。
