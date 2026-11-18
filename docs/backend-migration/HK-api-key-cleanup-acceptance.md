# 香港服务：清理个人 DeepSeek Key 依赖验收（2026-11-18，台北时间）

证据等级标签：【本地代码检查】【Mock 联调】【Android 真机 HTTPS】【真实 DeepSeek】。本轮真实 DeepSeek 请求 **0 次**；ECS 保持 `PROVIDER=mock`、`ALLOW_REAL_AI=false`，未改动任何服务端配置。

## 结论
在独立测试包 `com.aihealth.mvp.gatewaytest`（托管模式）中，AI 识别和 AI 食谱推荐只要求登录和联网，不读取、不要求个人 Key，也不再出现 Key 引导；所有 AI 请求都走香港 ECS（`https://47.76.54.27`）。正式包 `com.aihealth.mvp` 没有改动，仍是 BYOK（用户自带 Key）构建，是否切到香港属于发布决定，见“阻塞项”。

## 七个问题
1. **旧 Key 依赖是否清理**：托管模式下已清理【本地代码检查+Android 真机 HTTPS】。启动时不再读个人 Key（`startupQueries`）；识别、相册、多照片、补充照片、重新识别统一由 `jobRunner` 走 `visionGateway`；直连 DeepSeek 的传输层对 gatewaytest 包是拦截的（测试中直连调用 0 次）。BYOK 代码（AiKeyScreen、apiKeyStore、api.deepseek.com 配置）仍随包保留，只供正式 BYOK 构建使用；托管模式下没有入口（`aiKey` 路由渲染的是欢迎页）。旧版本存在 SecureStore 里的个人 Key 在托管模式下不读取，也没有删除。
2. **是否有按钮因没有本地 Key 而不可点**：没有。托管模式下“开始识别”、重新识别、食谱 AI 发送只看登录状态；未登录时按钮显示为“登录轻食记”【Android 真机 HTTPS，截图 03–06】。
3. **AI 入口是否统一经香港 ECS**：是。识别走 `POST /v1/ai/recognitions`，食谱走 `/v1/ai/recipe-recommendations`，都带 operation_id 和 Idempotency-Key；结果丢失时只查 `GET /v1/ai/operations/{id}`。真机上做了一次相册识别、一次食谱推荐，服务端各新增 1 条 mock 记录（23:36:14 recognition、23:37:56 recipe）；离线发送没有产生服务端记录【Android 真机 HTTPS + Mock 联调】。
4. **登录、刷新、网络、额度怎么处理**：
   - 未登录或会话失效：提示“登录后可使用 AI 识别 / AI 食谱推荐”，照片标为“已保存 · 等待登录”，不会发送【真机】。token 刷新沿用原有机制。
   - 没有网络：提示“当前没有网络，请求没有发出，也没有产生费用”，食谱回退到离线缓存【真机，截图 10】。
   - 401/403 → 重新登录；429 budget_exhausted → “额度不足，本次未提交”；429 其他 → “提交太频繁”；明确的 503 code（dispatch_disabled、price/budget_unconfigured、real_vision_* 等）→ “服务暂不可用，请稍后重试”；400/409/413/422 → “服务器未接受”。这些都判定为“未提交”，记成 failed_final，不会自动重发，手动重试时沿用同一个 operation【本地代码检查，Node 测试】。
   - 超时、502、没有 code 等无法确定的情况：只按 operation 查询，不会第二次 POST【本地代码检查，Node 测试】。
   - 额度不足和 503 没有在真机上复现，因为复现需要改服务端状态。
5. **识别和食谱推荐的原有行为是否保留**：保留。相册识别的结果为“水饺 约 480 kcal”（Mock），营养数据在本地计算并写入 SQLite，重启 App 后记录仍在；食谱 AI 正常返回 Mock 回复，搜索和浏览不受影响；加载页、无 Diff 弹窗、名称/份量修正的代码没有改动【真机 + 本地测试】。
6. **还没接通真实 Provider 的功能**：识别和食谱推荐目前都由服务端 Mock 返回，没有连续可用的真实 AI。服务端的真实模式只能单用户、单类型、单次使用，需要 ≤1h 的审批文件，每次预留 ¥2.20，并且拒绝 `environment=production`。另外，CNY 预算（global 和用户各 ¥2.20）已被一次结果未知的请求全额预留，在对账前任何真实请求都会返回 429 budget_exhausted【只读查询】。
7. **是否影响账号、SQLite、照片、食谱数据**：没有影响。旧测试账号的数据保留（3 餐，1205 kcal）；新注册账号选择“建立全新空数据集”，看到的是 0 条记录（账号隔离有效）；退出登录时提示本机记录会保留。没有清除 App 数据，也没有卸载；正式包仍是 0.3.22，lastUpdateTime 2026-11-12 22:23:31 没变【真机】。

## 修改文件（health-ai-app/，均未提交）
`App.tsx`、`src/app/overlays/CameraOverlay.tsx`、`src/application/{accounts/api.ts,accounts/visionGateway.ts,deps.ts,jobRunner.ts,recipeAssistant.ts,startupQueries.ts,submitPhoto.ts}`、`src/features/meals/{MealCameraScreen.tsx,MealResultScreen.tsx,presentation.ts}`、`src/features/recipes/{RecipeAssistantDock.tsx,RecipeDetailScreen.tsx,RecipeStack.tsx,RecipesScreen.tsx,assistantCopy.ts,useRecipeResource.ts}`、`src/infrastructure/persistence/mealRepository.ts`；新增 `__tests__/managed-ai-access.test.ts`（9 个测试）。其中 `features/recipes/*` 和 `deps.ts` 改为通过 application 层导入类型，修复了基线就存在的 architecture audit 失败。

## 测试
- `npm run verify`：退出码 0。typecheck、eslint、架构审计通过；Node 815 个（813 pass、0 fail、2 skip）；Jest 36 suites / 366 tests 全部通过；scan:secrets 扫描 462 个文件，未发现疑似 Key；生产 bundle 审计通过。
- 后端（代码未改）：pytest 242 passed、8 skipped（只能在 PG 上跑的用例）；`ruff check` 通过；`ruff format --check` 报 1 个已有问题（`migrations/versions/0007_password_registration.py`，来自 d1990f0，未改动）。
- 真机：APK 包名 gatewaytest，版本 0.3.28 (44)，SHA-256 `59e90913…a87a9e`，用 `adb install -r` 安装。截图在 `evidence/hk-api-key-cleanup/01–11`，照片区域已打码。

## 剩余阻塞项
1. 正式包仍是 BYOK，切到香港托管需要发布决定和正式构建。
2. 服务端没有连续可用的真实 AI：审批机制只允许单次，production 环境被拒，CNY 预算已全额预留，需要先对账，并且需要人工配置每个用户的 CNY 预算。
3. HK 使用的 Let's Encrypt IP 证书 2026-11-25 11:34:47（台北）到期，自动续期还没验证。
4. 北京旧服务还没退役。
5. “清除数据只保留 DeepSeek Key”规则只适用于 BYOK 构建；托管模式下没有清除数据入口，账号凭据不受影响。
