/**
 * 用例：追加结果采纳、追加授权与已有任务的重试授权。
 * 只做编排：事务、状态机与预算仍由仓储函数负责；Key 闸门与实例读取在此处串行。
 */
import { resolveAppend } from '../infrastructure/persistence/appendPhotoRepository.ts';
import { authorizeJobs, getKeyPauseReason, setPhotoTaskDescription } from '../infrastructure/persistence/mealRepository.ts';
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
  /**
   * 手动追加的「确认费用并识别」：说明写入（事务 A）与授权（事务 B）保持分离。
   * assertCurrent 依赖调用方的当前路由与 consent ref，因此由调用方传入，并在说明写入前后各执行一次。
   */
  authorizeAppendJob(input: { mealId: string; jobId: string; description?: string; assertCurrent: () => void }): Promise<number>;
}

export function createMealAppend(deps: MealAppendDeps): MealAppend {
  return {
    resolvePendingAppend: ({ mealId, jobId, indices }) => resolveAppend(deps.db, mealId, jobId, indices, deps.now()),
    authorizeRetryJob: ({ jobId }) => withKeyGate(async () => {
      const instance = await deps.verifiedKeyInstance();
      if (!instance) throw new Error('请先重新测试 Key');
      return authorizeJobs(deps.db, [jobId], instance, deps.now(), 'manual');
    }),
    authorizeAppendJob: ({ mealId, jobId, description, assertCurrent }) => withKeyGate(async () => {
      assertCurrent();
      const job = await deps.db.getFirstAsync<{ meal_id: string }>('SELECT meal_id FROM ai_jobs WHERE id=?', [jobId]);
      if (job?.meal_id !== mealId) throw new Error('任务不属于当前餐食，未授权。');
      const instance = await deps.verifiedKeyInstance();
      if (!instance || await getKeyPauseReason(deps.db)) throw new Error('请先重新测试或恢复 AI Key，照片已保存但未授权');
      await setPhotoTaskDescription(deps.db, jobId, description ?? '', deps.now());
      assertCurrent();
      return authorizeJobs(deps.db, [jobId], instance, deps.now(), 'manual');
    }),
  };
}
