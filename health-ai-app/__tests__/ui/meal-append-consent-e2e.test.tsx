import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import App from '../../App.tsx';
import { MoonlightHome } from '../../src/features/dashboard/MoonlightHome.tsx';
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

let env: TestEnv;
let mealA: string;
let mealB: string;
let appendJob: string;

const home = () => jest.mocked(MoonlightHome).mock.calls.at(-1)![0];

beforeEach(async () => {
  env = await makeEnv();
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);
  const sourceUri = await writeFakePhoto(env.srcDir, 'consent-e2e.jpg');
  const input = { sourceUri, captureSource: 'camera' as const, width: 10, height: 10 };
  mealA = (await submitPhoto(env.deps, { ...input, clientOpId: 'a', recognizeWithConsent: true })).mealId;
  mealB = (await submitPhoto(env.deps, { ...input, clientOpId: 'b', recognizeWithConsent: true })).mealId;
  // 队列在 Jest 中被 mock：把两条首餐任务落成终态，允许随后追加照片且不显示「确认费用」入口。
  await env.deps.db.runAsync("UPDATE ai_jobs SET state='completed' WHERE meal_id IN (?,?)", [mealA, mealB]);
  appendJob = (await appendMealPhoto(env.deps, { ...input, mealId: mealA, clientOpId: 'a-append' })).jobId;
  jest.mocked(createAppDeps).mockResolvedValue(env.deps);
  jest.mocked(runPendingJobs).mockClear();
});

afterEach(() => env.cleanup());

const consentOf = (jobId: string) => env.deps.db.getFirstAsync<{ state: string }>('SELECT state FROM job_cost_consents WHERE job_id=?', [jobId]);
const jobStateOf = (jobId: string) => env.deps.db.getFirstAsync<{ state: string; attempts: number }>('SELECT state,attempts FROM ai_jobs WHERE id=?', [jobId]);

async function openApp() {
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
}

async function openMeal(id: string) {
  await act(async () => home().onOpenMeal(id));
  await waitFor(() => expect(screen.queryByLabelText('正在读取餐食详情')).toBeNull());
}

async function openAppendJob() {
  await fireEvent.press(await screen.findByRole('button', { name: '查看新增照片识别' }));
  expect(await screen.findByRole('header', { name: '新增照片识别' })).toBeTruthy();
  expect(await screen.findByLabelText('本次新增照片')).toBeTruthy();
  await screen.findByRole('button', { name: '确认费用并识别' });
}

const consentEntry = () => screen.queryByRole('button', { name: '确认费用并识别' });

test('未授权追加任务可从详情恢复到独立识别页；取消不授权、不发送', async () => {
  await openApp();
  await openMeal(mealA);
  expect(consentEntry()).toBeNull();
  await openAppendJob();

  jest.mocked(runPendingJobs).mockClear();
  await fireEvent.press(consentEntry()!);
  expect(await screen.findByText('重新识别这份餐食？')).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: '暂不重试' }));
  await waitFor(() => expect(screen.queryByText('重新识别这份餐食？')).toBeNull());
  expect(await consentOf(appendJob)).toBeNull();
  expect(env.calls.length).toBe(0);
  expect(jest.mocked(runPendingJobs)).not.toHaveBeenCalled();
  expect((await jobStateOf(appendJob))?.state).toBe('queued');
  expect(consentEntry()).toBeTruthy();
});

test('明确确认后完成授权并调度队列，期间无网络请求', async () => {
  await openApp();
  await openMeal(mealA);
  expect(consentEntry()).toBeNull();
  await openAppendJob();

  jest.mocked(runPendingJobs).mockClear();
  await fireEvent.press(consentEntry()!);
  expect(await screen.findByText('重新识别这份餐食？')).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: '重新识别' }));
  await waitFor(() => expect(jest.mocked(runPendingJobs)).toHaveBeenCalled());
  expect(await consentOf(appendJob)).toMatchObject({ state: 'granted' });
  expect((await jobStateOf(appendJob))).toMatchObject({ state: 'queued', attempts: 0 });
  const opts = jest.mocked(runPendingJobs).mock.calls.at(-1)?.[1] as { trigger?: string } | undefined;
  expect(opts?.trigger).toBe('manual');
  expect(env.calls.length).toBe(0);
});

test('切换餐食不串任务；重新进入原餐食可从持久化状态恢复入口', async () => {
  await openApp();
  await openMeal(mealA);
  await openAppendJob();
  await fireEvent.press(screen.getByRole('button', { name: '返回餐食详情' }));

  await act(async () => home().onOpenMeal(mealB));
  await waitFor(() => expect(consentEntry()).toBeNull());
  expect(await consentOf(appendJob)).toBeNull();

  await act(async () => home().onOpenMeal(mealA));
  await openAppendJob();
  expect(await consentOf(appendJob)).toBeNull();
});

test('新增照片任务已合并时自动返回原餐食，不创建新餐食', async () => {
  await openApp();
  await openMeal(mealA);
  await openAppendJob();
  jest.mocked(runPendingJobs).mockImplementationOnce(async (_deps, options) => {
    await env.deps.db.runAsync("UPDATE ai_jobs SET state='completed',result_json=? WHERE id=?",
      [JSON.stringify({ append_review: { status: 'accepted' } }), appendJob]);
    options?.onRecordsChanged?.(mealA);
    return { stopReason: 'done', processed: 1, completed: 1, failed: 0, discarded: 0 };
  });
  await fireEvent.press(consentEntry()!);
  await fireEvent.press(screen.getByRole('button', { name: '重新识别' }));
  await waitFor(() => expect(screen.getByRole('header', { name: '餐食详情' })).toBeTruthy());
  expect(screen.queryByRole('header', { name: '新增照片识别' })).toBeNull();
  expect((await env.deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM meals'))?.n).toBe(2);
});
