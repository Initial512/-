# D 组正式容器验收（服务器只读预检 + 步骤 1：`0018 → 0019 → 0020 → 0019 → 0018 → 0020`）

> **本轮正式容器验收结论：通过（PASSED）**
>
> - **本轮范围**：授权 Docker 服务器只读预检 + 正式容器验收步骤 1（`0018 → 0019 → 0020 → 0019 → 0018 → 0020` 停写升级、回退、再升级、多版本 readiness、配额与账务对账、旧版可用性及严格停库清理）。
> - **留待后续轮次**：`0021` 升级与降级栅栏、新旧 Worker 混跑/排空切换、实际 Caddy/TLS 路径验收（本轮明确标记为 `DEFERRED`，不计入通过）。
> - **与前次本机演练严格区分**：前次 `3219275297cece30cf127733ebda289e11524172` 归档（[`../README.md`](../README.md) 及 [`../SHA256SUMS`](../SHA256SUMS)）为本机 macOS 无容器环境下的阻断记录与非容器 PostgreSQL 17.12 源码补充演练，已原样保留未改动；本目录 `server-step1/` 为独立服务器真实 Docker Engine + Docker Compose 正式容器实跑证据。

---

## 1. 固定源码、镜像 Digest 与隔离 Compose 参数

### 1.1 固定源码与镜像 Digest

验收基线：`36d01024557434654e94f769a81913b6a5a5429c`；工作分支：`codex/acceptance-container-migration`（基于归档提交 `3219275297cece30cf127733ebda289e11524172`）。

| 角色 / 支持 Schema | 固定源码完整 SHA | 源码包 SHA-256（`git archive backend`） | 固定镜像引用（`RepoDigest`） | 说明 |
| --- | --- | --- | --- | --- |
| `0018` 旧镜像 | `615d153a0cd79ffb1180dafdc0c6eae870738a93` | `fab81e4577ac9c028beabb6d317ecb56c4b66dddc65d3adb528e97f4a94cf63f` | `qingshi-accept-d1@sha256:1967a45adb2b289c5df10c587d4ee78499b9d8ad1ae044d133de77d4d2c7c216` | 标签 `qingshi-accept-d1:0018-615d153`，含 `0018`，无 `0019`/`0020` |
| `0019` 中间态 | *无独立发布源码* | — | *无独立镜像* | 与 `0020` 同链引入，仅作迁移/回退中间状态，全程保持停写 |
| `0020` 候选镜像 | `4b21e3caf708f63df215959c71e33b6b805f9d20` | `cec28bc034077eee4006b80c31269b4fd1f4e0c60a3c666f84db5cacf9b03465` | `qingshi-accept-d1@sha256:50fa5abb4fffd1075ea23b1828581032301ec1aa8a2caa4ee5ee03f570b24105` | 标签 `qingshi-accept-d1:0020-4b21e3c`，含 `0019`/`0020` 与 `ops/photo_quota_check.py` |
| PostgreSQL 17.4 | — | — | `postgres@sha256:304ab813518754228f9f792f79d6da36359b82d8ecf418096c636725f8c930ad` | 服务器已缓存官方镜像，`pull_policy: never` |
| Python 基础镜像 | — | — | `python:3.12.10-slim` (`sha256:fd95fa221297a88e1cf49c55ec1828edd7c5a428187e67b5d1805692d11588db`) | 服务器已缓存官方基础镜像 |

### 1.2 服务器只读预检摘要与隔离边界

完整只读预检输出见 [`logs/preflight-server.txt`](logs/preflight-server.txt)。

| 预检项 | 实测结果 |
| --- | --- |
| 宿主机 OS / 资源 | Ubuntu 24.04.5 LTS (`Linux 7.0.0-1020-azure x86_64`)，2 vCPU，3.8 GiB 内存（2.7 GiB 可用），`/` 可用 24 GiB |
| Docker Engine / Compose | Docker Engine `29.1.3`（containerd `2.2.1`，`runc 1.3.4`），Docker Compose `2.40.3`（支持 `!reset` / `!override`） |
| 既有运行服务（均未触碰） | `qingshi-stage`（`api` `127.0.0.1:18042`、`db`、`worker`、`account-maintenance`，网桥 `172.30.47.0/24`，卷 `qingshi-stage_pgdata`）；`qingshi-vc63-azure-f6fd32d2`（`api` `127.0.0.1:18463`、`db`，网桥 `172.18.0.0/16`，卷 `qingshi-vc63-azure-f6fd32d2-pgdata`）；宿主 `caddy` 监听 `*:443` |
| 防火墙与生产数据 | 未改防火墙、未停止既有服务、未读取或使用任何生产数据与凭据 |

### 1.3 本次隔离 Compose 参数

| 参数 | 值 |
| --- | --- |
| Compose 项目名 | `qingshi-accept-d1-1e8c89bb` |
| Compose 文件组合 | `compose.yaml` + `ops/hk/compose.yaml` + `ops/hk/compose.release.yaml` + 临时隔离覆盖 `compose.isolated.yaml`（仅覆写非冲突网段 `172.30.91.0/24`、`--forwarded-allow-ips=172.30.91.1` 与固定 `postgres@sha256:...` digest，其余全部沿用香港只读/降权/最小密钥挂载配置） |
| 隔离网段 / 网关 | `172.30.91.0/24` / `172.30.91.1`（避开既有 `172.30.47.0/24` 与 `172.18.0.0/16`） |
| 回环端口 | `127.0.0.1:36123 -> 8000/tcp`（仅 API 暴露回环端口） |
| 数据卷与凭据 | 独立卷 `qingshi-accept-d1-1e8c89bb_pgdata`，临时 `0600` 合成口令/胡椒粉/32 字节密钥（`10001:10001`）与临时 `dispatch/epoch` |
| 容器内实测有效配置 | `PHOTO_UPLOAD_CONCURRENCY=4`、同账号 `1`、`CHUNK_BYTES=196608`（192 KiB）、`MAX_PHOTO_BYTES=8388608`、`PHOTO_REQUEST_BYTES=270336`、`DB_POOL_SIZE=10`、`DB_MAX_OVERFLOW=10`、`PEER_BODY_CONCURRENCY=32`、`PREAUTH_CONCURRENCY=32` |

---

## 2. 各阶段 Schema、固定镜像 Digest 与 Readiness 对照

每个阶段均通过 `docker inspect` 核对运行中容器的实际 `Image` ID 与 `Config.Image` 引用与固定 digest 完全一致（原始记录见 [`server-step1-summary.json`](server-step1-summary.json)）。

| 阶段 | DB `alembic_version` | 运行容器 / 验证镜像 Digest | 停写状态 | `/health/ready` 结果 | `ops/photo_quota_check.py` |
| --- | --- | --- | --- | --- | --- |
| `1_0018_initial` | `0018` | `api`/`worker`/`account-maintenance` = `0018` (`sha256:1967a45adb2b...`) | 造数后全部停止 | `0018`: **200** `{"status":"ok"}` | *0018 无配额表* |
| `2_intermediate_0019` | `0019` | 探测 `0020` (`sha256:50fa5abb4fff...`) 与 `0018` (`sha256:1967a45adb2b...`) | `worker`/`account-maintenance` 保持停止；探测后立即停 `api` | `0020`: **503** `schema_not_ready`<br>`0018`: **503** `schema_not_ready` | 退出码 **0**（`2 scope rows`） |
| `3_upgraded_0020` | `0020` | `api`/`worker`/`account-maintenance` = `0020` (`sha256:50fa5abb4fff...`) | 升级时停写；核对通过后按序放行 | `0020`: **200** `{"status":"ok"}`<br>`0018`: **503** `schema_not_ready` | 升级后退出码 **0**；写入新照后退出码 **0** |
| `4_rollback_0019` | `0019` | 使用 `0020` (`sha256:50fa5abb4fff...`) 执行降级与探测 | `worker`/`account-maintenance` 保持停止；探测后立即停 `api` | `0020`: **503** `schema_not_ready` | 退出码 **0**（`2 scope rows`） |
| `5_rollback_0018` | `0018` | 使用 `0020` 降到 `0018` 后切回 `0018` (`sha256:1967a45adb2b...`) | 降级全程停写；核对 `0018` 后切旧镜像放行 | `0018`: **200** `{"status":"ok"}`<br>`0020`: **503** `schema_not_ready` | *0018 无配额表* |
| `6_reupgraded_0020` | `0020` | 停 `0018` 写方后用 `0020` (`sha256:50fa5abb4fff...`) 再升级并放行 | 升级时停写；核对通过后放行 | `0020`: **200** `{"status":"ok"}` | 退出码 **0**（`2 scope rows`） |

---

## 3. 迁移前后对账与旧版可用性核验

### 3.1 合成样本（固定确定性 JPEG，容器内锁定 Pillow 生成）

- `verified.jpg`：`618,883` B（4 块，SHA-256 `28b478ea...e312bd`）— 全量上传并校验通过。
- `deleted.jpg`：`380,264` B（SHA-256 `8135df26...7e3a7d`）— 上传后经 `/v1/sync/push` 置 `status="deleted"` 形成删除标记（清块、`byte_size=0`、`received=0`、`deleted=true`）。
- `pending.jpg`：`509,045` B（SHA-256 `a525c027...7e9c2`）— 仅上传第 1 块 `196,608` B，保留未传完待传字节 `312,437` B。
- `photo0020.jpg`：`253,345` B（2 块，SHA-256 `b7e70697...efdd80`）— 升至 `0020` 后新上传，写入非空 `content_kid`。
- `ai0018.jpg`：`665` B — 在 `0018` 经 `/v1/ai/recognitions` 提交并由运行中的 `0018` `worker` 容器结算（`succeeded`）。

### 3.2 各阶段数据库脱敏聚合对账（同 `backend/ops/README.md` 口径）

| 阶段 | DB 版本 | `meal_photo_backups`（行/字节/已收/删/验） | `meal_photo_chunks`（块/密文字节） | `photo_quotas`（表存在 / `site` 对象/字节/待传） | `content_kid`（列存在 / 非空行） | `ai_requests`（succeeded） | `ai_reservations`（settled / 预留 / 实扣） | `cost_ledger`（reserve / release / settle） | `budget_accounts`（预留和 / 实花和） |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1_pre_0020_at_0018` | `0018` | `3 / 1127928 / 815491 / 1 / 1` | `5 / 815631` | `0 / -` | `0 / -` | `1` | `1 / 8004096 / 140` | `2(16008192) / 2(16007912) / 2(280)` | `0 / 280` |
| `2_intermediate_0019` | `0019` | `3 / 1127928 / 815491 / 1 / 1` | `5 / 815631` | `1 / 2 / 1127928 / 312437` | `0 / -` | `1` | `1 / 8004096 / 140` | `2(16008192) / 2(16007912) / 2(280)` | `0 / 280` |
| `3a_after_upgrade_0020` | `0020` | `3 / 1127928 / 815491 / 1 / 1` | `5 / 815631` | `1 / 2 / 1127928 / 312437` | `1 / 0` | `1` | `1 / 8004096 / 140` | `2(16008192) / 2(16007912) / 2(280)` | `0 / 280` |
| `3b_after_0020_write` | `0020` | `4 / 1381273 / 1068836 / 1 / 2` | `7 / 1069032` | `1 / 3 / 1381273 / 312437` | `1 / 1` | `1` | `1 / 8004096 / 140` | `2(16008192) / 2(16007912) / 2(280)` | `0 / 280` |
| `4_rollback_0019` | `0019` | `4 / 1381273 / 1068836 / 1 / 2` | `7 / 1069032` | `1 / 3 / 1381273 / 312437` | `0 / -` | `1` | `1 / 8004096 / 140` | `2(16008192) / 2(16007912) / 2(280)` | `0 / 280` |
| `5_rollback_0018` | `0018` | `4 / 1381273 / 1068836 / 1 / 2` | `7 / 1069032` | `0 / -` | `0 / -` | `1` | `1 / 8004096 / 140` | `2(16008192) / 2(16007912) / 2(280)` | `0 / 280` |
| `6_reupgraded_0020` | `0020` | `4 / 1381273 / 1068836 / 1 / 2` | `7 / 1069032` | `1 / 3 / 1381273 / 312437` | `1 / 0` | `1` | `1 / 8004096 / 140` | `2(16008192) / 2(16007912) / 2(280)` | `0 / 280` |

注：`meal_photo_chunks` 密文字节严格满足 `received + chunk_rows × 28`（`815491 + 5×28 = 815631`；`1068836 + 7×28 = 1069032`）；`photo_quotas` 中 `user` 与 `site` 汇总逐项一致；`0020 → 0019` 按设计移除 `content_kid` 并保留配额表，`0019 → 0018` 移除 `photo_quotas` 表，再升 `0020` 重新回填配额并重建 `content_kid` 列。

### 3.3 业务数据可用性核验

- **升至 `0020` 后**：`/v1/sync/photos/verify` 确认 `0018` 遗留照片，`/v1/sync/photos/download` 分块取回并解密后 SHA-256 逐字节一致；新上传 `photo0020.jpg` 完成并写入 `content_kid`。
- **回退至 `0018`（切回 `0018` 旧镜像）后**：`/v1/sync/photos/verify` 确认 2 张已校验照片（含原有 `verified.jpg` 与 `0020` 写入的 `photo0020.jpg`），两张照片经 `/v1/sync/photos/download` 取回 SHA-256 均逐字节一致；历史 AI 请求 `GET /v1/ai/requests/<id>` 返回 `200` 且 `state="succeeded"`。
- **再升至 `0020` 后**：原有照片下载 SHA-256 逐字节一致，历史 AI 请求可读（`succeeded`）。

---

## 4. 脱敏实跑命令、退出码与严格清理验证

全部 183 条脱敏执行命令、输出与退出码完整记录于 [`server-step1-commands.json`](server-step1-commands.json)（非零退出命令数：`0`）。

### 清理流程与最终状态（落实复核要求）

1. **仅停止本项目容器**：`dc stop api worker account-maintenance db`（退出码 `0`）。
2. **先核验测试数据库已停止，再清理临时资源**：
   - `sudo -n docker inspect <isolated_db_cid> --format '{{.State.Running}}|{{.State.Status}}|{{.State.ExitCode}}'` → `false|exited|0`（退出码 `0`）。
   - `sudo -n docker ps -q --filter label=com.docker.compose.project=qingshi-accept-d1-1e8c89bb` → 空（退出码 `0`）。
   - 脚本逻辑强制要求上述停库核验全部通过才允许执行清理；任一步失败即保留现场、不删资源并以非零退出。
3. **清理本项目隔离资源并复核无残留**：
   - `dc down -v --remove-orphans` 退出码 `0`。
   - 按 `label=com.docker.compose.project=qingshi-accept-d1-1e8c89bb` 核查容器、卷、网络全部为空。
   - 临时目录 `/tmp/qingshi-accept-d1-1e8c89bb` 与 `/tmp/qingshi-accept-d1-1e8c89bb-out`（含合成口令/密钥/环境文件）已确认删除（`No such file or directory`）。
4. **既有服务未受影响**：清理后 `docker ps` 核对原 6 个容器（`qingshi-stage-*` 4 个、`qingshi-vc63-azure-f6fd32d2-*` 2 个）持续运行中，端口与卷均未变更。
5. **保留固定镜像供后续轮次复用**：服务器本地保留 `qingshi-accept-d1@sha256:1967a45adb2b289c5df10c587d4ee78499b9d8ad1ae044d133de77d4d2c7c216`（`0018`）与 `qingshi-accept-d1@sha256:50fa5abb4fffd1075ea23b1828581032301ec1aa8a2caa4ee5ee03f570b24105`（`0020`），供下一轮 `0020 → 0021` 验收复用同一固定 `0020` digest。

---

## 5. 本轮通过 / 失败 / 阻断 / 留待后续项汇总

| 类别 | 项目 | 状态 | 证据 |
| --- | --- | --- | --- |
| 本轮范围 | 服务器只读预检（Docker Engine/Compose、资源、端口、既有容器/网络/卷） | **PASS** | [`logs/preflight-server.txt`](logs/preflight-server.txt) |
| 本轮范围 | 固定 `0018` / `0020` / `postgres:17.4` 镜像 digest 与隔离 Compose 配置校验 | **PASS** | [`server-step1-summary.json`](server-step1-summary.json) |
| 本轮范围 | 步骤 1：`0018` 合成造数 → `0019` 中间态（`503` + 停写）→ `0020` 升级与 `content_kid` 写入 | **PASS** | [`server-step1-summary.json`](server-step1-summary.json) |
| 本轮范围 | 步骤 1：`0020 → 0019 → 0018` 回退、旧镜像 `200` readiness 与原有照片/AI 可用性核验 | **PASS** | [`server-step1-summary.json`](server-step1-summary.json) |
| 本轮范围 | 步骤 1：`0018 → 0020` 再升级、全阶段 `photo_quota_check.py` 与对账一致 | **PASS** | [`server-step1-summary.json`](server-step1-summary.json) |
| 本轮范围 | 严格先确认测试库已停再清理隔离项目，确认无残留且既有服务未受影响 | **PASS** | [`server-step1-commands.json`](server-step1-commands.json) |
| 留待后续 | 步骤 2：`0020 → 0021` 升级、JSON/`jpeg-v1` 双格式与新旧 Worker 切换 | **DEFERRED** | 本轮未执行，留待后续轮次 |
| 留待后续 | 步骤 3：`0021` 降级栅栏拒绝、排空后回退 `0020` 与再升 `0021` | **DEFERRED** | 本轮未执行，留待后续轮次 |
| 留待后续 | 步骤 4：实际 Caddy/TLS 路径下的可信代理、入口限流、连接池与耗时日志 | **DEFERRED** | 本轮未执行，留待后续轮次 |

---

## 6. 本目录文件清单

- [`README.md`](README.md)：本轮服务器正式容器验收报告
- [`logs/preflight-server.txt`](logs/preflight-server.txt)：服务器只读预检脱敏输出与退出码
- [`run_server_step1.py`](run_server_step1.py)：服务器隔离 Compose 步骤 1 执行与严格停库清理脚本
- [`server-step1-summary.json`](server-step1-summary.json)：固定镜像 digest、各阶段 schema/readiness、对账、可用性与清理状态原始 JSON
- [`server-step1-commands.json`](server-step1-commands.json)：全部 183 条脱敏执行命令、输出与退出码
- [`SHA256SUMS`](SHA256SUMS)：本目录全部文件 SHA-256 校验清单
