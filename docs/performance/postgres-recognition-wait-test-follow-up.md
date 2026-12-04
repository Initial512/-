# PostgreSQL 识别长轮询读次数测试稳定性

状态为待修复，单独跟踪。2026-12-04 香港候选首跑中，`test_overlapping_clients_recheck_one_wait_and_plain_get_stays_available` 在普通读取后断言总查询次数为 2，实际为 3。重复长轮询仍返回 `409 operation_wait_in_progress`，普通查询返回 `200` 和原任务 ID。[用例与失败断言](../../backend/tests/test_recognition_wait.py#L274)

第二个测试客户端启动 PostgreSQL 监听时，`LISTEN` 建立后的 `wake(None)` 可以和普通查询重叠，触发原长轮询再读一次。隔离诊断固定该时序后，线上旧镜像 `a5bf20c` 和候选 `fafc6e1` 均复现 3 次读的断言失败。候选用原测试完整复跑通过，142 通过、3 跳过。[监听启动逻辑](../../backend/app/pg_notifications.py#L85) · [部署归档](../reports/BACKEND_MIGRATION_HISTORY.md#report-hk-daybreak-deploy-2026-12-04)

后续用事件固定监听就绪和查询顺序，分别验证正常重复等待和监听启动唤醒。验收保留重复等待 `409`、普通查询 `200`、原任务 ID 不变及 Worker 完成后长轮询得到成功结果的断言。

服务端原始失败和对照日志位于 `/opt/qingshiji-hk/tmp/daybreak-fafc6e1.9MqsAfAF/`，文件为 `postgres-first.log`、`diagnostic-a5bf20c.log` 和 `diagnostic-fafc6e1.log`。
