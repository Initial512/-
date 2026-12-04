import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { randomUUID } from 'node:crypto';
import { CloudSyncController, HEALTH_SYNC_CONSENT_VERSION } from '../src/application/cloudSync.ts';
import { appendMealPhoto } from '../src/application/appendMealPhoto.ts';
import { createMealEditing } from '../src/application/mealEditing.ts';
import { deferredStartupMaintenance } from '../src/application/keyAndMaintenance.ts';
import { MealPhotoCloud, removeMealPhoto } from '../src/application/mealPhotoCloud.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { acceptAllPendingAppends, listMealPhotos, resolveAppend } from '../src/infrastructure/persistence/appendPhotoRepository.ts';
import { applyRemoteRecord, initializeSyncState, serializeDirtyOutbox, serializeEntity, withRemoteApplyGuard, type SyncRecord } from '../src/infrastructure/persistence/cloudSyncRepository.ts';
import { authorizeJobs, setPhotoTaskDescription } from '../src/infrastructure/persistence/mealRepository.ts';
import { recognizeLatestPhoto, seedLegacyReview } from './helpers/explicitRecognition.ts';
import { makeEnv, okCompletion, openNodeDb, VALID_RECOGNITION, writeFakePhoto } from './helpers/nodeAdapters.ts';
import { thumbRelativePath } from '../src/domain/photos/photoPaths.ts';

const vegetables = '炒杂蔬';
const recognition = JSON.parse(VALID_RECOGNITION);
const vegetablesRecognition = JSON.stringify({
  ...recognition, food_items: [{ ...recognition.food_items[0], display_name: vegetables, kcal: 80, protein_g: 8, fat_g: 4, carbs_g: 3 }],
});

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
  env.setResponder(async () => okCompletion(vegetablesRecognition));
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

for (const status of ['conflict', 'duplicate']) test(`last-photo rejection (${status}) restores the only readable original on the other SQLite device`, async context => {
  const { deps, mealId, first, remaining } = await twoPhotos(context);
  const peer = await makeEnv();
  context.after(peer.cleanup);
  const peerDeps = peer.deps;
  const serverRecord = async (revision: number): Promise<SyncRecord> => ({
    entity_type: 'meal', entity_id: mealId, revision, deleted: false,
    payload: (await serializeEntity(deps.db, 'meal', mealId)).payload,
  });
  await initializeSyncState(peerDeps.db, { ownerUserId: 'owner', datasetId: 'peer', deviceId: 'other-device' }, deps.now());
  await peerDeps.db.runAsync('UPDATE sync_state SET bootstrap_complete=1,generation=1,privacy_version=? WHERE id=1', [HEALTH_SYNC_CONSENT_VERSION]);
  const base = await serverRecord(1);
  await peerDeps.db.transaction(tx => withRemoteApplyGuard(tx, async () => {
    assert.equal(await applyRemoteRecord(tx, base, deps.now()), true);
  }));
  const editing = createMealEditing(peerDeps);
  assert.equal((await editing.readRecordView(mealId)).meal?.nutrition?.kcal, 275);

  // Each device has the other's metadata but only its own original and thumbnail.
  const peerPath = (await peerDeps.db.getFirstAsync<{ relative_path: string }>('SELECT relative_path FROM meal_photos WHERE id=?', [remaining.id]))!.relative_path;
  await peerDeps.files.copyIn(deps.files.toUri(remaining.relative_path), peerPath);
  await peerDeps.files.copyIn(deps.files.toUri(remaining.relative_path), thumbRelativePath(peerPath));
  const retained = { relativePath: peerPath, sha256: await peerDeps.files.sha256(peerPath) };
  await deps.files.remove(remaining.relative_path);
  await deps.files.remove(thumbRelativePath(remaining.relative_path));
  await deps.db.runAsync("UPDATE meal_photos SET status='missing' WHERE id=?", [remaining.id]);
  await peerDeps.db.runAsync("UPDATE meal_photos SET status='local_saved' WHERE id=?", [remaining.id]);
  assert.equal(await peerDeps.db.getFirstAsync('SELECT 1 FROM meal_photo_backup'), null);

  await removeMealPhoto(deps, mealId, first.id);
  const authoritative = await serverRecord(2);
  const fileRemovals: string[] = [];
  const removeFile = peerDeps.files.remove;
  peerDeps.files.remove = async path => { fileRemovals.push(path); await removeFile(path); };
  await removeMealPhoto(peerDeps, mealId, remaining.id);
  assert.equal((await editing.readRecordView(mealId)).meal?.nutrition?.kcal, 195);
  assert.equal(await peerDeps.files.exists(retained.relativePath), true, 'pending deletion must retain the original');
  assert.equal(await peerDeps.files.exists(thumbRelativePath(retained.relativePath)), true, 'pending deletion must retain the thumbnail');

  await deferredStartupMaintenance(peerDeps);
  const cloud = new MealPhotoCloud({ ...peerDeps, ownerCurrent: () => true, authorized: async () => { throw new Error('unexpected photo backup'); } });
  await cloud.run();
  assert.deepEqual(fileRemovals, [], 'no file removal is allowed before the deletion result');
  assert.equal(await peerDeps.files.exists(retained.relativePath), true, 'background cleanup must retain the pending original');
  assert.equal(await peerDeps.files.exists(thumbRelativePath(retained.relativePath)), true, 'background cleanup must retain the pending thumbnail');

  const pushes: Record<string, unknown>[] = [];
  const controller = new CloudSyncController({ db: peerDeps.db, ownerUserId: 'owner', datasetId: 'peer', ownerCurrent: () => true,
    now: deps.now, newId: randomUUID, deferAutomaticStart: true,
    authorized: async (path, body) => {
      const request = body as { operations: Record<string, unknown>[]; cursor: number };
      if (path === '/v1/sync/pull') return { generation: 1, changes: [], next_cursor: request.cursor, has_more: false };
      assert.equal(path, '/v1/sync/push');
      pushes.push(...request.operations);
      return { generation: 1, results: request.operations.map(op => ({
        operation_id: op.operation_id, entity_type: 'meal', entity_id: mealId, status, revision: 2, record: authoritative,
      })) };
    },
  });
  try {
    await controller.runNow();
    assert.equal(pushes.length, 1);
    assert.equal(pushes[0]!.base_revision, 1);
    const result = await editing.readRecordView(mealId);
    assert.equal(result.meal?.nutrition?.kcal, 80);
    assert.deepEqual((await listMealPhotos(peerDeps.db, mealId)).map(photo => photo.id), [remaining.id]);
    assert.equal(await peerDeps.db.getFirstAsync('SELECT 1 FROM sync_outbox WHERE entity_id=?', [mealId]), null);
    const restored = await peerDeps.db.getFirstAsync<{ nutrition_deleted: number; status: string }>(
      'SELECT nutrition_deleted,status FROM meal_photos WHERE id=?', [remaining.id]);
    assert.deepEqual({ ...restored }, { nutrition_deleted: 0, status: 'local_saved' });
    assert.ok((await peerDeps.files.readBase64!(retained.relativePath)).length > 0);
    assert.ok((await peerDeps.files.readBase64!(thumbRelativePath(retained.relativePath))).length > 0);
    assert.equal(await peerDeps.files.sha256(retained.relativePath), retained.sha256);
    assert.equal(await peerDeps.db.getFirstAsync('SELECT 1 FROM meal_photo_backup'), null);
  } finally { await controller.close(); await cloud.close(); }
});

test('an accepted photo deletion still recycles its original and thumbnail after confirmation', async context => {
  const { deps, mealId, first } = await twoPhotos(context);
  await deps.db.runAsync('UPDATE sync_state SET bootstrap_complete=1,generation=1,privacy_version=? WHERE id=1', [HEALTH_SYNC_CONSENT_VERSION]);
  await removeMealPhoto(deps, mealId, first.id);
  assert.equal(await deps.files.exists(first.path), true);
  assert.equal(await deps.files.exists(thumbRelativePath(first.path)), true);
  const record: SyncRecord = { entity_type: 'meal', entity_id: mealId, revision: 2, deleted: false,
    payload: (await serializeEntity(deps.db, 'meal', mealId)).payload };
  const controller = new CloudSyncController({ db: deps.db, ownerUserId: 'owner', datasetId: 'dataset', ownerCurrent: () => true,
    now: deps.now, newId: randomUUID, deferAutomaticStart: true,
    authorized: async (path, body) => {
      const request = body as { operations: Record<string, unknown>[]; cursor: number };
      if (path === '/v1/sync/pull') return { generation: 1, changes: [], next_cursor: request.cursor, has_more: false };
      return { generation: 1, results: request.operations.map(op => ({ operation_id: op.operation_id,
        entity_type: 'meal', entity_id: mealId, status: 'accepted', revision: 2, record })) };
    },
  });
  const cloud = new MealPhotoCloud({ ...deps, ownerCurrent: () => true, authorized: async () => { throw new Error('unexpected photo backup'); } });
  try {
    await controller.runNow();
    assert.equal(await deps.db.getFirstAsync('SELECT 1 FROM sync_outbox WHERE entity_id=?', [mealId]), null);
    await cloud.run();
    assert.equal(await deps.files.exists(first.path), false);
    assert.equal(await deps.files.exists(thumbRelativePath(first.path)), false);
  } finally { await controller.close(); await cloud.close(); }
});

test('a delayed append result cannot write nutrition after a peer has deleted that photo', { timeout: 6000 }, async context => {
  const env = await makeEnv();
  context.after(env.cleanup);
  env.enableAi();
  const { deps } = env;
  const { db, now } = deps;
  await initializeSyncState(db, { ownerUserId: 'owner', datasetId: 'dataset', deviceId: 'device' }, now());
  await db.runAsync('UPDATE sync_state SET bootstrap_complete=1,generation=1,privacy_version=? WHERE id=1', [HEALTH_SYNC_CONSENT_VERSION]);
  const input = { captureSource: 'library' as const, width: 10, height: 10 };
  const { mealId, jobId, photoId } = await submitPhoto(deps, {
    ...input, clientOpId: 'original', sourceUri: await writeFakePhoto(env.srcDir, 'original.jpg'),
  });
  assert.equal((await recognizeLatestPhoto(deps, { targetJobId: jobId })).completed, 1);
  env.clock.t++;
  const appended = await appendMealPhoto(deps, {
    ...input, clientOpId: 'pending', mealId, sourceUri: await writeFakePhoto(env.srcDir, 'pending.jpg', 3000),
  });
  const addedPhoto = (await listMealPhotos(db, mealId)).find(photo => photo.id !== photoId)!;
  const peer = await openNodeDb(':memory:');
  context.after(peer.close);
  const makeRecord = async (source: typeof db, revision: number): Promise<SyncRecord> => ({
    entity_type: 'meal', entity_id: mealId, revision, deleted: false,
    payload: (await serializeEntity(source, 'meal', mealId)).payload,
  });
  const saved = await makeRecord(db, 1);
  await peer.db.transaction(async tx => { assert.equal(await applyRemoteRecord(tx, saved, now()), true); });

  const requested = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  env.setResponder(async () => {
    requested.resolve();
    await release.promise;
    return okCompletion(vegetablesRecognition);
  });
  const run = recognizeLatestPhoto(deps, { targetJobId: appended.jobId, acceptAppendFoods: true });
  try {
    await requested.promise;
    assert.equal((await db.getFirstAsync<{ state: string }>('SELECT state FROM ai_jobs WHERE id=?', [appended.jobId]))?.state, 'processing');
    await removeMealPhoto({ ...deps, db: peer.db }, mealId, addedPhoto.id);
    const deleted = await makeRecord(peer.db, 2);
    const controller = new CloudSyncController({ db, ownerUserId: 'owner', datasetId: 'dataset', ownerCurrent: () => true,
      now, newId: randomUUID, deferAutomaticStart: true,
      authorized: async (path, body) => {
        const request = body as { operations: Record<string, unknown>[]; cursor: number };
        if (path === '/v1/sync/pull') return { generation: 1, changes: [], next_cursor: request.cursor, has_more: false };
        assert.equal(path, '/v1/sync/push');
        return { generation: 1, results: request.operations.map(op => ({
          operation_id: op.operation_id, entity_type: 'meal', entity_id: mealId, status: 'accepted', revision: 2, record: deleted,
        })) };
      },
    });
    try { await controller.runNow(); } finally { await controller.close(); }
    assert.deepEqual((await listMealPhotos(db, mealId)).map(photo => photo.id), [photoId]);
    const editing = createMealEditing(deps);
    const before = await editing.readRecordView(mealId);
    assert.equal(before.meal?.nutrition?.kcal, 195);

    release.resolve();
    const result = await run;
    const after = await editing.readRecordView(mealId);
    assert.equal(after.meal?.nutrition?.kcal, 195);
    assert.deepEqual(after.meal?.names, ['米饭']);
    assert.equal(after.record?.revision, before.record?.revision);
    assert.equal(result.completed, 0);
    assert.equal((await db.getFirstAsync<{ state: string }>('SELECT state FROM ai_jobs WHERE id=?', [appended.jobId]))?.state, 'cancelled');
    assert.equal(await db.getFirstAsync('SELECT 1 FROM food_items WHERE meal_id=? AND source_photo_id=?', [mealId, addedPhoto.id]), null);
  } finally {
    release.resolve();
    await run;
  }
});

for (const adoption of ['startup', 'manual'] as const) test(`${adoption} adoption rechecks a deleted photo inside the write transaction`, async context => {
  const env = await makeEnv();
  context.after(env.cleanup);
  env.enableAi();
  const { db } = env.deps;
  const input = { captureSource: 'library' as const, width: 10, height: 10 };
  const { mealId, jobId, photoId } = await submitPhoto(env.deps, {
    ...input, clientOpId: 'original', sourceUri: await writeFakePhoto(env.srcDir, 'original.jpg'),
  });
  assert.equal((await recognizeLatestPhoto(env.deps, { targetJobId: jobId })).completed, 1);
  const appended = await appendMealPhoto(env.deps, {
    ...input, clientOpId: 'pending', mealId, sourceUri: await writeFakePhoto(env.srcDir, 'pending.jpg', 3000),
  });
  await seedLegacyReview(env, appended.jobId, vegetablesRecognition);
  const editing = createMealEditing(env.deps);
  const before = await editing.readRecordView(mealId);
  assert.equal(before.meal?.nutrition?.kcal, 195);
  const addedPhoto = (await listMealPhotos(db, mealId)).find(photo => photo.id !== photoId)!;
  const snapshot = await serializeEntity(db, 'meal', mealId);
  const photos = snapshot.payload.photos as Record<string, unknown>[];
  await db.transaction(tx => withRemoteApplyGuard(tx, async () => {
    assert.equal(await applyRemoteRecord(tx, { entity_type: 'meal', entity_id: mealId, revision: 2, deleted: false,
      payload: { ...snapshot.payload, photos: photos.map(photo => photo.id === addedPhoto.id
        ? { ...photo, status: 'deleted', nutrition_deleted: true } : photo) } }, env.deps.now()), true);
  }));
  assert.equal((await editing.readRecordView(mealId)).meal?.nutrition?.kcal, 195);

  if (adoption === 'startup') assert.equal(await acceptAllPendingAppends(db, env.deps.now()), 0);
  else await assert.rejects(resolveAppend(db, mealId, appended.jobId, [0], env.deps.now()), /照片已删除/);
  const after = await editing.readRecordView(mealId);
  assert.equal(after.meal?.nutrition?.kcal, 195);
  assert.equal(after.record?.revision, before.record?.revision);
  assert.equal(await db.getFirstAsync(`SELECT 1 FROM food_items
    WHERE meal_id=? AND source_photo_id=? AND status='active'`, [mealId, addedPhoto.id]), null);
});

for (const oldSnapshot of [false, true]) test(`restoring a meal cannot bypass an unknown cross-photo note (legacy snapshot: ${oldSnapshot})`, async context => {
  const { deps, mealId, first, remaining, appendJobId, read } = await twoPhotos(context);
  const privateNote = '本机测试说明，内容不应上传';
  await deps.db.runAsync(`UPDATE ai_jobs SET result_json=json_set(result_json,'$.carried_excluded_items',json(?)) WHERE id=?`,
    [JSON.stringify([{ display_name: '照片说明', exclusion_reason: privateNote }]), appendJobId]);
  const writes = (db: typeof deps.db) => db.getFirstAsync<{ n: number }>('SELECT total_changes() n');
  const before = await writes(deps.db);
  await assert.rejects(removeMealPhoto(deps, mealId, first.id), /carried_excluded_items/);
  assert.deepEqual(await writes(deps.db), before);

  await serializeDirtyOutbox(deps.db, deps.now());
  const outbox = (await deps.db.getFirstAsync<{ payload_json: string }>('SELECT payload_json FROM sync_outbox WHERE entity_id=?', [mealId]))!;
  const payload = JSON.parse(outbox.payload_json);
  const restoredPayload = { ...payload };
  if (oldSnapshot) delete restoredPayload.photo_removal_blocked;
  const peer = await openNodeDb(':memory:');
  context.after(peer.close);
  const peerDeps = { ...deps, db: peer.db };
  await initializeSyncState(peer.db, { ownerUserId: 'owner', datasetId: 'peer', deviceId: 'restore-device' }, deps.now());
  await peer.db.runAsync("UPDATE sync_state SET privacy_version=?,consented_at=1,last_status='consent_pending' WHERE id=1", [HEALTH_SYNC_CONSENT_VERSION]);
  const controller = new CloudSyncController({ db: peer.db, ownerUserId: 'owner', datasetId: 'peer', ownerCurrent: () => true,
    now: deps.now, newId: randomUUID, deferAutomaticStart: true,
    authorized: async (path, body) => {
      if (path === '/v1/sync/consent') return {};
      if (path === '/v1/sync/bootstrap') return {
        snapshot_id: randomUUID(), generation: 1, cursor: 1, next_offset: null,
        records: [{ entity_type: 'meal', entity_id: mealId, revision: 1, deleted: false, payload: restoredPayload }],
      };
      assert.equal(path, '/v1/sync/pull');
      return { generation: 1, changes: [], next_cursor: (body as { cursor: number }).cursor, has_more: false };
    },
  });
  try { await controller.runNow(); } finally { await controller.close(); }

  const peerRead = () => createMealEditing(peerDeps).readRecordView(mealId);
  const restored = await peerRead();
  assert.equal(restored.meal?.nutrition?.kcal, 275);
  const beforePeerAttempt = await writes(peer.db);
  await assert.rejects(removeMealPhoto(peerDeps, mealId, first.id), oldSnapshot ? /云端旧记录/ : /归属不明/);
  assert.deepEqual(await writes(peer.db), beforePeerAttempt);
  assert.deepEqual((await listMealPhotos(peer.db, mealId)).map(photo => photo.id), [first.id, remaining.id]);
  assert.deepEqual(await peerRead(), restored);
  assert.equal((await read()).meal?.nutrition?.kcal, 275);
  assert.equal(payload.photo_removal_blocked, true);
  assert.doesNotMatch(outbox.payload_json, /carried_excluded_items|task_description|result_json/);
  assert.equal(outbox.payload_json.includes(privateNote), false);
});
