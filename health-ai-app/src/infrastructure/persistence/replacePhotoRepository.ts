import type { SqlDatabase, SqlExecutor } from './sqlDatabase.ts';
import { parseFoodRecognition } from '../deepseek/foodRecognition.ts';

export const REPLACE_PREFIX = 'replace_photo:v1:';
export type ReplaceReview = { status: 'pending' | 'accepted' | 'discarded'; baseRevision: number; targetPhotoId: string };
export function replaceReview(json: string | null): ReplaceReview | null {
  try { return json ? JSON.parse(json).replace_review ?? null : null; } catch { return null; }
}
/** Candidate files remain local_saved for the runner/recovery, but never enter official photo queries. */
export function officialPhoto(alias: string): string {
  return `NOT EXISTS (SELECT 1 FROM ai_jobs replacement WHERE replacement.photo_id=${alias}.id
    AND replacement.idempotency_key LIKE 'replace_photo:v1:%'
    AND COALESCE(json_extract(replacement.result_json,'$.replace_review.status'),'pending')!='accepted')`;
}
export async function validReplaceTarget(tx: SqlExecutor, mealId: string, review: ReplaceReview): Promise<boolean> {
  const meal = await tx.getFirstAsync<{ revision: number }>('SELECT revision FROM meals WHERE id=? AND deleted_at IS NULL', [mealId]);
  const photos = await tx.getAllAsync<{ id: string }>(`SELECT p.id FROM meal_photos p WHERE p.meal_id=? AND p.status!='deleted' AND ${officialPhoto('p')}`, [mealId]);
  return meal?.revision === review.baseRevision && photos.length === 1 && photos[0]!.id === review.targetPhotoId;
}
export async function discardReplacement(tx: SqlExecutor, jobId: string, json: string, now: number): Promise<void> {
  await tx.runAsync("UPDATE job_request_attempts SET outcome='delivery_uncertain',finished_at=? WHERE job_id=? AND outcome='reserved'", [now, jobId]);
  const result = JSON.parse(json);
  result.replace_review.status = 'discarded';
  await tx.runAsync("UPDATE ai_jobs SET state='cancelled',result_json=?,locked_at=NULL,next_attempt_at=NULL,updated_at=? WHERE id=?", [JSON.stringify(result), now, jobId]);
  await tx.runAsync("UPDATE meal_photos SET status='deleted' WHERE id=(SELECT photo_id FROM ai_jobs WHERE id=?)", [jobId]);
  await tx.runAsync(`UPDATE meals SET status=CASE WHEN EXISTS (
      SELECT 1 FROM food_items f WHERE f.meal_id=meals.id AND f.meal_revision=meals.revision AND f.status='active'
    ) THEN 'completed' ELSE (SELECT j.state FROM ai_jobs j WHERE j.meal_id=meals.id AND j.state!='cancelled' ORDER BY j.created_at DESC,j.id DESC LIMIT 1) END,
    updated_at=? WHERE id=(SELECT meal_id FROM ai_jobs WHERE id=?) AND deleted_at IS NULL`, [now, jobId]);
}
export async function pendingReplace(db: SqlDatabase, mealId: string) {
  const row = await db.getFirstAsync<{ id: string; result_json: string; state: string; relative_path: string; last_error_message: string | null }>(`SELECT j.id,j.result_json,j.state,p.relative_path,j.last_error_message
    FROM ai_jobs j JOIN meal_photos p ON p.id=j.photo_id WHERE j.meal_id=? AND j.idempotency_key LIKE 'replace_photo:v1:%'
    AND json_extract(j.result_json,'$.replace_review.status')='pending' AND p.status!='deleted' LIMIT 1`, [mealId]);
  if (!row) return null;
  const parsed = parseFoodRecognition(row.result_json);
  return { jobId: row.id, path: row.relative_path, state: row.state, error: row.last_error_message,
    foods: row.state === 'completed' && parsed.ok && !parsed.value.unreliable_image ? parsed.value.food_items : null };
}
/** Returns files to remove only after the transaction commits. */
export async function resolveReplace(db: SqlDatabase, mealId: string, jobId: string, accept: boolean, now: number): Promise<{ paths: string[]; stale: boolean }> {
  const paths: string[] = [];
  let stale = false;
  await db.transaction(async tx => {
    const row = await tx.getFirstAsync<{ result_json: string; state: string; prompt_version: string; relative_path: string; photo_status: string }>(`SELECT j.result_json,j.state,j.prompt_version,p.relative_path,p.status AS photo_status FROM ai_jobs j JOIN meal_photos p ON p.id=j.photo_id
      WHERE j.id=? AND j.meal_id=? AND j.idempotency_key LIKE 'replace_photo:v1:%'`, [jobId, mealId]);
    const review = replaceReview(row?.result_json ?? null);
    if (!row || review?.status !== 'pending') throw new Error('待确认结果已变化，请刷新');
    stale = !await validReplaceTarget(tx, mealId, review);
    if (!accept || stale) {
      await discardReplacement(tx, jobId, row.result_json, now);
      paths.push(row.relative_path);
      return;
    }
    const parsed = parseFoodRecognition(row.result_json);
    if (row.photo_status !== 'local_saved' || row.state !== 'completed' || !parsed.ok || parsed.value.unreliable_image || !parsed.value.food_items.length) throw new Error('结果不可用，请重试或放弃');
    const old = await tx.getFirstAsync<{ relative_path: string }>('SELECT relative_path FROM meal_photos WHERE id=?', [review.targetPhotoId]);
    const next = review.baseRevision + 1;
    await tx.runAsync("UPDATE meal_photos SET status='deleted' WHERE id=?", [review.targetPhotoId]);
    await tx.runAsync("UPDATE food_items SET status='deleted',updated_at=? WHERE meal_id=? AND status!='deleted'", [now, mealId]);
    for (const [i, f] of parsed.value.food_items.entries()) {
      await tx.runAsync(`INSERT INTO food_items (id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at)
        VALUES (?,?,?,?,'active',?,?,?,?,?,?,'ai_fallback',?,?,?,?)`,
      [`${jobId}:${i}`, mealId, next, f.display_name, f.kcal!, f.kcal!, f.kcal!, f.protein_g!, f.fat_g!, f.carbs_g!, `deepseek:${jobId}`, row.prompt_version, JSON.stringify(parsed.value.uncertainty_notes), now]);
    }
    await tx.runAsync("UPDATE meals SET revision=?,status='completed',updated_at=? WHERE id=?", [next, now, mealId]);
    await tx.runAsync('UPDATE ai_jobs SET result_json=?,updated_at=? WHERE id=?', [JSON.stringify({ ...JSON.parse(row.result_json), replace_review: { ...review, status: 'accepted' } }), now, jobId]);
    if (old) paths.push(old.relative_path);
  });
  return { paths, stale };
}
