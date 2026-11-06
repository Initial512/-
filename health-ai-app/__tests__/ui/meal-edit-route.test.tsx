import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, render, waitFor } from '@testing-library/react-native';
import App from '../../App.tsx';
import { MoonlightHome } from '../../src/features/dashboard/MoonlightHome.tsx';
import { MealResultScreen } from '../../src/features/meals/MealResultScreen.tsx';
import { createAppDeps } from '../../src/bootstrap/composition.ts';
import { submitPhoto } from '../../src/application/submitPhoto.ts';
import { computeStatisticsDate } from '../../src/domain/time/statisticsDate.ts';
import { addDays } from '../../src/domain/time/display.ts';
import { makeEnv, writeFakePhoto, type TestEnv } from '../helpers/nodeAdapters.ts';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-network', () => ({ addNetworkStateListener: () => ({ remove() {} }), getNetworkStateAsync: async () => ({ isConnected: false }) }));
jest.mock('../../src/bootstrap/composition.ts', () => ({ createAppDeps: jest.fn() }));
jest.mock('../../src/application/jobRunner.ts', () => ({
  isQueueRunActive: () => false,
  runPendingJobs: jest.fn(async () => ({ stopReason: 'done', processed: 0, completed: 0, failed: 0, discarded: 0 })),
}));
jest.mock('../../src/features/nativeTest/NativeTestScreen.tsx', () => ({ NativeTestScreen: () => null }));
jest.mock('react-native-safe-area-context', () => (jest.requireActual('react-native-safe-area-context/jest/mock') as { default: object }).default);
jest.mock('../../src/features/dashboard/MoonlightHome.tsx', () => ({ MoonlightHome: jest.fn(() => null) }));
jest.mock('../../src/features/meals/MealResultScreen.tsx', () => ({ MealResultScreen: jest.fn(() => null) }));

let env: TestEnv;
let mealId: string;
let today: string;

const home = () => jest.mocked(MoonlightHome).mock.calls.at(-1)![0];
const detail = () => jest.mocked(MealResultScreen).mock.calls.at(-1)![0];
const edit = () => detail().edit!;

beforeEach(async () => {
  env = await makeEnv();
  today = computeStatisticsDate(env.clock.t, env.deps.tzOffsetMin());
  mealId = (await submitPhoto(env.deps, {
    clientOpId: 'route-edit', sourceUri: await writeFakePhoto(env.srcDir, 'route-edit.jpg'),
    captureSource: 'camera', width: 10, height: 10,
  })).mealId;
  jest.mocked(createAppDeps).mockResolvedValue(env.deps);
});

afterEach(() => env.cleanup());

async function openDetail() {
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await act(async () => home().onOpenMeal(mealId));
  await waitFor(() => expect(detail().record?.meal_id).toBe(mealId));
}

test('MealRoute 通过 Application 用例修改日期与餐次，刷新后详情显示新值', async () => {
  await openDetail();
  expect(edit().today).toBe(today);
  expect(edit().minDate).toBe(addDays(today, -7));

  await act(async () => { await edit().saveDate('2026-10-20'); await edit().refresh(); });
  await waitFor(() => expect(detail().record?.statistics_date).toBe('2026-10-20'));
  expect(detail().meal?.id).toBe(mealId);

  await act(async () => { await edit().saveType('加餐'); await edit().refresh(); });
  await waitFor(() => expect(detail().record?.meal_type).toBe('加餐'));
  expect(detail().meal?.mealType).toBe('加餐');
});

test('低于路由层计算的日期下限时拒绝写入，记录保持不变', async () => {
  await openDetail();
  let error: unknown;
  await act(async () => { try { await edit().saveDate('2026-10-18'); } catch (caught) { error = caught; } });
  expect((error as Error).message).toMatch(/日期超出可选范围/);
  const row = await env.deps.db.getFirstAsync<{ statistics_date: string }>('SELECT statistics_date FROM meals WHERE id=?', [mealId]);
  expect(row?.statistics_date).toBe(today);
});
