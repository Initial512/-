/**
 * 用例：启动数据准备。
 * 先并入旧版本留下的待确认新增食物，再并发读取档案标记、餐食数，供首屏路由判断。
 * 数据库初始化、重试与 React 状态仍留在 useAppBoot。
 */
import type { AppDeps } from './deps.ts';
import { logger } from '../infrastructure/logging/logger.ts';
import { acceptAllPendingAppends } from '../infrastructure/persistence/appendPhotoRepository.ts';
import { loadPlanningState } from '../infrastructure/persistence/healthRepository.ts';
import { countMeals } from '../infrastructure/persistence/mealRepository.ts';
import { createDatabaseScope } from '../infrastructure/persistence/sqlDatabase.ts';

export interface StartupState {
  planningReadable: boolean;
  hasProfile: boolean;
  onboardingSeen: boolean;
  mealCount: number;
}

export async function reconcileStartupAppends(deps: AppDeps): Promise<void> {
  // 旧版本留下的「待确认新增食物」也直接并入这一餐，不再让用户勾选。
  await acceptAllPendingAppends(createDatabaseScope(deps.db), deps.now()).catch(() => logger.warn('append.auto_accept_startup_failed', {}));
}

export async function prepareStartupState(deps: AppDeps): Promise<StartupState> {
  await reconcileStartupAppends(deps);
  const [planState, count] = await Promise.all([
    loadPlanningState(createDatabaseScope(deps.db), deps.now()).catch(() => null),
    countMeals(createDatabaseScope(deps.db)),
  ]);
  return { planningReadable: !!planState, hasProfile: !!planState?.profile, onboardingSeen: !!planState?.onboardingSeen, mealCount: count };
}
