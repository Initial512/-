/**
 * 餐食状态镜像：meals.status 跟随该餐食最新一条有效 AI 任务；有当前 revision 的有效食物时固定为 completed。
 * 单独成模块，供 mealRepository 与 replacePhotoRepository 共用，避免重复维护同一段 CASE。
 */
import { deletedPhotoNutrition, retiredReplaceJob } from './jobFilters.ts';
import type { SqlDatabase } from './sqlDatabase.ts';

// Keep the last valid snapshot active while a same-meal correction is queued,
// running, or fails. The latest AI job still carries its own state.
const mirrored = `CASE WHEN EXISTS (
              SELECT 1 FROM food_items f WHERE f.meal_id = meals.id AND f.meal_revision = meals.revision AND f.status = 'active'
            ) THEN 'completed'
            ELSE (SELECT j.state FROM ai_jobs j WHERE j.meal_id = meals.id AND j.state!='cancelled' AND NOT ${retiredReplaceJob('j')} AND NOT ${deletedPhotoNutrition('j')} ORDER BY j.created_at DESC, j.id DESC LIMIT 1) END`;

/**
 * 在 `FROM meals` 里判断这一行的镜像需要改写；syncMealStatusFromJobs 只改写满足它的行，
 * 冷启动预检也用它判断定向同步是否会写入。
 * `status IS NOT <计算结果>`：状态没变就不写。否则每次任务状态流转都会重写一行
 * （`updated_at` 也跟着变），对 UI 没有意义，却持续放大 WAL。
 * `IS NOT NULL` 守卫：若一条餐食的 ai_jobs 全被 cancelled/retired 过滤掉，子查询返回 NULL，
 * 写入时会尝试把 status 写成 NULL 而触发 NOT NULL 约束。宁可不动，也不要让事务整体失败。
 */
export const MEAL_STATUS_DRIFT = `EXISTS (SELECT 1 FROM ai_jobs j WHERE j.meal_id = meals.id)
        AND ${mirrored} IS NOT NULL
        AND status IS NOT ${mirrored}`;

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
  await txn.runAsync(
    `UPDATE meals SET status = ${mirrored}, updated_at = ?
      WHERE deleted_at IS NULL ${scope}
        AND ${MEAL_STATUS_DRIFT}`,
    mealIds ? [now, ...mealIds] : [now],
  );
}
