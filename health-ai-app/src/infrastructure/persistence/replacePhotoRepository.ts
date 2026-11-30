import { insertActiveFoodRows, recognitionFoodValues } from './recognitionFoodValues.ts';
import { planIntakeCarryover } from '../../domain/meals/intakeCarryover.ts';
import { carriedExcludedEvidence } from '../../domain/recognition/excludedEvidence.ts';
import { activeResultJson } from './sqlFragments.ts';
import { assertEditingAvailable } from '../maintenanceLock.ts';
import { attributionPolicy, validateAttributionSelection, jsonObject, objectField } from '../../domain/meals/foodAttribution.ts';
import { loadFoodAttribution } from './foodAttributionRepository.ts';
import { officialPhoto } from './jobFilters.ts';
import { syncMealStatusFromJobs } from './mealStatusSync.ts';
import { createDatabaseScope, type SqlDatabaseSource, type SqlExecutor } from './sqlDatabase.ts';
import { parseFoodRecognition } from '../deepseek/foodRecognition.ts';
import { REPLACE_PREFIX } from '../../domain/meals/replaceOperation.ts';

export type ReplaceReview = { status: 'pending' | 'accepted' | 'discarded'; baseRevision: number; targetPhotoId: string; mode?: 'correction'; selectedIndices?: number[]; removedFoodIds?: string[] };
export function replaceReview(json: string | null): ReplaceReview | null {
  try { return json ? JSON.parse(json).replace_review ?? null : null; } catch { return null; }
}
export async function validReplaceTarget(tx: SqlExecutor, mealId: string, review: ReplaceReview): Promise<boolean> {
  const meal = await tx.getFirstAsync<{ revision: number }>('SELECT revision FROM meals WHERE id=? AND deleted_at IS NULL', [mealId]);
  const photos = await tx.getAllAsync<{ id: string }>(`SELECT p.id FROM meal_photos p WHERE p.meal_id=? AND p.status!='deleted' AND ${officialPhoto('p')}`, [mealId]);
  return meal?.revision === review.baseRevision && photos.some(p => p.id === review.targetPhotoId);
}
export async function discardReplacement(tx: SqlExecutor, jobId: string, json: string, now: number): Promise<void> {
  await tx.runAsync("UPDATE job_request_attempts SET outcome='delivery_uncertain',finished_at=? WHERE job_id=? AND outcome='reserved'", [now, jobId]);
  const result = jsonObject(json);
  result.replace_review = { ...objectField(result.replace_review), status: 'discarded' };
  await tx.runAsync("UPDATE ai_jobs SET state='cancelled',result_json=?,locked_at=NULL,next_attempt_at=NULL,updated_at=? WHERE id=?", [JSON.stringify(result), now, jobId]);
  const job = await tx.getFirstAsync<{ meal_id: string }>('SELECT meal_id FROM ai_jobs WHERE id=?', [jobId]);
  if (job) await syncMealStatusFromJobs(tx, now, [job.meal_id]);
}
export async function pendingReplace(rawDb: SqlDatabaseSource, mealId: string) {
  const db = createDatabaseScope(rawDb);
  const row = await db.getFirstAsync<{ id: string; result_json: string; state: string; relative_path: string; last_error_message: string | null }>(`SELECT j.id,j.result_json,j.state,p.relative_path,j.last_error_message
    FROM ai_jobs j JOIN meal_photos p ON p.id=j.photo_id WHERE j.meal_id=? AND j.idempotency_key LIKE '${REPLACE_PREFIX}%'
    AND json_extract(CASE WHEN json_valid(j.result_json) THEN j.result_json ELSE '{}' END,'$.replace_review.mode')='correction'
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
/** 采纳或放弃一条待确认的局部纠正；只改食物快照，所有照片保持不变。 */
export async function resolveReplace(rawDb: SqlDatabaseSource, mealId: string, jobId: string, accept: boolean, now: number, selection?: ReplaceSelection): Promise<{ stale: boolean }> {
  const db = createDatabaseScope(rawDb);
  assertEditingAvailable();
  let stale = false;
  await db.transaction(async tx => { stale = (await applyReplacement(tx, mealId, jobId, accept, now, selection)).stale; });
  return { stale };
}

export async function applyReplacement(tx: SqlExecutor, mealId: string, jobId: string, accept: boolean, now: number, selection?: ReplaceSelection): Promise<{ stale: boolean }> {
    const row = await tx.getFirstAsync<{ result_json: string; state: string; prompt_version: string; photo_id: string; photo_status: string }>(`SELECT j.result_json,j.state,j.prompt_version,j.photo_id,p.status AS photo_status FROM ai_jobs j JOIN meal_photos p ON p.id=j.photo_id
      WHERE j.id=? AND j.meal_id=? AND j.idempotency_key LIKE '${REPLACE_PREFIX}%'`, [jobId, mealId]);
    const review = replaceReview(row?.result_json ?? null);
    if (review?.mode !== 'correction') throw new Error('待确认结果已变化，请刷新');
    if (row && review.status === 'accepted' && accept) return { stale: false };
    if (!row || review.status !== 'pending') throw new Error('待确认结果已变化，请刷新');
    const stale = !await validReplaceTarget(tx, mealId, review);
    if (!accept || stale) {
      await discardReplacement(tx, jobId, row.result_json, now);
      return { stale };
    }
    const parsed = parseFoodRecognition(row.result_json);
    if (row.photo_status !== 'local_saved' || row.state !== 'completed' || !parsed.ok || parsed.value.unreliable_image || !parsed.value.food_items.length) throw new Error('结果不可用，请重试或放弃');
    if (row.photo_id !== review.targetPhotoId) throw new Error('纠正任务照片与选定照片不一致');
    const next = review.baseRevision + 1;
    const { foods, origins } = await loadFoodAttribution(tx, mealId, review.baseRevision);
    const policy = attributionPolicy(origins, review.targetPhotoId);
    const indices = [...new Set(selection?.selectedIndices ?? parsed.value.food_items.map((_, i) => i))];
    const requestedRemoved = [...new Set(selection?.removedFoodIds ?? policy.defaultRemovedIds)];
    if (indices.some(i => !Number.isInteger(i) || i < 0 || i >= parsed.value.food_items.length) || requestedRemoved.some(id => !foods.some(f => f.id === id))) throw new Error('食物选择无效');
    const removed = validateAttributionSelection({ selectedIndices: indices, removedFoodIds: requestedRemoved, confirmPhotoOnly: selection?.confirmPhotoOnly });
    const selectedFoods = indices.map(i => parsed.value.food_items[i]!);
    // Only foods removed from this target photo can hand their ratio to a new food with the same name.
    const carryover = planIntakeCarryover(
      foods.filter(f => removed.includes(f.id)).map(f => ({ display_name: f.display_name, intake_ratio: f.intake_ratio ?? 1, source_photo_id: f.source_photo_id })),
      selectedFoods.map(f => f.display_name),
      review.targetPhotoId,
    );
    const keptFoods = foods.filter(f => !removed.includes(f.id));
    const countedNames = [...keptFoods.map(food => food.display_name), ...selectedFoods.map(food => food.display_name)];
    const prior = await tx.getFirstAsync<{ result_json: string | null }>(
      `SELECT ${activeResultJson('m')} AS result_json FROM meals m WHERE m.id=?`, [mealId]);
    const carried = carriedExcludedEvidence(prior?.result_json ?? null, parsed.value.excluded_items ?? [], countedNames);
    for (const f of keptFoods) {
      const id = `${jobId}:copy:${f.id}`;
      await tx.runAsync(`INSERT INTO food_items (id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index,intake_ratio)
        SELECT ?,meal_id,?,display_name,'active',kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,?,source_photo_id,source_job_id,candidate_index,intake_ratio FROM food_items WHERE id=?`, [id, next, now, f.id]);
    }
    await tx.runAsync("UPDATE food_items SET status='deleted',updated_at=? WHERE meal_id=? AND meal_revision=? AND status='active'", [now, mealId, review.baseRevision]);
    await insertActiveFoodRows(tx, indices.map((i, position) => {
      const f = parsed.value.food_items[i]!;
      return [`${jobId}:${i}`, mealId, next, f.display_name, ...recognitionFoodValues(f, `deepseek:${jobId}`, row.prompt_version, parsed.value.uncertainty_notes),
        now, row.photo_id, jobId, i, carryover.ratios[position] ?? 1];
    }));
    await tx.runAsync(`UPDATE meal_food_corrections SET linked_revision=?
      WHERE meal_id=? AND linked_revision=? AND EXISTS (
        SELECT 1 FROM food_items WHERE id=meal_food_corrections.food_id AND source_photo_id IS NOT ?)`,
    [next, mealId, review.baseRevision, review.targetPhotoId]);
    await tx.runAsync("UPDATE meals SET revision=?,status='completed',updated_at=? WHERE id=?", [next, now, mealId]);
    const nextResult = { ...JSON.parse(row.result_json), replace_review: { ...review, status: 'accepted', selectedIndices: indices, removedFoodIds: removed } };
    if (carryover.warnings.length) nextResult.ratio_carryover = { reset: carryover.warnings };
    if (carried.carried.length) nextResult.carried_excluded_items = carried.carried;
    if (carried.portionWarning || parsed.value.portion_warning) nextResult.portion_warning = true;
    await tx.runAsync('UPDATE ai_jobs SET result_json=?,updated_at=? WHERE id=?', [JSON.stringify(nextResult), now, jobId]);
    return { stale };
}
