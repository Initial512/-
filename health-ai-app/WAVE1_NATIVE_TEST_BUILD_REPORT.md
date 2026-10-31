# Wave 1 · Android 原生配置模块隔离试编译

2026-10-30（Asia/Shanghai）。本报告只针对 `native-test` 隔离 APK；正式 Android 0.2.1 仍为 **BUILD BLOCKED**。

## 构建基线与安全归档

- 分支 `round4/wave1`；源码提交 **7062ee7d5c19e655b6d93518387a8d429f42243e**。提交 54 个明确路径，包含此前尚未提交、且本次依赖的 D-01、本机读取、费用授权、配置门禁、原生模块和回归测试，以及隔离配置 / 请求出口 / 合成测试入口。无批量 add -A、历史改写或远程推送。
- 其他项目整理、设计文档、历史报告和真机证据保持原来的未提交状态；没有移动、删除或上传备份。
- 从提交内容创建白名单临时导出，仅包含构建源码、配置、锁文件和已批准月白背景。临时目录没有 Git 仓库，不使用整个项目 checkout 或 Git 浅克隆。
- EAS 归档使用 `EAS_NO_VCS=1`。实际 archive 预览 **81/81 文件**与该提交逐项 SHA-256 相符，合计 **2,214,965 字节**；上传后再次预览仍为 81/81 一致。排除 `.git` 历史对象、证据、测试夹具、报告、用户照片、健康数据库、备份、环境文件、签名文件及本地依赖链接。
- 归档规范化文件清单 SHA-256：`34458984a06b53a2620cf1d8cc91959f8525c839761a1fd2aaa8110b9832712d`。这是“相对路径 + 各文件 SHA-256”清单的哈希，**不是云端压缩包字节哈希**。文件明细见 `docs/native-config/native-test-archive-audit.json`。
- 无 Git 模式下服务端 Git SHA 不视为独立认证，**NOT_VERIFIED**；构建消息写入完整 SHA，源码关系由本机归档逐项校验确定。

## 隔离配置与网络阻断

`eas.json` 新增 `native-test`，distribution internal、Android APK；原 development / preview 配置保持原值。动态 `app.config.cjs` 在该 profile / APP_VARIANT 下使用独立 applicationId **com.aihealth.mvp.nativeconfigtest**，显示名称“AI健康·原生隔离测试”，allowBackup=false。

测试包保留独立版本 `0.2.0 / versionCode 5`，不占用正式 0.2.1 / 6。不同 applicationId 对应独立 Android UID、私有数据目录、SharedPreferences / SecureStore，不能覆盖 com.aihealth.mvp；未配置 sharedUserId，不复制正式数据。为测试 applicationId 新建 EAS 远程签名凭据，本次未选用或修改正式包的原签名。

费用安全有两层：

1. Kotlin NativeConfig 常量从 Android Context.packageName 取得实际包身份；组合根初始化底层 DeepSeek transport。测试身份强制返回内置 Mock，**不使用真实 fetch，也不接受注入 transport 覆盖**；原生身份未知时拒绝请求。控制不依赖 EXPO_PUBLIC 变量，缺少变量不会把测试身份切回真实请求。
2. 测试 Manifest 显式移除 INTERNET 权限，同时移除 CAMERA、RECORD_AUDIO、外部存储、SYSTEM_ALERT_WINDOW 和 VIBRATE。即使 JS 环境异常，也不能在该 App UID 中进行真实 DeepSeek HTTP 请求。最终以 APK 清单审计为准。

测试界面由原生实际包身份控制，仅提供：原生快照、创建一项合成已授权 / 未授权任务、到期检查、模拟网络恢复、模拟请求计数。没有 Key 输入或照片选择。合成凭据只在内存中，任务元数据写入测试包自身 SQLite，不保存真实照片；图片准备和文件存在性使用合成替身。模拟结果固定为不可靠图片 / 空食物，不生成营养或真实识别结论。

Mock 只累计次数，不保存 Key、请求头、图片或健康内容。界面计数是**本次 JS runtime** 的次数，JS 重建后会重置；它不是跨 runtime 的审计总数。任务 / 尝试记录仍在测试包私有 SQLite，跨 runtime 重复行为尚需人工补充证据，不能仅凭归零计数认定没有请求。

## 构建前验证

| 项目 | 真实结果 |
|---|---|
| npm run verify | **220/220 PASS**，原 217 项保留，0 skipped / TODO；typecheck、lint、密钥扫描通过 |
| 新隔离回归 | 独立包名、移除 INTERNET、preview 原配置不变；实际 client 在测试身份下传入有效形态凭据、注入 fetch、移除环境变量，**真实 fetch 0 次、Mock 2 次**；未知原生身份请求 0 次 |
| Expo autolinking | resolve 发现 NativeConfigModule、NativeConfigPackage；verify 通过 |
| Expo install --check | 本地离线映射退出 0，但提示不可靠；云端 Doctor 19/20，仍为已知 5 项补丁差异；未升级依赖或锁文件 |
| 原生源码扫描 | 默认密钥扫描之外，显式扫描 Kotlin、Gradle 和 Manifest，通过 |
| Git diff 检查 | 本次提交暂存范围通过；其余既有文档不纳入本次提交 |
| 上传前 Manifest 预检 | 独立包名和危险权限 tools:node=remove 规则确认；最终是否移除以 APK 审计为准 |

## EAS 构建记录

- Build ID：**256fb26b-e461-4b32-abd6-7040a289c1ae**。
- 构建页：[native-test 构建](https://expo.dev/accounts/initial512s-team/projects/app/builds/256fb26b-e461-4b32-abd6-7040a289c1ae)。
- 命令：`EAS_NO_VCS=1 APP_VARIANT=native-test eas build -p android --profile native-test --no-wait`，使用本机已缓存 EAS CLI 27.1.0。
- EAS 所选构建 **profile 是 native-test**。日志所说 resolved “preview” 是 EAS 环境变量集合名称，不是使用 preview 构建；该环境没有 Plain text / Sensitive 变量，加载变量仅来自 native-test profile。
- 未执行其它 profile 构建、未本地 Gradle 构建、未连接手机。

### 最终构建与 APK 审计

**隔离试编译成功。EAS FINISHED；Gradle `:app:assembleRelease` 为 BUILD SUCCESSFUL，Gradle 用时 9 分 5 秒。** 创建于 2026-10-30 13:12:15，完成于 13:22:04（北京时间，UTC+8）。只有这一项云构建，没有失败后重建。

- [APK 下载地址](https://expo.dev/artifacts/eas/rLqbJwHeA4GjOWE5AnfWTzlOclbAAQOX1xzoDpYbWNQ.apk) 使用标准下载客户端实际返回 **HTTP 200**。首次 Python urllib 下载被站点返回 403，随后 curl 下载同一产物成功，没有创建额外构建。
- 本机文件：`AI健康管理-native-test-256fb26b.apk`，**84,156,170 字节**。
- **APK SHA-256：`7b60b17c00229f7bafc63c4821053074543b13023d9a1d2f649b3c21d00a680d`**。
- ZIP 逐条完整性校验 PASS。直接解析 APK 二进制 AndroidManifest.xml，实际 package 为 **com.aihealth.mvp.nativeconfigtest**；versionName **0.2.0**、versionCode **5**；MainApplication 也在该独立命名空间。未发现 sharedUserId；allowBackup=false，未设置 debuggable。
- **最终 APK 没有 android.permission.INTERNET**，也没有 CAMERA、RECORD_AUDIO、外部存储、SYSTEM_ALERT_WINDOW 和 VIBRATE。保留的既有 Expo 依赖声明为 ACCESS_WIFI_STATE、ACCESS_NETWORK_STATE、USE_BIOMETRIC、USE_FINGERPRINT，以及测试包自己的 DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION；新原生模块 Manifest 为空，没有自行添加权限或第三方原生依赖。测试入口没有实际生物识别或网络读取操作。
- 日志真实包含 `:ai-health-native-config:compileReleaseKotlin`，随后进入 Java 阶段并最终完整 assembleRelease 成功。唯一记录到的本模块 Kotlin 警告是 `Constants(vararg...)` API 已弃用，建议未来改 Constant / Property；本次未因警告改动源码或重新构建。
- **原生模块进入 APK：PASS。** Release 经 R8 优化，未保留 NativeConfigModule / NativeConfigState 的原始类名，不能用原始描述符缺失判定打包失败。解析 DEX 类定义及指令后，`Ljw1;` 的模块定义方法包含唯一的 `NativeConfig`、`applicationId`、`getSnapshot`；`Lmw1;` 的快照实现包含完整的字体和生命周期字段。注册表 `Ltj0;` 同时引用该模块类 `Ljw1;` 和实际的 `Lexpo/modules/nativeconfig/NativeConfigPackage;`（后者原类名保留）。这证明定义及 Package 已打包并被注册表引用，不代表已在设备上成功调用。
- Hermes JS bundle 中也检出 `native-test-mock` 标记。底层 Mock 执行和未知身份拒绝已经有自动化验证；**APK 中实际运行时的桥接 / 界面显示尚未实测**。

审计证据：`docs/native-config/native-test/apk-audit.json`、`dex-registration-audit.json`、`build-metadata.json`；解析工具 `audit_apk.py`、`audit_dex.py`；最终云端原始日志及解码文本 `build-256fb26b-e461-4b32-abd6-7040a289c1ae-0-snapshot6.br` / `.br.log`。证据文件 SHA-256 清单见同目录 `evidence-sha256.json`。日志和 APK 均未提交 Git、未再次上传。

上述二进制审计没有执行安装、应用启动或完整 APK 加密签名校验；这些不能冒充运行时验收。正式 Android 0.2.1 仍为 **BUILD BLOCKED**。

## 人工验收说明与尚未验证项

由用户本人决定何时安装本报告交付的独立测试 APK；本轮未安装、未卸载、未清数据，也未修改设备字体、权限或系统设置。

1. 核对独立测试名称及包名；正式 App 应仍单独存在，不进行覆盖安装。
2. 测试界面先“仅读取原生快照”，检查有效字体比例和原生 token；“检查到期任务”可建立基线，首次未知基线不发模拟请求。
3. 创建合成已授权任务，自行调整字体 1→1.3→2 并返回；本次事件不应新增模拟请求。再次正常后台→前台、字体不变时，合格任务可处理。
4. 创建未知授权任务，检查到期 / 模拟网络 / 多次前台恢复，均不得处理它。
5. 配置变更同时点击模拟网络恢复，自动门禁不得绕过；已有在途任务不能重复领取。
6. 分别观察 Activity 重建、JS 重建、整进程重启时的原生进程 ID、Activity / resume / config 序号；注意 JS 计数重置的限制。进程重启首次不匹配事件应拒绝，后续正常恢复才可处理。
7. 模拟网络状态由测试界面控制，与设备实际联网状态无关；测试包没有 INTERNET 权限，不能用它测试真实 DeepSeek 或真实网络重试。

原生运行时加载、OEM 生命周期回调顺序、不同 Android 版本字体表现、低内存 / 强制中断、TalkBack、实际安装启动均为 **NOT_TESTED**。编译和打包成功也不等于 D-01 真机关闭，正式 0.2.1 继续 BUILD BLOCKED。
