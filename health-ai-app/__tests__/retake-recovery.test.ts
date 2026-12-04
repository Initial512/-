import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { createMealDetailReader } from '../src/application/mealDetail.ts';
import { keepRetakeRecords, recoverRetakes } from '../src/application/retakeRecovery.ts';
import { deferredStartupMaintenance } from '../src/application/keyAndMaintenance.ts';
import { cancelMeal } from '../src/infrastructure/persistence/mealRepository.ts';
import { MIGRATIONS, migrate } from '../src/infrastructure/persistence/migrations.ts';
import { thumbRelativePath } from '../src/domain/photos/photoPaths.ts';
import { makeEnv, makeTempDir, openNodeDb, writeFakePhoto } from './helpers/nodeAdapters.ts';

test('F-05 预检拒绝不可替换的旧记录，重拍文件复制失败时可用同一操作重试', async () => {
  const env = await makeEnv();
  try {
    const { deps } = env;
    const sourceUri = await writeFakePhoto(env.srcDir, 'original.jpg');
    const input = { sourceUri, captureSource: 'camera' as const, width: 60, height: 80 };
    const old = await submitPhoto(deps, { ...input, clientOpId: 'original' });
    const retake = { ...input, clientOpId: 'replacement', retake: { oldMealId: old.mealId, mealType: null } };
    await assert.rejects(submitPhoto(deps, retake), /原记录状态已变化/);
    await deps.db.runAsync("UPDATE ai_jobs SET state='failed_final' WHERE meal_id=?", [old.mealId]);
    await assert.rejects(submitPhoto(deps, { ...retake, sourceUri: sourceUri + '-missing' }));
    assert.equal((await deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM meals'))?.n, 1);
    const original = await deps.db.getFirstAsync<{relative_path: string}>('SELECT relative_path FROM meal_photos');
    assert.ok(await deps.files.size(original!.relative_path) > 0);
    const saved = await submitPhoto(deps, retake);
    assert.equal((await submitPhoto(deps, retake)).mealId, saved.mealId);
    assert.equal((await deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM meals WHERE deleted_at IS NULL'))?.n, 1);
  } finally { env.cleanup(); }
});

// 'verifying'：恢复流程正在事务外校验文件时，用户点了「两条都保留」——它先提交，于是它生效，恢复不再改动任何东西。
for (const winner of ['keep', 'verifying'] as const) {
  test(`FIX2 retake first committed decision wins: ${winner}`, async () => {
    const env = await makeEnv();
    try {
      const input = { sourceUri: await writeFakePhoto(env.srcDir, 'retake-race.jpg'), captureSource: 'camera' as const, width: 60, height: 80 };
      const old = await submitPhoto(env.deps, { ...input, clientOpId: 'old' });
      await env.deps.db.runAsync("UPDATE ai_jobs SET state='failed_final' WHERE meal_id=?", [old.mealId]);
      await env.deps.db.execAsync(`CREATE TRIGGER interrupt_retake BEFORE UPDATE OF status ON retake_operations
        WHEN NEW.status='completed' BEGIN SELECT RAISE(ABORT, 'interrupted'); END;`);
      await submitPhoto(env.deps, { ...input, clientOpId: 'new', retake: { oldMealId: old.mealId, mealType: null } });
      await env.deps.db.execAsync('DROP TRIGGER interrupt_retake');
      const reopened = await openNodeDb(env.dbPath);
      try {
        const deps = { ...env.deps, db: reopened.db };
        const entered = Promise.withResolvers<void>();
        const release = Promise.withResolvers<void>();
        const sha = deps.files.sha256.bind(deps.files);
        let hashCalls = 0;
        deps.files = { ...deps.files, sha256: async path => {
          hashCalls++;
          entered.resolve();
          await release.promise;
          return sha(path);
        } };
        if (winner === 'verifying') {
          const recovery = recoverRetakes(deps);
          await entered.promise;
          assert.equal(await keepRetakeRecords(deps, 'new'), 'kept', '文件校验不再占写锁，用户的选择可以先提交');
          release.resolve();
          await recovery;
        } else {
          const wait = deps.db.transaction(async () => { entered.resolve(); await release.promise; });
          await entered.promise;
          const keep = keepRetakeRecords(deps, 'new');
          const recovery = recoverRetakes(deps);
          release.resolve();
          await wait;
          assert.equal(await keep, 'kept');
          await recovery;
        }
        assert.equal(await keepRetakeRecords(deps, 'new'), 'kept');
        await recoverRetakes(deps);
        assert.equal(hashCalls, winner === 'keep' ? 0 : 1);
        const row = await deps.db.getFirstAsync<{ deleted_at: number | null; relative_path: string }>(
          'SELECT m.deleted_at,p.relative_path FROM meals m JOIN meal_photos p ON p.meal_id=m.id WHERE m.id=?', [old.mealId]);
        assert.equal(row?.deleted_at, null);
        assert.equal(await deps.files.exists(row!.relative_path), true);
        assert.equal(await deps.files.exists(thumbRelativePath(row!.relative_path)), true);
      } finally { reopened.close(); }
    } finally { env.cleanup(); }
  });
}

test('FIX2 retake first committed decision wins: recovery (a stale keep cannot undo it)', async () => {
  const env = await makeEnv();
  try {
    const input = { sourceUri: await writeFakePhoto(env.srcDir, 'retake-done.jpg'), captureSource: 'camera' as const, width: 60, height: 80 };
    const old = await submitPhoto(env.deps, { ...input, clientOpId: 'old' });
    await env.deps.db.runAsync("UPDATE ai_jobs SET state='failed_final' WHERE meal_id=?", [old.mealId]);
    await env.deps.db.execAsync(`CREATE TRIGGER interrupt_retake BEFORE UPDATE OF status ON retake_operations
      WHEN NEW.status='completed' BEGIN SELECT RAISE(ABORT, 'interrupted'); END;`);
    await submitPhoto(env.deps, { ...input, clientOpId: 'new', retake: { oldMealId: old.mealId, mealType: null } });
    await env.deps.db.execAsync('DROP TRIGGER interrupt_retake');
    await recoverRetakes(env.deps);
    assert.equal(await keepRetakeRecords(env.deps, 'new'), 'already_replaced');
    const row = await env.deps.db.getFirstAsync<{ deleted_at: number | null }>('SELECT deleted_at FROM meals WHERE id=?', [old.mealId]);
    assert.notEqual(row?.deleted_at, null);
  } finally { env.cleanup(); }
});

for (const scenario of ['atomic_retry', 'old_already_gone', 'missing_thumbnail', 'missing_replacement'] as const) {
  test(`retake recovery: ${scenario}`, async () => {
    const env = await makeEnv();
    const { deps } = env;
    try {
      const sourceUri = await writeFakePhoto(env.srcDir, 'retake.jpg');
      const input = { sourceUri, captureSource: 'camera' as const, width: 60, height: 80 };
      const old = await submitPhoto(deps, { ...input, clientOpId: 'old' });
      await deps.db.runAsync("UPDATE ai_jobs SET state='failed_final' WHERE meal_id=?", [old.mealId]);
      // Fail after SQL has attempted logical deletion, before completion can commit.
      await deps.db.execAsync(`CREATE TRIGGER interrupt_retake BEFORE UPDATE OF status ON retake_operations
        WHEN NEW.status='completed' BEGIN SELECT RAISE(ABORT, 'interrupted'); END;`);
      const replacement = await submitPhoto(deps, { ...input, clientOpId: 'retake',
        retake: { oldMealId: old.mealId, mealType: '晚餐' } });
      const operation = () => deps.db.getFirstAsync<{status: string; last_error: string | null}>(
        "SELECT status,last_error FROM retake_operations WHERE operation_id='retake'");
      const oldRow = () => deps.db.getFirstAsync<{deleted_at: number | null}>(
        'SELECT deleted_at FROM meals WHERE id=?', [old.mealId]);
      assert.equal((await oldRow())?.deleted_at, null);
      assert.deepEqual({ ...await operation() }, { status: 'pending', last_error: 'retryable_io_or_db' });
      await deps.db.execAsync('DROP TRIGGER interrupt_retake;');
      if (scenario === 'old_already_gone') await cancelMeal(deps.db, old.mealId, deps.now());
      if (scenario === 'missing_thumbnail') {
        const photo = await deps.db.getFirstAsync<{relative_path: string}>('SELECT relative_path FROM meal_photos WHERE meal_id=?', [replacement.mealId]);
        await deps.files.remove(thumbRelativePath(photo!.relative_path));
      }
      if (scenario === 'missing_replacement') await cancelMeal(deps.db, replacement.mealId, deps.now());

      const reopened = await openNodeDb(env.dbPath);
      try {
        await deferredStartupMaintenance({ ...deps, db: reopened.db });
        await deferredStartupMaintenance({ ...deps, db: reopened.db });
      } finally { reopened.close(); }
      const incomplete = scenario === 'missing_thumbnail' || scenario === 'missing_replacement';
      assert.equal((await oldRow())?.deleted_at, incomplete ? null : deps.now());
      assert.equal((await operation())?.status, scenario === 'missing_thumbnail' ? 'pending' : scenario === 'missing_replacement' ? 'failed' : 'completed');
      assert.equal((await deps.db.getFirstAsync<{n: number}>('SELECT COUNT(*) n FROM ai_jobs WHERE meal_id=?', [replacement.mealId]))?.n, 1);
      assert.equal((await deps.db.getFirstAsync<{meal_type: string}>('SELECT meal_type FROM meals WHERE id=?', [replacement.mealId]))?.meal_type, '晚餐');
      if (scenario === 'missing_thumbnail') {
        const reader = createMealDetailReader({ ...deps, verifiedKeyInstance: () => Promise.resolve(null) });
        assert.equal((await reader.read(old.mealId)).retake?.last_error, 'replacement_files_incomplete');
        assert.equal((await reader.read(replacement.mealId)).retake?.operation_id, 'retake');
        await keepRetakeRecords(deps, 'retake');
        await deferredStartupMaintenance(deps);
        assert.equal((await oldRow())?.deleted_at, null);
        assert.equal((await reader.read(old.mealId)).retake, null);
      }
    } finally { env.cleanup(); }
  });
}

test('v8 SQLite upgrades in place, retries an interrupted v9 transaction and preserves existing photos and jobs', async () => {
  const temp = makeTempDir('retake-v8-');
  const path = join(temp.dir, 'health_data.sqlite');
  try {
    const old = new DatabaseSync(path);
    try {
      old.exec('PRAGMA foreign_keys=ON; CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);');
      for (const migration of MIGRATIONS.filter(m => m.version < 9)) {
        old.exec(migration.sql);
        old.prepare('INSERT INTO schema_migrations VALUES (?, 0)').run(migration.version);
      }
      old.exec(`INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,status,created_at,updated_at)
        VALUES ('legacy','op',0,480,'2026-10-01','queued',0,0);
        INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,capture_source,status,created_at)
        VALUES ('photo','legacy','photos/legacy.jpg',printf('%064d',0),256,'library','local_saved',0);
        INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,prompt_version,created_at,updated_at)
        VALUES ('waiting','waiting','recognize_photo','legacy','photo','queued','old',0,0),
          ('granted','granted','recognize_photo','legacy','photo','queued','old',0,0);
        INSERT INTO job_cost_consents VALUES ('granted','granted',0,'new_photo','old','old',3,2,'instance');
        BEGIN IMMEDIATE;`);
      old.exec(MIGRATIONS.find(m => m.version === 9)!.sql);
      // Closing the legacy connection before COMMIT simulates an interrupted migration.
    } finally { old.close(); }
    const upgraded = await openNodeDb(path);
    try {
      assert.equal(await migrate(upgraded.db), MIGRATIONS.length);
      assert.deepEqual(await upgraded.db.getAllAsync('PRAGMA foreign_key_check'), []);
      assert.equal((await upgraded.db.getFirstAsync<{relative_path: string}>('SELECT relative_path FROM meal_photos'))?.relative_path, 'photos/legacy.jpg');
      assert.equal((await upgraded.db.getFirstAsync<{n: number}>('SELECT count(*) n FROM ai_jobs'))?.n, 2);
      assert.equal((await upgraded.db.getFirstAsync<{remaining_requests: number}>('SELECT remaining_requests FROM job_cost_consents'))?.remaining_requests, 2);
      assert.equal(await upgraded.db.getFirstAsync("SELECT job_id FROM job_cost_consents WHERE job_id='waiting'"), null);
    } finally { upgraded.close(); }
  } finally { temp.cleanup(); }
});

test('v9 SQLite retries an interrupted v10 upgrade and preserves food, photo, consent and request snapshots', async () => {
  const temp = makeTempDir('intake-v9-');
  const path = join(temp.dir, 'health_data.sqlite');
  const tables = ['meals', 'meal_photos', 'food_items', 'ai_jobs', 'job_cost_consents', 'job_request_attempts'];
  const capture = (db: DatabaseSync) => tables.map(table => db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all());
  try {
    const old = new DatabaseSync(path);
    let before: ReturnType<typeof capture>;
    try {
      old.exec('PRAGMA foreign_keys=ON; CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);');
      for (const migration of MIGRATIONS.filter(m => m.version <= 9)) {
        old.exec(migration.sql);
        old.prepare('INSERT INTO schema_migrations VALUES (?, 0)').run(migration.version);
      }
      old.exec(`INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,status,revision,created_at,updated_at)
        VALUES ('legacy','op',0,480,'2026-10-01','completed',1,0,0);
        INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,capture_source,status,created_at)
        VALUES ('photo','legacy','photos/legacy.jpg',printf('%064d',0),256,'library','local_saved',0);
        INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,prompt_version,created_at,updated_at)
        VALUES ('saved','saved','recognize_photo','legacy','photo','completed','old',0,0),
          ('queued','queued','recognize_photo','legacy','photo','queued','old',0,0),
          ('uncertain','uncertain','recognize_photo','legacy','photo','queued','old',0,0);
        INSERT INTO job_cost_consents VALUES
          ('queued','granted',0,'new_photo','old','old',3,2,'instance'),
          ('uncertain','delivery_uncertain',0,'new_photo','old','old',3,1,'instance');
        INSERT INTO job_request_attempts(job_id,started_at,finished_at,outcome)
        VALUES ('queued',1,2,'not_sent'), ('uncertain',3,4,'delivery_uncertain');
        INSERT INTO food_items(id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,
          source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index)
        VALUES ('food','legacy',1,'历史菜品','active',156.25,110.5,212.25,12.5,3.25,19.75,'ai_fallback','old','old','[]',0,'photo','saved',0);`);
      before = capture(old);
      old.exec('BEGIN IMMEDIATE;');
      old.exec(MIGRATIONS.find(m => m.version === 10)!.sql);
      old.exec('INSERT INTO schema_migrations VALUES (10, 0);');
    } finally { old.close(); }

    const recovery = new DatabaseSync(path);
    try {
      assert.equal(recovery.prepare('SELECT MAX(version) AS v FROM schema_migrations').get()!.v, 9);
      assert.deepEqual(capture(recovery), before);
    } finally { recovery.close(); }

    const upgraded = await openNodeDb(path);
    try {
      assert.equal(await migrate(upgraded.db), MIGRATIONS.length);
      assert.equal(await migrate(upgraded.db), MIGRATIONS.length);
      assert.deepEqual(await upgraded.db.getAllAsync('PRAGMA foreign_key_check'), []);
    } finally { upgraded.close(); }
    const reopened = new DatabaseSync(path);
    try {
      const after = capture(reopened);
      assert.equal(after[1]![0]!.remote_photo_json, null);
      delete after[1]![0]!.remote_photo_json;
      assert.equal(after[1]![0]!.nutrition_deleted, 0);
      delete after[1]![0]!.nutrition_deleted;
      assert.equal(after[0]![0]!.photo_removal_blocked, 0);
      delete after[0]![0]!.photo_removal_blocked;
      assert.equal(after[1]![0]!.official, null);
      delete after[1]![0]!.official;
      assert.equal(after[1]![0]!.deletion_confirmed, 0);
      delete after[1]![0]!.deletion_confirmed;
      assert.equal(after[2]![0]!.intake_ratio, 1);
      delete after[2]![0]!.intake_ratio;
      assert.deepEqual(after, before);
    } finally { reopened.close(); }
  } finally { temp.cleanup(); }
});
