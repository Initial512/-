import type { FoodItemCandidate } from '../../domain/recognition/foodRecognition.ts';
import { NUTRITION_REFERENCES } from '../../domain/recognition/nutritionReferences.ts';
import type { SqlExecutor, SqlValue } from './sqlDatabase.ts';

const FOOD_ROW_PARAMS = 19;
/** 每条语句最多插入的行数：19 × 40 = 760 个参数，低于旧版 SQLite 的 999 变量上限。 */
const FOOD_ROWS_PER_STATEMENT = 40;
/**
 * 批量插入 status='active' 的 food_items。每行按列序给 19 个值：
 * id, meal_id, meal_revision, display_name, kcal_est … uncertainty_notes（recognitionFoodValues 的 11 项）,
 * updated_at, source_photo_id, source_job_id, candidate_index, intake_ratio。
 * 原来逐行 runAsync，10 个食物就是 10 次 JS↔原生往返且全程持有写锁。
 */
export async function insertActiveFoodRows(tx: SqlExecutor, rows: readonly SqlValue[][]): Promise<void> {
  for (let start = 0; start < rows.length; start += FOOD_ROWS_PER_STATEMENT) {
    const chunk = rows.slice(start, start + FOOD_ROWS_PER_STATEMENT);
    if (chunk.some(row => row.length !== FOOD_ROW_PARAMS)) throw new Error('food_items 行参数数量不符');
    await tx.runAsync(`INSERT INTO food_items (id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index,intake_ratio)
      VALUES ${chunk.map(() => "(?,?,?,?,'active',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").join(',')}`, chunk.flat());
  }
}

/** SQL values shared by initial recognition, append, and replacement snapshots. */
export function recognitionFoodValues(food: FoodItemCandidate, aiSource: string, promptVersion: string, notes: string[]) {
  const reference = food.nutrition_reference && NUTRITION_REFERENCES[food.nutrition_reference];
  const kcal = food.kcal!;
  // Historical results lacked portion evidence and used a point estimate for both bounds.
  const density = kcal / food.estimated_portion_g;
  return [
    kcal,
    food.portion ? Math.min(kcal, food.portion_lower_g * density) : kcal,
    food.portion ? Math.max(kcal, food.portion_upper_g * density) : kcal,
    food.protein_g!, food.fat_g!, food.carbs_g!,
    reference ? 'database' : 'ai_fallback',
    reference ? reference.id : aiSource,
    reference ? 'usda-sr-legacy' : promptVersion,
    JSON.stringify(notes),
  ];
}
