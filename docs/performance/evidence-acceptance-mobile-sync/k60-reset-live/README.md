# B 组 K60 真机验收 · 云端清除自动重试

**通过。** 2026-12-02，Asia/Shanghai（UTC+08:00）。K60 上的应用从隔离 HTTPS 实际收到 HTTP 429 和 `Retry-After: 30`。到期前只有首次请求，应用到期后自动用同一 `operation_id` 发出一次请求并得到 HTTP 200。设备 SQLite 待处理状态归零，服务端在成功响应后的 61.374 秒观察期仍只有两条 reset 请求。[服务端请求与计数](server-watch-sanitized.txt) · [设备 SQLite 摘录](client-sqlite.jsonl) · [时间线复算](timeline-verified.txt)

## 隔离和范围

- Redmi K60，Android 15，测试用户 11。系统 curl 使用 Android 系统 CA 目录和正常名称校验，14:43:55 请求 `/health/ready` 返回 200，`ssl_verify_result=0`。[设备 readiness](readiness.txt)
- 应用为签名托管验收包 `0.4.9 / vc70`，构建提交 `1dae5fc057f4f739357cf02194ab357bd506ec9a`，APK SHA-256 `8a9af92814339401e1d5818398758cd1a7d7d8b7b931e49f91da9fa8b541e987`。后端基线 `36d01024557434654e94f769a81913b6a5a5429c`，独立 PostgreSQL 0021。设备只登录预置的合成主账号。[构建校验](../k60-reset-build/README.md) · [安装与启用状态](device-installed.txt)
- 注入位置为独立 Caddy 的 `/v1/sync/reset` 反代之后、基线 FastAPI 清除处理器之前的回环探针。探针只对匹配的合成账号的首次有效 reset 注入 429，写入响应记录后发回 Caddy。后续请求转发原后端。本轮保持 Caddy、容器和入站规则原样。[初值](server-before-sanitized.txt) · [无鉴权路由对照](route-control.txt)

## 真实 HTTPS 和 SQLite 时间线

两次 `POST /v1/sync/reset` 的操作 ID 都是 **`81cd1245-a05a-4d61-8ffb-4cd62cd09bf0`**。首条 HTTP 响应为 `429`，原始 `Retry-After` 字段为 `30`，探针配置的脱敏响应体为 `{"error":{"code":"rate_limited"}}`。第二条由原清除路由处理，返回 `200`，持久化 generation 2。[服务端日志和回执](server-final-sanitized.txt)

| 北京时间 | 观测 |
| --- | --- |
| 14:52:36.717–36.819 | 在测试用户 11 的确认框确认一次。成功轮从此至观察结束没有再次点击清除或立即同步 |
| 14:52:37.395 / 37.401 | 探针收到首条 reset 并记录发出 429；`Retry-After: 30` |
| 14:52:37.429 / 37.436 | 14:52:37.429 为设备按持久化期限减 30 秒反算的 429 处理时间。14:52:37.436 读取 SQLite，`reset_pending=2`，generation 1，并记录原操作 ID |
| 14:53:05.401 | 同一服务端时钟口径下，原等待期限前 2 秒，探针累计有效 reset 请求仍为 1 |
| **14:53:07.429** | K60 SQLite 保存的客户端原到期时间 |
| **14:53:08.010** / 08.027 | 同一 ID 的自动重发到达探针并得到 200。服务端到达时间减设备保存的期限，原始跨时钟差值为 **+581 ms**。按服务端同一时钟，距首条 429 响应记录加 30 秒的期限为 **+609 ms** |
| 14:53:08.802 | K60 SQLite `reset_pending=0`、`retry_after=0`、`reset_operation_id=NULL`，generation 2。设置页回到「已同步」 |
| 14:54:09.401 | 成功响应后 61.374 秒，服务端累计有效 reset 仍为 2。后续 PostgreSQL 读回仅 1 条清除回执、健康记录 0 条 |
| 14:54:12.814 | K60 记录用户 11 的应用仍在前台，随后离开观察界面 |

[成功轮确认页](successful-confirmation.png) · [待处理画面](reset-pending.png) · [完成画面](reset-complete.png)

设备只采集持久化期限和完成状态，服务端采集请求到达时间。到期判定使用服务端同一时钟，+581 ms 仅保留为原始跨时钟差值。验收入口只发起一次清除并读取状态，复用原 ID 和按原期限调度由基线控制器负责。

## 首轮阻断与复跑

首次坐标确认之后未观测到有效 reset，SQLite 采证标记为空，设备返回「已同步」。隔离探针计数和 PostgreSQL 回执均为 0，健康记录仍为 1，连接探针确认隔离监听入口正在使用 429 转发路径。首次点击未进入业务处理的具体原因未确认。自动审批一度拦截追加确认，项目所有者明确授权独立复跑一次后才执行成功轮。复跑准备期间的按钮可见性检查在确认前退出。两轮期间只有成功轮产生首条 429 和随后一条自动重发。[首轮前台状态](observed-pending-ui.txt) · [首轮服务端复核](server-after-sanitized.txt) · [API 路由日志摘录](server-debug-sanitized.txt)

## 原包恢复与机主保护

设备用户 0 和 12 在覆盖前置为禁止启动。只在用户 11 启动验收包。成功轮观察完成后退出合成账号，再恢复原同签名 APK。已核对恢复哈希 `9e25a24562c10e457fff082d57ca3926e81263fba4edac33a24fc462f14c3c16`，用户 0、11、12 的 CE/DE 目录标识与原启用状态一致，设备回到机主桌面。未卸载、清除应用数据或操作机主账号和会话。为避免操作机主会话，未实登验证该会话。[覆盖前](device-before.txt) · [启动保护](device-protected.txt) · [测试账号已退出](signed-out.png) · [恢复后](device-restored.txt)

本轮范围为云端清除重试，其他 B 组场景未在此窗口重测。2026-12-02 14:54 通知项目所有者可收回临时入站规则。使用 `python3 -B verify-result.py` 可复算时间、操作 ID、计数和设备恢复断言。归档保留脱敏 HTTP 字段、设备 SQLite 诊断和画面。隔离地址、构建机绝对路径和设备目录标识已替换，合成清除操作 ID 保留用于对账。验收入口与 APK 随独立分支和本地产物保留。
