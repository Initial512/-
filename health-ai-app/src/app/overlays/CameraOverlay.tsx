import { Dimensions, PixelRatio, Platform } from 'react-native';
import { getAndroidPhotoTemp, releaseAndroidPhoto } from '../../infrastructure/photos/androidPhotoTemp.ts';
import { captureAndroidPhotoWithPreview, deriveCameraPreviewSpec } from '../../infrastructure/photos/cameraPreview.ts';
import { getCameraFrameLayout } from '../../features/meals/cameraLayout.ts';
import { MealCameraScreen, type CameraPhotoPort } from '../../features/meals/MealCameraScreen.tsx';
import type { usePhotoCapture } from '../usePhotoCapture.ts';

const cameraPhotos: CameraPhotoPort = {
  async capture(view, isActive) {
    const native = Platform.OS === 'android' ? await getAndroidPhotoTemp() : null;
    if (!isActive()) return;
    if (!native) {
      const capturedAtUtc = Date.now();
      const asset = await view.takePictureAsync({quality: 1, exif: false, shutterSound: false});
      return asset ? { ...asset, capturedAtUtc } : undefined;
    }

    const { width, height } = Dimensions.get('window');
    const { size } = getCameraFrameLayout(width, height);
    return captureAndroidPhotoWithPreview({
      takePictureRef: () => view.takePictureAsync({pictureRef: true, quality: 1, exif: false, shutterSound: false}),
      savePictureRef: (ref, options) => native.savePictureRef(ref, options),
      releasePhoto: releaseAndroidPhoto,
      isActive,
      previewSpec: deriveCameraPreviewSpec(size, PixelRatio.get()),
    });
  },
  release: asset => releaseAndroidPhoto(asset.fileId),
};

export function CameraOverlay({ photo }: {
  photo: ReturnType<typeof usePhotoCapture>;
}) {
  const { state: { cameraFrom, cameraPhoto, cameraStage, submitMsg, pending }, actions: photoActions } = photo;
  return cameraFrom ? <MealCameraScreen cameraPhotos={cameraPhotos} uri={cameraPhoto} fallbackUri={pending?.input.sourceUri ?? null} stage={cameraStage} message={submitMsg}
    onCapture={photoActions.capture} onLibrary={photoActions.pickFromCamera}
    onClose={photoActions.closeCamera} onReturnHome={photoActions.returnHomeFromRecognition} onCancelReview={photoActions.cancelReview}
    onRecognize={photoActions.recognize} /> : null;
}
