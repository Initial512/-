import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { AppState } from 'react-native';
import type { AppDeps } from '../application/deps.ts';
import { runPendingJobs, type RunSummary } from '../application/jobRunner.ts';
import { logger } from '../infrastructure/logging/logger.ts';
import { currentRoute, type NavState } from './navigation/stack.ts';
import type { useLocalSnapshot } from './useLocalSnapshot.ts';

const RECORD_NOTIFICATION_DELAY = 200;
const RECORD_NOTIFICATION_MAX_WAIT = 500;

export function useJobQueue({ lifetime, navRef, refresh, refreshRecords, bumpDetailEpoch }: {
  lifetime: ReturnType<typeof useLocalSnapshot>['lifetime'];
  navRef: RefObject<NavState>;
  refresh: ReturnType<typeof useLocalSnapshot>['refresh'];
  refreshRecords: () => Promise<void>;
  bumpDetailEpoch: () => void;
}) {
  const [running, setRunning] = useState(false);
  const [lastRun, setLastRun] = useState<RunSummary | null>(null);
  const [jsonMode, setJsonMode] = useState(false);
  const [timeoutSec, setTimeoutSec] = useState<number>(60);
  const abortRef = useRef<AbortController | null>(null);
  const notifications = useRef<{
    active: boolean;
    meals: Set<string | undefined>;
    startedAt: number;
    timer: ReturnType<typeof setTimeout> | null;
  }>({
    active: AppState.currentState !== 'background' && AppState.currentState !== 'inactive',
    meals: new Set(), startedAt: 0, timer: null,
  });
  const stopRecordNotificationTimer = useCallback(() => {
    const batch = notifications.current;
    if (batch.timer !== null) clearTimeout(batch.timer);
    batch.timer = null;
  }, []);
  const clearRecordNotifications = useCallback(() => {
    stopRecordNotificationTimer();
    notifications.current.meals.clear();
  }, [stopRecordNotificationTimer]);
  const setRecordNotificationsActive = useCallback((active: boolean) => {
    notifications.current.active = active;
    if (!active) clearRecordNotifications();
  }, [clearRecordNotifications]);
  const flushRecordNotifications = useCallback(() => {
    const batch = notifications.current;
    if (!batch.meals.size) return;
    const open = currentRoute(navRef.current);
    const refreshDetail = open.name === 'meal' && (batch.meals.has(undefined) || batch.meals.has(open.mealId));
    clearRecordNotifications();
    if (!lifetime.current.alive) return;
    if (refreshDetail) bumpDetailEpoch();
    void refreshRecords();
  }, [lifetime, navRef, bumpDetailEpoch, refreshRecords, clearRecordNotifications]);
  useEffect(() => () => {
    clearRecordNotifications();
    abortRef.current?.abort();
    abortRef.current = null;
  }, [clearRecordNotifications]);
  const optsRef = useRef({ jsonMode, timeoutSec });
  useEffect(() => { optsRef.current = { jsonMode, timeoutSec }; }, [jsonMode, timeoutSec]);

  const chain = useRef(Promise.resolve());
  const active = useRef(new Set<string>());
  const [operations, setOperations] = useState<Record<string, string>>({});
  // 定向任务进行中时到达的非定向（只做本地恢复）触发：记下来，等定向任务全部结束后补跑一次，不再静默丢弃。
  const deferredLocal = useRef<{ d: AppDeps; trigger: string } | null>(null);
  const runQueueRef = useRef<((d: AppDeps, trigger: string, jobId?: string) => Promise<void>) | null>(null);
  const runQueue = useCallback(async (d: AppDeps, trigger: string, jobId?: string) => {
    if ((jobId && active.current.has(jobId)) || !lifetime.current.alive) return;
    const lifecycle = lifetime.current.lifecycle;
    const execute = async () => {
      if (!lifetime.current.alive || lifetime.current.lifecycle !== lifecycle) return;
      const startedIn = lifecycle;
      // 本地恢复触发可共享 controller；明确启动的识别任务按顺序执行。
      // 所以并发调用必须共用同一个 controller，否则 abortRef 会被换成空 controller，「取消」按钮失效。
      const joined = abortRef.current !== null;
      const controller = abortRef.current ?? new AbortController();
      if (!joined) {
        abortRef.current = controller;
        setRunning(true);
        logger.info('queue.run', { trigger });
      }
      let keyPaused = false;
      try {
        const result = await runPendingJobs(d, { trigger, targetJobId: jobId, localOnly: !jobId, signal: controller.signal, jsonMode: optsRef.current.jsonMode, timeoutMs: optsRef.current.timeoutSec * 1000, acceptAppendFoods: true,
          onRecordsChanged: (changedMealId, stage) => {
            if (!lifetime.current.alive || lifetime.current.lifecycle !== startedIn || abortRef.current !== controller) return;
            const batch = notifications.current;
            if (stage === 'started' && (!batch.active || controller.signal.aborted)) return;
            const now = performance.now();
            if (!batch.meals.size) batch.startedAt = now;
            batch.meals.add(changedMealId);
            if (stage !== 'started') { flushRecordNotifications(); return; }
            stopRecordNotificationTimer();
            const remaining = batch.startedAt + RECORD_NOTIFICATION_MAX_WAIT - now;
            if (remaining <= 0) { flushRecordNotifications(); return; }
            batch.timer = setTimeout(flushRecordNotifications, Math.min(RECORD_NOTIFICATION_DELAY, remaining));
          } });
        keyPaused = result.stopReason === 'key_paused';
        if (!joined && abortRef.current === controller && lifetime.current.alive && lifetime.current.lifecycle === startedIn) setLastRun(result);
      } catch (e) {
        logger.error('queue.run_crashed', { message: e instanceof Error ? e.message : 'unknown' });
      } finally {
        // 收尾只做一次：由发起这一轮的一方负责。
        if (!joined && abortRef.current === controller) {
          flushRecordNotifications();
          abortRef.current = null;
          if (lifetime.current.alive && lifetime.current.lifecycle === startedIn) {
            setRunning(false);
            // 首页与 AI Key 页需要整份快照；记录页/详情页已由 onRecordsChanged 增量刷新。Key 被暂停要让所有页立刻看到。
            const routeName = currentRoute(navRef.current).name;
            if (keyPaused || routeName === 'home' || routeName === 'aiKey') await refresh(d);
          }
        }
      }
    };
    if (!jobId) {
      if (!active.current.size) await execute();
      else deferredLocal.current = { d, trigger };
      return;
    }
    active.current.add(jobId);
    setOperations(previous => ({ ...previous, [jobId]: 'running' }));
    const task = chain.current.then(execute);
    chain.current = task.catch(() => undefined);
    try { await task; } finally {
      active.current.delete(jobId);
      // 界面只关心「是否仍在运行」：结束即删除这条记录，长会话里不再按 jobId 无限累积。
      setOperations(({ [jobId]: _finished, ...rest }) => rest);
      const deferred = deferredLocal.current;
      if (deferred && !active.current.size) { deferredLocal.current = null; void runQueueRef.current?.(deferred.d, deferred.trigger); }
    }
  }, [refresh, navRef, lifetime, flushRecordNotifications, stopRecordNotificationTimer]);
  useEffect(() => { runQueueRef.current = runQueue; }, [runQueue]);

  const cancelRun = useCallback(() => {
    abortRef.current?.abort();
    // Keep the meal IDs for the settlement callback, which publishes the persisted state.
    stopRecordNotificationTimer();
  }, [stopRecordNotificationTimer]);

  return { runQueue, operations, running, lastRun, jsonMode, setJsonMode, timeoutSec, setTimeoutSec, cancelRun, setRecordNotificationsActive };
}
