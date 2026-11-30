/**
 * 测试夹具：历史上的逐次授权用例（authorizeRetryJob / authorizeAppendJob / queueCorrection）。
 * 0.3.15 起生产界面只调用 resolvePendingAppend，这三个方法已从 src/application/mealAppend.ts 移到这里，
 * 仅供单次请求预算、Key 实例校验等安全测试使用；不得重新接回界面。
 */
import { resolveAppend } from '../../src/infrastructure/persistence/appendPhotoRepository.ts';
import { authorizeJobs, queueMealCorrection, setPhotoTaskDescription } from '../../src/infrastructure/persistence/mealRepository.ts';
import { PROMPT_VERSION } from '../../src/infrastructure/deepseek/config.ts';
import type { RecognitionConsentIntent } from '../../src/application/recognitionConsentIntent.ts';
import { createDatabaseScope } from '../../src/infrastructure/persistence/sqlDatabase.ts';
import type { MealAppendDeps } from '../../src/application/mealAppend.ts';

const withAuthorizationFixture = <T>(work: () => Promise<T>) => work();

export interface LegacyMealAppend {
  resolvePendingAppend(input: { mealId: string; jobId: string; indices: number[] }): Promise<void>;
  /** 返回本次实际授权的任务数；无有效 Key 实例时抛错，文案与此前一致。 */
  authorizeRetryJob(input: { intent: RecognitionConsentIntent; jobId: string; assertCurrent?: () => void }): Promise<number>;
  /**
   * （历史）手动追加授权：说明写入（事务 A）与授权（事务 B）保持分离。
   * assertCurrent 依赖调用方的当前路由与 consent ref，因此由调用方传入，并在说明写入前后各执行一次。
   */
  authorizeAppendJob(input: { intent: RecognitionConsentIntent; mealId: string; jobId: string; description?: string; assertCurrent: () => void }): Promise<number>;
  /**
   * 餐食纠正：Key 闸门内读取已验证实例，再交给仓储在单事务内创建任务并授权。
   */
  queueCorrection(input: { intent: RecognitionConsentIntent; mealId: string; description: string; targetPhotoId?: string }): Promise<boolean>;
}

export function createMealAppend(deps: MealAppendDeps): LegacyMealAppend {
  return {
    resolvePendingAppend: ({ mealId, jobId, indices }) => resolveAppend(deps.db, mealId, jobId, indices, deps.now()),
    authorizeRetryJob: async ({ intent, jobId, assertCurrent }) => {
      if (!intent.consume()) return 0;
      return withAuthorizationFixture(async () => {
        assertCurrent?.();
        const instance = await deps.verifiedKeyInstance();
        if (!instance) throw new Error('请先重新测试 Key');
        assertCurrent?.();
        return authorizeJobs(deps.db, [jobId], instance, deps.now(), 'manual');
      });
    },
    authorizeAppendJob: async ({ intent, mealId, jobId, description, assertCurrent }) => {
      if (!intent.consume()) return 0;
      return withAuthorizationFixture(async () => {
        assertCurrent();
        const job = await createDatabaseScope(deps.db).getFirstAsync<{ meal_id: string }>('SELECT meal_id FROM ai_jobs WHERE id=?', [jobId]);
        if (job?.meal_id !== mealId) throw new Error('任务不属于当前餐食，未授权。');
        const instance = await deps.verifiedKeyInstance();
        if (!instance) throw new Error('请先重新测试或恢复 AI Key，照片已保存但未授权');
        await setPhotoTaskDescription(deps.db, jobId, description ?? '', deps.now());
        assertCurrent();
        return authorizeJobs(deps.db, [jobId], instance, deps.now(), 'manual');
      });
    },
    queueCorrection: async ({ intent, mealId, description, targetPhotoId }) => {
      if (!intent.consume()) return false;
      return withAuthorizationFixture(async () => {
        const instance = await deps.verifiedKeyInstance();
        if (!instance) throw new Error('请先在「我的」配置并验证 AI Key');
        await queueMealCorrection(deps.db, { mealId, jobId: deps.newId(), description, targetPhotoId,
          promptVersion: PROMPT_VERSION, now: deps.now(), keyInstanceId: instance });
        return true;
      });
    },
  };
}
