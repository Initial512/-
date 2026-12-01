import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { sourceSection } from './helpers/sourceSection.ts';
import { computeMealDateEdit, MealDateEditError } from '../src/domain/time/mealDateEdit.ts';
import { computeStatisticsDate } from '../src/domain/time/statisticsDate.ts';
import { formatClock } from '../src/domain/time/display.ts';

const base = { capturedAtUtc: Date.UTC(2026, 10, 2, 4, 30, 17, 123), tzOffsetMin: 480,
  selectedDate: '2026-11-01', minDate: '2025-01-01', today: '2026-11-03', now: Date.UTC(2026, 10, 3, 4) };
for (const date of ['2026-11-01', '2026-10-31', '2025-12-31', '2026-01-01', '2026-02-28']) {
  test(`date edit crosses calendar boundaries: ${date}`, () => {
    const result = computeMealDateEdit({ ...base, selectedDate: date });
    assert.equal(result.statisticsDate, date);
    assert.equal(computeStatisticsDate(result.capturedAtUtc, 480), date);
    assert.equal(formatClock(result.capturedAtUtc, 480), '12:30');
    assert.equal(result.capturedAtUtc % 60_000, base.capturedAtUtc % 60_000);
  });
}
for (const [hour, minute] of [[1, 30], [3, 59], [4, 0]] as const) {
  test(`04:00 cutoff: ${hour}:${minute} retains chosen statistics day`, () => {
    const result = computeMealDateEdit({ ...base, capturedAtUtc: Date.UTC(2026, 10, 2, hour - 8, minute), selectedDate: '2025-12-31' });
    assert.equal(result.statisticsDate, '2025-12-31');
    const local = new Date(result.capturedAtUtc + 480 * 60_000);
    assert.equal(local.toISOString().slice(0, 10), hour < 4 ? '2026-01-01' : '2025-12-31');
    assert.equal(local.getUTCHours(), hour);
    assert.equal(local.getUTCMinutes(), minute);
  });
}
test('date edit rejects future days and dates before first use', () => {
  for (const selectedDate of ['2026-11-04', '2024-12-31']) {
    assert.throws(() => computeMealDateEdit({ ...base, selectedDate }), (e: unknown) => e instanceof MealDateEditError && e.code === 'range');
  }
});
test('today with original clock still in future is rejected without changing clock', () => {
  assert.throws(() => computeMealDateEdit({ ...base, selectedDate: base.today }),
    /这一餐原来的时间 12:30 还没到，暂时不能改到这一天/);
  assert.throws(() => computeMealDateEdit({ ...base, selectedDate: base.today, capturedAtUtc: Date.UTC(2026, 10, 1, 17, 30) }), /01:30/);
});
test('date edit supports other fixed offsets and configured day cutoff', () => {
  const result = computeMealDateEdit({ ...base, tzOffsetMin: -300, dayCutoffHour: 6,
    capturedAtUtc: Date.UTC(2026, 10, 2, 10, 59), selectedDate: '2026-10-31' });
  assert.equal(new Date(result.capturedAtUtc).toISOString(), '2026-11-01T10:59:00.000Z');
  assert.equal(computeStatisticsDate(result.capturedAtUtc, -300, 6), '2026-10-31');
});
test('invalid dates, offsets and cutoff are rejected', () => {
  for (const extra of [{ selectedDate: '2026-02-30' }, { capturedAtUtc: NaN }, { tzOffsetMin: Infinity }, { dayCutoffHour: 4.5 }]) {
    assert.throws(() => computeMealDateEdit({ ...base, ...extra }));
  }
});

test('App detail editing callbacks are local-only, refresh in place, and never authorize or enqueue jobs', () => {
  const source = readFileSync(new URL('../src/app/screens/MealRoute.tsx', import.meta.url), 'utf8');
  const callbacks = sourceSection(source, '    edit={today ? {', '    onComplete={async (slot) => {', 'MealRoute detail edit callbacks');
  assert.match(callbacks, /editing\.updateDate\(/);
  assert.match(callbacks, /editing\.updateType\(/);
  assert.match(callbacks, /editing\.readRecordView\(/);
  assert.match(callbacks, /refresh\(deps\)/);
  assert.match(callbacks, /refreshRecordsAfterMealChange\(\)/);
  assert.match(callbacks, /setDetail\(/);
  assert.doesNotMatch(callbacks, /authorizeJobs|queueMealCorrection|runQueue|runPendingJobs|pop\(|dispatch\(/);
  // 数据库更新仍走原仓储：日期保留事务，餐次保留单语句；二者都在 Application 用例内，行为测试见 meal-editing.test.tsx。
  const editing = readFileSync(new URL('../src/application/mealEditing.ts', import.meta.url), 'utf8');
  assert.match(editing, /const db = createDatabaseScope\(deps\.db\)/);
  assert.match(editing, /updateMealDate\(db/);
  assert.match(editing, /setMealType\(db/);
  assert.match(editing, /findMealRecord\(db/);
  assert.match(editing, /loadDashboardMeal\(db/);
});
