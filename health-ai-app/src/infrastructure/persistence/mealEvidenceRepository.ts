import { excludedItemsFromJson, visibleExcludedEvidence } from '../../domain/recognition/excludedEvidence.ts';
import type { ExcludedFood } from '../../domain/recognition/foodRecognition.ts';
import { officialPhoto } from './jobFilters.ts';
import { createDatabaseScope, type SqlDatabaseSource } from './sqlDatabase.ts';
import { APPEND_PREFIX } from '../../domain/meals/appendOperation.ts';
import { REPLACE_PREFIX } from '../../domain/meals/replaceOperation.ts';

/** Selected result per photo, so a newer accepted result supersedes older evidence from that photo. */
export async function loadHistoricalExcludedEvidence(rawDb: SqlDatabaseSource, mealId: string): Promise<ExcludedFood[]> {
  const db = createDatabaseScope(rawDb);
  // Apply the state filter after the meal lookup so unrelated completed jobs do not enter this scan.
  const rows = await db.getAllAsync<{ idempotency_key: string; result_json: string; photo_id: string }>(
    `SELECT j.idempotency_key,j.result_json,j.photo_id
     FROM ai_jobs j JOIN meal_photos p ON p.id=j.photo_id
     WHERE j.meal_id=? AND CASE WHEN j.state='completed' THEN 1 ELSE 0 END AND j.result_json IS NOT NULL
       AND p.meal_id=? AND p.status='local_saved' AND ${officialPhoto('p')}
     ORDER BY j.updated_at DESC,j.id DESC`, [mealId, mealId]);
  const items: ExcludedFood[] = [];
  const seenPhotos = new Set<string>();
  for (const row of rows) {
    let raw: Record<string, unknown>;
    try { raw = JSON.parse(row.result_json) as Record<string, unknown>; } catch { continue; }
    if (row.idempotency_key.startsWith(APPEND_PREFIX)) {
      const review = raw.append_review as { status?: unknown } | undefined;
      if (!review || review.status !== 'accepted') continue;
    } else if (row.idempotency_key.startsWith(REPLACE_PREFIX)) {
      const review = raw.replace_review as { status?: unknown } | undefined;
      if (!review || review.status !== 'accepted') continue;
    }
    if (seenPhotos.has(row.photo_id)) continue;
    seenPhotos.add(row.photo_id);
    items.push(...excludedItemsFromJson(raw));
  }
  const foods = await db.getAllAsync<{ display_name: string }>(
    `SELECT display_name FROM food_items
     WHERE meal_id=? AND meal_revision=(SELECT revision FROM meals WHERE id=?) AND status='active'`,
    [mealId, mealId]);
  return visibleExcludedEvidence(items, foods.map(food => food.display_name)).slice(0, 20);
}
