import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { render, waitFor } from '@testing-library/react-native';
import React from 'react';
import { collectProvenance } from './provenance.ts';
import { AccountContext, type AccountEntry } from '../../../health-ai-app/src/application/accounts/context.tsx';
import { DatasetLease } from '../../../health-ai-app/src/application/accounts/datasets.ts';
import { createAccountDatasetDatabases } from '../../../health-ai-app/src/application/cloudSync.ts';
import { createVisionGateway } from '../../../health-ai-app/src/application/accounts/visionGateway.ts';
import { createRecoveryCoordinator } from '../../../health-ai-app/src/application/recoveryCoordinator.ts';
import { createRemoteRecipeCatalog } from '../../../health-ai-app/src/infrastructure/recipes/remoteCatalog.ts';
import { createDatabaseRoot, createDatabaseScope, type SqlDatabase, type SqlExecutor, type SqlValue } from '../../../health-ai-app/src/infrastructure/persistence/sqlDatabase.ts';
import { migrate } from '../../../health-ai-app/src/infrastructure/persistence/migrations.ts';
import { initializeSyncState } from '../../../health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts';
import { saveHealthProfile } from '../../../health-ai-app/src/infrastructure/persistence/healthRepository.ts';
import { computeStatisticsDate } from '../../../health-ai-app/src/domain/time/statisticsDate.ts';
import { APPEND_PREFIX } from '../../../health-ai-app/src/domain/meals/appendOperation.ts';
import type { AppDeps } from '../../../health-ai-app/src/application/deps.ts';
import { nodeFileOps } from '../../../health-ai-app/__tests__/helpers/nodeAdapters.ts';

const mockPhaseMarks = {
  mountStart: 0,
  depsStart: 0,
  depsDone: 0,
  clearStart: 0,
  clearDone: 0,
  recoverStart: 0,
  recoverDone: 0,
  appendStart: 0,
  appendDone: 0,
  snapshotStart: 0,
  snapshotDone: 0,
  homeReadyAt: 0,
  queueAppStartAt: 0,
  order: [] as string[],
};

function resetMarks() {
  mockPhaseMarks.mountStart = 0;
  mockPhaseMarks.depsStart = 0;
  mockPhaseMarks.depsDone = 0;
  mockPhaseMarks.clearStart = 0;
  mockPhaseMarks.clearDone = 0;
  mockPhaseMarks.recoverStart = 0;
  mockPhaseMarks.recoverDone = 0;
  mockPhaseMarks.appendStart = 0;
  mockPhaseMarks.appendDone = 0;
  mockPhaseMarks.snapshotStart = 0;
  mockPhaseMarks.snapshotDone = 0;
  mockPhaseMarks.homeReadyAt = 0;
  mockPhaseMarks.queueAppStartAt = 0;
  mockPhaseMarks.order = [];
}

let mockActiveDbBuilder: (() => Promise<{ deps: AppDeps<SqlDatabase>; close: () => Promise<void> }>) | null = null;
let mockActiveCleanup: (() => Promise<void>) | null = null;

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 390, height: 844, scale: 2, fontScale: 1 }),
}));
jest.mock('react-native/Libraries/AppState/AppState', () => ({
  __esModule: true,
  default: { currentState: 'active', addEventListener: jest.fn(() => ({ remove: jest.fn() })) },
}));
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-network', () => ({
  addNetworkStateListener: jest.fn(() => ({ remove: jest.fn() })),
  getNetworkStateAsync: jest.fn(async () => ({ isConnected: true, isInternetReachable: true })),
}));
jest.mock('react-native-safe-area-context', () => (jest.requireActual('react-native-safe-area-context/jest/mock') as { default: object }).default);
jest.mock('../../../health-ai-app/src/features/nativeTest/NativeTestScreen.tsx', () => ({ NativeTestScreen: () => null }));

jest.mock('../../../health-ai-app/src/bootstrap/composition.ts', () => ({
  createAppDeps: jest.fn(async () => {
    mockPhaseMarks.depsStart = performance.now();
    mockPhaseMarks.order.push('createAppDeps:start');
    const built = await mockActiveDbBuilder!();
    mockActiveCleanup = built.close;
    mockPhaseMarks.depsDone = performance.now();
    mockPhaseMarks.order.push('createAppDeps:done');
    return built.deps;
  }),
}));
jest.mock('../../../health-ai-app/src/application/clearData.ts', () => {
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/application/clearData.ts')>(
    '../../../health-ai-app/src/application/clearData.ts',
  );
  return {
    ...actual,
    resumeDataClear: jest.fn(async (...args: Parameters<typeof actual.resumeDataClear>) => {
      mockPhaseMarks.clearStart = performance.now();
      mockPhaseMarks.order.push('resumeDataClear:start');
      const res = await actual.resumeDataClear(...args);
      mockPhaseMarks.clearDone = performance.now();
      mockPhaseMarks.order.push('resumeDataClear:done');
      return res;
    }),
  };
});
jest.mock('../../../health-ai-app/src/application/keyAndMaintenance.ts', () => {
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/application/keyAndMaintenance.ts')>(
    '../../../health-ai-app/src/application/keyAndMaintenance.ts',
  );
  return {
    ...actual,
    recoverOnStartup: jest.fn(async (...args: Parameters<typeof actual.recoverOnStartup>) => {
      mockPhaseMarks.recoverStart = performance.now();
      mockPhaseMarks.order.push('recoverOnStartup:start');
      const res = await actual.recoverOnStartup(...args);
      mockPhaseMarks.recoverDone = performance.now();
      mockPhaseMarks.order.push('recoverOnStartup:done');
      return res;
    }),
  };
});
jest.mock('../../../health-ai-app/src/application/startupQueries.ts', () => {
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/application/startupQueries.ts')>(
    '../../../health-ai-app/src/application/startupQueries.ts',
  );
  return {
    ...actual,
    reconcileStartupAppends: jest.fn(async (...args: Parameters<typeof actual.reconcileStartupAppends>) => {
      mockPhaseMarks.appendStart = performance.now();
      mockPhaseMarks.order.push('reconcileStartupAppends:start');
      const res = await actual.reconcileStartupAppends(...args);
      mockPhaseMarks.appendDone = performance.now();
      mockPhaseMarks.order.push('reconcileStartupAppends:done');
      return res;
    }),
  };
});
jest.mock('../../../health-ai-app/src/application/homeSnapshot.ts', () => {
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/application/homeSnapshot.ts')>(
    '../../../health-ai-app/src/application/homeSnapshot.ts',
  );
  return {
    ...actual,
    loadLocalSnapshot: jest.fn(async (...args: Parameters<typeof actual.loadLocalSnapshot>) => {
      if (!mockPhaseMarks.snapshotStart) {
        mockPhaseMarks.snapshotStart = performance.now();
        mockPhaseMarks.order.push('loadLocalSnapshot:start');
      }
      const res = await actual.loadLocalSnapshot(...args);
      if (!mockPhaseMarks.snapshotDone) {
        mockPhaseMarks.snapshotDone = performance.now();
        mockPhaseMarks.order.push('loadLocalSnapshot:done');
      }
      return res;
    }),
  };
});
jest.mock('../../../health-ai-app/src/application/jobRunner.ts', () => ({
  isQueueRunActive: () => false,
  abortAllJobs: jest.fn(),
  runPendingJobs: jest.fn(async (_deps: unknown, opts?: { trigger?: string }) => {
    if (opts?.trigger === 'app_start' && !mockPhaseMarks.queueAppStartAt) {
      mockPhaseMarks.queueAppStartAt = performance.now();
      mockPhaseMarks.order.push('queue:app_start');
    }
    return { stopReason: 'done', processed: 0, completed: 0, failed: 0, discarded: 0 };
  }),
}));
jest.mock('../../../health-ai-app/src/features/dashboard/MoonlightHome.tsx', () => {
  const ReactMod = require('react');
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/features/dashboard/MoonlightHome.tsx')>(
    '../../../health-ai-app/src/features/dashboard/MoonlightHome.tsx',
  );
  return {
    ...actual,
    MoonlightHome: (props: Parameters<typeof actual.MoonlightHome>[0]) => {
      ReactMod.useEffect(() => {
        if (props.state.kind === 'ready' && !mockPhaseMarks.homeReadyAt) {
          mockPhaseMarks.homeReadyAt = performance.now();
          mockPhaseMarks.order.push('ui:home_ready');
        }
      }, [props.state.kind]);
      return ReactMod.createElement(actual.MoonlightHome, props);
    },
  };
});

import App from '../../../health-ai-app/App.tsx';

const BASE_NOW = Date.UTC(2026, 9, 26, 12, 0, 0);
const TZ_OFFSET = 480;
const OWNER_ID = 'bench-user-001';
const DATASET_ID = 'bench-dataset-001';

function makeRawExecutor(raw: DatabaseSync): SqlExecutor {
  return {
    execAsync: async (sql) => { raw.exec(sql); },
    runAsync: async (sql, params: SqlValue[] = []) => ({ changes: Number(raw.prepare(sql).run(...params).changes) }),
    getFirstAsync: async <T>(sql: string, params: SqlValue[] = []) => (raw.prepare(sql).get(...params) as T | undefined) ?? null,
    getAllAsync: async <T>(sql: string, params: SqlValue[] = []) => raw.prepare(sql).all(...params) as T[],
  };
}

function sampleResultJson(name: string, appendStatus?: 'pending' | 'accepted', baseRevision?: number): string {
  const payload: Record<string, unknown> = {
    food_items: [{
      display_name: name,
      visual_evidence: '餐盘中央主菜',
      estimated_portion_g: 220,
      portion_lower_g: 180,
      portion_upper_g: 260,
      preparation: '少油清炒',
      possible_hidden_ingredients: [],
      needs_user_confirmation: false,
      kcal: 360,
      protein_g: 24,
      fat_g: 12,
      carbs_g: 38,
      portion: { group: 'a', region: '主盘', scope: 'meal', kind: 'staple', size: 'medium', basis: '按餐盘估算' },
    }],
    shared_plate_or_portion_ambiguous: false,
    unreliable_image: false,
    uncertainty_notes: [],
  };
  if (appendStatus) payload.append_review = { status: appendStatus, baseRevision: baseRevision ?? 1 };
  return JSON.stringify(payload);
}

async function seedFixture(dbPath: string, kind: 'empty_steady' | 'normal_history_90d' | 'interrupted_and_pending_90d') {
  const raw = new DatabaseSync(dbPath);
  const root = createDatabaseRoot(makeRawExecutor(raw));
  await migrate(root);
  await initializeSyncState(root, { ownerUserId: OWNER_ID, datasetId: DATASET_ID, deviceId: 'bench-device-1' }, BASE_NOW - 10_000);
  const db = createDatabaseScope(root);
  const v = await db.getFirstAsync<{ v: number }>('SELECT COALESCE(MAX(version),0) AS v FROM schema_migrations');
  await db.runAsync(
    "INSERT INTO app_settings(key,value) VALUES('startup_meal_status_repair_v1',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    [String(v?.v ?? 0)],
  );

  if (kind !== 'empty_steady') {
    await saveHealthProfile(db, {
      age: 31, heightCm: 170, weightKg: 68, sex: 'male', activity: 'moderate', goal: 'maintain', healthScope: 'general',
    }, null, BASE_NOW - 90 * 86_400_000);
    await db.transaction(async (tx) => {
      for (let d = 0; d < 90; d += 1) {
        const dayTs = BASE_NOW - d * 86_400_000;
        const statDate = computeStatisticsDate(dayTs, TZ_OFFSET);
        for (let m = 0; m < 3; m += 1) {
          const mealId = `meal-${d}-${m}`;
          const photoId = `photo-${d}-${m}`;
          const jobId = `job-${d}-${m}`;
          const captured = dayTs - (2 - m) * 14_400_000;
          const mealType = m === 0 ? 'breakfast' : m === 1 ? 'lunch' : 'dinner';
          const sha = (`${d.toString(16).padStart(4, '0')}${m.toString(16).padStart(2, '0')}`).padEnd(64, 'a');
          await tx.runAsync(
            `INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,meal_type,status,revision,created_at,updated_at)
             VALUES(?,?,?,?,?,?,'completed',1,?,?)`,
            [mealId, `op-${mealId}`, captured, TZ_OFFSET, statDate, mealType, captured, captured + 2000],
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
              [`food-${d}-${m}-${f}`, mealId, 1, `食物-${d}-${m}-${f}`, 180 + f * 40, 150 + f * 40, 220 + f * 40, 12, 6, 20, `deepseek:${jobId}`, 'v2', '', captured + 2000, photoId, jobId, f],
            );
          }
        }
      }
    });
  }

  if (kind === 'interrupted_and_pending_90d') {
    await db.transaction(async (tx) => {
      const todayDate = computeStatisticsDate(BASE_NOW, TZ_OFFSET);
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
        `INSERT INTO job_request_attempts(job_id,started_at,outcome) VALUES('job-int-requeue',?,'reserved')`,
        [BASE_NOW - 55_000],
      );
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

function mean(values: number[]): number {
  return Number((values.reduce((s, v) => s + v, 0) / Math.max(1, values.length)).toFixed(3));
}
function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return 0;
  return Number(sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))]!.toFixed(3));
}

beforeEach(() => {
  jest.useRealTimers();
});

afterEach(async () => {
  if (mockActiveCleanup) {
    await mockActiveCleanup();
    mockActiveCleanup = null;
  }
});

test('P2-10 managed accountScoped cold start E2E (useAppBoot -> MoonlightHome ready -> app_start admission)', async () => {
  const ROUNDS = Number(process.env.BENCH_ROUNDS ?? '5');
  const label = process.env.BENCH_LABEL ?? 'ad-hoc';
  const outPath = process.env.BENCH_OUT ?? join(tmpdir(), `p2-10-ui-${label}-${Date.now()}.json`);
  const workDir = mkdtempSync(join(tmpdir(), 'p2-10-ui-'));
  const photoRoot = join(workDir, 'photos');

  const accountEntry: AccountEntry = {
    user: {
      id: OWNER_ID,
      email: 'bench@example.invalid',
      status: 'active',
      agreements: { terms_version: '2026-04', privacy_version: '2026-04', ai_notice_version: '2026-04', accepted_at: '2026-10-01T00:00:00Z' },
    },
    phase: 'ready',
    appVisible: true,
    profileSetupRequired: false,
    markProfileSetupHandled: jest.fn(),
    markProfileSetupCompleted: jest.fn(),
    signOut: jest.fn(async () => undefined),
    open: jest.fn(),
  };

  try {
    const fixtures = ['empty_fresh_unmigrated', 'empty_steady', 'normal_history_90d', 'interrupted_and_pending_90d'] as const;
    const summaryByFixture: Record<string, unknown> = {};

    for (const fixture of fixtures) {
      let templatePath: string | null = null;
      if (fixture !== 'empty_fresh_unmigrated') {
        templatePath = join(workDir, `tpl-${fixture}.sqlite`);
        await seedFixture(templatePath, fixture);
      }

      const metrics = {
        '1_deps_and_db_init': [] as number[],
        '2_resume_data_clear': [] as number[],
        '3_recover_on_startup': [] as number[],
        '4_reconcile_startup_appends': [] as number[],
        '5_home_snapshot_read': [] as number[],
        '6_ui_ready_after_snapshot': [] as number[],
        'total_mount_to_ui_ready': [] as number[],
        'post_ready_to_queue_app_start': [] as number[],
      };
      let observedOrder: string[] = [];

      for (let r = 0; r < ROUNDS + 1; r += 1) {
        const roundDb = join(workDir, `round-${fixture}-${r}.sqlite`);
        if (templatePath) copyFileSync(templatePath, roundDb);
        resetMarks();

        mockActiveDbBuilder = async () => {
          const raw = new DatabaseSync(roundDb);
          const root = createDatabaseRoot(makeRawExecutor(raw));
          await migrate(root);
          await initializeSyncState(root, { ownerUserId: OWNER_ID, datasetId: DATASET_ID, deviceId: 'bench-device-1' }, BASE_NOW);
          const lease = new DatasetLease();
          const { uninstrumentedDb, db } = createAccountDatasetDatabases(root, lease);
          const files = nodeFileOps(photoRoot);
          const deps: AppDeps<SqlDatabase> = {
            db,
            recovery: createRecoveryCoordinator(uninstrumentedDb, async () => null),
            files,
            visionGateway: createVisionGateway(() => OWNER_ID, async () => { throw new Error('offline'); }),
            recipeCatalog: createRemoteRecipeCatalog(uninstrumentedDb, 'https://example.invalid', async () => false, fetch, () => BASE_NOW, files),
            newId: () => 'bench-id',
            now: () => BASE_NOW,
            tzOffsetMin: () => TZ_OFFSET,
            isOnline: async () => true,
            prepareImage: async () => ({ base64: '', sha256: '', width: 0, height: 0 }),
          };
          return {
            deps,
            close: async () => {
              await lease.close();
              raw.close();
            },
          };
        };

        mockPhaseMarks.mountStart = performance.now();
        const view = await render(
          <AccountContext.Provider value={accountEntry}>
            <App />
          </AccountContext.Provider>,
        );
        await waitFor(() => expect(mockPhaseMarks.homeReadyAt).toBeGreaterThan(0), { timeout: 5000 });
        await waitFor(() => expect(mockPhaseMarks.queueAppStartAt).toBeGreaterThan(0), { timeout: 5000 });
        await view.unmount();
        if (mockActiveCleanup) {
          await mockActiveCleanup();
          mockActiveCleanup = null;
        }
        rmSync(roundDb, { force: true });
        rmSync(`${roundDb}-wal`, { force: true });
        rmSync(`${roundDb}-shm`, { force: true });

        // Verify strict phase order on every round
        expect(mockPhaseMarks.order).toEqual([
          'createAppDeps:start',
          'createAppDeps:done',
          'resumeDataClear:start',
          'resumeDataClear:done',
          'recoverOnStartup:start',
          'recoverOnStartup:done',
          'reconcileStartupAppends:start',
          'reconcileStartupAppends:done',
          'loadLocalSnapshot:start',
          'loadLocalSnapshot:done',
          'ui:home_ready',
          'queue:app_start',
        ]);
        observedOrder = [...mockPhaseMarks.order];

        if (r === 0) continue; // warmup
        metrics['1_deps_and_db_init'].push(mockPhaseMarks.depsDone - mockPhaseMarks.depsStart);
        metrics['2_resume_data_clear'].push(mockPhaseMarks.clearDone - mockPhaseMarks.clearStart);
        metrics['3_recover_on_startup'].push(mockPhaseMarks.recoverDone - mockPhaseMarks.recoverStart);
        metrics['4_reconcile_startup_appends'].push(mockPhaseMarks.appendDone - mockPhaseMarks.appendStart);
        metrics['5_home_snapshot_read'].push(mockPhaseMarks.snapshotDone - mockPhaseMarks.snapshotStart);
        metrics['6_ui_ready_after_snapshot'].push(mockPhaseMarks.homeReadyAt - mockPhaseMarks.snapshotDone);
        metrics['total_mount_to_ui_ready'].push(mockPhaseMarks.homeReadyAt - mockPhaseMarks.mountStart);
        metrics['post_ready_to_queue_app_start'].push(mockPhaseMarks.queueAppStartAt - mockPhaseMarks.homeReadyAt);
      }

      summaryByFixture[fixture] = {
        includesInitialMigration: fixture === 'empty_fresh_unmigrated',
        rounds: ROUNDS,
        warmupRounds: 1,
        verifiedOrder: observedOrder,
        timings: Object.fromEntries(
          Object.entries(metrics).map(([k, vals]) => [k, { meanMs: mean(vals), p50Ms: percentile(vals, 50), p95Ms: percentile(vals, 95) }]),
        ),
      };
    }

    const provenance = collectProvenance(__filename);
    const report = {
      item: 'P2-10-ui-accountScoped',
      label,
      ...provenance,
      timestamp: new Date().toISOString(),
      rounds: ROUNDS,
      warmupRounds: 1,
      fixtures: summaryByFixture,
    };
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, JSON.stringify(report, null, 2));
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}, 90_000);
