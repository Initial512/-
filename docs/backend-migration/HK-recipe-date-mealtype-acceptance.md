# 轻食记：AI 食谱推荐真实验证准备、首页凌晨日期、餐次误触（2026-11-19，台北时间）

证据等级：【本地代码检查】【Mock 联调】【Android 真机 HTTPS】【真实 DeepSeek】。本轮真实 DeepSeek 模型请求 **0 次，¥0**。香港生产仍为 `provider=deepseek`、派发 `administrator_stop`，本轮未恢复派发、未改策略文件、未加任何额度或发送次数；历史账本 88 条、unknown 1 笔未动。

## 结论
| 项 | 结论 |
|---|---|
| 首页 11-19 凌晨显示 11-18 | **不是计算错误**，是 PRD v3.4 §349「初始统计日边界：本地 04:00」的既定规则（`computeStatisticsDate`，SCREEN_SPEC 同）。问题在于页面没说明，看起来像错。已在首页加一句提示，规则不变 |
| 餐次误触「晚餐」 | 已修复：餐次只在页面静止时的原地点按才改变；滚动中、惯性刚停 300 ms 内、按住期间页面滚过、手指滑开超过 10 dp 都不改 |
| 食谱 Mock 链路 | ECS 隔离库端到端通过；真机在派发暂停态得到「服务暂时不可用」且服务端零新增 |
| 真实食谱推荐 | 11-19 20:54 经所有者批准执行 1 次：**成功**，¥0.00217，派发已停（见末节「第 2 次真实调用结果」） |

## 任务 2：首页日期
- **原因**：首页「今天」= 统计日 `computeStatisticsDate(now, 设备偏移, 04:00)`。02:19（台北，设备时区 Asia/Shanghai，UTC+8）减 4 小时仍是 11-18，因此首页、周条和保存的 `statistics_date` 都是 11-18。时区处理正确（显式偏移 +480，非 UTC 日期）；跨过 04:00 的刷新已存在（30 秒心跳 + 回前台刷新）。
- **餐次日期保存**：11-19 凌晨的 00:22、02:19、02:48 三餐在真机都归入 11-18 统计日，与 23:36 那餐同列；`captured_at_utc` 保存真实时刻、`local_tz_offset_min=480`。符合规则，未改。补记规则（最早为档案创建日、至少回看 7 天、不能选未来）未改。
- **修复**：本地 00:00–03:59 且首页正在看「今天」时，标题下显示「凌晨 4 点前的记录仍算在这一天」；白天或浏览历史日期时不显示。心跳同时跟踪自然日，0 点和 4 点都会自动切换提示。没有改日界规则、统计、保存或历史归属。
- **真机**：03:18 首页显示「今天 11月18日 周三」+ 提示（`evidence/hk-recipe-date-mealtype/01`）。04:00 之后的切换没有在真机上等，靠自动化测试覆盖（下同）。

## 任务 3：餐次选择
- **原因**：`MealTypeChips` 用的是 `onPress`（没有用 `onPressIn`），但 Android 上手指在选项范围内小幅拖动、或在惯性滚动中按下让页面停住时，`Pressable` 仍会触发点按。识别结果页的餐次行紧挨在「完成记录」上方，滚动时手指很容易落在上面。
- **修复**：新增 `scrollTapGuard.ts`。结果页外层 `ScrollView` 记录拖动和惯性的开始/结束；餐次按钮记录按下坐标和时间，只有「按下时页面不在滚动、离上次滚动结束超过 300 ms、抬起时手指和按钮相对位置移动都不超过 10 dp」才算选择。没有按下坐标的点按（无障碍、程序化）照常生效。样式、选项、默认餐次和保存逻辑都不变。修改餐次弹窗用的是同一组件，也有移动判断。
- **真机**（`gatewaytest`，02:19 那餐详情 →「修改餐次」弹窗，没有保存）：从「晚餐」上滑 200 px → 仍是「加餐」；在「晚餐」按钮内横向拖动 72 px（旧代码会选中）→ 仍是「加餐」；原地点按「晚餐」→ 选中。随后点回「加餐」并关闭弹窗，没有保存，记录未变。识别结果页的滚动守卫需要新的识别结果才能出现，生产派发暂停，所以只有 Jest 覆盖。

## 任务 1：AI 食谱推荐
**代码核对【本地代码检查】**：客户端经 `visionGateway.ts` 调用 `POST /v1/ai/recipe-recommendations`（consent `recipe-send-v2`、带 catalog_version）。服务端会依次检查策略文件 kinds 是否含 `recipe`、`recipe` 发送次数、全站和用户日 CNY 额度、每次预留 ¥2.20；Provider 固定 `max_tokens=700`、`response_format=json_object`、thinking 关闭。客户端把 `real_ai_kind_disabled`、`real_vision_slot_unavailable` 归为“服务暂不可用”，`budget_exhausted` 归为额度不足，不确定状态只查原任务、不重发。

**ECS 隔离联调【Mock 联调】**：用全新 PostgreSQL 17.4 和 `--internal` 网络（无外网），`api.deepseek.com` 指向 127.0.0.1，镜像为生产同版本代码（与本地 HEAD 的 app/migrations/prompts 校验和一致）；Key 是合成假值。
- pytest（隔离 PG）：**280 passed**。
- Mock：创建 202 → worker → `succeeded`，attempt 1；同一 operation_id 重放返回同一任务、不再发送；他人读取 404；未登录 401。
- 真实模式（离线）：kinds 仅 recognition → 503 `real_ai_kind_disabled`；kinds 为 recipe 但没有发送次数 → 503 `real_vision_slot_unavailable`；给 1 次后 202，预留 ¥2.20；第 2 次 → 503；worker 连接被拒 → `delivery_uncertain`，attempt 1，发送计数 1/1，重放不重发，worker 再跑也不发。
- 注意：连接被拒也会被保守记为“不确定”，¥2.20 预留不会自动释放。
- 脚本：`evidence/hk-recipe-date-mealtype/recipe_e2e.py`。隔离库容器已停，数据卷保留（`qingshi-recipecheck-202611190308`）。

**真机【Android 真机 HTTPS】**：派发暂停态下在测试包食谱页发送 1 次 AI 推荐 → 显示「食谱推荐服务暂时不可用，请稍后重试。」（`evidence/.../02`）。服务端 `ai_requests`（recipe 4 / recognition 11）、`ai_attempts` 15、`cost_ledger` 88 前后不变。生产 Mock 端到端没有做，因为需要恢复派发。

## 测试
- `npm run verify` 退出码 0：Node **818（816 通过 / 0 失败 / 2 跳过）**，Jest **37 个套件 369 项全部通过**，密钥扫描 465 个文件，生产 bundle 审计通过。新增 `day-cutoff-and-tap-guard.test.ts`（3 项）和 `meal-type-scroll-guard.test.tsx`（3 项）。
- 后端没有改：本地 pytest 268 passed / 12 skipped，`ruff check` 通过；ECS 隔离 PG 280 passed。
- 测试包：`com.aihealth.mvp.gatewaytest` 0.3.28 (44)，APK SHA-256 `d2c9c176…a859`，用 `adb install -r` 覆盖安装，数据保留（11-18 仍 4 餐、1163 kcal）。正式包 `com.aihealth.mvp` 0.3.22，lastUpdateTime 2026-11-12 22:23:31，没有改动。

## 其他发现
- 真机 11-18 统计日有一条 02:48 的「识别未完成 · 照片已保留」（不是本轮创建，当时派发已暂停）。只要识别次数 1/1 用尽、策略不含 recognition，它就不会产生费用；以后持续开放识别时，它可能被正常发送一次。
- Key 现状没有变化：服务器仍用指纹 `cf099823`（03:19 用免费的 `GET /user/balance` 查过，HTTP 200）。旧 Key `721cac4d` 本轮没有复测：它不在服务器上，我也没有去会话记录里找明文。

## 本轮修改的文件
`health-ai-app/src/features/meals/{MealTypeChips.tsx,MealResultScreen.tsx,scrollTapGuard.ts(新)}`、`health-ai-app/src/features/dashboard/MoonlightHome.tsx`、`health-ai-app/src/app/{screens/AppRouter.tsx,useAppLifecycle.ts}`、`health-ai-app/__tests__/{day-cutoff-and-tap-guard.test.ts,meal-type-scroll-guard.test.tsx}`（新），以及本报告和 `evidence/hk-recipe-date-mealtype/`。

## 第 2 次真实调用：AI 食谱推荐（待授权，未执行）
- **次数**：1 次。测试包、测试账号 `48d7e8eb-…e782`，食谱页 AI 推荐发送 1 个问题；数据库只给 recipe 1 个发送名额，第 2 次在建任务前就返回 503。识别不开放。
- **预留**：每次 ¥2.20。全站 2026-11 余量 ¥4.3955（¥4.40 − ¥0.00445528）；测试账号 2026-11-19 日余量同为 ¥4.3955，台北 11-19 当天内不需要新额度；跨到 11-20 需要另外给当日 ¥2.20。
- **预计费用**：按价目 `dsflash-doc-20261118-cny-nano-peak-v1`（未命中 ¥2/百万、命中 ¥0.04/百万、输出 ¥8/百万），输入约 11,236（离线 tokenizer 数出的食谱系统 Prompt）+ 约 100 Token，输出 ≤700：缓存全未命中约 **¥0.023 + ≤¥0.0056 ≈ ¥0.03**；命中缓存时约 ¥0.006。按 M3-B.0.1 的候选文本上界（≤87,223 Token，不是绝对上界）约 ¥0.18。
- **最坏情况**：¥2.20 预留。如果结果不确定，这 ¥2.20 会一直占着，等对账再处理。
- **供应商余额**：¥4.68（2026-11-19 03:19，台北时间，免费接口），没有自动充值。
- **Key**：仍是 `cf099823`；它和 `721cac4d` 都还没撤销，所有者已知悉。
- **切换步骤**（ECS root，沿用 `backend/ops/hk/real-probe-runbook.md` 的变量）：
  1. `$CR exec -T api $M real-ai-status` 核对：dispatch stopped、recognition 1/1、unknown=1、legacy 两账户不变。
  2. `$C exec -T api $M stop-dispatch`（幂等）。
  3. 重写 `policy.json`：`kinds:["recipe"]`、`review_ref=owner:20261119-call2-recipe`、有效期 24 小时、uid 10001、0600（文件即时生效，不需要重建）。
  4. `grant-sends --confirm-reviewed --kind recipe --sends 1 --user-id 48d7e8eb-… --reviewer Garwth --reason probe --review-ref $REF`。
  5. 只有台北日期已经不是 2026-11-19 时才做：`grant-budget --scope user --period $DAY --amount-nanos 2200000000 --user-id 48d7e8eb-… --reason user_topup`。
  6. 再查 `real-ai-status`：send_limits 中 recipe 1/0。
  7. `resume-reviewed --confirm-reviewed` → 手机发送 1 次 → 核对 succeeded、attempt=1、预留按 usage 结算、计数 1/1、余额 → **立即 `stop-dispatch`**。不重试，不切回 Mock，账本保留。

## 第 2 次真实调用结果：AI 食谱推荐（2026-11-19 20:54，台北时间，所有者批准后执行）

证据等级：【Android 真机 HTTPS】【真实 DeepSeek】。**真实模型请求 1 次，¥0.00217032**；没有重发，没有切回 Mock。

- **Key**：所有者已在服务器上自行更换 DeepSeek Key（`private-state/deepseek-key/api.key`，属主 10001、0600，Worker 已重启）。新 Key 的指纹与旧的 `721cac4d`、`cf099823` 都不同，报告里不写新指纹。全程没有读取或输出 Key、Token、AUTH_PEPPER 或密码。
- **调用前复核（20:47–20:53）**：
  - 派发 `administrator_stop`。
  - 全站 2026-11 余量 ¥4.3955，测试账号 2026-11-19 日余量 ¥4.3955，两项都 ≥ ¥2.20，没有追加任何人民币额度。
  - 发送名额：recipe 原来没有，recognition 1/1 已用。
  - 账本 88 行，unknown 1 笔，legacy 两个账户（各预留 ¥2.20）。
  - 供应商余额 ¥4.68（免费 `GET /user/balance`，HTTP 200）。
- **开启**：
  - `policy.json` 只开 `kinds:["recipe"]`，`review_ref=owner:20261119-call2-recipe`，有效期到 11-20 20:53:55，属主 10001、0600。
  - `grant-sends --kind recipe --sends 1`，只给测试账号 `48d7e8eb-…e782`，grant `35602d82…`，有审计。
  - 20:54:08 执行 `resume-reviewed`，`/health/ready` 显示 provider=deepseek。
- **发送**：在测试包 `com.aihealth.mvp.gatewaytest` 的食谱页 AI 输入框里输入「推荐一份低脂晚餐」，只点了一次发送（20:54:14）。
  - 请求 `1c44e7a1…`：`recipe-recommend-v3`，`succeeded`，`delivery=sent`，attempt 1，耗时约 2 秒（20:54:15→20:54:17）。
- **停止**：20:54:54 执行 `stop-dispatch`，`dispatch_enabled=false`（`administrator_stop`）。
- **推荐内容**：
  - 开头说明：「食谱里没标热量和脂肪，只能从原料上看哪些清爽些」。模型没有编造热量，这一点符合预期。
  - 推荐 3 道，都来自本地食谱库：**凉拌鸡丝**、**蚝油生菜**、**清蒸鲈鱼**，每道都附一句理由。
- **客户端显示**：对话卡片显示正常，有用户问题气泡、说明文字和 3 张带图的食谱卡片，可以点开。
  - 截图：`evidence/hk-recipe-date-mealtype/03-real-recipe-result.jpg`。截图里只有食谱页，没有个人照片。
  - 服务端保存的结果是加密存储，校验状态 `json_valid_client_validation_required`。
- **发送次数**：recipe 1/1，`ai_send_consumptions` 只有 1 行；recognition 仍是 1/1，没有增加；没有第 2 次发送。
- **Token 与费用**（价目 `dsflash-doc-20261118-cny-nano-peak-v1`）：

  | 项目 | Token | 费用 |
  |---|---|---|
  | 输入，缓存命中 | 11,008 | ¥0.00044 |
  | 输入，未命中 | 261 | ¥0.00052 |
  | 输出 | 151 | ¥0.00121 |
  | **合计** | 11,420 | **¥0.00217032** |

  费用接近此前预估的缓存命中情况（约 ¥0.006 以内）。
- **账本**：`cost_ledger` 88 → 94，新增 6 行（global 和 user 各一组 reserve ¥2.20 / release ¥2.19782968 / settle ¥0.00217032）。
  - 预留状态 `settled`，actual 为 2170320 nanos，¥2.20 中未用的部分已全部退回。
  - 全站已用 ¥0.00445528 → ¥0.0066256，预留 0。测试账号当日数字相同。
  - unknown 仍为 1 笔，legacy 两个账户没变，没有改动或清零任何历史行。
- **供应商余额**：调用前后都是 ¥4.68（20:48 / 20:56）。本次费用低于余额显示精度。
- **最终状态**：派发停止。`ai_requests` 16 条（recipe 5 / recognition 11），attempts 16 条。
  - API 和 db healthy，Worker 运行中，日志里没有错误。
  - 策略文件在 11-20 20:53 自动失效。recipe 和 recognition 名额都已用完，即使误开派发也不会再发送。
  - 正式包 `com.aihealth.mvp` 没有动，测试包没有重装。
