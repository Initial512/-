import { Platform } from 'react-native';
import { getAndroidPhotoTemp, releaseAndroidPhoto } from './androidPhotoTemp.ts';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat, type ImageRef, type ImageResult } from 'expo-image-manipulator';

import { UPLOAD_JPEG_QUALITY, UPLOAD_MAX_EDGE_PX } from '../deepseek/config.ts';
import {
  cachedPreparedImage, cachePreparedImage, preparedImageFence,
  clearPreparedImageCache as clearCachedPreparedImages,
  invalidatePreparedImage as invalidateCachedPreparedImage,
} from './preparedImageCache.ts';


export interface PreparedImage {
  base64: string;
  sha256: string;
  width: number;
  height: number;
}

const inflight = new Map<string, { work: Promise<PreparedImage>; fence: ReturnType<typeof preparedImageFence> }>();

/** 在消费端完成前保留位图，随后释放原生上下文与引用。 */
export async function withRenderedImage<T>(source: string | ImageRef, maxEdge: number, consume: (ref: ImageRef) => Promise<T>): Promise<T> {
  const ctx = ImageManipulator.manipulate(source, { maxWidth: maxEdge, maxHeight: maxEdge });
  let ref: ImageRef | undefined;
  try {
    ref = await ctx.renderAsync();
    return await consume(ref);
  } finally {
    ref?.release();
    ctx.release();
  }
}

/** 将已渲染的位图保存到缓存目录，由调用方移动或删除。 */
export async function saveJpeg(ref: ImageRef, compress: number, base64 = false): Promise<ImageResult & {fileId?: string}> {
  if (Platform.OS === 'android') {
    const native = await getAndroidPhotoTemp();
    const saved = await native.saveImageRef(ref, {quality: compress});
    try {
      return { ...saved, base64: base64 ? await new File(saved.uri).base64() : undefined };
    } catch (error) {
      await releaseAndroidPhoto(saved.fileId);
      throw error;
    }
  }
  return ref.saveAsync({ format: SaveFormat.JPEG, compress, base64 });
}

/** 生成限宽 JPEG，完成保存后释放原生位图。 */
export function renderJpeg(source: string | ImageRef, maxEdge: number, compress: number, base64 = false): Promise<ImageResult & {fileId?: string}> {
  return withRenderedImage(source, maxEdge, ref => saveJpeg(ref, compress, base64));
}

/**
 * 上传前压缩。
 * 重新编码会生成不含原始 EXIF（含 GPS）的新文件；是否完全剥离需在真机上用导出文件核对。
 * 压缩结果只存在于缓存目录与内存。
 */
export async function prepareImageForUpload(fileUri: string): Promise<PreparedImage> {
  const cached = cachedPreparedImage(fileUri);
  if (cached) return cached;
  const pending = inflight.get(fileUri);
  if (pending) return pending.work;
  const fence = preparedImageFence();
  const work = renderAndCacheImage(fileUri, fence);
  inflight.set(fileUri, { work, fence });
  return consumeImage(fileUri, work);
}

export function invalidatePreparedImage(fileUri: string): void {
  const pending = inflight.get(fileUri);
  if (pending) pending.fence.invalidated = true;
  invalidateCachedPreparedImage(fileUri);
}

export function clearPreparedImageCache(): void {
  for (const pending of inflight.values()) pending.fence.invalidated = true;
  clearCachedPreparedImages();
}

async function consumeImage(fileUri: string, work: Promise<PreparedImage>): Promise<PreparedImage> {
  try { return await work; }
  finally { if (inflight.get(fileUri)?.work === work) inflight.delete(fileUri); }
}

async function renderAndCacheImage(fileUri: string, fence: ReturnType<typeof preparedImageFence>): Promise<PreparedImage> {
  const saved = await renderJpeg(fileUri, UPLOAD_MAX_EDGE_PX, UPLOAD_JPEG_QUALITY, true);
  try {
    if (!saved.base64) throw new Error('图片压缩未返回 base64');
    const sha256 = await new File(saved.uri).digest('SHA-256');
    const prepared = { base64: saved.base64, sha256, width: saved.width, height: saved.height };
    cachePreparedImage(fileUri, prepared, fence);
    return prepared;
  } finally {
    if (saved.fileId) await releaseAndroidPhoto(saved.fileId);
    else try {
      const tmp = new File(saved.uri);
      if (tmp.exists) tmp.delete();
    } catch {
      // 缓存清理失败不影响主流程，系统会回收缓存目录
    }
  }
}
