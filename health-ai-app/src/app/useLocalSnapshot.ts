import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppDeps } from '../application/deps.ts';
import { computeStatisticsDate } from '../domain/time/statisticsDate.ts';
import type { DashboardState } from '../features/dashboard/dashboardState.ts';
import { resolveHomeDate } from '../features/dashboard/homeDate.ts';
import { logger } from '../infrastructure/logging/logger.ts';
import type { PlanningState } from '../infrastructure/persistence/healthRepository.ts';
import type { MealListRow } from '../infrastructure/persistence/mealRepository.ts';
import type { KeyState, SnapshotRequest } from './appTypes.ts';
import { isInternalBuild } from '../config/featureFlags.ts';
import { createLocalReader } from './localRecovery.ts';
import { loadHomeJobStatus, loadLocalSnapshot, type LocalSnapshot } from '../application/homeSnapshot.ts';

function keepEqualValues<T extends string | number>(previous: T[], next: T[]): T[] {
  return previous.length === next.length && previous.every((value, index) => value === next[index]) ? previous : next;
}

export function useLocalSnapshot() {
  const [planning, setPlanning] = useState<PlanningState | null>(null);
  // null follows the current 04:00 statistics day; explicit past dates survive refresh/tab changes.
  const [homeDate, setHomeDate] = useState<string | null>(null);
  const homeDateRef = useRef<string | null>(null);
  const [homeCalendar, setHomeCalendar] = useState(false);
  const [homeRecordDates, setHomeRecordDates] = useState<string[]>([]);
  const [dateFloorSources, setDateFloorSources] = useState<number[]>([]);
  const [dashboard, setDashboard] = useState<DashboardState>({ kind: 'loading' });
  const [keyState, setKeyState] = useState<KeyState>({ kind: 'loading', hasKey: null, pauseReason: null });
  const [failedCount, setFailedCount] = useState(0);
  const [meals, setMeals] = useState<MealListRow[]>([]);
  const [mealCount, setMealCount] = useState(0);
  const lifetimeRef = useRef({ alive: false, lifecycle: 0 });
  const readerRef = useRef<ReturnType<typeof createLocalReader<SnapshotRequest, LocalSnapshot>> | null>(null);
  const metadataRefreshFailed = useRef(false);
  // 心跳刷新内容不变时不 setState：否则每次都换新对象，首页整棵子树每 30 秒 reconcile 一次。
  const dashboardSig = useRef<string | null>(null);
  const latestDashboard = useRef(dashboard);
  const pendingSnapshot = useRef<Promise<void> | null>(null);
  const attemptedHeartbeatRecovery = useRef(false);
  const planningSig = useRef<string | null>(null);
  const showDashboard = useCallback((next: DashboardState) => {
    const sig = next.kind === 'ready' ? JSON.stringify(next.data) : null;
    if (sig !== null && sig === dashboardSig.current) return;
    dashboardSig.current = sig;
    latestDashboard.current = next;
    if (next.kind === 'ready') attemptedHeartbeatRecovery.current = false;
    setDashboard(next);
  }, []);
  const showPlanning = useCallback((next: PlanningState | null) => {
    const sig = JSON.stringify(next);
    if (sig === planningSig.current) return;
    planningSig.current = sig;
    setPlanning(next);
  }, []);
  const showKeyState = useCallback((next: KeyState) => {
    setKeyState(previous => previous.kind === next.kind && previous.hasKey === next.hasKey &&
      previous.pauseReason === next.pauseReason ? previous : next);
  }, []);

  /**
   * @param includePicker 是否顺带读「日历 / 补记下限」那两项查询。30 秒心跳传 false：
   *   它们与首页渲染无关，结果又几乎不变，没必要每次都做全历史 DISTINCT。
   * @param includeKey 是否读 Key 状态。普通首页心跳传 false。
   */
  const refresh = useCallback((d: AppDeps, includePicker = true, includeKey = true) => {
    const reader = readerRef.current;
    if (!reader) return Promise.resolve();
    const currentDay = computeStatisticsDate(d.now(), d.tzOffsetMin());
    const snapshot = reader.request({ deps: d, forDate: resolveHomeDate(homeDateRef.current, currentDay), includePicker, includeKey });
    pendingSnapshot.current = snapshot;
    return snapshot.finally(() => {
      if (pendingSnapshot.current === snapshot) pendingSnapshot.current = null;
    });
  }, []);

  const recoverHomeSnapshot = useCallback((d: AppDeps) => {
    if (!lifetimeRef.current.alive || latestDashboard.current.kind === 'ready'
      || pendingSnapshot.current || attemptedHeartbeatRecovery.current) return;
    // One bounded reader cycle per unavailable snapshot. Explicit and foreground reads can still recover it.
    attemptedHeartbeatRecovery.current = true;
    return refresh(d, false, false);
  }, [refresh]);

  const refreshJobStatus = useCallback(async (d: AppDeps, isCurrent: () => boolean) => {
    const previous = latestDashboard.current;
    const lifecycle = lifetimeRef.current.lifecycle;
    if (previous.kind !== 'ready' || pendingSnapshot.current) return false;
    const next = await loadHomeJobStatus(d, previous.data);
    if (!isCurrent() || !lifetimeRef.current.alive || lifecycle !== lifetimeRef.current.lifecycle
      || pendingSnapshot.current || latestDashboard.current !== previous) return false;
    if (next.failures.status === 'fulfilled') setFailedCount(next.failures.value);
    if (next.dashboard.status === 'fulfilled' && next.dashboard.value !== previous.data) {
      showDashboard({ kind: 'ready', data: next.dashboard.value });
    }
    const complete = next.dashboard.status === 'fulfilled' && next.failures.status === 'fulfilled';
    if (!complete) logger.warn('dashboard.job_status_read_failed', {
      dashboard: next.dashboard.status, failedCount: next.failures.status,
    });
    return complete;
  }, [showDashboard]);

  const selectHomeDate = useCallback((deps: AppDeps, date: string) => {
    const currentDay = computeStatisticsDate(deps.now(), deps.tzOffsetMin());
    if (date > currentDay) return;
    const selected = date === currentDay ? null : date;
    homeDateRef.current = selected;
    setHomeDate(selected);
    setHomeCalendar(false);
    showDashboard({ kind: 'loading' });
    return refresh(deps);
  }, [refresh, showDashboard]);

  // 本机数据与 Key 独立读取；短暂失败时只重试本机读取，不调用 AI 队列。
  useEffect(() => {
    const lifetime = lifetimeRef.current;
    lifetime.alive = true;
    lifetime.lifecycle += 1;
    const reader = createLocalReader<SnapshotRequest, LocalSnapshot>({
      merge: (previous, next) => previous.deps === next.deps ? {
        ...next, includeKey: previous.includeKey || next.includeKey, includePicker: previous.includePicker || next.includePicker,
      } : next,
      load: ({ deps: d, forDate, includePicker, includeKey }) => loadLocalSnapshot(d, isInternalBuild(), forDate, includePicker, includeKey),
      publish: (snapshot) => {
        // null = 本次没读（心跳的轻量模式），保留上一次的值，不要当成"没有记录"。
        metadataRefreshFailed.current = snapshot.dashboard.status === 'rejected' || snapshot.recordDates?.status === 'rejected';
        const recordDates = snapshot.recordDates;
        const floorSources = snapshot.dateFloorSources;
        if (recordDates?.status === 'fulfilled') setHomeRecordDates(previous => keepEqualValues(previous, recordDates.value));
        if (floorSources?.status === 'fulfilled') setDateFloorSources(previous => keepEqualValues(previous, floorSources.value));
        showPlanning(snapshot.plan.status === 'fulfilled' ? snapshot.plan.value : null);
        showDashboard(snapshot.dashboard.status === 'fulfilled' ? { kind: 'ready', data: snapshot.dashboard.value } : { kind: 'error' });
        if (snapshot.key.status === 'fulfilled' && snapshot.key.value) {
          showKeyState({ kind: snapshot.key.value.kind, hasKey: snapshot.key.value.kind !== 'none', pauseReason: snapshot.key.value.pauseReason });
        } else if (snapshot.key.status === 'rejected') {
          showKeyState({ kind: 'error', hasKey: null, pauseReason: null });
        }
        if (snapshot.failed.status === 'fulfilled') setFailedCount(snapshot.failed.value);
        if (snapshot.internal.status === 'fulfilled' && snapshot.internal.value) { setMeals(snapshot.internal.value[0]); setMealCount(snapshot.internal.value[1]); }
        if (snapshot.dashboard.status === 'rejected' || snapshot.key.status === 'rejected') logger.error('dashboard.load_failed', {});
      },
      onError: () => {
        metadataRefreshFailed.current = true;
        showDashboard({ kind: 'error' });
        showKeyState({ kind: 'error', hasKey: null, pauseReason: null });
        logger.error('dashboard.load_failed', {});
      },
    });
    readerRef.current = reader;
    return () => { lifetime.alive = false; lifetime.lifecycle += 1; reader.dispose(); if (readerRef.current === reader) readerRef.current = null; };
  }, [showDashboard, showKeyState, showPlanning]);

  const data = useMemo(
    () => ({ planning, homeRecordDates, dateFloorSources, dashboard, keyState, failedCount, meals, mealCount }),
    [planning, homeRecordDates, dateFloorSources, dashboard, keyState, failedCount, meals, mealCount],
  );
  const home = useMemo(
    () => ({ date: homeDate, calendar: homeCalendar, setCalendar: setHomeCalendar, select: selectHomeDate }),
    [homeDate, homeCalendar, selectHomeDate],
  );
  return useMemo(() => ({
    data,
    home,
    refresh,
    refreshJobStatus,
    recoverHomeSnapshot,
    lifetime: lifetimeRef,
    metadataRefreshFailed,
  }), [data, home, refresh, refreshJobStatus, recoverHomeSnapshot]);
}
