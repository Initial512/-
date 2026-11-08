import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import App from '../../App.tsx';
import { MoonlightHome } from '../../src/features/dashboard/MoonlightHome.tsx';
import { MeScreen } from '../../src/features/me/StaticScreens.tsx';
import { createAppDeps } from '../../src/bootstrap/composition.ts';
import { saveHealthProfile } from '../../src/infrastructure/persistence/healthRepository.ts';
import { makeEnv, type TestEnv } from '../helpers/nodeAdapters.ts';

let mockInternalBuild = false;
jest.mock('../../src/config/featureFlags.ts', () => {
  const actual = jest.requireActual<object>('../../src/config/featureFlags.ts');
  return { ...actual, isInternalBuild: () => mockInternalBuild };
});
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
jest.mock('../../src/features/dashboard/ExerciseScreen.tsx', () => ({ ExerciseScreen: jest.fn(() => null) }));
jest.mock('../../src/features/me/StaticScreens.tsx', () => ({ MeScreen: jest.fn(() => null), PrivacyScreen: jest.fn(() => null), WelcomeScreen: jest.fn(() => null) }));
jest.mock('../../src/features/internal/InternalDiagnosticsScreen.tsx', () => ({ InternalDiagnosticsScreen: jest.fn(() => null) }));
jest.mock('../../src/features/meals/MealResultScreen.tsx', () => ({ MealResultScreen: jest.fn(() => null) }));
jest.mock('../../src/features/meals/MealCameraScreen.tsx', () => ({ MealCameraScreen: jest.fn(() => null) }));
jest.mock('../../src/features/records/RecordsScreen.tsx', () => ({ RecordsScreen: jest.fn(() => null) }));

/** HealthProfileScreen 与本文件都保持真实实现：验证 AppRouter → createHealthPlanning → planning.read 的完整链路。 */
const PROFILE = { sex: 'male' as const, age: 30, heightCm: 170, weightKg: 70, activity: 'moderate' as const, goal: 'maintain' as const, healthScope: 'general' as const };

let env: TestEnv;
const me = () => jest.mocked(MeScreen).mock.calls.at(-1)![0];

beforeEach(async () => {
  mockInternalBuild = false;
  env = await makeEnv();
  await saveHealthProfile(env.deps.db, PROFILE, null, env.clock.t);
  jest.mocked(createAppDeps).mockResolvedValue(env.deps);
});

afterEach(() => {
  env.cleanup();
  mockInternalBuild = false;
});

/** 启动 App 并停在「我的」页；档案页此时还没挂载，便于在导航前注入故障。 */
async function bootToMeTab() {
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await fireEvent.press(screen.getByRole('button', { name: '我的' }));
  await waitFor(() => expect(jest.mocked(MeScreen)).toHaveBeenCalled());
}

test('AppRouter 注入的 planning 通过真实 SQLite 读回健康档案', async () => {
  await bootToMeTab();
  await act(async () => me().onOpen('health'));

  const age = await screen.findByLabelText('年龄，30 岁，编辑相关资料');
  expect(age).toBeTruthy();
  expect(screen.getByLabelText('身高，170 cm，编辑相关资料')).toBeTruthy();
  expect(screen.getByLabelText('体重，70.0 kg，编辑相关资料')).toBeTruthy();
  // 目标未确认时档案概览保持原样文案，说明读回的是完整 PlanningState 而不只是档案行。
  expect(screen.getByLabelText('已确认目标，尚未确认，编辑相关资料')).toBeTruthy();
  expect(screen.getByRole('button', { name: '编辑档案' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '返回首页' }));
  expect(screen.queryByText('健康档案与目标')).toBeNull();
  expect(screen.getByRole('button', { name: '首页' }).props.accessibilityState.selected).toBe(true);
});

test('档案读取失败时显示错误，重试后恢复为可读状态', async () => {
  await bootToMeTab();
  const spy = jest.spyOn(env.deps.db, 'readTransaction').mockRejectedValueOnce(new Error('db unavailable'));
  await act(async () => me().onOpen('health'));

  expect(await screen.findByText('本地档案读取失败，请重试。')).toBeTruthy();
  spy.mockRestore();

  await fireEvent.press(screen.getByRole('button', { name: '重试读取' }));
  expect(await screen.findByLabelText('年龄，30 岁，编辑相关资料')).toBeTruthy();
});
