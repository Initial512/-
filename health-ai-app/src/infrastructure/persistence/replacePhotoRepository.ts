import { assertEditingAvailable } from '../../application/maintenanceLock.ts';
import { attributionPolicy, validateAttributionSelection, jsonObject } from '../../domain/meals/foodAttribution.ts';
import { loadFoodAttribution } from './foodAttributionRepository.ts';
import type { SqlDatabase, SqlExecutor } from './sqlDatabase.ts';
import { parseFoodRecognition } from '../deepseek/foodRecognition.ts';

export const REPLACE_PREFIX = 'replace_photo:v1:';
export type ReplaceReview = { status: 'pending' | 'accepted' | 'discarded'; baseRevision: number; targetPhotoId: string; mode?: 'correction'; selectedIndices?: number[]; removedFoodIds?: string[] };
export function replaceReview(json: string | null): ReplaceReview | null {
  try { return json ? JSON.parse(json).replace_review ?? null : null; } catch { return null; }
}
/** Candidate files remain local_saved for the runner/recovery, but never enter official photo queries. */
export function officialPhoto(alias: string): string {
  return `NOT EXISTS (SELECT 1 FROM ai_jobs replacement WHERE replacement.photo_id=${alias}.id
    AND replacement.idempotency_key LIKE 'replace_photo:v1:%'
    AND COALESCE(json_extract(CASE WHEN json_valid(replacement.result_json) THEN replacement.result_json ELSE '{}' END,'$.replace_review.mode'),'replace')!='correction'
    AND COALESCE(json_extract(CASE WHEN json_valid(replacement.result_json) THEN replacement.result_json ELSE '{}' END,'$.replace_review.status'),'pending')!='accepted')`;
}
export async function validReplaceTarget(tx: SqlExecutor, mealId: string, review: ReplaceReview): Promise<boolean> {
  const meal = await tx.getFirstAsync<{ revision: number }>('SELECT revision FROM meals WHERE id=? AND deleted_at IS NULL', [mealId]);
  const photos = await tx.getAllAsync<{ id: string }>(`SELECT p.id FROM meal_photos p WHERE p.meal_id=? AND p.status!='deleted' AND ${officialPhoto('p')}`, [mealId]);
  return meal?.revision === review.baseRevision && photos.some(p => p.id === review.targetPhotoId);
}
export async function discardReplacement(tx: SqlExecutor, jobId: string, json: string, now: number): Promise<void> {
  await tx.runAsync("UPDATE job_request_attempts SET outcome='delivery_uncertain',finished_at=? WHERE job_id=? AND outcome='reserved'", [now, jobId]);
  const result = jsonObject(json);
  result.replace_review.status = 'discarded';
  await tx.runAsync("UPDATE ai_jobs SET state='cancelled',result_json=?,locked_at=NULL,next_attempt_at=NULL,updated_at=? WHERE id=?", [JSON.stringify(result), now, jobId]);
  if (result.replace_review.mode !== 'correction') await tx.runAsync("UPDATE meal_photos SET status='deleted' WHERE id=(SELECT photo_id FROM ai_jobs WHERE id=?)", [jobId]);
  await tx.runAsync(`UPDATE meals SET status=CASE WHEN EXISTS (
      SELECT 1 FROM food_items f WHERE f.meal_id=meals.id AND f.meal_revision=meals.revision AND f.status='active'
    ) THEN 'completed' ELSE (SELECT j.state FROM ai_jobs j WHERE j.meal_id=meals.id AND j.state!='cancelled' ORDER BY j.created_at DESC,j.id DESC LIMIT 1) END,
    updated_at=? WHERE id=(SELECT meal_id FROM ai_jobs WHERE id=?) AND deleted_at IS NULL`, [now, jobId]);
}
export async function pendingReplace(db: SqlDatabase, mealId: string) {
  const row = await db.getFirstAsync<{ id: string; result_json: string; state: string; relative_path: string; last_error_message: string | null }>(`SELECT j.id,j.result_json,j.state,p.relative_path,j.last_error_message
    FROM ai_jobs j JOIN meal_photos p ON p.id=j.photo_id WHERE j.meal_id=? AND j.idempotency_key LIKE 'replace_photo:v1:%'
    AND json_extract(CASE WHEN json_valid(j.result_json) THEN j.result_json ELSE '{}' END,'$.replace_review.status')='pending' AND p.status!='deleted' LIMIT 1`, [mealId]);
  if (!row) return null;
  const parsed = parseFoodRecognition(row.result_json);
  const review = replaceReview(row.result_json)!;
  let attribution: Awaited<ReturnType<typeof loadFoodAttribution>>;
  try { attribution = await loadFoodAttribution(db, mealId, review.baseRevision); }
  catch (error) {
    if (!(error instanceof Error) || error.message !== '食物来源数据缺失，无法提交修改') throw error;
    return { review, oldFoods: [], policy: { defaultRemovedIds: [] as string[] }, jobId: row.id, path: row.relative_path, state: row.state, error: error.message, foods: null };
  }
  return { review, oldFoods: attribution.foods, policy: attributionPolicy(attribution.origins, review.targetPhotoId), jobId: row.id, path: row.relative_path, state: row.state, error: row.last_error_message,
    foods: row.state === 'completed' && parsed.ok && !parsed.value.unreliable_image ? parsed.value.food_items : null };
}
export type ReplaceSelection = { removedFoodIds: string[]; selectedIndices: number[]; confirmPhotoOnly?: boolean };
/** Returns files to remove only after the transaction commits. */
export async function resolveReplace(db: SqlDatabase, mealId: string, jobId: string, accept: boolean, now: number, selection?: ReplaceSelection): Promise<{ paths: string[]; stale: boolean }> {
  assertEditingAvailable();
  const paths: string[] = [];
  let stale = false;
  await db.transaction(async tx => {
    const row = await tx.getFirstAsync<{ result_json: string; state: string; prompt_version: string; relative_path: string; photo_status: string }>(`SELECT j.result_json,j.state,j.prompt_version,p.relative_path,p.status AS photo_status FROM ai_jobs j JOIN meal_photos p ON p.id=j.photo_id
      WHERE j.id=? AND j.meal_id=? AND j.idempotency_key LIKE 'replace_photo:v1:%'`, [jobId, mealId]);
    const review = replaceReview(row?.result_json ?? null);
    if (row && review?.status === 'accepted' && accept) return;
    if (!row || review?.status !== 'pending') throw new Error('待确认结果已变化，请刷新');
    stale = !await validReplaceTarget(tx, mealId, review);
    if (!accept || stale) {
      await discardReplacement(tx, jobId, row.result_json, now);
      if (review.mode !== 'correction') paths.push(row.relative_path);
      return;
    }
    const parsed = parseFoodRecognition(row.result_json);
    if (row.photo_status !== 'local_saved' || row.state !== 'completed' || !parsed.ok || parsed.value.unreliable_image || !parsed.value.food_items.length) throw new Error('结果不可用，请重试或放弃');
    const old = await tx.getFirstAsync<{ relative_path: string }>('SELECT relative_path FROM meal_photos WHERE id=?', [review.targetPhotoId]);
    const next = review.baseRevision + 1;
    const { foods, origins } = await loadFoodAttribution(tx, mealId, review.baseRevision);
    const policy = attributionPolicy(origins, review.targetPhotoId);
    const indices = [...new Set(selection?.selectedIndices ?? parsed.value.food_items.map((_, i) => i))];
    const requestedRemoved = [...new Set(selection?.removedFoodIds ?? policy.defaultRemovedIds)];
    if (indices.some(i => !Number.isInteger(i) || i < 0 || i >= parsed.value.food_items.length) || requestedRemoved.some(id => !foods.some(f => f.id === id))) throw new Error('食物选择无效');
    const removed = validateAttributionSelection({ selectedIndices: indices, removedFoodIds: requestedRemoved, confirmPhotoOnly: selection?.confirmPhotoOnly });
    const job = await tx.getFirstAsync<{ photo_id: string }>('SELECT photo_id FROM ai_jobs WHERE id=?', [jobId]);
    if (review.mode === 'correction' && job?.photo_id !== review.targetPhotoId) throw new Error('纠正任务照片与选定照片不一致');
    if (review.mode !== 'correction') await tx.runAsync("UPDATE meal_photos SET status='deleted' WHERE id=?", [review.targetPhotoId]);
    for (const f of foods.filter(f => !removed.includes(f.id))) {
      const id = `${jobId}:copy:${f.id}`;
      await tx.runAsync(`INSERT INTO food_items (id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index)
        SELECT ?,meal_id,?,display_name,'active',kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,?,source_photo_id,source_job_id,candidate_index FROM food_items WHERE id=?`, [id, next, now, f.id]);
    }
    await tx.runAsync("UPDATE food_items SET status='deleted',updated_at=? WHERE meal_id=? AND meal_revision=? AND status='active'", [now, mealId, review.baseRevision]);
    for (const i of indices) {
      const f = parsed.value.food_items[i]!;
      await tx.runAsync(`INSERT INTO food_items (id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index)
        VALUES (?,?,?,?,'active',?,?,?,?,?,?,'ai_fallback',?,?,?,?,?,?,?)`,
      [`${jobId}:${i}`, mealId, next, f.display_name, f.kcal!, f.kcal!, f.kcal!, f.protein_g!, f.fat_g!, f.carbs_g!, `deepseek:${jobId}`, row.prompt_version, JSON.stringify(parsed.value.uncertainty_notes), now, job!.photo_id, jobId, i]);
    }
    await tx.runAsync("UPDATE meals SET revision=?,status='completed',updated_at=? WHERE id=?", [next, now, mealId]);
    await tx.runAsync('UPDATE ai_jobs SET result_json=?,updated_at=? WHERE id=?', [JSON.stringify({ ...JSON.parse(row.result_json), replace_review: { ...review, status: 'accepted', selectedIndices: indices, removedFoodIds: removed } }), now, jobId]);
    if (old && review.mode !== 'correction') paths.push(old.relative_path);
  });
  return { paths, stale };
}
