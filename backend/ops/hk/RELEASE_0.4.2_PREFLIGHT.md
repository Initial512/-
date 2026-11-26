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

## 旧镜像回退边界

隔离环境实测 0.4.0 API 可在 0016 恢复副本读取旧协议及写入合成档案，但不提供
照片接口。旧 API 注销时依然返回 202，并会保留已有的 0.4.2 加密照片分块。
生产回退演练须区分照片写入前和写入后：

- 尚无 0.4.2 照片写入时，可在停写后使用已验证的升级前 0013 备份，恢复旧镜像
  和旧配置。
- 已产生照片写入后，先冻结相关写流量，保留 0016 数据和升级后增量，明确重放、
  保留及恢复到新版的方案。旧镜像连接现有 0016 只可用于隔离核查，不能接收删除
  和注销等可写生产流量。
