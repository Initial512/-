import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { MIGRATIONS, migrate } from '../src/infrastructure/persistence/migrations.ts';
import { loadFoodAttribution } from '../src/infrastructure/persistence/foodAttributionRepository.ts';
import { createMealWithPhotoAndJob } from '../src/infrastructure/persistence/mealRepository.ts';
import { makeTempDir, openNodeDb } from './helpers/nodeAdapters.ts';

const mealSql = `INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,status,created_at,updated_at) VALUES('old','old',0,0,'2026-11-01','completed',0,0)`;
const legacyFood = `INSERT INTO food_items(id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at) VALUES('old-food','old',1,'米饭','active',100,100,100,1,1,1,'ai_fallback','old','v1','[]',0)`;
test('v5→v6 ALTER preserves legacy rows as NULL, foreign keys stay enabled; repeat startup and fresh database reach v6', async () => {
  const tmp = makeTempDir('v6-upgrade-');
  try {
    const path = join(tmp.dir, 'v5.sqlite'); const raw = new DatabaseSync(path);
    raw.exec('PRAGMA foreign_keys=ON; CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY,applied_at INTEGER NOT NULL)');
    for (const m of MIGRATIONS.filter(m => m.version <= 5)) { raw.exec(m.sql); raw.prepare('INSERT INTO schema_migrations VALUES(?,0)').run(m.version); }
    raw.exec(mealSql); raw.exec(legacyFood); raw.close();
    const db = await openNodeDb(path);
    try {
      assert.equal(await migrate(db.db), MIGRATIONS.length);
      assert.deepEqual({ ...await db.db.getFirstAsync<Record<string, unknown>>('SELECT source_photo_id,source_job_id,candidate_index FROM food_items') }, { source_photo_id: null, source_job_id: null, candidate_index: null });
      assert.deepEqual({ ...await db.db.getFirstAsync<{ kcal_est: number; intake_ratio: number }>('SELECT kcal_est,intake_ratio FROM food_items') }, { kcal_est: 100, intake_ratio: 1 });
      await assert.rejects(loadFoodAttribution(db.db, 'old', 1), /来源数据缺失/);
      await db.db.runAsync("UPDATE food_items SET status='deleted' WHERE id='old-food'");
      assert.equal((await db.db.getFirstAsync<{ foreign_keys: number }>('PRAGMA foreign_keys'))!.foreign_keys, 1);
    } finally { db.close(); }
    const reopened = await openNodeDb(path);
    assert.equal(await migrate(reopened.db), MIGRATIONS.length); reopened.close();
    const fresh = await openNodeDb(join(tmp.dir, 'fresh.sqlite'));
    assert.equal(await migrate(fresh.db), MIGRATIONS.length); fresh.close();
  } finally { tmp.cleanup(); }
});
test('source INSERT/UPDATE triggers reject incomplete, cross-meal and wrong-photo bindings; source FKs RESTRICT hard deletion', async () => {
  const tmp = makeTempDir('v6-source-'); const { db, close } = await openNodeDb(join(tmp.dir, 'db.sqlite'));
  try {
    for (const id of ['a', 'b']) await createMealWithPhotoAndJob(db, { clientOpId: id, mealId: id, photoId: `p-${id}`, jobId: `j-${id}`, relativePath: `photos/${id}.jpg`, sha256: 'a'.repeat(64), byteSize: 1, width: 1, height: 1, captureSource: 'camera', capturedAtUtc: 0, tzOffsetMin: 0, statisticsDate: '2026-11-01', promptVersion: 'mock', now: 0 });
    const insert = `INSERT INTO food_items(id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index) VALUES(?,'a',1,'米饭','active',100,100,100,1,1,1,'ai_fallback','mock','v1','[]',0,?,?,?)`;
    for (const [p, j, i] of [[null, 'j-a', 0], ['p-a', null, 0], ['p-a', 'j-a', null], ['p-b', 'j-b', 0], ['p-b', 'j-a', 0], ['p-a', 'j-a', -1], ['p-a', 'j-a', 1.5]] as const) await assert.rejects(db.runAsync(insert, ['bad', p, j, i]));
    await db.runAsync(insert, ['good', 'p-a', 'j-a', 2]);
    for (const sql of ["UPDATE food_items SET source_job_id=NULL", "UPDATE food_items SET source_photo_id='p-b'", "UPDATE food_items SET meal_id='b'", "UPDATE food_items SET candidate_index=-1"]) await assert.rejects(db.runAsync(sql));
    await db.runAsync(`INSERT INTO food_items (id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index) SELECT 'copy',meal_id,2,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index FROM food_items WHERE id='good'`);
    await assert.rejects(db.runAsync("DELETE FROM ai_jobs WHERE id='j-a'"), /FOREIGN KEY/);
    await assert.rejects(db.runAsync("DELETE FROM meal_photos WHERE id='p-a'"), /FOREIGN KEY/);
    await db.runAsync("UPDATE meal_photos SET status='deleted' WHERE id='p-a'");
    assert.equal((await loadFoodAttribution(db, 'a', 2)).origins.copy!.candidateIndex, 2);
  } finally { close(); tmp.cleanup(); }
});
