import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { readFile } from 'node:fs/promises';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import App from '../App.tsx';
import { Alert, AppState } from 'react-native';
import { createRecoveryCoordinator } from '../src/application/recoveryCoordinator.ts';
import { createNativeConfigReader } from '../src/infrastructure/config/nativeConfig.ts';
import { MealCameraScreen } from '../src/features/meals/MealCameraScreen.tsx';
import { MoonlightHome } from '../src/features/dashboard/MoonlightHome.tsx';
import { RecordsScreen } from '../src/features/records/RecordsScreen.tsx';
import { createAppDeps } from '../src/bootstrap/composition.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import * as recognitionTiming from '../src/application/recognitionTiming.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { releaseAndroidPhoto } from '../src/infrastructure/photos/androidPhotoTemp.ts';
import { authorizeJobs } from '../src/infrastructure/persistence/mealRepository.ts';
import { makeEnv, writeFakePhoto, type TestEnv } from './helpers/nodeAdapters.ts';
import { MoonlightProvider } from '../src/ui/moonlight/theme.tsx';

const cameraPhotos = { capture: async () => undefined, release: async () => {} };

let mockCameraPermissionState: { granted: boolean; canAskAgain: boolean } = { granted: false, canAskAgain: false };
const mockRequestCameraPermission = jest.fn(async () => mockCameraPermissionState);
jest.mock('expo-camera', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    CameraView: (props: object) => React.createElement(View, props),
    useCameraPermissions: () => [mockCameraPermissionState, mockRequestCameraPermission, jest.fn()],
  };
});
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-network', () => ({ addNetworkStateListener: () => ({ remove() {} }), getNetworkStateAsync: async () => ({ isConnected: false }) }));
jest.mock('../src/bootstrap/composition.ts', () => ({ createAppDeps: jest.fn() }));
jest.mock('../src/application/jobRunner.ts', () => ({ isQueueRunActive: () => false, runPendingJobs: jest.fn(async () => ({ stopReason: 'done', processed: 0, completed: 0, failed: 0, discarded: 0 })) }));
jest.mock('../src/infrastructure/photos/androidPhotoTemp.ts', () => ({
  ...jest.requireActual<object>('../src/infrastructure/photos/androidPhotoTemp.ts'),
  releaseAndroidPhoto: jest.fn(async () => {}),
}));
jest.mock('../src/features/nativeTest/NativeTestScreen.tsx', () => ({ NativeTestScreen: () => null }));
jest.mock('../src/features/meals/albumThumbnail.ts', () => ({ readAlbumThumbnail: jest.fn(async () => null) }));
jest.mock('react-native-safe-area-context', () => (jest.requireActual('react-native-safe-area-context/jest/mock') as { default: object }).default);
jest.mock('../src/features/records/RecordsScreen.tsx', () => ({ ...jest.requireActual<object>('../src/features/records/RecordsScreen.tsx'), RecordsScreen: jest.fn(() => null) }));
jest.mock('../src/features/dashboard/MoonlightHome.tsx', () => ({ MoonlightHome: jest.fn(() => null) }));
jest.mock('../src/features/meals/MealCameraScreen.tsx', () => ({ MealCameraScreen: jest.fn(() => null) }));

const RealMealCameraScreen = jest.requireActual<typeof import('../src/features/meals/MealCameraScreen.tsx')>('../src/features/meals/MealCameraScreen.tsx').MealCameraScreen;
let env: TestEnv;
let seedMealId: string;
let sourcePhoto: string;
const home = () => jest.mocked(MoonlightHome).mock.calls.at(-1)![0];
const camera = () => jest.mocked(MealCameraScreen).mock.calls.at(-1)![0];
const records = () => jest.mocked(RecordsScreen).mock.calls.at(-1)![0];

beforeEach(async () => {
  env = await makeEnv();
  sourcePhoto = await writeFakePhoto(env.srcDir, 'photo-guard-source.jpg');
  seedMealId = (await submitPhoto(env.deps, {
    clientOpId: 'photo-guard-seed', sourceUri: sourcePhoto, captureSource: 'camera', width: 10, height: 10,
  })).mealId;
  jest.mocked(createAppDeps).mockResolvedValue(env.deps);
  jest.mocked(runPendingJobs).mockClear();
  jest.mocked(MoonlightHome).mockClear();
  jest.mocked(MealCameraScreen).mockClear();
  jest.mocked(RecordsScreen).mockClear();
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockReset();
  jest.mocked(releaseAndroidPhoto).mockClear();
  mockCameraPermissionState = { granted: false, canAskAgain: false };
  mockRequestCameraPermission.mockClear();
});
afterEach(() => env.cleanup());

async function openAppCamera() {
  const view = await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await fireEvent.press(screen.getByRole('button', { name: '记录一餐' }));
  await waitFor(() => expect(jest.mocked(MealCameraScreen)).toHaveBeenCalled());
  return view;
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
  return { started, release: () => release(), calls: () => calls };
}

const tableCount = async (table: 'meals' | 'meal_photos' | 'ai_jobs' | 'job_cost_consents' | 'job_request_attempts') =>
  (await env.deps.db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n;

test('rapid capture taps persist one meal and one queued job', async () => {
  const held = holdNextCompression();
  await openAppCamera();
  await act(async () => { camera().onCapture({ uri: sourcePhoto, width: 10, height: 10 }); });
  await held.started;
  await act(async () => { camera().onCapture({ uri: sourcePhoto, width: 10, height: 10 }); });
  expect(held.calls()).toBe(1);
  held.release();

  await waitFor(async () => expect(await tableCount('meals')).toBe(2));
  expect(await tableCount('ai_jobs')).toBe(2);
  expect(await tableCount('job_cost_consents')).toBe(0);
  expect(env.calls).toHaveLength(0);
  expect(seedMealId).toBeTruthy();
});

test('repeated recognize presses while a submission is in flight do not create another job or send', async () => {
  env.enableAi();
  const held = holdNextCompression();
  await openAppCamera();
  jest.mocked(runPendingJobs).mockClear();
  await act(async () => { camera().onCapture({ uri: sourcePhoto, width: 10, height: 10 }); });
  await held.started;
  await waitFor(() => expect(camera().stage).toBe('saving'));
  const recognize = camera().onRecognize;
  await act(async () => { recognize(); recognize(); });
  expect(held.calls()).toBe(1);
  held.release();

  await waitFor(async () => expect(await tableCount('meals')).toBe(2));
  expect(await tableCount('ai_jobs')).toBe(2);
  expect(await tableCount('job_cost_consents')).toBe(0);
  expect(env.calls).toHaveLength(0);
  expect(jest.mocked(runPendingJobs).mock.calls.filter(([, opts]) => opts?.targetJobId)).toHaveLength(1);
  await act(() => { recognize(); });
  expect(jest.mocked(runPendingJobs).mock.calls.filter(([, opts]) => opts?.targetJobId)).toHaveLength(1);
  expect(await tableCount('meal_photos')).toBe(2);
});

test('Android bounded preview stays display-only while saving and recognition use the original once with confirmedAt', async () => {
  env.enableAi();
  const actual = jest.requireActual<typeof import('../src/application/jobRunner.ts')>('../src/application/jobRunner.ts');
  jest.mocked(runPendingJobs).mockImplementation(actual.runPendingJobs);
  const previewPhoto = await writeFakePhoto(env.srcDir, 'camera-preview-display.jpg', 512);
  const held = holdNextCompression();
  const prepare = jest.spyOn(env.deps, 'prepareImage');
  const timing = jest.spyOn(recognitionTiming, 'startRecognitionTiming');
  try {
    await openAppCamera();
    jest.mocked(runPendingJobs).mockClear();
    const confirmedAt = performance.now();
    await act(() => camera().onCapture({
      uri: sourcePhoto, previewUri: previewPhoto, fileId: 'preview-file', width: 4000, height: 3000,
    }, confirmedAt));
    await held.started;
    await waitFor(() => expect(camera()).toMatchObject({ stage: 'saving', uri: previewPhoto }));
    const recognize = camera().onRecognize;
    await act(async () => { recognize(); recognize(); });
    expect(held.calls()).toBe(1);
    held.release();

    await screen.findByRole('button', { name: '完成记录' });
    const saved = await env.deps.db.getFirstAsync<{ relative_path: string; job_id: string }>(
      `SELECT p.relative_path,j.id AS job_id FROM meals m
       JOIN meal_photos p ON p.meal_id=m.id JOIN ai_jobs j ON j.meal_id=m.id WHERE m.id<>?`, [seedMealId]);
    expect(saved).not.toBeNull();
    expect(await readFile(env.deps.files.toUri(saved!.relative_path))).toEqual(await readFile(sourcePhoto));
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(prepare).toHaveBeenCalledWith(env.deps.files.toUri(saved!.relative_path));
    expect(timing).toHaveBeenCalledTimes(1);
    expect(timing).toHaveBeenCalledWith(env.deps.db, saved!.job_id, confirmedAt, 'camera');
    expect(jest.mocked(runPendingJobs).mock.calls.filter(([, options]) => options?.targetJobId === saved!.job_id)).toHaveLength(1);
    expect(env.calls).toHaveLength(1);
    expect(env.calls[0]?.body).toMatchObject({ operation_id: saved!.job_id });
    expect(releaseAndroidPhoto).toHaveBeenCalledWith('preview-file');
  } finally {
    held.release();
    prepare.mockRestore();
    timing.mockRestore();
    jest.mocked(runPendingJobs).mockImplementation(async () => ({ stopReason: 'done', processed: 0, completed: 0, failed: 0, discarded: 0 }));
  }
});

test('canceling the photo review invokes no save or recognition callback and creates no job', async () => {
  const beforeMeals = await tableCount('meals');
  const beforeJobs = await tableCount('ai_jobs');
  const onCancelReview = jest.fn();
  const onRecognize = jest.fn();
  await render(<SafeAreaProvider><MoonlightProvider><RealMealCameraScreen cameraPhotos={cameraPhotos} uri="file:///synthetic/review.jpg" stage="review"
    message="保存失败" onCapture={jest.fn()} onLibrary={jest.fn()} onClose={jest.fn()}
    onCancelReview={onCancelReview} onRecognize={onRecognize} /></MoonlightProvider></SafeAreaProvider>);
  await fireEvent.press(screen.getAllByRole('button', { name: '关闭照片保存失败' }).at(-1)!);
  expect(onCancelReview).toHaveBeenCalledTimes(1);
  expect(onRecognize).not.toHaveBeenCalled();
  expect(await tableCount('meals')).toBe(beforeMeals);
  expect(await tableCount('ai_jobs')).toBe(beforeJobs);
  expect(env.calls).toHaveLength(0);
});

test('failed-save review cancellation releases the original and preview through the real App route', async () => {
  const beforeMeals = await tableCount('meals');
  const beforeJobs = await tableCount('ai_jobs');
  const previewPhoto = await writeFakePhoto(env.srcDir, 'failed-save-preview.jpg', 512);
  const compress = env.deps.files.compressPhoto;
  env.deps.files.compressPhoto = jest.fn(compress).mockRejectedValueOnce(new Error('disk full'));
  await openAppCamera();
  await act(() => camera().onCapture({ uri: sourcePhoto, previewUri: previewPhoto, fileId: 'review-file' }));
  await waitFor(() => expect(camera()).toMatchObject({
    stage: 'review', message: '保存失败，照片没有留下，请重试。', uri: previewPhoto,
  }));

  await act(() => camera().onCancelReview());
  expect(camera()).toMatchObject({ stage: 'capture', uri: null, message: null });
  expect(releaseAndroidPhoto).toHaveBeenCalledWith('review-file');
  expect(await tableCount('meals')).toBe(beforeMeals);
  expect(await tableCount('ai_jobs')).toBe(beforeJobs);
  expect(env.calls).toHaveLength(0);
});

test('missing generated preview falls back to the readable original and cancellation releases its file group', async () => {
  const beforeMeals = await tableCount('meals');
  const beforeJobs = await tableCount('ai_jobs');
  const compress = env.deps.files.compressPhoto;
  env.deps.files.compressPhoto = jest.fn(compress).mockRejectedValueOnce(new Error('disk full'));
  await openAppCamera();
  await act(() => camera().onCapture({ uri: sourcePhoto, fileId: 'fallback-file' }));
  await waitFor(() => expect(camera()).toMatchObject({ stage: 'review', uri: sourcePhoto }));

  await act(() => camera().onCancelReview());
  expect(camera()).toMatchObject({ stage: 'capture', uri: null });
  expect(releaseAndroidPhoto).toHaveBeenCalledWith('fallback-file');
  expect(await tableCount('meals')).toBe(beforeMeals);
  expect(await tableCount('ai_jobs')).toBe(beforeJobs);
});

test('camera permission denial leaves capture unavailable and does not create a meal or request', async () => {
  mockCameraPermissionState = { granted: false, canAskAgain: false };
  const beforeMeals = await tableCount('meals');
  const beforeJobs = await tableCount('ai_jobs');
  const onCapture = jest.fn();
  await render(<SafeAreaProvider><MoonlightProvider><RealMealCameraScreen cameraPhotos={cameraPhotos} uri={null} stage="capture"
    message={null} onCapture={onCapture} onLibrary={jest.fn()} onClose={jest.fn()}
    onCancelReview={jest.fn()} onRecognize={jest.fn()} /></MoonlightProvider></SafeAreaProvider>);
  expect(screen.getByText(/需要相机权限/)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '关闭相机' }));
  expect(mockRequestCameraPermission).not.toHaveBeenCalled();
  expect(onCapture).not.toHaveBeenCalled();
  expect(await tableCount('meals')).toBe(beforeMeals);
  expect(await tableCount('ai_jobs')).toBe(beforeJobs);
  expect(env.calls).toHaveLength(0);
});

test('overlapping album picker taps open the system picker only once', async () => {
  let finishPicker!: (result: ImagePicker.ImagePickerResult) => void;
  const pickerPending = new Promise<ImagePicker.ImagePickerResult>((resolve) => { finishPicker = resolve; });
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockReturnValueOnce(pickerPending);
  const beforeMeals = await tableCount('meals');
  const beforeJobs = await tableCount('ai_jobs');
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await act(async () => home().onRecords());
  await waitFor(() => expect(jest.mocked(RecordsScreen)).toHaveBeenCalled());
  await act(async () => { records().onLibrary(); records().onLibrary(); });
  expect(jest.mocked(ImagePicker.launchImageLibraryAsync)).toHaveBeenCalledTimes(1);
  finishPicker({ canceled: true, assets: null });
  await act(async () => { await pickerPending; });
  expect(await tableCount('meals')).toBe(beforeMeals);
  expect(await tableCount('ai_jobs')).toBe(beforeJobs);
  expect(env.calls).toHaveLength(0);
});

test('a requestable camera permission denied by the system never makes a photo submission', async () => {
  mockCameraPermissionState = { granted: false, canAskAgain: true };
  mockRequestCameraPermission.mockResolvedValueOnce({ granted: false, canAskAgain: false });
  const onCapture = jest.fn();
  const onRecognize = jest.fn();
  await render(<SafeAreaProvider><MoonlightProvider><RealMealCameraScreen cameraPhotos={cameraPhotos} uri={null} stage="capture"
    message={null} onCapture={onCapture} onLibrary={jest.fn()} onClose={jest.fn()}
    onCancelReview={jest.fn()} onRecognize={onRecognize} /></MoonlightProvider></SafeAreaProvider>);
  await waitFor(() => expect(mockRequestCameraPermission).toHaveBeenCalledTimes(1));
  expect(screen.getByText(/需要相机权限/)).toBeTruthy();
  expect(onCapture).not.toHaveBeenCalled();
  expect(onRecognize).not.toHaveBeenCalled();
  expect(await tableCount('meals')).toBe(1);
  expect(await tableCount('ai_jobs')).toBe(1);
  expect(await tableCount('job_cost_consents')).toBe(0);
});

test('album cancellation releases the lock and keeps the open camera in capture mode', async () => {
  const picker = jest.mocked(ImagePicker.launchImageLibraryAsync);
  picker.mockResolvedValue({ canceled: true, assets: null });
  await openAppCamera();
  await act(() => camera().onLibrary());
  await act(() => camera().onLibrary());
  expect(picker).toHaveBeenCalledTimes(2);
  expect(camera().stage).toBe('capture');
  expect(camera().uri).toBeNull();
  expect(await tableCount('meals')).toBe(1);
  expect(await tableCount('ai_jobs')).toBe(1);
  expect(await tableCount('job_cost_consents')).toBe(0);
});

test('a capture callback from a closed camera cannot submit into a reopened camera', async () => {
  await openAppCamera();
  const previous = camera();
  await act(() => previous.onClose());
  await fireEvent.press(screen.getByRole('button', { name: '记录一餐' }));
  await act(() => previous.onCapture({ uri: sourcePhoto, previewUri: 'file:///late.preview.jpg', fileId: 'late-file' }));
  expect(camera().stage).toBe('capture');
  expect(releaseAndroidPhoto).toHaveBeenCalledWith('late-file');
  expect(await tableCount('meal_photos')).toBe(1);
  expect(await tableCount('ai_jobs')).toBe(1);
});

test.each(['navigation', 'unmount'] as const)('late album selection after %s never persists or authorizes a photo', async (exit) => {
  let finishPicker!: (result: ImagePicker.ImagePickerResult) => void;
  const pickerPending = new Promise<ImagePicker.ImagePickerResult>((resolve) => { finishPicker = resolve; });
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockReturnValueOnce(pickerPending);
  const view = exit === 'unmount' ? await openAppCamera() : await render(<App />);
  if (exit === 'navigation') {
    await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
    await act(() => home().onRecords());
    await waitFor(() => expect(jest.mocked(RecordsScreen)).toHaveBeenCalled());
    await act(() => records().onLibrary());
  } else {
    await act(() => camera().onLibrary());
  }
  expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(1);
  if (exit === 'navigation') await act(() => records().onBack());
  else await view.unmount();
  jest.mocked(MealCameraScreen).mockClear();
  await act(async () => {
    finishPicker({ canceled: false, assets: [{ uri: sourcePhoto, width: 10, height: 10 }] });
    await pickerPending;
  });
  expect(MealCameraScreen).not.toHaveBeenCalled();
  expect(screen.queryByText('补记日期与餐次')).toBeNull();
  expect(await tableCount('meal_photos')).toBe(1);
  expect(await tableCount('ai_jobs')).toBe(1);
  expect(await tableCount('job_cost_consents')).toBe(0);
  expect(env.calls).toHaveLength(0);
});

test('failed photo storage returns to review, cleans temporary files and retries only once', async () => {
  const filesBefore = (await env.deps.files.listAllPhotos()).sort();
  const compress = env.deps.files.compressPhoto;
  const compressAttempt = jest.fn(compress).mockRejectedValueOnce(new Error('disk full'));
  env.deps.files.compressPhoto = compressAttempt;
  await openAppCamera();
  await act(() => camera().onCapture({ uri: sourcePhoto }));
  await waitFor(() => expect(camera()).toMatchObject({
    stage: 'review', message: '保存失败，照片没有留下，请重试。', uri: sourcePhoto,
  }));
  expect((await env.deps.files.listAllPhotos()).sort()).toEqual(filesBefore);
  expect(await tableCount('meals')).toBe(1);
  expect(await tableCount('meal_photos')).toBe(1);
  expect(await tableCount('ai_jobs')).toBe(1);
  const retry = camera().onRecognize;
  await act(() => { retry(); retry(); });
  await waitFor(async () => expect(await tableCount('meals')).toBe(2));
  expect(await tableCount('ai_jobs')).toBe(2);
  expect(await tableCount('meal_photos')).toBe(2);
  expect(await tableCount('job_cost_consents')).toBe(0);
  expect(compressAttempt).toHaveBeenCalledTimes(2);
  expect(env.calls).toHaveLength(0);
});

test('a save already in progress finishes after unmount and then releases the original and preview without recognition', async () => {
  env.enableAi();
  const previewPhoto = await writeFakePhoto(env.srcDir, 'unmount-preview.jpg', 512);
  const held = holdNextCompression();
  const view = await openAppCamera();
  jest.mocked(runPendingJobs).mockClear();
  await act(() => camera().onCapture({ uri: sourcePhoto, previewUri: previewPhoto, fileId: 'unmount-file' }));
  await held.started;
  expect(camera()).toMatchObject({ stage: 'saving', uri: previewPhoto });
  await view.unmount();
  expect(releaseAndroidPhoto).not.toHaveBeenCalledWith('unmount-file');
  held.release();
  await waitFor(async () => expect(await tableCount('meals')).toBe(2));
  expect(await tableCount('meal_photos')).toBe(2);
  expect(await tableCount('ai_jobs')).toBe(2);
  expect(await tableCount('job_cost_consents')).toBe(0);
  expect(runPendingJobs).not.toHaveBeenCalled();
  expect(releaseAndroidPhoto).toHaveBeenCalledWith('unmount-file');
  expect(env.calls).toHaveLength(0);
});

test('an App capture without a Key keeps a local photo and an unauthorized queued task after Key setup', async () => {
  await openAppCamera();
  await act(() => camera().onCapture({ uri: sourcePhoto }));
  await screen.findByRole('button', { name: '返回首页' });
  const photo = await env.deps.db.getFirstAsync<{ state: string; relative_path: string }>(
    'SELECT j.state, p.relative_path FROM ai_jobs j JOIN meal_photos p ON p.id = j.photo_id WHERE j.meal_id != ?', [seedMealId]);
  expect(photo?.state).toBe('queued');
  expect(await env.deps.files.exists(photo!.relative_path)).toBe(true);
  expect(await tableCount('job_cost_consents')).toBe(0);
  env.enableAi();
  const actual = jest.requireActual<typeof import('../src/application/jobRunner.ts')>('../src/application/jobRunner.ts');
  for (const trigger of ['key_verified', 'app_resume', 'network_restored']) {
    expect((await actual.runPendingJobs(env.deps, { trigger })).processed).toBe(0);
  }
  expect(await tableCount('job_cost_consents')).toBe(0);
  expect(await tableCount('job_request_attempts')).toBe(0);
  expect(env.calls).toHaveLength(0);
});

test('a Key snapshot refreshed while the picker is open cannot upgrade a local-only selection', async () => {
  let finishPicker!: (result: ImagePicker.ImagePickerResult) => void;
  const pending = new Promise<ImagePicker.ImagePickerResult>((resolve) => { finishPicker = resolve; });
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockReturnValueOnce(pending);
  await openAppCamera();
  expect(home().hasKey).toBe(false);
  await act(() => camera().onLibrary());
  env.enableAi();
  await act(() => home().onReload?.());
  await waitFor(() => expect(home().hasKey).toBe(true));
  await act(async () => {
    finishPicker({ canceled: false, assets: [{ uri: sourcePhoto, width: 10, height: 10 }] });
    await pending;
  });
  await screen.findByRole('button', { name: '返回首页' });
  expect(await tableCount('meal_photos')).toBe(2);
  expect(await tableCount('ai_jobs')).toBe(2);
  expect(await tableCount('job_cost_consents')).toBe(0);
  expect(jest.mocked(runPendingJobs).mock.calls.filter(([, opts]) => opts?.trigger === 'submitted')).toHaveLength(0);
  expect(env.calls).toHaveLength(0);
});

test('album replacement preserves the meal day and slot after crossing time zones', async () => {
  const originalTime = env.clock.t; // 10月26日 12:30 at UTC+8
  await env.deps.db.runAsync("UPDATE meals SET meal_type='晚餐' WHERE id=?", [seedMealId]);
  await env.deps.db.runAsync("UPDATE ai_jobs SET state='failed_final' WHERE meal_id=?", [seedMealId]);
  env.clock.t = originalTime + 60_000;
  env.deps.tzOffsetMin = () => -420;
  const replacementTime = Date.UTC(2026, 9, 27, 1, 30); // 10月26日 18:30 at UTC−7
  expect(replacementTime).toBeGreaterThan(env.clock.t);
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({
    canceled: false, assets: [{ uri: sourcePhoto, width: 10, height: 10 }],
  });

  await render(<App />);
  await waitFor(() => expect(MoonlightHome).toHaveBeenCalled());
  await act(() => home().onOpenMeal(seedMealId));
  await fireEvent.press(await screen.findByRole('button', { name: '重新拍摄' }));
  await waitFor(() => expect(MealCameraScreen).toHaveBeenCalled());
  await act(() => camera().onLibrary());
  await screen.findByRole('button', { name: '返回首页' });

  const replaced = await env.deps.db.getFirstAsync(
    `SELECT old.deleted_at, new.statistics_date, new.meal_type, new.captured_at_utc,
      p.capture_source, j.state, r.status
     FROM retake_operations r
     JOIN meals old ON old.id=r.old_meal_id JOIN meals new ON new.id=r.new_meal_id
     JOIN meal_photos p ON p.id=r.photo_id JOIN ai_jobs j ON j.id=r.job_id
     WHERE old.id=?`, [seedMealId]);
  expect(replaced).toMatchObject({ deleted_at: env.clock.t, statistics_date: '2026-10-26',
    meal_type: '晚餐', captured_at_utc: replacementTime, capture_source: 'library', state: 'queued', status: 'completed' });
  expect(await tableCount('job_cost_consents')).toBe(0);
});

test('camera retake displays the preview but persists and releases the original file group', async () => {
  await env.deps.db.runAsync("UPDATE ai_jobs SET state='failed_final' WHERE meal_id=?", [seedMealId]);
  const previewPhoto = await writeFakePhoto(env.srcDir, 'retake-preview.jpg', 512);
  await render(<App />);
  await waitFor(() => expect(MoonlightHome).toHaveBeenCalled());
  await act(() => home().onOpenMeal(seedMealId));
  await fireEvent.press(await screen.findByRole('button', { name: '重新拍摄' }));
  await waitFor(() => expect(MealCameraScreen).toHaveBeenCalled());
  const held = holdNextCompression();
  await act(() => camera().onCapture({ uri: sourcePhoto, previewUri: previewPhoto, fileId: 'retake-file' }));
  await held.started;
  expect(camera()).toMatchObject({ stage: 'saving', uri: previewPhoto });
  held.release();
  await screen.findByRole('button', { name: '返回首页' });

  const replacement = await env.deps.db.getFirstAsync<{ relative_path: string }>(
    'SELECT p.relative_path FROM retake_operations r JOIN meal_photos p ON p.id=r.photo_id WHERE r.old_meal_id=?', [seedMealId]);
  expect(replacement).not.toBeNull();
  expect(await readFile(env.deps.files.toUri(replacement!.relative_path))).toEqual(await readFile(sourcePhoto));
  expect(releaseAndroidPhoto).toHaveBeenCalledWith('retake-file');
});

test('records album backfill keeps the selection open until the chosen meal time arrives', async () => {
  const compress = jest.spyOn(env.deps.files, 'compressPhoto');
  try {
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({
      canceled: false, assets: [{ uri: sourcePhoto, width: 10, height: 10 }],
    });
    await render(<App />);
    await waitFor(() => expect(MoonlightHome).toHaveBeenCalled());
    await act(() => home().onRecords());
    await waitFor(() => expect(RecordsScreen).toHaveBeenCalled());
    await act(() => records().onLibrary());
    await fireEvent.press(screen.getByRole('button', { name: '晚餐' }));
    await fireEvent.press(screen.getByRole('button', { name: '确认补记 10月26日' }));

    expect(screen.getByRole('alert')).toHaveTextContent('这一餐的时间 18:30 还没到，暂时不能补记');
    expect(screen.getByText('补记日期与餐次')).toBeTruthy();
    expect(compress).not.toHaveBeenCalled();
    expect(await tableCount('meals')).toBe(1);
    expect(await tableCount('meal_photos')).toBe(1);
    expect(await tableCount('ai_jobs')).toBe(1);

    env.clock.t = Date.UTC(2026, 9, 26, 10, 30);
    await fireEvent.press(screen.getByRole('button', { name: '确认补记 10月26日' }));
    await screen.findByRole('button', { name: '返回首页' });
    expect(compress).toHaveBeenCalledTimes(1);
    expect(await tableCount('ai_jobs')).toBe(2);
  } finally { compress.mockRestore(); }
});

test('records album backfill keeps the selected historical date and meal slot without authorizing a job', async () => {
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({
    canceled: false, assets: [{ uri: sourcePhoto, width: 10, height: 10 }],
  });
  await render(<App />);
  await waitFor(() => expect(MoonlightHome).toHaveBeenCalled());
  await act(() => home().onRecords());
  await waitFor(() => expect(RecordsScreen).toHaveBeenCalled());
  await act(() => records().onLibrary());
  expect(screen.getByText('补记日期与餐次')).toBeTruthy();
  expect(await tableCount('meal_photos')).toBe(1);
  await fireEvent.press(screen.getByRole('button', { name: /^10月25日/ }));
  await fireEvent.press(screen.getByRole('button', { name: '晚餐' }));
  await fireEvent.press(screen.getByRole('button', { name: '确认补记 10月25日' }));
  await screen.findByRole('button', { name: '返回首页' });
  expect(screen.queryByText('补记日期与餐次')).toBeNull();
  expect(await env.deps.db.getFirstAsync(
    'SELECT m.statistics_date, m.captured_at_utc, j.state FROM meals m JOIN ai_jobs j ON j.meal_id=m.id WHERE m.id != ?',
    [seedMealId],
  )).toMatchObject({ statistics_date: '2026-10-25', captured_at_utc: Date.UTC(2026, 9, 25, 10, 30), state: 'queued' });
  expect(await tableCount('meal_photos')).toBe(2);
  expect(await tableCount('job_cost_consents')).toBe(0);
  expect(await tableCount('job_request_attempts')).toBe(0);
  expect(env.calls).toHaveLength(0);
});


test('persisted capture stays local across startup and foreground recovery, even after a separate authorization', async () => {
  env.enableAi();
  let resumeSequence = 1;
  let lifecycleSequence = 1;
  let processId = 'first-process';
  const read = createNativeConfigReader({ getSnapshot: async (requestId) => ({
    requestId, version: 1, valid: true, state: 'resumed', processId,
    fontScale: 1, activitySequence: 1, lifecycleSequence, resumeSequence,
    configurationSequence: 1, capturedAtElapsedMs: lifecycleSequence,
  }) });
  env.deps.recovery = createRecoveryCoordinator(env.deps.db, read);
  const actual = jest.requireActual<typeof import('../src/application/jobRunner.ts')>('../src/application/jobRunner.ts');
  jest.mocked(runPendingJobs).mockImplementation(actual.runPendingJobs);
  const previousAppState = AppState.currentState;
  AppState.currentState = 'active';
  let listener: ((state: 'active' | 'background') => void) | undefined;
  const appState = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, callback) => {
    listener = callback as typeof listener;
    return { remove: () => { listener = undefined; } };
  });
  try {
    const held = holdNextCompression();
    const view = await openAppCamera();
    await waitFor(() => expect(runPendingJobs).toHaveBeenCalledWith(env.deps, expect.objectContaining({ trigger: 'app_start', localOnly: true })));
    await act(() => camera().onCapture({ uri: sourcePhoto }));
    await held.started;
    await view.unmount();
    jest.mocked(runPendingJobs).mockClear();
    jest.mocked(MealCameraScreen).mockClear();
    held.release();
    await waitFor(async () => expect(await tableCount('meals')).toBe(2));
    expect(await tableCount('job_cost_consents')).toBe(0);
    expect(MealCameraScreen).not.toHaveBeenCalled();
    expect(runPendingJobs).not.toHaveBeenCalled();
    expect(env.calls).toHaveLength(0);
    expect(await tableCount('job_request_attempts')).toBe(0);
    const queued = await env.deps.db.getFirstAsync<{ id: string }>(
      "SELECT id FROM ai_jobs WHERE meal_id<>? AND state='queued' ORDER BY created_at DESC LIMIT 1", [seedMealId]);
    expect(queued?.id).toBeTruthy();

    processId = 'second-process';
    const newRead = createNativeConfigReader({ getSnapshot: async (requestId) => ({
      requestId, version: 1, valid: true, state: 'resumed', processId,
      fontScale: 1, activitySequence: 1, lifecycleSequence, resumeSequence,
      configurationSequence: 1, capturedAtElapsedMs: lifecycleSequence,
    }) });
    env.deps.recovery = createRecoveryCoordinator(env.deps.db, newRead);
    jest.mocked(MoonlightHome).mockClear();
    const reopened = await render(<App />);
    await waitFor(() => expect(MoonlightHome).toHaveBeenCalled());
    await waitFor(() => expect(runPendingJobs).toHaveBeenCalledWith(env.deps, expect.objectContaining({ trigger: 'app_start' })));
    expect(env.calls).toHaveLength(0);
    expect(await tableCount('job_request_attempts')).toBe(0);
    expect(await tableCount('job_cost_consents')).toBe(0);

    // 用户在同一次启动后单独确认费用，才允许继续处理这个匹配任务。
    const instance = await env.deps.visionGateway?.identity();
    await authorizeJobs(env.deps.db, [queued!.id], instance!, env.clock.t, 'manual');
    await waitFor(async () => expect(await tableCount('job_cost_consents')).toBe(1));

    lifecycleSequence = 3;
    resumeSequence = 2;
    await act(() => {
      expect(listener).toBeDefined();
      AppState.currentState = 'background';
      listener?.('background');
      AppState.currentState = 'active';
      listener?.('active');
    });
    await waitFor(() => expect(runPendingJobs).toHaveBeenCalledWith(env.deps, expect.objectContaining({ trigger: 'app_resume', localOnly: true })));
    await act(async () => { await jest.mocked(runPendingJobs).mock.results.at(-1)?.value; });
    await act(async () => { await actual.runPendingJobs(env.deps, { localOnly: true, trigger: 'network_restored' }); });
    expect(env.calls).toHaveLength(0);
    expect(await tableCount('job_request_attempts')).toBe(0);
    expect(await env.deps.db.getFirstAsync('SELECT state FROM ai_jobs WHERE meal_id=?', [seedMealId])).toMatchObject({ state: 'queued' });
    expect(await tableCount('job_cost_consents')).toBe(1);
    await reopened.unmount();
  } finally {
    appState.mockRestore();
    AppState.currentState = previousAppState;
    jest.mocked(runPendingJobs).mockImplementation(async () => ({ stopReason: 'done', processed: 0, completed: 0, failed: 0, discarded: 0 }));
  }
});


test('oversized image import reports its specific error without creating a meal', async () => {
  const appState = jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() });
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  try {
    await openAppCamera();
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockRejectedValueOnce(Object.assign(new Error('oversized'), { code: 'E_IMAGE_TOO_LARGE' }));
    await act(() => camera().onLibrary());
    await waitFor(() => expect(alert).toHaveBeenCalledWith('照片尺寸过大', '请选择尺寸较小的照片。'));
    expect(await tableCount('meals')).toBe(1);
  } finally { alert.mockRestore(); appState.mockRestore(); }
});
