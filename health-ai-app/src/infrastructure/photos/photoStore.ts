/**
 * 照片落盘：先写临时文件 → 校验 → 原子改名到正式路径，之后才允许写数据库引用（TDD §4.2）。
 * 文件系统操作抽象为 FileOps，App 内由 expo-file-system 实现，单测用 Node fs 实现。
 */

export interface FileOps {
  /** 把外部 uri（相册/相机缓存）复制到私有目录相对路径 */
  copyIn(sourceUri: string, relativePath: string): Promise<void>;
  move(fromRelative: string, toRelative: string): Promise<void>;
  exists(relativePath: string): Promise<boolean>;
  size(relativePath: string): Promise<number>;
  sha256(relativePath: string): Promise<string>;
  remove(relativePath: string): Promise<void>;
  /** 列出 photos/ 目录下的正式文件相对路径（不含 tmp） */
  listPhotos(): Promise<string[]>;
  /** Recursively enumerate every file, including photos/tmp/. Used only for full cleanup. */
  listAllPhotos(): Promise<string[]>;
  /** 返回 App 内可显示的 uri */
  toUri(relativePath: string): string;
}

export const PHOTO_DIR = 'photos';
export const PHOTO_TMP_DIR = 'photos/tmp';
export const MAX_SOURCE_PHOTO_BYTES = 40 * 1024 * 1024;

const SAFE_ID = /^[A-Za-z0-9-]{8,64}$/;

export function photoRelativePath(photoId: string): string {
  if (!SAFE_ID.test(photoId)) throw new Error('photoId 不合法');
  return `${PHOTO_DIR}/${photoId}.jpg`;
}

export interface PersistedPhoto {
  relativePath: string;
  sha256: string;
  byteSize: number;
}

export async function persistPhoto(fs: FileOps, sourceUri: string, photoId: string): Promise<PersistedPhoto> {
  const finalPath = photoRelativePath(photoId);
  const tmpPath = `${PHOTO_TMP_DIR}/${photoId}.jpg`;
  await fs.copyIn(sourceUri, tmpPath);
  try {
    const byteSize = await fs.size(tmpPath);
    if (byteSize <= 0) throw new Error('照片文件为空');
    if (byteSize > MAX_SOURCE_PHOTO_BYTES) throw new Error('照片文件过大');
    const sha256 = await fs.sha256(tmpPath);
    await fs.move(tmpPath, finalPath);
    return { relativePath: finalPath, sha256, byteSize };
  } catch (e) {
    await fs.remove(tmpPath).catch(() => undefined);
    throw e;
  }
}

/** 孤儿文件：磁盘上存在但数据库未引用（例如落盘后、事务前进程被杀） */
export async function findOrphanPhotos(fs: FileOps, referenced: readonly string[]): Promise<string[]> {
  const ref = new Set(referenced);
  const onDisk = await fs.listPhotos();
  return onDisk.filter((p) => !ref.has(p));
}
