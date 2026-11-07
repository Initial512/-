import { Platform } from 'react-native';
import { getAndroidPhotoTemp, releaseAndroidPhoto } from './androidPhotoTemp.ts';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat, type ImageResult } from 'expo-image-manipulator';

import { UPLOAD_JPEG_QUALITY, UPLOAD_MAX_EDGE_PX } from '../deepseek/config.ts';

export interface PreparedImage {
  base64: string;
  width: number;
  height: number;
}

/**
 * 解码时限制最长边，重新编码为 JPEG。结果写在缓存目录，由调用方移动或删除。
 * 原生上下文与图片引用用完立即释放：原生图片内存不等 JS GC，连续处理时峰值不叠加。
 */
export async function renderJpeg(fileUri: string, maxEdge: number, compress: number, base64 = false): Promise<ImageResult & {fileId?: string}> {
  const ctx = ImageManipulator.manipulate(fileUri, { maxWidth: maxEdge, maxHeight: maxEdge });
  let ref: Awaited<ReturnType<typeof ctx.renderAsync>> | null = null;
  try {
    ref = await ctx.renderAsync();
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
    return await ref.saveAsync({ format: SaveFormat.JPEG, compress, base64 });
  } finally {
    ref?.release();
    ctx.release();
  }
}

/**
 * 上传前压缩。
 * 重新编码会生成不含原始 EXIF（含 GPS）的新文件；是否完全剥离需在真机上用导出文件核对。
 * 压缩结果只存在于缓存目录与内存。
 */
export async function prepareImageForUpload(fileUri: string): Promise<PreparedImage> {
  const saved = await renderJpeg(fileUri, UPLOAD_MAX_EDGE_PX, UPLOAD_JPEG_QUALITY, true);
  if (saved.fileId) await releaseAndroidPhoto(saved.fileId);
  else try {
    const tmp = new File(saved.uri);
    if (tmp.exists) tmp.delete();
  } catch {
    // 缓存清理失败不影响主流程，系统会回收缓存目录
  }
  if (!saved.base64) throw new Error('图片压缩未返回 base64');
  return { base64: saved.base64, width: saved.width, height: saved.height };
}
