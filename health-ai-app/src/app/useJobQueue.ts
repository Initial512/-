import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { AppDeps } from '../application/deps.ts';
import { runPendingJobs, type RunSummary } from '../application/jobRunner.ts';
import { logger } from '../infrastructure/logging/logger.ts';
import { currentRoute, type NavState } from './navigation/stack.ts';
import type { useLocalSnapshot } from './useLocalSnapshot.ts';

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
  useEffect(() => () => { abortRef.current?.abort(); }, []);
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
          // 只有正在看的那一餐才需要重查详情；队列识别别的餐食时不要连带刷新当前页。
          onRecordsChanged: (changedMealId) => {
            if (!lifetime.current.alive || lifetime.current.lifecycle !== startedIn || abortRef.current !== controller) return;
            const open = currentRoute(navRef.current);
            if (open.name === 'meal' && (!changedMealId || open.mealId === changedMealId)) bumpDetailEpoch();
            void refreshRecords();
          } });
        keyPaused = result.stopReason === 'key_paused';
        if (!joined && lifetime.current.alive && lifetime.current.lifecycle === startedIn) setLastRun(result);
      } catch (e) {
        logger.error('queue.run_crashed', { message: e instanceof Error ? e.message : 'unknown' });
      } finally {
        // 收尾只做一次：由发起这一轮的一方负责。
        if (!joined) {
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
  }, [refresh, refreshRecords, navRef, lifetime, bumpDetailEpoch]);
  useEffect(() => { runQueueRef.current = runQueue; }, [runQueue]);

  const cancelRun = useCallback(() => abortRef.current?.abort(), []);

  return { runQueue, operations, running, lastRun, jsonMode, setJsonMode, timeoutSec, setTimeoutSec, cancelRun };
}
