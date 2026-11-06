import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sourceSection } from './helpers/sourceSection.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('source-section guards reject missing anchors and fail on in-memory forbidden-call mutations', () => {
  assert.throws(() => sourceSection('const save = () => {}', 'const pick', 'const save', 'pick'), /start anchor not found/);
  assert.throws(() => sourceSection('const pick = () => {}', 'const pick', 'const save', 'pick'), /end anchor not found/);
  assert.throws(() => sourceSection('const save = () => {}; const pick = () => {}', 'const pick', 'const save', 'pick'), /end anchor not found/);

  const mealRoute = read('src/app/screens/MealRoute.tsx');
  const pick = sourceSection(read('src/app/usePhotoCapture.ts'), '  const pick =', '  const capture =', 'pick reverse probe');
  const mutatedPick = pick.replace('const result = await selectPhotoSource', "runQueue(deps, 'submitted'); const result = await selectPhotoSource");
  assert.notEqual(mutatedPick, pick, 'reverse probe must inject into the real pick section');
  assert.throws(() => assert.doesNotMatch(mutatedPick, /submitPhoto\(|runQueue\(|authorizeJobs\(/));

  const callbacks = sourceSection(mealRoute, '    edit={today ? {', '    onComplete={async (slot) => {', 'edit reverse probe');
  const mutatedCallbacks = callbacks.replace('saveDate:', "runQueue(deps, 'submitted'); saveDate:");
  assert.notEqual(mutatedCallbacks, callbacks, 'reverse probe must inject into the real edit section');
  assert.throws(() => assert.doesNotMatch(mutatedCallbacks, /authorizeJobs|queueMealCorrection|runQueue|runPendingJobs|pop\(|dispatch\(/));

  const camera = read('src/features/meals/MealCameraScreen.tsx');
  const review = sourceSection(camera, "{stage === 'review'", '<NoKeySheet', 'review reverse probe');
  const mutatedReview = review.replace('onCancelReview}', 'onCancelReview}仅保存到本机');
  assert.notEqual(mutatedReview, review, 'reverse probe must inject into the real review section');
  assert.throws(() => assert.doesNotMatch(mutatedReview, /仅保存到本机/));
});
