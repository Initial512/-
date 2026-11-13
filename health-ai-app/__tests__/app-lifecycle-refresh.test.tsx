import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import * as Network from 'expo-network';
import App from '../App.tsx';
import { useAppLifecycle } from '../src/app/useAppLifecycle.ts';
import { useJobQueue } from '../src/app/useJobQueue.ts';
import { useMealDetail } from '../src/app/useMealDetail.ts';
import { initialNav } from '../src/app/navigation/stack.ts';
import { loadLocalSnapshot } from '../src/application/homeSnapshot.ts';
import { useLocalSnapshot } from '../src/app/useLocalSnapshot.ts';
import { MoonlightHome } from '../src/features/dashboard/MoonlightHome.tsx';
import { RecordsScreen } from '../src/features/records/RecordsScreen.tsx';
import { createAppDeps } from '../src/bootstrap/composition.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import * as mealRepository from '../src/infrastructure/persistence/mealRepository.ts';
import { makeEnv, writeFakePhoto, type TestEnv } from './helpers/nodeAdapters.ts';

let mockFontScale = 1;
const mockAppStateListeners: ((state: string) => void)[] = [];
const mockRemoveAppState = jest.fn();
const mockRemoveNetwork = jest.fn();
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
      return { remove: mockRemoveAppState };
    }),
  },
}));
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-network', () => ({
  addNetworkStateListener: jest.fn((listener: typeof mockNetworkListener) => {
    mockNetworkListener = listener;
    return { remove: mockRemoveNetwork };
  }),
  getNetworkStateAsync: jest.fn(async () => ({ isConnected: false, isInternetReachable: false })),
}));
jest.mock('../src/bootstrap/composition.ts', () => ({ createAppDeps: jest.fn() }));
jest.mock('../src/application/jobRunner.ts', () => ({ isQueueRunActive: () => false, runPendingJobs: jest.fn(async () => ({ stopReason: 'done', processed: 0, completed: 0, failed: 0, discarded: 0 })) }));
jest.mock('../src/application/homeSnapshot.ts', () => {
  const actual = jest.requireActual<typeof import('../src/application/homeSnapshot.ts')>('../src/application/homeSnapshot.ts');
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
afterEach(() => { jest.restoreAllMocks(); env.cleanup(); });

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
  expect(jest.mocked(runPendingJobs).mock.calls.map(([, opts]) => opts?.trigger)).toEqual(['app_start']);
  expect(mockAppStateListeners).toHaveLength(1);
  expect(Network.addNetworkStateListener).toHaveBeenCalledTimes(1);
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

test('an unchanged heartbeat refresh keeps the same dashboard and planning objects', async () => {
  const { result, unmount } = await renderHook(() => useLocalSnapshot());
  await act(() => result.current.refresh(env.deps));
  const first = result.current.data.dashboard;
  const planning = result.current.data.planning;
  expect(first.kind).toBe('ready');
  await act(() => result.current.refresh(env.deps, false, false));
  expect(result.current.data.dashboard).toBe(first);
  expect(result.current.data.planning).toBe(planning);
  await unmount();
});

test('repeated foreground and connectivity notifications schedule once per transition and old listeners are inert', async () => {
  let resolveInitialNetwork!: (state: Network.NetworkState) => void;
  jest.mocked(Network.getNetworkStateAsync).mockImplementationOnce(() => new Promise((resolve) => { resolveInitialNetwork = resolve; }));
  const view = await mountApp();
  const appState = mockAppStateListeners[0]!;
  const network = mockNetworkListener!;
  const connected = { isConnected: true, isInternetReachable: true };
  const offline = { isConnected: false, isInternetReachable: false };
  await act(() => { appState('active'); appState('background'); appState('active'); appState('active'); });
  await act(() => { network(connected); resolveInitialNetwork(offline); });
  await act(() => network(connected));
  expect(jest.mocked(runPendingJobs).mock.calls.map(([, opts]) => opts?.trigger)).toEqual(['app_start', 'app_resume']);
  await act(() => { network(offline); network(offline); network(connected); network(connected); });
  expect(jest.mocked(runPendingJobs).mock.calls.map(([, opts]) => opts?.trigger)).toEqual(['app_start', 'app_resume', 'network_restored']);
  expect(mockAppStateListeners).toHaveLength(1);
  expect(Network.addNetworkStateListener).toHaveBeenCalledTimes(1);

  await view.unmount();
  expect(mockRemoveAppState).toHaveBeenCalledTimes(1);
  expect(mockRemoveNetwork).toHaveBeenCalledTimes(1);
  jest.mocked(loadLocalSnapshot).mockClear();
  await act(() => { appState('background'); appState('active'); network(offline); network(connected); });
  expect(runPendingJobs).toHaveBeenCalledTimes(3);
  expect(loadLocalSnapshot).not.toHaveBeenCalled();
  expect(env.calls).toHaveLength(0);
});

test('only the heartbeat switches between 30s and 2s and stale timer results are discarded', async () => {
  const timers = jest.spyOn(globalThis, 'setInterval');
  const clear = jest.spyOn(globalThis, 'clearInterval');
  const signature = jest.spyOn(mealRepository, 'inFlightJobSignature').mockResolvedValue('same-job');
  const runnable = jest.spyOn(mealRepository, 'hasRunnableJobs').mockResolvedValue(true);
  const refresh = jest.fn<Parameters<typeof useAppLifecycle>[0]['refresh']>().mockResolvedValue(undefined);
  const runQueue = jest.fn<Parameters<typeof useAppLifecycle>[0]['runQueue']>().mockResolvedValue(undefined);
  const inputs = {
    deps: env.deps, navRef: { current: initialNav() }, refresh,
    refreshRecordsAll: jest.fn(async () => undefined), runQueue, bumpDetailEpoch: jest.fn(),
  };
  const fireTimer = (index: number) => act(async () => {
    const callback = timers.mock.calls[index]?.[0];
    if (typeof callback !== 'function') throw new Error('Expected a timer callback');
    callback();
  });
  const view = await renderHook((running: boolean) => useAppLifecycle({ ...inputs, running }), { initialProps: false });
  expect(timers.mock.calls.map(([, delay]) => delay)).toEqual([30_000, 30_000]);
  await fireTimer(1);
  expect(refresh).toHaveBeenLastCalledWith(env.deps, false, false);
  expect(signature).not.toHaveBeenCalled();
  await view.rerender(true);
  expect(timers.mock.calls.map(([, delay]) => delay)).toEqual([30_000, 30_000, 2_000]);
  expect(clear.mock.calls.map(([id]) => id)).toContain(timers.mock.results[1]!.value);
  await fireTimer(2);
  await fireTimer(2);
  expect(signature).toHaveBeenCalledTimes(2);
  expect(refresh).toHaveBeenCalledTimes(2);

  let finishSignature!: (value: string) => void;
  signature.mockImplementationOnce(() => new Promise((resolve) => { finishSignature = resolve; }));
  await fireTimer(2);
  await view.rerender(false);
  expect(timers.mock.calls.map(([, delay]) => delay)).toEqual([30_000, 30_000, 2_000, 30_000]);
  expect(clear.mock.calls.map(([id]) => id)).toContain(timers.mock.results[2]!.value);
  await act(() => finishSignature('new-job'));
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(mockAppStateListeners).toHaveLength(1);
  expect(Network.addNetworkStateListener).toHaveBeenCalledTimes(1);

  await act(() => mockNetworkListener!({ isConnected: true, isInternetReachable: true }));
  await fireTimer(0);
  expect(runQueue).toHaveBeenLastCalledWith(env.deps, 'due_check');
  let finishDue!: (value: boolean) => void;
  runnable.mockImplementationOnce(() => new Promise((resolve) => { finishDue = resolve; }));
  await fireTimer(0);
  runQueue.mockClear();
  await act(() => {
    mockNetworkListener!({ isConnected: false, isInternetReachable: false });
    mockNetworkListener!({ isConnected: true, isInternetReachable: true });
  });
  await act(() => finishDue(true));
  expect(runQueue).toHaveBeenCalledTimes(1);
  expect(runQueue).toHaveBeenLastCalledWith(env.deps, 'network_restored');

  runnable.mockImplementationOnce(() => new Promise((resolve) => { finishDue = resolve; }));
  await fireTimer(0);
  runQueue.mockClear();
  await view.unmount();
  expect(clear.mock.calls.map(([id]) => id)).toContain(timers.mock.results[0]!.value);
  expect(clear.mock.calls.map(([id]) => id)).toContain(timers.mock.results[3]!.value);
  await act(() => finishDue(true));
  expect(runQueue).not.toHaveBeenCalled();
});

test('joined queue triggers share cancellation and callbacks from an unmounted run are ignored', async () => {
  const runner = jest.mocked(runPendingJobs);
  let finishRun!: (value: typeof summary) => void;
  const sharedRun = new Promise<typeof summary>((resolve) => { finishRun = resolve; });
  runner.mockReturnValueOnce(sharedRun).mockReturnValueOnce(sharedRun);
  const navRef = { current: initialNav({ name: 'meal', mealId: 'current' }) };
  const refresh = jest.fn(async () => undefined);
  const refreshRecords = jest.fn(async () => undefined);
  const bumpDetailEpoch = jest.fn();
  const view = await renderHook(() => {
    const { lifetime } = useLocalSnapshot();
    return useJobQueue({ lifetime, navRef, refresh, refreshRecords, bumpDetailEpoch });
  });
  const { runQueue, cancelRun } = view.result.current;
  let runs: Promise<void>[] = [];
  await act(() => { runs = [runQueue(env.deps, 'app_start'), runQueue(env.deps, 'network_restored')]; });
  expect(view.result.current.running).toBe(true);
  expect(view.result.current.runQueue).toBe(runQueue);
  expect(view.result.current.cancelRun).toBe(cancelRun);
  expect(runner).toHaveBeenCalledTimes(2);
  const first = runner.mock.calls[0]![1]!;
  const second = runner.mock.calls[1]![1]!;
  expect(first.signal).toBeDefined();
  expect(first.signal).toBe(second.signal);
  await act(() => first.onRecordsChanged?.('other'));
  expect(bumpDetailEpoch).not.toHaveBeenCalled();
  navRef.current = initialNav({ name: 'meal', mealId: 'new-current' });
  await act(() => first.onRecordsChanged?.('new-current'));
  expect(bumpDetailEpoch).toHaveBeenCalledTimes(1);
  expect(refreshRecords).toHaveBeenCalledTimes(2);
  cancelRun();
  expect(first.signal?.aborted).toBe(true);

  await view.unmount();
  navRef.current = initialNav();
  await act(async () => {
    first.onRecordsChanged?.();
    finishRun(summary);
    await Promise.all(runs);
  });
  expect(refreshRecords).toHaveBeenCalledTimes(2);
  expect(bumpDetailEpoch).toHaveBeenCalledTimes(1);
  expect(refresh).not.toHaveBeenCalled();
  await runQueue(env.deps, 'manual');
  expect(runner).toHaveBeenCalledTimes(2);
  expect(env.calls).toHaveLength(0);
});

test('queue reads current options and refreshes even a records route when Key is paused', async () => {
  const runner = jest.mocked(runPendingJobs);
  const navRef = { current: initialNav({ name: 'records', date: null }) };
  const lifetime = { current: { alive: true, lifecycle: 1 } };
  const refresh = jest.fn<Parameters<typeof useJobQueue>[0]['refresh']>().mockResolvedValue(undefined);
  const refreshRecords = jest.fn(async () => undefined);
  const bumpDetailEpoch = jest.fn();
  const view = await renderHook(() => useJobQueue({ lifetime, navRef, refresh, refreshRecords, bumpDetailEpoch }));
  const { runQueue } = view.result.current;
  await act(() => { view.result.current.setJsonMode(true); view.result.current.setTimeoutSec(25); });
  expect(view.result.current.runQueue).toBe(runQueue);
  runner.mockResolvedValueOnce({ ...summary, stopReason: 'key_paused' });
  await act(() => runQueue(env.deps, 'manual'));
  expect(runner.mock.calls[0]?.[1]).toMatchObject({ jsonMode: true, timeoutMs: 25_000 });
  expect(view.result.current.lastRun?.stopReason).toBe('key_paused');
  expect(view.result.current.running).toBe(false);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledWith(env.deps);
  await act(() => runner.mock.calls[0]?.[1]?.onRecordsChanged?.());
  expect(refreshRecords).not.toHaveBeenCalled();
});

test('a local trigger arriving during a targeted run is replayed once after it finishes', async () => {
  const runner = jest.mocked(runPendingJobs);
  runner.mockClear();
  let finishTarget!: (value: typeof summary) => void;
  runner.mockReturnValueOnce(new Promise<typeof summary>((resolve) => { finishTarget = resolve; }));
  runner.mockResolvedValue(summary);
  const navRef = { current: initialNav() };
  const lifetime = { current: { alive: true, lifecycle: 1 } };
  const view = await renderHook(() => useJobQueue({ lifetime, navRef, refresh: jest.fn(async () => undefined), refreshRecords: jest.fn(async () => undefined), bumpDetailEpoch: jest.fn() }));
  const { runQueue } = view.result.current;
  let target!: Promise<void>;
  await act(async () => { target = runQueue(env.deps, 'manual', 'job-1'); });
  await act(() => runQueue(env.deps, 'app_resume'));
  await act(() => runQueue(env.deps, 'network_restored'));
  expect(runner).toHaveBeenCalledTimes(1);
  await act(async () => { finishTarget(summary); await target; });
  await waitFor(() => expect(runner).toHaveBeenCalledTimes(2));
  expect(runner.mock.calls[1]![1]).toMatchObject({ trigger: 'network_restored', localOnly: true });
  expect(runner.mock.calls[1]![1]!.targetJobId).toBeUndefined();
  await view.unmount();
  expect(env.calls).toHaveLength(0);
});

test('switching meal details discards a late read error', async () => {
  let rejectOld!: (error: Error) => void;
  jest.spyOn(mealRepository, 'findMealRecord').mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectOld = reject; }));
  const view = await renderHook((mealId: string) => useMealDetail(env.deps, mealId), { initialProps: 'old-meal' });
  await view.rerender('new-meal');
  await waitFor(() => expect(view.result.current.detail?.mealId).toBe('new-meal'));
  await act(() => rejectOld(new Error('old meal read failed')));
  expect(view.result.current.detailError).toBeNull();
  expect(view.result.current.detail?.mealId).toBe('new-meal');
});


test('cold boot to home reads the snapshot exactly once', async () => {
  jest.mocked(runPendingJobs).mockImplementationOnce(() => new Promise(() => undefined));
  await mountApp();
  await waitFor(() => expect(home().state.kind).toBe('ready'));
  expect(loadLocalSnapshot).toHaveBeenCalledTimes(1);
});
