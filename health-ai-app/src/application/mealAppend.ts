/**
 * 用例：采纳待确认的追加结果。
 * 逐次授权用例（authorizeRetryJob / authorizeAppendJob / queueCorrection）已无生产调用方，
 * 只作为安全测试夹具保留在 __tests__/helpers/legacyMealAppend.ts；不得在界面中重新接入逐次授权弹窗。
 */
import { resolveAppend } from '../infrastructure/persistence/appendPhotoRepository.ts';
import { createDatabaseScope, type SqlDatabaseSource } from '../infrastructure/persistence/sqlDatabase.ts';

export interface MealAppendDeps {
  db: SqlDatabaseSource;
  now: () => number;
  newId: () => string;
  verifiedKeyInstance: () => Promise<string | null>;
}

export interface MealAppend {
  resolvePendingAppend(input: { mealId: string; jobId: string; indices: number[] }): Promise<void>;
}

export function createMealAppend(deps: MealAppendDeps): MealAppend {
  return {
    resolvePendingAppend: ({ mealId, jobId, indices }) => resolveAppend(createDatabaseScope(deps.db), mealId, jobId, indices, deps.now()),
  };
}
