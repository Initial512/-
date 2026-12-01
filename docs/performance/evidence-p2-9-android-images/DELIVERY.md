# P2-9 Android 相机预览原型与餐食缩略图证据交付

2026-12-01（北京时间）。交付分支为 `perf/p2-9-android-images`。原型和测量证据固定在 `cc614b37b14b9a33c29767c5060089882bfb8f2f`。本记录随该分支归档。

## 提交链与证据

| 完整 SHA | 职责 |
| --- | --- |
| `df5badb864b6eb3ed881702c3be6f82fc7ed800c` | 原型基线，包含 `523ee382f94c9d44d330e98dfbc52afe3c1128a7` 的餐食缩略图回退和迟到错误保护。 |
| `f055ad0afb4c7cb87ed7e17e90691e0c59954c72` | 有界 Android 相机预览原型，分流原图与预览，管理伴生文件生命周期。附 Fresco 尺寸探针、缩略图对照和首批证据。 |
| `08becf82eb105c56c810be96727706ff55567be5` | 预览写入期间原生会话销毁后，保存返回失败。普通预览失败时仍使用可读原图。加入默认 headless 探针和归档输出保护。 |
| `cc614b37b14b9a33c29767c5060089882bfb8f2f` | 修正独立报告跨目录数据链接，补齐归档 README 的逐字节重建步骤。本轮在此提交复跑。 |

已核对上述提交依次为直接父子关系，且三个原型提交均可沿交付分支取回。开工时分支 HEAD 为归档锚点，工作树干净。`08becf8` 到归档锚点的客户端源码与测试无差异。

仓库内路径为 `docs/performance/evidence-p2-9-android-images/`。证据入口为 [README.md](README.md)，其同目录包含 [原始 JSON](results-p2-9-android-images.json)、[Fresco 探针](FrescoDecodeProbe.java)、[探针启动脚本](run.sh)、[报告生成器](generate-report.mjs)及[旧基线接线补丁](camera-preview-wiring.patch)。这六个文件已逐字节核对固定提交的 Git 内容。

## 复跑与归档完整性

在已经包含交付分支的主仓或克隆中，设置 `REPO` 后可建立固定提交的检出。探针使用 JDK 21、Gradle 缓存中的 Fresco 3.7.0 和本机 Android SDK。本轮环境为 macOS arm64、Temurin 21.0.13 和 Node.js 24.22.1。

```bash
REPO=/path/to/qingshi-repository
ANCHOR=cc614b37b14b9a33c29767c5060089882bfb8f2f
CHECKOUT="$(mktemp -d)"
git -C "$REPO" worktree add --detach "$CHECKOUT" "$ANCHOR"
cd "$CHECKOUT"

KIT=docs/performance/evidence-p2-9-android-images
shasum -a 256 "$KIT/README.md" "$KIT/results-p2-9-android-images.json"
bash "$KIT/run.sh"
```

将 `REPRO_JSON` 设为探针打印的新 JSON 路径，再运行报告生成和归档比较。

```bash
REPRO_JSON=/path/printed/by/run.sh/results-p2-9-android-images.json
VERIFY="$(mktemp -d)"
node "$KIT/generate-report.mjs" "$REPRO_JSON"

mkdir -p "$VERIFY/source 目录" "$VERIFY/report output" "$VERIFY/archive-copy"
cp "$REPRO_JSON" "$VERIFY/source 目录/复跑结果 (5 轮).json"
node "$KIT/generate-report.mjs" "$VERIFY/source 目录/复跑结果 (5 轮).json" \
  "$VERIFY/report output/report.md"

cp "$KIT/results-p2-9-android-images.json" "$VERIFY/archive-copy/results-p2-9-android-images.json"
node "$KIT/generate-report.mjs" "$VERIFY/archive-copy/results-p2-9-android-images.json" \
  "$VERIFY/archive-copy/README.md"
cmp "$KIT/README.md" "$VERIFY/archive-copy/README.md"
shasum -a 256 "$KIT/README.md" "$KIT/results-p2-9-android-images.json"
git diff --check
git diff --check df5badb HEAD
```

| 检查 | 本轮结果 |
| --- | --- |
| 无参数默认 headless 探针 | 退出码 0。新目录中的 JSON 可解析，含 8 个相机样本、200 条列表对照、5 轮测量。运行产物的 SHA-256 为 `f65c883152544133a23b64f54500b277b44a282a14cd53d2db016c0b8e6f9f44`。 |
| 默认临时报告和显式跨目录报告 | 每份报告的两处链接均能解析并读取实际输入 JSON。输入文件哈希与报告声明一致。跨目录用例覆盖中文、空格和括号。 |
| 归档 README 重建 | 原始 JSON 以原文件名复制到独立目录后，在同目录生成 README。`cmp` 退出码 0，逐字节一致。 |
| 覆盖保护 | 归档 README、归档 JSON、输入 JSON 各验证直接路径、文件符号链接、硬链接、目录符号链接，共 12 项。生成器均以退出码 1 拒绝，目标哈希保持一致。 |
| 差异检查 | `git diff --check` 和 `git diff --check df5badb HEAD` 通过。 |

| 归档文件 | 复跑前、复跑后相同的 SHA-256 |
| --- | --- |
| `README.md` | `9cb9b24e5b527577376c88aa8ddafc9b5a6a85b3757dac21407e9d6956f103bb` |
| `results-p2-9-android-images.json` | `97c2660c709e707717247c7d4bbe47866cf1d23940c702581ba5e114259f4ec7` |

## Android 构建与定向回归

Android Gradle 构建和测试在固定提交 `cc614b37b14b9a33c29767c5060089882bfb8f2f` 上核对，同一客户端源码也对应 `08becf82eb105c56c810be96727706ff55567be5`。全新检出可先安装已有客户端依赖，在 `health-ai-app/` 执行 `npx expo prebuild --platform android --no-install` 生成 Android 工程。本轮复用了此前生成的工程和本机 Gradle 缓存。

在 `health-ai-app/android/` 执行了以下命令。

```bash
./gradlew --offline --console=plain :app:assembleDebug :app:assembleDebugAndroidTest \
  :ai-health-photo-temp:testDebugUnitTest :ai-health-photo-temp:assembleDebugAndroidTest \
  -PphotoTempTestArm64Only=true
./gradlew --offline --console=plain :ai-health-photo-temp:testDebugUnitTest --rerun \
  -PphotoTempTestArm64Only=true
```

- 首次 Gradle 命令返回 `BUILD SUCCESSFUL`，389 个任务中 19 个执行、370 个为 up-to-date。已核对 App Debug APK、App androidTest APK 和 photo-temp androidTest APK。设备端仪器测试待执行。
- 第二条命令强制执行了 JVM 测试任务。XML 合计 **32 通过、0 失败、0 跳过**，其中 `PhotoDirectoryJvmTest` 13 项、`PhotoTempModuleQueueTest` 1 项、`PhotoTempStoreJvmTest` 18 项。报告位于 `health-ai-app/modules/photo-temp/android/build/test-results/testDebugUnitTest/`。

| 构建产物路径 | 本轮核对的 SHA-256 |
| --- | --- |
| `health-ai-app/android/app/build/outputs/apk/debug/app-debug.apk` | `b1d2a1a186a4ad09ab20d824380d20310252623e73788c341aabbf5533a08dd8` |
| `health-ai-app/android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk` | `0183904e9e27cc5518b43e97b2f94bbd384e42a86c92fade7f99891319c03d78` |
| `health-ai-app/modules/photo-temp/android/build/outputs/apk/androidTest/debug/ai-health-photo-temp-debug-androidTest.apk` | `105c0067a0a06c1266e11c64897c95c54bb83a76f350b82bfa253b1cf7aa785c` |

在 `health-ai-app/` 运行的 Node 回归 **28/28**，Jest UI 回归 **5 个套件、60/60**，类型检查与架构审计均通过。

```bash
node --import ./__tests__/helpers/externalNetworkGuard.cjs --test \
  --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
  __tests__/camera-preview.test.ts __tests__/photo-cleanup.test.ts \
  __tests__/meal-photo-cloud.test.ts __tests__/photo-temp-prototype-isolation.test.ts

./node_modules/.bin/jest --config jest.config.cjs --runInBand \
  __tests__/ui/meal-thumbnail.test.tsx __tests__/ui/meal-list-thumbnail-regression.test.tsx \
  __tests__/ui/records-camera.test.tsx __tests__/ui/home-date.test.tsx __tests__/photo-submit-guards.test.tsx

npm run typecheck
npm run audit
```

## 第二批合入后

保留合成 JPEG 产物尺寸、Fresco 推算尺寸和桌面 JVM 代理耗时的各自口径。Android 真机实际解码尺寸、预览生成及出现耗时、峰值内存和掉帧留待真机验收。

按最终 `usePhotoCapture.ts` 和 `MealCameraScreen.tsx` 重新接线，保留 `confirmedAt` 和识别埋点。界面优先使用预览 URI，并可回退到原图。保存和识别继续使用原图 URI。接线后复跑拍照、重拍、取消、保存中退出、迟到回调和照片恢复。餐食列表沿用 320px 缩略图与现有回退行为。
