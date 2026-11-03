import { loadFoodAttribution } from './foodAttributionRepository.ts';
import type { FoodOrigin } from '../../domain/meals/foodAttribution.ts';
import { officialPhoto } from './replacePhotoRepository.ts';
import type { SqlDatabase } from './sqlDatabase.ts';
import { parseFoodRecognition } from '../deepseek/foodRecognition.ts';

export const APPEND_PREFIX = 'append_photo:v1:';
export type AppendReview = { status: 'pending' | 'accepted' | 'discarded'; baseRevision: number; selectedIndices?: number[] };
export function appendReview(json: string | null): AppendReview | null {
  try { return json ? JSON.parse(json).append_review ?? null : null; } catch { return null; }
}
export async function assertMealCanChangePhotos(tx: Pick<SqlDatabase, 'getFirstAsync'>, mealId: string): Promise<void> {
  if (!await tx.getFirstAsync('SELECT id FROM meals WHERE id=? AND deleted_at IS NULL', [mealId])) throw new Error('记录已删除，无法补拍');
  if (await tx.getFirstAsync("SELECT id FROM ai_jobs WHERE meal_id=? AND state IN ('queued','processing','retry_wait') LIMIT 1", [mealId])) {
    throw new Error('这一餐正在识别，完成后再补拍或修改说明');
  }
  if (await tx.getFirstAsync(`SELECT id FROM ai_jobs WHERE meal_id=? AND idempotency_key LIKE 'replace_photo:v1:%' AND json_extract(CASE WHEN json_valid(result_json) THEN result_json ELSE '{}' END,'$.replace_review.status')='pending' LIMIT 1`, [mealId])) throw new Error('请先确认或放弃待确认替换照片，再补拍或修改说明');
  if (await tx.getFirstAsync(`SELECT id FROM ai_jobs WHERE meal_id=? AND idempotency_key LIKE 'append_photo:v1:%'
    AND state='completed' AND json_extract(CASE WHEN json_valid(result_json) THEN result_json ELSE '{}' END,'$.append_review.status')='pending' LIMIT 1`, [mealId])) {
    throw new Error('请先确认或放弃待确认新增食物，再补拍或修改说明');
  }
}
export interface MealPhoto { id: string; relative_path: string; status: string }
export async function listMealPhotos(db: SqlDatabase, mealId: string): Promise<MealPhoto[]> {
  return db.getAllAsync<MealPhoto>(`SELECT p.id,p.relative_path,p.status FROM meal_photos p WHERE p.meal_id=? AND p.status!='deleted' AND ${officialPhoto('p')} ORDER BY p.created_at,p.id`, [mealId]);
}
export async function pendingAppend(db: SqlDatabase, mealId: string) {
  const row = await db.getFirstAsync<{ id: string; result_json: string }>(`SELECT id,result_json FROM ai_jobs WHERE meal_id=?
    AND idempotency_key LIKE 'append_photo:v1:%' AND state='completed'
    AND json_extract(CASE WHEN json_valid(result_json) THEN result_json ELSE '{}' END,'$.append_review.status')='pending' LIMIT 1`, [mealId]);
  if (!row) return null;
  const parsed = parseFoodRecognition(row.result_json);
  return parsed.ok ? { jobId: row.id, foods: parsed.value.food_items } : null;
}

/** Serialized review: preserve all current food columns; only selected candidates join the new snapshot. */
export async function resolveAppend(db: SqlDatabase, mealId: string, jobId: string, selected: number[], now: number): Promise<void> {
  await db.transaction(async tx => {
    const row = await tx.getFirstAsync<{ result_json: string; revision: number; prompt_version: string }>(`SELECT j.result_json,m.revision,j.prompt_version FROM ai_jobs j JOIN meals m ON m.id=j.meal_id
      WHERE j.id=? AND j.meal_id=? AND m.deleted_at IS NULL AND j.state='completed' AND j.idempotency_key LIKE 'append_photo:v1:%'`, [jobId, mealId]);
    const review = appendReview(row?.result_json ?? null);
    if (!row || review?.status !== 'pending') throw new Error('待确认结果已变化，请刷新');
    const parsed = parseFoodRecognition(row.result_json);
    if (!parsed.ok || parsed.value.unreliable_image) throw new Error('结果不可用');
    const indices = [...new Set(selected)];
    if (indices.some(i => !Number.isInteger(i) || i < 0 || i >= parsed.value.food_items.length)) throw new Error('食物选择无效');
    if (indices.length && row.revision !== review.baseRevision) throw new Error('餐食已变化，请放弃本次结果后重试');
    const result = JSON.parse(row.result_json);
    result.append_review = { ...review, status: indices.length ? 'accepted' : 'discarded', selectedIndices: indices };
    if (indices.length) {
      const next = row.revision + 1;
      const { foods, origins } = await loadFoodAttribution(tx, mealId, row.revision);
      const nextOrigins: Record<string, FoodOrigin> = Object.fromEntries(foods.map(f => [`${jobId}:copy:${f.id}`, origins[f.id]!]));
      const job = await tx.getFirstAsync<{ photo_id: string }>('SELECT photo_id FROM ai_jobs WHERE id=?', [jobId]);
      for (const i of indices) nextOrigins[`${jobId}:${i}`] = { sourcePhotoId: job!.photo_id, sourceJobId: jobId, candidateIndex: i, attribution: 'user_confirmed' };
      result.append_review.attributionSnapshot = { version: 1, baseRevision: row.revision, appliedRevision: next, origins: nextOrigins };
      await tx.runAsync(`INSERT INTO food_items (id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at)
        SELECT ? || ':copy:' || id,meal_id,?,display_name,'active',kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,?
        FROM food_items WHERE meal_id=? AND meal_revision=? AND status='active'`, [jobId, next, now, mealId, row.revision]);
      await tx.runAsync("UPDATE food_items SET status='deleted',updated_at=? WHERE meal_id=? AND meal_revision=? AND status='active'", [now, mealId, row.revision]);
      for (const i of indices) {
        const f = parsed.value.food_items[i]!;
        await tx.runAsync(`INSERT INTO food_items (id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at)
          VALUES (?,?,?,?,'active',?,?,?,?,?,?,'ai_fallback',?,?,?,?)`,
        [`${jobId}:${i}`, mealId, next, f.display_name, f.kcal!, f.kcal!, f.kcal!, f.protein_g!, f.fat_g!, f.carbs_g!, `deepseek:${jobId}`, row.prompt_version, JSON.stringify(parsed.value.uncertainty_notes), now]);
      }
      await tx.runAsync("UPDATE meals SET revision=?,status='completed',updated_at=? WHERE id=?", [next, now, mealId]);
    }
    await tx.runAsync('UPDATE ai_jobs SET result_json=?,updated_at=? WHERE id=?', [JSON.stringify(result), now, jobId]);
  });
}
