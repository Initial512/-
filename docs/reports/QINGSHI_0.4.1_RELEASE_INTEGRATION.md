# 轻食记 0.4.1 发布集成验收

2026-11-26（Asia/Shanghai）。当前 [最终候选](#2026-11-26-最终发布候选)为 `47b9f5a` 的 vc55 和对应 OCI。以下先保留早期 vc52、vc53 及逐项审核记录。

## Android 候选 APK

- 历史 [qingshiji-0.4.1-vc53-hosted-internal.apk](../../health-ai-app/artifacts/qingshiji-0.4.1-vc53-hosted-internal.apk)，35,910,124 字节，SHA-256 `76348c5ab65744471f97b10ace228560bbba2e00a9ea0a7139e4a0eb1deeff77`。从干净的 `ac48720` 执行一次 `eas build --local --platform android --profile hosted-internal`，包名 `com.aihealth.mvp`，仅 `arm64-v8a`，`verify:apk`、`apksigner` v2、`aapt2` 及 ZIP 检查通过。原证书 SHA-256 与 vc52 相同。覆盖安装与真机证据见 [设备记录](QINGSHI_0.4.1_DEVICE_ACCEPTANCE.md)。
- 历史构建 vc52 如下。

- [qingshiji-0.4.1-vc52-hosted-internal.apk](../../health-ai-app/artifacts/qingshiji-0.4.1-vc52-hosted-internal.apk)，35,908,960 bytes。SHA-256 为 `f2142e7def1fa4de3ecb5beaeb2d9e851e4783e4c39a9202fb0d527fc18c4dac`。
- EAS `hosted-internal --local` 在本机完成 `assembleRelease`，沿用 Expo 保存的发行签名。`apksigner` 验证 APK Signature Scheme v2 有效，单签名证书 SHA-256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`，与 0.4.0 / 51 一致。[本地构建日志](../../health-ai-app/artifacts/qingshiji-0.4.1-vc52-build.log)
- `verify:apk`、`aapt2` 和 ZIP 完整性通过。确认版本为 `0.4.1 / 52`，包名 `com.aihealth.mvp`，仅 `arm64-v8a`，内嵌 `hosted-internal` 及上述提交号，`allowBackup=false`，无 `sharedUserId`。

## PostgreSQL 与同账号恢复

- 隔离 PostgreSQL 17.4 全量后端 430 通过。`0013 → 0014`、重复升级、降级重升及两个迁移点的备份恢复通过。注销专项中，2,000 条终态历史清理耗时 42.156 ms，未申请全局 `ai_control` 锁，另一账号 40 个 Mock AI 任务全部成功。新增索引均命中，发送额度实际执行 2 条 SQL。20/50 条新 Push 分别执行 147/357 条 SQL，两种重放均为 6 条。8 账号并发同步完成 400 条实体。[PostgreSQL 详细实测](QINGSHI_0.4.1_POSTGRESQL.md)
- `f4c5ea1` 的客户端定向回归 29 项通过。补充联通验收用两套设备会话、空白 Node/SQLite 客户端和独立 PostgreSQL `0014`，通过真实本地 HTTPS 恢复同一合成账号。Bootstrap 分页 `50/3`，增量 Pull 分页 `50/2`。两次在后页响应到达后模拟丢失，持久化游标分别停在 `0` 和 `53`。重试后 53 条营养计划、1 条历史餐食及 49 条体重记录全部对齐，游标最终为 `105`。验证了父子引用、历史版本和二次同步幂等性，恢复端零回写。桌面 SQLite 实测 `FULL`、`secure_delete=ON`、`foreign_keys=ON`，外键检查零违规。[联通实测证据](evidence/qingshi-041-postgresql/same-account-recovery.json)

## 真机与香港生产准备

- Redmi K60 已完成 vc52 和 vc53 原签名覆盖安装。每个发行包、独立照片测试及待补测指标均按 [设备记录](QINGSHI_0.4.1_DEVICE_ACCEPTANCE.md) 的证据范围记录。
- 香港 `linux/amd64` OCI 候选已归档，隔离导入验证了运行 UID `10001` 和 Alembic 单头 `0014`。已校验升级及 0.4.0 应用回滚的 Compose 配置。生产批准镜像引用、现场备份及隔离恢复、正式迁移留待获批窗口。此次无香港生产部署、生产数据库迁移、真实 AI 调用、机主健康数据上传或删除、历史 ¥2.20 `unknown` 改动及 Push。[香港候选、备份与回滚手册](../../backend/ops/hk/RELEASE_0.4.1.md)

## 2026-11-26 候选逐项核对

核对依据为仓库根目录《全量代码性能审查_2026-11-25》§E 的批次。开始时本地 master 为 `00f8cd4`，相对本地 origin/master（`9c3cd52`）领先 16 个提交。九个性能提交、`f4c5ea1`、会话 `4f2bd70` 和首页 `00f8cd4` 均在祖先链中。`6edd09e` 仅记录真机验收。检索工作区及 Git 跟踪文件未找到项目 AGENTS.md。保留原审查及工作区既存修改。

下表的客户端旧实现均已进入 vc52；本轮客户端增量为 `ac48720`。服务端结论限候选源码、Mock 与隔离库。香港仍按上次部署记录运行 0.4.0 / 0013。真机仅以既有专用账号访问托管 HTTPS，未登录生产管理面。PG 数据、计划及并发命令见[隔离验收](QINGSHI_0.4.1_POSTGRESQL.md)，手机样本见[设备记录](QINGSHI_0.4.1_DEVICE_ACCEPTANCE.md)。

| 原项 | 原优先级／批次 | 核对结论及实现 | 测试、适用范围及剩余动作 |
|---|---|---|---|
| 1 注销锁 | P0／1 | 已核实。70c9dff，queue.py 分离终态历史清理与在途任务取消。 | 隔离 PG 2,000 墓碑清理 5 SQL、0 次全局锁，另一账号 40/40 完成，账务不变；生产随窗口。 |
| 2 客户端同步 | P1／2 | 已核实。562ca70 的 serializeDirtyRows 按实体分块、条件写回；cloudSync.ts 合并读取。f4c5ea1 处理跨页父子依赖。 | repository/engine 定向回归；桌面 HTTPS 中断重试、最终游标 105、零回声 Push。vc52 跨页恢复有界面证据，手机事务等待待采。 |
| 3 首次清单 | P1／2 | 部分解决。562ca70 的 getSyncState 显式列仅返回存在标志；prepareInitialManifest 在同一事务用 SQLite JSON 聚合冻结副本。完整清单只在显式 verifyInitialManifest 校验时读取，该函数当前由仓库测试调用。 | repository 测试核对重开可校验、批间编辑导致比对失败、冻结正文不变。消除了常规状态读取携带 JSON 过桥，首次持久化仍有完整副本，冻结事务也仍随数据量增长。本轮保留该语义；进一步缩减需验证旧状态、中断及编辑等价性。 |
| 4 建快照 | P1／3 | 已核实。2e300fc，health_sync.bootstrap 在同一用户锁事务中写 header（generation/cursor）和 INSERT SELECT 明细，只取用户、实体类型/ID、revision，按类型/ID 的 row_number 减一生成 position。 | test_snapshot_bulk_insert_excludes_payload_and_bootstrap_joins_versions 捕获一次无 payload 的集合插入；不可变版本、跨账号及 reset 用例通过。建快照仍是全量元数据，只有返回页按 limit 解密。 |
| 5 分页／批次重放 | P1／3 | 已核实。2e300fc 的 bootstrap JOIN 固定版本；batch_results 按用户及三元组一次查版本，依 position 重组。 | test_sync 单独捕获分页 JOIN 一次、重放版本读取一次；PG 6/6/6/2 分页、20／50 重放均 6 SQL，响应相等且游标不变。 |
| 6 建单频率 | P1／4 | 已核实。901b1a9，0014 的 ix_ai_requests_user_created ON ai_requests(user_id, created_at)。 | PG 40,000 历史，Index Only Scan，0.010 ms；生产尚待迁移。 |
| 7 食谱请求 | P1／6 | 已核实。f6be957，useRecipeResource 清理时 abort，remoteCatalog 将信号传到底层 fetch 并检查迟到的结果；搜索延迟 250 ms、保留缓存。 | remote-recipe-library 与 recipes UI 覆盖实际信号、快速搜索和缓存路径。vc52 手机仅验证本地搜索及封面，未直接量手机网络取消时延。 |
| 8 上传摘要 | P1／5 | 已核实。9d082df，imagePrep 对最终 saved.uri 调 File.digest，发送同次保存所得 Base64 与摘要。 | JS 照片用例和独立原生 6 次同字节比对通过；EXIF/GPS 专项通过。vc53 离线相册到本地落盘已验；JS→Expo File.digest 与实际上传校验待隔离 Mock 端到端。 |
| 9 照片锁 | P1／5 | 已核实。0f8336d，PhotoTempStore 在全局状态锁外写入，保留逐文件互斥、.part、发布/释放时校验和崩溃恢复。 | 独立设备专项 23 项、三个强杀窗口 3/3。vc53 合成相册图重启后仍有缩略图和待处理餐食；发行包相机与上传准备仍待隔离实测。 |
| 10 AI 完成锁 | P2／7 | 暂缓。queue.py 完成路径仍可在 control 锁内解析和加密。 | 原报告源码观察；没有该临界区的新显著等待样本。仅在实测竞争时重评。 |
| 11 记录刷新 | P2／6 条件项 | 已核实。ab35cc7，RecordsDataController.refreshData 返回同日在途 work，dirty 通知在读取后合并补跑。日期、generation 和 dispose 守卫控制发布；useJobQueue 已有 started 200 ms 合批、500 ms 上限及终态刷新。 | records-data-lifecycle 覆盖 Promise 复用、补跑、快速切日、离页和卸载。保留现状。 |
| 12 详情主图 | P2／7 | 暂缓。MealResultScreen 多图挂载。 | 原报告存在分歧；仅在多图真机内存或挂载显著异常时重评。 |
| 13 记录虚拟化 | P2／7 | 暂缓。RecordsScreen 按日展示。 | 缺大量同日餐食的真机瓶颈证据；保持滚动和日期行为。 |
| 14 首页心跳 | P2／7 | 暂缓。useAppLifecycle／homeSnapshot 的 30 秒查询仍在。 | 原报告查询路径；00f8cd4 只改首页目标提示。须有空闲查询成本样本才重评。 |
| 15 认证锁 | P2／7 | 暂缓。auth.py 中 Argon2 的锁范围沿用原实现。 | 原报告锁范围分歧；4f2bd70 只改客户端会话。待同账号认证竞争证据。 |
| 16 认证清理 | P2／4 | 已核实。901b1a9，0014 的 ix_auth_challenges_expires_id ON auth_challenges(expires,id)、ix_auth_sessions_refresh_expires_id ON auth_sessions(refresh_expires,id)、ix_auth_rate_limits_window_key ON auth_rate_limits(window,key)。 | PG 三表各 20,000 行，实际 ORDER BY/LIMIT 100 的 DELETE 子查询分别命中相应索引，0.289／0.279／1.236 ms 后回滚；生产待窗口。 |

| 补充项 | 原优先级／批次 | 核对结论及实现 | 测试、适用范围及剩余动作 |
|---|---|---|---|
| S01 新 Push | P1／3 | 已核实。2e300fc 批量预取本用户 operation、reset ID 和非零 base revision，写入批内新版本后更新映射。实体当前行仍逐条锁定／读取。重复 operation ID 在请求模型拒绝。 | 同口径 SQLite 完整 HTTP 新建 20／50 条，186→148、456→358。重复 ID 422、重复实体连续 revision 1/2、内容不同 409、reset ID 冲突 409、重放、账号隔离回归。PG 服务层独立样本 147／357（含事务控制 149／359），8 账号 400/400；不与 HTTP 数混比。 |
| S02 上传容量 | P1／5 | 部分验证。2f6e4ac 在 POST /v1/ai/recognitions 进入下游 ASGI、读取正文及解码之前获取进程内槽，默认 4，满时 429，finally 释放；请求体逐块计数、7 MiB 上限，6 MiB Base64 和 JPEG 尺寸检查保留。 | test_api 验证被拒请求不读正文。桌面 TestClient 合成 640/1280 平涂、1280 噪声均 202；6 MiB Base64 边界 202，多 4 字符及畸形图 422。12 并发约 1.30 MB JPEG，4×202、8×429，P95 62.54 ms，同进程峰值 RSS 174,358,528 B（含客户端、生成器和服务，未启动 Worker）。主机无 Docker CLI；香港等配容器、代理缓冲、API/Worker 分开 RSS/CPU、旧版合法照片全集仍待验证。 |
| S03 发送额度 | P1／4 | 已核实。901b1a9，available 保留个人与共享剩余之和、本人同类 pending 限定，已消费排除和非合成预留改相关 EXISTS；请求关联键为非空主键。硬扣减仍为发送前条件 UPDATE。 | 本轮旧新函数在双账号、共享／专用额度和新增 pending 五个状态逐一相等。隔离 PG 目标 2 万／全库 4 万历史、18,800 消费，2 SQL，2,700−1,000=1,700；计划 0.003／5.675 ms。既有 PG 末名额及多 worker 用例通过。缺生产分布与增长曲线，未改历史 unknown。 |
| S04 状态 GET | P2／4 | 已核实。901b1a9，account 路径 queue.access 按用户和请求 ID LEFT JOIN AIResult，未命中不再单查；鉴权每次执行。保留 legacy、空结果、过期 410、错误、ACK 和 TTL 清理。 | ac48720 将 test_status_joins_optional_result 提升到完整 HTTP GET。queued 与 succeeded 各 2 条（含鉴权）；未登录 401、其他账号 404。过期、ACK、错误与清理另有 queue 回归。SQLite 同脚本旧 3、新 2。 |
| S05 Keystore | P2／6 条件项 | 已核实的 hosted-internal 路径不适用。composition.ts 用 gateway.identity 替代 verifiedInstance，jobRunner 在 loadVerified 前转入 gateway。 | 托管账户/managed-ai-access 回归；旧 BYOK 及其他构建不在此结论内。无明文缓存。 |
| S06 食谱包体 | P2／6 先验包 | 指定 vc51 场景不成立。Metro 托管替换和 vc51 APK ZIP 已核对。 | 本次将 321 张源 WebP 的 SHA-256 与 vc51 中全部 25 个 WebP 比对，0 个相同。保留该包结论；不外推其他包或所有模式，不重编码。 |
| S07 状态与计划 | P2／2 | 部分既有、本轮补齐。562ca70 已将 dashboardRepository 的完整营养计划改为五列，云同步仍读完整快照。ac48720 的 getStatus 通过已有 (state,updated_at) 索引分别计 pending 和 isolated，对外合计，保留 isolated 错误态。 | SQLite 两个覆盖索引 SEARCH；空表旧 NULL→对外 0、新 COUNT 0；20,000 条（19,800/200）同值，60 轮均值 0.643→0.211 ms。两段各含 8 KiB 合成内容的计划，查询行 JSON 表示 15 列 16,684 B→5 列 85 B；此为桥接结果大小代理。 |
| S08 局部渲染 | P2／6 | 部分既有、本轮补齐。f6be957 已缓存本地过滤、MoonlightProvider value、minSelectableDate；依赖包含 query/category、字体与 reduceMotion、记录日期及 deps。ac48720 抽取 memo RecipeCard、稳定 RecipeStack.open，hidden 按卡传布尔值，保留尺寸、字体缩放、目录和点击定位。 | Jest 实际渲染两张卡，父层重绘时封面计算 0 次，切换隐藏项只计算 1 张；搜索／分类／日期和转场回归通过。无真机 React Profiler 提交耗时样本。 |
| S09 首页签名／详情 | 观察／7 | 暂缓。useLocalSnapshot 全量语义签名，MealRoute/MealResultScreen 保持。 | 原报告源码观察；有 JS 帧或 Profiler 证据时重评。 |
| S10 数字动画 | 观察／7 | 暂缓。Texture 数字逐帧更新。 | 尚无 JS 帧样本；保留终值、无障碍及 reduceMotion。 |
| S11 历史迁移 | 观察／7 | 暂缓。migrations.ts 历史启动回填。 | 已升级路径无新证据；旧库启动专项有显著成本才重评。 |
| S12 SQLite 缓存／JSON | 观察／7 | 暂缓。jobFilters、sqlFragments、migrations 保持。 | 原报告合成 0.23→0.10 ms，未在手机证明收益；不新增迁移或扩大缓存。 |
| S13 食谱提示词 | 观察／7 | 暂缓。recipeRequest 及服务端目录保持。 | 无本轮真实 token/缓存命中证据；需质量及成本对照再评估。 |
| S14 队列领取 | 观察／7 | 暂缓。queue.claim、worker 保留锁内复核、epoch/fence 和派发前校验。 | 已有 PG 队列吞吐样本；无新空闲／领取瓶颈证据。 |
| S15 健康检查／墓碑 | 观察／7 | 暂缓。main.py readiness 与 AIRequest 长期幂等保留。 | 现有 HTTP 基准 /health/ready 3 SQL；重评需留存与重放契约。 |
| S16 SQLite 保障 | 不采纳／暂缓，7 | 降低持久性或隐私清除不采纳；新增连接架构暂缓。 | 桌面 SQLite 联通实测 FULL、secure_delete=ON、foreign_keys=ON。维持现有事务保障。 |
| S17 锁替换／卫生 | 不采纳／暂缓，7 | 单边 advisory lock 不采纳；大型文件拆分和一般卫生重构暂缓。 | health_sync 保留与写入、注销兼容的用户锁和顺序；PG 并发 8 账号证据见上。仅在具体瓶颈出现后重评。 |

### 本轮命令与证据口径

2026-11-26，macOS arm64，Node 24.22.1、Python 3.12，本地 SQLite/TestClient、Mock/FakeProvider。以下测试对应 ac48720 的候选业务代码；定向轮次与完整门禁有重叠，各自计数。

| 范围 | 命令／输入 | 结果 |
|---|---|---|
| 客户端定向 | health-ai-app 下 `node --test __tests__/{cloud-sync-engine,cloud-sync-repository,records-data-lifecycle,remote-recipe-library,accounts,dashboard-meal}.test.ts` | 69 通过。 |
| UI 定向 | `npm run test:ui -- --watchman=false --runTestsByPath __tests__/ui/{home-date,recipes}.test.tsx` | 2 套／25 通过。含 28 天提示关闭、档案未知与确实更新、食谱卡片。 |
| 客户端门禁 | `npm run verify` | typecheck、lint、架构、密钥扫描、生产 Bundle 通过；Node 940 通过／2 跳过；Jest 42 套／419 通过。 |
| 后端定向 | backend 下 `.venv/bin/python -m pytest -q tests/test_queue.py tests/test_sync.py -k 'status_joins or success_budget or expiry or fake_faults or batch or snapshot or reset or two_account'` | 18 通过／1 跳过／43 未选择。 |
| 后端门禁 | `.venv/bin/ruff check .`、`PROVIDER=mock ALLOW_REAL_AI=false .venv/bin/python -m pytest -q` | Ruff 通过；401 通过／29 跳过。服务端业务源码相对 98dbf8c 无改动，隔离 PG 17.4 的 430 通过、备份恢复及迁移记录继续适用。 |
| 补充实测 | `backend/.venv/bin/python docs/performance/2026-11-25-bench/api_count.py`，同脚本同 SQLite HTTP 口径；合成上传沿用相邻 payload.py 的 TestClient 设置。临时 pytest 对照 901b1a9 父提交的 available 与当前函数，并测 reset ID 复用。 | Push、GET、容量与查询计划见对应行；补充 pytest 2 通过。 |
| 历史轮次 | 98dbf8c 的 Node 939／2 跳过、Jest 417、PG 430；独立照片专项、4f2bd70 会话定向 23，以及交接提及的 124 项定向 | 各自属于原有范围。此次工作树未找到能将 124 项精确绑定到命令的运行日志，未计入本轮任何通过数。 |

## 2026-11-26 正式发布前复核

现有 Android 验收仍以 `ac48720` 的原签名 vc53 为准。本轮复核读取了 `98dbf8c..ac48720` 的实际后端差异，只有发布手册及测试断言变化，运行代码、镜像输入及迁移文件一致，沿用既有 430 项 PostgreSQL 和备份恢复证据。随后并行开发的 `c5415f1` 改动了客户端和后端。复验时 master 已继续到 `96b183a`，此后的两个设置变更仅涉及客户端，须在冻结新的构建提交后验收。

### 正确性与 PostgreSQL

在干净的 `ac48720` 后端，用合成账号复现创建确认丢失时的删除失败。服务端已有餐食，设备发出 `base_revision=0` 的显式删除，响应为 conflict，其他设备仍能恢复这条餐食。相同用例的已知 base 通过。修复已在 `c5415f1`，允许当前账号与 generation 内的显式删除写入空正文墓碑，保留 operation ID 重放和之后的旧编辑拒绝。该提交的后端运行差异集中于 `backend/app/health_sync.py`，数据库迁移链未变。

- `c5415f1` 隔离 PostgreSQL 17.4（UTF-8，macOS arm64，Mock），`QINGSHI_AUTH_TEST_DATABASE=postgresql+psycopg://… python -m pytest -q tests/test_sync.py tests/test_queue.py`，**64 通过**。初次临时库默认 SQL_ASCII 导致 SQLAlchemy 握手失败，改 UTF-8 后运行通过。定向覆盖删除、旧编辑拒绝、重放、reset、用户隔离及队列。客户端同一功能基线的 `node --test __tests__/{cloud-sync-engine,cloud-sync-repository,clear-data}.test.ts` 38 通过。Jest `{cloud-sync-settings,clear-data,me-settings,home-date}` 四套、19 通过。以上与既有全量分别计数。
- 独立 PostgreSQL 17.4 迁到 `0014` 后，以 `9c3cd52` 的 0.4.0 源码做 Mock/TestClient 冒烟，`/health/live`、`/health/ready` 为 200，未鉴权 `/v1/me` 为 401，四个新增索引保留且迁移号仍为 `0014`。复核范围为应用兼容性和此前 Compose 配置，生产回滚未执行。

### 剩余性能

- 首次同步可控对照。干净源码 vc51 `7e3c1ab` 与 vc53 `ac48720`，Node 24.22.1、真实 Node SQLite、同一本机 Caddy HTTPS 与 `ac48720` Mock API。每版 5 个全新合成账号，各有 59 条体重记录。由本地授权开始计时至首轮 `runNow` 结束，首次上传中位数 **36.83 / 35.08 ms**，全新恢复环境中位数 **10.01 / 9.78 ms**。恢复为 50/9 页、零回写，直接读各自 SQLite 游标为 59，等于 HTTP 服务端 59。首轮每次 13 个写事务，在事务进入 JS 串行队列至执行 BEGIN 之前计时，单轮 P95 的范围分别为 **0.0005–0.0030 / 0.0006–0.0034 ms**。该轻负载没有额外并发写入，数字仅适用于桌面仪器环境。临时探针为 `/private/tmp/qsfinal-sync/bench.ts`，配合 `QSFINAL_SYNC=1 … python /private/tmp/qsfinal-caddy/S02.py`。
- S02 使用 `c5415f1`、Caddy 2.11.9、Uvicorn 默认单进程、独立 PostgreSQL 17.4 合成库（由 ORM 创建测试表）和 Mock Worker。Caddy 保留香港的 h1/h2 和 `reverse_proxy` 默认缓冲策略，改回环地址及内部 TLS，测试用 HTTP/1.1。四个只发 64 KiB 正文的请求占满槽后，其余 8 个只发 512 B 即全部收到 429（51.4–53.1 ms），补全前四个请求后全部 202。基线 JPEG、渐进 JPEG 和 1.30 MB 高噪声 JPEG 均获 202，错误摘要获 422，独立 Worker 成功处理 7 个。API RSS 126,960→146,336 KiB，Caddy 46,640→48,688 KiB，Worker 峰值 146,784,256 B。脚本为 `/private/tmp/qsfinal-caddy/S02.py`。环境为 macOS，无香港 Linux cgroup 和公网慢网，RSS 只用于本机验收。没有向香港发并发或容量请求。
- K60 记录了授权到首次观察到恢复目标的 7,843 ms（第 3 次 ADB UI 读取，含 UI 轮询开销）。vc53 发行包不可 `run-as`，未读取手机内部游标或 JS 帧时长。本轮使用桌面 SQLite 事务等待样本，Android 绘制帧继续按原口径记录。未降级机主设备。

### 香港只读结论与放行状态

候选归档 `d3458d2447a9d8bcdb4e759041a523343485a55b5dd027936c7d19abce6280b0` 校验通过，候选 manifest `sha256:c19d2361016728c69097610e176065a7f8fd6145899ee541a65f613bf811e2cc` 的 revision 为 `98dbf8c`，旧版回滚 `sha256:a8339fa0d19713b1aa7d00a6d9c8617bc205cfcf1ba05d6414bbce03fd45a546` 为 `9c3cd52`，两者均可在香港 daemon 解析。由于后端已增加删除修复，旧候选 OCI 缺少该修复，不能作为最终升级镜像。

生产 PostgreSQL 17.4 只读事务确认 `0013`、两条原索引存在、四条新增索引缺席，派发关闭且 dispatching 为 0。API 健康、Worker 和单实例 account-maintenance 运行，均为现有 0.4.0 镜像和 Mock，`ALLOW_REAL_AI=false`。健康密钥为可读的独立 32 字节普通文件，0600，只读且仅 API 挂载。维护服务无内容密钥挂载。公网 readiness 200。实际 `qingshi-caddy.service` 已启用且运行，生效 Caddyfile 哈希与仓库一致。日志有成功续期，可信 Let's Encrypt IP 证书有效至 **2026-12-02 00:30:17（Asia/Shanghai）**。

发布准备未放行。须核定包含删除修复的新版候选 OCI、签名客户端及跨设备删除端到端结果，并完成机主会话的授权复核。工作窗口仍须核对密钥离线副本，停写后取得当次 `0013` 最终备份并完成隔离恢复，再进行唯一一次生产升级。此次未 Push，未停写、部署、迁移、开启真实派发或修改历史 unknown。[升级及回滚手册](../../backend/ops/hk/RELEASE_0.4.1.md)

## 2026-11-26 最终发布候选

冻结源码为 `47b9f5a54e3d23b84b0bec332e55e905c4a746d6`。包含 `4f2bd70` 会话修复、`c5415f1` 删除修复、`05ec175` 旧服务兼容修复，以及 `57524c0` 至 `0c00d2c` 的设置页更新。vc54 源码冻结后，设置页又进入三笔提交，最终候选顺延到 vc55。`503e45f` 将清缓存反馈改为页内提示，完整门禁恢复通过。两包的同步与认证核心源码一致。

`2e482db` 的「我的」页与档案摘要改版晚于 vc55 源码冻结，保留在开发分支的后续改动中。

### 删除一致性与协议切换

使用本机 PostgreSQL 17.4 UTF-8 的空合成库迁至 `0014`。两个回环 HTTPS Mock API 共用该隔离库与合成密钥，后端分别运行最终候选代码和生产 0.4.0 源码 `9c3cd52`。客户端使用真实同步控制器、账号传输与本地 SQLite，注入仅发生在测试包装层，由服务器返回后延迟或丢弃响应。使用 `NODE_EXTRA_CA_CERTS=<回环证书> node --no-warnings /private/tmp/qs041-link/link.ts` 及 `link-cutover.ts`。

| 客户端 / 后端组合 | 创建已提交后撤销的证据 |
|---|---|
| vc55 同源码 / 新后端 | 创建响应阻塞期间本地删除，创建和删除确认都可丢失。重启同步控制器并重新登录后用同一 operation ID 重试，删除从 `accepted` 收敛到 `duplicate`，只追加一次墓碑。补测迟到创建确认实际返回后的删除，以 revision 1 提交成功。 |
| vc51（`7e3c1ab`）、vc53（`ac48720`）/ 新后端 | 两版旧客户端均可提交无已知版本的墓碑。两次确认丢失及重复提交均通过。 |
| vc55 同源码 / 0.4.0（`9c3cd52`） | 旧服务直接返回 `conflict`，或丢失冲突响应后返回 `duplicate`。客户端保留墓碑，在同一 SQLite 事务记录确认版本、更新待同步操作 ID，下一次用 revision 1 成功删除。 |
| 同库切换 API | 创建后由旧服务切向新服务通过。反向切回 0.4.0 并保留 `0014`，在冲突响应丢失后继续完成删除。 |

八个删除场景均验证历史变更为创建 revision 1 和删除 revision 2，各端最终游标与隔离服务端均为 2，outbox 为空。旧快照在游标 1 固定，续传后增量收敛到墓碑。已见过墓碑的设备回放旧页、同账号重新登录和全新恢复均保持删除。旧编辑与新 ID 重放不能复活，原 batch/operation 回放幂等，改同一 ID 的请求被拒。跨账号不可读，reset 后旧 generation 请求被拒，SQLite 外键检查通过，FULL 和 secure_delete 有效。新设备未拉到增量前仅有历史快照的视图，发行包的内部游标仍无直读样本。旧客户端与旧服务原有缺陷继续受其版本约束。

### 发布门禁

- 客户端 `npm run verify` 在最终源码通过，TypeScript、ESLint、架构、密钥扫描、生产 Bundle 全通过。Node 944 通过／2 跳过，Jest 42 套件、419 用例通过。同一提交另有定向 Node 51 和 Jest 27 通过，两轮计数独立。
- 后端使用 `QINGSHI_AUTH_TEST_DATABASE=<回环 PostgreSQL UTF-8 测试库> PROVIDER=mock ALLOW_REAL_AI=false python -m pytest -q`，432 通过。运行时后端与最终提交逐文件一致，无需因设置页及版本号重复执行。此前迁移、备份恢复、照片、首次同步桌面对照和 S02 数据保留各自环境口径。
- 本地最终 OCI、正式引用和窗口内备份条件见[香港升级手册](../../backend/ops/hk/RELEASE_0.4.1.md)。发布仍待机主账号安全重新登录验收及目标环境精确镜像导入冒烟。香港生产仍为 0.4.0 / `0013`，未停写、部署、迁移或 Push。真实付费 AI 请求为 0，历史 ¥2.20 unknown 保持原样。
