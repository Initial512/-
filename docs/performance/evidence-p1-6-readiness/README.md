# P1-6 `/health/ready` SQL 次数与故障回归证据

## 版本

| 角色 | SHA |
|---|---|
| 基线（master） | `6dc806c6c590b93448c7a9d8016e59592a2d9228` |
| 早期候选（已被取代） | `cbdc626618506e77389e13d61d64fc83e142b6c5`、`6baab1f32bdc97cde08142284cb4419593671ad8`、`51c828614b8c0678a25287955afb240c001ced4d`、`e35f1612feca1baa53f0b80a29b77f7010c2e6ca`、`35f082256afb358a246e9b030423772f85f37bee`、`d42fce46977ed903f545b2bea171722400e3b3d4` |
| 候选代码（本归档的测量与回归对象） | `ddf06e476ae2136ba01a6abf2bc43b9ea79d90c3` |

本目录中的脚本与结果由其后的纯文档提交更新。那个提交只改 `docs/`，后端代码与 `ddf06e4` 相同。

## 环境

见 `results/environment.txt`：

| 项 | 版本 |
|---|---|
| 系统 | macOS 27.2.1 arm64 |
| PostgreSQL | 17.4 |
| Python | 3.12.14 |
| SQLAlchemy | 2.0.40 |
| psycopg | 3.2.6 |
| FastAPI | 0.115.12 |
| httpx | 0.28.1 |

PostgreSQL 是一次性本地集群。它只开 Unix 套接字（`-h ''`），不监听 TCP，信任认证只给本地临时用户。两个空库分别用基线和候选代码执行 `alembic upgrade head`，结果都是 `alembic_version = ['0020']`。全程用合成凭据、`PROVIDER=mock` 和 `ALLOW_REAL_AI=false`，不连生产库。

## 复现

在仓库干净检出中执行：

```bash
cd docs/performance/evidence-p1-6-readiness
PGBIN=<含 initdb、pg_ctl、postgres 的目录> \
PYTHON=<装好后端依赖的 python> \
CAND=ddf06e476ae2136ba01a6abf2bc43b9ea79d90c3 \
./run.sh
```

- `BASE` 默认是上表的基线 SHA。`run.sh` 会把两个 SHA 都解析成完整提交。
- 不带参数时，输出写到新建的 `reruns/<UTC 时间>-<CAND 前 12 位>/`。该目录已被 Git 忽略。
- 也可以给一个新目录作参数，缺少的父目录会自动建立。
- 下列情况一律以退出码 `2` 拒绝，且不写任何文件，所以复跑不会覆盖归档结果：
  - 目标已存在。
  - 目标是 `results/` 本身，或落在它下面。判断用的是目录身份，不是字符串。
    - 脚本先找出目标路径中已存在的最深一层，用 `cd -P` 按内核的方式解析成物理路径。软链接后面的 `..` 也按内核方式处理。
    - 然后沿这条物理路径的每一级父目录，用 bash 的 `-ef`（比较设备号和 inode）和 `results/` 对比。
    - 检查和实际写入用的是同一个物理路径，即上面解析出的已存在部分加上尚不存在的尾部。
    - 所以下面几种都会被认出来：
      - 大小写别名，例如 macOS 默认文件系统上的 `ReSuLtS/new/deep`；
      - 经软链接指过去的路径；
      - 指向归档的软链接后面再接 `../results/new/deep`，即使软链接旁边恰好有一个同名的 `results` 目录；
      - 父目录还不存在的路径。
  - 目标尚不存在的部分含有 `.` 或 `..`。
  - 目标路径中某个已存在的父级不是目录。
  - 检出里缺少 `results/` 目录。
- 其他错误以别的非 0 码退出，例如缺少 `PGBIN`、`PYTHON` 或 `CAND`，SHA 无效，或运行失败。
- 输出包括 `base.json`、`cand.json`、`environment.txt`。末尾会打印汇总和输出路径。

`run.sh` 的步骤：

1. 用 `git archive` 把两个 SHA 的 `backend/` 导出到临时目录，不改动工作区。
2. 初始化临时集群，建 `p16_base` 和 `p16_cand` 两个库，对这两个库设 `log_statement='all'`。
3. 两个库分别迁移到 0020，并核对版本。
4. 分别运行 `measure_ready.py`。
5. 停库并删除临时目录。

测量走真实 `/health/ready` 路由，用 httpx `ASGITransport` 调用，走生产分支。做法与专项测试相同：用 `environment=test` 创建应用，再把配置切到 `production`，并装好 vault。

`results/` 是归档。它只在有意更新归档时，由人工从某次复跑目录复制过来，并单独提交。

## 测量阶段

| 阶段 | 做法 |
|---|---|
| 冷启动 | 新进程第 1 次探针 |
| 连续 | 紧接着串行 10 次 |
| 缓存到期后并发 | 候选：把 readiness 时钟拨过 TTL，再用 `asyncio.gather` 同时发 16 次。基线没有缓存，直接同时发 16 次 |

## 统计口径

- **应用 SQL**：应用引擎上 SQLAlchemy `before_cursor_execute` 事件的次数。不含连接池 pre-ping、方言初始化和驱动内部查询。
- **库端语句**：PostgreSQL `log_statement=all` 中带 `db=<测量库>` 前缀的 `LOG` 条目。简单协议（`statement:`）和扩展协议（`execute <name>:`）都计入，所以带参数的驱动类型查询也算在内。多行语句按一条计。
- 库端语句分四类：
  - `app`：与本阶段的应用 SQL 文本相同。
  - `transaction`：只含 `BEGIN`、`COMMIT`、`ROLLBACK`。psycopg 在第一条语句前隐式发 `BEGIN`，连接归还时 SQLAlchemy 发 `ROLLBACK`，所以每次探针固定 2 条。冷启动另多 2 条，来自方言初始化。
  - `pool_ping`：`;`，是 `pool_pre_ping` 复用旧连接时发的。新建连接不发，所以冷启动是 0。并发阶段的数量取决于池里有几条可复用连接。
  - `driver_dialect`：首次建连时的方言初始化和驱动类型查询，共 7 条：
    - `show standard_conforming_strings`
    - `select pg_catalog.version()`
    - `select current_schema()`
    - `show transaction isolation level`
    - psycopg `TypeInfo` 的 `pg_type` 类型查询
    - 包住类型查询的 `SAVEPOINT "_pg3_1"` 和 `RELEASE "_pg3_1"`。这两条归在本类，不归 `transaction`。
- `server_excluding_transaction` = 库端语句总数 − `transaction` 类。它包含驱动类型查询。

## 结果

原始数据在 `results/base.json` 和 `results/cand.json`。

| 阶段 | 探针 | 应用 SQL（基线→候选） | 库端合计（基线→候选） | 库端不含事务（基线→候选） |
|---|---|---|---|---|
| 冷启动 | 1 | 18 → 18 | 29 → 29 | 25 → 25 |
| 连续 | 10 | 180 → 10 | 210 → 40 | 190 → 20 |
| 缓存到期后并发 | 16 | 288 → 33 | 322 → 69 | 290 → 37 |

两边每次探针都返回 200 和 `{"status":"ok"}`。

- 候选每次探针 1 条应用 SQL，即 `SELECT version_num FROM alembic_version`。
- 冷启动和 TTL（15 秒）到期时，另加 17 条结构检查，合计 18 条。
- 并发的 33 条 = 16 条版本检查 + 1 套 17 条结构检查，表示同一进程只刷新了一次。
- 并发阶段的 `pool_ping` 会随连接复用情况浮动：本归档的候选是 4，各次复跑见过 2 到 4。所以该阶段的库端合计不是逐字节可复现的，应用 SQL 不受影响。
- 报告写的 15 条是旧基线。0020 上实测每次 18 条。

## 故障回归

以下测试都在 `backend/tests/test_readiness.py`，用可控时钟。

| 故障 | 何时发现 | 返回 | 测试 |
|---|---|---|---|
| 断库 | 立即 | 503 `server` | `test_database_outage_detected_immediately_and_recovers` |
| 断库且 vault 缺失 | 立即 | 503 `server`，先取连接 | `test_connection_outage_wins_over_missing_vault` |
| 只有 vault 缺失 | 立即 | 503 `sync_unavailable` | 同上，以及 `test_vault_missing_detected_immediately_and_recovers` |
| 版本错（`0019`、空、多行、`0021`） | 立即 | 503 `schema_not_ready` | `test_revision_mismatch_detected_immediately_and_recovers` |
| 冷启动时 0020 必需列缺失 | 立即 | 503 `server` | `test_schema_fault_on_cold_start_detected_immediately` |
| 运行中表或列缺失（`photo_quotas`、`health_sync_heads`、`content_kid`、`photo_receipt`） | 最晚 TTL（15 秒）到期 | 503 `server` | `test_schema_fault_detected_by_ttl_expiry_and_recovers` |
| 刷新者跑完最后一条结构 SQL 后、退出连接前被断开（真实 PostgreSQL，`pg_terminate_backend`） | 立即 | 见下方说明 1 | `test_refresh_connection_exit_failure_fails_leader_and_waiters` |
| 刷新进行中，另一探针失败并清缓存 | 不写回旧结果 | 恢复后首个探针跑满 18 条。必需列缺失时返回 503 `server` | `test_refresh_started_before_failure_does_not_publish` |
| 旧刷新跑完第一条结构 SQL 后暂停，另一探针返回 503 `schema_not_ready`，恢复 `0020` 后旧刷新仍暂停时，又来 5 个恢复探针（SQLite 和 PostgreSQL） | 不并行刷新 | 见下方说明 2 | `test_recovery_refresh_waits_for_stale_refresh` |
| 默认连接池（5+10，等待 30 秒）：13 个槽被其他连接占用，旧刷新占第 14 个，3 个恢复探针在等旧刷新，此时发起无效登录（真实 PostgreSQL） | 不占最后一个槽 | 见下方说明 3 | `test_recovery_wait_leaves_pool_slot_for_requests` |
| 旧刷新暂停期间，版本错误使缓存失效；恢复 `0020` 后，首个恢复探针在归还验证连接时失败（它的 DBAPI 连接被关闭），之后又来 3 个探针（SQLite 和 PostgreSQL） | 不丢失对旧刷新的等待 | 见下方说明 4 | `test_failed_recovery_return_keeps_waiting_for_stale_refresh` |
| 同上，但 3 个后续探针在中间轮次的失败清理完成前登记；另一变体中，还有一个探针在中间轮次退出前再次使缓存失效（SQLite 和 PostgreSQL） | 仍等最早的结构检查 | 见下方说明 5 | `test_probes_joining_during_failed_cleanup_wait_for_earliest_refresh[plain]`、`[reinvalidated]` |
| 旧刷新暂停在结构检查中；第二个恢复探针在第一个失败轮次清理前登记，并在第一个失败轮次结束后，也因归还验证连接失败（SQLite 和 PostgreSQL） | 仍等旧刷新 | 见下方说明 6 | `test_two_failed_middle_rounds_keep_waiting_for_stale_refresh` |
| 刷新者在结构检查中失败 | 立即 | 刷新者和等待者都返回 503 `server`，下次跑满 18 条 | `test_concurrent_refresh_is_merged[True]` |
| 任一故障修好 | 下一次探针 | 200，并跑完整结构检查 | 以上各项 |

说明 1（刷新者在退出连接前被断开）：

- 刷新者和同批 5 个等待者都返回 503 `server`。
- 等待者不重试。
- 恢复后的首个探针跑满 18 条。

说明 2（旧刷新暂停期间来了恢复探针）：

- 旧刷新暂停期间，恢复刷新不发结构 SQL。
- 旧刷新结束后没有留下缓存。这时再来的探针会等恢复刷新，不会直接读缓存。
- 两轮结构检查严格先后执行，各 17 条。
- 恢复探针只合并执行一套新的 17 条。
- 每个探针各查一次版本，共 8 次。

说明 3（默认连接池，恢复探针等待期间来了业务请求）：

- 恢复探针做完连接、vault 和版本检查后，先归还连接，再等旧刷新结束。
- 等待期间连接池里用掉 14 个槽，第 15 个留给业务请求。
- 3 个恢复探针都能借到连接查版本，然后合并成一个刷新。
- 无效测试凭据的 `/v1/auth/login` 立即返回 401 `auth`，用时约 0 秒。
- 旧刷新结束后，合并出的刷新者重新借一个连接，执行一套 17 条结构 SQL。连接正常退出后，它才发布缓存并唤醒等待者。
- 用 `945f0e0` 的代码跑同一个场景时，恢复刷新者在等待期间一直占着第 15 个槽。结果登录等满 30 秒才返回 503 `server`，只有 1 个恢复探针进来，用掉 15 个槽。见 `results/tests-reproduce-on-945f0e0.txt`。

说明 4（首个恢复探针在归还验证连接时失败）：

- 失败的探针立即返回 503 `server`。此时旧刷新仍在暂停。
- 失败的刷新者还没开始等，就把“正在刷新”的位置交还给旧刷新。所以后来的探针仍然要等旧刷新。
- 在旧刷新结束前，后来的探针不执行结构 SQL，也不占用连接。连接池里只有旧刷新占着 1 个连接。
- 旧刷新结束后不写回缓存。此时再来的探针也要等新刷新，不会直接读缓存。
- 后来的探针合并执行一套新的 17 条结构 SQL。新刷新者的连接正常退出前，没有探针被唤醒。
- 每个探针各查一次版本，共 7 次。
- 结束时连接池占用为 0。
- 用 `89007eb` 的代码跑同一个场景时，失败的刷新者把等待关系一起清掉了。后来的探针马上并行跑完了 17 条结构 SQL。见 `results/tests-reproduce-on-89007eb.txt`。

说明 5（后续探针在中间轮次的失败清理完成前登记）：

- 测试在中间轮次已经使缓存失效、但还没交还“正在刷新”位置的那一刻，让 3 个后续探针登记。它们于是成为新一轮，前一轮指向失败的中间轮次。
- 失败的中间探针及时返回 503 `server`。`reinvalidated` 变体中，再次使缓存失效的探针返回 503 `schema_not_ready`。
- 新一轮会沿着“前一轮”逐个等下去，直到最早那一轮结构检查结束。失败的中间轮次还没开始等，所以仍指向旧刷新。
- 等待期间，后续探针已归还连接，也不发结构 SQL。连接池里只有旧刷新占着 1 个连接。
- 旧结果不写回。后续探针只合并执行一套 17 条结构 SQL，连接正常退出后才发布缓存。
- 用 `6dcefb1` 的代码跑这个场景时，新一轮只等了失败的中间轮次，于是在旧刷新还没结束时就跑了 17 条结构 SQL。两个变体在两种数据库上都失败。见 `results/tests-reproduce-on-6dcefb1.txt`。

说明 6（两个失败的中间轮次）：

- 第二个失败轮次的直接前一轮，也就是第一个失败轮次，在它失败时已经结束了。
- 清理时沿整条前驱链往回查，跳过已结束的轮次，把“正在刷新”的位置交给最近一个仍在运行的轮次，这里就是旧刷新。整条链都结束后，才移除刷新记录。
- 两个失败探针都在旧刷新仍暂停时及时返回 503 `server`。
- 之后的 3 个探针仍等旧刷新结束。等待期间它们已归还连接，也不发结构 SQL，连接池里只有旧刷新占着 1 个连接。
- 旧结果不写回。后续探针只合并执行一套 17 条结构 SQL，连接正常退出后才发布缓存。
- 每个探针各查一次版本，共 8 次。结束时连接池占用为 0。
- 用 `f32a35a` 的代码跑这个场景时，第二个失败轮次只看了直接前一轮。前一轮已结束，于是刷新记录被移除，之后的探针在旧刷新还没结束时就跑了 17 条结构 SQL。两种数据库都失败。见 `results/tests-reproduce-on-f32a35a.txt`。

### 测试结果

| 文件 | 内容 |
|---|---|
| `results/tests-readiness-postgresql.txt` | 专项测试，25 通过 |
| `results/tests-readiness-sqlite.txt` | 专项测试，23 通过，2 跳过（断连和默认连接池两项只能在 PostgreSQL 上跑） |
| `results/default-pool-postgresql.txt` | 默认连接池场景的实测输出 |
| `results/tests-full-summary.txt` | 全量回归。PostgreSQL 578 通过，0 跳过。SQLite 540 通过，38 跳过，都是只能在 PostgreSQL 上跑的用例 |
| `results/tests-reproduce-on-f32a35a.txt` | 用 `f32a35a` 的应用代码跑说明 6 的场景。两种数据库都失败 |
| `results/tests-reproduce-on-6dcefb1.txt` | 用 `6dcefb1` 的应用代码跑说明 5 的场景。两个变体在两种数据库上都失败 |
| `results/run-sh-link-dotdot.txt` | `f1e5dca` 的 `run.sh` 在“软链接 + `../results/new/deep`”加同名诱饵目录时，把结果写进了归档。修复后以 2 拒绝 |
| `results/tests-reproduce-on-89007eb.txt` | 用 `89007eb` 的应用代码跑说明 4 的场景。两种数据库都失败，原因是恢复刷新并行跑了一轮 |
| `results/tests-reproduce-on-945f0e0.txt` | 用 `945f0e0` 的应用代码跑默认连接池场景。登录 30 秒后返回 503 `server` |
| `results/tests-reproduce-on-cbdc626.txt` | 用 `cbdc626` 的应用代码跑当时新增的测试。PostgreSQL 4 项失败，SQLite 3 项失败 |
| `results/tests-reproduce-on-41115d6.txt` | 用 `41115d6` 的应用代码跑 `test_recovery_refresh_waits_for_stale_refresh`。两种数据库都失败，原因是恢复刷新并行发出了第二轮结构 SQL |

### 干净检出复跑

本轮只改了应用代码，`run.sh` 与 `395b322` 完全相同，没有再做干净检出。本轮在工作树上的验证结果如下：

- 守卫矩阵 22 种写法全部以 2 退出。
- “软链接 + `../results/new/deep`”加同名诱饵目录，也以 2 退出。
- 默认命令以 0 结束，结果写进新目录 `reruns/20261201T090041Z-ddf06e476ae2/`。

最近一次干净检出的记录在 `verification/clean-rerun-395b322.txt`。做法是在 `395b322f134a6cb0c8be85d5f0162cb0b6ae1d22` 的干净检出里照上文命令直接复跑。检出位于大小写不敏感的 APFS 上，`results` 和 `ReSuLtS` 是同一个 inode。结果如下：

- 指向归档的软链接接 `../results/new/deep` 时，退出码是 2，归档没有新增文件。软链接旁边放了同名诱饵目录 `results`。
- 22 种目标写法全部以 2 退出，包括大小写别名、普通软链接、软链接接 `..`、父目录不存在、已存在的目录、非目录父级和悬空软链接。
- `results/` 下 13 个文件的 SHA-256 和文件清单在复跑前后完全一致。
- 默认命令以 0 结束，结果写进被忽略的新目录 `reruns/20261201T084801Z-d42fce46977e/`。
- 复跑得到的 `base.json` 和 `cand.json` 与归档逐字节一致。

上一轮记录是 `verification/clean-rerun-f1e5dca.txt`。做法是在 `f1e5dca3154158091e420c1b0ebd262bda2e62eb` 的干净检出里照当时的命令直接复跑，候选是 `35f0822`。检出位于大小写不敏感的 APFS 上，`results` 和 `ReSuLtS` 是同一个 inode。结果如下：

- `./run.sh ReSuLtS/new/deep` 以退出码 2 退出，`results/new` 没有被建出来。
- 17 种目标写法全部以 2 退出，包括大小写别名、软链接、父目录不存在、`..`、已存在的目录、非目录父级和悬空软链接。
- `results/` 下 11 个文件的 SHA-256 和文件清单在复跑前后完全一致。
- 默认命令以 0 结束，结果写进被忽略的新目录 `reruns/20261201T081628Z-35f082256afb/`。
- 复跑得到的 `base.json` 和 `cand.json` 与归档逐字节一致。

更早一轮的记录是 `verification/clean-rerun-273ad68.txt`。做法是在 `273ad6813f83feaedc6572eb67842a8e352b7f3c` 的干净检出里照当时的命令直接复跑，候选是 `e35f161`，结果如下：

- `run.sh` 检出后的权限是 `-rwxr-xr-x`。
- 写 `results` 和 `results/new/deep`（父目录不存在）都被拒绝，退出码 2。
- `results/` 下 10 个文件的 SHA-256 在复跑前后一致。
- 复跑得到的 `base.json` 与归档逐字节一致。
- 复跑得到的 `cand.json` 只在并发阶段的 `pool_ping` 上不同（3→2）。应用 SQL 全部一致。

上一轮的记录是 `verification/clean-rerun-52f7f04.txt`，对应 `52f7f04a5c2a729fb31b44dc496a084a7bc99893` 及当时的候选 `51c8286`。结果如下：

- `run.sh` 检出后的权限是 `-rwxr-xr-x`。
- 对 `results` 的写入被拒绝，退出码 2。
- `results/` 下所有文件的 SHA-256 在复跑前后一致。
- 复跑得到的 `base.json` 与归档逐字节一致。
- 复跑得到的 `cand.json` 只在并发阶段的 `pool_ping` 上不同（2→4）。应用 SQL 全部一致。

### 专项测试命令

在 `backend/` 下执行：

```bash
# SQLite
env -u QINGSHI_AUTH_TEST_DATABASE python -m pytest -v -p no:cacheprovider tests/test_readiness.py
# 隔离 PostgreSQL
QINGSHI_AUTH_TEST_DATABASE='postgresql+psycopg://p16@/p16_tests?host=<socket_dir>&port=5432' \
  python -m pytest -v -p no:cacheprovider tests/test_readiness.py
# 全量
python -m pytest -q -p no:cacheprovider -rs tests
```
