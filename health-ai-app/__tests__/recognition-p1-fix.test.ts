/**
 * 0.3.15 第一轮核心识别修复回归：P1-01（单照片纠正说明）、P1-02（并发定向任务）、
 * 追加照片不去重 + 任务级幂等、无授权弹窗。所有 AI 请求均为 Mock fetch。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { appendMealPhoto } from '../src/application/appendMealPhoto.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { completeJob, queueMealCorrection } from '../src/infrastructure/persistence/mealRepository.ts';
import { listMealPhotos } from '../src/infrastructure/persistence/appendPhotoRepository.ts';
import { PROMPT_VERSION } from '../src/infrastructure/deepseek/config.ts';
import { makeEnv, okCompletion, TEST_KEY, VALID_RECOGNITION, writeFakePhoto, type TestEnv } from './helpers/nodeAdapters.ts';

const recognitionOf = (name: string, kcal = 195) => {
  const value = JSON.parse(VALID_RECOGNITION) as { food_items: Record<string, unknown>[] };
  value.food_items[0] = { ...value.food_items[0], display_name: name, kcal };
  return JSON.stringify(value);
};
const bodyText = (env: TestEnv, index: number) => JSON.stringify(env.calls[index]?.body ?? null);
const tick = () => new Promise(resolve => setTimeout(resolve, 1));

async function verifiedEnv(): Promise<TestEnv> {
  const env = await makeEnv();
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);
  return env;
}

/** 与生产 UI 相同：保存照片（不预先授权），随后以 targetJobId 定向启动。 */
async function capture(env: TestEnv, name: string): Promise<{ mealId: string; jobId: string }> {
  const r = await submitPhoto(env.deps, {
    clientOpId: `op-${name}`, sourceUri: await writeFakePhoto(env.srcDir, `${name}.jpg`),
    captureSource: 'camera', width: 320, height: 240,
  });
  assert.ok(r.mealId && r.jobId);
  return { mealId: r.mealId, jobId: r.jobId };
}

/** 与 MealRoute.start 相同：rerecognize=true、keyInstanceId=''，由定向运行在发送前授权。 */
async function correct(env: TestEnv, mealId: string, jobId: string, description: string, targetPhotoId?: string) {
  env.clock.t += 1000;
  await queueMealCorrection(env.deps.db, { mealId, jobId, description, targetPhotoId, rerecognize: true,
    promptVersion: PROMPT_VERSION, now: env.clock.t, keyInstanceId: '' });
  return runPendingJobs(env.deps, { trigger: 'manual', targetJobId: jobId });
}

async function activeFoods(env: TestEnv, mealId: string) {
  return env.deps.db.getAllAsync<{ display_name: string; kcal_est: number; intake_ratio: number }>(
    `SELECT f.display_name,f.kcal_est,f.intake_ratio FROM food_items f JOIN meals m ON m.id=f.meal_id
      WHERE f.meal_id=? AND f.meal_revision=m.revision AND f.status='active' ORDER BY f.display_name,f.id`, [mealId]);
}

async function jobState(env: TestEnv, jobId: string) {
  return (await env.deps.db.getFirstAsync<{ state: string }>('SELECT state FROM ai_jobs WHERE id=?', [jobId]))?.state;
}

// —— P1-01 ——

test('P1-01 单照片纠正：说明「这是一碗螺蛳粉」完整进入请求体，并保存在任务上', async () => {
  const env = await verifiedEnv();
  try {
    const { mealId, jobId } = await capture(env, 'single');
    assert.equal((await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: jobId })).completed, 1);
    const run = await correct(env, mealId, 'fix-1', '这是一碗螺蛳粉');
    assert.equal(run.completed, 1);
    assert.equal(env.calls.length, 2);
    assert.ok(bodyText(env, 1).includes('用户补充线索：这是一碗螺蛳粉'));
    const job = await env.deps.db.getFirstAsync<{ result_json: string }>('SELECT result_json FROM ai_jobs WHERE id=?', ['fix-1']);
    assert.equal(JSON.parse(job!.result_json).task_description, '这是一碗螺蛳粉');
  } finally { env.cleanup(); }
});

test('P1-01 空说明仍可正常重新识别，且不拼接补充线索', async () => {
  const env = await verifiedEnv();
  try {
    const { mealId, jobId } = await capture(env, 'empty');
    await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: jobId });
    assert.equal((await correct(env, mealId, 'fix-empty', '   ')).completed, 1);
    assert.equal(env.calls.length, 2);
    assert.equal(bodyText(env, 1).includes('用户补充线索'), false);
  } finally { env.cleanup(); }
});

test('P1-01 连续两次纠正各用各的说明，不混用旧说明', async () => {
  const env = await verifiedEnv();
  try {
    const { mealId, jobId } = await capture(env, 'twice');
    await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: jobId });
    await correct(env, mealId, 'fix-a', '这是一碗螺蛳粉');
    await correct(env, mealId, 'fix-b', '这是一碗牛肉面');
    await correct(env, mealId, 'fix-c', '');
    assert.equal(env.calls.length, 4);
    assert.ok(bodyText(env, 1).includes('这是一碗螺蛳粉'));
    assert.ok(bodyText(env, 2).includes('这是一碗牛肉面'));
    assert.equal(bodyText(env, 2).includes('螺蛳粉'), false);
    assert.equal(bodyText(env, 3).includes('螺蛳粉') || bodyText(env, 3).includes('牛肉面'), false);
  } finally { env.cleanup(); }
});

test('P1-01 纠正请求失败：保留原营养结果与摄入比例，且不自动再发', async () => {
  const env = await verifiedEnv();
  try {
    const { mealId, jobId } = await capture(env, 'fail');
    await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: jobId });
    await env.deps.db.runAsync("UPDATE food_items SET intake_ratio=0.5 WHERE meal_id=? AND status='active'", [mealId]);
    const before = await activeFoods(env, mealId);
    const revision = (await env.deps.db.getFirstAsync<{ revision: number }>('SELECT revision FROM meals WHERE id=?', [mealId]))!.revision;
    env.setResponder(async () => ({ status: 500, body: '{"error":{"message":"server"}}' }));
    const run = await correct(env, mealId, 'fix-fail', '这是一碗螺蛳粉');
    assert.equal(run.failed, 1);
    assert.equal(env.calls.length, 2, '失败不追加付费请求');
    assert.deepEqual(await activeFoods(env, mealId), before);
    assert.equal((await env.deps.db.getFirstAsync<{ revision: number }>('SELECT revision FROM meals WHERE id=?', [mealId]))!.revision, revision);
    await runPendingJobs(env.deps, { trigger: 'app_resume', localOnly: true });
    await runPendingJobs(env.deps, { trigger: 'network_restored' });
    assert.equal(env.calls.length, 2);
  } finally { env.cleanup(); }
});

test('P1-01 多照片纠正：说明只随所选照片发送（无回归）', async () => {
  const env = await verifiedEnv();
  try {
    const { mealId, jobId } = await capture(env, 'multi');
    await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: jobId });
    const added = await appendMealPhoto(env.deps, { clientOpId: 'multi-append', sourceUri: await writeFakePhoto(env.srcDir, 'multi-2.jpg'),
      captureSource: 'camera', width: 320, height: 240, mealId });
    await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: added.jobId });
    const photos = await listMealPhotos(env.deps.db, mealId);
    assert.equal(photos.length, 2);
    const run = await correct(env, mealId, 'fix-multi', '第二张是鸡蛋', photos[1]!.id);
    assert.equal(run.completed, 1);
    assert.equal(env.calls.length, 3);
    assert.ok(bodyText(env, 2).includes('用户补充线索：第二张是鸡蛋'));
  } finally { env.cleanup(); }
});

test('P1-01 同一纠正任务重复触发只发送一次', async () => {
  const env = await verifiedEnv();
  try {
    const { mealId, jobId } = await capture(env, 'dup-fix');
    await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: jobId });
    env.clock.t += 1000;
    await queueMealCorrection(env.deps.db, { mealId, jobId: 'fix-dup', description: '这是一碗螺蛳粉', rerecognize: true,
      promptVersion: PROMPT_VERSION, now: env.clock.t, keyInstanceId: '' });
    const [a, b] = await Promise.all([
      runPendingJobs(env.deps, { trigger: 'manual', targetJobId: 'fix-dup' }),
      runPendingJobs(env.deps, { trigger: 'manual', targetJobId: 'fix-dup' }),
    ]);
    assert.equal(a, b);
    await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: 'fix-dup' });
    assert.equal(env.calls.length, 2);
  } finally { env.cleanup(); }
});

// —— P1-02 ——

test('P1-02 A 正在识别时提交 B：A/B 各发送一次，均完成', async () => {
  const env = await verifiedEnv();
  try {
    const a = await capture(env, 'a');
    let release!: () => void;
    env.setResponder(() => new Promise(resolve => { release = () => resolve(okCompletion(recognitionOf('米饭'))); }));
    const runA = runPendingJobs(env.deps, { trigger: 'manual', targetJobId: a.jobId });
    while (!env.calls.length) await tick();
    const b = await capture(env, 'b');
    const runB = runPendingJobs(env.deps, { trigger: 'manual', targetJobId: b.jobId });
    assert.notEqual(runA, runB, 'B 不得复用 A 的 Promise');
    env.setResponder(async () => okCompletion(recognitionOf('面条', 300)));
    release();
    assert.equal((await runA).completed, 1);
    assert.equal((await runB).completed, 1);
    assert.equal(env.calls.length, 2);
    assert.equal(await jobState(env, a.jobId), 'completed');
    assert.equal(await jobState(env, b.jobId), 'completed');
    // 不同餐食不串写
    assert.deepEqual((await activeFoods(env, a.mealId)).map(f => f.display_name), ['米饭']);
    assert.deepEqual((await activeFoods(env, b.mealId)).map(f => f.display_name), ['面条']);
  } finally { env.cleanup(); }
});

test('P1-02 快速连续提交三张照片：三个任务按顺序各发送一次', async () => {
  const env = await verifiedEnv();
  try {
    const shots = [await capture(env, 'r1'), await capture(env, 'r2'), await capture(env, 'r3')];
    let n = 0;
    env.setResponder(async () => okCompletion(recognitionOf(['米饭', '面条', '鸡蛋'][n++]!)));
    const runs = shots.map(s => runPendingJobs(env.deps, { trigger: 'manual', targetJobId: s.jobId }));
    const results = await Promise.all(runs);
    assert.deepEqual(results.map(r => r.completed), [1, 1, 1]);
    assert.equal(env.calls.length, 3);
    for (const [i, s] of shots.entries()) {
      assert.equal(await jobState(env, s.jobId), 'completed');
      assert.deepEqual((await activeFoods(env, s.mealId)).map(f => f.display_name), [['米饭', '面条', '鸡蛋'][i]]);
    }
  } finally { env.cleanup(); }
});

test('P1-02 A 失败不阻塞 B', async () => {
  const env = await verifiedEnv();
  try {
    const a = await capture(env, 'fa');
    const b = await capture(env, 'fb');
    let n = 0;
    env.setResponder(async () => n++ === 0 ? { status: 500, body: '{"error":{"message":"server"}}' } : okCompletion(VALID_RECOGNITION));
    const [ra, rb] = await Promise.all([
      runPendingJobs(env.deps, { trigger: 'manual', targetJobId: a.jobId }),
      runPendingJobs(env.deps, { trigger: 'manual', targetJobId: b.jobId }),
    ]);
    assert.equal(ra.failed, 1);
    assert.equal(rb.completed, 1);
    assert.equal(env.calls.length, 2, 'A 失败后不自动重试');
    assert.equal(await jobState(env, a.jobId), 'failed_final');
  } finally { env.cleanup(); }
});

test('P1-02 失败后立即主动重试同一 jobId：真正执行一次，而不是拿到已结束的旧结果', async () => {
  const env = await verifiedEnv();
  try {
    const a = await capture(env, 'retry-now');
    env.setResponder(async () => ({ status: 500, body: '{"error":{"message":"server"}}' }));
    assert.equal((await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: a.jobId })).failed, 1);
    env.setResponder(async () => okCompletion(VALID_RECOGNITION));
    assert.equal((await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: a.jobId })).completed, 1);
    assert.equal(env.calls.length, 2);
  } finally { env.cleanup(); }
});

test('P1-02 A 的授权/运行抛错也不阻塞 B', async () => {
  const env = await verifiedEnv();
  try {
    const b = await capture(env, 'after-throw');
    const bad = runPendingJobs(env.deps, { trigger: 'manual', targetJobId: 'no-such-job' });
    const good = runPendingJobs(env.deps, { trigger: 'manual', targetJobId: b.jobId });
    await assert.rejects(bad);
    assert.equal((await good).completed, 1);
    assert.equal(env.calls.length, 1);
  } finally { env.cleanup(); }
});

test('P1-02 进程中断后：未启动的任务仍在 SQLite，自动触发不发送，用户主动启动后只发一次', async () => {
  const env = await verifiedEnv();
  try {
    const b = await capture(env, 'killed'); // 排队中进程被杀：任务已保存但从未授权
    for (const trigger of ['app_start', 'app_resume', 'network_restored', 'due_check']) {
      await runPendingJobs(env.deps, { trigger, localOnly: true });
    }
    await runPendingJobs(env.deps, { trigger: 'app_start' });
    assert.equal(env.calls.length, 0, '不得擅自扩大后台发送权限');
    assert.equal(await jobState(env, b.jobId), 'queued', '任务未丢失');
    assert.equal((await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: b.jobId })).completed, 1);
    assert.equal(env.calls.length, 1);
  } finally { env.cleanup(); }
});

test('P1-02 送达不确定：重启/网络恢复都不自动重发', async () => {
  const env = await verifiedEnv();
  try {
    const a = await capture(env, 'uncertain');
    env.setResponder(async () => { throw new TypeError('Network request failed'); });
    await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: a.jobId });
    const consent = await env.deps.db.getFirstAsync<{ state: string }>('SELECT state FROM job_cost_consents WHERE job_id=?', [a.jobId]);
    assert.equal(consent?.state, 'delivery_uncertain');
    env.setResponder(async () => okCompletion(VALID_RECOGNITION));
    for (const trigger of ['app_start', 'app_resume', 'network_restored']) {
      await runPendingJobs(env.deps, { trigger, localOnly: true });
      await runPendingJobs(env.deps, { trigger });
    }
    assert.equal(env.calls.length, 1);
  } finally { env.cleanup(); }
});

test('P1-02 未配置有效 Key：定向与并发触发都不发送请求，照片保留', async () => {
  const env = await makeEnv();
  try {
    const a = await capture(env, 'nokey-a');
    const b = await capture(env, 'nokey-b');
    const [ra, rb] = await Promise.all([
      runPendingJobs(env.deps, { trigger: 'manual', targetJobId: a.jobId }),
      runPendingJobs(env.deps, { trigger: 'manual', targetJobId: b.jobId }),
    ]);
    assert.equal(ra.stopReason, 'no_key');
    assert.equal(rb.stopReason, 'no_key');
    assert.equal(env.calls.length, 0);
    assert.equal((await env.deps.db.getFirstAsync<{ n: number }>('SELECT count(*) n FROM job_cost_consents'))?.n, 0);
    assert.equal(await jobState(env, a.jobId), 'queued');
  } finally { env.cleanup(); }
});

test('P1-02 排队期间被取消的任务不授权、不发送', async () => {
  const env = await verifiedEnv();
  try {
    const a = await capture(env, 'c-a');
    const b = await capture(env, 'c-b');
    let release!: () => void;
    env.setResponder(() => new Promise(resolve => { release = () => resolve(okCompletion(VALID_RECOGNITION)); }));
    const runA = runPendingJobs(env.deps, { trigger: 'manual', targetJobId: a.jobId });
    while (!env.calls.length) await tick();
    const controller = new AbortController();
    const runB = runPendingJobs(env.deps, { trigger: 'manual', targetJobId: b.jobId, signal: controller.signal });
    controller.abort();
    release();
    await runA;
    assert.equal((await runB).stopReason, 'cancelled');
    assert.equal(env.calls.length, 1);
    assert.equal((await env.deps.db.getFirstAsync<{ n: number }>('SELECT count(*) n FROM job_cost_consents WHERE job_id=?', [b.jobId]))?.n, 0);
  } finally { env.cleanup(); }
});

// —— 追加照片：不去重 + 任务级幂等 ——

test('追加照片：同名食物不去重，两次追加都自动计入；保留原食物与摄入比例', async () => {
  const env = await verifiedEnv();
  try {
    const { mealId, jobId } = await capture(env, 'base');
    await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: jobId });
    await env.deps.db.runAsync("UPDATE food_items SET intake_ratio=0.5 WHERE meal_id=? AND status='active'", [mealId]);
    for (const n of [1, 2]) {
      const added = await appendMealPhoto(env.deps, { clientOpId: `same-${n}`, sourceUri: await writeFakePhoto(env.srcDir, `same-${n}.jpg`),
        captureSource: 'camera', width: 320, height: 240, mealId });
      assert.equal((await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: added.jobId })).completed, 1);
    }
    const foods = await activeFoods(env, mealId);
    assert.equal(foods.length, 3, '同一盘菜换角度追加也允许重复计入');
    assert.ok(foods.every(f => f.display_name === '米饭'));
    assert.deepEqual(foods.map(f => f.intake_ratio).sort(), [0.5, 1, 1]);
    assert.equal(env.calls.length, 3, '不发起额外的 AI 去重请求');
  } finally { env.cleanup(); }
});

test('任务级幂等：同一追加任务重复触发/重复提交只入账一次', async () => {
  const env = await verifiedEnv();
  try {
    const { mealId, jobId } = await capture(env, 'idem');
    await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: jobId });
    const added = await appendMealPhoto(env.deps, { clientOpId: 'idem-append', sourceUri: await writeFakePhoto(env.srcDir, 'idem-2.jpg'),
      captureSource: 'camera', width: 320, height: 240, mealId });
    await Promise.all([1, 2, 3].map(() => runPendingJobs(env.deps, { trigger: 'manual', targetJobId: added.jobId })));
    await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: added.jobId });
    const after = await activeFoods(env, mealId);
    assert.equal(after.length, 2);
    assert.equal(env.calls.length, 2);
    // 同一任务的完成事务重放：不再入账
    const replay = await completeJob(env.deps.db, { jobId: added.jobId, now: ++env.clock.t, httpStatus: 200, model: 'm', finishReason: 'stop',
      promptTokens: null, completionTokens: null, totalTokens: null, latencyMs: 1, resultJson: VALID_RECOGNITION, autoApply: true });
    assert.equal(replay, 'discarded');
    assert.deepEqual(await activeFoods(env, mealId), after);
  } finally { env.cleanup(); }
});

// —— 无逐次授权弹窗 ——

test('生产源码不再包含逐次「确认费用并识别」弹窗或旧追加识别页', () => {
  const root = fileURLToPath(new URL('../src/', import.meta.url));
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(name)) files.push(p);
    }
  };
  walk(root);
  for (const file of files) {
    const text = readFileSync(file, 'utf8').split('\n').filter(line => !/^\s*(\*|\/\/|\/\*)/.test(line)).join('\n');
    assert.equal(/确认费用并识别|AppendRecognitionScreen|useRecognitionConsent|最多自动重试/.test(text), false, file);
  }
});
