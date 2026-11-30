import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { BACKFILL_TIMES, backfillCapturedAt, clampBackfillDate, earliestUseDate, retakePlacement, type BackfillSlot } from '../src/features/records/albumBackfill.ts';
import { mealPeriod, periodOf } from '../src/domain/meals/period.ts';
import { formatClock } from '../src/domain/time/display.ts';
import { computeStatisticsDate } from '../src/domain/time/statisticsDate.ts';
import { createRecordsDataSource } from '../src/application/recordsData.ts';
import { RecordsDataController } from '../src/features/records/recordsDataController.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { makeEnv, writeFakePhoto } from './helpers/nodeAdapters.ts';

for (const slot of Object.keys(BACKFILL_TIMES) as BackfillSlot[]) {
  test(`${slot}: representative local time preserves slot and past statistics day across offsets`, () => {
    for (const offset of [480, -420, 330, 840, -720]) {
      const at = backfillCapturedAt('2024-02-29', slot, offset);
      const clock = formatClock(at, offset);
      assert.equal(clock, BACKFILL_TIMES[slot]);
      assert.equal(mealPeriod(clock), slot);
      assert.equal(computeStatisticsDate(at, offset), '2024-02-29');
    }
  });
}

test('picker clamps future and pre-use dates, with no fixed history cap', () => {
  const min = earliestUseDate(['2026-10-25', '2021-01-01'], '2026-10-26');
  assert.equal(min, '2021-01-01');
  assert.equal(earliestUseDate([], '2026-10-26'), '2026-10-26');
  assert.equal(clampBackfillDate('2026-10-27', min, '2026-10-26'), '2026-10-26');
  assert.equal(clampBackfillDate('2020-01-01', min, '2026-10-26'), min);
  assert.equal(clampBackfillDate('2022-02-01', min, '2026-10-26'), '2022-02-01');
});

test('submitPhoto persists the selected past day and local meal slot before recognition', async () => {
  const env = await makeEnv();
  try {
    const at = backfillCapturedAt('2024-02-29', '晚餐', env.deps.tzOffsetMin());
    const result = await submitPhoto(env.deps, { clientOpId: 'backfill', sourceUri: await writeFakePhoto(env.srcDir, 'backfill.jpg'),
      captureSource: 'library', width: null, height: null, capturedAtUtc: at });
    const row = await env.deps.db.getFirstAsync<{ captured_at_utc: number; statistics_date: string }>('SELECT captured_at_utc, statistics_date FROM meals WHERE id = ?', [result.mealId]);
    assert.equal(row?.captured_at_utc, at);
    assert.equal(row?.statistics_date, '2024-02-29');
    assert.equal(env.calls.length, 0);
    const controller = new RecordsDataController(createRecordsDataSource(env.deps));
    await controller.setContext({ enabled: true, date: '2026-10-26', today: '2026-10-26' });
    assert.deepEqual(controller.getSnapshot().dates, ['2024-02-29'], 'records includes meals older than 400 days');
    controller.dispose();
  } finally { await env.cleanup(); }
});

for (const [offset, slot, expectedUtc] of [
  [480, '晚餐', Date.UTC(2026, 9, 26, 10, 30)],
  [840, '早餐', Date.UTC(2026, 9, 25, 18)],
  [-720, '晚餐', Date.UTC(2026, 9, 27, 6, 30)],
] as const) {
  test(`submitPhoto rejects a future backfill before persisting anything (UTC offset ${offset})`, async () => {
    const env = await makeEnv();
    try {
      const day = '2026-10-26';
      const capturedAtUtc = backfillCapturedAt(day, slot, offset);
      assert.equal(capturedAtUtc, expectedUtc);
      env.clock.t = capturedAtUtc - 1;
      const input = {
        clientOpId: 'backfill-boundary', sourceUri: await writeFakePhoto(env.srcDir, 'boundary.jpg'),
        captureSource: 'library' as const, width: null, height: null, capturedAtUtc, captureTzOffsetMin: offset,
      };
      const previousFiles = await readdir(env.root);
      await assert.rejects(submitPhoto(env.deps, input), { code: 'future_time' });
      assert.deepEqual(await readdir(env.root), previousFiles);
      for (const table of ['meals', 'meal_photos', 'ai_jobs']) {
        assert.equal((await env.deps.db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) n FROM ${table}`))?.n, 0);
      }

      env.clock.t = capturedAtUtc;
      assert.equal((await submitPhoto(env.deps, input)).created, true);
      const meal = await env.deps.db.getFirstAsync<{ captured_at_utc: number; statistics_date: string }>(
        'SELECT captured_at_utc, statistics_date FROM meals');
      assert.equal(meal?.captured_at_utc, expectedUtc);
      assert.equal(meal?.statistics_date, day);
    } finally { env.cleanup(); }
  });
}

test('retake placement keeps the replaced record statistics day and slot', () => {
  const at = backfillCapturedAt('2026-10-20', '晚餐', 480);
  // 同一时区：直接沿用原时刻；时刻本身就能推出餐次时不额外写 meal_type。
  assert.deepEqual(retakePlacement({ captured_at_utc: at, local_tz_offset_min: 480, statistics_date: '2026-10-20', meal_type: null }, 480), { capturedAtUtc: at, mealType: null });
  // 手动改过餐次：时刻不变，餐次通过 setMealType 沿用。
  assert.deepEqual(retakePlacement({ captured_at_utc: at, local_tz_offset_min: 480, statistics_date: '2026-10-20', meal_type: '加餐' }, 480), { capturedAtUtc: at, mealType: '加餐' });
  // 时区变化后原时刻会落到别的统计日：改用补记代表时间，统计日与餐次仍与原记录一致。
  const late = backfillCapturedAt('2026-10-20', '晚餐', 480) + 5 * 3600_000; // 本地 23:30
  for (const offset of [-420, 840]) {
    const placed = retakePlacement({ captured_at_utc: late, local_tz_offset_min: 480, statistics_date: '2026-10-20', meal_type: null }, offset);
    assert.equal(computeStatisticsDate(placed.capturedAtUtc, offset), '2026-10-20');
    assert.equal(periodOf(placed.mealType, formatClock(placed.capturedAtUtc, offset)), '加餐');
  }
});
