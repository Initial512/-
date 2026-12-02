# 真实配对采样与统计口径

## 样本与采样顺序

- 预先清点 30 张实拍和来源、使用许可、原图 SHA-256、人工菜品名称和预先接受的别名。建议首轮配额为正常光单菜 10 张、正常光多菜 10 张、弱光 10 张（单菜和多菜各 5 张）。弱光按拍摄原片与人工标注确认，记录可辨程度。
- 固定有序清单，交错安排样本类别。奇数对 A→B，偶数对 B→A。两组通过同一台设备、同一网络、同一个客户端构建和相册确认入口提交。测试账号和发送预算限于获批隔离环境。A、B 的 worker 装载各自已验 SHA-256 的提示词，确认两端同版本镜像依赖、模型参数及运行条件。
- 每次发起一条全新操作。记录源图及实际提交 JPEG 的尺寸和 SHA-256，核对同对上游 JPEG 相同。保留同一轮中的超时、截断、失配，重复请求或失配应单独说明。
- 逐对串行提交，记录顺序和时间戳。收集全部原始事件和终态，包括失败。将批准记录、安装包和服务端构建 SHA、设备/系统、网络标识、相册入口及图片参数留在实验归档中。

## 逐请求对齐

1. 用客户端 `operation_id` 识别一次相册提交。POST 或按操作查询的响应体给出业务 `request_id`，用它连接 Worker 的 `worker_finished.request_id` 与可核对的结果/失败记录。HTTP `X-Request-ID` 只用来连接单次 HTTP 请求和 API 日志。承接初始 POST 超时的操作仍占一次提交，若无业务结果 ID 则记录为空。
2. 采集两端原始事件。客户端用相册确认（补记入口的提交确认）和结果视图提交后的首帧之间的单调时钟差。基线 `recognition.timing` 包含 `resultFrameMs`，诊断采集用同一次提交的操作 ID 和响应体业务 ID 关联该帧。先前 K60 诊断已验证此关联路径，须在隔离环境使用同一诊断构建采两组。
3. Provider 耗时取 Worker 的 `provider_latency_ms`，包括服务端适配器准备及上游往返。共同 ID 上若客户端也提供 Provider 值，两者应相等。真实响应的原始内容、结束原因、completionTokens 和提示词缓存命中/未命中 token 数来自隔离后端的同请求记录，保留缺失值。已接收响应但客户端超时的样本仍可能有有效 Provider 指标。

## 导入与统计

整理为与 [离线逐请求数据](raw/offline-requests.json) 相同形状的 JSON，`mode` 写 `live`。原始客户端事件和 Worker 日志同时归档。以下命令生成摘要。

```sh
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
  docs/performance/evidence-vision-prompt-ab/summarize.mjs /path/to/paired-live.json
```

| 数组 | 字段 |
|---|---|
| `cases` | 有序照片清单。每张 `id`、实际上传 JPEG 的 `sha256`、`width`、`height`、`tags`（`single`、`multi`、`low-light`）、`source`、`sourceSha256`、`labelSource`、`unreliableImage`。每个实物的 `labels` 是一个别名列表，首项为标准菜名。 |
| `submissions` | 按实际提交顺序保存 `caseId`、`arm`、`operationId`、`requestId`（未取得时为 null）、`jpegSha256`、`width`、`height`、`resultFrameMs`（无首帧为 null）、可选 `providerMs`、`clientTimeout`（采集窗口超时）。 |
| `worker` | 逐条 Worker 完成日志，保留 `request_id`、`provider_latency_ms`、`provider_error`、`final_state`、`error_code`。按请求 ID 附上 `result`，含 `content`、`finish_reason`、`usage`。无法采集的结果或用量用 null。 |

- P50/P95 对观测值按最近秩计算。分别报告 Provider 与首帧的 A/B 样本数。差值按两侧都有该测量的配对计算，`change = B − A`，百分比为 `(B − A) / A × 100`，A 为零时留空。
- JSON 完整率分母是实际提交数，分子是通过客户端当前 `requirePortion: true` 解析与字段校验且未标截断的响应。分别统计超时（Provider 和客户端）、`length`、非法 JSON、字段失败及未取得响应。超时与后端是否返回完整 JSON 允许并存。缓存命中指命中 token 数大于零，逐次保留命中与未命中 token 数。
- 评分固定用人标菜名和预先确认的别名，每份可辨实物只匹配一次。计入可见本餐菜名及因共享或份量不明仍保留的前景菜名。背景和重复项不计。同一菜名重复预测占用各自实物匹配额度。错名记一个错认，未匹配人标记一个漏认。失败响应或无法可靠辨认无可计预测。菜品准确率取全组 `正确 / (正确 + 错认 + 漏认)`，同时列出错认和漏认的逐样本菜名，记录无法可靠识别标记与人标的失配。B 新增错认、漏认、可靠性失配或失去完整响应的配对列入退化清单。
