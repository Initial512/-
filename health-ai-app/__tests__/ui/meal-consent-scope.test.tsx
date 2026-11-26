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
import { backfillCapturedAt } from '../../src/features/records/albumBackfill.ts';
import { periodOf } from '../../src/domain/meals/period.ts';
import { formatClock } from '../../src/domain/time/display.ts';
import { loadDashboard } from '../../src/infrastructure/persistence/dashboardRepository.ts';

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
async function consents() {
  return env.deps.db.getAllAsync<{ job_id: string; state: string }>('SELECT job_id,state FROM job_cost_consents');
}
async function addPhotoTo(id: string) {
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await open(id);
  jest.mocked(runPendingJobs).mockClear();
  await act(async () => detail().onAppend!('camera'));
  await act(async () => camera().onCapture({ uri: photo, width: 10, height: 10 }));
}
const appendJobs = (id: string) => env.deps.db.getAllAsync<{ id: string }>("SELECT id FROM ai_jobs WHERE meal_id=? AND idempotency_key LIKE 'append_photo:v1:%'", [id]);

test('加照片：拍完直接保存但不授权识别，等待自动识别授权，也不碰别的餐', async () => {
  await addPhotoTo(mealA);
  await waitFor(async () => expect(await appendJobs(mealA)).toHaveLength(1));
  expect(await consents()).toEqual([]);
  expect('appendConsentJob' in detail()).toBe(false);
  expect(runPendingJobs).toHaveBeenCalledWith(env.deps, expect.objectContaining({ targetJobId: (await appendJobs(mealA))[0]!.id }));
  expect(await appendJobs(mealB)).toHaveLength(0);
  expect(env.calls).toHaveLength(0);
});

test('加照片：Key 已暂停时只保存照片，不授权费用', async () => {
  await mealRepository.setKeyPauseReason(env.deps.db, 'auth');
  await addPhotoTo(mealA);
  await waitFor(async () => expect(await appendJobs(mealA)).toHaveLength(1));
  expect(await consents()).toEqual([]);
  expect('appendConsentJob' in detail()).toBe(false);
  expect(env.calls).toHaveLength(0);
});

test('底栏拍照：本地保存后进入全屏识别页，调度范围仅限新任务', async () => {
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await fireEvent.press(screen.getByRole('button', { name: '记录一餐' }));
  await act(() => camera().onCapture({ uri: photo, width: 10, height: 10 }));
  await screen.findByRole('button', { name: '返回首页' });
  const task = await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE meal_id NOT IN (?,?)', [mealA, mealB]);
  expect(runPendingJobs).toHaveBeenCalledWith(env.deps, expect.objectContaining({ targetJobId: task!.id }));
  expect(await consents()).toEqual([]);
  expect(env.calls).toHaveLength(0);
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
  await fireEvent.press(await screen.findByRole('button', { name: '返回上一页' }));
  expect(records().date).toBe(records().today);
  expect(env.calls).toHaveLength(0);
  alert.mockRestore();
});

async function newestMeal() {
  await screen.findByRole('button', { name: '返回首页' });
  return (await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM meals WHERE id NOT IN (?,?) AND deleted_at IS NULL', [mealA, mealB]))!.id;
}

const mealRow = (id: string) => env.deps.db.getFirstAsync<{ deleted_at: number | null }>('SELECT deleted_at FROM meals WHERE id=?', [id]);
const livePhotos = async (id: string) => (await env.deps.db.getFirstAsync<{ n: number }>("SELECT count(*) n FROM meal_photos WHERE meal_id=? AND status!='deleted'", [id]))!.n;

test('重新拍摄 opens the same capture camera; the new photo becomes a new record, then only the unrecognized one is soft-deleted', async () => {
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await open(mealA);
  await act(async () => detail().onRetake());
  expect(camera().stage).toBe('capture');
  expect(camera().uri).toBeNull();
  expect(camera().appendMode).toBe(false);
  expect((await mealRow(mealA))!.deleted_at).toBeNull();
  // 拍下即保存并识别，不再停在预览确认。
  await act(async () => camera().onCapture({ uri: photo, width: 10, height: 10 }));
  await waitFor(() => expect(detail().record?.meal_id).toBeDefined());
  const created = await newestMeal();
  expect((await mealRow(mealA))!.deleted_at).not.toBeNull();
  expect(await livePhotos(mealA)).toBe(0);
  expect((await mealRow(mealB))!.deleted_at).toBeNull();
  expect(await livePhotos(mealB)).toBe(1);
  expect(await livePhotos(created)).toBe(1);
  expect(await env.deps.db.getFirstAsync<{ n: number }>('SELECT count(*) n FROM meals WHERE deleted_at IS NULL')).toEqual({ n: 2 });
  await fireEvent.press(await screen.findByRole('button', { name: '返回上一页' }));
  expect(jest.mocked(MoonlightHome).mock.calls.length).toBeGreaterThan(0);
  expect(env.calls).toHaveLength(0);
});

test('重新拍摄 from the records page returns there; closing the camera keeps the record and later new meals do not delete it', async () => {
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await act(async () => home().onRecords());
  const records = () => jest.mocked(RecordsScreen).mock.calls.at(-1)![0];
  await act(async () => records().onOpenMeal(mealA));
  await waitFor(() => expect(detail().record?.meal_id).toBe(mealA));
  await act(async () => detail().onRetake());
  await act(async () => camera().onClose());
  expect((await mealRow(mealA))!.deleted_at).toBeNull();
  expect(detail().record?.meal_id).toBe(mealA);
  await act(async () => detail().onRetake());
  await act(async () => camera().onCapture({ uri: photo, width: 10, height: 10 }));
  await act(async () => camera().onRecognize());
  await newestMeal();
  expect((await mealRow(mealA))!.deleted_at).not.toBeNull();
  const renders = jest.mocked(RecordsScreen).mock.calls.length;
  await fireEvent.press(await screen.findByRole('button', { name: '返回上一页' }));
  expect(jest.mocked(RecordsScreen).mock.calls.length).toBeGreaterThan(renders);
  expect(records().date).toBe(records().today);
  // A plain new meal afterwards never inherits the retake target.
  await fireEvent.press(screen.getByRole('button', { name: '记录一餐' }));
  await act(async () => camera().onCapture({ uri: photo, width: 10, height: 10 }));
  await act(async () => camera().onRecognize());
  expect((await mealRow(mealB))!.deleted_at).toBeNull();
  expect(env.calls).toHaveLength(0);
});

test('F-05 重新拍摄 rejects the new record when the original is no longer replaceable', async () => {
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await open(mealA);
  await act(async () => detail().onRetake());
  await env.deps.db.runAsync("UPDATE ai_jobs SET state='queued' WHERE meal_id=?", [mealA]);
  await act(async () => camera().onCapture({ uri: photo, width: 10, height: 10 }));
  await act(async () => camera().onRecognize());
  await waitFor(() => expect(camera().message).toContain('原记录状态已变化'));
  expect(detail().record?.meal_id).toBe(mealA);
  expect(await env.deps.db.getFirstAsync('SELECT COUNT(*) n FROM meals WHERE deleted_at IS NULL')).toEqual({ n: 2 });
  expect((await mealRow(mealA))!.deleted_at).toBeNull();
  expect(await livePhotos(mealA)).toBe(1);
  expect(env.calls).toHaveLength(0);
});

const placement = (id: string) => env.deps.db.getFirstAsync<{ id: string; captured_at_utc: number; local_tz_offset_min: number; statistics_date: string; meal_type: string | null; deleted_at: number | null }>(
  'SELECT id, captured_at_utc, local_tz_offset_min, statistics_date, meal_type, deleted_at FROM meals WHERE id=?', [id]);
const slotOf = (row: { captured_at_utc: number; local_tz_offset_min: number; meal_type: string | null }) => periodOf(row.meal_type, formatClock(row.captured_at_utc, row.local_tz_offset_min));

test.each(['camera', 'library'] as const)('the empty-day camera saves %s to the selected statistics day across the 04:00 cutoff', async source => {
  env.clock.t = Date.UTC(2026, 9, 26, 18, 30); // 02:30 on Oct 27 local time, still statistics day Oct 26.
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await act(async () => home().onRecords());
  const records = () => jest.mocked(RecordsScreen).mock.calls.at(-1)![0];
  const day = '2026-10-25';
  await act(async () => records().onSelectDate(day));
  await act(async () => records().onCamera!(records().date));
  expect(camera().stage).toBe('capture');
  if (source === 'camera') {
    await act(async () => camera().onCapture({ uri: photo, width: 10, height: 10 }));
  } else {
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({ canceled: false, assets: [{ uri: photo, width: 10, height: 10 }] });
    await act(async () => camera().onLibrary());
  }
  const row = (await placement(await newestMeal()))!;
  expect(row.statistics_date).toBe(day);
  expect(formatClock(row.captured_at_utc, row.local_tz_offset_min)).toBe('02:30');
  expect((await loadDashboard(env.deps.db, env.clock.t, 480, day)).meals.map(meal => meal.id)).toEqual([row.id]);
  await fireEvent.press(await screen.findByRole('button', { name: '返回上一页' }));
  expect(records().date).toBe(day);
  expect(env.calls).toHaveLength(0);
});

test('重新拍摄 a backfilled historical record keeps its date and slot, soft-deletes it, and records stays on that day', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  // Same fields the album backfill writes: representative captured time on the chosen day.
  await env.deps.db.runAsync("UPDATE meals SET captured_at_utc=?, statistics_date='2026-10-20' WHERE id=?", [backfillCapturedAt('2026-10-20', '晚餐', 480), mealA]);
  env.clock.t += 3 * 3600_000; // shooting now (today, afternoon) must not decide the date or slot
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await act(async () => home().onRecords());
  const records = () => jest.mocked(RecordsScreen).mock.calls.at(-1)![0];
  await act(async () => records().onSelectDate('2026-10-20'));
  await act(async () => records().onOpenMeal(mealA));
  await waitFor(() => expect(detail().record?.meal_id).toBe(mealA));
  await act(async () => detail().onRetake());
  await act(async () => camera().onCapture({ uri: photo, width: 10, height: 10 }));
  // 预览页提示新记录将落到原日期和原餐次。
  await act(async () => camera().onRecognize());
  const created = (await placement(await newestMeal()))!;
  expect(created.statistics_date).toBe('2026-10-20');
  expect(slotOf(created)).toBe('晚餐');
  expect((await placement(mealA))!.deleted_at).not.toBeNull();
  expect(alert).not.toHaveBeenCalledWith('已记录到今天', expect.any(String));
  // Records day list and calendar dots read statistics_date: the new meal is on 2026-10-20 only.
  expect(await mealRepository.listRecordDates(env.deps.db, '2026-10-01', '2026-10-31')).toEqual(['2026-10-20', '2026-10-26']);
  const day = await loadDashboard(env.deps.db, env.deps.now(), 480, '2026-10-20');
  expect(day.meals.map(m => m.id)).toEqual([created.id]);
  expect(periodOf(day.meals[0]!.mealType, formatClock(day.meals[0]!.capturedAt, day.meals[0]!.tzOffset))).toBe('晚餐');
  expect((await loadDashboard(env.deps.db, env.deps.now(), 480, '2026-10-26')).meals.map(m => m.id)).toEqual([mealB]);
  await fireEvent.press(await screen.findByRole('button', { name: '返回上一页' }));
  expect(records().date).toBe('2026-10-20');
  expect(env.calls).toHaveLength(0);
  alert.mockRestore();
});

test('重新拍摄 a record from today keeps its date and the slot the user picked, not the retake time', async () => {
  await mealRepository.setMealType(env.deps.db, mealA, '加餐', env.clock.t);
  const before = (await placement(mealA))!;
  expect(slotOf({ ...before, meal_type: null })).toBe('午餐');
  env.clock.t += 6 * 3600_000; // 18:30 would be 晚餐 if the retake time decided the slot
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await open(mealA);
  await act(async () => detail().onRetake());
  await act(async () => camera().onCapture({ uri: photo, width: 10, height: 10 }));
  await act(async () => camera().onRecognize());
  const created = (await placement(await newestMeal()))!;
  expect(created.statistics_date).toBe(before.statistics_date);
  expect(created.captured_at_utc).toBe(before.captured_at_utc);
  expect(slotOf(created)).toBe('加餐');
  expect((await placement(mealA))!.deleted_at).not.toBeNull();
  expect(env.calls).toHaveLength(0);
});

test('重新拍摄 closed before capturing keeps the old historical record and creates nothing', async () => {
  await env.deps.db.runAsync("UPDATE meals SET captured_at_utc=?, statistics_date='2026-10-20' WHERE id=?", [backfillCapturedAt('2026-10-20', '午餐', 480), mealA]);
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await open(mealA);
  await act(async () => detail().onRetake());
  // 拍下即保存，所以「取消」只剩拍之前关掉相机。
  await act(async () => camera().onClose());
  const kept = (await placement(mealA))!;
  expect(kept.deleted_at).toBeNull();
  expect(kept.statistics_date).toBe('2026-10-20');
  expect(await livePhotos(mealA)).toBe(1);
  expect(await env.deps.db.getFirstAsync<{ n: number }>('SELECT count(*) n FROM meals')).toEqual({ n: 2 });
  expect(detail().record?.meal_id).toBe(mealA);
  expect(env.calls).toHaveLength(0);
});
