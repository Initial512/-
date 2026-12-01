/**
 * P2-10 托管冷启动：四组固定场景的首屏就绪耗时与 SQLite 执行器调用数。
 *
 * 走真实 App（accountScoped）→ useAppBoot → 清除恢复 → 任务恢复 → 追加收敛 → 首页快照 → MoonlightHome ready，
 * 数据库是真实磁盘 node:sqlite，经 createAccountDatasetDatabases 套上与生产相同的租约与写入通知。
 * 首屏之后放行真实 jobRunner 的 app_start 准入，用假网关核对恢复只按原 operationId 查询、不重新提交。
 * 只 mock 原生模块与 createAppDeps（改为打开本轮的磁盘库，等价于 activateAccountDataset）。
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, jest, test } from '@jest/globals';
import { act, render, waitFor } from '@testing-library/react-native';
import React from 'react';
import { AccountContext } from '../../../health-ai-app/src/application/accounts/context.tsx';
import { DatasetLease } from '../../../health-ai-app/src/application/accounts/datasets.ts';
import { createAccountDatasetDatabases } from '../../../health-ai-app/src/application/cloudSync.ts';
import { createVisionGateway } from '../../../health-ai-app/src/application/accounts/visionGateway.ts';
import { createRecoveryCoordinator } from '../../../health-ai-app/src/application/recoveryCoordinator.ts';
import { createRemoteRecipeCatalog } from '../../../health-ai-app/src/infrastructure/recipes/remoteCatalog.ts';
import {
  createDatabaseRoot, createDatabaseScope, type SqlDatabase, type SqlExecutor, type SqlValue,
} from '../../../health-ai-app/src/infrastructure/persistence/sqlDatabase.ts';
import { migrate } from '../../../health-ai-app/src/infrastructure/persistence/migrations.ts';
import { initializeSyncState } from '../../../health-ai-app/src/infrastructure/persistence/cloudSyncRepository.ts';
import { saveHealthProfile } from '../../../health-ai-app/src/infrastructure/persistence/healthRepository.ts';
import { loadDashboard } from '../../../health-ai-app/src/infrastructure/persistence/dashboardRepository.ts';
import { computeStatisticsDate } from '../../../health-ai-app/src/domain/time/statisticsDate.ts';
import { APPEND_PREFIX } from '../../../health-ai-app/src/domain/meals/appendOperation.ts';
import type { AppDeps } from '../../../health-ai-app/src/application/deps.ts';
import { nodeFileOps, VALID_RECOGNITION } from '../../../health-ai-app/__tests__/helpers/nodeAdapters.ts';

const SCRIPT_VERSION = 'p2-10-managed-cold-start-v1';
const PHASES = ['0_mount', '1_dataset_open', '2_resume_data_clear', '3_recover_on_startup', '4_reconcile_startup_appends',
  '5_home_snapshot', '6_until_home_ready', '7_after_home_ready'] as const;
const EXPECTED_ORDER = ['createAppDeps:start', 'createAppDeps:done', 'resumeDataClear:start', 'resumeDataClear:done',
  'recoverOnStartup:start', 'recoverOnStartup:done', 'reconcileStartupAppends:start', 'reconcileStartupAppends:done',
  'loadLocalSnapshot:start', 'loadLocalSnapshot:done', 'ui:home_ready', 'queue:app_start'];

const mockBench = {
  phase: 'idle' as string,
  marks: {} as Record<string, number>,
  order: [] as string[],
  calls: {} as Record<string, number>,
  notifications: {} as Record<string, number>,
  trace: null as null | { phase: string; op: string; sql: string }[],
  readyData: null as unknown,
  snapshotSeen: false,
  gate: null as null | Promise<void>,
  admission: null as null | Promise<unknown>,
  build: null as null | (() => Promise<AppDeps>),
};
/** jest-expo 环境里 performance.now() 只有整毫秒，改用单调的 hrtime（毫秒，保留小数）。 */
function mockClock() { return Number(process.hrtime.bigint()) / 1e6; }
function mockMark(label: string, phase?: string) {
  mockBench.marks[label] = mockClock();
  mockBench.order.push(label);
  if (phase) mockBench.phase = phase;
}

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
    mockMark('createAppDeps:start', '1_dataset_open');
    const deps = await mockBench.build!();
    mockMark('createAppDeps:done');
    return deps;
  }),
}));
jest.mock('../../../health-ai-app/src/application/clearData.ts', () => {
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/application/clearData.ts')>('../../../health-ai-app/src/application/clearData.ts');
  return { ...actual, resumeDataClear: jest.fn(async (...args: Parameters<typeof actual.resumeDataClear>) => {
    mockMark('resumeDataClear:start', '2_resume_data_clear');
    try { return await actual.resumeDataClear(...args); } finally { mockMark('resumeDataClear:done'); }
  }) };
});
jest.mock('../../../health-ai-app/src/application/keyAndMaintenance.ts', () => {
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/application/keyAndMaintenance.ts')>('../../../health-ai-app/src/application/keyAndMaintenance.ts');
  return { ...actual, recoverOnStartup: jest.fn(async (...args: Parameters<typeof actual.recoverOnStartup>) => {
    mockMark('recoverOnStartup:start', '3_recover_on_startup');
    try { return await actual.recoverOnStartup(...args); } finally { mockMark('recoverOnStartup:done'); }
  }) };
});
jest.mock('../../../health-ai-app/src/application/startupQueries.ts', () => {
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/application/startupQueries.ts')>('../../../health-ai-app/src/application/startupQueries.ts');
  return { ...actual, reconcileStartupAppends: jest.fn(async (...args: Parameters<typeof actual.reconcileStartupAppends>) => {
    mockMark('reconcileStartupAppends:start', '4_reconcile_startup_appends');
    try { return await actual.reconcileStartupAppends(...args); } finally { mockMark('reconcileStartupAppends:done'); }
  }) };
});
jest.mock('../../../health-ai-app/src/application/homeSnapshot.ts', () => {
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/application/homeSnapshot.ts')>('../../../health-ai-app/src/application/homeSnapshot.ts');
  return { ...actual, loadLocalSnapshot: jest.fn(async (...args: Parameters<typeof actual.loadLocalSnapshot>) => {
    const first = !mockBench.snapshotSeen;
    mockBench.snapshotSeen = true;
    if (first) mockMark('loadLocalSnapshot:start', '5_home_snapshot');
    try { return await actual.loadLocalSnapshot(...args); } finally { if (first) mockMark('loadLocalSnapshot:done', '6_until_home_ready'); }
  }) };
});
jest.mock('../../../health-ai-app/src/application/jobRunner.ts', () => {
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/application/jobRunner.ts')>('../../../health-ai-app/src/application/jobRunner.ts');
  return { ...actual, runPendingJobs: jest.fn((...args: Parameters<typeof actual.runPendingJobs>) => {
    if (args[1]?.trigger !== 'app_start' || mockBench.admission) return actual.runPendingJobs(...args);
    mockMark('queue:app_start');
    // 首屏快照核对完之前不放行，保证核对读到的是首屏那一刻的库。
    mockBench.admission = (async () => { await mockBench.gate; return actual.runPendingJobs(...args); })();
    return mockBench.admission;
  }) };
});
jest.mock('../../../health-ai-app/src/features/dashboard/MoonlightHome.tsx', () => {
  const ReactMod = require('react');
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/features/dashboard/MoonlightHome.tsx')>('../../../health-ai-app/src/features/dashboard/MoonlightHome.tsx');
  return { ...actual, MoonlightHome: (props: Parameters<typeof actual.MoonlightHome>[0]) => {
    ReactMod.useEffect(() => {
      if (props.state.kind === 'ready' && !mockBench.marks['ui:home_ready']) {
        mockBench.readyData = props.state.data;
        mockMark('ui:home_ready', '7_after_home_ready');
      }
    }, [props.state.kind]);
    return ReactMod.createElement(actual.MoonlightHome, props);
  } };
});

import App from '../../../health-ai-app/App.tsx';

const BASE_NOW = Date.UTC(2026, 9, 26, 12, 0, 0); // 2026-10-26 20:00 UTC+8
const TZ_OFFSET = 480;
const OWNER_ID = 'bench-user-001';
const OTHER_OWNER_ID = 'bench-user-002';
const DATASET_ID = 'bench-dataset-001';
const GATEWAY_JOB = 'job-gw-pending';
const GROUPS = ['fresh_install', 'existing_data', 'pending_recognition', 'clear_interrupted_reopen'] as const;
type Group = typeof GROUPS[number];

function plainExecutor(raw: DatabaseSync): SqlExecutor {
  return {
    execAsync: async (sql) => { raw.exec(sql); },
    runAsync: async (sql, params: SqlValue[] = []) => ({ changes: Number(raw.prepare(sql).run(...params).changes) }),
    getFirstAsync: async <T,>(sql: string, params: SqlValue[] = []) => (raw.prepare(sql).get(...params) as T | undefined) ?? null,
    getAllAsync: async <T,>(sql: string, params: SqlValue[] = []) => raw.prepare(sql).all(...params) as T[],
  };
}

/** 每次 execAsync / runAsync / getFirstAsync / getAllAsync 记 1 次（BEGIN、COMMIT 同样计入），按当前阶段归类。 */
function countingExecutor(raw: DatabaseSync): SqlExecutor {
  const inner = plainExecutor(raw);
  const count = (op: string, sql: string) => {
    const phase = mockBench.phase;
    mockBench.calls[phase] = (mockBench.calls[phase] ?? 0) + 1;
    mockBench.trace?.push({ phase, op, sql: sql.replace(/\s+/g, ' ').trim().slice(0, 160) });
  };
  return {
    execAsync: (sql) => { count('exec', sql); return inner.execAsync(sql); },
    runAsync: (sql, params) => { count('run', sql); return inner.runAsync(sql, params); },
    getFirstAsync: (sql, params) => { count('getFirst', sql); return inner.getFirstAsync(sql, params); },
    getAllAsync: (sql, params) => { count('getAll', sql); return inner.getAllAsync(sql, params); },
  };
}

function resultJson(name: string, appendStatus?: 'accepted'): string {
  const payload: Record<string, unknown> = {
    food_items: [{
      display_name: name, visual_evidence: '餐盘中央主菜', estimated_portion_g: 220, portion_lower_g: 180, portion_upper_g: 260,
      preparation: '少油清炒', possible_hidden_ingredients: [], needs_user_confirmation: false, kcal: 360, protein_g: 24, fat_g: 12, carbs_g: 38,
      portion: { group: 'a', region: '主盘', scope: 'meal', kind: 'staple', size: 'medium', basis: '按餐盘估算' },
    }],
    shared_plate_or_portion_ambiguous: false, unreliable_image: false, uncertainty_notes: [],
  };
  if (appendStatus) payload.append_review = { status: appendStatus, baseRevision: 1, selectedIndices: [0] };
  return JSON.stringify(payload);
}

/** 90 天历史：每天 3 餐（午餐带一张已采纳的加拍）、每餐 3 条食物、每天一条体重、一份健康档案。 */
async function seedHistory(db: SqlDatabase, days: number) {
  await saveHealthProfile(db, { age: 31, heightCm: 170, weightKg: 68, sex: 'male', activity: 'moderate', goal: 'maintain', healthScope: 'general' },
    null, BASE_NOW - days * 86_400_000);
  await db.transaction(async (tx) => {
    for (let d = 0; d < days; d += 1) {
      const dayTs = BASE_NOW - d * 86_400_000;
      const statDate = computeStatisticsDate(dayTs, TZ_OFFSET);
      await tx.runAsync('INSERT INTO weight_entries(id,measured_at,weight_kg,source,created_at,updated_at) VALUES(?,?,?,?,?,?)',
        [`w-${d}`, dayTs, 68 + (d % 5) * 0.2, 'manual', dayTs, dayTs]);
      for (let m = 0; m < 3; m += 1) {
        const mealId = `meal-${d}-${m}`;
        const photoId = `photo-${d}-${m}`;
        const jobId = `job-${d}-${m}`;
        const captured = dayTs - (2 - m) * 14_400_000;
        const rev = m === 1 ? 2 : 1;
        const sha = (`${d.toString(16).padStart(4, '0')}${m.toString(16).padStart(2, '0')}`).padEnd(64, 'a');
        await tx.runAsync(`INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,meal_type,status,revision,created_at,updated_at)
          VALUES(?,?,?,?,?,?,'completed',?,?,?)`, [mealId, `op-${mealId}`, captured, TZ_OFFSET, statDate, ['breakfast', 'lunch', 'dinner'][m]!, rev, captured, captured + 2000]);
        await tx.runAsync(`INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,width,height,capture_source,status,created_at)
          VALUES(?,?,?,?,120000,1280,960,'camera','local_saved',?)`, [photoId, mealId, `photos/${mealId}.jpg`, sha, captured]);
        await tx.runAsync(`INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,attempts,prompt_version,result_json,created_at,updated_at)
          VALUES(?,?,'recognize_photo',?,?,'completed',1,'v2',?,?,?)`, [jobId, `init:${mealId}`, mealId, photoId, resultJson(`餐食-${d}-${m}`), captured, captured + 2000]);
        for (let f = 0; f < 3; f += 1) {
          await tx.runAsync(`INSERT INTO food_items(id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index)
            VALUES(?,?,?,?,'active',?,?,?,?,?,?,'ai_fallback',?,?,?,?,?,?,?)`,
          [`food-${d}-${m}-${f}`, mealId, rev, `食物-${d}-${m}-${f}`, 180 + f * 40, 150 + f * 40, 220 + f * 40, 12, 6, 20, `deepseek:${jobId}`, 'v2', '', captured + 2000, photoId, jobId, f]);
        }
        if (m === 1) {
          await tx.runAsync(`INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,width,height,capture_source,status,created_at)
            VALUES(?,?,?,?,110000,1280,960,'camera','local_saved',?)`, [`${photoId}-app`, mealId, `photos/${mealId}-app.jpg`, (`${d.toString(16).padStart(4, '0')}ff`).padEnd(64, 'b'), captured + 3000]);
          await tx.runAsync(`INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,attempts,prompt_version,result_json,created_at,updated_at)
            VALUES(?,?,'recognize_photo',?,?,'completed',1,'v2',?,?,?)`, [`${jobId}-app`, `${APPEND_PREFIX}${mealId}:hist`, mealId, `${photoId}-app`, resultJson(`加拍-${d}`, 'accepted'), captured + 3000, captured + 5000]);
        }
      }
    }
  });
}

/** 托管网关已提交、等待结果时进程被杀：任务 processing，原 operationId 与预留请求都已落库。 */
async function seedGatewayInFlight(db: SqlDatabase) {
  const today = computeStatisticsDate(BASE_NOW, TZ_OFFSET);
  const submittedAt = BASE_NOW - 35_000;
  await db.transaction(async (tx) => {
    await tx.runAsync(`INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,meal_type,status,revision,created_at,updated_at)
      VALUES('meal-gw-pending','op-gw-pending',?,?,?,'snack','processing',1,?,?)`, [BASE_NOW - 40_000, TZ_OFFSET, today, BASE_NOW - 40_000, submittedAt]);
    await tx.runAsync(`INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,width,height,capture_source,status,created_at)
      VALUES('photo-gw-pending','meal-gw-pending','photos/gw1.jpg',?,100000,1280,960,'camera','local_saved',?)`, ['3'.repeat(64), BASE_NOW - 40_000]);
    await tx.runAsync(`INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,attempts,locked_at,prompt_version,created_at,updated_at)
      VALUES(?,'init:gw-pending','recognize_photo','meal-gw-pending','photo-gw-pending','processing',1,?,'v2',?,?)`, [GATEWAY_JOB, submittedAt, BASE_NOW - 40_000, submittedAt]);
    await tx.runAsync(`INSERT INTO job_cost_consents(job_id,state,authorized_at,source,notice_version,rule_version,allowed_requests,remaining_requests,key_instance_id)
      VALUES(?,'granted',?,'manual','n1','r1',1,0,?)`, [GATEWAY_JOB, BASE_NOW - 38_000, OWNER_ID]);
    await tx.runAsync("INSERT INTO job_request_attempts(job_id,started_at,outcome) VALUES(?,?,'reserved')", [GATEWAY_JOB, submittedAt]);
    await tx.runAsync('INSERT INTO app_settings(key,value) VALUES(?,?)', [`ai_gateway_operation:${GATEWAY_JOB}`, String(submittedAt)]);
  });
}

async function seedTemplate(path: string, group: Exclude<Group, 'fresh_install'>) {
  const raw = new DatabaseSync(path);
  const root = createDatabaseRoot(plainExecutor(raw));
  await migrate(root);
  await initializeSyncState(root, { ownerUserId: OWNER_ID, datasetId: DATASET_ID, deviceId: 'bench-device-1' }, BASE_NOW - 10_000);
  const db = createDatabaseScope(root);
  const version = await db.getFirstAsync<{ v: number }>('SELECT COALESCE(MAX(version),0) AS v FROM schema_migrations');
  await db.runAsync("INSERT INTO app_settings(key,value) VALUES('startup_meal_status_repair_v1',?)", [String(version?.v ?? 0)]);
  await db.runAsync("INSERT INTO app_settings(key,value) VALUES('health_onboarding_seen','1')");
  await seedHistory(db, 90);
  if (group === 'pending_recognition') await seedGatewayInFlight(db);
  // 清除已登记意图（scan_pending_v1）但删除业务数据前进程被杀。
  if (group === 'clear_interrupted_reopen') {
    await db.runAsync("INSERT OR REPLACE INTO data_clear_progress(id,paths_json,completed) VALUES(1,'{\"phase\":\"scan_pending_v1\"}',0)");
  }
  raw.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  raw.close();
}

/** 另一个账号的数据集；整轮结束后逐字节比对，确认冷启动没有碰它。 */
async function seedOtherAccount(path: string) {
  const raw = new DatabaseSync(path);
  const root = createDatabaseRoot(plainExecutor(raw));
  await migrate(root);
  await initializeSyncState(root, { ownerUserId: OTHER_OWNER_ID, datasetId: 'bench-dataset-002', deviceId: 'bench-device-2' }, BASE_NOW - 10_000);
  await seedHistory(createDatabaseScope(root), 3);
  raw.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  raw.close();
}

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

function writePhotos(root: string, paths: string[]) {
  for (const rel of paths) {
    const target = join(root, ...rel.split('/'));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, 'synthetic-photo');
  }
}

function stats(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))]!;
  const r = (n: number) => Number(n.toFixed(3));
  return { n: values.length, meanMs: r(values.reduce((s, v) => s + v, 0) / values.length), p50Ms: r(at(50)), p95Ms: r(at(95)),
    minMs: r(sorted[0]!), maxMs: r(sorted.at(-1)!) };
}

function provenance() {
  const repo = resolve(__dirname, '../../..');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo }).toString().trim();
  const status = git('status', '--porcelain', '--', 'health-ai-app/App.tsx', 'health-ai-app/src');
  return {
    scriptVersion: SCRIPT_VERSION,
    scriptFileSha256: sha256(readFileSync(__filename)),
    sourceGitSha: git('rev-parse', 'HEAD'),
    sourceDirty: status.length > 0,
    sourceDiffSha256: status ? sha256(execFileSync('git', ['diff', 'HEAD', '--', 'health-ai-app/App.tsx', 'health-ai-app/src'], { cwd: repo })) : null,
    nodeVersion: process.version,
    platform: `${process.platform}-${process.arch}`,
    asyncContextDisabled: process.env.QINGSHI_DISABLE_NODE_ASYNC_CONTEXT === '1',
  };
}

test('P2-10 managed cold start: four fixed groups, first-screen ready time and SQLite executor calls', async () => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  const ROUNDS = Number(process.env.BENCH_ROUNDS ?? '30');
  const WARMUP = Number(process.env.BENCH_WARMUP ?? '2');
  const label = process.env.BENCH_LABEL ?? 'ad-hoc';
  const outPath = process.env.BENCH_OUT ?? join(tmpdir(), `p2-10-managed-${label}-${Date.now()}.json`);
  const workDir = mkdtempSync(join(tmpdir(), 'p2-10-managed-'));
  const entry = {
    user: { id: OWNER_ID, email: 'bench@example.invalid', status: 'active',
      agreements: { terms_version: '2026-04', privacy_version: '2026-04', ai_notice_version: '2026-04', accepted_at: '2026-10-01T00:00:00Z' } },
    phase: 'ready', appVisible: true, profileSetupRequired: false,
    markProfileSetupHandled: () => undefined, markProfileSetupCompleted: () => undefined,
    signOut: async () => undefined, open: () => undefined,
  } as unknown as React.ComponentProps<typeof AccountContext.Provider>['value'];

  try {
    const otherPath = join(workDir, 'other-account.sqlite');
    await seedOtherAccount(otherPath);
    const otherBefore = sha256(readFileSync(otherPath));
    const report: Record<string, unknown> = {};

    for (const group of GROUPS) {
      let template: string | null = null;
      let photoPaths: string[] = [];
      if (group !== 'fresh_install') {
        template = join(workDir, `template-${group}.sqlite`);
        await seedTemplate(template, group);
        if (group === 'clear_interrupted_reopen') {
          const probe = new DatabaseSync(template, { readOnly: true });
          photoPaths = (probe.prepare('SELECT relative_path FROM meal_photos ORDER BY id').all() as { relative_path: string }[]).map(r => r.relative_path);
          probe.close();
        }
      }
      const rounds: Record<string, unknown>[] = [];
      let trace: { phase: string; op: string; sql: string }[] = [];
      for (let r = 0; r < WARMUP + ROUNDS; r += 1) {
        const dbPath = join(workDir, `round-${group}-${r}.sqlite`);
        const filesRoot = join(workDir, `files-${group}-${r}`);
        mkdirSync(filesRoot, { recursive: true });
        if (template) copyFileSync(template, dbPath);
        writePhotos(filesRoot, photoPaths);
        Object.assign(mockBench, { phase: '0_mount', marks: {}, order: [], calls: {}, notifications: {}, readyData: null,
          snapshotSeen: false, admission: null, trace: r === 0 ? [] : null });
        let openGate!: () => void;
        mockBench.gate = new Promise<void>(done => { openGate = done; });
        const requests: { method: string; operationId: string }[] = [];
        const round: { raw?: DatabaseSync; lease?: DatasetLease; deps?: AppDeps } = {};
        mockBench.build = async () => {
          const raw = round.raw = new DatabaseSync(dbPath);
          const root = createDatabaseRoot(countingExecutor(raw));
          await migrate(root);
          await initializeSyncState(root, { ownerUserId: OWNER_ID, datasetId: DATASET_ID, deviceId: 'bench-device-1' }, BASE_NOW);
          const lease = round.lease = new DatasetLease();
          const { uninstrumentedDb, db } = createAccountDatasetDatabases(root, lease, () => {
            mockBench.notifications[mockBench.phase] = (mockBench.notifications[mockBench.phase] ?? 0) + 1;
          });
          const files = nodeFileOps(filesRoot);
          return round.deps = {
            db,
            recovery: createRecoveryCoordinator(uninstrumentedDb, async () => null),
            files,
            visionGateway: createVisionGateway(() => OWNER_ID, async (path, body, method) => {
              const request = { method: method ?? 'GET', operationId: method === 'POST' ? (body as { operation_id: string }).operation_id : path.split('/').at(-1)! };
              requests.push(request);
              return request.method === 'GET' && request.operationId === GATEWAY_JOB
                ? { state: 'succeeded', result: { content: VALID_RECOGNITION } } : { state: 'queued' };
            }),
            recipeCatalog: createRemoteRecipeCatalog(uninstrumentedDb, 'https://example.invalid', async () => false, fetch, () => BASE_NOW, files),
            newId: () => 'bench-id',
            now: () => BASE_NOW,
            tzOffsetMin: () => TZ_OFFSET,
            isOnline: async () => true,
            prepareImage: async () => ({ base64: '', sha256: '', width: 0, height: 0 }),
          };
        };

        mockBench.marks.mount = mockClock();
        const view = await render(<AccountContext.Provider value={entry}><App /></AccountContext.Provider>);
        await waitFor(() => expect(mockBench.marks['ui:home_ready']).toBeGreaterThan(0), { timeout: 10_000, interval: 5 });
        // 首屏快照必须与此刻库里的当日看板一致；核对期间队列尚未放行。
        mockBench.phase = 'verify';
        const expected = await loadDashboard(createDatabaseScope(round.deps!.db), BASE_NOW, TZ_OFFSET);
        const firstScreenJson = JSON.stringify(mockBench.readyData);
        const snapshotMatches = JSON.stringify(expected) === firstScreenJson;
        mockBench.phase = '7_after_home_ready';
        await waitFor(() => expect(mockBench.marks['queue:app_start']).toBeGreaterThan(0), { timeout: 10_000, interval: 5 });
        let summary: { stopReason: string; processed: number; completed: number } | undefined;
        await act(async () => {
          openGate();
          summary = await mockBench.admission as typeof summary;
          await new Promise(done => setTimeout(done, 0));
        });
        mockBench.phase = 'verify';
        const read = <T,>(sql: string, params: SqlValue[] = []) => round.raw!.prepare(sql).get(...params) as T;
        const verification = {
          order: [...mockBench.order],
          orderOk: JSON.stringify(mockBench.order) === JSON.stringify(EXPECTED_ORDER),
          snapshotMatches,
          firstScreenSha256: sha256(firstScreenJson),
          firstScreenMeals: (mockBench.readyData as { meals: { id: string; status: string }[] }).meals.map(m => `${m.id}:${m.status}`),
          admission: summary,
          admissionAfterReadyMs: Number((mockBench.marks['queue:app_start']! - mockBench.marks['ui:home_ready']!).toFixed(3)),
          gatewayPosts: requests.filter(q => q.method === 'POST').length,
          gatewayLookups: requests.filter(q => q.method === 'GET').map(q => q.operationId),
          schemaVersion: read<{ v: number }>('SELECT MAX(version) AS v FROM schema_migrations').v,
          repairMarker: read<{ v: string | null }>("SELECT (SELECT value FROM app_settings WHERE key='startup_meal_status_repair_v1') AS v").v,
          meals: read<{ n: number }>('SELECT COUNT(*) AS n FROM meals').n,
          jobs: read<{ n: number }>('SELECT COUNT(*) AS n FROM ai_jobs').n,
          gatewayJob: read<{ state: string | null }>('SELECT (SELECT state FROM ai_jobs WHERE id=?) AS state', [GATEWAY_JOB]).state,
          gatewayAttempt: read<{ outcome: string | null }>('SELECT (SELECT outcome FROM job_request_attempts WHERE job_id=?) AS outcome', [GATEWAY_JOB]).outcome,
          gatewayFoods: read<{ n: number }>("SELECT COUNT(*) AS n FROM food_items WHERE source_job_id=? AND status='active'", [GATEWAY_JOB]).n,
          clearProgress: read<{ completed: number | null }>('SELECT (SELECT completed FROM data_clear_progress WHERE id=1) AS completed').completed,
          photosLeft: (() => { try { return readdirSync(join(filesRoot, 'photos'), { recursive: true }).length; } catch { return 0; } })(),
          leaseRejectsAfterClose: false,
        };
        await view.unmount();
        await round.lease!.close();
        verification.leaseRejectsAfterClose = await createDatabaseScope(round.deps!.db).getFirstAsync('SELECT 1').then(() => false, () => true);
        round.raw!.close();
        rmSync(dbPath, { force: true }); rmSync(`${dbPath}-wal`, { force: true }); rmSync(`${dbPath}-shm`, { force: true });
        rmSync(filesRoot, { recursive: true, force: true });

        const problems: string[] = [];
        if (!verification.orderOk) problems.push('order');
        if (!verification.snapshotMatches) problems.push('first-screen snapshot');
        if (verification.admissionAfterReadyMs < 300) problems.push('admission before 300ms');
        if (verification.gatewayPosts !== 0) problems.push('recognition resubmitted');
        if (!verification.leaseRejectsAfterClose) problems.push('lease');
        if (verification.schemaVersion !== 21 || verification.repairMarker !== '21') problems.push('schema/marker');
        if (group === 'pending_recognition' && (verification.gatewayJob !== 'completed' || verification.gatewayAttempt !== 'succeeded'
          || verification.gatewayFoods !== 1 || JSON.stringify(verification.gatewayLookups) !== JSON.stringify([GATEWAY_JOB])
          || !verification.firstScreenMeals.includes('meal-gw-pending:processing'))) problems.push('gateway recovery');
        if (group !== 'pending_recognition' && verification.gatewayLookups.length) problems.push('unexpected lookup');
        if (group === 'clear_interrupted_reopen' && (verification.meals !== 0 || verification.jobs !== 0 || verification.clearProgress !== 1 || verification.photosLeft !== 0)) problems.push('clear');
        if (group === 'existing_data' && verification.meals !== 270) problems.push('history');
        if (problems.length) throw new Error(`${group} round ${r}: ${problems.join(', ')} ${JSON.stringify(verification)}`);

        if (r === 0) trace = mockBench.trace ?? [];
        if (r < WARMUP) continue;
        const m = mockBench.marks;
        const callsByPhase = Object.fromEntries(PHASES.map(p => [p, mockBench.calls[p] ?? 0]));
        const preReady = PHASES.slice(0, 7).reduce((s, p) => s + (mockBench.calls[p] ?? 0), 0);
        rounds.push({
          firstScreenReadyMs: m['ui:home_ready']! - m.mount!,
          bootAfterDatasetMs: m['loadLocalSnapshot:done']! - m['resumeDataClear:start']!,
          phasesMs: {
            '1_dataset_open': m['createAppDeps:done']! - m['createAppDeps:start']!,
            '2_resume_data_clear': m['resumeDataClear:done']! - m['resumeDataClear:start']!,
            '3_recover_on_startup': m['recoverOnStartup:done']! - m['recoverOnStartup:start']!,
            '4_reconcile_startup_appends': m['reconcileStartupAppends:done']! - m['reconcileStartupAppends:start']!,
            '5_home_snapshot': m['loadLocalSnapshot:done']! - m['loadLocalSnapshot:start']!,
            '6_until_home_ready': m['ui:home_ready']! - m['loadLocalSnapshot:done']!,
          },
          callsByPhase,
          callsBeforeFirstScreen: preReady,
          callsBootAfterDataset: PHASES.slice(2, 7).reduce((s, p) => s + (mockBench.calls[p] ?? 0), 0),
          syncNotificationsBeforeFirstScreen: PHASES.slice(0, 7).reduce((s, p) => s + (mockBench.notifications[p] ?? 0), 0),
          admissionAfterReadyMs: verification.admissionAfterReadyMs,
          firstScreenSha256: verification.firstScreenSha256,
        });
        if (r === WARMUP) report[group] = { verification };
      }
      const pick = (key: string) => rounds.map(x => x[key] as number);
      const distinct = (key: string) => [...new Set(rounds.map(x => JSON.stringify(x[key])))].map(v => JSON.parse(v));
      report[group] = {
        ...(report[group] as object),
        includesInitialMigration: group === 'fresh_install',
        rounds: ROUNDS,
        warmupRounds: WARMUP,
        firstScreenReady: stats(pick('firstScreenReadyMs')),
        bootAfterDataset: stats(pick('bootAfterDatasetMs')),
        phases: Object.fromEntries(Object.keys((rounds[0] as { phasesMs: object }).phasesMs).map(k =>
          [k, stats(rounds.map(x => (x.phasesMs as Record<string, number>)[k]!))])),
        callsBeforeFirstScreen: distinct('callsBeforeFirstScreen'),
        callsBootAfterDataset: distinct('callsBootAfterDataset'),
        callsByPhase: distinct('callsByPhase'),
        syncNotificationsBeforeFirstScreen: distinct('syncNotificationsBeforeFirstScreen'),
        firstScreenSha256: distinct('firstScreenSha256'),
        admissionAfterReady: stats(pick('admissionAfterReadyMs')),
        raw: rounds,
        trace,
      };
    }

    const otherAfter = sha256(readFileSync(otherPath));
    if (otherAfter !== otherBefore) throw new Error('other account dataset changed');
    const out = { item: 'P2-10-managed-cold-start', label, ...provenance(), timestamp: new Date().toISOString(),
      rounds: ROUNDS, warmupRounds: WARMUP, otherAccountUnchanged: otherAfter === otherBefore, groups: report };
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, JSON.stringify(out, null, 2));
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}, 600_000);
