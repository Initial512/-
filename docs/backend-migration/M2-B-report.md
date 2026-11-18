# 轻食记 M2-B：App 账号接入与本地多账号隔离

验收日期：2026-11-17（Asia/Taipei）。App 基线 0.3.28。范围为开发开关下的 Android 账号与本地数据集；完成后停在 M2-B，等待审核。

## 1. 结论与证据边界

**已实现并测试**：独立账号 API Client、不透明 Token 会话管理、账号页面、每账号独立 SQLite/照片根目录、历史关联前原生一致性备份和持久恢复日志、切换时完整业务子树卸载及旧连接租约失效。默认正式功能关闭。没有新增健康云同步表，没有迁移正式 AI 请求路径，没有配置真实 Key、邮件或支付。

**实际验收**：macOS 本地自动化；Android 15 / API 35、型号 `23013RK75C` 的 USB 真机。独立应用 ID `com.aihealth.mvp.accounttest2`，本机合成认证服务和合成照片。设备原有 `com.aihealth.mvp`、`.dev` 的数据未读写、未覆盖安装、未清除。早期另一个独立包 `.accounttest` 的测试数据也保留。

**未验证**：正式旧安装 APK 升级、真实 HTTPS 服务联调和真实邮件投递、飞行模式下的实际无线断网、大规模/低存储迁移、完整账号管理页面的逐项真机回归。不能据此宣称正式用户升级或公网账号可上线。M3 准入结论见第 11 节。

主要证据：[自动化结果摘要](evidence/M2-B/verification-summary.json)、[真机16项结果](evidence/M2-B/device-checks.json)、[真机诊断截图](evidence/M2-B/device-checks.png)、[UI检查](evidence/M2-B/ui-checks.json)、[账号页](evidence/M2-B/ui-account.png)、[A恢复页](evidence/M2-B/ui-a-restored.png)、[新账号空数据页](evidence/M2-B/ui-new-account-empty.png)、[日志/安全存储检查](evidence/M2-B/privacy-check.json)、两份 [备份1](evidence/M2-B/backup-manifest-1.json) / [备份2](evidence/M2-B/backup-manifest-2.json)。这些文件只有合成数据；诊断断言总数16，其中最后一项为完成标记。

## 2. 阅读与源码审计

已读取 M0、实施方案、M1、M1.1、M2-A 报告、`backend/openapi.json` 及现有实现。以下路径均相对仓库根，`src/` 指 `health-ai-app/src/`。

| 已验证事实 | 源码证据与本阶段处理 |
|---|---|
| 原健康库为单例 `health_data.sqlite`，迁移启用 WAL | `src/infrastructure/persistence/expoSqlite.ts`、`migrations.ts`（v1–v11）。不改变健康表；账号模式改用独立原生连接并运行原迁移 |
| 档案 local ID 与营养计算依赖库内部状态 | `src/application/healthPlanning.ts`、原 migrations。保留原 ID、公式和结果；数据库文件隔离，无临时 WHERE owner 过滤 |
| FileOps 与数据库保存相对照片路径，原生 promoteJpeg 固定写原 photos 目录 | `src/infrastructure/photos/expoFileOps.ts`、`modules/photo-temp`。保留 legacy 原路径；新数据集将已编码原生临时 JPEG 复制到自己的根目录，再沿用原临时资源释放流程 |
| 恢复、重拍、追加、纠正与费用同意属于原数据库事务 | `src/application/jobRunner.ts`、`retakeRecovery.ts`、`recoveryCoordinator.ts` 和 persistence repositories。注入不可变的库/文件依赖；不更改采纳和营养业务 JSON |
| 原任务存在发送不确定状态，不可因启动/切换自动重发 | `src/application/jobRunner.ts`、`src/app/useJobQueue.ts`。卸载中止当前 controller，维护屏障等待旧作业收尾；继续保留 delivery_uncertain/localOnly 策略 |
| 根 App 管理唯一 Android 返回键监听 | `App.tsx`。账号页面通过 Context 注册返回处理，未新增第二个 BackHandler 监听 |
| 原 SecureStore 是 BYOK 存储 | `src/infrastructure/secrets/apiKeyStore.ts`。账号用新键，旧键不覆盖；新数据集的 BYOK 使用独立前缀 |
| 每日小结是本地计算 | `src/features/records/DietSummary.tsx`。未改成 AI 功能 |

## 3. 新增和修改文件

新增：

- `src/application/accounts/api.ts`：HTTPS Client、响应验证、分类错误。
- `src/application/accounts/session.ts`：Token 生命周期和 generation fence。
- `src/application/accounts/datasets.ts`：注册表、关联日志、连接租约。
- `src/application/accounts/mock.ts`：离线合成账号服务，独立 SecureStore 槽位。
- `src/application/accounts/context.tsx`、`runtime.ts`：UI入口和应用层运行时出口。
- `src/infrastructure/accounts/nativeRuntime.ts`：原生 SQLite、备份、带根目录的依赖。
- `src/infrastructure/accounts/archiveGuard.ts`：关闭开发功能时，禁止把已认领的旧库暴露成游客库。
- `src/config/accountFlags.ts`：默认关闭，要求 `__DEV__` 且显式 `EXPO_PUBLIC_ACCOUNT_DEV=true`。
- `src/app/accounts/AccountBoundary.tsx`：启动恢复、关联选择、切换屏障和整树重挂载。
- `src/features/accounts/AccountScreen.tsx`：登录、注册、验证、找回/重置、修改密码、账号资料、单设备/全部退出、注销二次确认、首次历史选择。
- `src/application/accounts/deviceChecks.ts`、`src/app/accounts/AccountDeviceChecks.tsx`、`AccountDeviceChecksDisabled.tsx`：受独立包名及开发标志双重限制的真机合成验收。
- `health-ai-app/__tests__/accounts.test.ts`、`__tests__/ui/accounts.test.tsx`：16项账号核心测试、3项账号UI测试。
- `health-ai-app/scripts/accounts/stage-device-test.sh`：在新临时目录准备独立测试工程，保留本地原生模块。
- 本报告及 `docs/backend-migration/evidence/M2-B/` 证据。

修改：

- `health-ai-app/App.tsx`：开发功能懒加载包装、唯一返回键分派。
- `src/bootstrap/composition.ts`：仅账号开发模式注入数据集依赖及离线 AI transport；正式模式仍使用原依赖。
- `src/app/useJobQueue.ts`：组件卸载中止当前任务。
- `src/features/me/StaticScreens.tsx`：开发账号入口、账号资料入口和开发模式隐私说明；空数据集也能管理已登录账号。
- `src/infrastructure/photos/expoFileOps.ts`：工厂式根目录；legacy 导出保持原语义。
- `src/infrastructure/persistence/expoSqlite.ts`：打开旧库前执行已认领保护。
- `health-ai-app/metro.config.js`、`scripts/architecture-audit.ts`：正式包替换真机诊断模块。
- `health-ai-app/__tests__/wave1-guards.test.ts`：只允许 `accountFlags.ts` 使用集中开发门控，其余原保护继续生效。

本阶段未修改 `backend/`、App 健康 migrations、食物解析/营养计算、Prompt、采纳协议或正式 Android 包配置。没有新增 npm 依赖。

## 4. API 与 Token 生命周期

合约来源：`backend/openapi.json` 和 M2-A 已实现 `/v1/auth/password/change`。账号 Client 独立于既有 AI Client，不向服务器发送客户端 user_id。

| 方法与路径 | 客户端请求正文/行为 |
|---|---|
| POST /v1/auth/register | email、password；accepted不当成自动登录 |
| POST /v1/auth/verify-email | token；待验证用户可登录查看 /me 和验证入口 |
| POST /v1/auth/login | email、password、device_id；再用 Access 读取 /me，校验后才选数据集 |
| POST /v1/auth/refresh | refresh_token；single-flight |
| POST /v1/auth/logout | Bearer，空对象；本地退出与远程撤销分别处理 |
| POST /v1/auth/logout-all | Bearer，空对象；过期时尝试刷新后撤销 |
| POST /v1/auth/password/forgot | email；泛化提示 |
| POST /v1/auth/password/reset | token、password；成功清当前会话 |
| POST /v1/auth/password/change | current_password、password；成功清当前会话 |
| GET /v1/me | Bearer；id、email（可null）、status |
| DELETE /v1/me | Bearer + password；二次确认，清会话，不清本机数据 |

Access/Refresh 完全不透明，不拆分 JWT、不解析声明。Access 只在内存，按服务端 expires_in 提前5秒刷新。Refresh 和必要缓存资料写入 SecureStore 的单个 JSON 信封 `qingshi_account_session_v1`。写入串行，generation 在登录/退出改变，迟到成功结果不得恢复旧会话。

刷新在发出请求**之前**持久化 rotating，并移除旧 Refresh；成功后原子替换整个信封。响应丢失、网络错误或进程在中途结束，下次要求重新登录，不重放旧 Refresh。代价是一次不确定故障会要求重新登录；不会清本机数据。并发已发 Access 请求遇401，复用已经更新的 Access，最多刷新重试一次。403、429、网络、5xx不走无限重试。HTTP 超时15秒，拒绝 HTTP、URL凭据/查询串/片段和重定向；不把服务端原始错误正文显示或记录。

缓存身份保留用于离线查看该账号已有关联数据；远程撤销后凭据失效并提示重新登录，本机记录保留。显式退出则清缓存身份并切换游客数据集。断网退出若远程撤销未确认，界面明确提示。注销不释放已认领历史给其他账号。

本机 Mock 只用于合成验收，状态在另外的加密 SecureStore 槽位，密码仅测试摘要；不是生产 Argon2/限流实现。验证/重置密钥只由本机私有测试控制取得，没有公网接口、日志或URL。生产邮箱/限流由 M2-A 服务负责。

## 5. 数据集、照片、历史关联

```text
SQLite/account_registry.sqlite
  datasets(dataset_id PK, owner_user_id UNIQUE nullable,
           db_name UNIQUE, root UNIQUE, legacy)
  dataset_claims(dataset_id PK, owner_user_id,
                 stage: backing_up / verified / committed, manifest_json)
SQLite/health_data.sqlite                 # legacy，原地保留
SQLite/dataset_<random-uuid>.sqlite        # 每账号或游客独立库及其WAL/SHM
files/photos/...                          # legacy，URI不变
files/datasets/<uuid>/photos/...          # 新账号照片
files/account-backups/<backup-id>/health.sqlite
files/account-backups/<backup-id>/photos/...
files/account-backups/<backup-id>/manifest.json
```

每个 owner 至多一个数据集。每次登录未知 owner，明确选择“关联现有记录”或“空数据集”。旧库已认领/被别的账号预留时不提供关联按钮。退出后，已认领旧库不再作为游客库，使用独立游客库。未登录的原有用户仍可查看未关联旧记录，认证故障不清库、不要求先迁移。

关联步骤：关闭业务UI和旧连接 → 持久记录 backing_up 及预留 owner → 原生 `SQLite.backupDatabaseAsync` 复制包含已提交 WAL 的一致快照 → integrity_check、逐表行数比较、local_saved照片存在检查、全部照片和缩略图复制/大小/SHA256校验 → 关闭快照后计算数据库SHA256、写manifest → verified → 单事务设置 owner 并 committed。源数据库和照片不移动、不删除；不直接复制仍打开的 sqlite 主文件。实际两份manifest显示：schema_migrations=11，meals=1、meal_photos=1、ai_jobs=1、health_profiles=1、nutrition_plans=1；两张主/缩略照片均保留校验信息。

崩溃恢复：从持久注册表找预留owner，只有该账号可继续，重新生成完整备份再提交；旧备份保留。未完成关联不能改选空库绕过恢复，避免锁死/孤立历史。失败不提交 owner，不删除源文件。照片不存在或校验失败则关闭提交并提示检查。

**回滚/恢复方案**：

1. 未提交关联时重启开发App、登录原预留账号继续；保留原库和所有备份。不手工删除注册表或 WAL。
2. 已提交后优先使用带同一注册表/隔离保护的修复版本。关闭开发标志的本版本会拒绝把已认领legacy当游客打开。
3. 不支持直接降级到完全不认识注册表的旧二进制；它可能绕过隔离。不得用删除registry、清App或覆盖health_data.sqlite的方式回滚。
4. 数据损坏时先保留完整私有目录与SecureStore关联状态，停App后由恢复版本把已校验快照还原到**新的**数据集并重验照片/行数，再经用户审核原子切换注册表。此人工恢复工具尚未实现，不能宣称已演练灾难恢复。

大数据快照/照片哈希目前会读取文件内容到内存；在2GB级历史/低空间设备上的压力与磁盘容量预检尚待专项验收。失败保留源文件，但可能保留部分备份，占用空间；没有自动清理旧备份或用户数据。

## 6. 切换与任务安全

`AccountBoundary` 先停止渲染整个原 AppContent，等待 effect 清理和维护屏障。useJobQueue abort 后，原不确定发送通过既有事务记账；数据集 lease 停止接收新工作，等待已开始操作结束，再 `closeAsync`。新库迁移和选取完成后重建业务子树，导航、详情、食谱对话、照片引用均重新初始化。账号页覆盖期间底层视图 display:none，避免无障碍树读到背后档案。

DB/FileOps/KeyStore 代理捕获原 lease 和根目录，绝不把旧对象改指向新库；旧网络/压缩回调不能写入B。同步 toUri 只是对原根目录的纯映射，允许最后一次卸载前渲染，异步读写仍拒绝。原生图片缓存没有增加全局清除；通过卸载引用和不同URI隔离，不宣称对操作系统内存作密码学擦除。

开发 Fast Refresh 将原生运行时放在 globalThis，初始化先 quiesce，避免热重载丢失旧连接或同时刷新。改变后端地址需要冷启动。维护屏障期间不启动新识别。旧AI任务保存在原库，切换/重启不自动恢复收费发送。Core测试直接运行既有 jobRunner，取消后检查 delivery_uncertain，再 localOnly 执行不会产生第二次发送。

## 7. 自动化实测

环境：Node v24.22.1、npm 11.19.1，已有锁文件依赖；没有额外联网安装。最后源码检查成功：

```sh
cd health-ai-app
node --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON __tests__/accounts.test.ts
npm run verify
bash -n scripts/accounts/stage-device-test.sh
scripts/accounts/stage-device-test.sh
cd ..
git diff --check
```

| 检查 | 实际结果 |
|---|---|
| 账号核心定向测试 | 最终16项，通过；包含12并发刷新、过期Access、响应丢失、rotating崩溃、远程撤销、迟到结果、重置/注销、真实Node SQLite A/B与恢复、原jobRunner不确定发送、HTTP字段/错误脱敏 |
| `npm run verify` typecheck/lint/architecture | 通过 |
| Node全量 | 787项：785通过，2项既有跳过，0失败 |
| Jest UI全量 | 36 suites / 360 tests 全通过；其中账号UI3项 |
| secret scan | 通过 |
| Android正式模式bundle审计 | 通过，2,957,823 bytes；四个正式替换模块，无诊断标记 |
| staging脚本 | bash语法通过；实际创建新临时目录，保留原生模块，未自动安装/覆盖设备App |
| diff whitespace | 通过 |

测试详细用例见 `__tests__/accounts.test.ts` 和 `__tests__/ui/accounts.test.tsx`。错误分类覆盖401/403/429/503/网络；未验证邮箱可登录并验证，与M2-A一致。没有在本阶段把App AI接到账号后端；未验证邮箱的付费AI拒绝仍是服务端边界。

过程中曾在仓库根而非 `health-ai-app` 运行 npm verify，返回缺少该根 package.json，随后切到正确目录成功；不计作通过。完整最终日志保存在本机 `/tmp/qingshi-m2b-verify-final.log`，关键结果摘录已在本报告列明。

## 8. Android 真机实测与复现

实际构建在 `/tmp/qingshi-m2b-device`，没有生成/修改正式App的原生工程。首次隔离构建遗漏本地 modules 的 android 目录，导致 NativeConfig 不可用；修复staging保留原生模块并重新构建，最终Gradle BUILD SUCCESSFUL（约30秒）。通过 `adb install` 仅安装独立测试包；签名不兼容时禁止卸载清数据，应停止检查。

最终运行过的核心命令：

```sh
adb devices
# 新工程可用脚本输出的目录替换下面 /tmp/qingshi-m2b-device
cd /tmp/qingshi-m2b-device
APP_VARIANT=development npx --no-install expo prebuild --platform android --no-install
cd android
./gradlew :app:assembleDebug -PreactNativeArchitectures=arm64-v8a --console=plain
adb install -r app/build/outputs/apk/debug/app-debug.apk
cd ..
APP_VARIANT=development EXPO_PUBLIC_ACCOUNT_DEV=true EXPO_PUBLIC_ACCOUNT_DIAGNOSTICS=true \
EXPO_PUBLIC_PHOTO_TEMP_PROTOTYPE=false EXPO_PUBLIC_INTERNAL_BUILD=false \
npx --no-install expo start --dev-client --port 8087 --localhost
# 另一个终端；只转发本地USB，不开放Mock服务公网端口
adb reverse tcp:8087 tcp:8087
adb shell am start -a android.intent.action.VIEW \
  -d 'exp+app://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8087' \
  com.aihealth.mvp.accounttest2
# 点击 开始/继续验收，看到 KILL_READY 后才强制停止
adb shell am force-stop com.aihealth.mvp.accounttest2
# 同一deep link重启，点击 开始/继续验收，直至PASS
adb exec-out run-as com.aihealth.mvp.accounttest2 cat files/account-device-results.json
adb shell getprop ro.build.version.release
adb shell getprop ro.build.version.sdk
```

此开发 APK 的 Metro HTTP 仅用于USB调试 JS，账号 HTTP Client 始终要求HTTPS；未在正式Android包启用明文HTTP。诊断入口只允许独立测试包和双开发标志；正式Metro解析替换成空模块。离线合成账号模式不需要 ECS，不对公网开放任何端口。

| 任务要求 | 证据与结果 |
|---|---|
| 新安装注册/邮箱验证/登录 | 真实UI操作合成 `synthetic-ui@example.com`，仅本机验证信息，成功 |
| 旧版历史保留 | 在隔离App原legacy库用原submitPhoto/healthPlanning生成1餐+档案+计划，11版schema；照片/快照校验通过。**不是**真实旧APK覆盖升级 |
| 关联A，A退出/B登录，再A返回 | 原生诊断16项通过：B空库/无A档案、照片独立，A照片SHA和档案计划恢复，B记录不出现在A |
| 关联中强杀进程 | KILL_READY后实际 `am force-stop`；重启恢复预留owner，另一账号不能认领，两份备份均保留 |
| UI切换 | A退出回空游客，新账号只显示空数据集选项；返回A显示64kg/2230kcal |
| Token持久恢复 | 真机SecureStore恢复并轮换；其他设备撤销/并发/丢响应由自动化注入验证 |
| SQLite/照片路径 | 真实Expo SQLite、WAL备份、照片SHA、原URI和新namespace均通过；所有历史版本组合升级未穷举 |
| AI迟到/自动重发 | 真机旧连接租约拒绝迟到写；Node原jobRunner发送中取消保持uncertain，不自动重发 |
| 日志/安全存储 | 只读当前测试进程日志，已知合成密码/邮箱、Token字段/照片编码匹配0；SecureStore XML无已知密码/邮箱明文。没有导出Token。非全系统取证 |
| 无付费操作 | 本机合成auth、注入离线AI、无真实Key/邮箱配置；未调用真实DeepSeek、邮件或短信 |

真机UI发现并修复：旧连接在Fast Refresh中被提前关闭；旧最后渲染toUri误触 lease；root重复BackHandler；初次迁移中改选空库绕过未完关联；空数据集已登录入口文案；账号覆盖页底层无障碍节点可见（改为display:none后实测仅账号节点）。初次 `.accounttest` 的误选已停止，没有删除或重置原始合成库，随后使用 `.accounttest2` 独立复验。

清理/恢复：结束本次Metro进程、`adb shell am force-stop com.aihealth.mvp.accounttest2`、`adb reverse --remove tcp:8087`。不执行 `pm clear`、uninstall、删除 SQLite/照片/备份、adb kill-server 或全局logcat清理。实际已强制停止独立测试包、移除8087转发并结束本次Metro；已安装测试包/数据保留供审核，重新启动Metro和deep link可继续查看。

## 9. 隐私与生产边界

默认 `EXPO_PUBLIC_ACCOUNT_DEV` 未设置：无账号UI、无账号恢复网络。release即使误设true，`__DEV__=false`也关闭。正式AI transport、Key校验、营养计算和采纳仍为原实现；开发账号模式只用离线AI，绝无统一DeepSeek Key。

新账号的SQLite与照片保存在App私有目录，不做服务器健康同步；Refresh在SecureStore，不进入AsyncStorage、URL和日志。既有BYOK键不覆盖。并不提供每账号数据库加密、设备失窃保护或生物识别锁；缓存owner离线阅览是本阶段明确行为，应在正式安全策略中确认。账号注销后本地数据保留但不允许转给其他账号，账号不可再登录时的本地导出/恢复政策待确认。

## 10. 未完成或未验证

- 无正式HTTPS域名/证书和真实邮件；本阶段没有连接ECS，也没有用HTTP隧道绕过Client限制。真实M2-A请求响应、Token撤销、服务器故障到App的集成验收尚缺；M2-A自身PostgreSQL验收不等于客户端联调。
- 原有正式App的原地升级和真实历史没有触碰；需要专门的脱敏升级样本、真实历史版本矩阵。
- 断网本地读取/凭据不确定与服务不可用有自动化模拟；未切换用户手机的全局飞行模式或网络设置。
- 修改密码、找回/重置、注销、全部退出实现了入口/API；其中重置/注销会话清理有核心测试，未逐项完成真机UI回归与真实服务联调。
- 识别、重新识别、追加与局部纠正的既有全量测试通过；未逐个在真机识别页面发模拟识别期间切换账号。真机验证的是原submitPhoto流程、旧AI任务保存和迟到DB写拒绝；Node覆盖发送中取消不重发。
- 高存储量、磁盘不足、备份中系统断电、坏盘、损坏registry和人工恢复工具尚未验收。源文件不删除，但部分备份的用户可见管理尚未实现。
- 尚未用带签名的正式release APK在设备验证门控；已执行源码门控测试及正式Metro包审计。
- 合成Mock不实现生产邮箱频控/完整Token期限/Argon2；这些由M2-A负责。不能把Mock部署成公开认证服务。

## 11. M3 准入判断

**当前不认定已满足完整M3准入。** M2-B开发实现、自动化和核心原生隔离/崩溃恢复证据已具备，可进行代码审核。M3前至少补齐：受信HTTPS上的M2-A客户端联调与撤销/故障验收、脱敏旧APK升级、完整账号/识别交互真机矩阵、低空间/大历史备份与可操作恢复方案，并确认离线缓存身份和注销后本地访问政策。正式邮件和公开注册上线需单独批准。

本次不自动进入M3/M4，不部署公网服务，不进行收费操作。等待审核。
