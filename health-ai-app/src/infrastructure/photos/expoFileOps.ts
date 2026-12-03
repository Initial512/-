import { Platform } from 'react-native';
import { photoTempModule } from '../../../modules/photo-temp/index.ts';
import { androidPhotoCacheBytes, clearAndroidPhotoCache, getAndroidPhotoTemp, releaseAndroidPhoto } from './androidPhotoTemp.ts';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { deleteAsync, readDirectoryAsync, getInfoAsync } from 'expo-file-system/legacy';
import { listPhotoTree } from './photoTree.ts';

import { MAX_SOURCE_PHOTO_BYTES, PHOTO_DIR, PHOTO_TMP_DIR, STORED_JPEG_QUALITY, STORED_MAX_EDGE_PX, THUMB_JPEG_QUALITY, THUMB_MAX_EDGE_PX, type FileOps } from './photoStore.ts';
import { prepareRenderedImageForUpload, renderJpeg, saveJpeg, withRenderedImage } from './imagePrep.ts';
import { cachePreparedImage, preparedImageFence } from './preparedImageCache.ts';
import { toHex } from './hex.ts';
import { thumbRelativePath } from '../../domain/photos/photoPaths.ts';

export function createExpoFileOps(root = ""): FileOps {
if (root && !/^datasets\/[A-Za-z0-9-]{8,64}$/.test(root)) throw new Error("数据集路径无效");
const base = () => root ? new Directory(Paths.document, root) : Paths.document;
function resolve(relativePath: string): File {
  const parts = relativePath.split('/');
  if (parts.some(part => !part || /[\\\u0000]/.test(part) || /%(?:2e|2f|5c|00)/i.test(part) || part === '.' || part === '..')) throw new Error('非法路径');
  return new File(base(), ...parts);
}

function ensureDir(relativeDir: string): void {
  const dir = new Directory(base(), ...relativeDir.split('/'));
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
}

async function compressPhoto(sourceUri: string, mainRelative: string, thumbRelative: string): Promise<void> {
  const source = new File(sourceUri);
  if (!source.exists || source.size <= 0) throw new Error('照片文件为空');
  if (source.size > MAX_SOURCE_PHOTO_BYTES) throw new Error('照片文件过大');
  ensureDir(PHOTO_DIR);
  const main = resolve(mainRelative);
  const thumb = resolve(thumbRelative);
  if (main.exists || thumb.exists) throw new Error('目标照片已存在');

  const outputs: Awaited<ReturnType<typeof renderJpeg>>[] = [];
  const published: File[] = [];
  let upload: Awaited<ReturnType<typeof prepareRenderedImageForUpload>> | undefined;
  const uploadFence = preparedImageFence();
  try {
    if (Platform.OS === 'android') {
      await withRenderedImage(source.uri, STORED_MAX_EDGE_PX, async ref => {
        outputs.push(await saveJpeg(ref, STORED_JPEG_QUALITY));
        // 从同一张有界位图生成缩略图和上传图，省去重新读取并解码主图 JPEG。
        outputs.push(await renderJpeg(ref, THUMB_MAX_EDGE_PX, THUMB_JPEG_QUALITY));
        try { upload = await prepareRenderedImageForUpload(ref); }
        catch { /* 识别队列仍会按原路径从已落盘主图重建。 */ }
      });
    } else {
      const big = await renderJpeg(source.uri, STORED_MAX_EDGE_PX, STORED_JPEG_QUALITY);
      outputs.push(big);
      outputs.push(await renderJpeg(big.uri, THUMB_MAX_EDGE_PX, THUMB_JPEG_QUALITY));
    }
    for (const [index, dest] of [main, thumb].entries()) {
      const output = outputs[index]!;
      if (output.fileId && !root) {
        const native = await getAndroidPhotoTemp();
        await native.promoteJpeg(output.fileId, dest.name);
      } else {
        if (root) await new File(output.uri).copy(dest);
        else await new File(output.uri).move(dest);
      }
      published.push(dest);
    }
    // 只有主图和缩略图都发布成功后才可被识别队列命中。
    if (upload) cachePreparedImage(main.uri, upload, uploadFence);
  } catch (error) {
    for (const file of published) {
      try { if (file.exists) file.delete(); } catch { /* Startup orphan scan retries. */ }
    }
    throw error;
  } finally {
    for (const output of outputs) {
      if (output.fileId) await releaseAndroidPhoto(output.fileId);
      else {
        try { const file = new File(output.uri); if (file.exists) file.delete(); } catch { /* Cache cleanup. */ }
      }
    }
  }
}

async function writeVerified(path: string, data: Uint8Array | string, size: number, expected: string, revision = false): Promise<void> {
  if (!(revision ? /^[a-f0-9]{24}$/ : /^[a-f0-9]{64}$/).test(expected) || !Number.isSafeInteger(size) || size <= 0) {
    throw new Error('文件完整性校验参数无效');
  }
  const target = resolve(path);
  const slash = path.lastIndexOf('/');
  if (slash > 0) ensureDir(path.slice(0, slash));
  async function matches(file: File) {
    if (!file.exists || file.size !== size) return false;
    const hash = toHex(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, await file.bytes()));
    return revision ? hash.slice(0, 24) === expected : hash === expected;
  }
  if (target.exists) {
    if (await matches(target)) return;
    throw new Error('目标文件已存在');
  }
  const temp = resolve(`${path}.${Crypto.randomUUID()}.part`);
  const temporaryUri = temp.uri;
  try {
    temp.create();
    await temp.write(data, typeof data === 'string' ? { encoding: 'base64' } : undefined);
    if (!await matches(temp)) throw new Error('文件完整性校验失败');
    try { await temp.move(target, { overwrite: false }); }
    catch (error) {
      if (!await matches(target)) throw error;
    }
  } finally {
    const remaining = new File(temporaryUri);
    if (remaining.exists) remaining.delete();
  }
}

async function rebuildThumbnail(path: string) {
  const thumb = resolve(thumbRelativePath(path));
  if (thumb.uri === resolve(path).uri || thumb.exists) return;
  const saved = await renderJpeg(resolve(path).uri, THUMB_MAX_EDGE_PX, THUMB_JPEG_QUALITY);
  try {
    await new File(saved.uri).copy(thumb, { overwrite: false });
  } catch (error) {
    if (!thumb.exists) throw error;
  } finally {
    if (saved.fileId) await releaseAndroidPhoto(saved.fileId);
    else {
      const staging = new File(saved.uri);
      if (staging.exists) staging.delete();
    }
  }
}

/** 基于 expo-file-system（SDK 58 面向对象 API）的私有目录文件操作 */
return {
  async clearTemporaryCache() {
    if (Platform.OS === 'android') return clearAndroidPhotoCache();
    if (Platform.OS !== 'ios') return;
    // Expo saves these generated intermediates to its own cache directory.
    const cache = Paths.cache.uri;
    const generatedImages = 'ImageManipulator';
    if (!(await readDirectoryAsync(cache)).includes(generatedImages)) return;
    await deleteAsync(new Directory(cache, generatedImages).uri, { idempotent: true });
    if ((await readDirectoryAsync(cache)).includes(generatedImages)) throw new Error('temporary_cache_cleanup_failed');
  },
  temporaryCacheBytes: androidPhotoCacheBytes,
  async listCacheFiles(directory) {
    const dir = new Directory(base(), directory);
    return dir.exists ? dir.list().filter((entry): entry is File => entry instanceof File)
      .map(entry => `${directory}/${entry.name}`) : [];
  },
  async readBase64(path) { return resolve(path).base64(); },
  writeVerified,
  writeVerifiedAsset: (path, data, size, revision) => writeVerified(path, data, size, revision, true),
  rebuildThumbnail,
  async copyIn(sourceUri, relativePath) {
    ensureDir(PHOTO_TMP_DIR);
    const dest = resolve(relativePath);
    if (dest.exists) dest.delete();
    // SDK 58 文档中 copy/move 标注为返回 Promise（另有 *Sync 版本）；统一 await，兼容同步实现
    await new File(sourceUri).copy(dest);
  },
  async exists(relativePath) {
    return resolve(relativePath).exists;
  },
  async size(relativePath) {
    return resolve(relativePath).size;
  },
  async sha256(relativePath) {
    // persistPhoto 只对压缩后的主图调用；这里仍是整文件接口，但输入已从最多 40MB 降到约 1MB。
    const bytes = await resolve(relativePath).bytes();
    return toHex(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes));
  },
  async compressPhoto(fromRelative, mainRelative, thumbRelative) {
    await compressPhoto(resolve(fromRelative).uri, mainRelative, thumbRelative);
  },
  compressControlledPhoto: Platform.OS === 'android' ? compressPhoto : undefined,
  async remove(relativePath) {
    const f = resolve(relativePath);
    if (f.exists) f.delete();
  },
  async listPhotos() {
    const dir = new Directory(base(), PHOTO_DIR);
    if (!dir.exists) return [];
    return dir
      .list()
      .filter((e): e is File => e instanceof File)
      .map((f) => `${PHOTO_DIR}/${f.name}`);
  },
  async listAllPhotos() {
    if (__DEV__ && process.env.EXPO_OS === "web") return [];

    // Current Android batches a complete read-only traversal on the native worker queue.
    // Older APKs/iOS keep the same recursive scope via bounded async fallback, never a sync walk.
    if (Platform.OS === 'android' && photoTempModule?.listPhotoFiles) return photoTempModule.listPhotoFiles(root);
    // legacy 命名空间在 SDK 58 中仍为公开异步 API。使用名称数组，避免 Directory.list()
    // 为每张历史照片同步创建/验证原生 File 共享对象；正式路径、递归范围和引用检查不变。
    const baseUri = base().uri.replace(/\/$/, '');
    const uri = (relative: string) => `${baseUri}/${relative.split('/').map(encodeURIComponent).join('/')}`;
    return listPhotoTree({
      list: relative => readDirectoryAsync(uri(relative)),
      info: async relative => {
        const info = await getInfoAsync(uri(relative));
        return { exists: info.exists, isDirectory: info.exists && info.isDirectory };
      },
    });
  },
  toUri(relativePath) {
    return resolve(relativePath).uri;
  },
};

}
export const expoFileOps = createExpoFileOps();
