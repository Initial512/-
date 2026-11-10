import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { loadDashboard, loadDashboardMeal } from '../src/infrastructure/persistence/dashboardRepository.ts';
import { TEST_KEY, makeEnv, writeFakePhoto } from './helpers/nodeAdapters.ts';

test('详情页单餐读取与整天看板里的同一餐完全一致（含已识别的营养与未识别的餐）', async () => {
  const env = await makeEnv();
  try {
    await env.deps.keys.save(TEST_KEY);
    await env.deps.keys.markVerified(env.clock.t);
    const photo = await writeFakePhoto(env.srcDir, 'day.jpg');
    const done = await submitPhoto(env.deps, { clientOpId: 'done', sourceUri: photo, captureSource: 'camera', width: 10, height: 10, recognizeWithConsent: true });
    assert.equal((await runPendingJobs(env.deps)).completed, 1);
    env.clock.t += 60_000;
    const waiting = await submitPhoto(env.deps, { clientOpId: 'waiting', sourceUri: photo, captureSource: 'camera', width: 10, height: 10 });
    const day = await loadDashboard(env.deps.db, env.deps.now(), env.deps.tzOffsetMin());
    assert.equal(day.meals.length, 2);
    for (const id of [done.mealId, waiting.mealId]) {
      assert.deepEqual(await loadDashboardMeal(env.deps.db, day.statisticsDate, id), day.meals.find(m => m.id === id));
    }
    assert.ok(day.meals.find(m => m.id === done.mealId)?.nutrition, '已识别的那餐带营养');
    assert.equal(await loadDashboardMeal(env.deps.db, '2000-01-01', done.mealId), null);
  } finally { env.cleanup(); }
});
