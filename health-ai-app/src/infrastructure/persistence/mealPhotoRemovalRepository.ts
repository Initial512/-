import { APPEND_PREFIX } from '../../domain/meals/appendOperation.ts';
import { objectField } from '../../domain/meals/foodAttribution.ts';
import { MealPhotoRemovalError } from '../../domain/meals/mealEditError.ts';
import { REPLACE_PREFIX } from '../../domain/meals/replaceOperation.ts';
import { officialPhoto } from './jobFilters.ts';
import type { SqlExecutor } from './sqlDatabase.ts';

function ambiguous(field: string): never {
  throw new MealPhotoRemovalError(`无法确认 ${field} 属于哪张照片，删除已停止。`);
}

const resultFields = new Set([
  'food_items', 'central_meal', 'excluded_items', 'uncertainty_notes', 'shared_plate_or_portion_ambiguous',
  'unreliable_image', 'task_description', 'raw_response', 'ratio_carryover', 'portion_warning',
  'append_review', 'replace_review', 'carried_excluded_items',
]);

function hasContent(value: unknown): boolean {
  return value != null && value !== false && value !== '' && (!Array.isArray(value) || value.length > 0);
}

/** Validate the current snapshot and legacy descriptions before the first write. */
export async function assertPhotoNutritionAttribution(
  tx: SqlExecutor, mealId: string, revision: number, userDescription: string | null, restoredBlock: number | null,
): Promise<void> {
  if (userDescription?.trim()) ambiguous('meals.user_description');
  if (await tx.getFirstAsync(`SELECT 1 FROM food_items f
    LEFT JOIN meal_photos p ON p.id=f.source_photo_id AND p.meal_id=f.meal_id
    WHERE f.meal_id=? AND f.meal_revision=? AND f.status!='deleted' AND p.id IS NULL LIMIT 1`, [mealId, revision])) {
    ambiguous('food_items.source_photo_id');
  }
  // The correction can still point at an older food row after its linked_revision was carried forward.
  if (await tx.getFirstAsync(`SELECT 1 FROM meal_food_corrections c
    LEFT JOIN food_items f ON f.id=c.food_id AND f.meal_id=c.meal_id
    LEFT JOIN meal_photos p ON p.id=f.source_photo_id AND p.meal_id=f.meal_id
    WHERE c.meal_id=? AND c.food_id IS NOT NULL AND p.id IS NULL
      AND (c.linked_revision=? OR c.linked_revision IS NULL OR f.meal_revision=?) LIMIT 1`, [mealId, revision, revision])) {
    ambiguous('meal_food_corrections.food_id → food_items.source_photo_id');
  }

  const issue = (await findUnattributedPhotoResults(tx, [mealId])).get(mealId);
  if (issue) ambiguous(issue);
  if (restoredBlock === 1) throw new MealPhotoRemovalError('同步记录中有归属不明的餐食说明，删除已停止。');
  if (restoredBlock === null) throw new MealPhotoRemovalError('云端旧记录缺少说明归属信息，删除已停止。');
}

type ResultOrigin = { meal_id: string; photo_id: string; idempotency_key: string; result_json: string; duplicate_fields: number };

function unattributedResultField(job: ResultOrigin): string | undefined {
  let value: unknown;
  try { value = JSON.parse(job.result_json); } catch { return 'ai_jobs.result_json'; }
  if (!value || typeof value !== 'object' || Array.isArray(value) || job.duplicate_fields) return 'ai_jobs.result_json';
  const result = objectField(value);
  const replacement = objectField(result.replace_review);
  const replacementJob = job.idempotency_key.toLowerCase().startsWith(REPLACE_PREFIX) || hasContent(result.replace_review);
  if (replacementJob && replacement.targetPhotoId !== job.photo_id) return 'ai_jobs.result_json.replace_review.targetPhotoId';
  if (hasContent(result.carried_excluded_items)) return 'ai_jobs.result_json.carried_excluded_items';
  // Acceptance can copy an earlier photo's warning even when there are no carried excluded items.
  if (hasContent(result.portion_warning) && (replacementJob || hasContent(result.append_review)
    || job.idempotency_key.toLowerCase().startsWith(APPEND_PREFIX))) {
    return 'ai_jobs.result_json.portion_warning';
  }
  if (hasContent(result.task_description) && typeof result.task_description !== 'string') return 'ai_jobs.result_json.task_description';
  if (hasContent(result.ratio_carryover) && !replacementJob) return 'ai_jobs.result_json.ratio_carryover';
  const extra = Object.entries(result).find(([key, field]) => !resultFields.has(key) && hasContent(field));
  if (extra) return `ai_jobs.result_json.${extra[0]}`;
}

/** Shared by the delete guard and sync. Only the fact that an issue exists leaves the device. */
export async function findUnattributedPhotoResults(tx: SqlExecutor, mealIds: string[]): Promise<Map<string, string>> {
  const marks = mealIds.map(() => '?').join(',');
  const jobs = await tx.getAllAsync<ResultOrigin>(
    `SELECT j.meal_id,j.photo_id,j.idempotency_key,j.result_json,EXISTS (
       SELECT 1 FROM json_tree(CASE WHEN json_valid(j.result_json) THEN j.result_json END)
       GROUP BY parent,key HAVING COUNT(*)>1
     ) AS duplicate_fields
     FROM ai_jobs j JOIN meal_photos p ON p.id=j.photo_id AND p.meal_id=j.meal_id
     WHERE j.meal_id IN (${marks}) AND p.status!='deleted' AND ${officialPhoto('p')} AND j.result_json IS NOT NULL`, mealIds);
  const issues = new Map<string, string>();
  for (const job of jobs) {
    if (issues.has(job.meal_id)) continue;
    const field = unattributedResultField(job);
    if (field) issues.set(job.meal_id, field);
  }
  return issues;
}

/** Retire only the selected photo's nutrition in the current meal snapshot. */
export async function retirePhotoNutrition(tx: SqlExecutor, mealId: string, revision: number, photoId: string, now: number): Promise<void> {
  await tx.runAsync(`DELETE FROM meal_food_corrections
    WHERE meal_id=? AND food_id IN (SELECT f.id FROM food_items f
      WHERE f.meal_id=meal_food_corrections.meal_id AND f.source_photo_id=?
        AND (f.meal_revision=? OR meal_food_corrections.linked_revision=?))`, [mealId, photoId, revision, revision]);
  await tx.runAsync(`UPDATE food_items SET status='deleted',updated_at=?
    WHERE meal_id=? AND meal_revision=? AND source_photo_id=? AND status!='deleted'`, [now, mealId, revision, photoId]);
}

export async function clearRemovedPhotoResult(tx: SqlExecutor, mealId: string, photoId: string): Promise<void> {
  await tx.runAsync(`UPDATE ai_jobs SET
    result_json=CASE WHEN result_json IS NOT NULL
      THEN json_remove(result_json,'$.food_items','$.central_meal','$.task_description','$.raw_response',
        '$.uncertainty_notes','$.excluded_items','$.ratio_carryover','$.portion_warning')
      ELSE NULL END,
    raw_content_excerpt=NULL
    WHERE meal_id=? AND photo_id=?
      AND (
        (result_json IS NOT NULL AND json_valid(result_json) AND json_type(CASE WHEN json_valid(result_json) THEN result_json END)='object')
        OR (result_json IS NULL AND raw_content_excerpt IS NOT NULL)
      )`, [mealId, photoId]);
  for (const review of ['append_review', 'replace_review']) {
    await tx.runAsync(`UPDATE ai_jobs SET result_json=json_set(result_json,'$.${review}.status','discarded')
      WHERE meal_id=? AND photo_id=?
        AND json_valid(result_json)
        AND json_type(CASE WHEN json_valid(result_json) THEN result_json END)='object'
        AND json_extract(CASE WHEN json_valid(result_json) THEN result_json END,'$.${review}.status')='pending'`,
    [mealId, photoId]);
  }
}
