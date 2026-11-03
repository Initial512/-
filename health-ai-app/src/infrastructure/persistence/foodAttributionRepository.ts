import { officialPhoto } from './replacePhotoRepository.ts';
import { resolveFoodOrigins, type AttributionFood, type AttributionJob } from '../../domain/meals/foodAttribution.ts';
import type { SqlExecutor } from './sqlDatabase.ts';
export async function loadFoodAttribution(tx: Pick<SqlExecutor, 'getAllAsync'>, mealId: string, revision: number) {
  const all = await tx.getAllAsync<AttributionFood & { status: string }>('SELECT * FROM food_items WHERE meal_id=?', [mealId]);
  const foods = all.filter(f => f.meal_revision === revision && f.status === 'active');
  const jobs = await tx.getAllAsync<AttributionJob>('SELECT id,photo_id,idempotency_key,result_json,state FROM ai_jobs WHERE meal_id=?', [mealId]);
  const photos = await tx.getAllAsync<{ id: string }>(`SELECT p.id FROM meal_photos p WHERE p.meal_id=? AND p.status!='deleted' AND ${officialPhoto('p')}`, [mealId]);
  return { foods, origins: resolveFoodOrigins(foods, jobs, all, photos.map(p => p.id)) };
}
