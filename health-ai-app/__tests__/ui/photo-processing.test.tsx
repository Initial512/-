import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { File } from 'expo-file-system';
import { ImageManipulator } from 'expo-image-manipulator';
import { Platform } from 'react-native';

import { clearAllData } from '../../src/application/clearData.ts';
import { makeEnv } from '../helpers/nodeAdapters.ts';
import { getAndroidPhotoTemp, releaseAndroidPhoto } from '../../src/infrastructure/photos/androidPhotoTemp.ts';
import { createExpoFileOps } from '../../src/infrastructure/photos/expoFileOps.ts';
import { prepareImageForUpload } from '../../src/infrastructure/photos/imagePrep.ts';
import { clearPreparedImageCache, invalidatePreparedImage } from '../../src/infrastructure/photos/preparedImageCache.ts';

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
  base64.mockReset();
  digest.mockReset();
  digest.mockResolvedValue('a'.repeat(64));
  jest.mocked(File).mockReset();
  jest.mocked(File).mockImplementation((...paths) => {
    const name = String(paths.at(-1));
    return { exists: paths.length === 1, size: 100, uri: name, name, base64, digest } as unknown as jest.Mocked<File>;
  });
  jest.mocked(getAndroidPhotoTemp).mockResolvedValue({ saveImageRef, promoteJpeg } as unknown as Awaited<ReturnType<typeof getAndroidPhotoTemp>>);
});
afterEach(() => { Platform.OS = originalPlatform; });

test('Android PNG 用主图原生引用生成限宽缩略图，两份仍保存为原质量的 JPEG', async () => {
  const main = image(1536, 2048);
  const thumb = image(240, 320);
  saveImageRef.mockResolvedValueOnce(saved(1536, 2048, 'main')).mockImplementationOnce(async () => {
    expect(main.ref.release).not.toHaveBeenCalled();
    return saved(240, 320, 'thumb');
  });

  await createExpoFileOps().compressControlledPhoto!(sourceUri, mainPath, thumbnailPath);

  expect(manipulate.mock.calls).toEqual([
    [sourceUri, { maxWidth: 2048, maxHeight: 2048 }],
    [main.ref, { maxWidth: 320, maxHeight: 320 }],
  ]);
  expect(saveImageRef.mock.calls).toEqual([[main.ref, { quality: 0.85 }], [thumb.ref, { quality: 0.8 }]]);
  expect(promoteJpeg.mock.calls).toEqual([['main', 'synthetic-photo.jpg'], ['thumb', 'synthetic-photo.thumb.jpg']]);
  expect(release.mock.calls).toEqual([['main'], ['thumb']]);
  for (const { ref, ctx } of [main, thumb]) {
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

