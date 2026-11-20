import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { File } from 'expo-file-system';
import { ImageManipulator } from 'expo-image-manipulator';
import { Platform } from 'react-native';

import { getAndroidPhotoTemp, releaseAndroidPhoto } from '../../src/infrastructure/photos/androidPhotoTemp.ts';
import { createExpoFileOps } from '../../src/infrastructure/photos/expoFileOps.ts';
import { prepareImageForUpload } from '../../src/infrastructure/photos/imagePrep.ts';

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
  Platform.OS = 'android';
  manipulate.mockReset();
  saveImageRef.mockReset();
  promoteJpeg.mockReset();
  base64.mockReset();
  jest.mocked(File).mockImplementation((...paths) => {
    const name = String(paths.at(-1));
    return { exists: paths.length === 1, size: 100, uri: name, name, base64 } as unknown as jest.Mocked<File>;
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

test('重复准备识别图时维持上传尺寸和质量，每次释放临时 JPEG', async () => {
  image(1280, 960);
  image(1280, 960);
  saveImageRef.mockResolvedValueOnce(saved(1280, 960, 'first')).mockResolvedValueOnce(saved(1280, 960, 'second'));
  base64.mockResolvedValue('/9j/2Q==');
  for (let i = 0; i < 2; i++) {
    await expect(prepareImageForUpload('file:///private/saved.jpg')).resolves.toEqual({ width: 1280, height: 960, base64: '/9j/2Q==' });
  }
  expect(manipulate.mock.calls).toEqual(Array(2).fill(['file:///private/saved.jpg', { maxWidth: 1280, maxHeight: 1280 }]));
  expect(saveImageRef.mock.calls.map(([, options]) => options)).toEqual([{ quality: 0.7 }, { quality: 0.7 }]);
  expect(release.mock.calls).toEqual([['first'], ['second']]);
});

test('上传图读取失败时释放临时 JPEG 和原生引用', async () => {
  const frame = image(960, 1280);
  saveImageRef.mockResolvedValueOnce(saved(960, 1280, 'upload'));
  base64.mockRejectedValueOnce(new Error('read failed'));
  await expect(prepareImageForUpload('file:///private/saved.jpg')).rejects.toThrow('read failed');
  expect(release.mock.calls).toEqual([['upload']]);
  expect(frame.ref.release).toHaveBeenCalledTimes(1);
  expect(frame.ctx.release).toHaveBeenCalledTimes(1);
});

