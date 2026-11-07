# C2-3-2c 最终真机验收报告

日期：2026-11-07（Asia/Shanghai）
分支：`spike/c2-3-2b2-android-camera`
实施提交：`bbab42f`（`feat(android): unify controlled photo lifecycle and retake recovery`）
本轮性质：只读验收。未提交、未合并、未推送。

---

## 0. 结论摘要

| 项目 | 结论 | 说明 |
| --- | --- | --- |
| Camera PictureRef 端到端 | **PASS（链路）/ UNVERIFIED（真实场景内容）** | 真实相机拍摄、PictureRef、savePictureRef、主图+缩略图、正式目录、详情重入全部通过；但设备取景全黑，保存的 JPEG 像素全黑，不能证明正常场景成像 |
| Photo Picker 单选/多选/取消/顺序/上限/Activity 重建 | **PASS** | 系统 Photo Picker 真机验证；无 Expo 默认缓存副本；导入均进入 PhotoTempStore |
| ACTION_OPEN_DOCUMENT 回退 / URI 权限失效 | **UNVERIFIED** | 设备有系统 Photo Picker，未触发回退；URI 失效仅由 Instrumentation 的缺失/不可读/格式/超限用例覆盖 |
| 重拍一致性 A/B/D | **PASS（B 窗口由运行时延迟辅助扩大）** | A 真实终止；B 真实 `am force-stop`，数据库处于新餐食+pending 意图；D 启动恢复窗口内真实终止，后续恢复完成且幂等 |
| 重拍 C（旧餐食删除后、completed 前） | **PASS（事务原子性）/ UNVERIFIED（独立进程窗口）** | 逻辑删除与 completed 更新在同一事务提交，不存在可单独命中的中间状态；未做真实进程 C 终止 |
| 正式内测旧库 v8→v9 原位升级 | **UNVERIFIED** | 正式包从未初始化数据库（无 `files/SQLite`、无 `files/photos`），设备与工作区均无真实 v8 库副本；Node 迁移测试仅作补充，不冒充正式旧库验收 |
| Picker 导入中断 / stale session / 正式照片隔离 | **PASS** | 导入中强杀留下 `.part`，重启清理 stale session；正式照片数量不变 |
| 批次部分失败 / 文件删除失败 / URI 失效 | **部分 PASS / UNVERIFIED** | 文件删除失败、格式/尺寸/不可读由 Instrumentation 覆盖；批量部分失败与真实 URI 失效未做 UI 级验证 |
| Release / R8 构建与产物 | **PASS** | 主工程 Release 101MB，`minifyEnabled=true`；R8 产物保留 PictureRef/ImageRef 与模块字符串 |
| Release / R8 运行时 | **PASS（同代码/同 R8 配置的隔离测试包）** | 以 `applicationId=com.aihealth.mvp.dev` 的 R8 Release 包真机拍照保存成功；非正式 `com.aihealth.mvp` 产物 |
| 工程回归 | **PASS** | JVM 7、Instrumentation 21、A/B/C 恢复 3、Node 517、Jest 284、typecheck、ESLint（0 error/1 warning）、密钥扫描、`npm run verify`、Debug/Release 构建 |

**总体判断：不建议无条件进入 C 轮最终审计。** 代码链路证据已较完整，但存在正式包丢失/替代包未安装、真实旧库迁移缺失、相机真实场景未验证、Picker 异常分支缺口。详见第 8 节。

---

## 1. 环境与基线

- 设备：Xiaomi Redmi K60（型号 23013RK75C，代号 mondrian），Android 15 / API 35，arm64-v8a，序列号脱敏 `9bf4****`。
- 系统：MIUI，已开启 USB 调试；主用户 0，另有系统分身用户 999（未改动）。
- 隔离调试包：`com.aihealth.mvp.dev`。
  - 接受 R8 Release 运行时测试时为 `versionCode=18`、`versionName=0.2.1`、`flags=[HAS_CODE]`（不可调试，minify）。
  - 测试后已恢复为 debug 构建：`versionCode=18`、`versionName=0.2.1`、`flags=[DEBUGGABLE HAS_CODE]`，测试数据保留。
- 正式内测包：`com.aihealth.mvp`，原始状态 `versionCode=17`、`versionName=0.3.1`、`lastUpdateTime=2026-11-07 12:04:27`。**本轮期间丢失，见第 2 节。**
- 实施提交 `bbab42f` 存在；工作区开始时仅有 `assets/moonlight-background.png` 的未暂存删除和既有未跟踪报告。未恢复、未提交该删除。

---

## 2. 正式包丢失事件（必须单独记录）

### 2.1 时间线

- 14:31 左右：正式包仍在。`dumpsys package com.aihealth.mvp` 显示 `versionCode=17`、`versionName=0.3.1`、`lastUpdateTime=12:04:27`；`run-as` 可读其 `files`，其中只有 dev-launcher 偏好与缓存 bundle，**没有 `files/SQLite`，没有 `files/photos`**。
- 14:33 左右：为隔离安装 Release，曾切换到临时用户 10，MIUI 显示“手机分身 该空间不支持该功能”；随后切回用户 0，并执行 `pm remove-user 10` 删除该临时用户。
- 14:39–14:43：在隔离 worktree 构建 R8 Release 测试包，并以 `applicationId=com.aihealth.mvp.dev` 安装到用户 0（仅覆盖隔离调试包）。
- 14:46：复查发现正式包不存在：
  - `pm path com.aihealth.mvp` 为空；
  - `pm list packages -u` 也查不到；
  - `/data/data/com.aihealth.mvp` 不存在；
  - `cmd package install-existing --user 0 com.aihealth.mvp` 报 `Package ... doesn't exist`；
  - `dumpsys package` 仅残留一条 `com.aihealth.mvp/.MainActivity` 的 Activity 记录，无包状态。

### 2.2 已执行与未执行的命令

- 未执行 `pm uninstall`、`pm clear`、`adb uninstall`。
- 唯一删除性命令是删除本轮自己创建的临时用户：`pm remove-user 10`。
- 已尝试只读恢复：`pm list packages -u`、`pm path`、`cmd package install-existing`，均确认包已不存在。
- 已搜索 Desktop、Downloads、Trae 附件目录与设备，未找到原正式包 APK 或数据库副本。
- 无法确证是哪一步导致消失；可能与 MIUI 分身/用户切换有关，也可能是设备上的手动卸载。本报告不把未证实的原因写成结论。

### 2.3 数据影响

正式包此前**从未初始化数据库**：没有 SQLite、没有照片、没有餐食/AIJob/DeepSeek Key 数据。因此本次丢失的是：正式包的安装本身、dev-launcher 偏好与缓存 bundle；**没有餐食、照片、AIJob、Key 数据可丢失**。这不改变“正式旧库迁移 UNVERIFIED”的结论。

### 2.4 用户批准的重建替代包

- 用户明确选择“用仓库重建替代包”。
- 在隔离 worktree（`/tmp/c232c-reltree`，`bbab42f`）中仅修改测试构建配置：
  - `applicationId = com.aihealth.mvp`
  - `versionCode = 17`
  - `versionName = 0.3.1`
  - 去掉 debug 的 `.dev` 后缀
- 构建 `:app:assembleDebug` 成功：202MB，debug/dev-client、debug 签名。
- APK 已推送到设备：`/sdcard/Download/aihealth-mvp-0.3.1-rebuild.apk`。
- `adb install` 与 `pm install`（含 `/data/local/tmp` 路径）均返回 `INSTALL_FAILED_USER_RESTRICTED: Install canceled by user`；随后用户在设备上手动确认安装，15:00:52 安装成功。
- 当前状态：`com.aihealth.mvp` 已安装，`versionCode=17`、`versionName=0.3.1`、`flags=[DEBUGGABLE HAS CODE]`，APK 路径为 `/data/app/~~Aeh6yLXM9gveK8AzYBy8gQ==/com.aihealth.mvp-gIeiHgZ0N4hTFO8DuNoGiw==/base.apk`。
- **该替代包不是原 EAS 正式内测包**：构建时间、签名、是否 dev-client 均可能不同；原签名未知，后续 EAS 更新可能需要先卸载。用户已确认接受这一点。

---

## 3. Camera 真机端到端

### 3.1 步骤

1. 隔离调试包（`com.aihealth.mvp.dev`）从主页点击“记录一餐”，打开真实 `CameraView`。
2. 点击快门：`takePictureAsync({pictureRef:true, quality:1, exif:false})`。
3. 原生 `savePictureRef` 保存到 `cache/photo-temp/<sessionId>/`。
4. 无 AI Key 时自动走“只存本机”，`persistPhoto` 生成主图+缩略图到 `files/photos`，写入 SQLite。
5. 关闭“照片已存好”面板，进入餐食详情；再返回饮食页，从记录列表重新进入详情。

### 3.2 实际结果

- Camera 页面、快门、PictureRef 保存均成功；出现“照片已存好”。
- 主图：`files/photos/0bec4a48-4caa-488a-9b0c-768f82ed7e0f.jpg`，43,520 bytes；`sips` 解码为 JPEG，1536×2048。
- 缩略图：`files/photos/0bec4a48-4caa-488a-9b0c-768f82ed7e0f.thumb.jpg`，1,228 bytes；240×320。
- 主图 SHA-256 与数据库 `meal_photos.sha256` 一致：`d7708194…e9844`。
- `cache/photo-temp/<sessionId>/` 只剩 `session.lock`，无临时照片残留，说明 `release`/清理执行；JS `PictureRef.release()` 在 finally 中执行。
- 详情页显示“本机餐食照片”“照片已保存”；返回记录列表后重新进入同一餐食，详情正常打开。
- **视觉内容问题**：打开主图像素为全黑。Camera 预览与拍摄结果均为黑帧，保存链路成功但真实场景成像未验证。

### 3.3 判定

- 链路：**PASS**（真实相机、真实 PictureRef、真实原生保存、真实正式目录、真实详情重入）。
- 视觉内容：**UNVERIFIED**（全黑；受设备相机取景/环境限制，不能冒充真实场景通过）。
- 未使用合成 Bitmap 冒充拍照。

---

## 4. Photo Picker 多选与文档回退

### 4.1 验证方式

业务入口仍只请求单张（`pickImages(1)`），未修改正式入口。多选/上限/顺序通过 CDP 在隔离调试运行时直接调用原生 `ExpoPhotoTemp.pickImages(N)`，不修改源码。

### 4.2 结果

| 场景 | 结果 | 证据 |
| --- | --- | --- |
| 系统 Photo Picker 单选 | PASS | 业务入口真实打开系统 `PhotoPickerActivity`；取消返回空；无 `cache/ImagePicker` |
| 多选 2 张 | PASS | 返回 2 项，fileId/uri/sessionId 完整；文件进入 `cache/photo-temp/<sessionId>/` |
| 选择顺序 | PASS | 先选 1080×2338、后选 1440×3200，返回顺序为 1080×2338 → 1440×3200；系统选择器角标 1/2/3 与顺序一致 |
| 最大选择数量 | PASS | `pickImages(3)`，选 3 张后第 4 张不被接受，系统提示“最多可选择 3 项”；添加按钮保持“添加（3 项）” |
| 用户取消 | PASS | 返回 `[]`；无新临时文件，无正式照片变化 |
| Activity 重建 | PASS | `always_finish_activities=1` 下打开选择器并选 2 张；返回后 Activity 重建、结果仍回传并成功导入 2 项（同 session） |
| 无 Expo 默认缓存副本 | PASS | `cache/ImagePicker` 不存在；导入文件均在 PhotoTempStore session |
| 失败批次回收 | 部分 PASS | 原生 catch 会释放本批已导入文件；批量中单张失败的真实 UI 场景未构造，见第 7 节 |

### 4.3 ACTION_OPEN_DOCUMENT 回退

- 实现使用 AndroidX `PickVisualMedia` / `PickMultipleVisualMedia`，系统无 Photo Picker 时会回退 `ACTION_OPEN_DOCUMENT`；本设备 API 35 有系统 Photo Picker，**回退分支未实际触发**。
- 判定：**UNVERIFIED**（源码/合约层有覆盖，真机回退未验证）。

### 4.4 URI 权限失效

- 导入在 ActivityResult 返回后立即进行，未构造“选择后、导入前权限被撤销”的真实场景。
- 判定：**UNVERIFIED**（Instrumentation 已覆盖缺失 URI、不可读、MIME 不符、超限；不等于真实权限撤销 UI 验收）。

---

## 5. 重拍进程终止与恢复

### 5.1 正常重拍

- 以真实餐食（单张正式照片、无食物、无在途任务）触发“重新拍摄”。
- 新餐食、照片、AIJob、重拍意图在同一 SQLite 事务提交；随后 `finishRetake` 校验新照片长度/SHA-256/缩略图，并在同一事务内逻辑删除旧餐食、标记 completed。
- 结果：新餐食 `18d3dcfe…` 活跃；旧餐食 `4a9301ea…` 软删除；`retake_operations` completed（attempts=1，无错误）；旧照片文件删除，新主图+缩略图存在；每个餐食只有一个 AIJob，无重复。
- 判定：**PASS**。

### 5.2 A：新餐食创建之前

- 触发重拍，按快门后立即 `am force-stop`。
- 结果：无新餐食、旧餐食仍活跃、`retake_operations` 为空；无新增临时照片，恢复后只有当前 session lock。
- 判定：**PASS（真实进程终止）**。

### 5.3 B：新餐食 + pending 意图提交之后、旧餐食删除之前

- 生产时序窗口很短（提交后立即进入 `finishRetake` 文件校验）。为稳定命中，在隔离调试运行时通过 CDP 将 `ExpoCrypto.digest` 包装为 15 秒阻塞，**不修改源码**；随后在第二个哈希延迟内执行真实 `am force-stop`。
- Metro 日志有 `submit.created {"mealId":"1ccb3e7f…"}`；数据库状态：
  - 新餐食 `1ccb3e7f…` 活跃；
  - 旧餐食 `ab27f9ee…` 仍活跃、未删除；
  - `retake_operations` 为 `14618ad6… pending, attempts=0`；
  - 新 AIJob `b3b3332c… queued`，旧 AIJob `759970f9… failed_final`，无重复；
  - 旧、新照片文件均存在。
- 判定：**PASS（真实进程终止；窗口由测试运行时延迟辅助扩大）**。这是真实进程终止，不是单纯 SQLite 故障注入；但必须披露延迟辅助。

### 5.4 C：旧餐食逻辑删除之后、completed 更新之前

- 实现将“旧餐食逻辑删除 + 重拍状态 completed”放在**同一个 SQLite 事务**提交。因此不存在“旧记录已删、操作仍 pending”的可单独命中状态。
- 未做真实进程 C 终止；Node 故障注入覆盖了逻辑删除后写 completed 前回滚、旧记录已删、缩略图缺失、替代记录缺失、重复恢复。
- 判定：**PASS（事务原子性）/ UNVERIFIED（独立 C 进程窗口）**。不得声称单独 C 真机通过。

### 5.5 D：恢复过程中再次终止

- 从 B 状态重启，使用 80MB 主图扩大恢复哈希窗口；在 `app_start` 后立即真实 `force-stop`。
- 结果：Metro **没有出现** `startup.recovery` 完成日志；数据库仍保持 pending、旧餐食活跃、新餐食活跃。说明恢复未提交。
- 恢复标准 395KB 照片后再次重启：`startup.recovery` 出现；`retake_operations` completed/attempts=1；旧餐食软删除；新餐食活跃；AIJob 无重复；文件齐全。
- 再重启一次：状态不变，操作仍 completed/attempts=1，无新 Job/文件，幂等。
- 判定：**PASS（启动恢复窗口内真实终止；未证明事务执行中，可能处于恢复前/中）**，最终恢复与幂等 PASS。

### 5.6 AIJob / 照片一致性

- 重拍全过程每个餐食仅一个 `recognize_photo` Job；无重复创建。
- 新照片主图长度、SHA-256、缩略图非空均满足恢复校验。
- 旧照片在旧餐食逻辑删除提交后删除；旧文件缺失不影响恢复。
- 判定：**PASS**。

---

## 6. 正式内测旧数据库升级

### 6.1 现状调查

- 正式包 `com.aihealth.mvp` 在本轮开始时确实是 `versionCode=17` / `versionName=0.3.1`，但其 `files` 只有：
  - `shared_prefs/…`
  - `files/profileInstalled`
  - `files/DevLauncherApp-BridgelessReactNativeDevBundle.js`
  - `no_backup/…`
- **没有 `files/SQLite`，没有 `files/photos`**。说明该安装从未初始化过数据库。
- 正式包缓存的旧 bundle 中 `retake_operations` 出现 0 次（属于 v9 之前的代码），但没有数据库文件，无法用于迁移验收。
- 设备用户 999（XSpace）未安装 aihealth 包；临时用户 10 已删除。
- Desktop、Downloads、Trae 附件目录未找到正式旧库副本。
- 随后正式包丢失（见第 2 节），更无法获取真实旧库。

### 6.2 结果

- 餐食记录保留、照片引用保留、AIJob 保留、DeepSeek Key 保留、未授权/已授权任务保留、`retake_operations` 初始化、重复迁移安全、迁移中断恢复：**UNVERIFIED（真实正式旧库）**。
- 已有的 Node SQLite 迁移测试（实际 v8 schema 文件库、合成餐食/照片/任务/授权、未提交迁移回滚、重复迁移、新库）随 `npm test` 通过，作为**补充证据**，不冒充正式内测旧库验收。
- 重建替代包是全新安装，会初始化 v9，不会产生“真实 v8 旧库原位升级”证据。
- 判定：**UNVERIFIED**。

---

## 7. Picker 异常与文件恢复

### 7.1 导入期间强制终止

- `pickImages(10)` 选择 10 张，点击“添加”后立即 `am force-stop`。
- 终止后 `cache/photo-temp/<sessionId>/` 留下 `0` 字节的 `*.jpg.part` 与 `session.lock`；正式照片数量保持 4（2 张主图+2 张缩略图）。
- 重启后：旧 session 被移除，新 session 只有 `session.lock`；`.part` 被清理；正式照片仍为 4。
- 判定：**PASS**。

### 7.2 批次部分失败

- 原生 `pickImages` 在导入异常时会逐个 `release` 本批已导入文件；单个释放失败进入 `pickerCleanup`，下次选图重试，进程结束由 stale session 扫描兜底。
- 但未构造“同一批次中一张成功、一张真实失败”的系统选择器 UI 场景（系统 Photo Picker 只展示可读图片；需要自定义 provider/云端失效 URI）。
- 判定：**UNVERIFIED（真实 UI 批次部分失败）**；源码与 Instrumentation 覆盖单张失败。

### 7.3 URI 失效 / 文件写入中断 / 删除失败

- URI 缺失/不可读/MIME 不符/超限：Instrumentation `importsContentBytesAndRejectsMismatchedUnreadableAndOversizedFiles` PASS。
- 文件写入中断：Instrumentation `writeFailureCleansPartAndNeverPublishesFormalFile`、`renameFailureReturnsFailureAndCleansPartFile` PASS。
- 删除失败：Instrumentation `deleteFailureKeepsManagedEntryAndAllowsRetry` PASS；真实 UI 删除失败未注入。
- 正式照片不被清理：Instrumentation `recoveryNeverTouchesDocumentPhotosOrUnrelatedCache` PASS；本机导入中断后正式照片数量不变。
- 判定：**PASS（Instrumentation）/ UNVERIFIED（真实 UI URI 失效、批次部分失败）**。

---

## 8. Release / R8

### 8.1 构建

- 主工程：`./gradlew :app:assembleRelease` 成功，APK 101MB（2026-11-07 14:31）。
  - `android.enableMinifyInReleaseBuilds=true`；
  - `minifyEnabled` 生效；
  - 4 个 ABI：arm64-v8a / armeabi-v7a / x86 / x86_64；
  - `assets/index.android.bundle` 2,247,112 bytes；
  - `classes.dex` 8,100,344 bytes。
- 隔离 worktree（`bbab42f`，仅改 applicationId/version 用于测试安装）：`:app:assembleRelease` 成功，101MB（14:43）。
- 未修改正式 EAS production profile。

### 8.2 R8 静态产物

- `modules/photo-temp/android/consumer-rules.pro`：
  - `-keepnames class expo.modules.camera.PictureRef`
  - `-keepnames class expo.modules.imagemanipulator.ImageRef`
- `mapping.txt`：
  - `expo.modules.camera.PictureRef -> expo.modules.camera.PictureRef`
  - `expo.modules.imagemanipulator.ImageRef -> expo.modules.imagemanipulator.ImageRef`
  - `expo.modules.phototemp.PhotoTempModule -> bc3`（类名被混淆，模块名/方法字符串保留）
- dex 字符串包含：`ExpoPhotoTemp`、`savePictureRef`、`saveImageRef`、`photo-temp`、`PictureRef`、`ImageRef`。
- 判定：**PASS（静态 R8 保留规则）**。

### 8.3 R8 运行时

- 测试包：worktree Release，R8 minify，`applicationId=com.aihealth.mvp.dev`，`versionCode=18`，`flags=[HAS_CODE]`（非 debuggable），安装到用户 0；测试后已恢复 debug 隔离包。
- 真机步骤：
  1. 启动 Release 包，直接进入主页（嵌入式 bundle，无 Metro）。
  2. 点击“记录一餐”，打开真实 CameraView。
  3. 点击快门：PictureRef → `savePictureRef`。
  4. 无 Key 自动保存：ImageManipulator `renderAsync` → ImageRef → `saveImageRef`/`promoteJpeg` → 正式目录。
  5. 出现“照片已存好”；关闭后详情页显示“本机餐食照片”“照片已保存”。
- Logcat 无 `FATAL`、`NoClassDefFoundError`、`UnsatisfiedLinkError`、`ExpoPhotoTemp` 异常。
- 判定：**PASS（同代码/同 R8 配置的隔离 Release 包）**。
- 限制：未在 `applicationId=com.aihealth.mvp` 的正式产物上做运行时验证；正式包本轮丢失，替代包为 debug dev-client，不是 R8 Release。

---

## 9. 工程回归

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| Kotlin JVM | **PASS，7 tests / 0 failures / 0 errors** | `:ai-health-photo-temp:testDebugUnitTest --rerun-tasks`，`PhotoTempStoreJvmTest` |
| Android Instrumentation（Store） | **PASS，21 tests / 0 failures** | `expo.modules.phototemp.PhotoTempStoreTest`，Redmi K60 |
| 进程终止 A/B/C 窗口 | **PASS（进程按预期崩溃）** | `PhotoTempProcessKillWindowTest`，每窗口 `INSTRUMENTATION_RESULT: shortMsg=Process crashed.` |
| 终止后恢复 A/B/C | **PASS，3 × 1 test** | `PhotoTempProcessKillRecoveryTest`，每窗口 `OK (1 test)` |
| TypeScript | PASS | `npm run typecheck` |
| ESLint | PASS（0 error / 1 warning） | 既有 `__tests__/ui/records-injection.test.tsx:2` 未使用变量 |
| Node 测试 | PASS，517 | `npm test` |
| Jest UI | PASS，31 suites / 284 tests | `npm run test:ui` |
| 密钥扫描 | PASS，397 files | `npm run scan:secrets`，未发现疑似真实 DeepSeek Key |
| `git diff --check` | PASS | 无空白错误 |
| `npm run verify` | PASS | typecheck + lint + Node + Jest + secrets |
| Android Debug 构建 | PASS | 主工程 `assembleDebug`，202MB，4 ABI |
| Android Release 构建 | PASS | 主工程 `assembleRelease`，101MB，4 ABI |

未删除、未跳过任何既有测试。

---

## 10. 证据索引

- JVM：`modules/photo-temp/android/build/test-results/testDebugUnitTest/TEST-expo.modules.phototemp.PhotoTempStoreJvmTest.xml`
- Instrumentation：`/tmp/c232c/instr-store.log`、`/tmp/c232c/window-{A,B,C}.log`、`/tmp/c232c/recovery-{A,B,C}.log`
- Node/Jest/verify：`/tmp/c232c/node-tests.log`、`/tmp/c232c/jest.log`、`/tmp/c232c/verify.log`
- Release 构建：`/tmp/c232c/build-release.log`、`/tmp/c232c/devrel-build.log`
- R8 产物：`android/app/build/outputs/apk/release/app-release.apk`、`android/app/build/outputs/mapping/release/mapping.txt`
- 相机：`/tmp/c232c/photos/main.jpg`（全黑，1536×2048）、`/tmp/c232c/photos/thumb.jpg`（240×320）
- Picker：`/tmp/c232c/picker-limit4-tap.png`（“最多可选择 3 项”）、`/tmp/c232c/release-detail.png`
- 重拍 B：`/tmp/c232c/b2.sqlite`（pending 状态）、`/tmp/c232c/metro.log` 中 `submit.created {"mealId":"1ccb3e7f…"}`
- D：`/tmp/c232c/d-watch2.log`、`/tmp/c232c/d3.sqlite`（pending 保持）、`/tmp/c232c/final1.sqlite`、`/tmp/c232c/final2.sqlite`
- 正式包调查：`/tmp/c232c/formal-cache.js`（旧 bundle，无 `retake_operations`）
- 重建正式替代包：`/sdcard/Download/aihealth-mvp-0.3.1-rebuild.apk`

---

## 11. 剩余风险

1. **正式包已被替代包恢复，但签名/构建与原 EAS 包不同**：`com.aihealth.mvp` 当前是仓库重建的 debug dev-client 替代包（`versionCode=17` / `versionName=0.3.1` / `DEBUGGABLE`），已由用户在 15:00:52 手动安装；原 EAS 签名未知，后续 EAS 更新可能需要卸载。正式包原有数据目录在丢失前就不存在数据库，替代包会初始化新的 v9 数据库。
2. **真实 v8 旧库迁移 UNVERIFIED**：正式包从未初始化数据库；无真实旧库副本。重建替代包只能初始化 v9。
3. **相机真实场景 UNVERIFIED**：设备取景全黑，保存的 JPEG 像素全黑；链路成功但不能证明正常场景成像。
4. **Picker 回退/URI 失效/批次部分失败 UNVERIFIED**：设备有系统 Photo Picker，未触发 `ACTION_OPEN_DOCUMENT`；未构造选择后权限撤销；未构造同批部分失败。
5. **C 独立进程窗口不存在**：逻辑删除与 completed 在同一事务，无法单独命中；未做真实 C 终止。
6. **B 窗口由运行时延迟辅助扩大**：真实进程终止，但 `ExpoCrypto.digest` 15 秒阻塞是测试运行时包装，不是生产时序。
7. **R8 运行时在 dev applicationId 测试包**：同一代码/R8 配置，但不是 `com.aihealth.mvp` 正式产物。
8. **隔离调试包版本号变更**：为恢复被 Release 测试包覆盖的 dev 包，Worktree debug 构建使用 `versionCode=18`；dev 包数据保留，但版本号不再是原始 6。
9. **临时用户操作**：曾创建/删除用户 10；主用户 0 的 dev 包数据保留，XSpace 999 未改动。正式包丢失原因无法确证。

---

## 12. 是否建议进入 C 轮最终审计

**不建议无条件进入 C 轮最终审计。**

理由：
- 正式包已用仓库重建替代包恢复，但签名/构建/更新路径未确认；
- 真实正式旧库 v8→v9 原位升级仍 UNVERIFIED；
- 相机真实场景成像未验证；
- Picker 回退、URI 权限失效、批次部分失败仍是缺口；
- C 窗口无法单独真实终止，B 窗口依赖运行时延迟辅助。

如果 C 轮审计范围限定为**只读代码/实现审计**，可以进入，但必须携带本报告全部 UNVERIFIED 项，并在审计结论中单列“正式包与旧库迁移风险”。如果 C 轮包含发布/升级审计，建议先完成：
1. 正式包恢复并确认签名/更新路径；
2. 获取真实 v8 库副本并完成原位升级；
3. 真实场景相机验收；
4. 对 Picker 异常分支明确接受或补齐测试。

---

## 13. Git 与交付状态

- 分支：`spike/c2-3-2b2-android-camera`；HEAD：`bbab42f`。
- 主工作区未修改源码；未提交、未合并、未推送。
- 既有 `assets/moonlight-background.png` 删除保留原状，未恢复、未提交。
- 本报告为未跟踪文件。
- 临时 worktree `/tmp/c232c-reltree` 仅用于构建测试包；主仓库未受影响。
