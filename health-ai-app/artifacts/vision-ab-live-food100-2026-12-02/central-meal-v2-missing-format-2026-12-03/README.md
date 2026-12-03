# 饺子回包漏 format 的离线回归

候选工作树为 `codex/vision-prompt-ab`。初次离线复现基于 `088b9c05b5de2e4e823130a89a4d965fc220c5f0`，独立提交基于 `00623a44c1bebb6ac384cfa34b4fd9f1ef4f4c48`。Worker 只在入队时已锁定 `central-meal-v2`、结束原因为 `stop`、正文能解析为完整对象且其余字段通过 v2 校验时，为交给客户端的结果补上缺失的 `format`。历史原始正文由 HTTPS 替身原样回放，外层回包和用量由离线夹具提供。真实 Provider 请求为 0。[原始正文夹具](../../../../backend/tests/fixtures/central-meal-v2-dumplings-round3.json)

## 复现与回归

| 用例 | 轮询结果 | 客户端 SQLite |
| --- | --- | --- |
| 修前，饺子第 3 次原文 | `failed`、`response_parse`、`result: null` | 0 笔 |
| 修后，同一原文 | `succeeded`，交付内容补有 `format: central-meal-v2` | 1 笔，单餐与当天汇总各为 420 kcal |
| 显式错格式或 `null` | `failed`、`response_parse`、`result: null` | 0 笔 |
| 实际截断或完整正文带 `finish_reason=length` | `failed`、`response_parse`、`result: null` | 0 笔 |
| 缺必填营养、菜品字段非法或宏量与热量不一致 | `failed`、`response_parse`、`result: null` | 0 笔 |
| 旧端正常 `food_items` | `succeeded` | 原有格式正常入账 |
| 旧端收到未标记的 v2 对象 | `failed`、`response_parse`、`result: null` | 0 笔 |

主链路使用本地 ASGI、实际 Worker、结果轮询和客户端文件型 SQLite。测试再次提交同一操作 ID 并重复轮询，结果及业务请求 ID 一致，HTTPS 替身仍只收到一次派发。成功和失败用例均打开服务端诊断记录核对原始 Provider 外层对象和正文。修后交付内容多一个 `format`，服务端保存的饺子原始正文仍无该字段。[修前完整日志](evidence/before.log) · [逐操作证据](evidence/result.json)

普通 Node 和 `QINGSHI_DISABLE_NODE_ASYNC_CONTEXT=1` 各通过 50 条后端与同步回归、21 条客户端回归。旧端契约、v2 正常响应和 0021 同库排空回退均在内。[普通 Node 完整日志](evidence/replay-node.log) · [禁用异步上下文完整日志](evidence/replay-fallback.log)

## 实际复跑命令

从候选工作树根目录执行。本轮使用 Node `v24.22.1` 和 Python `3.12.16`。

```bash
archive=health-ai-app/artifacts/vision-ab-live-food100-2026-12-02/central-meal-v2-missing-format-2026-12-03
bash "$archive/replay.sh" node
bash "$archive/replay.sh" fallback
shasum -a 256 -c "$archive/evidence/source-sha256.txt"
(cd "$archive" && shasum -a 256 -c SHA256SUMS)
git diff --check
```

修前使用以下命令单跑正控。在尚未实现 Worker 补字段时，该用例在 `terminal["state"]` 的断言复现失败。

```bash
unset QINGSHI_AUTH_TEST_DATABASE QINGSHI_DISABLE_NODE_ASYNC_CONTEXT PYTEST_ADDOPTS
export PYTHONPATH="$PWD/backend:$PWD/backend/tests" PYTHONDONTWRITEBYTECODE=1
"/Users/initial512/Desktop/AI健康APP/backend/.venv/bin/python" -m pytest -p no:cacheprovider -q -s --tb=short \
  'backend/tests/test_recognition_response_contract.py::test_managed_recognition_clients_submit_poll_and_write_nutrition[v2-recovered-dumplings]'
```
