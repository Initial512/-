# Android 0.2.0 · Wave 1 EAS Preview 构建报告

2026-10-29 · **EAS Preview 构建成功**；未安装，所有真机验收项目为 NOT_TESTED。

## Git 与归档基线

- 本地分支 `round4/wave1`，源码提交 `2a44a965122eb901110f7c6fed04586f10a93c6f`；本次仅提交了 `src/application/keySetup.ts`、`src/infrastructure/deepseek/client.ts`、`__tests__/keySetup.test.ts`、`WAVE1_PREBUILD_REVIEW.md`。其他未提交工作未覆盖、未暂存。
- 从该提交创建临时干净检出，源码 SHA 和原提交一致。EAS 常规归档预览发现 `.git` 的浅克隆对象包包含 376 个已跟踪证据文件（含 157 个截图 / 录屏），不能上传；使用 `EAS_NO_VCS=1` 排除 Git 对象并保留 `.easignore` 过滤。无 Git 模式的 74 个归档文件逐一与该提交内容 SHA-256 一致；证据目录仅为空目录，没有证据文件。归档不含 `.git`、依赖目录、数据库、安装包、环境文件或密钥文件。仅有的媒体是项目月白背景图；归档密钥扫描 63 个文件无疑似真实 DeepSeek Key。扫描不能保证发现所有形式的私人数据。
- EAS 无 Git 模式的服务端 Git SHA 字段 **NOT_VERIFIED**；Build message 写入上述完整 SHA 作辅助标识。提交与归档关系由本地逐文件校验确认，不能声称服务端独立认证了 SHA。
- 原项目工作区 `git diff --check` 对既有 `GLASS_TECH_EVALUATION.md`、`PROJECT_PROGRESS.md` 的 Markdown 行尾空格返回非零；干净构建检出的 `git diff --check` 通过，提交的修复 `git diff --cached --check` 通过。

## 构建前验证

| 检查 | 结果 |
|---|---|
| `npm run verify` | PASS：typecheck、lint、171 / 171 测试、密钥扫描 295 个文件通过。 |
| `npx expo install --check` | FAIL：仅 5 个已知 Expo 补丁版本不匹配，见下。 |
| `npx expo-doctor` | 19 / 20；失败项是同一组补丁不匹配。 |
| 版本与包配置 | `0.2.0` / `versionCode 5`，`com.aihealth.mvp`；0.1.3 标签同包名。APK 二进制清单验证通过，见下。 |
| Preview 配置 | 内部发行 APK；`EXPO_PUBLIC_INTERNAL_BUILD=false`，EAS 输出确认加载该变量。内部功能在实际 APK 的行为仍需真机验收。 |

## EAS 构建

- Build ID：`c532f41c-93af-41b0-90fc-ea3733843755`；[构建详情](https://expo.dev/accounts/initial512s-team/projects/app/builds/c532f41c-93af-41b0-90fc-ea3733843755)。
- 使用用户批准的 `preview` 云构建和既有远程 Android 签名配置 `FS8WUE-ZCK`；未创建或修改签名。首次 CLI 尝试因临时检出未找到本地依赖而在上传前终止；以指向原工作区依赖的临时链接解决本地配置解析后，重新预览归档，确认链接和依赖未上传，才成功提交任务。
- EAS 状态：**FINISHED**；创建 2026-10-29 20:02:30、完成 20:10:44（北京时间）。EAS 元数据版本 `0.2.0` / `5`，包名 `com.aihealth.mvp`，profile `preview`，distribution `INTERNAL`。
- [EAS APK 下载地址](https://expo.dev/artifacts/eas/W6wFo0phMisjjYld6sUL_AiGtweh-YgHXsmTR0FJcuY.apk) 实际下载返回 HTTP 200；本地交付文件 `AI健康管理-0.2.0-preview-c532f41c.apk`，84,106,906 字节，SHA-256 `e87eeb225174ba4f663ae97bd8d0f077088214f36ce43b87f8e54102dc967d27`。
- APK ZIP 条目完整性检查 `unzip -t` 通过，未发现压缩数据错误。
- 通过只读解析 APK 二进制 `AndroidManifest.xml`，实际包名 `com.aihealth.mvp`、版本 `0.2.0`、versionCode `5`；`allowBackup=false`，清单未设置 `debuggable`。
- 提取 APK v2 签名证书的 SHA-256 为 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`，与下载并校验过 SHA-256 的 0.1.3 参考 APK 证书一致。这里是证书指纹比对，未独立执行 APK v2 加密签名验证；覆盖安装仍须在获授权设备实测。
- 构建 profile 和 EAS 构建输出确认 `EXPO_PUBLIC_INTERNAL_BUILD` 由 preview profile 提供，配置值为 `false`，源码只对字符串 `true` 开启内部版；但 APK 真机上危险入口不可见及执行保护仍为 **NOT_VERIFIED**，列入 TRAE 第 16 项。
- 构建输入没有 `.git`，EAS 未提供 `gitCommitHash`，服务端 SHA 为 **NOT_VERIFIED**；构建消息仅是人为写入的 SHA。独立证据是上传前预览的 74 个归档文件逐项与本地提交的 SHA-256 匹配，且添加本地依赖链接前后两次归档一致。临时依赖链接不在上传归档中。

## 已知风险

- P1：`expo` 58.0.19（建议 ~58.0.21）、`expo-dev-client` 58.0.15（~58.0.17）、`expo-file-system` 58.0.11（~58.0.13）、`expo-image-manipulator` 58.0.15（~58.0.16）、`react-native` 0.88.0（0.88.1）。本次未升级包或锁文件。
- P1：替换 Key 时如在 SecureStore 与 SQLite 之间发生极端进程中断，新 Key 会保持暂停，但旧 Key 不保证可恢复；见专项复核。
- 自动化和构建不替代设备验收；真实 DeepSeek 响应、系统返回手势、TalkBack、2 倍字体、覆盖安装及 Android SecureStore 行为尚未验证。

## TRAE 验收前提与清单

验收前须另获用户对设备覆盖安装的明确同意；不可卸载、执行 `pm clear`、清除用户数据或擅改系统设置。任何真实 DeepSeek 测试及可能触发既有队列的操作都需另获用户明确授权并说明费用；否则标记 NOT_TESTED。记录脱敏证据，不上传私人照片、健康数据或 Key。以下 17 项全部 **NOT_TESTED**：

| # | 验收项与通过条件 |
|---|---|
| 1 | 0.1.3 → 0.2.0 覆盖安装：餐食、照片、档案、目标、Key 保留，旧用户不进入首次欢迎；旧 Key 显示未测试。先确认同签名和设备授权。 |
| 2 | 新安装流程 W1 → W2 → W3 → 首页、稍后建档、欢迎页返回；不得卸载已有 App，需独立测试设备或另获授权。 |
| 3 | F-01：不可靠图不显示“食物已识别”，首页、记录、详情和读屏状态一致。真实识别需另获费用授权。 |
| 4 | F-02：1×、1.3×、2× 字体，手势 / 三键导航下首页、记录、详情、Key 页内容及 dock 不遮挡。系统设置须另获许可。 |
| 5 | 首页 dock：仅拍照与记录，空位不可点且读屏不可达。 |
| 6 | 返回键和 Android 返回手势：菜单、详情、记录、首页按栈返回；展开面板先关闭。 |
| 7 | 无 Key 拍照：照片本地保存并排队，不发识别请求。 |
| 8 | Key 费用确认：显示真实排队数量与测试及识别费用；取消不请求、不保存；同意测试及队列处理需单独授权。 |
| 9 | Key 错误与恢复：无效、断网、替换及未验证重测；任何真实请求需单独授权。 |
| 10 | 连点确认：验证只发一次测试请求。Preview 无内部诊断；需授权后用适当的外部证据验证，不能假设日志可见。 |
| 11 | 删除 Key：确认流程和已有记录保留；涉及现有 Key 的删除须单独获准。 |
| 12 | 删除餐食：确认及识别中提示、删除后不复活；不得操作用户真实记录，需专用测试数据与授权。 |
| 13 | 记录页日期、筛选、空状态；相册补记标“可能是导入时间”。 |
| 14 | 相机权限拒绝状态和系统设置跳转；更改权限须另获许可。 |
| 15 | TalkBack 的中文标签、焦点顺序和确认框；更改系统设置须另获许可。 |
| 16 | Preview 不显示内部诊断、并发提交或删除照片文件等危险调试入口。 |
| 17 | 深色主题、减少透明效果、断网恢复、实时模糊；系统设置和任何恢复后真实识别均需单独许可。 |
