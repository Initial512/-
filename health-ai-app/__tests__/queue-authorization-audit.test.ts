/** Mock/temporary SQLite only. The P0 assertion deliberately blocks verification until fixed. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { getKeyPauseReason, setKeyPauseReason } from '../src/infrastructure/persistence/mealRepository.ts';
import { retryAction } from '../src/features/meals/presentation.ts';
import type { MealListRow } from '../src/infrastructure/persistence/mealRepository.ts';
import { makeEnv, okCompletion, openNodeDb, startupRecovery, VALID_RECOGNITION, TEST_KEY, writeFakePhoto } from './helpers/nodeAdapters.ts';

async function queue(env: Awaited<ReturnType<typeof makeEnv>>, name: string, authorized = false) {
  const uri = await writeFakePhoto(env.srcDir, name);
  return submitPhoto(env.deps, { clientOpId: name, sourceUri: uri, captureSource: 'camera', width: 10, height: 10, capturedAtUtc: null, recognizeWithConsent: authorized ? true : undefined });
}

test('逐任务费用授权有独立表，不能从 Key 或任务状态推断授权', async () => {
  const env = await makeEnv();
  try {
    const cols = await env.deps.db.getAllAsync<{ name: string }>('PRAGMA table_info(ai_jobs)');
    assert.ok(cols.some((c) => c.name === 'state'));
    assert.ok(!cols.some((c) => /consent|authoriz|consent_scope/i.test(c.name)));
    const tables = await env.deps.db.getAllAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table'");
    assert.ok(tables.some((t) => t.name === 'job_cost_consents'));
  } finally { env.cleanup(); }
});

test('冷启动和前台恢复独立调度授权任务，本地刷新单独运行', () => {
  const capture = readFileSync(new URL('../src/app/usePhotoCapture.ts', import.meta.url), 'utf8');
  const lifecycle = readFileSync(new URL('../src/app/useAppLifecycle.ts', import.meta.url), 'utf8');
  assert.match(lifecycle, /triggers\.start\(\)/);
  assert.match(lifecycle, /triggers\.appState\(state\)/);
  assert.match(lifecycle, /triggers\.network\(nowOnline\)/);
  assert.match(capture, /runQueue\(deps, 'manual', first.jobId\)/);
});

test('网络异常不会立即发送；未验证和已暂停 Key 不执行识别', async () => {
  const env = await makeEnv();
  try {
    await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t); await queue(env, 'pause.jpg', true);
    env.online.v = false;
    assert.equal((await runPendingJobs(env.deps)).stopReason, 'offline');
    env.online.v = true;
    for (const reason of ['unverified', 'auth', 'insufficient_balance'] as const) {
      await setKeyPauseReason(env.deps.db, reason);
      assert.equal((await runPendingJobs(env.deps)).stopReason, 'key_paused');
      assert.equal(await getKeyPauseReason(env.deps.db), reason);
    }
    assert.equal(env.calls.length, 0);
  } finally { env.cleanup(); }
});

test('模拟冷启动：任务仍在，但只运行本地启动恢复不会触发请求', async () => {
  const env = await makeEnv();
  try {
    await env.deps.keys.save(TEST_KEY); await queue(env, 'cold.jpg');
    env.nodeDb.close();
    const reopened = await openNodeDb(env.dbPath);
    try {
      await startupRecovery({ ...env.deps, db: reopened.db });
      const queued = await reopened.db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM ai_jobs WHERE state='queued'");
      assert.equal(queued?.n, 1); assert.equal(env.calls.length, 0);
    } finally { reopened.close(); }
  } finally { env.cleanup(); }
});

test('连续触发同一队列：活动请求期间不并发重复发送', async () => {
  const env = await makeEnv();
  try {
    await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t); await queue(env, 'once.jpg', true);
    let release!: () => void;
    env.setResponder(() => new Promise((resolve) => { release = () => resolve(okCompletion(VALID_RECOGNITION)); }));
    const first = runPendingJobs(env.deps);
    while (!env.calls.length) await new Promise((r) => setTimeout(r, 1));
    const second = runPendingJobs(env.deps);
    release();
    assert.equal((await first).completed, 1);
    assert.equal((await second).completed, 1);
    assert.equal(env.calls.length, 1);
  } finally { env.cleanup(); }
});

test('待处理任务可进入逐餐费用确认', () => {
  const queued = { job_state: 'queued', photo_status: 'local_saved', last_error_class: null } as MealListRow;
  assert.equal(retryAction(queued, true, null), 'retry');
});

test('达到单轮上限后继续处理已授权任务', async () => {
  const env = await makeEnv();
  try {
    await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
    for (let i = 0; i < 11; i += 1) await queue(env, `backlog-${i}.jpg`, true);
    const result = await runPendingJobs(env.deps);
    assert.equal(result.completed, 11);
    const remaining = await env.deps.db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM ai_jobs WHERE state='queued'");
    assert.equal(remaining?.n, 0);
    assert.equal(env.calls.length, 11);
  } finally { env.cleanup(); }
});

test('P0 待修：授权未知任务不得因网络恢复被自动识别', async () => {
  const env = await makeEnv();
  try {
    await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t); await queue(env, 'unknown.jpg');
    await runPendingJobs(env.deps);
    assert.equal(env.calls.length, 0, '没有逐任务授权凭据时必须 fail closed');
  } finally { env.cleanup(); }
});

test('活动请求遇到同一 JS 进程中的界面重建，不被恢复成新任务或重复发送', async () => {
  const env = await makeEnv();
  try {
    await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t); await queue(env, 'remount.jpg', true);
    let release!: () => void;
    env.setResponder(() => new Promise((resolve) => { release = () => resolve(okCompletion(VALID_RECOGNITION)); }));
    const active = runPendingJobs(env.deps);
    while (!env.calls.length) await new Promise((r) => setTimeout(r, 1));
    await startupRecovery(env.deps);
    env.setResponder(async () => okCompletion(VALID_RECOGNITION));
    release(); await active;
    await runPendingJobs(env.deps);
    assert.equal(env.calls.length, 1, '重建和恢复不能使同一任务被重复发送');
  } finally { env.cleanup(); }
});
