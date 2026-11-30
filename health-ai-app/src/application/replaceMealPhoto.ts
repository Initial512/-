import { withLocalActivity } from '../infrastructure/maintenanceLock.ts';
import type { AppDeps } from './deps.ts';
import { resolveReplace, type ReplaceSelection } from '../infrastructure/persistence/replacePhotoRepository.ts';
import { createDatabaseScope } from '../infrastructure/persistence/sqlDatabase.ts';
export type { ReplaceSelection } from '../infrastructure/persistence/replacePhotoRepository.ts';

/** 采纳或放弃多图餐食的「局部纠正」结果（数据仍沿用 replace_photo:v1: 键与 replace_review 字段）。 */
export function resolveMealReplacement(deps: AppDeps, mealId: string, jobId: string, accept: boolean, selection?: ReplaceSelection): Promise<void> {
  return withLocalActivity(async () => {
    const result = await resolveReplace(createDatabaseScope(deps.db), mealId, jobId, accept, deps.now(), selection);
    if (result.stale && accept) throw new Error('餐食或目标照片已变化，候选已放弃');
  });
}
