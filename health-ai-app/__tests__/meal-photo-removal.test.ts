import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { appendMealPhoto } from '../src/application/appendMealPhoto.ts';
import { createMealEditing } from '../src/application/mealEditing.ts';
import { removeMealPhoto } from '../src/application/mealPhotoCloud.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { listMealPhotos } from '../src/infrastructure/persistence/appendPhotoRepository.ts';
import { applyRemoteRecord, initializeSyncState, serializeDirtyOutbox, serializeEntity } from '../src/infrastructure/persistence/cloudSyncRepository.ts';
import { authorizeJobs, setPhotoTaskDescription } from '../src/infrastructure/persistence/mealRepository.ts';
import { recognizeLatestPhoto } from './helpers/explicitRecognition.ts';
import { makeEnv, okCompletion, openNodeDb, VALID_RECOGNITION, writeFakePhoto } from './helpers/nodeAdapters.ts';

const vegetables = '炒杂蔬';
async function twoPhotos(context: TestContext) {
  const env = await makeEnv();
  context.after(env.cleanup);
  env.enableAi();
  const { db, now } = env.deps;
  await initializeSyncState(db, { ownerUserId: 'owner', datasetId: 'dataset', deviceId: 'device' }, now());
  const input = { captureSource: 'library' as const, width: 10, height: 10 };
  const { mealId, jobId, photoId, relativePath } = await submitPhoto(env.deps, {
    ...input, clientOpId: 'first', sourceUri: await writeFakePhoto(env.srcDir, 'first.jpg'),
  });
  assert.equal((await recognizeLatestPhoto(env.deps, { targetJobId: jobId })).completed, 1);
  const recognition = JSON.parse(VALID_RECOGNITION);
  env.setResponder(async () => okCompletion(JSON.stringify({
    ...recognition, food_items: [{ ...recognition.food_items[0], display_name: vegetables, kcal: 80, protein_g: 8, fat_g: 4, carbs_g: 3 }],
  })));
  env.clock.t++;
  const appended = await appendMealPhoto(env.deps, {
    ...input, mealId, clientOpId: 'second', sourceUri: await writeFakePhoto(env.srcDir, 'second.jpg', 3000),
  });
  await setPhotoTaskDescription(db, appended.jobId, '这是第二张照片的说明', now());
  await authorizeJobs(db, [appended.jobId], env.deps.visionGateway!.identity()!, now(), 'manual');
  assert.equal((await recognizeLatestPhoto(env.deps, { targetJobId: appended.jobId, acceptAppendFoods: true })).completed, 1);
  const remaining = (await listMealPhotos(db, mealId)).find(photo => photo.id !== photoId)!;
  const read = () => createMealEditing(env.deps).readRecordView(mealId);
  return { deps: env.deps, mealId, first: { id: photoId!, jobId: jobId!, path: relativePath! }, remaining, appendJobId: appended.jobId, read };
}

test('photo deletion follows corrections through historical food IDs and keeps meal-wide entries', async context => {
  const { deps, mealId, first, remaining, appendJobId, read } = await twoPhotos(context);
  const { db } = deps;
  const revision = (await read()).record!.revision!;
  const old = (await db.getFirstAsync<{ id: string }>('SELECT id FROM food_items WHERE source_job_id=? AND meal_revision<?',
    [first.jobId, revision]))!;
  const other = (await db.getFirstAsync<{ id: string }>('SELECT id FROM food_items WHERE source_job_id=? AND meal_revision=?',
    [appendJobId, revision]))!;
  const estimate = JSON.stringify({ nutrients: { kcal: 25, low: 25, high: 25, protein: 0, fat: 0, carbs: 6 } });
  await db.runAsync(`INSERT INTO meal_food_corrections(id,meal_id,food_id,display_name,portion_note,created_at,estimate_json,linked_revision)
    VALUES ('linked-first',?,?,'第一张手动明细','',0,?,?),('linked-other',?,?,'第二张手动明细','',0,?,?),
      ('whole-meal',?,NULL,'整餐手动明细','',0,?,NULL)`,
  [mealId, old.id, estimate, revision, mealId, other.id, estimate, revision, mealId, estimate]);
  assert.equal((await read()).meal?.nutrition?.kcal, 350);

  await removeMealPhoto(deps, mealId, first.id);
  const result = await read();
  assert.equal(result.meal?.nutrition?.kcal, 130);
  assert.deepEqual(JSON.parse(result.record!.food_corrections_json!).map((item: { id: string }) => item.id).sort(),
    ['linked-other', 'whole-meal']);
  assert.equal(JSON.parse(result.record!.result_json!).task_description, '这是第二张照片的说明');
  assert.deepEqual(await listMealPhotos(db, mealId), [remaining]);
  assert.equal(await deps.files.exists(remaining.relative_path), true);
  await assert.rejects(removeMealPhoto(deps, mealId, remaining.id), /只剩一张照片/);
  assert.equal((await read()).meal?.nutrition?.kcal, 130);
});

test('deleting the only estimated photo keeps the remaining photo evidence unestimated', async context => {
  const evidence = JSON.stringify({
    food_items: [], unreliable_image: false, shared_plate_or_portion_ambiguous: false, uncertainty_notes: [],
    excluded_items: [{ display_name: vegetables, visual_evidence: '餐盘上的炒蔬菜', exclusion_reason: '个人摄入不明',
      portion: { group: 'vegetables', region: '主盘', scope: 'shared', kind: 'mixed', size: 'large', basis: '多人共享' } }],
  });
  const { deps, mealId, first, remaining, appendJobId, read } = await twoPhotos(context);
  // Older evidence-only results might have no aggregated portion_warning.
  await deps.db.runAsync('UPDATE ai_jobs SET result_json=? WHERE id=?', [evidence, first.jobId]);
  await deps.db.runAsync("UPDATE food_items SET status='deleted' WHERE meal_id=? AND source_photo_id=?", [mealId, first.id]);
  assert.equal((await read()).meal?.nutrition?.kcal, 80);

  await removeMealPhoto(deps, mealId, remaining.id);
  const result = await read();
  assert.equal(result.meal?.nutrition, null);
  assert.deepEqual(result.meal?.names, [vegetables]);
  assert.equal(result.meal?.recognition?.unestimatedCount, 1);
  assert.equal(result.record?.job_id, first.jobId);
  assert.deepEqual(JSON.parse(result.record!.snapshot_foods_json!), []);
  const removed = (await deps.db.getFirstAsync<{ result_json: string }>('SELECT result_json FROM ai_jobs WHERE id=?', [appendJobId]))!;
  assert.equal(JSON.parse(removed.result_json).append_review.status, 'accepted');
  assert.equal(JSON.parse(removed.result_json).task_description, undefined);
});

test('ambiguous append notes and meal-wide legacy text stop deletion before any write', async context => {
  const { deps, mealId, first, remaining, appendJobId, read } = await twoPhotos(context);
  const { db, files } = deps;
  const writes = async () => (await db.getFirstAsync<{ n: number }>('SELECT total_changes() n'))!.n;
  await db.runAsync(`UPDATE ai_jobs SET result_json=json_set(result_json,'$.carried_excluded_items',json('[{"exclusion_reason":"来源不明"}]')) WHERE id=?`, [appendJobId]);
  let before = await writes();
  await assert.rejects(removeMealPhoto(deps, mealId, first.id), /ai_jobs\.result_json\.carried_excluded_items/);
  assert.equal(await writes(), before);

  await db.runAsync("UPDATE ai_jobs SET result_json=json_remove(result_json,'$.carried_excluded_items') WHERE id=?", [appendJobId]);
  await db.runAsync("UPDATE meals SET user_description='旧版整餐说明' WHERE id=?", [mealId]);
  before = await writes();
  await assert.rejects(removeMealPhoto(deps, mealId, first.id), /meals\.user_description/);
  assert.equal(await writes(), before);
  assert.equal(await files.exists(first.path), true);
  assert.equal(await files.exists(remaining.relative_path), true);
  assert.equal((await read()).meal?.nutrition?.kcal, 275);
});

test('photo tombstone and nutrition survive outbox transfer and a newer stale meal snapshot', async context => {
  const { deps, mealId, first, remaining } = await twoPhotos(context);
  const { db, now } = deps;
  const before = await serializeEntity(db, 'meal', mealId);
  const peer = await openNodeDb(':memory:');
  context.after(peer.close);
  const editing = createMealEditing({ ...deps, db: peer.db });
  async function sync(revision: number, payload: Record<string, unknown>) {
    await peer.db.transaction(async tx => {
      assert.equal(await applyRemoteRecord(tx, { entity_type: 'meal', entity_id: mealId, revision, deleted: false, payload }, now()), true);
    });
  }
  await sync(1, before.payload);
  assert.equal((await editing.readRecordView(mealId)).meal?.nutrition?.kcal, 275);

  await removeMealPhoto(deps, mealId, first.id);
  await serializeDirtyOutbox(db, now());
  const outbox = (await db.getFirstAsync<{ payload_json: string }>('SELECT payload_json FROM sync_outbox WHERE entity_id=?', [mealId]))!;
  const payload = JSON.parse(outbox.payload_json);
  assert.deepEqual(payload.photos.map((photo: { id: string; status: string; nutrition_deleted?: boolean }) =>
    [photo.id, photo.status, photo.nutrition_deleted]), [[first.id, 'deleted', true], [remaining.id, 'local_saved', undefined]]);
  await sync(2, payload);
  assert.equal((await editing.readRecordView(mealId)).meal?.nutrition?.kcal, 80);
  await sync(3, before.payload);
  const latest = (await editing.readRecordView(mealId)).meal;
  assert.deepEqual(latest?.names, [vegetables]);
  assert.equal(latest?.nutrition?.kcal, 80);
  assert.deepEqual((await listMealPhotos(peer.db, mealId)).map(photo => photo.id), [remaining.id]);
});
