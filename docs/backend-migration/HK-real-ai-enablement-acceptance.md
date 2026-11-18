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

## 第 1 次真实探针：Android 相册餐食识别（2026-11-19，台北时间）
证据等级：【Android 真机 HTTPS】+【真实 DeepSeek】。所有者明确批准且仅批准 1 次识别（预留 ¥2.20，使用当前服务器 Key 指纹 `cf099823`，所有者知悉该 Key 曾暴露仍同意使用）。食谱推荐本轮未开放。

- **账号**：测试包 `com.aihealth.mvp.gatewaytest` 0.3.28 (44)，「我的」页邮箱与服务器 `users` 记录一致 → user_id `48d7e8eb-…e782`。正式包 `com.aihealth.mvp` 0.3.22、lastUpdateTime 2026-11-12 22:23:31，未改动。
- **切换（按 `backend/ops/hk/real-probe-runbook.md`）**：02:15 `stop-dispatch` → 写 `policy.json`（kinds 仅 `recognition`，reviewed_by `Garwth`，review_ref `owner:20261119-call1-user-approved-first-real-probe`，0600 / uid 10001，2026-11-20 02:15:49 失效）→ 带 `compose.deepseek.yaml` 重建 api/worker → `seed-cny-real` → 全站 2026-11 ¥4.40、测试账号 2026-11-19 ¥4.40、识别发送次数 1（均 reviewer Garwth）→ `real-ai-status` 核对 global 4.4e9/0/0、send_limits recognition 1/0、legacy 两账户与 unknown=1 不变 → 02:19:38 `resume-reviewed`。
- **调用**：02:19:52 在相册选择合成餐图（`Qingshiji-HK-Synthetic.jpg`）点按 1 次。请求 `9aada8e4-…440b`，recognition，prompt `food-portion-v8`，attempt 共 **1** 次（02:19:53 → 02:19:58），状态 `succeeded / sent`，无错误码，未重试。
- **暂停**：02:20:15 确认 succeeded，02:20:24 `stop-dispatch`，状态 `dispatch_enabled=false, reason=administrator_stop`。按要求**未恢复 Mock**：`/health/ready` 仍为 `provider: deepseek`，策略文件保留至自然过期，识别发送次数已用尽（1/1），食谱未列入策略。
- **识别结果（真机）**：「白粥、清炒绿叶菜、煎豆腐块」，约 **203 kcal**（白粥约 280 g 112 kcal；清炒绿叶菜约 60 g 36 kcal；煎豆腐块约 45 g 55 kcal），蛋白质 8.5 g / 脂肪 6.5 g / 碳水 28.5 g。原加载页 →「识别结果」页，未出现 Diff 弹窗；餐次保持默认「加餐」后「完成记录」；强制停止并重开 App，首页饮食记录仍显示该餐 203 kcal（SQLite 持久化）。上次真实识别把米饭误判为煎蛋，这次识别为白粥。
- **用量与费用**：prompt 2595 tokens（缓存命中 2432、未命中 163），completion 504，总计 3099。按价目 `dsflash-doc-20261118-cny-nano-peak-v1` 结算 **¥0.00445528**（4,455,280 nano-CNY）。
- **账本**：本请求 6 条 `cost_ledger`（global 与用户日账户各 reserve ¥2.20 → settle ¥0.00445528 → release ¥2.19554472），预留状态 `settled`。`cny:global:2026-11` 与 `cny:user:48d7e8eb…:2026-11-19` 均为 limit 4.4e9 / reserved 0 / spent 4,455,280。账本总数 82 → 88；除本请求外的旧账本 md5 前后一致（`f6a04b8b…`），legacy `cny:global`、`cny:user:6c5f…` 仍各预留 ¥2.20，历史 unknown 预留 `435e7b79-…` 未改动。
- **发送次数**：`ai_send_limits` recognition 1/1，`ai_send_consumptions` 1 条。
- **供应商余额（免费 `GET /user/balance`）**：调用前 ¥4.68（02:12:59），调用后 ¥4.68（02:20:49）；本次费用小于余额显示精度（0.01），供应商侧扣费可能有延迟。
- **异常停机**：未触发（无 401/402、usage 未超预留、无 unknown）；worker 日志无 error/traceback，api 无 5xx。
- **证书**：仍为 Let's Encrypt，notAfter 2026-11-25 11:34:47（台北时间），由宿主机 Caddy 进程负责续期，续期尚未实测。
- **证据**：`evidence/hk-real-ai-probe1/01–04`（合成图，无隐私信息）。
- **全程真实上游请求：1 次。**

### 保持真实 AI 持续开启的条件（需所有者另行批准，未执行）
1. Key：撤销已暴露的 `721cac4d` 与 `cf099823`，换新 Key 并由所有者本人写入服务器；清理本机会话记录中的明文。
2. 食谱推荐单独完成 1 次真实探针（runbook 第 2 次）。
3. 长期策略：policy.json kinds 两项、有效期 ≤ 31 天按期续审；全站月额度与 `user_daily_default` 经审核设定；发送次数改为面向普通用户的持续额度（`continuous_allocation`），否则用完即 503。
4. 供应商余额充足且不开自动充值；设定余额告警，余额是最后兜底。
5. 证书续期实测（预计 11-22 前后），确认 Caddy 能自动续上。
6. 正式包仍是 BYOK，需要所有者决定发布托管版正式包。
