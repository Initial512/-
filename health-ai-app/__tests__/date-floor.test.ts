import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { clampBackfillDate, selectableMinDate } from '../src/features/records/albumBackfill.ts';
import { clearAllData } from '../src/application/clearData.ts';
import { loadLocalSnapshot } from '../src/application/homeSnapshot.ts';
import { loadDateFloorSources, saveHealthProfile } from '../src/infrastructure/persistence/healthRepository.ts';
import { computeStatisticsDate } from '../src/domain/time/statisticsDate.ts';
import { makeEnv } from './helpers/nodeAdapters.ts';

const today = '2026-11-04';
const tz = 480;
// 2026-10-01 10:00 东八区；2026-10-20 03:00 东八区（04:00 日界前，算 10-19）。
const oct1 = Date.UTC(2026, 9, 1, 2);
const oct20Early = Date.UTC(2026, 9, 19, 19);

test('earlier plan time wins over records and the 7-day floor', () => {
  assert.equal(selectableMinDate({ sourceTimestamps: [oct1], recordDates: ['2026-10-25'], today, tzOffsetMin: tz }), '2026-10-01');
});

test('sources use the local statistics day (04:00 cutoff)', () => {
  assert.equal(computeStatisticsDate(oct20Early, tz), '2026-10-19');
  assert.equal(selectableMinDate({ sourceTimestamps: [oct20Early], recordDates: [], today, tzOffsetMin: tz }), '2026-10-19');
});

test('earliest record wins when it is older than plan / profile times', () => {
  assert.equal(selectableMinDate({ sourceTimestamps: [oct1], recordDates: ['2025-12-31', '2026-11-01'], today, tzOffsetMin: tz }), '2025-12-31');
});

test('no plan, profile or record leaves only the 7-day floor (today is day 0)', () => {
  assert.equal(selectableMinDate({ sourceTimestamps: [], recordDates: [], today, tzOffsetMin: tz }), '2026-10-28');
});

test('7-day floor wins when every source is more recent; NULL / invalid sources are ignored', () => {
  const nov3 = Date.UTC(2026, 10, 3, 4);
  assert.equal(selectableMinDate({ sourceTimestamps: [null, undefined, Number.NaN, nov3], recordDates: ['2026-11-04'], today, tzOffsetMin: tz }), '2026-10-28');
});

test('future dates are always clamped back to today', () => {
  const min = selectableMinDate({ sourceTimestamps: [oct1], recordDates: [], today, tzOffsetMin: tz });
  assert.equal(clampBackfillDate('2026-11-05', min, today), today);
  assert.equal(clampBackfillDate('2026-09-30', min, today), '2026-10-01');
});

test('repository reads earliest non-NULL plan/profile times read-only, and returns nothing after clear data', async () => {
  const env = await makeEnv();
  try {
    assert.deepEqual(await loadDateFloorSources(env.deps.db), []);
    await saveHealthProfile(env.deps.db, { age: 30, heightCm: 170, weightKg: 70, sex: 'male', activity: 'moderate', goal: 'maintain', healthScope: 'general' }, null, env.clock.t);
    // 草稿计划：confirmed_at / created_at 为 NULL，只看 effective_at；另一条计划 created_at 更早。
    await env.deps.db.runAsync(`INSERT INTO nutrition_plans(id,effective_at,confirmed_at,kcal_target,protein_g,fat_g,carbs_g,method_version,created_at)
      VALUES('a',?,NULL,2000,100,60,250,'t',NULL),('b',?,?,2000,100,60,250,'t',?)`, [env.clock.t, env.clock.t, env.clock.t, oct1]);
    const sources = await loadDateFloorSources(env.deps.db);
    assert.ok(sources.includes(oct1));
    assert.ok(sources.every(ts => Number.isFinite(ts)));
    assert.equal(Math.min(...sources), oct1);
    const day = computeStatisticsDate(env.clock.t, tz);
    assert.equal(selectableMinDate({ sourceTimestamps: sources, recordDates: [], today: day, tzOffsetMin: tz }) <= '2026-10-01', true);
    const snapshot = await loadLocalSnapshot(env.deps, false);
    assert.deepEqual(snapshot.value.dateFloorSources, { status: 'fulfilled', value: sources });
    await clearAllData(env.deps);
    assert.deepEqual(await loadDateFloorSources(env.deps.db), []);
    assert.equal(selectableMinDate({ sourceTimestamps: [], recordDates: [], today, tzOffsetMin: tz }), '2026-10-28');
    assert.equal(env.calls.length, 0);
  } finally { await env.cleanup(); }
});

test('App routes backfill and detail date edits through the shared lower bound', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  const snapshot = readFileSync(new URL('../src/app/useLocalSnapshot.ts', import.meta.url), 'utf8');
  const capture = readFileSync(new URL('../src/app/usePhotoCapture.ts', import.meta.url), 'utf8');
  const mealRoute = readFileSync(new URL('../src/app/screens/MealRoute.tsx', import.meta.url), 'utf8');
  const backfill = readFileSync(new URL('../src/app/overlays/AlbumBackfill.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /earliestUseDate/);
  assert.doesNotMatch(mealRoute, /earliestUseDate/);
  assert.doesNotMatch(backfill, /earliestUseDate/);
  assert.doesNotMatch(snapshot, /earliestUseDate/);
  assert.match(mealRoute, /today, minDate: minSelectableDate\(today\)/);
  assert.match(mealRoute, /selectedDate, minDate: minSelectableDate\(computeStatisticsDate\(deps.now\(\), deps.tzOffsetMin\(\)\)\)/);
  assert.match(backfill, /backfill=\{\{ minDate: minSelectableDate\(today\)/);
  assert.match(capture, /clampBackfillDate\(date, minSelectableDate\(currentDay\), currentDay\)/);
  assert.match(snapshot, /setDateFloorSources\(snapshot.dateFloorSources.value\)/);
});
