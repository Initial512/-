import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { MIGRATIONS, migrate } from '../src/infrastructure/persistence/migrations.ts';
import { openNodeDb, makeEnv, makeTempDir, writeFakePhoto, VALID_RECOGNITION, okCompletion } from './helpers/nodeAdapters.ts';
import { appendMealPhoto } from '../src/application/appendMealPhoto.ts';
import { removeMealPhoto } from '../src/application/mealPhotoCloud.ts';
import { authorizeJobs, findMealRecord } from '../src/infrastructure/persistence/mealRepository.ts';
import { recognizeLatestPhoto as runPendingJobs } from './helpers/explicitRecognition.ts';
import { listMealPhotos } from '../src/infrastructure/persistence/appendPhotoRepository.ts';

function seedV9(path: string) {
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA foreign_keys=ON; CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);');
    for (const migration of MIGRATIONS.filter(m => m.version <= 9)) {
      db.exec(migration.sql);
      db.prepare('INSERT INTO schema_migrations VALUES (?, 0)').run(migration.version);
    }
    db.exec(`INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,status,revision,created_at,updated_at)
      VALUES ('legacy-v9','op-v9',0,480,'2026-11-08','completed',1,0,0);
      INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,capture_source,status,created_at)
      VALUES ('photo-v9','legacy-v9','photos/legacy-v9.jpg',printf('%064d',0),256,'library','local_saved',0);`);
    db.prepare(`INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,prompt_version,result_json,created_at,updated_at)
      VALUES ('job-v9','job-v9','recognize_photo','legacy-v9','photo-v9','completed','old',?,0,0)`).run(VALID_RECOGNITION);
    db.exec(`INSERT INTO food_items(id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,
        source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index)
      VALUES ('food-v9','legacy-v9',1,'米饭','active',195,195,195,4,0.4,42,'ai_fallback','old','old','[]',0,'photo-v9','job-v9',0);`);
  } finally { db.close(); }
}

function seedV5(path: string) {
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA foreign_keys=ON; CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);');
    for (const migration of MIGRATIONS.filter(m => m.version <= 5)) {
      db.exec(migration.sql);
      db.prepare('INSERT INTO schema_migrations VALUES (?, 0)').run(migration.version);
    }
    db.exec(`INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,status,revision,created_at,updated_at)
      VALUES ('legacy-v5','op-v5',0,480,'2026-11-08','completed',1,0,0);
      INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,capture_source,status,created_at)
      VALUES ('photo-v5','legacy-v5','photos/legacy-v5.jpg',printf('%064d',0),256,'library','local_saved',0);
      INSERT INTO food_items(id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,
        source_kind,source_ref,source_version,uncertainty_notes,updated_at)
      VALUES ('food-v5','legacy-v5',1,'历史菜品','active',156.25,110.5,212.25,12.5,3.25,19.75,'ai_fallback','old','old','[]',0);`);
  } finally { db.close(); }
}

async function openMigrated(root: string) {
  const path = join(root, 'health_data.sqlite');
  const db = await openNodeDb(path);
  assert.equal(await migrate(db.db), MIGRATIONS.length);
  return db;
}

test('F-05 v9 records with provenance can still append and keep old food/photo/job', async () => {
  const env = await makeEnv();
  const temp = makeTempDir('fix11-v9-');
  try {
    env.enableAi();
    seedV9(join(temp.dir, 'health_data.sqlite'));
    const upgraded = await openMigrated(temp.dir);
    try {
      const deps = { ...env.deps, db: upgraded.db };
      const appended = await appendMealPhoto(deps, {
        sourceUri: await writeFakePhoto(env.srcDir, 'append-v9.jpg'), captureSource: 'camera',
        width: 10, height: 10, clientOpId: 'append-v9', mealId: 'legacy-v9',
      });
      assert.equal(appended.created, true);
      const egg = JSON.parse(VALID_RECOGNITION);
      egg.food_items[0].display_name = '鸡蛋';
      egg.food_items[0].portion.group = 'egg';
      env.setResponder(async () => okCompletion(JSON.stringify(egg)));
      await authorizeJobs(deps.db, [appended.jobId], (await env.deps.visionGateway?.identity())!, ++env.clock.t, 'manual');
      await runPendingJobs(deps, { acceptAppendFoods: true });

      const names = await upgraded.db.getAllAsync<{ display_name: string }>("SELECT display_name FROM food_items WHERE meal_id='legacy-v9' AND status='active'");
      assert.deepEqual(names.map(food => food.display_name).sort(), ['米饭', '鸡蛋'].sort());
      assert.equal((await listMealPhotos(upgraded.db, 'legacy-v9')).length, 2);
      assert.equal((await upgraded.db.getFirstAsync<{ n: number }>("SELECT COUNT(*) n FROM ai_jobs WHERE meal_id='legacy-v9'"))?.n, 2);
      assert.equal((await findMealRecord(upgraded.db, 'legacy-v9'))?.revision, 2);
    } finally { upgraded.close(); }
  } finally { env.cleanup(); temp.cleanup(); }
});

test('F-05 pre-v6 record without provenance fails before creating a paid job or file', async () => {
  const env = await makeEnv();
  const temp = makeTempDir('fix11-v5-');
  try {
    env.enableAi();
    seedV5(join(temp.dir, 'health_data.sqlite'));
    const upgraded = await openMigrated(temp.dir);
    try {
      const deps = { ...env.deps, db: upgraded.db };
      const beforePhotos = await listMealPhotos(upgraded.db, 'legacy-v5');
      await assert.rejects(
        appendMealPhoto(deps, { sourceUri: await writeFakePhoto(env.srcDir, 'append-v5.jpg'), captureSource: 'camera',
          width: 10, height: 10, clientOpId: 'append-v5', mealId: 'legacy-v5' }),
        /旧记录缺少食物来源/);
      assert.equal((await listMealPhotos(upgraded.db, 'legacy-v5')).length, beforePhotos.length);
      assert.equal((await upgraded.db.getFirstAsync<{ n: number }>("SELECT COUNT(*) n FROM ai_jobs WHERE meal_id='legacy-v5'"))?.n, 0);
      assert.equal((await upgraded.db.getFirstAsync<{ n: number }>("SELECT COUNT(*) n FROM food_items WHERE meal_id='legacy-v5' AND status='active'"))?.n, 1);
    } finally { upgraded.close(); }
  } finally { env.cleanup(); temp.cleanup(); }
});

test('legacy SQLite food without a photo source blocks deletion before any write', async () => {
  const env = await makeEnv();
  const temp = makeTempDir('photo-removal-v5-');
  try {
    const path = join(temp.dir, 'health_data.sqlite');
    seedV5(path);
    const raw = new DatabaseSync(path);
    try {
      raw.exec(`INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,capture_source,status,created_at)
        VALUES('photo-v5-second','legacy-v5','photos/legacy-v5-second.jpg',printf('%064d',1),256,'library','missing',1)`);
    } finally { raw.close(); }
    const upgraded = await openMigrated(temp.dir);
    try {
      const deps = { ...env.deps, db: upgraded.db };
      const original = 'photos/legacy-v5.jpg';
      await deps.files.copyIn(await writeFakePhoto(env.srcDir, 'v5.jpg', 256), original);
      const writes = () => upgraded.db.getFirstAsync<{ n: number }>('SELECT total_changes() n');
      const before = await writes();
      await assert.rejects(removeMealPhoto(deps, 'legacy-v5', 'photo-v5'), /food_items\.source_photo_id/);
      assert.deepEqual(await writes(), before);
      assert.equal((await listMealPhotos(upgraded.db, 'legacy-v5')).length, 2);
      assert.ok(await deps.files.exists(original));
    } finally { upgraded.close(); }
  } finally { env.cleanup(); temp.cleanup(); }
});
