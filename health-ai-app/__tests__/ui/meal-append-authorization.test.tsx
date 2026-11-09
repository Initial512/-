import { createRecognitionConsentIntent } from '../../src/application/recognitionConsentIntent.ts';
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, render, waitFor } from '@testing-library/react-native';
import App from '../../App.tsx';
import { MoonlightHome } from '../../src/features/dashboard/MoonlightHome.tsx';
import { MealResultScreen } from '../../src/features/meals/MealResultScreen.tsx';
import { createAppDeps } from '../../src/bootstrap/composition.ts';
import { runPendingJobs } from '../../src/application/jobRunner.ts';
import { appendMealPhoto } from '../../src/application/appendMealPhoto.ts';
import { submitPhoto } from '../../src/application/submitPhoto.ts';
import { TEST_KEY, makeEnv, writeFakePhoto, type TestEnv } from '../helpers/nodeAdapters.ts';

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
let mealA: string;
let mealB: string;
let appendJob: string;

const home = () => jest.mocked(MoonlightHome).mock.calls.at(-1)![0];
const detail = () => jest.mocked(MealResultScreen).mock.calls.at(-1)![0];

beforeEach(async () => {
  env = await makeEnv();
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);
  const sourceUri = await writeFakePhoto(env.srcDir, 'append-auth.jpg');
  const input = { sourceUri, captureSource: 'camera' as const, width: 10, height: 10 };
  mealA = (await submitPhoto(env.deps, { ...input, clientOpId: 'a', recognizeWithConsent: true })).mealId;
  // 队列在 Jest 中被 mock；直接把首餐任务落成终态，允许随后追加照片。
  await env.deps.db.runAsync("UPDATE ai_jobs SET state='completed' WHERE meal_id=?", [mealA]);
  appendJob = (await appendMealPhoto(env.deps, { ...input, mealId: mealA, clientOpId: 'a-append' })).jobId;
  mealB = (await submitPhoto(env.deps, { ...input, clientOpId: 'b' })).mealId;
  jest.mocked(createAppDeps).mockResolvedValue(env.deps);
});

afterEach(() => env.cleanup());

const consentOf = (jobId: string) => env.deps.db.getFirstAsync<{ state: string }>('SELECT state FROM job_cost_consents WHERE job_id=?', [jobId]);

async function openMeal(id: string) {
  await act(async () => home().onOpenMeal(id));
  await waitFor(() => expect(detail().record?.meal_id).toBe(id));
}

test('切换到另一餐后，旧详情的确认回调不能授权或调度队列', async () => {
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await openMeal(mealA);
  const stale = detail().onRetry;
  await openMeal(mealB);
  jest.mocked(runPendingJobs).mockClear();
  await stale(createRecognitionConsentIntent());
  expect(await consentOf(appendJob)).toBeNull();
  expect(jest.mocked(runPendingJobs)).not.toHaveBeenCalled();
  expect(env.calls).toHaveLength(0);
});

test('当前餐食的确认回调授权待处理任务', async () => {
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await openMeal(mealA);
  await act(async () => { await detail().onRetry(createRecognitionConsentIntent()); });
  expect(await consentOf(appendJob)).toBeNull();
  expect(runPendingJobs).toHaveBeenCalledWith(env.deps, expect.objectContaining({ targetJobId: appendJob }));
  expect(env.calls).toHaveLength(0);
});
