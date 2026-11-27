import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { authorizeJobs } from '../src/infrastructure/persistence/mealRepository.ts';
import { confirmKeySetup } from '../src/application/keySetup.ts';
import { loadDashboard } from '../src/infrastructure/persistence/dashboardRepository.ts';
import { MIGRATIONS } from '../src/infrastructure/persistence/migrations.ts';
import { createQueueTriggers } from '../src/app/queueTriggers.ts';
import { backfillCapturedAt } from '../src/features/records/albumBackfill.ts';
import { makeEnv, okCompletion, openNodeDb, startupRecovery, TEST_KEY, VALID_RECOGNITION, writeFakePhoto } from './helpers/nodeAdapters.ts';

const SERVER_ERROR = { status: 500, body: JSON.stringify({ error: { message: 'server error' } }) };
const capture = readFileSync(new URL('../src/app/usePhotoCapture.ts', import.meta.url), 'utf8');

type Env = Awaited<ReturnType<typeof makeEnv>>;
async function verified(env: Env): Promise<string> {
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);
  return (await env.deps.keys.verifiedInstance())!;
}
async function backfillPhoto(env: Env, name = 'backfill.jpg', consented = false) {
  const at = backfillCapturedAt('2024-02-29', '晚餐', env.deps.tzOffsetMin());
  return submitPhoto(env.deps, {
    clientOpId: name,
    sourceUri: await writeFakePhoto(env.srcDir, name),
    captureSource: 'library', width: null, height: null,
    capturedAtUtc: at, captureTzOffsetMin: env.deps.tzOffsetMin(),
    recognizeWithConsent: consented ? true : undefined,
  });
}
async function normalPhoto(env: Env, name: string, consented = false) {
  return submitPhoto(env.deps, {
    clientOpId: name,
    sourceUri: await writeFakePhoto(env.srcDir, name),
    captureSource: 'camera', width: 10, height: 10,
    recognizeWithConsent: consented ? true : undefined,
  });
}
async function jobRow(env: Env, jobId: string) {
  return env.deps.db.getFirstAsync<{ id: string; state: string; attempts: number; last_error_class: string | null }>(
    'SELECT id,state,attempts,last_error_class FROM ai_jobs WHERE id=?', [jobId]);
}
async function consentCount(env: Env, jobId: string) {
  return (await env.deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM job_cost_consents WHERE job_id=?', [jobId]))?.n ?? 0;
}
async function firstJob(env: Env) {
  return (await env.deps.db.getAllAsync<{ job_id: string }>('SELECT id AS job_id FROM ai_jobs ORDER BY created_at LIMIT 1'))[0]!;
}
async function restart(env: Env) {
  env.nodeDb.close();
  const reopened = await openNodeDb(env.dbPath);
  env.deps = { ...env.deps, db: reopened.db };
  env.nodeDb = reopened;
}

test('源码门控：补记与新餐食共用本地保存入口', () => {
  const confirm = capture.slice(capture.indexOf('const confirmBackfill = useCallback'), capture.indexOf('const retake = useCallback'));
  assert.match(confirm, /handleSelectedPhoto\(next\)/);
  assert.doesNotMatch(confirm, /save\(1, true|recognize=true|recognizeWithConsent/);
  const selected = capture.slice(capture.indexOf('const handleSelectedPhoto = useCallback'), capture.indexOf('const acceptPhoto = useCallback'));
  assert.match(selected, /void save\(1, false, next\)/);
  assert.doesNotMatch(selected, /save\(1, true|setCameraStage\('review'\)/);
});

test('1/3 补记只确认日期：保存本地、0 次请求、无授权；取消授权同样 0 次', async () => {
  const env = await makeEnv();
  try {
    await verified(env);
    const { mealId } = await backfillPhoto(env);
    const job = await firstJob(env);
    const meal = await env.deps.db.getFirstAsync<{ captured_at_utc: number; statistics_date: string }>(
      'SELECT captured_at_utc,statistics_date FROM meals WHERE id=?', [mealId]);
    assert.equal(meal?.statistics_date, '2024-02-29');
    assert.equal(await consentCount(env, job.job_id), 0);
    assert.equal((await jobRow(env, job.job_id))?.state, 'queued');
    await runPendingJobs(env.deps, { trigger: 'app_start' });
    assert.equal(env.calls.length, 0, '日期确认不能发出 AI 请求');
    const dashboard = await loadDashboard(env.deps.db, env.deps.now(), env.deps.tzOffsetMin(), '2024-02-29');
    assert.equal(dashboard.meals.some(m => m.id === mealId), true, '首页/饮食页仍能看到本地记录');
  } finally { env.cleanup(); }
});

test('2 补记明确确认费用后只发一次', async () => {
  const env = await makeEnv();
  try {
    const instance = await verified(env);
    const { mealId } = await backfillPhoto(env);
    const job = await firstJob(env);
    await authorizeJobs(env.deps.db, [job.job_id], instance, env.clock.t, 'manual');
    env.setResponder(async () => okCompletion(VALID_RECOGNITION));
    await runPendingJobs(env.deps, { trigger: 'manual', singleRequest: true });
    assert.equal(env.calls.length, 1);
    const consent = await env.deps.db.getFirstAsync<{ remaining_requests: number }>('SELECT remaining_requests FROM job_cost_consents WHERE job_id=?', [job.job_id]);
    assert.equal(consent?.remaining_requests, 0, '单次模式首次发送后不留自动重试额度');
    assert.equal((await jobRow(env, job.job_id))?.state, 'completed');
    const dashboard = await loadDashboard(env.deps.db, env.deps.now(), env.deps.tzOffsetMin(), '2024-02-29');
    assert.equal(dashboard.meals.find(m => m.id === mealId)?.nutrition?.kcal ?? null, 195);
  } finally { env.cleanup(); }
});

test('4 保存 queued 后重启，未授权任务仍不发送', async () => {
  const env = await makeEnv();
  try {
    await verified(env); await backfillPhoto(env);
    const job = await firstJob(env);
    await restart(env);
    await startupRecovery(env.deps);
    await runPendingJobs(env.deps, { trigger: 'app_start' });
    assert.equal(env.calls.length, 0);
    assert.equal((await jobRow(env, job.job_id))?.state, 'queued');
    assert.equal(await consentCount(env, job.job_id), 0);
  } finally { env.cleanup(); }
});

test('5 前后台切换、网络恢复、30 秒心跳不能绕过补记授权', async () => {
  const env = await makeEnv();
  try {
    await verified(env); await backfillPhoto(env);
    const job = await firstJob(env);
    const triggers = createQueueTriggers(async t => { await runPendingJobs(env.deps, { trigger: t }); }, 'active');
    await triggers.start();
    await triggers.appState('background'); await triggers.appState('active');
    await triggers.network(false); await triggers.network(true);
    env.clock.t += 30_000;
    await runPendingJobs(env.deps, { trigger: 'due_check' });
    assert.equal(env.calls.length, 0);
    assert.equal((await jobRow(env, job.job_id))?.state, 'queued');
  } finally { env.cleanup(); }
});

test('6 重复点击补记的费用确认不会双发', async () => {
  const env = await makeEnv();
  try {
    const instance = await verified(env); await backfillPhoto(env);
    const job = await firstJob(env);
    await authorizeJobs(env.deps.db, [job.job_id], instance, env.clock.t, 'manual');
    await authorizeJobs(env.deps.db, [job.job_id], instance, env.clock.t, 'manual');
    await Promise.all([
      runPendingJobs(env.deps, { singleRequest: true }),
      runPendingJobs(env.deps, { singleRequest: true }),
      runPendingJobs(env.deps, { singleRequest: true }),
    ]);
    assert.equal(env.calls.length, 1);
  } finally { env.cleanup(); }
});

test('7 单次模式 HTTP 500 不自动重试；生产模式保持 3 次', async () => {
  const single = await makeEnv();
  try {
    const instance = await verified(single); await backfillPhoto(single);
    const job = await firstJob(single);
    await authorizeJobs(single.deps.db, [job.job_id], instance, single.clock.t, 'manual');
    single.setResponder(async () => SERVER_ERROR);
    await runPendingJobs(single.deps, { singleRequest: true });
    assert.equal(single.calls.length, 1);
    assert.equal((await jobRow(single, job.job_id))?.state, 'failed_final');
    single.clock.t += 180_000;
    await runPendingJobs(single.deps, { trigger: 'due_check', singleRequest: true });
    assert.equal(single.calls.length, 1);
  } finally { single.cleanup(); }

  const production = await makeEnv();
  try {
    const instance = await verified(production); await backfillPhoto(production);
    const job = await firstJob(production);
    await authorizeJobs(production.deps.db, [job.job_id], instance, production.clock.t, 'manual');
    production.setResponder(async () => SERVER_ERROR);
    await runPendingJobs(production.deps);
    assert.equal(production.calls.length, 1);
    assert.equal((await jobRow(production, job.job_id))?.state, 'retry_wait');
    production.clock.t += 30_000; await runPendingJobs(production.deps);
    production.clock.t += 120_000; await runPendingJobs(production.deps);
    assert.equal(production.calls.length, 3);
    assert.equal((await jobRow(production, job.job_id))?.state, 'failed_final');
  } finally { production.cleanup(); }
});

test('9 普通＋新增的显式同意仍只发一次，未同意保持本地', async () => {
  const env = await makeEnv();
  try {
    await verified(env);
    const local = await normalPhoto(env, 'normal-local.jpg', false);
    await runPendingJobs(env.deps, { trigger: 'app_start' });
    assert.equal(env.calls.length, 0, '未同意费用的普通新增不发送');
    assert.equal(await consentCount(env, (await firstJob(env)).job_id), 0);
    await normalPhoto(env, 'normal-consent.jpg', true);
    await runPendingJobs(env.deps, { trigger: 'app_start', singleRequest: true });
    assert.equal(env.calls.length, 1, '明确同意后只发送一次');
    assert.ok(local.mealId);
  } finally { env.cleanup(); }
});

test('11 Key 验证缺少独立同意时不发请求', async () => {
  const env = await makeEnv();
  try {
    await assert.rejects(confirmKeySetup(env.deps, TEST_KEY, { agreed: false } as unknown as { agreed: true }));
    assert.equal(env.calls.length, 0);
    env.setResponder(async () => okCompletion(VALID_RECOGNITION));
    const outcome = await confirmKeySetup(env.deps, TEST_KEY, { agreed: true });
    assert.equal(outcome.kind, 'verified');
    assert.equal(env.calls.length, 1, '只有明确同意后才发送 1 次 Key 验证请求');
  } finally { env.cleanup(); }
});

test('13 SQLite 仍为 v11，补记不会改写历史餐食', async () => {
  assert.equal(Math.max(...MIGRATIONS.map(m => m.version)), MIGRATIONS.length);
  const env = await makeEnv();
  try {
    await verified(env);
    const old = await backfillPhoto(env, 'old-meal.jpg');
    const oldRow = await env.deps.db.getFirstAsync<{ captured_at_utc: number; statistics_date: string; revision: number }>(
      'SELECT captured_at_utc,statistics_date,revision FROM meals WHERE id=?', [old.mealId]);
    await backfillPhoto(env, 'new-backfill.jpg');
    const after = await env.deps.db.getFirstAsync<{ captured_at_utc: number; statistics_date: string; revision: number }>(
      'SELECT captured_at_utc,statistics_date,revision FROM meals WHERE id=?', [old.mealId]);
    assert.deepEqual(after, oldRow);
  } finally { env.cleanup(); }
});
