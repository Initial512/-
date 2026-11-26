import { recoverAndroidPhotoTemp } from '../infrastructure/photos/androidPhotoTemp.ts';
import { useEffect, useState, type Dispatch } from 'react';
import { resumeDataClear } from '../application/clearData.ts';
import type { AppDeps } from '../application/deps.ts';
import { deferredStartupMaintenance, recoverOnStartup } from '../application/keyAndMaintenance.ts';
import { prepareStartupState } from '../application/startupQueries.ts';
import { createAppDeps } from '../bootstrap/composition.ts';
import { logger } from '../infrastructure/logging/logger.ts';
import { retryLocal } from './localRecovery.ts';
import type { NavAction } from './navigation/stack.ts';
import { initialAppRoute } from './startup.ts';

export function useAppBoot({ dispatch, refresh, accountScoped = false }: {
  dispatch: Dispatch<NavAction>;
  refresh: (deps: AppDeps) => Promise<void>;
  accountScoped?: boolean;
}) {
  const [deps, setDeps] = useState<AppDeps | null>(null);
  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [initAttempt, setInitAttempt] = useState(0);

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
        const recovered = await recoverOnStartup(d);
        const startup = await retryLocal(() => prepareStartupState(d), () => !cancelled);
        if (cancelled) return;
        // 账号模式直接进入首页，独立运行的版本保留自己的首次引导。
        const route = initialAppRoute(startup, accountScoped, !!cleared);
        dispatch({ type: 'reset', stack: [route] });
        setDeps(d);
        // 先出页面骨架（首页卡片显示读取中），再填数据；快照不再挡在首屏前。
        setReady(true);
        if (route.name !== 'home') void refresh(d);
        void recoverAndroidPhotoTemp().catch(() => logger.warn('startup.photo_temp_recovery_failed'));
        void deferredStartupMaintenance(d)
          .then((m) => { if (!cancelled) logger.info('startup.recovery', { recovered, ...m }); })
          .catch(() => logger.warn('startup.deferred_maintenance_failed'));
      } catch (e) {
        if (!cancelled) setInitError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => { cancelled = true; };
  }, [refresh, initAttempt, dispatch, accountScoped]);

  const retryInit = () => {
    setInitError(null);
    setInitAttempt((n) => n + 1);
  };

  return { deps, ready, initError, retryInit };
}
