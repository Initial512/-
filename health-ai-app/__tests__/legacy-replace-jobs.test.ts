import test from 'node:test';
import assert from 'node:assert/strict';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { appendMealPhoto } from '../src/application/appendMealPhoto.ts';
import { runPendingJobs as restoreSubmittedJobs } from '../src/application/jobRunner.ts';
import { recognizeLatestPhoto as runPendingJobs } from './helpers/explicitRecognition.ts';
import { deleteMeal } from '../src/application/keyAndMaintenance.ts';
import { resolveMealReplacement } from '../src/application/replaceMealPhoto.ts';
import { persistPhoto } from '../src/infrastructure/photos/photoStore.ts';
import {
  authorizeJobs, canDiscardForRetake, countFailedRecognition, countMealPhotos, countPendingRecognition, countResumableAuthorizedJobs,
  findMealRecord, listActiveMeals, queueMealCorrection, requeueFailedJob, setPhotoTaskDescription,
} from '../src/infrastructure/persistence/mealRepository.ts';
import { listMealPhotos } from '../src/infrastructure/persistence/appendPhotoRepository.ts';
import { pendingReplace } from '../src/infrastructure/persistence/replacePhotoRepository.ts';
import { loadDashboard } from '../src/infrastructure/persistence/dashboardRepository.ts';
import { PROMPT_VERSION } from '../src/infrastructure/deepseek/config.ts';
import { applyRemoteRecord, serializeEntity, withRemoteApplyGuard } from '../src/infrastructure/persistence/cloudSyncRepository.ts';
import { removeMealPhoto } from '../src/application/mealPhotoCloud.ts';
import { VALID_RECOGNITION, makeEnv, okCompletion, openNodeDb, startupRecovery, writeFakePhoto } from './helpers/nodeAdapters.ts';

/** 已移除的「换这张」在旧版本写下的数据形状：候选照片 + replace_photo:v1: 任务（无 mode），可能已获授权。 */
async function setupLegacy(state: 'queued' | 'retry_wait' | 'processing' | 'failed_final' | 'completed', granted = true) {
  const env = await makeEnv();
  env.enableAi();
  const instance = (await env.deps.visionGateway?.identity())!;
  const unreliable = JSON.parse(VALID_RECOGNITION); unreliable.unreliable_image = true; unreliable.food_items = [];
  env.setResponder(async () => okCompletion(JSON.stringify(unreliable)));
  const input = { clientOpId: 'original', sourceUri: await writeFakePhoto(env.srcDir, 'old.jpg'), captureSource: 'camera' as const, width: 320, height: 240 };
  const { mealId } = await submitPhoto(env.deps, { ...input });
  await runPendingJobs(env.deps);
  env.setResponder(async () => okCompletion(VALID_RECOGNITION));
  const original = (await findMealRecord(env.deps.db, mealId))!;
  const before = { calls: env.calls.length, status: original.meal_status, jobId: original.job_id };
  env.clock.t++;
  const photo = await persistPhoto(env.deps.files, await writeFakePhoto(env.srcDir, 'candidate.jpg'), 'legacy-photo');
  const now = env.clock.t;
  await env.deps.db.runAsync(`INSERT INTO meal_photos (id,meal_id,relative_path,sha256,byte_size,width,height,capture_source,status,created_at)
    VALUES ('legacy-photo',?,?,?,?,320,240,'camera','local_saved',?)`, [mealId, photo.relativePath, photo.sha256, photo.byteSize, now]);
  const review = { status: 'pending', baseRevision: original.revision, targetPhotoId: original.photo_id };
  const result = state === 'completed' ? { ...JSON.parse(VALID_RECOGNITION), replace_review: review } : { replace_review: review };
  await env.deps.db.runAsync(`INSERT INTO ai_jobs (id,idempotency_key,kind,meal_id,photo_id,state,attempts,next_attempt_at,locked_at,prompt_version,result_json,created_at,updated_at)
    VALUES ('legacy-job',?,'recognize_photo',?,'legacy-photo',?,0,?,?,?,?,?,?)`,
  [`replace_photo:v1:${mealId}:old-op`, mealId, state, now, state === 'processing' ? now - 3_600_000 : null, PROMPT_VERSION, JSON.stringify(result), now, now]);
  if (granted) await env.deps.db.runAsync(`INSERT INTO job_cost_consents (job_id,state,authorized_at,source,notice_version,rule_version,allowed_requests,remaining_requests,key_instance_id)
    VALUES ('legacy-job','granted',?,'manual','cost-notice-v1','queue-v1',3,3,?)`, [now, instance]);
  // 旧版本写入候选时会同步餐食状态；模拟升级前留下的 queued/processing 等状态。
  await env.deps.db.runAsync('UPDATE meals SET status=? WHERE id=?', [state, mealId]);
  return { env, mealId, original, before, candidatePath: photo.relativePath, instance, input };
}

for (const state of ['queued', 'retry_wait', 'processing', 'failed_final', 'completed'] as const) test(`legacy pending replace job (${state}) is never claimed, sent, authorized or counted`, async () => {
  const { env, mealId, original, before, candidatePath, instance } = await setupLegacy(state);
  try {
    const db = env.deps.db;
    env.clock.t += 7_200_000;
    await startupRecovery(env.deps);
    const summary = await restoreSubmittedJobs(env.deps);
    assert.equal(summary.processed, 0);
    assert.equal(env.calls.length, before.calls, 'no DeepSeek request for a retired replace job');
    assert.equal(await env.deps.files.exists(candidatePath), true, 'candidate file stays referenced, not swept as orphan');
    assert.equal(await countPendingRecognition(db), 0);
    assert.deepEqual(await countResumableAuthorizedJobs(db, instance), { taskCount: 0, remainingRequests: 0 });
    assert.equal(await countFailedRecognition(db), 0);
    await assert.rejects(authorizeJobs(db, ['legacy-job'], instance, env.clock.t, 'manual'), /任务已变化/);
    assert.equal(await requeueFailedJob(db, 'legacy-job', env.clock.t), false);
    await assert.rejects(setPhotoTaskDescription(db, 'legacy-job', '说明', env.clock.t), /任务已变化/);
    assert.equal(await pendingReplace(db, mealId), null, 'not shown as a pending correction');
    await assert.rejects(resolveMealReplacement(env.deps, mealId, 'legacy-job', true), /已变化/);
    const record = (await findMealRecord(db, mealId))!;
    assert.equal(record.job_id, before.jobId); assert.equal(record.meal_status, before.status); assert.equal(record.photo_id, original.photo_id);
    assert.equal((await listActiveMeals(db))[0]!.job_id, before.jobId);
    const dashMeal = (await loadDashboard(db, env.clock.t, 480, original.statistics_date)).meals[0]!;
    assert.equal(dashMeal.jobState, 'completed'); assert.equal(dashMeal.status, before.status);
    assert.deepEqual((await listMealPhotos(db, mealId)).map(p => p.id), [original.photo_id]);
    assert.equal(await countMealPhotos(db, mealId), 1);
  } finally { env.cleanup(); }
});

test('legacy pending replace job no longer blocks append, correction or retake on that meal', async () => {
  const { env, mealId, input, instance } = await setupLegacy('queued');
  try {
    await startupRecovery(env.deps);
    assert.equal(await canDiscardForRetake(env.deps.db, mealId), true);
    await queueMealCorrection(env.deps.db, { mealId, jobId: 'hint', description: '一碗米饭', promptVersion: PROMPT_VERSION, now: ++env.clock.t, keyInstanceId: instance });
    await runPendingJobs(env.deps);
    const added = await appendMealPhoto(env.deps, { ...input, sourceUri: await writeFakePhoto(env.srcDir, 'add.jpg'), mealId, clientOpId: 'append-after-upgrade' });
    assert.equal(added.created, true);
  } finally { env.cleanup(); }
});

test('legacy replacement candidate is explicitly non-official in the sync snapshot', async () => {
  const { env, mealId, original } = await setupLegacy('completed');
  try {
    const { payload } = await serializeEntity(env.deps.db, 'meal', mealId);
    const photos = payload.photos as Record<string, unknown>[];
    assert.equal(photos.find(photo => photo.id === original.photo_id)?.official, undefined);
    assert.equal(photos.find(photo => photo.id === 'legacy-photo')?.official, false);
  } finally { env.cleanup(); }
});

test('legacy replacement candidate stays non-official after a real SQLite restore and resync', async () => {
  const { env, mealId, original } = await setupLegacy('completed');
  const peer = await openNodeDb(':memory:');
  try {
    const snapshot = await serializeEntity(env.deps.db, 'meal', mealId);
    await peer.db.transaction(tx => withRemoteApplyGuard(tx, async () => {
      assert.equal(await applyRemoteRecord(tx, { entity_type: 'meal', entity_id: mealId, revision: 1, deleted: false, payload: snapshot.payload }, 2000), true);
    }));
    assert.deepEqual((await listMealPhotos(peer.db, mealId)).map(photo => photo.id), [original.photo_id]);
    const roundTrip = await serializeEntity(peer.db, 'meal', mealId);
    const photos = roundTrip.payload.photos as Record<string, unknown>[];
    assert.equal(photos.find(photo => photo.id === original.photo_id)?.official, undefined);
    assert.equal(photos.find(photo => photo.id === 'legacy-photo')?.official, false);
  } finally { peer.close(); env.cleanup(); }
});

test('legacy writeback omitting official preserves known non-official candidate on both original and restored clients', async () => {
  const { env, mealId, original } = await setupLegacy('completed');
  const peer = await openNodeDb(':memory:');
  try {
    const snapshot = await serializeEntity(env.deps.db, 'meal', mealId);
    await peer.db.transaction(tx => withRemoteApplyGuard(tx, async () => {
      assert.equal(await applyRemoteRecord(tx, { entity_type: 'meal', entity_id: mealId, revision: 1, deleted: false, payload: snapshot.payload }, 2000), true);
    }));
    const legacyPhotos = (snapshot.payload.photos as Record<string, unknown>[]).map(photo => {
      const { official: _omitted, ...rest } = photo;
      return rest;
    });
    const legacyPayload = {
      ...snapshot.payload,
      meal: { ...(snapshot.payload.meal as Record<string, unknown>), meal_type: '午餐' },
      photos: legacyPhotos,
    };
    for (const db of [env.deps.db, peer.db]) {
      await db.transaction(tx => withRemoteApplyGuard(tx, async () => {
        assert.equal(await applyRemoteRecord(tx, { entity_type: 'meal', entity_id: mealId, revision: 2, deleted: false, payload: legacyPayload }, 3000), true);
      }));
      assert.deepEqual((await listMealPhotos(db, mealId)).map(photo => photo.id), [original.photo_id]);
      const roundTrip = await serializeEntity(db, 'meal', mealId);
      const photos = roundTrip.payload.photos as Record<string, unknown>[];
      assert.equal(photos.find(photo => photo.id === 'legacy-photo')?.official, false);
      await assert.rejects(removeMealPhoto({ db, files: env.deps.files, now: env.deps.now }, mealId, original.photo_id), /只剩一张照片/);
    }
  } finally { peer.close(); env.cleanup(); }
});

test('deleting a meal with a legacy replace job cancels it and removes the candidate file', async () => {
  const { env, mealId, candidatePath, before } = await setupLegacy('queued');
  try {
    await deleteMeal(env.deps, mealId);
    assert.equal(await env.deps.files.exists(candidatePath), false);
    assert.equal((await env.deps.db.getFirstAsync<{ state: string }>("SELECT state FROM ai_jobs WHERE id='legacy-job'"))!.state, 'cancelled');
    await runPendingJobs(env.deps); assert.equal(env.calls.length, before.calls);
  } finally { env.cleanup(); }
});

test('accepted legacy replacement stays official history', async () => {
  const { env, mealId, original } = await setupLegacy('completed', false);
  try {
    const db = env.deps.db;
    await db.runAsync("UPDATE ai_jobs SET result_json=json_set(result_json,'$.replace_review.status','accepted') WHERE id='legacy-job'");
    await db.runAsync("UPDATE meal_photos SET status='deleted' WHERE id=?", [original.photo_id]);
    assert.deepEqual((await listMealPhotos(db, mealId)).map(p => p.id), ['legacy-photo']);
    assert.equal((await findMealRecord(db, mealId))!.job_id, 'legacy-job');
  } finally { env.cleanup(); }
});

test('retake discard guard: only a single-photo meal with no active foods and no in-flight job', async () => {
  const { env, mealId, input, instance } = await setupLegacy('failed_final', false);
  try {
    const db = env.deps.db;
    assert.equal(await canDiscardForRetake(db, mealId), true);
    await queueMealCorrection(db, { mealId, jobId: 'queued-hint', description: '米饭', promptVersion: PROMPT_VERSION, now: ++env.clock.t, keyInstanceId: instance });
    assert.equal(await canDiscardForRetake(db, mealId), false, 'in-flight job');
    await runPendingJobs(env.deps);
    assert.equal(await canDiscardForRetake(db, mealId), false, 'has active foods');
    const other = await submitPhoto(env.deps, { ...input, clientOpId: 'second-meal', sourceUri: await writeFakePhoto(env.srcDir, 'b.jpg') });
    await db.runAsync("UPDATE ai_jobs SET state='failed_final' WHERE meal_id=?", [other.mealId]);
    assert.equal(await canDiscardForRetake(db, other.mealId), true);
    await appendMealPhoto(env.deps, { ...input, sourceUri: await writeFakePhoto(env.srcDir, 'c.jpg'), mealId: other.mealId, clientOpId: 'two-photos' });
    await db.runAsync("UPDATE ai_jobs SET state='failed_final' WHERE meal_id=?", [other.mealId]);
    assert.equal(await canDiscardForRetake(db, other.mealId), false, 'more than one photo');
    await deleteMeal(env.deps, other.mealId);
    assert.equal(await canDiscardForRetake(db, other.mealId), false, 'already deleted');
  } finally { env.cleanup(); }
});
