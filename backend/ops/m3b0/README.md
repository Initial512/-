# M3-B.0 非付费运行说明

真实模型发送保持关闭。DeepSeekProvider仅实现官方Chat Completions协议适配与FakeHTTPTransport注入；默认DisabledHTTPTransport，没有可启用的真实HTTP发送实现，传入API Key也会拒绝。Worker默认仍为FakeProvider，Settings仅允许mock/allow_real_ai=False。禁止把本阶段通过当作付费调用授权。

## 新隔离环境验收

将不含.env、.venv、private-state的backend上传全新目录：

```sh
cd /opt/qingshiji-m1-test/<全新目录>/backend
sudo -n python3 -u ops/m3b0/validate.py
```

脚本新建随机Compose项目/PG卷、0700 private-state、0600 test.env，以及32字节随机测试内容加密key（0400、UID10001，仅api/worker只读挂载）。不映射宿主端口，只有internal网络，不挂载旧M3-A卷。先用0004造旧行，再升0005验证保留；运行全部PG测试，再验证密文备份、Mock Worker、未知槽位和CLI对账、容器/PG恢复。完成后停止本项目，保留卷、key、证据和备份。

key是本阶段AI内容加密测试密钥，不是DeepSeek Key，不上传Git/镜像/客户端。必须保留与数据库匹配的key，禁止直接覆盖key文件试图轮换；当前仅支持单活动key，生产轮换/双key迁移尚未实现。

## 管理员对账

只通过受限SSH及容器内CLI，不提供公网管理API。先人工核对请求、attempt、原价格单位、供应商终态账单或未计费证明；不能用HTTP状态、余额差或租约过期推断免费。没有可用查询契约时保持unknown，必要时停止dispatch，不删除记录。

准备两份容器私有0600文件：原始证明artifact及仅含下列字段的元数据JSON。证据文件的SHA256必须匹配evidence_digest；CLI只验证保管/摘要完整性，不认证供应商签名或证明内容真实性，这仍需人工审核。

```json
{
  "request_id": "<既有任务UUID>",
  "operation_id": "<本次调整UUID，重试复用>",
  "actual": 123,
  "operator": "<受信管理员不透明ID>",
  "reason": "billing_confirmed",
  "evidence_kind": "synthetic_fixture",
  "evidence_ref": "case:<不透明证据ID>",
  "evidence_digest": "<证明文件SHA256>"
}
```

actual必须为原price版本单位的非负整数；XTS是合成额度，USD_nanodollar才是USD的十亿分之一，不能混用。不得在元数据写邮箱、照片、Prompt、Token、Key或证明正文。零费用必须显式使用verified_no_charge及provider_no_charge/synthetic_no_charge；空证据/猜测被拒绝。synthetic证据不能结算非synthetic价格。

```sh
cd /opt/qingshiji-m1-test/<本项目目录>/backend/ops/m3b0
sudo -n docker compose --env-file private-state/test.env -f compose.yaml exec -T api \
  env PYTHONPATH=/app python ops/reconcile_ai.py \
  --evidence-file /tmp/<私有元数据文件> --proof-file /tmp/<私有原始证明>
```

同operation_id相同参数幂等，不同参数409。后续金额发现错误时使用新operation_id、correct_prior_amount及新证明，追加正/负差额事件，不能更新旧ledger/adjustment。原任务仍为uncertain，fence递增、对账完成后释放槽位，不自动重发。证明无法取得时不要强制设零或清记录。

## 停止/恢复

运行当前 0006 代码时，数据库快照恢复必须经过外部标记轮换及审核。[M3-B.0.2 受控恢复规程](../../../docs/reports/BACKEND_MIGRATION_HISTORY.md#report-m3-b02-report)

```sh
sudo -n docker compose --env-file private-state/test.env -f compose.yaml stop
sudo -n docker compose --env-file private-state/test.env -f compose.yaml up -d --wait api worker
sudo -n docker compose --env-file private-state/test.env -f compose.yaml exec -T api \
  env PYTHONPATH=/app python ops/ai_maintenance.py stop-dispatch
```

最终已关闭dispatch；启动容器不会自动重新打开开关。不得对现存private-state再次运行初始化脚本。`final_verify.py`仅供本轮完整演练后的加固复验，会备份容器内合成私有测试手柄、重建运行镜像、挂载当前源码运行PG回归，并追加有匹配证明文件的一笔合成更正；不是日常健康检查或可无限重复的清理命令。

## 内容保护和恢复边界

新B0输入、原响应和客户端结果采用AES-256-GCM，随机12字节nonce，AAD绑定request_id/字段。原系统Prompt只引用既有版本，不写进业务输入表；账本usage只保存允许的数字计数，完整usage留在加密原响应里。新部署启用内容key时拒绝旧明文内容，不自动搬迁或删除旧M3-A内容。

输入执行后立即删、排队默认24小时、结果默认7天；只有逻辑TTL，不保证WAL/旧页/备份物理擦除。业务结果备份与长期财务备份需要独立保留策略，旧明文备份不因升级而加密。生产前需非超级用户DB角色、外部密钥托管/轮换、备份密钥分离与恢复演练。不要把旧M3-A镜像直接指向密文B0卷；回滚先停dispatch，保留新卷/账本/密钥，在独立旧环境用源码快照恢复。

本轮私有state/Mock邮箱仅含合成图片、合成账号和测试会话，用于跨进程验收及泄漏哨兵。它们不是生产调试策略，不输出日志、不导出本机，保留在受限私有区域供审核。原始私有pytest/SQL备份也不得直接批量下载；对外报告使用服务器核验后的允许字段摘要。
