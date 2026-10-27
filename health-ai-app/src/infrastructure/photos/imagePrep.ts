import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { UPLOAD_JPEG_QUALITY, UPLOAD_MAX_EDGE_PX } from '../deepseek/config.ts';

export interface PreparedImage {
  base64: string;
  width: number;
  height: number;
}

/**
 * 上传前压缩：解码时限制最长边，重新编码为 JPEG。
 * 重新编码会生成不含原始 EXIF（含 GPS）的新文件；是否完全剥离需在真机上用导出文件核对。
 * 压缩结果只存在于缓存目录与内存，原图保留在私有目录。
 */
export async function prepareImageForUpload(fileUri: string): Promise<PreparedImage> {
  const ctx = ImageManipulator.manipulate(fileUri, {
    maxWidth: UPLOAD_MAX_EDGE_PX,
    maxHeight: UPLOAD_MAX_EDGE_PX,
  });
  const ref = await ctx.renderAsync();
  const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: UPLOAD_JPEG_QUALITY, base64: true });
  try {
    const tmp = new File(saved.uri);
    if (tmp.exists) tmp.delete();
  } catch {
    // 缓存清理失败不影响主流程，系统会回收缓存目录
  }
  if (!saved.base64) throw new Error('图片压缩未返回 base64');
  return { base64: saved.base64, width: saved.width, height: saved.height };
}
