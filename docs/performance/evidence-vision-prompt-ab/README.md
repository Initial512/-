# AI 识图提示词配对 A/B

2026-12-02，北京时间。A 是开工时本地 `master` 的已提交版本 `d806af0b983abe0e5fef70e409de3a3ded49d378`。B 是 `codex/vision-prompt-ab` 上修改 [识图提示词](../../../backend/prompts/bundle.json) 的提交。从候选工作树运行 `git log -1 --format=%H -- backend/prompts/bundle.json` 可取得其完整 SHA。

## 真实 Provider 与真机

真实 A/B 提交数为 A 0、B 0，已完成 0 / 30 对。仓库记录的 staging 使用 Mock。上一轮 K60 真实请求来自香港生产，测试发送额度已耗尽，记录显示派发窗口已关闭。本轮没有可用的已授权隔离环境及 60 次测试发送额度，也没有齐备的人工标注集。既往计时可参考埋点和 ID 对齐方式。

| 实测项 | A 样本数 | B 样本数 | A P50 / P95 | B P50 / P95 | B − A / 百分比 |
|---|---:|---:|---|---|---|
| Provider 耗时 | 0 | 0 | — | — | — |
| 相册确认到结果首帧 | 0 | 0 | — | — | — |

两组的真实 completionTokens、缓存命中、结束原因、JSON 完整率、超时、截断、校验失败和菜品准确率均缺样本。真实提速与退化样本无法判断。现有证据可用于候选复核，推进需等隔离实测。

## A/B 差异

| 静态项 | A | B | 差值 |
|---|---:|---:|---:|
| 系统提示词字符数 | 6,165 | 2,922 | −3,243（−52.6%） |
| 系统提示词 UTF-8 字节数 | 9,359 | 4,874 | −4,485（−47.9%） |
| 完整 JSON 示例数 | 7 | 1 | −6 |
| 同一水饺与蘸料示例的紧凑 JSON 字节数 | 948 | 809 | −139（−14.7%） |

B 合并重复的分组、份量与排除说明，要求证据字段用短语、避免重复描述，以一份完整示例保留主菜与排除项结构。保留整道菜及共享菜归属、饮料容量和标签格式、必需字段、无法可靠辨认时的 `unreliable_image` 与清晰无食物时的空结果。

按实际经过 Provider 适配器的请求体比较，遮去 `food_system` 后 A、B 每对相等。模型为 `deepseek-flash`，thinking 为 `disabled`，`max_tokens=2048`，JSON object 模式。客户端基线的最长边为 1,280 px、JPEG 质量为 0.7。离线同对使用逐字节相同的 JPEG。A/B 使用各自提示词的 SHA-256 区分，沿用 `food-portion-v8` 契约版本。

- A 提示词 SHA-256 `34e36458617b6e68450dc6e7b4498c400797ee517bb708f74a2299700291cd45`
- B 提示词 SHA-256 `88f8d3d135daa8a8c6e5169064080c1e4f16946743027221ca9d3d5e617f67f8`

## 离线回放

真实 ASGI 路由、队列、Worker 及 Provider 适配器接固定 HTTPS 回放，按 AB、BA 交替发送 8 对。每组的 8 个独立业务请求均与 Worker 日志对齐。结果用当前客户端解析器的 `requirePortion: true` 校验。

| 回放项 | A | B |
|---|---:|---:|
| 提交 / 与 Worker 对齐 | 8 / 8 | 8 / 8 |
| JSON 完整 | 4 / 8 | 4 / 8 |
| Provider 超时、截断、非法 JSON、必需字段失败 | 各 1 | 各 1 |
| 结束原因 stop / length / 无响应 | 6 / 1 / 1 | 6 / 1 / 1 |
| completionTokens / 提示词缓存命中次数 | 固定 20，7 / 7 | 固定 20，7 / 7 |

4 个通过用例覆盖普通餐食、短字段与排除项、无法可靠识别和清晰空结果。其余 4 个用例故意注入故障。离线 Worker 原始毫秒值和固定用量见 [逐请求数据](raw/offline-requests.json)，可复算 [汇总](raw/offline-summary.json)。Jest 单独走相册入口到结果首帧的埋点，回放请求没有真机首帧。固定响应及本机计时仅用于契约回归。

历史 wire golden 和一次性探针测试按原 manifest 在原始提示词上复跑。用候选提示词运行历史探针的回归验证了 manifest 不匹配时零次发送。旧 `backend/scripts/compatibility.mjs` 在 A、B 都引用了已删除的客户端请求构建文件，当前解析器和 11 个已存预期输出已直接校验。

## 样图与标注

| 图像 | 来源和标注 | 归档 JPEG SHA-256 |
|---|---|---|
| 1,198 × 1,091 实拍 | Kaap bij Sneeuw，CC0 1.0。作者标注「番茄炒鸡蛋」，等价别名「西红柿炒鸡蛋」。归档采用先前留存的无 EXIF JPEG。[照片来源](https://commons.wikimedia.org/wiki/File:Tomato_with_egg.jpg) · [归档图](../../../backend/tests/fixtures/tomato-with-egg.jpg) | `6d70bc891bbb86674150cc44f9d24a9554055d4682084355e7e131a0b2ff62fd` |
| 512 × 512 合成图 | 仓库 M3-B.1 合成餐食图。原离线标注是米饭、西兰花、豆腐。此处作为传输载荷，配水饺与蘸料固定结构响应。[合成图](../../../backend/ops/m3b1/synthetic-meal.jpg) · [原标注](../../../health-ai-app/__tests__/meal-image-benchmark.test.ts) | `77cba7b71ddc190be16a27ddca5476b33a3e7bc29ac70901914c9a2f0dccf19d` |
| 2 × 2 空白图 | `backend/tests/test_api.py` 的 `payload()` 用 Pillow 生成。用作空结果和故障注入载荷。[生成代码](../../../backend/tests/test_api.py) | `6d053101a77e290068b1434d7727441918e261c70f1b4e25e787ab388e16ff33` |

离线可用的人工作品标签只覆盖上述一张单菜实拍。多菜与弱光实拍需在测量前纳入同一个有标注的 30 照片清单。

## 复跑

先按仓库说明准备后端开发依赖、Node 24 和客户端依赖。在候选根目录运行以下命令。SQLite 后端回归和客户端测试使用本地替身。

```sh
evidence_dir=docs/performance/evidence-vision-prompt-ab
trial_dir=$(mktemp -d)
(
  cd backend
  env -u QINGSHI_AUTH_TEST_DATABASE uv run pytest -q -ra
  env -u QINGSHI_AUTH_TEST_DATABASE uv run pytest -q --basetemp "$trial_dir/pytest" tests/test_recognition_prompt_ab.py
)
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON "$evidence_dir/summarize.mjs" \
  "$trial_dir"/pytest/test_recognition_prompt_ab_rep0/recognition-prompt-ab.json
(
  cd health-ai-app
  node --import ./__tests__/helpers/externalNetworkGuard.cjs --test \
    --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
    __tests__/recognition-contract.test.ts __tests__/recognition-p1-fix.test.ts \
    __tests__/recognition-p1-second-review.test.ts __tests__/portion-estimation.test.ts \
    __tests__/meal-image-benchmark.test.ts __tests__/vision-gateway.test.ts \
    __tests__/managed-ai-access.test.ts
  npm run test:ui -- --no-cache __tests__/ui/recognition-ui-to-queue.test.tsx
)
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFoodRecognition } from './health-ai-app/src/infrastructure/deepseek/foodRecognition.ts';
import { estimateRecognizedMeal } from './health-ai-app/src/domain/recognition/portionValidation.ts';
for (const c of JSON.parse(readFileSync('backend/tests/fixtures.json', 'utf8'))) {
  const parsed = parseFoodRecognition(c.content, { requirePortion: c.requirePortion });
  const result = c.finish_reason !== 'length' && parsed.ok ? estimateRecognizedMeal(parsed.value) : null;
  assert.deepEqual(JSON.parse(JSON.stringify(result)), c.expected, c.name);
}
JS
(cd "$evidence_dir" && shasum -a 256 -c SHA256SUMS)
```

已记录 [回归结果](raw/regression.txt) 和 [实测采样与统计口径](live-protocol.md)。
