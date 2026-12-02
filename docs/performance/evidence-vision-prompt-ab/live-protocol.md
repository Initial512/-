# 真实配对采样与统计口径

## 样本与采样顺序

- 预先清点 30 张实拍和来源、使用许可、原图 SHA-256、人工菜品名称和预先接受的别名。建议首轮配额为正常光单菜 10 张、正常光多菜 10 张、弱光 10 张（单菜和多菜各 5 张）。弱光按拍摄原片与人工标注确认，记录可辨程度。
- 固定有序清单，交错安排样本类别。奇数对 A→B，偶数对 B→A。两组通过同一台设备、同一网络、同一个客户端构建和相册确认入口提交。测试账号和发送预算限于获批隔离环境。两组 Worker 使用同一个含摘要采集的候选构建。A 装载固定基线提交中的 `backend/prompts/bundle.json`，B 装载修后候选中的同一文件。两端使用相同的镜像依赖、模型参数和运行条件。
- 每次发起一条全新操作。记录源图及实际提交 JPEG 的尺寸和 SHA-256，核对同对上游 JPEG 相同。保留同一轮中的超时、截断、失配，重复请求或失配应单独说明。
- 逐对串行提交，记录顺序和时间戳。收集全部原始事件和终态，包括失败。将批准记录、安装包和服务端构建 SHA、设备/系统、网络标识、相册入口及图片参数留在实验归档中。

## 逐请求对齐

1. 用客户端 `operation_id` 识别一次相册提交。保留客户端从 POST 或按操作查询响应取得的业务 `request_id`。HTTP `X-Request-ID` 用来连接单次 HTTP 请求和 API 日志。初始 POST 超时的操作仍占一次提交，客户端未取得业务 ID 时记录为空。
2. 采集两端原始事件。客户端用相册确认（补记入口的提交确认）和结果视图提交后的首帧之间的单调时钟差。基线 `recognition.timing` 包含 `resultFrameMs`，诊断采集用同一次提交的操作 ID 和响应体业务 ID 关联该帧。先前 K60 诊断已验证此关联路径，须在隔离环境使用同一诊断构建采两组。
3. Provider 耗时取 Worker 的 `provider_latency_ms`，包括服务端适配器准备及上游往返。共同 ID 上若客户端也提供 Provider 值，两者应相等。真实响应的原始内容、结束原因、completionTokens 和提示词缓存命中/未命中 token 数来自隔离后端的同请求记录，保留缺失值。已接收响应但客户端超时的样本仍可能有有效 Provider 指标。
4. 在隔离环境只读导出 `ai_requests` 的 `operation_id` 和 `id`，用 `operation_id` 比对客户端报告的业务 ID。再用入队记录的业务 ID 连接 `worker_finished.request_id`。Worker 在调用 Provider 前对实际系统提示词的 UTF-8 内容计算摘要。将 `food_system_sha256` 与固定的 A、B 摘要核对。[固定摘要](../../../backend/tests/fixtures/recognition-prompt-ab-sha256.json)

从获批隔离环境的数据库导出对应测试账号和采样操作，`operation_ids` 是本轮客户端操作 ID 的逗号分隔清单。保留查询原始输出，将其作为 `enqueued` 数组导入。

```sh
psql -X -qAt -v ON_ERROR_STOP=1 -v test_user_id="$test_user_id" \
  -v operation_ids="$operation_ids" > "$run_dir/enqueued.json" <<'SQL'
BEGIN READ ONLY;
SELECT COALESCE(
  json_agg(json_build_object('operation_id', operation_id, 'request_id', id) ORDER BY operation_id),
  '[]'::json
)
FROM ai_requests
WHERE user_id = :'test_user_id'
  AND kind = 'recognition'
  AND operation_id = ANY (string_to_array(:'operation_ids', ','));
COMMIT;
SQL
```

## 导入与统计

整理为与 [离线逐请求数据](raw/offline-requests.json) 相同形状的 JSON，`mode` 写 `live`。同时归档原始客户端事件、入队导出和 Worker 日志。以下命令生成摘要。

```sh
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
  docs/performance/evidence-vision-prompt-ab/summarize.mjs /path/to/paired-live.json
```

| 数组 | 字段 |
|---|---|
| `cases` | 有序照片清单。每张 `id`、实际上传 JPEG 的 `sha256`、`width`、`height`、`tags`（`single`、`multi`、`low-light`）、`source`、`sourceSha256`、`labelSource`、`unreliableImage`。每个实物的 `labels` 是一个别名列表，首项为标准菜名。 |
| `submissions` | 按实际提交顺序保存 `caseId`、`arm`、`operationId`、`requestId`（未取得时为 null）、`jpegSha256`、`width`、`height`、`resultFrameMs`（无首帧为 null）、可选 `providerMs`、`clientTimeout`（采集窗口超时）。 |
| `enqueued` | 从服务端入队表独立导出的 `operation_id` 和 `request_id`，缺失行按实际缺失记录。 |
| `worker` | 逐条 Worker 完成日志，保留 `request_id`、`food_system_sha256`、`provider_latency_ms`、`provider_error`、`final_state`、`error_code`。按请求 ID 附上 `result`，含 `content`、`finish_reason`、`usage`。无法采集的结果或用量用 null。 |

- 有效配对要求两侧的客户端业务 ID 均与入队记录一致，且按该业务 ID 匹配到的 Worker 摘要与预定组别一致。耗时、用量、准确率、退化和版本完整率使用有效配对。客户端 ID 缺失、入队缺失、Worker 缺失以及错配的提交继续计入全量；已观察到的 Worker 结果按服务端入队关联归属。汇总列出客户端与入队 ID 的具体错配、摘要状态和未对齐的 Worker ID。
- 客户端重复报告业务 ID 时，按各自操作 ID 逐条核对。只有错配提交所在的配对被排除。服务端入队记录的操作 ID、业务 ID 和 Worker 日志的业务 ID 各自要求唯一。
- P50/P95 对观测值按最近秩计算。分别报告 Provider 与首帧的 A/B 样本数。差值按两侧都有该测量的配对计算，`change = B − A`，百分比为 `(B − A) / A × 100`，A 为零时留空。
- `paired.json` 按有效配对计算版本完整率，记录两组完整数、配对分母、B − A 的完整数差及百分点差。无有效配对时比率和百分点差为 null。`A.json` 和 `B.json` 按全量提交计算并列出超时（Provider 和客户端）、`length`、非法 JSON、字段失败及未取得响应。两者都以当前客户端 `requirePortion: true` 的解析和必需字段校验判定完整响应，排除截断。客户端超时与后端返回完整 JSON 可以并存。缓存命中指命中 token 数大于零，逐次保留命中与未命中 token 数。
- 评分固定用人标菜名和预先确认的别名，每份可辨实物最多匹配一次。共享别名采用一对一最大匹配，模型输出换序时评分一致。计入可见本餐菜名及因共享或份量不明仍保留的前景菜名，去除背景和重复项。错名记一个错认，未匹配人标记一个漏认。失败响应或无法可靠辨认无可计预测。菜品准确率取有效配对的 `正确 / (正确 + 错认 + 漏认)`。逐菜品按出现次数报告 B 新增错认和漏认，并列出正确数下降、可靠性失配或失去完整响应的配对。
