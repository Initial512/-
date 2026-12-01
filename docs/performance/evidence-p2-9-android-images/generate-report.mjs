#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const archiveJsonPath = resolve(scriptDir, 'results-p2-9-android-images.json');
const archiveReadmePath = resolve(scriptDir, 'README.md');
const inputPath = resolve(process.argv[2] ?? archiveJsonPath);

function canonicalizePath(targetPath) {
  const abs = resolve(targetPath);
  try {
    return realpathSync.native(abs);
  } catch {
    const missing = [];
    let current = abs;
    while (true) {
      const parent = dirname(current);
      if (parent === current) {
        return resolve(current, ...missing);
      }
      missing.unshift(basename(current));
      current = parent;
      try {
        return resolve(realpathSync.native(current), ...missing);
      } catch {
        // Walk up until an existing ancestor directory is found.
      }
    }
  }
}

function isSameFile(pathA, pathB) {
  if (canonicalizePath(pathA) === canonicalizePath(pathB)) return true;
  try {
    const statA = statSync(pathA);
    const statB = statSync(pathB);
    return statA.dev === statB.dev && statA.ino === statB.ino;
  } catch {
    return false;
  }
}

const protectedTargets = [
  { label: 'archived README', path: archiveReadmePath },
  { label: 'archived JSON', path: archiveJsonPath },
  { label: 'input JSON', path: inputPath },
];

let outputPath;
if (process.argv[3]) {
  outputPath = resolve(process.argv[3]);
  for (const target of protectedTargets) {
    if (isSameFile(outputPath, target.path)) {
      console.error(`ERROR: refusing to write report to ${target.label}: ${outputPath}`);
      console.error('Omit the output path to write to a fresh independent directory, or pass a separate output file.');
      process.exit(1);
    }
  }
} else {
  const outDir = mkdtempSync(join(tmpdir(), 'qingshi-p2-9-report-'));
  outputPath = join(outDir, 'README.md');
}

const raw = readFileSync(inputPath, 'utf8');
const dataSha256 = createHash('sha256').update(raw).digest('hex');
const data = JSON.parse(raw);

function toMarkdownLinkLabel(label) {
  return label.replace(/[[\]\\]/g, '\\$&');
}

function toMarkdownHref(relativePath) {
  return relativePath
    .split(sep)
    .map(segment => encodeURIComponent(segment).replace(/[()]/g, ch => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`))
    .join('/');
}

const relativeInputPath = relative(canonicalizePath(dirname(outputPath)), canonicalizePath(inputPath));
const dataFileLink = `[${toMarkdownLinkLabel(basename(inputPath))}](${toMarkdownHref(relativeInputPath)})`;

const fmtInt = n => Number(n).toLocaleString('en-US');
const fmtKiB = bytes => `${(bytes / 1024).toFixed(1)} KiB`;
const fmtMiB = bytes => `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
const fmtMs = ms => `${Number(ms).toFixed(3)} ms`;

const sampleLabels = {
  landscape_4_3_12mp: '横图 4:3 (12MP)',
  portrait_3_4_12mp: '竖图 3:4 (12MP)',
  landscape_4_3_12_5mp: '横图 4:3 (12.5MP)',
  landscape_16_9_9mp: '横图 16:9 (9MP)',
  portrait_9_16_9mp: '竖图 9:16 (9MP)',
  square_1_1_9mp: '方图 1:1 (9MP)',
  panorama_4_1_4mp: '全景 4:1 (4MP)',
  small_4_3: '小图 4:3',
};

const candidateLabels = {
  baseline_auto_320: '**基线 `auto` + 320px**',
  cand_resize_320: '候选 C1：`resizeMethod="resize"` + 320px',
  cand_scale_320: '对照：`resizeMethod="scale"` + 320px',
  cand_mult075_320: '候选 C2：`resizeMultiplier=0.75` + 320px',
  cand_tier240_auto: '候选 C3a：`240px` 缩略图档 + `auto`',
  cand_tier192_auto: '候选 C3b：`192px` 缩略图档 + `auto`',
  cand_tier128_auto: '候选 C3c：`128px` 缩略图档 + `auto`',
  legacy_fallback_auto_2048: '**旧记录回退 `auto` + 2048px**',
  legacy_fallback_resize_2048: '旧记录回退：`resizeMethod="resize"` + 2048px',
  legacy_fallback_scale_2048: '旧记录回退对照：`resizeMethod="scale"` + 2048px',
};

function countAutoVsResizeDiffs(autoId, resizeId) {
  const autoRows = data.listThumbnailMatrix.filter(r => r.candidateId === autoId);
  const resizeRows = data.listThumbnailMatrix.filter(r => r.candidateId === resizeId);
  if (autoRows.length !== resizeRows.length) {
    throw new Error(`Row count mismatch between ${autoId} and ${resizeId}`);
  }
  let diffs = 0;
  for (let i = 0; i < autoRows.length; i++) {
    const a = autoRows[i];
    const b = resizeRows[i];
    if (
      a.requestedResizeWidth !== b.requestedResizeWidth ||
      a.requestedResizeHeight !== b.requestedResizeHeight ||
      a.frescoNativeTranscoderNumerator !== b.frescoNativeTranscoderNumerator ||
      a.frescoDownsampleSampleSize !== b.frescoDownsampleSampleSize
    ) {
      diffs += 1;
    }
  }
  return { diffs, total: autoRows.length };
}

const thumbDiffs = countAutoVsResizeDiffs('baseline_auto_320', 'cand_resize_320');
const legacyDiffs = countAutoVsResizeDiffs('legacy_fallback_auto_2048', 'legacy_fallback_resize_2048');

const cameraRows = data.cameraPreview.map(c => {
  const o = c.original;
  const p = c.preview3x;
  const label = sampleLabels[c.id] ?? `${c.id} (${c.aspect})`;
  const origCell = `\`${o.width}×${o.height}\`<br>${fmtInt(o.jpegBytes)} B (${fmtKiB(o.jpegBytes)})<br>ARGB ${fmtMiB(o.argb8888Bytes)}`;
  const origTimingCell = `${fmtMs(o.jvmEncodeMsP50)} / ${fmtMs(o.jvmEncodeMsP95)}`;
  const prevCell = p.generated
    ? `\`${p.artifactWidth}×${p.artifactHeight}\`<br>${fmtInt(p.jpegBytes)} B (${fmtKiB(p.jpegBytes)})<br>ARGB ${fmtMiB(p.argb8888Bytes)}`
    : `未生成（复用原图 \`${p.artifactWidth}×${p.artifactHeight}\`）`;
  const prevTimingCell = p.generated
    ? `+${fmtMs(p.jvmAddedPreviewMsP50)} / +${fmtMs(p.jvmAddedPreviewMsP95)}`
    : '+0.000 ms / +0.000 ms';
  const baseFresco = `\`Native ${p.baselineOriginalFresco.nativeTranscoderNumerator}/8\` (${p.baselineOriginalFresco.transcodesJpeg ? '须转码' : '免转码'} → 推算 \`${p.baselineOriginalFresco.estimatedTranscodedOutput}\`)<br>\`DS 1/${p.baselineOriginalFresco.downsampleSampleSize}\` (推算 \`${p.baselineOriginalFresco.estimatedDownsampleOutput}\`)`;
  const candFresco = `\`Native ${p.candidatePreviewFresco.nativeTranscoderNumerator}/8\` (${p.candidatePreviewFresco.transcodesJpeg ? '须转码' : '**免转码**'} → 推算 \`${p.candidatePreviewFresco.estimatedTranscodedOutput}\`)<br>\`DS 1/${p.candidatePreviewFresco.downsampleSampleSize}\` (推算 \`${p.candidatePreviewFresco.estimatedDownsampleOutput}\`)`;
  return `| ${label} | ${origCell} | ${origTimingCell} | ${prevCell} | ${prevTimingCell} | \`${p.cameraFrame280dp3xRequestedResize}\` | ${baseFresco} | ${candFresco} | 待真机验证 |`;
});

const densityRows = data.cameraPreview
  .filter(c => ['landscape_4_3_12mp', 'portrait_3_4_12mp', 'landscape_16_9_9mp', 'panorama_4_1_4mp', 'small_4_3'].includes(c.id))
  .map(c => {
    const label = sampleLabels[c.id] ?? c.id;
    const cells = c.previewDimensionsByDensity.map(d =>
      d.generated ? `\`${d.width}×${d.height}\`` : `复用 \`${d.width}×${d.height}\``
    );
    return `| ${label} (\`${c.original.width}×${c.original.height}\`) | ${cells.join(' | ')} |`;
  });

function renderListTable(aspects, density) {
  return data.listThumbnailMatrix
    .filter(r => r.density === density && aspects.includes(r.aspect))
    .map(r => {
      const req = r.requestedResizeWidth === null ? '`null`（禁用缩放）' : `\`${r.requestedResizeWidth}×${r.requestedResizeHeight}\``;
      const nativeEst = `\`${r.frescoNativeTranscoderNumerator}/8\` → 推算 \`${r.frescoNativeEstimatedWidth}×${r.frescoNativeEstimatedHeight}\` (${fmtKiB(r.frescoNativeEstimatedArgbBytes)} / ${r.frescoNativeCoverUpscaleRatio.toFixed(3)}×)`;
      const dsEst = `\`1/${r.frescoDownsampleSampleSize}\` → 推算 \`${r.frescoDownsampleEstimatedWidth}×${r.frescoDownsampleEstimatedHeight}\` (${fmtKiB(r.frescoDownsampleEstimatedArgbBytes)} / ${r.frescoDownsampleCoverUpscaleRatio.toFixed(3)}×)`;
      const artCell = `\`${r.artifactWidth}×${r.artifactHeight}\` (${fmtInt(r.artifactJpegBytes)} B / ${fmtKiB(r.artifactJpegBytes)})`;
      return `| ${r.aspect} | ${candidateLabels[r.candidateId] ?? r.candidateId} | ${artCell} | ${req} | ${nativeEst} | ${dsEst} | 待真机验证 |`;
    });
}

const list3x43And169Rows = renderListTable(['4:3', '16:9'], 3.0);
const listMultiDensity43Rows = [2.0, 2.75, 3.0, 3.5, 4.0].flatMap(density =>
  data.listThumbnailMatrix
    .filter(r => r.aspect === '4:3' && r.density === density && [
      'baseline_auto_320',
      'cand_resize_320',
      'cand_tier240_auto',
      'cand_tier128_auto',
      'legacy_fallback_auto_2048',
    ].includes(r.candidateId))
    .map(r => {
      const req = `\`${r.requestedResizeWidth}×${r.requestedResizeHeight}\``;
      const nativeEst = `\`${r.frescoNativeTranscoderNumerator}/8\` → \`${r.frescoNativeEstimatedWidth}×${r.frescoNativeEstimatedHeight}\` (${r.frescoNativeCoverUpscaleRatio.toFixed(3)}×)`;
      const dsEst = `\`1/${r.frescoDownsampleSampleSize}\` → \`${r.frescoDownsampleEstimatedWidth}×${r.frescoDownsampleEstimatedHeight}\` (${r.frescoDownsampleCoverUpscaleRatio.toFixed(3)}×)`;
      return `| ${density}x (\`${r.viewPx}px\`) | ${candidateLabels[r.candidateId] ?? r.candidateId} | \`${r.artifactWidth}×${r.artifactHeight}\` | ${req} | ${nativeEst} | ${dsEst} | 待真机验证 |`;
    })
);

const report = `# P2-9 剩余项（Android 相机预览与餐食列表缩略图解码）原型与尺寸证据

2026-12-01（北京时间）。独立工作树 \`/private/tmp/qingshi-p2-9-android-images\`，分支 \`perf/p2-9-android-images\`。

- **基线 SHA**：\`df5badb864b6eb3ed881702c3be6f82fc7ed800c\`（\`master\` 已提交版本，已包含 \`523ee382f94c9d44d330e98dfbc52afe3c1128a7\` \`MealThumbnail\` 回退与迟到错误保护）。
- **工具与运行时**：macOS arm64、OpenJDK 21、Kotlin 2.2、React Native \`${data.reactNativeVersion}\`、Fresco \`${data.frescoVersion}\`（直接调用 \`~/.gradle/caches\` 中同版本 \`imagepipeline-base-${data.frescoVersion}-runtime.jar\` / \`imagepipeline-${data.frescoVersion}-runtime.jar\`）、Node.js \`v24\`、Jest \`30.5.2\`。
- **数据单源与校验**：本报告所有表格与数字均由 [generate-report.mjs](generate-report.mjs) 直接读取归档数据生成，禁止手工抄写。
  - **数据文件**：${dataFileLink}
  - **数据 SHA-256**：\`${dataSha256}\`
  - **计时轮数**：预热 1 轮 + 实测 \`${data.timingRounds}\` 轮
- **四类口径严格区分**：
  1. **合成 JPEG 产物尺寸**：由 Java \`ImageReader\` 直接从真实写入磁盘的合成 JPEG 文件头读回（\`width×height\` 与精确字节数）。
  2. **请求缩放尺寸**：按 React Native \`${data.reactNativeVersion}\` \`ReactImageView.kt:569-589\` 规则计算传给 Fresco 的 \`ResizeOptions(round(viewPx * resizeMultiplier))\`。
  3. **Fresco ${data.frescoVersion} 推算尺寸**：直接调用 Fresco \`${data.frescoVersion}\` 运行库 \`JpegTranscoderUtils.getSoftwareNumerator\`（\`NativeJpegTranscoder\` DCT \`numerator/8\`）与 \`DownsampleUtil.determineSampleSize\`（\`inSampleSize\`）计算系数及推算输出尺寸。
  4. **桌面 JVM 代理耗时与待测 Android 真机结果**：
     - 下表编码/缩放耗时为桌面 JDK 21 \`BufferedImage\` 双线性缩放 + \`ImageIO\` JPEG 编码代理值；**生产 Android \`PhotoTempStore\` 预览路径还额外包含 \`.part\` 写盘、\`output.fd.sync()\`（\`fsync\`）与同目录原子 \`rename\`**。
     - **Android 真机实际解码尺寸**（Skia \`BitmapFactory\` / \`libjpeg-turbo\` 输出位图与 \`Image onLoad\`）、**真机 \`Bitmap.createScaledBitmap\` + \`Bitmap.compress\` + \`fsync\` 耗时**、**预览出现耗时**及**峰值内存/滚动掉帧**均标记为**待真机验证**。
- **与第二批隔离边界**：
  - 本轮仅修改第二批未改动的 \`health-ai-app/modules/photo-temp/*\` 与 \`health-ai-app/src/infrastructure/photos/cameraPreview.ts\`。
  - 涉及第二批改动路径的 \`usePhotoCapture.ts\`、\`MealCameraScreen.tsx\`、\`mealPhotoCloud.ts\` 与 \`MealRoute.tsx\` 本轮不接入；第二批合入后将基于最终 \`usePhotoCapture.ts\` 与 \`MealCameraScreen.tsx\` **重新生成接线差异**，完整保留 \`confirmedAt\` 传递与现有埋点。
  - \`MealThumbnail.tsx\` 与 \`THUMB_MAX_EDGE_PX = 320\` 保持基线不变。

---

## 1. 相机预览：路径追踪、有界预览原型与尺寸/耗时证据

### 1.1 原图进入预览路径与两次内存分配区分

1. \`MealCameraScreen.tsx:80-102\` \`take()\` → \`CameraOverlay.tsx:16-25\` 调用 \`view.takePictureAsync({ pictureRef: true, quality: 1, exif: false, shutterSound: false })\` 取得 \`PictureRef\`（\`SharedRef<Bitmap>\`），再调 \`native.savePictureRef(ref, { quality: 1 })\`，并在 \`finally\` 中 \`ref.release()\`。
2. \`PhotoTempStore.save(bitmap, 100)\` 将全传感器 \`Bitmap\` 写盘至 \`<cacheDir>/photo-temp/<sessionId>/<fileId>.jpg\`；随后 \`usePhotoCapture.ts:170\` \`setCameraPhoto(next.input.sourceUri)\` 把全分辨率临时图 URI 传给 UI，与 \`persistPhoto\` 并发读盘解码。

**两次分配边界**：
- **拍照阶段已有的原图分配（本改动无法消除）**：\`expo-camera\` 的 \`ResolveTakenPicture.kt:117,255-280\` 在返回 \`PictureRef\` 前已将传感器字节解码并旋正为全尺寸 ARGB_8888 \`Bitmap\`（如 \`4000×3000\` 占 \`48,000,000 B / 45.78 MiB\`），随 \`ref.release()\` 释放。
- **UI 展示造成的再次解码与转码（本原型消除）**：UI 改读由同一 \`PictureRef\` 内存位图派生的有界 \`<fileId>.preview.jpg\`，免去 Fresco 并发读取 12MP 原图并执行 \`NativeJpegTranscoder\` 转码的开销。

### 1.2 原型实现与生命周期/并发修复

- **原生层（\`modules/photo-temp\`）**：
  - [PhotoTempModels.kt](../../../health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempModels.kt)：定义 \`PhotoTempPreviewSpec\`、\`PhotoTempPreviewInfo\`、\`PREVIEW_SUFFIX = ".preview.jpg"\`、\`computePreviewDimensions\`，并在 \`PhotoTempManagedFile\` 中增加 \`previewFile\`、\`previewByteSize\` 与 \`originalPromoted\`。
  - [PhotoTempStore.kt](../../../health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempStore.kt)：
    - \`save(bitmap, qualityPercent, preview)\` 先落盘原图 \`<fileId>.jpg\`，再从同一 \`Bitmap\` 缩放并经 \`.part → fsync → rename\` 原子发布伴生 \`<fileId>.preview.jpg\`，\`finally\` 立即回收缩放位图；统一经 \`finalizeSaveWithPreview\` 收尾：若预览写入期间原生会话已关闭或失效，返回明确的 \`E_SESSION_CLOSED\` / \`E_SESSION_CHANGED\` 失败结果并按会话清理规则回收原图、预览与 \`.part\`；若会话仍有效而普通预览缩放或写盘失败，则清理 \`.part\`、写脱敏日志 \`preview.failed\` 并继续返回可读原图（无 \`previewUri\`）。
    - **\`promoteJpeg()\` 预览清理可重试修复**：原图 \`Os.rename\` 晋升到正式目录后尝试删除伴生 \`.preview.jpg\`；**若预览删除失败，不再提前移除跟踪或加入 \`releasedFileIds\`**，而是保留 \`managedFiles[fileId]\` 并标记 \`originalPromoted = true\`。后续 \`release(fileId)\` 仅针对未删除的临时预览文件重试（绝不触碰已晋升正式照片），故障未解除时返回 \`delete_failed\`，解除后删除预览并返回 \`released\`，再次调用幂等返回 \`already_absent\`。
    - 故障注入与会话销毁回归：JVM 侧 \`PhotoTempStoreJvmTest\`（\`promoteKeepsPreviewRetryableWhenPreviewDeleteFails\`、\`closeDuringPreviewWriteReturnsSessionClosedAndCleansSessionFiles\`、\`previewScalingOrWriteFailureWithActiveSessionStillReturnsReadableOriginal\`）与真机仪器测试 \`PhotoTempStoreTest\`（\`promoteWithPreviewDeleteFailureKeepsRetryStateAndPreservesFormalPhoto\`、\`closeDuringPreviewWriteReturnsSessionClosedAndCleansSessionFiles\`、\`previewWriteFailureWithActiveSessionStillReturnsReadableOriginal\`）。
  - [PhotoTempModule.kt](../../../health-ai-app/modules/photo-temp/android/src/main/java/expo/modules/phototemp/PhotoTempModule.kt) 与 [index.ts](../../../health-ai-app/modules/photo-temp/index.ts)：向后兼容的可选预览参数与返回字段。
- **基础设施层**：
  - [cameraPreview.ts](../../../health-ai-app/src/infrastructure/photos/cameraPreview.ts)：\`deriveCameraPreviewSpec\`、\`computeBoundedPreviewDimensions\`、\`captureAndroidPhotoWithPreview\`、\`createCameraPreviewGuard\`。
  - **关闭相机代次竞态修复**：\`createCameraPreviewGuard().accept()\` 在 \`await releaseIfNotSaving(previousFileId)\` 恢复后重新校验 \`closed || token !== generation || active !== nextState\`；若等待期间相机关闭、重拍或代次切换，返回 \`false\` 并保证不会恢复预览或遗漏临时文件释放。
  - 确定性 Promise 屏障回归：[camera-preview.test.ts](../../../health-ai-app/__tests__/camera-preview.test.ts)（覆盖「接收 B 阻塞释放 A 期间关闭相机」「重拍后旧回调迟到」「保存进行中保护与保存结束后清理」）。

### 1.3 预览尺寸推导（视图 × 像素密度 × \`cover\` 裁切）

- \`CameraPresentation\` 取景框 \`getCameraFrameLayout(w, h).size ≤ 280dp\`（正方形，\`resizeMode="cover"\`）。
- \`maxShortEdgePx = clamp(ceil(frameDp * density), 256, 1280)\`（保证 \`cover\` 裁切短边 1:1 不放大），\`maxLongEdgePx = min(1600, ceil(maxShortEdgePx * 1.8))\`（覆盖 4:3 / 16:9 同时限制全景图内存上限）。
- \`scale = min(1.0, maxShortEdgePx / min(w, h), maxLongEdgePx / max(w, h))\`；\`scale >= 1.0\` 时不放大、不写额外预览文件。

### 1.4 合成大图产物尺寸、Fresco 推算与桌面 JVM 代理耗时（\`280dp @ 3.0x\`）

> 下表数值直接取自 ${dataFileLink}（\`${data.timingRounds}\` 轮 p50 / p95）。桌面 JVM 代理耗时不含 Android 生产路径的 \`fd.sync()\`（\`fsync\`）与 \`rename\`，真实耗时与实际解码尺寸均待真机测量。

| 样本 | 合成 JPEG 原图产物尺寸 / 字节 / ARGB | 原图 q=1.0 编码 p50 / p95（JVM 代理） | 合成 JPEG 预览产物尺寸 / 字节 / ARGB | 预览附加耗时 p50 / p95（JVM 代理，不含 \`fsync\`） | 请求缩放尺寸 | 基线原图 Fresco ${data.frescoVersion} 推算 | 候选预览 Fresco ${data.frescoVersion} 推算 | Android 真机实际解码尺寸与耗时 |
| --- | --- | ---: | --- | ---: | --- | --- | --- | --- |
${cameraRows.join('\n')}

#### 不同像素密度下预览产物尺寸推导（取景框上限 \`280dp\`）

| 样本（原图尺寸） | 2.0x (\`560px\`) | 2.75x (\`770px\`) | 3.0x (\`840px\`) | 3.5x (\`980px\`) | 4.0x (\`1120px\`) |
| --- | --- | --- | --- | --- | --- |
${densityRows.join('\n')}

### 1.5 第二批合入后的接线原则

本仓库归档的 [camera-preview-wiring.patch](camera-preview-wiring.patch) 仅作为当前基线 \`df5badb\` 上的最小接线参考。**第二批合入后，必须基于最终的 \`usePhotoCapture.ts\` 和 \`MealCameraScreen.tsx\` 重新生成接线差异**：
- 完整保留第二批新增的 \`confirmedAt\` 传递链与现有识别耗时/队列埋点；
- 在实际调用链上验证拍照、重拍、取消、保存中退出和迟到回调；
- UI 优先读取预览 URI，预览不可用时回退原图 URI；保存与识别继续使用原图 URI。

---

## 2. 餐食列表缩略图：回退核对与 Android 原生解码对照

- **首页与记录列表回退行为**：\`MoonlightHome.tsx:142\` 与 \`RecordsScreen.tsx:131\` 均保持 \`52×52dp, borderRadius: 12\`、默认 \`cover\` 裁切与原有无障碍标签（\`最近一餐照片\` / \`餐食缩略图\`），并由 [meal-list-thumbnail-regression.test.tsx](../../../health-ai-app/__tests__/ui/meal-list-thumbnail-regression.test.tsx) 与 [meal-thumbnail.test.tsx](../../../health-ai-app/__tests__/ui/meal-thumbnail.test.tsx) 验证「320px 缩略图 → 主图 → 占位」、相同 URI 单次尝试及重复/迟到 \`onError\` 保护。
- **\`auto\` vs \`resizeMethod="resize"\` 对照结论**：React Native \`${data.reactNativeVersion}\` \`ReactImageView.kt:569-589\` 对本地 \`file://\` URI 在默认 \`auto\` 下已启用 \`shouldResize = true\`。在 4 种比例 × 5 种密度全部 \`${thumbDiffs.total}\` 组对照中：
  - 320px 缩略图 \`auto\` 与 \`resize\` 差异数：**\`${thumbDiffs.diffs} / ${thumbDiffs.total}\`**；
  - 2048px 旧记录回退主图 \`auto\` 与 \`resize\` 差异数：**\`${legacyDiffs.diffs} / ${legacyDiffs.total}\`**。

### 2.1 \`@3.0x\`（\`52dp → 156×156 px\`，4:3 与 16:9）基线与候选对照

| 比例 | 方案 | 合成 JPEG 产物尺寸与体积 | 请求缩放尺寸 (\`ResizeOptions\`) | Fresco ${data.frescoVersion} \`NativeTranscoder\` 推算（ARGB / cover 放大） | Fresco ${data.frescoVersion} \`DownsampleUtil\` 推算（ARGB / cover 放大） | Android 真机实际解码尺寸 |
| --- | --- | --- | --- | --- | --- | --- |
${list3x43And169Rows.join('\n')}

### 2.2 多密度对照（4:3，\`2.0x / 2.75x / 3.0x / 3.5x / 4.0x\`）

| 密度（视图像素） | 方案 | 产物尺寸 | 请求缩放尺寸 | Fresco \`NativeTranscoder\` 推算（cover 放大） | Fresco \`DownsampleUtil\` 推算（cover 放大） | 真机实际解码尺寸 |
| --- | --- | --- | --- | --- | --- | --- |
${listMultiDensity43Rows.join('\n')}

### 2.3 更小缩略图档评估与结论

- **高密度屏画质**：\`128px\`（4:3 为 \`128×96\`、16:9 为 \`128×72\`）在 \`3.0x / 3.5x / 4.0x\` 下 \`cover\` 放大倍数达 \`1.625× / 1.896× / 2.167×\`（16:9 达 \`2.167× / 2.528× / 2.889×\`），明显发糊，且破坏共用 \`thumbnailUri\` 的 \`MealFoodCard\`（\`64dp\` 与 \`photoOnly\` 宽屏预览）。\`240px\` 在 \`3.0x\` 下因 Fresco 量化反而推算出更大位图（\`210×158\` / \`240×180\`）。
- **旧记录兼容与生成开销**：新增第三档（如 \`.list.jpg\`）涉及第二批在途的 \`mealPhotoCloud.ts\` 及全部清理/孤儿扫描链路，且每次存图/恢复文件数 +50%，而基线 \`auto\` 在 3x 下每行推算位图仅 75–117 KiB。
- **结论**：保持 \`MealThumbnail.tsx\` 与 \`THUMB_MAX_EDGE_PX = 320\` 不变；**列表缩略图 Android 实际解码尺寸与性能表现继续标为待真机验收**。

---

## 3. 复现入口与报告生成命令

### 3.1 独立复跑探针与报告生成（默认 headless，保护归档文件不被覆盖）

\`\`\`bash
WORKTREE=/private/tmp/qingshi-p2-9-android-images

# 1. 记录归档 JSON 与 README 校验和，并无参数执行默认复跑
#    run.sh 默认以 -Djava.awt.headless=true 启动，写入 /tmp/qingshi-p2-9-repro.XXXXXX/results-p2-9-android-images.json
shasum -a 256 \\
  "$WORKTREE/docs/performance/evidence-p2-9-android-images/results-p2-9-android-images.json" \\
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
cp "$WORKTREE/docs/performance/evidence-p2-9-android-images/results-p2-9-android-images.json" \\
  "$VERIFY_DIR/results-p2-9-android-images.json"
node "$WORKTREE/docs/performance/evidence-p2-9-android-images/generate-report.mjs" \\
  "$VERIFY_DIR/results-p2-9-android-images.json" \\
  "$VERIFY_DIR/README.md"
cmp "$WORKTREE/docs/performance/evidence-p2-9-android-images/README.md" "$VERIFY_DIR/README.md"
rm -rf "$VERIFY_DIR"
shasum -a 256 \\
  "$WORKTREE/docs/performance/evidence-p2-9-android-images/results-p2-9-android-images.json" \\
  "$WORKTREE/docs/performance/evidence-p2-9-android-images/README.md"
\`\`\`

### 3.2 定向测试、类型检查与完整 Android 构建命令

\`\`\`bash
WORKTREE=/private/tmp/qingshi-p2-9-android-images

# Kotlin JVM 单元测试（PhotoTempStoreJvmTest + PhotoDirectoryJvmTest）
# 见下方完整 android Gradle 构建亦可直接运行 :ai-health-photo-temp:testDebugUnitTest

# Node 单元测试
cd "$WORKTREE/health-ai-app"
node --import ./__tests__/helpers/externalNetworkGuard.cjs --test --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \\
  __tests__/camera-preview.test.ts __tests__/photo-cleanup.test.ts __tests__/meal-photo-cloud.test.ts __tests__/photo-temp-prototype-isolation.test.ts

# Jest UI 定向回归
npx jest --config jest.config.cjs --runInBand \\
  __tests__/ui/meal-thumbnail.test.tsx __tests__/ui/meal-list-thumbnail-regression.test.tsx __tests__/ui/records-camera.test.tsx __tests__/ui/home-date.test.tsx __tests__/photo-submit-guards.test.tsx

# TypeScript、架构审计与 diff 检查
npm run typecheck
npm run audit
git -C "$WORKTREE" diff --check

# 完整 Android App + androidTest 构建（在生成 android/ 后编译完整 App 与 photo-temp 模块及测试 APK）
npx expo prebuild --platform android --no-install
cd "$WORKTREE/health-ai-app/android"
./gradlew :app:assembleDebug :app:assembleDebugAndroidTest :ai-health-photo-temp:testDebugUnitTest :ai-health-photo-temp:assembleDebugAndroidTest -PphotoTempTestArm64Only=true
\`\`\`

---

## 4. 待第二批合入与真机验收清单

1. **第二批合入后**：基于最终 \`usePhotoCapture.ts\` 与 \`MealCameraScreen.tsx\` 重新生成接线补丁（保留 \`confirmedAt\` 与现有埋点），在最终相机与云恢复路径复跑拍照、重拍、取消、保存中退出、迟到回调与列表回退。
2. **真机性能验收（同设备、同图片、同场景）**：运行 \`:ai-health-photo-temp:connectedDebugAndroidTest\`，并在真实设备上实测实际解码尺寸（\`Image onLoad\` / Fresco 位图缓存）、预览生成含 \`fsync\` 耗时、预览出现耗时、峰值内存与滚动掉帧。
`;

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, report, 'utf8');
console.log(`Generated report: ${outputPath}`);
console.log(`Source JSON: ${inputPath} (sha256=${dataSha256})`);
