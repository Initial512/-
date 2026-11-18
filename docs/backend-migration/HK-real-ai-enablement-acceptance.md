# 轻食记：香港服务端持续真实 AI 集成验收（2026-11-19，台北时间）

证据等级：【本地代码检查】【Mock 联调】【Android 真机 HTTPS】【真实 DeepSeek】。本轮真实 DeepSeek 请求 **0 次，¥0**。香港生产栈已部署新代码，但仍是 `PROVIDER=mock`、`ALLOW_REAL_AI=false`；真实 Key 文件未读取、未改动。

## 结论
代码层面已从“单次授权”改为“持续运行”：真实 AI 由一份经审核的服务器策略文件开启，开启后任何已登录用户在额度内可直接使用拍照识别和 AI 食谱推荐，无需逐次审批，也无需用户填写 Key。是否真正对普通用户打开，取决于下文的小额真实探针和你对配置切换的批准。

## 开工前冲突检查
- 营养估算（另一 Agent）的改动已由你在 `977c666 后端第二阶段`（2026-11-18 23:54）提交：`manualNutrition.ts`、`ManualFoodSheet.tsx`、`portionValidation.ts`、`foodRecognition.ts`、`nutritionReferences.ts`、`migrations.ts` 等，最后修改时间是 22:40–22:48，对应报告 `HK-meal-quality-and-cny-review.md` 写明已完成。开工时工作区干净，也没有发现其他 Agent 进程在运行。
- 本轮没有碰这些文件。补丁用 `git apply --check` 应用，确认没有覆盖任何未提交内容；stash 未动。

## 改了什么
1. **一次性审批 → 审核策略文件**（`app/real_vision_gate.py`）：`REAL_AI_POLICY_FILE` 为 owner-only JSON，绑定部署 epoch，列出开放的功能（recognition/recipe），写明审核人和审核编号，有效期最长 31 天。文件缺失、过期、权限不对或 epoch 不符时，返回 503 `real_ai_disabled`，不会发出请求。取消“每个 epoch 只能发一次”和“完成后自动停机”这两条限制。
2. **CNY 周期预算 + 审核额度**（`app/budget_policy.py`，新表 `ai_budget_grants`，迁移 `0008`，PostgreSQL 触发器保证只增不改）：
   - 全站：`cny:global:<YYYY-MM>`，只能由审核过的 `global` 额度创建或提高；
   - 每用户：`cny:user:<id>:<YYYY-MM-DD>`，首次使用时按最新的 `user_daily_default` 自动建账，可再加单用户 `user` 额度；
   - 每次额度审核都会记录审核人、原因、审核编号和幂等 operation_id；只能调高，不改动已有的预留和支出。
3. **历史 unknown 原样保留**：旧的 `cny:global`、`cny:user:6c5f…` 两个账户（各预留 ¥2.20）和 1 条 unknown 预留、64 条账本记录都没有动。新额度记在新的周期账户上，旧记录以后仍可用供应商账单对账。
4. **结算方式**：真实请求成功后，按 usage 和官方高峰价（不低于闲时价）结算，多出的预留随即释放；usage 无法核验时记为 unknown 并继续占用预留。每次请求预留 ¥2.20。
5. **异常停机**：DeepSeek 返回 401/402 时停机（沿用原逻辑）；usage 超出预留时停机（沿用原逻辑）；新增熔断，1 小时内出现 3 笔 unknown 时自动停机（`unknown_threshold`，阈值可配置）。停机后新任务返回 503，需要管理员执行 `resume-reviewed` 才会恢复。
6. **不自动重发**：超时、断连或响应丢失的请求都定为 `delivery_uncertain`，只发 1 次 POST，重放只返回原任务。已结束的不确定任务不再占用并发槽位（以前 2 笔 unknown 就会让全站静默卡住），风险改由预算和熔断控制。刚回收租约的任务仍保留槽位 1 个租约周期。
7. **运维命令**（`ops/ai_maintenance.py`）：`seed-cny-real`、`grant-budget`、`real-ai-status`（只输出聚合数，不含用户 ID）。真实模式的 compose 覆盖文件已改为挂载只读的 `policy.json`。
8. **客户端**：`visionGateway.ts` 把 `real_ai_disabled`、`real_ai_kind_disabled` 归为“服务暂不可用”（未提交、不扣费、不自动重发）。识别页、营养估算、无 Diff 弹窗、食谱库和 SQLite 逻辑都没有改。

## 测试（实际数字）
- 【本地代码检查】后端 pytest **254 passed、8 skipped**（PostgreSQL 专项）；新增 `test_real_ai_continuous.py` 11 项、`test_cny_vision.py` 改写 3 项并新增 1 项；`ruff check` 通过；`ruff format --check` 只报 1 处已有问题（`0007`，不是本轮引入，未改）。
- 【本地代码检查】`npm run verify` 退出码 0：Node 815（813 通过 / 0 失败 / 2 跳过），Jest 36 个套件 366 项全部通过，密钥扫描 462 个文件，生产 bundle 审计通过。
- 【ECS 隔离 PostgreSQL 17.4】全新容器、`--internal` 网络（无外网）：**262 passed、0 skipped**。
- 【迁移演练】把香港生产库导出、恢复到隔离库后升级到 `0008`，再执行 `seed-cny-real` 和两笔演练额度：旧 CNY 账户的数值、64 条账本和 unknown 预留都不变；对 `ai_budget_grants` 执行 UPDATE 和对 `cost_ledger` 执行 DELETE 都被触发器拒绝。
- 【生产部署（Mock）】升级前备份放在 `/var/backups/qingshi-hk-realai-202611190010/`（`pre-0008.dump`，SHA-256 `fbbccce3…`，另有旧代码包）。生产库已升级到 `0008`，`/health/ready` 返回 `provider: mock`，worker 日志没有错误。
- 【Android 真机 HTTPS + Mock 联调】测试包 `com.aihealth.mvp.gatewaytest` 0.3.28 (44)，APK SHA-256 `9273a6a9…d2a9`，用 `adb install -r` 覆盖安装。相册识别合成餐图得到“水饺 约 480 kcal”，没有出现 Diff 弹窗；AI 食谱推荐拿到 Mock 回复；强制停止再重开 App 后，记录仍在 SQLite 中（截图见 `evidence/hk-real-ai-enablement/01–03`）。服务端新增 1 条 recognition 和 1 条 recipe，各 1 次 attempt，均已按 synthetic 结算。正式包 `com.aihealth.mvp` 仍是 0.3.22，lastUpdateTime 2026-11-12 22:23:31，没有变化。
- 【真实 DeepSeek】0 次。

## 普通用户能否登录后直接用真实 AI
按下文切换配置后，测试包能用：登录、联网，并且当日额度和全站月额度都够时，识别和食谱推荐会直接走真实模型。仍有以下阻断：
1. 你还没批准小额真实探针和配置切换（见下）。
2. 正式包 `com.aihealth.mvp` 仍是 BYOK，需要由你决定发布，并重新出正式包。
3. 香港 IP 证书在 2026-11-25 11:34（台北时间）到期，自动续期还没验证。
4. 香港栈的 `ENVIRONMENT` 标签仍是 `test`（`production` 被 M1 校验拒绝），这是命名问题，不影响功能；全站月额度需要每月审核，策略文件至少每 31 天续一次。
5. 历史 ¥2.20 unknown 仍需凭供应商逐笔账单对账，它不再阻塞新额度。北京旧服务还没下线。

## 真实探针计划（需你授权，本轮未执行）
- **次数**：共 5 次，识别 3 次（合成餐图 2 次、带文字补充 1 次），食谱推荐 2 次，只用测试包和测试账号，按顺序发送。
- **费用**：每次预留 ¥2.20；全站额度一次性审核 **¥11.00（=5×2.20）**，即使 5 次全部 unknown 也发不出第 6 次；用户日额度 ¥3.00。按上次实测（约 ¥0.0025/次）估算，实际扣费约 ¥0.02，供应商账户余额（约 ¥4.68）是最终上限。
- **需要切换的配置**：
  1. `stop-dispatch`；
  2. 写入 `private-state/deepseek-state/policy.json`（uid 10001，0600，kinds 两项，有效期 ≤ 31 天）；
  3. 用 `compose.yaml + ops/hk/compose.yaml + ops/hk/compose.deepseek.yaml` 重建 api 和 worker；
  4. 执行 `seed-cny-real --confirm-reviewed`；
  5. 执行 `grant-budget`：global 2026-11 ¥11（理由 `new_allocation_after_unknown`），`user_daily_default` ¥3；
  6. `resume-reviewed --confirm-reviewed`。
- **回滚**：`stop-dispatch` → 不带 deepseek 覆盖文件重建 → `select-mock --confirm-reviewed` → `resume-reviewed` → 删除或让 `policy.json` 过期。账本和额度记录全部保留。

## 本轮修改的文件
`backend/app/{ai_admin.py,budget_policy.py(新),config.py,db.py,queue.py,real_vision_gate.py}`、`backend/migrations/versions/0008_real_ai_budget_grants.py`（新）、`backend/ops/{ai_maintenance.py,hk/compose.deepseek.yaml}`、`backend/tests/{test_cny_vision.py,test_provider_safety.py,test_real_ai_continuous.py(新)}`、`health-ai-app/src/application/accounts/visionGateway.ts`、`health-ai-app/__tests__/managed-ai-access.test.ts`，以及本报告和 `evidence/hk-real-ai-enablement/`。
