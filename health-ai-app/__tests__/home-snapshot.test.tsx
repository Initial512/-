import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { loadLocalSnapshot } from '../src/application/homeSnapshot.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { computeStatisticsDate } from '../src/domain/time/statisticsDate.ts';
import { TEST_KEY, makeEnv, writeFakePhoto, type TestEnv } from './helpers/nodeAdapters.ts';

let env: TestEnv;
let today: string;
let past: string;

beforeEach(async () => {
  env = await makeEnv();
  today = computeStatisticsDate(env.clock.t, env.deps.tzOffsetMin());
  past = computeStatisticsDate(env.clock.t - 6 * 86_400_000, env.deps.tzOffsetMin());
});
afterEach(() => { env.cleanup(); jest.restoreAllMocks(); });

async function seedMeal(clientOpId: string, capturedAtUtc: number) {
  return (await submitPhoto(env.deps, {
    clientOpId, sourceUri: await writeFakePhoto(env.srcDir, `${clientOpId}.jpg`),
    captureSource: 'camera', width: 10, height: 10, capturedAtUtc,
  })).mealId;
}

test('完整快照：档案、当日看板、Key、日期标记与诊断位都按原结构返回', async () => {
  await seedMeal('snapshot-today', env.clock.t);
  await seedMeal('snapshot-past', env.clock.t - 6 * 86_400_000);
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);

  const snapshot = await loadLocalSnapshot(env.deps, false, today);
  expect(snapshot.retry).toBe(false);
  expect(snapshot.value.plan.status).toBe('fulfilled');
  expect(snapshot.value.dashboard.status).toBe('fulfilled');
  if (snapshot.value.dashboard.status === 'fulfilled') {
    expect(snapshot.value.dashboard.value.statisticsDate).toBe(today);
  }
  expect(snapshot.value.key.status).toBe('fulfilled');
  if (snapshot.value.key.status === 'fulfilled') expect(snapshot.value.key.value?.kind).toBe('verified');
  expect(snapshot.value.failed.status).toBe('fulfilled');
  expect(snapshot.value.internal.status).toBe('fulfilled');
  expect(snapshot.value.recordDates?.status).toBe('fulfilled');
  expect(snapshot.value.dateFloorSources?.status).toBe('fulfilled');
});

test('轻量快照：includePicker 与 includeKey 为 false 时对应查询被跳过', async () => {
  await seedMeal('snapshot-light', env.clock.t);
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);

  const snapshot = await loadLocalSnapshot(env.deps, false, today, false, false);
  expect(snapshot.value.recordDates).toBeNull();
  expect(snapshot.value.dateFloorSources).toBeNull();
  expect(snapshot.value.key.status).toBe('fulfilled');
  if (snapshot.value.key.status === 'fulfilled') expect(snapshot.value.key.value).toBeNull();
});

test('指定历史统计日：看板返回该日餐食，日期标记覆盖全部历史', async () => {
  await seedMeal('snapshot-history-today', env.clock.t);
  await seedMeal('snapshot-history-past', env.clock.t - 6 * 86_400_000);

  const snapshot = await loadLocalSnapshot(env.deps, false, past);
  if (snapshot.value.dashboard.status !== 'fulfilled') throw new Error('dashboard read failed');
  expect(snapshot.value.dashboard.value.statisticsDate).toBe(past);
  expect(snapshot.value.dashboard.value.meals).toHaveLength(1);
  if (snapshot.value.recordDates?.status !== 'fulfilled') throw new Error('record dates read failed');
  expect(snapshot.value.recordDates.value).toEqual(expect.arrayContaining([past, today]));
});

test('核心查询失败：保持 allSettled 语义并返回 retry=true', async () => {
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);
  let reads = 0;
  const failingDb = { ...env.deps.db, readTransaction: async (task: Parameters<typeof env.deps.db.readTransaction>[0]) => {
    reads += 1;
    if (reads === 1) throw new Error('snapshot read failed');
    return env.deps.db.readTransaction(task);
  } };

  const snapshot = await loadLocalSnapshot({ ...env.deps, db: failingDb }, false, today);
  expect(snapshot.value.plan.status).toBe('rejected');
  expect(snapshot.retry).toBe(true);
  expect(snapshot.value.key.status).toBe('fulfilled');
  if (snapshot.value.key.status === 'fulfilled') expect(snapshot.value.key.value?.kind).toBe('verified');
});
