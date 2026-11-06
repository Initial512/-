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

async function deletedMeals(env: Env, count: number): Promise<string[]> {
  await verified(env);
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    ids.push(await capturedMeal(env, `retention-${i}.jpg`));
  }
  await runPendingJobs(env.deps);
  for (const id of ids) {
    await deleteMeal(env.deps, id);
    env.clock.t += 1;
  }
  return ids;
}

const retainedTables = ['meals', 'meal_photos', 'food_items', 'ai_jobs', 'job_cost_consents', 'job_request_attempts'];

function snapshot(env: Env, tables = retainedTables) {
  return Promise.all(tables.map(table => env.deps.db.getAllAsync(`SELECT * FROM ${table} ORDER BY rowid`)));
}

test('每个清理周期继续推进，五餐按 2、2、1 分批回收', async () => {
  const env = await makeEnv();
  try {
    const ids = await deletedMeals(env, 5);
    const at = env.clock.t + 25 * HOUR;
    const [tombstones] = await snapshot(env, ['meals']);
    assert.equal(await countFor(env, 'ai_jobs', 'state', 'completed'), 5);
    for (const [cycle, purged, remaining] of [[0, 2, 3], [1, 2, 1], [2, 1, 0]] as const) {
      const result = await purgeDeletedMealRemnants(env.deps.db, at + cycle * RETENTION_INTERVAL_MS, { batch: 2 });
      assert.deepEqual(result, { purged, skipped: false });
      assert.deepEqual(
        await Promise.all(ids.map(id => countFor(env, 'ai_jobs', 'meal_id', id))),
        ids.map((_, index) => index < ids.length - remaining ? 0 : 1),
      );
    }
    assert.deepEqual(await snapshot(env), [tombstones, [], [], [], [], []]);
  } finally { env.cleanup(); }
});

test('历史空墓碑不占批次，只有照片元数据的餐仍可清理', async () => {
  const env = await makeEnv();
  try {
    const [oldId, laterId] = await deletedMeals(env, 2);
    // 模拟升级前已清空的墓碑，以及只剩照片元数据的已删除餐。
    for (const id of [oldId!, laterId!]) {
      await env.deps.db.runAsync('DELETE FROM food_items WHERE meal_id=?', [id]);
      await env.deps.db.runAsync('DELETE FROM ai_jobs WHERE meal_id=?', [id]);
    }
    await env.deps.db.runAsync('DELETE FROM meal_photos WHERE meal_id=?', [oldId!]);
    assert.equal(await countFor(env, 'meal_photos', 'meal_id', laterId!), 1);
    const tombstones = await snapshot(env, ['meals']);
    assert.deepEqual(await purgeDeletedMealRemnants(env.deps.db, env.clock.t + 25 * HOUR, { batch: 1 }),
      { purged: 1, skipped: false });
    assert.equal(await countFor(env, 'meal_photos', 'meal_id', laterId!), 0);
    assert.deepEqual(await snapshot(env, ['meals']), tombstones);
  } finally { env.cleanup(); }
});

test('清理完成后重跑返回零且餐食与关联数据保持原样', async () => {
  const env = await makeEnv();
  try {
    await deletedMeals(env, 1);
    const at = env.clock.t + 25 * HOUR;
    assert.deepEqual(await purgeDeletedMealRemnants(env.deps.db, at, { intervalMs: 0 }), { purged: 1, skipped: false });
    const after = await snapshot(env);
    for (const offset of [1, 2]) {
      assert.deepEqual(await purgeDeletedMealRemnants(env.deps.db, at + offset, { intervalMs: 0 }),
        { purged: 0, skipped: false });
      assert.deepEqual(await snapshot(env), after);
    }
  } finally { env.cleanup(); }
});

test('较早的在途餐保留，后续符合条件的餐可进入同一轮清理', async () => {
  const env = await makeEnv();
  try {
    const [protectedId, eligibleId] = await deletedMeals(env, 2);
    await env.deps.db.runAsync("UPDATE ai_jobs SET state='processing' WHERE meal_id=?", [protectedId!]);
    assert.deepEqual(await purgeDeletedMealRemnants(env.deps.db, env.clock.t + 25 * HOUR, { batch: 1 }),
      { purged: 1, skipped: false });
    for (const table of ['ai_jobs', 'meal_photos', 'food_items']) {
      assert.equal(await countFor(env, table, 'meal_id', protectedId!), 1);
      assert.equal(await countFor(env, table, 'meal_id', eligibleId!), 0);
    }
  } finally { env.cleanup(); }
});

test('保留期限前一毫秒仍保留，到期即可清理', async () => {
  const env = await makeEnv();
  try {
    const deletedAt = env.clock.t;
    const [id] = await deletedMeals(env, 1);
    const at = deletedAt + 24 * HOUR;
    assert.equal((await purgeDeletedMealRemnants(env.deps.db, at - 1, { intervalMs: 0 })).purged, 0);
    assert.equal(await countFor(env, 'meal_photos', 'meal_id', id!), 1);
    assert.equal((await purgeDeletedMealRemnants(env.deps.db, at, { intervalMs: 0 })).purged, 1);
    assert.equal(await countFor(env, 'meal_photos', 'meal_id', id!), 0);
  } finally { env.cleanup(); }
});

test('第二餐删除失败时回滚整批及节流状态，移除故障后可立即重试', async () => {
  const env = await makeEnv();
  try {
    const [, secondId] = await deletedMeals(env, 2);
    await env.deps.db.runAsync("INSERT INTO app_settings(key, value) VALUES ('retention_test_failure_meal', ?)", [secondId!]);
    await env.deps.db.execAsync(`
      CREATE TEMP TRIGGER retention_test_failure BEFORE DELETE ON meal_photos
      WHEN OLD.meal_id = (SELECT value FROM app_settings WHERE key='retention_test_failure_meal')
      BEGIN SELECT RAISE(ABORT, 'injected retention delete failure'); END;
    `);
    const tables = [...retainedTables, 'app_settings'];
    const before = await snapshot(env, tables);
    const at = env.clock.t + 25 * HOUR;
    await assert.rejects(purgeDeletedMealRemnants(env.deps.db, at, { batch: 2 }), /injected retention delete failure/);
    assert.deepEqual(await snapshot(env, tables), before);
    await env.deps.db.execAsync('DROP TRIGGER retention_test_failure');
    assert.deepEqual(await purgeDeletedMealRemnants(env.deps.db, at, { batch: 2 }), { purged: 2, skipped: false });
    assert.deepEqual(await snapshot(env), [before[0], [], [], [], [], []]);
    assert.deepEqual(await env.deps.db.getAllAsync('PRAGMA foreign_key_check'), []);
  } finally { env.cleanup(); }
});
