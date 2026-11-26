import { recoverAndroidPhotoTemp } from '../infrastructure/photos/androidPhotoTemp.ts';
import { useEffect, useRef, useState, type Dispatch } from 'react';
import { resumeDataClear } from '../application/clearData.ts';
import type { AppDeps } from '../application/deps.ts';
import { deferredStartupMaintenance, recoverOnStartup } from '../application/keyAndMaintenance.ts';
import { prepareStartupState, reconcileStartupAppends } from '../application/startupQueries.ts';
import { createAppDeps } from '../bootstrap/composition.ts';
import { logger } from '../infrastructure/logging/logger.ts';
import { retryLocal } from './localRecovery.ts';
import type { NavAction } from './navigation/stack.ts';
import { initialAppRoute } from './startup.ts';

export function useAppBoot({ dispatch, refresh, accountScoped = false, screenSettled = true }: {
  dispatch: Dispatch<NavAction>;
  refresh: (deps: AppDeps) => Promise<void>;
  accountScoped?: boolean;
  screenSettled?: boolean;
}) {
  const [deps, setDeps] = useState<AppDeps | null>(null);
  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [initAttempt, setInitAttempt] = useState(0);
  const [startupReady, setStartupReady] = useState(false);
  const maintenanceStarted = useRef<AppDeps | null>(null);

  // 启动：打开数据库 → 迁移 → 一致性修复 → 决定首页还是欢迎页；界面恢复只读，不启动收费队列。
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const d = await retryLocal(createAppDeps, () => !cancelled);
        if (cancelled) return;
        const cleared = await resumeDataClear(d);
        if (cancelled) return;
        // 首屏前只做队列依赖的任务恢复；目录遍历、残留回收放到首屏之后。
        await recoverOnStartup(d);
        if (accountScoped) await reconcileStartupAppends(d);
        const route = accountScoped
          ? { name: 'home' } as const
          : initialAppRoute(await retryLocal(() => prepareStartupState(d), () => !cancelled), false, !!cleared);
        if (cancelled) return;
        // Read the initial home snapshot before mounting UI that would immediately be replaced.
        if (route.name === 'home') await refresh(d);
        if (cancelled) return;
        dispatch({ type: 'reset', stack: [route] });
        setDeps(d);
        setReady(true);
        if (route.name !== 'home') void refresh(d);
      } catch (e) {
        if (!cancelled) setInitError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => { cancelled = true; };
  }, [refresh, initAttempt, dispatch, accountScoped]);

  useEffect(() => {
    if (!ready || !screenSettled || startupReady) return;
    const frame = requestAnimationFrame(() => setStartupReady(true));
    return () => cancelAnimationFrame(frame);
  }, [ready, screenSettled, startupReady]);

  useEffect(() => {
    if (!startupReady || !deps || maintenanceStarted.current === deps) return;
    const timer = setTimeout(() => {
      maintenanceStarted.current = deps;
      void recoverAndroidPhotoTemp().catch(() => logger.warn('startup.photo_temp_recovery_failed'));
      void deferredStartupMaintenance(deps)
        .then(m => logger.info('startup.recovery', m))
        .catch(() => logger.warn('startup.deferred_maintenance_failed'));
    }, 2_500);
    return () => clearTimeout(timer);
  }, [startupReady, deps]);

  const retryInit = () => {
    setInitError(null);
    setInitAttempt((n) => n + 1);
  };

  return { deps, ready, initError, retryInit, startupReady };
}
