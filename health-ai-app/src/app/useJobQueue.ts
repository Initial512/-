import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { AppState } from 'react-native';
import type { AppDeps } from '../application/deps.ts';
import { runPendingJobs, type RunOptions, type RunSummary } from '../application/jobRunner.ts';
import { endRecognitionTiming } from '../application/recognitionTiming.ts';
import { registerQueuedUpload, type QueuedUploadPhoto } from '../application/queuedUpload.ts';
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
  const [timeoutSec, setTimeoutSec] = useState<number>(60);
  const abortRef = useRef<AbortController | null>(null);
  const activeTiming = useRef<{ db: AppDeps['db']; jobId: string } | null>(null);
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
  const optsRef = useRef({ timeoutSec });
  useEffect(() => { optsRef.current = { timeoutSec }; }, [timeoutSec]);

  const chain = useRef(Promise.resolve());
  const active = useRef(new Set<string>());
  const [operations, setOperations] = useState<Record<string, string>>({});
  // 每次只排一个后台恢复，明确启动的任务按顺序执行。
  const queuedBackground = useRef<{ deps: AppDeps; trigger: string } | null>(null);
  const runQueue = useCallback(async (d: AppDeps, trigger: string, jobId?: string, photo?: QueuedUploadPhoto,
    options?: Pick<RunOptions, 'lookupOnly'>) => {
    if ((jobId && active.current.has(jobId)) || !lifetime.current.alive) return;
    const lifecycle = lifetime.current.lifecycle;
    const execute = async (d: AppDeps, trigger: string, jobId?: string) => {
      if (!lifetime.current.alive || lifetime.current.lifecycle !== lifecycle) return;
      const startedIn = lifecycle;
      const controller = new AbortController();
      abortRef.current = controller;
      activeTiming.current = jobId && d.visionGateway ? { db: d.db, jobId } : null;
      setRunning(true);
      logger.info('queue.run', { trigger });
      try {
        const result = await runPendingJobs(d, { ...options, trigger, targetJobId: jobId, localOnly: !jobId, signal: controller.signal, timeoutMs: optsRef.current.timeoutSec * 1000, acceptAppendFoods: true,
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
        if (abortRef.current === controller && lifetime.current.alive && lifetime.current.lifecycle === startedIn) setLastRun(result);
      } catch (e) {
        logger.error('queue.run_crashed', { message: e instanceof Error ? e.message : 'unknown' });
      } finally {
        // 收尾只做一次：由发起这一轮的一方负责。
        if (abortRef.current === controller) {
          flushRecordNotifications();
          abortRef.current = null;
          activeTiming.current = null;
          if (lifetime.current.alive && lifetime.current.lifecycle === startedIn) {
            setRunning(false);
            const routeName = currentRoute(navRef.current).name;
            if (routeName === 'home') await refresh(d);
          }
        }
      }
    };
    if (!jobId) {
      const pending = queuedBackground.current;
      if (pending) {
        pending.deps = d;
        pending.trigger = trigger;
        return;
      }
      const deferred = active.current.size > 0 || abortRef.current !== null;
      const planned = { deps: d, trigger };
      queuedBackground.current = planned;
      const task = chain.current.then(() => {
        queuedBackground.current = null;
        return execute(planned.deps, planned.trigger);
      });
      chain.current = task.catch(() => undefined);
      if (!deferred) await task;
      return;
    }
    active.current.add(jobId);
    const releaseUpload = registerQueuedUpload(d, jobId, photo);
    setOperations(previous => ({ ...previous, [jobId]: 'running' }));
    const task = chain.current.then(() => execute(d, trigger, jobId));
    chain.current = task.catch(() => undefined);
    try { await task; }
    finally {
      releaseUpload();
      active.current.delete(jobId);
      if (lifetime.current.alive && lifetime.current.lifecycle === lifecycle) {
        setOperations(({ [jobId]: _finished, ...rest }) => rest);
      }
    }
  }, [refresh, navRef, lifetime, flushRecordNotifications, stopRecordNotificationTimer]);

  const cancelRun = useCallback(() => {
    const timing = activeTiming.current;
    if (timing) endRecognitionTiming(timing.db, timing.jobId, 'cancelled', 'user_cancelled_run');
    abortRef.current?.abort();
    // Keep the meal IDs for the settlement callback, which publishes the persisted state.
    stopRecordNotificationTimer();
  }, [stopRecordNotificationTimer]);

  return { runQueue, operations, running, lastRun, timeoutSec, setTimeoutSec, cancelRun, setRecordNotificationsActive };
}
