import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { Directory, File } from 'expo-file-system';
import { Platform } from 'react-native';
import { photoTempModule } from '../../modules/photo-temp/index.ts';
import { deleteAsync, getInfoAsync, readDirectoryAsync } from 'expo-file-system/legacy';
import { createExpoFileOps } from '../../src/infrastructure/photos/expoFileOps.ts';

jest.mock('expo-crypto', () => {
  const crypto = jest.requireActual<typeof import('node:crypto')>('node:crypto');
  return {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    digest: async (_algorithm: string, input: Uint8Array) => Uint8Array.from(crypto.createHash('sha256').update(input).digest()).buffer,
    randomUUID: crypto.randomUUID,
  };
});

jest.mock('expo-file-system', () => ({
  Directory: jest.fn((...paths: unknown[]) => ({ uri: paths.map(p => typeof p === 'object' && p && 'uri' in p ? p.uri : p).join('/') })),
  File: jest.fn(), Paths: { document: { uri: 'file:///private/' }, cache: { uri: 'file:///cache' } },
}));
jest.mock('../../modules/photo-temp/index.ts', () => ({ photoTempModule: { listPhotoFiles: jest.fn(), recoverStaleSessions: jest.fn() } }));
jest.mock('expo-file-system/legacy', () => ({ deleteAsync: jest.fn(), getInfoAsync: jest.fn(), readDirectoryAsync: jest.fn() }));
jest.mock('expo-image-manipulator', () => ({ ImageManipulator: { manipulate: jest.fn() } }));

const nativeList = jest.mocked(photoTempModule!.listPhotoFiles!);
const originalPlatform = Platform.OS;
const info = jest.mocked(getInfoAsync);
const list = jest.mocked(readDirectoryAsync);
beforeEach(() => { photoTempModule!.listPhotoFiles = undefined; nativeList.mockReset(); info.mockReset(); list.mockReset(); jest.mocked(File).mockClear(); jest.mocked(Directory).mockClear(); });

afterEach(() => { Platform.OS = originalPlatform; });

function filesAt(root: string) {
  const dirs = new Map([[`${root}/photos`, ['space #%.jpg', 'tmp']], [`${root}/photos/tmp`, ['中文?.jpg']]]);
  list.mockImplementation(async uri => {
    const entries = dirs.get(uri);
    if (!entries) throw new Error('synthetic missing directory');
    return entries;
  });
  info.mockImplementation(async uri => ({ exists: true, uri, isDirectory: dirs.has(uri), size: 1, modificationTime: 0 }));
}

test('C7 原生适配器使用异步名称/类型 API，不为每个文件创建同步 File 共享对象', async () => {
  filesAt('file:///private');
  expect(await createExpoFileOps().listAllPhotos()).toEqual(['photos/space #%.jpg', 'photos/tmp/中文?.jpg']);
  expect(list).toHaveBeenCalledTimes(2);
  expect(info).toHaveBeenCalledTimes(4); // root + 两个文件 + tmp目录，共4次。
  expect(File).not.toHaveBeenCalled();
  expect(Directory).not.toHaveBeenCalled();
  expect(info).toHaveBeenCalledWith('file:///private/photos/space%20%23%25.jpg');
  expect(info).toHaveBeenCalledWith('file:///private/photos/tmp/%E4%B8%AD%E6%96%87%3F.jpg');
});

test('C7 账号照片扫描仍限于所选私有数据集，不回退到根照片目录', async () => {
  // mock Directory 保留原生 uri 语义（消除join产生的双斜线）。
  jest.mocked(Directory).mockImplementation((...parts) => ({ uri: parts.map(p => typeof p === 'object' && p && 'uri' in p ? p.uri : p)
    .map((p, i) => i === 0 ? String(p).replace(/\/$/, '') : p).join('/') }) as unknown as jest.Mocked<Directory>);
  filesAt('file:///private/datasets/account-0001');
  expect((await createExpoFileOps('datasets/account-0001').listAllPhotos()).length).toBe(2);
  expect(Directory).toHaveBeenCalledTimes(1);
  expect(File).not.toHaveBeenCalled();
  for (const [uri] of [...info.mock.calls, ...list.mock.calls]) expect(uri).toMatch(/^file:\/\/\/private\/datasets\/account-0001\/photos/);
});

test('C7 私有扫描失败向上抛出供下次启动重试，不返回伪造成功', async () => {
  info.mockResolvedValue({ exists: true, uri: 'file:///private/photos', isDirectory: true, size: 0, modificationTime: 0 });
  list.mockRejectedValue(new Error('synthetic listing failure'));
  await expect(createExpoFileOps().listAllPhotos()).rejects.toThrow('synthetic listing failure');
});


test('C7 当前Android一次原生批量枚举，仅限当前账号根目录，无逐文件JS桥接', async () => {
  Platform.OS = 'android'; photoTempModule!.listPhotoFiles = nativeList;
  nativeList.mockResolvedValue(['photos/a.jpg', 'photos/tmp/source.jpg']);
  expect(await createExpoFileOps('datasets/account-0001').listAllPhotos()).toEqual(['photos/a.jpg', 'photos/tmp/source.jpg']);
  expect(nativeList).toHaveBeenCalledTimes(1); expect(nativeList).toHaveBeenCalledWith('datasets/account-0001');
  expect(info).not.toHaveBeenCalled(); expect(list).not.toHaveBeenCalled(); expect(File).not.toHaveBeenCalled();
});

test('C7 原生完整扫描失败直接重试，不退回更宽根目录或伪造成功', async () => {
  Platform.OS = 'android'; photoTempModule!.listPhotoFiles = nativeList;
  nativeList.mockRejectedValue(new Error('synthetic native listing failure'));
  await expect(createExpoFileOps().listAllPhotos()).rejects.toThrow('synthetic native listing failure');
  expect(info).not.toHaveBeenCalled(); expect(list).not.toHaveBeenCalled();
});

test('C7 旧Android APK缺少可选批量接口时仍用完整异步回退，不要求强制升级', async () => {
  Platform.OS = 'android';
  filesAt('file:///private');
  expect((await createExpoFileOps().listAllPhotos()).length).toBe(2);
  expect(list).toHaveBeenCalledTimes(2); expect(info).toHaveBeenCalledTimes(4);
});

test('Android clears stale native photo sessions and propagates an incomplete cleanup', async () => {
  Platform.OS = 'android';
  const recover = jest.mocked(photoTempModule!.recoverStaleSessions);
  const stats = { sessionsScanned: 1, staleSessionsRemoved: 0, activeSessionsSkipped: 0,
    unknownEntriesSkipped: 0, partFilesRemoved: 0, completeFilesRemoved: 0, bytesRemoved: 0, failures: 1 };
  recover.mockResolvedValueOnce(stats).mockResolvedValueOnce({ ...stats, staleSessionsRemoved: 1, failures: 0 });
  const fileOps = createExpoFileOps();
  await expect(fileOps.clearTemporaryCache!()).rejects.toThrow('temporary_cache_cleanup_failed');
  await expect(fileOps.clearTemporaryCache!()).resolves.toBeUndefined();
  expect(recover).toHaveBeenCalledTimes(2);
});

test('iOS verifies its generated image directory was removed and accepts one already absent', async () => {
  Platform.OS = 'ios';
  const remaining = ['ImageManipulator', 'unrelated-cache'];
  const remove = jest.mocked(deleteAsync).mockResolvedValue(undefined);
  list.mockResolvedValueOnce(remaining).mockResolvedValueOnce(remaining)
    .mockResolvedValueOnce(remaining).mockResolvedValueOnce(['unrelated-cache'])
    .mockResolvedValueOnce(['unrelated-cache']);
  const fileOps = createExpoFileOps();
  await expect(fileOps.clearTemporaryCache!()).rejects.toThrow('temporary_cache_cleanup_failed');
  await expect(fileOps.clearTemporaryCache!()).resolves.toBeUndefined();
  await expect(fileOps.clearTemporaryCache!()).resolves.toBeUndefined();
  expect(remove.mock.calls).toEqual(Array(2).fill(['file:///cache/ImageManipulator', { idempotent: true }]));
  expect(list).toHaveBeenCalledWith('file:///cache');
});

test('SDK 58 验证写入等待异步原生写入，保护现有目标与独立摘要契约', async () => {
  const bytes = new Map<string, Uint8Array>();
  const dirs = new Set<string>();
  let failRename = false;
  const uriFor = (...parts: unknown[]) => parts.map(part => typeof part === 'object' && part && 'uri' in part
    ? String(part.uri).replace(/\/$/, '') : String(part)).join('/');
  jest.mocked(Directory).mockImplementation((...parts) => {
    const uri = uriFor(...parts);
    return { uri, get exists() { return dirs.has(uri); }, create: () => dirs.add(uri) } as unknown as jest.Mocked<Directory>;
  });
  jest.mocked(File).mockImplementation((...parts) => {
    let uri = uriFor(...parts);
    return {
      get uri() { return uri; },
      get exists() { return bytes.has(uri); },
      get size() { return bytes.get(uri)?.length ?? 0; },
      create() { bytes.set(uri, new Uint8Array()); },
      async write(value: Uint8Array | string, options?: { encoding?: string }) {
        await Promise.resolve();
        bytes.set(uri, typeof value === 'string' ? new Uint8Array(Buffer.from(value, options?.encoding === 'base64' ? 'base64' : 'utf8')) : value);
      },
      async bytes() { return bytes.get(uri); },
      async move(destination: File, opts?: { overwrite?: boolean }) {
        if (failRename || (bytes.has(destination.uri) && !opts?.overwrite)) throw new Error('synthetic native rename failed');
        bytes.set(destination.uri, bytes.get(uri)!);
        bytes.delete(uri);
        uri = destination.uri;
      },
      delete() { bytes.delete(uri); },
    } as unknown as jest.Mocked<File>;
  });
  const fs = createExpoFileOps();
  const data = new Uint8Array([1, 2, 3, 4]);
  const digest = '9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a';
  await fs.writeVerified!('bare.jpg', 'AQIDBA==', 4, digest);
  expect(dirs.size).toBe(0);
  expect(await fs.sha256('bare.jpg')).toBe(digest);
  await fs.writeVerified!('bare.jpg', data, 4, digest);
  await expect(fs.writeVerified!('bare.jpg', data, 4, digest.slice(0, 24))).rejects.toThrow('完整性');
  await expect(fs.writeVerified!('bare.jpg', data, 4, '0'.repeat(64))).rejects.toThrow('已存在');
  failRename = true;
  await expect(fs.writeVerifiedAsset!('recipe-covers/sample.webp', data, 4, digest.slice(0, 24))).rejects.toThrow('rename failed');
  expect([...bytes.keys()]).toEqual(['file:///private/bare.jpg']);
  expect(await fs.sha256('bare.jpg')).toBe(digest);
  failRename = false;
  await fs.writeVerifiedAsset!('recipe-covers/sample.webp', data, 4, digest.slice(0, 24));
  expect(bytes.size).toBe(2);
});
