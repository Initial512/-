import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { AccountError } from '../src/application/accounts/api.ts';
import { CloudSyncController, HEALTH_SYNC_CONSENT_VERSION } from '../src/application/cloudSync.ts';
import { appendMealPhoto } from '../src/application/appendMealPhoto.ts';
import { createMealEditing } from '../src/application/mealEditing.ts';
import { deferredStartupMaintenance } from '../src/application/keyAndMaintenance.ts';
import { MealPhotoCloud, removeMealPhoto } from '../src/application/mealPhotoCloud.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { acceptAllPendingAppends, listMealPhotos, resolveAppend } from '../src/infrastructure/persistence/appendPhotoRepository.ts';
import { applyRemoteRecord, initializeSyncState, listWeightHistory, serializeDirtyOutbox, serializeEntity, withRemoteApplyGuard, type SyncRecord } from '../src/infrastructure/persistence/cloudSyncRepository.ts';
import { authorizeJobs, setMealType, setPhotoTaskDescription } from '../src/infrastructure/persistence/mealRepository.ts';
import { recognizeLatestPhoto, seedLegacyReview } from './helpers/explicitRecognition.ts';
import { makeEnv, okCompletion, openNodeDb, VALID_RECOGNITION, writeFakePhoto } from './helpers/nodeAdapters.ts';
import { thumbRelativePath } from '../src/domain/photos/photoPaths.ts';

const vegetables = '炒杂蔬';
const recognition = JSON.parse(VALID_RECOGNITION);
const vegetablesRecognition = JSON.stringify({
  ...recognition, food_items: [{ ...recognition.food_items[0], display_name: vegetables, kcal: 80, protein_g: 8, fat_g: 4, carbs_g: 3 }],
});

async function twoPhotos(context: TestContext, realIds = false) {
  const env = await makeEnv();
  context.after(env.cleanup);
  if (realIds) env.deps.newId = randomUUID;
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
  return { env, deps: env.deps, mealId, first: { id: photoId!, jobId: jobId!, path: relativePath! }, remaining, appendJobId: appended.jobId, read };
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

for (const status of ['conflict', 'duplicate']) test(`422 isolation then ${status} replay restores the only readable original on the other SQLite device`, async context => {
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
  let isolate = true;
  const controller = new CloudSyncController({ db: peerDeps.db, files: peerDeps.files, ownerUserId: 'owner', datasetId: 'peer', ownerCurrent: () => true,
    now: deps.now, newId: randomUUID, deferAutomaticStart: true,
    authorized: async (path, body) => {
      const request = body as { operations: Record<string, unknown>[]; cursor: number };
      if (path === '/v1/sync/pull') return { generation: 1, changes: [], next_cursor: request.cursor, has_more: false };
      assert.equal(path, '/v1/sync/push');
      pushes.push(...request.operations);
      if (isolate) {
        isolate = false;
        throw new AccountError(422, 'invalid_payload');
      }
      return { generation: 1, results: request.operations.map(op => ({
        operation_id: op.operation_id, entity_type: 'meal', entity_id: mealId, status, revision: 2, record: authoritative,
      })) };
    },
  });
  try {
    await controller.runNow();
    assert.equal((await peerDeps.db.getFirstAsync<{ state: string }>('SELECT state FROM sync_outbox WHERE entity_id=?', [mealId]))?.state, 'isolated');
    await deferredStartupMaintenance(peerDeps);
    await cloud.run();
    assert.deepEqual(fileRemovals, [], 'isolated deletion must retain both recoverable files without a cloud backup');
    assert.equal(await peerDeps.files.exists(retained.relativePath), true);
    assert.equal(await peerDeps.files.exists(thumbRelativePath(retained.relativePath)), true);

    await setMealType(peerDeps.db, mealId, '晚餐', deps.now());
    await controller.runNow();
    assert.equal(pushes.length, 2);
    assert.equal(pushes[1]!.base_revision, 1);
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

test('a never-authorized unsynced meal recycles files despite its pending outbox row', async context => {
  const { deps, mealId, first, read } = await twoPhotos(context);
  const { db, files } = deps;
  assert.deepEqual({ ...(await db.getFirstAsync<{ privacy_version: string | null; consented_at: number | null }>(
    'SELECT privacy_version,consented_at FROM sync_state WHERE id=1'))! }, { privacy_version: null, consented_at: null });
  assert.equal((await db.getFirstAsync<{ state: string }>("SELECT state FROM sync_outbox WHERE entity_type='meal' AND entity_id=?", [mealId]))?.state, 'pending');
  assert.equal(await db.getFirstAsync("SELECT 1 FROM sync_entity_versions WHERE entity_type='meal' AND entity_id=?", [mealId]), null);

  await removeMealPhoto(deps, mealId, first.id);
  assert.equal((await read()).meal?.nutrition?.kcal, 80);
  assert.equal(await files.exists(first.path), false);
  assert.equal(await files.exists(thumbRelativePath(first.path)), false);
  assert.equal((await db.getFirstAsync<{ state: string }>("SELECT state FROM sync_outbox WHERE entity_type='meal' AND entity_id=?", [mealId]))?.state, 'pending');
  await deferredStartupMaintenance(deps);
  const cloud = new MealPhotoCloud({ ...deps, ownerCurrent: () => true, authorized: async () => { throw new Error('unexpected sync'); } });
  try { await cloud.run(); } finally { await cloud.close(); }
  assert.equal(await files.exists(first.path), false);
  assert.equal(await files.exists(thumbRelativePath(first.path)), false);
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

test('a rejected photo restoration without readable files stays missing', async context => {
  const { deps, mealId, first } = await twoPhotos(context);
  const { db, files } = deps;
  const original = (await db.getFirstAsync<{ sha256: string }>('SELECT sha256 FROM meal_photos WHERE id=?', [first.id]))!;
  const remote: SyncRecord = { entity_type: 'meal', entity_id: mealId, revision: 1, deleted: false,
    payload: (await serializeEntity(db, 'meal', mealId)).payload };
  await db.runAsync('UPDATE sync_state SET privacy_version=?,consented_at=1 WHERE id=1', [HEALTH_SYNC_CONSENT_VERSION]);
  await removeMealPhoto(deps, mealId, first.id);
  const rejected = (await serializeEntity(db, 'meal', mealId)).payload;
  await files.remove(first.path);
  await files.remove(thumbRelativePath(first.path));
  await db.transaction(tx => withRemoteApplyGuard(tx, async () => {
    assert.equal(await applyRemoteRecord(tx, { ...remote, revision: 2 }, deps.now(), true, rejected,
      async (path, sha256, byteSize) => await files.exists(path)
        && await files.size(path) === byteSize && await files.sha256(path) === sha256
        && await files.exists(thumbRelativePath(path))), true);
  }));
  const restored = (await db.getFirstAsync<{ status: string; nutrition_deleted: number; sha256: string; relative_path: string }>(
    'SELECT status,nutrition_deleted,sha256,relative_path FROM meal_photos WHERE id=?', [first.id]))!;
  assert.deepEqual({ ...restored }, { status: 'missing', nutrition_deleted: 0, sha256: original.sha256, relative_path: first.path });
  assert.equal(await files.exists(first.path), false);
  assert.equal(await files.exists(thumbRelativePath(first.path)), false);
});

test('a rejected old local photo keeps its SHA separate and retains old files until the new cloud version is verified', async context => {
  const { env, deps, mealId, first } = await twoPhotos(context, true);
  const { db, files } = deps;
  const original = (await db.getFirstAsync<{ sha256: string }>('SELECT sha256 FROM meal_photos WHERE id=?', [first.id]))!;
  const remote: SyncRecord = { entity_type: 'meal', entity_id: mealId, revision: 1, deleted: false,
    payload: (await serializeEntity(db, 'meal', mealId)).payload };
  const newData = await readFile(await writeFakePhoto(env.srcDir, 'new-cloud.jpg', 4000));
  const newSha = createHash('sha256').update(newData).digest('hex');
  await db.runAsync('UPDATE sync_state SET privacy_version=?,consented_at=1 WHERE id=1', [HEALTH_SYNC_CONSENT_VERSION]);
  await removeMealPhoto(deps, mealId, first.id);
  const rejected = (await serializeEntity(db, 'meal', mealId)).payload;
  const photos = (remote.payload!.photos as Record<string, unknown>[]).map(photo => photo.id === first.id
    ? { ...photo, sha256: newSha, byte_size: newData.length } : photo);
  await db.transaction(tx => withRemoteApplyGuard(tx, async () => {
    assert.equal(await applyRemoteRecord(tx, { ...remote, revision: 2, payload: { ...remote.payload!, photos } },
      deps.now(), true, rejected, async (path, sha256, byteSize) => await files.exists(path)
        && await files.size(path) === byteSize && await files.sha256(path) === sha256), true);
  }));
  const restoredPath = `photos/cloud-sync/${first.id}-${newSha.slice(0, 16)}.jpg`;
  const pending = (await db.getFirstAsync<{ status: string; sha256: string; relative_path: string }>(
    'SELECT status,sha256,relative_path FROM meal_photos WHERE id=?', [first.id]))!;
  assert.deepEqual({ ...pending }, { status: 'missing', sha256: newSha, relative_path: first.path });
  assert.equal(await files.sha256(first.path), original.sha256, 'the old file must not be overwritten or relabelled');

  await db.runAsync('UPDATE sync_state SET bootstrap_complete=1,generation=1,privacy_version=? WHERE id=1', [HEALTH_SYNC_CONSENT_VERSION]);
  let failNotFound = true;
  let downloads = 0;
  const cloud = new MealPhotoCloud({ ...deps, ownerCurrent: () => true, authorized: async (path, body) => {
    assert.equal(path, '/v1/sync/photos/download');
    downloads++;
    if (failNotFound) throw new AccountError(404, 'photo_not_found');
    const offset = (body as { offset: number }).offset;
    const end = Math.min(offset + 192 * 1024, newData.length);
    return { offset: end, data: newData.subarray(offset, end).toString('base64'), sha256: newSha, byte_size: newData.length };
  } });
  try {
    // Download 404 + restart orphan sweep + background cleanup must all keep the old original and thumbnail.
    assert.equal(await cloud.restore(first.id), false);
    assert.equal(downloads, 1);
    await deferredStartupMaintenance(deps);
    await cloud.run();
    assert.equal(await files.exists(first.path), true, 'old original must survive 404 and restart cleanup');
    assert.equal(await files.exists(thumbRelativePath(first.path)), true, 'old thumbnail must survive 404 and restart cleanup');
    assert.equal(await files.sha256(first.path), original.sha256);

    // Once the new cloud photo downloads, passes integrity verification, and commits, recycle the unreferenced old files.
    failNotFound = false;
    assert.equal(await cloud.restore(first.id), true);
    assert.equal(downloads, 2);
    assert.equal(await files.sha256(restoredPath), newSha);
    assert.equal(await files.exists(thumbRelativePath(restoredPath)), true);
    const completed = (await db.getFirstAsync<{ status: string; relative_path: string }>(
      'SELECT status,relative_path FROM meal_photos WHERE id=?', [first.id]))!;
    assert.deepEqual({ ...completed }, { status: 'local_saved', relative_path: restoredPath });
    assert.equal(await files.exists(first.path), false, 'old unreferenced original should be recycled after new file commits');
    assert.equal(await files.exists(thumbRelativePath(first.path)), false, 'old unreferenced thumbnail should be recycled after new file commits');
  } finally { await cloud.close(); }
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
  const originalResult = (await db.getFirstAsync<{ result_json: string }>('SELECT result_json FROM ai_jobs WHERE id=?', [jobId!]))!.result_json;
  const addedPhoto = (await listMealPhotos(db, mealId)).find(photo => photo.id !== photoId)!;
  const snapshot = await serializeEntity(db, 'meal', mealId);
  const photos = snapshot.payload.photos as Record<string, unknown>[];
  await db.transaction(tx => withRemoteApplyGuard(tx, async () => {
    assert.equal(await applyRemoteRecord(tx, { entity_type: 'meal', entity_id: mealId, revision: 2, deleted: false,
      payload: { ...snapshot.payload, photos: photos.map(photo => photo.id === addedPhoto.id
        ? { ...photo, status: 'deleted', nutrition_deleted: true } : photo) } }, env.deps.now()), true);
  }));
  assert.equal((await editing.readRecordView(mealId)).meal?.nutrition?.kcal, 195);
  const discarded = (await db.getFirstAsync<{ result_json: string }>('SELECT result_json FROM ai_jobs WHERE id=?', [appended.jobId]))!;
  assert.equal(JSON.parse(discarded.result_json).append_review.status, 'discarded');
  assert.equal((await db.getFirstAsync<{ result_json: string }>('SELECT result_json FROM ai_jobs WHERE id=?', [jobId!]))!.result_json, originalResult);

  if (adoption === 'startup') assert.equal(await acceptAllPendingAppends(db, env.deps.now()), 0);
  else await assert.rejects(resolveAppend(db, mealId, appended.jobId, [0], env.deps.now()), /照片已删除/);
  const after = await editing.readRecordView(mealId);
  assert.equal(after.meal?.nutrition?.kcal, 195);
  assert.equal(after.record?.revision, before.record?.revision);
  assert.equal(await db.getFirstAsync(`SELECT 1 FROM food_items
    WHERE meal_id=? AND source_photo_id=? AND status='active'`, [mealId, addedPhoto.id]), null);
  const continued = await appendMealPhoto(env.deps, { ...input, clientOpId: `${adoption}-after-delete`, mealId,
    sourceUri: await writeFakePhoto(env.srcDir, `${adoption}-after-delete.jpg`, 3500) });
  await setPhotoTaskDescription(db, continued.jobId, '删除失效结果后可继续修改说明', env.deps.now());
  assert.equal(JSON.parse((await db.getFirstAsync<{ result_json: string }>(
    'SELECT result_json FROM ai_jobs WHERE id=?', [continued.jobId]))!.result_json).task_description, '删除失效结果后可继续修改说明');
  assert.equal((await editing.readRecordView(mealId)).meal?.nutrition?.kcal, 195);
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

for (const revokeBeforeDelete of [false, true]) {
  for (const status of ['conflict', 'duplicate'] as const) {
    test(`lost first-create ack then consent revoke (${revokeBeforeDelete ? 'revoke-before-delete' : 'delete-before-revoke'}, ${status} replay) retains and restores photo files`, async context => {
      const { env, deps, mealId, first, remaining, read } = await twoPhotos(context, true);
      const { db, files, now } = deps;
      const retainedSha = await files.sha256(remaining.relative_path);
      const initialPayload = (await serializeEntity(db, 'meal', mealId)).payload;
      const peerAuthoritative: SyncRecord = {
        entity_type: 'meal', entity_id: mealId, revision: 2, deleted: false,
        payload: {
          ...initialPayload,
          photos: (initialPayload.photos as Record<string, unknown>[]).map(photo =>
            photo.id === first.id ? { ...photo, status: 'deleted', nutrition_deleted: true } : photo),
          foods: (initialPayload.foods as Record<string, unknown>[]).map(food =>
            food.source_photo_id === first.id ? { ...food, status: 'deleted' } : food),
        },
      };

      let consentEnabled = true;
      const photoReceipt = randomUUID();
      let serverReceivedCreate = false;
      let loseFirstCreateAck = true;
      const controller = new CloudSyncController({
        db, files, ownerUserId: 'owner', datasetId: 'dataset', ownerCurrent: () => true,
        now, newId: randomUUID, deferAutomaticStart: true, accountScopedConsent: true,
        authorized: async (path, body, method) => {
          if (path === '/v1/sync/consent' && method === 'GET') {
            return { enabled: consentEnabled, can_revoke: consentEnabled, photo_receipt: consentEnabled ? photoReceipt : null };
          }
          if (path === '/v1/sync/consent' && method === 'POST') {
            consentEnabled = true;
            return { status: 'accepted' };
          }
          if (path === '/v1/sync/consent' && method === 'DELETE') {
            consentEnabled = false;
            return { enabled: false };
          }
          if (path === '/v1/sync/bootstrap') {
            return { snapshot_id: randomUUID(), generation: 1, cursor: 0, records: [], next_offset: null };
          }
          if (path === '/v1/sync/pull') {
            return { generation: 1, changes: [], next_cursor: (body as { cursor: number }).cursor, has_more: false };
          }
          assert.equal(path, '/v1/sync/push');
          const request = body as { operations: Record<string, unknown>[] };
          if (loseFirstCreateAck) {
            serverReceivedCreate = true;
            loseFirstCreateAck = false;
            throw new AccountError(503, 'network_timeout');
          }
          return {
            generation: 1,
            results: request.operations.map(op => ({
              operation_id: op.operation_id, entity_type: 'meal', entity_id: mealId,
              status, revision: 2, record: peerAuthoritative,
            })),
          };
        },
      });
      const cloud = new MealPhotoCloud({ ...deps, ownerCurrent: () => true, authorized: async () => { throw new Error('unexpected photo backup'); } });
      try {
        env.clock.t += 60_000;
        await controller.grantConsent();
        await controller.runNow();
        assert.equal(serverReceivedCreate, true);
        // First create ack was lost: local device has no confirmed version for this meal.
        assert.equal(await db.getFirstAsync("SELECT 1 FROM sync_entity_versions WHERE entity_type='meal' AND entity_id=?", [mealId]), null);

        if (revokeBeforeDelete) {
          await controller.revokeConsent();
          await removeMealPhoto(deps, mealId, remaining.id);
        } else {
          await removeMealPhoto(deps, mealId, remaining.id);
          await controller.revokeConsent();
        }
        assert.equal((await read()).meal?.nutrition?.kcal, 195);
        assert.equal(await files.exists(remaining.relative_path), true, 'original must be retained while revoked');
        assert.equal(await files.exists(thumbRelativePath(remaining.relative_path)), true, 'thumbnail must be retained while revoked');

        await deferredStartupMaintenance(deps);
        await cloud.run();
        assert.equal(await files.exists(remaining.relative_path), true, 'startup and background cleanup must keep original');
        assert.equal(await files.exists(thumbRelativePath(remaining.relative_path)), true, 'startup and background cleanup must keep thumbnail');

        env.clock.t += 60_000;
        await controller.grantConsent();
        await controller.runNow();
        const restored = await read();
        assert.equal(restored.meal?.nutrition?.kcal, 80);
        assert.deepEqual((await listMealPhotos(db, mealId)).map(photo => photo.id), [remaining.id]);
        const photoRow = await db.getFirstAsync<{ status: string; nutrition_deleted: number }>(
          'SELECT status,nutrition_deleted FROM meal_photos WHERE id=?', [remaining.id]);
        assert.deepEqual({ ...photoRow }, { status: 'local_saved', nutrition_deleted: 0 });
        assert.ok((await files.readBase64!(remaining.relative_path)).length > 0);
        assert.ok((await files.readBase64!(thumbRelativePath(remaining.relative_path))).length > 0);
        assert.equal(await files.sha256(remaining.relative_path), retainedSha);
      } finally { await controller.close(); await cloud.close(); }
    });
  }
}

test('corrupt legacy result_json does not stall a sync page with a photo removal and weight entry', async context => {
  const { deps, mealId, first, remaining, read } = await twoPhotos(context, true);
  const { db, now } = deps;
  const corruptRaw = '{corrupt-legacy-json';
  await db.runAsync('UPDATE ai_jobs SET result_json=?,raw_content_excerpt=? WHERE id=?',
    [corruptRaw, 'raw-excerpt', first.jobId]);
  await db.runAsync('UPDATE sync_state SET bootstrap_complete=1,generation=1,privacy_version=? WHERE id=1', [HEALTH_SYNC_CONSENT_VERSION]);
  await db.runAsync('DELETE FROM sync_outbox');

  const initialPayload = (await serializeEntity(db, 'meal', mealId)).payload;
  const deletedFirstPayload = {
    ...initialPayload,
    photos: (initialPayload.photos as Record<string, unknown>[]).map(photo =>
      photo.id === first.id ? { ...photo, status: 'deleted', nutrition_deleted: true } : photo),
    foods: (initialPayload.foods as Record<string, unknown>[]).map(food =>
      food.source_photo_id === first.id ? { ...food, status: 'deleted' } : food),
  };
  const weightId = randomUUID();
  let pulled = false;
  const controller = new CloudSyncController({
    db, ownerUserId: 'owner', datasetId: 'dataset', ownerCurrent: () => true,
    now, newId: randomUUID, deferAutomaticStart: true,
    authorized: async (path, body) => {
      assert.equal(path, '/v1/sync/pull');
      const request = body as { cursor: number };
      if (pulled) return { generation: 1, changes: [], next_cursor: request.cursor, has_more: false };
      pulled = true;
      return {
        generation: 1,
        changes: [
          { cursor: 1, entity_type: 'meal', entity_id: mealId, revision: 2, deleted: false, payload: deletedFirstPayload },
          {
            cursor: 2, entity_type: 'weight_entry', entity_id: weightId, revision: 1, deleted: false,
            payload: {
              schema_version: 1,
              weight: { id: weightId, measured_at: now(), weight_kg: 63.4, source: 'manual', created_at: now(), updated_at: now(), deleted_at: null },
            },
          },
        ],
        next_cursor: 2,
        has_more: false,
      };
    },
  });
  try {
    await controller.runNow();
    const state = (await db.getFirstAsync<{ cursor: number; last_status: string; last_error: string | null }>(
      'SELECT cursor,last_status,last_error FROM sync_state WHERE id=1'))!;
    assert.deepEqual({ ...state }, { cursor: 2, last_status: 'idle', last_error: null });
    const jobRow = (await db.getFirstAsync<{ result_json: string; raw_content_excerpt: string | null }>(
      'SELECT result_json,raw_content_excerpt FROM ai_jobs WHERE id=?', [first.jobId]))!;
    assert.equal(jobRow.result_json, corruptRaw, 'unparseable legacy JSON must be preserved verbatim');
    assert.equal(jobRow.raw_content_excerpt, 'raw-excerpt');
    assert.equal((await read()).meal?.nutrition?.kcal, 80);
    assert.deepEqual((await listMealPhotos(db, mealId)).map(photo => photo.id), [remaining.id]);
    const weights = await listWeightHistory(db);
    assert.equal(weights.length, 1);
    assert.equal(weights[0]!.id, weightId);
    assert.equal(weights[0]!.weight_kg, 63.4);
  } finally { await controller.close(); }
});

test('missing thumbnail alone keeps valid original readable on rejection and allows offline thumbnail rebuild', async context => {
  const { deps, mealId, first, remaining, read } = await twoPhotos(context, true);
  const { db, files, now } = deps;
  const originalSha = await files.sha256(first.path);
  const remote: SyncRecord = {
    entity_type: 'meal', entity_id: mealId, revision: 2, deleted: false,
    payload: (await serializeEntity(db, 'meal', mealId)).payload,
  };
  await db.runAsync('UPDATE sync_state SET bootstrap_complete=1,generation=1,privacy_version=?,consented_at=1 WHERE id=1', [HEALTH_SYNC_CONSENT_VERSION]);
  await db.runAsync("INSERT INTO sync_entity_versions(entity_type,entity_id,revision,updated_at) VALUES('meal',?,1,?)", [mealId, now()]);
  await removeMealPhoto(deps, mealId, first.id);
  // Remove ONLY the thumbnail while keeping the verified original intact.
  await files.remove(thumbRelativePath(first.path));
  assert.equal(await files.exists(first.path), true);
  assert.equal(await files.exists(thumbRelativePath(first.path)), false);

  const controller = new CloudSyncController({
    db, files, ownerUserId: 'owner', datasetId: 'dataset', ownerCurrent: () => true,
    now, newId: randomUUID, deferAutomaticStart: true,
    authorized: async (path, body) => {
      const request = body as { operations: Record<string, unknown>[]; cursor: number };
      if (path === '/v1/sync/pull') return { generation: 1, changes: [], next_cursor: request.cursor, has_more: false };
      return {
        generation: 1,
        results: request.operations.map(op => ({
          operation_id: op.operation_id, entity_type: 'meal', entity_id: mealId,
          status: 'conflict', revision: 2, record: remote,
        })),
      };
    },
  });
  const cloud = new MealPhotoCloud({
    ...deps, ownerCurrent: () => true,
    authorized: async () => { throw new Error('must not call network when rebuilding local thumbnail'); },
  });
  try {
    await controller.runNow();
    const restored = (await db.getFirstAsync<{ status: string; nutrition_deleted: number }>(
      'SELECT status,nutrition_deleted FROM meal_photos WHERE id=?', [first.id]))!;
    assert.deepEqual({ ...restored }, { status: 'local_saved', nutrition_deleted: 0 });
    assert.equal((await read()).meal?.nutrition?.kcal, 275);
    assert.equal(await files.sha256(first.path), originalSha);

    // Disable sync: detail still sees local_saved original for fallback, and thumbnail can be rebuilt offline.
    await db.runAsync('UPDATE sync_state SET disabled=1,privacy_version=NULL,consented_at=NULL WHERE id=1');
    const photosWhileDisabled = await listMealPhotos(db, mealId);
    assert.equal(photosWhileDisabled.find(p => p.id === first.id)?.status, 'local_saved');
    assert.equal(await cloud.restore(first.id), true);
    assert.equal(await files.exists(thumbRelativePath(first.path)), true);
    assert.equal(await files.sha256(thumbRelativePath(first.path)), originalSha);

    // When the original itself is truly missing (even if thumbnail exists), rejected restore stays missing.
    await db.runAsync('UPDATE sync_state SET disabled=0,privacy_version=?,consented_at=1 WHERE id=1', [HEALTH_SYNC_CONSENT_VERSION]);
    await removeMealPhoto(deps, mealId, remaining.id);
    await files.remove(remaining.relative_path);
    assert.equal(await files.exists(remaining.relative_path), false);
    assert.equal(await files.exists(thumbRelativePath(remaining.relative_path)), true);
    const rejectedRemaining = (await serializeEntity(db, 'meal', mealId)).payload;
    await db.transaction(tx => withRemoteApplyGuard(tx, async () => {
      assert.equal(await applyRemoteRecord(tx, { ...remote, revision: 3 }, now(), true, rejectedRemaining,
        async (path, sha256, byteSize) => await files.exists(path)
          && await files.size(path) === byteSize && await files.sha256(path) === sha256), true);
    }));
    const missingRow = (await db.getFirstAsync<{ status: string; nutrition_deleted: number }>(
      'SELECT status,nutrition_deleted FROM meal_photos WHERE id=?', [remaining.id]))!;
    assert.deepEqual({ ...missingRow }, { status: 'missing', nutrition_deleted: 0 });
  } finally { await controller.close(); await cloud.close(); }
});
