/** Result equivalence, not timing assertions: real migrations/SQLite and production repository reads. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { loadDashboard, loadDashboardMeal } from '../src/infrastructure/persistence/dashboardRepository.ts';
import { authorizeJobs, canDiscardForRetake, findMealRecord, listActiveMeals, queueMealCorrection } from '../src/infrastructure/persistence/mealRepository.ts';
import { activeResultJson } from '../src/infrastructure/persistence/sqlFragments.ts';
import { createApiKeyStore } from '../src/infrastructure/secrets/apiKeyStore.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { appendMealPhoto } from '../src/application/appendMealPhoto.ts';
import { resolveMealReplacement } from '../src/application/replaceMealPhoto.ts';
import { deleteMeal } from '../src/application/keyAndMaintenance.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { resolveAppend } from '../src/infrastructure/persistence/appendPhotoRepository.ts';
import { MIGRATIONS } from '../src/infrastructure/persistence/migrations.ts';
import { makeEnv, makeTempDir, okCompletion, openNodeDb, TEST_KEY, VALID_RECOGNITION, writeFakePhoto } from './helpers/nodeAdapters.ts';
import { candidateActiveResultJson, originalActiveResultJson, SNAPSHOT_VARIANTS, withSnapshotVariant } from './helpers/resultSnapshotSql.ts';

const DATE = '2026-11-14';
const NOW = Date.UTC(2026, 10, 14, 12);
const good = (name: string, extra = {}) => {
  const value = JSON.parse(VALID_RECOGNITION);
  value.food_items[0].display_name = name;
  return JSON.stringify({ ...value, ...extra });
};
const empty = good('empty', { food_items: [], unreliable_image: true });
interface Job { id: string; json: string | null; state?: string; prefix?: string; updated?: number; created?: number; deletedPhoto?: boolean }
interface Scenario { name: string; jobs: Job[]; expected: string | null; food?: 'current' | 'old' | 'deleted' | 'confirmation'; deleted?: boolean }
const first = good('first'); const second = good('second');
const scenarios: Scenario[] = [
  { name: 'no-jobs', jobs: [], expected: null },
  ...['queued', 'processing', 'retry_wait', 'failed_final', 'cancelled'].map(state => ({ name: state, jobs: [{ id: 'a', json: second, state }], expected: null })),
  { name: 'sql-null', jobs: [{ id: 'a', json: null }], expected: null },
  { name: 'ordinary', jobs: [{ id: 'a', json: first }], expected: first },
  { name: 'updated-order-not-created', jobs: [{ id: 'a', json: first, created: 99, updated: 1 }, { id: 'b', json: second, created: 1, updated: 2 }], expected: second },
  { name: 'id-tie-break', jobs: [{ id: 'a', json: first }, { id: 'z', json: second }], expected: second },
  { name: 'duplicate-json', jobs: [{ id: 'a', json: first }, { id: 'z', json: first }], expected: first },
  { name: 'active-food-protects-old-snapshot', jobs: [{ id: 'a', json: first }, { id: 'z', json: empty, updated: 9 }], food: 'current', expected: first },
  { name: 'old-revision-does-not-protect', jobs: [{ id: 'a', json: first }, { id: 'z', json: empty, updated: 9 }], food: 'old', expected: empty },
  { name: 'deleted-food-does-not-protect', jobs: [{ id: 'a', json: first }, { id: 'z', json: empty, updated: 9 }], food: 'deleted', expected: empty },
  { name: 'confirmation-food-does-not-protect', jobs: [{ id: 'a', json: first }, { id: 'z', json: empty, updated: 9 }], food: 'confirmation', expected: empty },
  { name: 'corrupt-new-with-current-food', jobs: [{ id: 'a', json: first }, { id: 'z', json: '{', updated: 9 }], food: 'current', expected: first },
  { name: 'corrupt-new-without-food', jobs: [{ id: 'a', json: first }, { id: 'z', json: '{', updated: 9 }], expected: '{' },
  { name: 'empty-string', jobs: [{ id: 'a', json: '' }], expected: '' },
  ...['null', '[]', '"legacy text"', '{}'].map(json => ({ name: 'legacy-json-' + json, jobs: [{ id: 'a', json }], expected: json })),
  { name: 'deleted-photo-does-not-rewrite-snapshot', jobs: [{ id: 'a', json: first, deletedPhoto: true }], expected: first },
  { name: 'deleted-meal-caller-filter', jobs: [{ id: 'a', json: first }], deleted: true, expected: first },
  ...(['append', 'replace'] as const).flatMap(kind => ['pending', 'discarded', 'accepted', 'missing'].map(status => {
    const json = status === 'missing' ? second : good('reviewed', { [kind + '_review']: { status, baseRevision: 1 } });
    return { name: `${kind}-${status}`, jobs: [{ id: 'a', json: first }, { id: 'z', json, prefix: `${kind}_photo:v1:`, updated: 9 }], expected: status === 'accepted' ? json : first };
  })),
  { name: 'uppercase-legacy-prefix', jobs: [{ id: 'a', json: first }, { id: 'z', json: second, prefix: 'APPEND_PHOTO:V1:', updated: 9 }], expected: first },
  { name: 'newer-failure-keeps-completed', jobs: [{ id: 'a', json: first }, { id: 'z', json: second, state: 'failed_final', updated: 99 }], expected: first },
];

test('4B: correlated production snapshot searches by meal_id without relying on an index name', async () => {
  const env = await makeEnv();
  try {
    const plan = await env.deps.db.getAllAsync<{ detail: string }>(
      `EXPLAIN QUERY PLAN SELECT m.id,${activeResultJson('m')} result_json FROM meals m WHERE m.id=?`, ['missing']);
    assert.ok(plan.some(step => /SEARCH old\b/.test(step.detail) && step.detail.includes('meal_id=?')),
      'snapshot should restrict candidates by meal_id: ' + JSON.stringify(plan));
  } finally { env.cleanup(); }
});

test('4B: every candidate preserves NULL, ordering, reviews, revision and legacy/corrupt JSON values', async () => {
  const env = await makeEnv();
  try {
    await env.deps.db.transaction(async tx => {
      for (let i = 0; i < scenarios.length; i++) {
        const s = scenarios[i]!; const mid = `meal-${i}`;
        await tx.runAsync(`INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,status,revision,created_at,updated_at,deleted_at)
          VALUES(?,?,?,0,?,'completed',3,?,?,?)`, [mid, mid, NOW + i, DATE, NOW, NOW, s.deleted ? NOW : null]);
        // Always keep one official photo so deleted candidate photos don't remove the whole test meal.
        for (const pid of ['base', ...s.jobs.filter(j => j.deletedPhoto).map(j => j.id)]) {
          await tx.runAsync(`INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,capture_source,status,created_at)
            VALUES(?,?,?,?,1,'camera',?,?)`, [mid + pid, mid, `photos/${mid}-${pid}.jpg`, '0'.repeat(64), pid === 'base' ? 'local_saved' : 'deleted', NOW]);
        }
        for (const j of s.jobs) await tx.runAsync(`INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,prompt_version,result_json,created_at,updated_at)
          VALUES(?,?,'recognize_photo',?,?,?,'fixture',?,?,?)`, [mid + j.id, (j.prefix ?? 'normal:') + mid + j.id, mid,
          mid + (j.deletedPhoto ? j.id : 'base'), j.state ?? 'completed', j.json, j.created ?? 1, j.updated ?? 1]);
        if (s.food) await tx.runAsync(`INSERT INTO food_items(id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index)
          VALUES(?,?,?,'corrected',?,100,90,110,4,2,15,'ai_fallback','fixture','fixture','[]',?,?,?,0)`, [mid + '-food', mid, s.food === 'old' ? 1 : 3,
          s.food === 'deleted' ? 'deleted' : s.food === 'confirmation' ? 'needs_confirmation' : 'active', NOW, mid + 'base', mid + 'a']);
      }
    });
    const sql = (fragment: string) => `SELECT m.id,${fragment} AS result_json FROM meals m ORDER BY m.id`;
    const original = await env.deps.db.getAllAsync<{ id: string; result_json: string | null }>(sql(originalActiveResultJson('m')));
    for (let i = 0; i < scenarios.length; i++) assert.equal(original.find(r => r.id === `meal-${i}`)!.result_json, scenarios[i]!.expected, scenarios[i]!.name);
    for (const variant of SNAPSHOT_VARIANTS) {
      assert.deepEqual(await env.deps.db.getAllAsync(sql(candidateActiveResultJson(variant))), original, variant);
      const db = withSnapshotVariant(env.deps.db, variant);
      const baseline = withSnapshotVariant(env.deps.db, 'original');
      assert.deepEqual(await loadDashboard(db, NOW, 0, DATE), await loadDashboard(baseline, NOW, 0, DATE));
      assert.deepEqual(await listActiveMeals(db, 100), await listActiveMeals(baseline, 100));
      for (let i = 0; i < scenarios.length; i++) {
        const id = `meal-${i}`;
        assert.deepEqual(await findMealRecord(db, id), await findMealRecord(baseline, id), variant + id);
        assert.deepEqual(await loadDashboardMeal(db, DATE, id), await loadDashboardMeal(baseline, DATE, id));
        assert.equal(await canDiscardForRetake(db, id), await canDiscardForRetake(baseline, id));
      }
    }
    assert.deepEqual(await env.deps.db.getAllAsync(sql(activeResultJson('m'))), original, 'actual production fragment');
    // Same expression with a different alias proves no accidental m-specific correlation was introduced.
    assert.deepEqual(await env.deps.db.getAllAsync(`SELECT chosen.id,${activeResultJson('chosen')} result_json FROM meals chosen ORDER BY chosen.id`), original);
  } finally { env.cleanup(); }
});

for (const version of [5, 9]) test(`4B: migrated v${version} history retains identical snapshot, provenance and dashboard fields`, async () => {
  const temp = makeTempDir('snapshot-legacy-');
  const path = join(temp.dir, 'fixture.sqlite');
  const raw = new DatabaseSync(path);
  try {
    raw.exec('PRAGMA foreign_keys=ON; CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);');
    for (const migration of MIGRATIONS.filter(m => m.version <= version)) {
      raw.exec(migration.sql); raw.prepare('INSERT INTO schema_migrations VALUES(?,0)').run(migration.version);
    }
    raw.exec(`INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,status,revision,created_at,updated_at)
      VALUES('legacy','legacy',0,0,'2026-11-14','completed',1,0,0);
      INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,capture_source,status,created_at)
      VALUES('photo','legacy','photos/legacy.jpg',printf('%064d',0),1,'library','local_saved',0);`);
    raw.prepare(`INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,prompt_version,result_json,created_at,updated_at)
      VALUES('job','legacy-job','recognize_photo','legacy','photo','completed','legacy',?,0,0)`).run(VALID_RECOGNITION);
    raw.exec(`INSERT INTO food_items(id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at
      ${version >= 6 ? ',source_photo_id,source_job_id,candidate_index' : ''})
      VALUES('food','legacy',1,'legacy food','active',100,90,110,4,2,15,'ai_fallback','legacy','legacy','[]',0
      ${version >= 6 ? ",'photo','job',0" : ''});`);
  } finally { raw.close(); }
  const migrated = await openNodeDb(path);
  try {
    let expected: unknown;
    for (const variant of [...SNAPSHOT_VARIANTS, 'production'] as const) {
      const db = variant === 'production' ? migrated.db : withSnapshotVariant(migrated.db, variant);
      const result = { record: await findMealRecord(db, 'legacy'), day: await loadDashboard(db, NOW, 0, DATE),
        foods: await db.getAllAsync('SELECT * FROM food_items ORDER BY id') };
      if (variant === 'original') expected = result;
      else assert.deepEqual(result, expected);
      assert.equal(result.record?.result_json, VALID_RECOGNITION);
    }
  } finally { migrated.close(); temp.cleanup(); }
});

test('4B: real rerecognition, multi-photo append and correction writes match every oracle field and request ledger', async () => {
  let expected: unknown;
  for (const variant of [...SNAPSHOT_VARIANTS, 'production'] as const) {
    const env = await makeEnv();
    try {
      if (variant !== 'production') env.deps.db = withSnapshotVariant(env.deps.db, variant);
      env.deps.keys = createApiKeyStore(env.secrets, () => 'synthetic-snapshot-instance');
      await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
      const input = { clientOpId: 'base', sourceUri: await writeFakePhoto(env.srcDir, 'base.jpg'), captureSource: 'camera' as const, width: 10, height: 10 };
      const created = await submitPhoto(env.deps, { ...input, recognizeWithConsent: true });
      const stages: unknown[] = [];
      const snapshot = async () => {
        const db = env.deps.db;
        const tables: Record<string, unknown> = {};
        for (const table of ['meals', 'meal_photos', 'ai_jobs', 'food_items', 'job_cost_consents', 'job_request_attempts', 'retake_operations']) {
          tables[table] = await db.getAllAsync(`SELECT * FROM ${table} ORDER BY ${table === 'job_cost_consents' ? 'job_id' : table === 'retake_operations' ? 'operation_id' : 'id'}`);
        }
        stages.push({ tables, record: await findMealRecord(db, created.mealId), dashboard: await loadDashboard(db, env.clock.t, 480), calls: env.calls.length });
      };
      await runPendingJobs(env.deps); await snapshot();
      for (let i = 0; i < 2; i++) {
        env.clock.t++;
        env.setResponder(async () => okCompletion(good(`rerecognition-${i}`)));
        await queueMealCorrection(env.deps.db, { mealId: created.mealId, jobId: `rerecognition-${i}`, description: '',
          rerecognize: true, promptVersion: 'fixture', now: env.clock.t, keyInstanceId: 'synthetic-snapshot-instance' });
        await runPendingJobs(env.deps); await snapshot();
      }
      for (let i = 0; i < 2; i++) {
        env.clock.t++;
        const added = await appendMealPhoto(env.deps, { ...input, clientOpId: `append-${i}`, mealId: created.mealId });
        await authorizeJobs(env.deps.db, [added.jobId], 'synthetic-snapshot-instance', env.clock.t, 'manual');
        env.setResponder(async () => okCompletion(good(`append-${i}`)));
        await runPendingJobs(env.deps, { acceptAppendFoods: false }); await snapshot();
        await resolveAppend(env.deps.db, created.mealId, added.jobId, [0], ++env.clock.t); await snapshot();
      }
      env.clock.t++;
      const photo = (await findMealRecord(env.deps.db, created.mealId))!.photo_id;
      await queueMealCorrection(env.deps.db, { mealId: created.mealId, jobId: 'correction', targetPhotoId: photo,
        description: 'synthetic correction', promptVersion: 'fixture', now: env.clock.t, keyInstanceId: 'synthetic-snapshot-instance' });
      env.setResponder(async () => okCompletion(good('corrected')));
      await runPendingJobs(env.deps); await snapshot();
      await resolveMealReplacement(env.deps, created.mealId, 'correction', true); await snapshot();
      await deleteMeal(env.deps, created.mealId); await snapshot();
      assert.equal(env.calls.length, 6, 'original + two rerecognitions + two appends + one correction, no extra request');
      if (variant === 'original') expected = stages;
      else assert.deepEqual(stages, expected, variant);
    } finally { env.cleanup(); }
  }
});
