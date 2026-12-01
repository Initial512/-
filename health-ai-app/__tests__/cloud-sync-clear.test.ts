import assert from 'node:assert/strict';
import { test } from 'node:test';

import { HEALTH_SYNC_CONSENT_VERSION, CloudSyncController } from '../src/application/cloudSync.ts';
import { clearAllData } from '../src/application/clearData.ts';
import { getSyncState, initializeSyncState, saveWeightEntry } from '../src/infrastructure/persistence/cloudSyncRepository.ts';
import { makeEnv, writeFakePhoto } from './helpers/nodeAdapters.ts';

const identity = { ownerUserId: 'owner-a', datasetId: 'dataset-a', deviceId: 'device-a' };

test('清除本机数据不上传删除、不删云并停用同步，避免启动时自动回填', async () => {
  const env = await makeEnv();
  let calls = 0;
  const controller = new CloudSyncController({ db: env.deps.db, ownerUserId: identity.ownerUserId, datasetId: identity.datasetId,
    ownerCurrent: () => true, newId: env.deps.newId, now: env.deps.now,
    authorized: async () => { calls++; throw new Error('本机清除后不应联网'); },
    cleanup: mode => clearAllData(env.deps, { syncMode: mode }) });
  try {
    await initializeSyncState(env.deps.db, identity, 1);
    await env.deps.db.runAsync("UPDATE sync_state SET privacy_version=?,consented_at=1,bootstrap_complete=1,generation=3,cursor=30 WHERE id=1", [HEALTH_SYNC_CONSENT_VERSION]);
    await saveWeightEntry(env.deps.db, { id: 'local-only', measuredAt: 100, weightKg: 70, now: 100 });
    await env.deps.db.runAsync(`INSERT INTO sync_conflicts(operation_id,entity_type,entity_id,reason,created_at,resolved_at,notice_generation)
      VALUES('conflicted-op','weight_entry','local-only','conflict',10,10,3)`);
    const shown = (await controller.getStatus()).conflictNotice!;
    assert.equal(shown.count, 1);
    await clearAllData(env.deps);
    const state = (await getSyncState(env.deps.db))!;
    assert.equal(state.disabled, 1);
    assert.equal(state.reset_pending, 0);
    assert.equal(state.cursor, 0);
    assert.equal(await env.deps.db.getFirstAsync('SELECT 1 FROM sync_outbox'), null);
    assert.equal(await env.deps.db.getFirstAsync('SELECT 1 FROM sync_entity_versions'), null);
    await controller.markConflictsRead(shown);
    assert.equal(await env.deps.db.getFirstAsync('SELECT 1 FROM sync_conflicts'), null);
    assert.equal((await controller.getStatus()).conflictNotice, undefined);
    await controller.runNow();
    assert.equal(calls, 0);
  } finally { await controller.close(); env.cleanup(); }
});

test('本机清除使迟到 push/pull 响应失效，不回填已清数据', async () => {
  const env = await makeEnv();
  let release!: () => void;
  let started!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const pushStarted = new Promise<void>(resolve => { started = resolve; });
  const controller = new CloudSyncController({ db: env.deps.db, ownerUserId: identity.ownerUserId, datasetId: identity.datasetId,
    ownerCurrent: () => true, newId: env.deps.newId, now: env.deps.now,
    authorized: async path => {
      if (path === '/v1/sync/consent') return {};
      if (path === '/v1/sync/bootstrap') return { snapshot_id: '00000000-0000-4000-8000-000000000001', generation: 1, cursor: 0, records: [], next_offset: null };
      if (path === '/v1/sync/push') {
        started(); await waiting;
        return { generation: 1, results: [{ operation_id: 'weight_entry:local-weight', status: 'accepted', entity_type: 'weight_entry', entity_id: 'local-weight', revision: 1 }] };
      }
      throw new Error('清除后不应 pull');
    } });
  try {
    await initializeSyncState(env.deps.db, identity, 1);
    await env.deps.db.runAsync("UPDATE sync_state SET privacy_version=?,consented_at=1,last_status='consent_pending' WHERE id=1", [HEALTH_SYNC_CONSENT_VERSION]);
    await saveWeightEntry(env.deps.db, { id: 'local-weight', measuredAt: 100, weightKg: 70, now: 100 });
    const running = controller.runNow(); await pushStarted;
    await clearAllData(env.deps);
    release(); await running;
    assert.equal(await env.deps.db.getFirstAsync('SELECT 1 FROM weight_entries'), null);
    assert.equal((await getSyncState(env.deps.db))?.disabled, 1);
    assert.equal(await env.deps.db.getFirstAsync('SELECT 1 FROM sync_outbox'), null);
  } finally { await controller.close(); env.cleanup(); }
});

test('隐私授权过期时云端删除不清本机也不持久化 reset intent', async () => {
  const env = await makeEnv();
  let calls = 0;
  const controller = new CloudSyncController({ db: env.deps.db, ownerUserId: identity.ownerUserId, datasetId: identity.datasetId,
    ownerCurrent: () => true, newId: env.deps.newId, now: env.deps.now,
    authorized: async () => { calls++; throw new Error('未重新授权前不应联网'); } });
  try {
    await initializeSyncState(env.deps.db, identity, 1);
    await env.deps.db.runAsync("UPDATE sync_state SET privacy_version='old' WHERE id=1");
    await saveWeightEntry(env.deps.db, { id: 'keep-local', measuredAt: 100, weightKg: 70, now: 100 });
    await assert.rejects(controller.deleteAllCloudAndDeviceData(), (error: unknown) => (error as { code?: string }).code === 'sync_consent_required');
    assert.ok(await env.deps.db.getFirstAsync("SELECT 1 FROM weight_entries WHERE id='keep-local'"));
    assert.equal((await getSyncState(env.deps.db))?.reset_pending, 0);
    assert.equal(calls, 0);
  } finally { await controller.close(); env.cleanup(); }
});

test('云端及设备删除清本机照片并持久 reset intent，联网后使用同一 operation 重试', async () => {
  const env = await makeEnv();
  const online = { value: false };
  const resetOperations: unknown[] = [];
  let sequence = 0;
  const controller = new CloudSyncController({ db: env.deps.db, ownerUserId: identity.ownerUserId, datasetId: identity.datasetId,
    ownerCurrent: () => true, newId: () => `00000000-0000-4000-8000-${(++sequence).toString(16).padStart(12, '0')}`, now: env.deps.now, online: async () => online.value,
    authorized: async (path, body) => {
      if (path === '/v1/sync/reset') { resetOperations.push((body as { operation_id: string }).operation_id); return { generation: 8 }; }
      if (path === '/v1/sync/bootstrap') return { snapshot_id: '00000000-0000-4000-8000-000000000001', generation: 8, cursor: 0, records: [], next_offset: null };
      if (path === '/v1/sync/pull') return { generation: 8, changes: [], next_cursor: 0, has_more: false };
      throw new Error(`unexpected ${path}`);
    }, cleanup: mode => clearAllData(env.deps, { syncMode: mode }) });
  try {
    await initializeSyncState(env.deps.db, identity, 1);
    await env.deps.db.runAsync("UPDATE sync_state SET privacy_version=?,consented_at=1,last_status='idle',bootstrap_complete=0,generation=3,cursor=30,bootstrap_seed_table=3,bootstrap_seed_after='weight-099' WHERE id=1", [HEALTH_SYNC_CONSENT_VERSION]);
    await saveWeightEntry(env.deps.db, { id: 'delete-everywhere', measuredAt: 100, weightKg: 70, now: 100 });
    await env.deps.db.runAsync(`INSERT INTO sync_conflicts(operation_id,entity_type,entity_id,reason,created_at,resolved_at,notice_generation)
      VALUES('conflicted-op','weight_entry','delete-everywhere','conflict',10,10,3)`);
    const source = await writeFakePhoto(env.srcDir, 'cloud-delete.jpg');
    await env.deps.files.copyIn(source, 'photos/cloud-delete.jpg');
    await controller.deleteAllCloudAndDeviceData();
    assert.equal(resetOperations.length, 0);
    assert.equal((await getSyncState(env.deps.db))?.reset_pending, 2);
    assert.equal((await env.deps.files.listAllPhotos()).length, 0);
    const checkpoint = await env.deps.db.getFirstAsync('SELECT bootstrap_seed_table,bootstrap_seed_after FROM sync_state');
    assert.deepEqual({ ...checkpoint as object }, { bootstrap_seed_table: 0, bootstrap_seed_after: null });
    assert.equal(await env.deps.db.getFirstAsync('SELECT 1 FROM weight_entries'), null);
    assert.equal(await env.deps.db.getFirstAsync('SELECT 1 FROM sync_conflicts'), null);
    assert.equal((await controller.getStatus()).conflictNotice, undefined);
    const pendingOperation = (await getSyncState(env.deps.db))?.reset_operation_id;
    online.value = true;
    await controller.runNow();
    assert.deepEqual(resetOperations, [pendingOperation]);
    assert.equal((await getSyncState(env.deps.db))?.reset_pending, 0);
    assert.equal((await getSyncState(env.deps.db))?.generation, 8);
  } finally { await controller.close(); env.cleanup(); }
});

test('普通本地 BUSY 不延后用户显式云端清除', async () => {
  const env = await makeEnv();
  const resetOperations: unknown[] = [];
  const controller = new CloudSyncController({ db: env.deps.db, ownerUserId: identity.ownerUserId, datasetId: identity.datasetId,
    ownerCurrent: () => true, newId: env.deps.newId, now: env.deps.now,
    authorized: async (path, body) => {
      if (path === '/v1/sync/reset') { resetOperations.push((body as { operation_id: string }).operation_id); return { generation: 2 }; }
      if (path === '/v1/sync/bootstrap') return { snapshot_id: '00000000-0000-4000-8000-000000000001', generation: 2, cursor: 0, records: [], next_offset: null };
      if (path === '/v1/sync/pull') return { generation: 2, changes: [], next_cursor: 0, has_more: false };
      throw new Error(`unexpected ${path}`);
    }, cleanup: mode => clearAllData(env.deps, { syncMode: mode }) });
  const getFirst = env.deps.db.getFirstAsync.bind(env.deps.db);
  let failPreflight = false;
  env.deps.db.getFirstAsync = async (sql, args) => {
    if (failPreflight && sql.startsWith('SELECT') && sql.includes('FROM sync_state')) {
      failPreflight = false;
      throw new Error('SQLITE_BUSY: database is locked');
    }
    return getFirst(sql, args);
  };
  try {
    await initializeSyncState(env.deps.db, identity, 1);
    await env.deps.db.runAsync("UPDATE sync_state SET privacy_version=?,consented_at=1,last_status='idle',bootstrap_complete=1,generation=1 WHERE id=1", [HEALTH_SYNC_CONSENT_VERSION]);
    failPreflight = true;
    await controller.runNow();
    assert.equal(resetOperations.length, 0);
    assert.ok((await getSyncState(env.deps.db))!.retry_after > env.clock.t);

    await controller.deleteAllCloudAndDeviceData();
    assert.equal(resetOperations.length, 1, '不推进时钟也应立即发出 reset');
    assert.equal((await getSyncState(env.deps.db))?.reset_pending, 0);
  } finally { await controller.close(); env.cleanup(); }
});
