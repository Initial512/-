# 香港生产真实 AI 正式开放方案（待授权，未执行）

更新日期：2026-11-26（Asia/Shanghai）
基线版本：轻食记 0.4.2（源码 `1ada118`，香港数据库 `0016`，当前 `PROVIDER=mock`、`ALLOW_REAL_AI=false`、派发关闭）

> **状态声明**：本方案仅为正式开放前的设计与操作准入清单，**不构成真实 AI 开启批准**。实际轮换密钥、开启派发或产生任何真实付费请求前，均须由项目所有者另行书面授权。

---

## 1. 0.4.2 现场基线与前置代码/配置差距

2026-11-26 现场只读核实：

- 生产容器运行在 `ENVIRONMENT=production`、`PROVIDER=mock`、`ALLOW_REAL_AI=false`、`dispatch_enabled=false`。
- 历史账务保持原状：`unknown_reservations=1`（¥2.20，`dsflash-doc-20261118-cny-nano-peak-v1`），`legacy_cny_accounts`（global/user 各预留 ¥2.20），`global.spent=¥0.01274320`。
- 服务器现存 `/opt/qingshiji-hk/backend/private-state/deepseek-key/api.key`（35 字节，`0400 10001:10001`，SHA-256 前 8 位 `6fbab377`）；`deepseek-state/policy.json` 已于 2026-11-25 过期（fail-closed）。

### 正式开放前技术前置条件与准备进展

1. **`ENVIRONMENT=production` 与 `PROVIDER=deepseek` 配置、外联门禁与发布校验（已在 `3b569ec` 完成）**：
   - `backend/app/config.py` 已放行 `ENVIRONMENT=production` 搭配 `PROVIDER=deepseek`，并实施最小权限约束：`api` 禁止声明 `DEEPSEEK_KEY_FILE`、`worker` 必须声明 `DEEPSEEK_KEY_FILE`、`account-maintenance` 强制保持 `PROVIDER=mock`。
   - `LIVE_NETWORK_APPROVED` 在 `backend/app/deepseek_transport.py` 中继续保持 `False`（直接实例化 `LiveHTTPSTransport` 或非生产/非 worker/未开 `ALLOW_REAL_AI` 的 `RealVisionProvider` 均立即 fail-closed 抛 `ProviderDisabled`）。仅当生产 `worker` 满足 `ENVIRONMENT=production`、`SERVICE_ROLE=worker`、`PROVIDER=deepseek`、`ALLOW_REAL_AI=true`、`MOCK_AUTO_ALLOWANCE=false` 且存在有效 `dispatch/epoch` 与 `real_ai_policy_file` 时，由 `RealVisionProvider` 注入回调在每次 `preflight()` 与 `LiveHTTPSTransport.post()` 建连前实时复验 `policy.json`；若策略缺失、过期、代次不符或权限放宽，在任何网络字节发出前即抛 `ProviderDisabled`，并由 `worker.py` 调用 `abort_unsent` 释放预留（不产生 `unknown`）。
   - 已新增正式覆盖文件 [compose.release.deepseek.yaml](compose.release.deepseek.yaml)，并在 [check_release_config.py](check_release_config.py) 新增 `release-deepseek` 校验模式（支持 `--key-file`、`--deepseek-key-file`、`--policy-file` 只输出指纹/结构校验）。
   - 新后端候选镜像已冻结于 `backend/validation-evidence/qingshiji-0.4.2-3b569ec-linux-amd64.oci.tar`（`linux/amd64`，UID `10001`，`0016` 头，manifest digest `sha256:93dbbbb5aa6c5d71e52b320e51d212a0230265ee916d7280379f5bae02892120`，归档 SHA-256 `2ad8a95aac1e8768f41f8b29ebe648a5cde0c46b89f73925c9fcde16f1e56d73`）。已完成本地隔离 PostgreSQL 17.4 全量 458 项（0 跳过）及生产 DeepSeek 测试替身端到端回归（0 真实外联）；**Azure VM（`48.216.241.101`）已完成候选镜像导入与容器级替身验收**。见第 7 节。本轮未部署香港生产。
2. **发送次数授予上限（`ai_send_limits`）**：
   - `backend/app/send_limits.py:43` 维持单次 `grant-sends` 上限 `MAX_GRANT_SENDS = 100`（小范围试运行沿用现有机制，分批授予即可）。
3. **历史暴露密钥撤销确认与新 Key 写入（待所有者本人执行）**：
   - 历史已暴露的 Key 指纹 `721cac4d` 与 `cf099823` 须由所有者在供应商控制台确认已彻底撤销，并由本人生成新 Key 直接写入香港主机。

---

## 2. 供应商密钥轮换流程

1. 由所有者本人在 DeepSeek 控制台撤销旧 Key（`721cac4d`、`cf099823`，并视需要一并轮换现存 `6fbab377`），签发**仅用于香港生产**的新 API Key。
2. **严禁**将明文 Key 发到聊天、日志、环境变量文件或 Git。由所有者本人直接 SSH 登录香港主机写入：
   ```bash
   umask 077
   # 由所有者本机安全写入，不留在 shell history
   install -o 10001 -g 10001 -m 0400 /dev/stdin /opt/qingshiji-hk/backend/private-state/deepseek-key/api.key
   python3 -c 'import hashlib, pathlib; b=pathlib.Path("/opt/qingshiji-hk/backend/private-state/deepseek-key/api.key").read_bytes().strip(); print("len=", len(b), "fp8=", hashlib.sha256(b).hexdigest()[:8])'
   ```
3. 核对权限隔离：仅 `worker` 容器只读挂载 `/run/deepseek-key`；`api` 容器仅挂载 `/run/deepseek-state/policy.json`（只读）而不接触供应商 Key；`account-maintenance` 均不挂载。

---

## 3. 真实外联审批门禁（四重 fail-closed 保护）

真实外联必须同时满足以下全部 4 项门禁，任一缺失即拒绝派发（返回 `503`、0 扣费、0 外部请求）：

1. **进程配置门禁**：`PROVIDER=deepseek` 且 `ALLOW_REAL_AI=true` 且 `MOCK_AUTO_ALLOWANCE=false`；`RealVisionProvider` 所有网络传输（含默认 `HTTPSConnection`）受 `LIVE_NETWORK_APPROVED` 门禁保护。
2. **部署代次与数据库身份绑定（`dispatch_gate.py`）**：`/run/ai-dispatch/epoch`（当前 `19170d1a-0adf-49df-8568-895a0c6c4c44`）与数据库 `pg_control_system().system_identifier:db_oid` 双重匹配，防止任意恢复副本误触发外联。
3. **人工审核策略文件（`real_vision_gate.py`）**：
   - 位于 `/opt/qingshiji-hk/backend/private-state/deepseek-state/policy.json`（`0600 10001:10001`，位于数据库备份之外）。
   - 必须符合 `qingshi-real-ai-policy-v1`：`epoch` 一致、`currency="CNY"`、`model="deepseek-flash"`、`reserve_nanos=2200000000`、`accept_unproven_cost_bound=true`、`kinds=["recognition","recipe"]`、有效期最长 **31 天**（`expires_at - reviewed_at <= 31 * 86400`）。
   - 到期自动 fail-closed，须每月续审并重新签发 `review_ref`。
4. **数据库派发总控（`ai_control`）**：
   - 切换配置后默认保持 `dispatch_enabled=false`；须显式执行 `seed-cny-real --confirm-reviewed`、完成预算与次数授予并核对 `real-ai-status` 后，再执行 `resume-reviewed --confirm-reviewed` 开启派发。

---

## 4. 用户额度、全站预算与并发限流

计费周期统一按 `Asia/Shanghai` 时区计算，所有授予写入只追加审计表（`ai_budget_grants` / `ai_send_grants`）：

| 维度 | 机制与参数 | 建议分阶段初始值（示例，待所有者拍板） |
| --- | --- | --- |
| 单笔预留 | 固定 `¥2.20`（`2,200,000,000` nanoyuan），完成后按实际 `usage` 结算并释放差额（历史实测约 ¥0.002–¥0.005/次） | 保持 ¥2.20 预留，不降低安全上界 |
| 全站月预算 | `grant-budget --scope global --period YYYY-MM` | 阶段 A（5 人 7 天灰度）：`¥20.00`；阶段 B（正式小规模开放）：`¥50.00–¥100.00/月` |
| 单用户日额度 | `grant-budget --scope user_daily_default --period YYYY-MM-DD`（不设则未单独充值用户一律 `budget_unconfigured`） | 阶段 A：仅对灰度白名单按 `--scope user` 授予 `¥4.40/日`；阶段 B：`user_daily_default = ¥4.40/日`（覆盖 2 笔并发/在途预留，结算后可支撑日常十余次识别与食谱推荐） |
| 独立发送次数上限 | `grant-sends --kind recognition/recipe`（发送前原子扣减，失败不退回） | 阶段 A：按灰度账号或共享池 `recognition=50`、`recipe=50`；阶段 B：结合前置改造设定周期发送配额 |
| 并发与频率 | 代码内置 `user_concurrency=1`、`global_concurrency=2`、`ai_creates_per_minute=6` | 保持默认值，不放宽 |
| 供应商账户余额 | DeepSeek 控制台预充值余额（最后记录 `¥4.68`） | 开放前充足不低于当月全站预算 1.5 倍的余额，开启低余额告警，**关闭自动充值** |

---

## 5. 异常熔断与应急停机

### 已内置自动熔断（触发即置 `ai_control.dispatch_enabled=false`）

1. **超预留熔断（`usage_overrun`）**：任意单笔实际结算费用高于预留额（¥2.20）时立即停止全站派发。
2. **未知费用阈值熔断（`unknown_threshold`）**：1 小时滚动窗口（`real_ai_unknown_window_seconds=3600`）内非合成 `unknown` 预留达到 3 笔（`real_ai_unknown_stop_threshold=3`）时立即停止全站派发；0.4.2 已保证用户主动取消不会误触发该熔断。
3. **供应商鉴权/余额异常停发**：遇到供应商认证失效或余额不足时立即停止派发；网络超时或送达状态不确定（`delivery_uncertain`）**绝不自动重试**。

### 人工应急暂停与回退 Mock

- **秒级停发（不中断健康同步与照片备份）**：
  ```bash
  docker exec qingshi-hk-api-1 env PYTHONPATH=/app python ops/ai_maintenance.py stop-dispatch
  ```
- **彻底退回 Mock**：停止派发 → 以不含 DeepSeek 覆盖的标准 `compose.release.yaml` 重建 `api`/`worker` → `select-mock --confirm-reviewed` → 保留全部账本与发送记录，移除或过期 `policy.json`。

---

## 6. 费用对账与历史 ¥2.20 `unknown` 处置

1. **历史 ¥2.20 `unknown` 冻结与对账**：
   - 现存 1 笔 `unknown` 预留（`2,200,000,000` nanoyuan）与 `legacy_cny_accounts` 保持只读保留，**严禁清零、手工改库或绕过账本释放**。
   - 待所有者从供应商后台导出对应日期的原始消费账单后，将原始账单单独离线保管，生成脱敏元数据与证明文件，通过只追加命令完成对账：
     ```bash
     docker exec qingshi-hk-api-1 env PYTHONPATH=/app python ops/reconcile_ai.py \
       --evidence-file <private-evidence.json> --proof-file <private-proof.json>
     ```
2. **日常对账节奏**：
   - 灰度期：每日执行 `real-ai-status`，核对 `global.spent`、`global.reserved`、`unknown_reservations`、`send_limits` 与 DeepSeek 控制台当日账单偏差。
   - 正式开放期：每周核对一次供应商账单与本库 `cost_ledger` 汇总；每月续签 `policy.json`（31 天上限）时同步完成月度对账与下月 `global` 月预算审批。

## 7. Azure 最终容器验收（2026-11-26）

- 在现有 Azure x86_64 VM 验证导入归档 SHA-256 `2ad8a95aac1e8768f41f8b29ebe648a5cde0c46b89f73925c9fcde16f1e56d73`，Docker 中的镜像摘要为 `sha256:93dbbbb5aa6c5d71e52b320e51d212a0230265ee916d7280379f5bae02892120`。
- 渲染冻结提交的四份生产 Compose 文件，通过镜像摘要锁定、禁止拉取与构建、只读根文件系统及角色挂载检查。由候选镜像分别启动生产 API、Worker 和维护角色配置探针。API 无 DeepSeek 密钥，Worker 独占只读合成密钥挂载且无健康数据密钥，维护角色以 Mock 配置运行。
- 在临时 Docker 内网和独立 PostgreSQL 17.4 上确认迁移头 `0016`。执行 24 项定向测试，全部通过，无跳过。覆盖生产模式替身发送、策略拒绝、发送额度耗尽、并行 Worker 只发送一次、费用结算、超预留及鉴权/余额/未知费用熔断、失败不重发和 Mock 回退。
- 生产 Worker 替身场景消耗两次发送。一笔按用量结算 281,600 nanoyuan，另一笔余额异常保留未知预留并自动停发。切回 Mock 后账本、未知预留和发送计数保持原值，派发保持关闭。
- 临时环境仅挂载合成密钥，外部网络隔离，真实 DeepSeek 请求 0。临时容器、数据库卷和内网已移除。原 Azure Caddy、API、Worker、维护和数据库的进程或容器身份、启动时间与重启数一致，数据库仍为 `0016`，固定 HTTPS readiness 为 200。生产和客户端未变更。

## 8. 香港开放执行顺序（单独获批后）

### 上线前

1. 形成书面放行记录，写明操作窗口、执行与复核人、初始账号范围、上海时间的预算周期、全站月预算、每位灰度用户日预算、识别和食谱各自发送次数、策略到期时间和首次付费验收额度。已有当期用户额度和共享发送池须与批准范围一致。只对灰度用户授权时逐人授予预算和次数，保持面向普通用户的默认额度关闭。
2. 所有者在供应商控制台确认旧 Key 撤销、账户余额和低余额告警，再按第 2 节把新 Key 直接放入生产受限挂载。使用当前生产部署代次签署 `policy.json`，核实模型、范围与有效期。首次只启用已批准的请求类型。
3. 盘点正在运行的 0016 服务、代理信任配置以及现有额度与账本基线。保存一致的 0016 数据库备份，校验归档摘要，确认加密密钥备份和两份 0016 镜像可用。导入本次批准的 OCI，复核归档和 Docker 镜像摘要。核对原有 ¥2.20 未知预留基线并完整保留。

### 保持停发切换镜像

在既有香港后端目录用 Bash 装配生产 Compose 参数。保留原项目名、受限环境文件、数据库卷和代理配置。先将当前服务停发，等待 Worker 宽限期内的在途任务完成，记录正式账本基线。以下命令供获批后的操作员使用。

```bash
: "${HK_ENV_FILE:?指向既有受限生产环境文件}"
: "${HK_CADDY_JSON:?指向已校验的生产 Caddy 配置 JSON}"
: "${HK_PG_REPORT:?指向既有合格的隔离 PostgreSQL JUnit 报告}"
compose=(docker compose --project-name qingshi-hk --env-file "$HK_ENV_FILE"
  -f compose.yaml -f ops/hk/compose.yaml -f ops/hk/compose.release.yaml)
admin=(docker exec qingshi-hk-api-1 env PYTHONPATH=/app python ops/ai_maintenance.py)
"${admin[@]}" stop-dispatch
"${admin[@]}" real-ai-status

export QINGSHI_IMAGE_REF=qingshiji-backend@sha256:93dbbbb5aa6c5d71e52b320e51d212a0230265ee916d7280379f5bae02892120
docker image inspect "$QINGSHI_IMAGE_REF" --format '{{.Id}}'
real=("${compose[@]}" -f ops/hk/compose.release.deepseek.yaml)
"${real[@]}" config --format json |
  python ops/hk/check_release_config.py release-deepseek     --caddy-json "$HK_CADDY_JSON" --pg-report "$HK_PG_REPORT"     --key-file private-state/health-content.key     --deepseek-key-file private-state/deepseek-key/api.key     --policy-file private-state/deepseek-state/policy.json
"${real[@]}" up -d --no-deps --wait --pull never api worker account-maintenance
"${admin[@]}" real-ai-status
```

切换后核对生产 readiness、数据库迁移头 `0016`、容器所用摘要及角色挂载。用合成账号检查账号、同步和照片读取。确认 API、Worker、维护服务健康，派发仍关，已结与未知费用基线一致。保持自有数据库和加密密钥挂载。

### 授权并灰度开启

1. 用同一 `admin` 命令执行 `seed-cny-real --confirm-reviewed` 选择 CNY 费率，派发保持关闭。逐笔执行获批的 `grant-budget` 和 `grant-sends`。为每笔授予生成并保存独立的 `--operation-id`，失败重试使用原 ID。核对 `real-ai-status` 中的费率、额度、发送剩余、未知预留及审核编号。
2. 复核新 Key、策略权限、上海时间预算周期、部署代次及数据库身份。确认上线审批和付费验收额度后，执行 `resume-reviewed --confirm-reviewed`。按获批次数用隔离合成内容验证识别和食谱。记录请求结果、实际发送次数、预留释放、用量结算与供应商账单差异。
3. 只有核对一致才扩大授权范围。遇到费用、计数或供应商状态不符时立即执行 `stop-dispatch`。保存事件证据及所有未决预留。

按批准值填写以下授权命令。发送次数按每个批准的账号和请求类型分别授予。额度单位为 nanoyuan，1 CNY 等于 1,000,000,000 nanoyuan。

```bash
"${admin[@]}" grant-budget --confirm-reviewed --operation-id "$GLOBAL_GRANT_ID" \
  --scope global --period "$BUDGET_MONTH" --amount-nanos "$GLOBAL_BUDGET_NANOS" \
  --reviewer "$REVIEWER" --reason monthly_allocation --review-ref "$REVIEW_REF"
"${admin[@]}" grant-budget --confirm-reviewed --operation-id "$USER_GRANT_ID" \
  --scope user --user-id "$PILOT_USER_ID" --period "$BUDGET_DAY" \
  --amount-nanos "$USER_BUDGET_NANOS" --reviewer "$REVIEWER" \
  --reason user_topup --review-ref "$REVIEW_REF"
"${admin[@]}" grant-sends --confirm-reviewed --operation-id "$SEND_GRANT_ID" \
  --kind "$AI_KIND" --user-id "$PILOT_USER_ID" --sends "$APPROVED_SENDS" \
  --reviewer "$REVIEWER" --reason continuous_allocation --review-ref "$REVIEW_REF"
```

### 应急退回 Mock

先执行 `stop-dispatch`，等待在途任务完成或按现有恢复流程隔离，保留未知费用及历史账本。使用同一 0016 候选镜像，去掉 DeepSeek Compose 覆盖后用 `compose` 重启 API、Worker 和维护进程。确认 Mock 生效且 readiness 返回 200，再执行 `select-mock --confirm-reviewed` 并核对派发仍关闭。若返回 `paid_dispatch_pending`，保持停发，按账本与队列恢复流程核对在途请求。需恢复原 0016 镜像时，保留数据库卷与当前增量。
