/**
 * 用例：追加结果采纳与已有任务的重试授权。
 * 只做编排：事务、状态机与预算仍由仓储函数负责；Key 闸门与实例读取在此处串行。
 */
import { resolveAppend } from '../infrastructure/persistence/appendPhotoRepository.ts';
import { authorizeJobs } from '../infrastructure/persistence/mealRepository.ts';
import type { SqlDatabase } from '../infrastructure/persistence/sqlDatabase.ts';
import { withKeyGate } from './keyGate.ts';

export interface MealAppendDeps {
  db: SqlDatabase;
  now: () => number;
  verifiedKeyInstance: () => Promise<string | null>;
}

export interface MealAppend {
  resolvePendingAppend(input: { mealId: string; jobId: string; indices: number[] }): Promise<void>;
  /** 返回本次实际授权的任务数；无有效 Key 实例时抛错，文案与此前一致。 */
  authorizeRetryJob(input: { jobId: string }): Promise<number>;
}

export function createMealAppend(deps: MealAppendDeps): MealAppend {
  return {
    resolvePendingAppend: ({ mealId, jobId, indices }) => resolveAppend(deps.db, mealId, jobId, indices, deps.now()),
    authorizeRetryJob: ({ jobId }) => withKeyGate(async () => {
      const instance = await deps.verifiedKeyInstance();
      if (!instance) throw new Error('请先重新测试 Key');
      return authorizeJobs(deps.db, [jobId], instance, deps.now(), 'manual');
    }),
  };
}
