import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, fireEvent, screen, render, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as mealRepository from '../../src/infrastructure/persistence/mealRepository.ts';
import * as photoRepository from '../../src/infrastructure/persistence/appendPhotoRepository.ts';
import { RecordsScreen } from '../../src/features/records/RecordsScreen.tsx';
import App from '../../App.tsx';
import { MoonlightHome } from '../../src/features/dashboard/MoonlightHome.tsx';
import { MealResultScreen } from '../../src/features/meals/MealResultScreen.tsx';
import { MealCameraScreen } from '../../src/features/meals/MealCameraScreen.tsx';
import { createAppDeps } from '../../src/bootstrap/composition.ts';
import { runPendingJobs } from '../../src/application/jobRunner.ts';
import { submitPhoto } from '../../src/application/submitPhoto.ts';
import { makeEnv, TEST_KEY, writeFakePhoto, type TestEnv } from '../helpers/nodeAdapters.ts';

jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('../../src/features/records/RecordsScreen.tsx', () => ({ ...jest.requireActual<object>('../../src/features/records/RecordsScreen.tsx'), RecordsScreen: jest.fn(() => null) }));
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-network', () => ({ addNetworkStateListener: () => ({ remove() {} }), getNetworkStateAsync: async () => ({ isConnected: false }) }));
jest.mock('../../src/bootstrap/composition.ts', () => ({ createAppDeps: jest.fn() }));
jest.mock('../../src/application/jobRunner.ts', () => ({ isQueueRunActive: () => false, runPendingJobs: jest.fn(async () => ({ processed: 0 })) }));
jest.mock('../../src/features/nativeTest/NativeTestScreen.tsx', () => ({ NativeTestScreen: () => null }));
jest.mock('react-native-safe-area-context', () => (jest.requireActual('react-native-safe-area-context/jest/mock') as { default: object }).default);
// Capture the actual composition-root callbacks; native camera and screen rendering have separate UI tests.
jest.mock('../../src/features/dashboard/MoonlightHome.tsx', () => ({ MoonlightHome: jest.fn(() => null) }));
jest.mock('../../src/features/meals/MealResultScreen.tsx', () => ({ MealResultScreen: jest.fn(() => null) }));
jest.mock('../../src/features/meals/MealCameraScreen.tsx', () => ({ MealCameraScreen: jest.fn(() => null) }));
let env: TestEnv;
let mealA: string;
let mealB: string;
let photo: string;
const home = () => jest.mocked(MoonlightHome).mock.calls.at(-1)![0];
const detail = () => jest.mocked(MealResultScreen).mock.calls.at(-1)![0];
const camera = () => jest.mocked(MealCameraScreen).mock.calls.at(-1)![0];
beforeEach(async () => {
  env = await makeEnv();
  await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
  photo = await writeFakePhoto(env.srcDir, 'synthetic-consent.jpg');
  const input = { sourceUri: photo, captureSource: 'camera' as const, width: 10, height: 10, capturedAtUtc: null };
  mealA = (await submitPhoto(env.deps, { ...input, clientOpId: 'a' })).mealId;
  mealB = (await submitPhoto(env.deps, { ...input, clientOpId: 'b' })).mealId;
  await env.deps.db.runAsync("UPDATE ai_jobs SET state='failed_final'");
  await env.deps.db.runAsync("UPDATE meals SET status='failed_final'");
  jest.mocked(createAppDeps).mockResolvedValue(env.deps);
});
afterEach(() => env.cleanup());
async function open(id: string) {
  await act(async () => home().onOpenMeal(id));
  await waitFor(() => expect(detail().record?.meal_id).toBe(id));
}
async function pendingConsent(replace = false) {
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await open(mealA);
  await act(async () => { if (replace) detail().onRetake(detail().photos![0]!.id); else detail().onAppend!('camera'); });
  await act(async () => camera().onCapture({ uri: photo, width: 10, height: 10 }));
  expect(camera().stage).toBe('review');
  expect(await env.deps.db.getFirstAsync<{n: number}>('SELECT count(*) n FROM ai_jobs WHERE meal_id=?', [mealA])).toEqual({ n: 1 });
  await act(async () => camera().onRecognize());
  await waitFor(() => expect(detail().appendConsentJob).toBeTruthy());
  return { jobId: detail().appendConsentJob!, authorize: detail().onAuthorizeAppend! };
}
async function consents() {
  return env.deps.db.getAllAsync('SELECT * FROM job_cost_consents');
}

test.each([false, true])('review save (replace=%s); leaving clears consent; another meal never displays or authorizes it', async replace => {
  const { jobId, authorize } = await pendingConsent(replace);
  expect(!!detail().replaceConsent).toBe(replace);
  expect(await consents()).toEqual([]);
  await act(async () => detail().onBack());
  await open(mealB);
  expect(detail().appendConsentJob).toBeNull();
  await expect(authorize(jobId, '')).rejects.toThrow('餐食已切换');
  expect(await consents()).toEqual([]);
  await act(async () => detail().onBack());
  await open(mealA);
  expect(detail().appendConsentJob).toBeNull();
  await expect(authorize(jobId, '')).rejects.toThrow('餐食已切换');
  expect(await consents()).toEqual([]);
  expect(env.calls).toHaveLength(0);
});

test('authorization rechecks database job mealId before granting costs', async () => {
  const { jobId, authorize } = await pendingConsent();
  await env.deps.db.runAsync('UPDATE ai_jobs SET meal_id=? WHERE id=?', [mealB, jobId]);
  await expect(authorize(jobId, '')).rejects.toThrow('任务不属于当前餐食');
  expect(await consents()).toEqual([]);
  expect(env.calls).toHaveLength(0);
});

test('navigation during an awaited key lookup prevents authorization', async () => {
  const { jobId, authorize } = await pendingConsent();
  let release!: (value: string) => void;
  jest.spyOn(env.deps.keys, 'verifiedInstance').mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  const result = authorize(jobId, '').catch((error: Error) => error);
  await waitFor(() => expect(release).toBeDefined());
  await act(async () => detail().onBack());
  await open(mealB);
  release('synthetic-instance');
  expect(await result).toBeInstanceOf(Error);
  expect(await consents()).toEqual([]);
});

test('current meal can authorize exactly the saved job after explicit confirmation', async () => {
  const { jobId, authorize } = await pendingConsent();
  jest.mocked(runPendingJobs).mockClear();
  await act(async () => { await authorize(jobId, '本次补拍'); });
  expect(detail().appendConsentJob).toBeNull();
  const rows = await env.deps.db.getAllAsync<{job_id: string; state: string}>('SELECT job_id,state FROM job_cost_consents');
  expect(rows).toEqual([{ job_id: jobId, state: 'granted' }]);
  expect(jest.mocked(runPendingJobs)).toHaveBeenCalled();
  expect(env.calls).toHaveLength(0);
});

test('cancel review creates no photo job, deleting a meal clears its consent', async () => {
  await pendingConsent();
  const deleteMeal = detail().onConfirmDelete;
  await act(async () => { expect(await deleteMeal()).toBe(true); });
  await open(mealB);
  expect(detail().appendConsentJob).toBeNull();
  await act(async () => detail().onAppend!('camera'));
  await act(async () => camera().onCapture({ uri: photo }));
  await act(async () => camera().onCancelReview());
  expect(camera().stage).toBe('capture');
  expect(await env.deps.db.getFirstAsync<{n: number}>('SELECT count(*) n FROM ai_jobs WHERE meal_id=?', [mealB])).toEqual({ n: 1 });
});


test('a different job cannot reuse current meal consent', async () => {
  const { authorize } = await pendingConsent();
  const otherJob = (await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE meal_id=?', [mealB]))!.id;
  await expect(authorize(otherJob, '')).rejects.toThrow('餐食已切换');
  expect(await consents()).toEqual([]);
});

test('album failure on detail is visible through Alert', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockRejectedValueOnce(new Error('picker failed'));
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await open(mealA);
  await act(async () => detail().onAppend!('library'));
  await waitFor(() => expect(alert).toHaveBeenCalledWith('打开相册失败', expect.any(String)));
  expect(env.calls).toHaveLength(0);
  alert.mockRestore();
});

test('primary detail read error retries; auxiliary read failure keeps the meal', async () => {
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  const find = jest.spyOn(mealRepository, 'findMealRecord').mockRejectedValueOnce(new Error('read failed'));
  await act(async () => home().onOpenMeal(mealA));
  await waitFor(() => expect(detail().detailError).toBe('餐食详情读取失败，请重试。'));
  const photos = jest.spyOn(photoRepository, 'listMealPhotos').mockRejectedValueOnce(new Error('photos failed'));
  await act(async () => detail().onReloadDetail!());
  await waitFor(() => expect(detail().record?.meal_id).toBe(mealA));
  expect(detail().detailError).toBeNull();
  expect(detail().detailWarning).toContain('部分详情暂时无法读取');
  find.mockRestore(); photos.mockRestore();
});

test('camera save from historical records returns to today with visible notice', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await act(async () => home().onRecords());
  const records = () => jest.mocked(RecordsScreen).mock.calls.at(-1)![0];
  await act(async () => records().onSelectDate('2026-10-01'));
  expect(records().date).toBe('2026-10-01');
  // The actual tab bar calls the composition-root camera entry.
  await fireEvent.press(screen.getByRole('button', { name: '记录一餐' }));
  await act(async () => camera().onCapture({ uri: photo }));
  await act(async () => camera().onRecognize());
  await waitFor(() => expect(alert).toHaveBeenCalledWith('已记录到今天', expect.any(String)));
  await act(async () => detail().onBack());
  expect(records().date).toBe(records().today);
  expect(env.calls).toHaveLength(0);
  alert.mockRestore();
});
