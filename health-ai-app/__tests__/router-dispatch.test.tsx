import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import App from '../App.tsx';
import { MoonlightHome } from '../src/features/dashboard/MoonlightHome.tsx';
import { ExerciseScreen } from '../src/features/dashboard/ExerciseScreen.tsx';
import { HealthProfileScreen } from '../src/features/health/HealthProfileScreen.tsx';
import { MeScreen } from '../src/features/me/StaticScreens.tsx';
import { RecordsScreen } from '../src/features/records/RecordsScreen.tsx';
import { MealCameraScreen } from '../src/features/meals/MealCameraScreen.tsx';
import { createAppDeps } from '../src/bootstrap/composition.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { makeEnv, writeFakePhoto, type TestEnv } from './helpers/nodeAdapters.ts';

let mockInternalBuild = false;
jest.mock('../src/app/featureFlags.ts', () => {
  const actual = jest.requireActual<object>('../src/app/featureFlags.ts');
  return { ...actual, isInternalBuild: () => mockInternalBuild };
});
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-network', () => ({ addNetworkStateListener: () => ({ remove() {} }), getNetworkStateAsync: async () => ({ isConnected: false }) }));
jest.mock('../src/bootstrap/composition.ts', () => ({ createAppDeps: jest.fn() }));
jest.mock('../src/application/jobRunner.ts', () => ({ isQueueRunActive: () => false, runPendingJobs: jest.fn(async () => ({ stopReason: 'done', processed: 0, completed: 0, failed: 0, discarded: 0 })) }));
jest.mock('../src/features/nativeTest/NativeTestScreen.tsx', () => ({ NativeTestScreen: () => null }));
jest.mock('react-native-safe-area-context', () => (jest.requireActual('react-native-safe-area-context/jest/mock') as { default: object }).default);
jest.mock('../src/features/records/RecordsScreen.tsx', () => ({ ...jest.requireActual<object>('../src/features/records/RecordsScreen.tsx'), RecordsScreen: jest.fn(() => null) }));
jest.mock('../src/features/dashboard/MoonlightHome.tsx', () => ({ MoonlightHome: jest.fn(() => null) }));
jest.mock('../src/features/dashboard/ExerciseScreen.tsx', () => ({ ExerciseScreen: jest.fn(() => null) }));
jest.mock('../src/features/health/HealthProfileScreen.tsx', () => ({ HealthProfileScreen: jest.fn(() => null) }));
jest.mock('../src/features/me/StaticScreens.tsx', () => ({ MeScreen: jest.fn(() => null), PrivacyScreen: jest.fn(() => null), WelcomeScreen: jest.fn(() => null) }));
jest.mock('../src/features/internal/InternalDiagnosticsScreen.tsx', () => ({ InternalDiagnosticsScreen: jest.fn(() => null) }));
jest.mock('../src/features/meals/MealResultScreen.tsx', () => ({ MealResultScreen: jest.fn(() => null) }));
jest.mock('../src/features/meals/MealCameraScreen.tsx', () => ({ MealCameraScreen: jest.fn(() => null) }));

let env: TestEnv;
const home = () => jest.mocked(MoonlightHome).mock.calls.at(-1)![0];
const me = () => jest.mocked(MeScreen).mock.calls.at(-1)![0];
const records = () => jest.mocked(RecordsScreen).mock.calls.at(-1)![0];
const health = () => jest.mocked(HealthProfileScreen).mock.calls.at(-1)![0];

beforeEach(async () => {
  mockInternalBuild = false;
  env = await makeEnv();
  await submitPhoto(env.deps, {
    clientOpId: 'router-seed', sourceUri: await writeFakePhoto(env.srcDir, 'router-seed.jpg'), captureSource: 'camera', width: 10, height: 10,
  });
  jest.mocked(createAppDeps).mockResolvedValue(env.deps);
  for (const component of [MoonlightHome, ExerciseScreen, HealthProfileScreen, MeScreen, RecordsScreen, MealCameraScreen]) {
    jest.mocked(component).mockClear();
  }
  jest.mocked(runPendingJobs).mockClear();
});
afterEach(() => { env.cleanup(); mockInternalBuild = false; });

test('the existing App dispatches records, exercise, health step, and internal fallback routes', async () => {
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());

  await act(async () => home().onRecords());
  await waitFor(() => expect(jest.mocked(RecordsScreen)).toHaveBeenCalled());
  expect(records().date).toBe('2026-10-26');
  await act(async () => records().onBack());

  await fireEvent.press(screen.getByRole('button', { name: '运动' }));
  await waitFor(() => expect(jest.mocked(ExerciseScreen)).toHaveBeenCalled());

  await fireEvent.press(screen.getByRole('button', { name: '我的' }));
  await waitFor(() => expect(jest.mocked(MeScreen)).toHaveBeenCalled());
  await act(async () => me().onEditProfile?.(3));
  await waitFor(() => expect(jest.mocked(HealthProfileScreen)).toHaveBeenCalled());
  expect(health().initialStep).toBe(3);
  await act(async () => health().onExit());

  await waitFor(() => expect(jest.mocked(MeScreen)).toHaveBeenCalled());
  // Simulate opening an internal route in an internal build, then loading it under a production flag.
  // The gate itself remains real; the production route branch must fall back to MeScreen.
  await act(async () => {
    mockInternalBuild = true;
    me().onOpen('internal');
    mockInternalBuild = false;
  });
  await waitFor(() => expect(jest.mocked(MeScreen).mock.calls.length).toBeGreaterThan(2));
  expect(jest.mocked(MeScreen).mock.calls.at(-1)?.[0].onSettings).toBeDefined();
});
