/**
 * 保留策略：只回收「已删除餐食」的残留子行，正常餐食的历史一律不动。
 * 重点固定三件事：外键删除顺序、保留期与节流、以及在途任务的存在感。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { deleteMeal } from '../src/application/keyAndMaintenance.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { purgeDeletedMealRemnants, RETENTION_INTERVAL_MS } from '../src/infrastructure/persistence/retention.ts';
import { makeEnv, TEST_KEY, writeFakePhoto } from './helpers/nodeAdapters.ts';

type Env = Awaited<ReturnType<typeof makeEnv>>;
const HOUR = 60 * 60 * 1000;

async function verified(env: Env) {
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);
}

/** 拍一张、跑完识别（产生 food_items + job_request_attempts），返回 mealId */
async function capturedMeal(env: Env, name: string): Promise<string> {
  const r = await submitPhoto(env.deps, {
    clientOpId: name,
    sourceUri: await writeFakePhoto(env.srcDir, name),
    captureSource: 'camera', width: 10, height: 10,
    recognizeWithConsent: true,
  });
  return r.mealId;
}

async function countFor(env: Env, table: string, mealColumn: string, mealId: string): Promise<number> {
  const r = await env.deps.db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE ${mealColumn}=?`, [mealId]);
  return r?.n ?? 0;
}

test('已删除超过保留期的餐食：子行回收，meals 行与其它餐食都不动', async () => {
  const env = await makeEnv();
  try {
    await verified(env);
    const deletedId = await capturedMeal(env, 'deleted.jpg');
    const keptId = await capturedMeal(env, 'kept.jpg');
    await runPendingJobs(env.deps);
    // 前提：两餐都有完整的子行
    assert.equal(await countFor(env, 'ai_jobs', 'meal_id', deletedId), 1);
    assert.equal(await countFor(env, 'food_items', 'meal_id', deletedId), 1);

    await deleteMeal(env.deps, deletedId);
    const at = env.clock.t + 25 * HOUR;
    const result = await purgeDeletedMealRemnants(env.deps.db, at, { intervalMs: 0 });
    assert.deepEqual(result, { purged: 1, skipped: false });

    assert.equal(await countFor(env, 'ai_jobs', 'meal_id', deletedId), 0);
    assert.equal(await countFor(env, 'food_items', 'meal_id', deletedId), 0);
    assert.equal(await countFor(env, 'meal_photos', 'meal_id', deletedId), 0);
    const attempts = await env.deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM job_request_attempts');
    assert.equal(attempts?.n, 1, '已删除餐食的请求审计被回收，未删除那一餐的保留');

    // 删除痕迹保留（将来可支持恢复误删）
    const meal = await env.deps.db.getFirstAsync<{ deleted_at: number | null }>('SELECT deleted_at FROM meals WHERE id=?', [deletedId]);
    assert.equal(meal?.deleted_at, env.clock.t);

    // 未删除的餐食完全不受影响
    assert.equal(await countFor(env, 'ai_jobs', 'meal_id', keptId), 1);
    assert.equal(await countFor(env, 'food_items', 'meal_id', keptId), 1);
    assert.equal(await countFor(env, 'meal_photos', 'meal_id', keptId), 1);
  } finally { env.cleanup(); }
});

test('未满 24 小时的删除不动：刚删完还在看的那一餐要保持可读', async () => {
  const env = await makeEnv();
  try {
    await verified(env);
    const id = await capturedMeal(env, 'fresh.jpg');
    await runPendingJobs(env.deps);
    await deleteMeal(env.deps, id);

    const result = await purgeDeletedMealRemnants(env.deps.db, env.clock.t + HOUR, { intervalMs: 0 });
    assert.equal(result.purged, 0);
    assert.equal(await countFor(env, 'ai_jobs', 'meal_id', id), 1);
    assert.equal(await countFor(env, 'meal_photos', 'meal_id', id), 1);
  } finally { env.cleanup(); }
});

test('扫描周期内第二次调用直接跳过，不重复扫表', async () => {
  const env = await makeEnv();
  try {
    await verified(env);
    const id = await capturedMeal(env, 'throttle.jpg');
    await runPendingJobs(env.deps);
    await deleteMeal(env.deps, id);

    const at = env.clock.t + 25 * HOUR;
    assert.equal((await purgeDeletedMealRemnants(env.deps.db, at)).skipped, false);
    // 周期未到：即使有新的可回收数据也不再扫
    const again = await purgeDeletedMealRemnants(env.deps.db, at + RETENTION_INTERVAL_MS - HOUR);
    assert.deepEqual(again, { purged: 0, skipped: true });
  } finally { env.cleanup(); }
});

test('已删除餐食仍有在途任务时跳过，避免与领取/落结果打架', async () => {
  const env = await makeEnv();
  try {
    await verified(env);
    const id = await capturedMeal(env, 'inflight.jpg');
    await runPendingJobs(env.deps);
    await deleteMeal(env.deps, id);
    // 模拟删除与领取几乎同时发生：仍有一条 processing
    await env.deps.db.runAsync("UPDATE ai_jobs SET state='processing' WHERE meal_id=?", [id]);

    const result = await purgeDeletedMealRemnants(env.deps.db, env.clock.t + 25 * HOUR, { intervalMs: 0 });
    assert.equal(result.purged, 0);
    assert.equal(await countFor(env, 'ai_jobs', 'meal_id', id), 1);

    // 任务收敛后再回收就正常了
    await env.deps.db.runAsync("UPDATE ai_jobs SET state='cancelled' WHERE meal_id=?", [id]);
    assert.equal((await purgeDeletedMealRemnants(env.deps.db, env.clock.t + 26 * HOUR, { intervalMs: 0 })).purged, 1);
  } finally { env.cleanup(); }
});
