/**
 * 餐食状态镜像：meals.status 跟随该餐食最新一条有效 AI 任务；有当前 revision 的有效食物时固定为 completed。
 * 单独成模块，供 mealRepository 与 replacePhotoRepository 共用，避免重复维护同一段 CASE。
 */
import { retiredReplaceJob } from './jobFilters.ts';
import type { SqlDatabase } from './sqlDatabase.ts';

/**
 * @param mealIds 受影响的餐食；传入空数组表示无需同步。不传则同步全部餐食（仅启动修复使用）。
 */
export async function syncMealStatusFromJobs(
  txn: Pick<SqlDatabase, 'runAsync'>,
  now: number,
  mealIds?: readonly string[],
): Promise<void> {
  // 空集合说明没有受影响餐食：直接跳过，不要退化成整表 UPDATE。
  if (mealIds && mealIds.length === 0) return;
  const scope = mealIds ? `AND id IN (${mealIds.map(() => '?').join(',')})` : '';
  // Keep the last valid snapshot active while a same-meal correction is queued,
  // running, or fails. The latest AI job still carries its own state.
  await txn.runAsync(
    `UPDATE meals SET status = CASE WHEN EXISTS (
              SELECT 1 FROM food_items f WHERE f.meal_id = meals.id AND f.meal_revision = meals.revision AND f.status = 'active'
            ) THEN 'completed'
            ELSE (SELECT j.state FROM ai_jobs j WHERE j.meal_id = meals.id AND j.state!='cancelled' AND NOT ${retiredReplaceJob('j')} ORDER BY j.created_at DESC, j.id DESC LIMIT 1) END,
            updated_at = ?
      WHERE deleted_at IS NULL ${scope}
        AND EXISTS (SELECT 1 FROM ai_jobs j WHERE j.meal_id = meals.id)`,
    mealIds ? [now, ...mealIds] : [now],
  );
}
