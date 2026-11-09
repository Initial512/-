import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, okCompletion, TEST_KEY, VALID_RECOGNITION, writeFakePhoto, type TestEnv } from './helpers/nodeAdapters.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { loadHistoricalExcludedEvidence } from '../src/infrastructure/persistence/mealEvidenceRepository.ts';
import { loadDashboard } from '../src/infrastructure/persistence/dashboardRepository.ts';

const fish = { display_name: '香辣烤鱼', visual_evidence: '整鱼覆辣椒', preparation: '烤', exclusion_reason: '个人摄入不明',
  portion: { group: 'fish', region: '主盘', scope: 'shared', kind: 'mixed', size: 'large', basis: '' } };

async function seed(content: string) {
  const env = await makeEnv();
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);
  env.setResponder(async () => okCompletion(content));
  const photo = await writeFakePhoto(env.srcDir, 'history.jpg');
  const { mealId } = await submitPhoto(env.deps, { clientOpId: 'history', sourceUri: photo, captureSource: 'camera',
    width: 10, height: 10, recognizeWithConsent: true });
  await runPendingJobs(env.deps);
  const photoRow = await env.deps.db.getFirstAsync<{ id: string }>('SELECT photo_id id FROM ai_jobs WHERE meal_id=?', [mealId]);
  return { env, mealId, photoId: photoRow!.id };
}

async function insertJob(env: TestEnv, mealId: string, photoId: string, id: string, result: unknown, now: number) {
  await env.deps.db.runAsync(`INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,prompt_version,result_json,created_at,updated_at)
    VALUES (?,?, 'recognize_photo', ?, ?, 'completed', 'test', ?, ?, ?)`,
  [id, `replace_photo:v1:${id}`, mealId, photoId, JSON.stringify(result), now, now]);
}

test('F-02 deleted or superseded photo evidence is not resurrected; dashboard stays unchanged', async () => {
  const original = JSON.stringify({ food_items: [], shared_plate_or_portion_ambiguous: true, unreliable_image: false,
    uncertainty_notes: [], excluded_items: [fish] });
  const seeded = await seed(original);
  try {
    assert.deepEqual((await loadHistoricalExcludedEvidence(seeded.env.deps.db, seeded.mealId)).map(f => f.display_name), ['香辣烤鱼']);
    await seeded.env.deps.db.runAsync("UPDATE meal_photos SET status='deleted' WHERE id=?", [seeded.photoId]);
    assert.deepEqual(await loadHistoricalExcludedEvidence(seeded.env.deps.db, seeded.mealId), []);
    assert.equal((await loadDashboard(seeded.env.deps.db, seeded.env.clock.t, 480)).total, null);
  } finally { seeded.env.cleanup(); }

  const seeded2 = await seed(original);
  try {
    await insertJob(seeded2.env, seeded2.mealId, seeded2.photoId, 'newer', {
      food_items: [], shared_plate_or_portion_ambiguous: false, unreliable_image: false, uncertainty_notes: [],
      replace_review: { status: 'accepted', mode: 'correction', baseRevision: 1, targetPhotoId: seeded2.photoId },
    }, seeded2.env.clock.t + 100);
    // Same photo: the newer accepted result supersedes the old fish clue.
    assert.deepEqual(await loadHistoricalExcludedEvidence(seeded2.env.deps.db, seeded2.mealId), []);
  } finally { seeded2.env.cleanup(); }
});

test('F-02 pending replace evidence is ignored and does not change nutrition', async () => {
  const egg = JSON.parse(VALID_RECOGNITION);
  const seeded = await seed(JSON.stringify(egg));
  try {
    await insertJob(seeded.env, seeded.mealId, seeded.photoId, 'pending-replace', {
      food_items: [], shared_plate_or_portion_ambiguous: true, unreliable_image: false, uncertainty_notes: [],
      excluded_items: [fish],
      replace_review: { status: 'pending', mode: 'correction', baseRevision: 1, targetPhotoId: seeded.photoId },
    }, seeded.env.clock.t + 100);
    assert.deepEqual(await loadHistoricalExcludedEvidence(seeded.env.deps.db, seeded.mealId), []);
    assert.equal((await loadDashboard(seeded.env.deps.db, seeded.env.clock.t, 480)).total?.kcal, 195);
  } finally { seeded.env.cleanup(); }
});
