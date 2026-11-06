/**
 * 用例：追加结果采纳、追加授权与已有任务的重试授权。
 * 只做编排：事务、状态机与预算仍由仓储函数负责；Key 闸门与实例读取在此处串行。
 */
import { resolveAppend } from '../infrastructure/persistence/appendPhotoRepository.ts';
import { authorizeJobs, getKeyPauseReason, queueMealCorrection, setPhotoTaskDescription } from '../infrastructure/persistence/mealRepository.ts';
import { PROMPT_VERSION } from '../infrastructure/deepseek/config.ts';
import { logger } from '../infrastructure/logging/logger.ts';
import type { SqlDatabase } from '../infrastructure/persistence/sqlDatabase.ts';
import { withKeyGate } from './keyGate.ts';

export interface MealAppendDeps {
  db: SqlDatabase;
  now: () => number;
  newId: () => string;
  verifiedKeyInstance: () => Promise<string | null>;
}

export interface MealAppend {
  resolvePendingAppend(input: { mealId: string; jobId: string; indices: number[] }): Promise<void>;
  /** 返回本次实际授权的任务数；无有效 Key 实例时抛错，文案与此前一致。 */
  authorizeRetryJob(input: { jobId: string; assertCurrent?: () => void }): Promise<number>;
  /**
   * 手动追加的「确认费用并识别」：说明写入（事务 A）与授权（事务 B）保持分离。
   * assertCurrent 依赖调用方的当前路由与 consent ref，因此由调用方传入，并在说明写入前后各执行一次。
   */
  authorizeAppendJob(input: { mealId: string; jobId: string; description?: string; assertCurrent: () => void }): Promise<number>;
  /**
   * 餐食纠正：Key 闸门内读取已验证实例，再交给仓储在单事务内创建任务并授权。
   * 保持原行为：不检查 Key 暂停（由队列领取条件兜底）。
   */
  queueCorrection(input: { mealId: string; description: string; targetPhotoId?: string }): Promise<void>;
  /**
   * 自动追加：新建任务成功后按现有规则尝试授权。Key 不可用/暂停或授权异常时返回 false，不抛出。
   */
  tryAuthorizeAppendedJob(input: { jobId: string }): Promise<boolean>;
}

export function createMealAppend(deps: MealAppendDeps): MealAppend {
  return {
    resolvePendingAppend: ({ mealId, jobId, indices }) => resolveAppend(deps.db, mealId, jobId, indices, deps.now()),
    authorizeRetryJob: ({ jobId, assertCurrent }) => withKeyGate(async () => {
      assertCurrent?.();
      const instance = await deps.verifiedKeyInstance();
      if (!instance) throw new Error('请先重新测试 Key');
      assertCurrent?.();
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
    queueCorrection: ({ mealId, description, targetPhotoId }) => withKeyGate(async () => {
      const instance = await deps.verifiedKeyInstance();
      if (!instance) throw new Error('请先在「我的」配置并验证 AI Key');
      await queueMealCorrection(deps.db, { mealId, jobId: deps.newId(), description, targetPhotoId,
        promptVersion: PROMPT_VERSION, now: deps.now(), keyInstanceId: instance });
    }),
    tryAuthorizeAppendedJob: async ({ jobId }) => {
      try {
        return await withKeyGate(async () => {
          const instance = await deps.verifiedKeyInstance();
          if (!instance || await getKeyPauseReason(deps.db)) return false;
          return await authorizeJobs(deps.db, [jobId], instance, deps.now(), 'manual') > 0;
        });
      } catch {
        logger.warn('append.auto_authorize_failed', {});
        return false;
      }
    },
  };
}
