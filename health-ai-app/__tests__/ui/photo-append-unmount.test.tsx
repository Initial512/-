import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, render, waitFor } from '@testing-library/react-native';
import App from '../../App.tsx';
import { MoonlightHome } from '../../src/features/dashboard/MoonlightHome.tsx';
import { MealResultScreen } from '../../src/features/meals/MealResultScreen.tsx';
import { MealCameraScreen } from '../../src/features/meals/MealCameraScreen.tsx';
import { createAppDeps } from '../../src/bootstrap/composition.ts';
import { runPendingJobs } from '../../src/application/jobRunner.ts';
import { submitPhoto } from '../../src/application/submitPhoto.ts';
import { setKeyPauseReason } from '../../src/infrastructure/persistence/mealRepository.ts';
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
jest.mock('../../src/features/meals/MealCameraScreen.tsx', () => ({ MealCameraScreen: jest.fn(() => null) }));

let env: TestEnv;
let mealId: string;
let photo: string;

const home = () => jest.mocked(MoonlightHome).mock.calls.at(-1)![0];
const detail = () => jest.mocked(MealResultScreen).mock.calls.at(-1)![0];
const camera = () => jest.mocked(MealCameraScreen).mock.calls.at(-1)![0];

beforeEach(async () => {
  env = await makeEnv();
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);
  photo = await writeFakePhoto(env.srcDir, 'append-lifecycle.jpg');
  mealId = (await submitPhoto(env.deps, {
    clientOpId: 'append-lifecycle-base', sourceUri: photo, captureSource: 'camera', width: 10, height: 10, recognizeWithConsent: true,
  })).mealId;
  // 队列在 Jest 中被 mock：首餐任务直接落成终态，允许追加照片。
  await env.deps.db.runAsync("UPDATE ai_jobs SET state='completed' WHERE meal_id=?", [mealId]);
  jest.mocked(createAppDeps).mockResolvedValue(env.deps);
});

afterEach(() => env.cleanup());

const tableCount = async (table: 'meal_photos' | 'ai_jobs' | 'job_cost_consents') =>
  (await env.deps.db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n;

async function openDetail() {
  const view = await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await act(async () => home().onOpenMeal(mealId));
  await waitFor(() => expect(detail().record?.meal_id).toBe(mealId));
  return view;
}

async function startAppend() {
  await act(async () => { detail().onAppend!('camera'); });
  await waitFor(() => expect(jest.mocked(MealCameraScreen)).toHaveBeenCalled());
}

function holdNextCompression() {
  let signalStarted!: () => void;
  let release!: () => void;
  const started = new Promise<void>((resolve) => { signalStarted = resolve; });
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const compress = env.deps.files.compressPhoto;
  let calls = 0;
  env.deps.files.compressPhoto = async (from, main, thumb) => {
    calls += 1;
    if (calls === 1) { signalStarted(); await gate; }
    await compress(from, main, thumb);
  };
  return { started, release: () => release() };
}

test('追加保存中卸载：照片与数据库按原规则完成，但不调度识别', async () => {
  const held = holdNextCompression();
  const view = await openDetail();
  await startAppend();
  jest.mocked(runPendingJobs).mockClear();

  await act(async () => { camera().onCapture({ uri: photo, width: 10, height: 10 }); });
  await held.started;
  await view.unmount();
  held.release();

  await waitFor(async () => expect(await tableCount('meal_photos')).toBe(2));
  expect(await tableCount('ai_jobs')).toBe(2);
  // 两个任务的授权：首餐 1 条 + 追加自动授权 1 条（授权在卸载后仍按原规则完成）。
  expect(await tableCount('job_cost_consents')).toBe(2);
  expect(jest.mocked(runPendingJobs)).not.toHaveBeenCalled();
});

test('自动授权失败：照片与任务保留、无 consent、不调度队列', async () => {
  await setKeyPauseReason(env.deps.db, 'auth');
  const view = await openDetail();
  await startAppend();
  jest.mocked(runPendingJobs).mockClear();

  await act(async () => { camera().onCapture({ uri: photo, width: 10, height: 10 }); });
  await waitFor(async () => expect(await tableCount('ai_jobs')).toBe(2));

  const appendJob = await env.deps.db.getFirstAsync<{ id: string; state: string }>(
    "SELECT id,state FROM ai_jobs WHERE meal_id=? AND idempotency_key LIKE 'append_photo:v1:%'", [mealId]);
  expect(appendJob?.state).toBe('queued');
  const consent = await env.deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM job_cost_consents WHERE job_id=?', [appendJob!.id]);
  expect(consent?.n).toBe(0);
  expect(jest.mocked(runPendingJobs)).not.toHaveBeenCalled();
  await view.unmount();
});
