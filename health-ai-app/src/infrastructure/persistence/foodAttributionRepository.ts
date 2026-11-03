import type { AttributionFood, FoodOrigin } from '../../domain/meals/foodAttribution.ts';
import type { SqlExecutor } from './sqlDatabase.ts';
export async function loadFoodAttribution(tx: Pick<SqlExecutor, 'getAllAsync'>, mealId: string, revision: number) {
  const foods = await tx.getAllAsync<AttributionFood>("SELECT * FROM food_items WHERE meal_id=? AND meal_revision=? AND status='active'", [mealId, revision]);
  const origins: Record<string, FoodOrigin> = {};
  for (const f of foods) {
    if (!f.source_photo_id || !f.source_job_id || f.candidate_index === null || !Number.isInteger(f.candidate_index) || f.candidate_index < 0) throw new Error('食物来源数据缺失，无法提交修改');
    origins[f.id] = { sourcePhotoId: f.source_photo_id, sourceJobId: f.source_job_id, candidateIndex: f.candidate_index };
  }
  return { foods, origins };
}
