import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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
import { MIGRATIONS } from '../src/infrastructure/persistence/migrations.ts';
import { recognizeLatestPhoto, seedLegacyReview } from './helpers/explicitRecognition.ts';
import { makeEnv, makeTempDir, nodeFileOps, okCompletion, openNodeDb, VALID_RECOGNITION, writeFakePhoto } from './helpers/nodeAdapters.ts';
import { thumbRelativePath } from '../src/domain/photos/photoPaths.ts';

const vegetables = '炒杂蔬';
const recognition = JSON.parse(VALID_RECOGNITION);
const vegetablesRecognition = JSON.stringify({
  ...recognition, food_items: [{ ...recognition.food_items[0], display_name: vegetables, kcal: 80, protein_g: 8, fat_g: 4, carbs_g: 3 }],
});

async function withinStage<T>(stage: string, promise: Promise<T>, timeoutMs = 1000): Promise<T> {
  let timeout!: ReturnType<typeof setTimeout>;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error(`timed out waiting for ${stage}`)), timeoutMs);
      }),
    ]);
  } finally { clearTimeout(timeout); }
}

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

test('upgraded v23 legacy offline photo-only deletion restores both photos and 275 kcal when server rejects it', async context => {
  const tmp = makeTempDir('legacy-v23-photo-delete-');
  context.after(tmp.cleanup);
  const dbPath = join(tmp.dir, 'legacy.sqlite');
  const files = nodeFileOps(join(tmp.dir, 'files'));
  const mealId = randomUUID();
  const photo1 = randomUUID();
  const photo2 = randomUUID();
  const job1 = randomUUID();
  const job2 = randomUUID();
  const food1 = randomUUID();
  const food2 = randomUUID();
  const path1 = `photos/private/${photo1}.jpg`;
  const path2 = `photos/private/${photo2}.jpg`;
  const src1 = await writeFakePhoto(tmp.dir, 'legacy1.jpg', 2200);
  const src2 = await writeFakePhoto(tmp.dir, 'legacy2.jpg', 2600);
  await files.copyIn(src1, path1);
  await files.copyIn(src1, thumbRelativePath(path1));
  await files.copyIn(src2, path2);
  await files.copyIn(src2, thumbRelativePath(path2));
  const sha1 = await files.sha256(path1);
  const size1 = await files.size(path1);
  const sha2 = await files.sha256(path2);
  const size2 = await files.size(path2);
  const now = 1_700_000_000_000;

  // Seed a real v23 SQLite database (before v24 nutrition_deleted, v25 photo_removal_blocked, v26 official)
  // and create a pending legacy photo-only delete outbox operation.
  const raw = new DatabaseSync(dbPath);
  raw.exec('PRAGMA foreign_keys=ON; CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY,applied_at INTEGER NOT NULL)');
  for (const migration of MIGRATIONS.filter(m => m.version <= 23)) {
    raw.exec('BEGIN IMMEDIATE');
    raw.exec(migration.sql);
    raw.prepare('INSERT INTO schema_migrations VALUES(?,?)').run(migration.version, now);
    raw.exec('COMMIT');
  }
  raw.prepare(`INSERT INTO sync_state(id,owner_user_id,dataset_id,device_id,cursor,generation,privacy_version,consented_at,bootstrap_complete,applying_remote,updated_at)
    VALUES(1,'owner','dataset','device',1,1,?,?,1,1,?)`).run(HEALTH_SYNC_CONSENT_VERSION, now, now);
  raw.prepare(`INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,meal_type,status,revision,created_at,updated_at,user_description)
    VALUES(?,?,?,?,?,'早餐','completed',1,?,?,NULL)`).run(mealId, 'op-1', now, 480, '2026-12-04', now, now);
  raw.prepare(`INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,width,height,capture_source,status,created_at)
    VALUES(?,?,?,?,?,10,10,'camera','local_saved',?)`).run(photo1, mealId, path1, sha1, size1, now);
  raw.prepare(`INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,width,height,capture_source,status,created_at)
    VALUES(?,?,?,?,?,10,10,'camera','local_saved',?)`).run(photo2, mealId, path2, sha2, size2, now + 1);
  raw.prepare(`INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,attempts,model,prompt_version,result_json,created_at,updated_at)
    VALUES(?,?,'recognize_photo',?,?,'completed',1,'test','v1',?,?,?)`).run(job1, `job:${job1}`, mealId, photo1, VALID_RECOGNITION, now, now);
  raw.prepare(`INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,attempts,model,prompt_version,result_json,created_at,updated_at)
    VALUES(?,?,'recognize_photo',?,?,'completed',1,'test','v1',?,?,?)`).run(job2, `job:${job2}`, mealId, photo2, vegetablesRecognition, now + 1, now + 1);
  raw.prepare(`INSERT INTO food_items(id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,
    source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index,intake_ratio)
    VALUES(?,?,1,'米饭','active',195,160,230,4,1,42,'database','rice','1','',?,?,?,0,1)`).run(food1, mealId, now, photo1, job1);
  raw.prepare(`INSERT INTO food_items(id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,
    source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index,intake_ratio)
    VALUES(?,?,1,?,'active',80,60,100,8,4,3,'database','veg','1','',?,?,?,0,1)`).run(food2, mealId, vegetables, now + 1, photo2, job2);
  raw.prepare("INSERT INTO sync_entity_versions(entity_type,entity_id,revision,updated_at) VALUES('meal',?,1,?)").run(mealId, now);
  raw.exec('UPDATE sync_state SET applying_remote=0 WHERE id=1');
  // Legacy v23 offline photo-only deletion (no nutrition_deleted column existed in v23).
  raw.prepare("UPDATE meal_photos SET status='deleted' WHERE id=?").run(photo1);
  const outboxBefore = raw.prepare("SELECT payload_json FROM sync_outbox WHERE entity_type='meal' AND entity_id=?").get(mealId) as { payload_json: string | null } | undefined;
  assert.ok(outboxBefore, 'v23 trigger should enqueue pending outbox row');
  raw.close();

  // Upgrade real SQLite to v26.
  const opened = await openNodeDb(dbPath);
  context.after(opened.close);
  assert.equal((await opened.db.getFirstAsync<{ v: number }>('SELECT MAX(version) v FROM schema_migrations'))?.v, MIGRATIONS.length);
  await serializeDirtyOutbox(opened.db, now + 2);
  const serialized = JSON.parse((await opened.db.getFirstAsync<{ payload_json: string }>(
    "SELECT payload_json FROM sync_outbox WHERE entity_type='meal' AND entity_id=?", [mealId]))!.payload_json);
  const deletedDescriptor = (serialized.photos as Record<string, unknown>[]).find(p => p.id === photo1)!;
  assert.equal(deletedDescriptor.status, 'deleted');
  assert.equal('nutrition_deleted' in deletedDescriptor, false, 'legacy v23 photo delete must not carry nutrition_deleted');

  // Server rejects the legacy delete because photo_removal_blocked=true is saved on cloud.
  const serverRecord: SyncRecord = {
    entity_type: 'meal', entity_id: mealId, revision: 2, deleted: false,
    payload: {
      ...serialized,
      photo_removal_blocked: true,
      meal: { ...(serialized.meal as Record<string, unknown>), meal_type: '午餐' },
      photos: (serialized.photos as Record<string, unknown>[]).map(p => ({ ...p, status: 'local_saved' })),
    },
  };
  const controller = new CloudSyncController({
    db: opened.db, files, ownerUserId: 'owner', datasetId: 'dataset', ownerCurrent: () => true,
    now: () => now + 10, newId: randomUUID, deferAutomaticStart: true,
    authorized: async (path, body) => {
      const request = body as { operations: Record<string, unknown>[]; cursor: number };
      if (path === '/v1/sync/pull') return { generation: 1, changes: [], next_cursor: request.cursor, has_more: false };
      return {
        generation: 1,
        results: request.operations.map(op => ({
          operation_id: op.operation_id, entity_type: 'meal', entity_id: mealId,
          status: 'conflict', revision: 2, record: serverRecord,
        })),
      };
    },
  });
  try {
    await controller.runNow();
    const photos = await listMealPhotos(opened.db, mealId);
    assert.deepEqual(photos.map(p => [p.id, p.status]), [[photo1, 'local_saved'], [photo2, 'local_saved']]);
    const view = await createMealEditing({ db: opened.db, now: () => now + 10, tzOffsetMin: () => 480 }).readRecordView(mealId);
    assert.equal(view.meal?.nutrition?.kcal, 275);
    assert.equal(view.record?.meal_type, '午餐');
  } finally { await controller.close(); }
});

for (const status of ['conflict', 'duplicate'] as const) {
  test(`rejected photo deletion (${status}) preserves and restores local description and original recognition details`, async context => {
    const { deps, mealId, first, remaining, appendJobId, read } = await twoPhotos(context, true);
    const { db, files, now } = deps;
    const richRemainingResult = JSON.stringify({
      ...JSON.parse(vegetablesRecognition),
      task_description: '本机第二张照片说明',
      uncertainty_notes: ['少油清炒'],
      excluded_items: [{ display_name: '蘸料', visual_evidence: '角落小碟', exclusion_reason: '仅少量蘸取' }],
      raw_response: '{"model":"local-raw-remaining"}',
      append_review: { status: 'accepted', baseRevision: 1, selectedIndices: [0] },
    });
    await db.runAsync('UPDATE ai_jobs SET result_json=?,raw_content_excerpt=? WHERE id=?',
      [richRemainingResult, 'remaining-excerpt', appendJobId]);
    await db.runAsync('UPDATE sync_state SET bootstrap_complete=1,generation=1,privacy_version=?,consented_at=1 WHERE id=1', [HEALTH_SYNC_CONSENT_VERSION]);
    await db.runAsync("INSERT INTO sync_entity_versions(entity_type,entity_id,revision,updated_at) VALUES('meal',?,1,?)", [mealId, now()]);
    const retainedSha = await files.sha256(remaining.relative_path);
    const basePayload = (await serializeEntity(db, 'meal', mealId)).payload;
    const peerAuthoritative: SyncRecord = {
      entity_type: 'meal', entity_id: mealId, revision: 2, deleted: false,
      payload: {
        ...basePayload,
        photos: (basePayload.photos as Record<string, unknown>[]).map(photo =>
          photo.id === first.id ? { ...photo, status: 'deleted', nutrition_deleted: true } : photo),
        foods: (basePayload.foods as Record<string, unknown>[]).map(food =>
          food.source_photo_id === first.id ? { ...food, status: 'deleted' } : food),
      },
    };

    await removeMealPhoto(deps, mealId, remaining.id);
    // While awaiting server confirmation, local-only notes and recognition details stay recoverable by photo ID
    // and never leave the device in sync payloads.
    const pendingJob = (await db.getFirstAsync<{ result_json: string; raw_content_excerpt: string | null }>(
      'SELECT result_json,raw_content_excerpt FROM ai_jobs WHERE id=?', [appendJobId]))!;
    assert.equal(pendingJob.result_json, richRemainingResult);
    assert.equal(pendingJob.raw_content_excerpt, 'remaining-excerpt');
    await serializeDirtyOutbox(db, now());
    const outboxJson = (await db.getFirstAsync<{ payload_json: string }>(
      "SELECT payload_json FROM sync_outbox WHERE entity_type='meal' AND entity_id=?", [mealId]))!.payload_json;
    assert.equal(outboxJson.includes('本机第二张照片说明'), false);
    assert.equal(outboxJson.includes('local-raw-remaining'), false);
    assert.equal(outboxJson.includes('remaining-excerpt'), false);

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
            status, revision: 2, record: peerAuthoritative,
          })),
        };
      },
    });
    try {
      await controller.runNow();
      const restored = await read();
      assert.equal(restored.meal?.nutrition?.kcal, 80);
      assert.deepEqual((await listMealPhotos(db, mealId)).map(p => [p.id, p.status]), [[remaining.id, 'local_saved']]);
      assert.equal(await files.exists(remaining.relative_path), true);
      assert.equal(await files.exists(thumbRelativePath(remaining.relative_path)), true);
      assert.equal(await files.sha256(remaining.relative_path), retainedSha);
      const recoveredJob = (await db.getFirstAsync<{ result_json: string; raw_content_excerpt: string | null }>(
        'SELECT result_json,raw_content_excerpt FROM ai_jobs WHERE id=?', [appendJobId]))!;
      assert.equal(recoveredJob.result_json, richRemainingResult);
      assert.equal(recoveredJob.raw_content_excerpt, 'remaining-excerpt');
      const parsedRecovered = JSON.parse(recoveredJob.result_json);
      assert.equal(parsedRecovered.task_description, '本机第二张照片说明');
      assert.equal(parsedRecovered.food_items[0].display_name, vegetables);
      assert.deepEqual(parsedRecovered.uncertainty_notes, ['少油清炒']);
      assert.equal(parsedRecovered.excluded_items[0].display_name, '蘸料');
      assert.equal(parsedRecovered.raw_response, '{"model":"local-raw-remaining"}');
    } finally { await controller.close(); }
  });
}

test('confirmed photo deletion clears only that photo attributed fields and keeps remaining photo local fields', async context => {
  const { deps, mealId, first, appendJobId } = await twoPhotos(context, true);
  const { db, files, now } = deps;
  const firstRich = JSON.stringify({
    ...recognition,
    task_description: '第一张本机说明',
    uncertainty_notes: ['大碗米饭'],
    raw_response: '{"model":"first-raw"}',
  });
  await db.runAsync('UPDATE ai_jobs SET result_json=?,raw_content_excerpt=? WHERE id=?',
    [firstRich, 'first-excerpt', first.jobId]);
  await db.runAsync('UPDATE sync_state SET bootstrap_complete=1,generation=1,privacy_version=?,consented_at=1 WHERE id=1', [HEALTH_SYNC_CONSENT_VERSION]);
  await db.runAsync("INSERT INTO sync_entity_versions(entity_type,entity_id,revision,updated_at) VALUES('meal',?,1,?)", [mealId, now()]);
  const remainingBefore = (await db.getFirstAsync<{ result_json: string }>('SELECT result_json FROM ai_jobs WHERE id=?', [appendJobId]))!.result_json;

  await removeMealPhoto(deps, mealId, first.id);
  // Before server confirmation, first photo's local fields remain recoverable.
  assert.equal((await db.getFirstAsync<{ result_json: string }>('SELECT result_json FROM ai_jobs WHERE id=?', [first.jobId]))!.result_json, firstRich);

  let sentJson = '';
  const controller = new CloudSyncController({
    db, files, ownerUserId: 'owner', datasetId: 'dataset', ownerCurrent: () => true,
    now, newId: randomUUID, deferAutomaticStart: true,
    authorized: async (path, body) => {
      const request = body as { operations: { operation_id: string; payload: Record<string, unknown> }[]; cursor: number };
      if (path === '/v1/sync/pull') return { generation: 1, changes: [], next_cursor: request.cursor, has_more: false };
      sentJson = JSON.stringify(request.operations);
      return {
        generation: 1,
        results: request.operations.map(op => ({
          operation_id: op.operation_id, entity_type: 'meal', entity_id: mealId,
          status: 'accepted', revision: 2,
        })),
      };
    },
  });
  try {
    await controller.runNow();
    assert.equal(sentJson.includes('第一张本机说明'), false);
    assert.equal(sentJson.includes('first-raw'), false);
    assert.equal(sentJson.includes('这是第二张照片的说明'), false);
    const cleared = (await db.getFirstAsync<{ result_json: string; raw_content_excerpt: string | null }>(
      'SELECT result_json,raw_content_excerpt FROM ai_jobs WHERE id=?', [first.jobId]))!;
    assert.notEqual(cleared.result_json, null, 'must not wipe the whole result_json');
    const parsedCleared = JSON.parse(cleared.result_json);
    assert.equal(parsedCleared.task_description, undefined);
    assert.equal(parsedCleared.food_items, undefined);
    assert.equal(parsedCleared.raw_response, undefined);
    assert.equal(parsedCleared.uncertainty_notes, undefined);
    assert.equal(cleared.raw_content_excerpt, null);
    assert.equal((await db.getFirstAsync<{ result_json: string }>('SELECT result_json FROM ai_jobs WHERE id=?', [appendJobId]))!.result_json, remainingBefore);
    assert.equal(JSON.parse(remainingBefore).task_description, '这是第二张照片的说明');
  } finally { await controller.close(); }
});

for (const { status, merged } of [
  { status: 'accepted', merged: false },
  { status: 'accepted', merged: true },
  { status: 'duplicate', merged: false },
  { status: 'duplicate', merged: true },
  { status: 'conflict', merged: true },
] as const) {
test(`a confirmed ${status} (${merged ? 'merged' : 'matching'} receipt) recycles only its deleted photo while a newer meal-type edit remains pending and retryable`, async context => {
  const { env, deps, mealId, first, remaining, appendJobId, read } = await twoPhotos(context, true);
  const { db, files, now } = deps;
  type MealOperation = {
    operation_id: string;
    payload: { meal: Record<string, unknown>; photos: Record<string, unknown>[]; foods: Record<string, unknown>[] };
  };
  const firstRich = JSON.stringify({
    ...recognition,
    task_description: '第一张待清理说明',
    uncertainty_notes: ['第一张原始不确定性'],
    raw_response: '{"model":"first-conflict-raw"}',
  });
  await db.runAsync('UPDATE ai_jobs SET result_json=?,raw_content_excerpt=? WHERE id=?',
    [firstRich, 'first-conflict-excerpt', first.jobId]);
  const remainingBefore = (await db.getFirstAsync<{ result_json: string; raw_content_excerpt: string | null }>(
    'SELECT result_json,raw_content_excerpt FROM ai_jobs WHERE id=?', [appendJobId]))!;
  await db.runAsync('UPDATE sync_state SET bootstrap_complete=1,generation=1,privacy_version=?,consented_at=1 WHERE id=1', [HEALTH_SYNC_CONSENT_VERSION]);
  await db.runAsync("INSERT INTO sync_entity_versions(entity_type,entity_id,revision,updated_at) VALUES('meal',?,1,?)", [mealId, now()]);
  assert.equal((await read()).meal?.nutrition?.kcal, 275);

  await removeMealPhoto(deps, mealId, first.id);
  assert.equal((await read()).meal?.nutrition?.kcal, 80);
  assert.equal(await files.exists(first.path), true, 'unconfirmed deletion must retain the original');
  assert.equal(await files.exists(thumbRelativePath(first.path)), true, 'unconfirmed deletion must retain the thumbnail');
  assert.equal((await db.getFirstAsync<{ result_json: string }>('SELECT result_json FROM ai_jobs WHERE id=?', [first.jobId]))!.result_json, firstRich);

  let announceFirst!: () => void;
  const firstSent = new Promise<void>(resolve => { announceFirst = resolve; });
  let releaseFirst!: () => void;
  const firstHeld = new Promise<void>(resolve => { releaseFirst = resolve; });
  let firstOperation: MealOperation | undefined;
  const pushed: MealOperation[] = [];
  let cleanup: Promise<void> | undefined;
  const cloud = new MealPhotoCloud({ ...deps, ownerCurrent: () => true, authorized: async () => { throw new Error('unexpected photo backup'); } });
  const controller = new CloudSyncController({
    db, files, ownerUserId: 'owner', datasetId: 'dataset', ownerCurrent: () => true,
    now, newId: randomUUID, deferAutomaticStart: true,
    afterSync: () => { cleanup = cloud.run(); },
    authorized: async (path, body) => {
      const request = body as { operations: MealOperation[]; cursor: number };
      if (path === '/v1/sync/pull') return { generation: 1, changes: [], next_cursor: request.cursor, has_more: false };
      assert.equal(path, '/v1/sync/push');
      const operation = request.operations[0]!;
      pushed.push(operation);
      if (pushed.length === 1) {
        firstOperation = operation;
        const deleted = operation.payload.photos.find(photo => photo.id === first.id);
        assert.equal(deleted?.status, 'deleted');
        assert.equal(deleted?.nutrition_deleted, true);
        announceFirst();
        await firstHeld;
        return {
          generation: 1,
          results: [{
            operation_id: operation.operation_id, entity_type: 'meal', entity_id: mealId,
            status, revision: 2,
            record: {
              entity_type: 'meal', entity_id: mealId, revision: 2, deleted: false,
              payload: merged ? {
                ...operation.payload,
                meal: { ...operation.payload.meal, meal_type: '午餐', revision: 2 },
                photos: operation.payload.photos.map(photo => photo.id === first.id
                  ? { ...photo, status: 'deleted', nutrition_deleted: true } : photo),
                foods: operation.payload.foods.map(food => food.source_photo_id === first.id
                  ? { ...food, status: 'deleted' } : food),
              } : operation.payload,
            },
          }],
        };
      }
      if (pushed.length === 2) throw new Error('synthetic meal-type sync failure');
      return {
        generation: 1,
        results: [{ operation_id: operation.operation_id, entity_type: 'meal', entity_id: mealId, status: 'accepted', revision: 3 }],
      };
    },
  });
  try {
    const running = controller.runNow();
    try {
      await withinStage('first delete request', firstSent);
      await setMealType(db, mealId, '晚餐', now() + 1);
    } finally { releaseFirst(); }
    await running;
    assert.equal(pushed.length, 2, 'the newer meal-type edit must have been attempted and failed');
    assert.notEqual(pushed[1]!.operation_id, firstOperation!.operation_id);
    assert.equal(pushed[1]!.payload.meal.meal_type, '晚餐');
    const pending = (await db.getFirstAsync<{ state: string; payload_json: string }>(
      "SELECT state,payload_json FROM sync_outbox WHERE entity_type='meal' AND entity_id=?", [mealId]))!;
    assert.equal(pending.state, 'pending');
    assert.equal(JSON.parse(pending.payload_json).meal.meal_type, '晚餐');
    assert.equal((await read()).record?.meal_type, '晚餐');

    await cleanup;
    assert.equal(await files.exists(first.path), false, 'confirmed original must be recycled despite the pending edit');
    assert.equal(await files.exists(thumbRelativePath(first.path)), false, 'confirmed thumbnail must be recycled despite the pending edit');
    assert.equal(await files.exists(remaining.relative_path), true);
    assert.equal(await files.exists(thumbRelativePath(remaining.relative_path)), true);
    const cleared = (await db.getFirstAsync<{ result_json: string; raw_content_excerpt: string | null }>(
      'SELECT result_json,raw_content_excerpt FROM ai_jobs WHERE id=?', [first.jobId]))!;
    assert.notEqual(cleared.result_json, null, 'field-level cleanup must not delete the whole JSON result');
    const parsed = JSON.parse(cleared.result_json);
    for (const field of ['food_items', 'task_description', 'uncertainty_notes', 'raw_response']) assert.equal(parsed[field], undefined);
    assert.equal(cleared.raw_content_excerpt, null);
    const remainingAfter = await db.getFirstAsync<{ result_json: string; raw_content_excerpt: string | null }>(
      'SELECT result_json,raw_content_excerpt FROM ai_jobs WHERE id=?', [appendJobId]);
    assert.equal(remainingAfter?.result_json, remainingBefore.result_json);
    assert.equal(remainingAfter?.raw_content_excerpt, remainingBefore.raw_content_excerpt);
    assert.deepEqual((await listMealPhotos(db, mealId)).map(photo => photo.id), [remaining.id]);
    assert.equal((await read()).meal?.nutrition?.kcal, 80);

    // The next cycle retries the preserved edit rather than losing it with the confirmed photo cleanup.
    env.clock.t += 60_000;
    await controller.runNow('manual');
    assert.equal(pushed.length, 3);
    assert.equal(pushed[2]!.payload.meal.meal_type, '晚餐');
    assert.equal(await db.getFirstAsync("SELECT 1 FROM sync_outbox WHERE entity_type='meal' AND entity_id=?", [mealId]), null);
    assert.equal((await read()).record?.meal_type, '晚餐');
    assert.equal((await read()).meal?.nutrition?.kcal, 80);
  } finally { await controller.close(); await cloud.close(); }
});
}

for (const status of ['accepted', 'duplicate'] as const) {
  for (const pullFails of [false, true]) {
test(`an unchanged ${status} confirmation survives a later edit and failed push (post-confirmation pull ${pullFails ? 'failed' : 'succeeded'})`, async context => {
  const { env, deps, mealId, first, remaining, appendJobId, read } = await twoPhotos(context, true);
  const { db, now } = deps;
  const firstRich = JSON.stringify({ ...recognition, task_description: '确认后才编辑的第一张说明', raw_response: '{"model":"unchanged-raw"}' });
  await db.runAsync('UPDATE ai_jobs SET result_json=?,raw_content_excerpt=? WHERE id=?', [firstRich, 'unchanged-excerpt', first.jobId]);
  const remainingBefore = (await db.getFirstAsync<{ result_json: string }>('SELECT result_json FROM ai_jobs WHERE id=?', [appendJobId]))!.result_json;
  await db.runAsync('UPDATE sync_state SET bootstrap_complete=1,generation=1,privacy_version=?,consented_at=1 WHERE id=1', [HEALTH_SYNC_CONSENT_VERSION]);
  await db.runAsync("INSERT INTO sync_entity_versions(entity_type,entity_id,revision,updated_at) VALUES('meal',?,1,?)", [mealId, now()]);
  await removeMealPhoto(deps, mealId, first.id);

  let announceRecyclerRead!: () => void;
  const recyclerRead = new Promise<void>(resolve => { announceRecyclerRead = resolve; });
  let releaseRecycler!: () => void;
  const recyclerHeld = new Promise<void>(resolve => { releaseRecycler = resolve; });
  let announceRemoved!: () => void;
  const removed = new Promise<void>(resolve => { announceRemoved = resolve; });
  let onlineCalls = 0;
  const files = {
    ...deps.files,
    remove: async (path: string) => {
      await deps.files.remove(path);
      if (!await deps.files.exists(first.path) && !await deps.files.exists(thumbRelativePath(first.path))) announceRemoved();
    },
  };
  const cloud = new MealPhotoCloud({
    ...deps, files, ownerCurrent: () => true,
    online: async () => {
      onlineCalls++;
      if (onlineCalls === 1) {
        announceRecyclerRead();
        await recyclerHeld;
      }
      return false;
    },
    authorized: async () => { throw new Error('unexpected photo backup'); },
  });

  let announceFirst!: () => void;
  const firstSent = new Promise<void>(resolve => { announceFirst = resolve; });
  let releaseFirst!: () => void;
  const firstHeld = new Promise<void>(resolve => { releaseFirst = resolve; });
  let pushes = 0;
  const controller = new CloudSyncController({
    db, files, ownerUserId: 'owner', datasetId: 'dataset', ownerCurrent: () => true,
    now, newId: randomUUID, deferAutomaticStart: true,
    afterSync: () => cloud.start(),
    authorized: async (path, body) => {
      const request = body as { operations: { operation_id: string; payload: { photos: Record<string, unknown>[] } }[]; cursor: number };
      if (path === '/v1/sync/pull') {
        if (pullFails) throw new Error('synthetic post-confirmation pull failure');
        return { generation: 1, changes: [], next_cursor: request.cursor, has_more: false };
      }
      assert.equal(path, '/v1/sync/push');
      pushes++;
      const operation = request.operations[0]!;
      if (pushes === 1) {
        const deleted = operation.payload.photos.find(photo => photo.id === first.id);
        assert.equal(deleted?.meal_id, mealId);
        assert.equal(deleted?.status, 'deleted');
        assert.equal(deleted?.nutrition_deleted, true);
        announceFirst();
        await firstHeld;
        return {
          generation: 1,
          results: [{
            operation_id: operation.operation_id, entity_type: 'meal', entity_id: mealId,
            status, revision: 2,
            record: { entity_type: 'meal', entity_id: mealId, revision: 2, deleted: false, payload: operation.payload },
          }],
        };
      }
      throw new Error('synthetic later meal-type push failure');
    },
  });
  try {
    const initialCleanup = cloud.run();
    await withinStage('initial recycler scan', recyclerRead);
    const confirming = controller.runNow();
    try { await withinStage('first delete request', firstSent); } finally { releaseFirst(); }
    await confirming;
    assert.equal(pushes, 1);
    assert.equal(await db.getFirstAsync("SELECT 1 FROM sync_outbox WHERE entity_type='meal' AND entity_id=?", [mealId]), null,
      'no meal edit exists while the unchanged confirmation is applied');
    assert.equal(await files.exists(first.path), true, 'the held recycler has not yet removed the confirmed photo');

    await setMealType(db, mealId, '晚餐', now() + 1);
    env.clock.t += 60_000;
    await controller.runNow('manual');
    assert.equal(pushes, 2);
    const pending = (await db.getFirstAsync<{ state: string; payload_json: string }>(
      "SELECT state,payload_json FROM sync_outbox WHERE entity_type='meal' AND entity_id=?", [mealId]))!;
    assert.equal(pending.state, 'pending');
    assert.equal(JSON.parse(pending.payload_json).meal.meal_type, '晚餐');

    releaseRecycler();
    await withinStage('confirmed photo recycling', Promise.all([initialCleanup, removed]));
    await cloud.close();
    assert.equal(onlineCalls, 2);
    assert.equal(await files.exists(first.path), false);
    assert.equal(await files.exists(thumbRelativePath(first.path)), false);
    assert.equal(await files.exists(remaining.relative_path), true);
    const cleared = (await db.getFirstAsync<{ result_json: string; raw_content_excerpt: string | null }>(
      'SELECT result_json,raw_content_excerpt FROM ai_jobs WHERE id=?', [first.jobId]))!;
    const parsed = JSON.parse(cleared.result_json);
    assert.equal(parsed.task_description, undefined);
    assert.equal(parsed.food_items, undefined);
    assert.equal(parsed.raw_response, undefined);
    assert.equal(cleared.raw_content_excerpt, null);
    assert.equal((await db.getFirstAsync<{ result_json: string }>('SELECT result_json FROM ai_jobs WHERE id=?', [appendJobId]))!.result_json, remainingBefore);
    assert.equal((await read()).record?.meal_type, '晚餐');
    assert.equal((await read()).meal?.nutrition?.kcal, 80);
  } finally {
    releaseFirst();
    releaseRecycler();
    await controller.close();
    await cloud.close();
  }
});
  }
}

test('production afterSync start during an active recycler run rescans and removes a newly confirmed photo after the meal edit fails', async context => {
  const { deps, mealId, first, remaining, read } = await twoPhotos(context, true);
  const { db, now } = deps;
  await db.runAsync('UPDATE sync_state SET bootstrap_complete=1,generation=1,privacy_version=?,consented_at=1 WHERE id=1', [HEALTH_SYNC_CONSENT_VERSION]);
  await db.runAsync("INSERT INTO sync_entity_versions(entity_type,entity_id,revision,updated_at) VALUES('meal',?,1,?)", [mealId, now()]);
  await removeMealPhoto(deps, mealId, first.id);

  let announceRecyclerRead!: () => void;
  const recyclerRead = new Promise<void>(resolve => { announceRecyclerRead = resolve; });
  let releaseRecycler!: () => void;
  const recyclerHeld = new Promise<void>(resolve => { releaseRecycler = resolve; });
  let announceRemoved!: () => void;
  const removed = new Promise<void>(resolve => { announceRemoved = resolve; });
  let onlineCalls = 0;
  const files = {
    ...deps.files,
    remove: async (path: string) => {
      await deps.files.remove(path);
      if (!await deps.files.exists(first.path) && !await deps.files.exists(thumbRelativePath(first.path))) announceRemoved();
    },
  };
  const cloud = new MealPhotoCloud({
    ...deps, files, ownerCurrent: () => true,
    online: async () => {
      onlineCalls++;
      if (onlineCalls === 1) {
        announceRecyclerRead();
        await recyclerHeld;
      }
      return false;
    },
    authorized: async () => { throw new Error('unexpected photo backup'); },
  });

  let announceFirst!: () => void;
  const firstSent = new Promise<void>(resolve => { announceFirst = resolve; });
  let releaseFirst!: () => void;
  const firstHeld = new Promise<void>(resolve => { releaseFirst = resolve; });
  let pushes = 0;
  const controller = new CloudSyncController({
    db, files, ownerUserId: 'owner', datasetId: 'dataset', ownerCurrent: () => true,
    now, newId: randomUUID, deferAutomaticStart: true,
    // Keep the production nativeRuntime wiring: a confirmation starts the existing recycler.
    afterSync: () => cloud.start(),
    authorized: async (path, body) => {
      const request = body as { operations: { operation_id: string; payload: Record<string, unknown> }[]; cursor: number };
      if (path === '/v1/sync/pull') return { generation: 1, changes: [], next_cursor: request.cursor, has_more: false };
      assert.equal(path, '/v1/sync/push');
      pushes++;
      const operation = request.operations[0]!;
      if (pushes === 1) {
        announceFirst();
        await firstHeld;
        return {
          generation: 1,
          results: [{
            operation_id: operation.operation_id, entity_type: 'meal', entity_id: mealId,
            status: 'accepted', revision: 2,
            record: { entity_type: 'meal', entity_id: mealId, revision: 2, deleted: false, payload: operation.payload },
          }],
        };
      }
      throw new Error('synthetic meal-type sync failure');
    },
  });
  try {
    const initialCleanup = cloud.run();
    await withinStage('initial recycler scan', recyclerRead);
    const syncing = controller.runNow();
    try {
      await withinStage('first delete request', firstSent);
      await setMealType(db, mealId, '晚餐', now() + 1);
    } finally { releaseFirst(); }
    await syncing;
    assert.equal(pushes, 2);
    assert.equal(onlineCalls, 1, 'the first recycler is still in flight when confirmation arrives');
    assert.equal(await files.exists(first.path), true, 'the already-read first cycle cannot remove the new confirmation');

    releaseRecycler();
    await withinStage('confirmed photo recycling', Promise.all([initialCleanup, removed]));
    await cloud.close();
    assert.equal(onlineCalls, 2, 'production start during a flight must queue one later scan');
    assert.equal(await files.exists(first.path), false);
    assert.equal(await files.exists(thumbRelativePath(first.path)), false);
    assert.equal(await files.exists(remaining.relative_path), true);
    assert.equal((await read()).record?.meal_type, '晚餐');
    assert.equal((await read()).meal?.nutrition?.kcal, 80);
    assert.ok(await db.getFirstAsync("SELECT 1 FROM sync_outbox WHERE entity_type='meal' AND entity_id=? AND state='pending'", [mealId]));
  } finally {
    releaseFirst();
    releaseRecycler();
    await controller.close();
    await cloud.close();
  }
});

test('stage deadlines begin at each wait and name every missing signal', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const first = withinStage('first delete request', new Promise<void>(resolve => setTimeout(resolve, 40)), 50);
  context.mock.timers.tick(40);
  await first;
  // The second 40 ms stage starts after the first 40 ms stage; an earlier/global timer would expire.
  const recycling = withinStage('confirmed photo recycling', new Promise<void>(resolve => setTimeout(resolve, 40)), 50);
  context.mock.timers.tick(40);
  await recycling;
  for (const stage of ['first delete request', 'initial recycler scan', 'confirmed photo recycling']) {
    const missing = assert.rejects(
      withinStage(stage, new Promise<never>(() => {}), 20),
      new RegExp(`timed out waiting for ${stage}`),
    );
    context.mock.timers.tick(20);
    await missing;
  }
});

test('a brand-new purely local meal created after sync and consent revocation recycles deleted photo files immediately', async context => {
  const { env, deps, mealId: syncedMealId } = await twoPhotos(context, true);
  const { db, files, now } = deps;
  let consentEnabled = true;
  const photoReceipt = randomUUID();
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
        return { snapshot_id: randomUUID(), generation: 1, cursor: 1, records: [], next_offset: null };
      }
      if (path === '/v1/sync/pull') {
        return { generation: 1, changes: [], next_cursor: (body as { cursor: number }).cursor, has_more: false };
      }
      assert.equal(path, '/v1/sync/push');
      const request = body as { operations: { operation_id: string; entity_type: string; entity_id: string }[] };
      return {
        generation: 1,
        results: request.operations.map(op => ({
          operation_id: op.operation_id, entity_type: op.entity_type, entity_id: op.entity_id,
          status: 'accepted', revision: 1,
        })),
      };
    },
  });
  try {
    // 1. Complete a sync cycle first (generation=1, cursor=1, bootstrap_complete=1).
    await controller.grantConsent();
    await controller.runNow();
    assert.equal((await db.getFirstAsync<{ revision: number }>("SELECT revision FROM sync_entity_versions WHERE entity_type='meal' AND entity_id=?", [syncedMealId]))?.revision, 1);

    // 2. Revoke consent.
    await controller.revokeConsent();
    const state = (await db.getFirstAsync<{ generation: number; cursor: number; bootstrap_complete: number; privacy_version: string | null }>(
      'SELECT generation,cursor,bootstrap_complete,privacy_version FROM sync_state WHERE id=1'))!;
    assert.deepEqual({ ...state }, { generation: 1, cursor: 1, bootstrap_complete: 1, privacy_version: null });

    // 3. Create a brand-new 2-photo meal locally after revoking consent.
    env.setResponder(async () => okCompletion(VALID_RECOGNITION));
    const input = { captureSource: 'library' as const, width: 10, height: 10 };
    const created = await submitPhoto(deps, {
      ...input, clientOpId: 'post-revoke-1', sourceUri: await writeFakePhoto(env.srcDir, 'post-revoke-1.jpg', 2400),
    });
    assert.equal((await recognizeLatestPhoto(deps, { targetJobId: created.jobId })).completed, 1);
    env.setResponder(async () => okCompletion(vegetablesRecognition));
    env.clock.t++;
    const appended = await appendMealPhoto(deps, {
      ...input, mealId: created.mealId, clientOpId: 'post-revoke-2', sourceUri: await writeFakePhoto(env.srcDir, 'post-revoke-2.jpg', 3200),
    });
    await authorizeJobs(db, [appended.jobId], deps.visionGateway!.identity()!, now(), 'manual');
    assert.equal((await recognizeLatestPhoto(deps, { targetJobId: appended.jobId, acceptAppendFoods: true })).completed, 1);

    // Confirm this new meal has never been pushed: no server version, attempts=0.
    assert.equal(await db.getFirstAsync("SELECT 1 FROM sync_entity_versions WHERE entity_type='meal' AND entity_id=?", [created.mealId]), null);
    assert.equal((await db.getFirstAsync<{ attempts: number }>("SELECT attempts FROM sync_outbox WHERE entity_type='meal' AND entity_id=?", [created.mealId]))?.attempts, 0);
    const readNew = () => createMealEditing(deps).readRecordView(created.mealId);
    assert.equal((await readNew()).meal?.nutrition?.kcal, 275);

    // 4. Delete one photo: both original and thumbnail must recycle immediately, calories 275 -> 80 kcal.
    await removeMealPhoto(deps, created.mealId, created.photoId!);
    assert.equal((await readNew()).meal?.nutrition?.kcal, 80);
    assert.equal(await files.exists(created.relativePath!), false, 'original file should be recycled immediately');
    assert.equal(await files.exists(thumbRelativePath(created.relativePath!)), false, 'thumbnail file should be recycled immediately');
    assert.equal(await db.getFirstAsync('SELECT 1 FROM meal_photo_file_deletions WHERE relative_path=?', [created.relativePath!]), null);
  } finally { await controller.close(); }
});

test('detail photo restore skips original hashing when thumbnails exist, verifies on missing thumbnail, and verifies cloud download', async context => {
  const { deps, mealId, first, remaining } = await twoPhotos(context, true);
  const { db, files } = deps;
  const origSha = files.sha256.bind(files);
  const origReadBase64 = files.readBase64!.bind(files);
  const origWriteVerified = files.writeVerified!.bind(files);
  let shaCalls = 0;
  let readBase64Calls = 0;
  let writeVerifiedCalls = 0;
  const countedFiles: typeof files = {
    ...files,
    sha256: async path => { shaCalls++; return origSha(path); },
    readBase64: async path => { readBase64Calls++; return origReadBase64(path); },
    writeVerified: async (path, data, size, sha) => { writeVerifiedCalls++; return origWriteVerified(path, data, size, sha); },
  };
  const secondBytes = await readFile(deps.files.toUri(remaining.relative_path));
  const secondSha = createHash('sha256').update(secondBytes).digest('hex');

  let downloads = 0;
  const cloud = new MealPhotoCloud({
    ...deps, files: countedFiles, ownerCurrent: () => true,
    authorized: async (path, body) => {
      assert.equal(path, '/v1/sync/photos/download');
      downloads++;
      const offset = (body as { offset: number }).offset;
      const end = Math.min(offset + 192 * 1024, secondBytes.length);
      return { offset: end, data: secondBytes.subarray(offset, end).toString('base64'), sha256: secondSha, byte_size: secondBytes.length };
    },
  });
  try {
    // 1. Opening detail with 2 normal local_saved photos + valid thumbnails: zero full JPEG reads or SHA-256 hashes.
    const photos = await listMealPhotos(db, mealId);
    assert.equal(photos.length, 2);
    for (const photo of photos) {
      assert.equal(await cloud.restore(photo.id), false);
    }
    assert.equal(shaCalls, 0, 'normal photos with thumbnails must perform zero original SHA-256 hashes');
    assert.equal(readBase64Calls, 0, 'normal photos with thumbnails must not read full JPEG bytes');
    assert.equal(downloads, 0);

    // 2. Missing thumbnail: verifies original via SHA-256 and rebuilds thumbnail offline even when sync is disabled.
    await db.runAsync('UPDATE sync_state SET disabled=1,privacy_version=NULL,consented_at=NULL WHERE id=1');
    await files.remove(thumbRelativePath(first.path));
    assert.equal(await cloud.restore(first.id), true);
    assert.ok(shaCalls > 0, 'missing thumbnail must verify original SHA-256 before rebuilding');
    assert.equal(await files.exists(thumbRelativePath(first.path)), true);
    assert.equal(downloads, 0);

    // 3. Cloud download for missing photo still verifies size and SHA-256.
    await db.runAsync('UPDATE sync_state SET disabled=0,bootstrap_complete=1,generation=1,privacy_version=? WHERE id=1', [HEALTH_SYNC_CONSENT_VERSION]);
    await files.remove(remaining.relative_path);
    await files.remove(thumbRelativePath(remaining.relative_path));
    await db.runAsync("UPDATE meal_photos SET status='missing' WHERE id=?", [remaining.id]);
    const shaBeforeDownload = shaCalls;
    assert.equal(await cloud.restore(remaining.id), true);
    assert.equal(downloads, 1);
    assert.equal(writeVerifiedCalls, 1);
    assert.ok(shaCalls > shaBeforeDownload, 'cloud download must still verify SHA-256');
    assert.equal((await db.getFirstAsync<{ status: string }>('SELECT status FROM meal_photos WHERE id=?', [remaining.id]))?.status, 'local_saved');
    assert.equal(await files.exists(thumbRelativePath(remaining.relative_path)), true);
  } finally { await cloud.close(); }
});
