import { recognitionFoodValues } from './recognitionFoodValues.ts';
import { carriedExcludedEvidence } from '../../domain/recognition/excludedEvidence.ts';
import { assertEditingAvailable } from '../maintenanceLock.ts';
import { loadFoodAttribution } from './foodAttributionRepository.ts';
import { officialPhoto, retiredReplaceJob } from './jobFilters.ts';
import { activeResultJson } from './sqlFragments.ts';
import { createDatabaseScope, type SqlDatabase, type SqlDatabaseSource, type SqlExecutor } from './sqlDatabase.ts';
import { parseFoodRecognition } from '../deepseek/foodRecognition.ts';

import { APPEND_PREFIX } from '../../domain/meals/appendOperation.ts';
import { REPLACE_PREFIX } from '../../domain/meals/replaceOperation.ts';
export type AppendReview = { status: 'pending' | 'accepted' | 'discarded'; baseRevision: number; selectedIndices?: number[] };
export function appendReview(json: string | null): AppendReview | null {
  try { return json ? JSON.parse(json).append_review ?? null : null; } catch { return null; }
}
export async function assertMealCanChangePhotos(tx: Pick<SqlDatabase, 'getFirstAsync'>, mealId: string): Promise<void> {
  assertEditingAvailable();
  if (!await tx.getFirstAsync('SELECT id FROM meals WHERE id=? AND deleted_at IS NULL', [mealId])) throw new Error('记录已删除，无法添加照片');
  if (await tx.getFirstAsync(`SELECT id FROM ai_jobs j WHERE j.meal_id=? AND j.state IN ('queued','processing','retry_wait') AND NOT ${retiredReplaceJob('j')} LIMIT 1`, [mealId])) {
    throw new Error('这一餐正在识别，完成后再添加照片或修改说明');
  }
  if (await tx.getFirstAsync(`SELECT id FROM ai_jobs WHERE meal_id=? AND idempotency_key LIKE '${REPLACE_PREFIX}%'
    AND json_extract(CASE WHEN json_valid(result_json) THEN result_json ELSE '{}' END,'$.replace_review.mode')='correction'
    AND json_extract(CASE WHEN json_valid(result_json) THEN result_json ELSE '{}' END,'$.replace_review.status')='pending' LIMIT 1`, [mealId])) throw new Error('请先确认或放弃待确认局部纠正，再添加照片或修改说明');
  if (await tx.getFirstAsync(`SELECT id FROM ai_jobs WHERE meal_id=? AND idempotency_key LIKE '${APPEND_PREFIX}%'
    AND state='completed' AND json_extract(CASE WHEN json_valid(result_json) THEN result_json ELSE '{}' END,'$.append_review.status')='pending' LIMIT 1`, [mealId])) {
    throw new Error('请先确认或放弃待确认新增食物，再添加照片或修改说明');
  }
}
export interface MealPhoto { id: string; relative_path: string; status: string }
export async function listMealPhotos(db: SqlDatabaseSource, mealId: string): Promise<MealPhoto[]> {
  return createDatabaseScope(db).getAllAsync<MealPhoto>(`SELECT p.id,p.relative_path,p.status FROM meal_photos p WHERE p.meal_id=? AND p.status!='deleted' AND ${officialPhoto('p')} ORDER BY p.created_at,p.id`, [mealId]);
}
export async function pendingAppend(db: SqlDatabaseSource, mealId: string) {
  const pendingForMeal = `meal_id=? AND idempotency_key LIKE '${APPEND_PREFIX}%'
    AND json_extract(CASE WHEN json_valid(result_json) THEN result_json ELSE '{}' END,'$.append_review.status')='pending'`;
  // Filter by meal first. For ambiguous legacy records, CASE evaluates the original lookup in the same snapshot.
  const row = await createDatabaseScope(db).getFirstAsync<{ id: string; result_json: string }>(
    `WITH candidates AS (
      SELECT id FROM ai_jobs WHERE ${pendingForMeal} AND CASE WHEN state='completed' THEN 1 ELSE 0 END LIMIT 2
    )
    SELECT id,result_json FROM ai_jobs WHERE id=(
      SELECT CASE WHEN COUNT(*)=2
        THEN (SELECT id FROM ai_jobs WHERE ${pendingForMeal} AND state='completed' LIMIT 1)
        ELSE MIN(id) END
      FROM candidates
    )`, [mealId, mealId]);
  if (!row) return null;
  const parsed = parseFoodRecognition(row.result_json);
  return parsed.ok ? { jobId: row.id, foods: parsed.value.food_items } : null;
}

/**
 * 加照片识别出的食物直接并入这一餐，不再让用户逐个勾选。
 * 识别期间这一餐被改过（版本对不上）或结果不可用时会抛错，这时保留「待确认新增食物」让用户自己处理。
 * jobId 给了就只处理这一个任务；没给就处理这一餐当前待确认的那条。返回是否并入。
 */
export async function acceptPendingAppend(rawDb: SqlDatabaseSource, mealId: string, now: number, jobId?: string): Promise<boolean> {
  const db = createDatabaseScope(rawDb);
  const pending = await pendingAppend(db, mealId);
  if (!pending || (jobId && pending.jobId !== jobId) || !pending.foods.length) return false;
  await resolveAppend(db, mealId, pending.jobId, pending.foods.map((_, index) => index), now);
  return true;
}

/** 启动时把所有餐食里还在等勾选的新增食物都并入；单条失败不影响其他。返回并入条数。 */
export async function acceptAllPendingAppends(rawDb: SqlDatabaseSource, now: number): Promise<number> {
  const db = createDatabaseScope(rawDb);
  const rows = await db.getAllAsync<{ meal_id: string }>(`SELECT DISTINCT j.meal_id FROM ai_jobs j JOIN meals m ON m.id=j.meal_id
    WHERE m.deleted_at IS NULL AND j.idempotency_key LIKE '${APPEND_PREFIX}%' AND j.state='completed'
    AND json_extract(CASE WHEN json_valid(j.result_json) THEN j.result_json ELSE '{}' END,'$.append_review.status')='pending'`);
  let merged = 0;
  for (const { meal_id } of rows) if (await acceptPendingAppend(db, meal_id, now).catch(() => false)) merged += 1;
  return merged;
}

/** Serialized review: preserve all current food columns; only selected candidates join the new snapshot. */
export async function resolveAppend(rawDb: SqlDatabaseSource, mealId: string, jobId: string, selected: number[], now: number): Promise<void> {
  const db = createDatabaseScope(rawDb);
  assertEditingAvailable();
  await db.transaction(tx => applyAppend(tx, mealId, jobId, selected, now));
}

export async function applyAppend(tx: SqlExecutor, mealId: string, jobId: string, selected: number[], now: number): Promise<void> {
    const row = await tx.getFirstAsync<{ result_json: string; revision: number; prompt_version: string; photo_status: string }>(`SELECT j.result_json,m.revision,j.prompt_version,p.status AS photo_status
      FROM ai_jobs j JOIN meals m ON m.id=j.meal_id JOIN meal_photos p ON p.id=j.photo_id AND p.meal_id=j.meal_id
      WHERE j.id=? AND j.meal_id=? AND m.deleted_at IS NULL AND j.state='completed' AND j.idempotency_key LIKE '${APPEND_PREFIX}%'`, [jobId, mealId]);
    const review = appendReview(row?.result_json ?? null);
    if (!row) throw new Error('待确认结果已变化，请刷新');
    if (selected.length && row.photo_status === 'deleted') throw new Error('照片已删除，请刷新');
    if (review?.status !== 'pending') throw new Error('待确认结果已变化，请刷新');
    const parsed = parseFoodRecognition(row.result_json);
    if (!parsed.ok || parsed.value.unreliable_image) throw new Error('结果不可用');
    const indices = [...new Set(selected)];
    if (indices.some(i => !Number.isInteger(i) || i < 0 || i >= parsed.value.food_items.length)) throw new Error('食物选择无效');
    if (indices.length && row.revision !== review.baseRevision) throw new Error('餐食已变化，请放弃本次结果后重试');
    const result = JSON.parse(row.result_json);
    result.append_review = { ...review, status: indices.length ? 'accepted' : 'discarded', selectedIndices: indices };
    if (indices.length) {
      const next = row.revision + 1;
      const attribution = await loadFoodAttribution(tx, mealId, row.revision);
      const selectedFoods = indices.map(i => parsed.value.food_items[i]!);
      const countedNames = [...attribution.foods.map(food => food.display_name), ...selectedFoods.map(food => food.display_name)];
      const prior = await tx.getFirstAsync<{ result_json: string | null }>(
        `SELECT ${activeResultJson('m')} AS result_json FROM meals m WHERE m.id=?`, [mealId]);
      const carried = carriedExcludedEvidence(prior?.result_json ?? null, parsed.value.excluded_items ?? [], countedNames);
      const job = await tx.getFirstAsync<{ photo_id: string }>('SELECT photo_id FROM ai_jobs WHERE id=?', [jobId]);
      await tx.runAsync(`INSERT INTO food_items (id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index,intake_ratio)
        SELECT ? || ':copy:' || id,meal_id,?,display_name,'active',kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,?,source_photo_id,source_job_id,candidate_index,intake_ratio
        FROM food_items WHERE meal_id=? AND meal_revision=? AND status='active'`, [jobId, next, now, mealId, row.revision]);
      await tx.runAsync("UPDATE food_items SET status='deleted',updated_at=? WHERE meal_id=? AND meal_revision=? AND status='active'", [now, mealId, row.revision]);
      for (const i of indices) {
        const f = parsed.value.food_items[i]!;
        await tx.runAsync(`INSERT INTO food_items (id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index)
          VALUES (?,?,?,?,'active',?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [`${jobId}:${i}`, mealId, next, f.display_name, ...recognitionFoodValues(f, `deepseek:${jobId}`, row.prompt_version, parsed.value.uncertainty_notes), now, job!.photo_id, jobId, i]);
      }
      await tx.runAsync('UPDATE meal_food_corrections SET linked_revision=? WHERE meal_id=? AND linked_revision=?',
        [next, mealId, row.revision]);
      await tx.runAsync("UPDATE meals SET revision=?,status='completed',updated_at=? WHERE id=?", [next, now, mealId]);
      if (carried.carried.length) result.carried_excluded_items = carried.carried;
      if (carried.portionWarning || parsed.value.portion_warning) result.portion_warning = true;
    }
    await tx.runAsync('UPDATE ai_jobs SET result_json=?,updated_at=? WHERE id=?', [JSON.stringify(result), now, jobId]);
}
