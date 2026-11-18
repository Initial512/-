# M3-A 隔离验收与恢复操作

仅Mock/Fake，无真实模型、邮件、短信、支付。`compose.yaml`无任何ports；所有服务只在本项目internal网络。API/worker为非root运行，PG使用本项目独立卷。不要修改旧M2-A/M2-B.2项目或执行down -v/prune。

## 验收

在一个全新的隔离目录放置backend，再执行：

```sh
cd /opt/qingshiji-m1-test/<新目录>/backend
sudo -n env QINGSHI_PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple \
  python3 -u ops/m3a/validate.py
```

验证脚本创建0700 private-state与0600随机test.env；先迁移至0003并写合成历史行，再升级0004验证保留。使用真实PG运行pytest、独立Worker HTTP、API/PG重启、PG停机503、三个实际进程退出边界。退出时仅停止本项目，保留卷与证据。6秒租约用于隔离崩溃测试，普通配置默认180秒，Worker内有心跳。

首次验收失败时，不删除卷或凭据。修复代码后可以 `validate.py --resume` 在同项目/原卷上复验：跳过旧表重建与重复种子，每次新建证据目录。失败详情仅存在private-state；不可原样导出可能包含测试Token的pytest局部变量。只导出审查后的固定断言和汇总。

`--resume --http-only`仅用于同一镜像的PG回归已通过、HTTP脚本尚未通过时续验，不重复构建/pytest。崩溃演练产生unknown后，不可盲目再次运行完整基线；这些记录继续占预算/槽位，应保留现场。`final_verify.py`用于本轮HTTP演练完成后的最终同卷核对：先保留私有邮箱/会话artifact，重建运行镜像，用相同锁定测试依赖及只读源文件覆盖运行最终pytest，核对账本和日志，关闭新dispatch后停止容器；不删除旧artifact或卷。

## 同一环境恢复、停止与紧急关闭

```sh
cd /opt/qingshiji-m1-test/<原目录>/backend/ops/m3a
sudo -n docker compose --env-file private-state/test.env -f compose.yaml up -d --wait api worker
sudo -n docker compose --env-file private-state/test.env -f compose.yaml exec -T api alembic current
sudo -n docker compose --env-file private-state/test.env -f compose.yaml stop
```

不要再次执行不带--resume的验收来覆盖已有状态。Worker异常重启由unless-stopped处理，人工停止后保持停止。数据库重启后排队、账本、租约与幂等墓碑仍保留。

首次合成价格/全站额度及特定合成用户额度必须由容器内管理员显式配置，命令不自动增额、不改已有余额、也不重新打开已经关闭的开关：

```sh
sudo -n docker compose --env-file private-state/test.env -f compose.yaml exec -T api \
  env PYTHONPATH=/app python ops/ai_maintenance.py seed-synthetic --user-id '<合成账号UUID>'
sudo -n docker compose --env-file private-state/test.env -f compose.yaml exec -T api \
  env PYTHONPATH=/app python ops/ai_maintenance.py stop-dispatch
sudo -n docker compose --env-file private-state/test.env -f compose.yaml exec -T api \
  env PYTHONPATH=/app python ops/ai_maintenance.py clean
```

关闭开关后不新建或dispatch新请求，但查询、取消、已开始请求结算和TTL清理仍可执行。没有HTTP管理员入口。生产环境依旧失败关闭，seed-synthetic仅允许test。

## 费用与未知发送状态

金额单位为整数合成微额度，币种XTS；不是人民币或真实供应商价格。合成版本synthetic-v1，输入miss/hit各1、输出2，输入预留上界8,000,000，输出上界视觉2048/食谱700。该输入上界只服务于Fake测试，不是经过供应商确认的视觉token估算。每账号与全站均有独立余额、原子预留和唯一账本事件；额度是本阶段不自动重置的累计上限，不是会员/月费。

queued时预算已预留；发送前取消释放。已写dispatching后超时、断线、崩溃或取消都保留unknown预留，不重试，不退款、不记0。usage缺失时即使内容成功，预算仍unknown。无效JSON但usage已知仍结算。Fake明确保证未计费的429/5xx/认证/余额错误才释放；此判断不能直接用于未来真实Provider。

每用户1个、全站2个在途槽位；delivery_uncertain继续占槽，等待人工对账，不自动释放。当前无真实上游对账或管理员强制结算接口；不能通过删attempt、清租约、清账本重发。若需恢复服务，先保留现场并制定经审核的对账/人工处置方案。记录已知usage超过预留时保留实际花费、紧急关闭新dispatch，不能把差额吞成0；真实上界验证是M3-B前置条件。

## 保留和回滚

输入完成后立即删除，排队输入默认24小时过期，结果默认7天过期；GET/同操作键重放在结果过期后返回410，不创建新任务。幂等与账本墓碑不随正文删除，ACK不重新执行Provider。raw_response保存JSON响应原结构，客户端继续负责原有营养/食谱校验，服务端只做外层与JSON可解析性标记。

回滚先stop-dispatch并停止Worker，保留API查询及数据库。0004扩展已有ai_requests状态约束，不承诺旧0003镜像能读取新状态；不要直接换回旧镜像接管新任务，不执行降级迁移。可用M0–M2-B.2本地源码快照在另一个隔离项目恢复旧环境；不覆盖本卷。数据库dump/异机灾备恢复与自然证书续期不在本轮完成范围，不能把重启持久化称为完整灾备。

## 本机回归

```sh
cd backend
.venv/bin/pytest -q
.venv/bin/ruff check app tests migrations ops
node scripts/compatibility.mjs
node scripts/gateway-compatibility.mjs
PYTHONPATH=. .venv/bin/python scripts/export_openapi.py
```

本机SQLite结果与ECS PostgreSQL结果必须分别报告。无受信HTTPS域名时Android真实网络联调继续BLOCKED；不修改App正式AI路径。
