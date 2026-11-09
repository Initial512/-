import { Platform } from 'react-native';
import { getAndroidPhotoTemp, releaseAndroidPhoto } from '../../infrastructure/photos/androidPhotoTemp.ts';
import { MealCameraScreen, type CameraPhotoPort } from '../../features/meals/MealCameraScreen.tsx';
import type { Detail, KeyState } from '../appTypes.ts';
import type { usePhotoCapture } from '../usePhotoCapture.ts';

const cameraPhotos: CameraPhotoPort = {
  async capture(view, isActive) {
    const native = Platform.OS === 'android' ? await getAndroidPhotoTemp() : null;
    if (!isActive()) return;
    const capturedAtUtc = Date.now();
    if (!native) {
      const asset = await view.takePictureAsync({quality: 1, exif: false});
      return asset ? { ...asset, capturedAtUtc } : undefined;
    }

    const ref = await view.takePictureAsync({pictureRef: true, quality: 1, exif: false});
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

export function CameraOverlay({ photo, keyState, detail }: {
  photo: ReturnType<typeof usePhotoCapture>;
  keyState: KeyState; detail?: Detail | null;
}) {
  const { state: { pending, resultMealId, retakeTo, cameraFrom, cameraPhoto, cameraSource, cameraStage, submitMsg }, actions: photoActions } = photo;
  return cameraFrom ? <MealCameraScreen cameraPhotos={cameraPhotos} backfilledAt={pending?.backfilledAt} retakeTo={retakeTo} appendMode={!!pending?.mealId} uri={cameraPhoto} stage={cameraStage} source={cameraSource}
    recognitionDetail={detail?.mealId === resultMealId ? detail : null} paused={!!keyState.pauseReason || keyState.kind !== 'verified'}
    hasKey={keyState.hasKey} verified={keyState.kind === 'verified' && !keyState.pauseReason} message={submitMsg}
    onCapture={photoActions.capture} onLibrary={photoActions.pickFromCamera}
    onClose={photoActions.closeCamera} onReturnHome={photoActions.returnHomeFromRecognition} onCancelReview={photoActions.cancelReview}
    onRecognize={photoActions.recognize} onSaveLocal={photoActions.saveLocal}
    onAiKey={photoActions.openAiKey} /> : null;
}
