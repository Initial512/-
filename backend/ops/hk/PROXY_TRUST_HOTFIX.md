# 香港生产代理信任热修复准备

2026-11-26 通过现有 SSH 只读核实。宿主 Caddy 监听 443，转发到
`127.0.0.1:8000`。Docker 将 API 仅发布到这个回环端口。运行中的
`qingshi-hk_default` 网桥网关为 `172.18.0.1`，API 命令仅信任
`127.0.0.1`。因此当前生产符合 CRIT-01 的配置触发条件。

## 最小变更

- 对运行中版本的 Compose 覆盖只改 API 启动参数为
  `--forwarded-allow-ips=172.18.0.1`，先重新核对现场网桥。沿用当前镜像摘要、
  回环端口、网络、数据库卷和直接启动命令。
- 向现场 Caddy upstream 增加仓库 Caddyfile 的 `header_up` 规则，禁止继承用户提交的
  转发头。保留现场 TLS 配置和站点布局。先验证并重载 Caddy，再单独重建 API。
- 观察 readiness。从两个已知来源做少量探测，验证来源分离。用伪造的入站
  转发头验证仍按真实来源计数。出现异常时撤回 Caddy 规则并恢复前一 API 启动配置。
  不更换镜像、网络或卷即可回滚。

0.4.2 的 Compose 另行固定新网络的网关 `172.30.47.1`。生产发布前需检查
子网冲突并在单独的发布窗口切换网络。以上热修复仍待授权，未在香港执行。

## 最终集成阶段现场复核

2026-11-26 只读复核。运行单元为 `qingshi-caddy.service`，实际使用
`/etc/qingshi-caddy/Caddyfile`，Caddy 监听 443。API 镜像 ID 为
`a8339fa0d197`，回环发布地址与预期一致。现网 Caddy 的代理段仍无显式
`header_up` 覆写，Uvicorn 仍只信任 `127.0.0.1`。当前文件指纹如下。

| 文件 | SHA-256 |
| --- | --- |
| `/etc/qingshi-caddy/Caddyfile` | `ed76e6c5d8419a2783acb47ddb65caa4b8876100c57c2cae5de3e3c089465b19` |
| `/opt/qingshiji-hk/backend/ops/hk/compose.release.yaml` | `bd2b12e89664a821604cf613137b3cf4643cd80196c1f78ec66004ca4fae1aed` |
| `/opt/qingshiji-hk/backend/ops/hk/compose.no-auto-migrate.yaml` | `c5cb82292fcc57d49bdd4cb5eece29bc90af722846795a942b45d77e10aaf3b2` |

历史准备归档位于 `/var/backups/qingshi-hk-0.4.0-preparation-20261125T1210CST`。
归档中核实到仓库模板，现场加载文件需在获批窗口另行保存。窗口开始时，在仅
管理员可读的目录保存实际 Caddyfile、有效 Compose 组合及当前镜像引用，并核对
SHA-256。若热修复失败，恢复这些副本，先验证原 Caddy 配置，再使用现有单元重载，
最后用原 Compose 组合只恢复 API。在开始前核对单元支持的重载方式。保持已停用的
AI 派发及现网数据库卷。此次复核没有执行备份写入、配置修改、重载或重建。
