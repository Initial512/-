# 轻食记 vc63 后端兼容与香港升级准备

2026-11-27 · Asia/Shanghai

## 香港升级前版本与候选对照

| 项目 | 香港升级前 | 已验收候选 |
| --- | --- | --- |
| 后端源码 | `1ada118ea7c39bc11f517d8d690ece09ff983053` | `a19bde31e726c2c3cef9d32ccfd1907be16a5697` |
| PostgreSQL / Alembic | 17.4 / `0016` | 17.4 / `0017` |
| 登录、注册 | 请求体拒绝未知字段。旧协议请求可继续凭现有账号鉴权。 | `sync_consent` 可省略，或传 `null`、`check`、当前合并授权版本。 |
| 授权查询和撤回 | `/v1/sync/consent` 只支持 POST。 | 同一资源支持 GET、POST 和 DELETE。 |
| 照片原图 | 已有单设备照片上传、下载、续传和删除链路。 | 在保留旧链路的基础上，增加按账号授权上传和换机恢复。 |

**登录 422 的原因**是旧版 `Login` 继承 `Strict`，`extra=forbid` 将 vc63 发出的 `sync_consent` 判为未知字段。FastAPI 在核验密码前返回 `422 invalid_params`。此前对同一个不存在的合成账号，去掉字段后收到 `401 auth`。注册沿用同一请求限制，也会拒绝带新字段的请求。

**授权查询 405 的原因**是旧版注册了 `POST /v1/sync/consent`，但没有 GET 方法。HTTPS readiness 为 200，既有照片上传路由也正常返回未登录 `401`。升级前，vc63 登录及账号照片自动同步无法完成该协议流程。已有会话的刷新协议未改，刷新成功也不会补齐授权查询接口。[现网 HTTP 证据](../../health-ai-app/artifacts/vc63-release-evidence/hk-compatibility.log) · [本轮香港运行版本](../../backend/validation-evidence/vc63-backend-prep/hk-running-release.log)

### 全部接口差异

把旧版、新版 OpenAPI 请求和响应模型展开后对比，操作从 31 项增至 33 项，既有操作没有删减。

| 操作 | 变更 |
| --- | --- |
| `POST /v1/auth/login` | 新增可选 `sync_consent`。`check` 复用已有合并授权。有效凭据但缺照片授权时返回 `403 sync_consent_required`，不签发会话。显式提交当前合并授权时，在同一事务记录当前账号协议和授权。 |
| `POST /v1/auth/register` | 同样新增可选 `sync_consent`。显式合并授权须提交当前 `agreements`。授权失败时注册事务不提交，可用原邮箱重试。 |
| `GET /v1/sync/consent` | 新增 Bearer 鉴权查询，返回 `enabled`、`can_revoke`、`photo_receipt`，响应禁用缓存。只有有效合并授权返回照片回执。 |
| `POST /v1/sync/consent` | 请求结构不变。显式提交 `health-privacy-2026-11-27.2` 时核对当前账号协议，生成或复用账号回执。旧版请求仍走原设备授权分支。 |
| `DELETE /v1/sync/consent` | 新增 Bearer 鉴权撤回。原子清除账号的健康及照片授权行，返回 `enabled: false`。已存的健康记录和照片由现有记录删除、重置或账号删除链路处理。 |
| `POST /v1/sync/photos/upload` | 新增可选 `consent_receipt` UUID。有该字段时必须匹配当前账号回执。省略时继续校验旧照片设备授权。撤回并再次授权后，旧回执队列返回 403。 |
| 同步 `bootstrap/pull/push/reset`，照片 `consent/verify/download` | 请求和响应结构不变。共用的健康授权校验支持已授权账号的换机访问，照片下载仍按账号、记录、照片标识、摘要和代次定位。旧设备照片授权入口仍保留。 |
| `GET /health/ready` | 合约不变。生产配置额外要求 `0017` 以及 `health_sync_consents.photo_receipt` 列，服务和数据库版本不匹配时返回 503。 |

账号协议仍为 `terms_version=2026-11-26.1`、`privacy_version=2026-11-26.1`。已经登录或只有账号协议回执，均不会被服务端推定为同意上传照片原图。健康专用账号回执 `health-privacy-2026-11-27.1` 不签发照片回执。合法旧设备照片回执 `meal-photos-2026-11-26.1` 保留旧上传路线，原隐私政策已经允许同账号设备恢复已合法备份的照片。旧客户端省略新字段可继续注册、登录、刷新和同步。在冻结版客户端中，既有设备上主动暂停状态仍抑制新照片排队，新授权不会重排授权前的照片。[OpenAPI 差异](../../backend/validation-evidence/vc63-backend-prep/openapi-diff.txt) · [本机兼容演练](../../backend/validation-evidence/vc63-backend-prep/postgres-migration-restore.log)

候选源码还包含此前的 DeepSeek 实发门禁及 Worker 改动，包括仅受审核的生产 Worker 可加载供应商密钥、每次发送前验证政策、未发送任务在策略拒绝时中止。Mock 发布配置下这些路径保持关闭。香港升级使用常规 Mock 发布覆盖文件，排除 DeepSeek 覆盖文件和密钥挂载。[后端源码差异清单](../../backend/validation-evidence/vc63-backend-prep/backend-source-stat.txt)

## 验证结果

本机 PostgreSQL 17.4 使用生产模式配置和全新合成数据。先用旧服务写入账号、协议、设备授权、餐食和三段加密照片，再执行 `0016 → 0017`。迁移前后既有表计数一致，旧会话和照片仍可用，迁移没有为历史行补发照片上传回执。重复执行 `upgrade 0017` 成功。迁移只增加可空 `VARCHAR(36)`，无默认值、无回填。备份以停库物理归档分别恢复到两个独立实例，确认旧版恢复原照片，新版同时恢复迁移后账号回执和照片删除标记。旧镜像连接 `0017`、新镜像连接 `0016` 的 readiness 均为 503。此前相同候选后端在 PostgreSQL 全量套件通过 461 项。[迁移和备份演练](../../backend/validation-evidence/vc63-backend-prep/postgres-migration-restore.log) · [后端全量测试](../../health-ai-app/artifacts/vc62-account-sync-evidence/backend-full-postgres.log)

冻结版客户端的账号、健康同步和照片上传逻辑已通过本机 HTTPS 联调。测试用独立 SQLite 数据集和合成 JPEG，覆盖离线不发请求、恢复联网自动上传、换机恢复照片并核对 SHA-256、旧暂停状态、跨账号隔离、撤回后旧队列失效及单照片删除。AI 请求、尝试、预留和账本行均为 0。[冻结版客户端联调](../../backend/validation-evidence/vc63-backend-prep/frozen-client-loopback-e2e.log)

### Azure 独立测试机

- 新项目 `qingshi-vc63-azure-f6fd32d2` 使用独立 Docker 网络、PostgreSQL 17.4 卷和测试密钥。候选 Linux/amd64 镜像由实测 `1ada118` 镜像和冻结的 `a19bde3` 应用及迁移源码构建，逐文件校验源码。API 只监听 VM 的 `127.0.0.1:18463`，联调用 SSH 转发和显式受信测试证书。已有 Azure 公网服务依旧返回 readiness 200，授权 GET 仍为旧版 405。
- 旧版写入合成账号、协议、设备授权和三段照片。新版接旧库及旧版接新库的 readiness 均为 503。迁移后，旧会话刷新、旧请求体、旧照片续传及下载通过，核对迁移前后聚合计数一致。新版显式授权注册、凭 `check` 登录、同账号换机、未授权上传拒绝、跨账号隔离、撤回、回执轮换及过期队列拒绝通过。
- 冻结版客户端通过真实 Azure HTTPS 转发完成离线写入体重和餐食照片、联网自动分块上传、换机恢复和摘要校验、旧暂停状态保留、跨账号隔离及照片删除传播。删除后第二台设备上的照片文件被清理，餐食保留，旧上传不会让照片复活。
- `pg_dump -Fc` 的两份备份均完成目录校验，并用 `pg_restore --exit-on-error --single-transaction` 还原到独立数据库。`0016` 归档 674,902 字节，SHA-256 `1ab1b64addb21439b2b647b11275ee1c8f3601febbef74af60451d0d019d92bf`，旧协议登录和原照片摘要一致。`0017` 归档 1,285,696 字节，SHA-256 `008142c022d9eb671a18a93e37ae8c9b28290416566b6259264790b254356ab9`，保留迁移后账号回执及已删照片的删除记录。两份归档留在 Azure 独立项目私有目录。
- 迁移演练完毕后，测试 API 切回原合成 `0017` 库，readiness 200。独立库最终为 6 个合成账号、9 条健康记录、4 项照片对象记录和 6 个加密照片分块。AI 请求、尝试、预留、账本均为 0。[Azure 联调与逻辑备份证据](../../backend/validation-evidence/vc63-backend-prep/azure-migration-sync-restore.log) · [两个公网入口的复测](../../backend/validation-evidence/vc63-backend-prep/public-status-after.log)

发布镜像在 Azure 独立项目目录原地封存。OCI manifest 为 `sha256:a5cb7930fb559933d5510ed2ed6571ddb351082b99601bc2089111b9cf7f3b8c`，压缩归档 SHA-256 为 `07c50cd95e057e1a5faa180c9b7f7b95ce39a0aef119e12e749f9bb4a87e00fe`，20 个内容对象均通过摘要核验。Mock Worker 与账号维护进程启动并正常退出，数据库确认派发关闭。首次封装修正了源码权限和 macOS 归档附带文件，最终镜像按冻结源码逐文件核验。自动审批阻止跨主机回传完整镜像，报告只保存校验摘要和测试结果。[镜像及角色验收](../../backend/validation-evidence/vc63-backend-prep/azure-release-at-rest.log)

## 香港升级方案

只有经用户决定升级并确定维护窗口后才执行。Azure 所有门禁和生产镜像核验先通过，再进入维护窗口。

1. **冻结交付物。** 固定 Azure 验证过的 Linux/amd64 候选镜像、镜像与归档摘要、`0017` 迁移和已经在用的香港 Caddy、Compose、TLS、网关和 PostgreSQL 配置。核对生产 Compose 的镜像引用可解析，API/Worker/维护进程权限、挂载和角色正确。确认所有角色 `PROVIDER=mock`、`ALLOW_REAL_AI=false`，没有供应商密钥或真实 AI override。香港现有配置的 `MOCK_AUTO_ALLOWANCE=true` 是 Mock 专用行为，Azure 采用 `false`；香港升级按审核后的现有 Mock 配置保留。以数据库只读方式核对派发关闭、待处理任务以及账本基线，保留历史 `unknown` 项状态。保留旧镜像和原配置副本。
2. **进入维护并停写。** 在 Caddy 内部路由切到维护响应，保留原 HTTPS 和证书。账号、同步、照片和 AI 请求返回 `503` 及 `Retry-After`。停止派发，确认在途任务已安全结束，再停 API、Worker 和账号维护；确认没有其他业务写入口。本步骤必须覆盖登录、刷新、撤回和删除。
3. **做可恢复的 `0016` 备份。** 检查生产库版本、关键表、可用磁盘和连接。用 PostgreSQL 17 的 `pg_dump -Fc` 生成新的私有归档，校验摘要及 `pg_restore --list`，记录产生时间、迁移号、档案/照片/分块/授权聚合计数和 WAL 检查点。数据库归档和会话 pepper、健康与任务加密密钥分别受限保存，密钥不进镜像和报告。将备份还原到独立库，用同一健康内容密钥和专用验证样本核对解密、计数与 SHA-256；生产正文和照片不离开授权环境。[PostgreSQL 17 pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html) · [PostgreSQL 17 pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html)
4. **明确迁移并先验 API。** 使用已核验的候选镜像单独执行 `alembic upgrade 0017`。沿用既有的 DDL 锁超时策略，超时或版本检查失败时保持维护。确认恰有一个 `0017` 版本行，新增列可空，旧数据计数及空回执行为符合预期。在维护状态启动 API，走回环用专用合成账号完成下方清单。根据验收结果保存 `0017` 基线归档。随后检查新版维护进程与 Worker，保持 AI 派发关闭。
5. **通过后再开放写入。** 恢复同一 Caddy 路径和受信代理配置，以原 TLS 入口验证。监控 422/405/5xx、同步待发送、照片传输错误、数据库锁、存储水位及 AI 账本。若出现越权、历史数据不一致、删除复活、错误率异常或 AI 账本写入，重新进入维护并保护最新数据。

### 回滚决策

| 失败阶段 | 恢复路径 |
| --- | --- |
| 迁移未提交，库仍是 `0016` | 保持停写，核对版本与旧 readiness，再决定恢复旧镜像和配置。 |
| 迁移已完成，公网业务仍停写 | 优先按 `0017` 处置。若确证没有上线后的用户写入、撤回或删除，可将停写时的 `0016` 备份还原到独立卷并验证，再切回旧镜像。保留迁移后的原卷供排查。 |
| 已有升级后业务写入、撤回或删除 | 立即停写并备份最新 `0017` 及可恢复增量。以兼容 `0017` 的前向修复处理，或者从停写后的最新备份恢复 `0017`。旧镜像在 `0017` 上 readiness 失败，Alembic 降级会丢弃照片回执列。恢复上线前 `0016` 会丢失新记录，并可能撤销隐私撤回或恢复已删除对象，禁止直接切回。 |

### 生产窗口的剩余风险

- 新增列使用短时间的表定义锁。实际香港并发、库大小和恢复耗时与 Azure 合成库不同。窗口前根据实际备份及独立恢复耗时确定停机预算，沿用已验证的锁超时与退出路径。
- 健康密钥丢失或挂载权限错误会使照片无法解密。前置恢复必须验证同一密钥能解密专用样本，数据库计数只用于核对完整性。
- 香港代理路径、10 GiB 磁盘水位和现有 Mock 配额策略需要在香港放行前核对。Azure 本轮走回环 HTTPS，香港放行时复核原 Caddy 路径及公网 TLS。

### 放行清单

- [x] Azure 同一候选完成新旧接口、冻结客户端和 `0016`、`0017` 两份备份的独立恢复。
- [x] 用户决定是否升级并确定香港维护窗口，核对归档摘要与生产 Compose 的镜像引用。
- [x] 新注册带当前协议登录成功。有回执的账号 `check` 登录与换机通过；旧健康授权不自动扩大；旧客户端省略新字段和旧会话刷新通过。
- [x] 原始 HTTPS 地址 readiness 为 200。未认证访问返回 401，授权查询返回正确的 `enabled/can_revoke/photo_receipt`，监控未出现旧路由 405。
- [x] 合成健康记录可推送、拉取和换机恢复。照片断点续传、摘要一致、跨账号隔离、撤回后旧队列被拒、单照片删除后第二端不可下载且不会再上传。
- [x] 迁移前后历史计数与密钥可用。恢复成功证据、切换记录、旧镜像和两代备份均可定位，故障处理保留最新 `0017` 数据。
- [x] Mock 开关和派发门禁正确，AI 请求、尝试、预留和账本相对基线零增加，维护进程和代理健康。

准备阶段只部署到 Azure 独立环境。香港生产执行结果见下节。

## 香港生产执行结果

2026-11-27 17:03:19–17:05:20（Asia/Shanghai）完成维护、备份、迁移、合成验收和开流。

| 检查 | 生产结果 |
| --- | --- |
| 镜像 | Azure 私有归档以批准的摘要 `07c50cd95e057e1a5faa180c9b7f7b95ce39a0aef119e12e749f9bb4a87e00fe` 校验后，经 SSH 流式传入香港并离线导入。API、Worker 和维护进程均使用 `a19bde3` 的同一 OCI `sha256:a5cb7930fb559933d5510ed2ed6571ddb351082b99601bc2089111b9cf7f3b8c`，未重新构建。 |
| 维护及代理 | Caddy 以 HTTPS 503 和 `Retry-After` 临时拦截公网写入。首次探针早于代理绑定端口，等待并确认维护拦截后才停业务进程。迁移前确认业务客户端连接为 0。复原原 Caddy 配置，文件 SHA-256 仍为 `7e21e7b331ae7db24df29bdc4beb74d9ffa449ebe726b7a64764576fae0aa5d3`。 |
| 数据库和照片 | 原 PostgreSQL 17.4 卷保留。事务提交 `0016 → 0017`，迁移前后 36 张表行数一致；`photo_receipt` 为可空列，历史记录没有补发回执。应用容器已核对账号认证、回环绑定和健康内容密钥。 |
| 备份及恢复 | `online-0016.dump`、`final-0016.dump`、`verified-0017.dump` 均在香港专用容器的独立数据库验证 `pg_restore` 和样本照片解密。停写后的最终 `0016` 快照与合成验收后的 `0017` 快照均逐表核对了源库与恢复库的行数。合成 JPEG 的三段原文 SHA-256 在升级前后均一致。清理合成数据后另制作 `reopen-0017.dump` 并校验目录和摘要。归档存于香港 `/var/backups/qingshiji-hk-vc63-20261127-055f4646/`，配置及密钥单独受限保存，恢复验证容器已停止。 |
| 合成接口及冻结客户端 | 旧会话刷新、旧协议登录和既有备份照片通过。新版注册及有效授权账号登录成功，健康专用授权不能自动上传原图。冻结客户端通过校验健康记录、离线后自动上传、换机原图恢复、跨账号隔离、保留原暂停、撤回和删除同步。仅删除本轮创建的 5 个合成账号并确认会话撤销。 |
| 公网复测 | 证书正常，HTTPS readiness `200`。公网合成账号注册 `201`，vc63 登录、旧格式登录和带令牌的授权查询均 `200`。不带令牌查询返回 `401`，未注册合成账号的 vc63 登录返回 `401 auth`。原 `405` 和字段 `422` 已消除。公网合成账号随后注销，会话已撤销。API 健康，Worker 和维护进程正常，重启计数均为 0。 |
| K60 正式包 | `com.aihealth.mvp` 0.4.4 / vc63，机主账号页确认原会话仍为已登录。隐私政策显示「已授权同步健康记录和餐食照片」，云同步显示「有记录未同步」，「立即同步」可用。本轮只读核对现有会话和授权状态，未触发手动同步。全程保持设备联网，应用数据目录标识一致。 |
| 派发与计费 | `PROVIDER=mock`、`ALLOW_REAL_AI=false`、`dispatch=false`。AI 请求 18、尝试 18、账本 106 条，均与升级前相同。历史 ¥2.20 `unknown` 原样保留。 |

[封存镜像导入](../../backend/validation-evidence/vc63-hk-release/image-transfer.log) · [在线恢复](../../backend/validation-evidence/vc63-hk-release/online-backup-restore.log) · [停写迁移](../../backend/validation-evidence/vc63-hk-release/migration.log) · [接口验收](../../backend/validation-evidence/vc63-hk-release/interface-canary.log) · [新版备份恢复](../../backend/validation-evidence/vc63-hk-release/post-backup-restore.log) · [开流与账本核对](../../backend/validation-evidence/vc63-hk-release/reopen.log) · [公网健康复测](../../backend/validation-evidence/vc63-hk-release/final-health.log) · [公网带鉴权验收](../../backend/validation-evidence/vc63-hk-release/public-authenticated.log) · [复核业务及账本基线](../../backend/validation-evidence/vc63-hk-release/final-after-canaries.log) · [K60 现有会话及同步状态](../../backend/validation-evidence/vc63-hk-release/k60-session-confirmed.log)

香港已接受正常业务写入。异常时先冻结写入、保护最新 `0017` 和增量，再采用兼容 `0017` 的恢复方案。发布前全量留存的 `0016` 只用于隔离诊断或灾难恢复，不能覆盖已经产生的业务记录、撤回和删除结果。


K60 的「有记录未同步」未细查到逐条原因。真实账号仅核对会话、有效授权和状态，完整同步闭环用合成账号验证。正式客户端及版本保留，未操作退出登录、清库或重装，未启用真实 AI、产生付费请求或 Push。K60 的长期验收约束见[项目进度与交接](../../项目进度与交接.md#k60-真机验收约束)。

## K60 正式账号同步复验

2026-11-27（Asia/Shanghai）。在 K60 保留机主会话与网络，核对「立即同步」可用后正常点击一次。操作前后页面都显示「有记录未同步」。本轮未重试多次，未修改 App 或系统设置，未人工修改本地数据或后台队列状态。

- 香港 `0017` 只读快照精确匹配手机已登录账号。账号有效，健康及照片原图的合并授权回执有效，数据代次为 1。当前可见云端档案 1 条、营养计划 1 条、体重 1 条、有效餐食 2 条，另有 1 条餐食删除记录。新授权后在 17:09 生成过含 6 条记录的快照。
- 17:39 至 17:40 的前后对照中，云端游标均为 9，各记录版本未变。新增已受理操作 0、冲突 0、照片分块 0，现存云端记录 ID 无重复。AI 派发关闭，请求、尝试和账本计数一致。
- 现存两条照片描述均早于账号照片授权，云端只有描述，无照片原图或未完成上传对象。当前规则只给符合授权条件的新照片入队，历史未授权照片不自动补传。此项与队列错误分别核对。
- 这次出现的是同步状态 `error`；vc63 将本轮非暂态错误和既有队列隔离都显示为「有记录未同步」。Android 正式包的应用沙箱拒绝读取本地 SQLite，页面未提供队列数量、类型或错误码；应用和服务在本次时段的既有日志没有可关联的错误详情。香港侧没有新增已登记的写入，无法从云端判定本地待同步项的数量、时间或失败分支。是否由旧后端期间累积仍未证实。冻结源码的隔离、有效记录确认和授权照片入队三个定向测试通过。 本机健康档案与目标卡片仍可见。历史日历未取得可对照的餐食及原图样本，本次云端一致性核对限于当前已登记记录，无法确认待同步记录是否存在遗漏。

## K60 云同步状态诊断

2026-11-27（Asia/Shanghai）。按正式 APK 校验摘要和冻结源码 `a19bde3` 核对。授权前留在本机的照片原图以及照片上传失败均不直接影响健康同步状态。已复现两种会长期显示「有记录未同步」的情况，即遗留隔离操作，以及当前同步轮次在推送前、拉取或本地应用时失败。K60 的具体失败分支仍缺少本地证据，暂时不能确认是否存在旧隔离项。

### 状态判断与队列行为

1. 云同步页打开时读取 `getStatus()`，每 3 秒刷新。立即同步等待 `runNow()` 返回后再读一次，读序号使迟到的轮询结果无法覆盖这次读取。`runNow()` 复用进行中的同步，运行中的错误通常由同步控制器持久化，随后由页面读取。当前账号需重新认证、授权查询尚未完成、授权失效、本地同步停用或代次清理等状态有各自提示。
2. 控制器对 `sync_outbox` 做两次计数，`pending + isolated` 即待处理总数。该表的类型只有档案、营养计划、体重和餐食。已授权且有效的同步状态会在持久化 `last_status='error'` 时显示「有记录未同步」，即使总数为 0。另一个入口是持久化状态为 `idle` 且存在至少一条 `isolated`。普通待处理项只在 `idle` 时显示「N 项待同步」。完成首次同步、无上述错误、队列为空且联网时显示「已同步」。网络错误和可重试的 HTTP 429/5xx 分别进入离线和退避状态。账户授权 GET 的 404/405 会使授权状态变为未检查，显示「同步暂不可用」。旧登录 422 属于登录接口。 [页面状态及刷新](../../health-ai-app/src/features/me/SyncSettingsScreen.tsx#L6) · [状态统计](../../health-ai-app/src/application/cloudSync.ts#L153) · [错误分类](../../health-ai-app/src/application/cloudSync.ts#L645)
3. 正常路径是核对当前数据集与授权、按需首次快照、序列化本地变更、推送、拉取并应用，成功后持久化 `idle`。旧 SQLite 16 升 17 保留既有队列和照片回执约束。序列化会补齐部分旧格式操作 ID，但只序列化未生成快照的 `pending` 行，推送也只选 `pending`。批次参数校验失败会逐条定位，保留不合格记录的原快照和错误码，符合要求的记录仍可受理。同一轮操作成功后会清除普通轮次错误，但保留隔离记录。正常修改同一业务实体会重新登记该实体的待同步变更。拉取时存在本地队列的同一实体会保留本地变更，等待后续确认或冲突处理。 [同步主流程](../../health-ai-app/src/application/cloudSync.ts#L309) · [推送与隔离](../../health-ai-app/src/application/cloudSync.ts#L414) · [旧队列序列化](../../health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts#L118) · [拉取应用](../../health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts#L407)
4. 餐食删除仍会产生 `meal` 删除标记，确认后移出健康队列。单张照片删除属于该餐食的聚合变更，照片的本机文件删除另有队列表。餐食记录可以同步照片描述，描述包含尺寸、散列和删除状态等。照片原图有独立的 `meal_photo_backup`，只会为符合条件的新存照片登记，后来的账号授权不会扫描历史照片进行补传。旧授权队列只有在原授权仍适用且设备没有暂停时可用。已有照片任务在缺少授权、文件不可用或关联餐食尚未同步时会跳过或独立重试。餐食自身的隔离操作可以阻止该餐食的照片上传。 [餐食触发器](../../health-ai-app/src/infrastructure/persistence/migrations.ts#L339) · [照片队列迁移](../../health-ai-app/src/infrastructure/persistence/migrations.ts#L509) · [照片上传条件](../../health-ai-app/src/application/mealPhotoCloud.ts#L119) · [餐食和照片描述](../../health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts#L54)

### 香港访问日志对照

- 点击位于 17:39:36 的前置快照和 17:40:36 的真机观察记录完成之间。以 17:38–17:43 CST 核对香港服务。Caddy 在 17:05 启动时使用的配置没有访问日志指令，时间窗内 systemd 日志 0 条。API 容器明确使用 `--no-access-log`，容器日志在该时间窗内也是 0 条。现有审计中间件仅在 INFO 可见时写入请求 ID 与 HTTP 状态，当前留存没有对应条目。无法从这些日志还原实际请求、响应码或请求顺序。 [审计中间件](../../backend/app/main.py#L133) · [发布配置](../../backend/ops/hk/compose.release.yaml#L9) · [只读日志核对](../../backend/validation-evidence/vc63-sync-diagnosis/hk-window.log)
- 至 17:42 的账号快照确认云端游标 9、数据代次 1，机主在升级后没有新提交的推送批次、同步操作、冲突或照片分块。正常推送若使用新批次并成功提交会留下批次行。只读的授权和增量拉取、复用已有快照、请求校验失败、事务回滚或重复请求可以没有新业务记录。该证据只排除新批次成功提交，不能判定手机没有发请求。 [服务端推送](../../backend/app/health_sync.py#L814) · [只读拉取](../../backend/app/health_sync.py#L971)
- 11 月 26 日的 vc53 验收已记录相同文字，当时机主会话与网络状态不同。该观察能确认这句提示早于香港兼容升级出现，无法据此认定本轮沿用了同一失败项。 [vc53 历史验收](ANDROID_RELEASE_HISTORY.md#report-qingshi-0-4-1-device-acceptance)

### 隔离复现

使用正式冻结版的同步控制器、照片队列、真实 SQLite 本地迁移 16 → 17 和服务端 `SyncPush` 参数校验。HTTP 应答替身只在测试进程中运行。所有记录均为合成数据。

| 合成场景 | 隔离结果 |
| --- | --- |
| 授权前照片，旧餐食记录和可确认删除标记 | 餐食描述和删除标记受理，旧照片原图没有入队，健康队列 0，显示「已同步」。 |
| 已授权的新照片，但文件读取失败 | 独立照片队列记录 1 次失败，健康队列 0，显示「已同步」。 |
| 旧 SQLite 中已有一条隔离记录，合并授权有效，另有可确认的删除标记 | 删除正常确认。随后两次手动同步只有授权 GET 200 和拉取 POST 200，隔离项仍为 1，持久化 `idle`，页面仍显示「有记录未同步」。 |
| 旧待处理记录在新一轮推送收到 422 | 有效餐食单发受理，不兼容记录转入隔离。下次授权与拉取均为 200，提示仍保留。 |
| 拉取失败或拉取成功后本地应用失败 | `cursor_invalid` 或 `local_error`，健康队列可为 0，页面仍显示「有记录未同步」。损坏的旧序列化队列也可在发送推送前产生 `local_error`。 |

新增临时隔离复现 4 项、状态刷新竞态 1 项及冻结版既有同步逻辑 44 项、同步 UI 8 项通过。刷新测试核对立即同步后的成功结果能够替换旧错误，迟到的轮询不会覆盖成功。没有接入 K60 数据或生产服务。 [隔离复现脚本](../../backend/validation-evidence/vc63-sync-diagnosis/repro.mts) · [隔离复现日志](../../backend/validation-evidence/vc63-sync-diagnosis/repro.log) · [界面刷新日志](../../backend/validation-evidence/vc63-sync-diagnosis/ui.log)

### 最小脱敏诊断方案

- 在一次明确触发的「立即同步」前后对当前账号数据集做只读聚合。按实体类型、`pending` / `isolated`、删除标记、是否已序列化及固定错误码分组计数，同时记录持久化状态与界面使用的状态。记录是否已完成首次同步、健康与照片授权是否有效。若需判断旧后端积累，只统计早于生产升级时刻的行数，并明确本地队列创建时间只能证明记录登记的时间。照片另记原图未入队、授权不匹配或暂停、关联餐食未确认、文件不可读、已确认和重试中的数量。不会重新登记历史原图。
- 每轮用短期本地随机编号关联事件。通过白名单记录阶段及 HTTP 状态或固定错误码，区分授权、快照请求与应用、序列化、推送请求与确认、拉取请求与本地应用、照片传输和文件删除。对本地异常只记归类，如队列 JSON 无效、SQLite 约束失败或快照依赖缺失。正常单轮成功仍保留返回阶段与总数，便于识别无网络错误但有隔离项的情形。
- 后续另行批准时，在同应用包名、同发行签名且保留数据的支持构建中短期开启。用定向 ADB 日志读取单轮摘要，常规构建默认关闭，不加页面、入口或遥测，不启用可调试模式。输出限阶段、计数和固定码。邮箱、账号或设备 ID、令牌、授权回执值、健康记录、照片散列及文件路径、请求体和原始错误文本均不记录。现有 JS 日志在正式模式下不进入系统日志，不能用于这次历史回溯。 [现有日志输出限制](../../health-ai-app/src/infrastructure/logging/logger.ts#L41)

本轮只读核对 K60 仍在线、当前为机主用户，正式 APK 为 0.4.4 / vc63。保留原会话和业务数据，无再次同步、构建、部署、真实 AI 请求或 Push。

## K60 vc64 单轮同步诊断

2026-11-27 19:28:24 CST，K60 原账号通过云同步页执行一次「立即同步」。实际阻断发生在首次快照的本地写入事务。授权查询 `GET /v1/sync/consent` 与 `POST /v1/sync/bootstrap` 均为 HTTP 200。`bootstrap_apply` 随后触发 SQLite 唯一约束错误 `sqlite_unique`，事务回滚，首次快照未标记完成。控制器将错误持久化为 `local_error`，未进入推送或增量拉取，页面继续显示「有记录未同步」。 [单轮诊断摘要](../../health-ai-app/artifacts/vc64-sync-diagnostic-evidence/k60-sync-capture.jsonl) · [首次快照事务](../../health-ai-app/src/application/cloudSync.ts#L405)

| 本机队列 | 同步前 | 同步后 |
| --- | ---: | ---: |
| 待处理餐食 | 2 | 2 |
| 待处理营养计划 | 3 | 3 |
| 待处理档案 | 1 | 1 |
| 待处理体重 | 1 | 1 |
| 已隔离项 | 0 | 0 |
| 有逐条失败标记的项 | 0 | 0 |
| 已入队的照片原图任务 | 0 | 0 |

7 项的登记时间均早于香港升级恢复写入，推送尝试计数均为 0，本轮没有删除标记。2 条餐食尚未序列化，其余 5 条已有可解析 JSON 快照。上述计数同步前后相同，记录仍待处理。两类唯一约束在合成环境都能复现同一结果，包括不同记录 ID 共享营养计划 `version`，以及不同餐食 ID 共享 `client_op_id`。本机日志只保留异常类型，现有系统日志也没有固定的冲突列标记，真机冲突列与涉及记录尚未确认。 [合成复现](../../health-ai-app/artifacts/vc64-sync-diagnostic-evidence/unique-constraint-repro.log) · [计划与餐食约束](../../health-ai-app/src/infrastructure/persistence/migrations.ts#L15)

- 诊断包 `0.4.4 / vc64` 以 `a19bde3` 正式冻结源码为基线，诊断快照 `784ce4ccb92e2002afd21c2aa676eb26b37258f4`。保持 `com.aihealth.mvp`、香港生产地址与原发行签名。安装前后核对了 APK、机主账号、应用 UID、CE/DE 数据目录和网络。K60 继续保持原账号登录、联网，并留在云同步页。 [APK 验签](../../health-ai-app/artifacts/vc64-sync-diagnostic-evidence/apk-verification.log) · [真机安装与会话](../../health-ai-app/artifacts/vc64-sync-diagnostic-evidence/k60-install.log)
- 诊断开关只在本次构建启用。现有「立即同步」产生一次本地摘要，成功输出后由应用私有偏好记录完成标志。摘要只含分类计数、阶段、HTTP 状态和白名单错误类别。界面、授权和同步业务逻辑沿用正式包。客户端全套检查通过，Node 965 项通过及 2 项跳过，Jest 463 项通过，另有 2 项合成唯一约束复现通过。 [客户端验证](../../health-ai-app/artifacts/vc64-sync-diagnostic-evidence/client-verify-clean.log) · [诊断源码差异](../../health-ai-app/artifacts/vc64-sync-diagnostic-evidence/frozen-source-diff.patch)
- 保留 7 项队列及原数据，未执行修复、清理、后端部署或 Push。香港 AI 派发在操作前后均为关闭，请求、尝试及账本计数一致。 [AI 前置核对](../../health-ai-app/artifacts/vc64-sync-diagnostic-evidence/ai-baseline-before.json) · [AI 最终核对](../../health-ai-app/artifacts/vc64-sync-diagnostic-evidence/ai-baseline-after.json)

## K60 首次快照合并修复

2026-11-27 19:37 CST，K60 用同版本 vc64 定向包执行一次「立即同步」。授权和首次快照均为 HTTP 200，`bootstrap_apply` 输出固定约束名 `nutrition_plans.version`，待处理项保持 7 条，推送和增量拉取均未发生。日志只包含白名单约束名和状态，不保存记录标识、健康内容或原始异常消息。 [约束定位日志](../../health-ai-app/artifacts/vc64-bootstrap-constraint-evidence/k60-sync-capture.jsonl)

| 快照写入对象 | 唯一约束及处理 |
| --- | --- |
| 营养计划 | `id` 是记录主键，`version` 由设备各自分配。SQLite v18 将 `version` 改为普通索引，保留既有行、版本号和 `previous_plan_id` 引用。 |
| 餐食、照片与识别来源 | 餐食按 `id` 更新，保留 `client_op_id` 唯一索引。照片 `id` 与本机路径、任务 `id` 与幂等键保持现有唯一约束。 |
| 食物与纠正 | 按当前餐食聚合替换所属子项，子项主键和纠正项的 `food_id` 唯一约束保留。其他餐食的标识冲突出错时事务回滚。 |
| 档案、体重、设置及同步版本 | 各自的主键及 `sync_entity_versions(entity_type,entity_id)` 原有幂等更新保留。每日统计和照片文件删除触发器使用原有键，远端写入保护阻止重复登记出站任务。 |

同一计划 ID 使用既有云端修订与确认规则。有待处理本机变更时，快照不会覆盖本机变更或提前认领远端修订，后续由正常推送处理。不同 ID 的计划可保留相同版本号与各自内容。已确认的有版本计划按确认时间排序，版本号用于同一时刻的排序，首页保留原有已生效判定和时钟回拨保护。删除标记继续按实体 ID 和修订处理。迁移不写业务行、出站队列或游标。留在 SQLite v17 的旧客户端仍带有旧唯一索引，若拉取具有相同版本号的不同计划，需要先升级客户端。 [迁移](../../health-ai-app/src/infrastructure/persistence/migrations.ts#L552) · [快照应用规则](../../health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts#L407) · [当前计划排序](../../health-ai-app/src/infrastructure/persistence/healthRepository.ts#L41)

隔离回归覆盖 v17 原地升级及重复迁移、失败事务回滚、本机计划变更与删除标记、首次同步、重复同步和换机恢复。本机回环 HTTPS 使用冻结版后端、独立 PostgreSQL 和合成账号，验证两台设备独立生成同版本号计划后，双方与全新设备均得到两条计划，内容一致且无重复任务。照片授权、恢复和删除回归通过，AI 请求、尝试、预留和账本均为 0。 [回环联调](../../health-ai-app/artifacts/vc65-bootstrap-merge-evidence/loopback-e2e.log)

19:46 CST，K60 使用原签名从诊断版 vc64 覆盖到 `0.4.4 / vc65`。包名、APK 字节、账号、应用 UID、机主数据目录和网络检查通过。正常启动同步中，授权、首次快照、推送、增量拉取均为 HTTP 200，本地快照应用和增量应用完成，页面显示「已同步」。本机待处理从 7 到 0，隔离和逐条失败均为 0，外键检查通过。 [原签名验包](../../health-ai-app/artifacts/vc65-bootstrap-merge-evidence/apk-verification.log) · [覆盖核对](../../health-ai-app/artifacts/vc65-bootstrap-merge-evidence/k60-install.log) · [真机诊断](../../health-ai-app/artifacts/vc65-bootstrap-merge-evidence/k60-sync-capture.jsonl)

| 对账项 | 修复前 | 修复后 |
| --- | ---: | ---: |
| 本机营养计划（已确认 / 全部） | 2 / 3 | 3 / 4 |
| 本机有效体重记录 | 1 | 2 |
| 本机有效餐食 | 0 | 2 |
| 本机餐食删除标记 | 2 | 2 |
| 云端游标 | 9 | 15 |
| 云端原有记录 | 6 | 6 个原版本全部保留 |
| 云端餐食删除标记 | 1 | 3 |

7 条操作均有服务端结果。6 条受理，包括 3 条营养计划、1 条体重和 2 条餐食删除操作。1 条档案没有已确认的基础修订，服务端返回 `already_exists`，保存本机提交为冲突归档并保留现行档案。云端原有 6 条记录无遗漏、重复键、版本改写或删除状态变化，数据代次仍为 1。照片原图队列和云端分块均为 0，此次对账覆盖业务记录及删除标记。AI 派发保持关闭，请求、尝试及账本计数不变。 [云端前置汇总](../../health-ai-app/artifacts/vc65-bootstrap-merge-evidence/hk-before.json) · [云端最终汇总](../../health-ai-app/artifacts/vc65-bootstrap-merge-evidence/hk-after.json)

只读核对确认，归档的本机档案与现行云端档案在健康输入及补充资料上确有差异，两份数据都保留。香港服务内比较只输出相等性和归档状态。本轮沿用现行云端档案，未替机主选择或合并归档内容。 [档案冲突脱敏核对](../../health-ai-app/artifacts/vc65-bootstrap-merge-evidence/hk-profile-conflict.json)

候选快照 `870e7587e907a18e51eebda0a95ada680793c890`。类型检查、Lint、架构检查、密钥扫描和生产 Bundle 检查通过，Node 968 项通过及 2 项跳过，Jest 463 项通过。验收包的脱敏摘要只在本次构建中启用，正常启动同步后只输出一轮。K60 保持联网与原账号登录。 [客户端检查](../../health-ai-app/artifacts/vc65-bootstrap-merge-evidence/client-verify.log) · [最终源码差异](../../health-ai-app/artifacts/vc65-bootstrap-merge-evidence/frozen-source-diff.patch)

## vc65 结案复核

冻结源码的计划、首页、同步控制器及仓储测试共 94 项通过。有版本号的已确认计划按确认时间排序，同一确认时间再按版本号与计划 ID 排序。旧无版本号计划的兼容规则保持原样，未确认草稿不成为当前计划。首页保留已生效判定和时钟回拨保护。测试覆盖不同计划复用版本号、较高旧版本号不会压过较新的计划、旧计划快照保留，以及隔离升级、首次同步与重复同步。历史计划通过仓储读取复核。 [客户端结案复测](../../health-ai-app/artifacts/vc65-bootstrap-merge-evidence/closeout-client-tests.log)

K60 的现行计划卡片与生产快照选出的目标一致。当天抽样未读到首页参考目标。用周条查看一个无餐食的统计日后，首页参考目标与现行计划卡片一致。最终恢复到今天并返回云同步页，20:02 再次读取仍为「已同步」。目标数值只用于内存比对。 [首页真机复核](../../health-ai-app/artifacts/vc65-bootstrap-merge-evidence/closeout-home.json)

档案归档恢复在独立合成数据集中演练。读取并认证解密冲突档案，然后用正常同步流程把恢复内容写入独立合成账号，读回结果与归档一致，原合成账号现行档案保持原样。连同既有档案合并与归档测试共 2 项通过。 [归档恢复演练](../../health-ai-app/artifacts/vc65-bootstrap-merge-evidence/closeout-archive-rehearsal.log)

- 香港现存 1 条档案冲突归档可认证解密。解密后用原操作封装重算摘要，与服务器保存的提交摘要一致。现行档案仍是冲突发生时的云端版本，与同修订的历史快照一致。K60 档案页显示的年龄、身高及体重与此现行档案比对一致。归档与现行档案内容仍有差异，生产未执行归档恢复、合并或覆盖。 [归档及真机档案比对](../../health-ai-app/artifacts/vc65-bootstrap-merge-evidence/closeout-readonly.json)
- 云端现有 4 条营养计划，其中 3 条已确认，2 条不同计划实际共用同一版本号。带 SQLite v17 唯一索引的旧客户端如果读入这两条计划，仍可能在快照或增量应用阶段回滚。USB 当前只有 K60 可核对，已确认是 vc65。香港近 24 小时另有 1 个当前有效账号产生成功登录或刷新，机主以外仍有未过期的刷新会话。服务端未保存会话对应的 APK 构建号，无法从这些活动判定是否仍在使用 SQLite v17。 [版本风险核对](../../health-ai-app/artifacts/vc65-bootstrap-merge-evidence/closeout-readonly.json) · [会话字段](../../backend/app/db.py#L97)
- K60 从 19:56 到 19:58 的 4 次读数均为「已同步」。正式包每 3 秒从队列读取 `pending` 与 `isolated` 合计，有积压会显示待同步或错误。结合 vc65 首轮实测和本轮状态，观测期间两类队列保持为 0。未点击「立即同步」。香港游标保持 15、数据代次 1，机主未新增推送批次。原账号及网络保持正常，AI 派发关闭，请求、尝试及账本计数不变。 [结案现场读数](../../health-ai-app/artifacts/vc65-bootstrap-merge-evidence/closeout-readonly.json) · [队列状态显示](../../health-ai-app/src/features/me/SyncSettingsScreen.tsx#L11)

vc65 结案归档已完成。K60 已安装 APK 与归档逐字节一致，发行证书一致，候选源码仍为 `870e7587e907a18e51eebda0a95ada680793c890`。结案仅增加复核证据和交接记录，保留原构建。校验清单以 `health-ai-app/artifacts` 为相对路径根，12 项均验证通过。 [归档 SHA-256 清单](../../health-ai-app/artifacts/vc65-bootstrap-merge-evidence/closeout-sha256.txt)
