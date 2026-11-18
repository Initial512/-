# 轻食记 M2-B.2：HTTPS 测试环境与真实账号联调

日期：2026-11-18，Asia/Taipei。HEAD：`a8794cea6c2dff1a411e77c111db788de0b392a2`。已完整阅读M2-B1预检、M2-B1验收、M2-A报告，并检查当前OpenAPI、账号Client和服务端实现。

**结论：SSH阻断已解除，独立ECS staging及真实PostgreSQL/内部代理验收通过；缺少获授权的域名及DNS条件，受信HTTPS与Android真实API联调仍BLOCKED。M3不准入。** 没有将内部HTTP、配置语法校验或ASGI测试写成TLS/Android验收。

PASS=本轮实际验证；FAIL=本轮实际失败（注明修复复验）；BLOCKED=外部前提缺失；UNVERIFIED=未实测。

## 1. 环境与SSH恢复

| 检查 | 状态 | 证据 |
|---|---|---|
| Git基线/工作区 | PASS | 原有大量未提交M0–M2-B成果保留，不重置；[开始状态](evidence/M2-B2/git-before.txt) |
| 初始沙箱网络检查 | FAIL（环境限制） | Agent/socket及TCP连接返回Operation not permitted；获准的沙箱外检查后可连接SSH主机 |
| 初始密钥认证 | FAIL→修复后PASS | Agent为空；IdentityFile存在且权限0600，服务器认可对应ED25519公钥，但非交互签名未完成 |
| 密钥恢复 | PASS | `ssh-add --apple-load-keychain ~/.ssh/qingshiji_codex </dev/null` 从已有macOS钥匙串加载成功；不索取或打印口令/私钥 |
| SSH与sudo | PASS | `ssh -o BatchMode=yes -o PasswordAuthentication=no qingshiji-ecs 'whoami && sudo -n whoami'`返回codex、root；最终现场再次确认 |

有效Host：codex@123.57.191.139:22，IdentityFile `~/.ssh/qingshiji_codex`，IdentitiesOnly=yes。SSH_AUTH_SOCK为macOS launchd agent socket；恢复后agent有对应身份。没有关闭主机密钥检查，没有启用密码登录，没有修改服务器sshd或authorized_keys。

[开始现场](evidence/M2-B2/ecs-before.txt)、[最终现场](evidence/M2-B2/ecs-final.txt)。实际Ubuntu22.04、2vCPU规格，free报告3623MiB内存；根分区40GiB、约33GiB可用；Docker29.1.3、Compose2.40.3。原M1.1/M2-A容器均停止、5个原持久卷保留。本轮未重新安装Docker或更改其他业务。

## 2. HTTPS、域名、证书与网络边界

| 项目 | 状态 | 结论 |
|---|---|---|
| 获授权的测试域名/API地址 | BLOCKED | 用户随后明确确认尚未购买域名，也没有现成HTTPS地址；本阶段只完成内部准备与验证 |
| DNS A/AAAA/CAA实测 | BLOCKED | 缺少域名，不能以公网IP或猜测第三方域名代替 |
| 现存代理/证书 | UNVERIFIED（无可用证据） | 常见`/etc/caddy`、`/etc/nginx`、`/etc/letsencrypt/live`均不存在；未发现80/443监听，不能由此断言整台主机绝无其他位置证书 |
| HTTPS配置解析 | PASS | ECS固定版本Caddy实际执行validate成功；这不包含证书签发或信任链验证 |
| 受信证书签发/有效期/主机名/链验证 | BLOCKED | 未启用公网Caddy、未联系ACME申请证书，未进行Android TLS握手 |
| 阿里云安全组 | UNVERIFIED | 无控制台/API读取授权凭据；未修改任何安全组规则；主机监听状态不能代替云规则审计 |
| 主机防火墙/端口 | PASS（只读） | ufw inactive；前后ss无80/443/8000/5432业务监听；数据库和API没有宿主映射 |

已准备 `backend/ops/staging/{compose.yaml,https.yaml,Caddyfile,prepare.py,validate.py,proxy_check.py,README.md}`。默认只启动内部服务；公网80/443只在未来明确加入https.yaml时发布，仍须用户批准域名/DNS和必要入站规则。无自签、insecure、正式包明文HTTP或SSH隧道冒充HTTPS。

Docker Hub拉取caddy:2.10.2实际超时（[失败记录](evidence/M2-B2/caddy-image.txt)）。备用 `public.ecr.aws/docker/library/caddy:2.10.2` 拉取成功，[记录](evidence/M2-B2/caddy-image-ecr.txt)中的摘要为`sha256:c3d7ee5d2b11f9dc54f947f68a734c84e9c9666c92c88a7f30b9cba5da182adb`。未来Compose支持显式CADDY_IMAGE选择该固定版本源。没有更改Docker daemon镜像源配置。

## 3. 独立M2-A staging部署与PostgreSQL

- 独立目录：`/opt/qingshiji-m1-test/m2b2-20261118-0308/backend`；首次创建前检查目录不存在。
- Compose项目：`qingshi-m2b2-33ef0c0d62`。
- 新卷：`qingshi-m2b2-33ef0c0d62_pgdata`，不引用原M1.1/M2-A卷。
- PostgreSQL17.4、现有锁定Python/FastAPI依赖；runtime/validation镜像实际构建成功。
- 随机测试数据库密码、Auth Pepper及兼容Mock Token由服务器secrets生成；`private-state`0700、`staging.env`0600，保留服务器本地，不导出到仓库。
- ENVIRONMENT=test、AUTH_MODE=account、PROVIDER=mock、MOCK_MAIL_CAPTURE=true。Access TTL=60秒仅用于staging；生产环境和真实Provider仍被Settings拒绝。没有DeepSeek Key。
- API无宿主ports，DB仅内部private网络，无宿主5432。Caddy与API使用单独proxy网络；API固定172.29.218.3，只信任代理172.29.218.2。prepare检查此网段不与已有Docker网段重叠。

**首次启动FAIL，已修复复验PASS**：现有Settings `allow_real_ai: Literal[False]`不能把环境字符串`"false"`解析为合法字面值，启动失败并保持关闭。staging移除此环境字符串，沿用类型化False默认值；没有放宽校验。原失败日志及结果留在服务器`private-state/evidence`；本地[首次记录](evidence/M2-B2/ecs-validation.txt)保留失败。修复后同项目、同凭据、同卷重跑，不清库，证据目录`evidence-1662a1d753`。

真实Alembic `upgrade head`及重复upgrade成功，当前`0003`，见[migration.txt](evidence/M2-B2/migration.txt)。不是升级原旧卷；该轮没有执行破坏性迁移、down -v或prune。[容器映射/卷](evidence/M2-B2/containers.json)保存镜像ID及精简inspect字段，不导出完整环境变量。

实际停止/重启本轮API与PG后，原Access会话、Refresh、AI逻辑任务仍可查询及继续刷新；实际停止PG时live200、ready/me/任务503，恢复后会话与刷新可用。证据：[重启](evidence/M2-B2/restart-containers.jsonl)、[数据库故障](evidence/M2-B2/outage.jsonl)、[恢复](evidence/M2-B2/restart-recovery.jsonl)。这是数据库持久化与服务故障恢复，不等于异机备份还原；本轮未做pg_dump/pg_restore灾备演练。

## 4. Token、账号API与隔离：实际验证范围

ECS validation容器执行真实PostgreSQL测试：**55 passed、0 skipped、8 warnings，16.93秒**，[完整pytest](evidence/M2-B2/pytest.txt)。包含原账号安全测试及新增4项Uvicorn代理信任边界测试。pytest的Token到期使用注入时钟，不声称自然等待Android上的60秒到期。

真实API容器内HTTP断言共29项，见[baseline](evidence/M2-B2/baseline.jsonl)及上节重启/故障文件。只打印固定检查名、布尔结果，不打印邮箱/密码/Token/验证挑战。

| 场景 | ECS本轮结论 | Android通过受信HTTPS |
|---|---|---|
| 注册、重复注册、邮箱验证、登录、/v1/me | PASS：真实PG pytest及容器HTTP；密钥只从容器私有Mock邮箱读取 | BLOCKED |
| 邮箱未验证不能调用AI（403） | PASS：HTTP真实pending账户验证 | BLOCKED |
| 错误密码/无效或已撤销Access（401） | PASS：PG及HTTP | BLOCKED |
| Access/Refresh到期 | PASS：PG测试注入时钟；不是Android自然到期 | BLOCKED |
| Refresh轮换、旧Token重放及响应丢失后重试 | PASS：真实PG及HTTP；重放撤销整个family | BLOCKED |
| 并发Refresh | PASS：真实PG行锁测试，200/401后族撤销 | BLOCKED |
| App single-flight | 本轮未新测；既有离线实现/结果见M2-B1 | BLOCKED（真实网络） |
| 当前设备退出、全部设备撤销 | PASS：真实PG测试 | BLOCKED |
| 修改/重置密码后旧会话失效 | PASS：真实PG测试 | BLOCKED |
| 429限流/挑战尝试限制 | PASS：真实PG测试 | BLOCKED |
| 服务端503/数据库不可用与恢复 | PASS：真实停止PG及恢复HTTP检查 | BLOCKED |
| API/PG重启后状态保留 | PASS：实际容器重启 | BLOCKED（Android侧故障体验） |
| A/B相同operation_id、跨用户拒绝 | PASS：HTTP两个真实账号同键生成不同任务、跨账号GET404、同账号重放稳定 | BLOCKED |

后端仅从合法Access映射真实user_id，未接受客户端owner替代；业务JSON/OpenAPI和App营养逻辑未变。当前声明的接口路径已检查，与 `backend/openapi.json` 一致。邮箱捕获没有公网读取接口，HTTP检查404；无真实邮件、短信或付费AI。

Android本轮只读ADB检查：设备`9bf4704`、23013RK75C、API35；正式包仍为com.aihealth.mvp 0.3.22/vc38。没有为本轮启动Metro、安装或修改任何App；独立开发包没有被配置成HTTP，也没有将SyntheticAccountBackend测试结果当作ECS账号联调结果。真实HTTPS请求证据不存在，因此不列伪造的请求截图或Request ID。

## 5. 反向代理真实IP与日志安全

检查原`backend/app/auth.py:Auth.rate`只使用ASGI request.client，不盲信任转发头。staging使用Uvicorn `--proxy-headers --forwarded-allow-ips=172.29.218.2`；Caddy覆盖X-Forwarded-For为直接TCP来源，删除Forwarded/X-Real-IP，不配信任任意上游。

**PASS：[真实内部代理探针](evidence/M2-B2/proxy-check.txt)**。临时Caddy容器固定.2，无任何宿主端口；两个临时合成客户端.4/.5，各自经过Caddy和直接向API提交带伪造转发头的请求。真实PG的HMAC限流记录分别为.4/.5各2次，代理.2与伪造198.51.100.99没有对应记录；证明没有把所有人归成代理，也不能绕过限流伪造来源。探针全程**内部HTTP**，不证明TLS证书有效。4项本机/PG测试还覆盖两个受信来源及两个不受信peer。

Caddy validate只校验未来HTTPS配置；内部探针临时将同配置主机名参数设为`http://:8080`。退出时只停止本次临时代理并停止本项目API/PG，不启动公网代理。配置来源策略参照[Caddy官方文档](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)，请求大小限制参照[官方request_body文档](https://caddyserver.com/docs/caddyfile/directives/request_body)。未来加CDN必须重新审核信任链，不能直接信任所有私网。

API不开access log，应用日志保留固定事件/状态/request_id；Caddy无请求访问日志。真实容器日志逐一检查本轮生成的密码、Token、测试邮箱、挑战、配置凭据均无匹配，[结果](evidence/M2-B2/log-scan.txt)。镜像metadata/history未含本轮随机凭据，镜像无.env/私有状态，[镜像检查](evidence/M2-B2/image-secret-scan.json)。这是已知哨兵检查，不宣称全系统取证。没有将私钥、Token、验证密钥或健康数据写入报告。

## 6. 旧APK、签名与Android16/API36准备

| 项目 | 状态 | 实际证据/缺口 |
|---|---|---|
| 0.3.28/vc44正式旧APK | PASS | 实际artifacts文件aapt确认com.aihealth.mvp、code44、target36；用户已确认其为分发基线 |
| 旧APK证书 | PASS | 本轮apksigner验证成功；[证书输出](evidence/M2-B2/apk-certificate.txt)，SHA256 f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e |
| 原签名配置/私钥引用 | BLOCKED | 搜索仓库、Desktop、~/.gradle、~/.android的jks/keystore/credentials文件路径，只发现~/.android/debug.keystore；eas.json没有本机原发行签名引用。未读任何keystore正文，也未发起远端EAS凭据下载 |
| 同签名覆盖升级 | BLOCKED | 尚无原发行签名方式；未重签冒充原证书、未安装旧包到现有正式App |
| API36模拟器可准备性 | PASS（只读条件检查） | Apple ARM64、kern.hv_support=1、磁盘约121GiB可用；官方sdkmanager列出API36 google_apis ARM64镜像 |
| API36安装/运行 | BLOCKED（缺安装前提）/UNVERIFIED（实际运行） | SDK实际路径为/Users/initial512/Android/sdk，当前无emulator、system-images或AVD；只有platform37不等于API36系统镜像。本轮按只读要求未安装 |

[SDK仓库只读查询](evidence/M2-B2/api36-availability.txt)列出 `system-images;android-36;google_apis;arm64-v8a` revision7和emulator37.2.13；命令行工具有SDK XML版本警告，不掩盖。后续隔离模拟器准备命令如下，**本轮未执行安装/创建**：

```sh
"$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" \
  'emulator' 'platforms;android-36' 'system-images;android-36;google_apis;arm64-v8a'
# 安装后确认许可证及镜像完整，再创建独立AVD：
"$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager" create avd \
  -n qingshi_m2b2_api36 -k 'system-images;android-36;google_apis;arm64-v8a'
"$ANDROID_HOME/emulator/emulator" -avd qingshi_m2b2_api36 -no-snapshot
```

创建前检查同名AVD不存在；不要使用强制覆盖参数。仅在该隔离模拟器中安装实际0.3.28旧包并造合成数据，待有同签名候选后做覆盖升级。手机正式包不卸载、不清除、不覆盖；没有读取其私有SQLite或照片。

额外只查询本机debug.keystore的公开证书摘要：[debug证书](evidence/M2-B2/debug-certificate.txt)。其SHA256为D3:A5:D8:FF:5E:5A:E4:C2:AA:89:E8:3C:B5:19:6C:A6:5A:16:59:C8:AF:92:6C:EF:DA:3F:C1:13:BD:80:61:93，与原发行证书不一致，不能拿它冒充同签名候选；未导出任何私钥。

## 7. 命令、修改清单与最终状态

实际核心命令（部署细节及恢复命令见[staging操作说明](../../backend/ops/staging/README.md)）：

```sh
ssh-add -l
ssh -G qingshiji-ecs
ssh-add --apple-load-keychain ~/.ssh/qingshiji_codex </dev/null
ssh -o BatchMode=yes -o PasswordAuthentication=no qingshiji-ecs 'whoami && sudo -n whoami'
# 本机：
cd backend
.venv/bin/pytest -q
.venv/bin/ruff check app tests migrations ops
# ECS新目录：
sudo -n python3 backend/ops/staging/prepare.py
sudo -n env QINGSHI_PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple \
  python3 -u backend/ops/staging/validate.py
sudo -n python3 -u backend/ops/staging/proxy_check.py
```

本机pytest **54 passed、1 skipped、6 warnings，2.12秒**；唯一skip为依赖PG的并发测试，ECS该项实际PASS。[本机结果](evidence/M2-B2/local-pytest.txt)、[ruff](evidence/M2-B2/local-ruff.txt)。ECS55项全通过；8个非失败警告为既有库弃用/Field元数据及非root pytest缓存不可写。未修改App，因此未重复构建正式包或将M2-B1旧UI统计当本轮结果。

本轮新增：staging目录8个配置/脚本/说明（含.gitignore）、`backend/tests/test_proxy.py`、本报告与`evidence/M2-B2`。修改`backend/.dockerignore`排除私有staging状态及旧验收目录。没有改App源码、账号业务实现、OpenAPI、锁定依赖、SQLite、营养公式、正式AI请求路径、版本或签名。工作区此前就有大量改动，不能把所有git diff视为本轮新增；[最终Git状态](evidence/M2-B2/git-after.txt)。

最终ECS现场03:13 UTC：本轮API/PG Exited(0)，临时代理已停止并移除，所有旧项目状态保持；新增卷与5个旧卷全部保留，80/443/8000/5432无监听。随机凭据和测试邮箱留在服务器私有区域，没有导出。构建镜像、证据和卷保留，未清理删除。首次tar上传有macOS扩展属性未知字段警告，解包及后续构建成功，没有视为业务测试失败。

## 8. 尚未解除的阻断与M3判断

**M3：BLOCKED，停止等待审核。** 当前必须先提供/授权测试域名、确认DNS与证书条件，并批准必要入站变更，之后才能实际启用HTTPS、验证证书并进行独立Android包的真实账号矩阵。不得凭本轮内部HTTP PASS宣布HTTPS完成。

此外，同签名旧APK覆盖升级缺原发行签名方式；API36实际运行缺本机Emulator/镜像安装与新AVD；M2-B1列出的真机完整AI在途切换、实际低存储/系统强杀、用户导出与注销后本地访问政策等事项仍未由本轮解除。

本轮真实DeepSeek、真实邮件、短信和付费服务调用均为0。没有发布正式APK、推送Git、改安全组、接入统一AI Key或进入M3。

## 9. 无域名条件下的补充收尾

用户明确要求暂不配置DNS、安全组或公网HTTPS；继续沿用上述独立目录、项目和PostgreSQL卷，不再创建重复环境，不覆盖原有服务。FastAPI、Mock Mailer、Mock AI及迁移均已完成部署准备；测试结束保持容器停止，凭据/数据库卷保留，可按staging说明恢复内部运行。

### HTTPS及证书续期配置检查

- PASS（配置）：Caddy使用域名站点及内置自动HTTPS管理；没有禁用自动续期，不需要额外certbot或cron。证书及ACME状态使用本项目`caddy_data:/data`持久卷，配置状态使用`caddy_config:/config`，挂载可写。
- PASS（配置）：补充`restart: unless-stopped`，用于未来获批启用后的异常恢复；本次不启动该HTTPS服务，也未创建正式证书卷。人工停止的服务不会因该配置自动重新公开。
- PASS（实测）：服务器上合并Compose配置解析、Caddy实际validate通过；合并配置仍确认API和数据库无宿主端口映射。此处使用占位域名仅作无网络校验，没有用其申请证书。
- BLOCKED：无域名无法完成受信证书签发、Android信任链验证；实际续期为UNVERIFIED。未来续期还要求代理运行、DNS持续有效、挑战及CA网络可达、持久存储可写。需在域名就绪后验证首次签发和到期监控，不能以配置检查替代续期实测。

自动续期机制依据[Caddy官方自动HTTPS说明](https://caddyserver.com/docs/automatic-https)，容器持久化及运行策略依据[官方容器说明](https://caddyserver.com/docs/running#docker-compose)。未改服务器DNS、云安全组、主机防火墙或其他生产配置。

### 内部接口补充验证

本次在同一staging内临时启动API/PG，使用新合成邮箱和随机密码进行容器内部HTTP验证：live/ready、未认证/me返回401、注册、通过容器私有Mock邮箱验证、登录及已激活/me；测试后停止本项目容器。验证密钥和Token仅在容器内存中使用，不打印或导出。[补充验证证据](evidence/M2-B2/no-domain-followup.json)记录实际时间与结果。

先前55项ECS PostgreSQL测试及29项HTTP断言仍是本阶段有效证据，本次没有无意义重复全套测试，也没有把这些数量说成本次补充新增。Android真实HTTPS继续BLOCKED。原签名、API36实际运行及M3准入结论不变。完成本阶段准备并停止，等待用户后续域名/DNS条件就绪与审核。
