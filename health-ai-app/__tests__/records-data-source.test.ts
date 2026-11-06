/** RecordsDataSource 工厂：真实 SQLite 读取 + 错误传播。 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { createRecordsDataSource } from '../src/application/recordsData.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { computeStatisticsDate } from '../src/domain/time/statisticsDate.ts';
import { makeEnv, writeFakePhoto } from './helpers/nodeAdapters.ts';

const DAY_MS = 86_400_000;

describe('记录页数据源工厂', () => {
  test('绑定 deps 的数据库、时区与时间：按统计日读取餐食，日期标记覆盖全部历史', async () => {
    const env = await makeEnv();
    try {
      const today = computeStatisticsDate(env.clock.t, env.deps.tzOffsetMin());
      const past = computeStatisticsDate(env.clock.t - 6 * DAY_MS, env.deps.tzOffsetMin());
      const todayMeal = await submitPhoto(env.deps, {
        clientOpId: 'records-source-today', sourceUri: await writeFakePhoto(env.srcDir, 'records-source-today.jpg'),
        captureSource: 'camera', width: 10, height: 10, capturedAtUtc: env.clock.t,
      });
      const pastMeal = await submitPhoto(env.deps, {
        clientOpId: 'records-source-past', sourceUri: await writeFakePhoto(env.srcDir, 'records-source-past.jpg'),
        captureSource: 'library', width: 10, height: 10, capturedAtUtc: env.clock.t - 6 * DAY_MS,
      });

      const source = createRecordsDataSource(env.deps);
      const todayData = await source.loadDashboard(today);
      const pastData = await source.loadDashboard(past);
      assert.equal(todayData.statisticsDate, today);
      assert.deepEqual(todayData.meals.map((meal) => meal.id), [todayMeal.mealId]);
      assert.equal(pastData.statisticsDate, past);
      assert.deepEqual(pastData.meals.map((meal) => meal.id), [pastMeal.mealId]);
      assert.deepEqual([...(await source.listRecordDates(today))].sort(), [past, today].sort());
    } finally { env.cleanup(); }
  });

  test('读取失败原样向上传播，由控制器决定展示与重试', async (t) => {
    const env = await makeEnv();
    try {
      const source = createRecordsDataSource(env.deps);
      t.mock.method(env.deps.db, 'readTransaction', async () => { throw new Error('synthetic read failure'); });
      await assert.rejects(() => source.loadDashboard('2026-10-26'), /synthetic read failure/);
    } finally { env.cleanup(); }
  });
});
