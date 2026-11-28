# 0.4.2 发布门禁

在新版环境、使用合成账号执行服务端默认套件和隔离 PostgreSQL 套件。PG 测试库须命名为
`qingshi_` 开头，使用回环或私有 Unix socket。以下命令从 `backend/` 执行。

```sh
python -m pytest -q tests
python ops/hk/verify_release_tests.py --report "$release_evidence/pg-junit.xml"
caddy adapt --config ops/hk/Caddyfile --adapter caddyfile --validate > "$release_evidence/caddy.json"
docker compose -f compose.yaml -f ops/hk/compose.yaml -f ops/hk/compose.release.yaml config --format json \
  | python ops/hk/check_release_config.py release --pg-report "$release_evidence/pg-junit.xml" \
      --caddy-json "$release_evidence/caddy.json"
```

同时验证客户端 `npm run verify`、Android 照片模块 JVM 测试及目标设备的
网络、照片和进程恢复。APK 由另一个已授权任务构建后，使用
`npm run verify:apk -- hosted-internal <sha> <apk>` 核对签名、Manifest 和版本。

生产应用使用 `ENVIRONMENT=production` 的账号认证和 Mock AI，分别核对 API、
Worker、维护进程的挂载。服务端 readiness 要求数据库当前版本 `0016`、关键表和有效的
健康内容密钥。部署方案需先在隔离环境验证挂载所有者、容器限制和新网桥
`172.30.47.0/24`。香港最小代理热修复另见 `PROXY_TRUST_HOTFIX.md`。

## 0016 停写与恢复服务

隔离实测确认 0.4.0 能读写旧协议，但缺少照片接口和 0.4.2 的清理语义。加上最小照片清理触发器的旧镜像在注销后仍保留健康正文，执行代次重置会保留照片和分块。完整可写回退门禁未通过。兼容触发器仅用于合成库演练。

启用 0016 前，确认能在获批窗口执行以下路径，并记录执行者、检查点、候选 digest 和恢复退出条件：

1. 在 Caddy 切到维护响应。账号、同步、照片和 AI 路径统一返回 `503` 及 `Retry-After`，保留原 TLS 地址和验证。核实回环 API 未暴露，以及旧镜像未加入代理路由。需要维持食谱浏览时，仅提供独立只读食谱服务。
2. 先停止派发，让在途 Worker 在宽限期内完成，随后停 Worker、维护进程及 API。核对针对该库的业务写入口和连接均已停止。保留数据库卷、两份加密密钥及其挂载权限。
3. 在停写后的 **0016 原库** 生成一致备份并校验归档。它包含升级后的所有新增记录和照片加密分块。记录版本、备份摘要、分块数量和密钥副本位置。升级前 `0013` 归档保留为灾难恢复证据。常规回退保持 `0016` 结构及已有增量。
4. 使用已验证 digest 的 `0016` 镜像或经隔离验证的前向修复重启 API。公网仍保持维护响应。在同一 `0016` 库核对迁移号和 readiness，并用专用合成账号验证读取、照片摘要和删除清理。若原库需要恢复，先将停写后的 `0016` 备份还原到独立库，核对照片能够解密及摘要一致，再决定切换。旧镜像仅可连接一次性隔离副本。
5. 数据检查通过后恢复维护进程和审核允许的 Worker 状态，再解除入口维护。再次核对入口和同步状态。验证失败则保持停写并处理前向修复。

演练使用此前从 `0013` 升上来的合成 `0016` 数据库。升级后写入三条餐食和三张照片。维护入口拒绝刷新、同步、上传及注销。旧镜像的试验写入与原库隔离。切回冻结新版后，三条餐食版本与照片 SHA-256 均保持一致。新版注销清空目标账号的健康记录、照片备份及分块并撤销访问，另两组数据保持原值。详见 [集成记录](../../../docs/reports/ANDROID_RELEASE_HISTORY.md#report-qingshi-0-4-2-release-integration)。
