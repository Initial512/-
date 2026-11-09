/**
 * 用例：读取一餐的详情视图。
 * 只接收数据库与「已验证 Key 实例」能力，不依赖完整 AppDeps；事务、查询与降级规则都在这里。
 */
import type { DashboardMeal } from '../domain/dashboard/dashboard.ts';
import type { ExcludedFood } from '../domain/recognition/foodRecognition.ts';
import { listMealPhotos, pendingAppend, type MealPhoto } from '../infrastructure/persistence/appendPhotoRepository.ts';
import { loadDashboard } from '../infrastructure/persistence/dashboardRepository.ts';
import { loadHistoricalExcludedEvidence } from '../infrastructure/persistence/mealEvidenceRepository.ts';
import { countMealPhotos, findMealRecord, type MealListRow } from '../infrastructure/persistence/mealRepository.ts';
import { pendingReplace } from '../infrastructure/persistence/replacePhotoRepository.ts';
import type { SqlDatabase } from '../infrastructure/persistence/sqlDatabase.ts';
import { pendingRetake } from './retakeRecovery.ts';

export interface MealDetailDeps {
  db: SqlDatabase;
  now: () => number;
  tzOffsetMin: () => number;
  verifiedKeyInstance: () => Promise<string | null>;
}

export interface MealDetailView {
  mealId: string;
  record: MealListRow | null;
  meal: DashboardMeal | null;
  photoCount: number;
  photos: MealPhoto[];
  pendingAppend: Awaited<ReturnType<typeof pendingAppend>> | null;
  replacement: Awaited<ReturnType<typeof pendingReplace>> | null;
  retake?: Awaited<ReturnType<typeof pendingRetake>>;
  /** 旧 accepted 追加/替换任务中的 excluded 线索；用于兼容修复前已完成的记录。 */
  historicalExcluded: ExcludedFood[];
  consentMatches: boolean;
  /** 任一附加读取失败；主记录读取失败不走这里，直接抛出。 */
  degraded: boolean;
}

export interface MealDetailReader {
  read(mealId: string, appendJobId?: string): Promise<MealDetailView>;
}

/**
 * 读取顺序必须与旧实现一致：先读主记录（失败直接抛出），成功后并发读其余 5 项。
 * 附加读取单项失败只降级对应字段，不改变其他字段与主记录。
 */
export function createMealDetailReader(deps: MealDetailDeps): MealDetailReader {
  return {
    async read(mealId, appendJobId) {
      const record = await findMealRecord(deps.db, mealId, appendJobId);
      const results = await Promise.allSettled([
        record ? loadDashboard(deps.db, deps.now(), deps.tzOffsetMin(), record.statistics_date) : Promise.resolve(null),
        countMealPhotos(deps.db, mealId),
        listMealPhotos(deps.db, mealId),
        pendingAppend(deps.db, mealId),
        pendingReplace(deps.db, mealId),
        deps.verifiedKeyInstance(),
        loadHistoricalExcludedEvidence(deps.db, mealId),
        record ? pendingRetake(deps.db, mealId) : Promise.resolve(null),
      ] as const);
      const [dashboardResult, countResult, photosResult, appendResult, replaceResult, keyResult, evidenceResult, retakeResult] = results;
      const dashboard = dashboardResult.status === 'fulfilled' ? dashboardResult.value : null;
      return {
        mealId,
        record,
        meal: dashboard?.meals.find((meal) => meal.id === mealId) ?? null,
        photoCount: countResult.status === 'fulfilled' ? countResult.value : 1,
        photos: photosResult.status === 'fulfilled' ? photosResult.value : [],
        pendingAppend: appendResult.status === 'fulfilled' ? appendResult.value : null,
        replacement: replaceResult.status === 'fulfilled' ? replaceResult.value : null,
        retake: retakeResult.status === 'fulfilled' ? retakeResult.value : null,
        historicalExcluded: evidenceResult.status === 'fulfilled' ? evidenceResult.value : [],
        consentMatches: keyResult.status === 'fulfilled' && !!keyResult.value && record?.consent_key_instance_id === keyResult.value,
        degraded: results.some((result) => result.status === 'rejected'),
      };
    },
  };
}
