import { MealCameraScreen } from '../../features/meals/MealCameraScreen.tsx';
import type { KeyState } from '../appTypes.ts';
import type { usePhotoCapture } from '../usePhotoCapture.ts';

export function CameraOverlay({ photo, keyState }: {
  photo: ReturnType<typeof usePhotoCapture>;
  keyState: KeyState;
}) {
  const { state: { pending, retakeTo, cameraFrom, cameraPhoto, cameraSource, cameraStage, submitMsg }, actions: photoActions } = photo;
  return cameraFrom ? <MealCameraScreen backfilledAt={pending?.backfilledAt} retakeTo={retakeTo} appendMode={!!pending?.mealId} uri={cameraPhoto} stage={cameraStage} source={cameraSource}
    hasKey={keyState.hasKey} verified={keyState.kind === 'verified' && !keyState.pauseReason} message={submitMsg}
    onCapture={photoActions.capture} onLibrary={photoActions.pickFromCamera}
    onClose={photoActions.closeCamera} onCancelReview={photoActions.cancelReview}
    onRecognize={photoActions.recognize} onSaveLocal={photoActions.saveLocal}
    onAiKey={photoActions.openAiKey} /> : null;
}
