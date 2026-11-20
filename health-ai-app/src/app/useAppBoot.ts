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

export function useAppBoot({ dispatch, refresh, newlyRegistered = false }: {
  dispatch: Dispatch<NavAction>;
  refresh: (deps: AppDeps) => Promise<void>;
  newlyRegistered?: boolean;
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
        // 首屏前只做队列依赖的任务恢复；目录遍历、残留回收放到首屏之后。
        const recovered = await recoverOnStartup(d);
        const startup = await retryLocal(() => prepareStartupState(d), () => !cancelled);
        if (cancelled) return;
        // W1-13：只有真正的新装才进 W1；覆盖安装的旧用户（有餐食、Key、档案或看过引导）一律回首页
        const route = initialAppRoute(startup, !!d.visionGateway, newlyRegistered, !!cleared);
        dispatch({ type: 'reset', stack: [route] });
        setDeps(d);
        // 先出页面骨架（首页卡片显示读取中），再填数据；快照不再挡在首屏前。
        setReady(true);
        if (route.name !== 'home') void refresh(d);
        void recoverAndroidPhotoTemp().catch(() => logger.warn('startup.photo_temp_recovery_failed'));
        void deferredStartupMaintenance(d).then((m) => logger.info('startup.recovery', { recovered, ...m }));
      } catch (e) {
        if (!cancelled) setInitError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => { cancelled = true; };
  }, [refresh, initAttempt, dispatch, newlyRegistered]);

  const retryInit = () => {
    setInitError(null);
    setInitAttempt((n) => n + 1);
  };

  return { deps, ready, initError, retryInit };
}
