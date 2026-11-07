import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { deferredStartupMaintenance } from '../src/application/keyAndMaintenance.ts';
import { cancelMeal } from '../src/infrastructure/persistence/mealRepository.ts';
import { MIGRATIONS, migrate } from '../src/infrastructure/persistence/migrations.ts';
import { thumbRelativePath } from '../src/infrastructure/photos/photoStore.ts';
import { makeEnv, makeTempDir, openNodeDb, writeFakePhoto } from './helpers/nodeAdapters.ts';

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

      await deferredStartupMaintenance(deps);
      await deferredStartupMaintenance(deps);
      const incomplete = scenario === 'missing_thumbnail' || scenario === 'missing_replacement';
      assert.equal((await oldRow())?.deleted_at, incomplete ? null : deps.now());
      assert.equal((await operation())?.status, scenario === 'missing_thumbnail' ? 'pending' : scenario === 'missing_replacement' ? 'failed' : 'completed');
      assert.equal((await deps.db.getFirstAsync<{n: number}>('SELECT COUNT(*) n FROM ai_jobs WHERE meal_id=?', [replacement.mealId]))?.n, 1);
      assert.equal((await deps.db.getFirstAsync<{meal_type: string}>('SELECT meal_type FROM meals WHERE id=?', [replacement.mealId]))?.meal_type, '晚餐');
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
      assert.equal(await migrate(upgraded.db), 9);
      assert.deepEqual(await upgraded.db.getAllAsync('PRAGMA foreign_key_check'), []);
      assert.equal((await upgraded.db.getFirstAsync<{relative_path: string}>('SELECT relative_path FROM meal_photos'))?.relative_path, 'photos/legacy.jpg');
      assert.equal((await upgraded.db.getFirstAsync<{n: number}>('SELECT count(*) n FROM ai_jobs'))?.n, 2);
      assert.equal((await upgraded.db.getFirstAsync<{remaining_requests: number}>('SELECT remaining_requests FROM job_cost_consents'))?.remaining_requests, 2);
      assert.equal(await upgraded.db.getFirstAsync("SELECT job_id FROM job_cost_consents WHERE job_id='waiting'"), null);
    } finally { upgraded.close(); }
  } finally { temp.cleanup(); }
});
