/**
 * 心跳门控：hasRunnableJobs 必须与 claimNextJob 的领取条件一致。
 *
 * 回归目标：退避中（retry_wait + 未来 next_attempt_at）或没有有效授权的任务，
 * 不能唤醒整条队列——每次唤醒都会写库、读 Keystore、查原生网络，却领不到任何任务。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { PROCESSING_LEASE_MS } from '../src/domain/jobs/jobPolicy.ts';
import {
  authorizeJobs, cancelMeal, hasRunnableJobs, setKeyPauseReason,
} from '../src/infrastructure/persistence/mealRepository.ts';
import { makeEnv, TEST_KEY, writeFakePhoto } from './helpers/nodeAdapters.ts';

type Env = Awaited<ReturnType<typeof makeEnv>>;

/** 保存并验证 Key，返回当前 Key 实例 id */
async function verified(env: Env): Promise<string> {
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);
  return (await env.deps.keys.verifiedInstance())!;
}

/** 提交一张照片；agreed=true 时同时建立「首次请求」的费用授权 */
async function photo(env: Env, name: string, agreed: boolean): Promise<string> {
  const r = await submitPhoto(env.deps, {
    clientOpId: name,
    sourceUri: await writeFakePhoto(env.srcDir, name),
    captureSource: 'camera',
    width: 10,
    height: 10,
    recognizeWithConsent: agreed ? true : undefined,
  });
  return r.mealId;
}

async function jobIdOfMeal(env: Env, mealId: string): Promise<string> {
  const row = await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE meal_id=?', [mealId]);
  return row!.id;
}

test('空库没有可运行任务', async () => {
  const env = await makeEnv();
  try {
    assert.equal(await hasRunnableJobs(env.deps.db, env.clock.t), false);
  } finally { env.cleanup(); }
});

test('排队但未授权（没有 Key）的任务不唤醒队列', async () => {
  const env = await makeEnv();
  try {
    await photo(env, 'no-consent.jpg', false);
    assert.equal(await hasRunnableJobs(env.deps.db, env.clock.t), false);
  } finally { env.cleanup(); }
});

test('已授权且到期的排队任务唤醒队列', async () => {
  const env = await makeEnv();
  try {
    await verified(env);
    await photo(env, 'consented.jpg', true);
    assert.equal(await hasRunnableJobs(env.deps.db, env.clock.t), true);
  } finally { env.cleanup(); }
});

test('退避等待中的 retry_wait 不唤醒队列，到时间后重新唤醒', async () => {
  const env = await makeEnv();
  try {
    await verified(env);
    const mealId = await photo(env, 'backoff.jpg', true);
    const jobId = await jobIdOfMeal(env, mealId);
    const retryAt = env.clock.t + 25 * 60 * 1000;
    await env.deps.db.runAsync("UPDATE ai_jobs SET state='retry_wait', next_attempt_at=?, attempts=1 WHERE id=?", [retryAt, jobId]);

    assert.equal(await hasRunnableJobs(env.deps.db, env.clock.t), false);
    // 退避期内即使被强行唤醒，也不会有任何请求发出（claimNextJob 拒绝）
    await runPendingJobs(env.deps);
    assert.equal(env.calls.length, 0);
    // 到达 next_attempt_at 之后恢复可运行
    assert.equal(await hasRunnableJobs(env.deps.db, retryAt), true);
  } finally { env.cleanup(); }
});

test('额度用尽的授权不唤醒队列', async () => {
  const env = await makeEnv();
  try {
    await verified(env);
    await photo(env, 'exhausted.jpg', true);
    await env.deps.db.runAsync('UPDATE job_cost_consents SET remaining_requests=0');
    assert.equal(await hasRunnableJobs(env.deps.db, env.clock.t), false);
  } finally { env.cleanup(); }
});

test('Key 暂停时不唤醒队列', async () => {
  const env = await makeEnv();
  try {
    await verified(env);
    await photo(env, 'paused.jpg', true);
    await setKeyPauseReason(env.deps.db, 'auth');
    assert.equal(await hasRunnableJobs(env.deps.db, env.clock.t), false);
    await setKeyPauseReason(env.deps.db, null);
    assert.equal(await hasRunnableJobs(env.deps.db, env.clock.t), true);
  } finally { env.cleanup(); }
});

test('超过租约的 processing 任务仍要唤醒（需要被回收纠正状态）', async () => {
  const env = await makeEnv();
  try {
    await verified(env);
    const mealId = await photo(env, 'stale.jpg', true);
    const jobId = await jobIdOfMeal(env, mealId);
    await env.deps.db.runAsync("UPDATE ai_jobs SET state='processing', locked_at=? WHERE id=?", [env.clock.t, jobId]);
    // 仍在租约内：不是可领任务
    assert.equal(await hasRunnableJobs(env.deps.db, env.clock.t), false);
    // 超过租约：必须唤醒，交给 recoverInterruptedJobs 收敛状态
    assert.equal(await hasRunnableJobs(env.deps.db, env.clock.t + PROCESSING_LEASE_MS + 1), true);
  } finally { env.cleanup(); }
});

test('已删除餐食的任务不唤醒队列', async () => {
  const env = await makeEnv();
  try {
    const instance = await verified(env);
    const mealId = await photo(env, 'deleted.jpg', true);
    await authorizeJobs(env.deps.db, [await jobIdOfMeal(env, mealId)], instance, env.clock.t, 'manual');
    assert.equal(await hasRunnableJobs(env.deps.db, env.clock.t), true);
    await cancelMeal(env.deps.db, mealId, env.clock.t);
    assert.equal(await hasRunnableJobs(env.deps.db, env.clock.t), false);
  } finally { env.cleanup(); }
});
