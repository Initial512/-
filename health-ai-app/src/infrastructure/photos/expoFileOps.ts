import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';

import { PHOTO_DIR, PHOTO_TMP_DIR, STORED_JPEG_QUALITY, STORED_MAX_EDGE_PX, THUMB_JPEG_QUALITY, THUMB_MAX_EDGE_PX, type FileOps } from './photoStore.ts';
import { renderJpeg } from './imagePrep.ts';
import { toHex } from './hex.ts';

function resolve(relativePath: string): File {
  if (relativePath.includes('..')) throw new Error('非法路径');
  return new File(Paths.document, ...relativePath.split('/'));
}

function ensureDir(relativeDir: string): void {
  const dir = new Directory(Paths.document, ...relativeDir.split('/'));
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
}

/** 基于 expo-file-system（SDK 58 面向对象 API）的私有目录文件操作 */
export const expoFileOps: FileOps = {
  async copyIn(sourceUri, relativePath) {
    ensureDir(PHOTO_TMP_DIR);
    const dest = resolve(relativePath);
    if (dest.exists) dest.delete();
    // SDK 58 文档中 copy/move 标注为返回 Promise（另有 *Sync 版本）；统一 await，兼容同步实现
    await new File(sourceUri).copy(dest);
  },
  async move(fromRelative, toRelative) {
    ensureDir(PHOTO_DIR);
    const dest = resolve(toRelative);
    if (dest.exists) throw new Error('目标照片已存在');
    await resolve(fromRelative).move(dest);
  },
  async exists(relativePath) {
    return resolve(relativePath).exists;
  },
  async size(relativePath) {
    return resolve(relativePath).size;
  },
  async sha256(relativePath) {
    const bytes = await resolve(relativePath).bytes();
    return toHex(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes));
  },
  async compressPhoto(fromRelative, mainRelative, thumbRelative) {
    ensureDir(PHOTO_DIR);
    const main = resolve(mainRelative);
    const thumb = resolve(thumbRelative);
    if (main.exists || thumb.exists) throw new Error('目标照片已存在');
    const source = resolve(fromRelative).uri;
    const outputs: File[] = [];
    try {
      const big = await renderJpeg(source, STORED_MAX_EDGE_PX, STORED_JPEG_QUALITY);
      outputs.push(new File(big.uri));
      // 缩略图从压好的主图再缩：解码 2048 比解码原图省内存。
      const small = await renderJpeg(big.uri, THUMB_MAX_EDGE_PX, THUMB_JPEG_QUALITY);
      outputs.push(new File(small.uri));
      await outputs[0]!.move(main);
      await outputs[1]!.move(thumb);
    } catch (e) {
      for (const f of [...outputs, main, thumb]) { try { if (f.exists) f.delete(); } catch { /* 孤儿扫描兜底 */ } }
      throw e;
    }
  },
  async remove(relativePath) {
    const f = resolve(relativePath);
    if (f.exists) f.delete();
  },
  async listPhotos() {
    const dir = new Directory(Paths.document, PHOTO_DIR);
    if (!dir.exists) return [];
    return dir
      .list()
      .filter((e): e is File => e instanceof File)
      .map((f) => `${PHOTO_DIR}/${f.name}`);
  },
  async listAllPhotos() {
    const walk = (dir: Directory, prefix: string): string[] => !dir.exists ? [] : dir.list().flatMap(entry =>
      entry instanceof Directory ? walk(entry, `${prefix}/${entry.name}`) : [`${prefix}/${entry.name}`]);
    return walk(new Directory(Paths.document, PHOTO_DIR), PHOTO_DIR);
  },
  toUri(relativePath) {
    return resolve(relativePath).uri;
  },
};
