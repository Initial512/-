import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

const [baselinePath, candidatePath = baselinePath] = process.argv.slice(2);
assert.ok(baselinePath, 'Pass the baseline and candidate checkout paths');
const repetitions = 7;
const mealCount = 2400;
const now = Date.UTC(2026, 10, 30, 4);
const temp = mkdtempSync(join(tmpdir(), 'initial-sync-perf-'));
const source = root => async name => import(pathToFileURL(resolve(root, 'health-ai-app/src/infrastructure/persistence', name)).href);
const round = value => Number(value.toFixed(2));
const summarizeRepairs = repairs => ({
  statements: repairs.length,
  candidateRowsVisited: repairs.reduce((total, row) => total + row.candidateRowsVisited, 0),
  changedRows: repairs.reduce((total, row) => total + row.changes, 0),
  queryPlan: [...new Set(repairs.flatMap(row => row.plan))],
});
const median = values => round([...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]);

function makeFixture(path, migrations) {
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA foreign_keys=ON; CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL); BEGIN IMMEDIATE');
    for (const migration of migrations.filter(item => item.version <= 18)) {
      db.exec(migration.sql);
      db.prepare('INSERT INTO schema_migrations VALUES (?,1)').run(migration.version);
    }
    const meal = db.prepare(`INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,
      status,created_at,updated_at,user_description) VALUES(?,?,?,480,?,'completed',?,?,?)`);
    const photo = db.prepare(`INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,width,height,capture_source,status,created_at)
      VALUES(?,?,?,?,500,100,80,'camera','local_saved',?)`);
    const job = db.prepare(`INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,prompt_version,created_at,updated_at)
      VALUES(?,?,'recognize_photo',?,?,'completed','v1',?,?)`);
    const food = db.prepare(`INSERT INTO food_items(id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,
      protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index)
      VALUES(?,?,1,?,'active',100,90,120,10,10,10,'database','fixture','v1',?,?,?,?,?)`);
    const pending = db.prepare(`INSERT INTO sync_outbox(operation_id,entity_type,entity_id,created_at,updated_at)
      VALUES(?,'meal',?,?,?)`);
    for (let index = 0; index < mealCount; index++) {
      const key = String(index).padStart(12, '0');
      const id = 'meal-' + key;
      const date = index < 6 ? '2026-11-30' : '2026-11-29';
      meal.run(id, 'client-' + key, now, date, now, now, '合成历史描述'.repeat(20));
      const photoId = 'photo-' + key;
      const jobId = 'job-' + key;
      photo.run(photoId, id, 'photos/' + key + '.jpg', 'a'.repeat(64), now);
      job.run(jobId, 'request-' + key, id, photoId, now, now);
      for (const foodIndex of [0, 1]) food.run(`food-${key}-${foodIndex}`, id, '合成食物', '合成估算说明'.repeat(12), now, photoId, jobId, foodIndex);
      if (index < 1200) pending.run(index < 10 ? 'meal:' + id : '00000000-0000-0000-0000-' + key, id, now, now);
    }
    db.exec("INSERT INTO sync_state(id,owner_user_id,dataset_id,device_id,updated_at) VALUES(1,'owner','dataset','device',1); COMMIT");
  } finally { db.close(); }
}

async function measure(root, fixture, path) {
  const from = source(root);
  const [{ migrate }, { createSerializedDatabase }, repository, { loadDashboard }] = await Promise.all([
    from('migrations.ts'), from('sqlDatabase.ts'), from('cloudSyncRepository.ts'), from('dashboardRepository.ts'),
  ]);
  copyFileSync(fixture, path);
  const raw = new DatabaseSync(path);
  const sqliteVersion = raw.prepare('SELECT sqlite_version() AS version').get().version;
  const writeMs = [];
  const repairs = [];
  const firstWrite = Promise.withResolvers();
  let startedAt = null;
  let observing = false;
  const db = createSerializedDatabase({
    execAsync: async sql => {
      raw.exec(sql);
      if (observing && sql === 'BEGIN IMMEDIATE') {
        startedAt = performance.now();
        firstWrite.resolve();
      }
      if (startedAt !== null && sql === 'COMMIT') {
        writeMs.push(performance.now() - startedAt);
        startedAt = null;
      }
    },
    runAsync: async (sql, params = []) => {
      const isRepair = observing && sql.startsWith('UPDATE sync_outbox SET operation_id=');
      const plan = isRepair ? raw.prepare('EXPLAIN QUERY PLAN ' + sql).all(...params).map(row => row.detail) : [];
      const changes = Number(raw.prepare(sql).run(...params).changes);
      if (isRepair) {
        const fullScan = plan.includes('SCAN sync_outbox');
        // These fixtures have either a full table scan or an exact partial-index scan.
        const candidateRowsVisited = fullScan ? raw.prepare('SELECT count(*) AS count FROM sync_outbox').get().count : changes;
        repairs.push({ plan, changes, candidateRowsVisited });
      }
      return { changes };
    },
    getFirstAsync: async (sql, params = []) => raw.prepare(sql).get(...params) ?? null,
    getAllAsync: async (sql, params = []) => raw.prepare(sql).all(...params),
  });
  try {
    const schema = await migrate(db);
    observing = true;
    let finished = false;
    const initial = repository.prepareInitialManifest(db, now).then(() => { finished = true; });
    await firstWrite.promise;
    const beforeHome = performance.now();
    const home = await loadDashboard(db, now, 480, '2026-11-30');
    const homeMs = performance.now() - beforeHome;
    const homeBeforeManifestFinished = !finished;
    await initial;
    assert.equal(home.meals.length, 6);
    assert.equal(await repository.verifyInitialManifest(db), true);
    const { bytes, count } = raw.prepare(`SELECT length(CAST(bootstrap_manifest_json AS BLOB)) AS bytes,
      (SELECT count(*) FROM sync_outbox) AS count FROM sync_state WHERE id=1`).get();
    assert.equal(count, mealCount);
    const firstSyncRepairs = summarizeRepairs(repairs.splice(0));
    const firstSyncWriteCount = writeMs.length;
    const longestWriteMs = Math.max(...writeMs);
    await repository.serializeDirtyOutbox(db, now);
    return { sqliteVersion, schema, bytes, firstSyncRepairs, idleRepairs: summarizeRepairs(repairs),
      firstSyncWriteCount, longestWriteMs, homeMs, homeBeforeManifestFinished };
  } finally { raw.close(); }
}

try {
  const fixture = join(temp, 'fixture.sqlite');
  makeFixture(fixture, (await source(baselinePath)('migrations.ts')).MIGRATIONS);
  const samples = [[], []];
  for (let index = 0; index < repetitions; index++) {
    for (const [variant, root] of [[0, baselinePath], [1, candidatePath]]) {
      samples[variant].push(await measure(root, fixture, join(temp, `sample-${variant}-${index}.sqlite`)));
    }
  }
  for (const [variant, runs] of samples.entries()) {
    const { longestWriteMs: _write, homeMs: _home, ...first } = runs[0];
    console.log(JSON.stringify({
      variant: ['baseline', 'candidate'][variant], repetitions, meals: mealCount, ...first,
      longestWriteMs: { median: median(runs.map(row => row.longestWriteMs)), max: round(Math.max(...runs.map(row => row.longestWriteMs))) },
      homeMs: { median: median(runs.map(row => row.homeMs)), max: round(Math.max(...runs.map(row => row.homeMs))) },
      homeBeforeManifestFinished: runs.filter(row => row.homeBeforeManifestFinished).length,
    }));
  }
} finally { rmSync(temp, { recursive: true, force: true }); }
