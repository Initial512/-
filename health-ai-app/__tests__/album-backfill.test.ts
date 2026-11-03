import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BACKFILL_TIMES, backfillCapturedAt, clampBackfillDate, earliestUseDate, type BackfillSlot } from '../src/features/records/albumBackfill.ts';
import { mealPeriod } from '../src/features/records/recordsModel.ts';
import { formatClock } from '../src/domain/time/display.ts';
import { computeStatisticsDate } from '../src/domain/time/statisticsDate.ts';
import { createRecordsDataController } from '../src/features/records/recordsDataController.ts';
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
    const controller = createRecordsDataController(env.deps);
    await controller.setContext({ enabled: true, date: '2026-10-26', today: '2026-10-26' });
    assert.deepEqual(controller.getSnapshot().dates, ['2024-02-29'], 'records includes meals older than 400 days');
    controller.dispose();
  } finally { await env.cleanup(); }
});
