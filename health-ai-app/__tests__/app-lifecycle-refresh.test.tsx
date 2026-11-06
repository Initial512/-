import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import App from '../App.tsx';
import { loadLocalSnapshot } from '../src/app/localSnapshot.ts';
import { useLocalSnapshot } from '../src/app/useLocalSnapshot.ts';
import { MoonlightHome } from '../src/features/dashboard/MoonlightHome.tsx';
import { RecordsScreen } from '../src/features/records/RecordsScreen.tsx';
import { createAppDeps } from '../src/bootstrap/composition.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { makeEnv, writeFakePhoto, type TestEnv } from './helpers/nodeAdapters.ts';

let mockFontScale = 1;
const mockAppStateListeners: ((state: string) => void)[] = [];
let mockNetworkListener: ((state: { isConnected: boolean; isInternetReachable: boolean | null }) => void) | null = null;
const mockRefreshRecordsAll = jest.fn(async () => undefined);
const mockRefreshRecordsData = jest.fn(async () => undefined);
const mockMealChanged = jest.fn(async () => undefined);

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 390, height: 844, scale: 1, fontScale: mockFontScale }),
}));
jest.mock('react-native/Libraries/AppState/AppState', () => ({
  __esModule: true,
  default: {
    get currentState() { return 'active'; },
    addEventListener: jest.fn((event: string, listener: (state: string) => void) => {
      if (event === 'change') mockAppStateListeners.push(listener);
      return { remove: jest.fn() };
    }),
  },
}));
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-network', () => ({
  addNetworkStateListener: (listener: typeof mockNetworkListener) => {
    mockNetworkListener = listener;
    return { remove: jest.fn() };
  },
  getNetworkStateAsync: async () => ({ isConnected: false, isInternetReachable: false }),
}));
jest.mock('../src/bootstrap/composition.ts', () => ({ createAppDeps: jest.fn() }));
jest.mock('../src/application/jobRunner.ts', () => ({ isQueueRunActive: () => false, runPendingJobs: jest.fn(async () => ({ stopReason: 'done', processed: 0, completed: 0, failed: 0, discarded: 0 })) }));
jest.mock('../src/app/localSnapshot.ts', () => {
  const actual = jest.requireActual<typeof import('../src/app/localSnapshot.ts')>('../src/app/localSnapshot.ts');
  return { ...actual, loadLocalSnapshot: jest.fn(actual.loadLocalSnapshot) };
});
jest.mock('../src/features/records/useRecordsData.ts', () => ({
  useRecordsData: () => ({ date: '2026-10-26', data: null, loading: false, error: null, dates: [],
    refreshAll: mockRefreshRecordsAll, refreshData: mockRefreshRecordsData, mealChanged: mockMealChanged }),
}));
jest.mock('../src/features/nativeTest/NativeTestScreen.tsx', () => ({ NativeTestScreen: () => null }));
jest.mock('react-native-safe-area-context', () => (jest.requireActual('react-native-safe-area-context/jest/mock') as { default: object }).default);
jest.mock('../src/features/records/RecordsScreen.tsx', () => ({ ...jest.requireActual<object>('../src/features/records/RecordsScreen.tsx'), RecordsScreen: jest.fn(() => null) }));
jest.mock('../src/features/dashboard/MoonlightHome.tsx', () => ({ MoonlightHome: jest.fn(() => null) }));
jest.mock('../src/features/meals/MealCameraScreen.tsx', () => ({ MealCameraScreen: jest.fn(() => null) }));

let env: TestEnv;
const home = () => jest.mocked(MoonlightHome).mock.calls.at(-1)![0];
const summary = { stopReason: 'done' as const, processed: 0, completed: 0, failed: 0, discarded: 0 };

beforeEach(async () => {
  mockFontScale = 1;
  mockAppStateListeners.length = 0;
  mockNetworkListener = null;
  mockRefreshRecordsAll.mockClear();
  mockRefreshRecordsData.mockClear();
  mockMealChanged.mockClear();
  env = await makeEnv();
  await submitPhoto(env.deps, {
    clientOpId: 'lifecycle-seed', sourceUri: await writeFakePhoto(env.srcDir, 'lifecycle-seed.jpg'), captureSource: 'camera', width: 10, height: 10,
  });
  jest.mocked(createAppDeps).mockResolvedValue(env.deps);
  jest.mocked(runPendingJobs).mockImplementation(async (_deps, options = {}) => {
    if (options.trigger === 'network_restored') options.onRecordsChanged?.('lifecycle-seed');
    return summary;
  });
  jest.mocked(loadLocalSnapshot).mockClear();
});
afterEach(() => env.cleanup());

async function mountApp() {
  const view = await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await waitFor(() => expect(jest.mocked(loadLocalSnapshot)).toHaveBeenCalled());
  return view;
}

async function restoreNetwork() {
  expect(mockNetworkListener).not.toBeNull();
  await act(async () => { mockNetworkListener!({ isConnected: false, isInternetReachable: false }); });
  await act(async () => { mockNetworkListener!({ isConnected: true, isInternetReachable: true }); });
  await waitFor(() => expect(jest.mocked(runPendingJobs)).toHaveBeenCalledWith(env.deps, expect.objectContaining({ trigger: 'network_restored' })));
}

test('fontScale changes refresh the local snapshot once', async () => {
  const view = await mountApp();
  jest.mocked(loadLocalSnapshot).mockClear();
  mockFontScale = 1.3;
  await view.rerender(<App />);
  await waitFor(() => expect(jest.mocked(loadLocalSnapshot)).toHaveBeenCalledTimes(1));
});

test('foreground recovery schedules app_resume and performs a local read', async () => {
  await mountApp();
  expect(mockAppStateListeners.length).toBeGreaterThan(0);
  jest.mocked(runPendingJobs).mockClear();
  jest.mocked(loadLocalSnapshot).mockClear();
  await act(async () => { for (const listener of mockAppStateListeners) listener('background'); });
  await act(async () => { for (const listener of mockAppStateListeners) listener('active'); });
  await waitFor(() => expect(jest.mocked(runPendingJobs)).toHaveBeenCalledWith(env.deps, expect.objectContaining({ trigger: 'app_resume' })));
  await waitFor(() => expect(jest.mocked(loadLocalSnapshot)).toHaveBeenCalled());
  expect(env.calls).toHaveLength(0);
});

test('queue completion refreshes the home snapshot but does not duplicate a records-page full refresh', async () => {
  await mountApp();
  jest.mocked(runPendingJobs).mockClear();
  jest.mocked(loadLocalSnapshot).mockClear();
  mockRefreshRecordsAll.mockClear();
  mockRefreshRecordsData.mockClear();
  await restoreNetwork();
  await waitFor(() => expect(jest.mocked(loadLocalSnapshot)).toHaveBeenCalledTimes(1));

  await act(async () => home().onRecords());
  await waitFor(() => expect(jest.mocked(RecordsScreen)).toHaveBeenCalled());
  jest.mocked(runPendingJobs).mockClear();
  jest.mocked(loadLocalSnapshot).mockClear();
  mockRefreshRecordsAll.mockClear();
  mockRefreshRecordsData.mockClear();
  await restoreNetwork();
  await waitFor(() => expect(mockRefreshRecordsData).toHaveBeenCalledTimes(1));
  expect(mockRefreshRecordsAll).not.toHaveBeenCalled();
  expect(jest.mocked(loadLocalSnapshot)).not.toHaveBeenCalled();
  expect(env.calls).toHaveLength(0);
});

test('refresh and return to home keep the selected historical statistics day', async () => {
  await mountApp();
  const selected = '2026-10-25';
  const expectSelectedSnapshot = () => {
    expect(home().homeDate).toBe(selected);
    expect(home().state).toMatchObject({ kind: 'ready', data: { statisticsDate: selected } });
    expect(jest.mocked(loadLocalSnapshot)).toHaveBeenLastCalledWith(env.deps, expect.any(Boolean), selected, true, true);
  };

  await act(() => home().onSelectDate(selected));
  await waitFor(expectSelectedSnapshot);
  jest.mocked(loadLocalSnapshot).mockClear();
  await act(() => home().onReload!());
  await waitFor(expectSelectedSnapshot);

  await act(() => home().onRecords());
  const records = jest.mocked(RecordsScreen).mock.calls.at(-1)?.[0];
  expect(records).toBeDefined();
  jest.mocked(loadLocalSnapshot).mockClear();
  await act(() => records!.onBack());
  await waitFor(expectSelectedSnapshot);
  expect(env.calls).toHaveLength(0);
});

test('startup exhaustion offers a retry without reading the snapshot or scheduling the queue early', async () => {
  const open = jest.mocked(createAppDeps);
  const failure = new Error('test database unavailable');
  open.mockRejectedValueOnce(failure).mockRejectedValueOnce(failure).mockRejectedValueOnce(failure);

  await render(<App />);
  const retry = await screen.findByRole('button', { name: '重试初始化' }, { timeout: 3000 });
  expect(open).toHaveBeenCalledTimes(3);
  expect(jest.mocked(loadLocalSnapshot)).not.toHaveBeenCalled();
  expect(jest.mocked(runPendingJobs)).not.toHaveBeenCalled();
  await fireEvent.press(retry);
  await waitFor(() => expect(home().state.kind).toBe('ready'));
  expect(open).toHaveBeenCalledTimes(4);
  expect(env.calls).toHaveLength(0);
});

test('snapshot lifetime and refresh stay stable across renders and discard results after unmount', async () => {
  let rejectRead!: (error: Error) => void;
  jest.mocked(loadLocalSnapshot).mockImplementationOnce(() => new Promise((_resolve, reject) => {
    rejectRead = reject;
  }));
  const { result, rerender, unmount } = await renderHook(() => useLocalSnapshot());
  const { refresh, lifetime, metadataRefreshFailed } = result.current;
  const initialLifecycle = lifetime.current.lifecycle;
  expect(lifetime.current.alive).toBe(true);

  await rerender(undefined);
  expect(result.current.refresh).toBe(refresh);
  expect(result.current.lifetime).toBe(lifetime);
  expect(lifetime.current.lifecycle).toBe(initialLifecycle);

  const pending = refresh(env.deps);
  expect(jest.mocked(loadLocalSnapshot)).toHaveBeenCalledTimes(1);
  await unmount();
  expect(lifetime.current.alive).toBe(false);
  expect(lifetime.current.lifecycle).toBe(initialLifecycle + 1);
  rejectRead(new Error('read completed after unmount'));
  await pending;
  expect(metadataRefreshFailed.current).toBe(false);
  await refresh(env.deps);
  expect(jest.mocked(loadLocalSnapshot)).toHaveBeenCalledTimes(1);
});
