import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cacheSize, clearCache } from '../src/application/clearCache.ts';
import { HEALTH_SYNC_CONSENT_VERSION } from '../src/application/cloudSync.ts';
import { MealPhotoCloud, PHOTO_ACCOUNT_CONSENT_SETTING, removeMealPhoto } from '../src/application/mealPhotoCloud.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { initializeSyncState, applyRemoteRecord, serializeEntity, withRemoteApplyGuard } from '../src/infrastructure/persistence/cloudSyncRepository.ts';
import { findMealRecord } from '../src/infrastructure/persistence/mealRepository.ts';
import { thumbRelativePath } from '../src/domain/photos/photoPaths.ts';
import { makeEnv, writeFakePhoto } from './helpers/nodeAdapters.ts';

const CHUNK = 192 * 1024;
type Ref = { photo_id: string; offset: number; data?: string; sha256: string; byte_size: number; generation: number; consent_receipt?: string };

async function setup() {
  const env = await makeEnv();
  const deps = { ...env.deps, newId: randomUUID };
  await initializeSyncState(deps.db, { ownerUserId: 'owner', datasetId: 'dataset', deviceId: 'device' }, deps.now());
  await deps.db.runAsync('UPDATE sync_state SET bootstrap_complete=1,generation=1,privacy_version=? WHERE id=1', [HEALTH_SYNC_CONSENT_VERSION]);
  const receipt = randomUUID();
  const confirmAccountPhotoConsent = (value = receipt) => deps.db.runAsync(
    'INSERT INTO app_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
    [PHOTO_ACCOUNT_CONSENT_SETTING, value]);
  const save = async (size = CHUNK + 8) => {
    const sourceUri = await writeFakePhoto(env.srcDir, randomUUID() + '.jpg', size);
    const meal = await submitPhoto(deps, { sourceUri, clientOpId: randomUUID(), captureSource: 'camera', width: 1, height: 1 });
    const row = await deps.db.getFirstAsync<{ id: string; relative_path: string; sha256: string }>('SELECT * FROM meal_photos WHERE meal_id=?', [meal.mealId]);
    // A completed history record is eligible for eviction. The test never runs recognition.
    await deps.db.runAsync("UPDATE ai_jobs SET state='completed' WHERE meal_id=?", [meal.mealId]);
    await deps.db.runAsync("DELETE FROM sync_outbox WHERE entity_type='meal' AND entity_id=?", [meal.mealId]);
    return { ...meal, photo: row! };
  };
  return { env, deps, save, receipt, confirmAccountPhotoConsent };
}

test('仅授权后新照片入队，离线保存和断点重试后可清理，回看时校验下载且保留业务状态', async () => {
  const { env, deps, save, receipt, confirmAccountPhotoConsent } = await setup();
  let online = true;
  let lost = true;
  let available = true;
  const stored = new Map<string, Buffer>();
  const requests: string[] = [];
  const cloud = new MealPhotoCloud({ ...deps, online: async () => online, ownerCurrent: () => true, authorized: async (path, input) => {
    requests.push(path);
    if (path.endsWith('verify')) return { confirmed: available
      ? (input as Ref[]).filter(ref => stored.get(ref.photo_id)?.length === ref.byte_size).map(ref => ref.photo_id) : [] };
    const ref = input as Ref;
    const current = stored.get(ref.photo_id) ?? Buffer.alloc(0);
    const meta = { sha256: ref.sha256, byte_size: ref.byte_size };
    if (path.endsWith('download')) {
      const part = current.subarray(ref.offset, ref.offset + CHUNK);
      return { ...meta, data: part.toString('base64'), offset: ref.offset + part.length };
    }
    assert.equal(ref.consent_receipt, receipt);
    const next = ref.data && ref.offset === current.length
      ? Buffer.concat([current, Buffer.from(ref.data, 'base64')]) : current;
    stored.set(ref.photo_id, next);
    if (lost && next.length === CHUNK) { lost = false; throw new Error('丢失分段确认'); }
    return { ...meta, offset: next.length, complete: next.length === ref.byte_size };
  } });
  const cacheDeps = { ...deps, photoCloud: cloud };
  try {
    const legacy = await save(40);
    await confirmAccountPhotoConsent();
    online = false;
    const saved = await save();
    await cloud.run();
    assert.equal(stored.size, 0);
    assert.equal(await deps.db.getFirstAsync('SELECT 1 FROM meal_photo_backup WHERE photo_id=?', [legacy.photo.id]), null);
    assert.ok(await deps.db.getFirstAsync('SELECT 1 FROM meal_photo_backup WHERE photo_id=?', [saved.photo.id]));
    assert.equal(await cacheSize(cacheDeps), 0);
    await clearCache(cacheDeps);
    assert.ok(await deps.files.exists(saved.photo.relative_path));

    online = true;
    await cloud.run();
    assert.equal(stored.get(saved.photo.id)?.length, CHUNK);
    assert.equal(await cacheSize(cacheDeps), 0, '部分分段成功也不能当作缓存');
    assert.ok(await deps.db.getFirstAsync('SELECT 1 FROM meal_photo_backup WHERE photo_id=? AND failures=1', [saved.photo.id]));
    env.clock.t += 5_000;
    await cloud.run();
    assert.equal(stored.get(saved.photo.id)?.length, CHUNK + 8);
    assert.equal(await cacheSize(cacheDeps), 2 * (CHUNK + 8));

    available = false;
    const beforeCounting = requests.length;
    assert.equal(await cacheSize(cacheDeps), 2 * (CHUNK + 8));
    assert.equal(requests.length, beforeCounting, '统计只读已有持久化收据');
    await clearCache(cacheDeps);
    assert.ok(await deps.files.exists(saved.photo.relative_path), '服务端无法确认时保留照片');
    available = true;
    await deps.db.runAsync("UPDATE ai_jobs SET state='queued' WHERE meal_id=?", [saved.mealId]);
    assert.equal(await cacheSize(cacheDeps), 0, 'AI 任务可重新读取文件时跳过');
    await clearCache(cacheDeps);
    assert.ok(await deps.files.exists(saved.photo.relative_path));
    await deps.db.runAsync("UPDATE ai_jobs SET state='completed' WHERE meal_id=?", [saved.mealId]);
    const before = await Promise.all(['meals', 'ai_jobs', 'sync_outbox', 'sync_state'].map(table => deps.db.getAllAsync('SELECT * FROM ' + table)));
    await clearCache(cacheDeps);
    assert.equal(await deps.files.exists(saved.photo.relative_path), false);
    assert.equal(await deps.files.exists(thumbRelativePath(saved.photo.relative_path)), false);
    assert.ok(await deps.files.exists(legacy.photo.relative_path));
    assert.deepEqual(await Promise.all(['meals', 'ai_jobs', 'sync_outbox', 'sync_state'].map(table => deps.db.getAllAsync('SELECT * FROM ' + table))), before);
    assert.equal(await cloud.restore(saved.photo.id), true);
    assert.equal(await deps.files.sha256(saved.photo.relative_path), saved.photo.sha256);
    assert.ok(await deps.files.exists(thumbRelativePath(saved.photo.relative_path)));
    assert.equal(await cacheSize(cacheDeps), 2 * (CHUNK + 8));
    assert.ok(requests.every(path => path.startsWith('/v1/sync/photos/')));
  } finally { await cloud.close(); env.cleanup(); }
});

test('已暂停设备不入队，撤回和再次授权不会上传旧回执队列及授权前照片', async () => {
  const { env, deps, save, receipt, confirmAccountPhotoConsent } = await setup();
  const uploads: Ref[] = [];
  const cloud = new MealPhotoCloud({ ...deps, ownerCurrent: () => true, authorized: async (_path, input) => {
    const ref = input as Ref;
    uploads.push(ref);
    return { ...ref, complete: true, offset: ref.byte_size };
  } });
  try {
    await confirmAccountPhotoConsent();
    const prior = await save(100);
    await deps.db.runAsync('DELETE FROM app_settings WHERE key=?', [PHOTO_ACCOUNT_CONSENT_SETTING]);
    const duringRevocation = await save(100);
    await cloud.run();
    assert.equal(uploads.length, 0);
    assert.ok(await deps.db.getFirstAsync('SELECT 1 FROM meal_photo_backup WHERE photo_id=? AND consent_receipt=?', [prior.photo.id, receipt]));
    const newReceipt = randomUUID();
    await confirmAccountPhotoConsent(newReceipt);
    const current = await save(100);
    await cloud.run();
    assert.deepEqual(uploads.map(ref => [ref.photo_id, ref.consent_receipt]), [[current.photo.id, newReceipt]]);
    assert.equal(await deps.db.getFirstAsync('SELECT 1 FROM meal_photo_backup WHERE photo_id=?', [duringRevocation.photo.id]), null);
    await deps.db.runAsync('INSERT INTO app_settings(key,value) VALUES(?,?)', ['meal_photo_backup_consent', 'paused:meal-photos-2026-11-26.1']);
    const paused = await save(100);
    await cloud.run();
    assert.equal(uploads.length, 1);
    assert.equal(await deps.db.getFirstAsync('SELECT 1 FROM meal_photo_backup WHERE photo_id=?', [paused.photo.id]), null);
    for (const { photo } of [prior, duringRevocation, paused]) assert.ok(await deps.files.exists(photo.relative_path));
  } finally { await cloud.close(); env.cleanup(); }
});

test('远端照片删除影响已落盘照片，迟到下载及账号切换不能回填', async () => {
  const { env, deps, save } = await setup();
  const saved = await save(100);
  const data = await deps.files.readBase64!(saved.photo.relative_path);
  const record = await serializeEntity(deps.db, 'meal', saved.mealId);
  let owner = true;
  let respond!: (r: unknown) => void;
  let requested!: () => void;
  let started = new Promise<void>(resolve => { requested = resolve; });
  const cloud = new MealPhotoCloud({ ...deps, ownerCurrent: () => owner, authorized: async () => {
    requested();
    return new Promise(resolve => { respond = resolve; });
  } });
  const receipt = { offset: 100, data, sha256: saved.photo.sha256, byte_size: 100 };
  try {
    await deps.files.remove(saved.photo.relative_path);
    const prior = cloud.restore(saved.photo.id);
    await started;
    owner = false;
    respond(receipt);
    assert.equal(await prior, false);
    assert.equal(await deps.files.exists(saved.photo.relative_path), false);
    owner = true;
    started = new Promise(resolve => { requested = resolve; });
    const late = cloud.restore(saved.photo.id);
    await started;
    await deps.db.transaction(tx => withRemoteApplyGuard(tx, async () => {
      const photos = record.payload.photos as Record<string, unknown>[];
      await applyRemoteRecord(tx, { entity_type: 'meal', entity_id: saved.mealId, revision: 1, deleted: false,
        payload: { ...record.payload, photos: photos.map(photo => ({ ...photo, status: 'deleted' })) } }, deps.now());
    }));
    respond(receipt);
    assert.equal(await late, false);
    await cloud.run();
    assert.equal(await deps.files.exists(saved.photo.relative_path), false);
    assert.equal(await deps.files.exists(thumbRelativePath(saved.photo.relative_path)), false);
    assert.equal((await deps.db.getFirstAsync<{ status: string }>('SELECT status FROM meal_photos WHERE id=?', [saved.photo.id]))?.status, 'deleted');
    assert.ok(await deps.db.getFirstAsync("SELECT 1 FROM ai_jobs WHERE state='completed' AND meal_id=?", [saved.mealId]));
  } finally { await cloud.close(); env.cleanup(); }
});

test('主动删除单张照片保留识别记录且生成健康同步删除快照', async () => {
  const { env, deps, save } = await setup();
  try {
    const saved = await save(100);
    await removeMealPhoto(deps, saved.mealId, saved.photo.id);
    assert.equal(await deps.files.exists(saved.photo.relative_path), false);
    assert.ok(await deps.db.getFirstAsync('SELECT 1 FROM sync_outbox WHERE entity_id=?', [saved.mealId]));
    const snapshot = await serializeEntity(deps.db, 'meal', saved.mealId);
    assert.equal(snapshot.deleted, false);
    assert.equal((await findMealRecord(deps.db, saved.mealId))?.meal_id, saved.mealId);
    assert.equal((snapshot.payload.photos as unknown[]).length, 1);
    assert.equal((snapshot.payload.photos as { status: string }[])[0]?.status, 'deleted');
    assert.ok(await deps.db.getFirstAsync("SELECT 1 FROM ai_jobs WHERE state='completed' AND meal_id=?", [saved.mealId]));
  } finally { env.cleanup(); }
});

test('备份确认迟到时，本机的单张照片删除不会被撤销', async () => {
  const { env, deps, save, confirmAccountPhotoConsent } = await setup();
  let reached!: () => void;
  let finish!: () => void;
  const sent = new Promise<void>(resolve => { reached = resolve; });
  const cloud = new MealPhotoCloud({ ...deps, ownerCurrent: () => true, authorized: async (path, input) => {
    const ref = input as Ref;
    const meta = { sha256: ref.sha256, byte_size: ref.byte_size };
    if (!ref.data) return { ...meta, complete: false, offset: 0 };
    reached();
    await new Promise<void>(resolve => { finish = resolve; });
    return { ...meta, complete: true, offset: ref.byte_size };
  } });
  try {
    await confirmAccountPhotoConsent();
    const saved = await save(100);
    const work = cloud.run();
    await sent;
    await removeMealPhoto(deps, saved.mealId, saved.photo.id);
    finish();
    await work;
    assert.equal(await deps.db.getFirstAsync('SELECT 1 FROM meal_photo_backup WHERE photo_id=?', [saved.photo.id]), null);
    assert.equal(await deps.files.exists(saved.photo.relative_path), false);
    assert.ok(await deps.db.getFirstAsync('SELECT 1 FROM sync_outbox WHERE entity_id=?', [saved.mealId]));
  } finally { await cloud.close(); env.cleanup(); }
});
