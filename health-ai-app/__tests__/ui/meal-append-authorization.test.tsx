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
const descriptionOf = async (jobId: string) => {
  const raw = (await env.deps.db.getFirstAsync<{ result_json: string | null }>('SELECT result_json FROM ai_jobs WHERE id=?', [jobId]))?.result_json;
  return raw ? JSON.parse(raw).task_description ?? null : null;
};

async function openMeal(id: string) {
  await act(async () => home().onOpenMeal(id));
  await waitFor(() => expect(detail().record?.meal_id).toBe(id));
}

async function expectNoSideEffects(run: () => Promise<void>) {
  jest.mocked(runPendingJobs).mockClear();
  let error: unknown;
  await act(async () => { try { await run(); } catch (caught) { error = caught; } });
  expect((error as Error).message).toMatch(/餐食已切换，请回到对应餐食重新确认。/);
  expect(await consentOf(appendJob)).toBeNull();
  expect(await descriptionOf(appendJob)).toBeNull();
  expect(jest.mocked(runPendingJobs)).not.toHaveBeenCalled();
}

test('切换到另一餐后，旧餐的追加授权被路由守卫拒绝且无副作用', async () => {
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await openMeal(mealA);
  const stale = detail();
  await openMeal(mealB);

  await expectNoSideEffects(() => stale.onAuthorizeAppend!(appendJob, '少油'));
});

test('未写入 consent 时，同餐追加授权同样被守卫拒绝且无副作用', async () => {
  // 既有缺口：consent ref 在当前生产代码中没有任何写入路径（见 B3-3b 报告「剩余风险」），
  // 因此 onAuthorizeAppend 的首次 assertCurrent 必然拒绝，成功路径只能在用例层覆盖。
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await openMeal(mealA);

  await expectNoSideEffects(() => detail().onAuthorizeAppend!(appendJob, '少油'));
});
