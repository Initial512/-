# 轻食记 M2-B.1：真实环境集成与数据安全补充验收

检查开始于2026-11-17，最终回归于2026-11-18（Asia/Taipei）。范围：0.3.28/vc44、独立账号开发包 `com.aihealth.mvp.accounttest2`；没有构建或发布正式APK、推送Git、进入M3，也没有覆盖手机正式包。

状态定义：**PASS** 为本轮实际检查通过；**FAIL** 为实际失败（修复后标注复验）；**BLOCKED** 为外部前提缺失；**UNVERIFIED** 为尚未实测。不以本机模拟替代ECS或真实旧APK验收。

## 1. 预检与总体结论

预检：[M2-B1-preflight.md](M2-B1-preflight.md)。HEAD `a8794cea6c2dff1a411e77c111db788de0b392a2`，已有大量M0–M2-B未提交成果，未重置或覆盖它们。[开始工作区](evidence/M2-B1/git-before.txt)与最终状态记录区分了既有改动。

| 项目 | 状态 | 证据/结论 |
|---|---|---|
| ECS现场只读检查 | PASS | M2-A文件、容器及卷存在；保留容器均已停止，不是运行中的账号服务 |
| 受信HTTPS的App→ECS联调 | BLOCKED | 未提供可验证域名/API地址，未发现HTTPS监听及既有代理/证书目录；没有绕过TLS |
| 实际旧正式APK | PASS | 用户确认分发基线为0.3.28/vc44；对应APK存在、签名验证成功 |
| 同签名覆盖升级 | BLOCKED | 未找到原签名keystore、没有隔离模拟器；手机正式包实际为0.3.22，禁止覆盖 |
| Android15/API35独立回归 | PASS（范围见下） | 原生备份恢复、账号管理UI与注册建档门控；不是API36结果 |
| Android16/API36 | BLOCKED | 当前无对应设备、system image和AVD |
| 大量照片/32.6MiB SQLite、WAL快照 | PASS | 129餐、258文件、512行大BLOB表，真实Expo SQLite和文件系统 |
| 低容量/复制错误/校验不一致 | PASS（故障注入） | 不耗尽真实设备磁盘，故障副本保留、拒绝完成 |
| 恢复演练 | PASS | 校验后切到新库/新照片目录；原库和备份保留、重复恢复不增加逻辑数据集 |
| 4类AI任务发送中切换 | PASS（Node真实SQLite+离线transport）；真机UI UNVERIFIED | 没有把Node测试写成Android发送实测 |
| M3准入 | BLOCKED | HTTPS联调、真实旧包升级、API36/完整识别页面矩阵尚缺 |

## 2. ECS、PostgreSQL、HTTPS实际状态

[脱敏现场JSON](evidence/M2-B1/ecs-preflight.json)记录2026-11-17 14:48 UTC的只读结果。Docker29.1.3、Compose2.40.3；最终M2-A项目 `qingshi-m2a-8c15660e53` 的API和PG为Exited(0)。另一个M2-A及M1.1项目也保留停止状态。路径 `/opt/qingshiji-m1-test/m2a-auth-release/backend` 存在Compose/OpenAPI。

已核对最终M2-A API保留配置为127.0.0.1:36347→8000，PG无宿主端口映射；卷 `qingshi-m2a-8c15660e53_pgdata` 及原M1.1各卷均保留。主机无80/443/8000/5432业务监听。未发现 `/etc/letsencrypt/live`、`/etc/nginx`、`/etc/caddy` 或测试目录代理配置；这不证明其他位置绝无证书，而是没有具备验证条件的HTTPS地址。

本轮没有启动/迁移任何ECS数据库，没有创建公网注册、邮件管理或PostgreSQL端口，没有修改安全组、旧卷、原服务。缺少受信HTTPS时按要求停止真实公网联调，不部署自签证书、不设置insecure、不把SSH/HTTP隧道当HTTPS，不启用收费邮件。M2-A以往PG验收仍见原报告，不能算本轮App集成通过。

### 真实账号API验收矩阵

以下全部以“App通过受信HTTPS连接本次ECS”为判定条件：

| 场景 | 状态 |
|---|---|
| 注册、邮箱验证、登录、GET /v1/me | BLOCKED |
| Access到期、Refresh轮换、并发single-flight | BLOCKED |
| 当前设备退出、全部设备撤销、修改密码及旧会话失效 | BLOCKED |
| 503/服务端不可用、网络恢复、已撤销会话访问 | BLOCKED |

真实公网HTTPS请求数为0。没有通过公网端点获取验证密钥。本机Mock邮箱UI和注入错误测试见后文，明确不替代此表。

11月18日最后一次SSH只读复查返回 `Permission denied (publickey,password)`；BatchMode及禁止密码认证保持启用，没有尝试密码。复查发现SSH agent没有已加载身份。因此服务器状态结论以已保存的11月17日现场为准，11月18日当前状态为UNVERIFIED，不能把此前停止状态冒称为刚刚重验。需要恢复密钥agent后再检查。

## 3. 旧APK升级材料与阻断

实际文件 `health-ai-app/artifacts/轻食记-0.3.28-vc44-release-arm64.apk`：

- 包名com.aihealth.mvp，versionName0.3.28，versionCode44，targetSdk36，minSdk24。
- apksigner验证成功，签名证书SHA256：`f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`。
- [证书输出](evidence/M2-B1/apk-certificate.txt)、[APK文件SHA256](evidence/M2-B1/apk-sha256.txt)。证书指纹不是可签名的私钥。

只读dumpsys确认手机正式安装为0.3.22/vc38。用户已明确分发基线为0.3.28/vc44，因此未拿手机0.3.22或其他早期APK替代升级基线。仓库未找到原发行keystore/credentials；没有同签名的新隔离升级候选，也没有已安装模拟器。未安装旧正式APK、未覆盖现有正式包、未pm clear或卸载。

**BLOCKED**：旧APK合成记录→同签名覆盖→Schema/照片/BYOK/营养校验→关联与A/B隔离。旧APK实际运行SQLite Schema和照片结构 **UNVERIFIED**；源码当前迁移v1–v11只是静态信息。本轮原生快照的schema_migrations=11不能冒充正式旧包升级证明。

解除条件：原签名keystore的安全本机路径/可用签名方式，以及隔离设备或模拟器。不得在聊天中发送密码或私钥。无需再次确认基线，已确认为0.3.28/vc44。

## 4. 数据安全发现、必要修复与回归

| 发现 | 修复与定位 | 状态/回归 |
|---|---|---|
| 原备份整文件读取照片/SQLite SHA，随历史增长占用内存 | `application/accounts/streamHash.ts`、`infrastructure/accounts/nativeRuntime.ts`：64KiB读取+增量SHA256，finally关闭句柄，检查短读/增长/大小变化 | PASS；13个边界长度与Node crypto对照、64MiB+7字节生成流；真机32.6MiB快照再次校验一致 |
| 无空间预检 | `backupSafety.ts`：至少2×数据库逻辑页大小+照片总字节+32MiB余量；复制前再检查剩余照片量，容量未知失败关闭 | PASS；Node边界、真机注入0字节，创建目录前拒绝。不是实际ENOSPC/磁盘耗尽 |
| 部分备份不可明确辨认 | 全新不可覆盖UUID目录，status copying/complete/incomplete；只有完成清单可恢复，旧无status清单兼容时仍做全部校验 | PASS；实际复制故障、篡改目标副本、incomplete恢复拒绝，副本全部保留 |
| 同名目录失败路径可能改写旧备份status | 只在本次成功创建目录后写失败标记；已有目录碰撞直接拒绝 | PASS；原生注入同一个backupId，manifest/status字节保持不变 |
| Android SQLite绝对路径不总是File URI | `infrastructure/accounts/sqlitePaths.ts`统一转换，用于恢复目标与archiveGuard | 初测FAIL；修复后PASS。Node路径测试及真机已认领legacy保护均通过 |
| 恢复工具缺失 | 新增校验恢复primitive、`dataset_restores`日志及`dataset_active_restores`选择表；先新建私有候选，最后事务切换，不改旧库owner或删除原件 | PASS；见实际演练与重试回归 |
| 注销弹窗前密码被run清空 | `features/accounts/AccountScreen.tsx`：确认步骤不提前清密码，真正提交后再清 | 初测FAIL；修复后UI回归及真机注销通过 |
| 用户补充：未注册不能建档，入口同时出现建档按钮 | Welcome游客只保留“注册 / 登录后建档”；AppRouter拦新档案路由；HealthPlanning保存用例二次校验注册身份 | PASS（自动化）；最终真机证据见第6节 |

所有修复未改变营养公式、识别JSON、Prompt、采纳算法、正式AI出口、App版本或正式Android网络策略。既有普通照片FileOps的压缩图SHA仍沿用原实现；本轮分块修复针对可能很大的账号备份/恢复文件，不宣称全App所有字节读取均已流式化。

## 5. 原生备份恢复演练

[11项原生结果](evidence/M2-B1/native-backup-checks.json)、[恢复摘要](evidence/M2-B1/native-backup-summary.json)、[PASS截图](evidence/M2-B1/native-backup-pass.png)、[最终保护复测](evidence/M2-B1/native-backup-postchecks.json)。

在独立包已有合成A的legacy库，使用原submitPhoto生成128餐/照片，保留原1餐，合计129餐、258张主图/缩略图。添加仅测试用 `account_backup_b1_blobs`：512×65536字节；快照实际34,193,408字节。此表仅存在隔离测试数据，不是正式健康migration。

打开第二个原生SQLite连接，journal_mode=WAL、wal_autocheckpoint=0，提交大BLOB更新并保持连接打开。原生backupDatabaseAsync快照含全部512行；复制并逐文件分块校验，随后恢复新数据集 `7da90ffe-e2e9-484d-a081-078febfb30ad`。全部餐食、档案/计划快照和照片校验一致，旧库和原照片仍在。新旧根目录都不成为其他账号/游客可用的库。

恢复步骤为：验证manifest结构/路径/摘要→备份SQLite/全部照片校验→容量预检→事务预留唯一(owner,backup)候选→复制到新库、新photos根（已有候选只接受完全一致的文件，不覆盖坏副本）→integrity_check、逐表行数、local_saved照片覆盖检查→verified→事务切换active restore映射。原datasets与owner、原备份不修改。

`DatasetRegistry.owned()`优先使用已提交恢复映射；guest排除全部恢复候选。原legacy仍属于A，不能重新认领。恢复后的A继续使用原legacy SecureStore作用域，不复制或导出BYOK秘密；新照片与数据库使用独立根目录。真实BYOK值没有读取或输出，因此原正式包BYOK兼容依旧随升级项BLOCKED。

重试验证：同owner/backup恢复重复执行仍返回同一个候选；Node实际关闭/重开SQLite后恢复preparing日志，无重复逻辑数据集、A原数据不变、B拒绝、游客隔离。真机M2-B此前关联强杀证据未重标成本轮恢复强杀；本轮恢复过程中系统强杀/断电 **UNVERIFIED**。未完成照片副本与损坏副本保留incomplete，不能恢复。

最终优化后的32.6MiB文件哈希真机耗时27,625ms、读取块64KiB，降低了文件内容峰值内存，但纯JS哈希仍有明显CPU耗时。未宣称达到多GB或低端2GB手机性能目标。未触发真实磁盘耗尽；设备至少512MiB可用时才允许生成受限测试集。

### 可执行复现与恢复入口

```sh
cd health-ai-app
scripts/accounts/stage-device-test.sh
# 使用脚本输出的新目录，已有独立开发包可直接加载JS；不覆盖正式包
APP_VARIANT=development EXPO_PUBLIC_ACCOUNT_DEV=true EXPO_PUBLIC_ACCOUNT_DIAGNOSTICS=true \
EXPO_PUBLIC_PHOTO_TEMP_PROTOTYPE=false EXPO_PUBLIC_INTERNAL_BUILD=false \
npx --no-install expo start --dev-client --port 8087 --localhost
adb reverse tcp:8087 tcp:8087
adb shell am start -a android.intent.action.VIEW \
  -d 'exp+app://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8087' \
  com.aihealth.mvp.accounttest2
```

首次先完成原A/B合成历史检查，再使用“备份与恢复补充验收”。完成标记存在后该按钮只运行不覆盖/不完整副本/最终哈希复测，不重复造数据。入口同时校验开发标志和原生测试包名，正式包无法运行。恢复primitive只接受当前本机账号对应的已认领legacy，要求旧数据集关闭。此工具仅供隔离演练，不是通用用户导出UI。

候选中若已经存在损坏目标文件，恢复会拒绝覆盖并保留副本；本轮没有实现对损坏候选的一键重新建副本。维护者应先保留现场并审核新恢复尝试，禁止删除registry/WAL、覆盖原库或清App强行重试。多GB、损坏registry、系统断电和人工灾备仍UNVERIFIED。

## 6. Android账号UI、注册建档与任务回归

实际设备：23013RK75C，Android15/API35；测试包accounttest2。没有新建正式APK，使用此前独立原生开发包加载本轮JS；原com.aihealth.mvp、.dev及其他应用未覆盖。

| 场景 | 状态与实际范围 |
|---|---|
| 新合成账号注册、邮箱验证、登录、空数据集 | PASS：真实Android页面，本机Mock邮箱私有验证；无邮件网络 |
| A退出，空游客/新账号看不到A；恢复后A档案可读 | PASS：实际UI及原生恢复断言；M2-B原A/B完整记录另见原报告，不混作本轮重跑 |
| 忘记密码→Mock重置→新密码登录 | PASS：真实页面操作 |
| 修改密码→退出→修改后密码重新登录 | PASS：真实页面操作 |
| 退出所有设备→重新登录 | PASS（本机Mock服务）；真实ECS跨设备撤销仍BLOCKED |
| 注销二次确认→返回游客；不清本机库 | PASS：修复后真机操作；[确认页](evidence/M2-B1/ui-delete-confirm.png) |
| 未注册不能新建档案 | PASS：自动化拒绝游客保存；最终真机游客仅显示注册入口，注册页没有建档按钮；已注册可建档，旧记录仍可读/编辑 |
| Token到期/并发刷新/远程撤销/401/403/429/503/网络恢复 | PASS（离线自动化）；真实Android网络/服务端会话仍BLOCKED或UNVERIFIED |
| 拍照、相册追加、重识别、局部纠正发送中切换 | 4项Node回归PASS：真实SQLite、原submitPhoto/append/queueCorrection/jobRunner、阻塞离线响应+取消、lease拒绝迟到写、B库0行、uncertain后localOnly不重发 |
| 真机识别/加载/详情/每日小结完整交互矩阵 | UNVERIFIED；独立包原生transportGate拒绝真实AI，未放开或修改正式出口以制造在途请求。Node测试不能替代页面实测 |

`__tests__/account-task-isolation.test.ts`四类用例都保留A原营养明细数量，B不接收A记录；并非只验证一个假的状态枚举。没有真实DeepSeek调用或统一Key。

最终真机证据：[游客仅注册入口](evidence/M2-B1/ui-guest-registration-only.png)、[注册页无建档](evidence/M2-B1/ui-register-no-profile.png)、[真机断言](evidence/M2-B1/ui-registration-gate.json)。

用户本轮新增规则仅在账号开发模式启用：无注册身份的游客无法创建新档案；欢迎页只显示一个“注册 / 登录后建档”，不会同时显示“开始建档”。已注册并缓存的本机身份仍按原离线政策使用；未额外要求邮箱验证才能本地建档。原未关联历史的查看/编辑保留。默认正式账号开关仍关闭，未把此开发规则提前发布给正式用户。

## 7. 自动化命令与结果

```sh
cd health-ai-app
node --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
  __tests__/account-backup-safety.test.ts __tests__/account-task-isolation.test.ts __tests__/accounts.test.ts
npm run verify
cd ..
git diff --check
```

最终结果摘要：[verification-summary.json](evidence/M2-B1/verification-summary.json)。完整日志：[frontend-verify.txt](evidence/M2-B1/frontend-verify.txt)。798项Node：796 PASS、2既有skip、0失败；36 suites / 365项UI PASS。typecheck、lint、架构、secret扫描和production Metro包审计PASS；bundle 2,969,833字节，诊断模块已替换，无诊断标记。正式Metro包审计不是构建/发布正式APK。

新增安全测试7项（含注册建档门控）、任务隔离4项；账号UI从3项扩展到8项。原帐号核心16项继续通过。期间发现并修复的注销失败与路径失败如第4节，不将中间失败计作最终通过。新增测试曾遇到TS Promise类型和Jest动态import/mock加载顺序问题，已修复测试写法并全量复验。

后端在11月17日实际本机执行pytest为50 passed、1 skipped（PG并发行锁）、6警告；不是新一轮ECS验收。11月18日临时Python目录清理使已有venv链接失效，首次重跑exit127；恢复同版本临时Python后再次执行，最终50 passed、1 skipped、6 warnings，2.26秒，见[backend-pytest.txt](evidence/M2-B1/backend-pytest.txt)和[运行时恢复记录](evidence/M2-B1/python-runtime-restore.txt)。不修改依赖锁或服务器环境。

## 8. 产品安全策略检查

| 行为 | 当前实现（保持原策略） |
|---|---|
| 离线缓存身份 | SecureStore缓存owner用于该账号已关联本机数据；不代表仍可访问服务端 |
| 远程撤销 | 在线认证失败清凭据、要求重新登录；缓存owner的本地数据仍可看，不自动擦库 |
| 主动退出 | 清本机会话身份，旧数据保留，切到隔离游客库；不会触发clearData |
| 账号注销 | 服务端会话撤销/30天策略不变；客户端本地数据保留且不释放给B，账号不能再登录时的用户访问/导出政策仍待确认 |
| 用户可执行导出 | 当前没有正式的用户健康数据/照片导出UI；本轮内部恢复工具不是该功能，不冒称已实现 |
| 新建档案 | 用户本轮明确要求注册前不允许；开发模式UI+保存用例双重拦截；已有历史不删除 |

没有擅自加入离线身份期限、远程擦除、生物识别锁、每账号数据库加密或注销后删除本地数据。

## 9. 本轮修改清单

以下是相对预检时M2-B工作区的增量；Git尚未提交，不能把整个git diff都当本轮修改。

新增：

- `health-ai-app/src/application/accounts/streamHash.ts`、`backupSafety.ts`：增量摘要与容量/manifest验证。
- `health-ai-app/src/infrastructure/accounts/sqlitePaths.ts`：SQLite目录URI归一化。
- `health-ai-app/src/application/accounts/backupDeviceChecks.ts`：受独立包名保护的原生合成恢复和故障注入。
- `health-ai-app/__tests__/account-backup-safety.test.ts`、`account-task-isolation.test.ts`：安全与任务回归。
- 本预检、验收报告与 `docs/backend-migration/evidence/M2-B1/`。

修改：

- `application/accounts/datasets.ts`：仅追加恢复注册表/日志，保留原datasets/claims/owner数据。
- `infrastructure/accounts/nativeRuntime.ts`、`application/accounts/runtime.ts`：备份/恢复、分块摘要、容量/碰撞保护、恢复凭据作用域。
- `infrastructure/accounts/archiveGuard.ts`：File URI修复。
- `app/accounts/AccountDeviceChecks.tsx`：内部演练按钮；`application/accounts/deviceChecks.ts`仅为旧历史合成fixture明确绕过新建档门控。
- `features/accounts/AccountScreen.tsx`、`__tests__/ui/accounts.test.tsx`：注销确认修复及8项账号/入口回归。
- `features/me/StaticScreens.tsx`、`app/screens/AppRouter.tsx`、`application/deps.ts`、`application/healthPlanning.ts`、`bootstrap/composition.ts`：用户新增注册建档要求，仅账号开发依赖启用。

未修改backend源码/迁移/Compose、正式版本/签名/网络策略、正式AI请求路径、健康表migration、Prompt和营养算法；未推送Git。开始/结束工作区证据均保留。

## 10. 未完成与准入判断

**M3：BLOCKED，停止等待审核。** 必须补齐受信HTTPS地址、M2-A staging真实App联调；提供原签名及隔离升级环境以验收0.3.28旧正式包；安排API36及真机完整识别交互矩阵。多GB/低端内存、实际ENOSPC、恢复中系统强杀、损坏候选/registry灾备、正式用户导出和注销后本地访问政策仍未完成。

本轮PASS仅适用于明确列出的设备、合成数据和故障注入。没有将本机Mock描述为真实服务器；没有修改安全组、开放数据库/Mock邮箱管理、调用真实DeepSeek或真实邮件/短信。

有限哨兵隐私检查见[privacy-check.json](evidence/M2-B1/privacy-check.json)：当前独立测试进程中已知合成密码/邮箱、Token字段及照片编码匹配0，SecureStore无已知密码/邮箱明文；不宣称完整系统取证。测试结束已停止本项目Metro和独立测试包；复查8087转发已不存在，未改其他转发。所有数据库、原照片、备份和失败副本保留。
