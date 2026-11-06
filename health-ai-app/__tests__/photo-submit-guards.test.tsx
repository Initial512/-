import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import App from '../App.tsx';
import { MealCameraScreen } from '../src/features/meals/MealCameraScreen.tsx';
import { MoonlightHome } from '../src/features/dashboard/MoonlightHome.tsx';
import { RecordsScreen } from '../src/features/records/RecordsScreen.tsx';
import { createAppDeps } from '../src/bootstrap/composition.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { makeEnv, TEST_KEY, writeFakePhoto, type TestEnv } from './helpers/nodeAdapters.ts';
import { MoonlightProvider } from '../src/ui/moonlight/theme.tsx';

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
  mockCameraPermissionState = { granted: false, canAskAgain: false };
  mockRequestCameraPermission.mockClear();
});
afterEach(() => env.cleanup());

async function openAppCamera() {
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await fireEvent.press(screen.getByRole('button', { name: '记录一餐' }));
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
  return { started, release: () => release(), calls: () => calls };
}

const tableCount = async (table: 'meals' | 'ai_jobs' | 'job_cost_consents') =>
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

test('repeated recognize presses while a submission is in flight do not create another job', async () => {
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);
  const held = holdNextCompression();
  await openAppCamera();
  jest.mocked(runPendingJobs).mockClear();
  await act(async () => { camera().onCapture({ uri: sourcePhoto, width: 10, height: 10 }); });
  await held.started;
  await waitFor(() => expect(camera().stage).toBe('saving'));
  await act(async () => { camera().onRecognize(); camera().onRecognize(); });
  expect(held.calls()).toBe(1);
  held.release();

  await waitFor(async () => expect(await tableCount('meals')).toBe(2));
  expect(await tableCount('ai_jobs')).toBe(2);
  expect(await tableCount('job_cost_consents')).toBe(1);
  expect(env.calls).toHaveLength(0);
  expect(jest.mocked(runPendingJobs)).toHaveBeenCalledWith(env.deps, expect.objectContaining({ trigger: 'submitted' }));
});

test('canceling the photo review invokes no save or recognition callback and creates no job', async () => {
  const beforeMeals = await tableCount('meals');
  const beforeJobs = await tableCount('ai_jobs');
  const onCancelReview = jest.fn();
  const onRecognize = jest.fn();
  const onSaveLocal = jest.fn();
  await render(<SafeAreaProvider><MoonlightProvider><RealMealCameraScreen uri="file:///synthetic/review.jpg" stage="review"
    hasKey={false} verified={false} message={null} source="camera" onCapture={jest.fn()} onLibrary={jest.fn()} onClose={jest.fn()}
    onCancelReview={onCancelReview} onRecognize={onRecognize} onSaveLocal={onSaveLocal} onAiKey={jest.fn()} /></MoonlightProvider></SafeAreaProvider>);
  await fireEvent.press(screen.getByRole('button', { name: '取消' }));
  expect(onCancelReview).toHaveBeenCalledTimes(1);
  expect(onRecognize).not.toHaveBeenCalled();
  expect(onSaveLocal).not.toHaveBeenCalled();
  expect(await tableCount('meals')).toBe(beforeMeals);
  expect(await tableCount('ai_jobs')).toBe(beforeJobs);
  expect(env.calls).toHaveLength(0);
});

test('camera permission denial leaves capture unavailable and does not create a meal or request', async () => {
  mockCameraPermissionState = { granted: false, canAskAgain: false };
  const beforeMeals = await tableCount('meals');
  const beforeJobs = await tableCount('ai_jobs');
  const onCapture = jest.fn();
  await render(<SafeAreaProvider><MoonlightProvider><RealMealCameraScreen uri={null} stage="capture"
    hasKey={false} verified={false} message={null} source="camera" onCapture={onCapture} onLibrary={jest.fn()} onClose={jest.fn()}
    onCancelReview={jest.fn()} onRecognize={jest.fn()} onSaveLocal={jest.fn()} onAiKey={jest.fn()} /></MoonlightProvider></SafeAreaProvider>);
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
