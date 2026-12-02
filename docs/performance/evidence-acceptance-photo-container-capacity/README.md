# 照片上传容器容量验收（Linux 512 MiB cgroup v2）

## 结论

**通过。** 在隔离 Linux 容器环境中按香港生产配置限制 API 容器为 `512 MiB`（`memory.max = 536870912`、主机零 swap）、保持照片全局并发 `4`、同账号并发 `1`、分块 `192 KiB` 不变，使用历史归档的合成 JPEG 与独立 `postgres:17.4` 实测：

- **真实四并发末块校验重叠（8/8 轮有效）**：4 个独立账号齐发 8,340,706 B（4000×3000）接近上限照片末块，8 轮全部在服务端 `validate_jpeg` 阶段形成真实 4 并发重叠（单轮 4 路同时重叠时长 `262.27–540.13 ms`）。全部 32 次末块请求返回 HTTP `200`，末块延迟 p50 `830.96 ms`、p95 `1,110.43 ms`、最大 `1,112.35 ms`。
- **容器内存处于限制内且无异常事件**：8 轮四并发期间，API 容器 cgroup v2 `memory.current`（2 ms 轮询）的**采样峰值**最高为 **`418.73 MiB`**（`anon 409.19 MiB`、`file 1.21 MiB`、`slab 1.94 MiB`，占 512 MiB 上限的 `81.8%`，相对该采样值的余量为 **`93.27 MiB`**）；进程内核高水位 `VmHWM` 为 **`444.33 MiB`**（含共享只读文件映射 `RssFile ~30.6 MiB`，第 3 轮触顶后第 4–8 轮不再增长）。注：Linux 5.15 无 `memory.peak`，2 ms 轮询可能漏掉更短的瞬态峰值，且**冷缓存内存尚未实测**；本轮实际记录的 `memory.events`（`low/high/max/oom/oom_kill`）全程全为 `0`，`dmesg` 无 OOM 记录，容器 `OOMKilled=false`、`RestartCount=0`、无退出/重启、无 5xx、API stderr 零错误与 traceback。
- **中断续传与数据一致性全通过**：5 种中断模式（`stop`、`abort_body`、`close_after_send`、`lost_reply`、`lost_final`）× 普通尺寸与接近上限共 10 张照片全部按预期偏移续传并完成；全量场景下载 SHA-256 校验、`/v1/sync/photos/verify`、分块数量/对齐/密文总长、`orphan_chunks = 0`、`photo_quotas` 汇总核对与仓库 `ops/photo_quota_check.py`（退出码 0）全部一致。
- **配置保持原值**：`PHOTO_UPLOAD_CONCURRENCY=4`、同账号并发 `1`、`CHUNK_BYTES=196608`（192 KiB）保持不变，未改动任何业务代码或生产配置（`git diff 36d01024557434654e94f769a81913b6a5a5429c HEAD -- backend` 为空）。

---

## 1. 源码、固定镜像与隔离环境

| 项 | 值 |
| --- | --- |
| 被测源码 SHA | `36d01024557434654e94f769a81913b6a5a5429c`（`git archive` 导出 `backend/` 构建，零改动） |
| 验收分支 | `codex/acceptance-photo-container-capacity`（独立工作树，主工作区未提交改动未受影响） |
| API 基础镜像 digest | `docker.io/library/python:3.12.10-slim@sha256:fd95fa221297a88e1cf49c55ec1828edd7c5a428187e67b5d1805692d11588db` |
| API 构建镜像 ID / OCI Index digest | `sha256:0fb7eb08d84ed0d25ec17647d3b6ff467e56e0adad5006dfa5e9842f14c370a5`（Manifest `sha256:79e1bc3f5182b94bd005be4bef8c5a8ad02acf1beaea280fe061626fe36a64f5`，Config `sha256:bec34b0ae2c475a397cb80313fc63b97ca7312939fe1d4d9e547d412058191bb`） |
| PostgreSQL 镜像与 digest | `postgres:17.4@sha256:304ab813518754228f9f792f79d6da36359b82d8ecf418096c636725f8c930ad`（独立容器，Alembic 迁移至 `0021`） |
| Linux / 内核 | `Ubuntu 22.04.5 LTS`，`Linux 5.15.0-198-generic x86_64` |
| 主机硬件与负载 | 2 vCPU (`Intel(R) Xeon(R) Platinum`)，物理内存 `3,799,142,400 B`（3.54 GiB），**Swap `0 B`**；运行前负载 `0.74, 0.43, 0.26`，运行后 `2.01, 1.15, 0.56`；期间无其他登录用户，未执行 D 组切换或回退 |
| 容器运行时与 cgroup | Docker `29.10.0`，`CgroupDriver=systemd`，`CgroupVersion=2`（`cgroup2fs`） |
| 网络与隔离边界 | 独立桥接网络 `qingshi-photo-cap-net`（`172.30.99.0/24`，网关 `172.30.99.1`），API 仅绑定 `127.0.0.1:18800`；独立临时密钥、独立 PostgreSQL、仅使用合成 JPEG；生产容器 `qingshi-hk-*` 全程未触碰且保持 `Up 46 hours (healthy)`；测试后全部临时容器/网络/镜像/目录已清理 |

### 1.1 API 容器实际资源限制（与 `backend/ops/hk/compose.yaml` 一致）

原始记录见 `raw/single-common-c1.json`、`raw/single-nearcap-c1.json`、`raw/burst-nearcap-c4-run1.json`、`raw/resume-verify-c1.json` 的 `container_limits` 字段：

| 限制项 | Docker `HostConfig` | cgroup v2 生效值 |
| --- | --- | --- |
| 内存硬限制 | `Memory = 536870912`（512 MiB） | `memory.max = 536870912` |
| Swap 限制 | `MemorySwap = 1073741824`（主机 Swap = 0 B） | `memory.swap.max = 536870912`（实际无 swap） |
| 内存软限制 | — | `memory.high = max` |
| 进程/线程上限 | `PidsLimit = 128` | `pids.max = 128` |
| 只读根文件系统 | `ReadonlyRootfs = true` | — |
| 能力与提权限制 | `CapDrop = ["ALL"]`，`SecurityOpt = ["no-new-privileges:true"]` | — |
| 临时目录 | `Tmpfs = {"/tmp": "rw,noexec,nosuid,size=64m"}` | — |
| 重启策略 | `RestartPolicy = {"Name": "no", "MaximumRetryCount": 0}`（避免 OOM 循环掩盖退出状态） | — |

> 注：Linux 5.15 内核尚未引入 `memory.peak`（5.19+ 新增）。本次以 2 ms 频次轮询 cgroup v2 `memory.current` + `memory.stat` + `memory.events` 得到**采样峰值**，轮询机制**可能漏掉短于采样间隔的瞬态峰值**，不能等同于内核精确历史峰值；同时，本轮运行主机与同源基础镜像层共享只读页缓存，**冷缓存内存尚未实测**。内核精确累计计数器 `memory.events`（不漏报触限/OOM 事件）、`OOMKilled` / `RestartCount` 及进程高水位 `/proc/<pid>/status` `VmHWM` 均按原始实测值保留。

### 1.2 API 容器内实际生效配置

由只读探针启动时直接从容器内 `Settings()` 与 `app.meal_photos` 常量输出（见 `raw/*.json` 中 `effective_config`）：

| 配置项 | 生效值 |
| --- | --- |
| `environment` / `service_role` / `auth_mode` / `provider` | `production` / `api` / `account` / `mock` |
| `allow_real_ai` / `mock_mail_capture` / `mock_auto_allowance` | `false` / `false` / `true` |
| `photo_upload_concurrency`（全局照片并发） | **`4`** |
| 同账号照片并发（代码固定） | **`1`** |
| `chunk_bytes`（分块大小） | **`196608`（192 KiB）** |
| `max_photo_bytes` / `max_photo_edge` / `max_photo_pixels` | `8388608`（8 MiB）/ `4096` / `12000000` |
| `photo_request_bytes` / `sealed_overhead` | `270336` B / `28` B |
| `request_body_timeout_seconds` / `max_body_bytes` | `20.0` s / `7340032` B |
| `peer_body_concurrency` / `preauth_concurrency` | `32` / `32` |
| `db_pool_size` / `db_max_overflow` | `10` / `10` |
| `photo_user_bytes` / `photo_site_bytes` | `1 GiB` / `8 GiB` |
| `photo_user_objects` / `photo_site_objects` | `10000` / `100000` |
| `photo_disk_path` / `photo_disk_min_free_bytes` | `/` / `10737418240`（10 GiB） |
| 运行时版本 | Python `3.12.10`，Pillow `11.2.1`，Uvicorn `0.34.2`（`--no-access-log --proxy-headers --forwarded-allow-ips=172.30.99.1`） |

### 1.3 合成 JPEG 夹具核验

沿用 `docs/performance/evidence-photo-upload-capacity/fixtures/` 的合成 JPEG，并在构建好的 Linux/amd64 API 镜像内运行 `make_fixtures.py --check /fixtures`，输出：`fixtures match generator (Pillow 11.2.1)`（见 `raw/fixtures-check.txt`）：

| 夹具 | 尺寸 | 大小（字节） | 分块数（192 KiB） | 末块大小 | SHA-256 |
| --- | --- | ---: | ---: | ---: | --- |
| `common.jpg` | 2048×1536 | 484,481（473 KiB） | 3 | 91,265 B | `cca56dae4a76a9b2cc3aae770ca4e52a202f2cff6895f88fcefdc07a87b9f8c3` |
| `nearcap.jpg` | 4000×3000 | 8,340,706（7.95 MiB） | 43 | 83,170 B | `756de3a5aa93b0ccfbe78aa63fea002bbaed93acc23b1bbb6812866cab805268` |

---

## 2. 单上传对照（Step 1）

每个场景均使用全新克隆的数据库与全新的 512 MiB API 容器；先由额外预热账号上传 1 张同尺寸照片，再由主测账号串行上传 5 张照片：

| 场景 | 完成 | HTTP 状态 | 上传总耗时 p50 / max (ms) | 末块延迟 p50 / max (ms) | `validate_jpeg` 耗时 (ms) | cgroup 就绪 / 采样峰值 (MiB) | 采样峰值处 `anon` / `file` / `slab` (MiB) | `VmHWM` (MiB) | `memory.events` (`max`/`oom`/`oom_kill`) | 下载 SHA-256 / Verify / 孤立块 / `photo_quota_check` |
| --- | --- | --- | --- | --- | --- | --- | --- | ---: | --- | --- |
| `single-common-c1` | 5/5 | 全 200 | 153.50 / 286.27 | 74.13 / 78.69 | 16.74–21.10 | 66.08 / **87.30** | 82.26 / 2.09 / 1.89 | 113.58 | `0 / 0 / 0` | 6/6 / 6/6 / 0 / exit 0 |
| `single-nearcap-c1` | 5/5 | 全 200 | 1,694.61 / 1,848.21 | 314.10 / 329.20 | 159.73–199.66 | 64.46 / **156.85** | 124.48 / 0.07 / 1.89 | 185.27 | `0 / 0 / 0` | 6/6 / 6/6 / 0 / exit 0 |

---

## 3. 四账号接近上限末块齐发与重叠证明（Step 2 & Step 3）

场景：`burst-nearcap-c4-run1`（原始采样见 `raw/burst-nearcap-c4-run1.json`）。
使用全新数据库与全新 512 MiB API 容器，账号 4 先预热上传 1 张 `nearcap.jpg`（就绪 cgroup `64.46 MiB` → 预热后 `88.34 MiB`）。随后 4 个独立账号（各自独立 `X-Forwarded-For`）连续执行 8 轮：每轮先上传前 42 块（`offset 0..8,060,928`），在 `threading.Barrier(4)` 对齐后同时向 API 发送第 43 块（末块，`offset=8,257,536`，`83,170 B`）。

服务端只读探针 `scripts/serve_probe.py` 仅观测 `app.meal_photos.validate_jpeg` 的单调时钟进入/退出时间戳与瞬时并发计数，不改变任何请求路径。仅当某轮满足 `enter=4`、`exit=4`、`max_concurrent_validate_jpeg=4` 且 4 路精确重叠窗口 `min(exit_mono_ns) - max(enter_mono_ns) > 0` 时计入有效四并发轮次。

### 3.1 每轮原始采样（全部 8/8 轮确认为真实四并发重叠）

| 轮次 | 4 路 HTTP 状态 | 末块延迟（4 路，ms） | 服务端同时校验数上限 | 4 路 `validate_jpeg` 相对区间 (ms) | 4 路重叠时长 (ms) | 计入四并发 | cgroup 采样峰值 (MiB) | 采样峰值处 `anon` / `file` / `slab` (MiB) | `VmHWM` (MiB) | `memory.events` 增量 (`max`/`oom`/`oom_kill`) | 容器状态 |
| --- | --- | --- | ---: | --- | ---: | --- | ---: | --- | ---: | --- | --- |
| R1 | 200, 200, 200, 200 | 946.99, 796.93, 951.23, 895.30 | **4** | `[0.00,535.53]`, `[55.42,382.49]`, `[57.50,493.25]`, `[120.22,544.19]` | **262.271** | 是 | **379.30** | 370.85 / 0.94 / 1.94 | 405.94 | `0 / 0 / 0` | running, OOM=false, restarts=0 |
| R2 | 200, 200, 200, 200 | 707.67, 795.81, 780.19, 817.34 | **4** | `[0.00,455.23]`, `[62.43,381.90]`, `[82.13,502.37]`, `[112.78,481.31]` | **269.128** | 是 | **380.12** | 376.01 / 0.94 / 1.94 | 407.05 | `0 / 0 / 0` | running, OOM=false, restarts=0 |
| R3 | 200, 200, 200, 200 | 1110.43, 1109.26, 1095.35, 1112.35 | **4** | `[0.00,532.70]`, `[24.68,525.99]`, `[38.77,548.15]`, `[51.27,534.93]` | **474.720** | 是 | **418.73** | 409.19 / 1.21 / 1.94 | 444.33 | `0 / 0 / 0` | running, OOM=false, restarts=0 |
| R4 | 200, 200, 200, 200 | 781.49, 729.67, 743.15, 701.67 | **4** | `[0.00,454.60]`, `[47.16,470.33]`, `[64.77,505.54]`, `[74.09,412.82]` | **338.728** | 是 | **407.72** | 401.04 / 3.59 / 1.94 | 444.33 | `0 / 0 / 0` | running, OOM=false, restarts=0 |
| R5 | 200, 200, 200, 200 | 830.96, 797.62, 822.43, 862.14 | **4** | `[0.00,478.38]`, `[34.98,556.12]`, `[92.46,465.32]`, `[113.72,518.25]` | **351.600** | 是 | **417.64** | 407.27 / 3.52 / 1.94 | 444.33 | `0 / 0 / 0` | running, OOM=false, restarts=0 |
| R6 | 200, 200, 200, 200 | 915.65, 1000.98, 1021.96, 978.30 | **4** | `[0.00,531.12]`, `[38.97,701.29]`, `[72.70,671.75]`, `[90.01,628.15]` | **441.110** | 是 | **408.73** | 388.82 / 3.75 / 1.94 | 444.33 | `0 / 0 / 0` | running, OOM=false, restarts=0 |
| R7 | 200, 200, 200, 200 | 749.50, 774.96, 650.30, 734.32 | **4** | `[0.00,470.91]`, `[30.75,389.46]`, `[64.33,489.86]`, `[126.03,523.94]` | **263.432** | 是 | **394.57** | 357.77 / 3.75 / 1.94 | 444.33 | `0 / 0 / 0` | running, OOM=false, restarts=0 |
| R8 | 200, 200, 200, 200 | 1059.30, 966.63, 1024.71, 1017.27 | **4** | `[0.00,724.77]`, `[28.30,737.92]`, `[90.11,793.31]`, `[109.60,649.72]` | **540.125** | 是 | **417.68** | 410.75 / 3.75 / 1.94 | 444.33 | `0 / 0 / 0` | running, OOM=false, restarts=0 |

### 3.2 四并发汇总与窗口后核对

- 有效四并发轮次：**8 / 8**；32 次末块请求 HTTP `200` 占比 **32/32**（无 429、无 5xx、无连接异常）。
- 末块延迟（32 次）：min `650.30 ms` / p50 `830.96 ms` / p95 `1,110.43 ms` / max `1,112.35 ms`（远低于 `20 s` 读体超时）。
- 4 路重叠时长（8 轮）：min `262.27 ms` / p50 `338.73 ms` / p95 `540.12 ms` / max `540.12 ms`。
- 窗口后核对（含 1 张预热照片共 33 张）：
  - `/v1/sync/photos/download` 还原 SHA-256 匹配：**33/33**
  - `/v1/sync/photos/verify` 确认：**33/33**
  - 数据库行与分块布局（`verified_at` 非空、`received = byte_size`、43 块对齐、密文总长 `8,340,706 + 28 × 43 = 8,341,910`）：**33/33**
  - `orphan_chunks`：**`0`**
  - `photo_quotas` 全站行：`[33, 275243298, 0]`（`33 × 8,340,706 = 275,243,298`，`pending_bytes = 0`），用户/全站配额与活跃行完全一致
  - `ops/photo_quota_check.py`：退出码 **`0`**（`photo quota consistent: 6 scope rows`）
  - API stderr 错误/Traceback：**`0`**；`dmesg` 运行前后 OOM 记录均为空 `[]`。

---

## 4. 中断续传与完整性核对（Step 3）

场景：`resume-verify-c1`（原始采样见 `raw/resume-verify-c1.json`）。全新数据库 + 全新 512 MiB API 容器，1 张预热 `common.jpg` 后，对 `common.jpg`（5 张）与 `nearcap.jpg`（5 张）分别执行 5 种中断并间隔 0.2 s 重建连接探测续传：

| 照片尺寸 | 中断类型 | 期望续传偏移 | 实测续传偏移 | 续传 `complete` | 偏移核验 | 末块延迟 (ms) | 完成状态 |
| --- | --- | --- | ---: | --- | --- | ---: | --- |
| `common` | `stop` | `[196608]` | 196,608 | `false` | 通过 | 71.78 | 完成（全 200） |
| `common` | `abort_body` | `[196608]` | 196,608 | `false` | 通过 | 70.07 | 完成（全 200） |
| `common` | `close_after_send` | `[196608, 393216]` | 393,216 | `false` | 通过 | 56.52 | 完成（全 200） |
| `common` | `lost_reply` | `[393216]` | 393,216 | `false` | 通过 | 61.73 | 完成（全 200） |
| `common` | `lost_final` | `[484481]` | 484,481 | `true` | 通过 | —（中断块已 200 完成） | 完成 |
| `nearcap` | `stop` | `[4128768]` | 4,128,768 | `false` | 通过 | 353.15 | 完成（全 200） |
| `nearcap` | `abort_body` | `[4128768]` | 4,128,768 | `false` | 通过 | 292.20 | 完成（全 200） |
| `nearcap` | `close_after_send` | `[4128768, 4325376]` | 4,325,376 | `false` | 通过 | 270.16 | 完成（全 200） |
| `nearcap` | `lost_reply` | `[4325376]` | 4,325,376 | `false` | 通过 | 307.37 | 完成（全 200） |
| `nearcap` | `lost_final` | `[8340706]` | 8,340,706 | `true` | 通过 | —（中断块已 200 完成） | 完成 |

续传后全量核对（含 1 张预热 `common.jpg` 共 11 张，总字节 `6 × 484,481 + 5 × 8,340,706 = 44,610,416`）：

- 下载还原 SHA-256 匹配：**11/11**；`/v1/sync/photos/verify` 确认：**11/11**
- 数据库分块布局完全合规：**11/11**；`orphan_chunks`：**`0`**
- `photo_quotas` 全站行：`[11, 44610416, 0]`；`ops/photo_quota_check.py` 退出码 **`0`**（`photo quota consistent: 3 scope rows`）
- 容器 cgroup v2 `memory.current` 采样峰值：**`156.63 MiB`**（`VmHWM 185.18 MiB`），`memory.events` 全为 `0`，无 OOM/重启/5xx，stderr 零错误。

---

## 5. 历史 macOS RSS 与本轮 Linux cgroup 数据单列对照

> 两轮口径、操作系统、页大小、内存分配器与统计边界不同，不能直接换算；下表按各自原始口径单列呈现。本轮 cgroup 数值均为 2 ms 轮询 `memory.current` 得到的**采样峰值**（可能漏掉更短的瞬态峰值），冷缓存内存尚未实测。

| 场景 / 阶段 | 历史 macOS 进程 RSS（`proc_pid_rusage`，MiB） | 历史 macOS `phys_footprint`（MiB） | 本轮 Linux 容器 cgroup v2 `memory.current` 采样峰值（MiB） | 本轮 Linux 容器 `VmHWM`（`/proc/<pid>/status`，MiB） | 本轮 Linux `memory.events`（`max`/`oom`/`oom_kill`） |
| --- | --- | --- | --- | --- | --- |
| 启动就绪（未传图） | ~116 | — | 64.46–66.08（就绪瞬时值） | 103.95–104.41 | `0 / 0 / 0` |
| 预热 1 张 `nearcap` 后（窗口前） | ~190 | — | 88.34（预热后瞬时值） | — | `0 / 0 / 0` |
| 单上传 `common`（并发 1） | 121 | 102–103 | **87.30**（采样峰值处 `anon 82.26`） | 113.58 | `0 / 0 / 0` |
| 单上传 `nearcap`（并发 1） | 279–320 | 294–300 | **156.85**（采样峰值处 `anon 124.48`） | 185.27 | `0 / 0 / 0` |
| 4 并发 `nearcap` 末块齐发（确认 4 路校验重叠） | 546–585（`full-c4` 577–588） | 533–559（`full-c4` 548–590） | **379.30–418.73**（相对 512 MiB 上限余量 `93.27 MiB`；采样峰值处 `anon` 最高 `410.75`） | **444.33**（含 `RssFile ~30.6`） | `0 / 0 / 0` |

**差异与测量边界说明（基于原始字段）：**
1. Linux `python:3.12.10-slim` 容器就绪基线更小（`cgroup 64.46 MiB`、`RssAnon 62.04 MiB`），且 glibc 对 46 MiB 解码缓冲及 8.34 MiB 整图缓冲采用 `mmap`/`munmap` 及时归还内核，预热后仅保留 `88.34 MiB`（macOS `libmalloc` 预热后保留约 `190 MiB`），8 轮四并发期间 `VmHWM` 停在 `444.33 MiB`。
2. **轮询局限**：Linux 5.15 无 `memory.peak`，`418.73 MiB` 为 2 ms 轮询 `memory.current` 的采样峰值（`93.27 MiB` 为相对该采样值的余量），可能漏掉更短的瞬态尖峰；内核累计事件 `memory.events`（`max=0/oom=0/oom_kill=0`）、`OOMKilled=false` 与 `RestartCount=0` 为实际观测结果。
3. **冷缓存未实测**：本轮运行主机与同源基础镜像共享只读层文件页，故采样中 `cgroup file` 为 `0.07–3.75 MiB`，而进程 `RssFile` 约 `30.6 MiB`。**冷缓存场景下的容器 cgroup 内存尚未实测**，不应仅以 `anon + RssFile` 静态推算替代冷缓存实测。

---

## 6. 失败现场记录

- **本轮实测无任何验收失败、无 OOM、无容器重启、无 5xx、无数据或配额异常。**
- 工具链首跑出现一次脚本启动配置错误（`python /run/probe/serve_probe.py` 未传 `PYTHONPATH=/app`，导致容器启动前即 `ModuleNotFoundError: No module named 'app'` 退出，未进入任何请求测量）；在 `scripts/run_acceptance.py` 补齐 `PYTHONPATH=/app` 后全套验收一次跑通并退出码 `0`。

---

## 7. 执行命令

```bash
# 1. 基于 36d01024557434654e94f769a81913b6a5a5429c 创建独立工作树与分支
git worktree add -b codex/acceptance-photo-container-capacity \
  /tmp/acceptance-photo-container-capacity 36d01024557434654e94f769a81913b6a5a5429c

# 2. 导出精确源码归档并在隔离目录构建固定 runtime 镜像（记录 OCI/基础镜像 digest）
git -C /tmp/acceptance-photo-container-capacity archive 36d01024557434654e94f769a81913b6a5a5429c backend \
  | ssh qingshiji-hk 'tar -xf - -C /tmp/qingshi-photo-cap-20261202/src'
ssh qingshiji-hk 'cd /tmp/qingshi-photo-cap-20261202/src/backend && \
  docker build --target runtime \
    --metadata-file /tmp/qingshi-photo-cap-20261202/api-build-metadata.json \
    -t qingshi-photo-cap-api:36d010245574 .'

# 3. 在构建镜像内逐字节复核历史归档合成 JPEG
ssh qingshiji-hk 'docker run --rm \
  -v /tmp/qingshi-photo-cap-20261202/fixtures:/fixtures:ro \
  -v /tmp/qingshi-photo-cap-20261202/probe/make_fixtures.py:/make_fixtures.py:ro \
  --entrypoint python qingshi-photo-cap-api:36d010245574 \
  /make_fixtures.py --check /fixtures'

# 4. 运行隔离 512 MiB 容器验收套件（单上传对照、8 轮 4 并发末块齐发、中断续传与配额核对）
ssh qingshiji-hk 'python3 /tmp/qingshi-photo-cap-20261202/probe/run_acceptance.py \
  --workdir /tmp/qingshi-photo-cap-20261202 \
  --image qingshi-photo-cap-api:36d010245574 \
  --source-sha 36d01024557434654e94f769a81913b6a5a5429c \
  --rounds 8'

# 5. 回收临时目录与临时镜像并复核生产容器未受影响
ssh qingshiji-hk 'rm -rf /tmp/qingshi-photo-cap-20261202 && \
  docker rmi qingshi-photo-cap-api:36d010245574 && \
  docker ps -a --format "table {{.Names}}\t{{.Status}}"'
```

---

## 8. 归档文件清单

| 路径 | 内容 |
| --- | --- |
| `README.md` | 本验收报告、口径说明、单列对照与验收结论 |
| `scripts/serve_probe.py` | 挂载进未改动 API 镜像的只读并发与 `validate_jpeg` 探针 |
| `scripts/run_acceptance.py` | 隔离容器、显式 PostgreSQL 数据卷、2 ms cgroup 采样、4 并发齐发、严格内存与通过标准判定（非零退出）及按 `invocation_id` 作用域清理核对驱动脚本 |
| `raw/*` | 首轮完整实测原始证据（`api-build-*`、`environment.json`、`single-*`、`burst-nearcap-c4-run1.json`、`resume-verify-c1.json` 等共 12 个文件，与 `80f9e8b305d97c2e56dc868333e405b656862728` 逐字节一致） |
| `verification/followup-regressions/` | 首轮收尾回归核验报告、受控输入 CLI 回归与隔离 Linux 容器正常/故障/卷清理回归完整输出 |
| `verification/p2-memory-and-runid-regressions/` | P2 修复回归核验：重复 `--run-id` 并发隔离实测与内存证据严格校验（7 组受控回归）完整输出 |
| `verification/p2-workdir-and-overlap-sampling/` | P2 补强回归核验：同 `--run-id` + 同 `--workdir` 运行文件隔离及 `CLOCK_MONOTONIC_ns` 四路重叠窗口内存采样回归完整输出 |
| `verification/p2-outdir-isolation/` | 输出目录防覆盖回归核验：省略 `--out-dir` 按 `invocation_id` 独立输出及显式已有 `--out-dir` 原子拒绝回归完整输出 |
| `SHA256SUMS` | 本归档目录全部文件 SHA-256 校验清单（含原始 `raw/` 逐字节校验值） |
