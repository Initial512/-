/**
 * 用例：读取一餐的详情视图。
 * 只接收数据库与查询 AI 网关账号标识的能力，不依赖完整 AppDeps；事务、查询与降级规则都在这里。
 */
import type { DashboardMeal } from '../domain/dashboard/dashboard.ts';
import type { ExcludedFood } from '../domain/recognition/foodRecognition.ts';
import { listMealPhotos, pendingAppend, type MealPhoto } from '../infrastructure/persistence/appendPhotoRepository.ts';
import { loadDashboardMeal } from '../infrastructure/persistence/dashboardRepository.ts';
import { loadHistoricalExcludedEvidence } from '../infrastructure/persistence/mealEvidenceRepository.ts';
import { countMealPhotos, findMealRecord, type MealListRow } from '../infrastructure/persistence/mealRepository.ts';
import { pendingReplace } from '../infrastructure/persistence/replacePhotoRepository.ts';
import { createDatabaseScope, type SqlDatabaseSource } from '../infrastructure/persistence/sqlDatabase.ts';
import { pendingRetake } from './retakeRecovery.ts';

export interface MealDetailDeps {
  db: SqlDatabaseSource;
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
 * 读取顺序必须与旧实现一致：先读主记录（失败直接抛出），成功后再读其余项。
 * 单连接串行队列下这些读取实际按顺序执行；allSettled 的作用是单项失败只降级对应字段。
 * 附加读取单项失败只降级对应字段，不改变其他字段与主记录。
 */
export function createMealDetailReader(deps: MealDetailDeps): MealDetailReader {
  return {
    async read(mealId, appendJobId) {
      const record = await findMealRecord(createDatabaseScope(deps.db), mealId, appendJobId);
      const results = await Promise.allSettled([
        record ? loadDashboardMeal(createDatabaseScope(deps.db), record.statistics_date, mealId) : Promise.resolve(null),
        listMealPhotos(createDatabaseScope(deps.db), mealId),
        pendingAppend(createDatabaseScope(deps.db), mealId),
        pendingReplace(createDatabaseScope(deps.db), mealId),
        deps.verifiedKeyInstance(),
        loadHistoricalExcludedEvidence(createDatabaseScope(deps.db), mealId),
        record ? pendingRetake(createDatabaseScope(deps.db), mealId) : Promise.resolve(null),
      ] as const);
      const [mealResult, photosResult, appendResult, replaceResult, keyResult, evidenceResult, retakeResult] = results;
      const photoCount = photosResult.status === 'fulfilled'
        ? photosResult.value.length
        : await countMealPhotos(createDatabaseScope(deps.db), mealId).catch(() => 1);
      return {
        mealId,
        record,
        meal: mealResult.status === 'fulfilled' ? mealResult.value : null,
        photoCount,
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
