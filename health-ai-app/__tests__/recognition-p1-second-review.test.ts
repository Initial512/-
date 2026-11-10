/**
 * 0.3.15 第二轮独立复核：调度器在「排队期间环境变化」下的行为，以及 P1-01 任务级说明的下游读取。
 * 只使用 Mock fetch 与临时 SQLite；不触碰生产代码。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { isQueueRunActive, runPendingJobs } from '../src/application/jobRunner.ts';
import { setCleanupPending } from '../src/infrastructure/maintenanceLock.ts';
import { findMealRecord, getKeyPauseReason, queueMealCorrection } from '../src/infrastructure/persistence/mealRepository.ts';
import { loadDashboard } from '../src/infrastructure/persistence/dashboardRepository.ts';
import { PROMPT_VERSION } from '../src/infrastructure/deepseek/config.ts';
import { hangUntilAborted, makeEnv, okCompletion, TEST_KEY, VALID_RECOGNITION, writeFakePhoto, type TestEnv } from './helpers/nodeAdapters.ts';

const tick = () => new Promise(resolve => setTimeout(resolve, 1));
const waitCalls = async (env: TestEnv, n: number) => { while (env.calls.length < n) await tick(); };

async function verifiedEnv(): Promise<TestEnv> {
  const env = await makeEnv();
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);
  return env;
}
async function capture(env: TestEnv, name: string): Promise<{ mealId: string; jobId: string }> {
  const r = await submitPhoto(env.deps, { clientOpId: `op-${name}`, sourceUri: await writeFakePhoto(env.srcDir, `${name}.jpg`),
    captureSource: 'camera', width: 320, height: 240 });
  assert.ok(r.jobId);
  return { mealId: r.mealId, jobId: r.jobId };
}
const consentCount = async (env: TestEnv, jobId: string) =>
  (await env.deps.db.getFirstAsync<{ n: number }>('SELECT count(*) n FROM job_cost_consents WHERE job_id=?', [jobId]))!.n;
const stateOf = async (env: TestEnv, jobId: string) =>
  (await env.deps.db.getFirstAsync<{ state: string }>('SELECT state FROM ai_jobs WHERE id=?', [jobId]))?.state;

/** A 悬挂中（已发出请求），返回释放函数。 */
async function holdA(env: TestEnv, jobId: string) {
  let release!: (status?: number) => void;
  env.setResponder(() => new Promise(resolve => {
    release = (status = 200) => resolve(status === 200 ? okCompletion(VALID_RECOGNITION) : { status, body: '{"error":{"message":"x"}}' });
  }));
  const run = runPendingJobs(env.deps, { trigger: 'manual', targetJobId: jobId });
  await waitCalls(env, 1);
  return { run, release };
}

test('R2-1 排队期间 Key 被删除：B 在轮到它时重新检查，不发送、不授权', async () => {
  const env = await verifiedEnv();
  try {
    const a = await capture(env, 'a'); const b = await capture(env, 'b');
    const held = await holdA(env, a.jobId);
    const runB = runPendingJobs(env.deps, { trigger: 'manual', targetJobId: b.jobId });
    await env.deps.keys.remove();
    held.release();
    await held.run;
    assert.equal((await runB).stopReason, 'no_key');
    assert.equal(env.calls.length, 1);
    assert.equal(await consentCount(env, b.jobId), 0);
    assert.equal(await stateOf(env, b.jobId), 'queued');
  } finally { env.cleanup(); }
});

test('R2-2 A 返回 401 使 Key 暂停：排队中的 B 不发送', async () => {
  const env = await verifiedEnv();
  try {
    const a = await capture(env, 'a'); const b = await capture(env, 'b');
    const held = await holdA(env, a.jobId);
    const runB = runPendingJobs(env.deps, { trigger: 'manual', targetJobId: b.jobId });
    held.release(401);
    assert.equal((await held.run).stopReason, 'key_paused');
    assert.equal((await runB).stopReason, 'key_paused');
    assert.ok(await getKeyPauseReason(env.deps.db));
    assert.equal(env.calls.length, 1);
    assert.equal(await consentCount(env, b.jobId), 0);
  } finally { env.cleanup(); }
});

test('R2-3 排队期间进入数据清除：B 不发送', async () => {
  const env = await verifiedEnv();
  try {
    const a = await capture(env, 'a'); const b = await capture(env, 'b');
    const held = await holdA(env, a.jobId);
    const runB = runPendingJobs(env.deps, { trigger: 'manual', targetJobId: b.jobId });
    setCleanupPending(true);
    try {
      held.release();
      await held.run.catch(() => undefined);
      assert.equal((await runB).stopReason, 'busy');
    } finally { setCleanupPending(false); }
    assert.equal(env.calls.length, 1);
    assert.equal(await consentCount(env, b.jobId), 0);
  } finally { env.cleanup(); }
});

test('R2-4 A 被自身 signal 取消（请求已发出，送达不确定）：B 仍正常发送，A 不被重发', async () => {
  const env = await verifiedEnv();
  try {
    const a = await capture(env, 'a'); const b = await capture(env, 'b');
    const controller = new AbortController();
    env.setResponder((_call, signal) => hangUntilAborted(signal));
    const runA = runPendingJobs(env.deps, { trigger: 'manual', targetJobId: a.jobId, signal: controller.signal });
    await waitCalls(env, 1);
    const runB = runPendingJobs(env.deps, { trigger: 'manual', targetJobId: b.jobId });
    controller.abort();
    await runA;
    env.setResponder(async () => okCompletion(VALID_RECOGNITION));
    assert.equal((await runB).completed, 1);
    assert.equal(env.calls.length, 2);
    const consent = await env.deps.db.getFirstAsync<{ state: string }>('SELECT state FROM job_cost_consents WHERE job_id=?', [a.jobId]);
    assert.equal(consent?.state, 'delivery_uncertain');
    for (const trigger of ['app_resume', 'network_restored']) await runPendingJobs(env.deps, { trigger });
    assert.equal(env.calls.length, 2, 'A 的送达不确定状态不被后续运行自动重发');
  } finally { env.cleanup(); }
});

test('R2-5 所有运行结束后无残留：isQueueRunActive 为 false，新任务立即可执行', async () => {
  const env = await verifiedEnv();
  try {
    const a = await capture(env, 'a'); const b = await capture(env, 'b'); const c = await capture(env, 'c');
    const settled = await Promise.allSettled([
      runPendingJobs(env.deps, { trigger: 'manual', targetJobId: a.jobId }),
      runPendingJobs(env.deps, { trigger: 'manual', targetJobId: 'missing-job' }),
      runPendingJobs(env.deps, { trigger: 'manual', targetJobId: b.jobId }),
    ]);
    assert.deepEqual(settled.map(s => s.status), ['fulfilled', 'rejected', 'fulfilled']);
    await tick();
    assert.equal(isQueueRunActive(), false);
    const started = Date.now();
    assert.equal((await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: c.jobId })).completed, 1);
    assert.ok(Date.now() - started < 1000);
  } finally { env.cleanup(); }
});

test('R2-6 同一 jobId 排队中被重复触发：合并为同一次运行，只发送一次', async () => {
  const env = await verifiedEnv();
  try {
    const a = await capture(env, 'a'); const b = await capture(env, 'b');
    const held = await holdA(env, a.jobId);
    const p1 = runPendingJobs(env.deps, { trigger: 'manual', targetJobId: b.jobId });
    const p2 = runPendingJobs(env.deps, { trigger: 'manual', targetJobId: b.jobId });
    assert.equal(p1, p2);
    env.setResponder(async () => okCompletion(VALID_RECOGNITION));
    held.release();
    await held.run;
    assert.equal((await p1).completed, 1);
    assert.equal(env.calls.length, 2);
  } finally { env.cleanup(); }
});

test('R2-7 P1-01 下游读取：带 task_description 的单照片纠正完成后，记录与仪表盘仍可正常解析', async () => {
  const env = await verifiedEnv();
  try {
    const a = await capture(env, 'a');
    await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: a.jobId });
    env.clock.t += 1000;
    await queueMealCorrection(env.deps.db, { mealId: a.mealId, jobId: 'fix', description: '这是一碗螺蛳粉', rerecognize: true,
      promptVersion: PROMPT_VERSION, now: env.clock.t, keyInstanceId: '' });
    assert.equal((await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: 'fix' })).completed, 1);
    const record = await findMealRecord(env.deps.db, a.mealId);
    assert.equal(record?.job_state, 'completed');
    assert.ok(record?.result_json);
    const dash = await loadDashboard(env.deps.db, env.clock.t, 480, '2026-10-26');
    assert.equal(dash.meals.length, 1);
    assert.ok((dash.total?.kcal ?? 0) > 0);
  } finally { env.cleanup(); }
});

test('R2-8 空说明重新识别：回退到整餐 user_description（既有行为），不会带入其他任务的纠正文字', async () => {
  const env = await verifiedEnv();
  try {
    const a = await capture(env, 'a');
    await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: a.jobId });
    env.clock.t += 1000;
    await queueMealCorrection(env.deps.db, { mealId: a.mealId, jobId: 'fix1', description: '这是一碗螺蛳粉', rerecognize: true,
      promptVersion: PROMPT_VERSION, now: env.clock.t, keyInstanceId: '' });
    await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: 'fix1' });
    await env.deps.db.runAsync('UPDATE meals SET user_description=? WHERE id=?', ['整餐旧提示', a.mealId]);
    env.clock.t += 1000;
    await queueMealCorrection(env.deps.db, { mealId: a.mealId, jobId: 'fix2', description: '', rerecognize: true,
      promptVersion: PROMPT_VERSION, now: env.clock.t, keyInstanceId: '' });
    await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: 'fix2' });
    const last = JSON.stringify(env.calls.at(-1)?.body);
    assert.ok(last.includes('整餐旧提示'));
    assert.equal(last.includes('螺蛳粉'), false);
  } finally { env.cleanup(); }
});
