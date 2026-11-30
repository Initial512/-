import { copyFileSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import {
  createDatabaseRoot,
  createDatabaseScope,
  type SqlDatabase,
  type SqlExecutor,
  type SqlValue,
} from '../../../health-ai-app/src/infrastructure/persistence/sqlDatabase.ts';
import { migrate } from '../../../health-ai-app/src/infrastructure/persistence/migrations.ts';
import { initializeSyncState } from '../../../health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts';
import { DatasetLease } from '../../../health-ai-app/src/application/accounts/datasets.ts';
import { createAccountDatasetDatabases } from '../../../health-ai-app/src/application/cloudSync.ts';
import { createVisionGateway } from '../../../health-ai-app/src/application/accounts/visionGateway.ts';
import { createRecoveryCoordinator } from '../../../health-ai-app/src/application/recoveryCoordinator.ts';
import { createRemoteRecipeCatalog } from '../../../health-ai-app/src/infrastructure/recipes/remoteCatalog.ts';
import { resumeDataClear } from '../../../health-ai-app/src/application/clearData.ts';
import { recoverOnStartup } from '../../../health-ai-app/src/application/keyAndMaintenance.ts';
import { reconcileStartupAppends } from '../../../health-ai-app/src/application/startupQueries.ts';
import { loadLocalSnapshot } from '../../../health-ai-app/src/application/homeSnapshot.ts';
import { saveHealthProfile } from '../../../health-ai-app/src/infrastructure/persistence/healthRepository.ts';
import { computeStatisticsDate } from '../../../health-ai-app/src/domain/time/statisticsDate.ts';
import { APPEND_PREFIX } from '../../../health-ai-app/src/domain/meals/appendOperation.ts';
import type { AppDeps } from '../../../health-ai-app/src/application/deps.ts';
import { nodeFileOps } from '../../../health-ai-app/__tests__/helpers/nodeAdapters.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const BASE_NOW = Date.UTC(2026, 9, 26, 12, 0, 0); // 2026-10-26 20:00 UTC+8
const TZ_OFFSET = 480;
const OWNER_ID = 'bench-user-001';
const DATASET_ID = 'bench-dataset-001';

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx]!.toFixed(3));
}

function mean(values: number[]): number {
  if (!values.length) return 0;
  return Number((values.reduce((s, v) => s + v, 0) / values.length).toFixed(3));
}

function summarize(values: number[]) {
  return {
    meanMs: mean(values),
    p50Ms: percentile(values, 50),
    p95Ms: percentile(values, 95),
    minMs: Number(Math.min(...values).toFixed(3)),
    maxMs: Number(Math.max(...values).toFixed(3)),
  };
}

function makeRawExecutor(raw: DatabaseSync, sqlCounter?: { count: number }): SqlExecutor {
  return {
    execAsync: async (sql) => {
      if (sqlCounter) sqlCounter.count += 1;
      raw.exec(sql);
    },
    runAsync: async (sql, params: SqlValue[] = []) => {
      if (sqlCounter) sqlCounter.count += 1;
      const r = raw.prepare(sql).run(...params);
      return { changes: Number(r.changes) };
    },
    getFirstAsync: async <T>(sql: string, params: SqlValue[] = []) => {
      if (sqlCounter) sqlCounter.count += 1;
      return (raw.prepare(sql).get(...params) as T | undefined) ?? null;
    },
    getAllAsync: async <T>(sql: string, params: SqlValue[] = []) => {
      if (sqlCounter) sqlCounter.count += 1;
      return raw.prepare(sql).all(...params) as T[];
    },
  };
}

function sampleResultJson(name: string, appendStatus?: 'pending' | 'accepted', baseRevision?: number): string {
  const payload: Record<string, unknown> = {
    food_items: [
      {
        display_name: name,
        visual_evidence: '餐盘中央主菜，光线清晰可见份量与配菜细节',
        estimated_portion_g: 220,
        portion_lower_g: 180,
        portion_upper_g: 260,
        preparation: '少油清炒',
        possible_hidden_ingredients: ['食用油', '少许生抽'],
        needs_user_confirmation: false,
        kcal: 360,
        protein_g: 24,
        fat_g: 12,
        carbs_g: 38,
        portion: { group: 'a', region: '主盘左侧', scope: 'meal', kind: 'staple', size: 'medium', basis: '按标准餐盘比例估算' },
      },
      {
        display_name: `${name}-配菜`,
        visual_evidence: '餐盘右侧配菜与主食',
        estimated_portion_g: 160,
        portion_lower_g: 130,
        portion_upper_g: 190,
        preparation: '清蒸',
        possible_hidden_ingredients: [],
        needs_user_confirmation: false,
        kcal: 195,
        protein_g: 6,
        fat_g: 2,
        carbs_g: 38,
        portion: { group: 'b', region: '主盘右侧', scope: 'meal', kind: 'staple', size: 'medium', basis: '按碗容积估算' },
      },
    ],
    shared_plate_or_portion_ambiguous: false,
    unreliable_image: false,
    uncertainty_notes: ['份量估算基于图像视觉比例'],
  };
  if (appendStatus) {
    payload.append_review = { status: appendStatus, baseRevision: baseRevision ?? 1, ...(appendStatus === 'accepted' ? { selectedIndices: [0, 1] } : {}) };
  }
  return JSON.stringify(payload);
}

async function seedTemplateDb(
  dbPath: string,
  kind: 'empty_first_boot' | 'empty_steady' | 'normal_history_90d' | 'interrupted_and_pending_90d' | 'normal_history_365d',
) {
  const raw = new DatabaseSync(dbPath);
  const root = createDatabaseRoot(makeRawExecutor(raw));
  await migrate(root);
  await initializeSyncState(root, { ownerUserId: OWNER_ID, datasetId: DATASET_ID, deviceId: 'bench-device-1' }, BASE_NOW - 10_000);
  const db = createDatabaseScope(root);

  if (kind !== 'empty_first_boot') {
    const versionRow = await db.getFirstAsync<{ v: number }>('SELECT COALESCE(MAX(version),0) AS v FROM schema_migrations');
    await db.runAsync(
      "INSERT INTO app_settings(key,value) VALUES('startup_meal_status_repair_v1',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      [String(versionRow?.v ?? 0)],
    );
  }

  const days = kind === 'normal_history_365d' ? 365 : (kind === 'normal_history_90d' || kind === 'interrupted_and_pending_90d') ? 90 : 0;
  if (days > 0) {
    await saveHealthProfile(db, {
      age: 31, heightCm: 170, weightKg: 68, sex: 'male', activity: 'moderate', goal: 'maintain', healthScope: 'general',
    }, null, BASE_NOW - days * 86_400_000);

    await db.transaction(async (tx) => {
      for (let d = 0; d < days; d += 1) {
        const dayTs = BASE_NOW - d * 86_400_000;
        const statDate = computeStatisticsDate(dayTs, TZ_OFFSET);
        await tx.runAsync(
          'INSERT INTO weight_entries(id,measured_at,weight_kg,source,created_at,updated_at) VALUES(?,?,?,?,?,?)',
          [`w-${d}`, dayTs, 68 + (d % 5) * 0.2, 'manual', dayTs, dayTs],
        );
        for (let m = 0; m < 3; m += 1) {
          const mealId = `meal-${d}-${m}`;
          const photoId = `photo-${d}-${m}`;
          const jobId = `job-${d}-${m}`;
          const captured = dayTs - (2 - m) * 14_400_000;
          const mealType = m === 0 ? 'breakfast' : m === 1 ? 'lunch' : 'dinner';
          const rev = m === 1 ? 2 : 1;
          const sha = (`${d.toString(16).padStart(4, '0')}${m.toString(16).padStart(2, '0')}`).padEnd(64, 'a');
          await tx.runAsync(
            `INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,meal_type,status,revision,created_at,updated_at)
             VALUES(?,?,?,?,?,?,'completed',?,?,?)`,
            [mealId, `op-${mealId}`, captured, TZ_OFFSET, statDate, mealType, rev, captured, captured + 2000],
          );
          await tx.runAsync(
            `INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,width,height,capture_source,status,created_at)
             VALUES(?,?,?,?,120000,1280,960,'camera','local_saved',?)`,
            [photoId, mealId, `photos/${mealId}.jpg`, sha, captured],
          );
          await tx.runAsync(
            `INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,attempts,prompt_version,result_json,created_at,updated_at)
             VALUES(?,?,'recognize_photo',?,?,'completed',1,'v2',?,?,?)`,
            [jobId, `init:${mealId}`, mealId, photoId, sampleResultJson(`餐食-${d}-${m}`), captured, captured + 2000],
          );
          for (let f = 0; f < 3; f += 1) {
            await tx.runAsync(
              `INSERT INTO food_items(id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index)
               VALUES(?,?,?,?,'active',?,?,?,?,?,?,'ai_fallback',?,?,?, ?,?,?,?)`,
              [`food-${d}-${m}-${f}`, mealId, rev, `食物-${d}-${m}-${f}`, 180 + f * 40, 150 + f * 40, 220 + f * 40, 12, 6, 20, `deepseek:${jobId}`, 'v2', '', captured + 2000, photoId, jobId, f],
            );
          }
          // Every lunch has an accepted historical append job (realistic multi-photo history)
          if (m === 1) {
            const appPhotoId = `photo-${d}-${m}-app`;
            const appJobId = `job-${d}-${m}-app`;
            const appSha = (`${d.toString(16).padStart(4, '0')}ff`).padEnd(64, 'b');
            await tx.runAsync(
              `INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,width,height,capture_source,status,created_at)
               VALUES(?,?,?,?,110000,1280,960,'camera','local_saved',?)`,
              [appPhotoId, mealId, `photos/${mealId}-app.jpg`, appSha, captured + 3000],
            );
            await tx.runAsync(
              `INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,attempts,prompt_version,result_json,created_at,updated_at)
               VALUES(?,?,'recognize_photo',?,?,'completed',1,'v2',?,?,?)`,
              [appJobId, `${APPEND_PREFIX}${mealId}:hist`, mealId, appPhotoId, sampleResultJson(`加拍-${d}`, 'accepted', 1), captured + 3000, captured + 5000],
            );
          }
        }
      }
    });
  }

  if (kind === 'interrupted_and_pending_90d') {
    await db.transaction(async (tx) => {
      const todayDate = computeStatisticsDate(BASE_NOW, TZ_OFFSET);
      // 1) Local interrupted processing job (attempts=1 -> must requeue to queued)
      await tx.runAsync(
        `INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,meal_type,status,revision,created_at,updated_at)
         VALUES('meal-int-requeue','op-int-requeue',?,?,?,'snack','processing',1,?,?)`,
        [BASE_NOW - 60_000, TZ_OFFSET, todayDate, BASE_NOW - 60_000, BASE_NOW - 50_000],
      );
      await tx.runAsync(
        `INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,width,height,capture_source,status,created_at)
         VALUES('photo-int-requeue','meal-int-requeue','photos/int1.jpg',?,100000,1280,960,'camera','local_saved',?)`,
        ['1'.repeat(64), BASE_NOW - 60_000],
      );
      await tx.runAsync(
        `INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,attempts,locked_at,prompt_version,created_at,updated_at)
         VALUES('job-int-requeue','init:int-requeue','recognize_photo','meal-int-requeue','photo-int-requeue','processing',1,?,'v2',?,?)`,
        [BASE_NOW - 55_000, BASE_NOW - 60_000, BASE_NOW - 55_000],
      );
      await tx.runAsync(
        `INSERT INTO job_cost_consents(job_id,state,authorized_at,source,notice_version,rule_version,allowed_requests,remaining_requests,key_instance_id)
         VALUES('job-int-requeue','granted',?,'manual','n1','r1',3,2,'owner-key')`,
        [BASE_NOW - 58_000],
      );
      await tx.runAsync(
        `INSERT INTO job_request_attempts(job_id,started_at,outcome)
         VALUES('job-int-requeue',?,'reserved')`,
        [BASE_NOW - 55_000],
      );

      // 2) Local interrupted processing job at MAX_ATTEMPTS=3 (-> must become failed_final)
      await tx.runAsync(
        `INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,meal_type,status,revision,created_at,updated_at)
         VALUES('meal-int-exhausted','op-int-exhausted',?,?,?,'snack','processing',1,?,?)`,
        [BASE_NOW - 120_000, TZ_OFFSET, todayDate, BASE_NOW - 120_000, BASE_NOW - 100_000],
      );
      await tx.runAsync(
        `INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,width,height,capture_source,status,created_at)
         VALUES('photo-int-exhausted','meal-int-exhausted','photos/int2.jpg',?,100000,1280,960,'camera','local_saved',?)`,
        ['2'.repeat(64), BASE_NOW - 120_000],
      );
      await tx.runAsync(
        `INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,attempts,locked_at,prompt_version,created_at,updated_at)
         VALUES('job-int-exhausted','init:int-exhausted','recognize_photo','meal-int-exhausted','photo-int-exhausted','processing',3,?,'v2',?,?)`,
        [BASE_NOW - 110_000, BASE_NOW - 120_000, BASE_NOW - 110_000],
      );
      await tx.runAsync(
        `INSERT INTO job_cost_consents(job_id,state,authorized_at,source,notice_version,rule_version,allowed_requests,remaining_requests,key_instance_id)
         VALUES('job-int-exhausted','granted',?,'manual','n1','r1',3,0,'owner-key')`,
        [BASE_NOW - 118_000],
      );
      await tx.runAsync(
        `INSERT INTO job_request_attempts(job_id,started_at,outcome)
         VALUES('job-int-exhausted',?,'reserved')`,
        [BASE_NOW - 110_000],
      );

      // 3) Managed gateway-submitted processing job (-> must STAY processing!)
      await tx.runAsync(
        `INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,meal_type,status,revision,created_at,updated_at)
         VALUES('meal-gw-pending','op-gw-pending',?,?,?,'dinner','processing',1,?,?)`,
        [BASE_NOW - 40_000, TZ_OFFSET, todayDate, BASE_NOW - 40_000, BASE_NOW - 35_000],
      );
      await tx.runAsync(
        `INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,width,height,capture_source,status,created_at)
         VALUES('photo-gw-pending','meal-gw-pending','photos/gw1.jpg',?,100000,1280,960,'camera','local_saved',?)`,
        ['3'.repeat(64), BASE_NOW - 40_000],
      );
      await tx.runAsync(
        `INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,attempts,locked_at,prompt_version,created_at,updated_at)
         VALUES('job-gw-pending','init:gw-pending','recognize_photo','meal-gw-pending','photo-gw-pending','processing',1,?,'v2',?,?)`,
        [BASE_NOW - 35_000, BASE_NOW - 40_000, BASE_NOW - 35_000],
      );
      await tx.runAsync(
        `INSERT INTO app_settings(key,value) VALUES('ai_gateway_operation:job-gw-pending',?)`,
        [JSON.stringify({ operationId: 'op-gw-1', submittedAt: BASE_NOW - 35_000 })],
      );

      // 4) 2 pending append records on existing completed meals (meal-0-0 and meal-0-2, both revision=1)
      for (const idx of [0, 2]) {
        const mealId = `meal-0-${idx}`;
        const pId = `photo-pending-append-${idx}`;
        const jId = `job-pending-append-${idx}`;
        await tx.runAsync(
          `INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,width,height,capture_source,status,created_at)
           VALUES(?,?,?, ?,90000,1280,960,'camera','local_saved',?)`,
          [pId, mealId, `photos/pend-${idx}.jpg`, String(idx + 4).repeat(64), BASE_NOW - 30_000],
        );
        await tx.runAsync(
          `INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,attempts,prompt_version,result_json,created_at,updated_at)
           VALUES(?,?,'recognize_photo',?,?,'completed',1,'v2',?,?,?)`,
          [jId, `${APPEND_PREFIX}${mealId}:pending`, mealId, pId, sampleResultJson(`待合并加拍-${idx}`, 'pending', 1), BASE_NOW - 30_000, BASE_NOW - 20_000],
        );
      }
    });
  }

  raw.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  raw.close();
}

async function runOneColdStart(
  dbPath: string,
  photoRoot: string,
  countSql = false,
) {
  const sqlCounter = countSql ? { count: 0 } : undefined;
  const phaseSql: Record<string, number> = {};
  const markSql = (name: string) => {
    if (!sqlCounter) return;
    phaseSql[name] = sqlCounter.count;
    sqlCounter.count = 0;
  };

  // Phase 1a: SQLite open + migrate + initializeSyncState + dataset lease/db setup
  const t0 = performance.now();
  const raw = new DatabaseSync(dbPath);
  const root = createDatabaseRoot(makeRawExecutor(raw, sqlCounter));
  await migrate(root);
  await initializeSyncState(root, { ownerUserId: OWNER_ID, datasetId: DATASET_ID, deviceId: 'bench-device-1' }, BASE_NOW);
  const lease = new DatasetLease();
  const { uninstrumentedDb, db } = createAccountDatasetDatabases(root, lease);
  const t1a = performance.now();
  markSql('1a_db_open_and_migrate');

  // Phase 1b: createAppDeps assembly
  const files = nodeFileOps(photoRoot);
  const visionGateway = createVisionGateway(() => OWNER_ID, async () => { throw new Error('offline_in_bench'); });
  const recovery = createRecoveryCoordinator(uninstrumentedDb, async () => null);
  const recipeCatalog = createRemoteRecipeCatalog(uninstrumentedDb, 'https://example.invalid', async () => false, fetch, () => BASE_NOW, files);
  const deps: AppDeps<SqlDatabase> = {
    db,
    recovery,
    files,
    visionGateway,
    recipeCatalog,
    newId: () => 'bench-id',
    now: () => BASE_NOW,
    tzOffsetMin: () => TZ_OFFSET,
    isOnline: async () => false,
    prepareImage: async () => ({ base64: '', sha256: '', width: 0, height: 0 }),
  };
  const t1b = performance.now();
  markSql('1b_deps_assembly');

  // Phase 2: resumeDataClear
  const cleared = await resumeDataClear(deps);
  const t2 = performance.now();
  markSql('2_resume_data_clear');

  // Phase 3: recoverOnStartup
  const recoveredCount = await recoverOnStartup(deps);
  const t3 = performance.now();
  markSql('3_recover_on_startup');

  // Phase 4: reconcileStartupAppends (accountScoped path)
  await reconcileStartupAppends(deps);
  const t4 = performance.now();
  markSql('4_reconcile_startup_appends');

  // Phase 5: home snapshot read (loadLocalSnapshot with includePicker=true, includeKey=true)
  const today = computeStatisticsDate(BASE_NOW, TZ_OFFSET);
  const snapshot = await loadLocalSnapshot(deps, false, today, true, true);
  const t5 = performance.now();
  markSql('5_home_snapshot_read');

  // Optional verification snapshot for interrupted_and_pending_90d
  const verify = {
    cleared,
    recoveredCount,
    dashboardStatus: snapshot.value.dashboard.status,
    todayMeals: snapshot.value.dashboard.status === 'fulfilled' ? snapshot.value.dashboard.value.meals.length : -1,
    recordDatesCount: snapshot.value.recordDates?.status === 'fulfilled' ? snapshot.value.recordDates.value.length : -1,
    jobs: {
      requeue: (raw.prepare("SELECT state FROM ai_jobs WHERE id='job-int-requeue'").get() as { state: string } | undefined)?.state ?? null,
      exhausted: (raw.prepare("SELECT state FROM ai_jobs WHERE id='job-int-exhausted'").get() as { state: string } | undefined)?.state ?? null,
      gateway: (raw.prepare("SELECT state FROM ai_jobs WHERE id='job-gw-pending'").get() as { state: string } | undefined)?.state ?? null,
      attemptRequeue: (raw.prepare("SELECT outcome FROM job_request_attempts WHERE job_id='job-int-requeue' ORDER BY id DESC LIMIT 1").get() as { outcome: string } | undefined)?.outcome ?? null,
      consentRequeue: (raw.prepare("SELECT state FROM job_cost_consents WHERE job_id='job-int-requeue'").get() as { state: string } | undefined)?.state ?? null,
      append0Status: (raw.prepare("SELECT json_extract(result_json,'$.append_review.status') AS s FROM ai_jobs WHERE id='job-pending-append-0'").get() as { s: string } | undefined)?.s ?? null,
      append2Status: (raw.prepare("SELECT json_extract(result_json,'$.append_review.status') AS s FROM ai_jobs WHERE id='job-pending-append-2'").get() as { s: string } | undefined)?.s ?? null,
      meal0Rev: (raw.prepare("SELECT revision FROM meals WHERE id='meal-0-0'").get() as { revision: number } | undefined)?.revision ?? null,
      meal2Rev: (raw.prepare("SELECT revision FROM meals WHERE id='meal-0-2'").get() as { revision: number } | undefined)?.revision ?? null,
    },
  };

  await lease.close();
  raw.close();

  return {
    timingsMs: {
      '1a_db_open_and_migrate': t1a - t0,
      '1b_deps_assembly': t1b - t1a,
      '2_resume_data_clear': t2 - t1b,
      '3_recover_on_startup': t3 - t2,
      '4_reconcile_startup_appends': t4 - t3,
      '5_home_snapshot_read': t5 - t4,
      total_app_data_phases: t5 - t0,
    },
    phaseSql,
    verify,
  };
}

function captureQueryPlans(dbPath: string) {
  const raw = new DatabaseSync(dbPath);
  const queries: Record<string, string> = {
    recover_stale: `SELECT DISTINCT meal_id FROM ai_jobs WHERE state='processing' AND locked_at<=9999999999999 AND NOT EXISTS (SELECT 1 FROM app_settings s WHERE s.key='ai_gateway_operation:'||ai_jobs.id)`,
    recover_active: `SELECT DISTINCT meal_id FROM ai_jobs WHERE state IN ('queued','processing','retry_wait')`,
    reconcile_pending_appends: `SELECT DISTINCT j.meal_id FROM ai_jobs j JOIN meals m ON m.id=j.meal_id WHERE m.deleted_at IS NULL AND j.idempotency_key LIKE '${APPEND_PREFIX}%' AND j.state='completed' AND json_extract(CASE WHEN json_valid(j.result_json) THEN j.result_json ELSE '{}' END,'$.append_review.status')='pending'`,
    snapshot_record_dates: `SELECT DISTINCT statistics_date FROM meals WHERE deleted_at IS NULL AND statistics_date >= '0001-01-01' AND statistics_date <= '2026-10-26' ORDER BY statistics_date`,
    snapshot_failed_count: `SELECT COUNT(*) AS n FROM meals WHERE deleted_at IS NULL AND status='failed'`,
  };
  const plans: Record<string, string[]> = {};
  for (const [name, sql] of Object.entries(queries)) {
    const rows = raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as Array<{ detail: string }>;
    plans[name] = rows.map(r => r.detail);
  }
  raw.close();
  return plans;
}

async function main() {
  const ROUNDS = Number(process.env.BENCH_ROUNDS ?? '15');
  const WARMUP = 2;
  const outPath = process.env.BENCH_OUT ?? join(__dirname, 'results-p2-10-node-baseline.json');
  const workDir = mkdtempSync(join(tmpdir(), 'p2-10-bench-'));
  const photoRoot = join(workDir, 'photos-root');

  try {
    const fixtures = [
      'empty_first_boot',
      'empty_steady',
      'normal_history_90d',
      'interrupted_and_pending_90d',
      'normal_history_365d',
    ] as const;

    const results: Record<string, unknown> = {};
    let queryPlans: Record<string, string[]> = {};

    for (const fixture of fixtures) {
      const templatePath = join(workDir, `template-${fixture}.sqlite`);
      await seedTemplateDb(templatePath, fixture);
      const dbBytes = statSync(templatePath).size;
      if (fixture === 'normal_history_90d') {
        queryPlans = captureQueryPlans(templatePath);
      }

      // Dedicated SQL-counted run
      const sqlRunPath = join(workDir, `sql-${fixture}.sqlite`);
      copyFileSync(templatePath, sqlRunPath);
      const sqlSample = await runOneColdStart(sqlRunPath, photoRoot, true);

      // Timed rounds (without SQL wrapper overhead)
      const phaseNames = [
        '1a_db_open_and_migrate',
        '1b_deps_assembly',
        '2_resume_data_clear',
        '3_recover_on_startup',
        '4_reconcile_startup_appends',
        '5_home_snapshot_read',
        'total_app_data_phases',
      ] as const;
      const buckets: Record<string, number[]> = Object.fromEntries(phaseNames.map(k => [k, []]));

      for (let r = 0; r < ROUNDS + WARMUP; r += 1) {
        const roundDb = join(workDir, `run-${fixture}-${r}.sqlite`);
        copyFileSync(templatePath, roundDb);
        const res = await runOneColdStart(roundDb, photoRoot, false);
        rmSync(roundDb, { force: true });
        rmSync(`${roundDb}-wal`, { force: true });
        rmSync(`${roundDb}-shm`, { force: true });
        if (r < WARMUP) continue;
        for (const k of phaseNames) {
          buckets[k]!.push(res.timingsMs[k]);
        }
      }

      results[fixture] = {
        dbBytes,
        rounds: ROUNDS,
        warmupRounds: WARMUP,
        sqlStatementsByPhase: sqlSample.phaseSql,
        timings: Object.fromEntries(phaseNames.map(k => [k, summarize(buckets[k]!)])),
        verification: sqlSample.verify,
      };
    }

    const sha = execSync('git rev-parse HEAD', { cwd: __dirname }).toString().trim();
    const report = {
      item: 'P2-10-node-sqlite',
      gitSha: sha,
      timestamp: new Date().toISOString(),
      nodeVersion: process.version,
      platform: `${process.platform}-${process.arch}`,
      rounds: ROUNDS,
      warmupRounds: WARMUP,
      queryPlans,
      fixtures: results,
    };
    writeFileSync(outPath, JSON.stringify(report, null, 2));
    console.log(`Wrote P2-10 node benchmark to ${outPath}`);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

void main();
