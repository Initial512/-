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
import { CloudSyncController, HEALTH_SYNC_CONSENT_VERSION, instrumentCloudSyncWrites } from '../src/application/cloudSync.ts';
import { DatasetLease, guardDatabaseWithLease } from '../src/application/accounts/datasets.ts';
import { createHealthPlanning } from '../src/application/healthPlanning.ts';
import { createDatabaseScope } from '../src/infrastructure/persistence/sqlDatabase.ts';
import * as mealRepository from '../src/infrastructure/persistence/mealRepository.ts';
import { initializeSyncState } from '../src/infrastructure/persistence/cloudSyncRepository.ts';
import { saveHealthProfile } from '../src/infrastructure/persistence/healthRepository.ts';
import { makeEnv, writeFakePhoto, type TestEnv } from './helpers/nodeAdapters.ts';

let mockFontScale = 1;
let mockCurrentAppState = 'active';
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
    get currentState() { return mockCurrentAppState; },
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
  mockCurrentAppState = 'active';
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

async function mountApp(waitForBackground = true) {
  const view = await render(<App />);
  await waitFor(() => expect(jest.mocked(MoonlightHome)).toHaveBeenCalled());
  await waitFor(() => expect(jest.mocked(loadLocalSnapshot)).toHaveBeenCalled());
  if (waitForBackground) {
    await waitFor(() => expect(jest.mocked(runPendingJobs)).toHaveBeenCalledWith(env.deps, expect.objectContaining({ trigger: 'app_start' })));
  }
  return view;
}

async function restoreNetwork() {
  expect(mockNetworkListener).not.toBeNull();
  await act(async () => { mockNetworkListener!({ isConnected: false, isInternetReachable: false }); });
  await act(async () => { mockNetworkListener!({ isConnected: true, isInternetReachable: true }); });
  await waitFor(() => expect(jest.mocked(runPendingJobs)).toHaveBeenCalledWith(env.deps, expect.objectContaining({ trigger: 'network_restored' })));
}

test.each([false, true])('useLocalSnapshot and existing health profile editing wait for an independent transaction (rollback=%s)', async rollback => {
  const lease = new DatasetLease();
  const release = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  const pending: Promise<unknown>[] = [];
  let unmount: (() => Promise<void>) | undefined;
  try {
    const baseDb = guardDatabaseWithLease(env.deps.db, lease);
    let notifyCount = 0;
    const appDb = instrumentCloudSyncWrites(baseDb, () => { notifyCount += 1; });
    const deps = { ...env.deps, db: appDb, canCreateHealthProfile: () => false };
    const input = {
      sex: 'male' as const, age: 30, heightCm: 170, weightKg: 70, activity: 'moderate' as const,
      goal: 'maintain' as const, healthScope: 'general' as const,
    };
    const profile = await saveHealthProfile(appDb, input, null, env.clock.t);
    const view = await renderHook(() => useLocalSnapshot());
    unmount = view.unmount;
    await act(() => view.result.current.refresh(deps));
    expect(view.result.current.data.planning?.profile?.revision).toBe(profile.revision);
    jest.mocked(loadLocalSnapshot).mockClear();
    notifyCount = 0;

    const writer = createDatabaseScope(baseDb);
    const held = writer.transaction(async tx => {
      await tx.runAsync("INSERT INTO app_settings(key,value) VALUES('snapshot_profile_gate','1')");
      entered.resolve();
      await release.promise;
      if (rollback) throw new Error('snapshot-profile-independent-rollback');
    });
    pending.push(held);
    await entered.promise;

    let refreshSettled = false;
    let saveSettled = false;
    const refresh = view.result.current.refresh(deps).then(() => { refreshSettled = true; });
    const save = createHealthPlanning(deps).save({ ...input, heightCm: 171 }, profile.revision)
      .catch(() => null).then(saved => { saveSettled = true; return saved; });
    pending.push(refresh, save);
    await new Promise(resolve => setImmediate(resolve));
    expect(refreshSettled).toBe(false);
    expect(saveSettled).toBe(false);

    release.resolve();
    if (rollback) await expect(held).rejects.toThrow('snapshot-profile-independent-rollback');
    else await held;
    await act(() => refresh);
    const saved = await save;
    expect(saved?.revision).toBe(profile.revision + 1);
    const snapshot = await jest.mocked(loadLocalSnapshot).mock.results.at(-1)!.value as Awaited<ReturnType<typeof loadLocalSnapshot>>;
    expect(snapshot.retry).toBe(false);
    expect(snapshot.value.plan.status).toBe('fulfilled');
    expect(snapshot.value.failed.status).toBe('fulfilled');
    expect(snapshot.value.recordDates?.status).toBe('fulfilled');
    expect(snapshot.value.dateFloorSources?.status).toBe('fulfilled');
    expect((await appDb.getFirstAsync<{ revision: number }>("SELECT revision FROM health_profiles WHERE id='local'"))?.revision).toBe(profile.revision + 1);
    expect(await appDb.getFirstAsync("SELECT 1 FROM app_settings WHERE key='snapshot_profile_gate'") !== null).toBe(!rollback);
    expect(notifyCount).toBe(1);
  } finally {
    release.resolve();
    await Promise.allSettled(pending);
    if (unmount) await unmount();
    await lease.close().catch(() => undefined);
  }
});

test('fontScale changes leave the business snapshot alone', async () => {
  const view = await mountApp();
  jest.mocked(loadLocalSnapshot).mockClear();
  mockFontScale = 1.3;
  await view.rerender(<App />);
  expect(loadLocalSnapshot).not.toHaveBeenCalled();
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

test('后台暂停同步定时器，回到前台立即恢复，卸载时再次清理', async () => {
  const sync = { start: jest.fn(), pause: jest.fn(), subscribeToRemoteChanges: jest.fn(() => jest.fn()) } as unknown as CloudSyncController;
  const deps = { ...env.deps, sync };
  const navRef = { current: initialNav() };
  const refresh = jest.fn(async () => undefined) as unknown as ReturnType<typeof useLocalSnapshot>['refresh'];
  const refreshJobStatus = jest.fn(async () => false) as unknown as ReturnType<typeof useLocalSnapshot>['refreshJobStatus'];
  const recoverHomeSnapshot = jest.fn() as unknown as ReturnType<typeof useLocalSnapshot>['recoverHomeSnapshot'];
  const refreshRecordsAll = jest.fn(async () => undefined);
  const runQueue = jest.fn(async () => undefined);
  const bumpDetailEpoch = jest.fn();
  const setRecordNotificationsActive = jest.fn();
  const view = await renderHook(() => {
    useAppLifecycle({ deps, navRef, refresh, refreshJobStatus, recoverHomeSnapshot, refreshRecordsAll,
      runQueue, running: false, bumpDetailEpoch, setRecordNotificationsActive });
  });
  await waitFor(() => expect(sync.start).toHaveBeenCalledTimes(1));
  await act(async () => { for (const listener of mockAppStateListeners) listener('background'); });
  expect(sync.pause).toHaveBeenCalledTimes(1);
  await act(async () => { for (const listener of mockAppStateListeners) listener('active'); });
  expect(sync.start).toHaveBeenCalledTimes(2);
  await view.unmount();
  expect(sync.pause).toHaveBeenCalledTimes(2);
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

test('S-03 合并回执通过现有页面订阅自动显示已提交的新档案值', async () => {
  let sequence = 0;
  const online = { value: false };
  const controller = new CloudSyncController({
    db: env.deps.db, ownerUserId: 'owner-a', datasetId: 'dataset-a', ownerCurrent: () => true,
    newId: () => `00000000-0000-4000-8000-${(++sequence).toString(16).padStart(12, '0')}`,
    now: env.deps.now, online: async () => online.value, deferAutomaticStart: true,
    authorized: async (path, body) => {
      if (path === '/v1/sync/push') {
        const operations = (body as { operations: { operation_id: string; entity_type: string; entity_id: string;
          payload: { profile?: { revision: number; input_json: string } } }[] }).operations;
        return { generation: 1, results: operations.map(operation => {
          if (operation.entity_type !== 'profile') return { operation_id: operation.operation_id, status: 'accepted',
            entity_type: operation.entity_type, entity_id: operation.entity_id, revision: 1 };
          const profile = operation.payload.profile!;
          const input = JSON.parse(profile.input_json) as Record<string, unknown>;
          const record = { entity_type: 'profile', entity_id: 'local', revision: 2, deleted: false,
            payload: { ...operation.payload, profile: { ...profile, revision: 2,
              input_json: JSON.stringify({ ...input, heightCm: 180 }) } } };
          return { operation_id: operation.operation_id, status: 'accepted', entity_type: 'profile', entity_id: 'local', revision: 2, record };
        }) };
      }
      if (path === '/v1/sync/pull') return { generation: 1, changes: [], next_cursor: (body as { cursor: number }).cursor, has_more: false };
      throw new Error(`unexpected ${path}`);
    },
  });
  try {
    await initializeSyncState(env.deps.db, { ownerUserId: 'owner-a', datasetId: 'dataset-a', deviceId: 'device-a' }, 1);
    await env.deps.db.runAsync("UPDATE sync_state SET privacy_version=?,consented_at=1,generation=1,bootstrap_complete=1,last_status='idle' WHERE id=1",
      [HEALTH_SYNC_CONSENT_VERSION]);
    await saveHealthProfile(env.deps.db, { age: 31, heightCm: 170, weightKg: 70, sex: 'male', activity: 'moderate',
      goal: 'maintain', healthScope: 'general' }, null, env.clock.t);
    const deps = { ...env.deps, sync: controller };
    const navRef = { current: initialNav() };
    const bumpDetailEpoch = jest.fn();
    const view = await renderHook(() => {
      const snapshot = useLocalSnapshot();
      useAppLifecycle({ deps, navRef, refresh: snapshot.refresh, refreshJobStatus: snapshot.refreshJobStatus,
        recoverHomeSnapshot: snapshot.recoverHomeSnapshot, refreshRecordsAll: jest.fn(async () => undefined),
        runQueue: jest.fn(async () => undefined), running: false, bumpDetailEpoch, setRecordNotificationsActive: jest.fn() });
      return snapshot;
    });
    try {
      await act(() => view.result.current.refresh(deps));
      expect(view.result.current.data.planning?.profile?.input).toMatchObject({ age: 31, heightCm: 170 });
      jest.mocked(loadLocalSnapshot).mockClear();
      online.value = true;
      await act(() => controller.runNow());
      await waitFor(() => expect(view.result.current.data.planning?.profile?.input).toMatchObject({ age: 31, heightCm: 180 }));
      expect(bumpDetailEpoch).toHaveBeenCalledTimes(1);
      expect(loadLocalSnapshot).toHaveBeenCalledTimes(1);
      expect((await controller.getStatus()).phase).toBe('idle');
    } finally { await view.unmount(); }
  } finally { await controller.close(); }
});

test('job badges update independently from a failed counter and retain its last value', async () => {
  await env.deps.db.runAsync("UPDATE ai_jobs SET state='failed_final'");
  await env.deps.db.runAsync("UPDATE meals SET status='failed_final'");
  const view = await renderHook(() => useLocalSnapshot());
  await act(() => view.result.current.refresh(env.deps));
  expect(view.result.current.data.failedCount).toBe(1);
  await env.deps.db.runAsync("UPDATE ai_jobs SET state='queued'");
  await env.deps.db.runAsync("UPDATE meals SET status='queued'");
  const isCurrent = () => true;
  const counter = jest.spyOn(mealRepository, 'countFailedRecognition')
    .mockRejectedValueOnce(new Error('fixture count read')).mockRejectedValueOnce(new Error('fixture count read'));
  await act(async () => { await view.result.current.refreshJobStatus(env.deps, isCurrent); });
  const dashboard = () => view.result.current.data.dashboard;
  expect(dashboard()).toMatchObject({ data: { meals: [{ jobState: 'queued' }] } });
  await env.deps.db.runAsync("UPDATE ai_jobs SET state='processing'");
  await env.deps.db.runAsync("UPDATE meals SET status='processing'");
  jest.mocked(loadLocalSnapshot).mockClear();
  await act(async () => { await view.result.current.refreshJobStatus(env.deps, isCurrent); });
  expect(dashboard()).toMatchObject({ data: { meals: [{ jobState: 'processing' }] } });
  expect(view.result.current.data.failedCount).toBe(1);
  expect(counter).toHaveBeenCalledTimes(2);
  expect(loadLocalSnapshot).not.toHaveBeenCalled();
  await env.deps.db.runAsync("UPDATE ai_jobs SET state='queued'");
  await env.deps.db.runAsync("UPDATE meals SET status='queued'");
  jest.spyOn(env.deps.db, 'getAllAsync').mockRejectedValueOnce(new Error('fixture meal read'));
  await act(async () => { await view.result.current.refreshJobStatus(env.deps, isCurrent); });
  expect(dashboard()).toMatchObject({ data: { meals: [{ jobState: 'processing' }] } });
  expect(view.result.current.data.failedCount).toBe(0);
  await view.unmount();
});

test.each([false, true])('a running heartbeat recovers an unavailable home without overlapping or looping (foreground recovery %s)', async useForeground => {
  const timers = jest.spyOn(globalThis, 'setInterval');
  const full = jest.mocked(loadLocalSnapshot);
  const ready = await full(env.deps, false, undefined, false, false);
  const failed = { ...ready, retry: false, value: { ...ready.value,
    dashboard: { status: 'rejected' as const, reason: new Error('fixture exhausted reader') } } };
  full.mockResolvedValueOnce(failed);
  const navRef = { current: initialNav() };
  const inputs = { deps: env.deps, navRef, refreshRecordsAll: jest.fn(async () => undefined),
    runQueue: jest.fn(async () => undefined), running: true, bumpDetailEpoch: jest.fn(),
    setRecordNotificationsActive: jest.fn() };
  const view = await renderHook(() => {
    const snapshot = useLocalSnapshot();
    useAppLifecycle({ ...inputs, refresh: snapshot.refresh, refreshJobStatus: snapshot.refreshJobStatus,
      recoverHomeSnapshot: snapshot.recoverHomeSnapshot });
    return snapshot;
  });
  await act(() => view.result.current.refresh(env.deps));
  expect(view.result.current.data.dashboard.kind).toBe('error');
  full.mockClear();
  let finish!: (value: typeof ready) => void;
  full.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const callback = timers.mock.calls.findLast(([, delay]) => delay === 2_000)?.[0];
  if (typeof callback !== 'function') throw new Error('missing heartbeat');
  await act(() => { callback(); callback(); });
  expect(full).toHaveBeenCalledTimes(1);
  expect(full).toHaveBeenLastCalledWith(env.deps, expect.any(Boolean), expect.any(String), false, false);
  await act(() => finish(useForeground ? failed : ready));
  await act(() => { callback(); callback(); });
  expect(full).toHaveBeenCalledTimes(1);
  if (useForeground) {
    const appState = mockAppStateListeners[0]!;
    await act(() => { appState('background'); appState('active'); });
  }
  expect(view.result.current.data.dashboard.kind).toBe('ready');
  expect(env.calls).toHaveLength(0);
  await view.unmount();
});

test('the recognition heartbeat updates job badges and failure count without reloading nutrition or Key', async () => {
  const timers = jest.spyOn(globalThis, 'setInterval');
  const signature = jest.spyOn(mealRepository, 'inFlightJobSignature');
  const navRef = { current: initialNav() };
  const runQueue = jest.fn<Parameters<typeof useAppLifecycle>[0]['runQueue']>().mockResolvedValue(undefined);
  const refreshRecordsAll = jest.fn(async () => undefined);
  const bumpDetailEpoch = jest.fn();
  const setRecordNotificationsActive = jest.fn();
  const view = await renderHook((running: boolean) => {
    const snapshot = useLocalSnapshot();
    useAppLifecycle({ deps: env.deps, navRef, refresh: snapshot.refresh, refreshJobStatus: snapshot.refreshJobStatus,
      recoverHomeSnapshot: snapshot.recoverHomeSnapshot,
      refreshRecordsAll, runQueue, bumpDetailEpoch, running, setRecordNotificationsActive });
    return snapshot;
  }, { initialProps: false });
  const tick = (delay: number) => act(async () => {
    const callback = timers.mock.calls.findLast(([, ms]) => ms === delay)?.[0];
    if (typeof callback !== 'function') throw new Error('Expected a heartbeat');
    callback();
  });
  const dashboard = () => {
    const value = view.result.current.data.dashboard;
    if (value.kind !== 'ready') throw new Error('Expected dashboard data');
    return value.data;
  };
  const changeJob = (state: string, updatedAt: number, mealStatus = state) => env.deps.db.transaction(async tx => {
    await tx.runAsync('UPDATE ai_jobs SET state=?,updated_at=?', [state, updatedAt]);
    await tx.runAsync('UPDATE meals SET status=?', [mealStatus]);
  });
  const enter = (state: string) => act(async () => {
    mockCurrentAppState = state;
    for (const listener of mockAppStateListeners) listener(state);
  });
  await act(() => view.result.current.refresh(env.deps));
  await tick(30_000);
  expect(loadLocalSnapshot).toHaveBeenLastCalledWith(env.deps, expect.any(Boolean), dashboard().statisticsDate, false, false);
  jest.mocked(loadLocalSnapshot).mockClear();
  await view.rerender(true);
  const original = dashboard();
  await changeJob('processing', 1);
  await tick(2_000);
  expect(dashboard().meals[0]).toMatchObject({ status: 'processing', jobState: 'processing' });
  expect(dashboard().meals[0]?.nutrition).toBe(original.meals[0]?.nutrition);
  expect(dashboard().total).toBe(original.total);
  const processing = dashboard();
  await tick(2_000);
  expect(dashboard()).toBe(processing);
  await changeJob('failed_final', 2);
  await tick(2_000);
  expect(dashboard().meals[0]).toMatchObject({ status: 'failed_final', jobState: 'failed_final' });
  expect(view.result.current.data.failedCount).toBe(1);
  await changeJob('retry_wait', 3);
  await tick(2_000);
  expect(dashboard().meals[0]?.jobState).toBe('retry_wait');
  expect(view.result.current.data.failedCount).toBe(0);
  await changeJob('cancelled', 4, 'local_saved');
  await tick(2_000);
  expect(dashboard().meals[0]).toMatchObject({ status: 'local_saved', jobState: null });
  await changeJob('processing', 5);
  await tick(2_000);
  await changeJob('completed', 6);
  await env.deps.db.runAsync(`INSERT INTO food_items (id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,
    protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index)
    SELECT 'fixture-food',m.id,m.revision,'米饭','active',100,80,120,2,1,20,'database','fixture','v1','[]',6,j.photo_id,j.id,0
    FROM meals m JOIN ai_jobs j ON j.meal_id=m.id`);
  await tick(2_000);
  expect(dashboard().meals[0]).toMatchObject({ status: 'completed', jobState: 'completed', names: ['米饭'] });
  expect(dashboard().total?.kcal).toBe(100);
  expect(loadLocalSnapshot).not.toHaveBeenCalled();
  expect(refreshRecordsAll).not.toHaveBeenCalled();
  expect(bumpDetailEpoch).not.toHaveBeenCalled();
  const checks = signature.mock.calls.length;
  await enter('background');
  await changeJob('failed_final', 7, 'completed');
  await tick(2_000);
  expect(signature).toHaveBeenCalledTimes(checks);
  await enter('active');
  expect(dashboard().meals[0]).toMatchObject({ status: 'completed', jobState: 'failed_final' });
  expect(dashboard().total?.kcal).toBe(100);
  expect(runQueue).toHaveBeenLastCalledWith(env.deps, 'app_resume');
  expect(env.calls).toHaveLength(0);
  await view.unmount();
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
  const runnable = jest.spyOn(mealRepository, 'hasInterruptedJobs').mockResolvedValue(true);
  const refresh = jest.fn<Parameters<typeof useAppLifecycle>[0]['refresh']>().mockResolvedValue(undefined);
  const refreshJobStatus = jest.fn<Parameters<typeof useAppLifecycle>[0]['refreshJobStatus']>().mockResolvedValue(true);
  const runQueue = jest.fn<Parameters<typeof useAppLifecycle>[0]['runQueue']>().mockResolvedValue(undefined);
  const inputs = {
    deps: env.deps, navRef: { current: initialNav() }, refresh, refreshJobStatus,
    recoverHomeSnapshot: jest.fn(() => undefined), setRecordNotificationsActive: jest.fn(),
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
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(refreshJobStatus).toHaveBeenCalledTimes(1);
  expect(inputs.refreshRecordsAll).not.toHaveBeenCalled();
  expect(inputs.bumpDetailEpoch).not.toHaveBeenCalled();
  signature.mockResolvedValueOnce('changed-job');
  await fireTimer(2);
  expect(refreshJobStatus).toHaveBeenCalledTimes(2);
  expect(refresh).toHaveBeenCalledTimes(1);

  let finishSignature!: (value: string) => void;
  signature.mockImplementationOnce(() => new Promise((resolve) => { finishSignature = resolve; }));
  await fireTimer(2);
  await view.rerender(false);
  expect(timers.mock.calls.map(([, delay]) => delay)).toEqual([30_000, 30_000, 2_000, 30_000]);
  expect(clear.mock.calls.map(([id]) => id)).toContain(timers.mock.results[2]!.value);
  await act(() => finishSignature('new-job'));
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(refreshJobStatus).toHaveBeenCalledTimes(2);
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

test('background settlement does not invalidate a later targeted run or its notifications', async () => {
  const runner = jest.mocked(runPendingJobs);
  let finishBackground!: (value: typeof summary) => void;
  let finishTarget!: (value: typeof summary) => void;
  runner.mockReturnValueOnce(new Promise<typeof summary>(resolve => { finishBackground = resolve; }))
    .mockReturnValueOnce(new Promise<typeof summary>(resolve => { finishTarget = resolve; }));
  const navRef = { current: initialNav({ name: 'meal', mealId: 'current' }) };
  const refresh = jest.fn(async () => undefined);
  const refreshRecords = jest.fn(async () => undefined);
  const bumpDetailEpoch = jest.fn();
  const view = await renderHook(() => {
    const { lifetime } = useLocalSnapshot();
    return useJobQueue({ lifetime, navRef, refresh, refreshRecords, bumpDetailEpoch });
  });
  const { runQueue, cancelRun } = view.result.current;
  let background!: Promise<void>;
  let target!: Promise<void>;
  await act(() => {
    background = runQueue(env.deps, 'app_start');
    target = runQueue(env.deps, 'manual', 'job-current');
  });
  expect(runner).toHaveBeenCalledTimes(1);
  const first = runner.mock.calls[0]![1]!;
  expect(first.localOnly).toBe(true);
  await act(async () => { finishBackground(summary); await background; });
  expect(runner).toHaveBeenCalledTimes(2);
  const second = runner.mock.calls[1]![1]!;
  expect(second.targetJobId).toBe('job-current');
  expect(first.signal).not.toBe(second.signal);
  expect(view.result.current.running).toBe(true);
  expect(view.result.current.runQueue).toBe(runQueue);
  expect(view.result.current.cancelRun).toBe(cancelRun);

  await act(() => first.onRecordsChanged?.('current'));
  expect(refreshRecords).not.toHaveBeenCalled();
  await act(() => second.onRecordsChanged?.('other'));
  expect(bumpDetailEpoch).not.toHaveBeenCalled();
  navRef.current = initialNav({ name: 'meal', mealId: 'new-current' });
  await act(() => second.onRecordsChanged?.('new-current'));
  expect(bumpDetailEpoch).toHaveBeenCalledTimes(1);
  expect(refreshRecords).toHaveBeenCalledTimes(2);
  cancelRun();
  expect(first.signal?.aborted).toBe(false);
  expect(second.signal?.aborted).toBe(true);

  await view.unmount();
  await act(async () => { second.onRecordsChanged?.(); finishTarget(summary); await target; });
  expect(refreshRecords).toHaveBeenCalledTimes(2);
  expect(bumpDetailEpoch).toHaveBeenCalledTimes(1);
  expect(refresh).not.toHaveBeenCalled();
  await runQueue(env.deps, 'manual');
  expect(runner).toHaveBeenCalledTimes(2);
  expect(env.calls).toHaveLength(0);
});

test('queue reads current options and keeps the records route on incremental refresh when sign-in is required', async () => {
  const runner = jest.mocked(runPendingJobs);
  const navRef = { current: initialNav({ name: 'records', date: null }) };
  const lifetime = { current: { alive: true, lifecycle: 1 } };
  const refresh = jest.fn<Parameters<typeof useJobQueue>[0]['refresh']>().mockResolvedValue(undefined);
  const refreshRecords = jest.fn(async () => undefined);
  const bumpDetailEpoch = jest.fn();
  const view = await renderHook(() => useJobQueue({ lifetime, navRef, refresh, refreshRecords, bumpDetailEpoch }));
  const { runQueue } = view.result.current;
  await act(() => { view.result.current.setTimeoutSec(25); });
  expect(view.result.current.runQueue).toBe(runQueue);
  runner.mockResolvedValueOnce({ ...summary, stopReason: 'sign_in' });
  await act(() => runQueue(env.deps, 'manual'));
  expect(runner.mock.calls[0]?.[1]).toMatchObject({ timeoutMs: 25_000 });
  expect(view.result.current.lastRun?.stopReason).toBe('sign_in');
  expect(view.result.current.running).toBe(false);
  expect(refresh).not.toHaveBeenCalled();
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

test('queue notifications batch both meals, flush on settlement and respect a 500ms maximum', async () => {
  jest.useFakeTimers();
  try {
    const timeouts = jest.spyOn(globalThis, 'setTimeout');
    const clearTimeouts = jest.spyOn(globalThis, 'clearTimeout');
    let finishRun!: (value: typeof summary) => void;
    jest.mocked(runPendingJobs).mockReturnValueOnce(new Promise(resolve => { finishRun = resolve; }));
    const navRef = { current: initialNav({ name: 'meal', mealId: 'first' }) };
    const refreshRecords = jest.fn(async () => undefined);
    const bumpDetailEpoch = jest.fn();
    const refresh = jest.fn(async () => undefined);
    const view = await renderHook(() => {
      const { lifetime } = useLocalSnapshot();
      return useJobQueue({ lifetime, navRef, refresh, refreshRecords, bumpDetailEpoch });
    });
    let run!: Promise<void>;
    await act(() => { run = view.result.current.runQueue(env.deps, 'manual', 'job'); });
    const notify = jest.mocked(runPendingJobs).mock.calls[0]![1]!.onRecordsChanged!;
    const advance = (ms: number) => act(() => { jest.advanceTimersByTime(ms); });

    await act(() => { notify('first', 'started'); notify('second', 'settled'); });
    expect(refreshRecords).toHaveBeenCalledTimes(1);
    expect(bumpDetailEpoch).toHaveBeenCalledTimes(1);
    await advance(500);
    expect(refreshRecords).toHaveBeenCalledTimes(1);

    navRef.current = initialNav({ name: 'meal', mealId: 'second' });
    await act(() => notify('second', 'started'));
    for (let i = 0; i < 3; i += 1) {
      await advance(150);
      await act(() => notify('first', 'started'));
    }
    await advance(49);
    expect(refreshRecords).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(refreshRecords).toHaveBeenCalledTimes(2);
    expect(bumpDetailEpoch).toHaveBeenCalledTimes(2);

    await act(() => notify('second', 'started'));
    await act(() => view.result.current.setRecordNotificationsActive(false));
    await advance(500);
    expect(refreshRecords).toHaveBeenCalledTimes(2);
    await act(() => notify('first', 'settled'));
    expect(refreshRecords).toHaveBeenCalledTimes(3);
    expect(bumpDetailEpoch).toHaveBeenCalledTimes(2);
    await act(() => view.result.current.setRecordNotificationsActive(true));

    await act(() => notify('second', 'started'));
    await act(() => view.result.current.cancelRun());
    expect(refreshRecords).toHaveBeenCalledTimes(3);
    await advance(500);
    expect(refreshRecords).toHaveBeenCalledTimes(3);
    await act(() => notify('second', 'settled'));
    expect(refreshRecords).toHaveBeenCalledTimes(4);

    await act(async () => { finishRun(summary); await run; });
    expect(refreshRecords).toHaveBeenCalledTimes(4);
    jest.mocked(runPendingJobs).mockReturnValueOnce(new Promise(resolve => { finishRun = resolve; }));
    await act(() => { run = view.result.current.runQueue(env.deps, 'manual', 'next-job'); });
    const next = jest.mocked(runPendingJobs).mock.calls.at(-1)![1]!.onRecordsChanged!;
    await act(() => next('second', 'started'));
    const expiry = timeouts.mock.results[timeouts.mock.calls.findLastIndex(([, ms]) => ms === 200)]?.value;
    expect(expiry).toBeDefined();
    await view.unmount();
    expect(clearTimeouts.mock.calls.some(([handle]) => handle === expiry)).toBe(true);
    await act(async () => { next('second', 'settled'); finishRun(summary); await run; });
    await advance(500);
    expect(refreshRecords).toHaveBeenCalledTimes(4);
    expect(env.calls).toHaveLength(0);
  } finally {
    jest.restoreAllMocks();
    jest.useRealTimers();
  }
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


test('cold boot displays a complete snapshot before starting the background queue', async () => {
  jest.mocked(runPendingJobs).mockImplementationOnce(() => new Promise(() => undefined));
  await mountApp(false);
  await waitFor(() => expect(home().state.kind).toBe('ready'));
  expect(loadLocalSnapshot).toHaveBeenCalledTimes(1);
  expect(runPendingJobs).not.toHaveBeenCalled();
  await waitFor(() => expect(runPendingJobs).toHaveBeenCalledWith(env.deps, expect.objectContaining({ trigger: 'app_start' })));
});
