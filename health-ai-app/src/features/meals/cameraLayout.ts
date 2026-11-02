export const CAMERA_SCAN_CAPTION_GAP = 24;

/** Size the live preview frame to the available phone width and height. */
export function getCameraFrameLayout(width: number, height: number) {
  return {
    size: Math.max(0, Math.min(280, width - 64, height * 0.38)),
    captionGap: CAMERA_SCAN_CAPTION_GAP,
  };
}
