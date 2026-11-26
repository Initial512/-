# 轻食记 0.4.2 最终集成记录

2026-11-26（Asia/Shanghai）。源码冻结在 `1ada118ea7c39bc11f517d8d690ece09ff983053`。与门禁基线 `07db895` 的差异仅为原审查报告，沿用 Node 954、Jest UI 426、隔离 PostgreSQL 455（0 跳过）及原生 JVM 22 项通过结果。冻结副本排除了工作区修改。香港仍为 0.4.0 / 0013，0.4.1 / vc55 在 `47b9f5a` 冻结。

## 验收产物

| 项目 | 实际结果 |
| --- | --- |
| OCI | `linux/amd64`，镜像 UID 10001，迁移头 0016，manifest digest `sha256:6c60224c57ec674baada0af6d1898d504b6ef3994be719deca624ac62fc7ba47`。 |
| OCI 归档 | 78,059,520 字节，SHA-256 `a481c2d145f5f0b99199f316ac0c719360330df1340245fd5063d09f1ec9277e`，核对 manifest、config 与全部层。位于 [本机验证归档](../../backend/validation-evidence/qingshiji-0.4.2-1ada118-linux-amd64.oci.tar)。 |
| 验收 APK | 0.4.2 / vc56，`hosted-internal`，`com.aihealth.mvp`，仅 `arm64-v8a`，34,542,390 字节，SHA-256 `dd3032d2be3fe85615dbff30d5a8ec06431e9d034f2a269cc21d974a0473e6e9`。[本机验收 APK](../../health-ai-app/artifacts/qingshiji-0.4.2-vc56-hosted-internal-acceptance.apk) |
| 源码与签名 | EAS 本地成功打包一次，冻结副本唯一构建配置差异为 `hosted-internal` 的 HTTPS 地址。APK 内嵌完整冻结提交，v2 发行签名证书 SHA-256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`，与 vc55 相同。 |
| APK 防护 | 实际 APK 的 ZIP、Manifest、签名、明文限制、外部深链及开发组件检查通过。实际打包的设备迁移和云备份规则各包含 9 项排除项。Hermes 产物包含隔离地址和失败保护桩，排除了生产地址和模拟账号存储实现标记。 |

首次 vc56 已覆盖到真机，操作会话结束后原临时入口返回 530。随后获准一次顺延构建，产品代码保持冻结，`b3477b328b675fbe9ecc423e7500e730887a06b1` 仅更新 Android versionCode。构建前验证公信证书、隔离 0016 和 Mock、合成账号白名单，以及同一域名跨入口进程重启。版号和构建契约定向 30 项全通过。

[vc57 验收 APK](../../health-ai-app/artifacts/qingshiji-0.4.2-vc57-hosted-internal-acceptance.apk) 为 `hosted-internal`、`com.aihealth.mvp`、arm64，34,542,382 字节，SHA-256 `e58b8bcfcb672c7733d6c6d41539b41d2bbb55a70dde910b1cac174eb15b78be`。原证书 v2 签名、Manifest、备份规则、实际 Hermes 地址与模拟账号隔离复验通过。正式包待使用生产 HTTPS 并顺延版号。

## 隔离 Linux 与 PostgreSQL

本机 VZ Linux 虚拟机，Docker 29.10.1、Compose 5.8.0、Caddy 2.11.9、PostgreSQL 17.4。候选镜像在 ARM Linux 中通过 x86_64 兼容运行器执行。生产的容器配额和网桥设置用于验收，实际资源采样仅代表此隔离环境。

- 确认 `0013 → 0014 → 0015 → 0016` 每级数据库版本。含 0.4.0 实际写入的合成档案和餐食的 0013 数据另行升级，确认记录、版本和游标逐字段相同。升级前的 0013 备份可独立还原为 0013，保留两条记录。
- 实际上传一份 518,747 字节的合成 JPEG。数据库 `pg_dump -Fc` 为 677,101 字节。还原 0016 后有 3 个加密分块，共 518,831 字节。服务进程解密下载后 SHA-256 与上传前一致，为 `a9ba37a94f83275dec529dce8f524e6731a9409bbbb1e30644b01c531576ec1f`。
- 以旧协议的协议版本、拉取和档案写入请求实测 0.4.0 与 0.4.2 可共用隔离恢复库。新版照片端点在旧服务返回 404，切回新版能下载同一份照片。独立副本另验旧版注销，旧服务返回 202，但 3 个新版照片分块仍在。0016 存在新照片后，旧镜像的可写回滚不满足删除语义。发布窗口应冻结 0016 写入并保全增量，明确恢复 0013 的回退点与恢复新版的流程，再处理流量切换。
- 两个真实 Caddy 来源写入各自限流桶，三种伪造地址均未进入数据库限流键。直连网桥的 Worker 容器提交伪造头后，仍按其容器 IP 限流。
- 两个账号并发预留同一份剩余配额时只成功一个。用户上限 429、全站上限和按实际可用空间计算的高水位 507、同账号上传准入 429 均按预期返回。使用降低的合成配额和提高的水位阈值，无需消耗整块磁盘。实际 6,041,908 字节 JPEG 完整解码、落盘及下载校验通过。API cgroup 峰值 263,688,192 字节，容器限额 536,870,912 字节。
- 同代次过期快照可重新取得。照片需单独授权，上传支持断点，另一账号读取返回 404。删除照片后第二会话读取返回 404，代次重置阻止旧请求。重新上传后主动注销，隔离库中该账号照片分块、备份记录和健康记录均归零。
- 缺健康内容密钥时 readiness 返回 503。Worker 空闲 SIGTERM 退出码 0。另在隔离 Worker 的离线 Mock 处理中发送 SIGTERM，8 秒内完成在途任务并结算为 succeeded，退出码 0，配置宽限期为 75 秒。

冻结 vc55 的实际 HTTP 客户端连接隔离 0016 后，成功注册合成账号、轮换 Token、确认旧协议、完成 Bootstrap、Push 和 Pull。冻结 0.4.2 的照片与缓存业务代码实际连到同一隔离 HTTPS 和 PostgreSQL，验证了授权前照片保留、离线排队、首块回执丢失后续传、保护在途任务、清理一致性、原字节和缩略图恢复。客户端侧使用 Node 文件适配器和 SQLite。所有照片请求均进入照片专用路由。

现场香港代理另见[最小热修复的只读核实和回滚方案](../../backend/ops/hk/PROXY_TRUST_HOTFIX.md)。未对香港应用执行修改、重载、重建、压力测试或迁移。未触发真实供应商及历史账务调整。

实测候选 API 运行 UID 为 10001。两份 API 密钥的权限均为 `0600`、属主 10001、长度 32 字节；维护进程未挂载密钥。三个应用容器均采用只读根文件系统、`cap_drop: ALL` 和 `no-new-privileges`。候选连 0013 结构时 readiness 返回 503。隔离 3 秒慢请求设定实测 3.01 秒返回 408，经过 Caddy 的 7 MiB 加 1 字节请求获 413。

## vc57 真机验收阶段

Redmi K60 专用用户的 vc57 已连隔离 0016 完成相册导入、授权、离线保存、上传 503 后跨进程续传、清理缓存后照片与缩略图恢复、食谱离线读取、单张照片与整餐删除。仅生成 1 次 Mock 识别请求。真机结果和未覆盖的分支见 [0.4.2 真机验收记录](QINGSHI_0.4.2_DEVICE_ACCEPTANCE.md)。

- 一次冷启动后自动会话刷新和续传成功，另一次恢复联网后需手动重登。该次失败的原因未确认。原公网隧道登记失效，本机代理可独立恢复 readiness。临时入口已关闭，保留 vc57 产物与已完成的证据。
- 正式发布前需补完真机相机快门、EXIF/GPS 临时文件、账号操作及第二设备回归，复核离线后的会话恢复。正式 APK 须绑定生产 HTTPS、使用发行签名和顺延 versionCode，重新核对实际清单与产物信息。
- 0013 备份恢复可用。0016 写入新照片后，旧后端可写回滚仍会留下照片分块。需确定保护增量数据的停写、恢复和重开流程。
- 香港 CRIT-01 独立热修复保留在现场预案。生产切换与热修复均需各自授权。当前香港后端仍为 0.4.0 / 0013。

## 0016 停写与前向恢复演练补记

在从 0013 升到 0016 的隔离合成库中，使用冻结镜像新建三组账号、餐食和照片。确认每组有一条餐食、一份照片及三个加密分块。维护 HTTPS 入口对刷新、同步写入、照片上传和注销均返回 `503`、`Retry-After: 60`，随后停止此库的新版 API。

旧镜像 `9c3cd52` 连接一次性副本。实验性 PostgreSQL 触发器在账号转为注销状态时删除照片备份，由外键级联删除分块。旧 API 注销返回 202，原会话返回 401，照片备份及分块归零，仍留一条健康记录。另一个合成账号执行旧版代次重置后餐食归零、代次增加，仍留一份照片备份及三个分块。完整可写回退未通过。

停止旧镜像后，新版在留存的同一 0016 库恢复。三条餐食版本和内容及三张照片大小、SHA-256 均与停写前一致，其中一张由第二个会话下载。由新版注销目标合成账号后，健康记录、备份和分块均归零，访问令牌立即失效，另两组完好。恢复流程见 [发布门禁手册](../../backend/ops/hk/RELEASE_0.4.2_PREFLIGHT.md)。

## Azure 独立测试环境

采用单独 Azure VM `48.216.241.101`，Ubuntu 24.04 / amd64。部署前有 2 核、3.3 GiB 可用内存和 26 GiB 可用磁盘，未发现既有 Web、数据库或容器服务。Ubuntu Docker 与 Compose 的安装模拟显示 0 升级、0 卸载。实际导入镜像 ID 和 16 个运行时层与冻结 OCI 完全一致。

部署位置为 `/opt/qingshi-stage`，独立 Compose 项目 `qingshi-stage` 使用专用网络、数据库卷、健康内容密钥和会话密钥。数据库仅容器内可达，API 仅监听回环 `18042`。新数据库已显式迁移到 `0016`，readiness 返回 200。公网路由禁止账号注册，合成账号通过回环 API 预置。环境采用账号认证、`PROVIDER=mock`、`ALLOW_REAL_AI=false`。一项合成 Mock 任务实际返回 202 并由 Worker 完成。

独立 `qingshi-stage-caddy.service` 负责 `https://48.216.241.101`。首次 TLS-ALPN-01 校验从 CA 侧连接超时。Azure 允许公网 TCP 443 后，Let’s Encrypt 签发包含该 IP 的证书，有效期至 2026-12-03 06:57（Asia/Shanghai）。本机系统信任链和 Android 35 WebView 默认信任均读到 readiness 200。Caddy 重启后证书序列号保持一致，原地址继续返回 200。证书状态存放在持久目录，启用 ACME 自动续期。Caddy 与容器均有重启策略，可跨操作会话保持服务。公网注册返回 404，未认证访问 `/v1/me` 返回 401。

固定入口通过后以原发行签名本地构建一份 [0.4.2 / vc58 验收 APK](../../health-ai-app/artifacts/qingshiji-0.4.2-vc58-hosted-internal-acceptance.apk)，`hosted-internal`、`com.aihealth.mvp`、`arm64-v8a`、34,542,350 字节，SHA-256 `c6ad11bfacc4d57ec4c3dcaee0c2eaa7059e48cdc9f8824fc51bd7cb875a1060`。构建提交 `d2f300c` 仅改版号，构建副本仅覆盖验收后端地址。正式包仍需使用生产 HTTPS 并顺延编号。

## vc59 正式候选冻结

- 业务源码仍冻结于 `1ada118ea7c39bc11f517d8d690ece09ff983053`。服务端沿用本节记录的 OCI 和 PostgreSQL `0016`。正式 APK 的干净源码提交 `eda159b9adaa2d062378a38882886cb0a7c0269f` 在 vc58 基础上只更新 versionCode。工作区原有修改未进入构建。
- [0.4.2 / vc59 正式候选 APK](../../health-ai-app/artifacts/qingshiji-0.4.2-vc59-hosted-internal.apk) 采用原发行签名、`hosted-internal`、`com.aihealth.mvp`、`arm64-v8a`。产物 34,542,354 字节，SHA-256 `c71a44997449043e82e158c8184ee1666c17ff513447c4f1a2f28b4f2044dcf0`。签名证书 SHA-256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`。核对实际 APK 内嵌生产地址 `https://47.76.54.27`、源码提交、Manifest、非明文传输、防备份规则和编译产物隔离。K60 保留 vc58 验收包。
- [vc58 真机验收](QINGSHI_0.4.2_DEVICE_ACCEPTANCE.md) 补齐 K60 与 AOSP 的实际会话恢复、并发冲突、照片恢复和删除、已有目标文件替代、相机快门、EXIF/GPS 回收及账号注销和任务取消。结束专用 SSH 会话后，再以公信证书访问 Azure readiness，仍返回 200。
- 正式分发前，香港需在获批窗口执行停写、备份、到 `0016` 的迁移和服务验收。回退以保留 `0016` 及升级后增量的前向恢复为准。香港 `CRIT-01` 最小热修复保持独立授权。当前生产仍为 0.4.0 / 0013。

## 香港正式生产升级与验收（2026-11-26）

在获批维护窗口于香港 ECS（`47.76.54.27`）同窗完成 0.4.2 正式升级与 `CRIT-01` 代理信任修复，保持 Mock 模式、`ALLOW_REAL_AI=false` 与派发关闭，未触发真实付费 AI，未修改历史 ¥2.20 `unknown`，未触碰真实用户数据。

### 升级、备份与迁移实测

| 项目 | 实际结果 |
| --- | --- |
| 镜像与配置 | 冻结归档 `qingshiji-0.4.2-1ada118-linux-amd64.oci.tar`（SHA-256 `a481c2d145f5…1ec9277e`）上传至 `/var/backups/qingshiji-hk-0.4.2-20261126/` 并 `docker load` 导入。`RepoDigests` 为 `qingshiji-backend@sha256:6c60224c57ec674baada0af6d1898d504b6ef3994be719deca624ac62fc7ba47`，revision `1ada118ea7c39bc11f517d8d690ece09ff983053`。无网络只读冒烟确认 UID `10001(app)`、`alembic heads` 为 `0016 (head)`。 |
| 维护停写 | `/etc/qingshi-caddy/Caddyfile` 切换为 `503` + `Retry-After: 60`（旧配置快照 `ed76e6c5…65b19` 已留存），优雅停止 Worker、维护进程和 API。确认 `pg_stat_activity` 0 应用连接、`active_leases=0`、`ai_requests` 18 条全部 `succeeded`。 |
| `0013` 最终备份与隔离恢复 | `qingshi-0013-final.dump` 237,214 字节，SHA-256 `20f85b8418d747afaedde7a474ebb3dd7e914b47fc92ba46a75d8df9db5ce29b`，`pg_restore --list` 194 行。在 `--network none` 临时 PostgreSQL 17.4 容器执行 `pg_restore --single-transaction --exit-on-error`，34 张表行数、`ai_reservations` 与 `budget_accounts` 逐项比对 0 差异。两份加密密钥原样保留并备份副本（`content.key` `kid=a8138e05c82ec7b1`，`health-content.key` `kid=bb06d7964522bc47`）。 |
| 网桥切换与逐步迁移 | 停 DB 并重建 `qingshi-hk_default` 为 `172.30.47.0/24`（网关 `172.30.47.1`，无路由冲突），保留 `qingshi-hk_pgdata` 卷。在 `lock_timeout=5s` 约束下显式执行 `alembic upgrade 0014 → 0015 → 0016`。表数由 34 增至 36（新增 `meal_photo_backups`、`meal_photo_chunks`，含 `ON DELETE CASCADE` 外键），8 项 `0013/0014/0016` 索引全部 `indisvalid=indisready=indislive=true`。34 张既有表计数与账务 0 变化。迁移后备份 `qingshi-0016-post-migrate.dump` 242,605 字节，SHA-256 `b628bf8a793f05893fe86c558c3cb4ca1f181d181443fe90d07d1bdd8fbf4147`。 |
| 服务启动与代理信任 | 依次启动 0.4.2 `api`（healthy、`--forwarded-allow-ips=172.30.47.1`）、`worker` 与 `account-maintenance`，三者均以 UID `10001`、只读根文件系统、`cap_drop: ALL`、`no-new-privileges`、最小密钥挂载运行，重启计数均为 0。部署最终 Caddyfile（`/etc/qingshi-caddy/Caddyfile` SHA-256 `7e21e7b331ae7db24df29bdc4beb74d9ffa449ebe726b7a64764576fae0aa5d3`），Let’s Encrypt IP 证书有效至 `2026-12-01 16:30:17 GMT`（`2026-12-02 00:30:17 CST`），公网 `/health/ready` 返回 `200` 且携带 `Strict-Transport-Security`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`。 |

### 低负载生产验收（合成账号，0 压测、0 真实 AI）

- **CRIT-01 来源隔离实测**：分别从开发机公网 IP 与香港主机（`47.76.54.27`）附带伪造 `X-Forwarded-For` / `X-Real-IP` / `Forwarded` 头发送少量登录探针，在 API 容器内以现网 `AUTH_PEPPER` 核对 `auth_rate_limits` HMAC 键：`172.30.47.1`、`172.18.0.1`、`unknown` 及全部 9 个伪造 IP 命中数为 `0`；香港源 IP `47.76.54.27` 独立落桶（count `1`），开发机附带新伪造头时原真实 IP 桶由 `6` 增至 `7`。
- **旧客户端基础兼容**：合成账号 B（`2026-11-23.1` 旧协议）完成注册、`/v1/me`、读取 321 道 `/v1/recipes`、无照片健康同步（consent/bootstrap/push/pull）全部通过；尝试照片授权按预期返回 `403 photo_policy_required`。
- **0.4.2 全闭环与注销清理**：合成账号 A（`2026-11-26.1`）完成多设备登录、refresh 轮换及旧令牌重放拦截（重放触发会话撤销返回 `401`）；未授权上传照片返回 `403`；照片授权后完成 270,817 字节合成 JPEG 两分块断点续传（含空块偏移探测）、`/v1/sync/photos/verify` 回执、第二设备跨端下载恢复（SHA-256 逐字节一致）；账号 B 跨账号读取返回 `404`；单张照片删除同步到第二设备且下载返回 `404`；最终两合成账号执行 `DELETE /v1/me` 返回 `202`，所有会话立即 `401`，数据库复核两账号健康记录、版本、照片备份、加密分块与有效会话全部归零（全库 `meal_photo_backups=0`、`meal_photo_chunks=0`）。首次脚本试跑因测试脚本遗漏照片描述符 `meal_id`/`byte_size` 字段在上传前返回 `404`，修正测试载荷后全量通过（试跑未触碰真实用户或写入照片分块）。
- **配额、账务与保留环境**：生产磁盘可用 `31,491,817,472` 字节（约 29.33 GiB，远高于 `10 GiB` 水位），配额配置为全站 8 GiB / 100,000 对象、单账号 1 GiB / 10,000 对象；`real-ai-status` 确认 `dispatch_enabled=false`、`unknown_reservations=1`、历史 ¥2.20 `unknown` 与 `global.spent=12743200` 未变化，`ai_requests=18`、`ai_attempts=18`；Azure 独立测试环境（`https://48.216.241.101/health/ready`）仍返回 `200`，0.4.1 / vc55 冻结归档原样保留。
- **正式包分发结论**：冻结 `0.4.2 / vc59` 正式 APK（SHA-256 `c71a44997449043e82e158c8184ee1666c17ff513447c4f1a2f28b4f2044dcf0`）无需重建或升号，确认可以分发；机主 App 的启用、安全重登与真实健康数据同步仍遵循原授权边界。回退严格遵循 [发布门禁手册](../../backend/ops/hk/RELEASE_0.4.2_PREFLIGHT.md) 的停写、保留 `0016` 及前向修复恢复路径。

### 正式发布收尾核验（2026-11-26）

- **遗留试跑账号清理**：核实 2 个验收试跑账号身份（`5686a069-6326-4452-9cfc-a25ac939fe4d` / `qs042-legacy-1795683823@example.invalid`、`d1d736b8-d079-4014-878e-fa43d6bcde8b` / `qs042-accept-1795683823@example.invalid`），经正常账号注销流程置为 `deleting`（30 天保留期）、撤销全部会话、消费挑战并由 `delete_user_content`/`delete_user_sync` 清理内容，写入 `deletion_requested` 审计，未做手工 SQL 删除。全部 4 个 `qs042-%@example.invalid` 账号均为 `deleting` 且记录/照片/会话/挑战为 0，现网活跃用户恢复 `23`、健康记录 `74`。
- **K60 正式 `vc59` 覆盖安装**：在 `9bf4704`（`mondrian`）以 `adb install -r` 原签名覆盖安装冻结 [qingshiji-0.4.2-vc59-hosted-internal.apk](../../health-ai-app/artifacts/qingshiji-0.4.2-vc59-hosted-internal.apk)（不卸载、不清除数据）。安装前后 User 0（`491802`/`1956766`）、User 11（`6585361`/`3712154`）、User 12（`6597845`/`6597849`）的 CE/DE 数据目录 inode 均未变化；机主 User 0 App 随即保持 `force-stop` 与 `disabled-user` 状态，等待机主本人确认启用和登录。
- **香港 HTTPS 证书自动续期与服务核查**：`qingshi-caddy.service` 处于 `active (running)`，已启用 `47.76.54.27` 自动 TLS（TLS-ALPN-01）与后台维护；证书持久目录 `/var/lib/qingshi-caddy/caddy/certificates/acme-v02.api.letsencrypt.org-directory/47.76.54.27/` 权限 `0700 qingshi-caddy:qingshi-caddy`，当前证书序列号 `053A3EEAEA9F44F193296F7AD79C3D715119` 有效至 `2026-12-01 16:30:17 GMT`（`2026-12-02 00:30:17 CST`），ACME ARI 已排期续期窗 `2026-11-28T07:24:08Z–10:34:57Z`（选定时间 `09:23:30Z` / `17:23:30 CST`）。4 个生产容器运行稳定且 0 重启，磁盘可用 30G（使用率 22%），可用内存 2443 MiB。
- **真实 AI 正式开放方案**：已整理 [REAL_AI_LAUNCH_PLAN.md](../../backend/ops/hk/REAL_AI_LAUNCH_PLAN.md)，涵盖密钥轮换、四重外联门禁、用户/全站额度与次数上限、3 类自动熔断与人工回退、费用对账及历史 ¥2.20 `unknown` 处置，并标注 0.4.2 代码中 `ENVIRONMENT=production` 与 `PROVIDER=deepseek` 互斥及 `MAX_GRANT_SENDS=100` 的前置评估点；真实 AI 仍保持关闭。

### 机主离线恢复核验与真实 AI 开放候选（2026-11-26）

- **K60 机主 App 离线恢复与核验**：先将 K60（`9bf4704`）置为完全断网（`airplane_mode_on=1`、`wifi_on=0`、`mobile_data=0`、`Active default network: none`）后，恢复启用 User 0 的 `com.aihealth.mvp`（`0.4.2 / vc59`）并离线启动核验。首页（`今天 11月26日`，目标 `2,500 kcal`，宏量目标完整）、历史餐食及照片（11月23日 22:39 加餐记录及详情页 `本机餐食照片` 渲染正常）、健康档案与营养目标、`关于轻食记 0.4.2` 及 `云同步 需重新登录` 均正常。User 0 数据目录 inode 保持原值（`491802`/`1956766`），设备保持完全断网状态等待机主本人确认联网、重登及同步授权。
- **真实 AI 开放后端准备（提交 `3b569ec`，仅改后端，未重建 APK）**：
  - 修复 `config.py` 中 `ENVIRONMENT=production` 与 `PROVIDER=deepseek` 互斥（`api` 禁止声明 DeepSeek 密钥路径，`worker` 必须声明，`account-maintenance` 保持 Mock）；保持 `LIVE_NETWORK_APPROVED = False`，生产 `worker` 实时通过 `RealVisionProvider` 在 `preflight()` 与 `LiveHTTPSTransport.post()` 建连前复验 `policy.json` 并 fail-closed，`worker.py` 在 `ProviderDisabled` 时 `abort_unsent` 释放预留。
  - 新增 [compose.release.deepseek.yaml](../../backend/ops/hk/compose.release.deepseek.yaml) 及 [check_release_config.py](../../backend/ops/hk/check_release_config.py) 的 `release-deepseek` 校验模式；保持 `MAX_GRANT_SENDS = 100` 不变。
  - 验证证据：`ruff check .` 通过；本地隔离 PostgreSQL 17.4 全量 **458 项通过、0 失败、0 跳过**（含 30 项 `test_pg_` 并发场景）；另在独立 PG 17.4 上完成 `ENVIRONMENT=production` + `PROVIDER=deepseek` + `FakeConnection` 端到端回归（`recipe` 与 `recognition` 各 1 次结算、`send_limits` 限次 503 拦截、`stop-dispatch` 与过期 `policy.json` fail-closed 均通过，真实外联 0 次）。
  - 冻结新后端候选镜像：[qingshiji-0.4.2-3b569ec-linux-amd64.oci.tar](../../backend/validation-evidence/qingshiji-0.4.2-3b569ec-linux-amd64.oci.tar)（78,059,520 字节，归档 SHA-256 `2ad8a95aac1e8768f41f8b29ebe648a5cde0c46b89f73925c9fcde16f1e56d73`，manifest digest `sha256:93dbbbb5aa6c5d71e52b320e51d212a0230265ee916d7280379f5bae02892120`，16 层与 `diff_ids` 及 29 个 `/app/app/*.py` 逐字节校验通过）。
  - **边界与待补项**：本轮未部署香港生产、未开启真实 AI 派发、未产生付费请求、未修改历史 ¥2.20 `unknown`、未 Push；Azure 公网 `https://48.216.241.101/health/ready` 仍返回 `200`，因本机未配置 Azure SSH 密钥/别名（前次专用 SSH 会话已结束），Azure 容器侧导入 `3b569ec` 镜像及替身回归待补齐 Azure SSH 入口后执行。
