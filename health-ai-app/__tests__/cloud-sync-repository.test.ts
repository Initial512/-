import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import { MIGRATIONS } from '../src/infrastructure/persistence/migrations.ts';
import {
  applyRemoteRecord, applyRemoteRecords, getSyncState, initializeSyncState, listWeightHistory, prepareInitialManifest,
  RemoteRecordDependencyError, saveWeightEntry, serializeDirtyOutbox, serializeEntity, verifyInitialManifest, withRemoteApplyGuard,
  type OutboxRow, type SyncRecord,
} from '../src/infrastructure/persistence/cloudSyncRepository.ts';
import { createMealWithPhotoAndJob, cancelMeal, setMealType, updateMealDate, type NewMealInput } from '../src/infrastructure/persistence/mealRepository.ts';
import { loadDashboard } from '../src/infrastructure/persistence/dashboardRepository.ts';
import { saveHealthProfile } from '../src/infrastructure/persistence/healthRepository.ts';
import { purgeDeletedMealRemnants } from '../src/infrastructure/persistence/retention.ts';
import type { SqlDatabase } from '../src/infrastructure/persistence/sqlDatabase.ts';
import { makeTempDir, openNodeDb, traceSql } from './helpers/nodeAdapters.ts';

const identity = { ownerUserId: 'owner-a', datasetId: 'dataset-a', deviceId: 'device-a' };
const mealInput = (over: Partial<NewMealInput> = {}): NewMealInput => ({
  clientOpId: 'client-1', mealId: 'meal-1', photoId: 'photo-1', jobId: 'job-1',
  relativePath: 'photos/private/meal.jpg', sha256: 'a'.repeat(64), byteSize: 1234, width: 100, height: 80,
  captureSource: 'camera', capturedAtUtc: Date.UTC(2025, 11, 31, 20), tzOffsetMin: 480, statisticsDate: '2026-01-01',
  promptVersion: 'test-prompt', now: 1000, ...over,
});
async function seedMeal(db: Awaited<ReturnType<typeof openNodeDb>>['db']) {
  await createMealWithPhotoAndJob(db, mealInput());
  await db.runAsync("UPDATE ai_jobs SET state='completed',result_json=? WHERE id='job-1'", [JSON.stringify({ food_items: [], unreliable_image: false })]);
  await db.runAsync(`INSERT INTO food_items(id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,
    source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index)
    VALUES('food-1','meal-1',1,'测试米饭','active',100,90,110,2,1,20,'database','fixture','v1','',1000,'photo-1','job-1',0)`);
  await db.runAsync(`INSERT INTO meal_food_corrections(id,meal_id,food_id,display_name,portion_note,created_at,estimate_json,linked_revision)
    VALUES('correction-1','meal-1',NULL,'手动蔬菜','100克',1001,NULL,1)`);
}
function planRecord(id: string, previousPlanId: string | null, revision = 1, version = 1): SyncRecord {
  return { entity_type: 'nutrition_plan', entity_id: id, revision, deleted: false, payload: { schema_version: 1, plan: {
    id, effective_at: 100, confirmed_at: 100, kcal_target: 2000, protein_g: 120, fat_g: 60, carbs_g: 240,
    method_version: 'test', profile_revision: 1, input_json: '{}', calculation_json: '{}', version,
    previous_plan_id: previousPlanId, created_at: 100, confirmation_kind: 'new',
  } } };
}
function planDelete(id: string, revision: number): SyncRecord {
  return { entity_type: 'nutrition_plan', entity_id: id, revision, deleted: true, payload: null };
}

test('v1..v13 均追加升级且重复迁移不复制触发器或数据', async () => {
  const tmp = makeTempDir('sync-migrations-');
  try {
    for (let oldVersion = 1; oldVersion <= 13; oldVersion++) {
      const path = join(tmp.dir, `v${oldVersion}.sqlite`);
      const raw = new DatabaseSync(path);
      raw.exec('PRAGMA foreign_keys=ON; CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY,applied_at INTEGER NOT NULL)');
      for (const migration of MIGRATIONS.filter(item => item.version <= oldVersion)) {
        raw.exec('BEGIN IMMEDIATE'); raw.exec(migration.sql);
        raw.prepare('INSERT INTO schema_migrations VALUES(?,?)').run(migration.version, 1); raw.exec('COMMIT');
      }
      raw.close();
      const opened = await openNodeDb(path);
      assert.equal((await opened.db.getFirstAsync<{ v: number }>('SELECT MAX(version) v FROM schema_migrations'))?.v, MIGRATIONS.length);
      assert.equal(await opened.db.getFirstAsync('SELECT 1 FROM sync_outbox'), null);
      assert.equal(await migrateAgain(opened.db), MIGRATIONS.length);
      opened.close();
    }
  } finally { tmp.cleanup(); }
});
test('v24→v25 保留本机餐食、旧云端归属缺省和已有待同步操作', async () => {
  const tmp = makeTempDir('sync-photo-attribution-v24-');
  const path = join(tmp.dir, 'legacy.sqlite');
  try {
    const raw = new DatabaseSync(path);
    raw.exec('PRAGMA foreign_keys=ON; CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY,applied_at INTEGER NOT NULL)');
    for (const migration of MIGRATIONS.filter(item => item.version <= 24)) {
      raw.exec('BEGIN IMMEDIATE'); raw.exec(migration.sql);
      raw.prepare('INSERT INTO schema_migrations VALUES(?,1)').run(migration.version); raw.exec('COMMIT');
    }
    raw.exec(`INSERT INTO sync_state(id,owner_user_id,dataset_id,device_id,applying_remote,updated_at)
      VALUES(1,'owner-a','dataset-a','device-a',1,1);
      INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,status,revision,created_at,updated_at)
      VALUES('local-meal','local-op',1,480,'2026-01-01','completed',1,1,1),
        ('cloud-meal','cloud-op',1,480,'2026-01-01','completed',1,1,1);
      INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,capture_source,status,created_at)
      VALUES('local-photo','local-meal','photos/local.jpg',printf('%064d',0),1,'camera','local_saved',1),
        ('cloud-photo','cloud-meal','photos/cloud.jpg',printf('%064d',0),1,'camera','local_saved',1);
      INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,model,prompt_version,created_at,updated_at)
      VALUES('local-job','local-job','recognize_photo','local-meal','local-photo','completed',NULL,'test',1,1),
        ('cloud-job','cloud-job','recognize_photo','cloud-meal','cloud-photo','completed','cloud_sync','test',1,1);
      INSERT INTO sync_outbox(operation_id,entity_type,entity_id,payload_json,state,attempts,created_at,updated_at)
      VALUES('01234567-1234-4321-8123-890123456789','meal','local-meal','{"kept":true}','pending',2,1,1);
      UPDATE sync_state SET applying_remote=0 WHERE id=1;`);
    const pendingBefore = raw.prepare('SELECT * FROM sync_outbox').all();
    const v25 = MIGRATIONS.find(migration => migration.version === 25)!;
    raw.exec('BEGIN IMMEDIATE'); raw.exec(v25.sql);
    raw.prepare('INSERT INTO schema_migrations VALUES(?,1)').run(25); raw.exec('COMMIT');
    assert.equal((raw.prepare('SELECT MAX(version) v FROM schema_migrations').get() as { v: number }).v, 25);
    assert.deepEqual(raw.prepare('SELECT id,photo_removal_blocked FROM meals ORDER BY id').all().map(row => ({ ...row })), [
      { id: 'cloud-meal', photo_removal_blocked: null }, { id: 'local-meal', photo_removal_blocked: 0 },
    ]);
    assert.deepEqual(raw.prepare('SELECT * FROM sync_outbox').all(), pendingBefore);
    raw.close();

    const opened = await openNodeDb(path);
    try {
      assert.equal((await opened.db.getFirstAsync<{ v: number }>('SELECT MAX(version) v FROM schema_migrations'))?.v, MIGRATIONS.length);
      assert.deepEqual((await opened.db.getAllAsync<{ id: string; photo_removal_blocked: number | null }>(
        'SELECT id,photo_removal_blocked FROM meals ORDER BY id')).map(row => ({ ...row })), [
        { id: 'cloud-meal', photo_removal_blocked: null }, { id: 'local-meal', photo_removal_blocked: 0 },
      ]);
      assert.deepEqual(await opened.db.getAllAsync('SELECT * FROM sync_outbox'), pendingBefore);
      assert.equal(await migrateAgain(opened.db), MIGRATIONS.length);
      assert.deepEqual(await opened.db.getAllAsync('SELECT * FROM sync_outbox'), pendingBefore);
    } finally { opened.close(); }
  } finally { tmp.cleanup(); }
});

async function migrateAgain(db: Parameters<typeof serializeDirtyOutbox>[0]) {
  const { migrate } = await import('../src/infrastructure/persistence/migrations.ts');
  return migrate(db);
}

test('v17 升级保留已确认计划、现有游标和待推送快照，之后可纳入同版本号的另一计划', async () => {
  const tmp = makeTempDir('sync-plan-v18-');
  const path = join(tmp.dir, 'legacy.sqlite');
  try {
    const raw = new DatabaseSync(path);
    raw.exec('PRAGMA foreign_keys=ON; CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY,applied_at INTEGER NOT NULL)');
    for (const migration of MIGRATIONS.filter(item => item.version <= 17)) {
      raw.exec('BEGIN IMMEDIATE'); raw.exec(migration.sql);
      raw.prepare('INSERT INTO schema_migrations VALUES(?,?)').run(migration.version, 1); raw.exec('COMMIT');
    }
    raw.prepare('INSERT INTO sync_state(id,owner_user_id,dataset_id,device_id,cursor,updated_at) VALUES(1,?,?,?,?,1)')
      .run(identity.ownerUserId, identity.datasetId, identity.deviceId, 42);
    raw.exec(`INSERT INTO nutrition_plans(id,effective_at,confirmed_at,kcal_target,protein_g,fat_g,carbs_g,method_version,version)
      VALUES('local-plan',1,1,2000,120,60,240,'test',1)`);
    raw.prepare('UPDATE sync_outbox SET payload_json=?').run(JSON.stringify(planRecord('local-plan', null).payload));
    const local = raw.prepare('SELECT * FROM nutrition_plans').all();
    const outbox = raw.prepare('SELECT * FROM sync_outbox').all();
    const state = raw.prepare('SELECT * FROM sync_state').all()
      .map(row => ({ ...row, bootstrap_seed_table: 0, bootstrap_seed_after: null }));
    const readState = async (db: SqlDatabase) => (await db.getAllAsync<Record<string, unknown>>('SELECT * FROM sync_state'))
      .map(row => ({ ...row }));
    raw.close();
    const opened = await openNodeDb(path);
    try {
      assert.deepEqual(await opened.db.getAllAsync('SELECT * FROM nutrition_plans'), local);
      assert.deepEqual(await opened.db.getAllAsync('SELECT * FROM sync_outbox'), outbox);
      assert.deepEqual(await readState(opened.db), state);
      const cloud = planRecord('cloud-plan', 'local-plan');
      await opened.db.transaction(tx => withRemoteApplyGuard(tx, async () => {
        await applyRemoteRecords(tx, [cloud, cloud], 3);
      }));
      assert.equal((await opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM nutrition_plans WHERE version=1'))?.n, 2);
      assert.deepEqual(await opened.db.getAllAsync('SELECT * FROM sync_outbox'), outbox);
      assert.deepEqual(await readState(opened.db), state);
      assert.deepEqual(await opened.db.getAllAsync('PRAGMA foreign_key_check'), []);
      assert.equal(await migrateAgain(opened.db), MIGRATIONS.length);
    } finally { opened.close(); }
  } finally { tmp.cleanup(); }
});

for (const legacy of [false, true]) {
  test(`${legacy ? 'v18 待同步库升级' : '新库'}：空更新保留 outbox，实际字段和状态变化登记同步，远端应用无回声`, async () => {
    const tmp = makeTempDir('sync-trigger-change-');
    const path = join(tmp.dir, 'data.sqlite');
    if (legacy) {
      const raw = new DatabaseSync(path);
      try {
        raw.exec('PRAGMA foreign_keys=ON; CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY,applied_at INTEGER NOT NULL)');
        for (const migration of MIGRATIONS.filter(item => item.version <= 18)) {
          raw.exec(migration.sql);
          raw.prepare('INSERT INTO schema_migrations VALUES(?,1)').run(migration.version);
        }
      } finally { raw.close(); }
    }
    const opened = await openNodeDb(path, { migrate: !legacy });
    try {
      const { db } = opened;
      const outbox = () => db.getFirstAsync<{ operation_id: string; payload_json: string | null; deleted: number; state: string }>(
        "SELECT * FROM sync_outbox WHERE entity_type='meal' AND entity_id='meal-1'");
      await initializeSyncState(db, identity, 1);
      await seedMeal(db);
      // This pending, already-serialized v18 row must survive the upgrade byte for byte.
      const operation = '01234567-1234-4321-8123-890123456789';
      const initial = await db.getFirstAsync('SELECT 1 FROM sync_outbox');
      assert.ok(initial);
      await db.transaction(async tx => {
        const payload = legacy ? { schema_version: 1, legacy: 'v18' } : (await serializeEntity(tx, 'meal', 'meal-1')).payload;
        await tx.runAsync('UPDATE sync_outbox SET operation_id=?,payload_json=?,attempts=2', [operation, JSON.stringify(payload)]);
      });
      const before = await outbox();
      if (legacy) assert.equal(await migrateAgain(db), MIGRATIONS.length);
      assert.deepEqual(await outbox(), before);
      const noops = [
        "UPDATE meals SET meal_type=NULL,user_description=NULL,status=status,updated_at=1234 WHERE id='meal-1'",
        "UPDATE meal_photos SET width=width,relative_path='photos/another.jpg' WHERE id='photo-1'",
        "UPDATE food_items SET display_name=display_name,intake_ratio=intake_ratio,updated_at=1234 WHERE id='food-1'",
      ];
      for (const state of ['pending', 'isolated']) {
        await db.runAsync('UPDATE sync_outbox SET state=?,last_error=?', [state, state === 'isolated' ? 'test error' : null]);
        const snapshot = await outbox();
        for (const sql of noops) {
          await db.runAsync(sql);
          assert.deepEqual(await outbox(), snapshot);
        }
      }
      for (const sql of [
        "UPDATE meals SET user_description='已补记' WHERE id='meal-1'",
        "UPDATE meals SET user_description=NULL WHERE id='meal-1'",
        "UPDATE meals SET status='completed' WHERE id='meal-1'",
        "UPDATE meal_photos SET width=NULL WHERE id='photo-1'",
        "UPDATE meal_photos SET status='missing' WHERE id='photo-1'",
        "UPDATE food_items SET intake_ratio=0.5 WHERE id='food-1'",
        "UPDATE food_items SET status='deleted' WHERE id='food-1'",
        "UPDATE meals SET deleted_at=1235 WHERE id='meal-1'",
      ]) {
        const previous = await outbox();
        await db.runAsync(sql);
        const changed = await outbox();
        assert.notEqual(changed?.operation_id, previous?.operation_id, sql);
        assert.equal(changed?.payload_json, null, sql);
        assert.equal(changed?.state, 'pending', sql);
        await serializeDirtyOutbox(db, 1235);
        assert.ok((await outbox())?.payload_json);
      }
      assert.equal((await outbox())?.deleted, 1);
      const snapshot = await outbox();
      await db.transaction(tx => withRemoteApplyGuard(tx, async () => {
        await tx.runAsync("UPDATE meals SET deleted_at=NULL,meal_type='晚餐' WHERE id='meal-1'");
        await tx.runAsync("UPDATE meal_photos SET status='local_saved' WHERE id='photo-1'");
        await tx.runAsync("UPDATE food_items SET intake_ratio=1 WHERE id='food-1'");
        await applyRemoteRecord(tx, planRecord('remote-plan', null), 1236);
      }));
      assert.deepEqual(await outbox(), snapshot);
      assert.equal(await db.getFirstAsync("SELECT 1 FROM sync_outbox WHERE entity_id='remote-plan'"), null);
      await db.runAsync("DELETE FROM food_items WHERE id='food-1'");
      assert.notEqual((await outbox())?.operation_id, snapshot?.operation_id);
    } finally { opened.close(); tmp.cleanup(); }
  });
}

test('v13 档案只迁移一条 legacy 体重快照，重复迁移不复制', async () => {
  const tmp = makeTempDir('sync-legacy-weight-');
  try {
    const path = join(tmp.dir, 'legacy.sqlite');
    const raw = new DatabaseSync(path);
    raw.exec('PRAGMA foreign_keys=ON; CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY,applied_at INTEGER NOT NULL)');
    for (const migration of MIGRATIONS.filter(item => item.version <= 13)) {
      raw.exec('BEGIN IMMEDIATE'); raw.exec(migration.sql);
      raw.prepare('INSERT INTO schema_migrations VALUES(?,?)').run(migration.version, 1); raw.exec('COMMIT');
    }
    raw.prepare("INSERT INTO health_profiles(id,revision,input_json,eligibility_status,updated_at) VALUES('local',3,?,'eligible',1234)")
      .run(JSON.stringify({ weightKg: 64.5 }));
    raw.close();
    const opened = await openNodeDb(path);
    assert.deepEqual({ ...await opened.db.getFirstAsync<Record<string, unknown>>('SELECT * FROM weight_entries') }, {
      id: 'legacy_profile_snapshot', measured_at: 1234, weight_kg: 64.5, source: 'profile', created_at: 1234, updated_at: 1234, deleted_at: null,
    });
    await migrateAgain(opened.db);
    assert.equal((await opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM weight_entries'))?.n, 1);
    await initializeSyncState(opened.db, identity, 2000);
    await prepareInitialManifest(opened.db, 2001);
    const operations = await opened.db.getAllAsync<{ operation_id: string }>('SELECT operation_id FROM sync_outbox');
    assert.equal(operations.length, 2);
    for (const row of operations) assert.match(row.operation_id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    opened.close();
  } finally { tmp.cleanup(); }
});

test('v14 历史餐食升级 v15 后，汇总与改期、云端覆盖及硬删除对账一致', async () => {
  const tmp = makeTempDir('sync-v15-days-');
  try {
    const path = join(tmp.dir, 'legacy.sqlite');
    const raw = new DatabaseSync(path);
    raw.exec('PRAGMA foreign_keys=ON; CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY,applied_at INTEGER NOT NULL)');
    for (const migration of MIGRATIONS.filter(item => item.version <= 14)) {
      raw.exec('BEGIN IMMEDIATE'); raw.exec(migration.sql);
      raw.prepare('INSERT INTO schema_migrations VALUES(?,?)').run(migration.version, 1); raw.exec('COMMIT');
    }
    const insert = raw.prepare(`INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,status,created_at,updated_at,deleted_at)
      VALUES(?,?,?,480,?,?,0,0,?)`);
    const captured = Date.UTC(2025, 11, 31, 16);
    insert.run('live-a', 'op-a', captured, '2026-01-01', 'completed', null);
    insert.run('live-b', 'op-b', captured, '2026-01-01', 'completed', null);
    insert.run('cancelled', 'op-cancelled', captured, '2026-01-01', 'cancelled', null);
    insert.run('deleted', 'op-deleted', captured, '2026-01-02', 'completed', 1);
    raw.close();

    const opened = await openNodeDb(path);
    const { db } = opened;
    assert.deepEqual((await db.getAllAsync<{ statistics_date: string; live_meals: number }>('SELECT statistics_date,live_meals FROM meal_days ORDER BY statistics_date')).map(row => ({ ...row })), [
      { statistics_date: '2026-01-01', live_meals: 2 },
    ]);
    await updateMealDate(db, 'live-a', { selectedDate: '2026-01-02', today: '2026-01-03', minDate: '2025-01-01', now: Date.UTC(2026, 0, 3) });
    assert.deepEqual((await db.getAllAsync<{ statistics_date: string; live_meals: number }>('SELECT statistics_date,live_meals FROM meal_days ORDER BY statistics_date')).map(row => ({ ...row })), [
      { statistics_date: '2026-01-01', live_meals: 1 }, { statistics_date: '2026-01-02', live_meals: 1 },
    ]);
    await db.runAsync('PRAGMA recursive_triggers=ON');
    await db.runAsync("UPDATE meals SET statistics_date='2026-01-03' WHERE id='live-b'");
    await db.runAsync("UPDATE meals SET status='cancelled' WHERE id='live-a'");
    await db.runAsync('DELETE FROM meals');
    assert.equal(await db.getFirstAsync('SELECT 1 FROM meal_days'), null);
    opened.close();
  } finally { tmp.cleanup(); }
});

test('档案其他字段变化但体重不变时不新增体重记录', async () => {
  const tmp = makeTempDir('sync-stable-weight-');
  try {
    const opened = await openNodeDb(join(tmp.dir, 'data.sqlite'));
    await initializeSyncState(opened.db, identity, 1);
    const input = { age: 30, heightCm: 170, weightKg: 70, sex: 'male', activity: 'moderate', goal: 'maintain', healthScope: 'general' } as const;
    await saveHealthProfile(opened.db, input, null, 100);
    await saveHealthProfile(opened.db, { ...input, age: 31 }, 1, 101);
    const history = await listWeightHistory(opened.db);
    assert.equal(history.length, 1);
    assert.equal(history[0]?.id, 'profile-1');
    opened.close();
  } finally { tmp.cleanup(); }
});

test('v13 旧 CRUD 与所有聚合子写自动登记同一事务 dirty；离线重启后清单与序列化一致', async () => {
  const tmp = makeTempDir('sync-outbox-');
  const path = join(tmp.dir, 'data.sqlite');
  try {
    const first = await openNodeDb(path);
    await initializeSyncState(first.db, identity, 1);
    await seedMeal(first.db);
    await setMealType(first.db, 'meal-1', '晚餐', 1002);
    await updateMealDate(first.db, 'meal-1', { selectedDate: '2026-01-02', today: '2026-01-03', minDate: '2025-01-01', now: Date.UTC(2026, 0, 3) });
    await saveHealthProfile(first.db, { age: 30, heightCm: 170, weightKg: 70, sex: 'male', activity: 'moderate', goal: 'maintain', healthScope: 'general' }, null, 1004);
    await saveWeightEntry(first.db, { id: 'weight-manual', measuredAt: 1005, weightKg: 69.5, now: 1005 });
    assert.equal((await first.db.getFirstAsync<{ n: number }>("SELECT COUNT(*) n FROM sync_outbox WHERE entity_type='meal'"))?.n, 1);
    assert.ok(await first.db.getFirstAsync("SELECT 1 FROM sync_outbox WHERE entity_type='profile' AND payload_json IS NULL"));
    await prepareInitialManifest(first.db, 1006);
    assert.equal(await verifyInitialManifest(first.db), true);
    const before = await first.db.getAllAsync<{ payload_json: string }>('SELECT payload_json FROM sync_outbox ORDER BY entity_type,entity_id');
    const wire = before.map(row => row.payload_json).join('\n');
    assert.ok(!wire.includes('relative_path'));
    assert.ok(!wire.includes('photos/private'));
    assert.ok(!wire.includes('base64'));
    assert.ok(!wire.includes('unreliable_image'), '原始 AI 响应不得进入健康同步');
    for (const row of await first.db.getAllAsync<{ operation_id: string }>('SELECT operation_id FROM sync_outbox')) {
      assert.match(row.operation_id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    }
    const profilePayload = before.map(row => JSON.parse(row.payload_json) as { profile?: unknown; details?: { profileRevision?: number } }).find(payload => payload.profile);
    assert.equal(profilePayload?.details?.profileRevision, 1);
    assert.equal((await listWeightHistory(first.db)).length, 2);
    first.close();

    const reopened = await openNodeDb(path);
    assert.equal(await verifyInitialManifest(reopened.db), true);
    const after = await reopened.db.getAllAsync('SELECT payload_json FROM sync_outbox ORDER BY entity_type,entity_id');
    assert.deepEqual(after, before);
    reopened.close();
  } finally { tmp.cleanup(); }
});

test('保留清理等待墓碑确认，物理清理不重复推送墓碑', async () => {
  const tmp = makeTempDir('sync-retention-');
  try {
    const opened = await openNodeDb(join(tmp.dir, 'data.sqlite'));
    await initializeSyncState(opened.db, identity, 1);
    await seedMeal(opened.db);
    await cancelMeal(opened.db, 'meal-1', 2000);
    await opened.db.runAsync("UPDATE meals SET deleted_at=1 WHERE id='meal-1'");
    const purged = await purgeDeletedMealRemnants(opened.db, 100000, { intervalMs: 0, retentionMs: 0 });
    assert.equal(purged.purged, 0);
    assert.equal((await opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM food_items'))?.n, 1);
    await serializeDirtyOutbox(opened.db, 100001);
    const outbox = await opened.db.getFirstAsync<{ payload_json: string; deleted: number }>("SELECT payload_json,deleted FROM sync_outbox WHERE entity_type='meal'");
    assert.equal(outbox?.deleted, 1);
    assert.deepEqual(JSON.parse(outbox!.payload_json), { schema_version: 1 });
    assert.equal((await purgeDeletedMealRemnants(opened.db, 100002, { intervalMs: 0, retentionMs: 0 })).purged, 0);
    await opened.db.runAsync("DELETE FROM sync_outbox WHERE entity_type='meal'");
    assert.equal((await purgeDeletedMealRemnants(opened.db, 100003, { intervalMs: 0, retentionMs: 0 })).purged, 1);
    assert.equal((await opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM food_items'))?.n, 0);
    assert.equal(await opened.db.getFirstAsync("SELECT 1 FROM sync_outbox WHERE entity_type='meal'"), null);
    opened.close();
  } finally { tmp.cleanup(); }
});

test('远端精确版本恢复保留营养/纠正/来源，placeholder 不产生 AI 队列或费用且不回声', async () => {
  const tmp = makeTempDir('sync-restore-');
  try {
    const source = await openNodeDb(join(tmp.dir, 'source.sqlite'));
    await initializeSyncState(source.db, identity, 1);
    await seedMeal(source.db);
    const serialized = await source.db.transaction(async () => undefined).then(() => source.db.getFirstAsync('SELECT 1 FROM meals'));
    assert.ok(serialized);
    let record!: SyncRecord;
    await source.db.transaction(async tx => {
      const value = await serializeEntity(tx, 'meal', 'meal-1');
      record = { entity_type: 'meal', entity_id: 'meal-1', revision: 1, deleted: value.deleted, payload: value.payload };
    });
    const target = await openNodeDb(join(tmp.dir, 'target.sqlite'));
    await initializeSyncState(target.db, { ...identity, datasetId: 'dataset-b', deviceId: 'device-b' }, 1);
    await target.db.transaction(async tx => {
      await withRemoteApplyGuard(tx, async () => { assert.equal(await applyRemoteRecord(tx, record, 2000), true); });
    });
    assert.equal((await target.db.getFirstAsync<{ status: string }>('SELECT status FROM meal_photos'))?.status, 'missing');
    assert.equal((await target.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM food_items'))?.n, 1);
    assert.equal((await target.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM meal_food_corrections'))?.n, 1);
    assert.deepEqual({ ...await target.db.getFirstAsync<Record<string, unknown>>('SELECT model,prompt_version,state,attempts FROM ai_jobs') },
      { model: 'cloud_sync', prompt_version: 'cloud_sync', state: 'completed', attempts: 0 });
    assert.equal(await target.db.getFirstAsync('SELECT 1 FROM job_cost_consents'), null);
    assert.equal(await target.db.getFirstAsync('SELECT 1 FROM job_request_attempts'), null);
    assert.equal(await target.db.getFirstAsync('SELECT 1 FROM sync_outbox'), null);
    const count = (await target.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM food_items'))?.n;
    await target.db.transaction(async tx => {
      await withRemoteApplyGuard(tx, async () => { assert.equal(await applyRemoteRecord(tx, record, 2001), false); });
    });
    assert.equal((await target.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM food_items'))?.n, count);
    await target.db.runAsync("UPDATE meal_photos SET status='local_saved',relative_path='photos/local/original.jpg' WHERE id='photo-1'");
    await target.db.runAsync("DELETE FROM sync_outbox");
    const remote = JSON.parse(JSON.stringify(record.payload)) as { photos: { status: string }[] };
    remote.photos[0]!.status = 'missing';
    await target.db.transaction(async tx => {
      await withRemoteApplyGuard(tx, async () => {
        await applyRemoteRecord(tx, { ...record, revision: 2, payload: remote as unknown as Record<string, unknown> }, 2002, true);
      });
    });
    assert.deepEqual({ ...await target.db.getFirstAsync<Record<string, unknown>>('SELECT status,relative_path FROM meal_photos') },
      { status: 'local_saved', relative_path: 'photos/local/original.jpg' });
    source.close(); target.close();
  } finally { tmp.cleanup(); }
});

test('空设备删除墓碑不伪造餐食或子行，状态绑定拒绝跨 owner/dataset', async () => {
  const tmp = makeTempDir('sync-tombstone-');
  try {
    const opened = await openNodeDb(join(tmp.dir, 'data.sqlite'));
    await initializeSyncState(opened.db, identity, 1);
    await assert.rejects(initializeSyncState(opened.db, { ...identity, ownerUserId: 'owner-b' }, 2), /身份与数据集不一致/);
    await opened.db.transaction(async tx => {
      await withRemoteApplyGuard(tx, async () => {
        await applyRemoteRecord(tx, { entity_type: 'meal', entity_id: 'old-deleted', revision: 1, deleted: true, payload: null }, 1);
      });
    });
    assert.equal(await opened.db.getFirstAsync('SELECT 1 FROM meals'), null);
    assert.equal(await opened.db.getFirstAsync('SELECT 1 FROM meal_photos'), null);
    assert.equal(await opened.db.getFirstAsync('SELECT 1 FROM ai_jobs'), null);
    assert.equal((await getSyncState(opened.db))?.owner_user_id, 'owner-a');
    opened.close();
  } finally { tmp.cleanup(); }
});

test('三代营养计划逆序及重复拉取按依赖应用，父记录最终缺失时整批回滚', async () => {
  const tmp = makeTempDir('sync-plan-dependencies-');
  try {
    const opened = await openNodeDb(join(tmp.dir, 'data.sqlite'));
    await initializeSyncState(opened.db, identity, 1);
    const root = planRecord('plan-root', null, 1, 1);
    const child = planRecord('plan-child', root.entity_id, 1, 2);
    const grandchild = planRecord('plan-grandchild', child.entity_id, 1, 3);
    await opened.db.transaction(async tx => withRemoteApplyGuard(tx, async () => {
      await applyRemoteRecords(tx, [grandchild, child, root, grandchild], 1000);
    }));
    assert.deepEqual((await opened.db.getAllAsync<{ id: string; previous_plan_id: string | null }>('SELECT id,previous_plan_id FROM nutrition_plans ORDER BY version')).map(row => ({ ...row })), [
      { id: root.entity_id, previous_plan_id: null },
      { id: child.entity_id, previous_plan_id: root.entity_id },
      { id: grandchild.entity_id, previous_plan_id: child.entity_id },
    ]);
    assert.equal((await opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM sync_entity_versions'))?.n, 3);
    assert.deepEqual(await opened.db.getAllAsync('PRAGMA foreign_key_check'), []);
    await opened.db.transaction(async tx => withRemoteApplyGuard(tx, async () => {
      await applyRemoteRecords(tx, [grandchild, child, root], 1001);
    }));
    assert.equal((await opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM nutrition_plans'))?.n, 3);

    const missing = await openNodeDb(join(tmp.dir, 'missing.sqlite'));
    await initializeSyncState(missing.db, identity, 1);
    await assert.rejects(missing.db.transaction(async tx => withRemoteApplyGuard(tx, async () => {
      await applyRemoteRecords(tx, [planRecord('orphan', 'never-arrives')], 1002);
    })), error => error instanceof RemoteRecordDependencyError);
    assert.equal((await missing.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM nutrition_plans'))?.n, 0);
    assert.equal((await missing.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM sync_entity_versions'))?.n, 0);
    opened.close(); missing.close();
  } finally { tmp.cleanup(); }
});

test('父计划删除等待子计划解除引用；未解除时保留整链和原版本', async () => {
  const tmp = makeTempDir('sync-plan-delete-dependencies-');
  try {
    const opened = await openNodeDb(join(tmp.dir, 'data.sqlite'));
    await initializeSyncState(opened.db, identity, 1);
    const root = planRecord('plan-root', null, 1, 1);
    const child = planRecord('plan-child', root.entity_id, 1, 2);
    await opened.db.transaction(async tx => withRemoteApplyGuard(tx, async () => {
      await applyRemoteRecords(tx, [root, child], 1000);
    }));
    const detached = planRecord(child.entity_id, null, 2, 2);
    await opened.db.transaction(async tx => withRemoteApplyGuard(tx, async () => {
      await applyRemoteRecords(tx, [planDelete(root.entity_id, 2), detached], 1001);
    }));
    assert.equal(await opened.db.getFirstAsync('SELECT 1 FROM nutrition_plans WHERE id=?', [root.entity_id]), null);
    assert.equal((await opened.db.getFirstAsync<{ previous_plan_id: string | null }>('SELECT previous_plan_id FROM nutrition_plans WHERE id=?', [child.entity_id]))?.previous_plan_id, null);

    const blockedRoot = planRecord('blocked-root', null, 1, 3);
    const blockedChild = planRecord('blocked-child', blockedRoot.entity_id, 1, 4);
    await opened.db.transaction(async tx => withRemoteApplyGuard(tx, async () => {
      await applyRemoteRecords(tx, [blockedRoot, blockedChild], 1002);
    }));
    await assert.rejects(opened.db.transaction(async tx => withRemoteApplyGuard(tx, async () => {
      await applyRemoteRecords(tx, [planDelete(blockedRoot.entity_id, 2)], 1003);
    })), error => error instanceof RemoteRecordDependencyError);
    assert.equal((await opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM nutrition_plans WHERE id IN (?,?)', [blockedRoot.entity_id, blockedChild.entity_id]))?.n, 2);
    assert.equal((await opened.db.getFirstAsync<{ revision: number }>('SELECT revision FROM sync_entity_versions WHERE entity_id=?', [blockedRoot.entity_id]))?.revision, 1);
    opened.close();
  } finally { tmp.cleanup(); }
});

test('dirty 按类型批量预取并逐实体绑定 payload，与单实体序列化完全一致', async () => {
  const tmp = makeTempDir('sync-batch-serialize-');
  try {
    const opened = await openNodeDb(join(tmp.dir, 'data.sqlite'));
    await initializeSyncState(opened.db, identity, 1);
    await seedMeal(opened.db);
    await createMealWithPhotoAndJob(opened.db, mealInput({ clientOpId: 'client-2', mealId: 'meal-2', photoId: 'photo-2', jobId: 'job-2',
      relativePath: 'photos/private/meal-2.jpg' }));
    await saveHealthProfile(opened.db, { age: 30, heightCm: 170, weightKg: 70, sex: 'male', activity: 'moderate', goal: 'maintain', healthScope: 'general' }, null, 1004);
    await opened.db.runAsync(`INSERT INTO nutrition_plans(id,effective_at,confirmed_at,kcal_target,protein_g,fat_g,carbs_g,method_version)
      VALUES('plan-1',100,100,2000,100,60,250,'test')`);
    await saveWeightEntry(opened.db, { id: 'weight-manual', measuredAt: 1005, weightKg: 69.5, now: 1005 });
    const expected = new Map<string, Awaited<ReturnType<typeof serializeEntity>>>();
    await opened.db.transaction(async tx => {
      const dirty = await tx.getAllAsync<{ entity_type: string; entity_id: string }>(
        "SELECT entity_type,entity_id FROM sync_outbox WHERE payload_json IS NULL AND state='pending'");
      for (const row of dirty) expected.set(`${row.entity_type}:${row.entity_id}`,
        await serializeEntity(tx, row.entity_type as Parameters<typeof serializeEntity>[1], row.entity_id));
    });
    const statements: string[] = [];
    const db = traceSql(opened.db, statements);
    await serializeDirtyOutbox(db, 2000);
    assert.ok(expected.size >= 6);
    assert.ok(statements.length <= 16, `批量序列化 SQL 过多: ${statements.length}\n${statements.join('\n')}`);
    assert.equal(statements.filter(sql => sql.includes('FROM meals WHERE id IN')).length, 1);
    assert.equal(statements.filter(sql => sql.includes('ON CONFLICT(entity_type,entity_id) DO UPDATE SET deleted=excluded.deleted')).length, 4);
    const actual = await db.getAllAsync<{ entity_type: string; entity_id: string; deleted: number; payload_json: string }>(
      'SELECT entity_type,entity_id,deleted,payload_json FROM sync_outbox');
    assert.equal(actual.length, expected.size);
    for (const row of actual) {
      const value = expected.get(`${row.entity_type}:${row.entity_id}`);
      assert.ok(value, `缺少 ${row.entity_type}:${row.entity_id} 的期望 payload`);
      assert.equal(row.deleted, value.deleted ? 1 : 0);
      assert.deepEqual(JSON.parse(row.payload_json), JSON.parse(JSON.stringify(value.payload)));
    }
    opened.close();
  } finally { tmp.cleanup(); }
});

test('v20 清单只存版本与验证结果，事务内检测 payload 修改，重启后仍可校验', async () => {
  const tmp = makeTempDir('sync-small-state-');
  try {
    const opened = await openNodeDb(join(tmp.dir, 'data.sqlite'));
    await initializeSyncState(opened.db, identity, 1);
    await saveWeightEntry(opened.db, { id: 'weight-1', measuredAt: 100, weightKg: 70, now: 100 });
    const statements: string[] = [];
    const db = traceSql(opened.db, statements);
    await prepareInitialManifest(db, 101);
    assert.equal(statements.filter(sql => sql.startsWith('SELECT id FROM ')).length, 4);
    assert.equal(statements.filter(sql => sql.includes('INSERT INTO sync_outbox') && sql.includes(' SELECT ')).length, 1);
    const manifestBefore = await db.getFirstAsync<{ value: string }>('SELECT bootstrap_manifest_json value FROM sync_state WHERE id=1');
    assert.ok(manifestBefore?.value);
    assert.deepEqual(JSON.parse(manifestBefore.value), { version: 2 });

    statements.length = 0;
    const state = await getSyncState(db);
    assert.equal(state?.has_bootstrap_manifest, 1);
    assert.equal(Object.hasOwn(state!, 'bootstrap_manifest_json'), false);
    assert.equal(statements.length, 1);
    assert.ok(!statements[0]!.includes('SELECT *'));

    statements.length = 0;
    assert.equal(await verifyInitialManifest(db), true);
    assert.match(statements[0]!, /^SELECT bootstrap_manifest_json/);
    await db.runAsync("UPDATE sync_outbox SET attempts=attempts+1,updated_at=102 WHERE entity_id='weight-1'");
    assert.equal(await verifyInitialManifest(db), true);
    await assert.rejects(db.transaction(async tx => {
      await tx.runAsync("UPDATE sync_outbox SET payload_json='{}' WHERE entity_id='weight-1'");
      throw new Error('rollback');
    }), /rollback/);
    assert.equal(await verifyInitialManifest(db), true);
    await db.runAsync("UPDATE sync_outbox SET payload_json='{\"schema_version\":1}' WHERE entity_id='weight-1'");
    assert.equal(await verifyInitialManifest(db), false);
    const manifestAfter = await db.getFirstAsync<{ value: string }>('SELECT bootstrap_manifest_json value FROM sync_state WHERE id=1');
    assert.deepEqual(JSON.parse(manifestAfter!.value), { version: 2, changed: true });
    assert.equal((await getSyncState(db))?.has_bootstrap_manifest, 1);
    opened.close();
    const reopened = await openNodeDb(join(tmp.dir, 'data.sqlite'));
    assert.equal(await verifyInitialManifest(reopened.db), false);
    reopened.close();
  } finally { tmp.cleanup(); }
});

test('v19 完整清单升级后仍按原内容校验，保留 bootstrap 进度与待同步操作', async () => {
  const tmp = makeTempDir('sync-legacy-manifest-');
  const path = join(tmp.dir, 'data.sqlite');
  try {
    const raw = new DatabaseSync(path);
    let manifest: string;
    try {
      raw.exec('PRAGMA foreign_keys=ON; CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY,applied_at INTEGER NOT NULL)');
      for (const migration of MIGRATIONS.filter(item => item.version <= 19)) {
        raw.exec(migration.sql);
        raw.prepare('INSERT INTO schema_migrations VALUES(?,1)').run(migration.version);
      }
      const operation = { operation_id: '12345678-1234-4234-8234-123456789abc', entity_type: 'meal',
        entity_id: 'meal-1', deleted: 0, payload_json: '{"schema_version":1}' };
      manifest = JSON.stringify([operation]);
      raw.prepare(`INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,payload_json,created_at,updated_at)
        VALUES(?,?,?,?,?,1,1)`).run(...Object.values(operation));
      raw.prepare(`INSERT INTO sync_state(id,owner_user_id,dataset_id,device_id,generation,bootstrap_snapshot_id,bootstrap_offset,
        bootstrap_manifest_json,updated_at) VALUES(1,?,?,?,3,'snapshot-a',40,?,1)`)
        .run(identity.ownerUserId, identity.datasetId, identity.deviceId, manifest);
    } finally { raw.close(); }
    const opened = await openNodeDb(path);
    try {
      assert.equal(await verifyInitialManifest(opened.db), true);
      const state = await getSyncState(opened.db);
      assert.equal(state?.has_bootstrap_manifest, 1);
      assert.equal(state?.bootstrap_snapshot_id, 'snapshot-a');
      assert.equal(state?.bootstrap_offset, 40);
      assert.equal((await opened.db.getFirstAsync<{ value: string }>(
        'SELECT bootstrap_manifest_json value FROM sync_state'))?.value, manifest);
      await opened.db.runAsync("UPDATE sync_outbox SET payload_json='{}'");
      assert.equal(await verifyInitialManifest(opened.db), false);
    } finally { opened.close(); }
  } finally { tmp.cleanup(); }
});

test('v20 修复操作 ID 只访问部分索引，保留已入队的 UUID、内容和重试状态', async () => {
  const tmp = makeTempDir('sync-indexed-id-repair-');
  const opened = await openNodeDb(join(tmp.dir, 'data.sqlite'));
  try {
    const { db } = opened;
    const valid = '12345678-1234-4234-8234-123456789abc';
    await db.runAsync(`INSERT INTO sync_outbox(operation_id,entity_type,entity_id,payload_json,state,attempts,last_error,created_at,updated_at)
      VALUES (?,'meal','new','{}','pending',3,NULL,1,1), ('meal:old','meal','old','{}','isolated',2,'old error',1,1)`, [valid]);
    const read = () => db.getAllAsync<{ operation_id: string; entity_id: string }>('SELECT * FROM sync_outbox ORDER BY entity_id');
    const before = await read();
    const statements: string[] = [];
    await serializeDirtyOutbox(traceSql(db, statements), 2);
    const repairSql = statements.find(sql => sql.startsWith('UPDATE sync_outbox SET operation_id='))!;
    const plan = await db.getAllAsync<{ detail: string }>('EXPLAIN QUERY PLAN ' + repairSql);
    assert.ok(plan.some(step => step.detail.includes('idx_sync_outbox_invalid_operation')));
    const after = await read();
    assert.deepEqual(after[0], before[0]);
    assert.match(after[1]!.operation_id, /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    assert.deepEqual({ ...after[1], operation_id: before[1]!.operation_id }, { ...before[1] });
    await serializeDirtyOutbox(db, 3);
    assert.deepEqual(await read(), after);
  } finally { opened.close(); tmp.cleanup(); }
});

test('首次清单的每个写事务最多处理 100 个实体，ID 修复与序列化共享上限', async t => {
  const tmp = makeTempDir('sync-manifest-batch-cap-');
  const opened = await openNodeDb(join(tmp.dir, 'data.sqlite'));
  try {
    const { db } = opened;
    await db.execAsync(`
      WITH RECURSIVE seq(n) AS (VALUES(0) UNION ALL SELECT n+1 FROM seq WHERE n<99)
      INSERT INTO weight_entries(id,measured_at,weight_kg,source,created_at,updated_at)
      SELECT printf('serialize-%03d',n),100+n,60+n%5,'manual',10,20 FROM seq;

      WITH RECURSIVE seq(n) AS (VALUES(0) UNION ALL SELECT n+1 FROM seq WHERE n<98)
      INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,payload_json,state,attempts,last_error,created_at,updated_at)
      SELECT printf('weight_entry:repair-%03d',n),'weight_entry',printf('repair-%03d',n),1,'{"schema_version":1}',
        CASE n%2 WHEN 0 THEN 'pending' ELSE 'isolated' END,3,CASE n%2 WHEN 1 THEN 'old error' END,10,20 FROM seq
      UNION ALL
      SELECT '00000000-0000-4000-8000-'||printf('%012d',measured_at-100),'weight_entry',id,0,NULL,'pending',0,NULL,10,20
        FROM weight_entries;
    `);
    await initializeSyncState(db, identity, 1);
    const readOutbox = () => db.getAllAsync<OutboxRow>('SELECT * FROM sync_outbox ORDER BY entity_id');
    const before = await readOutbox();
    const weights = await listWeightHistory(db);
    const expectedWeights = new Map(weights.map(weight => [weight.id, { ...weight }]));

    // Record actual row changes in SQLite, including when a batch writes an entity more than once.
    await db.execAsync(`
      CREATE TEMP TABLE manifest_writes(entity_type TEXT, entity_id TEXT, registered INTEGER, repaired INTEGER, serialized INTEGER);
      CREATE TEMP TRIGGER observe_outbox_insert AFTER INSERT ON main.sync_outbox
      BEGIN
        INSERT INTO manifest_writes VALUES(NEW.entity_type,NEW.entity_id,1,0,0);
      END;
      CREATE TEMP TRIGGER observe_outbox_update AFTER UPDATE ON main.sync_outbox
      BEGIN
        INSERT INTO manifest_writes VALUES(NEW.entity_type,NEW.entity_id,0,
          OLD.operation_id IS NOT NEW.operation_id,OLD.payload_json IS NULL AND NEW.payload_json IS NOT NULL);
      END;
    `);
    type Batch = { registered: number; repaired: number; serialized: number; entities: number; published: boolean };
    const batches: Batch[] = [];
    const observedDb: SqlDatabase = {
      ...db,
      transaction: work => db.transaction(async tx => {
        await tx.runAsync('DELETE FROM manifest_writes');
        await work(tx);
        const counts = await tx.getFirstAsync<Omit<Batch, 'published'>>(`
          SELECT COALESCE(SUM(registered),0) AS registered,COALESCE(SUM(repaired),0) AS repaired,
            COALESCE(SUM(serialized),0) AS serialized,COUNT(*) AS entities
          FROM (SELECT MAX(registered) AS registered,MAX(repaired) AS repaired,MAX(serialized) AS serialized
            FROM manifest_writes GROUP BY entity_type,entity_id)`);
        assert.ok(counts);
        const published = (await getSyncState(tx))?.has_bootstrap_manifest === 1;
        batches.push({ ...counts, published });
        if (published) {
          assert.equal(await tx.getFirstAsync(`SELECT 1 FROM sync_outbox
            WHERE operation_id LIKE 'weight_entry:repair-%' OR (state='pending' AND payload_json IS NULL)`), null);
        }
      }),
    };
    await prepareInitialManifest(observedDb, 30);
    t.diagnostic(JSON.stringify(batches));
    for (const [index, batch] of batches.entries()) {
      assert.ok(batch.entities <= 100, `事务 ${index + 1} 超出 100 个实体的上限：${JSON.stringify(batch)}`);
    }
    assert.equal(batches.reduce((sum, batch) => sum + batch.repaired, 0), 99);
    assert.equal(batches.reduce((sum, batch) => sum + batch.serialized, 0), 100);
    assert.ok(batches.at(-1)?.published);
    assert.ok(batches.slice(0, -1).every(batch => !batch.published));

    const after = await readOutbox();
    assert.equal(after.length, 199);
    for (const [index, row] of after.entries()) {
      const previous = before[index]!;
      if (previous.payload_json !== null) {
        assert.match(row.operation_id, /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
        assert.deepEqual({ ...row, operation_id: previous.operation_id }, { ...previous });
      } else {
        assert.deepEqual({ ...row, payload_json: null, updated_at: previous.updated_at }, { ...previous });
        assert.deepEqual(JSON.parse(row.payload_json!), { schema_version: 1, weight: expectedWeights.get(row.entity_id) });
      }
    }
    assert.equal(await verifyInitialManifest(db), true);
    const readManifest = () => db.getFirstAsync('SELECT bootstrap_manifest_json FROM sync_state WHERE id=1');
    const manifest = await readManifest();
    await prepareInitialManifest(db, 40);
    assert.deepEqual(await readOutbox(), after);
    assert.deepEqual(await readManifest(), manifest);
    assert.equal(await verifyInitialManifest(db), true);
  } finally { opened.close(); tmp.cleanup(); }
});

test('首次同步批次间可读首页；并发本地变更与中断重启后只发布完整清单', { timeout: 5000 }, async () => {
  const tmp = makeTempDir('sync-resume-seed-');
  const path = join(tmp.dir, 'data.sqlite');
  let opened = await openNodeDb(path);
  const firstBatch = Promise.withResolvers<void>();
  const releaseFirst = Promise.withResolvers<void>();
  const serialized = Promise.withResolvers<void>();
  const interrupt = Promise.withResolvers<void>();
  let preparing: Promise<void> | undefined;
  try {
    const { db } = opened;
    await db.runAsync(`WITH RECURSIVE seq(n) AS (VALUES(0) UNION ALL SELECT n+1 FROM seq WHERE n<204)
      INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,status,created_at,updated_at)
      SELECT printf('meal-%03d',n),printf('op-%03d',n),1,0,'2026-01-01','completed',1,1 FROM seq`);
    await initializeSyncState(db, identity, 1);
    await db.runAsync(`INSERT INTO sync_outbox(operation_id,entity_type,entity_id,created_at,updated_at)
      VALUES('12345678-1234-4234-8234-123456789abc','meal','meal-000',1,1)`);

    let writes = 0;
    let interruptNext = false;
    let manifestReady = false;
    const writer: SqlDatabase = {
      ...db,
      transaction: async work => {
        let firstSerialization = false;
        await db.transaction(async tx => {
          await work(tx);
          if (++writes === 1) { firstBatch.resolve(); await releaseFirst.promise; }
          if (interruptNext) throw new Error('interrupt before commit');
          firstSerialization = !!await tx.getFirstAsync(
            "SELECT 1 FROM sync_outbox WHERE entity_id='meal-000' AND payload_json IS NOT NULL");
        });
        if (firstSerialization) {
          serialized.resolve();
          await interrupt.promise;
          interruptNext = true;
        }
      },
    };
    preparing = prepareInitialManifest(writer, 100).then(() => { manifestReady = true; });
    const failed = assert.rejects(preparing, /interrupt before commit/);
    void failed.catch(() => undefined);
    await Promise.race([firstBatch.promise, preparing]);
    const home = loadDashboard(db, 100, 0, '2026-01-01');
    const behindCursor = createMealWithPhotoAndJob(db, mealInput({ mealId: 'earlier-than-cursor', statisticsDate: '2026-01-02' }));
    releaseFirst.resolve();
    assert.equal((await home).meals.length, 205);
    assert.equal(manifestReady, false);
    assert.equal((await getSyncState(db))?.has_bootstrap_manifest, 0);
    await behindCursor;

    await Promise.race([serialized.promise, preparing]);
    const getOperations = (database: SqlDatabase) => database.getAllAsync<{
      operation_id: string; entity_id: string; deleted: number; payload_json: string | null;
    }>('SELECT operation_id,entity_id,deleted,payload_json FROM sync_outbox ORDER BY entity_id');
    const partial = await getOperations(db);
    assert.equal(partial.filter(row => row.payload_json !== null).length, 100);
    assert.equal(await verifyInitialManifest(db), false);
    assert.equal(partial.find(row => row.entity_id === 'meal-000')?.operation_id, '12345678-1234-4234-8234-123456789abc');

    await setMealType(db, 'meal-001', '晚餐', 101);
    await cancelMeal(db, 'meal-002', 102);
    await db.runAsync("DELETE FROM meals WHERE id='meal-204'");
    const beforeRestart = await getOperations(db);
    interrupt.resolve();
    await failed;
    assert.deepEqual(await getOperations(db), beforeRestart, 'the interrupted serialization batch rolled back');
    assert.equal((await getSyncState(db))?.has_bootstrap_manifest, 0);

    opened.close();
    opened = await openNodeDb(path);
    await Promise.all([prepareInitialManifest(opened.db, 200), prepareInitialManifest(opened.db, 201)]);
    assert.equal((await getSyncState(opened.db))?.has_bootstrap_manifest, 1);
    assert.equal(await verifyInitialManifest(opened.db), true);
    const restored = await getOperations(opened.db);
    assert.equal(restored.length, 206);
    assert.equal(new Set(restored.map(row => row.operation_id)).size, 206);
    for (const [index, row] of restored.entries()) {
      assert.equal(row.operation_id, beforeRestart[index]!.operation_id, row.entity_id);
      const payload = JSON.parse(row.payload_json!);
      if (row.entity_id === 'meal-001') assert.equal(payload.meal.meal_type, '晚餐');
      else if (row.entity_id === 'meal-002' || row.entity_id === 'meal-204') {
        assert.equal(row.deleted, 1);
        assert.deepEqual(payload, { schema_version: 1 });
      } else {
        assert.equal(row.deleted, 0);
        assert.equal(payload.meal.id, row.entity_id);
      }
    }
    await prepareInitialManifest(opened.db, 300);
    assert.deepEqual(await getOperations(opened.db), restored);
  } finally {
    releaseFirst.resolve();
    interrupt.resolve();
    await preparing?.catch(() => undefined);
    opened.close();
    tmp.cleanup();
  }
});

test('登记批次提交后重启，从已保存的主键续跑并保留已登记的操作 ID', async () => {
  const tmp = makeTempDir('sync-resume-registration-');
  const path = join(tmp.dir, 'data.sqlite');
  let opened = await openNodeDb(path);
  try {
    const { db } = opened;
    await db.runAsync(`WITH RECURSIVE seq(n) AS (VALUES(0) UNION ALL SELECT n+1 FROM seq WHERE n<100)
      INSERT INTO weight_entries(id,measured_at,weight_kg,source,created_at,updated_at)
      SELECT printf('weight-%03d',n),1,70,'manual',1,1 FROM seq`);
    await initializeSyncState(db, identity, 1);
    const getIds = (database: SqlDatabase) => database.getAllAsync(
      'SELECT entity_id,operation_id FROM sync_outbox ORDER BY entity_id');
    const stopAfterFirstWeightCommit: SqlDatabase = {
      ...db,
      transaction: async work => {
        await db.transaction(work);
        if (await db.getFirstAsync('SELECT 1 FROM sync_outbox')) throw new Error('stop after seed commit');
      },
    };
    await assert.rejects(prepareInitialManifest(stopAfterFirstWeightCommit, 2), /stop after seed commit/);
    const seeded = await getIds(db);
    assert.equal(seeded.length, 100);
    assert.equal((await getSyncState(db))?.has_bootstrap_manifest, 0);
    opened.close();
    opened = await openNodeDb(path);
    const statements: string[] = [];
    await prepareInitialManifest(traceSql(opened.db, statements), 3);
    assert.equal(statements.filter(sql => sql.startsWith('SELECT id FROM')).length, 1);
    assert.match(statements.find(sql => sql.startsWith('SELECT id FROM'))!, /FROM weight_entries\s+WHERE id>\?/);
    const all = await getIds(opened.db);
    assert.equal(all.length, 101);
    assert.deepEqual(all.slice(0, 100), seeded);
    assert.equal(await verifyInitialManifest(opened.db), true);
  } finally { opened.close(); tmp.cleanup(); }
});
