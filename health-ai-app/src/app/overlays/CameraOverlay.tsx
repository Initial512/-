import { Platform } from 'react-native';
import { getAndroidPhotoTemp, releaseAndroidPhoto } from '../../infrastructure/photos/androidPhotoTemp.ts';
import { MealCameraScreen, type CameraPhotoPort } from '../../features/meals/MealCameraScreen.tsx';
import type { usePhotoCapture } from '../usePhotoCapture.ts';

const cameraPhotos: CameraPhotoPort = {
  async capture(view, isActive) {
    const native = Platform.OS === 'android' ? await getAndroidPhotoTemp() : null;
    if (!isActive()) return;
    const capturedAtUtc = Date.now();
    if (!native) {
      const asset = await view.takePictureAsync({quality: 1, exif: false, shutterSound: false});
      return asset ? { ...asset, capturedAtUtc } : undefined;
    }

    const ref = await view.takePictureAsync({pictureRef: true, quality: 1, exif: false, shutterSound: false});
    if (!ref) return;
    try {
      if (isActive()) {
        const asset = await native.savePictureRef(ref, {quality: 1});
        return { ...asset, capturedAtUtc };
      }
    } finally {
      ref.release();
    }
  },
  release: asset => releaseAndroidPhoto(asset.fileId),
};

export function CameraOverlay({ photo }: {
  photo: ReturnType<typeof usePhotoCapture>;
}) {
  const { state: { cameraFrom, cameraPhoto, cameraStage, submitMsg }, actions: photoActions } = photo;
  return cameraFrom ? <MealCameraScreen cameraPhotos={cameraPhotos} uri={cameraPhoto} stage={cameraStage} message={submitMsg}
    onCapture={photoActions.capture} onLibrary={photoActions.pickFromCamera}
    onClose={photoActions.closeCamera} onReturnHome={photoActions.returnHomeFromRecognition} onCancelReview={photoActions.cancelReview}
    onRecognize={photoActions.recognize}
    onAiKey={photoActions.openAiKey} /> : null;
}
