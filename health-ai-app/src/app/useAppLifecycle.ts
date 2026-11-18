import * as Network from 'expo-network';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { AppState } from 'react-native';
import type { AppDeps } from '../application/deps.ts';
import { createAppLifecycleQueries } from '../application/appLifecycleQueries.ts';
import { computeStatisticsDate } from '../domain/time/statisticsDate.ts';
import { currentRoute, type NavState } from './navigation/stack.ts';
import { createQueueTriggers } from './queueTriggers.ts';
import type { useLocalSnapshot } from './useLocalSnapshot.ts';

export function useAppLifecycle({ deps, navRef, refresh, refreshRecordsAll, runQueue, running, bumpDetailEpoch }: {
  deps: AppDeps | null;
  navRef: RefObject<NavState>;
  refresh: ReturnType<typeof useLocalSnapshot>['refresh'];
  refreshRecordsAll: () => Promise<void>;
  runQueue: (deps: AppDeps, trigger: string) => Promise<void>;
  running: boolean;
  bumpDetailEpoch: () => void;
}) {
  const [online, setOnline] = useState<boolean | null>(null);
  // 跨过 04:00 统计日边界时自增，用来让 today 重新推导（记录页据此刷新）。
  const [, pulseDay] = useState(0);
  const statsDayRef = useRef<string | null>(null);
  // 每次挂载只跑一次「启动触发」。放在 ref 而不是模块级变量：数据清除后 AppContent
  // 会以新的 key 重新挂载，那时应该像一次新的启动，而不是沿用上一个实例的标记。
  const coldStartScheduled = useRef(false);
  const queries = useMemo(() => deps ? createAppLifecycleQueries({ db: deps.db, now: deps.now }) : null, [deps]);

  // 回到前台 / 网络恢复时补做
  useEffect(() => {
    if (!deps || !queries) return;
    let active = true;
    let lastAppState = AppState.currentState ?? 'unknown';
    let eligibilityVersion = 0;
    const triggers = createQueueTriggers((trigger) => runQueue(deps, trigger), lastAppState);
    if (!coldStartScheduled.current) { coldStartScheduled.current = true; void triggers.start(); }
    const appSub = AppState.addEventListener('change', (state) => {
      if (!active) return;
      if (state !== lastAppState) {
        lastAppState = state;
        eligibilityVersion += 1;
      }
      if (state === 'active') {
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
      void triggers.network(nowOnline);
      wasOnline = nowOnline;
    });
    Network.getNetworkStateAsync().then((s) => { if (active && !receivedNetworkEvent) { wasOnline = s.isConnected === true && s.isInternetReachable !== false; setOnline(wasOnline); void triggers.network(wasOnline); } }).catch(() => undefined);
    // 前台尽力唤醒到期任务；没有排队任务时连队列都不启动（避免每 30s 读一遍 Key 与配置）。
    const dueTimer = setInterval(() => {
      if (!active || AppState.currentState !== 'active') return;
      // 离线时直接跳过：hasRunnableJobs 不含网络条件，唤醒后 doRun 仍要付 3~5 次 Keystore
      // 解密 + 一次原生网络查询才能得出「离线」。恢复联网时 network 监听会自己触发一次。
      if (wasOnline === false) return;
      const startedWith = eligibilityVersion;
      void (deps.visionGateway ? Promise.resolve(true) : queries.hasRunnableJobs()).then((has) => {
        // 查询期间发生的恢复事件已经由监听器处理，旧查询不再另起一轮。
        if (has && active && startedWith === eligibilityVersion && AppState.currentState === 'active' && wasOnline !== false) {
          return runQueue(deps, 'due_check');
        }
      }).catch(() => undefined);
    }, 30_000);
    return () => { active = false; clearInterval(dueTimer); appSub.remove(); netSub.remove(); };
  }, [deps, queries, runQueue, refresh, refreshRecordsAll, navRef, bumpDetailEpoch]);

  // 心跳只服务当前可见页：首页需要整份快照；记录页与详情页分别由 RecordsDataController 和
  // detailEpoch 驱动。空闲停在其它页面时，心跳不读快照、不读 SecureStore。
  useEffect(() => {
    if (!deps || !queries) return;
    // 统计日（04:00 日界）与自然日（0 点）任一变化都要重渲染：前者换「今天」，后者切换首页凌晨提示。
    const dayKey = () => `${computeStatisticsDate(deps.now(), deps.tzOffsetMin())}|${computeStatisticsDate(deps.now(), deps.tzOffsetMin(), 0)}`;
    statsDayRef.current ??= dayKey();
    let active = true;
    let lastSignature: string | null = null;
    const timer = setInterval(() => {
      if (!active || AppState.currentState !== 'active') return;
      const currentDay = dayKey();
      if (statsDayRef.current !== currentDay) {
        // 跨过 04:00 统计日边界：重算 today，记录页据此自动刷新。
        statsDayRef.current = currentDay;
        pulseDay((n) => n + 1);
      }
      if (currentRoute(navRef.current).name !== 'home') return;
      if (!running) { void refresh(deps, false, false); return; }
      // 识别中每 2 秒只查一条在途任务指纹；没变就不读快照，也不触发首页重渲染。
      void queries.inFlightJobSignature().then((sig) => {
        if (!active || AppState.currentState !== 'active' || currentRoute(navRef.current).name !== 'home') return;
        if (sig === lastSignature) return;
        lastSignature = sig;
        return refresh(deps, false, false);
      }).catch(() => undefined);
    }, running ? 2_000 : 30_000);
    return () => { active = false; clearInterval(timer); };
  }, [deps, queries, refresh, running, navRef]);

  return { online };
}
