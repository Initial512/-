import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

const app = process.env.QINGSHI_BATCH8_APP ? pathToFileURL(process.env.QINGSHI_BATCH8_APP).href : new URL("../../../health-ai-app", import.meta.url).href;
const { migrate } = await import(app + '/src/infrastructure/persistence/migrations.ts');
const { createSerializedDatabase } = await import(app + '/src/infrastructure/persistence/sqlDatabase.ts');
const { createMealDetailReader } = await import(app + '/src/application/mealDetail.ts');
const { loadLocalSnapshot } = await import(app + '/src/application/homeSnapshot.ts');
const { createRecordsDataSource } = await import(app + '/src/application/recordsData.ts');
const { loadDashboard } = await import(app + '/src/infrastructure/persistence/dashboardRepository.ts');
const { retiredReplaceJob } = await import(app + '/src/infrastructure/persistence/jobFilters.ts');
const { assertMealCanChangePhotos, pendingAppend, listMealPhotos } = await import(app + '/src/infrastructure/persistence/appendPhotoRepository.ts');
const { pendingReplace } = await import(app + '/src/infrastructure/persistence/replacePhotoRepository.ts');
const { claimNextJob, hasRunnableJobs, countPendingRecognition, listActiveMeals } = await import(app + '/src/infrastructure/persistence/mealRepository.ts');

const DAY = '2026-11-20';
const NOW = Date.UTC(2026, 10, 20, 12);
const result = JSON.stringify({
  food_items: [{
    display_name: '米饭', visual_evidence: '白色米饭', estimated_portion_g: 150, portion_lower_g: 110, portion_upper_g: 200,
    preparation: '熟制', possible_hidden_ingredients: [], needs_user_confirmation: false, kcal: 195, protein_g: 4,
    fat_g: 0.4, carbs_g: 42, portion: { group: 'a', region: '主盘', scope: 'meal', kind: 'staple', size: 'medium', basis: '按碗估算' },
  }],
  shared_plate_or_portion_ambiguous: false, unreliable_image: false, uncertainty_notes: ['估算'],
});
const count = 120;
const native = process.env.QINGSHI_BATCH8_SQLITE_SCAN;
const dir = mkdtempSync(join(tmpdir(), 'qingshi-batch8-'));
function quantiles(values) {
  const sorted = values.toSorted((a, b) => a - b);
  return [0.5, 0.95].map(p => +sorted[Math.ceil(p * sorted.length) - 1].toFixed(5));
}

function seed(conn, size) {
  conn.exec('BEGIN');
  conn.prepare(`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM n WHERE i+1<?)
    INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,status,created_at,updated_at)
    SELECT 'm-'||i,'op-'||i,?-i*21600000,0,date(?, '-'||(i/4)||' days'),'completed',?,? FROM n`).run(size, NOW, DAY, NOW, NOW);
  conn.exec(`INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,capture_source,status,created_at)
    SELECT 'p-'||id,id,'photos/'||id||'.jpg',printf('%064d',0),100,'camera','local_saved',created_at FROM meals;
    INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,capture_source,status,created_at)
    SELECT 'candidate-'||id,id,'photos/candidate-'||id||'.jpg',printf('%064d',0),100,'library','local_saved',created_at+1
    FROM meals WHERE CAST(substr(id,3) AS int)%20<5;`);
  conn.prepare(`WITH revisions(r) AS (VALUES(0),(1),(2),(3),(4))
    INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,prompt_version,result_json,created_at,updated_at)
    SELECT 'j-'||m.id||'-'||r,
      CASE WHEN r=1 AND i%20=0 THEN 'replace_photo:v1:'
           WHEN r=1 AND i%20=1 THEN 'REPLACE_PHOTO:V1:'
           WHEN r=1 AND i%20=2 THEN 'replaceXphoto:v1:'
           WHEN r=1 AND i%20 IN (3,4) THEN 'replace_photo:v1:'
           WHEN r=2 THEN 'append_photo:v1:' ELSE 'recognize_photo:' END||m.id||'-'||r,
      'recognize_photo',m.id,CASE WHEN r=1 AND i%20<5 THEN 'candidate-'||m.id ELSE 'p-'||m.id END,
      CASE WHEN r=4 AND i%500=50 THEN 'retry_wait' WHEN r=1 AND i%20=0 THEN 'queued'
           WHEN r=3 AND i%20=6 THEN 'failed_final' ELSE 'completed' END,
      'fixture',CASE WHEN r=1 AND i%20=0 THEN NULL WHEN r=1 AND i%20=1 THEN 'invalid-json'
        WHEN r=1 AND i%20=3 THEN json_set(?, '$.replace_review.status','accepted')
        WHEN r=1 AND i%20=4 THEN json_set(?, '$.replace_review.mode','correction','$.replace_review.status','pending','$.replace_review.baseRevision',1,'$.replace_review.targetPhotoId','p-'||m.id)
        WHEN r=2 THEN json_set(?, '$.append_review.status','accepted') ELSE ? END,
      m.created_at+r,m.updated_at+r
    FROM (SELECT *, CAST(substr(id,3) AS int) AS i FROM meals) m CROSS JOIN revisions`).run(result, result, result, result);
  conn.exec(`INSERT INTO food_items(id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,
    protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_job_id,source_photo_id,candidate_index)
    SELECT 'f-'||id,id,revision,'米饭','active',195,160,210,4,0.4,42,'ai_fallback','fixture','fixture','[]',updated_at,'j-'||id||'-0','p-'||id,0 FROM meals;
    INSERT INTO job_cost_consents VALUES ('j-m-50-4','granted',0,'fixture','1','1',1,1,'fixture');
    COMMIT;`);
}

function instrument(conn) {
  let sample = null;
  let active = false;
  const pending = [];
  const statements = new Map();
  const raw = {
    execAsync: async sql => conn.exec(sql),
    runAsync: async (sql, params = []) => ({ changes: conn.prepare(sql).run(...params).changes }),
    getFirstAsync: async (sql, params = []) => query(sql, params, 'get') ?? null,
    getAllAsync: async (sql, params = []) => query(sql, params, 'all'),
  };
  function query(sql, params, mode) {
    const start = performance.now();
    const stmt = conn.prepare(sql);
    const value = stmt[mode](...params);
    if (sample) {
      sample.selects++;
      sample.sql += performance.now() - start;
      statements.set(sql, { sql, params, expanded: stmt.expandedSQL, mode });
    }
    return value;
  }
  const db = new Proxy(createSerializedDatabase(new Proxy(raw, {
    get(target, key) {
      return (...args) => {
        if (!active) {
          active = true;
          const { queued, forSample } = pending.shift();
          if (forSample) {
            const wait = performance.now() - queued;
            forSample.firstWait ??= wait;
            forSample.wait += wait;
          }
        }
        if (sample) sample.statements++;
        return target[key](...args);
      };
    },
  })), {
    get(target, key) {
      return (...args) => {
        pending.push({ queued: performance.now(), forSample: sample });
        const promise = target[key](...args);
        void promise.then(() => { active = false; }, () => { active = false; });
        return promise;
      };
    },
  });
  return { db, statements, setSample(value) { sample = value; } };
}

function queryEvidence(conn, file, { sql, params, mode }, stmtTransform = x => x) {
  sql = stmtTransform(sql);
  const samples = [];
  let statement;
  let rows;
  for (let i = -12; i < count; i++) {
    const start = performance.now();
    statement = conn.prepare(sql);
    rows = statement[mode](...params);
    if (i >= 0) samples.push(performance.now() - start);
  }
  const row = { sql, params, ms: quantiles(samples), plan: conn.prepare('EXPLAIN QUERY PLAN ' + sql).all(...params).map(r => r.detail) };
  if (native) row.native = execFileSync(native, [file, statement.expandedSQL], { encoding: 'utf8' }).trim().split('\n');
  return { row, rows };
}

const literalLike = ".idempotency_key LIKE 'replace_photo:v1:%'";
const variants = {
  like: sql => sql,
  glob: sql => sql.replaceAll(literalLike, ".idempotency_key GLOB 'replace_photo:v1:*'"),
  lowerGlob: sql => sql.replace(/(\w+)\.idempotency_key LIKE 'replace_photo:v1:%'/g, "lower($1.idempotency_key) GLOB 'replace?photo:v1:*'"),
  appendGuardMealFirst: sql => sql.includes("AND state='completed' AND json_extract") && sql.includes("WHERE meal_id=? AND idempotency_key LIKE 'append_photo:v1:%'")
    ? sql.replace("AND state='completed' AND json_extract", "AND CASE WHEN state='completed' THEN 1 ELSE 0 END AND json_extract")
    : sql,
};

try {
  console.log(JSON.stringify({ node: process.version, sqlite: process.versions.sqlite, arch: process.arch, samples: count, warmup: 12 }));
  for (const size of [400, 4000, 20000]) {
    const file = join(dir, size + '.sqlite');
    const conn = new DatabaseSync(file);
    const { db, statements, setSample } = instrument(conn);
    await migrate(db, NOW);
    seed(conn, size);
    conn.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    const keyStore = new Proxy({}, { get: () => async () => null });
    const deps = { db, now: () => NOW, tzOffsetMin: () => 0, keys: keyStore, verifiedKeyInstance: async () => null };
    const reader = createMealDetailReader(deps);
    const records = createRecordsDataSource(deps);
    const detail = async () => {
      const view = await reader.read('m-0');
      assert.equal(view.degraded, false);
      assert.equal(view.meal.nutrition.kcal, 195);
      assert.equal(view.photos.length, view.photoCount);
      assert.equal(view.photoCount, 1);
    };
    const operations = {
      home: async () => assert.equal((await loadLocalSnapshot(deps, false, DAY, true, false)).retry, false),
      homeWithoutPicker: async () => assert.equal((await loadLocalSnapshot(deps, false, DAY, false, false)).retry, false),
      dashboard: async () => assert.equal((await loadDashboard(db, NOW, 0, DAY)).meals.length, 4),
      records: async () => {
        const [day, dates] = await Promise.all([records.loadDashboard(DAY), records.listRecordDates(DAY)]);
        assert.equal(day.meals.length, 4);
        assert.equal(dates.length, size / 4);
      },
      diagnosticList: async () => assert.equal((await listActiveMeals(db)).length, 50),
      detail,
    };
    const parse = JSON.parse;
    for (const [operation, read] of Object.entries(operations)) {
      statements.clear();
      const measurements = [];
      for (let i = -12; i < count; i++) {
        const sample = { elapsed: 0, wait: 0, firstWait: null, sql: 0, parse: 0, selects: 0, statements: 0 };
        setSample(sample);
        JSON.parse = (...args) => {
          const start = performance.now();
          try { return parse(...args); }
          finally { sample.parse += performance.now() - start; }
        };
        const start = performance.now();
        try { await read(); }
        finally { JSON.parse = parse; setSample(null); }
        sample.elapsed = performance.now() - start;
        if (i >= 0) measurements.push(sample);
      }
      const stats = Object.fromEntries(Object.keys(measurements[0]).map(k => [k, quantiles(measurements.map(m => m[k]))]));
      const plans = [...statements.values()].map(query => queryEvidence(conn, file, query).row);
      console.log(JSON.stringify({ group: 'C4', size, operation, stats, plans }));
    }
    if (size >= 4000) {
      const claimSQL = [];
      await claimNextJob({ transaction: async task => task({ getFirstAsync: async (sql, params) => {
        claimSQL.push({ sql, params, mode: 'get' });
        return null;
      } }) }, NOW, 'fixture', true);
      const cases = {
        claim: claimSQL,
        retired: [{ sql: `SELECT j.id FROM ai_jobs j WHERE ${retiredReplaceJob('j')}`, params: [], mode: 'all' }],
        prefixOnly: [{ sql: `SELECT count(*) FROM ai_jobs j WHERE j${literalLike}`, params: [], mode: 'get' }],
      };
      for (const [name, fn] of Object.entries({
        hasRunnable: () => hasRunnableJobs(db, NOW), pendingCount: () => countPendingRecognition(db),
        appendGuard: () => assertMealCanChangePhotos(db, 'm-0'), pendingAppend: () => pendingAppend(db, 'm-0'),
        pendingReplace: () => pendingReplace(db, 'm-4'), officialPhotos: () => listMealPhotos(db, 'm-2'),
      })) {
        statements.clear();
        setSample({ selects: 0, statements: 0, wait: 0, sql: 0 });
        try { await fn(); } finally { setSample(null); }
        cases[name] = [...statements.values()];
      }
      for (const [operation, queries] of Object.entries(cases)) {
        for (const [index, query] of queries.entries()) {
          let baseline;
          for (const [variant, transform] of Object.entries(variants)) {
            if (variant !== 'like' && transform(query.sql) === query.sql) continue;
            const { row, rows } = queryEvidence(conn, file, query, transform);
            const serialized = JSON.stringify(rows);
            if (variant === 'like') baseline = serialized;
            console.log(JSON.stringify({ group: 'C3', jobs: size * 5, operation, index, variant,
              sameAsLike: serialized === baseline, resultRows: Array.isArray(rows) ? rows.length : rows ? 1 : 0, ...row }));
          }
        }
      }
    }
    conn.close();
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
