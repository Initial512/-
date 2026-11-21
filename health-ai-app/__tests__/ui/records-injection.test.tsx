import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, render, waitFor } from '@testing-library/react-native';
import App from '../../App.tsx';
import { MoonlightHome } from '../../src/features/dashboard/MoonlightHome.tsx';
import { RecordsScreen } from '../../src/features/records/RecordsScreen.tsx';
import { createAppDeps } from '../../src/bootstrap/composition.ts';
import { submitPhoto } from '../../src/application/submitPhoto.ts';
import { computeStatisticsDate } from '../../src/domain/time/statisticsDate.ts';
import { makeEnv, writeFakePhoto, type TestEnv } from '../helpers/nodeAdapters.ts';

let mockInternalBuild = false;
let mockNetworkListener: ((state: { isConnected: boolean }) => void) | null = null;
jest.mock('../../src/config/featureFlags.ts', () => {
  const actual = jest.requireActual<object>('../../src/config/featureFlags.ts');
  return { ...actual, isInternalBuild: () => mockInternalBuild };
});
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-network', () => ({
  addNetworkStateListener: (listener: typeof mockNetworkListener) => {
    mockNetworkListener = listener;
    return { remove() { mockNetworkListener = null; } };
  },
  getNetworkStateAsync: async () => ({ isConnected: false }),
}));
jest.mock('../../src/bootstrap/composition.ts', () => ({ createAppDeps: jest.fn() }));
jest.mock('../../src/application/jobRunner.ts', () => ({
  isQueueRunActive: () => false,
  runPendingJobs: jest.fn(async () => ({ stopReason: 'done', processed: 0, completed: 0, failed: 0, discarded: 0 })),
}));
jest.mock('../../src/features/nativeTest/NativeTestScreen.tsx', () => ({ NativeTestScreen: () => null }));
jest.mock('react-native-safe-area-context', () => (jest.requireActual('react-native-safe-area-context/jest/mock') as { default: object }).default);
jest.mock('../../src/features/dashboard/MoonlightHome.tsx', () => ({ MoonlightHome: jest.fn(() => null) }));
jest.mock('../../src/features/records/RecordsScreen.tsx', () => ({ RecordsScreen: jest.fn(() => null) }));

const DAY_MS = 86_400_000;
let env: TestEnv;
let today: string;
let past: string;
let todayMealId: string;
let pastMealId: string;

const home = () => jest.mocked(MoonlightHome).mock.calls.at(-1)![0];
const records = () => jest.mocked(RecordsScreen).mock.calls.at(-1)![0];

beforeEach(async () => {
  mockInternalBuild = false;
  env = await makeEnv();
  today = computeStatisticsDate(env.clock.t, env.deps.tzOffsetMin());
  past = computeStatisticsDate(env.clock.t - 6 * DAY_MS, env.deps.tzOffsetMin());
  todayMealId = (await submitPhoto(env.deps, {
    clientOpId: 'records-injection-today', sourceUri: await writeFakePhoto(env.srcDir, 'records-injection-today.jpg'),
    captureSource: 'camera', width: 10, height: 10, capturedAtUtc: env.clock.t,
  })).mealId;
  pastMealId = (await submitPhoto(env.deps, {
    clientOpId: 'records-injection-past', sourceUri: await writeFakePhoto(env.srcDir, 'records-injection-past.jpg'),
    captureSource: 'library', width: 10, height: 10, capturedAtUtc: env.clock.t - 6 * DAY_MS,
  })).mealId;
  jest.mocked(createAppDeps).mockResolvedValue(env.deps);
});

afterEach(() => {
  env.cleanup();
  mockInternalBuild = false;
});

/** 用真实的 App 组合根进入记录页；记录页组件被替换为只记录 props 的桩，数据仍走真实 SQLite。 */
async function openRecords() {
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await act(async () => home().onRecords());
  await waitFor(() => expect(jest.mocked(RecordsScreen)).toHaveBeenCalled());
}

test('记录页通过注入的数据源读取真实 SQLite 的当日餐食与日期标记', async () => {
  await openRecords();
  await waitFor(() => expect(records().data?.statisticsDate).toBe(today));
  expect(records().data?.meals.map((meal) => meal.id)).toEqual([todayMealId]);
  expect(records().recordDates).toEqual(expect.arrayContaining([today, past]));
});

test('切换日期读取对应日期的餐食，旧日期结果不会留在新日期', async () => {
  await openRecords();
  await waitFor(() => expect(records().data?.statisticsDate).toBe(today));

  await act(async () => records().onSelectDate(past));
  await waitFor(() => expect(records().data?.statisticsDate).toBe(past));
  expect(records().date).toBe(past);
  expect(records().data?.meals.map((meal) => meal.id)).toEqual([pastMealId]);
});

test('首页日历弹出时保持首页 props，选择日期后更新首页', async () => {
  await render(<App />);
  await waitFor(() => expect(home().state.kind).toBe('ready'));

  const delivered = jest.mocked(MoonlightHome).mock.calls.length;
  await act(async () => { home().onOpenCalendar(); });
  expect(jest.mocked(MoonlightHome)).toHaveBeenCalledTimes(delivered);

  await act(async () => { home().onSelectDate(past); });
  await waitFor(() => expect(home().homeDate).toBe(past));
  const state = home().state;
  expect(state.kind === 'ready' && state.data.meals[0]?.id).toBe(pastMealId);
});

test('记录页跳过无关网络状态重渲染，后续日期切换生效', async () => {
  await openRecords();
  await waitFor(() => expect(records().data?.statisticsDate).toBe(today));
  const delivered = jest.mocked(RecordsScreen).mock.calls.length;
  expect(mockNetworkListener).not.toBeNull();
  await act(async () => { mockNetworkListener?.({ isConnected: true }); });
  expect(jest.mocked(RecordsScreen)).toHaveBeenCalledTimes(delivered);
  await act(async () => records().onSelectDate(past));
  await waitFor(() => expect(records().data?.meals[0]?.id).toBe(pastMealId));
});

test('当前日小结随本地小时变化刷新，历史日保留空小时', async () => {
  const clock = jest.spyOn(Date.prototype, 'getHours').mockReturnValue(17);
  try {
    await openRecords();
    await waitFor(() => expect(records().data?.statisticsDate).toBe(today));
    expect(records().summaryHour).toBe(17);
    clock.mockReturnValue(18);
    await act(async () => { mockNetworkListener?.({ isConnected: true }); });
    expect(records().summaryHour).toBe(18);
    await act(async () => records().onSelectDate(past));
    await waitFor(() => expect(records().data?.statisticsDate).toBe(past));
    expect(records().summaryHour).toBeNull();
  } finally {
    clock.mockRestore();
  }
});
