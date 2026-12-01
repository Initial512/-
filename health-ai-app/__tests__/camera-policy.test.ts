import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { cameraPermissionState } from '../src/features/meals/cameraPolicy.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { listActiveMeals } from '../src/infrastructure/persistence/mealRepository.ts';
import { makeEnv, writeFakePhoto } from './helpers/nodeAdapters.ts';

test('camera permission policy distinguishes initial, denied, permanent denied and granted', () => {
  assert.equal(cameraPermissionState(null), 'loading');
  assert.equal(cameraPermissionState({granted: false, canAskAgain: true}), 'request');
  assert.equal(cameraPermissionState({granted: false, canAskAgain: false}), 'settings');
  assert.equal(cameraPermissionState({granted: true, canAskAgain: false}), 'ready');
});

test('no-Key camera photo is durably saved once before the prompt, and signing in never grants consent', async () => {
  const env = await makeEnv();
  try {
    const input = {clientOpId: 'v11-camera', sourceUri: await writeFakePhoto(env.srcDir, 'camera.jpg'), captureSource: 'camera' as const, width: 12, height: 12, capturedAtUtc: null};
    const [saved, duplicate] = await Promise.all([submitPhoto(env.deps, input), submitPhoto(env.deps, input)]);
    assert.equal(saved.mealId, duplicate.mealId);
    const rows = await listActiveMeals(env.deps.db);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.photo_status, 'local_saved');
    assert.ok(await env.deps.files.exists(rows[0]!.relative_path));
    assert.equal(rows[0]!.consent_state, null);
    await runPendingJobs(env.deps);
    assert.equal(env.calls.length, 0);
    env.enableAi();
    await runPendingJobs(env.deps);
    assert.equal(env.calls.length, 0, 'sign-in must still require a manual recognition action');
    assert.equal((await listActiveMeals(env.deps.db))[0]!.job_state, 'queued');
  } finally {env.cleanup();}
});

test('production camera wiring saves locally before explicit consent and removes glass surfaces', () => {
  const read = (file: string) => readFileSync(new URL('../'+file, import.meta.url), 'utf8');
  const overlay = read('src/app/overlays/CameraOverlay.tsx');
  const capture = read('src/app/usePhotoCapture.ts');
  assert.match(capture, /void save\(1, next, confirmedAt\)/);
  assert.match(capture, /runQueue\(deps, 'manual', first.jobId\)/);
  assert.match(overlay, /onRecognize=\{photoActions\.recognize\}/);
  assert.doesNotMatch(read('App.tsx'), /launchCameraAsync|PhotoDraftSheet/);
  assert.doesNotMatch(overlay, /launchCameraAsync|PhotoDraftSheet/);
  assert.doesNotMatch(capture, /launchCameraAsync|PhotoDraftSheet/);
  const camera = read('src/features/meals/MealCameraScreen.tsx');
  assert.match(camera, /CameraView/); assert.match(camera, /onMountError/); assert.match(camera, /onRequestClose=\{close\}/);
  assert.match(camera, /getPermission\(\)/); assert.match(camera, /cameraPhotos\.capture\(view,/);
  assert.match(overlay, /cameraPhotos=\{cameraPhotos\}/);
  assert.match(overlay, /takePictureAsync\(\{quality: 1, exif: false, shutterSound: false\}\)/);
  assert.match(overlay, /takePictureAsync\(\{pictureRef: true, quality: 1, exif: false, shutterSound: false\}\)/);
  assert.match(overlay, /captureAndroidPhotoWithPreview\(\{/);
  assert.match(overlay, /savePictureRef: \(ref, options\) => native\.savePictureRef\(ref, options\)/);
  assert.match(overlay, /deriveCameraPreviewSpec\(size, PixelRatio\.get\(\)\)/);
  assert.match(capture, /setCameraPhoto\(next\.previewUri \?\? next\.input\.sourceUri\)/);
  assert.match(capture, /sourceUri: asset\.uri/);
  assert.match(read('src/infrastructure/photos/cameraPreview.ts'), /finally \{\s*ref\.release\(\);/);
  for (const file of ['src/ui/moonlight/Surface.tsx','src/ui/moonlight/theme.tsx','src/features/me/StaticScreens.tsx']) assert.doesNotMatch(read(file), /expo-blur|BlurView|canBlur|reducedGlass|setReducedGlass/);
  assert.doesNotMatch(read('src/features/dashboard/MoonlightHome.tsx'), /AI 未设置|减少透明效果/);
});
