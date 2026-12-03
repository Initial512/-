# central-meal-v2 独立呈菜复测

实测工作树为 `codex/vision-prompt-ab`，起点为 `88635bc331afbf50758fc653a68844dea89d89c9`。三图复测只调整了 `backend/prompts/central-meal-v2.txt`。单道成菜在 `meal_name` 命名，`dishes` 使用空数组。多道菜即使共用餐盘，也按是否各自成一份列出。`analysis` 继续用一句中文描述可见主餐，省略餐具。[提示词差异](evidence/prompt.patch) · [实际送出的系统提示词](inputs/food-system.txt)

声明支持 v2 的客户端一次识图收取一份 JSON，由 `recognitionFromRow(record)?.central_meal` 读取 `dishes` 和 `analysis`。两字段跟随同一有效来源保存、同步及失效。旧客户端继续收到 `food_items`，旧 v1 记录沿用原契约。

## 逐图验收

2026-12-03 17:16:25 至 17:16:30（北京时间），在隔离环境逐张发送 3 次，各一次。上轮和本轮各 3 条回包均为 HTTP 200、`finish_reason=stop`，通过现行客户端 `parseProviderFoodRecognition` 校验。本轮无失败或补发。对照冻结图片逐图复核后，内容达标由 1/3 升至 3/3。[逐请求计时、判定和校验](evidence/comparison.json) · [本轮原始日志](evidence/journal.jsonl)

| 样本 | 上轮 `dishes` | 本轮 `dishes` | 本轮图片与分析核对 | Provider 耗时上轮 → 本轮（差值） |
| --- | --- | --- | --- | ---: |
| CN-015 | 面条、牛肉片、葱花 | `[]` | 一碗牛肉面。分析描述碗中可见的面条、牛肉片和葱花，省略白勺 | 1,440.4 → 1,256.3 ms（−184.1 ms） |
| CN-027 | 牛肉、花生米 | `[]` | 红油牛肉片。分析描述花生米和白芝麻撒在肉片上，两者均未单列 | 1,510.3 → 1,364.2 ms（−146.1 ms） |
| HD-009 | 香肠、茄汁焗豆、炸薯条 | 茄汁豆、薯条、香肠 | 虽在同一盘，仍各列一项。分析描述三项在盘中摆放，省略刀叉 | 1,266.3 → 1,150.8 ms（−115.4 ms） |

计时从开始发出 HTTPS POST 到完整响应体读完，沿用上轮 transport 和计时实现。差值使用未舍入的原始数值计算。三张较上轮更快，均为单次观测。[上轮离线回放](evidence/prior-validation.json)

- CN-015。[冻结 JPEG](inputs/CN-015/upload.jpg) · [上轮 Provider 原始 JSON](previous/CN-015-provider.json) · [本轮 Provider 原始 JSON](revised/CN-015-provider.json) · [上轮模型 JSON](previous/CN-015-content.json) · [本轮模型 JSON](revised/CN-015-content.json)
- CN-027。[冻结 JPEG](inputs/CN-027/upload.jpg) · [上轮 Provider 原始 JSON](previous/CN-027-provider.json) · [本轮 Provider 原始 JSON](revised/CN-027-provider.json) · [上轮模型 JSON](previous/CN-027-content.json) · [本轮模型 JSON](revised/CN-027-content.json)
- HD-009。[冻结 JPEG](inputs/HD-009/upload.jpg) · [上轮 Provider 原始 JSON](previous/HD-009-provider.json) · [本轮 Provider 原始 JSON](revised/HD-009-provider.json) · [上轮模型 JSON](previous/HD-009-content.json) · [本轮模型 JSON](revised/HD-009-content.json)

## 离线回归

先按现行客户端校验器回放上轮实际响应。三条结构均有效。CN-015 仍拆分面条、牛肉片和葱花，CN-027 仍把花生米列为菜，HD-009 保留三个独立菜品且省略刀叉。该回放在发出真实请求之前完成。[上轮回放](evidence/prior-validation.json)

首次复测的客户端 20 条识图回归通过。当时仓库 Worker 用例仍固定上轮 SHA-256，产生 1 条旧摘要断言失败。临时测试副本使用新摘要后通过。[客户端日志](evidence/client-contract.log) · [旧摘要失败日志](evidence/backend-original-pin.log) · [临时新摘要日志](evidence/backend-new-pin.log)

仓库更新固定摘要后，从工作树根目录运行原用例，17 条全部通过。提交前再用同一命令复跑 17 条。覆盖新旧契约、两向截断、历史 A/B、0021 同库排空回退，以及实际提示词摘要和单次派发。[实际命令](evidence/backend-repository-17.command.sh) · [修正后完整日志](evidence/backend-repository-17.log) · [提交前完整日志](evidence/backend-precommit-17.log)

普通 Node 与禁用异步上下文模式各通过 20 条 SQLite 同步回归和 163 条客户端关联测试。额外的 JPEG 与队列回归通过 126 条，12 条在本地环境跳过。[同步普通模式](evidence/sync-precommit-node.log) · [同步禁用模式](evidence/sync-precommit-fallback.log) · [客户端普通模式](evidence/client-precommit-node.log) · [客户端禁用模式](evidence/client-precommit-fallback.log) · [JPEG 与队列](evidence/backend-jpeg-queue-precommit.log)

## 隔离预检与请求指纹

冻结 JPEG 按样本逐一核对尺寸及 SHA-256，每条去掉 system 内容的请求体 SHA-256 与上轮实际发送一致。两轮均使用 `deepseek-flash`、禁用 thinking、`max_tokens=2048`、非流式 JSON、60 秒超时。实际 system UTF-8 SHA-256 逐请求留在日志。上轮三条均为 `0ecf6394c725361da3cec5464eae98f868b95617c114dca5cfdb4998a7dec862`，本轮三条均为 `065f7f3537604fbd7efa04560ab655e4597397c4c28576d4ee53bbe25fd36ed4`。[JPEG 来源与许可](inputs/frozen-manifest.json) · [请求计划](plan.json) · [远端日志摘要](evidence/server-journal-sha256.txt)

开始前核对专用 DeepSeek 账户可用，余额 ¥3.79，实验 3 个名额未使用。按单图 8,192 规划输入 token 和 2,048 最大输出 token，使用峰时价估计 ¥0.098304。沿用 ¥2.20 单次预留和 ¥6.60 总预留上限，逐次复核余额后发送。按本轮实际返回的 token 和峰时价估算 ¥0.00771096，未结算预留为 ¥0，余额接口收尾仍为 ¥3.79。独立应用队列保持 `administrator_stop`，入队、派发尝试和额度消耗计数前后各为 58。[隔离预检](evidence/isolated-preflight.log) · [收尾快照](evidence/isolated-live.log) · [DeepSeek 定价](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)

## 复核命令

从候选工作树根目录离线执行。以下命令重建冻结请求摘要、重放新旧原始响应并复算结构校验和耗时。复算读取上一轮的实际请求日志和原始回包，相关参考文件随交付归档。[参考文件校验](evidence/replay-dependencies.sha256) · [隔离脚本](isolated.sh) · [运行器](retest.py)

```sh
set -e
set -o pipefail
parent=health-ai-app/artifacts/vision-ab-live-food100-2026-12-02
archive="$parent/central-meal-v2-independent-dishes-2026-12-03"
prior="$parent/central-meal-v2-focused-retest-2026-12-03"
reference="$parent/central-meal-v2-2026-12-03"
backend_python=/Users/initial512/Desktop/AI健康APP/backend/.venv/bin/python
guard=./health-ai-app/__tests__/helpers/externalNetworkGuard.cjs
export PYTHONPATH="$PWD/backend:$PWD/backend/tests" PYTHONDONTWRITEBYTECODE=1

"$backend_python" "$archive/retest.py" plan --reference "$reference" --prior "$prior" | cmp - "$archive/plan.json"
node --import "$guard" --disable-warning=MODULE_TYPELESS_PACKAGE_JSON "$archive/summarize.mjs" --prior-only | cmp - "$archive/evidence/prior-validation.json"
node --import "$guard" --disable-warning=MODULE_TYPELESS_PACKAGE_JSON "$archive/summarize.mjs" | cmp - "$archive/evidence/comparison.json"
node --import "$guard" --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
  health-ai-app/__tests__/central-meal-recognition.test.ts health-ai-app/__tests__/recognition-contract.test.ts
/bin/bash "$archive/evidence/backend-repository-17.command.sh"
shasum -a 256 -c "$archive/evidence/replay-dependencies.sha256"
git diff --check
(cd "$archive" && shasum -a 256 -c SHA256SUMS)
```
