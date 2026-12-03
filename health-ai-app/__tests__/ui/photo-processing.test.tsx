import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, render, waitFor } from '@testing-library/react-native';
import { File } from 'expo-file-system';
import { ImageManipulator } from 'expo-image-manipulator';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

import { clearAllData } from '../../src/application/clearData.ts';
import type { AppDeps } from '../../src/application/deps.ts';
import { runPendingJobs } from '../../src/application/jobRunner.ts';
import { useNavigation } from '../../src/app/useNavigation.ts';
import { usePhotoCapture } from '../../src/app/usePhotoCapture.ts';
import { getAndroidPhotoTemp, releaseAndroidPhoto } from '../../src/infrastructure/photos/androidPhotoTemp.ts';
import { createExpoFileOps } from '../../src/infrastructure/photos/expoFileOps.ts';
import { prepareImageForUpload } from '../../src/infrastructure/photos/imagePrep.ts';
import { cachedPreparedImage, clearPreparedImageCache, invalidatePreparedImage } from '../../src/infrastructure/photos/preparedImageCache.ts';
import { persistPhoto } from '../../src/infrastructure/photos/photoStore.ts';
import { makeEnv, writeFakePhoto } from '../helpers/nodeAdapters.ts';

jest.mock('expo-file-system', () => ({
  Directory: jest.fn(() => ({ exists: true })),
  File: jest.fn(),
  Paths: { document: 'file:///private' },
}));
jest.mock('expo-image-manipulator', () => ({ ImageManipulator: { manipulate: jest.fn() } }));
jest.mock('../../src/infrastructure/photos/androidPhotoTemp.ts', () => ({
  getAndroidPhotoTemp: jest.fn(),
  releaseAndroidPhoto: jest.fn(),
}));

const manipulate = jest.mocked(ImageManipulator.manipulate);
const release = jest.mocked(releaseAndroidPhoto);
const saveImageRef = jest.fn<(ref: unknown, options?: { quality: number }) => Promise<ReturnType<typeof saved>>>();
const promoteJpeg = jest.fn();
const pickImages = jest.fn<(limit: number) => Promise<unknown[]>>();
const base64 = jest.fn<() => Promise<string>>();
const digest = jest.fn<(algorithm: string) => Promise<string>>();
const sourceUri = 'file:///private/selected.png';
const mainPath = 'photos/synthetic-photo.jpg';
const thumbnailPath = 'photos/synthetic-photo.thumb.jpg';

function image(width: number, height: number) {
  const ref = { width, height, release: jest.fn() };
  const ctx = { renderAsync: jest.fn<() => Promise<typeof ref>>().mockResolvedValue(ref), release: jest.fn() };
  manipulate.mockReturnValueOnce(ctx as unknown as ReturnType<typeof manipulate>);
  return { ref, ctx };
}

function saved(width: number, height: number, fileId: string) {
  return { width, height, fileId, uri: 'file:///private/cache/' + fileId + '.jpg' };
}

const originalPlatform = Platform.OS;
beforeEach(() => {
  clearPreparedImageCache();
  Platform.OS = 'android';
  manipulate.mockReset();
  saveImageRef.mockReset();
  release.mockReset();
  promoteJpeg.mockReset();
  pickImages.mockReset();
  base64.mockReset();
  digest.mockReset();
  digest.mockResolvedValue('a'.repeat(64));
  jest.mocked(File).mockReset();
  jest.mocked(File).mockImplementation((...paths) => {
    const name = String(paths.at(-1));
    return { exists: paths.length === 1, size: 100, uri: name, name, base64, digest } as unknown as jest.Mocked<File>;
  });
  jest.mocked(getAndroidPhotoTemp).mockResolvedValue({ saveImageRef, promoteJpeg, pickImages } as unknown as Awaited<ReturnType<typeof getAndroidPhotoTemp>>);
});
afterEach(() => { Platform.OS = originalPlatform; });

type PhotoHook = ReturnType<typeof usePhotoCapture>;
type RunQueue = Parameters<typeof usePhotoCapture>[0]['runQueue'];
function SharedPipelineHarness({ deps, runQueue, onPhoto }: { deps: AppDeps; runQueue: RunQueue; onPhoto: (photo: PhotoHook) => void }) {
  const { nav, navRef, dispatch, push } = useNavigation();
  const lifetime = useRef({ alive: true, lifecycle: 1 });
  useEffect(() => () => {
    lifetime.current.alive = false;
    lifetime.current.lifecycle += 1;
  }, []);
  onPhoto(usePhotoCapture({
    deps, nav, navRef, dispatch, push, runQueue, lifetime,
    refresh: async () => {}, refreshRecordsAfterMealChange: async () => {}, bumpDetailEpoch: () => {},
    recordsDate: null, minSelectableDate: day => day,
    keyState: { kind: 'verified', hasKey: true, pauseReason: null },
  }));
  return null;
}

test('Android PNG 用同一张 2048px 引用生成主图、缩略图和上传图，质量保持不变', async () => {
  const main = image(1536, 2048);
  const thumb = image(240, 320);
  const upload = image(960, 1280);
  saveImageRef.mockResolvedValueOnce(saved(1536, 2048, 'main')).mockImplementationOnce(async () => {
    expect(main.ref.release).not.toHaveBeenCalled();
    return saved(240, 320, 'thumb');
  }).mockResolvedValueOnce(saved(960, 1280, 'upload'));
  base64.mockResolvedValueOnce('/9j/2Q==');

  const files = createExpoFileOps();
  await files.compressControlledPhoto!(sourceUri, mainPath, thumbnailPath);

  expect(manipulate.mock.calls).toEqual([
    [sourceUri, { maxWidth: 2048, maxHeight: 2048 }],
    [main.ref, { maxWidth: 320, maxHeight: 320 }],
    [main.ref, { maxWidth: 1280, maxHeight: 1280 }],
  ]);
  expect(saveImageRef.mock.calls).toEqual([
    [main.ref, { quality: 0.85 }], [thumb.ref, { quality: 0.8 }], [upload.ref, { quality: 0.7 }],
  ]);
  expect(promoteJpeg.mock.calls).toEqual([['main', 'synthetic-photo.jpg'], ['thumb', 'synthetic-photo.thumb.jpg']]);
  await expect(prepareImageForUpload(files.toUri(mainPath))).resolves.toEqual({
    width: 960, height: 1280, base64: '/9j/2Q==', sha256: 'a'.repeat(64),
  });
  expect(manipulate).toHaveBeenCalledTimes(3);
  expect(digest).toHaveBeenCalledTimes(1);
  expect(release.mock.calls).toEqual([['upload', true], ['main'], ['thumb']]);
  for (const { ref, ctx } of [main, thumb, upload]) {
    expect(ref.release).toHaveBeenCalledTimes(1);
    expect(ctx.release).toHaveBeenCalledTimes(1);
  }
});

test('坏图解码失败时释放原生上下文，且不生成产物', async () => {
  const { ctx } = image(0, 0);
  ctx.renderAsync.mockRejectedValueOnce(new Error('invalid image'));
  await expect(createExpoFileOps().compressControlledPhoto!(sourceUri, mainPath, thumbnailPath)).rejects.toThrow('invalid image');
  expect(ctx.release).toHaveBeenCalledTimes(1);
  expect(saveImageRef).not.toHaveBeenCalled();
  expect(promoteJpeg).not.toHaveBeenCalled();
});

test('缩略图编码失败时释放主图临时文件和两个原生引用', async () => {
  const main = image(1536, 2048);
  const thumb = image(240, 320);
  saveImageRef.mockResolvedValueOnce(saved(1536, 2048, 'main')).mockRejectedValueOnce(new Error('encode failed'));
  await expect(createExpoFileOps().compressControlledPhoto!(sourceUri, mainPath, thumbnailPath)).rejects.toThrow('encode failed');
  expect(promoteJpeg).not.toHaveBeenCalled();
  expect(release.mock.calls).toEqual([['main']]);
  for (const { ref, ctx } of [main, thumb]) {
    expect(ref.release).toHaveBeenCalledTimes(1);
    expect(ctx.release).toHaveBeenCalledTimes(1);
  }
});

test('上传图预生成失败不影响主图落盘，识别时从主图重建一次', async () => {
  image(1536, 2048);
  image(240, 320);
  const failedUpload = image(960, 1280);
  saveImageRef.mockResolvedValueOnce(saved(1536, 2048, 'main'))
    .mockResolvedValueOnce(saved(240, 320, 'thumb'))
    .mockRejectedValueOnce(new Error('upload encode failed'));

  const files = createExpoFileOps();
  await expect(files.compressControlledPhoto!(sourceUri, mainPath, thumbnailPath)).resolves.toBeUndefined();
  expect(promoteJpeg.mock.calls).toEqual([['main', 'synthetic-photo.jpg'], ['thumb', 'synthetic-photo.thumb.jpg']]);
  expect(cachedPreparedImage(files.toUri(mainPath))).toBeUndefined();
  expect(failedUpload.ref.release).toHaveBeenCalledTimes(1);

  image(960, 1280);
  saveImageRef.mockResolvedValueOnce(saved(960, 1280, 'fallback'));
  base64.mockResolvedValueOnce('RkFMTEJBQ0s=');
  await expect(prepareImageForUpload(files.toUri(mainPath))).resolves.toMatchObject({ base64: 'RkFMTEJBQ0s=' });
  expect(manipulate.mock.calls.at(-1)).toEqual([files.toUri(mainPath), { maxWidth: 1280, maxHeight: 1280 }]);
  expect(saveImageRef.mock.calls.at(-1)?.[1]).toEqual({ quality: 0.7 });
});

test('主图落盘后的读取失败会清理文件并失效预生成缓存', async () => {
  image(2048, 1536);
  image(320, 240);
  image(1280, 960);
  saveImageRef.mockResolvedValueOnce(saved(2048, 1536, 'persist-main'))
    .mockResolvedValueOnce(saved(320, 240, 'persist-thumb'))
    .mockResolvedValueOnce(saved(1280, 960, 'persist-upload'));
  base64.mockResolvedValueOnce('UEVSU0lTVA==');
  const files = createExpoFileOps();
  const uri = files.toUri('photos/persist-failure.jpg');

  await expect(persistPhoto(files, sourceUri, 'persist-failure')).rejects.toThrow();
  expect(cachedPreparedImage(uri)).toBeUndefined();
});

test('重复准备识别图复用有界缓存，重试不再解码或编码', async () => {
  image(1280, 960);
  saveImageRef.mockResolvedValueOnce(saved(1280, 960, 'first'));
  base64.mockResolvedValue('/9j/2Q==');
  for (let i = 0; i < 2; i++) {
    await expect(prepareImageForUpload('file:///private/saved.jpg')).resolves.toEqual({ width: 1280, height: 960, base64: '/9j/2Q==', sha256: 'a'.repeat(64) });
  }
  expect(manipulate.mock.calls).toEqual([['file:///private/saved.jpg', { maxWidth: 1280, maxHeight: 1280 }]]);
  expect(saveImageRef.mock.calls.map(([, options]) => options)).toEqual([{ quality: 0.7 }]);
  expect(digest).toHaveBeenCalledTimes(1);
  expect(digest).toHaveBeenCalledWith('SHA-256');
  expect(release.mock.calls).toEqual([['first', true]]);
});

for (const scope of ['all', 'one'] as const) {
  test(`${scope} 清理后，旧渲染完成也不会把图片写回缓存`, async () => {
    const first = image(1280, 960);
    let finishFirst!: (value: typeof first.ref) => void;
    let started!: () => void;
    const rendering = new Promise<void>(resolve => { started = resolve; });
    first.ctx.renderAsync.mockImplementationOnce(() => new Promise(resolve => {
      finishFirst = resolve;
      started();
    }));
    saveImageRef.mockResolvedValueOnce(saved(1280, 960, 'stale'));
    base64.mockResolvedValueOnce('U1RBTEU=');
    const stale = prepareImageForUpload('file:///private/saved.jpg');
    await rendering;
    if (scope === 'all') clearPreparedImageCache();
    else invalidatePreparedImage('file:///private/saved.jpg');
    finishFirst(first.ref);
    await expect(stale).resolves.toMatchObject({ base64: 'U1RBTEU=' });

    image(1280, 960);
    saveImageRef.mockResolvedValueOnce(saved(1280, 960, 'fresh'));
    base64.mockResolvedValueOnce('RlJFU0g=');
    await expect(prepareImageForUpload('file:///private/saved.jpg')).resolves.toMatchObject({ base64: 'RlJFU0g=' });
    expect(manipulate).toHaveBeenCalledTimes(2);
  });
}

test('上传图读取失败时释放临时 JPEG 和原生引用', async () => {
  const frame = image(960, 1280);
  saveImageRef.mockResolvedValueOnce(saved(960, 1280, 'upload'));
  base64.mockRejectedValueOnce(new Error('read failed'));
  await expect(prepareImageForUpload('file:///private/saved.jpg')).rejects.toThrow('read failed');
  expect(release.mock.calls).toEqual([['upload', true]]);
  expect(frame.ref.release).toHaveBeenCalledTimes(1);
  expect(frame.ctx.release).toHaveBeenCalledTimes(1);
});

test('原生摘要失败时仍释放临时 JPEG 和原生引用', async () => {
  const frame = image(960, 1280);
  saveImageRef.mockResolvedValueOnce(saved(960, 1280, 'upload'));
  base64.mockResolvedValueOnce('/9j/2Q==');
  digest.mockRejectedValueOnce(new Error('digest failed'));
  await expect(prepareImageForUpload('file:///private/saved.jpg')).rejects.toThrow('digest failed');
  expect(release.mock.calls).toEqual([['upload', true]]);
  expect(frame.ref.release).toHaveBeenCalledTimes(1);
  expect(frame.ctx.release).toHaveBeenCalledTimes(1);
});

test('清除数据等待旧上传 JPEG 删除成功，删除失败可以重试', async () => {
  const env = await makeEnv();
  try {
    image(1280, 960);
    saveImageRef.mockResolvedValueOnce(saved(1280, 960, 'old-upload'));
    base64.mockResolvedValueOnce('/9j/2Q==');
    let deleteAttempts = 0;
    release.mockImplementation(async (fileId, requireDeletion) => {
      expect(fileId).toBe('old-upload');
      deleteAttempts++;
      if (deleteAttempts < 3 && requireDeletion) throw new Error('upload temp delete failed');
    });
    await expect(prepareImageForUpload('file:///private/old.jpg')).resolves.toBeDefined();
    await expect(clearAllData(env.deps)).rejects.toThrow('照片清理待重试');
    expect(deleteAttempts).toBe(2);
    await expect(clearAllData(env.deps)).resolves.toBeUndefined();
    expect(deleteAttempts).toBe(3);
  } finally { env.cleanup(); }
});

test('缓存最多保留两张，并发准备同图只编码一次', async () => {
  base64.mockResolvedValue('QUJDRA==');
  for (const name of ['a', 'b', 'c']) {
    image(1280, 960);
    saveImageRef.mockResolvedValueOnce(saved(1280, 960, name));
    await prepareImageForUpload(`file:///private/${name}.jpg`);
  }
  image(1280, 960);
  saveImageRef.mockResolvedValueOnce(saved(1280, 960, 'a-new'));
  await expect(prepareImageForUpload('file:///private/a.jpg')).resolves.toBeDefined();
  expect(manipulate).toHaveBeenCalledTimes(4);

  const same = [prepareImageForUpload('file:///private/c.jpg'), prepareImageForUpload('file:///private/c.jpg')];
  const [left, right] = await Promise.all(same);
  expect(left).toBe(right);
  expect(manipulate).toHaveBeenCalledTimes(4);
});

test('重拍或重新选图隔离新旧缓存，旧图失效和清空缓存均不影响正确回退', async () => {
  const files = createExpoFileOps();
  const paths = [
    { main: 'photos/old-photo.jpg', thumb: 'photos/old-photo.thumb.jpg', payload: 'T0xE', prefix: 'old' },
    { main: 'photos/new-photo.jpg', thumb: 'photos/new-photo.thumb.jpg', payload: 'TkVX', prefix: 'new' },
  ];
  for (const item of paths) {
    image(2048, 1536);
    image(320, 240);
    image(1280, 960);
    saveImageRef.mockResolvedValueOnce(saved(2048, 1536, `${item.prefix}-main`))
      .mockResolvedValueOnce(saved(320, 240, `${item.prefix}-thumb`))
      .mockResolvedValueOnce(saved(1280, 960, `${item.prefix}-upload`));
    base64.mockResolvedValueOnce(item.payload);
    await files.compressControlledPhoto!(sourceUri, item.main, item.thumb);
  }
  const oldUri = files.toUri(paths[0]!.main);
  const newUri = files.toUri(paths[1]!.main);
  expect(cachedPreparedImage(oldUri)?.base64).toBe('T0xE');
  expect(cachedPreparedImage(newUri)?.base64).toBe('TkVX');

  invalidatePreparedImage(oldUri);
  await expect(prepareImageForUpload(newUri)).resolves.toMatchObject({ base64: 'TkVX' });
  expect(manipulate).toHaveBeenCalledTimes(6);

  clearPreparedImageCache();
  image(1280, 960);
  saveImageRef.mockResolvedValueOnce(saved(1280, 960, 'new-after-restart'));
  base64.mockResolvedValueOnce('UkVCVUlMRA==');
  await expect(prepareImageForUpload(newUri)).resolves.toMatchObject({ base64: 'UkVCVUlMRA==' });
  expect(manipulate).toHaveBeenCalledTimes(7);
  expect(manipulate.mock.calls.at(-1)).toEqual([newUri, { maxWidth: 1280, maxHeight: 1280 }]);
});

test.each([
  { entry: 'camera', label: '拍照', width: 2048, height: 1536 },
  { entry: 'library', label: '相册直选（EXIF 6 已纠正方向）', width: 1536, height: 2048 },
  { entry: 'backfill', label: '相册补记', width: 2048, height: 1536 },
] as const)('$label 缓存命中时省掉主图二次解码', async ({ entry, width, height }) => {
  const env = await makeEnv();
  env.enableAi();
  const source = await writeFakePhoto(env.srcDir, `${entry}.jpg`);
  const nodeFiles = env.deps.files;
  const androidFiles = createExpoFileOps();
  env.deps.files = {
    ...nodeFiles,
    compressControlledPhoto: async (sourceUri, main, thumb) => {
      await androidFiles.compressControlledPhoto!(sourceUri, main, thumb);
      await nodeFiles.copyIn(sourceUri, main);
      await nodeFiles.copyIn(sourceUri, thumb);
    },
    toUri: relative => androidFiles.toUri(relative),
  };
  env.deps.prepareImage = prepareImageForUpload;
  const main = image(width, height);
  const thumb = image(width / 6.4, height / 6.4);
  const upload = image(width / 1.6, height / 1.6);
  const payload = Buffer.from(entry).toString('base64');
  saveImageRef.mockResolvedValueOnce(saved(width, height, `${entry}-main`))
    .mockResolvedValueOnce(saved(thumb.ref.width, thumb.ref.height, `${entry}-thumb`))
    .mockResolvedValueOnce(saved(upload.ref.width, upload.ref.height, `${entry}-upload`));
  base64.mockResolvedValueOnce(payload);
  pickImages.mockResolvedValue([{ uri: source, fileId: `${entry}-source`, width: 4000, height: 3000 }]);
  const runQueue: RunQueue = async (deps, trigger, jobId) => {
    await runPendingJobs(deps, { trigger, targetJobId: jobId, acceptAppendFoods: true });
  };
  let photo: PhotoHook | undefined;
  const view = await render(<SharedPipelineHarness deps={env.deps} runQueue={runQueue} onPhoto={value => { photo = value; }} />);
  try {
    if (entry === 'camera') {
      await act(async () => { await photo!.actions.pick('camera', 'home'); });
      await act(async () => {
        photo!.actions.capture({ uri: source, fileId: 'camera-source', width: 4000, height: 3000, capturedAtUtc: env.clock.t }, performance.now());
      });
    } else {
      await act(async () => { await photo!.actions.pick('library', entry === 'backfill' ? 'records' : 'home', entry === 'backfill'); });
      if (entry === 'backfill') {
        expect(env.calls).toHaveLength(0);
        expect(manipulate).not.toHaveBeenCalled();
        await act(async () => { photo!.actions.confirmBackfill('2026-10-26', '早餐'); });
      }
    }
    await waitFor(() => expect(env.calls).toHaveLength(1));
    await waitFor(async () => {
      expect(await env.deps.db.getFirstAsync('SELECT state FROM ai_jobs')).toEqual({ state: 'completed' });
    });
    const savedPhoto = await env.deps.db.getFirstAsync<{ relative_path: string }>('SELECT relative_path FROM meal_photos');
    expect(savedPhoto).not.toBeNull();
    expect(manipulate.mock.calls).toEqual([
      [source, { maxWidth: 2048, maxHeight: 2048 }],
      [main.ref, { maxWidth: 320, maxHeight: 320 }],
      [main.ref, { maxWidth: 1280, maxHeight: 1280 }],
    ]);
    expect(manipulate.mock.calls.some(([input]) => input === env.deps.files.toUri(savedPhoto!.relative_path))).toBe(false);
    expect(saveImageRef.mock.calls.map(([, options]) => options)).toEqual([{ quality: 0.85 }, { quality: 0.8 }, { quality: 0.7 }]);
    expect(env.calls[0]?.body).toMatchObject({ image: { base64: payload, sha256: 'a'.repeat(64) } });
    expect(upload.ref.width).toBe(width / 1.6);
    expect(upload.ref.height).toBe(height / 1.6);
  } finally {
    await view.unmount();
    env.cleanup();
  }
});

