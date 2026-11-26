/**
 * 用例：启动数据准备。
 * 先并入旧版本留下的待确认新增食物，再并发读取档案标记、餐食数与 Key 状态，供首屏路由判断。
 * 数据库初始化、重试与 React 状态仍留在 useAppBoot。
 */
import type { AppDeps } from './deps.ts';
import { logger } from '../infrastructure/logging/logger.ts';
import { acceptAllPendingAppends } from '../infrastructure/persistence/appendPhotoRepository.ts';
import { loadPlanningState } from '../infrastructure/persistence/healthRepository.ts';
import { countMeals } from '../infrastructure/persistence/mealRepository.ts';

export interface StartupState {
  planningReadable: boolean;
  hasProfile: boolean;
  onboardingSeen: boolean;
  mealCount: number;
  hasKey: boolean;
}

export async function reconcileStartupAppends(deps: AppDeps): Promise<void> {
  // 旧版本留下的「待确认新增食物」也直接并入这一餐，不再让用户勾选。
  await acceptAllPendingAppends(deps.db, deps.now()).catch(() => logger.warn('append.auto_accept_startup_failed', {}));
}

export async function prepareStartupState(deps: AppDeps): Promise<StartupState> {
  await reconcileStartupAppends(deps);
  const [planState, count, key] = await Promise.all([
    loadPlanningState(deps.db, deps.now()).catch(() => null),
    countMeals(deps.db),
    // 香港服务构建不读取个人 DeepSeek Key：识别资格只看账号会话。
    deps.visionGateway ? Promise.resolve({ hasKey: false }) : deps.keys.status(),
  ]);
  return { planningReadable: !!planState, hasProfile: !!planState?.profile, onboardingSeen: !!planState?.onboardingSeen, mealCount: count, hasKey: key.hasKey };
}
