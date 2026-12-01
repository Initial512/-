import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { resolveHomeDate } from '../src/features/dashboard/homeDate.ts';
import { computeStatisticsDate } from '../src/domain/time/statisticsDate.ts';
import { loadLocalSnapshot } from '../src/application/homeSnapshot.ts';
import { createMealWithPhotoAndJob } from '../src/infrastructure/persistence/mealRepository.ts';
import { makeEnv } from './helpers/nodeAdapters.ts';

test('home follows today across 04:00 while explicit past choices stay fixed', () => {
  const before = computeStatisticsDate(Date.UTC(2026, 10, 2, 19, 59), 480);
  const after = computeStatisticsDate(Date.UTC(2026, 10, 2, 20), 480);
  assert.equal(before, '2026-11-02');
  assert.equal(after, '2026-11-03');
  assert.equal(resolveHomeDate(null, before), before);
  assert.equal(resolveHomeDate(null, after), after);
  assert.equal(resolveHomeDate('2026-11-01', after), '2026-11-01');
  assert.equal(resolveHomeDate('2026-11-04', after), after, 'clock reversal cannot select a future date');
});

test('snapshot repeatedly loads the requested day and supplies all historical calendar markers', async () => {
  const env = await makeEnv();
  try {
    const today = computeStatisticsDate(env.deps.now(), env.deps.tzOffsetMin());
    for (const date of ['2021-01-01', today]) {
      await createMealWithPhotoAndJob(env.deps.db, {
        clientOpId: date, mealId: date, photoId: `p-${date}`, jobId: `j-${date}`,
        relativePath: `photos/${date}.jpg`, sha256: 'a'.repeat(64), byteSize: 10, width: 10, height: 10,
        captureSource: 'camera', capturedAtUtc: env.deps.now(), tzOffsetMin: 480,
        statisticsDate: date, promptVersion: 'test', now: env.deps.now(),
      });
    }
    for (let i = 0; i < 2; i++) {
      const { value, retry } = await loadLocalSnapshot(env.deps, false, '2021-01-01');
      assert.equal(retry, false);
      assert.equal(value.dashboard.status, 'fulfilled');
      if (value.dashboard.status === 'fulfilled') {
        assert.equal(value.dashboard.value.statisticsDate, '2021-01-01');
        assert.deepEqual(value.dashboard.value.meals.map(m => m.id), ['2021-01-01']);
      }
      assert.deepEqual(value.recordDates, { status: 'fulfilled', value: ['2021-01-01', today] });
    }
    const { value } = await loadLocalSnapshot(env.deps, false);
    assert.equal(value.dashboard.status === 'fulfilled' && value.dashboard.value.statisticsDate, today);
    assert.equal(env.calls.length, 0);
  } finally { await env.cleanup(); }
});

test('App keeps date selection through the shared refresh path and reuses the normal picker', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  const snapshot = readFileSync(new URL('../src/app/useLocalSnapshot.ts', import.meta.url), 'utf8');
  const lifecycle = readFileSync(new URL('../src/app/useAppLifecycle.ts', import.meta.url), 'utf8');
  assert.match(snapshot, /forDate: resolveHomeDate\(homeDateRef.current, currentDay\)/);
  assert.match(snapshot, /loadLocalSnapshot\(d, isInternalBuild\(\), forDate, includePicker, includeKey\)/);
  // 心跳（识别中 2s）不读 Key 状态：每次读取是 5 次 Keystore 解密，运行期间它不会变。
  assert.match(lifecycle, /void refresh\(deps, false, false\)/);
  assert.match(snapshot, /homeDateRef.current = selected/);
  assert.match(snapshot, /setHomeDate\(selected\)/);
  assert.match(snapshot, /if \(date > currentDay\) return/);
  assert.match(app, /if \(deps && route\.name === 'home' && previousRoute\.current !== 'home'\) void refresh\(deps\)/);
  assert.match(app, /previousRoute\.current = route\.name/);
  const calendar = readFileSync(new URL('../src/app/overlays/HomeCalendar.tsx', import.meta.url), 'utf8');
  const router = readFileSync(new URL('../src/app/screens/AppRouter.tsx', import.meta.url), 'utf8');
  assert.match(calendar, /const recordDatesSet = useMemo\(\(\) => new Set\(homeRecordDates\), \[homeRecordDates\]\)/);
  assert.match(calendar, /today \? <DatePickerSheet visible=\{homeCalendar\}[\s\S]*?recordDates=\{recordDatesSet\}[\s\S]*?onPick=\{selectHomeDate\}/);
  assert.doesNotMatch(calendar, /\bminDate\b/);
  assert.match(router, /onSelectDate=\{selectHomeDate\} onOpenCalendar=/);
});

// The daily repository total remains authoritative for history as well as today.
test('home remaining calories use the repository daily balance', () => {
  const home = readFileSync(new URL('../src/features/dashboard/MoonlightHome.tsx', import.meta.url), 'utf8');
  assert.match(home, /Math.abs\(data.remaining\)/);
  assert.match(home, /day === homeDate && s.selectedDay/);
});
