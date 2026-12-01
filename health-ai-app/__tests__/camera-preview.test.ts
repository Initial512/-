import test from 'node:test';
import assert from 'node:assert/strict';
import type { SharedRef } from 'expo-modules-core/types';
import {
  captureAndroidPhotoWithPreview,
  computeBoundedPreviewDimensions,
  createCameraPreviewGuard,
  deriveCameraPreviewSpec,
} from '../src/infrastructure/photos/cameraPreview.ts';

test('deriveCameraPreviewSpec: 按视图尺寸、像素密度与 cover 裁切推导有界规格', () => {
  assert.deepEqual(deriveCameraPreviewSpec(280, 2.0), { maxShortEdgePx: 560, maxLongEdgePx: 1008, quality: 0.8 });
  assert.deepEqual(deriveCameraPreviewSpec(280, 2.75), { maxShortEdgePx: 770, maxLongEdgePx: 1386, quality: 0.8 });
  assert.deepEqual(deriveCameraPreviewSpec(280, 3.0), { maxShortEdgePx: 840, maxLongEdgePx: 1512, quality: 0.8 });
  assert.deepEqual(deriveCameraPreviewSpec(280, 3.5), { maxShortEdgePx: 980, maxLongEdgePx: 1600, quality: 0.8 });
  assert.deepEqual(deriveCameraPreviewSpec(280, 4.0), { maxShortEdgePx: 1120, maxLongEdgePx: 1600, quality: 0.8 });
  // 窄屏 320dp -> getCameraFrameLayout=256dp @ 3x = 768px
  assert.deepEqual(deriveCameraPreviewSpec(256, 3.0), { maxShortEdgePx: 768, maxLongEdgePx: 1383, quality: 0.8 });
});

test('computeBoundedPreviewDimensions: 覆盖横竖图、16:9、方图、全景与小图不放大', () => {
  const spec3x = deriveCameraPreviewSpec(280, 3.0);
  // 横图 4:3 (12MP) 与竖图 3:4
  assert.deepEqual(computeBoundedPreviewDimensions(4000, 3000, spec3x), { width: 1120, height: 840 });
  assert.deepEqual(computeBoundedPreviewDimensions(3000, 4000, spec3x), { width: 840, height: 1120 });
  // 16:9 横竖图
  assert.deepEqual(computeBoundedPreviewDimensions(4000, 2250, spec3x), { width: 1493, height: 840 });
  assert.deepEqual(computeBoundedPreviewDimensions(2250, 4000, spec3x), { width: 840, height: 1493 });
  // 1:1 方图
  assert.deepEqual(computeBoundedPreviewDimensions(3000, 3000, spec3x), { width: 840, height: 840 });
  // 4:1 全景受长边硬上限 1512 约束
  assert.deepEqual(computeBoundedPreviewDimensions(4000, 1000, spec3x), { width: 1512, height: 378 });
  assert.deepEqual(computeBoundedPreviewDimensions(1000, 4000, spec3x), { width: 378, height: 1512 });
  // 小图已在上限内，返回 null（不放大、不写冗余文件）
  assert.equal(computeBoundedPreviewDimensions(600, 450, spec3x), null);
  assert.equal(computeBoundedPreviewDimensions(840, 1120, spec3x), null);
});

test('captureAndroidPhotoWithPreview: UI 读取有界预览图，保存和识别继续使用原图，PictureRef 始终释放', async () => {
  let refReleased = 0;
  const releasedIds: string[] = [];
  const fakeRef = {
    nativeRefType: 'image',
    release: () => { refReleased += 1; },
  } as unknown as SharedRef<'image'> & { release: () => void };

  const spec = deriveCameraPreviewSpec(280, 3.0);
  const result = await captureAndroidPhotoWithPreview({
    takePictureRef: async () => fakeRef,
    savePictureRef: async (_ref, options) => {
      assert.equal(options.quality, 1);
      assert.equal(options.previewMaxShortEdge, 840);
      assert.equal(options.previewMaxLongEdge, 1512);
      assert.equal(options.previewQuality, 0.8);
      return {
        fileId: '11111111-1111-4111-8111-111111111111',
        uri: 'file:///cache/photo-temp/s1/11111111-1111-4111-8111-111111111111.jpg',
        width: 4000,
        height: 3000,
        byteSize: 4_800_000,
        sessionId: 's1',
        format: 'jpg',
        qualityPercent: 100,
        previewUri: 'file:///cache/photo-temp/s1/11111111-1111-4111-8111-111111111111.preview.jpg',
        previewWidth: 1120,
        previewHeight: 840,
        previewByteSize: 120_000,
      };
    },
    releasePhoto: async id => { if (id) releasedIds.push(id); },
    isActive: () => true,
    previewSpec: spec,
    now: () => 1764500000000,
  });

  assert.ok(result);
  assert.equal(refReleased, 1);
  assert.deepEqual(releasedIds, []);
  // 原图 URI 保持未变，供 persistPhoto 与 AI 识别使用
  assert.equal(result.uri, 'file:///cache/photo-temp/s1/11111111-1111-4111-8111-111111111111.jpg');
  assert.equal(result.width, 4000);
  assert.equal(result.height, 3000);
  // UI 预览走有界预览图
  assert.equal(result.displayUri, 'file:///cache/photo-temp/s1/11111111-1111-4111-8111-111111111111.preview.jpg');
  assert.equal(result.previewWidth, 1120);
  assert.equal(result.previewHeight, 840);
});

test('captureAndroidPhotoWithPreview: 预览生成失败时回退原图 URI 且原图仍可用于保存和识别', async () => {
  let refReleased = 0;
  const fakeRef = {
    nativeRefType: 'image',
    release: () => { refReleased += 1; },
  } as unknown as SharedRef<'image'> & { release: () => void };

  const result = await captureAndroidPhotoWithPreview({
    takePictureRef: async () => fakeRef,
    savePictureRef: async () => ({
      fileId: '22222222-2222-4222-8222-222222222222',
      uri: 'file:///cache/photo-temp/s1/22222222-2222-4222-8222-222222222222.jpg',
      width: 3000,
      height: 4000,
      byteSize: 4_500_000,
      sessionId: 's1',
      format: 'jpg',
      qualityPercent: 100,
      // 原生预览生成失败时不返回 previewUri
    }),
    releasePhoto: async () => {},
    isActive: () => true,
    previewSpec: deriveCameraPreviewSpec(280, 3.0),
  });

  assert.ok(result);
  assert.equal(refReleased, 1);
  assert.equal(result.uri, 'file:///cache/photo-temp/s1/22222222-2222-4222-8222-222222222222.jpg');
  assert.equal(result.displayUri, result.uri);
});

test('captureAndroidPhotoWithPreview: 保存期间页面退出或失活时立即释放临时文件与 PictureRef', async () => {
  let active = true;
  let refReleased = 0;
  const releasedIds: string[] = [];
  const fakeRef = {
    nativeRefType: 'image',
    release: () => { refReleased += 1; },
  } as unknown as SharedRef<'image'> & { release: () => void };

  const result = await captureAndroidPhotoWithPreview({
    takePictureRef: async () => fakeRef,
    savePictureRef: async () => {
      // 模拟保存原图+预览期间用户关闭相机
      active = false;
      return {
        fileId: '33333333-3333-4333-8333-333333333333',
        uri: 'file:///cache/photo-temp/s1/33333333-3333-4333-8333-333333333333.jpg',
        width: 4000,
        height: 3000,
        byteSize: 4_200_000,
        sessionId: 's1',
        format: 'jpg',
        qualityPercent: 100,
        previewUri: 'file:///cache/photo-temp/s1/33333333-3333-4333-8333-333333333333.preview.jpg',
        previewWidth: 1120,
        previewHeight: 840,
        previewByteSize: 110_000,
      };
    },
    releasePhoto: async id => { if (id) releasedIds.push(id); },
    isActive: () => active,
    previewSpec: deriveCameraPreviewSpec(280, 3.0),
  });

  assert.equal(result, undefined);
  assert.equal(refReleased, 1);
  assert.deepEqual(releasedIds, ['33333333-3333-4333-8333-333333333333']);
});

test('createCameraPreviewGuard: 取消、重拍、退出与旧任务迟到返回均不串图且释放临时文件', async () => {
  const released: string[] = [];
  const guard = createCameraPreviewGuard(async id => {
    if (id) released.push(id);
  });

  // 1. 发起第 1 次拍照，尚未返回即触发重拍/第 2 次拍照
  const token1 = guard.beginCapture();
  const token2 = guard.beginCapture();
  assert.equal(guard.isCurrent(token1), false);
  assert.equal(guard.isCurrent(token2), true);

  // 2. 第 2 次拍照先返回（竖图），界面展示第 2 次的预览图
  const accepted2 = await guard.accept(token2, {
    fileId: 'file-2',
    uri: 'file:///temp/file-2.jpg',
    previewUri: 'file:///temp/file-2.preview.jpg',
  });
  assert.equal(accepted2, true);
  assert.equal(guard.current()?.displayUri, 'file:///temp/file-2.preview.jpg');
  assert.equal(guard.current()?.originalUri, 'file:///temp/file-2.jpg');

  // 3. 第 1 次旧任务迟到返回：必须被拒，不得覆盖界面（不串图），且立即释放 file-1
  const accepted1 = await guard.accept(token1, {
    fileId: 'file-1',
    uri: 'file:///temp/file-1.jpg',
    previewUri: 'file:///temp/file-1.preview.jpg',
  });
  assert.equal(accepted1, false);
  assert.equal(guard.current()?.displayUri, 'file:///temp/file-2.preview.jpg');
  assert.deepEqual(released, ['file-1']);

  // 4. 用户取消/重拍：清空预览并释放 file-2
  await guard.retakeOrCancel();
  assert.equal(guard.current(), null);
  assert.deepEqual(released, ['file-1', 'file-2']);

  // 5. 发起第 3 次拍照并在保存中退出相机：保存结束前保护 file-3，保存结束后自动释放
  const token3 = guard.beginCapture();
  await guard.accept(token3, {
    fileId: 'file-3',
    uri: 'file:///temp/file-3.jpg',
    previewUri: 'file:///temp/file-3.preview.jpg',
  });
  guard.markSaving('file-3');
  await guard.close();
  assert.equal(guard.current(), null);
  assert.deepEqual(released, ['file-1', 'file-2']);
  await guard.finishSaving('file-3');
  assert.deepEqual(released, ['file-1', 'file-2', 'file-3']);

  // 6. 关闭后再迟到的回调也必须释放且不恢复画面
  const acceptedLate = await guard.accept(token3, {
    fileId: 'file-4',
    uri: 'file:///temp/file-4.jpg',
    previewUri: 'file:///temp/file-4.preview.jpg',
  });
  assert.equal(acceptedLate, false);
  assert.equal(guard.current(), null);
  assert.deepEqual(released, ['file-1', 'file-2', 'file-3', 'file-4']);
});

test('createCameraPreviewGuard: 接收 B 阻塞释放 A 期间关闭相机，B 必须返回 false 且 A/B 均释放且不恢复预览', async () => {
  const releaseCalls: string[] = [];
  const releaseCompleted: string[] = [];
  let notifyAEntered!: () => void;
  const aEntered = new Promise<void>(resolve => { notifyAEntered = resolve; });
  let unblockA!: () => void;
  const aBarrier = new Promise<void>(resolve => { unblockA = resolve; });

  const guard = createCameraPreviewGuard(async id => {
    if (!id) return;
    releaseCalls.push(id);
    if (id === 'file-A') {
      notifyAEntered();
      await aBarrier;
    }
    releaseCompleted.push(id);
  });

  // 1. 先接收 A
  const tokenA = guard.beginCapture();
  assert.equal(await guard.accept(tokenA, {
    fileId: 'file-A',
    uri: 'file:///temp/file-A.jpg',
    previewUri: 'file:///temp/file-A.preview.jpg',
  }), true);
  assert.equal(guard.current()?.fileId, 'file-A');

  // 2. 开始接收 B，并在释放 A 处通过 Promise 屏障阻塞
  const tokenB = guard.beginCapture();
  const acceptBPromise = guard.accept(tokenB, {
    fileId: 'file-B',
    uri: 'file:///temp/file-B.jpg',
    previewUri: 'file:///temp/file-B.preview.jpg',
  });
  await aEntered;
  assert.deepEqual(releaseCalls, ['file-A']);
  assert.deepEqual(releaseCompleted, []);

  // 3. 确认进入等待后调用 close()，待 B 被清理
  await guard.close();
  assert.deepEqual(releaseCalls, ['file-A', 'file-B']);
  assert.deepEqual(releaseCompleted, ['file-B']);
  assert.equal(guard.current(), null);
  assert.equal(guard.isCurrent(tokenB), false);

  // 4. 放行 A 的释放：B 的 accept() 必须返回 false，current() 仍为空，A/B 均完成释放
  unblockA();
  const acceptBResult = await acceptBPromise;
  assert.equal(acceptBResult, false);
  assert.equal(guard.current(), null);
  assert.equal(guard.isCurrent(tokenB), false);
  assert.deepEqual(releaseCalls, ['file-A', 'file-B']);
  assert.deepEqual(releaseCompleted, ['file-B', 'file-A']);

  // 5. 迟到结果不会恢复预览且释放自身资产
  const lateAfterClose = await guard.accept(tokenA, {
    fileId: 'file-late',
    uri: 'file:///temp/file-late.jpg',
    previewUri: 'file:///temp/file-late.preview.jpg',
  });
  assert.equal(lateAfterClose, false);
  assert.equal(guard.current(), null);
  assert.deepEqual(releaseCompleted, ['file-B', 'file-A', 'file-late']);
});

test('createCameraPreviewGuard: 重拍后旧回调迟到只清理旧文件，最新一张图仍可显示与受保护保存', async () => {
  const released: string[] = [];
  const guard = createCameraPreviewGuard(async id => {
    if (id) released.push(id);
  });

  const tokenOld = guard.beginCapture();
  await guard.retakeOrCancel();
  const tokenLatest = guard.beginCapture();

  // 最新拍照先返回并进入保存中保护
  assert.equal(await guard.accept(tokenLatest, {
    fileId: 'file-latest',
    uri: 'file:///temp/file-latest.jpg',
    previewUri: 'file:///temp/file-latest.preview.jpg',
  }), true);
  guard.markSaving('file-latest');

  // 旧回调迟到：拒绝并释放 file-old，不干扰最新图显示与保存
  assert.equal(await guard.accept(tokenOld, {
    fileId: 'file-old',
    uri: 'file:///temp/file-old.jpg',
    previewUri: 'file:///temp/file-old.preview.jpg',
  }), false);
  assert.deepEqual(released, ['file-old']);
  assert.deepEqual(guard.current(), {
    fileId: 'file-latest',
    originalUri: 'file:///temp/file-latest.jpg',
    displayUri: 'file:///temp/file-latest.preview.jpg',
  });

  // 保存进行中关闭相机不提前释放受保护源文件；保存结束后再清理已失活资产
  await guard.close();
  assert.equal(guard.current(), null);
  assert.deepEqual(released, ['file-old']);
  await guard.finishSaving('file-latest');
  assert.deepEqual(released, ['file-old', 'file-latest']);
});
