# P2-9 剩余项（Android 相机预览与餐食列表缩略图解码）原型与尺寸证据

2026-12-01（北京时间）。独立工作树 `/private/tmp/qingshi-p2-9-android-images`，分支 `perf/p2-9-android-images`。

- **基线 SHA**：`df5badb864b6eb3ed881702c3be6f82fc7ed800c`（`master` 已提交版本，已包含 `523ee382f94c9d44d330e98dfbc52afe3c1128a7` `MealThumbnail` 回退与迟到错误保护）。
- **工具与运行时**：macOS arm64、OpenJDK 21、Kotlin 2.2、React Native `0.88.1`、Fresco `3.7.0`（直接调用 `~/.gradle/caches` 中同版本 `imagepipeline-base-3.7.0-runtime.jar` / `imagepipeline-3.7.0-runtime.jar`）、Node.js `v24`、Jest `30.5.2`。
- **数据单源与校验**：本报告所有表格与数字均由 [generate-report.mjs](generate-report.mjs) 直接读取归档数据生成，禁止手工抄写。
  - **数据文件**：[results-p2-9-android-images.json](results-p2-9-android-images.json)
  - **数据 SHA-256**：`97c2660c709e707717247c7d4bbe47866cf1d23940c702581ba5e114259f4ec7`
  - **计时轮数**：预热 1 轮 + 实测 `5` 轮
- **四类口径严格区分**：
  1. **合成 JPEG 产物尺寸**：由 Java `ImageReader` 直接从真实写入磁盘的合成 JPEG 文件头读回（`width×height` 与精确字节数）。
  2. **请求缩放尺寸**：按 React Native `0.88.1` `ReactImageView.kt:569-589` 规则计算传给 Fresco 的 `ResizeOptions(round(viewPx * resizeMultiplier))`。
  3. **Fresco 3.7.0 推算尺寸**：直接调用 Fresco `3.7.0` 运行库 `JpegTranscoderUtils.getSoftwareNumerator`（`NativeJpegTranscoder` DCT `numerator/8`）与 `DownsampleUtil.determineSampleSize`（`inSampleSize`）计算系数及推算输出尺寸。
  4. **桌面 JVM 代理耗时与待测 Android 真机结果**：
     - 下表编码/缩放耗时为桌面 JDK 21 `BufferedImage` 双线性缩放 + `ImageIO` JPEG 编码代理值；**生产 Android `PhotoTempStore` 预览路径还额外包含 `.part` 写盘、`output.fd.sync()`（`fsync`）与同目录原子 `rename`**。
     - **Android 真机实际解码尺寸**（Skia `BitmapFactory` / `libjpeg-turbo` 输出位图与 `Image onLoad`）、**真机 `Bitmap.createScaledBitmap` + `Bitmap.compress` + `fsync` 耗时**、**预览出现耗时**及**峰值内存/滚动掉帧**均标记为**待真机验证**。
- **与第二批隔离边界**：
  - 本轮仅修改第二批未改动的 `health-ai-app/modules/photo-temp/*` 与 `health-ai-app/src/infrastructure/photos/cameraPreview.ts`。
  - 涉及第二批改动路径的 `usePhotoCapture.ts`、`MealCameraScreen.tsx`、`mealPhotoCloud.ts` 与 `MealRoute.tsx` 本轮不接入；第二批合入后将基于最终 `usePhotoCapture.ts` 与 `MealCameraScreen.tsx` **重新生成接线差异**，完整保留 `confirmedAt` 传递与现有埋点。
  - `MealThumbnail.tsx` 与 `THUMB_MAX_EDGE_PX = 320` 保持基线不变。

---

## 1. 相机预览：路径追踪、有界预览原型与尺寸/耗时证据

### 1.1 原图进入预览路径与两次内存分配区分

1. `MealCameraScreen.tsx:80-102` `take()` → `CameraOverlay.tsx:16-25` 调用 `view.takePictureAsync({ pictureRef: true, quality: 1, exif: false, shutterSound: false })` 取得 `PictureRef`（`SharedRef<Bitmap>`），再调 `native.savePictureRef(ref, { quality: 1 })`，并在 `finally` 中 `ref.release()`。
2. `PhotoTempStore.save(bitmap, 100)` 将全传感器 `Bitmap` 写盘至 `<cacheDir>/photo-temp/<sessionId>/<fileId>.jpg`；随后 `usePhotoCapture.ts:170` `setCameraPhoto(next.input.sourceUri)` 把全分辨率临时图 URI 传给 UI，与 `persistPhoto` 并发读盘解码。

**两次分配边界**：
- **拍照阶段已有的原图分配（本改动无法消除）**：`expo-camera` 的 `ResolveTakenPicture.kt:117,255-280` 在返回 `PictureRef` 前已将传感器字节解码并旋正为全尺寸 ARGB_8888 `Bitmap`（如 `4000×3000` 占 `48,000,000 B / 45.78 MiB`），随 `ref.release()` 释放。
- **UI 展示造成的再次解码与转码（本原型消除）**：UI 改读由同一 `PictureRef` 内存位图派生的有界 `<fileId>.preview.jpg`，免去 Fresco 并发读取 12MP 原图并执行 `NativeJpegTranscoder` 转码的开销。

### 1.2 原型实现与生命周期/并发修复

- **原生层（`modules/photo-temp`）**：
  - [PhotoTempModels.kt](../../../health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempModels.kt)：定义 `PhotoTempPreviewSpec`、`PhotoTempPreviewInfo`、`PREVIEW_SUFFIX = ".preview.jpg"`、`computePreviewDimensions`，并在 `PhotoTempManagedFile` 中增加 `previewFile`、`previewByteSize` 与 `originalPromoted`。
  - [PhotoTempStore.kt](../../../health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempStore.kt)：
    - `save(bitmap, qualityPercent, preview)` 先落盘原图 `<fileId>.jpg`，再从同一 `Bitmap` 缩放并经 `.part → fsync → rename` 原子发布伴生 `<fileId>.preview.jpg`，`finally` 立即回收缩放位图；统一经 `finalizeSaveWithPreview` 收尾：若预览写入期间原生会话已关闭或失效，返回明确的 `E_SESSION_CLOSED` / `E_SESSION_CHANGED` 失败结果并按会话清理规则回收原图、预览与 `.part`；若会话仍有效而普通预览缩放或写盘失败，则清理 `.part`、写脱敏日志 `preview.failed` 并继续返回可读原图（无 `previewUri`）。
    - **`promoteJpeg()` 预览清理可重试修复**：原图 `Os.rename` 晋升到正式目录后尝试删除伴生 `.preview.jpg`；**若预览删除失败，不再提前移除跟踪或加入 `releasedFileIds`**，而是保留 `managedFiles[fileId]` 并标记 `originalPromoted = true`。后续 `release(fileId)` 仅针对未删除的临时预览文件重试（绝不触碰已晋升正式照片），故障未解除时返回 `delete_failed`，解除后删除预览并返回 `released`，再次调用幂等返回 `already_absent`。
    - 故障注入与会话销毁回归：JVM 侧 `PhotoTempStoreJvmTest`（`promoteKeepsPreviewRetryableWhenPreviewDeleteFails`、`closeDuringPreviewWriteReturnsSessionClosedAndCleansSessionFiles`、`previewScalingOrWriteFailureWithActiveSessionStillReturnsReadableOriginal`）与真机仪器测试 `PhotoTempStoreTest`（`promoteWithPreviewDeleteFailureKeepsRetryStateAndPreservesFormalPhoto`、`closeDuringPreviewWriteReturnsSessionClosedAndCleansSessionFiles`、`previewWriteFailureWithActiveSessionStillReturnsReadableOriginal`）。
  - [PhotoTempModule.kt](../../../health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempModule.kt) 与 [index.ts](../../../health-ai-app/modules/photo-temp/index.ts)：向后兼容的可选预览参数与返回字段。
- **基础设施层**：
  - [cameraPreview.ts](../../../health-ai-app/src/infrastructure/photos/cameraPreview.ts)：`deriveCameraPreviewSpec`、`computeBoundedPreviewDimensions`、`captureAndroidPhotoWithPreview`、`createCameraPreviewGuard`。
  - **关闭相机代次竞态修复**：`createCameraPreviewGuard().accept()` 在 `await releaseIfNotSaving(previousFileId)` 恢复后重新校验 `closed || token !== generation || active !== nextState`；若等待期间相机关闭、重拍或代次切换，返回 `false` 并保证不会恢复预览或遗漏临时文件释放。
  - 确定性 Promise 屏障回归：[camera-preview.test.ts](../../../health-ai-app/__tests__/camera-preview.test.ts)（覆盖「接收 B 阻塞释放 A 期间关闭相机」「重拍后旧回调迟到」「保存进行中保护与保存结束后清理」）。

### 1.3 预览尺寸推导（视图 × 像素密度 × `cover` 裁切）

- `CameraPresentation` 取景框 `getCameraFrameLayout(w, h).size ≤ 280dp`（正方形，`resizeMode="cover"`）。
- `maxShortEdgePx = clamp(ceil(frameDp * density), 256, 1280)`（保证 `cover` 裁切短边 1:1 不放大），`maxLongEdgePx = min(1600, ceil(maxShortEdgePx * 1.8))`（覆盖 4:3 / 16:9 同时限制全景图内存上限）。
- `scale = min(1.0, maxShortEdgePx / min(w, h), maxLongEdgePx / max(w, h))`；`scale >= 1.0` 时不放大、不写额外预览文件。

### 1.4 合成大图产物尺寸、Fresco 推算与桌面 JVM 代理耗时（`280dp @ 3.0x`）

> 下表数值直接取自 [results-p2-9-android-images.json](results-p2-9-android-images.json)（`5` 轮 p50 / p95）。桌面 JVM 代理耗时不含 Android 生产路径的 `fd.sync()`（`fsync`）与 `rename`，真实耗时与实际解码尺寸均待真机测量。

| 样本 | 合成 JPEG 原图产物尺寸 / 字节 / ARGB | 原图 q=1.0 编码 p50 / p95（JVM 代理） | 合成 JPEG 预览产物尺寸 / 字节 / ARGB | 预览附加耗时 p50 / p95（JVM 代理，不含 `fsync`） | 请求缩放尺寸 | 基线原图 Fresco 3.7.0 推算 | 候选预览 Fresco 3.7.0 推算 | Android 真机实际解码尺寸与耗时 |
| --- | --- | ---: | --- | ---: | --- | --- | --- | --- |
| 横图 4:3 (12MP) | `4000×3000`<br>1,067,273 B (1042.3 KiB)<br>ARGB 45.78 MiB | 203.693 ms / 253.686 ms | `1120×840`<br>99,684 B (97.3 KiB)<br>ARGB 3.59 MiB | +35.577 ms / +37.219 ms | `840x840` | `Native 2/8` (须转码 → 推算 `1000x750`)<br>`DS 1/4` (推算 `1000x750`) | `Native 8/8` (**免转码** → 推算 `1120x840`)<br>`DS 1/1` (推算 `1120x840`) | 待真机验证 |
| 竖图 3:4 (12MP) | `3000×4000`<br>1,068,203 B (1043.2 KiB)<br>ARGB 45.78 MiB | 120.992 ms / 136.119 ms | `840×1120`<br>100,197 B (97.8 KiB)<br>ARGB 3.59 MiB | +22.699 ms / +24.650 ms | `840x840` | `Native 2/8` (须转码 → 推算 `750x1000`)<br>`DS 1/4` (推算 `750x1000`) | `Native 8/8` (**免转码** → 推算 `840x1120`)<br>`DS 1/1` (推算 `840x1120`) | 待真机验证 |
| 横图 4:3 (12.5MP) | `4080×3072`<br>333,441 B (325.6 KiB)<br>ARGB 47.81 MiB | 152.189 ms / 202.573 ms | `1116×840`<br>101,290 B (98.9 KiB)<br>ARGB 3.58 MiB | +22.615 ms / +28.709 ms | `840x840` | `Native 2/8` (须转码 → 推算 `1020x768`)<br>`DS 1/4` (推算 `1020x768`) | `Native 8/8` (**免转码** → 推算 `1116x840`)<br>`DS 1/1` (推算 `1116x840`) | 待真机验证 |
| 横图 16:9 (9MP) | `4000×2250`<br>972,492 B (949.7 KiB)<br>ARGB 34.33 MiB | 133.734 ms / 141.105 ms | `1493×840`<br>112,449 B (109.8 KiB)<br>ARGB 4.78 MiB | +27.196 ms / +28.475 ms | `840x840` | `Native 3/8` (须转码 → 推算 `1500x844`)<br>`DS 1/2` (推算 `2000x1125`) | `Native 8/8` (**免转码** → 推算 `1493x840`)<br>`DS 1/1` (推算 `1493x840`) | 待真机验证 |
| 竖图 9:16 (9MP) | `2250×4000`<br>971,914 B (949.1 KiB)<br>ARGB 34.33 MiB | 132.884 ms / 155.181 ms | `840×1493`<br>111,143 B (108.5 KiB)<br>ARGB 4.78 MiB | +28.922 ms / +32.192 ms | `840x840` | `Native 3/8` (须转码 → 推算 `844x1500`)<br>`DS 1/2` (推算 `1125x2000`) | `Native 8/8` (**免转码** → 推算 `840x1493`)<br>`DS 1/1` (推算 `840x1493`) | 待真机验证 |
| 方图 1:1 (9MP) | `3000×3000`<br>809,295 B (790.3 KiB)<br>ARGB 34.33 MiB | 104.770 ms / 111.309 ms | `840×840`<br>75,799 B (74.0 KiB)<br>ARGB 2.69 MiB | +15.882 ms / +19.958 ms | `840x840` | `Native 2/8` (须转码 → 推算 `750x750`)<br>`DS 1/4` (推算 `750x750`) | `Native 8/8` (**免转码** → 推算 `840x840`)<br>`DS 1/1` (推算 `840x840`) | 待真机验证 |
| 全景 4:1 (4MP) | `4000×1000`<br>744,552 B (727.1 KiB)<br>ARGB 15.26 MiB | 48.587 ms / 52.499 ms | `1512×378`<br>106,541 B (104.0 KiB)<br>ARGB 2.18 MiB | +18.134 ms / +28.966 ms | `840x840` | `Native 4/8` (须转码 → 推算 `2000x500`)<br>`DS 1/2` (推算 `2000x500`) | `Native 8/8` (**免转码** → 推算 `1512x378`)<br>`DS 1/1` (推算 `1512x378`) | 待真机验证 |
| 小图 4:3 | `600×450`<br>22,579 B (22.0 KiB)<br>ARGB 1.03 MiB | 4.202 ms / 4.742 ms | 未生成（复用原图 `600×450`） | +0.000 ms / +0.000 ms | `840x840` | `Native 8/8` (免转码 → 推算 `600x450`)<br>`DS 1/1` (推算 `600x450`) | `Native 8/8` (**免转码** → 推算 `600x450`)<br>`DS 1/1` (推算 `600x450`) | 待真机验证 |

#### 不同像素密度下预览产物尺寸推导（取景框上限 `280dp`）

| 样本（原图尺寸） | 2.0x (`560px`) | 2.75x (`770px`) | 3.0x (`840px`) | 3.5x (`980px`) | 4.0x (`1120px`) |
| --- | --- | --- | --- | --- | --- |
| 横图 4:3 (12MP) (`4000×3000`) | `747×560` | `1027×770` | `1120×840` | `1307×980` | `1493×1120` |
| 竖图 3:4 (12MP) (`3000×4000`) | `560×747` | `770×1027` | `840×1120` | `980×1307` | `1120×1493` |
| 横图 16:9 (9MP) (`4000×2250`) | `996×560` | `1369×770` | `1493×840` | `1600×900` | `1600×900` |
| 全景 4:1 (4MP) (`4000×1000`) | `1008×252` | `1386×347` | `1512×378` | `1600×400` | `1600×400` |
| 小图 4:3 (`600×450`) | 复用 `600×450` | 复用 `600×450` | 复用 `600×450` | 复用 `600×450` | 复用 `600×450` |

### 1.5 第二批合入后的接线原则

本仓库归档的 [camera-preview-wiring.patch](camera-preview-wiring.patch) 仅作为当前基线 `df5badb` 上的最小接线参考。**第二批合入后，必须基于最终的 `usePhotoCapture.ts` 和 `MealCameraScreen.tsx` 重新生成接线差异**：
- 完整保留第二批新增的 `confirmedAt` 传递链与现有识别耗时/队列埋点；
- 在实际调用链上验证拍照、重拍、取消、保存中退出和迟到回调；
- UI 优先读取预览 URI，预览不可用时回退原图 URI；保存与识别继续使用原图 URI。

---

## 2. 餐食列表缩略图：回退核对与 Android 原生解码对照

- **首页与记录列表回退行为**：`MoonlightHome.tsx:142` 与 `RecordsScreen.tsx:131` 均保持 `52×52dp, borderRadius: 12`、默认 `cover` 裁切与原有无障碍标签（`最近一餐照片` / `餐食缩略图`），并由 [meal-list-thumbnail-regression.test.tsx](../../../health-ai-app/__tests__/ui/meal-list-thumbnail-regression.test.tsx) 与 [meal-thumbnail.test.tsx](../../../health-ai-app/__tests__/ui/meal-thumbnail.test.tsx) 验证「320px 缩略图 → 主图 → 占位」、相同 URI 单次尝试及重复/迟到 `onError` 保护。
- **`auto` vs `resizeMethod="resize"` 对照结论**：React Native `0.88.1` `ReactImageView.kt:569-589` 对本地 `file://` URI 在默认 `auto` 下已启用 `shouldResize = true`。在 4 种比例 × 5 种密度全部 `20` 组对照中：
  - 320px 缩略图 `auto` 与 `resize` 差异数：**`0 / 20`**；
  - 2048px 旧记录回退主图 `auto` 与 `resize` 差异数：**`0 / 20`**。

### 2.1 `@3.0x`（`52dp → 156×156 px`，4:3 与 16:9）基线与候选对照

| 比例 | 方案 | 合成 JPEG 产物尺寸与体积 | 请求缩放尺寸 (`ResizeOptions`) | Fresco 3.7.0 `NativeTranscoder` 推算（ARGB / cover 放大） | Fresco 3.7.0 `DownsampleUtil` 推算（ARGB / cover 放大） | Android 真机实际解码尺寸 |
| --- | --- | --- | --- | --- | --- | --- |
| 4:3 | **基线 `auto` + 320px** | `320×240` (17,580 B / 17.2 KiB) | `156×156` | `5/8` → 推算 `200×150` (117.2 KiB / 1.040×) | `1/2` → 推算 `160×120` (75.0 KiB / 1.300×) | 待真机验证 |
| 4:3 | 候选 C1：`resizeMethod="resize"` + 320px | `320×240` (17,580 B / 17.2 KiB) | `156×156` | `5/8` → 推算 `200×150` (117.2 KiB / 1.040×) | `1/2` → 推算 `160×120` (75.0 KiB / 1.300×) | 待真机验证 |
| 4:3 | 对照：`resizeMethod="scale"` + 320px | `320×240` (17,580 B / 17.2 KiB) | `null`（禁用缩放） | `8/8` → 推算 `320×240` (300.0 KiB / 0.650×) | `1/1` → 推算 `320×240` (300.0 KiB / 0.650×) | 待真机验证 |
| 4:3 | 候选 C2：`resizeMultiplier=0.75` + 320px | `320×240` (17,580 B / 17.2 KiB) | `117×117` | `4/8` → 推算 `160×120` (75.0 KiB / 1.300×) | `1/2` → 推算 `160×120` (75.0 KiB / 1.300×) | 待真机验证 |
| 4:3 | 候选 C3a：`240px` 缩略图档 + `auto` | `240×180` (11,862 B / 11.6 KiB) | `156×156` | `7/8` → 推算 `210×158` (129.6 KiB / 0.987×) | `1/1` → 推算 `240×180` (168.8 KiB / 0.867×) | 待真机验证 |
| 4:3 | 候选 C3b：`192px` 缩略图档 + `auto` | `192×144` (8,300 B / 8.1 KiB) | `156×156` | `8/8` → 推算 `192×144` (108.0 KiB / 1.083×) | `1/1` → 推算 `192×144` (108.0 KiB / 1.083×) | 待真机验证 |
| 4:3 | 候选 C3c：`128px` 缩略图档 + `auto` | `128×96` (4,486 B / 4.4 KiB) | `156×156` | `8/8` → 推算 `128×96` (48.0 KiB / 1.625×) | `1/1` → 推算 `128×96` (48.0 KiB / 1.625×) | 待真机验证 |
| 4:3 | **旧记录回退 `auto` + 2048px** | `2048×1536` (243,890 B / 238.2 KiB) | `156×156` | `1/8` → 推算 `256×192` (192.0 KiB / 0.813×) | `1/8` → 推算 `256×192` (192.0 KiB / 0.813×) | 待真机验证 |
| 4:3 | 旧记录回退：`resizeMethod="resize"` + 2048px | `2048×1536` (243,890 B / 238.2 KiB) | `156×156` | `1/8` → 推算 `256×192` (192.0 KiB / 0.813×) | `1/8` → 推算 `256×192` (192.0 KiB / 0.813×) | 待真机验证 |
| 4:3 | 旧记录回退对照：`resizeMethod="scale"` + 2048px | `2048×1536` (243,890 B / 238.2 KiB) | `null`（禁用缩放） | `8/8` → 推算 `2048×1536` (12288.0 KiB / 0.102×) | `1/1` → 推算 `2048×1536` (12288.0 KiB / 0.102×) | 待真机验证 |
| 16:9 | **基线 `auto` + 320px** | `320×180` (13,450 B / 13.1 KiB) | `156×156` | `7/8` → 推算 `280×158` (172.8 KiB / 0.987×) | `1/1` → 推算 `320×180` (225.0 KiB / 0.867×) | 待真机验证 |
| 16:9 | 候选 C1：`resizeMethod="resize"` + 320px | `320×180` (13,450 B / 13.1 KiB) | `156×156` | `7/8` → 推算 `280×158` (172.8 KiB / 0.987×) | `1/1` → 推算 `320×180` (225.0 KiB / 0.867×) | 待真机验证 |
| 16:9 | 对照：`resizeMethod="scale"` + 320px | `320×180` (13,450 B / 13.1 KiB) | `null`（禁用缩放） | `8/8` → 推算 `320×180` (225.0 KiB / 0.867×) | `1/1` → 推算 `320×180` (225.0 KiB / 0.867×) | 待真机验证 |
| 16:9 | 候选 C2：`resizeMultiplier=0.75` + 320px | `320×180` (13,450 B / 13.1 KiB) | `117×117` | `5/8` → 推算 `200×113` (88.3 KiB / 1.381×) | `1/2` → 推算 `160×90` (56.3 KiB / 1.733×) | 待真机验证 |
| 16:9 | 候选 C3a：`240px` 缩略图档 + `auto` | `240×135` (8,721 B / 8.5 KiB) | `156×156` | `8/8` → 推算 `240×135` (126.6 KiB / 1.156×) | `1/1` → 推算 `240×135` (126.6 KiB / 1.156×) | 待真机验证 |
| 16:9 | 候选 C3b：`192px` 缩略图档 + `auto` | `192×108` (6,275 B / 6.1 KiB) | `156×156` | `8/8` → 推算 `192×108` (81.0 KiB / 1.444×) | `1/1` → 推算 `192×108` (81.0 KiB / 1.444×) | 待真机验证 |
| 16:9 | 候选 C3c：`128px` 缩略图档 + `auto` | `128×72` (3,405 B / 3.3 KiB) | `156×156` | `8/8` → 推算 `128×72` (36.0 KiB / 2.167×) | `1/1` → 推算 `128×72` (36.0 KiB / 2.167×) | 待真机验证 |
| 16:9 | **旧记录回退 `auto` + 2048px** | `2048×1152` (194,924 B / 190.4 KiB) | `156×156` | `1/8` → 推算 `256×144` (144.0 KiB / 1.083×) | `1/8` → 推算 `256×144` (144.0 KiB / 1.083×) | 待真机验证 |
| 16:9 | 旧记录回退：`resizeMethod="resize"` + 2048px | `2048×1152` (194,924 B / 190.4 KiB) | `156×156` | `1/8` → 推算 `256×144` (144.0 KiB / 1.083×) | `1/8` → 推算 `256×144` (144.0 KiB / 1.083×) | 待真机验证 |
| 16:9 | 旧记录回退对照：`resizeMethod="scale"` + 2048px | `2048×1152` (194,924 B / 190.4 KiB) | `null`（禁用缩放） | `8/8` → 推算 `2048×1152` (9216.0 KiB / 0.135×) | `1/1` → 推算 `2048×1152` (9216.0 KiB / 0.135×) | 待真机验证 |

### 2.2 多密度对照（4:3，`2.0x / 2.75x / 3.0x / 3.5x / 4.0x`）

| 密度（视图像素） | 方案 | 产物尺寸 | 请求缩放尺寸 | Fresco `NativeTranscoder` 推算（cover 放大） | Fresco `DownsampleUtil` 推算（cover 放大） | 真机实际解码尺寸 |
| --- | --- | --- | --- | --- | --- | --- |
| 2x (`104px`) | **基线 `auto` + 320px** | `320×240` | `104×104` | `4/8` → `160×120` (0.867×) | `1/2` → `160×120` (0.867×) | 待真机验证 |
| 2x (`104px`) | 候选 C1：`resizeMethod="resize"` + 320px | `320×240` | `104×104` | `4/8` → `160×120` (0.867×) | `1/2` → `160×120` (0.867×) | 待真机验证 |
| 2x (`104px`) | 候选 C3a：`240px` 缩略图档 + `auto` | `240×180` | `104×104` | `5/8` → `150×113` (0.920×) | `1/2` → `120×90` (1.156×) | 待真机验证 |
| 2x (`104px`) | 候选 C3c：`128px` 缩略图档 + `auto` | `128×96` | `104×104` | `8/8` → `128×96` (1.083×) | `1/1` → `128×96` (1.083×) | 待真机验证 |
| 2x (`104px`) | **旧记录回退 `auto` + 2048px** | `2048×1536` | `104×104` | `1/8` → `256×192` (0.542×) | `1/16` → `128×96` (1.083×) | 待真机验证 |
| 2.75x (`143px`) | **基线 `auto` + 320px** | `320×240` | `143×143` | `5/8` → `200×150` (0.953×) | `1/2` → `160×120` (1.192×) | 待真机验证 |
| 2.75x (`143px`) | 候选 C1：`resizeMethod="resize"` + 320px | `320×240` | `143×143` | `5/8` → `200×150` (0.953×) | `1/2` → `160×120` (1.192×) | 待真机验证 |
| 2.75x (`143px`) | 候选 C3a：`240px` 缩略图档 + `auto` | `240×180` | `143×143` | `7/8` → `210×158` (0.905×) | `1/1` → `240×180` (0.794×) | 待真机验证 |
| 2.75x (`143px`) | 候选 C3c：`128px` 缩略图档 + `auto` | `128×96` | `143×143` | `8/8` → `128×96` (1.490×) | `1/1` → `128×96` (1.490×) | 待真机验证 |
| 2.75x (`143px`) | **旧记录回退 `auto` + 2048px** | `2048×1536` | `143×143` | `1/8` → `256×192` (0.745×) | `1/8` → `256×192` (0.745×) | 待真机验证 |
| 3x (`156px`) | **基线 `auto` + 320px** | `320×240` | `156×156` | `5/8` → `200×150` (1.040×) | `1/2` → `160×120` (1.300×) | 待真机验证 |
| 3x (`156px`) | 候选 C1：`resizeMethod="resize"` + 320px | `320×240` | `156×156` | `5/8` → `200×150` (1.040×) | `1/2` → `160×120` (1.300×) | 待真机验证 |
| 3x (`156px`) | 候选 C3a：`240px` 缩略图档 + `auto` | `240×180` | `156×156` | `7/8` → `210×158` (0.987×) | `1/1` → `240×180` (0.867×) | 待真机验证 |
| 3x (`156px`) | 候选 C3c：`128px` 缩略图档 + `auto` | `128×96` | `156×156` | `8/8` → `128×96` (1.625×) | `1/1` → `128×96` (1.625×) | 待真机验证 |
| 3x (`156px`) | **旧记录回退 `auto` + 2048px** | `2048×1536` | `156×156` | `1/8` → `256×192` (0.813×) | `1/8` → `256×192` (0.813×) | 待真机验证 |
| 3.5x (`182px`) | **基线 `auto` + 320px** | `320×240` | `182×182` | `6/8` → `240×180` (1.011×) | `1/1` → `320×240` (0.758×) | 待真机验证 |
| 3.5x (`182px`) | 候选 C1：`resizeMethod="resize"` + 320px | `320×240` | `182×182` | `6/8` → `240×180` (1.011×) | `1/1` → `320×240` (0.758×) | 待真机验证 |
| 3.5x (`182px`) | 候选 C3a：`240px` 缩略图档 + `auto` | `240×180` | `182×182` | `8/8` → `240×180` (1.011×) | `1/1` → `240×180` (1.011×) | 待真机验证 |
| 3.5x (`182px`) | 候选 C3c：`128px` 缩略图档 + `auto` | `128×96` | `182×182` | `8/8` → `128×96` (1.896×) | `1/1` → `128×96` (1.896×) | 待真机验证 |
| 3.5x (`182px`) | **旧记录回退 `auto` + 2048px** | `2048×1536` | `182×182` | `1/8` → `256×192` (0.948×) | `1/8` → `256×192` (0.948×) | 待真机验证 |
| 4x (`208px`) | **基线 `auto` + 320px** | `320×240` | `208×208` | `7/8` → `280×210` (0.990×) | `1/1` → `320×240` (0.867×) | 待真机验证 |
| 4x (`208px`) | 候选 C1：`resizeMethod="resize"` + 320px | `320×240` | `208×208` | `7/8` → `280×210` (0.990×) | `1/1` → `320×240` (0.867×) | 待真机验证 |
| 4x (`208px`) | 候选 C3a：`240px` 缩略图档 + `auto` | `240×180` | `208×208` | `8/8` → `240×180` (1.156×) | `1/1` → `240×180` (1.156×) | 待真机验证 |
| 4x (`208px`) | 候选 C3c：`128px` 缩略图档 + `auto` | `128×96` | `208×208` | `8/8` → `128×96` (2.167×) | `1/1` → `128×96` (2.167×) | 待真机验证 |
| 4x (`208px`) | **旧记录回退 `auto` + 2048px** | `2048×1536` | `208×208` | `1/8` → `256×192` (1.083×) | `1/8` → `256×192` (1.083×) | 待真机验证 |

### 2.3 更小缩略图档评估与结论

- **高密度屏画质**：`128px`（4:3 为 `128×96`、16:9 为 `128×72`）在 `3.0x / 3.5x / 4.0x` 下 `cover` 放大倍数达 `1.625× / 1.896× / 2.167×`（16:9 达 `2.167× / 2.528× / 2.889×`），明显发糊，且破坏共用 `thumbnailUri` 的 `MealFoodCard`（`64dp` 与 `photoOnly` 宽屏预览）。`240px` 在 `3.0x` 下因 Fresco 量化反而推算出更大位图（`210×158` / `240×180`）。
- **旧记录兼容与生成开销**：新增第三档（如 `.list.jpg`）涉及第二批在途的 `mealPhotoCloud.ts` 及全部清理/孤儿扫描链路，且每次存图/恢复文件数 +50%，而基线 `auto` 在 3x 下每行推算位图仅 75–117 KiB。
- **结论**：保持 `MealThumbnail.tsx` 与 `THUMB_MAX_EDGE_PX = 320` 不变；**列表缩略图 Android 实际解码尺寸与性能表现继续标为待真机验收**。

---

## 3. 复现入口与报告生成命令

### 3.1 独立复跑探针与报告生成（默认 headless，保护归档文件不被覆盖）

```bash
WORKTREE=/private/tmp/qingshi-p2-9-android-images

# 1. 记录归档 JSON 与 README 校验和，并无参数执行默认复跑
#    run.sh 默认以 -Djava.awt.headless=true 启动，写入 /tmp/qingshi-p2-9-repro.XXXXXX/results-p2-9-android-images.json
shasum -a 256 \
  "$WORKTREE/docs/performance/evidence-p2-9-android-images/results-p2-9-android-images.json" \
  "$WORKTREE/docs/performance/evidence-p2-9-android-images/README.md"
bash "$WORKTREE/docs/performance/evidence-p2-9-android-images/run.sh"

# 2. 用复跑 JSON 生成报告：省略输出路径时默认写入全新独立临时目录（<tmpdir>/qingshi-p2-9-report-XXXXXX/README.md），
#    也可指定独立输出路径；报告内的数据链接会按实际输出目录动态指向输入 JSON（支持跨目录、改名、空格与中文）。
#    脚本拒绝将归档 README、归档 JSON 或输入文件用作输出目标。
node "$WORKTREE/docs/performance/evidence-p2-9-android-images/generate-report.mjs" /tmp/qingshi-p2-9-repro.XXXXXX/results-p2-9-android-images.json
# node "$WORKTREE/docs/performance/evidence-p2-9-android-images/generate-report.mjs" /tmp/qingshi-p2-9-repro.XXXXXX/results-p2-9-android-images.json /tmp/qingshi-p2-9-repro.XXXXXX/report.md

# 3. 重生成或校验归档报告：将归档 JSON 原样复制到新临时目录并保留原文件名，
#    再显式将校验报告生成到同一临时目录，使同目录相对链接与归档 README 一致，最后用 cmp 逐字节比对
VERIFY_DIR="$(mktemp -d /tmp/p2-9-archive-verify.XXXXXX)"
cp "$WORKTREE/docs/performance/evidence-p2-9-android-images/results-p2-9-android-images.json" \
  "$VERIFY_DIR/results-p2-9-android-images.json"
node "$WORKTREE/docs/performance/evidence-p2-9-android-images/generate-report.mjs" \
  "$VERIFY_DIR/results-p2-9-android-images.json" \
  "$VERIFY_DIR/README.md"
cmp "$WORKTREE/docs/performance/evidence-p2-9-android-images/README.md" "$VERIFY_DIR/README.md"
rm -rf "$VERIFY_DIR"
shasum -a 256 \
  "$WORKTREE/docs/performance/evidence-p2-9-android-images/results-p2-9-android-images.json" \
  "$WORKTREE/docs/performance/evidence-p2-9-android-images/README.md"
```

### 3.2 定向测试、类型检查与完整 Android 构建命令

```bash
WORKTREE=/private/tmp/qingshi-p2-9-android-images

# Kotlin JVM 单元测试（PhotoTempStoreJvmTest + PhotoDirectoryJvmTest）
# 见下方完整 android Gradle 构建亦可直接运行 :ai-health-photo-temp:testDebugUnitTest

# Node 单元测试
cd "$WORKTREE/health-ai-app"
node --import ./__tests__/helpers/externalNetworkGuard.cjs --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
  __tests__/camera-preview.test.ts __tests__/photo-cleanup.test.ts __tests__/meal-photo-cloud.test.ts __tests__/photo-temp-prototype-isolation.test.ts

# Jest UI 定向回归
npx jest --config jest.config.cjs --runInBand \
  __tests__/ui/meal-thumbnail.test.tsx __tests__/ui/meal-list-thumbnail-regression.test.tsx __tests__/ui/records-camera.test.tsx __tests__/ui/home-date.test.tsx __tests__/photo-submit-guards.test.tsx

# TypeScript、架构审计与 diff 检查
npm run typecheck
npm run audit
git -C "$WORKTREE" diff --check

# 完整 Android App + androidTest 构建（在生成 android/ 后编译完整 App 与 photo-temp 模块及测试 APK）
npx expo prebuild --platform android --no-install
cd "$WORKTREE/health-ai-app/android"
./gradlew :app:assembleDebug :app:assembleDebugAndroidTest :ai-health-photo-temp:testDebugUnitTest :ai-health-photo-temp:assembleDebugAndroidTest -PphotoTempTestArm64Only=true
```

---

## 4. 待第二批合入与真机验收清单

1. **第二批合入后**：基于最终 `usePhotoCapture.ts` 与 `MealCameraScreen.tsx` 重新生成接线补丁（保留 `confirmedAt` 与现有埋点），在最终相机与云恢复路径复跑拍照、重拍、取消、保存中退出、迟到回调与列表回退。
2. **真机性能验收（同设备、同图片、同场景）**：运行 `:ai-health-photo-temp:connectedDebugAndroidTest`，并在真实设备上实测实际解码尺寸（`Image onLoad` / Fresco 位图缓存）、预览生成含 `fsync` 耗时、预览出现耗时、峰值内存与滚动掉帧。
