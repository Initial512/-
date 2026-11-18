# 轻食记香港 ECS 迁移验收报告

2026-11-18（台北时间）

**香港后端、免验证码账号和 Android 真机 Mock 链路验收通过。真实 AI 维持关闭，北京尚未下线。**

## 香港部署与数据

- 香港实例 `i-j6c1wah8foc6k50gmxaw`，公网 IP `47.76.54.27`。Workbench 主机指纹与 OpenSSH 固定记录一致，实例元数据确认 `cn-hongkong-c`。使用独立 SSH 别名 `qingshiji-hk`，已验证管理权限。
- 香港 FastAPI、PostgreSQL 17.4 和 Worker 已运行，沿用同一个持久卷完成 Alembic `0007`。FastAPI 只绑定 `127.0.0.1:8000`，PostgreSQL 无宿主端口映射。香港使用新生成的数据库、认证、内容加密和派发配置，真实 Provider 关闭。
- Mac 迁移前源码快照包含 1,148 个跟踪及未忽略文件，逐文件核对过归档内容，包含未提交修改。SHA-256 为 `6628df91d87290a4162872c23fbefa06db0b3efb4881a138b78846faf7c78dd3`。[本地快照](</Users/initial512/Desktop/AI健康APP/.local-snapshots/hk-migration-20261118-201719.tar.gz>)
- 北京 `qingshiji-ecs` 清查到 12 个已停止的轻食记 PostgreSQL 卷。逐卷做物理备份、校验 SHA-256，并以隔离容器启动副本读取。已检查的业务账号均为保留测试域名，历史任务及 `unknown` 留在北京。历史付费探针的账费证据单独归档。北京的备份目录为 `/var/backups/qingshi-migration-nVaaC6Ri`，测试卷、账本和其内容密钥没有导入香港运行库。
- 香港备份位于 `/var/backups/qingshi-hk-I9sVBPQB`，包括 `0007` 升级前后经校验的逻辑备份。旧排队快照恢复到独立库后，旧 epoch 被拒绝，Provider 调用 0 次。隔离将旧任务费用留为 `unknown`，保留历史账目。源库原任务随后正常执行一次，PostgreSQL 重启后仍可查到。同机备份仍需另有一份受控副本才能作为北京退役依据。

## 账号、HTTPS 与 Android

- 香港公网 API 验证通过。注册使用邮箱和密码，Argon2id 哈希及会话在同一事务创建。新会话立即可用，邮箱验证状态仍是未验证。邮箱重复返回 409，错误密码返回 401。原有已验证和待验证合成账号都能用原密码登录。保留限流、会话轮换与撤销、账号停用与注销。App 隐藏邮箱重置并保留登录后修改密码。后端旧重置端点只认可历史已验证邮箱，香港邮件捕获关闭。
- 香港已签发 Let’s Encrypt 公网 IP 证书，IP SAN 为 `47.76.54.27`。Mac 使用默认信任链验证 `/health/ready` 返回 200。仅由用户添加香港安全组 TCP 443，Caddy 2.11.9 用 TLS-ALPN-01 完成签发。短周期证书到期时间为台北时间 2026-11-25 11:34:47，Caddy 已取得续期时间，首轮实际续期尚未发生。[Let’s Encrypt IP 证书](https://letsencrypt.org/2026/01/15/6day-and-ip-general-availability) · [Caddy 2.11.9](https://github.com/caddyserver/caddy/releases/tag/v2.11.9)
- Android 15 真机安装独立测试包 `com.aihealth.mvp.gatewaytest`。新账号免验证码注册后自动登录，可建档并启用合成营养目标。App 重启后会话恢复，服务器确认 Refresh Token 已轮换。既有测试账号仍可用原密码登录。
- 真机通过相册选择合成照片，经公网 HTTPS 完成 Mock 识别。页面显示水饺、480 kcal 和「照片已保存」；完成记录、关闭并重开 App 后，SQLite 仍读取 1 条餐次和已保存档案。服务器只记录 1 个逻辑任务及 1 次 Worker 执行，结算 140 XTS。退出后登录另一账号，页面显示其自身的 0 条记录，未显示前一账号的餐次或档案。切回新账号后两项数据仍可读取。[香港 Android 测试 APK](</Users/initial512/Desktop/AI健康APP/health-ai-app/artifacts/qingshiji-hk-gateway-test-arm64.apk>)
- 本机 PostgreSQL 目标回归 99 项、Android 应用层 21 项、账号界面 8 项通过。公网 Mock 识别两次提交同一操作标识只产生一次 attempt，返回有效结果和用量，模拟费用记入 XTS。香港登记了独立的未启用 CNY 价目。

## 费用与北京下线

- 本轮真实 DeepSeek 推理 0 次，模型扣费 ¥0。从香港无凭据调用官方只读目录返回 401，TLS 验证通过。历史北京探针由用户核对低于 ¥0.01，按历史 usage 推算 ¥0.00232252；估算和内部预留均无法限制供应商实际扣费。真机本轮验证的是 Mock；历史真实探针曾将米饭误识别为煎蛋。[DeepSeek 人民币价目](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)
- 控制台截图当时显示 ECS 试用总额度 ¥300、已用 ¥6.907，每小时已用 ¥0.560、额度 ¥0.833。两台按量实例并行和公网出流量可能产生账单。以费用中心的当前额度、适用范围和实际账单为准，本轮未核对结算金额。[阿里云公网带宽计费](https://www.alibabacloud.com/help/en/ecs/public-bandwidth)
- 北京保持现状。下线前确认实际用户入口已切换，核对无客户端或运维任务依赖北京地址。另存一份独立可恢复的北京备份，安全保管其恢复密钥与账费证据，并确认保留期和回滚责任人。停止和释放分别等待用户批准。
