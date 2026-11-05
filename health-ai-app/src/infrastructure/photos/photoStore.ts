/**
 * 照片落盘：先写临时文件 → 校验 → 原子改名到正式路径，之后才允许写数据库引用（TDD §4.2）。
 * 文件系统操作抽象为 FileOps，App 内由 expo-file-system 实现，单测用 Node fs 实现。
 */

export interface FileOps {
  /** 把外部 uri（相册/相机缓存）复制到私有目录相对路径 */
  copyIn(sourceUri: string, relativePath: string): Promise<void>;
  exists(relativePath: string): Promise<boolean>;
  size(relativePath: string): Promise<number>;
  sha256(relativePath: string): Promise<string>;
  /**
   * 把原图压成两份 JPEG：主图（长边 ≤ STORED_MAX_EDGE_PX）和列表缩略图（长边 ≤ THUMB_MAX_EDGE_PX）。
   * 两份都写完才返回；失败时不留下半成品。
   */
  compressPhoto(fromRelative: string, mainRelative: string, thumbRelative: string): Promise<void>;
  remove(relativePath: string): Promise<void>;
  /** 列出 photos/ 目录下的正式文件相对路径（不含 tmp） */
  listPhotos(): Promise<string[]>;
  /** Recursively enumerate every file, including photos/tmp/. Used for full cleanup and orphan recovery. */
  listAllPhotos(): Promise<string[]>;
  /** 返回 App 内可显示的 uri */
  toUri(relativePath: string): string;
}

export const PHOTO_DIR = 'photos';
export const PHOTO_TMP_DIR = 'photos/tmp';
export const MAX_SOURCE_PHOTO_BYTES = 40 * 1024 * 1024;
/** 落盘主图长边。AI 上传只需 1280，2048 留给详情页与「查看完整照片」。 */
export const STORED_MAX_EDGE_PX = 2048;
export const STORED_JPEG_QUALITY = 0.85;
/** 列表缩略图长边：首页 / 饮食页 56–60dp，3x 屏约 180px，裁成方形后仍清晰。 */
export const THUMB_MAX_EDGE_PX = 320;
export const THUMB_JPEG_QUALITY = 0.8;

const SAFE_ID = /^[A-Za-z0-9-]{8,64}$/;

export function photoRelativePath(photoId: string): string {
  if (!SAFE_ID.test(photoId)) throw new Error('photoId 不合法');
  return `${PHOTO_DIR}/${photoId}.jpg`;
}

/** 缩略图与主图同目录：photos/<id>.jpg → photos/<id>.thumb.jpg。旧版本照片没有缩略图，界面回退到主图。 */
export function thumbRelativePath(relativePath: string): string {
  return relativePath.replace(/\.jpg$/, '.thumb.jpg');
}

/** 删除一张照片的主图与缩略图；缩略图不存在不算失败。 */
export async function removePhotoFiles(fs: FileOps, relativePath: string): Promise<void> {
  await Promise.all([fs.remove(relativePath), fs.remove(thumbRelativePath(relativePath)).catch(() => undefined)]);
}

export interface PersistedPhoto {
  relativePath: string;
  sha256: string;
  byteSize: number;
}

/**
 * 原图只作临时文件：复制进 tmp → 校验大小 → 压成主图 + 缩略图
 * → 对落盘主图算 sha256 → 删除原图。byteSize 记录落盘主图的大小。
 * 摘要放在压缩之后，避免把最大 40MB 的原图整份读入 JS 内存。
 */
export async function persistPhoto(fs: FileOps, sourceUri: string, photoId: string): Promise<PersistedPhoto> {
  const finalPath = photoRelativePath(photoId);
  const thumbPath = thumbRelativePath(finalPath);
  const tmpPath = `${PHOTO_TMP_DIR}/${photoId}.jpg`;
  await fs.copyIn(sourceUri, tmpPath);
  // 只清理本次写出的文件：目标已存在时 compressPhoto 会拒绝，不能误删别人的照片。
  let written = false;
  try {
    const sourceSize = await fs.size(tmpPath);
    if (sourceSize <= 0) throw new Error('照片文件为空');
    if (sourceSize > MAX_SOURCE_PHOTO_BYTES) throw new Error('照片文件过大');
    await fs.compressPhoto(tmpPath, finalPath, thumbPath);
    written = true;
    const byteSize = await fs.size(finalPath);
    if (byteSize <= 0) throw new Error('照片压缩失败');
    const sha256 = await fs.sha256(finalPath);
    return { relativePath: finalPath, sha256, byteSize };
  } catch (e) {
    if (written) await Promise.all([finalPath, thumbPath].map(p => fs.remove(p).catch(() => undefined)));
    throw e;
  } finally {
    await fs.remove(tmpPath).catch(() => undefined);
  }
}

/** 孤儿文件：磁盘上存在但数据库未引用（含 photos/tmp 下崩溃残留的原图） */
export async function findOrphanPhotos(fs: FileOps, referenced: readonly string[]): Promise<string[]> {
  const ref = new Set(referenced.flatMap((p) => [p, thumbRelativePath(p)]));
  // 启动扫描必须递归覆盖 photos/tmp，否则复制后、压缩前被杀会留下永远无人回收的原图。
  const onDisk = await fs.listAllPhotos();
  return onDisk.filter((p) => !ref.has(p));
}
