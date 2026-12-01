/**
 * 用例：健康档案与营养目标。
 * 屏幕只通过这层读写档案；事务、乐观锁（expectedRevision）与错误码仍由 healthRepository 负责，这里只做组合与依赖注入。
 */
import type { ProfileDetails } from '../domain/health/profileDetails.ts';
import type { HealthInput } from '../domain/health/nutritionPlan.ts';
import {
  confirmNutritionPlan,
  estimateFromPlan,
  loadPlanningState,
  PlanningError,
  prepareNutritionPlan,
  saveHealthProfile,
  skipHealthOnboarding,
  type HealthProfile,
  type PlanningState,
  type StoredPlan,
} from '../infrastructure/persistence/healthRepository.ts';
import { createDatabaseScope } from '../infrastructure/persistence/sqlDatabase.ts';
import type { AppDeps } from './deps.ts';

export interface HealthPlanning {
  /** 与 deps.now() 同源；屏幕用它做展示与「28 天复核」判断。 */
  now(): number;
  read(options?: { includePlanDetails?: boolean }): Promise<PlanningState>;
  save(input: HealthInput, expectedRevision: number | null, details?: ProfileDetails): Promise<HealthProfile>;
  preview(profileRevision: number): Promise<StoredPlan>;
  confirm(planId: string): Promise<StoredPlan>;
  skipOnboarding(): Promise<void>;
}

/** 复用同一实现，保证屏幕的错误 instanceof 判断不变。 */
export { estimateFromPlan, PlanningError };
export type { HealthProfile, PlanningState, StoredPlan };

export function createHealthPlanning(deps: AppDeps): HealthPlanning {
  return {
    now: () => deps.now(),
    read: (options) => loadPlanningState(createDatabaseScope(deps.db), deps.now(), options),
    save: async (input, expectedRevision, details) => {
      const db = createDatabaseScope(deps.db);
      if (deps.canCreateHealthProfile && !deps.canCreateHealthProfile()) {
        const existing = await db.getFirstAsync("SELECT id FROM health_profiles WHERE id='local'");
        if (!existing) throw new Error('请先注册并登录后再新建健康档案');
      }
      return saveHealthProfile(db, input, expectedRevision, deps.now(), details);
    },
    preview: (profileRevision) => prepareNutritionPlan(createDatabaseScope(deps.db), deps.newId(), profileRevision, deps.now()),
    confirm: (planId) => confirmNutritionPlan(createDatabaseScope(deps.db), planId, deps.now()),
    skipOnboarding: () => skipHealthOnboarding(createDatabaseScope(deps.db)),
  };
}
