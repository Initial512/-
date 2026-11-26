import * as Network from 'expo-network';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { AppState } from 'react-native';
import type { AppDeps } from '../application/deps.ts';
import { createAppLifecycleQueries } from '../application/appLifecycleQueries.ts';
import { computeStatisticsDate } from '../domain/time/statisticsDate.ts';
import { currentRoute, type NavState } from './navigation/stack.ts';
import { createQueueTriggers } from './queueTriggers.ts';
import type { useLocalSnapshot } from './useLocalSnapshot.ts';

export function useAppLifecycle({ deps, startupReady, navRef, refresh, refreshJobStatus, recoverHomeSnapshot, refreshRecordsAll, runQueue, running, bumpDetailEpoch, setRecordNotificationsActive }: {
  deps: AppDeps | null;
  startupReady?: boolean;
  navRef: RefObject<NavState>;
  refresh: ReturnType<typeof useLocalSnapshot>['refresh'];
  refreshJobStatus: ReturnType<typeof useLocalSnapshot>['refreshJobStatus'];
  recoverHomeSnapshot: ReturnType<typeof useLocalSnapshot>['recoverHomeSnapshot'];
  refreshRecordsAll: () => Promise<void>;
  runQueue: (deps: AppDeps, trigger: string) => Promise<void>;
  running: boolean;
  bumpDetailEpoch: () => void;
  setRecordNotificationsActive: (active: boolean) => void;
}) {
  const [online, setOnline] = useState<boolean | null>(null);
  // 跨过 04:00 统计日边界时自增，用来让 today 重新推导（记录页据此刷新）。
  const [, pulseDay] = useState(0);
  const dayRef = useRef<{ statistics: string; calendar: string } | null>(null);
  const foregroundVersion = useRef(0);
  // 每次挂载只跑一次「启动触发」，切换账号后重新启动。
  const coldStartScheduled = useRef(false);
  const queries = useMemo(() => deps ? createAppLifecycleQueries({ db: deps.db, now: deps.now }) : null, [deps]);

  // 回到前台 / 网络恢复时补做
  useEffect(() => {
    if (!deps || !queries || startupReady === false) return;
    let active = true;
    let lastAppState = AppState.currentState ?? 'unknown';
    let eligibilityVersion = 0;
    let queueArmed = startupReady === undefined || coldStartScheduled.current;
    let syncArmed = queueArmed;
    const inForeground = () => lastAppState === 'active' || lastAppState === 'unknown';
    const startSync = () => { if (syncArmed && inForeground()) deps.sync?.start(); };
    const triggers = createQueueTriggers((trigger) => queueArmed ? runQueue(deps, trigger) : Promise.resolve(), lastAppState);
    const refreshRemoteData = () => {
      if (!active) return;
      if (currentRoute(navRef.current).name === 'records') void refreshRecordsAll();
      else void refresh(deps);
      bumpDetailEpoch();
    };
    const unsubscribeSync = deps.sync?.subscribeToRemoteChanges(refreshRemoteData);
    const unsubscribePhotos = deps.photoCloud?.subscribeToChanges(refreshRemoteData);
    setRecordNotificationsActive(lastAppState === 'active' || lastAppState === 'unknown');
    const startQueue = () => {
      queueArmed = true;
      coldStartScheduled.current = true;
      if (inForeground()) void triggers.start();
    };
    const queueTimer = !queueArmed ? setTimeout(startQueue, 300) : undefined;
    const syncTimer = !syncArmed ? setTimeout(() => { syncArmed = true; startSync(); }, 900) : undefined;
    if (queueArmed && !coldStartScheduled.current) { startQueue(); startSync(); }
    const appSub = AppState.addEventListener('change', (state) => {
      if (!active) return;
      if (state !== lastAppState) {
        lastAppState = state;
        eligibilityVersion += 1;
        foregroundVersion.current += 1;
      }
      setRecordNotificationsActive(state === 'active');
      if (state === 'active') {
        startSync();
        // 只刷新当前可见页要用的数据。记录页由 RecordsDataController 自己读，若这里再 refresh()
        // 会把同一天的 dashboard 算两遍（首页快照 + 记录页数据），listRecordDates 也会重复。
        const name = currentRoute(navRef.current).name;
        if (name === 'records') void refreshRecordsAll();
        else void refresh(deps);
        bumpDetailEpoch();
      }
      void triggers.appState(state);
    });
    let wasOnline: boolean | null = null;
    let receivedNetworkEvent = false;
    const netSub = Network.addNetworkStateListener((s) => {
      if (!active) return;
      receivedNetworkEvent = true;
      const nowOnline = s.isConnected === true && s.isInternetReachable !== false;
      if (nowOnline !== wasOnline) eligibilityVersion += 1;
      setOnline(nowOnline);
      if (nowOnline) startSync();
      void triggers.network(nowOnline);
      wasOnline = nowOnline;
    });
    Network.getNetworkStateAsync().then((s) => { if (active && !receivedNetworkEvent) { wasOnline = s.isConnected === true && s.isInternetReachable !== false; setOnline(wasOnline); if (wasOnline) startSync(); void triggers.network(wasOnline); } }).catch(() => undefined);
    // 前台尽力唤醒到期任务；没有排队任务时连队列都不启动（避免每 30s 读一遍 Key 与配置）。
    const dueTimer = setInterval(() => {
      if (!active || AppState.currentState !== 'active') return;
      // 离线时直接跳过：hasRunnableJobs 不含网络条件，唤醒后 doRun 仍要付 3~5 次 Keystore
      // 解密 + 一次原生网络查询才能得出「离线」。恢复联网时 network 监听会自己触发一次。
      if (wasOnline === false) return;
      startSync();
      const startedWith = eligibilityVersion;
      void (deps.visionGateway ? Promise.resolve(true) : queries.hasRunnableJobs()).then((has) => {
        // 查询期间发生的恢复事件已经由监听器处理，旧查询不再另起一轮。
        if (has && active && startedWith === eligibilityVersion && AppState.currentState === 'active' && wasOnline !== false) {
          return runQueue(deps, 'due_check');
        }
      }).catch(() => undefined);
    }, 30_000);
    return () => { active = false; clearTimeout(queueTimer); clearTimeout(syncTimer); clearInterval(dueTimer); appSub.remove(); netSub.remove(); unsubscribeSync?.();
      unsubscribePhotos?.(); };
  }, [deps, startupReady, queries, runQueue, refresh, refreshRecordsAll, navRef, bumpDetailEpoch, setRecordNotificationsActive]);

  // 只有首页需要心跳。识别期间由任务指纹驱动状态切片，记录页和详情页由队列通知刷新。
  useEffect(() => {
    if (!deps || !queries || startupReady === false) return;
    // 统计日（04:00 日界）与自然日（0 点）任一变化都要重渲染：前者换「今天」，后者切换首页凌晨提示。
    const readDays = () => {
      const now = deps.now();
      const offset = deps.tzOffsetMin();
      return { statistics: computeStatisticsDate(now, offset), calendar: computeStatisticsDate(now, offset, 0) };
    };
    dayRef.current ??= readDays();
    let active = true;
    let lastSignature: string | null = null;
    let checking = false;
    const timer = setInterval(() => {
      if (!active || AppState.currentState !== 'active') return;
      const days = readDays();
      const statisticsDayChanged = dayRef.current?.statistics !== days.statistics;
      if (statisticsDayChanged || dayRef.current?.calendar !== days.calendar) {
        // 跨过 04:00 统计日边界：重算 today，记录页据此自动刷新。
        dayRef.current = days;
        pulseDay((n) => n + 1);
      }
      if (currentRoute(navRef.current).name !== 'home') return;
      if (!running || statisticsDayChanged) { void refresh(deps, false, false); return; }
      if (checking) return;
      if (recoverHomeSnapshot(deps)) return;
      checking = true;
      const startedIn = foregroundVersion.current;
      const isCurrent = () => active && startedIn === foregroundVersion.current
        && AppState.currentState === 'active' && currentRoute(navRef.current).name === 'home';
      void queries.inFlightJobSignature().then(async (sig) => {
        if (!isCurrent()) return;
        if (sig === lastSignature) return;
        if (await refreshJobStatus(deps, isCurrent)) lastSignature = sig;
      }).catch(() => undefined).finally(() => { checking = false; });
    }, running ? 2_000 : 30_000);
    return () => { active = false; clearInterval(timer); };
  }, [deps, startupReady, queries, refresh, refreshJobStatus, recoverHomeSnapshot, running, navRef]);

  return { online };
}
