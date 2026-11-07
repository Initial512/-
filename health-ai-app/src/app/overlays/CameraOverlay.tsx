import { Platform } from 'react-native';
import { getAndroidPhotoTemp, releaseAndroidPhoto } from '../../infrastructure/photos/androidPhotoTemp.ts';
import { MealCameraScreen, type CameraPhotoPort } from '../../features/meals/MealCameraScreen.tsx';
import type { KeyState } from '../appTypes.ts';
import type { usePhotoCapture } from '../usePhotoCapture.ts';

const cameraPhotos: CameraPhotoPort = {
  async capture(view, isActive) {
    if (Platform.OS !== 'android') return view.takePictureAsync({quality: 1, exif: false});

    const native = await getAndroidPhotoTemp();
    if (!isActive()) return;
    const ref = await view.takePictureAsync({pictureRef: true, quality: 1, exif: false});
    if (!ref) return;
    try {
      if (isActive()) return await native.savePictureRef(ref, {quality: 1});
    } finally {
      ref.release();
    }
  },
  release: asset => releaseAndroidPhoto(asset.fileId),
};

export function CameraOverlay({ photo, keyState }: {
  photo: ReturnType<typeof usePhotoCapture>;
  keyState: KeyState;
}) {
  const { state: { pending, retakeTo, cameraFrom, cameraPhoto, cameraSource, cameraStage, submitMsg }, actions: photoActions } = photo;
  return cameraFrom ? <MealCameraScreen cameraPhotos={cameraPhotos} backfilledAt={pending?.backfilledAt} retakeTo={retakeTo} appendMode={!!pending?.mealId} uri={cameraPhoto} stage={cameraStage} source={cameraSource}
    hasKey={keyState.hasKey} verified={keyState.kind === 'verified' && !keyState.pauseReason} message={submitMsg}
    onCapture={photoActions.capture} onLibrary={photoActions.pickFromCamera}
    onClose={photoActions.closeCamera} onCancelReview={photoActions.cancelReview}
    onRecognize={photoActions.recognize} onSaveLocal={photoActions.saveLocal}
    onAiKey={photoActions.openAiKey} /> : null;
}
