# P1-2 / P1-8 API 入口限额与数据库连接池

## 版本

- 基线 `cb95be8e30ca6678a5901883f1dc15eeee514545`。
- 候选代码 `41144f64f1b86e6744d8c445c3fa64117deaad21`（分支 `codex/api-admission-capacity`）。`results/` 下的 JSON、汇总和测试记录都来自这一版，原样保留。
- 后续代码 `eb6b317adccca8e670106b10540a3b88b91cc806`：Compose 的 API 服务传入四个变量；只在 SQLAlchemy 为该 URL 选用 `QueuePool` 时传池大小，`sqlite://` 和 `sqlite:///:memory:` 恢复启动。文件型 SQLite 和 PostgreSQL 的路径与 `41144f6` 相同，所以测量结果不受影响；该版的干净检出复跑记录在 `verification/`。
- 本目录的测量脚本、原始结果和本文由文档提交加入，不改代码。`results/environment.txt` 的 `harness` 行记录运行时的 HEAD 和 `measure_admission.py` 的 SHA-256，提交的脚本与该哈希一致。

## 配置变更

生产变更在 [API 入口](../../../backend/app/main.py) 和 [配置](../../../backend/app/config.py)。

| 环境变量 | 改前 | 改后默认 | 允许范围 | 作用 |
| --- | --- | --- | --- | --- |
| `PEER_BODY_CONCURRENCY` | 固定 8 | 32 | 1–64 | 同一出口地址的带请求体在途请求 |
| `PREAUTH_CONCURRENCY` | 固定 8 | 32 | 1–32 | 托管食谱、识别、照片、快照和取消请求读取请求体前的全进程鉴权 |
| `DB_POOL_SIZE` | SQLAlchemy 默认 5 | 10 | 1–20 | API 常驻连接 |
| `DB_MAX_OVERFLOW` | SQLAlchemy 默认 10 | 10 | 0–20 | API 临时连接 |

不变项：取连接最长等待 30 秒、`pool_pre_ping`、429 的 `Retry-After: 5`、托管食谱每账号 1 个在途请求、请求体 7 MiB 与照片分块上限、读取请求体前的鉴权和读取后的会话复核顺序、Uvicorn 可信代理参数、照片和识别的全局槽位。直接构造 `RequestLimits` 时两项入口上限仍默认 8，`create_app` 总是传入配置值。内存 SQLite（`sqlite://`、`sqlite:///:memory:`）用 SQLAlchemy 的单连接池，不接受池大小，`create_app` 不传这两项。

[Compose](../../../backend/compose.yaml) 只给 API 服务加了这四个变量，未设置时取 `32 / 32 / 10 / 10`，与代码默认一致。Worker 和维护服务的环境不变。[`verify_compose.sh`](verify_compose.sh) 对根 Compose、香港覆盖和香港发布覆盖三种组合各跑两次 `docker compose --env-file ... config --format json`：一次用 `backend/.env.example`，一次另设 `48 / 16 / 12 / 6`。脚本检查 API 的四个值，并确认去掉这四个键后，解析出的 JSON 结构与映射前的 `466eab0` 完全相同，包括 `--proxy-headers --forwarded-allow-ips=172.30.47.1` 和 `172.30.47.0/24` 网桥。

## 测量方法

- macOS 27.2.1 arm64（Apple M6，12 核），Python 3.12.16，FastAPI 0.115.12，Starlette 0.46.2，Uvicorn 0.34.2，SQLAlchemy 2.0.40，psycopg 3.2.6。
- PostgreSQL 17.12 隔离实例，只开私有目录 Unix socket（`listen_addresses=''`），每个变体独立数据库并迁移到 `0020`。`PROVIDER=mock`，无 Worker，无供应商调用。
- [`measure_admission.py`](measure_admission.py) 在同一进程内用 Uvicorn 监听 `127.0.0.1`，只信任 `127.0.0.1` 发来的 `X-Forwarded-For`，与生产只信任 Caddy 网关相同。请求经真实 HTTP、真实中间件、真实路由和真实连接池。
- 320 个合成账号各自从不同 TEST-NET-3 地址注册并同意同步，不占用被测出口。
- 每轮先建好全部 TCP 连接，再连续写出预编码请求，让请求同时到达。每个场景先跑 1 轮预热并丢弃，再测 5 轮。客户端和服务端在同一进程，延迟包含客户端开销，只用于同机变体之间比较。
- 场景：
  - `pull same`：N 个不同账号从同一出口各发 1 个 `POST /v1/sync/pull`。
  - `pull slow`：同一出口先有 8 个尚未传完请求体的上传占着位置，再来 N 个普通请求。
  - `pull spread`：每 8 个请求一个出口，基线入口限额不起作用，只看连接池。
  - `recipe same` / `recipe spread`：托管食谱 `POST /v1/ai/recipe-recommendations`，每个请求换一个账号。
- 统计：延迟为客户端从写出请求到连接关闭，5 轮合并后取最近秩 p50 / p95 / max。连接池等待只统计进入时池已满的取连接（一次请求可能取多次），合并后取最近秩。`out` 为池内同时借出最大值。线程池每 1 ms 采样一次 AnyIO 默认 40 个线程的占用和排队。PostgreSQL 每 2 ms 采样 `pg_stat_activity` 中本库客户端连接数、`active` 数和锁等待数。拒绝来源由脚本包住 `RequestLimits.admit` 记录第一个已满的桶。
- 原始逐请求结果在 `results/<变体>.json`，汇总在 [`results/summary.txt`](results/summary.txt)，环境在 [`results/environment.txt`](results/environment.txt)。

## 改前改后

成功数 / 总请求数为 5 轮合计。p95 只算成功请求。6 个变体全部场景没有 503，所有 429 都带 `Retry-After: 5`。

### 同出口普通请求

| 并发 | 改前成功 | 改前拒绝来源 | 改后成功 | 改后拒绝来源 | 改后成功 p95 ms |
| ---: | ---: | --- | ---: | --- | ---: |
| 8 | 40/40 | — | 40/40 | — | 14.6 |
| 16 | 40/80 | 出口 40 | 80/80 | — | 26.4 |
| 32 | 40/160 | 出口 120 | 160/160 | — | 67.4 |
| 64 | 40/320 | 出口 280 | 169/320 | 出口 151 | 70.6 |

### 同出口有 8 个慢上传时的普通请求

| 并发 | 改前成功 | 改后成功 | 改后成功 p95 ms |
| ---: | ---: | ---: | ---: |
| 8 | 0/40 | 40/40 | 13.0 |
| 16 | 0/80 | 80/80 | 29.6 |
| 32 | 0/160 | 120/160 | 61.5 |

8 个慢上传在改前占满整个出口。改后每轮成功 24 个，等于 32 减去 8。慢上传本身两边都是 40/40 成功。

### 托管食谱

| 场景 | 并发 | 改前成功 | 改前拒绝来源 | 改后成功 | 改后拒绝来源 | 改后成功 p95 ms |
| --- | ---: | ---: | --- | ---: | --- | ---: |
| 同出口 | 16 | 40/80 | 出口 40 | 80/80 | — | 94.9 |
| 同出口 | 32 | 40/160 | 出口 120 | 160/160 | — | 124.3 |
| 同出口 | 64 | 40/320 | 出口 280 | 160/320 | 出口 160 | 131.2 |
| 每 8 个一个出口 | 16 | 41/80 | 鉴权前 39 | 80/80 | — | 73.0 |
| 每 8 个一个出口 | 32 | 48/160 | 鉴权前 112 | 160/160 | — | 118.0 |
| 每 8 个一个出口 | 64 | 62/320 | 鉴权前 258 | 239/320 | 鉴权前 81 | 205.5 |

改前分散出口时拒绝来自全进程鉴权前 8 并发，不是出口限额。食谱建任务在全局控制行锁上串行，成功数增加后延迟随排队变长，锁等待最多 19 个。

## 连接池变体

`pull spread` 下四种连接池对照，入口限额都不起作用。

| 并发 | 连接池 | 池满等待次数 | 等待 p95 / max ms | 借出最大 | PG 连接 | 线程占用 / 排队 | 成功 p95 ms |
| ---: | --- | ---: | --- | ---: | ---: | --- | ---: |
| 64 | 基线 5+10 | 405 | 39.9 / 80.7 | 15 | 15 | 40 / 24 | 94.3 |
| 64 | 候选 5+10 | 394 | 37.3 / 60.4 | 15 | 15 | 40 / 24 | 101.0 |
| 64 | 候选 10+10 | 340 | 22.4 / 48.2 | 20 | 20 | 40 / 24 | 89.1 |
| 64 | 候选 20+20 | 0 | — | 40 | 40 | 40 / 24 | 98.7 |
| 128 | 基线 5+10 | 862 | 36.9 / 85.8 | 15 | 15 | 40 / 84 | 159.8 |
| 128 | 候选 5+10 | 857 | 36.2 / 97.3 | 15 | 15 | 40 / 88 | 150.3 |
| 128 | 候选 10+10 | 651 | 26.5 / 54.4 | 20 | 20 | 40 / 86 | 172.2 |
| 128 | 候选 20+20 | 0 | — | 40 | 40 | 40 / 88 | 168.4 |

- 40 个请求线程满后，多出的请求在线程池排队。连接池越大，等待从连接池移到线程池，端到端 p95 在各变体间相差不超过轮间波动（同配置基线与 `cand-legacy` 的 128 并发 p95 为 159.8 与 193.5 ms）。
- 10+10 把池满等待的 p95 和最大值压低，PG 连接 20 个。20+20 消除池等待，但 PG 连接翻倍到 40，食谱 64 并发时锁等待从 19 增至 39，成功中位数从 146.2 升到 174.3 ms。
- 最长池等待 107.7 ms，离 30 秒取连接超时很远，所以不改超时。

## 默认值和上限的依据

- 出口 32：同出口 32 并发全部成功，成功 p95 67.4 ms，无 503。上限 64：同出口 64 并发在 `cand-peer64` 下 320/320 成功，p95 90.7 ms，这是吞吐测试里的最大实测值。
- 内存只按上限推算，没有实测。单个出口在途请求的请求体合计最多为在途数 × 7 MiB：32 个是 224 MiB，64 个是 448 MiB。API 容器内存上限 512 MiB，此外还有 JSON 解析和进程本身的占用。本次吞吐测试的请求体很小（同步拉取 73 字节，食谱 233 字节），没有测量容器峰值内存。所以大请求体并发下 32 或 64 是否会超出容器内存，尚未验证，需要单独测量。
- 鉴权前 32：与出口默认相同，单个出口用满份额时不会被鉴权前计数先拒绝。上限 32 让读取请求体前的鉴权最多占 40 个请求线程中的 32 个。
- 连接池 10+10，各自上限 20：两者之和不超过 40 个请求线程，超过的连接没有线程使用。生产 `postgres:17.4` 容器未改 `max_connections`（默认 100），内存上限 768 MiB；API 20 个连接加 Worker 和维护服务的连接仍在其内。
- `cand-legacy` 用候选代码配置回 8 / 8 / 5+10。出口拒绝数与基线逐项相同，鉴权前拒绝数每场景相差不超过 3 个（取决于鉴权结束的先后），说明行为变化只来自配置值。

## 代理信任

出口地址取 Uvicorn 可信代理改写后的 `scope["client"]`。生产参数保持 `--proxy-headers --forwarded-allow-ips=172.30.47.1`，Caddy 覆写 `X-Forwarded-For` 并删除 `Forwarded` 和 `X-Real-IP`。

- `--forwarded-allow-ips` 不含 Caddy 时，全站请求都算作 Caddy 一个出口，共用 32 个位置。
- 放宽到不可信来源时，客户端可伪造 `X-Forwarded-For` 换出口，绕过出口限额。
- [代理测试](../../../backend/tests/test_proxy.py) 新增用例：可信代理转发的两个客户端各自计数；不可信来源伪造的转发头仍算在它自己的地址上。

## 单进程计数

所有入口计数（出口、鉴权前、照片和识别全局槽位、托管食谱每账号 1 个）和登录密码槽都在单个 API 进程内存中。当前 Dockerfile 和香港 Compose 都是单个 Uvicorn 进程、单副本，结论只对这种部署成立。改成多 worker 或多副本时，各上限按进程数放大，同一账号可在不同进程各有 1 个在途食谱请求，连接池也按进程数相加。共享限流服务和部署拓扑变更留待单独评估。

## 测试

在 [入口测试](../../../backend/tests/test_api.py)、[代理测试](../../../backend/tests/test_proxy.py)、[食谱入口测试](../../../backend/tests/test_recipe_admission.py) 新增，在 [readiness 测试](../../../backend/tests/test_readiness.py) 把池满用例从固定 13 / 14 / 15 改为按默认池容量推算，仍断言登录短时返回 `401 auth`、recovery 不并行开新一轮。

- 默认值和上下限：文件型 SQLite 或隔离 PostgreSQL（随测试数据库）上池为 `QueuePool` 10+10、30 秒，能执行 `SELECT 1`，中间件收到 32 / 32；越界值被拒，边界值可用。
- 内存 SQLite（`eb6b317` 起）：`sqlite://` 和 `sqlite:///:memory:` 下 `create_app` 能启动，池为 `SingletonThreadPool`，能执行 `SELECT 1`。`41144f6` 上这两项因 `max_overflow` 参数报 `TypeError`。
- 同出口普通请求：4 个账号同出口占满 32 个位置，第 33 个返回 429 和 `Retry-After: 5`，另一个出口照常 200；释放后全部 200，同出口可再次提交。
- 托管食谱：9 个账号同出口同时在途，全部 202，第 10 个请求为已在途账号，返回 429 且未调用建任务；账务计数不变。
- 共享上限与释放：出口上限设为 3，3 个账号占满后第 4 个账号同出口 429，换出口 202；已在途账号换出口仍 429。分别经 3 次未处理异常和 3 次请求体中途断开后，3 个位置能再次同时占满，第 4 个账号再次 429，最后可提交。

`41144f6` 的记录（`results/`）：

| 范围 | 数据库 | 结果 |
| --- | --- | --- |
| 五个指定文件 | SQLite | 124 通过，4 跳过（PostgreSQL 专项） |
| 五个指定文件 | PostgreSQL 17.12 | 128 通过，0 跳过 |
| 新增用例放到基线代码上 | PostgreSQL 17.12 | 9 失败，8 通过（越界值在基线因字段不存在同样被拒） |
| 后端全量 | SQLite | 572 通过，48 跳过 |
| 后端全量 | PostgreSQL 17.12 | 620 通过，0 跳过 |

`eb6b317` 的干净检出复跑（[记录](verification/clean-rerun-a3104bb/summary.txt)，脚本版本 `a3104bb`）：

| 范围 | 数据库 | 结果 |
| --- | --- | --- |
| 五个指定文件 | SQLite | 126 通过，4 跳过（PostgreSQL 专项） |
| 五个指定文件 | PostgreSQL 17.12 | 130 通过，0 跳过 |
| 新增用例放到基线代码上 | PostgreSQL 17.12 | 9 个预期失败全部失败 |
| 后端全量 | SQLite | 574 通过，48 跳过 |
| 后端全量 | PostgreSQL 17.12 | 622 通过，0 跳过 |

同一记录里还有失败路径的退出码：测试失败的候选为 1，启动即失败的候选在两个脚本里都为 1，基线对照不符合预期为 3，输出目录已存在或在 `results/` 内为 2。`results/` 的 14 个文件复跑前后 SHA-256 不变。

基线对照从 `verify_tests.sh` 当前版起只选 9 个必须在基线失败的用例（7 个函数，其中 2 个各有 2 组参数），不再包含基线也会通过的越界值用例。脚本要求 pytest 退出码为 1，且 JUnit 结果里 9 个用例全部为失败，否则退出码 3。

保留的回归：登录短等待（`test_auth.py` 中 `test_login_password_slot_*` 系列）、会话失效（`test_recipe_rechecks_session_after_body` 的登出和过期）、readiness 故障（`test_readiness.py` 全部用例，含默认池用例）。三组在 PostgreSQL 上全部运行并通过；SQLite 跳过的 4 项都是 PostgreSQL 专项，原因见记录。记录见 [SQLite](results/tests-sqlite.txt)、[PostgreSQL](results/tests-postgresql.txt)、[基线复现](results/tests-new-on-base.txt) 和 [全量](results/tests-full-summary.txt)。

## 复现

从干净检出的仓库根目录执行。先按 [后端说明](../../../backend/README.md) 在 `backend/` 运行 `uv sync --frozen`，并用 `--python 3.12` 固定为归档所用的 Python 3.12，得到 `backend/.venv`。`PGBIN` 指向含 `initdb`、`pg_ctl`、`postgres`、`psql` 的 PostgreSQL 17 目录。三个脚本的 Git 文件模式都是 `100755`，可直接执行。

```bash
(cd backend && uv sync --frozen --python 3.12)

PGBIN=<PostgreSQL 17 bin> PYTHON="$PWD/backend/.venv/bin/python" \
CAND=eb6b317adccca8e670106b10540a3b88b91cc806 \
  docs/performance/evidence-p1-2-p1-8-admission/run.sh

PGBIN=<PostgreSQL 17 bin> PYTHON="$PWD/backend/.venv/bin/python" \
CAND=eb6b317adccca8e670106b10540a3b88b91cc806 \
  docs/performance/evidence-p1-2-p1-8-admission/verify_tests.sh <新目录>

DOCKER=<带 compose 插件的 docker> PYTHON=python3 \
AFTER=eb6b317adccca8e670106b10540a3b88b91cc806 \
  docs/performance/evidence-p1-2-p1-8-admission/verify_compose.sh <新目录>
```

复现 `results/` 原始数据时把 `CAND` 换成 `41144f64f1b86e6744d8c445c3fa64117deaad21`。`verify_compose.sh` 的 `<新目录>` 可以是相对当前目录的路径或绝对路径，脚本在切到临时检出前把它转成绝对路径。`3797654` 及更早版本只接受绝对路径：传相对路径时，Compose 在临时检出里找不到生成的 env 文件，返回 1。

| 脚本 | 退出码 |
| --- | --- |
| `run.sh` | 0 全部变体测完；1 某个变体迁移失败、迁移头不是 `0020` 或测量失败，先打印错误日志末尾；2 输出目录已存在、在 `results/` 内或路径不合法，不写任何文件；临时 PostgreSQL 启动失败时为对应命令的非 0 码 |
| `verify_tests.sh` | 0 候选两种数据库都通过且基线按预期失败；1 候选任一数据库未通过（优先于 3）；2 用法错误或输出目录已存在；3 候选通过但基线对照不符合预期 |
| `verify_compose.sh` | 0 全部一致；1 某次 `config` 失败或对照不一致；2 用法错误、找不到 docker 或输出目录已存在 |

`run.sh` 默认写入 `reruns/<UTC 时间>-<候选前 12 位>`（git 忽略）。`BASE` 默认上述基线，`BENCH_ROUNDS` 默认 5。本机 `run.sh` 用时 2–7 分钟，`verify_tests.sh` 约 1 分钟。前两个脚本退出时停止并删除临时 PostgreSQL。延迟受本机负载影响，复跑时比较接收数、拒绝来源、借出最大值和 PG 连接数，延迟只看量级。
