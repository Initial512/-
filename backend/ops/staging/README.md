# M2-B.2 隔离 staging 操作说明

本目录默认不发布任何宿主端口。`compose.yaml` 和 `https.yaml` 分离；只有域名/DNS/必要入站规则获得用户批准后，才可以加入后者。正式 App 不使用此地址。不要执行 `down -v`、prune、清库或覆盖旧测试目录。

## 已授权的内部部署与验收

在全新目录上传不含 `.env`、`.venv`、`private-state` 的 backend。服务器 Docker 已存在时不重新安装。

```sh
cd /opt/qingshiji-m1-test/<独立目录>/backend/ops/staging
sudo -n python3 prepare.py
sudo -n env QINGSHI_PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple python3 -u validate.py
```

prepare.py 检查专用代理网段与现存 Docker 网络无重叠，创建0600随机测试凭据；已有凭据时拒绝覆盖。validate.py 构建、迁移、运行真实PG pytest及容器内HTTP重启/故障测试，finally只停止本项目，保留卷、凭据及每次独立证据目录。未配置HTTPS时这些结果不能称为Android或TLS验收。

首次新项目内部验收后可运行 `sudo -n python3 proxy_check.py`：使用临时无端口映射Caddy容器及两个合成容器来源，检查转发身份覆盖和PG限流计数。该探针固定来源计数断言用于单次全新验收，重复执行前需要人工评估已有计数，不得为重跑而清表。它使用内部HTTP，不是受信HTTPS测试。Caddy镜像优先本地缓存；本轮Docker Hub超时后已通过 `public.ecr.aws/docker/library/caddy:2.10.2` 拉取。日后启动HTTPS时可显式设置 `CADDY_IMAGE=public.ecr.aws/docker/library/caddy:2.10.2`，不改其他项目镜像。

`ALLOW_REAL_AI` 不设置环境字符串，使用 Settings 的 `Literal[False]` 默认值；真实 Provider 无实现入口。Mock邮箱捕获仅在test，验证密钥留在API容器私有目录，不能增加公共读取API。Access TTL为60秒用于到期测试；不是正式期限变更。

## 获批后启用 HTTPS（本轮尚未执行）

先确认获授权的普通DNS主机名、A记录指向ECS、无错误AAAA；证书签发允许的CAA；80/443端口空闲。用户批准所需DNS及安全组变更后再执行。没有域名时不能直接使用公网IP或自签证书代替。

```sh
cd /opt/qingshiji-m1-test/<独立目录>/backend/ops/staging
sudo -n docker compose --env-file private-state/staging.env -f compose.yaml up -d db api
# STAGING_DOMAIN / ACME_EMAIL 为获批主机名和证书联系邮箱；不含协议、路径或密钥。
sudo -n env STAGING_DOMAIN='<获批域名>' ACME_EMAIL='<联系邮箱>' \
  docker compose --env-file private-state/staging.env -f compose.yaml -f https.yaml config --quiet
sudo -n env STAGING_DOMAIN='<获批域名>' ACME_EMAIL='<联系邮箱>' \
  docker compose --env-file private-state/staging.env -f compose.yaml -f https.yaml up -d caddy
curl --fail --silent --show-error 'https://<获批域名>/health/ready'
openssl s_client -connect '<获批域名>:443' -servername '<获批域名>' \
  -verify_hostname '<获批域名>' -verify_return_error </dev/null
```

使用系统信任库，禁止curl `-k`、关闭Android证书验证或启用正式包明文HTTP。Caddy首次签发和续期的DNS/网络条件、运行时配置与镜像拉取需要实际验证；配置文件不是证书已签发证明。必要时限制测试来源入站，但所有安全组变更仍需用户批准。

### 证书自动续期准备检查

采用Caddy内置证书自动管理，不另外部署certbot/cron。域名站点配置保留自动HTTPS默认行为；`/data`与`/config`使用本Compose项目的持久卷，证书状态随容器重建保留，禁止删除卷。代理配置补充`restart: unless-stopped`，用于未来获批启动后的异常恢复；本阶段未启动该服务，显式stop后也不会因此自行公开端口。

自动续期要求代理持续运行、持久目录可写、域名仍指向本机、挑战所需入站和CA出站可达。签发后应监控续期错误及外部证书到期时间，不应通过删除证书卷强制续期。本阶段无域名，不执行签发或强制续期；配置检查PASS不等于续期实测PASS。参考[Caddy自动HTTPS官方说明](https://caddyserver.com/docs/automatic-https)和[容器运行说明](https://caddyserver.com/docs/running#docker-compose)。

代理只接受直连客户端IP，覆盖客户端X-Forwarded-For、删除Forwarded/X-Real-IP。API仅信任专用代理172.29.218.2，由Uvicorn把合法转发身份写入ASGI client；应用原有peer限流因此按实际来源生效。API固定172.29.218.3；其他容器/本机发送伪造XFF不受信。不要改为信任 `*` 或所有私网，更不能将本配置直接用于前置CDN而不重新设计信任链。

来源策略参考 [Caddy官方代理文档](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)。本轮新增Uvicorn信任边界回归；真实Caddy链路的结论以M2-B2报告为准。

## Android 联调准备

沿用 `health-ai-app/scripts/accounts/stage-device-test.sh` 的独立包，设置：

```sh
APP_VARIANT=development EXPO_PUBLIC_ACCOUNT_DEV=true \
EXPO_PUBLIC_ACCOUNT_API_URL='https://<获批域名>' \
EXPO_PUBLIC_ACCOUNT_DIAGNOSTICS=false \
EXPO_PUBLIC_PHOTO_TEMP_PROTOTYPE=false EXPO_PUBLIC_INTERNAL_BUILD=false \
npx --no-install expo start --dev-client --port 8087 --localhost
```

更换后端前停止独立测试包进程，避免模块级AccountSession仍引用旧transport。真实账号不使用本机SyntheticAccountBackend的邮箱确认按钮；由管理员在API容器私有渠道取出对应挑战后，在测试设备验证页输入。不要把挑战复制到日志/报告/命令参数，也不读取正式包SecureStore。

## 停止、恢复和备份

```sh
cd /opt/qingshiji-m1-test/<独立目录>/backend/ops/staging
# 未启用HTTPS时：
sudo -n docker compose --env-file private-state/staging.env -f compose.yaml stop
# 日后恢复同一个项目，保留原凭据和卷，不再运行prepare.py：
sudo -n docker compose --env-file private-state/staging.env -f compose.yaml up -d db api
sudo -n docker compose --env-file private-state/staging.env -f compose.yaml exec -T api alembic current
# 凭据和邮箱捕获均不可上传；数据库备份留服务器私有目录。
sudo -n sh -c 'umask 077; test ! -e private-state/manual-backup.dump && docker compose --env-file private-state/staging.env -f compose.yaml exec -T db pg_dump -U qingshi -Fc qingshi > private-state/manual-backup.dump'
```

备份命令的目标必须全新，失败的部分文件保留并人工检查，不覆盖旧备份。恢复演练应创建另一个独立数据库/卷后用pg_restore验证，禁止直接还原覆盖现有库。本轮未执行手工dump/restore，不将容器重启持久化当作灾备恢复。

若日后已启动Caddy，停止/恢复Caddy要用相同环境值与 `-f https.yaml`，不要删除其证书卷。诊断只导出容器状态、映射和脱敏测试结果；不要输出 `docker inspect` 全文、`docker compose config` 全文或 `private-state/staging.env`。
