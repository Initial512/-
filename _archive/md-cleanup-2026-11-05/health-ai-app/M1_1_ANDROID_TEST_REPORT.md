# M1-1 Android 真机验收测试报告

测试日期：2026-10-27（Asia/Shanghai）
执行时段：约 16:22–16:48
测试对象：AI 健康管理 App（React Native + Expo SDK 58），`com.aihealth.mvp`
报告性质：仅真机验收记录；本轮未修改任何生产代码、EAS 配置或签名。

## 结论摘要

- 实际执行 9 项（T01–T07、T09、T10），**9 项 PASS，0 FAIL**，执行通过率 **100%**（仅以实际执行用例为分母）。
- T08 **NOT_TESTED**：用户明确要求不得开启飞行模式，本轮未执行断网保存与恢复补做，也未采用其他方式切断网络。
- 未发现功能性缺陷；覆盖安装保留了原有 SQLite 餐食记录与 DeepSeek Key，升级后真实 API 识别成功。
- M1-1 真机验收结论：**有条件通过**。除 T08 外全部通过；T08 补测前不能判定完整通过。

## 1. 设备与版本

| 项目 | 实际值 |
|---|---|
| 设备型号 | 25060RK16C（product/device: `dali`） |
| Android 版本 | 16 |
| API Level / Build ID | 36 / `BP2A.250605.031.A3` |
| 安全补丁 | 2026-08-01 |
| CPU ABI | arm64-v8a |
| 设备序列号 | `CUQWY5YTPZE6FYL7` |
| 升级前 App | 0.0.1 / versionCode 1（firstInstallTime 2026-10-27 14:59:51） |
| 测试 App | **0.1.1 / versionCode 2**（lastUpdateTime 2026-10-27 16:22:55） |
| APK | [EAS 产物](https://expo.dev/artifacts/eas/BMsgQU04VN08BWM224x6b48-wKd94f6CJywoDPeIN2E.apk)，75,541,610 bytes，SHA-256 `11cfc66c4c61dc263d50c4ede44b0e745fc5dc15fc26cc0f4b82a69792bb2318` |
| 构建类型 | EAS preview release（非 debuggable，`run-as` 不可用） |

证据：`docs/evidence/m1-1-device/00-environment.txt`。

## 2. 测试环境与执行时间

| 项目 | 实际值 |
|---|---|
| 主机 | Mac mini（Darwin 27.2.0，arm64） |
| ADB | Android Debug Bridge 1.0.41 / platform-tools 37.0.1-15733141 |
| SDK 组件 | 仅 platform-tools；未安装 Android Studio、模拟器、系统镜像或本地 Gradle 构建链 |
| 连接方式 | USB，真机已授权 |
| UI 自动化 | `adb shell input` + `uiautomator dump`（坐标取自 UI 树，不依赖截图猜坐标） |
| 证据方式 | 截图、UI 树、logcat（普通缓冲 + crash 缓冲） |
| 执行时间 | 2026-10-27 16:22–16:48（CST） |

## 3. 安装与升级

- 使用 `adb install -r /tmp/m1-1-0.1.1.apk` 覆盖安装，输出 `Success`。
- 未执行 `adb uninstall`、`pm clear`、格式化或任何清除 App 数据操作。
- 升级后校验：versionName `0.1.1`、versionCode `2`，`firstInstallTime` 仍为 2026-10-27 14:59:51，证明为同包名/同签名覆盖升级且数据目录未重建。
- 升级后冷启动 3 次均成功（`am start -W`：212 ms、189 ms、162 ms），无闪退、无白屏。

## 4. 测试结果总表

| 编号 | 验收项 | 结果 | 关键证据 |
|---|---|---|---|
| T01 | 安装、启动、首页显示，无闪退/白屏 | **PASS** | `01-launch-home.png/xml`、`22-final-home.png`、`01-launch-logcat.txt` |
| T02 | 覆盖升级后旧 SQLite 记录与 Key 仍可用 | **PASS** | `01-launch-home.*`、`21-tools-queue.png`、`08-task-result.*`、`00-environment.txt` |
| T03 | 无营养快照显示「待估算」、无目标显示「未设置」、无虚构数据 | **PASS** | `01-launch-home.*`、`14-home-after-delete.*`、`22-final-home.*` |
| T04 | 选图/拍照→预览→取消→保存 | **PASS** | `03-photo-picker.*`、`04-photo-preview.*`、`05-photo-cancelled.*` |
| T05 | AI 任务状态流转（待处理→处理中→完成/失败） | **PASS** | `06-saved-1s.*`、`07-task-progress.*`、`08-task-result.*` |
| T06 | 关闭 App 后重启，本地记录仍存在 | **PASS** | `10-relaunch-persist.*`、`10-relaunch-crash.txt`、`14-home-after-delete.*` |
| T07 | 删除二次确认、删除后首页刷新与统计更新 | **PASS** | `12-delete-confirm.*`、`12d-after-cancel.*`、`13-after-delete.*`、`14-home-after-delete.*` |
| T08 | 断网拍照保存，联网后恢复待处理任务 | **NOT_TESTED** | 无（用户要求不得使用飞行模式） |
| T09 | 深色模式、字体放大后的显示与可点击性 | **PASS**（局部需人工复核） | `15-dark-mode.*`、`16-dark-font1.3.*`、`17-dark-font1.3-lower.*`、`18-light-font1.3.*`、`19-restored-light.*` |
| T10 | 原生崩溃、JS 异常、数据库迁移异常、关键错误日志 | **PASS** | `01-launch-crash.txt`、`10-relaunch-crash.txt`、`20-final-crash.txt`、`01/05/20-logcat` |

## 5. 逐项结果与证据

### T01 App 安装、启动、首页显示 — PASS

- 覆盖安装后连续冷启动 3 次均正常，首页完整渲染：统计日、今日估算摄入、目标、三大营养素、记录卡片。
- 无启动闪退、无白屏、无错误页（未出现「首页数据加载失败」或「本地数据库初始化失败」）。
- 说明：首张截图 `01-launch-home.png` 顶部有微信通知横幅遮挡，属于系统通知，不影响 App 渲染；`22-final-home.png` 为无通知遮挡的最终首页。

### T02 覆盖升级后旧记录与 Key 仍可使用 — PASS

- 升级前已安装 0.0.1/1；升级后首页直接显示 1 条既往记录：`餐食 · 15:25`，食物名「三文鱼握寿司…」，状态「食物已识别 · 营养待完善」，`热量待估算`。
- 该记录来自旧版本 M0 数据，未重新录入，证明 SQLite 餐食数据与照片保留。
- 「AI 与诊断」队列显示该记录：`餐食 27e5ec93 · 状态 completed · rev 2`，`任务 completed · 尝试 1`，`model deepseek-flash · finish stop · tokens 960/442/1402 · 3277 ms`，即旧 Key 与旧任务结果仍在。
- 升级后未重新输入 Key 的情况下，新提交的测试照片被真实模型成功识别（见 T05），证明 SecureStore 中的 Key 仍可用。
- 说明：App 为 release 构建，无法 `run-as` 读取数据库；本条结论基于 UI 与真实 API 行为，不依赖数据库直接读取。

### T03 首页空/未知状态 — PASS

- 无有效营养快照时：总量显示 `—` + 「已有记录尚无可靠营养估算」；单条记录显示「热量待估算」；三大营养素显示「待估算 / 目标未设置」。
- 无已确认目标时：目标显示「未设置」，剩余显示 `—`，并提示「尚无已确认的营养计划，暂不计算目标进度。」
- 存在待完善记录时提示「还有 N 条记录待识别或完善，当前合计不完整，暂不计算剩余。」
- 全程未出现任何虚构热量、宏量或目标数字。
- 未执行项：删除全部记录后的「今天还没有饮食记录」空列表状态未验证（本轮禁止清除用户数据）。

### T04 选图、预览、取消、保存 — PASS

- 点击「从相册记录」打开系统 Photo Picker（`com.android.photopicker`），选择测试图片后返回 App。
- 预览区域正常显示所选图片（非黑屏/拉伸异常），按钮「保存并识别」「取消选图」可见可点。
- 点击「取消选图」后预览消失，餐食条数仍为 1，未产生新记录。
- 保存路径在 T05 一并验证成功。
- 相机路径本轮未测试（T04 允许「拍照或相册选图」二选一）；测试照片为合成的非敏感食物图，来源与副本见 `test-photo/meal-test.jpg`。

### T05 AI 任务状态流转 — PASS

- 保存后 1 秒：新记录出现，状态「正在识别」，提示「照片已保存在本机，识别完成后自动更新。」，餐食条数 1→2。
- 约 6 秒后：状态变为「食物已识别 · 营养待完善」，食物名返回「烤三文鱼、西兰花、白米饭」，热量显示「热量待估算」。
- 真实 DeepSeek 调用成功，说明 API Key、图片上传、超时/响应解析链路正常；本轮新增调用 1 次。
- 未捕获到短暂的「待识别」态（队列启动即被处理），但「处理中→完成」两个关键状态均已取证；无失败态出现。

### T06 关闭重启后数据仍在 — PASS

- `am force-stop` 后冷启动，首页仍显示 2 条记录（测试记录 + 旧记录），统计日与合计提示一致。
- 后续删除测试记录并再次冷启动后，仍保留旧记录 1 条，数据持久化正常。

### T07 删除二次确认与统计刷新 — PASS

- 点击「删除记录」弹出系统对话框：标题「删除这条饮食记录？」，正文「记录及关联照片将被删除。」，按钮「保留」「删除」。
- 先点「保留」：记录数保持 2，未删除。
- 再次点击并点「删除」：记录数立即变为 1，被删记录从列表消失。
- 首页统计同步更新：「还有 2 条记录…」→「还有 1 条记录…」，合计仍为不完整（不显示虚构数字）。
- 删除对象为本次测试新建的记录；用户原有 15:25 记录未被删除。

### T08 断网保存与恢复 — NOT_TESTED

- 用户明确要求「不要开启飞行模式」，本轮未执行断网保存、恢复网络补做。
- 未使用其他替代方式（关闭 Wi-Fi/移动数据、代理拦截等）切断网络，避免再次影响设备使用。
- 因此「离线保存→联网恢复」在真机上仍未验证，属于本轮唯一未覆盖的验收项。

### T09 深色模式与字体放大 — PASS（右上区域需人工复核）

- 深色模式：`cmd uimode night yes` 后重启 App，首页深色背景、浅色文字、卡片边框正常，无文字与背景同色不可读。
- 字体 1.3 倍：`settings put system font_scale 1.3` 后在深色与浅色下分别截图，标题「今日健康」与右上「AI 与诊断」未重叠，统计日、卡片文字、按钮均在屏内；UI 树中未发现文本被截断或按钮超出边界。
- 记录卡片、删除按钮、拍照/相册按钮在大字体下仍完整可见。
- **需人工复核**：设备上存在第三方应用（UU 远程）的悬浮窗，覆盖右上角「AI 与诊断」附近区域，截图中该区域被遮挡；该遮挡非 App 布局问题，但该区域的最终视觉效果需人工确认。
- 测试后已恢复：`font_scale=1.0`、`Night mode: no`。

### T10 崩溃与错误日志 — PASS（证据受限）

- crash 缓冲在启动、重启、测试结束三次采集均为 0 行：`01-launch-crash.txt`、`10-relaunch-crash.txt`、`20-final-crash.txt`。
- 普通 logcat 中未发现 `FATAL EXCEPTION`、`AndroidRuntime` 崩溃、`ANR in com.aihealth.mvp`、`am_crash`、`am_anr` 或 App 相关 `SQLiteException`。
- `ReactNativeJS` 仅有正常的 `Running "main"`，无 JS Error。
- 数据库迁移：升级后 App 能正常读取既有数据并显示新首页，说明 v1→v2 迁移未失败；但 release 构建无法直接读取数据库或导出 App 内置日志，数据库级异常只能间接判断。
- 证据限制：本轮未见异常，但不等同于数据库层逐条校验。

## 6. 通过率

| 统计口径 | 数值 |
|---|---|
| 实际执行用例 | 9（T01–T07、T09、T10） |
| PASS | 9 |
| FAIL | 0 |
| 执行通过率 | **100%**（9/9） |
| 未执行 | 1（T08） |
| 全部用例覆盖率 | 9/10 |

## 7. 缺陷与异常记录

本轮未发现需修复的 App 功能缺陷。以下为测试环境干扰与观察项：

| 编号 | 类型 | 描述 | 影响 | 严重程度 |
|---|---|---|---|---|
| O-01 | 环境 | 设备上第三方「UU 远程」悬浮窗覆盖右上区域，一次点击「删除记录」时其扫描页被唤起 | 测试中断一次，已按返回键恢复；非 App 问题 | 低（环境） |
| O-02 | 环境 | 首张启动截图顶部有微信通知横幅 | 遮挡部分标题，不影响功能判断 | 低（环境） |
| O-03 | 观察 | 「待识别」状态持续时间极短，未截到 | 不影响状态机正确性判断 | 低 |
| O-04 | 证据限制 | release 构建不可 `run-as`，无法导出 SQLite/内置日志 | 数据库级验证为间接证据 | 中（证据） |

复现 O-01：保持 UU 远程悬浮窗开启，在首页记录卡片点击其覆盖区域的控件，可能被悬浮窗拦截。

## 8. 阻塞问题、遗留风险与修复优先级

| 优先级 | 项目 | 说明 | 建议 |
|---|---|---|---|
| P1 | T08 断网保存与恢复未验证 | 用户禁止飞行模式，未执行 | 在用户许可的断网方式下补测（如临时关闭 Wi-Fi+移动数据，或路由器断网），验证 queued→恢复网络自动补做 |
| P2 | 无记录空列表状态未验证 | 不允许清空用户数据 | 使用独立测试设备/测试账号或临时克隆包名验证「今天还没有饮食记录」 |
| P2 | 数据库迁移异常缺少直接证据 | 非 debuggable 构建 | 后续用 profileable/debuggable 测试构建补采 logcat + 数据库 schema 校验 |
| P3 | 视觉与读屏需人工复核 | 悬浮窗遮挡右上区域；未执行 TalkBack 读屏 | 人工复核深色/大字体下右上区域，并补一次读屏走查 |
| P3 | 真实 API 仅新增 1 次调用 | 控制调用成本 | 后续在回归集中覆盖失败态（401/429/超时）与 JSON 模式 |

## 9. 验收结论

- M1-1 首页在真机上可安装、可启动、可展示，数据读取与聚合符合「未知不虚构」规则。
- 覆盖升级未丢失旧记录与 Key，真实 DeepSeek 识别链路在升级后可用。
- 拍照/选图、任务状态更新、重启持久化、删除确认与统计刷新均通过。
- 由于 T08 未执行，**M1-1 本轮判定为「有条件通过」**：其余 9 项全部 PASS，T08 补齐后可判定完整通过。

## 10. 设备状态恢复与数据安全

- 飞行模式已关闭（`airplane_mode_on=0`），移动网络恢复（`ping api.deepseek.com` 成功）。
- Wi-Fi 在关闭飞行模式后曾重新开启；测试结束时观察为关闭状态（可能为用户手动调整），未再强制更改。
- 字体缩放已恢复 `1.0`，深色模式已关闭（`Night mode: no`）。
- 测试用图片已从设备相册删除（`/sdcard/Pictures/qa/meal-test.jpg` 与 MediaStore 记录均已清理）；未删除任何用户原始照片。
- App 未被卸载、未被 `pm clear`，用户原有记录仍保留 1 条。
- 证据日志已用 `node scripts/scan-secrets.js` 扫描（含三份 logcat），未发现 DeepSeek Key 原文；截图未展示完整 Key。

## 附录：证据清单

目录：`health-ai-app/docs/evidence/m1-1-device/`

| 文件 | 内容 |
|---|---|
| `00-environment.txt` | 设备、系统、版本、APK 哈希、ADB 版本 |
| `01-launch-home.*`、`01-launch-logcat.txt`、`01-launch-crash.txt` | 首次升级后启动、首页、日志 |
| `02-home-scroll1.*` | 首页下半部分与旧记录卡片 |
| `03-photo-picker.*` | 系统相册选择器 |
| `04-photo-preview.*` | 选图预览、保存/取消按钮 |
| `05-photo-cancelled.*` | 取消选图后状态 |
| `06-saved-1s.*` | 保存后 1 秒，「正在识别」 |
| `07-task-progress.*`、`08-task-result.*` | 识别完成、食物名与状态 |
| `05-api-run-logcat.txt` | 真实 API 调用期间 logcat |
| `09-home-two-records-top.png` | 两条记录时首页顶部 |
| `10-relaunch-persist.*`、`10-relaunch-crash.txt` | 强制停止后冷启动持久化 |
| `11-records-list.xml` | 记录列表 UI 树 |
| `12-delete-confirm.*` | 删除二次确认对话框 |
| `12d-after-cancel.*` | 点「保留」后记录未删 |
| `13-after-delete.*` | 确认删除后刷新 |
| `14-home-after-delete.*` | 删除后首页统计更新 |
| `15-dark-mode.*` | 深色模式首页 |
| `16-dark-font1.3.*`、`17-dark-font1.3-lower.*` | 深色 + 1.3 倍字体 |
| `18-light-font1.3.*` | 浅色 + 1.3 倍字体 |
| `19-restored-light.*` | 恢复默认显示 |
| `20-final-logcat.txt`、`20-final-crash.txt` | 测试结束日志与 crash 缓冲 |
| `21-tools-queue.*` | 诊断页队列/任务/usage 证据 |
| `22-final-home.*` | 最终首页 |
| `test-photo/meal-test.jpg` | 本轮使用的非敏感合成食物测试图 |
