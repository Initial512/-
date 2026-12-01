import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AppState, BackHandler } from 'react-native';
import { getNetworkStateAsync } from 'expo-network';
import { useBackInterceptor } from '../src/ui/navigation/BackContext.tsx';
import App from '../App.tsx';
import { MoonlightHome } from '../src/features/dashboard/MoonlightHome.tsx';
import { RecipesScreen } from '../src/features/recipes/RecipesScreen.tsx';
import { RecipeDetailScreen } from '../src/features/recipes/RecipeDetailScreen.tsx';
import { HealthProfileScreen } from '../src/features/health/HealthProfileScreen.tsx';
import { MeScreen } from '../src/features/me/StaticScreens.tsx';
import { RecordsScreen } from '../src/features/records/RecordsScreen.tsx';
import { InternalDiagnosticsScreen } from '../src/features/internal/InternalDiagnosticsScreen.tsx';
import { MealResultScreen } from '../src/features/meals/MealResultScreen.tsx';
import { MealCameraScreen } from '../src/features/meals/MealCameraScreen.tsx';
import { createAppDeps } from '../src/bootstrap/composition.ts';
import type { CloudSyncController, CloudSyncStatus } from '../src/application/cloudSync.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { makeEnv, writeFakePhoto, type TestEnv } from './helpers/nodeAdapters.ts';

let mockInternalBuild = false;
jest.mock('../src/config/featureFlags.ts', () => {
  const actual = jest.requireActual<object>('../src/config/featureFlags.ts');
  return { ...actual, isInternalBuild: () => mockInternalBuild };
});
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-network', () => ({ addNetworkStateListener: () => ({ remove() {} }), getNetworkStateAsync: jest.fn(async () => ({ isConnected: false })) }));
jest.mock('../src/bootstrap/composition.ts', () => ({ createAppDeps: jest.fn() }));
jest.mock('../src/application/jobRunner.ts', () => ({ isQueueRunActive: () => false, runPendingJobs: jest.fn(async () => ({ stopReason: 'done', processed: 0, completed: 0, failed: 0, discarded: 0 })) }));
jest.mock('../src/features/nativeTest/NativeTestScreen.tsx', () => ({ NativeTestScreen: () => null }));
jest.mock('react-native-safe-area-context', () => (jest.requireActual('react-native-safe-area-context/jest/mock') as { default: object }).default);
jest.mock('../src/features/records/RecordsScreen.tsx', () => ({ ...jest.requireActual<object>('../src/features/records/RecordsScreen.tsx'), RecordsScreen: jest.fn(() => null) }));
jest.mock('../src/features/dashboard/MoonlightHome.tsx', () => ({ MoonlightHome: jest.fn(() => null) }));
jest.mock('../src/features/recipes/RecipesScreen.tsx', () => ({ RecipesScreen: jest.fn(() => null) }));
jest.mock('../src/features/recipes/RecipeDetailScreen.tsx', () => ({ RecipeDetailScreen: jest.fn(() => null) }));
jest.mock('../src/features/health/HealthProfileScreen.tsx', () => ({ HealthProfileScreen: jest.fn(() => null) }));
jest.mock('../src/features/me/StaticScreens.tsx', () => ({ MeScreen: jest.fn(() => null), PrivacyScreen: jest.fn(() => null), WelcomeScreen: jest.fn(() => null) }));
jest.mock('../src/features/internal/InternalDiagnosticsScreen.tsx', () => ({ InternalDiagnosticsScreen: jest.fn(() => null) }));
jest.mock('../src/features/meals/MealResultScreen.tsx', () => ({ MealResultScreen: jest.fn(() => null) }));
jest.mock('../src/features/meals/MealCameraScreen.tsx', () => ({ MealCameraScreen: jest.fn(() => null) }));

let env: TestEnv;
let mealId: string;
const home = () => jest.mocked(MoonlightHome).mock.calls.at(-1)![0];
const me = () => jest.mocked(MeScreen).mock.calls.at(-1)![0];
const records = () => jest.mocked(RecordsScreen).mock.calls.at(-1)![0];
const health = () => jest.mocked(HealthProfileScreen).mock.calls.at(-1)![0];

beforeEach(async () => {
  mockInternalBuild = false;
  env = await makeEnv();
  mealId = (await submitPhoto(env.deps, {
    clientOpId: 'router-seed', sourceUri: await writeFakePhoto(env.srcDir, 'router-seed.jpg'), captureSource: 'camera', width: 10, height: 10,
  })).mealId;
  jest.mocked(createAppDeps).mockResolvedValue(env.deps);
  for (const component of [MoonlightHome, RecipesScreen, RecipeDetailScreen, HealthProfileScreen, MeScreen, RecordsScreen, MealCameraScreen, MealResultScreen, InternalDiagnosticsScreen]) {
    jest.mocked(component).mockClear();
  }
  jest.mocked(runPendingJobs).mockClear();
});
afterEach(() => { env.cleanup(); mockInternalBuild = false; });

test.each(['consent_required', 'idle'] as const)('home opens without a cloud consent prompt at %s', async phase => {
  const status: CloudSyncStatus = { phase, pending: 0, lastError: null, retryAfter: 0 };
  const sync = {
    getStatus: jest.fn(async () => status),
    grantConsent: jest.fn(),
    start: jest.fn(),
    pause: jest.fn(),
    subscribeToRemoteChanges: jest.fn(() => () => {}),
  };
  env.deps.sync = sync as unknown as CloudSyncController;

  const previousAppState = AppState.currentState;
  AppState.currentState = 'active';
  try {
    const view = await render(<App />);
    await waitFor(() => expect(MoonlightHome).toHaveBeenCalled());
    await waitFor(() => expect(sync.start).toHaveBeenCalled(), { timeout: 2000 });

    expect(screen.queryByRole('header', { name: /云同步与个人信息|开启云同步？/ })).toBeNull();
    expect(sync.grantConsent).not.toHaveBeenCalled();
    await view.unmount();
  } finally {
    AppState.currentState = previousAppState;
  }
});

test('托管云同步经过通用设置打开，返回时恢复通用设置', async () => {
  env.deps.recipeCatalog = {} as NonNullable<typeof env.deps.recipeCatalog>;
  const status: CloudSyncStatus = { phase: 'consent_required', pending: 0, lastError: null, retryAfter: 0, consentChecked: true };
  env.deps.sync = {
    getStatus: jest.fn(async () => status), start: jest.fn(), pause: jest.fn(), subscribeToRemoteChanges: jest.fn(() => () => {}),
  } as unknown as CloudSyncController;
  await render(<App />);
  await fireEvent.press(await screen.findByRole('button', { name: '我的' }));
  await waitFor(() => expect(MeScreen).toHaveBeenCalled());

  await act(() => me().onSettings());
  expect(screen.queryByRole('button', { name: /^云同步/ })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '通用设置' }));
  await fireEvent.press(await screen.findByRole('button', { name: '云同步，未授权' }));
  expect(screen.getByRole('header', { name: '云同步' })).toBeTruthy();
  expect(screen.getByRole('switch', { name: '开启云同步' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '返回通用设置' }));
  expect(screen.getByRole('header', { name: '通用设置' })).toBeTruthy();
});

test('S-07 真实路由仅顶部设置页周期读取，返回立即刷新且旧页停止', async () => {
  env.deps.recipeCatalog = {} as NonNullable<typeof env.deps.recipeCatalog>;
  const status: CloudSyncStatus = { phase: 'consent_required', pending: 0, lastError: null, retryAfter: 0, consentChecked: true };
  const getStatus = jest.fn(async () => status);
  env.deps.sync = { getStatus, start: jest.fn(), pause: jest.fn(), subscribeToRemoteChanges: jest.fn(() => () => {}) } as unknown as CloudSyncController;
  const view = await render(<App />);
  try {
    await fireEvent.press(await screen.findByRole('button', { name: '我的' }));
    await waitFor(() => expect(MeScreen).toHaveBeenCalled());
    await act(() => me().onSettings());
    jest.useFakeTimers();
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: '通用设置' })); await Promise.resolve(); });
    expect(screen.getByRole('header', { name: '通用设置' })).toBeTruthy();
    expect(getStatus).toHaveBeenCalledTimes(1);

    await act(async () => { fireEvent.press(screen.getByRole('button', { name: '云同步，未授权' })); await Promise.resolve(); });
    expect(screen.getByRole('header', { name: '云同步' })).toBeTruthy();
    expect(getStatus).toHaveBeenCalledTimes(2);
    await act(async () => { await jest.advanceTimersByTimeAsync(3_000); });
    expect(getStatus).toHaveBeenCalledTimes(3);

    await act(async () => { fireEvent.press(screen.getByRole('button', { name: '返回通用设置' })); await Promise.resolve(); });
    expect(screen.getByRole('header', { name: '通用设置' })).toBeTruthy();
    expect(getStatus).toHaveBeenCalledTimes(4);
    await act(async () => { await jest.advanceTimersByTimeAsync(3_000); });
    expect(getStatus).toHaveBeenCalledTimes(5);
  } finally {
    await view.unmount();
    jest.useRealTimers();
  }
});

test('S-07 真实路由首次读取挂起时快速往返复用请求，仅顶部页面继续轮询', async () => {
  env.deps.recipeCatalog = {} as NonNullable<typeof env.deps.recipeCatalog>;
  const status: CloudSyncStatus = { phase: 'consent_required', pending: 0, lastError: null, retryAfter: 0, consentChecked: true };
  const enabled: CloudSyncStatus = { ...status, phase: 'idle', consentActive: true, canRevokeConsent: true };
  const requests: ((value: CloudSyncStatus) => void)[] = [];
  const getStatus = jest.fn<CloudSyncController['getStatus']>(() => new Promise(resolve => requests.push(resolve)));
  env.deps.sync = { getStatus, start: jest.fn(), pause: jest.fn(), subscribeToRemoteChanges: jest.fn(() => () => {}) } as unknown as CloudSyncController;
  const view = await render(<App />);
  try {
    await fireEvent.press(await screen.findByRole('button', { name: '我的' }));
    await waitFor(() => expect(MeScreen).toHaveBeenCalled());
    await act(() => me().onSettings());
    jest.useFakeTimers();
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: '通用设置' })); await Promise.resolve(); });
    for (let round = 0; round < 2; round++) {
      await act(async () => { fireEvent.press(screen.getByRole('button', { name: /^云同步/ })); await Promise.resolve(); });
      expect(screen.getByRole('header', { name: '云同步' })).toBeTruthy();
      await act(async () => { fireEvent.press(screen.getByRole('button', { name: '返回通用设置' })); await Promise.resolve(); });
      expect(screen.getByRole('header', { name: '通用设置' })).toBeTruthy();
    }
    expect(getStatus).toHaveBeenCalledTimes(1);

    await act(async () => { requests[0]!(status); await Promise.resolve(); });
    expect(screen.getByRole('button', { name: '云同步，未授权' })).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: '云同步，未授权' })); await Promise.resolve(); });
    expect(getStatus).toHaveBeenCalledTimes(2);
    await act(async () => { requests[1]!(enabled); await Promise.resolve(); });
    expect(screen.getByRole('switch', { name: '开启云同步' }).props.value).toBe(true);
    await act(async () => { await jest.advanceTimersByTimeAsync(3_000); });
    expect(getStatus).toHaveBeenCalledTimes(3);

    await act(async () => { fireEvent.press(screen.getByRole('button', { name: '返回通用设置' })); await Promise.resolve(); });
    expect(getStatus).toHaveBeenCalledTimes(3);
    await act(async () => { requests[2]!(status); await Promise.resolve(); });
    expect(screen.getByRole('button', { name: '云同步，未授权' })).toBeTruthy();
  } finally {
    await view.unmount();
    jest.useRealTimers();
  }
});

test('S-07 真实路由动作后状态生效，两个设置页都拒绝动作前的旧读取', async () => {
  jest.mocked(getNetworkStateAsync).mockResolvedValueOnce({ isConnected: true } as Awaited<ReturnType<typeof getNetworkStateAsync>>);
  env.deps.recipeCatalog = {} as NonNullable<typeof env.deps.recipeCatalog>;
  const authorized: CloudSyncStatus = { phase: 'idle', pending: 0, lastError: null, retryAfter: 0, consentChecked: true, consentActive: true, canRevokeConsent: true };
  const requests: ((value: CloudSyncStatus) => void)[] = [];
  const getStatus = jest.fn<CloudSyncController['getStatus']>(() => new Promise(resolve => requests.push(resolve)));
  const runNow = jest.fn<CloudSyncController['runNow']>(async () => undefined);
  env.deps.sync = { getStatus, runNow, start: jest.fn(), pause: jest.fn(), subscribeToRemoteChanges: jest.fn(() => () => {}) } as unknown as CloudSyncController;
  const view = await render(<App />);
  try {
    await fireEvent.press(await screen.findByRole('button', { name: '我的' }));
    await waitFor(() => expect(MeScreen).toHaveBeenCalled());
    await act(() => me().onSettings());
    jest.useFakeTimers();
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: '通用设置' })); await Promise.resolve(); });
    await act(async () => { requests[0]!(authorized); await Promise.resolve(); });
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: '云同步，已同步' })); await Promise.resolve(); });
    await act(async () => { requests[1]!(authorized); await Promise.resolve(); });
    expect(screen.getByRole('button', { name: '立即同步' })).toBeEnabled();

    await act(async () => { await jest.advanceTimersByTimeAsync(3_000); });
    expect(requests).toHaveLength(3);
    await fireEvent.press(screen.getByRole('button', { name: '立即同步' }));
    expect(runNow).toHaveBeenCalledTimes(1);
    expect(requests).toHaveLength(4);
    await act(async () => { requests[3]!({ ...authorized, pending: 2 }); await Promise.resolve(); });
    expect(screen.getByText('2 项待同步')).toBeTruthy();

    await act(async () => { fireEvent.press(screen.getByRole('button', { name: '返回通用设置' })); await Promise.resolve(); });
    expect(getStatus).toHaveBeenCalledTimes(4);
    await act(async () => { requests[2]!({ ...authorized, pending: 9 }); await Promise.resolve(); });
    expect(screen.queryByRole('button', { name: '云同步，9 项待同步' })).toBeNull();
    expect(screen.getByRole('button', { name: '云同步，2 项待同步' })).toBeTruthy();
  } finally {
    await view.unmount();
    jest.useRealTimers();
  }
});

test('AppRouter dispatches records, recipes, health step, and internal fallback routes', async () => {
  await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());

  await act(async () => home().onRecords());
  await waitFor(() => expect(jest.mocked(RecordsScreen)).toHaveBeenCalled());
  expect(records().date).toBe('2026-10-26');
  await act(async () => records().onBack());

  await fireEvent.press(screen.getByRole('button', { name: '食谱' }));
  await waitFor(() => expect(jest.mocked(RecipesScreen)).toHaveBeenCalled());
  const recipes = () => jest.mocked(RecipesScreen).mock.calls.at(-1)![0];
  // 详情全屏覆盖食谱列表，返回时恢复 AI 面板的展开状态。
  await act(async () => recipes().session.openPanel());
  expect(recipes().session.panelOpen).toBe(true);
  await act(async () => recipes().onOpenRecipe('r0b90403d'));
  await waitFor(() => expect(jest.mocked(RecipeDetailScreen).mock.calls.at(-1)?.[0].recipeId).toBe('r0b90403d'));
  expect(screen.queryByRole('button', { name: '食谱' })).toBeNull();
  expect(recipes().showAssistant).toBe(false);
  await act(async () => jest.mocked(RecipeDetailScreen).mock.calls.at(-1)![0].onBack());
  expect(screen.getByRole('button', { name: '食谱' })).toBeTruthy();
  expect(recipes().showAssistant).toBe(true);
  expect(recipes().session.panelOpen).toBe(true);

  await fireEvent.press(screen.getByRole('button', { name: '记录一餐' }));
  await waitFor(() => expect(MealCameraScreen).toHaveBeenCalled());
  expect(recipes().showAssistant).toBe(false);
  await act(() => jest.mocked(MealCameraScreen).mock.calls.at(-1)![0].onClose());
  expect(recipes().showAssistant).toBe(true);

  await fireEvent.press(screen.getByRole('button', { name: '我的' }));
  await waitFor(() => expect(jest.mocked(MeScreen)).toHaveBeenCalled());
  await act(async () => me().onEditProfile?.(3));
  await waitFor(() => expect(jest.mocked(HealthProfileScreen)).toHaveBeenCalled());
  expect(health().initialStep).toBe(3);
  await act(async () => health().onExit());

  await act(() => me().onSettings());
  expect(screen.getByRole('header', { name: '设置' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: '我的' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '通用设置' }));
  expect(screen.getByRole('header', { name: '通用设置' })).toBeTruthy();
  expect(screen.queryByRole('header', { name: '设置' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '返回设置' }));
  await fireEvent.press(screen.getByRole('button', { name: '返回我的' }));
  expect(screen.getByRole('button', { name: '我的' })).toBeTruthy();

  await waitFor(() => expect(jest.mocked(MeScreen)).toHaveBeenCalled());
  // Simulate opening an internal route in an internal build, then loading it under a production flag.
  // The gate itself remains real; the production route branch must fall back to MeScreen.
  const meRenders = jest.mocked(MeScreen).mock.calls.length;
  await act(async () => {
    mockInternalBuild = true;
    me().onOpen('internal');
    mockInternalBuild = false;
  });
  await waitFor(() => expect(jest.mocked(MeScreen).mock.calls.length).toBeGreaterThan(meRenders));
  expect(jest.mocked(MeScreen).mock.calls.at(-1)?.[0].onSettings).toBeDefined();
  expect(InternalDiagnosticsScreen).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: '食谱' })).toBeNull();
});


test('records date survives opening a meal, and hardware back handles the panel before popping the stack', async () => {
  const remove = jest.fn();
  const listen = jest.spyOn(BackHandler, 'addEventListener').mockReturnValue({ remove });
  const intercept = jest.fn<() => boolean>().mockReturnValueOnce(true).mockReturnValue(false);
  jest.mocked(RecordsScreen).mockImplementation(function RecordsWithPanel() {
    useBackInterceptor(true, intercept);
    return <></>;
  });
  try {
    const view = await render(<App />);
    await waitFor(() => expect(MoonlightHome).toHaveBeenCalled());
    const handleBack = listen.mock.calls.find(([event]) => event === 'hardwareBackPress')![1];
    const back = () => handleBack({ type: 'hardwareBackPress', timeStamp: 0 });
    await fireEvent.press(screen.getByRole('button', { name: '饮食' }));
    await waitFor(() => expect(RecordsScreen).toHaveBeenCalled());
    await act(() => records().onSelectDate('2026-10-25'));
    await waitFor(() => expect(records().date).toBe('2026-10-25'));

    await act(() => records().onOpenMeal(mealId));
    const meal = () => jest.mocked(MealResultScreen).mock.calls.at(-1)?.[0];
    await waitFor(() => expect(meal()?.record).toMatchObject({ meal_id: mealId }));
    expect(meal()?.presentation).toBe('detail');
    expect(screen.queryByRole('button', { name: '饮食' })).toBeNull();
    await act(() => { expect(back()).toBe(true); });
    expect(intercept).not.toHaveBeenCalled();
    expect(records().date).toBe('2026-10-25');

    await act(() => { expect(back()).toBe(true); });
    expect(intercept).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: '饮食' })).toBeTruthy();
    expect(records().date).toBe('2026-10-25');
    await act(() => { expect(back()).toBe(true); });
    expect(intercept).toHaveBeenCalledTimes(2);
    await act(() => { expect(back()).toBe(false); });
    expect(intercept).toHaveBeenCalledTimes(2);
    expect(listen).toHaveBeenCalledTimes(1);
    await view.unmount();
    expect(remove).toHaveBeenCalledTimes(1);
  } finally {
    jest.mocked(RecordsScreen).mockImplementation(() => <></>);
    listen.mockRestore();
  }
});

test('the home calendar selects a historical date and keeps it after changing tabs', async () => {
  await render(<App />);
  await waitFor(() => expect(MoonlightHome).toHaveBeenCalled());
  await act(() => home().onOpenCalendar());
  expect(screen.getByText('选择日期')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: /^10月25日/ }));
  await fireEvent.press(screen.getByRole('button', { name: '查看 10月25日' }));
  await waitFor(() => expect(home().homeDate).toBe('2026-10-25'));
  expect(screen.queryByText('选择日期')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '食谱' }));
  await fireEvent.press(screen.getByRole('button', { name: '首页' }));
  expect(home().homeDate).toBe('2026-10-25');
});
