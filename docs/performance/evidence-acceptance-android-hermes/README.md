# Android / Hermes 验收证据（codex/acceptance-android-hermes）

- 源码基线：`36d01024557434654e94f769a81913b6a5a5429c`
- 分支：`codex/acceptance-android-hermes`（独立 worktree，未合入 master、未推送、未部署）
- 设备：Xiaomi 23013RK75C（Redmi mondrian），Android 15 / SDK 35，fingerprint
  `Redmi/mondrian/mondrian:15/AQ3A.250002.002/OS3.0.8.0.VMNCNXM:user/release-keys`，
  arm64-v8a，1440×3200，density 560（3.5），序列号 `9bf4704`
- 屏幕刷新率：120 Hz（modeId 2；另有 60/90 Hz 模式可选）
- 日期：2026-12-02
- 归档结论：**部分验收**；已通过项与证据缺口分别列示，待验项不作为通过结论。

## 被测包

| 项目 | 值 |
| --- | --- |
| 托管包 | `com.aihealth.mvp`，versionName 0.4.9 / versionCode 70 |
| 构建方式 | EAS local managed workflow，`hosted-internal` profile |
| APK SHA-256 | `9e25a24562c10e457fff082d57ca3926e81263fba4edac33a24fc462f14c3c16` |
| Android bundle SHA-256 | `9a113959e7cc5668f74f884b5264147fed54d7d6f204373d02eda53c311e06e1`（2,915,936 bytes） |
| Hermes | 字节码 magic `c61fbc03c103191f`，bytecode version 99，arm64-v8a 原生库 |
| JSC | 未打包 |
| 确认方式 | 安装后从设备 `/data/app/.../base.apk` 重新计算 SHA-256，与构建产物一致 |

构建与安装细节见 `results/raw/hosted-hermes.json`、`hosted-local-build.log`、`hosted-apk-verify.txt`。

照片模块仪器测试宿主（自测 APK）：

| 项目 | 值 |
| --- | --- |
| 包 | `expo.modules.phototemp.test` |
| APK | `modules/photo-temp/android/build/outputs/apk/androidTest/debug/ai-health-photo-temp-debug-androidTest.apk` |
| SHA-256 | `fab7d6c6c60d6876ff2116d797f8930ca82354afc2fd3ca8c8dba06165832f2a` |
| 设备内 base.apk SHA-256 | 同上（当前安装副本直接执行 `adb shell sha256sum` 复核一致；旧导出件已排除） |
| Runner | `expo.modules.phototemp.test/androidx.test.runner.AndroidJUnitRunner` |

设备安装副本校验见 `results/raw/final-instrumentation-device-apk-verify.txt`，记录了设备路径、
`lastUpdateTime`、原始哈希输出及其与最终测试轮次的时间对应关系。

> 小米后台启动限制：仪器测试需要
> `adb shell appops set expo.modules.phototemp.test 10021 allow`，
> 否则外部 Photo Picker 会被 `Abort background activity starts` 拦截。

## 通过 / 失败 / 跳过

| 验收项 | 结论 | 证据 |
| --- | --- | --- |
| 真实系统相册：选择、取消 | 通过 | `results/raw/select-driver.json`、`cancel-driver.json`；选择导入 2048×1536 / 484,481 bytes |
| 回调丢失后再选图 | 通过 | `missing-driver.json`；首次真实导入后宿主回调被丢弃，重试选择成功再次导入 |
| Activity 销毁重建后旧回调不影响下一次选图 | 通过 | `recreate-driver.json`；日志 `recreated_retry_selected_stale_ignored` |
| Photo 生命周期仪器套件（8 项） | 通过（OK 8 tests / 71.775 s） | `photo-picker-lifecycle-final-apk.txt` |
| PhotoTempStore 仪器套件（28 项） | 通过（OK 28 tests / 1.813 s） | `photo-temp-store-final-apk.txt` |
| 进程终止 A/B/C + 重启恢复 | 通过（终止进程按预期崩溃；恢复各 OK 1 test） | `photo-process-kill-{A,B,C}-{terminate,recovery}-final.txt` |
| 真实相机拍照 / 重拍 / 取消 / 保存中退出 | 通过 | `camera-*-logcat.txt`、`camera-save-home-*-resume-am.txt` |
| 迟到回调、旧照片恢复、预览写盘失败回退 | 部分通过：写盘失败回退仪器测试通过；真机预览编码失败后的界面回退待验 | `photo-temp-store-final-apk.txt`；Jest/Node 证据见下 |
| 320px 缩略图、主图回退、占位 | 通过（UI 测试 + 设备日志尺寸） | `camera-ui-jest.txt`、`camera-capture-logcat.txt` |
| 空数据 / 已有数据 / 待恢复识别 三种冷启动 | 部分通过（各 5 轮启动采样完成；待恢复队列缺同一 9 任务的前快照） | `cold-{empty,existing,pending-recovery}-summary.json`、`cold-pending-recovery-queue-comparison.json` |
| 图片解码 / 首张预览耗时 / 峰值内存 | 通过（每例 20 轮） | `image-decode-summary.json`、`probe-capture-summary.json`、`probe-camera-memory.json` |
| 列表滚动掉帧 | 已采样（无历史版本基线，不单独作通过判定） | `gfxinfo-scroll-existing.txt`、`scroll-jank-summary.json` |
| 慢轮询实际 GET 间隔 / 网络耗时 / 终态显示耗时 | 待验（设备无可用托管账号 + 网关） | 见“待验项” |
| 设备重启后复用原 operationId、零重复 POST | 待验（设备级无网关样本） | 单测证据见“待验项” |
| Jest 相机 UI 套件 | 通过（60 tests / 4 suites） | `camera-ui-jest.txt` |
| Node 全量测试 | 通过（981 tests，0 fail） | `retake-recovery-node-tests.txt` |

## 性能实测（P50 / P95）

### 1. 图片解码（真实 Fresco `ReactImageView`，20 轮/例，2 轮预热，density 3.5）

| 用例 | 解码尺寸 | P50 | P95 | PSS 峰值 | native heap 峰值 |
| --- | --- | --- | --- | --- | --- |
| 有界预览 / 相机 | 1306×980 | 37.45 ms | 42.81 ms | 257,011 KB | 47,925 KB |
| 主图回退 / 列表 | 256×192 | 45.04 ms | 54.81 ms | 233,031 KB | 36,005 KB |
| 原图回退 / 相机 | 1280×960 | 56.44 ms | 61.07 ms | 255,012 KB | 51,451 KB |
| 320px 缩略图 / 列表 | 240×180 | 42.11 ms | 53.60 ms | 220,704 KB | 27,225 KB |

计时为 `ControllerListener.onSubmit → onFinalImageSet`；原始 80 条逐轮样本见
`image-decode-samples-live.txt`。

### 2. 拍照产物与首张预览

- 原图：2304×1728，quality 100
- 有界预览：1307×980，quality 80（预览生成晚于原图 P50 18 ms / P95 31 ms）
- 缩略图：320×240（竖拍 240×320），quality 80（晚于原图 P50 156 ms / P95 231 ms）
- 单次“快门→原图发布”：560 ms（n=1，样本不足，仅记录）
- 相机内存（一次真实拍照期间轮询 `dumpsys meminfo`，33 个样本）：
  PSS 峰值 368,564 KB（约 360 MB），RSS 峰值 512,696 KB，PSS 中位 250,031 KB。
  归档仅含 33 次轮询的汇总，未保留逐次 `meminfo` 原始输出。

### 3. 冷启动（本地模式探针，Hermes，5 轮/场景，强制停止后 `am start -W`）

| 场景 | JS ready P50/P95 | 首页可交互 P50/P95 | am TotalTime P50/P95 | SQLite 调用 | SQLite P50/P95 |
| --- | --- | --- | --- | --- | --- |
| 空数据 | 823.9 / 849.5 ms | 1496.1 / 1534.4 ms | 2134 / 2187 ms | 225 次 | 3.88 / 9.46 ms |
| 已有数据（9 餐，无待恢复） | 784.9 / 812.5 ms | 1597.7 / 1625.9 ms | 2014 / 2033 ms | 225 次 | 3.91 / 8.80 ms |
| 待恢复识别（9 个 queued job） | 798.0 / 840.6 ms | 1551.3 / 1615.1 ms | 2101 / 2135 ms | 230 次 | 4.14 / 8.76 ms |

- 待恢复场景前后 SQLite 快照以一致的 SHA-256 截断别名逐任务比对：8 个共有任务的 ID、
  状态 `queued`、attempts 0 均未变化。第 9 个任务在前快照之后、首轮冷启动之前创建，
  仅出现在后快照；缺少同一 9 任务队列的 5 轮前快照，故不能断言 9 个任务均未变化，
  也不能仅凭这些快照断言冷启动没有新建任务。详见
  `results/raw/cold-pending-recovery-queue-comparison.json`。
- 托管包（已有 1 条记录）仅记录 `am start -W`：TotalTime P50 542 ms / P95 588 ms，Displayed 与之相同
  （`hosted-cold/summary.json`）。该包为 release，未内置 SQLite 探针，故无原生往返数据。
- 本地探针为 debuggable preview 构建，绝对耗时不能直接与托管 release 对比；同设备托管包
  `am` 数据仅作启动基线。

### 4. 列表滚动掉帧（记录列表 9 条，6 组上/下快速滑动）

`dumpsys gfxinfo`（996 帧）：

- Janky frames：20（2.01%，按 120 Hz 帧截止判定）
- `gfxinfo` Janky frames (legacy)：442（44.38%）
- 帧耗时 P50 13 ms / P90 20 ms / P95 23 ms / P99 25 ms
- GPU P50 11 ms / P90 15 ms / P95 16 ms

`framestats` 逐帧缓冲实算（120 帧，FrameCompleted−IntendedVsync，与上述 legacy 指标分开统计）：

- P50 11.17 ms / P90 24.04 ms / P95 24.18 ms / P99 24.36 ms，最大 26.56 ms
- 超过 16.7 ms：49 / 120 帧（40.83%）

说明：44.38% 来自 996 帧 `gfxinfo` legacy 汇总；49/120 来自 120 帧 `framestats`
缓冲实算，两者样本和口径不得混用。120 Hz 下 16.7 ms 为两帧预算。
可比基线：本设备暂无历史版本同场景数据，**待验**；可供后续比较的原始数据已归档。

## 待验项与证据缺口

1. **托管慢轮询实际 GET 间隔、网络耗时与终态显示耗时**：托管包需要可用账号与网关，
   本机托管包虽已登录，但验收探针无账号；本地模式没有 `visionGateway`，不会产生 GET。
   因此实际 GET 间隔、网络耗时、终态显示耗时无设备级样本。
   代码与单测证据：
   - 慢轮询延迟 `2_000 ms`：`src/application/jobRunner.ts:455`，15 s 后且非 recovery 时启用
     （`src/application/jobRunner.ts:499`）。
   - 轮询节奏断言 `[9_250, 22_000, 24_000, 26_000]`（22 s 后 2 s 一档）：
     `__tests__/managed-ai-access.test.ts:365`；轮询启动与后台暂停见同文件 350 行附近。
2. **设备重启后复用原 operationId 且零重复 POST**：同样受限于账号与网关，无设备级网关样本。
   单测证据：
   - 请求体 `operation_id` 使用已保存任务 ID：`__tests__/photo-submit-guards.test.tsx:175`；
   - 同一任务只触发一次队列执行：同文件 `:173`；
   - 原 operationId 只读恢复、不重复 POST：`__tests__/recipe-assistant.test.ts:135`。
3. **真机触发预览编码失败后的界面回退**：已通过的预览写盘失败回退证据保留在
   `photo-temp-store-final-apk.txt` 的
   `previewWriteFailureWithActiveSessionStillReturnsReadableOriginal`；`retake-recovery-node-tests.txt`
   还记录了预览生成失败回退原图 URI 的自动化测试。缩略图/主图失败回退与占位由
   `__tests__/ui/meal-thumbnail.test.tsx`（6 项）覆盖，但真机尚未触发预览编码失败并核对界面回退，
   仍列为待验。
4. **待恢复识别 5 轮前后队列一致性**：现有前快照 8 个任务、后快照 9 个任务，第 9 个缺少
   同一队列的前快照。需在同一 9 任务队列上重取 5 轮前后快照，再逐一核对脱敏 ID、状态和 attempts。
5. **可比基线**：滚动与冷启动均无本设备历史版本数据，建议后续版本按同一命令复测。

## 复现命令

```bash
# 仪器测试（先解除小米后台启动限制）
adb -s <serial> shell appops set expo.modules.phototemp.test 10021 allow
adb -s <serial> shell am instrument -w -r -e class expo.modules.phototemp.PhotoTempStoreTest \
  expo.modules.phototemp.test/androidx.test.runner.AndroidJUnitRunner
adb -s <serial> shell am instrument -w -r -e class expo.modules.phototemp.PhotoPickerLifecycleTest \
  expo.modules.phototemp.test/androidx.test.runner.AndroidJUnitRunner
python3 tools/drive_real_picker.py select|cancel|missing|recreate --out results/raw
adb -s <serial> shell am instrument -w -r -e class expo.modules.phototemp.PhotoTempProcessKillWindowTest \
  -e window A expo.modules.phototemp.test/androidx.test.runner.AndroidJUnitRunner
adb -s <serial> shell am instrument -w -r -e class expo.modules.phototemp.PhotoTempProcessKillRecoveryTest \
  -e window A expo.modules.phototemp.test/androidx.test.runner.AndroidJUnitRunner

# 冷启动（三种场景）
python3 tools/cold_start_sampler.py --label cold-empty --rounds 5 --out results/raw
python3 tools/seed_existing_dataset.py --db <pulled.sqlite>
python3 tools/cold_start_sampler.py --label cold-existing --rounds 5 --out results/raw
python3 tools/cold_start_sampler.py --label cold-pending-recovery --rounds 5 --out results/raw

# 列表滚动掉帧
adb -s <serial> shell dumpsys gfxinfo com.aihealth.mvp.acceptance reset
# 在“饮食”记录列表执行 6 组上/下滑动后：
adb -s <serial> shell dumpsys gfxinfo com.aihealth.mvp.acceptance
adb -s <serial> shell dumpsys gfxinfo com.aihealth.mvp.acceptance framestats
```

## 证据索引

- `results/raw/hosted-hermes.json`：托管包、bundle、Hermes 字节码与安装校验
- `results/raw/hosted-cloud-failed.log`、`hosted-cloud-failed-remote.txt`：已脱敏的失败构建日志，
  保留失败阶段、退出码 1 与锁文件诊断
- `results/raw/final-instrumentation.json`：最终测试 APK 哈希、套件结果与日志索引
- `results/raw/final-instrumentation-device-apk-verify.txt`：最终设备安装副本哈希与轮次对应记录
- `results/raw/cold-*-summary.json`：三种冷启动逐轮与汇总
- `results/raw/cold-pending-recovery-queue-comparison.json`：9 个脱敏任务标识的前后比对及证据缺口
- `results/raw/image-decode-summary.json`、`image-decode-samples-live.txt`：解码逐轮样本
- `results/raw/probe-capture-summary.json`、`probe-camera-memory.json`：拍照时延与内存
- `results/raw/gfxinfo-scroll-existing*.txt`、`scroll-jank-summary.json`：滚动帧数据
- `results/raw/camera-*-logcat.txt`：相机流程与尺寸/质量日志
- `results/raw/camera-ui-jest.txt`、`retake-recovery-node-tests.txt`：Jest 60 项、Node 981 项
- `tools/`：驱动、采样、种子和仪器测试源码

## 脱敏说明

EAS 构建日志中的用户名、账号名、actor ID、遥测 DSN 与签名 URL 均已替换为脱敏占位符；
`EXPO_TOKEN=********` 继续保持遮蔽，失败阶段、退出码和诊断信息未删除。

证据仅保留包名、设备型号/系统版本、图片尺寸、字节数、耗时与 SQL 语句前缀；
不含图片内容、文件名、账号标识、令牌、请求体或用户输入。Photo Picker 驱动未归档
个人相册照片或时间戳（`personalGalleryArtifactsArchived: false`）。
