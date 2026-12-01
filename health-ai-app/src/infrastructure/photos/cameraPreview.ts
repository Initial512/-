import type { SharedRef } from 'expo-modules-core/types';
import type { PhotoTempSaveOptions, PhotoTempSaveResult } from '../../../modules/photo-temp/index.ts';

export const CAMERA_PREVIEW_DEFAULT_FRAME_DP = 280;
export const CAMERA_PREVIEW_MIN_SHORT_EDGE_PX = 256;
export const CAMERA_PREVIEW_MAX_SHORT_EDGE_PX = 1280;
export const CAMERA_PREVIEW_MAX_LONG_EDGE_PX = 1600;
export const CAMERA_PREVIEW_LONG_EDGE_MULTIPLIER = 1.8;
export const CAMERA_PREVIEW_JPEG_QUALITY = 0.8;

export type CameraPreviewSpec = {
  maxShortEdgePx: number;
  maxLongEdgePx: number;
  quality: number;
};

export type CapturedPhotoWithPreview = PhotoTempSaveResult & {
  /** UI 预览展示 URI：优先使用有界临时预览图，生成失败或原图已在上限内时回退原图 URI。 */
  displayUri: string;
  capturedAtUtc: number;
};

/**
 * 按取景框逻辑尺寸（dp）、屏幕像素密度与 `resizeMode="cover"` 裁切需求推导预览图尺寸上限：
 * - 短边对准取景框物理像素（不放大裁切，保持清晰）；
 * - 长边按 1.8× 比例并硬上限于 1600px，覆盖常见 4:3 / 16:9 传感器的同时限制超宽全景图内存。
 */
export function deriveCameraPreviewSpec(frameSizeDp: number, pixelRatio: number): CameraPreviewSpec {
  const safeFrameDp = Number.isFinite(frameSizeDp) && frameSizeDp > 0
    ? Math.min(frameSizeDp, CAMERA_PREVIEW_DEFAULT_FRAME_DP)
    : CAMERA_PREVIEW_DEFAULT_FRAME_DP;
  const safeDensity = Number.isFinite(pixelRatio) && pixelRatio > 0 ? pixelRatio : 3;
  const rawShort = Math.ceil(safeFrameDp * safeDensity);
  const maxShortEdgePx = Math.max(
    CAMERA_PREVIEW_MIN_SHORT_EDGE_PX,
    Math.min(CAMERA_PREVIEW_MAX_SHORT_EDGE_PX, rawShort),
  );
  const rawLong = Math.ceil(maxShortEdgePx * CAMERA_PREVIEW_LONG_EDGE_MULTIPLIER);
  const maxLongEdgePx = Math.max(maxShortEdgePx, Math.min(CAMERA_PREVIEW_MAX_LONG_EDGE_PX, rawLong));
  return {
    maxShortEdgePx,
    maxLongEdgePx,
    quality: CAMERA_PREVIEW_JPEG_QUALITY,
  };
}

/**
 * 与原生 `PhotoTempModels.computePreviewDimensions` 完全等价的尺寸推导：
 * 返回 null 表示原图已在上限内，无需生成额外预览文件或放大。
 */
export function computeBoundedPreviewDimensions(
  width: number,
  height: number,
  spec: Pick<CameraPreviewSpec, 'maxShortEdgePx' | 'maxLongEdgePx'>,
): { width: number; height: number } | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  if (!Number.isFinite(spec.maxShortEdgePx) || !Number.isFinite(spec.maxLongEdgePx)) return null;
  if (spec.maxShortEdgePx <= 0 || spec.maxLongEdgePx <= 0) return null;

  const shortEdge = Math.min(width, height);
  const longEdge = Math.max(width, height);
  const effectiveLongEdge = Math.max(spec.maxLongEdgePx, spec.maxShortEdgePx);
  const scale = Math.min(1, spec.maxShortEdgePx / shortEdge, effectiveLongEdge / longEdge);
  if (scale >= 1) return null;

  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));
  if (targetWidth >= width && targetHeight >= height) return null;
  return { width: targetWidth, height: targetHeight };
}

export function toPhotoTempPreviewOptions(spec: CameraPreviewSpec): PhotoTempSaveOptions {
  return {
    quality: 1,
    previewMaxShortEdge: spec.maxShortEdgePx,
    previewMaxLongEdge: spec.maxLongEdgePx,
    previewQuality: spec.quality,
  };
}

/**
 * 从现有 `PictureRef` 保存原图并派生有界临时预览图：
 * - 保存与识别始终使用 `asset.uri`（原图），UI 预览使用 `asset.displayUri`；
 * - 若保存期间页面失活/退出/重拍，自动释放新落盘的临时文件（含伴生预览文件）并释放原生 PictureRef。
 */
export async function captureAndroidPhotoWithPreview<TRef extends SharedRef<'image'> & { release: () => void }>(params: {
  takePictureRef: () => Promise<TRef | undefined>;
  savePictureRef: (ref: TRef, options: PhotoTempSaveOptions) => Promise<PhotoTempSaveResult>;
  releasePhoto: (fileId?: string) => Promise<void>;
  isActive: () => boolean;
  previewSpec: CameraPreviewSpec;
  now?: () => number;
}): Promise<CapturedPhotoWithPreview | undefined> {
  if (!params.isActive()) return undefined;
  const capturedAtUtc = (params.now ?? Date.now)();
  const ref = await params.takePictureRef();
  if (!ref) return undefined;
  let saved: PhotoTempSaveResult | undefined;
  try {
    if (!params.isActive()) return undefined;
    saved = await params.savePictureRef(ref, toPhotoTempPreviewOptions(params.previewSpec));
  } finally {
    ref.release();
  }
  if (!params.isActive()) {
    await params.releasePhoto(saved.fileId);
    return undefined;
  }
  return {
    ...saved,
    displayUri: saved.previewUri ?? saved.uri,
    capturedAtUtc,
  };
}

export type CameraPreviewState = {
  fileId?: string;
  originalUri: string;
  displayUri: string;
};

/**
 * 相机预览代次守卫：防止重拍、取消、退出或旧任务迟到回调造成 UI 串图或临时文件泄漏。
 */
export function createCameraPreviewGuard(releasePhoto: (fileId?: string) => Promise<void>) {
  let generation = 0;
  let closed = false;
  let active: CameraPreviewState | null = null;
  let savingFileId: string | undefined;

  const releaseIfNotSaving = async (fileId?: string) => {
    if (fileId && fileId !== savingFileId) {
      await releasePhoto(fileId);
    }
  };

  return {
    beginCapture(): number {
      closed = false;
      generation += 1;
      return generation;
    },
    isCurrent(token: number): boolean {
      return !closed && token === generation;
    },
    current(): CameraPreviewState | null {
      return active;
    },
    async accept(
      token: number,
      asset: Pick<PhotoTempSaveResult, 'uri' | 'fileId' | 'previewUri'>,
    ): Promise<boolean> {
      if (closed || token !== generation) {
        await releaseIfNotSaving(asset.fileId);
        return false;
      }
      const nextState: CameraPreviewState = {
        fileId: asset.fileId,
        originalUri: asset.uri,
        displayUri: asset.previewUri ?? asset.uri,
      };
      const previousFileId = active?.fileId;
      active = nextState;
      if (previousFileId && previousFileId !== asset.fileId) {
        await releaseIfNotSaving(previousFileId);
      }
      if (closed || token !== generation || active !== nextState) {
        if (active === nextState) {
          active = null;
          await releaseIfNotSaving(nextState.fileId);
        }
        return false;
      }
      return true;
    },
    markSaving(fileId?: string): void {
      savingFileId = fileId;
    },
    async finishSaving(fileId?: string): Promise<void> {
      if (savingFileId === fileId) savingFileId = undefined;
      if (fileId && active?.fileId !== fileId) {
        await releasePhoto(fileId);
      }
    },
    async retakeOrCancel(): Promise<void> {
      generation += 1;
      const previousFileId = active?.fileId;
      active = null;
      await releaseIfNotSaving(previousFileId);
    },
    async close(): Promise<void> {
      closed = true;
      generation += 1;
      const previousFileId = active?.fileId;
      active = null;
      await releaseIfNotSaving(previousFileId);
    },
  };
}
