# P1-15 相册补记告警关闭重开测试

状态为已覆盖，已在本地 master 的独立合并提交 `fa861796d754fc446de77a81d4ec01d064b1e164` 上复验。测试提交为 `910a448ef5f50a48b2790f198bb26526074710ff`，原始验收归档提交为 `edf0fc23a25af8e50e5dbda20662f10b48ed2aa9`。

[新增用例](../../health-ai-app/__tests__/ui/album-backfill-overlay.test.tsx#L299) 从饮食页的「从相册补记」进入真实 `usePhotoCapture`。确认今天尚未到时的晚餐后，验证告警仍可见并直接关闭。重开后断言旧告警消失、日期恢复今天、餐次恢复默认午餐。关闭前、关闭完成后及重开后均无新增餐食、照片或识别任务，识别队列未启动。

在合并提交的干净检出复跑了归档指定的七套 UI。106 项全部通过，失败和跳过均为 0。原有历史补记确认、落库和入队回归继续通过。[合入后 UI 日志](evidence-p1-15-backfill-alert-reopen/runs/master-ui.log) · [原始验收与复跑命令](evidence-p1-15-backfill-alert-reopen/README.md) · [关闭态渲染测量](evidence-p1-15-album-backfill/README.md)
