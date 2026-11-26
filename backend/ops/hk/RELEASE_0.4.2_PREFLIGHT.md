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
