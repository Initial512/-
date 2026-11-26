# 轻食记（0.4.2 / `fd0fe3c`）全量代码质量与安全审查报告

- **审查日期**：2026-11-26（Asia/Shanghai）
- **审查对象**：`/Users/initial512/Desktop/AI健康APP`（`master` 分支，基线提交 `fd0fe3c50388ab8c799cab2ff4f95a9ba9039bcb`，版本 `0.4.2` / Android `vc56`）
- **冻结基线状态**：`0.4.1 / vc55` 冻结候选（`47b9f5a`）及现存工作区未提交改动均保持原样，本轮严格执行只读审查与隔离验证，未修改任何业务源码。
- **工作区说明**：审查期间工作区存在并行进行中的未提交 UI 重构（涉及 `AccountScreen.tsx`、`authValidation.ts`、`MealResultScreen.tsx`、`MealRoute.tsx`、`mealRepository.ts`、`useRecipeSession.ts` 等 20 余文件）。本文**全部缺陷均以已提交基线 `fd0fe3c` 为锚点核对行号**；仅存在于工作区未提交改动中的观察项会显式标注「仅当前工作区」。

---

## 一、执行摘要与发现统计

本次独立全量审查覆盖全部第一方源码（FastAPI 后端 28 个应用模块 + 15 个迁移脚本 + 运维/部署配置、React Native/Expo 客户端 219 个源码模块、Android Kotlin 原生模块 `photo-temp` / `native-config`、5 个 Expo 配置插件、构建/审计脚本及前后端全量测试套件），并对高风险问题在隔离环境中完成了最小化复现验证。

| 严重程度 | 数量 | 核心风险领域 |
| --- | ---: | --- |
| **Critical** | 2 | 香港反代与 Uvicorn 信任边界失配导致全站认证限流击穿；0.4.2 照片备份无配额/格式校验且 `/photos/verify` 存在 200 MiB 内存与锁放大（可致 OOM 与磁盘耗尽） |
| **High** | 16 | 0.4.2 照片删除冲突脑裂、云同步代次切换数据复活、`clearAllData` 跨模式跳过删库、`linearSuperseded` 丢失本机编辑、`AccountSession` 令牌轮换 TOCTOU 销毁新令牌、未认证 4 槽位 DoS、用户取消 AI 触发全站熔断、`RealVisionProvider` 绕过 `LIVE_NETWORK_APPROVED` 门禁、PG 预算授权与 Worker 死锁、托管任务不可中止卡死维护锁 60s、维护锁旁路、`useJobQueue` 并发吞通知、`AccountBoundary` 无锁删数据集、`expoFileOps.writeVerified` 零覆盖缺陷与生产包打入 `mock.ts`、`PhotoTempModule` 泄漏文件锁滞留 EXIF 原图、PG 并发测试在 SQLite 下静默跳过 |
| **Medium** | 19 | 0.4.2 恢复缺缩略图与 `MealThumbnail` 卡死占位图、设置页重复触发 3 轮全量校验与长事务回滚不一致、食谱缓存无限增长与多余云同步触发、跨代次 `operation_id` 重放、同步接口会话撤销 TOCTOU、`Auth.purge` 并发 500、`validate_payload` 递归栈溢出 500、Argon2id 持锁持连接、香港 `ENVIRONMENT=test` 与 `/health/ready` 探活不全、容器/Caddy/Worker 优雅停机缺口、`decode_jpeg` 失效、`/cancel` 预抢全局锁、心跳遇错永久退出、`budget_policy` 幻读与全历史锁、`AccountSession` 状态不通知 UI、托管队列恢复漏描述/饥饿/残标记、同步复活餐食与保留清理缺陷、`RecordsDataController`/`MealRoute` 状态卡死与串餐、前端生命周期/动画/双点竞态、Android 明文流量/深链/脚本与契约漂移 |
| **Low** | 10 | 运维脚本单批退出与优雅停机、时间边界、合并后体积复检、错误码映射、NUL 字节 503、`FileTestMailbox` `/tmp` 路径、客户端细粒度逻辑与锁/资源边界、iOS 恢复触发失效、无用依赖 `@react-native-community/datetimepicker` |
| **Info** | 5 | 休眠密码重置路由、冗余索引与 Y2038 整数时间戳、`TRUNCATE` 触发器缺口、工作区临时 `blat` 文件及未提交 UI 重构漂移 |

> **核心结论**：项目在安全意识、密钥托管、加密信封（AES-256-GCM + AAD）、单次派发幂等及 0.4.1 性能约束方面具备明显高于一般 MVP 的工程水准；但 **0.4.2 新增的照片云存储/缓存链路、云同步异常恢复路径、香港 Docker/Caddy 边界配置及客户端并发状态机** 中仍存在多个可在生产或异常并发下引发全站不可用、数据复活/脑裂或磁盘/内存耗尽的实质性缺陷，**不宜在修复 P0/P1 项之前直接发布 0.4.2**。

---

## 二、0.4.2 专项审查核查结论（照片云存储、缓存清理与食谱持久化缓存）

下表逐条回答 0.4.2 专项审查的 10 项核心关注点，并索引至正文对应问题编号：

| # | 核查项 | 结论 | 详细依据与关联缺陷 |
| --- | --- | --- | --- |
| 1 | 未授权历史照片是否可能被意外上传或清除 | **通过（设计成立）** | SQLite v16 触发器 `queue_new_photo_backup`（`migrations.ts:520-524`）仅对「已存在 `meal_photo_backup_consent` 之后新插入」的 `meal_photos` 写 `meal_photo_backup`；历史照片不在该表中，既不会进入上传队列（`mealPhotoCloud.ts:141-146`），也不会通过 `eligible()`（`mealPhotoCloud.ts:256-261`）被清缓存删除。需注意：若用户对单张已上传照片在另一端通过下载恢复，`download()`（L247）会在本机写入 `meal_photo_backup`，此行为针对已云端存在的照片，未涉及未授权历史照片。 |
| 2 | 服务端持久化成功的确认是否可靠 | **基本可靠，但有性能与边界缺陷** | 服务端 `upload()` 在同一事务写入 `MealPhotoChunk` 并递增 `received`，收满 `byte_size` 时解密全部块计算 SHA-256（`meal_photos.py:268`），校验失败则清空分块重置 `received=0`；客户端 `confirmedCache()` 在清除前额外调用 `/v1/sync/photos/verify` 复核。**但存在两项问题**：① `/photos/verify` 未去重且每批最多 25 张全量解密（`CRIT-02`）；② `clearCache()` 在 `withMaintenance` 之外调用 `confirmedCache()` 且与后台同步/删照存在锁边界缝隙（`HIGH-11`、`MED-02`）。 |
| 3 | 清除缓存是否存在误删唯一照片副本的风险 | **单设备低风险，跨并发/事务异常存在不一致风险** | 未确认备份的照片不会被 `eligible()` 选中；`processCache()` 清除前校验 `digests.get(id) === sha256` 及磁盘文件 `size`/`sha256`。**但存在两处隐患**：① `processCache()` 将整批文件 `unlink` 放在同一个 SQLite 写事务内（`mealPhotoCloud.ts:290-309`），中途任意异常会回滚 SQLite 状态为 `local_saved`，而先前文件已被删除（`MED-02`）；② 跨设备若在 `confirmedCache()` 与 `processCache()` 窗口内重置云端且尚未同步，本地虽已清除但随后同步也会因 `generation_changed` 重置本机。 |
| 4 | 正在上传、下载、识别或编辑的照片是否受到保护 | **部分保护，存在缺口** | `available` SQL（`mealPhotoCloud.ts:23-30`）排除了 `queued/retry_wait/processing` 任务、待确认 `append_review`/`replace_review`、待处理 `retake_operations` 及共享 `relative_path`，且 `eligible()` 排除了 `this.active` 与 `this.downloads`。**缺口**：① 未排除 `retiredReplaceJob`（`LOW-07`）；② `removeMealPhoto()` 无法感知 `photoCloud.active`/`downloads` 且绕过 `withLocalActivity`（`HIGH-11`）；③ 缓存清除后用户离线对 `failed_final` 餐食点重试/纠错会因本地文件缺失失败，未提示需联网恢复。 |
| 5 | 断点续传是否存在重复写入、文件损坏及跨账号问题 | **跨账号隔离良好；存在格式缺失与客户端内存/覆盖边界** | 服务端按 `(user_id, meal_id, photo_id, offset)` 主键与 `offset == row.received` 严格顺序写入，密文 AAD 绑定 `(user_id, "meal_photo", meal_id, offset, photo_id)`，跨账号隔离严密；但服务端不校验内容为真实图片（`CRIT-02`），客户端 `upload()` 整文件 `readBase64`、`download()` 整文件 `chunks.join('')` 在 8 MiB 上限下存在 ~21–42 MiB 内存峰值，且 `expoFileOps.writeVerified` 在目标文件已存在时 `temp.move(target)` 存在失败风险（`HIGH-14`）。 |
| 6 | 下载时的大小与 SHA-256 校验是否完整 | **业务调用完整，底层实现存在薄弱点且零真机适配单测** | `mealPhotoCloud.ts:219-221` 校验每块 `offset/data.length/sha256/byte_size`，`writeVerified()` 落 `.part` 临时文件后校验 `temp.size === size && hash.startsWith(sha256)`。但 `expoFileOps.writeVerified` 使用 `startsWith` 而非按模式严格匹配 64 位摘要（传入空串将恒真）、`ensureDir` 在无 `/` 路径下行为异常，且全量单测只测了 Node 替身 `nodeFileOps`，从未执行 `expoFileOps.ts:77-99`（`HIGH-14`）。 |
| 7 | 云端照片删除、注销及孤立文件清理是否可靠 | **注销可靠；单张照片删除存在冲突脑裂** | 账号注销（`auth.py:465` → `delete_user_sync` → `purge_photos`）与云端重置在同一事务物理删除 `MealPhotoChunk` 与 `MealPhotoBackup`；整餐删除在服务端调用 `purge_photos`。**严重缺陷**：当本机删除单张照片同时餐食发生同步冲突时，服务端保留旧照片字节，客户端 `applyMeal` 又跳过 `local.status === 'deleted'` 且清空 `sync_outbox`，造成**本机已删而云端及他端永久残留**的脑裂（`HIGH-01`）；另 `clearAllData` 漏清 `meal_photo_file_deletions` 表（`LOW-07`）。 |
| 8 | PostgreSQL 照片存储是否引入新的长事务、内存放大及磁盘耗尽风险 | **存在显著高危风险（已复现）** | ① 零每用户/全局字节或张数配额，零图像格式校验，单账号即可填满香港 29.5 GiB 磁盘（`CRIT-02`）；② `/photos/verify` 未去重且每请求可解密 25×8 MiB = 200 MiB，全程持 `users FOR UPDATE` 长事务并占满 4 个全局槽位，极易打爆 `api` 容器 `512m` 内存上限（`CRIT-02`、`HIGH-06`）；③ 删除 `BYTEA` TOAST 仅标死元组不立即归还 OS 空间，高熵密文不可压缩且放大 WAL。 |
| 9 | 食谱缓存是否存在过期、损坏、更新失败和无限增长问题 | **存在无限增长、残留文件与多余同步触发** | 5 分钟 TTL、损坏 JSON 容错、封面 SHA-256 前缀校验与版本更新失败保留旧封面均已实现；**缺陷**：① `app_settings` 食谱详情与 `recipe-covers/*.webp` 无条目数/体积上限、无 LRU/TTL 淘汰、下架食谱永不清理（`MED-03`）；② `clearAllData` 删 `app_settings` 却遗留 `recipe-covers/*.webp` 孤立文件；③ 走 `instrumentCloudSyncWrites` 包装库，每次看食谱都触发多余云同步 `/v1/sync/pull`；④ 缺 `Content-Length` 时 `arrayBuffer()` 无流式字节上限。 |
| 10 | 是否破坏 0.4.1 已完成的性能优化及数据一致性保障 | **存在局部回退** | ① `photoCloud.restore()` 只恢复主图不重建 `.thumb.jpg`，导致回看后的餐食在首页/饮食页每次退化解码 2048px 全图，且 `MealThumbnail` 卡死占位图、恢复后不刷新列表快照（`MED-01`）；② 打开「通用设置」即自动触发全量 `/photos/verify`，清除缓存再触发 2 轮（`MED-02`）；③ `instrumentCloudSyncWrites` 在管理模式下叠加 `due_check` 形成每 30 秒双次 `/v1/sync/pull`（`LOW-06`）。 |

---

## 三、全量审查发现详情

> **证据可信度标注说明**：
> - **已确认（隔离复现）**：已在隔离环境通过 Python / Node 最小化脚本或 `apkanalyzer` 实测复现。
> - **已确认（代码与调用链验证）**：已逐行通读源码及全部调用方、约束与配置交叉确认。
> - **待复核**：需特定外部/真机运行时环境进一步确认的观察项。

---

### A. Critical 级别问题（2 项）

#### [CRIT-01] 香港反代 Caddy → Docker Bridge 与 `--forwarded-allow-ips=127.0.0.1` 失配，导致全站共享单一 IP 限流桶（40次/15分钟）
- **严重程度**：Critical ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`backend/compose.yaml:19`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/compose.yaml#L19)
  - [`backend/ops/hk/Caddyfile:19`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/Caddyfile#L19)
  - [`backend/ops/hk/compose.yaml:36-37`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/compose.yaml#L36-L37)
  - [`backend/ops/hk/compose.release.yaml:16-17`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/compose.release.yaml#L16-L17)
  - [`backend/ops/hk/check_release_config.py:22-23`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/check_release_config.py#L22-L23)
  - [`backend/app/auth.py:68-102`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/auth.py#L68-L102)
- **相关代码与实际调用链**：
  `Caddy (宿主机) -> reverse_proxy 127.0.0.1:8000 -> Docker bridge NAT (源 IP 变为 172.x.0.1) -> uvicorn ProxyHeadersMiddleware(trusted_hosts=["127.0.0.1"]) -> auth.rate()`
  ```yaml
  # backend/compose.yaml:19 (默认 bridge 网络，非 host 模式)
  ports: ["127.0.0.1:${M1_API_PORT:-8000}:8000"]
  # backend/ops/hk/compose.release.yaml:16-17
  - --proxy-headers
  - --forwarded-allow-ips=127.0.0.1
  ```
  ```python
  # backend/app/auth.py:70-71
  peer = request.client.host if request.client else "unknown"
  limits = [(action + ":ip:" + peer, 40), (action + ":subject:" + subject, 8)]
  ```
- **问题产生原因**：
  `api` 容器运行在 Docker 默认 bridge 网络下，通过 `127.0.0.1:8000:8000` 暴露端口。宿主机 Caddy 转发至 `127.0.0.1:8000` 后，经 `docker-proxy` / bridge DNAT 进入容器的 TCP 对端地址是 Docker 网桥网关 IP（如 `172.18.0.1`），而非容器内部的 `127.0.0.1`。Uvicorn `ProxyHeadersMiddleware` 仅当 `client_addr[0] in trusted_hosts` 时才解析 `X-Forwarded-For`，因此会静默忽略 Caddy 注入的所有转发头，导致所有请求的 `request.client.host` 恒为网桥网关 IP。（对比 `ops/staging/compose.yaml:33-39` 为容器内 Caddy 分配了静态 IP 并精确放行该 IP。）
- **触发条件及影响范围**：
  1. **正常业务自触发故障**：`access_ttl_seconds=600`（10 分钟），仅超过 27 名活跃用户在线即会在 15 分钟内耗尽 `refresh:ip:<gateway>` 的 40 次配额，触发全站大规模 `429 rate_limited`。
  2. **极低成本未认证全站 DoS**：任意外部攻击者在 15 分钟内发送 41 次失败登录/注册/刷新请求，即可将全站所有用户锁定在登录、注册、令牌刷新之外长达 15 分钟。
- **复现或验证证据**：
  在 `backend/.venv` 中直接调用 `uvicorn.middleware.proxy_headers.ProxyHeadersMiddleware(app, trusted_hosts=["127.0.0.1"])`，传入 `client=("172.18.0.1", 50000)` 与 `X-Forwarded-For: 203.0.113.5`，实测输出：
  `Bridge peer 172.18.0.1 with trusted_hosts=['127.0.0.1'] -> observed client: 172.18.0.1`（完全未解析真实客户端 IP）。
- **建议修复方案**：
  - 将 Caddy 纳入 Compose 专用固定子网并使用静态 IP（参考 `ops/staging`），或为 Compose bridge 定义固定子网/网关并将 `--forwarded-allow-ips` 精确配置为该网桥网关 IP（严禁使用 `*`）。
  - 在 `ops/hk/Caddyfile` 中显式覆盖与清理转发头：`header_up X-Forwarded-For {http.request.remote.host}`、`header_up -Forwarded`、`header_up -X-Real-IP`。
  - 同步更新 `check_release_config.py:23` 与 `test_review_regressions.py:121`，并在发布前做双源 IP 限流隔离探测。
- **修复风险及优先级**：**P0（0.4.2 发布前必解）**。修复需同步核对香港主机网络拓扑，修改不当若误配 `*` 会引入 IP 伪造绕过限流风险，须配合精确单一可信代理 IP 与 Caddy 覆写头。

---

#### [CRIT-02] 0.4.2 照片备份与同步快照无存储配额/格式校验，且 `/v1/sync/photos/verify` 存在 200 MiB 内存/CPU/锁放大（可致容器 OOM 与磁盘耗尽）
- **严重程度**：Critical ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`backend/app/meal_photos.py:27, 142-192, 226-319`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/meal_photos.py#L27)
  - [`backend/app/health_sync.py:97-106, 231-269, 849-858`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/health_sync.py#L231-L269)
  - [`backend/ops/hk/compose.yaml:5, 43`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/compose.yaml#L5)
  - [`backend/ops/hk/MEAL_PHOTO_STORAGE_0.4.2.md:3, 15`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/MEAL_PHOTO_STORAGE_0.4.2.md#L3)
- **相关代码与实际调用链**：
  `POST /v1/sync/photos/upload` → `authorize()`（`locked_active_user` + `authorized_head` 双重锁 `User FOR UPDATE`）→ 无配额无图像校验直接存 8 MiB 加密块；
  `POST /v1/sync/photos/verify` → 同一事务持 `User FOR UPDATE` + 占全局 `photo_storage_slots` → 循环 25 个 `PhotoRef`（不去重）→ `verified()` 拉取全部 `MealPhotoChunk` 并逐块 AES-256-GCM 解密计算 SHA-256；
  `POST /v1/sync/bootstrap`（`snapshot_id=None`）→ 无上限复制用户全部 `HealthRecord` 至 `HealthSyncSnapshotItem` 且永不清理。
  ```python
  # backend/app/meal_photos.py:297-315
  @router.post("/photos/verify")
  def verify(body: Annotated[list[PhotoRef], Field(min_length=1, max_length=25)], who=Depends(principal)):
      ...
      with Session(sync.engine) as db, db.begin():
          authorize(db, who, body[0])  # 持 users FOR UPDATE 直至 25 张全解密完成
          for photo in body:           # 未对 photo_id 去重
              key, row = find(db, user_id, photo)
              if verified(db, key, row):  # 全量读取并 AES-GCM 解密最高 8 MiB/张
                  confirmed.append(str(photo.photo_id))
  ```
- **问题产生原因**：
  1. **零存储配额 & 零图像校验**：`upload()` 仅限制单张 `<= 8 MiB`，既无单用户总字节/张数配额，也无全站存储硬上限，且不像 AI 接口调用 `decode_jpeg()`，接受任意二进制数据。香港服务器 `/dev/vda3` 剩余仅 `29.5 GiB`（与 `/var/lib/docker` 和 `/var/backups` 共盘），净预算仅约 `9.8 GiB`。
  2. **40,000x 放大 & OOM / 长事务锁**：`/photos/verify` 接受 25 条重复指向同一张 8 MiB 照片的引用（请求体仅 ~5 KB），单请求强制 PostgreSQL + FastAPI 读取并解密 200 MiB 数据（`db.scalars(...)` 无 `yield_per` 整批拉入进程内存），在 `api` 容器 `mem_limit: 512m` 下仅需 2–3 个并发请求即可触发 OOM Killer，同时长时间持有 `User FOR UPDATE` 阻塞该账号所有认证与同步请求。
  3. **同步快照表无限膨胀**：`HealthSyncSnapshot` / `HealthSyncSnapshotItem` 无单设备上限、无限流且从未纳入任何定时清理任务（即便 `/v1/sync/reset` 也保留 `HealthSyncSnapshot` 元数据行），恶意或故障客户端反复调用 `bootstrap` 可按 $N \times K$ 倍数膨胀 PostgreSQL。
- **触发条件及影响范围**：
  任意可自注册账号（`/v1/auth/register` 无需邮箱验证）即可：① 上传任意 8 MiB 二进制填满香港 29.5 GiB 磁盘致 PostgreSQL 与整机宕机；② 用 5 KB 请求触发 200 MiB 解密致 `api` 容器 512 MiB OOM 崩溃；③ 反复 `bootstrap` 膨胀快照表。正常多照片用户打开「通用设置」也会触发高负载长事务（见 `MED-02`）。
- **复现或验证证据**：
  在隔离 SQLite TestClient 中实测：
  - 上传非图像字节 `b"NOT-A-JPEG-ARBITRARY-BINARY-BLOB" * 10` 返回 `200 {'offset': 320, 'complete': True, ...}`。
  - 向 `/v1/sync/photos/verify` 发送 `[ref] * 25`（同一照片重复 25 次），返回 `200` 且 `len(confirmed) == 25`，服务端执行了 25 次全量分块读取与 AES-GCM 解密。
- **建议修复方案**：
  - 为 `meal_photo_backups` 增加单用户配额（如总字节上限 200–500 MiB、总张数上限）与全局字节水位硬熔断，超限返回 `429`/`507`；上传首块或完成时校验真实 JPEG/WebP 魔数与可解码性。
  - 在 `/photos/verify` 对 `PhotoRef` 去重；将完整性校验收敛到上传完成瞬间并落库 `verified_at`/`complete` 标记（`/verify` 改为只读核对元数据 + 块计数/总长，无需每次重解密 200 MiB），或至少流式分块并限制单次校验总字节且改用 `FOR KEY SHARE` / 无锁快照读取，移除 `authorize()` 对 `User` 的重复加锁。
  - `bootstrap()` 创建新快照时清理同 `(user_id, device_id)` 旧快照，并在 `account_maintenance` 中增加过期快照（如 24h）批量清理与 `/bootstrap` 限流。
- **修复风险及优先级**：**P0（0.4.2 发布前必解）**。配额阈值需与产品策略对齐；若 `/verify` 改为元数据校验，须确保块完整性受数据库事务与外键 `CASCADE` 保障（服务端磁盘静默位翻转概率远低于 200 MiB OOM 风险，或可抽样/低频离线巡检）。

---

### B. High 级别问题（16 项）

#### [HIGH-01] 0.4.2 单张照片删除在健康同步冲突路径下永久脑裂（云端照片字节永不删除）
- **严重程度**：High ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`health-ai-app/src/application/mealPhotoCloud.ts:315-332`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/mealPhotoCloud.ts#L315-L332)
  - [`health-ai-app/src/application/cloudSync.ts:418-434`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/cloudSync.ts#L418-L434)
  - [`health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts:311-325`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts#L311-L325)
  - [`backend/app/health_sync.py:480-505, 616-631`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/health_sync.py#L480-L505)
- **相关代码与实际调用链**：
  `removeMealPhoto()` → `meal_photos.status='deleted'` + 删本地文件 + 触发器写入 `sync_outbox` → 若同时设备 A 修改了该餐 `meal` 字段（如改餐别/时间），且设备 B 先推送了该餐修订 → 服务端 `merge()` 对 `meal` 键返回 `incompatible_changes` 冲突（不执行 `apply_photo_deletions`，服务端 `MealPhotoChunk` 保留）→ 客户端 `applyPushResults()` 删除 `sync_outbox` 并执行 `applyRemoteRecord(..., force=true)` → `applyMeal()` 命中第 316 行跳过 `local.status === 'deleted'`。
  ```ts
  // health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts:316
  if (local?.status === 'deleted' || (local?.status === 'local_saved' && remoteStatus !== 'deleted')) continue;
  ```
- **问题产生原因**：
  服务端 3-way merge 仅对 `MEAL_ITEM_FIELDS`（`foods`/`photos` 等）支持字段级合并，对 `meal` 顶层对象整体比较 `same(i, b)` / `same(c, b)`；一旦两端都改了 `meal` 元数据（哪怕只是 `updated_at`），整次推送直接以 `conflict` 拒收，服务端未提取 `incoming.photos` 中的删除意图。客户端收到冲突后删除 `sync_outbox`，但 `applyMeal()` 又不覆盖本地 `'deleted'` 状态，最终本机显示已删、服务端与其他设备永久保留该照片密文，且无任何待同步操作能重试。
- **触发条件及影响范围**：
  多设备并发编辑同一餐且其中一端删除单张照片（或单设备离线删照片+改餐别，另端同期改该餐）时必然触发。违反「删除照片同步到服务器和同账号设备」的隐私承诺。
- **复现或验证证据**：
  隔离 Node 复现输出：
  `5. CONFIRMED photo-delete conflict split-brain -> localPhoto.status: deleted outboxLeft: 0 serverPhotoStatus: local_saved`。
- **建议修复方案**：
  两层修复：① 服务端在 `HealthSync.apply()` 对 `meal` 冲突归档前，或通过独立照片删除意图/字段级合并 `meal` 元数据，确保单张照片删除墓碑（delete-wins）即使在餐食冲突时也能生效或被客户端保留重提；② 客户端 `applyMeal()` 遇到服务端仍为非删除态而本地为 `deleted` 的照片时（非整餐冲突复活场景下）重新将删除意图回填 `sync_outbox` 以基于最新 `revision` 重推。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。需与 `MED-16`（整餐冲突复活场景）区分处理，避免冲突复活后再次误删照片。

---

#### [HIGH-02] `CloudSyncController.handleFailure()` 静默吞掉 `clearLocal('generation_changed')` 错误并重置 `sync_state`，导致已清除旧代次数据复活
- **严重程度**：High ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`health-ai-app/src/application/cloudSync.ts:501-509`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/cloudSync.ts#L501-L509)
  - [`health-ai-app/src/infrastructure/accounts/nativeRuntime.ts:93`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/accounts/nativeRuntime.ts#L93)
- **相关代码与实际调用链**：
  `pull()/push()` 收到 409 `generation_changed` → `handleFailure()` → `clearLocal('generation_changed')` 抛出异常（例如此时 `clearCache` 或 `AccountBoundary` 正持有 `withMaintenance` 锁，或目录列举 I/O 失败）→ `.catch(() => undefined)` 吞错 → 无条件重置 `sync_state` 为 `bootstrap_complete=0, generation=0, last_status='idle'` → `schedule(0)` → 下一次 `cycle()` 执行 `prepareInitialManifest()` 将未清空的旧代次本地记录全部重新打包推入新代次云端！
  ```ts
  // health-ai-app/src/application/cloudSync.ts:503-508
  if (error instanceof AccountError && (error.code === 'generation_changed' || error.code === 'snapshot_changed')) {
    await this.clearLocal('generation_changed', null).catch(() => undefined);
    await this.db.runAsync(`UPDATE sync_state SET generation=0,cursor=0,bootstrap_snapshot_id=NULL,bootstrap_offset=0,bootstrap_complete=0,
      bootstrap_manifest_json=NULL,reset_pending=0,reset_operation_id=NULL,last_status='idle',last_error=NULL,retry_after=0,failures=0,updated_at=? WHERE id=1`, [this.now()]).catch(() => undefined);
    this.schedule(0);
    return;
  }
  ```
- **问题产生原因**：
  将破坏性本地清理失败用 `.catch(() => undefined)` 忽略，且随后把 `bootstrap_complete` 置 0 并进入常规初始清单上传路径。
- **触发条件及影响范围**：
  设备 A 重置全部云端数据后，设备 B 在维护锁占用（如正在清缓存）或文件扫描瞬态失败瞬间收到 `409 generation_changed`。直接导致**已删除的旧代次健康记录复活并污染新代次云端与所有同账号设备**。
- **复现或验证证据**：
  隔离 Node 复现输出：
  `3. CONFIRMED handleFailure swallowed clearLocal -> resurrected old-gen ops pushed to gen 2: 1 [ 'meal' ]`。
- **建议修复方案**：
  移除 `.catch(() => undefined)`；若 `clearLocal('generation_changed', null)` 失败，禁止修改 `bootstrap_complete=0`，而是持久化待清理状态并退避重试 `clearLocal`，在确认本地清理彻底成功前禁止执行 `prepareInitialManifest()` 与 `bootstrap()`。
- **修复风险及优先级**：**P0（0.4.2 发布前必解）**。修复影响面聚焦 `handleFailure()`，风险低、收益高。

---

#### [HIGH-03] `clearAllData()` 跨 `syncMode` 恢复时将前次 `scan_pending` 标记误判为损坏清单，静默跳过删库与删文件
- **严重程度**：High ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`health-ai-app/src/application/clearData.ts:24-34, 60-63, 104-112`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/clearData.ts#L104-L112)（对比 [`clearData.ts:138-143`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/clearData.ts#L138-L143)）
- **相关代码与实际调用链**：
  ```ts
  // health-ai-app/src/application/clearData.ts:108-112
  if (prior && !prior.completed) {
    if (prior.paths_json === pendingMarker) await scanAndClear(deps, undefined, syncMode);
    else await finishFiles(deps, prior);
    return;
  }
  ```
- **问题产生原因**：
  `clearAllData` 有三种扫描待办标记（`SCAN_PENDING`、`CLOUD_SCAN_PENDING`、`GENERATION_SCAN_PENDING`，均为 JSON 对象字符串），但第 109 行仅对比了当前 `syncMode` 对应的单个 `pendingMarker`。若前一次清理因 `listAllPhotos()` 失败遗留了另一种 `syncMode` 的标记，则落入 `else await finishFiles(deps, prior)`；`parsePaths()` 发现 JSON 对象不是 `string[]` 返回 `null`，`finishFiles()` 随即记录 `data_clear.manifest_corrupt`、将 `completed` 置为 `1` 并放行，**完全跳过数据库清除与照片删除**。此外，若前次 `local` 清理已提交文件数组但未删完文件，后续以 `cloud_reset` 调用 `clearAllData` 也会在 `finishFiles` 后直接返回而不更新 `sync_state`。
- **触发条件及影响范围**：
  一次 `cloud_reset` / `local` 清理在列目录阶段失败后，进程内再次以不同 `syncMode`（如 `generation_changed`）触发 `clearAllData()`。导致本机敏感健康数据与照片未被清除却被标记为已清空。
- **复现或验证证据**：
  隔离 Node 复现输出：
  `2. CONFIRMED clearAllData cross-syncMode bypass -> mealsLeft: 1 progress.completed: 1`（原餐食完好留存且进度被错误标记 `completed=1`）。
- **建议修复方案**：
  将第 109 行改为与 `resumeDataClear` 第 138 行一致，匹配全部三种扫描标记集合 `[SCAN_PENDING, CLOUD_SCAN_PENDING, GENERATION_SCAN_PENDING].includes(prior.paths_json)`；并在已有文件数组清单以新 `syncMode` 恢复时同步校正 `sync_state`。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。改动极小、风险极低。

---

#### [HIGH-04] `CloudSyncController.applyPushResults()` 以原始 `JSON.stringify` 判定 `linearSuperseded`，导致在途推送期间的本机编辑自冲突并被静默覆盖
- **严重程度**：High ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`health-ai-app/src/application/cloudSync.ts:424-439`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/cloudSync.ts#L424-L439)
  - [`health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts:55, 394-398`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts#L394-L398)
  - [`backend/app/health_sync.py:45-52, 359, 371`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/health_sync.py#L45-L52)
- **相关代码与实际调用链**：
  ```ts
  // health-ai-app/src/application/cloudSync.ts:427-434
  const linearSuperseded = !!superseded && !conflict && record.deleted === sent.deleted && JSON.stringify(record.payload) === sentJson;
  if (linearSuperseded) {
    await tx.runAsync(`INSERT INTO sync_entity_versions ...`, [..., result.revision, ...]);
  } else if (await applyRemoteRecord(tx, record, this.now(), conflict && unchanged) && conflict) { ... }
  ```
- **问题产生原因**：
  当实体在 `OP1` 推送在途时发生本地二次编辑生成 `OP2`（`superseded` 为真），`applyPushResults()` 依赖 `JSON.stringify(record.payload) === sentJson` 决定是否把 `sync_entity_versions` 推进到 `OP1` 的新修订号 `N+1`。然而：① 后端 `canonical()` / `seal()` 与 PostgreSQL JSON 序列化会按 `sort_keys=True` 重排键顺序，必然与客户端 `JSON.stringify` 的字段插入顺序不同；② 墓碑推送客户端发 `{"schema_version":1}` 而后端 `health_sync.py:359` 返回 `{}`；③ `apply_photo_deletions()` 会规范化 `photos`。任一情况都会令 `linearSuperseded === false`，进而走 `applyRemoteRecord(..., false)` 被本地 `OP2` 阻塞直接返回 `false`，`sync_entity_versions` 停留在旧版本 `N`；下一批推送 `OP2` 携带过期 `base_revision=N` 触发服务端 `conflict`，客户端随即将 `OP1` 以 `force=true` 写回覆盖掉用户的 `OP2` 编辑！
- **触发条件及影响范围**：
  用户在云同步推送某条餐食/健康档案/计划的几百毫秒窗口内连续编辑同一实体。直接导致**用户的合法本地编辑被服务端回传的旧版本静默覆盖丢失**。
- **复现或验证证据**：
  隔离 Node 复现（模拟服务端 `sort_keys=True` 键重排）输出：
  `CONFIRMED OP2 sent base_revision = 0 (expected 1; server is at 1 -> causes false conflict & overwrites edit!)`
  `CONFIRMED final local profile after self-conflict: { revision: 1, input_json: '{}' }`（用户编辑的 `revision: 2, {"weightKg":70}` 永久丢失）。
- **建议修复方案**：
  对 `record.deleted && sent.deleted` 直接视为线性后继；对非删除负载使用与键序无关的规范化深度比较（或由服务端在 `PushResult` 显式区分 `accepted` 无合并 vs `merged`）。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。修复局部、易于通过单测覆盖。

---

#### [HIGH-05] `AccountSession.persist()` TOCTOU 丢失更新竞态：可销毁新轮换 `refresh_token` 或写回已消费旧令牌
- **严重程度**：High ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`health-ai-app/src/application/accounts/session.ts:30-39, 108-121, 186-188, 203-205`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/accounts/session.ts#L30-L39)
- **相关代码与实际调用链**：
  `refresh()` / `accept()` 与并发 `me()`（L187）/`acceptAgreements()`（L203）均调用 `persist()` 串行写入 SecureStore（`this.writes`）。
- **问题产生原因**：
  `persist()` 仅在写盘完成后才更新 `this.saved`（L35），而 `me()` 与 `acceptAgreements()` 在 `this.writes` 临界区**之外**同步快照并展开 `this.saved`（`{ ...this.saved, user }`）再传入 `persist()`，形成经典 TOCTOU 丢失更新：
  - **路径 A（销毁新刷新令牌）**：`refresh()` 先写 `phase:'rotating'`（不含 `refresh`），收到新令牌 `R2` 后调用 `accept()` 排队写 `{ phase:'ready', refresh:R2 }`；在 Keystore I/O 等待期间 `this.saved` 仍是 `rotating`，并发完成的 `me()`/`acceptAgreements()` 快照 `{ ...this.saved, user }` 并排在 `accept()` 之后写入，将 SecureStore 与 `this.saved` 覆写为无 `refresh` 的 `rotating`！
  - **路径 B（违背防重放崩溃不变量）**：`refresh()` 发网前排队写 `rotating` 尚未完成时，`this.saved` 仍含已发出/待消费的旧 `R1`；并发 `me()` 排在其后把 `{ phase:'ready', refresh:R1 }` 写回 SecureStore，若此时进程崩溃，下次冷启将重放旧 `R1` 触发服务端整族会话吊销。
- **触发条件及影响范围**：
  令牌临近过期或主动刷新期间与 `me()` / `acceptAgreements()` 并发。导致用户无故掉登录（新令牌被抹除）或崩溃后重放旧令牌连带踢出整族会话。
- **复现或验证证据**：
  隔离 Node 复现输出：
  `1. CONFIRMED AccountSession persist TOCTOU -> final stored phase: rotating hasRefresh: false`（成功刷出的 `ref2` 被永久覆盖销毁）。
- **建议修复方案**：
  将 `persist()` 改为接收纯更新函数 `update: (current: Saved | null) => Saved | null`，在 `this.writes.then(...)` 内部基于最新的 `this.saved` 计算目标值后再写 SecureStore；`me()` 和 `acceptAgreements()` 仅合并 `user` 字段，绝不覆盖并发更新的 `phase` 和 `refresh`。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。纯内部并发收敛，不改变外部协议。

---

#### [HIGH-06] `RequestLimits` 在鉴权与路由之前全局抢占仅 4 个并发槽位，未认证慢速请求即可打瘫全站 AI 与照片接口
- **严重程度**：High ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`backend/app/main.py:51-56, 67, 140-166`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/main.py#L51-L56)
  - [`backend/app/config.py:25`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/config.py#L25)
- **相关代码与实际调用链**：
  `RequestLimits.__call__`（最外层 ASGI 中间件，早于认证、早于路由匹配）对所有 `POST /v1/sync/photos/*`（含不存在子路径）占用 `BoundedSemaphore(4)` 的 `photo_storage_slots`，对 `POST /v1/ai/recognitions` 占用 `photo_upload_slots`，直到整条请求体收完并响应完毕才释放；且中间件直接返回的 429 缺少 `Retry-After` 头。
- **问题产生原因**：
  将低并发全进程信号量放在未鉴权的 ASGI 入口，且 Caddy 未配置请求体慢速超时与单 IP 并发限流。
- **触发条件及影响范围**：
  任意未认证客户端发起 4 条慢速滴流 POST 至 `/v1/sync/photos/any` 与 4 条至 `/v1/ai/recognitions`，即可在零身份验证成本下令全站所有合法用户的照片备份/下载/校验/同意与 AI 识图全部返回 `429 rate_limited`。即使无攻击，4 名正常用户同时打开「通用设置」触发 `/verify` 也会互斥耗尽槽位。
- **复现或验证证据**：
  对照 `backend/app/main.py:67, 141-150` 与 `backend/ops/hk/Caddyfile:17-20` 确认：`Caddyfile` 放行 `/v1/sync/*` 与 `/v1/ai/*` 直达 `127.0.0.1:8000`，`RequestLimits` 在 `await self.app(...)`（执行 `Depends(principal)` 之前）即非阻塞抢占 `BoundedSemaphore(4)`。
- **建议修复方案**：
  ① 仅对精确重路径（`upload`/`download`/`verify`）限流并区分用户维度配额；② 未携带有效格式 `Authorization: Bearer` 头的请求直接 401 拒绝、不占全局槽位；③ 在 Caddy 层配置单 IP 并发限制与严格的读体超时；④ 中间件 429 响应补齐 `Retry-After` 头。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。

---

#### [HIGH-07] 用户主动取消 `dispatching` 态 AI 请求（或注销）触发全站 `unknown_threshold` 熔断、占满全局并发槽位 180s 并冻结 200 倍预算
- **严重程度**：High ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`backend/app/queue.py:382-397, 426-443, 530-551, 838-888, 1043-1061`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/queue.py#L838-L888)
  - [`backend/app/main.py:398-400`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/main.py#L398-L400)
  - [`backend/app/config.py:14-15, 26, 29`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/config.py#L14-L15)
- **相关代码与实际调用链**：
  `POST /v1/ai/requests/{id}/cancel` → `Queue.access(..., action="cancel")` → `cancel_row()`（`state == "dispatching"` 时写 `delivery_uncertain` + `fence += 1` + `account(..., "unknown")`）→ `real_anomaly_stop()`（1 小时内 `unknown >= 3` 即关闭全局 `ai_control.dispatch_enabled = False, reason = "unknown_threshold"`）；同时 `occupying()` 将 `cancel_after_dispatch` 计入 `global_concurrency=2` 持续 `lease_seconds=180` 秒。
- **问题产生原因**：
  将不可信用户触发的主动取消与上游供应商异常故障混为一谈，并且提前递增 `fence` 使数秒后返回的真实 HTTP 200 响应及真实 Token 用量被 `finish()` 丢弃，导致实际仅花费 ~¥0.01 的请求以全额预扣 ¥2.20 永久冻结在月度全局预算中。
- **触发条件及影响范围**：
  真实 AI 启用后，任意单个认证用户（或 3 名正常用户）在 1 小时内取消 3 次识别中请求（或在识别中注销），立即导致**全站 AI 服务彻底停摆**直至人工运维介入；即使在 Mock 模式下，2 次取消即可令全局并发（上限 2）冻结 180 秒。
- **复现或验证证据**：
  隔离 Python 复现输出：
  `CONFIRMED 3 user cancels tripped global kill-switch -> dispatch_enabled: False reason: unknown_threshold reservations: ['unknown', 'unknown', 'unknown']`。
- **建议修复方案**：
  已进入 `dispatching`（上游不可逆发送边界）的请求不再允许用户通过递增 `fence` 中断结算：拒绝 `dispatching` 态 `/cancel` 返回 `409`（或仅记 `user_cancelled` 标记但不改 `fence`、不标 `unknown`，让 Worker 正常结算真实用量后丢弃结果），且将用户取消与 `DELETE /me` 从 `real_anomaly_stop` 供应商异常熔断计数中分离。
- **修复风险及优先级**：**P1（真实 AI 上线前必解；0.4.2 如保持 Mock 也建议提前修复 180s 全局槽位冻结）**。需同步调整 `tests/test_queue.py:233` 契约断言。

---

#### [HIGH-08] `RealVisionProvider` 默认注入 `HTTPSConnection` 绕过硬编码的 `LIVE_NETWORK_APPROVED = False` 安全门禁
- **严重程度**：High ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`backend/app/deepseek_transport.py:18-20, 126-138`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/deepseek_transport.py#L126-L138)
  - [`backend/app/real_vision_provider.py:15-19`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/real_vision_provider.py#L15-L19)
  - [`backend/app/worker.py:127-130`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/worker.py#L127-L130)
- **相关代码与实际调用链**：
  ```python
  # backend/app/deepseek_transport.py:20, 134-137
  LIVE_NETWORK_APPROVED = False
  ...
  if connection_factory is None:
      if not LIVE_NETWORK_APPROVED and not balance_only:
          raise ProviderDisabled("live DeepSeek network is not approved")
      connection_factory = http.client.HTTPSConnection
  # backend/app/real_vision_provider.py:15-19
  class RealVisionProvider:
      def __init__(self, cfg, *, connection_factory=HTTPSConnection):
          self.transport = LiveHTTPSTransport(cfg.deepseek_key_file, connection_factory=connection_factory)
  ```
- **问题产生原因**：
  `LiveHTTPSTransport` 误以为非 `None` 的 `connection_factory` 均为测试替身，仅在 `connection_factory is None` 时检查 `LIVE_NETWORK_APPROVED`。而生产 Worker 使用的 `RealVisionProvider` 默认参数直接传入了真实的 `http.client.HTTPSConnection`，使得 `test_m3b01.py:276` 与 `test_m3b1_probe.py:327` 断言守护的「代码级禁止真实外联」安全门禁在真实路径上形同虚设。
- **触发条件及影响范围**：
  只要部署配置了 `PROVIDER=deepseek`、策略与密钥文件，即使代码库中 `LIVE_NETWORK_APPROVED` 仍为 `False`，Worker 仍会无阻碍建立到 `api.deepseek.com` 的真实 HTTPS 连接并产生真实费用。
- **复现或验证证据**：
  隔离 Python 实测：`LIVE_NETWORK_APPROVED = False` 状态下实例化 `RealVisionProvider(FakeCfg())` 未抛出 `ProviderDisabled`，直接成功构造带真实连接工厂的 `LiveHTTPSTransport`。
- **建议修复方案**：
  明确安全契约二选一：① 若仍需代码级硬开关，将判断改为 `if connection_factory is None or connection_factory is http.client.HTTPSConnection:`（测试用显式替身类）；② 若真实 AI 已改为完全由 `ALLOW_REAL_AI` + `real_ai_policy_file` + `ai_control` + `ai_send_limits` 管控，则移除失效的 `LIVE_NETWORK_APPROVED` 伪开关及误导性测试断言。
- **修复风险及优先级**：**P1（真实 AI 放行前必解；建议 0.4.2 一并澄清）**。

---

#### [HIGH-09] `budget_policy.grant_budget(scope="user")` 与 `send_limits.grant_sends()` 持 `User FOR UPDATE`，与 Worker `finish()` / `cancel_row()` 在 PostgreSQL 形成死锁
- **严重程度**：High ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`backend/app/budget_policy.py:166-168, 202-207`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/budget_policy.py#L166-L168)
  - [`backend/app/send_limits.py:97-100`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/send_limits.py#L97-L100)
  - [`backend/app/queue.py:5-12, 399-403, 757-788, 841-861`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/queue.py#L757-L788)
  - [`backend/app/worker.py:98`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/worker.py#L98)
- **相关代码与实际调用链**：
  `queue.py:5-12` 已记录 T0 P1-2 死锁规律：Worker 在 `finish()` / `cancel_row()` 中持 `ai_control` 和 `budget_accounts` 行锁后，对 `ai_requests` 的第二次 `UPDATE` 会使 PostgreSQL 外键检查自动对 `users(U)` 加 `FOR KEY SHARE` 锁；因此 `enqueue`（`queue.py:177`）与 `DELETE /me`（`auth.py:451`）均已改为 `FOR NO KEY UPDATE`（`.with_for_update(key_share=True)`）。但 `grant_budget` 与 `grant_sends` 遗漏修改，仍持 `FOR UPDATE`（与 `FOR KEY SHARE` 冲突）。
- **问题产生原因**：
  `grant_budget(scope="user", user_id=U)` 先锁 `users(U) FOR UPDATE` 再等 `budget_accounts FOR UPDATE`；Worker `finish()` 先锁 `ai_control` + `budget_accounts FOR UPDATE` 再触发 `users(U) FOR KEY SHARE`，锁序成环。
- **触发条件及影响范围**：
  运维给正在执行识别的用户授予个人预算或发送次数时触发 PostgreSQL `40P01 DeadlockDetected`。一旦 Worker 的 `finish()` 被选为死锁牺牲者，`worker.py:98` 捕获 `SQLAlchemyError` 后**直接丢弃已付费返回的上游识别结果**，请求僵死在 `dispatching` 直到 180s 租约过期并冻结 ¥2.20 为 `unknown`。
- **复现或验证证据**：
  对照 `queue.py:5-12` 注释、`test_s1_s6_queue.py:811-1016` 既有死锁回归用例、以及 `budget_policy.py:167` / `send_limits.py:98` 的 `.with_for_update()` 调用完全证实；并通过 `sqlalchemy` 编译确认 `.with_for_update(key_share=True)` 生成 `FOR NO KEY UPDATE`。
- **建议修复方案**：
  ① 将 `budget_policy.py:167` 和 `send_limits.py:98` 改为 `.with_for_update(key_share=True)`；② 在 `queue.py` 的 `finish()` 与 `cancel_row()` 中把 `row` 的全部字段变更放到 `self.account(...)` 之前，消除对 `ai_requests` 的第二次 `UPDATE`。
- **修复风险及优先级**：**P1（真实 AI 放行前必解）**。修改极小且可直接在 PG 测试套件补加并发回归用例。

---

#### [HIGH-10] 托管模式 `runGateway()` 未注册 `jobControllers`，导致 `abortAllJobs()` / `abortMealJobs()` 失效并阻塞维护锁长达 60 秒
- **严重程度**：High ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/application/jobRunner.ts:81-89, 210-228, 487-607`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/jobRunner.ts#L487-L607)
  - [`health-ai-app/src/application/clearData.ts:105, 127`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/clearData.ts#L105)
  - [`health-ai-app/src/application/keyAndMaintenance.ts:46, 75`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/keyAndMaintenance.ts#L46)
  - [`health-ai-app/src/infrastructure/maintenanceLock.ts:23-30`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/maintenanceLock.ts#L23-L30)
- **相关代码与实际调用链**：
  `doRun()`（BYOK 路径，L210-228）为每个任务创建独立 `AbortController` 并登记入 `jobControllers`；而 0.4.x 主路径 `runGateway()`（L487-607）完全未向 `jobControllers` 注册，且全程处于 `withLocalActivity()` 内。
- **问题产生原因**：
  `clearAllData()` 在进入 `withMaintenance()` 之后调用 `abortAllJobs()` 期望立即打断在途识别任务以排空 `active`；`deleteMeal()` 调用 `abortMealJobs(mealId)` 期望立即终止被删餐食的轮询。但在托管模式下 `jobControllers` 始终为空，两个中止函数沦为空操作。
- **触发条件及影响范围**：
  托管模式下某餐正在 60 秒轮询期间：① 用户清除数据、收到 `generation_changed`、切换账号或清缓存 → `withMaintenance()` 卡死等待最多 60 秒，期间 `isMaintenanceActive() === true` 锁死全应用所有编辑与提交；② 用户删除正在识别的餐食 → 队列仍空转轮询已删餐食长达 60 秒，阻塞后续所有新拍照识别。
- **复现或验证证据**：
  静态全路径核对确认 `jobControllers.set` 全项目仅出现在 `jobRunner.ts:214`（BYOK `doRun` 内），`runGateway()` 内部 0 次写入 `jobControllers`。
- **建议修复方案**：
  在 `runGateway()` 确定 `job` 后创建与 `opts.signal` 联动的 `AbortController` 并登记 `jobControllers.set(job.jobId, { mealId: job.mealId, controller })`，将 `controller.signal` 透传至 `waitForPollingForeground` / `readPollBeforeDeadline` / `waitForPoll` 及循环判断，并在 `finally` 中清理。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。

---

#### [HIGH-11] `CloudSyncController`、`withPhotoScan`、`removeMealPhoto` 与 `deferredStartupMaintenance` 绕过 `withLocalActivity`，在维护锁窗口内并发修改库与照片
- **严重程度**：High ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/infrastructure/maintenanceLock.ts:15-44`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/maintenanceLock.ts#L15-L44)
  - [`health-ai-app/src/application/cloudSync.ts:208-241, 260, 368, 458`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/cloudSync.ts#L208-L241)
  - [`health-ai-app/src/application/mealPhotoCloud.ts:125, 315-332`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/mealPhotoCloud.ts#L315-L332)
  - [`health-ai-app/src/application/keyAndMaintenance.ts:120-151`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/keyAndMaintenance.ts#L120-L151)
  - [`health-ai-app/src/application/clearCache.ts:34-42`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/clearCache.ts#L34-L42)
- **相关代码与实际调用链**：
  `withMaintenance()` 仅等待 `active`（由 `withLocalActivity` 登记），**不等待** `scanning`（`withPhotoScan`）也不等待 `CloudSyncController.flight`。`CloudSyncController` 甚至未导入 `maintenanceLock.ts`；`removeMealPhoto()` 仅在入口做了同步检查 `assertEditingAvailable()`，随后脱离 `withLocalActivity` 进入 `withPhotoScan`；`deferredStartupMaintenance` 仅把 `recoverRetakes` 放进了 `withLocalActivity`，其余 4 个写库/删文件步骤全部裸奔。
- **问题产生原因**：
  进程级互斥锁未覆盖 0.4.0–0.4.2 新增的云同步、照片云清理和孤儿扫描后台任务。
- **触发条件及影响范围**：
  `clearCache()` 或 `clearAllData()` 持有 `withMaintenance` 期间，在途 `CloudSyncController.pull()`/`bootstrap()` 返回并向 SQLite 写入远端记录，或 `deferredStartupMaintenance`/`MealPhotoCloud.cycle()`/`removeMealPhoto()` 并发删改照片与数据库，引发清理报错（`photo cleanup remains pending`）、状态回退或清理后数据复活。
- **复现或验证证据**：
  代码调用链完整核验：`cloudSync.ts` 全文无 `maintenanceLock` 引用，`maintenanceLock.ts:27` 仅 `await Promise.allSettled([...active])`，未包含 `scanning`。
- **建议修复方案**：
  ① `withMaintenance` 同时阻断新 `withPhotoScan` 准入并排空在途 `scanning`；② `removeMealPhoto` 与 `deferredStartupMaintenance` 的各写库/删文件步骤均包入 `withLocalActivity`；③ `CloudSyncController` 的本地应用事务（`bootstrap`/`applyPushResults`/`pull`）包入 `withLocalActivity`（注意其自身调用 `clearLocal` 时需处于 `withLocalActivity` 之外避免自死锁）。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。需仔细验证锁顺序，杜绝 `CloudSyncController.clearLocal` 嵌套调用 `withMaintenance` 产生自死锁。

---

#### [HIGH-12] `useJobQueue` 中非定向轮询与定向识别重叠时提前清空 `abortRef`/`running` 并静默丢弃全部界面更新通知
- **严重程度**：High ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/app/useJobQueue.ts:70-135`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/useJobQueue.ts#L70-L135)
  - [`health-ai-app/src/app/useAppLifecycle.ts:46, 64, 75, 87-90`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/useAppLifecycle.ts#L87-L90)
- **相关代码与实际调用链**：
  `useAppLifecycle` 每 30 秒无条件发起非定向 `runQueue(deps, 'due_check')`（`jobId === undefined`）→ `useJobQueue.ts:120` 绕过 `chain.current` 直接 `await execute()`，此时 `joined = false`、`abortRef.current = controllerA`、`setRunning(true)` → 此时用户拍照/重试触发定向 `runQueue(deps, 'manual', jobId)` → `L126` 挂在空闲的 `chain.current` 上立即并发进入 `execute()`，看到 `abortRef.current !== null` 设 **`joined = true`** → 非定向 `due_check` 先结束，其 `finally`（L107-116）因 `!joined && abortRef.current === controllerA` 将 **`abortRef.current = null`** 且 **`setRunning(false)`** → 定向任务后续每次 `onRecordsChanged` 都在 L89 因 `abortRef.current !== controller`（`null !== controllerA`）被静默丢弃！
- **问题产生原因**：
  非定向任务未串行进入 `chain.current`，却与定向任务共享同一 `abortRef` 所有权判定模型（`!joined`）。
- **触发条件及影响范围**：
  用户在冷启、切前台、网络恢复或每 30 秒一次的 `due_check` 在途瞬间提交拍照或点重试。结果：`cancelRun()` 失效、2 秒进度心跳退化为 30 秒、识别完成时 `bumpDetailEpoch()` 与 `refreshRecords()` 全部丢失，详情页/识别页卡死在旧状态。
- **复现或验证证据**：
  直接通读 `useJobQueue.ts:78-127` 与 `useAppLifecycle.ts:87`（托管模式下 `deps.visionGateway ? Promise.resolve(true) : ...` 使 30s `due_check` 恒触发），逻辑路径 100% 确定。
- **建议修复方案**：
  让非定向与定向任务共用同一 `chain` 或对共享 `AbortController` 做引用计数（仅当活跃参与者归零时才清空 `abortRef` 和 `running`），并且定向任务的 `onRecordsChanged` 不应因非定向任务提前结束而被丢弃。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。

---

#### [HIGH-13] `AccountBoundary` 在释放 `withMaintenance` / `serial` 锁后执行注销数据集物理删除，且 `transition()` 重入静默返回成功
- **严重程度**：High ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/app/accounts/AccountBoundary.tsx:77-128`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/accounts/AccountBoundary.tsx#L77-L128)（`fd0fe3c` 与当前工作区均存在）
  - [`health-ai-app/src/infrastructure/accounts/nativeRuntime.ts:110-136`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/accounts/nativeRuntime.ts#L110-L136)
- **相关代码与实际调用链**：
  1. `actions.remove`（L125-127）：`await transition(() => auth.deleteAccount(...), true)` 在 `finally`（L111）即已将 `busy=false`、`serial.current=false` 并释放 `withMaintenance`，随后第 126 行才在**完全无锁状态**下调用 `await purgeDeletedAccountDatasets()` 删除数据集目录、SQLite 文件、SecureStore 密钥并改写 `account_registry.sqlite`。
  2. `transition()`（L78）：`if (serial.current) return;` 静默 resolve `undefined` 而非抛错/返回 `false`；调用方 `register`（L115）、`change`（L118-119）、`remove`（L125-127）未检查是否真正执行，仍继续触发「密码已修改」/「账号已注销」成功提示及后续动作。
- **问题产生原因**：
  数据集清理未纳入注销事务的 `withMaintenance` 临界区，且并发门控采用了静默早退。
- **触发条件及影响范围**：
  注销完成瞬间用户立即点击重新登录/注册会与无锁 `purgeDeletedAccountDatasets()` 竞争注册表与文件；重入调用时界面误报敏感操作成功。
- **复现或验证证据**：
  通过 `git show fd0fe3c:health-ai-app/src/app/accounts/AccountBoundary.tsx` 精确确认 L78、L111、L115、L118-119、L125-127 代码完全存在。
- **建议修复方案**：
  将 `purgeDeletedAccountDatasets()` 移入 `transition()` 的 `withMaintenance` 块内（或保持 `busy`/`serial` 直至清理结束）；令 `transition()` 在 `serial.current` 为真时返回 `false`（或拒绝），调用方仅在确认完成后执行后续提示。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。

---

#### [HIGH-14] 0.4.2 `expoFileOps.writeVerified` 存在覆盖失败与路径截断缺陷且零测试覆盖；`SyntheticAccountBackend`（`mock.ts`）无条件打入生产 APK
- **严重程度**：High ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/infrastructure/photos/expoFileOps.ts:77-99`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/photos/expoFileOps.ts#L77-L99)
  - [`health-ai-app/src/infrastructure/accounts/nativeRuntime.ts:6, 56-60`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/accounts/nativeRuntime.ts#L6)
  - [`health-ai-app/metro.config.js:25-39`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/metro.config.js#L25-L39)
  - [`health-ai-app/__tests__/helpers/nodeAdapters.ts:72-149`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/__tests__/helpers/nodeAdapters.ts#L72-L149)
- **相关代码与实际调用链**：
  1. `MealPhotoCloud.download()` / `remoteCatalog` 封面下载 → `expoFileOps.ts:77-99` `writeVerified()`：
     ```ts
     ensureDir(path.slice(0, path.lastIndexOf('/')));  // 若无 '/'，slice(0, -1) 截断文件名建错目录
     ...
     if (temp.size !== size || !hash.startsWith(sha256)) throw new Error('文件完整性校验失败');
     await temp.move(target);  // 未像 copyIn(L103) 先删已存在的 target；Expo SDK 58 File.move 目标存在时抛错
     ```
  2. `nativeRuntime.ts:6, 56-60` 静态导入 `accounts/mock.ts` 并在缺失 API URL 时实例化 `new SyntheticAccountBackend(...)`。
- **问题产生原因**：
  ① 全量 0.4.2 测试（`meal-photo-cloud.test.ts`、`recipe-persistence.test.ts`）全部运行在 `nodeAdapters.ts` 自写的 `fs.rename`（POSIX 静默覆盖）上，从未覆盖 `expoFileOps.ts:77-99` 的任何一行；`writeVerified` 未先清理已有 `target`、`ensureDir` 未校验 `lastIndexOf('/') > 0`、且 `hash.startsWith(sha256)` 未限制摘要长度（空串/短串会绕过校验）。
  ② `metro.config.js` 与 `audit-production-bundle.ts` 未对非开发包剥离 `accounts/mock.ts`（其内部使用无盐 SHA-256 哈希密码写 SecureStore），且缺失 `EXPO_PUBLIC_ACCOUNT_API_URL` 时静默降级至假账号后端而非失败关闭。
- **触发条件及影响范围**：
  ① 并发恢复或半恢复状态调用 `writeVerified` 写入已存在路径时在 Android 真机抛错失败，单测完全盲区；② 生产/托管包暴露开发期模拟认证后端代码及静默降级风险。
- **复现或验证证据**：
  检索全库确认 `createExpoFileOps` 仅在 `photo-tree-adapter.test.tsx` 与 `photo-processing.test.tsx` 被测且未触达 `writeVerified`/`readBase64`/`listCacheFiles`；`metro.config.js` 与 `scripts/audit-production-bundle.ts` 未包含 `accounts/mock.ts` 替换项。
- **建议修复方案**：
  ① 在 `expoFileOps.writeVerified` 校验 `sha256` 必须为 24 或 64 位小写 hex、仅在 `lastIndexOf('/') > 0` 时调用 `ensureDir`、`move` 前安全处理已有 `target`，并补充针对 `createExpoFileOps` 的 Jest 单元测试；② 在 `metro.config.js` 对非开发构建将 `accounts/mock.ts` 替换为失败关闭空桩，并纳入 `architecture-audit.ts` 和 `audit-production-bundle.ts`。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。

---

#### [HIGH-15] Android `PhotoTempModule` 缺少 `OnDestroy` 泄漏 `FileLock`/FD 并滞留含 EXIF/GPS 临时原图；`promoteJpeg` 泄漏 `managedFiles` 且暴露原始异常
- **严重程度**：High ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempModule.kt:33-153`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempModule.kt#L33-L153)
  - [`health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempStore.kt:41-75, 251-270, 449-493`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempStore.kt#L251-L270)
- **相关代码与实际调用链**：
  `PhotoTempModule`（每 React `AppContext` 懒创建独立 `PhotoTempStore`）→ `initialize()` 持有 `session.lock` 的 `RandomAccessFile`/`FileChannel`/`FileLock` → Activity 重建后新实例执行 `recoverInternal()`；相册导入 → `importImage()` → `promoteJpeg()`（`Os.rename` 移入正式目录）。
- **问题产生原因**：
  1. `PhotoTempModule.definition()` 未注册 `OnDestroy` 释放锁句柄，同进程内 Activity/ReactHost 重建后，新实例探测旧会话锁触发 `OverlappingFileLockException`，被 `PhotoTempStore.kt:468` 判为 `LockProbe.ACTIVE` 永久跳过；`importImage()` 暂存的相册原始字节（含完整 EXIF/GPS）随之滞留缓存直至进程被杀。
  2. `promoteJpeg()`（`PhotoTempStore.kt:251-270`）移入正式目录后未从 `managedFiles` 移除 `fileId` 也未加入 `releasedFileIds`，且未用 `Os.lstat` 校验目标防悬空符号链接；模块边界未将 `promoteJpeg`/`initialize`/`recoverStaleSessions` 抛出的 `PhotoTempException`/`ErrnoException` 转为脱敏 `CodedException`。
- **触发条件及影响范围**：
  Android 配置变更/Activity 重建/热重载场景造成文件描述符泄漏与原始含 GPS 照片滞留缓存；`promoteJpeg` 出错时丢失结构化错误码或暴露路径细节。
- **复现或验证证据**：
  逐行审查 `PhotoTempModule.kt` 全文 219 行确认无 `OnDestroy`，`PhotoTempStore.kt:466-468` 将同 JVM 的 `OverlappingFileLockException` 映射为 `ACTIVE`，`PhotoTempStore.kt:269` 后无 `managedFiles.remove(fileId)`。
- **建议修复方案**：
  在 `PhotoTempModule.definition()` 增加 `OnDestroy { store.close() }`（释放 `LockHandle` 并尽力清理 `pickerCleanup`）或按规范化 `cacheDir` 共享进程级单例 `PhotoTempStore`；在 `promoteJpeg` 成功后移除 `managedFiles` 条目、用 `Os.lstat` 校验目标、在模块边界统一捕获 `PhotoTempException`/`ErrnoException` 转为无路径信息的 `CodedException`。
- **修复风险及优先级**：**P1（0.4.2 发布前必解，涉及原生模块需伴随原生单测复核）**。

---

#### [HIGH-16] 后端 29 项 PG 并发/行锁/死锁测试默认静默跳过、`test_meal_photos.py` 并发测试静默退化，且发布配置检查脚本存在可绕过漏洞
- **严重程度**：High ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`backend/tests/test_meal_photos.py:167-174`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/tests/test_meal_photos.py#L167-L174)
  - [`backend/tests/test_auth.py:346, 409`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/tests/test_auth.py#L346), [`test_queue.py:534-615`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/tests/test_queue.py#L534-L615), [`test_real_send_limits.py:293-380`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/tests/test_real_send_limits.py#L293-L380), [`test_s1_s6_queue.py:88-1015`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/tests/test_s1_s6_queue.py#L88)
  - [`health-ai-app/__tests__/cloud-sync-engine.test.ts:497-500`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/__tests__/cloud-sync-engine.test.ts#L497-L500)
  - [`backend/ops/hk/check_release_config.py:79-85, 146-149`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/check_release_config.py#L146-L149)
- **相关代码与实际调用链**：
  1. 默认 `pytest` 在未设置 `QINGSHI_AUTH_TEST_DATABASE` 时以 SQLite 执行，**全部 29 项**涉及 `FOR UPDATE`/`SKIP LOCKED`/死锁/预算并发/令牌轮换竞态的测试均被跳过（`409 passed, 29 skipped`）。
  2. `test_meal_photos.py:167-174` 在 SQLite 下甚至不 `skip`，而是走 `else:` 分支**顺序执行上传与删除并报告 PASSED**；即使在 PG 下也未用 `threading.Barrier` 对齐竞态。
  3. `cloud-sync-engine.test.ts:497-500` 写了 `const aiFetch = async () => { aiFetches++; ... }; void aiFetch; await f.controller.runNow(); assert.equal(aiFetches, 0);` —— 未注入 `fetch` 的恒真断言。
  4. `check_release_config.py:147` 用 `"127.0.0.1" in json.dumps(ports)` 校验 API 仅绑定回环——只要存在一条 `127.0.0.1` 映射，即使同时暴露 `0.0.0.0:8001:8000` 也会通过；L79-85 的密钥卷拦截仅做精确字符串比对，漏掉 `/run/deepseek-key/sub` 或 `/` 等父子路径。
- **问题产生原因**：
  本地默认测试环境缺少强制 PG 门禁；安全校验脚本采用子串/精确字符串匹配而非结构化断言。
- **触发条件及影响范围**：
  0.4.2 新增照片并发、预算并发与死锁回归（如 `HIGH-09`）极易在仅跑默认 `pytest` 时漏检；发布门禁脚本存在配置漂移放行风险。
- **复现或验证证据**：
  实测运行 `cd backend && .venv/bin/pytest -q` 输出 `409 passed, 29 skipped, 7 warnings`，经逐项清点确认全部 29 项均为 PG 并发与行锁核心测试。
- **建议修复方案**：
  ① 0.4.2 发布前强制在隔离 PG 17.4 实例上跑通全部 438 项后端测试（0 skipped），将 `test_meal_photos.py:167` 拆为显式 `pg_only` + `threading.Barrier` 并发测试，并补齐 `0.4.2` 负向/并发/损坏用例；② 修复 `cloud-sync-engine.test.ts:497` 真正拦截 `globalThis.fetch`；③ 将 `check_release_config.py` 改为结构化检验 `bool(ports) and all(p.get("host_ip") == "127.0.0.1" for p in ports)` 与 `PurePosixPath` 前缀包含校验，并补全 Caddy `/v1/recipes`、`/v1/me` 路由核验。
- **修复风险及优先级**：**P1（0.4.2 发布前必解）**。

---

### C. Medium 级别问题（19 项）

#### [MED-01] 0.4.2 照片恢复不重建缩略图、不刷新列表快照，且 `MealThumbnail` 在 `uri` 变更后不重置 `attempt` 导致首页/饮食页永久卡在占位图
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与测试证据交叉验证）
- **文件路径及行号**：
  - [`health-ai-app/src/application/mealPhotoCloud.ts:236-251`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/mealPhotoCloud.ts#L236-L251)
  - [`health-ai-app/src/app/screens/MealRoute.tsx:60-72`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/screens/MealRoute.tsx#L60-L72)
  - [`health-ai-app/src/ui/qingshi/MealThumbnail.tsx:17-22`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/ui/qingshi/MealThumbnail.tsx#L17-L22)
  - [`health-ai-app/src/features/records/RecordsScreen.tsx:128`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/records/RecordsScreen.tsx#L128)
- **相关代码与实际调用链**：
  `clearCache()`（删主图 + `.thumb.jpg`，置 `status='missing'`）→ `MealRoute` `photoCloud.restore(photo.id)`（仅下载主图、仅调 `bumpDetailEpoch()`）→ 返回首页/饮食页 `RecordsScreen.tsx:128` `<MealThumbnail>`。
- **问题产生原因**：
  `photoCloud.restore()` 不重建 320px `.thumb.jpg`；`MealRoute.tsx:69` 恢复成功后漏调 `refresh(deps)` 与 `refreshRecordsAfterMealChange()`；`MealThumbnail.tsx:18` 的 `attempt` 在 `uri`/`fallbackUri` 变更后不重置且 `RecordsScreen` 未传 `key`。
- **触发条件及影响范围**：
  用户执行「清除缓存」后点进餐食详情恢复照片，再返回首页/饮食页即可触发。列表永久卡在 `<MealPhotoPlaceholder>`；即便重新加载列表，也会因缺少 `.thumb.jpg` 每次先触发 `onError` 再回退解码 2048px 主图，回退 0.4.1 列表性能与内存优化。
- **复现或验证证据**：
  `health-ai-app/tests/meal-photo-cloud.test.ts:99` 实测恢复后 `cacheSize` 仅为 `CHUNK+8`（仅主图）而非清除前的 `2*(CHUNK+8)`（主图 + 缩略图）；对照 `MealRoute.tsx:60-72` 与 `MealThumbnail.tsx:17-22` 调用链确认无刷新与无状态重置。
- **建议修复方案**：
  ① `MealThumbnail` 在 `uri`/`fallbackUri` 变更时重置 `attempt = 0`；② `MealRoute.tsx:69` 在 `restore()` 成功后同步调用 `refresh(deps)` 与 `refreshRecordsAfterMealChange()`；③ `photoCloud.restore()` 落盘主图后重建 `.thumb.jpg`。
- **修复风险及优先级**：**P1（建议 0.4.2 发布前修复）**。改动集中于照片恢复与缩略图组件，风险低。

---

#### [MED-02] 「通用设置」自动且重复触发 3 轮全量 `/v1/sync/photos/verify`，且 `processCache` 在 SQLite 写事务内做全量磁盘哈希与删文件
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/features/me/SettingsDetails.tsx:23-29, 35-52`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/me/SettingsDetails.tsx#L23-L29)
  - [`health-ai-app/src/application/clearCache.ts:22-43`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/clearCache.ts#L22-L43)
  - [`health-ai-app/src/application/mealPhotoCloud.ts:285-312`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/mealPhotoCloud.ts#L285-L312)
- **相关代码与实际调用链**：
  打开「通用设置」→ `SettingsDetails` `useEffect` 调 `cacheSize()`（第 1 轮 `/photos/verify` + 磁盘全量 SHA-256）→ 点击「清除缓存」调 `clearCache()`（第 2 轮 `/photos/verify` + `processCache(..., true)`）→ `finally` 递增 `measurement` 再触发第 3 轮 `cacheSize()`。
- **问题产生原因**：
  计算可清除缓存体积复用了需服务端校验的 `confirmedCache()`；同时 `processCache(..., true)`（L308）将全部候选照片的磁盘 SHA-256、文件删除与 `UPDATE meal_photos SET status='missing'` 捆绑在同一个 SQLite 写事务内。
- **触发条件及影响范围**：
  任意已开启照片云备份的用户打开设置页即自动放大服务端 `CRIT-02` 解密负载 1–3 倍并产生多余 I/O；若 `processCache` 在删除第 $k$ 张文件或计算哈希时抛错，SQLite 回滚前 $k-1$ 张已删文件的状态为 `'local_saved'`，导致界面误以为文件仍在本地。
- **复现或验证证据**：
  逐行核对 `SettingsDetails.tsx:23-52`、`clearCache.ts:22-43` 及 `mealPhotoCloud.ts:285-312` 事务边界与 `measurement` 状态依赖链。
- **建议修复方案**：
  ① `cacheSize()` 仅基于本机 `meal_photo_backup.confirmed_sha256` 估算大小，只在真正执行清除时发起 `/photos/verify`；② `processCache(..., true)` 将磁盘 SHA-256 预检移出事务，并按单张/小批独立提交已删照片的 `status='missing'`。
- **修复风险及优先级**：**P1（建议 0.4.2 发布前修复）**。风险低，可显著降低服务端压力并消除回滚不一致。

---

#### [MED-03] 0.4.2 食谱持久化缓存无限增长、`clearAllData` 遗留 `recipe-covers/*.webp`、浏览触发多余云同步且缺流式字节上限
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/infrastructure/recipes/remoteCatalog.ts:40-43, 59-62, 105-125, 136-217`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/recipes/remoteCatalog.ts#L105-L125)
  - [`health-ai-app/src/bootstrap/composition.ts:75`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/bootstrap/composition.ts#L75)
  - [`health-ai-app/src/application/clearData.ts:67-73`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/clearData.ts#L67-L73)
  - [`health-ai-app/src/infrastructure/accounts/nativeRuntime.ts:96, 99-109`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/accounts/nativeRuntime.ts#L96)
- **相关代码与实际调用链**：
  `composition.ts:75` 将 `instrumentCloudSyncWrites` 包装后的 `scoped.db` 传入 `createRemoteRecipeCatalog()` → 每次保存食谱缓存写 `app_settings` 触发 `sync.notifyLocalChange()`；`clearAllData()`（`clearData.ts:67-73`）只清 `photos/` 不清 `recipe-covers/`；`remoteCatalog.ts:185` 检查 `Content-Length` 后直接 `response.arrayBuffer()`。
- **问题产生原因**：
  ① `app_settings` 食谱详情、`recipe-covers/*.webp` 与内存 Map 均无条目/体积上限与 LRU 淘汰；② `clearAllData` 与 `closeAccountDataset` 未联动清理/中止食谱缓存；③ `remoteCatalog` 误用带同步通知的 `db` 包装器；④ 缺 `Content-Length` 时 `Number(null) === 0` 绕过前置大小检查，且 `cacheBytes()` 遇并发封面替换可能因文件已删抛错。
- **触发条件及影响范围**：
  长期浏览或服务端食谱库更新后，本地 SQLite、封面磁盘与内存缓存单调增长；用户执行「清除全部数据」后磁盘仍残留全部 `recipe-covers/*.webp`；每次查看食谱均额外唤醒一次 `/v1/sync/pull`。
- **复现或验证证据**：
  对照 `remoteCatalog.ts:40-217`、`composition.ts:75`、`clearData.ts:67-73` 与 `nativeRuntime.ts:96-109` 完整源码核验确认。
- **建议修复方案**：
  ① 增加食谱缓存上限（如详情 <= 200 条、封面 <= 30 MiB 的 LRU 裁剪）并在目录刷新后清理已下架封面；② `clearAllData`/`closeAccountDataset` 联动清理并中止在途下载；③ 向 `createRemoteRecipeCatalog` 传入未包装云同步通知的底层 `db`。
- **修复风险及优先级**：**P2（建议 0.4.2 优先修多余同步触发与 `clearAllData` 残留，LRU 可在 0.4.2/0.4.3 落地）**。风险低。

---

#### [MED-04] `HealthSync.push()` 跨代次 `operation_id` 重放未校验 `HealthSyncOperation.generation`，返回新代次错误记录或幽灵版本号
- **严重程度**：Medium ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`backend/app/health_sync.py:691-697, 738-739, 757, 773-782, 849-858`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/health_sync.py#L691-L697)
  - [`backend/app/db.py:464`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/db.py#L464)
- **相关代码与实际调用链**：
  `POST /v1/sync/reset` 递增 `head.generation` 但保留 `HealthSyncOperation` → `HealthSync.push()`（L691-697）仅按 `(user_id, operation_id)` 与 `operation_hash`（不含 `generation`）查旧回执，随后按旧 `result_revision` 查新代次 `HealthRecordVersion`。
- **问题产生原因**：
  `HealthSyncOperation.generation` 在 L757 落库后从未被读取校验，`operation_hash` 也未纳入 `generation`。
- **触发条件及影响范围**：
  云端重置升级代次后，旧客户端重试或重放同 `operation_id` 时被误判为 `status="duplicate"`，错误返回新代次同名记录或不存在的幽灵版本号，破坏跨代次幂等隔离。
- **复现或验证证据**：
  隔离 Python 实测：Gen 1 写入 `{"v": "gen1-old"}` → `/reset` 升至 Gen 2 → Gen 2 写入 `{"v": "gen2-new"}` → 在 Gen 2 重放 Gen 1 的 `op_prof`，实测返回：`200 duplicate returned payload: {'v': 'gen2-new'}`。
- **建议修复方案**：
  在 `health_sync.py:693-696` 增加代次校验：`if existing.generation != head.generation: raise Fault(409, "idempotency_conflict", ...)`。
- **修复风险及优先级**：**P1（0.4.2 发布前可低风险快速修复）**。改动仅 2 行，无破坏性影响。

---

#### [MED-05] `/v1/sync/{consent,bootstrap,push,pull,reset}` 缺少锁内会话撤销二次校验（Session Revocation TOCTOU）
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`backend/app/health_sync.py:97-106, 870-894`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/health_sync.py#L870-L894)
  - [`backend/app/main.py:211`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/main.py#L211)
- **相关代码与实际调用链**：
  `Depends(principal)`（无锁验会话）→ `HealthSync.install()` 5 个核心路由仅传入 `who[0].id` → `active_head(db, user_id)` 锁 `User FOR UPDATE` 后仅检查 `user.status == "active"`，未复核 `AuthSession`（而照片路由已调用 `locked_active_user(db, who)`）。
- **问题产生原因**：
  `HealthSync.install()` 收到 `locked_active_user` 后仅转交给 `install_photo_routes()`，遗漏了原有的 5 个核心同步端点（`queue.py:176-180` 存在同类次要窗口）。
- **触发条件及影响范围**：
  会话在鉴权通过与获取 `User FOR UPDATE` 锁之间的并发窗口被登出、改密或刷新令牌重放吊销时，已撤销会话仍可执行破坏性 `/v1/sync/reset` 或写入健康数据。
- **复现或验证证据**：
  对照 `health_sync.py:97-106, 870-894`、`meal_photos.py:165` 与 `auth.py` `locked_active_user` 实现交叉确认。
- **建议修复方案**：
  将 `who` 传入 `HealthSync` 的 5 个同步方法，`active_head(db, who)` 统一调用 `locked_active_user(db, who)`。
- **修复风险及优先级**：**P2（安全加固）**。改动小、风险极低。

---

#### [MED-06] 并发 `Auth.purge()` 导致 `/v1/auth/refresh` 与 `/v1/auth/password/reset` 抛出未捕获 `AttributeError`（HTTP 500）
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`backend/app/auth.py:299-316, 378-391, 520-561`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/auth.py#L299-L316)
- **相关代码与实际调用链**：
  `refresh()` / `reset()` 先无锁查询 `AuthSession` / `Challenge` → 锁 `User FOR UPDATE` → 二次 `FOR UPDATE` 重读 `prior` / `challenge` → 直接访问 `prior.rotated` / `challenge.attempts += 1`。
- **问题产生原因**：
  锁内重读结果未做 `None` 判定；`account-maintenance` 进程定期执行的 `Auth.purge()` 可在两次查询之间删除已过期会话、挑战或待注销账号。
- **触发条件及影响范围**：
  临近过期的刷新请求或密码重置请求与后台 `Auth.purge()` 并发重叠时，接口抛出未捕获 `AttributeError` 返回 HTTP 500，污染服务端异常告警并破坏客户端预期 401/400 错误语义。
- **复现或验证证据**：
  逐行核对 `auth.py:299-316, 378-391, 520-561` 的无锁预读与锁内重读路径确认缺失空值守卫。
- **建议修复方案**：
  锁定重读后显式判空：`if not user or not prior: raise Fault(401, "auth")` 与 `if not user or not challenge: raise Fault(400, "invalid_challenge")`。
- **修复风险及优先级**：**P2**。修复风险极低。

---

#### [MED-07] `sync_schemas.validate_payload()` 递归遍历无深度限制，2 KB 嵌套 JSON 触发 `RecursionError`（HTTP 500）
- **严重程度**：Medium ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：[`backend/app/sync_schemas.py:12-44`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/sync_schemas.py#L12-L44)
- **相关代码与实际调用链**：
  `POST /v1/sync/push` → Pydantic 校验 `PushOperation.payload` → `validate_payload()` → 内部 `_walk(node)` 纯 Python 递归遍历。
- **问题产生原因**：
  Python C 实现的 `json.loads` 支持解码 >1000 层嵌套 JSON，但 `validate_payload()` 使用纯 Python 递归且无深度上限，导致栈溢出抛出 `RecursionError`（Pydantic v2 不将其转为 422）；另 L41 `node.startswith("data:image/")` 区分大小写且未去前导空白。
- **触发条件及影响范围**：
  任意已认证用户发送 ~2 KB 深度嵌套 JSON 至 `/v1/sync/push` 即可稳定触发未捕获 HTTP 500。
- **复现或验证证据**：
  隔离 Python 实测：`validate_payload(json.loads('{"a":' + '['*1000 + ']'*1000 + '}'))` 稳定抛出 `RecursionError`。
- **建议修复方案**：
  改用显式栈迭代遍历并限制最大嵌套深度（如 32 层，超限抛 `ValueError` 返回 422），同时改用 `node.lstrip().lower().startswith("data:image/")`。
- **修复风险及优先级**：**P2**。修复隔离在单函数内，风险极低。

---

#### [MED-08] 认证接口在持数据库连接与 `User` 排他行锁期间同步执行 Argon2id（~19 MiB/次），存在连接池耗尽与 512 MiB 容器 OOM 风险
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`backend/app/auth.py:243-290, 405, 446-453, 473-478`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/auth.py#L243-L290)
  - [`backend/ops/hk/compose.yaml:43`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/compose.yaml#L43)
- **相关代码与实际调用链**：
  `POST /v1/auth/{register,login,password/reset,password/change,delete}` → 开启 SQLAlchemy 事务并加 `User FOR UPDATE`（或 `pg_advisory_xact_lock`）→ 同步调用 `PasswordHasher`（Argon2id `memory_cost=19456 KiB`）。
- **问题产生原因**：
  CPU/内存密集型 Argon2id 哈希与校验被放置在数据库事务和行锁内部执行；`change` 在锁内连续执行两次 Argon2（verify + hash）；`register` 在 hash 与 `flush` 之后才检查 `body.agreements`。
- **触发条件及影响范围**：
  认证突发并发（15–25 个并发请求）时可同时占满 SQLAlchemy 默认 15 连接池并推高 `api` 容器内存（仅 `512m` 上限）触发 OOM 或拖慢全站业务查询。
- **复现或验证证据**：
  对照 `auth.py` 事务边界、Argon2 参数与 `ops/hk/compose.yaml:43` `mem_limit: 512m` 计算核实（20 并发 × ~19 MiB ≈ 380 MiB 瞬时峰值叠加常驻进程内存逼近上限）。
- **建议修复方案**：
  先校验协议并在专用 4–6 并发信号量内完成 Argon2 哈希/校验，再开启短事务锁 `User` 复核 `password_hash` 未变更且 `status == "active"` 后提交。
- **修复风险及优先级**：**P2（配合 `CRIT-01` 恢复单 IP 限流后风险可控，仍建议尽快解耦）**。需留意先验后锁时复核密码版本避免并发改密竞争。

---

#### [MED-09] 香港部署运行于 `ENVIRONMENT=test` 弱化配置护栏，`HEALTH_CONTENT_KEY_FILE` 异常被静默吞掉且 `/health/ready` 探活不全
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`backend/app/config.py:56-71`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/config.py#L56-L71)
  - [`backend/ops/hk/compose.yaml:8, 13`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/compose.yaml#L8)
  - [`backend/app/health_sync.py:69-73`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/health_sync.py#L69-L73)
  - [`backend/app/main.py:254-260`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/main.py#L254-L260)
- **相关代码与实际调用链**：
  `ops/hk/compose.yaml:8` 设 `ENVIRONMENT=test` → `config.py:56-71` 仅在非 `test` 阻断危险测试模式；`HealthSync.__init__` 捕获 `ValueError: pass` 静默置 `vault=None`；`/health/ready`（`main.py:254-260`）仅查 `ai_requests`/`users`/`ai_attempts` 三表。
- **问题产生原因**：
  `config.py` 禁止 `production` 迫使线上使用 `ENVIRONMENT=test`；内容密钥加载失败未 fail-fast 也无日志；就绪探针未随 0011–0015 迁移更新。
- **触发条件及影响范围**：
  香港发版若漏跑 0015 迁移或密钥文件权限/格式配置错误，容器仍报告 `/health/ready` 200 健康，直至真实用户请求 `/v1/sync/*` 或 `/v1/sync/photos/*` 时全线 503/500；且 `ENVIRONMENT=test` 绕过了对 `legacy_mock`/`mock_mail_capture`/`seed-synthetic` 的运行期防御。
- **复现或验证证据**：
  对照 `config.py:56-71`、`ops/hk/compose.yaml:8,13`、`health_sync.py:69-73` 与 `main.py:254-260` 源码确认。
- **建议修复方案**：
  引入独立 `staging`/`hosted_mock` 环境枚举永久封禁测试桩；配置了 `HEALTH_CONTENT_KEY_FILE` 加载失败直接启动崩溃；`/health/ready` 补齐 `account_agreements`/`health_records`/`meal_photo_backups` 及 `health_sync.vault` 就绪检查。
- **修复风险及优先级**：**P1（0.4.2 发布前强烈建议补齐 `/health/ready` 与密钥 fail-fast）**。风险低，避免带病发版。

---

#### [MED-10] 容器、Compose、Caddy 安全加固缺口及 Worker 缺少 `stop_grace_period` 导致 60s 调用被 `SIGKILL`
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`backend/compose.yaml:1-59`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/compose.yaml#L1-L59)
  - [`backend/ops/hk/compose.yaml:1-70`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/compose.yaml#L1-L70)
  - [`backend/ops/hk/compose.release.yaml:1-49`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/compose.release.yaml#L1-L49)
  - [`backend/ops/hk/Caddyfile:1-24`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/Caddyfile#L1-L24)
  - [`backend/app/main.py:185-189`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/main.py#L185-L189)
- **相关代码与实际调用链**：
  `docker compose restart/down` → 默认 10s 后 `SIGKILL` 正在执行 `TOTAL_TIMEOUT=60s` 上游调用的 `worker`；`ops/hk/Caddyfile` 转发前未设 `request_body { max_size }` 与安全响应头；`main.py:185` 未按环境关闭 `/docs`/`/openapi.json`。
- **问题产生原因**：
  ① `worker` 缺 `stop_grace_period`；② `db`/`api`/`account-maintenance` 缺 `internal: true` 网络隔离与 `cap_drop: ["ALL"]`/`no-new-privileges`/`read_only`/`pids_limit`；③ `compose.yaml:26` 裸插值 `${POSTGRES_PASSWORD}` 遇特殊字符会破坏 DSN；④ Caddyfile 缺体大小限制与安全头；⑤ 未叠加 `compose.release.yaml` 时 `ops/hk/compose.yaml` 向子服务继承未挂载的密钥环境变量；⑥ 线上暴露 FastAPI Swagger 端点。
- **触发条件及影响范围**：
  每次重启或发版若恰有在途真 AI 调用，10s 后强杀会留下 `unknown` 冻结 ¥2.20 并逼近全局熔断阈值；大请求体在到达 Python 前未被反代拦截；容器被突破后攻击面偏大。
- **复现或验证证据**：
  完整通读 `compose.yaml`、`ops/hk/compose*.yaml`、`ops/hk/Caddyfile`、`main.py` 配置确认。
- **建议修复方案**：
  为 `worker` 设置 `stop_grace_period: 75s`；收敛网络与容器权限、加固 Caddyfile 请求体上限与响应头、清空子服务冗余密钥变量、非本地环境关闭 `/docs`/`/redoc`/`/openapi.json`。
- **修复风险及优先级**：**P2（其中 `stop_grace_period` 与 Caddy `request_body` 上限建议 0.4.2 同步合入）**。风险低，需在灰度环境验证容器 `read_only` 临时目录挂载。

---

#### [MED-11] `schemas.decode_jpeg()` 依赖 Pillow 无操作 `JpegImageFile.verify()`，截断/损坏 JPEG 绕过校验消耗不可退回额度
- **严重程度**：Medium ｜ **确认状态**：已确认（隔离复现）
- **文件路径及行号**：
  - [`backend/app/schemas.py:17-34`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/schemas.py#L17-L34)
  - [`backend/app/deepseek_provider.py:142`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/deepseek_provider.py#L142)
- **相关代码与实际调用链**：
  `POST /v1/ai/requests` → `schemas.decode_jpeg()` → `Image.open(io.BytesIO(raw))` → `image.verify()`（在 Pillow `JpegImageFile` 上为空操作）。
- **问题产生原因**：
  Pillow `11.2.1` 的 `JpegImageFile._open()` 在 `SOS (0xFFDA)` 即停止，且 `verify()` 仅关闭句柄不解码扫描流也不校验 `EOI (0xFFD9)`；`Image.open()` 未传 `formats=("JPEG",)` 也未检验 `min(image.size) > 0`。
- **触发条件及影响范围**：
  损坏或恶意构造的截断 JPEG 能通过 API 入队与 Worker 预检，发出上游真 AI 请求并扣除用户不可退回发送次数与费用。
- **复现或验证证据**：
  隔离 Python 实测：仅含帧头与 SOS 头、0 字节像素扫描数据、无 EOI 的 623 字节截断 JPEG 顺利通过 `decode_jpeg()`，而 `Image.load()` 抛出 `OSError: image file is truncated (0 bytes not processed)`。
- **建议修复方案**：
  改为 `Image.open(io.BytesIO(raw), formats=("JPEG",))`，检查 `min(image.size) > 0 and max(image.size) <= 1280` 后调用 `image.load()`（确保 `LOAD_TRUNCATED_IMAGES = False`）。
- **修复风险及优先级**：**P2（真实 AI 放行前必解）**。CPU 开销轻微，安全收益明确。

---

#### [MED-12] 未限流 `/v1/ai/requests/{id}/cancel` 预抢全局 `ai_control FOR UPDATE` 锁；Worker 心跳遇单次 DB 瞬态异常永久退出
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`backend/app/queue.py:863-888`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/queue.py#L863-L888)
  - [`backend/app/worker.py:49-56`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/worker.py#L49-L56)
- **相关代码与实际调用链**：
  `POST /v1/ai/requests/{id}/cancel` → `Queue.access(..., action="cancel")`（先锁 `ai_control FOR UPDATE` 再查 `AIRequest`）；`Worker.run_one()` 心跳子线程 `except SQLAlchemyError: return`。
- **问题产生原因**：
  ① `/cancel` 在确认请求是否存在、是否归属当前用户或是否已终态之前就排他锁住全站单例 `ai_control`；② 心跳线程将任何瞬态数据库异常视为永久停止条件直接退出线程。
- **触发条件及影响范围**：
  ① 任意已登录用户对随机 UUID 高频调用 `/cancel` 即可争抢全站 `ai_control` 行锁拖慢所有 AI 入队与派发；② 线上数据库 1 秒抖动会导致在途 60s 真 AI 请求失去租约续期，最终被判 `lease_expired_uncertain` 丢弃付费结果。
- **复现或验证证据**：
  对照 `queue.py:863-888` 锁获取次序与 `worker.py:49-56` 异常分支源码核实。
- **建议修复方案**：
  `/cancel` 先做无锁预检（404/410/已终态直接返回不碰 `ai_control`）并加每用户限流；`heartbeat()` 捕获 `SQLAlchemyError` 后记录告警并 `continue` 重试，仅在返回 `False` 或不可恢复 `Fault` 时退出。
- **修复风险及优先级**：**P2**。修复范围局部、风险低。

---

#### [MED-13] `budget_policy.py` 存在 READ COMMITTED 幻读插入竞态、全历史 `cny:user:*` 行锁放大与同秒排序不确定性
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：[`backend/app/budget_policy.py:52-62, 83-103, 210-228`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/budget_policy.py#L210-L228)
- **相关代码与实际调用链**：
  `grant_budget(scope="user_daily_default")` 扫描 `BudgetAccount.id LIKE 'cny:user:%:____-__-__' FOR UPDATE` 并并发于 `Queue.ensure_user_account()`；`_default_allowance()` 按 `(period DESC, created_at DESC)` 取首条。
- **问题产生原因**：
  ① 调整全站日默认额度未锁 `AIControl`，与并发首次建账户在 PG READ COMMITTED 下存在幻读插入竞态；② SQL 层面未按日期过滤，锁住全部历史天数账户并在循环内做 N+1 查询；③ 缺少同秒确定性次序键。
- **触发条件及影响范围**：
  用户增长后调整默认日预算将锁住大量历史行并阻塞全站 AI 入队，且并发首单用户可能拿到旧日额度；同一秒内连续授权可能返回不确定结果。
- **复现或验证证据**：
  对照 `budget_policy.py:52-62, 83-103, 210-228` SQL 查询与事务锁范围确认。
- **建议修复方案**：
  锁 `AIControl` 串行化默认额度变更与首建账户；在 SQL 中下推日期下界并消除 N+1 聚合；为 `_default_allowance` 增加 `amount DESC, id DESC` 次序键。
- **修复风险及优先级**：**P2**。建议与 PG 并发测试一起验证。

---

#### [MED-14] `AccountSession` 无状态变更订阅导致 `AccountContext.phase` 陈旧；`authenticate()` 过早递增 `generation` 且 `logout()` 在刷新在途漏撤销服务端会话
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/application/accounts/session.ts:67-84, 91, 103, 119, 186, 210, 220-238`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/accounts/session.ts#L67-L84)
  - [`health-ai-app/src/app/accounts/AccountBoundary.tsx:22, 71, 111, 155-160`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/accounts/AccountBoundary.tsx#L22)
  - [`health-ai-app/src/features/me/SyncSettingsScreen.tsx:31, 88-103`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/me/SyncSettingsScreen.tsx#L31)
- **相关代码与实际调用链**：
  离线冷启 → `AccountBoundary` 记录 `phase='offline'` → 恢复联网后后台同步触发 `auth.refresh()` 使内部 `auth.state.phase='ready'` → 因无订阅回调，`AccountContext.phase` 永不更新 → `SyncSettingsScreen` 读取陈旧 `phase` 隐藏「立即同步」并禁用 0.4.2 照片云备份开关。
- **问题产生原因**：
  ① `AccountSession` 缺少向 React 状态层发布变更的订阅机制；② `authenticate()` 在网络返回前递增 `this.generation`，且抛 `agreements_required` 时未登出已签发 `pair`；③ `logout()` 在 `this.flight` 刷新在途且旧 `access` 临期时跳过服务端撤销。
- **触发条件及影响范围**：
  所有离线冷启后恢复联网的托管账号用户均会卡在「需重新登录」而无法开启 0.4.2「餐食照片云备份」或点击「立即同步」；反方向上服务端踢下线也无法实时驱动界面跳登录；登出与刷新并发时服务端会话可能持续有效至过期。
- **复现或验证证据**：
  沿 `session.ts:67-238` → `AccountBoundary.tsx:22-160` → `SyncSettingsScreen.tsx:31-103` 全调用链核实无任何 listener 注册或状态同步。
- **建议修复方案**：
  为 `AccountSession` 增加 `subscribe()` 并在 `AccountBoundary` 同步更新 `state`；延迟 `++this.generation` 至鉴权成功（`agreements_required` 尽力登出临时 `pair`）；`logout()` 在清本地后补撤销在途刷新产出的令牌。
- **修复风险及优先级**：**P1（阻断离线恢复后的 0.4.2 照片云备份开关，建议 0.4.2 发布前修复）**。改动清晰、风险低。

---

#### [MED-15] 托管模式 `runGateway()` 恢复纠正任务漏带 `userDescription`、仅轮询 `pending[0]` 饥饿后续任务、取消窗口遗留 `ai_gateway_operation:*` 标记
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/application/jobRunner.ts:441-449, 495-503, 525-544, 583, 602-606`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/jobRunner.ts#L495-L503)
  - [`health-ai-app/src/infrastructure/persistence/mealRepository.ts:305-313, 535-548`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/persistence/mealRepository.ts#L305-L313)
- **相关代码与实际调用链**：
  App 重启/前台恢复 → `runGateway()` → `gatewayPendingJobs()`（仅选基础列）→ 仅取 `pending[0]` 并传 `userDescription: null` → 进 `acceptRecognition()`；另在 `reserveRequest()` 与 `gateway.submit()` 之间若遇取消则跳过清除 `ai_gateway_operation:<jobId>`。
- **问题产生原因**：
  ① `gatewayPendingJobs()` 未读 `result_json`/`user_description` 并硬编码 `null`，绕过纠正任务不可靠结果保护；② 轮询只处理队列首项 `pending[0]` 即返回；③ 预留标记写入与实际发网之间缺取消回滚清理。
- **触发条件及影响范围**：
  多餐并发提交或杀进程恢复纠正任务时，后续任务被队首饥饿延迟；纠正任务可能接受坏结果；在途取消/切号可能使任务永久滞留空刷 404 后锁死 `delivery_uncertain`。
- **复现或验证证据**：
  逐行核对 `jobRunner.ts:441-606` 与 `mealRepository.ts:305-313, 535-548` 确认。
- **建议修复方案**：
  `gatewayPendingJobs()` 补读 `idempotency_key`/`result_json`/`user_description` 复用 `claimNextJob` 规则；非定向轮询遍历所有 `pending` 任务；未发送即取消时事务内回滚预留并删去 `ai_gateway_operation:*`。
- **修复风险及优先级**：**P2**。风险低，易于单测覆盖。

---

#### [MED-16] 健康同步本地恢复与保留清理数据一致性缺陷（复活餐食照片永删、伪 `completed` 任务、保留清理重推墓碑）
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts:295-325, 341-354`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts#L311-L354)
  - [`health-ai-app/src/infrastructure/persistence/retention.ts:28-37, 60-86`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/persistence/retention.ts#L60-L86)
- **相关代码与实际调用链**：
  远端合并复活已删餐食 → `applyMeal()` L316 跳过所有本机 `status='deleted'` 照片，L341-351 为无已完成 `sources` 的餐食强插 `state='completed'` 占位 `ai_jobs`；定时清理 `retention.ts` 直接删 24h 前已删餐食子行触发 `sync_*_delete` 触发器。
- **问题产生原因**：
  ① 冲突复活整餐与单照删除共用 `local.status === 'deleted'` 跳过分支；② 占位 `ai_jobs` 硬编码 `state='completed'`；③ `retention.ts` 写事务未包裹 `withRemoteApplyGuard` 且 L63 漏检非空 `payload_json` 的待推墓碑。
- **触发条件及影响范围**：
  多设备并发「一端删餐、一端改餐」后餐食复活但全部照片永久消失；未识别/失败餐食同步到他端被伪造为已完成任务；本地运行超过 24h 后保留清理会反复把已删餐食重新推入 `sync_outbox` 产生冗余同步流量。
- **复现或验证证据**：
  对照 `cloudSyncRepository.ts:295-354`、`migrations.ts` `sync_*` 触发器及 `retention.ts:28-86` 逐行核验确认。
- **建议修复方案**：
  ① 整餐由 `deleted_at IS NOT NULL` 复活时允许远端非删除照片恢复为 `'missing'`；② 占位 `ai_jobs` 的 `state` 跟随 `safeStatus` 并在真实 `sources` 到达时清除；③ `retention.ts` 全部写事务包裹 `withRemoteApplyGuard` 并跳过任意在 `sync_outbox` 中的餐食。
- **修复风险及优先级**：**P2**。需与 `HIGH-01` 联动回归多端删餐/删照冲突单测。

---

#### [MED-17] `RecordsDataController` 在 StrictMode/重放后永久卡死 `loading: true`；`MealRoute` 陈旧闭包覆盖、跨餐泄漏 ref 与 `useMealDetail` 警告泄漏
- **严重程度**：Medium ｜ **确认状态**：已确认（隔离复现 + 代码验证）
- **文件路径及行号**：
  - [`health-ai-app/src/features/records/recordsDataController.ts:56-79, 149-163`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/records/recordsDataController.ts#L149-L163)
  - [`health-ai-app/src/app/screens/MealRoute.tsx:48-52, 150-151, 173-199`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/screens/MealRoute.tsx#L173-L199)（`fd0fe3c` 行号，工作区顺延 2 行）
  - [`health-ai-app/src/app/screens/AppRouter.tsx:129`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/screens/AppRouter.tsx#L129)
  - [`health-ai-app/src/app/useMealDetail.ts:26-36`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/useMealDetail.ts#L26-L36)
- **相关代码与实际调用链**：
  `RecordsDataController.setContext()` → 在途读取开始 → `dispose()`（仅递增 `dashboardGeneration` 不清空 `this.context`）→ `activate()` → `setContext(相同参数)` 早退；`AppRouter.tsx:129` 无 `key` 复用 `<MealRoute>`；`MealRoute` `edit.refresh` 直接用闭包 `d` 调 `setDetail`。
- **问题产生原因**：
  `dispose()` 丢弃结果却保留相等判断依据 `this.context`；`MealRoute` 切换 `mealId` 未重置实例与状态，`onResolveReplace` 用 `Promise.all` 而非 `Promise.allSettled`；`useMealDetail` 未随 `detailId` 清空旧 `detailWarning`。
- **触发条件及影响范围**：
  React StrictMode 或快速切页重挂后饮食页永久卡在加载骨架屏；快速在不同餐食详情间切换或并发编辑时可能串显前一餐的错误/加载状态或用陈旧详情覆盖新状态。
- **复现或验证证据**：
  隔离 Node 24 实测：`RecordsDataController` 在 `setContext` 进入在途读取后调用 `dispose()` → `activate()` → `setContext(相同参数)`，输出 `loading: true, data: null` 且永不再发查询；其余调用链经源码逐行核实。
- **建议修复方案**：
  `dispose()` 重置 `this.context = null`；`AppRouter` 为 `<MealRoute key={route.mealId} />` 加键；`edit.refresh` 改用函数式 `setDetail` 并调 `bumpDetailEpoch()`；`onResolveReplace` 改用 `Promise.allSettled`；`detailWarning` 随 `mealId` 清空。
- **修复风险及优先级**：**P2**。修复范围局部、风险低。

---

#### [MED-18] 客户端 UI 生命周期、定时器/动画泄漏、双点竞态及日志脱敏集无限滞留令牌
- **严重程度**：Medium ｜ **确认状态**：已确认（代码与调用链验证）
- **文件路径及行号**：
  - [`health-ai-app/src/app/localRecovery.ts:4, 19-70`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/localRecovery.ts#L19-L70) + [`useLocalSnapshot.ts:64-73`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/useLocalSnapshot.ts#L64-L73)
  - [`health-ai-app/src/app/useAppBoot.ts:28-44`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/useAppBoot.ts#L28-L44)
  - [`health-ai-app/src/features/recipes/RecipeDetailScreen.tsx:139, 151, 155`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/recipes/RecipeDetailScreen.tsx#L139), [`RecipeStack.tsx:21, 32, 38`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/recipes/RecipeStack.tsx#L21), [`RecipeAssistantDock.tsx:96-104`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/recipes/RecipeAssistantDock.tsx#L96-L104)（`fd0fe3c`）, [`Sheet.tsx:44`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/ui/moonlight/Sheet.tsx#L44)
  - [`health-ai-app/src/features/meals/MealResultScreen.tsx:308-315`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/meals/MealResultScreen.tsx#L308-L315), [`RecordsScreen.tsx:59-71`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/records/RecordsScreen.tsx#L59-L71), [`MealCameraScreen.tsx:82-104`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/meals/MealCameraScreen.tsx#L82-L104)
  - [`health-ai-app/src/infrastructure/logging/logger.ts:17-30`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/logging/logger.ts#L17-L30)
- **相关代码与实际调用链**：
  `useLocalSnapshot` 心跳与用户刷新共用 `createLocalReader`；`useAppBoot` 启动链；`RecipeDetailScreen`/`Sheet`/`RecipeAssistantDock` 动画回调；`MealResultScreen`/`RecordsScreen`/`MealCameraScreen` 按钮点击；`AccountSession` 令牌刷新 → `logger.registerSecretForRedaction()`。
- **问题产生原因**：
  ① `createLocalReader` 覆盖 `latest` 而不合并参数，且失败后 3s `setTimeout` 不可取消；② `useAppBoot` 两步之间缺 `cancelled` 检查且 `deferredStartupMaintenance` 无 `.catch()`；③ 关闭动画卸载时未 `.stop()` 且不判 `{ finished }`，`reduceMotion` 下漏清 `takenId`，`slideAway` 被打断锁死 `closing`；④ 删餐与快门仅靠 React state 防双击；⑤ `logger.ts` `knownSecrets` `Set` 仅增不删。
- **触发条件及影响范围**：
  心跳刷新可吞掉用户全量刷新；快速退出食谱/弹层可能误弹无关路由或锁死浮层交互；同帧双击可并发触发两次删餐或连拍；长会话中每 10 分钟轮换的旧 `access_token`/`refresh_token` 永久滞留内存并拖慢每次写日志的脱敏扫描。
- **复现或验证证据**：
  逐文件通读上述 9 个前端源码模块并交叉检查所有调用方确认。
- **建议修复方案**：
  补齐 `createLocalReader` 参数合并与可中止睡眠、`useAppBoot` 取消检查与 `.catch`、动画卸载 `.stop()` 与 `finished` 守卫、破坏性/快门操作 `useRef` 同步锁，以及在登出/注销/切号/删 Key 时清理 `knownSecrets`。
- **修复风险及优先级**：**P2**。可按模块分批小步修复，风险低。

---

#### [MED-19] Android Manifest、Expo 构建配置、本地脚本与契约安全/一致性缺口
- **严重程度**：Medium ｜ **确认状态**：已确认（`apkanalyzer` 实测 APK + 代码验证）
- **文件路径及行号**：
  - [`health-ai-app/app.json:32-37, 55`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/app.json#L32-L37), [`health-ai-app/eas.json:14-15, 50`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/eas.json#L14-L15), [`plugins/androidBuildProfile.cjs:69-72`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/plugins/androidBuildProfile.cjs#L69-L72)
  - [`health-ai-app/scripts/start-web-preview.cjs:96, 124`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/scripts/start-web-preview.cjs#L96), [`scripts/scan-secrets.js:13-21`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/scripts/scan-secrets.js#L13-L21), [`scripts/audit-production-bundle.ts:30-33`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/scripts/audit-production-bundle.ts#L30-L33), [`health-ai-app/.easignore`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/.easignore)
  - [`backend/contracts/client-reference/`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/contracts/client-reference), [`backend/openapi.json`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/openapi.json)
- **相关代码与实际调用链**：
  Expo Prebuild/EAS 构建链（`app.json`/`eas.json`/`plugins/*`/`.easignore`）→ Android APK Manifest；本地预览代理脚本 `start-web-preview.cjs`；审计脚本 `scan-secrets.js` & `audit-production-bundle.ts`；后端契约快照 `client-reference/*` & `openapi.json`。
- **问题产生原因**：
  ① `app.json`/插件未为 Android API 24–27 设置 `android:usesCleartextTraffic="false"`，且生产构建未剥离 `expo-dev-client` 与其 `BROWSABLE` 深链 `exp+app://`；② `expo-secure-store` 依赖逆序 Mod 覆盖备份规则；③ `eas.json` `development` 开启原型开关劫持主 App、`hosted-internal` 硬编码公网 IP、`gateway-test`/`preview` 未禁危险变量覆盖；④ `start-web-preview.cjs` 盲目改写任意 `Origin` 头；`artifacts/`（1.6 GB）未进 `.easignore`；`scan-secrets.js` 仅扫 `sk-...` 且漏扫 `.py/.sh/.kt/.sql`；`audit-production-bundle.ts` 未覆盖 `hosted-internal`；⑤ `client-reference/*` 3/5 漂移，`openapi.json` 缺 0.4.0–0.4.2 9 个端点与 10 个 Schema。
- **触发条件及影响范围**：
  Android 7–8.1 设备不阻止明文 HTTP 降级，第三方 App/网页可拉起 `exp+app://`；运行本地预览代理时任意恶意网页存在本地 CSWSH 风险；EAS 云构建会上传 1.6 GB 历史 APK/日志；安全扫描与生产产物审计存在显著覆盖盲区。
- **复现或验证证据**：
  对现存 `health-ai-app/artifacts/qingshiji-0.4.1-vc55-hosted-internal.apk` 执行 `apkanalyzer manifest print` 实测确认 `minSdkVersion=24`、无 `usesCleartextTraffic`/`networkSecurityConfig`、存在 `exp+app://` `BROWSABLE` `intent-filter`；并逐项核对脚本、`.easignore` 与 `openapi.json` 路由差异。
- **建议修复方案**：
  增加 `usesCleartextTraffic="false"` 配置插件；仅在 `development` 引入 `expo-dev-client`；`artifacts/` 加入 `.easignore`；收敛 `start-web-preview.cjs` Origin 白名单；扩展 `audit-production-bundle.ts` 覆盖 `hosted-internal`；清理或同步 `client-reference/*` 并重新导出 `openapi.json`。
- **修复风险及优先级**：**P2（其中 API 24–27 禁明文、移除生产包 `expo-dev-client` 与 `.easignore` 建议 0.4.2 前完成）**。配置改动风险低，需在构建后用 `apkanalyzer` 复核 Manifest。

---

### D. Low 级别问题（10 项）

| 编号 | 位置 | 问题与根因 | 验证状态 | 建议修复 | 优先级 |
| --- | --- | --- | --- | --- | --- |
| **LOW-01** | [`backend/ops/auth_maintenance.py:14-17`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/auth_maintenance.py#L14-L17)、[`backend/app/account_maintenance.py:17-31`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/account_maintenance.py#L17-L31) | `ops/auth_maintenance.py purge` 仅调用一次 `auth.purge()`（最多 100 条），忽略 `more` 返回值即打印 `"completed"` 且实例化了整套 `create_app`；`account_maintenance.py` 批排空时不检查 `stopped`（`SIGTERM` 无响应）、仅捕获 `SQLAlchemyError` 且无运行日志。 | 已确认（代码验证） | CLI 改为直连 `Auth` 并循环 `while auth.purge(): pass`；守护进程批循环检查 `stopped`、补结构化日志与异常容错。 | P3 |
| **LOW-02** | [`backend/app/auth.py:137-162, 323-330`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/auth.py#L137-L162) | `Auth.issue()` 内四次调用 `self.now()`，跨刷新过期最后一秒可能产出 `expires_in <= 0` 或 `access_expires > refresh_expires`。 | 已确认（代码验证） | 单次采样 `now = self.now()` 传入 `issue()`，`access_seconds <= 0` 抛 401。 | P3 |
| **LOW-03** | [`backend/app/health_sync.py:583-621`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/health_sync.py#L583-L621)、[`backend/app/recipes.py:34-82`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/recipes.py#L34-L82) | 3-way `merge()` 后未复检 64 KiB `MAX_PAYLOAD_BYTES`，且过期 `weight_entry` 冲突前多余解密 2 次；`/v1/recipes/*` 抛 `HTTPException` 被 `main.py:243` 全映射为 `"bad_request"` 且列表/详情缺 `ETag`/`Cache-Control`。 | 已确认（代码验证） | 前置 `entity_type` 检查并复检合并后体积；`recipes.py` 改抛 `Fault` 并补 `.get("cover_revision")`。 | P3 |
| **LOW-04** | [`backend/app/auth_schemas.py:30-35, 72`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/auth_schemas.py#L30-L35)、[`sync_schemas.py:64`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/sync_schemas.py#L64)、[`mail.py:35-48`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/mail.py#L35-L48) | 字符串字段允许 `\x00`，PG 抛 `DataError` 映射为 503 `"server"` 而非 422；`FileTestMailbox` 在 `/tmp/qingshi-test-mail` 缺属主与 `O_NOFOLLOW` 检查；Pydantic 报 6 条 `Field(repr=False)` 告警且 `Tokens` 令牌字段未标 `repr=False`。 | 已确认（隔离复现） | 校验层拒绝 `\x00`；测试邮箱校验属主与 `O_NOFOLLOW`；改用 `Annotated`/正确 `repr=False` 写法。 | P3 |
| **LOW-05** | [`backend/app/gateway_provider.py:155-162`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/gateway_provider.py#L155-L162)、[`worker.py:46, 94-97`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/worker.py#L46)、[`reconciliation.py:23-38`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/reconciliation.py#L23-L38)、[`ops/ai_maintenance.py:74-77`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/ai_maintenance.py#L74-L77)、[`queue.py:713-716`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/queue.py#L713-L716)、[`send_limits.py:141-154`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/send_limits.py#L141-L154) | `response_result` 接受 `NaN`/`Infinity` 且代码围栏切分与客户端不一致；`worker.py:46` `build_request()` 在 `try:` 外，坏负载循环重试 24h 无日志；私钥文件检验在 5 处实现不一致（缺 `O_NOFOLLOW`/`S_ISREG`/`st_uid`）；`seed-synthetic` 未检查 `provider == "mock"`；`finish()` 硬编码比对 `CNY_POLICY` 而非 `not price.synthetic`；`send_limits.available` 共享额度仅扣减单用户在途数。 | 已确认（代码验证） | 统一私有文件安全打开函数；`build_request` 移入 `try`；`json.loads` 禁用 `NaN`/`Infinity`；修正 `seed-synthetic` 与 `not price.synthetic` 判定。 | P3 |
| **LOW-06** | [`health-ai-app/src/application/cloudSync.ts:541-547`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/cloudSync.ts#L541-L547)、[`useAppLifecycle.ts:80-93`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/useAppLifecycle.ts#L80-L93)、[`recoveryCoordinator.ts:23-35`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/recoveryCoordinator.ts#L23-L35) | `instrumentCloudSyncWrites` 对一切事务/写入都调用 `sync.notifyLocalChange()`；托管模式下 `useAppLifecycle` 每 30s 既调 `sync.start()` 又无条件跑 `due_check`（其 `recoveryCoordinator.permit` 开事务再次唤醒同步），造成每 30 秒双次 `/v1/sync/pull`。 | 已确认（代码验证） | `recoveryCoordinator` 与 `recipeCatalog` 使用未包装同步触发的 `db`，或 `notifyLocalChange` 仅在 `sync_outbox` 非空时调度。 | P2 |
| **LOW-07** | [`health-ai-app/src/application/clearData.ts:72`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/clearData.ts#L72)、[`photoStore.ts:2, 59, 79`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/photos/photoStore.ts#L59)、[`mealRepository.ts:253, 881, 1066`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/persistence/mealRepository.ts#L1066)、[`recipeAssistant.ts:135-141, 180`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/recipeAssistant.ts#L135-L141)、[`healthRepository.ts:87, 140`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/persistence/healthRepository.ts#L87)、[`jobRunner.ts:516`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/jobRunner.ts#L516) | ① `clearAllData`/`clearSyncBusinessData` 漏删 `meal_photo_file_deletions`；② `photoStore.ts` 从 `preparedImageCache.ts` 而非 `imagePrep.ts` 调失活函数，漏掉在途 `inflight` 围栏；③ `saveFoodCorrection`/`MealPhotoCloud` 漏加 `NOT retiredReplaceJob`；④ `canDiscardForRetake` 未计手动纠正食物；⑤ `askGateway` 遇 502/504 写 `delivery_uncertain` 却未返回 `resume` 句柄；⑥ 多设备时钟快慢差可导致 `PlanningError('clock')` 锁死健康档案编辑；⑦ `runGateway` 发现缺文件未调 `markPhotoMissing`，多图重识存 `""` 而非 `null`。 | 已确认（代码验证） | 逐项补齐表清单、统一缓存围栏、补 `retiredReplaceJob`/手动食物判断/`resume` 句柄，时钟校验容忍跨端小幅偏移。 | P3 |
| **LOW-08** | [`health-ai-app/src/app/queueTriggers.ts:7-11`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/queueTriggers.ts#L7-L11)、[`SyncSettingsScreen.tsx:16-30, 52`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/me/SyncSettingsScreen.tsx#L16-L30) | `createQueueTriggers` 要求 `background -> active` 直切，iOS 走 `background -> inactive -> active` 导致 `app_resume` 永不触发；`SyncSettingsScreen` 在后台持续 3s 轮询且吞掉 `photoCloud.hasConsent()` 错误致永久卡在「读取中」。 | 已确认（代码验证） | 记录 `wasBackground` 标记；后台暂停轮询并展示读取失败重试。 | P3 |
| **LOW-09** | [`health-ai-app/package.json:32`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/package.json#L32)、[`health-ai-app/app.json:57`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/app.json#L57) | 生产原生依赖 `@react-native-community/datetimepicker@9.2.1` 在 `src/` 中 0 引用，却仍作为 Expo 插件自动链接进全部 Android/iOS 安装包。 | 已确认（代码验证） | 从 `package.json`、`app.json`、`package-lock.json` 移除并更新 `preview-integration.test.ts`。 | P2 |
| **LOW-10** | [`backend/ops/server-checks.sh:3, 14-15`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/server-checks.sh#L14-L15)、[`health-ai-app/scripts/verify-android-apk.cjs:48`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/scripts/verify-android-apk.cjs#L48)、[`MealCameraScreen.tsx:67, 121`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/meals/MealCameraScreen.tsx#L67) | `server-checks.sh` 在 `set -eu` 下遇无免密 `sudo ufw` 中断后续检查；`verify-android-apk.cjs` 未执行 `apksigner verify`；`MealCameraScreen` 的 `Linking.openSettings()` 与内部诊断屏 `.then` 缺 `.catch`。 | 已确认（代码验证） | 补 `|| true`、发布校验补 `apksigner verify`、补 `.catch`。 | P3 |

---

### E. Info 级别观察项（5 项）

1. **休眠的密码找回/重置端点**（`backend/app/auth.py:254-260, 353-414`、`backend/app/mail.py`）：当前注册从不写 `email_verified_at`，运行时仅接入空实现的 `MockMailer`，`/v1/auth/password/{forgot,reset}` 对新账号不可用，对历史已验证账号亦只写 `Challenge` 不发信却返回 `202 accepted`。
2. **数据库次要演进项**（`backend/app/db.py`、`immutability.py`、`main.py:177`、`Dockerfile:1`）：`ix_health_sync_conflicts_user_id` 与 `(user_id, operation_id)` 唯一索引冗余；时间戳列为 32 位 `Integer`（Y2038 限制）；不可变审计表触发器未覆盖 `BEFORE TRUNCATE`；`create_app` 无 FastAPI lifespan 释放 `engine.dispose()`；`Dockerfile` 基础镜像按 tag `python:3.12.10-slim` 而非 `@sha256:` digest 固定；`mock_access_token` 在 `account` 模式下依然强制必填却不使用。
3. **APK 体积与渲染观察**（`vc55` APK 实测）：尽管 `app.json:52` 设 `barcodeScannerEnabled: false`，`vc55` APK 仍内置 MLKit 条码模型与 `GmsBarcodeScanningDelegateActivity`；`MealResultScreen.tsx:197` 每次渲染调 `mealTitle()` 会重复 `JSON.parse(record.result_json)`。
4. **`vendor/deepmerge` 本地补丁跟踪**（`health-ai-app/vendor/deepmerge/`）：用于修复 `GHSA-gcqx-w48m-w2h4`（dev 依赖 `jest-config` 传递引入），因以 `link: true` 托管在锁文件中会脱离 `npm audit` 跟踪，待上游发版后建议回归官方依赖。
5. **当前工作区未提交改动观察（非 `fd0fe3c` 基线）**：
   - `health-ai-app/f2t7e7uk`、`siniz4__`、`v4kpr2km` 三个未追踪 4 字节 `blat` 文件为 CPython `tempfile` 探测残余（良性垃圾文件，但不受 `.gitignore`/`.easignore` 忽略，建议删除）。
   - 未提交修改后的 `src/features/recipes/useRecipeSession.ts` 将 `closePanel()` 改为 `collapsePanel()`，去掉了清空 `messages`/`exchanges` 与中止在途请求的入口，导致长会话中界面消息数组单调增长。
   - 审查期间工作区 `AccountScreen.tsx` 与 `authValidation.ts` 正处于实时修改中，曾短暂出现 `tsc`/ESLint/测试漂移，至审查结束时工作区已重新通过测试，提交前需确保原子性校验。

---

## 四、整体代码质量评价及依据

- **总体评分定位**：**中上（设计意识强、核心不变量严谨，但 0.4.2 增量功能与并发边界验证不足）**。
- **显著优势（已交叉验证确认安全/高质量）**：
  1. **密码与会话机制扎实**：Argon2id 参数合理、登录防账号枚举（未知邮箱走 dummy verify）、全链路不透明高熵令牌存 SHA-256 摘要、刷新令牌轮换与重放全族吊销（`auth.py`）、前后端日志脱敏与 `Cache-Control: no-store`。
  2. **静态加密与 AAD 绑定规范**：`ContentVault` 使用 AES-256-GCM + 随机 96-bit Nonce，AAD 绑定 `user_id`/`entity_type`/`entity_id`/`revision`/分块偏移，阻断跨用户/跨实体密文替换；Android 端通过 `withAndroidDataExtractionRules.cjs` 在编译后 APK 中实测完整禁用 9 项云备份与设备迁移域。
  3. **AI 计费账务与单次派发护栏严格**：全整数 `Decimal`（`Numeric(24,0)`）杜绝浮点漂移、数据库触发器与 `CHECK` 强制 `ai_send_limits` 单调不可退回、不可变审计表保护、无 HTTP 暴露的管理接口、SSRF 防护彻底（硬编码 Host/TLS1.2+/禁用代理与重定向）。
  4. **前后端 SQL 注入与路径穿越防护到位**：全库坚持参数化查询、SQLite 串行队列避免嵌套事务死锁、Android `PhotoDirectory.kt` 全路径 `Os.lstat` 不跟随符号链接。
- **主要短板**：
  1. **生产基础设施与限流边界脱节**：`CRIT-01`（Caddy→Docker bridge 代理头失效）和 `CRIT-02`（无存储配额、512m 容器对抗 200 MiB 解密）在单机 SQLite 测试里完全不可见，却直接构成线上系统级故障面。
  2. **跨子系统并发锁与错误恢复一致性存在盲区**：`CloudSyncController`、`MealPhotoCloud`、`AccountSession`、`useJobQueue`、`AccountBoundary` 与 `maintenanceLock` 之间缺乏统一的状态机与互斥边界，导致多处高危竞态与数据复活/脑裂路径（`HIGH-01`–`HIGH-05`、`HIGH-10`–`HIGH-13`）。
  3. **测试体系存在结构性盲区**：29 项关键 PG 并发测试默认跳过、`expoFileOps.ts` 0.4.2 新方法被 `nodeFileOps` 完全替代、26 个前端测试过度依赖源码正则断言。

---

## 五、确认可安全删除的死代码清单

> 以下条目均经全仓库（含动态引用、Metro 别名替换、Alembic 迁移、原生桥接、构建配置与测试）交叉核验确认无运行期调用方；删除时若附带仅测该死代码的单测或旧脚本需同步清理。

| 分类 | 文件路径及行号 | 符号 / 内容 | 核验依据 |
| --- | --- | --- | --- |
| 后端应用 | [`backend/app/main.py:18, 292-296`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/main.py#L292-L296) | `create()` `legacy_mock` 分支中的 `uid` 检查及顶部 `User` 导入 | `auth_mode == "account"` 在 L273 已返回，`legacy_mock` 下 `owner` 恒为 `"m1-local-principal"`，L293-296 永不可达。 |
| 后端应用 | [`backend/app/db.py:376`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/db.py#L376) | `SYNC_ENTITY_TYPES` | 全库 0 引用（含 migrations/ops/tests/frontend）。 |
| 后端应用 | [`backend/app/auth.py:130`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/auth.py#L130) | `purpose == "verify"` 过期时长分支 | 邮箱验证已在 0007 移除，`challenge()` 仅传入 `"reset"`。 |
| 后端应用 | [`backend/app/ai_admin.py:113-160`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/ai_admin.py#L113-L160) & [`ops/ai_maintenance.py:25, 52-55, 61, 78-88`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/ai_maintenance.py#L78-L88) | `configure_cny_vision` / `seed-cny-vision` | 写入的旧无周期账户 `cny:global`/`cny:user:<uid>` 已被月/日预算取代，执行它反而导致真 AI 报 `503 budget_unconfigured`（需同步调整 `test_real_ai_continuous.py:317`）。 |
| 后端应用 | [`backend/app/deepseek_provider.py:13, 66-78`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/deepseek_provider.py#L66-L78)、[`gateway_provider.py:70-71`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/gateway_provider.py#L70-L71)、[`provider.py:8-9`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/provider.py#L8-L9)、[`mail.py:7`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/mail.py#L7) | `DOC_VERSION`、`DisabledHTTPTransport` 及 4 个未用 `Protocol`（`HTTPTransport`、`GatewayProvider`、`Provider`、`Mailer`） | 全库 0 外部引用。 |
| 后端应用 | [`backend/app/price_policy.py:70-85`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/app/price_policy.py#L70-L85) | `reserve_candidate`（旧 USD 估算） | `app/`、`ops/` 0 引用，仅旧测试引用。 |
| 后端运维 | [`backend/ops/hk/check_release_config.py:123-127`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/hk/check_release_config.py#L123-L127) | 重复的 `worker.depends_on.api` 校验 | 与紧随其后的 L128-133 循环完全重复。 |
| 后端运维 | [`backend/ops/validate_auth_inside.py:102`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/backend/ops/validate_auth_inside.py#L102) 等 4 份历史脚本 | 断言已删除路由 `POST /v1/auth/verify-email` 返回 200 的脚本（含 `m3a/inside.py`、`m3b0/inside.py`、`m3b01/drill.py`） | 目标路由已永久移除返回 404，脚本已无法通过。 |
| 客户端依赖 | [`health-ai-app/package.json:32`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/package.json#L32) & [`app.json:57`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/app.json#L57) | `@react-native-community/datetimepicker` | `src/` 0 引用，向导测试明确断言已移除。 |
| 客户端脚本 | [`health-ai-app/scripts/export-preview-source.py`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/scripts/export-preview-source.py) | 0.2.1 时代过期导出脚本 | 漏拷 `plugins/`、`modules/photo-temp/`、`vendor/deepmerge/` 与新资源，产物无法构建。 |
| 客户端源码 | [`health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts:505`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts#L505) | `deleteWeightEntry` | 全库（含测试）0 调用。 |
| 客户端源码 | [`health-ai-app/src/infrastructure/photos/imagePrep.ts:72-81`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/photos/imagePrep.ts#L72-L81) | 重复包装 `invalidatePreparedImage`/`clearPreparedImageCache`（需先将 `inflight` 围栏合并入 `preparedImageCache.ts`） | 生产代码 0 调用，仅 `photo-processing.test.tsx` 引入。 |
| 客户端源码 | [`health-ai-app/src/infrastructure/photos/photoStore.ts:28`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/photos/photoStore.ts#L28) & [`expoFileOps.ts:126`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/infrastructure/photos/expoFileOps.ts#L126) | `FileOps.listPhotos()` | 生产代码已全部切换至递归 `listAllPhotos()`，0 生产调用。 |
| 客户端源码 | [`health-ai-app/src/application/mealEditing.ts:35, 48`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/mealEditing.ts#L35)、[`mealAppend.ts:12-13`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/application/mealAppend.ts#L12-L13) | `MealEditing.canDiscardForRetake`、`MealAppendDeps.newId`/`verifiedKeyInstance` | 生产 0 使用的冗余接口属性。 |
| 客户端源码 | [`health-ai-app/src/features/meals/MealCameraScreen.tsx:35, 108-116, 134-140`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/meals/MealCameraScreen.tsx#L108-L116) & [`usePhotoCapture.ts:273-279`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/app/usePhotoCapture.ts#L273-L279) | `CameraStage` 不可达分支 `'recognizing'`/`'saved_no_key'`、`NoKeySheet`、`returnHomeFromRecognition` | 生产永不进入该状态（清理需同步更新 `records-camera.test.tsx`、`camera-policy.test.ts`、`source-anchors.test.ts`）。 |
| 客户端源码 | [`health-ai-app/src/features/health/ProfileSummary.tsx:10`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/health/ProfileSummary.tsx#L10)、[`AiKeyScreen.tsx:25`](file:///Users/initial512/Desktop/AI%E5%81%A5%E5%BA%B7APP/health-ai-app/src/features/me/AiKeyScreen.tsx#L25) | 未使用 props：`ProfileSummary.now`、`AiKeyScreen.onStartQueue` | 组件体内完全未读取。 |
| 工作区杂项 | `health-ai-app/f2t7e7uk`、`siniz4__`、`v4kpr2km` | CPython `tempfile` 探测残留（4 字节 `blat`） | 未被 git/eas 忽略，删之安全无副作用。 |

---

## 六、仍需核实的疑似死代码清单

> 以下代码在当前主发布形态（托管账号模式 `hosted-internal`）中无直接运行期入口，但涉及**旧客户端兼容、独立 BYOK 构建（`preview`/`single-request`）、历史运维演练或规划预留功能**，须产品与发布负责人确认下线计划后再决定去留：

1. **旧 BYOK / API Key 模式整套代码**（`keySetup.ts`、`keySetupValidity.ts`、`keyGate.ts`、`deleteApiKey`/`scanForKeyLeak`、`AiKeyScreen.tsx`、`infrastructure/deepseek/{client,visionRequest,recipeRequest,portionExamples,keyTestImage,errors}.ts`、以及 `jobRunner.ts`/`recipeAssistant.ts` 中的直连分支）：在 `hosted-internal` 中均不可达，但 `eas.json` 仍保留 `preview`/`development`/`single-request`/`native-test` 四个独立 BYOK profile。若 0.4.2 后不再发布独立 BYOK 包，可整体规划退役（目前须保留，但 `nativeRuntime.ts:74-78, 97` 在托管包内为每账号创建 `ApiKeyStore` 属冗余）。
2. **`backend/prompts/bundle.json` 中 `"catalog"` 键（583 KB，占文件 87.5%）**：导入 `app/provider.py` 时在每个进程常驻内存解析，但全代码库 0 处读取（`recipes.py` 另读 `/run/recipes/catalog.json`）。因 `ops/m3b1/manifest.json` 固定了 `prompt_bundle_sha256`，精简前需确认 M3-B1 证据基线是否已归档冻结。
3. **健康同步预留与写入-only 表/函数**：
   - 客户端：`cloudSync.ts:156` `deleteAllCloudAndDeviceData()`（无 UI 入口）、`clearAllData` 的 `'local'` 模式（`SCAN_PENDING`）、`cloudSyncRepository.ts:88, 268, 499-511`（`serializeEntity`、`verifyInitialManifest`、`saveWeightEntry`/`listWeightHistory`）、`mealRepository.ts:981` `setPhotoTaskDescription()`；另当前工作区未提交重构后 `mealEditing.ts:29` `updateIntake` 与 `mealRepository.ts:992` `setFoodIntake` 亦无生产调用方。
   - 后端：`HealthRecord.confirmed_order`、`HealthSyncConflict`（仅写不读的冲突归档表）、`LEGACY_AGREEMENTS`（兼容 0.4.2 之前旧客户端，待强制升级后可退役）、`pending_verification` 用户状态。
4. **后端休眠认证与历史探针/契约代码**：
   - `/v1/auth/password/{forgot,reset}` 与 `MockMailer`/`FileTestMailbox`（等接入真实发信服务前处于休眠）。
   - `legacy_mock` 认证路径（`main.py:217-221, 277-334, 371-386`、`MockProvider`）仅服务于 M1 契约单测。
   - `deepseek_transport.py` 的 `BALANCE_PATH`/`get_balance()`、`deepseek_provider.py` 的 `DeepSeekProvider`/`FakeHTTPTransport`、`price_policy.py` 的 USD `POLICY`/`cny_usage_amount`：仅由 `ops/m3b1/*` 与旧测试使用。
   - `backend/contracts/client-reference/*`（3/5 已漂移，且 `compatibility.mjs` 已直连 `health-ai-app/src/`）：建议确认后整体移除或改为 CI 自动镜像校验。
5. **非死代码复核确认（不可误删）**：`internalDisabled.tsx`、`nativeTestDisabled.tsx`、`photoTempDisabled.tsx`、`productionTransportGate.ts`、`remoteRecipeAssets.ts` 均由 `metro.config.js` 在编译期替换注入，属于有效安全隔离桩。

---

## 七、可合并的冗余实现

1. **后端私有密钥/策略文件安全读取（5 处重复）**：`dispatch_gate.py`、`deepseek_transport.py`、`reconciliation.py`、`ops/reconcile_ai.py`、`content_vault.py` 各自实现文件权限检查且安全级别不齐（`LOW-05`）→ 合并为统一 `open_private_regular_file(path, max_bytes)` 工具。
2. **后端 Token 用量校验与费用计算（3 处重复）**：`queue.py:445-469`（`Queue.cost`）、`deepseek_provider.py:22-46`（`verified_usage`）、`price_policy.py:58-67`（`cny_usage_amount`）重复校验用量字段；`queue.py:365-381` 与 `gateway_provider.py:131-146` 重复过滤 `usage` 白名单；`RESERVE_NANOYUAN` 在 `real_vision_gate.py:18` 与 `ops/m3b1/cny_vision.py:27` 重复定义 → 统一收敛到 `price_policy.py`。
3. **后端 `decode_jpeg()` 重复执行**：API 入队（`schemas.py:44`）与 Worker 发送前（`deepseek_provider.py:142`）在 AES-GCM 认证载荷上重复解码同一图片 → 强化入口 `image.load()` 校验后可精简 Worker 侧冗余解码或明确为显式纵深防御。
4. **客户端本地数据清理双实现**：`clearData.ts:70-81`（`scanAndClear`）与 `cloudSync.ts:526-538`（`clearSyncBusinessData`）表清单与 `applying_remote` 处理已开始漂移 → 统一共用同一张清理表清单与辅助函数。
5. **客户端预处理图片缓存失活双实现**：`preparedImageCache.ts:18-29` 与 `imagePrep.ts:72-81` 存在两套导出导致 `photoStore.ts` 调错版本漏掉 `inflight` 围栏 → 合并至 `preparedImageCache.ts` 单一出口。
6. **客户端其他局部冗余**：`cloudSyncRepository.ts` 的单条 `serializeEntity` 与批量 `serializeDirtyRows`；`appendPhotoRepository.ts:106-111` 逐行插入 `food_items` 未复用 `insertActiveFoodRows`；托管模式判断在 `App.tsx`/`composition.ts`/`AppRouter.tsx`/`MealRoute.tsx`/`usePhotoCapture.ts` 存在 3 种不同判法（`isManagedGatewayBuild`、`!!deps.recipeCatalog`、`!!deps.visionGateway`），建议统一为单一标志。

---

## 八、安全漏洞及数据一致性问题总览

| 编号 | 级别 | 类别 | 简要说明 | 状态 |
| --- | --- | --- | --- | --- |
| `CRIT-01` | Critical | 安全 / 可用性 | Caddy→Docker Bridge 与 `--forwarded-allow-ips=127.0.0.1` 失配致全站共享 40次/15分限流桶 | 已复现 |
| `CRIT-02` | Critical | 安全 / DoS / 0.4.2 | 照片存储无配额无格式校验、`/photos/verify` 200 MiB 放大致 512m OOM、快照表无限膨胀 | 已复现 |
| `HIGH-01` | High | 数据一致性 / 隐私 / 0.4.2 | 单张照片删除遇同步冲突导致本机已删而云端及他端永久保留 | 已复现 |
| `HIGH-02` | High | 数据一致性 | `handleFailure` 吞掉 `clearLocal` 错并重置 `sync_state`，旧代次已删数据复活入云 | 已复现 |
| `HIGH-03` | High | 数据一致性 / 隐私 | `clearAllData` 跨 `syncMode` 误判扫描标记，静默跳过删库与删照片 | 已复现 |
| `HIGH-04` | High | 数据一致性 | `linearSuperseded` 原始 `JSON.stringify` 比对导致在途编辑自冲突被旧版覆盖 | 已复现 |
| `HIGH-05` | High | 安全 / 并发 | `AccountSession.persist()` TOCTOU 销毁新 `refresh_token` 或写回已消费旧令牌 | 已复现 |
| `HIGH-06` | High | 安全 / DoS | `RequestLimits` 鉴权前抢占 4 个全局槽位，未认证慢速 POST 阻断全站 AI 与照片接口 | 代码验证 |
| `HIGH-07` | High | 安全 / 账务 DoS | 3 次用户取消 `dispatching` AI 请求即触发全站熔断、占满并发 180s 并冻结 200x 预算 | 已复现 |
| `HIGH-08` | High | 安全门禁 | `RealVisionProvider` 默认 `HTTPSConnection` 绕过 `LIVE_NETWORK_APPROVED = False` | 已复现 |
| `HIGH-09` | High | 并发 / 账务一致 | `grant_budget`/`grant_sends` 持 `User FOR UPDATE` 与 Worker `finish()` 在 PG 死锁丢付费结果 | 代码验证 |
| `HIGH-10` | High | 并发 / 一致性 | 托管 `runGateway` 未入 `jobControllers`，阻塞 `withMaintenance` 达 60 秒 | 代码验证 |
| `HIGH-11` | High | 并发 / 一致性 | 云同步、`withPhotoScan`、`removeMealPhoto`、`deferredStartupMaintenance` 绕过 `withLocalActivity` | 代码验证 |
| `HIGH-14` | High | 安全 / 0.4.2 | 生产包打入 `mock.ts` 模拟认证后端；`expoFileOps.writeVerified` 覆盖/校验缺口且零单测 | 代码验证 |
| `HIGH-15` | High | 隐私 / 原生资源 | `PhotoTempModule` 漏 `OnDestroy` 泄漏文件锁，滞留含 EXIF/GPS 原始临时图 | 代码验证 |
| `MED-04` | Medium | 数据一致性 | 跨代次 `operation_id` 重放返回新代次错误记录 | 已复现 |
| `MED-05` | Medium | 安全（授权） | 核心 `/v1/sync/*` 端点缺锁内会话撤销二次校验（TOCTOU） | 代码验证 |
| `MED-07` | Medium | 安全 / 健壮性 | `validate_payload` 递归深度无限制致 2 KB JSON 触发 500 `RecursionError` | 已复现 |
| `MED-11` | Medium | 安全 / 输入校验 | `decode_jpeg` 依赖无操作 `verify()` 放行截断损坏 JPEG | 已复现 |
| `MED-19` | Medium | 平台安全 | Android API 24–27 缺禁明文配置、生产包留 `expo-dev-client` 深链、预览代理盲改 `Origin` | 实测 APK |

---

## 九、必须在 0.4.2 发布前解决的问题（Release Blockers）

按修复依赖与风险顺序排列（14 组 0.4.2 阻断项 + 1 组真 AI 放行前置项，共覆盖 2 项 Critical、16 项 High 与 7 项核心 Medium 缺陷）：

1. **`CRIT-01`（P0）**：修正香港 Docker/Caddy 代理信任边界（`--forwarded-allow-ips` 与 Caddy 转发头覆写），并在真实代理拓扑下验证双源 IP 限流隔离。
2. **`CRIT-02`（P0）**：为 0.4.2 照片备份加上单用户/全局容量与张数配额及图像格式校验；`/v1/sync/photos/verify` 去重并消除 200 MiB/请求的全量解密与长事务 `User FOR UPDATE`；为 `HealthSyncSnapshot` 加单设备覆盖与定时清理。
3. **`HIGH-02` + `HIGH-03`（P0/P1）**：修复 `CloudSyncController.handleFailure()` 吞错导致旧代次数据复活，及 `clearAllData()` 跨 `syncMode` 跳过删库。
4. **`HIGH-01`（P1）**：修复 0.4.2 单张照片删除在同步冲突下的本机/云端永久脑裂。
5. **`HIGH-04`（P1）**：修复 `applyPushResults()` `linearSuperseded` 的 `JSON.stringify` 误判导致本机编辑被覆盖。
6. **`HIGH-05` + `MED-14`（P1）**：将 `AccountSession.persist()` 改为队列内 reducer 防令牌竞态销毁/重放，并新增订阅机制修复离线冷启后「云同步/照片备份」永久卡死「需重新登录」。
7. **`HIGH-06`（P1）**：加固 `RequestLimits` 并发槽位（鉴权前置、精确路径、Caddy 慢速与并发防护、补 `Retry-After`）。
8. **`HIGH-10` + `HIGH-11`（P1）**：将托管 `runGateway()` 接入 `jobControllers`，并将云同步/删照/扫描/启动维护纳入 `withLocalActivity` / `withMaintenance` 统一互斥边界。
9. **`HIGH-12` + `HIGH-13`（P1）**：修复 `useJobQueue` 非定向与定向重叠吞通知，及 `AccountBoundary` 注销后无锁清理数据集与重入误报成功。
10. **`HIGH-14`（P1）**：修复 `expoFileOps.writeVerified` 的覆盖、`ensureDir` 与摘要格式检查并补单测；在 `metro.config.js` 中对生产构建剥离 `accounts/mock.ts`。
11. **`HIGH-15`（P1）**：为 `PhotoTempModule` 补 `OnDestroy` 释放 `FileLock`（防止滞留含 GPS 临时图），修复 `promoteJpeg` 映射泄漏与异常脱敏。
12. **`MED-01` + `MED-02`（P1）**：修复照片云恢复不刷新列表快照、`MealThumbnail` 卡死占位图及缺 `.thumb.jpg` 回退问题；避免打开「通用设置」自动且 3 轮触发全量 `/photos/verify`，拆分 `processCache` 长事务。
13. **`MED-04` + `MED-09`（P1）**：修复跨代次 `operation_id` 重放校验；`/health/ready` 补探 `0011–0015` 关键表及 `HEALTH_CONTENT_KEY_FILE` fail-fast。
14. **`HIGH-16`（P1）**：加固 `check_release_config.py` 回环端口与卷前缀检验；在隔离 PG 17.4 上完整运行含全部 29 项 PG 并发测试及 0.4.2 新增负向/并发测试，确保 0 skipped。
15. **若 0.4.2 同步涉及真实 AI 放行，须额外前置解决**：`HIGH-07`（取消熔断 DoS）、`HIGH-08`（`LIVE_NETWORK_APPROVED` 门禁一致性）、`HIGH-09`（PG 死锁）、`MED-10`（Worker `stop_grace_period: 75s`）、`MED-11`（`decode_jpeg` 真正解码）。

---

## 十、可以后续处理的问题（0.4.2 后迭代项）

- **P2（近期安全与稳定性加固，建议 0.4.3）**：
  - `MED-03`：食谱缓存 LRU/体积上限、废弃封面自动清理、`clearAllData` 同步清 `recipe-covers/`、解除 `remoteCatalog` 与云同步的误绑定。
  - `MED-05` / `MED-06` / `MED-07` / `MED-08` / `MED-12` / `MED-13`：同步接口锁内会话复核、`Auth.purge` 判空、`validate_payload` 改迭代限深、Argon2id 移出 DB 事务、`/cancel` 预检、心跳容错重试、`budget_policy` 幻读与全历史锁优化。
  - `MED-10` / `MED-19`：Docker `internal` 网络与 `cap_drop`/`read_only`、Caddy 安全头、Android API 24–27 禁明文流量、移除非开发包 `expo-dev-client`、`artifacts/` 加入 `.easignore`、修复 `start-web-preview.cjs` CSWSH、清理漂移的 `client-reference/*` 并刷新 `openapi.json`、移除死原生依赖 `@react-native-community/datetimepicker`（`LOW-09`）。
  - `MED-15` / `MED-16` / `MED-17` / `MED-18` / `LOW-06`：托管队列恢复与轮询优化、同步复活与 `retention.ts` 守护、`RecordsDataController`/`MealRoute`/动画/双点/日志令牌滞留清理、消除 30s 双次 `/v1/sync/pull`。
- **P3（代码卫生与长期维护）**：
  - `LOW-01`–`LOW-05`、`LOW-07`、`LOW-08`、`LOW-10`，第五节确认死代码清理，第七节冗余实现合并，以及将 26 个脆弱源码正则测试逐步迁移为行为测试或 ESLint/AST 规则。

---

## 十一、实际审查覆盖范围、测试结果及未覆盖范围

### 1. 实际审查覆盖范围（100% 第一方业务源码）
- **FastAPI 后端（`backend/`）**：全部 28 个 `app/*.py` 模块、15 个 Alembic 迁移（`0001`–`0015`）及 `env.py`、`Dockerfile`、`compose.yaml`、`.env.example`、`ops/hk/*`、`ops/{ai,auth}_maintenance.py`、`ops/reconcile_ai.py`、`ops/dispatch_epoch.py`、`ops/server-checks.sh`、`contracts/*`、`prompts/bundle.json`、全部 24 个后端测试文件。
- **React Native / Expo 客户端（`health-ai-app/`）**：全部 219 个 `src/**/*.ts(x)` 文件（应用层、账号/会话、云同步、照片云存储与缓存、AI 队列、19 个 SQLite 持久化仓与 v1–v16 迁移、30 个领域模型、全部页面/Hook/UI 组件，跳过生成体纯静态数据数组正文）、入口与配置（`App.tsx`、`app.json`、`app.config.cjs`、`eas.json`、`metro.config.js`、`package.json`、`vendor/deepmerge`）、5 个 Expo 配置插件、全部构建/审计/性能脚本及 148 个测试文件。
- **Android 原生与实包核验**：`modules/photo-temp/android/**` 与 `modules/native-config/android/**` 全部 Kotlin 源码与 Gradle/ProGuard 配置，并对现存冻结归档 `artifacts/qingshiji-0.4.1-vc55-hosted-internal.apk` 执行了 `apkanalyzer` Manifest 与 DEX 只读核验。

### 2. 自动化工具与隔离验证结果
| 检查项 | 命令 / 环境 | 结果 | 说明 |
| --- | --- | --- | --- |
| 后端静态检查 | `backend/.venv/bin/ruff check .` | **通过（0 错误）** | 无告警 |
| 后端单元测试 | `backend/.venv/bin/pytest -q`（默认 SQLite） | **409 passed, 29 skipped, 7 warnings** | 29 项全部为 PG 并发/行锁测试（见 `HIGH-16`）；6 条 Pydantic `repr=False` 告警 |
| 前端类型检查 | `npm run typecheck`（`tsc --noEmit`） | **当前工作区通过（0 错误）** | 审查初段因工作区实时编辑 `AccountScreen.tsx` 曾短暂报错，随后恢复通过 |
| 前端 Lint | `npm run lint` | **当前工作区通过** | 同上，初段曾出现未提交 `AccountScreen.tsx` 的 3 项 `react-hooks/immutability` 错误，后已由工作区自身修复 |
| 前端架构 / 密钥 / 产物审计 | `npm run audit` / `scan:secrets` / `audit:bundle` | **全部通过** | `audit:bundle` 仅覆盖 `preview`（3.14 MB），未覆盖 `hosted-internal` |
| 前端 Node 逻辑测试 | `npm test` | **952 passed, 2 skipped（工作区最终态）** | 2 项 skipped 为子进程夹具自身（实际由父用例双次执行通过）；初段因工作区 `authValidation.ts` 与测试短暂不同步曾 1 项失败 |
| 前端 Jest UI 测试 | `npm run test:ui` | **43 suites / 426 tests passed（工作区最终态）** | 初段因工作区 `AccountScreen.tsx` 标签变更曾 1 项失败，随后同步通过 |
| 隔离复现脚本 | Python（`backend/.venv`）+ Node 24（独立内存/临时目录） | **13 项高风险场景全部实测复现** | 零修改业务代码、零访问外网/生产、零触碰机主数据 |

### 3. 未覆盖范围（受执行边界约束）
- **真实 PostgreSQL 17.4 并发与 TOAST/VACUUM 实测**：本轮未启动生产/远端 PostgreSQL 实例，29 项 `pg_only` 并发用例及 `HIGH-09` 死锁/PG TOAST 空间膨胀基于源码、SQLAlchemy 生成 SQL 与迁移 DDL 静态/逻辑验证，尚未在 PG 17.4 实例上执行实盘压测。
- **Android 真机动态测试与 0.4.2 新 APK 构建**：严格遵循不构建 APK、不部署香港、不调用真实 AI、不触碰机主数据的边界；`expoFileOps.writeVerified` 与 `PhotoTempModule` 生命周期回收未在 Android 真机动态执行。
- **iOS 运行时验证**：项目主要面向 Android，本次未在 iOS 模拟器/真机执行动态运行。
- **第三方依赖上游 CVE 联网数据库比对**：受离线沙箱边界约束未在线调用 `npm audit` / `pip-audit` 远端接口，仅基于锁文件版本、本地补丁（`vendor/deepmerge`）与离线规则进行核查。

---

## 十二、0.4.2 整改结果（2026-11-26）

原审查基线为 `fd0fe3c`，整改从当时 `master` 的 `1549dba` 开始，保留该提交的 UI 重构和工作区的其他修改。客户端行为变更限于本轮要求的数据恢复、会话和任务生命周期。0.4.1 / vc55 候选仍为 `47b9f5a54e3d23b84b0bec332e55e905c4a746d6`。

### 原始 52 项处置记录

| 编号 | 状态 | 对应提交与验证范围 |
| --- | --- | --- |
| CRIT-01 | 修复、待环境验证 | `8b7456a` 限定 Caddy 的入站头和 Uvicorn 的网桥对端。香港只读核实显示现网只信任 `127.0.0.1`，实际来源是 `172.18.0.1`，确认受影响。[最小热修复](../../backend/ops/hk/PROXY_TRUST_HOTFIX.md) 已准备，待单独授权与现场验证。 |
| CRIT-02 | 修复 | `8b7456a`、`fa96fae` 按用户和全站限制字节与对象数，覆盖并发预留、未完成上传及磁盘水位。完整 JPEG 解码及 SHA-256 校验后确认持久化。verify 检查对象分块结构和可下载资格，完整 AEAD 及摘要在下载路径复验。保留最多 4 份快照，24 小时过期，同代次过期可重新取快照。隔离 PG 覆盖竞争和过期恢复。 |
| HIGH-01 | 修复 | `d36426c` 保留明确的照片删除意图，餐食冲突仍按原合并规则处理。PG 覆盖照片删除与并发写入。 |
| HIGH-02 | 修复 | `d36426c` 清理失败时保留代次围栏，完成数据库和文件恢复后才允许新代次上传。 |
| HIGH-03 | 修复 | `d36426c`、`76c8164` 按持久化阶段恢复跨模式清理，文件恢复失败可重试。 |
| HIGH-04 | 修复 | `d36426c` 用键顺序无关的快照比较处理推送确认，保留请求在途期间的修改。 |
| HIGH-05 | 修复 | `36d8710` 串行合并会话持久化更新，轮换和资料写入均基于最新会话。 |
| HIGH-06 | 修复 | `8b7456a` 认证前设置按来源与慢请求保护，实际鉴权后启用按账号公平分配及全局资源准入。 |
| HIGH-07 | 修复 | `fa96fae` 已派发任务进入待结算取消状态，保留发送围栏和真实费用记录。供应商异常和真正不确定的发送仍适用原熔断策略。 |
| HIGH-08 | 修复 | `fa96fae` 默认和显式真实 HTTPS 传输都经过硬门禁。测试使用 Mock 和禁止外联的替身。 |
| HIGH-09 | 修复 | `fa96fae` 统一授权与结算访问相关锁的顺序。PG 使用并发事务验证。 |
| HIGH-10 | 修复 | `36d8710` 托管任务注册取消控制器并受账号生命周期约束。 |
| HIGH-11 | 修复 | `36d8710` 统一后台同步、扫描、照片删除及维护锁的活动登记，避免重复加锁。 |
| HIGH-12 | 修复 | `36d8710`、`07db895` 重叠触发依次执行，保留最新后台触发，取消和通知归属各自运行。Jest 使用阻塞任务验证顺序及迟到响应。 |
| HIGH-13 | 修复 | `36d8710` 数据集物理删除纳入账号维护边界，重入返回明确错误。 |
| HIGH-14 | 修复、待环境验证 | `ab402f5`、`859a6d0` 测试直接走 Expo 文件适配器，生产 Metro 隔离模拟账号实现。真实 Metro 导出与设备文件写入分别纳入验收。 |
| HIGH-15 | 修复、待环境验证 | `ab402f5` Android 文件锁和 FD 统一释放，临时文件销毁和在途操作受同一边界约束。原生 JVM 测试覆盖，设备进程强杀和摄像头生命周期待验证。 |
| HIGH-16 | 修复 | `859a6d0`、`76c8164` 发布检查读取 Compose 和 Caddy 结构化输出以及 PG JUnit，有并发场景、失败和跳过检查。 |
| MED-01 | 修复、待环境验证 | `ab402f5` 恢复照片后重建缩略图并通知首页、饮食页和详情页，URI 变更重新尝试显示。设备上的恢复流程待验证。 |
| MED-02 | 修复 | `ab402f5` 体积统计根据本地持久化凭据筛选。执行清理时向云端重新确认，提交缺失状态后删除可恢复副本，重启可恢复清理进度。 |
| MED-03 | 修复 | `ab402f5` 食谱缓存 64 MiB、最多 128 份详情，限制下载体积，按最近使用淘汰，清理下架资源，刷新失败可使用有效的离线副本。 |
| MED-04 | 修复 | `d36426c` 操作回执绑定代次，旧代次重放无法读取新代次记录和版本。 |
| MED-05 | 修复 | `d36426c` 同步事务在锁内复查会话撤销和账号状态。 |
| MED-06 | 修复 | `f872fcd` 账号清理并发导致锁内记录消失时，刷新和密码重置返回认证错误。 |
| MED-07 | 修复 | `d36426c`、`f872fcd` 对输入施加深度及字符校验，保留体积上限。 |
| MED-08 | 修复 | `f872fcd` Argon2 并发上限为 4，计算移到数据库事务外，在事务内复查凭据。 |
| MED-09 | 修复、待环境验证 | `859a6d0` 生产账号与 Mock 配置独立于 test，readiness 校验 `0016`、关键表和健康密钥，待隔离容器验证实际挂载权限。 |
| MED-10 | 修复、待环境验证 | `fa96fae`、`859a6d0`、`f872fcd` 增加容器权限和 Caddy 体积限制，Worker 终止宽限期 75 秒，维护进程响应停止信号。容器内启动和停机编排待验证。 |
| MED-11 | 修复 | `fa96fae` 入队和发送前完整解码 JPEG，拦截截断、损坏和超大像素图片。 |
| MED-12 | 修复 | `fa96fae` 对取消请求限流，租约心跳在临时数据库失败后重试，Worker 结算失败可恢复。 |
| MED-13 | 修复 | `fa96fae` 预算写入串行化，按相关日期查询并稳定同秒排序。活跃日期内按账号聚合的进一步优化暂缓。 |
| MED-14 | 修复 | `36d8710` 订阅会话变化，恢复联网时传播状态，撤销在途刷新产生的会话。 |
| MED-15 | 修复 | `36d8710` 托管恢复读回原纠正描述、逐任务有界轮询，按发送状态处理取消和操作标记。 |
| MED-16 | 修复 | `d36426c` 恢复餐食时重关联仍有效的照片，依据记录中的识别结果恢复任务状态，保留任务确认后再本地清理。 |
| MED-17 | 修复 | `36d8710`、`76c8164` 修复 StrictMode 重放、及时释放读取状态和跨餐异步响应；沿用 `1549dba` 的首页结构验证。 |
| MED-18 | 修复、暂缓 | `36d8710` 修复本轮会话、启动、读取竞态和令牌脱敏容器增长。无关界面的动画、重复点击与编辑交互改动暂缓。 |
| MED-19 | 修复、待环境验证 | `859a6d0`、`f872fcd`、`76c8164` 检查生产 Manifest、明文流量、开发入口、签名和预览来源，更新当前 OpenAPI。历史客户端契约镜像在兼容回放归档前保留。实际 APK 签名验证待构建。 |
| LOW-01 | 修复 | `f872fcd` 维护 CLI 排空全部批次，后台循环可停止并记录故障。 |
| LOW-02 | 修复 | `f872fcd` 签发基于单一时间点，拒绝非正有效期。 |
| LOW-03 | 修复 | `d36426c`、`f872fcd` 复验合并后体积，重量冲突前减少解密；食谱接口补齐条件响应及缓存头。 |
| LOW-04 | 修复、暂缓 | `f872fcd` 拒绝 NUL，测试邮箱检查所有权并禁止跟随符号链接。仍可见依赖弃用及部分 Pydantic 字段声明告警，后续处理。 |
| LOW-05 | 修复、暂缓 | `fa96fae`、`f872fcd` 拒绝非有限数，坏任务可终止，共享额度计入所有账号的待派发，模拟播种限定 Mock，共用安全文件读取。需保留历史账务语义的实现暂缓合并。 |
| LOW-06 | 修复 | `ab402f5` 食谱与恢复协调器写入不再唤醒健康同步。 |
| LOW-07 | 修复、暂缓 | `d36426c`、`36d8710`、`f872fcd` 共用本地清理表清单与图片缓存围栏，保护已退役替换照片，任务发现照片缺失会更新状态。重拍、食谱助手恢复和档案时钟容错的产品交互暂缓。 |
| LOW-08 | 修复、暂缓 | `f872fcd` 识别 iOS 经 inactive 回前台的通知。同步设置后台轮询及界面错误反馈暂缓。 |
| LOW-09 | 修复 | `f872fcd` 移除未引用的 datetimepicker 生产依赖、Expo 插件和锁文件条目。 |
| LOW-10 | 修复、暂缓 | `859a6d0` APK 检查调用 `apksigner verify`。生产 sudo 探针和无关界面异常处理暂缓。 |
| INFO-01 | 不适用 | 保留历史密码恢复契约。当前仍未接入真实发信，启用发信时另测。 |
| INFO-02 | 已解决、暂缓 | `859a6d0` 账号模式去掉无用 Mock Token 前置要求。时间戳迁移、索引整理、TRUNCATE 和基础镜像版本策略按原观察项保留。 |
| INFO-03 | 待环境验证 | vc55 已冻结。新版体积和设备渲染观察留待 0.4.2 真机验收。 |
| INFO-04 | 暂缓 | 保留带补丁的 `vendor/deepmerge`，上游版本及补丁回归验证后可退役。 |
| INFO-05 | 已解决、暂缓 | `1549dba` UI 已保留，`76c8164` 更新已改名视图的回归断言。工作区其他未提交修改及临时文件保留。 |

### 删除、合并及兼容性保留

- `f872fcd` 删除无调用的 `SYNC_ENTITY_TYPES`、`deleteWeightEntry`、未使用的后端协议声明、旧 Mock 不可达账号判断、未调用的认证过期分支、图片预处理重复包装和 datetimepicker 依赖。`859a6d0` 用结构化检查替代重复的发布脚本判断。
- `f872fcd` 统一私钥、派发标记和对账文件的安全读取，以及预处理图片缓存失活与在途任务围栏。`d36426c` 统一账号注销与代次清理的业务表清单。
- 保留账务算法与发送前复检各自的语义。旧 USD 预留计算、`seed-cny-vision` 和固定摘要的提示词包仍作为历史账务与演练证据，待证据归档并替换演练入口后退役。已确认 `DisabledHTTPTransport` 有实际调用。
- BYOK、旧协议和 Metro 编译期安全隔离桩仍用于历史兼容及不同构建。旧协议在支持期结束后退役，编译期隔离桩在对应构建模式退役前保留。相机状态和仍被既有界面测试引用的接口留给相关 UI 清理。

### 全量门禁与验收范围

以下结果以 `07db895` 的干净隔离副本为准。服务端只使用合成账号、照片和 Mock。

| 门禁 | 实际结果 |
| --- | --- |
| 客户端 `npm run verify` | 类型、Lint、架构检查和密钥扫描通过。Node 954 通过，2 个子进程 fixture 在顶层跳过，两种构建模式的父测试均在子进程执行并断言通过。Jest UI 42 套件、426 项通过。 |
| 生产 Metro 产物 | `preview` 与 `hosted-internal` 的真实 Metro JS 导出和源映射审计均通过。 |
| 服务端默认环境 | 422 通过，33 个 PG 专用场景按默认环境声明跳过。 |
| 隔离 PostgreSQL 17.4 | 私有 Unix socket，合成数据库升级到 `0016`。455 通过、0 跳过，其中 30 个 `test_pg_` 用例。发布门禁读取真实 JUnit，覆盖锁竞争、授权与结算、并发照片配额与删除、过期快照重取。 |
| Android | Expo prebuild 后，照片模块两套 JVM 测试共 22 项通过。合并后的发布 Manifest 已确认关闭明文、禁用备份及外部可浏览深链，且没有开发启动器。未执行打包或签名。 |
| 反代与部署配置 | Caddy 实际适配并校验成功。Docker Compose v5.8.0 使用合成镜像引用渲染发布和历史回滚配置，两者通过结构化门禁。仍需在隔离容器核实网桥路由、密钥挂载权限、readiness 和 Worker 停机。 |

主要回归覆盖缓存清除保护唯一副本、照片备份后恢复、离线保存和重试、账号隔离、跨设备删除、账号注销、传输完整性与代次切换。可进入使用 Mock 和合成账号的 0.4.2 真机验收。设备端 Expo 写入、断网恢复、进程终止、设备间同步和实际签名仍待验收。香港现网仍受 CRIT-01 影响，最小热修复及生产变更须单独授权。没有构建 APK、部署香港、迁移生产数据库、调用真实 AI、处理机主历史照片或推送提交。历史 ¥2.20 unknown 账目保持原值。

### 2026-11-26 隔离集成与 K60 实测补记

沿用上表的 52 个编号。下表补记其中 7 项待环境验证的实际结果。源码冻结 `1ada118`，vc57 构建提交 `b3477b3` 仅调整版号。完整证据和边界见 [发布集成](QINGSHI_0.4.2_RELEASE_INTEGRATION.md) 与 [真机验收](QINGSHI_0.4.2_DEVICE_ACCEPTANCE.md)。

| 原编号 | 状态 | 本轮证据与原修复提交 |
| --- | --- | --- |
| CRIT-01 | 隔离通过，香港待现场验证 | `8b7456a`。隔离 Linux 实际 Caddy 与 Docker 网桥将两种来源写入不同限流桶，伪造头未进入限流键，非可信容器仍按其 IP 限流。香港只读核查仍确认同一缺陷，独立热修复待授权。 |
| HIGH-14 | 主要路径真机通过 | `ab402f5`、`859a6d0`。真实 Expo 文件写入、上传续传、清缓存后下载重建和再次离线读图通过。已有目标文件的异常替换由自动化覆盖，待真机复测。 |
| HIGH-15 | 部分通过 | `ab402f5`。相机连接与释放、照片上传期间强制停止重开、原生 JVM 22 项通过。快门拍摄与含 EXIF/GPS 临时文件现场回收待验。 |
| MED-01 | 真机通过 | `ab402f5`。清除 1.5 MB 缓存后重新打开餐食，8 段云端下载成功，首页、饮食页和详情显示图片，无新增识别调用。 |
| MED-09 | 隔离通过 | `859a6d0`。运行用户 10001，密钥权限 `0600`、属主 10001。0013 或缺健康密钥时 readiness 返回 503，正常 0016 返回 200。 |
| MED-10 | 隔离通过 | `fa96fae`、`859a6d0`、`f872fcd`。容器根文件系统只读、无额外 capabilities、禁止提权。空闲和有在途 Mock 的 Worker SIGTERM 均以 0 退出，在途任务 8 秒内完成并结算。 |
| MED-19 | 验收产物通过 | `859a6d0`、`f872fcd`、`76c8164`。实际 vc57 签名与 vc55 相同。Manifest 明文、备份、外部深链和开发组件检查通过，Hermes 产物仅包含隔离验收后端配置及安全生产桩。正式包需重新核对。 |

`MED-14` 本轮两类观察。K60 一次断网冷启后自动轮换并续传成功，另一次回到网络后设置仍显示「需重新登录」，入口日志未见当时的刷新请求，手动重登后恢复。25 项会话定向回归通过。原临时域名失效，异常原因及现场复测仍待闭合，保留 `36d8710` 的会话订阅和防令牌重放行为。`INFO-03` 已记录 vc57 为 34,542,382 字节，真机见证范围以设备记录为准。

#### 固定入口补验

`HIGH-14` 在 AOSP 实测已有目标文件的替代路径及强制停止后的恢复。已存在文件摘要保持，新副本校验通过且无分片残留。`HIGH-15` 在 K60 通过物理快门与相机释放，在 AOSP 通过合成 EXIF/GPS 文件处理和暂存回收。`MED-14` 六种客户端与服务端审计对照通过，vc58 在 K60 和 AOSP 均实测自动轮换及零重放，固定入口下未再出现原症状。未确认新的业务源码缺陷。`MED-19` 正式 vc59 实际 APK 复核原签名、生产地址、清单及备份规则通过。香港 `CRIT-01` 已于 2026-11-26 随香港 0.4.2 正式升级同窗切换 `172.30.47.0/24` 网桥与 Caddy 转发头覆写规则，双源及伪造头限流桶隔离现场验证通过。详见 [vc58 设备记录](QINGSHI_0.4.2_DEVICE_ACCEPTANCE.md)、[vc59 发布集成](QINGSHI_0.4.2_RELEASE_INTEGRATION.md) 与 [香港代理修复记录](../../backend/ops/hk/PROXY_TRUST_HOTFIX.md)。
