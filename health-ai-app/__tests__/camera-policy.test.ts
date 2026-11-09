import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { sourceSection } from './helpers/sourceSection.ts';
import { cameraPermissionState, photoReviewMode } from '../src/features/meals/cameraPolicy.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { listActiveMeals } from '../src/infrastructure/persistence/mealRepository.ts';
import { makeEnv, TEST_KEY, writeFakePhoto } from './helpers/nodeAdapters.ts';

test('camera permission policy distinguishes initial, denied, permanent denied and granted', () => {
  assert.equal(cameraPermissionState(null), 'loading');
  assert.equal(cameraPermissionState({granted: false, canAskAgain: true}), 'request');
  assert.equal(cameraPermissionState({granted: false, canAskAgain: false}), 'settings');
  assert.equal(cameraPermissionState({granted: true, canAskAgain: false}), 'ready');
});

test('only a verified active Key allows the explicit cost-consent UI; unknown status stays local', () => {
  for (const verified of [true, false]) {
    assert.equal(photoReviewMode(false, verified), 'save_first');
    assert.equal(photoReviewMode(null, verified), 'local_only');
  }
  assert.equal(photoReviewMode(true, true), 'consent');
  assert.equal(photoReviewMode(true, false), 'local_only');
});

test('no-Key camera photo is durably saved once before the prompt, and adding a Key never grants consent', async () => {
  const env = await makeEnv();
  try {
    assert.equal(photoReviewMode(false, false), 'save_first');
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
    await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
    await runPendingJobs(env.deps);
    assert.equal(env.calls.length, 0, 'setting Key must still require per-photo consent');
    assert.equal((await listActiveMeals(env.deps.db))[0]!.job_state, 'queued');
  } finally {env.cleanup();}
});

test('production camera wiring saves locally before explicit consent and removes glass surfaces', () => {
  const read = (file: string) => readFileSync(new URL('../'+file, import.meta.url), 'utf8');
  const overlay = read('src/app/overlays/CameraOverlay.tsx');
  const capture = read('src/app/usePhotoCapture.ts');
  assert.match(capture, /const canRecognize = keyState\.hasKey === true && keyState\.kind === 'verified' && !keyState\.pauseReason/);
  assert.match(capture, /void save\(1, false, next, !canRecognize\)/);
  assert.doesNotMatch(capture, /save\(1, mode === 'consent'/);
  assert.match(capture, /if \(noKey && presentsResult\) setCameraStage\('saved_no_key'\)/);
  assert.match(overlay, /onRecognize=\{photoActions\.recognize\}/);
  assert.match(capture, /const recognize = useCallback\(\(\) => \{ void save\(1, true\)/);
  assert.match(capture, /recognizeWithConsent: recognize \? true : undefined/);
  assert.doesNotMatch(read('App.tsx'), /launchCameraAsync|PhotoDraftSheet/);
  assert.doesNotMatch(overlay, /launchCameraAsync|PhotoDraftSheet/);
  assert.doesNotMatch(capture, /launchCameraAsync|PhotoDraftSheet/);
  const camera = read('src/features/meals/MealCameraScreen.tsx');
  assert.match(camera, /CameraView/); assert.match(camera, /onMountError/); assert.match(camera, /onRequestClose=\{close\}/);
  assert.match(camera, /getPermission\(\)/); assert.match(camera, /cameraPhotos\.capture\(view,/);
  assert.match(overlay, /cameraPhotos=\{cameraPhotos\}/);
  assert.match(overlay, /takePictureAsync\(\{quality: 1, exif: false\}\)/);
  assert.match(overlay, /takePictureAsync\(\{pictureRef: true, quality: 1, exif: false\}\)/);
  assert.match(overlay, /native\.savePictureRef\(ref, \{quality: 1\}\)/);
  assert.match(overlay, /finally \{\s*ref\.release\(\);/);
  for (const file of ['src/ui/moonlight/Surface.tsx','src/ui/moonlight/theme.tsx','src/features/me/StaticScreens.tsx']) assert.doesNotMatch(read(file), /expo-blur|BlurView|canBlur|reducedGlass|setReducedGlass/);
  assert.doesNotMatch(read('src/features/dashboard/MoonlightHome.tsx'), /AI 未设置|减少透明效果/);
});

test('review sheet: consent or local-only save (unverified key), plus cancel; cancel returns to camera without saving', () => {
  const read = (file: string) => readFileSync(new URL('../'+file, import.meta.url), 'utf8');
  const camera = read('src/features/meals/MealCameraScreen.tsx');
  const review = sourceSection(camera, "{stage === 'review'", '<NoKeySheet', 'MealCameraScreen review sheet');
  assert.equal((review.match(/<PillButton/g) ?? []).length, 3);
  // 已验证时只有「同意并识别」；未验证 / 暂停时只给「只存本机」，不会发出请求。
  assert.match(review, /: onSaveLocal \? <PillButton variant="primary" label="只存本机" onPress=\{onSaveLocal\} \/> : null/);
  assert.match(review, /variant="primary" label=\{appendMode \? "保存照片" : "同意并识别"\} onPress=\{onRecognize\}/);
  assert.doesNotMatch(camera, /replaceMode|替换候选|新换的这张/);
  assert.match(review, /variant="text" label="取消" onPress=\{onCancelReview\}/);
  assert.doesNotMatch(review, /仅保存到本机/);
  assert.match(review, /当前 Key 未验证或识别已暂停；照片未发送。/);
  assert.match(review, /captureConsentNote\(\)/);
  assert.doesNotMatch(camera, /\bonRetake\b|\bonSave\b/);
  const overlay = read('src/app/overlays/CameraOverlay.tsx');
  const capture = read('src/app/usePhotoCapture.ts');
  assert.match(overlay, /onCancelReview=\{photoActions\.cancelReview\}/);
  assert.match(sourceSection(capture, '  const cancelReview =', '  const openAiKey =', 'capture review cancel'),
    /setPending\(null\); setCameraPhoto\(null\); setSubmitMsg\(null\); setCameraSource\('camera'\); setCameraStage\('capture'\);/);
});
