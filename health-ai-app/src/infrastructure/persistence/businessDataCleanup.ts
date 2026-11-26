import type { SqlExecutor } from './sqlDatabase.ts';

export const KEY_SETTING_KEYS = ['deepseek_key_paused_reason'] as const;
export const GENERATION_CLEANUP_PENDING = 3;

export async function deleteBusinessData(tx: SqlExecutor): Promise<void> {
  for (const table of [
    'recipe_ai_requests', 'retake_operations', 'meal_food_corrections', 'food_items', 'ai_jobs',
    'meal_photo_file_deletions', 'meal_photos', 'meals', 'nutrition_plans', 'health_profiles', 'weight_entries',
  ]) await tx.runAsync(`DELETE FROM ${table}`);
  await tx.runAsync('DELETE FROM app_settings WHERE key NOT IN (?)', [...KEY_SETTING_KEYS]);
  for (const table of ['sync_outbox', 'sync_entity_versions', 'sync_conflicts']) {
    await tx.runAsync(`DELETE FROM ${table}`);
  }
}
